/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Moon, RotateCcw, Sun} from 'lucide-react';
import {AudioOutputPanel} from './components/AudioOutputPanel';
import {CallLogTable} from './components/CallLogTable';
import {ConstellationCanvas} from './components/ConstellationCanvas';
import {EmergencyBanner} from './components/EmergencyBanner';
import {PipelineFlowBar} from './components/PipelineFlowBar';
import {RtlConnectionPanel} from './components/RtlConnectionPanel';
import {SpectrumCanvas} from './components/SpectrumCanvas';
import {TdmaTrafficPanel} from './components/TdmaTrafficPanel';
import {TelemetryChart} from './components/TelemetryChart';
import {TetraEarFramesPanel} from './components/TetraEarFramesPanel';
import {TetraToolsPanel} from './components/TetraToolsPanel';
import {TunerPanel} from './components/TunerPanel';
import {AudioRoutingMethod, AudioStreamTelemetry, audioEngine} from './lib/audioEngine';
import {rtlSource} from './lib/rtlSource';
import {createEmptyTetraEarStats} from './lib/tetraEarEngine';
import {
  TETRA_MAX_FREQ,
  TETRA_MIN_FREQ,
  calculateTetraChannel,
  clampFrequency,
  createEmptyTimeslots,
  createIdleMetrics,
  parseCallsFromCsv,
} from './lib/tetraEngine';
import {
  AppView,
  AudioDeviceOption,
  AudioOutputDevice,
  CallRecord,
  DecodedTetraFrame,
  EmergencyAlert,
  IqSamplePoint,
  LockMetrics,
  RtlConfig,
  RtlConnectionState,
  RtlDeviceInfo,
  ScanHit,
  TelemetryPoint,
  TetraEarStats,
  TetraPreset,
  ThemeMode,
  TimeslotState,
} from './types/tetra';

const APP_VERSION = '1.0.0';
const STORAGE_CALLS_KEY = 'tetra_rx_calls_v1';
const STORAGE_SESSION_KEY = 'tetra_rx_session_v1';
const STORAGE_MEMORIES_KEY = 'tetra_rx_memories_v1';
const STORAGE_THEME_KEY = 'tetra_rx_theme_v1';
const SPECTRUM_BINS = 256;

interface StoredSession {
  view: AppView;
  frequencyMHz: number;
  stepMHz: number;
  spanMHz: number;
  squelchDbm: number;
  volume: number;
  muted: boolean;
  alarmMuted: boolean;
  decodedAudioEnabled: boolean;
  sinkId: string;
  rtlConfig: RtlConfig;
  scanStartMHz: number;
  scanEndMHz: number;
  scanStepKhz: 12.5 | 25;
  scanDwellMs: number;
  scanHits: ScanHit[];
  lastSavedAt: number | null;
}

const DEFAULT_RTL_CONFIG: RtlConfig = {
  mode: 'websocket',
  wsUrl: '',
  sampleRateHz: 1_024_000,
  gainDb: 0.0,
  agc: false,
  ppmError: 0,
  freqOffsetMHz: 0,
  biasT: false,
  audioInputDeviceId: 'default',
  channelBandwidthKhz: 25,
  deEmphasis: true,
};

const VALID_VIEWS: AppView[] = ['monitor', 'traffic', 'tools', 'logs', 'audio'];

function loadTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(STORAGE_THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore
  }
  return 'dark';
}

function safeNumber(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function getEmptySession(): StoredSession {
  return {
    view: 'monitor',
    frequencyMHz: TETRA_MIN_FREQ,
    stepMHz: 0.025,
    spanMHz: 0.5,
    squelchDbm: -96,
    volume: 0.5,
    muted: false,
    alarmMuted: false,
    decodedAudioEnabled: true,
    sinkId: 'default',
    rtlConfig: {...DEFAULT_RTL_CONFIG},
    scanStartMHz: TETRA_MIN_FREQ,
    scanEndMHz: TETRA_MAX_FREQ,
    scanStepKhz: 25,
    scanDwellMs: 400,
    scanHits: [],
    lastSavedAt: null,
  };
}

function loadSession(): StoredSession {
  const base = getEmptySession();
  try {
    const raw = localStorage.getItem(STORAGE_SESSION_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (!parsed || typeof parsed !== 'object') return base;

    const rawCfg: Partial<RtlConfig> =
      parsed.rtlConfig && typeof parsed.rtlConfig === 'object' ? parsed.rtlConfig : {};

    const validHits: ScanHit[] = Array.isArray(parsed.scanHits)
      ? parsed.scanHits
          .filter(
            (h): h is ScanHit =>
              Boolean(h) &&
              typeof h === 'object' &&
              Number.isFinite(Number(h.frequencyMHz)) &&
              Number.isFinite(Number(h.peakDbm))
          )
          .map((h) => ({
            frequencyMHz: clampFrequency(Number(h.frequencyMHz)),
            peakDbm: Number(h.peakDbm),
            timestamp: safeNumber(h.timestamp, Date.now()),
            channelNumber: h.channelNumber === null ? null : safeNumber(h.channelNumber, 0),
          }))
          .slice(0, 100)
      : [];

    return {
      view:
        typeof parsed.view === 'string' && VALID_VIEWS.includes(parsed.view as AppView)
          ? (parsed.view as AppView)
          : 'monitor',
      frequencyMHz: clampFrequency(safeNumber(parsed.frequencyMHz, base.frequencyMHz)),
      stepMHz: Math.max(0.001, safeNumber(parsed.stepMHz, base.stepMHz)),
      spanMHz: Math.max(0.25, safeNumber(parsed.spanMHz, base.spanMHz)),
      squelchDbm: Math.max(-115, Math.min(-55, safeNumber(parsed.squelchDbm, base.squelchDbm))),
      volume: Math.max(0, Math.min(1, safeNumber(parsed.volume, base.volume))),
      muted: Boolean(parsed.muted),
      alarmMuted: Boolean(parsed.alarmMuted),
      decodedAudioEnabled: parsed.decodedAudioEnabled !== false,
      sinkId: typeof parsed.sinkId === 'string' && parsed.sinkId ? parsed.sinkId : 'default',
      rtlConfig: {
        ...DEFAULT_RTL_CONFIG,
        ...rawCfg,
        mode:
          rawCfg.mode === 'webusb' ||
          rawCfg.mode === 'websocket' ||
          rawCfg.mode === 'audio_in' ||
          rawCfg.mode === 'iq_file'
            ? rawCfg.mode
            : DEFAULT_RTL_CONFIG.mode,
        wsUrl: typeof rawCfg.wsUrl === 'string' ? rawCfg.wsUrl : '',
        audioInputDeviceId:
          typeof rawCfg.audioInputDeviceId === 'string' && rawCfg.audioInputDeviceId
            ? rawCfg.audioInputDeviceId
            : 'default',
        sampleRateHz: Math.max(256_000, safeNumber(rawCfg.sampleRateHz, DEFAULT_RTL_CONFIG.sampleRateHz)),
        gainDb: Math.max(0, safeNumber(rawCfg.gainDb, DEFAULT_RTL_CONFIG.gainDb)),
        agc: Boolean(rawCfg.agc),
        ppmError: safeNumber(rawCfg.ppmError, 0),
        freqOffsetMHz: safeNumber(rawCfg.freqOffsetMHz, 0),
        biasT: Boolean(rawCfg.biasT),
        channelBandwidthKhz: rawCfg.channelBandwidthKhz === 12.5 ? 12.5 : 25,
        deEmphasis: rawCfg.deEmphasis !== false,
      },
      scanStartMHz: clampFrequency(safeNumber(parsed.scanStartMHz, base.scanStartMHz)),
      scanEndMHz: clampFrequency(safeNumber(parsed.scanEndMHz, base.scanEndMHz)),
      scanStepKhz: parsed.scanStepKhz === 12.5 ? 12.5 : 25,
      scanDwellMs: Math.max(150, Math.min(3000, safeNumber(parsed.scanDwellMs, base.scanDwellMs))),
      scanHits: validHits,
      lastSavedAt:
        typeof parsed.lastSavedAt === 'number' && Number.isFinite(parsed.lastSavedAt)
          ? parsed.lastSavedAt
          : null,
    };
  } catch {
    return base;
  }
}

function loadCalls(): CallRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_CALLS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (c): c is CallRecord =>
          Boolean(c) &&
          typeof c === 'object' &&
          typeof c.id === 'string' &&
          Number.isFinite(Number(c.frequencyMHz)) &&
          Number.isFinite(Number(c.rssiDbm)) &&
          Number.isFinite(Number(c.snrDb)) &&
          Number.isFinite(Number(c.berPercent))
      )
      .map((c) => ({
        ...c,
        timestamp: safeNumber(c.timestamp, Date.now()),
        frequencyMHz: Number(c.frequencyMHz),
        rssiDbm: Number(c.rssiDbm),
        snrDb: Number(c.snrDb),
        berPercent: Number(c.berPercent),
        durationSec: safeNumber(c.durationSec, 0),
      }));
  } catch {
    return [];
  }
}

function loadMemories(): TetraPreset[] {
  try {
    const raw = localStorage.getItem(STORAGE_MEMORIES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is TetraPreset =>
          Boolean(m) &&
          typeof m === 'object' &&
          typeof m.id === 'string' &&
          typeof m.label === 'string' &&
          Number.isFinite(Number(m.frequencyMHz))
      )
      .map((m) => ({
        ...m,
        frequencyMHz: clampFrequency(Number(m.frequencyMHz)),
      }));
  } catch {
    return [];
  }
}

export default function App() {
  const initialSession = useMemo(() => loadSession(), []);
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme());
  const isDark = theme === 'dark';

  const [view, setView] = useState<AppView>(initialSession.view);
  const [frequencyMHz, setFrequencyMHz] = useState(initialSession.frequencyMHz);
  const [stepMHz, setStepMHz] = useState(initialSession.stepMHz);
  const [spanMHz, setSpanMHz] = useState(initialSession.spanMHz);
  const [squelchDbm, setSquelchDbm] = useState(initialSession.squelchDbm);
  const [memories, setMemories] = useState<TetraPreset[]>(() => loadMemories());
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(initialSession.lastSavedAt);
  const [confirmReset, setConfirmReset] = useState(false);

  // RTL-SDR real connection state
  const [rtlConfig, setRtlConfig] = useState<RtlConfig>(initialSession.rtlConfig);
  const [connectionState, setConnectionState] = useState<RtlConnectionState>('disconnected');
  const [rtlStatusMsg, setRtlStatusMsg] = useState<string | null>(null);
  const [rtlErrorMsg, setRtlErrorMsg] = useState<string | null>(null);
  const [authorizedUsbDevices, setAuthorizedUsbDevices] = useState<RtlDeviceInfo[]>([]);
  const [selectedUsbId, setSelectedUsbId] = useState<string | null>(null);
  const [connectedUsbDevice, setConnectedUsbDevice] = useState<RtlDeviceInfo | null>(null);
  const [audioInputDevices, setAudioInputDevices] = useState<AudioDeviceOption[]>([]);
  const webUsbStatus = useMemo(() => rtlSource.getWebUsbStatus(), []);

  // Windows physical & virtual audio output state
  const [outputDevices, setOutputDevices] = useState<AudioOutputDevice[]>([
    {
      deviceId: 'default',
      label: 'Salida predeterminada del sistema',
      isDefault: true,
      category: 'default',
    },
  ]);
  const [physicalCount, setPhysicalCount] = useState(0);
  const [virtualCount, setVirtualCount] = useState(0);
  const [selectedDeviceId, setSelectedDeviceId] = useState(initialSession.sinkId);
  const [labelsHidden, setLabelsHidden] = useState(false);
  const [sinkSupported, setSinkSupported] = useState(true);
  const nativePickerSupported = useMemo(() => audioEngine.supportsNativeOutputPicker(), []);
  const [routingMethod, setRoutingMethod] = useState<AudioRoutingMethod>(() =>
    audioEngine.getRoutingMethod()
  );
  const [decodedAudioEnabled, setDecodedAudioEnabled] = useState(initialSession.decodedAudioEnabled);
  const [audioStatusMsg, setAudioStatusMsg] = useState<string | null>(null);
  const [volume, setVolume] = useState(initialSession.volume);
  const [muted, setMuted] = useState(initialSession.muted);
  const [alarmMuted, setAlarmMuted] = useState(initialSession.alarmMuted);
  const [outputLevel, setOutputLevel] = useState(0);
  const [audioTelemetry, setAudioTelemetry] = useState<AudioStreamTelemetry>({
    packetsReceived: 0,
    lastPacketAt: null,
    sampleRate: 8000,
    active: false,
  });

  // Real measurement buffers (completely empty until real RTL source connects)
  const [metrics, setMetrics] = useState<LockMetrics>(() =>
    createIdleMetrics(initialSession.frequencyMHz, initialSession.rtlConfig.channelBandwidthKhz)
  );
  const [spectrumData, setSpectrumData] = useState<Float32Array>(() =>
    new Float32Array(SPECTRUM_BINS).fill(-120)
  );
  const [iqSamples, setIqSamples] = useState<IqSamplePoint[]>([]);
  const [timeslots, setTimeslots] = useState<TimeslotState[]>(() => createEmptyTimeslots());
  const [telemetry, setTelemetry] = useState<TelemetryPoint[]>([]);
  const [calls, setCalls] = useState<CallRecord[]>(() => loadCalls());
  const [alerts, setAlerts] = useState<EmergencyAlert[]>([]);
  const [decodedFrames, setDecodedFrames] = useState<DecodedTetraFrame[]>([]);
  const [tetraStats, setTetraStats] = useState<TetraEarStats>(() => createEmptyTetraEarStats());

  // Band scanner state (restored from last session)
  const [isScanning, setIsScanning] = useState(false);
  const [scanStartMHz, setScanStartMHz] = useState(initialSession.scanStartMHz);
  const [scanEndMHz, setScanEndMHz] = useState(initialSession.scanEndMHz);
  const [scanStepKhz, setScanStepKhz] = useState<12.5 | 25>(initialSession.scanStepKhz);
  const [scanDwellMs, setScanDwellMs] = useState(initialSession.scanDwellMs);
  const [scanHits, setScanHits] = useState<ScanHit[]>(initialSession.scanHits);

  const isConnected = connectionState === 'connected';
  const freqRef = useRef(frequencyMHz);
  const squelchRef = useRef(squelchDbm);
  const peakRef = useRef<number>(-120);
  const floorRef = useRef<number>(-120);
  const lastTelemetryRef = useRef<number>(0);
  const rtlSectionRef = useRef<HTMLDivElement | null>(null);
  const didMountRef = useRef(false);

  useEffect(() => {
    freqRef.current = frequencyMHz;
  }, [frequencyMHz]);

  useEffect(() => {
    squelchRef.current = squelchDbm;
  }, [squelchDbm]);

  // Apply Tailwind v4 `.dark` class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem(STORAGE_THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  // Persist complete last session & settings automatically
  useEffect(() => {
    const now = didMountRef.current ? Date.now() : lastSavedAt ?? Date.now();
    didMountRef.current = true;
    const payload: StoredSession = {
      view,
      frequencyMHz,
      stepMHz,
      spanMHz,
      squelchDbm,
      volume,
      muted,
      alarmMuted,
      decodedAudioEnabled,
      sinkId: selectedDeviceId,
      rtlConfig,
      scanStartMHz,
      scanEndMHz,
      scanStepKhz,
      scanDwellMs,
      scanHits: scanHits.slice(0, 100),
      lastSavedAt: now,
    };
    try {
      localStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify(payload));
      setLastSavedAt((prev) => (prev === now ? prev : now));
    } catch {
      // ignore
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    view,
    frequencyMHz,
    stepMHz,
    spanMHz,
    squelchDbm,
    volume,
    muted,
    alarmMuted,
    decodedAudioEnabled,
    selectedDeviceId,
    rtlConfig,
    scanStartMHz,
    scanEndMHz,
    scanStepKhz,
    scanDwellMs,
    scanHits,
  ]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CALLS_KEY, JSON.stringify(calls.slice(0, 500)));
    } catch {
      // ignore
    }
  }, [calls]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_MEMORIES_KEY, JSON.stringify(memories));
    } catch {
      // ignore
    }
  }, [memories]);

  // Audio devices (physical + virtual Windows outputs) & RTL discovery
  const refreshAudioDevices = useCallback(async (silent = false) => {
    const outRes = await audioEngine.enumerateOutputDevices();
    setOutputDevices(outRes.devices);
    setPhysicalCount(outRes.physicalCount);
    setVirtualCount(outRes.virtualCount);
    setLabelsHidden(outRes.labelsHidden);
    setSinkSupported(outRes.supported);
    setRoutingMethod(audioEngine.getRoutingMethod());

    setSelectedDeviceId((curr) => {
      const target = outRes.devices.some((d) => d.deviceId === curr)
        ? curr
        : outRes.devices[0]?.deviceId ?? 'default';
      void audioEngine.setOutputDevice(target).then((res) => {
        setRoutingMethod(res.method);
        if (res.fallbackToDefault) {
          setSelectedDeviceId('default');
        }
      });
      return target;
    });

    const inputs = await rtlSource.listAudioInputDevices();
    setAudioInputDevices(inputs);

    if (!silent) {
      setAudioStatusMsg(
        `Detectadas ${outRes.devices.length} salidas (${outRes.physicalCount} físicas, ${outRes.virtualCount} virtuales) y ${inputs.length} entradas.`
      );
      window.setTimeout(() => setAudioStatusMsg(null), 4000);
    }
  }, []);

  const refreshRtlDevices = useCallback(async () => {
    const usbList = await rtlSource.listAuthorizedUsbDevices();
    setAuthorizedUsbDevices(usbList);
    setSelectedUsbId((curr) =>
      curr && usbList.some((d) => d.id === curr) ? curr : usbList[0]?.id ?? null
    );
    const inputs = await rtlSource.listAudioInputDevices();
    setAudioInputDevices(inputs);
  }, []);

  useEffect(() => {
    audioEngine.setVolume(volume);
    audioEngine.setMuted(muted);
    audioEngine.setDecodedAudioEnabled(decodedAudioEnabled);
    void refreshAudioDevices(true);
    void refreshRtlDevices();

    const onDeviceChange = () => {
      void refreshAudioDevices(true);
      void refreshRtlDevices();
    };
    try {
      navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange);
    } catch {
      // ignore in restricted iframe environments
    }

    const meterTimer = window.setInterval(() => {
      setOutputLevel(audioEngine.getOutputLevel());
      setAudioTelemetry(audioEngine.getAudioTelemetry());
    }, 100);

    return () => {
      try {
        navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange);
      } catch {
        // ignore in restricted iframe environments
      }
      window.clearInterval(meterTimer);
      void rtlSource.disconnect();
      audioEngine.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Emergency alarm chime loop (only on real decoded emergency call events)
  useEffect(() => {
    if (alerts.length > 0 && !alarmMuted && !muted) {
      audioEngine.startEmergencyChimeLoop();
    } else {
      audioEngine.stopEmergencyChimeLoop();
    }
  }, [alerts.length, alarmMuted, muted]);

  // Callbacks invoked by real RTL/WS/Audio/File streams
  const makeStreamCallbacks = useCallback(
    () => ({
      onSpectrum: (bins: Float32Array, peakDbm: number, noiseFloorDbm: number) => {
        peakRef.current = peakDbm;
        floorRef.current = noiseFloorDbm;
        setSpectrumData(bins);

        const now = Date.now();
        if (now - lastTelemetryRef.current >= 1000) {
          lastTelemetryRef.current = now;
          const snr = Math.max(0, peakDbm - noiseFloorDbm);
          setTelemetry((prev) => [
            ...prev.slice(-59),
            {
              time: now,
              rssiDbm: Number(peakDbm.toFixed(1)),
              snrDb: Number(snr.toFixed(1)),
              berPercent: 0,
              trafficLoad: peakDbm >= squelchRef.current ? Math.min(100, Math.round(snr * 2.5)) : 0,
            },
          ]);
        }
      },
      onConstellation: (samples: IqSamplePoint[]) => {
        setIqSamples(samples);
      },
      onDecodedAudio: (pcm: Float32Array, sampleRate: number) => {
        // Gate raw IQ discriminator hiss by squelch threshold so quiet channels stay silent;
        // always play decoded ACELP PCM1 voice frames from WebSocket bridge
        if (peakRef.current >= squelchRef.current || rtlSource.getActiveMode() === 'websocket') {
          audioEngine.pushDecodedPcm(pcm, sampleRate, rtlConfig.channelBandwidthKhz);
        }
      },
      onAudioInputStream: (stream: MediaStream) => {
        audioEngine.connectInputStream(
          stream,
          rtlConfig.channelBandwidthKhz,
          rtlConfig.deEmphasis
        );
        setRoutingMethod(audioEngine.getRoutingMethod());
      },
      onMetrics: (partial: Partial<LockMetrics>) => {
        setMetrics((prev) => ({
          ...prev,
          ...partial,
          frequencyMHz: freqRef.current,
        }));
      },
      onTimeslots: (slots: TimeslotState[]) => {
        setTimeslots(slots);
      },
      onCallEvent: (record: CallRecord) => {
        setCalls((prev) => [record, ...prev].slice(0, 500));
        if (record.type === 'emergency') {
          setAlerts((prev) => [
            {
              id: `em-${record.id}`,
              callId: record.id,
              timestamp: record.timestamp,
              frequencyMHz: record.frequencyMHz,
              timeslot: record.timeslot,
              ssi: record.ssi,
              gssi: record.gssi,
              groupName: record.groupName,
              callerLabel: record.callerLabel,
              rssiDbm: record.rssiDbm,
              snrDb: record.snrDb,
              mcc: record.mcc,
              mnc: record.mnc,
              la: record.la,
              message: record.sdsMessage || 'Llamada prioritaria de emergencia recibida.',
              acknowledged: false,
            },
            ...prev,
          ]);
          setAlarmMuted(false);
        }
      },
      onFrames: (newFrames: DecodedTetraFrame[]) => {
        if (newFrames.length > 0) {
          setDecodedFrames((prev) => [...newFrames.reverse(), ...prev].slice(0, 250));
        }
      },
      onTetraStats: (nextStats: TetraEarStats) => {
        setTetraStats(nextStats);
      },
      onStatus: (msg: string) => {
        setRtlStatusMsg(msg);
        setRtlErrorMsg(null);
      },
      onError: (errMsg: string) => {
        setRtlErrorMsg(errMsg);
        setConnectionState('error');
      },
      onDisconnected: () => {
        audioEngine.disconnectInputStream();
        setConnectionState('disconnected');
        setConnectedUsbDevice(null);
        setIsScanning(false);
        setMetrics(createIdleMetrics(freqRef.current, rtlConfig.channelBandwidthKhz));
        setTimeslots(createEmptyTimeslots());
        setIqSamples([]);
        setTetraStats(createEmptyTetraEarStats());
      },
    }),
    [rtlConfig.channelBandwidthKhz, rtlConfig.deEmphasis]
  );

  const handleConnectRtl = async (explicitUsbId?: string) => {
    audioEngine.unlock();
    audioEngine.resetTelemetry();
    setRtlErrorMsg(null);
    setRtlStatusMsg(null);
    setConnectionState('connecting');
    const cbs = makeStreamCallbacks();

    try {
      if (rtlConfig.mode === 'webusb') {
        const info = await rtlSource.connectWebUsb(
          rtlConfig,
          cbs,
          SPECTRUM_BINS,
          frequencyMHz,
          explicitUsbId ?? selectedUsbId ?? undefined
        );
        setSelectedUsbId(info.id);
        setConnectedUsbDevice(info);
        setConnectionState('connected');
        await refreshRtlDevices();
      } else if (rtlConfig.mode === 'websocket') {
        if (!rtlConfig.wsUrl.trim()) {
          setConnectionState('error');
          setRtlErrorMsg('Introduzca la URL del puente WebSocket rtl_tcp/TETRA antes de conectar.');
          return;
        }
        rtlSource.connectWebSocket(rtlConfig, frequencyMHz, cbs, SPECTRUM_BINS);
        setConnectionState('connected');
      } else if (rtlConfig.mode === 'audio_in') {
        await rtlSource.connectAudioInput(rtlConfig, cbs, SPECTRUM_BINS);
        setConnectionState('connected');
      } else {
        setConnectionState('disconnected');
        setRtlStatusMsg('Seleccione un archivo .cu8 / .iq / .raw local para analizar y demodular.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setRtlErrorMsg(msg);
      setConnectionState('error');
    }
  };

  const handleDisconnectRtl = async () => {
    setIsScanning(false);
    audioEngine.disconnectInputStream();
    audioEngine.resetTelemetry();
    await rtlSource.disconnect();
    setConnectionState('disconnected');
    setConnectedUsbDevice(null);
    setRtlStatusMsg('Receptor desconectado.');
    setRtlErrorMsg(null);
    setMetrics(createIdleMetrics(frequencyMHz, rtlConfig.channelBandwidthKhz));
    setTimeslots(createEmptyTimeslots());
    setSpectrumData(new Float32Array(SPECTRUM_BINS).fill(-120));
    setIqSamples([]);
    setTetraStats(createEmptyTetraEarStats());
  };

  const handleRequestUsbPair = async (allowAllUsb = false) => {
    setRtlErrorMsg(null);
    try {
      const info = await rtlSource.requestUsbDevice(allowAllUsb);
      if (!info) {
        setRtlStatusMsg(
          allowAllUsb
            ? 'No se seleccionó ningún dispositivo USB.'
            : 'No se seleccionó ningún RTL USB. Si su dongle no aparece en la lista, pruebe «Ver todos los USB» o verifique WinUSB en Zadig.'
        );
        return;
      }
      setSelectedUsbId(info.id);
      setRtlStatusMsg(`Dispositivo USB autorizado: ${info.productName}. Conectando...`);
      await refreshRtlDevices();
      await handleConnectRtl(info.id);
    } catch (err) {
      setRtlErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleLoadIqFile = async (file: File) => {
    audioEngine.unlock();
    setRtlErrorMsg(null);
    setConnectionState('connecting');
    try {
      await rtlSource.loadIqFile(file, rtlConfig, makeStreamCallbacks(), SPECTRUM_BINS);
      setRtlConfig((prev) => ({...prev, mode: 'iq_file'}));
      setConnectionState('connected');
      setView('monitor');
    } catch (err) {
      setRtlErrorMsg(err instanceof Error ? err.message : String(err));
      setConnectionState('error');
    }
  };

  const handleImportCsvCalls = async (file: File) => {
    try {
      const text = await file.text();
      const imported = parseCallsFromCsv(text);
      if (imported.length === 0) {
        setRtlErrorMsg('El archivo CSV no contiene registros válidos de llamadas TETRA.');
        return;
      }
      setCalls((prev) => [...imported, ...prev].slice(0, 500));
      setRtlStatusMsg(`Importadas ${imported.length} llamadas desde ${file.name}.`);
      setView('logs');
    } catch {
      setRtlErrorMsg('No se pudo leer el archivo CSV seleccionado.');
    }
  };

  const handleUpdateRtlConfig = (patch: Partial<RtlConfig>) => {
    setRtlConfig((prev) => {
      const next = {...prev, ...patch};
      rtlSource.updateActiveConfig(next);
      if (rtlSource.getActiveMode() === 'websocket') {
        rtlSource.sendControlCommand({
          cmd: 'configure',
          mode: 'tetra',
          frequencyHz: Math.round((freqRef.current + next.freqOffsetMHz) * 1_000_000),
          sampleRateHz: next.sampleRateHz,
          gainDb: next.agc ? null : next.gainDb,
          agc: next.agc,
          ppmError: next.ppmError,
          biasT: next.biasT,
          bandwidthKhz: next.channelBandwidthKhz,
          deEmphasis: next.deEmphasis,
        });
      }
      return next;
    });
  };

  const handleTuneFrequency = useCallback(
    (nextFreq: number) => {
      const clamped = clampFrequency(nextFreq);
      setFrequencyMHz(clamped);
      setMetrics((prev) => ({...prev, frequencyMHz: clamped}));
      rtlSource.setFrequencyMHz(clamped);
      if (rtlSource.getActiveMode()) {
        audioEngine.unlock();
      }
      rtlSource.sendControlCommand({
        cmd: 'tune',
        frequencyHz: Math.round((clamped + rtlConfig.freqOffsetMHz) * 1_000_000),
      });
    },
    [rtlConfig.freqOffsetMHz]
  );

  // Real band scanner step loop
  useEffect(() => {
    if (!isScanning || !isConnected) return;
    const stepMHzVal = scanStepKhz / 1000;
    const timer = window.setInterval(() => {
      if (peakRef.current >= squelchRef.current && peakRef.current > -115) {
        const hitFreq = freqRef.current;
        const ch = calculateTetraChannel(hitFreq);
        setScanHits((prev) => {
          const exists = prev.some((h) => Math.abs(h.frequencyMHz - hitFreq) < 0.01);
          if (exists) {
            return prev.map((h) =>
              Math.abs(h.frequencyMHz - hitFreq) < 0.01
                ? {...h, peakDbm: Math.max(h.peakDbm, peakRef.current), timestamp: Date.now()}
                : h
            );
          }
          return [
            {
              frequencyMHz: hitFreq,
              peakDbm: peakRef.current,
              timestamp: Date.now(),
              channelNumber: ch.carrierNumber,
            },
            ...prev,
          ].slice(0, 100);
        });
      }

      const next = freqRef.current + stepMHzVal;
      const wrapped = next > scanEndMHz || next < scanStartMHz ? scanStartMHz : next;
      handleTuneFrequency(wrapped);
    }, scanDwellMs);

    return () => window.clearInterval(timer);
  }, [isScanning, isConnected, scanStartMHz, scanEndMHz, scanStepKhz, scanDwellMs, handleTuneFrequency]);

  const handleRequestDeviceLabels = async () => {
    const granted = await audioEngine.requestDeviceLabelsPermission();
    if (granted) {
      await refreshAudioDevices(false);
    } else {
      setAudioStatusMsg(
        'Permiso denegado: el navegador oculta los nombres reales de salidas físicas y virtuales.'
      );
    }
  };

  const handlePickNativeOutput = async () => {
    const picked = await audioEngine.pickOutputDeviceNative();
    if (!picked) return;
    audioEngine.unlock();
    const res = await audioEngine.setOutputDevice(picked.deviceId);
    setRoutingMethod(res.method);
    setSelectedDeviceId(picked.deviceId);
    setOutputDevices((prev) =>
      prev.some((d) => d.deviceId === picked.deviceId) ? prev : [...prev, picked]
    );
    setAudioStatusMsg(res.message || `Audio decodificado enrutado a: ${picked.label}`);
    window.setTimeout(() => setAudioStatusMsg(null), 4000);
  };

  const handleSelectDevice = async (deviceId: string) => {
    setSelectedDeviceId(deviceId);
    audioEngine.unlock();
    const res = await audioEngine.setOutputDevice(deviceId);
    setRoutingMethod(res.method);
    if (res.fallbackToDefault) {
      setSelectedDeviceId('default');
    }
    const chosen = outputDevices.find((d) => d.deviceId === deviceId)?.label || 'Salida seleccionada';
    setAudioStatusMsg(res.message || `Audio decodificado enrutado a: ${chosen}`);
    window.setTimeout(() => setAudioStatusMsg(null), 4000);
  };

  const handleToggleDecodedAudio = () => {
    audioEngine.unlock();
    setDecodedAudioEnabled((prev) => {
      const next = !prev;
      audioEngine.setDecodedAudioEnabled(next);
      return next;
    });
  };

  const handleChangeVolume = (val: number) => {
    audioEngine.unlock();
    setVolume(val);
    if (muted && val > 0) {
      setMuted(false);
      audioEngine.setMuted(false);
    }
    audioEngine.setVolume(val);
  };

  const handleToggleMute = () => {
    audioEngine.unlock();
    setMuted((prev) => {
      const next = !prev;
      audioEngine.setMuted(next);
      return next;
    });
  };

  const handleTestTone = () => {
    audioEngine.unlock();
    if (muted) {
      setMuted(false);
      audioEngine.setMuted(false);
    }
    audioEngine.playTestTone();
    const chosen = outputDevices.find((d) => d.deviceId === selectedDeviceId)?.label || 'salida activa';
    setAudioStatusMsg(`Tono de prueba enviado a: ${chosen}`);
    window.setTimeout(() => setAudioStatusMsg(null), 3500);
  };

  const handleAddMemory = (freq: number, label: string) => {
    const ch = calculateTetraChannel(freq);
    setMemories((prev) => [
      ...prev,
      {
        id: `mem-${Date.now()}`,
        frequencyMHz: freq,
        label,
        service: ch.bandLabel,
        channelNumber: ch.carrierNumber,
      },
    ]);
  };

  const handleRemoveMemory = (id: string) => {
    setMemories((prev) => prev.filter((m) => m.id !== id));
  };

  const handleResetSession = async () => {
    await handleDisconnectRtl();
    try {
      localStorage.removeItem(STORAGE_SESSION_KEY);
      localStorage.removeItem(STORAGE_CALLS_KEY);
      localStorage.removeItem(STORAGE_MEMORIES_KEY);
    } catch {
      // ignore
    }
    const fresh = getEmptySession();
    setView(fresh.view);
    setFrequencyMHz(fresh.frequencyMHz);
    setStepMHz(fresh.stepMHz);
    setSpanMHz(fresh.spanMHz);
    setSquelchDbm(fresh.squelchDbm);
    setVolume(fresh.volume);
    setMuted(fresh.muted);
    setAlarmMuted(fresh.alarmMuted);
    setDecodedAudioEnabled(fresh.decodedAudioEnabled);
    setSelectedDeviceId(fresh.sinkId);
    setRtlConfig(fresh.rtlConfig);
    setScanStartMHz(fresh.scanStartMHz);
    setScanEndMHz(fresh.scanEndMHz);
    setScanStepKhz(fresh.scanStepKhz);
    setScanDwellMs(fresh.scanDwellMs);
    setScanHits([]);
    setMemories([]);
    setCalls([]);
    setAlerts([]);
    setTelemetry([]);
    setDecodedFrames([]);
    setTetraStats(createEmptyTetraEarStats());
    setLastSavedAt(null);
    setConfirmReset(false);
    setRtlStatusMsg('Sesión restablecida desde cero.');
  };

  const squelchOpen = metrics.rssiDbm !== null && metrics.rssiDbm >= squelchDbm;
  const activeVoiceCount = timeslots.filter((s) => s.active && s.role !== 'MCCH').length;
  const totalEmergencies = calls.filter((c) => c.type === 'emergency').length;
  const activeOutputDevice =
    outputDevices.find((d) => d.deviceId === selectedDeviceId) ?? outputDevices[0];

  const navItems: Array<{id: AppView; label: string}> = [
    {id: 'monitor', label: 'Monitor RF'},
    {id: 'traffic', label: 'Tráfico TDMA'},
    {id: 'tools', label: 'Herramientas'},
    {id: 'logs', label: 'Registro'},
    {id: 'audio', label: 'Audio'},
  ];

  const handlePrimaryHeaderAction = () => {
    if (isConnected) {
      void handleDisconnectRtl();
    } else {
      setView('monitor');
      window.setTimeout(() => {
        rtlSectionRef.current?.scrollIntoView({behavior: 'smooth', block: 'nearest'});
      }, 60);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6F9] dark:bg-[#080C12] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[#DCE3EC] dark:border-[#1E293B] bg-white/95 dark:bg-[#0B111A]/95 backdrop-blur-sm">
        <div className="max-w-[1600px] mx-auto flex items-center justify-between gap-6 px-4 sm:px-6 h-14">
          {/* Zone 1: Brand wordmark + version */}
          <button
            type="button"
            onClick={() => setView('monitor')}
            className="flex items-baseline gap-2 font-mono font-bold tracking-tight text-slate-900 dark:text-slate-100 hover:text-cyan-700 dark:hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span className="text-base">TETRA RX</span>
            <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
              v{APP_VERSION}
            </span>
          </button>

          {/* Zone 2: Clean single-line nav links */}
          <nav className="hidden md:flex items-center gap-6" aria-label="Navegación principal">
            {navItems.map((item) => {
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setView(item.id)}
                  className={`py-1 text-sm whitespace-nowrap shrink-0 transition-colors border-b-2 cursor-pointer ${
                    active
                      ? 'border-cyan-600 dark:border-cyan-400 text-slate-900 dark:text-slate-100 font-medium'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Theme switch + primary RTL action */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              className="flex items-center justify-center w-9 h-9 border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] text-slate-700 dark:text-slate-300 hover:border-cyan-600 dark:hover:border-cyan-500 transition-colors cursor-pointer"
              title={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              aria-label={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            >
              {isDark ? <Sun className="w-4 h-4" aria-hidden="true" /> : <Moon className="w-4 h-4" aria-hidden="true" />}
            </button>

            <button
              type="button"
              onClick={handlePrimaryHeaderAction}
              className={`px-4 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                isConnected
                  ? 'border border-rose-500/60 bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-500/25'
                  : 'bg-cyan-700 dark:bg-cyan-500 text-white dark:text-slate-950 hover:bg-cyan-600 dark:hover:bg-cyan-400'
              }`}
            >
              {isConnected ? 'Desconectar RTL' : 'Conectar RTL'}
            </button>
          </div>
        </div>

        {/* Mobile navigation */}
        <nav
          className="flex md:hidden items-center gap-1 overflow-x-auto border-t border-[#DCE3EC] dark:border-[#1E293B] px-4 py-1.5"
          aria-label="Navegación móvil"
        >
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setView(item.id)}
              className={`px-3 py-1.5 text-xs whitespace-nowrap shrink-0 cursor-pointer ${
                view === item.id
                  ? 'bg-cyan-50 dark:bg-cyan-500/20 text-cyan-800 dark:text-cyan-200 font-medium'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </header>

      {/* Emergency Alert Banner (only shown on real decoded emergency events) */}
      <EmergencyBanner
        alerts={alerts}
        alarmMuted={alarmMuted}
        onTuneToAlert={(f) => {
          handleTuneFrequency(f);
          setView('monitor');
        }}
        onAcknowledge={(id) => {
          const target = alerts.find((a) => a.id === id);
          setAlerts((prev) => prev.filter((a) => a.id !== id));
          if (target) {
            setCalls((prev) =>
              prev.map((c) => (c.id === target.callId ? {...c, acknowledged: true} : c))
            );
          }
        }}
        onToggleAlarmMute={() => setAlarmMuted((v) => !v)}
      />

      {/* Main Content */}
      <main className="flex-1 max-w-[1600px] w-full mx-auto px-4 sm:px-6 py-5">
        {view === 'monitor' && (
          <div>
            <PipelineFlowBar
              rtlConfig={rtlConfig}
              connectionState={connectionState}
              frequencyMHz={frequencyMHz}
              metrics={metrics}
              tetraStats={tetraStats}
              selectedDevice={activeOutputDevice}
              routingMethod={routingMethod}
              audioTelemetry={audioTelemetry}
              decodedAudioEnabled={decodedAudioEnabled}
              muted={muted}
              outputLevel={outputLevel}
              onFocusRtl={() =>
                rtlSectionRef.current?.scrollIntoView({behavior: 'smooth', block: 'nearest'})
              }
              onOpenTraffic={() => setView('traffic')}
              onOpenAudio={() => setView('audio')}
              onToggleMute={handleToggleMute}
            />
            <div className="grid grid-cols-1 lg:grid-cols-[348px_minmax(0,1fr)] gap-5 items-start">
              {/* Left Sidebar */}
              <div className="flex flex-col gap-5">
                <div ref={rtlSectionRef}>
                  <RtlConnectionPanel
                    config={rtlConfig}
                    connectionState={connectionState}
                    statusMessage={rtlStatusMsg}
                    errorMessage={rtlErrorMsg}
                    webUsbStatus={webUsbStatus}
                    authorizedUsbDevices={authorizedUsbDevices}
                    selectedUsbId={selectedUsbId}
                    connectedUsbDevice={connectedUsbDevice}
                    audioInputDevices={audioInputDevices}
                    onChangeConfig={handleUpdateRtlConfig}
                    onSelectUsbId={setSelectedUsbId}
                    onConnect={() => void handleConnectRtl()}
                    onDisconnect={() => void handleDisconnectRtl()}
                    onRequestUsbPair={(allowAll) => void handleRequestUsbPair(allowAll)}
                    onRefreshDevices={() => void refreshRtlDevices()}
                    onLoadIqFile={(file) => void handleLoadIqFile(file)}
                    compact
                  />
                </div>

                <TunerPanel
                  frequencyMHz={frequencyMHz}
                  stepMHz={stepMHz}
                  metrics={metrics}
                  memories={memories}
                  onChangeFrequency={handleTuneFrequency}
                  onChangeStep={setStepMHz}
                  onAddMemory={handleAddMemory}
                  onRemoveMemory={handleRemoveMemory}
                />

                <AudioOutputPanel
                  devices={outputDevices}
                  physicalCount={physicalCount}
                  virtualCount={virtualCount}
                  selectedDeviceId={selectedDeviceId}
                  labelsHidden={labelsHidden}
                  sinkSupported={sinkSupported}
                  nativePickerSupported={nativePickerSupported}
                  routingMethod={routingMethod}
                  audioMode={metrics.audioMode}
                  audioTelemetry={audioTelemetry}
                  decodedAudioEnabled={decodedAudioEnabled}
                  statusMessage={audioStatusMsg}
                  volume={volume}
                  squelchDbm={squelchDbm}
                  muted={muted}
                  outputLevel={outputLevel}
                  squelchOpen={squelchOpen}
                  onSelectDevice={(id) => void handleSelectDevice(id)}
                  onPickNativeDevice={() => void handlePickNativeOutput()}
                  onRefreshDevices={() => void refreshAudioDevices(false)}
                  onRequestLabels={() => void handleRequestDeviceLabels()}
                  onToggleDecodedAudio={handleToggleDecodedAudio}
                  onChangeVolume={handleChangeVolume}
                  onChangeSquelch={setSquelchDbm}
                  onToggleMute={handleToggleMute}
                  onTestTone={handleTestTone}
                  variant="compact"
                />
              </div>

            {/* Right Main Viewport */}
            <div className="flex flex-col gap-5 min-w-0">
              {/* KPI Telemetry Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 border border-[#DCE3EC] dark:border-[#1E293B] bg-white dark:bg-[#0F1622] divide-y sm:divide-y-0 divide-x divide-[#DCE3EC] dark:divide-[#1E293B]">
                <div className="px-4 py-3">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Potencia pico (RSSI)</div>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {metrics.rssiDbm !== null ? metrics.rssiDbm.toFixed(1) : '—'}
                    </span>
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400">dBm</span>
                  </div>
                </div>
                <div className="px-4 py-3">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Relación señal / ruido</div>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="font-mono text-2xl font-semibold tabular-nums text-cyan-700 dark:text-cyan-300">
                      {metrics.snrDb !== null ? metrics.snrDb.toFixed(1) : '—'}
                    </span>
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400">dB</span>
                  </div>
                </div>
                <div className="px-4 py-3">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Tráfico TDMA activo</div>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {activeVoiceCount}
                    </span>
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400">/ 3 ranuras</span>
                  </div>
                </div>
                <div className="px-4 py-3">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Alertas emergencia</div>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span
                      className={`font-mono text-2xl font-semibold tabular-nums ${
                        alerts.length > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {alerts.length}
                    </span>
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                      activas ({totalEmergencies} reg.)
                    </span>
                  </div>
                </div>
              </div>

              <SpectrumCanvas
                centerFreqMHz={frequencyMHz}
                spanMHz={spanMHz}
                spectrumData={spectrumData}
                squelchDbm={squelchDbm}
                locked={metrics.locked}
                connected={isConnected}
                isDark={isDark}
                memories={memories}
                onTuneFrequency={handleTuneFrequency}
                onChangeSpan={setSpanMHz}
                bandwidthKhz={rtlConfig.channelBandwidthKhz}
              />

              <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_310px] gap-5 items-stretch">
                <TdmaTrafficPanel
                  timeslots={timeslots}
                  locked={metrics.locked}
                  frequencyMHz={frequencyMHz}
                />
                <ConstellationCanvas
                  metrics={metrics}
                  samples={iqSamples}
                  connected={isConnected}
                  isDark={isDark}
                />
              </div>

              <TelemetryChart data={telemetry} isDark={isDark} />

              <CallLogTable
                calls={calls}
                onTuneFrequency={handleTuneFrequency}
                onClearLogs={() => {
                  setCalls([]);
                  setAlerts([]);
                }}
                onAcknowledgeCall={(callId) => {
                  setCalls((prev) =>
                    prev.map((c) => (c.id === callId ? {...c, acknowledged: true} : c))
                  );
                  setAlerts((prev) => prev.filter((a) => a.callId !== callId));
                }}
                onImportCsv={(file) => void handleImportCsvCalls(file)}
                maxRows={12}
                title="Registro reciente de llamadas"
              />

              <TetraEarFramesPanel
                frames={decodedFrames}
                stats={tetraStats}
                metrics={metrics}
                onClearFrames={() => {
                  setDecodedFrames([]);
                  setTetraStats(createEmptyTetraEarStats());
                }}
              />
            </div>
          </div>
          </div>
        )}

        {view === 'traffic' && (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                Panel visual de tráfico de señal TDMA
              </h1>
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {frequencyMHz.toFixed(4)} MHz · MCC {metrics.mcc ?? '—'}
                {metrics.countryLabel ? ` (${metrics.countryLabel})` : ''}
              </span>
            </div>

            <TdmaTrafficPanel
              timeslots={timeslots}
              locked={metrics.locked}
              frequencyMHz={frequencyMHz}
              expanded
            />

            <TetraEarFramesPanel
              frames={decodedFrames}
              stats={tetraStats}
              metrics={metrics}
              onClearFrames={() => {
                setDecodedFrames([]);
                setTetraStats(createEmptyTetraEarStats());
              }}
            />

            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-5 items-stretch">
              <TelemetryChart data={telemetry} isDark={isDark} />
              <ConstellationCanvas
                metrics={metrics}
                samples={iqSamples}
                connected={isConnected}
                isDark={isDark}
              />
            </div>

            <SpectrumCanvas
              centerFreqMHz={frequencyMHz}
              spanMHz={spanMHz}
              spectrumData={spectrumData}
              squelchDbm={squelchDbm}
              locked={metrics.locked}
              connected={isConnected}
              isDark={isDark}
              memories={memories}
              onTuneFrequency={handleTuneFrequency}
              onChangeSpan={setSpanMHz}
              bandwidthKhz={rtlConfig.channelBandwidthKhz}
            />
          </div>
        )}

        {view === 'tools' && (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                Herramientas de recepción TETRA
              </h1>
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                Estándar ETSI EN 300 392-2 · Canalización 25 kHz
              </span>
            </div>

            <TetraToolsPanel
              frequencyMHz={frequencyMHz}
              ppmError={rtlConfig.ppmError}
              isConnected={isConnected}
              isScanning={isScanning}
              scanStartMHz={scanStartMHz}
              scanEndMHz={scanEndMHz}
              scanStepKhz={scanStepKhz}
              scanDwellMs={scanDwellMs}
              squelchDbm={squelchDbm}
              scanHits={scanHits}
              onTuneFrequency={handleTuneFrequency}
              onApplyPpm={(ppm) => handleUpdateRtlConfig({ppmError: ppm})}
              onUpdateScanParams={(patch) => {
                if (patch.scanStartMHz !== undefined) setScanStartMHz(patch.scanStartMHz);
                if (patch.scanEndMHz !== undefined) setScanEndMHz(patch.scanEndMHz);
                if (patch.scanStepKhz !== undefined) setScanStepKhz(patch.scanStepKhz);
                if (patch.scanDwellMs !== undefined) setScanDwellMs(patch.scanDwellMs);
              }}
              onToggleScan={() => setIsScanning((v) => !v)}
              onClearScanHits={() => setScanHits([])}
              onImportCsvCalls={(file) => void handleImportCsvCalls(file)}
              onLoadIqFile={(file) => void handleLoadIqFile(file)}
              recentCalls={calls}
            />
          </div>
        )}

        {view === 'logs' && (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                Registros detallados de llamadas
              </h1>
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {calls.length} eventos almacenados localmente
              </span>
            </div>

            <CallLogTable
              calls={calls}
              onTuneFrequency={(f) => {
                handleTuneFrequency(f);
                setView('monitor');
              }}
              onClearLogs={() => {
                setCalls([]);
                setAlerts([]);
              }}
              onAcknowledgeCall={(callId) => {
                setCalls((prev) =>
                  prev.map((c) => (c.id === callId ? {...c, acknowledged: true} : c))
                );
                setAlerts((prev) => prev.filter((a) => a.callId !== callId));
              }}
              onImportCsv={(file) => void handleImportCsvCalls(file)}
            />
          </div>
        )}

        {view === 'audio' && (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                Salida de audio y detección de dispositivos
              </h1>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                {outputDevices.length} salidas ({physicalCount} físicas · {virtualCount} virtuales)
              </span>
            </div>

            <AudioOutputPanel
              devices={outputDevices}
              physicalCount={physicalCount}
              virtualCount={virtualCount}
              selectedDeviceId={selectedDeviceId}
              labelsHidden={labelsHidden}
              sinkSupported={sinkSupported}
              nativePickerSupported={nativePickerSupported}
              routingMethod={routingMethod}
              audioMode={metrics.audioMode}
              audioTelemetry={audioTelemetry}
              decodedAudioEnabled={decodedAudioEnabled}
              statusMessage={audioStatusMsg}
              volume={volume}
              squelchDbm={squelchDbm}
              muted={muted}
              outputLevel={outputLevel}
              squelchOpen={squelchOpen}
              onSelectDevice={(id) => void handleSelectDevice(id)}
              onPickNativeDevice={() => void handlePickNativeOutput()}
              onRefreshDevices={() => void refreshAudioDevices(false)}
              onRequestLabels={() => void handleRequestDeviceLabels()}
              onToggleDecodedAudio={handleToggleDecodedAudio}
              onChangeVolume={handleChangeVolume}
              onChangeSquelch={setSquelchDbm}
              onToggleMute={handleToggleMute}
              onTestTone={handleTestTone}
              variant="full"
            />
          </div>
        )}
      </main>

      {/* Minimal session footer */}
      <footer className="border-t border-[#DCE3EC] dark:border-[#1E293B] bg-white/70 dark:bg-[#0B111A]/70 mt-auto">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-[11px] font-mono text-slate-500 dark:text-slate-400">
          <span>
            TETRA RX v{APP_VERSION} ·{' '}
            {lastSavedAt
              ? `Sesión guardada: ${new Date(lastSavedAt).toLocaleString('es-ES')}`
              : 'Sesión limpia'}
          </span>

          {confirmReset ? (
            <div className="flex items-center gap-2">
              <span className="text-rose-600 dark:text-rose-400">¿Borrar toda la sesión?</span>
              <button
                type="button"
                onClick={() => void handleResetSession()}
                className="bg-rose-600 px-2 py-0.5 text-white hover:bg-rose-500 cursor-pointer"
              >
                Confirmar
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="border border-[#DCE3EC] dark:border-[#1E293B] px-2 py-0.5 cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="flex items-center gap-1 hover:text-rose-600 dark:hover:text-rose-300 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              Restablecer sesión
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}
