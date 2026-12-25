// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// wav.js -- read and write 16-bit WAV files.
import * as C from './constants.js';

/** The samples and the sample rate of a WAV file with one channel, from a Uint8Array, Buffer
 * or ArrayBuffer. Throws an Error if it is something else. */
export function readWav(data) {
  const bytes = data instanceof ArrayBuffer ? new DataView(data) : new DataView(data.buffer, data.byteOffset, data.byteLength);
  const length = bytes.byteLength, tag = at => Array.from({length: C.WAV_TAG_LEN}, (_, i) => String.fromCharCode(bytes.getUint8(at + i))).join('');
  if (length < C.WAV_RIFF_LEN || tag(0) !== C.WAV_RIFF || tag(C.WAV_CHUNK_LEN) !== C.WAV_WAVE) throw new Error('not a WAV file');
  let format = null, samples = new Int16Array(0);
  for (let at = C.WAV_RIFF_LEN; at + C.WAV_CHUNK_LEN <= length;) {
    const name = tag(at), size = bytes.getUint32(at + C.WAV_TAG_LEN, true), start = at + C.WAV_CHUNK_LEN;
    if (name === C.WAV_FMT && start + C.WAV_FMT_LEN <= length) {
      format = {channels: bytes.getUint16(start + C.WAV_FMT_CHANNELS, true), rate: bytes.getUint32(start + C.WAV_FMT_RATE, true),
        bits: bytes.getUint16(start + C.WAV_FMT_BITS, true)};
    } else if (name === C.WAV_DATA) {
      const count = Math.floor(Math.min(size, length - start)/C.SAMPLE_BYTES);
      samples = Int16Array.from({length: count}, (_, i) => bytes.getInt16(start + C.SAMPLE_BYTES*i, true));
      break;
    }
    at = start + size + size % 2;
  }
  if (!format) throw new Error('no fmt chunk');
  if (format.channels !== C.WAV_MONO || format.bits !== C.SAMPLE_BITS) throw new Error('need mono 16-bit PCM');
  return {rate: format.rate, samples};
}

/** A WAV file as a Uint8Array. channels: arrays of numbers from -1 to 1 */
export function writeWav(channels, rate) {
  const count = Math.max(...channels.map(c => c.length)), frame = channels.length*C.SAMPLE_BYTES, size = count*frame;
  const file = new Uint8Array(C.WAV_HEADER_LEN + size), out = new DataView(file.buffer);
  const tag = (text, at) => [...text].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  const chunk = (name, at, length) => {
    tag(name, at);
    out.setUint32(at + C.WAV_TAG_LEN, length, true);
    return at + C.WAV_CHUNK_LEN;
  };
  tag(C.WAV_WAVE, chunk(C.WAV_RIFF, 0, C.WAV_HEADER_LEN - C.WAV_CHUNK_LEN + size));
  const format = chunk(C.WAV_FMT, C.WAV_RIFF_LEN, C.WAV_FMT_LEN);
  out.setUint16(format, C.WAV_PCM, true);
  out.setUint16(format + C.WAV_FMT_CHANNELS, channels.length, true);
  out.setUint32(format + C.WAV_FMT_RATE, rate, true);
  out.setUint32(format + C.WAV_FMT_BYTE_RATE, rate*frame, true);
  out.setUint16(format + C.WAV_FMT_FRAME, frame, true);
  out.setUint16(format + C.WAV_FMT_BITS, C.SAMPLE_BITS, true);
  let at = chunk(C.WAV_DATA, format + C.WAV_FMT_LEN, size);
  for (let i = 0; i < count; i++) {
    for (const channel of channels) {
      out.setInt16(at, Math.trunc(Math.min(Math.max(channel[i] ?? 0, -1), 1)*C.SAMPLE_MAX), true);
      at += C.SAMPLE_BYTES;
    }
  }
  return file;
}
