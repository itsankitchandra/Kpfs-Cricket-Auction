import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Maximize2,
  Move,
  RotateCw,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

interface ImageCropModalProps {
  open: boolean;
  imageSrc: string | null;
  onCancel: () => void;
  onConfirm: (croppedDataUrl: string) => void;
  outputSize?: number;
  title?: string;
  subtitle?: string;
  transparent?: boolean;
  fitMode?: 'cover' | 'contain';
}

const VIEWPORT_SIZE = 280;

export const ImageCropModal: React.FC<ImageCropModalProps> = ({
  open,
  imageSrc,
  onCancel,
  onConfirm,
  outputSize = 280,
  title = 'Crop & Align Profile Photo',
  subtitle = 'Drag to align face inside the circle, zoom or rotate, then confirm.',
  transparent = false,
  fitMode = 'cover',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);
  // A logo has to stay visible edge to edge; a portrait fills the frame.
  const defaultZoom = fitMode === 'contain' ? 1 : 1.1;
  const [zoom, setZoom] = useState(defaultZoom);
  const [rotation, setRotation] = useState(0); // 0, 90, 180, 270
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);

  const dragStartRef = useRef<{ px: number; py: number; ox: number; oy: number }>({
    px: 0,
    py: 0,
    ox: 0,
    oy: 0,
  });

  // Reset controls whenever a fresh image opens
  useEffect(() => {
    if (!open || !imageSrc) {
      setImgLoaded(false);
      setImgError(false);
      return;
    }
    setImgLoaded(false);
    setImgError(false);
    setZoom(defaultZoom);
    setRotation(0);
    setOffset({ x: 0, y: 0 });

    const img = new Image();
    if (/^https?:/i.test(imageSrc)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      imgRef.current = img;
      setImgError(false);
      setImgLoaded(true);
    };
    img.onerror = () => {
      imgRef.current = null;
      setImgLoaded(false);
      setImgError(true);
    };
    img.src = imageSrc;
  }, [open, imageSrc, defaultZoom]);

  const drawCrop = useCallback(
    (targetCanvas: HTMLCanvasElement, targetSize: number, withGuide = false) => {
      const ctx = targetCanvas.getContext('2d');
      const img = imgRef.current;
      if (!ctx || !img) return;

      targetCanvas.width = targetSize;
      targetCanvas.height = targetSize;

      if (transparent) {
        ctx.clearRect(0, 0, targetSize, targetSize);
      } else {
        ctx.fillStyle = '#090F1E';
        ctx.fillRect(0, 0, targetSize, targetSize);
      }

      const scaleFactor = targetSize / VIEWPORT_SIZE;
      const rad = (rotation * Math.PI) / 180;
      const rotatedSide = rotation % 180 !== 0;
      const naturalW = rotatedSide ? img.height : img.width;
      const naturalH = rotatedSide ? img.width : img.height;

      const baseScale =
        fitMode === 'contain'
          ? Math.min(targetSize / naturalW, targetSize / naturalH)
          : Math.max(targetSize / naturalW, targetSize / naturalH);
      const finalScale = baseScale * zoom;

      ctx.save();
      ctx.translate(
        targetSize / 2 + offset.x * scaleFactor,
        targetSize / 2 + offset.y * scaleFactor
      );
      ctx.rotate(rad);
      ctx.drawImage(
        img,
        (-img.width * finalScale) / 2,
        (-img.height * finalScale) / 2,
        img.width * finalScale,
        img.height * finalScale
      );
      ctx.restore();

      if (withGuide) {
        // Soft circular avatar guide + rule-of-thirds alignment grid
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.lineWidth = 1;
        for (const frac of [1 / 3, 2 / 3]) {
          const p = targetSize * frac;
          ctx.beginPath();
          ctx.moveTo(p, 0);
          ctx.lineTo(p, targetSize);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(0, p);
          ctx.lineTo(targetSize, p);
          ctx.stroke();
        }

        // Circular highlight guide matching PlayerAvatar look
        if (!transparent) {
          ctx.strokeStyle = 'rgba(13, 192, 232, 0.85)';
          ctx.lineWidth = 2;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.arc(targetSize / 2, targetSize / 2, targetSize / 2 - 4, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }
    },
    [zoom, rotation, offset, transparent, fitMode]
  );

  useEffect(() => {
    if (!open || !imgLoaded || !canvasRef.current) return;
    drawCrop(canvasRef.current, VIEWPORT_SIZE, true);
  }, [open, imgLoaded, drawCrop]);

  if (!open || !imageSrc) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!imgLoaded) return;
    setDragging(true);
    dragStartRef.current = {
      px: e.clientX,
      py: e.clientY,
      ox: offset.x,
      oy: offset.y,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragging) return;
    const dx = e.clientX - dragStartRef.current.px;
    const dy = e.clientY - dragStartRef.current.py;
    setOffset({
      x: Math.max(-240, Math.min(240, dragStartRef.current.ox + dx)),
      y: Math.max(-240, Math.min(240, dragStartRef.current.oy + dy)),
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragging) return;
    setDragging(false);
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.1 : -0.1;
    setZoom((z) => Number(Math.max(0.7, Math.min(3.2, z + delta)).toFixed(2)));
  };

  const handleConfirm = () => {
    if (!imgRef.current) return;
    const exportCanvas = document.createElement('canvas');
    drawCrop(exportCanvas, outputSize, false);
    const dataUrl = transparent
      ? exportCanvas.toDataURL('image/webp', 0.85)
      : exportCanvas.toDataURL('image/jpeg', 0.78);
    onConfirm(dataUrl);
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/80 p-3 sm:p-4 backdrop-blur-md">
      <div
        data-keep-dark="true"
        className="w-full max-w-md max-h-[90vh] flex flex-col overflow-hidden rounded-3xl border border-white/15 bg-[#0B1222] p-5 sm:p-6 shadow-2xl space-y-4 text-white"
      >
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div>
            <h3 className="font-geo text-lg font-extrabold uppercase text-white">
              {title}
            </h3>
            <p className="text-[11px] text-slate-400">
              {subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-col items-center space-y-3">
          <div className="relative overflow-hidden rounded-2xl border-2 border-[#0DC0E8]/50 bg-slate-950 shadow-inner">
            <canvas
              ref={canvasRef}
              width={VIEWPORT_SIZE}
              height={VIEWPORT_SIZE}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onWheel={handleWheel}
              style={{ touchAction: 'none', width: VIEWPORT_SIZE, height: VIEWPORT_SIZE }}
              className={dragging ? 'cursor-grabbing' : 'cursor-grab'}
            />
            {!imgLoaded && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/92 p-4 text-center text-xs text-slate-300">
                {imgError ? (
                  <>
                    <span className="font-bold text-rose-300">
                      Couldn&apos;t load this photo format.
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Please select a standard JPG, PNG, or WebP photo.
                    </span>
                  </>
                ) : (
                  'Loading image...'
                )}
              </div>
            )}
          </div>

          <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
            <Move className="h-3.5 w-3.5 text-[#0DC0E8]" />
            Drag image to center • Scroll or use slider to zoom
          </div>
        </div>

        {/* Zoom & Alignment Controls */}
        <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setZoom((z) => Number(Math.max(0.7, z - 0.15).toFixed(2)))}
              className="rounded-lg border border-white/15 bg-white/5 p-1.5 text-slate-300 hover:text-white"
              title="Zoom Out"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <input
              type="range"
              min={0.7}
              max={3.2}
              step={0.05}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="flex-1 accent-[#0DC0E8]"
            />
            <button
              type="button"
              onClick={() => setZoom((z) => Number(Math.min(3.2, z + 0.15).toFixed(2)))}
              className="rounded-lg border border-white/15 bg-white/5 p-1.5 text-slate-300 hover:text-white"
              title="Zoom In"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            <span className="w-11 text-right font-mono text-xs font-bold text-[#0DC0E8] tabular-nums-strict">
              {zoom.toFixed(1)}×
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setRotation((r) => (r + 90) % 360)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-white/10"
              >
                <RotateCw className="h-3.5 w-3.5 text-[#0DC0E8]" />
                Rotate 90°
              </button>
              <button
                type="button"
                onClick={() => {
                  setOffset({ x: 0, y: 0 });
                  setZoom(defaultZoom);
                  setRotation(0);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-white/10"
              >
                <RotateCcw className="h-3.5 w-3.5 text-amber-300" />
                Reset
              </button>
            </div>

            <button
              type="button"
              onClick={() => setOffset({ x: 0, y: 0 })}
              className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold text-slate-300 hover:text-white"
            >
              <Maximize2 className="h-3.5 w-3.5 text-emerald-300" />
              Center
            </button>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-white/15 px-4 py-2.5 text-xs font-bold text-slate-300 hover:bg-white/5"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!imgLoaded}
            onClick={handleConfirm}
            className="inline-flex items-center gap-1.5 rounded-xl kpfs-gradient px-5 py-2.5 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110 disabled:opacity-45"
          >
            <Check className="h-4 w-4" />
            {fitMode === 'contain' ? 'Confirm & Set Logo' : 'Confirm & Set Photo'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
