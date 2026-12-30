// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// message.js -- from the text of a message to its 77 bits and back, after packjt77 of
// WSJT-X. Bits are Uint8Arrays of 0 and 1.
import * as C from './constants.js';
import {hashCall} from './callsigns.js';

const SECTIONS = C.SECTIONS.split(/\s+/), STATES = C.STATES.split(/\s+/);
for (let i = 1; i <= C.RTTY_OTHER_MAX; i++) STATES.push(C.RTTY_OTHER_PREFIX + String(i).padStart(2, '0'));

const isInteger = word => /^[+-]?\d+$/.test(word ?? '');
const isGrid4 = word => C.GRID4_FORM.test(word);
const isGrid6 = word => C.GRID6_FORM.test(word);
const isToken = word => word === C.WORD_DE || word === C.WORD_QRZ || word === C.WORD_CQ;
const isHashed = word => word?.startsWith('<') ?? false;
const inBrackets = word => word.slice(1, word.includes('>') ? word.indexOf('>') : 1);
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const code = c => c.charCodeAt(0);
const letter = n => String.fromCharCode(code('A') + n);
const twoDigits = n => String(n).padStart(2, '0');
const report = db => (db < 0 ? '-' : '+') + twoDigits(Math.abs(db));

// ---- bits --------------------------------------------------------------------

class BitWriter {
  bits = new Uint8Array(C.MSG_BITS);
  #at = 0;
  put(width, value) {
    let v = BigInt.asUintN(width, BigInt(value));
    for (let i = width - 1; i >= 0; i--, v >>= 1n) this.bits[this.#at + i] = Number(v & 1n);
    this.#at += width;
    return this;
  }
  type(i3, n3) {
    this.#at = i3 === C.I3_N3 ? C.N3_BIT : C.I3_BIT;
    if (i3 === C.I3_N3) this.put(C.TYPE_BITS, n3);
    this.put(C.TYPE_BITS, i3);
    return this.bits;
  }
}

class BitReader {
  #bits; #at;
  constructor(bits, at = 0) { this.#bits = bits; this.#at = at; }
  get(width) {                             // up to 53 bits
    let v = 0;
    for (let i = 0; i < width; i++) v = 2*v + this.#bits[this.#at++];
    return v;
  }
  getBig(width) {
    let v = 0n;
    for (let i = 0; i < width; i++) v = 2n*v + BigInt(this.#bits[this.#at++]);
    return v;
  }
}

/** i3 and n3 of a message */
export function messageType(bits) {
  const r = new BitReader(bits, C.N3_BIT), n3 = r.get(C.TYPE_BITS), i3 = r.get(C.TYPE_BITS);
  return {i3, n3};
}

// ---- callsigns -----------------------------------------------------------------

/** the base callsign of a possibly compound one, or null if it is not a valid callsign */
export function baseCall(word) {
  if (!word || word.length > C.CALL_LEN || /[.+\-?]/.test(word)) return null;
  const slash = word.indexOf('/');
  if (word.length > C.BASE_CALL_LEN && slash < 0) return null;
  let base = word;
  if (slash >= 0) {
    const before = word.slice(0, slash), after = word.slice(slash + 1);
    if (Math.max(before.length, after.length) > C.BASE_CALL_LEN) return null;
    if (before && after) base = before.length <= after.length ? after : before;
  }
  // a letter among the first two, a digit second or third, then 1 to 3 letters
  if (!/^(?:[A-Z]|.[A-Z])/.test(base)) return null;
  if (base[0] === 'Q' && base !== C.PLACEHOLDER_CALL) return null;
  return C.BASE_CALL_FORM.test(base) ? base : null;
}

/** where the area digit is, if the callsign fits the 28-bit form, else 0 (counted from 1) */
function standardArea(call) {
  let area = call.length;
  while (area >= C.CALL_AREA_MIN && !/\d/.test(call[area - 1])) area--;
  const prefix = call.slice(0, area - 1), suffix = call.slice(area);
  const digits = prefix.replace(/\D/g, '').length, letters = prefix.replace(/[^A-Z]/g, '').length;
  const suffixLetters = suffix.replace(/[^A-Z]/g, '').length;
  return area < C.CALL_AREA_MIN || area > C.CALL_AREA_MAX || letters === 0 || digits >= area - 1 || suffixLetters > C.CALL_SUFFIX_MAX ? 0 : area;
}

/** can the callsign be sent in full in a standard message? */
export const isStandardCall = call => standardArea(call) > 0;

const mixed = (digits, bases) => digits.reduce((n, d, i) => n*bases[i] + d, 0);
const CALL_BASES = C.CALL_ALPHABETS.map(a => a.length);

/** a callsign, <callsign>, CQ, DE, QRZ or CQ_ with a modifier as a 28-bit number */
function packCall(word, calls) {
  if (word === C.WORD_DE) return C.TOKEN_DE;
  if (word === C.WORD_QRZ) return C.TOKEN_QRZ;
  if (word === C.WORD_CQ) return C.TOKEN_CQ;
  if (C.CQ_NUM_FORM.test(word)) return C.TOKEN_CQ_NUM + Number(word.slice(C.WORD_CQ_MOD.length));
  if (C.CQ_ABC_FORM.test(word)) {
    const what = word.slice(C.WORD_CQ_MOD.length).padStart(C.CQ_ABC_LEN);
    return C.TOKEN_CQ_ABC + mixed([...what].map(c => C.CALL_CHARS_4.indexOf(c)), Array(C.CQ_ABC_LEN).fill(C.LETTER_BASE));
  }
  calls.add(word);
  if (isHashed(word)) return C.TOKENS + hashCall(inBrackets(word), C.HASH22);
  const area = standardArea(word);
  if (!area) return C.TOKENS + hashCall(word, C.HASH22);
  const six = (area === C.CALL_AREA_MIN ? ' ' + word : word).padEnd(C.BASE_CALL_LEN).slice(0, C.BASE_CALL_LEN);
  return C.TOKENS + C.HASHES + mixed([...six].map((c, i) => C.CALL_ALPHABETS[i].indexOf(c)), CALL_BASES);
}

/** the reverse; null if the number stands for no callsign */
function unpackCall(n, calls) {
  let call;
  if (n === C.TOKEN_DE) return C.WORD_DE;
  if (n === C.TOKEN_QRZ) return C.WORD_QRZ;
  if (n === C.TOKEN_CQ) return C.WORD_CQ;
  if (n <= C.TOKEN_CQ_NUM_LAST) return C.WORD_CQ_MOD + String(n - C.TOKEN_CQ_NUM).padStart(C.CQ_NUM_DIGITS, '0');
  if (n <= C.TOKEN_CQ_ABC_LAST) {
    call = unmix(n - C.TOKEN_CQ_ABC, Array(C.CQ_ABC_LEN).fill(C.CALL_CHARS_4)).trim();
    return call.includes(' ') ? null : C.WORD_CQ_MOD + call;
  }
  if (n < C.TOKENS + C.HASHES) return calls.find(n - C.TOKENS, C.HASH22);
  call = unmix(n - C.TOKENS - C.HASHES, C.CALL_ALPHABETS).trim();
  return call.includes(' ') ? null : call;
}
function unmix(n, alphabets) {
  let text = '';
  for (let i = alphabets.length - 1; i >= 0; i--) {
    const base = i ? alphabets[i].length : Infinity;
    text = alphabets[i][n % base] + text;
    n = Math.floor(n/base);
  }
  return text;
}

// ---- grid locators -------------------------------------------------------------

const packGrid4 = g => mixed([code(g[0]) - code('A'), code(g[1]) - code('A'), +g[2], +g[3]], [1, C.GRID_FIELDS, C.DIGIT_BASE, C.DIGIT_BASE]);
const packGrid6 = g => (packGrid4(g)*C.SUBSQUARES + code(g[4]) - code('A'))*C.SUBSQUARES + code(g[5]) - code('A');

/** a locator, or null if the number is too large */
function unpackGrid4(n) {
  const square = n % (C.DIGIT_BASE*C.DIGIT_BASE), fields = Math.floor(n/(C.DIGIT_BASE*C.DIGIT_BASE));
  return fields < C.GRID_FIELDS*C.GRID_FIELDS ? letter(Math.floor(fields/C.GRID_FIELDS)) + letter(fields % C.GRID_FIELDS) + twoDigits(square) : null;
}
/** base: SUBSQUARES, or SUBSQUARES_OPT if the last two letters can be missing */
function unpackGrid6(n, base) {
  const grid = unpackGrid4(Math.floor(n/(base*base))), a = Math.floor(n/base) % base, b = n % base;
  if (!grid || (a === C.SUBSQUARES && b === C.SUBSQUARES)) return grid;
  return grid + letter(a) + letter(b);
}

// ---- free text -----------------------------------------------------------------

const TEXT_BASE = BigInt(C.FREE_TEXT_CHARS.length);
function packText(text) {
  let n = 0n;
  for (const c of text.slice(0, C.FREE_TEXT_LEN).trimEnd()) n = n*TEXT_BASE + BigInt(Math.max(C.FREE_TEXT_CHARS.indexOf(c), 0));
  return new BitWriter().put(C.N3_BIT, n).type(C.I3_N3, C.N3_FREE_TEXT);
}
function unpackText(bits) {
  let n = new BitReader(bits).getBig(C.N3_BIT), text = '';
  for (let i = 0; i < C.FREE_TEXT_LEN; i++, n /= TEXT_BASE) text = C.FREE_TEXT_CHARS[Number(n % TEXT_BASE)] + text;
  return text.trim();
}

// ---- packing, one function per type of message -----------------------------------
// Each returns the bits, or null if the words do not have its form.

/** K1ABC RR73; W9XYZ <KH1/KH7Z> -08 */
function packDxpedition(w, calls) {
  if (w.length !== C.DXP_WORDS || w[1] !== C.WORD_RR73_NEXT || !/^<.*>/.test(w[3]) || !isInteger(w[4])) return null;
  if (!baseCall(w[0]) || !baseCall(w[2])) return null;
  const n = clamp(Math.trunc((Number(w[4]) + C.DXP_REPORT_OFFSET)/2), 0, C.DXP_REPORT_MAX);
  const a = packCall(w[0], calls), b = packCall(w[2], calls);
  calls.add(w[3]);
  return new BitWriter().put(C.CALL_BITS, a).put(C.CALL_BITS, b).put(C.HASH10, hashCall(inBrackets(w[3]), C.HASH10))
    .put(C.DXP_REPORT_BITS, n).type(C.I3_N3, C.N3_DXPEDITION);
}

/** W9XYZ K1ABC R 17B EMA */
function packFieldDay(w, calls) {
  if (w.length < C.FD_WORDS_MIN || w.length > C.FD_WORDS_MAX || !baseCall(w[0]) || !baseCall(w[1])) return null;
  const roger = w[2] === C.WORD_R, section = SECTIONS.indexOf(w.at(-1)) + 1, entry = C.FD_ENTRY_FORM.exec(w.at(-2));
  if (!section || !entry || roger !== (w.length === C.FD_WORDS_MAX)) return null;
  const tx = Number(entry[1]);
  if (tx < 1 || tx > C.FD_TX_MAX) return null;
  const many = tx > C.FD_TX_PER_TYPE;
  return new BitWriter().put(C.CALL_BITS, packCall(w[0], calls)).put(C.CALL_BITS, packCall(w[1], calls)).put(1, roger)
    .put(C.FD_TX_BITS, tx - 1 - (many ? C.FD_TX_PER_TYPE : 0)).put(C.FD_CLASS_BITS, code(entry[2]) - code('A'))
    .put(C.FD_SECTION_BITS, section).type(C.I3_N3, many ? C.N3_FIELD_DAY_2 : C.N3_FIELD_DAY);
}

/** 123456789ABCDEF012 */
function packTelemetry(text) {
  if (!C.TELEMETRY_FORM.test(text)) return null;
  const digits = text.padStart(C.TELEMETRY_DIGITS, '0'), out = new BitWriter();
  for (let i = 0; i < C.TELEMETRY_BITS.length; i++) {
    const group = parseInt(digits.slice(i*C.TELEMETRY_GROUP, (i + 1)*C.TELEMETRY_GROUP), C.HEX_BASE);
    if (group >= 2**C.TELEMETRY_BITS[i]) return null;
    out.put(C.TELEMETRY_BITS[i], group);
  }
  return out.type(C.I3_N3, C.N3_TELEMETRY);
}

/** K1ABC FN42 37, PJ4/K1ABC 37 or K1ABC/VE3 37 */
function packWspr(w, calls) {
  const power = w.at(-1) ?? '', dbm = Math.round(C.WSPR_DBM_SCALE*Math.min(Number(power), C.WSPR_DBM_MAX)), out = new BitWriter();
  if (!C.WSPR_DBM_FORM.test(power)) return null;
  if (w.length === C.WSPR_WORDS_GRID && w[0].length >= C.MIN_CALL_LEN && w[0].length <= C.BASE_CALL_LEN && isGrid4(w[1])) {
    return out.put(C.CALL_BITS, packCall(w[0], calls)).put(C.GRID4_BITS, packGrid4(w[1])).put(C.WSPR_DBM_BITS, dbm)
      .type(C.I3_N3, C.N3_WSPR);
  }
  if (w.length !== C.WSPR_WORDS || w[0].length < C.WSPR_CALL_MIN || w[0].length > C.WSPR_CALL_MAX) return null;
  const parts = C.WSPR_CALL_FORM.exec(w[0]), base = baseCall(w[0]);
  if (!parts || !base) return null;
  const [, before, after] = parts;
  const value = text => mixed([...text].map(c => C.CALL_CHARS_2.indexOf(c)), Array(text.length).fill(C.ALNUM_BASE));
  let affix;
  if (after.length === C.WSPR_AFFIX_LEN && !/\d$/.test(after)) return null;
  if (before.length <= C.WSPR_AFFIX_LEN) affix = value(before);
  else if (after.length <= C.WSPR_SUFFIX_2_LEN) affix = C.WSPR_PREFIXES + value(after);
  else if (after.length === C.WSPR_AFFIX_LEN) affix = C.WSPR_PREFIXES + value(after.slice(0, -1))*C.DIGIT_BASE + Number(after.at(-1));
  else return null;
  return out.put(C.CALL_BITS, packCall(base, calls)).put(C.WSPR_PREFIX_BITS, affix).put(C.WSPR_DBM_BITS, dbm).put(1, 1)
    .type(C.I3_N3, C.N3_WSPR);
}

const hasAffix = (word, affix) => word.length >= C.MIN_CALL_LEN + affix.length && word.endsWith(affix);

/** CQ K1ABC FN42, K1ABC W9XYZ R-09, K1ABC/P <PJ4/W9XYZ> RR73 and so on */
function packStandard(w, calls) {
  if (w.length < C.STD_WORDS_MIN || w.length > C.STD_WORDS_MAX) return null;
  const hashed = word => isHashed(word) && word.indexOf('>') >= C.HASHED_MIN_LEN - 1, last = w.at(-1);
  const token = isToken(w[0]) || w[0].startsWith(C.WORD_CQ_MOD);
  if (!(token || hashed(w[0]) || baseCall(w[0])) || !(hashed(w[1]) || baseCall(w[1]))) return null;
  if ((isHashed(w[0]) && w[1].includes('/')) || (isHashed(w[1]) && w[0].includes('/'))) return null;
  if (w.length === C.STD_WORDS_MAX && w[2] !== C.WORD_R) return null;
  let roger = 0, end;
  if (w.length === C.STD_WORDS_MIN) {
    if (w[1].includes('/')) return null;
    end = C.MAX_GRID4 + C.REPORT_BLANK;
  } else if (C.GRID4_START_FORM.test(last)) {
    roger = w[2] === C.WORD_R ? 1 : 0;            // RR73 is sent as a locator, too
    end = packGrid4(last);
  } else if (C.REPORT_FORM.test(last)) {
    roger = last.startsWith(C.WORD_R) ? 1 : 0;
    let db = Number(last.slice(roger));
    if (db >= C.REPORT_WRAP_MIN && db <= C.REPORT_WRAP_MAX) db += C.REPORT_WRAP;
    end = C.MAX_GRID4 + C.REPORT_OFFSET + db;
  } else {
    const known = {[C.WORD_RRR]: C.REPORT_RRR, [C.WORD_73]: C.REPORT_73}[last];
    if (!known) return null;
    end = C.MAX_GRID4 + known;
  }
  const portable = w.slice(0, 2).some(word => hasAffix(word, C.SUFFIX_P));
  const callOf = word => token && word === w[0] || isHashed(word) ? word : baseCall(word);
  const affix = word => hasAffix(word, C.SUFFIX_P) || hasAffix(word, C.SUFFIX_R) ? 1 : 0;
  return new BitWriter().put(C.CALL_BITS, packCall(callOf(w[0]), calls)).put(1, affix(w[0]))
    .put(C.CALL_BITS, packCall(callOf(w[1]), calls)).put(1, affix(w[1])).put(1, roger).put(C.GRID4_BITS, end)
    .type(portable ? C.I3_STANDARD_P : C.I3_STANDARD);
}

/** TU; W9XYZ K1ABC R 579 MA or W9XYZ G8ABC 559 0013 */
function packRtty(words, calls) {
  const thanks = words[0] === C.WORD_TU, w = thanks ? words.slice(1) : words, roger = w[2] === C.WORD_R;
  if (words.length < C.RTTY_WORDS || words.length > C.RTTY_WORDS_MAX || w.length !== C.RTTY_WORDS + (roger ? 1 : 0)) return null;
  if (!baseCall(w[0]) || !baseCall(w[1])) return null;
  const rst = w.at(-2), last = w.at(-1), state = STATES.indexOf(last) + 1;
  if (!C.RTTY_REPORT_FORM.test(rst)) return null;
  const serial = isInteger(last) ? Number(last) : 0;
  if (!state && serial <= 0) return null;
  return new BitWriter().put(1, thanks).put(C.CALL_BITS, packCall(w[0], calls)).put(C.CALL_BITS, packCall(w[1], calls)).put(1, roger)
    .put(C.RTTY_REPORT_BITS, clamp((Number(rst) - C.RTTY_REPORT_BASE)/C.RTTY_REPORT_STEP, 0, C.RTTY_REPORT_MAX))
    .put(C.RTTY_EXCH_BITS, state ? C.RTTY_STATE_BASE + state : serial).type(C.I3_RTTY);
}

const CALL58_BASE = BigInt(C.HASH_CHARS.length);

/** CQ PJ4/K1ABC, <W9XYZ> PJ4/K1ABC RRR or PJ4/K1ABC <W9XYZ> 73 */
function packNonstandard(w, calls) {
  if (w.length < C.NONSTD_WORDS_MIN || w.length > C.NONSTD_WORDS_MAX) return null;
  const cq = w[0] === C.WORD_CQ, bare = w.slice(0, 2).map(word => isHashed(word) ? word.slice(1, -1) : word);
  const end = cq ? 0 : C.NONSTD_ENDS.indexOf(w[2] ? ' ' + w[2] : '');
  if (cq ? w.length > C.NONSTD_WORDS_MIN || w[1].length < C.NONSTD_CQ_MIN : !w.slice(0, 2).some(isHashed)) return null;
  if (end < 0 || bare.every(call => baseCall(call) === call)) return null;
  const flip = !cq && !isHashed(w[0]), full = flip ? bare[0] : bare[1], other = w[flip ? 1 : 0];
  if (!C.NONSTD_CALL_FORM.test(full)) return null;
  let n = 0n;
  for (const c of full.padStart(C.CALL_LEN)) n = n*CALL58_BASE + BigInt(C.HASH_CHARS.indexOf(c));
  calls.add(cq ? w[1] : other);
  return new BitWriter().put(C.HASH12, cq ? 0 : hashCall(inBrackets(other), C.HASH12)).put(C.CALL58_BITS, n).put(1, flip)
    .put(C.NONSTD_REPORT_BITS, end).put(1, cq).type(C.I3_NONSTANDARD);
}

/** <PA3XYZ> <G4ABC/P> R 590003 IO91NP */
function packEuVhf(w, calls) {
  const roger = w[2] === C.WORD_R, exchange = Number(w.at(-2));
  if (w.length !== (roger ? C.VHF_WORDS_MAX : C.VHF_WORDS_MIN) || !isHashed(w[0]) || !isHashed(w[1]) || !isInteger(w.at(-2)) || !isGrid6(w.at(-1))) return null;
  if (exchange < C.VHF_EXCH_MIN || exchange > C.VHF_EXCH_MAX) return null;
  calls.add(w[1]);
  calls.add(w[0]);                         // last: it is the one with the short hash
  return new BitWriter().put(C.HASH12, hashCall(inBrackets(w[0]), C.HASH12)).put(C.HASH22, hashCall(inBrackets(w[1]), C.HASH22))
    .put(1, roger).put(C.VHF_REPORT_BITS, Math.floor(exchange/C.VHF_EXCH_DIV) - C.VHF_REPORT_BASE)
    .put(C.VHF_SERIAL_BITS, Math.min(exchange % C.VHF_EXCH_DIV, C.VHF_SERIAL_MAX)).put(C.GRID6_BITS, packGrid6(w.at(-1)))
    .type(C.I3_EU_VHF);
}

/** The 77 bits of a message. Text that has no other form becomes free text of 13
 * characters. Callsigns in it are added to calls. */
export function pack(message, calls) {
  const text = message.slice(0, C.MSG_LEN).trim().replace(/ +/g, ' ').toUpperCase();
  const w = text ? text.split(' ').map(word => word.slice(0, C.WORD_LEN)) : [];
  const special = isToken(w[0]);
  if (w[0] === C.WORD_CQ && w.length >= 3 && baseCall(w[2])) w.splice(0, 2, (C.WORD_CQ_MOD + w[1]).slice(0, C.WORD_LEN));
  return (special ? null : packDxpedition(w, calls) ?? packFieldDay(w, calls) ?? packTelemetry(text))
    ?? packWspr(w, calls) ?? packStandard(w, calls) ?? packRtty(w, calls) ?? packNonstandard(w, calls) ?? packEuVhf(w, calls)
    ?? packText(text);
}

const isCq = word => word === C.WORD_CQ || word.startsWith(C.WORD_CQ_SP);

// ---- unpacking -----------------------------------------------------------------

/** Kinds of message that stations hardly send, but random bits often are: in a standard message /R at a callsign, /P at both, or R
 * with a locator; the contest messages; and a callsign of the greatest length */
export function rareKind(bits) {
  const {i3, n3} = messageType(bits), r = new BitReader(bits);
  if (i3 === C.I3_N3) return n3 === C.N3_FIELD_DAY || n3 === C.N3_FIELD_DAY_2 || n3 === C.N3_WSPR;
  if (i3 === C.I3_RTTY || i3 === C.I3_EU_VHF) return true;
  if (i3 === C.I3_NONSTANDARD) {
    r.get(C.HASH12);
    const call = r.getBig(C.CALL58_BITS);              // blanks can be on either side of it
    return call >= CALL58_BASE**BigInt(C.CALL_LEN - 1) && call % CALL58_BASE !== 0n;
  }
  const suffixes = [0, 1].map(() => { r.get(C.CALL_BITS); return r.get(1); }), roger = r.get(1), end = r.get(C.GRID4_BITS);
  return (i3 === C.I3_STANDARD ? suffixes.includes(1) : !suffixes.includes(0)) || (roger === 1 && end <= C.MAX_GRID4);
}

/** The text of 77 received bits, or null if they are no valid message. Callsigns are
 * looked up in calls; learn: and also added to it. mine: {myCall, hisCall}, if known. */
export function unpack(bits, calls, {learn = true, myCall = '', hisCall = ''} = {}) {
  const {i3, n3} = messageType(bits), r = new BitReader(bits);
  const add = call => { if (learn) calls.add(call); };
  const isMine = (hash, size) => myCall.length >= C.MIN_CALL_LEN && hash === hashCall(myCall, size);
  const call28 = () => unpackCall(r.get(C.CALL_BITS), calls);
  let text = null;

  if (i3 === C.I3_N3 && n3 === C.N3_FREE_TEXT) text = unpackText(bits) || null;
  else if (i3 === C.I3_N3 && n3 === C.N3_DXPEDITION) {
    const a = call28(), b = call28(), n10 = r.get(C.HASH10), db = 2*r.get(C.DXP_REPORT_BITS) - C.DXP_REPORT_OFFSET;
    if (!a || !b || isToken(a) || isToken(b)) return null;
    const his = hisCall.length >= C.MIN_CALL_LEN && hashCall(hisCall, C.HASH10) === n10;
    text = `${a} ${C.WORD_RR73_NEXT} ${b} ${his ? `<${hisCall}>` : calls.find(n10, C.HASH10)} ${report(db)}`;
  } else if (i3 === C.I3_N3 && (n3 === C.N3_FIELD_DAY || n3 === C.N3_FIELD_DAY_2)) {
    const a = call28(), b = call28(), roger = r.get(1), tx = r.get(C.FD_TX_BITS) + 1 + (n3 === C.N3_FIELD_DAY_2 ? C.FD_TX_PER_TYPE : 0);
    const kind = letter(r.get(C.FD_CLASS_BITS)), section = SECTIONS[r.get(C.FD_SECTION_BITS) - 1];
    if (!a || !b || isToken(a) || isToken(b) || !section) return null;
    text = `${a} ${b} ${roger ? C.WORD_R_SP : ''}${tx}${kind} ${section}`;
  } else if (i3 === C.I3_N3 && n3 === C.N3_TELEMETRY) {
    text = C.TELEMETRY_BITS.map(n => r.get(n).toString(C.HEX_BASE).toUpperCase().padStart(C.TELEMETRY_GROUP, '0')).join('').replace(/^0+/, '');
  } else if (i3 === C.I3_N3 && n3 === C.N3_WSPR) text = unpackWspr(bits, r, calls, add);
  else if (i3 === C.I3_STANDARD || i3 === C.I3_STANDARD_P) {
    const ends = i3 === C.I3_STANDARD ? C.SUFFIX_R : C.SUFFIX_P, words = [];
    for (let i = 0; i < 2; i++) {
      const n = r.get(C.CALL_BITS), affix = r.get(1);
      let call = i === 0 && isMine(n - C.TOKENS, C.HASH22) ? `<${myCall}>` : unpackCall(n, calls);
      if (!call || (i === 1 && n < C.TOKENS)) return null;             // CQ, DE or QRZ where the sender should be
      if (i === 0 && call.startsWith(C.WORD_CQ_MOD)) call = C.WORD_CQ_SP + call.slice(C.WORD_CQ_MOD.length);
      if (!isHashed(call) && call !== C.WORD_DE && !isCq(call)) {
        if (affix) call += ends;
        add(call);
      }
      words.push(call);
    }
    const roger = r.get(1), end = r.get(C.GRID4_BITS), cq = isCq(words[0]);
    if (end <= C.MAX_GRID4) {
      const grid = unpackGrid4(end);
      if (!grid || (cq && roger)) return null;
      words.push(...roger ? [C.WORD_R, grid] : [grid]);
    } else {
      let n = end - C.MAX_GRID4;
      if (cq && n >= C.REPORT_RRR) return null;
      if (n >= C.REPORT_FIRST) {
        n -= C.REPORT_OFFSET;
        if (n > C.REPORT_MAX) n -= C.REPORT_WRAP;
        words.push((roger ? C.WORD_R : '') + report(n));
      } else if (n !== C.REPORT_BLANK) words.push({[C.REPORT_RRR]: C.WORD_RRR, [C.REPORT_RR73]: C.WORD_RR73, [C.REPORT_73]: C.WORD_73}[n]);
    }
    text = words.join(' ');
  } else if (i3 === C.I3_RTTY) {
    const thanks = r.get(1), a = call28(), sender = r.get(C.CALL_BITS), b = sender < C.TOKENS ? null : unpackCall(sender, calls), roger = r.get(1), rst = C.RTTY_REPORT_BASE + C.RTTY_REPORT_STEP*r.get(C.RTTY_REPORT_BITS);
    const n = r.get(C.RTTY_EXCH_BITS), state = STATES[n - C.RTTY_STATE_BASE - 1];
    if (!a || !b) return null;
    text = `${thanks ? C.WORD_TU_SP : ''}${a} ${b}${roger ? ` ${C.WORD_R}` : ''}`;
    if (state) text += ` ${rst} ${state}`;
    else if (n >= 1 && n < C.RTTY_STATE_BASE) text += ` ${rst} ${String(n).padStart(C.SERIAL_DIGITS, '0')}`;
  } else if (i3 === C.I3_NONSTANDARD) {
    const n12 = r.get(C.HASH12);
    let n = r.getBig(C.CALL58_BITS), full = '';
    for (let i = 0; i < C.CALL_LEN; i++, n /= CALL58_BASE) full = C.HASH_CHARS[Number(n % CALL58_BASE)] + full;
    full = full.trim();
    const flip = r.get(1), end = r.get(C.NONSTD_REPORT_BITS), cq = r.get(1);
    let other = calls.find(n12, C.HASH12);
    add(full);
    if (!flip && isMine(n12, C.HASH12) && (other === C.UNKNOWN_CALL || full === hisCall)) other = `<${myCall}>`;
    if (cq) text = C.WORD_CQ_SP + (flip ? other : full);
    else text = (flip ? `${full} ${other}` : `${other} ${full}`) + C.NONSTD_ENDS[end];
  } else if (i3 === C.I3_EU_VHF) {
    const n12 = r.get(C.HASH12), n22 = r.get(C.HASH22), roger = r.get(1), rs = C.VHF_REPORT_BASE + r.get(C.VHF_REPORT_BITS);
    const serial = r.get(C.VHF_SERIAL_BITS), grid = r.get(C.GRID6_BITS);
    if (grid >= C.MAX_GRID6) return null;
    const a = isMine(n12, C.HASH12) ? `<${myCall}>` : calls.find(n12, C.HASH12);
    text = `${a} ${calls.find(n22, C.HASH22)} ${roger ? C.WORD_R_SP : ''}${rs}${String(serial).padStart(C.SERIAL_DIGITS, '0')} ${unpackGrid6(grid, C.SUBSQUARES)}`;
  }
  if (text === null || text.startsWith(C.BAD_CQ)) return null;
  return text.slice(0, C.MSG_LEN).trimEnd();
}

function unpackWspr(bits, r, calls, add) {
  const inFull = !bits[C.WSPR_KIND_BIT] && !bits[C.WSPR_KIND_BIT + 1], hashed = bits[C.WSPR_KIND_BIT] && !bits[C.WSPR_KIND_BIT + 1];
  if (hashed) {                            // <PJ4/K1ABC> FK52UD
    const call = calls.find(r.get(C.HASH22), C.HASH22), grid = unpackGrid6(r.get(C.GRID6_BITS), C.SUBSQUARES_OPT);
    return grid && `${call} ${grid}`;
  }
  const call = unpackCall(r.get(C.CALL_BITS), calls);
  if (inFull) {                            // K1ABC FN42 37
    const grid = unpackGrid4(r.get(C.GRID4_BITS));
    if (!call || !grid) return null;
    add(call);
    return `${call} ${grid} ${wsprDbm(r.get(C.WSPR_DBM_BITS))}`;
  }
  let affix = r.get(C.WSPR_PREFIX_BITS), full;          // PJ4/K1ABC 37 or K1ABC/VE3 37
  if (!call) return null;
  if (affix < C.WSPR_PREFIXES) full = `${affix.toString(C.ALNUM_BASE).toUpperCase()}/${call}`;
  else {
    affix -= C.WSPR_PREFIXES;
    if (affix >= C.ALNUM_BASE*C.ALNUM_BASE*C.DIGIT_BASE) return null;
    const text = affix < C.ALNUM_BASE*C.ALNUM_BASE ? affix.toString(C.ALNUM_BASE) : Math.floor(affix/C.DIGIT_BASE).toString(C.ALNUM_BASE).padStart(C.WSPR_SUFFIX_2_LEN, '0') + affix % C.DIGIT_BASE;
    full = `${call}/${text.toUpperCase()}`;
  }
  add(full);
  return `${full} ${wsprDbm(r.get(C.WSPR_DBM_BITS))}`;
}
const wsprDbm = n => Math.round(n/C.WSPR_DBM_SCALE);
