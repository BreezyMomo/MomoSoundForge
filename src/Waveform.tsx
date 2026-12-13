import { useEffect, useRef } from "react";
import { useWorkbench } from "@momo/workbench/react";
export function Waveform({
  data,
  right,
  color,
  className = "",
  label,
  progress,
  startFrame = 0,
  endFrame = data?.length ?? 0,
}: {
  data?: Float32Array;
  right?: Float32Array;
  color?: string;
  className?: string;
  label: string;
  /** Mix overview only. Moving the playhead clips the cached fill without resampling. */
  progress?: number;
  startFrame?: number;
  endFrame?: number;
}) {
  const { appearance } = useWorkbench();
  const ref = useRef<HTMLCanvasElement>(null);
  const played = useRef<HTMLCanvasElement>(null);
  const overview = progress !== undefined;
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = () => {
      const { width, height } = canvas.getBoundingClientRect(),
        dpr = Math.min(devicePixelRatio || 1, 16384 / width);
      if (!width || !height) return;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      const past = played.current;
      if (past) {
        past.width = canvas.width;
        past.height = canvas.height;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const style = getComputedStyle(canvas);
      ctx.scale(dpr, dpr);
      ctx.strokeStyle = style.getPropertyValue("--line");
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, height / 2 + 0.5);
      ctx.lineTo(width, height / 2 + 0.5);
      ctx.stroke();
      ctx.globalAlpha = 1;
      if (!data?.length) return;
      ctx.beginPath();
      const lower = new Float32Array(Math.ceil(width));
      const upper = new Float32Array(lower.length);
      let peak = 0;
      for (let x = 0; x < width; x++) {
        let lo = 0,
          hi = 0;
        const span = Math.max(0, endFrame - startFrame);
        const start = Math.floor(startFrame + (x / width) * span),
          end = Math.max(
            start + 1,
            Math.floor(startFrame + ((x + 1) / width) * span),
          );
        for (let j = Math.max(0, start); j < Math.min(data.length, end, endFrame); j++) {
          lo = Math.min(lo, data[j], right?.[j] ?? 0);
          hi = Math.max(hi, data[j], right?.[j] ?? 0);
        }
        peak = Math.max(peak, hi, -lo);
        upper[x] = hi;
        lower[x] = lo;
      }
      // Fit the overview to the rendered stereo peak. Keep individual clips at
      // their original scale so their relative volumes remain comparable.
      const amplitude = height * .44 / (overview ? Math.max(.25, peak) : 1);
      for (let x = 0; x < upper.length; x++) {
        const top = height / 2 - upper[x] * amplitude;
        if (x === 0) ctx.moveTo(0, top);
        ctx.lineTo(x + 0.5, top);
      }
      for (let x = lower.length - 1; x >= 0; x--)
        ctx.lineTo(x + 0.5, height / 2 - lower[x] * amplitude);
      ctx.closePath();
      if (color) {
        ctx.fillStyle = color.startsWith("var(")
          ? style.getPropertyValue(color.slice(4, -1))
          : color;
      } else {
        const radius = Math.max(1, peak * amplitude),
          gradient = ctx.createLinearGradient(
            0, height / 2 - radius, 0, height / 2 + radius,
          ),
          edge = style.getPropertyValue("--wave-start").trim(),
          shoulder = style.getPropertyValue("--wave-mid").trim();
        gradient.addColorStop(0, edge);
        gradient.addColorStop(0.3, shoulder);
        gradient.addColorStop(0.5, style.getPropertyValue("--wave-end").trim());
        gradient.addColorStop(0.7, shoulder);
        gradient.addColorStop(1, edge);
        ctx.fillStyle = gradient;
      }
      ctx.fill();
      const overlay = past?.getContext("2d");
      if (overlay) {
        overlay.drawImage(canvas, 0, 0);
        overlay.globalCompositeOperation = "source-in";
        overlay.fillStyle = style.getPropertyValue("--wave-end").trim();
        overlay.fillRect(0, 0, canvas.width, canvas.height);
      }
    };
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    const unsubscribe = appearance.subscribe(draw);
    draw();
    return () => {
      observer.disconnect();
      unsubscribe();
    };
  }, [data, right, color, appearance, startFrame, endFrame, overview]);
  return (<>
    <canvas
      ref={ref}
      className={`waveform ${className}`}
      role="img"
      aria-label={label}
    />
    {progress !== undefined && <canvas ref={played} aria-hidden="true" className="waveform wave-played"
      style={{ clipPath: `inset(0 ${100 - 100 * progress}% 0 0)` }} />}
  </>);
}
