// Makes sure public/models/ has exactly the MediaPipe pose model the app was tested with
// (pose_landmarker_lite.task, version 1, 5.8 MB). Downloads it when missing and checks its SHA-256
// either way: a different file would silently change every angle. Usage: `npm run fetch-model`
import { createHash } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const URL_ = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public", "models", "pose_landmarker_lite.task");

const SHA256 = "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a";
const sha256 = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

if (existsSync(out)) {
  if (sha256(out) === SHA256) {
    console.log("[fetch-model] model present and verified");
    process.exit(0);
  }
  console.warn("[fetch-model] the model file is not the expected one, downloading it again");
}
mkdirSync(dirname(out), { recursive: true });
console.log("[fetch-model] downloading", URL_);
const res = await fetch(URL_);
if (!res.ok || !res.body) {
  console.error(`[fetch-model] download failed (${res.status}). Download the file manually from\n  ${URL_}\nand save it as ${out}`);
  process.exit(1);
}
await pipeline(Readable.fromWeb(res.body), createWriteStream(out + ".part"));
const got = sha256(out + ".part");
if (got !== SHA256) {
  rmSync(out + ".part");
  console.error(`[fetch-model] checksum mismatch: expected ${SHA256}, got ${got}`);
  process.exit(1);
}
renameSync(out + ".part", out);
console.log(`[fetch-model] saved ${(statSync(out).size / 1e6).toFixed(1)} MB -> ${out}`);
