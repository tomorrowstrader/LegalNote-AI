/**
 * The picture the LegalNote meeting bot shows as its camera tile. Every tile
 * carries a REC mark, because the bot captures audio from the moment it joins.
 *
 * awaiting_consent     joined, solicitor has not confirmed consent (nudges them to ask)
 * consent_confirmed    shown briefly after the solicitor confirms consent
 * recording_for_notes  for the rest of the call
 */
export type BotTileState = "awaiting_consent" | "consent_confirmed" | "recording_for_notes";

/** How long "Consent confirmed" stays up before "Recording for notes". */
export const CONSENT_CONFIRMED_TILE_MS = 10_000;

/**
 * The tile a new bot joins with. Consent confirmed before the meeting, or carried
 * over from an earlier part of the same meeting (a rejoin), goes straight to recording.
 */
export function initialBotTileState(params: {
  consentMode: string | null | undefined;
  consentConfirmed: boolean | null | undefined;
}): BotTileState {
  if (params.consentConfirmed === true) return "recording_for_notes";
  if ((params.consentMode ?? "pre_confirmed") === "pre_confirmed") return "recording_for_notes";
  return "awaiting_consent";
}

/** Whether a consent confirmation should change a live bot's tile. */
export function shouldShowConsentConfirmedTile(importRecord: {
  status: string | null | undefined;
  recallBotId: string | null | undefined;
  consentConfirmed: boolean | null | undefined;
}): boolean {
  return importRecord.status === "live" && !!importRecord.recallBotId && importRecord.consentConfirmed !== true;
}
