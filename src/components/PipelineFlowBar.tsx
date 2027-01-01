import React from 'react';
import {ArrowRight, Cpu, Headphones, Radio, Volume2, VolumeX} from 'lucide-react';
import {AudioRoutingMethod, AudioStreamTelemetry, getAudioCategoryLabel} from '../lib/audioEngine';
import {
  AudioOutputDevice,
  LockMetrics,
  RtlConfig,
  RtlConnectionState,
  TetraEarStats,
} from '../types/tetra';

interface PipelineFlowBarProps {
  rtlConfig: RtlConfig;
  connectionState: RtlConnectionState;
  frequencyMHz: number;
  metrics: LockMetrics;
  tetraStats: TetraEarStats;
  selectedDevice: AudioOutputDevice;
  routingMethod: AudioRoutingMethod;
  audioTelemetry: AudioStreamTelemetry;
  decodedAudioEnabled: boolean;
  muted: boolean;
  outputLevel: number;
  onFocusRtl: () => void;
  onOpenTraffic: () => void;
  onOpenAudio: () => void;
  onToggleMute: () => void;
}

const SOURCE_LABELS: Record<RtlConfig['mode'], string> = {
  webusb: 'RTL2832U WebUSB',
  websocket: 'Puente WS / rtl_tcp',
  audio_in: 'Entrada Audio I/Q',
  iq_file: 'Captura .cu8/.raw',
};

export const PipelineFlowBar: React.FC<PipelineFlowBarProps> = ({
  rtlConfig,
  connectionState,
  frequencyMHz,
  metrics,
  tetraStats,
  selectedDevice,
  routingMethod,
  audioTelemetry,
  decodedAudioEnabled,
  muted,
  outputLevel,
  onFocusRtl,
  onOpenTraffic,
  onOpenAudio,
  onToggleMute,
}) => {
  const isConnected = connectionState === 'connected';
  const totalCrc = tetraStats.crcPass + tetraStats.crcFail;
  const crcPct = totalCrc > 0 ? Math.round((tetraStats.crcPass / totalCrc) * 100) : null;
  const levelPct = Math.round(Math.max(0, Math.min(100, outputLevel * 100)));

  return (
    <section
      className="border border-[#DCE3EC] dark:border-[#1E293B] bg-white dark:bg-[#0F1622] mb-5"
      aria-label="Flujo operativo RTL a TetraEar y salida de audio"
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-[#DCE3EC] dark:divide-[#1E293B]">
        {/* Stage 1: RTL-SDR Tuning */}
        <div className="p-3.5 flex flex-col justify-between gap-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onFocusRtl}
              className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100 hover:text-cyan-700 dark:hover:text-cyan-300 transition-colors cursor-pointer"
            >
              <Radio className="w-3.5 h-3.5 text-cyan-700 dark:text-cyan-400 shrink-0" aria-hidden="true" />
              <span>1. Sintonía RTL-SDR</span>
            </button>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`font-mono text-[11px] ${
                  isConnected
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : connectionState === 'error'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {isConnected ? '● En vivo' : connectionState === 'error' ? 'Error' : 'En espera'}
              </span>
              <ArrowRight className="hidden lg:inline w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            </div>
          </div>

          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs">
            <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {frequencyMHz.toFixed(4)} MHz
            </span>
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {SOURCE_LABELS[rtlConfig.mode]} · {(rtlConfig.sampleRateHz / 1e6).toFixed(3)} MSPS ·{' '}
              {rtlConfig.agc ? 'AGC' : `${rtlConfig.gainDb.toFixed(1)} dB`}
            </span>
          </div>
        </div>

        {/* Stage 2: TetraEar-pa Demodulation & MAC */}
        <div className="p-3.5 flex flex-col justify-between gap-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onOpenTraffic}
              className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100 hover:text-cyan-700 dark:hover:text-cyan-300 transition-colors cursor-pointer"
            >
              <Cpu className="w-3.5 h-3.5 text-cyan-700 dark:text-cyan-400 shrink-0" aria-hidden="true" />
              <span>2. Motor TetraEar-pa</span>
            </button>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`font-mono text-[11px] ${
                  metrics.locked
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : isConnected
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {metrics.locked ? '● Portadora TETRA' : isConnected ? 'Sincronizando' : 'Sin señal'}
              </span>
              <ArrowRight className="hidden lg:inline w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            </div>
          </div>

          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs">
            <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {tetraStats.burstsSynced > 0
                ? `${tetraStats.burstsSynced} ráfagas · CRC ${crcPct ?? 0}%`
                : 'π/4-DQPSK + Lower MAC'}
            </span>
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {metrics.mcc !== null
                ? `MCC ${metrics.mcc}/${metrics.mnc ?? '—'}${metrics.countryLabel ? ` (${metrics.countryLabel})` : ''}`
                : 'Esperando tramas SB1/NDB'}
            </span>
          </div>
        </div>

        {/* Stage 3: Decoded Audio Output Routing */}
        <div className="p-3.5 flex flex-col justify-between gap-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onOpenAudio}
              className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100 hover:text-cyan-700 dark:hover:text-cyan-300 transition-colors cursor-pointer min-w-0"
            >
              <Headphones className="w-3.5 h-3.5 text-cyan-700 dark:text-cyan-400 shrink-0" aria-hidden="true" />
              <span className="truncate">3. Salida de audio</span>
            </button>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`font-mono text-[11px] ${
                  muted || !decodedAudioEnabled
                    ? 'text-slate-500'
                    : audioTelemetry.active
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {muted
                  ? 'Silenciado'
                  : !decodedAudioEnabled
                    ? 'Decod. OFF'
                    : audioTelemetry.active
                      ? `● ${Math.round(audioTelemetry.sampleRate / 1000)} kHz`
                      : routingMethod === 'system_default'
                        ? 'Sistema'
                        : 'setSinkId'}
              </span>
              <button
                type="button"
                onClick={onToggleMute}
                title={muted ? 'Activar salida de audio' : 'Silenciar salida de audio'}
                aria-label={muted ? 'Activar salida de audio' : 'Silenciar salida de audio'}
                className="p-1 border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] text-slate-700 dark:text-slate-200 hover:border-cyan-600 dark:hover:border-cyan-500 cursor-pointer"
              >
                {muted ? <VolumeX className="w-3.5 h-3.5" aria-hidden="true" /> : <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs min-w-0">
            <button
              type="button"
              onClick={onOpenAudio}
              className="font-mono text-[11px] text-slate-800 dark:text-slate-200 hover:text-cyan-700 dark:hover:text-cyan-300 truncate text-left cursor-pointer"
              title={selectedDevice.label}
            >
              {selectedDevice.label} · {getAudioCategoryLabel(selectedDevice.category)}
            </button>
            <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
              {audioTelemetry.packetsReceived > 0 ? `${audioTelemetry.packetsReceived} pkt · ` : ''}
              {levelPct}%
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};
