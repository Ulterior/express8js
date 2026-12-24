// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// bp.js -- belief propagation, the first and faster stage of the error correction.
import {BIT_CHECKS, BP_MAX_ITER, BP_MIN_CHECKS, BP_MIN_ITER, BP_STALL, CHECK_BITS, LDPC_K, LDPC_M, LDPC_N} from './constants.js';
import {CHECKS} from './ldpc-tables.js';
import {crcOf} from './ldpc.js';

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

const TANH_LIMIT = 7.90531110763549805;
/** rational fit, error < 1e-6 */
function tanh(x) {
  if (x > TANH_LIMIT) x = TANH_LIMIT;
  else if (x < -TANH_LIMIT) x = -TANH_LIMIT;
  const y = x*x;
  const p = ((((((-2.76076847742355e-16*y + 2.00018790482477e-13)*y - 8.60467152213735e-11)*y + 5.12229709037114e-08)*y
    + 1.48572235717979e-05)*y + 6.37261928875436e-04)*y + 4.89352455891786e-03)*x;
  const q = ((1.19825839466702e-06*y + 1.18534705686654e-04)*y + 2.26843463243900e-03)*y + 4.89352518554385e-03;
  return p/q;
}

/** 2 atanh(x), in straight pieces as in WSJT-X */
function twiceAtanh(x) {
  const z = x < 0 ? -x : x;
  let y;
  if (z <= 0.664) y = z*(2/0.83);
  else if (z <= 0.9217) y = (z - 0.4064)*(2/0.322);
  else if (z <= 0.9951) y = (z - 0.8378)*(2/0.0524);
  else if (z <= 0.9998) y = (z - 0.9914)*(2/0.0012);
  else y = 14;
  return x < 0 ? -y : y;
}

const toCheck = new Float64Array(LDPC_M*CHECK_BITS), toBit = new Float64Array(LDPC_M*CHECK_BITS);
const z = new Float64Array(LDPC_N), total = new Float64Array(LDPC_N), right = new Float64Array(CHECK_BITS + 1);

/** Returns true if it finds a valid codeword, which it writes to word. known[i] = 1: bit i
 * is known. saved: gets the running sums after each of the first rounds. */
export function beliefPropagation(llr, known, saved, word) {
  let stalled = 0, before = 0;
  toBit.fill(0);
  total.fill(0);
  for (let round = 0; ; round++) {
    for (let i = 0, e = 0; i < LDPC_N; i++, e += BIT_CHECKS) {
      z[i] = known && known[i] ? llr[i] : llr[i] + toBit[edgesOf[e]] + toBit[edgesOf[e + 1]] + toBit[edgesOf[e + 2]];
      total[i] += z[i];
    }
    if (round > 0 && round <= saved.length) saved[round - 1].set(total);

    let failed = 0;
    for (let m = 0, e = 0; m < LDPC_M; m++, e += CHECK_BITS) {
      let parity = 0;
      for (let t = e, end = e + size[m]; t < end; t++) if (z[bitOf[t]] > 0) parity ^= 1;
      failed += parity;
    }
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

    // to each bit: the product over the other bits of the check
    for (let m = 0, e = 0; m < LDPC_M; m++, e += CHECK_BITS) {
      const n = size[m];
      for (let t = 0; t < n; t++) toCheck[e + t] = tanh(-0.5*(z[bitOf[e + t]] - toBit[e + t]));
      right[n - 1] = 1;
      for (let t = n - 2; t >= 0; t--) right[t] = right[t + 1]*toCheck[e + t + 1];
      for (let t = 0, left = 1; t < n; t++) {
        toBit[e + t] = twiceAtanh(-left*right[t]);
        left *= toCheck[e + t];
      }
    }
  }
}
