import { defineConfig } from "vite";
import { readdir, readFile } from "node:fs/promises";
import react from "@vitejs/plugin-react";
import { studioOffline } from "./tools/studio-offline";
export default defineConfig({
  publicDir: 'public',
  build: { copyPublicDir: false },
  plugins: [
    react(),
    {
      name: "soundforge-public-files",
      apply: "build",
      async generateBundle() {
        // Old local sound-library mirrors may still exist in other checkouts.
        const scNotices=(await readdir(new URL("./public/licenses/supercollider/",import.meta.url))).map(name=>"licenses/supercollider/"+name);
        for (const fileName of [...scNotices,"favicon.svg", "wechat-appreciation.png", "ai/momo-sound-forge.zip"]) {
          const source = await readFile(new URL("./public/" + fileName, import.meta.url));
          this.emitFile({ type: "asset", fileName, source });
        }
      },
    },
    studioOffline(),
  ],
  optimizeDeps: { exclude: ["@ffmpeg/ffmpeg", "@ffmpeg/util"] },
  base: "./",
});
