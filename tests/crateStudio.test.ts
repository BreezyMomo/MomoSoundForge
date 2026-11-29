import { describe, expect, it } from "vitest";
import {
  crateProject,
  defaultCrate,
  readCrate,
  variants,
} from "../src/studio/crate";
import { encodeWav, renderProject } from "../src/engine";
import { packProject, unpackProject } from "../src/resourcePackage";

describe("crate studio", () => {
  const source = crateProject(defaultCrate, "Drop");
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
