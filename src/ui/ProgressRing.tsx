// A circular progress ring with the percentage, for work that runs a few seconds
// (compiling a resume). pdfLaTeX reports no progress of its own, so the number is an
// estimate from how long the last compile took: it climbs quickly, slows near the
// end, never passes 95% while the work runs, and jumps to 100% when it is done.
import { useEffect, useRef, useState } from "react";

/** 0-100 while `active`; 100 for a moment after it ends; 0 when idle. */
export function useEstimatedProgress(active: boolean, expectedMs: number): number {
  const [pct, setPct] = useState(0);
  const started = useRef(0);
  useEffect(() => {
    if (active) {
      started.current = performance.now();
      setPct(0);
      const id = window.setInterval(() => {
        const t = (performance.now() - started.current) / Math.max(800, expectedMs);
        // 1 - e^(-2t): about 82% at the expected time, then it creeps.
        setPct(Math.min(95, Math.round(95 * (1 - Math.exp(-2 * t)))));
      }, 120);
      return () => window.clearInterval(id);
    }
    if (started.current) {
      started.current = 0;
      setPct(100);
      const id = window.setTimeout(() => setPct(0), 700);
      return () => window.clearTimeout(id);
    }
  }, [active, expectedMs]);
  return pct;
}

export function ProgressRing({ value, size = 18, stroke, showLabel = false, className = "" }: {
  value: number; size?: number; stroke?: number; showLabel?: boolean; className?: string;
}) {
  const w = stroke ?? Math.max(2, size / 9);
  const r = (size - w) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  return (
    <span
      className={`pring ${className}`}
      style={{ width: size, height: size }}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={v}
      aria-label={`${v}%`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle className="pring-track" cx={size / 2} cy={size / 2} r={r} strokeWidth={w} fill="none" />
        <circle
          className="pring-bar"
          cx={size / 2} cy={size / 2} r={r} strokeWidth={w} fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v / 100)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      {showLabel && <span className="pring-label" style={{ fontSize: Math.max(10, size * 0.24) }}>{v}%</span>}
    </span>
  );
}
