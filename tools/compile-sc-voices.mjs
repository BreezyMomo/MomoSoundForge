import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const dir = new URL("../src/supercollider/", import.meta.url);
const output = await mkdtemp(join(tmpdir(), "momo-sc-defs-"));
try {
  execFileSync(
    process.argv[2] || "sclang",
    [fileURLToPath(new URL("compile.scd", dir))],
    {
      env: { ...process.env, MOMO_SC_DEF_DIR: output.replaceAll("\\", "/") },
      stdio: "inherit",
      timeout: 60000,
    },
  );
  const definitions = {};
  for (const name of [
    "steelTongue", "bambooDizi", "uiConfirm", "coinPickup", "arcadeJump", "airSwipe", "portalOpen",
    "uiFocus", "uiBack", "uiReject", "energyAbsorb", "energyBolt", "metalParry",
  ]) {
    definitions[name] = (
      await readFile(join(output, name + ".scsyndef"))
    ).toString("base64");
  }
  await writeFile(
    new URL("definitions.json", dir),
    JSON.stringify(definitions, null, 2) + "\n",
  );
} finally {
  await rm(output, { recursive: true, force: true });
}
