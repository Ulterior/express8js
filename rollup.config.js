// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// rollup.config.js -- makes the files in dist, and browser/express8js.js for the pages. Each
// file holds all the code it needs, and each one in dist also comes minified, as .min.
import {copyFileSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {minify} from 'terser';

const at = path => fileURLToPath(new URL(path, import.meta.url));
const {version} = JSON.parse(readFileSync(at('package.json')));
const ABOUT = `/*! express8js ${version}, FT8 decoder and encoder. Copyright (C) 2026 Leo, LY1H. License: GPL-3.0-only.
 * Source code, license and credits: https://github.com/Ulterior/express8js */`;

const script = {                           // for <script> tags
  format: 'iife', name: 'library',
  // createExpress8js is the function that makes the library: its source text is enough to start
  // the library in a worker, without a second file. express8jsCode is the same inside, for src/worker-browser.js.
  banner: `${ABOUT}\nvar createExpress8js = function express8jsCode() {`,
  footer: 'return library; };\nvar express8js = createExpress8js();'
};
const FILES = [                            // the file it starts from, the file it makes, and the form
  ['src/browser.js', 'express8js.js', script],
  ['src/browser.js', 'express8js.browser.mjs', {format: 'es', banner: ABOUT}],
  ['src/index.js', 'express8js.mjs', {format: 'es', banner: ABOUT}],
  ['src/index.js', 'express8js.cjs', {format: 'cjs', banner: ABOUT}],
  ['bin/decode.js', 'express8js-decode.mjs', {format: 'es', banner: ABOUT}],
  ['bin/encode.js', 'express8js-encode.mjs', {format: 'es', banner: ABOUT}]
];

const small = {
  name: 'small',
  renderChunk: async (code, chunk, {format}) => ({map: null, code: (await minify(code, {module: format === 'es', toplevel: format === 'cjs'})).code + '\n'})
};
const types = {
  name: 'types',
  writeBundle() { for (const end of ['mts', 'cts']) copyFileSync(at('src/index.d.ts'), at(`dist/express8js.d.${end}`)); }
};

export default FILES.map(([from, to, form]) => ({
  input: at(from),
  external: /^node:/,
  plugins: to === 'express8js.mjs' ? [types] : [],
  output: [
    {...form, file: at(`dist/${to}`)},
    {...form, file: at(`dist/${to.replace(/(\.[cm]?js)$/, '.min$1')}`), plugins: [small]},
    ...form === script ? [{...form, file: at('browser/express8js.js')}] : []
  ]
}));
