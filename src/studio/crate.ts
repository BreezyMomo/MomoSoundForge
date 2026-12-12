import {
  makeComposition,
  makeLayer,
  makeProject,
  parseProject,
  rng,
  type LayerInit,
  type Project,
} from "../model";
import { BASIC_SYNTH, type SynthDefinition } from "../synthesizers";
import { canonical } from "../sharedAudio";

export type Ground = "wood" | "stone" | "earth";
export type Crate = {
  force: number;
  ground: Ground;
  filled: boolean;
  locked: boolean;
  bodySeed: number;
  partsSeed: number;
  levels: Record<Part, number>;
};
export const defaultCrate: Crate = {
  force: 68,
  ground: "stone",
  filled: true,
  locked: true,
  bodySeed: 1281,
  partsSeed: 4021,
  levels: { contact: 1, body: 1, parts: 1 },
};
export const crateDuration = 1.2;
export const partIds = ["contact", "body", "parts"] as const;
export type Part = (typeof partIds)[number];

const surfaces = {
  stone: { frequency: 810, cutoff: 8200, rebound: 0.42, ring: 0.095 },
  wood: { frequency: 325, cutoff: 3600, rebound: 0.31, ring: 0.126 },
  earth: { frequency: 105, cutoff: 1050, rebound: 0.09, ring: 0.052 },
};

function modal(id: string, expression: string, force = false): SynthDefinition {
  return {
    ...BASIC_SYNTH,
    id,
    name: id,
    algorithm: "expression-v1",
    program: {
      expression,
      parameters: force
        ? [
            {
              variable: "force",
              name: "Impact",
              min: 0,
              max: 100,
              step: 1,
              default: 68,
            },
          ]
        : [],
    },
  };
}

const woodBody = modal(
  "crate-board-v1",
  "0.55*sin(2*pi*phase)+0.27*exp(-18*t)*sin(2*pi*phase*2.59)+(0.07+force*0.001)*exp(-34*t)*sin(2*pi*phase*4.91)",
  true,
);
const metal = modal(
  "crate-fastener-v1",
  "0.52*sin(2*pi*phase)+0.29*exp(-16*t)*sin(2*pi*phase*1.73)+0.16*exp(-38*t)*sin(2*pi*phase*3.12)",
);
const contact = modal(
  "crate-contact-v1",
  "0.43*sin(2*pi*phase)+0.22*exp(-28*t)*sin(2*pi*phase*2.29)+0.35*exp(-80*t)*noise()",
);

function hit(
  id: string,
  start: number,
  duration: number,
  gain: number,
  freq: number,
  patch: LayerInit,
) {
  return makeLayer({
    id,
    name: id,
    start,
    duration,
    gain,
    frequency: freq,
    endFrequency: freq,
    attack: 0.001,
    release: 0.016,
    decay: 7,
    ...patch,
  });
}
function group(
  id: Part,
  seed: number,
  inputs: Project["inputs"],
  patch: LayerInit = {},
) {
  const mix = { ...makeProject(id), duration: crateDuration, seed, inputs };
  return makeComposition(mix, { id: "crate-" + id, ...patch });
}

/** A crate is an ordinary portable composition. All layers are editable in the existing workbench. */
export function crateProject(c: Crate, name: string): Project {
  const g = surfaces[c.ground],
    strength = c.force / 100,
    bodyRandom = rng(c.bodySeed),
    partsRandom = rng(c.partsSeed);
  const fundamental = 123 + bodyRandom() * 30,
    mass = 0.22 + 0.77 * strength,
    bounce = 0.065 + 0.065 * strength;
  const floorHits: Project["inputs"] = [],
    boards: Project["inputs"] = [];
  const strikes = [
    { time: 0.004, level: 1 },
    { time: bounce, level: g.rebound * strength },
    { time: bounce * 1.65, level: g.rebound * strength * 0.32 },
  ];
  for (const [i, strike] of strikes.entries()) {
    const gain = mass * strike.level;
    floorHits.push(
      hit("impact-" + i, strike.time, g.ring, gain * 0.6, g.frequency, {
        synth: contact,
        noiseSeed: (c.bodySeed + i) >>> 0,
        cutoff: g.cutoff * (0.55 + strength * 0.45),
      }),
    );
    boards.push(
      hit(
        "board-" + i,
        strike.time + 0.002,
        0.27 + strength * 0.12,
        gain * 0.72,
        fundamental,
        {
          synth: woodBody,
          synthValues: { force: c.force },
          endFrequency: fundamental * 0.88,
        },
      ),
    );
    boards.push(
      hit(
        "side-" + i,
        strike.time + 0.007,
        0.135,
        gain * 0.25,
        fundamental * 2.17,
        { wave: "triangle", cutoff: 1400, pan: -0.18 },
      ),
    );
  }
  const pieces: Project["inputs"] = [];
  let time = 0.035 + partsRandom() * 0.04;
  for (let i = 0; i < 3 + Math.round(5 * strength); i++) {
    time += 0.026 + partsRandom() * (0.045 + strength * 0.05);
    const pitch = 960 + partsRandom() * 1860,
      gain = mass * (0.18 + partsRandom() * 0.18) * Math.exp(-i * 0.29);
    pieces.push(
      hit("fastener-" + i, time, 0.09 + partsRandom() * 0.105, gain, pitch, {
        synth: metal,
        pan: partsRandom() * 0.65 - 0.325,
        cutoff: 5400 + strength * 3800,
      }),
    );
  }
  return {
    ...makeProject(name),
    duration: crateDuration,
    inputs: [
      group("contact", c.bodySeed, floorHits, { gain: c.levels.contact }),
      group("body", c.bodySeed, boards, {
        gain: c.levels.body,
        locked: c.locked,
      }),
      group("parts", c.partsSeed, pieces, {
        gain: c.levels.parts,
        muted: !c.filled,
      }),
    ],
  };
}

/** Track labels and the parent seed belong to the user's project, outside the recipe. */
function withRecipe(project: Project, recipe: Crate): Project {
  const next = crateProject(recipe, project.name);
  next.seed = project.seed;
  next.inputs.forEach((input, index) => { input.name = project.inputs[index].name; });
  return next;
}

/** Recognize only an intact recipe. Preserve independently edited native projects in the full editor. */
export function readCrate(p: Project): Crate | null {
  const [floor, body, parts] = p.inputs;
  if (
    p.inputs.length !== 3 ||
    floor.id !== "crate-contact" ||
    body.id !== "crate-body" ||
    parts.id !== "crate-parts"
  )
    return null;
  const first = floor.player.mix?.inputs[0]?.player,
    board = body.player.mix,
    pieces = parts.player.mix;
  const ground = (Object.keys(surfaces) as Ground[]).find(
    (key) => surfaces[key].frequency === first?.frequency,
  );
  const force = board?.inputs[0]?.player.synthValues?.force;
  if (
    !ground ||
    !board ||
    !pieces ||
    force === undefined ||
    !Number.isInteger(force) ||
    force < 0 ||
    force > 100
  )
    return null;
  const c: Crate = {
    ground,
    force,
    filled: !parts.muted,
    locked: body.locked,
    bodySeed: board.seed,
    partsSeed: pieces.seed,
    levels: { contact: floor.gain, body: body.gain, parts: parts.gain },
  };
  try {
    return canonical(parseProject(withRecipe(p, c))) === canonical(parseProject(p)) ? c : null;
  } catch {
    // A transient, incomplete edit must not take down the workbench.
    return null;
  }
}

export function isCrateProject(project: Project) {
  return readCrate(project) !== null;
}

/** Apply one linked edit without overwriting hand-edited layers or adding no-op undo steps. */
export function updateCrateProject(project: Project, next: Crate): Project {
  const current = readCrate(project);
  if (!current || canonical(current) === canonical(next)) return project;
  return withRecipe(project, next);
}

export function variants(base: Crate, batch: number): Crate[] {
  const random = rng((base.partsSeed ^ Math.imul(batch + 1, 2654435761)) >>> 0);
  return [0, 1].map(() => ({
    ...base,
    bodySeed: base.locked ? base.bodySeed : Math.floor(random() * 4294967296),
    partsSeed: Math.floor(random() * 4294967296),
  }));
}
