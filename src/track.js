// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// track.js -- the channel tracker: soft bits that use all 79 symbols together.
//
// The other soft bits compare tones within groups of 1, 2 or 3 symbols, and know nothing of
// the phase from one group to the next. But the phase of a transmission is continuous, and it
// only drifts slowly on its way, so what the other symbols say about the phase helps to tell
// the tones of this one apart. The 21 sync symbols, whose tones are known, help most.
//
// The channel multiplies the signal by a complex gain: one of TRACK_LEVELS amplitudes and
// TRACK_PHASES phases, which wander from symbol to symbol. The forward-backward algorithm gives
// the probability of every tone of every symbol, given all the others. How fast the gain
// wanders is not known, nor the last bit of frequency offset, so several models are run and
// averaged, each with the probability that it explains the recording. That probability against
// noise alone also tells if there is a signal at all.
import * as C from './constants.js';

// Constants of this file are faster than imported ones, which V8 reads from memory each time.
const {COSTAS, COSTAS_ARRAYS, COSTAS_LEN, COSTAS_STEP, DATA_SYMBOLS, GRAY_MAP, LDPC_N, SYMBOLS, SYMBOL_BITS, TONES, TWO_PI,
  TRACK_LEVELS: LEVELS, TRACK_PHASES: PHASES, TRACK_PULSE: PULSE, TRACK_SNR_MAX: SNR_MAX, TRACK_SNR_MIN: SNR_MIN,
  TRACK_LOG_MIN: LOG_MIN, TRACK_EXP_SAFE: EXP_SAFE, TINY, TINY_PRODUCT} = C;
const HALF = PHASES/2;

/** amplitudes: 1 for a steady signal, then those of fading, equally likely with a Rayleigh distribution of mean square 1 */
const amplitudes = [1, ...Array.from({length: LEVELS}, (_, l) => Math.sqrt(-Math.log(1 - (l + 0.5)/LEVELS)))];
const cos = Float64Array.from({length: HALF}, (_, q) => Math.cos(TWO_PI*q/PHASES));
const sin = Float64Array.from({length: HALF}, (_, q) => Math.sin(TWO_PI*q/PHASES));

/** How the gain changes from one symbol to the next. step: standard deviation of the phase, stay: probability that the
 * amplitude stays, offset: of the frequency. ahead: probability of a turn by low ... high phases; behind: the same
 * seen backwards. even: if any phase may follow any other, the same as a mean, one wave around the circle, and what is missing half
 * a turn away; otherwise null. */
function model(levels, {step, stay, offsets}, offset = 0) {
  const p = Float64Array.from({length: PHASES}, (_, i) => {
    let sum = 0;
    for (let turn = -1; turn <= 1; turn++) {
      const x = (TWO_PI*((i - HALF)/PHASES + turn) - offset*C.TRACK_OFFSET)/step;
      sum += Math.exp(-0.5*x*x);
    }
    return sum;
  });
  const all = p.reduce((a, b) => a + b, 0), turns = [];
  for (let h = 1 - HALF; h < HALF; h++) if (p[h + HALF] >= C.TRACK_TAP_MIN*all) turns.push(h);
  const kept = turns.reduce((sum, h) => sum + p[h + HALF], 0), low = turns[0], high = turns.at(-1);
  const ahead = Float64Array.from({length: high - low + 1}, (_, i) => p[low + i + HALF]/kept);
  const mean = all/kept/PHASES, nearlyEven = Math.exp(-2*step*step) < C.TRACK_EVEN_MAX;
  const even = nearlyEven ? {mean, wave: 2*Math.exp(-0.5*step*step)*mean, gap: p[0]/kept} : null;
  return {levels, stay, even, odds: -Math.log(2*offsets + 1), low, high, ahead, behind: ahead.slice().reverse()};
}
const family = (levels, kind) => Array.from({length: 2*kind.offsets + 1}, (_, i) => model(levels, kind, i - kind.offsets));
// The first one, where the gain fades fast, serves alone for a first test.
const models = [...family(LEVELS, C.TRACK_FAST), ...family(LEVELS, C.TRACK_SLOW), ...family(LEVELS, C.TRACK_LOOSE), ...family(1, C.TRACK_STEADY)];
export const ALL_MODELS = models.length, FIRST_ONLY = 1;

/** the number of a symbol in its Costas array, or -1 */
const syncOf = Int8Array.from({length: SYMBOLS}, (_, k) => {
  for (let a = 0; a < COSTAS_ARRAYS; a++) if (k >= a*COSTAS_STEP && k < a*COSTAS_STEP + COSTAS_LEN) return k - a*COSTAS_STEP;
  return -1;
});
/** the number of a data symbol among those */
const dataOf = k => k - COSTAS_LEN*(k > COSTAS_STEP ? 2 : 1);
/** the bits a tone stands for */
const bitsOf = Uint8Array.from({length: TONES}, (_, tone) => GRAY_MAP.indexOf(tone));

/** outside the recording */
const erased = (power, o) => power[o] + power[o + 1] === 0;

/** Power of the noise in a tone and of the signal, from the sync symbols. Symbols with far more noise than most, from a
 * pulse, do not count. */
function levelsOf(power) {
  const on = [], off = [];
  for (let k = 0; k < SYMBOLS; k++) {
    if (syncOf[k] < 0 || erased(power, k*TONES)) continue;
    let all = 0;
    for (let t = 0; t < TONES; t++) all += power[k*TONES + t];
    on.push(power[k*TONES + COSTAS[syncOf[k]]]);
    off.push(all - on.at(-1));
  }
  const middle = off.slice().sort((a, b) => a - b)[off.length >> 1];
  let noise = 0, signal = 0, count = 0;
  for (let i = 0; i < off.length; i++) if (off[i] <= PULSE*middle) { noise += off[i]; signal += on[i]; count++; }
  noise /= (TONES - 1)*(count || 1);
  signal = Math.max(signal/(count || 1) - noise, SNR_MIN*noise);
  noise = Math.max(noise, signal/SNR_MAX);                   // no need to tell strong signals apart
  return {noise: noise > 0 ? noise : 1, signal};
}
/** how much more noise a symbol has than usual: 1 unless it is far more, which is a pulse */
function pulseOf(power, o, noise) {
  let all = 0, most = 0;
  for (let t = 0; t < TONES; t++) { all += power[o + t]; most = Math.max(most, power[o + t]); }
  const more = (all - most)/(C.TRACK_WEAK_TONES*noise);
  return more < PULSE ? 1 : more;
}

/** A quick test for a signal: the log of its probability against noise alone, from the powers of the tones, as if the gain
 * changed completely from symbol to symbol. */
export function quickTest(power) {
  const {noise, signal} = levelsOf(power);
  let sum = 0;
  for (let k = 0; k < SYMBOLS; k++) {
    const o = k*TONES, c = syncOf[k];
    if (erased(power, o)) continue;
    const n = noise*pulseOf(power, o, noise), snr = signal/n, g = snr/(1 + snr)/n;
    let most = 0, p = 0;
    for (let t = 0; t < TONES; t++) most = Math.max(most, power[o + t]);
    if (c >= 0) sum += Math.max((power[o + COSTAS[c]] - most)*g, LOG_MIN);
    else {
      for (let t = 0; t < TONES; t++) p += Math.exp(Math.max((power[o + t] - most)*g, LOG_MIN));
      sum += Math.log(p/TONES);
    }
    sum += most*g - Math.log(1 + snr);
  }
  return sum;
}

// for each symbol, tone, amplitude (that of a steady signal first) and phase: the likelihood, divided by the largest one of the
// symbol, whose logarithm is in top; and its sum over the tones
const SETS = LEVELS + 1, TONE_ROW = SETS*PHASES, SYMBOL_ROW = TONES*TONE_ROW;
const like = new Float64Array(SYMBOLS*SYMBOL_ROW), sums = new Float64Array(SYMBOLS*TONE_ROW);
const topSteady = new Float64Array(SYMBOLS), topFading = new Float64Array(SYMBOLS);
const forward = models.map(({levels}) => new Float64Array(SYMBOLS*levels*PHASES));
const useful = new Uint8Array(ALL_MODELS);                  // models that are not far less likely than the best

/** Prepares the likelihoods of the symbols. power: of the tones; ampR, ampI: their amplitudes, in the order of the bits they stand
 * for. tones: those of the message, if one is known; the noise is then measured on all the others, for each tone by itself.
 * If not, there may be other stations in the way: uneven is the noise of each tone relative to the mean; with hit, a small share
 * of the tones may have far more noise than usual. A tone much stronger than the signal can be then says little, instead of being
 * strong evidence. */
export function prepare(power, ampR, ampI, tones = null, {uneven = null, hit = false} = {}) {
  let {noise, signal} = levelsOf(power);
  const noises = new Float64Array(TONES).fill(noise);
  useful.fill(1);
  if (tones) {
    let all = 0, count = 0, on = 0, heard = 0;
    for (let t = 0; t < TONES; t++) {
      let sum = 0, n = 0;
      for (let k = 0; k < SYMBOLS; k++) if (tones[k] !== t && !erased(power, k*TONES)) { sum += power[k*TONES + t]; n++; }
      if (n) noises[t] = sum/n;
      all += sum;
      count += n;
    }
    if (count) noise = all/count;
    for (let t = 0; t < TONES; t++) noises[t] = Math.max(noises[t], C.TRACK_TONE_NOISE_MIN*noise);
    for (let k = 0; k < SYMBOLS; k++) if (!erased(power, k*TONES)) { on += power[k*TONES + tones[k]] - noises[tones[k]]; heard++; }
    signal = Math.max(heard ? on/heard : 0, SNR_MIN*noise);
    const low = signal/(SNR_MAX*noise);
    if (low > 1) for (let t = 0; t < TONES; t++) noises[t] *= low;
  } else if (uneven) for (let t = 0; t < TONES; t++) noises[t] *= uneven[t];
  const less = new Float64Array(TONES);    // log of the likelihood of noise alone, against the usual noise
  const root = Math.sqrt(signal), roots = new Float64Array(TONES), inverse = new Float64Array(TONES);
  for (let k = 0; k < SYMBOLS; k++) {
    const o = k*TONES, at = k*SYMBOL_ROW;
    if (erased(power, o)) {
      like.fill(1, at, at + SYMBOL_ROW);
      topSteady[k] = topFading[k] = 0;
      continue;
    }
    let more = 1;
    if (tones) {
      let sum = 0;
      for (let t = 0; t < TONES; t++) if (t !== tones[k]) sum += power[o + t]/noises[t];
      if (sum/(TONES - 1) >= PULSE) more = sum/(TONES - 1);
    } else more = pulseOf(power, o, noise);
    if (hit) for (let t = 0; t < TONES; t++) {
      const x = power[o + t]/(noises[t]*more)*(1 - 1/C.TRACK_HIT_NOISE);
      less[t] = -x - Math.log((1 - C.TRACK_HIT)*Math.exp(-x) + C.TRACK_HIT/C.TRACK_HIT_NOISE);
    }
    let steady = -Infinity, fading = -Infinity;
    for (let t = 0; t < TONES; t++) { roots[t] = Math.sqrt(power[o + t]); inverse[t] = 1/(noises[t]*more); }
    for (let l = 0; l < SETS; l++) {
      const a = root*amplitudes[l];
      let most = -Infinity;
      for (let t = 0; t < TONES; t++) {
        const x = (2*a*roots[t] - a*a)*inverse[t] + less[t];
        if (x > most) most = x;
      }
      if (l === 0) steady = most;
      else if (most > fading) fading = most;
    }
    topSteady[k] = steady;
    topFading[k] = fading;
    for (let l = 0; l < SETS; l++) {
      const a = root*amplitudes[l], top = l ? fading : steady;
      for (let b = 0; b < TONES; b++) {
        const t = GRAY_MAP[b];
        fillLikelihood(at + b*TONE_ROW + l*PHASES, a, inverse[t], ampR[o + b], ampI[o + b], top - less[t]);
      }
    }
  }
}
const LEAST = Math.exp(LOG_MIN);
function fillLikelihood(at, a, inverse, r, i, top) {
  const u = 2*a*inverse, scale = -a*a*inverse - top, x = u*r, y = u*i;
  if (scale > -EXP_SAFE && scale < EXP_SAFE && x*x + y*y < EXP_SAFE*EXP_SAFE) {
    const middle = Math.exp(scale);
    for (let q = 0; q < HALF; q++) {
      const e = Math.exp(x*cos[q] + y*sin[q]), one = middle*e, other = middle/e;
      like[at + q] = one > LEAST ? one : LEAST;
      like[at + q + HALF] = other > LEAST ? other : LEAST;                        // half a turn further
    }
    return;
  }
  for (let q = 0; q < HALF; q++) {         // the same where that would overflow
    const e = x*cos[q] + y*sin[q];
    like[at + q] = Math.exp(Math.max(scale + e, LOG_MIN));
    like[at + q + HALF] = Math.exp(Math.max(scale - e, LOG_MIN));
  }
}

// The gain, and what it is before it wanders: for each amplitude the phases more than once around
const gain = new Float64Array(LEVELS*PHASES), WIDE = 2*PHASES + 2, wide = new Float64Array(LEVELS*WIDE);

/** Turns the phases: gain of an amplitude = scale * taps * wide, where taps are the probabilities of turns by low phases or more.
 * Four of them are done at a time. */
function turn(l, taps, low, scale) {
  const to = l*PHASES, from = l*WIDE, count = taps.length;
  let i = 0;
  for (; i < count - 2; i += 4) {
    const w0 = scale*taps[i], w1 = scale*taps[i + 1], w2 = scale*taps[i + 2], w3 = i + 3 < count ? scale*taps[i + 3] : 0;
    let p = from + (2*PHASES - low - i - 3) % PHASES, d = wide[p], c = wide[p + 1], b = wide[p + 2];
    p += 3;
    if (i === 0) for (let q = to; q < to + PHASES; q += 2, p += 2) {
      const a = wide[p], z = wide[p + 1];
      gain[q] = w0*a + w1*b + w2*c + w3*d;
      gain[q + 1] = w0*z + w1*a + w2*b + w3*c;
      d = b; c = a; b = z;
    } else for (let q = to; q < to + PHASES; q += 2, p += 2) {
      const a = wide[p], z = wide[p + 1];
      gain[q] += w0*a + w1*b + w2*c + w3*d;
      gain[q + 1] += w0*z + w1*a + w2*b + w3*c;
      d = b; c = a; b = z;
    }
  }
  for (; i < count; i++) {
    const w = scale*taps[i];
    for (let q = to, p = from + (2*PHASES - low - i) % PHASES; q < to + PHASES; q++, p++) gain[q] += w*wide[p];
  }
}
/** The same if any phase may follow any other */
function turnEvenly(l, {mean, wave, gap}, scale) {
  const to = l*PHASES, from = l*WIDE;
  let sum = 0, x = 0, y = 0;
  for (let q = 0; q < HALF; q++) {
    const a = wide[from + q], b = wide[from + q + HALF];
    sum += a + b;
    x += (a - b)*cos[q];
    y += (a - b)*sin[q];
  }
  const middle = scale*mean*sum, less = scale*gap;
  x *= scale*wave;
  y *= scale*wave;
  for (let q = 0; q < HALF; q++) {
    const w = x*cos[q] + y*sin[q];
    gain[to + q] = middle + w - less*wide[from + q + HALF];
    gain[to + q + HALF] = middle - w - less*wide[from + q];
  }
}
/** Multiplies the gain by the sums of a symbol and lets it wander to the next one, or back. Returns the sum before that; the result is
 * divided by it. */
function advance(levels, stay, even, taps, low, from) {
  let sum = 0;
  if (levels === 1) {
    for (let q = 0; q < PHASES; q++) {
      const g = gain[q]*sums[from + q];
      sum += g;
      wide[q] = wide[q + PHASES] = g;
    }
    wide[2*PHASES] = wide[0]; wide[2*PHASES + 1] = wide[1];
    turn(0, taps, low, sum > 0 ? 1/sum : 1);
    return sum;
  }
  const share = (1 - stay)/LEVELS;         // the amplitude changes first; the order makes no difference
  for (let q = 0; q < PHASES; q++) {
    const a = gain[q]*sums[from + q], b = gain[q + PHASES]*sums[from + q + PHASES], c = gain[q + 2*PHASES]*sums[from + q + 2*PHASES];
    const all = a + b + c, other = share*all;
    sum += all;
    wide[q] = wide[q + PHASES] = stay*a + other;
    wide[q + WIDE] = wide[q + WIDE + PHASES] = stay*b + other;
    wide[q + 2*WIDE] = wide[q + 2*WIDE + PHASES] = stay*c + other;
  }
  const scale = sum > 0 ? 1/sum : 1;
  for (let l = 0; l < LEVELS; l++) {
    const o = l*WIDE;
    wide[o + 2*PHASES] = wide[o]; wide[o + 2*PHASES + 1] = wide[o + 1];
    if (even) turnEvenly(l, even, scale); else turn(l, taps, low, scale);
  }
  return sum;
}

/** One run through the symbols; returns the log of the probability of the recording against noise alone. */
function runForward({levels, stay, even, ahead, low}, states, base) {
  const size = levels*PHASES, set = levels > 1 ? PHASES : 0;
  gain.fill(1/size, 0, size);
  let log = base, product = 1;
  for (let k = 0; k < SYMBOLS; k++) {
    for (let i = 0, at = k*size; i < size; i++) states[at + i] = gain[i];
    const sum = advance(levels, stay, even, ahead, low, k*TONE_ROW + set);
    product *= sum > 0 ? sum : TINY;
    if (product < TINY_PRODUCT) { log += Math.log(product); product = 1; }
  }
  return log + Math.log(product);
}

const toneChance = new Float64Array(SYMBOLS*TONES), post = new Float64Array(DATA_SYMBOLS*TONES), chances = new Float64Array(TONES);
const both = new Float64Array(LEVELS*PHASES);

/** The way back, with the results of runForward: adds the probabilities of the tones to post, multiplied by share. */
function runBackward({levels, stay, even, behind, high}, states, share) {
  const size = levels*PHASES, set = levels > 1 ? PHASES : 0;
  gain.fill(1, 0, size);
  for (let k = SYMBOLS - 1; k >= COSTAS_LEN; k--) {
    if (syncOf[k] < 0) {
      for (let i = 0, at = k*size; i < size; i++) both[i] = states[at + i]*gain[i];
      let all = 0;
      for (let t = 0; t < TONES; t++) {
        const from = k*SYMBOL_ROW + t*TONE_ROW + set;
        let a = 0, b = 0, c = 0, d = 0;
        for (let i = 0; i < size; i += 4) {
          a += both[i]*like[from + i];
          b += both[i + 1]*like[from + i + 1];
          c += both[i + 2]*like[from + i + 2];
          d += both[i + 3]*like[from + i + 3];
        }
        all += chances[t] = (a + b + c + d)*toneChance[k*TONES + t];
      }
      if (all > 0) for (let t = 0, o = dataOf(k)*TONES; t < TONES; t++) post[o + t] += share/all*chances[t];
    }
    advance(levels, stay, even, behind, -high, k*TONE_ROW + set);
  }
}

/** Runs the first count models. Returns the log of the probability of the recording against noise alone.
 *   tones: the tones are these
 *   prior: if not, the log-likelihood ratios of the bits that are known from elsewhere, or null
 *   llr: gets those of the data bits without prior, or null
 * Only models are run that were likely enough every time since prepare(). */
export function track(count, tones, prior, llr) {
  let steady = 0, fading = 0;
  for (let k = 0; k < SYMBOLS; k++) {
    const c = syncOf[k], o = k*TONES, is = c >= 0 ? bitsOf[COSTAS[c]] : tones ? bitsOf[tones[k]] : -1;
    steady += topSteady[k];
    fading += topFading[k];
    if (is >= 0 || !prior) for (let t = 0; t < TONES; t++) toneChance[o + t] = is < 0 ? 1/TONES : t === is ? 1 : 0;
    else {
      const i = SYMBOL_BITS*dataOf(k);
      let all = 0;
      for (let t = 0; t < TONES; t++) {
        const x = (t & 4 ? prior[i] : -prior[i]) + (t & 2 ? prior[i + 1] : -prior[i + 1]) + (t & 1 ? prior[i + 2] : -prior[i + 2]);
        all += toneChance[o + t] = Math.exp(0.5*x);
      }
      for (let t = 0; t < TONES; t++) toneChance[o + t] /= all;
    }
    const at = k*TONE_ROW, first = k*SYMBOL_ROW;
    if (is >= 0) for (let i = 0, from = first + is*TONE_ROW; i < TONE_ROW; i++) sums[at + i] = like[from + i];
    else {
      const w0 = toneChance[o], w1 = toneChance[o + 1], w2 = toneChance[o + 2], w3 = toneChance[o + 3];
      const w4 = toneChance[o + 4], w5 = toneChance[o + 5], w6 = toneChance[o + 6], w7 = toneChance[o + 7];
      for (let i = 0; i < TONE_ROW; i++) {
        const f = first + i;
        sums[at + i] = w0*like[f] + w1*like[f + TONE_ROW] + w2*like[f + 2*TONE_ROW] + w3*like[f + 3*TONE_ROW]
          + w4*like[f + 4*TONE_ROW] + w5*like[f + 5*TONE_ROW] + w6*like[f + 6*TONE_ROW] + w7*like[f + 7*TONE_ROW];
      }
    }
  }
  const evidence = models.slice(0, count).map((m, i) => useful[i] ? runForward(m, forward[i], m.odds + (m.levels > 1 ? fading : steady)) : -Infinity);
  const most = Math.max(...evidence);
  let sum = 0;
  evidence.forEach((e, i) => { if (e < most - C.TRACK_UNLIKELY) useful[i] = 0; else sum += Math.exp(e - most); });
  if (llr) {
    post.fill(0);
    evidence.forEach((e, i) => { if (useful[i]) runBackward(models[i], forward[i], Math.exp(e - most)); });
    for (let i = 0; i < LDPC_N; i++) {
      const o = Math.floor(i/SYMBOL_BITS)*TONES, bit = SYMBOL_BITS - 1 - i % SYMBOL_BITS;
      let on = TINY, off = TINY;
      for (let t = 0; t < TONES; t++) if (t >> bit & 1) on += post[o + t]; else off += post[o + t];
      llr[i] = Math.log(on/off) - (prior ? prior[i] : 0);
    }
  }
  return most + Math.log(sum);
}
