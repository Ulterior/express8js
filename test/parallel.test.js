// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// ParallelDecoder: the same messages as Decoder, whatever happens to its helpers.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {Worker} from 'node:worker_threads';
import {Callsigns, Decoder, ParallelDecoder, readWav} from '../src/index.js';

const at = path => fileURLToPath(new URL(path, import.meta.url));
const read = name => readWav(readFileSync(at(`recordings/${name}.wav`))).samples;
const recordings = ['240822_172730', '240822_172745', '240822_182015'].map(read), deep = {depth: 3, extraDeep: true};

test('the same messages in the same order, also for recordings given at once', async () => {
  for (const options of [{depth: 1}, {depth: 2}, deep, {apriori: true, myCall: 'LY1H', hisCall: 'IK8HEQ', qsoState: 1}]) {
    const one = new Decoder(), many = new ParallelDecoder({workers: 3});
    const expected = recordings.map(samples => one.decode(samples, options));
    assert.deepEqual(await Promise.all(recordings.map(samples => many.decode(samples, options))), expected);
    assert.equal(many.workers, 3);
    assert.equal(many.calls.toString(), one.calls.toString());
    assert.deepEqual(many.sync, one.sync);
    many.close();
    assert.equal(many.workers, 0);
  }
});

test('without helpers, and with a table of callsigns', async () => {
  const calls = new Callsigns(), decoder = new ParallelDecoder({workers: 0, calls});
  assert.deepEqual(await decoder.decode(recordings[2]), new Decoder().decode(recordings[2]));
  assert.equal(decoder.calls, calls);
  assert.ok(calls.size > 0);
});

test('helpers that cannot start or fail cost no message', async () => {
  const expected = new Decoder().decode(recordings[2], deep);
  let started = 0;
  const failing = {
    'cannot start': () => { throw new Error('not allowed'); },
    'the third cannot start': () => { if (++started > 2) throw new Error('too many'); return new Worker('setInterval(() => {}, 1000)', {eval: true}); },
    'wrong code': () => new Worker('throw new Error("broken")', {eval: true}),
    'fails at work': () => new Worker('let n = 0; require("node:worker_threads").parentPort.on("message", () => { if (++n > 1) throw new Error("broken"); })', {eval: true})
  };
  for (const [name, createWorker] of Object.entries(failing)) {
    const decoder = new ParallelDecoder({workers: 4, createWorker});
    assert.deepEqual(await decoder.decode(recordings[2], deep), expected, name);
    assert.equal(decoder.workers, 0, name);
  }
});

test('close() during a recording, and afterwards again', async () => {
  const decoder = new ParallelDecoder({workers: 2}), expected = new Decoder().decode(recordings[2], deep), result = decoder.decode(recordings[2], deep);
  setTimeout(() => decoder.close(), 300);
  assert.deepEqual(await result, expected);
  assert.deepEqual((await decoder.decode(recordings[2], deep)).length, expected.length);
  assert.equal(decoder.workers, 2);
  decoder.close();
});

test('an error in the options is told, and the next recording works', async () => {
  const decoder = new ParallelDecoder({workers: 1});
  await assert.rejects(decoder.decode(recordings[2], {depth: 4}), RangeError);
  assert.ok((await decoder.decode(recordings[2])).length > 0);
  assert.throws(() => new ParallelDecoder({workers: -1}), RangeError);
  decoder.close();
});

test('idle helpers do not keep a program running', () => {
  const code = `import {ParallelDecoder} from ${JSON.stringify(new URL('../src/index.js', import.meta.url))};
    const d = new ParallelDecoder({workers: 2}); await d.decode(new Int16Array(180000)); console.log('ready');`;
  const {stdout, status} = spawnSync(process.execPath, ['--input-type=module', '-e', code], {encoding: 'utf8', timeout: 20000});
  assert.equal(stdout.trim(), 'ready');
  assert.equal(status, 0);
});
