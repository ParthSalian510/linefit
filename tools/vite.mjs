/*
 * Starts Vite. Node 26 on Windows can fail with "entropy source strength too weak" when esbuild's
 * WebAssembly build is the first to ask for random numbers, so every Node process here asks once first.
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const warm = fileURLToPath(new URL("./warm-random.cjs", import.meta.url)).replaceAll("\\", "/");
const vite = fileURLToPath(new URL("../node_modules/vite/bin/vite.js", import.meta.url));
const child = spawn(process.execPath, [vite, ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --require "${warm}"` },
});
child.on("exit", (code) => process.exit(code ?? 1));
