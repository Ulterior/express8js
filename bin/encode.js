#!/usr/bin/env node
// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// encode.js -- command-line encoder: one message, or many from a file, as a WAV file. An
// existing file is never overwritten.
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
import * as C from '../src/constants.js';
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
  [C.OPT_HELP]: {type: 'boolean', text: 'show help and exit immediately', ft8: false, multift8: false},
  [C.OPT_VERBOSE]: {short: 'v', type: 'boolean', text: 'enable verbose output', ft8: false, multift8: false},
  [C.OPT_SAMPLE_RATE]: {short: 'r', type: 'string', arg: C.VALUE_NUMBER, text: 'the sample rate of the output file', ft8: C.RATE_HIGH,
    multift8: C.RATE_HIGH},
  [C.OPT_BASEBAND]: {short: 'b', type: 'string', arg: C.VALUE_REAL, text: 'the baseband freq of the signal in hertz', ft8: C.BASEBAND_FT8,
    multift8: C.BASEBAND_MULTIFT8},
  [C.OPT_SPEEDUP]: {type: 'string', arg: C.VALUE_NUMBER, text: 'speedup signal by factor', ft8: C.SPEEDUP_DEFAULT},
  [C.OPT_SINGLE_CHANNEL]: {short: 'c', type: 'boolean', text: 'create a single channel output file', multift8: false},
  [C.OPT_SPACING]: {type: 'string', arg: C.VALUE_NUMBER, text: 'spacing between transmitted signals in Hz', multift8: C.SPACING_DEFAULT}
};
const LAST_WORD = {
  [C.CMD_FT8]: [C.ARG_MESSAGE, 'the message to transmit'],
  [C.CMD_MULTIFT8]: [C.ARG_SOURCE, 'the path to the source file, - for stdin']
};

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
  return `usage: express8js-encode ${command} [OPTION]... <${C.ARG_OUTPUT}> <${name}>\n\nwith parameters
 <${C.ARG_OUTPUT}> the path to the output file, - for stdout\n <${name}> ${text}\nwhere OPTION is zero or more of\n`
    + optionsOf(command).map(([option, {short, arg, text: meaning, [command]: value}]) =>
      ` ${short ? `${C.OPT_SHORT}${short}, ` : ''}${C.OPT_LONG}${option}${arg ? ` ${arg}` : ''} ${meaning} [default: ${value}]`).join('\n');
}

function parse(command, args) {
  const options = Object.fromEntries(optionsOf(command).map(([name, {type, short}]) => [name, short ? {type, short} : {type}]));
  let parsed;
  try {
    parsed = parseArgs({args, options, allowPositionals: true});
  } catch (error) {
    throw new Stop(C.EXIT_BAD_INPUT, error.message);
  }
  const values = Object.fromEntries(optionsOf(command).map(([name, option]) => [name, parsed.values[name] ?? option[command]]));
  if (values[C.OPT_HELP]) return {values};
  for (const [name, {arg}] of optionsOf(command)) {
    if (!arg) continue;
    const pattern = arg === C.VALUE_NUMBER ? C.NUMBER_FORM : C.REAL_FORM;
    if (!pattern.test(values[name])) {
      throw new Stop(C.EXIT_BAD_INPUT, `${C.OPT_LONG}${name} needs a ${arg === C.VALUE_NUMBER ? 'whole ' : ''}number, not ${values[name]}`);
    }
    values[name] = Number(values[name]);
  }
  const rate = values[C.OPT_SAMPLE_RATE], [output, ...words] = parsed.positionals;
  if (rate !== C.RATE_LOW && rate !== C.RATE_HIGH) throw new Stop(C.EXIT_BAD_INPUT, `sample rate must be ${C.RATE_LOW} or ${C.RATE_HIGH}, not ${rate}`);
  const baseband = values[C.OPT_BASEBAND];
  if (baseband < C.BASEBAND_MIN) throw new Stop(C.EXIT_BAD_INPUT, `baseband freq must be at least ${C.BASEBAND_MIN} Hz, not ${baseband} Hz`);
  if (values[C.OPT_SPEEDUP] === 0) throw new Stop(C.EXIT_BAD_INPUT, `${C.OPT_LONG}${C.OPT_SPEEDUP} must be at least 1`);
  if (!output || !words.length || (command === C.CMD_MULTIFT8 && words.length > 1)) {
    throw new Stop(C.EXIT_BAD_INPUT, `${words.length > 1 ? 'too many' : 'not enough'} arguments\n${help(command)}`);
  }
  if (output !== C.STD_STREAM && existsSync(output)) throw new Stop(C.EXIT_BAD_INPUT, `file ${output} already exists, not overwriting`);
  return {values, output, words};
}

function readMessages(file) {
  let text;
  try {
    text = readFileSync(file === C.STD_STREAM ? C.STDIN : file, C.TEXT_CODING);
  } catch (error) {
    throw new Stop(C.EXIT_INPUT, `cannot read ${file}: ${error.message}`);
  }
  const lines = text.split(/\r?\n/), long = lines.findIndex(line => line.length > C.MSG_LEN);
  if (long >= 0) throw new Stop(C.EXIT_NOT_POSSIBLE, `line ${long + 1} is too long, a message has at most ${C.MSG_LEN} characters: ${lines[long]}`);
  const messages = lines.filter(line => line);
  if (!messages.length) throw new Stop(C.EXIT_MESSAGE_COUNT, `${file} has no messages`);
  if (messages.length > C.MULTIFT8_MAX_MESSAGES) throw new Stop(C.EXIT_MESSAGE_COUNT, `${file} has more than ${C.MULTIFT8_MAX_MESSAGES} messages`);
  return messages;
}

/** adds up signals of the same length, so that the sum stays within -1 ... 1 */
const mix = signals => signals[0].map((_, i) => signals.reduce((sum, signal) => sum + signal[i], 0)/signals.length);

function writeOutput(file, data) {
  try {
    if (file === C.STD_STREAM) writeFileSync(C.STDOUT, data);
    else writeFileSync(file, data, {flag: 'wx'});
  } catch (error) {
    throw new Stop(C.EXIT_OUTPUT, `cannot write ${file}: ${error.message}`);
  }
}

function main([command, ...args]) {
  if (command === C.OPT_HELP_SHORT || command === C.OPT_HELP_LONG) {
    console.log(USAGE);
    return;
  }
  if (!(command in LAST_WORD)) throw new Stop(C.EXIT_USAGE, `${command ? `unknown sub-command '${command}'\n\n` : ''}${USAGE}`);
  const {values, output, words} = parse(command, args);
  if (values[C.OPT_HELP]) {
    console.log(help(command));
    return;
  }
  const log = values[C.OPT_VERBOSE] ? console.error : () => {}, rate = values[C.OPT_SAMPLE_RATE];
  const messages = command === C.CMD_FT8 ? [words.join(' ')] : readMessages(words[0]);
  let signals = messages.map((message, i) => {
    const freq = values[C.OPT_BASEBAND] + i*(values[C.OPT_SPACING] ?? 0);
    log(`encoding message #${i + 1} at ${freq.toFixed(1)} Hz: ${message}`);
    return encode(message, {freq, rate});
  });
  if (values[C.OPT_SINGLE_CHANNEL]) signals = [mix(signals)];
  writeOutput(output, writeWav(signals, rate*(values[C.OPT_SPEEDUP] ?? C.SPEEDUP_DEFAULT)));
  if (output !== C.STD_STREAM) log(`file ${output} written successfully`);
}

try {
  main(process.argv.slice(2));
  process.exitCode = C.EXIT_OK;
} catch (error) {
  if (!(error instanceof Stop) && !(error instanceof MessageError)) throw error;
  console.error(error.message);
  process.exitCode = error instanceof Stop ? error.code : C.EXIT_NOT_POSSIBLE;
}
