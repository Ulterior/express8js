// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// The receiver connection of browser/kiwi-sdr-skimmer, with a stand-in for the receiver and for the clock.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const at = path => new URL(path, import.meta.url), folder = '../browser/kiwi-sdr-skimmer/';
const START = Date.UTC(2026, 0, 1, 12, 0, 10), RATE = 12000, PIECE = 600, PIECE_MS = 50;       // 5 s before a slot

/** kiwi.js in a world of its own; world.ms is the time that has passed */
function load() {
  const world = {ms: 0, sockets: [], ticks: []};
  class WebSocket {
    static OPEN = 1;
    readyState = 1; sent = [];
    constructor(url) { this.url = url; world.sockets.push(this); }
    send(text) { this.sent.push(text); }
    close() { this.readyState = 3; }
    tell(text) { this.onmessage({data: new TextEncoder().encode(`MSG ${text}`).buffer}); }
  }
  const context = vm.createContext({WebSocket, TextEncoder, TextDecoder, Date: {now: () => START + world.ms}, performance: {now: () => world.ms},
    setInterval: tick => world.ticks.push(tick), clearInterval() {}});
  vm.runInContext(readFileSync(at(`${folder}kiwi.js`), 'utf8'), context);
  return Object.assign(world, vm.runInContext('({KiwiSource, DelayFinder, parseReceiver, parseReceiverList, KIWI})', context));
}

function audio(samples, level = -80) {
  const data = new DataView(new ArrayBuffer(10 + 2*samples.length));
  [...'SND'].forEach((c, i) => data.setUint8(i, c.charCodeAt()));
  data.setUint16(8, (level + 127)*10);
  samples.forEach((v, i) => data.setInt16(10 + 2*i, v));
  return {data: data.buffer};
}
const login = socket => { socket.onopen(); for (const text of ['badp=0', 'bandwidth=30000000', 'audio_rate=12000', 'sample_rate=12000']) socket.tell(text); };

test('addresses of receivers', () => {
  const {parseReceiver, parseReceiverList} = load(), label = text => parseReceiver(text)?.label;
  assert.equal(label('kiwi.example.org'), 'kiwi.example.org:8073');
  assert.equal(label('http://kiwi.example.org/'), 'kiwi.example.org:80');
  assert.equal(label(' http://kiwi.example.org:8074/?f=14074usb '), 'kiwi.example.org:8074');
  assert.equal(label('https://kiwi.example.org'), 'https://kiwi.example.org:443');
  for (const wrong of ['', 'two words', 'http://', 'host:0', 'host:99999']) assert.equal(parseReceiver(wrong), null);
  assert.equal(parseReceiverList('# a comment\n\nhttp://a:8073\nb\n').length, 2);
  assert.equal(label('http://abc.proxy.kiwisdr.com'), 'abc.proxy.kiwisdr.com:8073');       // port 80 only sends the browser there
  for (const [file, name] of [['kiwi_receivers.js', 'KIWI_RECEIVERS'], ['kiwi_receivers_https.js', 'KIWI_RECEIVERS_HTTPS']]) {
    const list = vm.runInNewContext(`${readFileSync(at(folder + file), 'utf8')}; ${name}`), found = parseReceiverList(list);
    assert.equal(found.length, list.trim().split('\n').length);
    assert.ok(name === 'KIWI_RECEIVERS' || found.every(({secure}) => secure));
  }
});

test('sound goes into slots at its own time', () => {
  const world = load(), slots = [], source = new world.KiwiSource([], {onSlot: slot => slots.push(slot), onState() {}});
  source.start({freq: 14074, centre: 1500, width: 2400, first: world.parseReceiver('a')});
  const [socket] = world.sockets;
  assert.match(socket.url, /^ws:\/\/a:8073\/\d+\/SND$/);
  login(socket);
  assert.ok(socket.sent.includes('SET mod=usb low_cut=300 high_cut=2700 freq=14074.000'));
  let count = 0;                           // each sample tells its number, so its place can be checked
  for (let i = 0; i < 40*1000/PIECE_MS; i++) {
    world.ms += PIECE_MS;
    socket.onmessage(audio(Int16Array.from({length: PIECE}, () => count++ % 30000)));
  }
  assert.deepEqual(slots.map(({slot}) => slot), [START - 10000, START + 5000, START + 20000]);
  assert.equal(slots.shift().coverage.toFixed(2), '0.33');       // the slot in which it began
  slots.forEach(({samples, coverage, level, receiver}, i) => {
    assert.equal(coverage, 1);
    assert.equal(Math.round(level), -80);
    assert.equal(receiver.label, 'a:8073');
    for (const k of [0, 1000, 179999]) assert.equal(samples[k], ((5 + 15*i)*RATE + k) % 30000);
  });
  source.setDelay('a:8073', 1);            // the slot being received moves, too
  assert.equal(source.current.samples[0], (36*RATE) % 30000);
  source.stop();
});

test('a slot of which only a part was received', () => {
  const world = load(), slots = [], source = new world.KiwiSource([], {onSlot: slot => slots.push(slot), onState() {}});
  world.ms = 5000 + 10000;                 // 10 s after the beginning of a slot
  source.start({freq: 14074, centre: 1500, width: 2400, first: world.parseReceiver('a')});
  login(world.sockets[0]);
  for (let i = 0; i < 6*1000/PIECE_MS; i++) { world.ms += PIECE_MS; world.sockets[0].onmessage(audio(new Int16Array(PIECE).fill(1))); }
  assert.equal(slots.length, 1);
  const [{slot, samples, coverage}] = slots;
  assert.equal(slot, START + 5000);
  assert.ok(Math.abs(coverage - 1/3) < 0.01);
  assert.equal(samples[9*RATE], 0);
  assert.equal(samples[11*RATE], 1);
  source.stop();
});

test('goes on when a receiver fails', () => {
  const world = load(), said = [], source = new world.KiwiSource(world.parseReceiverList('a\nb'), {onSlot() {}, onState: ({text}) => said.push(text)});
  source.start({freq: 7074, centre: 1500, width: 2400, first: world.parseReceiver('a')});
  world.sockets[0].onopen();
  world.sockets[0].tell('too_busy=4');
  assert.match(said.at(-1), /a:8073: all 4 places are taken/);
  world.ms += 1000;
  for (const tick of world.ticks) tick();
  assert.match(world.sockets[1].url, /^ws:\/\/b:8073\//);
  world.ms += 11000;
  for (const tick of world.ticks) tick();
  assert.match(said.at(-1), /b:8073: no answer/);
  source.stop();
  assert.throws(() => source.start({freq: 5, centre: 1500, width: 2400}), /kHz/);
});

test('another receiver goes on in the same slot', () => {
  const world = load(), source = new world.KiwiSource(world.parseReceiverList('a\nb'), {onSlot() {}, onState() {}});
  source.start({freq: 7074, centre: 1500, width: 2400, first: world.parseReceiver('a')});
  const hear = socket => { login(socket); for (let i = 0; i < 10; i++) { world.ms += PIECE_MS; socket.onmessage(audio(new Int16Array(PIECE).fill(1))); } };
  hear(world.sockets[0]);
  const {slot} = source.current;
  source.next();
  assert.equal(source.current, null);
  hear(world.sockets[1]);
  assert.equal(source.current.slot, slot);
  source.stop();
});

test('without a port, the port of the KiwiSDR is tried as well', () => {
  const world = load(), source = new world.KiwiSource([], {onSlot() {}, onState() {}});
  source.start({freq: 7074, centre: 1500, width: 2400, first: world.parseReceiver('http://a')});
  world.sockets[0].onclose();
  assert.deepEqual(world.sockets.map(({url}) => url.replace(/\d+\/SND/, '')), ['ws://a:80/', 'ws://a:8073/']);
  source.stop();
});

test('the delay of a receiver', () => {
  const {DelayFinder} = load(), delays = new DelayFinder(), messages = [0.9, 1.0, 1.1, 1.0, 3].map(dt => ({dt}));
  assert.equal(delays.add('a', 0, messages), 1);
  assert.equal(delays.add('a', 1, [{dt: 0}, {dt: 0.05}]), null);
  assert.equal(delays.add('b', 0, []), null);
  assert.equal(delays.add('b', 0, []), 2.5);
  for (let i = 0; i < 3; i++) assert.equal(delays.add('c', 0, [], 0.3), null);       // too little of the slot to tell
});
