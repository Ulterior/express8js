// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// browser.js -- what programs can import in a browser: all of common.js, and the decoder with workers.
import {ParallelDecoder as Base} from './parallel.js';
import {createWorker} from './worker-browser.js';
export * from './common.js';

export class ParallelDecoder extends Base {
  constructor(options) { super({createWorker, ...options}); }
}
