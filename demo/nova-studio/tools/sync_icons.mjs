#!/usr/bin/env node
// List the icon names from apps/orbit-kit/icons.md (lines "- icon-name").
import { readFileSync } from "node:fs";

const text = readFileSync(new URL("../apps/orbit-kit/icons.md", import.meta.url), "utf8");
const names = text.split("\n").filter((l) => l.startsWith("- ")).map((l) => l.slice(2).split(" ")[0]);
console.log(`${names.length} icons: ${names.join(", ")}`);
