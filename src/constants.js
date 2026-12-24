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
export const FILTER_BLOCKS = FILTER_LEN/SUB_BLOCK;
export const PHASE_BLOCK = 32;             // samples per phase block
export const PULSE_FLAT = 1e-9;            // a pulse counts as over when its phase is this near to its end
export const TRIALS = 3;                   // start times compared by the refinement
export const TRIAL_STEP = 90;              // samples between them
export const TRIAL_FFT = 45000;            // half the real FFT that measures the rest ...
export const TRIAL_FFT_FIX = 90000;        //   ... and with the corrected refinement

// ==== 3  decoder settings ====================================================

export const DEPTH_FAST = 1;
export const DEPTH_NORMAL = 2;
export const DEPTH_DEEP = 3;

// the middle stage uses the first 13.5 s of the audio
export const MIDDLE_SAMPLES = 47*3456;
export const EARLY_MAX_DT = 0.396;         // s: later signals are not complete at the middle stage
export const PASSES_FAST = 2;              // passes per stage at depth 1 ...
export const PASSES_FULL = 3;              //   ... and at depths 2 and 3
export const MAX_PASSES = 10;              // searches per recording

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
export const SYNC_LAG_MAX = 62;
export const SYNC_LAG_NEAR = 10;
export const SYNC_LAG_START = 12;          // lag 0 is a start 0.5 s into the slot
export const SYNC_PERCENTILE = 0.40;       // the bin that stands for no signal
export const MAX_PRE_CANDIDATES = 1000;    // candidates before duplicates are removed
export const MAX_CANDIDATES = 600;         //   ... and after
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
export const LLR_LIMIT = 3.0e38;           // anything larger is no number
export const MAX_HARD_ERRORS = 36;
export const SNR_MIN = -24;                // dB
export const SNR_BANDWIDTH_DB = 27;        // from a tone's bandwidth to 2500 Hz
export const SNR_NOISE_SCALE = 3.0e6;
export const SNR_RATIO_MIN = 0.1;          // below this ...
export const SNR_RATIO_FLOOR = 0.001;      //   ... the ratio counts as this
export const QUAL_SCALE = 60;              // quality = 1 - (errors + distance)/60
export const REUSE_CHANGE = 1e-8;          // a failed candidate is tried again if its band
                                           // changed by more than this share of its energy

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

// ordered-statistics decoding
export const OSD_TRIES_DEEP = 2;           // sets of soft bits tried at depth 3
export const OSD_PIVOT_EXTRA = 20;         // columns past LDPC_K searched for a pivot
export const OSD_TEST_BITS = 40;           // parity bits looked at first ...
export const OSD_MAX_ERRORS = 12;          //   ... and the most errors allowed in them
export const OSD_HASH_BITS = 14;           // parity bits hashed to find triples

// a-priori decoding: the types of known message
export const AP_CQ = 1;                    // CQ ??? ???
export const AP_MYCALL = 2;                // MyCall ??? ???
export const AP_BOTH_CALLS = 3;            // MyCall DxCall ???
export const AP_RRR = 4;                   // MyCall DxCall RRR
export const AP_73 = 5;
export const AP_RR73 = 6;
export const AP_TYPES = [                  // tried in each QSO state
  [AP_CQ, AP_MYCALL], [AP_MYCALL, AP_BOTH_CALLS], [AP_MYCALL, AP_BOTH_CALLS],
  [AP_BOTH_CALLS, AP_RRR, AP_73, AP_RR73], [AP_BOTH_CALLS, AP_RRR, AP_73, AP_RR73],
  [AP_BOTH_CALLS, AP_CQ, AP_MYCALL]];
export const AP_WIDTH = 75;                // Hz around the QSO frequency
export const AP_LLR_GAIN = 1.01;
export const AP_CALL_BITS = 29;            // a callsign and its /R or /P
export const AP_DUMMY_CALL = 'KA1ABC';     // stands for an unknown second callsign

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
export const HASH_CHARS = ' 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ/';
export const HASH_FILE_HEADER = '# express8c hashtable v1';     // the same file as the C version's

export const CALL_CHARS_1 = ' 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const CALL_CHARS_2 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const CALL_CHARS_3 = '0123456789';
export const CALL_CHARS_4 = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const FREE_TEXT_CHARS = ' 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ+-./?';
export const UNKNOWN_CALL = '<...>';
export const PLACEHOLDER_CALL = 'QU1RK';

// ==== 5  message fields ======================================================

// message types: i3, and n3 when i3 is 0
export const N3_BIT = 71;                  // their place in the message
export const I3_BIT = 74;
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

// grid locators
export const GRID4_BITS = 15;
export const GRID6_BITS = 25;
export const MAX_GRID4 = 32400;            // 18*18*10*10; larger values are reports
export const MAX_GRID6 = 18662400;         // 18*18*10*10*24*24
export const SUBSQUARES = 24;              // A to X
export const SUBSQUARES_OPT = 25;          //   ... or none

// reports, after MAX_GRID4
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

export const DXP_REPORT_BITS = 5;          // DXpedition: (dB + 30)/2
export const DXP_REPORT_OFFSET = 30;
export const DXP_REPORT_MAX = 31;
export const FD_TX_BITS = 4;               // ARRL Field Day
export const FD_TX_PER_TYPE = 16;
export const FD_TX_MAX = 32;
export const FD_CLASS_BITS = 3;
export const FD_SECTION_BITS = 7;
export const TELEMETRY_DIGITS = 18;        // hexadecimal
export const TELEMETRY_GROUP = 6;
export const TELEMETRY_BITS = [23, 24, 24];
export const WSPR_DBM_BITS = 5;            // WSPR-type messages
export const WSPR_DBM_MAX = 60;
export const WSPR_DBM_SCALE = 0.3;
export const WSPR_PREFIX_BITS = 16;
export const WSPR_PREFIXES = 46656;        // 36^3; larger values are suffixes
export const WSPR_KIND_BIT = 48;           // two bits that tell the kinds apart
export const RTTY_STATE_BASE = 8000;       // RTTY Roundup; smaller values are serial numbers
export const RTTY_REPORT_BITS = 3;
export const RTTY_REPORT_MAX = 7;
export const RTTY_REPORT_BASE = 529;       // 529 to 599 are sent as 0 to 7
export const RTTY_EXCH_BITS = 13;
export const NONSTD_ENDS = ['', ' RRR', ' RR73', ' 73'];      // nonstandard callsigns
export const NONSTD_REPORT_BITS = 2;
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
export const SAMPLE_MAX = 32767;

// ==== 7  exit codes of the programs ==========================================

export const EXIT_OK = 0;
export const EXIT_BAD_INPUT = 1;           // decoder: the WAV; encoder: an option
export const EXIT_USAGE = 2;
export const EXIT_NOT_POSSIBLE = 51;       // the message cannot be sent as FT8
export const EXIT_OUTPUT = 60;
export const EXIT_INPUT = 70;
export const EXIT_MESSAGE_COUNT = 255;
export const MAX_RESULTS = 128;            // messages printed by the decoder

// ==== 8  spectrogram =========================================================

// noise reference
export const P10_TO_MEAN = 1/0.105361;     // 10th percentile of noise power to its mean
export const MEDIAN_DB = 1.6;              // median of noise, dB below the mean
export const SILENT_ROW = 1e-6;            // a row is silent below this share of the median
export const MIN_ROWS = 8;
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
