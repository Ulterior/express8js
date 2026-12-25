#!/usr/bin/env node
// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// decode.js -- command-line decoder: a WAV file of 15 s in, one line per message out.
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import * as C from '../src/constants.js';
import {Decoder, readWav, spectrogramPng, drawSpectrogram, SPECTROGRAM_DEFAULTS} from '../src/index.js';

const USAGE = 'usage: express8js-decode <wav> [depth] [hashtable_file] [--png[=FILE]] [--extra-deep]';

/** The number with a fixed number of decimals. An exact half goes to the even digit, as in
 * the C version; toFixed() rounds it up. */
function fixed(x, decimals) {
  const text = x.toFixed(decimals), exact = Math.abs(x).toFixed(20).split('.')[1].slice(decimals);
  if (!/^50*$/.test(exact) || Number(text.at(-1)) % 2 === 0) return text;
  return (x - Math.sign(x)*10**-decimals/2).toFixed(decimals);
}

/** settings of the spectrogram from the environment */
function pictureSettings(env) {
  const names = {low: C.ENV_SPEC_FMIN, high: C.ENV_SPEC_FMAX, darkest: C.ENV_SPEC_MIN, brightest: C.ENV_SPEC_MAX, rowPixels: C.ENV_SPEC_ROWPX,
    evenOut: C.ENV_SPEC_FLATTIME, boxes: C.ENV_SPEC_BOX, labels: C.ENV_SPEC_LABELS, ruler: C.ENV_SPEC_RULER, syncCurve: C.ENV_SPEC_SYNC,
    syncMax: C.ENV_SPEC_SYNCMAX, syncHeight: C.ENV_SPEC_SYNCH}, settings = {}, marks = env[C.ENV_SPEC_MARKS];
  for (const [setting, name] of Object.entries(names)) {
    const value = env[name];
    if (value === undefined) continue;
    const number = Number.parseFloat(value) || 0;
    settings[setting] = typeof SPECTROGRAM_DEFAULTS[setting] === 'boolean' ? Math.trunc(number) !== 0 : number;
  }
  if (marks !== undefined && Math.trunc(Number.parseFloat(marks) || 0) === 0) settings.boxes = settings.labels = false;
  return settings;
}

function writePicture(file, samples, messages, sync, env) {
  const settings = pictureSettings(env), png = spectrogramPng(samples, messages, sync, settings);
  if (!png) return;
  if (env[C.ENV_SPEC_DEBUG]) {
    const {levels} = drawSpectrogram(samples, messages, sync, settings);
    writeFileSync(env[C.ENV_SPEC_DEBUG], levels.map(({freq, noise, mean, max}, x) =>
      `${x} ${freq.toFixed(2)} ${[noise, mean, max].map(v => v.toPrecision(4)).join(' ')}\n`).join(''));
  }
  writeFileSync(file, png);
  console.error(`spectrogram: wrote ${file} (${messages.length} decode${messages.length === 1 ? '' : 's'} marked)`);
}

function main(args, env) {
  const begin = performance.now(), words = [];
  let picture = null, extraDeep = false, refineFix = false;
  for (const arg of args) {
    if (arg === C.OPT_EXTRA_DEEP) extraDeep = true;
    else if (arg === C.OPT_REFINE_FIX) refineFix = true;     // for command lines made for earlier versions
    else if (arg === C.OPT_PNG) picture = '';
    else if (arg.startsWith(C.OPT_PNG_FILE)) picture = arg.slice(C.OPT_PNG_FILE.length);
    else if (arg.startsWith(C.OPT_SHORT) && arg !== C.STD_STREAM) {
      console.error(`unknown option ${arg}\n${USAGE}`);
      return C.EXIT_USAGE;
    } else words.push(arg);
  }
  picture = env[C.ENV_SPECTROGRAM] ?? picture;
  const [file, depth = String(extraDeep ? C.DEPTH_NORMAL : C.DEPTH_FAST), callFile] = words;
  if (!file) {
    console.error(USAGE);
    return C.EXIT_USAGE;
  }
  if (!C.DEPTH_FORM.test(depth)) {
    console.error(`depth must be 1, 2 or 3, not ${depth}\n${USAGE}`);
    return C.EXIT_USAGE;
  }
  if (extraDeep && Number(depth) < C.DEPTH_NORMAL) {
    console.error(`${C.OPT_EXTRA_DEEP} needs depth 2 or 3\n${USAGE}`);
    return C.EXIT_USAGE;
  }

  let samples;
  try {
    const wav = readWav(readFileSync(file));
    if (wav.rate !== C.SAMPLE_RATE) throw new Error(`expected ${C.SAMPLE_RATE} Hz, got ${wav.rate}`);
    samples = wav.samples.subarray(0, C.SLOT_SAMPLES);
  } catch (error) {
    console.error(error.code ? `cannot open ${file}` : error.message);
    return C.EXIT_BAD_INPUT;
  }

  const decoder = new Decoder();
  if (callFile && existsSync(callFile)) decoder.calls.load(readFileSync(callFile, C.TEXT_CODING));
  const messages = decoder.decode(samples, {depth: Number(depth), extraDeep, refineFix}).slice(0, C.MAX_RESULTS);
  const lines = messages.map((m, i) =>
    [file, i, m.message, fixed(m.sync, 1), m.snr, fixed(m.dt, 1), fixed(m.freq, 1), m.ap, fixed(m.quality, 2)].join(C.CSV_SEPARATOR));
  console.log([C.CSV_HEADER, ...lines].join('\n'));

  if (callFile) {
    try {
      writeFileSync(callFile, decoder.calls.toString(), C.TEXT_CODING);
    } catch {
      console.error(`cannot write ${callFile}, callsigns not saved`);
    }
  }
  if (picture !== null) {
    const name = picture || file.replace(C.EXT_WAV_FORM, '$1') + C.EXT_PNG;
    try {
      writePicture(name, samples, messages, decoder.sync, env);
    } catch (error) {
      console.error(`spectrogram: cannot write ${error.path ?? name}`);
    }
  }
  console.error(`elapsed ${((performance.now() - begin)/C.MS_PER_S).toFixed(3)} s`);
  return C.EXIT_OK;
}

process.exitCode = main(process.argv.slice(2), process.env);
