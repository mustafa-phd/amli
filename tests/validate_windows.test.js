import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const UNIFIED_SCRIPT = path.join(ROOT, "scripts", "validate_windows.py");
const EXEC_WRAPPER = path.join(ROOT, "scripts", "validate_execution_windows.py");
const TIMING_WRAPPER = path.join(ROOT, "scripts", "validate_timing_windows.py");
const DATA_PATH = path.join(ROOT, "data", "mafatih_full.json");
const INDEX_PATH = path.join(ROOT, "data", "mafatih_index.json");
const TIMING_PATH = path.join(ROOT, "data", "timing_windows.json");

function runPy(script, args = []) {
  return spawnSync("python3", [script, ...args], {
    cwd: ROOT,
    encoding: "utf8",
  });
}

test("validate_windows.py --mode execution matches validate_execution_windows.py in JSON and text modes", () => {
  const unifiedJson = runPy(UNIFIED_SCRIPT, ["--mode", "execution", "--check-split", "--json"]);
  const wrapperJson = runPy(EXEC_WRAPPER, ["--check-split", "--json"]);
  assert.equal(unifiedJson.status, 0, unifiedJson.stderr);
  assert.equal(wrapperJson.status, 0, wrapperJson.stderr);
  assert.equal(unifiedJson.stdout, wrapperJson.stdout);

  const report = JSON.parse(unifiedJson.stdout);
  assert.equal(report.ok, true);
  assert.equal(report.error_count, 0);
  assert.equal(typeof report.summary.total, "number");
  assert.equal("total_entries" in report.summary, false);

  const unifiedText = runPy(UNIFIED_SCRIPT, ["--mode", "execution", "--check-split"]);
  const wrapperText = runPy(EXEC_WRAPPER, ["--check-split"]);
  assert.equal(unifiedText.status, 0, unifiedText.stderr);
  assert.equal(wrapperText.status, 0, wrapperText.stderr);
  assert.equal(unifiedText.stdout, wrapperText.stdout);
  assert.match(unifiedText.stdout, /^OK: execution_window validated across \d+ entries/);
});

test("validate_windows.py --mode timing matches validate_timing_windows.py in JSON and text modes", () => {
  const unifiedJson = runPy(UNIFIED_SCRIPT, ["--mode", "timing", "--json"]);
  const wrapperJson = runPy(TIMING_WRAPPER, ["--json"]);
  assert.equal(unifiedJson.status, 0, unifiedJson.stderr);
  assert.equal(wrapperJson.status, 0, wrapperJson.stderr);
  assert.equal(unifiedJson.stdout, wrapperJson.stdout);

  const report = JSON.parse(unifiedJson.stdout);
  assert.equal(report.ok, true);
  assert.equal(report.error_count, 0);
  assert.equal(typeof report.summary.total_entries, "number");
  assert.equal(report.summary.mapped_entries, report.summary.total_entries);
  assert.equal("total" in report.summary, false);

  const unifiedText = runPy(UNIFIED_SCRIPT, ["--mode", "timing"]);
  const wrapperText = runPy(TIMING_WRAPPER, []);
  assert.equal(unifiedText.status, 0, unifiedText.stderr);
  assert.equal(wrapperText.status, 0, wrapperText.stderr);
  assert.equal(unifiedText.stdout, wrapperText.stdout);
  assert.match(
    unifiedText.stdout,
    /^OK: timing_windows\.json validated with 1-to-1 parity across \d+ entries/
  );
});

test("validate_windows.py rejects missing --mode and incompatible flag combinations", () => {
  const invalidCalls = [
    [],
    ["--mode", "timing", "--check-split"],
    ["--mode", "timing", "--index", INDEX_PATH],
    ["--mode", "execution", "--timing", TIMING_PATH],
  ];

  for (const args of invalidCalls) {
    const res = runPy(UNIFIED_SCRIPT, args);
    assert.notEqual(res.status, 0, `Expected non-zero exit for args: ${args.join(" ")}`);
    assert.ok(res.stderr.length > 0, `Expected error message on stderr for args: ${args.join(" ")}`);
  }
});

test("validate_windows.py emits expected failure headers and error categories in both modes", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "amli-vw-"));
  try {
    const badDataPath = path.join(tmpDir, "mafatih_full.json");
    const items = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
    items.find((x) => x.id === 306).execution_window.start_anchor = "bad_anchor";
    fs.writeFileSync(badDataPath, JSON.stringify(items), "utf8");

    const execFail = runPy(UNIFIED_SCRIPT, ["--mode", "execution", "--data", badDataPath]);
    assert.equal(execFail.status, 1);
    assert.match(execFail.stdout, /^FAIL: \d+ execution_window error\(s\) found:/);
    assert.match(execFail.stdout, /\[invalid_anchor\]/);

    const badTimingPath = path.join(tmpDir, "timing_windows.json");
    const reg = JSON.parse(fs.readFileSync(TIMING_PATH, "utf8"));
    delete reg["238"];
    fs.writeFileSync(badTimingPath, JSON.stringify(reg), "utf8");

    const timingFail = runPy(UNIFIED_SCRIPT, ["--mode", "timing", "--timing", badTimingPath]);
    assert.equal(timingFail.status, 1);
    assert.match(timingFail.stdout, /^FAIL: \d+ timing_windows error\(s\) found:/);
    assert.match(timingFail.stdout, /\[missing_id\]/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Python programmatic interfaces remain exported from validate_windows and both wrappers", () => {
  const pyCheck = `
import sys
sys.path.insert(0, "scripts")
import validate_windows
import validate_execution_windows
import validate_timing_windows

assert validate_execution_windows.validate_execution_windows is validate_windows.validate_execution_windows
assert validate_timing_windows.validate_timing_windows is validate_windows.validate_timing_windows
print("OK")
`;
  const res = spawnSync("python3", ["-c", pyCheck], { cwd: ROOT, encoding: "utf8" });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim(), "OK");
});
