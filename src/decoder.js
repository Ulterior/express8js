// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// decoder.js -- decode one recording of 15 s.
//
// Depth 2 has three stages, like WSJT-X while the audio is coming in: decode; subtract those
// signals from fresh audio; decode what is left. Each decoding stage makes up to 3 passes of
//     search  ->  decode every candidate  ->  subtract the signals found.
// For everything beyond depth 2 one more stage follows: all signals found so far are taken out
// of fresh audio, with the corrected time refinement, and depth 3 or the channel tracker
// (extraDeep) looks at what is left. With the tracker it then runs once more, with a longer filter for
// the subtraction, which leaves more of the stations that are almost on top of another one. These
// stages only add messages, so nothing that depth 2 decodes can be lost.
import * as C from './constants.js';
import {aprioriMessages, decodeCandidate} from './candidate.js';
import {Band} from './band.js';
import {Search} from './search.js';
import {subtractSignal} from './subtract.js';
import {unpack} from './message.js';
import {Callsigns} from './callsigns.js';

// A signal can start before the recording or run past its end, so there are zeros around it.
const FIRST = 27000, LAST = FIRST + C.SLOT_SAMPLES, AUDIO = LAST + 10000;

/** has the end of a signal arrived by the middle stage? */
const isEarly = signal => signal.time - C.NOMINAL_START < C.EARLY_MAX_DT;

/** samples as numbers of the size of 16-bit samples, at most 15 s */
function toAudio(samples) {
  const audio = new Float32Array(AUDIO), scale = samples instanceof Int16Array ? 1 : C.SAMPLE_MAX;
  const count = Math.min(samples.length, C.SLOT_SAMPLES);
  for (let i = 0; i < count; i++) audio[FIRST + i] = samples[i]*scale;
  return audio;
}

function checked(options) {
  const {depth = C.DEPTH_NORMAL, low = C.BAND_LOW, high = C.BAND_HIGH, qsoFreq = C.QSO_FREQ, extraDeep = false, refineFix = false,
    apriori = false, myCall = '', hisCall = '', qsoState = 0} = options;
  if (![C.DEPTH_FAST, C.DEPTH_NORMAL, C.DEPTH_DEEP].includes(depth)) throw new RangeError(`depth must be 1, 2 or 3, not ${depth}`);
  if (extraDeep && depth < C.DEPTH_NORMAL) throw new RangeError('extraDeep needs depth 2 or 3');
  if (!(low <= high)) throw new RangeError(`the band from ${low} to ${high} Hz is empty`);
  if (!C.AP_TYPES[qsoState]) throw new RangeError(`qsoState must be 0 to ${C.AP_TYPES.length - 1}, not ${qsoState}`);
  let lowHz = low, highHz = high;          // keep clear of the edges of the filter
  const width = high - low;
  if (lowHz < C.BAND_LOW_LIMIT) { lowHz = C.BAND_LOW_LIMIT; if (width < C.BAND_MIN_WIDTH) highHz = lowHz + width; }
  if (highHz > C.BAND_HIGH_LIMIT) { highHz = C.BAND_HIGH_LIMIT; if (width < C.BAND_MIN_WIDTH) lowHz = highHz - width; }
  return {depth, low: lowHz, high: highHz, qsoFreq, extraDeep, refineFix, apriori, myCall: myCall.toUpperCase(), hisCall: hisCall.toUpperCase(), qsoState};
}

export class Decoder {
  #search = new Search();
  #band = new Band();
  #samples; #options; #apriori;
  #audio;                                  // of the stage
  #signals; #messages;        // what was found so far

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
  decode(samples, options = {}) {
    this.#samples = samples;
    this.#options = checked(options);
    const {depth, extraDeep, refineFix, apriori, myCall, hisCall} = this.#options;
    for (const call of [myCall, hisCall]) if (call) this.calls.add(call);
    this.#apriori = apriori ? aprioriMessages(this.#options) : null;
    this.#messages = [];
    this.#signals = [];
    this.sync = null;
    this.#audio = toAudio(samples);
    this.#band.reset();
    if (depth === C.DEPTH_FAST) this.#passes(C.PASSES_FAST, C.SYNCMIN_NORMAL, this.#apriori, 0);
    else {
      this.#passes(C.PASSES_FULL, C.SYNCMIN_EARLY, null, 0);
      this.#fullStage();
      if (extraDeep || depth === C.DEPTH_DEEP || refineFix) this.#oneMoreStage();
      if (extraDeep) this.#oneMoreStage(true);
    }
    const messages = this.#messages;
    this.#samples = this.#audio = this.#signals = null;
    return messages;
  }

  /** the middle and the full stage of depth 2, after the first one */
  #fullStage() {
    const signals = [...this.#signals], second = toAudio(this.#samples);
    for (const s of signals) if (isEarly(s)) subtractSignal(second, FIRST, LAST, s);
    // continue from there, with the end as received
    this.#audio = toAudio(this.#samples);
    this.#audio.set(second.subarray(0, FIRST + C.MIDDLE_SAMPLES));
    for (const s of signals) if (!isEarly(s)) subtractSignal(this.#audio, FIRST, LAST, s, {refine: true});
    this.#passes(C.PASSES_FULL, C.SYNCMIN_NORMAL, this.#apriori, signals.length);
  }

  /** what goes beyond depth 2, on what is left of the recording. long: with the longer filter */
  #oneMoreStage(long = false) {
    const {depth, extraDeep} = this.#options;
    this.#audio = toAudio(this.#samples);
    for (const s of this.#signals) s.start = subtractSignal(this.#audio, FIRST, LAST, s, {refine: true, fix: true, start: s.start ?? null, long});
    this.#passes(C.PASSES_FULL, extraDeep ? C.SYNCMIN_TRACK : depth === C.DEPTH_DEEP ? C.SYNCMIN_DEEP : C.SYNCMIN_NORMAL, this.#apriori, 0, true, long);
  }

  /** Decodes and subtracts the signals in the audio. before: how many of the signals were
   * already known at the start. beyond: this is a stage that goes beyond depth 2; long: see there. */
  #passes(count, threshold, apriori, before, beyond = false, long = false) {
    const {low, high, qsoFreq} = this.#options, extraDeep = beyond && this.#options.extraDeep;
    const depth = beyond ? this.#options.depth : Math.min(this.#options.depth, C.DEPTH_NORMAL), band = this.#band, audio = this.#audio, signals = this.#signals;
    const lowBin = Math.max(Math.round(low/C.SPEC_DF), 1), highBin = Math.round(high/C.SPEC_DF);
    if (Math.round(C.SYNC_PERCENTILE*(highBin - lowBin + 1)) < 1) return;
    // the signals this stage has found; those of the stages before the last one do not count
    const mine = new Set(signals.slice(0, before));
    let foundBefore = 0;
    for (let pass = 1; pass <= count; pass++) {
      if (pass > 1 && mine.size === foundBefore) break;    // nothing new was subtracted
      if (pass > 1) foundBefore = mine.size;
      const passDepth = pass === 1 && extraDeep && depth === C.DEPTH_DEEP ? C.DEPTH_NORMAL : depth, method = `${passDepth} ${extraDeep}`;
      if (band.passes >= C.MAX_PASSES) band.reset();
      band.update(audio, FIRST, low, high);
      const noise = this.#search.baseline(audio, FIRST, lowBin, highBin);
      const {candidates, match} = this.#search.candidates(audio, FIRST, lowBin, highBin, threshold, qsoFreq);
      this.sync ??= {match, low: lowBin, threshold};

      // All candidates of a pass see the same audio. Their results are used afterwards.
      const context = {depth: passDepth, extraDeep, calls: this.calls, apriori, qsoFreq}, results = [];
      for (const candidate of candidates) {
        if (band.wouldFail(candidate, method, apriori !== null)) continue;
        const level = noise[Math.round(candidate.freq/C.SPEC_DF) - lowBin];
        const result = decodeCandidate(band.spectrum, candidate.freq, candidate.time, C.DB_PER_BEL**((level - C.BASE_REF_DB)/C.DB_PER_BEL), context);
        if (result.failed === undefined) results.push({...result, sync: candidate.sync});
        else if (result.failed) band.recordFailure(candidate, method, result.failed);
      }
      for (const signal of results) {
        this.#add(signal, mine, beyond);
        subtractSignal(audio, FIRST, LAST, signal, {long});
      }
    }
  }

  /** keeps a decoded signal if its message is new */
  #add(signal, mine, beyond) {
    const signals = this.#signals;
    signal.message = unpack(signal.bits, this.calls, {myCall: this.#options.myCall, hisCall: this.#options.hisCall});
    // in the last stage a <...> may read differently, so compare the message bits (tones) too
    const known = signals.find(s => s.message === signal.message
      || (beyond && s.tones.every((tone, i) => tone === signal.tones[i])));
    if (known) { mine.add(known); return; }
    if (signals.length >= C.MAX_DECODES) return;
    signals.push(signal);
    mine.add(signal);
    this.#messages.push({
      message: signal.message, snr: Math.round(signal.snr), dt: Math.fround(signal.time - C.NOMINAL_START), freq: signal.freq,
      sync: signal.sync, quality: 1 - (signal.errors + signal.distance)/C.QUAL_SCALE, ap: signal.ap,
      extraDeep: beyond && this.#options.extraDeep});
  }
}

/** Decodes one recording, see Decoder. */
export const decode = (samples, options) => new Decoder().decode(samples, options);
