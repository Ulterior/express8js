// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// country_list.mjs -- makes browser/country_list.js from a cty.dat, the country file of Jim Reisert AD1C:
//   node tools/country_list.mjs cty.dat
// Entries that do not change the country are left out: most of the file is about zones, which the pages do not show.
import {readFileSync, writeFileSync} from 'node:fs';
import vm from 'node:vm';

const TARGET = new URL('../browser/country_list.js', import.meta.url);
const NAME_FIELD = 0, PREFIX_FIELD = 8;
const NAMES = {                            // where cty.dat shortens a name or has an unusual one
  'Sov Mil Order of Malta': 'Sovereign Military Order of Malta', 'Vienna Intl Ctr': 'Vienna International Centre',
  'Timor - Leste': 'Timor-Leste', 'Dem. Rep. of the Congo': 'Democratic Republic of the Congo', 'Fed. Rep. of Germany': 'Germany',
  'Republic of Korea': 'South Korea', 'DPR of Korea': 'North Korea', 'Slovak Republic': 'Slovakia', 'Kingdom of Eswatini': 'Eswatini',
  'Republic of Kosovo': 'Kosovo', 'Republic of South Sudan': 'South Sudan', 'Amsterdam & St. Paul Is.': 'Amsterdam & St. Paul Islands',
  'Andaman & Nicobar Is.': 'Andaman & Nicobar Islands', 'N.Z. Subantarctic Is.': 'New Zealand Subantarctic Islands',
  'Pr. Edward & Marion Is.': 'Prince Edward & Marion Islands'
};

const {findCountry} = vm.runInNewContext(`${readFileSync(new URL('../browser/country.js', import.meta.url), 'utf8')}; ({findCountry})`);
const text = readFileSync(process.argv[2], 'utf8'), prefixes = new Map(), callsigns = new Map(), names = [];
for (const part of text.split(';')) {
  const fields = part.split(':');
  if (fields.length <= PREFIX_FIELD) continue;
  const name = NAMES[fields[NAME_FIELD].trim()] ?? fields[NAME_FIELD].trim();
  names.push(name);
  for (const field of fields[PREFIX_FIELD].split(',')) {
    const entry = field.trim().replace(/[([<{~].*/, '');                 // without the zones, the place and the time
    if (entry.startsWith('=VER')) continue;                             // the version of the file
    if (entry.startsWith('=')) callsigns.set(entry.slice(1), name);
    else prefixes.set(entry, name);
  }
}

const NONE = new Map(), lines = new Map(names.map(name => [name, []]));
for (const [prefix, name] of prefixes) {
  let length = prefix.length - 1;
  while (length > 0 && !prefixes.has(prefix.slice(0, length))) length--;
  if (prefixes.get(prefix.slice(0, length)) !== name) lines.get(name).push(prefix);
}
for (const [callsign, name] of callsigns) {
  if (findCountry({prefixes, callsigns: NONE}, callsign) !== name) lines.get(name).push(`=${callsign}`);
}

const version = /=VER(\d{4})(\d\d)(\d\d)/.exec(text)?.slice(1).join('-') ?? 'unknown';
const list = [...lines].filter(([, entries]) => entries.length).map(([name, entries]) => `${name}: ${entries.join(' ')}`);
writeFileSync(TARGET, `// Part of express8js; credits: see NOTICE.
// country_list.js -- the prefixes and the special callsigns of each country, from cty.dat by Jim Reisert AD1C,
// https://www.country-files.com, version of ${version}. Made by tools/country_list.mjs.
//
// Copyright (C) 1994- Jim Reisert AD1C
'use strict';

const COUNTRY_LIST = \`
${list.join('\n')}
\`;
`);
console.log(`${version}: ${list.length} countries, ${prefixes.size} prefixes and ${callsigns.size} callsigns in cty.dat, `
  + `${list.join(' ').split(' ').length} words written`);
