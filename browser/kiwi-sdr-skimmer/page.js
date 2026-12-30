// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// page.js -- the KiwiSDR page. The browser connects to a receiver, and every slot is decoded in a worker. kiwi.js has the
// connection, and ../common.js the rest.
'use strict';

const SETTINGS_KEY = 'express8js-kiwi';
const SLOTS_WAITING = 4;                   // no slot waits longer than this to be decoded
const ANY = -1;                            // in the list of receivers: any of them
const ANY_TEXT = 'random from the list';
const BANDS = [['160 m', 1840], ['80 m', 3573], ['60 m', 5357], ['40 m', 7074], ['30 m', 10136], ['20 m', 14074], ['17 m', 18100], ['15 m', 21074],
  ['12 m', 24915], ['10 m', 28074]];         // FT8 on each band, kHz
const INPUTS = ['freq', 'centre', 'width', 'address', 'depth'];

// a page with https may connect only to receivers with https
const SECURE = location.protocol === 'https:';
const secureOnes = parseReceiverList(KIWI_RECEIVERS_HTTPS), secureHosts = new Set(secureOnes.map(({host}) => host));
const receivers = SECURE ? secureOnes : [...secureOnes, ...parseReceiverList(KIWI_RECEIVERS).filter(({host}) => !secureHosts.has(host))];
const delays = new DelayFinder();
const slots = new Map();                   // what is known about the slots that are being decoded
let problem = '';                          // why the last receiver failed
let pictured = '';                         // the station whose sound is in the picture
const source = new KiwiSource(receivers, {onSlot, onState});

const isReceiving = () => source.running;
const isWanted = slot => slots.get(slot)?.station === pictured;        // not if it comes from the station before
const decibels = level => `${level.toFixed(0)} dBm`;

const stationOf = (label, freq) => `${label}  ${freq} kHz`;

function onSlot({slot, samples, ...about}) {
  const {receiver} = about;
  for (const old of slots.keys()) if (old < slot - SLOTS_WAITING*SLOT_MS) slots.delete(old);
  slots.set(slot, {...about, station: stationOf(receiver.label, source.freq)});
  requestDecode(slot, samples, `${stationOf(receiver.label, source.freq)} ${about.delay.toFixed(1)}`);
}

function onDecoded({slot, messages}) {
  const about = slots.get(slot);
  if (!about) return;
  const {receiver: {label}, station, coverage, level, delay} = about;
  if (isWanted(slot)) {
    $('listed').textContent += `  ${station}`;
    $('info').textContent += `, ${label}, ${decibels(level)}${coverage < 0.995 ? `, ${Math.round(100*coverage)}% of the slot received` : ''}`
      + `${Math.abs(delay) > KIWI.SLIP_S ? `, sound ${Math.abs(delay).toFixed(1)} s ${delay > 0 ? 'late' : 'early'}, corrected` : ''}`;
  }
  const better = delays.add(label, delay, messages, coverage);
  if (better !== null) source.setDelay(label, better);
}

function onState({state, text, error}) {
  if (error) problem = text;
  else if (state === 'receiving') { problem = ''; showStation(); }
  if (state !== 'receiving') setStatus(error || !problem ? text : `${text} (${problem})`, error);
  showReceiver();
  const station = stationOf(source.receiver.label, source.freq);
  if (station !== pictured) { pictured = station; clearPicture(); }      // nobody should take it for a picture of the new one
}

const showStation = () => setStatus(`${source.receiver.label} · ${source.freq} kHz · ${decibels(source.level)}`);

/** the list of bands shows the one of the frequency */
function showBand() { $('band').value = BANDS.some(([, khz]) => khz === $('freq').valueAsNumber) ? String($('freq').valueAsNumber) : ''; }

/** an address without http:// or https:// is taken as the page's own kind */
const readAddress = text => parseReceiver(SECURE && !text.includes('://') && text.trim() ? `https://${text.trim()}` : text);

/** the list shows the receiver in use */
function showReceiver() {
  const list = $('receivers'), index = source.running ? receivers.findIndex(({label}) => label === source.receiver.label)
    : receivers.findIndex(({label}) => label === readAddress($('address').value)?.label);
  list.options[0].textContent = source.running && index < 0 ? `${source.receiver.label} (not in the list)` : ANY_TEXT;
  if (document.activeElement !== list || source.running) list.value = String(index);
}

function start(first) {
  const [freq, centre, width] = ['freq', 'centre', 'width'].map(id => $(id).valueAsNumber);
  if (Number.isNaN(freq)) { setStatus('Enter the dial frequency in kHz; FT8 on 20 m is 14074', true); $('freq').focus(); return; }
  if (SECURE && first && !first.secure) {
    setStatus('This page has https, so it can only connect to receivers with https. Opened from a folder it can use all.', true);
    return;
  }
  problem = '';
  pictured = '';                           // so that the old picture goes, also for the same station
  try {
    source.start({freq, centre, width, first});
  } catch (error) {
    setStatus(error.message, true);
    return;
  }
  saveSettings();
  showButtons();
}
function stop() {
  source.stop();
  showReceiver();
  showButtons();
  setStatus('Stopped');
}
function showButtons() {
  $('listen').textContent = source.running ? 'Stop' : 'Start';
  $('listen').classList.toggle('on', source.running);
  $('next').disabled = !source.running || !receivers.length;
  $('address').disabled = source.running;
}

// ---- settings --------------------------------------------------------------------------------

function saveSettings() { store.set('localStorage', SETTINGS_KEY, JSON.stringify(Object.fromEntries(INPUTS.map(id => [id, $(id).value])))); }
function loadSettings() {
  try {
    const saved = JSON.parse(store.get('localStorage', SETTINGS_KEY)) ?? {};
    for (const id of INPUTS) if (typeof saved[id] === 'string') $(id).value = saved[id];
  } catch { /* none that can be read */ }
}

// ---- controls --------------------------------------------------------------------------------

$('listen').onclick = () => {
  if (source.running) { stop(); return; }
  const text = $('address').value.trim(), first = text ? readAddress(text) : null;
  if (text && !first) { setStatus(`"${text}" is not an address`, true); $('address').focus(); return; }
  start(first);
};
$('next').onclick = () => { problem = ''; source.next(); };
$('receivers').onchange = () => {
  const receiver = receivers[Number($('receivers').value)] ?? null;
  if (source.running) { problem = ''; source.next(receiver); return; }
  $('address').value = !receiver ? '' : receiver.secure ? receiver.label : `http://${receiver.label}/`;
  saveSettings();
};
$('address').oninput = showReceiver;
$('band').onchange = () => {
  if (!$('band').value) return;
  $('freq').value = $('band').value;
  $('freq').onchange();
};
$('freq').oninput = showBand;
for (const id of ['freq', 'centre', 'width']) $(id).onchange = () => {
  showBand();
  if (source.running) start(source.receiver); else saveSettings();
};
$('depth').onchange = saveSettings;
for (const id of ['freq', 'address']) $(id).onkeydown = ({key}) => { if (key === 'Enter' && !source.running) $('listen').click(); };

if (SECURE) $('address').placeholder = 'https://host/ or empty: any from the list';
$('receivers').append(new Option(ANY_TEXT, ANY), ...receivers.map(({label}, i) => new Option(label, i)));
$('band').append(new Option('other', ''), ...BANDS.map(([name, khz]) => new Option(`${name} – ${khz}`, khz)));
loadSettings();
showBand();
showReceiver();
setInterval(() => {                        // the S-meter
  if (source.current && !document.hidden && !$('status').classList.contains('error')) showStation();
}, STATUS_MS);
