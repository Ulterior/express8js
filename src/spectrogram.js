// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// spectrogram.js -- a picture of a recording like the waterfall of WSJT-X: frequency from
// left to right, time from top to bottom, with a box and a label for each message.
import * as C from './constants.js';
import {PowerSpectrum} from './fft.js';
import {glyph} from './font.js';
import {encodePng} from './png.js';
import {nuttallWindow} from './search.js';

const {SPEC_BINS, SPEC_DF, SPEC_FFT, SPEC_STEP} = C;
const clamp = (v, low, high) => Math.min(Math.max(v, low), high);

/** settings of the picture and their defaults */
export const SPECTROGRAM_DEFAULTS = {
  low: 0, high: 4000,                      // Hz
  darkest: -8, brightest: 24,              // dB relative to the noise
  rowPixels: 2,                            // height of each 0.04 s of time
  evenOut: false,                          // take out level changes over time
  boxes: true, labels: true, ruler: true, syncCurve: true,
  syncMax: 6, syncHeight: 90               // value at the top of the curve, and its height in pixels
};

// ---- palette ---------------------------------------------------------------------------

// a gradient from navy over blue, grey and yellow to red: position, red, green, blue
const GRADIENT = [[0, 0, 0, 36], [0.18, 8, 16, 150], [0.38, 22, 36, 210], [0.55, 70, 110, 205], [0.66, 170, 185, 190],
  [0.76, 236, 232, 120], [0.86, 255, 224, 40], [0.94, 255, 150, 10], [1, 214, 26, 20]];
const palette = new Uint8Array(3*C.PALETTE_SIZE);
for (let i = 0; i < C.GRADIENT_SIZE; i++) {
  const t = i/(C.GRADIENT_SIZE - 1), k = clamp(GRADIENT.findIndex(point => t <= point[0]), 1, GRADIENT.length - 1);
  const [t0, ...a] = GRADIENT[k - 1], [t1, ...b] = GRADIENT[k];
  palette.set(a.map((v, j) => Math.floor(v + (t - t0)/(t1 - t0)*(b[j] - v) + 0.5)), 3*i);
}
for (const [colour, ...rgb] of [[C.COL_RULER, 0, 0, 0], [C.COL_TICK, 190, 190, 190], [C.COL_TEXT, 255, 255, 255],
  [C.COL_TEXT_BACK, 12, 12, 28], [C.COL_BOX, 255, 0, 255], [C.COL_SYNC, 255, 255, 255], [C.COL_THRESHOLD, 140, 140, 150]]) {
  palette.set(rgb, 3*colour);
}

// ---- drawing ---------------------------------------------------------------------------

class Picture {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.pixels = new Uint8Array(width*height);
  }
  /** fills a rectangle, both corners included, as far as it is in the picture */
  fill(x0, y0, x1, y1, colour) {
    for (let y = Math.max(y0, 0); y <= Math.min(y1, this.height - 1); y++) {
      for (let x = Math.max(x0, 0); x <= Math.min(x1, this.width - 1); x++) this.pixels[y*this.width + x] = colour;
    }
  }
  text(x, y, text, colour) {
    [...text].forEach((c, n) => glyph(c).forEach((column, i) => {
      const at = x + n*C.GLYPH_ADVANCE + i;
      for (let j = 0; j < C.GLYPH_HEIGHT; j++) if (column >> j & 1) this.fill(at, y + j, at, y + j, colour);
    }));
  }
}

// ---- levels ----------------------------------------------------------------------------

const nth = (values, n) => values.slice().sort()[n];

/** Noise level of each bin. A signal lasts 12.6 of the 15 s, so the lowest tenth of the
 * values of a bin are from the gap between transmissions. The power of noise is distributed
 * exponentially, so that its mean follows from the 10th percentile. */
function noiseLevels(power, rows, width) {
  const total = Float32Array.from({length: rows}, (_, r) => power.subarray(r*width, (r + 1)*width).reduce((a, b) => a + b, 0));
  // recordings can have parts of digital silence, which are no measure of the noise
  const least = nth(total, rows - 1 - (rows >> 1))*C.SILENT_ROW;
  let used = [...total.keys()].filter(r => total[r] > least);
  if (used.length < C.MIN_ROWS) used = [...total.keys()];
  const rank = Math.max(Math.trunc(used.length/C.NOISE_QUANTILE), 1), column = new Float32Array(used.length);
  return Float64Array.from({length: width}, (_, x) => {
    used.forEach((r, i) => { column[i] = power[r*width + x]; });
    return Math.max(nth(column, rank), C.TINY_POWER)*C.P10_TO_MEAN;
  });
}

/** The first and last sample to use: without the digital silence at both ends and half a
 * window more, because a hard cut spreads over all frequencies. */
function usedSamples(samples) {
  let first = 0, last = samples.length - 1;
  while (first < samples.length && samples[first] === 0) first++;
  while (last > first && samples[last] === 0) last--;
  return last - first + 1 < 4*SPEC_FFT ? [0, samples.length - 1] : [first + SPEC_BINS, last - SPEC_BINS];
}

/** Draws a recording.
 *   samples: see Decoder.decode
 *   messages: with boxes and labels, as from Decoder.decode; the label is their index and text
 *   sync: Decoder.sync, for the curve at the bottom
 *   settings: see SPECTROGRAM_DEFAULTS
 * Returns {width, height, pixels, palette}, or null if there is nothing to draw. Also
 * levels, for each column: {freq, noise, mean, max}. */
export function drawSpectrogram(samples, messages = [], sync = null, settings = {}) {
  const set = {...SPECTROGRAM_DEFAULTS, ...settings};
  const rowPixels = clamp(Math.trunc(set.rowPixels), 1, C.ROW_PIXELS_MAX);
  const low = Math.max(Math.round(set.low/SPEC_DF), 0), high = Math.min(Math.round(set.high/SPEC_DF), SPEC_BINS), width = high - low;
  const audio = Float32Array.from(samples), [first, last] = usedSamples(audio);
  if (!(samples instanceof Int16Array)) audio.forEach((v, i) => { audio[i] = v*C.SAMPLE_MAX; });
  const rows = Math.floor((last - first + 1 - SPEC_FFT)/SPEC_STEP) + 1;
  if (!(width > 0) || rows < 2) return null;
  const bottom = rows*rowPixels, picture = new Picture(width, bottom + (set.ruler ? C.RULER_HEIGHT : 0));

  const spectrum = new PowerSpectrum(SPEC_FFT), window = nuttallWindow(SPEC_FFT), line = new Float32Array(SPEC_BINS + 1);
  const power = new Float32Array(rows*width);
  for (let r = 0; r < rows; r++) {
    spectrum.run(audio, first + r*SPEC_STEP, SPEC_FFT, window, line, 1, SPEC_BINS, 1);
    line[0] = spectrum.zero;
    power.set(line.subarray(low, high), r*width);
  }
  const noise = noiseLevels(power, rows, width);
  const levels = Array.from(noise, (level, x) => {
    let sum = 0, max = 0;
    for (let r = 0; r < rows; r++) { const v = power[r*width + x]; sum += v; max = Math.max(max, v); }
    return {freq: (low + x)*SPEC_DF, noise: level, mean: sum/rows, max};
  });

  const span = set.brightest - set.darkest > 0 ? set.brightest - set.darkest : 1, db = new Float32Array(width);
  for (let r = 0; r < rows; r++) {
    for (let x = 0; x < width; x++) db[x] = 10*Math.log10(Math.max(power[r*width + x], C.TINY_POWER)/noise[x]);
    const offset = set.evenOut ? nth(db, width >> 1) + C.MEDIAN_DB : 0;
    for (let x = 0; x < width; x++) {
      const colour = Math.floor(clamp((db[x] - offset - set.darkest)/span, 0, 1)*(C.GRADIENT_SIZE - 1) + 0.5);
      for (let k = 0; k < rowPixels; k++) picture.pixels[(r*rowPixels + k)*width + x] = colour;
    }
  }
  if (set.ruler) drawRuler(picture, bottom, low);
  drawMessages(picture, bottom, low, messages, set, time => Math.trunc((time*C.SAMPLE_RATE - first)/SPEC_STEP + 0.5)*rowPixels, rowPixels);
  if (set.syncCurve && sync) drawSync(picture, bottom, low, sync, set);
  return {width, height: picture.height, pixels: picture.pixels, palette, levels};
}

function drawRuler(picture, bottom, low) {
  picture.fill(0, bottom, picture.width - 1, picture.height - 1, C.COL_RULER);
  for (let hz = 0; hz <= C.RULER_END; hz += C.TICK) {
    const x = Math.round(hz/SPEC_DF) - low, labelled = hz % C.TICK_LABEL === 0;
    if (x < 0 || x >= picture.width) continue;
    picture.fill(x, bottom, x, bottom + (labelled ? C.TICK_LEN_LABEL : C.TICK_LEN) - 1, C.COL_TICK);
    if (!labelled) continue;
    const text = String(hz), size = text.length*C.GLYPH_ADVANCE;
    picture.text(Math.min(Math.max(x - ((size - 1) >> 1), 0), picture.width - size), bottom + C.RULER_TEXT_Y, text, C.COL_TICK);
  }
}

function drawMessages(picture, bottom, low, messages, set, rowAt, rowPixels) {
  const signalWidth = Math.round(C.TONES*C.BAUD/SPEC_DF), signalHeight = Math.trunc(C.SIGNAL_SAMPLES/SPEC_STEP + 0.5)*rowPixels;
  const places = messages.map(({message, freq, dt}, index) => ({
    text: `${index} ${message}`.slice(0, C.LABEL_CHARS).trimEnd(),
    x: Math.round(freq/SPEC_DF) - low, y: clamp(rowAt(dt + C.NOMINAL_START), 0, bottom - 1)
  })).filter(({x}) => x >= 0 && x < picture.width);
  if (set.boxes) {
    for (const {x, y} of places) {
      const x0 = Math.max(x - 1, 0), x1 = Math.min(x + signalWidth, picture.width - 1);
      const y0 = Math.max(y - 1, 0), y1 = Math.min(y + signalHeight, bottom - 1);
      picture.fill(x0, y0, x1, y0, C.COL_BOX);
      picture.fill(x0, y1, x1, y1, C.COL_BOX);
      picture.fill(x0, y0, x0, y1, C.COL_BOX);
      picture.fill(x1, y0, x1, y1, C.COL_BOX);
    }
  }
  if (!set.labels) return;
  let next = 0;                            // labels are staggered so that they do not cover each other
  for (const {text, x, y} of places) {
    const top = Math.max(y, next), size = text.length*C.GLYPH_ADVANCE;
    next = top + C.LABEL_STEP;
    if (top < 1 || top + C.GLYPH_HEIGHT >= bottom) continue;
    let left = x + signalWidth + C.LABEL_GAP, shown = text;
    if (left + size + 1 >= picture.width) left = picture.width - size - 2;
    if (left < 1) {
      left = 1;
      if (size > picture.width - 3) shown = text.slice(0, Math.trunc((picture.width - 3)/C.GLYPH_ADVANCE));
    }
    picture.fill(left - 1, top - 1, left + shown.length*C.GLYPH_ADVANCE, Math.min(top + C.GLYPH_HEIGHT, bottom - 1), C.COL_TEXT_BACK);
    picture.text(left, top, shown, C.COL_TEXT);
  }
}

/** The match with the sync tones at each frequency, and the threshold for candidates. */
function drawSync(picture, bottom, low, {match, low: from, threshold}, set) {
  if (Math.trunc(set.syncHeight) <= C.SYNC_MIN_HEIGHT) return;
  const height = Math.min(Math.trunc(set.syncHeight), bottom >> 1), base = bottom - 1, top = base - height;
  const full = set.syncMax > C.SYNC_MIN_SCALE ? set.syncMax : SPECTROGRAM_DEFAULTS.syncMax;
  for (let i = top*picture.width; i < bottom*picture.width; i++) picture.pixels[i] = Math.trunc(picture.pixels[i]/C.SYNC_DIM);
  const heightOf = v => base - Math.trunc(v/full*height + 0.5), line = heightOf(threshold);
  for (let x = 0; x < picture.width && line >= top; x += C.SYNC_DASH) {
    if (x + low - from in match) picture.fill(x, line, x, line, C.COL_THRESHOLD);        // only where it was searched
  }
  let before = null;
  for (let x = 0; x < picture.width; x++) {
    const v = match[x + low - from] ?? NaN;
    if (Number.isNaN(v)) { before = null; continue; }
    const y = Math.max(heightOf(clamp(v, 0, full)), top);
    picture.fill(x, Math.min(y, before ?? y), x, Math.max(y, before ?? y), C.COL_SYNC);
    before = y;
  }
}

/** The same as a PNG file, or null if there is nothing to draw. */
export function spectrogramPng(...args) {
  const picture = drawSpectrogram(...args);
  return picture && encodePng(picture);
}
