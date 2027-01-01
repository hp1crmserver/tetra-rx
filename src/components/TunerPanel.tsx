import React, {useEffect, useState} from 'react';
import {BookmarkPlus, ChevronLeft, ChevronRight, Minus, Plus, Radio, Trash2} from 'lucide-react';
import {
  TETRA_MAX_FREQ,
  TETRA_MIN_FREQ,
  TETRA_STEP_OPTIONS,
  calculateTetraChannel,
  clampFrequency,
} from '../lib/tetraEngine';
import {LockMetrics, TetraPreset} from '../types/tetra';

interface TunerPanelProps {
  frequencyMHz: number;
  stepMHz: number;
  metrics: LockMetrics;
  memories: TetraPreset[];
  onChangeFrequency: (freqMHz: number) => void;
  onChangeStep: (stepMHz: number) => void;
  onAddMemory: (freqMHz: number, label: string) => void;
  onRemoveMemory: (id: string) => void;
}

export const TunerPanel: React.FC<TunerPanelProps> = ({
  frequencyMHz,
  stepMHz,
  metrics,
  memories,
  onChangeFrequency,
  onChangeStep,
  onAddMemory,
  onRemoveMemory,
}) => {
  const [inputValue, setInputValue] = useState(frequencyMHz.toFixed(4));
  const [inputError, setInputError] = useState<string | null>(null);
  const [addingMem, setAddingMem] = useState(false);
  const [memLabel, setMemLabel] = useState('');

  useEffect(() => {
    setInputValue(frequencyMHz.toFixed(4));
    setInputError(null);
  }, [frequencyMHz]);

  const applyInput = () => {
    const normalized = inputValue.replace(',', '.').trim();
    const parsed = Number.parseFloat(normalized);
    if (!Number.isFinite(parsed)) {
      setInputError('Introduzca una frecuencia válida');
      return;
    }
    if (parsed < TETRA_MIN_FREQ || parsed > TETRA_MAX_FREQ) {
      setInputError(`Rango permitido: ${TETRA_MIN_FREQ}–${TETRA_MAX_FREQ} MHz`);
      return;
    }
    setInputError(null);
    onChangeFrequency(clampFrequency(parsed));
  };

  const chInfo = calculateTetraChannel(frequencyMHz);

  const cycleMemory = (dir: -1 | 1) => {
    if (memories.length === 0) return;
    const idx = memories.findIndex((p) => Math.abs(p.frequencyMHz - frequencyMHz) < 0.015);
    const base = idx >= 0 ? idx : 0;
    const nextIdx = (base + dir + memories.length) % memories.length;
    onChangeFrequency(memories[nextIdx].frequencyMHz);
  };

  return (
    <section
      className="flex flex-col border border-[#DCE3EC] dark:border-[#1E293B] bg-white dark:bg-[#0F1622]"
      aria-label="Sintonizador de frecuencia manual"
    >
      <div className="flex items-center justify-between border-b border-[#DCE3EC] dark:border-[#1E293B] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Radio className="w-4 h-4 text-cyan-700 dark:text-cyan-400 shrink-0" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
            Sintonizador manual
          </h2>
        </div>
        <span
          className={`text-xs font-mono whitespace-nowrap ${
            metrics.locked
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          {metrics.locked ? '● Bloqueado' : 'Sin bloqueo'}
        </span>
      </div>

      <div className="p-4 flex flex-col gap-4">
        {/* Large precision readout */}
        <div className="border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#070B11] px-3.5 py-3">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-3xl font-semibold tracking-tight tabular-nums text-cyan-700 dark:text-cyan-300">
              {frequencyMHz.toFixed(4)}
            </span>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400 uppercase shrink-0">
              MHz
            </span>
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="truncate font-mono tabular-nums">
              Portadora {chInfo.carrierNumber} · {chInfo.isValidBand ? 'Banda ETSI' : 'Fuera banda'}
            </span>
            <span className="font-mono tabular-nums shrink-0 text-slate-700 dark:text-slate-300">
              {metrics.rssiDbm !== null ? `${metrics.rssiDbm.toFixed(1)} dBm` : '— dBm'}
            </span>
          </div>
        </div>

        {/* Manual entry */}
        <div className="flex flex-col gap-2">
          <label htmlFor="manual-freq-input" className="text-xs text-slate-600 dark:text-slate-400">
            Entrada directa (380 – 470 MHz)
          </label>
          <div className="flex items-center gap-1.5">
            <input
              id="manual-freq-input"
              type="text"
              inputMode="decimal"
              value={inputValue}
              onChange={(e) => {
                setInputValue(e.target.value);
                if (inputError) setInputError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') applyInput();
              }}
              className="flex-1 min-w-0 border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-3 py-2 font-mono text-sm tabular-nums text-slate-900 dark:text-slate-100 focus:border-cyan-600 dark:focus:border-cyan-500 focus:outline-none"
              placeholder="380.0000"
            />
            <button
              type="button"
              onClick={applyInput}
              className="border border-cyan-600/50 dark:border-cyan-500/50 bg-cyan-50 dark:bg-cyan-500/15 px-3 py-2 text-xs font-medium text-cyan-800 dark:text-cyan-200 hover:bg-cyan-100 dark:hover:bg-cyan-500/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sintonizar
            </button>
          </div>
          {inputError && (
            <p className="text-xs text-rose-600 dark:text-rose-400" role="alert">
              {inputError}
            </p>
          )}
        </div>

        {/* Step selector */}
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-slate-600 dark:text-slate-400">
            <span>Paso</span>
            <div className="flex flex-wrap items-center gap-1">
              {TETRA_STEP_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onChangeStep(opt.value)}
                  className={`px-1.5 py-0.5 text-[11px] font-mono tabular-nums cursor-pointer transition-colors ${
                    Math.abs(stepMHz - opt.value) < 0.0001
                      ? 'bg-cyan-100 dark:bg-cyan-500/20 text-cyan-800 dark:text-cyan-300 font-medium'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {opt.label.replace(' ', '')}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={() => onChangeFrequency(clampFrequency(frequencyMHz - stepMHz * 10))}
              className="flex items-center justify-center gap-0.5 border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] py-2 text-xs font-mono text-slate-700 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              10x
            </button>
            <button
              type="button"
              onClick={() => onChangeFrequency(clampFrequency(frequencyMHz - stepMHz))}
              className="flex items-center justify-center gap-0.5 border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] py-2 text-xs font-mono text-slate-800 dark:text-slate-200 hover:border-cyan-600 dark:hover:border-cyan-500/50 transition-colors cursor-pointer"
              aria-label="Bajar frecuencia un paso"
            >
              <Minus className="w-3.5 h-3.5" aria-hidden="true" />
              Paso
            </button>
            <button
              type="button"
              onClick={() => onChangeFrequency(clampFrequency(frequencyMHz + stepMHz))}
              className="flex items-center justify-center gap-0.5 border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] py-2 text-xs font-mono text-slate-800 dark:text-slate-200 hover:border-cyan-600 dark:hover:border-cyan-500/50 transition-colors cursor-pointer"
              aria-label="Subir frecuencia un paso"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Paso
            </button>
            <button
              type="button"
              onClick={() => onChangeFrequency(clampFrequency(frequencyMHz + stepMHz * 10))}
              className="flex items-center justify-center gap-0.5 border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] py-2 text-xs font-mono text-slate-700 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600 transition-colors cursor-pointer"
            >
              10x
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Band slider */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500">
            <span>{TETRA_MIN_FREQ.toFixed(0)}</span>
            <span>Banda UHF TETRA (MHz)</span>
            <span>{TETRA_MAX_FREQ.toFixed(0)}</span>
          </div>
          <input
            type="range"
            min={TETRA_MIN_FREQ}
            max={TETRA_MAX_FREQ}
            step={0.0125}
            value={frequencyMHz}
            onChange={(e) => onChangeFrequency(clampFrequency(Number(e.target.value)))}
            className="rf-slider w-full"
            aria-label="Deslizador de banda TETRA"
          />
        </div>

        {/* Editable memory bank */}
        <div className="flex flex-col gap-2 border-t border-[#DCE3EC] dark:border-[#1E293B] pt-3">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-600 dark:text-slate-400">Memorias locales</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setAddingMem((v) => !v)}
                className="p-1 text-cyan-700 dark:text-cyan-400 hover:text-cyan-900 dark:hover:text-cyan-200 cursor-pointer"
                title="Guardar frecuencia actual"
                aria-label="Guardar frecuencia actual"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => cycleMemory(-1)}
                className="p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 cursor-pointer"
                aria-label="Memoria anterior"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => cycleMemory(1)}
                className="p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 cursor-pointer"
                aria-label="Siguiente memoria"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {addingMem && (
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={memLabel}
                onChange={(e) => setMemLabel(e.target.value)}
                placeholder="Etiqueta (ej. Repetidor Sur)"
                className="flex-1 min-w-0 border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => {
                  onAddMemory(frequencyMHz, memLabel.trim() || `${frequencyMHz.toFixed(3)} MHz`);
                  setMemLabel('');
                  setAddingMem(false);
                }}
                className="bg-cyan-700 dark:bg-cyan-500 px-2.5 py-1.5 text-xs text-white dark:text-slate-950 font-medium cursor-pointer"
              >
                Guardar
              </button>
            </div>
          )}

          <div className="divide-y divide-[#DCE3EC] dark:divide-[#1E293B] border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12]">
            {memories.length === 0 ? (
              <div className="px-3 py-2.5 text-[11px] text-slate-500 dark:text-slate-400">
                Sin frecuencias guardadas. Pulse el icono superior para memorizar.
              </div>
            ) : (
              memories.map((mem) => {
                const active = Math.abs(mem.frequencyMHz - frequencyMHz) < 0.015;
                return (
                  <div
                    key={mem.id}
                    className={`flex items-center justify-between gap-2 px-3 py-2 transition-colors ${
                      active
                        ? 'bg-cyan-50 dark:bg-cyan-500/15 text-cyan-900 dark:text-cyan-200'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#131C2B]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onChangeFrequency(mem.frequencyMHz)}
                      className="flex-1 flex items-center justify-between gap-2 min-w-0 text-left cursor-pointer"
                    >
                      <span className="text-xs font-medium truncate">{mem.label}</span>
                      <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                        {mem.frequencyMHz.toFixed(3)}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveMemory(mem.id)}
                      className="p-0.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer shrink-0"
                      title="Eliminar memoria"
                      aria-label={`Eliminar ${mem.label}`}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Real cell telemetry (shows — when unlocked) */}
        <div className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-[#DCE3EC] dark:border-[#1E293B] pt-3 text-xs">
          <div className="flex justify-between">
            <span className="text-slate-500 dark:text-slate-400">MCC / MNC</span>
            <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
              {metrics.mcc !== null && metrics.mnc !== null ? `${metrics.mcc} / ${metrics.mnc}` : '—'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500 dark:text-slate-400">LA / CC</span>
            <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
              {metrics.la !== null && metrics.colorCode !== null ? `${metrics.la} / ${metrics.colorCode}` : '—'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500 dark:text-slate-400">SNR</span>
            <span className="font-mono tabular-nums text-cyan-700 dark:text-cyan-300">
              {metrics.snrDb !== null ? `${metrics.snrDb.toFixed(1)} dB` : '—'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500 dark:text-slate-400">Cifrado</span>
            <span className="font-mono text-slate-800 dark:text-slate-200">
              {metrics.encryption ?? '—'}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};
