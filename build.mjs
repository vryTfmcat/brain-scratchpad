import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";

const root = import.meta.dirname;
const distDir = path.join(root, "dist");
const deployDir = process.env.OBSIDIAN_VAULT &&
  path.resolve(process.env.OBSIDIAN_VAULT, ".obsidian", "plugins", "brain-scratchpad");
const shouldDeploy = process.argv.includes("--deploy");

await mkdir(distDir, { recursive: true });

await build({
  entryPoints: [path.join(root, "src/main.ts")],
  outfile: path.join(distDir, "main.js"),
  bundle: true,
  minify: true,
  platform: "node",
  target: "es2022",
  format: "cjs",
  external: ["obsidian"],
});

await copyFile(path.join(root, "manifest.json"), path.join(distDir, "manifest.json"));
await copyFile(path.join(root, "styles.css"), path.join(distDir, "styles.css"));

if (shouldDeploy) {
  if (!deployDir) throw new Error("Set OBSIDIAN_VAULT to your vault directory.");
  await mkdir(deployDir, { recursive: true });
  await copyFile(path.join(distDir, "main.js"), path.join(deployDir, "main.js"));
  await copyFile(path.join(distDir, "manifest.json"), path.join(deployDir, "manifest.json"));
  await copyFile(path.join(distDir, "styles.css"), path.join(deployDir, "styles.css"));
  console.log(`Deployed brain-scratchpad to ${deployDir}`);
} else {
  console.log(`Built brain-scratchpad in ${distDir}`);
}
