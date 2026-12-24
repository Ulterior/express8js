// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// wav.js -- read and write 16-bit WAV files.
import {SAMPLE_MAX} from './constants.js';

const RIFF_LEN = 12, CHUNK_LEN = 8, FMT_LEN = 16, HEADER_LEN = 44, PCM = 1, BITS = 16, BYTES = 2;

/** The samples and the sample rate of a WAV file with one channel, from a Buffer or
 * Uint8Array. Throws an Error if it is something else. */
export function readWav(data) {
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const tag = at => bytes.toString('latin1', at, at + 4);
  if (bytes.length < RIFF_LEN || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('not a WAV file');
  let format = null, samples = new Int16Array(0);
  for (let at = RIFF_LEN; at + CHUNK_LEN <= bytes.length;) {
    const name = tag(at), size = bytes.readUInt32LE(at + 4), start = at + CHUNK_LEN;
    if (name === 'fmt ' && start + FMT_LEN <= bytes.length) {
      format = {channels: bytes.readUInt16LE(start + 2), rate: bytes.readUInt32LE(start + 4), bits: bytes.readUInt16LE(start + 14)};
    } else if (name === 'data') {
      const count = Math.floor(Math.min(size, bytes.length - start)/BYTES);
      samples = Int16Array.from({length: count}, (_, i) => bytes.readInt16LE(start + BYTES*i));
      break;
    }
    at = start + size + size % 2;
  }
  if (!format) throw new Error('no fmt chunk');
  if (format.channels !== 1 || format.bits !== BITS) throw new Error('need mono 16-bit PCM');
  return {rate: format.rate, samples};
}

/** A WAV file as a Buffer. channels: arrays of numbers from -1 to 1 */
export function writeWav(channels, rate) {
  const count = Math.max(...channels.map(c => c.length)), size = count*channels.length*BYTES, out = Buffer.alloc(HEADER_LEN + size);
  out.write('RIFF', 0, 'latin1');
  out.writeUInt32LE(HEADER_LEN - CHUNK_LEN + size, 4);
  out.write('WAVEfmt ', 8, 'latin1');
  out.writeUInt32LE(FMT_LEN, 16);
  out.writeUInt16LE(PCM, 20);
  out.writeUInt16LE(channels.length, 22);
  out.writeUInt32LE(rate, 24);
  out.writeUInt32LE(rate*channels.length*BYTES, 28);
  out.writeUInt16LE(channels.length*BYTES, 32);
  out.writeUInt16LE(BITS, 34);
  out.write('data', 36, 'latin1');
  out.writeUInt32LE(size, 40);
  let at = HEADER_LEN;
  for (let i = 0; i < count; i++) {
    for (const channel of channels) at = out.writeInt16LE(Math.trunc((channel[i] ?? 0)*SAMPLE_MAX), at);
  }
  return out;
}
