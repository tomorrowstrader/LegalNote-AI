import { CONSENT_CONFIRMED_TILE_MS } from "@shared/botTile";
import { recallService } from "./recallService";

/**
 * After the solicitor confirms consent: show "Consent confirmed", then
 * "Recording for notes". The picture is cosmetic, so a failure is logged and
 * never affects the consent record. If the server restarts during the pause,
 * the tile stays on "Consent confirmed", which is still true.
 */
export async function showConsentConfirmedTile(
  botId: string,
  delayMs: number = CONSENT_CONFIRMED_TILE_MS,
  service: Pick<typeof recallService, "setBotTile"> = recallService,
): Promise<void> {
  try {
    await service.setBotTile(botId, "consent_confirmed");
  } catch (err) {
    console.warn(`[BotTile] Could not show "Consent confirmed" for bot ${botId}:`, err instanceof Error ? err.message : err);
  }
  const timer = setTimeout(() => {
    service.setBotTile(botId, "recording_for_notes").catch((err) => {
      console.warn(`[BotTile] Could not show "Recording for notes" for bot ${botId}:`, err instanceof Error ? err.message : err);
    });
  }, delayMs);
  timer.unref?.();
}
