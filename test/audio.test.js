// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// WAV files and the change of the sample rate.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {decode, encode, readWav, resample, Resampler, writeWav} from '../src/index.js';

const tone = (freq, rate, length) => Float32Array.from({length}, (_, i) => 0.5*Math.sin(2*Math.PI*freq*i/rate));

test('WAV files', () => {
  const file = writeWav([[0, 0.5, -0.5, 1, -1, 3, -3]], 12000), expected = [0, 16383, -16383, 32767, -32767, 32767, -32767];
  for (const data of [file, file.buffer, Buffer.from(file)]) {
    const {rate, samples} = readWav(data);
    assert.equal(rate, 12000);
    assert.deepEqual([...samples], expected);
  }
  assert.throws(() => readWav(writeWav([[1], [1]], 12000)), /mono/);
  assert.throws(() => readWav(new Uint8Array(50)), /not a WAV/);
});

test('change of the sample rate', () => {
  for (const rate of [8000, 11025, 16000, 22050, 44100, 48000, 96000]) {
    const top = Math.min(rate, 12000)*5/12;          // the highest frequency that must not change
    for (const freq of [100, 1500, top]) {
      const out = resample(tone(freq, rate, rate), rate), expected = tone(freq, 12000, 12000);
      assert.equal(out.length, 12000);
      const error = Math.max(...Array.from(out.subarray(200, 11800), (v, i) => Math.abs(v - expected[200 + i])));
      assert.ok(error < 0.001, `${freq} Hz from ${rate}: ${error}`);
    }
    if (rate > 14000) {
      const folded = resample(tone(7100, rate, rate), rate).subarray(200, 11800);
      assert.ok(Math.max(...folded.map(Math.abs)) < 0.001, `7100 Hz from ${rate}`);
    }
  }
  assert.throws(() => new Resampler(0), RangeError);
});

test('audio in pieces gives the same as in one', () => {
  const input = tone(1234, 44100, 44100), whole = new Resampler(44100).process(input), resampler = new Resampler(44100), parts = [];
  for (let at = 0, size = 1; at < input.length; at += size, size = size*7 % 1000 + 1) parts.push(...resampler.process(input.subarray(at, at + size)));
  assert.deepEqual(parts, [...whole]);
});

test('a message at 48000 samples per second', () => {
  const slot = new Float32Array(48000*15);
  slot.set(encode('CQ LY1H KO24', {rate: 48000, freq: 2000}), 24000);
  const [{message, freq, dt}] = decode(resample(slot, 48000));
  assert.deepEqual([message, freq], ['CQ LY1H KO24', 2000]);
  assert.ok(Math.abs(dt) <= 0.01, `dt ${dt}`);
});
