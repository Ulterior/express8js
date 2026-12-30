// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// Every form of FT8 message through the encoder and back.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Callsigns, decode, encode, MessageError, messageTones} from '../src/index.js';
import {pack, rareKind, unpack} from '../src/message.js';

const MESSAGES = `CQ K1ABC FN42|K1ABC W9XYZ EN37|W9XYZ K1ABC -11|K1ABC W9XYZ R-09|W9XYZ K1ABC RRR|K1ABC W9XYZ 73|K1ABC W9XYZ RR73
K1ABC W9XYZ|K1ABC W9XYZ -35|K1ABC W9XYZ +49|CQ DX K1ABC FN42|CQ 145 K1ABC FN42|CQ TEST K1ABC/R FN42|W9XYZ K1ABC/R R FN42
CQ G4ABC/P IO91|PA9XYZ G4ABC/P RR73|QRZ K1ABC FN42|DE K1ABC FN42
K1ABC RR73; W9XYZ <KH1/KH7Z> -08|K1ABC W9XYZ 6A WI|W9XYZ K1ABC R 2B EMA|W9XYZ K1ABC 17B EMA|W9XYZ K1ABC R 32F DX
K1ABC W9XYZ 579 WI|W9XYZ K1ABC R 589 MA|KA1ABC G3AAA 529 0013|TU; KA0DEF K1ABC R 569 MA|TU; G3AAA K1ABC R 559 X27
<PA9XYZ> <G4ABC/P> 590003 IO91NP|<G4ABC/P> <PA9XYZ> R 570007 JO22DB
CQ PJ4/K1ABC|PJ4/K1ABC <W9XYZ>|W9XYZ <PJ4/K1ABC> -11|<W9XYZ> PJ4/K1ABC RRR|PJ4/K1ABC <W9XYZ> 73|<W9XYZ> YW18FIFA RR73|<W9XYZ> KA1ABC/7
K1ABC FN42 37|PJ4/K1ABC 37|K1ABC/VE3 37|KA1ABC/VEX 37|K1ABC/W12 30|123456789ABCDEF012|TNX BOB 73 GL|A|CQ FOO BAR`.split(/[|\n]/);

test('every form of message', () => {
  for (const message of MESSAGES) assert.equal(messageTones(message).length, 79, message);
});

test('messages through the air', () => {
  for (const [i, message] of ['CQ LY1H KO24', 'W9XYZ K1ABC R 2B EMA', 'PJ4/K1ABC <W9XYZ> 73', '123456789ABCDEF012'].entries()) {
    const samples = new Float32Array(180000), freq = 600 + 700*i;
    samples.set(encode(message, {freq}), 6000 + 1200*i);
    const [found] = decode(samples, {depth: 1});
    assert.equal(found.message.replace('<...>', '<W9XYZ>'), message);
    assert.ok(Math.abs(found.freq - freq) <= 0.5 && Math.abs(found.dt - i/10) <= 0.01, JSON.stringify(found));
  }
});

test('messages that FT8 cannot send', () => {
  for (const message of ['', 'HELLO WORLD THIS IS LY1H', 'K1ABC W9XYZ -05 73', 'FFFFFFFFFFFFFFFFFF', 'CQ ĄČĘ', 'K1ABC W9XYZ 2Z EMA']) {
    assert.throws(() => messageTones(message), MessageError, message);
  }
  assert.equal(messageTones(' cq  g0abc io91 ').length, 79);
});

test('the callsign table survives saving', () => {
  const calls = new Callsigns(), copy = new Callsigns();
  for (const call of ['K1ABC', '<PJ4/W9XYZ>', 'LY1H', '<...>', 'K1ABC']) calls.add(call);
  assert.equal(calls.size, 3);
  assert.equal(copy.load(calls.toString()), 9);
  assert.equal(copy.toString(), calls.toString());
  assert.equal(copy.load('nonsense\n22 5\n22 5 K1ABC\r\n10 99999 X1X\n'), 1);
  assert.equal(copy.find(5, 22), '<K1ABC>');
});

test('kinds of message that are rare on the air, but not among random bits', () => {
  const rare = message => rareKind(pack(message, new Callsigns()));
  for (const message of ['TH0UGZ KL0KTJ/R KC39', 'K1ABC/R W9XYZ -05', 'G4ABC/P PA9XYZ/P IO91', 'K1ABC W9XYZ R EN37', 'K1ABC W9XYZ 579 WI', 'K1ABC W9XYZ 6A WI',
    '<PA3XYZ> <G4ABC/P> R 590003 IO91NP', 'CQ 98E6TVYNCR5']) assert.equal(rare(message), true, message);
  for (const message of ['CQ LY1H KO24', 'CQ LY1H/P KO24', 'K1ABC W9XYZ R-05', 'K1ABC W9XYZ RR73', 'K1ABC RR73; W9XYZ <KH1/KH7Z> -08', 'CQ OE100OEVSV', 'CQ PJ4/K1ABC',
    'TNX 73 HNY']) assert.equal(rare(message), false, message);
  // some programs put the blanks behind a callsign: EK/RX3DPK with two of them
  const chars = ' 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ/', number = [...'EK/RX3DPK  '].reduce((n, c) => 38n*n + BigInt(chars.indexOf(c)), 0n), bits = pack('CQ PJ4/K1ABC', new Callsigns());
  for (let i = 0; i < 58; i++) bits[12 + i] = Number(number >> BigInt(57 - i) & 1n);
  assert.equal(unpack(bits, new Callsigns()), 'CQ EK/RX3DPK');
  assert.equal(rareKind(bits), false);
});

test('no CQ, DE or QRZ where the sender should be', () => {
  // the 28 bits of the sender in a standard message, replaced by CQ_NRIV, DE and CQ
  for (const token of [1003 + 14*27**3 + 18*27**2 + 9*27 + 22, 0, 2]) {
    const bits = pack('K1ABC W9XYZ EN37', new Callsigns());
    for (let i = 0; i < 28; i++) bits[29 + i] = token >> 27 - i & 1;
    assert.equal(unpack(bits, new Callsigns()), null);
  }
});
