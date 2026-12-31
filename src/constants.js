// Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
// All constants of the decoder and the encoder.

// ==== 1  FT8 protocol ========================================================

// LDPC (174,91) code
export const LDPC_N = 174;                 // bits of a codeword
export const LDPC_K = 91;                  // information bits: MSG_BITS + CRC_BITS
export const LDPC_M = 83;                  // parity bits
export const BIT_CHECKS = 3;               // parity checks of each bit
export const CHECK_BITS = 7;               // bits of each parity check (some have 6)
export const MSG_BITS = 77;
export const CRC_BITS = 14;
export const CRC_POLYNOMIAL = 0x2757;      // without its highest term
export const CRC_INPUT_BITS = 82;          // the message and 5 zeros

// the 79 symbols: Costas 7, data 29, Costas 7, data 29, Costas 7
export const SYMBOLS = 79;
export const DATA_SYMBOLS = 58;
export const COSTAS = [3, 1, 4, 0, 6, 5, 2];
export const COSTAS_LEN = 7;
export const COSTAS_ARRAYS = 3;
export const COSTAS_STEP = 36;             // symbols from one Costas array to the next

// 8-FSK with Gaussian shaping
export const TONES = 8;
export const SYMBOL_BITS = 3;              // bits per data symbol
export const GRAY_MAP = [0, 1, 3, 2, 5, 6, 4, 7];
export const BAUD = 6.25;                  // symbols per second, and Hz between tones
export const GFSK_BT = 2.0;                // bandwidth-time product of the pulse
export const PULSE_SYMBOLS = 3;            // symbols that a pulse extends over
export const RAMP_FRACTION = 8;            // 1/8 symbol of fade-in and fade-out
export const NOMINAL_START = 0.5;          // s: a signal starts this long after the slot

// ==== 2  audio and transforms ================================================

export const TWO_PI = 2*Math.PI;
export const SAMPLE_RATE = 12000;
export const SLOT_SAMPLES = 180000;        // 15 s
export const SYMBOL_SAMPLES = 1920;        // SAMPLE_RATE/BAUD
export const SIGNAL_SAMPLES = SYMBOLS*SYMBOL_SAMPLES;

// candidates are demodulated at 200 samples per second
export const DOWN = 60;                    // SAMPLE_RATE/200
export const DOWN_RATE = SAMPLE_RATE/DOWN;
export const DOWN_SYMBOL = 32;             // samples per symbol
export const DOWN_FFT = 3200;              // 16 s
export const DOWN_SAMPLES = 2812;          // samples used; later ones count as empty
export const TAPER_BINS = 100;             // tapered bins at each edge of the band
export const BAND_BELOW = 1.5;             // the band cut out for a signal, in tones
export const BAND_ABOVE = 8.5;             //   below and above its lowest tone

// spectra for the sync search and the noise baseline
export const SPEC_FFT = 3840;              // 2*SYMBOL_SAMPLES
export const SPEC_BINS = 1920;
export const SPEC_DF = 3.125;              // Hz per bin
export const SYMBOL_STEPS = 4;             // spectra per symbol
export const SPEC_STEP = SYMBOL_SAMPLES/SYMBOL_STEPS;
export const SYNC_SPECTRA = 372;           // (SLOT_SAMPLES - SYMBOL_SAMPLES)/SPEC_STEP + 1
export const BASE_SPECTRA = 92;            // for the baseline: half-overlapped
export const SPEC_SCALE = 1/90000;
export const WINDOW_SCALE = 300;
export const NUTTALL = [0.3635819, -0.4891775, 0.1365995, -0.0106411];

// spectrum of the whole recording: 16 s, 1/16 Hz per bin
export const BAND_FFT = 192000;
export const BAND_BLOCK = 16;              // bins per block (1 Hz) of the change record
export const BAND_MAX_BIN = 80384;         // bins kept (5024 Hz; the band ends below)
export const BAND_BLOCKS = BAND_MAX_BIN/BAND_BLOCK;
export const BAND_ALIGN = 256;             // the kept band starts and ends at multiples

// change of the sample rate: up to 5 kHz pass, and nothing above 7 kHz is folded back into them
export const RESAMPLE_CROSSINGS = 16;     // zero crossings of the sinc function on each side
export const RESAMPLE_BETA = 8;           // of the Kaiser window

// signal subtraction
export const FILTER_LEN = 4000;            // length of the low-pass filter
export const SUB_BLOCK = 16;               // its output is computed every 16th sample
export const SUB_BLOCKS = SIGNAL_SAMPLES/SUB_BLOCK;
export const FILTER_LEN_LONG = 9600;       // the same in the second stage of extraDeep
export const TOGETHER_NEAR = 50;           // Hz: stations closer than this overlap; their amplitudes are found together, ...
export const TOGETHER_BLOCKS = 4;          //   ... at every 4th block, ...
export const TOGETHER_ROUNDS = 15;         //   ... in this many rounds, ...
export const TOGETHER_DAMP = 0.01;         //   ... a little too small, in case two of them are hardly different
export const TOGETHER_LEAST = 1e-4;        // less of the filter's window than this is none
export const PHASE_BLOCK = 32;             // samples per phase block
export const PULSE_FLAT = 1e-9;            // a pulse counts as over when its phase is this near to its end
export const TRIALS = 3;                   // start times compared by the refinement
export const TRIAL_STEP = 90;              // samples between them
export const TRIAL_FFT = 45000;            // half the real FFT that measures the rest ...
// with the corrected refinement a filter cuts the band of the signal out, whose output is needed only ...
export const ZOOM = 15;                    //   ... at every 15th sample. It is a sum of as many samples, ...
export const ZOOM_ORDER = 3;               //   ... this many times over

// ==== 3  decoder settings ====================================================

export const DEPTH_FAST = 1;
export const DEPTH_NORMAL = 2;
export const DEPTH_DEEP = 3;

// the middle stage uses the first 13.5 s of the audio
export const MIDDLE_SAMPLES = 47*3456;
export const EARLY_MAX_DT = 0.396;         // s: later signals are not complete at the middle stage
export const PASSES_FAST = 2;              // passes per stage at depth 1 ...
export const PASSES_FULL = 3;              //   ... and at depths 2 and 3
export const MAX_PASSES = 18;              // searches per recording

// band searched, Hz
export const BAND_LOW = 200;
export const BAND_HIGH = 4000;
export const BAND_LOW_LIMIT = 100;         // the decoder cannot go beyond these
export const BAND_HIGH_LIMIT = 4910;
export const BAND_MIN_WIDTH = 100;
export const BAND_MARGIN_LOW = 20;         // spectrum kept beyond the band
export const BAND_MARGIN_HIGH = 70;
export const QSO_FREQ = 1500;              // tried first ...
export const QSO_NEAR = 10;                //   ... with everything this near to it

// sync search: lags in spectra (1/4 symbol)
export const SYNCMIN_EARLY = 2.0;          // threshold for candidates
export const SYNCMIN_NORMAL = 1.6;
export const SYNCMIN_DEEP = 1.3;
export const SYNCMIN_TRACK = 1.3;          // with the channel tracker
export const SYNC_LAG_MAX = 62;
export const SYNC_LAG_NEAR = 10;
export const SYNC_LAG_START = 12;          // lag 0 is a start 0.5 s into the slot
export const SYNC_PERCENTILE = 0.40;       // the bin that stands for no signal
export const MAX_CANDIDATES = 600;         // candidates of a pass, without duplicates
export const DUP_FREQ = 4.0;               // two candidates nearer than this in Hz ...
export const DUP_TIME = 0.04;              //   ... and s are one

// one candidate
export const TIME_SEARCH = 10;             // 5 ms steps, first search ...
export const TIME_REFINE = 4;              //   ... and second
export const FREQ_OFFSETS = 11;            // frequency offsets tried ...
export const FREQ_STEP = 0.5;              //   ... this far apart in Hz
export const FREQ_SEARCH = 2.5;            // the largest one
export const SYNC_REJECT = 6;              // with at most this many good sync symbols a
                                           // candidate is given up
export const SYNC_WEAK = 10;               // with at most this many it needs SNR_MIN
export const LLR_SETS = 4;                 // sets of soft bits: 1, 2, 3 symbols, ratios
export const LLR_SCALE = 2.83;
// Second try of a signal that did not decode, a little beside the best time and frequency of its sync symbols: steps of
// 5 ms and of SECOND_TRY_HZ. The first SECOND_TRIES at depth 2, all at depth 3.
export const SYNC_SECOND_TRY = 10;         // least number of good sync symbols
export const SECOND_TRIES = 4;
export const SECOND_TRY_HZ = 0.25;
export const SECOND_TRY_STEPS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-2, 0], [2, 0], [0, -2], [0, 2]];
export const LLR_LIMIT = 3.0e38;           // anything larger is no number
export const MAX_HARD_ERRORS = 36;
export const SNR_MIN = -24;                // dB
export const SNR_BANDWIDTH_DB = 27;        // from a tone's bandwidth to 2500 Hz
export const SNR_NOISE_SCALE = 3.0e6;
export const SNR_RATIO_MIN = 0.1;          // below this ...
export const SNR_RATIO_FLOOR = 0.001;      //   ... the ratio counts as this
export const QUAL_SCALE = 60;              // quality = 1 - (errors + distance)/60
export const REUSE_CHANGE = 1e-8;          // a failed candidate is tried again if its band
                                           // changed by more than this share of its energy, ...
export const REUSE_CHANGE_DEEP = 1e-4;     //   ... beyond depth 2 ...
export const REUSE_CHANGE_LAST = 1e-2;     //   ... and in the last stage of extraDeep

// noise baseline
export const BASE_SEGMENTS = 10;
export const BASE_PERCENTILE = 10;
export const BASE_TERMS = 5;               // of the polynomial
export const BASE_POINTS = 1000;
export const BASE_RAISE_DB = 0.65;
export const BASE_REF_DB = 40;
export const FIT_MIN_POWER = 1e-20;        // a term is left out if its mean square over the
                                           // points is no more than this

// belief propagation
export const BP_MAX_ITER = 30;
export const BP_STALL = 5;                 // give up after this many rounds without gain
export const BP_MIN_ITER = 10;             //   ... but not before this one
export const BP_MIN_CHECKS = 15;           //   ... nor with so few checks unsatisfied
export const BP_LEARNT = 6;                // the round that tells the channel tracker what it has learnt. If it does not
                                           // converge, later ones are chaotic: rounding would change the messages

// ordered-statistics decoding
export const OSD_TRIES_DEEP = 2;           // sets of soft bits tried at depth 3
export const OSD_MAX_TRIES = 3;            //   ... and with the channel tracker, too
export const OSD_LEAST_MORE = 12;          // what they have to promise for more than the first set of them
export const OSD_PIVOT_EXTRA = 20;         // columns past LDPC_K searched for a pivot
export const OSD_TEST_BITS = 40;           // parity bits looked at first ...
export const OSD_MAX_ERRORS = 12;          //   ... and the most errors allowed in them
export const OSD_HASH_BITS = 14;           // parity bits hashed to find triples

// channel tracker, see track.js. The gain of the channel is one of TRACK_LEVELS amplitudes and
// TRACK_PHASES phases.
export const TRACK_LLR = LLR_SETS;         // number of its set of soft bits
export const TRACK_PHASES = 16;
export const TRACK_LEVELS = 3;
export const TRACK_OFFSET = 0.2;           // one frequency offset: radians per symbol, 0.2 Hz
// models of the channel. step: how much the phase wanders per symbol, standard deviation; stay: probability
// that the amplitude stays; offsets: frequency offsets each way
export const TRACK_FAST = {step: 0.8, stay: 0.5, offsets: 0};      // fast fading
export const TRACK_SLOW = {step: 0.4, stay: 0.7, offsets: 1};      // slow fading
export const TRACK_LOOSE = {step: 3.0, stay: 0.5, offsets: 0};     // the phase says next to nothing
export const TRACK_STEADY = {step: 0.2, stay: 1, offsets: 5};      // no fading
export const TRACK_TAP_MIN = 1e-4;         // less likely steps are left out
export const TRACK_EVEN_MAX = 1e-7;        // a step whose second wave around the circle is less than this counts as a mean and one wave
export const TRACK_ROUNDS = 2;             // rounds with what the error correction has learnt ...
export const TRACK_FEEDBACK = 0.8;         //   ... and the share of it that is used
export const TRACK_FEEDBACK_MAX = 8;
export const TRACK_KNOWN = 20;             // log-likelihood ratio of a bit that is known a priori
export const TRACK_OSD_TRIES = 2;
// What the soft bits of the tracker have to promise, or OSD is left out: their information in bits, of which a message needs 91,
// less the least number of failed checks in belief propagation. The least with which a message was found in 861 busy slots is
// given behind.
export const TRACK_LEAST_FIRST = -15;      // in the first round: -8
export const TRACK_LEAST_ROUNDS = 5;       // in the first round, for more rounds: 11
export const TRACK_LEAST_LAST = 8;         // in the last round: 15
export const TRACK_LEAST_OTHERS = 45;      // in the first round, to try those of the decoder without the tracker, too
export const INFORMATION_STEPS = 16;       // table of the information in a soft bit: steps for a log-likelihood ratio of 1 ...
export const INFORMATION_SIZE = 256;       //   ... and all of them
export const TRACK_TRIES = 3;              // second tries, as above: at depth 2; all of these at depth 3
export const TRACK_TRY_STEPS = [[-1, 0], [1, 0], [-2, 0], [2, 0], [-3, 0], [3, 0], [0, -1], [0, 1], [0, -2], [0, 2]];
export const TRACK_UNLIKELY = 5;           // models this much (e^5) less likely than the best are left out
export const TRACK_SNR_MIN = 0.5;          // signal to noise in a tone is taken as at least this ...
export const TRACK_SNR_MAX = 40;           //   ... and at most this
export const TRACK_LOG_MIN = -80;          // logarithm of the least likelihood of a symbol: one that is hit by something else
                                           // must not rule out the right tones
export const TRACK_EXP_SAFE = 300;         // e^x with x up to twice this, and e^-x, neither overflow nor vanish
export const TRACK_PULSE = 2.2;            // a symbol with this many times the usual noise was hit by a pulse
export const TRACK_WEAK_TONES = 6.4;       // mean noise of the tones but the strongest, in units of one tone
export const TRACK_TONE_NOISE_MIN = 0.8;   // least noise of one tone, relative to the mean
// A signal that does not decode is tried again as if other stations were in the way: with some tones that are hit by them,
// then with other noise in each tone.
export const TRACK_HIT = 0.05;             // share of the tones that are hit ...
export const TRACK_HIT_NOISE = 5;          //   ... and their noise, relative to the usual
export const TRACK_CALM = 0.7;             // the noise of a tone is the mean of this share of its powers, the weakest ...
export const TRACK_UNEVEN_MIN = 0.3;       //   ... but at least this, relative to the mean of the tones
// what a candidate has to reach: log of its probability against noise alone
export const TRACK_QUICK = 15;             // in the quick test
export const TRACK_FIRST = 12;             // with the first model
export const TRACK_ALL = 25;               // with all models
// a message with many errors has to explain the recording better than chance, less a margin, as no
// model of the channel is exact: this much, and this share of the evidence for a signal
export const TRACK_CHECK_ERRORS = 24;
export const TRACK_CHECK_SLACK = 10;
export const TRACK_CHECK_SHARE = 0.01;
// Some kinds of message are rare on the air, but random bits are often one, see rareKind(); and a free text or telemetry can be
// any bits. These are checked from fewer errors on, and have to be better than chance by this much
export const TRACK_CHECK_ERRORS_RARE = 16;
export const TRACK_CHECK_LEAST_RARE = 5;
export const TRACK_CHECK_LEAST_TEXT = 0;

// a-priori decoding: the types of known message
export const AP_CQ = 1;                    // CQ ??? ???
export const AP_MYCALL = 2;                // MyCall ??? ???
export const AP_BOTH_CALLS = 3;            // MyCall DxCall ???
export const AP_RRR = 4;                   // MyCall DxCall RRR
export const AP_73 = 5;
export const AP_RR73 = 6;                  // sent as a locator, as most programs do
export const AP_RR73_REPORT = 7;           // sent as a report, as WSJT-X does from version 3.3 on; counts as AP_RR73
export const AP_TYPES = [                  // tried in each QSO state
  [AP_CQ, AP_MYCALL], [AP_MYCALL, AP_BOTH_CALLS], [AP_MYCALL, AP_BOTH_CALLS],
  [AP_BOTH_CALLS, AP_RRR, AP_73, AP_RR73, AP_RR73_REPORT], [AP_BOTH_CALLS, AP_RRR, AP_73, AP_RR73, AP_RR73_REPORT],
  [AP_BOTH_CALLS, AP_CQ, AP_MYCALL]];
export const AP_WIDTH = 75;                // Hz around the QSO frequency
export const AP_LLR_GAIN = 1.01;
export const AP_CALL_BITS = 29;            // a callsign and its /R or /P
export const AP_DUMMY_CALL = 'KA1ABC';     // stands for an unknown second callsign

// Expected messages, see memory.js: what the stations of the last slots have sent, or would send next, is compared with what is left of
// the audio
export const MEMORY_SLOTS = 8;             // slots back
export const MEMORY_ANSWERS = 3;           //   ... and for messages that ask for an answer
export const MEMORY_STATIONS = 600;        // looked for in a slot
export const MEMORY_PARTNERS = 4;          // whom a station has called, its last ones
export const MEMORY_TEXTS = 2048;          // expected of a station
export const MEMORY_NEAR = 10;             // Hz: a station heard at two places further apart than this sends two signals
export const MEMORY_DF = 4;                // it is looked for around its last place, this many steps each way in frequency ...
export const MEMORY_DT = 4;                //   ... and in time ...
export const MEMORY_HZ = 0.5;              //   ... of 0.5 Hz and 5 ms, ...
export const MEMORY_COARSE = 2;            //   ... first only at every second one
export const MEMORY_GROUPS = 4;            // the amplitudes of 1, 2, 4 and 8 symbols are added before they are squared
export const MEMORY_CAP = 12;              // the most that one group can count, in units of the noise
export const MEMORY_CHANCE = 64;           // random messages that show what chance reaches ...
export const MEMORY_CHANCE_COARSE = 16;    //   ... and in the first look
export const MEMORY_SEED = 12345;
export const RANDOM_FACTOR = 1103515245, RANDOM_STEP = 12345;
export const MEMORY_SPREAD_MIN = 1e-3;
export const MEMORY_REPORT_MIN = -26;      // dB: reports that are expected
export const MEMORY_REPORT_MAX = 24;
// What a message has to reach, in standard deviations of the random ones: all of it, and its second half alone, which has nothing but
// parity and checksum, so that it is different for each text of a station. More for a report, as there are 51 of them,
// and for a call to a station that it has not called before
export const MEMORY_LEAST = 6;
export const MEMORY_LEAST_HALF = 4;
export const MEMORY_LEAST_STRICT = 7;
export const MEMORY_LEAST_STRICT_HALF = 5.5;
export const MEMORY_LEAST_COARSE = 2.5;    // in the first look

export const MAX_DECODES = 200;            // messages kept per recording

// ==== 4  text and callsigns ==================================================

export const MSG_LEN = 37;                 // characters of a message
export const WORD_LEN = 13;                // a callsign, with room for < and >
export const CALL_LEN = 11;                // the longest callsign
export const BASE_CALL_LEN = 6;            // a callsign without prefix or suffix
export const MIN_CALL_LEN = 3;
export const FREE_TEXT_LEN = 13;

// callsign memory
export const HASH10 = 10;
export const HASH12 = 12;
export const HASH22 = 22;
export const MAX_CALLS = 1000;             // callsigns with a 22-bit hash
export const HASH_MULTIPLIER = 47055833459n;
export const HASH_PRODUCT_BITS = 64;       // the hash is the upper bits of the product
export const HASHED_MIN_LEN = 5;           // a callsign of 3 characters in < >
export const HASH_CHARS = ' 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ/';
export const HASH_FILE_HEADER = '# express8c hashtable v1';     // the same file as the C version's

export const CALL_CHARS_1 = ' 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const CALL_CHARS_2 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const CALL_CHARS_3 = '0123456789';
export const CALL_CHARS_4 = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const FREE_TEXT_CHARS = ' 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ+-./?';
export const CALL_ALPHABETS = [CALL_CHARS_1, CALL_CHARS_2, CALL_CHARS_3, CALL_CHARS_4, CALL_CHARS_4, CALL_CHARS_4];
export const DIGIT_BASE = 10;
export const ALNUM_BASE = 36;              // a digit or a letter
export const LETTER_BASE = 27;             // a letter or a space
export const HEX_BASE = 16;
export const HEX_BITS = 4;

// words with a meaning
export const WORD_CQ = 'CQ';
export const WORD_CQ_SP = 'CQ ';
export const WORD_CQ_MOD = 'CQ_';          // CQ with a modifier: "CQ DX" becomes CQ_DX
export const WORD_DE = 'DE';
export const WORD_QRZ = 'QRZ';
export const WORD_RRR = 'RRR';
export const WORD_RR73 = 'RR73';
export const WORD_73 = '73';
export const WORD_R = 'R';
export const WORD_R_SP = 'R ';
export const WORD_TU = 'TU;';
export const WORD_TU_SP = 'TU; ';
export const WORD_RR73_NEXT = 'RR73;';     // DXpedition: one gets RR73, the next a report
export const UNKNOWN_CALL = '<...>';
export const PLACEHOLDER_CALL = 'QU1RK';
export const BAD_CQ = 'CQ <';
export const SUFFIX_P = '/P';
export const SUFFIX_R = '/R';

// ==== 5  message fields ======================================================

// message types: i3, and n3 when i3 is 0
export const N3_BIT = 71;                  // their place in the message
export const I3_BIT = 74;
export const ROGER_BIT = 58;              // in a standard message: R before what follows, ...
export const GRID4_BIT = 59;               //   ... and the locator or report
export const TYPE_BITS = 3;
export const I3_N3 = 0;
export const I3_STANDARD = 1;              // with /R
export const I3_STANDARD_P = 2;            // with /P
export const I3_RTTY = 3;
export const I3_NONSTANDARD = 4;
export const I3_EU_VHF = 5;
export const N3_FREE_TEXT = 0;
export const N3_DXPEDITION = 1;
export const N3_FIELD_DAY = 3;             // up to 16 transmitters
export const N3_FIELD_DAY_2 = 4;           // 17 to 32
export const N3_TELEMETRY = 5;
export const N3_WSPR = 6;

// callsigns
export const CALL_BITS = 28;
export const TOKENS = 2063592;             // CQ, DE, QRZ and CQ with a modifier
export const HASHES = 4194304;             // 2^HASH22
export const TOKEN_DE = 0;
export const TOKEN_QRZ = 1;
export const TOKEN_CQ = 2;
export const TOKEN_CQ_NUM = 3;             // CQ 000 ...
export const TOKEN_CQ_NUM_LAST = 1002;
export const TOKEN_CQ_ABC = 1003;          // CQ with 1 to 4 letters ...
export const TOKEN_CQ_ABC_LAST = 532443;
export const CALL58_BITS = 58;             // a whole callsign
export const CALL_AREA_MIN = 2;            // place of the digit of a standard callsign: 2nd ...
export const CALL_AREA_MAX = 3;            //   ... or 3rd character
export const CALL_SUFFIX_MAX = 3;          // letters after it
export const BASE_CALL_FORM = /^(?:..\d|.\d(?!\d))[A-Z]{1,3}$/;
export const CQ_NUM_FORM = /^CQ_\d{3}$/;
export const CQ_ABC_FORM = /^CQ_[A-Z]{1,4}$/;
export const CQ_NUM_DIGITS = 3;
export const CQ_ABC_LEN = 4;

// grid locators
export const GRID_FIELDS = 18;             // A to R
export const GRID4_FORM = /^[A-R]{2}\d{2}$/;
export const GRID4_START_FORM = /^[A-R]{2}\d{2}/;
export const GRID6_FORM = /^[A-R]{2}\d{2}[A-X]{2}$/;
export const GRID4_BITS = 15;
export const GRID6_BITS = 25;
export const MAX_GRID4 = 32400;            // 18*18*10*10; larger values are reports
export const MAX_GRID6 = 18662400;         // 18*18*10*10*24*24
export const SUBSQUARES = 24;              // A to X
export const SUBSQUARES_OPT = 25;          //   ... or none

// reports, after MAX_GRID4
export const REPORT_FORM = /^R?[+-]\d+$/;
export const REPORT_BLANK = 1;
export const REPORT_RRR = 2;
export const REPORT_RR73 = 3;
export const REPORT_73 = 4;
export const REPORT_FIRST = 5;             // a number from here on: dB + REPORT_OFFSET
export const REPORT_OFFSET = 35;
export const REPORT_MAX = 50;              // -50 to -31 dB are sent as 51 to 70
export const REPORT_WRAP = 101;
export const REPORT_WRAP_MIN = -50;
export const REPORT_WRAP_MAX = -31;

// words of each kind of message; those with one more for R have it as the last
export const DXP_WORDS = 5;
export const FD_WORDS_MIN = 4;
export const FD_WORDS_MAX = 5;
export const WSPR_WORDS = 2;
export const WSPR_WORDS_GRID = 3;
export const STD_WORDS_MIN = 2;
export const STD_WORDS_MAX = 4;
export const RTTY_WORDS = 4;               // without TU; and R
export const RTTY_WORDS_MAX = 6;
export const NONSTD_WORDS_MIN = 2;
export const NONSTD_WORDS_MAX = 3;
export const VHF_WORDS_MIN = 4;
export const VHF_WORDS_MAX = 5;

export const DXP_REPORT_BITS = 5;          // DXpedition: (dB + 30)/2
export const DXP_REPORT_OFFSET = 30;
export const DXP_REPORT_MAX = 31;
export const FD_TX_BITS = 4;               // ARRL Field Day
export const FD_TX_PER_TYPE = 16;
export const FD_TX_MAX = 32;
export const FD_CLASS_BITS = 3;
export const FD_SECTION_BITS = 7;
export const FD_ENTRY_FORM = /^(\d{1,2})([A-H])$/;
/** the sections of ARRL Field Day */
export const SECTIONS = `AB AK AL AR AZ BC CO CT DE EB EMA ENY EPA EWA GA GH IA ID IL IN KS KY LA LAX NS MB MDC ME MI MN MO MS
MT NC ND NE NFL NH NL NLI NM NNJ NNY TER NTX NV OH OK ONE ONN ONS OR ORG PAC PR QC RI SB SC SCV SD SDG SF SFL SJV SK SNJ
STX SV TN UT VA VI VT WCF WI WMA WNY WPA WTX WV WWA WY DX PE NB`;
/** the states and provinces of RTTY Roundup; X01 to X99 follow */
export const STATES = `AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH
OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY NB NS QC ON MB SK AB BC NWT NF LB NU YT PEI DC DR FR GD GR OV ZH ZL`;
export const RTTY_OTHER_PREFIX = 'X';
export const RTTY_OTHER_MAX = 99;
export const TELEMETRY_DIGITS = 18;        // hexadecimal
export const TELEMETRY_GROUP = 6;
export const TELEMETRY_BITS = [23, 24, 24];
export const TELEMETRY_FORM = /^[0-9A-F]{1,18}$/;
export const WSPR_DBM_BITS = 5;            // WSPR-type messages
export const WSPR_DBM_MAX = 60;
export const WSPR_DBM_SCALE = 0.3;
export const WSPR_DBM_FORM = /^\d{1,2}$/;
export const WSPR_CALL_FORM = /^([A-Z0-9]+)\/([A-Z0-9]+)$/;
export const WSPR_CALL_MIN = 5;            // length of a callsign with a prefix or suffix
export const WSPR_CALL_MAX = 10;
export const WSPR_AFFIX_LEN = 3;           // characters of a prefix or suffix
export const WSPR_SUFFIX_2_LEN = 2;        // a suffix of 3 characters ends with a digit, a shorter one need not
export const WSPR_PREFIX_BITS = 16;
export const WSPR_PREFIXES = 46656;        // 36^3; larger values are suffixes
export const WSPR_KIND_BIT = 48;           // two bits that tell the kinds apart
export const RTTY_STATE_BASE = 8000;       // RTTY Roundup; smaller values are serial numbers
export const RTTY_REPORT_BITS = 3;
export const RTTY_REPORT_MAX = 7;
export const RTTY_REPORT_BASE = 529;       // 529 to 599 are sent as 0 to 7
export const RTTY_REPORT_STEP = 10;
export const RTTY_REPORT_FORM = /^5[2-9]9$/;
export const RTTY_EXCH_BITS = 13;
export const NONSTD_ENDS = ['', ' RRR', ' RR73', ' 73'];      // nonstandard callsigns
export const NONSTD_REPORT_BITS = 2;
export const NONSTD_CALL_FORM = /^[A-Z0-9/]{1,11}$/;
export const NONSTD_CQ_MIN = 5;            // length of the shortest nonstandard callsign after CQ
export const SERIAL_DIGITS = 4;
export const VHF_EXCH_MIN = 520001;        // EU VHF contest: a report of 52 to 59 and a serial number
export const VHF_EXCH_MAX = 594095;
export const VHF_EXCH_DIV = 10000;
export const VHF_REPORT_BASE = 52;
export const VHF_REPORT_BITS = 3;
export const VHF_SERIAL_BITS = 11;
export const VHF_SERIAL_MAX = 2047;

// ==== 6  encoder =============================================================

export const RATE_LOW = SAMPLE_RATE;
export const RATE_HIGH = 48000;
export const BASEBAND_MIN = 51;            // Hz
export const BASEBAND_FT8 = 1500;
export const BASEBAND_MULTIFT8 = 235;
export const SPACING_DEFAULT = 55;         // Hz
export const MULTIFT8_MAX_MESSAGES = 254;

// ==== 7  command line, files and exit codes ==================================

// cty.dat, see country.js
export const CTY_FIELDS = 8;               // that end with a colon, before the prefixes of a country
export const CTY_MARKS = /[([<{~]/;        // begin what differs from the country, behind a prefix
export const CTY_CALL_MIN = 3;             // length of a callsign
export const CTY_CALL_MAX = 15;
export const CTY_NO_PREFIX = /^([0-9AMPQR]|QRPP*|F[DF]|[AM]M|L[HT]|LGT)$/;       // after a slash: says nothing about the country
export const CTY_GUANTANAMO = 'KG4';       // with these lengths; other callsigns with KG4 are in the USA
export const CTY_GUANTANAMO_LENGTHS = [3, 5];
export const CTY_GUANTANAMO_OTHERS = 'K';

export const STD_STREAM = '-';             // standard input or output
export const STDIN = 0;
export const STDOUT = 1;
export const OPT_SHORT = '-';              // before the letter of an option
export const OPT_LONG = '--';              // before the name of an option
export const VALUE_NUMBER = 'N';           // kinds of option value, as the help shows them
export const VALUE_REAL = 'F';
export const NUMBER_FORM = /^\d+$/;
export const REAL_FORM = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
export const TEXT_CODING = 'latin1';
export const MS_PER_S = 1000;

// decoder
export const OPT_PNG = '--png';
export const OPT_PNG_FILE = '--png=';
export const OPT_REFINE_FIX = '--refine-fix';
export const OPT_EXTRA_DEEP = '--extra-deep';
export const OPT_JSON = '--json';
export const OPT_CTY = '--cty.dat';        // add the country of the caller, ...
export const OPT_CTY_FILE = '--cty.dat=';  //   ... from another file
export const CTY_FILE = 'cty.dat';
export const CTY_PLACES = [`./${CTY_FILE}`, `../${CTY_FILE}`];        // seen from the program
export const DEPTH_FORM = /^[1-3]$/;
export const EXT_WAV_FORM = /(.)\.wav$/i;
export const EXT_PNG = '.png';
export const CSV_HEADER = 'filename, index, message, sync, SNR, dr, freq, nap, qual';
export const CSV_COUNTRY = 'country';      // with --cty.dat, the last column
export const CSV_SEPARATOR = ', ';
export const EXTRA_DEEP_MARK = '*';        // after the SNR of a message that only --extra-deep finds
export const EXPECTED_MARK = '^';          // confirmed prediction: after the SNR of a message that was only found because it was expected
export const OPT_THREADS = '--threads';
export const ENV_THREADS = 'FT8_NTHREADS';
export const THREADS_FORM = /^[1-9]\d{0,2}$/;
export const ENV_SPECTROGRAM = 'FT8_SPECTROGRAM';
export const ENV_SPEC_FMIN = 'FT8_SPEC_FMIN';
export const ENV_SPEC_FMAX = 'FT8_SPEC_FMAX';
export const ENV_SPEC_MIN = 'FT8_SPEC_MIN';
export const ENV_SPEC_MAX = 'FT8_SPEC_MAX';
export const ENV_SPEC_ROWPX = 'FT8_SPEC_ROWPX';
export const ENV_SPEC_FLATTIME = 'FT8_SPEC_FLATTIME';
export const ENV_SPEC_MARKS = 'FT8_SPEC_MARKS';
export const ENV_SPEC_BOX = 'FT8_SPEC_BOX';
export const ENV_SPEC_LABELS = 'FT8_SPEC_LABELS';
export const ENV_SPEC_RULER = 'FT8_SPEC_RULER';
export const ENV_SPEC_SYNC = 'FT8_SPEC_SYNC';
export const ENV_SPEC_SYNCMAX = 'FT8_SPEC_SYNCMAX';
export const ENV_SPEC_SYNCH = 'FT8_SPEC_SYNCH';
export const ENV_SPEC_DEBUG = 'FT8_SPEC_DEBUG';

// encoder
export const CMD_FT8 = 'ft8';
export const CMD_MULTIFT8 = 'multift8';
export const OPT_HELP = 'help';
export const OPT_HELP_LONG = '--help';
export const OPT_HELP_SHORT = '-h';
export const OPT_VERBOSE = 'verbose';
export const OPT_SAMPLE_RATE = 'sample-rate';
export const OPT_BASEBAND = 'baseband';
export const OPT_SPEEDUP = 'speedup';
export const OPT_SINGLE_CHANNEL = 'single-channel';
export const OPT_SPACING = 'spacing';
export const ARG_OUTPUT = 'output-file-name';
export const ARG_SOURCE = 'source-file-name';
export const ARG_MESSAGE = 'message';
export const SPEEDUP_DEFAULT = 1;

// WAV files
export const WAV_RIFF = 'RIFF';
export const WAV_WAVE = 'WAVE';
export const WAV_FMT = 'fmt ';
export const WAV_DATA = 'data';
export const WAV_TAG_LEN = 4;
export const WAV_RIFF_LEN = 12;            // RIFF, size, WAVE
export const WAV_CHUNK_LEN = 8;            // tag, size
export const WAV_FMT_LEN = 16;
export const WAV_FMT_CHANNELS = 2;         // byte offsets in the fmt chunk
export const WAV_FMT_RATE = 4;
export const WAV_FMT_BYTE_RATE = 8;
export const WAV_FMT_FRAME = 12;
export const WAV_FMT_BITS = 14;
export const WAV_HEADER_LEN = 44;
export const WAV_PCM = 1;
export const WAV_MONO = 1;
export const SAMPLE_BITS = 16;
export const SAMPLE_BYTES = 2;
export const SAMPLE_MAX = 32767;

// exit codes
export const EXIT_OK = 0;
export const EXIT_BAD_INPUT = 1;           // decoder: the WAV; encoder: an option
export const EXIT_USAGE = 2;
export const EXIT_NOT_POSSIBLE = 51;       // the message cannot be sent as FT8
export const EXIT_OUTPUT = 60;
export const EXIT_INPUT = 70;
export const EXIT_MESSAGE_COUNT = 255;
export const MAX_RESULTS = 200;            // messages printed by the decoder

// ==== 8  spectrogram =========================================================

// default settings
export const LOW_FREQUENCY = 0;            // Hz
export const HIGH_FREQUENCY = 4000;
export const DARKEST_DB = -8;              // relative to the noise
export const BRIGHTEST_DB = 24;
export const ROW_PIXELS = 2;
export const SYNC_MAXIMUM = 6;
export const SYNC_HEIGHT = 90;

// noise reference
export const P10_TO_MEAN = 1/0.105361;     // 10th percentile of noise power to its mean
export const MEDIAN_DB = 1.6;              // median of noise, dB below the mean
export const SILENT_ROW = 1e-6;            // a row is silent below this share of the median
export const MIN_ROWS = 8;
export const MIN_FFTS = 4;                 // recordings shorter than this are drawn whole
export const NOISE_QUANTILE = 10;          // 1/10
export const TINY_POWER = 1e-20;

// picture
export const RULER_HEIGHT = 20;            // pixels
export const RULER_END = 6000;             // Hz
export const TICK = 100;
export const TICK_LABEL = 500;
export const TICK_LEN = 2;
export const TICK_LEN_LABEL = 5;
export const RULER_TEXT_Y = 8;
export const LABEL_STEP = 20;
export const LABEL_GAP = 4;
export const LABEL_CHARS = 39;
export const LABEL_EDGE = 3;               // a label is this much narrower than the picture
export const SYNC_DIM = 3;                 // the background of the sync curve is 1/3 as bright
export const SYNC_DASH = 3;
export const SYNC_MIN_HEIGHT = 8;
export const SYNC_MIN_SCALE = 0.1;
export const ROW_PIXELS_MAX = 8;
export const GLYPH_HEIGHT = 9;
export const GLYPH_ADVANCE = 7;            // from one character to the next

// palette: a gradient, then fixed colours
export const PALETTE_SIZE = 256;
export const GRADIENT_SIZE = 248;
export const COL_RULER = 248;              // background of the frequency scale
export const COL_TICK = 249;
export const COL_TEXT = 250;
export const COL_TEXT_BACK = 252;
export const COL_BOX = 253;
export const COL_SYNC = 254;
export const COL_THRESHOLD = 255;
export const RGB = 3;
/** from navy over blue, grey and yellow to red: position, red, green, blue */
export const GRADIENT = [[0, 0, 0, 36], [0.18, 8, 16, 150], [0.38, 22, 36, 210], [0.55, 70, 110, 205], [0.66, 170, 185, 190],
  [0.76, 236, 232, 120], [0.86, 255, 224, 40], [0.94, 255, 150, 10], [1, 214, 26, 20]];
export const RGB_RULER = [0, 0, 0];
export const RGB_TICK = [190, 190, 190];
export const RGB_TEXT = [255, 255, 255];
export const RGB_TEXT_BACK = [12, 12, 28];
export const RGB_BOX = [255, 0, 255];
export const RGB_SYNC = [255, 255, 255];
export const RGB_THRESHOLD = [140, 140, 150];

// PNG files
export const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
export const PNG_IHDR = 'IHDR';
export const PNG_PLTE = 'PLTE';
export const PNG_IDAT = 'IDAT';
export const PNG_IEND = 'IEND';
export const PNG_CHUNK_LEN = 8;            // length, tag
export const PNG_TAG_AT = 4;
export const PNG_CRC_LEN = 4;
export const PNG_IHDR_LEN = 13;
export const PNG_IHDR_HEIGHT = 4;          // byte offsets in it, after the width at 0
export const PNG_IHDR_DEPTH = 8;
export const PNG_IHDR_COLOR = 9;           // the rest is 0: deflate, no filter, not interlaced
export const PNG_BIT_DEPTH = 8;
export const PNG_COLOR_PALETTE = 3;
export const PNG_NO_FILTER = 0;
export const CRC32_POLY = 0xedb88320;
export const BYTE_BITS = 8;
export const BYTE_VALUES = 256;
export const BYTE_MASK = 0xff;

// ==== 9  implementation ======================================================

// ParallelDecoder
export const WORKERS_MAX = 4;              // helpers, unless told otherwise
export const BATCHES_MIN = 8;              // a helper gets the candidates of a pass in this many parts, or more: some take much longer
export const BATCH_MAX = 8;                // candidates in a part
export const BATCHES_AHEAD = 2;            // parts a helper has at a time

export const SYNC_PAD = 56;                // empty places before the spectra of a bin in the sync search: a signal can start earlier ...
export const SYNC_PAD_END = 20;            //   ... or run past the end
export const CODE_WORD_BITS = 32;          // a codeword is a row of 32-bit words
export const CODE_WORD_MASK = 31;          // bit i is at i & CODE_WORD_MASK in its word
// counting the set bits of a word: alternate bits, pairs, nibbles and bytes
export const BITS_ALTERNATE = 0x55555555;
export const BITS_PAIRS = 0x33333333;
export const BITS_NIBBLES = 0x0f0f0f0f;
export const BITS_BYTES = 0x01010101;

// ==== 10  mathematics ========================================================

export const DB_PER_BEL = 10;              // dB = 10 log10(ratio)
export const PERCENT = 100;
export const TINY = 1e-37;                 // a probability that is as good as 0, but has a logarithm
export const TINY_PRODUCT = 1e-200;        // products of probabilities go into a logarithm below this

// tanh x = x (P1 + P3 x^2 + ... + P13 x^12)/(Q0 + Q2 x^2 + Q4 x^4 + Q6 x^6) for |x| <= TANH_LIMIT;
// beyond it tanh is 1 to float accuracy
export const TANH_LIMIT = 7.90531110763549805;
export const TANH_P1 = 4.89352455891786e-03;
export const TANH_P3 = 6.37261928875436e-04;
export const TANH_P5 = 1.48572235717979e-05;
export const TANH_P7 = 5.12229709037114e-08;
export const TANH_P9 = -8.60467152213735e-11;
export const TANH_P11 = 2.00018790482477e-13;
export const TANH_P13 = -2.76076847742355e-16;
export const TANH_Q0 = 4.89352518554385e-03;
export const TANH_Q2 = 2.26843463243900e-03;
export const TANH_Q4 = 1.18534705686654e-04;
export const TANH_Q6 = 1.19825839466702e-06;

// atanh in straight pieces, as in WSJT-X: (x - offset)/slope between the limits, and ATANH_MAX above
// the last one
export const ATANH_LIMIT_1 = 0.664;
export const ATANH_LIMIT_2 = 0.9217;
export const ATANH_LIMIT_3 = 0.9951;
export const ATANH_LIMIT_4 = 0.9998;
export const ATANH_OFFSET_2 = 0.4064;      // the first piece starts at 0
export const ATANH_OFFSET_3 = 0.8378;
export const ATANH_OFFSET_4 = 0.9914;
export const ATANH_SLOPE_1 = 0.83;
export const ATANH_SLOPE_2 = 0.322;
export const ATANH_SLOPE_3 = 0.0524;
export const ATANH_SLOPE_4 = 0.0012;
export const ATANH_MAX = 7;

// the error function: a power series below ERF_SERIES_END, a continued fraction above it
export const ERF_SERIES_END = 2.5;
export const ERF_PRECISION = 1e-17;        // of the last term
export const ERF_FRACTIONS = 60;
export const BESSEL_PRECISION = 1e-12;     // of the last term
