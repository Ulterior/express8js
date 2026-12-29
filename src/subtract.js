// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// subtract.js -- remove a decoded signal from the audio.
//
// The message gives the transmitted waveform, so the signal is c(t) a(t), with c the known
// unit phasor and a the unknown amplitude and phase, which only change slowly. a is
// estimated by low-pass filtering x(t) c*(t) with a cos^2 window of 4001 samples, and
// 2 Re(a c) is subtracted.
//
// The filter passes a few Hz, so its output is computed at every 16th sample, with straight
// lines between. With cos^2(pi j/N) = 1/2 + 1/2 cos(2 pi j/N) it is a combination of three
// window sums (of y, y cos and y sin, y = x c*), and each comes from sums over blocks of 16
// samples as the difference of two running totals.
//
// The second stage of extraDeep uses a longer window. It follows a changing amplitude less well, but leaves alone what a second
// station only a few Hz away adds to it. subtractTogether, for the last stage, does better: it finds the amplitudes of stations that
// overlap together.
import * as C from './constants.js';
import {FFT} from './fft.js';

// Constants of this file are faster than imported ones, which V8 reads from memory each time.
const {BAND_ABOVE, BAND_BELOW, BAUD, ERF_FRACTIONS, ERF_PRECISION, ERF_SERIES_END, FILTER_LEN, FILTER_LEN_LONG, GFSK_BT, PHASE_BLOCK, PULSE_FLAT,
  RAMP_FRACTION, SAMPLE_RATE, SIGNAL_SAMPLES, SLOT_SAMPLES, SUB_BLOCK, SUB_BLOCKS, SYMBOLS, SYMBOL_SAMPLES, TOGETHER_BLOCKS, TOGETHER_DAMP, TOGETHER_LEAST, TOGETHER_NEAR, TOGETHER_ROUNDS, TONES, TRIALS, TRIAL_FFT,
  TRIAL_STEP, TWO_PI, ZOOM, ZOOM_ORDER} = C;

/** error function */
export function erf(x) {
  const z = Math.abs(x);
  let result;
  if (z < ERF_SERIES_END) {                // power series
    let term = z, sum = z;
    for (let n = 1; Math.abs(term) > ERF_PRECISION*sum; n++) {
      term *= -z*z/n;
      sum += term/(2*n + 1);
    }
    result = 2/Math.sqrt(Math.PI)*sum;
  } else {                                 // continued fraction
    let f = 0;
    for (let n = ERF_FRACTIONS; n > 0; n--) f = n/2/(z + f);
    result = 1 - Math.exp(-z*z)/((z + f)*Math.sqrt(Math.PI));
  }
  return x < 0 ? -result : result;
}
/** GFSK pulse shape, t in symbols from its middle */
export function gfskPulse(t) {
  const c = Math.PI*Math.sqrt(2/Math.LN2)*GFSK_BT;
  return 0.5*(erf(c*(t + 0.5)) - erf(c*(t - 0.5)));
}

// ---- the phasor of the transmission ----------------------------------------------------
//
// The phase of a symbol with tone n, after tone l and before tone r, is
//     carrier + n*2 pi u/1920 + (l - n)*before(u) + (r - n)*after(u),   u = 0 ... 1919
// before and after are integrals of the pulses of the two neighbours. They change only near
// the ends of the symbol, so in between the phasor just rotates.

const STEP = TWO_PI/SYMBOL_SAMPLES;
const before = new Float64Array(SYMBOL_SAMPLES + 1), after = new Float64Array(SYMBOL_SAMPLES + 1);
for (let u = 0; u < SYMBOL_SAMPLES; u++) {
  before[u + 1] = before[u] + STEP*gfskPulse((u + 1)/SYMBOL_SAMPLES + 0.5);
  after[u + 1] = after[u] + STEP*gfskPulse((u + 1)/SYMBOL_SAMPLES - 1.5);
}
const BEFORE_END = before[SYMBOL_SAMPLES], AFTER_END = after[SYMBOL_SAMPLES];
let edge = 0;                              // samples at each end where they change
while (BEFORE_END - before[edge] > PULSE_FLAT || after[SYMBOL_SAMPLES - edge] > PULSE_FLAT) edge += PHASE_BLOCK;

const DIFFS = 2*TONES - 1;                 // differences of two tones: -7 ... 7
const headR = new Float64Array(DIFFS*edge), headI = new Float64Array(DIFFS*edge);
const tailR = new Float64Array(DIFFS*edge), tailI = new Float64Array(DIFFS*edge);
for (let d = 0; d < DIFFS; d++) {
  const diff = d - TONES + 1;
  for (let u = 0; u < edge; u++) {
    const a = diff*(before[u] - BEFORE_END), b = diff*after[SYMBOL_SAMPLES - edge + u];
    headR[d*edge + u] = Math.cos(a); headI[d*edge + u] = Math.sin(a);
    tailR[d*edge + u] = Math.cos(b); tailI[d*edge + u] = Math.sin(b);
  }
}
const RAMP = SYMBOL_SAMPLES/RAMP_FRACTION;
const ramp = Float64Array.from({length: RAMP}, (_, i) => (1 - Math.cos(TWO_PI*i/(2*RAMP)))/2);

const phasorR = new Float32Array(SIGNAL_SAMPLES), phasorI = new Float32Array(SIGNAL_SAMPLES);
const turnR = new Float64Array(PHASE_BLOCK), turnI = new Float64Array(PHASE_BLOCK);

function rotate(at, length, tableR, tableI, from) {
  for (let i = at, k = from; k < from + length; i++, k++) {
    const r = phasorR[i], q = phasorI[i], c = tableR[k], s = tableI[k];
    phasorR[i] = r*c - q*s;
    phasorI[i] = r*s + q*c;
  }
}
/** fills phasorR and phasorI for a transmission */
function makePhasor(tones, freq) {
  let phase = 0;
  for (let n = 0; n < SYMBOLS; n++) {
    const tone = tones[n], left = tones[Math.max(n - 1, 0)] - tone, right = tones[Math.min(n + 1, SYMBOLS - 1)] - tone;
    const speed = TWO_PI*freq/SAMPLE_RATE + tone*STEP, at = n*SYMBOL_SAMPLES;
    // the constant phase after the first edge is put in from the start
    let r = Math.cos(phase + left*BEFORE_END), q = Math.sin(phase + left*BEFORE_END);
    const jumpR = Math.cos(speed*PHASE_BLOCK), jumpI = Math.sin(speed*PHASE_BLOCK);
    for (let t = 0; t < PHASE_BLOCK; t++) { turnR[t] = Math.cos(speed*t); turnI[t] = Math.sin(speed*t); }
    for (let b = at; b < at + SYMBOL_SAMPLES; b += PHASE_BLOCK) {
      for (let t = 0; t < PHASE_BLOCK; t++) {
        phasorR[b + t] = r*turnR[t] - q*turnI[t];
        phasorI[b + t] = r*turnI[t] + q*turnR[t];
      }
      const t = r*jumpR - q*jumpI;
      q = r*jumpI + q*jumpR;
      r = t;
    }
    if (left) rotate(at, edge, headR, headI, (left + TONES - 1)*edge);
    if (right) rotate(at + SYMBOL_SAMPLES - edge, edge, tailR, tailI, (right + TONES - 1)*edge);
    phase = (phase + speed*SYMBOL_SAMPLES + left*BEFORE_END + right*AFTER_END) % TWO_PI;
  }
  for (let i = 0, j = SIGNAL_SAMPLES - RAMP; i < RAMP; i++, j++) {
    phasorR[i] *= ramp[i]; phasorI[i] *= ramp[i];
    phasorR[j] *= 1 - ramp[i]; phasorI[j] *= 1 - ramp[i];
  }
}

// ---- the filter --------------------------------------------------------------------------

/** A filter with a window of length + 1 samples: a turn over the window for the first half of a block, seen from its
 * middle, for the middle of each block and for its edge, the sum of the window, and the gain at the q-th block edge from the start and the end, where part of the window hangs over it. */
function makeFilter(length) {
  const blocks = length/SUB_BLOCK, sum = length/2;
  const table = (size, f, angle) => Float64Array.from({length: size}, (_, i) => f(TWO_PI*angle(i)/length));
  const inBlock = i => i - SUB_BLOCK/2 + 0.5, atEdge = b => b*SUB_BLOCK, atMiddle = b => b*SUB_BLOCK + SUB_BLOCK/2 - 0.5;
  const endGain = last => {
    const gains = new Float64Array(blocks/2 + 1);
    let over = 0, j = length/2;
    for (let q = blocks/2; q >= 0; q--) {
      for (; j >= q*SUB_BLOCK - last; j--) over += Math.cos(Math.PI*j/length)**2;
      gains[q] = 1/(1 - over/sum);
    }
    return gains;
  };
  return {blocks, sum, blockC: table(SUB_BLOCK/2, Math.cos, inBlock), blockS: table(SUB_BLOCK/2, Math.sin, inBlock),
    middleC: table(blocks, Math.cos, atMiddle), middleS: table(blocks, Math.sin, atMiddle),
    turnC: table(blocks, Math.cos, atEdge), turnS: table(blocks, Math.sin, atEdge), startGain: endGain(0), stopGain: endGain(1)};
}
const normalFilter = makeFilter(FILTER_LEN), longFilter = makeFilter(FILTER_LEN_LONG);

const SUMS = 6;                            // sums of y, y cos and y sin, real and imaginary parts
const totals = new Float64Array(SUMS*(SUB_BLOCKS + 1));
const ampR = new Float64Array(SUB_BLOCKS + 1), ampI = new Float64Array(SUB_BLOCKS + 1);

/** the amplitude of the signal at the block edges, if it starts at audio[at] */
function amplitude(audio, at, {blocks, sum, blockC, blockS, middleC, middleS, turnC, turnS, startGain, stopGain}) {
  const half = blocks/2;
  for (let b = 0, o = 0, n = 0; b < SUB_BLOCKS; b++, o += SUMS) {
    let yr = 0, yi = 0, cr = 0, ci = 0, sr = 0, si = 0;
    for (let t = 0, i = b*SUB_BLOCK, j = i + SUB_BLOCK - 1; t < SUB_BLOCK/2; t++, i++, j--) {
      const x = audio[at + i], z = audio[at + j], r = x*phasorR[i], q = x*phasorI[i], u = z*phasorR[j], v = z*phasorI[j];
      const c = blockC[t], s = blockS[t], pr = r + u, pi = q + v;           // the same cosine, opposite sines
      yr += pr; yi -= pi; cr += pr*c; ci -= pi*c; sr += (r - u)*s; si += (v - q)*s;
    }
    const c = middleC[n], s = middleS[n];
    if (++n === blocks) n = 0;
    totals[o + 6] = totals[o] + yr; totals[o + 7] = totals[o + 1] + yi;
    totals[o + 8] = totals[o + 2] + c*cr - s*sr; totals[o + 9] = totals[o + 3] + c*ci - s*si;
    totals[o + 10] = totals[o + 4] + c*sr + s*cr; totals[o + 11] = totals[o + 5] + c*si + s*ci;
  }
  for (let q = 0; q <= SUB_BLOCKS; q++) {  // the window covers the blocks q - half ... q + half - 1
    const a = SUMS*Math.max(q - half, 0), b = SUMS*Math.min(q + half, SUB_BLOCKS), c = turnC[q % blocks], s = turnS[q % blocks];
    let gain = 0.5/sum;
    if (q <= half) gain *= startGain[q];
    if (SUB_BLOCKS - q <= half) gain *= stopGain[SUB_BLOCKS - q];
    ampR[q] = gain*(totals[b] - totals[a] + c*(totals[b + 2] - totals[a + 2]) + s*(totals[b + 4] - totals[a + 4]));
    ampI[q] = gain*(totals[b + 1] - totals[a + 1] + c*(totals[b + 3] - totals[a + 3]) + s*(totals[b + 5] - totals[a + 5]));
  }
}

/** out[to + i] = audio[at + i] without the signal. Samples from first to last (not
 * included) of audio are in the recording; the others stay as they are. */
function removeFrom(audio, at, out, to, first, last) {
  for (let b = 0; b < SUB_BLOCKS; b++) {
    const r0 = ampR[b], q0 = ampI[b], dr = ampR[b + 1] - r0, dq = ampI[b + 1] - q0, start = b*SUB_BLOCK;
    const from = Math.max(start, first - at), end = Math.min(start + SUB_BLOCK, last - at);
    const stepR = 2*dr/SUB_BLOCK, stepI = 2*dq/SUB_BLOCK;
    let r = 2*r0 + stepR*(from - start), q = 2*q0 + stepI*(from - start);
    for (let i = from; i < end; i++) {
      out[to + i] = audio[at + i] - (r*phasorR[i] - q*phasorI[i]);
      r += stepR;
      q += stepI;
    }
  }
}

// ---- the start time ------------------------------------------------------------------------

let trialFft = null;
const rest = new Float32Array(SLOT_SAMPLES + 2);

// The band of a signal, about 1000 of the 90000 bins, is cut out by a filter whose output is needed only at every 15th sample, and that is
// transformed. The filter is a sum of 15 samples, 3 times over. It is 0 in the middle of each band that lands on the wanted one, and in all of
// them below 1e-4; what it does to the wanted one is known and undone.
const ZOOM_TAPS = ZOOM_ORDER*(ZOOM - 1) + 1, ZOOM_LEN = SLOT_SAMPLES/ZOOM, ZOOM_BLOCKS = SIGNAL_SAMPLES/ZOOM;
const zoomShape = new Float64Array(ZOOM_TAPS);
zoomShape[0] = 1;
for (let n = 0; n < ZOOM_ORDER; n++) {
  for (let i = ZOOM_TAPS - 1; i >= 0; i--) for (let k = 1; k < ZOOM && k <= i; k++) zoomShape[i] += zoomShape[i - k];
}
const zoomR = new Float64Array(ZOOM_ORDER*ZOOM), zoomI = new Float64Array(ZOOM_ORDER*ZOOM);
// what undoes the filter at a distance from the middle of the band
const zoomGain = Float64Array.from({length: Math.ceil((BAND_BELOW + BAND_ABOVE)*BAUD*SLOT_SAMPLES/SAMPLE_RATE/2) + 2}, (_, k) => {
  const a = Math.PI*k/SLOT_SAMPLES;
  return k ? (Math.sin(a)/Math.sin(ZOOM*a))**(2*ZOOM_ORDER) : ZOOM**(-2*ZOOM_ORDER);
});
let zoomFft = null;

/** the power of rest between two bins */
function bandPower(low, high) {
  const middle = Math.round((low + high)/2), fft = zoomFft ??= new FFT(ZOOM_LEN), xr = fft.inR, xi = fft.inI;
  for (let i = 0; i < ZOOM_TAPS; i++) {
    const a = TWO_PI*(middle*i % SLOT_SAMPLES)/SLOT_SAMPLES;
    zoomR[i] = zoomShape[i]*Math.cos(a);
    zoomI[i] = zoomShape[i]*Math.sin(a);
  }
  // each block of 15 samples goes into 3 sums
  let ar = 0, ai = 0, br = 0, bi = 0;
  for (let b = 0, i = 0; b < ZOOM_BLOCKS; b++) {
    let pr = 0, pi = 0, qr = 0, qi = 0, rr = 0, ri = 0;
    for (let k = ZOOM - 1; k >= 0; k--, i++) {
      const x = rest[i];
      pr += x*zoomR[k]; pi += x*zoomI[k];
      qr += x*zoomR[k + ZOOM]; qi += x*zoomI[k + ZOOM];
      rr += x*zoomR[k + 2*ZOOM]; ri += x*zoomI[k + 2*ZOOM];
    }
    xr[b] = ar + pr; xi[b] = ai + pi;
    ar = br + qr; ai = bi + qi;
    br = rr; bi = ri;
  }
  xr[ZOOM_BLOCKS] = ar; xi[ZOOM_BLOCKS] = ai;
  xr[ZOOM_BLOCKS + 1] = br; xi[ZOOM_BLOCKS + 1] = bi;
  fft.run(ZOOM_BLOCKS + 2);
  const zr = fft.outR, zi = fft.outI;
  let sum = 0;
  for (let k = low; k <= high; k++) {
    const at = k % ZOOM_LEN;
    sum += (zr[at]*zr[at] + zi[at]*zi[at])*zoomGain[k < middle ? middle - k : k - middle];
  }
  return sum;
}

/** Power that is left in the band of the signal if it is removed at audio[at].
 *
 * With fix, that is the power of the whole signal, as in WSJT-X. By default it is what the
 * original express8 measured: an FFT over the first 7.5 s only, read at twice the frequency
 * of the signal, and raw samples past the end of the FFT. */
function powerLeft(audio, at, first, last, freq, fix) {
  amplitude(audio, at, normalFilter);
  // silence where the signal is outside the recording; after the signal it always is
  rest.fill(0, 0, Math.min(Math.max(first - at, 0), SIGNAL_SAMPLES));
  rest.fill(0, Math.min(Math.max(last - at, 0), SIGNAL_SAMPLES), SIGNAL_SAMPLES);
  removeFrom(audio, at, rest, 0, first, last);
  const df = Math.fround(SAMPLE_RATE/SLOT_SAMPLES);
  const low = Math.floor((freq - BAND_BELOW*BAUD)/df), high = Math.floor((freq + BAND_ABOVE*BAUD)/df);
  if (fix) return bandPower(low, high);
  const half = TRIAL_FFT, fft = trialFft ??= new FFT(half);
  for (let i = 0; i < half; i++) { fft.inR[i] = rest[2*i]; fft.inI[i] = rest[2*i + 1]; }
  fft.run();
  const zr = fft.outR, zi = fft.outI;
  let sum = 0;
  for (let i = low; i <= high; i++) {
    let re, im;
    if (i > half) { re = rest[2*i]; im = rest[2*i + 1]; }
    else {
      const a = i % half, b = (half - a) % half, c = Math.cos(Math.PI*i/half), s = -Math.sin(Math.PI*i/half);
      const dr = zi[a] + zi[b], di = zr[b] - zr[a];
      re = 0.5*(zr[a] + zr[b] + c*dr - s*di);
      im = 0.5*(zi[a] - zi[b] + c*di + s*dr);
    }
    sum += re*re + im*im;
  }
  return sum;
}

/** Removes a signal from audio[first ... last - 1].
 *   tones, freq, time: of the signal, time from the start of the recording
 *   refine: first find the start time that leaves the least power; fix: see powerLeft
 *   start: that start time if it is known already, as this function returned it
 *   long: use the longer filter
 * Returns the start time found, a place in audio, or null. */
export function subtractSignal(audio, first, last, {tones, freq, time}, {refine = false, fix = false, start = null, long = false} = {}) {
  // in single precision, so that it is the same sample as in the C version
  let at = first + Math.trunc(Math.fround(Math.fround(time)*SAMPLE_RATE) + 1) - 1;
  makePhasor(tones, freq);
  if (start !== null) at = start;
  else if (refine) {
    const [early, now, late] = Array.from({length: TRIALS}, (_, i) => powerLeft(audio, at + (i - 1)*TRIAL_STEP, first, last, freq, fix));
    const shift = -(late - early)/(2*(late + early - 2*now));           // the lowest point of a parabola
    if (!(Math.abs(shift) <= 1)) return null;
    at += Math.round(TRIAL_STEP*shift);
  }
  amplitude(audio, at, long ? longFilter : normalFilter);
  removeFrom(audio, at, audio, at, first, last);
  return at;
}

// ---- all signals at once -------------------------------------------------------------------
//
// With F the low-pass filter, F(x c_k*) is the amplitude a_k of signal k, but where signal l overlaps it that also has the
// share a_l F(c_l c_k*) of the other one, which is known but for a_l:
//
//     F(x c_k*) = a_k + sum over l of a_l G_kl,     G_kl = F(c_l c_k*)
//
// At every point of time these are as many equations as unknown amplitudes. They are solved in rounds: each amplitude from the
// newest values of the others (Gauss-Seidel). G is smooth and the phases of the signals differ slowly, so for G one sample of c in each
// block is enough, and one point in TOGETHER_BLOCKS blocks.

const SLOT_BLOCKS = SLOT_SAMPLES/SUB_BLOCK, POINT_SAMPLES = TOGETHER_BLOCKS*SUB_BLOCK, POINTS = Math.floor(SLOT_SAMPLES/POINT_SAMPLES) + 2;

/** F(y) at the points, from y in the middle of the blocks from ... to - 1 of the recording; it is 0 in the others */
function windowSums(yr, yi, from, to, outR, outI) {
  const {blocks, turnC, turnS} = normalFilter, half = blocks/2, hc = Math.cos(Math.PI/blocks), hs = Math.sin(Math.PI/blocks);
  let w0 = 0, w1 = 0, w2 = 0, w3 = 0, w4 = 0, w5 = 0;                    // sums of y, y cos, y sin over the blocks low ... high - 1
  for (let p = 0, at = 0, low = from, high = from; p < POINTS; p++, at += TOGETHER_BLOCKS) {
    const end = Math.min(at + half, to), start = Math.max(at - half, from);
    for (; high < end; high++) {
      const c = turnC[high % blocks], s = turnS[high % blocks], r = yr[high], q = yi[high];
      w0 += r; w1 += q; w2 += r*c; w3 += q*c; w4 += r*s; w5 += q*s;
    }
    for (; low < start && low < high; low++) {
      const c = turnC[low % blocks], s = turnS[low % blocks], r = yr[low], q = yi[low];
      w0 -= r; w1 -= q; w2 -= r*c; w3 -= q*c; w4 -= r*s; w5 -= q*s;
    }
    if (low >= high) w0 = w1 = w2 = w3 = w4 = w5 = 0;
    // seen from the edge of the block, half a block before its middle
    const c0 = turnC[at % blocks], s0 = turnS[at % blocks], c = c0*hc + s0*hs, s = s0*hc - c0*hs;
    outR[p] = (w0 + w2*c + w4*s)/blocks;
    outI[p] = (w1 + w3*c + w5*s)/blocks;
  }
}

/** Removes signals from audio[first ... last - 1], which has all of them. Each one has its tones, freq and start, see subtractSignal. */
export function subtractTogether(audio, first, last, signals) {
  const floats = size => new Float32Array(size), yr = floats(SLOT_BLOCKS), yi = floats(SLOT_BLOCKS), filled = floats(POINTS), nothing = floats(POINTS);
  const near = (a, b) => a !== b && Math.abs(a.freq - b.freq) < TOGETHER_NEAR;
  const stations = signals.map(signal => {
    const at = signal.start - first, blockOf = sample => Math.min(Math.max(Math.ceil((sample - SUB_BLOCK/2)/SUB_BLOCK), 0), SLOT_BLOCKS);
    const station = {signal, freq: signal.freq, others: [], overlaps: signals.some(s => near(s, signal)), from: blockOf(at), to: blockOf(at + SIGNAL_SAMPLES)};
    makePhasor(signal.tones, signal.freq);
    amplitude(audio, signal.start, normalFilter);
    station.ampR = Float64Array.from(ampR); station.ampI = Float64Array.from(ampI);     // at its own block edges
    if (!station.overlaps) return station;
    const cr = station.cr = floats(SLOT_BLOCKS), ci = station.ci = floats(SLOT_BLOCKS);         // one sample of c for each block of the recording
    yi.fill(0);
    for (let b = station.from; b < station.to; b++) {
      const i = b*SUB_BLOCK + SUB_BLOCK/2 - at;
      cr[b] = phasorR[i]; ci[b] = phasorI[i];
      yr[b] = cr[b]*cr[b] + ci[b]*ci[b];
    }
    windowSums(yr, yi, station.from, station.to, filled, nothing);
    // at the points: 1/F(|c|^2), or 0 where the signal is not, F(x c*) and the amplitude
    const share = station.share = floats(POINTS), mr = station.mr = floats(POINTS), mi = station.mi = floats(POINTS);
    station.zr = floats(POINTS); station.zi = floats(POINTS);
    for (let p = 0; p < POINTS; p++) {
      const u = (p*POINT_SAMPLES - at)/SUB_BLOCK, q = Math.floor(u), v = u - q;
      if (q < 0 || q >= SUB_BLOCKS || !(filled[p] > TOGETHER_LEAST)) continue;
      share[p] = 1/filled[p];
      mr[p] = ampR[q] + v*(ampR[q + 1] - ampR[q]);
      mi[p] = ampI[q] + v*(ampI[q + 1] - ampI[q]);
    }
    return station;
  });
  stations.forEach((a, k) => {
    for (const b of stations.slice(k + 1)) {
      if (!near(a, b)) continue;
      const from = Math.max(a.from, b.from), to = Math.max(Math.min(a.to, b.to), from), gr = floats(POINTS), gi = floats(POINTS);
      for (let i = from; i < to; i++) {
        yr[i] = b.cr[i]*a.cr[i] + b.ci[i]*a.ci[i];
        yi[i] = b.ci[i]*a.cr[i] - b.cr[i]*a.ci[i];
      }
      windowSums(yr, yi, from, to, gr, gi);
      a.others.push({other: b, gr, gi});
      b.others.push({other: a, gr, gi: gi.map(v => -v)});             // G_lk is the conjugate of G_kl
    }
  });
  const together = stations.filter(s => s.overlaps), sumR = floats(POINTS), sumI = floats(POINTS);
  for (let round = 0; round < TOGETHER_ROUNDS; round++) {
    for (const {others, share, mr, mi, zr, zi} of together) {
      sumR.fill(0); sumI.fill(0);
      for (const {other, gr, gi} of others) addShare(gr, gi, other.zr, other.zi, sumR, sumI);
      for (let p = 0; p < POINTS; p++) {
        zr[p] = (mr[p] - share[p]*sumR[p])/(1 + TOGETHER_DAMP);
        zi[p] = (mi[p] - share[p]*sumI[p])/(1 + TOGETHER_DAMP);
      }
    }
  }
  for (const s of stations) {
    const {signal, overlaps, mr, mi, zr, zi} = s;
    ampR.set(s.ampR); ampI.set(s.ampI);
    for (let q = 0, t = signal.start - first; overlaps && q <= SUB_BLOCKS; q++, t += SUB_BLOCK) {      // what the others have changed
      if (t < 0 || t >= SLOT_SAMPLES) continue;
      const p = Math.floor(t/POINT_SAMPLES), v = t/POINT_SAMPLES - p, r = zr[p] - mr[p], i = zi[p] - mi[p];
      ampR[q] += r + v*(zr[p + 1] - mr[p + 1] - r);
      ampI[q] += i + v*(zi[p + 1] - mi[p + 1] - i);
    }
    makePhasor(signal.tones, signal.freq);
    removeFrom(audio, signal.start, audio, signal.start, first, last);
  }
}
/** the share of another signal at each point */
function addShare(gr, gi, zr, zi, sumR, sumI) {
  for (let p = 0; p < POINTS; p++) {
    sumR[p] += gr[p]*zr[p] - gi[p]*zi[p];
    sumI[p] += gr[p]*zi[p] + gi[p]*zr[p];
  }
}
