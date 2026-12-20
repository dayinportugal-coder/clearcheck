import { kvs } from "@forge/kvs";
import { STARTER_TEMPLATES, normalizeChecklist } from "./checklistEngine.js";

const issueChecklistKey = (issueKey) => `clearcheck:issue:${String(issueKey || "").toUpperCase()}`;
const projectTemplatesKey = (projectKey) => `clearcheck:project:${String(projectKey || "").toUpperCase()}`;
const projectIssuesKey = (projectKey) => `clearcheck:project-issues:${String(projectKey || "").toUpperCase()}`;

export async function getIssueChecklist(issueKey) {
  const key = issueChecklistKey(issueKey);
  const stored = await kvs.get(key);
  if (stored && Array.isArray(stored.items)) {
    return {
      issueKey: String(issueKey).toUpperCase(),
      items: normalizeChecklist(stored.items),
      updatedAt: stored.updatedAt || null,
    };
  }
  return {
    issueKey: String(issueKey).toUpperCase(),
    items: [],
    updatedAt: null,
  };
}

export async function saveIssueChecklist(issueKey, items, projectKey = "") {
  const upperIssue = String(issueKey || "").toUpperCase();
  const normalized = normalizeChecklist(items);
  const record = {
    issueKey: upperIssue,
    items: normalized,
    updatedAt: new Date().toISOString(),
  };
  await kvs.set(issueChecklistKey(upperIssue), record);

  const upperProject = String(projectKey || upperIssue.split("-")[0] || "").toUpperCase();
  if (upperProject) {
    await registerProjectIssue(upperProject, upperIssue);
  }
  return record;
}

async function registerProjectIssue(projectKey, issueKey) {
  const key = projectIssuesKey(projectKey);
  const existing = await kvs.get(key);
  const list = Array.isArray(existing) ? existing : [];
  if (!list.includes(issueKey)) {
    const next = [issueKey, ...list].slice(0, 200);
    await kvs.set(key, next);
  }
}

export async function getProjectTemplates(projectKey) {
  const upper = String(projectKey || "").toUpperCase();
  if (!upper) return STARTER_TEMPLATES.map((t) => ({ ...t, items: [...t.items] }));

  const stored = await kvs.get(projectTemplatesKey(upper));
  if (stored && Array.isArray(stored.templates)) {
    return stored.templates;
  }

  // Seed 3 one-click starter templates out of the box (autoApply off until user enables)
  const initial = STARTER_TEMPLATES.map((t) => ({
    ...t,
    items: t.items.map((item) => ({ ...item })),
  }));
  await kvs.set(projectTemplatesKey(upper), {
    projectKey: upper,
    templates: initial,
    updatedAt: new Date().toISOString(),
  });
  return initial;
}

export async function saveProjectTemplates(projectKey, templates) {
  const upper = String(projectKey || "").toUpperCase();
  const sanitized = (Array.isArray(templates) ? templates : [])
    .filter((t) => t && String(t.name || "").trim())
    .map((t, idx) => ({
      id: t.id ? String(t.id).trim() : `tpl-${Date.now()}-${idx}`,
      name: String(t.name).trim().slice(0, 80),
      description: String(t.description || "").trim().slice(0, 200),
      issueTypes: Array.isArray(t.issueTypes)
        ? t.issueTypes.map((x) => String(x).trim()).filter(Boolean)
        : ["*"],
      autoApply: Boolean(t.autoApply),
      items: (Array.isArray(t.items) ? t.items : [])
        .map((item) => ({
          text: String(item?.text || "").trim().slice(0, 240),
          required: Boolean(item?.required),
        }))
        .filter((item) => item.text.length > 0),
    }));

  await kvs.set(projectTemplatesKey(upper), {
    projectKey: upper,
    templates: sanitized,
    updatedAt: new Date().toISOString(),
  });
  return sanitized;
}
