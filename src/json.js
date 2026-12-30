// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// json.js -- a message as a JSON object on one line, as the decoder program prints it with --json.
import {senderOf} from './country.js';

/** The number with a fixed number of decimals. An exact half goes to the even digit, as in
 * the C version; toFixed() rounds it up. */
export function fixed(x, decimals) {
  const text = x.toFixed(decimals), exact = Math.abs(x).toFixed(20).split('.')[1].slice(decimals);
  if (!/^50*$/.test(exact) || Number(text.at(-1)) % 2 === 0) return text;
  return (x - Math.sign(x)*10**-decimals/2).toFixed(decimals);
}

const object = members => `{${members.map(([name, value]) => `"${name}": ${value}`).join(', ')}}`;

function caller(message, countries) {
  const callsign = senderOf(message);
  if (!callsign) return null;
  const found = countries.find(callsign), members = [['callsign', JSON.stringify(callsign)]];
  if (found) members.push(['country', JSON.stringify(found.country)], ['prefix', JSON.stringify(found.prefix)], ['continent', JSON.stringify(found.continent)],
    ['cq_zone', found.cqZone], ['itu_zone', found.ituZone], ['latitude', fixed(found.latitude, 2)], ['longitude', fixed(found.longitude, 2)],
    ['utc_offset', found.utcOffset], ['wae_only', found.waeOnly]);
  return object(members);
}

/** message: from decode()
 *  about: what else to put in front, for example {file, index}
 *  countries: a Countries, to add who sends the message, or null */
export function messageJson(message, about = {}, countries = null) {
  const members = Object.entries(about).map(([name, value]) => [name, JSON.stringify(value)]), who = countries && caller(message.message, countries);
  members.push(['message', JSON.stringify(message.message)], ['snr', message.snr], ['dt', fixed(message.dt, 1)], ['freq', fixed(message.freq, 1)],
    ['sync', fixed(message.sync, 1)], ['quality', fixed(message.quality, 2)], ['extra_deep', message.extraDeep], ['expected', message.expected]);
  if (who) members.push(['caller', who]);
  return object(members);
}
