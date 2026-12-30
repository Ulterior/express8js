// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// page.js -- the decoder page. It takes sound from a file, a sound input or another tab, and
// decodes it slot by slot. ../common.js has the rest.
'use strict';

const LEAST_SECONDS = 0.5;                 // of sound; a slot with less of it is left out
const FLUSH_MS = 1000;                     // a slot whose sound has stopped is shown this long after its end
const LOST_MS = 250;                       // sound that is this much out of place has gaps
const EARLY_MS = 20;                       // sound that comes this much before a slot belongs to it

const isReceiving = () => receiver !== null;
const isWanted = () => true;
function onDecoded({messages}) {
  if (!receiver) setStatus(messages.length ? 'Done' : 'No messages found. A recording has to start at second 0, 15, 30 or 45 of a minute.');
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
  #complete; #samples = null; #slot = 0; #filled = 0; #at = 0;     // samples in the slot, and position
  #count = 0; #zero = Infinity; #zeroBefore = Infinity;            // samples so far, and the time of the first one

  /** complete(slot, samples): called at the end of each slot, also if a part of it is missing; that part is silent */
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
      this.#filled += count;
      i += count;
      if (this.#at === SLOT_SAMPLES) this.#finish();
    }
  }

  /** closes a slot that is over although its sound has stopped */
  look(now) { if (this.#samples && now > this.#slot + SLOT_MS + FLUSH_MS) this.#finish(); }

  #finish() {
    if (this.#filled >= LEAST_SECONDS*RATE) this.#complete(this.#slot, this.#samples);
    this.#samples = null;
  }

  /** starts to record at a time, or goes on there after a gap */
  #begin(time) {
    const slot = Math.floor((time + EARLY_MS)/SLOT_MS)*SLOT_MS;
    if (this.#samples && slot !== this.#slot) this.#finish();
    if (!this.#samples) {
      this.#samples = new Float32Array(SLOT_SAMPLES);
      this.#slot = slot;
      this.#filled = 0;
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
    const from = `sound since ${Date.now()}`, recorder = new SlotRecorder((slot, samples) => requestDecode(slot, samples, from));
    const pieces = new AudioWorkletNode(audio, 'pieces', {numberOfOutputs: 1}), silent = new GainNode(audio, {gain: 0});
    pieces.port.onmessage = ({data}) => recorder.add(resampler.process(data), Date.now());
    // the browser only runs what leads to the loudspeaker
    new MediaStreamAudioSourceNode(audio, {mediaStream: stream}).connect(pieces).connect(silent).connect(audio.destination);
    for (const track of stream.getAudioTracks()) track.onended = () => { stopListening(); setStatus('The sound has ended'); };
    receiver = {stream, audio, timer: setInterval(() => { recorder.look(Date.now()); showReceived(recorder.current); }, STATUS_MS)};
    clearPicture();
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
}

function stopListening() {
  if (!receiver) return;
  clearInterval(receiver.timer);
  for (const track of receiver.stream.getTracks()) track.stop();
  receiver.audio.close();
  receiver = null;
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

listDevices();
