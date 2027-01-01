import React, {useMemo, useRef, useState} from 'react';
import {Calculator, Radio, Search, Upload} from 'lucide-react';
import {
  calculateTetraChannel,
  clampFrequency,
  convertRfPower,
  decodeBsic,
  freqFromCarrierNumber,
  hzOffsetToPpm,
  ppmToHzOffset,
} from '../lib/tetraEngine';
import {CallRecord, ScanHit} from '../types/tetra';

interface TetraToolsPanelProps {
  frequencyMHz: number;
  ppmError: number;
  isConnected: boolean;
  isScanning: boolean;
  scanStartMHz: number;
  scanEndMHz: number;
  scanStepKhz: 12.5 | 25;
  scanDwellMs: number;
  squelchDbm: number;
  scanHits: ScanHit[];
  onTuneFrequency: (freqMHz: number) => void;
  onApplyPpm: (ppm: number) => void;
  onUpdateScanParams: (patch: {
    scanStartMHz?: number;
    scanEndMHz?: number;
    scanStepKhz?: 12.5 | 25;
    scanDwellMs?: number;
  }) => void;
  onToggleScan: () => void;
  onClearScanHits: () => void;
  onImportCsvCalls: (file: File) => void;
  onLoadIqFile: (file: File) => void;
  recentCalls: CallRecord[];
}

export const TetraToolsPanel: React.FC<TetraToolsPanelProps> = ({
  frequencyMHz,
  ppmError,
  isConnected,
  isScanning,
  scanStartMHz,
  scanEndMHz,
  scanStepKhz,
  scanDwellMs,
  squelchDbm,
  scanHits,
  onTuneFrequency,
  onApplyPpm,
  onUpdateScanParams,
  onToggleScan,
  onClearScanHits,
  onImportCsvCalls,
  onLoadIqFile,
}) => {
  const [calcFreq, setCalcFreq] = useState(frequencyMHz.toFixed(4));
  const [carrierInput, setCarrierInput] = useState(String(calculateTetraChannel(frequencyMHz).carrierNumber));
  const [powerDbmInput, setPowerDbmInput] = useState('');
  const [measuredOffsetHz, setMeasuredOffsetHz] = useState('');
  const [colorCodeInput, setColorCodeInput] = useState('');
  const csvRef = useRef<HTMLInputElement | null>(null);
  const iqRef = useRef<HTMLInputElement | null>(null);

  const channelInfo = useMemo(() => {
    const f = Number.parseFloat(calcFreq);
    return calculateTetraChannel(Number.isFinite(f) ? f : frequencyMHz);
  }, [calcFreq, frequencyMHz]);

  const rfPower = useMemo(() => {
    if (powerDbmInput.trim() === '') return null;
    const p = Number.parseFloat(powerDbmInput);
    return Number.isFinite(p) ? convertRfPower(p) : null;
  }, [powerDbmInput]);

  const bsicInfo = useMemo(() => {
    if (colorCodeInput.trim() === '') return null;
    const cc = Number.parseInt(colorCodeInput, 10);
    return Number.isFinite(cc) ? decodeBsic(cc) : null;
  }, [colorCodeInput]);

  const currentPpmHz = ppmToHzOffset(frequencyMHz, ppmError);
  const suggestedPpm =
    measuredOffsetHz.trim() !== '' && Number.isFinite(Number.parseFloat(measuredOffsetHz))
      ? hzOffsetToPpm(frequencyMHz, Number.parseFloat(measuredOffsetHz))
      : null;

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
        {/* ETSI EN 300 392-2 Channel Calculator */}
        <section className="flex flex-col border border-[#DCE3EC] dark:border-[#1E293B] bg-white dark:bg-[#0F1622]">
          <div className="flex items-center justify-between border-b border-[#DCE3EC] dark:border-[#1E293B] px-4 py-2.5">
            <div className="flex items-center gap-2">
              <Calculator className="w-4 h-4 text-cyan-700 dark:text-cyan-400" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Calculadora de canales ETSI TETRA
              </h2>
            </div>
            <button
              type="button"
              onClick={() => {
                setCalcFreq(frequencyMHz.toFixed(4));
                setCarrierInput(String(calculateTetraChannel(frequencyMHz).carrierNumber));
              }}
              className="text-xs text-cyan-700 dark:text-cyan-300 hover:underline cursor-pointer"
            >
              Usar actual
            </button>
          </div>

          <div className="p-4 flex flex-col gap-4 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="calc-freq-input" className="text-slate-500 dark:text-slate-400">
                  Frecuencia (MHz)
                </label>
                <input
                  id="calc-freq-input"
                  type="number"
                  step="0.00625"
                  value={calcFreq}
                  onChange={(e) => {
                    setCalcFreq(e.target.value);
                    const f = Number.parseFloat(e.target.value);
                    if (Number.isFinite(f)) {
                      setCarrierInput(String(calculateTetraChannel(f).carrierNumber));
                    }
                  }}
                  className="border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:border-cyan-600 focus:outline-none"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="calc-carrier-input" className="text-slate-500 dark:text-slate-400">
                  Nº portadora (25 kHz)
                </label>
                <input
                  id="calc-carrier-input"
                  type="number"
                  value={carrierInput}
                  onChange={(e) => {
                    setCarrierInput(e.target.value);
                    const n = Number.parseInt(e.target.value, 10);
                    if (Number.isFinite(n)) {
                      setCalcFreq(freqFromCarrierNumber(n).toFixed(4));
                    }
                  }}
                  className="border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:border-cyan-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#070B11] p-3">
              <div>
                <div className="text-slate-500 dark:text-slate-400">Downlink (estación base)</div>
                <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-cyan-700 dark:text-cyan-300">
                  {channelInfo.downlinkMHz.toFixed(4)} MHz
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Uplink (terminal)</div>
                <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {channelInfo.uplinkMHz.toFixed(4)} MHz
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Separación dúplex</div>
                <div className="mt-0.5 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                  {channelInfo.duplexSpacingMHz.toFixed(1)} MHz
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Offset de raster</div>
                <div className="mt-0.5 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                  {channelInfo.offsetKhz >= 0 ? `+${channelInfo.offsetKhz}` : channelInfo.offsetKhz} kHz
                </div>
              </div>
              <div className="col-span-2 text-[11px] text-slate-600 dark:text-slate-400">
                {channelInfo.bandLabel}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onTuneFrequency(clampFrequency(channelInfo.downlinkMHz))}
                className="flex items-center gap-1.5 bg-cyan-700 dark:bg-cyan-500 px-3 py-2 text-xs font-medium text-white dark:text-slate-950 hover:bg-cyan-600 dark:hover:bg-cyan-400 cursor-pointer"
              >
                <Radio className="w-3.5 h-3.5" aria-hidden="true" />
                Sintonizar Downlink
              </button>
              <button
                type="button"
                onClick={() => onTuneFrequency(clampFrequency(channelInfo.uplinkMHz))}
                className="border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-3 py-2 text-xs text-slate-800 dark:text-slate-200 hover:border-cyan-600 cursor-pointer"
              >
                Sintonizar Uplink
              </button>
            </div>
          </div>
        </section>

        {/* Band Scanner */}
        <section className="flex flex-col border border-[#DCE3EC] dark:border-[#1E293B] bg-white dark:bg-[#0F1622]">
          <div className="flex items-center justify-between border-b border-[#DCE3EC] dark:border-[#1E293B] px-4 py-2.5">
            <div className="flex items-center gap-2">
              <Search className="w-4 h-4 text-cyan-700 dark:text-cyan-400" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Escáner de portadoras TETRA
              </h2>
            </div>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              {isScanning ? '● Escaneando' : 'En espera'}
            </span>
          </div>

          <div className="p-4 flex flex-col gap-3.5 text-xs flex-1">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="flex flex-col gap-1">
                <label htmlFor="scan-start" className="text-[11px] text-slate-500 dark:text-slate-400">
                  Inicio (MHz)
                </label>
                <input
                  id="scan-start"
                  type="number"
                  step="0.025"
                  value={scanStartMHz}
                  onChange={(e) => onUpdateScanParams({scanStartMHz: Number(e.target.value) || 390})}
                  className="border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-2 py-1.5 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="scan-end" className="text-[11px] text-slate-500 dark:text-slate-400">
                  Fin (MHz)
                </label>
                <input
                  id="scan-end"
                  type="number"
                  step="0.025"
                  value={scanEndMHz}
                  onChange={(e) => onUpdateScanParams({scanEndMHz: Number(e.target.value) || 400})}
                  className="border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-2 py-1.5 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="scan-step" className="text-[11px] text-slate-500 dark:text-slate-400">
                  Paso (kHz)
                </label>
                <select
                  id="scan-step"
                  value={scanStepKhz}
                  onChange={(e) => onUpdateScanParams({scanStepKhz: Number(e.target.value) as 12.5 | 25})}
                  className="border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-2 py-1.5 font-mono text-slate-900 dark:text-slate-100 cursor-pointer"
                >
                  <option value={25}>25 kHz</option>
                  <option value={12.5}>12.5 kHz</option>
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="scan-dwell" className="text-[11px] text-slate-500 dark:text-slate-400">
                  Espera (ms)
                </label>
                <input
                  id="scan-dwell"
                  type="number"
                  min={150}
                  max={3000}
                  step={50}
                  value={scanDwellMs}
                  onChange={(e) => onUpdateScanParams({scanDwellMs: Math.max(150, Number(e.target.value) || 350)})}
                  className="border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-2 py-1.5 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Umbral squelch actual: <strong className="font-mono text-amber-700 dark:text-amber-300">{squelchDbm.toFixed(0)} dBm</strong>
              </span>
              <div className="flex items-center gap-2">
                {scanHits.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearScanHits}
                    className="border border-[#DCE3EC] dark:border-[#1E293B] px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    Limpiar lista
                  </button>
                )}
                <button
                  type="button"
                  onClick={onToggleScan}
                  disabled={!isConnected && !isScanning}
                  className={`px-3 py-1.5 text-xs font-medium cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                    isScanning
                      ? 'bg-amber-600 text-white hover:bg-amber-500'
                      : 'bg-cyan-700 dark:bg-cyan-500 text-white dark:text-slate-950 hover:bg-cyan-600 dark:hover:bg-cyan-400'
                  }`}
                >
                  {isScanning ? 'Detener escaneo' : 'Iniciar escaneo'}
                </button>
              </div>
            </div>

            {!isConnected && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Conecte una fuente RTL-SDR (WebUSB, rtl_tcp/WS, Audio I/Q o archivo) para registrar portadoras activas durante el barrido.
              </p>
            )}

            <div className="flex-1 min-h-[110px] border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#070B11] overflow-y-auto max-h-[170px]">
              {scanHits.length === 0 ? (
                <div className="p-4 text-center text-[11px] text-slate-500 dark:text-slate-400">
                  Sin portadoras registradas en esta sesión de escaneo.
                </div>
              ) : (
                <div className="divide-y divide-[#DCE3EC] dark:divide-[#1E293B]">
                  {scanHits.map((hit) => (
                    <button
                      key={`${hit.frequencyMHz}`}
                      type="button"
                      onClick={() => onTuneFrequency(hit.frequencyMHz)}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 hover:bg-cyan-50 dark:hover:bg-cyan-500/10 text-left cursor-pointer"
                    >
                      <span className="font-mono tabular-nums text-cyan-800 dark:text-cyan-300">
                        {hit.frequencyMHz.toFixed(4)} MHz
                      </span>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        Ch {hit.channelNumber ?? '—'} · {hit.peakDbm.toFixed(1)} dBm
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Engineering Utilities Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {/* RF Power Converter */}
        <section className="border border-[#DCE3EC] dark:border-[#1E293B] bg-white dark:bg-[#0F1622] p-4 flex flex-col gap-3 text-xs">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Conversor RF (50 Ω)
          </h3>
          <div className="flex flex-col gap-1">
            <label htmlFor="conv-dbm" className="text-slate-500 dark:text-slate-400">
              Nivel de entrada (dBm)
            </label>
            <input
              id="conv-dbm"
              type="number"
              step="1"
              value={powerDbmInput}
              onChange={(e) => setPowerDbmInput(e.target.value)}
              className="border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="grid grid-cols-2 gap-2 border-t border-[#DCE3EC] dark:border-[#1E293B] pt-2.5 font-mono tabular-nums">
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-sans">dBµV</div>
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {rfPower ? rfPower.dbuv.toFixed(2) : '—'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-sans">µV RMS</div>
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {rfPower ? rfPower.uv : '—'}
              </div>
            </div>
          </div>
        </section>

        {/* PPM / AFC Calibration */}
        <section className="border border-[#DCE3EC] dark:border-[#1E293B] bg-white dark:bg-[#0F1622] p-4 flex flex-col gap-3 text-xs">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Calibración PPM / Deriva Hz
          </h3>
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
            <span>PPM activo ({ppmError}):</span>
            <span className="font-mono tabular-nums text-cyan-700 dark:text-cyan-300">
              {currentPpmHz >= 0 ? `+${currentPpmHz.toFixed(0)}` : currentPpmHz.toFixed(0)} Hz
            </span>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="number"
              value={measuredOffsetHz}
              onChange={(e) => setMeasuredOffsetHz(e.target.value)}
              placeholder="Desvío Hz medido"
              className="flex-1 min-w-0 border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-2.5 py-1.5 font-mono tabular-nums text-slate-900 dark:text-slate-100"
              aria-label="Desvío en Hz medido"
            />
            <button
              type="button"
              disabled={suggestedPpm === null}
              onClick={() => {
                if (suggestedPpm !== null) onApplyPpm(suggestedPpm);
              }}
              className="border border-cyan-600/50 dark:border-cyan-500/50 bg-cyan-50 dark:bg-cyan-500/15 px-2.5 py-1.5 font-mono text-cyan-800 dark:text-cyan-200 hover:bg-cyan-100 dark:hover:bg-cyan-500/25 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
            >
              {suggestedPpm !== null ? `Aplicar ${suggestedPpm}` : 'Aplicar'}
            </button>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Calcula automáticamente la corrección PPM a partir del desvío en Hz observado en portadora.
          </p>
        </section>

        {/* Colour Code & BSIC + Import Files */}
        <section className="border border-[#DCE3EC] dark:border-[#1E293B] bg-white dark:bg-[#0F1622] p-4 flex flex-col gap-3 text-xs">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            BSIC / Colour Code y archivos
          </h3>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={0}
              max={63}
              value={colorCodeInput}
              onChange={(e) => setColorCodeInput(e.target.value)}
              placeholder="0–63"
              className="w-20 border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-2.5 py-1.5 font-mono tabular-nums text-slate-900 dark:text-slate-100"
              aria-label="Colour Code (0 a 63)"
            />
            <span className="font-mono text-slate-700 dark:text-slate-300 tabular-nums">
              {bsicInfo ? `NCC ${bsicInfo.ncc} · BCC ${bsicInfo.bcc}` : 'NCC — · BCC —'}
            </span>
          </div>

          <div className="flex flex-wrap gap-2 border-t border-[#DCE3EC] dark:border-[#1E293B] pt-2.5">
            <input
              ref={iqRef}
              type="file"
              accept=".cu8,.iq,.raw,.bin,.dat"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onLoadIqFile(file);
                e.target.value = '';
              }}
              className="hidden"
            />
            <input
              ref={csvRef}
              type="file"
              accept=".csv"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onImportCsvCalls(file);
                e.target.value = '';
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => iqRef.current?.click()}
              className="flex items-center gap-1 border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-2.5 py-1.5 text-slate-800 dark:text-slate-200 hover:border-cyan-600 cursor-pointer"
            >
              <Upload className="w-3 h-3" aria-hidden="true" />
              Cargar I/Q
            </button>
            <button
              type="button"
              onClick={() => csvRef.current?.click()}
              className="flex items-center gap-1 border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-2.5 py-1.5 text-slate-800 dark:text-slate-200 hover:border-cyan-600 cursor-pointer"
            >
              <Upload className="w-3 h-3" aria-hidden="true" />
              Importar CSV
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
