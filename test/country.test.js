// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// The country of the station that sends a message, as the browser pages show it.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const context = vm.createContext({});
for (const file of ['country_list.js', 'country.js']) vm.runInContext(readFileSync(new URL(`../browser/${file}`, import.meta.url), 'utf8'), context);
const {parseCountryList, findCountry, senderOf, list} = vm.runInContext('({parseCountryList, findCountry, senderOf, list: COUNTRY_LIST})', context);
const countries = parseCountryList(list);

test('the station that sends a message', () => {
  for (const [message, sender] of [['CQ LY1H KO24', 'LY1H'], ['CQ DX LY1H KO24', 'LY1H'], ['CQ 123 LY1H KO24', 'LY1H'], ['LY1H DL1ABC -12', 'DL1ABC'],
    ['<...> I8OHQ +03', 'I8OHQ'], ['OH2BH <PJ4/K1ABC> 73', 'PJ4/K1ABC'], ['K1ABC RR73; W9XYZ <KH1/KH7Z> -08', 'KH1/KH7Z'],
    ['TU; W9XYZ G1ABC R 579 MA', 'G1ABC'], ['K1ABC W9XYZ R 17B EMA', 'W9XYZ'], ['DE LY1H KO24', 'LY1H'],
    ['CQ <...> KO24', ''], ['LY1H <...> RR73', ''], ['TNX BOB 73 GL', '']]) assert.equal(senderOf(message), sender, message);
});

test('the country of a callsign', () => {
  for (const [callsign, country] of [['LY1H', 'Lithuania'], ['LY1H/P', 'Lithuania'], ['KH6/LY1H', 'Hawaii'], ['LY1H/QRP', 'Lithuania'],
    ['DL1ABC', 'Germany'], ['UA9ABC', 'Asiatic Russia'], ['UA3ABC', 'European Russia'], ['HL1AB', 'South Korea'], ['IT9ABC', 'Sicily'],
    ['KG4AA', 'Guantanamo Bay'], ['KG4ABC', 'United States'], ['4U1UN', 'United Nations HQ'], ['LY1H/MM', ''], ['Q1ABC', '']]) {
    assert.equal(findCountry(countries, callsign), country, callsign);
  }
});
