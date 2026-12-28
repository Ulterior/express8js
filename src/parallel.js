// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// parallel.js -- a decoder that shares the work with helpers in workers.
//
// All candidates of a pass see the same audio and do not depend on each other, so the helpers decode them. Search and
// subtraction stay here. The results are used in the order of the candidates, so the messages are the same as with Decoder,
// with any number of helpers.
import * as C from './constants.js';
import {Decoder} from './decoder.js';
import {decodeCandidates} from './helper.js';

export class ParallelDecoder {
  #decoder; #create; #size; #workers = []; #passes = 0;
  #last = Promise.resolve();               // the recording that was given last
  #failed = null;                          // tells the pass that waits for the helpers that they have failed

  /** calls: see Decoder; workers: number of helpers, 0 for none; createWorker: a function that starts one */
  constructor({calls, workers = Math.min(globalThis.navigator?.hardwareConcurrency ?? C.WORKERS_MAX, C.WORKERS_MAX), createWorker} = {}) {
    if (!Number.isInteger(workers) || workers < 0) throw new RangeError(`workers must be 0 or more, not ${workers}`);
    this.#decoder = new Decoder(calls);
    this.#create = createWorker;
    this.#size = workers;
  }

  get calls() { return this.#decoder.calls; }
  get sync() { return this.#decoder.sync; }
  /** helpers in use: none before the first recording, after close(), and if workers are not possible here */
  get workers() { return this.#workers.length; }

  /** Like decode() of Decoder, but returns a promise. Recordings are decoded one after the other. */
  decode(samples, options) {
    const result = this.#last.then(() => this.#decode(samples, options));
    this.#last = result.catch(() => {});
    return result;
  }

  /** Ends the helpers. The next recording starts them again. */
  close() {
    for (const worker of this.#workers) worker.terminate();
    this.#workers = [];
    this.#failed?.();
  }

  async #decode(samples, options) {
    const steps = this.#decoder.steps(samples, options);
    let step = steps.next();
    if (!step.done) this.#start();
    while (!step.done) step = steps.next(await this.#share(step.value));
    return step.value;
  }

  #start() {
    if (this.#workers.length) return;
    try {
      while (this.#workers.length < this.#size) this.#workers.push(this.#create());
    } catch {                              // not possible here, for example because of the rules of the page
      this.#giveUp();
    }
    for (const worker of this.#workers) {
      if (worker.on) worker.on('error', () => this.#giveUp());
      else worker.onerror = event => { event.preventDefault?.(); this.#giveUp(); };
    }
  }

  /** goes on without helpers */
  #giveUp() {
    this.#size = 0;
    this.close();
  }

  /** the results of the candidates in list */
  async #share({spectrum, list, context}) {
    const results = Array(list.length), {calls, ...shared} = context, workers = this.#workers, id = ++this.#passes;
    if (workers.length && list.length > 1) {
      const size = Math.min(Math.ceil(list.length/(workers.length*C.BATCHES_MIN)), C.BATCH_MAX);
      let next = 0, left = list.length;
      const give = worker => {
        if (next < list.length) worker.postMessage({id, first: next, list: list.slice(next, next + size)});
        next += size;
      };
      await new Promise(resolve => {
        this.#failed = resolve;
        for (const worker of workers) {
          const take = message => {
            if (message.id !== id) return;
            message.results.forEach((result, i) => { results[message.first + i] = result; });
            left -= message.results.length;
            if (left) give(worker); else resolve();
          };
          if (worker.on) { worker.removeAllListeners('message').on('message', take); worker.ref(); }      // Node.js
          else worker.onmessage = ({data}) => take(data);
          worker.postMessage({id, spectrum, context: shared});
          for (let i = 0; i < C.BATCHES_AHEAD; i++) give(worker);        // one to do while the next one is on its way
        }
      });
      this.#failed = null;
      for (const worker of workers) worker.unref?.();                    // an idle helper does not keep the program running
      if (!left) return results;
    }
    const missing = list.map((_, i) => i).filter(i => !results[i]);
    decodeCandidates(spectrum, missing.map(i => list[i]), context).forEach((result, k) => { results[missing[k]] = result; });
    return results;
  }
}
