// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// worker-browser.js -- start a helper in a browser, from the code of the library itself.
/* global express8jsCode */                // the function of the file for <script> tags
export {startHelper} from './helper.js';

const script = text => `data:text/javascript,${encodeURIComponent(text)}`;

export function createWorker() {
  // the file for <script> tags: the function around the library is its whole code, see rollup.config.js. As a data: address it
  // also works on a page that was opened from a folder.
  if (typeof express8jsCode === 'function') return new Worker(script(`(${express8jsCode})().startHelper(self);`));
  // the module: a worker that imports it again
  const url = URL.createObjectURL(new Blob([`import {startHelper} from ${JSON.stringify(import.meta.url)}; startHelper(self);`], {type: 'text/javascript'}));
  const worker = new Worker(url, {type: 'module'});
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return worker;
}
