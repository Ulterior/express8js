// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// worker-node.js -- start a helper in Node.js. It imports the file that this code is in, so that one has to export startHelper.
import {Worker} from 'node:worker_threads';
export {startHelper} from './helper.js';

const CODE = `const {parentPort, workerData} = require('node:worker_threads');
import(workerData).then(library => (library.startHelper ?? library.default.startHelper)(parentPort));`;

export const createWorker = () => new Worker(CODE, {eval: true, workerData: import.meta.url});
