#!/usr/bin/env node
// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// decode.js -- command-line decoder: a WAV file of 15 s in, one line per message out.
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {DEPTH_FAST, EXIT_BAD_INPUT, EXIT_OK, EXIT_USAGE, MAX_RESULTS, SAMPLE_RATE, SLOT_SAMPLES} from '../src/constants.js';
import {Decoder, readWav, spectrogramPng, drawSpectrogram, SPECTROGRAM_DEFAULTS} from '../src/index.js';

const USAGE = 'usage: express8js-decode <wav> [depth] [hashtable_file] [--png[=FILE]] [--refine-fix]';

/** The number with a fixed number of decimals. An exact half goes to the even digit, as in
 * the C version; toFixed() rounds it up. */
function fixed(x, decimals) {
  const text = x.toFixed(decimals), exact = Math.abs(x).toFixed(20).split('.')[1].slice(decimals);
  if (!/^50*$/.test(exact) || Number(text.at(-1)) % 2 === 0) return text;
  return (x - Math.sign(x)*10**-decimals/2).toFixed(decimals);
}

/** settings of the spectrogram from the environment */
function pictureSettings(env) {
  const names = {low: 'FMIN', high: 'FMAX', darkest: 'MIN', brightest: 'MAX', rowPixels: 'ROWPX', evenOut: 'FLATTIME', boxes: 'BOX',
    labels: 'LABELS', ruler: 'RULER', syncCurve: 'SYNC', syncMax: 'SYNCMAX', syncHeight: 'SYNCH'}, settings = {};
  for (const [setting, name] of Object.entries(names)) {
    const value = env[`FT8_SPEC_${name}`];
    if (value === undefined) continue;
    const number = Number.parseFloat(value) || 0;
    settings[setting] = typeof SPECTROGRAM_DEFAULTS[setting] === 'boolean' ? Math.trunc(number) !== 0 : number;
  }
  if (env.FT8_SPEC_MARKS !== undefined && Math.trunc(Number.parseFloat(env.FT8_SPEC_MARKS) || 0) === 0) settings.boxes = settings.labels = false;
  return settings;
}

function writePicture(file, samples, messages, sync, env) {
  const settings = pictureSettings(env), png = spectrogramPng(samples, messages, sync, settings);
  if (!png) return;
  if (env.FT8_SPEC_DEBUG) {
    const {levels} = drawSpectrogram(samples, messages, sync, settings);
    writeFileSync(env.FT8_SPEC_DEBUG, levels.map(({freq, noise, mean, max}, x) =>
      `${x} ${freq.toFixed(2)} ${[noise, mean, max].map(v => v.toPrecision(4)).join(' ')}\n`).join(''));
  }
  writeFileSync(file, png);
  console.error(`spectrogram: wrote ${file} (${messages.length} decode${messages.length === 1 ? '' : 's'} marked)`);
}

function main(args, env) {
  const begin = performance.now(), words = [];
  let picture = null, refineFix = false;
  for (const arg of args) {
    if (arg === '--refine-fix') refineFix = true;
    else if (arg === '--png') picture = '';
    else if (arg.startsWith('--png=')) picture = arg.slice('--png='.length);
    else if (/^-./.test(arg)) {
      console.error(`unknown option ${arg}\n${USAGE}`);
      return EXIT_USAGE;
    } else words.push(arg);
  }
  picture = env.FT8_SPECTROGRAM ?? picture;
  const [file, depth = String(DEPTH_FAST), callFile] = words;
  if (!file) {
    console.error(USAGE);
    return EXIT_USAGE;
  }
  if (!/^[123]$/.test(depth)) {
    console.error(`depth must be 1, 2 or 3, not ${depth}\n${USAGE}`);
    return EXIT_USAGE;
  }

  let samples;
  try {
    const wav = readWav(readFileSync(file));
    if (wav.rate !== SAMPLE_RATE) throw new Error(`expected ${SAMPLE_RATE} Hz, got ${wav.rate}`);
    samples = wav.samples.subarray(0, SLOT_SAMPLES);
  } catch (error) {
    console.error(error.code ? `cannot open ${file}` : error.message);
    return EXIT_BAD_INPUT;
  }

  const decoder = new Decoder();
  if (callFile && existsSync(callFile)) decoder.calls.load(readFileSync(callFile, 'latin1'));
  const messages = decoder.decode(samples, {depth: Number(depth), refineFix}).slice(0, MAX_RESULTS);
  const lines = messages.map((m, i) =>
    [file, i, m.message, fixed(m.sync, 1), m.snr, fixed(m.dt, 1), fixed(m.freq, 1), m.ap, fixed(m.quality, 2)].join(', '));
  console.log(['filename, index, message, sync, SNR, dr, freq, nap, qual', ...lines].join('\n'));

  if (callFile) {
    try {
      writeFileSync(callFile, decoder.calls.toString(), 'latin1');
    } catch {
      console.error(`cannot write ${callFile}, callsigns not saved`);
    }
  }
  if (picture !== null) {
    const name = picture || file.replace(/(.)\.wav$/i, '$1') + '.png';
    try {
      writePicture(name, samples, messages, decoder.sync, env);
    } catch (error) {
      console.error(`spectrogram: cannot write ${error.path ?? name}`);
    }
  }
  console.error(`elapsed ${((performance.now() - begin)/1000).toFixed(3)} s`);
  return EXIT_OK;
}

process.exitCode = main(process.argv.slice(2), process.env);
