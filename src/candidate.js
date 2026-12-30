// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// candidate.js -- demodulate and decode one candidate.
import * as C from './constants.js';
import {FFT} from './fft.js';
import {beliefPropagation, fewestFailed} from './bp.js';
import {orderedStatistics} from './osd.js';
import {encode} from './ldpc.js';
import {baseCall, isStandardCall, messageType, rareKind, pack, unpack} from './message.js';
import {Callsigns} from './callsigns.js';
import {ALL_MODELS, FIRST_ONLY, prepare, quickTest, track} from './track.js';

const {COSTAS, COSTAS_ARRAYS, COSTAS_LEN, COSTAS_STEP, DATA_SYMBOLS, DOWN_FFT, DOWN_SAMPLES, DOWN_SYMBOL, LDPC_N, SYMBOLS,
  SYMBOL_BITS, TAPER_BINS, TONES, TWO_PI, FREQ_OFFSETS, GRAY_MAP} = C;

export const FAILED_SYNC = 1, FAILED = 2;
const TOO_WEAK = 0;

/** the 79 tones of a message */
export function tonesOf(bits) {
  const word = encode(bits), tones = new Uint8Array(SYMBOLS);
  for (let a = 0; a < COSTAS_ARRAYS; a++) tones.set(COSTAS, a*COSTAS_STEP);
  for (let k = 0; k < DATA_SYMBOLS; k++) {
    const i = SYMBOL_BITS*k;
    tones[dataSymbol(k)] = GRAY_MAP[4*word[i] + 2*word[i + 1] + word[i + 2]];
  }
  return tones;
}
/** where data symbol k is among the 79 symbols */
const dataSymbol = k => k + COSTAS_LEN*(k < DATA_SYMBOLS/2 ? 1 : 2);

// ---- the band of the candidate at 200 samples per second ---------------------------

const PAD = 2*DOWN_SYMBOL;                 // zeros on both sides of the samples
const re = new Float64Array(DOWN_SAMPLES + 2*PAD), im = new Float64Array(re.length);
const fft = new FFT(DOWN_FFT);
const taper = Float64Array.from({length: TAPER_BINS + 1}, (_, i) => (1 + Math.cos(i*TWO_PI/2/TAPER_BINS))/2);
const DF = C.SAMPLE_RATE/C.BAND_FFT;

/** Cuts the band f0 - 1.5 ... f0 + 8.5 tones out of the spectrum of the recording, moves
 * f0 to zero and transforms back, into re and im. */
export function downsample(spectrum, f0) {
  const zero = Math.round(f0/DF), first = Math.round((f0 - C.BAND_BELOW*C.BAUD)/DF), last = Math.round((f0 + C.BAND_ABOVE*C.BAUD)/DF);
  const count = last - first + 1, below = zero - first;    // the first ones are negative frequencies
  const {re: sr, im: si} = spectrum, xr = fft.inI, xi = fft.inR;         // swapped: the inverse transform
  xr.fill(0, count - below, DOWN_FFT - below);
  xi.fill(0, count - below, DOWN_FFT - below);
  for (let q = 0; q < count; q++) {
    const edge = Math.min(q, count - 1 - q), t = edge <= TAPER_BINS ? taper[TAPER_BINS - edge] : 1;
    const i = q < below ? DOWN_FFT - below + q : q - below;
    xr[i] = sr[first + q]*t;
    xi[i] = si[first + q]*t;
  }
  fft.run(count - below, below);
  const yr = fft.outI, yi = fft.outR, scale = 1/Math.sqrt(C.BAND_FFT*DOWN_FFT);
  for (let i = 0; i < DOWN_SAMPLES; i++) { re[PAD + i] = yr[i]*scale; im[PAD + i] = yi[i]*scale; }
}

// ---- synchronisation ---------------------------------------------------------------

// e^(-2 pi i t k/32) for tone t and sample k
const toneR = new Float64Array(TONES*DOWN_SYMBOL), toneI = new Float64Array(TONES*DOWN_SYMBOL);
for (let t = 0; t < TONES; t++) {
  for (let k = 0; k < DOWN_SYMBOL; k++) {
    toneR[t*DOWN_SYMBOL + k] = Math.cos(TWO_PI*t*k/DOWN_SYMBOL);
    toneI[t*DOWN_SYMBOL + k] = -Math.sin(TWO_PI*t*k/DOWN_SYMBOL);
  }
}
const inside = at => at >= 0 && at + DOWN_SYMBOL <= DOWN_SAMPLES;
const LAST_START = DOWN_SAMPLES + DOWN_SYMBOL;

/** The start among from ... to where the sync tones have the most power. Between two
 * neighbouring starts each sum over 32 samples loses its first and gains one more. */
function bestStart(from, to, least) {
  const count = to - from + 1, power = new Float64Array(count);
  for (let a = 0; a < COSTAS_ARRAYS; a++) {
    for (let n = 0; n < COSTAS_LEN; n++) {
      const at = from + (n + a*COSTAS_STEP)*DOWN_SYMBOL, row = COSTAS[n]*DOWN_SYMBOL;
      if (at + count < 0 || at > LAST_START - count) continue;          // all of them outside
      let zr = 0, zi = 0;
      for (let k = 0, i = PAD + at; k < DOWN_SYMBOL; k++, i++) {
        const c = toneR[row + k], s = toneI[row + k];
        zr += re[i]*c - im[i]*s;
        zi += re[i]*s + im[i]*c;
      }
      for (let k = 0; ; k++) {
        if (inside(at + k)) power[k] += zr*zr + zi*zi;
        if (k === count - 1) break;
        const i = PAD + at + k, c = toneR[row + (k & 31)], s = toneI[row + (k & 31)];
        const dr = re[i + DOWN_SYMBOL] - re[i], di = im[i + DOWN_SYMBOL] - im[i];
        zr += dr*c - di*s;
        zi += dr*s + di*c;
      }
    }
  }
  let best = least, start = least === 0 ? 0 : from;
  for (let k = 0; k < count; k++) if (power[k] > best) { best = power[k]; start = from + k; }
  return start;
}

const SIDES = (FREQ_OFFSETS - 1)/2;      // offsets on each side of 0
const offsetR = new Float64Array((SIDES + 1)*DOWN_SYMBOL), offsetI = new Float64Array((SIDES + 1)*DOWN_SYMBOL);
for (let f = 0; f <= SIDES; f++) {
  for (let k = 0; k < DOWN_SYMBOL; k++) {
    offsetR[f*DOWN_SYMBOL + k] = Math.cos(TWO_PI*f*C.FREQ_STEP*k/C.DOWN_RATE);
    offsetI[f*DOWN_SYMBOL + k] = Math.sin(TWO_PI*f*C.FREQ_STEP*k/C.DOWN_RATE);
  }
}
const shiftedR = new Float64Array(DOWN_SYMBOL), shiftedI = new Float64Array(DOWN_SYMBOL);

/** The frequency offset, in steps, with the most power in the sync tones. Offsets f and -f
 * share their sums with cos and sin. */
function bestOffset(start) {
  const power = new Float64Array(FREQ_OFFSETS);
  for (let a = 0; a < COSTAS_ARRAYS; a++) {
    for (let n = 0; n < COSTAS_LEN; n++) {
      const at = start + (n + a*COSTAS_STEP)*DOWN_SYMBOL, row = COSTAS[n]*DOWN_SYMBOL;
      if (!inside(at)) continue;
      for (let k = 0, i = PAD + at; k < DOWN_SYMBOL; k++, i++) {
        const c = toneR[row + k], s = toneI[row + k];
        shiftedR[k] = re[i]*c - im[i]*s;
        shiftedI[k] = re[i]*s + im[i]*c;
      }
      for (let f = 0; f <= SIDES; f++) {
        let ar = 0, ai = 0, br = 0, bi = 0;
        for (let k = 0, o = f*DOWN_SYMBOL; k < DOWN_SYMBOL; k++, o++) {
          const c = offsetR[o], s = offsetI[o], x = shiftedR[k], y = shiftedI[k];
          ar += x*c; ai += y*c; br += x*s; bi += y*s;
        }
        power[SIDES + f] += (ar + bi)**2 + (ai - br)**2;
        if (f) power[SIDES - f] += (ar - bi)**2 + (ai + br)**2;
      }
    }
  }
  let best = 0, offset = 0;
  for (let f = 0; f < FREQ_OFFSETS; f++) if (power[f] > best) { best = power[f]; offset = f - SIDES; }
  return offset;
}

// ---- soft bits ---------------------------------------------------------------------

const HALF = Math.SQRT1_2;
const outR = new Float64Array(TONES), outI = new Float64Array(TONES);
const twiddleR = new Float64Array(3*TONES), twiddleI = new Float64Array(3*TONES);
for (let a = 1; a < 4; a++) {
  for (let k = 0; k < TONES; k++) {
    twiddleR[(a - 1)*TONES + k] = Math.cos(TWO_PI*a*k/DOWN_SYMBOL);
    twiddleI[(a - 1)*TONES + k] = -Math.sin(TWO_PI*a*k/DOWN_SYMBOL);
  }
}
const eightR = new Float64Array(TONES), eightI = new Float64Array(TONES);

/** Amplitudes of the 8 tones of the symbol at i, into outR and outI: bins 0-7 of a DFT of
 * 32 points, as 4 FFTs of 8 points and a sum with twiddle factors. */
function symbolTones(i) {
  for (let a = 0; a < 4; a++) {
    const p = i + a;
    const r0 = re[p], i0 = im[p], r1 = re[p + 4], i1 = im[p + 4], r2 = re[p + 8], i2 = im[p + 8], r3 = re[p + 12], i3 = im[p + 12];
    const r4 = re[p + 16], i4 = im[p + 16], r5 = re[p + 20], i5 = im[p + 20], r6 = re[p + 24], i6 = im[p + 24], r7 = re[p + 28], i7 = im[p + 28];
    const s0r = r0 + r4, s0i = i0 + i4, d0r = r0 - r4, d0i = i0 - i4, s1r = r1 + r5, s1i = i1 + i5, d1r = r1 - r5, d1i = i1 - i5;
    const s2r = r2 + r6, s2i = i2 + i6, d2r = r2 - r6, d2i = i2 - i6, s3r = r3 + r7, s3i = i3 + i7, d3r = r3 - r7, d3i = i3 - i7;
    const ar = s0r + s2r, ai = s0i + s2i, br = s1r + s3r, bi = s1i + s3i, cr = s0r - s2r, ci = s0i - s2i, dr = s1r - s3r, di = s1i - s3i;
    eightR[0] = ar + br; eightI[0] = ai + bi; eightR[4] = ar - br; eightI[4] = ai - bi;
    eightR[2] = cr + di; eightI[2] = ci - dr; eightR[6] = cr - di; eightI[6] = ci + dr;
    const mr = (d1r - d3r)*HALF, mi = (d1i - d3i)*HALF, qr = (d1r + d3r)*HALF, qi = (d1i + d3i)*HALF;
    const er = d0r + d2i, ei = d0i - d2r, fr = mr + qi, fi = mi - qr, gr = d0r - d2i, gi = d0i + d2r, hr = qi - mr, hi = -qr - mi;
    eightR[1] = er + fr; eightI[1] = ei + fi; eightR[5] = er - fr; eightI[5] = ei - fi;
    eightR[3] = gr + hr; eightI[3] = gi + hi; eightR[7] = gr - hr; eightI[7] = gi - hi;
    if (a === 0) for (let k = 0; k < TONES; k++) { outR[k] = eightR[k]; outI[k] = eightI[k]; }
    else for (let k = 0, w = (a - 1)*TONES; k < TONES; k++, w++) {
      const c = twiddleR[w], s = twiddleI[w];
      outR[k] += eightR[k]*c - eightI[k]*s;
      outI[k] += eightR[k]*s + eightI[k]*c;
    }
  }
}

/** mean power of a tone in the band of downsample(), for toneAmplitudes() */
export function bandNoise() {
  let power = 0;
  for (let i = PAD; i < PAD + DOWN_SAMPLES; i++) power += re[i]*re[i] + im[i]*im[i];
  return power/DOWN_SAMPLES*DOWN_SYMBOL*C.DOWN_RATE/((C.BAND_BELOW + C.BAND_ABOVE)*C.BAUD);
}
const noiseLevel = new Float64Array(SYMBOLS*TONES);
/** The amplitudes of all tones in the band of downsample(), for a signal that begins at start, into toR and toI. Each is divided by the noise:
 * the mean of half the power of the other tones and half of `noise`. 0 outside the recording. Returns the power of the noise for each */
export function toneAmplitudes(start, noise, toR, toI) {
  for (let k = 0, o = 0; k < SYMBOLS; k++, o += TONES) {
    const at = start + k*DOWN_SYMBOL;
    if (!inside(at)) { toR.fill(0, o, o + TONES); toI.fill(0, o, o + TONES); continue; }
    symbolTones(PAD + at);
    let sum = 0;
    for (let t = 0; t < TONES; t++) sum += outR[t]*outR[t] + outI[t]*outI[t];
    for (let t = 0; t < TONES; t++) {
      const x = outR[t], y = outI[t], level = (sum - x*x - y*y)*(0.5/(TONES - 1)) + 0.5*noise, scale = level > 0 ? 1/Math.sqrt(level) : 0;
      noiseLevel[o + t] = level;
      toR[o + t] = x*scale;
      toI[o + t] = y*scale;
    }
  }
  return noiseLevel;
}

const tonePower = new Float64Array(SYMBOLS*TONES);
const ampR = new Float64Array(SYMBOLS*TONES), ampI = new Float64Array(SYMBOLS*TONES);      // in the order of the bits they stand for
const savedPower = new Float64Array(SYMBOLS*TONES), savedR = new Float64Array(SYMBOLS*TONES), savedI = new Float64Array(SYMBOLS*TONES);
function demodulateSymbol(start, k) {
  const at = start + k*DOWN_SYMBOL, o = k*TONES;
  if (inside(at)) symbolTones(PAD + at);
  else { outR.fill(0); outI.fill(0); }
  for (let t = 0; t < TONES; t++) {
    const gray = GRAY_MAP[t];
    tonePower[o + t] = outR[t]*outR[t] + outI[t]*outI[t];
    ampR[o + t] = outR[gray];
    ampI[o + t] = outI[gray];
  }
}

/** Demodulates the 21 sync symbols; returns how many have their strongest tone in the
 * right place. */
function syncSymbols(start) {
  let good = 0;
  for (let a = 0; a < COSTAS_ARRAYS; a++) {
    for (let n = 0; n < COSTAS_LEN; n++) {
      const k = n + a*COSTAS_STEP, o = k*TONES;
      demodulateSymbol(start, k);
      let best = 0;
      for (let t = 1; t < TONES; t++) if (tonePower[o + t] > tonePower[o + best]) best = t;
      if (best === COSTAS[n]) good++;
    }
  }
  return good;
}

const llr = Array.from({length: C.LLR_SETS}, () => new Float64Array(LDPC_N));
const max = (a, b) => a > b ? a : b;
/** The three bits of a tone number: the strongest pattern with the bit set, minus the
 * strongest with it clear, from the largest power for each value of the number. ratio: gets
 * the same relative to the larger one. */
function bitMetrics(m, at, set, ratio, bit) {
  const m0 = m[at], m1 = m[at + 1], m2 = m[at + 2], m3 = m[at + 3], m4 = m[at + 4], m5 = m[at + 5], m6 = m[at + 6], m7 = m[at + 7];
  const a01 = max(m0, m1), a23 = max(m2, m3), a45 = max(m4, m5), a67 = max(m6, m7);
  putMetric(max(a45, a67), max(a01, a23), set, ratio, bit);
  putMetric(max(a23, a67), max(a01, a45), set, ratio, bit + 1);
  putMetric(max(max(m1, m3), max(m5, m7)), max(max(m0, m2), max(m4, m6)), set, ratio, bit + 2);
}
function putMetric(one, zero, set, ratio, bit) {
  if (bit >= LDPC_N) return;
  const a = Math.sqrt(one), b = Math.sqrt(zero);
  set[bit] = a - b;
  if (ratio) ratio[bit] = a > b ? (a - b)/a : b > 0 ? (a - b)/b : 0;
}
/** scales the values to the same spread */
function normalize(set) {
  let sum = 0, squares = 0;
  for (let i = 0; i < LDPC_N; i++) { sum += set[i]; squares += set[i]*set[i]; }
  const mean = sum/LDPC_N, square = squares/LDPC_N, variance = square - mean*mean;
  const scale = C.LLR_SCALE/Math.sqrt(variance > 0 ? variance : square);
  for (let i = 0; i < LDPC_N; i++) set[i] *= scale;
}

function dataSymbols(start) {
  for (let k = 0; k < DATA_SYMBOLS; k++) demodulateSymbol(start, dataSymbol(k));
}

const largest = new Float64Array(3*TONES); // for each symbol of a group and each of its tones
/** Soft bits from the data symbols: for groups of 1, 2 and 3 symbols, the largest power of
 * the sum of tone amplitudes over all tone patterns with a bit set, compared with the same
 * for the bit clear. The largest powers are kept per tone of each symbol, which serves all
 * its bits. A group that runs past the data borrows the next (sync) symbol, as in WSJT-X. */
function softBits() {
  const half = DATA_SYMBOLS/2, m = largest;
  for (let h = 0; h < 2; h++) {
    const first = dataSymbol(h*half), bit = h*half*SYMBOL_BITS;
    for (let k = 0; k < half; k++) {
      const o = (first + k)*TONES;
      for (let t = 0; t < TONES; t++) m[t] = ampR[o + t]*ampR[o + t] + ampI[o + t]*ampI[o + t];
      bitMetrics(m, 0, llr[0], llr[3], bit + SYMBOL_BITS*k);
    }
    for (let k = 0; k < half; k += 2) {
      const o = (first + k)*TONES, p = o + TONES;
      m.fill(-1);
      for (let i = 0; i < TONES; i++) {
        const xr = ampR[o + i], xi = ampI[o + i];
        let most = -1;
        for (let j = 0; j < TONES; j++) {
          const a = xr + ampR[p + j], b = xi + ampI[p + j], v = a*a + b*b;
          most = Math.max(v, most);
          m[TONES + j] = Math.max(v, m[TONES + j]);
        }
        m[i] = most;
      }
      for (let n = 0; n < 2; n++) bitMetrics(m, n*TONES, llr[1], null, bit + SYMBOL_BITS*(k + n));
    }
    for (let k = 0; k < half; k += 3) {
      const o = (first + k)*TONES, p = o + TONES, q = p + TONES;
      const c0 = ampR[q], c1 = ampR[q + 1], c2 = ampR[q + 2], c3 = ampR[q + 3];
      const c4 = ampR[q + 4], c5 = ampR[q + 5], c6 = ampR[q + 6], c7 = ampR[q + 7];
      const d0 = ampI[q], d1 = ampI[q + 1], d2 = ampI[q + 2], d3 = ampI[q + 3];
      const d4 = ampI[q + 4], d5 = ampI[q + 5], d6 = ampI[q + 6], d7 = ampI[q + 7];
      let m0 = -1, m1 = -1, m2 = -1, m3 = -1, m4 = -1, m5 = -1, m6 = -1, m7 = -1;
      m.fill(-1);
      for (let i = 0; i < TONES; i++) {
        let most = -1;
        for (let j = 0; j < TONES; j++) {
          const xr = ampR[o + i] + ampR[p + j], xi = ampI[o + i] + ampI[p + j];
          const v0 = (xr + c0)**2 + (xi + d0)**2, v1 = (xr + c1)**2 + (xi + d1)**2, v2 = (xr + c2)**2 + (xi + d2)**2;
          const v3 = (xr + c3)**2 + (xi + d3)**2, v4 = (xr + c4)**2 + (xi + d4)**2, v5 = (xr + c5)**2 + (xi + d5)**2;
          const v6 = (xr + c6)**2 + (xi + d6)**2, v7 = (xr + c7)**2 + (xi + d7)**2;
          m0 = Math.max(m0, v0); m1 = Math.max(m1, v1); m2 = Math.max(m2, v2); m3 = Math.max(m3, v3);
          m4 = Math.max(m4, v4); m5 = Math.max(m5, v5); m6 = Math.max(m6, v6); m7 = Math.max(m7, v7);
          const v = Math.max(Math.max(Math.max(v0, v1), Math.max(v2, v3)), Math.max(Math.max(v4, v5), Math.max(v6, v7)));
          most = Math.max(most, v);
          m[TONES + j] = Math.max(m[TONES + j], v);
        }
        m[i] = most;
      }
      m[2*TONES] = m0; m[2*TONES + 1] = m1; m[2*TONES + 2] = m2; m[2*TONES + 3] = m3;
      m[2*TONES + 4] = m4; m[2*TONES + 5] = m5; m[2*TONES + 6] = m6; m[2*TONES + 7] = m7;
      for (let n = 0; n < 3; n++) bitMetrics(m, n*TONES, llr[2], null, bit + SYMBOL_BITS*(k + n));
    }
  }
  for (const set of llr) normalize(set);
}

// ---- a-priori information ------------------------------------------------------------

/** What is known about messages from the state of the contact: for each AP type the known
 * bits as {bits, known}. */
export function aprioriMessages({myCall, hisCall, qsoState}) {
  const calls = new Callsigns(), types = [], all = C.MSG_BITS;
  const put = (type, message, known) => types.push({type, bits: pack(message, calls),
    known: Uint8Array.from({length: LDPC_N}, (_, i) => known(i) ? 1 : 0)});
  const typeBits = i => i >= C.I3_BIT && i < all;
  for (const type of C.AP_TYPES[qsoState]) {
    if (type === C.AP_CQ) { put(type, 'CQ K1ABC FN42', i => i < C.AP_CALL_BITS || typeBits(i)); continue; }
    if (!myCall) continue;
    // as they are sent: a callsign that does not fit the standard form is hashed
    const mine = isStandardCall(myCall) ? myCall : `<${myCall}>`, message = end => `${mine} ${hisCall || C.AP_DUMMY_CALL} ${end}`;
    if (messageType(pack(message('RRR'), calls)).i3 !== C.I3_STANDARD) continue;
    if (type === C.AP_MYCALL) put(type, message('RRR'), i => i < C.AP_CALL_BITS || typeBits(i));
    else if (!hisCall || !baseCall(hisCall)) continue;
    else if (type === C.AP_BOTH_CALLS) put(type, message('RRR'), i => i < 2*C.AP_CALL_BITS || typeBits(i));
    else if (type === C.AP_RR73_REPORT) {  // the number after that of RRR
      put(C.AP_RR73, message('RRR'), i => i < all);
      types.at(-1).bits[C.I3_BIT - 1] = 1;
    } else put(type, message({[C.AP_RRR]: 'RRR', [C.AP_73]: '73', [C.AP_RR73]: 'RR73'}[type]), i => i < all);
  }
  return types;
}

const withKnown = new Float64Array(LDPC_N);
/** the soft bits with the known ones made certain */
function insertKnown({bits, known}, set = llr[0]) {
  let most = 0;
  for (let i = 0; i < LDPC_N; i++) most = Math.max(most, Math.abs(set[i]));
  for (let i = 0; i < LDPC_N; i++) withKnown[i] = known[i] ? C.AP_LLR_GAIN*most*(bits[i] ? 1 : -1) : set[i];
  return withKnown;
}

// ---- error correction ----------------------------------------------------------------

const word = new Uint8Array(LDPC_N), sums = Array.from({length: C.OSD_MAX_TRIES}, () => new Float64Array(LDPC_N));
const NO_OSD = -1, OSD_ON_BITS = 0;       // otherwise the number of sums from belief propagation that OSD tries
const triesAt = {[C.DEPTH_FAST]: NO_OSD, [C.DEPTH_NORMAL]: OSD_ON_BITS, [C.DEPTH_DEEP]: C.OSD_TRIES_DEEP};

// the information in a soft bit, in bits, by the size of its log-likelihood ratio: 1 if it is certain, 0 if it may be anything
const informationOf = Float64Array.from({length: C.INFORMATION_SIZE + 1}, (_, i) => {
  const wrong = 1/(1 + Math.exp(i/C.INFORMATION_STEPS));
  return 1 + wrong*Math.log2(wrong) + (1 - wrong)*Math.log2(1 - wrong);
});
function information(set) {
  let sum = 0;
  for (let i = 0; i < LDPC_N; i++) {
    const at = Math.abs(set[i])*C.INFORMATION_STEPS, k = Math.floor(at);
    sum += at < C.INFORMATION_SIZE ? informationOf[k] + (at - k)*(informationOf[k + 1] - informationOf[k]) : 1;
  }
  return sum;
}
let promise = 0;                           // of the last soft bits for which no codeword was found, if they had a limit
let hoped = 0;                             // the same, but also if a codeword was found by OSD and is no message

/** Finds the codeword for a set of soft bits and writes it to word. Returns the number of
 * errors corrected and their weight, or null. learnt: see beliefPropagation. OSD takes most of the time. It is left out if the soft
 * bits promise less than least: their information, less the fewest failed checks of belief propagation. All but the first of its
 * attempts need still more, OSD_LEAST_MORE. from: leave out this many attempts, which have failed on the same soft bits before. */
function correct(set, known, tries, learnt = null, least = -Infinity, from = 0) {
  promise = Infinity;
  hoped = C.TRACK_LEAST_ROUNDS;
  const tried = sums.slice(0, Math.max(tries, 0));
  let errors = 0;
  if (beliefPropagation(set, known, tried, word, learnt)) {
    for (let i = 0; i < LDPC_N; i++) if (word[i] ? set[i] < 0 : set[i] > 0) errors++;
  } else {
    const hope = tries === NO_OSD || least === -Infinity ? Infinity : information(set) - fewestFailed();
    hoped = hope;
    if (hope < least) { promise = hope; return null; }
    const attempts = tries === OSD_ON_BITS ? 1 : hope < C.OSD_LEAST_MORE ? Math.min(tried.length, 1) : tried.length;
    for (let i = from; i < attempts; i++) if ((errors = orderedStatistics(tries === OSD_ON_BITS ? set : tried[i], known, word)) > 0) break;
    if (errors <= 0) { promise = hope; return null; }
  }
  let distance = 0;
  for (let i = 0; i < LDPC_N; i++) if ((set[i] >= 0 ? 1 : 0) !== word[i]) distance += Math.abs(set[i]);
  return errors > C.MAX_HARD_ERRORS || !word.includes(1) ? null : {errors, distance};
}

const tracked = new Float64Array(LDPC_N), learnt = new Float64Array(LDPC_N), prior = new Float64Array(LDPC_N);

/** Is there a signal at all? If so, tracked gets the soft bits of the channel tracker. */
function trackSignal() {
  if (quickTest(tonePower) < C.TRACK_QUICK) return false;
  prepare(tonePower, ampR, ampI);
  return track(FIRST_ONLY, null, null, null) >= C.TRACK_FIRST && track(ALL_MODELS, null, null, tracked) >= C.TRACK_ALL;
}

let firstHope = 0;                         // what the soft bits of its first round promised

/** Error correction of the soft bits of the tracker. If it fails, what it has learnt about the bits helps the tracker
 * to tell the tones apart, and it tries again, unless the soft bits are hopeless. from: see correct */
function correctTracked(tries, from) {
  const set = tracked.slice();
  learnt.fill(0);                           // belief propagation can end before it is written
  let found = correct(set, null, tries, learnt, C.TRACK_LEAST_FIRST, from);
  firstHope = hoped;
  if (!found && promise < C.TRACK_LEAST_ROUNDS) return null;
  for (let round = 1; round <= C.TRACK_ROUNDS && !found; round++) {
    for (let i = 0; i < LDPC_N; i++) prior[i] = Math.max(Math.min(C.TRACK_FEEDBACK*(learnt[i] - set[i]), C.TRACK_FEEDBACK_MAX), -C.TRACK_FEEDBACK_MAX);
    track(ALL_MODELS, null, prior, set);
    found = correct(set, null, round === C.TRACK_ROUNDS ? tries : NO_OSD, learnt, C.TRACK_LEAST_LAST, from);
  }
  return found;
}

/** The soft bits of the tracker with the known ones made certain. Known bits mean known tones, which help it like the sync
 * symbols do. */
function trackKnown(message) {
  const set = new Float64Array(LDPC_N);
  for (let i = 0; i < LDPC_N; i++) prior[i] = !message.known[i] ? 0 : message.bits[i] ? C.TRACK_KNOWN : -C.TRACK_KNOWN;
  prepare(tonePower, ampR, ampI);
  track(ALL_MODELS, null, prior, set);
  return insertKnown(message, set);
}

/** Is this message a much better explanation of the recording than a random one? The error correction finds some codeword
 * near any soft bits if it searches long enough. Among 2^77 messages one is by chance better than the average by a factor of
 * 2^77, so a real one has to be better than that; by less if some bits were known. slack: a real one between strong
 * neighbours can miss that by a little. */
function believable(tones, known, slack, share) {
  const unknown = known ? known.subarray(0, C.MSG_BITS).filter(k => !k).length : C.MSG_BITS;
  prepare(tonePower, ampR, ampI, tones);
  const message = track(ALL_MODELS, tones, null, null), any = track(ALL_MODELS, null, null, null);
  prepare(tonePower, ampR, ampI);          // as it was
  return message - any - Math.LN2*unknown >= -slack - share*any;
}

/** Signal-to-noise ratio in dB. noise: power of the noise in a bin of the sync search */
function snrOf(tones, noise) {
  let signal = 0;
  for (let k = 0; k < SYMBOLS; k++) signal += tonePower[k*TONES + tones[k]];
  return snrOfPower(signal, noise);
}
export function snrOfPower(signal, noise) {
  const ratio = signal/noise/C.SNR_NOISE_SCALE - 1;
  return C.DB_PER_BEL*Math.log10(ratio > C.SNR_RATIO_MIN ? ratio : C.SNR_RATIO_FLOOR) - C.SNR_BANDWIDTH_DB;
}

// The sets of soft bits: 0 is from 1 symbol, which is enough for strong signals, so with the tracker OSD is left out there. After those of
// the tracker the rest finds few more, so depth 2 leaves it out, and depth 3 only tries it if the tracker's promise much.
const SETS_NORMAL = [0, 1, 2, 3], SETS_EXTRA = [0, C.TRACK_LLR], SETS_EXTRA_DEEP = [0, C.TRACK_LLR, 1, 2, 3];
const SETS_OTHER = SETS_EXTRA_DEEP.slice(2);
const SETS_SHIFTED = [1, 2];               // a small change of frequency only matters over 2 or 3 symbols

/** The error correction has found a codeword, in word: is it a message? Returns the signal, null if not, or TOO_WEAK if other
 * soft bits will not help. What only depth 3 or a second try finds is checked more strictly. So are free texts and the kinds of rareKind(),
 * because random bits often are one. apriori: see aprioriMessages. A weak signal that only the lower noise level lets through gets the
 * mark extra, see decoder.js. */
function accept(found, {freq, time, good}, apriori, second, noise, {depth, extraDeep, calls}) {
  const bits = word.slice(0, C.MSG_BITS);
  if (unpack(bits, calls, {learn: false}) === null) return null;
  const tones = tonesOf(bits), snr = snrOf(tones, noise.printed);
  if (found.errors > C.TRACK_CHECK_ERRORS_RARE) {
    const {i3, n3} = messageType(bits), freeText = i3 === C.I3_N3 && (n3 === C.N3_FREE_TEXT || n3 === C.N3_TELEMETRY), rare = rareKind(bits);
    const [slack, share] = rare ? [-C.TRACK_CHECK_LEAST_RARE, 0] : freeText ? [-C.TRACK_CHECK_LEAST_TEXT, 0] : [C.TRACK_CHECK_SLACK, C.TRACK_CHECK_SHARE];
    const check = rare || freeText || (found.errors > C.TRACK_CHECK_ERRORS && (extraDeep || second || depth === C.DEPTH_DEEP));
    if (check && !believable(tones, apriori && apriori.known, slack, share)) return null;
  }
  const extra = good <= C.SYNC_WEAK && snr < C.SNR_MIN;
  if (extra && snrOf(tones, noise.least) < C.SNR_MIN) return TOO_WEAK;
  return {extra, bits, tones, freq, time, snr: Math.max(snr, C.SNR_MIN), ...found, ap: apriori ? apriori.type : 0};
}

/** Noise of each tone relative to the mean, from the weakest of its powers: the signal is in it only now and then. */
function unevenNoise() {
  const calm = Array.from({length: TONES}, (_, t) => {
    const powers = [];
    for (let k = 0; k < SYMBOLS; k++) {
      const o = k*TONES, inside = tonePower[o] + tonePower[o + 1] !== 0;       // of the recording
      if (inside && C.COSTAS[k % C.COSTAS_STEP] !== t) powers.push(tonePower[o + t]);
    }
    const few = Math.trunc(Math.fround(Math.fround(C.TRACK_CALM)*powers.length));
    return few ? powers.sort((a, b) => a - b).slice(0, few).reduce((a, b) => a + b, 0)/few : 0;
  });
  const mean = calm.reduce((a, b) => a + b, 0)/TONES;
  return calm.map(v => mean > 0 ? Math.max(v/mean, C.TRACK_UNEVEN_MIN) : 1);
}

// A signal that only the lower noise level lets through is kept here, but what else there is to try may find a better one.
let kept = null;
function take(result) {
  if (!result || !result.extra) return result || null;
  kept ??= result;
  return null;
}

/** A signal is there, but it did not decode. Try again as if other stations were in the way: ways has {hit: true} for single tones that
 * are hit by them and {uneven} for different noise in each tone. from: see correct. Returns the signal or null. */
function tryWithInterference(ways, signal, noise, tries, from, context) {
  for (const way of ways) {
    prepare(tonePower, ampR, ampI, null, way);
    if (track(ALL_MODELS, null, null, tracked) < C.TRACK_ALL) continue;
    const found = correctTracked(tries, from), result = take(found && accept(found, signal, null, true, noise, context));
    if (result) return result;
  }
  return null;
}

const timeOf = start => Math.fround((start - 1)*Math.fround(1/C.DOWN_RATE));        // see subtractSignal

/** A signal is there, but it did not decode. The best time and frequency for the sync symbols is not always the best for the
 * others: another signal, noise or fading may have moved it. So try again a little beside it. re and im hold its band. from: see correct;
 * only for the tries that depth 2 makes, too.
 * Returns the signal or null. */
function secondTry(spectrum, start, freq, noise, tries, from, context) {
  const {depth, extraDeep} = context, deep = depth === C.DEPTH_DEEP;
  const steps = extraDeep ? C.TRACK_TRY_STEPS : C.SECOND_TRY_STEPS, count = extraDeep ? C.TRACK_TRIES : C.SECOND_TRIES;
  let shift = 0;                           // of the band in re and im
  for (const [i, [later, higher]] of (deep ? steps : steps.slice(0, count)).entries()) {
    const at = start + later, near = freq + higher*C.SECOND_TRY_HZ;
    if (higher !== shift) downsample(spectrum, near);
    shift = higher;
    const good = syncSymbols(at), signal = {freq: near, time: timeOf(at), good};
    if (good <= C.SYNC_REJECT) continue;
    dataSymbols(at);
    if (extraDeep) {
      prepare(tonePower, ampR, ampI);
      if (track(ALL_MODELS, null, null, tracked) < C.TRACK_ALL) continue;
      const found = correctTracked(tries, i < count ? from : 0), result = take(found && accept(found, signal, null, true, noise, context));
      if (result) return result;
      continue;
    }
    softBits();
    for (const set of higher ? SETS_SHIFTED : SETS_NORMAL) {
      const found = correct(llr[set], null, OSD_ON_BITS), result = take(found && accept(found, signal, null, true, noise, context));
      if (result) return result;
    }
  }
  return null;
}

/** Decodes one candidate.
 *   spectrum: of the recording, {re, im}
 *   freq, time: of the candidate; noise: power of the noise in a bin of the sync search, {printed: for the SNR, least: the lowest it may be}
 *   again: the tracker of depth 2 has failed with it on the same data
 *   context: {depth, extraDeep, calls, apriori, qsoFreq}, apriori from aprioriMessages() or null
 * Returns {bits, tones, freq, time, snr, errors, distance, ap, extra, tried}, or {failed}, where failed is
 * FAILED_SYNC, FAILED or 0 (may succeed if tried again). extra: only the methods that came last have found it, see decoder.js; tried is then
 * what failed would be without them. */
export function decodeCandidate(spectrum, {freq, time, noise, again: triedBefore = false}, context) {
  const {depth, extraDeep, apriori, qsoFreq} = context;
  downsample(spectrum, freq);
  const nominal = Math.round((time + C.NOMINAL_START)*C.DOWN_RATE);
  let start = bestStart(nominal - C.TIME_SEARCH, nominal + C.TIME_SEARCH, 0);
  const offset = bestOffset(start);
  if (offset) {
    freq += offset*C.FREQ_STEP;
    downsample(spectrum, freq);
  }
  start = bestStart(start - C.TIME_REFINE, start + C.TIME_REFINE, -1);
  const good = syncSymbols(start);
  if (good <= C.SYNC_REJECT) return {failed: FAILED_SYNC};
  dataSymbols(start);
  softBits();
  kept = null;
  let sets = SETS_NORMAL, tries = triesAt[depth];
  if (extraDeep) {
    const deep = depth === C.DEPTH_DEEP;
    sets = deep ? SETS_EXTRA_DEEP : SETS_EXTRA;
    tries = deep ? C.OSD_MAX_TRIES : C.TRACK_OSD_TRIES;
    if (!trackSignal()) {
      if (Math.abs(freq - qsoFreq) > C.QSO_NEAR) return {failed: FAILED_SYNC};
      if (!apriori) return {failed: FAILED};
      sets = [];                           // near the contact, known bits may still help
    }
  }
  const signal = {freq, time: timeOf(start), good}, from = triedBefore && tries > C.TRACK_OSD_TRIES ? C.TRACK_OSD_TRIES : 0;     // these have failed
  for (const pass of [...sets, ...apriori ?? []]) {
    if (extraDeep && SETS_OTHER.includes(pass) && firstHope < C.TRACK_LEAST_OTHERS) continue;
    const extra = typeof pass === 'object' ? pass : null;
    if (extra && extra.type >= C.AP_BOTH_CALLS && Math.abs(freq - qsoFreq) > C.AP_WIDTH) continue;
    const found = extra ? correct(extraDeep ? trackKnown(extra) : insertKnown(extra), extra.known, tries)
      : pass === C.TRACK_LLR ? correctTracked(tries, from) : correct(llr[pass], null, extraDeep && pass === 0 ? NO_OSD : tries);
    const result = found && accept(found, signal, extra, false, noise, context);
    if (result === TOO_WEAK) return {failed: 0};
    if (result) return result;
  }
  // the tracker has told that there is a signal; without it, enough sync symbols have to be right
  const again = depth !== C.DEPTH_FAST && (extraDeep ? sets.length > 0 : good >= C.SYNC_SECOND_TRY);
  const tried = apriori ? 0 : FAILED;
  if (!again) return {failed: tried};
  let uneven = null;
  if (extraDeep) {
    uneven = unevenNoise();
    const result = tryWithInterference([{hit: true}, {uneven}], signal, noise, tries, from, context);
    if (result) return result;
    savedPower.set(tonePower); savedR.set(ampR); savedI.set(ampI);
  }
  const result = secondTry(spectrum, start, freq, noise, tries, from, context);
  if (result) return result;
  if (extraDeep && !kept) {
    tonePower.set(savedPower); ampR.set(savedR); ampI.set(savedI);       // as it was before the second tries
    kept = tryWithInterference([{hit: true, uneven}], signal, noise, tries, from, context) ?? kept;
  }
  return kept ? {...kept, extra: true, tried} : {failed: tried};
}
