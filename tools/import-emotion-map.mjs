// Import the local research map as a static, listening-only asset pack.
import {
  copyFile,
  link,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";

const source = process.argv[2];
if (!source)
  throw Error(
    "Usage: npm run emotion-map:import -- <extracted Berkeley-Music-Emotion-Map folder>",
  );
const base = fileURLToPath(new URL("../public/emotion-map/", import.meta.url));
const dest = join(base, "cowen-2020-v1");
const dir = resolve(source);
const indexPath = join(dir, "map-index.json");
if ((await stat(indexPath)).size > 4_000_000)
  throw Error("Map index exceeds 4 MB");
// The research export uses bare NaN for missing affect ratings. Leave quoted strings intact.
const input = await readFile(indexPath, "utf8");
const data = JSON.parse(
  input.replace(/"(?:[^"\\]|\\.)*"|\bNaN\b/g, (token) =>
    token === "NaN" ? "null" : token,
  ),
);
if (
  data.origin !== "https://www.ocf.berkeley.edu/~acowen/music.html" ||
  data.pageSha256 !==
    "d7c6201d4db436c89a4663eaa1269c11bf2792680dcba6255ba02fc7f5e889fe" ||
  data.tracks?.length !== 1841
)
  throw Error("Expected the complete Cowen 2020 map snapshot");
const ids = new Set();
const tracks = data.tracks.map(
  ({ id, audio, ratings, affect, source, views }) => {
    const name = "audio/" + String(id).padStart(4, "0") + ".mp3";
    if (
      !Number.isInteger(id) ||
      id < 1 ||
      id > 1841 ||
      ids.has(id) ||
      audio !== name
    )
      throw Error("Invalid or duplicate clip ID: " + id);
    ids.add(id);
    if (
      !ratings ||
      Object.keys(ratings).length > 28 ||
      Object.entries(ratings).some(
        ([k, v]) =>
          !k.length ||
          k.length > 80 ||
          !Number.isInteger(v) ||
          v < 0 ||
          v > 100,
      )
    )
      throw Error("Invalid ratings: " + id);
    for (const view of ["all", "usa", "china"]) {
      const p = views?.[view];
      if (
        !p ||
        !Number.isFinite(p.x) ||
        !Number.isFinite(p.y) ||
        p.x < 0 ||
        p.x > 1200 ||
        p.y < 0 ||
        p.y > 800 ||
        !/^[A-M]$/.test(p.letter) ||
        !/^#[0-9a-f]{6}$/i.test(p.color)
      )
        throw Error("Invalid map point: " + id);
    }
    let sourceUrl = null;
    if (typeof source === "string") {
      const u = URL.parse(source.replace(/[\u0000-\u001f]/g, " "));
      if (u && ["http:", "https:"].includes(u.protocol)) sourceUrl = u.href;
    }
    if (
      !Array.isArray(affect) ||
      affect.length !== 11 ||
      !affect.every(
        (n) => n === null || (Number.isFinite(n) && n >= 1 && n <= 9),
      )
    )
      throw Error("Invalid affect ratings: " + id);
    return { id, ratings, affect, source: sourceUrl, views };
  },
);
await mkdir(base, { recursive: true });
const staging = await mkdtemp(join(base, ".import-"));
try {
  await mkdir(join(staging, "audio"));
  for (const { id } of tracks) {
    const name = "audio/" + String(id).padStart(4, "0") + ".mp3";
    const size = (await stat(join(dir, name))).size;
    if (!size || size > 900_000) throw Error("Invalid clip size: " + name);
    await copyFile(join(dir, name), join(staging, name));
  }
  await mkdir(join(staging, "figs"));
  for (const file of [
    "dimensionality.png",
    "ccs.png",
    "catweightmediationcombined.png",
  ])
    await copyFile(join(dir, "figs", file), join(staging, "figs", file));
  await writeFile(
    join(staging, "index.json"),
    JSON.stringify({ schema: "momo.emotion-map/v1", tracks }),
  );
  try {
    await rename(staging, dest);
  } catch (error) {
    if (
      !["EEXIST", "ENOTEMPTY", "EPERM"].includes(error.code) ||
      !(await stat(dest)).isDirectory()
    )
      throw error;
    // Preserve existing media, repair missing files, then switch the derived index atomically.
    const files = tracks
      .map(({ id }) => "audio/" + String(id).padStart(4, "0") + ".mp3")
      .concat([
        "figs/dimensionality.png",
        "figs/ccs.png",
        "figs/catweightmediationcombined.png",
      ]);
    for (const file of files) {
      const from = join(staging, file),
        to = join(dest, file);
      try {
        await link(from, to);
      } catch (e) {
        if (e.code !== "EEXIST") throw e;
        if (!(await readFile(from)).equals(await readFile(to)))
          throw Error("Conflicting file in existing pack: " + file);
      }
    }
    await rename(join(staging, "index.json"), join(dest, "index.json"));
  }
  console.log("Imported " + tracks.length + " reference clips into " + dest);
} finally {
  await rm(staging, { recursive: true, force: true });
}
