import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const BACKEND = process.env.VITE_BACKEND ?? "http://127.0.0.1:8003";

// size and hash of the pose model and the WASM runtime, used by src/lib/download.ts
const heavy: Record<string, { bytes: number; v: string }> = {};
for (const dir of ["public/models", "public/mediapipe/wasm"].map((d) => join(import.meta.dirname, d))) {
  if (!existsSync(dir)) continue;   // the WASM files are copied from node_modules by `npm run dev` / `build`
  for (const f of readdirSync(dir)) {
    const data = readFileSync(join(dir, f));
    heavy[f] = { bytes: data.length, v: createHash("sha256").update(data).digest("hex").slice(0, 10) };
  }
}

export default defineConfig({
  plugins: [react()],
  define: { __HEAVY_FILES__: JSON.stringify(heavy) },
  server: { port: 5175, strictPort: true, proxy: { "/api": BACKEND } },
  preview: { port: 5175, strictPort: true, proxy: { "/api": BACKEND } },
});
