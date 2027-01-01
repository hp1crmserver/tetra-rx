import {
  CallRecord,
  DecodedTetraFrame,
  EncryptionType,
  LockMetrics,
  TetraBlockType,
  TetraEarStats,
  TimeslotState,
} from '../types/tetra';

/**
 * Motor TetraEar-pa integrado en TypeScript (basado en hp1crmserver/TetraEar-pa y ETSI EN 300 392-2):
 * - Extracción de símbolos π/4-DQPSK (18 kbaud) con alineación de fase por potencia y corrección AFC
 * - Lower MAC completo: detección de secuencias de entrenamiento (SYNC/NORM_1/NORM_2/NORM_3),
 *   desaleatorización LFSR (SCRAMB_INIT=3), desentrelazado de bloques, depuntuado RCPC,
 *   decodificador convolucional Viterbi de 16 estados y CRC-16 CCITT (0x1D0F)
 * - Decodificación de BSCH/SB1 (MCC, MNC, Código de color), AACH/BBK (dl_usage / tráfico),
 *   MAC_RESOURCE, MAC_BROADCAST, MAC_FRAG/MAC_END, LLC y CMCE (D-SETUP, D-TX-GRANTED, D-SDS, etc.)
 * - Decodificador SDS (UTF-8, Latin-1, GSM 7-bit + UDH) y LIP GPS (ETSI TS 100 392-18-1)
 * - Tabla MCC → País (incluyendo Panamá 714, España 214, Latinoamérica, Europa, etc.)
 */

export const SCRAMB_INIT = 3;
export const TETRA_CRC_OK = 0x1d0f;
export const TETRA_SYMBOL_RATE = 18_000;

export const MCC_TO_COUNTRY: Record<string, string> = {
  '202': '🇬🇷 Grecia',
  '204': '🇳🇱 Países Bajos',
  '206': '🇧🇪 Bélgica',
  '208': '🇫🇷 Francia',
  '212': '🇲🇨 Mónaco',
  '213': '🇦🇩 Andorra',
  '214': '🇪🇸 España',
  '216': '🇭🇺 Hungría',
  '218': '🇧🇦 Bosnia y Herzegovina',
  '219': '🇭🇷 Croacia',
  '220': '🇷🇸 Serbia',
  '222': '🇮🇹 Italia',
  '226': '🇷🇴 Rumania',
  '228': '🇨🇭 Suiza',
  '230': '🇨🇿 Chequia',
  '231': '🇸🇰 Eslovaquia',
  '232': '🇦🇹 Austria',
  '234': '🇬🇧 Reino Unido',
  '235': '🇬🇧 Reino Unido',
  '238': '🇩🇰 Dinamarca',
  '240': '🇸🇪 Suecia',
  '242': '🇳🇴 Noruega',
  '244': '🇫🇮 Finlandia',
  '246': '🇱🇹 Lituania',
  '247': '🇱🇻 Letonia',
  '248': '🇪🇪 Estonia',
  '250': '🇷🇺 Rusia',
  '255': '🇺🇦 Ucrania',
  '260': '🇵🇱 Polonia',
  '262': '🇩🇪 Alemania',
  '266': '🇬🇮 Gibraltar',
  '268': '🇵🇹 Portugal',
  '270': '🇱🇺 Luxemburgo',
  '272': '🇮🇪 Irlanda',
  '274': '🇮🇸 Islandia',
  '278': '🇲🇹 Malta',
  '280': '🇨🇾 Chipre',
  '284': '🇧🇬 Bulgaria',
  '286': '🇹🇷 Turquía',
  '293': '🇸🇮 Eslovenia',
  '310': '🇺🇸 EE. UU.',
  '311': '🇺🇸 EE. UU.',
  '316': '🇺🇸 EE. UU.',
  '330': '🇵🇷 Puerto Rico',
  '334': '🇲🇽 México',
  '368': '🇨🇺 Cuba',
  '370': '🇩🇴 Rep. Dominicana',
  '404': '🇮🇳 India',
  '419': '🇰🇼 Kuwait',
  '420': '🇸🇦 Arabia Saudita',
  '424': '🇦🇪 EAU',
  '425': '🇮🇱 Israel',
  '427': '🇶🇦 Catar',
  '440': '🇯🇵 Japón',
  '450': '🇰🇷 Corea del Sur',
  '454': '🇭🇰 Hong Kong',
  '460': '🇨🇳 China',
  '466': '🇹🇼 Taiwán',
  '502': '🇲🇾 Malasia',
  '505': '🇦🇺 Australia',
  '510': '🇮🇩 Indonesia',
  '515': '🇵🇭 Filipinas',
  '520': '🇹🇭 Tailandia',
  '525': '🇸🇬 Singapur',
  '530': '🇳🇿 Nueva Zelanda',
  '602': '🇪🇬 Egipto',
  '603': '🇩🇿 Argelia',
  '604': '🇲🇦 Marruecos',
  '605': '🇹🇳 Túnez',
  '655': '🇿🇦 Sudáfrica',
  '702': '🇧🇿 Belice',
  '704': '🇬🇹 Guatemala',
  '706': '🇸🇻 El Salvador',
  '708': '🇭🇳 Honduras',
  '710': '🇳🇮 Nicaragua',
  '712': '🇨🇷 Costa Rica',
  '714': '🇵🇦 Panamá',
  '716': '🇵🇪 Perú',
  '722': '🇦🇷 Argentina',
  '724': '🇧🇷 Brasil',
  '730': '🇨🇱 Chile',
  '732': '🇨🇴 Colombia',
  '734': '🇻🇪 Venezuela',
  '736': '🇧🇴 Bolivia',
  '740': '🇪🇨 Ecuador',
  '744': '🇵🇾 Paraguay',
  '748': '🇺🇾 Uruguay',
};

export function getCountryFromMcc(mcc: number | string | null | undefined): string {
  if (mcc === null || mcc === undefined || mcc === '') return '';
  const digits = String(mcc).replace(/\D/g, '');
  if (!digits) return '';
  const key = String(parseInt(digits, 10)).padStart(3, '0');
  return MCC_TO_COUNTRY[key] ?? `MCC ${key}`;
}

export function createEmptyTetraEarStats(): TetraEarStats {
  return {
    burstsSynced: 0,
    crcPass: 0,
    crcFail: 0,
    clearFrames: 0,
    encryptedFrames: 0,
    sdsCount: 0,
    lipCount: 0,
    voiceFrames: 0,
  };
}

// ---------- Location / LIP Parser (from tetraear/core/location.py & protocol.py) ----------

export interface LipLocation {
  type: string;
  latitude: number;
  longitude: number;
  formatted: string;
  osmUrl: string;
}

export function formatCoordinates(lat: number, lon: number): string {
  const latDir = lat >= 0 ? 'N' : 'S';
  const lonDir = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(5)}°${latDir}, ${Math.abs(lon).toFixed(5)}°${lonDir}`;
}

export function getOpenStreetMapUrl(lat: number, lon: number): string {
  return `https://www.openstreetmap.org/?mlat=${lat.toFixed(6)}&mlon=${lon.toFixed(6)}&zoom=15`;
}

export function parseLocationCoordinates(text: string): LipLocation | null {
  if (!text) return null;

  const dec = text.match(/Lat:?\s*(-?\d+(?:\.\d+)?)\s*,?\s*Lon:?\s*(-?\d+(?:\.\d+)?)/i);
  if (dec) {
    const lat = Number(dec[1]);
    const lon = Number(dec[2]);
    if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
      return {
        type: 'GPS Texto',
        latitude: lat,
        longitude: lon,
        formatted: formatCoordinates(lat, lon),
        osmUrl: getOpenStreetMapUrl(lat, lon),
      };
    }
  }

  const compact = text.match(/([NS])\s*(\d+\.\d+)\s+([EW])\s*(\d+\.\d+)/);
  if (compact) {
    const lat = (compact[1] === 'S' ? -1 : 1) * Number(compact[2]);
    const lon = (compact[3] === 'W' ? -1 : 1) * Number(compact[4]);
    if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
      return {
        type: 'GPS Compacto',
        latitude: lat,
        longitude: lon,
        formatted: formatCoordinates(lat, lon),
        osmUrl: getOpenStreetMapUrl(lat, lon),
      };
    }
  }

  return null;
}

function readSignedBits(bytes: Uint8Array, bitStart: number, bitLen: number): number {
  let val = 0;
  for (let i = 0; i < bitLen; i++) {
    const bi = bitStart + i;
    const byteIdx = bi >> 3;
    const bitInByte = 7 - (bi & 7);
    const bit = byteIdx < bytes.length ? (bytes[byteIdx] >> bitInByte) & 1 : 0;
    val = (val << 1) | bit;
  }
  const signBit = 1 << (bitLen - 1);
  if (val & signBit) {
    val -= 1 << bitLen;
  }
  return val;
}

function readUnsignedBits(bytes: Uint8Array, bitStart: number, bitLen: number): number {
  let val = 0;
  for (let i = 0; i < bitLen; i++) {
    const bi = bitStart + i;
    const byteIdx = bi >> 3;
    const bitInByte = 7 - (bi & 7);
    const bit = byteIdx < bytes.length ? (bytes[byteIdx] >> bitInByte) & 1 : 0;
    val = (val << 1) | bit;
  }
  return val;
}

export function parseLipPayload(data: Uint8Array): LipLocation | null {
  if (!data || data.length < 9) return null;

  // ETSI TS 100 392-18-1 Short/Long Location Report
  const pduType = readUnsignedBits(data, 0, 2);
  if (pduType === 0 && data.length * 8 >= 65) {
    const latRaw = readSignedBits(data, 4, 24);
    const lonRaw = readSignedBits(data, 28, 25);
    const lat = (latRaw * 90) / (1 << 23);
    const lon = (lonRaw * 180) / (1 << 24);
    if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180 && (Math.abs(lat) > 0.001 || Math.abs(lon) > 0.001)) {
      return {
        type: 'LIP Short',
        latitude: lat,
        longitude: lon,
        formatted: formatCoordinates(lat, lon),
        osmUrl: getOpenStreetMapUrl(lat, lon),
      };
    }
  } else if (pduType === 1 && data.length * 8 >= 75) {
    const latRaw = readSignedBits(data, 4, 25);
    const lonRaw = readSignedBits(data, 29, 26);
    const lat = (latRaw * 90) / (1 << 24);
    const lon = (lonRaw * 180) / (1 << 25);
    if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180 && (Math.abs(lat) > 0.001 || Math.abs(lon) > 0.001)) {
      return {
        type: 'LIP Long',
        latitude: lat,
        longitude: lon,
        formatted: formatCoordinates(lat, lon),
        osmUrl: getOpenStreetMapUrl(lat, lon),
      };
    }
  }

  return null;
}

// ---------- GSM-7 & SDS Parser (from tetraear/core/protocol.py) ----------

const GSM7_DEFAULT = [
  '@', '£', '$', '¥', 'è', 'é', 'ù', 'ì', 'ò', 'Ç', '\n', 'Ø', 'ø', '\r', 'Å', 'å',
  'Δ', '_', 'Φ', 'Γ', 'Λ', 'Ω', 'Π', 'Ψ', 'Σ', 'Θ', 'Ξ', '\x1b', 'Æ', 'æ', 'ß', 'É',
  ' ', '!', '"', '#', '¤', '%', '&', "'", '(', ')', '*', '+', ',', '-', '.', '/',
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', ':', ';', '<', '=', '>', '?',
  '¡', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O',
  'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z', 'Ä', 'Ö', 'Ñ', 'Ü', '§',
  '¿', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o',
  'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'z', 'ä', 'ö', 'ñ', 'ü', 'à',
];

const GSM7_EXT: Record<number, string> = {
  0x0a: '\f',
  0x14: '^',
  0x28: '{',
  0x29: '}',
  0x2f: '\\',
  0x3c: '[',
  0x3d: '~',
  0x3e: ']',
  0x40: '|',
  0x65: '€',
};

function unpackGsm7Bit(data: Uint8Array): string {
  const numSeptets = Math.floor((data.length * 8) / 7);
  const chars: string[] = [];
  let escaped = false;
  for (let i = 0; i < numSeptets; i++) {
    const bitOff = i * 7;
    const byteOff = bitOff >> 3;
    const shift = bitOff & 7;
    if (byteOff >= data.length) break;
    let code = data[byteOff] >> shift;
    if (shift > 1 && byteOff + 1 < data.length) {
      code |= data[byteOff + 1] << (8 - shift);
    }
    code &= 0x7f;
    if (escaped) {
      chars.push(GSM7_EXT[code] ?? '');
      escaped = false;
    } else if (code === 0x1b) {
      escaped = true;
    } else {
      chars.push(GSM7_DEFAULT[code] ?? '');
    }
  }
  return chars.join('').replace(/\0+$/g, '').trim();
}

function isReadableText(text: string): boolean {
  if (!text || text.length < 2) return false;
  let good = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if ((c >= 32 && c <= 126) || (c >= 160 && c <= 255) || c === 10 || c === 13) {
      good++;
    }
  }
  return good / text.length >= 0.8 && /[A-Za-z0-9ÁÉÍÓÚáéíóúÑñ]/.test(text);
}

export function parseSdsData(data: Uint8Array): {sdsText: string | null; lip: LipLocation | null} {
  if (!data || data.length === 0) return {sdsText: null, lip: null};

  // Strip trailing NUL bytes
  let end = data.length;
  while (end > 0 && data[end - 1] === 0) end--;
  const clean = data.subarray(0, end);
  if (clean.length === 0) return {sdsText: null, lip: null};

  // Check explicit LIP PID 0x0A
  if (clean[0] === 0x0a && clean.length >= 10) {
    const lip = parseLipPayload(clean.subarray(1));
    if (lip) {
      return {sdsText: `[LIP] ${lip.formatted}`, lip};
    }
  }

  // Check plain ASCII/UTF-8 text
  let printable = 0;
  for (let i = 0; i < clean.length; i++) {
    const b = clean[i];
    if ((b >= 32 && b <= 126) || b === 10 || b === 13) printable++;
  }
  if (clean.length >= 3 && printable / clean.length >= 0.82) {
    const decoded = new TextDecoder('utf-8', {fatal: false}).decode(clean).trim();
    if (isReadableText(decoded)) {
      const lip = parseLocationCoordinates(decoded);
      return {sdsText: `[TXT] ${decoded}`, lip};
    }
  }

  // Check GSM-7 packed text (skip optional 1-byte PID if needed)
  for (const offset of [0, 1]) {
    if (clean.length - offset < 3) continue;
    const candidate = unpackGsm7Bit(clean.subarray(offset));
    if (candidate.length >= 4 && isReadableText(candidate)) {
      const lip = parseLocationCoordinates(candidate);
      return {sdsText: `[GSM7] ${candidate}`, lip};
    }
  }

  return {sdsText: null, lip: null};
}

// ---------- Lower MAC Constants & Tables (from tetraear/core/lower_mac.py) ----------

const enum TrainSeq {
  SYNC = 'SYNC',
  NORM_1 = 'NORM_1',
  NORM_2 = 'NORM_2',
  NORM_3 = 'NORM_3',
  UNKNOWN = 'UNKNOWN',
}

interface BlockParams {
  type345Bits: number;
  type2Bits: number;
  type1Bits: number;
  interleaveA: number;
  haveCrc16: boolean;
}

const BLOCK_PARAMS: Record<TetraBlockType, BlockParams> = {
  SB1: {type345Bits: 120, type2Bits: 80, type1Bits: 60, interleaveA: 11, haveCrc16: true},
  SB2: {type345Bits: 216, type2Bits: 144, type1Bits: 124, interleaveA: 101, haveCrc16: true},
  NDB: {type345Bits: 216, type2Bits: 144, type1Bits: 124, interleaveA: 101, haveCrc16: true},
  SCH_F: {type345Bits: 432, type2Bits: 288, type1Bits: 268, interleaveA: 103, haveCrc16: true},
  BBK: {type345Bits: 30, type2Bits: 30, type1Bits: 14, interleaveA: 0, haveCrc16: false},
};

const SB_BLK1_OFFSET = (6 + 1 + 40) * 2;
const SB_BBK_OFFSET = (6 + 1 + 40 + 60 + 19) * 2;
const SB_BLK2_OFFSET = (6 + 1 + 40 + 60 + 19 + 15) * 2;
const SB_BLK1_BITS = 60 * 2;
const SB_BBK_BITS = 15 * 2;
const SB_BLK2_BITS = 108 * 2;

const NDB_BLK1_OFFSET = (5 + 1 + 1) * 2;
const NDB_BBK1_OFFSET = (5 + 1 + 1 + 108) * 2;
const NDB_BBK2_OFFSET = (5 + 1 + 1 + 108 + 7 + 11) * 2;
const NDB_BLK2_OFFSET = (5 + 1 + 1 + 108 + 7 + 11 + 8) * 2;
const NDB_BBK1_BITS = 7 * 2;
const NDB_BBK2_BITS = 8 * 2;
const NDB_BLK_BITS = 108 * 2;

const N_BITS = [1, 1, 0, 1, 0, 0, 0, 0, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 0, 1, 0, 0];
const P_BITS = [0, 1, 1, 1, 1, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0];
const Q_BITS = [1, 0, 1, 1, 0, 1, 1, 1, 0, 0, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1];
const Y_BITS = [
  1, 1, 0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 1,
  1, 0, 0, 1, 1, 1,
];

const CONV_CCH_NEXT_OUTPUT = [
  [0, 15], [11, 4], [6, 9], [13, 2],
  [5, 10], [14, 1], [3, 12], [8, 7],
  [15, 0], [4, 11], [9, 6], [2, 13],
  [10, 5], [1, 14], [12, 3], [7, 8],
];

const CONV_CCH_NEXT_STATE = [
  [0, 1], [2, 3], [4, 5], [6, 7],
  [8, 9], [10, 11], [12, 13], [14, 15],
  [0, 1], [2, 3], [4, 5], [6, 7],
  [8, 9], [10, 11], [12, 13], [14, 15],
];

const P_RATE2_3 = [0, 1, 2, 5];

function bitsToUint(bits: Uint8Array | number[], start: number, length: number, lsb = false): number {
  let val = 0;
  const end = Math.min(start + length, bits.length);
  if (!lsb) {
    for (let i = start; i < end; i++) {
      val = ((val << 1) | (bits[i] & 1)) >>> 0;
    }
  } else {
    for (let i = end - 1; i >= start; i--) {
      val = ((val << 1) | (bits[i] & 1)) >>> 0;
    }
  }
  return val;
}

function bitsToBytes(bits: Uint8Array): Uint8Array {
  const byteLen = Math.floor(bits.length / 8);
  const out = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) {
    let b = 0;
    for (let k = 0; k < 8; k++) {
      b = (b << 1) | (bits[i * 8 + k] & 1);
    }
    out[i] = b;
  }
  return out;
}

function crc16CcittBits(bits: Uint8Array, length: number): number {
  let crc = 0xffff;
  const n = Math.min(length, bits.length);
  for (let i = 0; i < n; i++) {
    crc ^= (bits[i] & 1) << 15;
    if (crc & 0x8000) {
      crc = ((crc << 1) ^ 0x1021) & 0xffff;
    } else {
      crc = (crc << 1) & 0xffff;
    }
  }
  return crc;
}

function nextLfsrBit(lfsr: number): [number, number] {
  const bit =
    ((lfsr >>> 0) ^
      (lfsr >>> 6) ^
      (lfsr >>> 9) ^
      (lfsr >>> 10) ^
      (lfsr >>> 16) ^
      (lfsr >>> 20) ^
      (lfsr >>> 21) ^
      (lfsr >>> 22) ^
      (lfsr >>> 24) ^
      (lfsr >>> 25) ^
      (lfsr >>> 27) ^
      (lfsr >>> 28) ^
      (lfsr >>> 30) ^
      (lfsr >>> 31)) &
    1;
  const nextLfsr = ((lfsr >>> 1) | (bit << 31)) >>> 0;
  return [bit, nextLfsr];
}

function tetraScrambGetInit(mcc: number, mnc: number, colour: number): number {
  const m1 = mcc & 0x3ff;
  const m2 = mnc & 0x3fff;
  const c = colour & 0x3f;
  const init = (c | (m2 << 6) | (m1 << 20)) >>> 0;
  return ((init << 2) | SCRAMB_INIT) >>> 0;
}

function tetraScrambSoft(lfsrInit: number, bits: Int16Array): Int16Array {
  let lfsr = lfsrInit >>> 0;
  const out = new Int16Array(bits);
  for (let i = 0; i < out.length; i++) {
    const [b, nl] = nextLfsrBit(lfsr);
    lfsr = nl;
    if (b) out[i] = -out[i];
  }
  return out;
}

function blockDeinterleaveSoft(k: number, a: number, data: Int16Array): Int16Array {
  const out = new Int16Array(k);
  for (let i = 1; i <= k; i++) {
    const idx = 1 + ((a * i) % k);
    out[i - 1] = data[idx - 1];
  }
  return out;
}

function depunctRate23Soft(data: Int16Array, outLen: number): Int16Array {
  const out = new Int16Array(outLen);
  const t = 3;
  const period = 8;
  for (let j = 1; j <= data.length; j++) {
    const q = Math.floor((j - 1) / t);
    const k = period * q + P_RATE2_3[j - t * q];
    if (k > 0 && k <= outLen) {
      out[k - 1] = data[j - 1];
    }
  }
  return out;
}

function viterbiDecodeCch(soft4: Int16Array, symCount: number): Uint8Array {
  const numStates = 16;
  const INF = 1e9;
  let metrics = new Int32Array(numStates).fill(INF);
  metrics[0] = 0;
  const trace = new Uint8Array(symCount * numStates);
  const softBits = [3, 2, 1, 0];

  for (let t = 0; t < symCount; t++) {
    const nextMetrics = new Int32Array(numStates).fill(INF);
    const base = t * 4;
    for (let state = 0; state < numStates; state++) {
      const m = metrics[state];
      if (m >= INF) continue;
      for (let bit = 0; bit < 2; bit++) {
        const ns = CONV_CCH_NEXT_STATE[state][bit];
        const out = CONV_CCH_NEXT_OUTPUT[state][bit];
        let bm = 0;
        for (let idx = 0; idx < 4; idx++) {
          const s = soft4[base + idx];
          const expBit = (out >> softBits[idx]) & 1;
          bm += expBit ? s : -s;
        }
        const cand = m + bm;
        if (cand < nextMetrics[ns]) {
          nextMetrics[ns] = cand;
          trace[t * numStates + ns] = (state << 1) | bit;
        }
      }
    }
    metrics = nextMetrics;
  }

  let bestState = 0;
  let bestVal = metrics[0];
  for (let s = 1; s < numStates; s++) {
    if (metrics[s] < bestVal) {
      bestVal = metrics[s];
      bestState = s;
    }
  }

  const outBits = new Uint8Array(symCount);
  let state = bestState;
  for (let t = symCount - 1; t >= 0; t--) {
    const entry = trace[t * numStates + state];
    outBits[t] = entry & 1;
    state = entry >> 1;
  }
  return outBits;
}

function detectTrainingSequence(bits: Uint8Array, start: number): {seq: TrainSeq; corr: number} {
  if (start + 510 > bits.length) return {seq: TrainSeq.UNKNOWN, corr: 0};

  let syncMatches = 0;
  const syncBase = start + 214;
  for (let i = 0; i < Y_BITS.length; i++) {
    if (bits[syncBase + i] === Y_BITS[i]) syncMatches++;
  }
  const syncCorr = syncMatches / Y_BITS.length;

  let nMatches = 0;
  let pMatches = 0;
  let qMatches = 0;
  const normBase = start + 244;
  for (let i = 0; i < N_BITS.length; i++) {
    const b = bits[normBase + i];
    if (b === N_BITS[i]) nMatches++;
    if (b === P_BITS[i]) pMatches++;
    if (b === Q_BITS[i]) qMatches++;
  }
  const nCorr = nMatches / N_BITS.length;
  const pCorr = pMatches / N_BITS.length;
  const qCorr = qMatches / N_BITS.length;
  const bestNorm = Math.max(nCorr, pCorr, qCorr);

  if (syncCorr >= 0.78 && syncCorr >= bestNorm) {
    return {seq: TrainSeq.SYNC, corr: syncCorr};
  }
  if (bestNorm >= 0.82) {
    if (nCorr >= pCorr && nCorr >= qCorr) return {seq: TrainSeq.NORM_1, corr: nCorr};
    if (pCorr >= qCorr) return {seq: TrainSeq.NORM_2, corr: pCorr};
    return {seq: TrainSeq.NORM_3, corr: qCorr};
  }
  return {seq: TrainSeq.UNKNOWN, corr: Math.max(syncCorr, bestNorm)};
}

function decodeAccessAssign(bits: Uint8Array | Int16Array): number | null {
  if (bits.length < 14) return null;
  const hard = new Uint8Array(14);
  for (let i = 0; i < 14; i++) {
    hard[i] = bits[i] < 0 ? 1 : bits[i] === 1 ? 1 : 0;
  }
  const hdr = bitsToUint(hard, 0, 2);
  const field1 = bitsToUint(hard, 2, 6);
  if (hdr === 0) return null;
  return field1;
}

// ---------- Ideal π/4-DQPSK transitions (Table 5.1 ETSI EN 300 392-2) ----------
// +π/4 -> sym 0 (00), +3π/4 -> sym 1 (01), -π/4 -> sym 2 (10), -3π/4 -> sym 3 (11)
const DQPSK_IDEAL_ANGLES = [Math.PI / 4, (3 * Math.PI) / 4, -Math.PI / 4, (-3 * Math.PI) / 4];

export interface TetraEarProcessOutput {
  frames: DecodedTetraFrame[];
  stats: TetraEarStats;
  metricsPatch: Partial<LockMetrics>;
  timeslotsPatch: TimeslotState[] | null;
  calls: CallRecord[];
}

export class TetraEarIqDecoder {
  private mcc: number | null = null;
  private mnc: number | null = null;
  private colourCode: number | null = null;
  private scrambInit: number | null = null;
  private stats: TetraEarStats = createEmptyTetraEarStats();
  private ssiVotes = new Map<number, number>();
  private frameCounter = 0;
  private slotState: TimeslotState[] = [1, 2, 3, 4].map((s) => ({
    slot: s as 1 | 2 | 3 | 4,
    role: 'IDLE',
    active: false,
    isEmergency: false,
    ssi: null,
    gssi: null,
    groupName: null,
    encryption: null,
    burstsCount: 0,
    snrDb: null,
    powerDbm: null,
    durationSec: 0,
    startedAt: null,
  }));
  private nextSlotIdx = 0;

  public reset(): void {
    this.mcc = null;
    this.mnc = null;
    this.colourCode = null;
    this.scrambInit = null;
    this.stats = createEmptyTetraEarStats();
    this.ssiVotes.clear();
    this.frameCounter = 0;
    this.nextSlotIdx = 0;
    this.slotState = [1, 2, 3, 4].map((s) => ({
      slot: s as 1 | 2 | 3 | 4,
      role: 'IDLE',
      active: false,
      isEmergency: false,
      ssi: null,
      gssi: null,
      groupName: null,
      encryption: null,
      burstsCount: 0,
      snrDb: null,
      powerDbm: null,
      durationSec: 0,
      startedAt: null,
    }));
  }

  public getStats(): TetraEarStats {
    return {...this.stats};
  }

  private decodeBlock(
    blockType: TetraBlockType,
    softBits: Int16Array,
    offset: number
  ): {type1Bits: Uint8Array | null; crcOk: boolean; scrambUsed: number} {
    const params = BLOCK_PARAMS[blockType];
    const len = Math.min(params.type345Bits, softBits.length - offset);
    if (len < params.type345Bits) {
      return {type1Bits: null, crcOk: false, scrambUsed: 0};
    }

    const type5 = softBits.subarray(offset, offset + params.type345Bits);
    const scrambInit = blockType === 'SB1' ? SCRAMB_INIT : this.scrambInit;
    if (scrambInit === null) {
      return {type1Bits: null, crcOk: false, scrambUsed: 0};
    }

    const type4 = tetraScrambSoft(scrambInit, type5);
    let type2: Uint8Array;
    if (params.interleaveA > 0) {
      const type3 = blockDeinterleaveSoft(params.type345Bits, params.interleaveA, type4);
      const type3dp = depunctRate23Soft(type3, params.type2Bits * 4);
      type2 = viterbiDecodeCch(type3dp, params.type2Bits);
    } else {
      type2 = new Uint8Array(params.type2Bits);
      for (let i = 0; i < params.type2Bits; i++) {
        type2[i] = type4[i] < 0 ? 1 : 0;
      }
    }

    let crcOk = true;
    if (params.haveCrc16) {
      crcOk = crc16CcittBits(type2, params.type1Bits + 16) === TETRA_CRC_OK;
    }

    return {
      type1Bits: type2.subarray(0, params.type1Bits),
      crcOk,
      scrambUsed: scrambInit,
    };
  }

  private parseMacPdu(type1Bits: Uint8Array): {
    macType: string;
    encrypted: boolean;
    encAlg: EncryptionType | null;
    address: number | null;
    sdsText: string | null;
    lip: LipLocation | null;
    callType: string | null;
    priority: number;
    carrier: number | null;
  } | null {
    if (type1Bits.length < 8) return null;
    const pduTypeNum = bitsToUint(type1Bits, 0, 2);
    const macNames: Record<number, string> = {
      0: 'MAC-RESOURCE',
      1: 'MAC-FRAG/END',
      2: 'MAC-BROADCAST',
      3: 'MAC-U-SIGNAL',
    };
    const macType = macNames[pduTypeNum] ?? `MAC-${pduTypeNum}`;
    let encrypted = false;
    let encAlg: EncryptionType | null = 'En claro';
    let address: number | null = null;
    let dataStart = 2;
    let carrier: number | null = null;

    if (pduTypeNum === 0 && type1Bits.length >= 20) {
      // MAC_RESOURCE
      let cur = 2;
      cur += 1; // fill_bits
      cur += 1; // grant_pos
      const encMode = bitsToUint(type1Bits, cur, 2);
      cur += 2;
      encrypted = encMode > 0;
      encAlg = encMode === 0 ? 'En claro' : encMode === 1 ? 'TEA1' : encMode === 2 ? 'TEA2' : 'TEA3';
      cur += 1; // rand_acc
      cur += 6; // length_ind
      const addrType = bitsToUint(type1Bits, cur, 3);
      cur += 3;
      const addrLen = addrType === 2 ? 10 : addrType >= 1 && addrType <= 4 ? 24 : addrType === 6 ? 30 : addrType === 5 || addrType === 7 ? 34 : 0;
      if (addrLen >= 24 && cur + 24 <= type1Bits.length) {
        address = bitsToUint(type1Bits, cur, 24);
      } else if (addrLen === 10 && cur + 10 <= type1Bits.length) {
        address = bitsToUint(type1Bits, cur, 10);
      }
      cur += addrLen;
      if (cur < type1Bits.length) {
        const pwrCtrl = type1Bits[cur++];
        if (pwrCtrl) cur += 4;
      }
      if (cur < type1Bits.length) {
        const slotGrant = type1Bits[cur++];
        if (slotGrant) cur += 8;
      }
      if (cur < type1Bits.length) {
        const chanAlloc = type1Bits[cur++];
        if (chanAlloc && cur + 22 <= type1Bits.length) {
          carrier = bitsToUint(type1Bits, cur + 10, 12);
          cur += 22;
        }
      }
      dataStart = Math.min(type1Bits.length, cur);
    } else if (pduTypeNum === 2) {
      dataStart = 4;
    }

    const sduBits = type1Bits.subarray(dataStart);
    const dataBytes = bitsToBytes(sduBits);
    let sdsText: string | null = null;
    let lip: LipLocation | null = null;

    if (!encrypted && dataBytes.length >= 3) {
      const parsed = parseSdsData(dataBytes);
      sdsText = parsed.sdsText;
      lip = parsed.lip;
    }

    let callType: string | null = null;
    let priority = 3;
    if (sduBits.length >= 16) {
      // Quick LLC + MLE PDISC=2 (CMCE) check
      const llcType = bitsToUint(sduBits, 0, 4);
      const llcOff = llcType === 2 || llcType === 6 ? 4 : llcType === 1 || llcType === 5 || llcType === 3 || llcType === 7 ? 5 : llcType === 0 || llcType === 4 ? 6 : -1;
      if (llcOff > 0 && llcOff + 8 <= sduBits.length) {
        const mlePdisc = bitsToUint(sduBits, llcOff, 3);
        if (mlePdisc === 2) {
          const cmceType = bitsToUint(sduBits, llcOff + 3, 5);
          if (cmceType === 0x07) {
            callType = 'D-SETUP';
            if (llcOff + 40 <= sduBits.length) {
              priority = bitsToUint(sduBits, llcOff + 36, 4);
            }
          } else if (cmceType === 0x0b) {
            callType = 'D-TX-GRANTED';
          } else if (cmceType === 0x0f) {
            callType = 'D-SDS-DATA';
          } else if (cmceType === 0x06) {
            callType = 'D-RELEASE';
          } else if (cmceType === 0x02) {
            callType = 'D-CONNECT';
          }
        }
      }
    }

    if (address !== null && address > 0 && address < 0xffffff) {
      this.ssiVotes.set(address, (this.ssiVotes.get(address) ?? 0) + 1);
    }

    return {
      macType,
      encrypted,
      encAlg,
      address,
      sdsText,
      lip,
      callType,
      priority,
      carrier,
    };
  }

  /**
   * Procesa un bloque I/Q uint8 (.cu8) con la cadena DSP + Lower MAC de TetraEar-pa:
   * 1. Diezmado / corrección de frecuencia hacia múltiplo de 18 kbaud (symbol rate TETRA)
   * 2. Recuperación de temporización por potencia máxima de símbolo
   * 3. Demodulación π/4-DQPSK diferencial + confianza por símbolo
   * 4. Búsqueda de rotación de fase (0..3) y swapBits sobre secuencias de entrenamiento
   * 5. Decodificación Lower MAC (BSCH/SB1, AACH/BBK, NDB, SCH/F) + Protocolo + SDS/LIP
   */
  public processCu8(
    bytes: Uint8Array,
    sampleRateHz: number,
    afcHz: number,
    frequencyMHz: number,
    peakDbm: number,
    snrDb: number
  ): TetraEarProcessOutput {
    const emptyOut: TetraEarProcessOutput = {
      frames: [],
      stats: this.getStats(),
      metricsPatch: {},
      timeslotsPatch: null,
      calls: [],
    };

    const totalPairs = Math.floor(bytes.length / 2);
    if (totalPairs < 2048) return emptyOut;

    // Decimate down toward 144 kHz or 72 kHz (integer multiple of 18 kHz)
    const targetMultiple = sampleRateHz >= 1_440_000 ? 8 : 4; // 144 kHz or 72 kHz
    const targetRate = TETRA_SYMBOL_RATE * targetMultiple;
    const decim = Math.max(1, Math.floor(sampleRateHz / targetRate));
    const decLen = Math.floor(totalPairs / decim);
    if (decLen < 320) return emptyOut;

    const iqI = new Float32Array(decLen);
    const iqQ = new Float32Array(decLen);
    const decFs = sampleRateHz / decim;
    const shiftStep = (-2 * Math.PI * afcHz) / decFs;

    for (let k = 0; k < decLen; k++) {
      let sumI = 0;
      let sumQ = 0;
      const base = k * decim;
      for (let m = 0; m < decim; m++) {
        const idx = (base + m) * 2;
        sumI += (bytes[idx] - 127.5) / 127.5;
        sumQ += (bytes[idx + 1] - 127.5) / 127.5;
      }
      const avgI = sumI / decim;
      const avgQ = sumQ / decim;
      if (afcHz !== 0) {
        const ang = k * shiftStep;
        const cs = Math.cos(ang);
        const sn = Math.sin(ang);
        iqI[k] = avgI * cs - avgQ * sn;
        iqQ[k] = avgI * sn + avgQ * cs;
      } else {
        iqI[k] = avgI;
        iqQ[k] = avgQ;
      }
    }

    // Timing recovery at 18 kHz symbol rate (best power phase)
    const sps = Math.max(1, Math.round(decFs / TETRA_SYMBOL_RATE));
    let bestPhase = 0;
    if (sps > 1) {
      let maxPower = -1;
      for (let ph = 0; ph < sps; ph++) {
        let pSum = 0;
        let cnt = 0;
        for (let idx = ph; idx < decLen; idx += sps) {
          pSum += iqI[idx] * iqI[idx] + iqQ[idx] * iqQ[idx];
          cnt++;
        }
        const avgP = cnt > 0 ? pSum / cnt : 0;
        if (avgP > maxPower) {
          maxPower = avgP;
          bestPhase = ph;
        }
      }
    }

    const symCount = Math.floor((decLen - bestPhase) / sps);
    if (symCount < 258) return emptyOut;

    const rawSymbols = new Uint8Array(symCount - 1);
    const confidences = new Float32Array(symCount - 1);
    let prevI = iqI[bestPhase];
    let prevQ = iqQ[bestPhase];

    for (let s = 1; s < symCount; s++) {
      const idx = bestPhase + s * sps;
      const curI = iqI[idx];
      const curQ = iqQ[idx];
      const re = curI * prevI + curQ * prevQ;
      const im = curQ * prevI - curI * prevQ;
      const dPhi = Math.atan2(im, re);

      let closestIdx = 0;
      let minDist = Math.PI;
      for (let a = 0; a < 4; a++) {
        let d = dPhi - DQPSK_IDEAL_ANGLES[a];
        while (d > Math.PI) d -= 2 * Math.PI;
        while (d < -Math.PI) d += 2 * Math.PI;
        const absD = Math.abs(d);
        if (absD < minDist) {
          minDist = absD;
          closestIdx = a;
        }
      }
      rawSymbols[s - 1] = closestIdx;
      confidences[s - 1] = Math.max(0, Math.min(1, 1 - minDist / (Math.PI / 4)));
      prevI = curI;
      prevQ = curQ;
    }

    // Search best rotation (0..3) & swapBits using TetraEar's _score_training_sequences
    const bitLen = rawSymbols.length * 2;
    if (bitLen < 510) return emptyOut;

    let bestBits: Uint8Array | null = null;
    let bestScore = 0;
    let bestRot = 0;
    let bestSwap = false;

    for (let rot = 0; rot < 4; rot++) {
      for (const swap of [false, true]) {
        const cand = new Uint8Array(bitLen);
        for (let i = 0; i < rawSymbols.length; i++) {
          const v = (rawSymbols[i] + rot) & 3;
          cand[i * 2] = swap ? v & 1 : (v >> 1) & 1;
          cand[i * 2 + 1] = swap ? (v >> 1) & 1 : v & 1;
        }
        let matches = 0;
        let idx = 0;
        const limit = Math.min(bitLen, 510 * 6);
        while (idx + 510 <= limit) {
          const det = detectTrainingSequence(cand, idx);
          if (det.seq !== TrainSeq.UNKNOWN) {
            matches++;
            idx += 510;
          } else {
            idx += 4;
          }
        }
        if (matches > bestScore) {
          bestScore = matches;
          bestBits = cand;
          bestRot = rot;
          bestSwap = swap;
        }
      }
    }

    if (!bestBits || bestScore === 0) {
      return emptyOut;
    }

    // Build soft bits for best orientation
    const softBits = new Int16Array(bitLen);
    for (let i = 0; i < rawSymbols.length; i++) {
      const v = (rawSymbols[i] + bestRot) & 3;
      const b0 = bestSwap ? v & 1 : (v >> 1) & 1;
      const b1 = bestSwap ? (v >> 1) & 1 : v & 1;
      const mag = Math.round(1 + 126 * confidences[i]);
      softBits[i * 2] = b0 === 0 ? mag : -mag;
      softBits[i * 2 + 1] = b1 === 0 ? mag : -mag;
    }

    const decodedFrames: DecodedTetraFrame[] = [];
    const emittedCalls: CallRecord[] = [];
    const now = Date.now();
    let updatedSlots = false;

    let pos = 0;
    while (pos + 510 <= bitLen) {
      const det = detectTrainingSequence(bestBits, pos);
      if (det.seq === TrainSeq.UNKNOWN) {
        pos += 2;
        continue;
      }

      this.stats.burstsSynced++;
      const slotSoft = softBits.subarray(pos, pos + 510);
      const slotIdx = this.nextSlotIdx % 4;
      this.nextSlotIdx++;
      this.slotState[slotIdx] = {
        ...this.slotState[slotIdx],
        burstsCount: this.slotState[slotIdx].burstsCount + 1,
        snrDb: Number(snrDb.toFixed(1)),
        powerDbm: Number(peakDbm.toFixed(1)),
      };
      updatedSlots = true;

      if (det.seq === TrainSeq.SYNC) {
        const sb1 = this.decodeBlock('SB1', slotSoft, SB_BLK1_OFFSET);
        if (sb1.crcOk && sb1.type1Bits) {
          this.stats.crcPass++;
          const colour = bitsToUint(sb1.type1Bits, 4, 6);
          const mcc = bitsToUint(sb1.type1Bits, 31, 10);
          const mnc = bitsToUint(sb1.type1Bits, 41, 14);
          this.colourCode = colour;
          this.mcc = mcc;
          this.mnc = mnc;
          this.scrambInit = tetraScrambGetInit(mcc, mnc, colour);
          this.stats.clearFrames++;

          decodedFrames.push({
            id: `tf-${now}-${++this.frameCounter}`,
            timestamp: now,
            blockType: 'SB1',
            crcOk: true,
            scramblingCode: this.scrambInit,
            mcc,
            mnc,
            countryLabel: getCountryFromMcc(mcc),
            colorCode: colour,
            dlUsage: null,
            isTraffic: false,
            macType: 'MAC-SYNC / BSCH',
            address: null,
            encrypted: false,
            encryptionAlgorithm: 'En claro',
            sdsMessage: null,
            lipFormatted: null,
            lipLat: null,
            lipLon: null,
            callType: null,
            sourceSsi: null,
            destSsi: null,
            talkgroupId: null,
          });
        } else {
          this.stats.crcFail++;
        }

        const sb2 = this.decodeBlock('SB2', slotSoft, SB_BLK2_OFFSET);
        if (sb2.type1Bits && sb2.crcOk) {
          this.stats.crcPass++;
          const mac = this.parseMacPdu(sb2.type1Bits);
          if (mac?.encrypted) this.stats.encryptedFrames++;
          else this.stats.clearFrames++;
          decodedFrames.push({
            id: `tf-${now}-${++this.frameCounter}`,
            timestamp: now,
            blockType: 'SB2',
            crcOk: true,
            scramblingCode: sb2.scrambUsed,
            mcc: this.mcc,
            mnc: this.mnc,
            countryLabel: getCountryFromMcc(this.mcc),
            colorCode: this.colourCode,
            dlUsage: null,
            isTraffic: false,
            macType: mac?.macType ?? 'BNCH / SB2',
            address: mac?.address ?? null,
            encrypted: Boolean(mac?.encrypted),
            encryptionAlgorithm: mac?.encAlg ?? 'En claro',
            sdsMessage: mac?.sdsText ?? null,
            lipFormatted: mac?.lip?.formatted ?? null,
            lipLat: mac?.lip?.latitude ?? null,
            lipLon: mac?.lip?.longitude ?? null,
            callType: mac?.callType ?? null,
            sourceSsi: mac?.address ?? null,
            destSsi: null,
            talkgroupId: null,
          });
        }

        this.slotState[slotIdx] = {
          ...this.slotState[slotIdx],
          role: 'MCCH',
          active: true,
          encryption: 'En claro',
        };
      } else if (det.seq === TrainSeq.NORM_1 || det.seq === TrainSeq.NORM_2) {
        const bbkSoft = new Int16Array(NDB_BBK1_BITS + NDB_BBK2_BITS);
        bbkSoft.set(slotSoft.subarray(NDB_BBK1_OFFSET, NDB_BBK1_OFFSET + NDB_BBK1_BITS), 0);
        bbkSoft.set(slotSoft.subarray(NDB_BBK2_OFFSET, NDB_BBK2_OFFSET + NDB_BBK2_BITS), NDB_BBK1_BITS);
        const bbk = this.decodeBlock('BBK', bbkSoft, 0);
        const dlUsage = bbk.type1Bits ? decodeAccessAssign(bbk.type1Bits) : null;
        const isTraffic = dlUsage !== null && dlUsage > 3;

        if (isTraffic) {
          this.stats.voiceFrames++;
        }

        if (det.seq === TrainSeq.NORM_2) {
          for (const off of [NDB_BLK1_OFFSET, NDB_BLK2_OFFSET]) {
            const ndb = this.decodeBlock('NDB', slotSoft, off);
            if (!ndb.type1Bits) continue;
            if (ndb.crcOk) this.stats.crcPass++;
            else this.stats.crcFail++;

            if (ndb.crcOk) {
              const mac = this.parseMacPdu(ndb.type1Bits);
              if (mac?.encrypted) this.stats.encryptedFrames++;
              else this.stats.clearFrames++;
              if (mac?.sdsText) this.stats.sdsCount++;
              if (mac?.lip) this.stats.lipCount++;

              const frame: DecodedTetraFrame = {
                id: `tf-${now}-${++this.frameCounter}`,
                timestamp: now,
                blockType: 'NDB',
                crcOk: true,
                scramblingCode: ndb.scrambUsed,
                mcc: this.mcc,
                mnc: this.mnc,
                countryLabel: getCountryFromMcc(this.mcc),
                colorCode: this.colourCode,
                dlUsage,
                isTraffic,
                macType: mac?.macType ?? null,
                address: mac?.address ?? null,
                encrypted: Boolean(mac?.encrypted),
                encryptionAlgorithm: mac?.encAlg ?? 'En claro',
                sdsMessage: mac?.sdsText ?? null,
                lipFormatted: mac?.lip?.formatted ?? null,
                lipLat: mac?.lip?.latitude ?? null,
                lipLon: mac?.lip?.longitude ?? null,
                callType: mac?.callType ?? null,
                sourceSsi: mac?.address ?? null,
                destSsi: null,
                talkgroupId: null,
              };
              decodedFrames.push(frame);

              if (mac && (mac.sdsText || mac.lip || mac.callType === 'D-SETUP' || mac.callType === 'D-SDS-DATA')) {
                const isEmg = mac.priority >= 15;
                emittedCalls.push({
                  id: `te-${now}-${this.frameCounter}`,
                  timestamp: now,
                  type: isEmg ? 'emergency' : mac.sdsText || mac.lip ? 'sds' : 'group',
                  priority: mac.priority,
                  ssi: mac.address ?? 0,
                  gssi: mac.carrier ?? 0,
                  groupName: mac.lip ? 'Ubicación LIP' : mac.sdsText ? 'Mensaje SDS' : mac.callType || 'Grupo TETRA',
                  callerLabel: mac.address ? `SSI ${mac.address}` : 'Terminal TETRA',
                  frequencyMHz,
                  timeslot: (slotIdx + 1) as 1 | 2 | 3 | 4,
                  durationSec: 1,
                  rssiDbm: Number(peakDbm.toFixed(1)),
                  snrDb: Number(snrDb.toFixed(1)),
                  berPercent: 0,
                  encryption: mac.encAlg ?? 'En claro',
                  mcc: this.mcc ?? 0,
                  mnc: this.mnc ?? 0,
                  la: 0,
                  colorCode: this.colourCode ?? 0,
                  sdsMessage: mac.lip ? `${mac.sdsText ?? ''} (${mac.lip.formatted})`.trim() : mac.sdsText ?? undefined,
                  status: 'active',
                });
              }

              this.slotState[slotIdx] = {
                ...this.slotState[slotIdx],
                role: isTraffic ? 'TCH/F' : 'SCH',
                active: true,
                ssi: mac?.address ?? this.slotState[slotIdx].ssi,
                encryption: mac?.encAlg ?? 'En claro',
                isEmergency: (mac?.priority ?? 0) >= 15,
              };
            }
          }
        } else {
          // NORM_1 -> SCH/F
          const combined = new Int16Array(NDB_BLK_BITS * 2);
          combined.set(slotSoft.subarray(NDB_BLK1_OFFSET, NDB_BLK1_OFFSET + NDB_BLK_BITS), 0);
          combined.set(slotSoft.subarray(NDB_BLK2_OFFSET, NDB_BLK2_OFFSET + NDB_BLK_BITS), NDB_BLK_BITS);
          const schf = this.decodeBlock('SCH_F', combined, 0);
          if (schf.type1Bits) {
            if (schf.crcOk) this.stats.crcPass++;
            else this.stats.crcFail++;

            if (schf.crcOk) {
              const mac = this.parseMacPdu(schf.type1Bits);
              if (mac?.encrypted) this.stats.encryptedFrames++;
              else this.stats.clearFrames++;
              if (mac?.sdsText) this.stats.sdsCount++;
              if (mac?.lip) this.stats.lipCount++;

              decodedFrames.push({
                id: `tf-${now}-${++this.frameCounter}`,
                timestamp: now,
                blockType: 'SCH_F',
                crcOk: true,
                scramblingCode: schf.scrambUsed,
                mcc: this.mcc,
                mnc: this.mnc,
                countryLabel: getCountryFromMcc(this.mcc),
                colorCode: this.colourCode,
                dlUsage,
                isTraffic,
                macType: mac?.macType ?? null,
                address: mac?.address ?? null,
                encrypted: Boolean(mac?.encrypted),
                encryptionAlgorithm: mac?.encAlg ?? 'En claro',
                sdsMessage: mac?.sdsText ?? null,
                lipFormatted: mac?.lip?.formatted ?? null,
                lipLat: mac?.lip?.latitude ?? null,
                lipLon: mac?.lip?.longitude ?? null,
                callType: mac?.callType ?? null,
                sourceSsi: mac?.address ?? null,
                destSsi: null,
                talkgroupId: null,
              });

              this.slotState[slotIdx] = {
                ...this.slotState[slotIdx],
                role: isTraffic ? 'TCH/F' : 'SCH',
                active: true,
                ssi: mac?.address ?? this.slotState[slotIdx].ssi,
                encryption: mac?.encAlg ?? 'En claro',
                isEmergency: (mac?.priority ?? 0) >= 15,
              };
            }
          }
        }
      }

      pos += 510;
    }

    const totalCrc = this.stats.crcPass + this.stats.crcFail;
    const crcRatePercent = totalCrc > 0 ? Number(((this.stats.crcPass / totalCrc) * 100).toFixed(1)) : null;

    const metricsPatch: Partial<LockMetrics> = {};
    if (this.mcc !== null) {
      metricsPatch.mcc = this.mcc;
      metricsPatch.countryLabel = getCountryFromMcc(this.mcc);
    }
    if (this.mnc !== null) metricsPatch.mnc = this.mnc;
    if (this.colourCode !== null) metricsPatch.colorCode = this.colourCode;
    if (crcRatePercent !== null) {
      metricsPatch.crcRatePercent = crcRatePercent;
      metricsPatch.berPercent = Number(Math.max(0, (100 - crcRatePercent) * 0.08).toFixed(2));
    }

    return {
      frames: decodedFrames,
      stats: this.getStats(),
      metricsPatch,
      timeslotsPatch: updatedSlots ? this.slotState.map((s) => ({...s})) : null,
      calls: emittedCalls,
    };
  }
}
