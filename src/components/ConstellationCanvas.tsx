import React, {useEffect, useRef} from 'react';
import {IqSamplePoint, LockMetrics} from '../types/tetra';

interface ConstellationCanvasProps {
  metrics: LockMetrics;
  samples: IqSamplePoint[];
  connected: boolean;
  isDark: boolean;
}

const IDEAL_POINTS = Array.from({length: 8}, (_, i) => {
  const angle = (i * Math.PI) / 4 + Math.PI / 8;
  return {i: Math.cos(angle) * 0.72, q: Math.sin(angle) * 0.72};
});

export const ConstellationCanvas: React.FC<ConstellationCanvasProps> = ({
  metrics,
  samples,
  connected,
  isDark,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(180, Math.round(rect.width * dpr));
    const h = Math.max(180, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    const cx = w / 2;
    const cy = h / 2;
    const radius = Math.min(w, h) * 0.41;

    ctx.fillStyle = isDark ? '#070B11' : '#F8FAFC';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.12)';
    ctx.lineWidth = 1 * dpr;

    [0.5, 1.0].forEach((r) => {
      ctx.beginPath();
      ctx.arc(cx, cy, radius * r, 0, Math.PI * 2);
      ctx.stroke();
    });

    ctx.beginPath();
    ctx.moveTo(cx - radius * 1.1, cy);
    ctx.lineTo(cx + radius * 1.1, cy);
    ctx.moveTo(cx, cy - radius * 1.1);
    ctx.lineTo(cx, cy + radius * 1.1);
    ctx.stroke();

    ctx.font = `${10 * dpr}px "IBM Plex Mono", monospace`;
    ctx.fillStyle = isDark ? '#64748B' : '#475569';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('I+', w - 8 * dpr, cy - 4 * dpr);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('Q+', cx + 6 * dpr, 6 * dpr);

    // Reference ideal points
    ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.25)' : 'rgba(71, 85, 105, 0.28)';
    ctx.lineWidth = 1 * dpr;
    for (const p of IDEAL_POINTS) {
      const px = cx + p.i * radius;
      const py = cy - p.q * radius;
      ctx.beginPath();
      ctx.arc(px, py, 3 * dpr, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (connected && samples.length > 0) {
      const dotColor = isDark ? '#22D3EE' : '#0E7490';
      ctx.fillStyle = dotColor;
      for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        const px = cx + Math.max(-1, Math.min(1, s.i)) * radius;
        const py = cy - Math.max(-1, Math.min(1, s.q)) * radius;
        ctx.globalAlpha = 0.35 + (i / samples.length) * 0.6;
        ctx.fillRect(px - 1.5 * dpr, py - 1.5 * dpr, 3 * dpr, 3 * dpr);
      }
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = isDark ? '#64748B' : '#64748B';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `${11 * dpr}px "IBM Plex Sans", sans-serif`;
      ctx.fillText('Sin muestras I/Q', cx, cy);
    }
  }, [samples, connected, isDark]);

  return (
    <section
      className="flex flex-col border border-[#DCE3EC] dark:border-[#1E293B] bg-white dark:bg-[#0F1622]"
      aria-label="Constelación IQ π/4-DQPSK"
    >
      <div className="flex items-center justify-between border-b border-[#DCE3EC] dark:border-[#1E293B] px-4 py-2.5">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
          Constelación π/4-DQPSK
        </h3>
        <span
          className={`text-xs font-mono whitespace-nowrap ${
            metrics.locked
              ? 'text-emerald-700 dark:text-emerald-400'
              : connected
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          {metrics.locked ? '● Bloqueada' : connected ? '▲ Sin bloqueo' : 'En espera'}
        </span>
      </div>
      <div className="relative bg-[#F8FAFC] dark:bg-[#070B11] flex items-center justify-center p-2">
        <canvas ref={canvasRef} className="w-full h-[184px] block" />
      </div>
      <div className="grid grid-cols-3 divide-x divide-[#DCE3EC] dark:divide-[#1E293B] border-t border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B111A] text-xs">
        <div className="px-3 py-2">
          <div className="text-slate-500 dark:text-slate-400">SNR</div>
          <div className="font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
            {metrics.snrDb !== null ? `${metrics.snrDb.toFixed(1)} dB` : '—'}
          </div>
        </div>
        <div className="px-3 py-2">
          <div className="text-slate-500 dark:text-slate-400">AFC</div>
          <div className="font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
            {metrics.afcHz !== null ? `${metrics.afcHz > 0 ? '+' : ''}${metrics.afcHz} Hz` : '—'}
          </div>
        </div>
        <div className="px-3 py-2">
          <div className="text-slate-500 dark:text-slate-400">EVM</div>
          <div className="font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
            {metrics.evmPercent !== null ? `${metrics.evmPercent.toFixed(1)}%` : '—'}
          </div>
        </div>
      </div>
    </section>
  );
};
