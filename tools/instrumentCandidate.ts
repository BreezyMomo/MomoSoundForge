import { createRequire } from "node:module";
import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Plugin } from "vite";
import type { RemoteIndex } from "../src/remoteLibrary";

// A local authoring build can test interaction metadata with the pinned sounds.
// Only the development server can substitute an unpublished sound library.
export function instrumentCandidate(env: Record<string, string>, command: "serve" | "build"): Plugin | false {
  const directory = command === "serve" ? env.MOMO_INSTRUMENT_CANDIDATE : undefined;
  const profilesFile = env.MOMO_INSTRUMENT_PROFILES;
  if (!directory && !profilesFile) return false;
  const specifier = "@momo/supercollider-library/bundle.json";
  const virtualId = "\0local-instrument-candidate";
  const require = createRequire(import.meta.url);
  const audioPaths = new Set<string>();
  return {
    name: "local-instrument-candidate",
    enforce: "pre",
    resolveId(id) {
      if (id === specifier) return virtualId;
    },
    async load(id) {
      if (id !== virtualId) return;
      const bundle = JSON.parse(await readFile(require.resolve(specifier), "utf8"));
      if (profilesFile) {
        const profilesPath = resolve(profilesFile);
        this.addWatchFile(profilesPath);
        const profiles = JSON.parse(await readFile(profilesPath, "utf8"));
        if (profiles.schema !== "momo.instrument-performance-profiles/v1" ||
            profiles.libraryId !== bundle.index.libraryId || !Array.isArray(profiles.profiles)) {
          throw Error("Instrument action profiles must identify the bundled library");
        }
        bundle.performanceProfiles = profiles;
      }
      if (!directory) return "export default " + JSON.stringify(bundle);
      const indexPath = resolve(directory, "index.json");
      this.addWatchFile(indexPath);
      const candidate: RemoteIndex = JSON.parse(await readFile(indexPath, "utf8"));
      const staged = new Map(candidate.entries.map(entry => [entry.id, entry]));
      const original = (bundle.index as RemoteIndex).entries;
      if (staged.size !== candidate.entries.length || candidate.entries.some(entry =>
        entry.kind !== "instrument" || !original.some(item => item.id === entry.id && item.kind === entry.kind)))
        throw Error("Candidate entries must identify existing bundled instruments");
      await Promise.all(candidate.entries.map(async entry => {
        if (!/^graphs\/[a-z0-9-]+\.json\.(?:gz|bin)$/.test(entry.file)) throw Error("Invalid candidate graph path");
        bundle.files[entry.file] = (await readFile(join(directory, entry.file))).toString("base64");
      }));
      audioPaths.clear();
      for (const item of candidate.audio) {
        const stem = "audio/" + item.audioId + ".pcm";
        if ((item.file !== stem + ".gz" && item.file !== stem + ".bin") || !/^audio-[a-f0-9]{64}$/.test(item.audioId))
          throw Error("Invalid candidate recording path");
        audioPaths.add(item.file);
      }
      bundle.index.entries = original.map(item => staged.get(item.id) ?? item);
      const recordings = new Map((bundle.index.audio as RemoteIndex["audio"]).map(item => [item.audioId, item]));
      for (const item of candidate.audio) recordings.set(item.audioId, item);
      bundle.index.audio = [...recordings.values()];
      bundle.developmentAudio = [...audioPaths];
      return "export default " + JSON.stringify(bundle);
    },
    configureServer(server) {
      if (!directory) return;
      server.middlewares.use("/__instrument_samples", (req, res, next) => {
        const key = (req.url ?? "").split("?")[0].slice(1);
        if (!audioPaths.has(key) || req.method !== "GET") return next();
        res.setHeader("Content-Type", "application/octet-stream");
        const stream = createReadStream(join(directory, key));
        stream.on("error", () => { res.statusCode = 404; res.end(); });
        stream.pipe(res);
      });
    },
  };
}
