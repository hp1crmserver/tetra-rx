import React, {useState} from 'react';
import {TelemetryPoint} from '../types/tetra';

interface TelemetryChartProps {
  data: TelemetryPoint[];
  isDark: boolean;
}

export const TelemetryChart: React.FC<TelemetryChartProps> = ({data, isDark}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const width = 640;
  const height = 160;
  const padLeft = 40;
  const padRight = 40;
  const padTop = 14;
  const padBottom = 24;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const hasData = data.length > 1;
  const count = Math.max(2, data.length);
  const xFor = (idx: number) => padLeft + (idx / (count - 1)) * plotW;
  const ySnr = (snr: number) => padTop + plotH - (Math.max(0, Math.min(40, snr)) / 40) * plotH;
  const yLoad = (load: number) => padTop + plotH - (Math.max(0, Math.min(100, load)) / 100) * plotH;

  const snrPath = hasData
    ? data.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${ySnr(p.snrDb).toFixed(1)}`).join(' ')
    : '';
  const loadPath = hasData
    ? data.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yLoad(p.trafficLoad).toFixed(1)}`).join(' ')
    : '';
  const snrArea = hasData
    ? `${snrPath} L ${xFor(data.length - 1).toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${padLeft} ${(padTop + plotH).toFixed(1)} Z`
    : '';

  const latest = data[data.length - 1];
  const inspected = hoverIdx !== null && data[hoverIdx] ? data[hoverIdx] : latest;

  const gridStroke = isDark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.09)';
  const textFill = isDark ? '#64748B' : '#475569';
  const snrColor = isDark ? '#22D3EE' : '#0E7490';
  const loadColor = isDark ? '#F59E0B' : '#B45309';

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!hasData) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const clamped = Math.max(padLeft, Math.min(padLeft + plotW, relX));
    const idx = Math.round(((clamped - padLeft) / plotW) * (data.length - 1));
    setHoverIdx(Math.max(0, Math.min(data.length - 1, idx)));
  };

  return (
    <section
      className="flex flex-col border border-[#DCE3EC] dark:border-[#1E293B] bg-white dark:bg-[#0F1622]"
      aria-label="Evolución de SNR y carga de tráfico"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE3EC] dark:border-[#1E293B] px-4 py-2.5">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
          SNR y ocupación del canal (60 s)
        </h3>
        <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
          <span className="text-cyan-700 dark:text-cyan-300">
            — SNR {inspected ? `${inspected.snrDb.toFixed(1)} dB` : '—'}
          </span>
          <span className="text-amber-700 dark:text-amber-300">
            -- Tráfico {inspected ? `${inspected.trafficLoad}%` : '—'}
          </span>
        </div>
      </div>

      <div className="bg-[#F8FAFC] dark:bg-[#070B11] px-2 pt-2 pb-1">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-[156px] overflow-visible cursor-crosshair"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
          role="img"
          aria-label="Gráfico de evolución de SNR en decibelios y ocupación de tráfico TDMA"
        >
          {[0, 0.33, 0.66, 1].map((frac, idx) => {
            const y = padTop + frac * plotH;
            const snrVal = Math.round(40 * (1 - frac));
            const loadVal = Math.round(100 * (1 - frac));
            return (
              <g key={idx}>
                <line x1={padLeft} y1={y} x2={padLeft + plotW} y2={y} stroke={gridStroke} strokeWidth="1" />
                <text x={padLeft - 6} y={y + 3} fill={textFill} fontSize="10" textAnchor="end" fontFamily="IBM Plex Mono, monospace">
                  {snrVal}
                </text>
                <text x={padLeft + plotW + 6} y={y + 3} fill={textFill} fontSize="10" textAnchor="start" fontFamily="IBM Plex Mono, monospace">
                  {loadVal}%
                </text>
              </g>
            );
          })}

          {hasData ? (
            <>
              <path d={snrArea} fill={isDark ? 'rgba(6, 182, 212, 0.12)' : 'rgba(14, 116, 144, 0.10)'} />
              <path d={loadPath} fill="none" stroke={loadColor} strokeWidth="1.5" strokeDasharray="4 3" />
              <path d={snrPath} fill="none" stroke={snrColor} strokeWidth="1.8" />
            </>
          ) : (
            <text
              x={padLeft + plotW / 2}
              y={padTop + plotH / 2}
              fill={textFill}
              fontSize="12"
              textAnchor="middle"
              fontFamily="IBM Plex Sans, sans-serif"
            >
              Esperando mediciones reales desde la fuente RTL-SDR
            </text>
          )}

          {hoverIdx !== null && data[hoverIdx] && (
            <g>
              <line
                x1={xFor(hoverIdx)}
                y1={padTop}
                x2={xFor(hoverIdx)}
                y2={padTop + plotH}
                stroke={isDark ? 'rgba(226,232,240,0.4)' : 'rgba(15,23,42,0.35)'}
                strokeDasharray="3 3"
              />
              <circle cx={xFor(hoverIdx)} cy={ySnr(data[hoverIdx].snrDb)} r="3.5" fill={snrColor} stroke={isDark ? '#070B11' : '#FFFFFF'} strokeWidth="1.5" />
              <circle cx={xFor(hoverIdx)} cy={yLoad(data[hoverIdx].trafficLoad)} r="3.5" fill={loadColor} stroke={isDark ? '#070B11' : '#FFFFFF'} strokeWidth="1.5" />
            </g>
          )}

          <text x={padLeft} y={height - 6} fill={textFill} fontSize="10" fontFamily="IBM Plex Mono, monospace">
            -60 s
          </text>
          <text x={padLeft + plotW / 2} y={height - 6} fill={textFill} fontSize="10" textAnchor="middle" fontFamily="IBM Plex Mono, monospace">
            -30 s
          </text>
          <text x={padLeft + plotW} y={height - 6} fill={textFill} fontSize="10" textAnchor="end" fontFamily="IBM Plex Mono, monospace">
            Ahora
          </text>
        </svg>
      </div>
    </section>
  );
};
