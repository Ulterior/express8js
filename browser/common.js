// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// common.js -- what the pages in this folder share: the worker that decodes, the picture of a slot, and the list of
// messages. A page has its own script after this one, with two functions:
//   isReceiving()   is a slot being received? If not, a late picture of one is not shown.
//   onDecoded({slot, messages, time, callCount})   called after a slot was decoded and shown
'use strict';

const RATE = 12000, SLOT_SECONDS = 15, SLOT_SAMPLES = RATE*SLOT_SECONDS, SLOT_MS = 1000*SLOT_SECONDS, SAMPLES_PER_MS = RATE/1000;
const BAND_HIGH = 3000;                    // Hz shown in the picture; the decoder searches to 4000
const ROW_SECONDS = 0.04, ROW_PIXELS = 2, BIN_HZ = 3.125;
const WIDTH = BAND_HIGH/BIN_HZ, HEIGHT = SLOT_SECONDS/ROW_SECONDS*ROW_PIXELS, RULER_HEIGHT = 24;
const SIGNAL_HZ = 50, SIGNAL_SECONDS = 12.64, LEAD_SECONDS = 0.5;       // a signal starts 0.5 s into the slot
const LIVE_MS = 500;                       // between two pictures of the slot that is being received
const SLOTS_KEPT = 40;                     // in the list of messages
const CALLS_KEY = 'express8js-calls', THEME_KEY = 'express8js-theme';
const TICK_HZ = 100, TICK_LABEL_HZ = 500, TICK_LENGTH = 3, TICK_LABEL_LENGTH = 6, RULER_TEXT_Y = 9, RULER_UNIT_WIDTH = 18;
const LABEL_STEP = 23, LABEL_HEIGHT = 19, LABEL_PAD = 7, LABEL_ARROW = 5, LABEL_ROUND = 5, LABEL_GAP = 2;
const RULER_FONT = '11px ui-monospace, Consolas, monospace', LABEL_FONT = '12px system-ui, sans-serif';
const BLACK = '#000', WHITE = '#fff', BOX_COLOUR = '#ff00ff', TICK_COLOUR = '#808080', TICK_LABEL_COLOUR = '#d0d0d0', LABEL_COLOUR = 'rgba(0, 0, 0, .85)';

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

/** Runs in the worker. Messages to it:
 *   {type: 'calls', text}                     callsigns from an earlier visit
 *   {type: 'other'}                           the sound comes from another receiver from now on
 *   {type: 'live', slot, samples, settings}   draw a slot that is not complete yet
 *   {type: 'decode', slot, samples, options, settings}   options for the decoder
 * It answers with {type, slot, picture} and, for 'decode', messages, time and calls. */
function workerMain(express8js) {
  const decoder = new express8js.Decoder();
  let noise = null;                        // of the columns of the last complete slot

  /** Noise for a receiver that was just switched on: that of the quieter columns nearby. In a
   * complete slot the pauses between transmissions show it. */
  function guessNoise(levels) {
    const NEAR = 60, SHARE = 0.3;
    return levels.map((_, x) => {
      const near = levels.slice(Math.max(x - NEAR, 0), x + NEAR + 1).map(level => level.mean).sort((a, b) => a - b);
      return near[Math.floor(near.length*SHARE)];
    });
  }

  self.onmessage = ({data: {type, slot, samples, options, settings, text}}) => {
    if (type === 'calls') { decoder.calls.load(text); return; }
    if (type === 'other') { noise = null; return; }
    const answer = {type, slot};
    try {
      if (type === 'live') {
        const known = noise ?? guessNoise(express8js.drawSpectrogram(samples, [], null, settings)?.levels ?? []);
        answer.picture = express8js.drawSpectrogram(samples, [], null, {...settings, noise: known});
      } else {
        const begin = performance.now();
        answer.messages = decoder.decode(samples, options);
        answer.time = performance.now() - begin;
        answer.picture = express8js.drawSpectrogram(samples, [], decoder.sync, settings);
        answer.calls = decoder.calls.toString();
        answer.callCount = decoder.calls.size;
        noise = answer.picture?.levels.map(level => level.noise) ?? null;
      }
    } catch (error) {
      answer.error = error.message;
    }
    if (answer.picture) delete answer.picture.levels;
    self.postMessage(answer, answer.picture ? [answer.picture.pixels.buffer] : []);
  };
}
/** A script made of text. This way the page also works from a folder, without a server. */
const scriptUrl = text => `data:text/javascript,${encodeURIComponent(text)}`;
const worker = new Worker(scriptUrl(`(${workerMain})((${createExpress8js})());`));
let decoding = 0, drawing = false;         // requests that the worker has not answered yet

const picture = settings => ({high: BAND_HIGH, rowPixels: ROW_PIXELS, ruler: false, ...settings});

/** slot: start in ms, or the name of a recording */
function requestDecode(slot, samples) {
  if (decoding > 1) {                      // better to skip a slot than to fall further behind
    setStatus('This computer is too slow for this depth; a slot was skipped', true);
    return;
  }
  decoding++;
  const depth = $('depth').value, options = {depth: parseInt(depth), extraDeep: depth.endsWith('x')};
  worker.postMessage({type: 'decode', slot, samples, options, settings: picture()});
}
function requestLive(slot, samples) {
  if (drawing || decoding) return;
  drawing = true;
  worker.postMessage({type: 'live', slot, samples, settings: picture({syncCurve: false})});
}

worker.onmessage = ({data}) => {
  if (data.type === 'decode') decoding--;
  else drawing = false;
  if (data.error) { setStatus(data.error, true); return; }
  if (data.type === 'live') {
    if (isReceiving()) showLive(data);
    return;
  }
  store.set('sessionStorage', CALLS_KEY, data.calls);
  const count = data.messages.length;
  $('info').textContent = `${nameOf(data.slot)}: ${count} message${count === 1 ? '' : 's'} in ${(data.time/1000).toFixed(2)} s, `
    + `${data.callCount} callsign${data.callCount === 1 ? '' : 's'} known`;
  shown = data;
  live = null;
  draw();
  list(data);
  onDecoded(data);
};
worker.onerror = event => setStatus(`The decoder has stopped: ${event.message}`, true);
{
  const calls = store.get('sessionStorage', CALLS_KEY);
  if (calls) worker.postMessage({type: 'calls', text: calls});
}

const nameOf = slot => typeof slot === 'number' ? `${new Date(slot).toISOString().slice(11, 19)} UTC` : slot;

// ---- the picture ---------------------------------------------------------------------------

let shown = null;                          // the last decoded slot: {slot, picture, messages}
let live = null;                           // the slot being received: {slot, picture}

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
  if (live?.picture) {                     // what was received so far covers the slot before
    const now = rowAt(live.picture.start) + live.picture.height;
    context.fillStyle = BLACK;
    context.fillRect(0, 0, WIDTH, now);
    putPicture(live.picture);
    context.fillStyle = WHITE;
    context.fillRect(0, now, WIDTH, 1);
  }
  if (ruler) drawRuler();
}
function showLive(data) {
  live = data;
  draw();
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

/** adds the messages of a slot at the top */
function list({slot, messages}) {
  const body = $('messages'), cell = (row, text) => { row.insertCell().textContent = text; };
  body.querySelector('.empty')?.closest('tr').remove();
  const title = document.createElement('tr'), name = title.insertCell();
  title.className = 'slot';
  name.colSpan = 4;
  name.textContent = `${nameOf(slot)}${messages.length ? '' : ' – no messages'}`;
  const rows = messages.map(({snr, dt, freq, message}) => {
    const row = document.createElement('tr');
    if (message.startsWith('CQ ')) row.className = 'cq';
    cell(row, String(snr));
    cell(row, dt.toFixed(1));
    cell(row, freq.toFixed(0));
    cell(row, message);
    return row;
  });
  body.prepend(title, ...rows);
  const titles = body.querySelectorAll('.slot');
  if (titles.length > SLOTS_KEPT) while (titles[SLOTS_KEPT].isConnected) body.lastElementChild.remove();
}

// ---- clock, colours and marks --------------------------------------------------------------------

for (const id of ['boxes', 'labels', 'ruler']) $(id).onchange = draw;

const dark = store.get('localStorage', THEME_KEY) ?? String(matchMedia('(prefers-color-scheme: dark)').matches);
document.documentElement.classList.toggle('dark', dark === 'true');
$('theme').onclick = () => store.set('localStorage', THEME_KEY, String(document.documentElement.classList.toggle('dark')));

setInterval(() => {
  const now = Date.now();
  $('clock').textContent = new Date(now).toISOString().slice(11, 19);
  $('progress').style.width = `${now % SLOT_MS/SLOT_MS*100}%`;
}, 100);
draw();
