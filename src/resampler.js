// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// resampler.js -- change the sample rate of audio that arrives in pieces.
//
// Each output sample is a weighted sum of the input samples around its time, with a sinc
// function in a Kaiser window as weights. That also removes the frequencies that the lower of
// the two rates cannot carry. The times repeat, so all weights are computed once.
import {BESSEL_PRECISION, RESAMPLE_BETA, RESAMPLE_CROSSINGS, SAMPLE_RATE} from './constants.js';

const gcd = (a, b) => b ? gcd(b, a % b) : a;
/** modified Bessel function of order 0 */
function bessel(x) {
  let sum = 1;
  for (let k = 1, term = 1; term > BESSEL_PRECISION*sum; k++) sum += term *= (x/2/k)**2;
  return sum;
}
const sinc = x => x ? Math.sin(Math.PI*x)/(Math.PI*x) : 1;

export class Resampler {
  #up; #down; #half; #weights;             // the output rate is up/down of the input rate
  #left; #skipped; #count = 0;             // input still needed, input dropped, output samples made

  constructor(from, to = SAMPLE_RATE) {
    if (!(Number.isInteger(from) && from > 0 && Number.isInteger(to) && to > 0)) throw new RangeError(`cannot convert ${from} to ${to} Hz`);
    const common = gcd(from, to), lower = Math.min(from, to)/from;        // lower rate, relative to the input
    this.#up = to/common;
    this.#down = from/common;
    this.#half = Math.ceil(RESAMPLE_CROSSINGS/lower);
    this.#weights = Array.from({length: this.#up}, (_, phase) => {
      const weights = Float64Array.from({length: 2*this.#half}, (_, i) => {
        const x = i - this.#half + 1 - phase/this.#up, edge = x/this.#half;
        return Math.abs(edge) >= 1 ? 0 : sinc(x*lower)*bessel(RESAMPLE_BETA*Math.sqrt(1 - edge*edge));
      });
      const sum = weights.reduce((a, b) => a + b);
      return weights.map(w => w/sum);
    });
    this.#left = new Float32Array(this.#half - 1);         // silence before the first sample
    this.#skipped = 1 - this.#half;
  }

  /** The output for the next piece of input. Output sample n belongs to the time n/to; it comes
   * as soon as the few input samples after it are there. */
  process(input) {
    const x = new Float32Array(this.#left.length + input.length), half = this.#half, out = [];
    x.set(this.#left);
    x.set(input, this.#left.length);
    for (;; this.#count++) {
      const position = this.#count*this.#down, start = Math.floor(position/this.#up) - half + 1 - this.#skipped;
      if (start + 2*half > x.length) {
        const used = Math.min(start, x.length);
        this.#left = x.slice(used);
        this.#skipped += used;
        return Float32Array.from(out);
      }
      const weights = this.#weights[position % this.#up];
      let sum = 0;
      for (let i = 0; i < weights.length; i++) sum += weights[i]*x[start + i];
      out.push(sum);
    }
  }
}

/** a whole recording at another sample rate */
export function resample(samples, from, to = SAMPLE_RATE) {
  const resampler = new Resampler(from, to), out = new Float32Array(Math.round(samples.length*to/from));
  const padded = new Float32Array(samples.length + Math.ceil(2*(RESAMPLE_CROSSINGS + 1)*Math.max(from/to, 1)));
  padded.set(samples);
  out.set(resampler.process(padded).subarray(0, out.length));
  return out;
}
