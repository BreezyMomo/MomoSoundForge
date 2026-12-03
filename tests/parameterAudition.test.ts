import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createParameterAudition } from "../src/useParameterAudition";

let audition: ReturnType<typeof createParameterAudition>;
let dispose: () => void;
let page: EventTarget & { hidden: boolean };
let host: EventTarget;

beforeEach(() => {
  vi.useFakeTimers();
  host = new EventTarget();
  page = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal("window", host);
  vi.stubGlobal("document", page);
  audition = createParameterAudition();
  dispose = audition.listen();
});

afterEach(() => {
  dispose();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function pointer(type: string) {
  host.dispatchEvent(Object.assign(new Event(type), { pointerId: 1 }));
}

it("plays the last committed value once after a slow drag releases", () => {
  const first = vi.fn(), last = vi.fn();
  pointer("pointerdown");
  audition.queue(first);
  vi.advanceTimersByTime(600);
  audition.cancel(); // Project edits also stop the previous playback.
  audition.queue(last);
  vi.advanceTimersByTime(600);
  expect(first).not.toHaveBeenCalled();
  expect(last).not.toHaveBeenCalled();
  pointer("pointerup");
  vi.advanceTimersByTime(250);
  expect(last).toHaveBeenCalledTimes(1);
});

it("debounces keyboard changes, aborts an in-flight render and cancels abandoned changes", () => {
  const first = vi.fn(), last = vi.fn();
  audition.queue(first);
  vi.advanceTimersByTime(100);
  audition.queue(last);
  vi.advanceTimersByTime(250);
  expect(first).not.toHaveBeenCalled();
  expect(last).toHaveBeenCalledTimes(1);
  const signal: AbortSignal = last.mock.calls[0][0];
  audition.queue(first);
  expect(signal.aborted).toBe(true);
  pointer("pointerdown");
  pointer("pointercancel");
  vi.advanceTimersByTime(300);
  expect(first).not.toHaveBeenCalled();
});

it("cancels on blur, hiding and unmount, even if a callback queues another preview", () => {
  const play = vi.fn();
  audition.queue(play);
  host.dispatchEvent(new Event("blur"));
  audition.queue(play);
  vi.advanceTimersByTime(300);
  host.dispatchEvent(new Event("focus"));
  audition.queue(play);
  page.hidden = true;
  page.dispatchEvent(new Event("visibilitychange"));
  audition.queue(play);
  vi.advanceTimersByTime(300);
  expect(play).not.toHaveBeenCalled();
  page.hidden = false;
  page.dispatchEvent(new Event("visibilitychange"));
  audition.queue(play);
  vi.advanceTimersByTime(300);
  expect(play).toHaveBeenCalledTimes(1);
  dispose();
  expect((play.mock.calls[0][0] as AbortSignal).aborted).toBe(true);
  audition.queue(play);
  vi.advanceTimersByTime(300);
  expect(play).toHaveBeenCalledTimes(1);
});
