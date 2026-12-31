# express8js: FT8 decoder and encoder in JavaScript

express8js decodes 15-second FT8 recordings and makes FT8 signals, in plain JavaScript for
Node.js and [browsers](#browser). There is nothing to compile, and it needs no other packages.
Two [web pages](#browser) decode live. Try them, there is nothing to install:

- **[FT8 decoder](https://ulterior.github.io/express8js/browser/decoder/)**: from a sound input, another browser tab or a recording
- **[KiwiSDR FT8 decoder](https://ulterior.github.io/express8js/browser/kiwi-sdr-skimmer/)**: from a KiwiSDR receiver on the internet

**Decodes signals down to about -23 dB SNR, up to about 1.8 dB weaker than the standard WSJT-X decoder does.** See
[Sensitivity](https://github.com/Ulterior/express8c#sensitivity) of the C version, which finds the same.

**New in 1.7.1: more expected messages.** When a station has just called `CQ` or ended a contact, the KiwiSDR page now also looks for the stations that may
[call it](#expected-messages). In 2,693 slots express8c found 1,009 messages more and 18 less. The [mark](#browser) of these confirmed predictions is now `^` instead of
`+`, which looked like a part of the report. `*` still marks what only the deep search found.

**New in 1.7: the [KiwiSDR page](#live-from-a-kiwisdr) finds about 15% more with extra deep.** It remembers what the last slots have brought and
looks for [messages that are expected](#expected-messages), such as the next `CQ` of a station that has faded, or its `73`. In your
own program, give the decoder a [`Memory`](#expected-messages). Single recordings decode as before. Messages with `CQ`, `DE` or `QRZ` where the
sender should be, which were always false, are no longer shown, and callsigns such as `W1MA/1MA` get their country.

**New in 1.6: `--extra-deep` finds 2% more in busy slots,** as [express8c 1.6.0](https://github.com/Ulterior/express8c/blob/main/OPTIMIZATIONS.md#overlapping-stations-together-version-16)
does. It takes stations that overlap out of the recording together, which uncovers weaker ones below them. In 4,293 slots from KiwiSDR receivers express8c
found 2,540 messages more than before and missed 17. In 148 of these slots express8js finds exactly the same messages. In busy slots it takes about 6% longer. Without
the option nothing changes.

**New in 1.5: `--extra-deep` takes about 9% less time.** It
[gives up early](https://github.com/Ulterior/express8c/blob/main/OPTIMIZATIONS.md#giving-up-early) on candidates that cannot be decoded.
In 158 busy slots from KiwiSDR receivers it found as many messages as 1.4.1 (2 lost, 2 new), and in 1,139 slots
as many as express8c 1.5.0, about 51,000. Everything without `--extra-deep` stays the same.

**New in 1.4: faster with several processor cores, and fewer false messages.** A [`ParallelDecoder`](#decode-with-several-workers) shares the
work with up to 4 workers, in Node.js and in browsers, and finds the same messages. The pages use it, and the program with `--extra-deep`.
There are fewer
[false messages](https://github.com/Ulterior/express8c/blob/main/OPTIMIZATIONS.md#more-kinds-of-false-messages) such as `TH0UGZ KL0KTJ/R KC39`
or `CQ 98E6TVYNCR5`, and a message appears only once if its hashed callsign becomes known within the slot. Depth 3 with `--extra-deep` no longer
misses the few messages that only depth 3 found; it takes 12% longer for that.

**1.4.1 is faster and finds the same messages:** depth 2 takes about 16% less time than in 1.4.0, depth 3 20%, and
`--extra-deep` 30%, on one thread. With 4 workers it is 9%, 17% and 25 to 29%. The error correction, the channel tracker
and the subtraction of signals have faster code.

**New in 1.3: [`--extra-deep`](#--extra-deep) finds more, again without losing anything.** It copes better with other stations in the
way, and finds stations almost on top of a stronger one. A `*` marks what only it finds. `--cty.dat` adds the
[country of the caller](#country-of-the-caller), and `--json` prints the messages as [JSON](#json). The two [pages](#browser) use that
JSON, and have a checkbox for the country. 1.3.1 shows fewer
[false free texts](https://github.com/Ulterior/express8c/blob/main/OPTIMIZATIONS.md#false-free-texts) such as `4B+HUILPVLMHG`, also on the pages.

**New in 1.2: more signals at depth 2 and 3, and nothing gets lost.** A signal that does not decode gets a
[second try](https://github.com/Ulterior/express8c/blob/main/OPTIMIZATIONS.md#keep-everything-and-a-second-try), a little beside its best time and
frequency. Depth 3 and [`--extra-deep`](#--extra-deep) now keep every message that depth 2 finds. Version 1.1.1 found more because
it no longer [misses strong signals](#why-strong-signals-were-missed).

| Messages in the 54 test recordings | 1.1.0 | 1.1.1 | 1.2.0 | 1.3.0 | 1.4.0 | 1.5.0 | 1.6.0 | 1.7.0 | 1.7.1 |
|---|---|---|---|---|---|---|---|---|---|
| Depth 1 | 343 | 353 | 353 | 353 | 353 | 353 | 353 | 353 | 353 |
| Depth 2 | 403 | 417 | 430 | 430 | 430 | 430 | 430 | 430 | 430 |
| Depth 3 | 415 | 429 | 447 | 447 | 447 | 447 | 447 | 447 | 447 |
| Depth 2, `--extra-deep` | 444 | 458 | 481 | 490 | 490 | 490 | 491 | 491 | 491 |
| Depth 3, `--extra-deep` | 448 | 464 | 494 | 501 | 502 | 502 | 503 | 503 | 503 |

1.2.1 fixes the connection to about half of the KiwiSDR receivers, those at `proxy.kiwisdr.com`, and makes the KiwiSDR page work on
[GitHub Pages](#github-pages).

1.2.2 improves the two pages: the country of every station, a list of bands, and the picture as soon as a slot is complete, before the
messages. The decoder is the same as in 1.2.0.

1.2.3 shows the messages of the last slot in two columns, with their numbers in the picture, and also shows and decodes slots of which only a
part was received. The decoder is still the same.

**Also new in 1.2: [`browser/kiwi-sdr-skimmer`](#live-from-a-kiwisdr)**, a page that decodes live from a KiwiSDR. The page for sound
inputs and recordings has moved to [`browser/decoder`](#sound-inputs-and-recordings).

### Why strong signals were missed

It was a real bug, and WSJT-X's own code has it too. The search scores each frequency for signals starting near the
normal time, then checks only the best 1,000. The normal band has 1,217. A strong signal starting more than 0.4 s off
scores very badly there, so it could be among the 217 never checked. Since version 1.1.1 all of them are checked.
That found 10 to 16 more messages in the 54 test recordings and lost none.
[More about it](https://github.com/Ulterior/express8c/blob/main/OPTIMIZATIONS.md#strong-signals-that-were-missed)

### Example and speed

![The decoder page: a spectrogram with 25 decoded messages, and the list of the messages](browser/decoder/screenshot.png)

**Decoding speed comparison** on 2 cores of an Intel Xeon server (virtual machine, 8 GB of memory, Linux x64):

| Project | Depth 1 ST | Depth 2 ST | Depth 3 ST | Depth 1 MT4 | Depth 2 MT4 | Depth 3 MT4 |
|---|---|---|---|---|---|---|
| [express8c](https://github.com/Ulterior/express8c) (C) | 15 ms | 34 ms | 75 ms | 9 ms | 20 ms | 44 ms |
| [express8js](https://github.com/Ulterior/express8js) (JavaScript, Node.js 22) | 114 ms | 240 ms | 504 ms | 94 ms | 214 ms | 402 ms |
| [express8net](https://github.com/Ulterior/express8net) (C#, .NET 10) | 45 ms | 96 ms | 175 ms | 25 ms | 54 ms | 99 ms |
| [express8java](https://github.com/Ulterior/express8java) (Java 25, vector instructions) | 35 ms | 79 ms | 153 ms | 19 ms | 45 ms | 93 ms |
| [express8rust](https://github.com/Ulterior/express8rust) (Rust) | 19 ms | 43 ms | 91 ms | 11 ms | 26 ms | 53 ms |

ST is 1 thread and MT4 is 4 threads, which share the 2 cores here. The times are averages per 15-second recording over the
54 test recordings, for the decoding alone, once the program has warmed up. In express8js, 4 workers
help the main thread.

All find the same messages: 430 at depth 2 and 447 at depth 3.

With `--extra-deep` all of them find 491 at depth 2 and 503 at depth 3 since version 1.6.0:

| Project | Depth 2 ST | Depth 3 ST | Depth 2 MT4 | Depth 3 MT4 |
|---|---|---|---|---|
| [express8c](https://github.com/Ulterior/express8c) (C) | 126 ms | 207 ms | 74 ms | 117 ms |
| [express8js](https://github.com/Ulterior/express8js) (JavaScript, Node.js 22) | 820 ms | 1255 ms | 640 ms | 915 ms |
| [express8net](https://github.com/Ulterior/express8net) (C#, .NET 10) | 284 ms | 423 ms | 160 ms | 232 ms |
| [express8java](https://github.com/Ulterior/express8java) (Java 25, vector instructions) | 264 ms | 403 ms | 151 ms | 235 ms |
| [express8rust](https://github.com/Ulterior/express8rust) (Rust) | 160 ms | 254 ms | 94 ms | 146 ms |

It is a translation of [express8c](https://github.com/Ulterior/express8c), the C version. On
the 54 test recordings, both print exactly the same results at every depth.

**Contents:**
[Quick start](#quick-start) ·
[Library](#library) ·
[Browser](#browser) ·
[Files to download](#files-to-download) ·
[Decoder program](#decoder-program) ·
[Spectrogram](#spectrogram) ·
[Encoder program](#encoder-program) ·
[Speed](#speed) ·
[Tests](#tests) ·
[Troubleshooting](#troubleshooting) ·
[License and credits](#license-and-credits)

## Quick start

You need [Node.js](https://nodejs.org) 18.3 or later, and git:

```sh
git clone https://github.com/Ulterior/express8js
cd express8js
node bin/decode.js test/recordings/240822_182015.wav 2
```

```
filename, index, message, sync, SNR, dr, freq, nap, qual
test/recordings/240822_182015.wav, 0, UA3LID RW3DW KO84, 85.9, 4, 0.5, 908.9, 0, 1.00
test/recordings/240822_182015.wav, 1, CQ G0FHM JO02, 26.4, 0, 0.5, 577.6, 0, 1.00
test/recordings/240822_182015.wav, 2, F5OYA/P RX3VF R-09, 22.4, -10, 1.1, 1031.2, 0, 0.92
...
elapsed 0.560 s
```

The `2` is the [depth](#depth). To find the most, add [`--extra-deep`](#--extra-deep):

```sh
node bin/decode.js test/recordings/240822_182015.wav 2 --extra-deep
```

`npm install -g express8js` installs the two programs as `express8js-decode` and
`express8js-encode`.

## Library

In your own project:

```sh
npm install express8js
```

```js
import {readFileSync, writeFileSync} from 'node:fs';
import {Decoder, encode, readWav, writeWav} from 'express8js';

const decoder = new Decoder();             // keep it from slot to slot: it remembers callsigns

const {samples} = readWav(readFileSync('slot.wav'));     // 12000 samples per second, mono
for (const {message, snr, dt, freq} of decoder.decode(samples, {depth: 2})) {
  console.log(snr, dt.toFixed(1), freq, message);
}

writeFileSync('cq.wav', writeWav([encode('CQ G0ABC IO91', {freq: 1500, rate: 48000})], 48000));
```

In a CommonJS project, use `const {Decoder} = require('express8js')`. The package has the types for
TypeScript and for your editor. If you share a program that contains express8js, its
[license](#license-and-credits) applies to the whole program.

### `decoder.decode(samples, options)`

`samples` is one 15-second slot, from the slot boundary on (seconds 0, 15, 30 or 45): 12000
samples per second as an `Int16Array`, or as numbers from -1 to 1. A shorter recording is
filled up with silence, and a longer one is cut.

| Option | Default | Meaning |
|---|---|---|
| `depth` | 2 | 1, 2 or 3: how hard to search, see [Depth](#depth) |
| `low`, `high` | 200, 4000 | Band to search in Hz, for the lowest tone of a signal, from 100 to 4910 |
| `qsoFreq` | 1500 | Signals within 10 Hz of this frequency are tried first |
| `extraDeep` | `false` | Decode weaker signals; takes longer and needs depth 2 or 3, see [below](#--extra-deep) |
| `apriori` | `false` | Use what is known about your contact, see below |
| `myCall`, `hisCall` | | Callsigns, for `apriori` |
| `qsoState` | 0 | How far the contact has got, for `apriori` |
| `memory`, `slot` | | For slots that follow each other: also look for [expected messages](#expected-messages) |

It returns an array of messages in the order they were decoded, at most 200:

| Field | Meaning |
|---|---|
| `message` | Decoded text |
| `snr` | Signal-to-noise ratio in dB in 2500 Hz bandwidth, not below -24 |
| `dt` | Start time in seconds relative to the nominal start, which is 0.5 s into the slot |
| `freq` | Frequency of the lowest tone in Hz |
| `sync` | Strength of the synchronisation tones relative to the noise |
| `quality` | Near 1 is a clean decode, near 0 or negative is marginal and more likely false |
| `ap` | Type of a-priori information used, 0 if none |
| `extraDeep` | `true` if only the extra deep steps found it |
| `expected` | `true` for an [expected message](#expected-messages) |

`decode(samples, options)` does the same with a new decoder each time.

### Known callsigns (`apriori`)

When you wait for an answer, most of the next message is known already. With `apriori` the
decoder uses that to find weaker signals near `qsoFreq`. In a test with 240 signals at -22.5 dB
it decoded 138 instead of 10, and together with `extraDeep` 215 instead of 150.

```js
decoder.decode(samples, {apriori: true, myCall: 'LY1H', hisCall: 'K1ABC', qsoFreq: 1210, qsoState: 3});
```

| `qsoState` | You are | It looks for |
|---|---|---|
| 0 | calling CQ, or listening | `CQ`, and messages to you |
| 1, 2 | replying, or sending a report | messages to you, and those from the other station |
| 3, 4 | sending `R` and a report, or `RR73` | messages from the other station, and exactly `RRR`, `73` and `RR73` |
| 5 | sending `73` | messages from the other station, `CQ`, and messages to you |

### Expected messages

To read a message that can be anything, a signal needs a certain strength. To tell whether a message that is known already is there takes much
less. A `Memory` keeps what was received. After each slot the decoder then looks for the stations of the last 2 minutes that it has not heard now, with the
messages they may send:

- what they have sent before,
- the next steps of their contacts: a report from -26 to +24 dB with or without `R`, `RRR`, `RR73`, `73`,
- `CQ` with their locator,
- a call to each station that has called `CQ` or ended a contact in one of the last two slots of the other half of the minute, if the locator of the caller is known.

It looks near the frequency where the station itself was sending, and on that of its partner. A station that was never heard before cannot be found in this way.

```js
import {Decoder, Memory} from 'express8js';

const decoder = new Decoder(), memory = new Memory();
function decodeSlot(samples, startTime) {              // one slot after the other
  const slot = Math.round(startTime / 15000);          // startTime: a Date, or UTC in milliseconds
  return decoder.decode(samples, {depth: 3, extraDeep: true, memory, slot});
}
```

- A `ParallelDecoder` takes the same options.
- For an expected message, `sync` tells how far it is above chance, in standard deviations, and `quality` the share of the symbols whose strongest
  tone is the right one.
- Call `memory.clear()` when the receiver or the band changes. The locators of the stations stay.
- Use it with `extraDeep`. It works without, too, but was not measured there.

In 2,453 slots from KiwiSDR receivers, depth 3 with extra deep, express8c found 92,134 messages, and 14,634 expected ones on top (15.9%). About 1 to 2 in 1,000 of
these are false, and at most 1 in 20 of the calls to a station that has just called `CQ` or ended a contact, which are 4% of them. express8js finds practically the same: in 240 of these slots 12,385 messages and 1,464 expected ones, where express8c finds 12,386 and
1,457. Only a few borderline signals differ. The search takes a few percent more time.
[How that was measured](https://github.com/Ulterior/express8c/blob/main/OPTIMIZATIONS.md#expected-messages-version-17)

### Other functions

| Function | Does |
|---|---|
| `encode(message, {freq, rate})` | The audio of a message: 12.64 s, from -1 to 1. Start it 0.5 s after the slot boundary. |
| `messageTones(message)` | The 79 tones, 0 to 7 |
| `readWav(data)`, `writeWav(channels, rate)` | Mono 16-bit WAV files as bytes, or one array per channel for writing |
| `resample(samples, from, to)` | Changes the sample rate, to 12000 if `to` is left out |
| `new Resampler(from, to)` | The same for sound that arrives in pieces, see [Browser](#browser) |
| `spectrogramPng(samples, messages, decoder.sync, settings)` | A [picture](#spectrogram) as a PNG file. Node.js only. |
| `messageJson(message, about, countries)` | A message as a line of [JSON](#json), as the program prints it. `about` goes in front, for example `{file, index}`; `countries` adds the caller. |
| `new Countries(text)`, `countries.find(callsign)` | Country, zones and position of a callsign. `text` is the content of [cty.dat](#country-of-the-caller). |
| `senderOf(message)` | The callsign of the station that sends a message, or `null` |
| `drawSpectrogram(…)` | The same as `{width, height, pixels, palette, levels}` |
| `decoder.calls.toString()`, `decoder.calls.load(text)` | Save and load the [callsigns](#hashed-callsigns) |

- `encode` and `messageTones` throw a `MessageError` if FT8 cannot send the text exactly. Its
  `sent` is what a receiver would show.

### Decode with several workers

A `ParallelDecoder` does the same as a `Decoder`, but shares the work with helpers in workers. Its `decode` returns a promise:

```js
import {ParallelDecoder} from 'express8js';

const decoder = new ParallelDecoder();     // keep it from slot to slot, too
const messages = await decoder.decode(samples, {depth: 3, extraDeep: true});
decoder.close();                           // at the end
```

It finds the same messages in the same order, with any number of helpers. How much faster it is depends on the band. These are times for one slot on
2 processor cores; with more cores it gains more:

| | `Decoder` | 2 helpers |
|---|---|---|
| The 54 test recordings, depth 2 | 0.29 s | 0.24 s |
| The 54 test recordings, depth 3 with `extraDeep` | 2.2 s | 1.4 s |
| A busy band with 60 messages, depth 2 | 1.0 s | 0.7 s |
| A busy band with 60 messages, depth 3 with `extraDeep` | 10.5 s | 6.0 s |

| Option | Default | Meaning |
|---|---|---|
| `workers` | the number of processor cores, at most 4 | Number of helpers; 0 does everything in the calling thread |
| `calls` | a new table | [Callsigns](#hashed-callsigns) to use |
| `createWorker` | | A function that starts a helper, for [bundled programs](#in-your-own-page) |

- Starting the helpers takes a few tenths of a second, once. For a single recording they only pay off with `extraDeep`.
- Each helper takes about 50 MB of memory. In Node.js, idle helpers do not keep the program running.
- If workers are not possible, or one fails, it goes on without them, and no message gets lost. `decoder.workers` is the number in use.
- The search for signals and their subtraction stay in the calling thread. In a server or an interactive program, do all of it in a worker of
  your own, so that nothing else has to wait:

```js
// decode-worker.js:  new Worker('./decode-worker.js'), then postMessage(samples)
import {parentPort} from 'node:worker_threads';
import {ParallelDecoder} from 'express8js';

const decoder = new ParallelDecoder();
parentPort.on('message', async samples => parentPort.postMessage(await decoder.decode(samples)));
```

## Browser

The [release](https://github.com/Ulterior/express8js/releases) and this repository have two pages in the folder `browser`. Keep the
folder together: both use the files next to them.

Both show the messages of the last slot, with the numbers they have in the picture. After the strength there can be a mark:

| Mark | Meaning |
|---|---|
| none | Found by the normal decoder |
| `*` | Deep search: only [extra deep](#--extra-deep) found it |
| `^` | Confirmed prediction, only on the KiwiSDR page: the page [expected this message](#expected-messages) from what it had heard before, looked for it, and found it in the audio |

The checkbox *country* shows the country of the station that sends a message; point at a message for its zones and local time.

The decoder runs in a worker, with up to 4 more that [help it](#decode-with-several-workers). It sends the messages as the [JSON](#json) that the program prints with `--json`, and with the
checkbox on, `--cty.dat`. The countries are from [cty.dat](https://www.country-files.com) by Jim Reisert AD1C. For a newer one, replace the
file `cty.dat` in this repository and run `node tools/cty.mjs`, which makes `browser/cty.js`.

### Live from a KiwiSDR

![The KiwiSDR page: the last slot and its messages](browser/kiwi-sdr-skimmer/screenshot.png)

`browser/kiwi-sdr-skimmer/index.html` decodes live from a [KiwiSDR](http://kiwisdr.com), a receiver that its owner shares on the
internet. It needs no radio, no sound card and no server: the browser connects to the receiver by itself. Double-click the file, choose a
band or enter a frequency in kHz, and press *Start*. The picture comes at the end of each slot, also if a part of the slot was not received, and
the messages when it is decoded.

- **Receiver:** give an address, or leave it empty for any of the 849 in the list. While it runs, the list shows the one in use,
  and you can pick another one there. *Next* takes one at random. If a receiver is full, wants a password or stops, the page goes on to another one.
- **cf and bw:** centre and width of the passband in Hz.
- **Expected messages:** with extra deep the page also looks for [messages that are expected](#expected-messages) from the last 2 minutes. Such a
  confirmed prediction has a `^`. The page starts anew when the receiver, the band or the correction of late sound changes; only the locators stay.
- **Late sound:** what a receiver and the network delay is found from the messages and corrected, after the first ones were decoded.
- **The lists** are `kiwi_receivers.js`, and `kiwi_receivers_https.js` with the 36 receivers that have `https`; one address per line. The page
  remembers your settings.
- **On a page with `https`**, such as [GitHub Pages](#github-pages), it uses only the receivers with `https`, because browsers do not let
  such a page connect to the others. Opened from a folder, or from a web server with `http`, it uses all of them.
- The clock of the computer must be right to within about a second.

The page was tested in Chrome with a real receiver, and with a stand-in that plays recordings, which is where the picture comes from. `kiwi.js` is
the connection to the receiver by itself, for your own page.

### Sound inputs and recordings

`browser/decoder/index.html` is an FT8 decoder in one page. Everything runs in the browser, and no sound
leaves the computer. It can use:

- **the microphone** or another sound input, for a receiver connected to the computer
- **another browser tab**, for example with a WebSDR. Tick the box for the tab's sound when the
  browser asks what to share. Only Chrome, Edge and similar browsers can do this.
- **a recording**: drop it on the page. It can be a WAV file at any sample rate, or anything else
  the browser can play, and is taken to start on the slot boundary.

Double-click the file to open it, or put it on a web server. With HTTP the browser allows the
microphone and tab sound only on `localhost`; anywhere else use HTTPS.

The clock of the computer must be right to within about a second. Sound that arrives late, as from
a WebSDR, has the same effect as a clock that is fast. In the test recordings, a delay of up to
1.5 s costs a few percent of the messages, 2 s a quarter, and 2.5 s nearly all.

The page was tested in Chromium 158, but not in Firefox and Safari.

### GitHub Pages

Both pages are online there:

- https://ulterior.github.io/express8js/browser/decoder/
- https://ulterior.github.io/express8js/browser/kiwi-sdr-skimmer/

To host them yourself, choose *Settings → Pages → Deploy from a branch*, `main`, `/ (root)` in your fork. They are then at the same
addresses with your user name instead of `ulterior`.

### In your own page

`browser/express8js.js` is the library as one file. It sets the global variable `express8js`:

```html
<script src="express8js.js"></script>
<script>
  const decoder = new express8js.Decoder();
  async function show(file) {              // a File from <input type="file">
    const {samples} = express8js.readWav(await file.arrayBuffer());
    for (const {snr, message} of decoder.decode(samples)) console.log(snr, message);
  }
</script>
```

With Vite, webpack, esbuild and the like, use `import {Decoder} from 'express8js'` as in Node.js. A [`ParallelDecoder`](#decode-with-several-workers)
needs a small file of its own for the helpers there; without it, it works without helpers:

```js
// helper.js
import {startHelper} from 'express8js';
startHelper(self);
```

```js
const createWorker = () => new Worker(new URL('./helper.js', import.meta.url), {type: 'module'});
const decoder = new ParallelDecoder({createWorker});
```

- Decode in a worker, so that the page does not stop meanwhile, also with a `ParallelDecoder`: it can start its helpers from there. A worker loads the same file with
  `importScripts('express8js.js')`.
- Browsers deliver sound at 44100 or 48000 samples per second. A `Resampler` converts it piece by
  piece:

```js
const resampler = new express8js.Resampler(audioContext.sampleRate);
const samples = resampler.process(piece);            // one channel, as a Float32Array
```

## Files to download

Each of these files holds all the code it needs, and the folder `browser` holds the two [pages](#browser). They are attached to each
[release](https://github.com/Ulterior/express8js/releases), and in the folder `dist` of the npm
package. Each one also comes minified, about 60% smaller, as `express8js.min.js` and so on.

| File | For |
|---|---|
| `express8js.js` | `<script>` tags and workers in browsers |
| `express8js.browser.mjs` | `import` in browsers |
| `express8js.mjs` | `import` in Node.js |
| `express8js.cjs` | `require` in Node.js |
| `express8js-decode.mjs` | The [decoder program](#decoder-program): `node express8js-decode.mjs slot.wav 2`. For `--cty.dat` it needs `cty.dat` next to it. |
| `express8js-encode.mjs` | The [encoder program](#encoder-program) |

To make them from the source code, run `npm install` once and `npm run build` after each change.
That also updates `browser/express8js.js`, which both pages use.

## Decoder program

```
express8js-decode <wav> [depth] [hashtable_file] [--png[=FILE]] [--extra-deep] [--json] [--cty.dat[=FILE]] [--threads N]
```

| Argument | Default | Meaning |
|---|---|---|
| `<wav>` | required | Recording to decode: mono, 16-bit, 12000 samples per second |
| `depth` | 1, or 2 with `--extra-deep` | 1, 2 or 3: how hard to search, see [Depth](#depth) |
| `hashtable_file` | none | Remembers callsigns between runs, see [Hashed callsigns](#hashed-callsigns) |
| `--png` | off | Draw a [spectrogram](#spectrogram) next to the WAV, with the extension `.png` |
| `--png=FILE` | off | Draw it to `FILE` |
| `--extra-deep` | off | Decode weaker signals; takes longer, see [below](#--extra-deep) |
| `--json` | off | Print each message as a [JSON](#json) object |
| `--cty.dat` | off | Add the [country of the caller](#country-of-the-caller) |
| `--cty.dat=FILE` | off | The same with your own `cty.dat` |
| `--threads N` | 1, or up to 4 with `--extra-deep` | Number of [workers](#decode-with-several-workers); 1 does without them. `FT8_NTHREADS=N` in the environment does the same for all runs |

The `--` options can stand anywhere. The others go by position, so to give a callsign
file you must also give the depth. **The default depth of the program is 1, that of the library
is 2.**

To convert another recording with SoX:

```sh
sox input.wav -r 12000 -c 1 -b 16 slot.wav
```

### Output

One line per message goes to standard output, after a header line. The columns are the fields
of the [library](#decoderdecodesamples-options); `dr` is `dt`, `nap` is `ap` and `qual` is
`quality`. A `*` after the `SNR`, like `-24*`, stands for deep search: it marks messages that only [`--extra-deep`](#--extra-deep) found. At most 200 messages are
printed. The line `elapsed ...` and all error messages go to standard error.

### JSON

With `--json` each message is a JSON object on a line of its own, without a header line. If no message was found, nothing is printed:

```sh
node bin/decode.js test/recordings/240822_182015.wav 2 --json
```

```
{"file": "test/recordings/240822_182015.wav", "index": 0, "message": "UA3LID RW3DW KO84", "snr": 4, "dt": 0.5, "freq": 908.9, "sync": 85.9, "quality": 1.00, "extra_deep": false, "expected": false}
```

`extra_deep` is true where the other output has a `*`. `expected` is only true on the KiwiSDR page, for [expected messages](#expected-messages).

### Country of the caller

`--cty.dat` adds a last column with the country of the station that sends the message. It is empty if the country or the sender is
unknown, as in `<...>`:

```
test/recordings/240822_182015.wav, 1, CQ G0FHM JO02, 26.4, 0, 0.5, 577.6, 0, 1.00, England
```

With `--json` it adds more about the caller:

```
{"file": "test/recordings/240822_182015.wav", "index": 1, "message": "CQ G0FHM JO02", …, "caller": {"callsign": "G0FHM", "country": "England", "prefix": "G", "continent": "EU", "cq_zone": 14, "itu_zone": 27, "latitude": 52.77, "longitude": -1.47, "utc_offset": 0, "wae_only": false}}
```

Latitude north and longitude east are positive, `utc_offset` is in hours ahead of UTC, and `wae_only` is true if only the Worked All
Europe award counts it as a country. If the country is unknown, `caller` has only the callsign; if the sender is unknown, there is no `caller`.

The list is [cty.dat](https://www.country-files.com), next to the program. For a newer one, replace it or give `--cty.dat=FILE`.

### Depth

| Depth | How it works | Decodes in the 54 test recordings | Time per recording |
|---|---|---|---|
| 1 | One stage, basic error correction | 353 | 114 ms |
| 2 | Three stages, stronger error correction, a second try for signals that do not decode | 430 | 240 ms |
| 3 | All of depth 2, then weaker candidates and harder error correction on what is left | 447 | 504 ms |
| 2 `--extra-deep` | All of depth 2, then follows the phase of the signals that are left, see [below](#--extra-deep) | 491 | 820 ms |
| 3 `--extra-deep` | The same, and tries harder | 503 | 1255 ms |

The times are for a decoder that stays in memory, on the server described at the top.

### `--extra-deep`

Decodes signals that are 0.8 to 1.4 dB weaker than depth 2 does, and many more next to strong ones, but takes
about 3.5 times as long. It works in these steps:

1. It runs the normal decoder at depth 2 and keeps every message, so nothing it finds can get lost.
2. It takes these signals out of the recording with refined timing, and looks at what is left in another way. The normal
   soft decisions compare tones within groups of up to 3 symbols. Now the decoder follows the phase and strength of a signal
   through all 79 symbols.
3. If a signal is there but does not decode, it tries more: as if another station hit some of the tones, with the noise of each tone
   measured by itself, with both, and 5 or 10 ms beside the best time. At depth 3 it goes up to 15 ms and 0.5 Hz beside it.
4. It takes the signals out once more, in a way that leaves stations only a few Hz away in place, and looks again.
5. At depth 3 it looks at what is still left as depth 3 does without the option.
6. It takes the signals out a last time, those that overlap together, and looks once more.

In the output a `*` after the SNR, like `-24*`, marks the messages that only the steps 2 to 4 and 6 found.

Synthetic signals at depth 2, each decoded with and without the option:

| | Without | `--extra-deep` | Gain |
|---|---|---|---|
| Plain noise | 53.4% | 76.2% | +1.4 dB |
| Slow fading | 77.2% | 84.2% | +1.0 dB |
| Fast fading | 76.2% | 81.6% | +0.8 dB |
| Drift up to ±2 Hz | 62.3% | 73.0% | +0.9 dB |
| Noise pulses | 71.0% | 81.2% | +1.4 dB |
| Next to a strong signal | 66.7% | 84.0% | – |
| Busy band | 71.2% | 79.0% | – |

- In the 54 test recordings it finds 61 more messages than depth 2 and loses none. With depth 3 it finds 73 more.
- It works at depth 2 and 3. If you give no depth, the program uses depth 2.
- Of 33,974 synthetic signals it gained 3,695 at depth 2 and 4,159 at depth 3, and lost none that depth 2 finds.
- In 1,788 slots from a KiwiSDR it adds 3,699 messages to the 38,233 of depth 3. It misses one, a false one. (Measured with express8c.)
- False decodes in these 2,450 synthetic recordings: 16 at depth 2 instead of 6, and 17 at depth 3 instead of 11. In
  3,000 recordings of noise alone there were none.
- `--refine-fix` of earlier versions (`refineFix` in the library) still works at depth 2. Depth 3 and `--extra-deep` include it.

The synthetic signals were measured with the C version, which gives the same results in all 54 test
recordings. Its [OPTIMIZATIONS.md](https://github.com/Ulterior/express8c/blob/main/OPTIMIZATIONS.md#extra-deep-decoding-version-14)
has the method and all measurements.

### Hashed callsigns

FT8 shortens some callsigns to a hash. The decoder can show such a callsign only if it has heard
it in full before: `<...>` is not known, `<IK8HEQ>` was recognised. To remember callsigns from run
to run, give a file name after the depth and use the same file for each slot, in order of time:

```sh
for w in slots/*.wav; do express8js-decode "$w" 2 calls.txt; done
```

The file is created if it does not exist. It is the same format as in the C version.

### Exit codes

| Code | Meaning |
|---|---|
| 0 | Decoded, even if no message was found, or the picture or callsign file could not be written |
| 1 | The WAV file cannot be opened or has the wrong format, or `cty.dat` cannot be read |
| 2 | No arguments, an unknown option, or a wrong depth or number of threads |

## Spectrogram

```sh
node bin/decode.js test/recordings/241002_075830.wav 2 --png=busy.png
```

Frequency runs from left to right and time from top to bottom. Each message has a box around its
signal and a label with its index and text. The white curve at the bottom is the synchronisation
strength at each frequency, and the dotted line is the threshold for trying to decode.

| Setting in the library | Environment variable | Default | Meaning |
|---|---|---|---|
| | `FT8_SPECTROGRAM` | | File name. Same as `--png=FILE`, and takes precedence over it. |
| `low`, `high` | `FT8_SPEC_FMIN`, `FT8_SPEC_FMAX` | 0, 4000 | Frequency range in Hz, up to 6000. One pixel is 3.125 Hz. |
| `darkest`, `brightest` | `FT8_SPEC_MIN`, `FT8_SPEC_MAX` | -8, 24 | Levels in dB, relative to the noise, of the darkest and brightest colour |
| `rowPixels` | `FT8_SPEC_ROWPX` | 2 | Height in pixels of each 0.04 s, 1 to 8 |
| `evenOut` | `FT8_SPEC_FLATTIME` | off | Evens out level changes over time, such as noise bursts |
| `boxes`, `labels` | `FT8_SPEC_BOX`, `FT8_SPEC_LABELS` | on | Boxes and labels. `FT8_SPEC_MARKS=0` hides both. |
| `syncCurve` | `FT8_SPEC_SYNC` | on | The curve at the bottom |
| `syncMax`, `syncHeight` | `FT8_SPEC_SYNCMAX`, `FT8_SPEC_SYNCH` | 6, 90 | Value at the top of the curve, and its height in pixels |
| `ruler` | `FT8_SPEC_RULER` | on | The frequency scale |
| | `FT8_SPEC_DEBUG` | | File for a table of levels: column, Hz, noise, mean, maximum |

For on and off in the environment, use 1 and 0.

## Encoder program

`ft8` writes one message, and `multift8` writes many at different frequencies:

```
express8js-encode ft8      [options] <out.wav> <message>
express8js-encode multift8 [options] <out.wav> <messages.txt>
```

```sh
node bin/encode.js ft8 -r 12000 -b 1500 one.wav "CQ G0ABC IO91"
node bin/decode.js one.wav
```

| Option | Default | Used by | Meaning |
|---|---|---|---|
| `-r`, `--sample-rate N` | 48000 | both | 12000 or 48000. **The decoder needs 12000.** |
| `-b`, `--baseband F` | 1500 (`ft8`), 235 (`multift8`) | both | Frequency of the lowest tone in Hz, at least 51. For `multift8`, that of the first message. |
| `--speedup N` | 1 | `ft8` | Play `N` times faster, by giving the file `N` times the sample rate |
| `-c`, `--single-channel` | off | `multift8` | Mix all messages into one channel. **The decoder needs this.** |
| `--spacing N` | 55 | `multift8` | Distance between messages in Hz. An FT8 signal is 50 Hz wide. |
| `-v`, `--verbose` | off | both | Report progress on standard error |
| `--help` | | both | Show the options |

- Put the message in quotes. Without them, a report such as `-05` is taken as an option.
- FT8 has fixed message forms, such as `CQ G0ABC IO91`, `K1ABC W9XYZ -05` and `K1ABC W9XYZ RR73`.
  Any other text can have at most 13 characters: `TNX BOB 73 GL`. If FT8 cannot send the message
  exactly, no file is written, and the program shows what would have been sent.
- `multift8` reads one message per line, at most 254. `-` reads them from standard input.
- An existing file is never overwritten. `-` as the file name writes the WAV to standard output.
- The signal starts at the first sample, so the decoder shows a `dr` of -0.5.

| Exit code | Meaning |
|---|---|
| 0 | File written, or help shown |
| 1 | Wrong option or value, or the output file already exists |
| 2 | No arguments, or neither `ft8` nor `multift8` |
| 51 | The message cannot be sent as FT8 |
| 60 | The output file cannot be written |
| 70 | The message file cannot be read |
| 255 | The message file has no messages, or more than 254 |

## Speed

The table at the top compares the versions. The program takes about 0.3 s more, for starting Node.js
and for the first run of the code, which is always slower. A decoder that stays in memory uses about
170 MB. If you need more speed, [express8c](https://github.com/Ulterior/express8c) is 6 to 8 times
faster on one thread.

## Tests

```sh
npm test
```

The tests decode the 54 recordings in `test/recordings` at depth 2 and 3 and compare them with the
reference results in `test/expected`, which are those of express8c 1.7.1. They also send every form of message through the encoder and back, and check
the programs, the connection to a KiwiSDR, and the built files if there are any. `ParallelDecoder` has to give the same
as `Decoder`, also when its helpers fail. Tested with Node.js 18, 20, 22 and 24.

`src/constants.js` holds the constants: protocol values, decoder settings, message fields and exit
codes.

## Troubleshooting

| You see | Do this |
|---|---|
| `expected 12000 Hz, got 48000` | Convert the recording. For a file from the encoder, use `-r 12000`. |
| `need mono 16-bit PCM` | Convert the recording. For `multift8`, use `-c`. |
| `not a WAV file` | The file is in another format, such as MP3 or FLAC. Convert it. |
| No messages, no error | Check that the recording starts on the slot boundary. Look at the signals with `--png`, and try depth 2 or 3, or `--extra-deep`. |
| `<...>` in messages | Use a [callsign file](#hashed-callsigns), or keep the `Decoder`. |
| `file ... already exists, not overwriting` | Delete the file or choose another name. |
| `cannot encode message` | Shorten the message or use a standard form. |

## License and credits

Copyright (C) 2026 Leo, LY1H

express8js is free software under the [GNU General Public License, version 3](LICENSE). It comes
without any warranty.

It is a translation of [express8c](https://github.com/Ulterior/express8c), which is a modified
version of express8, an open-source FT8 encoder/decoder by Eric Urban (`hydrogen18`), hosted on
[hydrogen18/express8 on Codeberg](https://codeberg.org/hydrogen18/express8). express8 wraps heavily
modified source code from [WSJT-X](https://wsjt.sourceforge.io) 2.6.1 in a C layer.

> The algorithms, source code, look-and-feel of WSJT-X and related programs, and protocol
> specifications for the modes FSK441, FST4, FT8, JT4, JT6M, JT9, JT65, JTMS, QRA64, Q65,
> MSK144 are Copyright (C) 2001-2023 by one or more of the following authors: Joseph
> Taylor, K1JT; Bill Somerville, G4WJS; Steven Franke, K9AN; Nico Palermo, IV3NWV; Greg
> Beam, KI7MT; Michael Black, W9MDB; Edson Pereira, PY2SDR; Philip Karn, KA9Q; and other
> members of the WSJT Development Group.

If you share a copy or your own version, keep these credits and links, publish it under the same
license with its source code, and say clearly that you changed it. [NOTICE](NOTICE) has the exact
terms.
