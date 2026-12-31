import { analyseDependencies } from "./analyse-dependencies.mts";
import { archiveItem } from "./archive-item.mts";
import type { ChangeTool } from "./change-tool.mts";
import { confirmChange } from "./confirm-change.mts";
import { createWorkItem } from "./create-work-item.mts";
import { editWorkItem } from "./edit-work-item.mts";
import { findItems } from "./find-items.mts";
import { getChanges } from "./get-changes.mts";
import { getFinance } from "./get-finance.mts";
import { getMilestoneOrGate } from "./get-milestone-or-gate.mts";
import { getPerson } from "./get-person.mts";
import { getRegister } from "./get-register.mts";
import { getResources } from "./get-resources.mts";
import { getScenario } from "./get-scenario.mts";
import { getTrends } from "./get-trends.mts";
import { getWorkItem } from "./get-work-item.mts";
import { getWorkspace } from "./get-workspace.mts";
import { linkItems } from "./link-items.mts";
import { listAttention } from "./list-attention.mts";
import { listMilestonesAndGates } from "./list-milestones-and-gates.mts";
import { portfolioOverview } from "./portfolio-overview.mts";
import { previewBaseline } from "./preview-baseline.mts";
import { previewCostChange } from "./preview-cost-change.mts";
import { previewGateChange } from "./preview-gate-change.mts";
import { previewPlanOrSettings } from "./preview-plan-or-settings.mts";
import { previewRecord } from "./preview-record.mts";
import { recordProgress } from "./record-progress.mts";
import { saveCost } from "./save-cost.mts";
import { saveEvidence } from "./save-evidence.mts";
import { saveGate } from "./save-gate.mts";
import { saveMilestone } from "./save-milestone.mts";
import { savePerson } from "./save-person.mts";
import { saveRisk } from "./save-risk.mts";
import { saveScenario } from "./save-scenario.mts";
import { setCapacity } from "./set-capacity.mts";
import type { ReadTool } from "./shared.mts";
import { workspaceAction } from "./workspace-action.mts";

const READ_TOOLS: readonly ReadTool[] = [
  portfolioOverview,
  listAttention,
  findItems,
  getWorkItem,
  getMilestoneOrGate,
  listMilestonesAndGates,
  getResources,
  getPerson,
  getScenario,
  analyseDependencies,
  getRegister,
  getTrends,
  getChanges,
  getWorkspace,
  getFinance,
];

/** With finance off, a finance tool isn't refused: it isn't there. */
export function readToolsFor(config: { includeFinance: boolean }): ReadTool[] {
  return READ_TOOLS.filter((tool) => config.includeFinance || !tool.isFinance);
}

const CHANGE_TOOLS: readonly ChangeTool[] = [
  createWorkItem,
  editWorkItem,
  recordProgress,
  saveMilestone,
  saveGate,
  saveRisk,
  saveEvidence,
  savePerson,
  setCapacity,
  saveScenario,
  linkItems,
  archiveItem,
  saveCost,
  workspaceAction,
  previewRecord,
  previewGateChange,
  previewBaseline,
  previewPlanOrSettings,
  previewCostChange,
  confirmChange,
];

/** In read-only mode a tool that changes something isn't refused either: it isn't there. */
export function changeToolsFor({ allowChanges, includeFinance }: { allowChanges: boolean; includeFinance: boolean }): ChangeTool[] {
  return allowChanges ? CHANGE_TOOLS.filter((tool) => includeFinance || !tool.isFinance) : [];
}
