import { defineConfig, loadEnv } from "vite";
import { readdir, readFile, cp, access } from "node:fs/promises";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { studioOffline } from "./tools/studio-offline";
import { instrumentCandidate } from "./tools/instrumentCandidate";
let externalEmotionMap = false;
export default defineConfig(({ command, mode }) => ({
  publicDir: 'public',
  build: { copyPublicDir: false },
  plugins: [
    instrumentCandidate(loadEnv(mode, process.cwd(), "MOMO_"), command),
    react(),
    {
      name: "soundforge-public-files",
      apply: "build",
      configResolved(config) {
        externalEmotionMap = Boolean(config.env.VITE_EMOTION_MAP_BASE?.trim());
      },
      async writeBundle({dir}) {
        if (externalEmotionMap) return;
        const pack = new URL("./public/emotion-map/cowen-2020-v1/", import.meta.url);
        try { await access(pack); }
        catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return; throw error; }
        await cp(pack, resolve(dir!, "emotion-map/cowen-2020-v1"), {recursive:true});
      },
      async generateBundle() {
        // Old local sound-library mirrors may still exist in other checkouts.
        const notices: string[] = [];
        for (const library of ["supercollider", "fluidsynth"]) {
          const dir = "licenses/" + library + "/";
          for (const file of await readdir(new URL("./public/" + dir, import.meta.url))) notices.push(dir + file);
        }
        for (const fileName of [...notices,"favicon.svg", "wechat-appreciation.png", "ai/momo-sound-forge.zip"]) {
          const source = await readFile(new URL("./public/" + fileName, import.meta.url));
          this.emitFile({ type: "asset", fileName, source });
        }
      },
    },
    studioOffline(),
  ],
  optimizeDeps: { exclude: ["@ffmpeg/ffmpeg", "@ffmpeg/util"] },
  base: "./",
}));
