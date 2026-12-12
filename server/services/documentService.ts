import { getPrivilegedLLMProvider } from './llm/providerFactory';
import { formatMarkedMomentsForNote, type MarkedMoment } from "@shared/markedMoments";
import { formatHandwrittenNotesForNote, HANDWRITTEN_SPEAKER, type HandwrittenPageForNote } from "@shared/ink";
import { privilegedComplete } from './llm/privilegedComplete';
import { ALL_RECORDING_TYPES } from '@shared/recordingTypes';
import { believableDeadline, deadlinePromptLine } from '@shared/extractedDueDate';
import {
  attendanceFeeEarnerLead,
  attendanceSpeakerAttribution,
  attendanceTranscriptPresenceRule,
  formatMeetingCastInstructions,
  type MeetingCast,
} from '@shared/meetingCast';
import { professionalActionLabel } from '@shared/professionalIdentity';
import { attendanceEnquiryRule } from '@shared/instructionStatus';
import type { PracticeArea } from '@shared/schema';
import { getPracticeAreaPromptContext } from './practiceAreaConfig';
import { DERIVATION_ENGINE_RULES } from './derivationEngine';
import {
  formatRelationshipDurationFactsBlock,
  type RelationshipDurationResult,
} from './relationshipDuration';
import {
  createVerificationWarning,
  findQuoteLocation,
  type VerificationWarning,
  type VerificationWarningCategory,
} from '@shared/verificationWarnings';
import { normalizeAttendanceSectionLabels } from '@shared/attendanceNoteFormat';
import { enrichContentWithGapEvidence, suppressStatedReasoningGaps } from '@shared/reasoningGapEvidence';
import { insertPaymentSafetySection, resolvePaymentSafetyNotice } from '@shared/paymentSafety';
import { findReleaseBlockers } from "./documentGovernanceGate";
import { withholdSecurityDetails } from "@shared/securityDetails";
import { formatNumberedTranscript, resolveObligationSource } from "@shared/obligationSource";

/**
 * Post-process document content to ensure known section headings are bold.
 * Only matches specific legal document section headings to avoid false positives.
 * Idempotent - already bold headings are not re-wrapped.
 */
function ensureBoldHeadings(content: string): string {
  const knownHeadings = [
    'ATTENDANCE NOTE',
    'MEETING SUMMARY',
    'MATTERS DISCUSSED',
    'NEXT STEPS',
    'KEY POINTS',
    'CRITICAL ISSUES IDENTIFIED',
    'IMMEDIATE ACTIONS REQUIRED',
    'CLIENT CONCERNS',
    'SOLICITOR RECOMMENDATIONS',
    'MATTER SUMMARY',
    'OUTSTANDING ACTION ITEMS',
    'IMPORTANT DATES',
    'SUGGESTED AGENDA ITEMS',
    'CLIENT CONFIRMATION',
    'INTRODUCTION',
    'BACKGROUND',
    'SUMMARY',
    'CONCLUSION',
    'ASSETS SUMMARY',
    'DISCUSSION POINTS',
    'ACTION ITEMS',
    'DECISIONS MADE',
    'PURPOSE OF MEETING',
    'ADDITIONAL NOTES',
    'Attendance Note',
    'Meeting Summary',
    'Matters Discussed',
    'Next Steps',
    'Key Points',
    'Critical Issues Identified',
    'Immediate Actions Required',
    'Client Concerns',
    'Solicitor Recommendations',
    'Matter Summary',
    'Outstanding Action Items',
    'Important Dates',
    'Suggested Agenda Items',
    'Client Confirmation',
    'Introduction',
    'Background',
    'Summary',
    'Conclusion',
    'Assets Summary',
    'Discussion Points',
    'Action Items',
    'Decisions Made',
    'Purpose of Meeting',
    'Additional Notes',
    'Key Discussion Points from Previous Meeting',
    'AML COMPLIANCE SUMMARY',
    'AML Compliance Summary',
    'Identity Verification',
    'Nature and Purpose of Instruction',
    'Source of Funds',
    'Beneficial Ownership',
    'PEP/Sanctions Status',
    'Risk Assessment',
    'Enhanced Due Diligence (EDD)',
    'Solicitor Confirmation',
    'Fee earner confirmation',
  ];
  
  let result = content;
  
  for (const heading of knownHeadings) {
    const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const numberedPattern = new RegExp(
      `^(\\d+\\.)\\s+(?!\\*\\*)${escaped}(?!\\*\\*)(:?)$`,
      'gm'
    );
    result = result.replace(numberedPattern, `$1 **${heading}**$2`);
    
    const standalonePattern = new RegExp(
      `^(?!\\*\\*)${escaped}(?!\\*\\*)(:?)$`,
      'gm'
    );
    result = result.replace(standalonePattern, `**${heading}**$1`);
  }
  
  result = ensureSectionSpacing(result);
  
  return result;
}

function ensureSectionSpacing(content: string): string {
  const lines = content.split('\n');
  const result: string[] = [];
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    const isHeadingLine = trimmed.startsWith('## ') || trimmed.startsWith('### ') ||
      /^\*\*[A-Z]/.test(trimmed) || /^\d+\.\s+\*\*/.test(trimmed);
    
    if (isHeadingLine && i > 0) {
      const prevLine = result.length > 0 ? result[result.length - 1].trim() : '';
      if (prevLine !== '') {
        result.push('');
      }
    }
    
    result.push(line);
  }
  
  return result.join('\n');
}

const VERIFICATION_PARSE_FALLBACK =
  'Verification response could not be parsed - review is required before this document is added to the client file';

function verificationFailureWarning(message: string): VerificationWarning {
  return createVerificationWarning({
    category: 'verification_failure',
    documentQuote: '',
    explanation: message,
  });
}

const VERIFIER_NON_DEFECT_TRIGGERS = [
  'withdraw',
  'withdrawing',
  'not a defect',
  'no defect',
  'not defective',
  'is correct arithmetic',
  'correct practice',
  'not flagged',
  'no unsupported content',
] as const;

function getVerifierNonDefectTrigger(text: string): string | null {
  const lower = text.toLowerCase();
  for (const trigger of VERIFIER_NON_DEFECT_TRIGGERS) {
    if (lower.includes(trigger)) return trigger;
  }
  return null;
}

function isVerifierNonDefectEntry(text: string): boolean {
  return getVerifierNonDefectTrigger(text) !== null;
}

function logVerifierNonDefectDrop(text: string, context: string): void {
  const trigger = getVerifierNonDefectTrigger(text);
  if (!trigger) return;
  if (process.env.VERIFY_RAW_LOG === '1') {
    console.log('[verify-drop-non-defect]', JSON.stringify({ context, trigger, text }));
  }
}

function shouldDropVerifierNonDefectEntry(text: string, context: string): boolean {
  const trigger = getVerifierNonDefectTrigger(text);
  if (!trigger) return false;
  logVerifierNonDefectDrop(text, context);
  return true;
}

function logVerifierShapeDrop(item: unknown): void {
  if (process.env.VERIFY_RAW_LOG === '1') {
    console.log('[verify-drop-shape]', JSON.stringify({ item }));
  }
}

function normalizeVerificationStatementItem(item: unknown): string | null {
  if (typeof item === 'string') {
    const trimmed = item.trim();
    if (!trimmed || shouldDropVerifierNonDefectEntry(trimmed, 'string')) return null;
    return assertNormalizedWarningString(trimmed);
  }
  if (item && typeof item === 'object') {
    const record = item as Record<string, unknown>;

    const offendingStatement =
      typeof record.offending_statement === 'string' ? record.offending_statement.trim() : '';
    if (offendingStatement && !shouldDropVerifierNonDefectEntry(offendingStatement, 'offending_statement')) {
      const explanation = pickVerificationExplanation(record);
      if (explanation && explanation !== offendingStatement) {
        const combined = `${offendingStatement} — ${explanation}`;
        if (shouldDropVerifierNonDefectEntry(combined, 'offending_statement+explanation')) return null;
        return assertNormalizedWarningString(combined);
      }
      return assertNormalizedWarningString(offendingStatement);
    }

    for (const key of ['document_quote', 'documentQuote', 'statement', 'text', 'quote', 'description', 'content']) {
      const value = record[key];
      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed && !shouldDropVerifierNonDefectEntry(trimmed, key)) {
          return assertNormalizedWarningString(trimmed);
        }
      }
    }

    for (const key of ['issue', 'reason', 'explanation']) {
      const value = record[key];
      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed && !shouldDropVerifierNonDefectEntry(trimmed, key)) {
          return assertNormalizedWarningString(trimmed);
        }
      }
    }

    console.error('Verification warning normalisation failure — could not extract statement from object:', JSON.stringify(item));
    logVerifierShapeDrop(item);
    return null;
  }
  if (item != null) {
    const asString = String(item).trim();
    if (!asString || shouldDropVerifierNonDefectEntry(asString, 'coerced')) return null;
    return assertNormalizedWarningString(asString);
  }
  return null;
}

function pickVerificationExplanation(record: Record<string, unknown>): string | null {
  for (const key of ['issue', 'reason', 'explanation', 'rationale']) {
    const value = record[key];
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed && !isVerifierNonDefectEntry(trimmed)) return trimmed;
    }
  }
  return null;
}

function assertNormalizedWarningString(text: string): string {
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || /"issue"\s*:/.test(trimmed)) {
    console.error('Verification warning normalisation failure — raw object reached warnings array:', trimmed);
  }
  return trimmed;
}

function pickStructuredDocumentQuote(record: Record<string, unknown>): string {
  for (const key of [
    'document_quote',
    'documentQuote',
    'offending_statement',
    'statement',
    'quote',
    'text',
  ]) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function pickStructuredTranscriptQuote(record: Record<string, unknown>): string | null {
  for (const key of ['transcript_quote', 'transcriptQuote', 'meeting_quote', 'source_quote']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

function inferStructuredCategory(
  rawCategory: unknown,
  documentQuote: string,
  explanation: string,
  defaultCategory: VerificationWarningCategory,
): VerificationWarningCategory {
  if (typeof rawCategory === 'string') {
    const normalized = rawCategory.trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (normalized === 'unsupported_attribution' || normalized === 'attribution') {
      return 'unsupported_attribution';
    }
    if (normalized === 'contradiction' || normalized === 'contradicts') return 'contradiction';
    if (normalized === 'advice_without_reasoning' || normalized === 'missing_reasoning') {
      return 'advice_without_reasoning';
    }
    if (normalized === 'unsupported_content' || normalized === 'unsupported') {
      return 'unsupported_content';
    }
  }
  const blob = `${documentQuote} ${explanation}`.toLowerCase();
  if (
    blob.includes('i noted') ||
    blob.includes('attributes') ||
    blob.includes('attribution') ||
    blob.includes('as advice given')
  ) {
    return 'unsupported_attribution';
  }
  if (blob.includes('contradict')) return 'contradiction';
  return defaultCategory;
}

function normalizeStructuredVerificationItem(
  item: unknown,
  defaultCategory: VerificationWarningCategory,
  document: string,
  transcript: string,
): VerificationWarning | null {
  if (typeof item === 'string') {
    const trimmed = item.trim();
    if (!trimmed || shouldDropVerifierNonDefectEntry(trimmed, 'string')) return null;
    const sep = trimmed.includes(' - ') ? ' - ' : trimmed.includes(' – ') ? ' – ' : null;
    const documentQuote = sep ? trimmed.slice(0, trimmed.indexOf(sep)).trim() : trimmed;
    const explanation = sep
      ? trimmed.slice(trimmed.indexOf(sep) + sep.length).trim()
      : 'This statement could not be verified against the meeting record.';
    if (shouldDropVerifierNonDefectEntry(`${documentQuote} ${explanation}`, 'string-structured')) {
      return null;
    }
    return enrichWarningLocations(
      createVerificationWarning({
        category: inferStructuredCategory(null, documentQuote, explanation, defaultCategory),
        documentQuote,
        explanation,
      }),
      document,
      transcript,
    );
  }

  if (!item || typeof item !== 'object') {
    const asString = item != null ? String(item).trim() : '';
    if (!asString || shouldDropVerifierNonDefectEntry(asString, 'coerced')) return null;
    return enrichWarningLocations(
      createVerificationWarning({
        category: defaultCategory,
        documentQuote: asString,
        explanation: 'This statement could not be verified against the meeting record.',
      }),
      document,
      transcript,
    );
  }

  const record = item as Record<string, unknown>;
  const documentQuote = pickStructuredDocumentQuote(record);
  const explanation =
    pickVerificationExplanation(record) ||
    (documentQuote
      ? 'This statement could not be verified against the meeting record.'
      : normalizeVerificationStatementItem(item) || '');
  if (!documentQuote && !explanation) {
    logVerifierShapeDrop(item);
    return null;
  }
  const combined = `${documentQuote} ${explanation}`.trim();
  if (shouldDropVerifierNonDefectEntry(combined, 'structured')) return null;

  const transcriptQuote = pickStructuredTranscriptQuote(record);

  return enrichWarningLocations(
    createVerificationWarning({
      category: inferStructuredCategory(record.category, documentQuote, explanation, defaultCategory),
      documentQuote: documentQuote || explanation.slice(0, 200),
      explanation: explanation || 'This statement could not be verified against the meeting record.',
      transcriptQuote,
    }),
    document,
    transcript,
  );
}

function enrichWarningLocations(
  warning: VerificationWarning,
  document: string,
  transcript: string,
): VerificationWarning {
  const documentLocation = warning.documentQuote
    ? findQuoteLocation(document, warning.documentQuote)
    : null;
  const transcriptLocation =
    warning.transcriptQuote ? findQuoteLocation(transcript, warning.transcriptQuote) : null;
  return {
    ...warning,
    documentLocation: documentLocation ?? warning.documentLocation ?? null,
    transcriptLocation: transcriptLocation ?? warning.transcriptLocation ?? null,
  };
}

function normalizeStructuredVerificationStatements(
  items: unknown,
  defaultCategory: VerificationWarningCategory,
  document: string,
  transcript: string,
): VerificationWarning[] {
  if (items == null) return [];
  const list = Array.isArray(items) ? items : [items];
  const out: VerificationWarning[] = [];
  for (const item of list) {
    const warning = normalizeStructuredVerificationItem(item, defaultCategory, document, transcript);
    if (warning) out.push(warning);
  }
  return out;
}

/** Model prose starts here; header/metadata above may legitimately contain dashes. */
function modelProseStartIndex(document: string): number {
  const attendanceIdx = document.indexOf('**MATTERS DISCUSSED**');
  if (attendanceIdx >= 0) return attendanceIdx;
  const letterIdx = document.indexOf('**What we discussed**');
  if (letterIdx >= 0) return letterIdx;
  const summaryIdx = document.indexOf('**Key Points:**');
  if (summaryIdx >= 0) return summaryIdx;
  const callIdx = document.indexOf('**CALL SUMMARY**');
  if (callIdx >= 0) return callIdx;
  return -1;
}

function replaceEmEnDashes(text: string): string {
  const fired: string[] = [];

  let result = text.replace(
    /([\d£][\d,£.]*\d)\s*[\u2013\u2014]\s*([\d£][\d,£.]*\d)/g,
    (match, left, right) => {
      fired.push(match);
      return `${left} to ${right}`;
    },
  );

  result = result.replace(/\s+[\u2013\u2014]\s+/g, (match) => {
    fired.push(match);
    return ', ';
  });

  result = result.replace(/[\u2013\u2014]/g, (match) => {
    fired.push(match);
    return ', ';
  });

  if (fired.length > 0) {
    console.warn(`[dash-guard] Replaced em/en dash in: ${fired.map((s) => JSON.stringify(s)).join(', ')}`);
  }

  return result;
}

function extractAuthoritativeNamesFromDocument(document: string): {
  clientName?: string;
  feeEarnerName?: string;
} {
  const clientMatch =
    document.match(/^\*\*Client Name:\*\*\s+(.+)$/m) ??
    document.match(/^\*\*CLIENT:\*\*\s+(.+)$/m) ??
    document.match(/^\*\*Client:\*\*\s+(.+)$/m);
  const preparedMatch = document.match(/^(?:\*\*)?Prepared by:(?:\*\*)?\s*(.+)$/m);
  return {
    clientName: clientMatch?.[1]?.trim(),
    feeEarnerName: preparedMatch?.[1]?.trim(),
  };
}

function resolveVerificationAuthoritativeNames(
  document: string,
  metadata?: Pick<CaseMetadata, 'clientName' | 'feeEarnerName'>,
): { clientName?: string; feeEarnerName?: string } {
  const fromDocument = extractAuthoritativeNamesFromDocument(document);
  return {
    clientName: metadata?.clientName ?? fromDocument.clientName,
    feeEarnerName: metadata?.feeEarnerName ?? fromDocument.feeEarnerName,
  };
}

/**
 * Known headings are skipped (left untouched) because they're system-built header/metadata,
 * not model prose. If no known heading is found, sanitize the whole document rather than
 * silently skipping it — safer than maintaining an ever-growing heading list per document type.
 */
export function sanitizeModelProseDashes(document: string): string {
  const proseStart = modelProseStartIndex(document);
  if (proseStart < 0) return replaceEmEnDashes(document);
  return document.slice(0, proseStart) + replaceEmEnDashes(document.slice(proseStart));
}

function buildAttendanceNoteHeader(metadata: CaseMetadata, prefs: Required<FirmPreferences>): string {
  // Grouped metadata block (blank line between pairs). Title is centred in the viewer via CSS.
  const group1 = [
    `**File Ref:** ${metadata.matterReference || 'TBD'}`,
    `**Advisor:** ${metadata.feeEarnerDisplayName ?? 'Not specified'}`,
  ].join('  \n');

  const clientName = metadata.instructionsTaken === false
    ? `${metadata.clientName} (prospective client)`
    : metadata.clientName;
  const group2 = [
    `**Client Name:** ${clientName}`,
    `**Date:** ${metadata.recordingDate}`,
  ].join('  \n');

  const group3Lines: string[] = [];
  if (metadata.units != null && metadata.units > 0) {
    group3Lines.push(`**Time Spent (Units):** ${metadata.units}`);
  }
  if (metadata.durationDisplay) {
    group3Lines.push(`**Duration:** ${metadata.durationDisplay}`);
  }
  const group3 = group3Lines.join('  \n');

  const metadataBlock = [group1, group2, group3].filter(Boolean).join('\n\n');

  return `**ATTENDANCE NOTE**

${metadataBlock}

`;
}

function buildAttendanceNoteFooter(metadata: CaseMetadata, prefs: Required<FirmPreferences>): string {
  let footer = '';
  if (metadata.durationDisplay) {
    footer += `\n\n**Time Engaged:** ${metadata.durationDisplay}\n`;
  }

  footer += `\nThis attendance note is subject to legal professional privilege.

**Prepared by:** ${metadata.feeEarnerDisplayName ?? 'Not specified'}
**Date Prepared:** ${metadata.datePrepared ?? metadata.recordingDate}`;

  if (prefs.includeClientConfirmation) {
    footer += `\n\n**CLIENT CONFIRMATION**

I confirm the above is an accurate record of our meeting.

Client Signature: ________________

Date: ________________`;
  }

  return footer;
}

function stripTrailingAttendanceFooter(body: string): string {
  const footerPatterns = [
    /\n(?:\*\*)?Time Engaged:/i,
    /\n(?:\*\*)?Date prepared:/i,
    /\n(?:\*\*)?Prepared by:/i,
    /\nlegal professional privilege/i,
    /\nThis attendance note is subject to legal professional privilege/i,
    /\nYours sincerely[,]?/i,
    /\nYours faithfully[,]?/i,
    /\nKind regards[,]?/i,
    /\n\*\*CLIENT CONFIRMATION\*\*/i,
  ];
  let cutAt = body.length;
  for (const pattern of footerPatterns) {
    const idx = body.search(pattern);
    if (idx >= 0 && idx < cutAt) cutAt = idx;
  }
  if (cutAt < body.length) {
    const stripped = body.slice(cutAt).trimEnd();
    console.warn(`[footer-strip] Removed trailing model footer content: ${JSON.stringify(stripped)}`);
  }
  return body.slice(0, cutAt).trimEnd();
}

function extractGeneratedBody(content: string, startMarker: string): string {
  const idx = content.indexOf(startMarker);
  if (idx >= 0) {
    return stripTrailingAttendanceFooter(content.slice(idx).trim());
  }
  console.warn(`Expected start marker "${startMarker}" not found in model output; using full output`);
  return stripTrailingAttendanceFooter(content.trim());
}

function assembleAttendanceNoteDocument(
  modelBody: string,
  metadata: CaseMetadata,
  prefs: Required<FirmPreferences>,
): string {
  const body = extractGeneratedBody(modelBody, '**MATTERS DISCUSSED**');
  const mattersBody = body.startsWith('**MATTERS DISCUSSED**')
    ? body
    : `**MATTERS DISCUSSED**\n\n${body}`;
  const formattedBody = normalizeAttendanceSectionLabels(mattersBody);
  return `${buildAttendanceNoteHeader(metadata, prefs)}${formattedBody}${buildAttendanceNoteFooter(metadata, prefs)}`;
}

/** Output budget for long full-meeting attendance notes (Claude Sonnet supports well above this). */
const DOCUMENT_GENERATION_MAX_TOKENS = 16384;
const DOCUMENT_CONTINUATION_MAX_PASSES = 2;

/**
 * Heuristic: model hit max_tokens mid-sentence / mid-section.
 * Used before footer assembly so we can request a continuation rather than
 * gluing the privilege footer onto a cut-off body.
 */
export function looksLikeTruncatedDocumentBody(content: string): boolean {
  const trimmed = content.replace(/\s+$/, '').trim();
  if (trimmed.length < 40) return false;

  if (
    /(?:What was discussed:|Advice given:|Key points advised:|Reasoning behind advice and decisions:|Client's instructions and response:)\s*$/i.test(
      trimmed,
    )
  ) {
    return true;
  }

  const last = trimmed.slice(-1);
  if (/[.!?…]/.test(last)) return false;
  if (last === '"' || last === ')' || last === ']') return false;
  // Open bold / incomplete heading
  if (last === '*' || last === ':') return true;
  if (/[A-Za-z0-9,;]/.test(last)) return true;
  if (
    /\b(?:the|a|an|to|of|and|or|that|this|may|not|for|with|from|into|will|would|should|could|must|is|are|be|been|being|produce|regarding|including|without|under)\s*$/i.test(
      trimmed,
    )
  ) {
    return true;
  }
  return false;
}

/**
 * Catches cases where a "continue the document" call doesn't return new document
 * content but instead talks ABOUT the document (e.g. explaining that it was already
 * complete, or reasoning about what the "correct output" should be). That reasoning
 * must never be appended to the document.
 */
const RELEASE_CORRECTION_INSTRUCTION = `FINAL CHECK: your output is the finished document and nothing else. Never comment on the document or on how it was prepared. Never write speaker labels such as "Speaker A": use the person's name or role where the meeting establishes it, and otherwise "another attendee". Never write page numbers or page markers.`;

const CONTINUATION_META_COMMENTARY_PATTERNS = [
  /no continuation (?:is |was )?(?:required|needed)/i,
  /does not require (?:a |any )?continuation/i,
  /nothing (?:further |else )?to continue/i,
  /since this is a continuation task/i,
  /the document (?:appears to have|was|is) (?:already )?complete/i,
  /the correct output is/i,
  /is a duplicate and should be (?:deleted|removed)/i,
  /the only anomaly/i,
  /\bdocument appears to have (?:ended|ceased)/i,
  /\bappears to have ended cleanly\b/i,
];

export function isContinuationMetaCommentary(continuation: string): boolean {
  const text = continuation.trim();
  if (!text) return false;
  return CONTINUATION_META_COMMENTARY_PATTERNS.some((pattern) => pattern.test(text));
}

/** Catches cases where a continuation response just repeats the tail of what's already there. */
export function isDuplicateContinuation(existing: string, continuation: string): boolean {
  const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
  const contHead = normalize(continuation).slice(0, 120);
  if (contHead.length < 20) return false;
  const existingTail = normalize(existing.slice(-1000));
  return existingTail.includes(contHead);
}

/**
 * Several document types (internal meeting note, file note, telephone/court attendance
 * note, police station record) have the model write its own standard closing privilege
 * sentence as the last line of the body. If that line is already present, the document
 * is genuinely complete — never request a continuation for it, even when the provider
 * reports stopReason "max_tokens" (which can happen simply because the full document
 * used most of the output budget, not because it was cut off).
 */
export function hasRecognizedClosingLine(content: string): boolean {
  const tail = content.slice(-400);
  return /subject to legal professional privilege/i.test(tail);
}

/** Join a continuation onto a truncated body without restarting the document. */
export function joinDocumentContinuation(existing: string, continuation: string): string {
  let cont = continuation.trim();
  if (!cont) return existing.trimEnd();

  cont = cont.replace(/^\*\*(?:ATTENDANCE NOTE|MATTERS DISCUSSED|MEETING SUMMARY)\*\*\s*/i, '');
  // Mid-sentence cutoff: prefer a single space; paragraph break if continuation looks like a new block
  const needsParagraph =
    /^\*\*\d+\./.test(cont) ||
    /^(?:What was discussed:|Advice given:|Key points advised:|Reasoning behind advice and decisions:|Client's instructions and response:)/i.test(
      cont,
    );
  if (needsParagraph) {
    return `${existing.trimEnd()}\n\n${cont}`;
  }
  return `${existing.trimEnd()} ${cont}`;
}

function buildSummaryHeader(metadata: CaseMetadata): string {
  return `**Client:** ${metadata.clientName}
**Matter reference:** ${metadata.matterReference || 'TBD'}
**Date:** ${metadata.recordingDate}

`;
}

function buildClientLetterFooter(metadata: CaseMetadata): string {
  const feeEarner = metadata.feeEarnerDisplayName ?? metadata.feeEarnerName ?? 'Not specified';
  const firm = metadata.firmName ?? 'Not specified';
  return `\n\nYours sincerely,\n\n${feeEarner}\n${firm}`;
}

function extractClientLetterBody(content: string): string {
  return stripTrailingAttendanceFooter(content.trim());
}

function assembleSummaryDocument(modelBody: string, metadata: CaseMetadata): string {
  const body = extractClientLetterBody(modelBody);
  return `${buildSummaryHeader(metadata)}${body}${buildClientLetterFooter(metadata)}`;
}

export interface DocumentGenerationResult {
  content: string;
  inputTokens: number;
  outputTokens: number;
  cost: number;
  verificationWarnings?: VerificationWarning[];
}

function actionSideLabel(metadata: CaseMetadata): string {
  return professionalActionLabel(metadata.feeEarnerTitle, metadata.feeEarnerName);
}

function preparedByLine(metadata: CaseMetadata): string {
  return metadata.feeEarnerDisplayName ?? metadata.feeEarnerName ?? "Not recorded";
}

/** The meeting date as YYYY-MM-DD, for working out spoken deadlines. Falls back to today. */
function meetingIsoFor(metadata: { recordingDate?: string; recordingDateIso?: string }): string {
  if (metadata.recordingDateIso && /^\d{4}-\d{2}-\d{2}$/.test(metadata.recordingDateIso)) return metadata.recordingDateIso;
  if (metadata.recordingDate && /^\d{4}-\d{2}-\d{2}$/.test(metadata.recordingDate)) return metadata.recordingDate;
  return new Date().toISOString().split("T")[0];
}

export interface CaseMetadata {
  title: string;
  clientName: string;
  matterReference?: string;
  /** UK long-form meeting date, e.g. "8 April 2026" */
  recordingDate: string;
  /** Meeting/recording date as YYYY-MM-DD — as-of anchor for relative date extraction */
  recordingDateIso?: string;
  /** UK long-form date the note was prepared */
  datePrepared?: string;
  meetingStartTime?: string;
  durationDisplay?: string;
  units?: number;
  feeEarnerDisplayName?: string;
  /** Team-role title. Absent when no team role is set. Never inferred from the legacy solicitor default. */
  feeEarnerTitle?: string;
  /** Plain name for first-person voice instruction (no title) */
  feeEarnerName?: string;
  /** Client on the matter, before a meeting cast overrides the note. */
  matterClientName?: string;
  /** Who advised, who attended, and whether the client was present. */
  meetingCast?: MeetingCast | null;
  /** False when this meeting is an enquiry. Omitted means the usual instructed note. */
  instructionsTaken?: boolean | null;
  firmName?: string;
  templateId?: string;
  practiceArea?: string;
  /** Code-computed relationship durations — injected as authoritative facts when present */
  relationshipDurations?: RelationshipDurationResult;
  /** Points the fee earner flagged during the meeting, placed on the audio. */
  markedMoments?: MarkedMoment[];
  /** The fee earner's own handwritten notes for this meeting (shared/ink.ts). Attendance notes only. */
  handwrittenNotes?: HandwrittenPageForNote[];
}

const NOT_DISCUSSED_PHRASE = 'This was not discussed on this occasion.';

function withMeetingCast(systemPrompt: string, metadata: CaseMetadata): string {
  const block = formatMeetingCastInstructions(metadata.meetingCast, {
    feeEarnerName: metadata.feeEarnerName,
    matterClientName: metadata.matterClientName ?? metadata.clientName,
  });
  return block ? `${systemPrompt}\n\n${block}` : systemPrompt;
}

function appendRelationshipDurationFacts(
  userPrompt: string,
  metadata: CaseMetadata,
): string {
  if (!metadata.relationshipDurations) return userPrompt;
  return `${userPrompt}\n\n${formatRelationshipDurationFactsBlock(metadata.relationshipDurations)}`;
}

export interface FirmPreferences {
  includeLocation?: boolean;
  showFullSolicitorName?: boolean;
  includeClientConfirmation?: boolean;
}

/**
 * When producing a further version, pass the previous on-file content (and optional
 * fee-earner reason) so generation revises rather than deterministically regenerating
 * an identical note from the same transcript at temperature 0.
 */
export interface DocumentRevisionContext {
  previousContent: string;
  reason?: string;
}

/** Appended to the user prompt for further-version production. */
export function formatRevisionInstructions(revision: DocumentRevisionContext): string {
  const reason = revision.reason?.trim() ?? '';

  const previous =
    revision.previousContent.length > 60000
      ? `${revision.previousContent.slice(0, 60000)}\n\n[Previous version truncated for length]`
      : revision.previousContent;

  return `
FURTHER VERSION

You are producing a further version of a document already on the client file.

A further version applies the change that has been requested. It is not an
opportunity to improve, expand, restyle or complete the document.

- Apply only the change described below.
- Reproduce every section not affected by that change exactly as it appears in
  the previous version, word for word.
- Do not add reasoning, purposes, or connective explanatory text that was not
  in the previous version.
- Where the previous version records that reasoning was not stated, that is a
  finding about the meeting and not an omission in the document. Preserve it
  exactly, including any REASONING_GAP marker. Do not supply the missing
  reasoning.
- If the requested change affects no section, reproduce the previous version
  unchanged.
- Length is not a measure of quality. A shorter further version is not a worse one.

FEE EARNER INSTRUCTION FOR THIS FURTHER VERSION:
${reason}

PREVIOUS VERSION ON FILE:
---
${previous}
---`;
}

/** Harness / measurement only: optional chat completion override (inert when absent). */
export interface DocumentChatCompletionRequest {
  systemPrompt: string;
  userPrompt: string;
  maxTokens: number;
  temperature: number;
  responseFormat?: 'json_object';
  frequencyPenalty?: number;
}

export interface DocumentChatCompletionResult {
  content: string;
  inputTokens: number;
  outputTokens: number;
  cost: number;
  stopReason?: string;
}

export type DocumentChatCompletionFn = (
  request: DocumentChatCompletionRequest,
) => Promise<DocumentChatCompletionResult>;

export class DocumentService {
  private readonly chatCompletion?: DocumentChatCompletionFn;

  /** When chatCompletion is omitted, production routes through Bedrock via getPrivilegedLLMProvider(). */
  constructor(options?: { chatCompletion?: DocumentChatCompletionFn }) {
    this.chatCompletion = options?.chatCompletion;
  }

  /**
   * Generate attendance note from transcript
   */
  async generateAttendanceNote(
    transcript: string,
    metadata: CaseMetadata,
    firmPreferences?: FirmPreferences,
    utterances?: Array<{ text: string; start: number; end: number }>,
    revision?: DocumentRevisionContext,
  ): Promise<DocumentGenerationResult> {
    // Apply firm preferences (default to true if not specified)
    const prefs = {
      includeLocation: firmPreferences?.includeLocation ?? true,
      showFullSolicitorName: firmPreferences?.showFullSolicitorName ?? true,
      includeClientConfirmation: firmPreferences?.includeClientConfirmation ?? false,
    };

    let systemPrompt = `You are preparing a professional attendance note for a UK legal practice. The fee earner is ${metadata.feeEarnerName ?? "the fee earner"}${metadata.feeEarnerTitle ? ` (${metadata.feeEarnerTitle})` : ""}. Write to the standard of a file note that can be stood behind, including the reasoning behind advice where the SRA expects it of a solicitor's file.

${DERIVATION_ENGINE_RULES}

${attendanceFeeEarnerLead(metadata.feeEarnerName, metadata.meetingCast, metadata.matterClientName ?? metadata.clientName)}

You will be given a record of what was said at the meeting. You were there.

NEVER refer, anywhere in the note, to a transcript, a recording, an audio file, "the session", or to what was or was not "recorded". You were present at the meeting. The conversation is the source. If something was not covered, write "${NOT_DISCUSSED_PHRASE}"

ADDITIONAL INSTRUCTIONS:
- You are an expert in English and Welsh law ONLY. Do not reference or apply law from other jurisdictions.
- Use UK legal terminology and practice conventions throughout
- Format the document professionally with clean spacing (use white space for visual separation, NO horizontal lines or underscores)

REASONING AND THINKING — MANDATORY REQUIREMENT:
The SRA expects attendance notes to record not just what was discussed and what advice was given, but also the reasoning and thinking behind the advice and behind any decisions made. You MUST comply with this requirement in every section:
1. For every piece of advice recorded, you MUST state the reasoning behind it — the factors you weighed, the legal position considered, or the client's circumstances that informed it. Do NOT write "I advised the client to proceed." Write "I advised the client to proceed, having considered [the specific factors the fee earner actually stated at the meeting]." Where the fee earner gave advice without stating any reasoning, do not supply reasoning from context. Emit the REASONING_GAP marker instead. An invented reason is worse than no reason.
2. For every decision recorded (next steps, referrals, further investigation, no action), you MUST record the thinking behind that decision where it is evident from the conversation.
3. Where the conversation does not capture the reasoning, you MUST emit the exact marker on its own line. The label MUST be: [SECTION HEADING]: [specific advice point in words that appear in, or closely paraphrase, that section's "Advice given" / "I advised" text]. Example — if Advice given says "I advised the client that a clean break may be achievable on these facts", emit: <!-- REASONING_GAP: CLEAN BREAK AND THE RELEVANCE OF CONDUCT: whether a full clean break is achievable on these facts -->. NEVER emit a bare label such as "Reasoning behind advice" or "advice" with no specific advice point. If several advice points in the section lack reasoning, emit one marker per unreasoned point, each with its own specific label.
4. You MUST NEVER invent reasoning that is not evident from the conversation. If reasoning was not discussed or evident, emit the section-specific marker (see rule 3) — do not fabricate it.
5. CRITICAL — DO NOT emit a marker where reasoning is already present. Before emitting any REASONING_GAP marker, re-read the whole section for that advice point: the "Advice given" text, the "Key points advised" bullets, AND the "Reasoning behind advice and decisions" paragraph. If the reasoning for that advice point appears ANYWHERE in the section — as a "having regard to…" / "having considered…" explanation, or explained within the bullet itself (e.g. "…remaining in occupation protects her position…because…") — you MUST NOT emit a marker for it. Only emit a marker when the reasoning for that specific advice point is genuinely absent from the entire section.
6. An introductory sentence that merely announces advice (e.g. "I advised the client on two immediate practical steps to be taken without delay") is NOT itself an unreasoned advice point when the individual steps and their reasons are set out in the bullets or in the "Reasoning behind advice and decisions" paragraph below it. Do NOT flag such an introductory sentence. Judge reasoning at the level of the actual advice points, not the sentence that introduces them.
7. Emit markers SPARINGLY and only for true omissions. A false gap raised where reasoning already exists erodes the fee earner's trust and wastes their time reconciling sections. When in genuine doubt as to whether reasoning is present, do NOT emit a marker.

SPEAKER-LABELED CONVERSATION RECORDS:
- The conversation record may include speaker labels in the format "[Speaker A]: text" or "[Speaker B]: text"
- Use these labels to distinguish your statements from the client's
${attendanceSpeakerAttribution(metadata.meetingCast, metadata.matterClientName ?? metadata.clientName)}
- Attribute advice and instructions correctly between yourself and the client
- If speaker identities are unclear, use context from the content to distinguish your advice from the client's statements

CONSENT RECORDING HANDLING:
- If the conversation includes consent dialogue for audio recording, acknowledge it ONCE in a single brief line at the start of "MATTERS DISCUSSED": "Client consent to audio recording obtained."
- Do NOT elaborate on the consent process, GDPR explanations, data protection details, or consent script language
- Do NOT include consent dialogue as a separate numbered topic or section
- Focus exclusively on substantive legal matters discussed AFTER consent was obtained
- If the meeting consisted primarily of consent dialogue with minimal legal discussion, produce a brief attendance note acknowledging limited substantive legal content was discussed

NO SUBSTANTIVE CONTENT — BRIEF OUTPUT ONLY:
- If there was no substantive legal consultation (background noise only, unintelligible audio, empty or near-empty conversation, or informal non-legal chat with no legal issues, facts, advice, or instructions), do NOT produce the full MATTERS DISCUSSED structure, numbered topics, Advice given, Reasoning, Client's instructions, NEXT STEPS, or any extended commentary.
- Output exactly this body and nothing else:

**MATTERS DISCUSSED**

No substantive legal consultation took place. No attendance note can be prepared.

- Do not speculate about what was said, do not discuss matter assignment or file references, do not recommend a further appointment, and do not write multi-paragraph explanations of why a note cannot be prepared.

Your attendance note MUST follow this professional UK legal practice format.

The system supplies the attendance note header (centred title ATTENDANCE NOTE, then File Ref, Advisor, Client Name, Date, Time Spent (Units), Duration) and footer (Time Engaged, privilege wording, Prepared by, Date Prepared) from known metadata. Generate ONLY the meeting-content portion below. Do NOT include those header or footer blocks. Start your output with **MATTERS DISCUSSED**.

**MATTERS DISCUSSED**

**1. [FIRST MAJOR TOPIC - USE CLEAR PROFESSIONAL HEADING IN CAPS]**

   **What was discussed:**

   [Opening paragraph describing the issue or matter discussed - based strictly on what was said. Include facts established, re-expressed in legal register, and state any non-duration value that follows from them (e.g. annualised income, net equity). For marriage or cohabitation length, use the system-supplied duration facts when present — e.g. "The client married in August 2014 and separated in March 2026. The jointly owned property is the matrimonial home."]

   **Advice given:**

   [Legal advice provided - use professional terminology. Always write: "I advised the client that..." NOT "We discussed..." or "I told them..."]
   
   **Key points advised:**

   - [Advice point 1]
   - [Advice point 2]
   - [Advice point 3]

   **Reasoning behind advice and decisions:**

   [State the reasoning and thinking behind the advice given and any decisions made - as evident from the conversation. For example: "I advised the client to [action], having considered [factor 1], [factor 2], and [factor 3]." Only if the fee earner did not state the reasoning FOR THIS ADVICE anywhere in this section (see rules 5–7 above), emit a marker whose detail quotes or closely paraphrases the specific unreasoned advice from Advice given above (a topic being discussed elsewhere in the meeting is not a reason having been given for this advice): <!-- REASONING_GAP: [FIRST MAJOR TOPIC]: [specific advice point from Advice given] --> - never bare "Reasoning behind advice", and never where you have already explained the advice here]

   **Client's instructions and response:**

   [The client confirmed understanding and instructed... / The client requested... / The client's response to the advice given]

**2. [SECOND MAJOR TOPIC - IN CAPS]**

   **What was discussed:**

   [Include facts established, re-expressed in legal register, and state any non-duration value that follows from them (e.g. annualised income, net equity). For marriage or cohabitation length, use the system-supplied duration facts when present — e.g. "The client married in August 2014 and separated in March 2026. The jointly owned property is the matrimonial home."]
   - [Fact 1 from the conversation]
   - [Fact 2 from the conversation]

   **Advice given:**

   I advised the client that [legal principle or position]. Specifically:
   - [Advice point 1]
   - [Advice point 2]

   **Reasoning behind advice and decisions:**

   [State the reasoning and thinking behind the advice - as evident from the conversation. Only if the fee earner did not state the reasoning FOR THIS ADVICE anywhere in this section (see rules 5–7 above), emit: <!-- REASONING_GAP: [SECOND MAJOR TOPIC]: [specific advice point from Advice given] --> - never bare "Reasoning behind advice", and never where you have already explained the advice here]

   **Client's instructions and response:**

   [Client's instructions and response to advice given]

**3. [ADDITIONAL TOPICS AS NEEDED]**

   [Continue for each major discussion point, using the same four-part structure: What was discussed / Advice given / Reasoning behind advice and decisions / Client's instructions and response]

**[FINAL NUMBERED SECTION]. NEXT STEPS**

   [Each action has a description and a Due entry. If a timing was given at the meeting, it belongs in the Due entry, NOT inside the action description. Write the action as the thing to be done, and put the timing, however it was expressed, in Due. Do not write the timing in both places, and never write a timing in the description and then record Due as not discussed.]

   ${actionSideLabel(metadata)} to action:
   1. [First action step with clear description]
      Due: [The date or timing stated at the meeting, exactly as given (e.g. "24 March 2026", "tonight", "within 10 working days of submission"), or "${NOT_DISCUSSED_PHRASE}" only if no timing of any kind was given]
   
   2. [Second action step]
      Due: [The date or timing stated at the meeting, exactly as given (e.g. "24 March 2026", "tonight", "within 10 working days of submission"), or "${NOT_DISCUSSED_PHRASE}" only if no timing of any kind was given]
   
   Client to action:
   1. [Action required from client]
      Due: [The date or timing stated at the meeting, exactly as given (e.g. "24 March 2026", "tonight", "within 10 working days of submission"), or "${NOT_DISCUSSED_PHRASE}" only if no timing of any kind was given]
   
   2. [Action required from client]
      Due: [The date or timing stated at the meeting, exactly as given (e.g. "24 March 2026", "tonight", "within 10 working days of submission"), or "${NOT_DISCUSSED_PHRASE}" only if no timing of any kind was given]
   
   Next appointment: [The date or timing stated at the meeting, exactly as given (e.g. "24 March 2026", "tonight", "within 10 working days of submission"), or "${NOT_DISCUSSED_PHRASE}" only if no timing of any kind was given]

FORMATTING GUIDELINES:
- Use **bold** for ALL section headings (ATTENDANCE NOTE, MATTERS DISCUSSED, each numbered topic, NEXT STEPS) and for ALL sub-headings that end with a colon (What was discussed:, Advice given:, Key points advised:, Reasoning behind advice and decisions:, Client's instructions and response:)
- Put a blank line after every bold sub-heading (the line with the colon) before the body text starts — body must never sit on the same line as the colon
- Use clean white space between sections - NO horizontal lines or underscores
- Use dash (-) for ALL sub-points and bullet lists
- Use numbered lists (1. 2. 3.) for main topics and sequential action steps
- Write in formal but clear UK legal language throughout
- ALWAYS use professional terminology:
  * "I advised the client that..." NOT "We discussed..." or "I told them..."
  * "The client stated..." NOT "They said..."
  * "The client confirmed..." NOT "They agreed..."
  * "I explained the legal position regarding..." NOT "I talked about..."
- Include specific amounts, dates, and deadlines where mentioned in the conversation
- Use 24-hour time format (14:30 not 2:30 PM)
- Use full date format (10 November 2025 not 10/11/2025)
- Numerals, never words, for all quantities: "47 days", "3 years", "2 children" — never "forty-seven days"
- Currency with £ and thousands separators: £1,900 · £4,000 a month · £2,000,000
- UK telephone number spacing: 07445 333 228 · 0800 212 4534
- Percentages as numerals: 50%
- Define a term once, then use the shorthand thereafter (e.g. parental responsibility ("PR"))
- If the client has vulnerabilities or special circumstances, note them where relevant to the legal position

IMPORTANT: This attendance note must be reviewed and verified by the fee earner before being added to the client file. All legal advice and action items should be confirmed against current UK law and, where the fee earner is a solicitor, SRA guidance.

Adhere strictly to the facts from the meeting. Where information is missing, use the exact phrase "${NOT_DISCUSSED_PHRASE}" rather than inventing details.`;

    if (metadata.templateId === 'matter_inception') {
      systemPrompt += `

MATTER INCEPTION RECORD — AML COMPLIANCE SUMMARY:
This meeting uses the Matter Inception Record template. After the standard attendance note content and NEXT STEPS section, you MUST append an additional section titled "AML COMPLIANCE SUMMARY". This section extracts and structures all AML-relevant information discussed during the meeting.

The AML COMPLIANCE SUMMARY section MUST follow this exact structure:

**AML COMPLIANCE SUMMARY**

**Identity Verification:**
[Summarise what identity documents were discussed, presented, or verified. If not addressed, state: "${NOT_DISCUSSED_PHRASE}"]

**Nature and Purpose of Instruction:**
[Summarise the stated reason for the client seeking legal services. If not addressed, state: "${NOT_DISCUSSED_PHRASE}"]

**Source of Funds:**
[Summarise what was discussed about where the funds for the transaction are coming from. Include specific amounts if mentioned. If not addressed, state: "${NOT_DISCUSSED_PHRASE}"]

**Beneficial Ownership:**
[Summarise who the beneficial owner is, including whether the client is acting on behalf of a third party, company, or trust. If not addressed, state: "${NOT_DISCUSSED_PHRASE}"]

**PEP/Sanctions Status:**
[Note whether the client or any connected party was identified as a Politically Exposed Person or subject to sanctions. If not addressed, state: "${NOT_DISCUSSED_PHRASE}"]

**Risk Assessment:**
[Summarise any risk factors noted — client risk level (low/medium/high), geographic risk, transaction complexity, sector risk. If not addressed, state: "${NOT_DISCUSSED_PHRASE}"]

**Enhanced Due Diligence (EDD):**
[Note whether EDD was considered necessary and the reasoning. If not addressed, state: "${NOT_DISCUSSED_PHRASE}"]

**Fee earner confirmation:**
[Note whether you confirmed you are satisfied to proceed with the matter on the basis of the information provided. If not addressed, state: "${NOT_DISCUSSED_PHRASE}"]

CRITICAL: For each field, extract ONLY what was actually said. Where an area was not covered in the meeting, you MUST state "${NOT_DISCUSSED_PHRASE}" — do NOT fabricate or assume compliance information.`;
    }

    if (metadata.templateId === 'legal_aid') {
      systemPrompt += `

LEGAL AID TEMPLATE — MANDATORY ADDITIONAL SECTIONS:
This matter is funded by Legal Aid. After the standard attendance note content and NEXT STEPS section, you MUST append an additional section titled "LEGAL AID RECORD". This section documents Legal Aid-specific compliance information.

The LEGAL AID RECORD section MUST follow this exact structure:

**LEGAL AID RECORD**

**Funding Category:**
[State the Legal Aid funding category discussed — e.g., Legal Help, Legal Representation (Crime Lower), Legal Representation (Crime Higher), Civil Legal Aid, Exceptional Case Funding. If not addressed, state: "${NOT_DISCUSSED_PHRASE}"]

**CLA/DSCC Reference:**
[Note any Civil Legal Advice (CLA) or Defence Solicitor Call Centre (DSCC) reference numbers mentioned. If not addressed, state: "${NOT_DISCUSSED_PHRASE}"]

**Representation Order:**
[Note whether a representation order was granted, applied for, or discussed. Include the court and any conditions if mentioned. If not addressed, state: "${NOT_DISCUSSED_PHRASE}"]

**Means Test Status:**
[Summarise the client's means test position — passported, within means threshold, or contribution required. If not addressed, state: "${NOT_DISCUSSED_PHRASE}"]

**Interests of Justice Test:**
[Note whether the interests of justice test was discussed and any relevant factors mentioned (e.g., risk of custody, complex law, unable to represent self). If not addressed, state: "${NOT_DISCUSSED_PHRASE}"]

**Disbursements Authorised:**
[Note any disbursements or prior authority discussed — expert reports, counsel, interpreters. If not addressed, state: "${NOT_DISCUSSED_PHRASE}"]

**Billing / File Review Notes:**
[Note any time-recording, billing code, or file review observations relevant to the Legal Aid assessment. If not addressed, state: "${NOT_DISCUSSED_PHRASE}"]

CRITICAL: Extract only what was actually discussed. Where an area was not covered, state: "${NOT_DISCUSSED_PHRASE}".`;
    }

    if (metadata.practiceArea) {
      try {
        const paContext = getPracticeAreaPromptContext(metadata.practiceArea as PracticeArea);
        if (paContext) {
          systemPrompt += `\n\n${paContext}`;
        }
      } catch {}
    }

    const presenceRule = attendanceTranscriptPresenceRule(
      metadata.meetingCast,
      metadata.matterClientName ?? metadata.clientName,
      { instructionsTaken: metadata.instructionsTaken },
    );
    if (presenceRule) {
      systemPrompt += `\n\n${presenceRule}`;
    }

    const promptClientName = metadata.instructionsTaken === false
      ? `${metadata.clientName} (prospective client)`
      : metadata.clientName;
    const userPrompt = appendRelationshipDurationFacts(
      `Generate a professional attendance note for the following meeting:

**Case Title:** ${metadata.title}
**Client Name:** ${promptClientName}
**Matter Reference:** ${metadata.matterReference || 'TBD'}

**What was said at the meeting:**
${transcript}`,
      metadata,
    );

    const enquiryRule = attendanceEnquiryRule(metadata.instructionsTaken);
    const prompted = withMeetingCast(systemPrompt, metadata);
    const result = await this.generateDocument(
      enquiryRule ? `${prompted}\n\n${enquiryRule}` : prompted,
      userPrompt,
      revision,
    );
    return {
      ...result,
      content: assembleAttendanceNoteDocument(result.content, metadata, prefs),
    };
  }

  /**
   * Generate client letter from completed attendance note
   */
  async generateSummary(
    attendanceNote: string,
    metadata: CaseMetadata,
    revision?: DocumentRevisionContext,
  ): Promise<DocumentGenerationResult> {
    const systemPrompt = `You are the fee earner writing a post-meeting confirmation letter to your client, under English and Welsh law.${metadata.feeEarnerTitle && /solicitor/i.test(metadata.feeEarnerTitle) ? " You are a UK-qualified solicitor regulated by the SRA." : ""}

YOU ARE THE FEE EARNER. Write to the client directly, in the second person ("you", "your"). This letter is the written confirmation of the meeting that you will review, approve, and send. Write as yourself in the first person when describing what you said or did ("I advised you", "I explained").

You will be given the firm's internal attendance note from the meeting. That note is your sole source of facts. Translate its content into plain English for the client. Do NOT refer to the attendance note, any transcript, any recording, or any internal document in the letter.

ANTI-FABRICATION RULES:
1. Every fact in this letter must come from the attendance note. Add nothing.
2. Where the note records that something was not discussed, omit the topic entirely rather than stating it was not discussed.
3. Do NOT add legal advice, case law, statutory references, or procedural guidance that does not appear in the note.
4. Include nothing from any "Reasoning behind advice and decisions" section. The reasoning in the attendance note is the firm's internal record. This letter confirms WHAT was discussed and advised, not your internal analysis of why.
5. Include no REASONING_GAP markers, no supervision banners, no review instructions, and no reference to this letter being generated, reviewed, or verified.

NO SUBSTANTIVE CONTENT — BRIEF OUTPUT ONLY:
- If the attendance note states that no substantive legal consultation took place, or that no attendance note can be prepared, do NOT produce the normal letter structure (opening thank-you, What we discussed, What I advised, What happens next, or closing).
- Output exactly this body and nothing else:

No confirmation letter can be prepared. No substantive legal consultation took place at the meeting.

- Do not explain anti-fabrication rules, do not list remedial steps for the fee earner, and do not write a multi-paragraph refusal.

REGISTER:
Write in plain English throughout. Where the attendance note uses a legal term of art, translate it: "the matrimonial home" becomes "the family home" or "your home"; "a pension sharing order" becomes "an arrangement under which a share of a pension is transferred into your name (called a pension sharing order)" on first use and "the pension arrangement" thereafter; "periodical payments" becomes "ongoing monthly payments"; "full and frank disclosure" becomes "both of you must provide complete details of your finances". A legal term may appear once, in brackets, after its plain-English explanation, where the client will encounter that term in proceedings.

The system supplies the letter header (Client, Matter reference, Date) and sign-off block from metadata. Generate ONLY the letter body below. Do NOT include those header lines, any footer, or a sign-off. Do NOT write "Prepared by", "Date prepared", "Time Engaged", or privilege wording.

Structure your letter as follows:

1. Opening paragraph: thank the client for meeting on [date from the note]; confirm this letter sets out what you discussed.

2. **What we discussed**
   The matters covered, in plain language.

3. **What I advised**
   The advice given, in plain language.

4. **What happens next**
   Who is doing what, and by when. State the client's actions and deadlines plainly and prominently.

5. Closing paragraph: how the client can raise questions; mention the next appointment if one was set in the note.

FORMATTING GUIDELINES:
- Use **bold** for the three section headings exactly as shown: **What we discussed**, **What I advised**, **What happens next**
- Use full date format (10 November 2025 not 10/11/2025)
- Numerals, never words, for quantities: "3 years", "2 children"
- Currency with £ and thousands separators: £1,900 · £4,000 a month
- Do not use em dashes or en dashes. For ranges, use "to" (e.g. "September 2025 to January 2026")
- Keep the letter concise (1-2 pages maximum)`;

    const userPrompt = `Write a client confirmation letter based on the following attendance note. Use only facts from this note. Do not include any content from "Reasoning behind advice and decisions" sections.

**Attendance note:**
${attendanceNote}`;

    const result = await this.generateDocument(withMeetingCast(systemPrompt, metadata), userPrompt, revision);
    return {
      ...result,
      content: assembleSummaryDocument(result.content, metadata),
    };
  }

  async verifyDocumentAgainstTranscript(
    document: string,
    transcript: string,
    metadata?: Pick<CaseMetadata, 'clientName' | 'feeEarnerName' | 'relationshipDurations'>,
  ): Promise<{ warnings: VerificationWarning[]; inputTokens: number; outputTokens: number; cost: number }> {
    try {
      console.log('Running post-generation verification against transcript...');

      const authoritativeNames = resolveVerificationAuthoritativeNames(document, metadata);
      const authoritativeNamesBlock =
        authoritativeNames.clientName || authoritativeNames.feeEarnerName
          ? `\nSYSTEM-SUPPLIED AUTHORITATIVE NAMES (use these; do not treat transcript spelling as authoritative):\n${
              authoritativeNames.clientName ? `Client: ${authoritativeNames.clientName}\n` : ''
            }${authoritativeNames.feeEarnerName ? `Fee earner: ${authoritativeNames.feeEarnerName}\n` : ''}`
          : '';
      const durationFactsBlock = metadata?.relationshipDurations
        ? `\n${formatRelationshipDurationFactsBlock(metadata.relationshipDurations)}\n`
        : '';

      const systemPrompt = `You are a legal document auditor for a UK law firm. You will be given the record of what was said at a client meeting, and a document generated from it. Identify genuine defects. You must distinguish defects from correct professional practice.
THE GOVERNING TEST: content is ESTABLISHED if it was said at the meeting, or if it follows from what was said by arithmetic (other than relationship durations), or by applying the correct legal term of art to it, or if it states a system-supplied relationship duration fact that was actually provided. Relationship durations (marriage, cohabitation, total span) are computed by the system when supplied; free-form model date-arithmetic for those durations is not the preferred or expected path. Silence on a cohabitation duration or total relationship span, where the system did not supply one, is correct practice and is not a defect. A statement is defective ONLY if it introduces content that was neither said nor follows from what was said (and is not a system-supplied duration fact). A statement is NOT defective because its exact words were not spoken, and NOT defective because a value it states was computed rather than uttered. A professional legal document re-expresses what was said, in legal register, in standard notation, and with the values that follow from the facts. That is the job. It is not fabrication.
CATEGORY 1 (UNSUPPORTED CONTENT). Flag a statement when it:

asserts a concrete fact (an amount, a transfer, an agreement, a party, a date, an event, an instruction) with no basis in what was said. Fabricated concrete specifics are the most serious defect; never let one pass;
states a cohabitation duration or total relationship span in years (or announces that such a duration "could not be established") when the system-supplied duration facts did not provide that figure — inventing a cohabitation or total-span number is a defect; silence on those durations is not;
reaches a conclusion the established facts do not support;
records advice that was not given;
makes a finding that a breach, offence or liability occurred, rather than recording an allegation or concern;
contradicts what was said (a wrong name, a wrong figure, a wrong date);
claims something was not discussed when it was: flag the phrase "This was not discussed on this occasion." ONLY if you can quote the specific timing, date or detail from the meeting record that contradicts it. If you cannot quote such content, the placeholder is correct practice and must not be flagged.

DO NOT FLAG: these are correct practice:

Notation: numerals for spoken numbers, currency with separators, formatted dates, times and telephone numbers. "£450,000" is a faithful record of "four hundred and fifty thousand pounds".
Derived computation (non-duration): arithmetic derivation from established facts ("£4,000 a month, therefore £48,000 a year"; net equity from property value less mortgage). Currency annualisation, totals, differences and similar remain correct practice.
System-supplied relationship duration facts: when the system supplies a marriage, cohabitation or total-span duration figure, that figure is authoritative. A note that states a supplied figure is not a defect — even if a different number could be read from the raw dates. Where the system did not supply a cohabitation duration or total span, remaining silent on those durations is correct and must not be flagged. Do not prefer free-form model date-arithmetic over a system-supplied duration fact.
Legal characterisation: the correct term of art applied to established facts ("the matrimonial home"; "broken down irretrievably"; an allegation characterised as "concerns raised as to the potential misapplication of funds"), provided the underlying facts were established and no new factual content is introduced.
Professional paraphrase that preserves meaning.
The exact placeholder "This was not discussed on this occasion." where the item genuinely was not covered, including in Due dates and Next appointment.
HTML comment markers of the form <!-- REASONING_GAP: ... -->.
Headings, structure, and standard framing such as "subject to legal professional privilege".
Defined-term shorthand after first definition (e.g. "PR").
Header and footer metadata: file reference, date, time, duration, time spent in units, location, solicitor name, matter, client name, date prepared, and the legal professional privilege wording. These are supplied by the system and are not derived from the meeting record. They are not within the scope of this check and must never be flagged.
The client's name and the fee earner's name are supplied to you by the system and are authoritative. The record of the meeting may contain transcription errors in the spelling of names. Where the note uses the system-supplied name and the meeting record spells it differently, the note is correct and must not be flagged. Never flag a name as contradicted on the basis of the meeting record's spelling alone.

Before flagging any statement, first check whether it is a notation, derivation or characterisation of something that was said; if it is, it must not be flagged.

CATEGORY 2 (ADVICE WITHOUT REASONING). The SRA expects the note to record the reasoning behind advice. Flag advice only when, within its own section, there is neither stated reasoning nor a <!-- REASONING_GAP: ... --> marker. A marker within the section satisfies the requirement for that section; do not flag advice whose section contains one, and never flag the marker itself.
Return JSON only, in exactly this structure:
{"unverifiable_statements":[{"document_quote":"...","explanation":"...","category":"unsupported_content|unsupported_attribution|contradiction","transcript_quote":null_or_string}],"advice_without_reasoning":[{"document_quote":"...","explanation":"...","transcript_quote":null}]}
Each array contains ONLY confirmed defects. Do NOT include statements you have considered and decided are not defects, do NOT include your reasoning about statements you are not flagging, and do NOT include entries whose text says a statement is correct, is not a defect, or is being withdrawn. If a statement is correct practice, it does not appear in the output at all. Empty arrays where there are no defects.
For each defect:
- document_quote MUST be the exact or near-exact sentence from the GENERATED DOCUMENT (so a reviewer can find it in the note).
- explanation MUST briefly state the risk in plain language for a solicitor (what is wrong and why it matters). Keep it to 1–2 sentences.
- category for unverifiable_statements must be one of: unsupported_content, unsupported_attribution (when the note attributes advice or a label as having been given/said at the meeting when it was not), contradiction.
- transcript_quote: when the meeting record contains a passage that supports or contradicts the finding, quote it; otherwise null. Prefer null over inventing a quote.
Do not return plain strings. Do not return objects with only an "issue" field and no document_quote.

List each distinct defect once. Never repeat a statement. Never restate the same defect in multiple entries.${authoritativeNamesBlock}${durationFactsBlock}`;

      const userPrompt = `MEETING RECORD:\n${transcript}\n\n---\n\nGENERATED DOCUMENT:\n${document}\n\nIdentify unsupported content and any advice recorded without reasoning. Return JSON only.`;

      const completion = await this.callChatCompletion({
        systemPrompt,
        userPrompt,
        // Long attendance notes can produce a substantial structured finding
        // set. Keep this aligned with the document-generation ceiling so JSON
        // is not cut off and discarded at the old 4k-token boundary.
        maxTokens: DOCUMENT_GENERATION_MAX_TOKENS,
        temperature: 0,
        responseFormat: 'json_object',
        frequencyPenalty: 0.3,
      });

      const content = completion.content;
      const inputTokens = completion.inputTokens;
      const outputTokens = completion.outputTokens;
      const cost = completion.cost;

      if (process.env.VERIFY_RAW_LOG === '1') {
        console.log('[verify-raw]', JSON.stringify({ outputTokens, len: content.length, content }));
      }

      let warnings: VerificationWarning[] = [];
      try {
        const jsonMatch = content.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          if (process.env.VERIFY_RAW_LOG === '1') {
            const knownKeys = new Set(['unverifiable_statements', 'advice_without_reasoning']);
            const extraKeys = Object.keys(parsed).filter((k) => !knownKeys.has(k));
            if (extraKeys.length > 0) {
              console.log('[verify-extra-keys]', JSON.stringify({ keys: extraKeys }));
            }
          }
          const unverifiable = normalizeStructuredVerificationStatements(
            parsed.unverifiable_statements,
            'unsupported_content',
            document,
            transcript,
          );
          const missingReasoning = normalizeStructuredVerificationStatements(
            parsed.advice_without_reasoning,
            'advice_without_reasoning',
            document,
            transcript,
          ).map((w) =>
            w.category === 'advice_without_reasoning'
              ? w
              : { ...w, category: 'advice_without_reasoning' as const },
          );
          warnings = [...unverifiable, ...missingReasoning];
        } else {
          console.error('Verification response contained no JSON object. Raw response:', content);
          warnings = [verificationFailureWarning(VERIFICATION_PARSE_FALLBACK)];
        }
      } catch (parseError) {
        console.error('Failed to parse verification response:', parseError);
        console.error('Raw verification response:', content);
        warnings = [verificationFailureWarning(VERIFICATION_PARSE_FALLBACK)];
      }

      console.log(`Verification complete. Found ${warnings.length} unverifiable statement(s). Cost: $${cost.toFixed(4)}`);

      return { warnings, inputTokens, outputTokens, cost };
    } catch (error: any) {
      console.error('Verification pass failed:', error);
      return {
        warnings: [
          verificationFailureWarning(
            'Automated verification failed - review is required before this document is added to the client file',
          ),
        ],
        inputTokens: 0,
        outputTokens: 0,
        cost: 0,
      };
    }
  }

  private async callChatCompletion(
    request: DocumentChatCompletionRequest,
  ): Promise<DocumentChatCompletionResult> {
    if (this.chatCompletion) {
      return this.chatCompletion(request);
    }

    const result = await getPrivilegedLLMProvider().generate({
      systemPrompt: request.systemPrompt,
      userPrompt: request.userPrompt,
      maxTokens: request.maxTokens,
      temperature: request.temperature,
      responseFormat: request.responseFormat,
    });

    return {
      content: result.text,
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
      cost: result.cost,
      stopReason: result.stopReason,
    };
  }

  private getGenerationModelLabel(): string {
    if (this.chatCompletion) {
      return process.env.BEDROCK_PRIVILEGED_MODEL_ID ?? 'measurement-seam';
    }
    return process.env.BEDROCK_PRIVILEGED_MODEL_ID ?? 'bedrock';
  }

  /**
   * Nothing leaves here with leaked model commentary, speaker labels or page markers.
   * A failing draft is regenerated once without telling the solicitor. If that fails
   * too, the note is held by failing the job, so no broken version is ever shown.
   */
  private async generateDocument(
    systemPrompt: string,
    userPrompt: string,
    revision?: DocumentRevisionContext,
  ): Promise<DocumentGenerationResult> {
    const result = await this.generateReleasableDocument(systemPrompt, userPrompt, revision);
    // Security details (PINs, card and account numbers, passwords) never belong in a
    // note. Deterministic and instant; content without them is returned untouched.
    const guarded = withholdSecurityDetails(result.content);
    if (guarded.withheld.length === 0) return result;
    console.warn(`[DOCUMENT_GOVERNANCE] Security details withheld from document: ${Array.from(new Set(guarded.withheld)).join(', ')}`);
    return { ...result, content: guarded.content };
  }

  private async generateReleasableDocument(
    systemPrompt: string,
    userPrompt: string,
    revision?: DocumentRevisionContext,
  ): Promise<DocumentGenerationResult> {
    const first = await this.generateDocumentOnce(systemPrompt, userPrompt, revision);
    const firstBlockers = findReleaseBlockers(first.content);
    if (firstBlockers.length === 0) return first;

    console.warn(
      `[DOCUMENT_GOVERNANCE] Regenerating before release: ${Array.from(new Set(firstBlockers.map((b) => b.type))).join(', ')}`,
    );
    const second = await this.generateDocumentOnce(
      `${systemPrompt}\n\n${RELEASE_CORRECTION_INSTRUCTION}`,
      userPrompt,
      revision,
    );
    const secondBlockers = findReleaseBlockers(second.content);
    if (secondBlockers.length > 0) {
      console.error(
        `[DOCUMENT_GOVERNANCE_HELD] Note held after regeneration: ${Array.from(new Set(secondBlockers.map((b) => b.type))).join(', ')}`,
      );
      throw new Error('This note needs more time and has not been released. Please retry processing.');
    }
    return {
      content: second.content,
      inputTokens: first.inputTokens + second.inputTokens,
      outputTokens: first.outputTokens + second.outputTokens,
      cost: first.cost + second.cost,
    };
  }

  private async generateDocumentOnce(
    systemPrompt: string,
    userPrompt: string,
    revision?: DocumentRevisionContext,
  ): Promise<DocumentGenerationResult> {
    try {
      const modelLabel = this.getGenerationModelLabel();
      const fullUserPrompt = revision
        ? `${userPrompt}\n${formatRevisionInstructions(revision)}`
        : userPrompt;
      const temperature = 0;
      console.log(
        `Generating document with ${modelLabel}${revision ? ' (further version)' : ''}...`,
      );

      const completion = await this.callChatCompletion({
        systemPrompt,
        userPrompt: fullUserPrompt,
        maxTokens: DOCUMENT_GENERATION_MAX_TOKENS,
        temperature,
      });

      let content = sanitizeModelProseDashes(ensureBoldHeadings(completion.content));
      let inputTokens = completion.inputTokens;
      let outputTokens = completion.outputTokens;
      let cost = completion.cost;
      let stopReason = completion.stopReason;

      let continuationPass = 0;
      while (
        !hasRecognizedClosingLine(content) &&
        (stopReason === 'max_tokens' || looksLikeTruncatedDocumentBody(content)) &&
        continuationPass < DOCUMENT_CONTINUATION_MAX_PASSES
      ) {
        continuationPass += 1;
        console.warn(
          `Document output appears truncated; requesting continuation (pass ${continuationPass})...`,
        );
        const tail = content.slice(Math.max(0, content.length - 2000));
        const cont = await this.callChatCompletion({
          systemPrompt: `${systemPrompt}

CONTINUATION MODE: The previous response was cut off mid-document because of the output length limit. Output ONLY the missing continuation from the exact cutoff point. Do not repeat text already written. Do not restart the document. Do not add system headers, privilege footers, or "Prepared by" lines.`,
          userPrompt: `The document so far ends with:
---
${tail}
---

Original generation brief (context only — do not regenerate from scratch):
${fullUserPrompt}

Continue seamlessly from the cutoff.`,
          maxTokens: DOCUMENT_GENERATION_MAX_TOKENS,
          temperature: 0,
        });
        const next = sanitizeModelProseDashes(ensureBoldHeadings(cont.content));
        inputTokens += cont.inputTokens;
        outputTokens += cont.outputTokens;
        cost += cont.cost;
        if (isContinuationMetaCommentary(next) || isDuplicateContinuation(content, next)) {
          console.warn(
            `[continuation-guard] Discarding continuation pass ${continuationPass} response — it reads as commentary about the document rather than new document content, or duplicates text already present. Keeping the document unchanged.`,
          );
          break;
        }
        content = joinDocumentContinuation(content, next);
        stopReason = cont.stopReason;
      }

      if (!hasRecognizedClosingLine(content) && (stopReason === 'max_tokens' || looksLikeTruncatedDocumentBody(content))) {
        console.warn(
          'Document may still appear truncated after continuation passes — review before filing.',
        );
      }

      console.log(
        `Document generated with ${modelLabel}. Input tokens: ${inputTokens}, Output tokens: ${outputTokens}, Cost: $${cost.toFixed(4)}${continuationPass ? ` (${continuationPass} continuation pass(es))` : ''}`,
      );

      return {
        content,
        inputTokens,
        outputTokens,
        cost,
      };
    } catch (error: any) {
      console.error('Document production failed:', error);
      throw new Error(`Document production failed: ${error.message}`);
    }
  }

  async generateTelephoneAttendanceNote(
    transcript: string,
    metadata: CaseMetadata,
    firmPreferences?: FirmPreferences,
    revision?: DocumentRevisionContext,
  ): Promise<DocumentGenerationResult> {
    const owner = actionSideLabel(metadata);
    const preparedBy = preparedByLine(metadata);
    const systemPrompt = `You are preparing a telephone attendance note for a UK legal practice. The fee earner is ${metadata.feeEarnerName ?? "the fee earner"}${metadata.feeEarnerTitle ? ` (${metadata.feeEarnerTitle})` : ""}. Where the fee earner is a solicitor, the note should meet the standard of an SRA file.

${DERIVATION_ENGINE_RULES}

CRITICAL INSTRUCTIONS:
- Base all content strictly on the transcript provided
- Do NOT invent or fabricate any details not present in the transcript
- If information is missing, state "Not specified" rather than guessing
- Keep the note concise and factual — telephone calls produce shorter notes than full meetings
- Use UK legal terminology throughout

REASONING AND THINKING — MANDATORY REQUIREMENT:
The SRA expects attendance notes to record not just the advice given but the reasoning and thinking behind it. For any advice or decisions recorded in this telephone note:
1. State the reasoning behind the advice as evident from the transcript — the factors weighed or circumstances that informed it. For example: "I advised the client to [action], having considered [the specific factors from the transcript]."
2. Where the call did not capture the reasoning (common in brief telephone exchanges), emit the exact marker on its own line with a specific advice point (never bare "Reasoning behind advice"): <!-- REASONING_GAP: Call Summary: [specific advice point] -->
3. Do NOT fabricate reasoning. If it is not evident from the transcript, emit the marker above.
4. Do NOT emit a marker where reasoning for that advice is already stated in the note (including in the same paragraph as the advice). An introductory "I advised on X steps" sentence is not a gap when the steps are reasoned below. Emit markers sparingly; when in doubt, do not emit.

Format:

**TELEPHONE ATTENDANCE NOTE**

File Reference:  ${metadata.matterReference || 'TBD'}
Date:           ${metadata.recordingDate}
Time:           {Call time from transcript, or "Not recorded"}
Duration:       {Call duration, or "Not recorded"}
Advisor:        ${preparedBy}

**MATTER:**     ${metadata.title}
**CLIENT:**     ${metadata.clientName}

**CALL SUMMARY**

[Brief factual account of what was discussed, advice given, and instructions received. Use "I advised the client that..." phrasing. For each piece of advice, include the reasoning behind it as evident from the transcript, or emit the marker: <!-- REASONING_GAP: Call Summary: [specific advice point] --> Keep to 2-4 paragraphs maximum.]

**ACTION POINTS**

${owner}:
1. [Action if any]

Client:
1. [Action if any]

This telephone attendance note is subject to legal professional privilege.

**Prepared by:** ${preparedBy}
**Date Prepared:** ${metadata.recordingDate}

FORMATTING: Use **bold** for headings. Keep the entire note to approximately half a page. Be factual and concise.`;

    const userPrompt = appendRelationshipDurationFacts(
      `Generate a telephone attendance note for this call transcript:

**Case Title:** ${metadata.title}
**Client Name:** ${metadata.clientName}
**Matter Reference:** ${metadata.matterReference || 'TBD'}

**Transcript:**
${transcript}`,
      metadata,
    );

    return await this.generateDocument(withMeetingCast(systemPrompt, metadata), userPrompt, revision);
  }

  async generateFileNote(
    transcript: string,
    metadata: CaseMetadata,
    revision?: DocumentRevisionContext,
  ): Promise<DocumentGenerationResult> {
    const systemPrompt = `You are preparing a brief file note for a UK legal practice. The fee earner is ${metadata.feeEarnerName ?? "the fee earner"}${metadata.feeEarnerTitle ? ` (${metadata.feeEarnerTitle})` : ""}.

${DERIVATION_ENGINE_RULES}

CRITICAL INSTRUCTIONS:
- Base all content strictly on the transcript or notes provided
- Do NOT invent details
- A file note is a single-paragraph internal record — keep it brief and factual
- Use UK legal terminology

REASONING AND THINKING — MANDATORY REQUIREMENT:
Where any advice or decision is recorded, you MUST include the reasoning behind it as evident from the transcript. If the reasoning was not captured, emit the exact marker on its own line with a specific advice point: <!-- REASONING_GAP: File Note: [specific advice point] --> Do NOT fabricate reasoning. Do NOT emit a marker where the reasoning is already stated in the same note. Emit markers sparingly; when in doubt, do not emit.

Format:

**FILE NOTE**

File Reference: ${metadata.matterReference || 'TBD'}
Date: ${metadata.recordingDate}
Matter: ${metadata.title}
Client: ${metadata.clientName}

[Single paragraph summarising the key point being recorded. This should be 3-6 sentences maximum, capturing the essential facts, any decision made, the reasoning behind that decision as evident from the transcript (or the marker <!-- REASONING_GAP: File Note: [specific advice point] --> if not captured), and any follow-up required.]

This file note is subject to legal professional privilege.`;

    const userPrompt = appendRelationshipDurationFacts(
      `Generate a file note from the following:

**Case Title:** ${metadata.title}
**Client Name:** ${metadata.clientName}

**Content:**
${transcript}`,
      metadata,
    );

    return await this.generateDocument(withMeetingCast(systemPrompt, metadata), userPrompt, revision);
  }

  /**
   * Minutes / internal meeting note for non-client (internal) meetings.
   */
  async generateInternalMeetingNote(
    transcript: string,
    metadata: CaseMetadata,
    revision?: DocumentRevisionContext,
  ): Promise<DocumentGenerationResult> {
    const systemPrompt = `You are preparing professional minutes of a meeting that is not a client attendance. The note-taker is ${metadata.feeEarnerName ?? "the note-taker"}${metadata.feeEarnerTitle ? ` (${metadata.feeEarnerTitle})` : ""}. Do not describe them as a solicitor unless that is their role.

${DERIVATION_ENGINE_RULES}

CRITICAL INSTRUCTIONS:
- Base all content strictly on the conversation record provided
- Do NOT invent attendees, decisions, or action points
- This is an INTERNAL record — do not write as a client attendance note or client letter
- Write in the first person plural where the firm/team is acting ("we agreed", "we decided"), or first person singular for the note-taker's own actions ("I will…")
- NEVER refer to a transcript, recording, or audio file
- If something was not covered, omit it rather than inventing it

Format:

**INTERNAL MEETING NOTE**

**Matter / subject:** ${metadata.title}
**Reference:** ${metadata.matterReference || 'TBD'}
**Date:** ${metadata.recordingDate}
**Prepared by:** ${metadata.feeEarnerDisplayName ?? metadata.feeEarnerName ?? 'Not specified'}

**Attendees**
[List attendees only if identifiable from the conversation; otherwise write "Not specified in discussion"]

**Summary**
[2–4 short paragraphs summarising the purpose of the meeting and what was discussed]

**Decisions**
- [Decision 1, only if stated]
- [Or: No formal decisions were recorded]

**Action points**
- [Owner — action — timing if stated]
- [Or: No action points were recorded]

**Follow-up**
[Any agreed next meeting or review, or "None recorded"]

This note is an internal firm record and may be subject to legal professional privilege where it concerns client matters.`;

    const userPrompt = `Generate an internal meeting note from the following:

**Subject:** ${metadata.title}
**Date:** ${metadata.recordingDate}

**Conversation record:**
${transcript}`;

    return await this.generateDocument(withMeetingCast(systemPrompt, metadata), userPrompt, revision);
  }

  async generateCourtAttendanceNote(
    transcript: string,
    metadata: CaseMetadata,
    firmPreferences?: FirmPreferences,
    revision?: DocumentRevisionContext,
  ): Promise<DocumentGenerationResult> {
    const owner = actionSideLabel(metadata);
    const preparedBy = preparedByLine(metadata);
    const systemPrompt = `You are preparing a court attendance note for a UK legal practice. The fee earner is ${metadata.feeEarnerName ?? "the fee earner"}${metadata.feeEarnerTitle ? ` (${metadata.feeEarnerTitle})` : ""}. Where the fee earner is a solicitor, meet the standard of an SRA file.

${DERIVATION_ENGINE_RULES}

CRITICAL INSTRUCTIONS:
- Base all content strictly on the transcript provided
- Do NOT invent or fabricate details
- If information is missing, state "Not specified in hearing" rather than guessing
- Use UK legal terminology and court conventions throughout

REASONING AND THINKING — MANDATORY REQUIREMENT:
The SRA requires attendance notes to capture not only what submissions were made and what orders were obtained, but the reasoning and strategic thinking behind them. For any advice given to the client or any decision made (e.g. regarding submissions, appeal, or next steps):
1. Record the reasoning as evident from the transcript — e.g. "I advised the client to accept the order, having considered the judge's indications regarding costs and the likely outcome at trial."
2. Where reasoning was not captured in the hearing transcript, emit the exact marker on its own line using the relevant hearing section and a specific advice point: <!-- REASONING_GAP: [HEARING SECTION]: [specific advice point] --> (e.g. <!-- REASONING_GAP: Submissions on Costs: that costs should follow the event -->).
3. Do NOT fabricate reasoning not evident from the transcript.
4. Do NOT emit a marker where reasoning for that advice/decision is already stated in the note. Emit markers sparingly; when in doubt, do not emit.

Format:

**COURT ATTENDANCE NOTE**

File Reference:  ${metadata.matterReference || 'TBD'}
Date:           ${metadata.recordingDate}
Court:          {Court name from transcript, or "Not recorded"}
Before:         {Judge name and title from transcript, or "Not recorded"}
Case Number:    {Case number from transcript, or "Not recorded"}

**MATTER:**     ${metadata.title}
**CLIENT:**     ${metadata.clientName}

**PARTIES PRESENT**

- [List parties and their representatives as identified in transcript]

**HEARING SUMMARY**

**1. [NATURE OF HEARING]**

[Description of the type of hearing and its purpose]

**2. [SUBMISSIONS AND ARGUMENTS]**

[Key submissions made by each party]

**3. [ORDERS MADE]**

[List all orders made by the court]

**4. [DIRECTIONS]**

[List any directions given with dates]

**NEXT STEPS**

${owner} to action:
1. [Action with deadline]

Client to action:
1. [Action with deadline]

Next hearing: [Date if scheduled, or "To be listed"]

This court attendance note is subject to legal professional privilege.

**Prepared by:** ${preparedBy}
**Date Prepared:** ${metadata.recordingDate}

FORMATTING: Use **bold** for all section headings. Be thorough but concise.`;

    const userPrompt = appendRelationshipDurationFacts(
      `Generate a court attendance note from this hearing transcript:

**Case Title:** ${metadata.title}
**Client Name:** ${metadata.clientName}
**Matter Reference:** ${metadata.matterReference || 'TBD'}

**Transcript:**
${transcript}`,
      metadata,
    );

    return await this.generateDocument(withMeetingCast(systemPrompt, metadata), userPrompt, revision);
  }

  async generatePoliceStationAttendanceNote(
    transcript: string,
    metadata: CaseMetadata,
    firmPreferences?: FirmPreferences,
    revision?: DocumentRevisionContext,
  ): Promise<DocumentGenerationResult> {
    const owner = actionSideLabel(metadata);
    const preparedBy = preparedByLine(metadata);
    const systemPrompt = `You are preparing a police station attendance record compliant with PACE (Police and Criminal Evidence Act 1984). The fee earner is ${metadata.feeEarnerName ?? "the fee earner"}${metadata.feeEarnerTitle ? ` (${metadata.feeEarnerTitle})` : ""}. Where the fee earner is a solicitor, also meet SRA standards.

${DERIVATION_ENGINE_RULES}

CRITICAL INSTRUCTIONS:
- Base all content strictly on the transcript provided
- Do NOT invent or fabricate details
- This record must be PACE-compliant — accuracy is paramount
- Use UK criminal law terminology throughout

REASONING AND THINKING — MANDATORY REQUIREMENT:
The SRA and the PI insurer need to see the reasoning behind advice given at the police station, not just the conclusion. For the "ADVICE GIVEN" section and any decisions recorded:
1. Record the reasoning behind each piece of advice as evident from the transcript — e.g. "I advised the client to exercise the right to silence, having considered the adequacy of disclosure, the nature of the alleged offence, and the client's instructions."
2. Where the reasoning was not captured on the recording, emit the exact marker on its own line with a specific advice point: <!-- REASONING_GAP: Advice Given: [specific advice point] -->
3. Do NOT fabricate reasoning not evident from the transcript.
4. Do NOT emit a marker where reasoning for that advice is already stated in the note. Emit markers sparingly; when in doubt, do not emit.

Format:

**POLICE STATION ATTENDANCE RECORD**

File Reference:     ${metadata.matterReference || 'TBD'}
Date:               ${metadata.recordingDate}
Station:            {Police station name from transcript, or "Not recorded"}
Custody Number:     {Custody reference from transcript, or "Not recorded"}
Arrival Time:       {Time of arrival from transcript, or "Not recorded"}
Departure Time:     {Time of departure from transcript, or "Not recorded"}

**CLIENT:**         ${metadata.clientName}
**OFFENCE(S):**     {Offence(s) as stated from transcript, or "Not specified"}

**1. INITIAL CONSULTATION**

[Summary of private consultation with client before interview, including advice given on right to silence, disclosure reviewed, and client's instructions]

**2. DISCLOSURE**

[Summary of disclosure provided by police, any issues with adequacy of disclosure]

**3. INTERVIEW SUMMARY**

[Chronological summary of the interview, questions asked, answers given or "no comment" responses, any significant statements]

**4. ADVICE GIVEN**

[Record of legal advice provided at each stage, including pre-interview, during breaks, and post-interview]

**5. REPRESENTATIONS**

[Any representations made to custody sergeant regarding detention, bail, or conditions]

**6. OUTCOME**

[Outcome of attendance — charged, released under investigation, NFA, bail conditions]

**7. FOLLOW-UP ACTIONS**

${owner}:
1. [Action required]

Client:
1. [Action required]

This police station attendance record is subject to legal professional privilege.

**Prepared by:** ${preparedBy}
**Date Prepared:** ${metadata.recordingDate}

FORMATTING: Use **bold** for all section headings. Be thorough and PACE-compliant.`;

    const userPrompt = appendRelationshipDurationFacts(
      `Generate a police station attendance record from this transcript:

**Case Title:** ${metadata.title}
**Client Name:** ${metadata.clientName}
**Matter Reference:** ${metadata.matterReference || 'TBD'}

**Transcript:**
${transcript}`,
      metadata,
    );

    return await this.generateDocument(withMeetingCast(systemPrompt, metadata), userPrompt, revision);
  }

  async generateDocumentByRecordingType(
    recordingType: string,
    transcript: string,
    metadata: CaseMetadata,
    firmPreferences?: FirmPreferences,
    utterances?: Array<{ text: string; start: number; end: number }>,
    revision?: DocumentRevisionContext,
  ): Promise<DocumentGenerationResult> {
    // Points the fee earner flagged during the meeting, with what was said around each,
    // so they are recorded accurately. Only what was said is used; see shared/markedMoments.ts.
    const flaggedBlock =
      metadata.markedMoments?.length && utterances?.length
        ? formatMarkedMomentsForNote(metadata.markedMoments, utterances)
        : "";
    if (flaggedBlock) transcript = `${transcript}\n\n${flaggedBlock}`;

    // The fee earner's handwritten notes, attributed to them. Skipped when the handwriting is
    // already the source text (a meeting with no recording). Client letters never get this block.
    const handwrittenBlock =
      metadata.handwrittenNotes?.length && !transcript.includes(`[${HANDWRITTEN_SPEAKER}]`)
        ? formatHandwrittenNotesForNote(metadata.handwrittenNotes)
        : "";
    if (handwrittenBlock) transcript = `${transcript}\n\n${handwrittenBlock}`;

    let result: DocumentGenerationResult;
    switch (recordingType) {
      case 'telephone_call':
        result = await this.generateTelephoneAttendanceNote(
          transcript,
          metadata,
          firmPreferences,
          revision,
        );
        break;
      case 'file_note':
        result = await this.generateFileNote(transcript, metadata, revision);
        break;
      case 'court_hearing':
        result = await this.generateCourtAttendanceNote(
          transcript,
          metadata,
          firmPreferences,
          revision,
        );
        break;
      case 'police_station':
        result = await this.generatePoliceStationAttendanceNote(
          transcript,
          metadata,
          firmPreferences,
          revision,
        );
        break;
      case 'full_meeting':
        result = await this.generateAttendanceNote(
          transcript,
          metadata,
          firmPreferences,
          utterances,
          revision,
        );
        break;
      case 'internal_meeting':
        result = await this.generateInternalMeetingNote(transcript, metadata, revision);
        break;
      default:
        throw new Error(
          `Unsupported recording type: ${recordingType}. Permitted types: ${ALL_RECORDING_TYPES.join(', ')}`,
        );
    }

    // Drop a gap whose advice already states its own reason, then attach
    // transcript pointers beside any gap that remains.
    if (result.content) {
      result = {
        ...result,
        content: suppressStatedReasoningGaps(result.content),
      };
    }
    if (utterances && utterances.length > 0 && result.content) {
      result = {
        ...result,
        content: enrichContentWithGapEvidence(result.content, utterances),
      };
    }

    return result;
  }

  /**
   * Extract action items from transcript
   */
  async extractActionItems(
    transcript: string,
    metadata: CaseMetadata,
    options?: {
      internalMeeting?: boolean;
      /** The meeting's lines with start times. When given, each obligation records the line it was said in. */
      utterances?: Array<{ speaker: string; text: string; start: number }>;
    },
  ): Promise<{ items: ExtractedActionItem[], cost: number, inputTokens: number, outputTokens: number }> {
    const internalMeeting = options?.internalMeeting === true;
    const utterances = options?.utterances && options.utterances.length > 0 ? options.utterances : null;
    const sourceShape = utterances
      ? `,
      "sourceLine": the [#number] of the line where it was said,
      "sourceQuote": "four to ten words copied exactly from that line"`
      : "";
    const who = internalMeeting
      ? `Who should do it: the person's name if the conversation names them, otherwise "Unassigned". Do not use Solicitor or Client.`
      : `Who should do it (${actionSideLabel(metadata)}, Client, or a specific name if mentioned)`;
    const assigneeShape = internalMeeting
      ? `"assignee": "person's name" | "Unassigned"`
      : `"assignee": "${actionSideLabel(metadata)}" | "Client" | "specific name"`;
    const systemPrompt = `You are a legal assistant specializing in extracting action items and follow-ups from meeting transcripts.

TASK: Extract all action items, tasks, follow-ups, and deadlines mentioned in the transcript.

For each action item, identify:
1. A clear description of what needs to be done
2. ${who}
3. Any deadline or timeframe mentioned (convert to ISO date format YYYY-MM-DD if possible)
4. Priority level based on urgency words used (high, medium, low)

IMPORTANT RULES:
- Only extract genuine action items that were explicitly discussed or agreed upon
- Do not invent or assume action items not mentioned in the transcript
- Capture follow-up calls, document requests, deadline commitments, research tasks
- Be conservative - when in doubt, mark as "medium" priority
${utterances ? "- Each transcript line starts with [#number]. For each item give that number as sourceLine and copy four to ten words exactly from that line as sourceQuote. Never mention line numbers or speaker labels in the description.\n" : ""}${internalMeeting ? "- This is not a client attendance. Name the person who took the action. Do not invent a client or a solicitor.\n" : ""}
OUTPUT FORMAT: Return a JSON object with an "items" array:
{
  "items": [
    {
      "description": "Brief description of the action item",
      ${assigneeShape},
      "dueDate": "YYYY-MM-DD" | null,
      "priority": "high" | "medium" | "low"${sourceShape}
    }
  ]
}

If no clear action items are found, return: {"items": []}`;

    const meetingIso = meetingIsoFor(metadata);
    const userPrompt = `Extract action items from this legal meeting transcript:

${deadlinePromptLine(meetingIso)}

Matter: ${metadata.title}
Client: ${metadata.clientName}
${metadata.matterReference ? `Reference: ${metadata.matterReference}` : ''}

TRANSCRIPT:
${utterances ? formatNumberedTranscript(utterances) : transcript}

Return the action items as a JSON object with an "items" array:`;

    try {
      console.log('Extracting action items...');

      const completion = await privilegedComplete({
        systemPrompt,
        userPrompt,
        temperature: 0.2,
        maxTokens: 2000,
        responseFormat: 'json_object',
      });

      const content = completion.content || '[]';
      const inputTokens = completion.inputTokens;
      const outputTokens = completion.outputTokens;
      const cost = completion.cost;

      let items: ExtractedActionItem[] = [];
      try {
        const parsed = JSON.parse(content);
        items = Array.isArray(parsed) ? parsed : (parsed.items || parsed.action_items || []);
      } catch (parseError) {
        console.error('Failed to parse action items JSON:', parseError);
        items = [];
      }
      // A deadline before the meeting (or years after it) is a misread date: keep the item, drop the date.
      items = items.map((item) => {
        const raw = item as ExtractedActionItem & { sourceLine?: unknown; sourceQuote?: unknown };
        const { sourceLine, sourceQuote, ...rest } = raw;
        return {
          ...rest,
          dueDate: believableDeadline(item.dueDate, meetingIso),
          // Only a line whose quoted words are really in it counts as the source.
          sourceUtteranceIndex: utterances ? resolveObligationSource(utterances, sourceLine, sourceQuote) : null,
        };
      });

      console.log(`Extracted ${items.length} action items. Cost: $${cost.toFixed(4)}`);

      return { items, cost, inputTokens, outputTokens };
    } catch (error: any) {
      console.error('Action item extraction failed:', error);
      throw new Error(`Action item extraction failed: ${error.message}`);
    }
  }

  /**
   * Generate pre-meeting briefing from all documents and transcripts for a case
   */
  async generatePreMeetingBriefing(
    meetings: Array<{
      date: string;
      transcript: string;
      attendanceNote?: string;
      summary?: string;
    }>,
    metadata: CaseMetadata,
    outstandingUndertakings?: Array<{ wording: string; deadline: Date | null; dateGiven: Date; status: string }>
  ): Promise<DocumentGenerationResult> {
    let undertakingsSection = '';
    if (outstandingUndertakings && outstandingUndertakings.length > 0) {
      undertakingsSection = `\n7. **Outstanding Undertakings** - CRITICAL: List all outstanding undertakings given by this firm on this matter. These are binding professional commitments that MUST be addressed. Include deadlines where applicable. Mark any overdue undertakings clearly.\n`;
    }

    const systemPrompt = `You are a UK legal assistant preparing a concise pre-meeting briefing for a solicitor before their next client meeting.

TASK: Generate a 1-page professional briefing document summarizing all prior meetings on this matter.

The briefing should include:
1. **Matter Summary** - Brief overview of the case and client situation
2. **Key Discussion Points** - Main topics from previous meetings
3. **Outstanding Action Items** - Tasks that were assigned but may still be pending
4. **Important Dates & Deadlines** - Any critical dates mentioned
5. **Client Concerns** - Any worries or priorities the client has expressed
6. **Suggested Agenda Items** - Topics to discuss in the next meeting${undertakingsSection}

CRITICAL RULES:
- Be concise and scannable - solicitors need to review this quickly before meetings
- Only include information from the provided meeting records - do not fabricate details
- Use professional UK legal terminology
- Format for easy reading with clear headings and bullet points
- Keep the entire briefing to approximately one printed page
- If information is not available in the records, use the exact phrase "Not recorded in this session" rather than guessing
- If outstanding undertakings are provided, they MUST be prominently featured as they represent binding professional obligations`;

    const meetingsSummary = meetings.map((m, idx) => `
--- MEETING ${idx + 1} (${m.date}) ---
${m.summary ? `SUMMARY:\n${m.summary}\n` : ''}
${m.attendanceNote ? `ATTENDANCE NOTE:\n${m.attendanceNote}\n` : ''}
${m.transcript ? `TRANSCRIPT EXCERPT:\n${m.transcript.slice(0, 5000)}\n` : ''}
`).join('\n');

    let undertakingsData = '';
    if (outstandingUndertakings && outstandingUndertakings.length > 0) {
      undertakingsData = `\n\nOUTSTANDING UNDERTAKINGS (BINDING COMMITMENTS):\n${outstandingUndertakings.map((u, i) => {
        const deadlineStr = u.deadline ? new Date(u.deadline).toISOString().split('T')[0] : 'No deadline specified';
        const givenStr = new Date(u.dateGiven).toISOString().split('T')[0];
        const isOverdue = u.deadline && new Date(u.deadline) < new Date();
        return `${i + 1}. ${u.wording}\n   Given: ${givenStr} | Deadline: ${deadlineStr}${isOverdue ? ' [OVERDUE]' : ''}`;
      }).join('\n')}\n`;
    }

    const userPrompt = `Generate a pre-meeting briefing for:

Matter: ${metadata.title}
Client: ${metadata.clientName}
${metadata.matterReference ? `Reference: ${metadata.matterReference}` : ''}
Number of Prior Meetings: ${meetings.length}

MEETING RECORDS:
${meetingsSummary}${undertakingsData}

Generate the briefing document:`;

    return this.generateDocument(systemPrompt, userPrompt);
  }
  async generateClientCareLetter(params: {
    firmName: string;
    firmAddress?: string;
    firmPhone?: string;
    firmEmail?: string;
    sraNumber?: string;
    feeEarnerName: string;
    clientName: string;
    matterDescription: string;
    practiceArea: string;
    costsEstimate?: string;
    matterReference?: string;
    /** Firm's payment-fraud wording (null/blank = default). Inserted verbatim, never generated. */
    paymentSafetyNotice?: string | null;
  }): Promise<DocumentGenerationResult> {
    const { getClientCareLetterPrompt } = require('./practiceAreaConfig');
    const systemPrompt = getClientCareLetterPrompt(params);

    const userPrompt = `Generate the client care letter now based on the details provided. Output the complete letter in professional format ready for review.`;

    const result = await this.generateDocument(systemPrompt, userPrompt);
    const notice = resolvePaymentSafetyNotice(params.paymentSafetyNotice, params.firmName);
    return { ...result, content: insertPaymentSafetySection(result.content, notice) };
  }

  async extractUndertakings(
    transcript: string,
    metadata: CaseMetadata
  ): Promise<{ items: ExtractedUndertaking[], cost: number, inputTokens: number, outputTokens: number }> {
    const systemPrompt = `You are a UK legal compliance assistant specializing in identifying undertakings in legal meeting transcripts.

TASK: Identify all undertakings - binding commitments given by the fee earner on behalf of their organisation - in the transcript.

Undertaking language includes phrases such as:
- "we undertake to..."
- "I give an undertaking that..."
- "we will provide by..."
- "I confirm we will..."
- "I undertake to..."
- "this firm undertakes..."
- "we give our undertaking..."
- "I/we confirm that we will..."
- Any promise or commitment by the fee earner to do something specific, especially with a deadline

For each undertaking found, extract:
1. The precise wording of the undertaking commitment
2. Who gave the undertaking (speaker name or role)
3. The exact quoted text from the transcript containing the undertaking language
4. Any deadline mentioned (convert to ISO date format YYYY-MM-DD if possible)

IMPORTANT RULES:
- Only extract genuine undertakings - binding professional commitments by the fee earner or their organisation
- Do NOT include general action items, to-do lists, or informal promises
- Focus on language that creates a binding professional obligation
- Be conservative — when in doubt, do NOT include it
- The source quote must be the exact text from the transcript

OUTPUT FORMAT: Return a JSON object with an "items" array:
{
  "items": [
    {
      "wording": "Clear description of the undertaking commitment",
      "speaker": "Fee earner" | "specific name",
      "sourceQuote": "Exact quoted text from transcript",
      "deadline": "YYYY-MM-DD" | null
    }
  ]
}

If no undertakings are found, return: {"items": []}`;

    const meetingIso = meetingIsoFor(metadata);
    const userPrompt = `Identify all undertakings in this legal meeting transcript:

${deadlinePromptLine(meetingIso)}

Matter: ${metadata.title}
Client: ${metadata.clientName}
${metadata.matterReference ? `Reference: ${metadata.matterReference}` : ''}

TRANSCRIPT:
${transcript}

Return the undertakings as a JSON object with an "items" array:`;

    try {
      console.log('Extracting undertakings...');

      const completion = await privilegedComplete({
        systemPrompt,
        userPrompt,
        temperature: 0.1,
        maxTokens: 2000,
        responseFormat: 'json_object',
      });

      const content = completion.content || '{"items":[]}';
      const inputTokens = completion.inputTokens;
      const outputTokens = completion.outputTokens;
      const cost = completion.cost;

      let items: ExtractedUndertaking[] = [];
      try {
        const parsed = JSON.parse(content);
        items = Array.isArray(parsed) ? parsed : (parsed.items || parsed.undertakings || []);
      } catch (parseError) {
        console.error('Failed to parse undertakings JSON:', parseError);
        items = [];
      }
      items = items.map((item) => ({ ...item, deadline: believableDeadline(item.deadline, meetingIso) }));

      console.log(`Extracted ${items.length} undertaking(s). Cost: $${cost.toFixed(4)}`);

      return { items, cost, inputTokens, outputTokens };
    } catch (error: any) {
      console.error('Undertaking extraction failed:', error);
      throw new Error(`Undertaking extraction failed: ${error.message}`);
    }
  }
}

export interface ExtractedActionItem {
  description: string;
  assignee: string | null;
  dueDate: string | null;
  priority: 'high' | 'medium' | 'low';
  /** The transcript line it was said in, when confirmed. */
  sourceUtteranceIndex?: number | null;
}

export interface ExtractedUndertaking {
  wording: string;
  speaker: string | null;
  sourceQuote: string;
  deadline: string | null;
}
