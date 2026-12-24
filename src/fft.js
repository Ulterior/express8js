// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// fft.js -- complex FFTs of any length that has no prime factors but 2, 3 and 5.
//
// Stockham's method: each pass combines groups of 4, 2, 3 or 5 values and writes them in
// their final order to another buffer, so there is no reordering step. For a pass over
// blocks of length n with radix p, m = n/p and stride s:
//
//     y[k + s(p q + j)] = w^(q j) * sum over i of x[k + s(q + m i)] e^(-2 pi i j/p)
//     w = e^(-2 pi i/n),  q = 0..m-1,  k = 0..s-1
import {TWO_PI} from './constants.js';

const SQRT3_2 = Math.sqrt(3)/2;
const C1 = Math.cos(TWO_PI/5), C2 = Math.cos(2*TWO_PI/5), S1 = Math.sin(TWO_PI/5), S2 = Math.sin(2*TWO_PI/5);

function pass2(m, s, xr, xi, yr, yi, wr, wi) {
  for (let q = 0; q < m; q++) {
    const cr = wr[q], ci = wi[q];
    for (let a = s*q, b = a + s*m, o = 2*s*q, end = a + s; a < end; a++, b++, o++) {
      const ar = xr[a], ai = xi[a], br = xr[b], bi = xi[b], dr = ar - br, di = ai - bi;
      yr[o] = ar + br; yi[o] = ai + bi;
      yr[o + s] = dr*cr - di*ci; yi[o + s] = dr*ci + di*cr;
    }
  }
}

function pass3(m, s, xr, xi, yr, yi, wr, wi) {
  for (let q = 0; q < m; q++) {
    const c1 = wr[2*q], d1 = wi[2*q], c2 = wr[2*q + 1], d2 = wi[2*q + 1];
    for (let a = s*q, o = 3*s*q, end = a + s; a < end; a++, o++) {
      const b = a + s*m, c = b + s*m, ar = xr[a], ai = xi[a];
      const tr = xr[b] + xr[c], ti = xi[b] + xi[c], ur = SQRT3_2*(xr[b] - xr[c]), ui = SQRT3_2*(xi[b] - xi[c]);
      const mr = ar - 0.5*tr, mi = ai - 0.5*ti;
      const pr = mr + ui, pi = mi - ur, qr = mr - ui, qi = mi + ur;
      yr[o] = ar + tr; yi[o] = ai + ti;
      yr[o + s] = pr*c1 - pi*d1; yi[o + s] = pr*d1 + pi*c1;
      yr[o + 2*s] = qr*c2 - qi*d2; yi[o + 2*s] = qr*d2 + qi*c2;
    }
  }
}

function pass4(m, s, xr, xi, yr, yi, wr, wi) {
  const sm = s*m, s2 = 2*s, s3 = 3*s;
  for (let q = 0, t = 0; q < m; q++, t += 3) {
    const c1 = wr[t], d1 = wi[t], c2 = wr[t + 1], d2 = wi[t + 1], c3 = wr[t + 2], d3 = wi[t + 2];
    for (let a = s*q, o = 4*s*q, end = a + s; a < end; a++, o++) {
      const b = a + sm, c = b + sm, d = c + sm;
      const ar = xr[a], ai = xi[a], br = xr[b], bi = xi[b], cr = xr[c], ci = xi[c], dr = xr[d], di = xi[d];
      const er = ar + cr, ei = ai + ci, fr = ar - cr, fi = ai - ci, gr = br + dr, gi = bi + di, hr = bi - di, hi = dr - br;
      const pr = fr + hr, pi = fi + hi, qr = er - gr, qi = ei - gi, rr = fr - hr, ri = fi - hi;
      yr[o] = er + gr; yi[o] = ei + gi;
      yr[o + s] = pr*c1 - pi*d1; yi[o + s] = pr*d1 + pi*c1;
      yr[o + s2] = qr*c2 - qi*d2; yi[o + s2] = qr*d2 + qi*c2;
      yr[o + s3] = rr*c3 - ri*d3; yi[o + s3] = rr*d3 + ri*c3;
    }
  }
}

/** The first pass (s = 1), for an input that is 0 except for its first head and its last
 * tail values. Most groups of 4 then have only one or two values. */
function firstPass4(m, xr, xi, yr, yi, wr, wi, head, tail) {
  const m2 = 2*m, m3 = 3*m, size = 4*m;
  for (let q = 0, t = 0, o = 0; q < m; q++, t += 3, o += 4) {
    const c1 = wr[t], d1 = wi[t], c2 = wr[t + 1], d2 = wi[t + 1], c3 = wr[t + 2], d3 = wi[t + 2];
    const ar = xr[q], ai = xi[q];
    let pr = ar, pi = ai, qr = ar, qi = ai, rr = ar, ri = ai, sr = ar, si = ai;
    if (q + m < head) {
      const br = xr[q + m], bi = xi[q + m];
      sr += br; si += bi; pr += bi; pi -= br; qr -= br; qi -= bi; rr -= bi; ri += br;
    }
    if (q + m2 < head || q + m2 >= size - tail) {
      const cr = xr[q + m2], ci = xi[q + m2];
      sr += cr; si += ci; pr -= cr; pi -= ci; qr += cr; qi += ci; rr -= cr; ri -= ci;
    }
    if (q + m3 < head || q + m3 >= size - tail) {
      const dr = xr[q + m3], di = xi[q + m3];
      sr += dr; si += di; pr -= di; pi += dr; qr -= dr; qi -= di; rr += di; ri -= dr;
    }
    yr[o] = sr; yi[o] = si;
    yr[o + 1] = pr*c1 - pi*d1; yi[o + 1] = pr*d1 + pi*c1;
    yr[o + 2] = qr*c2 - qi*d2; yi[o + 2] = qr*d2 + qi*c2;
    yr[o + 3] = rr*c3 - ri*d3; yi[o + 3] = rr*d3 + ri*c3;
  }
}

function pass5(m, s, xr, xi, yr, yi, wr, wi) {
  for (let q = 0, t = 0; q < m; q++, t += 4) {
    const w1 = wr[t], v1 = wi[t], w2 = wr[t + 1], v2 = wi[t + 1], w3 = wr[t + 2], v3 = wi[t + 2], w4 = wr[t + 3], v4 = wi[t + 3];
    for (let a = s*q, o = 5*s*q, end = a + s; a < end; a++, o++) {
      const b = a + s*m, c = b + s*m, d = c + s*m, e = d + s*m, ar = xr[a], ai = xi[a];
      const pr = xr[b] + xr[e], pi = xi[b] + xi[e], qr = xr[c] + xr[d], qi = xi[c] + xi[d];
      const rr = xr[b] - xr[e], ri = xi[b] - xi[e], sr = xr[c] - xr[d], si = xi[c] - xi[d];
      const fr = ar + C1*pr + C2*qr, fi = ai + C1*pi + C2*qi, gr = ar + C2*pr + C1*qr, gi = ai + C2*pi + C1*qi;
      const hr = S1*ri + S2*si, hi = -(S1*rr + S2*sr), kr = S2*ri - S1*si, ki = -(S2*rr - S1*sr);
      const r1 = fr + hr, i1 = fi + hi, r4 = fr - hr, i4 = fi - hi, r2 = gr + kr, i2 = gi + ki, r3 = gr - kr, i3 = gi - ki;
      yr[o] = ar + pr + qr; yi[o] = ai + pi + qi;
      yr[o + s] = r1*w1 - i1*v1; yi[o + s] = r1*v1 + i1*w1;
      yr[o + 2*s] = r2*w2 - i2*v2; yi[o + 2*s] = r2*v2 + i2*w2;
      yr[o + 3*s] = r3*w3 - i3*v3; yi[o + 3*s] = r3*v3 + i3*w3;
      yr[o + 4*s] = r4*w4 - i4*v4; yi[o + 4*s] = r4*v4 + i4*w4;
    }
  }
}

const PASSES = {2: pass2, 3: pass3, 4: pass4, 5: pass5};

export class FFT {
  #passes = []; #scratchR; #scratchI;

  constructor(size) {
    this.size = size;
    /** the input goes here, and it is overwritten */
    this.inR = new Float64Array(size);
    this.inI = new Float64Array(size);
    this.#scratchR = new Float64Array(size);
    this.#scratchI = new Float64Array(size);
    /** where the result of the last run is: the input buffers or two others */
    this.outR = this.inR;
    this.outI = this.inI;
    if (size % 4) throw new RangeError(`no FFT of length ${size}`);
    for (let n = size, s = 1; n > 1;) {
      const p = [4, 5, 3, 2].find(radix => n % radix === 0);
      if (!p) throw new RangeError(`no FFT of length ${size}`);
      const m = n/p, wr = new Float64Array(m*(p - 1)), wi = new Float64Array(m*(p - 1));
      for (let q = 0; q < m; q++) {
        for (let j = 1; j < p; j++) {
          wr[q*(p - 1) + j - 1] = Math.cos(TWO_PI*q*j/n);
          wi[q*(p - 1) + j - 1] = -Math.sin(TWO_PI*q*j/n);
        }
      }
      this.#passes.push({run: PASSES[p], m, s, wr, wi});
      n = m;
      s *= p;
    }
  }

  /** Transforms inR, inI into outR, outI. Only the first head and the last tail (at most
   * a half) of the values are used; the others count as 0. */
  run(head = this.size, tail = 0) {
    let xr = this.inR, xi = this.inI, yr = this.#scratchR, yi = this.#scratchI;
    for (const pass of this.#passes) {
      if (pass.s === 1) firstPass4(pass.m, xr, xi, yr, yi, pass.wr, pass.wi, head, tail);
      else pass.run(pass.m, pass.s, xr, xi, yr, yi, pass.wr, pass.wi);
      let t = xr; xr = yr; yr = t;
      t = xi; xi = yi; yi = t;
    }
    this.outR = xr;
    this.outI = xi;
  }
}

/** Power spectrum of real samples: |X(k)|^2, k = 1 ... n, of 2M samples, from one
 * complex FFT of length M with the even samples as real and the odd ones as imaginary
 * parts:
 *     X(k) = 1/2 [Z(k) + Z*(M-k)] - i/2 e^(-2 pi i k/2M) [Z(k) - Z*(M-k)] */
export class PowerSpectrum {
  #fft; #wr; #wi; #half;

  constructor(samples) {
    const half = samples/2;
    this.#half = half;
    this.#fft = new FFT(half);
    this.#wr = Float64Array.from({length: half + 1}, (_, k) => Math.cos(TWO_PI*k/samples));
    this.#wi = Float64Array.from({length: half + 1}, (_, k) => -Math.sin(TWO_PI*k/samples));
  }

  /** input: samples from x[at], times window (or 1 if null); only the first count are used */
  run(x, at, count, window, out, outAt, n, scale) {
    const fft = this.#fft, half = this.#half, re = fft.inR, im = fft.inI, wr = this.#wr, wi = this.#wi;
    if (window) for (let i = 0, j = 0; j < count; i++, j += 2) { re[i] = x[at + j]*window[j]; im[i] = x[at + j + 1]*window[j + 1]; }
    else for (let i = 0, j = at; j < at + count; i++, j += 2) { re[i] = x[j]; im[i] = x[j + 1]; }
    fft.run(count/2);
    const zr = fft.outR, zi = fft.outI, quarter = 0.25*scale;
    for (let k = 1; k < half && k <= n; k++) {
      const ar = zr[k], ai = zi[k], br = zr[half - k], bi = zi[half - k];
      const er = ar + br, ei = ai - bi, dr = ai + bi, di = br - ar, c = wr[k], s = wi[k];
      const xr = er + c*dr - s*di, xi = ei + c*di + s*dr;
      out[outAt + k - 1] = (xr*xr + xi*xi)*quarter;
    }
    if (n >= half) out[outAt + half - 1] = (zr[0] - zi[0])**2*scale;
  }

  /** power of bin 0 of the last run, not scaled */
  get zero() { return (this.#fft.outR[0] + this.#fft.outI[0])**2; }
}
