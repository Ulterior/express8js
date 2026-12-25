// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// png.js -- write a picture with a palette as a PNG file. Only for Node.js; in a browser, draw
// the picture on a canvas.
import {deflateSync} from 'node:zlib';
import * as C from './constants.js';
import {drawSpectrogram} from './spectrogram.js';

const crcTable = Uint32Array.from({length: C.BYTE_VALUES}, (_, n) => {
  for (let k = 0; k < C.BYTE_BITS; k++) n = n & 1 ? C.CRC32_POLY ^ n >>> 1 : n >>> 1;
  return n;
});
function crc32(bytes) {
  let crc = -1;
  for (const b of bytes) crc = crcTable[(crc ^ b) & C.BYTE_MASK] ^ crc >>> C.BYTE_BITS;
  return ~crc >>> 0;
}
function chunk(name, data) {
  const out = Buffer.alloc(C.PNG_CHUNK_LEN + data.length + C.PNG_CRC_LEN), end = C.PNG_CHUNK_LEN + data.length;
  out.writeUInt32BE(data.length, 0);
  out.write(name, C.PNG_TAG_AT, 'latin1');
  out.set(data, C.PNG_CHUNK_LEN);
  out.writeUInt32BE(crc32(out.subarray(C.PNG_TAG_AT, end)), end);
  return out;
}

/** pixels: numbers of colours, row by row; palette: red, green and blue of each colour */
export function encodePng({width, height, pixels, palette}) {
  const header = Buffer.alloc(C.PNG_IHDR_LEN), rows = Buffer.alloc(height*(width + 1));
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, C.PNG_IHDR_HEIGHT);
  header[C.PNG_IHDR_DEPTH] = C.PNG_BIT_DEPTH;
  header[C.PNG_IHDR_COLOR] = C.PNG_COLOR_PALETTE;
  for (let y = 0; y < height; y++) {
    rows[y*(width + 1)] = C.PNG_NO_FILTER;
    rows.set(pixels.subarray(y*width, (y + 1)*width), y*(width + 1) + 1);
  }
  return Buffer.concat([Buffer.from(C.PNG_SIGNATURE), chunk(C.PNG_IHDR, header), chunk(C.PNG_PLTE, palette),
    chunk(C.PNG_IDAT, deflateSync(rows)), chunk(C.PNG_IEND, Buffer.alloc(0))]);
}

/** The picture of drawSpectrogram as a PNG file, or null if there is nothing to draw. */
export function spectrogramPng(...args) {
  const picture = drawSpectrogram(...args);
  return picture && encodePng(picture);
}
