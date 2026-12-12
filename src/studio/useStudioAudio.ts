import { createContext, useContext, useEffect, useRef, useState } from "react";
import { AudioPlayer, createRenderer } from "../audio";
import type { Project, RenderResult } from "../model";

export const StudioMonitor = createContext(0.7);

export function useStudioAudio(report: (key: string) => void, trackPosition = true) {
  const monitor = useContext(StudioMonitor);
  const [renderer] = useState(createRenderer),
    [player] = useState(() => new AudioPlayer());
  const [playing, setPlaying] = useState(""),
    [position, setPosition] = useState(0);
  const [audible, setAudible] = useState<RenderResult>();
  const serial = useRef(0);
  function stop() {
    serial.current++;
    player.stop();
    setPlaying("");
    setPosition(0);
  }
  async function audition(
    key: string,
    source: RenderResult | Project | (()=>Promise<RenderResult>),
    loop = false,
    retrigger = false,
    signal?: AbortSignal,
  ) {
    if (signal?.aborted) return;
    const ticket = ++serial.current;
    player.stop();
    setPosition(0);
    setAudible(undefined);
    if (playing === key && !retrigger) {
      setPlaying("");
      return;
    }
    setPlaying(key);
    let failure = "error.audio";
    try {
      await player.prepare();
      if (ticket !== serial.current || signal?.aborted) return;
      failure = "error.render";
      const result = typeof source === "function" ? await source() : "left" in source ? source : await renderer.render(source);
      if (ticket !== serial.current || signal?.aborted) return;
      failure = "error.audio";
      if (
        await player.play(
          result,
          loop,
          monitor,
          () => {
            setPlaying("");
            setPosition(0);
          },
          () => ticket === serial.current && !signal?.aborted,
        )
      )
        setAudible(result);
    } catch (error) {
      if (ticket === serial.current && !signal?.aborted) {
        stop();
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          report(error instanceof Error && ["error.scRuntime","error.soundFontRuntime","error.scVersion","error.scSignal","error.renderBudget"].includes(error.message)
            ? error.message : failure);
        }
      }
    } finally {
      if (ticket === serial.current && signal?.aborted) stop();
    }
  }
  useEffect(() => {
    if (!playing || !trackPosition) return;
    let frame = 0;
    const update = () => {
      setPosition(player.position());
      frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [playing, player, trackPosition]);
  useEffect(
    () => () => {
      serial.current++;
      renderer.dispose();
      player.dispose();
    },
    [renderer, player],
  );
  return { renderer, player, playing, position, audible, stop, audition };
}
export function useRendered(
  renderer: ReturnType<typeof createRenderer>,
  project: Project | null,
  report: (key: string) => void,
) {
  const [entry, setEntry] = useState<{
    project: Project;
    result: RenderResult;
  }>();
  useEffect(() => {
    if (!project) return;
    const controller = new AbortController();
    renderer
      .render(project, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setEntry({ project, result });
      })
      .catch(() => {
        if (!controller.signal.aborted) report("error.render");
      });
    return () => controller.abort();
  }, [project, renderer, report]);
  return entry?.project === project ? entry.result : undefined;
}
