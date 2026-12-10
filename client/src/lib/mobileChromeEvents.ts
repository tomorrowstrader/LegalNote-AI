/** Cross-component signals for mobile chrome (bottom nav ↔ search / voice / notifications). */

export const OPEN_GLOBAL_SEARCH_EVENT = "legalnote:open-global-search";
export const OPEN_VOICE_COMMAND_EVENT = "legalnote:open-voice-command";
export const OPEN_NOTIFICATIONS_EVENT = "legalnote:open-notifications";

export function openGlobalSearch() {
  window.dispatchEvent(new CustomEvent(OPEN_GLOBAL_SEARCH_EVENT));
}

export function openVoiceCommand() {
  window.dispatchEvent(new CustomEvent(OPEN_VOICE_COMMAND_EVENT));
}

export function openNotifications() {
  window.dispatchEvent(new CustomEvent(OPEN_NOTIFICATIONS_EVENT));
}

export const OPEN_HANDWRITING_EVENT = "legalnote:open-handwriting";

/** Opens the handwritten notes panel (bottom left on desktop, a sheet on mobile). */
export function openHandwriting() {
  window.dispatchEvent(new CustomEvent(OPEN_HANDWRITING_EVENT));
}

export const OPEN_MOBILE_MORE_EVENT = "legalnote:open-mobile-more";

/** Opens the phone More sheet (account, settings, sign out) from the top bar's avatar. */
export function openMobileMore() {
  window.dispatchEvent(new CustomEvent(OPEN_MOBILE_MORE_EVENT));
}
