// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.

/** 12000 samples per second: 16-bit samples, or numbers from -1 to 1 */
export type Samples = Int16Array | Float32Array | Float64Array | number[];

export interface DecodeOptions {
  /** how hard to search; default 2 */
  depth?: 1 | 2 | 3;
  /** band to search in Hz, for the lowest tone of a signal; default 200 to 4000, limits 100 and 4910 */
  low?: number;
  high?: number;
  /** candidates within 10 Hz of this frequency are tried first; default 1500 */
  qsoFreq?: number;
  /** decode weaker signals; takes longer, needs depth 2 or 3; default false */
  extraDeep?: boolean;
  /** at depth 2, one more stage with a corrected time refinement, which only adds messages; default false */
  refineFix?: boolean;
  /** use what is known about the contact to decode weaker signals; default false */
  apriori?: boolean;
  /** for apriori, and to recognise your callsign when it is sent as a hash */
  myCall?: string;
  hisCall?: string;
  /** for apriori: 0 calling CQ or listening, 1 replying, 2 report, 3 roger report, 4 rogers, 5 sending 73 */
  qsoState?: 0 | 1 | 2 | 3 | 4 | 5;
  /** for slots that follow each other: also look for messages that are expected from the slots before; default none */
  memory?: Memory | null;
  /** with memory: number of this slot, for example the UTC time in s / 15 */
  slot?: number;
}

/** What was heard in the last slots. One for each series of slots; see DecodeOptions */
export class Memory {
  constructor();
  /** forgets what was heard, for another receiver or band; the locators stay */
  clear(): void;
}

export interface Message {
  message: string;
  /** signal-to-noise ratio in dB in 2500 Hz, not below -24 */
  snr: number;
  /** start in seconds relative to the nominal start, 0.5 s into the slot */
  dt: number;
  /** of the lowest tone, in Hz */
  freq: number;
  /** strength of the synchronisation tones relative to the noise; if expected: how far it is above chance, in standard deviations */
  sync: number;
  /** near 1 is a clean decode, near 0 or negative is more likely false; if expected: share of the symbols whose strongest tone is the right one */
  quality: number;
  /** type of a-priori information used, 0 if none */
  ap: number;
  /** only the extra deep steps found it */
  extraDeep: boolean;
  /** it was only found because the memory expected it */
  expected: boolean;
}

export interface CountryInfo {
  /** full name, as in cty.dat */
  country: string;
  prefix: string;
  /** EU, AS, AF, NA, SA, OC or AN */
  continent: string;
  cqZone: number;
  ituZone: number;
  /** degrees; north and east are positive */
  latitude: number;
  longitude: number;
  /** hours ahead of UTC */
  utcOffset: number;
  /** only the Worked All Europe award counts it as a country */
  waeOnly: boolean;
}

/** The countries of cty.dat, https://www.country-files.com */
export class Countries {
  /** text: the content of the file */
  constructor(text: string);
  /** what is known about a callsign, or null */
  find(callsign: string): CountryInfo | null;
}

/** the callsign of the station that sends a message, or null if it is unknown */
export function senderOf(message: string): string | null;

/** A message as a JSON object on one line, as the program prints it with --json. about: what else to put in front, for example
 * {file, index}; countries: to add who sends it */
export function messageJson(message: Message, about?: Record<string, string | number | boolean>, countries?: Countries | null): string;

/** The callsigns heard so far, which resolve callsigns that are sent as a hash. */
export class Callsigns {
  readonly size: number;
  add(call: string): void;
  /** the callsign as <CALL>, or <...> if it is not known; bits: 10, 12 or 22 */
  find(hash: number, bits: number): string;
  /** adds the entries of a saved table; returns how many */
  load(text: string): number;
  toString(): string;
}

export interface SyncCurve {
  match: Float64Array;
  /** number of the first bin; a bin is 3.125 Hz */
  low: number;
  threshold: number;
}

/** Decodes recordings. Keep it from slot to slot: it remembers the callsigns. */
export class Decoder {
  constructor(calls?: Callsigns);
  calls: Callsigns;
  sync: SyncCurve | null;
  /** decodes one recording of 15 s that starts on the slot boundary */
  decode(samples: Samples, options?: DecodeOptions): Message[];
}

/** a worker of the browser, or of node:worker_threads */
export interface HelperWorker {
  postMessage(message: any, ...rest: any[]): void;
  terminate(): any;
}

export interface ParallelOptions {
  /** a table of callsigns to use instead of a new one */
  calls?: Callsigns;
  /** number of helpers; 0 does everything in the calling thread; default: one for each processor core, at most 4 */
  workers?: number;
  /** starts a helper: a worker that calls startHelper(). Only needed if the program is bundled, or its rules for workers are strict */
  createWorker?: () => HelperWorker;
}

/** A Decoder that shares the work with helpers in workers. It finds the same messages. Keep it from slot to slot. */
export class ParallelDecoder {
  constructor(options?: ParallelOptions);
  readonly calls: Callsigns;
  readonly sync: SyncCurve | null;
  /** helpers in use: 0 before the first recording, after close(), and where workers are not possible */
  readonly workers: number;
  /** Decodes one recording of 15 s that starts on the slot boundary. Several can be given at once; they are decoded one after the other */
  decode(samples: Samples, options?: DecodeOptions): Promise<Message[]>;
  /** ends the helpers; the next recording starts them again */
  close(): void;
}

/** Makes a worker a helper of a ParallelDecoder. port: self in a browser, parentPort in Node.js */
export function startHelper(port: any): void;

/** decodes one recording with a new Decoder */
export function decode(samples: Samples, options?: DecodeOptions): Message[];

/** The message cannot be sent exactly as it is. */
export class MessageError extends Error {
  /** what a receiver would show, or null */
  sent: string | null;
}

/** the 79 tones, 0 to 7 */
export function messageTones(message: string): Uint8Array;

/** The audio of a message: 12.64 s, from -1 to 1. Defaults: 1500 Hz, 12000 samples per second */
export function encode(message: string, options?: {freq?: number, rate?: number}): Float32Array;

/** reads a mono 16-bit WAV file */
export function readWav(data: Uint8Array | ArrayBuffer): {rate: number, samples: Int16Array};

/** makes a 16-bit WAV file; one array per channel, from -1 to 1 */
export function writeWav(channels: ArrayLike<number>[], rate: number): Uint8Array;

/** a whole recording at another sample rate; default 12000 */
export function resample(samples: ArrayLike<number>, from: number, to?: number): Float32Array;

/** the same for audio that arrives in pieces */
export class Resampler {
  constructor(from: number, to?: number);
  process(samples: ArrayLike<number>): Float32Array;
}

export interface SpectrogramSettings {
  low: number;
  high: number;
  darkest: number;
  brightest: number;
  rowPixels: number;
  evenOut: boolean;
  boxes: boolean;
  labels: boolean;
  ruler: boolean;
  syncCurve: boolean;
  syncMax: number;
  syncHeight: number;
  /** noise level of each column, from the levels of another picture */
  noise: ArrayLike<number> | null;
}
export const SPECTROGRAM_DEFAULTS: SpectrogramSettings;

export interface Picture {
  width: number;
  height: number;
  /** numbers of colours, row by row */
  pixels: Uint8Array;
  /** red, green and blue of each colour */
  palette: Uint8Array;
  /** time in seconds in the middle of the first row; the next ones follow every 0.04 s */
  start: number;
  levels: {freq: number, noise: number, mean: number, max: number}[];
}
type SpectrogramArguments = [samples: Samples, messages?: Message[], sync?: SyncCurve | null, settings?: Partial<SpectrogramSettings>];

/** a picture of a recording, or null if there is nothing to draw */
export function drawSpectrogram(...args: SpectrogramArguments): Picture | null;
/** the same as a PNG file; only in Node.js */
export function spectrogramPng(...args: SpectrogramArguments): Uint8Array | null;
