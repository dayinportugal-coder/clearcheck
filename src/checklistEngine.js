/**
 * ClearCheck — Pure deterministic checklist & Definition of Done engine.
 * Zero external dependencies; 100% unit-testable.
 */

export const MAX_ITEM_TEXT_LENGTH = 240;

export const STARTER_TEMPLATES = [
  {
    id: "tpl-dod-engineering",
    name: "Definition of Done (Engineering)",
    description: "Standard engineering Definition of Done before moving stories or tasks to Done.",
    issueTypes: ["Story", "Task"],
    autoApply: false,
    items: [
      { text: "Unit and integration tests passing", required: true },
      { text: "Peer code review approved", required: true },
      { text: "Acceptance criteria verified against ticket", required: true },
      { text: "Deployed and smoke-tested on staging", required: true },
      { text: "Technical documentation and changelog updated", required: false },
    ],
  },
  {
    id: "tpl-release-readiness",
    name: "Release Readiness",
    description: "Pre-release sign-off gates for production deployments and epics.",
    issueTypes: ["Epic", "Story"],
    autoApply: false,
    items: [
      { text: "Release notes drafted and reviewed", required: true },
      { text: "Rollback plan verified", required: true },
      { text: "Security and dependency audit clean", required: true },
      { text: "QA sign-off recorded", required: true },
      { text: "Monitoring dashboards and alerts checked", required: false },
    ],
  },
  {
    id: "tpl-bug-triage",
    name: "Bug Triage",
    description: "Structured triage checklist for incoming bug reports.",
    issueTypes: ["Bug"],
    autoApply: false,
    items: [
      { text: "Reproduction steps confirmed", required: true },
      { text: "Affected version and environment identified", required: true },
      { text: "Severity and priority assigned", required: true },
      { text: "Root cause hypothesis documented", required: false },
    ],
  },
];

export function normalizeTextKey(text) {
  return String(text ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

export function normalizeItem(raw, index = 0, nowIso = new Date().toISOString()) {
  const rawText = typeof raw === "string" ? raw : raw?.text;
  const cleanedText = String(rawText ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, MAX_ITEM_TEXT_LENGTH);

  if (!cleanedText) {
    return null;
  }

  const checked = Boolean(typeof raw === "object" && raw !== null ? raw.checked : false);
  const required = Boolean(typeof raw === "object" && raw !== null ? raw.required : false);
  const id =
    typeof raw === "object" && raw !== null && raw.id
      ? String(raw.id).trim()
      : `chk-${index + 1}-${normalizeTextKey(cleanedText).replace(/[^a-z0-9]/g, "").slice(0, 12) || "item"}`;

  const createdAt =
    typeof raw === "object" && raw !== null && raw.createdAt ? String(raw.createdAt) : nowIso;
  const completedAt = checked
    ? typeof raw === "object" && raw !== null && raw.completedAt
      ? String(raw.completedAt)
      : nowIso
    : null;

  return {
    id,
    text: cleanedText,
    checked,
    required,
    position: index,
    createdAt,
    completedAt,
  };
}

export function normalizeChecklist(items, nowIso = new Date().toISOString()) {
  if (!Array.isArray(items)) return [];
  const result = [];
  const seenIds = new Set();

  for (const raw of items) {
    const normalized = normalizeItem(raw, result.length, nowIso);
    if (!normalized) continue;
    let uniqueId = normalized.id;
    let suffix = 2;
    while (seenIds.has(uniqueId)) {
      uniqueId = `${normalized.id}-${suffix++}`;
    }
    seenIds.add(uniqueId);
    result.push({
      ...normalized,
      id: uniqueId,
      position: result.length,
    });
  }
  return result;
}

export function computeChecklistStats(items) {
  const list = Array.isArray(items) ? items : [];
  let total = 0;
  let completed = 0;
  let requiredTotal = 0;
  let requiredCompleted = 0;
  let optionalTotal = 0;
  let optionalCompleted = 0;

  for (const item of list) {
    if (!item || !String(item.text || "").trim()) continue;
    total += 1;
    const isChecked = Boolean(item.checked);
    const isRequired = Boolean(item.required);
    if (isChecked) completed += 1;
    if (isRequired) {
      requiredTotal += 1;
      if (isChecked) requiredCompleted += 1;
    } else {
      optionalTotal += 1;
      if (isChecked) optionalCompleted += 1;
    }
  }

  const open = total - completed;
  const requiredOpen = requiredTotal - requiredCompleted;
  const percentComplete = total === 0 ? 100 : Math.round((completed / total) * 100);
  const allRequiredMet = requiredOpen === 0;

  return {
    total,
    completed,
    open,
    requiredTotal,
    requiredCompleted,
    requiredOpen,
    optionalTotal,
    optionalCompleted,
    percentComplete,
    allRequiredMet,
  };
}

/**
 * Evaluates whether a Jira workflow transition should pass based on required checklist items.
 */
export function evaluateWorkflowValidator(items, { maxListedItems = 3 } = {}) {
  const list = Array.isArray(items) ? items : [];
  const openRequired = list.filter((item) => item && item.required && !item.checked && String(item.text || "").trim());

  if (openRequired.length === 0) {
    return {
      result: true,
      remainingRequired: 0,
      remainingItems: [],
    };
  }

  const remainingItems = openRequired.map((item) => String(item.text).trim());
  const preview = remainingItems.slice(0, maxListedItems).join(", ");
  const extraCount = remainingItems.length - Math.min(remainingItems.length, maxListedItems);
  const extraSuffix = extraCount > 0 ? `, +${extraCount} more` : "";
  const noun = remainingItems.length === 1 ? "item" : "items";

  return {
    result: false,
    remainingRequired: remainingItems.length,
    remainingItems,
    errorMessage: `ClearCheck: ${remainingItems.length} required checklist ${noun} must be completed before transitioning (${preview}${extraSuffix}).`,
  };
}

/**
 * Parses multi-line bulk text into checklist item drafts.
 * Supports:
 *   - [ ] *Required item
 *   - [x] Completed item
 *   - [X] [REQ] Required completed item
 *   * Required item
 *   Plain optional item
 */
export function parseBulkLines(rawText) {
  const lines = String(rawText ?? "").split(/\r?\n/);
  const parsed = [];

  for (const rawLine of lines) {
    let line = rawLine.trim();
    if (!line) continue;
    // Ignore markdown headings
    if (/^#+\s+/.test(line)) continue;

    let checked = false;
    let required = false;

    // Strip leading bullet (-, +, •, or * followed by space/checkbox)
    const bulletCheckbox = line.match(/^(?:[-*+•]\s+)?\[([ xX])\]\s*(.+)$/);
    if (bulletCheckbox) {
      checked = bulletCheckbox[1].toLowerCase() === "x";
      line = bulletCheckbox[2].trim();
    } else if (/^[-+•]\s+/.test(line)) {
      line = line.replace(/^[-+•]\s+/, "").trim();
    } else if (/^\d+[.)]\s+/.test(line)) {
      line = line.replace(/^\d+[.)]\s+/, "").trim();
    }

    // Check required markers: leading "*", "[REQ]", "(required)", "REQUIRED:"
    if (/^\*\s*/.test(line)) {
      required = true;
      line = line.replace(/^\*\s*/, "").trim();
    }
    if (/^\[req(?:uired)?\]\s*/i.test(line)) {
      required = true;
      line = line.replace(/^\[req(?:uired)?\]\s*/i, "").trim();
    }
    if (/^\(req(?:uired)?\)\s*/i.test(line)) {
      required = true;
      line = line.replace(/^\(req(?:uired)?\)\s*/i, "").trim();
    }
    if (/\s*\[req(?:uired)?\]$/i.test(line) || /\s*\(req(?:uired)?\)$/i.test(line)) {
      required = true;
      line = line.replace(/\s*(?:\[req(?:uired)?\]|\(req(?:uired)?\))$/i, "").trim();
    }

    line = line.replace(/\s+/g, " ").slice(0, MAX_ITEM_TEXT_LENGTH).trim();
    if (!line) continue;

    parsed.push({
      text: line,
      checked,
      required,
    });
  }

  return parsed;
}

/**
 * Merges template items into an existing issue checklist idempotently.
 * Case-insensitive text deduplication preserves existing checked/required state.
 */
export function mergeTemplateItems(existingItems, templateItems, nowIso = new Date().toISOString()) {
  const base = normalizeChecklist(existingItems, nowIso);
  const existingKeys = new Set(base.map((item) => normalizeTextKey(item.text)));
  const additions = [];

  for (const raw of Array.isArray(templateItems) ? templateItems : []) {
    const candidate = normalizeItem(raw, base.length + additions.length, nowIso);
    if (!candidate) continue;
    const key = normalizeTextKey(candidate.text);
    if (existingKeys.has(key)) continue;
    existingKeys.add(key);
    additions.push({
      ...candidate,
      checked: false,
      completedAt: null,
    });
  }

  return {
    items: normalizeChecklist([...base, ...additions], nowIso),
    addedCount: additions.length,
  };
}

/**
 * Finds enabled auto-apply templates matching a Jira issue type.
 */
export function findMatchingTemplates(templates, issueTypeName) {
  const list = Array.isArray(templates) ? templates : [];
  const target = normalizeTextKey(issueTypeName);

  return list.filter((tpl) => {
    if (!tpl || !tpl.autoApply || !Array.isArray(tpl.items) || tpl.items.length === 0) {
      return false;
    }
    const types = Array.isArray(tpl.issueTypes) ? tpl.issueTypes : [];
    if (types.length === 0) return true;
    return types.some((t) => {
      const normalized = normalizeTextKey(t);
      return normalized === "*" || normalized === "all" || (target && normalized === target);
    });
  });
}

export function reorderItems(items, fromIndex, toIndex) {
  const list = Array.isArray(items) ? [...items] : [];
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= list.length ||
    toIndex >= list.length ||
    fromIndex === toIndex
  ) {
    return list.map((item, idx) => ({ ...item, position: idx }));
  }
  const [moved] = list.splice(fromIndex, 1);
  list.splice(toIndex, 0, moved);
  return list.map((item, idx) => ({ ...item, position: idx }));
}

export function computeProjectComplianceSummary(issueRows) {
  const rows = Array.isArray(issueRows) ? issueRows : [];
  let totalIssues = rows.length;
  let issuesWithChecklist = 0;
  let fullyCompliantIssues = 0;
  let blockedIssues = 0;
  let totalItems = 0;
  let completedItems = 0;
  let requiredTotal = 0;
  let requiredCompleted = 0;

  for (const row of rows) {
    const stats = computeChecklistStats(row?.items || []);
    if (stats.total > 0) {
      issuesWithChecklist += 1;
      if (stats.allRequiredMet) {
        fullyCompliantIssues += 1;
      } else {
        blockedIssues += 1;
      }
    }
    totalItems += stats.total;
    completedItems += stats.completed;
    requiredTotal += stats.requiredTotal;
    requiredCompleted += stats.requiredCompleted;
  }

  const compliancePercent =
    issuesWithChecklist === 0
      ? 100
      : Math.round((fullyCompliantIssues / issuesWithChecklist) * 100);

  return {
    totalIssues,
    issuesWithChecklist,
    fullyCompliantIssues,
    blockedIssues,
    totalItems,
    completedItems,
    requiredTotal,
    requiredCompleted,
    compliancePercent,
  };
}

/**
 * RFC 4180 CSV cell escaping with spreadsheet formula-injection protection.
 */
export function escapeCsvCell(value) {
  let str = value === null || value === undefined ? "" : String(value);
  // Neutralize spreadsheet formula triggers (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportComplianceCsv(issueRows) {
  const header = [
    "Issue Key",
    "Summary",
    "Issue Type",
    "Status",
    "Total Items",
    "Completed Items",
    "Required Total",
    "Required Open",
    "Completion %",
    "Transition Gate",
  ];

  const lines = [header.map(escapeCsvCell).join(",")];

  for (const row of Array.isArray(issueRows) ? issueRows : []) {
    const stats = computeChecklistStats(row?.items || []);
    const gate = stats.total === 0 ? "No Checklist" : stats.allRequiredMet ? "Ready" : "Blocked";
    lines.push(
      [
        row?.issueKey || "",
        row?.summary || "",
        row?.issueType || "",
        row?.status || "",
        stats.total,
        stats.completed,
        stats.requiredTotal,
        stats.requiredOpen,
        `${stats.percentComplete}%`,
        gate,
      ]
        .map(escapeCsvCell)
        .join(",")
    );
  }

  return lines.join("\r\n");
}
