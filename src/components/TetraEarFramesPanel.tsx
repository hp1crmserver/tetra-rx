import React, {useMemo, useState} from 'react';
import {CheckCircle2, ExternalLink, MapPin, MessageSquare, Radio, ShieldCheck, Trash2} from 'lucide-react';
import {DecodedTetraFrame, LockMetrics, TetraEarStats} from '../types/tetra';

interface TetraEarFramesPanelProps {
  frames: DecodedTetraFrame[];
  stats: TetraEarStats;
  metrics: LockMetrics;
  onClearFrames: () => void;
}

type FrameFilter = 'all' | 'text' | 'crc';

export const TetraEarFramesPanel: React.FC<TetraEarFramesPanelProps> = ({
  frames,
  stats,
  metrics,
  onClearFrames,
}) => {
  const [filter, setFilter] = useState<FrameFilter>('all');

  const totalCrc = stats.crcPass + stats.crcFail;
  const crcPct = totalCrc > 0 ? ((stats.crcPass / totalCrc) * 100).toFixed(1) : '—';

  const visibleFrames = useMemo(() => {
    const filtered = frames.filter((f) => {
      if (filter === 'text') return Boolean(f.sdsMessage || f.lipFormatted);
      if (filter === 'crc') return f.crcOk;
      return true;
    });
    return filtered.slice(0, 60);
  }, [frames, filter]);

  return (
    <section
      className="flex flex-col border border-[#DCE3EC] dark:border-[#1E293B] bg-white dark:bg-[#0F1622]"
      aria-label="Decodificador TetraEar-pa (MAC / Protocolo / SDS / LIP)"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE3EC] dark:border-[#1E293B] px-4 py-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <Radio className="w-4 h-4 text-cyan-700 dark:text-cyan-400 shrink-0" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
            Decodificador TetraEar-pa (MAC / SDS / LIP)
          </h3>
          {metrics.countryLabel && (
            <span className="text-xs font-mono px-2 py-0.5 border border-cyan-600/30 dark:border-cyan-500/30 bg-cyan-50 dark:bg-cyan-500/10 text-cyan-800 dark:text-cyan-200 whitespace-nowrap">
              {metrics.countryLabel}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex border border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] text-[11px]">
            {(
              [
                {id: 'all', label: 'Todas'},
                {id: 'text', label: 'SDS / LIP'},
                {id: 'crc', label: 'CRC OK'},
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`px-2.5 py-1 transition-colors cursor-pointer ${
                  filter === opt.id
                    ? 'bg-white dark:bg-cyan-500/20 text-cyan-800 dark:text-cyan-200 font-medium'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {frames.length > 0 && (
            <button
              type="button"
              onClick={onClearFrames}
              className="flex items-center gap-1 border border-[#DCE3EC] dark:border-[#1E293B] px-2.5 py-1 text-[11px] text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-300 transition-colors cursor-pointer"
              title="Limpiar tramas decodificadas"
            >
              <Trash2 className="w-3 h-3" aria-hidden="true" />
              Limpiar
            </button>
          )}
        </div>
      </div>

      {/* TetraEar Telemetry Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 border-b border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B111A] divide-y sm:divide-y-0 divide-x divide-[#DCE3EC] dark:divide-[#1E293B] text-xs">
        <div className="px-3 py-2">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Red (MCC / MNC)</div>
          <div className="font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5 truncate">
            {metrics.mcc !== null ? `${metrics.mcc} / ${metrics.mnc ?? '—'}` : '—'}
          </div>
        </div>
        <div className="px-3 py-2">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Color / Scramb</div>
          <div className="font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
            {metrics.colorCode !== null ? `CC ${metrics.colorCode}` : '—'}
          </div>
        </div>
        <div className="px-3 py-2">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Ráfagas sinc.</div>
          <div className="font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
            {stats.burstsSynced.toLocaleString('es-ES')}
          </div>
        </div>
        <div className="px-3 py-2">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Tasa CRC OK</div>
          <div className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
            {crcPct === '—' ? '—' : `${crcPct}%`}
          </div>
        </div>
        <div className="px-3 py-2">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">En claro / Cifr.</div>
          <div className="font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
            {stats.clearFrames} / {stats.encryptedFrames}
          </div>
        </div>
        <div className="px-3 py-2">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">SDS · LIP · Voz</div>
          <div className="font-mono tabular-nums text-cyan-700 dark:text-cyan-300 mt-0.5">
            {stats.sdsCount} · {stats.lipCount} · {stats.voiceFrames}
          </div>
        </div>
      </div>

      {/* Frames Table */}
      <div className="overflow-x-auto max-h-72 overflow-y-auto">
        {visibleFrames.length === 0 ? (
          <div className="px-4 py-7 text-center text-xs text-slate-500 dark:text-slate-400">
            Sin tramas MAC/Protocolo decodificadas todavía. Conecte el RTL-SDR o el puente local{' '}
            <span className="font-mono text-slate-700 dark:text-slate-300">TetraEar-pa</span> para analizar ráfagas BSCH, NDB, SCH/F, SDS y LIP.
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-100 dark:bg-[#0B111A] border-b border-[#DCE3EC] dark:border-[#1E293B] text-[11px] text-slate-500 dark:text-slate-400">
              <tr>
                <th className="px-3 py-2 font-medium whitespace-nowrap">Hora</th>
                <th className="px-3 py-2 font-medium whitespace-nowrap">Bloque</th>
                <th className="px-3 py-2 font-medium whitespace-nowrap">MAC / CMCE</th>
                <th className="px-3 py-2 font-medium whitespace-nowrap">SSI / TG</th>
                <th className="px-3 py-2 font-medium whitespace-nowrap">Cifrado</th>
                <th className="px-3 py-2 font-medium whitespace-nowrap">CRC</th>
                <th className="px-3 py-2 font-medium">Contenido SDS / LIP GPS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE3EC] dark:divide-[#1E293B]">
              {visibleFrames.map((f) => (
                <tr key={f.id} className="hover:bg-slate-50 dark:hover:bg-[#131C2B]/70">
                  <td className="px-3 py-2 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {new Date(f.timestamp).toLocaleTimeString('es-ES', {hour12: false})}
                  </td>
                  <td className="px-3 py-2 font-mono font-medium text-cyan-700 dark:text-cyan-300 whitespace-nowrap">
                    {f.blockType}
                  </td>
                  <td className="px-3 py-2 font-mono text-slate-700 dark:text-slate-200 whitespace-nowrap">
                    {f.callType ? `${f.macType || 'MAC'} · ${f.callType}` : f.macType || '—'}
                  </td>
                  <td className="px-3 py-2 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {f.sourceSsi ?? f.address ?? '—'}
                    {f.talkgroupId ? ` → TG ${f.talkgroupId}` : ''}
                  </td>
                  <td className="px-3 py-2 font-mono whitespace-nowrap">
                    {f.encrypted ? (
                      <span className="text-amber-700 dark:text-amber-300">
                        {f.encryptionAlgorithm || 'TEA'}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                        <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                        En claro
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 font-mono whitespace-nowrap">
                    {f.crcOk ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                        OK
                      </span>
                    ) : (
                      <span className="text-slate-500">ERR</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-slate-700 dark:text-slate-200 max-w-md truncate">
                    {f.lipFormatted && f.lipLat !== null && f.lipLon !== null ? (
                      <span className="inline-flex items-center gap-2">
                        <MapPin className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400 shrink-0" aria-hidden="true" />
                        <span className="font-mono">{f.lipFormatted}</span>
                        <a
                          href={`https://www.openstreetmap.org/?mlat=${f.lipLat.toFixed(6)}&mlon=${f.lipLon.toFixed(6)}&zoom=15`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 text-cyan-700 dark:text-cyan-300 hover:underline shrink-0"
                        >
                          Mapa
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </a>
                      </span>
                    ) : f.sdsMessage ? (
                      <span className="inline-flex items-center gap-1.5">
                        <MessageSquare className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400 shrink-0" aria-hidden="true" />
                        <span>{f.sdsMessage}</span>
                      </span>
                    ) : f.mcc !== null ? (
                      <span className="font-mono text-slate-500 dark:text-slate-400">
                        MCC {f.mcc} · MNC {f.mnc ?? '—'} {f.countryLabel ? `(${f.countryLabel})` : ''}
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
};
