import {
  CallRecord,
  CallType,
  EncryptionType,
  LockMetrics,
  TetraPreset,
  TimeslotState,
} from '../types/tetra';

export const TETRA_MIN_FREQ = 380.0;
export const TETRA_MAX_FREQ = 470.0;

export const TETRA_STEP_OPTIONS = [
  {label: '1 kHz', value: 0.001},
  {label: '6.25 kHz', value: 0.00625},
  {label: '12.5 kHz', value: 0.0125},
  {label: '25 kHz', value: 0.025},
  {label: '100 kHz', value: 0.1},
  {label: '1 MHz', value: 1.0},
];

export const RTL_SAMPLE_RATES = [
  {label: '0.256 MSPS', value: 256_000},
  {label: '1.024 MSPS', value: 1_024_000},
  {label: '1.800 MSPS', value: 1_800_000},
  {label: '2.048 MSPS', value: 2_048_000},
  {label: '2.400 MSPS', value: 2_400_000},
];

// Official R820T / R820T2 / E4000 manual gain steps in dB
export const RTL_GAIN_STEPS = [
  0.0, 0.9, 1.4, 2.7, 3.7, 7.7, 8.7, 12.5, 14.4, 15.7,
  16.6, 19.7, 20.7, 22.9, 25.4, 28.0, 29.7, 32.8, 33.8,
  36.4, 37.2, 38.6, 40.2, 42.1, 43.4, 43.9, 44.5, 48.0, 49.6,
];

// Start cleanly from zero with no preloaded channels
export const DEFAULT_TETRA_MEMORIES: TetraPreset[] = [];

export function clampFrequency(freqMHz: number): number {
  return Math.max(TETRA_MIN_FREQ, Math.min(TETRA_MAX_FREQ, Number(freqMHz.toFixed(4))));
}

export function createIdleMetrics(frequencyMHz: number, bandwidthKhz = 25): LockMetrics {
  return {
    frequencyMHz,
    locked: false,
    carrierLabel: 'Sin receptor activo',
    carrierService: 'Conecte una fuente RTL-SDR para recibir señal',
    rssiDbm: null,
    snrDb: null,
    berPercent: null,
    afcHz: null,
    noiseFloorDbm: null,
    evmPercent: null,
    phaseErrorDeg: null,
    mcc: null,
    mnc: null,
    la: null,
    colorCode: null,
    bsic: null,
    encryption: null,
    modulation: 'π/4-DQPSK',
    bandwidthKhz,
    audioMode: 'none',
    countryLabel: null,
    crcRatePercent: null,
  };
}

export function createEmptyTimeslots(): TimeslotState[] {
  return ([1, 2, 3, 4] as const).map((slot) => ({
    slot,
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

/**
 * ETSI EN 300 392-2 TETRA channel calculation helpers.
 * Standard European band 380-400 MHz: UL 380-385 / DL 390-395 (10 MHz duplex),
 * UL 385-390 / DL 395-400 (10 MHz duplex).
 * Band 410-430 MHz: UL 410-420 / DL 420-430 (10 MHz duplex).
 * Band 450-470 MHz: UL 450-460 / DL 460-470 (10 MHz duplex).
 */
export interface TetraChannelInfo {
  bandLabel: string;
  downlinkMHz: number;
  uplinkMHz: number;
  duplexSpacingMHz: number;
  carrierNumber: number;
  offsetKhz: number;
  isValidBand: boolean;
}

export function calculateTetraChannel(freqMHz: number): TetraChannelInfo {
  const f = freqMHz;
  let bandLabel = 'Fuera de banda estándar ETSI';
  let duplexSpacingMHz = 10.0;
  let downlinkMHz = f;
  let uplinkMHz = f - 10.0;
  let isValidBand = false;

  if (f >= 380 && f < 390) {
    bandLabel = '380–400 MHz (Uplink Servicios Públicos)';
    uplinkMHz = f;
    downlinkMHz = f + 10.0;
    isValidBand = true;
  } else if (f >= 390 && f < 400) {
    bandLabel = '380–400 MHz (Downlink Servicios Públicos)';
    downlinkMHz = f;
    uplinkMHz = f - 10.0;
    isValidBand = true;
  } else if (f >= 410 && f < 420) {
    bandLabel = '410–430 MHz (Uplink Comercial/Privado)';
    uplinkMHz = f;
    downlinkMHz = f + 10.0;
    isValidBand = true;
  } else if (f >= 420 && f < 430) {
    bandLabel = '410–430 MHz (Downlink Comercial/Privado)';
    downlinkMHz = f;
    uplinkMHz = f - 10.0;
    isValidBand = true;
  } else if (f >= 450 && f < 460) {
    bandLabel = '450–470 MHz (Uplink)';
    uplinkMHz = f;
    downlinkMHz = f + 10.0;
    isValidBand = true;
  } else if (f >= 460 && f <= 470) {
    bandLabel = '450–470 MHz (Downlink)';
    downlinkMHz = f;
    uplinkMHz = f - 10.0;
    isValidBand = true;
  }

  // Carrier number relative to 380.000 MHz on 25 kHz grid
  const rawSteps = (downlinkMHz - 380.0) / 0.025;
  const carrierNumber = Math.round(rawSteps);
  const exactGridFreq = 380.0 + carrierNumber * 0.025;
  const offsetKhz = Number(((downlinkMHz - exactGridFreq) * 1000).toFixed(2));

  return {
    bandLabel,
    downlinkMHz: Number(downlinkMHz.toFixed(4)),
    uplinkMHz: Number(uplinkMHz.toFixed(4)),
    duplexSpacingMHz,
    carrierNumber,
    offsetKhz,
    isValidBand,
  };
}

export function freqFromCarrierNumber(carrierNumber: number, offsetKhz = 0): number {
  return clampFrequency(380.0 + carrierNumber * 0.025 + offsetKhz / 1000);
}

/** Convert dBm across 50 Ohm to dBuV and microvolts RMS */
export function convertRfPower(dbm: number): {dbm: number; dbuv: number; uv: number; mw: number} {
  const dbuv = dbm + 106.99; // 50 ohm: dBuV = dBm + 107
  const uv = Math.pow(10, dbuv / 20);
  const mw = Math.pow(10, dbm / 10);
  return {
    dbm: Number(dbm.toFixed(2)),
    dbuv: Number(dbuv.toFixed(2)),
    uv: uv >= 1000 ? Number(uv.toFixed(0)) : Number(uv.toFixed(2)),
    mw,
  };
}

/** Calculate frequency shift in Hz from PPM error */
export function ppmToHzOffset(freqMHz: number, ppm: number): number {
  return freqMHz * ppm;
}

/** Suggest PPM correction given measured Hz offset */
export function hzOffsetToPpm(freqMHz: number, measuredOffsetHz: number): number {
  if (!freqMHz) return 0;
  return Number((measuredOffsetHz / freqMHz).toFixed(2));
}

export function decodeBsic(colorCode: number): {cc: number; bcc: number; ncc: number; valid: boolean} {
  const cc = Math.max(0, Math.min(63, Math.round(colorCode)));
  return {
    cc,
    ncc: (cc >> 3) & 0x07,
    bcc: cc & 0x07,
    valid: colorCode >= 0 && colorCode <= 63,
  };
}

export function exportCallsToCsv(calls: CallRecord[]): void {
  const headers = [
    'FechaHora',
    'Tipo',
    'Prioridad',
    'SSI_Origen',
    'Unidad',
    'GSSI',
    'Grupo',
    'Frecuencia_MHz',
    'Ranura_TS',
    'Duracion_s',
    'RSSI_dBm',
    'SNR_dB',
    'BER_pct',
    'Cifrado',
    'MCC',
    'MNC',
    'LA',
    'ColorCode',
    'Mensaje_SDS',
  ];

  const typeLabels: Record<CallType, string> = {
    voice: 'Voz individual',
    group: 'Grupo',
    emergency: 'Emergencia',
    sds: 'Datos SDS',
  };

  const escapeCsv = (val: string | number | undefined) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = calls.map((c) => [
    new Date(c.timestamp).toISOString(),
    typeLabels[c.type],
    c.priority,
    c.ssi,
    c.callerLabel,
    c.gssi,
    c.groupName,
    c.frequencyMHz.toFixed(4),
    c.timeslot,
    c.durationSec,
    c.rssiDbm.toFixed(1),
    c.snrDb.toFixed(1),
    c.berPercent.toFixed(3),
    c.encryption,
    c.mcc,
    c.mnc,
    c.la,
    c.colorCode,
    c.sdsMessage || '',
  ]);

  const csvContent =
    '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows.map((r) => r.map(escapeCsv).join(','))].join('\n');

  const blob = new Blob([csvContent], {type: 'text/csv;charset=utf-8;'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `tetra-registro-llamadas-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function parseCallsFromCsv(csvText: string): CallRecord[] {
  const lines = csvText.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const splitLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur);
    return out;
  };

  const results: CallRecord[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitLine(lines[i]);
    if (cols.length < 8) continue;
    const rawType = (cols[1] || '').toLowerCase();
    const type: CallType = rawType.includes('emerg')
      ? 'emergency'
      : rawType.includes('sds') || rawType.includes('dato')
        ? 'sds'
        : rawType.includes('grupo')
          ? 'group'
          : 'voice';
    const tsRaw = cols[0] ? Date.parse(cols[0]) : Date.now();
    const slotNum = Math.max(1, Math.min(4, Number.parseInt(cols[8] || '1', 10) || 1)) as 1 | 2 | 3 | 4;
    const encRaw = (cols[13] || 'En claro') as EncryptionType;
    results.push({
      id: `imp-${Date.now()}-${i}`,
      timestamp: Number.isFinite(tsRaw) ? tsRaw : Date.now(),
      type,
      priority: Number.parseInt(cols[2] || (type === 'emergency' ? '15' : '4'), 10) || 4,
      ssi: Number.parseInt(cols[3] || '0', 10) || 0,
      callerLabel: cols[4] || `SSI ${cols[3] || '0'}`,
      gssi: Number.parseInt(cols[5] || '0', 10) || 0,
      groupName: cols[6] || 'Grupo',
      frequencyMHz: Number.parseFloat(cols[7] || String(TETRA_MIN_FREQ)) || TETRA_MIN_FREQ,
      timeslot: slotNum,
      durationSec: Number.parseInt(cols[9] || '0', 10) || 0,
      rssiDbm: Number.parseFloat(cols[10] || '-90') || -90,
      snrDb: Number.parseFloat(cols[11] || '0') || 0,
      berPercent: Number.parseFloat(cols[12] || '0') || 0,
      encryption: ['En claro', 'TEA1', 'TEA2', 'TEA3'].includes(encRaw) ? encRaw : 'En claro',
      mcc: Number.parseInt(cols[14] || '0', 10) || 0,
      mnc: Number.parseInt(cols[15] || '0', 10) || 0,
      la: Number.parseInt(cols[16] || '0', 10) || 0,
      colorCode: Number.parseInt(cols[17] || '0', 10) || 0,
      sdsMessage: cols[18] || undefined,
      acknowledged: type !== 'emergency',
      status: 'ended',
    });
  }

  return results;
}
