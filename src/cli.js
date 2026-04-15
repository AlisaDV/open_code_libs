#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import {
  buildReport,
  getGitChanges,
  loadChangesFromFile,
  parseFocusValue,
} from "./index.js";

const args = parseArgs(process.argv.slice(2));

if (args.help) {
  process.stdout.write(`${getHelpText()}\n`);
  process.exit(0);
}

const rootDir = path.resolve(args.root ?? process.cwd());
const focus = parseFocusValue(args.focus);
const changes = resolveChanges(args, rootDir);
const report = buildReport({
  rootDir,
  title: args.title ?? "Code Visual Report",
  focus,
  maxFiles: Number(args.maxFiles ?? 250),
  changes,
});

if (args.json || args.format === "json") {
  if (args.out) {
    fs.writeFileSync(path.resolve(args.out), JSON.stringify(report, null, 2), "utf8");
    process.stdout.write(`JSON report written to ${path.resolve(args.out)}\n`);
  } else {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  }
  process.exit(0);
}

const outputPath = path.resolve(args.out ?? path.join(rootDir, "visual-report.html"));
fs.writeFileSync(outputPath, report.html, "utf8");
process.stdout.write(`HTML report written to ${outputPath}\n`);

function resolveChanges(parsedArgs, rootDir) {
  if (parsedArgs.changes) {
    return loadChangesFromFile(parsedArgs.changes);
  }

  if (parsedArgs["git-diff"] === true) {
    return getGitChanges({ rootDir });
  }

  if (typeof parsedArgs["git-diff"] === "string") {
    return getGitChanges({ rootDir, ref: parsedArgs["git-diff"] });
  }

  return [];
}

function parseArgs(argv) {
  const parsed = {};

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const nextValue = argv[index + 1];

    if (!token.startsWith("--")) {
      continue;
    }

    const key = token.slice(2);
    if (!nextValue || nextValue.startsWith("--")) {
      parsed[key] = true;
      continue;
    }

    parsed[key] = nextValue;
    index += 1;
  }

  return parsed;
}

function getHelpText() {
  return `open-code-visual

Usage:
  npx open-code-visual --root . --out visual-report.html
  npx open-code-visual --root . --git-diff
  npx open-code-visual --root . --git-diff main --json
  npx open-code-visual --root . --focus src/api,src/core

Options:
  --root <path>         Project root to analyze
  --out <path>          Output file path
  --title <text>        Report title
  --maxFiles <number>   Maximum files to scan
  --changes <file>      JSON file with changes
  --git-diff [ref]      Use changes from git worktree or diff against ref
  --focus <terms>       Comma-separated path filters
  --json                Print or write JSON report instead of HTML
  --format <type>       html or json
  --help                Show help
`;
}
