// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// The two programs: output, files and exit codes.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {inflateSync} from 'node:zlib';

const at = path => fileURLToPath(new URL(path, import.meta.url)), folder = mkdtempSync(join(tmpdir(), 'express8js-'));
const file = name => join(folder, name);
const run = (program, args, options = {}) => {
  const {status, stdout, stderr} = spawnSync(process.execPath, [at(`../bin/${program}.js`), ...args], {encoding: 'utf8', ...options});
  return {status, stdout, stderr};
};
after(() => rmSync(folder, {recursive: true}));

test('encode, then decode with a picture and a callsign file', () => {
  assert.equal(run('encode', ['ft8', '-r', '12000', '-b', '1000', file('one.wav'), 'CQ', 'LY1H', 'KO24']).status, 0);
  const {status, stdout} = run('decode', [file('one.wav'), '2', file('calls.txt'), '--png']);
  assert.equal(status, 0);
  const [header, line, end] = stdout.split('\n');
  assert.equal(header, 'filename, index, message, sync, SNR, dr, freq, nap, qual');
  assert.match(line, /one\.wav, 0, CQ LY1H KO24, [\d.]+, \d+, -0\.5, 1000\.0, 0, 1\.00$/);
  assert.equal(end, '');
  assert.match(readFileSync(file('calls.txt'), 'utf8'), /^22 \d+ LY1H$/m);
  const png = readFileSync(file('one.png')), width = png.readUInt32BE(16), height = png.readUInt32BE(20), start = png.indexOf('IDAT');
  assert.equal(width, 1280);
  assert.equal(inflateSync(png.subarray(start + 4, start + 4 + png.readUInt32BE(start - 4))).length, (width + 1)*height);
});

test('many messages', () => {
  const input = 'CQ G0ABC IO91\r\n\nK1ABC W9XYZ -05\n';
  assert.equal(run('encode', ['multift8', '-c', '-r', '12000', '-b', '1000', '--spacing', '100', file('many.wav'), '-'], {input}).status, 0);
  const lines = run('decode', [file('many.wav'), '2']).stdout.trim().split('\n').slice(1).map(line => line.split(', '));
  assert.deepEqual(lines.map(l => [l[2], l[6]]).sort(), [['CQ G0ABC IO91', '1000.0'], ['K1ABC W9XYZ -05', '1100.0']]);
  const channels = spawnSync(process.execPath, [at('../bin/encode.js'), 'multift8', '-', '-'], {input}).stdout;
  assert.deepEqual([channels.toString('latin1', 0, 4), channels.readUInt16LE(22), channels.readUInt32LE(24)], ['RIFF', 2, 48000]);
});

test('exit codes', () => {
  writeFileSync(file('text.wav'), 'no WAV file, but some text');
  writeFileSync(file('empty.txt'), '\n\n');
  writeFileSync(file('long.txt'), 'CQ G0ABC IO91\n' + 'X'.repeat(38));
  const cases = [
    ['decode', [], 2], ['decode', ['--nonsense', 'x.wav'], 2], ['decode', [file('text.wav'), '4'], 2], ['decode', [file('text.wav')], 1],
    ['decode', [file('text.wav'), '1', '--extra-deep'], 2],
    ['decode', [file('missing.wav')], 1], ['encode', [], 2], ['encode', ['nonsense'], 2], ['encode', ['--help'], 0],
    ['encode', ['ft8', '--help'], 0], ['encode', ['ft8', file('x.wav')], 1], ['encode', ['ft8', '-r', '8000', file('x.wav'), 'CQ G0ABC IO91'], 1],
    ['encode', ['ft8', '-b', 'high', file('x.wav'), 'CQ G0ABC IO91'], 1], ['encode', ['ft8', file('text.wav'), 'CQ G0ABC IO91'], 1],
    ['encode', ['ft8', file('x.wav'), 'THIS TEXT IS TOO LONG'], 51], ['encode', ['multift8', file('x.wav'), file('long.txt')], 51],
    ['encode', ['ft8', join(folder, 'missing', 'x.wav'), 'CQ G0ABC IO91'], 60], ['encode', ['multift8', file('x.wav'), file('missing.txt')], 70],
    ['encode', ['multift8', file('x.wav'), file('empty.txt')], 255]];
  for (const [program, args, code] of cases) assert.equal(run(program, args).status, code, `${program} ${args.join(' ')}`);
  assert.ok(!existsSync(file('x.wav')));
});
