import { isTerminalImportFailureMessage } from "./liveBotLifecycle";

type RecoveryImport = {
  status: string;
  botStatus?: string | null;
  errorMessage?: string | null;
};

const BOT_FINISHED_STATUSES = ["done", "recording_done", "call_ended", "fatal"];

/** LegalNote is still in the call: nothing to recover, the live meeting view should simply carry on. */
export function botStillInMeeting(imp: RecoveryImport): boolean {
  return imp.status === "live" && !!imp.botStatus && !BOT_FINISHED_STATUSES.includes(imp.botStatus);
}

/**
 * Whether a video call belongs in the "needs attention" prompt. Not when LegalNote is still in
 * the call (the solicitor is in it too), and not when it failed with nothing recorded: there is
 * nothing to continue, and the matter page and notifications already say what happened.
 */
export function needsRecoveryPrompt(imp: RecoveryImport): boolean {
  if (botStillInMeeting(imp)) return false;
  if (imp.status === "failed" && isTerminalImportFailureMessage(imp.errorMessage)) return false;
  return true;
}
