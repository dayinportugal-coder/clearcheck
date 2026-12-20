import { evaluateWorkflowValidator } from "./checklistEngine.js";
import { getIssueChecklist } from "./storage.js";

/**
 * Forge jira:workflowValidator handler.
 * Blocks transitioning an issue when any required ClearCheck item is unchecked.
 */
export async function validateTransition({ issue }) {
  const issueKey = issue?.key;
  if (!issueKey) {
    return { result: true };
  }

  try {
    const checklist = await getIssueChecklist(issueKey);
    const evaluation = evaluateWorkflowValidator(checklist.items);
    if (evaluation.result) {
      return { result: true };
    }
    return {
      result: false,
      errorMessage: evaluation.errorMessage,
    };
  } catch (err) {
    return {
      result: false,
      errorMessage: `ClearCheck could not verify required checklist items: ${String(err)}`,
    };
  }
}
