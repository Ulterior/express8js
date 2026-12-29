// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// bp.js -- belief propagation, the first and faster stage of the error correction.
import * as C from './constants.js';
import {CHECKS} from './ldpc-tables.js';
import {crcOf} from './ldpc.js';

// Constants of this file are faster than imported ones, which V8 reads from memory each time.
const {BIT_CHECKS, BP_LEARNT, BP_MAX_ITER, BP_MIN_CHECKS, BP_MIN_ITER, BP_STALL, CHECK_BITS, LDPC_K, LDPC_M, LDPC_N} = C;
const {TANH_LIMIT, TANH_P1, TANH_P3, TANH_P5, TANH_P7, TANH_P9, TANH_P11, TANH_P13, TANH_Q0, TANH_Q2, TANH_Q4, TANH_Q6} = C;
const {ATANH_LIMIT_1, ATANH_LIMIT_2, ATANH_LIMIT_3, ATANH_LIMIT_4, ATANH_MAX, ATANH_OFFSET_2, ATANH_OFFSET_3, ATANH_OFFSET_4,
  ATANH_SLOPE_1, ATANH_SLOPE_2, ATANH_SLOPE_3, ATANH_SLOPE_4} = C;

// Edge e = CHECK_BITS*m + t joins check m and its bit number t.
const size = Uint8Array.from(CHECKS, bits => bits.length);
const bitOf = new Uint8Array(LDPC_M*CHECK_BITS);
const edgesOf = new Uint16Array(LDPC_N*BIT_CHECKS);
{
  const count = new Uint8Array(LDPC_N);
  CHECKS.forEach((bits, m) => bits.forEach((bit, t) => {
    bitOf[CHECK_BITS*m + t] = bit - 1;
    edgesOf[BIT_CHECKS*(bit - 1) + count[bit - 1]++] = CHECK_BITS*m + t;
  }));
}

/** rational fit, error < 1e-6 */
function tanh(x) {
  if (x > TANH_LIMIT) x = TANH_LIMIT;
  else if (x < -TANH_LIMIT) x = -TANH_LIMIT;
  const y = x*x;
  const p = ((((((TANH_P13*y + TANH_P11)*y + TANH_P9)*y + TANH_P7)*y + TANH_P5)*y + TANH_P3)*y + TANH_P1)*x;
  const q = ((TANH_Q6*y + TANH_Q4)*y + TANH_Q2)*y + TANH_Q0;
  return p/q;
}

/** 2 atanh(x), in straight pieces as in WSJT-X */
function twiceAtanh(x) {
  const z = Math.abs(x);
  if (z <= ATANH_LIMIT_1) return x*(2/ATANH_SLOPE_1);     // no branch for the sign, which nobody can predict
  let y;
  if (z <= ATANH_LIMIT_2) y = (z - ATANH_OFFSET_2)*(2/ATANH_SLOPE_2);
  else if (z <= ATANH_LIMIT_3) y = (z - ATANH_OFFSET_3)*(2/ATANH_SLOPE_3);
  else if (z <= ATANH_LIMIT_4) y = (z - ATANH_OFFSET_4)*(2/ATANH_SLOPE_4);
  else y = 2*ATANH_MAX;
  return x < 0 ? -y : y;
}

const EDGES = LDPC_M*CHECK_BITS;
const toCheck = new Float64Array(EDGES), others = new Float64Array(EDGES), toBit = new Float64Array(EDGES);
const z = new Float64Array(LDPC_N), total = new Float64Array(LDPC_N);
// the checks with 6 bits have an edge that is not used: its place in the tables
const unused = Uint16Array.from(CHECKS.flatMap((bits, m) => bits.length < CHECK_BITS ? [CHECK_BITS*m + CHECK_BITS - 1] : []));

/** What each check tells its bits: from the product over the others. */
function passOn() {
  for (let e = 0; e < EDGES; e++) toCheck[e] = tanh(-0.5*(z[bitOf[e]] - toBit[e]));
  for (let i = 0; i < unused.length; i++) toCheck[unused[i]] = 1;
  for (let e = 0; e < EDGES; e += CHECK_BITS) {
    const a = toCheck[e], b = toCheck[e + 1], c = toCheck[e + 2], d = toCheck[e + 3], f = toCheck[e + 4], g = toCheck[e + 5], h = toCheck[e + 6];
    const ab = -a*b, abc = ab*c, abcd = abc*d, gh = g*h, fgh = f*gh, dfgh = d*fgh, cdfgh = c*dfgh;
    others[e] = -b*cdfgh; others[e + 1] = -a*cdfgh; others[e + 2] = ab*dfgh; others[e + 3] = abc*fgh;
    others[e + 4] = abcd*gh; others[e + 5] = abcd*f*h; others[e + 6] = abcd*f*g;
  }
  for (let e = 0; e < EDGES; e++) toBit[e] = twiceAtanh(others[e]);
}

/** The number of checks that fail, which are those with an odd number of positive values. The sign of their product tells that, unless
 * one is 0. */
function countFailed() {
  let failed = 0;
  for (let m = 0, e = 0; m < LDPC_M; m++, e += CHECK_BITS) {
    const n = size[m], product = z[bitOf[e]]*z[bitOf[e + 1]]*z[bitOf[e + 2]]*(z[bitOf[e + 3]]*z[bitOf[e + 4]]*z[bitOf[e + 5]])
      *(n === CHECK_BITS ? z[bitOf[e + 6]] : -1);
    if (product > 0) failed++;
    else if (product === 0) {
      let parity = 0;
      for (let t = e; t < e + n; t++) if (z[bitOf[t]] > 0) parity ^= 1;
      failed += parity;
    }
  }
  return failed;
}

let fewest = LDPC_M;
/** the fewest checks that failed in a round of the last call of beliefPropagation */
export const fewestFailed = () => fewest;

/** Returns true if it finds a valid codeword, which it writes to word. known[i] = 1: bit i
 * is known. saved: gets the running sums after each of the first rounds; learnt, if not null, the
 * soft bits of round BP_LEARNT. */
export function beliefPropagation(llr, known, saved, word, learnt) {
  let stalled = 0, before = 0;
  fewest = LDPC_M;
  toBit.fill(0);
  total.fill(0);
  for (let round = 0; ; round++) {
    for (let i = 0, e = 0; i < LDPC_N; i++, e += BIT_CHECKS) {
      const v = llr[i] + toBit[edgesOf[e]] + toBit[edgesOf[e + 1]] + toBit[edgesOf[e + 2]];
      z[i] = v;
      total[i] += v;
    }
    if (known) for (let i = 0; i < LDPC_N; i++) if (known[i]) { total[i] += llr[i] - z[i]; z[i] = llr[i]; }
    if (round > 0 && round <= saved.length) saved[round - 1].set(total);
    if (learnt && round === BP_LEARNT) learnt.set(z);

    const failed = countFailed();
    if (failed < fewest) fewest = failed;
    if (failed === 0) {
      let crc = 0;
      for (let i = 0; i < LDPC_N; i++) word[i] = z[i] > 0 ? 1 : 0;
      for (let i = 0; i < LDPC_K; i++) if (word[i]) crc ^= crcOf[i];
      if (crc === 0) return true;
    }
    if (round > 0) {
      stalled = failed < before ? 0 : stalled + 1;
      if (stalled >= BP_STALL && round >= BP_MIN_ITER && failed > BP_MIN_CHECKS) return false;
    }
    before = failed;
    if (round === BP_MAX_ITER) return false;

    passOn();
  }
}
