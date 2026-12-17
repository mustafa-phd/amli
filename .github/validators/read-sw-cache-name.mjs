import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const targetFile = process.argv[2] || "sw.js";
const source = readFileSync(resolve(targetFile), "utf8");
const match = source.match(/const CACHE_NAME = ["']([^"']+)["']/);
if (!match) {
  console.error(`CACHE_NAME not found in ${targetFile}`);
  process.exit(1);
}
process.stdout.write(match[1]);
