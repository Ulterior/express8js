// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// band.js -- the spectrum of the whole recording, 1/16 Hz per bin, and what changes in it
// from pass to pass.
//
// Between passes only the signals just decoded are subtracted. Most candidates are far from
// them in frequency, so the next pass would demodulate the same data and fail in the same
// way. A candidate that failed is skipped if the changes since then, within the band it is
// demodulated from, add up to less than 1e-8 of the energy of that band. Beyond depth 2 every stage subtracts all signals anew and
// in another way, which changes every band a little, so there the limit is higher.
import {BAND_ABOVE, BAND_ALIGN, BAND_BELOW, BAND_BLOCK, BAND_BLOCKS, BAND_FFT, BAND_MARGIN_HIGH, BAND_MARGIN_LOW, BAND_MAX_BIN,
  BAUD, FREQ_SEARCH, REUSE_CHANGE, SAMPLE_RATE, SLOT_SAMPLES, TWO_PI} from './constants.js';
import {FFT} from './fft.js';
import {FAILED_SYNC} from './candidate.js';

const HALF = BAND_FFT/2;

export class Band {
  #fft = new FFT(HALF);
  #turnR = new Float64Array(BAND_MAX_BIN); #turnI = new Float64Array(BAND_MAX_BIN);
  #energy; #changes; #failures;
  #low = 0; #high = 0;                     // bins

  /** the limit of this stage */
  reuse = REUSE_CHANGE;

  constructor() {
    this.spectrum = {re: new Float64Array(BAND_MAX_BIN), im: new Float64Array(BAND_MAX_BIN)};
    this.previous = {re: new Float64Array(BAND_MAX_BIN), im: new Float64Array(BAND_MAX_BIN)};
    for (let k = 0; k < BAND_MAX_BIN; k++) {
      this.#turnR[k] = Math.cos(TWO_PI*k/BAND_FFT);
      this.#turnI[k] = -Math.sin(TWO_PI*k/BAND_FFT);
    }
    this.reset();
  }

  /** forgets the earlier passes */
  reset() {
    this.#changes = [];                    // for each pass: running sum over blocks of the energy of the change
    this.#failures = new Map();
  }

  /** number of passes since the last reset */
  get passes() { return this.#changes.length; }

  /** the spectrum of audio[at ...] between two frequencies in Hz, for a new pass */
  update(audio, at, lowHz, highHz) {
    const align = bin => Math.ceil(bin/BAND_ALIGN)*BAND_ALIGN, perHz = BAND_FFT/SAMPLE_RATE;
    const low = Math.max(align((lowHz - BAND_MARGIN_LOW)*perHz - BAND_ALIGN + 1), BAND_ALIGN);
    const high = Math.min(align((highHz + BAND_MARGIN_HIGH)*perHz), BAND_MAX_BIN);
    if (low !== this.#low || high !== this.#high) this.reset();
    this.#low = low;
    this.#high = high;

    const fft = this.#fft, turnR = this.#turnR, turnI = this.#turnI, now = this.previous, old = this.spectrum;
    for (let i = 0, j = at; j < at + SLOT_SAMPLES; i++, j += 2) { fft.inR[i] = audio[j]; fft.inI[i] = audio[j + 1]; }
    fft.run(SLOT_SAMPLES/2);
    const zr = fft.outR, zi = fft.outI, re = now.re, im = now.im, oldRe = old.re, oldIm = old.im;
    const energy = new Float64Array(BAND_BLOCKS + 1), change = new Float64Array(BAND_BLOCKS + 1);
    let e = 0, d = 0;
    for (let k = low; k < high; k++) {     // as in PowerSpectrum
      const ar = zr[k], ai = zi[k], br = zr[HALF - k], bi = zi[HALF - k];
      const er = ar + br, ei = ai - bi, dr = ai + bi, di = br - ar, c = turnR[k], s = turnI[k];
      const x = 0.5*(er + c*dr - s*di), y = 0.5*(ei + c*di + s*dr), p = x - oldRe[k], q = y - oldIm[k];
      re[k] = x; im[k] = y;
      e += x*x + y*y;
      d += p*p + q*q;
      if (k % BAND_BLOCK === BAND_BLOCK - 1) { const b = (k + 1)/BAND_BLOCK; energy[b] = e; change[b] = d; }
    }
    energy.fill(e, high/BAND_BLOCK);
    change.fill(d, high/BAND_BLOCK);
    this.spectrum = now;
    this.previous = old;
    this.#energy = energy;
    this.#changes.push(change);
  }

  /** remembers that a candidate failed in the current pass; method: what it was tried with, how: FAILED_SYNC or FAILED */
  recordFailure({freq, time}, method, how) {
    const key = `${freq} ${time}`, list = this.#failures.get(key) ?? [];
    list.push({pass: this.passes - 1, method, how});
    this.#failures.set(key, list);
  }

  /** has the candidate failed before, and has its band not changed since? apriori: known bits will be tried, which may
   * succeed where nothing else did */
  wouldFail({freq, time}, method, apriori) {
    const low = Math.max(Math.trunc(freq - FREQ_SEARCH - BAND_BELOW*BAUD) - 1, 0);
    const high = Math.min(Math.trunc(freq + FREQ_SEARCH + BAND_ABOVE*BAUD) + 2, BAND_BLOCKS);
    return (this.#failures.get(`${freq} ${time}`) ?? []).some(failure => {
      if (failure.how !== FAILED_SYNC && (apriori || failure.method !== method)) return false;
      let moved = 0;                       // amplitudes add up at worst
      for (const change of this.#changes.slice(failure.pass + 1)) moved += Math.sqrt(change[high] - change[low]);
      return moved*moved <= this.reuse*(this.#energy[high] - this.#energy[low]);
    });
  }
}
