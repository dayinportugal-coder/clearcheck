import React, { useCallback, useEffect, useState } from "react";
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  DynamicTable,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  TextArea,
  Textfield,
  Toggle,
  useProductContext,
} from "@forge/react";
import { invoke } from "@forge/bridge";

interface TemplateItem {
  text: string;
  required: boolean;
}

interface ChecklistTemplate {
  id: string;
  name: string;
  description: string;
  issueTypes: string[];
  autoApply: boolean;
  items: TemplateItem[];
}

interface IssueComplianceRow {
  issueKey: string;
  summary: string;
  issueType: string;
  status: string;
  stats: {
    total: number;
    completed: number;
    requiredTotal: number;
    requiredOpen: number;
    percentComplete: number;
    allRequiredMet: boolean;
  };
}

interface ComplianceSummary {
  totalIssues: number;
  issuesWithChecklist: number;
  fullyCompliantIssues: number;
  blockedIssues: number;
  totalItems: number;
  completedItems: number;
  requiredTotal: number;
  requiredCompleted: number;
  compliancePercent: number;
}

interface ProjectDashboardPayload {
  projectKey: string;
  templates: ChecklistTemplate[];
  starterTemplates: ChecklistTemplate[];
  rows: IssueComplianceRow[];
  summary: ComplianceSummary;
  csv: string;
  error?: string;
}

function parseTemplateLines(raw: string): TemplateItem[] {
  return raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      if (line.startsWith("*")) {
        return { text: line.replace(/^\*\s*/, "").trim(), required: true };
      }
      if (/^\[req(?:uired)?\]/i.test(line)) {
        return { text: line.replace(/^\[req(?:uired)?\]\s*/i, "").trim(), required: true };
      }
      return { text: line, required: false };
    })
    .filter((i) => i.text.length > 0);
}

function ProjectPageApp() {
  const context = useProductContext();
  const projectKey =
    (context?.extension as { project?: { key?: string } } | undefined)?.project?.key ?? "";

  const [data, setData] = useState<ProjectDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showCsv, setShowCsv] = useState(false);

  // New template form state
  const [tplName, setTplName] = useState("");
  const [tplDesc, setTplDesc] = useState("");
  const [tplIssueTypes, setTplIssueTypes] = useState("Story, Task");
  const [tplAutoApply, setTplAutoApply] = useState(true);
  const [tplLines, setTplLines] = useState(
    "*Unit tests passing\n*Code review approved\nDocumentation updated"
  );

  const load = useCallback(async () => {
    if (!projectKey) return;
    setLoading(true);
    setError(null);
    try {
      const res = (await invoke("getProjectDashboard", {
        projectKey,
      })) as ProjectDashboardPayload;
      if (res?.error) setError(res.error);
      else setData(res);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, [projectKey]);

  useEffect(() => {
    load();
  }, [load]);

  const handleToggleAutoApply = async (tpl: ChecklistTemplate) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = (await invoke("saveProjectTemplate", {
        projectKey,
        template: { ...tpl, autoApply: !tpl.autoApply },
      })) as { templates?: ChecklistTemplate[]; error?: string };
      if (res?.error) setError(res.error);
      else if (res?.templates && data) {
        setData({ ...data, templates: res.templates });
        setNotice(
          `${tpl.name}: auto-apply ${!tpl.autoApply ? "enabled" : "disabled"} on issue creation.`
        );
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTemplate = async (templateId: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = (await invoke("deleteProjectTemplate", {
        projectKey,
        templateId,
      })) as { templates?: ChecklistTemplate[]; error?: string };
      if (res?.error) setError(res.error);
      else if (res?.templates && data) {
        setData({ ...data, templates: res.templates });
        setNotice("Template deleted.");
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleAddStarter = async (starterId: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = (await invoke("addStarterTemplate", {
        projectKey,
        starterId,
      })) as { templates?: ChecklistTemplate[]; error?: string };
      if (res?.error) setError(res.error);
      else if (res?.templates && data) {
        setData({ ...data, templates: res.templates });
        setNotice("Starter template added to project.");
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTemplate = async () => {
    const items = parseTemplateLines(tplLines);
    if (!tplName.trim() || items.length === 0) return;
    setBusy(true);
    setNotice(null);
    try {
      const issueTypes = tplIssueTypes
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const res = (await invoke("saveProjectTemplate", {
        projectKey,
        template: {
          name: tplName.trim(),
          description: tplDesc.trim(),
          issueTypes: issueTypes.length > 0 ? issueTypes : ["*"],
          autoApply: tplAutoApply,
          items,
        },
      })) as { templates?: ChecklistTemplate[]; error?: string };
      if (res?.error) setError(res.error);
      else if (res?.templates && data) {
        setData({ ...data, templates: res.templates });
        setTplName("");
        setTplDesc("");
        setNotice("Saved new checklist template.");
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="medium" />
        <Text>Loading ClearCheck project templates and compliance...</Text>
      </Inline>
    );
  }

  if (error && !data) {
    return (
      <SectionMessage appearance="error" title="Could not load ClearCheck">
        <Text>{error}</Text>
      </SectionMessage>
    );
  }

  const templates = data?.templates ?? [];
  const starters = data?.starterTemplates ?? [];
  const rows = data?.rows ?? [];
  const summary = data?.summary;

  const complianceHead = {
    cells: [
      { key: "key", content: "Issue" },
      { key: "summary", content: "Summary" },
      { key: "type", content: "Type" },
      { key: "status", content: "Status" },
      { key: "progress", content: "Progress" },
      { key: "gate", content: "Workflow Gate" },
    ],
  };

  const complianceRows = rows.map((row) => ({
    key: row.issueKey,
    cells: [
      { key: "key", content: row.issueKey },
      { key: "summary", content: row.summary },
      { key: "type", content: row.issueType },
      { key: "status", content: row.status },
      {
        key: "progress",
        content:
          row.stats.total === 0
            ? "—"
            : `${row.stats.completed}/${row.stats.total} (${row.stats.percentComplete}%)`,
      },
      {
        key: "gate",
        content:
          row.stats.total === 0 ? (
            <Lozenge appearance="default">No Checklist</Lozenge>
          ) : row.stats.allRequiredMet ? (
            <Lozenge appearance="success">All Required Met</Lozenge>
          ) : (
            <Lozenge appearance="removed">{row.stats.requiredOpen} Required Open</Lozenge>
          ),
      },
    ],
  }));

  return (
    <Stack space="space.200">
      <Inline spread="space-between" alignBlock="center">
        <Stack space="space.050">
          <Heading as="h2">ClearCheck — {projectKey}</Heading>
          <Text>
            Reusable Definition of Done templates, automatic issue-creation rules, workflow
            transition gates, and CSV compliance reporting.
          </Text>
        </Stack>
        <Button appearance="default" onClick={load} isDisabled={busy}>
          Refresh
        </Button>
      </Inline>

      {error && (
        <SectionMessage appearance="error">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {notice && (
        <SectionMessage appearance="success">
          <Text>{notice}</Text>
        </SectionMessage>
      )}

      <Tabs id="clearcheck-project-tabs">
        <TabList>
          <Tab>Templates &amp; Auto-Apply ({templates.length})</Tab>
          <Tab>Compliance &amp; CSV Export</Tab>
        </TabList>

        <TabPanel>
          <Stack space="space.200">
            {/* One-click starter templates */}
            <Box backgroundColor="color.background.neutral.subtle" padding="space.150">
              <Stack space="space.100">
                <Heading as="h4">One-Click Starter Templates</Heading>
                <Inline space="space.100">
                  {starters.map((s) => (
                    <Button
                      key={s.id}
                      appearance="default"
                      onClick={() => handleAddStarter(s.id)}
                      isDisabled={busy}
                    >
                      + {s.name}
                    </Button>
                  ))}
                </Inline>
              </Stack>
            </Box>

            {/* Saved templates */}
            <Stack space="space.150">
              <Heading as="h4">Project Templates</Heading>
              {templates.map((tpl) => (
                <Box
                  key={tpl.id}
                  backgroundColor="color.background.neutral.subtle"
                  padding="space.150"
                >
                  <Stack space="space.100">
                    <Inline spread="space-between" alignBlock="center">
                      <Inline space="space.100" alignBlock="center">
                        <Heading as="h4">{tpl.name}</Heading>
                        <Badge>{tpl.items.length}</Badge>
                        <Lozenge appearance={tpl.autoApply ? "success" : "default"}>
                          {tpl.autoApply ? "Auto-Apply ON" : "Manual"}
                        </Lozenge>
                      </Inline>
                      <Inline space="space.100" alignBlock="center">
                        <Toggle
                          isChecked={tpl.autoApply}
                          onChange={() => handleToggleAutoApply(tpl)}
                          isDisabled={busy}
                        />
                        <Text>Auto-apply on create</Text>
                        <Button
                          appearance="subtle"
                          onClick={() => handleDeleteTemplate(tpl.id)}
                          isDisabled={busy}
                        >
                          Delete
                        </Button>
                      </Inline>
                    </Inline>
                    {tpl.description && <Text>{tpl.description}</Text>}
                    <Text>
                      Issue types: {tpl.issueTypes.length > 0 ? tpl.issueTypes.join(", ") : "All"}
                    </Text>
                    <Stack space="space.050">
                      {tpl.items.map((item, i) => (
                        <Inline key={i} space="space.100" alignBlock="center">
                          <Text>• {item.text}</Text>
                          <Lozenge appearance={item.required ? "moved" : "default"}>
                            {item.required ? "Required" : "Optional"}
                          </Lozenge>
                        </Inline>
                      ))}
                    </Stack>
                  </Stack>
                </Box>
              ))}
            </Stack>

            {/* Create custom template */}
            <Box backgroundColor="color.background.neutral.subtle" padding="space.200">
              <Stack space="space.150">
                <Heading as="h4">Create Custom Template</Heading>
                <Textfield
                  placeholder="Template name (e.g. Security Review Gate)"
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                />
                <Textfield
                  placeholder="Short description (optional)"
                  value={tplDesc}
                  onChange={(e) => setTplDesc(e.target.value)}
                />
                <Textfield
                  placeholder="Issue types (comma-separated, e.g. Story, Task, Bug or *)"
                  value={tplIssueTypes}
                  onChange={(e) => setTplIssueTypes(e.target.value)}
                />
                <Inline space="space.100" alignBlock="center">
                  <Toggle
                    isChecked={tplAutoApply}
                    onChange={() => setTplAutoApply((v) => !v)}
                  />
                  <Text>Automatically attach to matching newly created issues</Text>
                </Inline>
                <Text>Checklist items (one per line; prefix with * for Required):</Text>
                <TextArea
                  value={tplLines}
                  onChange={(e) => setTplLines(e.target.value)}
                />
                <Inline>
                  <Button
                    appearance="primary"
                    onClick={handleCreateTemplate}
                    isDisabled={busy || !tplName.trim()}
                  >
                    Save Template
                  </Button>
                </Inline>
              </Stack>
            </Box>
          </Stack>
        </TabPanel>

        <TabPanel>
          <Stack space="space.200">
            {summary && (
              <Inline space="space.200">
                <Box backgroundColor="color.background.neutral.subtle" padding="space.150">
                  <Stack space="space.050">
                    <Text>Issues With Checklist</Text>
                    <Heading as="h3">
                      {summary.issuesWithChecklist} / {summary.totalIssues}
                    </Heading>
                  </Stack>
                </Box>
                <Box backgroundColor="color.background.neutral.subtle" padding="space.150">
                  <Stack space="space.050">
                    <Text>Ready to Transition</Text>
                    <Heading as="h3">{summary.fullyCompliantIssues}</Heading>
                  </Stack>
                </Box>
                <Box backgroundColor="color.background.neutral.subtle" padding="space.150">
                  <Stack space="space.050">
                    <Text>Blocked by Required Items</Text>
                    <Heading as="h3">{summary.blockedIssues}</Heading>
                  </Stack>
                </Box>
                <Box backgroundColor="color.background.neutral.subtle" padding="space.150">
                  <Stack space="space.050">
                    <Text>Compliance Rate</Text>
                    <Heading as="h3">{summary.compliancePercent}%</Heading>
                  </Stack>
                </Box>
              </Inline>
            )}

            <Inline space="space.100">
              <Button appearance="primary" onClick={() => setShowCsv((v) => !v)}>
                {showCsv ? "Hide CSV Export" : "Export Compliance CSV (RFC 4180)"}
              </Button>
            </Inline>

            {showCsv && data?.csv && (
              <Box backgroundColor="color.background.neutral.subtle" padding="space.150">
                <Stack space="space.100">
                  <Text>Copy RFC 4180 CSV (formula-injection protected):</Text>
                  <TextArea value={data.csv} isReadOnly />
                </Stack>
              </Box>
            )}

            <DynamicTable
              head={complianceHead}
              rows={complianceRows}
              emptyView={<Text>No issues found in this project.</Text>}
            />
          </Stack>
        </TabPanel>
      </Tabs>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <ProjectPageApp />
  </React.StrictMode>
);
