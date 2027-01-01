import React, {useMemo, useRef, useState} from 'react';
import {AlertTriangle, Download, Radio, Search, Trash2, Upload, X} from 'lucide-react';
import {exportCallsToCsv} from '../lib/tetraEngine';
import {CallRecord, CallType} from '../types/tetra';

interface CallLogTableProps {
  calls: CallRecord[];
  onTuneFrequency: (freqMHz: number) => void;
  onClearLogs: () => void;
  onAcknowledgeCall: (callId: string) => void;
  onImportCsv?: (file: File) => void;
  maxRows?: number;
  title?: string;
}

const TYPE_META: Record<CallType, {label: string; textClass: string}> = {
  emergency: {label: 'Emergencia', textClass: 'text-rose-700 dark:text-rose-300 font-semibold'},
  voice: {label: 'Voz individual', textClass: 'text-cyan-700 dark:text-cyan-300'},
  group: {label: 'Grupo', textClass: 'text-emerald-700 dark:text-emerald-300'},
  sds: {label: 'Datos SDS', textClass: 'text-amber-700 dark:text-amber-300'},
};

const FILTER_OPTIONS: Array<{id: 'all' | CallType; label: string}> = [
  {id: 'all', label: 'Todas'},
  {id: 'emergency', label: 'Emergencia'},
  {id: 'group', label: 'Grupo'},
  {id: 'voice', label: 'Voz'},
  {id: 'sds', label: 'Datos SDS'},
];

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatDuration(sec: number, type: CallType): string {
  if (type === 'sds') return '< 1 s';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${String(s).padStart(2, '0')}s` : `${s} s`;
}

export const CallLogTable: React.FC<CallLogTableProps> = ({
  calls,
  onTuneFrequency,
  onClearLogs,
  onAcknowledgeCall,
  onImportCsv,
  maxRows,
  title = 'Registro detallado de llamadas',
}) => {
  const [filter, setFilter] = useState<'all' | CallType>('all');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'timestamp' | 'frequencyMHz' | 'snrDb' | 'durationSec'>('timestamp');
  const [sortAsc, setSortAsc] = useState(false);
  const [selectedCallId, setSelectedCallId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const importRef = useRef<HTMLInputElement | null>(null);

  const filteredCalls = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = calls.filter((c) => {
      if (filter !== 'all' && c.type !== filter) return false;
      if (!q) return true;
      return (
        String(c.ssi).includes(q) ||
        String(c.gssi).includes(q) ||
        c.groupName.toLowerCase().includes(q) ||
        c.callerLabel.toLowerCase().includes(q) ||
        c.frequencyMHz.toFixed(4).includes(q) ||
        (c.sdsMessage?.toLowerCase().includes(q) ?? false)
      );
    });
    list.sort((a, b) => (sortAsc ? a[sortBy] - b[sortBy] : b[sortBy] - a[sortBy]));
    return maxRows ? list.slice(0, maxRows) : list;
  }, [calls, filter, search, sortBy, sortAsc, maxRows]);

  const selectedCall = useMemo(
    () => calls.find((c) => c.id === selectedCallId) || null,
    [calls, selectedCallId]
  );

  const toggleSort = (col: typeof sortBy) => {
    if (sortBy === col) setSortAsc((v) => !v);
    else {
      setSortBy(col);
      setSortAsc(false);
    }
  };

  return (
    <section
      className="flex flex-col border border-[#DCE3EC] dark:border-[#1E293B] bg-white dark:bg-[#0F1622]"
      aria-label="Registro detallado de llamadas TETRA"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE3EC] dark:border-[#1E293B] px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
            {title}
          </h2>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
            {filteredCalls.length} / {calls.length}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-slate-100 dark:bg-[#080C12] p-0.5 border border-[#DCE3EC] dark:border-[#1E293B]" role="group" aria-label="Filtrar llamadas por tipo">
            {FILTER_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`px-2.5 py-1 text-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  filter === opt.id
                    ? 'bg-white dark:bg-cyan-500/20 text-cyan-800 dark:text-cyan-200 border border-slate-300 dark:border-transparent'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar SSI, GSSI, grupo..."
              className="w-44 sm:w-52 border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] pl-8 pr-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-cyan-600 dark:focus:border-cyan-500 focus:outline-none"
              aria-label="Buscar en registro de llamadas"
            />
          </div>

          {onImportCsv && (
            <>
              <input
                ref={importRef}
                type="file"
                accept=".csv"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onImportCsv(f);
                  e.target.value = '';
                }}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => importRef.current?.click()}
                className="flex items-center gap-1.5 border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-3 py-1.5 text-xs text-slate-800 dark:text-slate-200 hover:border-cyan-600 dark:hover:border-cyan-500/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                Importar CSV
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => exportCallsToCsv(filteredCalls)}
            disabled={filteredCalls.length === 0}
            className="flex items-center gap-1.5 border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-3 py-1.5 text-xs text-slate-800 dark:text-slate-200 hover:border-cyan-600 dark:hover:border-cyan-500/50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Exportar CSV
          </button>

          {confirmClear ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onClearLogs();
                  setSelectedCallId(null);
                  setConfirmClear(false);
                }}
                className="bg-rose-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-rose-500 cursor-pointer whitespace-nowrap"
              >
                Confirmar
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="border border-[#DCE3EC] dark:border-[#1E293B] px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer whitespace-nowrap"
              >
                Cancelar
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              disabled={calls.length === 0}
              className="flex items-center gap-1 border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] px-2.5 py-1.5 text-xs text-slate-500 hover:text-rose-600 dark:hover:text-rose-300 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              title="Limpiar registro"
              aria-label="Limpiar registro"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className={`grid ${selectedCall ? 'xl:grid-cols-[1fr_340px]' : 'grid-cols-1'}`}>
        <div className="overflow-x-auto">
          {filteredCalls.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm text-slate-700 dark:text-slate-300">
                {calls.length === 0
                  ? 'No hay llamadas decodificadas todavía.'
                  : 'No hay llamadas que coincidan con el filtro actual.'}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {calls.length === 0
                  ? 'Conecte un puente RTL-SDR / WebSocket con decodificador TETRA o importe un archivo CSV de llamadas reales.'
                  : 'Ajuste el término de búsqueda o restablezca los filtros.'}
              </p>
              {(filter !== 'all' || search) && (
                <button
                  type="button"
                  onClick={() => {
                    setFilter('all');
                    setSearch('');
                  }}
                  className="mt-4 border border-cyan-600/40 bg-cyan-50 dark:bg-cyan-500/10 px-3 py-1.5 text-xs text-cyan-800 dark:text-cyan-200 cursor-pointer"
                >
                  Restablecer filtros
                </button>
              )}
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B111A] text-slate-600 dark:text-slate-400">
                  <th className="py-2.5 px-4 font-medium whitespace-nowrap">
                    <button type="button" onClick={() => toggleSort('timestamp')} className="hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer">
                      Hora {sortBy === 'timestamp' ? (sortAsc ? '↑' : '↓') : ''}
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Tipo</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Origen (SSI)</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Grupo (GSSI)</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap text-right">
                    <button type="button" onClick={() => toggleSort('frequencyMHz')} className="hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer">
                      Frecuencia {sortBy === 'frequencyMHz' ? (sortAsc ? '↑' : '↓') : ''}
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap text-center">TS</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap text-right">
                    <button type="button" onClick={() => toggleSort('durationSec')} className="hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer">
                      Duración {sortBy === 'durationSec' ? (sortAsc ? '↑' : '↓') : ''}
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap text-right">
                    <button type="button" onClick={() => toggleSort('snrDb')} className="hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer">
                      RSSI / SNR {sortBy === 'snrDb' ? (sortAsc ? '↑' : '↓') : ''}
                    </button>
                  </th>
                  <th className="py-2.5 px-4 font-medium whitespace-nowrap">Cifrado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE3EC] dark:divide-[#1E293B]">
                {filteredCalls.map((call) => {
                  const meta = TYPE_META[call.type];
                  const isSelected = call.id === selectedCallId;
                  const isEmerg = call.type === 'emergency';

                  return (
                    <tr
                      key={call.id}
                      onClick={() => setSelectedCallId(call.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-cyan-50 dark:bg-cyan-500/12'
                          : isEmerg
                            ? 'bg-rose-50/70 dark:bg-rose-500/8 hover:bg-rose-100/70 dark:hover:bg-rose-500/14'
                            : 'hover:bg-slate-50 dark:hover:bg-[#131C2B]'
                      }`}
                    >
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {formatTime(call.timestamp)}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1 ${meta.textClass}`}>
                          {isEmerg && <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className="text-slate-800 dark:text-slate-200">{call.callerLabel}</span>
                        <span className="text-slate-400 dark:text-slate-600 mx-1.5">·</span>
                        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">{call.ssi}</span>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className="text-slate-800 dark:text-slate-200">{call.groupName}</span>
                        <span className="text-slate-400 dark:text-slate-600 mx-1.5">·</span>
                        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">{call.gssi}</span>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-cyan-700 dark:text-cyan-300 whitespace-nowrap">
                        {call.frequencyMHz.toFixed(4)}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-center text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        TS{call.timeslot}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {formatDuration(call.durationSec, call.type)}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {call.rssiDbm.toFixed(1)} / {call.snrDb.toFixed(1)} dB
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {call.encryption}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {selectedCall && (
          <aside className="border-t xl:border-t-0 xl:border-l border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B111A] p-4 flex flex-col gap-4">
            <div className="flex items-start justify-between gap-2 border-b border-[#DCE3EC] dark:border-[#1E293B] pb-3">
              <div>
                <div className={`text-xs font-semibold flex items-center gap-1.5 ${TYPE_META[selectedCall.type].textClass}`}>
                  {selectedCall.type === 'emergency' && <AlertTriangle className="w-3.5 h-3.5" />}
                  {TYPE_META[selectedCall.type].label} · Prioridad {selectedCall.priority}
                </div>
                <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {selectedCall.frequencyMHz.toFixed(4)} MHz
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {new Date(selectedCall.timestamp).toLocaleString('es-ES')}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCallId(null)}
                className="p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 cursor-pointer"
                aria-label="Cerrar detalles"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Terminal origen</dt>
                <dd className="mt-0.5 text-slate-900 dark:text-slate-100 font-medium">{selectedCall.callerLabel}</dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">SSI origen</dt>
                <dd className="mt-0.5 font-mono tabular-nums text-slate-900 dark:text-slate-100">{selectedCall.ssi}</dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Grupo</dt>
                <dd className="mt-0.5 text-slate-900 dark:text-slate-100 font-medium">{selectedCall.groupName}</dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">GSSI</dt>
                <dd className="mt-0.5 font-mono tabular-nums text-slate-900 dark:text-slate-100">{selectedCall.gssi}</dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Ranura TDMA</dt>
                <dd className="mt-0.5 font-mono tabular-nums text-slate-900 dark:text-slate-100">TS{selectedCall.timeslot}</dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Duración</dt>
                <dd className="mt-0.5 font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {formatDuration(selectedCall.durationSec, selectedCall.type)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Potencia / SNR</dt>
                <dd className="mt-0.5 font-mono tabular-nums text-cyan-700 dark:text-cyan-300">
                  {selectedCall.rssiDbm.toFixed(1)} dBm / {selectedCall.snrDb.toFixed(1)} dB
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">BER</dt>
                <dd className="mt-0.5 font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {selectedCall.berPercent.toFixed(3)}%
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">MCC / MNC</dt>
                <dd className="mt-0.5 font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {selectedCall.mcc} / {selectedCall.mnc}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">LA / Color Code</dt>
                <dd className="mt-0.5 font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {selectedCall.la} / {selectedCall.colorCode}
                </dd>
              </div>
            </dl>

            {selectedCall.sdsMessage && (
              <div className="border border-[#DCE3EC] dark:border-[#1E293B] bg-white dark:bg-[#070B11] p-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  {selectedCall.type === 'emergency' ? 'Detalle de alerta' : 'Mensaje SDS decodificado'}
                </div>
                <p className="font-mono text-xs text-slate-800 dark:text-slate-200 leading-relaxed">
                  {selectedCall.sdsMessage}
                </p>
              </div>
            )}

            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                onClick={() => onTuneFrequency(selectedCall.frequencyMHz)}
                className="flex items-center justify-center gap-1.5 border border-cyan-600/50 dark:border-cyan-500/50 bg-cyan-50 dark:bg-cyan-500/15 px-3 py-2 text-xs font-medium text-cyan-800 dark:text-cyan-200 cursor-pointer"
              >
                <Radio className="w-3.5 h-3.5" aria-hidden="true" />
                Sintonizar esta frecuencia
              </button>
              {selectedCall.type === 'emergency' && !selectedCall.acknowledged && (
                <button
                  type="button"
                  onClick={() => onAcknowledgeCall(selectedCall.id)}
                  className="bg-rose-600 px-3 py-2 text-xs font-medium text-white hover:bg-rose-500 cursor-pointer"
                >
                  Confirmar alerta de emergencia
                </button>
              )}
            </div>
          </aside>
        )}
      </div>
    </section>
  );
};
