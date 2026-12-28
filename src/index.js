// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// index.js -- what programs can import in Node.js: all of common.js, the decoder with workers, and PNG files.
import os from 'node:os';
import * as C from './constants.js';
import {ParallelDecoder as Base} from './parallel.js';
import {createWorker} from './worker-node.js';
export * from './common.js';
export {spectrogramPng} from './png.js';

const cores = os.availableParallelism?.() ?? os.cpus().length;           // Node.js 18.3 has only cpus()

export class ParallelDecoder extends Base {
  constructor(options) { super({createWorker, workers: Math.min(cores, C.WORKERS_MAX), ...options}); }
}
