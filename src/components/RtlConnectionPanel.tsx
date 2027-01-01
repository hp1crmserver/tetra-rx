import React, {useRef} from 'react';
import {
  ExternalLink,
  FileAudio,
  Plug,
  RefreshCw,
  Server,
  Usb,
  Waves,
} from 'lucide-react';
import {WebUsbStatus} from '../lib/rtlSource';
import {RTL_GAIN_STEPS, RTL_SAMPLE_RATES} from '../lib/tetraEngine';
import {
  AudioDeviceOption,
  RtlConfig,
  RtlConnectionState,
  RtlDeviceInfo,
  RtlSourceMode,
} from '../types/tetra';

interface RtlConnectionPanelProps {
  config: RtlConfig;
  connectionState: RtlConnectionState;
  statusMessage: string | null;
  errorMessage: string | null;
  webUsbStatus: WebUsbStatus;
  authorizedUsbDevices: RtlDeviceInfo[];
  selectedUsbId: string | null;
  connectedUsbDevice: RtlDeviceInfo | null;
  audioInputDevices: AudioDeviceOption[];
  onChangeConfig: (patch: Partial<RtlConfig>) => void;
  onSelectUsbId: (id: string) => void;
  onConnect: () => void;
  onDisconnect: () => void;
  onRequestUsbPair: (allowAllUsb?: boolean) => void;
  onRefreshDevices: () => void;
  onLoadIqFile: (file: File) => void;
  compact?: boolean;
}

const MODE_OPTIONS: Array<{id: RtlSourceMode; label: string; icon: React.ComponentType<{className?: string}>}> = [
  {id: 'webusb', label: 'WebUSB', icon: Usb},
  {id: 'websocket', label: 'rtl_tcp / WS', icon: Server},
  {id: 'audio_in', label: 'Audio I/Q', icon: Waves},
  {id: 'iq_file', label: 'Archivo I/Q', icon: FileAudio},
];

export const RtlConnectionPanel: React.FC<RtlConnectionPanelProps> = ({
  config,
  connectionState,
  statusMessage,
  errorMessage,
  webUsbStatus,
  authorizedUsbDevices,
  selectedUsbId,
  connectedUsbDevice,
  audioInputDevices,
  onChangeConfig,
  onSelectUsbId,
  onConnect,
  onDisconnect,
  onRequestUsbPair,
  onRefreshDevices,
  onLoadIqFile,
  compact = false,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const isConnected = connectionState === 'connected';
  const isConnecting = connectionState === 'connecting';

  const stateLabel =
    connectionState === 'connected'
      ? '● Conectado'
      : connectionState === 'connecting'
        ? 'Conectando...'
        : connectionState === 'error'
          ? '✖ Error'
          : 'Desconectado';

  const stateColor =
    connectionState === 'connected'
      ? 'text-emerald-600 dark:text-emerald-400'
      : connectionState === 'connecting'
        ? 'text-amber-600 dark:text-amber-400'
        : connectionState === 'error'
          ? 'text-rose-600 dark:text-rose-400'
          : 'text-slate-500 dark:text-slate-400';

  return (
    <section
      className="flex flex-col border border-[#DCE3EC] dark:border-[#1E293B] bg-white dark:bg-[#0F1622]"
      aria-label="Selector de conexión RTL-SDR"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#DCE3EC] dark:border-[#1E293B] px-4 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Plug className="w-4 h-4 text-cyan-700 dark:text-cyan-400 shrink-0" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap truncate">
            Conexión RTL-SDR
          </h2>
        </div>
        <span className={`text-xs font-mono whitespace-nowrap shrink-0 ${stateColor}`}>
          {stateLabel}
        </span>
      </div>

      <div className="p-4 flex flex-col gap-3.5">
        {/* Source mode selector */}
        <div
          className="grid grid-cols-2 sm:grid-cols-4 gap-1 bg-slate-100 dark:bg-[#080C12] p-0.5 border border-[#DCE3EC] dark:border-[#1E293B]"
          role="group"
          aria-label="Tipo de fuente RTL"
        >
          {MODE_OPTIONS.map((m) => {
            const Icon = m.icon;
            const active = config.mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onChangeConfig({mode: m.id})}
                className={`flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-cyan-500/20 text-cyan-800 dark:text-cyan-200 border border-slate-300 dark:border-cyan-500/40'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
                }`}
              >
                <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>

        {/* Mode-specific controls */}
        {config.mode === 'webusb' && (
          <div className="flex flex-col gap-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-600 dark:text-slate-400">
                Receptores USB RTL2832U
              </span>
              <button
                type="button"
                onClick={onRefreshDevices}
                className="flex items-center gap-1 text-cyan-700 dark:text-cyan-300 hover:underline cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" aria-hidden="true" />
                Detectar
              </button>
            </div>

            {webUsbStatus.reason !== 'ready' && (
              <div className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 px-2.5 py-2 leading-relaxed flex flex-col gap-2">
                <p>{webUsbStatus.message}</p>
                <div className="flex flex-wrap items-center gap-2">
                  {webUsbStatus.reason === 'iframe_blocked' && typeof window !== 'undefined' && (
                    <a
                      href={window.location.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 border border-amber-500/50 bg-white dark:bg-[#080C12] px-2 py-1 font-medium text-amber-900 dark:text-amber-200 hover:border-amber-600"
                    >
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      Abrir en pestaña independiente
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onChangeConfig({
                        mode: 'websocket',
                        wsUrl: config.wsUrl || 'ws://127.0.0.1:8765',
                      })
                    }
                    className="border border-cyan-600/40 bg-white dark:bg-[#080C12] px-2 py-1 font-medium text-cyan-800 dark:text-cyan-200 hover:border-cyan-500 cursor-pointer"
                  >
                    Cambiar a rtl_tcp / WS
                  </button>
                </div>
              </div>
            )}

            {connectedUsbDevice ? (
              <div className="border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/10 px-3 py-2 font-mono text-[11px] text-emerald-800 dark:text-emerald-200">
                {connectedUsbDevice.productName} ({connectedUsbDevice.vendorId.toString(16).padStart(4, '0')}:{connectedUsbDevice.productId.toString(16).padStart(4, '0')})
              </div>
            ) : authorizedUsbDevices.length > 0 ? (
              <div className="divide-y divide-[#DCE3EC] dark:divide-[#1E293B] border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12]">
                {authorizedUsbDevices.map((d) => {
                  const isSelected = selectedUsbId === d.id || (!selectedUsbId && authorizedUsbDevices[0]?.id === d.id);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => onSelectUsbId(d.id)}
                      className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-left text-[11px] transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-cyan-50 dark:bg-cyan-500/15 text-cyan-900 dark:text-cyan-100'
                          : 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <span className="truncate font-medium">
                        {isSelected ? '● ' : '○ '}
                        {d.productName}
                      </span>
                      <span className="font-mono text-slate-500 dark:text-slate-400 shrink-0">
                        {d.vendorId.toString(16).padStart(4, '0')}:{d.productId.toString(16).padStart(4, '0')}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Ningún dongle RTL2832U emparejado todavía. Pulse «Seleccionar RTL USB» o «Conectar por WebUSB».
              </p>
            )}

            {webUsbStatus.reason === 'ready' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onRequestUsbPair(false)}
                    className="border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200 hover:border-cyan-600 dark:hover:border-cyan-500/50 transition-colors cursor-pointer"
                  >
                    Seleccionar RTL USB
                  </button>
                  <button
                    type="button"
                    onClick={() => onRequestUsbPair(true)}
                    className="border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:border-cyan-600 dark:hover:border-cyan-500/50 transition-colors cursor-pointer"
                    title="Mostrar todos los dispositivos USB del equipo por si su receptor usa otro VID/PID"
                  >
                    Ver todos los USB
                  </button>
                </div>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Windows: driver <span className="font-mono">WinUSB</span> con Zadig en{' '}
                  <span className="font-mono">Bulk-In, Interface (Interface 0)</span>. Cierre SDR#/rtl_tcp antes de conectar.
                </p>
              </>
            )}
          </div>
        )}

        {config.mode === 'websocket' && (
          <div className="flex flex-col gap-2">
            <label htmlFor="rtl-ws-url" className="text-xs text-slate-600 dark:text-slate-400">
              URL puente rtl_tcp / TetraEar-pa (WebSocket)
            </label>
            <input
              id="rtl-ws-url"
              type="text"
              value={config.wsUrl}
              onChange={(e) => onChangeConfig({wsUrl: e.target.value})}
              placeholder="ws://127.0.0.1:8765"
              className="w-full border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100 focus:border-cyan-600 dark:focus:border-cyan-500 focus:outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onChangeConfig({wsUrl: 'ws://127.0.0.1:8765'})}
                className="text-[11px] font-mono text-cyan-700 dark:text-cyan-300 hover:underline cursor-pointer"
              >
                Usar puente local TetraEar-pa (ws://127.0.0.1:8765)
              </button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Acepta tramas IQ (.cu8), audio <span className="font-mono">PCM1</span> y JSON del puente{' '}
              <span className="font-mono">bridge/tetraear_ws_bridge.py</span> (con voz ACELP y tramas TetraEar-pa).
            </p>
          </div>
        )}

        {config.mode === 'audio_in' && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="rtl-audio-in" className="text-xs text-slate-600 dark:text-slate-400">
                Dispositivo de entrada IF / discriminador
              </label>
              <button
                type="button"
                onClick={onRefreshDevices}
                className="text-[11px] text-cyan-700 dark:text-cyan-300 hover:underline cursor-pointer"
              >
                Actualizar
              </button>
            </div>
            <select
              id="rtl-audio-in"
              value={config.audioInputDeviceId}
              onChange={(e) => onChangeConfig({audioInputDeviceId: e.target.value})}
              className="w-full border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-cyan-600 dark:focus:border-cyan-500 focus:outline-none cursor-pointer"
            >
              {audioInputDevices.length === 0 ? (
                <option value="default">Entrada predeterminada del sistema</option>
              ) : (
                audioInputDevices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label}
                  </option>
                ))
              )}
            </select>
          </div>
        )}

        {config.mode === 'iq_file' && (
          <div className="flex flex-col gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".cu8,.iq,.raw,.bin,.dat"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onLoadIqFile(file);
                e.target.value = '';
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="border border-dashed border-cyan-600/50 dark:border-cyan-500/40 bg-cyan-50/50 dark:bg-cyan-500/5 px-3 py-3 text-xs text-cyan-800 dark:text-cyan-200 hover:bg-cyan-50 dark:hover:bg-cyan-500/15 transition-colors cursor-pointer"
            >
              Cargar grabación I/Q local (.cu8 / .iq / .raw)
            </button>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Calcula el espectro FFT y la cascada real a partir de muestras sin signo de 8 bits intercaladas (I/Q).
            </p>
          </div>
        )}

        {/* Hardware RF Parameters */}
        <div className={`grid gap-3 border-t border-[#DCE3EC] dark:border-[#1E293B] pt-3 ${compact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4'}`}>
          <div className="flex flex-col gap-1">
            <label htmlFor="rtl-sr" className="text-[11px] text-slate-500 dark:text-slate-400">
              Muestreo
            </label>
            <select
              id="rtl-sr"
              value={config.sampleRateHz}
              onChange={(e) => onChangeConfig({sampleRateHz: Number(e.target.value)})}
              className="border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-2 py-1.5 font-mono text-[11px] text-slate-900 dark:text-slate-100 cursor-pointer"
            >
              {RTL_SAMPLE_RATES.map((sr) => (
                <option key={sr.value} value={sr.value}>
                  {sr.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="rtl-ppm" className="text-[11px] text-slate-500 dark:text-slate-400">
              Corrección PPM
            </label>
            <input
              id="rtl-ppm"
              type="number"
              step="0.5"
              value={config.ppmError}
              onChange={(e) => onChangeConfig({ppmError: Number(e.target.value) || 0})}
              className="border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-2 py-1.5 font-mono text-[11px] tabular-nums text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <label htmlFor="rtl-gain">Ganancia RF</label>
              <button
                type="button"
                onClick={() => onChangeConfig({agc: !config.agc})}
                className={`font-mono cursor-pointer ${
                  config.agc
                    ? 'text-cyan-700 dark:text-cyan-300 font-semibold'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {config.agc ? 'AGC ON' : 'MAN'}
              </button>
            </div>
            <select
              id="rtl-gain"
              disabled={config.agc}
              value={config.gainDb}
              onChange={(e) => onChangeConfig({gainDb: Number(e.target.value)})}
              className="border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-2 py-1.5 font-mono text-[11px] text-slate-900 dark:text-slate-100 disabled:opacity-45 cursor-pointer"
            >
              {RTL_GAIN_STEPS.map((g) => (
                <option key={g} value={g}>
                  {g.toFixed(1)} dB
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="rtl-offset" className="text-[11px] text-slate-500 dark:text-slate-400">
              Offset (MHz)
            </label>
            <input
              id="rtl-offset"
              type="number"
              step="0.1"
              value={config.freqOffsetMHz}
              onChange={(e) => onChangeConfig({freqOffsetMHz: Number(e.target.value) || 0})}
              className="border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-2 py-1.5 font-mono text-[11px] tabular-nums text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        {/* TETRA receiver flags */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pt-0.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onChangeConfig({biasT: !config.biasT})}
              className={`px-2 py-1 border font-mono cursor-pointer transition-colors ${
                config.biasT
                  ? 'border-amber-500/60 bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300'
                  : 'border-[#DCE3EC] dark:border-[#1E293B] text-slate-600 dark:text-slate-400'
              }`}
            >
              Bias-T {config.biasT ? '5V ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() =>
                onChangeConfig({
                  channelBandwidthKhz: config.channelBandwidthKhz === 25 ? 12.5 : 25,
                })
              }
              className="px-2 py-1 border border-[#DCE3EC] dark:border-[#1E293B] font-mono text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              Filtro {config.channelBandwidthKhz} kHz
            </button>
            <button
              type="button"
              onClick={() => onChangeConfig({deEmphasis: !config.deEmphasis})}
              className={`px-2 py-1 border font-mono cursor-pointer transition-colors ${
                config.deEmphasis
                  ? 'border-cyan-600/50 dark:border-cyan-500/50 bg-cyan-50 dark:bg-cyan-500/15 text-cyan-800 dark:text-cyan-200'
                  : 'border-[#DCE3EC] dark:border-[#1E293B] text-slate-600 dark:text-slate-400'
              }`}
            >
              De-énf.
            </button>
          </div>
        </div>

        {/* Status / error messages */}
        {statusMessage && (
          <p className="text-xs text-cyan-700 dark:text-cyan-300 leading-relaxed" role="status">
            {statusMessage}
          </p>
        )}
        {errorMessage && (
          <p
            className="text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 px-2.5 py-2 leading-relaxed"
            role="alert"
          >
            {errorMessage}
          </p>
        )}

        {/* Connect / Disconnect primary button */}
        {isConnected ? (
          <button
            type="button"
            onClick={onDisconnect}
            className="w-full border border-rose-500/50 bg-rose-50 dark:bg-rose-500/15 py-2 text-xs font-medium text-rose-700 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-500/25 transition-colors cursor-pointer"
          >
            Desconectar fuente RTL
          </button>
        ) : (
          config.mode !== 'iq_file' && (
            <button
              type="button"
              disabled={isConnecting}
              onClick={onConnect}
              className="w-full bg-cyan-700 dark:bg-cyan-500 py-2 text-xs font-medium text-white dark:text-slate-950 hover:bg-cyan-600 dark:hover:bg-cyan-400 disabled:opacity-50 transition-colors cursor-pointer"
            >
              {isConnecting ? 'Conectando...' : `Conectar por ${MODE_OPTIONS.find((m) => m.id === config.mode)?.label}`}
            </button>
          )
        )}
      </div>
    </section>
  );
};
