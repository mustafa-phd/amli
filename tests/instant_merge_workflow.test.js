import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const WORKFLOW_PATH = path.join(ROOT, ".github", "workflows", "instant-merge.yml");

function getTopLevelSection(yaml, key) {
  const lines = yaml.split(/\r?\n/);
  const start = lines.findIndex((line) => line === `${key}:` || line.startsWith(`${key}: `));
  assert.notEqual(start, -1, `Expected top-level section '${key}:' in workflow`);

  const sectionLines = [lines[start]];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.length > 0 && !/^\s/.test(line) && !line.startsWith("#")) {
      break;
    }
    sectionLines.push(line);
  }
  return sectionLines.join("\n");
}

function getJobSection(jobsYaml, jobName) {
  const lines = jobsYaml.split(/\r?\n/);
  const start = lines.findIndex((line) => line === `  ${jobName}:`);
  assert.notEqual(start, -1, `Expected job '${jobName}' under jobs:`);

  const jobLines = [lines[start]];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (/^  [A-Za-z0-9_-]+:/.test(line)) {
      break;
    }
    jobLines.push(line);
  }
  return jobLines.join("\n");
}

test("instant-merge workflow sets read-only workflow-level permissions", () => {
  assert.ok(fs.existsSync(WORKFLOW_PATH), ".github/workflows/instant-merge.yml must exist");
  const workflow = fs.readFileSync(WORKFLOW_PATH, "utf8");
  const topPermissions = getTopLevelSection(workflow, "permissions");

  assert.match(
    topPermissions,
    /^\s+contents:\s*read\s*$/m,
    "Workflow-level permissions must grant contents: read"
  );
  assert.doesNotMatch(
    topPermissions,
    /:\s*write\b/,
    "Workflow-level permissions must not grant any write permissions"
  );
});

test("instant-merge workflow defines a read-only test job running npm test and package.json validators", () => {
  const workflow = fs.readFileSync(WORKFLOW_PATH, "utf8");
  const jobsSection = getTopLevelSection(workflow, "jobs");
  const testJob = getJobSection(jobsSection, "test");

  assert.match(testJob, /^\s+contents:\s*read\s*$/m, "test job must use contents: read");
  assert.doesNotMatch(testJob, /:\s*write\b/, "test job must not request write permissions");
  assert.match(testJob, /uses:\s*actions\/checkout@/, "test job must check out the pull request");
  assert.match(testJob, /\bnpm test\b/, "test job must run npm test");

  const expectedValidators = [
    "lint:localization",
    "validate:citations",
    "validate:citations-catalog",
    "validate:catalog",
    "validate:windows",
    "validate:timing-windows",
    "validate:when-tags",
    "validate:schedule",
  ];
  for (const script of expectedValidators) {
    assert.match(
      testJob,
      new RegExp(`npm run ${script.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`),
      `test job must run 'npm run ${script}'`
    );
  }
});

test("instant-merge workflow gates merge job on needs: test, scoped write permissions, actor/draft/repo/label guard, and --auto", () => {
  const workflow = fs.readFileSync(WORKFLOW_PATH, "utf8");
  const jobsSection = getTopLevelSection(workflow, "jobs");
  const mergeJob = getJobSection(jobsSection, "merge");

  assert.match(
    mergeJob,
    /^\s+needs:\s*(\[.*test.*\]|test)\s*$/m,
    "merge job must depend on the test job via needs: test"
  );

  assert.match(mergeJob, /^\s+permissions:\s*$/m, "merge job must declare job-scoped permissions");
  assert.match(mergeJob, /^\s+contents:\s*write\s*$/m, "merge job must declare contents: write");
  assert.match(mergeJob, /^\s+pull-requests:\s*write\s*$/m, "merge job must declare pull-requests: write");

  assert.match(mergeJob, /^\s+if:/m, "merge job must define a job-level if: condition");
  assert.match(
    mergeJob,
    /!github\.event\.pull_request\.draft/,
    "merge job if: condition must exclude draft pull requests"
  );
  assert.match(
    mergeJob,
    /github\.event\.pull_request\.head\.repo\.full_name\s*==\s*github\.repository/,
    "merge job if: condition must restrict to same-repository pull requests"
  );
  assert.match(
    mergeJob,
    /github\.actor/,
    "merge job if: condition must restrict to allowlisted actor"
  );
  assert.match(
    mergeJob,
    /github\.event\.pull_request\.user\.login/,
    "merge job if: condition must restrict to allowlisted PR author"
  );
  assert.match(
    mergeJob,
    /github\.event\.pull_request\.labels\.\*\.name/,
    "merge job if: condition must require an explicit opt-in label"
  );

  const ghMergeLines = mergeJob
    .split(/\r?\n/)
    .filter((line) => /\bgh\s+pr\s+merge\b/.test(line));
  assert.ok(ghMergeLines.length > 0, "merge job must invoke gh pr merge");
  for (const line of ghMergeLines) {
    assert.match(
      line,
      /\bgh\s+pr\s+merge\b[^\n]*--auto\b/,
      "gh pr merge must pass --auto so GitHub enforces branch protection and required approvals"
    );
  }
});
