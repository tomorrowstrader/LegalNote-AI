/**
 * Where every "Book a call" button sends a prospect.
 *
 * The LegalNote Calendly account isn't set up yet (the old
 * calendly.com/legalnote/demo link returns 404), so this is an email to Jazz
 * for now. Once the Calendly event exists, change this one value.
 */
export const BOOK_A_CALL_URL =
  "mailto:jazz.dennis@legalnote.ai?subject=" + encodeURIComponent("LegalNote: 15-minute call");

const isMailto = (url: string) => url.startsWith("mailto:");

/** Link props for an <a>: a new tab for a web page, the same tab for an email link. */
export function bookACallLinkProps(): { href: string; target?: string; rel?: string } {
  return isMailto(BOOK_A_CALL_URL)
    ? { href: BOOK_A_CALL_URL }
    : { href: BOOK_A_CALL_URL, target: "_blank", rel: "noopener noreferrer" };
}

export function openBookACall(): void {
  if (isMailto(BOOK_A_CALL_URL)) {
    window.location.href = BOOK_A_CALL_URL;
  } else {
    window.open(BOOK_A_CALL_URL, "_blank", "noopener,noreferrer");
  }
}
