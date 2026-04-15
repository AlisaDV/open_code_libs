import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const SUPPORTED_EXTENSIONS = new Set([
  ".js",
  ".jsx",
  ".ts",
  ".tsx",
  ".mjs",
  ".cjs",
]);

const IGNORED_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  ".next",
  ".turbo",
  "coverage",
]);

export function analyzeProject({ rootDir, maxFiles = 250, focus = [] } = {}) {
  const resolvedRoot = path.resolve(rootDir ?? process.cwd());
  const focusTerms = normalizeFocusTerms(focus);
  const filePaths = collectSourceFiles(resolvedRoot).slice(0, maxFiles);
  const files = filePaths.map((filePath) => analyzeFile(resolvedRoot, filePath));
  const knownFiles = new Set(files.map((file) => file.path));

  const filteredFiles = focusTerms.length
    ? files.filter((file) => matchesFocus(file.path, focusTerms))
    : files;

  const includedFilePaths = new Set(filteredFiles.map((file) => file.path));
  const classNodes = [];
  const classEdges = [];
  const fileEdges = [];

  for (const file of filteredFiles) {
    for (const importPath of file.imports) {
      const resolvedImport = resolveImportTarget(file.path, importPath, knownFiles);
      if (focusTerms.length && !includedFilePaths.has(file.path) && !matchesFocus(resolvedImport, focusTerms)) {
        continue;
      }

      fileEdges.push({
        from: file.path,
        to: resolvedImport,
        kind: "imports",
        internal: knownFiles.has(resolvedImport),
      });
    }

    for (const classInfo of file.classes) {
      const qualifiedName = `${file.path}#${classInfo.name}`;
      classNodes.push({
        id: qualifiedName,
        file: file.path,
        name: classInfo.name,
      });

      if (classInfo.extendsName) {
        classEdges.push({
          from: qualifiedName,
          to: classInfo.extendsName,
          kind: "extends",
        });
      }
    }
  }

  const classNodeByName = new Map();

  for (const classNode of classNodes) {
    if (!classNodeByName.has(classNode.name)) {
      classNodeByName.set(classNode.name, classNode.id);
    }
  }

  const resolvedClassEdges = classEdges.map((edge) => ({
    ...edge,
    to: classNodeByName.get(edge.to) ?? edge.to,
    resolved: classNodeByName.has(edge.to),
  }));

  return {
    rootDir: resolvedRoot,
    focus: focusTerms,
    files: filteredFiles,
    fileEdges,
    classNodes,
    classEdges: resolvedClassEdges,
    summary: {
      fileCount: filteredFiles.length,
      dependencyCount: fileEdges.length,
      classCount: classNodes.length,
      inheritanceCount: resolvedClassEdges.length,
    },
  };
}

export function analyzeFile(rootDir, absoluteFilePath) {
  const content = fs.readFileSync(absoluteFilePath, "utf8");
  const relativePath = normalizePath(path.relative(rootDir, absoluteFilePath));

  return {
    path: relativePath,
    type: detectFileKind(relativePath),
    imports: extractImports(content),
    classes: extractClasses(content),
  };
}

export function createDependencyDiagram(analysis) {
  const lines = ["flowchart LR"];
  const fileIds = new Map();

  for (const file of analysis.files) {
    const id = toNodeId(`file:${file.path}`);
    fileIds.set(file.path, id);
    lines.push(`  ${id}[\"${escapeLabel(file.path)}\"]`);
  }

  for (const edge of analysis.fileEdges) {
    const fromId = fileIds.get(edge.from);
    const targetId = fileIds.get(edge.to) ?? toNodeId(`external:${edge.to}`);

    if (!fromId) {
      continue;
    }

    if (!fileIds.has(edge.to)) {
      lines.push(`  ${targetId}((\"${escapeLabel(edge.to)}\"))`);
    }

    lines.push(`  ${fromId} -->|imports| ${targetId}`);
  }

  for (const classNode of analysis.classNodes) {
    const id = toNodeId(`class:${classNode.id}`);
    const fileId = fileIds.get(classNode.file);
    lines.push(`  ${id}[\"${escapeLabel(classNode.name)}\"]`);
    if (fileId) {
      lines.push(`  ${fileId} -.contains.-> ${id}`);
    }
  }

  for (const edge of analysis.classEdges) {
    const fromId = toNodeId(`class:${edge.from}`);
    const toId = edge.resolved ? toNodeId(`class:${edge.to}`) : toNodeId(`inherit:${edge.to}`);

    if (!edge.resolved) {
      lines.push(`  ${toId}[\"${escapeLabel(edge.to)}\"]`);
    }

    lines.push(`  ${fromId} -.extends.-> ${toId}`);
  }

  return dedupeDiagramLines(lines).join("\n");
}

export function createChangeDiagram(changes = []) {
  const lines = ["flowchart TB", "  root([\"Change Set\"])"];

  for (const change of changes) {
    const status = normalizeChangeType(change.type);
    const nodeId = toNodeId(`change:${change.path}`);
    const label = `${change.path}\\n${status}${change.summary ? `: ${change.summary}` : ""}`;
    const shape = status === "deleted" ? `([\"${escapeLabel(label)}\"])` : `[\"${escapeLabel(label)}\"]`;

    lines.push(`  ${nodeId}${shape}`);
    lines.push(`  root -->|${status}| ${nodeId}`);
  }

  return dedupeDiagramLines(lines).join("\n");
}

export function createHtmlReport({ title = "Code Visual Report", diagrams = [], metadata = null } = {}) {
  const sections = diagrams
    .map(
      (diagram) => `
      <section class="card">
        <h2>${escapeHtml(diagram.title)}</h2>
        <pre class="mermaid">${escapeHtml(diagram.mermaid)}</pre>
      </section>`
    )
    .join("\n");

  const metadataSection = metadata
    ? `<section class="card meta"><h2>Summary</h2><pre>${escapeHtml(JSON.stringify(metadata, null, 2))}</pre></section>`
    : "";

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
    <script src="https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js"></script>
    <script>
      mermaid.initialize({ startOnLoad: true, theme: "neutral" });
    </script>
    <style>
      :root {
        color-scheme: light dark;
        font-family: Inter, ui-sans-serif, system-ui, sans-serif;
        background: #0b1020;
        color: #e8edf7;
      }
      body {
        margin: 0;
        padding: 32px;
        background:
          radial-gradient(circle at top, rgba(59, 130, 246, 0.18), transparent 30%),
          linear-gradient(180deg, #0b1020 0%, #121933 100%);
      }
      h1 {
        margin-top: 0;
        font-size: 28px;
      }
      .grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
        gap: 20px;
      }
      .card {
        background: rgba(16, 24, 48, 0.84);
        border: 1px solid rgba(148, 163, 184, 0.18);
        border-radius: 18px;
        padding: 20px;
        box-shadow: 0 18px 60px rgba(0, 0, 0, 0.25);
        overflow: auto;
      }
      .card h2 {
        margin: 0 0 16px;
        font-size: 18px;
      }
      .card pre {
        white-space: pre-wrap;
      }
      .mermaid {
        background: rgba(255, 255, 255, 0.96);
        border-radius: 12px;
        padding: 12px;
      }
      .meta pre {
        background: rgba(2, 6, 23, 0.45);
        border-radius: 12px;
        padding: 12px;
      }
      @media (max-width: 640px) {
        body {
          padding: 16px;
        }
      }
    </style>
  </head>
  <body>
    <h1>${escapeHtml(title)}</h1>
    <div class="grid">${metadataSection}${sections}</div>
  </body>
</html>`;
}

export function loadChangesFromFile(changesFilePath) {
  if (!changesFilePath) {
    return [];
  }

  const resolvedPath = path.resolve(changesFilePath);
  const content = fs.readFileSync(resolvedPath, "utf8");
  const data = JSON.parse(content);

  if (!Array.isArray(data)) {
    throw new Error("Changes file must contain an array.");
  }

  return data.map(normalizeChangeEntry);
}

export function getGitChanges({ rootDir, ref = "", includeUntracked = true } = {}) {
  const resolvedRoot = path.resolve(rootDir ?? process.cwd());
  const changes = new Map();

  if (ref) {
    const output = runGit(["diff", "--name-status", ref, "--"], resolvedRoot);
    mergeGitNameStatus(changes, output);
    return [...changes.values()].sort(sortByPath);
  }

  mergeGitNameStatus(changes, runGit(["diff", "--name-status", "--"], resolvedRoot));
  mergeGitNameStatus(changes, runGit(["diff", "--cached", "--name-status", "--"], resolvedRoot));

  if (includeUntracked) {
    const untracked = runGit(["ls-files", "--others", "--exclude-standard"], resolvedRoot);
    for (const line of splitLines(untracked)) {
      changes.set(line, normalizeChangeEntry({ path: line, type: "added", summary: "Untracked file" }));
    }
  }

  return [...changes.values()].sort(sortByPath);
}

export function buildReport({
  rootDir,
  title = "Code Visual Report",
  focus = [],
  maxFiles = 250,
  changes = [],
} = {}) {
  const analysis = analyzeProject({ rootDir, focus, maxFiles });
  const dependencyDiagram = createDependencyDiagram(analysis);
  const changeDiagram = createChangeDiagram(changes);
  const payload = {
    title,
    analysis,
    changes,
    diagrams: {
      dependencies: dependencyDiagram,
      changes: changeDiagram,
    },
  };

  return {
    ...payload,
    html: createHtmlReport({
      title,
      metadata: {
        rootDir: analysis.rootDir,
        focus: analysis.focus,
        summary: analysis.summary,
        changeCount: changes.length,
      },
      diagrams: [
        { title: "Dependencies", mermaid: dependencyDiagram },
        { title: "Changes", mermaid: changeDiagram },
      ],
    }),
  };
}

export function parseFocusValue(value) {
  if (!value) {
    return [];
  }

  return String(value)
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function collectSourceFiles(rootDir) {
  const entries = fs.readdirSync(rootDir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const entryPath = path.join(rootDir, entry.name);

    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) {
        files.push(...collectSourceFiles(entryPath));
      }
      continue;
    }

    if (SUPPORTED_EXTENSIONS.has(path.extname(entry.name))) {
      files.push(entryPath);
    }
  }

  return files;
}

function extractImports(content) {
  const imports = new Set();
  const strippedContent = stripTemplateStringsAndComments(content);

  for (const match of strippedContent.matchAll(/import\s+[^"'`]*?["']([^"']+)["']/g)) {
    imports.add(match[1]);
  }

  for (const match of strippedContent.matchAll(/import\s*\(\s*["']([^"']+)["']\s*\)/g)) {
    imports.add(match[1]);
  }

  for (const match of strippedContent.matchAll(/require\(\s*["']([^"']+)["']\s*\)/g)) {
    imports.add(match[1]);
  }

  return [...imports].sort();
}

function extractClasses(content) {
  const classes = [];
  const strippedContent = stripTemplateStringsAndComments(content);

  for (const match of strippedContent.matchAll(/class\s+([A-Za-z0-9_$]+)(?:\s+extends\s+([A-Za-z0-9_$.]+))?/g)) {
    classes.push({
      name: match[1],
      extendsName: match[2] ?? "",
    });
  }

  return classes;
}

function stripTemplateStringsAndComments(content) {
  return content
    .replace(/`(?:\\[\s\S]|[^`])*`/g, "``")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function detectFileKind(filePath) {
  if (filePath.endsWith(".test.js") || filePath.endsWith(".spec.js") || filePath.endsWith(".test.ts") || filePath.endsWith(".spec.ts")) {
    return "test";
  }

  if (filePath.endsWith(".tsx") || filePath.endsWith(".jsx")) {
    return "component";
  }

  return "script";
}

function resolveImportTarget(fromFilePath, importPath, knownFiles) {
  if (!importPath.startsWith(".")) {
    return importPath;
  }

  const baseDir = path.posix.dirname(fromFilePath);
  const normalizedBase = baseDir === "." ? "" : `${baseDir}/`;
  const joined = path.posix.normalize(`${normalizedBase}${importPath}`);
  const candidates = [
    joined,
    ...[...SUPPORTED_EXTENSIONS].map((extension) => `${joined}${extension}`),
    ...[...SUPPORTED_EXTENSIONS].map((extension) => `${joined}/index${extension}`),
  ];

  for (const candidate of candidates) {
    if (knownFiles.has(candidate)) {
      return candidate;
    }
  }

  return importPath;
}

function normalizeChangeType(value) {
  const normalized = String(value ?? "modified").toLowerCase();
  if (normalized === "added" || normalized === "deleted" || normalized === "modified" || normalized === "renamed") {
    return normalized;
  }
  return "modified";
}

function normalizeChangeEntry(entry) {
  return {
    path: normalizePath(String(entry.path ?? "unknown")),
    type: normalizeChangeType(entry.type),
    summary: entry.summary ? String(entry.summary) : "",
  };
}

function dedupeDiagramLines(lines) {
  return [...new Set(lines)];
}

function normalizePath(filePath) {
  return filePath.split(path.sep).join("/");
}

function toNodeId(value) {
  return value.replace(/[^A-Za-z0-9_]/g, "_");
}

function escapeLabel(value) {
  return String(value).replace(/"/g, "#quot;");
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function runGit(args, workdir) {
  try {
    return execFileSync("git", args, {
      cwd: workdir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    const stderr = error.stderr?.toString().trim();
    throw new Error(stderr || `Git command failed: git ${args.join(" ")}`);
  }
}

function mergeGitNameStatus(changes, output) {
  for (const line of splitLines(output)) {
    const [statusToken, ...pathParts] = line.split(/\s+/);
    if (!statusToken || pathParts.length === 0) {
      continue;
    }

    if (statusToken.startsWith("R")) {
      const renameParts = pathParts.map((item) => normalizePath(item));
      const newPath = renameParts[renameParts.length - 1];
      changes.set(newPath, normalizeChangeEntry({ path: newPath, type: "renamed", summary: `Renamed from ${renameParts[0]}` }));
      continue;
    }

    const filePath = normalizePath(pathParts.join(" "));
    changes.set(filePath, normalizeChangeEntry({ path: filePath, type: statusToChangeType(statusToken) }));
  }
}

function statusToChangeType(statusToken) {
  const code = statusToken[0];
  if (code === "A" || code === "?") {
    return "added";
  }
  if (code === "D") {
    return "deleted";
  }
  if (code === "R") {
    return "renamed";
  }
  return "modified";
}

function splitLines(value) {
  return String(value)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function normalizeFocusTerms(focus) {
  return (Array.isArray(focus) ? focus : [focus])
    .flatMap((item) => parseFocusValue(item))
    .map((item) => item.toLowerCase());
}

function matchesFocus(value, focusTerms) {
  const normalized = String(value).toLowerCase();
  return focusTerms.some((term) => normalized.includes(term));
}

function sortByPath(left, right) {
  return left.path.localeCompare(right.path);
}
