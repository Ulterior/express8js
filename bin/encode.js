#!/usr/bin/env node
// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// encode.js -- command-line encoder: one message, or many from a file, as a WAV file. An
// existing file is never overwritten.
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {BASEBAND_FT8, BASEBAND_MIN, BASEBAND_MULTIFT8, EXIT_BAD_INPUT, EXIT_INPUT, EXIT_MESSAGE_COUNT, EXIT_NOT_POSSIBLE, EXIT_OK,
  EXIT_OUTPUT, EXIT_USAGE, MSG_LEN, MULTIFT8_MAX_MESSAGES, RATE_HIGH, RATE_LOW, SPACING_DEFAULT} from '../src/constants.js';
import {encode, MessageError, writeWav} from '../src/index.js';

const USAGE = `usage: express8js-encode ft8       [options] <out.wav> <message>
       express8js-encode multift8  [options] <out.wav> <messages.txt>

  ft8        one message, given on the command line
  multift8   many messages, one per line in a file (- for stdin),
             spread across the band

  --help on either sub-command for the full option list
  (an existing output file is never overwritten -- remove it first)

examples:
  express8js-encode ft8 -r 12000 -b 1500 out.wav "CQ G0ABC IO91"
  express8js-encode multift8 -r 12000 -c out.wav msgs.txt`;

// every option: how it is given, what it means, and its default for each sub-command that has it
const OPTIONS = {
  help: {type: 'boolean', text: 'show help and exit immediately', ft8: false, multift8: false},
  verbose: {short: 'v', type: 'boolean', text: 'enable verbose output', ft8: false, multift8: false},
  'sample-rate': {short: 'r', type: 'string', arg: 'N', text: 'the sample rate of the output file', ft8: RATE_HIGH, multift8: RATE_HIGH},
  baseband: {short: 'b', type: 'string', arg: 'F', text: 'the baseband freq of the signal in hertz', ft8: BASEBAND_FT8, multift8: BASEBAND_MULTIFT8},
  speedup: {type: 'string', arg: 'N', text: 'speedup signal by factor', ft8: 1},
  'single-channel': {short: 'c', type: 'boolean', text: 'create a single channel output file', multift8: false},
  spacing: {type: 'string', arg: 'N', text: 'spacing between transmitted signals in Hz', multift8: SPACING_DEFAULT}
};
const LAST_WORD = {ft8: ['message', 'the message to transmit'], multift8: ['source-file-name', 'the path to the source file, - for stdin']};

/** ends the program with a message and an exit code */
class Stop extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const optionsOf = command => Object.entries(OPTIONS).filter(([, option]) => command in option);
function help(command) {
  const [name, text] = LAST_WORD[command];
  return `usage: express8js-encode ${command} [OPTION]... <output-file-name> <${name}>\n\nwith parameters
 <output-file-name> the path to the output file, - for stdout\n <${name}> ${text}\nwhere OPTION is zero or more of\n`
    + optionsOf(command).map(([option, {short, arg, text: meaning, [command]: value}]) =>
      ` ${short ? `-${short}, ` : ''}--${option}${arg ? ` ${arg}` : ''} ${meaning} [default: ${value}]`).join('\n');
}

function parse(command, args) {
  const options = Object.fromEntries(optionsOf(command).map(([name, {type, short}]) => [name, short ? {type, short} : {type}]));
  let parsed;
  try {
    parsed = parseArgs({args, options, allowPositionals: true});
  } catch (error) {
    throw new Stop(EXIT_BAD_INPUT, error.message);
  }
  const values = Object.fromEntries(optionsOf(command).map(([name, option]) => [name, parsed.values[name] ?? option[command]]));
  if (values.help) return {values};
  for (const [name, {arg}] of optionsOf(command)) {
    if (!arg) continue;
    const pattern = arg === 'N' ? /^\d+$/ : /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
    if (!pattern.test(values[name])) throw new Stop(EXIT_BAD_INPUT, `--${name} needs a ${arg === 'N' ? 'whole ' : ''}number, not ${values[name]}`);
    values[name] = Number(values[name]);
  }
  const rate = values['sample-rate'], [output, ...words] = parsed.positionals;
  if (rate !== RATE_LOW && rate !== RATE_HIGH) throw new Stop(EXIT_BAD_INPUT, `sample rate must be ${RATE_LOW} or ${RATE_HIGH}, not ${rate}`);
  if (values.baseband < BASEBAND_MIN) throw new Stop(EXIT_BAD_INPUT, `baseband freq must be at least ${BASEBAND_MIN} Hz, not ${values.baseband} Hz`);
  if (values.speedup === 0) throw new Stop(EXIT_BAD_INPUT, '--speedup must be at least 1');
  if (!output || !words.length || (command === 'multift8' && words.length > 1)) {
    throw new Stop(EXIT_BAD_INPUT, `${words.length > 1 ? 'too many' : 'not enough'} arguments\n${help(command)}`);
  }
  if (output !== '-' && existsSync(output)) throw new Stop(EXIT_BAD_INPUT, `file ${output} already exists, not overwriting`);
  return {values, output, words};
}

function readMessages(file) {
  let text;
  try {
    text = readFileSync(file === '-' ? 0 : file, 'latin1');
  } catch (error) {
    throw new Stop(EXIT_INPUT, `cannot read ${file}: ${error.message}`);
  }
  const lines = text.split(/\r?\n/), long = lines.findIndex(line => line.length > MSG_LEN);
  if (long >= 0) throw new Stop(EXIT_NOT_POSSIBLE, `line ${long + 1} is too long, a message has at most ${MSG_LEN} characters: ${lines[long]}`);
  const messages = lines.filter(line => line);
  if (!messages.length) throw new Stop(EXIT_MESSAGE_COUNT, `${file} has no messages`);
  if (messages.length > MULTIFT8_MAX_MESSAGES) throw new Stop(EXIT_MESSAGE_COUNT, `${file} has more than ${MULTIFT8_MAX_MESSAGES} messages`);
  return messages;
}

/** adds up signals of the same length, so that the sum stays within -1 ... 1 */
const mix = signals => signals[0].map((_, i) => signals.reduce((sum, signal) => sum + signal[i], 0)/signals.length);

function writeOutput(file, data) {
  try {
    if (file === '-') writeFileSync(1, data);
    else writeFileSync(file, data, {flag: 'wx'});
  } catch (error) {
    throw new Stop(EXIT_OUTPUT, `cannot write ${file}: ${error.message}`);
  }
}

function main([command, ...args]) {
  if (command === '-h' || command === '--help') {
    console.log(USAGE);
    return;
  }
  if (!(command in LAST_WORD)) throw new Stop(EXIT_USAGE, `${command ? `unknown sub-command '${command}'\n\n` : ''}${USAGE}`);
  const {values, output, words} = parse(command, args);
  if (values.help) {
    console.log(help(command));
    return;
  }
  const log = values.verbose ? console.error : () => {}, rate = values['sample-rate'];
  const messages = command === 'ft8' ? [words.join(' ')] : readMessages(words[0]);
  let signals = messages.map((message, i) => {
    const freq = values.baseband + i*(values.spacing ?? 0);
    log(`encoding message #${i + 1} at ${freq.toFixed(1)} Hz: ${message}`);
    return encode(message, {freq, rate});
  });
  if (values['single-channel']) signals = [mix(signals)];
  writeOutput(output, writeWav(signals, rate*(values.speedup ?? 1)));
  if (output !== '-') log(`file ${output} written successfully`);
}

try {
  main(process.argv.slice(2));
  process.exitCode = EXIT_OK;
} catch (error) {
  if (!(error instanceof Stop) && !(error instanceof MessageError)) throw error;
  console.error(error.message);
  process.exitCode = error instanceof Stop ? error.code : EXIT_NOT_POSSIBLE;
}
