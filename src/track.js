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
const {COSTAS, COSTAS_ARRAYS, COSTAS_LEN, COSTAS_STEP, DATA_SYMBOLS, LDPC_N, SYMBOLS, SYMBOL_BITS, TONES, TWO_PI,
  TRACK_LEVELS: LEVELS, TRACK_PHASES: PHASES, TRACK_PULSE: PULSE, TRACK_SNR_MAX: SNR_MAX, TRACK_SNR_MIN: SNR_MIN,
  TRACK_LOG_MIN: LOG_MIN, TINY, TINY_PRODUCT} = C;
const HALF = PHASES/2;

/** amplitudes: 1 for a steady signal, then those of fading, equally likely with a Rayleigh distribution of mean square 1 */
const amplitudes = [1, ...Array.from({length: LEVELS}, (_, l) => Math.sqrt(-Math.log(1 - (l + 0.5)/LEVELS)))];
const cos = Float64Array.from({length: HALF}, (_, q) => Math.cos(TWO_PI*q/PHASES));
const sin = Float64Array.from({length: HALF}, (_, q) => Math.sin(TWO_PI*q/PHASES));

/** How the gain changes from one symbol to the next. step: standard deviation of the phase, stay: probability that the
 * amplitude stays, offset: of the frequency. ahead: probability of a turn by low ... high phases; behind: the same
 * seen backwards. */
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
  return {levels, stay, odds: -Math.log(2*offsets + 1), low, high, ahead, behind: ahead.slice().reverse()};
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
const bitsOf = Uint8Array.from({length: TONES}, (_, tone) => C.GRAY_MAP.indexOf(tone));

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

// for each symbol, amplitude (that of a steady signal first), tone and phase: the likelihood, divided by the largest one of the
// symbol, whose logarithm is in top; and its sum over the tones
const SETS = LEVELS + 1, TONE_ROW = PHASES, LEVEL_ROW = TONES*TONE_ROW, SYMBOL_ROW = SETS*LEVEL_ROW;
const like = new Float64Array(SYMBOLS*SYMBOL_ROW), sums = new Float64Array(SYMBOLS*SETS*PHASES);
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
  const root = Math.sqrt(signal);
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
    for (let l = 0; l < SETS; l++) {
      const a = root*amplitudes[l];
      let most = -Infinity;
      for (let t = 0; t < TONES; t++) most = Math.max(most, (2*a*Math.sqrt(power[o + t]) - a*a)/(noises[t]*more) + less[t]);
      if (l) fading = Math.max(fading, most); else steady = most;
    }
    topSteady[k] = steady;
    topFading[k] = fading;
    for (let l = 0; l < SETS; l++) {
      const a = root*amplitudes[l], top = l ? fading : steady;
      for (let b = 0; b < TONES; b++) {
        const t = C.GRAY_MAP[b];
        fillLikelihood(at + l*LEVEL_ROW + b*TONE_ROW, a, noises[t]*more, ampR[o + b], ampI[o + b], top - less[t]);
      }
    }
  }
}
function fillLikelihood(at, a, noise, r, i, top) {
  const u = 2*a/noise, scale = -a*a/noise - top, x = u*r, y = u*i;
  for (let q = 0; q < HALF; q++) {
    const e = x*cos[q] + y*sin[q];
    like[at + q] = Math.exp(Math.max(scale + e, LOG_MIN));
    like[at + q + HALF] = Math.exp(Math.max(scale - e, LOG_MIN));               // half a turn further
  }
}

const gain = new Float64Array(LEVELS*PHASES), wide = new Float64Array(3*PHASES), turned = new Float64Array(LEVELS*PHASES);

/** the gain one symbol further, or back: taps are the probabilities of turns by low phases or more; all are multiplied by scale */
function wander(levels, stay, taps, low, scale) {
  for (let l = 0; l < levels; l++) {
    const at = l*PHASES;
    for (let q = 0; q < PHASES; q++) {
      wide[q] = wide[q + PHASES] = wide[q + 2*PHASES] = gain[at + q]*scale;
      turned[at + q] = 0;
    }
    for (let i = 0; i < taps.length; i++) {
      const w = taps[i], from = PHASES - low - i;
      for (let q = 0; q < PHASES; q++) turned[at + q] += w*wide[from + q];
    }
  }
  if (levels === 1) { for (let q = 0; q < PHASES; q++) gain[q] = turned[q]; return; }
  const share = (1 - stay)/levels;
  for (let q = 0; q < PHASES; q++) {
    let sum = 0;
    for (let l = 0; l < levels; l++) sum += turned[l*PHASES + q];
    for (let l = 0; l < levels; l++) gain[l*PHASES + q] = stay*turned[l*PHASES + q] + share*sum;
  }
}

/** One run through the symbols; returns the log of the probability of the recording against noise alone. */
function runForward({levels, stay, ahead, low}, states, base) {
  const size = levels*PHASES, set = levels > 1 ? PHASES : 0;
  gain.fill(1/size, 0, size);
  let log = base, product = 1;
  for (let k = 0; k < SYMBOLS; k++) {
    const at = k*size, from = k*SETS*PHASES + set;
    let sum = 0;
    for (let i = 0; i < size; i++) {
      states[at + i] = gain[i];
      gain[i] *= sums[from + i];
      sum += gain[i];
    }
    if (!(sum > 0)) sum = TINY;
    product *= sum;
    if (product < TINY_PRODUCT) { log += Math.log(product); product = 1; }
    wander(levels, stay, ahead, low, 1/sum);
  }
  return log + Math.log(product);
}

const toneChance = new Float64Array(SYMBOLS*TONES), post = new Float64Array(DATA_SYMBOLS*TONES), chances = new Float64Array(TONES);
const both = new Float64Array(LEVELS*PHASES);

/** The way back, with the results of runForward: adds the probabilities of the tones to post, multiplied by share. */
function runBackward({levels, stay, behind, high}, states, share) {
  const size = levels*PHASES, set = levels > 1 ? PHASES : 0, tables = levels > 1 ? LEVEL_ROW : 0;
  gain.fill(1, 0, size);
  for (let k = SYMBOLS - 1; k >= COSTAS_LEN; k--) {
    if (syncOf[k] < 0) {
      for (let i = 0; i < size; i++) both[i] = states[k*size + i]*gain[i];
      let all = 0;
      for (let t = 0; t < TONES; t++) {
        let sum = 0;
        for (let l = 0; l < levels; l++) {
          const a = l*PHASES, b = k*SYMBOL_ROW + tables + l*LEVEL_ROW + t*TONE_ROW;
          for (let q = 0; q < PHASES; q++) sum += both[a + q]*like[b + q];
        }
        all += chances[t] = sum*toneChance[k*TONES + t];
      }
      if (all > 0) for (let t = 0, o = dataOf(k)*TONES; t < TONES; t++) post[o + t] += share/all*chances[t];
    }
    const from = k*SETS*PHASES + set;
    let sum = 0;
    for (let i = 0; i < size; i++) sum += gain[i] *= sums[from + i];
    wander(levels, stay, behind, -high, sum > 0 ? 1/sum : 1);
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
    for (let l = 0; l < SETS; l++) {
      const at = (k*SETS + l)*PHASES;
      for (let q = 0; q < PHASES; q++) sums[at + q] = 0;
      for (let t = 0; t < TONES; t++) {
        const w = toneChance[o + t], from = k*SYMBOL_ROW + l*LEVEL_ROW + t*TONE_ROW;
        if (w > 0) for (let q = 0; q < PHASES; q++) sums[at + q] += w*like[from + q];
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
