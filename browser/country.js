// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// country.js -- the country of the station that sends a message. The search works like the one of WSJT-X and of
// https://github.com/Ulterior/Callsign-lookup; country_list.js has the prefixes.
'use strict';

const NO_PLACE = /\/[AM]M$/;               // on the sea or in the air: in no country
const NOT_A_PREFIX = /^([0-9AMPQR]|QRPP*|F[DF]|[AM]M|L[HT]|LGT)$/;       // after a slash: says nothing about the country
const CALLSIGN = /^(?=.*\d)(?=.*[A-Z])[A-Z0-9/]{3,}$/;
const GUANTANAMO = 'KG4', GUANTANAMO_LENGTHS = [3, 5];                   // KG4 and two letters; other KG4 calls are in the USA
const CQ = 'CQ', FIRST_WORDS = ['DE', 'QRZ'], UNKNOWN = '...', THANKS = 'TU;', FOX = /^\S+ RR73; \S+ (\S+)/;

/** text: a line for each country, "name: prefix prefix =callsign" */
function parseCountryList(text) {
  const prefixes = new Map(), callsigns = new Map();
  for (const line of text.trim().split('\n')) {
    const [name, entries] = line.split(': ');
    for (const entry of entries.split(' ')) {
      if (entry.startsWith('=')) callsigns.set(entry.slice(1), name);
      else prefixes.set(entry, name);
    }
  }
  return {prefixes, callsigns};
}

/** The part of a callsign that tells the country: LY1H/P -> LY1H, KH6/LY1H -> KH6 */
function countryPart(callsign) {
  const slash = callsign.indexOf('/');
  if (slash < 0) return callsign;
  const left = callsign.slice(0, slash), right = callsign.slice(slash + 1);
  return right.length >= left.length || NOT_A_PREFIX.test(right) ? left : right;
}

/** the country of a callsign, or '' */
function findCountry({prefixes, callsigns}, callsign) {
  if (NO_PLACE.test(callsign)) return '';
  if (callsigns.has(callsign)) return callsigns.get(callsign);
  const part = countryPart(callsign);
  if (part.startsWith(GUANTANAMO) && !GUANTANAMO_LENGTHS.includes(part.length)) return prefixes.get('K');
  for (let length = part.length; length > 0; length--) {
    const name = prefixes.get(part.slice(0, length));
    if (name) return name;
  }
  return '';
}

/** The callsign of the station that sends a message, or ''. It is the second one of a message, or the first one after CQ. */
function senderOf(message) {
  const plain = message.replace(/[<>]/g, ''), fox = FOX.exec(plain), words = plain.split(/\s+/);
  const isCallsign = word => CALLSIGN.test(word ?? '');
  if (fox) return isCallsign(fox[1]) ? fox[1] : '';
  if (words[0] === THANKS) words.shift();
  if (words[0] === CQ) return words[1] === UNKNOWN ? '' : words.slice(1, 3).find(isCallsign) ?? '';
  const known = FIRST_WORDS.includes(words[0]) || words[0] === UNKNOWN || isCallsign(words[0]);
  return known && isCallsign(words[1]) ? words[1] : '';
}
