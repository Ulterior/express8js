// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// osd.js -- ordered-statistics decoding of order 3, the second stage of the error
// correction.
//
// The 91 most reliable independent bits determine a codeword. From them it tries every
// pattern of 1 or 2 flipped bits that leaves few errors in the next 40 bits, and every
// pattern of 3 whose first 14 parity errors number at most 1. Those triples are found by
// hashing the 14-bit parity patterns of all pairs. The pairs are added as the outer bit
// advances, so each triple turns up once. The result is the codeword with the smallest
// weighted distance.
import {BITS_ALTERNATE, BITS_BYTES, BITS_NIBBLES, BITS_PAIRS, BYTE_BITS, CODE_WORD_BITS, CODE_WORD_MASK, CODE_WORD_SHIFT, LDPC_K,
  LDPC_N, LLR_LIMIT, OSD_HASH_BITS, OSD_MAX_ERRORS, OSD_PIVOT_EXTRA, OSD_TEST_BITS} from './constants.js';
import {crcOf, parityOf} from './ldpc.js';

const WORDS = Math.ceil(LDPC_N/CODE_WORD_BITS);       // a codeword is a row of 6 words
const PARITY_WORD = LDPC_K >> CODE_WORD_SHIFT, PARITY_SHIFT = LDPC_K & CODE_WORD_MASK;           // where the parity bits start
const PARITY_MASK = -1 << PARITY_SHIFT;
const HIGH_MASK = 2**(OSD_TEST_BITS - CODE_WORD_BITS) - 1, HASH_SIZE = 1 << OSD_HASH_BITS, HASH_MASK = HASH_SIZE - 1;

const g = new Int32Array(LDPC_K*WORDS);    // the generator matrix, one row per information bit
const weight = new Float64Array(LDPC_N), column = new Uint8Array(LDPC_N);
const hard = new Int32Array(WORDS), start = new Int32Array(WORDS), best = new Int32Array(WORDS);
const one = new Int32Array(WORDS), two = new Int32Array(WORDS), three = new Int32Array(WORDS);
const low = new Int32Array(LDPC_K), high = new Int32Array(LDPC_K), free = new Uint8Array(LDPC_K);
const head = new Uint16Array(HASH_SIZE), next = new Uint16Array(LDPC_K*LDPC_K/2);
const pairA = new Uint8Array(next.length), pairB = new Uint8Array(next.length);

function ones(x) {
  x -= x >>> 1 & BITS_ALTERNATE;
  x = (x & BITS_PAIRS) + (x >>> 2 & BITS_PAIRS);
  return Math.imul(x + (x >>> 4) & BITS_NIBBLES, BITS_BYTES) >>> CODE_WORD_BITS - BYTE_BITS;
}
/** parity bits 0-31 and 32-39 of a word */
const lowBits = w => w[PARITY_WORD] >>> PARITY_SHIFT | w[PARITY_WORD + 1] << CODE_WORD_BITS - PARITY_SHIFT;
const highBits = w => (w[PARITY_WORD + 1] >>> PARITY_SHIFT | w[PARITY_WORD + 2] << CODE_WORD_BITS - PARITY_SHIFT) & HIGH_MASK;
const bitAt = (w, i) => w[i >> CODE_WORD_SHIFT] >>> (i & CODE_WORD_MASK) & 1;

/** out = w with row r of the matrix added */
function addRow(out, w, r) {
  for (let k = 0, a = r*WORDS; k < WORDS; k++) out[k] = w[k] ^ g[a + k];
}
/** sum + the weights of the bits set in w, from word first on; gives up at limit */
function distance(w, first, sum, limit) {
  for (let k = first; k < WORDS; k++) {
    let x = w[k];
    if (first && k === PARITY_WORD) x &= PARITY_MASK;
    while (x) {
      const bit = x & -x;
      sum += weight[k*CODE_WORD_BITS + CODE_WORD_MASK - Math.clz32(bit)];
      if (sum >= limit) return limit;
      x ^= bit;
    }
  }
  return sum;
}

/** the generator matrix with its columns in decreasing reliability, reduced so that the
 * first 91 of them are the unit matrix. Returns false if there are not enough independent
 * columns for that. */
function reduce() {
  let regular = true;
  g.fill(0);
  for (let c = 0; c < LDPC_N; c++) {
    const k = c >> CODE_WORD_SHIFT, bit = 1 << (c & CODE_WORD_MASK), from = column[c];
    if (from < LDPC_K) g[from*WORDS + k] |= bit;
    else for (let r = 0, p = (from - LDPC_K)*LDPC_K; r < LDPC_K; r++) if (parityOf[p + r]) g[r*WORDS + k] |= bit;
  }
  for (let i = 0; i < LDPC_K; i++) {
    const pivot = i*WORDS, k = i >> CODE_WORD_SHIFT, bit = 1 << (i & CODE_WORD_MASK);
    if (!(g[pivot + k] & bit)) {           // swap in the next column that has this row
      let c = i + 1;
      while (c < LDPC_K + OSD_PIVOT_EXTRA && !(g[pivot + (c >> CODE_WORD_SHIFT)] >>> (c & CODE_WORD_MASK) & 1)) c++;
      if (c === LDPC_K + OSD_PIVOT_EXTRA) { regular = false; continue; }
      const kc = c >> CODE_WORD_SHIFT, sc = c & CODE_WORD_MASK;
      for (let r = 0; r < LDPC_K*WORDS; r += WORDS) {
        const differ = (g[r + k] >>> (i & CODE_WORD_MASK) ^ g[r + kc] >>> sc) & 1;
        g[r + k] ^= differ << (i & CODE_WORD_MASK);
        g[r + kc] ^= differ << sc;
      }
      const t = column[i]; column[i] = column[c]; column[c] = t;
    }
    const p0 = g[pivot], p1 = g[pivot + 1], p2 = g[pivot + 2], p3 = g[pivot + 3], p4 = g[pivot + 4], p5 = g[pivot + 5];
    for (let r = 0; r < LDPC_K*WORDS; r += WORDS) {
      if (!(g[r + k] & bit) || r === pivot) continue;
      g[r] ^= p0; g[r + 1] ^= p1; g[r + 2] ^= p2; g[r + 3] ^= p3; g[r + 4] ^= p4; g[r + 5] ^= p5;
    }
  }
  return regular;
}

/** Writes the best codeword to word. Returns its number of hard errors, negative if its
 * CRC is wrong, or 0 if there is nothing to decode. known[i] = 1: bit i is known and never
 * flipped. */
export function orderedStatistics(llr, known, word) {
  const size = new Float64Array(LDPC_N);
  for (let i = 0; i < LDPC_N; i++) {
    size[i] = Math.abs(llr[i]);
    if (!(size[i] <= LLR_LIMIT)) return 0;
  }
  column.set(Array.from(size.keys()).sort((a, b) => size[b] - size[a] || b - a));
  const regular = reduce();
  hard.fill(0);
  let count = 0;                           // the bits that may be flipped
  for (let i = 0; i < LDPC_N; i++) {
    weight[i] = size[column[i]];
    if (llr[column[i]] >= 0) hard[i >> CODE_WORD_SHIFT] |= 1 << (i & CODE_WORD_MASK);
    if (i < LDPC_K && !(known && known[column[i]])) free[count++] = i;
  }
  // no flips: where the codeword of the reliable bits differs from the hard decisions
  start.set(hard);
  for (let r = 0; r < LDPC_K; r++) if (bitAt(hard, r)) addRow(start, start, r);
  best.set(start);
  let limit = distance(start, 0, 0, Infinity);

  for (let i = 0; i < count; i++) {
    const row = g.subarray(free[i]*WORDS, (free[i] + 1)*WORDS);
    low[i] = lowBits(row);
    high[i] = highBits(row);
  }
  for (let i = count - 1; i >= 0; i--) {   // one or two flips
    const a = free[i];
    addRow(one, start, a);
    const x = lowBits(one), y = highBits(one);
    if (ones(x) + ones(y) + 1 <= OSD_MAX_ERRORS) {
      const d = regular ? distance(one, PARITY_WORD, weight[a], limit) : distance(one, 0, 0, limit);
      if (d < limit) { limit = d; best.set(one); }
    }
    for (let j = i - 1; j >= 0; j--) {
      if (ones(x ^ low[j]) + ones(y ^ high[j]) + 2 > OSD_MAX_ERRORS) continue;
      const b = free[j];
      addRow(two, one, b);
      const d = regular ? distance(two, PARITY_WORD, weight[a] + (bitAt(two, b) ? weight[b] : 0), limit) : distance(two, 0, 0, limit);
      if (d < limit) { limit = d; best.set(two); }
    }
  }
  head.fill(0);
  let pairs = 0;
  for (let i = 2; i < count; i++) {        // three flips
    const last = low[i - 1];
    for (let j = i - 2; j >= 0; j--) {     // add the pairs whose larger bit is the previous one
      const p = (last ^ low[j]) & HASH_MASK;
      pairs++;
      pairA[pairs] = free[i - 1]; pairB[pairs] = free[j]; next[pairs] = head[p]; head[p] = pairs;
    }
    addRow(one, start, free[i]);
    const p = lowBits(one) & HASH_MASK;
    for (let e = 0; e <= OSD_HASH_BITS; e++) {
      for (let q = head[p ^ (1 << e >> 1)]; q; q = next[q]) {
        addRow(two, one, pairA[q]);
        addRow(three, two, pairB[q]);
        const d = distance(three, 0, 0, limit);
        if (d < limit) { limit = d; best.set(three); }
      }
    }
  }
  let errors = 0, crc = 0;
  for (let k = 0; k < WORDS; k++) errors += ones(best[k]);
  for (let i = 0; i < LDPC_N; i++) word[column[i]] = bitAt(best, i) ^ bitAt(hard, i);
  for (let i = 0; i < LDPC_K; i++) if (word[i]) crc ^= crcOf[i];
  return crc ? -errors : errors;
}
