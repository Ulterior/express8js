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
// The last stage of extraDeep uses a longer window. It follows a changing amplitude less well, but leaves alone what a second
// station only a few Hz away adds to it.
import {BAND_ABOVE, BAND_BELOW, BAUD, ERF_FRACTIONS, ERF_PRECISION, ERF_SERIES_END, FILTER_LEN, FILTER_LEN_LONG, GFSK_BT, PHASE_BLOCK, PULSE_FLAT, RAMP_FRACTION, SAMPLE_RATE,
  SIGNAL_SAMPLES, SLOT_SAMPLES, SUB_BLOCK, SUB_BLOCKS, SYMBOLS, SYMBOL_SAMPLES, TONES, TRIALS, TRIAL_FFT, TRIAL_FFT_FIX,
  TRIAL_STEP, TWO_PI} from './constants.js';
import {FFT} from './fft.js';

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

const lineAt = Float64Array.from({length: SUB_BLOCK}, (_, i) => i/SUB_BLOCK);

/** A filter with a window of length + 1 samples: a turn over the window within a block and at each block, the sum of the
 * window, and the gain at the q-th block edge from the start and the end, where part of the window hangs over it. */
function makeFilter(length) {
  const blocks = length/SUB_BLOCK, sum = length/2;
  const table = (size, f) => Float64Array.from({length: size}, (_, i) => f(TWO_PI*i/(size === SUB_BLOCK ? length : blocks)));
  const endGain = last => {
    const gains = new Float64Array(blocks/2 + 1);
    let over = 0, j = length/2;
    for (let q = blocks/2; q >= 0; q--) {
      for (; j >= q*SUB_BLOCK - last; j--) over += Math.cos(Math.PI*j/length)**2;
      gains[q] = 1/(1 - over/sum);
    }
    return gains;
  };
  return {blocks, sum, blockC: table(SUB_BLOCK, Math.cos), blockS: table(SUB_BLOCK, Math.sin), turnC: table(blocks, Math.cos),
    turnS: table(blocks, Math.sin), startGain: endGain(0), stopGain: endGain(1)};
}
const normalFilter = makeFilter(FILTER_LEN), longFilter = makeFilter(FILTER_LEN_LONG);

const SUMS = 6;                            // sums of y, y cos and y sin, real and imaginary parts
const totals = new Float64Array(SUMS*(SUB_BLOCKS + 1));
const ampR = new Float64Array(SUB_BLOCKS + 1), ampI = new Float64Array(SUB_BLOCKS + 1);

/** the amplitude of the signal at the block edges, if it starts at audio[at] */
function amplitude(audio, at, {blocks, sum, blockC, blockS, turnC, turnS, startGain, stopGain}) {
  const half = blocks/2;
  for (let b = 0, o = 0; b < SUB_BLOCKS; b++, o += SUMS) {
    let yr = 0, yi = 0, cr = 0, ci = 0, sr = 0, si = 0;
    for (let t = 0, i = b*SUB_BLOCK; t < SUB_BLOCK; t++, i++) {
      const x = audio[at + i], r = x*phasorR[i], q = -x*phasorI[i], c = blockC[t], s = blockS[t];
      yr += r; yi += q; cr += r*c; ci += q*c; sr += r*s; si += q*s;
    }
    const c = turnC[b % blocks], s = turnS[b % blocks];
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
    for (let i = from; i < end; i++) {
      const f = lineAt[i - start];
      out[to + i] = audio[at + i] - 2*((r0 + dr*f)*phasorR[i] - (q0 + dq*f)*phasorI[i]);
    }
  }
}

// ---- the start time ------------------------------------------------------------------------

const trialFft = {};
const rest = new Float32Array(SLOT_SAMPLES + 2);

/** Power that is left in the band of the signal if it is removed at audio[at].
 *
 * With fix, that is the power of the whole signal, as in WSJT-X. By default it is what the
 * original express8 measured: an FFT over the first 7.5 s only, read at twice the frequency
 * of the signal, and raw samples past the end of the FFT. */
function powerLeft(audio, at, first, last, freq, fix) {
  const half = fix ? TRIAL_FFT_FIX : TRIAL_FFT, fft = trialFft[half] ??= new FFT(half);
  amplitude(audio, at, normalFilter);
  // silence where the signal is outside the recording; after the signal it always is
  rest.fill(0, 0, Math.min(Math.max(first - at, 0), SIGNAL_SAMPLES));
  rest.fill(0, Math.min(Math.max(last - at, 0), SIGNAL_SAMPLES), SIGNAL_SAMPLES);
  removeFrom(audio, at, rest, 0, first, last);
  for (let i = 0; i < half; i++) { fft.inR[i] = rest[2*i]; fft.inI[i] = rest[2*i + 1]; }
  fft.run();
  const zr = fft.outR, zi = fft.outI, df = Math.fround(SAMPLE_RATE/SLOT_SAMPLES);
  const low = Math.floor((freq - BAND_BELOW*BAUD)/df), high = Math.floor((freq + BAND_ABOVE*BAUD)/df);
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
