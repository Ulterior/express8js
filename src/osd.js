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
//
// The generator matrix is kept by columns: 91 bits in 3 words. Elimination then means to add a mask to the columns that
// have the bit of the pivot, and an information bit is a column with a single 1, for which there is nothing to do.
import * as C from './constants.js';
import {crcOf, parityOf} from './ldpc.js';

// Constants of this file are faster than imported ones, which V8 reads from memory each time.
const {BITS_ALTERNATE, BITS_BYTES, BITS_NIBBLES, BITS_PAIRS, BYTE_BITS, BYTE_MASK, CODE_WORD_BITS: W, CODE_WORD_MASK: MASK, LDPC_K: K, LDPC_N: N,
  LLR_LIMIT, OSD_HASH_BITS, OSD_MAX_ERRORS, OSD_PIVOT_EXTRA, OSD_TEST_BITS} = C;
const PIVOTS = K + OSD_PIVOT_EXTRA, ROWS = 3*W;             // 91 rows, and some that are not used
const HIGH_MASK = 2**(OSD_TEST_BITS - W) - 1, HASH_SIZE = 1 << OSD_HASH_BITS, HASH_MASK = HASH_SIZE - 1;

// the columns of the generator matrix, and the same in the order of their reliability
const base0 = new Int32Array(N), base1 = new Int32Array(N), base2 = new Int32Array(N);
for (let c = 0; c < N; c++) {
  for (let r = 0; r < K; r++) if (c < K ? c === r : parityOf[(c - K)*K + r]) (r < W ? base0 : r < 2*W ? base1 : base2)[c] |= 1 << (r & MASK);
}
const col0 = new Int32Array(N), col1 = new Int32Array(N), col2 = new Int32Array(N), column = new Uint8Array(N);
// the parity bits of each row after that: 0-31, 32-63 and 64-82
const row0 = new Int32Array(ROWS), row1 = new Int32Array(ROWS), row2 = new Int32Array(ROWS), square = new Int32Array(W);
const size = new Float64Array(N), weight = new Float64Array(N), hard = new Uint8Array(N), free = new Uint8Array(K);
// the first 91 bits of each row: a single one, unless some of the columns depend on others
const unit0 = new Int32Array(ROWS), unit1 = new Int32Array(ROWS), unit2 = new Int32Array(ROWS);
for (let r = 0; r < K; r++) (r < W ? unit0 : r < 2*W ? unit1 : unit2)[r] = 1 << (r & MASK);
const mixed0 = new Int32Array(ROWS), mixed1 = new Int32Array(ROWS), mixed2 = new Int32Array(ROWS);
const low = new Int32Array(K), high = new Int32Array(K);
const head = new Uint16Array(HASH_SIZE), next = new Uint16Array(K*K/2), pair = new Uint16Array(next.length);

function ones(x) {
  x -= x >>> 1 & BITS_ALTERNATE;
  x = (x & BITS_PAIRS) + (x >>> 2 & BITS_PAIRS);
  return Math.imul(x + (x >>> 4) & BITS_NIBBLES, BITS_BYTES) >>> W - BYTE_BITS;
}

/** sum + the weights of the bits set in word x, whose bit 0 has the weight number at; gives up at limit */
function addWeights(x, at, sum, limit) {
  while (x) {
    const bit = x & -x;
    sum += weight[at + MASK - Math.clz32(bit)];
    if (sum >= limit) return limit;
    x ^= bit;
  }
  return sum;
}
/** the weighted distance of a codeword from the hard decisions; u, v, w: its first 91 bits, x, y, z: the parity bits */
function distance(u, v, w, x, y, z, limit) {
  const first = addWeights(w, 2*W, addWeights(v, W, addWeights(u, 0, 0, limit), limit), limit);
  return first < limit ? addWeights(z, K + 2*W, addWeights(y, K + W, addWeights(x, K, first, limit), limit), limit) : limit;
}

/** the numbers of the bits in decreasing reliability, by merging sorted runs */
const spare = new Uint8Array(N);
function sortBits() {
  let from = column, to = spare;
  for (let i = 0; i < N; i++) from[i] = N - 1 - i;       // of two that are equal the later one comes first
  for (let i = 0; i < N; i += 6) {                       // short runs by insertion
    const end = i + 6 < N ? i + 6 : N;
    for (let j = i + 1; j < end; j++) {
      const c = from[j], v = size[c];
      let k = j - 1;
      while (k >= i && size[from[k]] < v) { from[k + 1] = from[k]; k--; }
      from[k + 1] = c;
    }
  }
  for (let run = 6; run < N; run *= 2) {
    for (let i = 0; i < N; i += 2*run) {
      const middle = i + run < N ? i + run : N, end = i + 2*run < N ? i + 2*run : N;
      let a = i, b = middle, o = i;
      while (a < middle && b < end) to[o++] = size[from[b]] > size[from[a]] ? from[b++] : from[a++];
      while (a < middle) to[o++] = from[a++];
      while (b < end) to[o++] = from[b++];
    }
    const t = from; from = to; to = t;
  }
  if (from !== column) column.set(from);
}

/** adds the pivot, column i, to the other rows: its mask to all columns from first on that have its bit, which is number b of word */
function eliminate(word, b, first, m0, m1, m2) {
  for (let c = first; c < N; c++) {
    const has = -(word[c] >>> b & 1);
    col0[c] ^= m0 & has; col1[c] ^= m1 & has; col2[c] ^= m2 & has;
  }
}

/** Brings the columns into the order of column and reduces them so that the first 91 are the unit matrix. Returns false if there are not
 * enough independent ones for that. */
function reduce() {
  let open = N;                                          // the first column that is not a unit one, if there is any
  for (let i = 0; i < N; i++) { const c = column[i]; col0[i] = base0[c]; col1[i] = base1[c]; col2[i] = base2[c]; }
  for (let i = 0; i < K; i++) {
    const word = i < W ? col0 : i < 2*W ? col1 : col2, bit = 1 << (i & MASK);
    let c = i;
    while (c < PIVOTS && !(word[c] & bit)) c++;          // the next column that has this row
    if (c === PIVOTS) { if (open === N) open = i; continue; }
    if (c !== i) {
      let t = col0[i]; col0[i] = col0[c]; col0[c] = t;
      t = col1[i]; col1[i] = col1[c]; col1[c] = t;
      t = col2[i]; col2[i] = col2[c]; col2[c] = t;
      t = column[i]; column[i] = column[c]; column[c] = t;
    }
    const m0 = word === col0 ? col0[i] ^ bit : col0[i], m1 = word === col1 ? col1[i] ^ bit : col1[i], m2 = word === col2 ? col2[i] ^ bit : col2[i];
    if (m0 | m1 | m2) eliminate(word, i & MASK, open < i ? open : i, m0, m1, m2);
  }
  return open === N;
}

/** to[at + r], bit c = from[first + c], bit r, for a square of 32 x 32; columns past the last count as 0 */
function transpose(from, first, to, at) {
  for (let i = 0; i < W; i++) square[i] = first + i < N ? from[first + i] : 0;
  for (let j = W/2, m = 0x0000ffff; j; j >>= 1, m ^= m << j) {
    for (let k = 0; k < W; k = (k + j + 1) & ~j) {
      const t = (square[k] >>> j ^ square[k + j]) & m;
      square[k] ^= t << j;
      square[k + j] ^= t;
    }
  }
  for (let i = 0; i < W; i++) to[at + i] = square[i];
}

/** rows from the columns first ... first + ROWS - 1 */
function rowsOf(first, to0, to1, to2) {
  for (let at = 0; at < ROWS; at += W) {
    const from = at === 0 ? col0 : at === W ? col1 : col2;
    transpose(from, first, to0, at);
    transpose(from, first + W, to1, at);
    transpose(from, first + 2*W, to2, at);
  }
}

/** Writes the best codeword to word. Returns its number of hard errors, negative if its
 * CRC is wrong, or 0 if there is nothing to decode. known[i] = 1: bit i is known and never
 * flipped. */
export function orderedStatistics(llr, known, word) {
  for (let i = 0; i < N; i++) {
    size[i] = Math.abs(llr[i]);
    if (!(size[i] <= LLR_LIMIT)) return 0;
  }
  sortBits();
  let i0 = unit0, i1 = unit1, i2 = unit2;
  if (!reduce()) {
    i0 = mixed0; i1 = mixed1; i2 = mixed2;
    rowsOf(0, i0, i1, i2);
    for (let r = 0; r < K; r++) i2[r] &= (1 << K - 2*W) - 1;
  }
  rowsOf(K, row0, row1, row2);
  // no flips: where the codeword of the reliable bits differs from the hard decisions
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, s5 = 0, count = 0;
  for (let i = 0; i < K; i++) {
    const c = column[i];
    weight[i] = size[c];
    hard[i] = llr[c] >= 0 ? 1 : 0;
    if (!(known && known[c])) free[count++] = i;       // the bits that may be flipped
    if (!hard[i]) continue;
    s0 ^= i0[i] ^ unit0[i]; s1 ^= i1[i] ^ unit1[i]; s2 ^= i2[i] ^ unit2[i];
    s3 ^= row0[i]; s4 ^= row1[i]; s5 ^= row2[i];
  }
  for (let i = K; i < N; i++) {
    const c = column[i], b = i - K;
    weight[i] = size[c];
    hard[i] = llr[c] >= 0 ? 1 : 0;
    if (b < W) s3 ^= hard[i] << b; else if (b < 2*W) s4 ^= hard[i] << b - W; else s5 ^= hard[i] << b - 2*W;
  }
  let b0 = s0, b1 = s1, b2 = s2, b3 = s3, b4 = s4, b5 = s5, limit = distance(s0, s1, s2, s3, s4, s5, Infinity);

  for (let i = 0; i < count; i++) {
    const r = free[i];
    low[i] = row0[r];
    high[i] = row1[r] & HIGH_MASK;
  }
  for (let i = count - 1; i >= 0; i--) {   // one or two flips
    const a = free[i], t0 = s0 ^ i0[a], t1 = s1 ^ i1[a], t2 = s2 ^ i2[a], t3 = s3 ^ row0[a], t4 = s4 ^ row1[a], t5 = s5 ^ row2[a], y = t4 & HIGH_MASK;
    if (ones(t3) + ones(y) + 1 <= OSD_MAX_ERRORS) {
      const d = distance(t0, t1, t2, t3, t4, t5, limit);
      if (d < limit) { limit = d; b0 = t0; b1 = t1; b2 = t2; b3 = t3; b4 = t4; b5 = t5; }
    }
    for (let j = i - 1; j >= 0; j--) {
      const errors = ones(t3 ^ low[j]);
      if (errors > OSD_MAX_ERRORS - 2 || errors + ones(y ^ high[j]) > OSD_MAX_ERRORS - 2) continue;
      const b = free[j], u0 = t0 ^ i0[b], u1 = t1 ^ i1[b], u2 = t2 ^ i2[b], u3 = t3 ^ row0[b], u4 = t4 ^ row1[b], u5 = t5 ^ row2[b];
      const d = distance(u0, u1, u2, u3, u4, u5, limit);
      if (d < limit) { limit = d; b0 = u0; b1 = u1; b2 = u2; b3 = u3; b4 = u4; b5 = u5; }
    }
  }
  head.fill(0);
  let pairs = 0;
  for (let i = 2; i < count; i++) {        // three flips
    const last = low[i - 1], larger = free[i - 1] << BYTE_BITS;
    for (let j = i - 2; j >= 0; j--) {     // add the pairs whose larger bit is the previous one
      const p = (last ^ low[j]) & HASH_MASK;
      pairs++;
      pair[pairs] = larger | free[j]; next[pairs] = head[p]; head[p] = pairs;
    }
    const a = free[i], t3 = s3 ^ row0[a], p = t3 & HASH_MASK;
    for (let e = 0; e <= OSD_HASH_BITS; e++) {
      for (let q = head[p ^ (1 << e >> 1)]; q; q = next[q]) {
        const b = pair[q] >> BYTE_BITS, c = pair[q] & BYTE_MASK;
        const u0 = s0 ^ i0[a] ^ i0[b] ^ i0[c], u1 = s1 ^ i1[a] ^ i1[b] ^ i1[c], u2 = s2 ^ i2[a] ^ i2[b] ^ i2[c];
        const u3 = t3 ^ row0[b] ^ row0[c], u4 = s4 ^ row1[a] ^ row1[b] ^ row1[c], u5 = s5 ^ row2[a] ^ row2[b] ^ row2[c];
        const d = distance(u0, u1, u2, u3, u4, u5, limit);
        if (d < limit) { limit = d; b0 = u0; b1 = u1; b2 = u2; b3 = u3; b4 = u4; b5 = u5; }
      }
    }
  }
  const errors = ones(b0) + ones(b1) + ones(b2) + ones(b3) + ones(b4) + ones(b5);
  for (let i = 0; i < N; i++) {
    const at = i < K ? i : i - K + ROWS, w = at < W ? b0 : at < 2*W ? b1 : at < 3*W ? b2 : at < 4*W ? b3 : at < 5*W ? b4 : b5;
    word[column[i]] = w >>> (at & MASK) & 1 ^ hard[i];
  }
  let crc = 0;
  for (let i = 0; i < K; i++) if (word[i]) crc ^= crcOf[i];
  return crc ? -errors : errors;
}
