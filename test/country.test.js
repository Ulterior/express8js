// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// The country of the station that sends a message.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';
import {Countries, senderOf} from '../src/index.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'latin1').replaceAll('\r', '');
const text = read('../cty.dat'), countries = new Countries(text);

test('the station that sends a message', () => {
  for (const [message, sender] of [['CQ LY1H KO24', 'LY1H'], ['CQ DX LY1H KO24', 'LY1H'], ['CQ 123 LY1H KO24', 'LY1H'], ['LY1H DL1ABC -12', 'DL1ABC'],
    ['<...> I8OHQ +03', 'I8OHQ'], ['OH2BH <PJ4/K1ABC> 73', 'PJ4/K1ABC'], ['K1ABC RR73; W9XYZ <KH1/KH7Z> -08', 'KH1/KH7Z'],
    ['TU; W9XYZ G1ABC R 579 MA', 'G1ABC'], ['K1ABC W9XYZ R 17B EMA', 'W9XYZ'], ['DE LY1H KO24', 'LY1H'],
    ['CQ <...> KO24', null], ['LY1H <...> RR73', null], ['TNX BOB 73 GL', null], ['', null]]) assert.equal(senderOf(message), sender, message);
});

test('the country of a callsign', () => {
  for (const [callsign, country] of [['LY1H', 'Lithuania'], ['LY1H/P', 'Lithuania'], ['KH6/LY1H', 'Hawaii'], ['LY1H/QRP', 'Lithuania'], ['W1MA/1MA', 'United States'],
    ['DL1ABC', 'Fed. Rep. of Germany'], ['UA9ABC', 'Asiatic Russia'], ['UA3ABC', 'European Russia'], ['HL1AB', 'Republic of Korea'], ['IT9ABC', 'Sicily'],
    ['KG4AA', 'Guantanamo Bay'], ['KG4ABC', 'United States'], ['4U1UN', 'United Nations HQ'], ['LY1H/MM', undefined], ['Q1ABC', undefined]]) {
    assert.equal(countries.find(callsign)?.country, country, callsign);
  }
});

test('zones and position, also where a prefix differs from its country', () => {
  const small = new Countries('Somewhere:  15:  29:  EU:   10.50:   20.25:    3.5:  *S1:\n    S1,=S1ABC(7)[8]<-1.5/-30.0>{NA}~-2.0~,S2[50];\n');
  const usual = {country: 'Somewhere', prefix: 'S1', continent: 'EU', cqZone: 15, ituZone: 29, latitude: 10.5, longitude: -20.25, utcOffset: -3.5, waeOnly: true};
  assert.deepEqual(small.find('S1AB'), usual);
  assert.deepEqual(small.find('S2AB'), {...usual, ituZone: 50});
  assert.deepEqual(small.find('S1ABC'), {...usual, continent: 'NA', cqZone: 7, ituZone: 8, latitude: -1.5, longitude: 30, utcOffset: 2});
  assert.throws(() => new Countries('some other text'));
});

test('the file of the pages is up to date', () => {
  assert.ok(vm.runInNewContext(`${read('../browser/cty.js')}; CTY_DAT`) === text, 'run "node tools/cty.mjs"');
});
