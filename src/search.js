// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// search.js -- everything a decoding pass derives from the audio as a whole: the noise
// baseline, and the candidates, which are places in time and frequency that match the
// Costas arrays of a signal.
import {BASE_SPECTRA, COSTAS, COSTAS_LEN, COSTAS_STEP, DUP_FREQ, DUP_TIME, MAX_CANDIDATES, NUTTALL,
  QSO_NEAR, SPEC_BINS, SPEC_DF, SPEC_FFT, SPEC_SCALE, SPEC_STEP, SAMPLE_RATE, SYMBOL_SAMPLES, SYMBOL_STEPS, SYNC_LAG_MAX,
  SYNC_LAG_NEAR, SYNC_LAG_START, SYNC_PAD, SYNC_PAD_END, SYNC_PERCENTILE, SYNC_SPECTRA, TWO_PI, WINDOW_SCALE} from './constants.js';
import {PowerSpectrum} from './fft.js';
import {noiseBaseline} from './baseline.js';

/** Nuttall window */
export function nuttallWindow(length) {
  return Float64Array.from({length}, (_, i) => NUTTALL.reduce((sum, a, k) => sum + a*Math.cos(k*TWO_PI*i/length), 0));
}

const LAGS = 2*SYNC_LAG_MAX + 1;
const TOP_TONE = 2*(COSTAS_LEN - 1);       // highest tone of a Costas array, in bins
const ARRAY_STEP = SYMBOL_STEPS*COSTAS_STEP;            // spectra from one Costas array to the next
// Spectra are kept by bin, one row per bin. The rows have zeros at both ends for lags
// that run off the recording.
const FIRST = -SYNC_LAG_MAX + SYNC_LAG_START - 1;       // spectrum of the first symbol at the first lag
const PAD = SYNC_PAD;                      // at least -FIRST
const ROW = PAD + SYNC_SPECTRA + SYNC_PAD_END;
const TONE_SPAN = SYMBOL_STEPS*COSTAS_LEN;

export class Search {
  #spectrum = new PowerSpectrum(SPEC_FFT);
  #window = nuttallWindow(SPEC_FFT);
  #rows = new Float32Array((SPEC_BINS + TOP_TONE + 1)*ROW);
  #line = new Float32Array(SPEC_BINS);
  #tones = new Float64Array(ROW + TONE_SPAN);
  #pairs = new Float64Array(ROW + TONE_SPAN);

  constructor() {
    const sum = this.#window.reduce((a, b) => a + b, 0);
    for (let i = 0; i < SPEC_FFT; i++) this.#window[i] *= 2*SYMBOL_SAMPLES/WINDOW_SCALE/sum;
  }

  /** noise level in dB of the bins low ... high, see noiseBaseline; audio starts at audio[at] */
  baseline(audio, at, low, high) {
    const sum = new Float64Array(SPEC_BINS), line = this.#line;
    for (let j = 0; j < BASE_SPECTRA; j++) {
      this.#spectrum.run(audio, at + j*SPEC_BINS, SPEC_FFT, this.#window, line, 0, SPEC_BINS, 1);
      for (let i = 0; i < SPEC_BINS; i++) sum[i] += line[i];
    }
    return noiseBaseline(sum, low, high);
  }

  /** spectra of the bins from low on, at steps of 1/4 symbol */
  #spectra(audio, at, low, count) {
    const rows = this.#rows, line = this.#line, last = Math.min(low + count - 1, SPEC_BINS);
    if (low + count - 1 > last) rows.fill(0, (last - low + 1)*ROW, count*ROW);
    for (let m = 0; m < SYNC_SPECTRA; m++) {
      this.#spectrum.run(audio, at + m*SPEC_STEP, SYMBOL_SAMPLES, null, line, 0, last, SPEC_SCALE);
      for (let i = low - 1, o = PAD + m; i < last; i++, o += ROW) rows[o] = line[i];
    }
  }

  /** For each bin the best match with the Costas arrays, near the nominal time and
   * anywhere, and its lag. The match is the power of the 21 sync tones relative to the
   * mean of the other tones; the first array may be missing. */
  #match(audio, at, low, count) {
    this.#spectra(audio, at, low, count + TOP_TONE);
    const s = this.#rows, tones = this.#tones, pairs = this.#pairs, others = COSTAS_LEN - 1;
    const near = new Float64Array(count), any = new Float64Array(count), nearLag = new Int32Array(count), anyLag = new Int32Array(count);
    // where the 7 tones are, relative to the first bin and spectrum
    const [o0, o1, o2, o3, o4, o5, o6] = COSTAS.map((tone, n) => 2*tone*ROW + SYMBOL_STEPS*n);
    const n2 = 2*SYMBOL_STEPS, n4 = 4*SYMBOL_STEPS, n6 = 6*SYMBOL_STEPS;        // 2, 4 and 6 symbols
    const r1 = 2*ROW, r2 = 4*ROW, r3 = 6*ROW, r4 = 8*ROW, r5 = 10*ROW, r6 = 12*ROW;
    for (let i = 0; i < count; i++) {
      const row = i*ROW;
      for (let m = 0; m < ROW; m++) {      // the 7 tones together, and two symbols of them
        const a = row + m;
        tones[m] = s[a] + s[a + r1] + s[a + r2] + s[a + r3] + s[a + r4] + s[a + r5] + s[a + r6];
      }
      for (let m = 0; m < ROW; m++) pairs[m] = tones[m] + tones[m + SYMBOL_STEPS];
      let best = 0, bestLag = 0, best2 = 0, bestLag2 = 0;
      for (let j = 0; j < LAGS; j++) {
        const a = PAD + FIRST + j, b = a + ARRAY_STEP, c = b + ARRAY_STEP, p = row + a, q = row + b, r = row + c;
        const first = s[p + o0] + s[p + o1] + s[p + o2] + s[p + o3] + s[p + o4] + s[p + o5] + s[p + o6];
        const rest = s[q + o0] + s[q + o1] + s[q + o2] + s[q + o3] + s[q + o4] + s[q + o5] + s[q + o6]
          + s[r + o0] + s[r + o1] + s[r + o2] + s[r + o3] + s[r + o4] + s[r + o5] + s[r + o6];
        const allFirst = pairs[a] + pairs[a + n2] + pairs[a + n4] + tones[a + n6];
        const allRest = pairs[b] + pairs[b + n2] + pairs[b + n4] + tones[b + n6]
          + pairs[c] + pairs[c + n2] + pairs[c + n4] + tones[c + n6];
        const all3 = first + rest, three = all3*others/(allFirst + allRest - all3), two = rest*others/(allRest - rest);
        const v = three > two ? three : two, lag = j - SYNC_LAG_MAX;
        if (j === 0 || v > best2) { best2 = v; bestLag2 = lag; }
        if (lag === -SYNC_LAG_NEAR || (lag > -SYNC_LAG_NEAR && lag <= SYNC_LAG_NEAR && v > best)) { best = v; bestLag = lag; }
      }
      near[i] = best; nearLag[i] = bestLag; any[i] = best2; anyLag[i] = bestLag2;
    }
    return {near, nearLag, any, anyLag};
  }

  /** The candidates {freq, time, sync} between two bins, the most promising first, and the
   * match of each bin. qso: this frequency is tried first. */
  candidates(audio, at, low, high, threshold, qso) {
    const count = high - low + 1, rank = Math.round(SYNC_PERCENTILE*count);
    const {near, nearLag, any, anyLag} = this.#match(audio, at, low, count);
    const level = near.slice().sort()[rank - 1], level2 = any.slice().sort()[rank - 1];
    for (let i = 0; i < count; i++) { near[i] /= level; any[i] /= level2; }

    // strongest bins first: the best lag near the nominal time, and the best anywhere if
    // that is another one. All bins count: a strong signal that starts at another time can
    // have one of the lowest values near the nominal one. Times are in single precision, because neighbours in time are
    // exactly DUP_TIME apart: this way the same ones are dropped as in the C version.
    const found = [], step = Math.fround(SPEC_STEP/SAMPLE_RATE);
    const key = Float64Array.from(near, v => Number.isNaN(v) ? Infinity : v);
    const order = Array.from(key.keys()).sort((a, b) => key[a] - key[b] || a - b).reverse();
    const take = (i, sync, lag) => {
      if (sync >= threshold) found.push({freq: (low + i)*SPEC_DF, time: Math.fround((lag - 0.5)*step), sync});
    };
    for (const i of order) {
      take(i, near[i], nearLag[i]);
      if (anyLag[i] !== nearLag[i]) take(i, any[i], anyLag[i]);
    }
    // of two that are close to each other keep the stronger
    for (let i = 1; i < found.length; i++) {
      const a = found[i];
      for (let j = 0; j < i; j++) {
        const b = found[j];
        if (Math.abs(a.freq - b.freq) >= DUP_FREQ || Math.fround(Math.abs(a.time - b.time)) >= Math.fround(DUP_TIME)) continue;
        if (a.sync >= b.sync) b.sync = 0;
        else a.sync = 0;
      }
    }
    const isNear = c => Math.abs(c.freq - qso) <= QSO_NEAR, left = found.filter(c => c.sync >= threshold);
    const rest = left.filter(c => !isNear(c)).map((c, i) => [c, i]).sort(([a, i], [b, j]) => b.sync - a.sync || j - i).map(([c]) => c);
    return {candidates: [...left.filter(isNear), ...rest].slice(0, MAX_CANDIDATES), match: near};
  }
}
