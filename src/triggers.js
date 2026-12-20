import { findMatchingTemplates, mergeTemplateItems } from "./checklistEngine.js";
import { getIssueChecklist, getProjectTemplates, saveIssueChecklist } from "./storage.js";

/**
 * Automatically attaches matching project/issue-type templates to newly created issues.
 * Idempotent: re-running never duplicates existing items.
 */
export async function onIssueCreated(event) {
  const issueKey = event?.issue?.key;
  const projectKey =
    event?.issue?.fields?.project?.key || (issueKey ? issueKey.split("-")[0] : "");
  const issueTypeName = event?.issue?.fields?.issuetype?.name || "";

  if (!issueKey || !projectKey) return;

  const templates = await getProjectTemplates(projectKey);
  const matching = findMatchingTemplates(templates, issueTypeName);
  if (matching.length === 0) return;

  const existing = await getIssueChecklist(issueKey);
  const templateItems = matching.flatMap((tpl) => tpl.items || []);
  const { items, addedCount } = mergeTemplateItems(existing.items, templateItems);

  if (addedCount > 0) {
    await saveIssueChecklist(issueKey, items, projectKey);
  }
}
