// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// The memory: messages that are expected from the slots before are found, and only if they are there.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Decoder, encode, Memory, ParallelDecoder} from '../src/index.js';

const LEVEL = 0.05;                        // of the noise
let seed = 11;
const random = () => (seed = seed*48271 % 2147483647)/2147483647;
const normal = () => Math.sqrt(-2*Math.log(random()))*Math.cos(2*Math.PI*random());

/** a slot of noise with signals: [text, frequency, SNR in dB] */
function slotWith(...signals) {
  const samples = Float32Array.from({length: 180000}, () => LEVEL*normal());
  for (const [text, freq, snr] of signals) {
    const amplitude = LEVEL*Math.sqrt(2*10**(snr/10)*2500/6000);
    encode(text, {freq}).forEach((v, k) => { samples[6000 + k] += amplitude*v; });
  }
  return samples;
}
const STRONG = -5, WEAK = -25.5;           // weak: far too weak for the decoder

/** decodes slots that follow each other; returns for each the texts, those that were expected with a + */
function run(slots, decoder = new Decoder(), memory = new Memory()) {
  return slots.map((samples, i) => decoder.decode(samples, {depth: 2, memory, slot: 100 + i}).map(m => `${m.message}${m.expected ? ' +' : ''}`));
}

test('a station that has faded is found again, and not once it is gone', () => {
  const [first, , third, , fifth] = run([slotWith(['CQ LY1H KO24', 1000, STRONG]), slotWith(), slotWith(['CQ LY1H KO24', 1001, WEAK]), slotWith(), slotWith()]);
  assert.deepEqual([first, third, fifth], [['CQ LY1H KO24'], ['CQ LY1H KO24 +'], []]);
});

test('the next steps of a contact, also with another report and on the frequency of the partner', () => {
  const found = run([slotWith(['CQ LY1H KO24', 1000, STRONG]), slotWith(['LY1H K1ABC FN42', 1500, STRONG]), slotWith(['K1ABC LY1H -13', 1000, WEAK]),
    slotWith(['LY1H K1ABC R-07', 1500, WEAK]), slotWith(['K1ABC LY1H RR73', 1500, WEAK]), slotWith(['LY1H K1ABC R-09', 1500, WEAK])]);
  assert.deepEqual(found, [['CQ LY1H KO24'], ['LY1H K1ABC FN42'], ['K1ABC LY1H -13 +'], ['LY1H K1ABC R-07 +'], ['K1ABC LY1H RR73 +'], ['LY1H K1ABC R-09 +']]);
});

test('another text of the same station is not taken for the expected one', () => {
  const slots = [slotWith(['CQ LY1H KO24', 1000, STRONG]), slotWith(), slotWith(['K9XYZ LY1H -03', 1000, WEAK])];
  assert.deepEqual(run(slots), [['CQ LY1H KO24'], [], []]);
});

test('a call to a station that has just called CQ or ended a contact', () => {
  const found = run([slotWith(['CQ LY1H KO24', 1000, STRONG]), slotWith(['CQ K9XYZ EN61', 1500, STRONG]), slotWith(['K9XYZ LY1H KO24', 1000, WEAK]),
    slotWith(['G4ABC K1ABC RR73', 2000, STRONG]), slotWith(['K1ABC LY1H KO24', 1000, WEAK]), slotWith(), slotWith(['G4ABC LY1H KO24', 1000, WEAK])]);
  assert.deepEqual(found, [['CQ LY1H KO24'], ['CQ K9XYZ EN61'], ['K9XYZ LY1H KO24 +'], ['G4ABC K1ABC RR73'], ['K1ABC LY1H KO24 +'], [], []]);
});

test('the memory can be cleared, needs a slot, and other decodes do not know it', () => {
  const memory = new Memory(), decoder = new Decoder(), strong = slotWith(['CQ LY1H KO24', 1000, STRONG]), weak = slotWith(['CQ LY1H KO24', 1000, WEAK]);
  assert.equal(decoder.decode(strong, {memory, slot: 7})[0].expected, false);
  assert.equal(decoder.decode(weak).length, 0);
  memory.clear();
  assert.equal(decoder.decode(weak, {memory, slot: 9}).length, 0);
  assert.throws(() => decoder.decode(strong, {memory}), RangeError);
});

test('the same with helpers', async () => {
  const slots = [slotWith(['CQ LY1H KO24', 1000, STRONG], ['CQ K1ABC FN42', 1500, STRONG], ['CQ G4ABC IO91', 2000, STRONG]), slotWith(),
    slotWith(['CQ LY1H KO24', 1000, WEAK], ['CQ K1ABC FN42', 1500, WEAK])];
  const one = new Decoder(), many = new ParallelDecoder({workers: 2}), a = new Memory(), b = new Memory();
  for (const [i, samples] of slots.entries()) {
    assert.deepEqual(await many.decode(samples, {memory: b, slot: i}), one.decode(samples, {memory: a, slot: i}));
  }
  many.close();
});
