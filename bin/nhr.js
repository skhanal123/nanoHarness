#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const pkgDir = dirname(fileURLToPath(import.meta.url));
const { engines } = JSON.parse(
  readFileSync(join(pkgDir, "../package.json"), "utf8"),
);
const requiredNode = engines?.node ?? ">=20";

function nodeMajor(version) {
  return parseInt(version.split(".")[0], 10);
}

function minMajorFromRange(range) {
  const m = /^>=\s*(\d+)/.exec(String(range).trim());
  return m ? parseInt(m[1], 10) : null;
}

const minMajor = minMajorFromRange(requiredNode);
const major = nodeMajor(process.versions.node);
if (minMajor !== null && major < minMajor) {
  console.error(
    `nhr: Node.js ${process.versions.node} is not supported. nanoHarness requires Node.js ${requiredNode}.`,
  );
  console.error("Install a supported Node version from https://nodejs.org/ and try again.");
  process.exit(1);
}

import { register } from "tsx/esm/api";

register();
await import("../src/main.ts");
