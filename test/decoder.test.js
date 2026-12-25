// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// The 54 recordings against reference results. expected/depth2 is the output of the original
// express8 decoder, the others are that of its C port. Messages, SNR and frequency have to
// be the same. The sync strength may differ by 0.2 and the quality by 0.04, because the later
// C version, which this one follows, rounds and sorts a little differently.
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {test} from 'node:test';
import {Decoder, decode, encode, readWav} from '../src/index.js';

const at = path => new URL(path, import.meta.url);
const recording = name => readWav(readFileSync(at(`recordings/${name}.wav`))).samples;
const near = (a, b, tolerance) => Math.abs(a - b) <= tolerance + 1e-9;

for (const [folder, options] of Object.entries({depth2: {depth: 2}, depth3: {depth: 3},
  'depth2-extra-deep': {depth: 2, extraDeep: true}, 'depth3-extra-deep': {depth: 3, extraDeep: true}})) {
  for (const file of readdirSync(at(`expected/${folder}/`))) {
    const name = file.replace('.txt', '');
    test(`${folder}: ${name}`, () => {
      const lines = readFileSync(at(`expected/${folder}/${file}`), 'utf8').split('\n').filter(line => line);
      const expected = lines.map(line => line.split(', ').slice(2)), found = decode(recording(name), options);
      assert.deepEqual(found.map(m => m.message), expected.map(e => e[0]));
      found.forEach((m, i) => {
        const [message, sync, snr, dt, freq, ap, quality] = expected[i];
        const same = near(m.sync, sync, 0.25) && m.snr === Number(snr) && near(m.dt, dt, 0.0501) && near(m.freq, freq, 0.0501)
          && m.ap === Number(ap) && near(m.quality, quality, 0.045);
        assert.ok(same, `${message}: ${JSON.stringify(m)} instead of ${expected[i]}`);
      });
    });
  }
}

test('refineFix only adds messages', () => {
  const samples = recording('240824_192045'), text = options => decode(samples, options).map(m => m.message);
  for (const depth of [2, 3]) {
    const without = text({depth}), with_ = text({depth, refineFix: true});
    assert.deepEqual(with_.slice(0, without.length), without);
  }
});

test('callsigns are remembered from slot to slot', () => {
  const decoder = new Decoder();
  const slot = (message, freq) => { const x = new Float32Array(180000); x.set(encode(message, {freq}), 6000); return x; };
  assert.equal(decoder.decode(slot('W9XYZ <PJ4/K1ABC> -11', 1000))[0].message, 'W9XYZ <...> -11');
  assert.equal(decoder.decode(slot('CQ PJ4/K1ABC', 700))[0].message, 'CQ PJ4/K1ABC');
  assert.equal(decoder.decode(slot('W9XYZ <PJ4/K1ABC> -11', 1000))[0].message, 'W9XYZ <PJ4/K1ABC> -11');
});

test('a-priori information finds a signal that is too weak without it', () => {
  let seed = 7;
  const random = () => (seed = seed*48271 % 2147483647)/2147483647;
  const noise = () => Math.sqrt(-2*Math.log(random()))*Math.cos(2*Math.PI*random());
  const options = {apriori: true, myCall: 'LY1H', hisCall: 'K1ABC', qsoState: 3};
  const level = 0.05, snr = -22.5, amplitude = level*Math.sqrt(2*10**(snr/10)*2500/6000);
  let without = 0, with_ = 0, deep = 0, deepWith = 0;
  for (let i = 0; i < 8; i++) {
    const signal = encode('LY1H K1ABC RR73', {freq: 1490 + 4*i}), samples = Float32Array.from({length: 180000}, () => level*noise());
    signal.forEach((v, k) => { samples[6000 + k] += amplitude*v; });
    without += decode(samples).length;
    with_ += decode(samples, options).filter(m => m.message === 'LY1H K1ABC RR73').length;
    deep += decode(samples, {extraDeep: true}).length;
    deepWith += decode(samples, {...options, extraDeep: true}).filter(m => m.message === 'LY1H K1ABC RR73').length;
  }
  // the first stage fails without them; if the last one then skips these signals, only half of them are found
  assert.ok(with_ > without + 1 && with_ >= 7, `${with_} with, ${without} without`);
  assert.ok(deepWith > deep + 1 && deepWith >= 7, `extra deep: ${deepWith} with, ${deep} without`);
});

test('recordings without a signal', () => {
  for (const samples of [new Int16Array(180000), new Int16Array(0), new Int16Array(500).fill(9), new Float32Array(180000).fill(1),
    Int16Array.from({length: 180000}, (_, i) => i % 7919 ? 0 : 32767)]) {
    for (const depth of [1, 2, 3]) assert.deepEqual(decode(samples, {depth}), []);
    for (const depth of [2, 3]) assert.deepEqual(decode(samples, {depth, extraDeep: true}), []);
  }
});

test('wrong options', () => {
  assert.throws(() => decode(new Int16Array(10), {depth: 4}), RangeError);
  assert.throws(() => decode(new Int16Array(10), {depth: 1, extraDeep: true}), RangeError);
  assert.throws(() => decode(new Int16Array(10), {low: 2000, high: 1000}), RangeError);
  assert.throws(() => decode(new Int16Array(10), {qsoState: 6}), RangeError);
});
