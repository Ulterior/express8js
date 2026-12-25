// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// page.js -- the decoder page. It takes sound from a file, a sound input or another tab, and
// decodes it slot by slot in a worker.
'use strict';

const RATE = 12000, SLOT_SECONDS = 15, SLOT_SAMPLES = RATE*SLOT_SECONDS, SLOT_MS = 1000*SLOT_SECONDS, SAMPLES_PER_MS = RATE/1000;
const BAND_HIGH = 3000;                    // Hz shown in the picture; the decoder searches to 4000
const ROW_SECONDS = 0.04, ROW_PIXELS = 2, BIN_HZ = 3.125;
const WIDTH = BAND_HIGH/BIN_HZ, HEIGHT = SLOT_SECONDS/ROW_SECONDS*ROW_PIXELS, RULER_HEIGHT = 24;
const SIGNAL_HZ = 50, SIGNAL_SECONDS = 12.64, LEAD_SECONDS = 0.5;       // a signal starts 0.5 s into the slot
const LIVE_MS = 500;                       // between two pictures of the slot that is being received
const LATE_SECONDS = 1;                    // a slot is not decoded if more than this is missing at its start
const LOST_MS = 250;                       // sound that is this much out of place has gaps
const EARLY_MS = 20;                       // sound that comes this much before a slot belongs to it
const SLOTS_KEPT = 40;                     // in the list of messages
const CALLS_KEY = 'express8js-calls', THEME_KEY = 'express8js-theme';
const TICK_HZ = 100, TICK_LABEL_HZ = 500, TICK_LENGTH = 3, TICK_LABEL_LENGTH = 6, RULER_TEXT_Y = 9, RULER_UNIT_WIDTH = 18;
const LABEL_STEP = 23, LABEL_HEIGHT = 19, LABEL_PAD = 7, LABEL_ARROW = 5, LABEL_ROUND = 5, LABEL_GAP = 2;
const RULER_FONT = '11px ui-monospace, Consolas, monospace', LABEL_FONT = '12px system-ui, sans-serif';
const BLACK = '#000', WHITE = '#fff', BOX_COLOUR = '#ff00ff', TICK_COLOUR = '#808080', TICK_LABEL_COLOUR = '#d0d0d0', LABEL_COLOUR = 'rgba(0, 0, 0, .85)';

const $ = id => document.getElementById(id);
const canvas = $('canvas'), context = canvas.getContext('2d');

const store = {                            // can be switched off in the browser
  get(area, key) { try { return window[area].getItem(key); } catch { return null; } },
  set(area, key, value) { try { window[area].setItem(key, value); } catch { /* not kept */ } }
};

function setStatus(text, error = false) {
  $('status').textContent = text;
  $('status').className = error ? 'error' : '';
}

// ---- the worker --------------------------------------------------------------------------

/** Runs in the worker. Messages to it:
 *   {type: 'calls', text}                     callsigns from an earlier visit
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
    if (receiver) showLive(data);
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
  if (!receiver) setStatus(count ? 'Done' : 'No messages found. A recording has to start at second 0, 15, 30 or 45 of a minute.');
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

// ---- recordings ------------------------------------------------------------------------------

/** The samples of a recording. A WAV file that has the right format is read as it is; anything
 * else is converted by the browser. */
async function samplesOf(data) {
  try {
    const {rate, samples} = express8js.readWav(data);
    if (rate === RATE) return samples;
  } catch { /* another format */ }
  const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(data.slice(0));
  return audio.getChannelData(0);
}

async function openRecording(name, data) {
  stopListening();
  setStatus(`Decoding ${name}…`);
  try {
    const samples = await samplesOf(data);
    requestDecode(name, samples.slice(0, SLOT_SAMPLES));
  } catch {
    setStatus(`${name} is no recording that this browser can read`, true);
  }
}

// ---- listening ---------------------------------------------------------------------------------

/** Puts sound that arrives in pieces into slots of 15 s by the clock of the computer. */
class SlotRecorder {
  #complete; #samples = null; #slot = 0; #from = 0; #at = 0;     // position in the slot
  #count = 0; #zero = Infinity; #zeroBefore = Infinity;            // samples so far, and the time of the first one

  /** complete(slot, samples): called for each slot whose start was not missed */
  constructor(complete) { this.#complete = complete; }

  /** what was received of the current slot: {slot, samples} */
  get current() { return this.#samples && {slot: this.#slot, samples: this.#samples.slice(0, this.#at)}; }

  /** samples at 12000 per second, now: the time in ms at which they arrived */
  add(samples, now) {
    this.#count += samples.length;
    // Pieces arrive with varying delay, so the earliest one of the last slots tells the time.
    const zero = now - this.#count/SAMPLES_PER_MS;
    if (Math.min(this.#zero, this.#zeroBefore) < zero - 1000) this.#zeroBefore = this.#zero = zero;       // the sound had stopped
    this.#zero = Math.min(this.#zero, zero);
    const first = Math.min(this.#zero, this.#zeroBefore) + (this.#count - samples.length)/SAMPLES_PER_MS;
    for (let i = 0; i < samples.length;) {
      const time = first + i/SAMPLES_PER_MS, should = (time - this.#slot)*SAMPLES_PER_MS;
      if (!this.#samples || Math.abs(should - this.#at) > LOST_MS*SAMPLES_PER_MS) this.#begin(time);
      const count = Math.min(samples.length - i, SLOT_SAMPLES - this.#at);
      this.#samples.set(samples.subarray(i, i + count), this.#at);
      this.#at += count;
      i += count;
      if (this.#at === SLOT_SAMPLES) {
        if (this.#from <= LATE_SECONDS*RATE) this.#complete(this.#slot, this.#samples);
        this.#samples = null;
      }
    }
  }

  /** starts to record at a time, or goes on there after a gap */
  #begin(time) {
    const slot = Math.floor((time + EARLY_MS)/SLOT_MS)*SLOT_MS;
    if (!this.#samples || slot !== this.#slot) {
      this.#samples = new Float32Array(SLOT_SAMPLES);
      this.#slot = slot;
      this.#from = Math.max(Math.round((time - slot)*SAMPLES_PER_MS), 0);
      this.#zeroBefore = this.#zero;
      this.#zero = Infinity;
    }
    this.#at = Math.min(Math.max(Math.round((time - slot)*SAMPLES_PER_MS), 0), SLOT_SAMPLES - 1);
  }
}

/** runs in the audio thread and hands the sound over in pieces */
function audioMain() {
  const PIECE = 2048;
  registerProcessor('pieces', class extends AudioWorkletProcessor {
    #piece = new Float32Array(PIECE); #at = 0;
    process([input]) {
      const channels = input.length;
      for (let i = 0; i < (input[0]?.length ?? 0); i++) {
        let sum = 0;
        for (const channel of input) sum += channel[i];
        this.#piece[this.#at++] = sum/channels;
        if (this.#at === PIECE) {
          this.port.postMessage(this.#piece, [this.#piece.buffer]);
          this.#piece = new Float32Array(PIECE);
          this.#at = 0;
        }
      }
      return true;
    }
  });
}

let receiver = null;                       // {stream, audio, timer} while listening

async function openStream(source) {
  // what makes speech clearer destroys weak signals
  const audio = {echoCancellation: false, noiseSuppression: false, autoGainControl: false};
  if (source === 'mic') {
    const id = $('device').value;
    return navigator.mediaDevices.getUserMedia({audio: {...audio, channelCount: 1, ...id && {deviceId: {exact: id}}}});
  }
  const stream = await navigator.mediaDevices.getDisplayMedia({video: true, audio: {...audio, suppressLocalAudioPlayback: false}});
  if (stream.getAudioTracks().length) return stream;
  for (const track of stream.getTracks()) track.stop();
  throw new Error('That tab was shared without its sound. Choose a tab and switch on “Also share tab audio”.');
}

const PROBLEMS = {
  NotAllowedError: 'The browser did not allow it',
  NotFoundError: 'No sound input was found',
  NotReadableError: 'Another program is using the sound input'
};

async function startListening() {
  const source = $('source').value;
  if (!navigator.mediaDevices || (source === 'tab' && !navigator.mediaDevices.getDisplayMedia)) {
    setStatus(source === 'tab' ? 'This browser cannot listen to another tab' : 'Sound inputs need a page with https, or from your own computer', true);
    return;
  }
  $('listen').disabled = true;
  let stream, audio;
  try {
    stream = await openStream(source);
    audio = new AudioContext({latencyHint: 'playback'});
    await audio.audioWorklet.addModule(scriptUrl(`(${audioMain})();`));
    await audio.resume();
    const resampler = new express8js.Resampler(audio.sampleRate);
    const recorder = new SlotRecorder(requestDecode);
    const pieces = new AudioWorkletNode(audio, 'pieces', {numberOfOutputs: 1}), silent = new GainNode(audio, {gain: 0});
    pieces.port.onmessage = ({data}) => recorder.add(resampler.process(data), Date.now());
    // the browser only runs what leads to the loudspeaker
    new MediaStreamAudioSourceNode(audio, {mediaStream: stream}).connect(pieces).connect(silent).connect(audio.destination);
    for (const track of stream.getAudioTracks()) track.onended = () => { stopListening(); setStatus('The sound has ended'); };
    receiver = {stream, audio, timer: setInterval(() => showReceived(recorder.current), LIVE_MS)};
    $('listen').textContent = 'Stop';
    $('listen').classList.add('on');
    if (source === 'mic') listDevices();
  } catch (error) {
    for (const track of stream?.getTracks() ?? []) track.stop();
    audio?.close();
    setStatus(PROBLEMS[error.name] ?? error.message, true);
  }
  $('listen').disabled = false;
}

function showReceived(current) {
  if (!current) { setStatus('Waiting for sound…'); return; }
  const {slot, samples} = current, silence = samples.length > RATE && samples.subarray(-RATE).every(v => v === 0);
  setStatus(silence ? 'Listening, but there is only silence. Is the receiver playing?' : `Receiving the slot of ${nameOf(slot)}`, silence);
  requestLive(slot, samples);
}

function stopListening() {
  if (!receiver) return;
  clearInterval(receiver.timer);
  for (const track of receiver.stream.getTracks()) track.stop();
  receiver.audio.close();
  receiver = null;
  live = null;
  draw();
  $('listen').textContent = 'Listen';
  $('listen').classList.remove('on');
  setStatus('Stopped');
}

/** the sound inputs; browsers tell their names only after the first use */
async function listDevices() {
  const inputs = (await navigator.mediaDevices?.enumerateDevices() ?? []).filter(({kind, label}) => kind === 'audioinput' && label);
  const chosen = $('device').value;
  $('device').replaceChildren(...inputs.map(({deviceId, label}) => new Option(label, deviceId, false, deviceId === chosen)));
  $('device').hidden = $('source').value !== 'mic' || inputs.length < 2;
}

// ---- controls ------------------------------------------------------------------------------------

$('listen').onclick = () => receiver ? stopListening() : startListening();
$('source').onchange = () => { stopListening(); listDevices(); };
$('device').onchange = () => { if (receiver) { stopListening(); startListening(); } };
for (const id of ['boxes', 'labels', 'ruler']) $(id).onchange = draw;

$('open').onclick = () => $('file').click();
$('file').onchange = async () => {
  const [file] = $('file').files;
  $('file').value = '';
  if (file) openRecording(file.name, await file.arrayBuffer());
};
addEventListener('dragover', event => event.preventDefault());
addEventListener('drop', async event => {
  event.preventDefault();
  const [file] = event.dataTransfer.files;
  if (file) openRecording(file.name, await file.arrayBuffer());
});
$('example').hidden = location.protocol === 'file:';       // a page from a folder may not read other files
$('example').onclick = async () => {
  try {
    openRecording('Example', await (await fetch('example.wav')).arrayBuffer());
  } catch {
    setStatus('The example could not be loaded', true);
  }
};

const dark = store.get('localStorage', THEME_KEY) ?? String(matchMedia('(prefers-color-scheme: dark)').matches);
document.documentElement.classList.toggle('dark', dark === 'true');
$('theme').onclick = () => store.set('localStorage', THEME_KEY, String(document.documentElement.classList.toggle('dark')));

setInterval(() => {
  const now = Date.now();
  $('clock').textContent = new Date(now).toISOString().slice(11, 19);
  $('progress').style.width = `${now % SLOT_MS/SLOT_MS*100}%`;
}, 100);
listDevices();
draw();
