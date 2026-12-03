import { useEffect, useState } from "react";

type Audition = (signal: AbortSignal) => void;

export function createParameterAudition() {
  const pointers = new Set<number>();
  let pending: Audition | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active: AbortController | undefined;
  let enabled = false;

  function cancel() {
    clearTimeout(timer);
    pending = undefined;
    active?.abort();
    active = undefined;
  }

  function schedule() {
    clearTimeout(timer);
    if (!pending || pointers.size) return;
    timer = setTimeout(() => {
      if (!pending) return;
      const run = pending;
      pending = undefined;
      active = new AbortController();
      run(active.signal);
    }, 220);
  }

  function queue(run: Audition) {
    cancel();
    if (!enabled) return;
    pending = run;
    schedule();
  }

  function listen() {
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    const capture = { ...options, capture: true };
    function suspend() {
      enabled = false;
      pointers.clear();
      cancel();
    }
    function resume() {
      enabled = !document.hidden;
    }
    resume();
    // Capture precedes controls that commit on pointerdown or stop propagation.
    window.addEventListener("pointerdown", event => {
      // A native select's popup can receive the release outside the page.
      if ((event.target as Element | null)?.closest?.("select")) return;
      pointers.add(event.pointerId);
      clearTimeout(timer);
    }, capture);
    window.addEventListener("pointerup", event => {
      if (pointers.delete(event.pointerId)) schedule();
    }, capture);
    window.addEventListener("pointercancel", event => {
      pointers.delete(event.pointerId);
      cancel();
    }, capture);
    window.addEventListener("blur", suspend, options);
    window.addEventListener("focus", resume, options);
    document.addEventListener("visibilitychange", () => document.hidden ? suspend() : resume(), options);
    return () => {
      listeners.abort();
      suspend();
    };
  }
  return { queue, cancel, listen };
}

export function useParameterAudition(): { queue: (run: Audition) => void; cancel: () => void } {
  const [audition] = useState(createParameterAudition);
  useEffect(audition.listen, [audition]);
  return audition;
}
