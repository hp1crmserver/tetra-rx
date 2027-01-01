import {
  AudioDeviceOption,
  CallRecord,
  DecodedTetraFrame,
  IqSamplePoint,
  LockMetrics,
  RtlConfig,
  RtlDeviceInfo,
  TetraEarStats,
  TimeslotState,
} from '../types/tetra';
import {getCountryFromMcc, TetraEarIqDecoder} from './tetraEarEngine';
import {Rtl2832uUsbDevice, UsbDeviceLike, discoverUsbInterfaceAndEndpoint} from './rtl2832u';

// Broadened RTL2832U / RTL-SDR USB Vendor IDs (matches all Realtek RTL2832/2838 PIDs + known clones)
export const RTL_USB_FILTERS: Array<{vendorId: number; productId?: number}> = [
  {vendorId: 0x0bda}, // Realtek RTL2832U / RTL2838 (RTL-SDR Blog V3/V4, Nooelec NESDR, genéricos)
  {vendorId: 0x0ccd}, // TerraTec Cinergy / NOXON
  {vendorId: 0x185b}, // Compro Videomate
  {vendorId: 0x1f4d}, // GTek / Lifeview / MyGica
  {vendorId: 0x1d19}, // Dexatek / Logilink
  {vendorId: 0x15f4}, // HanfTek / Astrometa
  {vendorId: 0x1b80}, // Afatech / SVEON / EzCap
  {vendorId: 0x0413}, // Leadtek WinFast
  {vendorId: 0x0458}, // Genius
  {vendorId: 0x0b05}, // ASUS
  {vendorId: 0x14aa}, // WideView / Twintech
];

export interface WebUsbStatus {
  supported: boolean;
  secureContext: boolean;
  inIframe: boolean;
  policyAllowed: boolean;
  reason: 'ready' | 'unsupported' | 'insecure' | 'iframe_blocked';
  message: string | null;
}

type NavigatorWithUsb = Navigator & {
  usb?: {
    getDevices: () => Promise<UsbDeviceLike[]>;
    requestDevice: (options: {filters: Array<{vendorId: number; productId?: number}>}) => Promise<UsbDeviceLike>;
    addEventListener: (type: 'connect' | 'disconnect', listener: (ev?: {device?: UsbDeviceLike}) => void) => void;
    removeEventListener: (type: 'connect' | 'disconnect', listener: (ev?: {device?: UsbDeviceLike}) => void) => void;
  };
};

export interface RtlFrameCallbacks {
  onSpectrum: (bins: Float32Array, peakDbm: number, noiseFloorDbm: number) => void;
  onConstellation: (samples: IqSamplePoint[]) => void;
  onDecodedAudio?: (pcm: Float32Array, sampleRate: number) => void;
  onAudioInputStream?: (stream: MediaStream) => void;
  onMetrics?: (partial: Partial<LockMetrics>) => void;
  onTimeslots?: (slots: TimeslotState[]) => void;
  onCallEvent?: (call: CallRecord) => void;
  onFrames?: (frames: DecodedTetraFrame[]) => void;
  onTetraStats?: (stats: TetraEarStats) => void;
  onStatus?: (message: string) => void;
  onError?: (errorMessage: string) => void;
  onDisconnected?: () => void;
}

export interface TetraAnalysisResult {
  bins: Float32Array;
  constellation: IqSamplePoint[];
  peakDbm: number;
  noiseFloorDbm: number;
  snrDb: number;
  afcHz: number;
  evmPercent: number;
  phaseErrorDeg: number;
  locked: boolean;
  audioPcm: Float32Array;
  audioSampleRate: number;
}

/**
 * In-place radix-2 Cooley-Tukey FFT on complex arrays (real[], imag[]).
 * Length must be a power of 2.
 */
function computeFft(real: Float32Array, imag: Float32Array): void {
  const n = real.length;
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i < j) {
      const tr = real[i];
      real[i] = real[j];
      real[j] = tr;
      const ti = imag[i];
      imag[i] = imag[j];
      imag[j] = ti;
    }
    let m = n >> 1;
    while (m >= 1 && j >= m) {
      j -= m;
      m >>= 1;
    }
    j += m;
  }

  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = (-2 * Math.PI) / size;
    for (let i = 0; i < n; i += size) {
      for (let k = 0; k < half; k++) {
        const angle = k * step;
        const wr = Math.cos(angle);
        const wi = Math.sin(angle);
        const idx1 = i + k;
        const idx2 = idx1 + half;
        const tr = wr * real[idx2] - wi * imag[idx2];
        const ti = wr * imag[idx2] + wi * real[idx2];
        real[idx2] = real[idx1] - tr;
        imag[idx2] = imag[idx1] - ti;
        real[idx1] += tr;
        imag[idx1] += ti;
      }
    }
  }
}

/**
 * Nearest ideal π/4-DQPSK differential phase transition: ±π/4, ±3π/4
 */
const IDEAL_DQPSK_ANGLES = [-0.75 * Math.PI, -0.25 * Math.PI, 0.25 * Math.PI, 0.75 * Math.PI];

function nearestPhaseErrorRad(angle: number): number {
  let minErr = Math.PI;
  for (let k = 0; k < IDEAL_DQPSK_ANGLES.length; k++) {
    let diff = angle - IDEAL_DQPSK_ANGLES[k];
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff < -Math.PI) diff += 2 * Math.PI;
    if (Math.abs(diff) < Math.abs(minErr)) minErr = diff;
  }
  return minErr;
}

/**
 * Compute real FFT power spectrum, AFC offset, π/4-DQPSK differential constellation & EVM,
 * and quadrature phase-discriminator audio PCM (decimated to 16 kHz) from raw uint8 IQ (.cu8).
 */
export function computeSpectrumFromCu8(
  bytes: Uint8Array,
  outputBins: number,
  sampleRateHz = 1_024_000,
  deEmphasis = true
): TetraAnalysisResult {
  const fftSize = 512;
  const real = new Float32Array(fftSize);
  const imag = new Float32Array(fftSize);
  const constellation: IqSamplePoint[] = [];

  const availablePairs = Math.min(fftSize, Math.floor(bytes.length / 2));
  let phaseErrSqSum = 0;
  let phaseErrAbsSum = 0;
  let phaseSamples = 0;
  let prevI = 0;
  let prevQ = 0;

  // Quadrature discriminator output decimated toward 16 kHz audio
  const audioSampleRate = 16000;
  const totalPairs = Math.floor(bytes.length / 2);
  const decim = Math.max(1, Math.round(sampleRateHz / audioSampleRate));
  const outAudioLen = Math.max(1, Math.floor(totalPairs / decim));
  const audioPcm = new Float32Array(outAudioLen);
  let audioPrevI = 0;
  let audioPrevQ = 0;
  let audioAcc = 0;
  let audioCount = 0;
  let audioOutIdx = 0;
  let dcMean = 0;
  let deEmphState = 0;
  const deEmphAlpha = deEmphasis ? 0.25 : 1.0;

  for (let i = 0; i < totalPairs; i++) {
    const si = (bytes[i * 2] - 127.5) / 127.5;
    const sq = (bytes[i * 2 + 1] - 127.5) / 127.5;

    if (i < availablePairs) {
      const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / Math.max(1, availablePairs - 1)));
      real[i] = si * w;
      imag[i] = sq * w;
    }

    // Real differential phase discrimination (FM / π/4-DQPSK audio decimated by phase integral to 16 kHz)
    if (i > 0) {
      const re = si * audioPrevI + sq * audioPrevQ;
      const im = sq * audioPrevI - si * audioPrevQ;
      const dPhi = Math.atan2(im, re);
      audioAcc += dPhi;
      audioCount++;

      if (audioCount >= decim && audioOutIdx < outAudioLen) {
        const integrated = audioAcc / Math.PI;
        // DC blocker removes carrier AFC offset while preserving voice modulation
        dcMean = dcMean * 0.96 + integrated * 0.04;
        const ac = Math.tanh((integrated - dcMean) * 0.85);
        // Single-pole de-emphasis filter for cleaner voice/discriminator audio
        deEmphState += deEmphAlpha * (ac - deEmphState);
        audioPcm[audioOutIdx++] = Math.max(-0.95, Math.min(0.95, deEmphState * 0.75));
        audioAcc = 0;
        audioCount = 0;
      }
    }
    audioPrevI = si;
    audioPrevQ = sq;

    // Sample differential constellation and π/4-DQPSK phase error on symbol-spaced points
    if (i < availablePairs && i % 4 === 0 && constellation.length < 128) {
      const mag = Math.hypot(si, sq);
      if (constellation.length > 0 && mag > 0.05) {
        const re = si * prevI + sq * prevQ;
        const im = sq * prevI - si * prevQ;
        const dAngle = Math.atan2(im, re);
        const errRad = nearestPhaseErrorRad(dAngle);
        phaseErrSqSum += errRad * errRad;
        phaseErrAbsSum += Math.abs(errRad);
        phaseSamples++;
        constellation.push({
          i: Math.max(-1, Math.min(1, Math.cos(dAngle) * Math.min(1, mag))),
          q: Math.max(-1, Math.min(1, Math.sin(dAngle) * Math.min(1, mag))),
        });
      } else {
        constellation.push({i: si, q: sq});
      }
      prevI = si;
      prevQ = sq;
    }
  }

  computeFft(real, imag);

  const shifted = new Float32Array(fftSize);
  let peakBinIdx = fftSize / 2;
  let peakBinVal = -120;
  for (let i = 0; i < fftSize; i++) {
    const srcIdx = (i + fftSize / 2) % fftSize;
    const mag = Math.hypot(real[srcIdx], imag[srcIdx]) / fftSize;
    const dbfs = 20 * Math.log10(Math.max(1e-5, mag));
    const dbm = Math.max(-120, Math.min(-30, dbfs - 22));
    shifted[i] = dbm;
    if (dbm > peakBinVal) {
      peakBinVal = dbm;
      peakBinIdx = i;
    }
  }

  const bins = new Float32Array(outputBins);
  const sortedForFloor: number[] = [];
  for (let b = 0; b < outputBins; b++) {
    const start = Math.floor((b / outputBins) * fftSize);
    const end = Math.max(start + 1, Math.floor(((b + 1) / outputBins) * fftSize));
    let maxVal = -120;
    for (let k = start; k < end; k++) {
      if (shifted[k] > maxVal) maxVal = shifted[k];
    }
    bins[b] = maxVal;
    sortedForFloor.push(maxVal);
  }

  sortedForFloor.sort((a, b) => a - b);
  const noiseFloorDbm = sortedForFloor[Math.floor(sortedForFloor.length * 0.25)] ?? -112;
  const peakDbm = sortedForFloor[sortedForFloor.length - 1] ?? -112;
  const snrDb = Math.max(0, peakDbm - noiseFloorDbm);

  // Real frequency offset of peak carrier bin from tuned center (Hz)
  const afcHz = Math.round(((peakBinIdx - fftSize / 2) / fftSize) * sampleRateHz);
  const rmsErrRad = phaseSamples > 0 ? Math.sqrt(phaseErrSqSum / phaseSamples) : Math.PI / 4;
  const phaseErrorDeg = Number(((phaseSamples > 0 ? phaseErrAbsSum / phaseSamples : 0) * (180 / Math.PI)).toFixed(1));
  const evmPercent = Number(Math.min(100, (rmsErrRad / (Math.PI / 4)) * 45).toFixed(1));

  // Honest physical lock criteria: real carrier above noise floor + measurable phase coherence
  const locked = snrDb >= 10 && evmPercent <= 35;

  return {
    bins,
    constellation,
    peakDbm,
    noiseFloorDbm,
    snrDb,
    afcHz,
    evmPercent,
    phaseErrorDeg,
    locked,
    audioPcm: audioPcm.subarray(0, Math.max(1, audioOutIdx)),
    audioSampleRate,
  };
}

function decodeBase64Pcm16(b64: string): Float32Array {
  const bin = atob(b64);
  const len = Math.floor(bin.length / 2);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const lo = bin.charCodeAt(i * 2);
    const hi = bin.charCodeAt(i * 2 + 1);
    let val = (hi << 8) | lo;
    if (val >= 0x8000) val -= 0x10000;
    out[i] = val / 32768;
  }
  return out;
}

export class RtlSourceManager {
  private ws: WebSocket | null = null;
  private usbDevice: UsbDeviceLike | null = null;
  private usbTuner: Rtl2832uUsbDevice | null = null;
  private usbInterfaceNumber = 0;
  private usbDisconnectListener: ((ev?: {device?: UsbDeviceLike}) => void) | null = null;
  private usbCmdQueue: Promise<void> = Promise.resolve();
  private usbAbort = false;
  private audioCtx: AudioContext | null = null;
  private audioStream: MediaStream | null = null;
  private audioAnalyser: AnalyserNode | null = null;
  private audioTimer: number | null = null;
  private fileTimer: number | null = null;
  private fileData: Uint8Array | null = null;
  private fileOffset = 0;
  private iqPending: Uint8Array = new Uint8Array(0);
  private activeMode: RtlConfig['mode'] | null = null;
  private activeConfig: RtlConfig | null = null;
  private currentFrequencyMHz = 380;
  private tetraDecoder = new TetraEarIqDecoder();

  private getUsb(): NavigatorWithUsb['usb'] | null {
    try {
      if (typeof navigator === 'undefined') return null;
      return (navigator as NavigatorWithUsb).usb ?? null;
    } catch {
      return null;
    }
  }

  private getMediaDevices(): MediaDevices | null {
    try {
      if (typeof navigator === 'undefined') return null;
      return navigator.mediaDevices ?? null;
    } catch {
      return null;
    }
  }

  public getWebUsbStatus(): WebUsbStatus {
    const secureContext = typeof window === 'undefined' ? true : Boolean(window.isSecureContext);
    let inIframe = false;
    if (typeof window !== 'undefined') {
      try {
        inIframe = window.self !== window.top;
      } catch {
        inIframe = true;
      }
    }

    const usb = this.getUsb();
    if (!secureContext) {
      return {
        supported: Boolean(usb),
        secureContext: false,
        inIframe,
        policyAllowed: false,
        reason: 'insecure',
        message: 'WebUSB requiere HTTPS o localhost. Abra la aplicación por HTTPS o use el puente rtl_tcp/WS.',
      };
    }

    if (!usb) {
      return {
        supported: false,
        secureContext,
        inIframe,
        policyAllowed: false,
        reason: 'unsupported',
        message: 'Este navegador no soporta WebUSB (use Chrome, Edge o Chromium; Firefox/Safari no lo incluyen).',
      };
    }

    let policyAllowed = true;
    try {
      const docAny = document as unknown as {
        permissionsPolicy?: {allowsFeature?: (feature: string) => boolean};
        featurePolicy?: {allowsFeature?: (feature: string) => boolean};
      };
      if (typeof docAny.permissionsPolicy?.allowsFeature === 'function') {
        policyAllowed = docAny.permissionsPolicy.allowsFeature('usb');
      } else if (typeof docAny.featurePolicy?.allowsFeature === 'function') {
        policyAllowed = docAny.featurePolicy.allowsFeature('usb');
      }
    } catch {
      policyAllowed = true;
    }

    if (!policyAllowed) {
      return {
        supported: true,
        secureContext,
        inIframe,
        policyAllowed: false,
        reason: 'iframe_blocked',
        message:
          'El acceso WebUSB está bloqueado por la política de este marco integrado (iframe). Ábrala en una pestaña independiente o use el puente rtl_tcp/WS.',
      };
    }

    return {
      supported: true,
      secureContext,
      inIframe,
      policyAllowed: true,
      reason: 'ready',
      message: null,
    };
  }

  public isWebUsbSupported(): boolean {
    return this.getWebUsbStatus().supported;
  }

  private getDeviceId(dev: UsbDeviceLike, idx: number | string = 0): string {
    return `${dev.vendorId.toString(16)}:${dev.productId.toString(16)}:${dev.serialNumber || idx}`;
  }

  private toDeviceInfo(dev: UsbDeviceLike, idx: number | string = 0): RtlDeviceInfo {
    return {
      id: this.getDeviceId(dev, idx),
      vendorId: dev.vendorId,
      productId: dev.productId,
      productName: dev.productName || 'RTL2832U SDR',
      manufacturerName: dev.manufacturerName || 'Realtek',
      serialNumber: dev.serialNumber,
    };
  }

  private formatUsbError(err: unknown): string {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const name = err instanceof Error ? err.name : '';
    const lower = rawMsg.toLowerCase();

    if (lower.includes('permissions policy') || lower.includes('disallowed by permissions')) {
      return 'WebUSB bloqueado por Permissions-Policy del marco actual. Abra la app en una pestaña independiente HTTPS o use el puente ws://127.0.0.1:8765.';
    }
    if (name === 'SecurityError' || lower.includes('access denied') || lower.includes('security')) {
      return `Acceso USB denegado (${rawMsg}). En Windows instale el controlador WinUSB con Zadig en «Bulk-In, Interface (Interface 0)».`;
    }
    if (lower.includes('unable to claim interface') || lower.includes('claiminterface') || lower.includes('busy')) {
      return `La interfaz USB está ocupada por otro programa o driver (${rawMsg}). Cierre SDR#/SDR++/rtl_tcp; en Windows use Zadig (WinUSB en Interface 0) y en Linux ejecute «sudo rmmod dvb_usb_rtl28xxu».`;
    }
    return `No se pudo reclamar el dispositivo RTL USB (${rawMsg}). En Windows asegure WinUSB (Zadig en Interface 0) y cierre otras apps SDR; en Linux libere dvb_usb_rtl28xxu.`;
  }

  private queueUsbCommand(task: (tuner: Rtl2832uUsbDevice) => Promise<void>): void {
    const tuner = this.usbTuner;
    if (!tuner || this.activeMode !== 'webusb') return;
    this.usbCmdQueue = this.usbCmdQueue
      .then(() => task(tuner))
      .catch(() => {
        // ignore transient USB control glitch during rapid tuning
      });
  }

  public updateActiveConfig(config: RtlConfig): void {
    const prev = this.activeConfig;
    this.activeConfig = config;
    if (this.activeMode === 'webusb' && this.usbTuner) {
      const freqChanged = prev && Math.abs(prev.freqOffsetMHz - config.freqOffsetMHz) > 1e-6;
      const srChanged = !prev || prev.sampleRateHz !== config.sampleRateHz;
      const gainChanged = !prev || prev.agc !== config.agc || prev.gainDb !== config.gainDb;
      const ppmChanged = !prev || prev.ppmError !== config.ppmError;
      const biasChanged = !prev || prev.biasT !== config.biasT;

      this.queueUsbCommand(async (tuner) => {
        if (ppmChanged) await tuner.setFreqCorrection(config.ppmError);
        if (srChanged) await tuner.setSampleRate(config.sampleRateHz);
        if (gainChanged) await tuner.setGain(config.agc, config.gainDb);
        if (biasChanged) await tuner.setBiasT(config.biasT);
        if (freqChanged) {
          const targetHz = Math.round((this.currentFrequencyMHz + config.freqOffsetMHz) * 1_000_000);
          await tuner.setCenterFreq(targetHz);
        }
      });
    }
  }

  public setFrequencyMHz(freqMHz: number): void {
    if (Math.abs(freqMHz - this.currentFrequencyMHz) > 0.0005) {
      this.currentFrequencyMHz = freqMHz;
      this.iqPending = new Uint8Array(0);
      this.tetraDecoder.reset();
      if (this.activeMode === 'webusb' && this.usbTuner) {
        const offset = this.activeConfig?.freqOffsetMHz ?? 0;
        const targetHz = Math.round((freqMHz + offset) * 1_000_000);
        this.queueUsbCommand((tuner) => tuner.setCenterFreq(targetHz));
      }
    }
  }

  private ingestCu8Chunk(
    chunk: Uint8Array,
    outputBins: number,
    cfg: RtlConfig,
    baseMetrics: Partial<LockMetrics>,
    callbacks: RtlFrameCallbacks
  ): void {
    const combined = new Uint8Array(this.iqPending.length + chunk.length);
    combined.set(this.iqPending, 0);
    combined.set(chunk, this.iqPending.length);

    // Ensure at least ~2 full TETRA bursts fit per analysis window (64 KB @ 1 MSPS, 128 KB @ >=1.8 MSPS)
    const minBlockBytes = cfg.sampleRateHz >= 1_800_000 ? 131_072 : 65_536;
    if (combined.length < minBlockBytes) {
      this.iqPending = combined;
      return;
    }

    const evenLen = combined.length & ~1;
    this.iqPending = new Uint8Array(0);
    this.processCu8Frame(combined.subarray(0, evenLen), outputBins, cfg, baseMetrics, callbacks);
  }

  private processCu8Frame(
    bytes: Uint8Array,
    outputBins: number,
    cfg: RtlConfig,
    baseMetrics: Partial<LockMetrics>,
    callbacks: RtlFrameCallbacks
  ): void {
    const res = computeSpectrumFromCu8(bytes, outputBins, cfg.sampleRateHz, cfg.deEmphasis);
    callbacks.onSpectrum(res.bins, res.peakDbm, res.noiseFloorDbm);
    callbacks.onConstellation(res.constellation);
    callbacks.onDecodedAudio?.(res.audioPcm, res.audioSampleRate);

    const tetraOut = this.tetraDecoder.processCu8(
      bytes,
      cfg.sampleRateHz,
      res.afcHz,
      this.currentFrequencyMHz,
      res.peakDbm,
      res.snrDb
    );

    callbacks.onMetrics?.({
      ...baseMetrics,
      rssiDbm: Number(res.peakDbm.toFixed(1)),
      noiseFloorDbm: Number(res.noiseFloorDbm.toFixed(1)),
      snrDb: Number(res.snrDb.toFixed(1)),
      afcHz: res.afcHz,
      evmPercent: res.evmPercent,
      phaseErrorDeg: res.phaseErrorDeg,
      locked: res.locked || tetraOut.stats.crcPass > 0,
      audioMode: 'iq_demod',
      ...tetraOut.metricsPatch,
    });

    if (tetraOut.timeslotsPatch) {
      callbacks.onTimeslots?.(tetraOut.timeslotsPatch);
    }
    if (tetraOut.frames.length > 0) {
      callbacks.onFrames?.(tetraOut.frames);
    }
    if (tetraOut.stats.burstsSynced > 0) {
      callbacks.onTetraStats?.(tetraOut.stats);
    }
    for (const c of tetraOut.calls) {
      callbacks.onCallEvent?.(c);
    }
  }

  public async listAuthorizedUsbDevices(): Promise<RtlDeviceInfo[]> {
    const usb = this.getUsb();
    if (!usb) return [];
    try {
      const devices = await usb.getDevices();
      return devices.map((d, idx) => this.toDeviceInfo(d, idx));
    } catch {
      return [];
    }
  }

  public async requestUsbDevice(allowAllUsb = false): Promise<RtlDeviceInfo | null> {
    const status = this.getWebUsbStatus();
    if (status.reason !== 'ready') {
      throw new Error(status.message || 'WebUSB no está disponible en este contexto.');
    }
    const usb = this.getUsb()!;
    let dev: UsbDeviceLike;
    try {
      dev = await usb.requestDevice({filters: allowAllUsb ? [] : RTL_USB_FILTERS});
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotFoundError') {
        return null;
      }
      throw new Error(this.formatUsbError(err));
    }

    const authorized = await usb.getDevices().catch(() => []);
    const matchedIdx = authorized.findIndex(
      (d) =>
        d.vendorId === dev.vendorId &&
        d.productId === dev.productId &&
        (d.serialNumber || '') === (dev.serialNumber || '')
    );
    return this.toDeviceInfo(dev, matchedIdx >= 0 ? matchedIdx : 0);
  }

  public async listAudioInputDevices(): Promise<AudioDeviceOption[]> {
    const md = this.getMediaDevices();
    if (!md?.enumerateDevices) {
      return [];
    }
    try {
      const all = await md.enumerateDevices();
      return all
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          deviceId: d.deviceId || `in-${idx}`,
          label:
            d.label ||
            (d.deviceId === 'default'
              ? 'Entrada predeterminada del sistema'
              : `Entrada de audio ${idx + 1}`),
          isDefault: d.deviceId === 'default' || idx === 0,
        }));
    } catch {
      return [];
    }
  }

  public async connectWebUsb(
    config: RtlConfig,
    callbacks: RtlFrameCallbacks,
    outputBins = 256,
    initialFrequencyMHz = 380,
    preferredDeviceId?: string
  ): Promise<RtlDeviceInfo> {
    const status = this.getWebUsbStatus();
    if (status.reason !== 'ready') {
      throw new Error(status.message || 'WebUSB no está disponible.');
    }

    await this.disconnect();
    const usb = this.getUsb()!;

    const existing = await usb.getDevices().catch(() => []);
    let dev: UsbDeviceLike | undefined;
    let devIdx = 0;

    if (preferredDeviceId) {
      const idx = existing.findIndex((d, i) => this.getDeviceId(d, i) === preferredDeviceId);
      if (idx >= 0) {
        dev = existing[idx];
        devIdx = idx;
      }
    } else if (existing.length > 0) {
      const knownIdx = existing.findIndex((d) =>
        RTL_USB_FILTERS.some((f) => f.vendorId === d.vendorId)
      );
      devIdx = knownIdx >= 0 ? knownIdx : 0;
      dev = existing[devIdx];
    }

    if (!dev) {
      try {
        dev = await usb.requestDevice({filters: RTL_USB_FILTERS});
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotFoundError') {
          throw new Error(
            'No se seleccionó ningún RTL USB. Si su dongle no aparece en la ventana, instale el driver WinUSB con Zadig o use «Ver todos los USB».'
          );
        }
        throw new Error(this.formatUsbError(err));
      }
      const after = await usb.getDevices().catch(() => []);
      const idx = after.findIndex(
        (d) =>
          d.vendorId === dev!.vendorId &&
          d.productId === dev!.productId &&
          (d.serialNumber || '') === (dev!.serialNumber || '')
      );
      devIdx = idx >= 0 ? idx : 0;
    }

    let ifaceNum = 0;
    let bulkInEndpoint = 1;
    try {
      if (!dev.opened) {
        await dev.open();
      }
      if (!dev.configuration) {
        await dev.selectConfiguration(1);
      }
      const discovered = discoverUsbInterfaceAndEndpoint(dev);
      ifaceNum = discovered.interfaceNumber;
      bulkInEndpoint = discovered.bulkInEndpoint;
      await dev.claimInterface(ifaceNum);
      await dev.clearHalt?.('in', bulkInEndpoint).catch(() => {});
    } catch (err) {
      await dev.close().catch(() => {});
      throw new Error(this.formatUsbError(err));
    }

    const tuner = new Rtl2832uUsbDevice(dev);
    const freqHz = Math.round((initialFrequencyMHz + config.freqOffsetMHz) * 1_000_000);
    try {
      await tuner.initialize({
        frequencyHz: freqHz,
        sampleRateHz: config.sampleRateHz,
        agc: config.agc,
        gainDb: config.gainDb,
        ppmError: config.ppmError,
        biasT: config.biasT,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await dev.releaseInterface(ifaceNum).catch(() => {});
      await dev.close().catch(() => {});
      throw new Error(
        `Fallo al inicializar el sintonizador RTL2832U/R820T2 (${msg}). Asegúrese de seleccionar Interface 0 (no el receptor IR Interface 1) en Zadig.`
      );
    }

    this.usbDevice = dev;
    this.usbTuner = tuner;
    this.usbInterfaceNumber = ifaceNum;
    this.usbCmdQueue = Promise.resolve();
    this.activeMode = 'webusb';
    this.activeConfig = config;
    this.currentFrequencyMHz = initialFrequencyMHz;
    this.iqPending = new Uint8Array(0);
    this.usbAbort = false;
    this.tetraDecoder.reset();

    const onDisconnectEvent = (ev?: {device?: UsbDeviceLike}) => {
      if (!ev?.device || ev.device === dev) {
        this.usbAbort = true;
        callbacks.onError?.('Dispositivo RTL USB desconectado físicamente.');
        void this.disconnect();
        callbacks.onDisconnected?.();
      }
    };
    this.usbDisconnectListener = onDisconnectEvent;
    try {
      usb.addEventListener('disconnect', onDisconnectEvent);
    } catch {
      // ignore if event listener unavailable
    }

    const info = this.toDeviceInfo(dev, devIdx);

    callbacks.onStatus?.(
      `RTL2832U (${tuner.getTunerName()}) · IF${ifaceNum}/EP${bulkInEndpoint} · ${(freqHz / 1e6).toFixed(4)} MHz · TetraEar activo`
    );

    const readLoop = async () => {
      while (!this.usbAbort && this.usbDevice?.opened) {
        try {
          const result = await this.usbDevice.transferIn(bulkInEndpoint, 65536);
          if (result.status === 'ok' && result.data && result.data.byteLength >= 1024) {
            const bytes = new Uint8Array(
              result.data.buffer,
              result.data.byteOffset,
              result.data.byteLength
            );
            const cfg = this.activeConfig ?? config;
            this.ingestCu8Chunk(
              bytes,
              outputBins,
              cfg,
              {
                carrierLabel: `${info.productName} (${tuner.getTunerName()})`,
                carrierService: `WebUSB TetraEar · ${(cfg.sampleRateHz / 1e6).toFixed(3)} MSPS`,
              },
              callbacks
            );
            await new Promise((r) => setTimeout(r, 4));
          } else if (result.status === 'stall') {
            await this.usbDevice.clearHalt?.('in', bulkInEndpoint).catch(() => {});
            await new Promise((r) => setTimeout(r, 20));
          } else {
            await new Promise((r) => setTimeout(r, 40));
          }
        } catch (err) {
          if (!this.usbAbort) {
            const msg = err instanceof Error ? err.message : 'Flujo IQ USB interrumpido';
            callbacks.onError?.(
              `Dispositivo abierto (${info.productName}), flujo USB detenido (${msg}). Verifique conexión USB o use el puente WebSocket local.`
            );
            break;
          }
        }
      }
    };

    void readLoop();
    return info;
  }

  public connectWebSocket(
    config: RtlConfig,
    frequencyMHz: number,
    callbacks: RtlFrameCallbacks,
    outputBins = 256
  ): void {
    void this.disconnect();
    const url = config.wsUrl.trim();
    if (!url || (!url.startsWith('ws://') && !url.startsWith('wss://'))) {
      callbacks.onError?.('Introduzca una URL WebSocket válida que comience por ws:// o wss://');
      return;
    }

    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
      socket.binaryType = 'arraybuffer';
    } catch (err) {
      callbacks.onError?.(
        `URL WebSocket inválida: ${err instanceof Error ? err.message : String(err)}`
      );
      return;
    }

    this.ws = socket;
    this.activeMode = 'websocket';
    this.activeConfig = config;
    this.currentFrequencyMHz = frequencyMHz;
    this.iqPending = new Uint8Array(0);
    this.tetraDecoder.reset();
    let seenRtlTcpHeader = false;
    callbacks.onStatus?.(`Conectando a ${url}...`);

    socket.onopen = () => {
      callbacks.onStatus?.(`Conectado a puente RTL / TetraEar-pa (${url})`);
      this.sendControlCommand({
        cmd: 'configure',
        mode: 'tetra',
        frequencyHz: Math.round((frequencyMHz + config.freqOffsetMHz) * 1_000_000),
        sampleRateHz: config.sampleRateHz,
        gainDb: config.agc ? null : config.gainDb,
        agc: config.agc,
        ppmError: config.ppmError,
        biasT: config.biasT,
        bandwidthKhz: config.channelBandwidthKhz,
        deEmphasis: config.deEmphasis,
      });
    };

    socket.onmessage = (event) => {
      if (event.data instanceof ArrayBuffer) {
        const view = new DataView(event.data);
        // Check for tagged decoded PCM audio frame: "PCM1" + uint32LE sampleRate + Int16LE samples
        if (
          event.data.byteLength >= 10 &&
          view.getUint8(0) === 0x50 &&
          view.getUint8(1) === 0x43 &&
          view.getUint8(2) === 0x4d &&
          view.getUint8(3) === 0x31
        ) {
          const sampleRate = view.getUint32(4, true) || 8000;
          const count = Math.floor((event.data.byteLength - 8) / 2);
          const pcm = new Float32Array(count);
          for (let i = 0; i < count; i++) {
            pcm[i] = view.getInt16(8 + i * 2, true) / 32768;
          }
          callbacks.onDecodedAudio?.(pcm, sampleRate);
          callbacks.onMetrics?.({audioMode: 'pcm_ws'});
          return;
        }

        let bytes = new Uint8Array(event.data);
        // Strip standard 12-byte rtl_tcp dongle info header ("RTL0") if present
        if (
          !seenRtlTcpHeader &&
          bytes.length >= 12 &&
          bytes[0] === 0x52 &&
          bytes[1] === 0x54 &&
          bytes[2] === 0x4c &&
          bytes[3] === 0x30
        ) {
          seenRtlTcpHeader = true;
          bytes = bytes.subarray(12);
        } else {
          seenRtlTcpHeader = true;
        }

        if (bytes.length >= 1024) {
          const cfg = this.activeConfig ?? config;
          this.ingestCu8Chunk(bytes, outputBins, cfg, {}, callbacks);
        }
        return;
      }

      if (typeof event.data === 'string') {
        try {
          const msg = JSON.parse(event.data) as Record<string, unknown>;
          if (msg.type === 'spectrum' && Array.isArray(msg.bins)) {
            const arr = Float32Array.from(msg.bins as number[]);
            const sorted = Array.from(arr).sort((a, b) => a - b);
            const floor = sorted[Math.floor(sorted.length * 0.25)] ?? -110;
            const peak = sorted[sorted.length - 1] ?? -110;
            callbacks.onSpectrum(arr, peak, floor);
          } else if (msg.type === 'metrics' && msg.data && typeof msg.data === 'object') {
            const data = msg.data as Partial<LockMetrics>;
            if (data.mcc && !data.countryLabel) {
              data.countryLabel = getCountryFromMcc(data.mcc);
            }
            callbacks.onMetrics?.(data);
          } else if (msg.type === 'timeslots' && Array.isArray(msg.slots)) {
            callbacks.onTimeslots?.(msg.slots as TimeslotState[]);
          } else if (msg.type === 'call' && msg.record && typeof msg.record === 'object') {
            callbacks.onCallEvent?.(msg.record as CallRecord);
          } else if (msg.type === 'frame' && msg.frame && typeof msg.frame === 'object') {
            callbacks.onFrames?.([msg.frame as DecodedTetraFrame]);
          } else if (msg.type === 'frames' && Array.isArray(msg.frames)) {
            callbacks.onFrames?.(msg.frames as DecodedTetraFrame[]);
          } else if (msg.type === 'stats' && msg.data && typeof msg.data === 'object') {
            callbacks.onTetraStats?.(msg.data as TetraEarStats);
          } else if (msg.type === 'constellation' && Array.isArray(msg.points)) {
            callbacks.onConstellation(msg.points as IqSamplePoint[]);
          } else if (msg.type === 'audio') {
            const sampleRate = Number(msg.sampleRate) || 8000;
            if (typeof msg.pcm16Base64 === 'string') {
              callbacks.onDecodedAudio?.(decodeBase64Pcm16(msg.pcm16Base64), sampleRate);
              callbacks.onMetrics?.({audioMode: 'pcm_ws'});
            } else if (Array.isArray(msg.pcm16)) {
              const arr = msg.pcm16 as number[];
              const pcm = new Float32Array(arr.length);
              for (let i = 0; i < arr.length; i++) pcm[i] = Math.max(-1, Math.min(1, arr[i] / 32768));
              callbacks.onDecodedAudio?.(pcm, sampleRate);
              callbacks.onMetrics?.({audioMode: 'pcm_ws'});
            } else if (Array.isArray(msg.samples)) {
              callbacks.onDecodedAudio?.(Float32Array.from(msg.samples as number[]), sampleRate);
              callbacks.onMetrics?.({audioMode: 'pcm_ws'});
            }
          }
        } catch {
          // ignore malformed JSON frame
        }
      }
    };

    socket.onerror = () => {
      callbacks.onError?.(
        `No se pudo conectar con ${url}. Verifique que el puente rtl_tcp/TETRA WebSocket esté en ejecución.`
      );
    };

    socket.onclose = () => {
      if (this.ws === socket) {
        this.ws = null;
        this.activeMode = null;
        callbacks.onDisconnected?.();
      }
    };
  }

  public async connectAudioInput(
    config: RtlConfig,
    callbacks: RtlFrameCallbacks,
    outputBins = 256
  ): Promise<void> {
    await this.disconnect();
    const md = this.getMediaDevices();
    if (!md?.getUserMedia) {
      throw new Error('Este navegador no admite captura de entrada de audio.');
    }

    const constraints: MediaStreamConstraints = {
      audio: {
        deviceId:
          config.audioInputDeviceId && config.audioInputDeviceId !== 'default'
            ? {exact: config.audioInputDeviceId}
            : undefined,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    };

    const stream = await md.getUserMedia(constraints);
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
    const ctx = new AudioCtx();
    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.65;
    src.connect(analyser);

    this.audioStream = stream;
    this.audioCtx = ctx;
    this.audioAnalyser = analyser;
    this.activeMode = 'audio_in';
    this.activeConfig = config;

    // Route live audio straight through filtered pipeline to the selected Windows output device
    callbacks.onAudioInputStream?.(stream);

    const freqData = new Float32Array(analyser.frequencyBinCount);
    const timeData = new Float32Array(analyser.fftSize);
    const label = stream.getAudioTracks()[0]?.label || 'Entrada de audio I/Q';
    callbacks.onStatus?.(`Escuchando y enrutando entrada real: ${label}`);

    this.audioTimer = window.setInterval(() => {
      if (!this.audioAnalyser) return;
      this.audioAnalyser.getFloatFrequencyData(freqData);
      this.audioAnalyser.getFloatTimeDomainData(timeData);

      const bins = new Float32Array(outputBins);
      const sorted: number[] = [];
      for (let i = 0; i < outputBins; i++) {
        const idx = Math.floor((i / outputBins) * (freqData.length * 0.85));
        const val = Math.max(-120, Math.min(-35, freqData[idx] - 10));
        bins[i] = Number.isFinite(val) ? val : -120;
        sorted.push(bins[i]);
      }
      sorted.sort((a, b) => a - b);
      const floor = sorted[Math.floor(sorted.length * 0.25)] ?? -112;
      const peak = sorted[sorted.length - 1] ?? -112;
      const snr = Math.max(0, peak - floor);

      const constellation: IqSamplePoint[] = [];
      for (let i = 0; i < timeData.length - 16 && constellation.length < 110; i += 8) {
        constellation.push({
          i: Math.max(-1, Math.min(1, timeData[i] * 2.2)),
          q: Math.max(-1, Math.min(1, timeData[i + 4] * 2.2)),
        });
      }

      callbacks.onSpectrum(bins, peak, floor);
      callbacks.onConstellation(constellation);
      callbacks.onMetrics?.({
        rssiDbm: Number(peak.toFixed(1)),
        noiseFloorDbm: Number(floor.toFixed(1)),
        snrDb: Number(snr.toFixed(1)),
        carrierLabel: label,
        carrierService: 'Entrada IF / Discriminador en vivo',
        locked: snr > 12,
        audioMode: 'audio_passthrough',
      });
    }, 90);
  }

  public async loadIqFile(
    file: File,
    config: RtlConfig,
    callbacks: RtlFrameCallbacks,
    outputBins = 256
  ): Promise<void> {
    await this.disconnect();
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (bytes.length < 1024) {
      throw new Error('El archivo I/Q es demasiado pequeño (mínimo 1024 bytes).');
    }

    this.fileData = bytes;
    this.fileOffset = 0;
    this.iqPending = new Uint8Array(0);
    this.activeMode = 'iq_file';
    this.activeConfig = config;
    this.tetraDecoder.reset();
    callbacks.onStatus?.(
      `Reproduciendo captura real: ${file.name} (${(bytes.length / (1024 * 1024)).toFixed(2)} MB) · Motor TetraEar π/4-DQPSK + Lower MAC activo`
    );

    const frameSize = config.sampleRateHz >= 1_800_000 ? 131072 : 65536;
    this.fileTimer = window.setInterval(() => {
      if (!this.fileData) return;
      if (this.fileOffset + frameSize > this.fileData.length) {
        this.fileOffset = 0;
      }
      const slice = this.fileData.subarray(this.fileOffset, this.fileOffset + frameSize);
      this.fileOffset += frameSize;

      const cfg = this.activeConfig ?? config;
      this.processCu8Frame(
        slice,
        outputBins,
        cfg,
        {
          carrierLabel: file.name,
          carrierService: 'Reproducción I/Q TetraEar (.cu8 / .raw)',
        },
        callbacks
      );
    }, 100);
  }

  public sendControlCommand(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(payload));
      } catch {
        // ignore
      }
    }
  }

  public getActiveMode(): RtlConfig['mode'] | null {
    return this.activeMode;
  }

  public async disconnect(): Promise<void> {
    this.usbAbort = true;
    this.activeMode = null;
    this.iqPending = new Uint8Array(0);
    this.tetraDecoder.reset();

    if (this.ws) {
      const s = this.ws;
      this.ws = null;
      try {
        s.close();
      } catch {
        // ignore
      }
    }

    if (this.usbDisconnectListener) {
      try {
        this.getUsb()?.removeEventListener('disconnect', this.usbDisconnectListener);
      } catch {
        // ignore
      }
      this.usbDisconnectListener = null;
    }

    if (this.usbDevice) {
      const d = this.usbDevice;
      const iface = this.usbInterfaceNumber;
      this.usbDevice = null;
      this.usbTuner = null;
      this.usbInterfaceNumber = 0;
      try {
        if (d.opened) {
          await d.releaseInterface(iface).catch(() => {});
          await d.close().catch(() => {});
        }
      } catch {
        // ignore
      }
    }

    if (this.audioTimer !== null) {
      window.clearInterval(this.audioTimer);
      this.audioTimer = null;
    }
    if (this.audioStream) {
      this.audioStream.getTracks().forEach((t) => t.stop());
      this.audioStream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.audioAnalyser = null;

    if (this.fileTimer !== null) {
      window.clearInterval(this.fileTimer);
      this.fileTimer = null;
    }
    this.fileData = null;
  }
}

export const rtlSource = new RtlSourceManager();
