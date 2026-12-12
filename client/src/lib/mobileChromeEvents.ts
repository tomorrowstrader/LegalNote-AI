/** Cross-component signals for mobile chrome (bottom nav ↔ search / voice / notifications). */

export const OPEN_GLOBAL_SEARCH_EVENT = "legalnote:open-global-search";
export const OPEN_VOICE_COMMAND_EVENT = "legalnote:open-voice-command";
export const OPEN_NOTIFICATIONS_EVENT = "legalnote:open-notifications";

const SEARCH_FOCUS_PROXY_ID = "legalnote-search-focus-proxy";

/**
 * iOS only raises the keyboard for focus given inside the tap itself. The search sheet
 * mounts after the tap, so focus a hidden input now; the sheet's box then takes focus
 * from it and the keyboard stays up, so one tap is enough to type.
 */
export function focusSearchProxy() {
  if (typeof document === "undefined") return;
  document.getElementById(SEARCH_FOCUS_PROXY_ID)?.remove();
  const proxy = document.createElement("input");
  proxy.id = SEARCH_FOCUS_PROXY_ID;
  proxy.type = "text";
  proxy.setAttribute("aria-hidden", "true");
  proxy.tabIndex = -1;
  // 16px stops iOS zooming; kept on screen (top left) so Safari does not scroll to it.
  proxy.style.cssText =
    "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;border:0;padding:0;pointer-events:none;";
  document.body.appendChild(proxy);
  proxy.focus({ preventScroll: true });
  // Safety net if the sheet never takes focus.
  window.setTimeout(() => proxy.remove(), 1500);
}

/** Removes the hidden focus input once the real search box has focus. */
export function releaseSearchFocusProxy() {
  if (typeof document === "undefined") return;
  document.getElementById(SEARCH_FOCUS_PROXY_ID)?.remove();
}

export function openGlobalSearch() {
  focusSearchProxy();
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
