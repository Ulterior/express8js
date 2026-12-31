// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// memory.js -- what was heard in the last slots, and what is expected from it.
//
// To read a message that can be anything, a signal has to be strong enough to tell its 91 bits. To tell whether a message that is
// known already is there takes much less. So when the decoder is done with a slot and has subtracted all it has found,
// each station that was heard at this time of the minute in the last MEMORY_SLOTS slots, and not now, is looked for in what is
// left (expected.js), near its last frequency and time, and on the frequency of its partner, where some go to call or to answer.
// These are the texts it may send:
//     what it has sent already;
//     to the stations it has called: RR73, 73, RRR, and R with a report if it has sent a locator, or another report if it has
//     sent one, because it may have changed;
//     CQ with its locator;
//     to those that have just called it: RR73, 73, RRR, and a report;
//     to those that have just called CQ or ended a contact, at the other time of the minute: its locator.
//
// What was found goes into the memory as well. A station that is not there any more is not found again, whatever the memory says.
import * as C from './constants.js';
import {tonesOf} from './candidate.js';

const number = (bits, at, count) => { let v = 0; for (let i = at; i < at + count; i++) v = 2*v + bits[i]; return v; };
const put = (bits, at, count, value) => { for (let i = count - 1, v = value; i >= 0; i--, v = Math.floor(v/2)) bits[at + i] = v % 2; };

// The code is linear: the tones of a message are, before Gray coding, the XOR of those of its single bits and those of no bit.
const UNGRAY = Uint8Array.from(C.GRAY_MAP, (_, tone) => C.GRAY_MAP.indexOf(tone));
const plain = bits => tonesOf(bits).map(tone => UNGRAY[tone]);
const NOTHING = plain(new Uint8Array(C.MSG_BITS));
const PARTS = Array.from({length: C.MSG_BITS}, (_, i) => {
  const one = new Uint8Array(C.MSG_BITS);
  one[i] = 1;
  return plain(one).map((v, k) => v ^ NOTHING[k]);
});
/** as tonesOf, but faster for many messages */
function quickTones(bits) {
  const tones = NOTHING.slice();
  for (let i = 0; i < C.MSG_BITS; i++) if (bits[i]) { const part = PARTS[i]; for (let k = C.COSTAS_LEN; k < C.SYMBOLS - C.COSTAS_LEN; k++) tones[k] ^= part[k]; }
  for (let k = 0; k < C.SYMBOLS; k++) tones[k] = C.GRAY_MAP[tones[k]];
  return tones;
}

const RR73 = (() => {                      // it is sent as a locator
  const [a, b, c, d] = C.WORD_RR73, letter = x => x.charCodeAt(0) - 'A'.charCodeAt(0);
  return ((letter(a)*C.GRID_FIELDS + letter(b))*10 + Number(c))*10 + Number(d);
})();
const CQ = 2*C.TOKEN_CQ;                   // a callsign with its /R or /P, as in the message
const ENDS = [RR73, C.MAX_GRID4 + C.REPORT_73, C.MAX_GRID4 + C.REPORT_RRR];

/** A message. Standard ones have two callsigns, each with its /R or /P, and what follows. The other kinds are only expected again as
 * they were. */
class Text {
  constructor(bits, tones = quickTones(bits)) {
    this.bits = bits;
    this.tones = tones;
    this.type = number(bits, C.I3_BIT, C.TYPE_BITS);
    this.standard = this.type === C.I3_STANDARD || this.type === C.I3_STANDARD_P;
    this.to = number(bits, 0, C.AP_CALL_BITS);
    this.from = number(bits, C.AP_CALL_BITS, C.AP_CALL_BITS);
    this.roger = bits[C.ROGER_BIT] === 1;
    this.end = number(bits, C.GRID4_BIT, C.GRID4_BITS);
    this.hasLocator = this.end < C.MAX_GRID4 && this.end !== RR73 && !this.roger;
    this.hasReport = this.end >= C.MAX_GRID4 + C.REPORT_FIRST;
    this.isCall = this.to >= 2*C.TOKENS;   // to a station, and not CQ, DE or QRZ
    this.isCq = this.to >= CQ && !this.isCall;                             // also CQ DX ...
    this.isEnd = this.isCall && !this.roger && ENDS.includes(this.end);
  }

  /** the same bits */
  equals(other) { return this.bits.every((bit, i) => bit === other.bits[i]); }
  /** from the same station */
  sameSender(other) { return this.standard ? other.standard && other.from === this.from : this.equals(other); }
}

/** what a station may send, without repetition; strict: this text has to be clearer */
class Expected {
  texts = []; strict = [];
  #known = new Set();

  add(text, strict = false) {
    const key = text.standard ? `${text.type} ${text.to} ${text.from} ${text.roger} ${text.end}` : '';
    if (this.texts.length === C.MEMORY_TEXTS || this.#known.has(key)) return;
    this.#known.add(key);
    this.texts.push(text);
    this.strict.push(strict);
  }
  #make(type, to, from, roger, end, strict) {
    const bits = new Uint8Array(C.MSG_BITS);
    put(bits, 0, C.AP_CALL_BITS, to);
    put(bits, C.AP_CALL_BITS, C.AP_CALL_BITS, from);
    bits[C.ROGER_BIT] = roger ? 1 : 0;
    put(bits, C.GRID4_BIT, C.GRID4_BITS, end);
    put(bits, C.I3_BIT, C.TYPE_BITS, type);
    if (this.#known.has(`${type} ${to} ${from} ${roger} ${end}`)) return;
    this.add(new Text(bits), strict);
  }
  addCq(type, to, from, locator) { this.#make(type, to, from, false, locator, false); }
  addEnds(type, to, from) { for (const end of ENDS) this.#make(type, to, from, false, end, false); }
  addCall(type, to, from, locator) { this.#make(type, to, from, false, locator, true); }
  addReports(type, to, from, roger) {
    for (let db = C.MEMORY_REPORT_MIN; db <= C.MEMORY_REPORT_MAX; db++) this.#make(type, to, from, roger, C.MAX_GRID4 + C.REPORT_OFFSET + db, true);
  }
}

/** What was heard in the last slots. For a program that decodes one slot after another; give it to decode() with the number of the slot. */
export class Memory {
  #slots = new Map();                      // number of a slot -> [{text, freq, time}]
  #locators = new Map();                   // callsign -> its last locator

  /** forgets what was heard, for another receiver or band; the locators stay */
  clear() { this.#slots.clear(); }

  #heard(slot) { return this.#slots.get(slot) ?? []; }

  /** Where to look for whom in this slot: places for findExpected(), each with its texts. signals: what the decoder has found, see there */
  placesFor(slot, signals) {
    const now = signals.map(({bits, tones}) => new Text(bits, tones)), stations = [];
    for (let back = 2; back <= C.MEMORY_SLOTS; back += 2) {                // each as it was heard last
      for (const last of this.#heard(slot - back)) {
        if (stations.length === C.MEMORY_STATIONS) break;
        if (!stations.some(s => last.text.sameSender(s.last.text) && Math.abs(s.freq - last.freq) < C.MEMORY_NEAR)) stations.push({last, freq: last.freq, moved: false});
      }
    }
    const places = stations.filter(({last}) => !now.some(text => last.text.sameSender(text)));
    for (const {last} of [...places]) this.#addPartners(slot, last, places);
    return places.map(place => {
      const {texts, strict} = this.#expect(slot, place.last.text), tones = new Uint8Array(texts.length*C.SYMBOLS);
      texts.forEach((text, i) => tones.set(text.tones, i*C.SYMBOLS));
      return {...place, texts, task: {freq: place.freq, time: place.last.time, tones, strict: Uint8Array.from(strict, Number)}};
    });
  }

  /** adds the frequencies where its partners were heard sending in the last slots: those it has called, and those that have called it */
  #addPartners(slot, last, places) {
    const {text} = last;
    if (!text.standard) return;
    for (let back = 1; back <= C.MEMORY_ANSWERS; back += 2) {
      for (const {text: other, freq} of this.#heard(slot - back)) {
        if (places.length === C.MEMORY_STATIONS) return;
        if (!other.standard || (other.from !== text.to && other.to !== text.from)) continue;
        if (!places.some(p => p.last.text.standard && p.last.text.from === text.from && Math.abs(p.freq - freq) <= C.MEMORY_DF*C.MEMORY_HZ)) places.push({last, freq, moved: true});
      }
    }
  }

  #expect(slot, last) {
    const list = new Expected();
    if (!last.standard) { list.add(last); return list; }
    const {from: me, type} = last, partners = new Map();                   // callsign -> {asked, told}: does it get an R with a report, or a report?
    let locator = null, cq = null;
    for (let back = 2; back <= C.MEMORY_SLOTS; back += 2) {                // what it has sent
      for (const {text} of this.#heard(slot - back)) {
        if (!text.standard || text.from !== me) continue;
        list.add(text);
        if (text.hasLocator) locator = text.end;
        if (!text.isCall) { cq ??= text.to; continue; }
        if (!partners.has(text.to)) { if (partners.size === C.MEMORY_PARTNERS) continue; partners.set(text.to, {asked: false, told: false}); }
        const partner = partners.get(text.to);
        if (text.hasLocator && back <= C.MEMORY_SLOTS/2) partner.asked = true;
        if (text.hasReport) partner[text.roger ? 'asked' : 'told'] = true;
      }
    }
    for (const to of partners.keys()) list.addEnds(type, to, me);
    if (locator !== null) list.addCq(type, cq ?? CQ, me, locator);
    for (let back = 1; back <= C.MEMORY_ANSWERS; back += 2) {              // who has called it
      for (const {text} of this.#heard(slot - back)) {
        if (!text.standard || text.to !== me) continue;
        list.addEnds(type, text.from, me);
        if (text.hasLocator) list.addReports(type, text.from, me, false);
        else if (text.hasReport && !text.roger) list.addReports(type, text.from, me, true);
      }
    }
    for (const [to, {asked, told}] of partners) {
      if (asked) list.addReports(type, to, me, true);
      if (told) list.addReports(type, to, me, false);
    }
    this.#addCalls(slot, last, list);
    return list;
  }

  /** calls to those that have called CQ or ended a contact in the slots before */
  #addCalls(slot, {from: me, type}, list) {
    const locator = this.#locators.get(me), ownSuffix = me % 2;
    if (locator === undefined) return;
    for (let back = 1; back <= C.MEMORY_ANSWERS; back += 2) {
      for (const {text} of this.#heard(slot - back)) {
        if (!text.standard || !(text.isCq || text.isEnd) || text.from === me || text.from < 2*C.TOKENS) continue;
        const suffix = text.from % 2;
        if (suffix && ownSuffix && text.type !== type) continue;            // /P and /R do not go together
        list.addCall(suffix ? text.type : ownSuffix ? type : C.I3_STANDARD, text.from, me, locator);
      }
    }
  }

  /** Keeps the signals of this slot and what findExpected() has found at the places. Returns those finds: [{text, freq, time, clear, match, power}] */
  keep(slot, signals, places, results) {
    const now = signals.map(({bits, tones, freq, time}) => ({text: new Text(bits, tones), freq, time})), found = [], home = new Set();
    places.forEach(({last, moved, texts}, i) => {
      const result = results[i], sender = last.text.standard ? last.text.from : null;
      if (!result || (moved && home.has(sender))) return;                  // a station that was found near its last frequency has not moved
      home.add(sender);
      const find = {...result, text: texts[result.index]};
      if (now.some(({text}) => text.equals(find.text))) return;            // a station at two places
      now.push(find);
      found.push(find);
    });
    for (const {text} of now) if (text.standard && text.hasLocator && text.from >= 2*C.TOKENS) this.#locators.set(text.from, text.end);
    this.#slots.set(slot, now);
    for (const old of this.#slots.keys()) if (old <= slot - C.MEMORY_SLOTS || old > slot) this.#slots.delete(old);
    return found;
  }
}
