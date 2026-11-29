import { t } from "../i18n";
import { beatsToSeconds, type Score } from "../instruments";
import { makeLayer, makeProject } from "../model";
import { BASIC_SYNTH } from "../synthesizers";

/** An editable four-bar sketch using the existing note editor and offline oscillator. */
export function villageProject() {
  const bpm = 72,
    duration = beatsToSeconds(16, bpm);
  const parts = [
    {
      id: "melody",
      name: t("studio.melody"),
      wave: "sine" as const,
      pitches: [74, 76, 78, 76, 74, 71, 74, 76, 79, 78, 76, 74],
      starts: [0, 1.5, 2.5, 4, 5.5, 7, 8, 9.5, 10.5, 12, 13, 14],
      level: 0.32,
    },
    {
      id: "plucks",
      name: t("studio.backing"),
      wave: "triangle" as const,
      pitches: [50, 57, 54, 57, 55, 62, 57, 52],
      starts: [0, 2, 4, 6, 8, 10, 12, 14],
      level: 0.25,
    },
  ];
  const inputs = parts.map(({ id, name, wave, pitches, starts, level }) => {
    const pluck = id === "plucks";
    const score: Score = {
      schema: "momo.score/v1",
      bpm,
      instruments: [
        {
          id,
          name,
          regions: [
            {
              id,
              rootMidi: 60,
              keyLow: 0,
              keyHigh: 127,
              velocityLow: 1,
              velocityHigh: 127,
              assetId: "",
              articulation: "normal",
              roundRobin: 0,
              tuneCents: 0,
              gainDb: 0,
              releaseSeconds: 0.12,
              synth: {
                ...BASIC_SYNTH,
                defaults: {
                  ...BASIC_SYNTH.defaults,
                  wave,
                  attack: pluck ? 0.004 : 0.07,
                  cutoff: pluck ? 1900 : 3200,
                  decay: pluck ? 4 : 0.8,
                  release: 0.12,
                },
              },
            },
          ],
        },
      ],
      notes: pitches.map((midi, i) => ({
        id: id + i,
        instrumentId: id,
        midi,
        start: starts[i],
        duration: Math.min(
          pluck ? 1.25 : 1.7,
          (starts[i + 1] ?? 16) - starts[i] - 0.18,
        ),
        velocity: i % 3 === 0 ? 85 : 72,
        articulation: "normal",
      })),
    };
    return makeLayer({
      id,
      name,
      type: "instrument",
      score,
      duration,
      gain: level,
      pan: pluck ? -0.22 : 0.15,
      attack: 0,
      release: 0,
      decay: 0,
      cutoff: 22000,
    });
  });
  return { ...makeProject(t("studio.village")), duration, inputs };
}
