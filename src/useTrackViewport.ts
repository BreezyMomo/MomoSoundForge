import { useCallback, useLayoutEffect, useState, type RefObject } from "react";
import type { PlayerInput } from "./model";

export type TrackTimeline = {
  viewport: RefObject<HTMLDivElement | null>;
  offset: number;
  bpm?: number;
  duration: number;
  cue: number;
  onGuide: (time: number | null) => void;
  zoomForNotes: (secondsPerBeat: number) => boolean;
  snapOnset: (time: number, tolerance: number) => number | undefined;
  placement?: PlayerInput;
};

export function useTrackViewport({ viewport, duration }: TrackTimeline) {
  const [view, setView] = useState({
    width: 1,
    left: 0,
    right: 1,
    frozen: 0,
    viewportWidth: 1,
  });
  useLayoutEffect(() => {
    const el = viewport.current;
    const ruler = el?.querySelector<HTMLElement>(".layer-time-ruler");
    const identity = el?.querySelector<HTMLElement>(".tree-frozen-identity");
    if (!el || !ruler || !identity) return;
    function measure() {
      const lane = ruler!.getBoundingClientRect(),
        bounds = el!.getBoundingClientRect();
      const edge = identity!.getBoundingClientRect().right;
      const next = {
        width: Math.max(1, lane.width),
        left: Math.max(0, edge - lane.left),
        right: Math.min(lane.width, bounds.left + el!.clientWidth - lane.left),
        frozen: edge - bounds.left,
        viewportWidth: el!.clientWidth,
      };
      setView((old) =>
        old.width === next.width &&
        old.left === next.left &&
        old.right === next.right &&
        old.frozen === next.frozen &&
        old.viewportWidth === next.viewportWidth
          ? old
          : next,
      );
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    observer.observe(ruler);
    el.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", measure);
    };
  }, [viewport]);
  const revealTime = useCallback(
    (time: number) => {
      const el = viewport.current,
        ruler = el?.querySelector<HTMLElement>(".layer-time-ruler");
      if (!el || !ruler) return;
      const lane = ruler.getBoundingClientRect(),
        bounds = el.getBoundingClientRect();
      const left = bounds.left + view.frozen + 8,
        right = bounds.left + el.clientWidth - 8;
      const x = lane.left + (time / duration) * lane.width;
      if (x < left || x > right)
        el.scrollLeft += x - (left + (right - left) / 3);
    },
    [viewport, duration, view.frozen],
  );
  const scale = view.width / duration;
  return {
    scale,
    revealTime,
    from: Math.max(0, (view.left - 32) / scale),
    to: Math.min(duration, (view.right + 32) / scale),
    frozen: view.frozen,
    viewportWidth: view.viewportWidth,
  };
}
