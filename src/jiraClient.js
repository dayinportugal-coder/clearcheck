import api, { route } from "@forge/api";

const ISSUE_FIELDS = ["summary", "status", "issuetype", "project"];

function clientFor(mode) {
  return mode === "app" ? api.asApp() : api.asUser();
}

export async function getIssueSummary(issueKey, mode = "user") {
  const fieldsParam = ISSUE_FIELDS.join(",");
  const res = await clientFor(mode).requestJira(
    route`/rest/api/3/issue/${issueKey}?fields=${fieldsParam}`,
    { headers: { Accept: "application/json" } }
  );
  if (!res.ok) {
    throw new Error(`Jira getIssue failed (${res.status}) for ${issueKey}`);
  }
  return res.json();
}

export async function searchProjectIssues(projectKey, { maxResults = 50, mode = "user" } = {}) {
  const safeKey = String(projectKey || "").replace(/[^A-Za-z0-9_]/g, "");
  if (!safeKey) return [];

  const jql = `project = "${safeKey}" ORDER BY updated DESC`;
  const res = await clientFor(mode).requestJira(route`/rest/api/3/search/jql`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      jql,
      maxResults,
      fields: ISSUE_FIELDS,
    }),
  });

  if (!res.ok) {
    throw new Error(`Jira search failed (${res.status}) for project ${safeKey}`);
  }
  const data = await res.json();
  return Array.isArray(data.issues) ? data.issues : [];
}
