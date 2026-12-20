import test from "node:test";
import assert from "node:assert/strict";
import {
  STARTER_TEMPLATES,
  computeChecklistStats,
  computeProjectComplianceSummary,
  escapeCsvCell,
  evaluateWorkflowValidator,
  exportComplianceCsv,
  findMatchingTemplates,
  mergeTemplateItems,
  normalizeChecklist,
  parseBulkLines,
  reorderItems,
} from "../src/checklistEngine.js";

test("starter templates include 3 ready-to-use templates with required items", () => {
  assert.equal(STARTER_TEMPLATES.length, 3);
  const names = STARTER_TEMPLATES.map((t) => t.name);
  assert.ok(names.includes("Definition of Done (Engineering)"));
  assert.ok(names.includes("Release Readiness"));
  assert.ok(names.includes("Bug Triage"));
  for (const tpl of STARTER_TEMPLATES) {
    assert.ok(tpl.items.some((i) => i.required), `${tpl.name} should have required items`);
  }
});

test("normalizeChecklist trims whitespace, drops blanks, and assigns unique IDs", () => {
  const items = normalizeChecklist([
    { text: "  Unit tests   passing  ", required: true, checked: false },
    { text: "   " },
    { id: "dup", text: "Code review", required: true, checked: true },
    { id: "dup", text: "Docs updated", required: false, checked: false },
  ]);
  assert.equal(items.length, 3);
  assert.equal(items[0].text, "Unit tests passing");
  assert.equal(items[1].id, "dup");
  assert.equal(items[2].id, "dup-2");
  assert.deepEqual(
    items.map((i) => i.position),
    [0, 1, 2]
  );
});

test("computeChecklistStats calculates required vs optional completion accurately", () => {
  const stats = computeChecklistStats([
    { text: "A", required: true, checked: true },
    { text: "B", required: true, checked: false },
    { text: "C", required: false, checked: true },
    { text: "D", required: false, checked: false },
  ]);
  assert.equal(stats.total, 4);
  assert.equal(stats.completed, 2);
  assert.equal(stats.open, 2);
  assert.equal(stats.requiredTotal, 2);
  assert.equal(stats.requiredCompleted, 1);
  assert.equal(stats.requiredOpen, 1);
  assert.equal(stats.optionalTotal, 2);
  assert.equal(stats.optionalCompleted, 1);
  assert.equal(stats.percentComplete, 50);
  assert.equal(stats.allRequiredMet, false);
});

test("computeChecklistStats treats empty checklist as 100% and allRequiredMet", () => {
  const stats = computeChecklistStats([]);
  assert.equal(stats.total, 0);
  assert.equal(stats.percentComplete, 100);
  assert.equal(stats.allRequiredMet, true);
});

test("evaluateWorkflowValidator passes when all required items are checked (even if optional remain open)", () => {
  const res = evaluateWorkflowValidator([
    { text: "Unit tests", required: true, checked: true },
    { text: "Docs", required: false, checked: false },
  ]);
  assert.equal(res.result, true);
  assert.equal(res.remainingRequired, 0);
  assert.equal(res.errorMessage, undefined);
});

test("evaluateWorkflowValidator blocks transition with exact remaining required count and item names", () => {
  const res = evaluateWorkflowValidator([
    { text: "Unit tests passing", required: true, checked: false },
    { text: "Code review approved", required: true, checked: false },
    { text: "Staging deployed", required: true, checked: false },
    { text: "QA sign-off", required: true, checked: false },
    { text: "Optional docs", required: false, checked: false },
  ]);
  assert.equal(res.result, false);
  assert.equal(res.remainingRequired, 4);
  assert.match(res.errorMessage, /4 required checklist items must be completed/);
  assert.match(res.errorMessage, /Unit tests passing, Code review approved, Staging deployed, \+1 more/);
});

test("evaluateWorkflowValidator uses singular wording for 1 remaining required item", () => {
  const res = evaluateWorkflowValidator([
    { text: "Security sign-off", required: true, checked: false },
  ]);
  assert.equal(res.result, false);
  assert.match(res.errorMessage, /1 required checklist item must be completed/);
});

test("parseBulkLines handles checkboxes, required markers, bullets, and ignores headings/blanks", () => {
  const parsed = parseBulkLines(`
    # Definition of Done

    - [ ] *Unit tests passing
    - [x] Peer review complete
    * [X] [REQ] Acceptance criteria verified
    1. Update release notes (required)
    - Plain optional item
  `);
  assert.equal(parsed.length, 5);
  assert.deepEqual(parsed[0], { text: "Unit tests passing", checked: false, required: true });
  assert.deepEqual(parsed[1], { text: "Peer review complete", checked: true, required: false });
  assert.deepEqual(parsed[2], { text: "Acceptance criteria verified", checked: true, required: true });
  assert.deepEqual(parsed[3], { text: "Update release notes", checked: false, required: true });
  assert.deepEqual(parsed[4], { text: "Plain optional item", checked: false, required: false });
});

test("mergeTemplateItems is idempotent and preserves existing checked state", () => {
  const existing = [
    { id: "a", text: "Unit tests passing", checked: true, required: true },
  ];
  const tplItems = [
    { text: "  unit tests   passing ", required: true },
    { text: "Code review approved", required: true },
  ];
  const first = mergeTemplateItems(existing, tplItems);
  assert.equal(first.addedCount, 1);
  assert.equal(first.items.length, 2);
  assert.equal(first.items[0].checked, true);

  const second = mergeTemplateItems(first.items, tplItems);
  assert.equal(second.addedCount, 0);
  assert.equal(second.items.length, 2);
});

test("findMatchingTemplates matches issue types case-insensitively and respects autoApply flag", () => {
  const templates = [
    { id: "1", autoApply: true, issueTypes: ["Bug"], items: [{ text: "Repro", required: true }] },
    { id: "2", autoApply: false, issueTypes: ["Bug"], items: [{ text: "Disabled", required: true }] },
    { id: "3", autoApply: true, issueTypes: ["*"], items: [{ text: "Global", required: false }] },
  ];
  const bugMatches = findMatchingTemplates(templates, "bug");
  assert.deepEqual(bugMatches.map((t) => t.id), ["1", "3"]);

  const storyMatches = findMatchingTemplates(templates, "Story");
  assert.deepEqual(storyMatches.map((t) => t.id), ["3"]);
});

test("reorderItems moves items cleanly and updates positions", () => {
  const items = normalizeChecklist([
    { id: "1", text: "First" },
    { id: "2", text: "Second" },
    { id: "3", text: "Third" },
  ]);
  const reordered = reorderItems(items, 2, 0);
  assert.deepEqual(reordered.map((i) => i.text), ["Third", "First", "Second"]);
  assert.deepEqual(reordered.map((i) => i.position), [0, 1, 2]);
});

test("computeProjectComplianceSummary aggregates ready vs blocked issues", () => {
  const summary = computeProjectComplianceSummary([
    {
      issueKey: "ENG-1",
      items: [
        { text: "Tests", required: true, checked: true },
        { text: "Docs", required: false, checked: false },
      ],
    },
    {
      issueKey: "ENG-2",
      items: [{ text: "Review", required: true, checked: false }],
    },
    {
      issueKey: "ENG-3",
      items: [],
    },
  ]);
  assert.equal(summary.totalIssues, 3);
  assert.equal(summary.issuesWithChecklist, 2);
  assert.equal(summary.fullyCompliantIssues, 1);
  assert.equal(summary.blockedIssues, 1);
  assert.equal(summary.compliancePercent, 50);
});

test("escapeCsvCell and exportComplianceCsv follow RFC 4180 and neutralize formula injection", () => {
  assert.equal(escapeCsvCell("=SUM(A1:A2)"), "'=SUM(A1:A2)");
  assert.equal(escapeCsvCell("+cmd|' /C calc'!A0"), "'+cmd|' /C calc'!A0");
  assert.equal(escapeCsvCell("-1+1"), "'-1+1");
  assert.equal(escapeCsvCell("@HYPERLINK"), "'@HYPERLINK");
  assert.equal(escapeCsvCell('Fix "quote", comma'), '"Fix ""quote"", comma"');

  const csv = exportComplianceCsv([
    {
      issueKey: "ENG-10",
      summary: '=CMD("evil"), fix "bug"',
      issueType: "Bug",
      status: "In Progress",
      items: [
        { text: "Repro", required: true, checked: true },
        { text: "Fix", required: true, checked: false },
      ],
    },
  ]);
  const lines = csv.split("\r\n");
  assert.equal(lines.length, 2);
  assert.ok(lines[0].startsWith("Issue Key,Summary,Issue Type,Status"));
  assert.ok(lines[1].includes("\"'=CMD(\"\"evil\"\"), fix \"\"bug\"\"\""));
  assert.ok(lines[1].endsWith(",2,1,2,1,50%,Blocked"));
});
