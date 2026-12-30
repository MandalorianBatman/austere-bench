// Replays the recorded run against the installed tools, without a model or a browser:
// the pinned versions must still give what results.json says they gave.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { BENCH, STATE } from "../lib/paths.ts";
import { applySearchReplace, captureGuidance, fencedBlock } from "../lib/prompts.ts";
import { austereAnchor, austereCheck, austerePatch, factsFound } from "../lib/validate.ts";
import { writeReport } from "../report.ts";
import type { Results, Trial } from "../report.ts";
import { TASKS } from "../tasks.ts";

const results: Results = JSON.parse(
  fs.readFileSync(path.join(BENCH, "results", "results.json"), "utf8"),
);
const trials = results.trials.filter((t): t is Trial => !t.error);
const austere = trials.filter((t) => t.tool === "austere");
const recorded = (t: Trial, suffix: string) =>
  path.join(BENCH, "results", "pages", t.model, t.task, `${t.tool}-${t.rep}${suffix}`);
const read = (t: Trial, suffix: string) => fs.readFileSync(recorded(t, suffix), "utf8");
const taskOf = (t: Trial) => TASKS.find((task) => task.id === t.task)!;

test("the installed tools are the versions that were measured", () => {
  const guidance = captureGuidance();
  assert.deepEqual(
    { austere: guidance.austere.version, lavish: guidance.lavish.version },
    results.meta.versions,
  );
  for (const task of TASKS)
    for (const tool of [guidance.austere, guidance.lavish])
      assert.ok(tool.system(task).length > 10_000, task.id);
});

test("the report rebuilds the committed tables and chart exactly", () => {
  const files = ["README.md", "benchmark.svg", "results/summary.md"].map((f) =>
    path.join(BENCH, f),
  );
  const before = files.map((f) => fs.readFileSync(f, "utf8"));
  writeReport();
  const after = files.map((f) => fs.readFileSync(f, "utf8"));
  files.forEach((f, i) => fs.writeFileSync(f, before[i]));
  assert.deepEqual(after, before);
});

test("every recorded page keeps its facts", () => {
  for (const t of trials)
    assert.equal(factsFound(read(t, ".html"), taskOf(t).facts).length, t.first.facts.found, t.id);
});

test("austere-axi check gives every recorded verdict", async () => {
  assert.ok(austere.length > 0);
  for (const t of austere) {
    const first = await austereCheck(recorded(t, ".html"));
    assert.deepEqual({ ok: first.ok, errors: first.errors }, t.first.valid, t.id);
    if (t.revision.applied.ok) {
      const revised = await austereCheck(recorded(t, ".revised.html"));
      assert.deepEqual({ ok: revised.ok, errors: revised.errors }, t.revision.valid, t.id);
    }
  }
});

// A page with a fix turn was changed before its revision, and a retried edit left no
// page in between, so those trials cannot be replayed from the first page alone.
test("recorded revisions replay to the recorded revised pages", async () => {
  const replayable = trials.filter(
    (t) => !t.fix && t.revision.applied.ok && t.revision.applied.attempts === 1,
  );
  for (const tool of ["austere", "lavish"])
    assert.ok(
      replayable.some((t) => t.tool === tool),
      tool,
    );
  for (const t of replayable) {
    const page = read(t, ".html");
    const reply = read(t, ".revision.txt");
    if (t.tool === "lavish") {
      assert.equal(applySearchReplace(page, reply).text, read(t, ".revised.html"), t.id);
      continue;
    }
    const anchor = austereAnchor(page, taskOf(t).feedback.anchor);
    assert.equal(anchor.statement, t.revision.anchor.statement, t.id);
    assert.ok(page.split("\n")[anchor.line - 1].startsWith(anchor.source.split("\n")[0]), t.id);
    const file = path.join(STATE, `${t.id.replaceAll("/", "_")}.html`);
    fs.writeFileSync(file, page);
    const patch = await austerePatch(file, fencedBlock(reply, ["openui", "", "text"]));
    assert.ok(patch.ok, `${t.id}: ${patch.output}`);
    assert.equal(fs.readFileSync(file, "utf8"), read(t, ".revised.html"), t.id);
  }
});
