// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// baseline.js -- the noise level at each frequency: a smooth curve through the quietest
// bins of the spectrum. It cannot follow the edges of a receiver's filter, where it is much too high or too low, so there is a second one:
// the mean of the quietest bins in the middle of each part of the band, and straight lines between.
import {BASE_SEGMENTS, BASE_PERCENTILE, BASE_POINTS, BASE_TERMS, BASE_RAISE_DB, DB_PER_BEL, FIT_MIN_POWER, PERCENT} from './constants.js';

/** The curve of BASE_TERMS terms that lies closest to the points (x[i], y[i]) by least
 * squares, at first, first + 1, ... (count values).
 *
 * It is a sum of polynomials p0, p1, ... that are orthogonal over the points: the sum of
 * pj*pk is 0 for j != k. So the share of each one is found by itself, and no system of
 * equations has to be solved. Each polynomial follows from the two before it:
 *
 *     p0 = 1      p(j+1) = (x - centre)*pj - ratio*p(j-1)
 *
 *     centre = sum(x*pj*pj)/sum(pj*pj)      ratio = sum(pj*pj)/sum(p(j-1)*p(j-1))
 *
 * x is scaled to about -1 ... 1. If the points allow fewer terms, the curve has fewer. */
export function fitCurve(x, y, first, count) {
  const n = x.length, scale = 2/Math.max(count, 2), curve = new Float64Array(count), rest = Float64Array.from(y);
  let p = new Float64Array(n).fill(1), pBefore = new Float64Array(n);
  let c = new Float64Array(count).fill(1), cBefore = new Float64Array(count);
  let powerBefore = 1;
  for (let term = 0; term < BASE_TERMS && term < n; term++) {
    let power = 0, moment = 0, match = 0;
    for (let i = 0; i < n; i++) {
      const square = p[i]*p[i];
      power += square;
      moment += square*x[i]*scale;
      match += p[i]*rest[i];
    }
    if (power <= n*FIT_MIN_POWER) break;   // pj is 0 at every point
    const share = match/power, centre = moment/power, ratio = term ? power/powerBefore : 0;
    for (let i = 0; i < n; i++) {
      rest[i] -= share*p[i];
      pBefore[i] = (x[i]*scale - centre)*p[i] - ratio*pBefore[i];
    }
    for (let i = 0; i < count; i++) {
      curve[i] += share*c[i];
      cBefore[i] = ((first + i)*scale - centre)*c[i] - ratio*cBefore[i];
    }
    [p, pBefore] = [pBefore, p];
    [c, cBefore] = [cBefore, c];
    powerBefore = power;
  }
  return curve;
}

/** the value at a percentile; values: a typed array, which is not changed */
export function percentile(values, percent) {
  if (!values.length) return 0;
  const rank = Math.round(values.length*percent/PERCENT);
  return values.slice().sort()[Math.min(Math.max(rank, 1), values.length) - 1];
}

/** noise level in dB of the bins low ... high of a power spectrum, as {curve, parts}; power[0] is bin 1 */
export function noiseBaseline(power, low, high) {
  const db = new Float32Array(high - low + 1);
  for (let i = 0; i < db.length; i++) db[i] = DB_PER_BEL*Math.log10(power[low + i - 1]);
  const length = Math.floor(db.length/BASE_SEGMENTS), x = [], y = [], levels = [];
  for (let s = 0; s < BASE_SEGMENTS; s++) {
    const segment = db.subarray(s*length, (s + 1)*length), level = percentile(segment, BASE_PERCENTILE);
    let sum = 0, quiet = 0;
    for (let i = 0; i < length; i++) {
      if (!(segment[i] <= level)) continue;
      sum += segment[i]; quiet++;
      if (x.length === BASE_POINTS) continue;
      x.push(s*length + i);
      y.push(segment[i]);
    }
    levels.push(quiet ? sum/quiet : level);
  }
  const middle = db.length >> 1;
  const curve = fitCurve(x.map(v => v - middle), y, -middle, db.length);
  const parts = curve.map((_, i) => {
    const at = length ? Math.min(Math.max(i/length - 0.5, 0), BASE_SEGMENTS - 1) : 0, s = Math.min(Math.floor(at), BASE_SEGMENTS - 2);
    return levels[s] + (at - s)*(levels[s + 1] - levels[s]) + BASE_RAISE_DB;
  });
  return {curve: curve.map(v => v + BASE_RAISE_DB), parts};
}
