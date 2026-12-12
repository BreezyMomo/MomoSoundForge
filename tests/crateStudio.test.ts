import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { WorkbenchProvider } from "@momo/workbench/react";
import { createAppearance } from "@momo/workbench/appearance";
import { language, t } from "../src/i18n";
import CrateTools, { createCrateTemplate } from "../src/studio/CrateTools";
import {
  crateProject,
  defaultCrate,
  isCrateProject,
  readCrate,
  updateCrateProject,
  variants,
} from "../src/studio/crate";
import { normalizeGroups } from "../src/nodeTree";
import { reconcileAdvanced } from "../src/advanced";
import { encodeWav, renderProject } from "../src/engine";
import { packProject, unpackProject } from "../src/resourcePackage";

describe("crate studio", () => {
  const source = crateProject(defaultCrate, "Drop");
  it("shows linked tools only for an intact template and starts with localized layer names", () => {
    const project = createCrateTemplate();
    const render = () => {
      const children = createElement(CrateTools, {
        project, onChange: () => {}, onMore: () => {},
      });
      return renderToStaticMarkup(createElement(WorkbenchProvider, { appearance: createAppearance(), language, children }));
    };
    expect(project.inputs.map(layer => layer.name)).toEqual([t("studio.contact"), t("studio.body"), t("studio.parts")]);
    const html = render();
    expect(html).toContain(t("crateTools.title"));
    expect(html).toContain(t("studio.force"));
    expect(html).toContain(t("studio.earth"));
    expect(html).toContain(t("studio.filled"));
    expect(html).toContain(t("crateTools.variants"));
    project.inputs[0].pan = 0.3;
    expect(render()).not.toContain(t("crateTools.title"));
  });
  it("reopens the same editable native project and renders identical WAV bytes", async () => {
    const restored = await unpackProject(await packProject(source));
    expect(readCrate(restored)).toEqual(defaultCrate);
    expect(
      Buffer.compare(
        Buffer.from(encodeWav(renderProject(restored, 16000))),
        Buffer.from(encodeWav(renderProject(source, 16000))),
      ),
    ).toBe(0);
    restored.inputs[0].pan = 0.5;
    expect(readCrate(restored)).toBeNull();
  });
  it("keeps the same named tracks, levels and seeds during a linked edit and a portable roundtrip", async () => {
    const project = crateProject({
      ...defaultCrate,
      partsSeed: 311,
      bodySeed: 422,
      levels: { contact: 0.52, body: 0.85, parts: 1.1 },
    }, "物资掉落");
    project.seed = 303;
    const names = ["落地声", "我的木箱", "箱内的螺丝"];
    project.inputs.forEach((input, i) => { input.name = names[i]; });
    const initial = readCrate(project)!;
    expect(isCrateProject(project)).toBe(true);
    expect(updateCrateProject(project, initial)).toBe(project);
    const recipe = { ...initial, force: 25, filled: false, ground: "wood" as const };
    const edited = reconcileAdvanced(normalizeGroups(updateCrateProject(project, recipe)));
    expect(readCrate(project)).toEqual(initial);
    expect(edited.inputs[2].muted).toBe(true);
    expect(edited.inputs.map(input => input.id)).toEqual(project.inputs.map(input => input.id));
    expect(edited.inputs.map(input => input.name)).toEqual(names);
    expect(edited.name).toBe(project.name);
    expect(edited.seed).toBe(project.seed);
    const restored = await unpackProject(await packProject(edited));
    expect(readCrate(restored)).toEqual(recipe);
    expect(restored.inputs.map(input => input.name)).toEqual(names);
    const expected = crateProject(recipe, project.name);
    expect(Buffer.from(encodeWav(renderProject(restored, 16000))).equals(
      Buffer.from(encodeWav(renderProject(expected, 16000))),
    )).toBe(true);
  });
  it("refuses to replace a manually edited recipe or an unrelated work", () => {
    const preset = { ...defaultCrate, force: 11 };
    for (const change of [
      (p: typeof source) => { p.inputs[0].pan = -0.3; },
      (p: typeof source) => { p.inputs[1].player.mix!.inputs[0].gain *= 0.5; },
      (p: typeof source) => { p.inputs[2].start = 0.1; },
      (p: typeof source) => { p.inputs.splice(0, 1); },
      (p: typeof source) => { p.echo = 0.4; },
      (p: typeof source) => { p.loopRegion = { start: 0, end: 1, crossfade: 0 }; },
    ]) {
      const project = structuredClone(source);
      change(project);
      expect(isCrateProject(project)).toBe(false);
      expect(updateCrateProject(project, preset)).toBe(project);
    }
  });
  it("keeps body and floor identical when a locked crate adopts a new rattle", () => {
    const candidate = variants(defaultCrate, 4)[1];
    const adopted = updateCrateProject(source, candidate);
    expect(readCrate(adopted)).toEqual(candidate);
    expect(adopted.inputs.slice(0, 2)).toEqual(source.inputs.slice(0, 2));
    expect(adopted.inputs[2]).not.toEqual(source.inputs[2]);
  });
  it("preserves the locked body and contact, independently varies the rattle, and obeys empty and impact settings", () => {
    const sound = (settings: typeof defaultCrate) =>
      renderProject(crateProject(settings, "Drop"), 16000);
    const before = sound(defaultCrate),
      candidate = variants(defaultCrate, 2)[0],
      after = sound(candidate);
    for (const group of ["crate-contact", "crate-body"])
      expect(
        Buffer.compare(
          Buffer.from(before.inputs[group].buffer),
          Buffer.from(after.inputs[group].buffer),
        ),
      ).toBe(0);
    expect(
      Buffer.compare(
        Buffer.from(before.left.buffer),
        Buffer.from(after.left.buffer),
      ),
    ).not.toBe(0);
    expect(variants(defaultCrate, 2)[0]).toEqual(candidate);
    expect(sound({ ...defaultCrate, filled: false }).left).not.toEqual(
      before.left,
    );
    expect(sound({ ...defaultCrate, force: 10 }).rms).toBeLessThan(before.rms);
    expect(sound({ ...defaultCrate, ground: "earth" }).left).not.toEqual(
      before.left,
    );
    expect(
      variants({ ...defaultCrate, locked: false }, 2)[0].bodySeed,
    ).not.toBe(defaultCrate.bodySeed);
  });
});
