import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { apiRequest, getApiErrorMessage, queryClient } from "@/lib/queryClient";
import {
  autoLeaveDeadlineSeconds,
  formatWaitRemaining,
  isTerminalImportFailureMessage,
} from "@shared/liveBotLifecycle";

const STORAGE_KEY = "ln-live-bot-session";

export type LiveBotPhase =
  | "joining"
  | "waiting"
  | "recording"
  | "ended"
  | "processing"
  | "complete"
  | "awaiting_assignment"
  | "error";

export interface LiveBotSession {
  importId: string;
  botId: string;
  caseId?: string | null;
  caseTitle?: string | null;
  meetingUrl?: string | null;
  consentMode?: "pre_confirmed" | "in_meeting";
  startedAt: number;
}

interface BotPollResponse {
  importId: string;
  botId: string;
  botStatus: string;
  importStatus: string;
  statusLabel?: string;
  consentMode?: string;
  consentConfirmed?: boolean;
  participants?: Array<{ name: string }>;
  subCode?: string | null;
  errorMessage?: string | null;
}

interface LiveBotSessionContextType {
  session: LiveBotSession | null;
  phase: LiveBotPhase;
  botStatus: string | null;
  importStatus: string | null;
  subCode: string | null;
  errorMessage: string | null;
  consentConfirmed: boolean;
  elapsedSeconds: number;
  /** Seconds until Recall auto-leave while waiting; null when not applicable. */
  waitRemainingSeconds: number | null;
  waitRemainingLabel: string | null;
  panelOpen: boolean;
  setPanelOpen: (open: boolean) => void;
  /** True while any LiveBotModal instance is open - hides the floating pill. */
  liveBotModalOpen: boolean;
  setLiveBotModalOpen: (open: boolean) => void;
  startSession: (session: Omit<LiveBotSession, "startedAt"> & { startedAt?: number }) => void;
  clearSession: () => void;
  /** Leave before recording starts - discards; no attendance note. */
  cancelSession: () => Promise<{ success: boolean; errorMessage?: string }>;
  /** Leave during recording - still produces the attendance note from what was captured. */
  stopSession: () => Promise<{ success: boolean; errorMessage?: string }>;
  cancelling: boolean;
  stopping: boolean;
}

const LiveBotSessionContext = createContext<LiveBotSessionContextType | undefined>(undefined);

function phaseFromStatuses(
  botStatus: string | null,
  importStatus: string | null,
  errorMessage?: string | null,
): LiveBotPhase {
  if (importStatus === "failed") return "error";
  if (
    isTerminalImportFailureMessage(errorMessage) &&
    (importStatus === "pending" || importStatus === "live" || importStatus === "transcribing")
  ) {
    return "error";
  }
  if (importStatus === "completed") return "complete";
  if (importStatus === "awaiting_assignment") return "awaiting_assignment";
  // A meeting record can still read "pending" while LegalNote is in the call: the bot decides.
  const botInCall =
    botStatus === "in_call_recording" ||
    botStatus === "in_call_not_recording" ||
    botStatus === "in_waiting_room" ||
    botStatus === "joining_call" ||
    botStatus === "joining";
  if (importStatus === "pending" && botInCall) {
    // fall through to the bot's own status below
  } else if (importStatus === "transcribing" || importStatus === "pending" || importStatus === "downloading") return "processing";
  if (botStatus === "fatal") return "error";
  if (botStatus === "left_user_cancelled" || botStatus === "left_consent_declined") return "error";
  if (botStatus === "call_ended" || botStatus === "done" || botStatus === "recording_done") return "ended";
  if (botStatus === "in_call_recording") return "recording";
  if (botStatus === "in_waiting_room" || botStatus === "joining_call" || botStatus === "joining") return "waiting";
  if (botStatus === "in_call_not_recording") return "joining";
  return "joining";
}

/** A session older than this is never real: meetings end, and the bot leaves, long before. */
const MAX_SESSION_AGE_MS = 6 * 60 * 60 * 1000;
/** Consecutive failed status checks (5 seconds apart) before the widget stops claiming the call is live. */
const MAX_POLL_FAILURES = 12;

/** The server says this bot's meeting is over or gone: nothing left to cancel or stop. */
function isSessionGone(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  return /^(404|409):/.test(raw) || /no longer active|bot not found/i.test(raw);
}

function readStoredSession(): LiveBotSession | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LiveBotSession;
    if (!parsed?.botId || !parsed?.importId) return null;
    if (!parsed.startedAt || Date.now() - parsed.startedAt > MAX_SESSION_AGE_MS) {
      sessionStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeStoredSession(session: LiveBotSession | null) {
  try {
    if (!session) sessionStorage.removeItem(STORAGE_KEY);
    else sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    // ignore quota / private mode
  }
}

export function LiveBotSessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<LiveBotSession | null>(() => readStoredSession());
  const [botStatus, setBotStatus] = useState<string | null>(null);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [subCode, setSubCode] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [panelOpen, setPanelOpen] = useState(false);
  const [liveBotModalOpen, setLiveBotModalOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [stopping, setStopping] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const notifiedEndRef = useRef(false);
  const openedForResultRef = useRef(false);
  const liveBotModalOpenRef = useRef(false);
  liveBotModalOpenRef.current = liveBotModalOpen;

  const phase = useMemo(
    () => phaseFromStatuses(botStatus, importStatus, errorMessage),
    [botStatus, importStatus, errorMessage],
  );

  const waitRemainingSeconds = useMemo(() => {
    if (!session) return null;
    if (phase !== "waiting" && phase !== "joining") return null;
    const deadline = autoLeaveDeadlineSeconds(botStatus);
    if (deadline == null) return null;
    return Math.max(0, deadline - elapsedSeconds);
  }, [session, phase, botStatus, elapsedSeconds]);

  const waitRemainingLabel = useMemo(() => {
    if (waitRemainingSeconds == null) return null;
    return formatWaitRemaining(waitRemainingSeconds);
  }, [waitRemainingSeconds]);

  const clearSession = useCallback(() => {
    setSession(null);
    writeStoredSession(null);
    setBotStatus(null);
    setImportStatus(null);
    setSubCode(null);
    setErrorMessage(null);
    setConsentConfirmed(false);
    setElapsedSeconds(0);
    setPanelOpen(false);
    setCancelling(false);
    setStopping(false);
    notifiedEndRef.current = false;
    openedForResultRef.current = false;
    if (pollRef.current) clearInterval(pollRef.current);
    if (timerRef.current) clearInterval(timerRef.current);
    pollRef.current = null;
    timerRef.current = null;
  }, []);

  const startSession = useCallback(
    (next: Omit<LiveBotSession, "startedAt"> & { startedAt?: number }) => {
      const full: LiveBotSession = {
        ...next,
        startedAt: next.startedAt ?? Date.now(),
      };
      setSession(full);
      writeStoredSession(full);
      setBotStatus("joining_call");
      setImportStatus("live");
      setSubCode(null);
      setErrorMessage(null);
      setConsentConfirmed(next.consentMode === "pre_confirmed");
      setElapsedSeconds(0);
      notifiedEndRef.current = false;
      openedForResultRef.current = false;
      setPanelOpen(false);
    },
    [],
  );

  const cancelSession = useCallback(async () => {
    if (!session?.botId) return { success: false, errorMessage: "No active session" };
    setCancelling(true);
    try {
      const data = await apiRequest<{
        success: boolean;
        errorMessage?: string;
        importStatus?: string;
      }>("POST", `/api/recall/bot/${session.botId}/cancel`, {});
      // The solicitor chose this: the widget's toast confirms it. No "not captured" alarm.
      clearSession();
      if (session.caseId) {
        queryClient.invalidateQueries({ queryKey: [`/api/cases/${session.caseId}`] });
        queryClient.invalidateQueries({ queryKey: [`/api/cases/${session.caseId}/live-import`] });
      }
      queryClient.invalidateQueries({ queryKey: ["/api/recall/meetings"] });
      return { success: true, errorMessage: data.errorMessage || undefined };
    } catch (err: any) {
      if (isSessionGone(err)) {
        // Already over on the server (it ended, failed or was processed): clear the stale widget instead of an error.
        clearSession();
        queryClient.invalidateQueries({ queryKey: ["/api/recall/meetings"] });
        return { success: true, errorMessage: "This meeting had already ended, so there was nothing to cancel. Check Case Files for any recording." };
      }
      const msg = getApiErrorMessage(err, "Could not cancel LegalNote");
      setErrorMessage(msg);
      return { success: false, errorMessage: msg };
    } finally {
      setCancelling(false);
    }
  }, [session, clearSession]);

  const stopSession = useCallback(async () => {
    if (!session?.botId) return { success: false, errorMessage: "No active session" };
    setStopping(true);
    try {
      await apiRequest<{
        success: boolean;
        importStatus?: string;
        botStatus?: string;
      }>("POST", `/api/recall/bot/${session.botId}/stop`, {});
      // Leave import live - poll / webhook will advance into processing
      setBotStatus("call_ended");
      setImportStatus((prev) => prev || "live");
      setErrorMessage(null);
      // The corner pill shows Meeting-to-Matter progress; the screen stays free.
      if (session.caseId) {
        queryClient.invalidateQueries({ queryKey: [`/api/cases/${session.caseId}`] });
        queryClient.invalidateQueries({ queryKey: [`/api/cases/${session.caseId}/live-import`] });
      }
      queryClient.invalidateQueries({ queryKey: ["/api/recall/meetings"] });
      return { success: true };
    } catch (err: any) {
      if (isSessionGone(err)) {
        clearSession();
        queryClient.invalidateQueries({ queryKey: ["/api/recall/meetings"] });
        return { success: true };
      }
      const msg = getApiErrorMessage(err, "Could not stop LegalNote");
      setErrorMessage(msg);
      return { success: false, errorMessage: msg };
    } finally {
      setStopping(false);
    }
  }, [session, clearSession]);

  // Elapsed timer while session is active and not terminal
  useEffect(() => {
    if (!session) return;
    if (phase === "complete" || phase === "error" || phase === "awaiting_assignment") return;

    const tick = () => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - session.startedAt) / 1000)));
    };
    tick();
    timerRef.current = setInterval(tick, 1000);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [session, phase]);

  // Global poll - survives modal close
  useEffect(() => {
    if (!session?.botId) return;

    let failures = 0;
    const poll = async () => {
      try {
        const data = await apiRequest<BotPollResponse>("GET", `/api/recall/bot/${session.botId}`);
        // Counts as a failed check while Recall can't confirm the bot, so a vanished bot can't stay "live" forever.
        failures = (data as { recallUnavailable?: boolean }).recallUnavailable ? failures + 1 : 0;
        if (failures >= MAX_POLL_FAILURES && data.importStatus === "live") throw new Error("recall unavailable");
        // Cancelled on purpose (from the widget, another tab, or by cancelling the meeting):
        // nothing went wrong, so close quietly instead of reporting a meeting not captured.
        if (data.importStatus === "failed" && data.botStatus === "left_user_cancelled") {
          clearSession();
          return;
        }
        setBotStatus(data.botStatus);
        setImportStatus(data.importStatus);
        if (data.subCode) setSubCode(data.subCode);
        if (data.errorMessage) setErrorMessage(data.errorMessage);
        if (data.consentConfirmed) setConsentConfirmed(true);

        const nextPhase = phaseFromStatuses(data.botStatus, data.importStatus, data.errorMessage);

        // While the note is being made the corner pill shows progress and the screen stays
        // free. The panel opens only once there is something to act on.
        if (
          !openedForResultRef.current &&
          (nextPhase === "complete" || nextPhase === "awaiting_assignment" || nextPhase === "error")
        ) {
          openedForResultRef.current = true;
          if (!liveBotModalOpenRef.current) setPanelOpen(true);
        }
        if (
          !notifiedEndRef.current &&
          (nextPhase === "ended" ||
            nextPhase === "processing" ||
            nextPhase === "complete" ||
            nextPhase === "awaiting_assignment" ||
            nextPhase === "error")
        ) {
          notifiedEndRef.current = true;
          if (session.caseId) {
            queryClient.invalidateQueries({ queryKey: [`/api/cases/${session.caseId}`] });
            queryClient.invalidateQueries({ queryKey: [`/api/cases/${session.caseId}/live-import`] });
            queryClient.invalidateQueries({ queryKey: ["/api/recall/meetings"] });
          }
          queryClient.invalidateQueries({ queryKey: ["/api/recall/imports/unassigned"] });
        }

        if (nextPhase === "complete" || nextPhase === "error") {
          if (session.caseId) {
            queryClient.invalidateQueries({ queryKey: [`/api/cases/${session.caseId}`] });
            queryClient.invalidateQueries({ queryKey: [`/api/cases/${session.caseId}/documents`] });
          }
        }
      } catch (err) {
        // A bot the server no longer knows: clear it. Otherwise ignore brief blips, but stop the
        // "Joining call" timer counting forever if status checks keep failing.
        if (/^404:/.test(err instanceof Error ? err.message : "")) { clearSession(); return; }
        // "Too many requests" means the server is busy with us, not that the meeting is lost.
        if (/^429:/.test(err instanceof Error ? err.message : "")) return;
        if (!/recall unavailable/.test(err instanceof Error ? err.message : "")) failures += 1;
        if (failures >= MAX_POLL_FAILURES && pollRef.current) {
          setImportStatus("failed");
          setErrorMessage("Lost contact with this meeting. Check Case Files for any recording, then close this.");
          if (pollRef.current) clearInterval(pollRef.current);
          pollRef.current = null;
        }
      }
    };

    poll();
    pollRef.current = setInterval(poll, 5000);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [session?.botId, session?.caseId, clearSession]);

  const value = useMemo(
    () => ({
      session,
      phase,
      botStatus,
      importStatus,
      subCode,
      errorMessage,
      consentConfirmed,
      elapsedSeconds,
      waitRemainingSeconds,
      waitRemainingLabel,
      panelOpen,
      setPanelOpen,
      liveBotModalOpen,
      setLiveBotModalOpen,
      startSession,
      clearSession,
      cancelSession,
      stopSession,
      cancelling,
      stopping,
    }),
    [
      session,
      phase,
      botStatus,
      importStatus,
      subCode,
      errorMessage,
      consentConfirmed,
      elapsedSeconds,
      waitRemainingSeconds,
      waitRemainingLabel,
      panelOpen,
      liveBotModalOpen,
      startSession,
      clearSession,
      cancelSession,
      stopSession,
      cancelling,
      stopping,
    ],
  );

  return (
    <LiveBotSessionContext.Provider value={value}>{children}</LiveBotSessionContext.Provider>
  );
}

export function useLiveBotSession() {
  const ctx = useContext(LiveBotSessionContext);
  if (!ctx) {
    throw new Error("useLiveBotSession must be used within a LiveBotSessionProvider");
  }
  return ctx;
}

/** Safe hook for components that may render outside the provider (e.g. tests). */
export function useLiveBotSessionOptional() {
  return useContext(LiveBotSessionContext);
}
