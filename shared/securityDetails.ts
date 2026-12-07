/**
 * Finds security details read out in a meeting: card numbers, sort codes, account
 * numbers, PINs and security codes, passwords and National Insurance numbers.
 *
 * These are flagged for the solicitor to review and redact with a reason. Nothing is
 * redacted automatically: the transcript is a record, so the solicitor decides.
 * Detection is deterministic (no AI call, nothing leaves the server) and leans on
 * keywords ("PIN", "sort code", "account number") so matter references, phone
 * numbers and amounts are not flagged.
 */

export type SecurityDetailKind = "card" | "sort_code" | "account_number" | "pin_or_code" | "password" | "ni_number";

export const SECURITY_DETAIL_LABELS: Record<SecurityDetailKind, string> = {
  card: "Card number",
  sort_code: "Sort code",
  account_number: "Account number",
  pin_or_code: "PIN or security code",
  password: "Password",
  ni_number: "National Insurance number",
};

export interface SecurityDetailFinding {
  utteranceIndex: number;
  kind: SecurityDetailKind;
  label: string;
  /** Character range of the detail inside the utterance text. */
  textStart: number;
  textEnd: number;
}

const DIGIT_WORD = "(?:zero|oh|nought|one|two|three|four|five|six|seven|eight|nine)";
/** Digits as figures ("4921 3381") or words ("four nine two one"), at least 3 long. */
const NUMBER_VALUE = `(?:\\d(?:[\\s.-]?\\d){2,}|${DIGIT_WORD}(?:[\\s,-]+${DIGIT_WORD}){2,})`;

const KEYWORD_RULES: Array<{ kind: SecurityDetailKind; keyword: string; value: string }> = [
  { kind: "sort_code", keyword: "sort\\s*code", value: `(?:\\d{2}[\\s-]?\\d{2}[\\s-]?\\d{2}|${NUMBER_VALUE})` },
  { kind: "account_number", keyword: "account\\s*(?:number|no\\.?)", value: NUMBER_VALUE },
  {
    kind: "pin_or_code",
    keyword:
      "(?:\\bpin(?:\\s*(?:number|code))?|passcode|pass\\s*code|security\\s*(?:code|number|digits)|cvv|cvc|verification\\s*code|one[\\s-]*time\\s*(?:pass)?code|access\\s*code|authori[sz]ation\\s*code|memorable\\s*(?:number|digits))",
    value: NUMBER_VALUE,
  },
  { kind: "password", keyword: "(?:password|memorable\\s*word|passphrase)", value: "[^\\s,.;]{3,}" },
];

/** Up to this many characters may sit between the keyword and the value ("PIN is", "sort code, it's"). */
const GAP = "[^\\d\\n]{0,24}?";

function luhnValid(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

function findInText(text: string): Array<Omit<SecurityDetailFinding, "utteranceIndex" | "label">> {
  const found: Array<Omit<SecurityDetailFinding, "utteranceIndex" | "label">> = [];

  for (const rule of KEYWORD_RULES) {
    const re = new RegExp(`(${rule.keyword})(${GAP})(${rule.value})`, "gi");
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      // "password" needs a linking word so "I reset my password yesterday" is not flagged.
      if (rule.kind === "password" && !/\b(is|was|it's|its|:)\s*$/i.test(m[2]) && !/[:=]/.test(m[2])) continue;
      const textStart = m.index + m[1].length + m[2].length;
      found.push({ kind: rule.kind, textStart, textEnd: textStart + m[3].length });
    }
  }

  // Card numbers stand on their own: 13 to 19 digits that pass the card checksum.
  const cardRe = /\b\d(?:[\s-]?\d){12,18}\b/g;
  let c: RegExpExecArray | null;
  while ((c = cardRe.exec(text))) {
    const digits = c[0].replace(/\D/g, "");
    if (digits.length >= 13 && digits.length <= 19 && luhnValid(digits)) {
      found.push({ kind: "card", textStart: c.index, textEnd: c.index + c[0].length });
    }
  }

  // National Insurance numbers have a fixed shape: two letters, six digits, a letter.
  const niRe = /\b(?!BG|GB|KN|NK|NT|TN|ZZ)[A-CEGHJ-PR-TY-Z][A-CEGHJ-NPR-TW-Z]\s?\d{2}\s?\d{2}\s?\d{2}\s?[A-D]\b/gi;
  let n: RegExpExecArray | null;
  while ((n = niRe.exec(text))) {
    found.push({ kind: "ni_number", textStart: n.index, textEnd: n.index + n[0].length });
  }

  // One finding per stretch of text: drop overlaps, keeping the first.
  found.sort((a, b) => a.textStart - b.textStart || b.textEnd - a.textEnd);
  const kept: typeof found = [];
  for (const f of found) {
    if (kept.some((k) => f.textStart < k.textEnd && f.textEnd > k.textStart)) continue;
    kept.push(f);
  }
  return kept;
}

export function findSecurityDetails(
  utterances: Array<{ text: string }>,
  /** Already redacted ranges, so they are not flagged again. Whole-utterance redactions have no text range. */
  redacted: Array<{ utteranceIndex: number; textStart?: number; textEnd?: number }> = [],
): SecurityDetailFinding[] {
  const out: SecurityDetailFinding[] = [];
  utterances.forEach((u, utteranceIndex) => {
    const mine = redacted.filter((r) => r.utteranceIndex === utteranceIndex);
    if (mine.some((r) => r.textStart === undefined || r.textEnd === undefined)) return;
    for (const f of findInText(u.text || "")) {
      if (mine.some((r) => f.textStart < (r.textEnd as number) && f.textEnd > (r.textStart as number))) continue;
      out.push({ ...f, utteranceIndex, label: SECURITY_DETAIL_LABELS[f.kind] });
    }
  });
  return out;
}

const WITHHELD_TEXT: Record<SecurityDetailKind, string> = {
  card: "[card number not recorded]",
  sort_code: "[sort code not recorded]",
  account_number: "[account number not recorded]",
  pin_or_code: "[code not recorded]",
  password: "[password not recorded]",
  ni_number: "[National Insurance number not recorded]",
};

/**
 * Last line of defence for generated documents (attendance notes, letters): any
 * security detail that reaches the output is replaced by a short marker saying it
 * was not recorded, so the solicitor sees that something was withheld.
 *
 * Deterministic and fast (a few regular expressions, no AI call), and it changes
 * nothing when no security detail is present, so normal notes are untouched.
 */
export function withholdSecurityDetails(content: string): { content: string; withheld: SecurityDetailKind[] } {
  if (!content) return { content, withheld: [] };
  const found = findInText(content);
  if (found.length === 0) return { content, withheld: [] };
  let out = "";
  let cursor = 0;
  for (const f of found) {
    out += content.slice(cursor, f.textStart) + WITHHELD_TEXT[f.kind];
    cursor = f.textEnd;
  }
  out += content.slice(cursor);
  return { content: out, withheld: found.map((f) => f.kind) };
}
