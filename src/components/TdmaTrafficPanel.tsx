import React from 'react';
import {AlertTriangle} from 'lucide-react';
import {TimeslotState} from '../types/tetra';

interface TdmaTrafficPanelProps {
  timeslots: TimeslotState[];
  locked: boolean;
  frequencyMHz: number;
  expanded?: boolean;
}

const ROLE_LABELS: Record<TimeslotState['role'], string> = {
  MCCH: 'Control MCCH',
  'TCH/F': 'Voz / Tráfico',
  'TCH/E': 'Emergencia',
  SCH: 'Señalización',
  IDLE: 'Libre',
};

export const TdmaTrafficPanel: React.FC<TdmaTrafficPanelProps> = ({
  timeslots,
  locked,
  frequencyMHz,
  expanded = false,
}) => {
  const activeCount = timeslots.filter((t) => t.active).length;
  const occupancyPct = Math.round((activeCount / 4) * 100);

  return (
    <section
      className="flex flex-col border border-[#DCE3EC] dark:border-[#1E293B] bg-white dark:bg-[#0F1622]"
      aria-label="Panel visual de tráfico TDMA"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE3EC] dark:border-[#1E293B] px-4 py-2.5">
        <div className="flex items-center gap-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
            Tráfico TDMA (4 ranuras)
          </h3>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {frequencyMHz.toFixed(4)} MHz · Ocupación {occupancyPct}%
          </span>
        </div>
        <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
          Trama 56.67 ms · {activeCount}/4 activas
        </span>
      </div>

      <div className="px-4 pt-3 pb-2 bg-slate-50 dark:bg-[#0B111A] border-b border-[#DCE3EC] dark:border-[#1E293B]">
        <div className="grid grid-cols-4 gap-1.5 h-3">
          {timeslots.map((slot) => {
            const barClass = slot.isEmergency
              ? 'bg-rose-600 dark:bg-rose-500'
              : slot.role === 'MCCH'
                ? 'bg-amber-500 dark:bg-amber-400'
                : slot.active
                  ? 'bg-cyan-600 dark:bg-cyan-400'
                  : 'bg-slate-200 dark:bg-[#162030]';
            return (
              <div
                key={slot.slot}
                className={`h-full transition-colors duration-150 ${barClass}`}
                title={`TS${slot.slot}: ${ROLE_LABELS[slot.role]}`}
              />
            );
          })}
        </div>
        <div className="mt-1.5 grid grid-cols-4 gap-1.5 text-[11px] font-mono tabular-nums text-slate-500">
          <span>0.00 ms</span>
          <span>14.17 ms</span>
          <span>28.33 ms</span>
          <span className="flex justify-between">
            <span>42.50 ms</span>
            <span className="hidden sm:inline">56.67</span>
          </span>
        </div>
      </div>

      <div className={`grid divide-y divide-[#DCE3EC] dark:divide-[#1E293B] ${expanded ? 'md:grid-cols-2 md:divide-y-0' : ''}`}>
        {timeslots.map((slot, idx) => {
          const pwr = slot.powerDbm;
          const strengthPct =
            pwr !== null ? Math.max(6, Math.min(100, Math.round(((pwr + 115) / 60) * 100))) : 0;

          return (
            <div
              key={slot.slot}
              className={`px-4 py-3 flex flex-col gap-2 transition-colors ${
                slot.isEmergency
                  ? 'bg-rose-50 dark:bg-rose-500/10'
                  : slot.active
                    ? 'bg-white dark:bg-[#0F1622]'
                    : 'bg-slate-50/70 dark:bg-[#0B111A]/60'
              } ${expanded && idx % 2 === 0 ? 'md:border-r md:border-[#DCE3EC] md:dark:border-[#1E293B]' : ''} ${
                expanded && idx < 2 ? 'md:border-b md:border-[#DCE3EC] md:dark:border-[#1E293B]' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
                    TS{slot.slot}
                  </span>
                  <span
                    className={`text-xs font-medium truncate flex items-center gap-1 ${
                      slot.isEmergency
                        ? 'text-rose-700 dark:text-rose-300'
                        : slot.role === 'MCCH'
                          ? 'text-amber-700 dark:text-amber-300'
                          : slot.active
                            ? 'text-cyan-700 dark:text-cyan-300'
                            : 'text-slate-500'
                    }`}
                  >
                    {slot.isEmergency && <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                    {ROLE_LABELS[slot.role]}
                  </span>
                </div>

                <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                  {slot.active && slot.role !== 'MCCH' ? `${slot.durationSec}s` : slot.active ? 'Continuo' : '—'}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-700 dark:text-slate-300 truncate">
                  {slot.active
                    ? slot.role === 'MCCH'
                      ? 'Baliza de sincronismo y asignación'
                      : `${slot.groupName || 'Grupo'} · SSI ${slot.ssi ?? '—'} · GSSI ${slot.gssi ?? '—'}`
                    : locked
                      ? 'En espera de asignación'
                      : 'Esperando tramas TDMA decodificadas'}
                </span>
                <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                  {slot.encryption ?? '—'} · {slot.burstsCount.toLocaleString('es-ES')} ráf.
                </span>
              </div>

              <div className="flex items-center gap-3">
                <div className="flex-1 h-1.5 bg-slate-200 dark:bg-[#070B11] overflow-hidden">
                  <div
                    className={`h-full transition-all duration-200 ${
                      slot.isEmergency
                        ? 'bg-rose-600 dark:bg-rose-500'
                        : slot.role === 'MCCH'
                          ? 'bg-amber-500 dark:bg-amber-400'
                          : slot.active
                            ? 'bg-cyan-600 dark:bg-cyan-400'
                            : 'bg-slate-400 dark:bg-slate-700'
                    }`}
                    style={{width: `${strengthPct}%`}}
                  />
                </div>
                <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 w-24 text-right shrink-0">
                  {pwr !== null ? `${pwr.toFixed(1)} dBm` : '— dBm'}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
