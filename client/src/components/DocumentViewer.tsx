import { useState, useEffect, useRef, useCallback, useMemo, type CSSProperties } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FileDown, FileSearch, FileText, CheckCircle, Lock, Unlock, AlertCircle, Edit, Save, CloudUpload, Shield, ZoomIn, ZoomOut, Maximize2, Minimize2, Printer, MessageSquare, MessageSquarePlus, Check, Eye, EyeOff, X, GitCompareArrows, ChevronDown, ChevronUp, Mail, MailCheck, BookOpen, Pencil, AlertTriangle, PenLine, Share2, Quote, Play, MoreHorizontal, Clock, ArrowUp, Loader2, RefreshCw } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { exportToPDF, exportToWord } from "@/lib/documentExport";
import { printDocuments } from "@/lib/printDocuments";
import {
  adoptionRequiredMessage,
  getDocumentTypeLabel,
  getFirstPendingAdoptionTab,
  getNextAdoptionTab,
  getUnadoptedDocumentTypes,
} from "@/lib/documentAdoption";
import { hasUsedShortAdoptLabel, markShortAdoptLabelUsed } from "@/lib/reviewFirstMode";
import {
  useDocumentReviewShortcuts,
  type DocumentReviewShortcutAction,
} from "@/hooks/useDocumentReviewShortcuts";
import { useToast } from "@/hooks/use-toast";
import { useQuery, useMutation } from "@tanstack/react-query";
import type { FirmProfile, DocumentComment } from "@shared/schema";
import { RECORDING_TYPE_LABELS, type RecordingType } from "@shared/schema";
import { isClientMatterKind } from "@shared/matterKinds";
import { documentBelongsToOtherSession, documentForSession, sessionIdentityLabel } from "@shared/sessionDocuments";
import { INTERNAL_RECORDING_TYPES } from "@shared/recordingTypes";
import DownloadModal from "@/components/DownloadModal";
import PrintModal from "@/components/PrintModal";
import ShareLinkModal from "@/components/ShareLinkModal";
import { AdoptFeedbackDialog } from "@/components/AdoptFeedbackDialog";
import { apiRequest, getApiErrorMessage, queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/useAuth";
import { useMediaQuery } from "@/hooks/use-mobile";
import {
  adoptFeedbackStorageKey,
  buildValuePulseCopy,
  valuePulseStorageKey,
} from "@shared/productInsights";
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';
import { RichTextEditor, type SeededReplacement, type TrackedChange, type TrackChangeAuditRecord } from "@/components/RichTextEditor";
import { NoteCorrectionPanel, type CorrectionProposal } from "@/components/NoteCorrectionPanel";
import { attendanceNoteToPlain, resolvePassage, type NoteRole } from "@shared/noteCorrections";
import { PageView } from "@/components/PageView";
import DiarizedTranscriptViewer, { type SpeakerUtterance, type Redaction } from "@/components/DiarizedTranscriptViewer";
import {
  prepareReasoningGapDisplayContent,
  findReasoningGapAnchor,
  stripReasoningPrefix,
  isWeakGapCitation,
  collectNoteBodyBlocks,
  getSectionBlocksForGap,
  findBestAdviceMatchInSection,
  enrichGapCitationChips,
} from "@/lib/reasoningGapAnchors";
import {
  findAttendanceMattersBodyIndex,
  findLegacyAttendanceBodyStart,
  normalizeAttendanceSectionLabels,
} from "@shared/attendanceNoteFormat";

const SELECTION_CHROME =
  "[data-page-view-measure], .page-view-page-separator, [data-reasoning-gap-index], [data-gap-citation], .reasoning-gap-citation";

function visibleSelectionText(selection: Selection): string {
  if (selection.rangeCount === 0 || selection.isCollapsed) return "";
  const fragment = selection.getRangeAt(0).cloneContents();
  fragment.querySelectorAll(SELECTION_CHROME).forEach((node) => node.remove());
  return (fragment.textContent ?? "").replace(/\s+/g, " ").trim();
}

function markdownToPlainText(md: string): string {
  if (!md) return '';
  return md
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/_(.+?)_/g, '$1')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\|.*\|$/gm, (line) => {
      if (/^[\s|:-]+$/.test(line)) return '';
      return line.replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim()).join('  ');
    })
    .replace(/^[-*+]\s+/gm, '  ')
    .replace(/^\d+\.\s+/gm, '  ')
    .replace(/^>\s+/gm, '')
    .replace(/^---+$/gm, '')
    .replace(/\\\\/g, '')
    .replace(/\\([#*_~`|>])/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import DiffMatchPatch from 'diff-match-patch';
import {
  VerificationWarningPanel,
} from "@/components/VerificationWarningPanel";
import {
  coerceVerificationWarnings,
  type VerificationWarning,
} from "@shared/verificationWarnings";
import { stripRtfToPlainText } from "@shared/stripRtf";
import { HandwrittenPanel, inkSessionKey } from "@/components/ink/HandwrittenPanel";
import type { InkPageView } from "@/lib/ink";
import {
  evidenceForGap,
  parseGapsWithEvidence,
  replaceGapMarkerAndEvidence,
  stripGapEvidenceComments,
  suppressStatedReasoningGaps,
  type GapTranscriptEvidence,
  type GapTranscriptUtterance,
} from "@shared/reasoningGapEvidence";

interface DocumentVersion {
  id: string;
  version: number;
  versionType: string;
  content: string;
  createdAt: string;
  createdBy: string;
  isActive: boolean;
  status: string;
  wordCount: number;
}

function VersionDiffViewer({
  caseId,
  documentType,
  onClose,
}: {
  caseId: string;
  documentType: string;
  onClose: () => void;
}) {
  const [leftVersion, setLeftVersion] = useState<string>('');
  const [rightVersion, setRightVersion] = useState<string>('');

  const { data: versions = [], isLoading } = useQuery<DocumentVersion[]>({
    queryKey: ['/api/cases', caseId, 'document-versions', documentType],
    queryFn: async () => {
      const res = await fetch(`/api/cases/${caseId}/document-versions/${documentType}`, { credentials: 'include' });
      if (!res.ok) return [];
      return res.json();
    },
  });

  useEffect(() => {
    if (versions.length >= 2 && !leftVersion && !rightVersion) {
      setLeftVersion(versions[versions.length - 2].id);
      setRightVersion(versions[versions.length - 1].id);
    } else if (versions.length === 1 && !rightVersion) {
      setRightVersion(versions[0].id);
    }
  }, [versions, leftVersion, rightVersion]);

  const diffHtml = useMemo(() => {
    const left = versions.find(v => v.id === leftVersion);
    const right = versions.find(v => v.id === rightVersion);
    if (!left || !right) return '';

    const dmp = new DiffMatchPatch();
    const leftText = markdownToPlainText(left.content);
    const rightText = markdownToPlainText(right.content);
    const diffs = dmp.diff_main(leftText, rightText);
    dmp.diff_cleanupSemantic(diffs);

    return diffs.map(([op, text]: [number, string]) => {
      const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br/>');
      if (op === 1) {
        return `<span class="diff-added">${escaped}</span>`;
      } else if (op === -1) {
        return `<span class="diff-removed">${escaped}</span>`;
      }
      return escaped;
    }).join('');
  }, [versions, leftVersion, rightVersion]);

  const leftVer = versions.find(v => v.id === leftVersion);
  const rightVer = versions.find(v => v.id === rightVersion);
  const wordCountDiff = leftVer && rightVer ? rightVer.wordCount - leftVer.wordCount : 0;

  const formatVersionLabel = (v: DocumentVersion) => {
    const date = new Date(v.createdAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
    const typeLabel =
      v.versionType === "further_produced" || v.versionType === "ai_regenerated"
        ? "Further version"
        : v.versionType === "system_generated" || v.versionType === "ai_generated"
          ? "Produced"
          : "Edited";
    return `v${v.version} · ${typeLabel} · ${date}`;
  };

  if (isLoading) {
    return (
      <Card data-testid="panel-version-diff">
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          Loading versions...
        </CardContent>
      </Card>
    );
  }

  if (versions.length < 2) {
    return (
      <Card data-testid="panel-version-diff">
        <CardHeader>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <CardTitle className="text-base">Compare Versions</CardTitle>
            <Button size="sm" variant="ghost" onClick={onClose} data-testid="button-close-diff">
              <X className="w-4 h-4" />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground italic text-center py-6">
          At least two versions are needed to compare. Edit the document to create additional versions.
        </CardContent>
      </Card>
    );
  }

  return (
    <Card data-testid="panel-version-diff">
      <CardHeader>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <CardTitle className="text-base flex items-center gap-2">
            <GitCompareArrows className="w-4 h-4" />
            Compare Versions
          </CardTitle>
          <Button size="sm" variant="ghost" onClick={onClose} data-testid="button-close-diff">
            <X className="w-4 h-4" />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
          <div className="flex-1 min-w-0">
            <label className="text-xs text-muted-foreground mb-1 block">From (older)</label>
            <Select value={leftVersion} onValueChange={setLeftVersion}>
              <SelectTrigger data-testid="select-left-version" className="text-xs">
                <SelectValue placeholder="Select version" />
              </SelectTrigger>
              <SelectContent>
                {versions.map(v => (
                  <SelectItem key={v.id} value={v.id} data-testid={`option-left-v${v.version}`}>
                    {formatVersionLabel(v)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <span className="text-muted-foreground text-sm hidden sm:block pt-4">vs</span>
          <div className="flex-1 min-w-0">
            <label className="text-xs text-muted-foreground mb-1 block">To (newer)</label>
            <Select value={rightVersion} onValueChange={setRightVersion}>
              <SelectTrigger data-testid="select-right-version" className="text-xs">
                <SelectValue placeholder="Select version" />
              </SelectTrigger>
              <SelectContent>
                {versions.map(v => (
                  <SelectItem key={v.id} value={v.id} data-testid={`option-right-v${v.version}`}>
                    {formatVersionLabel(v)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {leftVer && rightVer && (
          <div className="flex items-center gap-3 flex-wrap text-xs text-muted-foreground">
            <span>v{leftVer.version} ({leftVer.wordCount} words)</span>
            <span>→</span>
            <span>v{rightVer.version} ({rightVer.wordCount} words)</span>
            <Badge variant="outline" className="text-xs" data-testid="badge-word-count-diff">
              {wordCountDiff > 0 ? `+${wordCountDiff}` : wordCountDiff} words
            </Badge>
          </div>
        )}

        <div className="flex items-center gap-4 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="inline-block w-3 h-3 rounded-sm bg-green-100 dark:bg-green-900/40 border border-green-300 dark:border-green-700" />
            <span className="text-muted-foreground">Added</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="inline-block w-3 h-3 rounded-sm bg-red-100 dark:bg-red-900/40 border border-red-300 dark:border-red-700" />
            <span className="text-muted-foreground">Removed</span>
          </div>
        </div>

        <div className="border border-border rounded-md p-4 max-h-[500px] overflow-auto">
          <div
            className="prose prose-sm max-w-none text-sm leading-relaxed version-diff-content"
            dangerouslySetInnerHTML={{ __html: diffHtml }}
            data-testid="container-diff-output"
          />
        </div>

        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">Version History</p>
          <div className="space-y-1">
            {versions.map(v => (
              <div
                key={v.id}
                className={`flex items-center justify-between gap-2 text-xs p-2 rounded-md ${
                  v.id === leftVersion || v.id === rightVersion ? 'bg-muted/50' : ''
                }`}
                data-testid={`version-entry-${v.version}`}
              >
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant={v.isActive ? 'default' : 'outline'} className="text-[10px]">
                    v{v.version}
                  </Badge>
                  <span className="text-muted-foreground">
                    {v.versionType === "further_produced" || v.versionType === "ai_regenerated"
                      ? "Further version"
                      : v.versionType === "system_generated" || v.versionType === "ai_generated"
                        ? "Produced"
                        : "Manually Edited"}
                  </span>
                  {v.isActive && <Badge variant="outline" className="text-[10px]">Current</Badge>}
                </div>
                <div className="flex items-center gap-2 text-muted-foreground">
                  <span>{v.wordCount} words</span>
                  <span>{new Date(v.createdAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

interface Document {
  id: string;
  caseId: string;
  type: 'attendance_note' | 'meeting_notes' | 'summary' | 'transcript' | 'client_care_letter' | 'client_letter';
  content: string;
  version: number;
  createdAt: string;
  status: 'draft' | 'approved';
  approvedBy?: string | null;
  approvedAt?: string | null;
  approvalComment?: string | null;
  meetingSessionId?: string | null;
  verificationWarnings?: VerificationWarning[] | string[] | null;
  solicitorReasoningNote?: string | null;
  reasoningGapsReviewed?: boolean | null;
  reasoningGapsIdentified?: number | null;
  reasoningGapsFilled?: number | null;
  acknowledgedAt?: string | null;
  acknowledgedByEmail?: string | null;
}

function usesJustifiedLegalLayout(type: Document['type']): boolean {
  // Attendance notes stay left-aligned; client letters / summaries keep justify.
  return type === 'summary' || type === 'client_letter';
}

function usesAttendanceNoteLayout(type: Document['type']): boolean {
  return type === 'attendance_note' || type === 'meeting_notes';
}

function parseAttendanceHeaderFields(header: string): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const line of header.split('\n')) {
    const match = line.match(
      /^\s*(?:\*\*)?(File Ref|Reference|Advisor|Fee Earner|Client Name|CLIENT|Client|Date|Time Spent \(Units\)|Duration|Time|MATTER|Matter):(?:\*\*)?\s*(.+?)\s*(?: {2})?$/i,
    );
    if (!match) continue;
    const rawLabel = match[1];
    const value = match[2].replace(/\*\*/g, '').trim();
    if (!value) continue;

    let label = rawLabel;
    if (/^client(?:\s+name)?$/i.test(rawLabel) || rawLabel === 'CLIENT') {
      label = 'Client Name';
    } else if (/^matter$/i.test(rawLabel) || rawLabel === 'MATTER') {
      label = 'Matter';
    } else if (/^reference$/i.test(rawLabel)) {
      label = 'File Ref';
    } else if (/^fee\s+earner$/i.test(rawLabel)) {
      label = 'Advisor';
    }

    // Keep the first non-empty value for each normalized label
    if (!fields[label]) fields[label] = value;
  }
  return fields;
}

/**
 * Applies the current attendance-note house style to older Markdown documents
 * without requiring a database migration. The transformation is idempotent, so
 * edited content can safely pass through it on every render.
 */
function formatAttendanceNoteMarkdown(content: string, type: Document['type']): string {
  if (type !== 'attendance_note' && type !== 'meeting_notes') return content;

  const bodyIdx = findAttendanceMattersBodyIndex(content);
  const headerEnd = bodyIdx >= 0 ? bodyIdx : content.length;
  const rawHeader = content.slice(0, headerEnd);
  const rawBody = content.slice(headerEnd);

  // Older notes may lack a MATTERS DISCUSSED marker - still normalize section labels
  // across the full document so house style applies without re-production.
  if (bodyIdx < 0) {
    const fieldsPass = (() => {
      const fields = parseAttendanceHeaderFields(content);
      const fileRef = fields['File Ref'];
      const advisor = fields['Advisor'];
      const clientName = fields['Client Name'];
      const date = fields['Date'];
      const units = fields['Time Spent (Units)'];
      const duration = fields['Duration'];
      if (!(fileRef || advisor || clientName || date || units || duration)) {
        return content.replace(
          /^(\s*)(?:\*\*)?(File Ref|Date|Time|Duration|Time Spent \(Units\)|Advisor|Client Name):(?:\*\*)?\s*(.*?)(?: {2})?$/gm,
          (_match, indent: string, label: string, value: string) =>
            `${indent}**${label}:** ${value.trimEnd()}  `,
        );
      }
      const group1 = [
        fileRef ? `**File Ref:** ${fileRef}` : null,
        advisor ? `**Advisor:** ${advisor}` : null,
      ].filter(Boolean).join('  \n');
      const group2 = [
        clientName ? `**Client Name:** ${clientName}` : null,
        date ? `**Date:** ${date}` : null,
      ].filter(Boolean).join('  \n');
      const group3 = [
        units ? `**Time Spent (Units):** ${units}` : null,
        duration ? `**Duration:** ${duration}` : null,
      ].filter(Boolean).join('  \n');
      const derivationBodyStart = content.search(
        /^\s*(?:\*\*)?(?:What was discussed:|Advice given:|Key points advised:)/im,
      );
      const bodyStart =
        derivationBodyStart >= 0
          ? derivationBodyStart
          : findLegacyAttendanceBodyStart(content);
      if (bodyStart < 0) {
        return normalizeAttendanceSectionLabels(content);
      }
      const remainder = content.slice(bodyStart);
      return `**ATTENDANCE NOTE**\n\n${[group1, group2, group3].filter(Boolean).join('\n\n')}\n\n${remainder}`;
    })();
    return normalizeAttendanceSectionLabels(fieldsPass);
  }

  const fields = parseAttendanceHeaderFields(rawHeader);
  const fileRef = fields['File Ref'];
  const advisor = fields['Advisor'];
  const clientName = fields['Client Name'];
  const date = fields['Date'];
  const units = fields['Time Spent (Units)'];
  const duration = fields['Duration'];

  // Rebuild header only when we recognised at least one metadata field
  let header = rawHeader;
  if (fileRef || advisor || clientName || date || units || duration) {
    const group1 = [
      fileRef ? `**File Ref:** ${fileRef}` : null,
      advisor ? `**Advisor:** ${advisor}` : null,
    ].filter(Boolean).join('  \n');
    const group2 = [
      clientName ? `**Client Name:** ${clientName}` : null,
      date ? `**Date:** ${date}` : null,
    ].filter(Boolean).join('  \n');
    const group3 = [
      units ? `**Time Spent (Units):** ${units}` : null,
      duration ? `**Duration:** ${duration}` : null,
    ].filter(Boolean).join('  \n');

    header = `**ATTENDANCE NOTE**\n\n${[group1, group2, group3].filter(Boolean).join('\n\n')}\n\n`;
  } else {
    header = rawHeader.replace(
      /^(\s*)(?:\*\*)?(File Ref|Date|Time|Duration|Time Spent \(Units\)|Advisor|Client Name):(?:\*\*)?\s*(.*?)(?: {2})?$/gm,
      (_match, indent: string, label: string, value: string) =>
        `${indent}**${label}:** ${value.trimEnd()}  `,
    );
  }

  return header + normalizeAttendanceSectionLabels(rawBody);
}

/** Tab review indicator: red = not started, amber = in progress, green = approved. */
type DocumentReviewStatus = 'unreviewed' | 'in_review' | 'reviewed';

function getDocumentReviewStatus(
  document: Document | undefined,
  opts: { isEditing?: boolean; isGapPanelOpen?: boolean } = {},
): DocumentReviewStatus | null {
  if (!document) return null;
  if (document.status === 'approved') return 'reviewed';
  const hasStartedReview =
    !!opts.isEditing ||
    !!opts.isGapPanelOpen ||
    (document.version ?? 1) > 1 ||
    (document.reasoningGapsFilled ?? 0) > 0;
  return hasStartedReview ? 'in_review' : 'unreviewed';
}

const REVIEW_STATUS_META: Record<
  DocumentReviewStatus,
  { label: string; className: string }
> = {
  unreviewed: {
    label: 'Awaiting review',
    className: 'bg-red-500',
  },
  in_review: {
    label: 'Review in progress',
    className: 'bg-amber-500',
  },
  reviewed: {
    label: 'Reviewed and approved',
    className: 'bg-green-500',
  },
};

function ReviewStatusDot({
  status,
  testId,
}: {
  status: DocumentReviewStatus | null;
  testId: string;
}) {
  if (!status) return null;
  const meta = REVIEW_STATUS_META[status];
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={cn(
            'inline-block h-2 w-2 shrink-0 rounded-full',
            meta.className,
          )}
          aria-label={meta.label}
          data-testid={testId}
          data-review-status={status}
        />
      </TooltipTrigger>
      <TooltipContent side="bottom">{meta.label}</TooltipContent>
    </Tooltip>
  );
}

interface SessionInfo {
  id: string;
  sessionTitle: string | null;
  recordingType: string;
  startedAt?: string | null;
  status?: string;
  durationSeconds?: number | null;
}

interface DocumentViewerProps {
  caseId: string;
  documents: Document[];
  transcript?: string;
  transcriptUtterances?: SpeakerUtterance[];
  speakerCount?: number;
  transcriptRedactions?: Redaction[];
  /** external_upload = pasted/file transcript; audio_transcription = AssemblyAI */
  transcriptOrigin?: "external_upload" | "audio_transcription";
  transcriptOriginalFilename?: string | null;
  textNotes?: string;
  status: string;
  caseTitle: string;
  clientName: string;
  /** When not client, Client Letter / Care Letter tabs are hidden. */
  matterKind?: string | null;
  matterReference?: string;
  createdAt: string;
  onTranscriptTimestampClick?: (timestampMs: number) => void;
  initialTab?: 'attendance' | 'summary' | 'transcript' | 'handwritten';
  initialTimestamp?: number;
  sessions?: SessionInfo[];
  focusSessionId?: string | null;
  /** Starts processing one session (shown when the session on screen has no documents). */
  onProcessSession?: (sessionId: string) => void;
  processSessionPending?: boolean;
  hasAmlFlag?: boolean;
  litigationHold?: boolean;
  /** Opens time recording from the post-adoption done state. */
  onLogTime?: () => void;
  /** Linked client id - used to resolve/save email for care-letter acknowledgement. */
  clientId?: string | null;
  /** enquiry matters open the correction with instructions not yet taken. */
  instructionStatus?: string | null;
}

/**
 * TipTap markdown (html:false) turns HTML comments into escaped text entities.
 * We also round-trip markers as {{RGAP:...}} tokens while editing so they survive
 * getMarkdown() without being lost or rendered as raw comment litter.
 */
const REASONING_GAP_MARKER_RE =
  /<!--\s*REASONING_GAP:\s*(.+?)\s*-->|&lt;!--\s*REASONING_GAP:\s*(.+?)\s*--&gt;|\{\{RGAP:((?:\\.|[^}])+)\}\}/g;

function encodeGapLabel(label: string): string {
  return label.replace(/\\/g, "\\\\").replace(/\}/g, "\\}");
}

function decodeGapLabel(encoded: string): string {
  return encoded.replace(/\\\}/g, "}").replace(/\\\\/g, "\\").trim();
}

function parseReasoningGaps(content: string | null | undefined): string[] {
  if (!content) return [];
  const gaps: string[] = [];
  const regex = new RegExp(REASONING_GAP_MARKER_RE.source, "g");
  let match;
  while ((match = regex.exec(content)) !== null) {
    const label = (match[1] ?? match[2] ?? decodeGapLabel(match[3] ?? "")).trim();
    if (label) gaps.push(label);
  }
  return gaps;
}

/** Canonicalise escaped / token markers back to HTML comments for storage. */
function normalizeReasoningGapMarkers(content: string): string {
  return content
    .replace(/&lt;!--\s*REASONING_GAP:\s*(.+?)\s*--&gt;/g, (_m, label: string) =>
      `<!-- REASONING_GAP: ${String(label).trim()} -->`,
    )
    .replace(/\{\{RGAP:((?:\\.|[^}])+)\}\}/g, (_m, encoded: string) =>
      `<!-- REASONING_GAP: ${decodeGapLabel(encoded)} -->`,
    );
}

/** Convert stored HTML comments to TipTap-safe tokens for editing. */
function toEditorContent(content: string): string {
  return normalizeReasoningGapMarkers(stripGapEvidenceComments(content)).replace(
    /<!--\s*REASONING_GAP:\s*(.+?)\s*-->/g,
    (_m, label: string) => `{{RGAP:${encodeGapLabel(String(label).trim())}}}`,
  );
}

/** Convert a locked gap chip saved as HTML back into the stored marker. */
function gapSpanToMarker(content: string): string {
  return content.replace(/<span\b[^>]*data-reasoning-gap-token=["']true["'][^>]*>[\s\S]*?<\/span>/gi, (span) => {
    const match = span.match(/data-gap-label=["']([^"']*)["']/i);
    if (!match) return "";
    try {
      return `<!-- REASONING_GAP: ${decodeURIComponent(match[1])} -->`;
    } catch {
      return "";
    }
  });
}

/** Convert editor tokens / escaped litter back to canonical HTML comments. */
function fromEditorContent(content: string): string {
  return normalizeReasoningGapMarkers(gapSpanToMarker(content));
}

function resolveGapContent(activeContent: string | undefined, versions: DocumentVersion[]): string {
  if (!activeContent) return "";
  if (parseReasoningGaps(activeContent).length > 0) return activeContent;
  const prior = [...versions]
    .sort((a, b) => a.version - b.version)
    .find((v) => parseReasoningGaps(v.content).length > 0);
  return prior?.content ?? activeContent;
}

/** Re-seat markers from a prior version when the active note lost them. */
function injectMissingGapMarkers(target: string, source: string): string {
  if (parseReasoningGaps(target).length > 0) return normalizeReasoningGapMarkers(target);
  const gaps = parseReasoningGaps(source);
  if (gaps.length === 0) return target;

  let result = target;
  for (const gap of gaps) {
    if (parseReasoningGaps(result).some((g) => g === gap)) continue;
    const section = gap.split(":")[0]?.trim() || gap;
    const marker = `<!-- REASONING_GAP: ${gap} -->`;
    const lower = result.toLowerCase();
    const sectionIdx = lower.indexOf(section.toLowerCase());
    if (sectionIdx >= 0) {
      const afterSection = result.slice(sectionIdx);
      const reasoningMatch = afterSection.match(/Reasoning behind advice and decisions:\s*/i);
      if (reasoningMatch && reasoningMatch.index != null) {
        const insertAt = sectionIdx + reasoningMatch.index + reasoningMatch[0].length;
        result = `${result.slice(0, insertAt)}\n${marker}\n${result.slice(insertAt)}`;
        continue;
      }
    }
    result = result.replace(/\s*$/, `\n\n${marker}\n`);
  }
  return result;
}

/** Split "SECTION: detail" gap labels into a short heading + optional detail. */
function splitGapLabel(sectionName: string): { section: string; detail: string } {
  const colonIdx = sectionName.indexOf(":");
  if (colonIdx === -1) return { section: sectionName.trim(), detail: "" };
  return {
    section: sectionName.slice(0, colonIdx).trim(),
    detail: sectionName.slice(colonIdx + 1).trim(),
  };
}

/** Clamp long gap detail copy with an inline see-more control. */
function ExpandableGapDetail({
  text,
  testId,
  section,
  gapIndex,
}: {
  text: string;
  testId: string;
  section?: string;
  gapIndex?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const [display, setDisplay] = useState(() => stripReasoningPrefix(text) || text);

  // Prefer the enriched quote written onto the in-note chip (from Advice given).
  useEffect(() => {
    if (gapIndex == null) return;
    const sync = () => {
      const chip = document.querySelector(
        `[data-reasoning-gap-index="${gapIndex}"]`,
      ) as HTMLElement | null;
      const enriched = chip?.getAttribute("data-gap-citation")?.trim();
      if (enriched && !isWeakGapCitation(enriched)) {
        setDisplay(enriched);
      }
    };
    sync();
    const t1 = window.setTimeout(sync, 200);
    const t2 = window.setTimeout(sync, 600);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [gapIndex, text]);

  const needsToggle = display.length > 90;

  return (
    <div className="space-y-0.5">
      <button
        type="button"
        onClick={() => scrollToGapCitation(display, section, gapIndex)}
        className={cn(
          "text-left text-[11px] text-amber-800 dark:text-amber-300 leading-snug underline underline-offset-2 decoration-amber-500/50 hover:decoration-amber-700 w-full",
          !expanded && needsToggle && "line-clamp-2",
        )}
        title="Jump to this advice in the note"
        data-testid={testId}
      >
        “{display}”
      </button>
      {needsToggle && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300 hover:underline"
          data-testid={`${testId}-toggle`}
        >
          {expanded ? (
            <>
              See less
              <ChevronUp className="w-3 h-3" />
            </>
          ) : (
            <>
              See more
              <ChevronDown className="w-3 h-3" />
            </>
          )}
        </button>
      )}
    </div>
  );
}

function isOffscreenOrHidden(el: Element): boolean {
  if (el.closest('[aria-hidden="true"]') || el.closest("[data-page-view-measure]")) return true;
  const htmlEl = el as HTMLElement;
  const style = window.getComputedStyle(htmlEl);
  if (style.visibility === "hidden" || style.display === "none") return true;
  // PageView keeps a fixed measure editor at top/left ≈ -9999
  if (style.position === "fixed") {
    const top = parseFloat(style.top) || 0;
    const left = parseFloat(style.left) || 0;
    if (top < -500 || left < -500) return true;
  }
  return false;
}

/**
 * Find the tightest visible block that contains `text`.
 * Uses element textContent (not individual text nodes) so split formatting still matches.
 */
function findElementContainingText(root: ParentNode, text: string): HTMLElement | null {
  if (!text) return null;
  const needle = text.trim().toLowerCase();
  if (!needle) return null;

  const scope = root instanceof Element ? root : null;
  if (!scope || isOffscreenOrHidden(scope)) return null;

  const blocks = Array.from(
    scope.querySelectorAll("h1, h2, h3, h4, h5, p, li, td, th, blockquote"),
  ) as HTMLElement[];
  // Include the scope itself when it is already a note block (common for li/p matches)
  if (/^(H1|H2|H3|H4|H5|P|LI|TD|TH|BLOCKQUOTE)$/i.test(scope.tagName)) {
    blocks.unshift(scope as HTMLElement);
  }

  let best: HTMLElement | null = null;
  let bestLen = Infinity;
  for (const block of blocks) {
    if (isOffscreenOrHidden(block)) continue;
    if (block.closest("[data-testid^='panel-gap-review']")) continue;
    const content = block.textContent?.toLowerCase() ?? "";
    if (!content.includes(needle)) continue;
    if (content.length < bestLen) {
      best = block;
      bestLen = content.length;
    }
  }
  return best;
}

function getVisibleNoteRoots(): Element[] {
  return Array.from(
    document.querySelectorAll(
      "[data-page-view-visible], [data-testid='attendance-note-card'] .ProseMirror, [data-testid='summary-note-card'] .ProseMirror",
    ),
  ).filter((root) => !isOffscreenOrHidden(root));
}

function getNoteBodyRoots(cardTestId: "attendance-note-card" | "summary-note-card"): Element[] {
  return Array.from(
    document.querySelectorAll(
      `[data-testid='${cardTestId}'] [data-page-view-visible], [data-testid='${cardTestId}'] .ProseMirror`,
    ),
  ).filter((root) => !isOffscreenOrHidden(root));
}

const NOTE_QUOTE_SKIP =
  "[data-testid^='panel-verification'], [data-testid^='panel-gap-review'], [data-page-view-measure], [data-testid='selection-correction']";

function escapeQuotePattern(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findQuoteRange(root: Element, quote: string): Range | null {
  const needle = quote.trim();
  if (needle.length < 12) return null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || parent.closest(NOTE_QUOTE_SKIP)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const parts: Array<{ node: Text; start: number }> = [];
  let combined = "";
  let current: Node | null;
  while ((current = walker.nextNode())) {
    const text = current.textContent ?? "";
    if (!text) continue;
    parts.push({ node: current as Text, start: combined.length });
    combined += text;
  }
  if (!combined) return null;
  const pattern = escapeQuotePattern(needle).replace(/\s+/g, "\\s+");
  const match = new RegExp(pattern, "i").exec(combined);
  if (!match) return null;
  const locate = (index: number) => {
    for (let i = parts.length - 1; i >= 0; i--) {
      const part = parts[i];
      if (index >= part.start) {
        return { node: part.node, offset: Math.min(part.node.length, index - part.start) };
      }
    }
    return null;
  };
  const start = locate(match.index);
  const end = locate(match.index + match[0].length);
  if (!start || !end) return null;
  const range = document.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);
  return range;
}

function findQuoteRangeInRoots(roots: Element[], quote: string): Range | null {
  const trimmed = quote.trim().replace(/^["“]|["”]$/g, "");
  const candidates = [quote.trim(), trimmed].filter(
    (candidate, index, all) => candidate.length >= 12 && all.indexOf(candidate) === index,
  );
  for (const candidate of candidates) {
    for (const root of roots) {
      const range = findQuoteRange(root, candidate);
      if (range) return range;
    }
  }
  return null;
}

let quoteHighlightCleanup: (() => void) | null = null;
let readableSettleGeneration = 0;

function clearNoteQuoteHighlight() {
  quoteHighlightCleanup?.();
  quoteHighlightCleanup = null;
}

/** Viewport band where note text can be read, below the sticky Documents chrome. */
function readableNoteBand(): { top: number; bottom: number } {
  const chrome = document.querySelector("[data-doc-sticky-chrome]");
  let top = 88;
  if (chrome instanceof HTMLElement) {
    const scroller = findScrollableAncestors(chrome)[0];
    const scrollerTop = scroller ? scroller.getBoundingClientRect().top : 0;
    const chromeHeight = chrome.getBoundingClientRect().height;
    const pinned = getComputedStyle(chrome).position === "sticky";
    top = scrollerTop + (pinned ? (chromeHeight > 40 ? chromeHeight : 168) : 0) + 16;
  }
  const mobileNav = window.matchMedia("(max-width: 1023px)").matches ? 76 : 20;
  return { top, bottom: Math.max(top + 96, window.innerHeight - mobileNav) };
}

/** How far to scroll so the quote sits just under the sticky chrome, with the line above it still readable. */
function scrollDeltaForRect(rect: DOMRect, band: { top: number; bottom: number }): number {
  if (rect.height < 1) return 0;
  const fullyVisible = rect.top >= band.top - 1 && rect.bottom <= band.bottom + 1;
  if (fullyVisible) return 0;
  const room = band.bottom - band.top;
  if (rect.height >= room - 8) return rect.top - band.top;
  const desiredTop = Math.min(band.top + 36, band.bottom - rect.height - 8);
  return rect.top - Math.max(band.top, desiredTop);
}

function applyScrollDelta(
  ancestors: HTMLElement[],
  delta: number,
  behavior: ScrollBehavior,
) {
  if (Math.abs(delta) < 2) return;
  let remaining = delta;
  for (const parent of ancestors) {
    if (Math.abs(remaining) < 1) break;
    const maxDown = parent.scrollHeight - parent.clientHeight - parent.scrollTop;
    const applied = remaining > 0
      ? Math.min(remaining, Math.max(0, maxDown))
      : Math.max(remaining, -parent.scrollTop);
    if (Math.abs(applied) < 1) continue;
    parent.scrollBy({ top: applied, behavior });
    remaining -= applied;
  }
}

function scheduleReadableSettle(anchor: HTMLElement, measure: () => DOMRect | null) {
  const generation = ++readableSettleGeneration;
  window.setTimeout(() => {
    if (generation !== readableSettleGeneration) return;
    const rect = measure();
    if (!rect || rect.height < 1) return;
    const delta = scrollDeltaForRect(rect, readableNoteBand());
    if (Math.abs(delta) < 8) return;
    applyScrollDelta(findScrollableAncestors(anchor), delta, "auto");
  }, 800);
}

function scrollRectIntoReadableBand(
  anchor: HTMLElement,
  rect: DOMRect,
  remeasure?: () => DOMRect | null,
) {
  const ancestors = findScrollableAncestors(anchor);
  if (ancestors.length === 0) {
    anchor.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  if (rect.height < 1 && rect.width < 1) {
    anchor.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  const delta = scrollDeltaForRect(rect, readableNoteBand());
  applyScrollDelta(ancestors, delta, "smooth");
  if (Math.abs(delta) >= 2) {
    scheduleReadableSettle(anchor, remeasure ?? (() => anchor.getBoundingClientRect()));
  }
}

function paintNoteQuoteHighlight(range: Range) {
  clearNoteQuoteHighlight();
  const layer = document.createElement("div");
  layer.id = "note-quote-highlight";
  layer.setAttribute("data-testid", "note-quote-highlight");
  // Below the sticky Documents chrome (z-40) so boxes never sit on the tab bar.
  layer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:30;";

  const draw = () => {
    layer.replaceChildren();
    const band = readableNoteBand();
    const rects = Array.from(range.getClientRects()).filter((rect) => rect.width > 2 && rect.height > 2);
    for (const rect of rects) {
      const top = Math.max(rect.top, band.top);
      const bottom = Math.min(rect.bottom, band.bottom);
      if (bottom - top < 8 || rect.width < 4) continue;
      const boxTop = Math.max(band.top, top - 2);
      const boxBottom = Math.min(band.bottom, bottom + 2);
      const box = document.createElement("div");
      box.style.cssText = [
        "position:fixed",
        `left:${rect.left - 4}px`,
        `top:${boxTop}px`,
        `width:${rect.width + 8}px`,
        `height:${boxBottom - boxTop}px`,
        "border:2px solid rgba(217,119,6,0.95)",
        "background:rgba(251,191,36,0.22)",
        "border-radius:4px",
        "box-shadow:0 0 0 3px rgba(251,191,36,0.18)",
      ].join(";");
      layer.appendChild(box);
    }
  };

  draw();
  document.body.appendChild(layer);
  const onMove = () => draw();
  window.addEventListener("scroll", onMove, true);
  window.addEventListener("resize", onMove);
  const timer = window.setTimeout(finish, 3200);
  function finish() {
    window.clearTimeout(timer);
    window.removeEventListener("scroll", onMove, true);
    window.removeEventListener("resize", onMove);
    layer.remove();
    if (quoteHighlightCleanup === finish) quoteHighlightCleanup = null;
  }
  quoteHighlightCleanup = finish;
}

function scrollRangeIntoView(range: Range) {
  const node = range.startContainer;
  const el = node instanceof Element ? node : node.parentElement;
  if (!el) return;
  scrollRectIntoReadableBand(el, range.getBoundingClientRect(), () => {
    const rect = range.getBoundingClientRect();
    return rect.width > 1 || rect.height > 1 ? rect : null;
  });
}

function revealQuoteInNote(quote: string, roots: Element[]): boolean {
  const range = findQuoteRangeInRoots(roots, quote);
  if (!range) return false;
  scrollRangeIntoView(range);
  paintNoteQuoteHighlight(range);
  return true;
}

/** Jump to Advice given wording for this gap - scoped to its numbered section. */
function scrollToGapCitation(citation: string, section?: string, gapIndex?: number) {
  const roots = getVisibleNoteRoots();
  const blocks = collectNoteBodyBlocks(roots);

  let anchor: HTMLElement | null = null;
  if (gapIndex != null) {
    for (const root of roots) {
      anchor = findReasoningGapAnchor(root, gapIndex);
      if (anchor) break;
    }
  }

  // Prefer any quote already enriched onto the chip from Advice given
  let cite = citation.trim();
  if (anchor) {
    const fromChip = anchor.getAttribute("data-gap-citation")?.trim();
    if (fromChip) cite = fromChip;
  }

  const sectionBlocks = getSectionBlocksForGap(blocks, {
    gapIndex,
    section,
    anchor,
  });

  const match = findBestAdviceMatchInSection(sectionBlocks, cite);
  if (match) {
    const quoteNeedle = (match.quote || cite).replace(/…$/, "").trim();
    if (quoteNeedle.length >= 12 && revealQuoteInNote(quoteNeedle, [match.element])) return;
    highlightAndScrollToElement(match.element);
    return;
  }

  // Last resort: reasoning marker location (never a bare heading-only fallback)
  if (anchor) {
    const block =
      (anchor.closest("p, li, h1, h2, h3, h4, h5, blockquote") as HTMLElement | null) ??
      anchor;
    const range = document.createRange();
    range.selectNodeContents(block);
    scrollRangeIntoView(range);
    paintNoteQuoteHighlight(range);
  }
}

function findScrollableAncestors(el: HTMLElement): HTMLElement[] {
  const ancestors: HTMLElement[] = [];
  let node: HTMLElement | null = el.parentElement;
  while (node && node !== document.body) {
    const style = window.getComputedStyle(node);
    const overflowY = style.overflowY;
    const canScroll =
      (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") &&
      node.scrollHeight > node.clientHeight + 4;
    if (canScroll) ancestors.push(node);
    node = node.parentElement;
  }
  return ancestors;
}

function highlightAndScrollToElement(target: HTMLElement) {
  // One viewport delta, shared across nested scrollers, so the citation clears
  // the sticky Documents chrome instead of stopping underneath the tabs.
  scrollRectIntoReadableBand(target, target.getBoundingClientRect());

  // Briefly emphasise the marker chip inside the block, if present.
  const chip = target.querySelector?.("[data-reasoning-gap-index]") as HTMLElement | null;
  const pulseClasses = ["ring-2", "ring-amber-500", "ring-offset-1", "dark:ring-offset-background"];
  chip?.classList.add(...pulseClasses);

  target.classList.add(
    "ring-2",
    "ring-amber-500",
    "ring-offset-2",
    "dark:ring-offset-background",
    "bg-amber-50",
    "dark:bg-amber-950/40",
    "rounded-sm",
    "transition-shadow",
    "duration-300",
  );
  window.setTimeout(() => {
    target.classList.remove(
      "ring-2",
      "ring-amber-500",
      "ring-offset-2",
      "dark:ring-offset-background",
      "bg-amber-50",
      "dark:bg-amber-950/40",
      "rounded-sm",
      "transition-shadow",
      "duration-300",
    );
    chip?.classList.remove(...pulseClasses);
  }, 2200);
}

function scrollToReasoningGap(sectionName: string, gapIndex?: number) {
  // Jump to the advice point this gap refers to - not the REASONING_GAP marker
  // (markers often sit under "Reasoning behind advice", which feels like the wrong place).
  const { section, detail } = splitGapLabel(sectionName);
  const citation = stripReasoningPrefix(detail) || section || sectionName;
  scrollToGapCitation(citation, section || undefined, gapIndex);
}

/**
 * Showroom-only: jump straight to the flagged chip, bypassing the advice-sentence matcher
 * (which can match the chip's own rendered text as "the advice") and the shared scroll-delta
 * helper (which can compute a zero delta while PageView's pagination is mid-remeasure).
 * Re-applied a few times: the tour's own spotlight re-centers its target button every
 * 300ms via scrollIntoView, which can fight the first attempt and scroll back up.
 */
function scrollToReasoningGapChip(gapIndex: number) {
  const pulseClasses = ["ring-2", "ring-amber-500", "ring-offset-1", "dark:ring-offset-background"];
  const apply = () => {
    for (const root of getVisibleNoteRoots()) {
      const chip = findReasoningGapAnchor(root, gapIndex);
      if (chip) {
        chip.scrollIntoView({ behavior: "smooth", block: "center" });
        chip.classList.add(...pulseClasses);
        window.setTimeout(() => chip.classList.remove(...pulseClasses), 1500);
        return;
      }
    }
  };
  apply();
  window.setTimeout(apply, 500);
  window.setTimeout(apply, 1100);
}

function scrollToDocumentQuote(quote: string, cardTestId: "attendance-note-card" | "summary-note-card") {
  const trimmed = quote.trim();
  if (!trimmed) return false;
  return revealQuoteInNote(trimmed, getNoteBodyRoots(cardTestId));
}

function scrollToTranscriptQuote(quote: string) {
  const trimmed = quote.trim();
  if (!trimmed) return false;

  const roots = Array.from(
    document.querySelectorAll(
      "[data-testid='container-diarized-transcript'], [data-testid='text-transcript-fallback'], [data-testid='tab-content-transcript']",
    ),
  ).filter((root) => !isOffscreenOrHidden(root));

  // Fallback: any visible transcript-like container under the transcript tab
  if (roots.length === 0) {
    const tab = document.querySelector('[data-state="active"][data-orientation="horizontal"]')?.parentElement;
    void tab;
    const fallback = document.querySelector('[role="tabpanel"][data-state="active"]');
    if (fallback && !isOffscreenOrHidden(fallback)) roots.push(fallback);
  }

  const candidates = [
    trimmed,
    trimmed.replace(/^["“]|["”]$/g, ""),
    trimmed.slice(0, Math.min(trimmed.length, 80)),
    trimmed.slice(0, Math.min(trimmed.length, 40)),
  ].filter((c, i, arr) => c && c.length >= 8 && arr.indexOf(c) === i);

  let el: HTMLElement | null = null;
  for (const candidate of candidates) {
    for (const root of roots) {
      el = findElementContainingText(root, candidate);
      if (el) break;
    }
    if (el) break;
  }
  if (!el) return false;

  const target = el.closest("p, li, div, span") as HTMLElement | null ?? el;
  highlightAndScrollToElement(target);
  return true;
}

function formatGapPeekTimestamp(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
}

function GapTranscriptPeek({
  evidence,
  utterances,
  testIdPrefix,
  gapIndex,
  onSeekTimestamp,
  onClose,
}: {
  evidence: GapTranscriptEvidence | null;
  utterances: GapTranscriptUtterance[];
  testIdPrefix: string;
  gapIndex: number;
  onSeekTimestamp?: (timestampMs: number) => void;
  onClose: () => void;
}) {
  if (!evidence) {
    return (
      <div
        className="rounded-md border border-dashed border-border bg-background/80 px-2.5 py-2 space-y-1.5"
        data-testid={`gap-transcript-peek-empty-${testIdPrefix}-${gapIndex}`}
      >
        <div className="flex items-start justify-between gap-2">
          <p className="text-[11px] text-muted-foreground leading-snug">
            No clear match in the transcript - this may not have been said, or the wording differs from the note.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 text-muted-foreground hover:text-foreground"
            aria-label="Close transcript peek"
            data-testid={`button-close-gap-peek-${testIdPrefix}-${gapIndex}`}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  const slice = utterances.slice(evidence.contextStart, evidence.contextEnd + 1);
  const canSeek = evidence.startMs != null && typeof onSeekTimestamp === "function";

  return (
    <div
      className="rounded-md border border-amber-200/80 dark:border-amber-800/60 bg-amber-50/40 dark:bg-amber-950/20 overflow-hidden"
      data-testid={`gap-transcript-peek-${testIdPrefix}-${gapIndex}`}
    >
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 border-b border-amber-200/60 dark:border-amber-800/40">
        <div className="flex items-center gap-1.5 min-w-0">
          <Quote className="w-3 h-3 text-amber-700 dark:text-amber-400 shrink-0" />
          <span className="text-[10px] font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300 truncate">
            What was said
          </span>
          {evidence.startMs != null && (
            <span className="text-[10px] text-muted-foreground tabular-nums shrink-0">
              {formatGapPeekTimestamp(evidence.startMs)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          {canSeek && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-6 px-1.5 text-[10px] gap-1"
              onClick={() => onSeekTimestamp!(evidence.startMs!)}
              data-testid={`button-gap-peek-play-${testIdPrefix}-${gapIndex}`}
            >
              <Play className="w-3 h-3" />
              Play
            </Button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-muted-foreground hover:text-foreground"
            aria-label="Close transcript peek"
            data-testid={`button-close-gap-peek-${testIdPrefix}-${gapIndex}`}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      <div className="max-h-44 overflow-y-auto px-2.5 py-2 space-y-2">
        {slice.map((utt, i) => {
          const absoluteIndex = evidence.contextStart + i;
          const isMatch = absoluteIndex === evidence.utteranceIndex;
          return (
            <div
              key={`${absoluteIndex}-${utt.start}`}
              className={cn(
                "text-[11px] leading-snug rounded px-1.5 py-1",
                isMatch && "bg-amber-100/80 dark:bg-amber-900/40 ring-1 ring-amber-300/70 dark:ring-amber-700/50",
              )}
              data-testid={`gap-peek-utterance-${testIdPrefix}-${gapIndex}-${absoluteIndex}`}
            >
              {utt.speaker ? (
                <span className="font-semibold text-foreground/80 mr-1">{utt.speaker}:</span>
              ) : null}
              <span className="text-foreground/90">{utt.text}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

type GapAssist = {
  sourceLabel?: string;
  refused?: boolean;
  pendingText?: string;
  pendingSourceLabel?: string;
  suggestionText?: string;
};

function GapReviewPanel({
  documentId,
  gaps,
  gapInputs,
  onGapInputChange,
  onClose,
  onSave,
  isSaving,
  canSuggest,
  suggestingIndex,
  assists,
  onSuggest,
  onUsePending,
  onKeepTyped,
  hasAmlFlag,
  amlAcknowledged,
  onAmlChange,
  testIdPrefix,
  emptyHint,
  utterances,
  storedEvidence,
  onSeekTimestamp,
}: {
  documentId: string;
  gaps: string[];
  gapInputs: Record<string, string>;
  onGapInputChange: (idx: string, value: string) => void;
  onClose: () => void;
  onSave: () => void;
  isSaving: boolean;
  canSuggest?: boolean;
  suggestingIndex: number | null;
  assists: Record<string, GapAssist>;
  onSuggest: (index: number) => void;
  onUsePending: (index: number) => void;
  onKeepTyped: (index: number) => void;
  hasAmlFlag?: boolean;
  amlAcknowledged: boolean;
  onAmlChange: (checked: boolean) => void;
  testIdPrefix: "attendance" | "summary";
  emptyHint: string;
  utterances?: GapTranscriptUtterance[] | null;
  storedEvidence?: Array<GapTranscriptEvidence | null>;
  onSeekTimestamp?: (timestampMs: number) => void;
}) {
  const [openPeekIndex, setOpenPeekIndex] = useState<number | null>(null);
  const hasTranscript = (utterances?.length ?? 0) > 0;
  const peekOpen = openPeekIndex != null;

  return (
    <Card
      className={cn(
        "w-full flex-shrink-0 lg:sticky lg:self-start flex flex-col overflow-hidden z-20 transition-[width]",
        peekOpen ? "lg:w-[26rem]" : "lg:w-80",
      )}
      style={{
        // Stick within <main>'s scrollport, below the Documents sticky chrome
        top: "var(--doc-header-height, 5rem)",
        // Cap to the visible main area (app shell ~4rem + docs header)
        maxHeight: "calc(100dvh - 4rem - var(--doc-header-height, 5rem) - 1rem)",
      }}
      data-testid={`panel-gap-review-${testIdPrefix}`}
    >
      {/* Sticky chrome: title + close stay visible while the gap list scrolls */}
      <div className="shrink-0 border-b border-border bg-card px-4 pt-4 pb-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
            <h3 className="text-sm font-semibold truncate">Reasoning Gaps</h3>
            {gaps.length > 0 && (
              <Badge variant="outline" className="text-[10px] shrink-0 no-default-hover-elevate no-default-active-elevate">
                {gaps.length}
              </Badge>
            )}
          </div>
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8 shrink-0"
            onClick={onClose}
            data-testid={`button-close-gap-panel-${testIdPrefix}`}
          >
            <X className="w-4 h-4" />
          </Button>
        </div>
        <p className="text-[11px] text-muted-foreground mt-1.5 leading-snug">
          {hasTranscript
            ? "Check what was said, then add your reasoning. Stay on this panel - you do not need to leave the note."
            : "Tap a section to jump in the note. Add reasoning below each gap."}
        </p>
        {hasAmlFlag && (
          <div
            className="mt-2 p-2 bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 rounded-md"
            data-testid={`banner-aml-gap-${testIdPrefix}`}
          >
            <p className="text-[11px] text-amber-700 dark:text-amber-400 font-medium leading-snug">
              AML risk flag - document an AML decision record before saving.
            </p>
          </div>
        )}
      </div>

      <div className="overflow-y-auto flex-1 min-h-0 px-4 py-3 space-y-3">
        {gaps.length === 0 ? (
          <p className="text-xs text-muted-foreground" data-testid={`text-no-gaps-${testIdPrefix}`}>
            {emptyHint}
          </p>
        ) : (
          gaps.map((sectionName, idx) => {
            const { section, detail } = splitGapLabel(sectionName);
            const peekIsOpen = openPeekIndex === idx;
            const resolvedEvidence = evidenceForGap(
              storedEvidence?.[idx],
              sectionName,
              utterances,
            );
            return (
              <div
                key={`${documentId}-gap-${idx}`}
                className={cn(
                  "rounded-lg border bg-muted/20 p-3 space-y-2",
                  peekIsOpen ? "border-amber-300 dark:border-amber-700" : "border-border/80",
                )}
                data-testid={`gap-item-${testIdPrefix}-${idx}`}
              >
                <div className="flex items-start gap-2">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-100 text-[10px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                    {idx + 1}
                  </span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <button
                      type="button"
                      onClick={() => scrollToReasoningGap(sectionName, idx)}
                      className="text-left text-xs font-semibold text-foreground hover:text-amber-800 dark:hover:text-amber-300 underline-offset-2 hover:underline w-full leading-snug"
                      title={`Show in note: ${section}`}
                      data-testid={`button-gap-heading-${testIdPrefix}-${idx}`}
                    >
                      {section}
                    </button>
                    {detail ? (
                      <ExpandableGapDetail
                        text={detail}
                        section={section}
                        gapIndex={idx}
                        testId={`text-gap-detail-${testIdPrefix}-${idx}`}
                      />
                    ) : null}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => scrollToReasoningGap(sectionName, idx)}
                        className="text-[10px] text-muted-foreground hover:text-foreground underline-offset-2 hover:underline"
                        data-testid={`button-gap-show-in-note-${testIdPrefix}-${idx}`}
                      >
                        Show in note
                      </button>
                      {hasTranscript && (
                        <>
                          <span className="text-[10px] text-muted-foreground/50" aria-hidden>
                            ·
                          </span>
                          <button
                            type="button"
                            onClick={() => setOpenPeekIndex(peekIsOpen ? null : idx)}
                            className={cn(
                              "text-[10px] font-medium underline-offset-2 hover:underline",
                              peekIsOpen
                                ? "text-amber-800 dark:text-amber-300"
                                : "text-amber-700 dark:text-amber-400 hover:text-amber-900 dark:hover:text-amber-200",
                            )}
                            data-testid={`button-gap-what-was-said-${testIdPrefix}-${idx}`}
                          >
                            {peekIsOpen ? "Hide what was said" : "What was said"}
                          </button>
                        </>
                      )}
                      {canSuggest && (
                        <>
                          <span className="text-[10px] text-muted-foreground/50" aria-hidden>
                            ·
                          </span>
                          <button
                            type="button"
                            onClick={() => onSuggest(idx)}
                            disabled={suggestingIndex === idx}
                            className="text-[10px] font-medium text-foreground underline-offset-2 hover:underline disabled:opacity-60"
                            data-testid={`button-gap-suggest-${testIdPrefix}-${idx}`}
                          >
                            {suggestingIndex === idx ? "Looking…" : "Suggest from the record"}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {peekIsOpen && hasTranscript && (
                  <GapTranscriptPeek
                    evidence={resolvedEvidence}
                    utterances={utterances ?? []}
                    testIdPrefix={testIdPrefix}
                    gapIndex={idx}
                    onSeekTimestamp={onSeekTimestamp}
                    onClose={() => setOpenPeekIndex(null)}
                  />
                )}

                {assists[String(idx)]?.pendingText && (
                  <div className="rounded-md border border-border bg-background px-2 py-1.5 space-y-1" data-testid={`gap-suggest-replace-${testIdPrefix}-${idx}`}>
                    <p className="text-[11px] text-muted-foreground leading-snug">Replace what you have written in this box?</p>
                    <div className="flex gap-2">
                      <button type="button" className="text-[10px] font-medium underline-offset-2 hover:underline" onClick={() => onUsePending(idx)}>Replace</button>
                      <button type="button" className="text-[10px] text-muted-foreground underline-offset-2 hover:underline" onClick={() => onKeepTyped(idx)}>Keep mine</button>
                    </div>
                  </div>
                )}
                {assists[String(idx)]?.refused && (
                  <p className="text-[11px] text-muted-foreground leading-snug" data-testid={`gap-suggest-refused-${testIdPrefix}-${idx}`}>
                    Nothing in this meeting or earlier meetings on this matter states the reasoning. No reason has been drafted.
                  </p>
                )}
                {assists[String(idx)]?.sourceLabel && !assists[String(idx)]?.pendingText && (
                  <p className="text-[11px] text-muted-foreground leading-snug" data-testid={`gap-suggest-source-${testIdPrefix}-${idx}`}>
                    {assists[String(idx)]?.sourceLabel} You can edit this before it is saved into the note.
                  </p>
                )}

                <Textarea
                  placeholder="Add your reasoning…"
                  value={gapInputs[String(idx)] ?? ""}
                  onChange={(e) => onGapInputChange(String(idx), e.target.value)}
                  className="text-xs resize-none bg-background min-h-[4.5rem]"
                  rows={3}
                  data-testid={`input-gap-${testIdPrefix}-${idx}`}
                />
              </div>
            );
          })
        )}

        {hasAmlFlag && (
          <div
            className="flex items-start gap-2 p-2 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-md"
            data-testid={`container-aml-confirm-${testIdPrefix}`}
          >
            <input
              type="checkbox"
              id={`aml-confirm-${testIdPrefix}-${documentId}`}
              checked={amlAcknowledged}
              onChange={(e) => onAmlChange(e.target.checked)}
              className="mt-0.5"
              data-testid={`checkbox-aml-confirm-${testIdPrefix}`}
            />
            <label
              htmlFor={`aml-confirm-${testIdPrefix}-${documentId}`}
              className="text-[11px] text-amber-700 dark:text-amber-400 cursor-pointer leading-snug"
            >
              I confirm an AML decision record with documented reasoning has been filed for this matter
            </label>
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-border bg-card px-4 py-3 space-y-1.5">
        <Button
          size="sm"
          className="w-full"
          onClick={onSave}
          disabled={
            isSaving ||
            !Object.values(gapInputs).some((v) => v.trim()) ||
            (hasAmlFlag === true && !amlAcknowledged)
          }
          data-testid={`button-save-gaps-${testIdPrefix}`}
        >
          {isSaving ? "Saving..." : "Fill Selected Gaps"}
        </Button>
        {hasAmlFlag && !amlAcknowledged && (
          <p className="text-[11px] text-amber-600 dark:text-amber-400" data-testid={`text-aml-required-${testIdPrefix}`}>
            AML confirmation required before saving
          </p>
        )}
      </div>
    </Card>
  );
}

// Replace the nth (0-indexed) occurrence of any REASONING_GAP marker with the given text.
// Also removes the sibling RGAP_EVIDENCE comment so pointers do not outlive the gap.
function replaceMarkerAtIndex(content: string, targetIdx: number, replacement: string): string {
  const normalized = normalizeReasoningGapMarkers(content);
  return replaceGapMarkerAndEvidence(normalized, targetIdx, replacement);
}

function CommentsPanel({ 
  documentId,
  comments,
  showResolved,
  onToggleResolved,
  onResolve,
  onDelete,
  onHighlightText,
  highlightedCommentId,
}: {
  documentId: string;
  comments: DocumentComment[];
  showResolved: boolean;
  onToggleResolved: () => void;
  onResolve: (commentId: string, resolved: boolean) => void;
  onDelete: (commentId: string) => void;
  onHighlightText: (selectedText: string, commentId: string) => void;
  highlightedCommentId: string | null;
}) {
  const filteredComments = showResolved ? comments : comments.filter(c => !c.resolved);
  const activeCount = comments.filter(c => !c.resolved).length;
  const resolvedCount = comments.filter(c => c.resolved).length;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-muted-foreground" />
          <span className="text-sm font-medium">{activeCount} comment{activeCount !== 1 ? 's' : ''}</span>
          {resolvedCount > 0 && (
            <Badge variant="outline" className="text-xs">{resolvedCount} resolved</Badge>
          )}
        </div>
        {resolvedCount > 0 && (
          <Button size="sm" variant="ghost" onClick={onToggleResolved} className="gap-1 text-xs" data-testid="button-toggle-resolved">
            {showResolved ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
            {showResolved ? 'Hide resolved' : 'Show resolved'}
          </Button>
        )}
      </div>

      {filteredComments.length === 0 ? (
        <p className="text-xs text-muted-foreground italic py-4 text-center">
          {comments.length === 0 ? 'No comments yet. Select text in the document and click "Add Comment" to get started.' : 'All comments resolved.'}
        </p>
      ) : (
        <div className="space-y-2">
          {filteredComments.map(comment => (
            <Card 
              key={comment.id}
              className={`cursor-pointer transition-colors ${highlightedCommentId === comment.id ? 'ring-2 ring-primary' : ''} ${comment.resolved ? 'opacity-60' : ''}`}
              onClick={() => onHighlightText(comment.selectedText, comment.id)}
              data-testid={`comment-card-${comment.id}`}
            >
              <CardContent className="p-3 space-y-2">
                <div className="text-xs bg-muted/50 rounded px-2 py-1 font-mono truncate" data-testid={`comment-anchor-${comment.id}`}>
                  "{comment.selectedText.length > 80 ? comment.selectedText.substring(0, 80) + '...' : comment.selectedText}"
                </div>
                <p className="text-sm" data-testid={`comment-text-${comment.id}`}>{comment.commentText}</p>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs text-muted-foreground">
                    {new Date(comment.createdAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </span>
                  <div className="flex items-center gap-1">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button 
                          size="icon" 
                          variant="ghost" 
                          onClick={(e) => { e.stopPropagation(); onResolve(comment.id, !comment.resolved); }}
                          data-testid={`button-resolve-${comment.id}`}
                        >
                          <Check className={`w-3.5 h-3.5 ${comment.resolved ? 'text-green-500' : ''}`} />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>{comment.resolved ? 'Reopen' : 'Resolve'}</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button 
                          size="icon" 
                          variant="ghost" 
                          onClick={(e) => { e.stopPropagation(); onDelete(comment.id); }}
                          data-testid={`button-delete-comment-${comment.id}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Delete</TooltipContent>
                    </Tooltip>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function EditableDocumentContent({ 
  document,
  isEditing,
  editContent,
  onEditContentChange,
  onCancelEditing,
  onSaveEdits,
  isSaving,
  autoSaveStatus,
  zoom,
  focusMode,
  onFocusModeToggle,
  onAddComment,
  trackChangesEnabled,
  onTrackChangesToggle,
  onTrackChangeAction,
  onRedact,
  legalContext,
  pageViewMode,
  seedReplacements,
  onSeedReplacementsApplied,
}: { 
  document: Document;
  isEditing: boolean;
  editContent: string;
  onEditContentChange: (value: string) => void;
  onCancelEditing: () => void;
  onSaveEdits: (documentId: string) => void;
  isSaving: boolean;
  autoSaveStatus: 'idle' | 'saving' | 'saved' | 'error';
  zoom?: number;
  focusMode?: boolean;
  onFocusModeToggle?: () => void;
  onAddComment?: (selectedText: string) => void;
  trackChangesEnabled?: boolean;
  onTrackChangesToggle?: (enabled: boolean) => void;
  onTrackChangeAction?: (action: 'accept' | 'reject' | 'accept_all' | 'reject_all', changes: TrackChangeAuditRecord[]) => void;
  onRedact?: (redactedText: string) => void;
  legalContext?: { clientName?: string; matterRef?: string; solicitorName?: string; firmName?: string };
  pageViewMode?: boolean;
  seedReplacements?: SeededReplacement[];
  onSeedReplacementsApplied?: (result: { applied: number; missed: number }) => void;
}) {
  // Do not re-normalize while editing - reformatting the prop after every
  // keystroke/toolbar action forces TipTap setContent and jumps scroll to the bottom.
  const sourceContent = isEditing
    ? editContent
    : formatAttendanceNoteMarkdown(document.content, document.type);
  // Phones and tablets use one continuous note. Desktop page view is unchanged.
  const mobileShell = useMediaQuery("(max-width: 1023px)");

  return (
    <div
      className={cn(
        'space-y-4 min-w-0 max-w-full',
        usesJustifiedLegalLayout(document.type) && 'legal-document-justified',
        usesAttendanceNoteLayout(document.type) && 'legal-document-attendance',
      )}
    >
      {/* Page View: accurate multi-page layout renderer.
          Display uses indexed gap tokens so the panel can jump to the exact advice point,
          and each marker chip shows the specific advice point that still needs reasoning.
          The mobile shell uses the continuous editor instead of page cards. */}
      <div className="min-w-0 max-w-full">
      {pageViewMode && !isEditing && !mobileShell ? (
        <PageView
          content={prepareReasoningGapDisplayContent(sourceContent)}
          gapAnchorLabels={parseReasoningGaps(document.content)}
          legalContext={legalContext}
        />
      ) : (
        <RichTextEditor
          content={isEditing ? sourceContent : prepareReasoningGapDisplayContent(sourceContent)}
          onChange={onEditContentChange}
          disabled={!isEditing}
          hydrateGapAnchors={!isEditing}
          gapAnchorLabels={parseReasoningGaps(document.content)}
          placeholder="Document content..."
          zoom={zoom}
          focusMode={focusMode}
          onFocusModeToggle={onFocusModeToggle}
          onAddComment={onAddComment}
          trackChangesEnabled={isEditing ? trackChangesEnabled : false}
          onTrackChangesToggle={isEditing ? onTrackChangesToggle : undefined}
          onTrackChangeAction={isEditing ? onTrackChangeAction : undefined}
          onRedact={isEditing ? onRedact : undefined}
          legalContext={legalContext}
          seedReplacements={isEditing ? seedReplacements : undefined}
          onSeedReplacementsApplied={isEditing ? onSeedReplacementsApplied : undefined}
          editActions={isEditing ? (
            <>
              <Button
                size="sm"
                onClick={() => onSaveEdits(document.id)}
                disabled={isSaving}
                data-testid="button-save-edits"
              >
                {isSaving ? "Saving..." : "Save Changes"}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={onCancelEditing}
                disabled={isSaving}
                data-testid="button-cancel-edits"
              >
                Cancel
              </Button>
              {autoSaveStatus !== 'idle' && (
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="indicator-autosave">
                  {autoSaveStatus === 'saving' && (
                    <>
                      <CloudUpload className="w-3 h-3 animate-pulse text-blue-500" />
                      <span>Auto-saving...</span>
                    </>
                  )}
                  {autoSaveStatus === 'saved' && (
                    <>
                      <CheckCircle className="w-3 h-3 text-green-500" />
                      <span className="text-green-600 dark:text-green-400">Saved</span>
                    </>
                  )}
                  {autoSaveStatus === 'error' && (
                    <>
                      <AlertCircle className="w-3 h-3 text-amber-500" />
                      <span className="text-amber-600 dark:text-amber-400">Auto-save failed</span>
                    </>
                  )}
                </div>
              )}
            </>
          ) : undefined}
        />
      )}
      </div>
    </div>
  );
}

const REASONING_NOTE_TYPES = new Set<Document["type"]>([
  "attendance_note",
  "meeting_notes",
  "summary",
]);

function hideStatedReasoningGaps(docs: Document[]): Document[] {
  return docs.map((doc) => {
    if (!REASONING_NOTE_TYPES.has(doc.type) || !doc.content) return doc;
    const content = suppressStatedReasoningGaps(doc.content);
    return content === doc.content ? doc : { ...doc, content };
  });
}

export default function DocumentViewer({
  caseId,
  documents: sourceDocuments,
  transcript,
  transcriptUtterances,
  speakerCount,
  transcriptRedactions,
  transcriptOrigin,
  transcriptOriginalFilename,
  textNotes,
  status,
  caseTitle,
  clientName,
  matterKind,
  matterReference,
  createdAt,
  onTranscriptTimestampClick,
  initialTab,
  initialTimestamp,
  sessions,
  focusSessionId,
  onProcessSession,
  processSessionPending,
  hasAmlFlag,
  litigationHold,
  onLogTime,
  clientId,
  instructionStatus,
}: DocumentViewerProps) {
  const documents = useMemo(() => hideStatedReasoningGaps(sourceDocuments), [sourceDocuments]);
  const { toast } = useToast();
  const { role: authRole } = useAuth();
  const isClientMatter = isClientMatterKind(matterKind);
  const [showDownloadModal, setShowDownloadModal] = useState(false);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [pageViewMode, setPageViewMode] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 768 : true
  );
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState<string>("");
  const editContentRef = useRef<string>("");
  const [lastSavedContent, setLastSavedContent] = useState<string>("");
  const [autoSaveStatus, setAutoSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [dismissedReviewBanners, setDismissedReviewBanners] = useState<Set<string>>(new Set());
  const autoSaveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const editingDocIdRef = useRef<string | null>(null);
  const AUTO_SAVE_INTERVAL = 30000; // 30 seconds
  
  const [trackChangesEnabled, setTrackChangesEnabled] = useState(false);
  const [correctionTarget, setCorrectionTarget] = useState<{ documentId: string; selectedText: string } | null>(null);
  const [lastRoleByDocument, setLastRoleByDocument] = useState<Record<string, NoteRole>>({});
  const [selectionOffer, setSelectionOffer] = useState<{ documentId: string; text: string; top: number; left: number } | null>(null);
  const [selectionInstruction, setSelectionInstruction] = useState("");
  const [selectionPending, setSelectionPending] = useState(false);
  const [correctionSeeds, setCorrectionSeeds] = useState<{ documentId: string; items: SeededReplacement[] } | null>(null);
  
  const [showVersionDiff, setShowVersionDiff] = useState<string | null>(null);
  
  const [showComments, setShowComments] = useState(false);
  const [showResolvedComments, setShowResolvedComments] = useState(false);
  const [commentDocId, setCommentDocId] = useState<string | null>(null);
  const [addCommentText, setAddCommentText] = useState('');
  const [addCommentSelectedText, setAddCommentSelectedText] = useState('');
  const [showAddCommentForm, setShowAddCommentForm] = useState(false);
  const [highlightedCommentId, setHighlightedCommentId] = useState<string | null>(null);

  // Demo mode: compliance signals are hidden when viewing the public demo path
  const isDemoMode = typeof window !== 'undefined' && window.location.pathname.startsWith('/demo/');

  // Reasoning gap state
  const [showGapPanel, setShowGapPanel] = useState<string | null>(null); // document ID
  const [gapInputs, setGapInputs] = useState<Record<string, Record<string, string>>>({}); // docId -> sectionName -> text
  const [gapAssists, setGapAssists] = useState<Record<string, Record<string, GapAssist>>>({});
  const [suggestingGap, setSuggestingGap] = useState<{ documentId: string; index: number } | null>(null);
  const [showAdoptFeedback, setShowAdoptFeedback] = useState(false);
  const [reasoningNoteInputs, setReasoningNoteInputs] = useState<Record<string, string>>({}); // docId -> note text
  const [showRationaleSection, setShowRationaleSection] = useState<Record<string, boolean>>({}); // docId -> expanded
  const [pendingApprovalDocId, setPendingApprovalDocId] = useState<string | null>(null); // doc waiting for soft gate confirm
  const [amlAcknowledged, setAmlAcknowledged] = useState<Record<string, boolean>>({}); // docId -> confirmed AML consideration
  const [useShortAdoptLabel, setUseShortAdoptLabel] = useState(() => hasUsedShortAdoptLabel());
  const [showAckEmailDialog, setShowAckEmailDialog] = useState(false);
  const [ackEmailInput, setAckEmailInput] = useState("");
  const [ackEmailError, setAckEmailError] = useState<string | null>(null);
  const [pendingAckDocumentId, setPendingAckDocumentId] = useState<string | null>(null);
  const adoptionDocsRef = useRef<{
    attendanceNote: Document | null | undefined;
    summary: Document | null | undefined;
    clientCareLetter: Document | null | undefined;
  }>({ attendanceNote: null, summary: null, clientCareLetter: null });
  const gapContentByDocIdRef = useRef<Record<string, string>>({});
  const healedMarkersRef = useRef<Set<string>>(new Set());
  
  // Controlled tab state with support for initial tab from URL
  const [activeTab, setActiveTab] = useState<string>(() => {
    const tab = initialTab || 'attendance';
    if (!isClientMatterKind(matterKind) && (tab === 'summary' || tab === 'care_letter')) {
      return 'attendance';
    }
    return tab;
  });
  
  // Update tab when initialTab changes (e.g., from search navigation)
  useEffect(() => {
    if (initialTab) {
      if (!isClientMatter && (initialTab === 'summary' || initialTab === 'care_letter')) {
        setActiveTab('attendance');
      } else {
        setActiveTab(initialTab);
      }
    }
  }, [initialTab, isClientMatter]);

  useEffect(() => {
    if (!isClientMatter && (activeTab === 'summary' || activeTab === 'care_letter')) {
      setActiveTab('attendance');
    }
  }, [isClientMatter, activeTab]);

  // Gap chip citations (Page View HTML + TipTap DOM) - jump to Advice given in that section
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      const btn = target.closest(".reasoning-gap-citation") as HTMLElement | null;
      if (!btn) return;
      event.preventDefault();
      event.stopPropagation();
      const citation = btn.getAttribute("data-gap-citation") || "";
      const section = btn.getAttribute("data-gap-section") || undefined;
      const idxRaw = btn.getAttribute("data-gap-index");
      const gapIndex = idxRaw != null && idxRaw !== "" ? Number(idxRaw) : undefined;
      scrollToGapCitation(citation, section, Number.isFinite(gapIndex) ? gapIndex : undefined);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  // After notes render, replace weak chip citations with quotes from Advice given
  useEffect(() => {
    const run = () => enrichGapCitationChips(getVisibleNoteRoots());
    const t1 = window.setTimeout(run, 180);
    const t2 = window.setTimeout(run, 500);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [activeTab, pageViewMode, showGapPanel, documents]);

  const { data: firmProfile } = useQuery<FirmProfile>({
    queryKey: ['/api/firm-profile'],
  });

  const { data: linkedClient } = useQuery<{ id: string; name: string; email?: string | null }>({
    queryKey: ["/api/clients", clientId],
    enabled: !!clientId,
  });

  const hasMeetingNotesDoc = !documents.some(d => d.type === 'attendance_note') && documents.some(d => d.type === 'meeting_notes');
  const activeDocForComments = commentDocId || documents.find(d => {
    if (activeTab === 'summary') return d.type === 'summary' || d.type === 'client_letter';
    if (hasMeetingNotesDoc) return d.type === 'meeting_notes';
    return d.type === 'attendance_note';
  })?.id;
  
  const { data: commentsData = [] } = useQuery<DocumentComment[]>({
    queryKey: ['/api/documents', activeDocForComments, 'comments'],
    queryFn: async () => {
      if (!activeDocForComments) return [];
      const res = await fetch(`/api/documents/${activeDocForComments}/comments`, { credentials: 'include' });
      if (!res.ok) return [];
      return res.json();
    },
    enabled: !!activeDocForComments,
  });

  const addCommentMutation = useMutation({
    mutationFn: async ({ documentId, selectedText, commentText }: { documentId: string; selectedText: string; commentText: string }) => {
      return await apiRequest('POST', `/api/documents/${documentId}/comments`, { selectedText, commentText });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/documents', activeDocForComments, 'comments'] });
      setShowAddCommentForm(false);
      setAddCommentText('');
      setAddCommentSelectedText('');
      toast({ title: "Comment Added", description: "Your comment has been saved", duration: 3000 });
    },
    onError: () => {
      toast({ title: "Failed", description: "Could not add comment", variant: "destructive", duration: 5000 });
    },
  });

  const resolveCommentMutation = useMutation({
    mutationFn: async ({ documentId, commentId, resolved }: { documentId: string; commentId: string; resolved: boolean }) => {
      return await apiRequest('PATCH', `/api/documents/${documentId}/comments/${commentId}`, { resolved });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/documents', activeDocForComments, 'comments'] });
    },
  });

  const deleteCommentMutation = useMutation({
    mutationFn: async ({ documentId, commentId }: { documentId: string; commentId: string }) => {
      return await apiRequest('DELETE', `/api/documents/${documentId}/comments/${commentId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/documents', activeDocForComments, 'comments'] });
      toast({ title: "Comment Deleted", duration: 3000 });
    },
  });

  const handleAddComment = useCallback((selectedText: string) => {
    if (!selectedText.trim()) return;
    setAddCommentSelectedText(selectedText);
    setShowAddCommentForm(true);
    setShowComments(true);
  }, []);

  const handleSubmitComment = useCallback(() => {
    if (!activeDocForComments || !addCommentText.trim() || !addCommentSelectedText.trim()) return;
    addCommentMutation.mutate({ documentId: activeDocForComments, selectedText: addCommentSelectedText, commentText: addCommentText });
  }, [activeDocForComments, addCommentText, addCommentSelectedText, addCommentMutation]);

  const handleResolveComment = useCallback((commentId: string, resolved: boolean) => {
    if (!activeDocForComments) return;
    resolveCommentMutation.mutate({ documentId: activeDocForComments, commentId, resolved });
  }, [activeDocForComments, resolveCommentMutation]);

  const handleDeleteComment = useCallback((commentId: string) => {
    if (!activeDocForComments) return;
    deleteCommentMutation.mutate({ documentId: activeDocForComments, commentId });
  }, [activeDocForComments, deleteCommentMutation]);

  const handleHighlightText = useCallback((_selectedText: string, commentId: string) => {
    setHighlightedCommentId(prev => prev === commentId ? null : commentId);
  }, []);

  const handleExport = () => {
    setShowDownloadModal(true);
  };

  const handleDownload = async (selectedDocs: string[], format: 'pdf' | 'word'): Promise<boolean> => {
    if (selectedDocs.length === 0) {
      toast({
        title: "No Documents Selected",
        description: "Please select at least one document to export",
        variant: "destructive",
        duration: 6000,
      });
      return false;
    }

    const unadoptedTypes = getUnadoptedDocumentTypes(selectedDocs, documents);
    if (unadoptedTypes.length > 0) {
      toast({
        title: "Adoption required",
        description: adoptionRequiredMessage(unadoptedTypes, "download"),
        variant: "destructive",
        duration: 6000,
      });
      return false;
    }

    try {
      const attendanceNote = documents.find(d => d.type === 'attendance_note') ?? documents.find(d => d.type === 'meeting_notes');
      const summary = documents.find(d => d.type === 'summary') ?? documents.find(d => d.type === 'client_letter');

      const exportingAttendance = selectedDocs.includes('attendance_note') || selectedDocs.includes('meeting_notes');
      const exportingSummary = selectedDocs.includes('summary');
      const primaryDoc = exportingAttendance ? attendanceNote : exportingSummary ? summary : undefined;
      // Only include solicitorReasoningNote for attendance note or summary exports - never leak into transcript/client-care-letter exports
      const exportReasoningNote = exportingAttendance
        ? (attendanceNote?.solicitorReasoningNote ?? null)
        : exportingSummary
        ? (summary?.solicitorReasoningNote ?? null)
        : null;
      const content: any = {
        caseTitle,
        clientName,
        matterReference,
        createdAt,
        documentType: selectedDocs.length === 1 ? selectedDocs[0] as any : 'full_case',
        firmProfile: firmProfile || undefined,
        documentId: primaryDoc?.id,
        solicitorReasoningNote: exportReasoningNote,
      };

      if (selectedDocs.includes('attendance_note') || selectedDocs.includes('meeting_notes')) {
        if (attendanceNote?.content) {
          content.attendanceNote = attendanceNote.content;
        }
      }

      if (selectedDocs.includes('summary')) {
        const summaryContent = summary?.content || textNotes;
        if (summaryContent) {
          content.summary = summaryContent;
        }
      }

      if (selectedDocs.includes('client_care_letter')) {
        if (clientCareLetter?.content) {
          content.clientCareLetter = clientCareLetter.content;
        }
      }

      if (selectedDocs.includes('transcript')) {
        if (transcriptContent) {
          content.transcript = transcriptContent;
        }
      }

      const hasAnyContent = content.attendanceNote || content.summary || content.clientCareLetter || content.transcript;
      if (!hasAnyContent) {
        toast({
          title: "No Content Available",
          description: "The selected documents don't have any content to export",
          variant: "destructive",
          duration: 6000,
        });
        setShowDownloadModal(false);
        return false;
      }

      if (format === 'pdf') {
        await exportToPDF(content);
        toast({
          title: "Download Ready",
          description: "Your PDF is ready. Choose where to save it in the dialog.",
          duration: 6000,
        });
      } else {
        await exportToWord(content);
        toast({
          title: "Download Ready",
          description: "Your Word document is ready. Choose where to save it in the dialog.",
          duration: 6000,
        });
      }

      // Log export audit event
      try {
        await fetch(`/api/cases/${caseId}/audit/export`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ format, documents: selectedDocs }),
        });
      } catch (auditError) {
        console.error('Failed to log export audit event:', auditError);
      }

      setShowDownloadModal(false);
      return true;
    } catch (error) {
      console.error('Export failed:', error);
      toast({
        title: "Export Failed",
        description: "Failed to export documents. Please try again.",
        variant: "destructive",
        duration: 6000,
      });
      return false;
    }
  };

  // Document approval mutations
  const approveMutation = useMutation({
    mutationFn: async ({ documentId, reasoningGapsReviewed }: { documentId: string; reasoningGapsReviewed?: boolean }) => {
      return await apiRequest('POST', `/api/documents/${documentId}/approve`, { comment: '', reasoningGapsReviewed: reasoningGapsReviewed ?? false });
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}`] });
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/documents`] });
      setEditingDocId(null);
      setEditContent("");
      setPendingApprovalDocId(null);

      const { attendanceNote: a, summary: s, clientCareLetter: c } = adoptionDocsRef.current;
      const nextTab = getNextAdoptionTab([a, s, c], variables.documentId);
      markShortAdoptLabelUsed();
      setUseShortAdoptLabel(true);
      if (nextTab) {
        setActiveTab(nextTab);
        toast({
          title: "Document adopted",
          description: `Continuing to ${nextTab === "attendance" ? "Attendance Note" : nextTab === "summary" ? "Client Letter" : "Care Letter"}.`,
          duration: 5000,
        });
      } else {
        // Moment B - quiet value pulse when the last adoptable doc is locked
        const durationSeconds =
          (focusSessionId
            ? sessions?.find((s) => s.id === focusSessionId)?.durationSeconds
            : undefined) ??
          sessions?.find((s) => s.durationSeconds != null)?.durationSeconds ??
          null;
        const pulse = buildValuePulseCopy(durationSeconds, "adopt");
        const pulseKey = valuePulseStorageKey(caseId, "adopt");
        let alreadyPulsed = false;
        try {
          alreadyPulsed = localStorage.getItem(pulseKey) === "1";
        } catch {
          /* ignore */
        }
        if (pulse && !alreadyPulsed && !isDemoMode) {
          try {
            localStorage.setItem(pulseKey, "1");
          } catch {
            /* ignore */
          }
          toast({
            title: pulse.title,
            description: pulse.description,
            duration: 7000,
          });
          void apiRequest("POST", "/api/product-insights/value-pulse", {
            caseId,
            kind: "adopt",
            meetingDurationSeconds: durationSeconds,
          }).catch(() => undefined);
        } else {
          toast({
            title: "Document Approved",
            description: "Document has been marked as final and is now locked",
            duration: 6000,
          });
        }

        // Moment A - once-per-matter micro-survey after full adoption
        if (!isDemoMode) {
          let localDone = false;
          try {
            localDone = !!localStorage.getItem(adoptFeedbackStorageKey(caseId));
          } catch {
            /* ignore */
          }
          if (!localDone) {
            window.setTimeout(() => setShowAdoptFeedback(true), 900);
          }
        }
      }
    },
    onError: () => {
      toast({
        title: "Approval Failed",
        description: "Failed to approve document. Please try again.",
        variant: "destructive",
        duration: 6000,
      });
    },
  });

  // Reasoning note mutation
  const updateReasoningNoteMutation = useMutation({
    mutationFn: async ({ documentId, note }: { documentId: string; note: string | null }) => {
      return await apiRequest('PATCH', `/api/documents/${documentId}/reasoning-note`, { note });
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/documents`] });
      toast({ title: "Rationale Saved", description: "Your reasoning note has been saved", duration: 3000 });
    },
    onError: () => {
      toast({ title: "Save Failed", description: "Could not save reasoning note", variant: "destructive", duration: 5000 });
    },
  });

  const resolveVerificationWarningMutation = useMutation({
    mutationFn: async ({
      documentId,
      warningId,
      disposition,
      reason,
    }: {
      documentId: string;
      warningId: string;
      disposition: "confirmed_professionally_derived" | "dismissed";
      reason: string;
    }) => {
      return await apiRequest(
        "POST",
        `/api/documents/${documentId}/verification-warnings/${warningId}/resolve`,
        { disposition, reason },
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/documents`] });
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}`] });
      toast({
        title: "Review recorded",
        description: "Your decision has been saved to the document and audit trail",
        duration: 4000,
      });
    },
    onError: () => {
      toast({
        title: "Could not record decision",
        description: "Failed to resolve the verification warning. Please try again.",
        variant: "destructive",
        duration: 5000,
      });
    },
  });

  const handleVerificationViewInNote = (
    warning: VerificationWarning,
    cardTestId: "attendance-note-card" | "summary-note-card",
    tab: "attendance" | "summary",
  ) => {
    setActiveTab(tab);
    window.setTimeout(() => {
      const found = scrollToDocumentQuote(warning.documentQuote, cardTestId);
      if (!found) {
        toast({
          title: "Could not locate statement",
          description: "The flagged wording may have been edited. Try searching the note manually.",
          duration: 4000,
        });
      }
    }, 80);
  };

  const handleVerificationSearchTranscript = (warning: VerificationWarning) => {
    setActiveTab("transcript");
    const needle = warning.transcriptQuote || warning.documentQuote;
    window.setTimeout(() => {
      const found = needle ? scrollToTranscriptQuote(needle) : false;
      if (!found) {
        toast({
          title: warning.transcriptQuote ? "Passage not highlighted" : "No matching passage",
          description: warning.transcriptQuote
            ? "Switched to the transcript - try Find in page if the highlight missed."
            : "No related meeting-record quote was stored for this warning.",
          duration: 4500,
        });
      }
    }, 120);
  };

  // Gap content update mutation (replaces gap markers with solicitor text, keyed by marker index)
  const saveGapMutation = useMutation({
    mutationFn: async ({ documentId, gaps, amlConfirmed, fills }: { documentId: string; gaps: Record<string, string>; amlConfirmed?: boolean; fills?: { text: string; suggestionText: string | null; sourceLabel: string | null }[] }) => {
      const doc = documents.find(d => d.id === documentId);
      if (!doc) throw new Error('Document not found');
      const sourceContent = gapContentByDocIdRef.current[documentId] ?? doc.content;
      let updatedContent = injectMissingGapMarkers(doc.content, sourceContent);
      updatedContent = normalizeReasoningGapMarkers(updatedContent);
      const gapsBefore = parseReasoningGaps(updatedContent);
      let filledCount = 0;
      // Sort descending by index so earlier markers aren't displaced when replacing later ones
      const sortedEntries = Object.entries(gaps)
        .filter(([, text]) => text.trim())
        .map(([idxStr, text]) => ({ idx: parseInt(idxStr, 10), text: text.trim() }))
        .sort((a, b) => b.idx - a.idx);
      for (const { idx, text } of sortedEntries) {
        const replaced = replaceMarkerAtIndex(updatedContent, idx, text);
        if (replaced !== updatedContent) {
          updatedContent = replaced;
          filledCount++;
        }
      }
      const remainingGaps = parseReasoningGaps(updatedContent);
      // Cumulative metrics: preserve original identified count; increment total filled
      const identifiedCount = doc.reasoningGapsIdentified ?? gapsBefore.length;
      const totalFilled = (doc.reasoningGapsFilled ?? 0) + filledCount;
      await apiRequest('PATCH', `/api/documents/${documentId}`, { content: updatedContent });
      await apiRequest('PATCH', `/api/documents/${documentId}/reasoning-note`, {
        note: doc.solicitorReasoningNote ?? null,
        reasoningGapsIdentified: identifiedCount,
        reasoningGapsFilled: totalFilled,
        ...(amlConfirmed !== undefined ? { amlConfirmed } : {}),
        ...(fills ? { fills } : {}),
      });
      return { remainingGaps };
    },
    onSuccess: (data, variables) => {
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/documents`] });
      queryClient.invalidateQueries({ queryKey: ['/api/cases', caseId, 'document-versions'] });
      const { remainingGaps } = data;
      if (remainingGaps.length === 0) {
        setShowGapPanel(null);
        toast({ title: "All gaps resolved", description: "Reasoning gaps have been filled", duration: 3000 });
      } else {
        toast({ title: "Gaps updated", description: `${remainingGaps.length} gap(s) remain`, duration: 3000 });
      }
      setGapInputs(prev => ({ ...prev, [variables.documentId]: {} }));
      setGapAssists(prev => ({ ...prev, [variables.documentId]: {} }));
    },
    onError: () => {
      toast({ title: "Save Failed", description: "Could not save reasoning gaps", variant: "destructive", duration: 5000 });
    },
  });

  const suggestGap = async (documentId: string, gapIndex: number) => {
    setSuggestingGap({ documentId, index: gapIndex });
    const key = String(gapIndex);
    try {
      const result = await apiRequest<{ status: "proposed" | "insufficient"; text?: string; sourceLabel?: string }>(
        "POST",
        `/api/cases/${caseId}/documents/${documentId}/reasoning-gap-suggestions`,
        { gapIndex },
      );
      if (result.status !== "proposed" || !result.text) {
        setGapAssists((prev) => ({
          ...prev,
          [documentId]: {
            ...(prev[documentId] ?? {}),
            [key]: { refused: true },
          },
        }));
        return;
      }
      const existing = (gapInputs[documentId] ?? {})[key]?.trim();
      if (existing) {
        setGapAssists((prev) => ({
          ...prev,
          [documentId]: {
            ...(prev[documentId] ?? {}),
            [key]: {
              ...(prev[documentId]?.[key] ?? {}),
              refused: false,
              pendingText: result.text,
              pendingSourceLabel: result.sourceLabel,
            },
          },
        }));
        return;
      }
      setGapInputs((prev) => ({
        ...prev,
        [documentId]: { ...(prev[documentId] ?? {}), [key]: result.text! },
      }));
      setGapAssists((prev) => ({
        ...prev,
        [documentId]: {
          ...(prev[documentId] ?? {}),
          [key]: {
            sourceLabel: result.sourceLabel,
            suggestionText: result.text,
            refused: false,
          },
        },
      }));
    } catch (error) {
      toast({
        title: "Could not draft a reason",
        description: getApiErrorMessage(error, "The box is unchanged."),
        variant: "destructive",
      });
    } finally {
      setSuggestingGap(null);
    }
  };

  const usePendingSuggestion = (documentId: string, gapIndex: number) => {
    const key = String(gapIndex);
    const pending = gapAssists[documentId]?.[key];
    if (!pending?.pendingText) return;
    setGapInputs((prev) => ({
      ...prev,
      [documentId]: { ...(prev[documentId] ?? {}), [key]: pending.pendingText! },
    }));
    setGapAssists((prev) => ({
      ...prev,
      [documentId]: {
        ...(prev[documentId] ?? {}),
        [key]: {
          sourceLabel: pending.pendingSourceLabel,
          suggestionText: pending.pendingText,
        },
      },
    }));
  };

  const keepTypedReason = (documentId: string, gapIndex: number) => {
    const key = String(gapIndex);
    setGapAssists((prev) => ({
      ...prev,
      [documentId]: {
        ...(prev[documentId] ?? {}),
        [key]: {
          ...(prev[documentId]?.[key] ?? {}),
          pendingText: undefined,
          pendingSourceLabel: undefined,
        },
      },
    }));
  };

  const gapFillsFor = (documentId: string, gaps: Record<string, string>) =>
    Object.entries(gaps)
      .filter(([, text]) => text.trim())
      .map(([idx, text]) => ({
        text: text.trim(),
        suggestionText: gapAssists[documentId]?.[idx]?.suggestionText ?? null,
        sourceLabel: gapAssists[documentId]?.[idx]?.sourceLabel ?? null,
      }));

  const requestAcknowledgementMutation = useMutation({
    mutationFn: async ({ documentId, clientEmail }: { documentId: string; clientEmail?: string }) => {
      return await apiRequest('POST', `/api/documents/${documentId}/request-acknowledgement`, {
        ...(clientEmail ? { clientEmail } : {}),
      });
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/documents`] });
      if (clientId) {
        queryClient.invalidateQueries({ queryKey: ["/api/clients", clientId] });
      }
      setShowAckEmailDialog(false);
      setPendingAckDocumentId(null);
      setAckEmailInput("");
      setAckEmailError(null);
      toast({
        title: "Acknowledgement request sent",
        description: `An email has been sent to ${data.sentTo || 'the client'} with a secure link to read and acknowledge the letter.`,
        duration: 8000,
      });
    },
    onError: (err: any) => {
      const message = getApiErrorMessage(err, "");
      const needsEmail =
        message.includes("CLIENT_EMAIL_REQUIRED") ||
        message.includes("No client email") ||
        message.includes("provide an email");
      if (needsEmail && pendingAckDocumentId) {
        setShowAckEmailDialog(true);
        setAckEmailError(null);
        return;
      }
      toast({
        title: "Failed to send request",
        description: message || "Could not send the acknowledgement request.",
        variant: "destructive",
        duration: 8000,
      });
    },
  });

  const startRequestAcknowledgement = (documentId: string) => {
    setPendingAckDocumentId(documentId);
    setAckEmailError(null);
    const knownEmail = linkedClient?.email?.trim();
    if (knownEmail) {
      requestAcknowledgementMutation.mutate({ documentId, clientEmail: knownEmail });
      return;
    }
    // Client still loading - let the server resolve; prompt only if email is missing.
    if (clientId && linkedClient === undefined) {
      requestAcknowledgementMutation.mutate({ documentId });
      return;
    }
    setAckEmailInput("");
    setShowAckEmailDialog(true);
  };

  const submitAckEmailAndSend = () => {
    const email = ackEmailInput.trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setAckEmailError("Enter a valid client email address.");
      return;
    }
    if (!pendingAckDocumentId) return;
    setAckEmailError(null);
    requestAcknowledgementMutation.mutate({
      documentId: pendingAckDocumentId,
      clientEmail: email,
    });
  };

  const unlockMutation = useMutation({
    mutationFn: async ({ documentId }: { documentId: string }) => {
      return await apiRequest('POST', `/api/documents/${documentId}/unlock`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}`] });
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/documents`] });
      toast({
        title: "Document Unlocked",
        description: "Document returned to draft status for editing",
        duration: 6000,
      });
    },
    onError: () => {
      toast({
        title: "Unlock Failed",
        description: "Failed to unlock document. Please try again.",
        variant: "destructive",
        duration: 6000,
      });
    },
  });

  const editMutation = useMutation({
    mutationFn: async ({ documentId, content }: { documentId: string; content: string }) => {
      console.log('[EDIT] Attempting to save document:', { documentId, contentLength: content.length });
      
      try {
        const result = await apiRequest('PATCH', `/api/documents/${documentId}`, { content });
        console.log('[EDIT] Save successful:', { documentId });
        return result;
      } catch (error: any) {
        console.error('[EDIT] Save failed:', {
          message: error?.message,
          status: error?.status,
        });
        throw error;
      }
    },
    onSuccess: async (updatedDocument, variables) => {
      queryClient.setQueryData(
        [`/api/cases/${caseId}/documents`],
        (oldDocs: Document[] | undefined) => {
          if (!oldDocs) return oldDocs;
          return oldDocs.map((doc) =>
            doc.id === variables.documentId ? { ...doc, ...(updatedDocument as Document) } : doc
          );
        }
      );

      localStorage.removeItem(`legalnote_draft_${variables.documentId}`);
      setEditingDocId(null);
      editingDocIdRef.current = null;
      editContentRef.current = "";
      setEditContent("");
      setLastSavedContent("");
      setAutoSaveStatus('idle');

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}`] }),
        queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/documents`] }),
      ]);

      toast({
        title: "Document Updated",
        description: "Your changes have been saved successfully",
        duration: 3000,
      });
    },
    onError: () => {
      toast({
        title: "Update Failed",
        description: "Failed to save changes. Please try again.",
        variant: "destructive",
        duration: 5000,
      });
    },
  });

  const [pendingRedactionData, setPendingRedactionData] = useState<{
    start: number;
    end: number;
    textStart?: number;
    textEnd?: number;
    selectedText?: string;
  } | null>(null);
  const [redactionReasonType, setRedactionReasonType] = useState<string>('redaction_gdpr');
  const [redactionReasonNotes, setRedactionReasonNotes] = useState<string>('');
  const [permanenceConfirmed, setPermanenceConfirmed] = useState(false);

  // Redaction mutations
  const addRedactionMutation = useMutation({
    mutationFn: async ({ start, end, textStart, textEnd, selectedText, reasonType, reasonNotes }: {
      start: number;
      end: number;
      textStart?: number;
      textEnd?: number;
      selectedText?: string;
      reasonType: string;
      reasonNotes?: string;
    }) => {
      return await apiRequest('POST', `/api/cases/${caseId}/transcript/redact`, {
        start, end, textStart, textEnd, selectedText, reasonType, reasonNotes
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/transcript`] });
      toast({
        title: "Text Redacted",
        description: "The selected text has been redacted and will be hidden in exports",
        duration: 4000,
      });
    },
    onError: (error: Error) => {
      const message = error.message || "Failed to redact text. Please try again.";
      const isLitigationHold = message.includes('litigation hold');
      toast({
        title: isLitigationHold ? "Matter Under Litigation Hold" : "Redaction Failed",
        description: message,
        variant: "destructive",
        duration: isLitigationHold ? 8000 : 5000,
      });
    },
  });

  const removeRedactionMutation = useMutation({
    mutationFn: async ({ start, end, textStart, textEnd }: { 
      start: number; 
      end: number;
      textStart?: number;
      textEnd?: number;
    }) => {
      return await apiRequest('DELETE', `/api/cases/${caseId}/transcript/redact`, { 
        start, end, textStart, textEnd 
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/transcript`] });
      toast({
        title: "Redaction Removed",
        description: "The text is now visible again",
        duration: 4000,
      });
    },
    onError: (error: Error) => {
      const message = error.message || "Failed to remove redaction. Please try again.";
      const isLitigationHold = message.includes('litigation hold');
      toast({
        title: isLitigationHold ? "Matter Under Litigation Hold" : "Removal Failed",
        description: message,
        variant: "destructive",
        duration: isLitigationHold ? 8000 : 5000,
      });
    },
  });

  const handleRedact = (redaction: {
    start: number;
    end: number;
    reason: string;
    textStart?: number;
    textEnd?: number;
    selectedText?: string;
  }) => {
    const { reason, ...data } = redaction;
    setPendingRedactionData(data);
    setRedactionReasonType('redaction_gdpr');
    setPermanenceConfirmed(false);
    // A flagged security detail arrives with a suggested note the solicitor can keep or change.
    setRedactionReasonNotes(reason || '');
  };

  const confirmRedaction = () => {
    const isPermanent = redactionReasonType !== 'redaction_privilege';
    if (isPermanent && !permanenceConfirmed) return;
    if (!pendingRedactionData) return;
    addRedactionMutation.mutate({
      ...pendingRedactionData,
      reason: '',
      reasonType: redactionReasonType,
      reasonNotes: redactionReasonNotes.trim() || undefined,
    });
    setPendingRedactionData(null);
    setRedactionReasonType('redaction_gdpr');
    setRedactionReasonNotes('');
  };

  const handleRemoveRedaction = (start: number, end: number, textStart?: number, textEnd?: number) => {
    removeRedactionMutation.mutate({ start, end, textStart, textEnd });
  };

  const DRAFT_STORAGE_KEY = `legalnote_draft_`;

  const startEditing = (document: Document, options?: { ignoreDraft?: boolean }) => {
    if (options?.ignoreDraft) {
      localStorage.removeItem(`${DRAFT_STORAGE_KEY}${document.id}`);
    }
    const savedDraft = options?.ignoreDraft
      ? null
      : localStorage.getItem(`${DRAFT_STORAGE_KEY}${document.id}`);
    // Round-trip markers as TipTap-safe tokens so html:false does not escape/lose them.
    const rawContent = savedDraft ? JSON.parse(savedDraft).content : document.content;
    // Normalize once on enter-edit so section labels are clean without live reformat loops.
    const contentToLoad = toEditorContent(
      formatAttendanceNoteMarkdown(rawContent, document.type),
    );

    setEditingDocId(document.id);
    editingDocIdRef.current = document.id;
    editContentRef.current = contentToLoad;
    setEditContent(contentToLoad);
    setLastSavedContent(normalizeReasoningGapMarkers(document.content));
    setAutoSaveStatus('idle');
    setTrackChangesEnabled(true);

    if (savedDraft) {
      const savedData = JSON.parse(savedDraft);
      const savedTime = new Date(savedData.timestamp).toLocaleTimeString('en-GB', { 
        hour: '2-digit', 
        minute: '2-digit' 
      });
      toast({
        title: "Draft Recovered",
        description: `Unsaved changes from ${savedTime} have been restored`,
        duration: 5000,
      });
    }
  };

  const cancelEditing = () => {
    if (autoSaveTimeoutRef.current) {
      clearTimeout(autoSaveTimeoutRef.current);
      autoSaveTimeoutRef.current = null;
    }
    if (editingDocId) {
      localStorage.removeItem(`${DRAFT_STORAGE_KEY}${editingDocId}`);
    }
    setEditingDocId(null);
    editingDocIdRef.current = null;
    editContentRef.current = "";
    setEditContent("");
    setLastSavedContent("");
    setAutoSaveStatus('idle');
    setTrackChangesEnabled(false);
    setCorrectionSeeds(null);
  };

  const handleSeedsApplied = useCallback((result: { applied: number; missed: number }) => {
    setCorrectionSeeds(null);
    if (result.applied === 0) {
      toast({
        title: "Could not place the changes",
        description: "The wording on the page did not match closely enough. Edit that passage directly.",
        variant: "destructive",
      });
      return;
    }
    if (result.missed > 0) {
      toast({
        title: "Some changes could not be placed",
        description: `${result.missed} ${result.missed === 1 ? "change was" : "changes were"} left out. Review the ones that are marked.`,
      });
      requestAnimationFrame(() => {
        document.querySelector("[data-track-change]")?.scrollIntoView({ block: "center", behavior: "smooth" });
      });
      return;
    }
    toast({
      title: "Changes ready to review",
      description: "Accept the ones that are right. The rest of the note is unchanged.",
    });
    requestAnimationFrame(() => {
      document.querySelector("[data-track-change]")?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
  }, [toast]);

  const beginCorrection = (document: Document, proposals: CorrectionProposal[], unplacedCount: number) => {
    setCorrectionSeeds({
      documentId: document.id,
      items: proposals.map((proposal) => ({
        id: proposal.id,
        original: proposal.original,
        replacement: proposal.replacement,
        placement: proposal.placement,
      })),
    });
    setCorrectionTarget(null);
    setSelectionOffer(null);
    startEditing(document, { ignoreDraft: true });
    if (unplacedCount > 0) {
      toast({
        title: "Some sentences were left out",
        description: "They did not match the note exactly, so they were not changed.",
      });
    }
  };

  const proposeSelection = async () => {
    if (!selectionOffer) return;
    const instruction = selectionInstruction.trim();
    if (instruction.length < 8) return;
    const source = documents.find((item) => item.id === selectionOffer.documentId);
    if (!source) return;
    setSelectionPending(true);
    try {
      const result = await apiRequest<{ proposals: CorrectionProposal[]; unplacedCount: number }>(
        "POST",
        `/api/cases/${caseId}/documents/${source.id}/note-corrections`,
        {
          mode: "selection",
          instruction,
          selectedText: selectionOffer.text,
        },
      );
      if (!result.proposals.length) {
        toast({
          title: "No change to make",
          description: "The note already says that, or the passage could not be revised on its own.",
        });
        return;
      }
      beginCorrection(source, result.proposals, result.unplacedCount);
      setSelectionInstruction("");
    } catch (error) {
      toast({
        title: "Could not propose the correction",
        description: getApiErrorMessage(error, "Try again."),
        variant: "destructive",
      });
    } finally {
      setSelectionPending(false);
    }
  };

  useEffect(() => {
    const onMouseUp = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("[data-testid='selection-correction']")) return;
      const selection = window.getSelection();
      const text = selection ? visibleSelectionText(selection) : "";
      if (!selection || selection.isCollapsed || text.length < 8 || editingDocIdRef.current) {
        setSelectionOffer(null);
        return;
      }
      const node = selection.anchorNode;
      const element = node instanceof Element ? node : node?.parentElement;
      if (element?.closest("[data-page-view-measure]")) {
        setSelectionOffer(null);
        return;
      }
      const card = element?.closest("[data-correction-document-id]");
      const documentId = card?.getAttribute("data-correction-document-id");
      const source = documents.find((item) => item.id === documentId);
      const passage = source ? resolvePassage(attendanceNoteToPlain(source.content), text.slice(0, 2000)) : null;
      if (!documentId || !passage) {
        setSelectionOffer(null);
        return;
      }
      const range = selection.getRangeAt(0);
      const line = range.getClientRects()[0] ?? range.getBoundingClientRect();
      const barHeight = 44;
      const above = line.top - barHeight - 6;
      setSelectionInstruction("");
      setSelectionOffer({
        documentId,
        text: passage,
        top: above >= 8 ? above : Math.min(line.bottom + 6, window.innerHeight - barHeight - 8),
        left: Math.min(Math.max(8, line.left), window.innerWidth - 300),
      });
    };
    document.addEventListener("mouseup", onMouseUp);
    return () => document.removeEventListener("mouseup", onMouseUp);
  }, [documents]);

  const handleTrackChangeAction = useCallback((action: 'accept' | 'reject' | 'accept_all' | 'reject_all', changes: TrackChangeAuditRecord[]) => {
    if (!changes.length) return;
    try {
      fetch(`/api/cases/${caseId}/audit/track-change`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action,
          documentId: editingDocIdRef.current,
          changes,
        }),
      });
    } catch (auditError) {
      console.error('Failed to log track change audit event:', auditError);
    }
  }, [caseId]);

  const handleEditContentChange = useCallback((value: string) => {
    editContentRef.current = value;
    setEditContent(value);
  }, []);

  const handleDocumentRedact = useCallback((redactedText: string) => {
    try {
      fetch(`/api/cases/${caseId}/audit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ eventType: 'document_redacted', redactedText: redactedText.substring(0, 100) }),
      });
    } catch (auditError) {
      console.error('Failed to log redaction audit event:', auditError);
    }
  }, [caseId]);

  const saveEdits = (documentId: string) => {
    const contentToSave = fromEditorContent(editContentRef.current || editContent);
    if (!contentToSave.trim()) {
      toast({
        title: "Invalid Content",
        description: "Document content cannot be empty",
        variant: "destructive",
        duration: 5000,
      });
      return;
    }
    if (autoSaveTimeoutRef.current) {
      clearTimeout(autoSaveTimeoutRef.current);
      autoSaveTimeoutRef.current = null;
    }
    editMutation.mutate({ documentId, content: contentToSave });
  };

  const autoSaveDocument = useCallback(async (documentId: string, content: string) => {
    const contentToSave = fromEditorContent(content);
    if (!contentToSave.trim() || contentToSave === lastSavedContent) {
      return;
    }

    if (editingDocIdRef.current !== documentId) {
      return;
    }

    setAutoSaveStatus('saving');
    try {
      await apiRequest('PATCH', `/api/documents/${documentId}`, { content: contentToSave, silent: true });

      if (editingDocIdRef.current !== documentId) {
        return;
      }

      setLastSavedContent(contentToSave);
      setAutoSaveStatus('saved');
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/documents`] });
      setTimeout(() => setAutoSaveStatus('idle'), 3000);
    } catch (error) {
      console.error('[AUTO-SAVE] Failed:', error);
      if (editingDocIdRef.current === documentId) {
        setAutoSaveStatus('error');
        setTimeout(() => setAutoSaveStatus('idle'), 5000);
      }
    }
  }, [caseId, lastSavedContent]);

  useEffect(() => {
    if (!editingDocId || !editContent) return;

    localStorage.setItem(`${DRAFT_STORAGE_KEY}${editingDocId}`, JSON.stringify({
      content: editContent,
      timestamp: new Date().toISOString(),
    }));

    if (autoSaveTimeoutRef.current) {
      clearTimeout(autoSaveTimeoutRef.current);
    }

    autoSaveTimeoutRef.current = setTimeout(() => {
      autoSaveDocument(editingDocId, editContent);
    }, AUTO_SAVE_INTERVAL);

    return () => {
      if (autoSaveTimeoutRef.current) {
        clearTimeout(autoSaveTimeoutRef.current);
      }
    };
  }, [editingDocId, editContent, autoSaveDocument, DRAFT_STORAGE_KEY]);

  // A session only ever shows its own documents, never another session's under its label.
  const findDoc = (type: Document['type']) =>
    documentForSession(documents, type, { focusSessionId, sessionCount: sessions?.length ?? 0 });

  const attendanceNote = findDoc('attendance_note') ?? findDoc('meeting_notes');
  const isMeetingNotes = !findDoc('attendance_note') && !!findDoc('meeting_notes');
  // Pipeline persists as client_letter; older rows and some paths use summary
  const summary = isClientMatter ? (findDoc('summary') ?? findDoc('client_letter')) : undefined;
  const transcriptDoc = findDoc('transcript');
  // The session on screen (or the only one). Internal meetings and file notes show only their
  // own documents: no client letter, and not the matter's client care letter either.
  const viewedSession = focusSessionId
    ? sessions?.find((s) => s.id === focusSessionId)
    : sessions?.length === 1 ? sessions[0] : undefined;
  const viewedSessionIsInternal =
    !!viewedSession && (INTERNAL_RECORDING_TYPES as readonly string[]).includes(viewedSession.recordingType);
  const clientCareLetter = isClientMatter && !viewedSessionIsInternal ? findDoc('client_care_letter') : undefined;

  adoptionDocsRef.current = { attendanceNote, summary, clientCareLetter };

  const adoptablePresent = useMemo(() => {
    const items: { id: string; tab: "attendance" | "summary" | "care_letter"; label: string; status: string }[] = [];
    if (attendanceNote) {
      items.push({
        id: attendanceNote.id,
        tab: "attendance",
        label: getDocumentTypeLabel(attendanceNote.type),
        status: attendanceNote.status,
      });
    }
    if (summary) {
      items.push({
        id: summary.id,
        tab: "summary",
        label: getDocumentTypeLabel(summary.type),
        status: summary.status,
      });
    }
    if (clientCareLetter) {
      items.push({
        id: clientCareLetter.id,
        tab: "care_letter",
        label: getDocumentTypeLabel(clientCareLetter.type),
        status: clientCareLetter.status,
      });
    }
    return items;
  }, [attendanceNote, summary, clientCareLetter]);

  const pendingAdoption = adoptablePresent.filter((d) => d.status !== "approved");
  const allAdoptablesDone = adoptablePresent.length > 0 && pendingAdoption.length === 0;

  // Show Secure Share once the attendance note and client letter are both adopted
  const canSecureShare =
    attendanceNote?.status === 'approved' &&
    summary?.status === 'approved';
  const shareUserRole: "Partner" | "Senior Associate" | "Solicitor" | "Paralegal" =
    authRole === 'partner' || authRole === 'colp' || authRole === 'managing_partner' || authRole === 'admin'
      ? 'Partner'
      : authRole === 'senior_associate'
        ? 'Senior Associate'
        : authRole === 'paralegal'
          ? 'Paralegal'
          : 'Solicitor';

  const attendanceDocType = isMeetingNotes ? 'meeting_notes' : 'attendance_note';
  const needsAttendanceGapRecovery =
    !!attendanceNote &&
    parseReasoningGaps(attendanceNote.content).length === 0 &&
    (attendanceNote.version ?? 1) > 1 &&
    !isDemoMode;

  const transcriptContent = stripRtfToPlainText(transcriptDoc?.content ?? transcript ?? "");

  const requestAdoptDocument = useCallback((document: Document) => {
    if (document.status === "approved") return;
    if (documentBelongsToOtherSession(document, focusSessionId)) return;
    const docGaps = parseReasoningGaps(
      gapContentByDocIdRef.current[document.id] ?? document.content,
    );
    if (docGaps.length > 0) {
      setPendingApprovalDocId(document.id);
    } else {
      const wasReviewed = (document.reasoningGapsFilled ?? 0) > 0;
      approveMutation.mutate({
        documentId: document.id,
        reasoningGapsReviewed: wasReviewed,
      });
    }
  }, [approveMutation, focusSessionId]);

  const handleReviewShortcut = useCallback(
    (action: DocumentReviewShortcutAction) => {
      if (editingDocId) return;

      const availableTabs = [
        attendanceNote ? "attendance" : null,
        summary ? "summary" : null,
        transcriptContent ? "transcript" : null,
        clientCareLetter ? "care_letter" : null,
      ].filter(Boolean) as string[];

      if (action === "nextTab" || action === "prevTab") {
        if (availableTabs.length < 2) return;
        const idx = Math.max(0, availableTabs.indexOf(activeTab));
        const next =
          action === "nextTab"
            ? availableTabs[(idx + 1) % availableTabs.length]
            : availableTabs[(idx - 1 + availableTabs.length) % availableTabs.length];
        if (next) setActiveTab(next);
        return;
      }

      if (action === "nextUnadopted") {
        const next = getFirstPendingAdoptionTab(pendingAdoption, activeTab);
        if (next) {
          setActiveTab(next);
        } else {
          toast({
            title: "Nothing left to adopt",
            description: "All documents on this matter are already adopted.",
            duration: 4000,
          });
        }
        return;
      }

      if (action === "adopt") {
        if (approveMutation.isPending) return;
        const doc =
          activeTab === "attendance"
            ? attendanceNote
            : activeTab === "summary"
              ? summary
              : activeTab === "care_letter"
                ? clientCareLetter
                : undefined;
        if (!doc || doc.status === "approved") return;
        if (pendingApprovalDocId === doc.id) {
          approveMutation.mutate({
            documentId: doc.id,
            reasoningGapsReviewed: false,
          });
          return;
        }
        requestAdoptDocument(doc);
      }
    },
    [
      editingDocId,
      attendanceNote,
      summary,
      clientCareLetter,
      transcriptContent,
      activeTab,
      pendingAdoption,
      approveMutation,
      pendingApprovalDocId,
      requestAdoptDocument,
      toast,
    ],
  );

  useDocumentReviewShortcuts(true, handleReviewShortcut);

  const { data: attendanceVersionsForGaps = [] } = useQuery<DocumentVersion[]>({
    queryKey: ['/api/cases', caseId, 'document-versions', attendanceDocType, 'gap-recovery'],
    queryFn: async () => {
      const res = await fetch(`/api/cases/${caseId}/document-versions/${attendanceDocType}`, { credentials: 'include' });
      if (!res.ok) return [];
      return res.json();
    },
    enabled: !!caseId && needsAttendanceGapRecovery,
  });

  const gapContentByDocId = useMemo(() => {
    const map: Record<string, string> = {};
    for (const d of documents) {
      map[d.id] = d.content;
    }
    if (attendanceNote) {
      map[attendanceNote.id] = resolveGapContent(attendanceNote.content, attendanceVersionsForGaps);
    }
    return map;
  }, [documents, attendanceNote, attendanceVersionsForGaps]);

  gapContentByDocIdRef.current = gapContentByDocId;

  // Heal TipTap-escaped markers back to canonical HTML comments so the gap button stays wired.
  useEffect(() => {
    if (isDemoMode) return;
    for (const doc of documents) {
      if (healedMarkersRef.current.has(doc.id)) continue;
      const needsHeal =
        /&lt;!--\s*REASONING_GAP/.test(doc.content) || /\{\{RGAP:/.test(doc.content);
      if (!needsHeal) continue;
      const normalized = normalizeReasoningGapMarkers(doc.content);
      if (normalized === doc.content) continue;
      healedMarkersRef.current.add(doc.id);
      apiRequest('PATCH', `/api/documents/${doc.id}`, { content: normalized, silent: true })
        .then(() => {
          queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/documents`] });
        })
        .catch(() => {
          healedMarkersRef.current.delete(doc.id);
        });
    }
  }, [documents, caseId, isDemoMode]);

  // Taken from the document itself, so it always names the session the document came from.
  const getSessionLabel = (doc: Document | undefined): string | null => {
    if (!doc || !sessions || sessions.length === 0) return null;
    if (!doc.meetingSessionId) return sessions.length > 1 ? "Matter document" : null;
    return sessionIdentityLabel(doc.meetingSessionId, sessions, RECORDING_TYPE_LABELS as Record<string, string>);
  };

  const attendanceNoteSessionLabel = getSessionLabel(attendanceNote);
  const summarySessionLabel = getSessionLabel(summary);

  const sessionsChronological = [...(sessions || [])].sort(
    (a, b) => new Date(a.startedAt ?? 0).getTime() - new Date(b.startedAt ?? 0).getTime(),
  );
  const focusedSession = focusSessionId
    ? sessionsChronological.find((s) => s.id === focusSessionId) ?? null
    : sessionsChronological.length === 1
      ? sessionsChronological[0]
      : null;
  const focusedSessionIndex = focusedSession
    ? sessionsChronological.findIndex((s) => s.id === focusedSession.id) + 1
    : 0;
  const focusedSessionLabel = focusedSession
    ? focusedSession.sessionTitle ||
      RECORDING_TYPE_LABELS[focusedSession.recordingType as RecordingType] ||
      focusedSession.recordingType
    : null;
  // A session with nothing produced yet shows only its own notice: no empty document tabs
  // that would suggest a note type or a client letter it may never have.
  const sessionAwaitingDocuments = !!(focusSessionId && focusedSession && !attendanceNote && !summary);
  const hideDocumentTabs = sessionAwaitingDocuments && !transcriptContent.trim();
  // Internal meetings and file notes never produce a client letter, so their view has no
  // Client Letter tab (they show meeting notes, not an attendance note).
  const showClientLetterTab = isClientMatter && !viewedSessionIsInternal;
  // Handwritten pages for the meeting on screen (shared/ink.ts).
  const { data: inkPagesData } = useQuery<InkPageView[]>({
    queryKey: focusedSession ? inkSessionKey(caseId, focusedSession.id) : ["ink-none"],
    enabled: !!focusedSession,
  });
  const inkPageCount = Array.isArray(inkPagesData) ? inkPagesData.length : 0;
  const showHandwrittenTab = !!focusedSession && inkPageCount > 0;
  const documentTabCount =
    2 + (showClientLetterTab ? 1 : 0) + (isClientMatter && clientCareLetter ? 1 : 0) + (showHandwrittenTab ? 1 : 0);
  const focusedSessionDate = focusedSession?.startedAt
    ? new Date(focusedSession.startedAt).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : null;
  
  // Secondary action under document title when awaiting review
  const DocumentPrimaryActions = ({ document }: { document?: Document }) => {
    if (!document) return null;
    const isEditingThis = editingDocId === document.id;
    if (isEditingThis) return null;

    const canEdit = document.status === "draft";
    if (!canEdit) return null;

    return (
      <div className="flex items-center gap-2 flex-wrap px-6 pb-3" data-testid="document-primary-actions">
        <Button
          size="sm"
          variant="outline"
          onClick={() => startEditing(document)}
          className="gap-1"
          data-testid="button-edit-document"
        >
          <Edit className="w-3 h-3" />
          Edit Document
        </Button>
        {(document.type === "attendance_note" || document.type === "meeting_notes" || document.type === "summary" || document.type === "client_letter") && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => setCorrectionTarget({ documentId: document.id, selectedText: "" })}
            className="gap-1"
            data-testid="button-correct-document"
          >
            <PenLine className="w-3 h-3" />
            Make Correction
          </Button>
        )}
      </div>
    );
  };

  // Helper component for document status and actions
  const DocumentStatusActions = ({ document }: { document?: Document }) => {
    if (!document) return null;

    const isApproved = document.status === 'approved';
    const isApproving = approveMutation.isPending;
    const isUnlocking = unlockMutation.isPending;
    const isEditing = editMutation.isPending;
    const docGaps = parseReasoningGaps(gapContentByDocId[document.id] ?? document.content);
    const gapCount = docGaps.length;
    const isGapPanelOpen = showGapPanel === document.id;

    const formatApprovalDate = (dateString: string) => {
      const date = new Date(dateString);
      return date.toLocaleString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    };

    const handleApproveClick = () => {
      requestAdoptDocument(document);
    };
    // Backstop: never adopt a document from a session other than the one on screen.
    const fromOtherSession = documentBelongsToOtherSession(document, focusSessionId);
    const ownSessionNumber =
      document.meetingSessionId && (sessions?.length ?? 0) > 1
        ? [...(sessions || [])]
            .sort((a, b) => new Date(a.startedAt ?? 0).getTime() - new Date(b.startedAt ?? 0).getTime())
            .findIndex((s) => s.id === document.meetingSessionId) + 1
        : 0;

    return (
      <div className="flex flex-col items-end gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <Badge variant="outline" data-testid="badge-version">
            Version {document.version}
          </Badge>
          {gapCount > 0 && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (isDemoMode) {
                      // Showroom: jump straight to the flagged chip itself - the shared
                      // advice-sentence matcher (scrollToReasoningGap) can match the chip's
                      // own rendered text as "the advice", scrolling to itself instead of
                      // the surrounding passage. Skip it and the real edit/suggest panel.
                      scrollToReasoningGapChip(0);
                      return;
                    }
                    const opening = showGapPanel !== document.id;
                    setShowGapPanel(opening ? document.id : null);
                    if (opening && docGaps[0]) {
                      // Wait for panel layout (mobile stacks above the note) then jump once.
                      // A second jump mid-scroll parked the highlight under the tab bar.
                      window.setTimeout(() => scrollToReasoningGap(docGaps[0], 0), 180);
                    }
                  }}
                  className={cn(
                    "gap-1.5 border-amber-500/70 bg-amber-50 text-amber-800 shadow-sm",
                    "hover:bg-amber-100 hover:text-amber-900",
                    "dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-600 dark:hover:bg-amber-950/70",
                    isGapPanelOpen && "ring-2 ring-amber-500/50",
                  )}
                  data-testid="button-gap-indicator"
                  aria-pressed={isGapPanelOpen}
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {gapCount} reasoning gap{gapCount !== 1 ? 's' : ''}
                </Button>
              </TooltipTrigger>
              <TooltipContent>Open the reasoning gaps panel and jump to the related advice in the note</TooltipContent>
            </Tooltip>
          )}
          {isApproved ? (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Badge variant="default" className="gap-1" data-testid="badge-status-approved">
                    <Lock className="w-3 h-3" data-testid="icon-lock" />
                    Approved
                  </Badge>
                </TooltipTrigger>
                <TooltipContent>
                  <div className="text-xs">
                    <p className="font-semibold">Document Locked</p>
                    <p className="text-muted-foreground">This document is final and cannot be edited</p>
                  </div>
                </TooltipContent>
              </Tooltip>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => unlockMutation.mutate({ documentId: document.id })}
                disabled={isUnlocking}
                className="gap-1"
                data-testid="button-unlock-document"
              >
                <Unlock className="w-3 h-3" />
                Edit Final Document
              </Button>
              {document.version > 1 && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setShowVersionDiff(prev => prev === document.type ? null : document.type)}
                      className="gap-1"
                      data-testid="button-compare-versions"
                    >
                      <GitCompareArrows className="w-3 h-3" />
                      Compare Versions
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Compare different versions of this document</TooltipContent>
                </Tooltip>
              )}
            </>
          ) : (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Badge variant="destructive" className="gap-1" data-testid="badge-status-draft">
                    <AlertCircle className="w-3 h-3" data-testid="icon-awaiting-review" />
                    Awaiting Review
                  </Badge>
                </TooltipTrigger>
                <TooltipContent>
                  <div className="text-xs">
                    <p className="font-semibold">Review Required</p>
                    <p className="text-muted-foreground">This document needs your professional review and approval</p>
                  </div>
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="sm"
                    variant="default"
                    onClick={handleApproveClick}
                    disabled={isApproving || isEditing || fromOtherSession}
                    className="gap-1.5 font-medium shadow-sm h-auto min-h-8 py-1.5 whitespace-normal text-left"
                    data-testid="button-approve-document"
                  >
                    <CheckCircle className="w-3.5 h-3.5 shrink-0" />
                    {useShortAdoptLabel
                      ? (ownSessionNumber > 0 ? `I Adopt (session ${ownSessionNumber})` : "I Adopt")
                      : (ownSessionNumber > 0
                          ? `I have reviewed and adopt this note (session ${ownSessionNumber})`
                          : "I have reviewed and adopt this note")}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {fromOtherSession
                    ? "This document belongs to a different session. Open that session to adopt it."
                    : "Adopt this document (Ctrl+Enter)"}
                </TooltipContent>
              </Tooltip>
            </>
          )}
        </div>
        {/* Soft approval gate banner - hidden in demo mode */}
        {pendingApprovalDocId === document.id && !isApproved && !isDemoMode && (
          <div className="w-full mt-2 p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 rounded-md" data-testid="banner-approval-gap-gate">
            <p className="text-xs font-semibold text-amber-800 dark:text-amber-300 mb-1">
              {gapCount} reasoning gap{gapCount !== 1 ? 's' : ''} not yet reviewed
            </p>
            <p className="text-xs text-amber-700 dark:text-amber-400 mb-2">
              You may adopt as-is or review the gaps first.
            </p>
            <div className="flex items-center gap-2 flex-wrap">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setShowGapPanel(document.id);
                  setPendingApprovalDocId(null);
                }}
                data-testid="button-review-gaps-now"
              >
                Review now
              </Button>
              <Button
                size="sm"
                variant="default"
                onClick={() => {
                  // false = gaps were NOT reviewed before adoption (compliance record of bypass)
                  approveMutation.mutate({ documentId: document.id, reasoningGapsReviewed: false });
                }}
                disabled={isApproving}
                data-testid="button-approve-anyway"
              >
                Adopt anyway
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setPendingApprovalDocId(null)}
                data-testid="button-cancel-approval-gate"
              >
                Cancel
              </Button>
            </div>
          </div>
        )}
        {isApproved && document.approvedAt && (
          <div className="text-xs text-muted-foreground" data-testid="text-approval-metadata">
            Approved {formatApprovalDate(document.approvedAt)}
            {document.approvalComment && (
              <span className="ml-1">• {document.approvalComment}</span>
            )}
          </div>
        )}
      </div>
    );
  };

  const DocumentAcknowledgementAction = ({
    document,
    testIdPrefix,
  }: {
    document?: Document;
    testIdPrefix: string;
  }) => {
    if (!document) return null;
    if (document.acknowledgedAt) {
      return (
        <Tooltip>
          <TooltipTrigger asChild>
            <Badge variant="default" className="gap-1 bg-green-600" data-testid={`badge-acknowledged-${testIdPrefix}`}>
              <MailCheck className="w-3 h-3" />
              Acknowledged
            </Badge>
          </TooltipTrigger>
          <TooltipContent>
            Acknowledged on {new Date(document.acknowledgedAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
            {document.acknowledgedByEmail ? ` by ${document.acknowledgedByEmail}` : ''}
          </TooltipContent>
        </Tooltip>
      );
    }
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            size="sm"
            variant="outline"
            onClick={() => startRequestAcknowledgement(document.id)}
            disabled={requestAcknowledgementMutation.isPending}
            className="gap-1"
            data-testid={`button-request-acknowledgement-${testIdPrefix}`}
          >
            <Mail className="w-3 h-3" />
            {requestAcknowledgementMutation.isPending && pendingAckDocumentId === document.id
              ? "Sending..."
              : "Request Acknowledgement"}
          </Button>
        </TooltipTrigger>
        <TooltipContent>Send client a secure link to read and confirm this letter</TooltipContent>
      </Tooltip>
    );
  };

  const hasAnyDocument = documents.length > 0 || transcriptContent || textNotes;

  // If case is still pending and no documents, show placeholder
  if (status === 'pending' && !hasAnyDocument) {
    return (
      <div className="space-y-6" data-testid="container-document-viewer">
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-12">
            <FileSearch className="w-12 h-12 text-muted-foreground mb-4" />
            <h3 className="text-lg font-semibold text-foreground mb-2">No Documents Yet</h3>
            <p className="text-sm text-muted-foreground text-center max-w-md">
              {textNotes 
                ? 'Meeting to Matter will produce documents from your meeting notes.' 
                : 'Record the meeting and Meeting to Matter will produce the attendance note for you.'}
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Focus mode: exit with Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && focusMode) setFocusMode(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [focusMode]);

  const handlePrint = () => {
    setShowPrintModal(true);
  };

  const handlePrintDocuments = async (selectedDocs: string[]): Promise<boolean> => {
    if (selectedDocs.length === 0) {
      toast({
        title: "No Documents Selected",
        description: "Please select at least one document to print",
        variant: "destructive",
        duration: 6000,
      });
      return false;
    }

    const unadoptedTypes = getUnadoptedDocumentTypes(selectedDocs, documents);
    if (unadoptedTypes.length > 0) {
      toast({
        title: "Adoption required",
        description: adoptionRequiredMessage(unadoptedTypes, "print"),
        variant: "destructive",
        duration: 6000,
      });
      return false;
    }

    try {
      const content: Parameters<typeof printDocuments>[0] = {
        caseTitle,
        clientName,
        matterReference,
        createdAt,
        documentType: selectedDocs.length === 1 ? selectedDocs[0] : "full_case",
        firmName: firmProfile?.firmName || undefined,
      };

      if (selectedDocs.includes("attendance_note") || selectedDocs.includes("meeting_notes")) {
        if (attendanceNote?.content) {
          content.attendanceNote = attendanceNote.content;
        }
      }

      if (selectedDocs.includes("summary")) {
        const summaryContent = summary?.content || textNotes;
        if (summaryContent) {
          content.summary = summaryContent;
        }
      }

      if (selectedDocs.includes("client_care_letter")) {
        if (clientCareLetter?.content) {
          content.clientCareLetter = clientCareLetter.content;
        }
      }

      if (selectedDocs.includes("transcript")) {
        if (transcriptContent) {
          content.transcript = transcriptContent;
        }
      }

      const hasAnyContent =
        content.attendanceNote || content.summary || content.clientCareLetter || content.transcript;
      if (!hasAnyContent) {
        toast({
          title: "No Content Available",
          description: "The selected documents don't have any content to print yet",
          variant: "destructive",
          duration: 6000,
        });
        return false;
      }

      await printDocuments(content);
      return true;
    } catch (error) {
      console.error("Print failed:", error);
      toast({
        title: "Print Failed",
        description: "Failed to prepare documents for printing. Please try again.",
        variant: "destructive",
        duration: 6000,
      });
      return false;
    }
  };

  const zoomLevels = [75, 100, 125, 150];

  // Measure sticky header height for nested sticky elements using ResizeObserver
  const [headerHeight, setHeaderHeight] = useState(80);
  // Measure the sticky Documents header whenever it mounts or resizes. It can mount after the
  // first render (loading states), so a one-off effect left the height at its 80px guess and the
  // editing toolbar stuck hidden behind the header while scrolling.
  const headerObserver = useRef<ResizeObserver | null>(null);
  const stickyHeaderRef = useCallback((element: HTMLDivElement | null) => {
    headerObserver.current?.disconnect();
    headerObserver.current = null;
    if (!element) return;
    // Not pinned (phones): nothing sits above the editing toolbar, so it sticks at the top.
    const measure = () =>
      setHeaderHeight(getComputedStyle(element).position === "sticky" ? element.getBoundingClientRect().height : 0);
    measure();
    headerObserver.current = new ResizeObserver(measure);
    headerObserver.current.observe(element);
  }, []);
  useEffect(() => () => headerObserver.current?.disconnect(), []);

  return (
    <div 
      // overflow-x-clip (not hidden): hidden forces overflow-y to auto and creates a
      // scroll container, which breaks position:sticky on the Reasoning Gaps panel.
      className={`space-y-6 min-w-0 max-w-full overflow-x-clip ${focusMode ? 'fixed inset-0 z-[100] bg-background overflow-auto p-8 print:p-0' : ''}`}
      data-testid="container-document-viewer"
      style={{ '--doc-header-height': `${headerHeight}px` } as CSSProperties}
    >
      {selectionOffer && !editingDocId && (
        <form
          data-testid="selection-correction"
          className="fixed z-50 flex h-10 items-center gap-0.5 rounded-md border border-border bg-popover px-1 shadow-md"
          style={{ top: selectionOffer.top, left: selectionOffer.left }}
          onSubmit={(event) => {
            event.preventDefault();
            void proposeSelection();
          }}
        >
          <Pencil className="ml-2 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <input
            value={selectionInstruction}
            onChange={(event) => setSelectionInstruction(event.target.value)}
            placeholder="Ask for changes"
            className="h-8 w-52 bg-transparent px-2 text-sm text-foreground outline-none placeholder:text-muted-foreground"
            data-testid="input-selection-correction"
          />
          <Button
            type="submit"
            size="icon"
            variant="ghost"
            className="h-7 w-7"
            disabled={selectionPending || selectionInstruction.trim().length < 8}
            data-testid="button-correct-selection"
            aria-label="Ask for changes"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </Button>
        </form>
      )}
      {focusMode && (
        <div className="fixed top-4 right-4 z-[110] print:hidden">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                onClick={() => setFocusMode(false)}
                className="h-9 w-9 bg-background/75 backdrop-blur-sm border-border/50 text-muted-foreground hover:text-foreground shadow-sm"
                data-testid="button-exit-focus-mode"
                aria-label="Exit Focus Mode"
              >
                <Minimize2 className="w-4 h-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Exit Focus Mode (Esc)</TooltipContent>
          </Tooltip>
        </div>
      )}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full min-w-0 max-w-full">
        {/* Phones: the panel scrolls away with the page, so the note gets the whole screen to read. */}
        <div ref={stickyHeaderRef} data-doc-sticky-chrome="" className={`relative lg:sticky lg:top-0 z-40 pt-1 pb-3 ${focusMode ? 'print:hidden' : ''}`}>
          <div className="rounded-2xl border border-border/60 bg-card/95 backdrop-blur-sm shadow-sm px-4 pt-4 pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-xl sm:text-2xl font-semibold">Documents</h2>
                {focusedSession && sessionsChronological.length > 0 && (
                  <Badge
                    variant="outline"
                    className="text-xs no-default-hover-elevate no-default-active-elevate"
                    data-testid="badge-documents-session-position"
                  >
                    Session {focusedSessionIndex}/{sessionsChronological.length}
                  </Badge>
                )}
                {/* Master Record badge */}
                {(attendanceNote?.status === 'approved' || summary?.status === 'approved') && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Badge variant="default" className="gap-1 bg-emerald-600 hover:bg-emerald-700 text-white text-xs" data-testid="badge-master-record">
                        <Shield className="w-3 h-3" />
                        Master Record
                      </Badge>
                    </TooltipTrigger>
                    <TooltipContent className="max-w-xs">
                      <p className="text-xs font-semibold">LegalNote is the Master Record</p>
                      <p className="text-xs text-muted-foreground mt-1">This document has been approved and locked. All exports are working copies only. The authoritative version and full audit trail are held here.</p>
                    </TooltipContent>
                  </Tooltip>
                )}
              </div>
              {focusedSessionLabel ? (
                <p className="text-xs text-muted-foreground mt-1" data-testid="text-documents-session-context">
                  {focusedSessionLabel}
                  {focusedSessionDate ? ` · ${focusedSessionDate}` : ''}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground mt-1 sm:hidden">Export documents below</p>
              )}
            </div>
            {hasAnyDocument && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2 flex-wrap flex-shrink-0 justify-end">
                  {/* Zoom controls */}
                  <div className="hidden sm:flex items-center gap-1 border border-border rounded-md px-1">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setZoom(z => Math.max(75, z - 25))} disabled={zoom <= 75}>
                          <ZoomOut className="w-3 h-3" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Zoom out</TooltipContent>
                    </Tooltip>
                    <span className="text-xs text-muted-foreground w-8 text-center">{zoom}%</span>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setZoom(z => Math.min(150, z + 25))} disabled={zoom >= 150}>
                          <ZoomIn className="w-3 h-3" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Zoom in</TooltipContent>
                    </Tooltip>
                  </div>
                  {activeTab !== 'transcript' && activeDocForComments && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button 
                          size="icon" 
                          variant={showComments ? 'secondary' : 'ghost'} 
                          onClick={() => setShowComments(s => !s)} 
                          data-testid="button-toggle-comments"
                          className="hidden sm:flex relative"
                        >
                          <MessageSquare className="w-4 h-4" />
                          {commentsData.filter(c => !c.resolved).length > 0 && (
                            <span className="absolute -top-1 -right-1 bg-primary text-primary-foreground text-[10px] rounded-full w-4 h-4 flex items-center justify-center">
                              {commentsData.filter(c => !c.resolved).length}
                            </span>
                          )}
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Comments</TooltipContent>
                    </Tooltip>
                  )}
                  {pendingAdoption.length === 0 && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button size="icon" variant="ghost" onClick={handlePrint} data-testid="button-print" className="hidden sm:flex">
                          <Printer className="w-4 h-4" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Print documents</TooltipContent>
                    </Tooltip>
                  )}
                  {/* Page View / Draft toggle - only visible outside transcript and edit modes */}
                  {activeTab !== 'transcript' && !editingDocId && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          size="icon"
                          variant={pageViewMode ? 'secondary' : 'ghost'}
                          onClick={() => setPageViewMode(m => !m)}
                          data-testid="button-page-view-toggle"
                          className="hidden lg:flex"
                        >
                          {pageViewMode ? <Pencil className="w-4 h-4" /> : <BookOpen className="w-4 h-4" />}
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>{pageViewMode ? 'Switch to Draft View' : 'Page View'}</TooltipContent>
                    </Tooltip>
                  )}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        size="icon"
                        variant={focusMode ? 'secondary' : 'ghost'}
                        onClick={() => setFocusMode(f => !f)}
                        data-testid="button-focus-mode"
                        className={cn(
                          "hidden sm:flex",
                          focusMode && "bg-accent/15 text-accent hover:bg-accent/20 hover:text-accent",
                        )}
                        aria-pressed={focusMode}
                      >
                        {focusMode ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{focusMode ? 'Exit Focus Mode (Esc)' : 'Focus Mode'}</TooltipContent>
                  </Tooltip>
                  {pendingAdoption.length > 0 ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="gap-1.5 text-muted-foreground"
                          data-testid="button-document-overflow"
                        >
                          <MoreHorizontal className="w-4 h-4" />
                          <span className="hidden sm:inline">More</span>
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-52">
                        <DropdownMenuItem onClick={handleExport} data-testid="menu-download-working-copy">
                          <FileDown className="w-4 h-4 mr-2" />
                          Download Working Copy
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={handlePrint} data-testid="menu-print">
                          <Printer className="w-4 h-4 mr-2" />
                          Print
                        </DropdownMenuItem>
                        {canSecureShare && (
                          <DropdownMenuItem onClick={() => setShowShareModal(true)} data-testid="menu-secure-share">
                            <Share2 className="w-4 h-4 mr-2" />
                            Secure Share
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : (
                    <>
                      {canSecureShare && (
                        <Button
                          variant="outline"
                          onClick={() => setShowShareModal(true)}
                          className="gap-2 flex-1 sm:flex-initial"
                          data-testid="button-secure-share"
                        >
                          <Share2 className="w-4 h-4" />
                          <span className="hidden sm:inline">Secure Share</span>
                          <span className="sm:hidden">Share</span>
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        onClick={handleExport}
                        className="gap-2 flex-1 sm:flex-initial"
                        data-testid="button-export"
                      >
                        <FileDown className="w-4 h-4" />
                        <span className="hidden sm:inline">Download Working Copy</span>
                        <span className="sm:hidden">Export</span>
                      </Button>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
          {(pendingAdoption.length > 0 || allAdoptablesDone) && (
            <div
              className={cn(
                "mb-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg border px-3 py-2 text-sm",
                pendingAdoption.length > 0
                  ? "border-amber-300/80 bg-amber-50/80 dark:border-amber-700/60 dark:bg-amber-950/25"
                  : "border-emerald-300/70 bg-emerald-50/80 dark:border-emerald-800/50 dark:bg-emerald-950/20",
              )}
              data-testid="review-checklist-strip"
            >
              {pendingAdoption.length > 0 ? (
                <>
                  <span className="font-medium text-amber-900 dark:text-amber-200" data-testid="text-adoption-remaining">
                    {pendingAdoption.length} document{pendingAdoption.length === 1 ? "" : "s"} to adopt
                  </span>
                  <span className="text-amber-700/70 dark:text-amber-400/70" aria-hidden>
                    ·
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {pendingAdoption.map((item, index) => (
                      <span key={item.id} className="inline-flex items-center gap-1.5">
                        {index > 0 && (
                          <span className="text-amber-700/50 dark:text-amber-500/50" aria-hidden>
                            ·
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => setActiveTab(item.tab)}
                          className={cn(
                            "rounded-md px-1.5 py-0.5 text-xs font-medium transition-colors",
                            activeTab === item.tab
                              ? "bg-amber-200/80 text-amber-950 dark:bg-amber-800/50 dark:text-amber-100"
                              : "text-amber-800 hover:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-900/40",
                          )}
                          data-testid={`checklist-doc-${item.tab}`}
                        >
                          {item.label}
                        </button>
                      </span>
                    ))}
                  </div>
                  <span
                    className="ml-auto hidden sm:inline text-[10px] text-amber-700/60 dark:text-amber-400/50 tabular-nums"
                    title="Ctrl+Enter adopt · Ctrl+] / Ctrl+[ tabs · Ctrl+. next to adopt"
                    data-testid="text-review-shortcuts-hint"
                  >
                    Ctrl+Enter · Ctrl+] · Ctrl+.
                  </span>
                </>
              ) : (
                <>
                  <CheckCircle className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <span className="font-medium text-emerald-900 dark:text-emerald-200" data-testid="text-adoption-complete">
                    All documents adopted
                  </span>
                  {onLogTime && (
                    <>
                      <span className="text-emerald-700/60 dark:text-emerald-500/60" aria-hidden>
                        ·
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={onLogTime}
                        className="h-7 gap-1.5 border-emerald-400/60 bg-background/60 text-emerald-900 hover:bg-emerald-100/80 dark:text-emerald-100"
                        data-testid="button-log-time-after-adopt"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        Log time
                      </Button>
                    </>
                  )}
                </>
              )}
            </div>
          )}
          <TabsList className={cn(
            "grid w-full h-auto rounded-xl",
            // Four tabs on a phone sit two by two, so each keeps its full name.
            documentTabCount === 5 ? 'grid-cols-3 sm:grid-cols-5' : documentTabCount === 4 ? 'grid-cols-2 sm:grid-cols-4' : documentTabCount === 3 ? 'grid-cols-3' : 'grid-cols-2',
            // Last, so it wins over the tab bar's own display class.
            hideDocumentTabs && "hidden",
          )}>
            <TabsTrigger value="attendance" data-testid="tab-attendance" disabled={!attendanceNote} className="gap-1.5 text-xs sm:text-sm px-2 py-2.5 h-auto rounded-lg whitespace-normal leading-tight">
              <ReviewStatusDot
                status={getDocumentReviewStatus(attendanceNote, {
                  isEditing: !!attendanceNote && editingDocId === attendanceNote.id,
                  isGapPanelOpen: !!attendanceNote && showGapPanel === attendanceNote.id,
                })}
                testId="tab-attendance-review-status"
              />
              {isMeetingNotes ? (
                <>
                  Meeting Notes
                </>
              ) : (
                <>
                  Attendance Note
                </>
              )}
            </TabsTrigger>
            {showClientLetterTab && (
            <TabsTrigger value="summary" data-testid="tab-summary" className="gap-1.5 text-xs sm:text-sm px-2 py-2.5 h-auto rounded-lg whitespace-normal leading-tight">
              <ReviewStatusDot
                status={getDocumentReviewStatus(summary, {
                  isEditing: !!summary && editingDocId === summary.id,
                  isGapPanelOpen: !!summary && showGapPanel === summary.id,
                })}
                testId="tab-summary-review-status"
              />
              Client Letter
            </TabsTrigger>
            )}
            <TabsTrigger value="transcript" data-testid="tab-transcript" disabled={!transcriptContent} className="text-xs sm:text-sm px-2 py-2.5 h-auto rounded-lg whitespace-normal leading-tight">
              Transcript
            </TabsTrigger>
            {showHandwrittenTab && (
              <TabsTrigger value="handwritten" data-testid="tab-handwritten" className="text-xs sm:text-sm px-2 py-2.5 h-auto rounded-lg whitespace-normal leading-tight">
                Handwritten
              </TabsTrigger>
            )}
            {isClientMatter && clientCareLetter && (
              <TabsTrigger value="care_letter" data-testid="tab-care-letter" className="gap-1.5 text-xs sm:text-sm px-2 py-2.5 h-auto rounded-lg whitespace-normal leading-tight">
                <ReviewStatusDot
                  status={getDocumentReviewStatus(clientCareLetter, {
                    isEditing: editingDocId === clientCareLetter.id,
                    isGapPanelOpen: showGapPanel === clientCareLetter.id,
                  })}
                  testId="tab-care-letter-review-status"
                />
                Care Letter
              </TabsTrigger>
            )}
          </TabsList>
          </div>
        </div>

        {sessionAwaitingDocuments && focusedSession && (
          <Card className="mt-6 border-dashed" data-testid="card-session-not-processed">
            <CardContent className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 py-6">
              <div>
                <p className="font-semibold text-foreground">
                  {sessionIdentityLabel(focusedSession.id, sessions || [], RECORDING_TYPE_LABELS as Record<string, string>)}
                </p>
                <p className="text-sm text-muted-foreground mt-1">
                  {focusedSession.status === "processing"
                    ? "This session is being processed. Its documents appear here when they are ready."
                    : "This session has not been processed yet, so it has no documents of its own. Other sessions' documents are under those sessions."}
                </p>
              </div>
              {onProcessSession && focusedSession.status !== "processing" && (
                <Button
                  size="sm"
                  className="gap-1.5 shrink-0"
                  onClick={() => onProcessSession(focusedSession.id)}
                  disabled={processSessionPending}
                  data-testid="button-process-session"
                >
                  {processSessionPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  Process this session
                </Button>
              )}
              {focusedSession.status !== "processing" && (
                <Button asChild size="sm" variant="outline" className="gap-1.5 shrink-0">
                  <a href={`/write?caseId=${caseId}&sessionId=${focusedSession.id}`} data-testid="link-session-write">Write handwritten notes</a>
                </Button>
              )}
            </CardContent>
          </Card>
        )}

        {focusedSession && hideDocumentTabs && inkPageCount > 0 && (
          <div className="mt-6">
            <HandwrittenPanel caseId={caseId} sessionId={focusedSession.id} hasNote={false} onSeek={onTranscriptTimestampClick} />
          </div>
        )}

        {showHandwrittenTab && focusedSession && !hideDocumentTabs && (
          <TabsContent value="handwritten" className="mt-6">
            <HandwrittenPanel
              caseId={caseId}
              sessionId={focusedSession.id}
              hasNote={!!attendanceNote || !!transcriptContent.trim()}
              onSeek={onTranscriptTimestampClick}
            />
          </TabsContent>
        )}

        <TabsContent value="attendance" className={cn("mt-6", hideDocumentTabs && "hidden")}>
          {attendanceNote?.status === 'draft' && pendingAdoption.length === 0 && !dismissedReviewBanners.has('attendance') && (
            <div className="mb-4 p-4 bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 rounded-md" data-testid="banner-review-required-attendance">
              <div className="flex items-start gap-3">
                <Eye className="w-5 h-5 text-amber-600 dark:text-amber-400 mt-0.5 flex-shrink-0" />
                <div className="flex-1">
                  <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">Review Required</p>
                  <p className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">This document has been produced and requires your professional review before it can be approved or shared with clients.</p>
                </div>
                <Button size="icon" variant="ghost" className="flex-shrink-0 h-6 w-6" onClick={() => setDismissedReviewBanners(prev => new Set(prev).add('attendance'))} data-testid="button-dismiss-review-attendance">
                  <X className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          )}
          {(showVersionDiff === 'attendance_note' || showVersionDiff === 'meeting_notes') && (
            <div className="mb-4">
              <VersionDiffViewer
                caseId={caseId}
                documentType={showVersionDiff}
                onClose={() => setShowVersionDiff(null)}
              />
            </div>
          )}
          <div className={`flex gap-4 items-start min-w-0 max-w-full ${showComments || (attendanceNote && showGapPanel === attendanceNote.id) ? 'flex-col-reverse lg:flex-row' : ''}`}>
            <Card className={cn(
              showComments || (attendanceNote && showGapPanel === attendanceNote.id) ? 'flex-1' : 'w-full',
              'ln-doc-card min-w-0 max-w-full overflow-x-clip overscroll-x-none',
            )} data-testid="attendance-note-card" data-correction-document-id={attendanceNote?.status === "draft" ? attendanceNote.id : undefined}>
              <CardHeader>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <CardTitle>{isMeetingNotes ? 'Meeting Notes' : 'Attendance Note'}</CardTitle>
                    {attendanceNoteSessionLabel && (
                      <Badge variant="outline" className="text-xs no-default-hover-elevate no-default-active-elevate" data-testid="badge-doc-session-attendance">
                        {attendanceNoteSessionLabel}
                      </Badge>
                    )}
                  </div>
                  <DocumentStatusActions document={attendanceNote} />
                </div>
              </CardHeader>
              <DocumentPrimaryActions document={attendanceNote} />
              {attendanceNote && correctionTarget?.documentId === attendanceNote.id && (
                <NoteCorrectionPanel
                  caseId={caseId}
                  documentId={attendanceNote.id}
                  selectedText={correctionTarget.selectedText}
                  instructionsAlreadyTaken={!isClientMatter || instructionStatus === "instructed"}
                  noteContent={attendanceNote.content}
                  lastRole={lastRoleByDocument[attendanceNote.id]}
                  onClose={() => setCorrectionTarget(null)}
                  onProposed={(proposals, unplacedCount, role) => {
                    if (role) setLastRoleByDocument((current) => ({ ...current, [attendanceNote.id]: role }));
                    beginCorrection(attendanceNote, proposals, unplacedCount);
                  }}
                />
              )}
              {coerceVerificationWarnings(attendanceNote?.verificationWarnings).length > 0 && attendanceNote && (
                <VerificationWarningPanel
                  warnings={attendanceNote.verificationWarnings}
                  testIdPrefix="attendance"
                  documentStatus={attendanceNote.status}
                  isDemoMode={isDemoMode}
                  onViewInNote={(w) => handleVerificationViewInNote(w, "attendance-note-card", "attendance")}
                  onSearchTranscript={handleVerificationSearchTranscript}
                  onEditStatement={(w) => {
                    handleVerificationViewInNote(w, "attendance-note-card", "attendance");
                    startEditing(attendanceNote);
                  }}
                  onResolve={({ warningId, disposition, reason }) =>
                    resolveVerificationWarningMutation.mutate({
                      documentId: attendanceNote.id,
                      warningId,
                      disposition,
                      reason,
                    })
                  }
                  isResolving={resolveVerificationWarningMutation.isPending}
                />
              )}
              <CardContent className="p-0">
                {attendanceNote ? (
                  <EditableDocumentContent 
                    document={attendanceNote}
                    isEditing={editingDocId === attendanceNote.id}
                    editContent={editContent}
                    onEditContentChange={handleEditContentChange}
                    onCancelEditing={cancelEditing}
                    onSaveEdits={saveEdits}
                    isSaving={editMutation.isPending}
                    autoSaveStatus={editingDocId === attendanceNote.id ? autoSaveStatus : 'idle'}
                    zoom={zoom}
                    focusMode={focusMode}
                    onFocusModeToggle={() => setFocusMode(f => !f)}
                    onAddComment={handleAddComment}
                    trackChangesEnabled={editingDocId === attendanceNote.id ? trackChangesEnabled : false}
                    onTrackChangesToggle={setTrackChangesEnabled}
                    onTrackChangeAction={handleTrackChangeAction}
                    pageViewMode={pageViewMode}
                    seedReplacements={correctionSeeds?.documentId === attendanceNote.id ? correctionSeeds.items : undefined}
                    onSeedReplacementsApplied={handleSeedsApplied}
                  />
                ) : (
                  <p className="text-sm text-muted-foreground italic p-6">
                    {isMeetingNotes ? "No meeting notes available yet. Documents will be produced automatically." : "No attendance note available yet. Documents will be produced automatically."}
                  </p>
                )}
              </CardContent>
              {/* Advice Rationale section - hidden in demo mode */}
              {attendanceNote && !isDemoMode && (
                <div className="border-t border-border" data-testid="section-advice-rationale-attendance">
                  <button
                    className="w-full flex items-center justify-between px-6 py-3 text-sm font-medium text-foreground hover-elevate"
                    onClick={() => setShowRationaleSection(prev => ({ ...prev, [attendanceNote.id]: !prev[attendanceNote.id] }))}
                    data-testid="button-toggle-rationale-attendance"
                  >
                    <div className="flex items-center gap-2">
                      <PenLine className="w-4 h-4 text-muted-foreground" />
                      <span>Advice Rationale - Solicitor's Record</span>
                      {attendanceNote.solicitorReasoningNote && (
                        <Badge variant="outline" className="text-xs no-default-hover-elevate no-default-active-elevate" data-testid="badge-solicitor-authored-attendance">
                          Solicitor-authored
                        </Badge>
                      )}
                    </div>
                    {showRationaleSection[attendanceNote.id] ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
                  </button>
                  {showRationaleSection[attendanceNote.id] && (
                    <div className="px-6 pb-4 space-y-3" data-testid="panel-rationale-attendance">
                      <p className="text-xs text-muted-foreground">
                        This section is for your professional record of the reasoning behind advice given. It is stored separately from the produced attendance note and will be included in exports only when completed.
                      </p>
                      <Textarea
                        placeholder="Record the reasoning and thinking behind the advice given - factors considered, legal position, client circumstances that informed the advice..."
                        value={reasoningNoteInputs[attendanceNote.id] ?? (attendanceNote.solicitorReasoningNote ?? '')}
                        onChange={e => setReasoningNoteInputs(prev => ({ ...prev, [attendanceNote.id]: e.target.value }))}
                        className="text-sm resize-none"
                        rows={5}
                        data-testid="input-rationale-attendance"
                      />
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          onClick={() => updateReasoningNoteMutation.mutate({ documentId: attendanceNote.id, note: reasoningNoteInputs[attendanceNote.id] ?? attendanceNote.solicitorReasoningNote ?? null })}
                          disabled={updateReasoningNoteMutation.isPending}
                          data-testid="button-save-rationale-attendance"
                        >
                          {updateReasoningNoteMutation.isPending ? 'Saving...' : 'Save Rationale'}
                        </Button>
                        {attendanceNote.solicitorReasoningNote && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setReasoningNoteInputs(prev => ({ ...prev, [attendanceNote.id]: '' }));
                              updateReasoningNoteMutation.mutate({ documentId: attendanceNote.id, note: null });
                            }}
                            data-testid="button-clear-rationale-attendance"
                          >
                            Clear
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </Card>
            {showComments && attendanceNote && (
              <Card className="lg:w-80 flex-shrink-0" data-testid="panel-comments">
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Comments</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {showAddCommentForm && (
                    <div className="space-y-2 border-b border-border pb-3" data-testid="form-add-comment">
                      <div className="text-xs bg-muted/50 rounded px-2 py-1 font-mono truncate">
                        "{addCommentSelectedText.length > 60 ? addCommentSelectedText.substring(0, 60) + '...' : addCommentSelectedText}"
                      </div>
                      <Textarea
                        placeholder="Add your comment..."
                        value={addCommentText}
                        onChange={e => setAddCommentText(e.target.value)}
                        className="text-sm resize-none"
                        rows={3}
                        data-testid="input-comment-text"
                      />
                      <div className="flex items-center gap-2">
                        <Button size="sm" onClick={handleSubmitComment} disabled={addCommentMutation.isPending || !addCommentText.trim()} data-testid="button-submit-comment">
                          {addCommentMutation.isPending ? 'Saving...' : 'Add'}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => { setShowAddCommentForm(false); setAddCommentText(''); setAddCommentSelectedText(''); }} data-testid="button-cancel-comment">
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}
                  <CommentsPanel
                    documentId={attendanceNote.id}
                    comments={commentsData}
                    showResolved={showResolvedComments}
                    onToggleResolved={() => setShowResolvedComments(s => !s)}
                    onResolve={handleResolveComment}
                    onDelete={handleDeleteComment}
                    onHighlightText={handleHighlightText}
                    highlightedCommentId={highlightedCommentId}
                  />
                </CardContent>
              </Card>
            )}
            {/* Gap review panel for attendance note */}
            {attendanceNote && showGapPanel === attendanceNote.id && !isDemoMode && (
              <GapReviewPanel
                documentId={attendanceNote.id}
                gaps={parseReasoningGaps(gapContentByDocId[attendanceNote.id] ?? attendanceNote.content)}
                gapInputs={gapInputs[attendanceNote.id] ?? {}}
                onGapInputChange={(idx, value) =>
                  setGapInputs((prev) => ({
                    ...prev,
                    [attendanceNote.id]: { ...(prev[attendanceNote.id] ?? {}), [idx]: value },
                  }))
                }
                onClose={() => setShowGapPanel(null)}
                onSave={() =>
                  saveGapMutation.mutate({
                    documentId: attendanceNote.id,
                    gaps: gapInputs[attendanceNote.id] ?? {},
                    fills: gapFillsFor(attendanceNote.id, gapInputs[attendanceNote.id] ?? {}),
                    amlConfirmed: hasAmlFlag ? (amlAcknowledged[attendanceNote.id] ?? false) : undefined,
                  })
                }
                isSaving={saveGapMutation.isPending}
                canSuggest={attendanceNote.status !== "approved"}
                suggestingIndex={suggestingGap?.documentId === attendanceNote.id ? suggestingGap.index : null}
                assists={gapAssists[attendanceNote.id] ?? {}}
                onSuggest={(index) => { void suggestGap(attendanceNote.id, index); }}
                onUsePending={(index) => usePendingSuggestion(attendanceNote.id, index)}
                onKeepTyped={(index) => keepTypedReason(attendanceNote.id, index)}
                hasAmlFlag={hasAmlFlag}
                amlAcknowledged={amlAcknowledged[attendanceNote.id] ?? false}
                onAmlChange={(checked) =>
                  setAmlAcknowledged((prev) => ({ ...prev, [attendanceNote.id]: checked }))
                }
                testIdPrefix="attendance"
                emptyHint="No open reasoning gaps in this version. Review the note in full, then adopt when you are satisfied."
                utterances={transcriptUtterances}
                storedEvidence={parseGapsWithEvidence(
                  gapContentByDocId[attendanceNote.id] ?? attendanceNote.content,
                ).map((g) => g.evidence)}
                onSeekTimestamp={onTranscriptTimestampClick}
              />
            )}
          </div>
        </TabsContent>

        <TabsContent value="summary" className={cn("mt-6", hideDocumentTabs && "hidden")}>
          {summary?.status === 'draft' && pendingAdoption.length === 0 && !dismissedReviewBanners.has('summary') && (
            <div className="mb-4 p-4 bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 rounded-md" data-testid="banner-review-required-summary">
              <div className="flex items-start gap-3">
                <Eye className="w-5 h-5 text-amber-600 dark:text-amber-400 mt-0.5 flex-shrink-0" />
                <div className="flex-1">
                  <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">Review Required</p>
                  <p className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">This document has been produced and requires your professional review before it can be approved or shared with clients.</p>
                </div>
                <Button size="icon" variant="ghost" className="flex-shrink-0 h-6 w-6" onClick={() => setDismissedReviewBanners(prev => new Set(prev).add('summary'))} data-testid="button-dismiss-review-summary">
                  <X className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          )}
          {(showVersionDiff === 'summary' || showVersionDiff === 'client_letter') && (
            <div className="mb-4">
              <VersionDiffViewer
                caseId={caseId}
                documentType={showVersionDiff}
                onClose={() => setShowVersionDiff(null)}
              />
            </div>
          )}
          <div className={`flex gap-4 items-start min-w-0 max-w-full ${showComments || (summary && showGapPanel === summary.id) ? 'flex-col-reverse lg:flex-row' : ''}`}>
            <Card className={cn(
              showComments || (summary && showGapPanel === summary.id) ? 'flex-1' : 'w-full',
              'ln-doc-card min-w-0 max-w-full overflow-x-clip',
            )} data-testid="summary-note-card" data-correction-document-id={summary?.status === "draft" ? summary.id : undefined}>
              <CardHeader>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <CardTitle>Client Letter</CardTitle>
                    {summarySessionLabel && (
                      <Badge variant="outline" className="text-xs no-default-hover-elevate no-default-active-elevate" data-testid="badge-doc-session-summary">
                        {summarySessionLabel}
                      </Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {summary && (
                      <DocumentAcknowledgementAction document={summary} testIdPrefix="client-letter" />
                    )}
                    <DocumentStatusActions document={summary} />
                  </div>
                </div>
              </CardHeader>
              <DocumentPrimaryActions document={summary} />
              {summary && correctionTarget?.documentId === summary.id && (
                <NoteCorrectionPanel
                  caseId={caseId}
                  documentId={summary.id}
                  selectedText={correctionTarget.selectedText}
                  instructionsAlreadyTaken={!isClientMatter || instructionStatus === "instructed"}
                  noteContent={summary.content}
                  lastRole={lastRoleByDocument[summary.id]}
                  onClose={() => setCorrectionTarget(null)}
                  onProposed={(proposals, unplacedCount, role) => {
                    if (role) setLastRoleByDocument((current) => ({ ...current, [summary.id]: role }));
                    beginCorrection(summary, proposals, unplacedCount);
                  }}
                />
              )}
              {coerceVerificationWarnings(summary?.verificationWarnings).length > 0 && summary && (
                <VerificationWarningPanel
                  warnings={summary.verificationWarnings}
                  testIdPrefix="summary"
                  documentStatus={summary.status}
                  isDemoMode={isDemoMode}
                  onViewInNote={(w) => handleVerificationViewInNote(w, "summary-note-card", "summary")}
                  onSearchTranscript={handleVerificationSearchTranscript}
                  onEditStatement={(w) => {
                    handleVerificationViewInNote(w, "summary-note-card", "summary");
                    startEditing(summary);
                  }}
                  onResolve={({ warningId, disposition, reason }) =>
                    resolveVerificationWarningMutation.mutate({
                      documentId: summary.id,
                      warningId,
                      disposition,
                      reason,
                    })
                  }
                  isResolving={resolveVerificationWarningMutation.isPending}
                />
              )}
              <CardContent className="p-0">
                {summary ? (
                  <EditableDocumentContent 
                    document={summary}
                    isEditing={editingDocId === summary.id}
                    editContent={editContent}
                    onEditContentChange={handleEditContentChange}
                    onCancelEditing={cancelEditing}
                    onSaveEdits={saveEdits}
                    isSaving={editMutation.isPending}
                    autoSaveStatus={editingDocId === summary.id ? autoSaveStatus : 'idle'}
                    zoom={zoom}
                    focusMode={focusMode}
                    onFocusModeToggle={() => setFocusMode(f => !f)}
                    onAddComment={handleAddComment}
                    trackChangesEnabled={editingDocId === summary.id ? trackChangesEnabled : false}
                    onTrackChangesToggle={setTrackChangesEnabled}
                    onTrackChangeAction={handleTrackChangeAction}
                    pageViewMode={pageViewMode}
                    seedReplacements={correctionSeeds?.documentId === summary.id ? correctionSeeds.items : undefined}
                    onSeedReplacementsApplied={handleSeedsApplied}
                  />
                ) : textNotes ? (
                  <div className="p-6">
                    <p className="text-sm text-muted-foreground mb-4 italic">
                      Meeting notes (client letter will be produced once processing is complete)
                    </p>
                    <p className="text-foreground whitespace-pre-wrap">{textNotes}</p>
                  </div>
                ) : (
                  <div className="text-center p-6 py-8 space-y-3" data-testid="placeholder-matter-record">
                    <FileText className="w-10 h-10 mx-auto text-muted-foreground opacity-40" />
                    <div>
                      <p className="font-medium text-sm text-foreground">Client Letter</p>
                      <p className="text-sm text-muted-foreground mt-1">
                        The client letter will appear here once the session is processed.
                      </p>
                    </div>
                  </div>
                )}
              </CardContent>
              {/* Advice Rationale section for summary - hidden in demo mode */}
              {summary && !isDemoMode && (
                <div className="border-t border-border" data-testid="section-advice-rationale-summary">
                  <button
                    className="w-full flex items-center justify-between px-6 py-3 text-sm font-medium text-foreground hover-elevate"
                    onClick={() => setShowRationaleSection(prev => ({ ...prev, [summary.id]: !prev[summary.id] }))}
                    data-testid="button-toggle-rationale-summary"
                  >
                    <div className="flex items-center gap-2">
                      <PenLine className="w-4 h-4 text-muted-foreground" />
                      <span>Advice Rationale - Solicitor's Record</span>
                      {summary.solicitorReasoningNote && (
                        <Badge variant="outline" className="text-xs no-default-hover-elevate no-default-active-elevate" data-testid="badge-solicitor-authored-summary">
                          Solicitor-authored
                        </Badge>
                      )}
                    </div>
                    {showRationaleSection[summary.id] ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
                  </button>
                  {showRationaleSection[summary.id] && (
                    <div className="px-6 pb-4 space-y-3" data-testid="panel-rationale-summary">
                      <p className="text-xs text-muted-foreground">
                        This section is for your professional record of the reasoning behind advice given. It is stored separately from the produced attendance note and will be included in exports only when completed.
                      </p>
                      <Textarea
                        placeholder="Record the reasoning and thinking behind the advice given - factors considered, legal position, client circumstances that informed the advice..."
                        value={reasoningNoteInputs[summary.id] ?? (summary.solicitorReasoningNote ?? '')}
                        onChange={e => setReasoningNoteInputs(prev => ({ ...prev, [summary.id]: e.target.value }))}
                        className="text-sm resize-none"
                        rows={5}
                        data-testid="input-rationale-summary"
                      />
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          onClick={() => updateReasoningNoteMutation.mutate({ documentId: summary.id, note: reasoningNoteInputs[summary.id] ?? summary.solicitorReasoningNote ?? null })}
                          disabled={updateReasoningNoteMutation.isPending}
                          data-testid="button-save-rationale-summary"
                        >
                          {updateReasoningNoteMutation.isPending ? 'Saving...' : 'Save Rationale'}
                        </Button>
                        {summary.solicitorReasoningNote && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setReasoningNoteInputs(prev => ({ ...prev, [summary.id]: '' }));
                              updateReasoningNoteMutation.mutate({ documentId: summary.id, note: null });
                            }}
                            data-testid="button-clear-rationale-summary"
                          >
                            Clear
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </Card>
            {showComments && summary && (
              <Card className="lg:w-80 flex-shrink-0" data-testid="panel-comments">
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Comments</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {showAddCommentForm && (
                    <div className="space-y-2 border-b border-border pb-3" data-testid="form-add-comment">
                      <div className="text-xs bg-muted/50 rounded px-2 py-1 font-mono truncate">
                        "{addCommentSelectedText.length > 60 ? addCommentSelectedText.substring(0, 60) + '...' : addCommentSelectedText}"
                      </div>
                      <Textarea
                        placeholder="Add your comment..."
                        value={addCommentText}
                        onChange={e => setAddCommentText(e.target.value)}
                        className="text-sm resize-none"
                        rows={3}
                        data-testid="input-comment-text"
                      />
                      <div className="flex items-center gap-2">
                        <Button size="sm" onClick={handleSubmitComment} disabled={addCommentMutation.isPending || !addCommentText.trim()} data-testid="button-submit-comment">
                          {addCommentMutation.isPending ? 'Saving...' : 'Add'}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => { setShowAddCommentForm(false); setAddCommentText(''); setAddCommentSelectedText(''); }} data-testid="button-cancel-comment">
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}
                  <CommentsPanel
                    documentId={summary.id}
                    comments={commentsData}
                    showResolved={showResolvedComments}
                    onToggleResolved={() => setShowResolvedComments(s => !s)}
                    onResolve={handleResolveComment}
                    onDelete={handleDeleteComment}
                    onHighlightText={handleHighlightText}
                    highlightedCommentId={highlightedCommentId}
                  />
                </CardContent>
              </Card>
            )}
            {/* Gap review panel for summary - hidden in demo mode */}
            {summary && showGapPanel === summary.id && !isDemoMode && (
              <GapReviewPanel
                documentId={summary.id}
                gaps={parseReasoningGaps(gapContentByDocId[summary.id] ?? summary.content)}
                gapInputs={gapInputs[summary.id] ?? {}}
                onGapInputChange={(idx, value) =>
                  setGapInputs((prev) => ({
                    ...prev,
                    [summary.id]: { ...(prev[summary.id] ?? {}), [idx]: value },
                  }))
                }
                onClose={() => setShowGapPanel(null)}
                onSave={() =>
                  saveGapMutation.mutate({
                    documentId: summary.id,
                    gaps: gapInputs[summary.id] ?? {},
                    fills: gapFillsFor(summary.id, gapInputs[summary.id] ?? {}),
                    amlConfirmed: hasAmlFlag ? (amlAcknowledged[summary.id] ?? false) : undefined,
                  })
                }
                isSaving={saveGapMutation.isPending}
                canSuggest={summary.status !== "approved"}
                suggestingIndex={suggestingGap?.documentId === summary.id ? suggestingGap.index : null}
                assists={gapAssists[summary.id] ?? {}}
                onSuggest={(index) => { void suggestGap(summary.id, index); }}
                onUsePending={(index) => usePendingSuggestion(summary.id, index)}
                onKeepTyped={(index) => keepTypedReason(summary.id, index)}
                hasAmlFlag={hasAmlFlag}
                amlAcknowledged={amlAcknowledged[summary.id] ?? false}
                onAmlChange={(checked) =>
                  setAmlAcknowledged((prev) => ({ ...prev, [summary.id]: checked }))
                }
                testIdPrefix="summary"
                emptyHint="No open reasoning gaps in this version. Review the record in full, then adopt when you are satisfied."
                utterances={transcriptUtterances}
                storedEvidence={parseGapsWithEvidence(
                  gapContentByDocId[summary.id] ?? summary.content,
                ).map((g) => g.evidence)}
                onSeekTimestamp={onTranscriptTimestampClick}
              />
            )}
          </div>
        </TabsContent>

        <TabsContent value="transcript" className={cn("mt-6", hideDocumentTabs && "hidden")}>
          <Card className="ln-doc-card">
            <CardHeader>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <CardTitle>Full Transcript</CardTitle>
                <div className="flex gap-2 flex-wrap">
                  {transcriptOrigin === "external_upload" && (
                    <Badge variant="secondary" data-testid="badge-external-transcript">
                      External transcript
                    </Badge>
                  )}
                  {transcriptUtterances && transcriptUtterances.length > 0 && (
                    <Badge variant="default" data-testid="badge-diarized">
                      Speaker Diarization
                    </Badge>
                  )}
                  <Badge variant="outline" data-testid="badge-ai-generated">
                    {transcriptOrigin === "external_upload" ? "Uploaded" : "Transcript"}
                  </Badge>
                </div>
              </div>
              {transcriptOrigin === "external_upload" && (
                <p
                  className="text-xs text-muted-foreground mt-2 leading-relaxed"
                  data-testid="text-external-transcript-notice"
                >
                  This transcript was uploaded externally
                  {transcriptOriginalFilename ? ` (${transcriptOriginalFilename})` : ""} and was not
                  produced by LegalNote from an audio recording. Speaker labels are shown where they
                  appear in the file; timing is not available without audio.
                </p>
              )}
            </CardHeader>
            <CardContent className="pb-6" data-testid="tab-content-transcript">
              {transcriptUtterances && transcriptUtterances.length > 0 ? (
                <>
                  {litigationHold && (
                    <div className="flex flex-wrap items-center gap-2 pb-2 border-b mb-2">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="inline-flex">
                            <Button
                              variant="outline"
                              size="sm"
                              disabled
                              className="gap-1"
                              data-testid="button-toggle-redaction-mode"
                            >
                              <Shield className="w-3 h-3" />
                              Redact
                            </Button>
                          </span>
                        </TooltipTrigger>
                        <TooltipContent>
                          Redaction is blocked while this matter is under litigation hold.
                        </TooltipContent>
                      </Tooltip>
                    </div>
                  )}
                  <DiarizedTranscriptViewer
                    utterances={transcriptUtterances}
                    speakerCount={speakerCount}
                    fallbackContent={transcriptContent}
                    onTimestampClick={
                      transcriptOrigin === "external_upload"
                        ? undefined
                        : onTranscriptTimestampClick
                    }
                    redactions={transcriptRedactions}
                    onRedact={handleRedact}
                    onRemoveRedaction={handleRemoveRedaction}
                    canRedact={!litigationHold}
                    initialTimestamp={
                      transcriptOrigin === "external_upload" ? undefined : initialTimestamp
                    }
                    hideTimestamps={transcriptOrigin === "external_upload"}
                    isExternalUpload={transcriptOrigin === "external_upload"}
                  />
                </>
              ) : transcriptContent ? (
                <div className="max-h-[min(70vh,720px)] overflow-y-auto overscroll-contain pr-1">
                  <p className="text-xs text-muted-foreground mb-2">
                    Full transcript · {transcriptContent.replace(/\s+/g, " ").trim().length.toLocaleString()} characters
                    {transcriptOrigin === "external_upload" ? " · no speaker labels detected" : ""}
                  </p>
                  <p className="text-foreground whitespace-pre-wrap break-words" data-testid="text-transcript-fallback">
                    {transcriptContent}
                  </p>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground italic">
                  Transcript not yet available. Process this case to produce a transcript.
                </p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {clientCareLetter && (
          <TabsContent value="care_letter" className={cn("mt-6", hideDocumentTabs && "hidden")}>
            {clientCareLetter.status === 'draft' && pendingAdoption.length === 0 && !dismissedReviewBanners.has('care_letter') && (
              <div className="mb-4 p-4 bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 rounded-md" data-testid="banner-review-required-care-letter">
                <div className="flex items-start gap-3">
                  <Eye className="w-5 h-5 text-amber-600 dark:text-amber-400 mt-0.5 flex-shrink-0" />
                  <div className="flex-1">
                    <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">Review Required</p>
                    <p className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">This document has been produced and requires your professional review before it can be approved or shared with clients.</p>
                  </div>
                  <Button size="icon" variant="ghost" className="flex-shrink-0 h-6 w-6" onClick={() => setDismissedReviewBanners(prev => new Set(prev).add('care_letter'))} data-testid="button-dismiss-review-care-letter">
                    <X className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
            )}
            <Card className="ln-doc-card min-w-0 max-w-full overflow-x-clip">
              <CardHeader>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <CardTitle>Client Care Letter</CardTitle>
                  <div className="flex items-center gap-2 flex-wrap">
                    <DocumentAcknowledgementAction document={clientCareLetter} testIdPrefix="care-letter" />
                    <Badge variant="outline" data-testid="badge-care-letter-ai">Produced by LegalNote</Badge>
                    <DocumentStatusActions document={clientCareLetter} />
                  </div>
                </div>
              </CardHeader>
              <DocumentPrimaryActions document={clientCareLetter} />
              <CardContent className="p-0">
                <EditableDocumentContent
                  document={clientCareLetter}
                  isEditing={editingDocId === clientCareLetter.id}
                  editContent={editContent}
                  onEditContentChange={handleEditContentChange}
                  onCancelEditing={cancelEditing}
                  onSaveEdits={saveEdits}
                  isSaving={editMutation.isPending}
                  autoSaveStatus={editingDocId === clientCareLetter.id ? autoSaveStatus : 'idle'}
                  zoom={zoom}
                  focusMode={focusMode}
                  onFocusModeToggle={() => setFocusMode(f => !f)}
                  onAddComment={handleAddComment}
                  trackChangesEnabled={editingDocId === clientCareLetter.id ? trackChangesEnabled : false}
                  onTrackChangesToggle={setTrackChangesEnabled}
                  onTrackChangeAction={handleTrackChangeAction}
                  onRedact={handleDocumentRedact}
                  legalContext={{
                    clientName: clientName || undefined,
                    matterRef: matterReference || undefined,
                    firmName: firmProfile?.firmName || undefined,
                  }}
                  pageViewMode={pageViewMode}
                />
              </CardContent>
            </Card>
          </TabsContent>
        )}

      </Tabs>

      <DownloadModal
        open={showDownloadModal}
        onOpenChange={setShowDownloadModal}
        availableDocuments={{
          hasAttendanceNote: !!attendanceNote,
          hasSummary: !!summary || !!textNotes,
          hasTranscript: !!transcriptContent,
          hasCareLetter: !!clientCareLetter,
        }}
        sharedDocuments={['attendance_note', 'summary', 'client_care_letter', 'transcript']}
        onDownload={handleDownload}
      />

      <PrintModal
        open={showPrintModal}
        onOpenChange={setShowPrintModal}
        availableDocuments={{
          hasAttendanceNote: !!attendanceNote,
          hasSummary: !!summary || !!textNotes,
          hasTranscript: !!transcriptContent,
          hasCareLetter: !!clientCareLetter,
        }}
        defaultSelected={
          activeTab === "summary"
            ? ["summary"]
            : activeTab === "transcript"
              ? ["transcript"]
              : activeTab === "care_letter"
                ? ["client_care_letter"]
                : ["attendance_note"]
        }
        onPrint={handlePrintDocuments}
      />

      <ShareLinkModal
        open={showShareModal}
        onOpenChange={setShowShareModal}
        caseId={caseId}
        caseTitle={caseTitle}
        userRole={shareUserRole}
        recipientName={clientName}
        requireClientConsent={isClientMatter}
        litigationHold={!!litigationHold}
        documents={documents.map((d) => ({
          type: d.type,
          status: d.status,
          isActive: d.isActive,
        }))}
        availableDocuments={{
          hasAttendanceNote: !!attendanceNote,
          hasSummary: !!summary || !!textNotes,
          hasTranscript: !!transcriptContent,
          hasCareLetter: !!clientCareLetter,
        }}
      />

      <AdoptFeedbackDialog
        open={showAdoptFeedback}
        onOpenChange={setShowAdoptFeedback}
        caseId={caseId}
        meetingDurationSeconds={
          focusedSession?.durationSeconds ??
          sessions?.find((s) => s.durationSeconds != null)?.durationSeconds ??
          null
        }
      />

      <Dialog
        open={showAckEmailDialog}
        onOpenChange={(open) => {
          if (requestAcknowledgementMutation.isPending) return;
          setShowAckEmailDialog(open);
          if (!open) {
            setPendingAckDocumentId(null);
            setAckEmailError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md" data-testid="dialog-ack-client-email">
          <DialogHeader>
            <DialogTitle>Client email needed</DialogTitle>
            <DialogDescription>
              Send a secure acknowledgement link for this letter.
              {clientName ? ` We’ll email ${clientName}.` : ""} The address will be saved on the client record for next time.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="ack-client-email">Client email</Label>
            <Input
              id="ack-client-email"
              type="email"
              autoFocus
              value={ackEmailInput}
              onChange={(e) => {
                setAckEmailInput(e.target.value);
                if (ackEmailError) setAckEmailError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  submitAckEmailAndSend();
                }
              }}
              placeholder="client@example.com"
              data-testid="input-ack-client-email"
            />
            {ackEmailError && (
              <p className="text-xs text-destructive" data-testid="text-ack-email-error">
                {ackEmailError}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setShowAckEmailDialog(false);
                setPendingAckDocumentId(null);
                setAckEmailError(null);
              }}
              disabled={requestAcknowledgementMutation.isPending}
              data-testid="button-cancel-ack-email"
            >
              Cancel
            </Button>
            <Button
              onClick={submitAckEmailAndSend}
              disabled={requestAcknowledgementMutation.isPending || !ackEmailInput.trim()}
              data-testid="button-send-ack-with-email"
            >
              {requestAcknowledgementMutation.isPending ? "Sending..." : "Send acknowledgement"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!pendingRedactionData} onOpenChange={(open) => { if (!open) setPendingRedactionData(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Select Redaction Reason</DialogTitle>
            <DialogDescription>
              Choose a reason for redacting the selected text.
            </DialogDescription>
          </DialogHeader>
          {pendingRedactionData?.selectedText && (
            <div className="rounded-md bg-muted p-3 text-sm text-muted-foreground">
              {pendingRedactionData.selectedText}
            </div>
          )}
          <RadioGroup
            value={redactionReasonType}
            onValueChange={(value) => {
              setRedactionReasonType(value);
              setPermanenceConfirmed(false);
            }}
            className="space-y-3"
          >
            <div className="flex items-center gap-2">
              <RadioGroupItem value="redaction_gdpr" id="redaction-gdpr" />
              <Label htmlFor="redaction-gdpr" className="cursor-pointer">GDPR - Personal Data</Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem value="redaction_privilege" id="redaction-privilege" />
              <Label htmlFor="redaction-privilege" className="cursor-pointer">Legal Privilege</Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem value="redaction_third_party" id="redaction-third-party" />
              <Label htmlFor="redaction-third-party" className="cursor-pointer">Third Party Information</Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem value="redaction_commercially_sensitive" id="redaction-commercially-sensitive" />
              <Label htmlFor="redaction-commercially-sensitive" className="cursor-pointer">Commercially Sensitive</Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem value="redaction_court_order" id="redaction-court-order" />
              <Label htmlFor="redaction-court-order" className="cursor-pointer">Court Order / Reporting Restriction</Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem value="redaction_without_prejudice" id="redaction-without-prejudice" />
              <Label htmlFor="redaction-without-prejudice" className="cursor-pointer">Without Prejudice</Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem value="redaction_nda" id="redaction-nda" />
              <Label htmlFor="redaction-nda" className="cursor-pointer">Deal Confidentiality / NDA</Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem value="redaction_ubo" id="redaction-ubo" />
              <Label htmlFor="redaction-ubo" className="cursor-pointer">Beneficial Ownership / UBO</Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem value="redaction_regulatory_privilege" id="redaction-regulatory-privilege" />
              <Label htmlFor="redaction-regulatory-privilege" className="cursor-pointer">Regulatory / Supervisory Privilege</Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem value="redaction_foreign_law_privilege" id="redaction-foreign-law-privilege" />
              <Label htmlFor="redaction-foreign-law-privilege" className="cursor-pointer">Foreign Law Privilege</Label>
            </div>
          </RadioGroup>
          <div className="space-y-2">
            <Label htmlFor="redaction-reason-notes">Additional notes (required for privilege)</Label>
            <Textarea
              id="redaction-reason-notes"
              value={redactionReasonNotes}
              onChange={(e) => setRedactionReasonNotes(e.target.value)}
              placeholder="Describe the basis for this redaction..."
            />
          </div>
          {redactionReasonType !== 'redaction_privilege' && (
            <div className="flex items-start gap-3 p-3 bg-destructive/8 border border-destructive/20 rounded-md">
              <input
                type="checkbox"
                id="permanence-confirm"
                checked={permanenceConfirmed}
                onChange={(e) => setPermanenceConfirmed(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-destructive cursor-pointer"
                data-testid="checkbox-permanence-confirm"
              />
              <label
                htmlFor="permanence-confirm"
                className="text-xs text-destructive leading-relaxed cursor-pointer"
              >
                I understand this redaction will permanently delete the selected
                text after 4 hours and cannot be recovered.
              </label>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingRedactionData(null)}>
              Cancel
            </Button>
            <Button
              onClick={confirmRedaction}
              disabled={
                (redactionReasonType === 'redaction_privilege' && redactionReasonNotes.trim().length < 20) ||
                (redactionReasonType !== 'redaction_privilege' && !permanenceConfirmed) ||
                addRedactionMutation.isPending
              }
            >
              Confirm Redaction
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
