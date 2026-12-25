// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// callsigns.js -- the callsigns heard so far. FT8 sends some callsigns only as a hash
// of 10, 12 or 22 bits, which is resolved with this table.
import {CALL_LEN, WORD_LEN, MIN_CALL_LEN, HASH10, HASH12, HASH22, HASH_MULTIPLIER, HASH_CHARS,
  HASH_FILE_HEADER, HASH_PRODUCT_BITS, MAX_CALLS, UNKNOWN_CALL} from './constants.js';

const BASE = BigInt(HASH_CHARS.length);

/** hash of a callsign, the given number of bits */
export function hashCall(call, bits) {
  let n = 0n;
  for (const c of call.padEnd(CALL_LEN).slice(0, CALL_LEN)) n = BASE*n + BigInt(HASH_CHARS.indexOf(c));
  return Number(BigInt.asUintN(HASH_PRODUCT_BITS, HASH_MULTIPLIER*n) >> BigInt(HASH_PRODUCT_BITS - bits));
}

const named = call => call ? `<${call}>` : UNKNOWN_CALL;

export class Callsigns {
  #short = {[HASH10]: new Map(), [HASH12]: new Map()};
  #long = [];                              // {hash, call}, the newest first

  /** number of callsigns in the table */
  get size() { return this.#long.length; }

  /** remember a callsign, which may stand in < > */
  add(call) {
    if (call.startsWith(UNKNOWN_CALL)) return;
    if (call.startsWith('<')) call = call.slice(1);
    call = call.split('>')[0].trimEnd();
    if (call.length < MIN_CALL_LEN || call[0] === ' ') return;
    for (const bits of [HASH10, HASH12]) this.#short[bits].set(hashCall(call, bits), call);
    const hash = hashCall(call, HASH22);
    const known = this.#long.filter(entry => entry.hash === hash);
    if (known.length) for (const entry of known) entry.call = call;
    else {
      this.#long.unshift({hash, call});
      if (this.#long.length > MAX_CALLS) this.#long.pop();
    }
  }

  /** the callsign with this hash as <CALL>, or <...> */
  find(hash, bits) {
    return named(bits === HASH22 ? this.#long.find(entry => entry.hash === hash)?.call : this.#short[bits].get(hash));
  }

  /** the table as text, one entry per line: bits of the hash, hash, callsign */
  toString() {
    const lines = [HASH_FILE_HEADER];
    for (const {hash, call} of this.#long) lines.push(`${HASH22} ${hash} ${call}`);
    for (const bits of [HASH10, HASH12]) {
      for (const [hash, call] of [...this.#short[bits]].sort((a, b) => a[0] - b[0])) lines.push(`${bits} ${hash} ${call}`);
    }
    return lines.join('\n') + '\n';
  }

  /** replaces the 22-bit entries and adds to the others; returns how many it read */
  load(text) {
    let count = 0;
    this.#long = [];
    for (const line of text.split('\n')) {
      const entry = /^\s*(\d+)\s+(\d+)\s+(\S+)/.exec(line);
      if (!entry) continue;                // also skips the header
      const bits = Number(entry[1]), hash = Number(entry[2]), call = entry[3].slice(0, WORD_LEN);
      if (bits === HASH22 && this.#long.length < MAX_CALLS) this.#long.push({hash, call});
      else if (bits in this.#short && hash < 2**bits) this.#short[bits].set(hash, call);
      else continue;
      count++;
    }
    return count;
  }
}
