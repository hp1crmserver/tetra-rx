export type CallType = 'voice' | 'emergency' | 'sds' | 'group';
export type SlotRole = 'MCCH' | 'TCH/F' | 'TCH/E' | 'SCH' | 'IDLE';
export type EncryptionType = 'En claro' | 'TEA1' | 'TEA2' | 'TEA3';
export type AppView = 'monitor' | 'traffic' | 'tools' | 'logs' | 'audio';
export type ThemeMode = 'dark' | 'light';

export type RtlSourceMode = 'webusb' | 'websocket' | 'audio_in' | 'iq_file';
export type RtlConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface RtlDeviceInfo {
  id: string;
  vendorId: number;
  productId: number;
  productName: string;
  manufacturerName: string;
  serialNumber?: string;
}

export interface RtlConfig {
  mode: RtlSourceMode;
  wsUrl: string;
  sampleRateHz: number;
  gainDb: number;
  agc: boolean;
  ppmError: number;
  freqOffsetMHz: number;
  biasT: boolean;
  audioInputDeviceId: string;
  channelBandwidthKhz: 12.5 | 25;
  deEmphasis: boolean;
}

export interface TetraPreset {
  id: string;
  frequencyMHz: number;
  label: string;
  service: string;
  channelNumber?: number;
}

export interface TimeslotState {
  slot: 1 | 2 | 3 | 4;
  role: SlotRole;
  active: boolean;
  isEmergency: boolean;
  ssi: number | null;
  gssi: number | null;
  groupName: string | null;
  encryption: EncryptionType | null;
  burstsCount: number;
  snrDb: number | null;
  powerDbm: number | null;
  durationSec: number;
  startedAt: number | null;
}

export interface CallRecord {
  id: string;
  timestamp: number;
  type: CallType;
  priority: number;
  ssi: number;
  gssi: number;
  groupName: string;
  callerLabel: string;
  frequencyMHz: number;
  timeslot: 1 | 2 | 3 | 4;
  durationSec: number;
  rssiDbm: number;
  snrDb: number;
  berPercent: number;
  encryption: EncryptionType;
  mcc: number;
  mnc: number;
  la: number;
  colorCode: number;
  sdsMessage?: string;
  acknowledged?: boolean;
  status: 'active' | 'ended';
}

export interface EmergencyAlert {
  id: string;
  callId: string;
  timestamp: number;
  frequencyMHz: number;
  timeslot: 1 | 2 | 3 | 4;
  ssi: number;
  gssi: number;
  groupName: string;
  callerLabel: string;
  rssiDbm: number;
  snrDb: number;
  mcc: number;
  mnc: number;
  la: number;
  message: string;
  acknowledged: boolean;
}

export interface TelemetryPoint {
  time: number;
  rssiDbm: number;
  snrDb: number;
  berPercent: number;
  trafficLoad: number;
}

export type DecodedAudioMode = 'none' | 'pcm_ws' | 'iq_demod' | 'audio_passthrough';

export interface LockMetrics {
  frequencyMHz: number;
  locked: boolean;
  carrierLabel: string;
  carrierService: string;
  rssiDbm: number | null;
  snrDb: number | null;
  berPercent: number | null;
  afcHz: number | null;
  noiseFloorDbm: number | null;
  evmPercent: number | null;
  phaseErrorDeg: number | null;
  mcc: number | null;
  mnc: number | null;
  la: number | null;
  colorCode: number | null;
  bsic: number | null;
  encryption: EncryptionType | null;
  modulation: string;
  bandwidthKhz: number;
  audioMode: DecodedAudioMode;
}

export interface ScanHit {
  frequencyMHz: number;
  peakDbm: number;
  timestamp: number;
  channelNumber: number | null;
}

export type AudioOutputCategory =
  | 'default'
  | 'communications'
  | 'physical'
  | 'virtual'
  | 'bluetooth'
  | 'usb'
  | 'hdmi';

export interface AudioDeviceOption {
  deviceId: string;
  label: string;
  isDefault: boolean;
  category?: AudioOutputCategory;
  groupId?: string;
}

export type AudioOutputDevice = AudioDeviceOption;

export interface IqSamplePoint {
  i: number;
  q: number;
}
