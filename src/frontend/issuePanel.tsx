import React, { useCallback, useEffect, useState } from "react";
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  Checkbox,
  Heading,
  Inline,
  Lozenge,
  ProgressBar,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
  TextArea,
  Textfield,
  Toggle,
  useProductContext,
} from "@forge/react";
import { invoke } from "@forge/bridge";

interface ChecklistItem {
  id: string;
  text: string;
  checked: boolean;
  required: boolean;
  position: number;
  createdAt?: string;
  completedAt?: string | null;
}

interface ChecklistStats {
  total: number;
  completed: number;
  open: number;
  requiredTotal: number;
  requiredCompleted: number;
  requiredOpen: number;
  optionalTotal: number;
  optionalCompleted: number;
  percentComplete: number;
  allRequiredMet: boolean;
}

interface TemplateOption {
  id: string;
  name: string;
  itemCount: number;
  autoApply: boolean;
}

interface IssueChecklistPayload {
  issueKey: string;
  projectKey: string;
  items: ChecklistItem[];
  stats: ChecklistStats;
  validator: {
    result: boolean;
    remainingRequired: number;
    errorMessage?: string;
  };
  templates: TemplateOption[];
  addedCount?: number;
  error?: string;
}

function IssuePanelApp() {
  const context = useProductContext();
  const ext = context?.extension as
    | { issue?: { key?: string }; project?: { key?: string } }
    | undefined;
  const issueKey = ext?.issue?.key ?? "";
  const projectKey = ext?.project?.key ?? (issueKey ? issueKey.split("-")[0] : "");

  const [data, setData] = useState<IssueChecklistPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [newText, setNewText] = useState("");
  const [newRequired, setNewRequired] = useState(true);
  const [selectedTpl, setSelectedTpl] = useState<{ label: string; value: string } | null>(null);
  const [showBulk, setShowBulk] = useState(false);
  const [bulkText, setBulkText] = useState("");

  const load = useCallback(async () => {
    if (!issueKey) return;
    setLoading(true);
    setError(null);
    try {
      const res = (await invoke("getIssueChecklist", {
        issueKey,
        projectKey,
      })) as IssueChecklistPayload;
      if (res?.error) setError(res.error);
      else setData(res);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, [issueKey, projectKey]);

  useEffect(() => {
    load();
  }, [load]);

  const persistItems = async (nextItems: ChecklistItem[], feedback?: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = (await invoke("saveIssueChecklist", {
        issueKey,
        projectKey,
        items: nextItems,
      })) as IssueChecklistPayload;
      if (res?.error) setError(res.error);
      else {
        setData(res);
        if (feedback) setNotice(feedback);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleAddItem = async () => {
    const trimmed = newText.trim();
    if (!trimmed || !data) return;
    const next = [
      ...data.items,
      {
        id: `chk-${Date.now()}`,
        text: trimmed,
        checked: false,
        required: newRequired,
        position: data.items.length,
      },
    ];
    setNewText("");
    await persistItems(next);
  };

  const handleToggleChecked = async (id: string) => {
    if (!data) return;
    const next = data.items.map((item) =>
      item.id === id
        ? {
            ...item,
            checked: !item.checked,
            completedAt: !item.checked ? new Date().toISOString() : null,
          }
        : item
    );
    await persistItems(next);
  };

  const handleToggleRequired = async (id: string) => {
    if (!data) return;
    const next = data.items.map((item) =>
      item.id === id ? { ...item, required: !item.required } : item
    );
    await persistItems(next);
  };

  const handleDelete = async (id: string) => {
    if (!data) return;
    const next = data.items.filter((item) => item.id !== id);
    await persistItems(next);
  };

  const handleMove = async (fromIndex: number, toIndex: number) => {
    if (!data || toIndex < 0 || toIndex >= data.items.length) return;
    setBusy(true);
    setError(null);
    try {
      const res = (await invoke("reorderIssueItems", {
        issueKey,
        projectKey,
        fromIndex,
        toIndex,
      })) as IssueChecklistPayload;
      if (res?.error) setError(res.error);
      else setData(res);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleApplyTemplate = async () => {
    if (!selectedTpl?.value) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = (await invoke("applyTemplateToIssue", {
        issueKey,
        projectKey,
        templateId: selectedTpl.value,
      })) as IssueChecklistPayload;
      if (res?.error) setError(res.error);
      else {
        setData(res);
        setNotice(
          res.addedCount
            ? `Added ${res.addedCount} item${res.addedCount === 1 ? "" : "s"} from template.`
            : "All items from that template are already on this issue."
        );
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleBulkAdd = async () => {
    if (!bulkText.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = (await invoke("bulkAddItems", {
        issueKey,
        projectKey,
        rawText: bulkText,
      })) as IssueChecklistPayload;
      if (res?.error) setError(res.error);
      else {
        setData(res);
        setBulkText("");
        setShowBulk(false);
        setNotice(`Added ${res.addedCount ?? 0} item${res.addedCount === 1 ? "" : "s"}.`);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleClearCompleted = async () => {
    if (!data) return;
    const next = data.items.filter((item) => !item.checked);
    await persistItems(next, "Cleared completed items.");
  };

  const handleResetAll = async () => {
    if (!data) return;
    const next = data.items.map((item) => ({ ...item, checked: false, completedAt: null }));
    await persistItems(next, "Reset all checklist items to unchecked.");
  };

  if (loading) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" />
        <Text>Loading ClearCheck checklist...</Text>
      </Inline>
    );
  }

  if (error && !data) {
    return (
      <SectionMessage appearance="error" title="Could not load checklist">
        <Text>{error}</Text>
      </SectionMessage>
    );
  }

  const items = data?.items ?? [];
  const stats = data?.stats ?? {
    total: 0,
    completed: 0,
    open: 0,
    requiredTotal: 0,
    requiredCompleted: 0,
    requiredOpen: 0,
    optionalTotal: 0,
    optionalCompleted: 0,
    percentComplete: 100,
    allRequiredMet: true,
  };
  const templates = data?.templates ?? [];
  const templateOptions = templates.map((t) => ({
    label: `${t.name} (${t.itemCount} items)`,
    value: t.id,
  }));

  return (
    <Stack space="space.150">
      <Inline spread="space-between" alignBlock="center">
        <Inline space="space.100" alignBlock="center">
          <Heading as="h4">Definition of Done</Heading>
          <Badge appearance={stats.completed === stats.total && stats.total > 0 ? "added" : "default"}>
            {stats.completed}/{stats.total}
          </Badge>
          {stats.total > 0 && (
            <Lozenge appearance={stats.allRequiredMet ? "success" : "removed"}>
              {stats.allRequiredMet
                ? "All Required Met"
                : `${stats.requiredOpen} Required Open`}
            </Lozenge>
          )}
        </Inline>
        <Inline space="space.100">
          <Button appearance="subtle" onClick={() => setShowBulk((v) => !v)} isDisabled={busy}>
            {showBulk ? "Close Bulk Paste" : "Bulk Paste"}
          </Button>
          <Button appearance="subtle" onClick={load} isDisabled={busy}>
            Refresh
          </Button>
        </Inline>
      </Inline>

      {stats.total > 0 && (
        <ProgressBar
          ariaLabel="Checklist completion progress"
          value={stats.percentComplete / 100}
          appearance={stats.allRequiredMet ? "success" : "default"}
        />
      )}

      {error && (
        <SectionMessage appearance="error">
          <Text>{error}</Text>
        </SectionMessage>
      )}

      {notice && (
        <SectionMessage appearance="information">
          <Text>{notice}</Text>
        </SectionMessage>
      )}

      {/* Template quick-apply bar */}
      {templateOptions.length > 0 && (
        <Inline space="space.100" alignBlock="center">
          <Box>
            <Select
              placeholder="Apply a saved template..."
              options={templateOptions}
              value={selectedTpl}
              onChange={(val) => setSelectedTpl(val as { label: string; value: string })}
            />
          </Box>
          <Button
            appearance="default"
            onClick={handleApplyTemplate}
            isDisabled={busy || !selectedTpl?.value}
          >
            Apply Template
          </Button>
        </Inline>
      )}

      {/* Bulk paste drawer */}
      {showBulk && (
        <Box backgroundColor="color.background.neutral.subtle" padding="space.150">
          <Stack space="space.100">
            <Text>
              Paste one item per line. Prefix with * or [REQ] for required items, or - [x] for
              completed items.
            </Text>
            <TextArea
              placeholder={"- [ ] *Unit tests passing\n- [ ] *Code review approved\n- [ ] Update docs"}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
            />
            <Inline space="space.100">
              <Button appearance="primary" onClick={handleBulkAdd} isDisabled={busy || !bulkText.trim()}>
                Add Pasted Items
              </Button>
              <Button appearance="subtle" onClick={() => setShowBulk(false)}>
                Cancel
              </Button>
            </Inline>
          </Stack>
        </Box>
      )}

      {/* Checklist items */}
      {items.length === 0 ? (
        <SectionMessage appearance="information" title="No checklist items yet">
          <Text>
            Add an item below, paste a list, or apply a saved Definition of Done template in one
            click.
          </Text>
        </SectionMessage>
      ) : (
        <Stack space="space.075">
          {items.map((item, idx) => (
            <Box
              key={item.id}
              backgroundColor="color.background.neutral.subtle"
              padding="space.100"
            >
              <Inline spread="space-between" alignBlock="center">
                <Inline space="space.100" alignBlock="center">
                  <Checkbox
                    isChecked={item.checked}
                    label={item.text}
                    onChange={() => handleToggleChecked(item.id)}
                    isDisabled={busy}
                  />
                  <Lozenge appearance={item.required ? "moved" : "default"}>
                    {item.required ? "Required" : "Optional"}
                  </Lozenge>
                </Inline>
                <Inline space="space.050">
                  <Button
                    appearance="subtle"
                    spacing="compact"
                    onClick={() => handleToggleRequired(item.id)}
                    isDisabled={busy}
                  >
                    {item.required ? "Make Optional" : "Make Required"}
                  </Button>
                  <Button
                    appearance="subtle"
                    spacing="compact"
                    onClick={() => handleMove(idx, idx - 1)}
                    isDisabled={busy || idx === 0}
                  >
                    Up
                  </Button>
                  <Button
                    appearance="subtle"
                    spacing="compact"
                    onClick={() => handleMove(idx, idx + 1)}
                    isDisabled={busy || idx === items.length - 1}
                  >
                    Down
                  </Button>
                  <Button
                    appearance="subtle"
                    spacing="compact"
                    onClick={() => handleDelete(item.id)}
                    isDisabled={busy}
                  >
                    Remove
                  </Button>
                </Inline>
              </Inline>
            </Box>
          ))}
        </Stack>
      )}

      {/* Quick add bar */}
      <Inline space="space.100" alignBlock="center">
        <Textfield
          placeholder="Add checklist item..."
          value={newText}
          onChange={(e) => setNewText(e.target.value)}
        />
        <Inline space="space.050" alignBlock="center">
          <Toggle isChecked={newRequired} onChange={() => setNewRequired((v) => !v)} />
          <Text>{newRequired ? "Required" : "Optional"}</Text>
        </Inline>
        <Button appearance="primary" onClick={handleAddItem} isDisabled={busy || !newText.trim()}>
          Add Item
        </Button>
      </Inline>

      {/* Footer actions */}
      {items.length > 0 && (
        <Inline space="space.100">
          <Button
            appearance="subtle"
            onClick={handleClearCompleted}
            isDisabled={busy || stats.completed === 0}
          >
            Clear Completed
          </Button>
          <Button
            appearance="subtle"
            onClick={handleResetAll}
            isDisabled={busy || stats.completed === 0}
          >
            Reset All
          </Button>
        </Inline>
      )}
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <IssuePanelApp />
  </React.StrictMode>
);
