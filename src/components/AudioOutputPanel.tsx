import React from 'react';
import {Headphones, MonitorSpeaker, RefreshCw, ShieldCheck, Volume2, VolumeX} from 'lucide-react';
import {AudioRoutingMethod, AudioStreamTelemetry, getAudioCategoryLabel} from '../lib/audioEngine';
import {AudioOutputDevice, DecodedAudioMode} from '../types/tetra';

interface AudioOutputPanelProps {
  devices: AudioOutputDevice[];
  physicalCount: number;
  virtualCount: number;
  selectedDeviceId: string;
  labelsHidden: boolean;
  sinkSupported: boolean;
  nativePickerSupported: boolean;
  routingMethod: AudioRoutingMethod;
  audioMode: DecodedAudioMode;
  audioTelemetry?: AudioStreamTelemetry;
  decodedAudioEnabled: boolean;
  statusMessage: string | null;
  volume: number;
  squelchDbm: number;
  muted: boolean;
  outputLevel: number;
  squelchOpen: boolean;
  onSelectDevice: (deviceId: string) => void;
  onPickNativeDevice: () => void;
  onRefreshDevices: () => void;
  onRequestLabels: () => void;
  onToggleDecodedAudio: () => void;
  onChangeVolume: (vol: number) => void;
  onChangeSquelch: (dbm: number) => void;
  onToggleMute: () => void;
  onTestTone: () => void;
  variant?: 'compact' | 'full';
}

const ROUTING_LABELS: Record<AudioRoutingMethod, string> = {
  element_setSinkId: 'Enrutado directo (setSinkId audio)',
  context_setSinkId: 'Enrutado directo (setSinkId WebAudio)',
  system_default: 'Salida predeterminada del sistema',
};

const AUDIO_MODE_LABELS: Record<DecodedAudioMode, string> = {
  none: 'En espera',
  pcm_ws: 'PCM TETRA (WebSocket)',
  iq_demod: 'Demodulador I/Q π/4-DQPSK',
  audio_passthrough: 'Entrada IF / Discriminador',
};

export const AudioOutputPanel: React.FC<AudioOutputPanelProps> = ({
  devices,
  physicalCount,
  virtualCount,
  selectedDeviceId,
  labelsHidden,
  sinkSupported,
  nativePickerSupported,
  routingMethod,
  audioMode,
  audioTelemetry,
  decodedAudioEnabled,
  statusMessage,
  volume,
  squelchDbm,
  muted,
  outputLevel,
  squelchOpen,
  onSelectDevice,
  onPickNativeDevice,
  onRefreshDevices,
  onRequestLabels,
  onToggleDecodedAudio,
  onChangeVolume,
  onChangeSquelch,
  onToggleMute,
  onTestTone,
  variant = 'compact',
}) => {
  const meterPercent = Math.round(Math.max(0, Math.min(100, outputLevel * 100)));
  const isFull = variant === 'full';

  return (
    <section
      className="flex flex-col border border-[#DCE3EC] dark:border-[#1E293B] bg-white dark:bg-[#0F1622]"
      aria-label="Configuración de salida de audio"
    >
      <div className="flex items-center justify-between border-b border-[#DCE3EC] dark:border-[#1E293B] px-4 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Headphones className="w-4 h-4 text-cyan-700 dark:text-cyan-400 shrink-0" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
            Salida de audio
          </h2>
        </div>
        <span
          className={`text-xs font-mono whitespace-nowrap shrink-0 ${
            muted
              ? 'text-slate-500'
              : squelchOpen
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-400'
          }`}
        >
          {muted ? 'Silenciado' : squelchOpen ? '● Audio abierto' : 'SQL cerrado'}
        </span>
      </div>

      <div className={`p-4 flex flex-col gap-4 ${isFull ? 'lg:grid lg:grid-cols-2 lg:gap-8' : ''}`}>
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor={`audio-sink-${variant}`} className="text-xs text-slate-600 dark:text-slate-400">
              Dispositivos ({devices.length} · {physicalCount} fís. / {virtualCount} virt.)
            </label>
            <button
              type="button"
              onClick={onRefreshDevices}
              className="flex items-center gap-1 text-xs text-cyan-700 dark:text-cyan-300 hover:underline transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              Escanear
            </button>
          </div>

          <select
            id={`audio-sink-${variant}`}
            value={selectedDeviceId}
            onChange={(e) => onSelectDevice(e.target.value)}
            className="w-full border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-cyan-600 dark:focus:border-cyan-500 focus:outline-none cursor-pointer"
          >
            {devices.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label} [{getAudioCategoryLabel(d.category)}]
              </option>
            ))}
          </select>

          <div className="flex flex-col gap-1.5">
            {labelsHidden && (
              <button
                type="button"
                onClick={onRequestLabels}
                className="flex items-center justify-center gap-2 border border-amber-400 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-500/20 transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Desbloquear salidas físicas y virtuales
              </button>
            )}

            {nativePickerSupported && (
              <button
                type="button"
                onClick={onPickNativeDevice}
                className="flex items-center justify-center gap-2 border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 hover:border-cyan-600 dark:hover:border-cyan-500/50 transition-colors cursor-pointer"
              >
                <MonitorSpeaker className="w-3.5 h-3.5 shrink-0 text-cyan-700 dark:text-cyan-400" aria-hidden="true" />
                Selector nativo de salida (Windows / Chrome)
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] border-t border-[#DCE3EC] dark:border-[#1E293B] pt-2.5">
            <span className="text-slate-500 dark:text-slate-400">
              {ROUTING_LABELS[routingMethod]}
            </span>
            <button
              type="button"
              onClick={onToggleDecodedAudio}
              className={`px-2 py-0.5 border font-mono cursor-pointer transition-colors ${
                decodedAudioEnabled
                  ? 'border-emerald-500/50 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
                  : 'border-[#DCE3EC] dark:border-[#1E293B] text-slate-500 dark:text-slate-400'
              }`}
            >
              Audio decod.: {decodedAudioEnabled ? 'ON' : 'OFF'}
            </button>
          </div>

          <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400">
            <span>Fuente activa:</span>
            <span className="text-cyan-700 dark:text-cyan-300 truncate ml-2">
              {AUDIO_MODE_LABELS[audioMode]}
              {audioTelemetry && audioTelemetry.packetsReceived > 0
                ? ` · ${audioTelemetry.packetsReceived} tramas (${Math.round(audioTelemetry.sampleRate / 1000)} kHz)`
                : ''}
            </span>
          </div>

          {!sinkSupported && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Este navegador no permite redirigir el audio directamente (`setSinkId`); use Chrome, Edge o Chromium en Windows para seleccionar salidas físicas y virtuales.
            </p>
          )}

          {statusMessage && (
            <p className="text-xs text-cyan-700 dark:text-cyan-300 leading-relaxed" role="status">
              {statusMessage}
            </p>
          )}

          {isFull && (
            <div className="border-t border-[#DCE3EC] dark:border-[#1E293B] pt-3">
              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 mb-2">
                <span>Inventario completo (físicas y virtuales)</span>
                <span className="font-mono text-[11px] tabular-nums">
                  {physicalCount} físicas · {virtualCount} virtuales
                </span>
              </div>
              <div className="divide-y divide-[#DCE3EC] dark:divide-[#1E293B] border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] max-h-72 overflow-y-auto">
                {devices.map((d) => {
                  const active = d.deviceId === selectedDeviceId;
                  const isVirtual = d.category === 'virtual';
                  return (
                    <button
                      key={d.deviceId}
                      type="button"
                      onClick={() => onSelectDevice(d.deviceId)}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 text-left text-xs transition-colors cursor-pointer ${
                        active
                          ? 'bg-cyan-50 dark:bg-cyan-500/15 text-cyan-900 dark:text-cyan-200'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#131C2B]'
                      }`}
                    >
                      <span className="truncate flex-1 min-w-0">{d.label}</span>
                      <span className="flex items-center gap-2 shrink-0 font-mono text-[11px]">
                        <span
                          className={
                            isVirtual
                              ? 'text-amber-700 dark:text-amber-300'
                              : 'text-slate-500 dark:text-slate-400'
                          }
                        >
                          {getAudioCategoryLabel(d.category)}
                        </span>
                        <span className="text-cyan-700 dark:text-cyan-300">
                          {active ? '● Activa' : ''}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-600 dark:text-slate-400">Ganancia de salida</span>
              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-200">
                {muted ? '0%' : `${Math.round(volume * 100)}%`}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={muted ? 0 : volume}
              onChange={(e) => onChangeVolume(Number(e.target.value))}
              className="rf-slider w-full"
              aria-label="Volumen de salida de audio"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-600 dark:text-slate-400">Umbral squelch (SQL)</span>
              <span className="font-mono tabular-nums text-amber-700 dark:text-amber-300">
                {squelchDbm.toFixed(0)} dBm
              </span>
            </div>
            <input
              type="range"
              min={-115}
              max={-55}
              step={1}
              value={squelchDbm}
              onChange={(e) => onChangeSquelch(Number(e.target.value))}
              className="rf-slider w-full"
              aria-label="Umbral de squelch en dBm"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
              <span>Nivel RMS en salida seleccionada</span>
              <span className="font-mono tabular-nums text-slate-800 dark:text-slate-300">
                {meterPercent}%
              </span>
            </div>
            <div className="h-2.5 w-full bg-slate-100 dark:bg-[#070B11] border border-[#DCE3EC] dark:border-[#1E293B] overflow-hidden flex gap-px p-0.5">
              {Array.from({length: 20}, (_, idx) => {
                const threshold = (idx + 1) * 5;
                const lit = meterPercent >= threshold;
                const color =
                  idx >= 16 ? 'bg-rose-500' : idx >= 12 ? 'bg-amber-500' : 'bg-cyan-600 dark:bg-cyan-400';
                return (
                  <div
                    key={idx}
                    className={`flex-1 h-full transition-opacity duration-75 ${lit ? color : 'bg-slate-200 dark:bg-slate-800/60'}`}
                  />
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={onToggleMute}
              className={`flex items-center justify-center gap-1.5 border px-3 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                muted
                  ? 'border-amber-500/60 bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-200'
                  : 'border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] text-slate-800 dark:text-slate-200 hover:border-slate-400 dark:hover:border-slate-600'
              }`}
            >
              {muted ? (
                <>
                  <VolumeX className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  Activar audio
                </>
              ) : (
                <>
                  <Volume2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  Silenciar
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onTestTone}
              className="flex items-center justify-center gap-1.5 border border-cyan-600/50 dark:border-cyan-500/40 bg-cyan-50 dark:bg-cyan-500/10 px-3 py-2 text-xs font-medium text-cyan-800 dark:text-cyan-200 hover:bg-cyan-100 dark:hover:bg-cyan-500/20 transition-colors cursor-pointer whitespace-nowrap"
            >
              Probar salida
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
