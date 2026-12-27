// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// cty.mjs -- makes browser/cty.js from cty.dat, the country file of Jim Reisert AD1C. A page that is opened from a folder
// may not read other files, but it may load scripts.
import {readFileSync, writeFileSync} from 'node:fs';

const at = path => new URL(path, import.meta.url);
writeFileSync(at('../browser/cty.js'), `// Part of express8js; credits: see NOTICE.
// cty.js -- cty.dat by Jim Reisert AD1C, https://www.country-files.com, for the pages. Made by tools/cty.mjs.
//
// Copyright (C) 1994- Jim Reisert AD1C
'use strict';

const CTY_DAT = ${JSON.stringify(readFileSync(at('../cty.dat'), 'latin1').replaceAll('\r', '')).replaceAll('\\n', '\\n\\\n')};
`);
