// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// The files that "npm run build" makes: each one must work alone, and give the same results as src.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, test} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';
import vm from 'node:vm';
import * as browser from '../src/browser.js';
import * as library from '../src/index.js';

const at = path => fileURLToPath(new URL(path, import.meta.url));
const dist = at('../dist'), files = existsSync(dist) ? readdirSync(dist) : [], skip = files.length ? false : 'needs "npm install" and "npm run build"';
const recording = at('recordings/240822_182015.wav'), wav = readFileSync(recording);
const folder = mkdtempSync(join(tmpdir(), 'express8js-build-'));
after(() => rmSync(folder, {recursive: true}));

const plain = value => JSON.parse(JSON.stringify(value));
const expected = plain(library.decode(library.readWav(wav).samples));
/** node: the library can start helpers here */
async function check(built, original, node) {
  assert.deepEqual(Object.keys(built).filter(name => name !== 'default').sort(), Object.keys(original).sort());
  assert.deepEqual(plain(built.decode(built.readWav(wav).samples)), expected);
  const decoder = new built.ParallelDecoder({workers: 2});
  assert.deepEqual(plain(await decoder.decode(built.readWav(wav).samples)), expected);
  assert.equal(decoder.workers, node ? 2 : 0);         // the helpers import the copy of the file
  decoder.close();
}
/** a copy in an empty folder, to see that the file needs no other */
function alone(name) {
  const copy = join(folder, name);
  copyFileSync(join(dist, name), copy);
  return copy;
}
/** the file for <script> tags, with nothing of Node.js */
function runScript(path) {
  const context = vm.createContext({});
  vm.runInContext(readFileSync(path, 'utf8'), context);
  return context.express8js;
}

test('the file of the pages', () => check(runScript(at('../browser/express8js.js')), browser));

test('the file of the pages is up to date', {skip}, () => {
  assert.ok(readFileSync(at('../browser/express8js.js')).equals(readFileSync(join(dist, 'express8js.js'))), 'run "npm run build"');
});

test('files for <script> tags', {skip}, async () => {
  for (const name of ['express8js.js', 'express8js.min.js']) await check(runScript(join(dist, name)), browser);
});

test('modules', {skip}, async () => {
  for (const name of ['express8js.mjs', 'express8js.min.mjs']) await check(await import(pathToFileURL(alone(name))), library, true);
  for (const name of ['express8js.browser.mjs', 'express8js.browser.min.mjs']) await check(await import(pathToFileURL(alone(name))), browser);
  for (const name of ['express8js.cjs', 'express8js.min.cjs']) await check(createRequire(import.meta.url)(alone(name)), library, true);
});

test('programs', {skip}, () => {
  const run = (path, args) => spawnSync(process.execPath, [path, ...args], {encoding: 'utf8'});
  const output = run(at('../bin/decode.js'), [recording, '2']).stdout;
  for (const end of ['.mjs', '.min.mjs']) {
    const program = alone(`express8js-decode${end}`);
    assert.equal(run(program, [recording, '2']).stdout, output);
    for (const args of [['--threads', '1'], ['--threads', '3'], ['2', '--extra-deep']]) {
      assert.equal(run(program, [recording, ...args]).stdout, run(at('../bin/decode.js'), [recording, ...args]).stdout);
    }
    const made = join(folder, `made${end}.wav`);
    assert.equal(run(alone(`express8js-encode${end}`), ['ft8', '-r', '12000', made, 'CQ LY1H KO24']).status, 0);
    assert.match(run(at('../bin/decode.js'), [made]).stdout, /CQ LY1H KO24/);
  }
});
