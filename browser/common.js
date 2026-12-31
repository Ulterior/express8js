// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// common.js -- what the pages in this folder share: the worker that decodes, the picture of a slot, and the list of
// its messages with the countries. The worker sends the messages as the decoder program prints them with --json, one JSON object
// per line; the checkbox for the country is its --cty.dat. A page has its own script after this one, with three functions:
//   isReceiving()   is sound coming in? Only then the clock and the bar of the slot run.
//   isWanted(slot)   does the picture of this slot still belong on the page?
//   onDecoded({slot, messages, time, callCount})   called after a slot was decoded and shown; messages: from the JSON objects
'use strict';

const RATE = 12000, SLOT_SECONDS = 15, SLOT_SAMPLES = RATE*SLOT_SECONDS, SLOT_MS = 1000*SLOT_SECONDS, SAMPLES_PER_MS = RATE/1000;
const BAND_HIGH = 3000;                    // Hz shown in the picture; the decoder searches to 4000
const ROW_SECONDS = 0.04, ROW_PIXELS = 2, BIN_HZ = 3.125;
const WIDTH = BAND_HIGH/BIN_HZ, HEIGHT = SLOT_SECONDS/ROW_SECONDS*ROW_PIXELS, RULER_HEIGHT = 24;
const SIGNAL_HZ = 50, SIGNAL_SECONDS = 12.64, LEAD_SECONDS = 0.5;       // a signal starts 0.5 s into the slot
const TICK_MS = 100, STATUS_MS = 500;      // between two changes of the clock, and of the status line
const CALLS_KEY = 'express8js-calls', THEME_KEY = 'express8js-theme';
const TICK_HZ = 100, TICK_LABEL_HZ = 500, TICK_LENGTH = 3, TICK_LABEL_LENGTH = 6, RULER_TEXT_Y = 9, RULER_UNIT_WIDTH = 18;
const LABEL_STEP = 23, LABEL_HEIGHT = 19, LABEL_PAD = 7, LABEL_ARROW = 5, LABEL_ROUND = 5, LABEL_GAP = 2;
const RULER_FONT = '11px ui-monospace, Consolas, monospace', LABEL_FONT = '12px system-ui, sans-serif';
const BLACK = '#000', WHITE = '#fff', BOX_COLOUR = '#ff00ff', TICK_COLOUR = '#808080', TICK_LABEL_COLOUR = '#d0d0d0', LABEL_COLOUR = 'rgba(0, 0, 0, .85)';

const COUNTRY_NAMES = {                    // where cty.dat shortens a name or has an unusual one
  'Sov Mil Order of Malta': 'Sovereign Military Order of Malta', 'Vienna Intl Ctr': 'Vienna International Centre',
  'Timor - Leste': 'Timor-Leste', 'Dem. Rep. of the Congo': 'Democratic Republic of the Congo', 'Fed. Rep. of Germany': 'Germany',
  'Republic of Korea': 'South Korea', 'DPR of Korea': 'North Korea', 'Slovak Republic': 'Slovakia', 'Kingdom of Eswatini': 'Eswatini',
  'Republic of Kosovo': 'Kosovo', 'Republic of South Sudan': 'South Sudan', 'Amsterdam & St. Paul Is.': 'Amsterdam & St. Paul Islands',
  'Andaman & Nicobar Is.': 'Andaman & Nicobar Islands', 'N.Z. Subantarctic Is.': 'New Zealand Subantarctic Islands',
  'Pr. Edward & Marion Is.': 'Prince Edward & Marion Islands'
};

const $ = id => document.getElementById(id);
const canvas = $('canvas'), context = canvas.getContext('2d');

const store = {                            // can be switched off in the browser
  get(area, key) { try { return globalThis[area].getItem(key); } catch { return null; } },
  set(area, key, value) { try { globalThis[area].setItem(key, value); } catch { /* not kept */ } }
};

function setStatus(text, error = false) {
  $('status').textContent = text;
  $('status').className = error ? 'error' : '';
}

// ---- the worker --------------------------------------------------------------------------

/** Runs in the worker, which starts more of them to help with the decoding. Messages to it:
 *   {type: 'calls', text}                     callsigns from an earlier visit
 *   {type: 'cty', text}                       cty.dat
 *   {type: 'countries', on}                   add who sends a message?
 *   {type: 'decode', slot, samples, from, options, settings}   options for the decoder; from: see requestDecode
 * It answers to 'decode' twice: at once with {slot, picture}, and when it has decoded the slot with {slot, picture, json, time,
 * calls, callCount}, or {slot, error}. json has a JSON object for each message, on a line of its own.
 * To 'countries' it answers with {slot, json} for the last slot. */
function workerMain(express8js) {
  const decoder = new express8js.ParallelDecoder();
  let countries = null, wanted = false, last = null;       // {slot, messages}
  let memory = null, source = null;        // what was heard in the last slots, and from where

  const jsonOf = messages => messages.map((message, index) => express8js.messageJson(message, {index}, wanted ? countries : null)).join('\n');

  function answer(result) {
    if (result.picture) delete result.picture.levels;
    self.postMessage(result, result.picture ? [result.picture.pixels.buffer] : []);
  }

  self.onmessage = async ({data: {type, slot, samples, from, options, settings, text, on}}) => {
    if (type === 'calls') { decoder.calls.load(text); return; }
    if (type === 'cty') { countries = new express8js.Countries(text); return; }
    if (type === 'countries') {
      wanted = on;
      if (last) answer({slot: last.slot, json: jsonOf(last.messages)});
      return;
    }
    try {
      answer({slot, picture: express8js.drawSpectrogram(samples, [], null, settings)});
      if (from !== source) { memory = from === null ? null : new express8js.Memory(); source = from; }
      if (memory && options.extraDeep) Object.assign(options, {memory, slot: slot/settings.slotMs});
      const begin = performance.now(), messages = await decoder.decode(samples, options), time = performance.now() - begin;
      last = {slot, messages};
      answer({slot, picture: express8js.drawSpectrogram(samples, [], decoder.sync, settings), json: jsonOf(messages), time,
        calls: decoder.calls.toString(), callCount: decoder.calls.size});
    } catch (error) {
      answer({slot, error: error.message});
    }
  };
}
/** A script made of text. This way the page also works from a folder, without a server. */
const scriptUrl = text => `data:text/javascript,${encodeURIComponent(text)}`;
const worker = new Worker(scriptUrl(`(${workerMain})((${createExpress8js})());`));
let decoding = 0;                          // requests that the worker has not answered yet
let listed = null;                         // the slot in the list of messages

/** slot: start in ms, or the name of a recording
 *  from: for slots that follow each other, a text that stays the same as long as they come from the same place with the same delay. With
 *  extra deep the decoder then remembers what it has heard, and looks for messages that are expected. */
function requestDecode(slot, samples, from = null) {
  if (decoding > 1) {                      // better to skip a slot than to fall further behind
    setStatus('This computer is too slow for this depth; a slot was skipped', true);
    return;
  }
  decoding++;
  const depth = $('depth').value, options = {depth: parseInt(depth), extraDeep: depth.endsWith('x')};
  worker.postMessage({type: 'decode', slot, samples, from, options, settings: {high: BAND_HIGH, rowPixels: ROW_PIXELS, ruler: false, slotMs: SLOT_MS}});
}

worker.onmessage = ({data}) => {
  const wanted = isWanted(data.slot);
  if (data.json !== undefined) data.messages = data.json.split('\n').filter(line => line).map(line => JSON.parse(line));
  else if (!data.error) {                  // the picture alone; the messages come later
    if (wanted) show({...data, messages: [], decoding: true}, nameOf(data.slot));
    return;
  }
  if (data.messages && !data.picture) {    // the same messages with or without the countries
    if (data.slot === listed) list(data.messages);
    return;
  }
  decoding--;
  if (data.error) {
    if (wanted && shown) shown.decoding = false;
    setStatus(data.error, true);
    return;
  }
  store.set('sessionStorage', CALLS_KEY, data.calls);
  const count = data.messages.length;
  if (wanted) show(data, `${nameOf(data.slot)}: ${count} message${count === 1 ? '' : 's'} in ${(data.time/1000).toFixed(2)} s, `
    + `${data.callCount} callsign${data.callCount === 1 ? '' : 's'} known`);
  if (wanted) {
    listed = data.slot;
    $('listed').textContent = `${nameOf(data.slot)}${count ? '' : ' – no messages'}`;
    list(data.messages);
  }
  onDecoded(data);
};

function show(data, info) {
  shown = data;
  draw();
  showNotice();
  $('info').textContent = info;
}

worker.onerror = event => setStatus(`The decoder has stopped: ${event.message}`, true);
{
  const calls = store.get('sessionStorage', CALLS_KEY);
  if (calls) worker.postMessage({type: 'calls', text: calls});
  worker.postMessage({type: 'cty', text: CTY_DAT});
  $('countries').onchange = () => worker.postMessage({type: 'countries', on: $('countries').checked});
  $('countries').onchange();
}

const nameOf = slot => typeof slot === 'number' ? `${new Date(slot).toISOString().slice(11, 19)} UTC` : slot;

// ---- the picture ---------------------------------------------------------------------------

let shown = null;                          // the slot in the picture: {slot, picture, messages, decoding}

const rowAt = seconds => Math.round(seconds/ROW_SECONDS)*ROW_PIXELS;

function putPicture({width, height, pixels, palette, start}) {
  const image = context.createImageData(width, height);
  for (let i = 0, o = 0; i < pixels.length; i++, o += 4) {
    const c = 3*pixels[i];
    image.data[o] = palette[c];
    image.data[o + 1] = palette[c + 1];
    image.data[o + 2] = palette[c + 2];
    image.data[o + 3] = 255;
  }
  context.putImageData(image, 0, rowAt(start));
}

/** nothing to show until the next slot ends */
function clearPicture() {
  shown = null;
  draw();
  showNotice();
  $('info').textContent = 'The picture comes at the end of the slot.';
}

function draw() {
  const ruler = $('ruler').checked;
  canvas.width = WIDTH;
  canvas.height = HEIGHT + (ruler ? RULER_HEIGHT : 0);
  context.fillStyle = BLACK;
  context.fillRect(0, 0, canvas.width, canvas.height);
  if (shown?.picture) {
    putPicture(shown.picture);
    if ($('boxes').checked) drawBoxes(shown.messages);
    if ($('labels').checked) drawLabels(shown.messages);
  }
  if (ruler) drawRuler();
}

/** in the middle of the picture: what the page is waiting for */
function showNotice() {
  const text = shown?.decoding ? 'Decoding…' : !shown && isReceiving() ? 'Waiting for data…' : '';
  $('notice').hidden = !text;
  $('notice').textContent = text;
}

function drawRuler() {
  context.fillStyle = BLACK;
  context.fillRect(0, HEIGHT, WIDTH, RULER_HEIGHT);
  context.font = RULER_FONT;
  context.textBaseline = 'top';
  for (let hz = 0; hz < BAND_HIGH; hz += TICK_HZ) {
    const x = Math.round(hz/BIN_HZ), labelled = hz % TICK_LABEL_HZ === 0;
    context.fillStyle = labelled ? TICK_LABEL_COLOUR : TICK_COLOUR;
    context.fillRect(x, HEIGHT, 1, labelled ? TICK_LABEL_LENGTH : TICK_LENGTH);
    if (labelled) context.fillText(String(hz), hz ? x - context.measureText(String(hz)).width/2 : 1, HEIGHT + RULER_TEXT_Y);
  }
  context.fillText('Hz', WIDTH - RULER_UNIT_WIDTH, HEIGHT + RULER_TEXT_Y);
}

/** where a message is in the picture */
const placeOf = ({freq, dt}) => ({x: Math.round(freq/BIN_HZ), y: Math.max(rowAt(dt + LEAD_SECONDS), 0)});

function drawBoxes(messages) {
  context.strokeStyle = BOX_COLOUR;
  for (const message of messages) {
    const {x, y} = placeOf(message), bottom = Math.min(y + rowAt(SIGNAL_SECONDS), HEIGHT - 1);
    if (x < WIDTH) context.strokeRect(x - 0.5, y + 0.5, SIGNAL_HZ/BIN_HZ + 1, bottom - y - 1);
  }
}

/** A label next to each box, with a small arrow to it. Labels go down like a ladder, so that
 * they do not cover each other. */
function drawLabels(messages) {
  const STEP = LABEL_STEP, TALL = LABEL_HEIGHT, PAD = LABEL_PAD, ARROW = LABEL_ARROW;
  context.font = LABEL_FONT;
  context.textBaseline = 'middle';
  let next = TALL/2 + 1;
  messages.forEach((message, index) => {
    const place = placeOf(message), y = Math.max(place.y, next), text = `${index}  ${message.message}`;
    if (place.x >= WIDTH || y + TALL/2 > HEIGHT) return;
    next = y + STEP;
    const wide = context.measureText(text).width + 2*PAD, right = place.x + SIGNAL_HZ/BIN_HZ + LABEL_GAP + ARROW;
    const flip = right + wide > WIDTH, x = flip ? place.x - LABEL_GAP - ARROW - wide : right, tip = flip ? x + wide : x;
    context.fillStyle = LABEL_COLOUR;
    context.beginPath();
    context.roundRect(x, y - TALL/2, wide, TALL, LABEL_ROUND);
    context.moveTo(tip, y - ARROW);
    context.lineTo(tip + (flip ? ARROW : -ARROW), y);
    context.lineTo(tip, y + ARROW);
    context.fill();
    context.fillStyle = WHITE;
    context.fillText(text, x + PAD, y + 0.5);
  });
}

// ---- the list of messages --------------------------------------------------------------------

/** what is known about the station that sends a message, for the mouse pointer */
function describe({callsign, continent, cq_zone: cq, itu_zone: itu, utc_offset: ahead}) {
  if (!continent) return callsign;
  return `${callsign}: ${continent}, CQ zone ${cq}, ITU zone ${itu}, local time UTC${ahead < 0 ? '\u2212' : '+'}${Math.abs(ahead)}`;
}

/** Shows the messages of a slot in place of those before. The numbers are the ones in the picture. */
function list(messages) {
  $('messages').replaceChildren(...messages.map(({index, snr, dt, freq, message, extra_deep: extra, expected, caller}) => {
    const item = document.createElement('li'), country = caller?.country ?? '';
    if (message.startsWith('CQ ')) item.className = 'cq';
    if (caller) item.title = describe(caller);
    const parts = {number: index, snr: `${snr}${expected ? '^' : extra ? '*' : ' '}`, dt: dt.toFixed(1), freq: freq.toFixed(0), text: message, country: COUNTRY_NAMES[country] ?? country};
    for (const [name, value] of Object.entries(parts)) {
      const part = document.createElement('span');
      part.className = name;
      part.textContent = value;
      item.append(part);
    }
    return item;
  }));
}

// ---- clock, colours and marks --------------------------------------------------------------------

for (const id of ['boxes', 'labels', 'ruler']) $(id).onchange = draw;

const dark = store.get('localStorage', THEME_KEY) ?? String(matchMedia('(prefers-color-scheme: dark)').matches);
document.documentElement.classList.toggle('dark', dark === 'true');
$('theme').onclick = () => store.set('localStorage', THEME_KEY, String(document.documentElement.classList.toggle('dark')));

setInterval(() => {
  const now = Date.now(), on = isReceiving();
  $('clock').textContent = on ? new Date(now).toISOString().slice(11, 19) : '';
  $('progress').style.width = on ? `${now % SLOT_MS/SLOT_MS*100}%` : 0;
  showNotice();
}, TICK_MS);
draw();
