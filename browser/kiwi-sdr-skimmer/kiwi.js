// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// kiwi.js -- KiwiSDR receivers on the internet as the source of 15 s slots.
//
// Protocol, as in the KiwiSDR project's own client (github.com/jks-prv/kiwiclient):
//   ws://HOST:PORT/<time>/SND
//   -> SET auth t=kiwi p=
//   <- "MSG" and a byte, then name=value name=value ...
//        audio_rate=N    -> SET AR OK in=N out=44100
//        sample_rate=R   -> the settings of the receiver
//        too_busy, badp, down, redirect: refused
//   <- "SND", flags (1 byte), sequence number (4), S-meter (2, big-endian), then the samples:
//        16 bits, big-endian, or IMA ADPCM with 4 bits
//   -> SET keepalive, once a second
//
// Timing: the audio has no time stamps, so a sample's time is an anchor plus the number of samples before it. Audio can
// arrive late but never early. So the anchor follows the earliest arrivals: audio earlier than expected moves it back at
// once; it moves forward only if everything in a window of WINDOW_MS came late, by more than DRIFT_S (the receiver's clock
// is slower than it says). Samples go into the slot at their own time, so a gap stays silent and what follows is not
// shifted. Small corrections wait for the next slot, because a jump in the middle of a signal makes it weaker.
//
// What delays all the audio, the receiver's buffer and the network, cannot be seen from this. The page finds it from the time
// offsets of the messages (see DelayFinder), and setDelay corrects it.
//
// Any failure moves on to the next receiver of the list, in random order. A slot never holds audio of two receivers.
'use strict';

const KIWI = {
  PORT: 8073, HTTP_PORT: 80, HTTPS_PORT: 443, PROXY: '.proxy.kiwisdr.com', RATE: 12000, SLOT_SECONDS: 15, SLOT_SAMPLES: 180000, USER: 'express8js',
  RATE_SPREAD: 100,                        // samples/s; other rates than RATE are not supported
  RANGE_KHZ: 30000,                        // highest frequency of a receiver, if it does not tell
  FREQ_MIN: 100, FREQ_MAX: 32000,          // kHz
  WIDTH_MIN: 100, PASSBAND_MAX: 6000,      // Hz
  STEP_MS: 250, KEEPALIVE_MS: 1000,
  CONNECT_MS: 10000,                       // connection and login
  STALL_MS: 10000,                         // no audio for this long: the next one
  MOVE_ON_MS: 1000,                        // before the next receiver ...
  PASS_MS: 60000,                          //   ... and before the list is tried again
  REDIRECT_MS: 2000, REDIRECTS: 6,
  DRIFT_S: 0.010, GAP_S: 1, WINDOW_MS: 3000,
  SLIP_S: 0.2,                             // within a slot, corrections up to this wait for the next one
  FLUSH_S: 3,                              // a slot is closed this long after its end
  LEAST_S: 0.5,                            // of sound; a slot with less of it is left out
  COVER_MIN: 0.75,                         // a slot with less than this part of it does not count as one without messages
  DELAY_MAX: 5, DELAY_MESSAGES: 5, DELAY_KEEP: 50, DELAY_STEP: 0.1,      // s, and messages
  DELAY_EMPTY: 2, DELAY_GUESS: 2.5,        // after so many slots without a message try this: the decoder finds nothing later
  TAG: 3, HEADER: 7, METER: 5,             // bytes: "SND" or "MSG"; flags, number and S-meter; where the S-meter is
  STEREO: 0x08, ADPCM: 0x10, LITTLE: 0x80, // flags
  METER_SCALE: 0.1, METER_ZERO: -127       // S-meter in dBm
};
const BAD_PASSWORD = {                     // the codes of badp
  1: 'it wants a password, or all places without one are taken', 2: 'it is still looking up its own address',
  5: 'it allows one connection from each address and has one from yours', 6: 'it is updating its database'
};
const ADPCM_STEP = [7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118,
  130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411,
  1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487,
  12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767], ADPCM_MOVE = [-1, -1, -1, -1, 2, 4, 6, 8];

/** An address as in the browser, as {host, port, secure, label}, or null. With http:// and no port it means port 80; a bare
 * host the KiwiSDR's own port. What follows the port, as in links copied from a receiver's page, is ignored.
 * The project's proxy answers on port 80 only to send the browser to the KiwiSDR's port, which a connection like ours cannot
 * follow. guessed: no port was given, so the KiwiSDR's port may be the right one after all. */
function parseReceiver(text) {
  const match = /^\s*(?:(http|https|ws|wss):\/\/)?([^\s:/?#]+)(?::(\d+))?(?:[/?#]\S*)?\s*$/i.exec(text);
  if (!match) return null;
  const scheme = match[1]?.toLowerCase(), secure = scheme === 'https' || scheme === 'wss';
  const port = Number(match[3] ?? (secure ? KIWI.HTTPS_PORT : scheme && !match[2].toLowerCase().endsWith(KIWI.PROXY) ? KIWI.HTTP_PORT : KIWI.PORT));
  if (!(port > 0 && port <= 65535)) return null;
  return {host: match[2], port, secure, guessed: port === KIWI.HTTP_PORT && !match[3], label: `${secure ? 'https://' : ''}${match[2]}:${port}`};
}
/** the receivers of a list, one address per line; # starts a comment */
const parseReceiverList = text => text.split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('#'))
  .map(parseReceiver).filter(receiver => receiver !== null);

/** One receiver at a time, as a series of slots.
 *   receivers: to go to when one fails, or when there is no address
 *   onSlot({slot, samples, coverage, level, delay, receiver})   slot: its start in ms; samples: an Int16Array, silent where
 *     nothing was received; coverage: the part that was, 0 to 1
 *   onState({state, receiver, text, error})   state: 'waiting', 'connecting', 'receiving' or 'stopped' */
class KiwiSource {
  #receivers; #onSlot; #onState;
  #settings; #order = []; #tried = 0; #anyAudio = false; #timer = null;
  #now = null; #given = null; #picked = false; #redirects = 0;
  #state = 'stopped'; #socket = null; #retryAt = 0; #connectAt = 0; #audioAt = 0; #keepaliveAt = 0;
  #offset = 0; #range = KIWI.RANGE_KHZ; #rate = 0; #step = 0; #last = 0;
  #anchor = null; #count = 0; #leastLate = Infinity; #windowAt = 0; #delay = 0;             // timing, in s
  #slot = null; #closed = -1; #level = 0;

  constructor(receivers, {onSlot, onState}) {
    this.#receivers = receivers;
    this.#onSlot = onSlot;
    this.#onState = onState;
  }

  get running() { return this.#state !== 'stopped'; }
  get receiver() { return this.#now; }
  get freq() { return this.#settings.freq; }           // kHz
  get level() { return this.#level; }                 // S-meter, dBm
  /** what was received of the current slot: {slot, samples}, or null */
  get current() {
    const s = this.#slot;
    return s && {slot: s.number*KIWI.SLOT_SECONDS*1000, samples: s.samples.slice(0, s.at)};
  }

  /** freq: dial frequency in kHz, USB; centre, width: of the passband above it in Hz; first: the receiver to begin with, or
   * null for any of the list. Throws an Error if a setting is wrong. */
  start({freq, centre, width, first = null}) {
    if (!(freq >= KIWI.FREQ_MIN && freq <= KIWI.FREQ_MAX)) throw new Error(`The frequency is in kHz, ${KIWI.FREQ_MIN} to ${KIWI.FREQ_MAX}, for example 14074`);
    if (!(width >= KIWI.WIDTH_MIN && centre - width/2 >= 0 && centre + width/2 <= KIWI.PASSBAND_MAX)) {
      throw new Error(`The passband must be at least ${KIWI.WIDTH_MIN} Hz wide and within 0 to ${KIWI.PASSBAND_MAX} Hz`);
    }
    if (!first && !this.#receivers.length) throw new Error('No address, and no list of receivers');
    this.stop();
    this.#settings = {freq, centre, width};
    this.#given = first;
    this.#closed = -1;
    this.#startList();
    this.#timer = setInterval(() => this.#look(), KIWI.STEP_MS);
    this.#connect();
  }

  stop() {
    clearInterval(this.#timer);
    this.#disconnect();
    this.#slot = null;
    this.#state = 'stopped';
  }

  /** goes on to another receiver, that one or any of the list */
  next(receiver = null) {
    if (!this.running) return;
    this.#disconnect();
    this.#slot = null;
    this.#redirects = 0;
    const before = this.#now?.label;
    if (receiver) this.#use(receiver);
    else for (let i = 0; i < 2; i++) {
      if (!this.#pick()) this.#startList(true);
      if (this.#now.label !== before) break;
    }
    this.#connect();
  }

  /** The audio of this receiver arrives so late, in s. Corrects the slot being received, too. */
  setDelay(label, delay) {
    if (!this.running || label !== this.#now.label || Math.abs(delay) > KIWI.DELAY_MAX) return;
    const later = Math.round((delay - this.#delay)*KIWI.RATE), s = this.#slot;
    this.#delay = delay;
    if (!s || !later) return;
    const moved = new Int16Array(KIWI.SLOT_SAMPLES);     // what is already in the slot belongs that much earlier
    if (later > 0) moved.set(s.samples.subarray(later));
    else moved.set(s.samples.subarray(0, KIWI.SLOT_SAMPLES + later), -later);
    s.samples = moved;
    s.at = Math.min(Math.max(s.at - later, 0), KIWI.SLOT_SAMPLES);
    s.placed = Math.min(s.placed, s.at);
  }

  // ---- which receiver, and when ----

  #tell(state, text = '', error = false) {
    this.#state = state;
    this.#onState({state, receiver: this.#now, text, error});
  }
  #use(receiver, random = false) {
    if (receiver.label !== this.#now?.label) this.#delay = 0;
    this.#now = receiver;
    this.#picked = random;
  }
  #startList(random = false) {
    this.#order = this.#receivers.filter(({label}) => label !== this.#given?.label);
    for (let i = this.#order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random()*(i + 1));
      [this.#order[i], this.#order[j]] = [this.#order[j], this.#order[i]];
    }
    this.#tried = 0;
    this.#anyAudio = false;
    if (this.#given && !random) { this.#use(this.#given); this.#tried = 1; } else this.#pick();
  }
  #pick() {
    const receiver = this.#order.pop();
    if (!receiver) return false;
    this.#use(receiver, true);
    this.#tried++;
    return true;
  }

  /** this receiver does not work: go on to the next one. noConnection: it did not even answer */
  #failed(why, noConnection = false) {
    const {label, host, guessed} = this.#now;
    this.#disconnect();
    if (noConnection && guessed) {
      this.#now = parseReceiver(`${host}:${KIWI.PORT}`);
      this.#connect();
      return;
    }
    this.#slot = null;
    this.#redirects = 0;
    let wait = KIWI.MOVE_ON_MS, text = `${label}: ${why}`;
    if (!this.#pick()) {
      if (!this.#anyAudio) { wait = KIWI.PASS_MS; text += `. None of ${this.#tried} receivers gave audio, starting again in ${wait/1000} s`; }
      this.#startList();
    }
    this.#retryAt = performance.now() + wait;
    this.#tell('waiting', text, true);
  }

  /** a receiver that is full can name another one */
  #redirected(to) {
    const receiver = parseReceiver(to);
    if (!receiver) this.#failed(`it sends us to "${to}", which is not an address`);
    else if (++this.#redirects > KIWI.REDIRECTS) this.#failed(`${KIWI.REDIRECTS} redirects, and no receiver`);
    else {
      const text = `${this.#now.label} sends us to ${receiver.label}`;
      this.#disconnect();
      this.#slot = null;
      this.#use(receiver);
      this.#retryAt = performance.now() + KIWI.REDIRECT_MS;
      this.#tell('waiting', text);
    }
  }

  #connect() {
    const {host, port, secure, label} = this.#now;
    this.#offset = this.#rate = this.#step = this.#last = this.#level = 0;
    this.#range = KIWI.RANGE_KHZ;
    this.#anchor = null;
    this.#closed = -1;                     // another receiver may go on in the same slot
    this.#connectAt = performance.now();
    this.#tell('connecting', `connecting to ${label}${this.#picked ? ', chosen at random' : ''}`);
    let socket;
    try {
      socket = new WebSocket(`${secure ? 'wss' : 'ws'}://${host}:${port}/${Math.floor(Date.now()/1000)}/SND`);
    } catch (error) {                      // a page with https may not connect without it
      this.#failed(error.message);
      return;
    }
    socket.binaryType = 'arraybuffer';
    socket.onopen = () => this.#send('SET auth t=kiwi p=');
    socket.onmessage = ({data}) => { if (socket === this.#socket) this.#receive(typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data)); };
    socket.onclose = () => {
      if (socket !== this.#socket) return;
      if (this.#state === 'connecting') this.#failed('no connection', true); else this.#failed('it closed the connection');
    };
    this.#socket = socket;
  }
  #disconnect() {
    const socket = this.#socket;
    this.#socket = null;                   // so that nothing it still does counts
    socket?.close();
  }
  #send(text) { if (this.#socket?.readyState === WebSocket.OPEN) this.#socket.send(text); }

  /** Several times a second. A browser slows this down for a page in the background, so receiving does not depend on it. */
  #look() {
    const now = performance.now(), s = this.#slot;
    if (s && Date.now()/1000 > (s.number + 1)*KIWI.SLOT_SECONDS + this.#delay + KIWI.FLUSH_S) this.#closeSlot();
    if (this.#state === 'waiting') { if (now >= this.#retryAt) this.#connect(); }
    else if (this.#state === 'connecting') { if (now - this.#connectAt > KIWI.CONNECT_MS) this.#failed('no answer', true); }
    else if (this.#state === 'receiving' && now - this.#audioAt > KIWI.STALL_MS) this.#failed(`no audio for ${KIWI.STALL_MS/1000} s`);
    else this.#keepAlive(now);
  }
  #keepAlive(now) {
    if (now - this.#keepaliveAt < KIWI.KEEPALIVE_MS) return;
    this.#keepaliveAt = now;
    this.#send('SET keepalive');
  }

  // ---- messages of the receiver ----

  #receive(bytes) {
    if (bytes.length <= KIWI.TAG) return;
    const tag = String.fromCharCode(...bytes.subarray(0, KIWI.TAG)), rest = bytes.subarray(KIWI.TAG), socket = this.#socket;
    if (tag === 'SND') this.#hear(rest);
    else if (tag === 'MSG') {
      for (const word of new TextDecoder().decode(rest.subarray(1)).split(' ')) {
        if (socket !== this.#socket) return;                       // the word before has ended the connection
        const at = word.indexOf('=');
        this.#answer(at < 0 ? word : word.slice(0, at), at < 0 ? '' : word.slice(at + 1));
      }
    }
  }

  #answer(name, value) {
    const number = Number.parseFloat(value) || 0;
    if (name === 'audio_rate') this.#send(`SET AR OK in=${Math.trunc(number)} out=44100`);
    else if (name === 'sample_rate') {
      if (Math.abs(number - KIWI.RATE) > KIWI.RATE_SPREAD) { this.#failed(`its audio has ${Math.round(number)} samples/s, only ${KIWI.RATE} are supported`); return; }
      this.#rate = number;
      for (const text of ['squelch=0 max=0', 'genattn=0', 'gen=0 mix=-1', `ident_user=${KIWI.USER}`]) this.#send(`SET ${text}`);
      if (!this.#tune()) return;
      for (const text of ['agc=1 hang=0 thresh=-100 slope=6 decay=1000 manGain=50', 'compression=0', 'keepalive']) this.#send(`SET ${text}`);     // compressing would add noise
      this.#keepaliveAt = performance.now();
    }
    else if (name === 'bandwidth') { if (number > 0) this.#range = number/1000; }
    else if (name === 'freq_offset') { const changed = this.#offset !== number; this.#offset = number; if (changed && this.#rate) this.#tune(); }
    else if (name === 'too_busy') this.#failed(`all ${value} places are taken`);
    else if (name === 'monitor') this.#failed('all places are taken');
    else if (name === 'ip_limit') this.#failed(`your address has used up its ${Math.trunc(number)} minutes for today`);
    else if (name === 'badp') { if (number) this.#failed(BAD_PASSWORD[number] ?? `it refused the connection (badp=${number})`); }
    else if (name === 'down') this.#failed('it is switched off');
    else if (name === 'redirect') this.#redirected(decodeText(value));
  }

  #tune() {
    const {freq, centre, width} = this.#settings, khz = freq - this.#offset;        // a converter in front of the receiver
    if (khz < 0 || khz > this.#range) { this.#failed(`it does not receive ${freq} kHz`); return false; }
    this.#send(`SET mod=usb low_cut=${Math.round(centre - width/2)} high_cut=${Math.round(centre + width/2)} freq=${khz.toFixed(3)}`);
    return true;
  }

  #hear(bytes) {
    const [flags] = bytes;
    if (bytes.length <= KIWI.HEADER || flags & KIWI.STEREO) return;
    this.#level = KIWI.METER_SCALE*(bytes[KIWI.METER] << 8 | bytes[KIWI.METER + 1]) + KIWI.METER_ZERO;
    this.#audioAt = performance.now();
    if (this.#state !== 'receiving') {
      this.#anyAudio = true;
      this.#redirects = 0;
      this.#tell('receiving');
    }
    const data = bytes.subarray(KIWI.HEADER);
    let samples;
    if (flags & KIWI.ADPCM) {
      samples = new Int16Array(2*data.length);
      data.forEach((byte, i) => { samples[2*i] = this.#uncompress(byte & 15); samples[2*i + 1] = this.#uncompress(byte >> 4); });
    } else {
      const view = new DataView(data.buffer, data.byteOffset, data.length), little = (flags & KIWI.LITTLE) !== 0;
      samples = Int16Array.from({length: data.length >> 1}, (_, i) => view.getInt16(2*i, little));
    }
    this.#keepAlive(this.#audioAt);
    this.#place(samples);
  }
  #uncompress(code) {
    const s = ADPCM_STEP[this.#step], size = (s >> 3) + (code & 1 ? s >> 2 : 0) + (code & 2 ? s >> 1 : 0) + (code & 4 ? s : 0);
    this.#step = Math.min(Math.max(this.#step + ADPCM_MOVE[code & 7], 0), ADPCM_STEP.length - 1);
    this.#last = Math.min(Math.max(this.#last + (code & 8 ? -size : size), -32768), 32767);
    return this.#last;
  }

  // ---- slots ----

  #closeSlot() {
    const s = this.#slot;
    if (!s) return;
    this.#slot = null;
    this.#closed = s.number;
    if (s.placed < KIWI.LEAST_S*KIWI.RATE) return;
    const coverage = Math.min(s.placed/KIWI.SLOT_SAMPLES, 1);
    this.#onSlot({slot: s.number*KIWI.SLOT_SECONDS*1000, samples: s.samples, coverage, level: s.levels/s.pieces, delay: this.#delay, receiver: this.#now});
  }

  /** puts samples that have just arrived where they belong; see the top */
  #place(samples) {
    const n = samples.length, rate = this.#rate || KIWI.RATE, now = Date.now()/1000, clock = performance.now(), SIZE = KIWI.SLOT_SAMPLES;
    if (this.#anchor === null) {
      this.#anchor = now - n/rate;
      this.#count = 0;
      this.#leastLate = Infinity;
      this.#windowAt = clock;
    }
    let late = now - (this.#anchor + (this.#count + n)/rate);
    if (late < 0) { this.#anchor += late; late = 0; }
    this.#leastLate = Math.min(this.#leastLate, late);
    if (clock - this.#windowAt >= KIWI.WINDOW_MS) {
      if (this.#leastLate > KIWI.DRIFT_S) this.#anchor += this.#leastLate;
      this.#leastLate = Infinity;
      this.#windowAt = clock;
    }
    const time = this.#anchor + this.#count/rate - this.#delay;
    this.#count += n;
    let number = Math.floor(time/KIWI.SLOT_SECONDS), at = Math.round((time - number*KIWI.SLOT_SECONDS)*KIWI.RATE);
    if (this.#slot && this.#slot.at < SIZE && Math.abs((number - this.#slot.number)*SIZE + at - this.#slot.at) < KIWI.SLIP_S*KIWI.RATE) {
      number = this.#slot.number;          // go on at the end of the last samples
      at = this.#slot.at;
    }
    for (let i = 0; i < n; i++, at++) {
      if (at >= SIZE) {                    // the next slot starts at its exact time
        at = Math.round((time + i/rate - (number + 1)*KIWI.SLOT_SECONDS)*KIWI.RATE);
        if (at < 0) { at = SIZE; continue; }
        number++;
      }
      if (number !== this.#slot?.number) {
        if (number <= this.#closed || number < (this.#slot?.number ?? 0)) continue;       // the anchor went back over the end of a slot
        this.#closeSlot();
        this.#slot = {number, samples: new Int16Array(SIZE), at: 0, placed: 0, levels: 0, pieces: 0};
      }
      this.#slot.samples[at] = samples[i];
      this.#slot.placed++;
      this.#slot.at = at + 1;
    }
    if (this.#slot) { this.#slot.levels += this.#level; this.#slot.pieces++; }
  }
}
function decodeText(text) { try { return decodeURIComponent(text); } catch { return text; } }

/** How late does the audio of a receiver arrive? Most stations send at the right time, so it is the median of the time offsets
 * of their messages. */
class DelayFinder {
  #label = null; #late = []; #empty = 0;

  /** messages of a slot of the receiver, whose audio was corrected by delay; those that were expected say nothing new about it; coverage: how much of the slot was there. Returns the new delay in s, or null to keep it. */
  add(label, delay, messages, coverage = 1) {
    if (label !== this.#label) { this.#label = label; this.#late = []; this.#empty = 0; }
    this.#late = [...this.#late, ...messages.filter(({expected}) => !expected).map(({dt}) => delay + dt)].slice(-KIWI.DELAY_KEEP);
    if (messages.length) this.#empty = 0; else if (coverage >= KIWI.COVER_MIN) this.#empty++;
    if (this.#late.length < KIWI.DELAY_MESSAGES) {
      if (this.#empty < KIWI.DELAY_EMPTY) return null;
      this.#empty = 0;
      return delay > 0 ? 0 : KIWI.DELAY_GUESS;
    }
    const sorted = [...this.#late].sort((a, b) => a - b), n = sorted.length, median = (sorted[n >> 1] + sorted[(n - 1) >> 1])/2;
    return Math.abs(median - delay) < KIWI.DELAY_STEP ? null : median;
  }
}
