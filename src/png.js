// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// png.js -- write a picture with a palette as a PNG file. Only for Node.js; in a browser, draw
// the picture on a canvas.
import {deflateSync} from 'node:zlib';
import {drawSpectrogram} from './spectrogram.js';

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10], CRC_POLYNOMIAL = 0xedb88320;
const BIT_DEPTH = 8, COLOR_PALETTE = 3, NO_FILTER = 0;

const crcTable = Uint32Array.from({length: 256}, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? CRC_POLYNOMIAL ^ n >>> 1 : n >>> 1;
  return n;
});
function crc32(bytes) {
  let crc = -1;
  for (const b of bytes) crc = crcTable[(crc ^ b) & 255] ^ crc >>> 8;
  return ~crc >>> 0;
}
function chunk(name, data) {
  const out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length, 0);
  out.write(name, 4, 'latin1');
  out.set(data, 8);
  out.writeUInt32BE(crc32(out.subarray(4, data.length + 8)), data.length + 8);
  return out;
}

/** pixels: numbers of colours, row by row; palette: red, green and blue of each colour */
export function encodePng({width, height, pixels, palette}) {
  const header = Buffer.alloc(13), rows = Buffer.alloc(height*(width + 1));
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = BIT_DEPTH;
  header[9] = COLOR_PALETTE;
  for (let y = 0; y < height; y++) {
    rows[y*(width + 1)] = NO_FILTER;
    rows.set(pixels.subarray(y*width, (y + 1)*width), y*(width + 1) + 1);
  }
  return Buffer.concat([Buffer.from(SIGNATURE), chunk('IHDR', header), chunk('PLTE', palette), chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0))]);
}

/** The picture of drawSpectrogram as a PNG file, or null if there is nothing to draw. */
export function spectrogramPng(...args) {
  const picture = drawSpectrogram(...args);
  return picture && encodePng(picture);
}
