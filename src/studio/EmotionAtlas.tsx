import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  Headphones,
  MousePointer2,
  Orbit,
  Volume2,
  VolumeX,
} from "lucide-react";
import { t } from "../i18n";
import {
  feelingName,
  feelings,
  type ReferenceClip,
  type View,
} from "./referenceClips";

const colors = [
  "#f0a875",
  "#b5a5c9",
  "#f29e93",
  "#caa0ed",
  "#71d8be",
  "#9d9cf4",
  "#65b6ef",
  "#e799bb",
  "#cba079",
  "#b4d57f",
  "#7e9cd6",
  "#d38ab8",
  "#edc368",
];
export const moodColor = (letter: string) => colors[letter.charCodeAt(0) - 65];
export const colorStyle = (letter: string) =>
  ({ "--mood-color": moodColor(letter) }) as CSSProperties;
export const clipNumber = (id: number) => "#" + String(id).padStart(4, "0");
const categories = feelings.slice(0, colors.length);
type Point = { x: number; y: number; letter: string; track: ReferenceClip };
const labelLetters = new Set(["A", "E", "F", "G", "K", "L", "M"]);
const hoverPreference = "momo.emotion-map.hover-preview";
const hoverDelay = 200;

// Contour lines connect places with similar numbers of nearby recordings.
function densityLines(points: Point[]) {
  const step = 15,
    cols = 62,
    rows = 39;
  const density = new Float32Array(cols * rows);
  for (const { x, y } of points) {
    const cx = Math.round(x / step),
      cy = Math.round(y / step);
    for (let j = Math.max(0, cy - 4); j <= Math.min(rows - 1, cy + 4); j++)
      for (let i = Math.max(0, cx - 4); i <= Math.min(cols - 1, cx + 4); i++) {
        const distance = (x - i * step) ** 2 + (y - j * step) ** 2;
        density[j * cols + i] += Math.exp(-distance / 1300);
      }
  }
  return [2, 5, 10, 18].map((level) => {
    const path: string[] = [];
    for (let j = 0; j < rows - 1; j++)
      for (let i = 0; i < cols - 1; i++) {
        const k = j * cols + i;
        const corners = [
          [i, j, density[k]],
          [i + 1, j, density[k + 1]],
          [i + 1, j + 1, density[k + cols + 1]],
          [i, j + 1, density[k + cols]],
        ];
        const crosses: string[] = [];
        corners.forEach(([x, y, d], index) => {
          const [u, v, e] = corners[(index + 1) % 4];
          if (d < level === e < level) return;
          const mix = (level - d) / (e - d);
          crosses.push(
            ((x + (u - x) * mix) * step).toFixed(1) +
              " " +
              ((y + (v - y) * mix) * step).toFixed(1),
          );
        });
        for (let n = 1; n < crosses.length; n += 2)
          path.push("M" + crosses[n - 1] + "L" + crosses[n]);
      }
    return path.join("");
  });
}
const Terrain = memo(function Terrain({ points }: { points: Point[] }) {
  const lines = useMemo(() => densityLines(points), [points]);
  return (
    <g className="sf-atlas-contours" aria-hidden="true">
      {lines.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </g>
  );
});
const Dots = memo(function Dots({
  points,
  selectedLetter,
}: {
  points: Point[];
  selectedLetter: string;
}) {
  return (
    <g>
      {points.map(({ track, x, y, letter }) => (
        <circle
          key={track.id}
          cx={x}
          cy={y}
          r={2.6}
          fill={moodColor(letter)}
          opacity={!selectedLetter || letter === selectedLetter ? 0.92 : 0.22}
        />
      ))}
    </g>
  );
});
export function EmotionAtlas({
  tracks,
  view,
  setView,
  active,
  label,
  filter,
  listen,
  stopHover,
  hoverNeedsClick,
}: {
  tracks: ReferenceClip[];
  view: View;
  setView: (view: View) => void;
  active: number;
  label: string;
  filter: (value: string) => void;
  listen: (track: ReferenceClip, mode?: "click" | "hover") => void;
  stopHover: () => void;
  hoverNeedsClick: boolean;
}) {
  const [hover, setHover] = useState<ReferenceClip>();
  const [hoverEnabled, setHoverEnabled] = useState(() => {
    try {
      return localStorage.getItem(hoverPreference) !== "off";
    } catch {
      return true;
    }
  });
  const timer = useRef<number | undefined>(undefined);
  const leave = useCallback(() => {
    window.clearTimeout(timer.current);
    setHover(undefined);
    stopHover();
  }, [stopHover]);
  useEffect(() => {
    if (
      !hover ||
      !hoverEnabled ||
      (hoverNeedsClick && !navigator.userActivation?.hasBeenActive)
    )
      return;
    timer.current = window.setTimeout(() => {
      if (!document.hidden) listen(hover, "hover");
    }, hoverDelay);
    return () => window.clearTimeout(timer.current);
  }, [hover, hoverEnabled, hoverNeedsClick, listen]);
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) leave();
    };
    window.addEventListener("blur", leave);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("blur", leave);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [leave]);
  function toggleHover() {
    leave();
    setHoverEnabled(!hoverEnabled);
    try {
      localStorage.setItem(hoverPreference, hoverEnabled ? "off" : "on");
    } catch {
      /* The preference still applies in this session. */
    }
  }
  const chart = useRef<SVGSVGElement>(null);
  const points = useMemo(
    () =>
      tracks.map((track) => {
        const { x, y, letter } = track.views[view];
        return { track, x: (x - 65) * 1.06, y: 24 + y * 0.83, letter };
      }),
    [tracks, view],
  );
  const anchors = useMemo(() => {
    const result: { key: string; letter: string; x: number; y: number }[] = [];
    categories.forEach(([key], index) => {
      const letter = String.fromCharCode(65 + index);
      if (!labelLetters.has(letter)) return;
      const group = points.filter((p) => p.letter === letter);
      if (!group.length) return;
      const median = (axis: "x" | "y") =>
        group.map((p) => p[axis]).sort((a, b) => a - b)[
          Math.floor(group.length / 2)
        ];
      result.push({ key, letter, x: median("x"), y: median("y") - 12 });
    });
    return result;
  }, [points]);
  const selection = points.find((p) => p.track.id === (hover?.id ?? active));
  const categoryIndex = categories.findIndex(([key]) => key === label);
  const selectedLetter =
    categoryIndex < 0 ? "" : String.fromCharCode(65 + categoryIndex);
  function nearest(clientX: number, clientY: number) {
    const matrix = chart.current?.getScreenCTM();
    if (!matrix) return;
    const cursor = new DOMPoint(clientX, clientY).matrixTransform(
      matrix.inverse(),
    );
    let found: Point | undefined,
      best = (15 / matrix.a) ** 2;
    for (const point of points) {
      const distance = (cursor.x - point.x) ** 2 + (cursor.y - point.y) ** 2;
      if (distance < best) {
        found = point;
        best = distance;
      }
    }
    return found;
  }
  return (
    <section className="sf-atlas sf-mood-card">
      <header className="sf-mood-cardhead">
        <h2>
          <Orbit />
          {t("mood.distribution")}
        </h2>
        <button
          type="button"
          className="sf-atlas-hover-mode"
          aria-pressed={hoverEnabled}
          onClick={toggleHover}
        >
          {hoverEnabled ? <Volume2 /> : <VolumeX />}
          {t("mood.hoverMode")}
        </button>
        <div
          className="sf-atlas-views"
          role="group"
          aria-label={t("mood.population")}
        >
          {(["all", "usa", "china"] as const).map((v) => (
            <button
              type="button"
              key={v}
              aria-pressed={view === v}
              onClick={() => {
                leave();
                setView(v);
              }}
            >
              {t("mood." + v)}
            </button>
          ))}
        </div>
      </header>
      <div className="sf-atlas-surface">
        <svg
          ref={chart}
          viewBox="0 0 920 570"
          role="img"
          aria-label={t("mood.plot")}
          className="sf-atlas-plot"
          onPointerLeave={leave}
          onPointerCancel={leave}
          onPointerDown={() => window.clearTimeout(timer.current)}
          onPointerMove={(e) => {
            if (e.pointerType !== "mouse" || e.buttons) return;
            const point = nearest(e.clientX, e.clientY);
            if (point) setHover(point.track);
            else if (hover) leave();
          }}
          onClick={(e) => {
            const p = nearest(e.clientX, e.clientY);
            if (p) listen(p.track);
          }}
        >
          <Terrain points={points} />
          <Dots points={points} selectedLetter={selectedLetter} />
          {selection && (
            <g
              className="sf-atlas-marker"
              transform={"translate(" + selection.x + " " + selection.y + ")"}
            >
              <circle r="11" />
              <circle r="5" fill={moodColor(selection.letter)} />
            </g>
          )}
        </svg>
        <div className="sf-atlas-labels" aria-hidden="true">
          {anchors.map((p) => (
            <span
              key={p.letter}
              style={{
                ...colorStyle(p.letter),
                left: (p.x / 920) * 100 + "%",
                top: (p.y / 570) * 100 + "%",
                opacity:
                  !selectedLetter || selectedLetter === p.letter ? 1 : 0.44,
              }}
            >
              {feelingName(p.key)}
            </span>
          ))}
        </div>
        <div className="sf-atlas-caption">
          <MousePointer2 />
          {hoverEnabled && hoverNeedsClick && (
            <span role="status" className="sf-atlas-hover-hint">
              {t("mood.hoverUnlock")}
            </span>
          )}
          {selection && !(hoverEnabled && hoverNeedsClick) ? (
            clipNumber(selection.track.id) +
            " · " +
            feelingName(categories[selection.letter.charCodeAt(0) - 65][0])
          ) : (
            <>
              {hoverEnabled && !hoverNeedsClick && (
                <span className="sf-atlas-hover-hint">
                  {t("mood.hoverHint")}
                </span>
              )}
              <span
                className={hoverEnabled ? "sf-atlas-touch-hint" : undefined}
              >
                {t("mood.mapHint")}
              </span>
            </>
          )}
        </div>
        {active > 0 && (
          <button
            type="button"
            className="sf-atlas-to-player"
            onClick={() => {
              const player = document.getElementById("sf-mood-player");
              player?.focus({ preventScroll: true });
              player?.scrollIntoView({ block: "nearest" });
            }}
          >
            <Headphones />
            {t("mood.listen")}
          </button>
        )}
      </div>
      <div
        className="sf-atlas-legend"
        role="group"
        aria-label={t("mood.filter")}
      >
        {categories.map(([key], i) => (
          <button
            key={key}
            type="button"
            style={colorStyle(String.fromCharCode(65 + i))}
            aria-pressed={label === key}
            onClick={() => filter(label === key ? "" : key)}
          >
            <i />
            {feelingName(key)}
          </button>
        ))}
      </div>
    </section>
  );
}
