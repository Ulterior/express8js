// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// wav.js -- read and write 16-bit WAV files.
import {SAMPLE_MAX} from './constants.js';

const RIFF_LEN = 12, CHUNK_LEN = 8, FMT_LEN = 16, HEADER_LEN = 44, PCM = 1, BITS = 16, BYTES = 2;

/** The samples and the sample rate of a WAV file with one channel, from a Uint8Array, Buffer
 * or ArrayBuffer. Throws an Error if it is something else. */
export function readWav(data) {
  const bytes = data instanceof ArrayBuffer ? new DataView(data) : new DataView(data.buffer, data.byteOffset, data.byteLength);
  const length = bytes.byteLength, tag = at => String.fromCharCode(...[0, 1, 2, 3].map(i => bytes.getUint8(at + i)));
  if (length < RIFF_LEN || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('not a WAV file');
  let format = null, samples = new Int16Array(0);
  for (let at = RIFF_LEN; at + CHUNK_LEN <= length;) {
    const name = tag(at), size = bytes.getUint32(at + 4, true), start = at + CHUNK_LEN;
    if (name === 'fmt ' && start + FMT_LEN <= length) {
      format = {channels: bytes.getUint16(start + 2, true), rate: bytes.getUint32(start + 4, true), bits: bytes.getUint16(start + 14, true)};
    } else if (name === 'data') {
      const count = Math.floor(Math.min(size, length - start)/BYTES);
      samples = Int16Array.from({length: count}, (_, i) => bytes.getInt16(start + BYTES*i, true));
      break;
    }
    at = start + size + size % 2;
  }
  if (!format) throw new Error('no fmt chunk');
  if (format.channels !== 1 || format.bits !== BITS) throw new Error('need mono 16-bit PCM');
  return {rate: format.rate, samples};
}

/** A WAV file as a Uint8Array. channels: arrays of numbers from -1 to 1 */
export function writeWav(channels, rate) {
  const count = Math.max(...channels.map(c => c.length)), size = count*channels.length*BYTES;
  const file = new Uint8Array(HEADER_LEN + size), out = new DataView(file.buffer);
  const tag = (text, at) => [...text].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  tag('RIFF', 0);
  out.setUint32(4, HEADER_LEN - CHUNK_LEN + size, true);
  tag('WAVEfmt ', 8);
  out.setUint32(16, FMT_LEN, true);
  out.setUint16(20, PCM, true);
  out.setUint16(22, channels.length, true);
  out.setUint32(24, rate, true);
  out.setUint32(28, rate*channels.length*BYTES, true);
  out.setUint16(32, channels.length*BYTES, true);
  out.setUint16(34, BITS, true);
  tag('data', 36);
  out.setUint32(40, size, true);
  let at = HEADER_LEN;
  for (let i = 0; i < count; i++) {
    for (const channel of channels) {
      out.setInt16(at, Math.trunc(Math.min(Math.max(channel[i] ?? 0, -1), 1)*SAMPLE_MAX), true);
      at += BYTES;
    }
  }
  return file;
}
