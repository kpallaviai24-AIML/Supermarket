import React, { useEffect, useRef, useState } from 'react';
import { MoveHorizontal } from 'lucide-react';
import type { BoundingBox, ShelfGap } from '../types/smartshelf';
import type { OverlayLayerVisibility } from './ShelfAnnotationCanvas';

interface ShelfComparisonSliderProps {
  imageUrl: string;
  imageName: string;
  detections: BoundingBox[];
  gaps: ShelfGap[];
  visibility: OverlayLayerVisibility;
}

export const ShelfComparisonSlider: React.FC<ShelfComparisonSliderProps> = ({
  imageUrl,
  imageName,
  detections,
  gaps,
  visibility,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const annotatedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [splitPct, setSplitPct] = useState(50);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    let active = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!active || !annotatedCanvasRef.current) return;
      const w = img.naturalWidth || 1280;
      const h = img.naturalHeight || 720;
      const canvas = annotatedCanvasRef.current;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.drawImage(img, 0, 0, w, h);

      if (visibility.emptyGaps) {
        for (const gap of gaps) {
          const gx = gap.x1 * w;
          const gy = gap.y1 * h;
          const gw = (gap.x2 - gap.x1) * w;
          const gh = (gap.y2 - gap.y1) * h;
          const isCritical =
            gap.classification === 'Possible Out-of-Stock Location' ||
            gap.classification === 'Confirmed Out-of-Stock';
          const color = isCritical ? '#DC2626' : '#D97706';
          ctx.fillStyle = isCritical ? 'rgba(220,38,38,0.22)' : 'rgba(217,119,6,0.20)';
          ctx.fillRect(gx, gy, gw, gh);
          ctx.strokeStyle = color;
          ctx.lineWidth = Math.max(2.5, w * 0.0024);
          ctx.setLineDash([8, 5]);
          ctx.strokeRect(gx, gy, gw, gh);
          ctx.setLineDash([]);
        }
      }

      for (const box of detections) {
        const isLow = Boolean(box.isLowConfidence || box.confidence < 0.55);
        const isOverlap = Boolean(box.isOverlapping);
        if (isLow && !visibility.lowConfidence) continue;
        if (!isLow && !isOverlap && !visibility.detectedProducts) continue;

        const color = isLow ? '#D97706' : isOverlap && visibility.overlappingWarnings ? '#0284C7' : '#16A34A';
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1.8, w * 0.0018);
        ctx.strokeRect(box.x1 * w, box.y1 * h, (box.x2 - box.x1) * w, (box.y2 - box.y1) * h);
      }
    };
    img.src = imageUrl;
    return () => {
      active = false;
    };
  }, [imageUrl, detections, gaps, visibility]);

  const updateSplit = (clientX: number) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const pct = ((clientX - rect.left) / Math.max(1, rect.width)) * 100;
    setSplitPct(Math.max(5, Math.min(95, Math.round(pct))));
  };

  return (
    <div className="border border-slate-800 rounded-xl bg-slate-950 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 bg-slate-900 border-b border-slate-800 text-xs text-slate-300">
        <span>Original (Left) vs Annotated (Right) · {imageName}</span>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-slate-400">
            <span>Split</span>
            <input
              type="range"
              min={5}
              max={95}
              value={splitPct}
              onChange={(e) => setSplitPct(Number(e.target.value))}
              aria-label="Comparison split slider"
              className="w-24 accent-sky-500"
            />
            <span className="font-mono tabular-nums text-slate-200">{splitPct}%</span>
          </label>
        </div>
      </div>

      <div
        ref={containerRef}
        onMouseDown={(e) => {
          setDragging(true);
          updateSplit(e.clientX);
        }}
        onMouseMove={(e) => {
          if (dragging) updateSplit(e.clientX);
        }}
        onMouseUp={() => setDragging(false)}
        onMouseLeave={() => setDragging(false)}
        className="relative h-[440px] w-full select-none cursor-ew-resize overflow-hidden flex items-center justify-center bg-slate-950"
      >
        {/* Base Annotated Canvas */}
        <canvas
          ref={annotatedCanvasRef}
          className="w-full h-full object-contain pointer-events-none"
        />

        {/* Clipped Original Image on Left */}
        <div
          style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
          className="absolute inset-0 flex items-center justify-center pointer-events-none"
        >
          <img
            src={imageUrl}
            alt={imageName}
            referrerPolicy="no-referrer"
            className="w-full h-full object-contain"
          />
        </div>

        {/* Vertical Handle */}
        <div
          style={{ left: `${splitPct}%` }}
          className="absolute inset-y-0 w-0.5 bg-white/90 shadow-lg pointer-events-none"
        >
          <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-slate-900 border-2 border-white text-white flex items-center justify-center shadow-md">
            <MoveHorizontal className="w-4 h-4" />
          </div>
        </div>
      </div>
    </div>
  );
};
