import React, { useEffect, useRef, useState } from 'react';
import { Download, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import type { BoundingBox, ShelfGap } from '../types/smartshelf';

export interface OverlayLayerVisibility {
  detectedProducts: boolean;
  lowConfidence: boolean;
  overlappingWarnings: boolean;
  emptyGaps: boolean;
  showLabels: boolean;
}

interface ShelfAnnotationCanvasProps {
  imageUrl: string;
  imageName: string;
  detections: BoundingBox[];
  gaps: ShelfGap[];
  mode?: 'annotated' | 'original' | 'synthetic-remove';
  removedIds?: string[];
  onToggleBoxRemoval?: (boxId: string) => void;
  visibility?: OverlayLayerVisibility;
  heightClass?: string;
  showControls?: boolean;
  testId?: string;
}

const DEFAULT_VISIBILITY: OverlayLayerVisibility = {
  detectedProducts: true,
  lowConfidence: true,
  overlappingWarnings: true,
  emptyGaps: true,
  showLabels: true,
};

const EMPTY_IDS: string[] = [];

export const ShelfAnnotationCanvas: React.FC<ShelfAnnotationCanvasProps> = ({
  imageUrl,
  imageName,
  detections,
  gaps,
  mode = 'annotated',
  removedIds = EMPTY_IDS,
  onToggleBoxRemoval,
  visibility = DEFAULT_VISIBILITY,
  heightClass = 'h-[420px]',
  showControls = true,
  testId,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const [imgSize, setImgSize] = useState<{ w: number; h: number }>({ w: 1280, h: 720 });
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    let active = true;
    setImgError(false);

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!active) return;
      const w = img.naturalWidth || 1280;
      const h = img.naturalHeight || 720;
      setImgSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));

      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      // For synthetic removal mode, inpaint removed product boxes with dark shelf backing
      if (removedIds.length > 0) {
        for (const box of detections) {
          if (!removedIds.includes(box.id)) continue;
          const bx = box.x1 * w;
          const by = box.y1 * h;
          const bw = (box.x2 - box.x1) * w;
          const bh = (box.y2 - box.y1) * h;

          const grad = ctx.createLinearGradient(bx, by, bx, by + bh);
          grad.addColorStop(0, '#1e293b');
          grad.addColorStop(0.5, '#283548');
          grad.addColorStop(1, '#1a2332');
          ctx.fillStyle = grad;
          ctx.fillRect(bx, by, bw, bh);

          ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([4, 4]);
          ctx.strokeRect(bx, by, bw, bh);
          ctx.setLineDash([]);
        }
      }

      if (mode === 'original') return;

      // Draw Empty Shelf Gaps first so product boxes remain sharp on top
      if (visibility.emptyGaps) {
        for (const gap of gaps) {
          const gx = gap.x1 * w;
          const gy = gap.y1 * h;
          const gw = (gap.x2 - gap.x1) * w;
          const gh = (gap.y2 - gap.y1) * h;

          const isCritical =
            gap.classification === 'Possible Out-of-Stock Location' ||
            gap.classification === 'Confirmed Out-of-Stock';
          const isWarn = gap.classification === 'Potential Empty Shelf Space';

          const strokeColor = isCritical ? '#DC2626' : isWarn ? '#D97706' : '#0284C7';
          const fillColor = isCritical
            ? 'rgba(220, 38, 38, 0.22)'
            : isWarn
              ? 'rgba(217, 119, 6, 0.20)'
              : 'rgba(2, 132, 199, 0.18)';

          ctx.fillStyle = fillColor;
          ctx.fillRect(gx, gy, gw, gh);

          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = Math.max(2.5, w * 0.0024);
          ctx.setLineDash([8, 5]);
          ctx.strokeRect(gx, gy, gw, gh);
          ctx.setLineDash([]);

          if (visibility.showLabels) {
            const tag = `GAP R${gap.rowIndex} · ~${gap.estimatedMissingUnits}u (${Math.round(gap.confidence * 100)}%)`;
            ctx.font = `600 ${Math.max(12, Math.round(w * 0.0105))}px "JetBrains Mono", monospace`;
            const textW = ctx.measureText(tag).width + 12;
            const tagY = Math.max(22, gy + 20);
            ctx.fillStyle = strokeColor;
            ctx.fillRect(gx, tagY - 18, Math.min(textW, Math.max(gw, 130)), 20);
            ctx.fillStyle = '#FFFFFF';
            ctx.fillText(tag, gx + 6, tagY - 4);
          }
        }
      }

      // Draw Product Bounding Boxes
      for (const box of detections) {
        if (removedIds.includes(box.id)) continue;

        const isLow = Boolean(box.isLowConfidence || box.confidence < 0.55);
        const isOverlap = Boolean(box.isOverlapping);

        if (isLow && !visibility.lowConfidence) continue;
        if (!isLow && !isOverlap && !visibility.detectedProducts) continue;
        if (isOverlap && !visibility.overlappingWarnings && !visibility.detectedProducts) continue;

        const bx = box.x1 * w;
        const by = box.y1 * h;
        const bw = (box.x2 - box.x1) * w;
        const bh = (box.y2 - box.y1) * h;

        let color = '#16A34A'; // Nominal detected product
        if (isLow) color = '#D97706'; // Low-confidence amber
        else if (isOverlap && visibility.overlappingWarnings) color = '#0284C7'; // Overlap warning cyan-blue

        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1.8, w * 0.0018);
        if (isLow) ctx.setLineDash([5, 3]);
        else if (isOverlap && visibility.overlappingWarnings) ctx.setLineDash([3, 3]);
        else ctx.setLineDash([]);

        ctx.strokeRect(bx, by, bw, bh);
        ctx.setLineDash([]);

        if (visibility.showLabels && bw > 28) {
          const confLabel = `${Math.round(box.confidence * 100)}%`;
          ctx.font = `500 ${Math.max(10, Math.round(w * 0.0085))}px "JetBrains Mono", monospace`;
          const tw = ctx.measureText(confLabel).width + 6;
          ctx.fillStyle = color;
          ctx.fillRect(bx, Math.max(0, by - 15), tw, 15);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(confLabel, bx + 3, Math.max(11, by - 4));
        }
      }
    };

    img.onerror = () => {
      if (active) setImgError(true);
    };
    img.src = imageUrl;

    return () => {
      active = false;
    };
  }, [imageUrl, detections, gaps, mode, removedIds, visibility]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (mode !== 'synthetic-remove' || !onToggleBoxRemoval || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;

    const hit = detections.find(
      (b) => nx >= b.x1 && nx <= b.x2 && ny >= b.y1 && ny <= b.y2
    );
    if (hit) {
      onToggleBoxRemoval(hit.id);
    }
  };

  const handleDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `annotated_${imageName.replace(/\s+/g, '_')}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  return (
    <div className="flex flex-col border border-slate-800 rounded-xl bg-slate-950 overflow-hidden">
      {showControls && (
        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-900 border-b border-slate-800 text-xs text-slate-300">
          <div className="flex items-center gap-2 truncate">
            <span className="font-medium text-white truncate">{imageName}</span>
            <span className="text-slate-500">·</span>
            <span className="font-mono tabular-nums text-slate-400">
              {imgSize.w}×{imgSize.h}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))))}
              aria-label="Zoom out"
              className="p-1.5 rounded hover:bg-slate-800 text-slate-300 transition-colors"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono tabular-nums px-1.5 text-slate-300">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
              aria-label="Zoom in"
              className="p-1.5 rounded hover:bg-slate-800 text-slate-300 transition-colors"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              aria-label="Reset zoom and pan"
              className="p-1.5 rounded hover:bg-slate-800 text-slate-300 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            {mode !== 'original' && (
              <button
                type="button"
                onClick={handleDownload}
                className="ml-1 inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white font-medium whitespace-nowrap shrink-0 transition-colors"
              >
                <Download className="w-3 h-3" />
                <span>PNG</span>
              </button>
            )}
          </div>
        </div>
      )}

      <div
        className={`relative ${heightClass} w-full overflow-hidden flex items-center justify-center bg-slate-950 select-none ${
          mode === 'synthetic-remove' ? 'cursor-crosshair' : zoom > 1 ? 'cursor-grab' : 'cursor-default'
        }`}
        onMouseDown={(e) => {
          if (zoom <= 1 || mode === 'synthetic-remove') return;
          setDragging(true);
          dragStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
        }}
        onMouseMove={(e) => {
          if (!dragging) return;
          setPan({
            x: dragStartRef.current.panX + (e.clientX - dragStartRef.current.x),
            y: dragStartRef.current.panY + (e.clientY - dragStartRef.current.y),
          });
        }}
        onMouseUp={() => setDragging(false)}
        onMouseLeave={() => setDragging(false)}
      >
        {imgError ? (
          <div className="text-center p-6 text-slate-400 text-sm">
            Unable to render shelf image preview. Verify image format or path.
          </div>
        ) : (
          <canvas
            ref={canvasRef}
            data-testid={testId}
            onClick={handleCanvasClick}
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: 'center center',
            }}
            className="max-w-full max-h-full object-contain transition-transform duration-75"
          />
        )}
      </div>
    </div>
  );
};
