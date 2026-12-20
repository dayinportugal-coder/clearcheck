import Resolver from "@forge/resolver";
import {
  STARTER_TEMPLATES,
  computeChecklistStats,
  computeProjectComplianceSummary,
  evaluateWorkflowValidator,
  exportComplianceCsv,
  mergeTemplateItems,
  parseBulkLines,
  reorderItems,
} from "./checklistEngine.js";
import {
  getIssueChecklist,
  getProjectTemplates,
  saveIssueChecklist,
  saveProjectTemplates,
} from "./storage.js";
import { searchProjectIssues } from "./jiraClient.js";

const resolver = new Resolver();

function buildIssueResponse(issueKey, projectKey, items, templates) {
  const stats = computeChecklistStats(items);
  const validator = evaluateWorkflowValidator(items);
  return {
    issueKey,
    projectKey,
    items,
    stats,
    validator,
    templates: templates.map((t) => ({
      id: t.id,
      name: t.name,
      itemCount: Array.isArray(t.items) ? t.items.length : 0,
      autoApply: Boolean(t.autoApply),
    })),
  };
}

resolver.define("getIssueChecklist", async ({ payload, context }) => {
  const issueKey = payload?.issueKey || context?.extension?.issue?.key;
  if (!issueKey) {
    return { error: "Missing issueKey" };
  }
  const projectKey = payload?.projectKey || context?.extension?.project?.key || issueKey.split("-")[0];
  const [checklist, templates] = await Promise.all([
    getIssueChecklist(issueKey),
    getProjectTemplates(projectKey),
  ]);
  return buildIssueResponse(issueKey, projectKey, checklist.items, templates);
});

resolver.define("saveIssueChecklist", async ({ payload, context }) => {
  const issueKey = payload?.issueKey || context?.extension?.issue?.key;
  if (!issueKey) return { error: "Missing issueKey" };
  const projectKey = payload?.projectKey || context?.extension?.project?.key || issueKey.split("-")[0];

  const saved = await saveIssueChecklist(issueKey, payload?.items || [], projectKey);
  const templates = await getProjectTemplates(projectKey);
  return buildIssueResponse(issueKey, projectKey, saved.items, templates);
});

resolver.define("reorderIssueItems", async ({ payload, context }) => {
  const issueKey = payload?.issueKey || context?.extension?.issue?.key;
  if (!issueKey) return { error: "Missing issueKey" };
  const projectKey = payload?.projectKey || context?.extension?.project?.key || issueKey.split("-")[0];

  const existing = await getIssueChecklist(issueKey);
  const next = reorderItems(existing.items, Number(payload?.fromIndex), Number(payload?.toIndex));
  const saved = await saveIssueChecklist(issueKey, next, projectKey);
  const templates = await getProjectTemplates(projectKey);
  return buildIssueResponse(issueKey, projectKey, saved.items, templates);
});

resolver.define("applyTemplateToIssue", async ({ payload, context }) => {
  const issueKey = payload?.issueKey || context?.extension?.issue?.key;
  if (!issueKey) return { error: "Missing issueKey" };
  const projectKey = payload?.projectKey || context?.extension?.project?.key || issueKey.split("-")[0];

  const [existing, templates] = await Promise.all([
    getIssueChecklist(issueKey),
    getProjectTemplates(projectKey),
  ]);
  const template = templates.find((t) => t.id === payload?.templateId);
  if (!template) return { error: "Template not found" };

  const { items, addedCount } = mergeTemplateItems(existing.items, template.items);
  const saved = await saveIssueChecklist(issueKey, items, projectKey);
  return {
    ...buildIssueResponse(issueKey, projectKey, saved.items, templates),
    addedCount,
  };
});

resolver.define("bulkAddItems", async ({ payload, context }) => {
  const issueKey = payload?.issueKey || context?.extension?.issue?.key;
  if (!issueKey) return { error: "Missing issueKey" };
  const projectKey = payload?.projectKey || context?.extension?.project?.key || issueKey.split("-")[0];

  const parsed = parseBulkLines(payload?.rawText || "");
  const [existing, templates] = await Promise.all([
    getIssueChecklist(issueKey),
    getProjectTemplates(projectKey),
  ]);

  // Preserve parsed checked states while deduplicating against existing items
  const existingKeys = new Set(existing.items.map((i) => i.text.trim().toLowerCase()));
  const additions = parsed.filter((item) => {
    const key = item.text.trim().toLowerCase();
    if (existingKeys.has(key)) return false;
    existingKeys.add(key);
    return true;
  });

  const saved = await saveIssueChecklist(issueKey, [...existing.items, ...additions], projectKey);
  return {
    ...buildIssueResponse(issueKey, projectKey, saved.items, templates),
    addedCount: additions.length,
  };
});

resolver.define("getProjectDashboard", async ({ payload, context }) => {
  const projectKey = payload?.projectKey || context?.extension?.project?.key;
  if (!projectKey) return { error: "Missing projectKey" };

  const [templates, issues] = await Promise.all([
    getProjectTemplates(projectKey),
    searchProjectIssues(projectKey, { maxResults: 50, mode: "user" }),
  ]);

  const rows = await Promise.all(
    issues.map(async (issue) => {
      const checklist = await getIssueChecklist(issue.key);
      const stats = computeChecklistStats(checklist.items);
      return {
        issueKey: issue.key,
        summary: issue.fields?.summary || "",
        issueType: issue.fields?.issuetype?.name || "",
        status: issue.fields?.status?.name || "",
        items: checklist.items,
        stats,
      };
    })
  );

  const summary = computeProjectComplianceSummary(rows);
  const csv = exportComplianceCsv(rows);

  return {
    projectKey,
    templates,
    starterTemplates: STARTER_TEMPLATES,
    rows: rows.map(({ items: _items, ...rest }) => rest),
    summary,
    csv,
  };
});

resolver.define("saveProjectTemplate", async ({ payload, context }) => {
  const projectKey = payload?.projectKey || context?.extension?.project?.key;
  if (!projectKey) return { error: "Missing projectKey" };

  const templates = await getProjectTemplates(projectKey);
  const incoming = payload?.template;
  if (!incoming || !String(incoming.name || "").trim()) {
    return { error: "Template name is required" };
  }

  const next = [...templates];
  const idx = incoming.id ? next.findIndex((t) => t.id === incoming.id) : -1;
  if (idx >= 0) {
    next[idx] = { ...next[idx], ...incoming };
  } else {
    next.push({ ...incoming, id: `tpl-${Date.now()}` });
  }

  const saved = await saveProjectTemplates(projectKey, next);
  return { projectKey, templates: saved };
});

resolver.define("deleteProjectTemplate", async ({ payload, context }) => {
  const projectKey = payload?.projectKey || context?.extension?.project?.key;
  if (!projectKey) return { error: "Missing projectKey" };

  const templates = await getProjectTemplates(projectKey);
  const next = templates.filter((t) => t.id !== payload?.templateId);
  const saved = await saveProjectTemplates(projectKey, next);
  return { projectKey, templates: saved };
});

resolver.define("addStarterTemplate", async ({ payload, context }) => {
  const projectKey = payload?.projectKey || context?.extension?.project?.key;
  if (!projectKey) return { error: "Missing projectKey" };

  const starter = STARTER_TEMPLATES.find((t) => t.id === payload?.starterId);
  if (!starter) return { error: "Starter template not found" };

  const templates = await getProjectTemplates(projectKey);
  const exists = templates.some((t) => t.id === starter.id);
  const next = exists
    ? templates.map((t) => (t.id === starter.id ? { ...starter, items: starter.items.map((i) => ({ ...i })) } : t))
    : [...templates, { ...starter, items: starter.items.map((i) => ({ ...i })) }];

  const saved = await saveProjectTemplates(projectKey, next);
  return { projectKey, templates: saved };
});

export const handler = resolver.getDefinitions();
