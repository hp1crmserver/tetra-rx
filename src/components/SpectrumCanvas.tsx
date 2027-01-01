import React, {useEffect, useRef, useState} from 'react';
import {TetraPreset} from '../types/tetra';

interface SpectrumCanvasProps {
  centerFreqMHz: number;
  spanMHz: number;
  spectrumData: Float32Array;
  squelchDbm: number;
  locked: boolean;
  connected: boolean;
  isDark: boolean;
  memories: TetraPreset[];
  onTuneFrequency: (freqMHz: number) => void;
  onChangeSpan: (spanMHz: number) => void;
  bandwidthKhz: number;
}

const SPAN_OPTIONS = [
  {label: '250 kHz', value: 0.25},
  {label: '500 kHz', value: 0.5},
  {label: '1 MHz', value: 1.0},
  {label: '2 MHz', value: 2.0},
];

function dbmToRgb(dbm: number, isDark: boolean): [number, number, number] {
  const min = -116;
  const max = -52;
  const t = Math.max(0, Math.min(1, (dbm - min) / (max - min)));

  if (!isDark) {
    if (t < 0.28) {
      const u = t / 0.28;
      return [Math.round(241 - u * 44), Math.round(245 - u * 23), Math.round(249 - u * 8)];
    }
    if (t < 0.58) {
      const u = (t - 0.28) / 0.3;
      return [Math.round(197 - u * 183), Math.round(222 - u * 106), Math.round(241 - u * 97)];
    }
    if (t < 0.82) {
      const u = (t - 0.58) / 0.24;
      return [Math.round(14 + u * 203), Math.round(116 + u * 3), Math.round(144 - u * 138)];
    }
    const u = (t - 0.82) / 0.18;
    return [Math.round(217 + u * 3), Math.round(119 - u * 81), Math.round(6 + u * 32)];
  }

  if (t < 0.25) {
    const u = t / 0.25;
    return [Math.round(6 + u * 8), Math.round(12 + u * 26), Math.round(24 + u * 58)];
  }
  if (t < 0.52) {
    const u = (t - 0.25) / 0.27;
    return [Math.round(14 - u * 8), Math.round(38 + u * 116), Math.round(82 + u * 124)];
  }
  if (t < 0.78) {
    const u = (t - 0.52) / 0.26;
    return [Math.round(6 + u * 239), Math.round(154 + u * 46), Math.round(206 - u * 172)];
  }
  const u = (t - 0.78) / 0.22;
  return [Math.round(245 - u * 6), Math.round(200 - u * 132), Math.round(34 + u * 24)];
}

export const SpectrumCanvas: React.FC<SpectrumCanvasProps> = ({
  centerFreqMHz,
  spanMHz,
  spectrumData,
  squelchDbm,
  locked,
  connected,
  isDark,
  memories,
  onTuneFrequency,
  onChangeSpan,
  bandwidthKhz,
}) => {
  const specCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const wfCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const peakHoldRef = useRef<Float32Array | null>(null);
  const [showPeakHold, setShowPeakHold] = useState(true);
  const [hoverInfo, setHoverInfo] = useState<{
    x: number;
    y: number;
    freqMHz: number;
    powerDbm: number;
  } | null>(null);

  useEffect(() => {
    peakHoldRef.current = null;
  }, [centerFreqMHz, spanMHz, connected]);

  // Clear waterfall cleanly when theme or connection changes
  useEffect(() => {
    const wfCanvas = wfCanvasRef.current;
    if (!wfCanvas) return;
    const wfCtx = wfCanvas.getContext('2d');
    if (wfCtx) {
      wfCtx.fillStyle = isDark ? '#070B11' : '#F8FAFC';
      wfCtx.fillRect(0, 0, wfCanvas.width, wfCanvas.height);
    }
  }, [isDark, connected]);

  useEffect(() => {
    const specCanvas = specCanvasRef.current;
    const wfCanvas = wfCanvasRef.current;
    if (!specCanvas || !wfCanvas) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const specRect = specCanvas.getBoundingClientRect();
    const wfRect = wfCanvas.getBoundingClientRect();
    if (specRect.width < 10 || specRect.height < 10) return;

    const targetSpecW = Math.round(specRect.width * dpr);
    const targetSpecH = Math.round(specRect.height * dpr);
    if (specCanvas.width !== targetSpecW || specCanvas.height !== targetSpecH) {
      specCanvas.width = targetSpecW;
      specCanvas.height = targetSpecH;
    }

    const targetWfW = Math.round(wfRect.width * dpr);
    const targetWfH = Math.round(wfRect.height * dpr);
    if (wfCanvas.width !== targetWfW || wfCanvas.height !== targetWfH) {
      wfCanvas.width = targetWfW;
      wfCanvas.height = targetWfH;
      const wfInitCtx = wfCanvas.getContext('2d');
      if (wfInitCtx) {
        wfInitCtx.fillStyle = isDark ? '#070B11' : '#F8FAFC';
        wfInitCtx.fillRect(0, 0, targetWfW, targetWfH);
      }
    }

    const ctx = specCanvas.getContext('2d');
    if (!ctx) return;

    const bg = isDark ? '#070B11' : '#F8FAFC';
    const gridColor = isDark ? 'rgba(148, 163, 184, 0.11)' : 'rgba(15, 23, 42, 0.08)';
    const labelColor = isDark ? '#64748B' : '#475569';
    const centerColor = isDark ? '#22D3EE' : '#0E7490';
    const borderColor = isDark ? '#1E293B' : '#CBD5E1';

    const w = targetSpecW;
    const h = targetSpecH;
    const padLeft = 48 * dpr;
    const padRight = 14 * dpr;
    const padTop = 18 * dpr;
    const padBottom = 24 * dpr;
    const plotW = w - padLeft - padRight;
    const plotH = h - padTop - padBottom;

    const minDbm = -120;
    const maxDbm = -45;
    const dbmToY = (dbm: number) =>
      padTop + plotH - ((Math.max(minDbm, Math.min(maxDbm, dbm)) - minDbm) / (maxDbm - minDbm)) * plotH;

    if (connected) {
      if (!peakHoldRef.current || peakHoldRef.current.length !== spectrumData.length) {
        peakHoldRef.current = new Float32Array(spectrumData);
      } else {
        for (let i = 0; i < spectrumData.length; i++) {
          if (spectrumData[i] > peakHoldRef.current[i]) {
            peakHoldRef.current[i] = spectrumData[i];
          } else {
            peakHoldRef.current[i] -= 0.08;
          }
        }
      }
    }

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Horizontal grid (dBm)
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1 * dpr;
    ctx.font = `${10 * dpr}px "IBM Plex Mono", monospace`;
    ctx.fillStyle = labelColor;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    for (let db = -110; db <= -50; db += 15) {
      const y = Math.round(dbmToY(db)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(w - padRight, y);
      ctx.stroke();
      ctx.fillText(`${db}`, padLeft - 8 * dpr, y);
    }

    // Vertical grid (frequency)
    const startFreq = centerFreqMHz - spanMHz / 2;
    const endFreq = centerFreqMHz + spanMHz / 2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const divisions = 8;
    for (let i = 0; i <= divisions; i++) {
      const frac = i / divisions;
      const x = Math.round(padLeft + frac * plotW) + 0.5;
      const freq = startFreq + frac * spanMHz;
      ctx.strokeStyle =
        i === divisions / 2
          ? isDark
            ? 'rgba(6, 182, 212, 0.35)'
            : 'rgba(14, 116, 144, 0.38)'
          : gridColor;
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, padTop + plotH);
      ctx.stroke();

      ctx.fillStyle = i === divisions / 2 ? centerColor : labelColor;
      ctx.fillText(`${freq.toFixed(3)}`, x, padTop + plotH + 6 * dpr);
    }

    // Channel passband highlight
    const chHalfPx = Math.max(2 * dpr, ((bandwidthKhz / 2000) / spanMHz) * plotW);
    const centerX = padLeft + plotW / 2;
    ctx.fillStyle = locked
      ? isDark
        ? 'rgba(6, 182, 212, 0.11)'
        : 'rgba(14, 116, 144, 0.12)'
      : isDark
        ? 'rgba(245, 158, 11, 0.06)'
        : 'rgba(217, 119, 6, 0.07)';
    ctx.fillRect(centerX - chHalfPx, padTop, chHalfPx * 2, plotH);

    // Squelch line
    const sqY = Math.round(dbmToY(squelchDbm)) + 0.5;
    ctx.save();
    ctx.setLineDash([4 * dpr, 4 * dpr]);
    ctx.strokeStyle = isDark ? 'rgba(245, 158, 11, 0.7)' : 'rgba(180, 83, 9, 0.7)';
    ctx.lineWidth = 1.1 * dpr;
    ctx.beginPath();
    ctx.moveTo(padLeft, sqY);
    ctx.lineTo(w - padRight, sqY);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = isDark ? '#F59E0B' : '#B45309';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`SQL ${squelchDbm.toFixed(0)} dBm`, padLeft + 6 * dpr, sqY - 3 * dpr);

    // Memory labels inside visible span
    for (const mem of memories) {
      if (mem.frequencyMHz >= startFreq && mem.frequencyMHz <= endFreq) {
        const cx = padLeft + ((mem.frequencyMHz - startFreq) / spanMHz) * plotW;
        ctx.fillStyle = isDark ? 'rgba(148, 163, 184, 0.75)' : 'rgba(51, 65, 85, 0.8)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.font = `${9.5 * dpr}px "IBM Plex Sans", sans-serif`;
        ctx.fillText(mem.label, cx, padTop + 3 * dpr);
      }
    }

    if (connected) {
      // Peak hold trace
      if (showPeakHold && peakHoldRef.current) {
        ctx.beginPath();
        ctx.strokeStyle = isDark ? 'rgba(245, 158, 11, 0.5)' : 'rgba(180, 83, 9, 0.45)';
        ctx.lineWidth = 1 * dpr;
        for (let i = 0; i < peakHoldRef.current.length; i++) {
          const x = padLeft + (i / (peakHoldRef.current.length - 1)) * plotW;
          const y = dbmToY(peakHoldRef.current[i]);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      // Spectrum gradient fill
      const grad = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
      grad.addColorStop(0, isDark ? 'rgba(6, 182, 212, 0.40)' : 'rgba(14, 116, 144, 0.25)');
      grad.addColorStop(1, isDark ? 'rgba(6, 182, 212, 0.01)' : 'rgba(14, 116, 144, 0.01)');

      ctx.beginPath();
      ctx.moveTo(padLeft, padTop + plotH);
      for (let i = 0; i < spectrumData.length; i++) {
        const x = padLeft + (i / (spectrumData.length - 1)) * plotW;
        const y = dbmToY(spectrumData[i]);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(padLeft + plotW, padTop + plotH);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      // Main live trace
      ctx.beginPath();
      ctx.strokeStyle = centerColor;
      ctx.lineWidth = 1.6 * dpr;
      for (let i = 0; i < spectrumData.length; i++) {
        const x = padLeft + (i / (spectrumData.length - 1)) * plotW;
        const y = dbmToY(spectrumData[i]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    } else {
      // Honest disconnected message inside canvas
      ctx.fillStyle = labelColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `${12 * dpr}px "IBM Plex Sans", sans-serif`;
      ctx.fillText(
        'Sin señal RF · Conecte un receptor RTL-SDR (WebUSB, rtl_tcp/WS, Audio I/Q o archivo .cu8)',
        padLeft + plotW / 2,
        padTop + plotH / 2
      );
    }

    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1 * dpr;
    ctx.strokeRect(padLeft, padTop, plotW, plotH);

    // Crosshair on hover
    if (hoverInfo) {
      const hx = hoverInfo.x * dpr;
      const hy = hoverInfo.y * dpr;
      if (hx >= padLeft && hx <= w - padRight && hy >= padTop && hy <= padTop + plotH) {
        ctx.save();
        ctx.strokeStyle = isDark ? 'rgba(226, 232, 240, 0.35)' : 'rgba(15, 23, 42, 0.3)';
        ctx.lineWidth = 1 * dpr;
        ctx.setLineDash([3 * dpr, 3 * dpr]);
        ctx.beginPath();
        ctx.moveTo(hx, padTop);
        ctx.lineTo(hx, padTop + plotH);
        ctx.moveTo(padLeft, hy);
        ctx.lineTo(w - padRight, hy);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Waterfall scrolling row when real frames arrive
    const wfCtx = wfCanvas.getContext('2d');
    if (wfCtx && connected && spectrumData.length > 4) {
      const wfW = wfCanvas.width;
      const wfH = wfCanvas.height;
      const rowHeight = Math.max(2, Math.round(2 * dpr));
      const wfPlotLeft = padLeft;
      const wfPlotRight = w - padRight;
      const wfPlotW = Math.floor(wfPlotRight - wfPlotLeft);

      if (wfW > 0 && wfH > rowHeight && wfPlotW >= 1) {
        wfCtx.drawImage(wfCanvas, 0, 0, wfW, wfH - rowHeight, 0, rowHeight, wfW, wfH - rowHeight);

        wfCtx.fillStyle = bg;
        wfCtx.fillRect(0, 0, wfPlotLeft, rowHeight);
        wfCtx.fillRect(wfPlotRight, 0, wfW - wfPlotRight, rowHeight);

        const rowImg = wfCtx.createImageData(wfPlotW, rowHeight);
        const pw = rowImg.width;
        for (let px = 0; px < pw; px++) {
          const binIdx = Math.min(
            spectrumData.length - 1,
            Math.floor((px / Math.max(1, pw - 1)) * (spectrumData.length - 1))
          );
          const [r, g, b] = dbmToRgb(spectrumData[binIdx], isDark);
          for (let py = 0; py < rowHeight; py++) {
            const offset = (py * pw + px) * 4;
            rowImg.data[offset] = r;
            rowImg.data[offset + 1] = g;
            rowImg.data[offset + 2] = b;
            rowImg.data[offset + 3] = 255;
          }
        }
        wfCtx.putImageData(rowImg, Math.floor(wfPlotLeft), 0);
        wfCtx.fillStyle = isDark ? 'rgba(34, 211, 238, 0.25)' : 'rgba(14, 116, 144, 0.25)';
        wfCtx.fillRect(Math.round(centerX), 0, 1 * dpr, rowHeight);
      }
    }
  }, [spectrumData, centerFreqMHz, spanMHz, squelchDbm, locked, connected, isDark, memories, showPeakHold, hoverInfo, bandwidthKhz]);

  const handlePointerMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const padLeft = 48;
    const padRight = 14;
    const plotW = rect.width - padLeft - padRight;
    if (x < padLeft || x > rect.width - padRight) {
      setHoverInfo(null);
      return;
    }
    const frac = (x - padLeft) / plotW;
    const freqMHz = centerFreqMHz - spanMHz / 2 + frac * spanMHz;
    const binIdx = Math.max(0, Math.min(spectrumData.length - 1, Math.round(frac * (spectrumData.length - 1))));
    const powerDbm = spectrumData[binIdx];
    setHoverInfo({x, y, freqMHz, powerDbm});
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const padLeft = 48;
    const padRight = 14;
    const plotW = rect.width - padLeft - padRight;
    if (x < padLeft || x > rect.width - padRight) return;
    const frac = (x - padLeft) / plotW;
    let clickedFreq = centerFreqMHz - spanMHz / 2 + frac * spanMHz;
    clickedFreq = Math.round(clickedFreq / 0.0125) * 0.0125;
    onTuneFrequency(clickedFreq);
  };

  return (
    <section
      className="flex flex-col border border-[#DCE3EC] dark:border-[#1E293B] bg-white dark:bg-[#0F1622]"
      aria-label="Analizador de espectro RF y cascada"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE3EC] dark:border-[#1E293B] px-4 py-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
            Espectro RF y cascada
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap hidden sm:inline">
            {centerFreqMHz.toFixed(4)} MHz · Span {(spanMHz * 1000).toFixed(0)} kHz · Filtro {bandwidthKhz} kHz
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center bg-slate-100 dark:bg-[#080C12] p-0.5 border border-[#DCE3EC] dark:border-[#1E293B]" role="group" aria-label="Ancho de banda del espectro">
            {SPAN_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onChangeSpan(opt.value)}
                className={`px-2.5 py-1 text-xs font-mono tabular-nums whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  Math.abs(spanMHz - opt.value) < 0.001
                    ? 'bg-white dark:bg-cyan-500/20 text-cyan-800 dark:text-cyan-300 border border-slate-300 dark:border-transparent'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setShowPeakHold((v) => !v)}
            className={`px-2.5 py-1 text-xs border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              showPeakHold
                ? 'border-amber-500/50 bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300'
                : 'border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#080C12] text-slate-600 dark:text-slate-400'
            }`}
          >
            Retención pico
          </button>
        </div>
      </div>

      <div className="relative bg-[#F8FAFC] dark:bg-[#070B11]">
        <canvas
          ref={specCanvasRef}
          onMouseMove={handlePointerMove}
          onMouseLeave={() => setHoverInfo(null)}
          onClick={handleCanvasClick}
          className="block w-full h-[220px] cursor-crosshair"
        />
        {hoverInfo && (
          <div className="pointer-events-none absolute right-4 top-2.5 border border-slate-300 dark:border-[#334155] bg-white/95 dark:bg-[#080C12]/95 px-2.5 py-1 font-mono text-xs tabular-nums text-slate-900 dark:text-slate-200">
            <span>{hoverInfo.freqMHz.toFixed(4)} MHz</span>
            <span className="mx-2 text-slate-400 dark:text-slate-600">·</span>
            <span className="text-cyan-700 dark:text-cyan-300">
              {connected ? `${hoverInfo.powerDbm.toFixed(1)} dBm` : '—'}
            </span>
          </div>
        )}
      </div>

      <div className="relative border-t border-[#DCE3EC] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#070B11]">
        <canvas
          ref={wfCanvasRef}
          onClick={handleCanvasClick}
          className="block w-full h-[140px] cursor-crosshair"
        />
        <div className="flex items-center justify-between border-t border-[#DCE3EC] dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B111A] px-4 py-1.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
          <span>Escala térmica (dBm)</span>
          <div className="flex items-center gap-2">
            <span>-116</span>
            <div
              className="h-2 w-28 sm:w-40 border border-slate-300/60 dark:border-transparent"
              style={{
                background: isDark
                  ? 'linear-gradient(90deg, rgb(6,12,24) 0%, rgb(14,38,82) 25%, rgb(6,154,206) 52%, rgb(245,200,34) 78%, rgb(239,68,68) 100%)'
                  : 'linear-gradient(90deg, rgb(241,245,249) 0%, rgb(197,222,241) 28%, rgb(14,116,144) 58%, rgb(217,119,6) 82%, rgb(220,38,38) 100%)',
              }}
            />
            <span>-52</span>
          </div>
        </div>
      </div>
    </section>
  );
};
