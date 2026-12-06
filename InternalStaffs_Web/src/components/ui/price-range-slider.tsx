"use client";

import { useCallback, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";

export interface PriceRangeSliderProps {
  min?: number;
  max: number;
  step?: number;
  value: [number, number];
  onChange: (next: [number, number]) => void;
  label?: string;
  className?: string;
}

const formatNumberVi = (n: number) => Math.round(n).toLocaleString("vi-VN");
const formatVndCompact = (n: number) => `${formatNumberVi(n)}đ`;

const parseDigits = (raw: string): number | null => {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return null;
  const parsed = Number(digits);
  return Number.isFinite(parsed) ? parsed : null;
};

export function PriceRangeSlider({
  min = 0,
  max,
  step = 10000,
  value,
  onChange,
  label = "Khoảng giá",
  className = "",
}: PriceRangeSliderProps) {
  const safeMax = Math.max(min + step, max);
  const span = Math.max(1, safeMax - min);
  const clampedMin = Math.max(min, Math.min(safeMax, value[0]));
  const clampedMax = Math.max(clampedMin, Math.min(safeMax, value[1]));

  const trackRef = useRef<HTMLDivElement>(null);
  const activeThumbRef = useRef<"min" | "max" | null>(null);
  const [draggingThumb, setDraggingThumb] = useState<"min" | "max" | null>(null);

  const [focusedField, setFocusedField] = useState<"min" | "max" | null>(null);
  const [minText, setMinText] = useState("");
  const [maxText, setMaxText] = useState("");
  const displayedMinText =
    focusedField === "min" ? minText : formatNumberVi(clampedMin);
  const displayedMaxText =
    focusedField === "max" ? maxText : formatNumberVi(clampedMax);

  const snapValue = useCallback(
    (raw: number) => {
      const snapped = min + Math.round((raw - min) / step) * step;
      return Math.max(min, Math.min(safeMax, snapped));
    },
    [min, safeMax, step]
  );

  const valueFromClientX = useCallback(
    (clientX: number) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return min;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return snapValue(min + ratio * span);
    },
    [min, span, snapValue]
  );

  const updateThumb = useCallback(
    (thumb: "min" | "max", nextVal: number) => {
      if (thumb === "min") {
        const nextMin = Math.max(min, Math.min(clampedMax, nextVal));
        if (nextMin !== clampedMin) onChange([nextMin, clampedMax]);
      } else {
        const nextMax = Math.min(safeMax, Math.max(clampedMin, nextVal));
        if (nextMax !== clampedMax) onChange([clampedMin, nextMax]);
      }
    },
    [min, safeMax, clampedMin, clampedMax, onChange]
  );

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const clickedVal = valueFromClientX(e.clientX);
    let chosen: "min" | "max";
    if (clampedMin === clampedMax) {
      chosen = clickedVal <= clampedMin ? "min" : "max";
    } else {
      chosen =
        Math.abs(clickedVal - clampedMin) <= Math.abs(clickedVal - clampedMax)
          ? "min"
          : "max";
    }
    activeThumbRef.current = chosen;
    setDraggingThumb(chosen);
    e.currentTarget.setPointerCapture(e.pointerId);
    updateThumb(chosen, clickedVal);
  };

  const handleThumbPointerDown = (
    thumb: "min" | "max",
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    e.stopPropagation();
    activeThumbRef.current = thumb;
    setDraggingThumb(thumb);
    trackRef.current?.setPointerCapture(e.pointerId);
  };

  const handleTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const active = activeThumbRef.current;
    if (!active) return;
    updateThumb(active, valueFromClientX(e.clientX));
  };

  const handleTrackPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activeThumbRef.current) return;
    activeThumbRef.current = null;
    setDraggingThumb(null);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore if capture already released
    }
  };

  const handleKeyDown = (
    thumb: "min" | "max",
    e: React.KeyboardEvent<HTMLDivElement>
  ) => {
    const cur = thumb === "min" ? clampedMin : clampedMax;
    const bigStep = step * 10;
    let next: number | null = null;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = cur - step;
    else if (e.key === "ArrowRight" || e.key === "ArrowUp") next = cur + step;
    else if (e.key === "PageDown") next = cur - bigStep;
    else if (e.key === "PageUp") next = cur + bigStep;
    else if (e.key === "Home") next = thumb === "min" ? min : clampedMin;
    else if (e.key === "End") next = thumb === "min" ? clampedMax : safeMax;
    if (next !== null) {
      e.preventDefault();
      updateThumb(thumb, next);
    }
  };

  const commitMinInput = () => {
    const parsed = parseDigits(minText);
    const nextMin =
      parsed === null ? min : Math.max(min, Math.min(clampedMax, parsed));
    setFocusedField(null);
    if (nextMin !== clampedMin) onChange([nextMin, clampedMax]);
  };

  const commitMaxInput = () => {
    const parsed = parseDigits(maxText);
    const nextMax =
      parsed === null
        ? safeMax
        : Math.min(safeMax, Math.max(clampedMin, parsed));
    setFocusedField(null);
    if (nextMax !== clampedMax) onChange([clampedMin, nextMax]);
  };

  const leftPct = ((clampedMin - min) / span) * 100;
  const rightPct = ((clampedMax - min) / span) * 100;
  const isFiltered = clampedMin > min || clampedMax < safeMax;

  // Prevent floating tooltips from colliding when thumbs are close
  const tooClose = rightPct - leftPct < 24;
  const midPct = (leftPct + rightPct) / 2;
  const minTooltipPct = tooClose
    ? Math.max(10, Math.min(76, midPct - 13))
    : Math.max(10, Math.min(90, leftPct));
  const maxTooltipPct = tooClose
    ? Math.min(90, Math.max(24, midPct + 13))
    : Math.max(10, Math.min(90, rightPct));
  const mergeTooltip = clampedMin === clampedMax;

  return (
    <div className={`space-y-2.5 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-foreground">{label}</span>
        {isFiltered && (
          <button
            type="button"
            onClick={() => onChange([min, safeMax])}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-accent-hover hover:underline"
          >
            <RotateCcw className="h-3 w-3" />
            Đặt lại giá
          </button>
        )}
      </div>

      {/* Floating tooltips + dual-thumb track */}
      <div className="pt-7 pb-1 select-none">
        <div
          ref={trackRef}
          onPointerDown={handleTrackPointerDown}
          onPointerMove={handleTrackPointerMove}
          onPointerUp={handleTrackPointerUp}
          onPointerCancel={handleTrackPointerUp}
          className="relative flex h-6 cursor-pointer items-center touch-none"
        >
          {/* Floating value pills above thumbs */}
          {mergeTooltip ? (
            <span
              style={{ left: `${Math.max(12, Math.min(88, leftPct))}%` }}
              className="pointer-events-none absolute -top-7 -translate-x-1/2 whitespace-nowrap rounded-md bg-primary px-2 py-0.5 font-mono text-[11px] font-semibold text-primary-foreground shadow-xs"
            >
              {formatVndCompact(clampedMin)}
            </span>
          ) : (
            <>
              <span
                style={{ left: `${minTooltipPct}%` }}
                className="pointer-events-none absolute -top-7 -translate-x-1/2 whitespace-nowrap rounded-md bg-primary px-2 py-0.5 font-mono text-[11px] font-semibold text-primary-foreground shadow-xs transition-[left] duration-75"
              >
                {formatVndCompact(clampedMin)}
              </span>
              <span
                style={{ left: `${maxTooltipPct}%` }}
                className="pointer-events-none absolute -top-7 -translate-x-1/2 whitespace-nowrap rounded-md bg-primary px-2 py-0.5 font-mono text-[11px] font-semibold text-primary-foreground shadow-xs transition-[left] duration-75"
              >
                {formatVndCompact(clampedMax)}
              </span>
            </>
          )}

          {/* Inactive track */}
          <div className="h-1.5 w-full rounded-full bg-border" />

          {/* Active fill */}
          <div
            style={{
              left: `${leftPct}%`,
              width: `${Math.max(0, rightPct - leftPct)}%`,
            }}
            className="pointer-events-none absolute h-1.5 rounded-full bg-accent-hover"
          />

          {/* Left thumb (Min) */}
          <div
            role="slider"
            tabIndex={0}
            aria-label="Giá tối thiểu"
            aria-valuemin={min}
            aria-valuemax={clampedMax}
            aria-valuenow={clampedMin}
            aria-valuetext={`${formatNumberVi(clampedMin)} đồng`}
            onKeyDown={(e) => handleKeyDown("min", e)}
            onPointerDown={(e) => handleThumbPointerDown("min", e)}
            style={{ left: `${leftPct}%`, zIndex: draggingThumb === "min" ? 20 : 10 }}
            className={`absolute flex h-8 w-8 -translate-x-1/2 items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
              draggingThumb === "min" ? "cursor-grabbing" : "cursor-grab"
            }`}
          >
            <span
              className={`h-5 w-5 rounded-full border-2 border-primary bg-surface shadow-md transition-transform ${
                draggingThumb === "min" ? "scale-110 ring-4 ring-accent/30" : "hover:scale-105"
              }`}
            />
          </div>

          {/* Right thumb (Max) */}
          <div
            role="slider"
            tabIndex={0}
            aria-label="Giá tối đa"
            aria-valuemin={clampedMin}
            aria-valuemax={safeMax}
            aria-valuenow={clampedMax}
            aria-valuetext={`${formatNumberVi(clampedMax)} đồng`}
            onKeyDown={(e) => handleKeyDown("max", e)}
            onPointerDown={(e) => handleThumbPointerDown("max", e)}
            style={{ left: `${rightPct}%`, zIndex: draggingThumb === "max" ? 20 : 11 }}
            className={`absolute flex h-8 w-8 -translate-x-1/2 items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
              draggingThumb === "max" ? "cursor-grabbing" : "cursor-grab"
            }`}
          >
            <span
              className={`h-5 w-5 rounded-full border-2 border-primary bg-surface shadow-md transition-transform ${
                draggingThumb === "max" ? "scale-110 ring-4 ring-accent/30" : "hover:scale-105"
              }`}
            />
          </div>
        </div>
      </div>

      {/* Two split VND input boxes with currency unit "đ" AFTER the number */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="flex items-stretch overflow-hidden rounded-lg border border-border bg-surface focus-within:border-primary focus-within:ring-1 focus-within:ring-primary/20">
          <input
            type="text"
            inputMode="numeric"
            aria-label="Giá tối thiểu (VNĐ)"
            placeholder="0"
            value={displayedMinText}
            onFocus={() => {
              setFocusedField("min");
              setMinText(String(clampedMin));
            }}
            onChange={(e) => {
              const raw = e.target.value.replace(/\D/g, "");
              setMinText(raw);
              const parsed = parseDigits(raw);
              if (parsed !== null && parsed >= min && parsed <= clampedMax) {
                onChange([parsed, clampedMax]);
              }
            }}
            onBlur={commitMinInput}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitMinInput();
              }
            }}
            className="min-w-0 flex-1 bg-transparent px-2.5 py-1.5 font-mono text-xs font-medium text-foreground outline-none sm:text-sm"
          />
          <span className="flex shrink-0 items-center justify-center border-l border-border bg-surface-muted/70 px-2.5 font-mono text-xs font-semibold text-muted-foreground select-none sm:text-sm">
            đ
          </span>
        </div>

        <div className="flex items-stretch overflow-hidden rounded-lg border border-border bg-surface focus-within:border-primary focus-within:ring-1 focus-within:ring-primary/20">
          <input
            type="text"
            inputMode="numeric"
            aria-label="Giá tối đa (VNĐ)"
            placeholder={formatNumberVi(safeMax)}
            value={displayedMaxText}
            onFocus={() => {
              setFocusedField("max");
              setMaxText(String(clampedMax));
            }}
            onChange={(e) => {
              const raw = e.target.value.replace(/\D/g, "");
              setMaxText(raw);
              const parsed = parseDigits(raw);
              if (parsed !== null && parsed >= clampedMin && parsed <= safeMax) {
                onChange([clampedMin, parsed]);
              }
            }}
            onBlur={commitMaxInput}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitMaxInput();
              }
            }}
            className="min-w-0 flex-1 bg-transparent px-2.5 py-1.5 font-mono text-xs font-medium text-foreground outline-none sm:text-sm"
          />
          <span className="flex shrink-0 items-center justify-center border-l border-border bg-surface-muted/70 px-2.5 font-mono text-xs font-semibold text-muted-foreground select-none sm:text-sm">
            đ
          </span>
        </div>
      </div>
    </div>
  );
}
