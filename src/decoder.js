// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// decoder.js -- decode one recording of 15 s.
//
// Depth 2 has three stages, like WSJT-X while the audio is coming in: decode; subtract those
// signals from fresh audio; decode what is left. Each decoding stage makes up to 3 passes of
//     search  ->  decode every candidate  ->  subtract the signals found.
// For everything beyond depth 2 one more stage follows: all signals found so far are taken out
// of fresh audio, with the corrected time refinement, and depth 3 or the channel tracker
// (extraDeep) looks at what is left. With the tracker it then runs once more, with a longer filter for
// the subtraction, which leaves more of the stations that are almost on top of another one. At depth 3
// the next stage looks at what is still left without the tracker, for the few messages that only depth 3
// finds. Before the last stage of extraDeep the amplitudes of all stations that overlap are found together, and the
// tracker looks once more. These stages only add messages, so nothing that the ones before have decoded can be lost.
//
// Every signal that is subtracted changes a little what is found after it, and now and then a message gets lost by that. So the
// finds of the methods that were added last (extra, see candidate.js) wait for the last stage of extraDeep.
//
// With a memory (memory.js) it looks at last for messages that are expected from the slots before.
import * as C from './constants.js';
import {aprioriMessages, snrOfPower} from './candidate.js';
import {Band} from './band.js';
import {decodeCandidates} from './helper.js';
import {Search} from './search.js';
import {subtractSignal, subtractTogether} from './subtract.js';
import {unpack} from './message.js';
import {Callsigns} from './callsigns.js';

// A signal can start before the recording or run past its end, so there are zeros around it.
const FIRST = 27000, LAST = FIRST + C.SLOT_SAMPLES, AUDIO = LAST + 10000;

/** the noise at a frequency, from a baseline that begins at bin lowBin */
const powerAt = (level, freq, lowBin) => C.DB_PER_BEL**((level[Math.round(freq/C.SPEC_DF) - lowBin] - C.BASE_REF_DB)/C.DB_PER_BEL);

/** has the end of a signal arrived by the middle stage? */
const isEarly = signal => signal.time - C.NOMINAL_START < C.EARLY_MAX_DT;

const sameTones = (a, b) => a.tones.every((tone, i) => tone === b.tones[i]);

/** samples as numbers of the size of 16-bit samples, at most 15 s */
function toAudio(samples) {
  const audio = new Float32Array(AUDIO), scale = samples instanceof Int16Array ? 1 : C.SAMPLE_MAX;
  const count = Math.min(samples.length, C.SLOT_SAMPLES);
  for (let i = 0; i < count; i++) audio[FIRST + i] = samples[i]*scale;
  return audio;
}

function checked(options) {
  const {depth = C.DEPTH_NORMAL, low = C.BAND_LOW, high = C.BAND_HIGH, qsoFreq = C.QSO_FREQ, extraDeep = false, refineFix = false,
    apriori = false, myCall = '', hisCall = '', qsoState = 0, memory = null, slot = null} = options;
  if (![C.DEPTH_FAST, C.DEPTH_NORMAL, C.DEPTH_DEEP].includes(depth)) throw new RangeError(`depth must be 1, 2 or 3, not ${depth}`);
  if (extraDeep && depth < C.DEPTH_NORMAL) throw new RangeError('extraDeep needs depth 2 or 3');
  if (!(low <= high)) throw new RangeError(`the band from ${low} to ${high} Hz is empty`);
  if (memory && !Number.isInteger(slot)) throw new RangeError('memory needs the number of the slot');
  if (!C.AP_TYPES[qsoState]) throw new RangeError(`qsoState must be 0 to ${C.AP_TYPES.length - 1}, not ${qsoState}`);
  let lowHz = low, highHz = high;          // keep clear of the edges of the filter
  const width = high - low;
  if (lowHz < C.BAND_LOW_LIMIT) { lowHz = C.BAND_LOW_LIMIT; if (width < C.BAND_MIN_WIDTH) highHz = lowHz + width; }
  if (highHz > C.BAND_HIGH_LIMIT) { highHz = C.BAND_HIGH_LIMIT; if (width < C.BAND_MIN_WIDTH) lowHz = highHz - width; }
  return {depth, low: lowHz, high: highHz, qsoFreq, extraDeep, refineFix, apriori, myCall: myCall.toUpperCase(), hisCall: hisCall.toUpperCase(), qsoState, memory, slot};
}

export class Decoder {
  #search = new Search();
  #band = new Band();
  #samples; #options; #apriori;
  #audio;                                  // of the stage
  #signals; #messages;                     // what was found so far
  #extras;                                 // finds that wait for the last stage

  /** calls: a table of callsigns to use instead of a new one */
  constructor(calls = new Callsigns()) {
    /** The callsigns heard so far. They stay from one recording to the next. */
    this.calls = calls;
    /** How well each frequency of the last recording matched the sync tones in the first
     * search: {match, low, threshold}, low is the bin of match[0]. */
    this.sync = null;
  }

  /** Decodes a recording of 15 s: 12000 samples per second, as an Int16Array or as numbers
   * from -1 to 1. Returns the messages in the order they were decoded. */
  decode(samples, options) {
    const steps = this.steps(samples, options);
    let step = steps.next();
    while (!step.done) step = steps.next(decodeCandidates(step.value.spectrum, step.value.list, step.value.context));
    return step.value;
  }

  /** The same in steps, for ParallelDecoder. For each pass it yields {spectrum, list, context}, to be called again with what
   * decodeCandidates returns for them; at the end it returns the messages. */
  *steps(samples, options = {}) {
    this.#samples = samples;
    this.#options = checked(options);
    const {depth, extraDeep, refineFix, apriori, myCall, hisCall} = this.#options;
    for (const call of [myCall, hisCall]) if (call) this.calls.add(call);
    this.#apriori = apriori ? aprioriMessages(this.#options) : null;
    this.#messages = [];
    this.#signals = [];
    this.#extras = [];
    this.sync = null;
    this.#audio = toAudio(samples);
    this.#band.reset();
    this.#band.reuse = C.REUSE_CHANGE;
    if (depth === C.DEPTH_FAST) yield* this.#passes(C.PASSES_FAST, C.SYNCMIN_NORMAL, this.#apriori, 0);
    else {
      yield* this.#passes(C.PASSES_FULL, C.SYNCMIN_EARLY, null, 0);
      yield* this.#fullStage();
      if (extraDeep || depth === C.DEPTH_DEEP || refineFix) yield* this.#oneMoreStage({tracker: extraDeep});
      if (extraDeep) yield* this.#oneMoreStage({tracker: true, long: true});
      if (extraDeep && depth === C.DEPTH_DEEP) yield* this.#oneMoreStage();
      if (extraDeep) yield* this.#lastStage();
    }
    const messages = this.#withoutDoubles();
    if (this.#options.memory) messages.push(...yield* this.#expected());
    this.#samples = this.#audio = this.#signals = this.#extras = null;
    return messages;
  }

  /** the middle and the full stage of depth 2, after the first one */
  *#fullStage() {
    const signals = [...this.#signals], second = toAudio(this.#samples);
    for (const s of signals) if (isEarly(s)) subtractSignal(second, FIRST, LAST, s);
    // continue from there, with the end as received
    this.#audio = toAudio(this.#samples);
    this.#audio.set(second.subarray(0, FIRST + C.MIDDLE_SAMPLES));
    for (const s of signals) if (!isEarly(s)) subtractSignal(this.#audio, FIRST, LAST, s, {refine: true});
    yield* this.#passes(C.PASSES_FULL, C.SYNCMIN_NORMAL, this.#apriori, signals.length);
  }

  /** what goes beyond depth 2, on what is left of the recording. long: with the longer filter */
  *#oneMoreStage({tracker = false, long = false} = {}) {
    const {depth} = this.#options;
    this.#audio = toAudio(this.#samples);
    this.#band.reuse = C.REUSE_CHANGE_DEEP;
    for (const s of this.#signals) s.start = subtractSignal(this.#audio, FIRST, LAST, s, {refine: true, fix: true, start: s.start ?? null, long});
    yield* this.#passes(C.PASSES_FULL, tracker ? C.SYNCMIN_TRACK : depth === C.DEPTH_DEEP ? C.SYNCMIN_DEEP : C.SYNCMIN_NORMAL, this.#apriori, 0, {beyond: true, tracker, long});
  }

  /** the tracker once more, after a cleaner subtraction of the stations that overlap */
  *#lastStage() {
    const signals = this.#signals;
    for (const signal of this.#extras) {   // now they take part, too
      if (signals.length < C.MAX_DECODES && !signals.some(s => sameTones(s, signal) || s.message === signal.message)) this.#keep(signal, true);
    }
    if (signals.some(s => s.start === undefined)) {
      const audio = toAudio(this.#samples);
      for (const s of signals) s.start = subtractSignal(audio, FIRST, LAST, s, {refine: true, fix: true, start: s.start ?? null});
    }
    this.#audio = toAudio(this.#samples);
    this.#band.reuse = C.REUSE_CHANGE_LAST;
    subtractTogether(this.#audio, FIRST, LAST, signals.filter(s => s.start !== null));
    yield* this.#passes(C.PASSES_FULL, C.SYNCMIN_TRACK, this.#apriori, 0, {beyond: true, tracker: true, last: true});
  }

  /** Decodes and subtracts the signals in the audio. before: how many of the signals were
   * already known at the start. beyond: this is a stage that goes beyond depth 2, tracker: with the tracker; long: see there;
   * last: this is the last stage of extraDeep. */
  *#passes(count, threshold, apriori, before, {beyond = false, tracker: extraDeep = false, long = false, last = false} = {}) {
    const {low, high, qsoFreq} = this.#options;
    const depth = beyond ? this.#options.depth : Math.min(this.#options.depth, C.DEPTH_NORMAL), band = this.#band, audio = this.#audio, signals = this.#signals;
    const lowBin = Math.max(Math.round(low/C.SPEC_DF), 1), highBin = Math.round(high/C.SPEC_DF);
    if (Math.round(C.SYNC_PERCENTILE*(highBin - lowBin + 1)) < 1) return;
    // the signals this stage has found; those of the stages before the last one do not count
    const mine = new Set(signals.slice(0, before));
    let foundBefore = 0;
    for (let pass = 1; pass <= count; pass++) {
      if (pass > 1 && mine.size === foundBefore) break;    // nothing new was subtracted
      if (pass > 1) foundBefore = mine.size;
      const passDepth = pass === 1 && extraDeep && depth === C.DEPTH_DEEP ? C.DEPTH_NORMAL : depth, method = `${passDepth} ${extraDeep}`, triedBefore = extraDeep && passDepth === C.DEPTH_DEEP;
      if (band.passes >= C.MAX_PASSES) band.reset();
      band.update(audio, FIRST, low, high);
      const {curve, parts} = this.#search.baseline(audio, FIRST, lowBin, highBin);
      const power = (level, freq) => powerAt(level, freq, lowBin);
      const noiseAt = freq => { const printed = power(curve, freq); return {printed, least: beyond && this.#options.extraDeep ? Math.min(printed, power(parts, freq)) : printed}; };
      const {candidates, match} = this.#search.candidates(audio, FIRST, lowBin, highBin, threshold, qsoFreq);
      this.sync ??= {match, low: lowBin, threshold};

      // All candidates of a pass see the same audio. Their results are used afterwards.
      const tried = candidates.filter(candidate => !band.wouldFail(candidate, method, apriori !== null));
      const list = tried.map(({freq, time}) => ({freq, time, noise: noiseAt(freq),
        again: triedBefore && band.wouldFail({freq, time}, `${C.DEPTH_NORMAL} true`, apriori !== null)}));
      const results = yield {spectrum: band.spectrum, list, context: {depth: passDepth, extraDeep, calls: this.calls, apriori, qsoFreq}}, found = [];
      results.forEach((result, i) => {
        if (result.failed === undefined) found.push({...result, sync: tried[i].sync});
        const failed = result.failed ?? result.tried;
        if (failed) band.recordFailure(tried[i], method, failed);
      });
      for (const signal of found) {
        if (this.#add(signal, mine, beyond, extraDeep, last)) subtractSignal(audio, FIRST, LAST, signal, {long});
      }
    }
  }

  /** Keeps a decoded signal if its message is new. Returns false if it is not to be subtracted now. */
  #add(signal, mine, beyond, extraDeep, last) {
    const signals = this.#signals;
    signal.message = unpack(signal.bits, this.calls, {myCall: this.#options.myCall, hisCall: this.#options.hisCall});
    // in the last stage a <...> may read differently, so compare the message bits (tones) too
    const known = signals.find(s => {
      const same = beyond && sameTones(s, signal);
      if (same) s.message = signal.message;            // the newer text may know the callsign
      return same || s.message === signal.message;
    });
    if (signal.extra && !last) {
      if (!known && !this.#extras.some(s => sameTones(s, signal))) this.#extras.push(signal);
      return false;
    }
    if (known) mine.add(known);
    else if (signals.length < C.MAX_DECODES) {
      this.#keep(signal, extraDeep);
      mine.add(signal);
    }
    return true;
  }

  /** a new signal, and what is printed about it */
  #keep(signal, extraDeep) {
    this.#signals.push(signal);
    this.#messages.push({
      message: signal.message, snr: Math.round(signal.snr), dt: Math.fround(signal.time - C.NOMINAL_START), freq: signal.freq,
      sync: signal.sync, quality: 1 - (signal.errors + signal.distance)/C.QUAL_SCALE, ap: signal.ap,
      extraDeep, expected: false});
  }

  /** the messages that are expected from the slots before and are in what is left of the recording */
  *#expected() {
    const {memory, slot, low, high, myCall, hisCall} = this.#options, signals = this.#signals, places = memory.placesFor(slot, signals), messages = [];
    let results = [], curve = null;
    const lowBin = Math.max(Math.round(low/C.SPEC_DF), 1), highBin = Math.round(high/C.SPEC_DF);
    if (places.length) {
      if (this.#band.passes >= C.MAX_PASSES) this.#band.reset();
      this.#band.update(this.#audio, FIRST, low, high);
      ({curve} = this.#search.baseline(this.#audio, FIRST, lowBin, highBin));
      results = yield {spectrum: this.#band.spectrum, list: places.map(({task}) => task), context: {expected: true, calls: this.calls}};
    }
    for (const {text, freq, time, clear, match, power} of memory.keep(slot, signals, places, results)) {
      messages.push({message: unpack(text.bits, this.calls, {myCall, hisCall}), snr: Math.max(Math.round(snrOfPower(power, powerAt(curve, freq, lowBin))), C.SNR_MIN),
        dt: Math.fround(time - C.NOMINAL_START), freq, sync: clear, quality: match, ap: 0, extraDeep: false, expected: true});
    }
    return messages;
  }

  /** The messages. If a callsign was heard after the first message that has only its hash, the two texts of one signal differ;
   * they become one here, with the newer text. */
  #withoutDoubles() {
    const signals = this.#signals, messages = this.#messages, first = signals.map(signal => signals.findIndex(s => sameTones(s, signal)));
    signals.forEach((signal, i) => { messages[first[i]].message = signal.message; });
    return messages.filter((_, i) => first[i] === i);
  }
}

/** Decodes one recording, see Decoder. */
export const decode = (samples, options) => new Decoder().decode(samples, options);
