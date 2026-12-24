// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// encoder.js -- from the text of a message to its audio.
import {BASEBAND_FT8, BAUD, MSG_LEN, PULSE_SYMBOLS, RAMP_FRACTION, RATE_LOW, SYMBOLS, TWO_PI} from './constants.js';
import {Callsigns} from './callsigns.js';
import {tonesOf} from './candidate.js';
import {pack, unpack} from './message.js';
import {gfskPulse} from './subtract.js';

/** The message cannot be sent exactly as it is. sent: what a receiver would show, or null. */
export class MessageError extends Error {
  constructor(message, sent) {
    super(`cannot encode message\ninput message (${message.length} chars): ${message}\n`
      + `what FT8 can encode (${sent?.length ?? 0} chars): ${sent ?? ''}`);
    this.name = 'MessageError';
    this.sent = sent;
  }
}

/** The 79 tones, 0 to 7, of a message. Throws a MessageError if FT8 cannot send it. */
export function messageTones(message) {
  const calls = new Callsigns(), text = message.trim().replace(/ +/g, ' ').toUpperCase(), bits = pack(text, calls), sent = unpack(bits, calls);
  if (!text || text.length > MSG_LEN || sent !== text) throw new MessageError(message, sent);
  return tonesOf(bits);
}

/** The audio of a message, 12.64 s, as numbers from -1 to 1. freq: of the lowest tone in Hz;
 * rate: samples per second. Throws a MessageError if FT8 cannot send the message. */
export function encode(message, {freq = BASEBAND_FT8, rate = RATE_LOW} = {}) {
  const tones = messageTones(message), n = Math.trunc(rate/BAUD);           // samples per symbol
  const pulse = Float64Array.from({length: PULSE_SYMBOLS*n}, (_, i) => TWO_PI/n*gfskPulse((i + 1)/n - PULSE_SYMBOLS/2));
  const out = new Float32Array(SYMBOLS*n), carrier = TWO_PI*freq/rate;
  let phase = 0;
  for (let s = 0, i = 0; s < SYMBOLS; s++) {
    const left = tones[Math.max(s - 1, 0)], tone = tones[s], right = tones[Math.min(s + 1, SYMBOLS - 1)];
    for (let u = 0; u < n; u++, i++) {
      out[i] = Math.sin(phase);
      phase = (phase + carrier + right*pulse[u] + tone*pulse[n + u] + left*pulse[2*n + u]) % TWO_PI;
    }
  }
  const ramp = Math.round(n/RAMP_FRACTION);
  for (let i = 0; i < ramp; i++) {
    const c = Math.cos(TWO_PI*i/(2*ramp));
    out[i] *= (1 - c)/2;
    out[out.length - ramp + i] *= (1 + c)/2;
  }
  return out;
}
