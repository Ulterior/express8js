// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// ldpc.js -- the error-correcting code: 77 message bits, a CRC of 14 bits and 83
// parity bits. A codeword is a Uint8Array of 174 bits.
import {LDPC_N, LDPC_K, LDPC_M, MSG_BITS, CRC_BITS, CRC_INPUT_BITS, CRC_POLYNOMIAL, HEX_BASE, HEX_BITS} from './constants.js';
import {GENERATOR} from './ldpc-tables.js';

/** parity[m*LDPC_K + k] is 1 if parity bit m adds up information bit k */
export const parityOf = new Uint8Array(LDPC_M*LDPC_K);
GENERATOR.forEach((row, m) => {
  for (let k = 0; k < LDPC_K; k++) {
    const digit = parseInt(row[Math.floor(k/HEX_BITS)], HEX_BASE);
    parityOf[m*LDPC_K + k] = digit >> (HEX_BITS - 1 - k % HEX_BITS) & 1;
  }
});

/** CRC-14 of the message followed by 5 zeros */
function crc14(message) {
  let crc = 0;
  for (let i = 0; i < CRC_INPUT_BITS; i++) {
    const top = crc >> (CRC_BITS - 1) & 1;
    crc = crc << 1 & (1 << CRC_BITS) - 1;
    if (top ^ (i < MSG_BITS ? message[i] : 0)) crc ^= CRC_POLYNOMIAL;
  }
  return crc;
}

/** The CRC is linear: the check of a word is the XOR of these for its set bits. A
 * valid word has the check 0. */
export const crcOf = new Uint16Array(LDPC_K);
for (let k = 0; k < LDPC_K; k++) {
  if (k < MSG_BITS) {
    const one = new Uint8Array(MSG_BITS);
    one[k] = 1;
    crcOf[k] = crc14(one);
  } else crcOf[k] = 1 << (LDPC_K - 1 - k);
}

/** the codeword of 77 message bits */
export function encode(message) {
  const word = new Uint8Array(LDPC_N);
  const crc = crc14(message);
  for (let i = 0; i < MSG_BITS; i++) word[i] = message[i];
  for (let i = 0; i < CRC_BITS; i++) word[MSG_BITS + i] = crc >> (CRC_BITS - 1 - i) & 1;
  for (let m = 0; m < LDPC_M; m++) {
    let sum = 0;
    for (let k = 0; k < LDPC_K; k++) sum ^= word[k] & parityOf[m*LDPC_K + k];
    word[LDPC_K + m] = sum;
  }
  return word;
}
