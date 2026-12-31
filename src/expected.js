// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// expected.js -- is one of the messages that are expected from a station there? See memory.js.
//
// With a text all 79 tones are known, so the amplitudes of these tones can be added over several symbols: over 1, 2, 4 and 8, as
// nobody knows how fast the channel changes. How much of that is chance is measured at the same place with random
// messages, which gives the result in standard deviations. All 58 data symbols have to be clear enough, and the last 29 of them
// alone, too. Those are only parity and checksum, so they are different for each text: a station that sends another text to
// the same partner, whose first half is nearly the same, does not pass.
import * as C from './constants.js';
import {bandNoise, downsample, tonesOf, toneAmplitudes} from './candidate.js';

const {COSTAS, COSTAS_ARRAYS, COSTAS_LEN, COSTAS_STEP, DATA_SYMBOLS, DOWN_RATE, MEMORY_CAP, MEMORY_CHANCE, MEMORY_CHANCE_COARSE, MEMORY_COARSE, MEMORY_DF, MEMORY_DT,
  MEMORY_GROUPS, MEMORY_HZ, SYMBOLS, TONES} = C;
const HALF = DATA_SYMBOLS/2;               // data symbols between two Costas arrays
const FIRST = COSTAS_LEN, SECOND = COSTAS_STEP + COSTAS_LEN;               // where they begin

/** the tones of the random messages */
const chance = new Uint8Array(MEMORY_CHANCE*SYMBOLS);
{
  let v = C.MEMORY_SEED;
  for (let c = 0; c < MEMORY_CHANCE; c++) {
    const bits = new Uint8Array(C.MSG_BITS);
    for (let i = 0; i < C.MSG_BITS; i++) { v = Math.imul(v, C.RANDOM_FACTOR) + C.RANDOM_STEP >>> 0; bits[i] = v >>> 16 & 1; }
    chance.set(tonesOf(bits), c*SYMBOLS);
  }
}

const ampR = new Float64Array(SYMBOLS*TONES), ampI = new Float64Array(SYMBOLS*TONES);      // of all tones, divided by the noise
const r = new Float64Array(HALF), q = new Float64Array(HALF);
const one = new Float64Array(MEMORY_GROUPS), two = new Float64Array(MEMORY_GROUPS), sync = new Float64Array(MEMORY_GROUPS);

/** Adds to out the power of the sums over groups of 1, 2, 4 and 8 of the first n values in r and q. Overwrites them. */
function groupPowers(n, out) {
  let groups = n, last = 1;                // the last group has the symbols that are left
  for (let g = 0, size = 1; g < MEMORY_GROUPS; g++, size *= 2) {
    let sum = 0;
    const share = 1/size, end = groups - 1;
    for (let k = 0; k < end; k++) {
      const p = (r[k]*r[k] + q[k]*q[k])*share;
      sum += p < MEMORY_CAP ? p : MEMORY_CAP;
    }
    const p = (r[end]*r[end] + q[end]*q[end])/last;
    out[g] += sum + (p < MEMORY_CAP ? p : MEMORY_CAP);
    const half = groups + 1 >> 1, pairs = groups >> 1;
    for (let k = 0; k < pairs; k++) { r[k] = r[2*k] + r[2*k + 1]; q[k] = q[2*k] + q[2*k + 1]; }
    if (pairs < half) { r[pairs] = r[2*pairs]; q[pairs] = q[2*pairs]; }
    groups = half;
    last = n - (groups - 1)*2*size;
  }
}
/** the same for the n symbols from symbol first on, if the tones of the message in list at `at` are sent */
function partOf(list, at, first, n, out) {
  for (let k = 0, s = first; k < n; k++, s++) { const i = s*TONES + list[at + s]; r[k] = ampR[i]; q[k] = ampI[i]; }
  groupPowers(n, out);
}

let room = 0, all, half, total, bestDf, bestDt;            // of each text and size of the groups

/** Finds the best place for each of the texts and of the first `chances` random messages behind them, near freq and start. Returns how far
 * each text is above those: {all, half} */
function compare(spectrum, {freq, tones}, start, noise, chances, step) {
  const texts = tones.length/SYMBOLS, count = texts + chances, size = count*MEMORY_GROUPS;
  if (size > room) {
    room = size;
    all = new Float64Array(size); half = new Float64Array(size); total = new Float64Array(size);
    bestDf = new Int8Array(size); bestDt = new Int8Array(size);
  }
  total.fill(-1, 0, size);
  for (let df = -MEMORY_DF; df <= MEMORY_DF; df += step) {
    downsample(spectrum, freq + df*MEMORY_HZ);
    for (let dt = -MEMORY_DT; dt <= MEMORY_DT; dt += step) {
      toneAmplitudes(start + dt, noise, ampR, ampI);
      sync.fill(0);
      for (let a = 0; a < COSTAS_ARRAYS; a++) partOf(chance, 0, a*COSTAS_STEP, COSTAS_LEN, sync);
      for (let i = 0; i < count; i++) {
        const list = i < texts ? tones : chance, at = (i < texts ? i : i - texts)*SYMBOLS;
        for (let g = 0; g < MEMORY_GROUPS; g++) one[g] = two[g] = 0;
        partOf(list, at, FIRST, HALF, one);
        partOf(list, at, SECOND, HALF, two);
        for (let g = 0, o = i*MEMORY_GROUPS; g < MEMORY_GROUPS; g++, o++) {
          const data = one[g] + two[g];
          if (data + sync[g] > total[o]) { total[o] = data + sync[g]; all[o] = data; half[o] = two[g]; bestDf[o] = df; bestDt[o] = dt; }
        }
      }
    }
  }
  return {all: aboveChance(all, texts, chances), half: aboveChance(half, texts, chances)};
}

/** in standard deviations of the random messages: for each size of the groups, then for the sum over them */
function aboveChance(values, texts, chances) {
  const count = texts + chances, sums = new Float64Array(count);
  for (let g = 0; g < MEMORY_GROUPS; g++) {
    let sum = 0, squares = 0;
    for (let i = texts; i < count; i++) { const v = values[i*MEMORY_GROUPS + g]; sum += v; squares += v*v; }
    const mean = sum/chances, spread = Math.sqrt(Math.max(squares/chances - mean*mean, 0)) + C.MEMORY_SPREAD_MIN;
    for (let i = 0; i < count; i++) sums[i] += (values[i*MEMORY_GROUPS + g] - mean)/spread;
  }
  let squares = 0;
  for (let i = texts; i < count; i++) squares += sums[i]*sums[i];
  const spread = Math.sqrt(squares/chances) || 1;
  return sums.subarray(0, texts).map(v => v/spread);
}

const largest = values => values.reduce((best, v, i) => v > values[best] ? i : best, 0);

/** power of the message, and the share of its data symbols whose strongest tone is the right one */
function describe(spectrum, tones, freq, start, noise) {
  let power = 0, right = 0;
  downsample(spectrum, freq);
  const level = toneAmplitudes(start, noise, ampR, ampI);
  for (let k = 0; k < SYMBOLS; k++) {
    const o = k*TONES, tone = tones[k], strength = t => ampR[o + t]*ampR[o + t] + ampI[o + t]*ampI[o + t];
    let best = 0;
    for (let t = 1; t < TONES; t++) if (strength(t) > strength(best)) best = t;
    if (k % COSTAS_STEP >= COSTAS.length && best === tone) right++;
    power += strength(tone)*level[o + tone];
  }
  return {power, match: right/DATA_SYMBOLS};
}

/** Looks for the clearest of the texts of a place, see Memory.placesFor(). Returns null, or {index, freq, time, clear, match, power}: number of the text, where it
 * is, how far above chance it is in standard deviations, share of the symbols that fit, and the power of the signal */
export function findExpected(spectrum, place) {
  const {freq, time, tones, strict} = place, start = Math.floor(time*DOWN_RATE + 1.5);
  downsample(spectrum, freq - MEMORY_DF*MEMORY_HZ);
  const noise = bandNoise(), quick = compare(spectrum, place, start, noise, MEMORY_CHANCE_COARSE, MEMORY_COARSE).all;
  if (!(quick[largest(quick)] > C.MEMORY_LEAST_COARSE)) return null;
  const clear = compare(spectrum, place, start, noise, MEMORY_CHANCE, 1), index = largest(clear.all), isStrict = strict[index] === 1;
  if (!(clear.all[index] > (isStrict ? C.MEMORY_LEAST_STRICT : C.MEMORY_LEAST))) return null;
  if (!(clear.half[index] > (isStrict ? C.MEMORY_LEAST_STRICT_HALF : C.MEMORY_LEAST_HALF))) return null;
  const o = index*MEMORY_GROUPS + MEMORY_GROUPS/2, foundFreq = freq + bestDf[o]*MEMORY_HZ, dt = bestDt[o];
  return {index, freq: foundFreq, time: time + dt/DOWN_RATE, clear: clear.all[index],
    ...describe(spectrum, tones.subarray(index*SYMBOLS, (index + 1)*SYMBOLS), foundFreq, start + dt, noise)};
}
