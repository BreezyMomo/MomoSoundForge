import type { PlayerInput, Project } from "./model";
import { playerDuration } from "./playerPlayback";

/** Scores in existing works keep their authored timing until the user sets a work tempo. */
export function projectTempo(project: Project): number | undefined {
  if (project.bpm !== undefined) return project.bpm;
  for (const { player } of project.inputs) {
    const bpm = player.score?.bpm ?? (player.mix && projectTempo(player.mix));
    if (bpm !== undefined) return bpm;
  }
}

export function barCount(seconds: number, bpm: number) {
  return Number((seconds * bpm / 240).toFixed(2));
}

export function setProjectTempo(root: Project, bpm: number): Project {
  if (!Number.isFinite(bpm) || bpm < 20 || bpm > 300) throw Error("score.invalid");
  const beatScale = (projectTempo(root) ?? 120) / bpm;
  function retime(project: Project): { mix: Project; musical: boolean; changed: boolean } {
    let musicTracks = 0;
    const moved = new Set<string>();
    const inputs = project.inputs.map((layer): PlayerInput => {
      let player = layer.player;
      let sourceScale = 1;
      let musical = true;
      if (player.score) {
        sourceScale = player.score.bpm / bpm;
        player = { ...player, duration: Math.max(0.01, player.duration * sourceScale), score: { ...player.score, bpm } };
      } else if (player.mix) {
        const child = retime(player.mix);
        if (!child.changed) return layer;
        musical = child.musical;
        sourceScale = musical ? beatScale : 1;
        player = { ...player, duration: child.mix.duration, mix: child.mix };
      } else return layer;
      if (musical) { musicTracks++; moved.add(layer.id); }
      // Effect tails stay in seconds. A full read follows the new output end.
      const fullEnd = Math.abs(layer.sourceEnd - playerDuration(layer.player)) < 1e-6;
      const sourceStart = layer.sourceStart * sourceScale;
      const sourceEnd = Math.max(sourceStart + 0.000001, fullEnd ? playerDuration(player) : layer.sourceEnd * sourceScale);
      const follows = !layer.loop && Math.abs(layer.duration * layer.speed - (layer.sourceEnd - layer.sourceStart)) < 1e-6;
      const duration = follows ? (sourceEnd - sourceStart) / layer.speed : layer.duration * (musical ? beatScale : 1);
      return { ...layer, player, sourceStart, sourceEnd, duration: Math.max(0.01, duration), start: layer.start * (musical ? beatScale : 1) };
    });
    const changed = inputs.some((layer, index) => layer !== project.inputs[index]);
    if (!changed) return { mix: project, musical: false, changed };
    const musical = musicTracks === inputs.length && !project.videoReference;
    const scale = musical ? beatScale : 1;
    // Preserve intentional end trims. Previously contained layers may grow to fit a slower tempo.
    const duration = Math.max(0.1, project.duration * scale, ...inputs.map((layer, i) =>
      project.inputs[i].start + project.inputs[i].duration <= project.duration + 1e-6 ? layer.start + layer.duration : 0));
    let loopRegion = project.loopRegion;
    if (loopRegion && scale !== 1) {
      const end = Math.min(duration, Math.max(0.01, loopRegion.end * scale));
      const start = Math.min(loopRegion.start * scale, end - 0.01);
      // One exported cycle is the selection minus its overlap. Both must follow the beat.
      loopRegion = { start, end, crossfade: Math.min(loopRegion.crossfade * scale, (end - start) / 2) };
    }
    const mix = { ...project, inputs, duration, bpm,
      ...(loopRegion && { loopRegion }),
      ...(project.controls && { controls: project.controls.map(control => ({ ...control, mappings: control.mappings.map(m =>
        m.parameter === "start" && moved.has(m.layerId) ? { ...m, low: m.low * beatScale, high: m.high * beatScale } : m) })) }),
    };
    return { mix, musical, changed };
  }
  return { ...retime(root).mix, bpm };
}
