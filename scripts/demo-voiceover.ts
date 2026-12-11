/**
 * Synthesize the demo narration with a neural voice (Microsoft Edge TTS, no key)
 * and record each segment's duration for the recorder to align chapters.
 *
 * Run: npx tsx scripts/demo-voiceover.ts
 * Output: tmp/demo-video/vo/<n>.mp3 and tmp/demo-video/vo/timings.json
 */

import "./load-env";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
// Optional tooling: installed with `npm install --no-save msedge-tts ffprobe-static`.
const { MsEdgeTTS, OUTPUT_FORMAT } = require("msedge-tts") as {
  MsEdgeTTS: new () => {
    setMetadata: (voice: string, format: string) => Promise<void>;
    toFile: (dir: string, name: string, text: string) => Promise<unknown>;
  };
  OUTPUT_FORMAT: { AUDIO_24KHZ_96KBITRATE_MONO_MP3: string };
};
const ffprobePath = require("ffprobe-static").path as string;

const VOICE = process.env.DEMO_VOICE ?? "en-ZA-LukeNeural";
const OUT = path.join(process.cwd(), "tmp", "demo-video", "vo");
const SCRIPT = path.join(process.cwd(), "scripts", "demo-narration.json");

interface Segment {
  chapter: string;
  text: string;
}

function durationMs(file: string): number {
  const result = spawnSync(
    ffprobePath,
    ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file],
    { encoding: "utf8" }
  );
  const seconds = Number.parseFloat((result.stdout ?? "").trim());
  if (!Number.isFinite(seconds)) throw new Error(`could not read duration of ${file}`);
  return Math.round(seconds * 1000);
}

async function main() {
  const segments = JSON.parse(fs.readFileSync(SCRIPT, "utf8")) as Segment[];
  fs.mkdirSync(OUT, { recursive: true });

  const tts = new MsEdgeTTS();
  await tts.setMetadata(VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);

  const timings: Array<Segment & { file: string; durationMs: number }> = [];
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    const scratch = path.join(OUT, `scratch-${index}`);
    fs.mkdirSync(scratch, { recursive: true });
    // Signature: toFile(outputDirectory, text). The file is `audio.mp3`.
    await tts.toFile(scratch, segment.text);
    // msedge-tts writes `audio.mp3` inside the output directory.
    const produced = path.join(scratch, "audio.mp3");
    if (!fs.existsSync(produced)) throw new Error(`no audio for segment ${index}`);
    const target = path.join(OUT, `${index}.mp3`);
    fs.copyFileSync(produced, target);
    fs.rmSync(scratch, { recursive: true, force: true });
    timings.push({ ...segment, file: target, durationMs: durationMs(target) });
    console.log(`${index + 1}/${segments.length}  ${(timings[index].durationMs / 1000).toFixed(1)}s  ${segment.chapter}`);
  }

  fs.writeFileSync(path.join(OUT, "timings.json"), JSON.stringify(timings, null, 2));
  console.log(`wrote ${path.join(OUT, "timings.json")}`);
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
