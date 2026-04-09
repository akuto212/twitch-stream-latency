import { copyFile, mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";

const rootDir = process.cwd();
const distDir = resolve(rootDir, "dist");

await rm(distDir, { recursive: true, force: true });
await mkdir(distDir, { recursive: true });

const result = await Bun.build({
  entrypoints: [resolve(rootDir, "src/content.ts"), resolve(rootDir, "src/page.ts")],
  outdir: distDir,
  target: "browser",
  format: "iife",
  minify: false
});

if (!result.success) {
  for (const log of result.logs) {
    console.error(log);
  }

  process.exit(1);
}

await copyFile(resolve(rootDir, "public/manifest.json"), resolve(distDir, "manifest.json"));

console.log("Built extension into dist/");
