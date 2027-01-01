import React from 'react';
import {AlertTriangle, Check, Radio, VolumeX} from 'lucide-react';
import {EmergencyAlert} from '../types/tetra';

interface EmergencyBannerProps {
  alerts: EmergencyAlert[];
  alarmMuted: boolean;
  onTuneToAlert: (freqMHz: number) => void;
  onAcknowledge: (alertId: string) => void;
  onToggleAlarmMute: () => void;
}

export const EmergencyBanner: React.FC<EmergencyBannerProps> = ({
  alerts,
  alarmMuted,
  onTuneToAlert,
  onAcknowledge,
  onToggleAlarmMute,
}) => {
  if (alerts.length === 0) return null;
  const active = alerts[0];
  const timeStr = new Date(active.timestamp).toLocaleTimeString('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="border-b border-rose-400 dark:border-rose-500/60 bg-rose-50 dark:bg-rose-950/75 px-4 sm:px-6 py-3"
    >
      <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold text-rose-900 dark:text-rose-100">
              <span>Llamada de emergencia activa</span>
              {alerts.length > 1 && (
                <span className="font-mono text-xs text-rose-700 dark:text-rose-300">
                  ({alerts.length} sin confirmar)
                </span>
              )}
              <span className="text-rose-400 font-normal" aria-hidden="true">·</span>
              <span className="font-mono text-xs font-normal tabular-nums text-rose-800 dark:text-rose-200">
                {active.frequencyMHz.toFixed(4)} MHz · TS{active.timeslot} · {timeStr}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-rose-800 dark:text-rose-200/90 leading-relaxed">
              {active.callerLabel} (SSI <span className="font-mono tabular-nums">{active.ssi}</span>) → {active.groupName} (GSSI <span className="font-mono tabular-nums">{active.gssi}</span>) — {active.message}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onTuneToAlert(active.frequencyMHz)}
            className="flex items-center gap-1.5 border border-rose-400 dark:border-rose-400/60 bg-white dark:bg-rose-500/20 px-3 py-1.5 text-xs font-medium text-rose-800 dark:text-rose-100 hover:bg-rose-100 dark:hover:bg-rose-500/35 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Radio className="w-3.5 h-3.5" aria-hidden="true" />
            Ir al canal
          </button>
          <button
            type="button"
            onClick={onToggleAlarmMute}
            className="flex items-center gap-1.5 border border-rose-300 dark:border-rose-500/40 bg-white/80 dark:bg-[#0F1622]/70 px-3 py-1.5 text-xs font-medium text-rose-800 dark:text-rose-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
            {alarmMuted ? 'Alarma silenciada' : 'Silenciar alarma'}
          </button>
          <button
            type="button"
            onClick={() => onAcknowledge(active.id)}
            className="flex items-center gap-1.5 bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            Confirmar
          </button>
        </div>
      </div>
    </div>
  );
};
