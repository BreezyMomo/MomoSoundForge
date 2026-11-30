import { useEffect, useRef, useState } from "react";
import { AudioPlayer, createRenderer } from "../audio";
import type { Project, RenderResult } from "../model";

export function useStudioAudio(report: (key: string) => void, trackPosition = true) {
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
  ) {
    const ticket = ++serial.current;
    player.stop();
    setPosition(0);
    setAudible(undefined);
    if (playing === key && !retrigger) {
      setPlaying("");
      return;
    }
    setPlaying(key);
    try {
      const [result] = await Promise.all([
        typeof source === "function" ? source() : "left" in source ? source : renderer.render(source),
        player.prepare(),
      ]);
      if (
        await player.play(
          result,
          loop,
          1,
          () => {
            setPlaying("");
            setPosition(0);
          },
          () => ticket === serial.current,
        )
      )
        setAudible(result);
    } catch {
      if (ticket === serial.current) {
        stop();
        report("error.render");
      }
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
