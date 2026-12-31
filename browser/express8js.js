/*! express8js 1.7.1, FT8 decoder and encoder. Copyright (C) 2026 Leo, LY1H. License: GPL-3.0-only.
 * Source code, license and credits: https://github.com/Ulterior/express8js */
var createExpress8js = function express8jsCode() {
var library = (function (exports) {
  'use strict';

  var _documentCurrentScript = typeof document !== 'undefined' ? document.currentScript : null;
  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // All constants of the decoder and the encoder.

  // ==== 1  FT8 protocol ========================================================

  // LDPC (174,91) code
  const LDPC_N$3 = 174;                 // bits of a codeword
  const LDPC_K$1 = 91;                  // information bits: MSG_BITS + CRC_BITS
  const LDPC_M$1 = 83;                  // parity bits
  const BIT_CHECKS$1 = 3;               // parity checks of each bit
  const CHECK_BITS$1 = 7;               // bits of each parity check (some have 6)
  const MSG_BITS = 77;
  const CRC_BITS = 14;
  const CRC_POLYNOMIAL = 0x2757;      // without its highest term
  const CRC_INPUT_BITS = 82;          // the message and 5 zeros

  // the 79 symbols: Costas 7, data 29, Costas 7, data 29, Costas 7
  const SYMBOLS$4 = 79;
  const DATA_SYMBOLS$3 = 58;
  const COSTAS$3 = [3, 1, 4, 0, 6, 5, 2];
  const COSTAS_LEN$3 = 7;
  const COSTAS_ARRAYS$3 = 3;
  const COSTAS_STEP$3 = 36;             // symbols from one Costas array to the next

  // 8-FSK with Gaussian shaping
  const TONES$4 = 8;
  const SYMBOL_BITS$2 = 3;              // bits per data symbol
  const GRAY_MAP$2 = [0, 1, 3, 2, 5, 6, 4, 7];
  const BAUD$1 = 6.25;                  // symbols per second, and Hz between tones
  const GFSK_BT$1 = 2.0;                // bandwidth-time product of the pulse
  const PULSE_SYMBOLS = 3;            // symbols that a pulse extends over
  const RAMP_FRACTION$1 = 8;            // 1/8 symbol of fade-in and fade-out
  const NOMINAL_START = 0.5;          // s: a signal starts this long after the slot

  // ==== 2  audio and transforms ================================================

  const TWO_PI$3 = 2*Math.PI;
  const SAMPLE_RATE$1 = 12000;
  const SLOT_SAMPLES$1 = 180000;        // 15 s
  const SYMBOL_SAMPLES$1 = 1920;        // SAMPLE_RATE/BAUD
  const SIGNAL_SAMPLES$1 = SYMBOLS$4*SYMBOL_SAMPLES$1;

  // candidates are demodulated at 200 samples per second
  const DOWN = 60;                    // SAMPLE_RATE/200
  const DOWN_RATE$1 = SAMPLE_RATE$1/DOWN;
  const DOWN_SYMBOL$1 = 32;             // samples per symbol
  const DOWN_FFT$1 = 3200;              // 16 s
  const DOWN_SAMPLES$1 = 2812;          // samples used; later ones count as empty
  const TAPER_BINS$1 = 100;             // tapered bins at each edge of the band
  const BAND_BELOW$1 = 1.5;             // the band cut out for a signal, in tones
  const BAND_ABOVE$1 = 8.5;             //   below and above its lowest tone

  // spectra for the sync search and the noise baseline
  const SPEC_FFT$1 = 3840;              // 2*SYMBOL_SAMPLES
  const SPEC_BINS$1 = 1920;
  const SPEC_DF$1 = 3.125;              // Hz per bin
  const SYMBOL_STEPS = 4;             // spectra per symbol
  const SPEC_STEP$1 = SYMBOL_SAMPLES$1/SYMBOL_STEPS;
  const SYNC_SPECTRA = 372;           // (SLOT_SAMPLES - SYMBOL_SAMPLES)/SPEC_STEP + 1
  const BASE_SPECTRA = 92;            // for the baseline: half-overlapped
  const SPEC_SCALE = 1/90000;
  const WINDOW_SCALE = 300;
  const NUTTALL = [0.3635819, -0.4891775, 0.1365995, -0.0106411];

  // spectrum of the whole recording: 16 s, 1/16 Hz per bin
  const BAND_FFT = 192000;
  const BAND_BLOCK = 16;              // bins per block (1 Hz) of the change record
  const BAND_MAX_BIN = 80384;         // bins kept (5024 Hz; the band ends below)
  const BAND_BLOCKS = BAND_MAX_BIN/BAND_BLOCK;
  const BAND_ALIGN = 256;             // the kept band starts and ends at multiples

  // change of the sample rate: up to 5 kHz pass, and nothing above 7 kHz is folded back into them
  const RESAMPLE_CROSSINGS = 16;     // zero crossings of the sinc function on each side
  const RESAMPLE_BETA = 8;           // of the Kaiser window

  // signal subtraction
  const FILTER_LEN$1 = 4000;            // length of the low-pass filter
  const SUB_BLOCK$1 = 16;               // its output is computed every 16th sample
  const SUB_BLOCKS$1 = SIGNAL_SAMPLES$1/SUB_BLOCK$1;
  const FILTER_LEN_LONG$1 = 9600;       // the same in the second stage of extraDeep
  const TOGETHER_NEAR$1 = 50;           // Hz: stations closer than this overlap; their amplitudes are found together, ...
  const TOGETHER_BLOCKS$1 = 4;          //   ... at every 4th block, ...
  const TOGETHER_ROUNDS$1 = 15;         //   ... in this many rounds, ...
  const TOGETHER_DAMP$1 = 0.01;         //   ... a little too small, in case two of them are hardly different
  const TOGETHER_LEAST$1 = 1e-4;        // less of the filter's window than this is none
  const PHASE_BLOCK$1 = 32;             // samples per phase block
  const PULSE_FLAT$1 = 1e-9;            // a pulse counts as over when its phase is this near to its end
  const TRIALS$1 = 3;                   // start times compared by the refinement
  const TRIAL_STEP$1 = 90;              // samples between them
  const TRIAL_FFT$1 = 45000;            // half the real FFT that measures the rest ...
  // with the corrected refinement a filter cuts the band of the signal out, whose output is needed only ...
  const ZOOM$1 = 15;                    //   ... at every 15th sample. It is a sum of as many samples, ...
  const ZOOM_ORDER$1 = 3;               //   ... this many times over

  // ==== 3  decoder settings ====================================================

  const DEPTH_FAST = 1;
  const DEPTH_NORMAL = 2;
  const DEPTH_DEEP = 3;

  // the middle stage uses the first 13.5 s of the audio
  const MIDDLE_SAMPLES = 47*3456;
  const EARLY_MAX_DT = 0.396;         // s: later signals are not complete at the middle stage
  const PASSES_FAST = 2;              // passes per stage at depth 1 ...
  const PASSES_FULL = 3;              //   ... and at depths 2 and 3
  const MAX_PASSES = 18;              // searches per recording

  // band searched, Hz
  const BAND_LOW = 200;
  const BAND_HIGH = 4000;
  const BAND_LOW_LIMIT = 100;         // the decoder cannot go beyond these
  const BAND_HIGH_LIMIT = 4910;
  const BAND_MIN_WIDTH = 100;
  const BAND_MARGIN_LOW = 20;         // spectrum kept beyond the band
  const BAND_MARGIN_HIGH = 70;
  const QSO_FREQ = 1500;              // tried first ...
  const QSO_NEAR = 10;                //   ... with everything this near to it

  // sync search: lags in spectra (1/4 symbol)
  const SYNCMIN_EARLY = 2.0;          // threshold for candidates
  const SYNCMIN_NORMAL = 1.6;
  const SYNCMIN_DEEP = 1.3;
  const SYNCMIN_TRACK = 1.3;          // with the channel tracker
  const SYNC_LAG_MAX = 62;
  const SYNC_LAG_NEAR = 10;
  const SYNC_LAG_START = 12;          // lag 0 is a start 0.5 s into the slot
  const SYNC_PERCENTILE = 0.40;       // the bin that stands for no signal
  const MAX_CANDIDATES = 600;         // candidates of a pass, without duplicates
  const DUP_FREQ = 4.0;               // two candidates nearer than this in Hz ...
  const DUP_TIME = 0.04;              //   ... and s are one

  // one candidate
  const TIME_SEARCH = 10;             // 5 ms steps, first search ...
  const TIME_REFINE = 4;              //   ... and second
  const FREQ_OFFSETS$1 = 11;            // frequency offsets tried ...
  const FREQ_STEP = 0.5;              //   ... this far apart in Hz
  const FREQ_SEARCH = 2.5;            // the largest one
  const SYNC_REJECT = 6;              // with at most this many good sync symbols a
                                             // candidate is given up
  const SYNC_WEAK = 10;               // with at most this many it needs SNR_MIN
  const LLR_SETS = 4;                 // sets of soft bits: 1, 2, 3 symbols, ratios
  const LLR_SCALE = 2.83;
  // Second try of a signal that did not decode, a little beside the best time and frequency of its sync symbols: steps of
  // 5 ms and of SECOND_TRY_HZ. The first SECOND_TRIES at depth 2, all at depth 3.
  const SYNC_SECOND_TRY = 10;         // least number of good sync symbols
  const SECOND_TRIES = 4;
  const SECOND_TRY_HZ = 0.25;
  const SECOND_TRY_STEPS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-2, 0], [2, 0], [0, -2], [0, 2]];
  const LLR_LIMIT$1 = 3.0e38;           // anything larger is no number
  const MAX_HARD_ERRORS = 36;
  const SNR_MIN$1 = -24;                // dB
  const SNR_BANDWIDTH_DB = 27;        // from a tone's bandwidth to 2500 Hz
  const SNR_NOISE_SCALE = 3.0e6;
  const SNR_RATIO_MIN = 0.1;          // below this ...
  const SNR_RATIO_FLOOR = 0.001;      //   ... the ratio counts as this
  const QUAL_SCALE = 60;              // quality = 1 - (errors + distance)/60
  const REUSE_CHANGE = 1e-8;          // a failed candidate is tried again if its band
                                             // changed by more than this share of its energy, ...
  const REUSE_CHANGE_DEEP = 1e-4;     //   ... beyond depth 2 ...
  const REUSE_CHANGE_LAST = 1e-2;     //   ... and in the last stage of extraDeep

  // noise baseline
  const BASE_SEGMENTS = 10;
  const BASE_PERCENTILE = 10;
  const BASE_TERMS = 5;               // of the polynomial
  const BASE_POINTS = 1000;
  const BASE_RAISE_DB = 0.65;
  const BASE_REF_DB = 40;
  const FIT_MIN_POWER = 1e-20;        // a term is left out if its mean square over the
                                             // points is no more than this

  // belief propagation
  const BP_MAX_ITER$1 = 30;
  const BP_STALL$1 = 5;                 // give up after this many rounds without gain
  const BP_MIN_ITER$1 = 10;             //   ... but not before this one
  const BP_MIN_CHECKS$1 = 15;           //   ... nor with so few checks unsatisfied
  const BP_LEARNT$1 = 6;                // the round that tells the channel tracker what it has learnt. If it does not
                                             // converge, later ones are chaotic: rounding would change the messages

  // ordered-statistics decoding
  const OSD_TRIES_DEEP = 2;           // sets of soft bits tried at depth 3
  const OSD_MAX_TRIES = 3;            //   ... and with the channel tracker, too
  const OSD_LEAST_MORE = 12;          // what they have to promise for more than the first set of them
  const OSD_PIVOT_EXTRA$1 = 20;         // columns past LDPC_K searched for a pivot
  const OSD_TEST_BITS$1 = 40;           // parity bits looked at first ...
  const OSD_MAX_ERRORS$1 = 12;          //   ... and the most errors allowed in them
  const OSD_HASH_BITS$1 = 14;           // parity bits hashed to find triples

  // channel tracker, see track.js. The gain of the channel is one of TRACK_LEVELS amplitudes and
  // TRACK_PHASES phases.
  const TRACK_LLR = LLR_SETS;         // number of its set of soft bits
  const TRACK_PHASES = 16;
  const TRACK_LEVELS = 3;
  const TRACK_OFFSET = 0.2;           // one frequency offset: radians per symbol, 0.2 Hz
  // models of the channel. step: how much the phase wanders per symbol, standard deviation; stay: probability
  // that the amplitude stays; offsets: frequency offsets each way
  const TRACK_FAST = {step: 0.8, stay: 0.5, offsets: 0};      // fast fading
  const TRACK_SLOW = {step: 0.4, stay: 0.7, offsets: 1};      // slow fading
  const TRACK_LOOSE = {step: 3.0, stay: 0.5, offsets: 0};     // the phase says next to nothing
  const TRACK_STEADY = {step: 0.2, stay: 1, offsets: 5};      // no fading
  const TRACK_TAP_MIN = 1e-4;         // less likely steps are left out
  const TRACK_EVEN_MAX = 1e-7;        // a step whose second wave around the circle is less than this counts as a mean and one wave
  const TRACK_ROUNDS = 2;             // rounds with what the error correction has learnt ...
  const TRACK_FEEDBACK = 0.8;         //   ... and the share of it that is used
  const TRACK_FEEDBACK_MAX = 8;
  const TRACK_KNOWN = 20;             // log-likelihood ratio of a bit that is known a priori
  const TRACK_OSD_TRIES = 2;
  // What the soft bits of the tracker have to promise, or OSD is left out: their information in bits, of which a message needs 91,
  // less the least number of failed checks in belief propagation. The least with which a message was found in 861 busy slots is
  // given behind.
  const TRACK_LEAST_FIRST = -15;      // in the first round: -8
  const TRACK_LEAST_ROUNDS = 5;       // in the first round, for more rounds: 11
  const TRACK_LEAST_LAST = 8;         // in the last round: 15
  const TRACK_LEAST_OTHERS = 45;      // in the first round, to try those of the decoder without the tracker, too
  const INFORMATION_STEPS = 16;       // table of the information in a soft bit: steps for a log-likelihood ratio of 1 ...
  const INFORMATION_SIZE = 256;       //   ... and all of them
  const TRACK_TRIES = 3;              // second tries, as above: at depth 2; all of these at depth 3
  const TRACK_TRY_STEPS = [[-1, 0], [1, 0], [-2, 0], [2, 0], [-3, 0], [3, 0], [0, -1], [0, 1], [0, -2], [0, 2]];
  const TRACK_UNLIKELY = 5;           // models this much (e^5) less likely than the best are left out
  const TRACK_SNR_MIN = 0.5;          // signal to noise in a tone is taken as at least this ...
  const TRACK_SNR_MAX = 40;           //   ... and at most this
  const TRACK_LOG_MIN = -80;          // logarithm of the least likelihood of a symbol: one that is hit by something else
                                             // must not rule out the right tones
  const TRACK_EXP_SAFE = 300;         // e^x with x up to twice this, and e^-x, neither overflow nor vanish
  const TRACK_PULSE = 2.2;            // a symbol with this many times the usual noise was hit by a pulse
  const TRACK_WEAK_TONES = 6.4;       // mean noise of the tones but the strongest, in units of one tone
  const TRACK_TONE_NOISE_MIN = 0.8;   // least noise of one tone, relative to the mean
  // A signal that does not decode is tried again as if other stations were in the way: with some tones that are hit by them,
  // then with other noise in each tone.
  const TRACK_HIT = 0.05;             // share of the tones that are hit ...
  const TRACK_HIT_NOISE = 5;          //   ... and their noise, relative to the usual
  const TRACK_CALM = 0.7;             // the noise of a tone is the mean of this share of its powers, the weakest ...
  const TRACK_UNEVEN_MIN = 0.3;       //   ... but at least this, relative to the mean of the tones
  // what a candidate has to reach: log of its probability against noise alone
  const TRACK_QUICK = 15;             // in the quick test
  const TRACK_FIRST = 12;             // with the first model
  const TRACK_ALL = 25;               // with all models
  // a message with many errors has to explain the recording better than chance, less a margin, as no
  // model of the channel is exact: this much, and this share of the evidence for a signal
  const TRACK_CHECK_ERRORS = 24;
  const TRACK_CHECK_SLACK = 10;
  const TRACK_CHECK_SHARE = 0.01;
  // Some kinds of message are rare on the air, but random bits are often one, see rareKind(); and a free text or telemetry can be
  // any bits. These are checked from fewer errors on, and have to be better than chance by this much
  const TRACK_CHECK_ERRORS_RARE = 16;

  // a-priori decoding: the types of known message
  const AP_CQ = 1;                    // CQ ??? ???
  const AP_MYCALL = 2;                // MyCall ??? ???
  const AP_BOTH_CALLS = 3;            // MyCall DxCall ???
  const AP_RRR = 4;                   // MyCall DxCall RRR
  const AP_73 = 5;
  const AP_RR73 = 6;                  // sent as a locator, as most programs do
  const AP_RR73_REPORT = 7;           // sent as a report, as WSJT-X does from version 3.3 on; counts as AP_RR73
  const AP_TYPES = [                  // tried in each QSO state
    [AP_CQ, AP_MYCALL], [AP_MYCALL, AP_BOTH_CALLS], [AP_MYCALL, AP_BOTH_CALLS],
    [AP_BOTH_CALLS, AP_RRR, AP_73, AP_RR73, AP_RR73_REPORT], [AP_BOTH_CALLS, AP_RRR, AP_73, AP_RR73, AP_RR73_REPORT],
    [AP_BOTH_CALLS, AP_CQ, AP_MYCALL]];
  const AP_WIDTH = 75;                // Hz around the QSO frequency
  const AP_LLR_GAIN = 1.01;
  const AP_CALL_BITS = 29;            // a callsign and its /R or /P
  const AP_DUMMY_CALL = 'KA1ABC';     // stands for an unknown second callsign

  // Expected messages, see memory.js: what the stations of the last slots have sent, or would send next, is compared with what is left of
  // the audio
  const MEMORY_SLOTS = 8;             // slots back
  const MEMORY_ANSWERS = 3;           //   ... and for messages that ask for an answer
  const MEMORY_STATIONS = 600;        // looked for in a slot
  const MEMORY_PARTNERS = 4;          // whom a station has called, its last ones
  const MEMORY_TEXTS = 2048;          // expected of a station
  const MEMORY_NEAR = 10;             // Hz: a station heard at two places further apart than this sends two signals
  const MEMORY_DF$1 = 4;                // it is looked for around its last place, this many steps each way in frequency ...
  const MEMORY_DT$1 = 4;                //   ... and in time ...
  const MEMORY_HZ$1 = 0.5;              //   ... of 0.5 Hz and 5 ms, ...
  const MEMORY_COARSE$1 = 2;            //   ... first only at every second one
  const MEMORY_GROUPS$1 = 4;            // the amplitudes of 1, 2, 4 and 8 symbols are added before they are squared
  const MEMORY_CAP$1 = 12;              // the most that one group can count, in units of the noise
  const MEMORY_CHANCE$1 = 64;           // random messages that show what chance reaches ...
  const MEMORY_CHANCE_COARSE$1 = 16;    //   ... and in the first look
  const MEMORY_SEED = 12345;
  const RANDOM_FACTOR = 1103515245, RANDOM_STEP = 12345;
  const MEMORY_SPREAD_MIN = 1e-3;
  const MEMORY_REPORT_MIN = -26;      // dB: reports that are expected
  const MEMORY_REPORT_MAX = 24;
  // What a message has to reach, in standard deviations of the random ones: all of it, and its second half alone, which has nothing but
  // parity and checksum, so that it is different for each text of a station. More for a report, as there are 51 of them,
  // and for a call to a station that it has not called before
  const MEMORY_LEAST = 6;
  const MEMORY_LEAST_HALF = 4;
  const MEMORY_LEAST_STRICT = 7;
  const MEMORY_LEAST_STRICT_HALF = 5.5;
  const MEMORY_LEAST_COARSE = 2.5;    // in the first look

  const MAX_DECODES = 200;            // messages kept per recording

  // ==== 4  text and callsigns ==================================================

  const MSG_LEN = 37;                 // characters of a message
  const WORD_LEN = 13;                // a callsign, with room for < and >
  const CALL_LEN = 11;                // the longest callsign
  const BASE_CALL_LEN = 6;            // a callsign without prefix or suffix
  const MIN_CALL_LEN = 3;
  const FREE_TEXT_LEN = 13;

  // callsign memory
  const HASH10 = 10;
  const HASH12 = 12;
  const HASH22 = 22;
  const MAX_CALLS = 1000;             // callsigns with a 22-bit hash
  const HASH_MULTIPLIER = 47055833459n;
  const HASH_PRODUCT_BITS = 64;       // the hash is the upper bits of the product
  const HASHED_MIN_LEN = 5;           // a callsign of 3 characters in < >
  const HASH_CHARS = ' 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ/';
  const HASH_FILE_HEADER = '# express8c hashtable v1';     // the same file as the C version's

  const CALL_CHARS_1 = ' 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const CALL_CHARS_2 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const CALL_CHARS_3 = '0123456789';
  const CALL_CHARS_4 = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const FREE_TEXT_CHARS = ' 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ+-./?';
  const CALL_ALPHABETS = [CALL_CHARS_1, CALL_CHARS_2, CALL_CHARS_3, CALL_CHARS_4, CALL_CHARS_4, CALL_CHARS_4];
  const DIGIT_BASE = 10;
  const ALNUM_BASE = 36;              // a digit or a letter
  const LETTER_BASE = 27;             // a letter or a space
  const HEX_BASE = 16;
  const HEX_BITS = 4;

  // words with a meaning
  const WORD_CQ = 'CQ';
  const WORD_CQ_SP = 'CQ ';
  const WORD_CQ_MOD = 'CQ_';          // CQ with a modifier: "CQ DX" becomes CQ_DX
  const WORD_DE = 'DE';
  const WORD_QRZ = 'QRZ';
  const WORD_RRR = 'RRR';
  const WORD_RR73 = 'RR73';
  const WORD_73 = '73';
  const WORD_R = 'R';
  const WORD_R_SP = 'R ';
  const WORD_TU = 'TU;';
  const WORD_TU_SP = 'TU; ';
  const WORD_RR73_NEXT = 'RR73;';     // DXpedition: one gets RR73, the next a report
  const UNKNOWN_CALL = '<...>';
  const PLACEHOLDER_CALL = 'QU1RK';
  const BAD_CQ = 'CQ <';
  const SUFFIX_P = '/P';
  const SUFFIX_R = '/R';

  // ==== 5  message fields ======================================================

  // message types: i3, and n3 when i3 is 0
  const N3_BIT = 71;                  // their place in the message
  const I3_BIT = 74;
  const ROGER_BIT = 58;              // in a standard message: R before what follows, ...
  const GRID4_BIT = 59;               //   ... and the locator or report
  const TYPE_BITS = 3;
  const I3_N3 = 0;
  const I3_STANDARD = 1;              // with /R
  const I3_STANDARD_P = 2;            // with /P
  const I3_RTTY = 3;
  const I3_NONSTANDARD = 4;
  const I3_EU_VHF = 5;
  const N3_FREE_TEXT = 0;
  const N3_DXPEDITION = 1;
  const N3_FIELD_DAY = 3;             // up to 16 transmitters
  const N3_FIELD_DAY_2 = 4;           // 17 to 32
  const N3_TELEMETRY = 5;
  const N3_WSPR = 6;

  // callsigns
  const CALL_BITS = 28;
  const TOKENS = 2063592;             // CQ, DE, QRZ and CQ with a modifier
  const HASHES = 4194304;             // 2^HASH22
  const TOKEN_DE = 0;
  const TOKEN_QRZ = 1;
  const TOKEN_CQ = 2;
  const TOKEN_CQ_NUM = 3;             // CQ 000 ...
  const TOKEN_CQ_NUM_LAST = 1002;
  const TOKEN_CQ_ABC = 1003;          // CQ with 1 to 4 letters ...
  const TOKEN_CQ_ABC_LAST = 532443;
  const CALL58_BITS = 58;             // a whole callsign
  const CALL_AREA_MIN = 2;            // place of the digit of a standard callsign: 2nd ...
  const CALL_AREA_MAX = 3;            //   ... or 3rd character
  const CALL_SUFFIX_MAX = 3;          // letters after it
  const BASE_CALL_FORM = /^(?:..\d|.\d(?!\d))[A-Z]{1,3}$/;
  const CQ_NUM_FORM = /^CQ_\d{3}$/;
  const CQ_ABC_FORM = /^CQ_[A-Z]{1,4}$/;
  const CQ_NUM_DIGITS = 3;
  const CQ_ABC_LEN = 4;

  // grid locators
  const GRID_FIELDS = 18;             // A to R
  const GRID4_FORM = /^[A-R]{2}\d{2}$/;
  const GRID4_START_FORM = /^[A-R]{2}\d{2}/;
  const GRID6_FORM = /^[A-R]{2}\d{2}[A-X]{2}$/;
  const GRID4_BITS = 15;
  const GRID6_BITS = 25;
  const MAX_GRID4 = 32400;            // 18*18*10*10; larger values are reports
  const MAX_GRID6 = 18662400;         // 18*18*10*10*24*24
  const SUBSQUARES = 24;              // A to X
  const SUBSQUARES_OPT = 25;          //   ... or none

  // reports, after MAX_GRID4
  const REPORT_FORM = /^R?[+-]\d+$/;
  const REPORT_BLANK = 1;
  const REPORT_RRR = 2;
  const REPORT_RR73 = 3;
  const REPORT_73 = 4;
  const REPORT_FIRST = 5;             // a number from here on: dB + REPORT_OFFSET
  const REPORT_OFFSET = 35;
  const REPORT_MAX = 50;              // -50 to -31 dB are sent as 51 to 70
  const REPORT_WRAP = 101;
  const REPORT_WRAP_MIN = -50;
  const REPORT_WRAP_MAX = -31;

  // words of each kind of message; those with one more for R have it as the last
  const DXP_WORDS = 5;
  const FD_WORDS_MIN = 4;
  const FD_WORDS_MAX = 5;
  const WSPR_WORDS = 2;
  const WSPR_WORDS_GRID = 3;
  const STD_WORDS_MIN = 2;
  const STD_WORDS_MAX = 4;
  const RTTY_WORDS = 4;               // without TU; and R
  const RTTY_WORDS_MAX = 6;
  const NONSTD_WORDS_MIN = 2;
  const NONSTD_WORDS_MAX = 3;
  const VHF_WORDS_MIN = 4;
  const VHF_WORDS_MAX = 5;

  const DXP_REPORT_BITS = 5;          // DXpedition: (dB + 30)/2
  const DXP_REPORT_OFFSET = 30;
  const DXP_REPORT_MAX = 31;
  const FD_TX_BITS = 4;               // ARRL Field Day
  const FD_TX_PER_TYPE = 16;
  const FD_TX_MAX = 32;
  const FD_CLASS_BITS = 3;
  const FD_SECTION_BITS = 7;
  const FD_ENTRY_FORM = /^(\d{1,2})([A-H])$/;
  /** the sections of ARRL Field Day */
  const SECTIONS$1 = `AB AK AL AR AZ BC CO CT DE EB EMA ENY EPA EWA GA GH IA ID IL IN KS KY LA LAX NS MB MDC ME MI MN MO MS
MT NC ND NE NFL NH NL NLI NM NNJ NNY TER NTX NV OH OK ONE ONN ONS OR ORG PAC PR QC RI SB SC SCV SD SDG SF SFL SJV SK SNJ
STX SV TN UT VA VI VT WCF WI WMA WNY WPA WTX WV WWA WY DX PE NB`;
  /** the states and provinces of RTTY Roundup; X01 to X99 follow */
  const STATES$1 = `AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH
OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY NB NS QC ON MB SK AB BC NWT NF LB NU YT PEI DC DR FR GD GR OV ZH ZL`;
  const RTTY_OTHER_PREFIX = 'X';
  const RTTY_OTHER_MAX = 99;
  const TELEMETRY_DIGITS = 18;        // hexadecimal
  const TELEMETRY_GROUP = 6;
  const TELEMETRY_BITS = [23, 24, 24];
  const TELEMETRY_FORM = /^[0-9A-F]{1,18}$/;
  const WSPR_DBM_BITS = 5;            // WSPR-type messages
  const WSPR_DBM_MAX = 60;
  const WSPR_DBM_SCALE = 0.3;
  const WSPR_DBM_FORM = /^\d{1,2}$/;
  const WSPR_CALL_FORM = /^([A-Z0-9]+)\/([A-Z0-9]+)$/;
  const WSPR_CALL_MIN = 5;            // length of a callsign with a prefix or suffix
  const WSPR_CALL_MAX = 10;
  const WSPR_AFFIX_LEN = 3;           // characters of a prefix or suffix
  const WSPR_SUFFIX_2_LEN = 2;        // a suffix of 3 characters ends with a digit, a shorter one need not
  const WSPR_PREFIX_BITS = 16;
  const WSPR_PREFIXES = 46656;        // 36^3; larger values are suffixes
  const WSPR_KIND_BIT = 48;           // two bits that tell the kinds apart
  const RTTY_STATE_BASE = 8000;       // RTTY Roundup; smaller values are serial numbers
  const RTTY_REPORT_BITS = 3;
  const RTTY_REPORT_MAX = 7;
  const RTTY_REPORT_BASE = 529;       // 529 to 599 are sent as 0 to 7
  const RTTY_REPORT_STEP = 10;
  const RTTY_REPORT_FORM = /^5[2-9]9$/;
  const RTTY_EXCH_BITS = 13;
  const NONSTD_ENDS = ['', ' RRR', ' RR73', ' 73'];      // nonstandard callsigns
  const NONSTD_REPORT_BITS = 2;
  const NONSTD_CALL_FORM = /^[A-Z0-9/]{1,11}$/;
  const NONSTD_CQ_MIN = 5;            // length of the shortest nonstandard callsign after CQ
  const SERIAL_DIGITS = 4;
  const VHF_EXCH_MIN = 520001;        // EU VHF contest: a report of 52 to 59 and a serial number
  const VHF_EXCH_MAX = 594095;
  const VHF_EXCH_DIV = 10000;
  const VHF_REPORT_BASE = 52;
  const VHF_REPORT_BITS = 3;
  const VHF_SERIAL_BITS = 11;
  const VHF_SERIAL_MAX = 2047;

  // ==== 6  encoder =============================================================

  const RATE_LOW = SAMPLE_RATE$1;
  const BASEBAND_FT8 = 1500;

  // ==== 7  command line, files and exit codes ==================================

  // cty.dat, see country.js
  const CTY_FIELDS = 8;               // that end with a colon, before the prefixes of a country
  const CTY_MARKS = /[([<{~]/;        // begin what differs from the country, behind a prefix
  const CTY_CALL_MIN = 3;             // length of a callsign
  const CTY_CALL_MAX = 15;
  const CTY_NO_PREFIX = /^([0-9AMPQR]|QRPP*|F[DF]|[AM]M|L[HT]|LGT)$/;       // after a slash: says nothing about the country
  const CTY_GUANTANAMO = 'KG4';       // with these lengths; other callsigns with KG4 are in the USA
  const CTY_GUANTANAMO_LENGTHS = [3, 5];
  const CTY_GUANTANAMO_OTHERS = 'K';

  // WAV files
  const WAV_RIFF = 'RIFF';
  const WAV_WAVE = 'WAVE';
  const WAV_FMT = 'fmt ';
  const WAV_DATA = 'data';
  const WAV_TAG_LEN = 4;
  const WAV_RIFF_LEN = 12;            // RIFF, size, WAVE
  const WAV_CHUNK_LEN = 8;            // tag, size
  const WAV_FMT_LEN = 16;
  const WAV_FMT_CHANNELS = 2;         // byte offsets in the fmt chunk
  const WAV_FMT_RATE = 4;
  const WAV_FMT_BYTE_RATE = 8;
  const WAV_FMT_FRAME = 12;
  const WAV_FMT_BITS = 14;
  const WAV_HEADER_LEN = 44;
  const WAV_PCM = 1;
  const WAV_MONO = 1;
  const SAMPLE_BITS = 16;
  const SAMPLE_BYTES = 2;
  const SAMPLE_MAX = 32767;

  // ==== 8  spectrogram =========================================================

  // default settings
  const LOW_FREQUENCY = 0;            // Hz
  const HIGH_FREQUENCY = 4000;
  const DARKEST_DB = -8;              // relative to the noise
  const BRIGHTEST_DB = 24;
  const ROW_PIXELS = 2;
  const SYNC_MAXIMUM = 6;
  const SYNC_HEIGHT = 90;

  // noise reference
  const P10_TO_MEAN = 1/0.105361;     // 10th percentile of noise power to its mean
  const MEDIAN_DB = 1.6;              // median of noise, dB below the mean
  const SILENT_ROW = 1e-6;            // a row is silent below this share of the median
  const MIN_ROWS = 8;
  const MIN_FFTS = 4;                 // recordings shorter than this are drawn whole
  const NOISE_QUANTILE = 10;          // 1/10
  const TINY_POWER = 1e-20;

  // picture
  const RULER_HEIGHT = 20;            // pixels
  const RULER_END = 6000;             // Hz
  const TICK = 100;
  const TICK_LABEL = 500;
  const TICK_LEN = 2;
  const TICK_LEN_LABEL = 5;
  const RULER_TEXT_Y = 8;
  const LABEL_STEP = 20;
  const LABEL_GAP = 4;
  const LABEL_CHARS = 39;
  const LABEL_EDGE = 3;               // a label is this much narrower than the picture
  const SYNC_DIM = 3;                 // the background of the sync curve is 1/3 as bright
  const SYNC_DASH = 3;
  const SYNC_MIN_HEIGHT = 8;
  const SYNC_MIN_SCALE = 0.1;
  const ROW_PIXELS_MAX = 8;
  const GLYPH_HEIGHT = 9;
  const GLYPH_ADVANCE = 7;            // from one character to the next

  // palette: a gradient, then fixed colours
  const PALETTE_SIZE = 256;
  const GRADIENT_SIZE = 248;
  const COL_RULER = 248;              // background of the frequency scale
  const COL_TICK = 249;
  const COL_TEXT = 250;
  const COL_TEXT_BACK = 252;
  const COL_BOX = 253;
  const COL_SYNC = 254;
  const COL_THRESHOLD = 255;
  const RGB = 3;
  /** from navy over blue, grey and yellow to red: position, red, green, blue */
  const GRADIENT = [[0, 0, 0, 36], [0.18, 8, 16, 150], [0.38, 22, 36, 210], [0.55, 70, 110, 205], [0.66, 170, 185, 190],
    [0.76, 236, 232, 120], [0.86, 255, 224, 40], [0.94, 255, 150, 10], [1, 214, 26, 20]];
  const RGB_RULER = [0, 0, 0];
  const RGB_TICK = [190, 190, 190];
  const RGB_TEXT = [255, 255, 255];
  const RGB_TEXT_BACK = [12, 12, 28];
  const RGB_BOX = [255, 0, 255];
  const RGB_SYNC = [255, 255, 255];
  const RGB_THRESHOLD = [140, 140, 150];
  const BYTE_BITS$1 = 8;
  const BYTE_MASK$1 = 0xff;

  // ==== 9  implementation ======================================================

  // ParallelDecoder
  const WORKERS_MAX = 4;              // helpers, unless told otherwise
  const BATCHES_MIN = 8;              // a helper gets the candidates of a pass in this many parts, or more: some take much longer
  const BATCH_MAX = 8;                // candidates in a part
  const BATCHES_AHEAD = 2;            // parts a helper has at a time

  const SYNC_PAD = 56;                // empty places before the spectra of a bin in the sync search: a signal can start earlier ...
  const SYNC_PAD_END = 20;            //   ... or run past the end
  const CODE_WORD_BITS = 32;          // a codeword is a row of 32-bit words
  const CODE_WORD_MASK = 31;          // bit i is at i & CODE_WORD_MASK in its word
  // counting the set bits of a word: alternate bits, pairs, nibbles and bytes
  const BITS_ALTERNATE$1 = 0x55555555;
  const BITS_PAIRS$1 = 0x33333333;
  const BITS_NIBBLES$1 = 0x0f0f0f0f;
  const BITS_BYTES$1 = 0x01010101;

  // ==== 10  mathematics ========================================================

  const DB_PER_BEL = 10;              // dB = 10 log10(ratio)
  const PERCENT = 100;
  const TINY$1 = 1e-37;                 // a probability that is as good as 0, but has a logarithm
  const TINY_PRODUCT$1 = 1e-200;        // products of probabilities go into a logarithm below this

  // tanh x = x (P1 + P3 x^2 + ... + P13 x^12)/(Q0 + Q2 x^2 + Q4 x^4 + Q6 x^6) for |x| <= TANH_LIMIT;
  // beyond it tanh is 1 to float accuracy
  const TANH_LIMIT$1 = 7.90531110763549805;
  const TANH_P1$1 = 4.89352455891786e-03;
  const TANH_P3$1 = 6.37261928875436e-04;
  const TANH_P5$1 = 1.48572235717979e-05;
  const TANH_P7$1 = 5.12229709037114e-08;
  const TANH_P9$1 = -860467152213735e-25;
  const TANH_P11$1 = 2.00018790482477e-13;
  const TANH_P13$1 = -276076847742355e-30;
  const TANH_Q0$1 = 4.89352518554385e-03;
  const TANH_Q2$1 = 2.26843463243900e-03;
  const TANH_Q4$1 = 1.18534705686654e-04;
  const TANH_Q6$1 = 1.19825839466702e-06;

  // atanh in straight pieces, as in WSJT-X: (x - offset)/slope between the limits, and ATANH_MAX above
  // the last one
  const ATANH_LIMIT_1$1 = 0.664;
  const ATANH_LIMIT_2$1 = 0.9217;
  const ATANH_LIMIT_3$1 = 0.9951;
  const ATANH_LIMIT_4$1 = 0.9998;
  const ATANH_OFFSET_2$1 = 0.4064;      // the first piece starts at 0
  const ATANH_OFFSET_3$1 = 0.8378;
  const ATANH_OFFSET_4$1 = 0.9914;
  const ATANH_SLOPE_1$1 = 0.83;
  const ATANH_SLOPE_2$1 = 0.322;
  const ATANH_SLOPE_3$1 = 0.0524;
  const ATANH_SLOPE_4$1 = 0.0012;
  const ATANH_MAX$1 = 7;

  // the error function: a power series below ERF_SERIES_END, a continued fraction above it
  const ERF_SERIES_END$1 = 2.5;
  const ERF_PRECISION$1 = 1e-17;        // of the last term
  const ERF_FRACTIONS$1 = 60;
  const BESSEL_PRECISION = 1e-12;     // of the last term

  var C = /*#__PURE__*/Object.freeze({
    __proto__: null,
    ALNUM_BASE: ALNUM_BASE,
    AP_73: AP_73,
    AP_BOTH_CALLS: AP_BOTH_CALLS,
    AP_CALL_BITS: AP_CALL_BITS,
    AP_CQ: AP_CQ,
    AP_DUMMY_CALL: AP_DUMMY_CALL,
    AP_LLR_GAIN: AP_LLR_GAIN,
    AP_MYCALL: AP_MYCALL,
    AP_RR73: AP_RR73,
    AP_RR73_REPORT: AP_RR73_REPORT,
    AP_RRR: AP_RRR,
    AP_TYPES: AP_TYPES,
    AP_WIDTH: AP_WIDTH,
    ATANH_LIMIT_1: ATANH_LIMIT_1$1,
    ATANH_LIMIT_2: ATANH_LIMIT_2$1,
    ATANH_LIMIT_3: ATANH_LIMIT_3$1,
    ATANH_LIMIT_4: ATANH_LIMIT_4$1,
    ATANH_MAX: ATANH_MAX$1,
    ATANH_OFFSET_2: ATANH_OFFSET_2$1,
    ATANH_OFFSET_3: ATANH_OFFSET_3$1,
    ATANH_OFFSET_4: ATANH_OFFSET_4$1,
    ATANH_SLOPE_1: ATANH_SLOPE_1$1,
    ATANH_SLOPE_2: ATANH_SLOPE_2$1,
    ATANH_SLOPE_3: ATANH_SLOPE_3$1,
    ATANH_SLOPE_4: ATANH_SLOPE_4$1,
    BAD_CQ: BAD_CQ,
    BAND_ABOVE: BAND_ABOVE$1,
    BAND_ALIGN: BAND_ALIGN,
    BAND_BELOW: BAND_BELOW$1,
    BAND_BLOCK: BAND_BLOCK,
    BAND_BLOCKS: BAND_BLOCKS,
    BAND_FFT: BAND_FFT,
    BAND_HIGH: BAND_HIGH,
    BAND_HIGH_LIMIT: BAND_HIGH_LIMIT,
    BAND_LOW: BAND_LOW,
    BAND_LOW_LIMIT: BAND_LOW_LIMIT,
    BAND_MARGIN_HIGH: BAND_MARGIN_HIGH,
    BAND_MARGIN_LOW: BAND_MARGIN_LOW,
    BAND_MAX_BIN: BAND_MAX_BIN,
    BAND_MIN_WIDTH: BAND_MIN_WIDTH,
    BASEBAND_FT8: BASEBAND_FT8,
    BASE_CALL_FORM: BASE_CALL_FORM,
    BASE_CALL_LEN: BASE_CALL_LEN,
    BASE_PERCENTILE: BASE_PERCENTILE,
    BASE_POINTS: BASE_POINTS,
    BASE_RAISE_DB: BASE_RAISE_DB,
    BASE_REF_DB: BASE_REF_DB,
    BASE_SEGMENTS: BASE_SEGMENTS,
    BASE_SPECTRA: BASE_SPECTRA,
    BASE_TERMS: BASE_TERMS,
    BATCHES_AHEAD: BATCHES_AHEAD,
    BATCHES_MIN: BATCHES_MIN,
    BATCH_MAX: BATCH_MAX,
    BAUD: BAUD$1,
    BESSEL_PRECISION: BESSEL_PRECISION,
    BITS_ALTERNATE: BITS_ALTERNATE$1,
    BITS_BYTES: BITS_BYTES$1,
    BITS_NIBBLES: BITS_NIBBLES$1,
    BITS_PAIRS: BITS_PAIRS$1,
    BIT_CHECKS: BIT_CHECKS$1,
    BP_LEARNT: BP_LEARNT$1,
    BP_MAX_ITER: BP_MAX_ITER$1,
    BP_MIN_CHECKS: BP_MIN_CHECKS$1,
    BP_MIN_ITER: BP_MIN_ITER$1,
    BP_STALL: BP_STALL$1,
    BRIGHTEST_DB: BRIGHTEST_DB,
    BYTE_BITS: BYTE_BITS$1,
    BYTE_MASK: BYTE_MASK$1,
    CALL58_BITS: CALL58_BITS,
    CALL_ALPHABETS: CALL_ALPHABETS,
    CALL_AREA_MAX: CALL_AREA_MAX,
    CALL_AREA_MIN: CALL_AREA_MIN,
    CALL_BITS: CALL_BITS,
    CALL_CHARS_1: CALL_CHARS_1,
    CALL_CHARS_2: CALL_CHARS_2,
    CALL_CHARS_3: CALL_CHARS_3,
    CALL_CHARS_4: CALL_CHARS_4,
    CALL_LEN: CALL_LEN,
    CALL_SUFFIX_MAX: CALL_SUFFIX_MAX,
    CHECK_BITS: CHECK_BITS$1,
    CODE_WORD_BITS: CODE_WORD_BITS,
    CODE_WORD_MASK: CODE_WORD_MASK,
    COL_BOX: COL_BOX,
    COL_RULER: COL_RULER,
    COL_SYNC: COL_SYNC,
    COL_TEXT: COL_TEXT,
    COL_TEXT_BACK: COL_TEXT_BACK,
    COL_THRESHOLD: COL_THRESHOLD,
    COL_TICK: COL_TICK,
    COSTAS: COSTAS$3,
    COSTAS_ARRAYS: COSTAS_ARRAYS$3,
    COSTAS_LEN: COSTAS_LEN$3,
    COSTAS_STEP: COSTAS_STEP$3,
    CQ_ABC_FORM: CQ_ABC_FORM,
    CQ_ABC_LEN: CQ_ABC_LEN,
    CQ_NUM_DIGITS: CQ_NUM_DIGITS,
    CQ_NUM_FORM: CQ_NUM_FORM,
    CRC_BITS: CRC_BITS,
    CRC_INPUT_BITS: CRC_INPUT_BITS,
    CRC_POLYNOMIAL: CRC_POLYNOMIAL,
    CTY_CALL_MAX: CTY_CALL_MAX,
    CTY_CALL_MIN: CTY_CALL_MIN,
    CTY_FIELDS: CTY_FIELDS,
    CTY_GUANTANAMO: CTY_GUANTANAMO,
    CTY_GUANTANAMO_LENGTHS: CTY_GUANTANAMO_LENGTHS,
    CTY_GUANTANAMO_OTHERS: CTY_GUANTANAMO_OTHERS,
    CTY_MARKS: CTY_MARKS,
    CTY_NO_PREFIX: CTY_NO_PREFIX,
    DARKEST_DB: DARKEST_DB,
    DATA_SYMBOLS: DATA_SYMBOLS$3,
    DB_PER_BEL: DB_PER_BEL,
    DEPTH_DEEP: DEPTH_DEEP,
    DEPTH_FAST: DEPTH_FAST,
    DEPTH_NORMAL: DEPTH_NORMAL,
    DIGIT_BASE: DIGIT_BASE,
    DOWN: DOWN,
    DOWN_FFT: DOWN_FFT$1,
    DOWN_RATE: DOWN_RATE$1,
    DOWN_SAMPLES: DOWN_SAMPLES$1,
    DOWN_SYMBOL: DOWN_SYMBOL$1,
    DUP_FREQ: DUP_FREQ,
    DUP_TIME: DUP_TIME,
    DXP_REPORT_BITS: DXP_REPORT_BITS,
    DXP_REPORT_MAX: DXP_REPORT_MAX,
    DXP_REPORT_OFFSET: DXP_REPORT_OFFSET,
    DXP_WORDS: DXP_WORDS,
    EARLY_MAX_DT: EARLY_MAX_DT,
    ERF_FRACTIONS: ERF_FRACTIONS$1,
    ERF_PRECISION: ERF_PRECISION$1,
    ERF_SERIES_END: ERF_SERIES_END$1,
    FD_CLASS_BITS: FD_CLASS_BITS,
    FD_ENTRY_FORM: FD_ENTRY_FORM,
    FD_SECTION_BITS: FD_SECTION_BITS,
    FD_TX_BITS: FD_TX_BITS,
    FD_TX_MAX: FD_TX_MAX,
    FD_TX_PER_TYPE: FD_TX_PER_TYPE,
    FD_WORDS_MAX: FD_WORDS_MAX,
    FD_WORDS_MIN: FD_WORDS_MIN,
    FILTER_LEN: FILTER_LEN$1,
    FILTER_LEN_LONG: FILTER_LEN_LONG$1,
    FIT_MIN_POWER: FIT_MIN_POWER,
    FREE_TEXT_CHARS: FREE_TEXT_CHARS,
    FREE_TEXT_LEN: FREE_TEXT_LEN,
    FREQ_OFFSETS: FREQ_OFFSETS$1,
    FREQ_SEARCH: FREQ_SEARCH,
    FREQ_STEP: FREQ_STEP,
    GFSK_BT: GFSK_BT$1,
    GLYPH_ADVANCE: GLYPH_ADVANCE,
    GLYPH_HEIGHT: GLYPH_HEIGHT,
    GRADIENT: GRADIENT,
    GRADIENT_SIZE: GRADIENT_SIZE,
    GRAY_MAP: GRAY_MAP$2,
    GRID4_BIT: GRID4_BIT,
    GRID4_BITS: GRID4_BITS,
    GRID4_FORM: GRID4_FORM,
    GRID4_START_FORM: GRID4_START_FORM,
    GRID6_BITS: GRID6_BITS,
    GRID6_FORM: GRID6_FORM,
    GRID_FIELDS: GRID_FIELDS,
    HASH10: HASH10,
    HASH12: HASH12,
    HASH22: HASH22,
    HASHED_MIN_LEN: HASHED_MIN_LEN,
    HASHES: HASHES,
    HASH_CHARS: HASH_CHARS,
    HASH_FILE_HEADER: HASH_FILE_HEADER,
    HASH_MULTIPLIER: HASH_MULTIPLIER,
    HASH_PRODUCT_BITS: HASH_PRODUCT_BITS,
    HEX_BASE: HEX_BASE,
    HEX_BITS: HEX_BITS,
    HIGH_FREQUENCY: HIGH_FREQUENCY,
    I3_BIT: I3_BIT,
    I3_EU_VHF: I3_EU_VHF,
    I3_N3: I3_N3,
    I3_NONSTANDARD: I3_NONSTANDARD,
    I3_RTTY: I3_RTTY,
    I3_STANDARD: I3_STANDARD,
    I3_STANDARD_P: I3_STANDARD_P,
    INFORMATION_SIZE: INFORMATION_SIZE,
    INFORMATION_STEPS: INFORMATION_STEPS,
    LABEL_CHARS: LABEL_CHARS,
    LABEL_EDGE: LABEL_EDGE,
    LABEL_GAP: LABEL_GAP,
    LABEL_STEP: LABEL_STEP,
    LDPC_K: LDPC_K$1,
    LDPC_M: LDPC_M$1,
    LDPC_N: LDPC_N$3,
    LETTER_BASE: LETTER_BASE,
    LLR_LIMIT: LLR_LIMIT$1,
    LLR_SCALE: LLR_SCALE,
    LLR_SETS: LLR_SETS,
    LOW_FREQUENCY: LOW_FREQUENCY,
    MAX_CALLS: MAX_CALLS,
    MAX_CANDIDATES: MAX_CANDIDATES,
    MAX_DECODES: MAX_DECODES,
    MAX_GRID4: MAX_GRID4,
    MAX_GRID6: MAX_GRID6,
    MAX_HARD_ERRORS: MAX_HARD_ERRORS,
    MAX_PASSES: MAX_PASSES,
    MEDIAN_DB: MEDIAN_DB,
    MEMORY_ANSWERS: MEMORY_ANSWERS,
    MEMORY_CAP: MEMORY_CAP$1,
    MEMORY_CHANCE: MEMORY_CHANCE$1,
    MEMORY_CHANCE_COARSE: MEMORY_CHANCE_COARSE$1,
    MEMORY_COARSE: MEMORY_COARSE$1,
    MEMORY_DF: MEMORY_DF$1,
    MEMORY_DT: MEMORY_DT$1,
    MEMORY_GROUPS: MEMORY_GROUPS$1,
    MEMORY_HZ: MEMORY_HZ$1,
    MEMORY_LEAST: MEMORY_LEAST,
    MEMORY_LEAST_COARSE: MEMORY_LEAST_COARSE,
    MEMORY_LEAST_HALF: MEMORY_LEAST_HALF,
    MEMORY_LEAST_STRICT: MEMORY_LEAST_STRICT,
    MEMORY_LEAST_STRICT_HALF: MEMORY_LEAST_STRICT_HALF,
    MEMORY_NEAR: MEMORY_NEAR,
    MEMORY_PARTNERS: MEMORY_PARTNERS,
    MEMORY_REPORT_MAX: MEMORY_REPORT_MAX,
    MEMORY_REPORT_MIN: MEMORY_REPORT_MIN,
    MEMORY_SEED: MEMORY_SEED,
    MEMORY_SLOTS: MEMORY_SLOTS,
    MEMORY_SPREAD_MIN: MEMORY_SPREAD_MIN,
    MEMORY_STATIONS: MEMORY_STATIONS,
    MEMORY_TEXTS: MEMORY_TEXTS,
    MIDDLE_SAMPLES: MIDDLE_SAMPLES,
    MIN_CALL_LEN: MIN_CALL_LEN,
    MIN_FFTS: MIN_FFTS,
    MIN_ROWS: MIN_ROWS,
    MSG_BITS: MSG_BITS,
    MSG_LEN: MSG_LEN,
    N3_BIT: N3_BIT,
    N3_DXPEDITION: N3_DXPEDITION,
    N3_FIELD_DAY: N3_FIELD_DAY,
    N3_FIELD_DAY_2: N3_FIELD_DAY_2,
    N3_FREE_TEXT: N3_FREE_TEXT,
    N3_TELEMETRY: N3_TELEMETRY,
    N3_WSPR: N3_WSPR,
    NOISE_QUANTILE: NOISE_QUANTILE,
    NOMINAL_START: NOMINAL_START,
    NONSTD_CALL_FORM: NONSTD_CALL_FORM,
    NONSTD_CQ_MIN: NONSTD_CQ_MIN,
    NONSTD_ENDS: NONSTD_ENDS,
    NONSTD_REPORT_BITS: NONSTD_REPORT_BITS,
    NONSTD_WORDS_MAX: NONSTD_WORDS_MAX,
    NONSTD_WORDS_MIN: NONSTD_WORDS_MIN,
    NUTTALL: NUTTALL,
    OSD_HASH_BITS: OSD_HASH_BITS$1,
    OSD_LEAST_MORE: OSD_LEAST_MORE,
    OSD_MAX_ERRORS: OSD_MAX_ERRORS$1,
    OSD_MAX_TRIES: OSD_MAX_TRIES,
    OSD_PIVOT_EXTRA: OSD_PIVOT_EXTRA$1,
    OSD_TEST_BITS: OSD_TEST_BITS$1,
    OSD_TRIES_DEEP: OSD_TRIES_DEEP,
    P10_TO_MEAN: P10_TO_MEAN,
    PALETTE_SIZE: PALETTE_SIZE,
    PASSES_FAST: PASSES_FAST,
    PASSES_FULL: PASSES_FULL,
    PERCENT: PERCENT,
    PHASE_BLOCK: PHASE_BLOCK$1,
    PLACEHOLDER_CALL: PLACEHOLDER_CALL,
    PULSE_FLAT: PULSE_FLAT$1,
    PULSE_SYMBOLS: PULSE_SYMBOLS,
    QSO_FREQ: QSO_FREQ,
    QSO_NEAR: QSO_NEAR,
    QUAL_SCALE: QUAL_SCALE,
    RAMP_FRACTION: RAMP_FRACTION$1,
    RANDOM_FACTOR: RANDOM_FACTOR,
    RANDOM_STEP: RANDOM_STEP,
    RATE_LOW: RATE_LOW,
    REPORT_73: REPORT_73,
    REPORT_BLANK: REPORT_BLANK,
    REPORT_FIRST: REPORT_FIRST,
    REPORT_FORM: REPORT_FORM,
    REPORT_MAX: REPORT_MAX,
    REPORT_OFFSET: REPORT_OFFSET,
    REPORT_RR73: REPORT_RR73,
    REPORT_RRR: REPORT_RRR,
    REPORT_WRAP: REPORT_WRAP,
    REPORT_WRAP_MAX: REPORT_WRAP_MAX,
    REPORT_WRAP_MIN: REPORT_WRAP_MIN,
    RESAMPLE_BETA: RESAMPLE_BETA,
    RESAMPLE_CROSSINGS: RESAMPLE_CROSSINGS,
    REUSE_CHANGE: REUSE_CHANGE,
    REUSE_CHANGE_DEEP: REUSE_CHANGE_DEEP,
    REUSE_CHANGE_LAST: REUSE_CHANGE_LAST,
    RGB: RGB,
    RGB_BOX: RGB_BOX,
    RGB_RULER: RGB_RULER,
    RGB_SYNC: RGB_SYNC,
    RGB_TEXT: RGB_TEXT,
    RGB_TEXT_BACK: RGB_TEXT_BACK,
    RGB_THRESHOLD: RGB_THRESHOLD,
    RGB_TICK: RGB_TICK,
    ROGER_BIT: ROGER_BIT,
    ROW_PIXELS: ROW_PIXELS,
    ROW_PIXELS_MAX: ROW_PIXELS_MAX,
    RTTY_EXCH_BITS: RTTY_EXCH_BITS,
    RTTY_OTHER_MAX: RTTY_OTHER_MAX,
    RTTY_OTHER_PREFIX: RTTY_OTHER_PREFIX,
    RTTY_REPORT_BASE: RTTY_REPORT_BASE,
    RTTY_REPORT_BITS: RTTY_REPORT_BITS,
    RTTY_REPORT_FORM: RTTY_REPORT_FORM,
    RTTY_REPORT_MAX: RTTY_REPORT_MAX,
    RTTY_REPORT_STEP: RTTY_REPORT_STEP,
    RTTY_STATE_BASE: RTTY_STATE_BASE,
    RTTY_WORDS: RTTY_WORDS,
    RTTY_WORDS_MAX: RTTY_WORDS_MAX,
    RULER_END: RULER_END,
    RULER_HEIGHT: RULER_HEIGHT,
    RULER_TEXT_Y: RULER_TEXT_Y,
    SAMPLE_BITS: SAMPLE_BITS,
    SAMPLE_BYTES: SAMPLE_BYTES,
    SAMPLE_MAX: SAMPLE_MAX,
    SAMPLE_RATE: SAMPLE_RATE$1,
    SECOND_TRIES: SECOND_TRIES,
    SECOND_TRY_HZ: SECOND_TRY_HZ,
    SECOND_TRY_STEPS: SECOND_TRY_STEPS,
    SECTIONS: SECTIONS$1,
    SERIAL_DIGITS: SERIAL_DIGITS,
    SIGNAL_SAMPLES: SIGNAL_SAMPLES$1,
    SILENT_ROW: SILENT_ROW,
    SLOT_SAMPLES: SLOT_SAMPLES$1,
    SNR_BANDWIDTH_DB: SNR_BANDWIDTH_DB,
    SNR_MIN: SNR_MIN$1,
    SNR_NOISE_SCALE: SNR_NOISE_SCALE,
    SNR_RATIO_FLOOR: SNR_RATIO_FLOOR,
    SNR_RATIO_MIN: SNR_RATIO_MIN,
    SPEC_BINS: SPEC_BINS$1,
    SPEC_DF: SPEC_DF$1,
    SPEC_FFT: SPEC_FFT$1,
    SPEC_SCALE: SPEC_SCALE,
    SPEC_STEP: SPEC_STEP$1,
    STATES: STATES$1,
    STD_WORDS_MAX: STD_WORDS_MAX,
    STD_WORDS_MIN: STD_WORDS_MIN,
    SUBSQUARES: SUBSQUARES,
    SUBSQUARES_OPT: SUBSQUARES_OPT,
    SUB_BLOCK: SUB_BLOCK$1,
    SUB_BLOCKS: SUB_BLOCKS$1,
    SUFFIX_P: SUFFIX_P,
    SUFFIX_R: SUFFIX_R,
    SYMBOLS: SYMBOLS$4,
    SYMBOL_BITS: SYMBOL_BITS$2,
    SYMBOL_SAMPLES: SYMBOL_SAMPLES$1,
    SYMBOL_STEPS: SYMBOL_STEPS,
    SYNCMIN_DEEP: SYNCMIN_DEEP,
    SYNCMIN_EARLY: SYNCMIN_EARLY,
    SYNCMIN_NORMAL: SYNCMIN_NORMAL,
    SYNCMIN_TRACK: SYNCMIN_TRACK,
    SYNC_DASH: SYNC_DASH,
    SYNC_DIM: SYNC_DIM,
    SYNC_HEIGHT: SYNC_HEIGHT,
    SYNC_LAG_MAX: SYNC_LAG_MAX,
    SYNC_LAG_NEAR: SYNC_LAG_NEAR,
    SYNC_LAG_START: SYNC_LAG_START,
    SYNC_MAXIMUM: SYNC_MAXIMUM,
    SYNC_MIN_HEIGHT: SYNC_MIN_HEIGHT,
    SYNC_MIN_SCALE: SYNC_MIN_SCALE,
    SYNC_PAD: SYNC_PAD,
    SYNC_PAD_END: SYNC_PAD_END,
    SYNC_PERCENTILE: SYNC_PERCENTILE,
    SYNC_REJECT: SYNC_REJECT,
    SYNC_SECOND_TRY: SYNC_SECOND_TRY,
    SYNC_SPECTRA: SYNC_SPECTRA,
    SYNC_WEAK: SYNC_WEAK,
    TANH_LIMIT: TANH_LIMIT$1,
    TANH_P1: TANH_P1$1,
    TANH_P11: TANH_P11$1,
    TANH_P13: TANH_P13$1,
    TANH_P3: TANH_P3$1,
    TANH_P5: TANH_P5$1,
    TANH_P7: TANH_P7$1,
    TANH_P9: TANH_P9$1,
    TANH_Q0: TANH_Q0$1,
    TANH_Q2: TANH_Q2$1,
    TANH_Q4: TANH_Q4$1,
    TANH_Q6: TANH_Q6$1,
    TAPER_BINS: TAPER_BINS$1,
    TELEMETRY_BITS: TELEMETRY_BITS,
    TELEMETRY_DIGITS: TELEMETRY_DIGITS,
    TELEMETRY_FORM: TELEMETRY_FORM,
    TELEMETRY_GROUP: TELEMETRY_GROUP,
    TICK: TICK,
    TICK_LABEL: TICK_LABEL,
    TICK_LEN: TICK_LEN,
    TICK_LEN_LABEL: TICK_LEN_LABEL,
    TIME_REFINE: TIME_REFINE,
    TIME_SEARCH: TIME_SEARCH,
    TINY: TINY$1,
    TINY_POWER: TINY_POWER,
    TINY_PRODUCT: TINY_PRODUCT$1,
    TOGETHER_BLOCKS: TOGETHER_BLOCKS$1,
    TOGETHER_DAMP: TOGETHER_DAMP$1,
    TOGETHER_LEAST: TOGETHER_LEAST$1,
    TOGETHER_NEAR: TOGETHER_NEAR$1,
    TOGETHER_ROUNDS: TOGETHER_ROUNDS$1,
    TOKENS: TOKENS,
    TOKEN_CQ: TOKEN_CQ,
    TOKEN_CQ_ABC: TOKEN_CQ_ABC,
    TOKEN_CQ_ABC_LAST: TOKEN_CQ_ABC_LAST,
    TOKEN_CQ_NUM: TOKEN_CQ_NUM,
    TOKEN_CQ_NUM_LAST: TOKEN_CQ_NUM_LAST,
    TOKEN_DE: TOKEN_DE,
    TOKEN_QRZ: TOKEN_QRZ,
    TONES: TONES$4,
    TRACK_ALL: TRACK_ALL,
    TRACK_CALM: TRACK_CALM,
    TRACK_CHECK_ERRORS: TRACK_CHECK_ERRORS,
    TRACK_CHECK_ERRORS_RARE: TRACK_CHECK_ERRORS_RARE,
    TRACK_CHECK_SHARE: TRACK_CHECK_SHARE,
    TRACK_CHECK_SLACK: TRACK_CHECK_SLACK,
    TRACK_EVEN_MAX: TRACK_EVEN_MAX,
    TRACK_EXP_SAFE: TRACK_EXP_SAFE,
    TRACK_FAST: TRACK_FAST,
    TRACK_FEEDBACK: TRACK_FEEDBACK,
    TRACK_FEEDBACK_MAX: TRACK_FEEDBACK_MAX,
    TRACK_FIRST: TRACK_FIRST,
    TRACK_HIT: TRACK_HIT,
    TRACK_HIT_NOISE: TRACK_HIT_NOISE,
    TRACK_KNOWN: TRACK_KNOWN,
    TRACK_LEAST_FIRST: TRACK_LEAST_FIRST,
    TRACK_LEAST_LAST: TRACK_LEAST_LAST,
    TRACK_LEAST_OTHERS: TRACK_LEAST_OTHERS,
    TRACK_LEAST_ROUNDS: TRACK_LEAST_ROUNDS,
    TRACK_LEVELS: TRACK_LEVELS,
    TRACK_LLR: TRACK_LLR,
    TRACK_LOG_MIN: TRACK_LOG_MIN,
    TRACK_LOOSE: TRACK_LOOSE,
    TRACK_OFFSET: TRACK_OFFSET,
    TRACK_OSD_TRIES: TRACK_OSD_TRIES,
    TRACK_PHASES: TRACK_PHASES,
    TRACK_PULSE: TRACK_PULSE,
    TRACK_QUICK: TRACK_QUICK,
    TRACK_ROUNDS: TRACK_ROUNDS,
    TRACK_SLOW: TRACK_SLOW,
    TRACK_SNR_MAX: TRACK_SNR_MAX,
    TRACK_SNR_MIN: TRACK_SNR_MIN,
    TRACK_STEADY: TRACK_STEADY,
    TRACK_TAP_MIN: TRACK_TAP_MIN,
    TRACK_TONE_NOISE_MIN: TRACK_TONE_NOISE_MIN,
    TRACK_TRIES: TRACK_TRIES,
    TRACK_TRY_STEPS: TRACK_TRY_STEPS,
    TRACK_UNEVEN_MIN: TRACK_UNEVEN_MIN,
    TRACK_UNLIKELY: TRACK_UNLIKELY,
    TRACK_WEAK_TONES: TRACK_WEAK_TONES,
    TRIALS: TRIALS$1,
    TRIAL_FFT: TRIAL_FFT$1,
    TRIAL_STEP: TRIAL_STEP$1,
    TWO_PI: TWO_PI$3,
    TYPE_BITS: TYPE_BITS,
    UNKNOWN_CALL: UNKNOWN_CALL,
    VHF_EXCH_DIV: VHF_EXCH_DIV,
    VHF_EXCH_MAX: VHF_EXCH_MAX,
    VHF_EXCH_MIN: VHF_EXCH_MIN,
    VHF_REPORT_BASE: VHF_REPORT_BASE,
    VHF_REPORT_BITS: VHF_REPORT_BITS,
    VHF_SERIAL_BITS: VHF_SERIAL_BITS,
    VHF_SERIAL_MAX: VHF_SERIAL_MAX,
    VHF_WORDS_MAX: VHF_WORDS_MAX,
    VHF_WORDS_MIN: VHF_WORDS_MIN,
    WAV_CHUNK_LEN: WAV_CHUNK_LEN,
    WAV_DATA: WAV_DATA,
    WAV_FMT: WAV_FMT,
    WAV_FMT_BITS: WAV_FMT_BITS,
    WAV_FMT_BYTE_RATE: WAV_FMT_BYTE_RATE,
    WAV_FMT_CHANNELS: WAV_FMT_CHANNELS,
    WAV_FMT_FRAME: WAV_FMT_FRAME,
    WAV_FMT_LEN: WAV_FMT_LEN,
    WAV_FMT_RATE: WAV_FMT_RATE,
    WAV_HEADER_LEN: WAV_HEADER_LEN,
    WAV_MONO: WAV_MONO,
    WAV_PCM: WAV_PCM,
    WAV_RIFF: WAV_RIFF,
    WAV_RIFF_LEN: WAV_RIFF_LEN,
    WAV_TAG_LEN: WAV_TAG_LEN,
    WAV_WAVE: WAV_WAVE,
    WINDOW_SCALE: WINDOW_SCALE,
    WORD_73: WORD_73,
    WORD_CQ: WORD_CQ,
    WORD_CQ_MOD: WORD_CQ_MOD,
    WORD_CQ_SP: WORD_CQ_SP,
    WORD_DE: WORD_DE,
    WORD_LEN: WORD_LEN,
    WORD_QRZ: WORD_QRZ,
    WORD_R: WORD_R,
    WORD_RR73: WORD_RR73,
    WORD_RR73_NEXT: WORD_RR73_NEXT,
    WORD_RRR: WORD_RRR,
    WORD_R_SP: WORD_R_SP,
    WORD_TU: WORD_TU,
    WORD_TU_SP: WORD_TU_SP,
    WORKERS_MAX: WORKERS_MAX,
    WSPR_AFFIX_LEN: WSPR_AFFIX_LEN,
    WSPR_CALL_FORM: WSPR_CALL_FORM,
    WSPR_CALL_MAX: WSPR_CALL_MAX,
    WSPR_CALL_MIN: WSPR_CALL_MIN,
    WSPR_DBM_BITS: WSPR_DBM_BITS,
    WSPR_DBM_FORM: WSPR_DBM_FORM,
    WSPR_DBM_MAX: WSPR_DBM_MAX,
    WSPR_DBM_SCALE: WSPR_DBM_SCALE,
    WSPR_KIND_BIT: WSPR_KIND_BIT,
    WSPR_PREFIXES: WSPR_PREFIXES,
    WSPR_PREFIX_BITS: WSPR_PREFIX_BITS,
    WSPR_SUFFIX_2_LEN: WSPR_SUFFIX_2_LEN,
    WSPR_WORDS: WSPR_WORDS,
    WSPR_WORDS_GRID: WSPR_WORDS_GRID,
    ZOOM: ZOOM$1,
    ZOOM_ORDER: ZOOM_ORDER$1
  });

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // fft.js -- complex FFTs of any length that has no prime factors but 2, 3 and 5.
  //
  // Stockham's method: each pass combines groups of 4, 2, 3 or 5 values and writes them in
  // their final order to another buffer, so there is no reordering step. For a pass over
  // blocks of length n with radix p, m = n/p and stride s:
  //
  //     y[k + s(p q + j)] = w^(q j) * sum over i of x[k + s(q + m i)] e^(-2 pi i j/p)
  //     w = e^(-2 pi i/n),  q = 0..m-1,  k = 0..s-1

  const SQRT3_2 = Math.sqrt(3)/2;
  const C1 = Math.cos(TWO_PI$3/5), C2 = Math.cos(2*TWO_PI$3/5), S1 = Math.sin(TWO_PI$3/5), S2 = Math.sin(2*TWO_PI$3/5);

  function pass2(m, s, xr, xi, yr, yi, wr, wi) {
    for (let q = 0; q < m; q++) {
      const cr = wr[q], ci = wi[q];
      for (let a = s*q, b = a + s*m, o = 2*s*q, end = a + s; a < end; a++, b++, o++) {
        const ar = xr[a], ai = xi[a], br = xr[b], bi = xi[b], dr = ar - br, di = ai - bi;
        yr[o] = ar + br; yi[o] = ai + bi;
        yr[o + s] = dr*cr - di*ci; yi[o + s] = dr*ci + di*cr;
      }
    }
  }

  function pass3(m, s, xr, xi, yr, yi, wr, wi) {
    for (let q = 0; q < m; q++) {
      const c1 = wr[2*q], d1 = wi[2*q], c2 = wr[2*q + 1], d2 = wi[2*q + 1];
      for (let a = s*q, o = 3*s*q, end = a + s; a < end; a++, o++) {
        const b = a + s*m, c = b + s*m, ar = xr[a], ai = xi[a];
        const tr = xr[b] + xr[c], ti = xi[b] + xi[c], ur = SQRT3_2*(xr[b] - xr[c]), ui = SQRT3_2*(xi[b] - xi[c]);
        const mr = ar - 0.5*tr, mi = ai - 0.5*ti;
        const pr = mr + ui, pi = mi - ur, qr = mr - ui, qi = mi + ur;
        yr[o] = ar + tr; yi[o] = ai + ti;
        yr[o + s] = pr*c1 - pi*d1; yi[o + s] = pr*d1 + pi*c1;
        yr[o + 2*s] = qr*c2 - qi*d2; yi[o + 2*s] = qr*d2 + qi*c2;
      }
    }
  }

  function pass4(m, s, xr, xi, yr, yi, wr, wi) {
    const sm = s*m, s2 = 2*s, s3 = 3*s;
    for (let q = 0, t = 0; q < m; q++, t += 3) {
      const c1 = wr[t], d1 = wi[t], c2 = wr[t + 1], d2 = wi[t + 1], c3 = wr[t + 2], d3 = wi[t + 2];
      for (let a = s*q, o = 4*s*q, end = a + s; a < end; a++, o++) {
        const b = a + sm, c = b + sm, d = c + sm;
        const ar = xr[a], ai = xi[a], br = xr[b], bi = xi[b], cr = xr[c], ci = xi[c], dr = xr[d], di = xi[d];
        const er = ar + cr, ei = ai + ci, fr = ar - cr, fi = ai - ci, gr = br + dr, gi = bi + di, hr = bi - di, hi = dr - br;
        const pr = fr + hr, pi = fi + hi, qr = er - gr, qi = ei - gi, rr = fr - hr, ri = fi - hi;
        yr[o] = er + gr; yi[o] = ei + gi;
        yr[o + s] = pr*c1 - pi*d1; yi[o + s] = pr*d1 + pi*c1;
        yr[o + s2] = qr*c2 - qi*d2; yi[o + s2] = qr*d2 + qi*c2;
        yr[o + s3] = rr*c3 - ri*d3; yi[o + s3] = rr*d3 + ri*c3;
      }
    }
  }

  /** The first pass (s = 1), for an input that is 0 except for its first head and its last
   * tail values. Most groups of 4 then have only one or two values. */
  function firstPass4(m, xr, xi, yr, yi, wr, wi, head, tail) {
    const m2 = 2*m, m3 = 3*m, size = 4*m;
    for (let q = 0, t = 0, o = 0; q < m; q++, t += 3, o += 4) {
      const c1 = wr[t], d1 = wi[t], c2 = wr[t + 1], d2 = wi[t + 1], c3 = wr[t + 2], d3 = wi[t + 2];
      const ar = xr[q], ai = xi[q];
      let pr = ar, pi = ai, qr = ar, qi = ai, rr = ar, ri = ai, sr = ar, si = ai;
      if (q + m < head) {
        const br = xr[q + m], bi = xi[q + m];
        sr += br; si += bi; pr += bi; pi -= br; qr -= br; qi -= bi; rr -= bi; ri += br;
      }
      if (q + m2 < head || q + m2 >= size - tail) {
        const cr = xr[q + m2], ci = xi[q + m2];
        sr += cr; si += ci; pr -= cr; pi -= ci; qr += cr; qi += ci; rr -= cr; ri -= ci;
      }
      if (q + m3 < head || q + m3 >= size - tail) {
        const dr = xr[q + m3], di = xi[q + m3];
        sr += dr; si += di; pr -= di; pi += dr; qr -= dr; qi -= di; rr += di; ri -= dr;
      }
      yr[o] = sr; yi[o] = si;
      yr[o + 1] = pr*c1 - pi*d1; yi[o + 1] = pr*d1 + pi*c1;
      yr[o + 2] = qr*c2 - qi*d2; yi[o + 2] = qr*d2 + qi*c2;
      yr[o + 3] = rr*c3 - ri*d3; yi[o + 3] = rr*d3 + ri*c3;
    }
  }

  function pass5(m, s, xr, xi, yr, yi, wr, wi) {
    for (let q = 0, t = 0; q < m; q++, t += 4) {
      const w1 = wr[t], v1 = wi[t], w2 = wr[t + 1], v2 = wi[t + 1], w3 = wr[t + 2], v3 = wi[t + 2], w4 = wr[t + 3], v4 = wi[t + 3];
      for (let a = s*q, o = 5*s*q, end = a + s; a < end; a++, o++) {
        const b = a + s*m, c = b + s*m, d = c + s*m, e = d + s*m, ar = xr[a], ai = xi[a];
        const pr = xr[b] + xr[e], pi = xi[b] + xi[e], qr = xr[c] + xr[d], qi = xi[c] + xi[d];
        const rr = xr[b] - xr[e], ri = xi[b] - xi[e], sr = xr[c] - xr[d], si = xi[c] - xi[d];
        const fr = ar + C1*pr + C2*qr, fi = ai + C1*pi + C2*qi, gr = ar + C2*pr + C1*qr, gi = ai + C2*pi + C1*qi;
        const hr = S1*ri + S2*si, hi = -(S1*rr + S2*sr), kr = S2*ri - S1*si, ki = -(S2*rr - S1*sr);
        const r1 = fr + hr, i1 = fi + hi, r4 = fr - hr, i4 = fi - hi, r2 = gr + kr, i2 = gi + ki, r3 = gr - kr, i3 = gi - ki;
        yr[o] = ar + pr + qr; yi[o] = ai + pi + qi;
        yr[o + s] = r1*w1 - i1*v1; yi[o + s] = r1*v1 + i1*w1;
        yr[o + 2*s] = r2*w2 - i2*v2; yi[o + 2*s] = r2*v2 + i2*w2;
        yr[o + 3*s] = r3*w3 - i3*v3; yi[o + 3*s] = r3*v3 + i3*w3;
        yr[o + 4*s] = r4*w4 - i4*v4; yi[o + 4*s] = r4*v4 + i4*w4;
      }
    }
  }

  const PASSES = {2: pass2, 3: pass3, 4: pass4, 5: pass5};

  class FFT {
    #passes = []; #scratchR; #scratchI;

    constructor(size) {
      this.size = size;
      /** the input goes here, and it is overwritten */
      this.inR = new Float64Array(size);
      this.inI = new Float64Array(size);
      this.#scratchR = new Float64Array(size);
      this.#scratchI = new Float64Array(size);
      /** where the result of the last run is: the input buffers or two others */
      this.outR = this.inR;
      this.outI = this.inI;
      if (size % 4) throw new RangeError(`no FFT of length ${size}`);
      for (let n = size, s = 1; n > 1;) {
        const p = [4, 5, 3, 2].find(radix => n % radix === 0);
        if (!p) throw new RangeError(`no FFT of length ${size}`);
        const m = n/p, wr = new Float64Array(m*(p - 1)), wi = new Float64Array(m*(p - 1));
        for (let q = 0; q < m; q++) {
          for (let j = 1; j < p; j++) {
            wr[q*(p - 1) + j - 1] = Math.cos(TWO_PI$3*q*j/n);
            wi[q*(p - 1) + j - 1] = -Math.sin(TWO_PI$3*q*j/n);
          }
        }
        this.#passes.push({run: PASSES[p], m, s, wr, wi});
        n = m;
        s *= p;
      }
    }

    /** Transforms inR, inI into outR, outI. Only the first head and the last tail (at most
     * a half) of the values are used; the others count as 0. */
    run(head = this.size, tail = 0) {
      let xr = this.inR, xi = this.inI, yr = this.#scratchR, yi = this.#scratchI;
      for (const pass of this.#passes) {
        if (pass.s === 1) firstPass4(pass.m, xr, xi, yr, yi, pass.wr, pass.wi, head, tail);
        else pass.run(pass.m, pass.s, xr, xi, yr, yi, pass.wr, pass.wi);
        let t = xr; xr = yr; yr = t;
        t = xi; xi = yi; yi = t;
      }
      this.outR = xr;
      this.outI = xi;
    }
  }

  /** Power spectrum of real samples: |X(k)|^2, k = 1 ... n, of 2M samples, from one
   * complex FFT of length M with the even samples as real and the odd ones as imaginary
   * parts:
   *     X(k) = 1/2 [Z(k) + Z*(M-k)] - i/2 e^(-2 pi i k/2M) [Z(k) - Z*(M-k)] */
  class PowerSpectrum {
    #fft; #wr; #wi; #half;

    constructor(samples) {
      const half = samples/2;
      this.#half = half;
      this.#fft = new FFT(half);
      this.#wr = Float64Array.from({length: half + 1}, (_, k) => Math.cos(TWO_PI$3*k/samples));
      this.#wi = Float64Array.from({length: half + 1}, (_, k) => -Math.sin(TWO_PI$3*k/samples));
    }

    /** input: samples from x[at], times window (or 1 if null); only the first count are used */
    run(x, at, count, window, out, outAt, n, scale) {
      const fft = this.#fft, half = this.#half, re = fft.inR, im = fft.inI, wr = this.#wr, wi = this.#wi;
      if (window) for (let i = 0, j = 0; j < count; i++, j += 2) { re[i] = x[at + j]*window[j]; im[i] = x[at + j + 1]*window[j + 1]; }
      else for (let i = 0, j = at; j < at + count; i++, j += 2) { re[i] = x[j]; im[i] = x[j + 1]; }
      fft.run(count/2);
      const zr = fft.outR, zi = fft.outI, quarter = 0.25*scale;
      for (let k = 1; k < half && k <= n; k++) {
        const ar = zr[k], ai = zi[k], br = zr[half - k], bi = zi[half - k];
        const er = ar + br, ei = ai - bi, dr = ai + bi, di = br - ar, c = wr[k], s = wi[k];
        const xr = er + c*dr - s*di, xi = ei + c*di + s*dr;
        out[outAt + k - 1] = (xr*xr + xi*xi)*quarter;
      }
      if (n >= half) out[outAt + half - 1] = (zr[0] - zi[0])**2*scale;
    }

    /** power of bin 0 of the last run, not scaled */
    get zero() { return (this.#fft.outR[0] + this.#fft.outI[0])**2; }
  }

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // The tables of the (174,91) code, from WSJT-X.

  // the bits of each parity check, counted from 1
  const CHECKS = [
    [4, 31, 59, 91, 92, 96, 153], [5, 32, 60, 93, 115, 146], [6, 24, 61, 94, 122, 151],
    [7, 33, 62, 95, 96, 143], [8, 25, 63, 83, 93, 96, 148], [6, 32, 64, 97, 126, 138],
    [5, 34, 65, 78, 98, 107, 154], [9, 35, 66, 99, 139, 146], [10, 36, 67, 100, 107, 126],
    [11, 37, 67, 87, 101, 139, 158], [12, 38, 68, 102, 105, 155], [13, 39, 69, 103, 149, 162],
    [8, 40, 70, 82, 104, 114, 145], [14, 41, 71, 88, 102, 123, 156], [15, 42, 59, 106, 123, 159],
    [1, 33, 72, 106, 107, 157], [16, 43, 73, 108, 141, 160], [17, 37, 74, 81, 109, 131, 154],
    [11, 44, 75, 110, 121, 166], [45, 55, 64, 111, 130, 161, 173], [8, 46, 71, 112, 119, 166],
    [18, 36, 76, 89, 113, 114, 143], [19, 38, 77, 104, 116, 163], [20, 47, 70, 92, 138, 165],
    [2, 48, 74, 113, 128, 160], [21, 45, 78, 83, 117, 121, 151], [22, 47, 58, 118, 127, 164],
    [16, 39, 62, 112, 134, 158], [23, 43, 79, 120, 131, 145], [19, 35, 59, 73, 110, 125, 161],
    [20, 36, 63, 94, 136, 161], [14, 31, 79, 98, 132, 164], [3, 44, 80, 124, 127, 169],
    [19, 46, 81, 117, 135, 167], [7, 49, 58, 90, 100, 105, 168], [12, 50, 61, 118, 119, 144],
    [13, 51, 64, 114, 118, 157], [24, 52, 76, 129, 148, 149], [25, 53, 69, 90, 101, 130, 156],
    [20, 46, 65, 80, 120, 140, 170], [21, 54, 77, 100, 140, 171], [35, 82, 133, 142, 171, 174],
    [14, 30, 83, 113, 125, 170], [4, 29, 68, 120, 134, 173], [1, 4, 52, 57, 86, 136, 152],
    [26, 51, 56, 91, 122, 137, 168], [52, 84, 110, 115, 145, 168], [7, 50, 81, 99, 132, 173],
    [23, 55, 67, 95, 172, 174], [26, 41, 77, 109, 141, 148], [2, 27, 41, 61, 62, 115, 133],
    [27, 40, 56, 124, 125, 126], [18, 49, 55, 124, 141, 167], [6, 33, 85, 108, 116, 156],
    [28, 48, 70, 85, 105, 129, 158], [9, 54, 63, 131, 147, 155], [22, 53, 68, 109, 121, 174],
    [3, 13, 48, 78, 95, 123], [31, 69, 133, 150, 155, 169], [12, 43, 66, 89, 97, 135, 159],
    [5, 39, 75, 102, 136, 167], [2, 54, 86, 101, 135, 164], [15, 56, 87, 108, 119, 171],
    [10, 44, 82, 91, 111, 144, 149], [23, 34, 71, 94, 127, 153], [11, 49, 88, 92, 142, 157],
    [29, 34, 87, 97, 147, 162], [30, 50, 60, 86, 137, 142, 162], [10, 53, 66, 84, 112, 128, 165],
    [22, 57, 85, 93, 140, 159], [28, 32, 72, 103, 132, 166], [28, 29, 84, 88, 117, 143, 150],
    [1, 26, 45, 80, 128, 147], [17, 27, 89, 103, 116, 153], [51, 57, 98, 163, 165, 172],
    [21, 37, 73, 138, 152, 169], [16, 47, 76, 130, 137, 154], [3, 24, 30, 72, 104, 139],
    [9, 40, 90, 106, 134, 151], [15, 58, 60, 74, 111, 150, 163], [18, 42, 79, 144, 146, 152],
    [25, 38, 65, 99, 122, 160], [17, 42, 75, 129, 170, 172]];

  // the information bits that each parity bit adds up, 91 bits in hexadecimal
  const GENERATOR = [
    '8329ce11bf31eaf509f27fc', '761c264e25c259335493132', 'dc265902fb277c6410a1bdc',
    '1b3f417858cd2dd33ec7f62', '09fda4fee04195fd034783a', '077cccc11b8873ed5c3d48a',
    '29b62afe3ca036f4fe1a9da', '6054faf5f35d96d3b0c8c3e', 'e20798e4310eed27884ae90',
    '775c9c08e80e26ddae56318', 'b0b811028c2bf997213487c', '18a0c9231fc60adf5c5ea32',
    '76471e8302a0721e01b12b8', 'ffbccb80ca8341fafb47b2e', '66a72a158f9325a2bf67170',
    'c4243689fe85b1c51363a18', '0dff739414d1a1b34b1c270', '15b48830636c8b99894972e',
    '29a89c0d3de81d665489b0e', '4f126f37fa51cbe61bd6b94', '99c47239d0d97d3c84e0940',
    '1919b75119765621bb4f1e8', '09db12d731faee0b86df6b8', '488fc33df43fbdeea4eafb4',
    '827423ee40b675f756eb5fe', 'abe197c484cb74757144a9a', '2b500e4bc0ec5a6d2bdbdd0',
    'c474aa53d70218761669360', '8eba1a13db3390bd6718cec', '753844673a27782cc42012e',
    '06ff83a145c37035a5c1268', '3b37417858cc2dd33ec3f62', '9a4a5a28ee17ca9c324842c',
    'bc29f465309c977e89610a4', '2663ae6ddf8b5ce2bb29488', '46f231efe457034c1814418',
    '3fb2ce85abe9b0c72e06fbe', 'de87481f282c153971a0a2e', 'fcd7ccf23c69fa99bba1412',
    'f0261447e9490ca8e474cec', '4410115818196f95cdd7012', '088fc31df4bfbde2a4eafb4',
    'b8fef1b6307729fb0a078c0', '5afea7acccb77bbc9d99a90', '49a7016ac653f65ecdc9076',
    '1944d085be4e7da8d6cc7d0', '251f62adc4032f0ee714002', '56471f8702a0721e00b12b8',
    '2b8e4923f2dd51e2d537fa0', '6b550a40a66f4755de95c26', 'a18ad28d4e27fe92a4f6c84',
    '10c2e586388cb82a3d80758', 'ef34a41817ee02133db2eb0', '7e9c0c54325a9c15836e000',
    '3693e572d1fde4cdf079e86', 'bfb2cec5abe1b0c72e07fbe', '7ee18230c583cccc57d4b08',
    'a066cb2fedafc9f52664126', 'bb23725abc47cc5f4cc4cd2', 'ded9dba3bee40c59b5609b4',
    'd9a7016ac653e6decdc9036', '9ad46aed5f707f280ab5fc4', 'e5921c77822587316d7d3c2',
    '4f14da8242a8b86dca73352', '8b8b507ad467d4441df770e', '22831c9cf1169467ad04b68',
    '213b838fe2ae54c38ee7180', '5d926b6dd71f085181a4e12', '66ab79d4b29ee6e69509e56',
    '958148682d748a38dd68baa', 'b8ce020cf069c32a723ab14', 'f4331d6d461607e95752746',
    '6da23ba424b9596133cf9c8', 'a636bcbc7b30c5fbeae67fe', '5cb0d86a07df654a9089a20',
    'f11f106848780fc9ecdd80a', '1fbb5364fb8d2c9d730d5ba', 'fcb86bc70a50c9d02a5d034',
    'a534433029eac15f322e34c', 'c989d9c7c3d3b8c55d75130', '7bb38b2f0186d46643ae962',
    '2644ebadeb44b9467d1f42c', '608cc857594bfbb55d69600'];

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // ldpc.js -- the error-correcting code: 77 message bits, a CRC of 14 bits and 83
  // parity bits. A codeword is a Uint8Array of 174 bits.

  /** parity[m*LDPC_K + k] is 1 if parity bit m adds up information bit k */
  const parityOf = new Uint8Array(LDPC_M$1*LDPC_K$1);
  GENERATOR.forEach((row, m) => {
    for (let k = 0; k < LDPC_K$1; k++) {
      const digit = parseInt(row[Math.floor(k/HEX_BITS)], HEX_BASE);
      parityOf[m*LDPC_K$1 + k] = digit >> (HEX_BITS - 1 - k % HEX_BITS) & 1;
    }
  });

  /** CRC-14 of the message followed by 5 zeros */
  function crc14(message) {
    let crc = 0;
    for (let i = 0; i < CRC_INPUT_BITS; i++) {
      const top = crc >> (CRC_BITS - 1) & 1;
      crc = crc << 1 & (1 << CRC_BITS) - 1;
      if (top ^ (i < MSG_BITS ? message[i] : 0)) crc ^= CRC_POLYNOMIAL;
    }
    return crc;
  }

  /** The CRC is linear: the check of a word is the XOR of these for its set bits. A
   * valid word has the check 0. */
  const crcOf = new Uint16Array(LDPC_K$1);
  for (let k = 0; k < LDPC_K$1; k++) {
    if (k < MSG_BITS) {
      const one = new Uint8Array(MSG_BITS);
      one[k] = 1;
      crcOf[k] = crc14(one);
    } else crcOf[k] = 1 << (LDPC_K$1 - 1 - k);
  }

  /** the codeword of 77 message bits */
  function encode$1(message) {
    const word = new Uint8Array(LDPC_N$3);
    const crc = crc14(message);
    for (let i = 0; i < MSG_BITS; i++) word[i] = message[i];
    for (let i = 0; i < CRC_BITS; i++) word[MSG_BITS + i] = crc >> (CRC_BITS - 1 - i) & 1;
    for (let m = 0; m < LDPC_M$1; m++) {
      let sum = 0;
      for (let k = 0; k < LDPC_K$1; k++) sum ^= word[k] & parityOf[m*LDPC_K$1 + k];
      word[LDPC_K$1 + m] = sum;
    }
    return word;
  }

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // bp.js -- belief propagation, the first and faster stage of the error correction.

  // Constants of this file are faster than imported ones, which V8 reads from memory each time.
  const {BIT_CHECKS, BP_LEARNT, BP_MAX_ITER, BP_MIN_CHECKS, BP_MIN_ITER, BP_STALL, CHECK_BITS, LDPC_K, LDPC_M, LDPC_N: LDPC_N$2} = C;
  const {TANH_LIMIT, TANH_P1, TANH_P3, TANH_P5, TANH_P7, TANH_P9, TANH_P11, TANH_P13, TANH_Q0, TANH_Q2, TANH_Q4, TANH_Q6} = C;
  const {ATANH_LIMIT_1, ATANH_LIMIT_2, ATANH_LIMIT_3, ATANH_LIMIT_4, ATANH_MAX, ATANH_OFFSET_2, ATANH_OFFSET_3, ATANH_OFFSET_4,
    ATANH_SLOPE_1, ATANH_SLOPE_2, ATANH_SLOPE_3, ATANH_SLOPE_4} = C;

  // Edge e = CHECK_BITS*m + t joins check m and its bit number t.
  const size$1 = Uint8Array.from(CHECKS, bits => bits.length);
  const bitOf = new Uint8Array(LDPC_M*CHECK_BITS);
  const edgesOf = new Uint16Array(LDPC_N$2*BIT_CHECKS);
  {
    const count = new Uint8Array(LDPC_N$2);
    CHECKS.forEach((bits, m) => bits.forEach((bit, t) => {
      bitOf[CHECK_BITS*m + t] = bit - 1;
      edgesOf[BIT_CHECKS*(bit - 1) + count[bit - 1]++] = CHECK_BITS*m + t;
    }));
  }

  /** rational fit, error < 1e-6 */
  function tanh(x) {
    if (x > TANH_LIMIT) x = TANH_LIMIT;
    else if (x < -TANH_LIMIT) x = -TANH_LIMIT;
    const y = x*x;
    const p = ((((((TANH_P13*y + TANH_P11)*y + TANH_P9)*y + TANH_P7)*y + TANH_P5)*y + TANH_P3)*y + TANH_P1)*x;
    const q = ((TANH_Q6*y + TANH_Q4)*y + TANH_Q2)*y + TANH_Q0;
    return p/q;
  }

  /** 2 atanh(x), in straight pieces as in WSJT-X */
  function twiceAtanh(x) {
    const z = Math.abs(x);
    if (z <= ATANH_LIMIT_1) return x*(2/ATANH_SLOPE_1);     // no branch for the sign, which nobody can predict
    let y;
    if (z <= ATANH_LIMIT_2) y = (z - ATANH_OFFSET_2)*(2/ATANH_SLOPE_2);
    else if (z <= ATANH_LIMIT_3) y = (z - ATANH_OFFSET_3)*(2/ATANH_SLOPE_3);
    else if (z <= ATANH_LIMIT_4) y = (z - ATANH_OFFSET_4)*(2/ATANH_SLOPE_4);
    else y = 2*ATANH_MAX;
    return x < 0 ? -y : y;
  }

  const EDGES = LDPC_M*CHECK_BITS;
  const toCheck = new Float64Array(EDGES), others = new Float64Array(EDGES), toBit = new Float64Array(EDGES);
  const z = new Float64Array(LDPC_N$2), total$1 = new Float64Array(LDPC_N$2);
  // the checks with 6 bits have an edge that is not used: its place in the tables
  const unused = Uint16Array.from(CHECKS.flatMap((bits, m) => bits.length < CHECK_BITS ? [CHECK_BITS*m + CHECK_BITS - 1] : []));

  /** What each check tells its bits: from the product over the others. */
  function passOn() {
    for (let e = 0; e < EDGES; e++) toCheck[e] = tanh(-0.5*(z[bitOf[e]] - toBit[e]));
    for (let i = 0; i < unused.length; i++) toCheck[unused[i]] = 1;
    for (let e = 0; e < EDGES; e += CHECK_BITS) {
      const a = toCheck[e], b = toCheck[e + 1], c = toCheck[e + 2], d = toCheck[e + 3], f = toCheck[e + 4], g = toCheck[e + 5], h = toCheck[e + 6];
      const ab = -a*b, abc = ab*c, abcd = abc*d, gh = g*h, fgh = f*gh, dfgh = d*fgh, cdfgh = c*dfgh;
      others[e] = -b*cdfgh; others[e + 1] = -a*cdfgh; others[e + 2] = ab*dfgh; others[e + 3] = abc*fgh;
      others[e + 4] = abcd*gh; others[e + 5] = abcd*f*h; others[e + 6] = abcd*f*g;
    }
    for (let e = 0; e < EDGES; e++) toBit[e] = twiceAtanh(others[e]);
  }

  /** The number of checks that fail, which are those with an odd number of positive values. The sign of their product tells that, unless
   * one is 0. */
  function countFailed() {
    let failed = 0;
    for (let m = 0, e = 0; m < LDPC_M; m++, e += CHECK_BITS) {
      const n = size$1[m], product = z[bitOf[e]]*z[bitOf[e + 1]]*z[bitOf[e + 2]]*(z[bitOf[e + 3]]*z[bitOf[e + 4]]*z[bitOf[e + 5]])
        *(n === CHECK_BITS ? z[bitOf[e + 6]] : -1);
      if (product > 0) failed++;
      else if (product === 0) {
        let parity = 0;
        for (let t = e; t < e + n; t++) if (z[bitOf[t]] > 0) parity ^= 1;
        failed += parity;
      }
    }
    return failed;
  }

  let fewest = LDPC_M;
  /** the fewest checks that failed in a round of the last call of beliefPropagation */
  const fewestFailed = () => fewest;

  /** Returns true if it finds a valid codeword, which it writes to word. known[i] = 1: bit i
   * is known. saved: gets the running sums after each of the first rounds; learnt, if not null, the
   * soft bits of round BP_LEARNT. */
  function beliefPropagation(llr, known, saved, word, learnt) {
    let stalled = 0, before = 0;
    fewest = LDPC_M;
    toBit.fill(0);
    total$1.fill(0);
    for (let round = 0; ; round++) {
      for (let i = 0, e = 0; i < LDPC_N$2; i++, e += BIT_CHECKS) {
        const v = llr[i] + toBit[edgesOf[e]] + toBit[edgesOf[e + 1]] + toBit[edgesOf[e + 2]];
        z[i] = v;
        total$1[i] += v;
      }
      if (known) for (let i = 0; i < LDPC_N$2; i++) if (known[i]) { total$1[i] += llr[i] - z[i]; z[i] = llr[i]; }
      if (round > 0 && round <= saved.length) saved[round - 1].set(total$1);
      if (learnt && round === BP_LEARNT) learnt.set(z);

      const failed = countFailed();
      if (failed < fewest) fewest = failed;
      if (failed === 0) {
        let crc = 0;
        for (let i = 0; i < LDPC_N$2; i++) word[i] = z[i] > 0 ? 1 : 0;
        for (let i = 0; i < LDPC_K; i++) if (word[i]) crc ^= crcOf[i];
        if (crc === 0) return true;
      }
      if (round > 0) {
        stalled = failed < before ? 0 : stalled + 1;
        if (stalled >= BP_STALL && round >= BP_MIN_ITER && failed > BP_MIN_CHECKS) return false;
      }
      before = failed;
      if (round === BP_MAX_ITER) return false;

      passOn();
    }
  }

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // osd.js -- ordered-statistics decoding of order 3, the second stage of the error
  // correction.
  //
  // The 91 most reliable independent bits determine a codeword. From them it tries every
  // pattern of 1 or 2 flipped bits that leaves few errors in the next 40 bits, and every
  // pattern of 3 whose first 14 parity errors number at most 1. Those triples are found by
  // hashing the 14-bit parity patterns of all pairs. The pairs are added as the outer bit
  // advances, so each triple turns up once. The result is the codeword with the smallest
  // weighted distance.
  //
  // The generator matrix is kept by columns: 91 bits in 3 words. Elimination then means to add a mask to the columns that
  // have the bit of the pivot, and an information bit is a column with a single 1, for which there is nothing to do.

  // Constants of this file are faster than imported ones, which V8 reads from memory each time.
  const {BITS_ALTERNATE, BITS_BYTES, BITS_NIBBLES, BITS_PAIRS, BYTE_BITS, BYTE_MASK, CODE_WORD_BITS: W, CODE_WORD_MASK: MASK, LDPC_K: K, LDPC_N: N,
    LLR_LIMIT, OSD_HASH_BITS, OSD_MAX_ERRORS, OSD_PIVOT_EXTRA, OSD_TEST_BITS} = C;
  const PIVOTS = K + OSD_PIVOT_EXTRA, ROWS = 3*W;             // 91 rows, and some that are not used
  const HIGH_MASK = 2**(OSD_TEST_BITS - W) - 1, HASH_SIZE = 1 << OSD_HASH_BITS, HASH_MASK = HASH_SIZE - 1;

  // the columns of the generator matrix, and the same in the order of their reliability
  const base0 = new Int32Array(N), base1 = new Int32Array(N), base2 = new Int32Array(N);
  for (let c = 0; c < N; c++) {
    for (let r = 0; r < K; r++) if (c < K ? c === r : parityOf[(c - K)*K + r]) (r < W ? base0 : r < 2*W ? base1 : base2)[c] |= 1 << (r & MASK);
  }
  const col0 = new Int32Array(N), col1 = new Int32Array(N), col2 = new Int32Array(N), column = new Uint8Array(N);
  // the parity bits of each row after that: 0-31, 32-63 and 64-82
  const row0 = new Int32Array(ROWS), row1 = new Int32Array(ROWS), row2 = new Int32Array(ROWS), square = new Int32Array(W);
  const size = new Float64Array(N), weight = new Float64Array(N), hard = new Uint8Array(N), free = new Uint8Array(K);
  // the first 91 bits of each row: a single one, unless some of the columns depend on others
  const unit0 = new Int32Array(ROWS), unit1 = new Int32Array(ROWS), unit2 = new Int32Array(ROWS);
  for (let r = 0; r < K; r++) (r < W ? unit0 : r < 2*W ? unit1 : unit2)[r] = 1 << (r & MASK);
  const mixed0 = new Int32Array(ROWS), mixed1 = new Int32Array(ROWS), mixed2 = new Int32Array(ROWS);
  const low = new Int32Array(K), high = new Int32Array(K);
  const head = new Uint16Array(HASH_SIZE), next = new Uint16Array(K*K/2), pair = new Uint16Array(next.length);

  function ones(x) {
    x -= x >>> 1 & BITS_ALTERNATE;
    x = (x & BITS_PAIRS) + (x >>> 2 & BITS_PAIRS);
    return Math.imul(x + (x >>> 4) & BITS_NIBBLES, BITS_BYTES) >>> W - BYTE_BITS;
  }

  /** sum + the weights of the bits set in word x, whose bit 0 has the weight number at; gives up at limit */
  function addWeights(x, at, sum, limit) {
    while (x) {
      const bit = x & -x;
      sum += weight[at + MASK - Math.clz32(bit)];
      if (sum >= limit) return limit;
      x ^= bit;
    }
    return sum;
  }
  /** the weighted distance of a codeword from the hard decisions; u, v, w: its first 91 bits, x, y, z: the parity bits */
  function distance(u, v, w, x, y, z, limit) {
    const first = addWeights(w, 2*W, addWeights(v, W, addWeights(u, 0, 0, limit), limit), limit);
    return first < limit ? addWeights(z, K + 2*W, addWeights(y, K + W, addWeights(x, K, first, limit), limit), limit) : limit;
  }

  /** the numbers of the bits in decreasing reliability, by merging sorted runs */
  const spare = new Uint8Array(N);
  function sortBits() {
    let from = column, to = spare;
    for (let i = 0; i < N; i++) from[i] = N - 1 - i;       // of two that are equal the later one comes first
    for (let i = 0; i < N; i += 6) {                       // short runs by insertion
      const end = i + 6 < N ? i + 6 : N;
      for (let j = i + 1; j < end; j++) {
        const c = from[j], v = size[c];
        let k = j - 1;
        while (k >= i && size[from[k]] < v) { from[k + 1] = from[k]; k--; }
        from[k + 1] = c;
      }
    }
    for (let run = 6; run < N; run *= 2) {
      for (let i = 0; i < N; i += 2*run) {
        const middle = i + run < N ? i + run : N, end = i + 2*run < N ? i + 2*run : N;
        let a = i, b = middle, o = i;
        while (a < middle && b < end) to[o++] = size[from[b]] > size[from[a]] ? from[b++] : from[a++];
        while (a < middle) to[o++] = from[a++];
        while (b < end) to[o++] = from[b++];
      }
      const t = from; from = to; to = t;
    }
    if (from !== column) column.set(from);
  }

  /** adds the pivot, column i, to the other rows: its mask to all columns from first on that have its bit, which is number b of word */
  function eliminate(word, b, first, m0, m1, m2) {
    for (let c = first; c < N; c++) {
      const has = -(word[c] >>> b & 1);
      col0[c] ^= m0 & has; col1[c] ^= m1 & has; col2[c] ^= m2 & has;
    }
  }

  /** Brings the columns into the order of column and reduces them so that the first 91 are the unit matrix. Returns false if there are not
   * enough independent ones for that. */
  function reduce() {
    let open = N;                                          // the first column that is not a unit one, if there is any
    for (let i = 0; i < N; i++) { const c = column[i]; col0[i] = base0[c]; col1[i] = base1[c]; col2[i] = base2[c]; }
    for (let i = 0; i < K; i++) {
      const word = i < W ? col0 : i < 2*W ? col1 : col2, bit = 1 << (i & MASK);
      let c = i;
      while (c < PIVOTS && !(word[c] & bit)) c++;          // the next column that has this row
      if (c === PIVOTS) { if (open === N) open = i; continue; }
      if (c !== i) {
        let t = col0[i]; col0[i] = col0[c]; col0[c] = t;
        t = col1[i]; col1[i] = col1[c]; col1[c] = t;
        t = col2[i]; col2[i] = col2[c]; col2[c] = t;
        t = column[i]; column[i] = column[c]; column[c] = t;
      }
      const m0 = word === col0 ? col0[i] ^ bit : col0[i], m1 = word === col1 ? col1[i] ^ bit : col1[i], m2 = word === col2 ? col2[i] ^ bit : col2[i];
      if (m0 | m1 | m2) eliminate(word, i & MASK, open < i ? open : i, m0, m1, m2);
    }
    return open === N;
  }

  /** to[at + r], bit c = from[first + c], bit r, for a square of 32 x 32; columns past the last count as 0 */
  function transpose(from, first, to, at) {
    for (let i = 0; i < W; i++) square[i] = first + i < N ? from[first + i] : 0;
    for (let j = W/2, m = 0x0000ffff; j; j >>= 1, m ^= m << j) {
      for (let k = 0; k < W; k = (k + j + 1) & ~j) {
        const t = (square[k] >>> j ^ square[k + j]) & m;
        square[k] ^= t << j;
        square[k + j] ^= t;
      }
    }
    for (let i = 0; i < W; i++) to[at + i] = square[i];
  }

  /** rows from the columns first ... first + ROWS - 1 */
  function rowsOf(first, to0, to1, to2) {
    for (let at = 0; at < ROWS; at += W) {
      const from = at === 0 ? col0 : at === W ? col1 : col2;
      transpose(from, first, to0, at);
      transpose(from, first + W, to1, at);
      transpose(from, first + 2*W, to2, at);
    }
  }

  /** Writes the best codeword to word. Returns its number of hard errors, negative if its
   * CRC is wrong, or 0 if there is nothing to decode. known[i] = 1: bit i is known and never
   * flipped. */
  function orderedStatistics(llr, known, word) {
    for (let i = 0; i < N; i++) {
      size[i] = Math.abs(llr[i]);
      if (!(size[i] <= LLR_LIMIT)) return 0;
    }
    sortBits();
    let i0 = unit0, i1 = unit1, i2 = unit2;
    if (!reduce()) {
      i0 = mixed0; i1 = mixed1; i2 = mixed2;
      rowsOf(0, i0, i1, i2);
      for (let r = 0; r < K; r++) i2[r] &= (1 << K - 2*W) - 1;
    }
    rowsOf(K, row0, row1, row2);
    // no flips: where the codeword of the reliable bits differs from the hard decisions
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, s5 = 0, count = 0;
    for (let i = 0; i < K; i++) {
      const c = column[i];
      weight[i] = size[c];
      hard[i] = llr[c] >= 0 ? 1 : 0;
      if (!(known && known[c])) free[count++] = i;       // the bits that may be flipped
      if (!hard[i]) continue;
      s0 ^= i0[i] ^ unit0[i]; s1 ^= i1[i] ^ unit1[i]; s2 ^= i2[i] ^ unit2[i];
      s3 ^= row0[i]; s4 ^= row1[i]; s5 ^= row2[i];
    }
    for (let i = K; i < N; i++) {
      const c = column[i], b = i - K;
      weight[i] = size[c];
      hard[i] = llr[c] >= 0 ? 1 : 0;
      if (b < W) s3 ^= hard[i] << b; else if (b < 2*W) s4 ^= hard[i] << b - W; else s5 ^= hard[i] << b - 2*W;
    }
    let b0 = s0, b1 = s1, b2 = s2, b3 = s3, b4 = s4, b5 = s5, limit = distance(s0, s1, s2, s3, s4, s5, Infinity);

    for (let i = 0; i < count; i++) {
      const r = free[i];
      low[i] = row0[r];
      high[i] = row1[r] & HIGH_MASK;
    }
    for (let i = count - 1; i >= 0; i--) {   // one or two flips
      const a = free[i], t0 = s0 ^ i0[a], t1 = s1 ^ i1[a], t2 = s2 ^ i2[a], t3 = s3 ^ row0[a], t4 = s4 ^ row1[a], t5 = s5 ^ row2[a], y = t4 & HIGH_MASK;
      if (ones(t3) + ones(y) + 1 <= OSD_MAX_ERRORS) {
        const d = distance(t0, t1, t2, t3, t4, t5, limit);
        if (d < limit) { limit = d; b0 = t0; b1 = t1; b2 = t2; b3 = t3; b4 = t4; b5 = t5; }
      }
      for (let j = i - 1; j >= 0; j--) {
        const errors = ones(t3 ^ low[j]);
        if (errors > OSD_MAX_ERRORS - 2 || errors + ones(y ^ high[j]) > OSD_MAX_ERRORS - 2) continue;
        const b = free[j], u0 = t0 ^ i0[b], u1 = t1 ^ i1[b], u2 = t2 ^ i2[b], u3 = t3 ^ row0[b], u4 = t4 ^ row1[b], u5 = t5 ^ row2[b];
        const d = distance(u0, u1, u2, u3, u4, u5, limit);
        if (d < limit) { limit = d; b0 = u0; b1 = u1; b2 = u2; b3 = u3; b4 = u4; b5 = u5; }
      }
    }
    head.fill(0);
    let pairs = 0;
    for (let i = 2; i < count; i++) {        // three flips
      const last = low[i - 1], larger = free[i - 1] << BYTE_BITS;
      for (let j = i - 2; j >= 0; j--) {     // add the pairs whose larger bit is the previous one
        const p = (last ^ low[j]) & HASH_MASK;
        pairs++;
        pair[pairs] = larger | free[j]; next[pairs] = head[p]; head[p] = pairs;
      }
      const a = free[i], t3 = s3 ^ row0[a], p = t3 & HASH_MASK;
      for (let e = 0; e <= OSD_HASH_BITS; e++) {
        for (let q = head[p ^ (1 << e >> 1)]; q; q = next[q]) {
          const b = pair[q] >> BYTE_BITS, c = pair[q] & BYTE_MASK;
          const u0 = s0 ^ i0[a] ^ i0[b] ^ i0[c], u1 = s1 ^ i1[a] ^ i1[b] ^ i1[c], u2 = s2 ^ i2[a] ^ i2[b] ^ i2[c];
          const u3 = t3 ^ row0[b] ^ row0[c], u4 = s4 ^ row1[a] ^ row1[b] ^ row1[c], u5 = s5 ^ row2[a] ^ row2[b] ^ row2[c];
          const d = distance(u0, u1, u2, u3, u4, u5, limit);
          if (d < limit) { limit = d; b0 = u0; b1 = u1; b2 = u2; b3 = u3; b4 = u4; b5 = u5; }
        }
      }
    }
    const errors = ones(b0) + ones(b1) + ones(b2) + ones(b3) + ones(b4) + ones(b5);
    for (let i = 0; i < N; i++) {
      const at = i < K ? i : i - K + ROWS, w = at < W ? b0 : at < 2*W ? b1 : at < 3*W ? b2 : at < 4*W ? b3 : at < 5*W ? b4 : b5;
      word[column[i]] = w >>> (at & MASK) & 1 ^ hard[i];
    }
    let crc = 0;
    for (let i = 0; i < K; i++) if (word[i]) crc ^= crcOf[i];
    return crc ? -errors : errors;
  }

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // callsigns.js -- the callsigns heard so far. FT8 sends some callsigns only as a hash
  // of 10, 12 or 22 bits, which is resolved with this table.

  const BASE = BigInt(HASH_CHARS.length);

  /** hash of a callsign, the given number of bits */
  function hashCall(call, bits) {
    let n = 0n;
    for (const c of call.padEnd(CALL_LEN).slice(0, CALL_LEN)) n = BASE*n + BigInt(HASH_CHARS.indexOf(c));
    return Number(BigInt.asUintN(HASH_PRODUCT_BITS, HASH_MULTIPLIER*n) >> BigInt(HASH_PRODUCT_BITS - bits));
  }

  const named = call => call ? `<${call}>` : UNKNOWN_CALL;

  class Callsigns {
    #short = {[HASH10]: new Map(), [HASH12]: new Map()};
    #long = [];                              // {hash, call}, the newest first

    /** number of callsigns in the table */
    get size() { return this.#long.length; }

    /** remember a callsign, which may stand in < > */
    add(call) {
      if (call.startsWith(UNKNOWN_CALL)) return;
      if (call.startsWith('<')) call = call.slice(1);
      call = call.split('>')[0].trimEnd();
      if (call.length < MIN_CALL_LEN || call[0] === ' ') return;
      for (const bits of [HASH10, HASH12]) this.#short[bits].set(hashCall(call, bits), call);
      const hash = hashCall(call, HASH22);
      const known = this.#long.filter(entry => entry.hash === hash);
      if (known.length) for (const entry of known) entry.call = call;
      else {
        this.#long.unshift({hash, call});
        if (this.#long.length > MAX_CALLS) this.#long.pop();
      }
    }

    /** the callsign with this hash as <CALL>, or <...> */
    find(hash, bits) {
      return named(bits === HASH22 ? this.#long.find(entry => entry.hash === hash)?.call : this.#short[bits].get(hash));
    }

    /** the table as text, one entry per line: bits of the hash, hash, callsign */
    toString() {
      const lines = [HASH_FILE_HEADER];
      for (const {hash, call} of this.#long) lines.push(`${HASH22} ${hash} ${call}`);
      for (const bits of [HASH10, HASH12]) {
        for (const [hash, call] of [...this.#short[bits]].sort((a, b) => a[0] - b[0])) lines.push(`${bits} ${hash} ${call}`);
      }
      return lines.join('\n') + '\n';
    }

    /** replaces the 22-bit entries and adds to the others; returns how many it read */
    load(text) {
      let count = 0;
      this.#long = [];
      for (const line of text.split('\n')) {
        const entry = /^\s*(\d+)\s+(\d+)\s+(\S+)/.exec(line);
        if (!entry) continue;                // also skips the header
        const bits = Number(entry[1]), hash = Number(entry[2]), call = entry[3].slice(0, WORD_LEN);
        if (bits === HASH22 && this.#long.length < MAX_CALLS) this.#long.push({hash, call});
        else if (bits in this.#short && hash < 2**bits) this.#short[bits].set(hash, call);
        else continue;
        count++;
      }
      return count;
    }
  }

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // message.js -- from the text of a message to its 77 bits and back, after packjt77 of
  // WSJT-X. Bits are Uint8Arrays of 0 and 1.

  const SECTIONS = SECTIONS$1.split(/\s+/), STATES = STATES$1.split(/\s+/);
  for (let i = 1; i <= RTTY_OTHER_MAX; i++) STATES.push(RTTY_OTHER_PREFIX + String(i).padStart(2, '0'));

  const isInteger = word => /^[+-]?\d+$/.test(word ?? '');
  const isGrid4 = word => GRID4_FORM.test(word);
  const isGrid6 = word => GRID6_FORM.test(word);
  const isToken = word => word === WORD_DE || word === WORD_QRZ || word === WORD_CQ;
  const isHashed = word => word?.startsWith('<') ?? false;
  const inBrackets = word => word.slice(1, word.includes('>') ? word.indexOf('>') : 1);
  const clamp$1 = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  const code = c => c.charCodeAt(0);
  const letter = n => String.fromCharCode(code('A') + n);
  const twoDigits = n => String(n).padStart(2, '0');
  const report = db => (db < 0 ? '-' : '+') + twoDigits(Math.abs(db));

  // ---- bits --------------------------------------------------------------------

  class BitWriter {
    bits = new Uint8Array(MSG_BITS);
    #at = 0;
    put(width, value) {
      let v = BigInt.asUintN(width, BigInt(value));
      for (let i = width - 1; i >= 0; i--, v >>= 1n) this.bits[this.#at + i] = Number(v & 1n);
      this.#at += width;
      return this;
    }
    type(i3, n3) {
      this.#at = i3 === I3_N3 ? N3_BIT : I3_BIT;
      if (i3 === I3_N3) this.put(TYPE_BITS, n3);
      this.put(TYPE_BITS, i3);
      return this.bits;
    }
  }

  class BitReader {
    #bits; #at;
    constructor(bits, at = 0) { this.#bits = bits; this.#at = at; }
    get(width) {                             // up to 53 bits
      let v = 0;
      for (let i = 0; i < width; i++) v = 2*v + this.#bits[this.#at++];
      return v;
    }
    getBig(width) {
      let v = 0n;
      for (let i = 0; i < width; i++) v = 2n*v + BigInt(this.#bits[this.#at++]);
      return v;
    }
  }

  /** i3 and n3 of a message */
  function messageType(bits) {
    const r = new BitReader(bits, N3_BIT), n3 = r.get(TYPE_BITS), i3 = r.get(TYPE_BITS);
    return {i3, n3};
  }

  // ---- callsigns -----------------------------------------------------------------

  /** the base callsign of a possibly compound one, or null if it is not a valid callsign */
  function baseCall(word) {
    if (!word || word.length > CALL_LEN || /[.+\-?]/.test(word)) return null;
    const slash = word.indexOf('/');
    if (word.length > BASE_CALL_LEN && slash < 0) return null;
    let base = word;
    if (slash >= 0) {
      const before = word.slice(0, slash), after = word.slice(slash + 1);
      if (Math.max(before.length, after.length) > BASE_CALL_LEN) return null;
      if (before && after) base = before.length <= after.length ? after : before;
    }
    // a letter among the first two, a digit second or third, then 1 to 3 letters
    if (!/^(?:[A-Z]|.[A-Z])/.test(base)) return null;
    if (base[0] === 'Q' && base !== PLACEHOLDER_CALL) return null;
    return BASE_CALL_FORM.test(base) ? base : null;
  }

  /** where the area digit is, if the callsign fits the 28-bit form, else 0 (counted from 1) */
  function standardArea(call) {
    let area = call.length;
    while (area >= CALL_AREA_MIN && !/\d/.test(call[area - 1])) area--;
    const prefix = call.slice(0, area - 1), suffix = call.slice(area);
    const digits = prefix.replace(/\D/g, '').length, letters = prefix.replace(/[^A-Z]/g, '').length;
    const suffixLetters = suffix.replace(/[^A-Z]/g, '').length;
    return area < CALL_AREA_MIN || area > CALL_AREA_MAX || letters === 0 || digits >= area - 1 || suffixLetters > CALL_SUFFIX_MAX ? 0 : area;
  }

  /** can the callsign be sent in full in a standard message? */
  const isStandardCall = call => standardArea(call) > 0;

  const mixed = (digits, bases) => digits.reduce((n, d, i) => n*bases[i] + d, 0);
  const CALL_BASES = CALL_ALPHABETS.map(a => a.length);

  /** a callsign, <callsign>, CQ, DE, QRZ or CQ_ with a modifier as a 28-bit number */
  function packCall(word, calls) {
    if (word === WORD_DE) return TOKEN_DE;
    if (word === WORD_QRZ) return TOKEN_QRZ;
    if (word === WORD_CQ) return TOKEN_CQ;
    if (CQ_NUM_FORM.test(word)) return TOKEN_CQ_NUM + Number(word.slice(WORD_CQ_MOD.length));
    if (CQ_ABC_FORM.test(word)) {
      const what = word.slice(WORD_CQ_MOD.length).padStart(CQ_ABC_LEN);
      return TOKEN_CQ_ABC + mixed([...what].map(c => CALL_CHARS_4.indexOf(c)), Array(CQ_ABC_LEN).fill(LETTER_BASE));
    }
    calls.add(word);
    if (isHashed(word)) return TOKENS + hashCall(inBrackets(word), HASH22);
    const area = standardArea(word);
    if (!area) return TOKENS + hashCall(word, HASH22);
    const six = (area === CALL_AREA_MIN ? ' ' + word : word).padEnd(BASE_CALL_LEN).slice(0, BASE_CALL_LEN);
    return TOKENS + HASHES + mixed([...six].map((c, i) => CALL_ALPHABETS[i].indexOf(c)), CALL_BASES);
  }

  /** the reverse; null if the number stands for no callsign */
  function unpackCall(n, calls) {
    let call;
    if (n === TOKEN_DE) return WORD_DE;
    if (n === TOKEN_QRZ) return WORD_QRZ;
    if (n === TOKEN_CQ) return WORD_CQ;
    if (n <= TOKEN_CQ_NUM_LAST) return WORD_CQ_MOD + String(n - TOKEN_CQ_NUM).padStart(CQ_NUM_DIGITS, '0');
    if (n <= TOKEN_CQ_ABC_LAST) {
      call = unmix(n - TOKEN_CQ_ABC, Array(CQ_ABC_LEN).fill(CALL_CHARS_4)).trim();
      return call.includes(' ') ? null : WORD_CQ_MOD + call;
    }
    if (n < TOKENS + HASHES) return calls.find(n - TOKENS, HASH22);
    call = unmix(n - TOKENS - HASHES, CALL_ALPHABETS).trim();
    return call.includes(' ') ? null : call;
  }
  function unmix(n, alphabets) {
    let text = '';
    for (let i = alphabets.length - 1; i >= 0; i--) {
      const base = i ? alphabets[i].length : Infinity;
      text = alphabets[i][n % base] + text;
      n = Math.floor(n/base);
    }
    return text;
  }

  // ---- grid locators -------------------------------------------------------------

  const packGrid4 = g => mixed([code(g[0]) - code('A'), code(g[1]) - code('A'), +g[2], +g[3]], [1, GRID_FIELDS, DIGIT_BASE, DIGIT_BASE]);
  const packGrid6 = g => (packGrid4(g)*SUBSQUARES + code(g[4]) - code('A'))*SUBSQUARES + code(g[5]) - code('A');

  /** a locator, or null if the number is too large */
  function unpackGrid4(n) {
    const square = n % (DIGIT_BASE*DIGIT_BASE), fields = Math.floor(n/(DIGIT_BASE*DIGIT_BASE));
    return fields < GRID_FIELDS*GRID_FIELDS ? letter(Math.floor(fields/GRID_FIELDS)) + letter(fields % GRID_FIELDS) + twoDigits(square) : null;
  }
  /** base: SUBSQUARES, or SUBSQUARES_OPT if the last two letters can be missing */
  function unpackGrid6(n, base) {
    const grid = unpackGrid4(Math.floor(n/(base*base))), a = Math.floor(n/base) % base, b = n % base;
    if (!grid || (a === SUBSQUARES && b === SUBSQUARES)) return grid;
    return grid + letter(a) + letter(b);
  }

  // ---- free text -----------------------------------------------------------------

  const TEXT_BASE = BigInt(FREE_TEXT_CHARS.length);
  function packText(text) {
    let n = 0n;
    for (const c of text.slice(0, FREE_TEXT_LEN).trimEnd()) n = n*TEXT_BASE + BigInt(Math.max(FREE_TEXT_CHARS.indexOf(c), 0));
    return new BitWriter().put(N3_BIT, n).type(I3_N3, N3_FREE_TEXT);
  }
  function unpackText(bits) {
    let n = new BitReader(bits).getBig(N3_BIT), text = '';
    for (let i = 0; i < FREE_TEXT_LEN; i++, n /= TEXT_BASE) text = FREE_TEXT_CHARS[Number(n % TEXT_BASE)] + text;
    return text.trim();
  }

  // ---- packing, one function per type of message -----------------------------------
  // Each returns the bits, or null if the words do not have its form.

  /** K1ABC RR73; W9XYZ <KH1/KH7Z> -08 */
  function packDxpedition(w, calls) {
    if (w.length !== DXP_WORDS || w[1] !== WORD_RR73_NEXT || !/^<.*>/.test(w[3]) || !isInteger(w[4])) return null;
    if (!baseCall(w[0]) || !baseCall(w[2])) return null;
    const n = clamp$1(Math.trunc((Number(w[4]) + DXP_REPORT_OFFSET)/2), 0, DXP_REPORT_MAX);
    const a = packCall(w[0], calls), b = packCall(w[2], calls);
    calls.add(w[3]);
    return new BitWriter().put(CALL_BITS, a).put(CALL_BITS, b).put(HASH10, hashCall(inBrackets(w[3]), HASH10))
      .put(DXP_REPORT_BITS, n).type(I3_N3, N3_DXPEDITION);
  }

  /** W9XYZ K1ABC R 17B EMA */
  function packFieldDay(w, calls) {
    if (w.length < FD_WORDS_MIN || w.length > FD_WORDS_MAX || !baseCall(w[0]) || !baseCall(w[1])) return null;
    const roger = w[2] === WORD_R, section = SECTIONS.indexOf(w.at(-1)) + 1, entry = FD_ENTRY_FORM.exec(w.at(-2));
    if (!section || !entry || roger !== (w.length === FD_WORDS_MAX)) return null;
    const tx = Number(entry[1]);
    if (tx < 1 || tx > FD_TX_MAX) return null;
    const many = tx > FD_TX_PER_TYPE;
    return new BitWriter().put(CALL_BITS, packCall(w[0], calls)).put(CALL_BITS, packCall(w[1], calls)).put(1, roger)
      .put(FD_TX_BITS, tx - 1 - (many ? FD_TX_PER_TYPE : 0)).put(FD_CLASS_BITS, code(entry[2]) - code('A'))
      .put(FD_SECTION_BITS, section).type(I3_N3, many ? N3_FIELD_DAY_2 : N3_FIELD_DAY);
  }

  /** 123456789ABCDEF012 */
  function packTelemetry(text) {
    if (!TELEMETRY_FORM.test(text)) return null;
    const digits = text.padStart(TELEMETRY_DIGITS, '0'), out = new BitWriter();
    for (let i = 0; i < TELEMETRY_BITS.length; i++) {
      const group = parseInt(digits.slice(i*TELEMETRY_GROUP, (i + 1)*TELEMETRY_GROUP), HEX_BASE);
      if (group >= 2**TELEMETRY_BITS[i]) return null;
      out.put(TELEMETRY_BITS[i], group);
    }
    return out.type(I3_N3, N3_TELEMETRY);
  }

  /** K1ABC FN42 37, PJ4/K1ABC 37 or K1ABC/VE3 37 */
  function packWspr(w, calls) {
    const power = w.at(-1) ?? '', dbm = Math.round(WSPR_DBM_SCALE*Math.min(Number(power), WSPR_DBM_MAX)), out = new BitWriter();
    if (!WSPR_DBM_FORM.test(power)) return null;
    if (w.length === WSPR_WORDS_GRID && w[0].length >= MIN_CALL_LEN && w[0].length <= BASE_CALL_LEN && isGrid4(w[1])) {
      return out.put(CALL_BITS, packCall(w[0], calls)).put(GRID4_BITS, packGrid4(w[1])).put(WSPR_DBM_BITS, dbm)
        .type(I3_N3, N3_WSPR);
    }
    if (w.length !== WSPR_WORDS || w[0].length < WSPR_CALL_MIN || w[0].length > WSPR_CALL_MAX) return null;
    const parts = WSPR_CALL_FORM.exec(w[0]), base = baseCall(w[0]);
    if (!parts || !base) return null;
    const [, before, after] = parts;
    const value = text => mixed([...text].map(c => CALL_CHARS_2.indexOf(c)), Array(text.length).fill(ALNUM_BASE));
    let affix;
    if (after.length === WSPR_AFFIX_LEN && !/\d$/.test(after)) return null;
    if (before.length <= WSPR_AFFIX_LEN) affix = value(before);
    else if (after.length <= WSPR_SUFFIX_2_LEN) affix = WSPR_PREFIXES + value(after);
    else if (after.length === WSPR_AFFIX_LEN) affix = WSPR_PREFIXES + value(after.slice(0, -1))*DIGIT_BASE + Number(after.at(-1));
    else return null;
    return out.put(CALL_BITS, packCall(base, calls)).put(WSPR_PREFIX_BITS, affix).put(WSPR_DBM_BITS, dbm).put(1, 1)
      .type(I3_N3, N3_WSPR);
  }

  const hasAffix = (word, affix) => word.length >= MIN_CALL_LEN + affix.length && word.endsWith(affix);

  /** CQ K1ABC FN42, K1ABC W9XYZ R-09, K1ABC/P <PJ4/W9XYZ> RR73 and so on */
  function packStandard(w, calls) {
    if (w.length < STD_WORDS_MIN || w.length > STD_WORDS_MAX) return null;
    const hashed = word => isHashed(word) && word.indexOf('>') >= HASHED_MIN_LEN - 1, last = w.at(-1);
    const token = isToken(w[0]) || w[0].startsWith(WORD_CQ_MOD);
    if (!(token || hashed(w[0]) || baseCall(w[0])) || !(hashed(w[1]) || baseCall(w[1]))) return null;
    if ((isHashed(w[0]) && w[1].includes('/')) || (isHashed(w[1]) && w[0].includes('/'))) return null;
    if (w.length === STD_WORDS_MAX && w[2] !== WORD_R) return null;
    let roger = 0, end;
    if (w.length === STD_WORDS_MIN) {
      if (w[1].includes('/')) return null;
      end = MAX_GRID4 + REPORT_BLANK;
    } else if (GRID4_START_FORM.test(last)) {
      roger = w[2] === WORD_R ? 1 : 0;            // RR73 is sent as a locator, too
      end = packGrid4(last);
    } else if (REPORT_FORM.test(last)) {
      roger = last.startsWith(WORD_R) ? 1 : 0;
      let db = Number(last.slice(roger));
      if (db >= REPORT_WRAP_MIN && db <= REPORT_WRAP_MAX) db += REPORT_WRAP;
      end = MAX_GRID4 + REPORT_OFFSET + db;
    } else {
      const known = {[WORD_RRR]: REPORT_RRR, [WORD_73]: REPORT_73}[last];
      if (!known) return null;
      end = MAX_GRID4 + known;
    }
    const portable = w.slice(0, 2).some(word => hasAffix(word, SUFFIX_P));
    const callOf = word => token && word === w[0] || isHashed(word) ? word : baseCall(word);
    const affix = word => hasAffix(word, SUFFIX_P) || hasAffix(word, SUFFIX_R) ? 1 : 0;
    return new BitWriter().put(CALL_BITS, packCall(callOf(w[0]), calls)).put(1, affix(w[0]))
      .put(CALL_BITS, packCall(callOf(w[1]), calls)).put(1, affix(w[1])).put(1, roger).put(GRID4_BITS, end)
      .type(portable ? I3_STANDARD_P : I3_STANDARD);
  }

  /** TU; W9XYZ K1ABC R 579 MA or W9XYZ G8ABC 559 0013 */
  function packRtty(words, calls) {
    const thanks = words[0] === WORD_TU, w = thanks ? words.slice(1) : words, roger = w[2] === WORD_R;
    if (words.length < RTTY_WORDS || words.length > RTTY_WORDS_MAX || w.length !== RTTY_WORDS + (roger ? 1 : 0)) return null;
    if (!baseCall(w[0]) || !baseCall(w[1])) return null;
    const rst = w.at(-2), last = w.at(-1), state = STATES.indexOf(last) + 1;
    if (!RTTY_REPORT_FORM.test(rst)) return null;
    const serial = isInteger(last) ? Number(last) : 0;
    if (!state && serial <= 0) return null;
    return new BitWriter().put(1, thanks).put(CALL_BITS, packCall(w[0], calls)).put(CALL_BITS, packCall(w[1], calls)).put(1, roger)
      .put(RTTY_REPORT_BITS, clamp$1((Number(rst) - RTTY_REPORT_BASE)/RTTY_REPORT_STEP, 0, RTTY_REPORT_MAX))
      .put(RTTY_EXCH_BITS, state ? RTTY_STATE_BASE + state : serial).type(I3_RTTY);
  }

  const CALL58_BASE = BigInt(HASH_CHARS.length);

  /** CQ PJ4/K1ABC, <W9XYZ> PJ4/K1ABC RRR or PJ4/K1ABC <W9XYZ> 73 */
  function packNonstandard(w, calls) {
    if (w.length < NONSTD_WORDS_MIN || w.length > NONSTD_WORDS_MAX) return null;
    const cq = w[0] === WORD_CQ, bare = w.slice(0, 2).map(word => isHashed(word) ? word.slice(1, -1) : word);
    const end = cq ? 0 : NONSTD_ENDS.indexOf(w[2] ? ' ' + w[2] : '');
    if (cq ? w.length > NONSTD_WORDS_MIN || w[1].length < NONSTD_CQ_MIN : !w.slice(0, 2).some(isHashed)) return null;
    if (end < 0 || bare.every(call => baseCall(call) === call)) return null;
    const flip = !cq && !isHashed(w[0]), full = flip ? bare[0] : bare[1], other = w[flip ? 1 : 0];
    if (!NONSTD_CALL_FORM.test(full)) return null;
    let n = 0n;
    for (const c of full.padStart(CALL_LEN)) n = n*CALL58_BASE + BigInt(HASH_CHARS.indexOf(c));
    calls.add(cq ? w[1] : other);
    return new BitWriter().put(HASH12, cq ? 0 : hashCall(inBrackets(other), HASH12)).put(CALL58_BITS, n).put(1, flip)
      .put(NONSTD_REPORT_BITS, end).put(1, cq).type(I3_NONSTANDARD);
  }

  /** <PA3XYZ> <G4ABC/P> R 590003 IO91NP */
  function packEuVhf(w, calls) {
    const roger = w[2] === WORD_R, exchange = Number(w.at(-2));
    if (w.length !== (roger ? VHF_WORDS_MAX : VHF_WORDS_MIN) || !isHashed(w[0]) || !isHashed(w[1]) || !isInteger(w.at(-2)) || !isGrid6(w.at(-1))) return null;
    if (exchange < VHF_EXCH_MIN || exchange > VHF_EXCH_MAX) return null;
    calls.add(w[1]);
    calls.add(w[0]);                         // last: it is the one with the short hash
    return new BitWriter().put(HASH12, hashCall(inBrackets(w[0]), HASH12)).put(HASH22, hashCall(inBrackets(w[1]), HASH22))
      .put(1, roger).put(VHF_REPORT_BITS, Math.floor(exchange/VHF_EXCH_DIV) - VHF_REPORT_BASE)
      .put(VHF_SERIAL_BITS, Math.min(exchange % VHF_EXCH_DIV, VHF_SERIAL_MAX)).put(GRID6_BITS, packGrid6(w.at(-1)))
      .type(I3_EU_VHF);
  }

  /** The 77 bits of a message. Text that has no other form becomes free text of 13
   * characters. Callsigns in it are added to calls. */
  function pack(message, calls) {
    const text = message.slice(0, MSG_LEN).trim().replace(/ +/g, ' ').toUpperCase();
    const w = text ? text.split(' ').map(word => word.slice(0, WORD_LEN)) : [];
    const special = isToken(w[0]);
    if (w[0] === WORD_CQ && w.length >= 3 && baseCall(w[2])) w.splice(0, 2, (WORD_CQ_MOD + w[1]).slice(0, WORD_LEN));
    return (special ? null : packDxpedition(w, calls) ?? packFieldDay(w, calls) ?? packTelemetry(text))
      ?? packWspr(w, calls) ?? packStandard(w, calls) ?? packRtty(w, calls) ?? packNonstandard(w, calls) ?? packEuVhf(w, calls)
      ?? packText(text);
  }

  const isCq = word => word === WORD_CQ || word.startsWith(WORD_CQ_SP);

  // ---- unpacking -----------------------------------------------------------------

  /** Kinds of message that stations hardly send, but random bits often are: in a standard message /R at a callsign, /P at both, or R
   * with a locator; the contest messages; and a callsign of the greatest length */
  function rareKind(bits) {
    const {i3, n3} = messageType(bits), r = new BitReader(bits);
    if (i3 === I3_N3) return n3 === N3_FIELD_DAY || n3 === N3_FIELD_DAY_2 || n3 === N3_WSPR;
    if (i3 === I3_RTTY || i3 === I3_EU_VHF) return true;
    if (i3 === I3_NONSTANDARD) {
      r.get(HASH12);
      const call = r.getBig(CALL58_BITS);              // blanks can be on either side of it
      return call >= CALL58_BASE**BigInt(CALL_LEN - 1) && call % CALL58_BASE !== 0n;
    }
    const suffixes = [0, 1].map(() => { r.get(CALL_BITS); return r.get(1); }), roger = r.get(1), end = r.get(GRID4_BITS);
    return (i3 === I3_STANDARD ? suffixes.includes(1) : !suffixes.includes(0)) || (roger === 1 && end <= MAX_GRID4);
  }

  /** The text of 77 received bits, or null if they are no valid message. Callsigns are
   * looked up in calls; learn: and also added to it. mine: {myCall, hisCall}, if known. */
  function unpack(bits, calls, {learn = true, myCall = '', hisCall = ''} = {}) {
    const {i3, n3} = messageType(bits), r = new BitReader(bits);
    const add = call => { if (learn) calls.add(call); };
    const isMine = (hash, size) => myCall.length >= MIN_CALL_LEN && hash === hashCall(myCall, size);
    const call28 = () => unpackCall(r.get(CALL_BITS), calls);
    let text = null;

    if (i3 === I3_N3 && n3 === N3_FREE_TEXT) text = unpackText(bits) || null;
    else if (i3 === I3_N3 && n3 === N3_DXPEDITION) {
      const a = call28(), b = call28(), n10 = r.get(HASH10), db = 2*r.get(DXP_REPORT_BITS) - DXP_REPORT_OFFSET;
      if (!a || !b || isToken(a) || isToken(b)) return null;
      const his = hisCall.length >= MIN_CALL_LEN && hashCall(hisCall, HASH10) === n10;
      text = `${a} ${WORD_RR73_NEXT} ${b} ${his ? `<${hisCall}>` : calls.find(n10, HASH10)} ${report(db)}`;
    } else if (i3 === I3_N3 && (n3 === N3_FIELD_DAY || n3 === N3_FIELD_DAY_2)) {
      const a = call28(), b = call28(), roger = r.get(1), tx = r.get(FD_TX_BITS) + 1 + (n3 === N3_FIELD_DAY_2 ? FD_TX_PER_TYPE : 0);
      const kind = letter(r.get(FD_CLASS_BITS)), section = SECTIONS[r.get(FD_SECTION_BITS) - 1];
      if (!a || !b || isToken(a) || isToken(b) || !section) return null;
      text = `${a} ${b} ${roger ? WORD_R_SP : ''}${tx}${kind} ${section}`;
    } else if (i3 === I3_N3 && n3 === N3_TELEMETRY) {
      text = TELEMETRY_BITS.map(n => r.get(n).toString(HEX_BASE).toUpperCase().padStart(TELEMETRY_GROUP, '0')).join('').replace(/^0+/, '');
    } else if (i3 === I3_N3 && n3 === N3_WSPR) text = unpackWspr(bits, r, calls, add);
    else if (i3 === I3_STANDARD || i3 === I3_STANDARD_P) {
      const ends = i3 === I3_STANDARD ? SUFFIX_R : SUFFIX_P, words = [];
      for (let i = 0; i < 2; i++) {
        const n = r.get(CALL_BITS), affix = r.get(1);
        let call = i === 0 && isMine(n - TOKENS, HASH22) ? `<${myCall}>` : unpackCall(n, calls);
        if (!call || (i === 1 && n < TOKENS)) return null;             // CQ, DE or QRZ where the sender should be
        if (i === 0 && call.startsWith(WORD_CQ_MOD)) call = WORD_CQ_SP + call.slice(WORD_CQ_MOD.length);
        if (!isHashed(call) && call !== WORD_DE && !isCq(call)) {
          if (affix) call += ends;
          add(call);
        }
        words.push(call);
      }
      const roger = r.get(1), end = r.get(GRID4_BITS), cq = isCq(words[0]);
      if (end <= MAX_GRID4) {
        const grid = unpackGrid4(end);
        if (!grid || (cq && roger)) return null;
        words.push(...roger ? [WORD_R, grid] : [grid]);
      } else {
        let n = end - MAX_GRID4;
        if (cq && n >= REPORT_RRR) return null;
        if (n >= REPORT_FIRST) {
          n -= REPORT_OFFSET;
          if (n > REPORT_MAX) n -= REPORT_WRAP;
          words.push((roger ? WORD_R : '') + report(n));
        } else if (n !== REPORT_BLANK) words.push({[REPORT_RRR]: WORD_RRR, [REPORT_RR73]: WORD_RR73, [REPORT_73]: WORD_73}[n]);
      }
      text = words.join(' ');
    } else if (i3 === I3_RTTY) {
      const thanks = r.get(1), a = call28(), sender = r.get(CALL_BITS), b = sender < TOKENS ? null : unpackCall(sender, calls), roger = r.get(1), rst = RTTY_REPORT_BASE + RTTY_REPORT_STEP*r.get(RTTY_REPORT_BITS);
      const n = r.get(RTTY_EXCH_BITS), state = STATES[n - RTTY_STATE_BASE - 1];
      if (!a || !b) return null;
      text = `${thanks ? WORD_TU_SP : ''}${a} ${b}${roger ? ` ${WORD_R}` : ''}`;
      if (state) text += ` ${rst} ${state}`;
      else if (n >= 1 && n < RTTY_STATE_BASE) text += ` ${rst} ${String(n).padStart(SERIAL_DIGITS, '0')}`;
    } else if (i3 === I3_NONSTANDARD) {
      const n12 = r.get(HASH12);
      let n = r.getBig(CALL58_BITS), full = '';
      for (let i = 0; i < CALL_LEN; i++, n /= CALL58_BASE) full = HASH_CHARS[Number(n % CALL58_BASE)] + full;
      full = full.trim();
      const flip = r.get(1), end = r.get(NONSTD_REPORT_BITS), cq = r.get(1);
      let other = calls.find(n12, HASH12);
      add(full);
      if (!flip && isMine(n12, HASH12) && (other === UNKNOWN_CALL || full === hisCall)) other = `<${myCall}>`;
      if (cq) text = WORD_CQ_SP + (flip ? other : full);
      else text = (flip ? `${full} ${other}` : `${other} ${full}`) + NONSTD_ENDS[end];
    } else if (i3 === I3_EU_VHF) {
      const n12 = r.get(HASH12), n22 = r.get(HASH22), roger = r.get(1), rs = VHF_REPORT_BASE + r.get(VHF_REPORT_BITS);
      const serial = r.get(VHF_SERIAL_BITS), grid = r.get(GRID6_BITS);
      if (grid >= MAX_GRID6) return null;
      const a = isMine(n12, HASH12) ? `<${myCall}>` : calls.find(n12, HASH12);
      text = `${a} ${calls.find(n22, HASH22)} ${roger ? WORD_R_SP : ''}${rs}${String(serial).padStart(SERIAL_DIGITS, '0')} ${unpackGrid6(grid, SUBSQUARES)}`;
    }
    if (text === null || text.startsWith(BAD_CQ)) return null;
    return text.slice(0, MSG_LEN).trimEnd();
  }

  function unpackWspr(bits, r, calls, add) {
    const inFull = !bits[WSPR_KIND_BIT] && !bits[WSPR_KIND_BIT + 1], hashed = bits[WSPR_KIND_BIT] && !bits[WSPR_KIND_BIT + 1];
    if (hashed) {                            // <PJ4/K1ABC> FK52UD
      const call = calls.find(r.get(HASH22), HASH22), grid = unpackGrid6(r.get(GRID6_BITS), SUBSQUARES_OPT);
      return grid && `${call} ${grid}`;
    }
    const call = unpackCall(r.get(CALL_BITS), calls);
    if (inFull) {                            // K1ABC FN42 37
      const grid = unpackGrid4(r.get(GRID4_BITS));
      if (!call || !grid) return null;
      add(call);
      return `${call} ${grid} ${wsprDbm(r.get(WSPR_DBM_BITS))}`;
    }
    let affix = r.get(WSPR_PREFIX_BITS), full;          // PJ4/K1ABC 37 or K1ABC/VE3 37
    if (!call) return null;
    if (affix < WSPR_PREFIXES) full = `${affix.toString(ALNUM_BASE).toUpperCase()}/${call}`;
    else {
      affix -= WSPR_PREFIXES;
      if (affix >= ALNUM_BASE*ALNUM_BASE*DIGIT_BASE) return null;
      const text = affix < ALNUM_BASE*ALNUM_BASE ? affix.toString(ALNUM_BASE) : Math.floor(affix/DIGIT_BASE).toString(ALNUM_BASE).padStart(WSPR_SUFFIX_2_LEN, '0') + affix % DIGIT_BASE;
      full = `${call}/${text.toUpperCase()}`;
    }
    add(full);
    return `${full} ${wsprDbm(r.get(WSPR_DBM_BITS))}`;
  }
  const wsprDbm = n => Math.round(n/WSPR_DBM_SCALE);

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // track.js -- the channel tracker: soft bits that use all 79 symbols together.
  //
  // The other soft bits compare tones within groups of 1, 2 or 3 symbols, and know nothing of
  // the phase from one group to the next. But the phase of a transmission is continuous, and it
  // only drifts slowly on its way, so what the other symbols say about the phase helps to tell
  // the tones of this one apart. The 21 sync symbols, whose tones are known, help most.
  //
  // The channel multiplies the signal by a complex gain: one of TRACK_LEVELS amplitudes and
  // TRACK_PHASES phases, which wander from symbol to symbol. The forward-backward algorithm gives
  // the probability of every tone of every symbol, given all the others. How fast the gain
  // wanders is not known, nor the last bit of frequency offset, so several models are run and
  // averaged, each with the probability that it explains the recording. That probability against
  // noise alone also tells if there is a signal at all.

  // Constants of this file are faster than imported ones, which V8 reads from memory each time.
  const {COSTAS: COSTAS$2, COSTAS_ARRAYS: COSTAS_ARRAYS$2, COSTAS_LEN: COSTAS_LEN$2, COSTAS_STEP: COSTAS_STEP$2, DATA_SYMBOLS: DATA_SYMBOLS$2, GRAY_MAP: GRAY_MAP$1, LDPC_N: LDPC_N$1, SYMBOLS: SYMBOLS$3, SYMBOL_BITS: SYMBOL_BITS$1, TONES: TONES$3, TWO_PI: TWO_PI$2,
    TRACK_LEVELS: LEVELS, TRACK_PHASES: PHASES, TRACK_PULSE: PULSE, TRACK_SNR_MAX: SNR_MAX, TRACK_SNR_MIN: SNR_MIN,
    TRACK_LOG_MIN: LOG_MIN, TRACK_EXP_SAFE: EXP_SAFE, TINY, TINY_PRODUCT} = C;
  const HALF$3 = PHASES/2;

  /** amplitudes: 1 for a steady signal, then those of fading, equally likely with a Rayleigh distribution of mean square 1 */
  const amplitudes = [1, ...Array.from({length: LEVELS}, (_, l) => Math.sqrt(-Math.log(1 - (l + 0.5)/LEVELS)))];
  const cos = Float64Array.from({length: HALF$3}, (_, q) => Math.cos(TWO_PI$2*q/PHASES));
  const sin = Float64Array.from({length: HALF$3}, (_, q) => Math.sin(TWO_PI$2*q/PHASES));

  /** How the gain changes from one symbol to the next. step: standard deviation of the phase, stay: probability that the
   * amplitude stays, offset: of the frequency. ahead: probability of a turn by low ... high phases; behind: the same
   * seen backwards. even: if any phase may follow any other, the same as a mean, one wave around the circle, and what is missing half
   * a turn away; otherwise null. */
  function model(levels, {step, stay, offsets}, offset = 0) {
    const p = Float64Array.from({length: PHASES}, (_, i) => {
      let sum = 0;
      for (let turn = -1; turn <= 1; turn++) {
        const x = (TWO_PI$2*((i - HALF$3)/PHASES + turn) - offset*TRACK_OFFSET)/step;
        sum += Math.exp(-0.5*x*x);
      }
      return sum;
    });
    const all = p.reduce((a, b) => a + b, 0), turns = [];
    for (let h = 1 - HALF$3; h < HALF$3; h++) if (p[h + HALF$3] >= TRACK_TAP_MIN*all) turns.push(h);
    const kept = turns.reduce((sum, h) => sum + p[h + HALF$3], 0), low = turns[0], high = turns.at(-1);
    const ahead = Float64Array.from({length: high - low + 1}, (_, i) => p[low + i + HALF$3]/kept);
    const mean = all/kept/PHASES, nearlyEven = Math.exp(-2*step*step) < TRACK_EVEN_MAX;
    const even = nearlyEven ? {mean, wave: 2*Math.exp(-0.5*step*step)*mean, gap: p[0]/kept} : null;
    return {levels, stay, even, odds: -Math.log(2*offsets + 1), low, high, ahead, behind: ahead.slice().reverse()};
  }
  const family = (levels, kind) => Array.from({length: 2*kind.offsets + 1}, (_, i) => model(levels, kind, i - kind.offsets));
  // The first one, where the gain fades fast, serves alone for a first test.
  const models = [...family(LEVELS, TRACK_FAST), ...family(LEVELS, TRACK_SLOW), ...family(LEVELS, TRACK_LOOSE), ...family(1, TRACK_STEADY)];
  const ALL_MODELS = models.length, FIRST_ONLY = 1;

  /** the number of a symbol in its Costas array, or -1 */
  const syncOf = Int8Array.from({length: SYMBOLS$3}, (_, k) => {
    for (let a = 0; a < COSTAS_ARRAYS$2; a++) if (k >= a*COSTAS_STEP$2 && k < a*COSTAS_STEP$2 + COSTAS_LEN$2) return k - a*COSTAS_STEP$2;
    return -1;
  });
  /** the number of a data symbol among those */
  const dataOf = k => k - COSTAS_LEN$2*(k > COSTAS_STEP$2 ? 2 : 1);
  /** the bits a tone stands for */
  const bitsOf = Uint8Array.from({length: TONES$3}, (_, tone) => GRAY_MAP$1.indexOf(tone));

  /** outside the recording */
  const erased = (power, o) => power[o] + power[o + 1] === 0;

  /** Power of the noise in a tone and of the signal, from the sync symbols. Symbols with far more noise than most, from a
   * pulse, do not count. */
  function levelsOf(power) {
    const on = [], off = [];
    for (let k = 0; k < SYMBOLS$3; k++) {
      if (syncOf[k] < 0 || erased(power, k*TONES$3)) continue;
      let all = 0;
      for (let t = 0; t < TONES$3; t++) all += power[k*TONES$3 + t];
      on.push(power[k*TONES$3 + COSTAS$2[syncOf[k]]]);
      off.push(all - on.at(-1));
    }
    const middle = off.slice().sort((a, b) => a - b)[off.length >> 1];
    let noise = 0, signal = 0, count = 0;
    for (let i = 0; i < off.length; i++) if (off[i] <= PULSE*middle) { noise += off[i]; signal += on[i]; count++; }
    noise /= (TONES$3 - 1)*(count || 1);
    signal = Math.max(signal/(count || 1) - noise, SNR_MIN*noise);
    noise = Math.max(noise, signal/SNR_MAX);                   // no need to tell strong signals apart
    return {noise: noise > 0 ? noise : 1, signal};
  }
  /** how much more noise a symbol has than usual: 1 unless it is far more, which is a pulse */
  function pulseOf(power, o, noise) {
    let all = 0, most = 0;
    for (let t = 0; t < TONES$3; t++) { all += power[o + t]; most = Math.max(most, power[o + t]); }
    const more = (all - most)/(TRACK_WEAK_TONES*noise);
    return more < PULSE ? 1 : more;
  }

  /** A quick test for a signal: the log of its probability against noise alone, from the powers of the tones, as if the gain
   * changed completely from symbol to symbol. */
  function quickTest(power) {
    const {noise, signal} = levelsOf(power);
    let sum = 0;
    for (let k = 0; k < SYMBOLS$3; k++) {
      const o = k*TONES$3, c = syncOf[k];
      if (erased(power, o)) continue;
      const n = noise*pulseOf(power, o, noise), snr = signal/n, g = snr/(1 + snr)/n;
      let most = 0, p = 0;
      for (let t = 0; t < TONES$3; t++) most = Math.max(most, power[o + t]);
      if (c >= 0) sum += Math.max((power[o + COSTAS$2[c]] - most)*g, LOG_MIN);
      else {
        for (let t = 0; t < TONES$3; t++) p += Math.exp(Math.max((power[o + t] - most)*g, LOG_MIN));
        sum += Math.log(p/TONES$3);
      }
      sum += most*g - Math.log(1 + snr);
    }
    return sum;
  }

  // for each symbol, tone, amplitude (that of a steady signal first) and phase: the likelihood, divided by the largest one of the
  // symbol, whose logarithm is in top; and its sum over the tones
  const SETS = LEVELS + 1, TONE_ROW = SETS*PHASES, SYMBOL_ROW = TONES$3*TONE_ROW;
  const like = new Float64Array(SYMBOLS$3*SYMBOL_ROW), sums$1 = new Float64Array(SYMBOLS$3*TONE_ROW);
  const topSteady = new Float64Array(SYMBOLS$3), topFading = new Float64Array(SYMBOLS$3);
  const forward = models.map(({levels}) => new Float64Array(SYMBOLS$3*levels*PHASES));
  const useful = new Uint8Array(ALL_MODELS);                  // models that are not far less likely than the best

  /** Prepares the likelihoods of the symbols. power: of the tones; ampR, ampI: their amplitudes, in the order of the bits they stand
   * for. tones: those of the message, if one is known; the noise is then measured on all the others, for each tone by itself.
   * If not, there may be other stations in the way: uneven is the noise of each tone relative to the mean; with hit, a small share
   * of the tones may have far more noise than usual. A tone much stronger than the signal can be then says little, instead of being
   * strong evidence. */
  function prepare(power, ampR, ampI, tones = null, {uneven = null, hit = false} = {}) {
    let {noise, signal} = levelsOf(power);
    const noises = new Float64Array(TONES$3).fill(noise);
    useful.fill(1);
    if (tones) {
      let all = 0, count = 0, on = 0, heard = 0;
      for (let t = 0; t < TONES$3; t++) {
        let sum = 0, n = 0;
        for (let k = 0; k < SYMBOLS$3; k++) if (tones[k] !== t && !erased(power, k*TONES$3)) { sum += power[k*TONES$3 + t]; n++; }
        if (n) noises[t] = sum/n;
        all += sum;
        count += n;
      }
      if (count) noise = all/count;
      for (let t = 0; t < TONES$3; t++) noises[t] = Math.max(noises[t], TRACK_TONE_NOISE_MIN*noise);
      for (let k = 0; k < SYMBOLS$3; k++) if (!erased(power, k*TONES$3)) { on += power[k*TONES$3 + tones[k]] - noises[tones[k]]; heard++; }
      signal = Math.max(heard ? on/heard : 0, SNR_MIN*noise);
      const low = signal/(SNR_MAX*noise);
      if (low > 1) for (let t = 0; t < TONES$3; t++) noises[t] *= low;
    } else if (uneven) for (let t = 0; t < TONES$3; t++) noises[t] *= uneven[t];
    const less = new Float64Array(TONES$3);    // log of the likelihood of noise alone, against the usual noise
    const root = Math.sqrt(signal), roots = new Float64Array(TONES$3), inverse = new Float64Array(TONES$3);
    for (let k = 0; k < SYMBOLS$3; k++) {
      const o = k*TONES$3, at = k*SYMBOL_ROW;
      if (erased(power, o)) {
        like.fill(1, at, at + SYMBOL_ROW);
        topSteady[k] = topFading[k] = 0;
        continue;
      }
      let more = 1;
      if (tones) {
        let sum = 0;
        for (let t = 0; t < TONES$3; t++) if (t !== tones[k]) sum += power[o + t]/noises[t];
        if (sum/(TONES$3 - 1) >= PULSE) more = sum/(TONES$3 - 1);
      } else more = pulseOf(power, o, noise);
      if (hit) for (let t = 0; t < TONES$3; t++) {
        const x = power[o + t]/(noises[t]*more)*(1 - 1/TRACK_HIT_NOISE);
        less[t] = -x - Math.log((1 - TRACK_HIT)*Math.exp(-x) + TRACK_HIT/TRACK_HIT_NOISE);
      }
      let steady = -Infinity, fading = -Infinity;
      for (let t = 0; t < TONES$3; t++) { roots[t] = Math.sqrt(power[o + t]); inverse[t] = 1/(noises[t]*more); }
      for (let l = 0; l < SETS; l++) {
        const a = root*amplitudes[l];
        let most = -Infinity;
        for (let t = 0; t < TONES$3; t++) {
          const x = (2*a*roots[t] - a*a)*inverse[t] + less[t];
          if (x > most) most = x;
        }
        if (l === 0) steady = most;
        else if (most > fading) fading = most;
      }
      topSteady[k] = steady;
      topFading[k] = fading;
      for (let l = 0; l < SETS; l++) {
        const a = root*amplitudes[l], top = l ? fading : steady;
        for (let b = 0; b < TONES$3; b++) {
          const t = GRAY_MAP$1[b];
          fillLikelihood(at + b*TONE_ROW + l*PHASES, a, inverse[t], ampR[o + b], ampI[o + b], top - less[t]);
        }
      }
    }
  }
  const LEAST = Math.exp(LOG_MIN);
  function fillLikelihood(at, a, inverse, r, i, top) {
    const u = 2*a*inverse, scale = -a*a*inverse - top, x = u*r, y = u*i;
    if (scale > -EXP_SAFE && scale < EXP_SAFE && x*x + y*y < EXP_SAFE*EXP_SAFE) {
      const middle = Math.exp(scale);
      for (let q = 0; q < HALF$3; q++) {
        const e = Math.exp(x*cos[q] + y*sin[q]), one = middle*e, other = middle/e;
        like[at + q] = one > LEAST ? one : LEAST;
        like[at + q + HALF$3] = other > LEAST ? other : LEAST;                        // half a turn further
      }
      return;
    }
    for (let q = 0; q < HALF$3; q++) {         // the same where that would overflow
      const e = x*cos[q] + y*sin[q];
      like[at + q] = Math.exp(Math.max(scale + e, LOG_MIN));
      like[at + q + HALF$3] = Math.exp(Math.max(scale - e, LOG_MIN));
    }
  }

  // The gain, and what it is before it wanders: for each amplitude the phases more than once around
  const gain = new Float64Array(LEVELS*PHASES), WIDE = 2*PHASES + 2, wide = new Float64Array(LEVELS*WIDE);

  /** Turns the phases: gain of an amplitude = scale * taps * wide, where taps are the probabilities of turns by low phases or more.
   * Four of them are done at a time. */
  function turn(l, taps, low, scale) {
    const to = l*PHASES, from = l*WIDE, count = taps.length;
    let i = 0;
    for (; i < count - 2; i += 4) {
      const w0 = scale*taps[i], w1 = scale*taps[i + 1], w2 = scale*taps[i + 2], w3 = i + 3 < count ? scale*taps[i + 3] : 0;
      let p = from + (2*PHASES - low - i - 3) % PHASES, d = wide[p], c = wide[p + 1], b = wide[p + 2];
      p += 3;
      if (i === 0) for (let q = to; q < to + PHASES; q += 2, p += 2) {
        const a = wide[p], z = wide[p + 1];
        gain[q] = w0*a + w1*b + w2*c + w3*d;
        gain[q + 1] = w0*z + w1*a + w2*b + w3*c;
        d = b; c = a; b = z;
      } else for (let q = to; q < to + PHASES; q += 2, p += 2) {
        const a = wide[p], z = wide[p + 1];
        gain[q] += w0*a + w1*b + w2*c + w3*d;
        gain[q + 1] += w0*z + w1*a + w2*b + w3*c;
        d = b; c = a; b = z;
      }
    }
    for (; i < count; i++) {
      const w = scale*taps[i];
      for (let q = to, p = from + (2*PHASES - low - i) % PHASES; q < to + PHASES; q++, p++) gain[q] += w*wide[p];
    }
  }
  /** The same if any phase may follow any other */
  function turnEvenly(l, {mean, wave, gap}, scale) {
    const to = l*PHASES, from = l*WIDE;
    let sum = 0, x = 0, y = 0;
    for (let q = 0; q < HALF$3; q++) {
      const a = wide[from + q], b = wide[from + q + HALF$3];
      sum += a + b;
      x += (a - b)*cos[q];
      y += (a - b)*sin[q];
    }
    const middle = scale*mean*sum, less = scale*gap;
    x *= scale*wave;
    y *= scale*wave;
    for (let q = 0; q < HALF$3; q++) {
      const w = x*cos[q] + y*sin[q];
      gain[to + q] = middle + w - less*wide[from + q + HALF$3];
      gain[to + q + HALF$3] = middle - w - less*wide[from + q];
    }
  }
  /** Multiplies the gain by the sums of a symbol and lets it wander to the next one, or back. Returns the sum before that; the result is
   * divided by it. */
  function advance(levels, stay, even, taps, low, from) {
    let sum = 0;
    if (levels === 1) {
      for (let q = 0; q < PHASES; q++) {
        const g = gain[q]*sums$1[from + q];
        sum += g;
        wide[q] = wide[q + PHASES] = g;
      }
      wide[2*PHASES] = wide[0]; wide[2*PHASES + 1] = wide[1];
      turn(0, taps, low, sum > 0 ? 1/sum : 1);
      return sum;
    }
    const share = (1 - stay)/LEVELS;         // the amplitude changes first; the order makes no difference
    for (let q = 0; q < PHASES; q++) {
      const a = gain[q]*sums$1[from + q], b = gain[q + PHASES]*sums$1[from + q + PHASES], c = gain[q + 2*PHASES]*sums$1[from + q + 2*PHASES];
      const all = a + b + c, other = share*all;
      sum += all;
      wide[q] = wide[q + PHASES] = stay*a + other;
      wide[q + WIDE] = wide[q + WIDE + PHASES] = stay*b + other;
      wide[q + 2*WIDE] = wide[q + 2*WIDE + PHASES] = stay*c + other;
    }
    const scale = sum > 0 ? 1/sum : 1;
    for (let l = 0; l < LEVELS; l++) {
      const o = l*WIDE;
      wide[o + 2*PHASES] = wide[o]; wide[o + 2*PHASES + 1] = wide[o + 1];
      if (even) turnEvenly(l, even, scale); else turn(l, taps, low, scale);
    }
    return sum;
  }

  /** One run through the symbols; returns the log of the probability of the recording against noise alone. */
  function runForward({levels, stay, even, ahead, low}, states, base) {
    const size = levels*PHASES, set = levels > 1 ? PHASES : 0;
    gain.fill(1/size, 0, size);
    let log = base, product = 1;
    for (let k = 0; k < SYMBOLS$3; k++) {
      for (let i = 0, at = k*size; i < size; i++) states[at + i] = gain[i];
      const sum = advance(levels, stay, even, ahead, low, k*TONE_ROW + set);
      product *= sum > 0 ? sum : TINY;
      if (product < TINY_PRODUCT) { log += Math.log(product); product = 1; }
    }
    return log + Math.log(product);
  }

  const toneChance = new Float64Array(SYMBOLS$3*TONES$3), post = new Float64Array(DATA_SYMBOLS$2*TONES$3), chances = new Float64Array(TONES$3);
  const both = new Float64Array(LEVELS*PHASES);

  /** The way back, with the results of runForward: adds the probabilities of the tones to post, multiplied by share. */
  function runBackward({levels, stay, even, behind, high}, states, share) {
    const size = levels*PHASES, set = levels > 1 ? PHASES : 0;
    gain.fill(1, 0, size);
    for (let k = SYMBOLS$3 - 1; k >= COSTAS_LEN$2; k--) {
      if (syncOf[k] < 0) {
        for (let i = 0, at = k*size; i < size; i++) both[i] = states[at + i]*gain[i];
        let all = 0;
        for (let t = 0; t < TONES$3; t++) {
          const from = k*SYMBOL_ROW + t*TONE_ROW + set;
          let a = 0, b = 0, c = 0, d = 0;
          for (let i = 0; i < size; i += 4) {
            a += both[i]*like[from + i];
            b += both[i + 1]*like[from + i + 1];
            c += both[i + 2]*like[from + i + 2];
            d += both[i + 3]*like[from + i + 3];
          }
          all += chances[t] = (a + b + c + d)*toneChance[k*TONES$3 + t];
        }
        if (all > 0) for (let t = 0, o = dataOf(k)*TONES$3; t < TONES$3; t++) post[o + t] += share/all*chances[t];
      }
      advance(levels, stay, even, behind, -high, k*TONE_ROW + set);
    }
  }

  /** Runs the first count models. Returns the log of the probability of the recording against noise alone.
   *   tones: the tones are these
   *   prior: if not, the log-likelihood ratios of the bits that are known from elsewhere, or null
   *   llr: gets those of the data bits without prior, or null
   * Only models are run that were likely enough every time since prepare(). */
  function track(count, tones, prior, llr) {
    let steady = 0, fading = 0;
    for (let k = 0; k < SYMBOLS$3; k++) {
      const c = syncOf[k], o = k*TONES$3, is = c >= 0 ? bitsOf[COSTAS$2[c]] : tones ? bitsOf[tones[k]] : -1;
      steady += topSteady[k];
      fading += topFading[k];
      if (is >= 0 || !prior) for (let t = 0; t < TONES$3; t++) toneChance[o + t] = is < 0 ? 1/TONES$3 : t === is ? 1 : 0;
      else {
        const i = SYMBOL_BITS$1*dataOf(k);
        let all = 0;
        for (let t = 0; t < TONES$3; t++) {
          const x = (t & 4 ? prior[i] : -prior[i]) + (t & 2 ? prior[i + 1] : -prior[i + 1]) + (t & 1 ? prior[i + 2] : -prior[i + 2]);
          all += toneChance[o + t] = Math.exp(0.5*x);
        }
        for (let t = 0; t < TONES$3; t++) toneChance[o + t] /= all;
      }
      const at = k*TONE_ROW, first = k*SYMBOL_ROW;
      if (is >= 0) for (let i = 0, from = first + is*TONE_ROW; i < TONE_ROW; i++) sums$1[at + i] = like[from + i];
      else {
        const w0 = toneChance[o], w1 = toneChance[o + 1], w2 = toneChance[o + 2], w3 = toneChance[o + 3];
        const w4 = toneChance[o + 4], w5 = toneChance[o + 5], w6 = toneChance[o + 6], w7 = toneChance[o + 7];
        for (let i = 0; i < TONE_ROW; i++) {
          const f = first + i;
          sums$1[at + i] = w0*like[f] + w1*like[f + TONE_ROW] + w2*like[f + 2*TONE_ROW] + w3*like[f + 3*TONE_ROW]
            + w4*like[f + 4*TONE_ROW] + w5*like[f + 5*TONE_ROW] + w6*like[f + 6*TONE_ROW] + w7*like[f + 7*TONE_ROW];
        }
      }
    }
    const evidence = models.slice(0, count).map((m, i) => useful[i] ? runForward(m, forward[i], m.odds + (m.levels > 1 ? fading : steady)) : -Infinity);
    const most = Math.max(...evidence);
    let sum = 0;
    evidence.forEach((e, i) => { if (e < most - TRACK_UNLIKELY) useful[i] = 0; else sum += Math.exp(e - most); });
    if (llr) {
      post.fill(0);
      evidence.forEach((e, i) => { if (useful[i]) runBackward(models[i], forward[i], Math.exp(e - most)); });
      for (let i = 0; i < LDPC_N$1; i++) {
        const o = Math.floor(i/SYMBOL_BITS$1)*TONES$3, bit = SYMBOL_BITS$1 - 1 - i % SYMBOL_BITS$1;
        let on = TINY, off = TINY;
        for (let t = 0; t < TONES$3; t++) if (t >> bit & 1) on += post[o + t]; else off += post[o + t];
        llr[i] = Math.log(on/off) - (prior ? prior[i] : 0);
      }
    }
    return most + Math.log(sum);
  }

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // candidate.js -- demodulate and decode one candidate.

  const {COSTAS: COSTAS$1, COSTAS_ARRAYS: COSTAS_ARRAYS$1, COSTAS_LEN: COSTAS_LEN$1, COSTAS_STEP: COSTAS_STEP$1, DATA_SYMBOLS: DATA_SYMBOLS$1, DOWN_FFT, DOWN_SAMPLES, DOWN_SYMBOL, LDPC_N, SYMBOLS: SYMBOLS$2,
    SYMBOL_BITS, TAPER_BINS, TONES: TONES$2, TWO_PI: TWO_PI$1, FREQ_OFFSETS, GRAY_MAP} = C;

  const FAILED_SYNC = 1, FAILED = 2;
  const TOO_WEAK = 0;

  /** the 79 tones of a message */
  function tonesOf(bits) {
    const word = encode$1(bits), tones = new Uint8Array(SYMBOLS$2);
    for (let a = 0; a < COSTAS_ARRAYS$1; a++) tones.set(COSTAS$1, a*COSTAS_STEP$1);
    for (let k = 0; k < DATA_SYMBOLS$1; k++) {
      const i = SYMBOL_BITS*k;
      tones[dataSymbol(k)] = GRAY_MAP[4*word[i] + 2*word[i + 1] + word[i + 2]];
    }
    return tones;
  }
  /** where data symbol k is among the 79 symbols */
  const dataSymbol = k => k + COSTAS_LEN$1*(k < DATA_SYMBOLS$1/2 ? 1 : 2);

  // ---- the band of the candidate at 200 samples per second ---------------------------

  const PAD$1 = 2*DOWN_SYMBOL;                 // zeros on both sides of the samples
  const re = new Float64Array(DOWN_SAMPLES + 2*PAD$1), im = new Float64Array(re.length);
  const fft = new FFT(DOWN_FFT);
  const taper = Float64Array.from({length: TAPER_BINS + 1}, (_, i) => (1 + Math.cos(i*TWO_PI$1/2/TAPER_BINS))/2);
  const DF = SAMPLE_RATE$1/BAND_FFT;

  /** Cuts the band f0 - 1.5 ... f0 + 8.5 tones out of the spectrum of the recording, moves
   * f0 to zero and transforms back, into re and im. */
  function downsample(spectrum, f0) {
    const zero = Math.round(f0/DF), first = Math.round((f0 - BAND_BELOW$1*BAUD$1)/DF), last = Math.round((f0 + BAND_ABOVE$1*BAUD$1)/DF);
    const count = last - first + 1, below = zero - first;    // the first ones are negative frequencies
    const {re: sr, im: si} = spectrum, xr = fft.inI, xi = fft.inR;         // swapped: the inverse transform
    xr.fill(0, count - below, DOWN_FFT - below);
    xi.fill(0, count - below, DOWN_FFT - below);
    for (let q = 0; q < count; q++) {
      const edge = Math.min(q, count - 1 - q), t = edge <= TAPER_BINS ? taper[TAPER_BINS - edge] : 1;
      const i = q < below ? DOWN_FFT - below + q : q - below;
      xr[i] = sr[first + q]*t;
      xi[i] = si[first + q]*t;
    }
    fft.run(count - below, below);
    const yr = fft.outI, yi = fft.outR, scale = 1/Math.sqrt(BAND_FFT*DOWN_FFT);
    for (let i = 0; i < DOWN_SAMPLES; i++) { re[PAD$1 + i] = yr[i]*scale; im[PAD$1 + i] = yi[i]*scale; }
  }

  // ---- synchronisation ---------------------------------------------------------------

  // e^(-2 pi i t k/32) for tone t and sample k
  const toneR = new Float64Array(TONES$2*DOWN_SYMBOL), toneI = new Float64Array(TONES$2*DOWN_SYMBOL);
  for (let t = 0; t < TONES$2; t++) {
    for (let k = 0; k < DOWN_SYMBOL; k++) {
      toneR[t*DOWN_SYMBOL + k] = Math.cos(TWO_PI$1*t*k/DOWN_SYMBOL);
      toneI[t*DOWN_SYMBOL + k] = -Math.sin(TWO_PI$1*t*k/DOWN_SYMBOL);
    }
  }
  const inside = at => at >= 0 && at + DOWN_SYMBOL <= DOWN_SAMPLES;
  const LAST_START = DOWN_SAMPLES + DOWN_SYMBOL;

  /** The start among from ... to where the sync tones have the most power. Between two
   * neighbouring starts each sum over 32 samples loses its first and gains one more. */
  function bestStart(from, to, least) {
    const count = to - from + 1, power = new Float64Array(count);
    for (let a = 0; a < COSTAS_ARRAYS$1; a++) {
      for (let n = 0; n < COSTAS_LEN$1; n++) {
        const at = from + (n + a*COSTAS_STEP$1)*DOWN_SYMBOL, row = COSTAS$1[n]*DOWN_SYMBOL;
        if (at + count < 0 || at > LAST_START - count) continue;          // all of them outside
        let zr = 0, zi = 0;
        for (let k = 0, i = PAD$1 + at; k < DOWN_SYMBOL; k++, i++) {
          const c = toneR[row + k], s = toneI[row + k];
          zr += re[i]*c - im[i]*s;
          zi += re[i]*s + im[i]*c;
        }
        for (let k = 0; ; k++) {
          if (inside(at + k)) power[k] += zr*zr + zi*zi;
          if (k === count - 1) break;
          const i = PAD$1 + at + k, c = toneR[row + (k & 31)], s = toneI[row + (k & 31)];
          const dr = re[i + DOWN_SYMBOL] - re[i], di = im[i + DOWN_SYMBOL] - im[i];
          zr += dr*c - di*s;
          zi += dr*s + di*c;
        }
      }
    }
    let best = least, start = least === 0 ? 0 : from;
    for (let k = 0; k < count; k++) if (power[k] > best) { best = power[k]; start = from + k; }
    return start;
  }

  const SIDES = (FREQ_OFFSETS - 1)/2;      // offsets on each side of 0
  const offsetR = new Float64Array((SIDES + 1)*DOWN_SYMBOL), offsetI = new Float64Array((SIDES + 1)*DOWN_SYMBOL);
  for (let f = 0; f <= SIDES; f++) {
    for (let k = 0; k < DOWN_SYMBOL; k++) {
      offsetR[f*DOWN_SYMBOL + k] = Math.cos(TWO_PI$1*f*FREQ_STEP*k/DOWN_RATE$1);
      offsetI[f*DOWN_SYMBOL + k] = Math.sin(TWO_PI$1*f*FREQ_STEP*k/DOWN_RATE$1);
    }
  }
  const shiftedR = new Float64Array(DOWN_SYMBOL), shiftedI = new Float64Array(DOWN_SYMBOL);

  /** The frequency offset, in steps, with the most power in the sync tones. Offsets f and -f
   * share their sums with cos and sin. */
  function bestOffset(start) {
    const power = new Float64Array(FREQ_OFFSETS);
    for (let a = 0; a < COSTAS_ARRAYS$1; a++) {
      for (let n = 0; n < COSTAS_LEN$1; n++) {
        const at = start + (n + a*COSTAS_STEP$1)*DOWN_SYMBOL, row = COSTAS$1[n]*DOWN_SYMBOL;
        if (!inside(at)) continue;
        for (let k = 0, i = PAD$1 + at; k < DOWN_SYMBOL; k++, i++) {
          const c = toneR[row + k], s = toneI[row + k];
          shiftedR[k] = re[i]*c - im[i]*s;
          shiftedI[k] = re[i]*s + im[i]*c;
        }
        for (let f = 0; f <= SIDES; f++) {
          let ar = 0, ai = 0, br = 0, bi = 0;
          for (let k = 0, o = f*DOWN_SYMBOL; k < DOWN_SYMBOL; k++, o++) {
            const c = offsetR[o], s = offsetI[o], x = shiftedR[k], y = shiftedI[k];
            ar += x*c; ai += y*c; br += x*s; bi += y*s;
          }
          power[SIDES + f] += (ar + bi)**2 + (ai - br)**2;
          if (f) power[SIDES - f] += (ar - bi)**2 + (ai + br)**2;
        }
      }
    }
    let best = 0, offset = 0;
    for (let f = 0; f < FREQ_OFFSETS; f++) if (power[f] > best) { best = power[f]; offset = f - SIDES; }
    return offset;
  }

  // ---- soft bits ---------------------------------------------------------------------

  const HALF$2 = Math.SQRT1_2;
  const outR = new Float64Array(TONES$2), outI = new Float64Array(TONES$2);
  const twiddleR = new Float64Array(3*TONES$2), twiddleI = new Float64Array(3*TONES$2);
  for (let a = 1; a < 4; a++) {
    for (let k = 0; k < TONES$2; k++) {
      twiddleR[(a - 1)*TONES$2 + k] = Math.cos(TWO_PI$1*a*k/DOWN_SYMBOL);
      twiddleI[(a - 1)*TONES$2 + k] = -Math.sin(TWO_PI$1*a*k/DOWN_SYMBOL);
    }
  }
  const eightR = new Float64Array(TONES$2), eightI = new Float64Array(TONES$2);

  /** Amplitudes of the 8 tones of the symbol at i, into outR and outI: bins 0-7 of a DFT of
   * 32 points, as 4 FFTs of 8 points and a sum with twiddle factors. */
  function symbolTones(i) {
    for (let a = 0; a < 4; a++) {
      const p = i + a;
      const r0 = re[p], i0 = im[p], r1 = re[p + 4], i1 = im[p + 4], r2 = re[p + 8], i2 = im[p + 8], r3 = re[p + 12], i3 = im[p + 12];
      const r4 = re[p + 16], i4 = im[p + 16], r5 = re[p + 20], i5 = im[p + 20], r6 = re[p + 24], i6 = im[p + 24], r7 = re[p + 28], i7 = im[p + 28];
      const s0r = r0 + r4, s0i = i0 + i4, d0r = r0 - r4, d0i = i0 - i4, s1r = r1 + r5, s1i = i1 + i5, d1r = r1 - r5, d1i = i1 - i5;
      const s2r = r2 + r6, s2i = i2 + i6, d2r = r2 - r6, d2i = i2 - i6, s3r = r3 + r7, s3i = i3 + i7, d3r = r3 - r7, d3i = i3 - i7;
      const ar = s0r + s2r, ai = s0i + s2i, br = s1r + s3r, bi = s1i + s3i, cr = s0r - s2r, ci = s0i - s2i, dr = s1r - s3r, di = s1i - s3i;
      eightR[0] = ar + br; eightI[0] = ai + bi; eightR[4] = ar - br; eightI[4] = ai - bi;
      eightR[2] = cr + di; eightI[2] = ci - dr; eightR[6] = cr - di; eightI[6] = ci + dr;
      const mr = (d1r - d3r)*HALF$2, mi = (d1i - d3i)*HALF$2, qr = (d1r + d3r)*HALF$2, qi = (d1i + d3i)*HALF$2;
      const er = d0r + d2i, ei = d0i - d2r, fr = mr + qi, fi = mi - qr, gr = d0r - d2i, gi = d0i + d2r, hr = qi - mr, hi = -qr - mi;
      eightR[1] = er + fr; eightI[1] = ei + fi; eightR[5] = er - fr; eightI[5] = ei - fi;
      eightR[3] = gr + hr; eightI[3] = gi + hi; eightR[7] = gr - hr; eightI[7] = gi - hi;
      if (a === 0) for (let k = 0; k < TONES$2; k++) { outR[k] = eightR[k]; outI[k] = eightI[k]; }
      else for (let k = 0, w = (a - 1)*TONES$2; k < TONES$2; k++, w++) {
        const c = twiddleR[w], s = twiddleI[w];
        outR[k] += eightR[k]*c - eightI[k]*s;
        outI[k] += eightR[k]*s + eightI[k]*c;
      }
    }
  }

  /** mean power of a tone in the band of downsample(), for toneAmplitudes() */
  function bandNoise() {
    let power = 0;
    for (let i = PAD$1; i < PAD$1 + DOWN_SAMPLES; i++) power += re[i]*re[i] + im[i]*im[i];
    return power/DOWN_SAMPLES*DOWN_SYMBOL*DOWN_RATE$1/((BAND_BELOW$1 + BAND_ABOVE$1)*BAUD$1);
  }
  const noiseLevel = new Float64Array(SYMBOLS$2*TONES$2);
  /** The amplitudes of all tones in the band of downsample(), for a signal that begins at start, into toR and toI. Each is divided by the noise:
   * the mean of half the power of the other tones and half of `noise`. 0 outside the recording. Returns the power of the noise for each */
  function toneAmplitudes(start, noise, toR, toI) {
    for (let k = 0, o = 0; k < SYMBOLS$2; k++, o += TONES$2) {
      const at = start + k*DOWN_SYMBOL;
      if (!inside(at)) { toR.fill(0, o, o + TONES$2); toI.fill(0, o, o + TONES$2); continue; }
      symbolTones(PAD$1 + at);
      let sum = 0;
      for (let t = 0; t < TONES$2; t++) sum += outR[t]*outR[t] + outI[t]*outI[t];
      for (let t = 0; t < TONES$2; t++) {
        const x = outR[t], y = outI[t], level = (sum - x*x - y*y)*(0.5/(TONES$2 - 1)) + 0.5*noise, scale = level > 0 ? 1/Math.sqrt(level) : 0;
        noiseLevel[o + t] = level;
        toR[o + t] = x*scale;
        toI[o + t] = y*scale;
      }
    }
    return noiseLevel;
  }

  const tonePower = new Float64Array(SYMBOLS$2*TONES$2);
  const ampR$2 = new Float64Array(SYMBOLS$2*TONES$2), ampI$2 = new Float64Array(SYMBOLS$2*TONES$2);      // in the order of the bits they stand for
  const savedPower = new Float64Array(SYMBOLS$2*TONES$2), savedR = new Float64Array(SYMBOLS$2*TONES$2), savedI = new Float64Array(SYMBOLS$2*TONES$2);
  function demodulateSymbol(start, k) {
    const at = start + k*DOWN_SYMBOL, o = k*TONES$2;
    if (inside(at)) symbolTones(PAD$1 + at);
    else { outR.fill(0); outI.fill(0); }
    for (let t = 0; t < TONES$2; t++) {
      const gray = GRAY_MAP[t];
      tonePower[o + t] = outR[t]*outR[t] + outI[t]*outI[t];
      ampR$2[o + t] = outR[gray];
      ampI$2[o + t] = outI[gray];
    }
  }

  /** Demodulates the 21 sync symbols; returns how many have their strongest tone in the
   * right place. */
  function syncSymbols(start) {
    let good = 0;
    for (let a = 0; a < COSTAS_ARRAYS$1; a++) {
      for (let n = 0; n < COSTAS_LEN$1; n++) {
        const k = n + a*COSTAS_STEP$1, o = k*TONES$2;
        demodulateSymbol(start, k);
        let best = 0;
        for (let t = 1; t < TONES$2; t++) if (tonePower[o + t] > tonePower[o + best]) best = t;
        if (best === COSTAS$1[n]) good++;
      }
    }
    return good;
  }

  const llr = Array.from({length: LLR_SETS}, () => new Float64Array(LDPC_N));
  const max = (a, b) => a > b ? a : b;
  /** The three bits of a tone number: the strongest pattern with the bit set, minus the
   * strongest with it clear, from the largest power for each value of the number. ratio: gets
   * the same relative to the larger one. */
  function bitMetrics(m, at, set, ratio, bit) {
    const m0 = m[at], m1 = m[at + 1], m2 = m[at + 2], m3 = m[at + 3], m4 = m[at + 4], m5 = m[at + 5], m6 = m[at + 6], m7 = m[at + 7];
    const a01 = max(m0, m1), a23 = max(m2, m3), a45 = max(m4, m5), a67 = max(m6, m7);
    putMetric(max(a45, a67), max(a01, a23), set, ratio, bit);
    putMetric(max(a23, a67), max(a01, a45), set, ratio, bit + 1);
    putMetric(max(max(m1, m3), max(m5, m7)), max(max(m0, m2), max(m4, m6)), set, ratio, bit + 2);
  }
  function putMetric(one, zero, set, ratio, bit) {
    if (bit >= LDPC_N) return;
    const a = Math.sqrt(one), b = Math.sqrt(zero);
    set[bit] = a - b;
    if (ratio) ratio[bit] = a > b ? (a - b)/a : b > 0 ? (a - b)/b : 0;
  }
  /** scales the values to the same spread */
  function normalize(set) {
    let sum = 0, squares = 0;
    for (let i = 0; i < LDPC_N; i++) { sum += set[i]; squares += set[i]*set[i]; }
    const mean = sum/LDPC_N, square = squares/LDPC_N, variance = square - mean*mean;
    const scale = LLR_SCALE/Math.sqrt(variance > 0 ? variance : square);
    for (let i = 0; i < LDPC_N; i++) set[i] *= scale;
  }

  function dataSymbols(start) {
    for (let k = 0; k < DATA_SYMBOLS$1; k++) demodulateSymbol(start, dataSymbol(k));
  }

  const largest$1 = new Float64Array(3*TONES$2); // for each symbol of a group and each of its tones
  /** Soft bits from the data symbols: for groups of 1, 2 and 3 symbols, the largest power of
   * the sum of tone amplitudes over all tone patterns with a bit set, compared with the same
   * for the bit clear. The largest powers are kept per tone of each symbol, which serves all
   * its bits. A group that runs past the data borrows the next (sync) symbol, as in WSJT-X. */
  function softBits() {
    const half = DATA_SYMBOLS$1/2, m = largest$1;
    for (let h = 0; h < 2; h++) {
      const first = dataSymbol(h*half), bit = h*half*SYMBOL_BITS;
      for (let k = 0; k < half; k++) {
        const o = (first + k)*TONES$2;
        for (let t = 0; t < TONES$2; t++) m[t] = ampR$2[o + t]*ampR$2[o + t] + ampI$2[o + t]*ampI$2[o + t];
        bitMetrics(m, 0, llr[0], llr[3], bit + SYMBOL_BITS*k);
      }
      for (let k = 0; k < half; k += 2) {
        const o = (first + k)*TONES$2, p = o + TONES$2;
        m.fill(-1);
        for (let i = 0; i < TONES$2; i++) {
          const xr = ampR$2[o + i], xi = ampI$2[o + i];
          let most = -1;
          for (let j = 0; j < TONES$2; j++) {
            const a = xr + ampR$2[p + j], b = xi + ampI$2[p + j], v = a*a + b*b;
            most = Math.max(v, most);
            m[TONES$2 + j] = Math.max(v, m[TONES$2 + j]);
          }
          m[i] = most;
        }
        for (let n = 0; n < 2; n++) bitMetrics(m, n*TONES$2, llr[1], null, bit + SYMBOL_BITS*(k + n));
      }
      for (let k = 0; k < half; k += 3) {
        const o = (first + k)*TONES$2, p = o + TONES$2, q = p + TONES$2;
        const c0 = ampR$2[q], c1 = ampR$2[q + 1], c2 = ampR$2[q + 2], c3 = ampR$2[q + 3];
        const c4 = ampR$2[q + 4], c5 = ampR$2[q + 5], c6 = ampR$2[q + 6], c7 = ampR$2[q + 7];
        const d0 = ampI$2[q], d1 = ampI$2[q + 1], d2 = ampI$2[q + 2], d3 = ampI$2[q + 3];
        const d4 = ampI$2[q + 4], d5 = ampI$2[q + 5], d6 = ampI$2[q + 6], d7 = ampI$2[q + 7];
        let m0 = -1, m1 = -1, m2 = -1, m3 = -1, m4 = -1, m5 = -1, m6 = -1, m7 = -1;
        m.fill(-1);
        for (let i = 0; i < TONES$2; i++) {
          let most = -1;
          for (let j = 0; j < TONES$2; j++) {
            const xr = ampR$2[o + i] + ampR$2[p + j], xi = ampI$2[o + i] + ampI$2[p + j];
            const v0 = (xr + c0)**2 + (xi + d0)**2, v1 = (xr + c1)**2 + (xi + d1)**2, v2 = (xr + c2)**2 + (xi + d2)**2;
            const v3 = (xr + c3)**2 + (xi + d3)**2, v4 = (xr + c4)**2 + (xi + d4)**2, v5 = (xr + c5)**2 + (xi + d5)**2;
            const v6 = (xr + c6)**2 + (xi + d6)**2, v7 = (xr + c7)**2 + (xi + d7)**2;
            m0 = Math.max(m0, v0); m1 = Math.max(m1, v1); m2 = Math.max(m2, v2); m3 = Math.max(m3, v3);
            m4 = Math.max(m4, v4); m5 = Math.max(m5, v5); m6 = Math.max(m6, v6); m7 = Math.max(m7, v7);
            const v = Math.max(Math.max(Math.max(v0, v1), Math.max(v2, v3)), Math.max(Math.max(v4, v5), Math.max(v6, v7)));
            most = Math.max(most, v);
            m[TONES$2 + j] = Math.max(m[TONES$2 + j], v);
          }
          m[i] = most;
        }
        m[2*TONES$2] = m0; m[2*TONES$2 + 1] = m1; m[2*TONES$2 + 2] = m2; m[2*TONES$2 + 3] = m3;
        m[2*TONES$2 + 4] = m4; m[2*TONES$2 + 5] = m5; m[2*TONES$2 + 6] = m6; m[2*TONES$2 + 7] = m7;
        for (let n = 0; n < 3; n++) bitMetrics(m, n*TONES$2, llr[2], null, bit + SYMBOL_BITS*(k + n));
      }
    }
    for (const set of llr) normalize(set);
  }

  // ---- a-priori information ------------------------------------------------------------

  /** What is known about messages from the state of the contact: for each AP type the known
   * bits as {bits, known}. */
  function aprioriMessages({myCall, hisCall, qsoState}) {
    const calls = new Callsigns(), types = [], all = MSG_BITS;
    const put = (type, message, known) => types.push({type, bits: pack(message, calls),
      known: Uint8Array.from({length: LDPC_N}, (_, i) => known(i) ? 1 : 0)});
    const typeBits = i => i >= I3_BIT && i < all;
    for (const type of AP_TYPES[qsoState]) {
      if (type === AP_CQ) { put(type, 'CQ K1ABC FN42', i => i < AP_CALL_BITS || typeBits(i)); continue; }
      if (!myCall) continue;
      // as they are sent: a callsign that does not fit the standard form is hashed
      const mine = isStandardCall(myCall) ? myCall : `<${myCall}>`, message = end => `${mine} ${hisCall || AP_DUMMY_CALL} ${end}`;
      if (messageType(pack(message('RRR'), calls)).i3 !== I3_STANDARD) continue;
      if (type === AP_MYCALL) put(type, message('RRR'), i => i < AP_CALL_BITS || typeBits(i));
      else if (!hisCall || !baseCall(hisCall)) continue;
      else if (type === AP_BOTH_CALLS) put(type, message('RRR'), i => i < 2*AP_CALL_BITS || typeBits(i));
      else if (type === AP_RR73_REPORT) {  // the number after that of RRR
        put(AP_RR73, message('RRR'), i => i < all);
        types.at(-1).bits[I3_BIT - 1] = 1;
      } else put(type, message({[AP_RRR]: 'RRR', [AP_73]: '73', [AP_RR73]: 'RR73'}[type]), i => i < all);
    }
    return types;
  }

  const withKnown = new Float64Array(LDPC_N);
  /** the soft bits with the known ones made certain */
  function insertKnown({bits, known}, set = llr[0]) {
    let most = 0;
    for (let i = 0; i < LDPC_N; i++) most = Math.max(most, Math.abs(set[i]));
    for (let i = 0; i < LDPC_N; i++) withKnown[i] = known[i] ? AP_LLR_GAIN*most*(bits[i] ? 1 : -1) : set[i];
    return withKnown;
  }

  // ---- error correction ----------------------------------------------------------------

  const word = new Uint8Array(LDPC_N), sums = Array.from({length: OSD_MAX_TRIES}, () => new Float64Array(LDPC_N));
  const NO_OSD = -1, OSD_ON_BITS = 0;       // otherwise the number of sums from belief propagation that OSD tries
  const triesAt = {[DEPTH_FAST]: NO_OSD, [DEPTH_NORMAL]: OSD_ON_BITS, [DEPTH_DEEP]: OSD_TRIES_DEEP};

  // the information in a soft bit, in bits, by the size of its log-likelihood ratio: 1 if it is certain, 0 if it may be anything
  const informationOf = Float64Array.from({length: INFORMATION_SIZE + 1}, (_, i) => {
    const wrong = 1/(1 + Math.exp(i/INFORMATION_STEPS));
    return 1 + wrong*Math.log2(wrong) + (1 - wrong)*Math.log2(1 - wrong);
  });
  function information(set) {
    let sum = 0;
    for (let i = 0; i < LDPC_N; i++) {
      const at = Math.abs(set[i])*INFORMATION_STEPS, k = Math.floor(at);
      sum += at < INFORMATION_SIZE ? informationOf[k] + (at - k)*(informationOf[k + 1] - informationOf[k]) : 1;
    }
    return sum;
  }
  let promise = 0;                           // of the last soft bits for which no codeword was found, if they had a limit
  let hoped = 0;                             // the same, but also if a codeword was found by OSD and is no message

  /** Finds the codeword for a set of soft bits and writes it to word. Returns the number of
   * errors corrected and their weight, or null. learnt: see beliefPropagation. OSD takes most of the time. It is left out if the soft
   * bits promise less than least: their information, less the fewest failed checks of belief propagation. All but the first of its
   * attempts need still more, OSD_LEAST_MORE. from: leave out this many attempts, which have failed on the same soft bits before. */
  function correct(set, known, tries, learnt = null, least = -Infinity, from = 0) {
    promise = Infinity;
    hoped = TRACK_LEAST_ROUNDS;
    const tried = sums.slice(0, Math.max(tries, 0));
    let errors = 0;
    if (beliefPropagation(set, known, tried, word, learnt)) {
      for (let i = 0; i < LDPC_N; i++) if (word[i] ? set[i] < 0 : set[i] > 0) errors++;
    } else {
      const hope = tries === NO_OSD || least === -Infinity ? Infinity : information(set) - fewestFailed();
      hoped = hope;
      if (hope < least) { promise = hope; return null; }
      const attempts = tries === OSD_ON_BITS ? 1 : hope < OSD_LEAST_MORE ? Math.min(tried.length, 1) : tried.length;
      for (let i = from; i < attempts; i++) if ((errors = orderedStatistics(tries === OSD_ON_BITS ? set : tried[i], known, word)) > 0) break;
      if (errors <= 0) { promise = hope; return null; }
    }
    let distance = 0;
    for (let i = 0; i < LDPC_N; i++) if ((set[i] >= 0 ? 1 : 0) !== word[i]) distance += Math.abs(set[i]);
    return errors > MAX_HARD_ERRORS || !word.includes(1) ? null : {errors, distance};
  }

  const tracked = new Float64Array(LDPC_N), learnt = new Float64Array(LDPC_N), prior = new Float64Array(LDPC_N);

  /** Is there a signal at all? If so, tracked gets the soft bits of the channel tracker. */
  function trackSignal() {
    if (quickTest(tonePower) < TRACK_QUICK) return false;
    prepare(tonePower, ampR$2, ampI$2);
    return track(FIRST_ONLY, null, null, null) >= TRACK_FIRST && track(ALL_MODELS, null, null, tracked) >= TRACK_ALL;
  }

  let firstHope = 0;                         // what the soft bits of its first round promised

  /** Error correction of the soft bits of the tracker. If it fails, what it has learnt about the bits helps the tracker
   * to tell the tones apart, and it tries again, unless the soft bits are hopeless. from: see correct */
  function correctTracked(tries, from) {
    const set = tracked.slice();
    learnt.fill(0);                           // belief propagation can end before it is written
    let found = correct(set, null, tries, learnt, TRACK_LEAST_FIRST, from);
    firstHope = hoped;
    if (!found && promise < TRACK_LEAST_ROUNDS) return null;
    for (let round = 1; round <= TRACK_ROUNDS && !found; round++) {
      for (let i = 0; i < LDPC_N; i++) prior[i] = Math.max(Math.min(TRACK_FEEDBACK*(learnt[i] - set[i]), TRACK_FEEDBACK_MAX), -8);
      track(ALL_MODELS, null, prior, set);
      found = correct(set, null, round === TRACK_ROUNDS ? tries : NO_OSD, learnt, TRACK_LEAST_LAST, from);
    }
    return found;
  }

  /** The soft bits of the tracker with the known ones made certain. Known bits mean known tones, which help it like the sync
   * symbols do. */
  function trackKnown(message) {
    const set = new Float64Array(LDPC_N);
    for (let i = 0; i < LDPC_N; i++) prior[i] = !message.known[i] ? 0 : message.bits[i] ? TRACK_KNOWN : -20;
    prepare(tonePower, ampR$2, ampI$2);
    track(ALL_MODELS, null, prior, set);
    return insertKnown(message, set);
  }

  /** Is this message a much better explanation of the recording than a random one? The error correction finds some codeword
   * near any soft bits if it searches long enough. Among 2^77 messages one is by chance better than the average by a factor of
   * 2^77, so a real one has to be better than that; by less if some bits were known. slack: a real one between strong
   * neighbours can miss that by a little. */
  function believable(tones, known, slack, share) {
    const unknown = known ? known.subarray(0, MSG_BITS).filter(k => !k).length : MSG_BITS;
    prepare(tonePower, ampR$2, ampI$2, tones);
    const message = track(ALL_MODELS, tones, null, null), any = track(ALL_MODELS, null, null, null);
    prepare(tonePower, ampR$2, ampI$2);          // as it was
    return message - any - Math.LN2*unknown >= -slack - share*any;
  }

  /** Signal-to-noise ratio in dB. noise: power of the noise in a bin of the sync search */
  function snrOf(tones, noise) {
    let signal = 0;
    for (let k = 0; k < SYMBOLS$2; k++) signal += tonePower[k*TONES$2 + tones[k]];
    return snrOfPower(signal, noise);
  }
  function snrOfPower(signal, noise) {
    const ratio = signal/noise/SNR_NOISE_SCALE - 1;
    return DB_PER_BEL*Math.log10(ratio > SNR_RATIO_MIN ? ratio : SNR_RATIO_FLOOR) - SNR_BANDWIDTH_DB;
  }

  // The sets of soft bits: 0 is from 1 symbol, which is enough for strong signals, so with the tracker OSD is left out there. After those of
  // the tracker the rest finds few more, so depth 2 leaves it out, and depth 3 only tries it if the tracker's promise much.
  const SETS_NORMAL = [0, 1, 2, 3], SETS_EXTRA = [0, TRACK_LLR], SETS_EXTRA_DEEP = [0, TRACK_LLR, 1, 2, 3];
  const SETS_OTHER = SETS_EXTRA_DEEP.slice(2);
  const SETS_SHIFTED = [1, 2];               // a small change of frequency only matters over 2 or 3 symbols

  /** The error correction has found a codeword, in word: is it a message? Returns the signal, null if not, or TOO_WEAK if other
   * soft bits will not help. What only depth 3 or a second try finds is checked more strictly. So are free texts and the kinds of rareKind(),
   * because random bits often are one. apriori: see aprioriMessages. A weak signal that only the lower noise level lets through gets the
   * mark extra, see decoder.js. */
  function accept(found, {freq, time, good}, apriori, second, noise, {depth, extraDeep, calls}) {
    const bits = word.slice(0, MSG_BITS);
    if (unpack(bits, calls, {learn: false}) === null) return null;
    const tones = tonesOf(bits), snr = snrOf(tones, noise.printed);
    if (found.errors > TRACK_CHECK_ERRORS_RARE) {
      const {i3, n3} = messageType(bits), freeText = i3 === I3_N3 && (n3 === N3_FREE_TEXT || n3 === N3_TELEMETRY), rare = rareKind(bits);
      const [slack, share] = rare ? [-5, 0] : freeText ? [-0, 0] : [TRACK_CHECK_SLACK, TRACK_CHECK_SHARE];
      const check = rare || freeText || (found.errors > TRACK_CHECK_ERRORS && (extraDeep || second || depth === DEPTH_DEEP));
      if (check && !believable(tones, apriori && apriori.known, slack, share)) return null;
    }
    const extra = good <= SYNC_WEAK && snr < SNR_MIN$1;
    if (extra && snrOf(tones, noise.least) < SNR_MIN$1) return TOO_WEAK;
    return {extra, bits, tones, freq, time, snr: Math.max(snr, SNR_MIN$1), ...found, ap: apriori ? apriori.type : 0};
  }

  /** Noise of each tone relative to the mean, from the weakest of its powers: the signal is in it only now and then. */
  function unevenNoise() {
    const calm = Array.from({length: TONES$2}, (_, t) => {
      const powers = [];
      for (let k = 0; k < SYMBOLS$2; k++) {
        const o = k*TONES$2, inside = tonePower[o] + tonePower[o + 1] !== 0;       // of the recording
        if (inside && COSTAS$3[k % COSTAS_STEP$3] !== t) powers.push(tonePower[o + t]);
      }
      const few = Math.trunc(Math.fround(Math.fround(TRACK_CALM)*powers.length));
      return few ? powers.sort((a, b) => a - b).slice(0, few).reduce((a, b) => a + b, 0)/few : 0;
    });
    const mean = calm.reduce((a, b) => a + b, 0)/TONES$2;
    return calm.map(v => mean > 0 ? Math.max(v/mean, TRACK_UNEVEN_MIN) : 1);
  }

  // A signal that only the lower noise level lets through is kept here, but what else there is to try may find a better one.
  let kept = null;
  function take(result) {
    if (!result || !result.extra) return result || null;
    kept ??= result;
    return null;
  }

  /** A signal is there, but it did not decode. Try again as if other stations were in the way: ways has {hit: true} for single tones that
   * are hit by them and {uneven} for different noise in each tone. from: see correct. Returns the signal or null. */
  function tryWithInterference(ways, signal, noise, tries, from, context) {
    for (const way of ways) {
      prepare(tonePower, ampR$2, ampI$2, null, way);
      if (track(ALL_MODELS, null, null, tracked) < TRACK_ALL) continue;
      const found = correctTracked(tries, from), result = take(found && accept(found, signal, null, true, noise, context));
      if (result) return result;
    }
    return null;
  }

  const timeOf = start => Math.fround((start - 1)*Math.fround(1/DOWN_RATE$1));        // see subtractSignal

  /** A signal is there, but it did not decode. The best time and frequency for the sync symbols is not always the best for the
   * others: another signal, noise or fading may have moved it. So try again a little beside it. re and im hold its band. from: see correct;
   * only for the tries that depth 2 makes, too.
   * Returns the signal or null. */
  function secondTry(spectrum, start, freq, noise, tries, from, context) {
    const {depth, extraDeep} = context, deep = depth === DEPTH_DEEP;
    const steps = extraDeep ? TRACK_TRY_STEPS : SECOND_TRY_STEPS, count = extraDeep ? TRACK_TRIES : SECOND_TRIES;
    let shift = 0;                           // of the band in re and im
    for (const [i, [later, higher]] of (deep ? steps : steps.slice(0, count)).entries()) {
      const at = start + later, near = freq + higher*SECOND_TRY_HZ;
      if (higher !== shift) downsample(spectrum, near);
      shift = higher;
      const good = syncSymbols(at), signal = {freq: near, time: timeOf(at), good};
      if (good <= SYNC_REJECT) continue;
      dataSymbols(at);
      if (extraDeep) {
        prepare(tonePower, ampR$2, ampI$2);
        if (track(ALL_MODELS, null, null, tracked) < TRACK_ALL) continue;
        const found = correctTracked(tries, i < count ? from : 0), result = take(found && accept(found, signal, null, true, noise, context));
        if (result) return result;
        continue;
      }
      softBits();
      for (const set of higher ? SETS_SHIFTED : SETS_NORMAL) {
        const found = correct(llr[set], null, OSD_ON_BITS), result = take(found && accept(found, signal, null, true, noise, context));
        if (result) return result;
      }
    }
    return null;
  }

  /** Decodes one candidate.
   *   spectrum: of the recording, {re, im}
   *   freq, time: of the candidate; noise: power of the noise in a bin of the sync search, {printed: for the SNR, least: the lowest it may be}
   *   again: the tracker of depth 2 has failed with it on the same data
   *   context: {depth, extraDeep, calls, apriori, qsoFreq}, apriori from aprioriMessages() or null
   * Returns {bits, tones, freq, time, snr, errors, distance, ap, extra, tried}, or {failed}, where failed is
   * FAILED_SYNC, FAILED or 0 (may succeed if tried again). extra: only the methods that came last have found it, see decoder.js; tried is then
   * what failed would be without them. */
  function decodeCandidate(spectrum, {freq, time, noise, again: triedBefore = false}, context) {
    const {depth, extraDeep, apriori, qsoFreq} = context;
    downsample(spectrum, freq);
    const nominal = Math.round((time + NOMINAL_START)*DOWN_RATE$1);
    let start = bestStart(nominal - TIME_SEARCH, nominal + TIME_SEARCH, 0);
    const offset = bestOffset(start);
    if (offset) {
      freq += offset*FREQ_STEP;
      downsample(spectrum, freq);
    }
    start = bestStart(start - TIME_REFINE, start + TIME_REFINE, -1);
    const good = syncSymbols(start);
    if (good <= SYNC_REJECT) return {failed: FAILED_SYNC};
    dataSymbols(start);
    softBits();
    kept = null;
    let sets = SETS_NORMAL, tries = triesAt[depth];
    if (extraDeep) {
      const deep = depth === DEPTH_DEEP;
      sets = deep ? SETS_EXTRA_DEEP : SETS_EXTRA;
      tries = deep ? OSD_MAX_TRIES : TRACK_OSD_TRIES;
      if (!trackSignal()) {
        if (Math.abs(freq - qsoFreq) > QSO_NEAR) return {failed: FAILED_SYNC};
        if (!apriori) return {failed: FAILED};
        sets = [];                           // near the contact, known bits may still help
      }
    }
    const signal = {freq, time: timeOf(start), good}, from = triedBefore && tries > TRACK_OSD_TRIES ? TRACK_OSD_TRIES : 0;     // these have failed
    for (const pass of [...sets, ...apriori ?? []]) {
      if (extraDeep && SETS_OTHER.includes(pass) && firstHope < TRACK_LEAST_OTHERS) continue;
      const extra = typeof pass === 'object' ? pass : null;
      if (extra && extra.type >= AP_BOTH_CALLS && Math.abs(freq - qsoFreq) > AP_WIDTH) continue;
      const found = extra ? correct(extraDeep ? trackKnown(extra) : insertKnown(extra), extra.known, tries)
        : pass === TRACK_LLR ? correctTracked(tries, from) : correct(llr[pass], null, extraDeep && pass === 0 ? NO_OSD : tries);
      const result = found && accept(found, signal, extra, false, noise, context);
      if (result === TOO_WEAK) return {failed: 0};
      if (result) return result;
    }
    // the tracker has told that there is a signal; without it, enough sync symbols have to be right
    const again = depth !== DEPTH_FAST && (extraDeep ? sets.length > 0 : good >= SYNC_SECOND_TRY);
    const tried = apriori ? 0 : FAILED;
    if (!again) return {failed: tried};
    let uneven = null;
    if (extraDeep) {
      uneven = unevenNoise();
      const result = tryWithInterference([{hit: true}, {uneven}], signal, noise, tries, from, context);
      if (result) return result;
      savedPower.set(tonePower); savedR.set(ampR$2); savedI.set(ampI$2);
    }
    const result = secondTry(spectrum, start, freq, noise, tries, from, context);
    if (result) return result;
    if (extraDeep && !kept) {
      tonePower.set(savedPower); ampR$2.set(savedR); ampI$2.set(savedI);       // as it was before the second tries
      kept = tryWithInterference([{hit: true, uneven}], signal, noise, tries, from, context) ?? kept;
    }
    return kept ? {...kept, extra: true, tried} : {failed: tried};
  }

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // band.js -- the spectrum of the whole recording, 1/16 Hz per bin, and what changes in it
  // from pass to pass.
  //
  // Between passes only the signals just decoded are subtracted. Most candidates are far from
  // them in frequency, so the next pass would demodulate the same data and fail in the same
  // way. A candidate that failed is skipped if the changes since then, within the band it is
  // demodulated from, add up to less than 1e-8 of the energy of that band. Beyond depth 2 every stage subtracts all signals anew and
  // in another way, which changes every band a little, so there the limit is higher.

  const HALF$1 = BAND_FFT/2;

  class Band {
    #fft = new FFT(HALF$1);
    #turnR = new Float64Array(BAND_MAX_BIN); #turnI = new Float64Array(BAND_MAX_BIN);
    #energy; #changes; #failures;
    #low = 0; #high = 0;                     // bins

    /** the limit of this stage */
    reuse = REUSE_CHANGE;

    constructor() {
      this.spectrum = {re: new Float64Array(BAND_MAX_BIN), im: new Float64Array(BAND_MAX_BIN)};
      this.previous = {re: new Float64Array(BAND_MAX_BIN), im: new Float64Array(BAND_MAX_BIN)};
      for (let k = 0; k < BAND_MAX_BIN; k++) {
        this.#turnR[k] = Math.cos(TWO_PI$3*k/BAND_FFT);
        this.#turnI[k] = -Math.sin(TWO_PI$3*k/BAND_FFT);
      }
      this.reset();
    }

    /** forgets the earlier passes */
    reset() {
      this.#changes = [];                    // for each pass: running sum over blocks of the energy of the change
      this.#failures = new Map();
    }

    /** number of passes since the last reset */
    get passes() { return this.#changes.length; }

    /** the spectrum of audio[at ...] between two frequencies in Hz, for a new pass */
    update(audio, at, lowHz, highHz) {
      const align = bin => Math.ceil(bin/BAND_ALIGN)*BAND_ALIGN, perHz = BAND_FFT/SAMPLE_RATE$1;
      const low = Math.max(align((lowHz - BAND_MARGIN_LOW)*perHz - BAND_ALIGN + 1), BAND_ALIGN);
      const high = Math.min(align((highHz + BAND_MARGIN_HIGH)*perHz), BAND_MAX_BIN);
      if (low !== this.#low || high !== this.#high) this.reset();
      this.#low = low;
      this.#high = high;

      const fft = this.#fft, turnR = this.#turnR, turnI = this.#turnI, now = this.previous, old = this.spectrum;
      for (let i = 0, j = at; j < at + SLOT_SAMPLES$1; i++, j += 2) { fft.inR[i] = audio[j]; fft.inI[i] = audio[j + 1]; }
      fft.run(SLOT_SAMPLES$1/2);
      const zr = fft.outR, zi = fft.outI, re = now.re, im = now.im, oldRe = old.re, oldIm = old.im;
      const energy = new Float64Array(BAND_BLOCKS + 1), change = new Float64Array(BAND_BLOCKS + 1);
      let e = 0, d = 0;
      for (let k = low; k < high; k++) {     // as in PowerSpectrum
        const ar = zr[k], ai = zi[k], br = zr[HALF$1 - k], bi = zi[HALF$1 - k];
        const er = ar + br, ei = ai - bi, dr = ai + bi, di = br - ar, c = turnR[k], s = turnI[k];
        const x = 0.5*(er + c*dr - s*di), y = 0.5*(ei + c*di + s*dr), p = x - oldRe[k], q = y - oldIm[k];
        re[k] = x; im[k] = y;
        e += x*x + y*y;
        d += p*p + q*q;
        if (k % BAND_BLOCK === BAND_BLOCK - 1) { const b = (k + 1)/BAND_BLOCK; energy[b] = e; change[b] = d; }
      }
      energy.fill(e, high/BAND_BLOCK);
      change.fill(d, high/BAND_BLOCK);
      this.spectrum = now;
      this.previous = old;
      this.#energy = energy;
      this.#changes.push(change);
    }

    /** remembers that a candidate failed in the current pass; method: what it was tried with, how: FAILED_SYNC or FAILED */
    recordFailure({freq, time}, method, how) {
      const key = `${freq} ${time}`, list = this.#failures.get(key) ?? [];
      list.push({pass: this.passes - 1, method, how});
      this.#failures.set(key, list);
    }

    /** has the candidate failed before, and has its band not changed since? apriori: known bits will be tried, which may
     * succeed where nothing else did */
    wouldFail({freq, time}, method, apriori) {
      const low = Math.max(Math.trunc(freq - FREQ_SEARCH - BAND_BELOW$1*BAUD$1) - 1, 0);
      const high = Math.min(Math.trunc(freq + FREQ_SEARCH + BAND_ABOVE$1*BAUD$1) + 2, BAND_BLOCKS);
      return (this.#failures.get(`${freq} ${time}`) ?? []).some(failure => {
        if (failure.how !== FAILED_SYNC && (apriori || failure.method !== method)) return false;
        let moved = 0;                       // amplitudes add up at worst
        for (const change of this.#changes.slice(failure.pass + 1)) moved += Math.sqrt(change[high] - change[low]);
        return moved*moved <= this.reuse*(this.#energy[high] - this.#energy[low]);
      });
    }
  }

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // expected.js -- is one of the messages that are expected from a station there? See memory.js.
  //
  // With a text all 79 tones are known, so the amplitudes of these tones can be added over several symbols: over 1, 2, 4 and 8, as
  // nobody knows how fast the channel changes. How much of that is chance is measured at the same place with random
  // messages, which gives the result in standard deviations. All 58 data symbols have to be clear enough, and the last 29 of them
  // alone, too. Those are only parity and checksum, so they are different for each text: a station that sends another text to
  // the same partner, whose first half is nearly the same, does not pass.

  const {COSTAS, COSTAS_ARRAYS, COSTAS_LEN, COSTAS_STEP, DATA_SYMBOLS, DOWN_RATE, MEMORY_CAP, MEMORY_CHANCE, MEMORY_CHANCE_COARSE, MEMORY_COARSE, MEMORY_DF, MEMORY_DT,
    MEMORY_GROUPS, MEMORY_HZ, SYMBOLS: SYMBOLS$1, TONES: TONES$1} = C;
  const HALF = DATA_SYMBOLS/2;               // data symbols between two Costas arrays
  const FIRST$2 = COSTAS_LEN, SECOND = COSTAS_STEP + COSTAS_LEN;               // where they begin

  /** the tones of the random messages */
  const chance = new Uint8Array(MEMORY_CHANCE*SYMBOLS$1);
  {
    let v = MEMORY_SEED;
    for (let c = 0; c < MEMORY_CHANCE; c++) {
      const bits = new Uint8Array(MSG_BITS);
      for (let i = 0; i < MSG_BITS; i++) { v = Math.imul(v, RANDOM_FACTOR) + RANDOM_STEP >>> 0; bits[i] = v >>> 16 & 1; }
      chance.set(tonesOf(bits), c*SYMBOLS$1);
    }
  }

  const ampR$1 = new Float64Array(SYMBOLS$1*TONES$1), ampI$1 = new Float64Array(SYMBOLS$1*TONES$1);      // of all tones, divided by the noise
  const r = new Float64Array(HALF), q = new Float64Array(HALF);
  const one = new Float64Array(MEMORY_GROUPS), two = new Float64Array(MEMORY_GROUPS), sync = new Float64Array(MEMORY_GROUPS);

  /** Adds to out the power of the sums over groups of 1, 2, 4 and 8 of the first n values in r and q. Overwrites them. */
  function groupPowers(n, out) {
    let groups = n, last = 1;                // the last group has the symbols that are left
    for (let g = 0, size = 1; g < MEMORY_GROUPS; g++, size *= 2) {
      let sum = 0;
      const share = 1/size, end = groups - 1;
      for (let k = 0; k < end; k++) {
        const p = (r[k]*r[k] + q[k]*q[k])*share;
        sum += p < MEMORY_CAP ? p : MEMORY_CAP;
      }
      const p = (r[end]*r[end] + q[end]*q[end])/last;
      out[g] += sum + (p < MEMORY_CAP ? p : MEMORY_CAP);
      const half = groups + 1 >> 1, pairs = groups >> 1;
      for (let k = 0; k < pairs; k++) { r[k] = r[2*k] + r[2*k + 1]; q[k] = q[2*k] + q[2*k + 1]; }
      if (pairs < half) { r[pairs] = r[2*pairs]; q[pairs] = q[2*pairs]; }
      groups = half;
      last = n - (groups - 1)*2*size;
    }
  }
  /** the same for the n symbols from symbol first on, if the tones of the message in list at `at` are sent */
  function partOf(list, at, first, n, out) {
    for (let k = 0, s = first; k < n; k++, s++) { const i = s*TONES$1 + list[at + s]; r[k] = ampR$1[i]; q[k] = ampI$1[i]; }
    groupPowers(n, out);
  }

  let room = 0, all, half, total, bestDf, bestDt;            // of each text and size of the groups

  /** Finds the best place for each of the texts and of the first `chances` random messages behind them, near freq and start. Returns how far
   * each text is above those: {all, half} */
  function compare(spectrum, {freq, tones}, start, noise, chances, step) {
    const texts = tones.length/SYMBOLS$1, count = texts + chances, size = count*MEMORY_GROUPS;
    if (size > room) {
      room = size;
      all = new Float64Array(size); half = new Float64Array(size); total = new Float64Array(size);
      bestDf = new Int8Array(size); bestDt = new Int8Array(size);
    }
    total.fill(-1, 0, size);
    for (let df = -MEMORY_DF; df <= MEMORY_DF; df += step) {
      downsample(spectrum, freq + df*MEMORY_HZ);
      for (let dt = -MEMORY_DT; dt <= MEMORY_DT; dt += step) {
        toneAmplitudes(start + dt, noise, ampR$1, ampI$1);
        sync.fill(0);
        for (let a = 0; a < COSTAS_ARRAYS; a++) partOf(chance, 0, a*COSTAS_STEP, COSTAS_LEN, sync);
        for (let i = 0; i < count; i++) {
          const list = i < texts ? tones : chance, at = (i < texts ? i : i - texts)*SYMBOLS$1;
          for (let g = 0; g < MEMORY_GROUPS; g++) one[g] = two[g] = 0;
          partOf(list, at, FIRST$2, HALF, one);
          partOf(list, at, SECOND, HALF, two);
          for (let g = 0, o = i*MEMORY_GROUPS; g < MEMORY_GROUPS; g++, o++) {
            const data = one[g] + two[g];
            if (data + sync[g] > total[o]) { total[o] = data + sync[g]; all[o] = data; half[o] = two[g]; bestDf[o] = df; bestDt[o] = dt; }
          }
        }
      }
    }
    return {all: aboveChance(all, texts, chances), half: aboveChance(half, texts, chances)};
  }

  /** in standard deviations of the random messages: for each size of the groups, then for the sum over them */
  function aboveChance(values, texts, chances) {
    const count = texts + chances, sums = new Float64Array(count);
    for (let g = 0; g < MEMORY_GROUPS; g++) {
      let sum = 0, squares = 0;
      for (let i = texts; i < count; i++) { const v = values[i*MEMORY_GROUPS + g]; sum += v; squares += v*v; }
      const mean = sum/chances, spread = Math.sqrt(Math.max(squares/chances - mean*mean, 0)) + MEMORY_SPREAD_MIN;
      for (let i = 0; i < count; i++) sums[i] += (values[i*MEMORY_GROUPS + g] - mean)/spread;
    }
    let squares = 0;
    for (let i = texts; i < count; i++) squares += sums[i]*sums[i];
    const spread = Math.sqrt(squares/chances) || 1;
    return sums.subarray(0, texts).map(v => v/spread);
  }

  const largest = values => values.reduce((best, v, i) => v > values[best] ? i : best, 0);

  /** power of the message, and the share of its data symbols whose strongest tone is the right one */
  function describe(spectrum, tones, freq, start, noise) {
    let power = 0, right = 0;
    downsample(spectrum, freq);
    const level = toneAmplitudes(start, noise, ampR$1, ampI$1);
    for (let k = 0; k < SYMBOLS$1; k++) {
      const o = k*TONES$1, tone = tones[k], strength = t => ampR$1[o + t]*ampR$1[o + t] + ampI$1[o + t]*ampI$1[o + t];
      let best = 0;
      for (let t = 1; t < TONES$1; t++) if (strength(t) > strength(best)) best = t;
      if (k % COSTAS_STEP >= COSTAS.length && best === tone) right++;
      power += strength(tone)*level[o + tone];
    }
    return {power, match: right/DATA_SYMBOLS};
  }

  /** Looks for the clearest of the texts of a place, see Memory.placesFor(). Returns null, or {index, freq, time, clear, match, power}: number of the text, where it
   * is, how far above chance it is in standard deviations, share of the symbols that fit, and the power of the signal */
  function findExpected(spectrum, place) {
    const {freq, time, tones, strict} = place, start = Math.floor(time*DOWN_RATE + 1.5);
    downsample(spectrum, freq - MEMORY_DF*MEMORY_HZ);
    const noise = bandNoise(), quick = compare(spectrum, place, start, noise, MEMORY_CHANCE_COARSE, MEMORY_COARSE).all;
    if (!(quick[largest(quick)] > MEMORY_LEAST_COARSE)) return null;
    const clear = compare(spectrum, place, start, noise, MEMORY_CHANCE, 1), index = largest(clear.all), isStrict = strict[index] === 1;
    if (!(clear.all[index] > (isStrict ? MEMORY_LEAST_STRICT : MEMORY_LEAST))) return null;
    if (!(clear.half[index] > (isStrict ? MEMORY_LEAST_STRICT_HALF : MEMORY_LEAST_HALF))) return null;
    const o = index*MEMORY_GROUPS + MEMORY_GROUPS/2, foundFreq = freq + bestDf[o]*MEMORY_HZ, dt = bestDt[o];
    return {index, freq: foundFreq, time: time + dt/DOWN_RATE, clear: clear.all[index],
      ...describe(spectrum, tones.subarray(index*SYMBOLS$1, (index + 1)*SYMBOLS$1), foundFreq, start + dt, noise)};
  }

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // helper.js -- decode the candidates of a pass: here, or in a worker for a ParallelDecoder.
  //
  // Messages to a worker:   {id, spectrum, context}     what all candidates of pass id need
  //                         {id, first, list}           some of them, the first one is number first
  // It answers the second:  {id, first, results}

  /** list: the candidates, see decodeCandidate; or with context.expected places where a message is expected, see findExpected */
  const decodeCandidates = (spectrum, list, context) => list.map(item => context.expected ? findExpected(spectrum, item) : decodeCandidate(spectrum, item, context));

  /** Makes this worker a helper of a ParallelDecoder. port: self in a browser, parentPort in Node.js */
  function startHelper(port) {
    const calls = new Callsigns();           // empty: what a message is does not depend on the callsigns, only its text
    let pass = null;
    port.onmessage = ({data: {id, spectrum, context, first, list}}) => {
      if (spectrum) pass = {spectrum, context: {...context, calls}};
      else port.postMessage({id, first, results: decodeCandidates(pass.spectrum, list, pass.context)});
    };
  }

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // baseline.js -- the noise level at each frequency: a smooth curve through the quietest
  // bins of the spectrum. It cannot follow the edges of a receiver's filter, where it is much too high or too low, so there is a second one:
  // the mean of the quietest bins in the middle of each part of the band, and straight lines between.

  /** The curve of BASE_TERMS terms that lies closest to the points (x[i], y[i]) by least
   * squares, at first, first + 1, ... (count values).
   *
   * It is a sum of polynomials p0, p1, ... that are orthogonal over the points: the sum of
   * pj*pk is 0 for j != k. So the share of each one is found by itself, and no system of
   * equations has to be solved. Each polynomial follows from the two before it:
   *
   *     p0 = 1      p(j+1) = (x - centre)*pj - ratio*p(j-1)
   *
   *     centre = sum(x*pj*pj)/sum(pj*pj)      ratio = sum(pj*pj)/sum(p(j-1)*p(j-1))
   *
   * x is scaled to about -1 ... 1. If the points allow fewer terms, the curve has fewer. */
  function fitCurve(x, y, first, count) {
    const n = x.length, scale = 2/Math.max(count, 2), curve = new Float64Array(count), rest = Float64Array.from(y);
    let p = new Float64Array(n).fill(1), pBefore = new Float64Array(n);
    let c = new Float64Array(count).fill(1), cBefore = new Float64Array(count);
    let powerBefore = 1;
    for (let term = 0; term < BASE_TERMS && term < n; term++) {
      let power = 0, moment = 0, match = 0;
      for (let i = 0; i < n; i++) {
        const square = p[i]*p[i];
        power += square;
        moment += square*x[i]*scale;
        match += p[i]*rest[i];
      }
      if (power <= n*FIT_MIN_POWER) break;   // pj is 0 at every point
      const share = match/power, centre = moment/power, ratio = term ? power/powerBefore : 0;
      for (let i = 0; i < n; i++) {
        rest[i] -= share*p[i];
        pBefore[i] = (x[i]*scale - centre)*p[i] - ratio*pBefore[i];
      }
      for (let i = 0; i < count; i++) {
        curve[i] += share*c[i];
        cBefore[i] = ((first + i)*scale - centre)*c[i] - ratio*cBefore[i];
      }
      [p, pBefore] = [pBefore, p];
      [c, cBefore] = [cBefore, c];
      powerBefore = power;
    }
    return curve;
  }

  /** the value at a percentile; values: a typed array, which is not changed */
  function percentile(values, percent) {
    if (!values.length) return 0;
    const rank = Math.round(values.length*percent/PERCENT);
    return values.slice().sort()[Math.min(Math.max(rank, 1), values.length) - 1];
  }

  /** noise level in dB of the bins low ... high of a power spectrum, as {curve, parts}; power[0] is bin 1 */
  function noiseBaseline(power, low, high) {
    const db = new Float32Array(high - low + 1);
    for (let i = 0; i < db.length; i++) db[i] = DB_PER_BEL*Math.log10(power[low + i - 1]);
    const length = Math.floor(db.length/BASE_SEGMENTS), x = [], y = [], levels = [];
    for (let s = 0; s < BASE_SEGMENTS; s++) {
      const segment = db.subarray(s*length, (s + 1)*length), level = percentile(segment, BASE_PERCENTILE);
      let sum = 0, quiet = 0;
      for (let i = 0; i < length; i++) {
        if (!(segment[i] <= level)) continue;
        sum += segment[i]; quiet++;
        if (x.length === BASE_POINTS) continue;
        x.push(s*length + i);
        y.push(segment[i]);
      }
      levels.push(quiet ? sum/quiet : level);
    }
    const middle = db.length >> 1;
    const curve = fitCurve(x.map(v => v - middle), y, -middle, db.length);
    const parts = curve.map((_, i) => {
      const at = length ? Math.min(Math.max(i/length - 0.5, 0), BASE_SEGMENTS - 1) : 0, s = Math.min(Math.floor(at), BASE_SEGMENTS - 2);
      return levels[s] + (at - s)*(levels[s + 1] - levels[s]) + BASE_RAISE_DB;
    });
    return {curve: curve.map(v => v + BASE_RAISE_DB), parts};
  }

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // search.js -- everything a decoding pass derives from the audio as a whole: the noise
  // baseline, and the candidates, which are places in time and frequency that match the
  // Costas arrays of a signal.

  /** Nuttall window */
  function nuttallWindow(length) {
    return Float64Array.from({length}, (_, i) => NUTTALL.reduce((sum, a, k) => sum + a*Math.cos(k*TWO_PI$3*i/length), 0));
  }

  const LAGS = 2*SYNC_LAG_MAX + 1;
  const TOP_TONE = 2*(COSTAS_LEN$3 - 1);       // highest tone of a Costas array, in bins
  const ARRAY_STEP = SYMBOL_STEPS*COSTAS_STEP$3;            // spectra from one Costas array to the next
  // Spectra are kept by bin, one row per bin. The rows have zeros at both ends for lags
  // that run off the recording.
  const FIRST$1 = -SYNC_LAG_MAX + SYNC_LAG_START - 1;       // spectrum of the first symbol at the first lag
  const PAD = SYNC_PAD;                      // at least -FIRST
  const ROW = PAD + SYNC_SPECTRA + SYNC_PAD_END;
  const TONE_SPAN = SYMBOL_STEPS*COSTAS_LEN$3;

  class Search {
    #spectrum = new PowerSpectrum(SPEC_FFT$1);
    #window = nuttallWindow(SPEC_FFT$1);
    #rows = new Float32Array((SPEC_BINS$1 + TOP_TONE + 1)*ROW);
    #line = new Float32Array(SPEC_BINS$1);
    #tones = new Float64Array(ROW + TONE_SPAN);
    #pairs = new Float64Array(ROW + TONE_SPAN);

    constructor() {
      const sum = this.#window.reduce((a, b) => a + b, 0);
      for (let i = 0; i < SPEC_FFT$1; i++) this.#window[i] *= 2*SYMBOL_SAMPLES$1/WINDOW_SCALE/sum;
    }

    /** noise level in dB of the bins low ... high, see noiseBaseline; audio starts at audio[at] */
    baseline(audio, at, low, high) {
      const sum = new Float64Array(SPEC_BINS$1), line = this.#line;
      for (let j = 0; j < BASE_SPECTRA; j++) {
        this.#spectrum.run(audio, at + j*SPEC_BINS$1, SPEC_FFT$1, this.#window, line, 0, SPEC_BINS$1, 1);
        for (let i = 0; i < SPEC_BINS$1; i++) sum[i] += line[i];
      }
      return noiseBaseline(sum, low, high);
    }

    /** spectra of the bins from low on, at steps of 1/4 symbol */
    #spectra(audio, at, low, count) {
      const rows = this.#rows, line = this.#line, last = Math.min(low + count - 1, SPEC_BINS$1);
      if (low + count - 1 > last) rows.fill(0, (last - low + 1)*ROW, count*ROW);
      for (let m = 0; m < SYNC_SPECTRA; m++) {
        this.#spectrum.run(audio, at + m*SPEC_STEP$1, SYMBOL_SAMPLES$1, null, line, 0, last, SPEC_SCALE);
        for (let i = low - 1, o = PAD + m; i < last; i++, o += ROW) rows[o] = line[i];
      }
    }

    /** For each bin the best match with the Costas arrays, near the nominal time and
     * anywhere, and its lag. The match is the power of the 21 sync tones relative to the
     * mean of the other tones; the first array may be missing. */
    #match(audio, at, low, count) {
      this.#spectra(audio, at, low, count + TOP_TONE);
      const s = this.#rows, tones = this.#tones, pairs = this.#pairs, others = COSTAS_LEN$3 - 1;
      const near = new Float64Array(count), any = new Float64Array(count), nearLag = new Int32Array(count), anyLag = new Int32Array(count);
      // where the 7 tones are, relative to the first bin and spectrum
      const [o0, o1, o2, o3, o4, o5, o6] = COSTAS$3.map((tone, n) => 2*tone*ROW + SYMBOL_STEPS*n);
      const n2 = 2*SYMBOL_STEPS, n4 = 4*SYMBOL_STEPS, n6 = 6*SYMBOL_STEPS;        // 2, 4 and 6 symbols
      const r1 = 2*ROW, r2 = 4*ROW, r3 = 6*ROW, r4 = 8*ROW, r5 = 10*ROW, r6 = 12*ROW;
      for (let i = 0; i < count; i++) {
        const row = i*ROW;
        for (let m = 0; m < ROW; m++) {      // the 7 tones together, and two symbols of them
          const a = row + m;
          tones[m] = s[a] + s[a + r1] + s[a + r2] + s[a + r3] + s[a + r4] + s[a + r5] + s[a + r6];
        }
        for (let m = 0; m < ROW; m++) pairs[m] = tones[m] + tones[m + SYMBOL_STEPS];
        let best = 0, bestLag = 0, best2 = 0, bestLag2 = 0;
        for (let j = 0; j < LAGS; j++) {
          const a = PAD + FIRST$1 + j, b = a + ARRAY_STEP, c = b + ARRAY_STEP, p = row + a, q = row + b, r = row + c;
          const first = s[p + o0] + s[p + o1] + s[p + o2] + s[p + o3] + s[p + o4] + s[p + o5] + s[p + o6];
          const rest = s[q + o0] + s[q + o1] + s[q + o2] + s[q + o3] + s[q + o4] + s[q + o5] + s[q + o6]
            + s[r + o0] + s[r + o1] + s[r + o2] + s[r + o3] + s[r + o4] + s[r + o5] + s[r + o6];
          const allFirst = pairs[a] + pairs[a + n2] + pairs[a + n4] + tones[a + n6];
          const allRest = pairs[b] + pairs[b + n2] + pairs[b + n4] + tones[b + n6]
            + pairs[c] + pairs[c + n2] + pairs[c + n4] + tones[c + n6];
          const all3 = first + rest, three = all3*others/(allFirst + allRest - all3), two = rest*others/(allRest - rest);
          const v = three > two ? three : two, lag = j - SYNC_LAG_MAX;
          if (j === 0 || v > best2) { best2 = v; bestLag2 = lag; }
          if (lag === -SYNC_LAG_NEAR || (lag > -SYNC_LAG_NEAR && lag <= SYNC_LAG_NEAR && v > best)) { best = v; bestLag = lag; }
        }
        near[i] = best; nearLag[i] = bestLag; any[i] = best2; anyLag[i] = bestLag2;
      }
      return {near, nearLag, any, anyLag};
    }

    /** The candidates {freq, time, sync} between two bins, the most promising first, and the
     * match of each bin. qso: this frequency is tried first. */
    candidates(audio, at, low, high, threshold, qso) {
      const count = high - low + 1, rank = Math.round(SYNC_PERCENTILE*count);
      const {near, nearLag, any, anyLag} = this.#match(audio, at, low, count);
      const level = near.slice().sort()[rank - 1], level2 = any.slice().sort()[rank - 1];
      for (let i = 0; i < count; i++) { near[i] /= level; any[i] /= level2; }

      // strongest bins first: the best lag near the nominal time, and the best anywhere if
      // that is another one. All bins count: a strong signal that starts at another time can
      // have one of the lowest values near the nominal one. Times are in single precision, because neighbours in time are
      // exactly DUP_TIME apart: this way the same ones are dropped as in the C version.
      const found = [], step = Math.fround(SPEC_STEP$1/SAMPLE_RATE$1);
      const key = Float64Array.from(near, v => Number.isNaN(v) ? Infinity : v);
      const order = Array.from(key.keys()).sort((a, b) => key[a] - key[b] || a - b).reverse();
      const take = (i, sync, lag) => {
        if (sync >= threshold) found.push({freq: (low + i)*SPEC_DF$1, time: Math.fround((lag - 0.5)*step), sync});
      };
      for (const i of order) {
        take(i, near[i], nearLag[i]);
        if (anyLag[i] !== nearLag[i]) take(i, any[i], anyLag[i]);
      }
      // of two that are close to each other keep the stronger
      for (let i = 1; i < found.length; i++) {
        const a = found[i];
        for (let j = 0; j < i; j++) {
          const b = found[j];
          if (Math.abs(a.freq - b.freq) >= DUP_FREQ || Math.fround(Math.abs(a.time - b.time)) >= Math.fround(DUP_TIME)) continue;
          if (a.sync >= b.sync) b.sync = 0;
          else a.sync = 0;
        }
      }
      const isNear = c => Math.abs(c.freq - qso) <= QSO_NEAR, left = found.filter(c => c.sync >= threshold);
      const rest = left.filter(c => !isNear(c)).map((c, i) => [c, i]).sort(([a, i], [b, j]) => b.sync - a.sync || j - i).map(([c]) => c);
      return {candidates: [...left.filter(isNear), ...rest].slice(0, MAX_CANDIDATES), match: near};
    }
  }

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // subtract.js -- remove a decoded signal from the audio.
  //
  // The message gives the transmitted waveform, so the signal is c(t) a(t), with c the known
  // unit phasor and a the unknown amplitude and phase, which only change slowly. a is
  // estimated by low-pass filtering x(t) c*(t) with a cos^2 window of 4001 samples, and
  // 2 Re(a c) is subtracted.
  //
  // The filter passes a few Hz, so its output is computed at every 16th sample, with straight
  // lines between. With cos^2(pi j/N) = 1/2 + 1/2 cos(2 pi j/N) it is a combination of three
  // window sums (of y, y cos and y sin, y = x c*), and each comes from sums over blocks of 16
  // samples as the difference of two running totals.
  //
  // The second stage of extraDeep uses a longer window. It follows a changing amplitude less well, but leaves alone what a second
  // station only a few Hz away adds to it. subtractTogether, for the last stage, does better: it finds the amplitudes of stations that
  // overlap together.

  // Constants of this file are faster than imported ones, which V8 reads from memory each time.
  const {BAND_ABOVE, BAND_BELOW, BAUD, ERF_FRACTIONS, ERF_PRECISION, ERF_SERIES_END, FILTER_LEN, FILTER_LEN_LONG, GFSK_BT, PHASE_BLOCK, PULSE_FLAT,
    RAMP_FRACTION, SAMPLE_RATE, SIGNAL_SAMPLES, SLOT_SAMPLES, SUB_BLOCK, SUB_BLOCKS, SYMBOLS, SYMBOL_SAMPLES, TOGETHER_BLOCKS, TOGETHER_DAMP, TOGETHER_LEAST, TOGETHER_NEAR, TOGETHER_ROUNDS, TONES, TRIALS, TRIAL_FFT,
    TRIAL_STEP, TWO_PI, ZOOM, ZOOM_ORDER} = C;

  /** error function */
  function erf(x) {
    const z = Math.abs(x);
    let result;
    if (z < ERF_SERIES_END) {                // power series
      let term = z, sum = z;
      for (let n = 1; Math.abs(term) > ERF_PRECISION*sum; n++) {
        term *= -z*z/n;
        sum += term/(2*n + 1);
      }
      result = 2/Math.sqrt(Math.PI)*sum;
    } else {                                 // continued fraction
      let f = 0;
      for (let n = ERF_FRACTIONS; n > 0; n--) f = n/2/(z + f);
      result = 1 - Math.exp(-z*z)/((z + f)*Math.sqrt(Math.PI));
    }
    return x < 0 ? -result : result;
  }
  /** GFSK pulse shape, t in symbols from its middle */
  function gfskPulse(t) {
    const c = Math.PI*Math.sqrt(2/Math.LN2)*GFSK_BT;
    return 0.5*(erf(c*(t + 0.5)) - erf(c*(t - 0.5)));
  }

  // ---- the phasor of the transmission ----------------------------------------------------
  //
  // The phase of a symbol with tone n, after tone l and before tone r, is
  //     carrier + n*2 pi u/1920 + (l - n)*before(u) + (r - n)*after(u),   u = 0 ... 1919
  // before and after are integrals of the pulses of the two neighbours. They change only near
  // the ends of the symbol, so in between the phasor just rotates.

  const STEP = TWO_PI/SYMBOL_SAMPLES;
  const before = new Float64Array(SYMBOL_SAMPLES + 1), after = new Float64Array(SYMBOL_SAMPLES + 1);
  for (let u = 0; u < SYMBOL_SAMPLES; u++) {
    before[u + 1] = before[u] + STEP*gfskPulse((u + 1)/SYMBOL_SAMPLES + 0.5);
    after[u + 1] = after[u] + STEP*gfskPulse((u + 1)/SYMBOL_SAMPLES - 1.5);
  }
  const BEFORE_END = before[SYMBOL_SAMPLES], AFTER_END = after[SYMBOL_SAMPLES];
  let edge = 0;                              // samples at each end where they change
  while (BEFORE_END - before[edge] > PULSE_FLAT || after[SYMBOL_SAMPLES - edge] > PULSE_FLAT) edge += PHASE_BLOCK;

  const DIFFS = 2*TONES - 1;                 // differences of two tones: -7 ... 7
  const headR = new Float64Array(DIFFS*edge), headI = new Float64Array(DIFFS*edge);
  const tailR = new Float64Array(DIFFS*edge), tailI = new Float64Array(DIFFS*edge);
  for (let d = 0; d < DIFFS; d++) {
    const diff = d - TONES + 1;
    for (let u = 0; u < edge; u++) {
      const a = diff*(before[u] - BEFORE_END), b = diff*after[SYMBOL_SAMPLES - edge + u];
      headR[d*edge + u] = Math.cos(a); headI[d*edge + u] = Math.sin(a);
      tailR[d*edge + u] = Math.cos(b); tailI[d*edge + u] = Math.sin(b);
    }
  }
  const RAMP = SYMBOL_SAMPLES/RAMP_FRACTION;
  const ramp = Float64Array.from({length: RAMP}, (_, i) => (1 - Math.cos(TWO_PI*i/(2*RAMP)))/2);

  const phasorR = new Float32Array(SIGNAL_SAMPLES), phasorI = new Float32Array(SIGNAL_SAMPLES);
  const turnR = new Float64Array(PHASE_BLOCK), turnI = new Float64Array(PHASE_BLOCK);

  function rotate(at, length, tableR, tableI, from) {
    for (let i = at, k = from; k < from + length; i++, k++) {
      const r = phasorR[i], q = phasorI[i], c = tableR[k], s = tableI[k];
      phasorR[i] = r*c - q*s;
      phasorI[i] = r*s + q*c;
    }
  }
  /** fills phasorR and phasorI for a transmission */
  function makePhasor(tones, freq) {
    let phase = 0;
    for (let n = 0; n < SYMBOLS; n++) {
      const tone = tones[n], left = tones[Math.max(n - 1, 0)] - tone, right = tones[Math.min(n + 1, SYMBOLS - 1)] - tone;
      const speed = TWO_PI*freq/SAMPLE_RATE + tone*STEP, at = n*SYMBOL_SAMPLES;
      // the constant phase after the first edge is put in from the start
      let r = Math.cos(phase + left*BEFORE_END), q = Math.sin(phase + left*BEFORE_END);
      const jumpR = Math.cos(speed*PHASE_BLOCK), jumpI = Math.sin(speed*PHASE_BLOCK);
      for (let t = 0; t < PHASE_BLOCK; t++) { turnR[t] = Math.cos(speed*t); turnI[t] = Math.sin(speed*t); }
      for (let b = at; b < at + SYMBOL_SAMPLES; b += PHASE_BLOCK) {
        for (let t = 0; t < PHASE_BLOCK; t++) {
          phasorR[b + t] = r*turnR[t] - q*turnI[t];
          phasorI[b + t] = r*turnI[t] + q*turnR[t];
        }
        const t = r*jumpR - q*jumpI;
        q = r*jumpI + q*jumpR;
        r = t;
      }
      if (left) rotate(at, edge, headR, headI, (left + TONES - 1)*edge);
      if (right) rotate(at + SYMBOL_SAMPLES - edge, edge, tailR, tailI, (right + TONES - 1)*edge);
      phase = (phase + speed*SYMBOL_SAMPLES + left*BEFORE_END + right*AFTER_END) % TWO_PI;
    }
    for (let i = 0, j = SIGNAL_SAMPLES - RAMP; i < RAMP; i++, j++) {
      phasorR[i] *= ramp[i]; phasorI[i] *= ramp[i];
      phasorR[j] *= 1 - ramp[i]; phasorI[j] *= 1 - ramp[i];
    }
  }

  // ---- the filter --------------------------------------------------------------------------

  /** A filter with a window of length + 1 samples: a turn over the window for the first half of a block, seen from its
   * middle, for the middle of each block and for its edge, the sum of the window, and the gain at the q-th block edge from the start and the end, where part of the window hangs over it. */
  function makeFilter(length) {
    const blocks = length/SUB_BLOCK, sum = length/2;
    const table = (size, f, angle) => Float64Array.from({length: size}, (_, i) => f(TWO_PI*angle(i)/length));
    const inBlock = i => i - SUB_BLOCK/2 + 0.5, atEdge = b => b*SUB_BLOCK, atMiddle = b => b*SUB_BLOCK + SUB_BLOCK/2 - 0.5;
    const endGain = last => {
      const gains = new Float64Array(blocks/2 + 1);
      let over = 0, j = length/2;
      for (let q = blocks/2; q >= 0; q--) {
        for (; j >= q*SUB_BLOCK - last; j--) over += Math.cos(Math.PI*j/length)**2;
        gains[q] = 1/(1 - over/sum);
      }
      return gains;
    };
    return {blocks, sum, blockC: table(SUB_BLOCK/2, Math.cos, inBlock), blockS: table(SUB_BLOCK/2, Math.sin, inBlock),
      middleC: table(blocks, Math.cos, atMiddle), middleS: table(blocks, Math.sin, atMiddle),
      turnC: table(blocks, Math.cos, atEdge), turnS: table(blocks, Math.sin, atEdge), startGain: endGain(0), stopGain: endGain(1)};
  }
  const normalFilter = makeFilter(FILTER_LEN), longFilter = makeFilter(FILTER_LEN_LONG);

  const SUMS = 6;                            // sums of y, y cos and y sin, real and imaginary parts
  const totals = new Float64Array(SUMS*(SUB_BLOCKS + 1));
  const ampR = new Float64Array(SUB_BLOCKS + 1), ampI = new Float64Array(SUB_BLOCKS + 1);

  /** the amplitude of the signal at the block edges, if it starts at audio[at] */
  function amplitude(audio, at, {blocks, sum, blockC, blockS, middleC, middleS, turnC, turnS, startGain, stopGain}) {
    const half = blocks/2;
    for (let b = 0, o = 0, n = 0; b < SUB_BLOCKS; b++, o += SUMS) {
      let yr = 0, yi = 0, cr = 0, ci = 0, sr = 0, si = 0;
      for (let t = 0, i = b*SUB_BLOCK, j = i + SUB_BLOCK - 1; t < SUB_BLOCK/2; t++, i++, j--) {
        const x = audio[at + i], z = audio[at + j], r = x*phasorR[i], q = x*phasorI[i], u = z*phasorR[j], v = z*phasorI[j];
        const c = blockC[t], s = blockS[t], pr = r + u, pi = q + v;           // the same cosine, opposite sines
        yr += pr; yi -= pi; cr += pr*c; ci -= pi*c; sr += (r - u)*s; si += (v - q)*s;
      }
      const c = middleC[n], s = middleS[n];
      if (++n === blocks) n = 0;
      totals[o + 6] = totals[o] + yr; totals[o + 7] = totals[o + 1] + yi;
      totals[o + 8] = totals[o + 2] + c*cr - s*sr; totals[o + 9] = totals[o + 3] + c*ci - s*si;
      totals[o + 10] = totals[o + 4] + c*sr + s*cr; totals[o + 11] = totals[o + 5] + c*si + s*ci;
    }
    for (let q = 0; q <= SUB_BLOCKS; q++) {  // the window covers the blocks q - half ... q + half - 1
      const a = SUMS*Math.max(q - half, 0), b = SUMS*Math.min(q + half, SUB_BLOCKS), c = turnC[q % blocks], s = turnS[q % blocks];
      let gain = 0.5/sum;
      if (q <= half) gain *= startGain[q];
      if (SUB_BLOCKS - q <= half) gain *= stopGain[SUB_BLOCKS - q];
      ampR[q] = gain*(totals[b] - totals[a] + c*(totals[b + 2] - totals[a + 2]) + s*(totals[b + 4] - totals[a + 4]));
      ampI[q] = gain*(totals[b + 1] - totals[a + 1] + c*(totals[b + 3] - totals[a + 3]) + s*(totals[b + 5] - totals[a + 5]));
    }
  }

  /** out[to + i] = audio[at + i] without the signal. Samples from first to last (not
   * included) of audio are in the recording; the others stay as they are. */
  function removeFrom(audio, at, out, to, first, last) {
    for (let b = 0; b < SUB_BLOCKS; b++) {
      const r0 = ampR[b], q0 = ampI[b], dr = ampR[b + 1] - r0, dq = ampI[b + 1] - q0, start = b*SUB_BLOCK;
      const from = Math.max(start, first - at), end = Math.min(start + SUB_BLOCK, last - at);
      const stepR = 2*dr/SUB_BLOCK, stepI = 2*dq/SUB_BLOCK;
      let r = 2*r0 + stepR*(from - start), q = 2*q0 + stepI*(from - start);
      for (let i = from; i < end; i++) {
        out[to + i] = audio[at + i] - (r*phasorR[i] - q*phasorI[i]);
        r += stepR;
        q += stepI;
      }
    }
  }

  // ---- the start time ------------------------------------------------------------------------

  let trialFft = null;
  const rest = new Float32Array(SLOT_SAMPLES + 2);

  // The band of a signal, about 1000 of the 90000 bins, is cut out by a filter whose output is needed only at every 15th sample, and that is
  // transformed. The filter is a sum of 15 samples, 3 times over. It is 0 in the middle of each band that lands on the wanted one, and in all of
  // them below 1e-4; what it does to the wanted one is known and undone.
  const ZOOM_TAPS = ZOOM_ORDER*(ZOOM - 1) + 1, ZOOM_LEN = SLOT_SAMPLES/ZOOM, ZOOM_BLOCKS = SIGNAL_SAMPLES/ZOOM;
  const zoomShape = new Float64Array(ZOOM_TAPS);
  zoomShape[0] = 1;
  for (let n = 0; n < ZOOM_ORDER; n++) {
    for (let i = ZOOM_TAPS - 1; i >= 0; i--) for (let k = 1; k < ZOOM && k <= i; k++) zoomShape[i] += zoomShape[i - k];
  }
  const zoomR = new Float64Array(ZOOM_ORDER*ZOOM), zoomI = new Float64Array(ZOOM_ORDER*ZOOM);
  // what undoes the filter at a distance from the middle of the band
  const zoomGain = Float64Array.from({length: Math.ceil((BAND_BELOW + BAND_ABOVE)*BAUD*SLOT_SAMPLES/SAMPLE_RATE/2) + 2}, (_, k) => {
    const a = Math.PI*k/SLOT_SAMPLES;
    return k ? (Math.sin(a)/Math.sin(ZOOM*a))**(2*ZOOM_ORDER) : ZOOM**(-2*ZOOM_ORDER);
  });
  let zoomFft = null;

  /** the power of rest between two bins */
  function bandPower(low, high) {
    const middle = Math.round((low + high)/2), fft = zoomFft ??= new FFT(ZOOM_LEN), xr = fft.inR, xi = fft.inI;
    for (let i = 0; i < ZOOM_TAPS; i++) {
      const a = TWO_PI*(middle*i % SLOT_SAMPLES)/SLOT_SAMPLES;
      zoomR[i] = zoomShape[i]*Math.cos(a);
      zoomI[i] = zoomShape[i]*Math.sin(a);
    }
    // each block of 15 samples goes into 3 sums
    let ar = 0, ai = 0, br = 0, bi = 0;
    for (let b = 0, i = 0; b < ZOOM_BLOCKS; b++) {
      let pr = 0, pi = 0, qr = 0, qi = 0, rr = 0, ri = 0;
      for (let k = ZOOM - 1; k >= 0; k--, i++) {
        const x = rest[i];
        pr += x*zoomR[k]; pi += x*zoomI[k];
        qr += x*zoomR[k + ZOOM]; qi += x*zoomI[k + ZOOM];
        rr += x*zoomR[k + 2*ZOOM]; ri += x*zoomI[k + 2*ZOOM];
      }
      xr[b] = ar + pr; xi[b] = ai + pi;
      ar = br + qr; ai = bi + qi;
      br = rr; bi = ri;
    }
    xr[ZOOM_BLOCKS] = ar; xi[ZOOM_BLOCKS] = ai;
    xr[ZOOM_BLOCKS + 1] = br; xi[ZOOM_BLOCKS + 1] = bi;
    fft.run(ZOOM_BLOCKS + 2);
    const zr = fft.outR, zi = fft.outI;
    let sum = 0;
    for (let k = low; k <= high; k++) {
      const at = k % ZOOM_LEN;
      sum += (zr[at]*zr[at] + zi[at]*zi[at])*zoomGain[k < middle ? middle - k : k - middle];
    }
    return sum;
  }

  /** Power that is left in the band of the signal if it is removed at audio[at].
   *
   * With fix, that is the power of the whole signal, as in WSJT-X. By default it is what the
   * original express8 measured: an FFT over the first 7.5 s only, read at twice the frequency
   * of the signal, and raw samples past the end of the FFT. */
  function powerLeft(audio, at, first, last, freq, fix) {
    amplitude(audio, at, normalFilter);
    // silence where the signal is outside the recording; after the signal it always is
    rest.fill(0, 0, Math.min(Math.max(first - at, 0), SIGNAL_SAMPLES));
    rest.fill(0, Math.min(Math.max(last - at, 0), SIGNAL_SAMPLES), SIGNAL_SAMPLES);
    removeFrom(audio, at, rest, 0, first, last);
    const df = Math.fround(SAMPLE_RATE/SLOT_SAMPLES);
    const low = Math.floor((freq - BAND_BELOW*BAUD)/df), high = Math.floor((freq + BAND_ABOVE*BAUD)/df);
    if (fix) return bandPower(low, high);
    const half = TRIAL_FFT, fft = trialFft ??= new FFT(half);
    for (let i = 0; i < half; i++) { fft.inR[i] = rest[2*i]; fft.inI[i] = rest[2*i + 1]; }
    fft.run();
    const zr = fft.outR, zi = fft.outI;
    let sum = 0;
    for (let i = low; i <= high; i++) {
      let re, im;
      if (i > half) { re = rest[2*i]; im = rest[2*i + 1]; }
      else {
        const a = i % half, b = (half - a) % half, c = Math.cos(Math.PI*i/half), s = -Math.sin(Math.PI*i/half);
        const dr = zi[a] + zi[b], di = zr[b] - zr[a];
        re = 0.5*(zr[a] + zr[b] + c*dr - s*di);
        im = 0.5*(zi[a] - zi[b] + c*di + s*dr);
      }
      sum += re*re + im*im;
    }
    return sum;
  }

  /** Removes a signal from audio[first ... last - 1].
   *   tones, freq, time: of the signal, time from the start of the recording
   *   refine: first find the start time that leaves the least power; fix: see powerLeft
   *   start: that start time if it is known already, as this function returned it
   *   long: use the longer filter
   * Returns the start time found, a place in audio, or null. */
  function subtractSignal(audio, first, last, {tones, freq, time}, {refine = false, fix = false, start = null, long = false} = {}) {
    // in single precision, so that it is the same sample as in the C version
    let at = first + Math.trunc(Math.fround(Math.fround(time)*SAMPLE_RATE) + 1) - 1;
    makePhasor(tones, freq);
    if (start !== null) at = start;
    else if (refine) {
      const [early, now, late] = Array.from({length: TRIALS}, (_, i) => powerLeft(audio, at + (i - 1)*TRIAL_STEP, first, last, freq, fix));
      const shift = -(late - early)/(2*(late + early - 2*now));           // the lowest point of a parabola
      if (!(Math.abs(shift) <= 1)) return null;
      at += Math.round(TRIAL_STEP*shift);
    }
    amplitude(audio, at, long ? longFilter : normalFilter);
    removeFrom(audio, at, audio, at, first, last);
    return at;
  }

  // ---- all signals at once -------------------------------------------------------------------
  //
  // With F the low-pass filter, F(x c_k*) is the amplitude a_k of signal k, but where signal l overlaps it that also has the
  // share a_l F(c_l c_k*) of the other one, which is known but for a_l:
  //
  //     F(x c_k*) = a_k + sum over l of a_l G_kl,     G_kl = F(c_l c_k*)
  //
  // At every point of time these are as many equations as unknown amplitudes. They are solved in rounds: each amplitude from the
  // newest values of the others (Gauss-Seidel). G is smooth and the phases of the signals differ slowly, so for G one sample of c in each
  // block is enough, and one point in TOGETHER_BLOCKS blocks.

  const SLOT_BLOCKS = SLOT_SAMPLES/SUB_BLOCK, POINT_SAMPLES = TOGETHER_BLOCKS*SUB_BLOCK, POINTS = Math.floor(SLOT_SAMPLES/POINT_SAMPLES) + 2;

  /** F(y) at the points, from y in the middle of the blocks from ... to - 1 of the recording; it is 0 in the others */
  function windowSums(yr, yi, from, to, outR, outI) {
    const {blocks, turnC, turnS} = normalFilter, half = blocks/2, hc = Math.cos(Math.PI/blocks), hs = Math.sin(Math.PI/blocks);
    let w0 = 0, w1 = 0, w2 = 0, w3 = 0, w4 = 0, w5 = 0;                    // sums of y, y cos, y sin over the blocks low ... high - 1
    for (let p = 0, at = 0, low = from, high = from; p < POINTS; p++, at += TOGETHER_BLOCKS) {
      const end = Math.min(at + half, to), start = Math.max(at - half, from);
      for (; high < end; high++) {
        const c = turnC[high % blocks], s = turnS[high % blocks], r = yr[high], q = yi[high];
        w0 += r; w1 += q; w2 += r*c; w3 += q*c; w4 += r*s; w5 += q*s;
      }
      for (; low < start && low < high; low++) {
        const c = turnC[low % blocks], s = turnS[low % blocks], r = yr[low], q = yi[low];
        w0 -= r; w1 -= q; w2 -= r*c; w3 -= q*c; w4 -= r*s; w5 -= q*s;
      }
      if (low >= high) w0 = w1 = w2 = w3 = w4 = w5 = 0;
      // seen from the edge of the block, half a block before its middle
      const c0 = turnC[at % blocks], s0 = turnS[at % blocks], c = c0*hc + s0*hs, s = s0*hc - c0*hs;
      outR[p] = (w0 + w2*c + w4*s)/blocks;
      outI[p] = (w1 + w3*c + w5*s)/blocks;
    }
  }

  /** Removes signals from audio[first ... last - 1], which has all of them. Each one has its tones, freq and start, see subtractSignal. */
  function subtractTogether(audio, first, last, signals) {
    const floats = size => new Float32Array(size), yr = floats(SLOT_BLOCKS), yi = floats(SLOT_BLOCKS), filled = floats(POINTS), nothing = floats(POINTS);
    const near = (a, b) => a !== b && Math.abs(a.freq - b.freq) < TOGETHER_NEAR;
    const stations = signals.map(signal => {
      const at = signal.start - first, blockOf = sample => Math.min(Math.max(Math.ceil((sample - SUB_BLOCK/2)/SUB_BLOCK), 0), SLOT_BLOCKS);
      const station = {signal, freq: signal.freq, others: [], overlaps: signals.some(s => near(s, signal)), from: blockOf(at), to: blockOf(at + SIGNAL_SAMPLES)};
      makePhasor(signal.tones, signal.freq);
      amplitude(audio, signal.start, normalFilter);
      station.ampR = Float64Array.from(ampR); station.ampI = Float64Array.from(ampI);     // at its own block edges
      if (!station.overlaps) return station;
      const cr = station.cr = floats(SLOT_BLOCKS), ci = station.ci = floats(SLOT_BLOCKS);         // one sample of c for each block of the recording
      yi.fill(0);
      for (let b = station.from; b < station.to; b++) {
        const i = b*SUB_BLOCK + SUB_BLOCK/2 - at;
        cr[b] = phasorR[i]; ci[b] = phasorI[i];
        yr[b] = cr[b]*cr[b] + ci[b]*ci[b];
      }
      windowSums(yr, yi, station.from, station.to, filled, nothing);
      // at the points: 1/F(|c|^2), or 0 where the signal is not, F(x c*) and the amplitude
      const share = station.share = floats(POINTS), mr = station.mr = floats(POINTS), mi = station.mi = floats(POINTS);
      station.zr = floats(POINTS); station.zi = floats(POINTS);
      for (let p = 0; p < POINTS; p++) {
        const u = (p*POINT_SAMPLES - at)/SUB_BLOCK, q = Math.floor(u), v = u - q;
        if (q < 0 || q >= SUB_BLOCKS || !(filled[p] > TOGETHER_LEAST)) continue;
        share[p] = 1/filled[p];
        mr[p] = ampR[q] + v*(ampR[q + 1] - ampR[q]);
        mi[p] = ampI[q] + v*(ampI[q + 1] - ampI[q]);
      }
      return station;
    });
    stations.forEach((a, k) => {
      for (const b of stations.slice(k + 1)) {
        if (!near(a, b)) continue;
        const from = Math.max(a.from, b.from), to = Math.max(Math.min(a.to, b.to), from), gr = floats(POINTS), gi = floats(POINTS);
        for (let i = from; i < to; i++) {
          yr[i] = b.cr[i]*a.cr[i] + b.ci[i]*a.ci[i];
          yi[i] = b.ci[i]*a.cr[i] - b.cr[i]*a.ci[i];
        }
        windowSums(yr, yi, from, to, gr, gi);
        a.others.push({other: b, gr, gi});
        b.others.push({other: a, gr, gi: gi.map(v => -v)});             // G_lk is the conjugate of G_kl
      }
    });
    const together = stations.filter(s => s.overlaps), sumR = floats(POINTS), sumI = floats(POINTS);
    for (let round = 0; round < TOGETHER_ROUNDS; round++) {
      for (const {others, share, mr, mi, zr, zi} of together) {
        sumR.fill(0); sumI.fill(0);
        for (const {other, gr, gi} of others) addShare(gr, gi, other.zr, other.zi, sumR, sumI);
        for (let p = 0; p < POINTS; p++) {
          zr[p] = (mr[p] - share[p]*sumR[p])/(1 + TOGETHER_DAMP);
          zi[p] = (mi[p] - share[p]*sumI[p])/(1 + TOGETHER_DAMP);
        }
      }
    }
    for (const s of stations) {
      const {signal, overlaps, mr, mi, zr, zi} = s;
      ampR.set(s.ampR); ampI.set(s.ampI);
      for (let q = 0, t = signal.start - first; overlaps && q <= SUB_BLOCKS; q++, t += SUB_BLOCK) {      // what the others have changed
        if (t < 0 || t >= SLOT_SAMPLES) continue;
        const p = Math.floor(t/POINT_SAMPLES), v = t/POINT_SAMPLES - p, r = zr[p] - mr[p], i = zi[p] - mi[p];
        ampR[q] += r + v*(zr[p + 1] - mr[p + 1] - r);
        ampI[q] += i + v*(zi[p + 1] - mi[p + 1] - i);
      }
      makePhasor(signal.tones, signal.freq);
      removeFrom(audio, signal.start, audio, signal.start, first, last);
    }
  }
  /** the share of another signal at each point */
  function addShare(gr, gi, zr, zi, sumR, sumI) {
    for (let p = 0; p < POINTS; p++) {
      sumR[p] += gr[p]*zr[p] - gi[p]*zi[p];
      sumI[p] += gr[p]*zi[p] + gi[p]*zr[p];
    }
  }

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // decoder.js -- decode one recording of 15 s.
  //
  // Depth 2 has three stages, like WSJT-X while the audio is coming in: decode; subtract those
  // signals from fresh audio; decode what is left. Each decoding stage makes up to 3 passes of
  //     search  ->  decode every candidate  ->  subtract the signals found.
  // For everything beyond depth 2 one more stage follows: all signals found so far are taken out
  // of fresh audio, with the corrected time refinement, and depth 3 or the channel tracker
  // (extraDeep) looks at what is left. With the tracker it then runs once more, with a longer filter for
  // the subtraction, which leaves more of the stations that are almost on top of another one. At depth 3
  // the next stage looks at what is still left without the tracker, for the few messages that only depth 3
  // finds. Before the last stage of extraDeep the amplitudes of all stations that overlap are found together, and the
  // tracker looks once more. These stages only add messages, so nothing that the ones before have decoded can be lost.
  //
  // Every signal that is subtracted changes a little what is found after it, and now and then a message gets lost by that. So the
  // finds of the methods that were added last (extra, see candidate.js) wait for the last stage of extraDeep.
  //
  // With a memory (memory.js) it looks at last for messages that are expected from the slots before.

  // A signal can start before the recording or run past its end, so there are zeros around it.
  const FIRST = 27000, LAST = FIRST + SLOT_SAMPLES$1, AUDIO = LAST + 10000;

  /** the noise at a frequency, from a baseline that begins at bin lowBin */
  const powerAt = (level, freq, lowBin) => DB_PER_BEL**((level[Math.round(freq/SPEC_DF$1) - lowBin] - BASE_REF_DB)/DB_PER_BEL);

  /** has the end of a signal arrived by the middle stage? */
  const isEarly = signal => signal.time - NOMINAL_START < EARLY_MAX_DT;

  const sameTones = (a, b) => a.tones.every((tone, i) => tone === b.tones[i]);

  /** samples as numbers of the size of 16-bit samples, at most 15 s */
  function toAudio(samples) {
    const audio = new Float32Array(AUDIO), scale = samples instanceof Int16Array ? 1 : SAMPLE_MAX;
    const count = Math.min(samples.length, SLOT_SAMPLES$1);
    for (let i = 0; i < count; i++) audio[FIRST + i] = samples[i]*scale;
    return audio;
  }

  function checked(options) {
    const {depth = DEPTH_NORMAL, low = BAND_LOW, high = BAND_HIGH, qsoFreq = QSO_FREQ, extraDeep = false, refineFix = false,
      apriori = false, myCall = '', hisCall = '', qsoState = 0, memory = null, slot = null} = options;
    if (![DEPTH_FAST, DEPTH_NORMAL, DEPTH_DEEP].includes(depth)) throw new RangeError(`depth must be 1, 2 or 3, not ${depth}`);
    if (extraDeep && depth < DEPTH_NORMAL) throw new RangeError('extraDeep needs depth 2 or 3');
    if (!(low <= high)) throw new RangeError(`the band from ${low} to ${high} Hz is empty`);
    if (memory && !Number.isInteger(slot)) throw new RangeError('memory needs the number of the slot');
    if (!AP_TYPES[qsoState]) throw new RangeError(`qsoState must be 0 to ${AP_TYPES.length - 1}, not ${qsoState}`);
    let lowHz = low, highHz = high;          // keep clear of the edges of the filter
    const width = high - low;
    if (lowHz < BAND_LOW_LIMIT) { lowHz = BAND_LOW_LIMIT; if (width < BAND_MIN_WIDTH) highHz = lowHz + width; }
    if (highHz > BAND_HIGH_LIMIT) { highHz = BAND_HIGH_LIMIT; if (width < BAND_MIN_WIDTH) lowHz = highHz - width; }
    return {depth, low: lowHz, high: highHz, qsoFreq, extraDeep, refineFix, apriori, myCall: myCall.toUpperCase(), hisCall: hisCall.toUpperCase(), qsoState, memory, slot};
  }

  class Decoder {
    #search = new Search();
    #band = new Band();
    #samples; #options; #apriori;
    #audio;                                  // of the stage
    #signals; #messages;                     // what was found so far
    #extras;                                 // finds that wait for the last stage

    /** calls: a table of callsigns to use instead of a new one */
    constructor(calls = new Callsigns()) {
      /** The callsigns heard so far. They stay from one recording to the next. */
      this.calls = calls;
      /** How well each frequency of the last recording matched the sync tones in the first
       * search: {match, low, threshold}, low is the bin of match[0]. */
      this.sync = null;
    }

    /** Decodes a recording of 15 s: 12000 samples per second, as an Int16Array or as numbers
     * from -1 to 1. Returns the messages in the order they were decoded. */
    decode(samples, options) {
      const steps = this.steps(samples, options);
      let step = steps.next();
      while (!step.done) step = steps.next(decodeCandidates(step.value.spectrum, step.value.list, step.value.context));
      return step.value;
    }

    /** The same in steps, for ParallelDecoder. For each pass it yields {spectrum, list, context}, to be called again with what
     * decodeCandidates returns for them; at the end it returns the messages. */
    *steps(samples, options = {}) {
      this.#samples = samples;
      this.#options = checked(options);
      const {depth, extraDeep, refineFix, apriori, myCall, hisCall} = this.#options;
      for (const call of [myCall, hisCall]) if (call) this.calls.add(call);
      this.#apriori = apriori ? aprioriMessages(this.#options) : null;
      this.#messages = [];
      this.#signals = [];
      this.#extras = [];
      this.sync = null;
      this.#audio = toAudio(samples);
      this.#band.reset();
      this.#band.reuse = REUSE_CHANGE;
      if (depth === DEPTH_FAST) yield* this.#passes(PASSES_FAST, SYNCMIN_NORMAL, this.#apriori, 0);
      else {
        yield* this.#passes(PASSES_FULL, SYNCMIN_EARLY, null, 0);
        yield* this.#fullStage();
        if (extraDeep || depth === DEPTH_DEEP || refineFix) yield* this.#oneMoreStage({tracker: extraDeep});
        if (extraDeep) yield* this.#oneMoreStage({tracker: true, long: true});
        if (extraDeep && depth === DEPTH_DEEP) yield* this.#oneMoreStage();
        if (extraDeep) yield* this.#lastStage();
      }
      const messages = this.#withoutDoubles();
      if (this.#options.memory) messages.push(...yield* this.#expected());
      this.#samples = this.#audio = this.#signals = this.#extras = null;
      return messages;
    }

    /** the middle and the full stage of depth 2, after the first one */
    *#fullStage() {
      const signals = [...this.#signals], second = toAudio(this.#samples);
      for (const s of signals) if (isEarly(s)) subtractSignal(second, FIRST, LAST, s);
      // continue from there, with the end as received
      this.#audio = toAudio(this.#samples);
      this.#audio.set(second.subarray(0, FIRST + MIDDLE_SAMPLES));
      for (const s of signals) if (!isEarly(s)) subtractSignal(this.#audio, FIRST, LAST, s, {refine: true});
      yield* this.#passes(PASSES_FULL, SYNCMIN_NORMAL, this.#apriori, signals.length);
    }

    /** what goes beyond depth 2, on what is left of the recording. long: with the longer filter */
    *#oneMoreStage({tracker = false, long = false} = {}) {
      const {depth} = this.#options;
      this.#audio = toAudio(this.#samples);
      this.#band.reuse = REUSE_CHANGE_DEEP;
      for (const s of this.#signals) s.start = subtractSignal(this.#audio, FIRST, LAST, s, {refine: true, fix: true, start: s.start ?? null, long});
      yield* this.#passes(PASSES_FULL, tracker ? SYNCMIN_TRACK : depth === DEPTH_DEEP ? SYNCMIN_DEEP : SYNCMIN_NORMAL, this.#apriori, 0, {beyond: true, tracker, long});
    }

    /** the tracker once more, after a cleaner subtraction of the stations that overlap */
    *#lastStage() {
      const signals = this.#signals;
      for (const signal of this.#extras) {   // now they take part, too
        if (signals.length < MAX_DECODES && !signals.some(s => sameTones(s, signal) || s.message === signal.message)) this.#keep(signal, true);
      }
      if (signals.some(s => s.start === undefined)) {
        const audio = toAudio(this.#samples);
        for (const s of signals) s.start = subtractSignal(audio, FIRST, LAST, s, {refine: true, fix: true, start: s.start ?? null});
      }
      this.#audio = toAudio(this.#samples);
      this.#band.reuse = REUSE_CHANGE_LAST;
      subtractTogether(this.#audio, FIRST, LAST, signals.filter(s => s.start !== null));
      yield* this.#passes(PASSES_FULL, SYNCMIN_TRACK, this.#apriori, 0, {beyond: true, tracker: true, last: true});
    }

    /** Decodes and subtracts the signals in the audio. before: how many of the signals were
     * already known at the start. beyond: this is a stage that goes beyond depth 2, tracker: with the tracker; long: see there;
     * last: this is the last stage of extraDeep. */
    *#passes(count, threshold, apriori, before, {beyond = false, tracker: extraDeep = false, long = false, last = false} = {}) {
      const {low, high, qsoFreq} = this.#options;
      const depth = beyond ? this.#options.depth : Math.min(this.#options.depth, DEPTH_NORMAL), band = this.#band, audio = this.#audio, signals = this.#signals;
      const lowBin = Math.max(Math.round(low/SPEC_DF$1), 1), highBin = Math.round(high/SPEC_DF$1);
      if (Math.round(SYNC_PERCENTILE*(highBin - lowBin + 1)) < 1) return;
      // the signals this stage has found; those of the stages before the last one do not count
      const mine = new Set(signals.slice(0, before));
      let foundBefore = 0;
      for (let pass = 1; pass <= count; pass++) {
        if (pass > 1 && mine.size === foundBefore) break;    // nothing new was subtracted
        if (pass > 1) foundBefore = mine.size;
        const passDepth = pass === 1 && extraDeep && depth === DEPTH_DEEP ? DEPTH_NORMAL : depth, method = `${passDepth} ${extraDeep}`, triedBefore = extraDeep && passDepth === DEPTH_DEEP;
        if (band.passes >= MAX_PASSES) band.reset();
        band.update(audio, FIRST, low, high);
        const {curve, parts} = this.#search.baseline(audio, FIRST, lowBin, highBin);
        const power = (level, freq) => powerAt(level, freq, lowBin);
        const noiseAt = freq => { const printed = power(curve, freq); return {printed, least: beyond && this.#options.extraDeep ? Math.min(printed, power(parts, freq)) : printed}; };
        const {candidates, match} = this.#search.candidates(audio, FIRST, lowBin, highBin, threshold, qsoFreq);
        this.sync ??= {match, low: lowBin, threshold};

        // All candidates of a pass see the same audio. Their results are used afterwards.
        const tried = candidates.filter(candidate => !band.wouldFail(candidate, method, apriori !== null));
        const list = tried.map(({freq, time}) => ({freq, time, noise: noiseAt(freq),
          again: triedBefore && band.wouldFail({freq, time}, `${DEPTH_NORMAL} true`, apriori !== null)}));
        const results = yield {spectrum: band.spectrum, list, context: {depth: passDepth, extraDeep, calls: this.calls, apriori, qsoFreq}}, found = [];
        results.forEach((result, i) => {
          if (result.failed === undefined) found.push({...result, sync: tried[i].sync});
          const failed = result.failed ?? result.tried;
          if (failed) band.recordFailure(tried[i], method, failed);
        });
        for (const signal of found) {
          if (this.#add(signal, mine, beyond, extraDeep, last)) subtractSignal(audio, FIRST, LAST, signal, {long});
        }
      }
    }

    /** Keeps a decoded signal if its message is new. Returns false if it is not to be subtracted now. */
    #add(signal, mine, beyond, extraDeep, last) {
      const signals = this.#signals;
      signal.message = unpack(signal.bits, this.calls, {myCall: this.#options.myCall, hisCall: this.#options.hisCall});
      // in the last stage a <...> may read differently, so compare the message bits (tones) too
      const known = signals.find(s => {
        const same = beyond && sameTones(s, signal);
        if (same) s.message = signal.message;            // the newer text may know the callsign
        return same || s.message === signal.message;
      });
      if (signal.extra && !last) {
        if (!known && !this.#extras.some(s => sameTones(s, signal))) this.#extras.push(signal);
        return false;
      }
      if (known) mine.add(known);
      else if (signals.length < MAX_DECODES) {
        this.#keep(signal, extraDeep);
        mine.add(signal);
      }
      return true;
    }

    /** a new signal, and what is printed about it */
    #keep(signal, extraDeep) {
      this.#signals.push(signal);
      this.#messages.push({
        message: signal.message, snr: Math.round(signal.snr), dt: Math.fround(signal.time - NOMINAL_START), freq: signal.freq,
        sync: signal.sync, quality: 1 - (signal.errors + signal.distance)/QUAL_SCALE, ap: signal.ap,
        extraDeep, expected: false});
    }

    /** the messages that are expected from the slots before and are in what is left of the recording */
    *#expected() {
      const {memory, slot, low, high, myCall, hisCall} = this.#options, signals = this.#signals, places = memory.placesFor(slot, signals), messages = [];
      let results = [], curve = null;
      const lowBin = Math.max(Math.round(low/SPEC_DF$1), 1), highBin = Math.round(high/SPEC_DF$1);
      if (places.length) {
        if (this.#band.passes >= MAX_PASSES) this.#band.reset();
        this.#band.update(this.#audio, FIRST, low, high);
        ({curve} = this.#search.baseline(this.#audio, FIRST, lowBin, highBin));
        results = yield {spectrum: this.#band.spectrum, list: places.map(({task}) => task), context: {expected: true, calls: this.calls}};
      }
      for (const {text, freq, time, clear, match, power} of memory.keep(slot, signals, places, results)) {
        messages.push({message: unpack(text.bits, this.calls, {myCall, hisCall}), snr: Math.max(Math.round(snrOfPower(power, powerAt(curve, freq, lowBin))), SNR_MIN$1),
          dt: Math.fround(time - NOMINAL_START), freq, sync: clear, quality: match, ap: 0, extraDeep: false, expected: true});
      }
      return messages;
    }

    /** The messages. If a callsign was heard after the first message that has only its hash, the two texts of one signal differ;
     * they become one here, with the newer text. */
    #withoutDoubles() {
      const signals = this.#signals, messages = this.#messages, first = signals.map(signal => signals.findIndex(s => sameTones(s, signal)));
      signals.forEach((signal, i) => { messages[first[i]].message = signal.message; });
      return messages.filter((_, i) => first[i] === i);
    }
  }

  /** Decodes one recording, see Decoder. */
  const decode = (samples, options) => new Decoder().decode(samples, options);

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // parallel.js -- a decoder that shares the work with helpers in workers.
  //
  // All candidates of a pass see the same audio and do not depend on each other, so the helpers decode them. Search and
  // subtraction stay here. The results are used in the order of the candidates, so the messages are the same as with Decoder,
  // with any number of helpers.

  let ParallelDecoder$1 = class ParallelDecoder {
    #decoder; #create; #size; #workers = []; #passes = 0;
    #last = Promise.resolve();               // the recording that was given last
    #failed = null;                          // tells the pass that waits for the helpers that they have failed

    /** calls: see Decoder; workers: number of helpers, 0 for none; createWorker: a function that starts one */
    constructor({calls, workers = Math.min(globalThis.navigator?.hardwareConcurrency ?? WORKERS_MAX, WORKERS_MAX), createWorker} = {}) {
      if (!Number.isInteger(workers) || workers < 0) throw new RangeError(`workers must be 0 or more, not ${workers}`);
      this.#decoder = new Decoder(calls);
      this.#create = createWorker;
      this.#size = workers;
    }

    get calls() { return this.#decoder.calls; }
    get sync() { return this.#decoder.sync; }
    /** helpers in use: none before the first recording, after close(), and if workers are not possible here */
    get workers() { return this.#workers.length; }

    /** Like decode() of Decoder, but returns a promise. Recordings are decoded one after the other. */
    decode(samples, options) {
      const result = this.#last.then(() => this.#decode(samples, options));
      this.#last = result.catch(() => {});
      return result;
    }

    /** Ends the helpers. The next recording starts them again. */
    close() {
      for (const worker of this.#workers) worker.terminate();
      this.#workers = [];
      this.#failed?.();
    }

    async #decode(samples, options) {
      const steps = this.#decoder.steps(samples, options);
      let step = steps.next();
      if (!step.done) this.#start();
      while (!step.done) step = steps.next(await this.#share(step.value));
      return step.value;
    }

    #start() {
      if (this.#workers.length) return;
      try {
        while (this.#workers.length < this.#size) this.#workers.push(this.#create());
      } catch {                              // not possible here, for example because of the rules of the page
        this.#giveUp();
      }
      for (const worker of this.#workers) {
        if (worker.on) worker.on('error', () => this.#giveUp());
        else worker.onerror = event => { event.preventDefault?.(); this.#giveUp(); };
      }
    }

    /** goes on without helpers */
    #giveUp() {
      this.#size = 0;
      this.close();
    }

    /** the results of the candidates in list */
    async #share({spectrum, list, context}) {
      const results = Array(list.length), {calls, ...shared} = context, workers = this.#workers, id = ++this.#passes;
      if (workers.length && list.length > 1) {
        const size = Math.min(Math.ceil(list.length/(workers.length*BATCHES_MIN)), BATCH_MAX);
        let next = 0, left = list.length;
        const give = worker => {
          if (next < list.length) worker.postMessage({id, first: next, list: list.slice(next, next + size)});
          next += size;
        };
        await new Promise(resolve => {
          this.#failed = resolve;
          for (const worker of workers) {
            const take = message => {
              if (message.id !== id) return;
              message.results.forEach((result, i) => { results[message.first + i] = result; });
              left -= message.results.length;
              if (left) give(worker); else resolve();
            };
            if (worker.on) { worker.removeAllListeners('message').on('message', take); worker.ref(); }      // Node.js
            else worker.onmessage = ({data}) => take(data);
            worker.postMessage({id, spectrum, context: shared});
            for (let i = 0; i < BATCHES_AHEAD; i++) give(worker);        // one to do while the next one is on its way
          }
        });
        this.#failed = null;
        for (const worker of workers) worker.unref?.();                    // an idle helper does not keep the program running
        if (!left) return results;
      }
      const missing = list.map((_, i) => i).filter(i => !results[i]);
      decodeCandidates(spectrum, missing.map(i => list[i]), context).forEach((result, k) => { results[missing[k]] = result; });
      return results;
    }
  };

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // worker-browser.js -- start a helper in a browser, from the code of the library itself.
  /* global express8jsCode */                // the function of the file for <script> tags

  const script = text => `data:text/javascript,${encodeURIComponent(text)}`;

  function createWorker() {
    // the file for <script> tags: the function around the library is its whole code, see rollup.config.js. As a data: address it
    // also works on a page that was opened from a folder.
    if (typeof express8jsCode === 'function') return new Worker(script(`(${express8jsCode})().startHelper(self);`));
    // the module: a worker that imports it again
    const url = URL.createObjectURL(new Blob([`import {startHelper} from ${JSON.stringify((_documentCurrentScript && _documentCurrentScript.tagName.toUpperCase() === 'SCRIPT' && _documentCurrentScript.src || new URL('express8js.js', document.baseURI).href))}; startHelper(self);`], {type: 'text/javascript'}));
    const worker = new Worker(url, {type: 'module'});
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return worker;
  }

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // encoder.js -- from the text of a message to its audio.

  /** The message cannot be sent exactly as it is. sent: what a receiver would show, or null. */
  class MessageError extends Error {
    constructor(message, sent) {
      super(`cannot encode message\ninput message (${message.length} chars): ${message}\n`
        + `what FT8 can encode (${sent?.length ?? 0} chars): ${sent ?? ''}`);
      this.name = 'MessageError';
      this.sent = sent;
    }
  }

  /** The 79 tones, 0 to 7, of a message. Throws a MessageError if FT8 cannot send it. */
  function messageTones(message) {
    const calls = new Callsigns(), text = message.trim().replace(/ +/g, ' ').toUpperCase(), bits = pack(text, calls), sent = unpack(bits, calls);
    if (!text || text.length > MSG_LEN || sent !== text) throw new MessageError(message, sent);
    return tonesOf(bits);
  }

  /** The audio of a message, 12.64 s, as numbers from -1 to 1. freq: of the lowest tone in Hz;
   * rate: samples per second. Throws a MessageError if FT8 cannot send the message. */
  function encode(message, {freq = BASEBAND_FT8, rate = RATE_LOW} = {}) {
    const tones = messageTones(message), n = Math.trunc(rate/BAUD$1);           // samples per symbol
    const pulse = Float64Array.from({length: PULSE_SYMBOLS*n}, (_, i) => TWO_PI$3/n*gfskPulse((i + 1)/n - PULSE_SYMBOLS/2));
    const out = new Float32Array(SYMBOLS$4*n), carrier = TWO_PI$3*freq/rate;
    let phase = 0;
    for (let s = 0, i = 0; s < SYMBOLS$4; s++) {
      const left = tones[Math.max(s - 1, 0)], tone = tones[s], right = tones[Math.min(s + 1, SYMBOLS$4 - 1)];
      for (let u = 0; u < n; u++, i++) {
        out[i] = Math.sin(phase);
        phase = (phase + carrier + right*pulse[u] + tone*pulse[n + u] + left*pulse[2*n + u]) % TWO_PI$3;
      }
    }
    const ramp = Math.round(n/RAMP_FRACTION$1);
    for (let i = 0; i < ramp; i++) {
      const c = Math.cos(TWO_PI$3*i/(2*ramp));
      out[i] *= (1 - c)/2;
      out[out.length - ramp + i] *= (1 + c)/2;
    }
    return out;
  }

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // memory.js -- what was heard in the last slots, and what is expected from it.
  //
  // To read a message that can be anything, a signal has to be strong enough to tell its 91 bits. To tell whether a message that is
  // known already is there takes much less. So when the decoder is done with a slot and has subtracted all it has found,
  // each station that was heard at this time of the minute in the last MEMORY_SLOTS slots, and not now, is looked for in what is
  // left (expected.js), near its last frequency and time, and on the frequency of its partner, where some go to call or to answer.
  // These are the texts it may send:
  //     what it has sent already;
  //     to the stations it has called: RR73, 73, RRR, and R with a report if it has sent a locator, or another report if it has
  //     sent one, because it may have changed;
  //     CQ with its locator;
  //     to those that have just called it: RR73, 73, RRR, and a report;
  //     to those that have just called CQ or ended a contact, at the other time of the minute: its locator.
  //
  // What was found goes into the memory as well. A station that is not there any more is not found again, whatever the memory says.

  const number = (bits, at, count) => { let v = 0; for (let i = at; i < at + count; i++) v = 2*v + bits[i]; return v; };
  const put = (bits, at, count, value) => { for (let i = count - 1, v = value; i >= 0; i--, v = Math.floor(v/2)) bits[at + i] = v % 2; };

  // The code is linear: the tones of a message are, before Gray coding, the XOR of those of its single bits and those of no bit.
  const UNGRAY = Uint8Array.from(GRAY_MAP$2, (_, tone) => GRAY_MAP$2.indexOf(tone));
  const plain = bits => tonesOf(bits).map(tone => UNGRAY[tone]);
  const NOTHING = plain(new Uint8Array(MSG_BITS));
  const PARTS = Array.from({length: MSG_BITS}, (_, i) => {
    const one = new Uint8Array(MSG_BITS);
    one[i] = 1;
    return plain(one).map((v, k) => v ^ NOTHING[k]);
  });
  /** as tonesOf, but faster for many messages */
  function quickTones(bits) {
    const tones = NOTHING.slice();
    for (let i = 0; i < MSG_BITS; i++) if (bits[i]) { const part = PARTS[i]; for (let k = COSTAS_LEN$3; k < SYMBOLS$4 - COSTAS_LEN$3; k++) tones[k] ^= part[k]; }
    for (let k = 0; k < SYMBOLS$4; k++) tones[k] = GRAY_MAP$2[tones[k]];
    return tones;
  }

  const RR73 = (() => {                      // it is sent as a locator
    const [a, b, c, d] = WORD_RR73, letter = x => x.charCodeAt(0) - 'A'.charCodeAt(0);
    return ((letter(a)*GRID_FIELDS + letter(b))*10 + Number(c))*10 + Number(d);
  })();
  const CQ = 2*TOKEN_CQ;                   // a callsign with its /R or /P, as in the message
  const ENDS = [RR73, MAX_GRID4 + REPORT_73, MAX_GRID4 + REPORT_RRR];

  /** A message. Standard ones have two callsigns, each with its /R or /P, and what follows. The other kinds are only expected again as
   * they were. */
  class Text {
    constructor(bits, tones = quickTones(bits)) {
      this.bits = bits;
      this.tones = tones;
      this.type = number(bits, I3_BIT, TYPE_BITS);
      this.standard = this.type === I3_STANDARD || this.type === I3_STANDARD_P;
      this.to = number(bits, 0, AP_CALL_BITS);
      this.from = number(bits, AP_CALL_BITS, AP_CALL_BITS);
      this.roger = bits[ROGER_BIT] === 1;
      this.end = number(bits, GRID4_BIT, GRID4_BITS);
      this.hasLocator = this.end < MAX_GRID4 && this.end !== RR73 && !this.roger;
      this.hasReport = this.end >= MAX_GRID4 + REPORT_FIRST;
      this.isCall = this.to >= 2*TOKENS;   // to a station, and not CQ, DE or QRZ
      this.isCq = this.to >= CQ && !this.isCall;                             // also CQ DX ...
      this.isEnd = this.isCall && !this.roger && ENDS.includes(this.end);
    }

    /** the same bits */
    equals(other) { return this.bits.every((bit, i) => bit === other.bits[i]); }
    /** from the same station */
    sameSender(other) { return this.standard ? other.standard && other.from === this.from : this.equals(other); }
  }

  /** what a station may send, without repetition; strict: this text has to be clearer */
  class Expected {
    texts = []; strict = [];
    #known = new Set();

    add(text, strict = false) {
      const key = text.standard ? `${text.type} ${text.to} ${text.from} ${text.roger} ${text.end}` : '';
      if (this.texts.length === MEMORY_TEXTS || this.#known.has(key)) return;
      this.#known.add(key);
      this.texts.push(text);
      this.strict.push(strict);
    }
    #make(type, to, from, roger, end, strict) {
      const bits = new Uint8Array(MSG_BITS);
      put(bits, 0, AP_CALL_BITS, to);
      put(bits, AP_CALL_BITS, AP_CALL_BITS, from);
      bits[ROGER_BIT] = roger ? 1 : 0;
      put(bits, GRID4_BIT, GRID4_BITS, end);
      put(bits, I3_BIT, TYPE_BITS, type);
      if (this.#known.has(`${type} ${to} ${from} ${roger} ${end}`)) return;
      this.add(new Text(bits), strict);
    }
    addCq(type, to, from, locator) { this.#make(type, to, from, false, locator, false); }
    addEnds(type, to, from) { for (const end of ENDS) this.#make(type, to, from, false, end, false); }
    addCall(type, to, from, locator) { this.#make(type, to, from, false, locator, true); }
    addReports(type, to, from, roger) {
      for (let db = MEMORY_REPORT_MIN; db <= MEMORY_REPORT_MAX; db++) this.#make(type, to, from, roger, MAX_GRID4 + REPORT_OFFSET + db, true);
    }
  }

  /** What was heard in the last slots. For a program that decodes one slot after another; give it to decode() with the number of the slot. */
  class Memory {
    #slots = new Map();                      // number of a slot -> [{text, freq, time}]
    #locators = new Map();                   // callsign -> its last locator

    /** forgets what was heard, for another receiver or band; the locators stay */
    clear() { this.#slots.clear(); }

    #heard(slot) { return this.#slots.get(slot) ?? []; }

    /** Where to look for whom in this slot: places for findExpected(), each with its texts. signals: what the decoder has found, see there */
    placesFor(slot, signals) {
      const now = signals.map(({bits, tones}) => new Text(bits, tones)), stations = [];
      for (let back = 2; back <= MEMORY_SLOTS; back += 2) {                // each as it was heard last
        for (const last of this.#heard(slot - back)) {
          if (stations.length === MEMORY_STATIONS) break;
          if (!stations.some(s => last.text.sameSender(s.last.text) && Math.abs(s.freq - last.freq) < MEMORY_NEAR)) stations.push({last, freq: last.freq, moved: false});
        }
      }
      const places = stations.filter(({last}) => !now.some(text => last.text.sameSender(text)));
      for (const {last} of [...places]) this.#addPartners(slot, last, places);
      return places.map(place => {
        const {texts, strict} = this.#expect(slot, place.last.text), tones = new Uint8Array(texts.length*SYMBOLS$4);
        texts.forEach((text, i) => tones.set(text.tones, i*SYMBOLS$4));
        return {...place, texts, task: {freq: place.freq, time: place.last.time, tones, strict: Uint8Array.from(strict, Number)}};
      });
    }

    /** adds the frequencies where its partners were heard sending in the last slots: those it has called, and those that have called it */
    #addPartners(slot, last, places) {
      const {text} = last;
      if (!text.standard) return;
      for (let back = 1; back <= MEMORY_ANSWERS; back += 2) {
        for (const {text: other, freq} of this.#heard(slot - back)) {
          if (places.length === MEMORY_STATIONS) return;
          if (!other.standard || (other.from !== text.to && other.to !== text.from)) continue;
          if (!places.some(p => p.last.text.standard && p.last.text.from === text.from && Math.abs(p.freq - freq) <= MEMORY_DF$1*MEMORY_HZ$1)) places.push({last, freq, moved: true});
        }
      }
    }

    #expect(slot, last) {
      const list = new Expected();
      if (!last.standard) { list.add(last); return list; }
      const {from: me, type} = last, partners = new Map();                   // callsign -> {asked, told}: does it get an R with a report, or a report?
      let locator = null, cq = null;
      for (let back = 2; back <= MEMORY_SLOTS; back += 2) {                // what it has sent
        for (const {text} of this.#heard(slot - back)) {
          if (!text.standard || text.from !== me) continue;
          list.add(text);
          if (text.hasLocator) locator = text.end;
          if (!text.isCall) { cq ??= text.to; continue; }
          if (!partners.has(text.to)) { if (partners.size === MEMORY_PARTNERS) continue; partners.set(text.to, {asked: false, told: false}); }
          const partner = partners.get(text.to);
          if (text.hasLocator && back <= MEMORY_SLOTS/2) partner.asked = true;
          if (text.hasReport) partner[text.roger ? 'asked' : 'told'] = true;
        }
      }
      for (const to of partners.keys()) list.addEnds(type, to, me);
      if (locator !== null) list.addCq(type, cq ?? CQ, me, locator);
      for (let back = 1; back <= MEMORY_ANSWERS; back += 2) {              // who has called it
        for (const {text} of this.#heard(slot - back)) {
          if (!text.standard || text.to !== me) continue;
          list.addEnds(type, text.from, me);
          if (text.hasLocator) list.addReports(type, text.from, me, false);
          else if (text.hasReport && !text.roger) list.addReports(type, text.from, me, true);
        }
      }
      for (const [to, {asked, told}] of partners) {
        if (asked) list.addReports(type, to, me, true);
        if (told) list.addReports(type, to, me, false);
      }
      this.#addCalls(slot, last, list);
      return list;
    }

    /** calls to those that have called CQ or ended a contact in the slots before */
    #addCalls(slot, {from: me, type}, list) {
      const locator = this.#locators.get(me), ownSuffix = me % 2;
      if (locator === undefined) return;
      for (let back = 1; back <= MEMORY_ANSWERS; back += 2) {
        for (const {text} of this.#heard(slot - back)) {
          if (!text.standard || !(text.isCq || text.isEnd) || text.from === me || text.from < 2*TOKENS) continue;
          const suffix = text.from % 2;
          if (suffix && ownSuffix && text.type !== type) continue;            // /P and /R do not go together
          list.addCall(suffix ? text.type : ownSuffix ? type : I3_STANDARD, text.from, me, locator);
        }
      }
    }

    /** Keeps the signals of this slot and what findExpected() has found at the places. Returns those finds: [{text, freq, time, clear, match, power}] */
    keep(slot, signals, places, results) {
      const now = signals.map(({bits, tones, freq, time}) => ({text: new Text(bits, tones), freq, time})), found = [], home = new Set();
      places.forEach(({last, moved, texts}, i) => {
        const result = results[i], sender = last.text.standard ? last.text.from : null;
        if (!result || (moved && home.has(sender))) return;                  // a station that was found near its last frequency has not moved
        home.add(sender);
        const find = {...result, text: texts[result.index]};
        if (now.some(({text}) => text.equals(find.text))) return;            // a station at two places
        now.push(find);
        found.push(find);
      });
      for (const {text} of now) if (text.standard && text.hasLocator && text.from >= 2*TOKENS) this.#locators.set(text.from, text.end);
      this.#slots.set(slot, now);
      for (const old of this.#slots.keys()) if (old <= slot - MEMORY_SLOTS || old > slot) this.#slots.delete(old);
      return found;
    }
  }

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // wav.js -- read and write 16-bit WAV files.

  /** The samples and the sample rate of a WAV file with one channel, from a Uint8Array, Buffer
   * or ArrayBuffer. Throws an Error if it is something else. */
  function readWav(data) {
    const bytes = data instanceof ArrayBuffer ? new DataView(data) : new DataView(data.buffer, data.byteOffset, data.byteLength);
    const length = bytes.byteLength, tag = at => Array.from({length: WAV_TAG_LEN}, (_, i) => String.fromCharCode(bytes.getUint8(at + i))).join('');
    if (length < WAV_RIFF_LEN || tag(0) !== WAV_RIFF || tag(WAV_CHUNK_LEN) !== WAV_WAVE) throw new Error('not a WAV file');
    let format = null, samples = new Int16Array(0);
    for (let at = WAV_RIFF_LEN; at + WAV_CHUNK_LEN <= length;) {
      const name = tag(at), size = bytes.getUint32(at + WAV_TAG_LEN, true), start = at + WAV_CHUNK_LEN;
      if (name === WAV_FMT && start + WAV_FMT_LEN <= length) {
        format = {channels: bytes.getUint16(start + WAV_FMT_CHANNELS, true), rate: bytes.getUint32(start + WAV_FMT_RATE, true),
          bits: bytes.getUint16(start + WAV_FMT_BITS, true)};
      } else if (name === WAV_DATA) {
        const count = Math.floor(Math.min(size, length - start)/SAMPLE_BYTES);
        samples = Int16Array.from({length: count}, (_, i) => bytes.getInt16(start + SAMPLE_BYTES*i, true));
        break;
      }
      at = start + size + size % 2;
    }
    if (!format) throw new Error('no fmt chunk');
    if (format.channels !== WAV_MONO || format.bits !== SAMPLE_BITS) throw new Error('need mono 16-bit PCM');
    return {rate: format.rate, samples};
  }

  /** A WAV file as a Uint8Array. channels: arrays of numbers from -1 to 1 */
  function writeWav(channels, rate) {
    const count = Math.max(...channels.map(c => c.length)), frame = channels.length*SAMPLE_BYTES, size = count*frame;
    const file = new Uint8Array(WAV_HEADER_LEN + size), out = new DataView(file.buffer);
    const tag = (text, at) => [...text].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
    const chunk = (name, at, length) => {
      tag(name, at);
      out.setUint32(at + WAV_TAG_LEN, length, true);
      return at + WAV_CHUNK_LEN;
    };
    tag(WAV_WAVE, chunk(WAV_RIFF, 0, WAV_HEADER_LEN - WAV_CHUNK_LEN + size));
    const format = chunk(WAV_FMT, WAV_RIFF_LEN, WAV_FMT_LEN);
    out.setUint16(format, WAV_PCM, true);
    out.setUint16(format + WAV_FMT_CHANNELS, channels.length, true);
    out.setUint32(format + WAV_FMT_RATE, rate, true);
    out.setUint32(format + WAV_FMT_BYTE_RATE, rate*frame, true);
    out.setUint16(format + WAV_FMT_FRAME, frame, true);
    out.setUint16(format + WAV_FMT_BITS, SAMPLE_BITS, true);
    let at = chunk(WAV_DATA, format + WAV_FMT_LEN, size);
    for (let i = 0; i < count; i++) {
      for (const channel of channels) {
        out.setInt16(at, Math.trunc(Math.min(Math.max(channel[i] ?? 0, -1), 1)*SAMPLE_MAX), true);
        at += SAMPLE_BYTES;
      }
    }
    return file;
  }

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // resampler.js -- change the sample rate of audio that arrives in pieces.
  //
  // Each output sample is a weighted sum of the input samples around its time, with a sinc
  // function in a Kaiser window as weights. That also removes the frequencies that the lower of
  // the two rates cannot carry. The times repeat, so all weights are computed once.

  const gcd = (a, b) => b ? gcd(b, a % b) : a;
  /** modified Bessel function of order 0 */
  function bessel(x) {
    let sum = 1;
    for (let k = 1, term = 1; term > BESSEL_PRECISION*sum; k++) sum += term *= (x/2/k)**2;
    return sum;
  }
  const sinc = x => x ? Math.sin(Math.PI*x)/(Math.PI*x) : 1;

  class Resampler {
    #up; #down; #half; #weights;             // the output rate is up/down of the input rate
    #left; #skipped; #count = 0;             // input still needed, input dropped, output samples made

    constructor(from, to = SAMPLE_RATE$1) {
      if (!(Number.isInteger(from) && from > 0 && Number.isInteger(to) && to > 0)) throw new RangeError(`cannot convert ${from} to ${to} Hz`);
      const common = gcd(from, to), lower = Math.min(from, to)/from;        // lower rate, relative to the input
      this.#up = to/common;
      this.#down = from/common;
      this.#half = Math.ceil(RESAMPLE_CROSSINGS/lower);
      this.#weights = Array.from({length: this.#up}, (_, phase) => {
        const weights = Float64Array.from({length: 2*this.#half}, (_, i) => {
          const x = i - this.#half + 1 - phase/this.#up, edge = x/this.#half;
          return Math.abs(edge) >= 1 ? 0 : sinc(x*lower)*bessel(RESAMPLE_BETA*Math.sqrt(1 - edge*edge));
        });
        const sum = weights.reduce((a, b) => a + b);
        return weights.map(w => w/sum);
      });
      this.#left = new Float32Array(this.#half - 1);         // silence before the first sample
      this.#skipped = 1 - this.#half;
    }

    /** The output for the next piece of input. Output sample n belongs to the time n/to; it comes
     * as soon as the few input samples after it are there. */
    process(input) {
      const x = new Float32Array(this.#left.length + input.length), half = this.#half, out = [];
      x.set(this.#left);
      x.set(input, this.#left.length);
      for (;; this.#count++) {
        const position = this.#count*this.#down, start = Math.floor(position/this.#up) - half + 1 - this.#skipped;
        if (start + 2*half > x.length) {
          const used = Math.min(start, x.length);
          this.#left = x.slice(used);
          this.#skipped += used;
          return Float32Array.from(out);
        }
        const weights = this.#weights[position % this.#up];
        let sum = 0;
        for (let i = 0; i < weights.length; i++) sum += weights[i]*x[start + i];
        out.push(sum);
      }
    }
  }

  /** a whole recording at another sample rate */
  function resample(samples, from, to = SAMPLE_RATE$1) {
    const resampler = new Resampler(from, to), out = new Float32Array(Math.round(samples.length*to/from));
    const padded = new Float32Array(samples.length + Math.ceil(2*(RESAMPLE_CROSSINGS + 1)*Math.max(from/to, 1)));
    padded.set(samples);
    out.set(resampler.process(padded).subarray(0, out.length));
    return out;
  }

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // country.js -- country, zones and position of a callsign, from the file cty.dat (https://www.country-files.com).
  //
  // The search is that of WSJT-X and of https://github.com/Ulterior/Callsign-lookup: a callsign that the file lists
  // by itself, or else the longest prefix that fits.

  const NO_PLACE = /\/[AM]M$/;               // on the sea or in the air: in no country
  const CALLSIGN = /^(?=.*[0-9])(?=.*[A-Z])[A-Z0-9/]+$/;
  const UNKNOWN$1 = UNKNOWN_CALL.slice(1, -1);
  const isCallsign = word => word.length >= CTY_CALL_MIN && word.length <= CTY_CALL_MAX && CALLSIGN.test(word);

  /** The parts of a callsign that can tell the country, the likely one first: LY1H/P -> LY1H, KH6/LY1H -> KH6 LY1H. The second one is for the case that
   * the first is no prefix after all, as in W1MA/1MA. */
  function countryParts(callsign) {
    const slash = callsign.indexOf('/');
    if (slash < 0) return [callsign];
    const left = callsign.slice(0, slash), right = callsign.slice(slash + 1);
    return CTY_NO_PREFIX.test(right) ? [left] : right.length >= left.length ? [left, right] : [right, left];
  }

  class Countries {
    #entries = new Map();                    // prefix, or = and a callsign -> {country, marks}

    /** text: the content of cty.dat */
    constructor(text) {
      for (const part of text.split(';')) {
        const fields = part.split(':').map(field => field.trim());
        if (fields.length <= CTY_FIELDS) continue;
        const [name, cqZone, ituZone, continent, latitude, longitude, behind, prefix] = fields, waeOnly = prefix.startsWith('*');
        const country = {country: name, prefix: waeOnly ? prefix.slice(1) : prefix, continent, cqZone: Number.parseInt(cqZone), ituZone: Number.parseInt(ituZone),
          latitude: Number.parseFloat(latitude), longitude: 0 - Number.parseFloat(longitude), utcOffset: 0 - Number.parseFloat(behind), waeOnly};
        for (const field of fields[CTY_FIELDS].split(',')) {
          const entry = field.trim(), end = entry.search(CTY_MARKS), length = end < 0 ? entry.length : end;
          if (length) this.#entries.set(entry.slice(0, length), {country, marks: entry.slice(length)});
        }
      }
      if (!this.#entries.size) throw new Error('not a cty.dat');
    }

    /** What is known about a callsign, or null: {country, prefix, continent, cqZone, ituZone, latitude, longitude, utcOffset, waeOnly}, with
     * latitude north, longitude east, and utcOffset in hours ahead of UTC */
    find(callsign) {
      const entry = callsign.length > CTY_CALL_MAX || NO_PLACE.test(callsign) ? null : this.#entries.get(`=${callsign}`) ?? countryParts(callsign).reduce((found, part) => found ?? this.#byPrefix(part), null);
      if (!entry) return null;
      // the marks behind an entry change some values: (CQ zone) [ITU zone] <latitude/longitude> {continent} ~hours behind UTC~
      const {marks} = entry, found = {...entry.country}, behind = mark => { const at = marks.indexOf(mark); return at < 0 ? null : marks.slice(at + 1); };
      const number = (mark, use) => { const text = behind(mark); if (text !== null) use(Number.parseFloat(text)); };
      number('(', v => { found.cqZone = v; });
      number('[', v => { found.ituZone = v; });
      number('<', v => { found.latitude = v; });
      number('/', v => { found.longitude = 0 - v; });
      number('~', v => { found.utcOffset = 0 - v; });
      found.continent = behind('{')?.slice(0, found.continent.length) ?? found.continent;
      return found;
    }

    #byPrefix(part) {
      // KG4 and two letters is Guantanamo Bay; other KG4 callsigns are in the USA
      if (part.startsWith(CTY_GUANTANAMO) && !CTY_GUANTANAMO_LENGTHS.includes(part.length)) return this.#entries.get(CTY_GUANTANAMO_OTHERS);
      for (let length = part.length; length > 0; length--) {
        const entry = this.#entries.get(part.slice(0, length));
        if (entry) return entry;
      }
      return null;
    }
  }

  /** The callsign of the station that sends a message, or null if it is unknown. It is the second one, or the first after CQ. */
  function senderOf(message) {
    const words = message.replace(/[<>]/g, '').split(' ').filter(word => word), word = i => words[i] ?? '';
    let sender = '';
    if (word(1) === WORD_RR73_NEXT) sender = word(3);        // K1ABC RR73; W9XYZ <KH1/KH7Z> -08: one station answers two
    else {
      if (word(0) === WORD_TU) words.shift();
      if (word(0) === WORD_CQ) sender = word(1) === UNKNOWN$1 || isCallsign(word(1)) ? word(1) : word(2);
      else if ([WORD_DE, WORD_QRZ, UNKNOWN$1].includes(word(0)) || isCallsign(word(0))) sender = word(1);
    }
    return isCallsign(sender) ? sender : null;
  }

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // json.js -- a message as a JSON object on one line, as the decoder program prints it with --json.

  /** The number with a fixed number of decimals. An exact half goes to the even digit, as in
   * the C version; toFixed() rounds it up. */
  function fixed(x, decimals) {
    const text = x.toFixed(decimals), exact = Math.abs(x).toFixed(20).split('.')[1].slice(decimals);
    if (!/^50*$/.test(exact) || Number(text.at(-1)) % 2 === 0) return text;
    return (x - Math.sign(x)*10**-decimals/2).toFixed(decimals);
  }

  const object = members => `{${members.map(([name, value]) => `"${name}": ${value}`).join(', ')}}`;

  function caller(message, countries) {
    const callsign = senderOf(message);
    if (!callsign) return null;
    const found = countries.find(callsign), members = [['callsign', JSON.stringify(callsign)]];
    if (found) members.push(['country', JSON.stringify(found.country)], ['prefix', JSON.stringify(found.prefix)], ['continent', JSON.stringify(found.continent)],
      ['cq_zone', found.cqZone], ['itu_zone', found.ituZone], ['latitude', fixed(found.latitude, 2)], ['longitude', fixed(found.longitude, 2)],
      ['utc_offset', found.utcOffset], ['wae_only', found.waeOnly]);
    return object(members);
  }

  /** message: from decode()
   *  about: what else to put in front, for example {file, index}
   *  countries: a Countries, to add who sends the message, or null */
  function messageJson(message, about = {}, countries = null) {
    const members = Object.entries(about).map(([name, value]) => [name, JSON.stringify(value)]), who = countries && caller(message.message, countries);
    members.push(['message', JSON.stringify(message.message)], ['snr', message.snr], ['dt', fixed(message.dt, 1)], ['freq', fixed(message.freq, 1)],
      ['sync', fixed(message.sync, 1)], ['quality', fixed(message.quality, 2)], ['extra_deep', message.extraDeep], ['expected', message.expected]);
    if (who) members.push(['caller', who]);
    return object(members);
  }

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // font.js -- characters of 6 x 9 pixels for the labels of the spectrogram, ASCII 32 to 95.
  // One number per column, bit 0 is the top row.
  const UNKNOWN = [0x01c, 0x002, 0x1a2, 0x192, 0x00a, 0x00c];
  const GLYPHS = {
    ' ': [0x000, 0x000, 0x000, 0x000, 0x000, 0x000], "'": [0x000, 0x000, 0x007, 0x007, 0x000, 0x000],
    '*': [0x092, 0x054, 0x038, 0x038, 0x054, 0x092], '+': [0x010, 0x010, 0x07e, 0x07e, 0x010, 0x010],
    ';': [0x000, 0x100, 0x1c6, 0x0c6, 0x000, 0x000], ',': [0x000, 0x100, 0x1c0, 0x0c0, 0x000, 0x000], '-': [0x010, 0x010, 0x010, 0x010, 0x010, 0x010],
    '.': [0x000, 0x000, 0x0c0, 0x0c0, 0x000, 0x000], '/': [0x180, 0x040, 0x020, 0x010, 0x00c, 0x003],
    0: [0x0fe, 0x141, 0x121, 0x119, 0x105, 0x0fe], 1: [0x100, 0x102, 0x1ff, 0x1ff, 0x100, 0x100],
    2: [0x182, 0x141, 0x121, 0x111, 0x109, 0x106], 3: [0x082, 0x101, 0x111, 0x111, 0x111, 0x0ee],
    4: [0x030, 0x028, 0x024, 0x022, 0x1ff, 0x020], 5: [0x08f, 0x109, 0x109, 0x109, 0x109, 0x0f1],
    6: [0x0fe, 0x109, 0x109, 0x109, 0x109, 0x0f2], 7: [0x001, 0x001, 0x1c1, 0x031, 0x00d, 0x003],
    8: [0x0ee, 0x111, 0x111, 0x111, 0x111, 0x0ee], 9: [0x08e, 0x111, 0x111, 0x111, 0x111, 0x0fe],
    ':': [0x000, 0x000, 0x0c6, 0x0c6, 0x000, 0x000], '<': [0x010, 0x028, 0x044, 0x082, 0x101, 0x000],
    '=': [0x044, 0x044, 0x044, 0x044, 0x044, 0x044], '>': [0x000, 0x101, 0x082, 0x044, 0x028, 0x010],
    '?': [0x002, 0x001, 0x1a1, 0x1b1, 0x009, 0x006], A: [0x1fc, 0x022, 0x021, 0x021, 0x022, 0x1fc],
    B: [0x1ff, 0x111, 0x111, 0x111, 0x111, 0x0ee], C: [0x0fe, 0x101, 0x101, 0x101, 0x101, 0x082],
    D: [0x1ff, 0x101, 0x101, 0x101, 0x101, 0x0fe], E: [0x1ff, 0x111, 0x111, 0x111, 0x111, 0x101],
    F: [0x1ff, 0x011, 0x011, 0x011, 0x011, 0x001], G: [0x0fe, 0x101, 0x101, 0x111, 0x111, 0x0f2],
    H: [0x1ff, 0x010, 0x010, 0x010, 0x010, 0x1ff], I: [0x000, 0x101, 0x1ff, 0x1ff, 0x101, 0x000],
    J: [0x0c0, 0x100, 0x100, 0x101, 0x1ff, 0x0ff], K: [0x1ff, 0x010, 0x028, 0x044, 0x082, 0x101],
    L: [0x1ff, 0x100, 0x100, 0x100, 0x100, 0x100], M: [0x1ff, 0x006, 0x00c, 0x00c, 0x006, 0x1ff],
    N: [0x1ff, 0x006, 0x00c, 0x010, 0x020, 0x1ff], O: [0x0fe, 0x101, 0x101, 0x101, 0x101, 0x0fe],
    P: [0x1ff, 0x011, 0x011, 0x011, 0x011, 0x00e], Q: [0x0fe, 0x101, 0x101, 0x141, 0x081, 0x17e],
    R: [0x1ff, 0x011, 0x011, 0x031, 0x051, 0x18e], S: [0x08e, 0x111, 0x111, 0x111, 0x111, 0x0e2],
    T: [0x001, 0x001, 0x1ff, 0x1ff, 0x001, 0x001], U: [0x0ff, 0x100, 0x100, 0x100, 0x100, 0x0ff],
    V: [0x03f, 0x0c0, 0x100, 0x100, 0x0c0, 0x03f], W: [0x1ff, 0x060, 0x030, 0x030, 0x060, 0x1ff],
    X: [0x183, 0x06c, 0x010, 0x010, 0x06c, 0x183], Y: [0x003, 0x00c, 0x1f0, 0x1f0, 0x00c, 0x003],
    Z: [0x1c1, 0x121, 0x111, 0x109, 0x105, 0x103], '_': [0x100, 0x100, 0x100, 0x100, 0x100, 0x100]};

  /** the 6 columns of a character; small letters are drawn as capitals */
  const glyph = c => GLYPHS[c.toUpperCase()] ?? UNKNOWN;

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // spectrogram.js -- a picture of a recording like the waterfall of WSJT-X: frequency from
  // left to right, time from top to bottom, with a box and a label for each message.

  const {SPEC_BINS, SPEC_DF, SPEC_FFT, SPEC_STEP} = C;
  const clamp = (v, low, high) => Math.min(Math.max(v, low), high);

  /** settings of the picture and their defaults */
  const SPECTROGRAM_DEFAULTS = {
    low: LOW_FREQUENCY, high: HIGH_FREQUENCY,          // Hz
    darkest: DARKEST_DB, brightest: BRIGHTEST_DB,      // dB relative to the noise
    rowPixels: ROW_PIXELS,                 // height of each 0.04 s of time
    evenOut: false,                          // take out level changes over time
    boxes: true, labels: true, ruler: true, syncCurve: true,
    syncMax: SYNC_MAXIMUM, syncHeight: SYNC_HEIGHT,     // value at the top of the curve, and its height in pixels
    noise: null                              // level of each column, instead of the one of this recording
  };

  // ---- palette ---------------------------------------------------------------------------

  const palette = new Uint8Array(RGB*PALETTE_SIZE);
  for (let i = 0; i < GRADIENT_SIZE; i++) {
    const t = i/(GRADIENT_SIZE - 1), k = clamp(GRADIENT.findIndex(point => t <= point[0]), 1, GRADIENT.length - 1);
    const [t0, ...a] = GRADIENT[k - 1], [t1, ...b] = GRADIENT[k];
    palette.set(a.map((v, j) => Math.floor(v + (t - t0)/(t1 - t0)*(b[j] - v) + 0.5)), RGB*i);
  }
  for (const [colour, rgb] of [[COL_RULER, RGB_RULER], [COL_TICK, RGB_TICK], [COL_TEXT, RGB_TEXT], [COL_TEXT_BACK, RGB_TEXT_BACK],
    [COL_BOX, RGB_BOX], [COL_SYNC, RGB_SYNC], [COL_THRESHOLD, RGB_THRESHOLD]]) {
    palette.set(rgb, RGB*colour);
  }

  // ---- drawing ---------------------------------------------------------------------------

  class Picture {
    constructor(width, height) {
      this.width = width;
      this.height = height;
      this.pixels = new Uint8Array(width*height);
    }
    /** fills a rectangle, both corners included, as far as it is in the picture */
    fill(x0, y0, x1, y1, colour) {
      for (let y = Math.max(y0, 0); y <= Math.min(y1, this.height - 1); y++) {
        for (let x = Math.max(x0, 0); x <= Math.min(x1, this.width - 1); x++) this.pixels[y*this.width + x] = colour;
      }
    }
    text(x, y, text, colour) {
      [...text].forEach((c, n) => glyph(c).forEach((column, i) => {
        const at = x + n*GLYPH_ADVANCE + i;
        for (let j = 0; j < GLYPH_HEIGHT; j++) if (column >> j & 1) this.fill(at, y + j, at, y + j, colour);
      }));
    }
  }

  // ---- levels ----------------------------------------------------------------------------

  const nth = (values, n) => values.slice().sort()[n];

  /** Noise level of each bin. A signal lasts 12.6 of the 15 s, so the lowest tenth of the
   * values of a bin are from the gap between transmissions. The power of noise is distributed
   * exponentially, so that its mean follows from the 10th percentile. */
  function noiseLevels(power, rows, width) {
    const total = Float32Array.from({length: rows}, (_, r) => power.subarray(r*width, (r + 1)*width).reduce((a, b) => a + b, 0));
    // recordings can have parts of digital silence, which are no measure of the noise
    const least = nth(total, rows - 1 - (rows >> 1))*SILENT_ROW;
    let used = [...total.keys()].filter(r => total[r] > least);
    if (used.length < MIN_ROWS) used = [...total.keys()];
    const rank = Math.max(Math.trunc(used.length/NOISE_QUANTILE), 1), column = new Float32Array(used.length);
    return Float64Array.from({length: width}, (_, x) => {
      used.forEach((r, i) => { column[i] = power[r*width + x]; });
      return Math.max(nth(column, rank), TINY_POWER)*P10_TO_MEAN;
    });
  }

  /** The first and last sample to use: without the digital silence at both ends and half a
   * window more, because a hard cut spreads over all frequencies. */
  function usedSamples(samples) {
    let first = 0, last = samples.length - 1;
    while (first < samples.length && samples[first] === 0) first++;
    while (last > first && samples[last] === 0) last--;
    return last - first + 1 < MIN_FFTS*SPEC_FFT ? [0, samples.length - 1] : [first + SPEC_BINS, last - SPEC_BINS];
  }

  /** Draws a recording.
   *   samples: see Decoder.decode
   *   messages: with boxes and labels, as from Decoder.decode; the label is their index and text
   *   sync: Decoder.sync, for the curve at the bottom
   *   settings: see SPECTROGRAM_DEFAULTS
   * Returns {width, height, pixels, palette}, or null if there is nothing to draw. Also
   * start: time in s in the middle of the first row, and levels, for each column: {freq, noise, mean, max}. */
  function drawSpectrogram(samples, messages = [], sync = null, settings = {}) {
    const set = {...SPECTROGRAM_DEFAULTS, ...settings};
    const rowPixels = clamp(Math.trunc(set.rowPixels), 1, ROW_PIXELS_MAX);
    const low = Math.max(Math.round(set.low/SPEC_DF), 0), high = Math.min(Math.round(set.high/SPEC_DF), SPEC_BINS), width = high - low;
    const audio = Float32Array.from(samples), [first, last] = usedSamples(audio);
    if (!(samples instanceof Int16Array)) audio.forEach((v, i) => { audio[i] = v*SAMPLE_MAX; });
    const rows = Math.floor((last - first + 1 - SPEC_FFT)/SPEC_STEP) + 1;
    if (!(width > 0) || rows < 2) return null;
    const bottom = rows*rowPixels, picture = new Picture(width, bottom + (set.ruler ? RULER_HEIGHT : 0));

    const spectrum = new PowerSpectrum(SPEC_FFT), window = nuttallWindow(SPEC_FFT), line = new Float32Array(SPEC_BINS + 1);
    const power = new Float32Array(rows*width);
    for (let r = 0; r < rows; r++) {
      spectrum.run(audio, first + r*SPEC_STEP, SPEC_FFT, window, line, 1, SPEC_BINS, 1);
      line[0] = spectrum.zero;
      power.set(line.subarray(low, high), r*width);
    }
    const noise = set.noise ?? noiseLevels(power, rows, width);
    const levels = Array.from(noise, (level, x) => {
      let sum = 0, max = 0;
      for (let r = 0; r < rows; r++) { const v = power[r*width + x]; sum += v; max = Math.max(max, v); }
      return {freq: (low + x)*SPEC_DF, noise: level, mean: sum/rows, max};
    });

    const span = set.brightest - set.darkest > 0 ? set.brightest - set.darkest : 1, db = new Float32Array(width);
    for (let r = 0; r < rows; r++) {
      for (let x = 0; x < width; x++) db[x] = DB_PER_BEL*Math.log10(Math.max(power[r*width + x], TINY_POWER)/noise[x]);
      const offset = set.evenOut ? nth(db, width >> 1) + MEDIAN_DB : 0;
      for (let x = 0; x < width; x++) {
        const colour = Math.floor(clamp((db[x] - offset - set.darkest)/span, 0, 1)*(GRADIENT_SIZE - 1) + 0.5);
        for (let k = 0; k < rowPixels; k++) picture.pixels[(r*rowPixels + k)*width + x] = colour;
      }
    }
    if (set.ruler) drawRuler(picture, bottom, low);
    drawMessages(picture, bottom, low, messages, set, time => Math.trunc((time*SAMPLE_RATE$1 - first)/SPEC_STEP + 0.5)*rowPixels, rowPixels);
    if (set.syncCurve && sync) drawSync(picture, bottom, low, sync, set);
    return {width, height: picture.height, pixels: picture.pixels, palette, start: (first + SPEC_BINS)/SAMPLE_RATE$1, levels};
  }

  function drawRuler(picture, bottom, low) {
    picture.fill(0, bottom, picture.width - 1, picture.height - 1, COL_RULER);
    for (let hz = 0; hz <= RULER_END; hz += TICK) {
      const x = Math.round(hz/SPEC_DF) - low, labelled = hz % TICK_LABEL === 0;
      if (x < 0 || x >= picture.width) continue;
      picture.fill(x, bottom, x, bottom + (labelled ? TICK_LEN_LABEL : TICK_LEN) - 1, COL_TICK);
      if (!labelled) continue;
      const text = String(hz), size = text.length*GLYPH_ADVANCE;
      picture.text(Math.min(Math.max(x - ((size - 1) >> 1), 0), picture.width - size), bottom + RULER_TEXT_Y, text, COL_TICK);
    }
  }

  function drawMessages(picture, bottom, low, messages, set, rowAt, rowPixels) {
    const signalWidth = Math.round(TONES$4*BAUD$1/SPEC_DF), signalHeight = Math.trunc(SIGNAL_SAMPLES$1/SPEC_STEP + 0.5)*rowPixels;
    const places = messages.map(({message, freq, dt}, index) => ({
      text: `${index} ${message}`.slice(0, LABEL_CHARS).trimEnd(),
      x: Math.round(freq/SPEC_DF) - low, y: clamp(rowAt(dt + NOMINAL_START), 0, bottom - 1)
    })).filter(({x}) => x >= 0 && x < picture.width);
    if (set.boxes) {
      for (const {x, y} of places) {
        const x0 = Math.max(x - 1, 0), x1 = Math.min(x + signalWidth, picture.width - 1);
        const y0 = Math.max(y - 1, 0), y1 = Math.min(y + signalHeight, bottom - 1);
        picture.fill(x0, y0, x1, y0, COL_BOX);
        picture.fill(x0, y1, x1, y1, COL_BOX);
        picture.fill(x0, y0, x0, y1, COL_BOX);
        picture.fill(x1, y0, x1, y1, COL_BOX);
      }
    }
    if (!set.labels) return;
    let next = 0;                            // labels are staggered so that they do not cover each other
    for (const {text, x, y} of places) {
      const top = Math.max(y, next), size = text.length*GLYPH_ADVANCE;
      next = top + LABEL_STEP;
      if (top < 1 || top + GLYPH_HEIGHT >= bottom) continue;
      let left = x + signalWidth + LABEL_GAP, shown = text;
      if (left + size + 1 >= picture.width) left = picture.width - size - 2;
      if (left < 1) {
        left = 1;
        if (size > picture.width - LABEL_EDGE) shown = text.slice(0, Math.trunc((picture.width - LABEL_EDGE)/GLYPH_ADVANCE));
      }
      picture.fill(left - 1, top - 1, left + shown.length*GLYPH_ADVANCE, Math.min(top + GLYPH_HEIGHT, bottom - 1), COL_TEXT_BACK);
      picture.text(left, top, shown, COL_TEXT);
    }
  }

  /** The match with the sync tones at each frequency, and the threshold for candidates. */
  function drawSync(picture, bottom, low, {match, low: from, threshold}, set) {
    if (Math.trunc(set.syncHeight) <= SYNC_MIN_HEIGHT) return;
    const height = Math.min(Math.trunc(set.syncHeight), bottom >> 1), base = bottom - 1, top = base - height;
    const full = set.syncMax > SYNC_MIN_SCALE ? set.syncMax : SPECTROGRAM_DEFAULTS.syncMax;
    for (let i = top*picture.width; i < bottom*picture.width; i++) picture.pixels[i] = Math.trunc(picture.pixels[i]/SYNC_DIM);
    const heightOf = v => base - Math.trunc(v/full*height + 0.5), line = heightOf(threshold);
    for (let x = 0; x < picture.width && line >= top; x += SYNC_DASH) {
      if (x + low - from in match) picture.fill(x, line, x, line, COL_THRESHOLD);        // only where it was searched
    }
    let before = null;
    for (let x = 0; x < picture.width; x++) {
      const v = match[x + low - from] ?? NaN;
      if (Number.isNaN(v)) { before = null; continue; }
      const y = Math.max(heightOf(clamp(v, 0, full)), top);
      picture.fill(x, Math.min(y, before ?? y), x, Math.max(y, before ?? y), COL_SYNC);
      before = y;
    }
  }

  // Part of express8js. License: GPL-3.0-only, see LICENSE; credits and additional terms: see NOTICE.
  // browser.js -- what programs can import in a browser: all of common.js, and the decoder with workers.

  class ParallelDecoder extends ParallelDecoder$1 {
    constructor(options) { super({createWorker, ...options}); }
  }

  exports.Callsigns = Callsigns;
  exports.Countries = Countries;
  exports.Decoder = Decoder;
  exports.Memory = Memory;
  exports.MessageError = MessageError;
  exports.ParallelDecoder = ParallelDecoder;
  exports.Resampler = Resampler;
  exports.SPECTROGRAM_DEFAULTS = SPECTROGRAM_DEFAULTS;
  exports.decode = decode;
  exports.drawSpectrogram = drawSpectrogram;
  exports.encode = encode;
  exports.messageJson = messageJson;
  exports.messageTones = messageTones;
  exports.readWav = readWav;
  exports.resample = resample;
  exports.senderOf = senderOf;
  exports.startHelper = startHelper;
  exports.writeWav = writeWav;

  return exports;

})({});
return library; };
var express8js = createExpress8js();
