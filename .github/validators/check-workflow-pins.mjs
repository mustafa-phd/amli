import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PINNED_SHA_RE = /^[^@\s]+@[0-9a-f]{40}$/;

function extractUsesValue(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return "";

  const quote = trimmed[0];
  if (quote === '"' || quote === "'") {
    const endIdx = trimmed.indexOf(quote, 1);
    return endIdx !== -1 ? trimmed.slice(1, endIdx).trim() : trimmed.slice(1).trim();
  }

  return trimmed.replace(/\s+#.*$/, "").trim();
}

export function validateWorkflowPins(workflowsDir = ".github/workflows") {
  const absDir = resolve(workflowsDir);
  const files = readdirSync(absDir)
    .filter(f => f.endsWith(".yml") || f.endsWith(".yaml"))
    .sort();

  const errors = [];
  let checkedExternal = 0;
  let allowedLocal = 0;

  if (files.length === 0) {
    errors.push(`No workflow YAML files found in ${workflowsDir}`);
  }

  for (const file of files) {
    const filePath = join(absDir, file);
    const displayPath = join(workflowsDir, file);
    const lines = readFileSync(filePath, "utf8").split(/\r?\n/);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*#/.test(line)) continue;

      const match = line.match(/^\s*(?:-\s*)?uses:\s*(.+)$/);
      if (!match) continue;

      const ref = extractUsesValue(match[1]);
      if (!ref) {
        errors.push(`${displayPath}:${i + 1} has empty uses: directive`);
        continue;
      }

      if (ref.startsWith("./")) {
        allowedLocal++;
        continue;
      }

      checkedExternal++;
      if (!PINNED_SHA_RE.test(ref)) {
        errors.push(
          `${displayPath}:${i + 1} unpinned external action "${ref}" (expected 40-character lowercase hex commit SHA @[0-9a-f]{40})`
        );
      }
    }
  }

  return {
    ok: errors.length === 0,
    filesChecked: files.length,
    checkedExternal,
    allowedLocal,
    errors
  };
}

const isDirectRun =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const dir = process.argv[2] || ".github/workflows";
  const result = validateWorkflowPins(dir);
  if (!result.ok) {
    console.error(
      `Workflow SHA pinning check FAILED (${result.errors.length} error(s)):\n - ${result.errors.join("\n - ")}`
    );
    process.exit(1);
  }
  console.log(
    `Workflow SHA pinning OK: ${result.filesChecked} workflow file(s), ${result.checkedExternal} pinned external action(s), ${result.allowedLocal} local reusable workflow/action reference(s)`
  );
}
