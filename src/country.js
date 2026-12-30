// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// country.js -- country, zones and position of a callsign, from the file cty.dat (https://www.country-files.com).
//
// The search is that of WSJT-X and of https://github.com/Ulterior/Callsign-lookup: a callsign that the file lists
// by itself, or else the longest prefix that fits.
import {CTY_CALL_MAX, CTY_CALL_MIN, CTY_FIELDS, CTY_GUANTANAMO, CTY_GUANTANAMO_LENGTHS, CTY_GUANTANAMO_OTHERS, CTY_MARKS, CTY_NO_PREFIX, UNKNOWN_CALL,
  WORD_CQ, WORD_DE, WORD_QRZ, WORD_RR73_NEXT, WORD_TU} from './constants.js';

const NO_PLACE = /\/[AM]M$/;               // on the sea or in the air: in no country
const CALLSIGN = /^(?=.*[0-9])(?=.*[A-Z])[A-Z0-9/]+$/;
const UNKNOWN = UNKNOWN_CALL.slice(1, -1);
const isCallsign = word => word.length >= CTY_CALL_MIN && word.length <= CTY_CALL_MAX && CALLSIGN.test(word);

/** The parts of a callsign that can tell the country, the likely one first: LY1H/P -> LY1H, KH6/LY1H -> KH6 LY1H. The second one is for the case that
 * the first is no prefix after all, as in W1MA/1MA. */
function countryParts(callsign) {
  const slash = callsign.indexOf('/');
  if (slash < 0) return [callsign];
  const left = callsign.slice(0, slash), right = callsign.slice(slash + 1);
  return CTY_NO_PREFIX.test(right) ? [left] : right.length >= left.length ? [left, right] : [right, left];
}

export class Countries {
  #entries = new Map();                    // prefix, or = and a callsign -> {country, marks}

  /** text: the content of cty.dat */
  constructor(text) {
    for (const part of text.split(';')) {
      const fields = part.split(':').map(field => field.trim());
      if (fields.length <= CTY_FIELDS) continue;
      const [name, cqZone, ituZone, continent, latitude, longitude, behind, prefix] = fields, waeOnly = prefix.startsWith('*');
      const country = {country: name, prefix: waeOnly ? prefix.slice(1) : prefix, continent, cqZone: Number.parseInt(cqZone), ituZone: Number.parseInt(ituZone),
        latitude: Number.parseFloat(latitude), longitude: 0 - Number.parseFloat(longitude), utcOffset: 0 - Number.parseFloat(behind), waeOnly};
      for (const field of fields[CTY_FIELDS].split(',')) {
        const entry = field.trim(), end = entry.search(CTY_MARKS), length = end < 0 ? entry.length : end;
        if (length) this.#entries.set(entry.slice(0, length), {country, marks: entry.slice(length)});
      }
    }
    if (!this.#entries.size) throw new Error('not a cty.dat');
  }

  /** What is known about a callsign, or null: {country, prefix, continent, cqZone, ituZone, latitude, longitude, utcOffset, waeOnly}, with
   * latitude north, longitude east, and utcOffset in hours ahead of UTC */
  find(callsign) {
    const entry = callsign.length > CTY_CALL_MAX || NO_PLACE.test(callsign) ? null : this.#entries.get(`=${callsign}`) ?? countryParts(callsign).reduce((found, part) => found ?? this.#byPrefix(part), null);
    if (!entry) return null;
    // the marks behind an entry change some values: (CQ zone) [ITU zone] <latitude/longitude> {continent} ~hours behind UTC~
    const {marks} = entry, found = {...entry.country}, behind = mark => { const at = marks.indexOf(mark); return at < 0 ? null : marks.slice(at + 1); };
    const number = (mark, use) => { const text = behind(mark); if (text !== null) use(Number.parseFloat(text)); };
    number('(', v => { found.cqZone = v; });
    number('[', v => { found.ituZone = v; });
    number('<', v => { found.latitude = v; });
    number('/', v => { found.longitude = 0 - v; });
    number('~', v => { found.utcOffset = 0 - v; });
    found.continent = behind('{')?.slice(0, found.continent.length) ?? found.continent;
    return found;
  }

  #byPrefix(part) {
    // KG4 and two letters is Guantanamo Bay; other KG4 callsigns are in the USA
    if (part.startsWith(CTY_GUANTANAMO) && !CTY_GUANTANAMO_LENGTHS.includes(part.length)) return this.#entries.get(CTY_GUANTANAMO_OTHERS);
    for (let length = part.length; length > 0; length--) {
      const entry = this.#entries.get(part.slice(0, length));
      if (entry) return entry;
    }
    return null;
  }
}

/** The callsign of the station that sends a message, or null if it is unknown. It is the second one, or the first after CQ. */
export function senderOf(message) {
  const words = message.replace(/[<>]/g, '').split(' ').filter(word => word), word = i => words[i] ?? '';
  let sender = '';
  if (word(1) === WORD_RR73_NEXT) sender = word(3);        // K1ABC RR73; W9XYZ <KH1/KH7Z> -08: one station answers two
  else {
    if (word(0) === WORD_TU) words.shift();
    if (word(0) === WORD_CQ) sender = word(1) === UNKNOWN || isCallsign(word(1)) ? word(1) : word(2);
    else if ([WORD_DE, WORD_QRZ, UNKNOWN].includes(word(0)) || isCallsign(word(0))) sender = word(1);
  }
  return isCallsign(sender) ? sender : null;
}
