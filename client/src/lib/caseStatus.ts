/**
 * One status language for matters everywhere (lists, pickers, the matter switcher).
 * Dots encode workflow status only; urgency stays with deadlines and priority.
 */
export type CaseStatusKey = "completed" | "processing" | "pending" | "review_required" | "failed";

export const CASE_STATUS_DOT: Record<CaseStatusKey, { color: string; label: string; pulse?: boolean }> = {
  pending: { color: "bg-slate-400 dark:bg-slate-500", label: "Pending" },
  processing: { color: "bg-blue-500", label: "Processing", pulse: true },
  review_required: { color: "bg-amber-500", label: "Needs review" },
  completed: { color: "bg-emerald-500", label: "Completed" },
  failed: { color: "bg-red-500", label: "Failed" },
};

export function caseStatusDot(status: string | null | undefined) {
  return CASE_STATUS_DOT[(status ?? "") as CaseStatusKey] ?? { color: "bg-slate-300", label: "Unknown" };
}
