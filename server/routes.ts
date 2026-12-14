import type { Express, Response, NextFunction } from "express";
import {
  attendeeDisplayName,
  consentEmailsForMeeting,
  isReceivedCalendarMeeting,
  meetingConsentStatus,
} from "@shared/meetingAttendees";
import { cleanMeetingLink } from "@shared/meetingLinks";
import { recordingStartFromDevice } from "@shared/meetingTime";
import { createServer, type Server } from "http";
import path, { dirname } from "path";
import { fileURLToPath } from "url";
import fs from "fs";
import crypto from "crypto";
import { isCalendarTokenExpiredError } from "./calendarTokenErrors";
import {
  SCHEDULE_IDEMPOTENCY_KEY_PATTERN,
  googleEventIdForScheduleRequest,
} from "./services/meetingIdempotency";
import puppeteer from "puppeteer";
import { getSiteUrl } from "./siteHostConfig";

// Returns the canonical base URL for generating public-facing links (consent, share, OAuth, etc.)
// Prefers APP_URL env var to prevent host-header spoofing. Falls back to request-derived
// host in development, but warns in production if APP_URL is not configured.
function getCanonicalBaseUrl(req: any): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '');
  const replitDomain = process.env.REPLIT_DOMAINS?.split(',')[0]?.trim();
  if (replitDomain) return `https://${replitDomain}`;
  if (process.env.NODE_ENV === 'production') {
    console.warn('[SECURITY] APP_URL is not set. Public URLs are derived from request host header - configure APP_URL in production to harden against host-header spoofing.');
  }
  return `${req.protocol}://${req.get('host')}`;
}

/** Where to send the browser after calendar OAuth (popup vs Settings full-page flow). */
function buildCalendarOAuthReturnUrl(
  popup: boolean,
  params: Record<string, string>,
): string {
  if (popup) {
    // Always include popup=1 so the client can detect popup mode even when
    // Microsoft COOP has nullified window.opener after the login redirect.
    const search = new URLSearchParams({ ...params, popup: '1' });
    return `/oauth/callback?${search.toString()}`;
  }
  const search = new URLSearchParams({ tab: 'integrations', ...params });
  return `/settings?${search.toString()}`;
}

function meetingAttendees(meeting: ScheduledMeeting): Array<{ email: string; name?: string }> {
  if (!Array.isArray(meeting.attendees)) return [];
  return meeting.attendees
    .map((a) => {
      if (typeof a !== "object" || a === null || !("email" in a)) return null;
      const email = String((a as { email?: string }).email || "").trim();
      if (!email) return null;
      const name =
        "name" in a && typeof (a as { name?: unknown }).name === "string"
          ? String((a as { name: string }).name).trim() || undefined
          : undefined;
      return { email, name };
    })
    .filter((a): a is { email: string; name?: string } => a !== null);
}

function meetingAttendeeEmails(meeting: ScheduledMeeting): string[] {
  return meetingAttendees(meeting).map((a) => a.email);
}

function isConsentRecipientAmongAttendees(meeting: ScheduledMeeting, email: string): boolean {
  const normalized = email.trim().toLowerCase();
  return meetingAttendeeEmails(meeting).some((e) => e.trim().toLowerCase() === normalized);
}

/** Prefer stored name, then attendee display name, then email. */
function resolveConsentRecipientName(
  meeting: ScheduledMeeting,
  email: string,
  explicitName?: string | null,
): string {
  const trimmedExplicit = explicitName?.trim();
  if (trimmedExplicit) return trimmedExplicit;

  const stored = meeting.clientName?.trim();
  if (stored) return stored;

  const normalized = email.trim().toLowerCase();
  const attendee = meetingAttendees(meeting).find(
    (a) => a.email.trim().toLowerCase() === normalized,
  );
  if (attendee?.name) return attendee.name;

  return email.trim();
}

// Helper to resolve template paths in both dev and production
function resolveTemplatePath(filename: string): string {
  // Try multiple possible locations - prioritize cwd for Autoscale deployments
  const possiblePaths = [
    path.resolve(process.cwd(), 'public', filename),          // Works in both dev & production (cwd = project root)
    path.resolve(__dirname, '../public', filename),           // Development fallback
    path.resolve(__dirname, '../templates', filename),        // Alternative production location
  ];
  
  for (const p of possiblePaths) {
    if (fs.existsSync(p)) {
      console.log(`[TEMPLATE] Found ${filename} at ${p}`);
      return p;
    }
  }
  
  console.error(`[TEMPLATE] Could not find ${filename}. Checked: ${possiblePaths.join(', ')}`);
  // Default to first path (will error if not found)
  return possiblePaths[0];
}
import { storage } from "./storage";
import { getFirmProfileForCase, getFirmProfileForUser } from "./firmBranding";
import { db } from "./db";
import { insertCaseSchema, insertAudioRecordingSchema, insertConsentLogSchema, insertTranscriptSchema, insertDocumentSchema, insertFirmProfileSchema, insertAmlMonitoringNoteSchema, insertAmlDecisionRecordSchema, insertTimeEntrySchema, insertUndertakingSchema, insertConflictCheckSchema, PRACTICE_AREAS, type ScheduledMeeting, PRIMARY_ROLES, PRIMARY_ROLE_LABELS, REGULATORY_DESIGNATIONS, REGULATORY_DESIGNATION_LABELS, type RegulatoryDesignation, demoLeads, dpaRequestSchema, dpaConfirmBodySchema, evaluationOnboardingSubmitSchema, isClientMatterKind, normalizeMatterKind, partyLabelForMatterKind, requiresSealedConsentForProcessing, type InsertCase, adoptFeedbackBodySchema, shareFeedbackBodySchema, supportTicketPreviewBodySchema, supportTicketCreateBodySchema, supportTicketAdminUpdateSchema } from "@shared/schema";
import { scrubInsightComment } from "@shared/productInsights";
import { consentScriptWording, isConsentScript } from "@shared/consent";
import { buildCaseSummary } from "@shared/caseSummary";
import { CONSENT_DECLINED_BOT_MESSAGE, consentDeclinedBlocksBot } from "@shared/liveBotLifecycle";
import { defaultRecordingTypeForMatterKind, validateRecordingType } from "@shared/recordingTypes";
import { RECORDING_TYPE_LABELS, type RecordingType } from "@shared/schema";
import { toAssignableRecordings } from "./services/assignableRecordingView";
import { CAPTURE_CONFLICT_DEFERRAL_NOTE } from "@shared/matterKinds";
import { isFeatureVisible, type FeatureKey } from "@shared/featureVisibility";
import { resolveScheduleProvider } from "@shared/scheduleMeeting";
import { documentMatchesSharedType, getUnadoptedSharedDocumentTypes } from "@shared/shareDocumentTypes";
import { PAYMENT_SAFETY_HEADING, SECURE_MESSAGE_MAX_LENGTH } from "@shared/paymentSafety";
import type { ShareLink } from "@shared/schema";
import { z } from "zod";
import { ObjectStorageService, ObjectNotFoundError } from "./objectStorage";
import { chunkedUploadService } from "./services/chunkedUploadService";
import { setupAuth, isAuthenticated, resolveUserAccessAllowed, getAdminUserId } from "./replitAuth";
import { evaluationAccessGate } from "./services/evaluationAccessGate";
import { parseAdminEvaluationEndsAt, parseAdminEvaluationStartsAt } from "./services/evaluationAdmin";
import { enrichFirmEvaluationStatus, firmHasPaidAccess } from "@shared/evaluationAccess";
import { MAX_AUDIO_SIZE_BYTES } from "./uploadSecurity";
import {
  generalApiLimiter,
  liveMeetingLimiter,
  isLiveMeetingRequest,
  caseCreationLimiter,
  presignedUrlLimiter,
  audioUploadLimiter,
  audioChunkLimiter,
  authUserIpLimiter,
  pollingLimiter,
  dpaSigningLimiter,
  discoveryBookingLimiter,
} from "./rateLimiting";
import { logAuditEvent, auditMiddleware } from "./auditMiddleware";
import { normalizeMeetingCastInput } from "@shared/meetingCast";
import { parseNoteRole } from "@shared/noteCorrections";
import { parseInstructionStatus } from "@shared/instructionStatus";
import { SYSTEM_USER_ID } from "./systemUser";
import {
  deleteCaseAudioRecording,
  LitigationHoldDeletionBlockedError,
} from "./services/audioDeletionService";
import {
  applyObjectLegalHoldForNewRecording,
  buildObjectLockResponse,
  syncCaseObjectLegalHolds,
} from "./services/litigationHoldObjectLockService";
import {
  clearCaseGraceWindow,
  setCaseGraceWindowOnRelease,
} from "./services/litigationHoldGraceWindowService";
import { askMatterQuestion, compareMatterNote } from "./services/matterAskService";
import { synthesizeVoiceReply, VOICE_TTS_MAX_CHARS } from "./services/voiceTtsService";
import { privilegedComplete } from "./services/llm/privilegedComplete";
import { AssemblyAIService } from "./services/assemblyAIService";
import { sendCaseEmail, sendRecordingConfirmationEmail, sendConsentResponseNotification, sendAcknowledgementRequestEmail, sendInvitationEmail, sendDpaConfirmationEmail, sendDpaAcceptanceInviteEmail, sendLegalAgreementAcceptedEmail, sendEvaluationSetupEmail, sendEvaluationSetupSubmittedAdminEmail, sendGovernedEvaluationLoginInviteEmail, sendEvaluationFirmScheduleEmail, sendSupportTicketAdminNotification, sendSupportTicketReceivedEmail, sendSupportTicketStatusEmail, sendDemoMatterShareEmail, sendDemoColleagueLinkEmail, sendBoutiqueInvoiceRequestEmail } from "./email";
import {
  ensureFirmStripeCustomer,
  getBoutiquePrice,
  BOUTIQUE_MONTHLY_PRICE_ID,
  resolvePromotionCodeId,
  BOUTIQUE_UNIT_AMOUNT_PENCE,
  cancelAndRefundFirstPayment,
  firmRefundEligibility,
  cancelAtPeriodEnd,
  RefundError,
} from "./services/firmBillingService";
import { selfServeFirmSchema, selfServeFirmHasAccess, PLACEHOLDER_REFUND_SMALL_PRINT } from "@shared/selfServeSignup";
import { allowedBoutiquePriceIds } from "@shared/boutiqueTier";
import { DailyLimiter, DEMO_LIMITS, cleanDemoName, isPlausibleEmail, normaliseUkMobile, demoLinkFor } from "@shared/demoSendGuard";
import {
  polishSupportTicketWithAi,
  createSupportTicketRecord,
  severitySortWeight,
} from "./services/supportTicketService";
import {
  renderConsentAlreadyRespondedPage,
  renderConsentDecisionPage,
  renderConsentExpiredPage,
  renderConsentNotFoundPage,
} from "./consentPublicPage";
import { senderLabelForUser } from "./clientFacingSender";
import { assembleSraReportData, buildSraReportPreview } from "./services/sraReportService";
import { compileSraReportPdf } from "./services/sraReportPdf";
import { logPersonnelMatterAccess } from "./personnelAccessAudit";
import { CALENDAR_VIEW_MAX_DAYS, type CalendarViewResponse } from "@shared/calendarView";
import { createCalendarEvent, updateCalendarEvent, deleteCalendarEvent, getConnectedProviders, createMeetingCalendarEvent, createOutlookMeetingCalendarEvent, deleteOutlookCalendarEvent, getCalendarViewEvents } from "./calendar";
import { sendVerificationCode, generateVerificationCode, formatUKPhoneNumber, isValidUKPhoneNumber, phoneLastFour } from "./sms";
import { validateNewTranscriptRedaction } from "./transcriptRedaction";
import {
  createGoogleOAuthClient,
  getGoogleAuthUrl,
  isBookingOwnerEmail,
  getMicrosoftAuthUrl,
  getMicrosoftAdminConsentUrl,
  exchangeGoogleCode,
  exchangeMicrosoftCode,
  isMicrosoftCalendarConfigured,
  diagnoseMicrosoftCredentials,
  mapMicrosoftOAuthErrorCode,
  generateOAuthState,
  signOAuthState,
  verifyOAuthState,
  generateSecureNonce,
  type OAuthStatePayload,
} from "./oauth";
import bcrypt from "bcrypt";
import { stripeService } from "./stripeService";
import { getStripePublishableKey, getUncachableStripeClient } from "./stripeClient";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const REFERRAL_CODES: Record<string, { code: string; description: string; discount: string; source: string; stripePromoCode?: string }> = {
  LINKEDIN25: {
    code: "LINKEDIN25",
    description: "LinkedIn exclusive: 25% off your first quarter",
    discount: "25% off first quarter",
    source: "linkedin",
    stripePromoCode: "LINKEDIN25",
  },
};

function validateReferralCode(code: string): typeof REFERRAL_CODES[string] | null {
  const normalized = code?.toUpperCase()?.trim();
  return REFERRAL_CODES[normalized] || null;
}

function requireFeatureVisible(key: FeatureKey) {
  return async (req: any, res: any, next: any) => {
    try {
      const userId = req.user?.claims?.sub;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      const { isFeatureEnabledForUser } = await import("./services/featureAccessService");
      if (!(await isFeatureEnabledForUser(userId, key))) {
        return res.status(404).json({ message: "Not found" });
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

export async function registerRoutes(app: Express): Promise<Server> {
  // Pipeline stores the client-facing letter as `client_letter`; older rows and share
  // payloads may still use `summary`. Attendance notes may be `meeting_notes`.

  const sseClients = new Map<string, Set<Response>>();

  // S3: Centralised helper — strips sensitive fields from transcript before API response
  function sanitizeTranscriptForResponse(transcript: any) {
    if (!transcript) return transcript;
    return {
      ...transcript,
      privilegedRedactions: undefined,
      redactions: ((transcript.redactions || []) as any[]).map((r: any) => {
        const { selectedText: _st, ...safeRedaction } = r;
        return safeRedaction;
      }),
    };
  }

  /** Persist plain-text repair when a transcript was stored as raw RTF (TextEdit etc.). */
  async function repairStoredRtfTranscript(transcript: any, userId: string) {
    const { looksLikeRtf } = await import("@shared/stripRtf");
    if (!transcript?.content || !looksLikeRtf(transcript.content)) return transcript;
    try {
      const { repairRtfTranscriptContent } = await import(
        "./services/normalizeUploadedTranscript"
      );
      const { generateDocumentHash } = await import("./utils/documentHash");
      const repaired = repairRtfTranscriptContent(transcript.content);
      if (!repaired) return transcript;
      const contentHash = generateDocumentHash(repaired.content);
      const updated = await storage.updateTranscript(
        transcript.id,
        {
          content: repaired.content,
          utterances: repaired.utterances ?? [],
          speakerCount: repaired.speakerCount ?? null,
          contentHash,
        },
        userId,
      );
      return updated ?? {
        ...transcript,
        content: repaired.content,
        utterances: repaired.utterances ?? [],
        speakerCount: repaired.speakerCount ?? null,
        contentHash,
      };
    } catch (err: any) {
      console.warn(
        `[Transcript] RTF repair failed for ${transcript.id}:`,
        err?.message || err,
      );
      const { stripRtfToPlainText } = await import("@shared/stripRtf");
      return { ...transcript, content: stripRtfToPlainText(transcript.content) };
    }
  }

  /**
   * Backfill speaker utterances from labelled content when the JSON utterances
   * column is empty (older rows / incomplete writes). Preserves existing timing
   * when present; text-parsed timings are ordinals and the UI treats them as
   * non-audio (no scrub timestamps).
   */
  async function repairMissingSpeakerUtterances(transcript: any, userId: string) {
    const existing = transcript?.utterances;
    if (Array.isArray(existing) && existing.length > 0) return transcript;
    if (!transcript?.content || typeof transcript.content !== "string") return transcript;
    try {
      const { parseSpeakerUtterances } = await import(
        "./services/normalizeUploadedTranscript"
      );
      const parsed = parseSpeakerUtterances(transcript.content);
      if (parsed.length === 0) return transcript;
      const speakers = new Set(parsed.map((u) => u.speaker));
      const updated = await storage.updateTranscript(
        transcript.id,
        {
          utterances: parsed,
          speakerCount: speakers.size,
        },
        userId,
      );
      return updated ?? {
        ...transcript,
        utterances: parsed,
        speakerCount: speakers.size,
      };
    } catch (err: any) {
      console.warn(
        `[Transcript] Utterance backfill failed for ${transcript.id}:`,
        err?.message || err,
      );
      return transcript;
    }
  }

  // Health check endpoint for deployment platform
  // Must be before auth middleware and CORS is configured to allow requests without origin
  app.get('/health', (req, res) => {
    res.status(200).json({ status: 'ok', service: 'LegalNote', timestamp: new Date().toISOString() });
  });

  // Setup Replit Auth
  await setupAuth(app);

  // Handwritten notes (shared/ink.ts): stylus, photographed pages and, later, the smart pen.
  const { registerInkRoutes } = await import("./inkRoutes");
  await registerInkRoutes(app);
  const { registerPenRoutes } = await import("./penRoutes");
  registerPenRoutes(app);

  // Email deep links to /support — unauthenticated users must sign in first.
  // Server redirect works even when an older client bundle lacks SupportRoute.
  app.get("/support", (req, res, next) => {
    const user = (req as any).user;
    if (!req.isAuthenticated?.() || !user?.claims?.sub) {
      return res.redirect(302, `/login?returnTo=${encodeURIComponent("/support")}`);
    }
    next();
  });

  // Apply general rate limiting to all API routes (except polling + session identity)
  app.use('/api/', (req, res, next) => {
    // Skip general rate limiter for polling endpoints - they have their own lenient limits
    if (
      req.path.includes('/processing-status') ||
      (req.method === 'GET' && (
        req.path === '/scheduled-meetings' ||
        req.path.startsWith('/recall/imports/unassigned') ||
        req.path.startsWith('/recall/imports/incomplete')
      ))
    ) {
      return next();
    }
    // Live meeting calls have their own per-minute limit (see liveMeetingLimiter).
    if (isLiveMeetingRequest(req.method, req.path)) {
      return liveMeetingLimiter(req, res, next);
    }
    // Never rate-limit the session identity check — a 429 here makes the SPA
    // treat the user as logged out and bounce them to the landing page.
    if (req.path === '/auth/user' || req.path === '/api/auth/user') {
      return next();
    }
    generalApiLimiter(req, res, next);
  });

  // Block mutating API calls when a governed evaluation period has ended.
  app.use("/api/", evaluationAccessGate);

  // PUBLIC ROUTES (no authentication required)

  // Serve the one-pager HTML explicitly
  app.get('/legalnote-one-pager.html', (req, res) => {
    res.sendFile(resolveTemplatePath('legalnote-one-pager.html'));
  });

  // Direct download for one-pager HTML
  app.get('/download-one-pager', (req, res) => {
    res.download(resolveTemplatePath('legalnote-one-pager.html'), 'LegalNote-One-Pager.html');
  });

  // Serve the mobile-friendly PDF download page
  app.get('/download-zahra-pdf', (req, res) => {
    res.sendFile(path.join(process.cwd(), 'public', 'download-zahra-pdf.html'));
  });

  // LinkedIn Post Performance Tracking API
  app.get('/api/linkedin-performance', isAuthenticated, async (req, res, next) => {
    try {
      const data = await storage.getAllLinkedinPostPerformance();
      res.json(data);
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/linkedin-performance/:postNumber', isAuthenticated, async (req, res, next) => {
    try {
      const postNumber = parseInt(req.params.postNumber);
      const data = await storage.getLinkedinPostPerformance(postNumber);
      res.json(data || null);
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/linkedin-performance', isAuthenticated, async (req, res, next) => {
    try {
      const body = { ...req.body };
      if (body.postedAt && typeof body.postedAt === 'string') {
        body.postedAt = new Date(body.postedAt);
      }
      const data = await storage.upsertLinkedinPostPerformance(body);
      res.json(data);
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/linkedin-post-chat', isAuthenticated, async (req, res, next) => {
    try {
      const { postNumber, currentContent, theme, message, history } = req.body;
      if (!postNumber || !currentContent || !message) {
        return res.status(400).json({ error: 'Missing required fields' });
      }

      let historyBlock = '';
      if (history && Array.isArray(history)) {
        historyBlock = history
          .filter((h: any) => (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string')
          .map((h: any) => `${h.role === 'assistant' ? 'Assistant' : 'User'}: ${h.content}`)
          .join('\n\n');
        if (historyBlock) historyBlock += '\n\n';
      }

      const completion = await privilegedComplete({
        systemPrompt: `You are helping refine a LinkedIn post for a legal tech founder. The post is part of a 60-day content calendar for LegalNote, a compliance-first legal documentation platform.

Your role:
- Help edit, improve, or discuss the post content based on the user's request
- Maintain the authentic voice and tone - this is personal brand content, not corporate
- Keep posts within LinkedIn best practices (hook in first line, conversational, ends with PS question)
- When providing an amended version, output ONLY the full amended post text with no extra commentary
- When discussing/giving feedback, be concise and actionable

The user may ask you to:
1. Make specific edits to the post
2. Discuss whether something works well
3. Suggest improvements
4. Rewrite sections
5. Adjust tone or length

Current post #${postNumber}: "${theme}"

If the user asks for an edit or amendment, respond with JSON: {"type":"edit","content":"<full amended post>","explanation":"<brief note on what changed>"}
If the user asks a question or wants discussion, respond with JSON: {"type":"discussion","response":"<your response>"}`,
        userPrompt: `${historyBlock}Current post content:\n\n${currentContent}\n\nMy request: ${message}`,
        maxTokens: 4096,
        temperature: 0,
        responseFormat: 'json_object',
      });

      const result = JSON.parse(completion.content || '{}');
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/linkedin-post-chat/:postNumber', isAuthenticated, async (req, res, next) => {
    try {
      const postNumber = parseInt(req.params.postNumber);
      if (isNaN(postNumber)) return res.status(400).json({ error: 'Invalid post number' });
      const messages = await storage.getChatMessages(postNumber);
      res.json(messages);
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/linkedin-post-chat/message', isAuthenticated, async (req, res, next) => {
    try {
      const { postNumber, role, content, parsedType, parsedContent, parsedExplanation, parsedResponse } = req.body;
      if (!postNumber || !role || !content) return res.status(400).json({ error: 'Missing required fields' });
      const msg = await storage.addChatMessage({
        postNumber,
        role,
        content,
        parsedType: parsedType || null,
        parsedContent: parsedContent || null,
        parsedExplanation: parsedExplanation || null,
        parsedResponse: parsedResponse || null,
      });
      res.json(msg);
    } catch (error) {
      next(error);
    }
  });

  app.delete('/api/linkedin-post-chat/:postNumber', isAuthenticated, async (req, res, next) => {
    try {
      const postNumber = parseInt(req.params.postNumber);
      if (isNaN(postNumber)) return res.status(400).json({ error: 'Invalid post number' });
      await storage.clearChatMessages(postNumber);
      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  });

  // Connection milestones
  app.get('/api/linkedin-connections', isAuthenticated, async (req, res, next) => {
    try {
      const milestones = await storage.getConnectionMilestones();
      res.json(milestones);
    } catch (error) { next(error); }
  });

  app.post('/api/linkedin-connections', isAuthenticated, async (req, res, next) => {
    try {
      const { date, connectionCount, notes } = req.body;
      if (!date || connectionCount === undefined) {
        return res.status(400).json({ error: 'Missing required fields' });
      }
      const milestone = await storage.addConnectionMilestone({
        date: new Date(date),
        connectionCount,
        notes: notes || null,
      });
      res.json(milestone);
    } catch (error) { next(error); }
  });

  app.delete('/api/linkedin-connections/:id', isAuthenticated, async (req, res, next) => {
    try {
      await storage.deleteConnectionMilestone(req.params.id);
      res.json({ success: true });
    } catch (error) { next(error); }
  });

  // Inbound leads
  app.get('/api/linkedin-leads', isAuthenticated, async (req, res, next) => {
    try {
      const leads = await storage.getInboundLeads();
      res.json(leads);
    } catch (error) { next(error); }
  });

  app.post('/api/linkedin-leads', isAuthenticated, async (req, res, next) => {
    try {
      const { name, company, linkedinUrl, triggerPostNumber, leadType, notes } = req.body;
      if (!name) {
        return res.status(400).json({ error: 'Name is required' });
      }
      const lead = await storage.addInboundLead({
        name,
        company: company || null,
        linkedinUrl: linkedinUrl || null,
        triggerPostNumber: triggerPostNumber || null,
        leadType: leadType || null,
        notes: notes || null,
      });
      res.json(lead);
    } catch (error) { next(error); }
  });

  app.delete('/api/linkedin-leads/:id', isAuthenticated, async (req, res, next) => {
    try {
      await storage.deleteInboundLead(req.params.id);
      res.json({ success: true });
    } catch (error) { next(error); }
  });

  // Hook variants
  app.get('/api/linkedin-hooks/:postNumber', isAuthenticated, async (req, res, next) => {
    try {
      const postNumber = parseInt(req.params.postNumber);
      const variants = await storage.getHookVariants(postNumber);
      res.json(variants);
    } catch (error) { next(error); }
  });

  app.post('/api/linkedin-hooks/generate', isAuthenticated, async (req, res, next) => {
    try {
      const { postNumber, currentHook, theme } = req.body;
      if (!postNumber || !currentHook) {
        return res.status(400).json({ error: 'Missing required fields' });
      }
      const completion = await privilegedComplete({
        systemPrompt: `Generate 3 alternative LinkedIn post hooks (opening lines) for a legal tech founder. Each hook must be 8 words or fewer. The hooks should be punchy, attention-grabbing, and follow the "How I" > "How to" principle. Return JSON: {"hooks":["hook1","hook2","hook3"]}`,
        userPrompt: `Current hook: "${currentHook}"\nPost theme: "${theme || 'LegalNote legal tech'}"\n\nGenerate 3 alternative hooks.`,
        maxTokens: 500,
        temperature: 0,
        responseFormat: 'json_object',
      });
      const result = JSON.parse(completion.content || '{"hooks":[]}');
      for (const hook of result.hooks) {
        await storage.addHookVariant({ postNumber, variant: hook, used: false });
      }
      const allVariants = await storage.getHookVariants(postNumber);
      res.json(allVariants);
    } catch (error) { next(error); }
  });

  app.delete('/api/linkedin-hooks/:id', isAuthenticated, async (req, res, next) => {
    try {
      await storage.deleteHookVariant(req.params.id);
      res.json({ success: true });
    } catch (error) { next(error); }
  });

  // Voice consistency scoring
  app.post('/api/linkedin-voice-check', isAuthenticated, async (req, res, next) => {
    try {
      const { content, voice } = req.body;
      if (!content) {
        return res.status(400).json({ error: 'Content is required' });
      }
      const completion = await privilegedComplete({
        systemPrompt: `You are a content consistency checker for a legal tech founder's LinkedIn content. The founder has four voices:
1. Client Who Got Burned - personal experience with bad legal documentation
2. Compliance Professional - corporate background at Clifford Chance, Coutts, Lloyd's, Standard Chartered
3. Obsessed Vibe Coder - passion for building, technical craftsmanship
4. Father Building Something - responsibility, legacy, defensibility

Score the content on: authenticity (1-10), voice consistency with the stated voice (1-10), LinkedIn best practices (1-10), engagement potential (1-10).
Provide brief actionable feedback.
Return JSON: {"scores":{"authenticity":N,"voiceConsistency":N,"linkedinBestPractices":N,"engagementPotential":N},"overall":N,"feedback":"brief feedback","strengths":["strength1"],"improvements":["improvement1"]}`,
        userPrompt: `Voice: ${voice || 'Not specified'}\n\nContent:\n${content}`,
        maxTokens: 1000,
        temperature: 0,
        responseFormat: 'json_object',
      });
      const result = JSON.parse(completion.content || '{}');
      res.json(result);
    } catch (error) { next(error); }
  });

  // Engagement prompts
  app.post('/api/linkedin-engagement-prompts', isAuthenticated, async (req, res, next) => {
    try {
      const { content, theme } = req.body;
      if (!content) {
        return res.status(400).json({ error: 'Content is required' });
      }
      const completion = await privilegedComplete({
        systemPrompt: `You help a legal tech founder engage with comments on their LinkedIn posts. Given a post, generate 4 suggested reply templates for common comment types they might receive. Each reply should be warm, authentic, and encourage further conversation. Return JSON: {"prompts":[{"commentType":"type","suggestedReply":"reply"},...]}`,
        userPrompt: `Post theme: ${theme || 'Legal tech'}\n\nPost content:\n${content}`,
        maxTokens: 1000,
        temperature: 0,
        responseFormat: 'json_object',
      });
      const result = JSON.parse(completion.content || '{"prompts":[]}');
      res.json(result);
    } catch (error) { next(error); }
  });

  // Campaign dashboard summary
  app.get('/api/linkedin-dashboard', isAuthenticated, async (req, res, next) => {
    try {
      const [allPerf, milestones, leads] = await Promise.all([
        storage.getAllLinkedinPostPerformance(),
        storage.getConnectionMilestones(),
        storage.getInboundLeads(),
      ]);

      const posted = allPerf.filter(p => p.postedAt);
      const totalImpressions = posted.reduce((s, p) => s + (p.impressions7d || p.impressions24h || p.impressions60m || 0), 0);
      const totalReactions = posted.reduce((s, p) => s + (p.reactions7d || p.reactions24h || p.reactions60m || 0), 0);
      const totalComments = posted.reduce((s, p) => s + (p.comments7d || p.comments24h || p.comments60m || 0), 0);
      const totalReposts = posted.reduce((s, p) => s + (p.reposts7d || p.reposts24h || p.reposts60m || 0), 0);
      const totalSaves = posted.reduce((s, p) => s + (p.saves7d || p.saves24h || p.saves60m || 0), 0);
      const totalFollowersGained = posted.reduce((s, p) => s + (p.followersGained7d || p.followersGained24h || p.followersGained60m || 0), 0);
      const totalProfileViewers = posted.reduce((s, p) => s + (p.profileViewers7d || p.profileViewers24h || p.profileViewers60m || 0), 0);

      const avgImpressions = posted.length > 0 ? Math.round(totalImpressions / posted.length) : 0;
      const avgReactions = posted.length > 0 ? Math.round(totalReactions / posted.length) : 0;

      const bestPost = posted.length > 0
        ? posted.reduce((best, p) => {
            const score = (p.impressions7d || 0) + (p.reactions7d || 0) * 5 + (p.comments7d || 0) * 10 + (p.reposts7d || 0) * 15;
            const bestScore = (best.impressions7d || 0) + (best.reactions7d || 0) * 5 + (best.comments7d || 0) * 10 + (best.reposts7d || 0) * 15;
            return score > bestScore ? p : best;
          })
        : null;

      const latestConnection = milestones.length > 0 ? milestones[0].connectionCount : 0;

      const bestTimeData: Record<string, { count: number; totalImpressions: number }> = {};
      posted.forEach(p => {
        if (p.postedAt) {
          const date = new Date(p.postedAt);
          const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
          const day = days[date.getDay()];
          const hour = date.getHours();
          const timeSlot = hour < 9 ? 'Early' : hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : 'Evening';
          const key = `${day} ${timeSlot}`;
          if (!bestTimeData[key]) bestTimeData[key] = { count: 0, totalImpressions: 0 };
          bestTimeData[key].count++;
          bestTimeData[key].totalImpressions += (p.impressions7d || p.impressions24h || p.impressions60m || 0);
        }
      });

      let bestTime = 'Not enough data';
      let bestTimeAvg = 0;
      Object.entries(bestTimeData).forEach(([key, val]) => {
        const avg = val.totalImpressions / val.count;
        if (avg > bestTimeAvg) {
          bestTimeAvg = avg;
          bestTime = key;
        }
      });

      const currentPhase = posted.length <= 8 ? 1 : posted.length <= 16 ? 2 : posted.length <= 24 ? 3 : 4;
      const phaseNames = ['Origin & Credibility', 'Problem & Pain', 'Vision & Proof', 'Authority & Community'];

      res.json({
        postsPublished: posted.length,
        totalPosts: 32,
        currentPhase,
        phaseName: phaseNames[currentPhase - 1],
        totalImpressions,
        totalReactions,
        totalComments,
        totalReposts,
        totalSaves,
        totalFollowersGained,
        totalProfileViewers,
        avgImpressions,
        avgReactions,
        bestPost: bestPost ? { postNumber: bestPost.postNumber, impressions: bestPost.impressions7d || bestPost.impressions24h || bestPost.impressions60m || 0 } : null,
        currentConnections: latestConnection,
        totalLeads: leads.length,
        bestTime: bestTime !== 'Not enough data' ? bestTime : null,
        bestTimeAvgImpressions: Math.round(bestTimeAvg),
        weekProgress: Math.ceil(posted.length / 4),
      });
    } catch (error) { next(error); }
  });

  // Serve the 60-day LinkedIn content calendar
  app.get('/content-calendar', (req, res) => {
    res.sendFile(path.join(process.cwd(), 'public', 'content-calendar.html'));
  });

  // Serve pre-generated static PDFs with download headers for mobile compatibility
  app.get('/static-pdf/:filename', (req, res) => {
    const filename = req.params.filename;
    const safeName = filename.replace(/[^a-zA-Z0-9\-_.]/g, '');
    const filePath = path.join(process.cwd(), 'public', safeName);
    
    if (!safeName.endsWith('.pdf')) {
      return res.status(400).json({ message: 'Invalid file type' });
    }
    
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(filePath, (err) => {
      if (err) {
        res.status(404).json({ message: 'PDF not found' });
      }
    });
  });

  // Direct download for one-pager PDF with optional personalization
  // Usage: /download-one-pager-pdf?name=Sophie%20Akehurst
  app.get('/download-one-pager-pdf', async (req, res) => {
    try {
      const htmlPath = resolveTemplatePath('legalnote-one-pager.html');
      const recipientName = req.query.name as string | undefined;
      
      // Read the HTML file
      let htmlContent = await fs.promises.readFile(htmlPath, 'utf-8');
      
      // If a recipient name is provided, personalize the content
      if (recipientName && recipientName.trim()) {
        const fullName = recipientName.trim();
        const firstName = fullName.split(' ')[0];
        
        // Replace placeholders with actual values
        htmlContent = htmlContent.replace('{{RECIPIENT_FULL_NAME}}', fullName);
        htmlContent = htmlContent.replace('{{RECIPIENT_FIRST_NAME}}', firstName);
        
        // Make personalization elements visible
        htmlContent = htmlContent.replace(
          'class="personalization-top"',
          'class="personalization-top visible"'
        );
        htmlContent = htmlContent.replace(
          'class="personalization-bottom"',
          'class="personalization-bottom visible"'
        );
      }
      
      const browser = await puppeteer.launch({
        headless: true,
        executablePath: process.env.CHROMIUM_PATH || '/nix/store/zi4f80l169xlmivz8vja8wlphq74qqk0-chromium-125.0.6422.141/bin/chromium',
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
      });
      
      const page = await browser.newPage();
      
      // Set the base URL so relative assets work correctly
      await page.setContent(htmlContent, { 
        waitUntil: 'networkidle0'
      });
      
      const pdfBuffer = await page.pdf({
        format: 'A4',
        printBackground: true,
        margin: { top: '20px', right: '20px', bottom: '20px', left: '20px' }
      });
      
      await browser.close();
      
      // Generate filename with recipient name if provided
      const filename = recipientName 
        ? `LegalNote-One-Pager-${recipientName.trim().replace(/\s+/g, '-')}.pdf`
        : 'LegalNote-One-Pager.pdf';
      
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.end(Buffer.from(pdfBuffer), 'binary');
    } catch (error) {
      console.error('PDF generation error:', error);
      res.status(500).json({ message: 'Failed to generate PDF' });
    }
  });

  // Helper function to sanitize HTML input to prevent XSS/injection
  const sanitizeHtml = (input: string): string => {
    return input
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#x27;');
  };

  // Download Compliance Trap Checklist PDF with optional personalization
  // Usage: /download-compliance-checklist-pdf?name=Sophie%20Akehurst
  app.get('/download-compliance-checklist-pdf', async (req, res) => {
    try {
      const htmlPath = resolveTemplatePath('compliance-trap-checklist.html');
      const recipientNameRaw = req.query.name as string | undefined;
      const recipientName = recipientNameRaw ? sanitizeHtml(recipientNameRaw) : undefined;
      
      let htmlContent = await fs.promises.readFile(htmlPath, 'utf-8');
      
      if (recipientName && recipientName.trim()) {
        const fullName = recipientName.trim();
        const firstName = fullName.split(' ')[0];
        
        htmlContent = htmlContent.replace(/\{\{RECIPIENT_FULL_NAME\}\}/g, fullName);
        htmlContent = htmlContent.replace(/\{\{RECIPIENT_FIRST_NAME\}\}/g, firstName);
        
        htmlContent = htmlContent.replace(
          'class="personalization-top"',
          'class="personalization-top visible"'
        );
        htmlContent = htmlContent.replace(
          'class="personalization-bottom"',
          'class="personalization-bottom visible"'
        );
      }
      
      const browser = await puppeteer.launch({
        headless: true,
        executablePath: process.env.CHROMIUM_PATH || '/nix/store/zi4f80l169xlmivz8vja8wlphq74qqk0-chromium-125.0.6422.141/bin/chromium',
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
      });
      
      const page = await browser.newPage();
      await page.setContent(htmlContent, { waitUntil: 'networkidle0' });
      
      const pdfBuffer = await page.pdf({
        format: 'A4',
        printBackground: true,
        margin: { top: '20px', right: '20px', bottom: '20px', left: '20px' }
      });
      
      await browser.close();
      
      const filename = recipientName 
        ? `LegalNote-Compliance-Checklist-${recipientName.trim().replace(/\s+/g, '-')}.pdf`
        : 'LegalNote-Compliance-Checklist.pdf';
      
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.end(Buffer.from(pdfBuffer), 'binary');
    } catch (error) {
      console.error('PDF generation error:', error);
      res.status(500).json({ message: 'Failed to generate PDF' });
    }
  });

  // Download Compliance Audit Report PDF with personalization
  // Usage: /download-compliance-audit-pdf?name=Sophie%20Akehurst&firm=Smith%20%26%20Co%20Solicitors
  app.get('/download-compliance-audit-pdf', async (req, res) => {
    try {
      const htmlPath = resolveTemplatePath('compliance-audit-report.html');
      const recipientNameRaw = req.query.name as string | undefined;
      const firmNameRaw = req.query.firm as string | undefined;
      const recipientName = recipientNameRaw ? sanitizeHtml(recipientNameRaw) : undefined;
      const firmName = firmNameRaw ? sanitizeHtml(firmNameRaw) : undefined;
      
      let htmlContent = await fs.promises.readFile(htmlPath, 'utf-8');
      
      // Generate report metadata
      const reportDate = new Date().toLocaleDateString('en-GB', { 
        day: 'numeric', 
        month: 'long', 
        year: 'numeric' 
      });
      const reportId = `LN-${Date.now().toString(36).toUpperCase()}`;
      
      // Replace template placeholders
      htmlContent = htmlContent.replace(/\{\{REPORT_DATE\}\}/g, reportDate);
      htmlContent = htmlContent.replace(/\{\{REPORT_ID\}\}/g, reportId);
      htmlContent = htmlContent.replace(/\{\{FIRM_NAME\}\}/g, firmName || '[Firm Name]');
      
      // Default sample scores (these would be customized per audit)
      htmlContent = htmlContent.replace(/\{\{HIGH_RISK_COUNT\}\}/g, '5');
      htmlContent = htmlContent.replace(/\{\{MEDIUM_RISK_COUNT\}\}/g, '4');
      htmlContent = htmlContent.replace(/\{\{COMPLIANT_COUNT\}\}/g, '1');
      htmlContent = htmlContent.replace(/\{\{TOTAL_AREAS\}\}/g, '10');
      htmlContent = htmlContent.replace(/\{\{RISK_SCORE\}\}/g, '68');
      htmlContent = htmlContent.replace(/\{\{RISK_DESCRIPTION\}\}/g, 
        'Elevated risk. Multiple compliance gaps identified that require prompt attention to reduce regulatory and liability exposure.');
      
      if (recipientName && recipientName.trim()) {
        const fullName = recipientName.trim();
        htmlContent = htmlContent.replace(/\{\{RECIPIENT_FULL_NAME\}\}/g, fullName);
        
        htmlContent = htmlContent.replace(
          'class="personalization-top"',
          'class="personalization-top visible"'
        );
      } else {
        htmlContent = htmlContent.replace(/\{\{RECIPIENT_FULL_NAME\}\}/g, '[Recipient Name]');
      }
      
      const browser = await puppeteer.launch({
        headless: true,
        executablePath: process.env.CHROMIUM_PATH || '/nix/store/zi4f80l169xlmivz8vja8wlphq74qqk0-chromium-125.0.6422.141/bin/chromium',
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
      });
      
      const page = await browser.newPage();
      await page.setContent(htmlContent, { waitUntil: 'networkidle0' });
      
      const pdfBuffer = await page.pdf({
        format: 'A4',
        printBackground: true,
        margin: { top: '20px', right: '20px', bottom: '20px', left: '20px' }
      });
      
      await browser.close();
      
      const safeFilename = firmName 
        ? `LegalNote-Compliance-Audit-${firmName.trim().replace(/[^a-zA-Z0-9]/g, '-')}.pdf`
        : 'LegalNote-Compliance-Audit-Report.pdf';
      
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
      res.end(Buffer.from(pdfBuffer), 'binary');
    } catch (error) {
      console.error('PDF generation error:', error);
      res.status(500).json({ message: 'Failed to generate PDF' });
    }
  });
  
  // --- Public DPA click-to-accept (governed evaluation / B2B) ---
  app.get("/api/dpa/status", generalApiLimiter, async (_req, res) => {
    // Click-to-accept is always available when masters pass boot hash check.
    res.json({ enabled: true, available: true, mode: "click_to_accept" });
  });

  app.get("/api/dpa/document", generalApiLimiter, async (_req, res, next) => {
    try {
      const { loadLegalDocument } = await import("./services/legalDocumentLoader");
      const doc = loadLegalDocument("dpa");
      res.type("text/markdown; charset=utf-8").send(doc.text);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/dpa/evaluation-document", generalApiLimiter, async (_req, res, next) => {
    try {
      const { loadLegalDocument } = await import("./services/legalDocumentLoader");
      const doc = loadLegalDocument("evaluation");
      res.type("text/markdown; charset=utf-8").send(doc.text);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/dpa/request", dpaSigningLimiter, async (req, res, next) => {
    try {
      const parsed = dpaRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: "Invalid request",
          errors: parsed.error.flatten().fieldErrors,
        });
      }

      const {
        createPendingAcceptance,
        LegalAcceptanceError,
      } = await import("./services/legalAcceptanceService");

      let result;
      try {
        result = await createPendingAcceptance({ ...parsed.data, req });
      } catch (err) {
        if (err instanceof LegalAcceptanceError) {
          return res.status(err.statusCode).json({ message: err.message, code: err.code });
        }
        throw err;
      }

      await sendDpaConfirmationEmail({
        to: result.acceptance.email,
        firmName: result.acceptance.firmName,
        signerName: result.acceptance.signerName,
        confirmationToken: result.confirmationToken,
        evaluationPeriodDays: result.acceptance.evaluationPeriodDays,
        feeEarnerCount: result.acceptance.feeEarnerCount,
      });

      res.json({
        ok: true,
        message: "Check your email for a confirmation link to complete acceptance.",
        acceptanceId: result.acceptance.id,
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/dpa/confirm/:token", generalApiLimiter, async (req, res, next) => {
    try {
      const {
        getPendingAcceptanceByToken,
        LegalAcceptanceError,
      } = await import("./services/legalAcceptanceService");
      const { loadLegalDocument } = await import("./services/legalDocumentLoader");

      let pending;
      try {
        pending = await getPendingAcceptanceByToken(req.params.token);
      } catch (err) {
        if (err instanceof LegalAcceptanceError) {
          return res.status(err.statusCode).json({ message: err.message, code: err.code });
        }
        throw err;
      }

      const dpa = loadLegalDocument("dpa");
      const evaluation = loadLegalDocument("evaluation");

      res.json({
        firmName: pending.firmName,
        signerName: pending.signerName,
        signerTitle: pending.signerTitle,
        email: pending.email,
        evaluationPeriodDays: pending.evaluationPeriodDays,
        feeEarnerCount: pending.feeEarnerCount,
        dpa: { text: dpa.text, contentHash: dpa.contentHash },
        evaluation: { text: evaluation.text, contentHash: evaluation.contentHash },
      });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/dpa/confirm/:token", dpaSigningLimiter, async (req, res, next) => {
    try {
      const parsed = dpaConfirmBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: "Both agreements must be accepted. Tick both checkboxes to continue.",
          code: "ASSENT_REQUIRED",
          errors: parsed.error.flatten().fieldErrors,
        });
      }

      const {
        confirmAcceptance,
        LegalAcceptanceError,
      } = await import("./services/legalAcceptanceService");

      let authenticatedUserId: string | null = null;
      let authenticatedUserEmail: string | null = null;
      const user = req.user as any;
      if (req.isAuthenticated?.() && user?.claims?.sub) {
        authenticatedUserId = user.claims.sub;
        const authUser = await storage.getUser(authenticatedUserId);
        authenticatedUserEmail = authUser?.email ?? null;
      }

      let sealed;
      try {
        sealed = await confirmAcceptance({
          token: req.params.token,
          dpaAccepted: parsed.data.dpaAccepted,
          evaluationAccepted: parsed.data.evaluationAccepted,
          req,
          authenticatedUserId,
          authenticatedUserEmail,
        });
      } catch (err) {
        if (err instanceof LegalAcceptanceError) {
          return res.status(err.statusCode).json({ message: err.message, code: err.code });
        }
        throw err;
      }

      if (sealed.verifyToken && sealed.dpaContentHash && sealed.evaluationContentHash && sealed.acceptedAt) {
        await sendLegalAgreementAcceptedEmail({
          to: sealed.email,
          firmName: sealed.firmName,
          signerName: sealed.signerName,
          signerTitle: sealed.signerTitle,
          evaluationPeriodDays: sealed.evaluationPeriodDays,
          feeEarnerCount: sealed.feeEarnerCount,
          acceptedAt: sealed.acceptedAt,
          acceptanceId: sealed.id,
          dpaContentHash: sealed.dpaContentHash,
          evaluationContentHash: sealed.evaluationContentHash,
          verifyToken: sealed.verifyToken,
        });
      }

      // Step 3: evaluation configuration questionnaire (tokenised)
      try {
        const { createEvaluationOnboardingSetup } = await import(
          "./services/evaluationOnboardingService"
        );
        const setup = await createEvaluationOnboardingSetup(sealed);
        if (setup.status === "pending") {
          await sendEvaluationSetupEmail({
            to: sealed.email,
            firmName: sealed.firmName,
            signerName: sealed.signerName,
            setupToken: setup.setupToken,
            feeEarnerCount: sealed.feeEarnerCount,
            evaluationPeriodDays: sealed.evaluationPeriodDays,
            expiresAt: setup.expiresAt,
          });
        }
      } catch (setupErr) {
        console.error("[EVAL_ONBOARDING] Failed to create/send setup after acceptance:", setupErr);
      }

      res.json({
        ok: true,
        acceptanceId: sealed.id,
        acceptedAt: sealed.acceptedAt?.toISOString(),
        dpaContentHash: sealed.dpaContentHash,
        evaluationContentHash: sealed.evaluationContentHash,
        verifyToken: sealed.verifyToken,
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/evaluation/setup/:token", generalApiLimiter, async (req, res, next) => {
    try {
      const {
        getSetupByToken,
        toPublicSetupPayload,
        EvaluationOnboardingError,
      } = await import("./services/evaluationOnboardingService");
      try {
        const row = await getSetupByToken(req.params.token);
        return res.json(toPublicSetupPayload(row));
      } catch (err) {
        if (err instanceof EvaluationOnboardingError) {
          return res.status(err.statusCode).json({ message: err.message, code: err.code });
        }
        throw err;
      }
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/evaluation/setup/:token", dpaSigningLimiter, async (req, res, next) => {
    try {
      const parsed = evaluationOnboardingSubmitSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: "Please check the form and try again.",
          code: "VALIDATION_ERROR",
          errors: parsed.error.flatten().fieldErrors,
        });
      }

      const {
        submitEvaluationOnboardingSetup,
        EvaluationOnboardingError,
      } = await import("./services/evaluationOnboardingService");

      let updated;
      try {
        updated = await submitEvaluationOnboardingSetup({
          token: req.params.token,
          body: parsed.data,
          req,
        });
      } catch (err) {
        if (err instanceof EvaluationOnboardingError) {
          return res.status(err.statusCode).json({ message: err.message, code: err.code });
        }
        throw err;
      }

      await sendEvaluationSetupSubmittedAdminEmail({
        firmName: updated.firmName,
        signerEmail: updated.signerEmail,
        setupId: updated.id,
        acceptanceId: updated.acceptanceId,
        onboardingOwnerName: updated.onboardingOwnerName || "",
        onboardingOwnerEmail: updated.onboardingOwnerEmail || "",
        primaryAdminEmail: updated.primaryAdminEmail || "",
        feeEarnerCount: updated.feeEarnerCount,
        feeEarnersNominated: Array.isArray(updated.feeEarners) ? updated.feeEarners.length : 0,
        preferredGoLive: updated.preferredGoLive || "",
      });

      res.json({ ok: true, submittedAt: updated.submittedAt?.toISOString() });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/legal-acceptances/:id/verify", generalApiLimiter, async (req, res, next) => {
    try {
      const {
        verifyAcceptanceAccess,
        buildVerifyResponse,
        LegalAcceptanceError,
      } = await import("./services/legalAcceptanceService");

      const isAuth = Boolean(req.isAuthenticated?.() && (req.user as any)?.claims?.sub);
      const token = typeof req.query.token === "string" ? req.query.token : null;

      let row;
      try {
        row = await verifyAcceptanceAccess(req.params.id, {
          isAuthenticated: isAuth,
          verifyToken: token,
        });
      } catch (err) {
        if (err instanceof LegalAcceptanceError) {
          return res.status(err.statusCode).json({ message: err.message, code: err.code });
        }
        throw err;
      }

      const result = await buildVerifyResponse(row);
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/legal-acceptances/:id", generalApiLimiter, async (req, res, next) => {
    try {
      const {
        verifyAcceptanceAccess,
        getDocumentsForAcceptance,
        LegalAcceptanceError,
      } = await import("./services/legalAcceptanceService");

      const isAuth = Boolean(req.isAuthenticated?.() && (req.user as any)?.claims?.sub);
      const token = typeof req.query.token === "string" ? req.query.token : null;

      let row;
      try {
        row = await verifyAcceptanceAccess(req.params.id, {
          isAuthenticated: isAuth,
          verifyToken: token,
        });
      } catch (err) {
        if (err instanceof LegalAcceptanceError) {
          return res.status(err.statusCode).json({ message: err.message, code: err.code });
        }
        throw err;
      }

      const docs = await getDocumentsForAcceptance(row);
      res.json({
        id: row.id,
        status: row.status,
        firmName: row.firmName,
        signerName: row.signerName,
        signerTitle: row.signerTitle,
        email: row.email,
        sraNumber: row.sraNumber,
        evaluationPeriodDays: row.evaluationPeriodDays,
        feeEarnerCount: row.feeEarnerCount,
        acceptedAt: row.acceptedAt?.toISOString() ?? null,
        dpaContentHash: row.dpaContentHash,
        evaluationContentHash: row.evaluationContentHash,
        acceptancePayloadHash: row.acceptancePayloadHash,
        documents: docs,
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/legal-documents/by-hash/:contentHash", generalApiLimiter, async (req, res, next) => {
    try {
      const { getLegalDocumentSnapshotByHash } = await import("./services/legalAcceptanceService");
      const snap = await getLegalDocumentSnapshotByHash(req.params.contentHash);
      if (!snap) {
        return res.status(404).json({ message: "Document snapshot not found for this hash." });
      }
      res.json({
        text: snap.text,
        documentSlug: snap.documentSlug,
        contentHash: snap.contentHash,
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/legal-acceptances/:id/documents/:slug", generalApiLimiter, async (req, res, next) => {
    try {
      const slug = req.params.slug;
      if (slug !== "dpa" && slug !== "evaluation") {
        return res.status(400).json({ message: "slug must be dpa or evaluation" });
      }

      const {
        verifyAcceptanceAccess,
        getDocumentsForAcceptance,
        LegalAcceptanceError,
      } = await import("./services/legalAcceptanceService");

      const isAuth = Boolean(req.isAuthenticated?.() && (req.user as any)?.claims?.sub);
      const token = typeof req.query.token === "string" ? req.query.token : null;

      let row;
      try {
        row = await verifyAcceptanceAccess(req.params.id, {
          isAuthenticated: isAuth,
          verifyToken: token,
        });
      } catch (err) {
        if (err instanceof LegalAcceptanceError) {
          return res.status(err.statusCode).json({ message: err.message, code: err.code });
        }
        throw err;
      }

      const docs = await getDocumentsForAcceptance(row);
      const doc = slug === "dpa" ? docs.dpa : docs.evaluation;
      if (!doc) {
        return res.status(404).json({ message: "Accepted document snapshot not found." });
      }
      res.json(doc);
    } catch (error) {
      next(error);
    }
  });

  // Referral/promo code validation endpoint (public)
  app.get('/api/waitlist/validate-code/:code', generalApiLimiter, async (req, res) => {
    const code = req.params.code?.toUpperCase();
    const result = validateReferralCode(code);
    if (result) {
      return res.json({ valid: true, code: result.code, description: result.description, discount: result.discount });
    }
    return res.json({ valid: false });
  });

  // Waitlist signup (public - no auth required)
  app.post('/api/waitlist', generalApiLimiter, async (req, res, next) => {
    try {
      const { email, firstName, lastName, firmName, firmSize, role, source, gdprConsent, marketingConsent, referralCode } = req.body;
      
      if (!email) {
        return res.status(400).json({ message: "Email is required" });
      }
      
      if (!gdprConsent) {
        return res.status(400).json({ message: "GDPR consent is required to join the waitlist" });
      }
      
      // Check if email already exists
      const existing = await storage.getWaitlistEntryByEmail(email.toLowerCase());
      if (existing) {
        return res.status(409).json({ message: "This email is already on our waitlist" });
      }

      const validReferralCode = referralCode ? validateReferralCode(referralCode) : null;
      const effectiveSource = validReferralCode?.source || source || 'landing_page';
      
      // Create waitlist entry
      const entry = await storage.createWaitlistEntry({
        email: email.toLowerCase(),
        firstName: firstName || null,
        lastName: lastName || null,
        firmName: firmName || null,
        firmSize: firmSize || null,
        role: role || null,
        source: effectiveSource,
        status: 'pending',
        gdprConsent: true,
        marketingConsent: marketingConsent || false,
        ipAddress: req.ip || null,
        referralCode: validReferralCode?.code || null,
      });
      
      // Send waitlist confirmation email (lead_magnet submissions use the same path)
      let emailSent = false;
      let emailError: string | null = null;
      try {
        const { sendWaitlistConfirmationEmail } = await import('./email');
        const result = await sendWaitlistConfirmationEmail(email, firstName || 'there');
        emailSent = result.success;
        if (!result.success) {
          emailError = result.error || 'Email delivery failed';
        }
      } catch (err: any) {
        console.error('[WAITLIST] Failed to send confirmation email:', err);
        emailError = err.message || 'Email delivery failed';
        // Don't fail the request if email fails
      }
      
      // Send admin notification email (don't block on this)
      try {
        const { sendWaitlistAdminNotification } = await import('./email');
        sendWaitlistAdminNotification({
          email,
          firstName,
          lastName,
          firmName,
          firmSize,
          role,
          source
        }).catch(err => {
          console.error('[WAITLIST] Failed to send admin notification:', err);
        });
      } catch (err: any) {
        console.error('[WAITLIST] Error importing admin notification function:', err);
      }
      
      res.status(201).json({ 
        message: "You've been added to our early access waitlist",
        id: entry.id,
        emailSent,
        emailError
      });
    } catch (error) {
      next(error);
    }
  });
  
  const shareSmsSessionKey = (linkId: string) => `share_sms_verified_${linkId}`;
  const isShareSmsVerifiedInSession = (req: any, linkId: string): boolean =>
    !!req.session?.[shareSmsSessionKey(linkId)];

  // Get share link data (public access for clients)
  app.get('/api/share/:linkId', generalApiLimiter, async (req, res, next) => {
    try {
      const { linkId } = req.params;
      
      // Get share link from database
      const shareLink = await storage.getShareLink(linkId);
      
      if (!shareLink) {
        return res.status(404).json({ message: "Share link not found" });
      }
      
      // Check if link has expired
      if (new Date() > new Date(shareLink.expiresAt)) {
        return res.status(410).json({ message: "Share link has expired" });
      }
      
      // Check if SMS verification is required and not yet verified in this browser session
      if (shareLink.smsProtection && !isShareSmsVerifiedInSession(req, linkId)) {
        // Never return the full phone number — only a masked hint for UX
        return res.json({
          requiresSmsVerification: true,
          recipientName: shareLink.recipientName,
          hasRegisteredPhone: !!shareLink.smsPhoneNumber,
          phoneLastFour: shareLink.smsPhoneNumber
            ? phoneLastFour(shareLink.smsPhoneNumber)
            : undefined,
        });
      }
      
      // Check if password protection is enabled and not yet verified
      if (shareLink.password) {
        // Check session for password verification
        const sessionKey = `share_password_verified_${linkId}`;
        if (!req.session || !req.session[sessionKey]) {
          return res.json({
            requiresPassword: true,
            recipientName: shareLink.recipientName,
          });
        }
      }
      
      // Get case data
      const caseData = await storage.getCase(shareLink.caseId, shareLink.createdBy);
      
      if (!caseData) {
        return res.status(404).json({ message: "Case not found" });
      }
      
      // Get documents and filter based on sharedDocuments selection
      const allDocuments = await storage.getActiveDocumentsByCase(shareLink.caseId, shareLink.createdBy);
      const sharedDocs = shareLink.sharedDocuments || ["attendance_note"]; // Fallback for old links
      const unadoptedTypes = getUnadoptedSharedDocumentTypes(sharedDocs, allDocuments);
      if (unadoptedTypes.length > 0) {
        return res.status(403).json({
          message: "This link is unavailable because one or more documents have not been adopted by a fee earner.",
        });
      }
      const documents = allDocuments.filter((doc) =>
        sharedDocs.some((sharedType: string) => documentMatchesSharedType(doc.type, sharedType)),
      );
      
      // Get transcript only if explicitly shared
      const transcript = sharedDocs.includes("transcript") 
        ? await storage.getTranscriptByCase(shareLink.caseId, shareLink.createdBy)
        : null;
      
      // Branding for the firm that owns this matter (never another firm's)
      const firmProfile = await getFirmProfileForCase(caseData);
      
      // Increment access count
      await storage.incrementShareLinkAccess(linkId);
      
      // Log access
      await storage.createAuditLog({
        eventType: "share_link_accessed",
        userId: shareLink.createdBy,
        caseId: shareLink.caseId,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        metadata: {
          shareLinkId: linkId,
          recipientEmail: shareLink.recipientEmail,
          recipientName: shareLink.recipientName,
          accessCount: shareLink.accessCount + 1,
          documentsShared: sharedDocs,
          documentCount: documents.length,
          secureMessageViewed: !!shareLink.secureMessage,
        },
        severity: "info",
      });

      // Log individual document access by client
      for (const doc of documents) {
        await storage.createAuditLog({
          eventType: "document_viewed_by_client",
          userId: shareLink.createdBy,
          caseId: shareLink.caseId,
          documentId: doc.id,
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
          metadata: {
            shareLinkId: linkId,
            recipientEmail: shareLink.recipientEmail,
            recipientName: shareLink.recipientName,
            documentType: doc.type,
            accessLevel: shareLink.accessLevel,
          },
          severity: "info",
        });
      }

      if (transcript) {
        await storage.createAuditLog({
          eventType: "transcript_viewed_by_client",
          userId: shareLink.createdBy,
          caseId: shareLink.caseId,
          transcriptId: transcript.id,
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
          metadata: {
            shareLinkId: linkId,
            recipientEmail: shareLink.recipientEmail,
            recipientName: shareLink.recipientName,
            accessLevel: shareLink.accessLevel,
          },
          severity: "info",
        });
      }
      
      // Return case data with documents
      res.json({
        requiresSmsVerification: false,
        requiresPassword: false,
        caseData: {
          title: caseData.title,
          clientName: caseData.clientName,
          matterReference: caseData.matterReference,
          createdAt: caseData.createdAt,
        },
        documents: documents.map(doc => ({
          id: doc.id,
          type: doc.type,
          content: doc.content,
          version: doc.version,
          createdAt: doc.createdAt,
        })),
        transcript: transcript ? (() => {
          // Only return content — never return redactions JSONB or privilegedRedactions to external parties
          return {
            id: transcript.id,
            content: transcript.content,
            createdAt: transcript.createdAt,
          };
        })() : null,
        shareLink: {
          recipientName: shareLink.recipientName,
          expiresAt: shareLink.expiresAt,
          accessLevel: shareLink.accessLevel,
          sharedDocuments: sharedDocs,
        },
        secureMessage: shareLink.secureMessage || null,
        firmProfile: firmProfile || undefined,
      });
    } catch (error: any) {
      if (error.message === 'PENDING_REDACTIONS') {
        return res.status(403).json({ 
          message: "This transcript cannot be shared because it has pending redactions. Please commit or undo all redactions before sharing." 
        });
      }
      next(error);
    }
  });

  // Send SMS verification code (public access)
  app.post('/api/share/:linkId/send-sms', generalApiLimiter, async (req, res, next) => {
    try {
      const { linkId } = req.params;
      const { phoneNumber } = req.body;

      // Get share link
      const shareLink = await storage.getShareLink(linkId);
      
      if (!shareLink) {
        return res.status(404).json({ message: "Share link not found" });
      }

      // Check if link has expired
      if (new Date() > new Date(shareLink.expiresAt)) {
        return res.status(410).json({ message: "Share link has expired" });
      }

      // Check if SMS protection is enabled
      if (!shareLink.smsProtection) {
        return res.status(400).json({ message: "SMS verification is not required for this link" });
      }

      // Rate limiting: Check SMS send count (max 5 sends per link). Verification is
      // per browser session, so a client opening the link on a second device needs a new code.
      if (shareLink.smsCodeSentCount >= 5) {
        return res.status(429).json({ message: "Maximum SMS send attempts exceeded for this link" });
      }

      // The code only ever goes to the number the firm registered when the link was
      // created. A number supplied by whoever opens the link is never trusted — that
      // would let anyone holding the link (e.g. via a compromised mailbox) route the
      // code to their own phone.
      if (!shareLink.smsPhoneNumber) {
        return res.status(409).json({
          message: "This link has no registered mobile number. Please ask the sender to issue a new secure link.",
        });
      }
      const formattedPhone = formatUKPhoneNumber(shareLink.smsPhoneNumber);
      // Soft confirm if they typed a number: must match after normalisation
      if (phoneNumber && typeof phoneNumber === 'string' && phoneNumber.trim()) {
        const entered = formatUKPhoneNumber(phoneNumber);
        if (isValidUKPhoneNumber(entered) && entered !== formattedPhone) {
          return res.status(403).json({
            message: "Phone number does not match the expected recipient",
          });
        }
      }

      if (!isValidUKPhoneNumber(formattedPhone)) {
        return res.status(400).json({
          message: "Invalid UK mobile number. Please use a number like 07xxx… or +447xxx…",
        });
      }

      // Generate verification code
      const verificationCode = generateVerificationCode();
      
      // Calculate expiry (15 minutes from now)
      const expiresAt = new Date();
      expiresAt.setMinutes(expiresAt.getMinutes() + 15);

      // Branding for the firm that owns this matter (never another firm's)
      const firmProfile = await getFirmProfileForCase(await storage.getCaseById(shareLink.caseId));
      const firmName = firmProfile?.firmName || "LegalNote";

      // SMS only. The code is deliberately never emailed: the link itself arrives by
      // email, so emailing the code too would let anyone reading the recipient's
      // inbox pass both steps.
      const smsResult = await sendVerificationCode(formattedPhone, verificationCode, firmName);

      if (!smsResult.success) {
        return res.status(502).json({
          message: "We couldn't send a text message to the registered mobile number. Please try again shortly or contact the sender.",
        });
      }

      // Store code in database
      await storage.updateShareLinkSmsCode(linkId, verificationCode, expiresAt);

      // Log SMS sent event
      await storage.createAuditLog({
        eventType: "sms_code_sent",
        userId: shareLink.createdBy,
        caseId: shareLink.caseId,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        metadata: {
          shareLinkId: linkId,
          phoneNumber: formattedPhone.replace(/\d(?=\d{4})/g, '*'), // Mask phone number in logs
          expiresAt: expiresAt.toISOString(),
          twilioMessageSid: smsResult.messageSid || null,
          deliveryChannel: "sms",
          smsDelivered: true,
        },
        severity: "info",
      });

      res.json({
        success: true,
        message: "Verification code sent successfully",
        expiresIn: 15, // minutes
        phoneLastFour: phoneLastFour(formattedPhone),
        deliveryChannel: "sms",
      });
    } catch (error: any) {
      console.error('Error sending SMS:', error);
      next(error);
    }
  });

  // Verify SMS code (public access)
  app.post('/api/share/:linkId/verify-sms', generalApiLimiter, async (req, res, next) => {
    try {
      const { linkId } = req.params;
      const { code } = req.body;

      // Validate code is provided
      if (!code || typeof code !== 'string') {
        return res.status(400).json({ message: "Verification code is required" });
      }

      // Get share link
      const shareLink = await storage.getShareLink(linkId);
      
      if (!shareLink) {
        return res.status(404).json({ message: "Share link not found" });
      }

      // Check if link has expired
      if (new Date() > new Date(shareLink.expiresAt)) {
        return res.status(410).json({ message: "Share link has expired" });
      }

      // Check if SMS protection is enabled
      if (!shareLink.smsProtection) {
        return res.status(400).json({ message: "SMS verification is not required for this link" });
      }

      // Rate limiting: Check verification attempts (max 5 per code; reset when a new code is sent)
      if (shareLink.smsVerificationAttempts >= 5) {
        return res.status(429).json({ message: "Maximum verification attempts exceeded for this link" });
      }

      // Verify the code
      const verification = await storage.verifyShareLinkSmsCode(linkId, code);

      if (!verification.verified) {
        // Log failed verification
        await storage.createAuditLog({
          eventType: "sms_verification_failed",
          userId: shareLink.createdBy,
          caseId: shareLink.caseId,
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
          metadata: {
            shareLinkId: linkId,
            reason: verification.expired ? 'code_expired' : 'invalid_code',
          },
          severity: "warning",
        });

        if (verification.expired) {
          return res.status(400).json({ 
            message: "Verification code has expired. Please request a new code.",
            expired: true,
          });
        } else {
          return res.status(400).json({ 
            message: "Invalid verification code. Please try again.",
            invalid: true,
          });
        }
      }

      // Verification belongs to this browser session, not the link: anyone else who
      // obtains the URL (e.g. from a compromised mailbox) must pass SMS themselves.
      if (!req.session) {
        return res.status(500).json({ message: "Session not available" });
      }
      (req.session as any)[shareSmsSessionKey(linkId)] = true;

      // Log successful verification
      await storage.createAuditLog({
        eventType: "sms_code_verified",
        userId: shareLink.createdBy,
        caseId: shareLink.caseId,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        metadata: {
          shareLinkId: linkId,
        },
        severity: "info",
      });

      // Ensure the session cookie is written before responding (anonymous share visitors)
      await new Promise<void>((resolve, reject) => {
        req.session.save((err) => (err ? reject(err) : resolve()));
      });

      res.json({ 
        success: true, 
        message: "Phone number verified successfully" 
      });
    } catch (error: any) {
      console.error('Error verifying SMS:', error);
      next(error);
    }
  });

  // Verify password for share link (public access)
  app.post('/api/share/:linkId/verify-password', generalApiLimiter, async (req, res, next) => {
    try {
      const { linkId } = req.params;
      const { password } = req.body;

      // Validate password is provided (trim — mobile keyboards often add trailing spaces)
      if (!password || typeof password !== 'string' || !password.trim()) {
        return res.status(400).json({ message: "Password is required" });
      }
      const submittedPassword = password.trim();

      // Get share link
      const shareLink = await storage.getShareLink(linkId);
      
      if (!shareLink) {
        return res.status(404).json({ message: "Share link not found" });
      }

      // Check if link has expired
      if (new Date() > new Date(shareLink.expiresAt)) {
        return res.status(410).json({ message: "Share link has expired" });
      }

      // Check if password protection is enabled
      if (!shareLink.password) {
        return res.status(400).json({ message: "Password protection is not enabled for this link" });
      }

      // Verify password - handle both legacy plaintext and bcrypt hashed passwords
      let isPasswordValid = false;
      const isLegacyPlaintext = !shareLink.password.startsWith('$2'); // bcrypt hashes start with $2
      
      if (isLegacyPlaintext) {
        // Legacy plaintext password - compare trimmed values
        isPasswordValid = submittedPassword === shareLink.password.trim();
        
        // Migrate to hashed password on successful login
        if (isPasswordValid) {
          const saltRounds = 10;
          const hashedPassword = await bcrypt.hash(submittedPassword, saltRounds);
          await storage.updateShareLink(linkId, { password: hashedPassword });
          console.log(`[SECURITY] Migrated legacy plaintext password to bcrypt hash for share link ${linkId}`);
        }
      } else {
        // Modern bcrypt hashed password
        isPasswordValid = await bcrypt.compare(submittedPassword, shareLink.password);
      }
      
      if (!isPasswordValid) {
        // Log failed password attempt
        await storage.createAuditLog({
          eventType: "share_password_failed",
          userId: shareLink.createdBy,
          caseId: shareLink.caseId,
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
          metadata: {
            shareLinkId: linkId,
          },
          severity: "warning",
        });

        return res.status(401).json({ message: "Incorrect password" });
      }

      // Store password verification in session
      const sessionKey = `share_password_verified_${linkId}`;
      if (!req.session) {
        return res.status(500).json({ message: "Session not available" });
      }
      req.session[sessionKey] = true;

      // Log successful password verification
      await storage.createAuditLog({
        eventType: "share_password_verified",
        userId: shareLink.createdBy,
        caseId: shareLink.caseId,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        metadata: {
          shareLinkId: linkId,
        },
        severity: "info",
      });

      // Ensure the session cookie is written before responding (anonymous share visitors)
      await new Promise<void>((resolve, reject) => {
        req.session.save((err) => (err ? reject(err) : resolve()));
      });

      res.json({ 
        success: true, 
        message: "Password verified successfully" 
      });
    } catch (error: any) {
      console.error('Error verifying password:', error);
      next(error);
    }
  });

  // Client / external recipient: flag a correction on a verified secure share
  app.post("/api/share/:linkId/feedback", generalApiLimiter, async (req, res, next) => {
    try {
      const { linkId } = req.params;
      const parsed = shareFeedbackBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Validation error", errors: parsed.error.format() });
      }

      const shareLink = await storage.getShareLink(linkId);
      if (!shareLink) {
        return res.status(404).json({ message: "Share link not found" });
      }
      if (new Date() > new Date(shareLink.expiresAt)) {
        return res.status(410).json({ message: "Share link has expired" });
      }
      if (shareLink.smsProtection && !isShareSmsVerifiedInSession(req, linkId)) {
        return res.status(403).json({ message: "SMS verification required before submitting feedback" });
      }
      if (shareLink.password) {
        const sessionKey = `share_password_verified_${linkId}`;
        if (!req.session || !req.session[sessionKey]) {
          return res.status(403).json({ message: "Password verification required before submitting feedback" });
        }
      }

      const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const recentCount = await storage.countShareFeedbackForLink(linkId, since);
      if (recentCount >= 10) {
        const sender = shareLink.createdBy
          ? await senderLabelForUser(shareLink.createdBy)
          : { phrase: "the person who sent this", capitalised: "The person who sent this" };
        return res.status(429).json({
          message: `Too many correction flags from this link today. Please contact ${sender.phrase} directly.`,
        });
      }

      const { documentId, documentType, selectedText, message, category } = parsed.data;
      const sharedDocs = shareLink.sharedDocuments || ["attendance_note"];
      let resolvedDocumentId: string | null = null;
      let resolvedDocumentType: string | null = documentType?.trim() || null;

      if (documentId) {
        const docs = await storage.getActiveDocumentsByCase(shareLink.caseId, shareLink.createdBy);
        const doc = docs.find((d) => d.id === documentId);
        if (!doc || !sharedDocs.some((t: string) => documentMatchesSharedType(doc.type, t))) {
          return res.status(400).json({ message: "Document is not available on this share link" });
        }
        resolvedDocumentId = doc.id;
        resolvedDocumentType = doc.type;
      } else if (resolvedDocumentType) {
        if (!sharedDocs.some((t: string) => documentMatchesSharedType(resolvedDocumentType!, t))) {
          return res.status(400).json({ message: "Document type is not available on this share link" });
        }
      }

      const scrubbedMessage = scrubInsightComment(message) || message.trim().slice(0, 2000);
      const scrubbedQuote = selectedText?.trim()
        ? (scrubInsightComment(selectedText) || selectedText.trim().slice(0, 2000))
        : null;

      const feedback = await storage.createShareFeedback({
        shareLinkId: linkId,
        caseId: shareLink.caseId,
        documentId: resolvedDocumentId,
        documentType: resolvedDocumentType,
        recipientName: shareLink.recipientName,
        recipientEmail: shareLink.recipientEmail,
        category: category || "correction",
        selectedText: scrubbedQuote,
        message: scrubbedMessage,
        resolved: false,
        ipAddress: req.ip,
        userAgent: req.get("user-agent") || null,
      });

      await storage.createAuditLog({
        eventType: "share_feedback_submitted",
        userId: shareLink.createdBy,
        caseId: shareLink.caseId,
        documentId: resolvedDocumentId || undefined,
        ipAddress: req.ip,
        userAgent: req.get("user-agent"),
        metadata: {
          shareLinkId: linkId,
          feedbackId: feedback.id,
          recipientName: shareLink.recipientName,
          category: feedback.category,
          documentType: resolvedDocumentType,
          hasSelectedText: !!scrubbedQuote,
        },
        severity: "info",
      });

      res.status(201).json({ success: true, id: feedback.id });
    } catch (error: any) {
      next(error);
    }
  });

  // Auth user route — IP limiter BEFORE auth so unauthenticated floods are throttled.
  // Exempt from generalApiLimiter (see /api/ mount above); this is the dedicated throttle.
  app.get('/api/auth/user', authUserIpLimiter, isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      let user = await storage.getUser(userId);
      
      // If user not found in storage, upsert from claims (handles edge cases)
      if (!user) {
        user = await storage.upsertUser({
          id: req.user.claims.sub,
          email: req.user.claims.email,
          firstName: req.user.claims.first_name,
          lastName: req.user.claims.last_name,
          profileImageUrl: req.user.claims.profile_image_url,
        });
      }

      // Attach admin-provisioned evaluation firm if this email was reserved before login
      if (user && !user.firmId) {
        const claimed = await storage.claimEvaluationFirmLead(user.id, user.email);
        if (claimed) user = claimed;
      }
      
      // Add admin flag to user object (MVP: configurable via env)
      const ADMIN_USER_ID = getAdminUserId();
      const isAdmin = userId === ADMIN_USER_ID;
      const accessAllowed = await resolveUserAccessAllowed(
        userId,
        user?.email ?? req.user.claims?.email,
      );
      
      // Check waitlist status for non-admin users
      let waitlistStatus: string | null = null;
      if (!isAdmin && user?.email) {
        const waitlistEntry = await storage.getWaitlistEntryByEmail(user.email);
        waitlistStatus = waitlistEntry?.status ?? null;
      }
      
      const identities = await storage.getAuthIdentitiesForUser(userId);
      const authProviders = identities
        .map((identity) => identity.provider)
        .filter((provider): provider is "google" | "microsoft" =>
          provider === "google" || provider === "microsoft",
        );
      const sessionProvider =
        req.user?.authProvider === "google" || req.user?.authProvider === "microsoft"
          ? req.user.authProvider
          : null;
      let calendarAccounts: {
        google: { connected: boolean; email?: string };
        outlook: { connected: boolean; email?: string };
      } = {
        google: { connected: false },
        outlook: { connected: false },
      };
      try {
        calendarAccounts = await getConnectedProviders(userId, storage);
      } catch (calendarErr) {
        console.warn("[AUTH] Could not read calendar accounts for meeting default:", calendarErr);
      }
      // This login, then the calendar email that matches the signed-in address.
      const preferredCalendarProvider = resolveScheduleProvider({
        sessionProvider,
        loginEmail: user?.email ?? req.user.claims?.email,
        googleEmail: calendarAccounts.google.email,
        outlookEmail: calendarAccounts.outlook.email,
        googleConnected: calendarAccounts.google.connected,
        outlookConnected: calendarAccounts.outlook.connected,
        preferred:
          authProviders.includes("microsoft") && !authProviders.includes("google")
            ? "outlook"
            : "google",
      });

      let firmIsEvaluation = false;
      let evaluationActive = false;
      if (user?.firmId) {
        const firm = await storage.getFirm(user.firmId);
        if (firm?.isEvaluation) {
          firmIsEvaluation = true;
          const { enrichFirmEvaluationStatus } = await import("@shared/evaluationAccess");
          evaluationActive = enrichFirmEvaluationStatus(firm).evaluationActive ?? false;
        }
      }

      const userWithFlags = {
        ...user,
        isAdmin,
        accessAllowed,
        waitlistStatus,
        role: isAdmin ? 'admin' : (user?.role || 'solicitor'),
        authProviders,
        preferredCalendarProvider,
        firmIsEvaluation,
        evaluationActive,
      };
      
      res.json(userWithFlags);
    } catch (error) {
      next(error);
    }
  });

  // ==================== STRIPE BILLING ROUTES ====================
  
  // Get Stripe publishable key (public route for checkout)
  app.get('/api/stripe/config', async (req, res, next) => {
    try {
      const publishableKey = await getStripePublishableKey();
      res.json({ publishableKey });
    } catch (error) {
      next(error);
    }
  });

  // Get products and prices (public for landing page)
  app.get('/api/stripe/products', async (req, res, next) => {
    try {
      const rows = await stripeService.listProductsWithPrices();
      
      // Group prices by product
      const productsMap = new Map();
      for (const row of rows as any[]) {
        if (!productsMap.has(row.product_id)) {
          productsMap.set(row.product_id, {
            id: row.product_id,
            name: row.product_name,
            description: row.product_description,
            active: row.product_active,
            metadata: row.product_metadata,
            prices: []
          });
        }
        if (row.price_id) {
          productsMap.get(row.product_id).prices.push({
            id: row.price_id,
            unit_amount: row.unit_amount,
            currency: row.currency,
            recurring: row.recurring,
            active: row.price_active,
            metadata: row.price_metadata,
          });
        }
      }

      res.json({ products: Array.from(productsMap.values()) });
    } catch (error) {
      next(error);
    }
  });

  // Get user's subscription status (authenticated)
  app.get('/api/subscription', isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const user = await storage.getUser(userId);
      
      if (!user?.stripeSubscriptionId) {
        return res.json({ 
          subscription: null,
          status: user?.subscriptionStatus || null,
          plan: user?.subscriptionPlan || null,
          trialEndsAt: user?.trialEndsAt || null,
        });
      }

      const subscription = await stripeService.getSubscription(user.stripeSubscriptionId);
      res.json({ 
        subscription,
        status: user.subscriptionStatus,
        plan: user.subscriptionPlan,
        trialEndsAt: user.trialEndsAt,
      });
    } catch (error) {
      next(error);
    }
  });

  // Create checkout session
  app.post('/api/stripe/checkout', isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { priceId } = req.body;

      if (!priceId) {
        return res.status(400).json({ message: 'priceId is required' });
      }
      // Only the configured Boutique prices may be bought, and never with a trial chosen by the browser.
      // Trials are granted by Jazz as evaluations, not at checkout.
      if (!allowedBoutiquePriceIds(process.env, BOUTIQUE_MONTHLY_PRICE_ID).includes(String(priceId))) {
        return res.status(400).json({ message: 'That price is not available.' });
      }
      const trialDays = 0;

      let user = await storage.getUser(userId);
      
      // Create Stripe customer if not exists
      let customerId = user?.stripeCustomerId;
      if (!customerId) {
        const customer = await stripeService.createCustomer(
          user?.email || req.user.claims.email,
          userId,
          `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || undefined
        );
        await storage.updateUserStripeInfo(userId, { stripeCustomerId: customer.id });
        customerId = customer.id;
      }

      // Get base URL for redirects
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      
      const session = await stripeService.createCheckoutSession(
        customerId,
        priceId,
        `${baseUrl}/?checkout=success`,
        `${baseUrl}/?checkout=cancel`,
        trialDays
      );

      res.json({ url: session.url });
    } catch (error) {
      next(error);
    }
  });

  // Create customer portal session (manage subscription)
  app.post('/api/stripe/portal', isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const user = await storage.getUser(userId);

      if (!user?.stripeCustomerId) {
        return res.status(400).json({ message: 'No subscription found' });
      }

      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const session = await stripeService.createCustomerPortalSession(
        user.stripeCustomerId,
        `${baseUrl}/settings`
      );

      res.json({ url: session.url });
    } catch (error) {
      next(error);
    }
  });

  // ==================== END STRIPE BILLING ROUTES ====================

  // Client routes
  app.get("/api/clients", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const clientsList = await storage.getClientsByUser(userId);
      res.json(clientsList);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/clients/search", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const query = req.query.q as string;
      if (!query || query.trim().length < 1) {
        return res.json([]);
      }
      const results = await storage.searchClients(query.trim(), userId);
      res.json(results);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/clients/:id", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const client = await storage.getClient(req.params.id, userId);
      if (!client) {
        return res.status(404).json({ message: "Client not found" });
      }
      res.json(client);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/clients/:id/cases", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const client = await storage.getClient(req.params.id, userId);
      if (!client) {
        return res.status(404).json({ message: "Client not found" });
      }
      const clientCases = await storage.getCasesByClientId(req.params.id, userId);
      res.json(clientCases);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/clients", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { insertClientSchema } = await import("@shared/schema");
      const validatedData = insertClientSchema.parse(req.body);
      const client = await storage.createClient(validatedData, userId);
      res.status(201).json(client);
    } catch (error) {
      next(error);
    }
  });

  app.patch("/api/clients/:id", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const allowedFields = ["name", "email", "phone", "address", "companyName", "amlRiskLevel", "amlRiskLastReviewed", "clioClientId", "dateOfBirth"];
      const sanitized: Record<string, any> = {};
      for (const key of allowedFields) {
        if (key in req.body) {
          sanitized[key] = req.body[key];
        }
      }
      if (sanitized.amlRiskLevel && !["low", "medium", "high"].includes(sanitized.amlRiskLevel)) {
        return res.status(400).json({ message: "amlRiskLevel must be 'low', 'medium', or 'high'" });
      }
      if (sanitized.email && typeof sanitized.email !== "string") {
        return res.status(400).json({ message: "email must be a string" });
      }
      if (sanitized.name !== undefined && (!sanitized.name || typeof sanitized.name !== "string" || !sanitized.name.trim())) {
        return res.status(400).json({ message: "name is required and must be a non-empty string" });
      }
      const client = await storage.updateClient(req.params.id, sanitized, userId);
      if (!client) {
        return res.status(404).json({ message: "Client not found" });
      }
      res.json(client);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/clients/migrate", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const count = await storage.migrateExistingClientsFromCases(userId);
      res.json({ migrated: count });
    } catch (error) {
      next(error);
    }
  });

  // Protected Case routes
  app.post("/api/cases", isAuthenticated, caseCreationLimiter, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const parsed = insertCaseSchema.parse(req.body);
      const validatedData: InsertCase = {
        title: parsed.title as string,
        clientName: String(parsed.clientName ?? ""),
        clientId: parsed.clientId as string | undefined,
        matterKind: normalizeMatterKind(parsed.matterKind),
        hasExternalAttendees: Boolean(parsed.hasExternalAttendees),
        matterReference: parsed.matterReference as string | undefined,
        status: parsed.status as InsertCase["status"],
        priority: parsed.priority as InsertCase["priority"],
        sourceType: parsed.sourceType as InsertCase["sourceType"],
        templateId: parsed.templateId as string | undefined,
        parentCaseId: parsed.parentCaseId as string | undefined,
        riskLevel: parsed.riskLevel as InsertCase["riskLevel"],
        practiceArea: parsed.practiceArea as InsertCase["practiceArea"],
        conflictCheckCompleted: Boolean(parsed.conflictCheckCompleted),
        conflictCheckNote: parsed.conflictCheckNote as string | undefined,
        costsEstimate: parsed.costsEstimate as string | undefined,
        textNotes: parsed.textNotes as string | undefined,
        litigationHold: Boolean(parsed.litigationHold),
        litigationHoldReason: parsed.litigationHoldReason as string | undefined,
      };

      // Inherit from parent case first so child/dictation matters keep the parent's kind
      if (validatedData.parentCaseId) {
        const parentCase = await storage.getCase(validatedData.parentCaseId, userId);
        if (parentCase) {
          validatedData.matterKind = normalizeMatterKind(
            (parentCase as { matterKind?: string }).matterKind,
          );
          if (!validatedData.practiceArea && parentCase.practiceArea) {
            validatedData.practiceArea = parentCase.practiceArea;
          }
          if (!validatedData.conflictCheckCompleted && parentCase.conflictCheckCompleted) {
            validatedData.conflictCheckCompleted = true;
          }
          if (isClientMatterKind(validatedData.matterKind) && !validatedData.clientId && parentCase.clientId) {
            validatedData.clientId = parentCase.clientId;
            const parentClient = await storage.getClient(parentCase.clientId, userId);
            if (parentClient) {
              validatedData.clientName = parentClient.name;
            }
          }
        }
      }

      const matterKind = normalizeMatterKind(validatedData.matterKind);
      validatedData.matterKind = matterKind;
      const isClientMatter = isClientMatterKind(matterKind);

      // Enforce client linkage on new top-level client matters
      if (isClientMatter && !validatedData.clientId && !validatedData.parentCaseId) {
        return res.status(400).json({ message: "A client must be selected or created before creating a case" });
      }

      if (!isClientMatter) {
        // Non-client matters may optionally link a real client-registry record
        // purely for cross-matter continuity (finding the same person again) -
        // never for billing/engagement purposes. The ownership check below
        // (if clientId is set) overwrites clientName with the real name.
        validatedData.clientName = partyLabelForMatterKind(matterKind);
        validatedData.conflictCheckCompleted = false;
        validatedData.conflictCheckNote = undefined;
      } else {
        validatedData.hasExternalAttendees = false;
      }

      // If clientId provided, verify ownership and derive clientName
      if (validatedData.clientId) {
        const client = await storage.getClient(validatedData.clientId, userId);
        if (!client) {
          return res.status(400).json({ message: "Invalid client: not found or not owned by you" });
        }
        validatedData.clientName = client.name;
      }

      if (!validatedData.clientName?.trim()) {
        validatedData.clientName = isClientMatter
          ? ""
          : partyLabelForMatterKind(matterKind);
      }
      if (isClientMatter && !validatedData.clientName?.trim() && !validatedData.parentCaseId) {
        return res.status(400).json({ message: "Client name is required" });
      }

      if (isClientMatter && !validatedData.parentCaseId && !validatedData.practiceArea) {
        return res.status(400).json({ message: "Practice area is required for new cases" });
      }

      if (
        isClientMatter &&
        !validatedData.parentCaseId &&
        !validatedData.conflictCheckCompleted &&
        !validatedData.conflictCheckNote?.trim()
      ) {
        return res.status(400).json({ message: "Either confirm the conflict check or provide a reason for deferral" });
      }

      if (!isClientMatter) {
        // No client to instruct - record that honestly rather than claiming
        // instructions were taken on a matter with no client.
        validatedData.instructionStatus = "not_applicable";
      }

      const newCase = await storage.createCase(validatedData, userId);
      await logAuditEvent(userId, "case_created", {
        caseId: newCase.id,
        req,
        metadata: { action: "create", matterKind: newCase.matterKind ?? matterKind },
      });

      if (isClientMatter && validatedData.conflictCheckCompleted !== undefined) {
        await logAuditEvent(userId, "case_updated", {
          caseId: newCase.id,
          req,
          metadata: {
            action: "conflict_check",
            conflictCheckCompleted: validatedData.conflictCheckCompleted,
            conflictCheckNote: validatedData.conflictCheckNote || null,
          },
        });
      }

      // Client care letters are produced once the firm has been instructed.
      if (isClientMatter && parseInstructionStatus(newCase.instructionStatus) === "instructed") {
        void import("./services/clientCareLetterService")
          .then(({ ensureClientCareLetter }) => ensureClientCareLetter(newCase, userId))
          .catch((err) => {
            console.error(`[CLIENT_CARE_LETTER] Auto-generation failed for case ${newCase.id}:`, err);
          });
      }

      res.json(newCase);
    } catch (error: any) {
      if (error.name === "ZodError") {
        return res.status(400).json({ message: error.message });
      }
      next(error);
    }
  });

  app.get("/api/cases", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      // Include archived cases so the dashboard can show them in the Archived tab
      const includeArchived = req.query.includeArchived !== 'false';
      // Repair stuck "Review" matters: fully adopted docs but reviewed still false
      await storage.reconcileFullyAdoptedCases(userId);
      const cases = await storage.getCases(userId, includeArchived);
      res.json(cases);
    } catch (error: any) {
      next(error);
    }
  });

  // Dashboard attention stats - audio expiring soon
  app.get("/api/dashboard/attention-stats", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const audioExpiring = await storage.getExpiringAudio(userId, 24);
      // The list lets the dashboard say which recording and when, with a way to listen back first.
      res.json({ audioExpiringCount: audioExpiring.length, audioExpiring });
    } catch (error: any) {
      next(error);
    }
  });

  // Dashboard enhanced stats - productivity metrics
  app.get("/api/dashboard/productivity-stats", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const range = req.query.range as string | undefined;
      let since: Date | undefined;
      if (range === "7d") {
        since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      } else if (range === "30d") {
        since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      }
      const stats = await storage.getProductivityStats(userId, since);
      res.json(stats);
    } catch (error: any) {
      next(error);
    }
  });

  // Search cases
  app.get("/api/search", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const query = req.query.q as string;
      
      if (!query || query.trim().length === 0) {
        return res.json([]);
      }
      
      const cases = await storage.searchCases(query.trim(), userId);
      res.json(cases);
    } catch (error: any) {
      next(error);
    }
  });
  
  // Enhanced search with match details
  app.get("/api/search/enhanced", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const query = req.query.q as string;
      const documentType = req.query.type as 'transcript' | 'attendance_note' | 'summary' | 'all' | undefined;
      const dateRange = req.query.dateRange as 'today' | 'week' | 'month' | 'year' | 'all' | undefined;
      
      if (!query || query.trim().length === 0) {
        return res.json([]);
      }
      
      const results = await storage.searchCasesWithMatches(query.trim(), userId, {
        documentType: documentType || 'all',
        dateRange: dateRange || 'all',
      });
      
      res.json(results);
    } catch (error: any) {
      next(error);
    }
  });
  
  // Search history
  app.get("/api/search/history", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const limit = parseInt(req.query.limit as string) || 10;
      
      const history = await storage.getSearchHistory(userId, limit);
      res.json(history);
    } catch (error: any) {
      next(error);
    }
  });
  
  app.post("/api/search/history", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { query, resultCount } = req.body;
      
      if (!query || query.trim().length === 0) {
        return res.status(400).json({ error: "Query is required" });
      }
      
      const historyEntry = await storage.createSearchHistory({
        userId,
        query: query.trim(),
        resultCount: resultCount || 0,
      });
      
      res.json(historyEntry);
    } catch (error: any) {
      next(error);
    }
  });
  
  app.delete("/api/search/history", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      await storage.clearSearchHistory(userId);
      res.json({ success: true });
    } catch (error: any) {
      next(error);
    }
  });

  app.get("/api/cases/:id", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseData = await storage.getCase(req.params.id, userId);
      
      if (!caseData) {
        return res.status(404).json({ message: "Case not found" });
      }
      
      // Log case view for audit trail
      await logAuditEvent(userId, "case_viewed", {
        caseId: req.params.id,
        metadata: { clientName: caseData.clientName, title: caseData.title },
        req,
      });
      await logPersonnelMatterAccess({
        userId,
        caseId: req.params.id,
        resource: "case",
        req,
        metadata: { title: caseData.title },
      });
      
      res.json(caseData);
    } catch (error: any) {
      next(error);
    }
  });

  app.get("/api/cases/:id/audio-recordings", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseData = await storage.getCase(req.params.id, userId);

      if (!caseData) {
        return res.status(404).json({ message: "Case not found" });
      }

      const recordings = await storage.getAudioRecordingsByCaseId(req.params.id);
      res.json(recordings.map((recording) => ({
        id: recording.id,
        meetingSessionId: recording.meetingSessionId,
        consentSegmentPath: recording.consentSegmentPath,
        consentDurationSeconds: recording.consentDurationSeconds,
        duration: recording.duration,
        recordedAt: recording.recordedAt,
        expiresAt: recording.expiresAt,
        holdReleaseGraceUntil: recording.holdReleaseGraceUntil,
        colpReviewStatus: recording.colpReviewStatus,
        deletedAt: recording.deletedAt,
      })));
    } catch (error: any) {
      next(error);
    }
  });

  // At-a-glance facts for the dashboard quick view. Counts and statuses only:
  // no document, transcript or note content leaves the server here.
  app.get("/api/cases/:id/summary", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseData = await storage.getCase(req.params.id, userId);
      if (!caseData) {
        return res.status(404).json({ message: "Case not found" });
      }
      const [sessions, recordings, documents, actionItems] = await Promise.all([
        storage.getMeetingSessionsByCase(caseData.id, userId),
        storage.getAudioRecordingsByCaseId(caseData.id),
        storage.getActiveDocumentsByCase(caseData.id, userId),
        storage.getActionItemsByCase(caseData.id, userId),
      ]);
      res.json(buildCaseSummary({ sessions, recordings, documents, actionItems }));
    } catch (error: any) {
      next(error);
    }
  });

  app.get("/api/cases/:id/processing-status", isAuthenticated, pollingLimiter, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;

      // Unstick further-version jobs orphaned by deploy/restart before reporting status
      const { recoverStuckProduceVersionCase } = await import("./services/stuckProduceVersionRecovery");
      await recoverStuckProduceVersionCase(storage, caseId, userId);
      
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) {
        return res.status(404).json({ message: "Case not found" });
      }
      
      const metadata = (caseData.aiProcessingMetadata as any) || {};
      
      res.json({
        status: caseData.status,
        processingMetadata: {
          status: metadata.status || 'not_started',
          progress: metadata.progress || 0,
          currentStep: metadata.currentStep || '',
          totalCost: metadata.totalCost || 0,
          totalTokens: metadata.totalTokens || 0,
          error: metadata.error,
          completedAt: metadata.completedAt,
          undertakingCandidates: metadata.undertakingCandidates || [],
          dismissedUndertakingQuotes: metadata.dismissedUndertakingQuotes || [],
          produceVersionFailed: metadata.produceVersionFailed === true,
          produceVersionError: metadata.produceVersionError,
        }
      });
    } catch (error: any) {
      next(error);
    }
  });

  app.patch("/api/cases/:id/processing-status", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;

      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) {
        return res.status(404).json({ message: "Case not found" });
      }

      const patchSchema = z.object({
        dismissedUndertakingQuote: z.string().min(1).max(10000),
      });
      const parsed = patchSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Validation failed", errors: parsed.error.flatten().fieldErrors });
      }

      const metadata = (caseData.aiProcessingMetadata as any) || {};
      const dismissedQuotes: string[] = metadata.dismissedUndertakingQuotes || [];
      if (!dismissedQuotes.includes(parsed.data.dismissedUndertakingQuote)) {
        dismissedQuotes.push(parsed.data.dismissedUndertakingQuote);
      }

      await storage.updateCase(caseId, {
        aiProcessingMetadata: {
          ...metadata,
          dismissedUndertakingQuotes: dismissedQuotes,
        },
      }, userId);

      res.json({ success: true });
    } catch (error: any) {
      next(error);
    }
  });

  // Case action routes
  app.post("/api/cases/:id/review", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { reviewed } = req.body;
      
      if (typeof reviewed !== 'boolean') {
        return res.status(400).json({ message: "reviewed field must be a boolean" });
      }
      
      const updatedCase = await storage.markCaseAsReviewed(req.params.id, reviewed, userId);
      
      if (!updatedCase) {
        return res.status(404).json({ message: "Case not found" });
      }
      
      await logAuditEvent(userId, "case_updated", {
        caseId: req.params.id,
        metadata: { action: "mark_reviewed", reviewed },
        req,
      });
      
      res.json(updatedCase);
    } catch (error: any) {
      next(error);
    }
  });

  app.post("/api/cases/:id/archive", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { archived } = req.body;
      
      if (typeof archived !== 'boolean') {
        return res.status(400).json({ message: "archived field must be a boolean" });
      }
      
      const updatedCase = await storage.archiveCase(req.params.id, archived, userId);
      
      if (!updatedCase) {
        return res.status(404).json({ message: "Case not found" });
      }
      
      await logAuditEvent(userId, "case_updated", {
        caseId: req.params.id,
        metadata: { action: "archive", archived },
        req,
      });
      
      res.json(updatedCase);
    } catch (error: any) {
      next(error);
    }
  });

  app.post("/api/cases/:id/assign", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { assignedToUserId } = req.body;
      
      if (assignedToUserId !== null && typeof assignedToUserId !== 'string') {
        return res.status(400).json({ message: "assignedToUserId must be a string or null" });
      }
      
      const updatedCase = await storage.assignCaseToUser(req.params.id, assignedToUserId, userId);
      
      if (!updatedCase) {
        return res.status(404).json({ message: "Case not found" });
      }
      
      await logAuditEvent(userId, "case_updated", {
        caseId: req.params.id,
        metadata: { action: "assign", assignedToUserId },
        req,
      });
      
      res.json(updatedCase);
    } catch (error: any) {
      next(error);
    }
  });

  app.get("/api/cases/:id/handover-candidates", isAuthenticated, requireFeatureVisible("caseHandover"), async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseRecord = await storage.getCaseById(req.params.id);
      if (!caseRecord) {
        return res.status(404).json({ message: "Case not found" });
      }
      const isCreator = caseRecord.createdBy === userId;
      const isAssignee = caseRecord.assignedToUserId === userId;
      const actingUser = await storage.getUser(userId);
      const isAdmin = actingUser?.role === 'admin';
      if (!isCreator && !isAssignee && !isAdmin) {
        return res.status(403).json({ message: "Access denied" });
      }
      if (!actingUser?.firmId) {
        return res.json([]);
      }

      const firmMembers = await storage.getFirmMembers(actingUser.firmId);
      const candidates = firmMembers
        .filter(member => member.id !== userId && member.id !== SYSTEM_USER_ID)
        .map(member => ({
          id: member.id,
          firstName: member.firstName,
          lastName: member.lastName,
        }));
      res.json(candidates);
    } catch (error: any) {
      next(error);
    }
  });

  app.post("/api/cases/:id/handover", isAuthenticated, requireFeatureVisible("caseHandover"), async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { newFeeEarnerId, handoverNote } = req.body;

      if (!newFeeEarnerId || typeof newFeeEarnerId !== 'string') {
        return res.status(400).json({ message: "newFeeEarnerId is required" });
      }

      if (newFeeEarnerId === userId) {
        return res.status(400).json({ message: "Cannot hand over a case to yourself" });
      }

      const caseRecord = await storage.getCaseById(req.params.id);
      if (!caseRecord) {
        return res.status(404).json({ message: "Case not found" });
      }

      const isCreator = caseRecord.createdBy === userId;
      const isAssignee = caseRecord.assignedToUserId === userId;
      const actingUser = await storage.getUser(userId);
      const isAdmin = actingUser?.role === 'admin';
      if (!isCreator && !isAssignee && !isAdmin) {
        return res.status(403).json({ message: "Only the case owner, current assignee, or an admin can initiate a handover" });
      }

      const incomingUser = await storage.getUser(newFeeEarnerId);
      if (!incomingUser) {
        return res.status(404).json({ message: "Incoming solicitor not found" });
      }
      if (!actingUser?.firmId || incomingUser.firmId !== actingUser.firmId || incomingUser.removedAt) {
        return res.status(400).json({ message: "Incoming solicitor must be an active member of your firm" });
      }

      const outgoingUserId = caseRecord.assignedToUserId || caseRecord.createdBy;
      let outgoingSolicitorName = outgoingUserId;
      if (outgoingUserId) {
        const outgoingUser = await storage.getUser(outgoingUserId);
        if (outgoingUser) {
          outgoingSolicitorName = [outgoingUser.firstName, outgoingUser.lastName].filter(Boolean).join(' ') || outgoingUser.email || outgoingUserId;
        }
      }
      const incomingSolicitorName = [incomingUser.firstName, incomingUser.lastName].filter(Boolean).join(' ') || incomingUser.email || newFeeEarnerId;
      const handoverTimestamp = new Date().toISOString();

      const updatedCase = await storage.updateCase(req.params.id, { assignedToUserId: newFeeEarnerId }, caseRecord.createdBy);

      await logAuditEvent(userId, "case_handover", {
        caseId: req.params.id,
        metadata: {
          outgoingSolicitorId: outgoingUserId,
          outgoingSolicitorName,
          incomingSolicitorId: newFeeEarnerId,
          incomingSolicitorName,
          handoverNote: handoverNote || "",
          handoverTimestamp,
        },
        req,
      });

      await logAuditEvent(newFeeEarnerId, "case_handover_received", {
        caseId: req.params.id,
        metadata: {
          outgoingSolicitorId: outgoingUserId,
          outgoingSolicitorName,
          incomingSolicitorId: newFeeEarnerId,
          incomingSolicitorName,
          handoverNote: handoverNote || "",
          handoverTimestamp,
        },
        req,
      });

      res.json(updatedCase);
    } catch (error: any) {
      next(error);
    }
  });

  app.get("/api/cases/:id/handover-history", isAuthenticated, requireFeatureVisible("caseHandover"), async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseRecord = await storage.getCaseById(req.params.id);
      if (!caseRecord) {
        return res.status(404).json({ message: "Case not found" });
      }
      const isCreator = caseRecord.createdBy === userId;
      const isAssignee = caseRecord.assignedToUserId === userId;
      const actingUser = await storage.getUser(userId);
      const isAdmin = actingUser?.role === 'admin';
      if (!isCreator && !isAssignee && !isAdmin) {
        return res.status(403).json({ message: "Access denied" });
      }

      const auditLogs = await storage.getAuditLogsByCase(req.params.id);
      const handoverEvents = auditLogs.filter(log => log.eventType === 'case_handover');
      res.json(handoverEvents);
    } catch (error: any) {
      next(error);
    }
  });

  app.get("/api/cases/:id/external-documents", isAuthenticated, requireFeatureVisible("externalReferences"), async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseRecord = await storage.getCase(req.params.id, userId);
      if (!caseRecord) {
        return res.status(404).json({ message: "Case not found" });
      }
      const refs = await storage.getExternalDocumentRefs(req.params.id);
      res.json(refs);
    } catch (error: any) {
      next(error);
    }
  });

  app.post("/api/cases/:id/external-documents", isAuthenticated, requireFeatureVisible("externalReferences"), async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseRecord = await storage.getCase(req.params.id, userId);
      if (!caseRecord) {
        return res.status(404).json({ message: "Case not found" });
      }

      const { insertExternalDocumentRefSchema } = await import("@shared/schema");
      const body = { ...req.body, caseId: req.params.id };
      if (body.documentDate === null || body.documentDate === "" || body.documentDate === undefined) {
        delete body.documentDate;
      }
      const validated = insertExternalDocumentRefSchema.parse(body);

      const ref = await storage.createExternalDocumentRef(validated, userId);

      await logAuditEvent(userId, "external_document_referenced", {
        caseId: req.params.id,
        metadata: {
          externalDocRefId: ref.id,
          description: validated.description,
          documentType: validated.documentType,
          documentDate: validated.documentDate?.toISOString() || null,
          providedBy: validated.providedBy,
        },
        req,
      });

      res.json(ref);
    } catch (error: any) {
      next(error);
    }
  });

  // Time Entry routes
  app.get("/api/cases/:id/time-entries", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseRecord = await storage.getCase(req.params.id, userId);
      if (!caseRecord) {
        return res.status(404).json({ message: "Case not found" });
      }
      const entries = await storage.getTimeEntriesByCase(req.params.id);
      res.json(entries);
    } catch (error: any) {
      next(error);
    }
  });

  app.post("/api/cases/:id/time-entries", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseRecord = await storage.getCase(req.params.id, userId);
      if (!caseRecord) {
        return res.status(404).json({ message: "Case not found" });
      }
      const sessionIdSchema = z.string().uuid("A valid session reference is required");
      const meetingSessionId = sessionIdSchema.parse(req.body.meetingSessionId);
      const session = await storage.getMeetingSession(meetingSessionId);
      if (!session || session.caseId !== req.params.id) {
        return res.status(400).json({ message: "Session does not belong to this matter" });
      }
      const body = { ...req.body, caseId: req.params.id, userId };
      const validated = insertTimeEntrySchema.parse(body);
      const entry = await storage.createTimeEntry(validated);
      await logAuditEvent(userId, "time_entry_created", {
        caseId: req.params.id,
        metadata: {
          timeEntryId: entry.id,
          meetingSessionId: entry.meetingSessionId,
          durationMinutes: entry.durationMinutes,
          units: Math.ceil(entry.durationMinutes / 6),
          sourceDurationSeconds: session.durationSeconds,
          action: "create",
        },
        req,
      });
      res.json(entry);
    } catch (error: any) {
      next(error);
    }
  });

  app.patch("/api/time-entries/:id", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const entry = await storage.getTimeEntry(req.params.id);
      if (!entry) {
        return res.status(404).json({ message: "Time entry not found" });
      }
      if (entry.userId !== userId) {
        return res.status(403).json({ message: "Not authorised" });
      }
      const updateSchema = z.object({
        durationMinutes: z.number().int().min(1).optional(),
        description: z.string().min(1).max(5000).optional(),
        hourlyRate: z.string().regex(/^\d+(\.\d{1,2})?$/, "Must be a valid decimal number").optional(),
        status: z.enum(["draft", "confirmed"]).optional(),
        meetingSessionId: z.string().uuid().optional(),
      });
      const validated = updateSchema.parse(req.body);
      if (validated.meetingSessionId) {
        const session = await storage.getMeetingSession(validated.meetingSessionId);
        if (!session || session.caseId !== entry.caseId) {
          return res.status(400).json({ message: "Session does not belong to this matter" });
        }
      }
      const updated = await storage.updateTimeEntry(req.params.id, validated);
      if (!updated) {
        return res.status(404).json({ message: "Time entry not found" });
      }
      const changedFields = Object.keys(validated).filter(
        (field) => entry[field as keyof typeof entry] !== updated[field as keyof typeof updated],
      );
      await logAuditEvent(userId, "time_entry_updated", {
        caseId: entry.caseId,
        metadata: {
          timeEntryId: entry.id,
          meetingSessionId: updated.meetingSessionId,
          changedFields,
          before: Object.fromEntries(changedFields.map((field) => [field, entry[field as keyof typeof entry]])),
          after: Object.fromEntries(changedFields.map((field) => [field, updated[field as keyof typeof updated]])),
          durationMinutes: updated.durationMinutes,
          units: Math.ceil(updated.durationMinutes / 6),
          action: "update",
        },
        req,
      });
      res.json(updated);
    } catch (error: any) {
      next(error);
    }
  });

  app.delete("/api/time-entries/:id", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const entry = await storage.getTimeEntry(req.params.id);
      if (!entry) {
        return res.status(404).json({ message: "Time entry not found" });
      }
      if (entry.userId !== userId) {
        return res.status(403).json({ message: "Not authorised" });
      }
      await storage.deleteTimeEntry(req.params.id);
      await logAuditEvent(userId, "time_entry_deleted", {
        caseId: entry.caseId,
        metadata: {
          timeEntryId: entry.id,
          meetingSessionId: entry.meetingSessionId,
          durationMinutes: entry.durationMinutes,
          units: Math.ceil(entry.durationMinutes / 6),
          action: "delete",
        },
        req,
      });
      res.json({ success: true });
    } catch (error: any) {
      next(error);
    }
  });

  app.get("/api/time-entries", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const ADMIN_USER_ID = process.env.ADMIN_USER_ID || "48381245";
      const isAdmin = userId === ADMIN_USER_ID;
      const startDate = req.query.startDate ? new Date(req.query.startDate as string) : undefined;
      const endDate = req.query.endDate ? new Date(req.query.endDate as string) : undefined;
      if (isAdmin) {
        const entries = await storage.getAllTimeEntries(startDate, endDate);
        res.json(entries);
      } else {
        const entries = await storage.getTimeEntriesByUser(userId, startDate, endDate);
        res.json(entries);
      }
    } catch (error: any) {
      next(error);
    }
  });

  app.get("/api/time-entries/export-csv", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const ADMIN_USER_ID = process.env.ADMIN_USER_ID || "48381245";
      const isAdmin = userId === ADMIN_USER_ID;
      const startDate = req.query.startDate ? new Date(req.query.startDate as string) : undefined;
      const endDate = req.query.endDate ? new Date(req.query.endDate as string) : undefined;
      const entries = isAdmin
        ? await storage.getAllTimeEntries(startDate, endDate)
        : await storage.getTimeEntriesByUser(userId, startDate, endDate);

      const csvHeader = "Date,Fee Earner,Matter,Client,Session,Hours,Minutes,Units\n";
      const csvRows = entries.map(e => {
        const date = new Date(e.createdAt).toISOString().split('T')[0];
        const escape = (s: string | undefined | null) => `"${(s || '').replace(/"/g, '""')}"`;
        const session = (e as any).sessionTitle
          || ((e as any).sessionRecordingType
            ? String((e as any).sessionRecordingType).replace(/_/g, " ")
            : "Unlinked legacy entry");
        return `${date},${escape((e as any).userName)},${escape((e as any).caseTitle)},${escape((e as any).clientName)},${escape(session)},${Math.floor(e.durationMinutes / 60)},${e.durationMinutes % 60},${Math.ceil(e.durationMinutes / 6)}`;
      }).join("\n");

      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="time-entries.csv"');
      res.send(csvHeader + csvRows);
    } catch (error: any) {
      next(error);
    }
  });

  app.patch("/api/user/hourly-rate", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const rateSchema = z.object({
        hourlyRate: z.string().regex(/^\d+(\.\d{1,2})?$/, "Must be a valid decimal number"),
      });
      const { hourlyRate } = rateSchema.parse(req.body);
      const user = await storage.updateUserHourlyRate(userId, hourlyRate);
      res.json(user);
    } catch (error: any) {
      next(error);
    }
  });

  // Confirm display name once (locks afterward). Admins force-update via /api/admin/users/:id/display-name.
  app.patch("/api/user/display-name", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const nameSchema = z.object({
        firstName: z.string().min(1).max(100).transform((s) => s.trim()),
        lastName: z.string().min(1).max(100).transform((s) => s.trim()),
      });
      const { firstName, lastName } = nameSchema.parse(req.body);
      const user = await storage.confirmUserDisplayName(userId, { firstName, lastName });
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      res.json(user);
    } catch (error: any) {
      if (error?.name === "DisplayNameAlreadyConfirmedError") {
        return res.status(409).json({ message: error.message });
      }
      next(error);
    }
  });

  app.post("/api/time-entries/:id/push-to-clio", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const entry = await storage.getTimeEntry(req.params.id);
      if (!entry) {
        return res.status(404).json({ message: "Time entry not found" });
      }
      if (entry.userId !== userId) {
        return res.status(403).json({ message: "Not authorised" });
      }
      if (entry.status !== 'confirmed') {
        return res.status(400).json({ message: "Only confirmed time entries can be pushed to Clio" });
      }
      res.status(501).json({ message: "Clio integration not yet configured. Please connect your Clio account in Settings." });
    } catch (error: any) {
      next(error);
    }
  });

  // Quick Notes routes
  app.post("/api/cases/:id/quick-notes", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { content } = req.body;

      if (!content || typeof content !== 'string' || !content.trim()) {
        return res.status(400).json({ message: "Content is required" });
      }

      // Verify case exists and belongs to user
      const caseRecord = await storage.getCase(req.params.id, userId);
      if (!caseRecord) {
        return res.status(404).json({ message: "Case not found" });
      }

      const quickNote = await storage.createQuickNote({
        caseId: req.params.id,
        content: content.trim(),
      }, userId);

      await logAuditEvent(userId, "quick_note_added", {
        caseId: req.params.id,
        metadata: { 
          noteLength: content.length,
          quickNoteId: quickNote.id,
        },
        req,
      });

      res.json(quickNote);
    } catch (error: any) {
      next(error);
    }
  });

  app.get("/api/cases/:id/quick-notes", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const quickNotes = await storage.getQuickNotesByCase(req.params.id, userId);
      res.json(quickNotes);
    } catch (error: any) {
      next(error);
    }
  });

  app.patch("/api/cases/:id", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { priority, deadline, deadlineIsAllDay, textNotes, conflictCheckCompleted, conflictCheckNote, practiceArea } = req.body;
      
      // Get current case to verify access
      const currentCase = await storage.getCase(req.params.id, userId);
      if (!currentCase) {
        return res.status(404).json({ message: "Case not found" });
      }
      
      // Build update object with only provided fields
      const updates: any = {};
      if (priority !== undefined) updates.priority = priority;
      if (deadline !== undefined) {
        updates.deadline = deadline ? new Date(deadline) : null;
      }
      if (deadlineIsAllDay !== undefined) updates.deadlineIsAllDay = deadlineIsAllDay;
      if (textNotes !== undefined) updates.textNotes = textNotes;
      if (conflictCheckCompleted !== undefined) updates.conflictCheckCompleted = conflictCheckCompleted;
      if (conflictCheckNote !== undefined) updates.conflictCheckNote = conflictCheckNote;
      if (practiceArea !== undefined) {
        if ((PRACTICE_AREAS as readonly string[]).includes(practiceArea)) {
          updates.practiceArea = practiceArea;
        }
      }
      
      // Update the case
      const updatedCase = await storage.updateCase(req.params.id, updates, userId);
      
      // Log specific audit events for different update types
      if (textNotes !== undefined) {
        await logAuditEvent(userId, "quick_note_added", {
          caseId: req.params.id,
          metadata: { 
            noteLength: textNotes?.length || 0,
            hasContent: !!textNotes?.trim(),
          },
          req,
        });
      }
      
      if (deadline !== undefined || deadlineIsAllDay !== undefined) {
        await logAuditEvent(userId, "deadline_changed", {
          caseId: req.params.id,
          metadata: { 
            deadline: deadline,
            deadlineIsAllDay: deadlineIsAllDay,
            priority: priority || currentCase.priority,
          },
          req,
        });
      }
      
      if (priority !== undefined) {
        await logAuditEvent(userId, "priority_changed", {
          caseId: req.params.id,
          metadata: { 
            oldPriority: currentCase.priority,
            newPriority: priority,
          },
          req,
        });
      }
      
      if (conflictCheckCompleted !== undefined) {
        await logAuditEvent(userId, "conflict_check_updated", {
          caseId: req.params.id,
          metadata: {
            previousValue: currentCase.conflictCheckCompleted,
            newValue: conflictCheckCompleted,
            conflictCheckNote: conflictCheckNote || null,
          },
          req,
        });
      }

      // General case update log
      await logAuditEvent(userId, "case_updated", {
        caseId: req.params.id,
        metadata: { updates },
        req,
      });
      
      res.json(updatedCase);
    } catch (error: any) {
      next(error);
    }
  });

  app.post("/api/firm/compliance-code", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { code, currentCode } = req.body;

      if (!code || typeof code !== "string" || code.trim().length < 6) {
        return res.status(400).json({ message: "Compliance code must be at least 6 characters" });
      }

      const user = await storage.getUser(userId);
      if (!user?.firmId) {
        return res.status(400).json({ message: "No firm associated with your account" });
      }

      const firmProfile = await storage.getFirmProfile(user.firmId);
      if (firmProfile?.complianceCodeHash) {
        if (!currentCode) {
          return res.status(400).json({ message: "Current compliance code is required to set a new one" });
        }
        const currentValid = await storage.verifyFirmComplianceCode(user.firmId, currentCode);
        if (!currentValid) {
          await logAuditEvent(userId, "compliance_code_reset_failed", {
            metadata: { firmId: user.firmId },
            severity: "critical",
          });
          return res.status(403).json({ message: "Current compliance code is incorrect" });
        }
      }

      const bcrypt = await import("bcrypt");
      const codeHash = await bcrypt.hash(code.trim(), 12);
      await storage.setFirmComplianceCode(user.firmId, codeHash, userId);

      await logAuditEvent(userId, "compliance_code_updated", {
        metadata: { firmId: user.firmId },
        severity: "critical",
      });

      res.json({ message: "Compliance code updated successfully" });
    } catch (error: any) {
      next(error);
    }
  });

  // Litigation Hold Management - Privileged operation for legal defensibility
  // This endpoint allows authorized users to apply or release litigation holds on cases
  // Litigation holds prevent automatic data deletion for cases involved in disputes
  app.post("/api/cases/:id/litigation-hold", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      
      const holdSchema = z.object({
        apply: z.boolean(),
        reason: z.string().min(10, "Reason must be at least 10 characters").max(2000).optional(),
      });
      
      const validationResult = holdSchema.safeParse(req.body);
      if (!validationResult.success) {
        return res.status(400).json({ 
          message: "Validation error",
          errors: validationResult.error.format()
        });
      }
      
      const { apply, reason } = validationResult.data;
      
      // Get current case to verify access
      const currentCase = await storage.getCase(req.params.id, userId);
      if (!currentCase) {
        return res.status(404).json({ message: "Case not found" });
      }
      
      // Validate reason is provided for both applying and releasing a hold.
      if (!reason) {
        return res.status(400).json({ 
          message: apply
            ? "Reason is required when applying a litigation hold"
            : "Reason is required when releasing a litigation hold"
        });
      }
      
      const updates: any = {
        litigationHold: apply,
      };
      
      if (apply) {
        updates.litigationHoldAppliedAt = new Date();
        updates.litigationHoldAppliedBy = userId;
        updates.litigationHoldReason = reason;
        // Clear release fields when applying a new hold
        updates.litigationHoldReleasedAt = null;
        updates.litigationHoldReleasedBy = null;
      } else {
        // When releasing, preserve who applied the hold but record who released it
        // This creates a complete audit trail of hold lifecycle
        updates.litigationHoldReleasedAt = new Date();
        updates.litigationHoldReleasedBy = userId;
        updates.litigationHoldReleaseReason = reason;
        // Note: We preserve litigationHoldAppliedAt/By to maintain history
      }
      
      const updatedCase = await storage.updateCase(req.params.id, updates, userId);

      if (apply) {
        await clearCaseGraceWindow({
          caseId: req.params.id,
          userId,
          req,
        });
      } else {
        await setCaseGraceWindowOnRelease({
          caseId: req.params.id,
          userId,
          req,
          clientName: currentCase.clientName,
          caseTitle: currentCase.title,
        });
      }

      // Log audit event for litigation hold change - includes acting solicitor for defensibility
      const auditMetadata = apply 
        ? {
            reason: reason,
            appliedBy: userId,
            previousHoldStatus: (currentCase as any).litigationHold,
            clientName: currentCase.clientName,
            caseTitle: currentCase.title,
            actionTimestamp: new Date().toISOString(),
          }
        : {
            reason: reason,
            releasedBy: userId,
            originalAppliedBy: (currentCase as any).litigationHoldAppliedBy,
            originalAppliedAt: (currentCase as any).litigationHoldAppliedAt,
            previousHoldStatus: (currentCase as any).litigationHold,
            clientName: currentCase.clientName,
            caseTitle: currentCase.title,
            actionTimestamp: new Date().toISOString(),
          };
      
      await logAuditEvent(userId, apply ? "litigation_hold_applied" : "litigation_hold_released", {
        caseId: req.params.id,
        metadata: auditMetadata,
        severity: "critical", // Litigation holds are always critical events
        req,
      });

      const objectLockResult = await syncCaseObjectLegalHolds({
        caseId: req.params.id,
        apply,
        userId,
        req,
      });
      const { objectLock, warning: objectLockWarning } = buildObjectLockResponse(objectLockResult);
      
      res.json({
        success: true,
        litigationHold: apply,
        message: apply 
          ? "Litigation hold applied - automatic data deletion is now suspended for this case"
          : "Litigation hold released - normal retention policies will apply",
        updatedCase,
        objectLock,
        ...(objectLockWarning ? { warning: objectLockWarning } : {}),
      });
    } catch (error: any) {
      next(error);
    }
  });

  // Document Review Workflow Routes
  app.post("/api/documents/:id/approve", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      
      // Validate request body with Zod
      const approveSchema = z.object({
        comment: z.string().trim().max(1000, "Comment too long").optional(),
        reasoningGapsReviewed: z.boolean().optional(),
      });
      
      const validationResult = approveSchema.safeParse(req.body);
      if (!validationResult.success) {
        return res.status(400).json({ 
          message: "Validation error",
          errors: validationResult.error.format()
        });
      }
      
      const { comment, reasoningGapsReviewed } = validationResult.data;
      
      const approvedDocument = await storage.approveDocument(req.params.id, userId, comment, reasoningGapsReviewed);
      
      if (!approvedDocument) {
        return res.status(404).json({ message: "Document not found" });
      }
      
      res.json(approvedDocument);
    } catch (error: any) {
      next(error);
    }
  });

  // Privacy-safe product insights (Moment A — post-adopt feedback)
  app.post("/api/product-insights/adopt-feedback", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const parsed = adoptFeedbackBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Validation error", errors: parsed.error.format() });
      }

      const { caseId, accuracy, speed, comment, meetingDurationSeconds, dismissed } = parsed.data;
      const ownedCase = await storage.getCase(caseId, userId);
      if (!ownedCase) {
        return res.status(404).json({ message: "Case not found" });
      }

      const already = await storage.hasAdoptFeedbackForCase(userId, caseId);
      if (already) {
        return res.json({ success: true, alreadyRecorded: true });
      }

      const user = await storage.getUser(userId);
      await storage.createProductInsight({
        userId,
        firmId: user?.firmId ?? ownedCase.firmId ?? null,
        caseId,
        eventType: dismissed ? "adopt_feedback_dismissed" : "adopt_feedback",
        accuracy: dismissed ? null : accuracy ?? null,
        speed: dismissed ? null : speed ?? null,
        comment: dismissed ? null : scrubInsightComment(comment),
        meetingDurationSeconds: meetingDurationSeconds ?? null,
        metadata: {
          source: "post_adopt",
          dismissed: !!dismissed,
        },
      });

      res.json({ success: true });
    } catch (error: any) {
      next(error);
    }
  });

  app.get("/api/product-insights/adopt-feedback/:caseId", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.caseId;
      const ownedCase = await storage.getCase(caseId, userId);
      if (!ownedCase) {
        return res.status(404).json({ message: "Case not found" });
      }
      const recorded = await storage.hasAdoptFeedbackForCase(userId, caseId);
      res.json({ recorded });
    } catch (error: any) {
      next(error);
    }
  });

  app.post("/api/product-insights/value-pulse", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const schema = z.object({
        caseId: z.string().min(1).max(64),
        kind: z.enum(["adopt", "produce"]),
        meetingDurationSeconds: z.number().int().min(0).max(60 * 60 * 24).nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Validation error", errors: parsed.error.format() });
      }
      const { caseId, kind, meetingDurationSeconds } = parsed.data;
      const ownedCase = await storage.getCase(caseId, userId);
      if (!ownedCase) {
        return res.status(404).json({ message: "Case not found" });
      }
      const user = await storage.getUser(userId);
      await storage.createProductInsight({
        userId,
        firmId: user?.firmId ?? ownedCase.firmId ?? null,
        caseId,
        eventType: `value_pulse_${kind}`,
        meetingDurationSeconds: meetingDurationSeconds ?? null,
        metadata: { kind },
      });
      res.json({ success: true });
    } catch (error: any) {
      next(error);
    }
  });

  // In-app support tickets (preview + list — JSON)
  app.post("/api/support/tickets/preview", isAuthenticated, async (req: any, res, next) => {
    try {
      const parsed = supportTicketPreviewBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Validation error", errors: parsed.error.format() });
      }
      const preview = await polishSupportTicketWithAi(parsed.data);
      res.json(preview);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/support/tickets", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const tickets = await storage.getSupportTicketsByUser(userId);
      res.json(tickets);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/support/tickets/:id", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const ticket = await storage.getSupportTicketById(req.params.id, userId);
      if (!ticket) return res.status(404).json({ message: "Ticket not found" });
      res.json(ticket);
    } catch (error) {
      next(error);
    }
  });

  // Solicitor Reasoning Note endpoint
  app.patch("/api/documents/:id/reasoning-note", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;

      const schema = z.object({
        note: z.string().max(50000, "Reasoning note too long").nullable(),
        reasoningGapsIdentified: z.number().int().min(0).nullable().optional(),
        reasoningGapsFilled: z.number().int().min(0).nullable().optional(),
        amlConfirmed: z.boolean().optional(),
        fills: z.array(z.object({
          text: z.string().max(5000),
          suggestionText: z.string().max(5000).nullable().optional(),
          sourceLabel: z.string().max(300).nullable().optional(),
        })).max(40).optional(),
      });

      const validationResult = schema.safeParse(req.body);
      if (!validationResult.success) {
        return res.status(400).json({ message: "Validation error", errors: validationResult.error.format() });
      }

      const { note, reasoningGapsIdentified, reasoningGapsFilled, amlConfirmed, fills } = validationResult.data;

      const document = await storage.updateReasoningNote(req.params.id, note, userId);
      if (!document) {
        return res.status(404).json({ message: "Document not found" });
      }

      // Update gap tracking counts if provided, and emit gap-fill audit event
      if (reasoningGapsIdentified !== undefined || reasoningGapsFilled !== undefined) {
        const gapUpdates: Partial<{ reasoningGapsIdentified: number | null; reasoningGapsFilled: number | null }> = {};
        if (reasoningGapsIdentified !== undefined) gapUpdates.reasoningGapsIdentified = reasoningGapsIdentified;
        if (reasoningGapsFilled !== undefined) gapUpdates.reasoningGapsFilled = reasoningGapsFilled;
        await storage.updateDocument(req.params.id, gapUpdates, userId);
        if ((reasoningGapsFilled ?? 0) > 0) {
          await logAuditEvent(userId, "document_gaps_filled", {
            caseId: document.caseId,
            documentId: req.params.id,
            req,
            metadata: {
              action: "fill_reasoning_gaps",
              gapsIdentified: reasoningGapsIdentified,
              gapsFilled: reasoningGapsFilled,
              fills: (fills ?? []).map((fill) => {
                const saved = fill.text.trim();
                const suggested = fill.suggestionText?.trim() ?? "";
                const outcome = !suggested ? "written" : saved === suggested ? "accepted" : "edited";
                return {
                  outcome,
                  sourceLabel: fill.sourceLabel ?? null,
                  text: saved.slice(0, 1000),
                };
              }),
            },
          });
        }
      }

      // Emit AML confirmation audit event if the solicitor explicitly confirmed
      if (amlConfirmed === true) {
        await logAuditEvent(userId, "document_aml_confirmed", {
          caseId: document.caseId,
          documentId: req.params.id,
          req,
          metadata: {
            action: "aml_consideration_confirmed",
            confirmedBy: userId,
            confirmedAt: new Date().toISOString(),
          },
        });
      }

      res.json(document);
    } catch (error: any) {
      next(error);
    }
  });

  // Resolve a structured verification warning (confirm professionally derived / dismiss with reason)
  app.post("/api/documents/:id/verification-warnings/:warningId/resolve", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { resolveVerificationWarningBodySchema } = await import("@shared/verificationWarnings");
      const validationResult = resolveVerificationWarningBodySchema.safeParse(req.body);
      if (!validationResult.success) {
        return res.status(400).json({
          message: "Validation error",
          errors: validationResult.error.format(),
        });
      }

      const { disposition, reason } = validationResult.data;
      const document = await storage.resolveVerificationWarning(
        req.params.id,
        req.params.warningId,
        disposition,
        reason,
        userId,
      );

      if (!document) {
        return res.status(404).json({
          message: "Document or warning not found, or document is locked/approved",
        });
      }

      res.json(document);
    } catch (error: any) {
      next(error);
    }
  });

  app.post("/api/documents/:id/unlock", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      
      // No request body validation needed for unlock (no body expected)
      const unlockedDocument = await storage.unlockDocument(req.params.id, userId);
      
      if (!unlockedDocument) {
        return res.status(404).json({ message: "Document not found" });
      }
      
      res.json(unlockedDocument);
    } catch (error: any) {
      next(error);
    }
  });

  app.get("/api/documents/:id/verify", isAuthenticated, async (req: any, res, next) => {
    try {
      const { verifyDocumentHash } = await import("./utils/documentHash");
      const userId = req.user.claims.sub;
      
      const document = await storage.getDocument(req.params.id);
      if (!document) {
        return res.status(404).json({ message: "Document not found" });
      }
      
      // Verify user has access to the case
      const caseData = await storage.getCase(document.caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Access denied" });
      }
      
      const isValid = document.contentHash
        ? verifyDocumentHash(document.content, document.contentHash)
        : false;

      let signatureValid: boolean | null = null;
      if (document.contentHash && document.contentSignature) {
        const signingKey = process.env.AUDIT_SIGNING_KEY;
        if (signingKey) {
          const expectedSig = crypto.createHmac('sha256', signingKey)
            .update(document.contentHash)
            .digest('hex');
          signatureValid = document.contentSignature === expectedSig;
        }
      }

      if (!isValid || signatureValid === false) {
        await logAuditEvent(userId, "document_integrity_failure", {
          caseId: document.caseId,
          documentId: document.id,
          metadata: {
            hashValid: isValid,
            signatureValid,
          },
        });
      }

      res.json({
        documentId: document.id,
        verified: isValid,
        signatureValid,
        hasHash: !!document.contentHash,
        hasSignature: !!document.contentSignature,
        algorithm: "SHA-256/HMAC-SHA256",
        verifiedAt: new Date().toISOString(),
      });
    } catch (error: any) {
      next(error);
    }
  });

  app.patch("/api/documents/:id", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      
      // Validate request body with Zod
      const updateDocumentSchema = z.object({
        content: z.string().min(1, "Content cannot be empty").max(100000, "Content too long"),
        silent: z.boolean().optional(),
      });
      
      const validationResult = updateDocumentSchema.safeParse(req.body);
      if (!validationResult.success) {
        return res.status(400).json({ 
          message: "Validation error",
          errors: validationResult.error.format()
        });
      }
      
      const { content, silent } = validationResult.data;
      
      // Get the document first to check if it exists and is a draft
      const existingDoc = await storage.getDocument(req.params.id);
      if (!existingDoc) {
        return res.status(404).json({ message: "Document not found" });
      }
      
      if (existingDoc.status === 'approved') {
        return res.status(400).json({ 
          message: "Cannot edit approved documents. Unlock the document first." 
        });
      }
      
      // Update content — only increment version for explicit saves (not auto-saves)
      const updatedDocument = await storage.updateDocument(
        req.params.id, 
        { 
          content,
          ...(silent ? {} : { version: existingDoc.version + 1 }),
        }, 
        userId
      );
      
      if (!updatedDocument) {
        return res.status(404).json({ message: "Failed to update document" });
      }
      
      // Create audit log for document edit (skip for silent auto-saves)
      if (!silent) {
        await storage.createAuditLog({
          eventType: 'document_edited',
          userId,
          caseId: existingDoc.caseId,
          documentId: req.params.id,
          ipAddress: req.ip || req.socket?.remoteAddress,
          metadata: {
            documentType: existingDoc.type,
            oldVersion: existingDoc.version,
            newVersion: updatedDocument.version,
            contentLength: content.length,
          },
        });
      }
      
      res.json(updatedDocument);
    } catch (error: any) {
      next(error);
    }
  });

  app.get("/api/cases/:caseId/document-versions/:type", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { caseId, type } = req.params;
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) {
        return res.status(404).json({ message: "Case not found" });
      }
      const allDocs = await storage.getDocumentsByCase(caseId, userId);
      const CLIENT_LETTER_TYPES = new Set(["summary", "client_letter"]);
      const versions = allDocs
        .filter((d) => {
          if (CLIENT_LETTER_TYPES.has(type) && CLIENT_LETTER_TYPES.has(d.type)) return true;
          return d.type === type;
        })
        .sort((a, b) => a.version - b.version);
      
      const versionsWithMeta = versions.map(doc => {
        const wordCount = doc.content.split(/\s+/).filter(Boolean).length;
        return {
          id: doc.id,
          version: doc.version,
          versionType: doc.versionType,
          content: doc.content,
          createdAt: doc.createdAt,
          createdBy: doc.createdBy,
          isActive: doc.isActive,
          status: doc.status,
          wordCount,
        };
      });
      
      res.json(versionsWithMeta);
    } catch (error: any) {
      next(error);
    }
  });

  app.post("/api/cases/:caseId/documents/:documentId/new-version", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { caseId, documentId } = req.params;
      const { content, versionType } = req.body;

      if (!content || typeof content !== "string" || content.trim().length === 0) {
        return res.status(400).json({ message: "content is required" });
      }

      const VALID_VERSION_TYPES = [
        "system_generated",
        "further_produced",
        "fee_earner_amended",
        "fee_earner_approved",
        "supervisor_approved",
      ];

      if (!versionType || !VALID_VERSION_TYPES.includes(versionType)) {
        return res.status(400).json({
          message: `versionType is required and must be one of: ${VALID_VERSION_TYPES.join(", ")}`,
        });
      }

      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) return res.status(404).json({ message: "Case not found" });

      const newVersion = await storage.createDocumentVersion(
        documentId,
        content.trim(),
        versionType,
        userId
      );

      if (!newVersion) {
        return res.status(404).json({
          message: "Document not found, access denied, or case is under litigation hold",
        });
      }

      await logAuditEvent(userId, "document_version_created", {
        caseId,
        documentId: newVersion.id,
        metadata: {
          parentDocumentId: documentId,
          newVersion: newVersion.version,
          versionType,
        },
      });

      res.status(201).json(newVersion);
    } catch (error: any) {
      next(error);
    }
  });

  /**
   * Produce a further version of an attendance note or client letter from the
   * existing transcript / attendance note — same derivation engine path as
   * meeting-end processing. Queues a background job and sets case status to
   * processing so the Meeting-to-Matter Engine progress UI appears. Prior
   * version remains on file (inactive); new version is hashed and linked via
   * parentVersionId.
   */
  // Notes LegalNote recorded more for (it went back into the meeting) after the fee
  // earner edited or adopted them. The matter page offers an updated version.
  app.get("/api/cases/:caseId/note-updates", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { caseId } = req.params;
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) return res.status(404).json({ message: "Case not found" });
      const { pendingNoteUpdate } = await import("@shared/meetingNoteUpdate");
      const sessions = await storage.getMeetingSessionsByCase(caseId, userId);
      const updates: Array<{ sessionId: string; documentId: string }> = [];
      for (const session of sessions) {
        if (session.caseId !== caseId) continue;
        const transcriptsForSession = await storage.getTranscriptsBySession(session.id);
        if (transcriptsForSession.length < 2) continue;
        const docs = await storage.getDocumentsBySession(session.id);
        const pending = pendingNoteUpdate(transcriptsForSession, docs);
        if (pending) updates.push({ sessionId: session.id, documentId: pending.documentId });
      }
      res.json({ updates });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/cases/:caseId/documents/:documentId/produce-version", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { caseId, documentId } = req.params;
      const reason =
        typeof req.body?.reason === "string" ? req.body.reason.slice(0, 500).trim() : "";
      if (!reason || reason.length < 10) {
        return res.status(400).json({
          message:
            "A reason of at least 10 characters is required to produce a further version. Describe the change that should be applied.",
          code: "reason_required",
        });
      }

      const { enqueueProduceDocumentVersion, ProduceDocumentVersionError } = await import(
        "./services/produceDocumentVersion"
      );

      await enqueueProduceDocumentVersion({
        storage,
        caseId,
        documentId,
        userId,
        reason,
        useLatestRecording: req.body?.useLatestRecording === true,
      });

      res.status(202).json({
        status: "processing",
        message: "Further version production started",
      });
    } catch (error: any) {
      if (error?.name === "ProduceDocumentVersionError") {
        return res.status(error.statusCode || 400).json({
          message: error.message,
          code: error.code,
        });
      }
      next(error);
    }
  });

  /**
   * Propose a surgical correction to a note already on the file.
   * Returns exact replacements for the fee earner to accept as tracked changes.
   * Does not rewrite the document.
   */
  app.post("/api/cases/:caseId/documents/:documentId/note-corrections", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { caseId, documentId } = req.params;
      const mode = req.body?.mode;
      if (mode !== "selection" && mode !== "fact" && mode !== "replace" && mode !== "role") {
        return res.status(400).json({ message: "Choose a passage, a fact, a name, or who the note is about." });
      }

      const instruction = typeof req.body?.instruction === "string" ? req.body.instruction.trim() : "";
      const selectedText = typeof req.body?.selectedText === "string" ? req.body.selectedText.trim() : "";
      const find = typeof req.body?.find === "string" ? req.body.find.trim() : "";
      const replaceWith = typeof req.body?.replaceWith === "string" ? req.body.replaceWith.trim() : "";
      const role = mode === "role" ? parseNoteRole(req.body?.role) : null;

      if (mode === "selection") {
        if (selectedText.length < 8 || selectedText.length > 2000) {
          return res.status(400).json({ message: "Select a short passage from the note." });
        }
        if (instruction.length < 8 || instruction.length > 1000) {
          return res.status(400).json({ message: "Say what should change in that passage." });
        }
      } else if (mode === "fact") {
        if (instruction.length < 12 || instruction.length > 2000) {
          return res.status(400).json({ message: "State the correction in a sentence or two." });
        }
      } else if (mode === "role") {
        if (!role) {
          return res.status(400).json({ message: "Say who this note is about." });
        }
      } else if (find.length < 2 || find.length > 80 || replaceWith.length < 1 || replaceWith.length > 200) {
        return res.status(400).json({ message: "Enter the name to find and the name to use." });
      }

      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) return res.status(404).json({ message: "Case not found" });

      const document = await storage.getDocument(documentId);
      if (!document || document.caseId !== caseId) {
        return res.status(404).json({ message: "Document not found" });
      }
      const correctable = new Set(["attendance_note", "meeting_notes", "summary", "client_letter"]);
      if (!correctable.has(document.type)) {
        return res.status(400).json({ message: "Corrections can be proposed for an attendance note or client letter." });
      }
      if (document.status === "approved") {
        return res.status(400).json({ message: "Unlock the document before proposing a correction." });
      }

      const { proposeNoteCorrection } = await import("./services/noteCorrectionService");
      const result = await proposeNoteCorrection({
        mode,
        content: document.content,
        instruction,
        selectedText,
        find,
        replaceWith,
        role: role ?? undefined,
      });

      const correctionInstruction = mode === "replace"
        ? `Replace "${find}" with "${replaceWith}".`
        : mode === "role" && role
          ? [
              role.instructionsTaken ? "Instructions have been taken." : "Instructions have not been taken.",
              role.clientName ? `Person: ${role.clientName}.` : "",
              role.clientPresent ? "They were present." : `They were not present. Attended: ${role.representativeName}.`,
              role.adviserIsFeeEarner ? "The fee earner gave the advice." : `Adviser: ${role.adviserName}.`,
              role.attendees ? `Also present: ${role.attendees}.` : "",
            ].filter(Boolean).join(" ")
          : instruction;

      await logAuditEvent(userId, "note_correction_proposed", {
        caseId,
        documentId,
        metadata: {
          mode,
          instruction: correctionInstruction.slice(0, 1000),
          selectedText: mode === "selection" ? selectedText.slice(0, 300) : undefined,
          proposalCount: result.proposals.length,
          unplacedCount: result.unplacedCount,
        },
      });

      res.json({
        proposals: result.proposals,
        unplacedCount: result.unplacedCount,
      });
    } catch (error: any) {
      if (error?.name === "NoteCorrectionError") {
        return res.status(error.statusCode || 400).json({ message: error.message });
      }
      next(error);
    }
  });

  /**
   * Draft a reason into the gap box. Does not change the note.
   * Refuses when this matter's record does not state the reason.
   */
  app.post("/api/cases/:caseId/documents/:documentId/reasoning-gap-suggestions", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { caseId, documentId } = req.params;
      const gapIndex = req.body?.gapIndex;
      if (typeof gapIndex !== "number" || !Number.isInteger(gapIndex) || gapIndex < 0) {
        return res.status(400).json({ message: "Choose a reasoning gap." });
      }

      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) return res.status(404).json({ message: "Case not found" });
      const document = await storage.getDocument(documentId);
      if (!document || document.caseId !== caseId) {
        return res.status(404).json({ message: "Document not found" });
      }
      const suggestable = new Set(["attendance_note", "meeting_notes", "summary"]);
      if (!suggestable.has(document.type)) {
        return res.status(400).json({ message: "A reason can be suggested for an attendance note." });
      }
      if (document.status === "approved") {
        return res.status(400).json({ message: "Unlock the document before suggesting a reason." });
      }

      const { parseGapsWithEvidence } = await import("@shared/reasoningGapEvidence");
      const gaps = parseGapsWithEvidence(document.content);
      const gap = gaps[gapIndex];
      if (!gap) return res.status(400).json({ message: "That reasoning gap is no longer on the note." });

      const sessions = await storage.getMeetingSessionsByCase(caseId, userId);
      const activeDocs = await storage.getActiveDocumentsByCase(caseId, userId);
      const currentSessionId = document.meetingSessionId ?? null;
      const {
        draftReasoningFromPassages,
        normaliseUtterances,
        noteParagraphs,
      } = await import("./services/reasoningGapSuggestionService");
      type GapSuggestionCandidate = import("@shared/reasoningGapSuggestion").GapSuggestionCandidate;

      const formatDate = (value: Date | string | null | undefined) => {
        const date = value ? new Date(value) : null;
        if (!date || Number.isNaN(date.getTime())) return "an earlier meeting";
        return date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
      };

      const candidates: GapSuggestionCandidate[] = [];
      for (const session of sessions) {
        const earlier = currentSessionId
          ? session.id !== currentSessionId
          : sessions.length > 1;
        const dateLabel = formatDate(session.startedAt);
        const sessionLabel = session.sessionTitle || "Meeting";
        const transcript = await storage.getTranscriptBySession(session.id);
        let utterances = normaliseUtterances(transcript?.utterances);
        if (utterances.length === 0 && transcript?.content?.trim()) {
          utterances = [{ text: transcript.content.trim(), start: 0, end: 0 }];
        }
        if (utterances.length > 0) {
          candidates.push({
            sessionId: session.id,
            sessionLabel,
            dateLabel,
            earlier,
            kind: "transcript",
            utterances,
          });
        }
        const note = activeDocs.find((item) =>
          item.id !== document.id &&
          item.meetingSessionId === session.id &&
          (item.type === "attendance_note" || item.type === "meeting_notes"),
        );
        if (note && earlier) {
          const paragraphs = noteParagraphs(note.content);
          if (paragraphs.length > 0) {
            candidates.push({
              sessionId: session.id,
              sessionLabel,
              dateLabel,
              earlier: true,
              kind: "attendance_note",
              utterances: paragraphs,
            });
          }
        }
      }

      const suggestion = await draftReasoningFromPassages(gap.label, candidates);
      await logAuditEvent(userId, "reasoning_gap_suggestion", {
        caseId,
        documentId,
        req,
        metadata: {
          action: suggestion.status === "proposed" ? "offered" : "refused",
          gapLabel: gap.label.slice(0, 500),
          text: suggestion.status === "proposed" ? suggestion.text.slice(0, 1000) : undefined,
          sourceLabel: suggestion.status === "proposed" ? suggestion.sourceLabel : undefined,
          sourceSessionId: suggestion.status === "proposed" ? suggestion.passage.sessionId : undefined,
        },
      });

      if (suggestion.status === "insufficient") {
        return res.json({
          status: "insufficient",
          message: "Nothing in this meeting or earlier meetings on this matter states the reasoning. No reason has been drafted.",
        });
      }
      return res.json({
        status: "proposed",
        text: suggestion.text,
        sourceLabel: suggestion.sourceLabel,
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/documents/:id/comments", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const document = await storage.getDocument(req.params.id);
      if (!document) {
        return res.status(404).json({ message: "Document not found" });
      }
      const caseData = await storage.getCase(document.caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Access denied" });
      }
      const comments = await storage.getDocumentComments(req.params.id);
      res.json(comments);
    } catch (error: any) {
      next(error);
    }
  });

  app.post("/api/documents/:id/comments", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const document = await storage.getDocument(req.params.id);
      if (!document) {
        return res.status(404).json({ message: "Document not found" });
      }
      const caseData = await storage.getCase(document.caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Access denied" });
      }
      const commentSchema = z.object({
        selectedText: z.string().min(1).max(10000),
        commentText: z.string().min(1).max(10000),
      });
      const validationResult = commentSchema.safeParse(req.body);
      if (!validationResult.success) {
        return res.status(400).json({ message: "Validation error", errors: validationResult.error.format() });
      }
      const { selectedText, commentText } = validationResult.data;
      const comment = await storage.createDocumentComment({
        documentId: req.params.id,
        userId,
        selectedText,
        commentText,
        resolved: false,
      });
      await storage.createAuditLog({
        eventType: 'document_comment_added',
        userId,
        caseId: document.caseId,
        documentId: req.params.id,
        ipAddress: req.ip || req.socket?.remoteAddress,
        metadata: { selectedTextPreview: selectedText.substring(0, 100) },
      });
      res.json(comment);
    } catch (error: any) {
      next(error);
    }
  });

  app.patch("/api/documents/:id/comments/:commentId", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const document = await storage.getDocument(req.params.id);
      if (!document) {
        return res.status(404).json({ message: "Document not found" });
      }
      const caseData = await storage.getCase(document.caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Access denied" });
      }
      const updateSchema = z.object({
        resolved: z.boolean().optional(),
        commentText: z.string().min(1).max(10000).optional(),
      });
      const validationResult = updateSchema.safeParse(req.body);
      if (!validationResult.success) {
        return res.status(400).json({ message: "Validation error", errors: validationResult.error.format() });
      }
      const updated = await storage.updateDocumentComment(req.params.commentId, validationResult.data);
      if (!updated) {
        return res.status(404).json({ message: "Comment not found" });
      }
      if (validationResult.data.resolved !== undefined) {
        await storage.createAuditLog({
          eventType: validationResult.data.resolved ? 'document_comment_resolved' : 'document_comment_reopened',
          userId,
          caseId: document.caseId,
          documentId: req.params.id,
          ipAddress: req.ip || req.socket?.remoteAddress,
          metadata: { commentId: req.params.commentId },
        });
      }
      res.json(updated);
    } catch (error: any) {
      next(error);
    }
  });

  app.delete("/api/documents/:id/comments/:commentId", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const document = await storage.getDocument(req.params.id);
      if (!document) {
        return res.status(404).json({ message: "Document not found" });
      }
      const caseData = await storage.getCase(document.caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Access denied" });
      }
      await storage.deleteDocumentComment(req.params.commentId);
      res.json({ success: true });
    } catch (error: any) {
      next(error);
    }
  });

  app.post("/api/cases/:id/email", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      
      // Validate request body with Zod
      const emailRequestSchema = z.object({
        recipientEmail: z.string().email("Invalid email address"),
        customMessage: z.string().max(5000, "Message too long").optional(),
      });
      
      const validationResult = emailRequestSchema.safeParse(req.body);
      if (!validationResult.success) {
        return res.status(400).json({ 
          message: "Validation error",
          errors: validationResult.error.format()
        });
      }
      
      const { recipientEmail, customMessage } = validationResult.data;
      
      // Get case data (verify user has access)
      const caseData = await storage.getCase(req.params.id, userId);
      if (!caseData) {
        return res.status(404).json({ message: "Case not found" });
      }

      const sharedDocuments = ["client_letter"] as const;
      const caseDocuments = await storage.getActiveDocumentsByCase(req.params.id, userId);
      const unadoptedTypes = getUnadoptedSharedDocumentTypes(sharedDocuments, caseDocuments);
      if (unadoptedTypes.length > 0) {
        return res.status(403).json({
          message: "The selected document must be reviewed and adopted before it can be shared.",
          unadoptedDocumentTypes: unadoptedTypes,
        });
      }
      
      // Create a secure share link for the client (7 days expiration, view-only)
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + 7);
      
      const shareLink = await storage.createShareLink({
        caseId: req.params.id,
        createdBy: userId,
        recipientEmail,
        recipientName: caseData.clientName,
        isExternal: true,
        accessLevel: "view",
        expiresAt,
        clientConsent: true, // Email implies consent
        smsProtection: false, // Can be enhanced later
        sharedDocuments: [...sharedDocuments],
      });
      
      // Branding for the firm that owns this matter (never another firm's)
      const firmProfile = await getFirmProfileForCase(caseData);
      
      // Send email with share link (no case/client PII — GDPR / data residency)
      const result = await sendCaseEmail({
        to: recipientEmail,
        shareLinkId: shareLink.id,
        customMessage: customMessage || undefined,
        systemMessage: 'This secure link will expire in 7 days.',
        firmProfile: firmProfile ? {
          firmName: firmProfile.firmName,
          phone: firmProfile.phone || undefined,
          email: firmProfile.email || undefined,
          addressLine1: firmProfile.addressLine1 || undefined,
          addressLine2: firmProfile.addressLine2 || undefined,
          city: firmProfile.city || undefined,
          postcode: firmProfile.postcode || undefined,
          logoUrl: firmProfile.logoUrl || undefined,
        } : undefined,
      });
      
      if (!result.success) {
        return res.status(500).json({ 
          message: "Failed to send email",
          error: result.error 
        });
      }
      
      // Log audit events
      await logAuditEvent(userId, "case_email_sent", {
        caseId: req.params.id,
        metadata: { 
          recipientEmail, 
          messageId: result.messageId,
          hasCustomMessage: !!customMessage,
          shareLinkId: shareLink.id,
        },
        req,
      });
      
      await logAuditEvent(userId, "share_link_created", {
        caseId: req.params.id,
        metadata: { 
          shareLinkId: shareLink.id,
          recipientEmail,
          expiresAt: shareLink.expiresAt,
        },
        req,
      });
      
      res.json({ 
        success: true, 
        message: "Email sent successfully",
        messageId: result.messageId,
        shareLinkId: shareLink.id,
      });
    } catch (error: any) {
      next(error);
    }
  });

  app.post("/api/cases/:id/share-link", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      
      // Validate request body with Zod
      const shareLinkRequestSchema = z.object({
        recipientEmail: z.string().email("Invalid email address"),
        recipientName: z.string().min(1, "Recipient name is required"),
        isExternal: z.boolean(),
        organization: z.string().optional(),
        expiration: z.enum(["24hours", "7days", "30days", "custom"]),
        accessLevel: z.enum(["view", "download"]),
        password: z.string().optional(),
        clientConsent: z.boolean(),
        smsProtection: z.boolean().default(false),
        smsPhoneNumber: z.string().optional(),
        customMessage: z.string().optional(),
        sharedDocuments: z.array(z.enum(["attendance_note", "summary", "transcript", "client_letter", "client_care_letter"])).default(["attendance_note"]),
        secureMessage: z.string().max(SECURE_MESSAGE_MAX_LENGTH).optional(),
      }).refine((body) => body.sharedDocuments.length > 0 || !!body.secureMessage?.trim(), {
        message: "Select at least one document or write a secure message",
        path: ["sharedDocuments"],
      });
      
      const validationResult = shareLinkRequestSchema.safeParse(req.body);
      if (!validationResult.success) {
        return res.status(400).json({ 
          message: "Validation error",
          errors: validationResult.error.format()
        });
      }
      
      const { recipientEmail, recipientName, isExternal, organization, expiration, accessLevel, password, clientConsent, smsProtection, smsPhoneNumber, customMessage, sharedDocuments } = validationResult.data;
      const secureMessage = validationResult.data.secureMessage?.trim() || undefined;

      // Secure Messages carry the most fraud-sensitive content (e.g. payment details), so
      // they are only ever released behind SMS to the number the firm registered.
      if (secureMessage && !smsProtection) {
        return res.status(400).json({
          message: "SMS verification is required when sending a secure message",
        });
      }
      
      // Validate SMS phone number if SMS protection is enabled
      let formattedPhoneNumber: string | undefined;
      if (smsProtection) {
        if (!smsPhoneNumber) {
          return res.status(400).json({ 
            message: "Phone number is required when SMS protection is enabled" 
          });
        }
        formattedPhoneNumber = formatUKPhoneNumber(smsPhoneNumber);
        if (!isValidUKPhoneNumber(formattedPhoneNumber)) {
          return res.status(400).json({
            message: "Invalid UK mobile number. Please use a number like 07xxx… or +447xxx…",
          });
        }
      }
      
      // Get case data (verify user has access)
      const caseData = await storage.getCase(req.params.id, userId);
      if (!caseData) {
        return res.status(404).json({ message: "Case not found" });
      }

      // L2: Block share link creation if case is under litigation hold
      if (caseData.litigationHold) {
        return res.status(403).json({
          message: "Share links cannot be created while a litigation hold is active on this case",
        });
      }

      const caseDocuments = await storage.getActiveDocumentsByCase(req.params.id, userId);
      const unadoptedTypes = getUnadoptedSharedDocumentTypes(sharedDocuments, caseDocuments);
      if (unadoptedTypes.length > 0) {
        await logAuditEvent(userId, "case_updated", {
          caseId: req.params.id,
          metadata: {
            action: "share_blocked_unadopted_document",
            unadoptedDocumentTypes: unadoptedTypes,
          },
          severity: "warning",
          req,
        });
        return res.status(403).json({
          message: "Every selected document must be reviewed and adopted before it can be shared.",
          unadoptedDocumentTypes: unadoptedTypes,
        });
      }

      // For external sharing on client matters, verify server-side consent from database
      if (isExternal && isClientMatterKind((caseData as { matterKind?: string }).matterKind)) {
        // Check if client consent exists in the database
        const consentLogs = await storage.getConsentLogsByCase(req.params.id, userId);
        const hasValidConsent = consentLogs.some((log: any) => log.consentGiven === true);
        
        if (!hasValidConsent) {
          await logAuditEvent(userId, "case_updated", {
            caseId: req.params.id,
            metadata: { 
              action: "external_share_blocked_no_consent",
              recipientEmail,
            },
            severity: "warning",
            req,
          });
          return res.status(403).json({ 
            message: "Cannot share externally: No client consent on record for this case" 
          });
        }
        
        // Also require frontend confirmation of consent
        if (!clientConsent) {
          return res.status(400).json({ 
            message: "Client consent confirmation is required for external sharing" 
          });
        }
      }
      
      // Calculate expiration date based on selected duration
      const expiresAt = new Date();
      switch (expiration) {
        case "24hours":
          expiresAt.setHours(expiresAt.getHours() + 24);
          break;
        case "7days":
          expiresAt.setDate(expiresAt.getDate() + 7);
          break;
        case "30days":
          expiresAt.setDate(expiresAt.getDate() + 30);
          break;
        default:
          expiresAt.setDate(expiresAt.getDate() + 7); // Default to 7 days
      }
      
      // Hash password if provided (trim so create/verify stay consistent on mobile)
      let hashedPassword: string | undefined;
      const trimmedPassword = password?.trim();
      if (trimmedPassword) {
        const saltRounds = 10;
        hashedPassword = await bcrypt.hash(trimmedPassword, saltRounds);
      }
      
      // Create share link in database
      const shareLink = await storage.createShareLink({
        caseId: req.params.id,
        createdBy: userId,
        recipientEmail,
        recipientName,
        isExternal,
        organization: organization || undefined,
        accessLevel,
        expiresAt,
        password: hashedPassword,
        clientConsent,
        smsProtection: smsProtection || false,
        smsPhoneNumber: formattedPhoneNumber,
        sharedDocuments,
        secureMessage,
      });
      
      // Sharing means the fee-earner has finished and actioned the matter —
      // clear the Dashboard "Review" queue as well as marking completed.
      await storage.updateCase(req.params.id, { status: "completed", reviewed: true }, userId);
      
      // Branding for the firm that owns this matter (never another firm's)
      const firmProfile = await getFirmProfileForCase(caseData);
      
      // Send email with share link (no case/client/matter PII — GDPR / data residency)
      const expirationLabel =
        expiration === '24hours' ? '24 hours'
        : expiration === '7days' ? '7 days'
        : expiration === '30days' ? '30 days'
        : 'the configured period';
      const systemMessage = [
        secureMessage
          ? 'A secure message is waiting for you. For your protection its contents are not included in this email.'
          : '',
        sharedDocuments.length > 0 ? `You have been granted ${accessLevel} access to secure documents.` : '',
        `This link will expire in ${expirationLabel}.`,
        password ? 'A password is required to access the documents.' : '',
        smsProtection ? 'SMS verification is required to access the documents.' : '',
      ].filter(Boolean).join(' ');

      const result = await sendCaseEmail({
        to: recipientEmail,
        shareLinkId: shareLink.id,
        customMessage: customMessage || undefined,
        systemMessage,
        firmProfile: firmProfile ? {
          firmName: firmProfile.firmName,
          phone: firmProfile.phone || undefined,
          email: firmProfile.email || undefined,
          addressLine1: firmProfile.addressLine1 || undefined,
          addressLine2: firmProfile.addressLine2 || undefined,
          city: firmProfile.city || undefined,
          postcode: firmProfile.postcode || undefined,
          logoUrl: firmProfile.logoUrl || undefined,
        } : undefined,
      });
      
      if (!result.success) {
        await storage.deleteShareLink(shareLink.id, userId);
        return res.status(500).json({ 
          message: "Failed to send secure link email. The link was not created - please try again.",
          error: result.error 
        });
      }
      
      // Log audit events
      await logAuditEvent(userId, "case_link_shared", {
        caseId: req.params.id,
        metadata: { 
          recipientEmail,
          recipientName,
          isExternal,
          organization,
          expiration,
          accessLevel,
          passwordProtected: !!password,
          smsProtected: smsProtection,
          clientConsent,
          messageId: result.messageId,
          shareLinkId: shareLink.id,
          // Evidence of exactly what was sent, without copying the content into the audit trail
          secureMessageSha256: secureMessage
            ? crypto.createHash("sha256").update(secureMessage, "utf8").digest("hex")
            : undefined,
        },
        req,
      });
      
      await logAuditEvent(userId, "share_link_created", {
        caseId: req.params.id,
        metadata: { 
          shareLinkId: shareLink.id,
          recipientEmail,
          expiresAt: shareLink.expiresAt,
        },
        req,
      });
      
      // Track document versions shared with client
      const allCaseDocuments = await storage.getActiveDocumentsByCase(req.params.id, userId);
      for (const doc of allCaseDocuments) {
        if (sharedDocuments.some((sharedType) => documentMatchesSharedType(doc.type, sharedType))) {
          await storage.createClientVersionTracking({
            documentId: doc.id,
            sentToClient: true,
            sentAt: new Date(),
            sentBy: userId,
            sentMethod: smsProtection ? 'sms_2fa' : 'share_link',
            amendmentReason: null,
            versionChangeWarned: false,
          });
        }
      }
      
      res.json({ 
        success: true, 
        message: "Secure link sent successfully",
        messageId: result.messageId,
        shareLinkId: shareLink.id,
      });
    } catch (error: any) {
      next(error);
    }
  });

  // Protected Audio routes
  app.post("/api/audio/upload-url", isAuthenticated, presignedUrlLimiter, async (req, res, next) => {
    try {
      const objectStorageService = new ObjectStorageService();
      // Security: Enforce 100MB size limit on presigned URL
      const uploadURL = await objectStorageService.getObjectEntityUploadURL(MAX_AUDIO_SIZE_BYTES);
      res.json({ uploadURL });
    } catch (error: any) {
      next(error);
    }
  });

  app.post("/api/audio", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const validatedData = insertAudioRecordingSchema.parse(req.body);
      
      const caseData = await storage.getCase(validatedData.caseId, userId);
      if (!caseData) {
        return res.status(404).json({ message: "Case not found" });
      }
      
      // GDPR Compliance: 7-day retention window (expiresAt)
      // UK GDPR allows retention "as long as necessary" for processing purpose
      // 7 days ensures reliable AI processing even with API failures/retries
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      
      const audioRecording = await storage.createAudioRecording({
        caseId: validatedData.caseId,
        meetingSessionId: validatedData.meetingSessionId ?? undefined,
        expiresAt,
        filePath: undefined,
        duration: undefined,
      });
      res.json(audioRecording);
    } catch (error: any) {
      // Zod validation errors: return 400 with message
      if (error.name === "ZodError") {
        return res.status(400).json({ message: error.message });
      }
      // All other errors: use sanitized error handler
      next(error);
    }
  });

  // Configure multer for multipart file uploads (memory storage)
  const multer = await import('multer');
  const upload = multer.default({
    storage: multer.default.memoryStorage(),
    limits: {
      fileSize: MAX_AUDIO_SIZE_BYTES, // 100MB max
    },
    fileFilter: (req, file, cb) => {
      // Accept audio files only
      const allowedMimeTypes = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/wav', 'audio/mpeg'];
      if (allowedMimeTypes.includes(file.mimetype)) {
        cb(null, true);
      } else {
        cb(new Error('Invalid file type. Only audio files are allowed.'));
      }
    },
  });

  const imageUpload = multer.default({
    storage: multer.default.memoryStorage(),
    limits: {
      fileSize: 5 * 1024 * 1024, // 5MB per screenshot
    },
    fileFilter: (_req, file, cb) => {
      const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'];
      if (allowed.includes(file.mimetype)) {
        cb(null, true);
      } else {
        cb(new Error('Invalid file type. Screenshots must be PNG, JPEG, WebP, or GIF.'));
      }
    },
  });

  // Multer error handling middleware
  const handleMulterError = (err: any, req: any, res: Response, next: NextFunction) => {
    if (err instanceof multer.default.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ message: 'File too large (max 100MB)' });
      }
      return res.status(400).json({ message: err.message });
    }
    
    // Handle fileFilter rejections
    if (err.message && err.message.includes('Invalid file type')) {
      return res.status(400).json({ message: err.message });
    }
    
    next(err);
  };

  // Multipart upload endpoint using industry-standard approach
  app.post("/api/audio/:id/upload", 
    isAuthenticated, 
    audioUploadLimiter,
    upload.fields([
      { name: "audioFile", maxCount: 1 },
      { name: "consentSegment", maxCount: 1 },
    ]),
    handleMulterError,
    async (req: any, res: Response, next: NextFunction) => {
      try {
        const userId = req.user.claims.sub;
        const audioId = req.params.id;
        const files = req.files as { audioFile?: Express.Multer.File[]; consentSegment?: Express.Multer.File[] } | undefined;
        const audioFile = files?.audioFile?.[0];
        const consentSegmentFile = files?.consentSegment?.[0];
        
        // Validate multipart upload
        if (!audioFile) {
          return res.status(400).json({ message: "Audio file is required" });
        }

        if (!req.body.duration) {
          return res.status(400).json({ message: "Duration is required" });
        }

        // Get audio record and verify ownership
        const audioRecording = await storage.getAudioRecording(audioId);
        if (!audioRecording) {
          return res.status(404).json({ message: "Audio recording not found" });
        }

        const caseData = await storage.getCase(audioRecording.caseId, userId);
        if (!caseData) {
          return res.status(403).json({ message: "Not authorized" });
        }

        // File is already in memory as Buffer (req.file.buffer)
        const audioBuffer = audioFile.buffer;
        
        console.log(`Received audio file: size: ${audioBuffer.length} bytes, type: ${audioFile.mimetype}`);

        // Upload to Backblaze B2 using S3 SDK
        const objectStorageService = new ObjectStorageService();
        
        // Generate unique object ID with proper path mapping
        const { id, key, dbPath } = objectStorageService.createPrivateObjectId();
        
        console.log(`Uploading audio to Backblaze B2: ${key} (DB path: ${dbPath})`);
        
        // Upload to S3-compatible storage (Backblaze B2)
        await objectStorageService.uploadFile(key, audioBuffer, audioFile.mimetype);
        
        console.log(`Audio uploaded successfully to ${key}`);
        
        // Store the object path for database (standardized format: /objects/{uuid})
        const objectPath = dbPath;

        let consentSegmentPath: string | undefined;
        let consentDurationSeconds: number | undefined;
        const parsedConsentDuration = req.body.consentDurationSeconds
          ? parseFloat(req.body.consentDurationSeconds)
          : NaN;

        if (consentSegmentFile?.buffer?.length) {
          try {
            const { preserveConsentSegmentFromBuffer } = await import("./services/consentSegmentService");
            const preserved = await preserveConsentSegmentFromBuffer({
              audioBuffer: consentSegmentFile.buffer,
              mimeType: consentSegmentFile.mimetype || audioFile.mimetype,
              consentDurationSeconds: Number.isFinite(parsedConsentDuration)
                ? parsedConsentDuration
                : Math.min(parseFloat(req.body.duration) || 30, 120),
            });
            consentSegmentPath = preserved.consentSegmentPath;
            consentDurationSeconds = preserved.consentDurationSeconds;
          } catch (consentError) {
            console.error("Failed to preserve uploaded consent segment:", consentError);
          }
        } else if (Number.isFinite(parsedConsentDuration) && parsedConsentDuration > 0) {
          try {
            const { preserveConsentSegmentFromFullAudio } = await import("./services/consentSegmentService");
            const preserved = await preserveConsentSegmentFromFullAudio({
              audioBuffer,
              mimeType: audioFile.mimetype,
              consentDurationSeconds: parsedConsentDuration,
            });
            if (preserved) {
              consentSegmentPath = preserved.consentSegmentPath;
              consentDurationSeconds = preserved.consentDurationSeconds;
            }
          } catch (consentError) {
            console.error("Failed to extract consent segment from uploaded audio:", consentError);
          }
        }

        // Update audio record with file path, duration, and MIME type
        const updated = await storage.updateAudioRecording(audioId, {
          filePath: objectPath,
          mimeType: audioFile.mimetype,
          duration: parseFloat(req.body.duration),
          ...(consentSegmentPath
            ? { consentSegmentPath, consentDurationSeconds }
            : {}),
        });

        await logAuditEvent(userId, "audio_uploaded", {
          caseId: audioRecording.caseId,
          audioRecordingId: audioId,
          req,
          metadata: {
            action: "upload",
            consentSegmentPreserved: !!consentSegmentPath,
          },
        });

        const holdResult = await applyObjectLegalHoldForNewRecording({
          caseId: audioRecording.caseId,
          audioRecordingId: audioId,
          filePath: objectPath,
          consentSegmentPath,
          userId,
          req,
        });
        const response: Record<string, unknown> = { ...(updated ?? {}) };
        if (holdResult) {
          const { objectLock, warning } = buildObjectLockResponse(holdResult);
          response.objectLock = objectLock;
          if (warning) {
            response.warning = warning;
          }
        }

        res.json(response);
      } catch (error: any) {
        console.error('Audio upload error:', error);
        next(error);
      }
    }
  );

  // NOTE: Legacy PUT /api/audio/:id route removed - replaced by POST /api/audio/:id/upload multipart

  // ============================================
  // CHUNKED UPLOAD ROUTES (10-second incremental uploads)
  // ============================================

  // Create a new chunked upload session
  app.post("/api/audio/chunk-session", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { mimeType, caseId, deviceStartedAt, deviceNow } = req.body;

      if (!mimeType) {
        return res.status(400).json({ message: "mimeType is required" });
      }

      // Date the recording from when the device pressed record, so one started
      // offline keeps its real start rather than the time the connection returned.
      const serverNow = new Date();
      const start = recordingStartFromDevice({ serverNow, deviceStartedAt, deviceNow });
      const sessionId = await chunkedUploadService.createSession(
        userId,
        mimeType,
        caseId,
        start.source === "device" ? start.startedAt : undefined,
      );
      const waitedMs = serverNow.getTime() - start.startedAt.getTime();
      if (waitedMs > 60_000 || (start.source === "server" && start.deviceStartedAt)) {
        await storage.createAuditLog({
          eventType: "recording_start_from_device",
          userId,
          caseId: caseId || null,
          ipAddress: req.ip || req.socket?.remoteAddress,
          metadata: {
            recordingSessionId: sessionId,
            startedAt: start.startedAt.toISOString(),
            source: start.source,
            deviceStartedAt: start.deviceStartedAt?.toISOString() ?? null,
            deviceClockOffsetMs: start.deviceClockOffsetMs,
            serverReceivedAt: serverNow.toISOString(),
          },
          severity: "info",
        });
      }
      
      res.json({ 
        sessionId,
        message: "Chunked upload session created",
      });
    } catch (error: any) {
      next(error);
    }
  });

  // Get incomplete recording sessions for recovery
  app.get("/api/audio/incomplete-sessions", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const sessions = await chunkedUploadService.getIncompleteSessions(userId);
      
      // Enrich with case info if available
      const enrichedSessions = await Promise.all(
        sessions.map(async (session) => {
          let caseName = null;
          let clientName = null;
          if (session.caseId) {
            const caseData = await storage.getCase(session.caseId, userId);
            if (caseData) {
              caseName = caseData.title;
              clientName = caseData.clientName;
            }
          }
          return {
            ...session,
            caseName,
            clientName,
          };
        })
      );
      
      res.json(enrichedSessions);
    } catch (error: any) {
      next(error);
    }
  });

  // Whether durable chunks for an incomplete session are contiguous (auto-recoverable)
  app.get("/api/audio/incomplete-sessions/:sessionId/recoverability", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { sessionId } = req.params;
      const result = await chunkedUploadService.getRecoverability(sessionId, userId);
      res.json(result);
    } catch (error: any) {
      next(error);
    }
  });

  // Upload a chunk to an existing session
  app.post("/api/audio/chunk-session/:sessionId/chunk",
    isAuthenticated,
    audioChunkLimiter,
    upload.single('chunk'),
    handleMulterError,
    async (req: any, res, next) => {
      try {
        const userId = req.user.claims.sub;
        const { sessionId } = req.params;
        const chunkNumber = parseInt(req.body.chunkNumber, 10);

        if (!req.file) {
          return res.status(400).json({ message: "Chunk data is required" });
        }

        if (isNaN(chunkNumber) || chunkNumber < 0) {
          return res.status(400).json({ message: "Valid chunkNumber is required" });
        }

        const result = await chunkedUploadService.uploadChunk(
          sessionId,
          userId,
          chunkNumber,
          req.file.buffer
        );

        res.json({
          success: true,
          chunkNumber,
          chunksReceived: result.received,
          bytesStored: result.bytesStored,
        });
      } catch (error: any) {
        if (error.message.includes("not found") || error.message.includes("Unauthorized")) {
          return res.status(404).json({ message: error.message });
        }
        next(error);
      }
    }
  );

  // Finalize a chunked upload session and assemble the audio file
  app.post("/api/audio/chunk-session/:sessionId/finalize", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { sessionId } = req.params;
      const { audioRecordingId, duration } = req.body;

      if (!audioRecordingId) {
        return res.status(400).json({ message: "audioRecordingId is required" });
      }

      // Verify the audio recording exists and user owns it
      const audioRecording = await storage.getAudioRecording(audioRecordingId);
      if (!audioRecording) {
        return res.status(404).json({ message: "Audio recording not found" });
      }

      const caseData = await storage.getCase(audioRecording.caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }

      // Finalize the session (combines chunks and uploads to storage)
      const result = await chunkedUploadService.finalizeSession(
        sessionId,
        userId,
        audioRecordingId
      );

      // Update the audio recording with the file path and consent duration
      const updated = await storage.updateAudioRecording(audioRecordingId, {
        filePath: result.filePath,
        duration: duration ? parseFloat(duration) : undefined,
        consentSegmentPath: result.consentSegmentPath,
        consentDurationSeconds: result.consentDurationSeconds,
      });

      await logAuditEvent(userId, "audio_uploaded", {
        caseId: audioRecording.caseId,
        audioRecordingId: audioRecordingId,
        req,
        metadata: {
          action: "chunked_upload_finalized",
          totalChunks: result.totalChunks,
          totalBytes: result.totalBytes,
          consentSegmentPreserved: !!result.consentSegmentPath,
        },
      });

      // Date the session from when recording began, not when it was filed.
      try {
        const { alignSessionStartToRecording } = await import("./services/alignSessionStart");
        await alignSessionStartToRecording(storage, {
          sessionId: audioRecording.meetingSessionId,
          audioRecordingId,
          recordingStart: await chunkedUploadService.getSessionStartedAt(sessionId, userId),
          source: "chunked_upload",
          userId,
          caseId: audioRecording.caseId,
          req,
        });
      } catch (alignErr) {
        console.error("[ChunkedUpload] Could not date the session from the recording:", alignErr);
      }

      const holdResult = await applyObjectLegalHoldForNewRecording({
        caseId: audioRecording.caseId,
        audioRecordingId: audioRecordingId,
        filePath: result.filePath,
        consentSegmentPath: result.consentSegmentPath,
        userId,
        req,
      });
      const holdResponse = holdResult ? buildObjectLockResponse(holdResult) : null;

      // Send recording confirmation email asynchronously (only if user preference enabled)
      (async () => {
        try {
          const user = await storage.getUser(userId);
          const userPreferences = await storage.getUserPreferences(userId);
          
          // Check if user has enabled recording confirmation emails (default: off)
          if (!userPreferences?.sendRecordingConfirmationEmails) {
            console.log(`[EMAIL] Recording confirmation skipped - user preference disabled for case ${caseData.id}`);
            return;
          }
          
          if (user?.email) {
            const firmProfile = await getFirmProfileForCase(caseData);
            const durationSeconds = duration ? parseFloat(duration) : 0;
            const minutes = Math.floor(durationSeconds / 60);
            const seconds = Math.floor(durationSeconds % 60);
            const recordingDuration = `${minutes}:${seconds.toString().padStart(2, '0')}`;

            await sendRecordingConfirmationEmail({
              to: user.email,
              solicitorName: user.firstName || user.email.split('@')[0],
              caseTitle: caseData.title,
              clientName: caseData.clientName,
              matterReference: caseData.matterReference || undefined,
              recordingDuration,
              recordedAt: new Date(),
              caseId: caseData.id,
              documentsGenerated: ['Attendance Note', 'Case Summary', 'Full Transcript'],
              firmProfile: firmProfile ? {
                firmName: firmProfile.firmName,
                phone: firmProfile.phone || undefined,
                email: firmProfile.email || undefined,
              } : undefined,
            });

            console.log(`[EMAIL] Recording confirmation sent for case ${caseData.id}`);
          }
        } catch (emailError) {
          console.error('[EMAIL] Failed to send recording confirmation:', emailError);
        }
      })();

      res.json({
        success: true,
        audioRecording: updated,
        totalChunks: result.totalChunks,
        totalBytes: result.totalBytes,
        consentSegmentPreserved: !!result.consentSegmentPath,
        ...(holdResponse?.objectLock ? { objectLock: holdResponse.objectLock } : {}),
        ...(holdResponse?.warning ? { warning: holdResponse.warning } : {}),
      });
    } catch (error: any) {
      if (error.message.includes("not found") || error.message.includes("Unauthorized")) {
        return res.status(404).json({ message: error.message });
      }
      next(error);
    }
  });

  // Get status of a chunked upload session
  app.get("/api/audio/chunk-session/:sessionId/status", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { sessionId } = req.params;

      const status = chunkedUploadService.getSessionStatus(sessionId, userId);
      res.json(status);
    } catch (error: any) {
      next(error);
    }
  });

  // Cancel a chunked upload session
  app.delete("/api/audio/chunk-session/:sessionId", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { sessionId } = req.params;

      const cancelled = await chunkedUploadService.cancelSession(sessionId, userId);
      
      if (!cancelled) {
        return res.status(404).json({ message: "Session not found or already finalized" });
      }

      res.json({ success: true, message: "Session cancelled" });
    } catch (error: any) {
      next(error);
    }
  });

  // Get recovery status for a chunked upload session (for resuming after connection issues)
  app.get("/api/audio/chunk-session/:sessionId/recover", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { sessionId } = req.params;

      const status = chunkedUploadService.getSessionStatus(sessionId, userId);
      
      if (!status) {
        return res.status(404).json({ 
          canRecover: false,
          message: "Session not found, expired, or already finalized" 
        });
      }

      res.json({
        canRecover: true,
        ...status,
      });
    } catch (error: any) {
      next(error);
    }
  });

  // Upload a recovery chunk directly to durable storage (for sessions expired from memory after server restart)
  app.post("/api/audio/recovery-chunk/:sessionId",
    isAuthenticated,
    audioChunkLimiter,
    upload.single('chunk'),
    handleMulterError,
    async (req: any, res, next) => {
      try {
        const userId = req.user.claims.sub;
        const { sessionId } = req.params;
        const chunkNumber = parseInt(req.body.chunkNumber, 10);

        if (!req.file) {
          return res.status(400).json({ message: "Chunk data is required" });
        }

        if (isNaN(chunkNumber) || chunkNumber < 0) {
          return res.status(400).json({ message: "Valid chunkNumber is required" });
        }

        const result = await chunkedUploadService.uploadRecoveryChunk(
          sessionId,
          userId,
          chunkNumber,
          req.file.buffer
        );

        res.json({
          success: true,
          chunkNumber,
          bytesStored: result.bytesStored,
        });
      } catch (error: any) {
        console.error('Recovery chunk upload error:', error);
        next(error);
      }
    }
  );

  // Recover an interrupted recording session - creates a case from saved chunks
  app.post("/api/audio/recover-session/:sessionId", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { sessionId } = req.params;

      const result = await chunkedUploadService.recoverSession(sessionId, userId);
      
      if (!result.success) {
        return res.status(400).json(result);
      }

      await logAuditEvent(userId, "recording_recovered", {
        caseId: result.caseId,
        metadata: {
          sessionId,
          audioRecordingId: result.audioRecordingId,
          durationSeconds: result.durationSeconds,
          hasConsent: result.hasConsent,
        },
        severity: "warning",
        req,
      });

      res.json(result);
    } catch (error: any) {
      console.error('Recovery error:', error);
      next(error);
    }
  });

  // A recording recovered into its own case can be moved, whole, onto the matter it belongs to.
  const recoveredMoveDeps = async () => {
    const { recordConsentEvent } = await import("./services/recordConsentEvent");
    const { syncCaseObjectLegalHolds } = await import("./services/litigationHoldObjectLockService");
    const { clearCaseGraceWindow } = await import("./services/litigationHoldGraceWindowService");
    return {
      storage,
      findRecoveredSession: (caseId: string, userId: string) =>
        chunkedUploadService.findRecoveredSessionForCase(caseId, userId),
      relinkRecoveredSession: (recoverySessionId: string, caseId: string) =>
        chunkedUploadService.relinkRecoveredSession(recoverySessionId, caseId),
      recordConsent: recordConsentEvent,
      syncObjectHolds: (caseId: string, userId: string, req?: any) =>
        syncCaseObjectLegalHolds({ caseId, apply: true, userId, req }),
      clearGraceWindow: (caseId: string, userId: string, req?: any) =>
        clearCaseGraceWindow({ caseId, userId, req }),
    };
  };

  app.get("/api/cases/:id/recovered-recording", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { getRecoveredMoveStatus } = await import("./services/moveRecoveredRecording");
      const status = await getRecoveredMoveStatus(await recoveredMoveDeps(), req.params.id, userId);
      if (!status) return res.status(404).json({ message: "Case not found" });
      res.json(status);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/cases/:id/move-recovered-recording", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { moveRecoveredRecording } = await import("./services/moveRecoveredRecording");
      const result = await moveRecoveredRecording(await recoveredMoveDeps(), {
        sourceCaseId: req.params.id,
        targetCaseId: req.body?.targetCaseId,
        recordingType: req.body?.recordingType,
        practiceArea: req.body?.practiceArea,
        consentConfirmed: req.body?.consentConfirmed,
        userId,
        practiceAreas: PRACTICE_AREAS,
        req,
      });
      if (!result.ok) return res.status(result.status).json({ message: result.message });
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  // A filed meeting on the wrong matter moves, whole, to the right one (anyone who can open both).
  app.post("/api/sessions/:id/move", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { moveMeetingSession } = await import("./services/moveMeetingSession");
      const deps = await recoveredMoveDeps();
      const result = await moveMeetingSession(
        {
          storage,
          recordConsent: deps.recordConsent,
          syncObjectHolds: deps.syncObjectHolds,
          clearGraceWindow: deps.clearGraceWindow,
        },
        {
          sessionId: req.params.id,
          targetCaseId: req.body?.targetCaseId,
          practiceArea: req.body?.practiceArea,
          reason: req.body?.reason,
          userId,
          practiceAreas: PRACTICE_AREAS,
          req,
        },
      );
      if (!result.ok) return res.status(result.status).json({ message: result.message });
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  // "File later": keep a stopped Quick Record on the server, unfiled, to be filed on a matter later.
  app.post("/api/audio/chunk-session/:sessionId/park", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { sessionId } = req.params;
      const parked = await chunkedUploadService.parkSession(sessionId, userId);
      if (!parked) return res.status(404).json({ message: "This recording could not be found to file later." });
      await logAuditEvent(userId, "recording_parked_for_filing", {
        metadata: { sessionId },
        req,
      });
      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/audio/parked-recordings", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      res.json(await chunkedUploadService.getParkedSessions(userId));
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/audio/parked-recordings/:sessionId/file", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { fileParkedRecording } = await import("./services/fileParkedRecording");
      const { recordConsentEvent } = await import("./services/recordConsentEvent");
      const result = await fileParkedRecording(
        {
          storage,
          getParked: (id, uid) => chunkedUploadService.getParkedSession(id, uid),
          assemble: (id, uid, target) => chunkedUploadService.fileParkedSession(id, uid, target),
          recordConsent: recordConsentEvent,
          applyObjectHold: (params) => applyObjectLegalHoldForNewRecording(params),
        },
        {
          recordingSessionId: req.params.sessionId,
          targetCaseId: req.body?.targetCaseId,
          recordingType: req.body?.recordingType,
          practiceArea: req.body?.practiceArea,
          consentConfirmed: req.body?.consentConfirmed,
          userId,
          practiceAreas: PRACTICE_AREAS,
          req,
        },
      );
      if (!result.ok) return res.status(result.status).json({ message: result.message });
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  app.delete("/api/audio/parked-recordings/:sessionId", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { sessionId } = req.params;
      const discarded = await chunkedUploadService.discardParkedSession(sessionId, userId);
      if (!discarded) return res.status(404).json({ message: "This recording is no longer waiting to be filed." });
      await logAuditEvent(userId, "parked_recording_deleted", {
        metadata: { sessionId },
        severity: "warning",
        req,
      });
      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  });

  // Discard an interrupted recording session
  app.delete("/api/audio/recover-session/:sessionId", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { sessionId } = req.params;

      const discarded = await chunkedUploadService.discardSession(sessionId, userId);
      
      if (!discarded) {
        return res.status(404).json({ message: "Session not found" });
      }

      res.json({ success: true, message: "Session discarded" });
    } catch (error: any) {
      next(error);
    }
  });

  // Mark consent confirmation timestamp for a recording session
  app.post("/api/audio/chunk-session/:sessionId/consent", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { sessionId } = req.params;

      const result = await chunkedUploadService.markConsentConfirmed(sessionId, userId);
      
      await logAuditEvent(userId, "consent_timestamp_marked", {
        metadata: {
          sessionId,
          consentChunk: result.consentChunk,
          elapsedSeconds: result.elapsedSeconds,
        },
        severity: "info",
        req,
      });

      res.json(result);
    } catch (error: any) {
      if (error.message.includes("not found") || error.message.includes("Unauthorized")) {
        return res.status(404).json({ message: error.message });
      }
      next(error);
    }
  });

  // ============================================
  // END CHUNKED UPLOAD ROUTES
  // ============================================

  app.get("/api/audio/by-case/:caseId", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      
      const caseData = await storage.getCase(req.params.caseId, userId);
      if (!caseData) {
        return res.status(404).json({ message: "Case not found" });
      }
      
      const audioRecording = await storage.getAudioRecordingByCase(req.params.caseId, userId);
      if (!audioRecording) {
        return res.status(404).json({ message: "Audio recording not found" });
      }
      
      if (new Date() > audioRecording.expiresAt && !audioRecording.deletedAt) {
        if (audioRecording.filePath) {
          try {
            await deleteCaseAudioRecording({
              caseId: audioRecording.caseId,
              audioRecordingId: audioRecording.id,
              filePath: audioRecording.filePath,
              trigger: "lazy_by_case",
              userId,
              expiresAt: audioRecording.expiresAt,
              req,
            });
            await storage.updateAudioRecording(audioRecording.id, { deletedAt: new Date() });

            await logAuditEvent(userId, "audio_deleted", {
              caseId: audioRecording.caseId,
              audioRecordingId: audioRecording.id,
              metadata: {
                reason: "24hr_retention_policy_expiration",
                filePath: audioRecording.filePath,
                expiresAt: audioRecording.expiresAt.toISOString(),
                deletedAt: new Date().toISOString(),
              },
              severity: "warning",
              req,
            });
          } catch (deleteError) {
            if (deleteError instanceof LitigationHoldDeletionBlockedError) {
              return res.json({
                ...audioRecording,
                preservedByLitigationHold: true,
              });
            }
            console.error("Failed to delete expired audio:", deleteError);
          }
        }

        return res.status(410).json({ message: "Audio recording has expired (7-day retention policy)" });
      }
      
      res.json(audioRecording);
    } catch (error: any) {
      next(error);
    }
  });

  // Get audio by meeting session
  app.get("/api/audio/by-session/:sessionId", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { sessionId } = req.params;
      const session = await storage.getMeetingSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });
      const caseRecord = await storage.getCase(session.caseId, userId);
      if (!caseRecord) return res.status(404).json({ message: "Session not found" });
      const audioRecording = await storage.getAudioRecordingBySession(sessionId);
      if (!audioRecording) return res.status(404).json({ message: "Audio recording not found" });
      res.json(audioRecording);
    } catch (error: any) {
      next(error);
    }
  });

  // Stream audio recording file directly (supports all storage path formats including recall imports)
  app.get("/api/audio/:audioId/stream", isAuthenticated, async (req: any, res, next) => {
    const objectStorageService = new ObjectStorageService();
    try {
      const userId = req.user.claims.sub;
      const { audioId } = req.params;

      const audioRecording = await storage.getAudioRecording(audioId);
      if (!audioRecording) {
        return res.status(404).json({ message: "Audio recording not found" });
      }

      // Verify ownership via the case
      const caseRecord = await storage.getCase(audioRecording.caseId, userId);
      if (!caseRecord) {
        return res.status(403).json({ message: "Access denied" });
      }

      if (audioRecording.deletedAt) {
        return res.status(410).json({ message: "Recording securely deleted" });
      }

      if (!audioRecording.filePath) {
        return res.status(404).json({ message: "Audio file not available" });
      }

      if (new Date() > audioRecording.expiresAt) {
        if (!audioRecording.deletedAt && audioRecording.filePath) {
          try {
            await deleteCaseAudioRecording({
              caseId: audioRecording.caseId,
              audioRecordingId: audioRecording.id,
              filePath: audioRecording.filePath,
              trigger: "lazy_stream",
              userId,
              expiresAt: audioRecording.expiresAt,
              req,
            });
            await storage.updateAudioRecording(audioRecording.id, { deletedAt: new Date() });
            return res.status(410).json({ message: "Audio recording has expired (retention policy)" });
          } catch (deleteError) {
            if (deleteError instanceof LitigationHoldDeletionBlockedError) {
              // Hold active — preserve and stream despite expiry
            } else {
              console.error("Failed to delete expired audio:", deleteError);
              return res.status(410).json({ message: "Audio recording has expired (retention policy)" });
            }
          }
        } else {
          return res.status(410).json({ message: "Audio recording has expired (retention policy)" });
        }
      }

      await logPersonnelMatterAccess({
        userId,
        caseId: audioRecording.caseId,
        resource: "audio",
        audioRecordingId: audioId,
        req,
      });

      await objectStorageService.downloadObject(audioRecording.filePath, res);
    } catch (error: any) {
      next(error);
    }
  });

  // Stream consent segment audio (preserved indefinitely for compliance)
  app.get("/api/audio/:audioId/consent-segment", isAuthenticated, async (req: any, res, next) => {
    const objectStorageService = new ObjectStorageService();
    try {
      const userId = req.user.claims.sub;
      const { audioId } = req.params;

      const audioRecording = await storage.getAudioRecording(audioId);
      if (!audioRecording) {
        return res.status(404).json({ message: "Audio recording not found" });
      }

      const caseRecord = await storage.getCase(audioRecording.caseId, userId);
      if (!caseRecord) {
        return res.status(403).json({ message: "Access denied" });
      }

      if (!audioRecording.consentSegmentPath) {
        return res.status(404).json({ message: "No consent segment available for this recording" });
      }

      if (req.method === "HEAD") {
        return res.status(200).end();
      }

      await logAuditEvent(userId, "consent_segment_accessed", {
        audioRecordingId: audioId,
        caseId: audioRecording.caseId,
        metadata: {
          consentSegmentPath: audioRecording.consentSegmentPath,
        },
        severity: "info",
        req,
      });
      await logPersonnelMatterAccess({
        userId,
        caseId: audioRecording.caseId,
        resource: "consent",
        audioRecordingId: audioId,
        req,
      });

      await objectStorageService.downloadObject(audioRecording.consentSegmentPath, res);
    } catch (error: any) {
      next(error);
    }
  });

  // Consent logging routes
  app.post("/api/consent", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const validatedData = insertConsentLogSchema.parse({
        ...req.body,
        solicitorId: userId,
      });

      const { recordConsentEvent } = await import("./services/recordConsentEvent");
      const source =
        typeof req.body?.source === "string" && req.body.source.trim()
          ? req.body.source.trim()
          : "api_consent";

      const result = await recordConsentEvent({
        caseId: validatedData.caseId,
        audioRecordingId: validatedData.audioRecordingId ?? null,
        solicitorId: userId,
        consentGiven: validatedData.consentGiven,
        disclaimerScriptVersion: validatedData.disclaimerScriptVersion,
        disclaimerWordingText: validatedData.disclaimerWordingText ?? null,
        consentModality: validatedData.consentModality,
        lawfulBasis: validatedData.lawfulBasis ?? null,
        recordingPurpose: validatedData.recordingPurpose ?? null,
        source,
        req,
      });

      res.json(result.consentLog);
    } catch (error: any) {
      if (error.name === "ZodError") {
        return res.status(400).json({ message: error.message });
      }
      next(error);
    }
  });

  app.get("/api/consent/by-case/:caseId", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.caseId;
      
      const consentLogs = await storage.getConsentLogsByCase(caseId, userId);
      await logPersonnelMatterAccess({
        userId,
        caseId,
        resource: "consent",
        req,
        metadata: { consentLogCount: consentLogs.length },
      });
      res.json(consentLogs);
    } catch (error: any) {
      next(error);
    }
  });

  // AI Processing routes
  
  // Transcribe audio for quick notes (no case association)
  app.post("/api/transcribe", isAuthenticated, upload.single('audio'), async (req: any, res, next) => {
    try {
      if (!req.file) {
        return res.status(400).json({ message: "No audio file provided" });
      }

      // Validate file type
      const allowedMimeTypes = ['audio/webm', 'audio/wav', 'audio/mp3', 'audio/mpeg', 'audio/mp4', 'audio/x-m4a'];
      if (!allowedMimeTypes.includes(req.file.mimetype)) {
        return res.status(400).json({ message: "Invalid audio format" });
      }

      console.log('Starting quick note transcription via AssemblyAI (EU)');
      const assemblyAI = new AssemblyAIService();
      const text = await assemblyAI.transcribeBuffer(req.file.buffer);

      console.log('Quick note transcription completed');
      res.json({ text });
    } catch (error: any) {
      console.error('Quick note transcription error:', error);
      next(error);
    }
  });

  app.post("/api/support/tickets", isAuthenticated, imageUpload.array("screenshots", 8), handleMulterError, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const user = await storage.getUser(userId);
      if (!user) return res.status(401).json({ message: "User not found" });

      const bodyInput = {
        category: req.body.category,
        severity: req.body.severity,
        description: req.body.description,
        caseId: req.body.caseId || undefined,
        title: req.body.title || undefined,
        polishedDescription: req.body.polishedDescription || undefined,
        aiSummary: req.body.aiSummary || undefined,
        pageUrl: req.body.pageUrl || undefined,
        userAgent: req.body.userAgent || req.headers["user-agent"],
      };
      const parsed = supportTicketCreateBodySchema.safeParse(bodyInput);
      if (!parsed.success) {
        return res.status(400).json({ message: "Validation error", errors: parsed.error.format() });
      }

      const files: Express.Multer.File[] = Array.isArray(req.files) ? req.files : [];
      const allowed = ["image/png", "image/jpeg", "image/webp", "image/gif"];
      for (const file of files) {
        if (!allowed.includes(file.mimetype)) {
          return res.status(400).json({ message: "Screenshots must be PNG, JPEG, WebP, or GIF" });
        }
        if (file.size > 5 * 1024 * 1024) {
          return res.status(400).json({ message: "Each screenshot must be under 5MB" });
        }
      }

      let ticket = await createSupportTicketRecord({
        user,
        body: parsed.data,
        rawTranscript: typeof req.body.rawTranscript === "string" ? req.body.rawTranscript : undefined,
      });

      if (files.length > 0) {
        const objectStorageService = new ObjectStorageService();
        const screenshotPaths: string[] = [];
        for (let i = 0; i < files.length; i++) {
          const file = files[i];
          const ext =
            file.mimetype === "image/png"
              ? "png"
              : file.mimetype === "image/webp"
                ? "webp"
                : file.mimetype === "image/gif"
                  ? "gif"
                  : "jpg";
          const screenshotPath = `.private/support-tickets/${ticket.id}/screenshot-${i + 1}.${ext}`;
          try {
            await objectStorageService.uploadFile(screenshotPath, file.buffer, file.mimetype);
            screenshotPaths.push(screenshotPath);
          } catch (uploadErr) {
            console.error("[SUPPORT] Screenshot upload failed:", uploadErr);
          }
        }
        if (screenshotPaths.length > 0) {
          const existingMeta =
            ticket.contextMetadata && typeof ticket.contextMetadata === "object"
              ? (ticket.contextMetadata as Record<string, unknown>)
              : {};
          const updated = await storage.updateSupportTicketAdmin(ticket.id, {
            screenshotPath: screenshotPaths[0],
            contextMetadata: {
              ...existingMeta,
              screenshotPaths,
            },
          });
          if (updated) ticket = updated;
        }
      }

      const userName = [user.firstName, user.lastName].filter(Boolean).join(" ") || null;
      let firmName: string | null = null;
      if (user.firmId) {
        const firm = await storage.getFirm(user.firmId);
        firmName = firm?.name ?? null;
      }

      void sendSupportTicketAdminNotification({
        ticket,
        userEmail: user.email ?? null,
        userName,
        firmName,
      });
      if (user.email) {
        void sendSupportTicketReceivedEmail({
          ticket,
          userEmail: user.email,
          userName,
        });
      }

      void logAuditEvent(userId, "support_ticket_created", {
        metadata: { ticketId: ticket.id, ticketRef: ticket.ticketRef, category: ticket.category },
      });

      res.status(201).json(ticket);
    } catch (error: any) {
      console.error("[SUPPORT] Ticket create failed:", error);
      if (error?.message === "CASE_NOT_FOUND") {
        return res.status(400).json({ message: "Linked matter not found" });
      }
      next(error);
    }
  });

  app.get("/api/support/tickets/:id/screenshots/:index", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const ticket = await storage.getSupportTicketById(req.params.id, userId);
      if (!ticket) return res.status(404).json({ message: "Ticket not found" });
      const index = parseInt(req.params.index, 10);
      const meta = ticket.contextMetadata as { screenshotPaths?: string[] } | null;
      const paths = meta?.screenshotPaths?.length
        ? meta.screenshotPaths
        : ticket.screenshotPath
          ? [ticket.screenshotPath]
          : [];
      const path = paths[index];
      if (!path) return res.status(404).json({ message: "Screenshot not found" });
      const objectStorageService = new ObjectStorageService();
      await objectStorageService.downloadObject(path, res);
    } catch (error) {
      if (error instanceof ObjectNotFoundError) {
        return res.status(404).json({ message: "Screenshot not found" });
      }
      next(error);
    }
  });

  app.get("/api/support/tickets/:id/screenshot", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const ticket = await storage.getSupportTicketById(req.params.id, userId);
      if (!ticket?.screenshotPath) return res.status(404).json({ message: "Screenshot not found" });
      const objectStorageService = new ObjectStorageService();
      res.setHeader("Content-Type", "image/png");
      await objectStorageService.downloadObject(ticket.screenshotPath, res);
    } catch (error) {
      if (error instanceof ObjectNotFoundError) {
        return res.status(404).json({ message: "Screenshot not found" });
      }
      next(error);
    }
  });

  // Short UK English voice reply via Amazon Polly (EU). Privileged text stays in AWS EU.
  app.post("/api/voice/tts", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const text = typeof req.body?.text === "string" ? req.body.text : "";
      if (!text.trim()) {
        return res.status(400).json({ message: "text is required" });
      }
      if (text.length > VOICE_TTS_MAX_CHARS + 200) {
        return res.status(400).json({ message: "text is too long" });
      }

      const result = await synthesizeVoiceReply(text);

      await logAuditEvent(userId, "voice_tts", {
        metadata: {
          charCount: result.charCount,
          voiceId: result.voiceId,
          engine: result.engine,
        },
      });

      res.setHeader("Content-Type", result.contentType);
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Voice-TTS-Provider", `polly-${result.engine}`);
      res.setHeader("X-Voice-TTS-Voice", result.voiceId);
      res.send(result.audio);
    } catch (error: any) {
      if (error?.status === 400 || error?.status === 503) {
        return res.status(error.status).json({ message: error.message || "TTS unavailable" });
      }
      console.error("Voice TTS error:", error);
      next(error);
    }
  });

  // Upload/paste a transcript and derive attendance note + client letter (no audio)
  app.post("/api/cases/:id/transcript-imports", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;

      const { createTranscriptImportRequestSchema } = await import("@shared/schema");
      const parsed = createTranscriptImportRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: "Validation error",
          errors: parsed.error.flatten().fieldErrors,
        });
      }

      const { createTranscriptImport, TranscriptImportError } = await import(
        "./services/transcriptImportService"
      );

      try {
        const result = await createTranscriptImport({
          storage,
          caseId,
          userId,
          body: parsed.data,
        });

        res.status(202).json({
          message: "Transcript accepted for derivation",
          importId: result.importRecord.id,
          jobId: result.jobId,
          sessionId: result.importRecord.meetingSessionId,
          transcriptId: result.importRecord.transcriptId,
          status: "processing",
        });
      } catch (error: any) {
        if (error instanceof TranscriptImportError) {
          return res.status(error.statusCode).json({
            message: error.message,
            code: error.code,
          });
        }
        throw error;
      }
    } catch (error: any) {
      console.error("Transcript import error:", error);
      next(error);
    }
  });

  // All-in-one processing: transcribe + generate documents using background jobs
  app.post("/api/cases/:id/instructions-received", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) return res.status(404).json({ message: "Case not found" });
      if (!isClientMatterKind((caseData as { matterKind?: string }).matterKind)) {
        return res.status(400).json({ message: "Instructions apply to a client matter." });
      }
      if (parseInstructionStatus(caseData.instructionStatus) === "instructed") {
        return res.json(caseData);
      }
      const updated = await storage.updateCase(caseId, { instructionStatus: "instructed" }, userId);
      await logAuditEvent(userId, "case_updated", {
        caseId,
        req,
        metadata: { action: "instructions_received" },
      });
      void import("./services/clientCareLetterService")
        .then(({ ensureClientCareLetter }) => ensureClientCareLetter(
          { ...caseData, instructionStatus: "instructed" },
          userId,
        ))
        .catch((err) => {
          console.error(`[CLIENT_CARE_LETTER] Generation failed for case ${caseId}:`, err);
        });
      res.json(updated ?? { ...caseData, instructionStatus: "instructed" });
    } catch (error: any) {
      next(error);
    }
  });

  app.post("/api/cases/:id/process", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;
      
      // Verify ownership
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }
      
      // GDPR: sealed client consent required for client matters only
      const { assertSealedConsent, SealedConsentError } = await import("./services/assertSealedConsent");
      const sessionId = req.body.sessionId;

      let audioRecording;
      if (sessionId) {
        audioRecording = await storage.getAudioRecordingBySession(sessionId);
        if (audioRecording && audioRecording.caseId !== caseId) {
          return res.status(403).json({ message: "Session does not belong to this case" });
        }
      } else {
        audioRecording = await storage.getAudioRecordingByCase(caseId, userId);
      }

      if (requiresSealedConsentForProcessing(
        (caseData as { matterKind?: string }).matterKind,
        (caseData as { hasExternalAttendees?: boolean }).hasExternalAttendees,
      )) {
        try {
          await assertSealedConsent(caseId, userId, audioRecording?.id);
        } catch (error: any) {
          if (error instanceof SealedConsentError) {
            await logAuditEvent(userId, "access_control_violation", {
              caseId,
              req,
              metadata: {
                action: "process_without_sealed_consent",
                reason: error.reason,
              },
              severity: "critical",
            });
            return res.status(403).json({ message: error.message });
          }
          throw error;
        }
      }

      if (!audioRecording || !audioRecording.filePath) {
        return res.status(404).json({ message: "No audio recording found for this case" });
      }
      
      const effectiveSessionId = sessionId || audioRecording.meetingSessionId;
      const matterInstructionStatus = parseInstructionStatus(
        (caseData as { instructionStatus?: string }).instructionStatus,
      );
      const isClientMatter = isClientMatterKind((caseData as { matterKind?: string }).matterKind);
      if (isClientMatter && matterInstructionStatus === "enquiry") {
        const sessionRecord = effectiveSessionId
          ? await storage.getMeetingSession(effectiveSessionId)
          : undefined;
        const bodyHasAnswer = typeof req.body?.instructionsTaken === "boolean";
        const bodyAnswer = bodyHasAnswer ? req.body.instructionsTaken === true : null;
        const storedAnswer = typeof sessionRecord?.instructionsTaken === "boolean"
          ? sessionRecord.instructionsTaken
          : null;
        const resolvedAnswer = bodyHasAnswer ? bodyAnswer : storedAnswer;
        if (resolvedAnswer === null) {
          return res.status(409).json({
            code: "instruction_confirmation_required",
            message: "Confirm whether the firm has been instructed before the documents are produced.",
          });
        }
        if (effectiveSessionId && bodyHasAnswer) {
          await storage.updateMeetingSession(effectiveSessionId, { instructionsTaken: bodyAnswer });
        }
        if (resolvedAnswer === true) {
          await storage.updateCase(caseId, { instructionStatus: "instructed" }, userId);
          await logAuditEvent(userId, "case_updated", {
            caseId,
            req,
            metadata: {
              action: "instructions_received",
              sessionId: effectiveSessionId ?? null,
            },
          });
          void import("./services/clientCareLetterService")
            .then(({ ensureClientCareLetter }) => ensureClientCareLetter(
              { ...caseData, instructionStatus: "instructed" },
              userId,
            ))
            .catch((err) => {
              console.error(`[CLIENT_CARE_LETTER] Generation failed for case ${caseId}:`, err);
            });
        }
      }

      // Prevent duplicate processing - check both case status and metadata
      const metadata = (caseData.aiProcessingMetadata as any) || {};
      if (caseData.status === 'processing' || metadata.status === 'processing') {
        return res.status(400).json({ message: "Case is already being processed" });
      }
      
      // Initialize processing metadata and update status
      await storage.updateCase(caseId, { 
        status: "processing",
        aiProcessingMetadata: {
          status: 'processing',
          progress: 0,
          currentStep: 'Queued for processing...',
          processingQueuedAt: new Date().toISOString(),
        }
      }, userId);

      if (effectiveSessionId) {
        await storage.updateMeetingSession(effectiveSessionId, { status: 'processing' });
      }
      
      // Queue AI processing job. Two attempts: the second resumes the same
      // AssemblyAI job instead of uploading the recording again.
      const { jobQueue } = await import('./services/jobQueue');
      const { AI_PROCESSING_MAX_ATTEMPTS } = await import('./services/transcriptionWait');
      const jobId = await jobQueue.addJob(
        'ai-processing',
        { caseId, userId, sessionId: effectiveSessionId },
        { maxAttempts: AI_PROCESSING_MAX_ATTEMPTS },
      );
      
      await logAuditEvent(userId, "ai_processing_started", {
        caseId,
        req,
        metadata: { action: "queue_processing", jobId },
      });
      
      res.json({ 
        message: "AI processing started", 
        jobId,
        status: 'processing'
      });
    } catch (error: any) {
      console.error('Case processing error:', error);
      // Update case status and metadata to indicate failure
      try {
        const userId = (req as any).user?.claims?.sub;
        if (userId) {
          await storage.updateCase(req.params.id, { 
            status: "failed",
            aiProcessingMetadata: {
              status: 'failed',
              error: error.message,
            }
          }, userId);
        }
      } catch (e) {}
      next(error);
    }
  });

  // Retry failed AI processing
  app.post("/api/cases/:id/retry-processing", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;
      
      // Verify ownership
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }
      
      // Check if case actually failed
      const metadata = (caseData.aiProcessingMetadata as any) || {};
      if (caseData.status !== 'failed' && metadata.status !== 'failed') {
        return res.status(400).json({ message: "Only failed cases can be retried" });
      }
      
      // GDPR: sealed client consent required for client matters only
      const { assertSealedConsent, SealedConsentError } = await import("./services/assertSealedConsent");
      const retrySessionId = req.body.sessionId;

      let audioRecording;
      if (retrySessionId) {
        audioRecording = await storage.getAudioRecordingBySession(retrySessionId);
        if (audioRecording && audioRecording.caseId !== caseId) {
          return res.status(403).json({ message: "Session does not belong to this case" });
        }
      } else {
        audioRecording = await storage.getAudioRecordingByCase(caseId, userId);
      }

      if (requiresSealedConsentForProcessing(
        (caseData as { matterKind?: string }).matterKind,
        (caseData as { hasExternalAttendees?: boolean }).hasExternalAttendees,
      )) {
        try {
          await assertSealedConsent(caseId, userId, audioRecording?.id);
        } catch (error: any) {
          if (error instanceof SealedConsentError) {
            return res.status(403).json({ message: error.message });
          }
          throw error;
        }
      }

      if (!audioRecording || !audioRecording.filePath) {
        return res.status(404).json({ message: "No audio recording found" });
      }
      const effectiveRetrySessionId = retrySessionId || audioRecording.meetingSessionId;
      
      // Reset processing metadata and update status. Keep the AssemblyAI id so
      // retry continues the transcript that already timed out instead of starting over.
      const previousMeta = (caseData.aiProcessingMetadata as { assemblyTranscriptId?: string }) || {};
      await storage.updateCase(caseId, { 
        status: "processing",
        aiProcessingMetadata: {
          status: 'processing',
          progress: 0,
          currentStep: 'Retrying processing...',
          assemblyTranscriptId: previousMeta.assemblyTranscriptId,
          meetingSessionId: effectiveRetrySessionId ?? undefined,
          processingQueuedAt: new Date().toISOString(),
        }
      }, userId);
      
      // Queue AI processing job
      const { jobQueue } = await import('./services/jobQueue');
      const { AI_PROCESSING_MAX_ATTEMPTS } = await import('./services/transcriptionWait');
      const jobId = await jobQueue.addJob(
        'ai-processing',
        { caseId, userId, sessionId: effectiveRetrySessionId },
        { maxAttempts: AI_PROCESSING_MAX_ATTEMPTS },
      );
      
      await logAuditEvent(userId, "ai_processing_started", {
        caseId,
        req,
        metadata: { action: "retry_processing", jobId, retry: true },
      });
      
      res.json({ 
        message: "AI processing retry started", 
        jobId,
        status: 'processing'
      });
    } catch (error: any) {
      console.error('Retry processing error:', error);
      next(error);
    }
  });

  // Get transcript for a case
  app.get("/api/cases/:id/transcript", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;
      
      // Verify ownership
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }
      
      // With ?sessionId=, only that session's transcript is returned, never another session's.
      // An older transcript with no session is still shown on a matter with a single session.
      const requestedSessionId = typeof req.query.sessionId === "string" ? req.query.sessionId : null;
      let transcript;
      if (requestedSessionId) {
        const session = await storage.getMeetingSession(requestedSessionId);
        if (!session || session.caseId !== caseId) {
          return res.status(404).json({ message: "No transcript found" });
        }
        transcript = await storage.getTranscriptBySession(requestedSessionId);
        if (!transcript) {
          const latest = await storage.getTranscriptByCase(caseId, userId);
          const sessions = await storage.getMeetingSessionsByCase(caseId, userId);
          if (latest && !latest.meetingSessionId && sessions.length <= 1) transcript = latest;
        }
      } else {
        transcript = await storage.getTranscriptByCase(caseId, userId);
      }
      if (!transcript) {
        return res.status(404).json({ message: "No transcript found" });
      }

      transcript = await repairStoredRtfTranscript(transcript, userId);
      transcript = await repairMissingSpeakerUtterances(transcript, userId);

      // Lazy commit: auto-commit any pending redactions whose 30-minute window has expired
      const pendingRedactions = ((transcript.redactions || []) as any[]);
      const hasExpiredPending = pendingRedactions.some((r: any) =>
        r.status === 'pending' && r.pendingUntil && new Date(r.pendingUntil) <= new Date()
      );

      let finalTranscript = transcript;
      if (hasExpiredPending) {
        const committed = await storage.commitTranscriptRedactions(transcript.id, userId);
        if (committed) finalTranscript = committed;
      }

      await logAuditEvent(userId, "transcript_viewed_internal", {
        caseId: req.params.id,
        transcriptId: transcript.id,
        metadata: {
          viewedAt: new Date().toISOString(),
        },
      });
      await logPersonnelMatterAccess({
        userId,
        caseId: req.params.id,
        resource: "transcript",
        transcriptId: transcript.id,
        req,
      });

      // Mark externally uploaded transcripts (paste/file) vs AssemblyAI audio transcription
      let origin: "external_upload" | "audio_transcription" = "audio_transcription";
      let importMeta: { source?: string; originalFilename?: string | null } | undefined;
      try {
        const { transcriptImports } = await import("@shared/schema");
        const { eq } = await import("drizzle-orm");
        const rows = await db
          .select({
            source: transcriptImports.source,
            originalFilename: transcriptImports.originalFilename,
          })
          .from(transcriptImports)
          .where(eq(transcriptImports.transcriptId, finalTranscript.id))
          .limit(1);
        if (rows[0]) {
          origin = "external_upload";
          importMeta = {
            source: rows[0].source,
            originalFilename: rows[0].originalFilename,
          };
        } else if (finalTranscript.meetingSessionId) {
          const bySession = await db
            .select({
              source: transcriptImports.source,
              originalFilename: transcriptImports.originalFilename,
            })
            .from(transcriptImports)
            .where(eq(transcriptImports.meetingSessionId, finalTranscript.meetingSessionId))
            .limit(1);
          if (bySession[0]) {
            origin = "external_upload";
            importMeta = {
              source: bySession[0].source,
              originalFilename: bySession[0].originalFilename,
            };
          }
        }
      } catch (originErr) {
        console.warn("[Transcript] Could not resolve transcript origin:", originErr);
      }

      res.json({
        ...sanitizeTranscriptForResponse(finalTranscript),
        origin,
        ...(importMeta ? { importSource: importMeta.source, originalFilename: importMeta.originalFilename } : {}),
      });
    } catch (error: any) {
      next(error);
    }
  });

  // Grounded Q&A over this matter's transcript + notes (EU Bedrock). Not legal advice.
  app.post("/api/cases/:id/ask", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;
      const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";

      if (!question || question.length < 3) {
        return res.status(400).json({ message: "question is required" });
      }
      if (question.length > 1000) {
        return res.status(400).json({ message: "question is too long" });
      }

      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }

      const result = await askMatterQuestion({
        storage,
        caseId,
        userId,
        question,
      });

      await logAuditEvent(userId, "matter_ask", {
        caseId,
        metadata: {
          questionPreview: question.slice(0, 120),
          refused: result.refused,
          citationCount: result.citations.length,
        },
      });

      res.json(result);
    } catch (error: any) {
      if (error?.status === 403) {
        return res.status(403).json({ message: "Not authorized" });
      }
      console.error("Matter ask error:", error);
      next(error);
    }
  });

  // Compare meeting transcript vs attendance note (omissions / mismatches). Not legal advice.
  app.post("/api/cases/:id/compare-note", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;

      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }

      const result = await compareMatterNote({
        storage,
        caseId,
        userId,
      });

      await logAuditEvent(userId, "matter_compare_note", {
        caseId,
        metadata: {
          refused: result.refused,
          findingCount: result.findings.length,
          citationCount: result.citations.length,
          hasTranscript: result.hasTranscript,
          hasNote: result.hasNote,
        },
      });

      res.json(result);
    } catch (error: any) {
      if (error?.status === 403) {
        return res.status(403).json({ message: "Not authorized" });
      }
      console.error("Matter compare-note error:", error);
      next(error);
    }
  });

  // Add redaction to transcript
  app.post("/api/cases/:id/transcript/redact", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;
      const { start, end, reasonType, reasonNotes, textStart, textEnd, selectedText } = req.body;

      const VALID_REASON_TYPES = [
        'redaction_gdpr',
        'redaction_privilege',
        'redaction_third_party',
        'redaction_commercially_sensitive',
        'redaction_court_order',
        'redaction_without_prejudice',
        'redaction_nda',
        'redaction_ubo',
        'redaction_regulatory_privilege',
        'redaction_foreign_law_privilege',
      ] as const;

      type RedactionReasonType = typeof VALID_REASON_TYPES[number];

      if (typeof start !== 'number' || typeof end !== 'number') {
        return res.status(400).json({ message: "start and end positions are required" });
      }

      if (!reasonType || !VALID_REASON_TYPES.includes(reasonType as RedactionReasonType)) {
        return res.status(400).json({ 
          message: "reasonType is required and must be one of: redaction_gdpr, redaction_privilege, redaction_third_party, redaction_commercially_sensitive, redaction_court_order, redaction_without_prejudice, redaction_nda, redaction_ubo, redaction_regulatory_privilege, redaction_foreign_law_privilege" 
        });
      }

      if (reasonType === 'redaction_privilege' && (!reasonNotes || !reasonNotes.trim() || reasonNotes.trim().length < 10)) {
        return res.status(400).json({ 
          message: "reasonNotes is required for privilege redactions and must be at least 10 characters describing the privilege basis" 
        });
      }

      if (!selectedText || typeof selectedText !== 'string' || !selectedText.trim()) {
        return res.status(400).json({ message: "selectedText is required - the text being redacted must be provided" });
      }

      if (reasonType === 'redaction_privilege') {
        if (!reasonNotes || typeof reasonNotes !== 'string' || reasonNotes.trim().length < 20) {
          return res.status(400).json({ 
            message: "Privilege redactions require a substantive basis note of at least 20 characters." 
          });
        }
      }

      // Verify ownership
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }
      
      const transcript = await storage.getTranscriptByCase(caseId, userId);
      if (!transcript) {
        return res.status(404).json({ message: "No transcript found" });
      }

      // Block redaction attempts on matters under litigation hold
      if (caseData.litigationHold) {
        return res.status(423).json({ 
          message: "This matter is under litigation hold. All records are preserved pending court disclosure assessment. Contact your COLP to release the hold before modifying redactions.",
          litigationHold: true,
          litigationHoldReason: caseData.litigationHoldReason || null,
          litigationHoldAppliedAt: caseData.litigationHoldAppliedAt || null,
        });
      }
      
      // Get current redactions or initialize empty array
      const currentRedactions = (transcript.redactions || []) as any[];
      const isPartialRedaction = typeof textStart === 'number' && typeof textEnd === 'number';

      const validation = validateNewTranscriptRedaction(currentRedactions, {
        start,
        end,
        ...(isPartialRedaction ? { textStart, textEnd } : {}),
      });

      if (!validation.ok) {
        return res.status(400).json({ message: validation.message });
      }

      const pendingUntil = new Date(Date.now() + 4 * 60 * 60 * 1000); // 4 hours from now

      const newRedaction: any = {
        id: crypto.randomUUID(),
        start,
        end,
        reasonType: reasonType as RedactionReasonType,
        reasonNotes: reasonNotes?.trim() || null,
        selectedText: selectedText.trim(), // always stored during pending phase
        redactedBy: userId,
        timestamp: new Date().toISOString(),
        status: 'pending',
        pendingUntil: pendingUntil.toISOString(),
      };

      // Preserve partial redaction fields if present
      if (isPartialRedaction) {
        newRedaction.textStart = textStart;
        newRedaction.textEnd = textEnd;
      }
      
      const updatedRedactions = [...validation.baseRedactions, newRedaction];
      
      const updatedTranscript = await storage.updateTranscript(
        transcript.id,
        { redactions: updatedRedactions },
        userId
      );
      
      // Log audit event
      await logAuditEvent(userId, "transcript_redaction_pending", {
        caseId,
        transcriptId: transcript.id,
        metadata: {
          action: 'redaction_pending',
          redactionId: newRedaction.id,
          start,
          end,
          reasonType,
          reasonNotes: reasonNotes?.trim() || null,
          isPartial: isPartialRedaction,
          supersededPartialIds: validation.supersededPartialIds,
          pendingUntil: pendingUntil.toISOString(),
          // Do not log selectedText in audit trail — it contains the sensitive content
        },
        req,
      });
      
      // Strip selectedText from all redaction markers before returning to client
      // selectedText must never leave the server in API responses
      const safeTranscript = {
        ...updatedTranscript,
        redactions: ((updatedTranscript?.redactions || []) as any[]).map((r: any) => {
          const { selectedText: _st, ...safeRedaction } = r;
          return safeRedaction;
        }),
      };

      res.json(safeTranscript);
    } catch (error: any) {
      next(error);
    }
  });

  // Remove redaction from transcript
  app.delete("/api/cases/:id/transcript/redact", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;
      const { start, end, textStart, textEnd } = req.body;
      
      if (typeof start !== 'number' || typeof end !== 'number') {
        return res.status(400).json({ message: "Invalid redaction data" });
      }
      
      // Verify ownership
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }
      
      const transcript = await storage.getTranscriptByCase(caseId, userId);
      if (!transcript) {
        return res.status(404).json({ message: "No transcript found" });
      }

      // Block redaction attempts on matters under litigation hold
      if (caseData.litigationHold) {
        return res.status(423).json({ 
          message: "This matter is under litigation hold. All records are preserved pending court disclosure assessment. Contact your COLP to release the hold before modifying redactions.",
          litigationHold: true,
          litigationHoldReason: caseData.litigationHoldReason || null,
          litigationHoldAppliedAt: caseData.litigationHoldAppliedAt || null,
        });
      }
      
      // Get current redactions
      const currentRedactions = (transcript.redactions || []) as any[];
      
      // Find the redaction first to check its status before attempting removal
      const isPartialRemoval = typeof textStart === 'number' && typeof textEnd === 'number';
      const targetRedaction = currentRedactions.find((r: any) => {
        if (isPartialRemoval) {
          return r.start === start && r.end === end && r.textStart === textStart && r.textEnd === textEnd;
        } else {
          return r.start === start && r.end === end && r.textStart === undefined && r.textEnd === undefined;
        }
      });

      if (!targetRedaction) {
        return res.status(404).json({ message: "Redaction not found" });
      }

      if (targetRedaction.status === 'committed') {
        return res.status(403).json({ 
          message: "This redaction has been committed and cannot be undone. Contact your supervisor if an amendment note is required." 
        });
      }

      if (targetRedaction.pendingUntil && new Date(targetRedaction.pendingUntil) < new Date()) {
        return res.status(403).json({ 
          message: "The 4-hour undo window for this redaction has expired. Contact your supervisor if an amendment note is required." 
        });
      }

      // Find and remove the redaction (supporting both full and partial redactions)
      const updatedRedactions = currentRedactions.filter((r: any) => {
        if (isPartialRemoval) {
          // For partial redactions, match all fields
          return !(r.start === start && r.end === end && r.textStart === textStart && r.textEnd === textEnd);
        } else {
          // For full redactions, match start/end and ensure it's not a partial redaction
          return !(r.start === start && r.end === end && r.textStart === undefined && r.textEnd === undefined);
        }
      });
      
      const updatedTranscript = await storage.updateTranscript(
        transcript.id,
        { redactions: updatedRedactions },
        userId
      );
      
      // Log audit event
      await logAuditEvent(userId, "transcript_redaction_undone", {
        caseId,
        transcriptId: transcript.id,
        metadata: {
          action: 'redaction_undone',
          start,
          end,
          reasonType: targetRedaction.reasonType,
          isPartial: isPartialRemoval,
          textStart: isPartialRemoval ? textStart : undefined,
          textEnd: isPartialRemoval ? textEnd : undefined,
        },
        req,
      });
      
      res.json(updatedTranscript);
    } catch (error: any) {
      next(error);
    }
  });

  // Commit pending redactions — physically rewrites transcript content
  // Call explicitly to commit before 30-minute window, or system auto-commits on expiry
  app.post("/api/cases/:id/transcript/redact/commit", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;
      const { redactionIds } = req.body; // Optional: specific IDs to commit, or all pending if omitted

      // Verify ownership
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }

      const transcript = await storage.getTranscriptByCase(caseId, userId);
      if (!transcript) {
        return res.status(404).json({ message: "No transcript found" });
      }

      // Validate redactionIds if provided
      if (redactionIds !== undefined && !Array.isArray(redactionIds)) {
        return res.status(400).json({ message: "redactionIds must be an array if provided" });
      }

      // Count what will be committed for audit log
      const pendingRedactions = ((transcript.redactions || []) as any[]).filter((r: any) => {
        if (r.status === 'committed') return false;
        if (redactionIds) return redactionIds.includes(r.id);
        return r.status === 'pending';
      });

      if (pendingRedactions.length === 0) {
        return res.status(400).json({ message: "No pending redactions found to commit" });
      }

      const gdprCount = pendingRedactions.filter((r: any) => 
        ['redaction_gdpr', 'redaction_third_party', 'redaction_commercially_sensitive'].includes(r.reasonType)
      ).length;
      const privilegeCount = pendingRedactions.filter((r: any) => 
        r.reasonType === 'redaction_privilege'
      ).length;

      // Commit the redactions
      const updatedTranscript = await storage.commitTranscriptRedactions(
        transcript.id,
        userId,
        redactionIds
      );

      if (!updatedTranscript) {
        return res.status(500).json({ message: "Failed to commit redactions" });
      }

      // Log audit event
      await logAuditEvent(userId, "transcript_redactions_committed", {
        caseId,
        transcriptId: transcript.id,
        metadata: {
          totalCommitted: pendingRedactions.length,
          gdprDeletions: gdprCount,
          privilegePreservations: privilegeCount,
          specificIds: redactionIds || null,
          committedAt: new Date().toISOString(),
        },
        severity: "critical",
        req,
      });

      // Strip privilegedRedactions and selectedText from response
      const safeTranscript = {
        ...updatedTranscript,
        privilegedRedactions: undefined,
        redactions: ((updatedTranscript?.redactions || []) as any[]).map((r: any) => {
          const { selectedText: _st, ...safeRedaction } = r;
          return safeRedaction;
        }),
      };

      res.json({
        success: true,
        transcript: safeTranscript,
        committed: {
          total: pendingRedactions.length,
          gdprDeletions: gdprCount,
          privilegePreservations: privilegeCount,
        },
      });
    } catch (error: any) {
      next(error);
    }
  });

app.post("/api/cases/:id/transcript/privileged-access", isAuthenticated, async (req: any, res, next) => {
  try {
    const userId = req.user.claims.sub;
    const { redactionId, reasonNotes, complianceCode } = req.body;

    // Validate required fields
    if (!redactionId || typeof redactionId !== "string") {
      return res.status(400).json({ message: "redactionId is required" });
    }
    if (!reasonNotes || typeof reasonNotes !== "string" || reasonNotes.trim().length < 20) {
      return res.status(400).json({ message: "reasonNotes is required and must be at least 20 characters" });
    }

    // Verify case ownership
    const caseData = await storage.getCase(req.params.id, userId);
    if (!caseData) return res.status(404).json({ message: "Case not found" });

    const user = await storage.getUser(userId);
    if (!user?.firmId) {
      return res.status(400).json({ message: "No firm associated with your account" });
    }

    const firmProfile = await storage.getFirmProfile(user.firmId);
    if (!firmProfile?.complianceCodeHash) {
      return res.status(403).json({
        message:
          "Privileged content access requires a firm compliance code to be set. Please contact your COLP or managing partner.",
      });
    }

    if (!complianceCode || typeof complianceCode !== "string") {
      return res.status(400).json({ message: "complianceCode is required to access privileged content" });
    }

    const codeValid = await storage.verifyFirmComplianceCode(user.firmId, complianceCode);
    if (!codeValid) {
      await logAuditEvent(userId, "privileged_access_code_failed", {
        caseId: req.params.id,
        metadata: { redactionId, firmId: user.firmId },
        severity: "critical",
      });
      return res.status(403).json({ message: "Incorrect compliance code" });
    }

    // Get transcript
    const transcript = await storage.getTranscriptByCase(req.params.id, userId);
    if (!transcript) return res.status(404).json({ message: "Transcript not found" });

    // Find the requested privileged redaction
    const privilegedRedactions = (transcript.privilegedRedactions || []) as any[];
    const entry = privilegedRedactions.find((r: any) => r.id === redactionId);

    if (!entry) {
      return res.status(404).json({ message: "Privileged redaction not found" });
    }

    // Log access — mandatory audit event
    await logAuditEvent(userId, "transcript_privileged_content_accessed", {
      caseId: req.params.id,
      transcriptId: transcript.id,
      metadata: {
        redactionId,
        reasonNotes: reasonNotes.trim(),
      },
    });

    // Set session flag valid for 10 minutes
    if (req.session) {
      const flagKey = `privileged_access_${req.params.id}_${redactionId}`;
      req.session[flagKey] = Date.now() + 10 * 60 * 1000;
    }

    res.json({
      redactionId: entry.id,
      text: entry.text,
      start: entry.start,
      end: entry.end,
      reasonNotes: entry.reasonNotes,
      redactedBy: entry.redactedBy,
      committedAt: entry.committedAt,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    });
  } catch (error: any) {
    next(error);
  }
});

app.post("/api/cases/:id/transcript/redaction-amendment", isAuthenticated, async (req: any, res, next) => {
  try {
    const userId = req.user.claims.sub;
    const { redactionId, amendmentNote } = req.body;

    if (!redactionId || typeof redactionId !== "string") {
      return res.status(400).json({ message: "redactionId is required" });
    }
    if (!amendmentNote || typeof amendmentNote !== "string" || amendmentNote.trim().length < 20) {
      return res.status(400).json({ message: "amendmentNote is required and must be at least 20 characters" });
    }

    const caseData = await storage.getCase(req.params.id, userId);
    if (!caseData) return res.status(404).json({ message: "Case not found" });

    const transcript = await storage.getTranscriptByCase(req.params.id, userId);
    if (!transcript) return res.status(404).json({ message: "Transcript not found" });

    const redactions = (transcript.redactions || []) as any[];
    const redactionIndex = redactions.findIndex((r: any) => r.id === redactionId);

    if (redactionIndex === -1) {
      return res.status(404).json({ message: "Redaction not found" });
    }

    const existingNotes = redactions[redactionIndex].amendmentNotes || [];
    const updatedRedactions = redactions.map((r: any, i: number) => {
      if (i !== redactionIndex) return r;
      return {
        ...r,
        amendmentNotes: [
          ...existingNotes,
          {
            note: amendmentNote.trim(),
            addedBy: userId,
            addedAt: new Date().toISOString(),
          },
        ],
      };
    });

    const updatedTranscript = await storage.updateTranscript(
      transcript.id,
      { redactions: updatedRedactions },
      userId
    );

    await logAuditEvent(userId, "transcript_redaction_amendment_noted", {
      caseId: req.params.id,
      transcriptId: transcript.id,
      metadata: {
        redactionId,
        amendmentNote: amendmentNote.trim(),
      },
    });

    const safeTranscript = {
      ...updatedTranscript,
      privilegedRedactions: undefined,
      redactions: ((updatedTranscript?.redactions || []) as any[]).map((r: any) => {
        const { selectedText: _st, ...safeRedaction } = r;
        return safeRedaction;
      }),
    };

    res.json(safeTranscript);
  } catch (error: any) {
    next(error);
  }
});

  // Get documents for a case
  app.get("/api/cases/:id/documents", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;
      
      // Verify ownership
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }
      
      const documents = await storage.getActiveDocumentsByCase(caseId, userId);
      await logPersonnelMatterAccess({
        userId,
        caseId,
        resource: "document",
        req,
        metadata: { documentCount: documents.length },
      });
      res.json(documents);
    } catch (error: any) {
      next(error);
    }
  });

  // Get client version tracking history for a case
  app.get("/api/cases/:id/shared-history", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;
      
      // Verify ownership
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }
      
      const history = await storage.getClientVersionTrackingByCase(caseId, userId);
      res.json(history);
    } catch (error: any) {
      next(error);
    }
  });

  app.get("/api/cases/:id/share-links", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseData = await storage.getCase(req.params.id, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }

      const links = await storage.getShareLinksByCase(req.params.id, userId);
      res.json(links.map((link) => ({
        id: link.id,
        recipientEmail: link.recipientEmail,
        recipientName: link.recipientName,
        accessLevel: link.accessLevel,
        expiresAt: link.expiresAt,
        createdAt: link.createdAt,
        accessCount: link.accessCount,
        lastAccessedAt: link.lastAccessedAt,
        sharedDocuments: link.sharedDocuments,
        passwordProtected: Boolean(link.password),
        smsProtected: link.smsProtection,
        hasSecureMessage: Boolean(link.secureMessage),
      })));
    } catch (error: any) {
      next(error);
    }
  });

  app.get("/api/cases/:id/share-feedback", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseData = await storage.getCase(req.params.id, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }
      const items = await storage.getShareFeedbackByCase(req.params.id, userId);
      res.json(items);
    } catch (error: any) {
      next(error);
    }
  });

  app.patch("/api/cases/:id/share-feedback/:feedbackId", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const body = z.object({ resolved: z.boolean() }).safeParse(req.body);
      if (!body.success) {
        return res.status(400).json({ message: "Validation error", errors: body.error.format() });
      }
      const caseData = await storage.getCase(req.params.id, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }
      const updated = await storage.updateShareFeedback(
        req.params.feedbackId,
        req.params.id,
        userId,
        { resolved: body.data.resolved },
      );
      if (!updated) {
        return res.status(404).json({ message: "Feedback not found" });
      }
      await logAuditEvent(userId, body.data.resolved ? "share_feedback_resolved" : "share_feedback_reopened", {
        caseId: req.params.id,
        metadata: { feedbackId: updated.id },
        req,
      });
      res.json(updated);
    } catch (error: any) {
      next(error);
    }
  });

  app.delete("/api/share-links/:id", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const shareLink = await storage.getShareLink(req.params.id);
      if (!shareLink) {
        return res.status(404).json({ message: "Share link not found" });
      }

      const caseData = await storage.getCase(shareLink.caseId, userId);
      if (!caseData || shareLink.createdBy !== userId) {
        return res.status(403).json({ message: "Not authorized" });
      }

      const revoked = await storage.deleteShareLink(shareLink.id, userId);
      if (!revoked) {
        return res.status(404).json({ message: "Share link not found" });
      }

      await logAuditEvent(userId, "share_link_revoked", {
        caseId: shareLink.caseId,
        metadata: {
          shareLinkId: shareLink.id,
          recipientEmail: shareLink.recipientEmail,
          recipientName: shareLink.recipientName,
          expiresAt: shareLink.expiresAt,
          accessCount: shareLink.accessCount,
        },
        req,
      });

      res.json({ success: true });
    } catch (error: any) {
      next(error);
    }
  });

  // Record document shared with client
  app.post("/api/documents/:documentId/track-share", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { documentId } = req.params;
      const { sentMethod, amendmentReason } = req.body;
      
      // Verify document exists and user owns it
      const document = await storage.getDocument(documentId);
      if (!document) {
        return res.status(404).json({ message: "Document not found" });
      }
      
      const caseData = await storage.getCase(document.caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }
      
      // Check if a previous version was shared
      const latestShared = await storage.getLatestClientVersion(documentId);
      const versionChangeWarned = latestShared ? latestShared.documentId !== documentId : false;
      
      const tracking = await storage.createClientVersionTracking({
        documentId,
        sentToClient: true,
        sentAt: new Date(),
        sentBy: userId,
        sentMethod: sentMethod || 'share_link',
        amendmentReason: amendmentReason || null,
        versionChangeWarned,
      });
      
      // Log audit event
      await logAuditEvent(userId, "document_shared_with_client", {
        caseId: document.caseId,
        documentId,
        metadata: {
          documentType: document.type,
          documentVersion: document.version,
          sentMethod,
          versionChangeWarned,
        },
        req,
      });
      
      res.json(tracking);
    } catch (error: any) {
      next(error);
    }
  });

  // Get latest version sent to client for a document
  app.get("/api/documents/:documentId/latest-client-version", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { documentId } = req.params;
      
      // Verify document exists and user owns it
      const document = await storage.getDocument(documentId);
      if (!document) {
        return res.status(404).json({ message: "Document not found" });
      }
      
      const caseData = await storage.getCase(document.caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }
      
      const latestVersion = await storage.getLatestClientVersion(documentId);
      res.json(latestVersion || null);
    } catch (error: any) {
      next(error);
    }
  });

  // ============================================
  // Client Care Letter Acknowledgement Routes
  // ============================================

  // Request acknowledgement — authenticated solicitor sends email to client
  app.post("/api/documents/:id/request-acknowledgement", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { id: documentId } = req.params;

      const document = await storage.getDocument(documentId);
      if (!document) return res.status(404).json({ message: "Document not found" });

      const caseData = await storage.getCase(document.caseId, userId);
      if (!caseData) return res.status(403).json({ message: "Not authorised" });

      if (document.type !== 'client_care_letter' && document.type !== 'client_letter' && document.type !== 'summary') {
        return res.status(400).json({ message: "Acknowledgement is only available for client letters and client care letters" });
      }

      const documentLabel =
        document.type === 'client_care_letter' ? 'Client Care Letter' : 'Client Letter';

      // Get the client email — body override allowed so solicitors can supply it at send time
      const client = caseData.clientId ? await storage.getClient(caseData.clientId, userId) : null;
      const rawEmail = (client?.email || req.body.clientEmail || "").toString().trim();
      if (!rawEmail) {
        return res.status(400).json({
          message: "No client email address found. Please provide an email to send the acknowledgement request.",
          code: "CLIENT_EMAIL_REQUIRED",
        });
      }
      const emailParsed = z.string().email("Please enter a valid email address").safeParse(rawEmail);
      if (!emailParsed.success) {
        return res.status(400).json({ message: emailParsed.error.errors[0]?.message || "Invalid email address" });
      }
      const clientEmail = emailParsed.data;

      // Persist to the client record when supplied and missing, so next send doesn't re-prompt
      if (client && caseData.clientId && !client.email) {
        try {
          await storage.updateClient(caseData.clientId, { email: clientEmail }, userId);
        } catch (persistErr) {
          console.warn("[ACK] Could not save client email to profile:", persistErr);
        }
      }

      // Generate a secure token
      const token = crypto.randomBytes(32).toString('hex');

      // Store the token on the document
      await storage.updateDocument(documentId, {
        acknowledgedToken: token,
        acknowledgedAt: null,
        acknowledgedByEmail: null,
        acknowledgedIp: null,
      } as any, userId);

      // Branding for the firm that owns this matter (never another firm's)
      const firmProfile = await getFirmProfileForCase(caseData);

      // Send the email
      const emailResult = await sendAcknowledgementRequestEmail({
        to: clientEmail,
        clientName: client?.name || 'Client',
        caseTitle: caseData.title,
        matterReference: caseData.matterReference || undefined,
        token,
        documentLabel,
        firmProfile: firmProfile ? {
          firmName: firmProfile.firmName,
          phone: firmProfile.phone || undefined,
          email: firmProfile.email || undefined,
        } : undefined,
      });

      if (!emailResult.success) {
        return res.status(500).json({ message: "Failed to send acknowledgement email", error: emailResult.error });
      }

      await logAuditEvent(userId, "acknowledgement_requested", {
        documentId,
        caseId: document.caseId,
        metadata: {
          clientEmail,
          caseTitle: caseData.title,
          documentType: document.type,
          documentLabel,
        },
        req,
      });

      res.json({ success: true, sentTo: clientEmail, documentLabel });
    } catch (error: any) {
      next(error);
    }
  });

  // Public: Get document for acknowledgement (no auth required)
  app.get("/api/documents/acknowledge/:token", async (req, res, next) => {
    try {
      const { token } = req.params;

      const document = await storage.getDocumentByAcknowledgeToken(token);
      if (!document) return res.status(404).json({ message: "This link is invalid or has expired." });

      const caseData = await storage.getCaseById(document.caseId);
      // Branding for the firm that owns this matter; none if it has no firm
      const firmProfile = await getFirmProfileForCase(caseData);

      res.json({
        documentId: document.id,
        content: document.content,
        documentType: document.type,
        documentLabel:
          document.type === "client_care_letter"
            ? "Client Care Letter"
            : document.type === "client_letter" || document.type === "summary"
              ? "Client Letter"
              : "Letter",
        caseTitle: caseData?.title || 'Your Matter',
        matterReference: caseData?.matterReference || null,
        acknowledgedAt: document.acknowledgedAt,
        acknowledgedByEmail: document.acknowledgedByEmail,
        firmProfile: firmProfile ? {
          firmName: firmProfile.firmName,
          logoUrl: firmProfile.logoUrl || null,
          phone: firmProfile.phone || null,
          email: firmProfile.email || null,
        } : null,
      });
    } catch (error: any) {
      next(error);
    }
  });

  // Public: Submit acknowledgement (no auth required)
  app.post("/api/documents/acknowledge/:token", async (req, res, next) => {
    try {
      const { token } = req.params;
      const clientEmail = req.body.email || '';
      const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim()
        || req.socket.remoteAddress
        || 'unknown';

      const document = await storage.getDocumentByAcknowledgeToken(token);
      if (!document) return res.status(404).json({ message: "This link is invalid or has expired." });

      if (document.acknowledgedAt) {
        return res.json({ alreadyAcknowledged: true, acknowledgedAt: document.acknowledgedAt });
      }

      const now = new Date();
      await storage.recordDocumentAcknowledgement(document.id, now, clientEmail, ip);

      const notifyUserId = document.createdBy;
      await storage.createAuditLog({
        eventType: "document_acknowledged",
        userId: notifyUserId,
        caseId: document.caseId,
        documentId: document.id,
        ipAddress: ip,
        metadata: {
          acknowledgedByEmail: clientEmail || null,
          documentType: document.type,
          documentLabel:
            document.type === "client_care_letter" ? "Client care letter" : "Document",
        },
        severity: "info",
      });

      try {
        const userClients = sseClients.get(notifyUserId);
        userClients?.forEach((client) => {
          client.write(
            `data: ${JSON.stringify({ type: "document_acknowledged" })}\n\n`,
          );
        });
      } catch (sseError) {
        console.warn("[ACKNOWLEDGE] SSE notify failed:", sseError);
      }

      res.json({ success: true, acknowledgedAt: now.toISOString() });
    } catch (error: any) {
      next(error);
    }
  });

  // ============================================
  // Action Items Routes
  // ============================================

  // Get action items for a case
  app.get("/api/cases/:id/action-items", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;
      
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }
      
      const items = await storage.getActionItemsByCase(caseId, userId);
      // Each obligation's meeting and the moment it was said, for filtering and "Hear it".
      const { withObligationSources } = await import("./services/meetingObligations");
      res.json(await withObligationSources(storage, caseId, items));
    } catch (error: any) {
      next(error);
    }
  });

  // Create action item for a case
  app.post("/api/cases/:id/action-items", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;
      const { description, assignee, dueDate, priority, transcriptId, sourceUtteranceIndex } = req.body;
      
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }
      
      // Get transcript for case if not provided
      let actualTranscriptId = transcriptId;
      if (!actualTranscriptId) {
        const transcript = await storage.getTranscriptByCase(caseId, userId);
        if (!transcript) {
          return res.status(400).json({ message: "No transcript found for this case" });
        }
        actualTranscriptId = transcript.id;
      }
      
      const item = await storage.createActionItem({
        caseId,
        transcriptId: actualTranscriptId,
        description,
        assignee: assignee || null,
        dueDate: dueDate ? new Date(dueDate) : undefined,
        priority: priority || "medium",
        sourceUtteranceIndex: sourceUtteranceIndex || undefined,
      });
      
      await logAuditEvent(userId, "action_item_created", {
        caseId,
        metadata: {
          actionItemId: item.id,
          description: item.description.substring(0, 100),
          assignee: item.assignee,
          priority: item.priority,
        },
        req,
      });
      
      res.json(item);
    } catch (error: any) {
      next(error);
    }
  });

  // Update action item (mark complete, etc.)
  app.patch("/api/action-items/:id", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { id } = req.params;
      const { completed, assignee, dueDate, priority, description, status } = req.body;
      
      // If trying to mark as complete, enforce approval-first policy
      // "AI-assisted, not AI-decided": items must be approved before completion
      if (completed === true) {
        const currentItem = await storage.getActionItem(id, userId);
        
        if (!currentItem) {
          return res.status(404).json({ message: "Action item not found or not authorized" });
        }
        
        if ((currentItem as any).status !== 'approved') {
          return res.status(400).json({ 
            message: "Action items must be approved before they can be marked as complete. This ensures solicitor oversight of all AI-generated content."
          });
        }
      }
      
      const updates: any = {};
      if (completed !== undefined) {
        updates.completed = completed;
        if (completed) {
          updates.completedAt = new Date();
          updates.completedBy = userId;
        } else {
          updates.completedAt = null;
          updates.completedBy = null;
        }
      }
      if (assignee !== undefined) updates.assignee = assignee;
      if (dueDate !== undefined) updates.dueDate = dueDate ? new Date(dueDate) : null;
      if (priority !== undefined) updates.priority = priority;
      if (description !== undefined) updates.description = description;
      
      // Handle status/approval changes
      if (status !== undefined) {
        updates.status = status;
        if (status === 'approved') {
          updates.approvedBy = userId;
          updates.approvedAt = new Date();
        } else if (status === 'draft') {
          updates.approvedBy = null;
          updates.approvedAt = null;
        }
      }
      
      const item = await storage.updateActionItem(id, updates, userId);
      if (!item) {
        return res.status(404).json({ message: "Action item not found or not authorized" });
      }
      
      // Log appropriate audit event based on what changed
      if (status === 'approved') {
        await logAuditEvent(userId, "action_item_approved", {
          caseId: item.caseId,
          metadata: {
            actionItemId: id,
            description: item.description?.substring(0, 100),
            originalDescription: (item as any).originalDescription?.substring(0, 100),
            wasEdited: item.description !== (item as any).originalDescription,
            assignee: item.assignee,
            dueDate: item.dueDate,
          },
          severity: "info",
          req,
        });
      } else {
        await logAuditEvent(userId, "action_item_updated", {
          caseId: item.caseId,
          metadata: {
            actionItemId: id,
            updates: Object.keys(updates),
            completed: item.completed,
          },
          req,
        });
      }
      
      res.json(item);
    } catch (error: any) {
      next(error);
    }
  });
  
  // Bulk approve all action items for a case
  app.post("/api/cases/:id/action-items/approve-all", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;
      
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }
      
      const items = await storage.getActionItemsByCase(caseId, userId);
      // Match frontend: approve anything not already approved (draft or legacy null/other)
      const pendingItems = items.filter(item => (item as any).status !== 'approved');
      
      const approvedAt = new Date();
      const approvedItems = [];
      for (const item of pendingItems) {
        const updated = await storage.updateActionItem(item.id, {
          status: 'approved',
          approvedBy: userId,
          approvedAt,
        }, userId);
        if (updated) {
          approvedItems.push(updated);
        }
      }
      
      await logAuditEvent(userId, "action_items_bulk_approved", {
        caseId,
        metadata: {
          approvedCount: approvedItems.length,
          totalItems: items.length,
        },
        severity: "info",
        req,
      });
      
      res.json({ success: true, approvedCount: approvedItems.length, items: approvedItems });
    } catch (error: any) {
      next(error);
    }
  });

  // Delete action item
  app.delete("/api/action-items/:id", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { id } = req.params;
      
      const deleted = await storage.deleteActionItem(id, userId);
      if (!deleted) {
        return res.status(404).json({ message: "Action item not found or not authorized" });
      }
      
      res.json({ success: true });
    } catch (error: any) {
      next(error);
    }
  });

  // Create manual action item (without transcript)
  app.post("/api/cases/:id/action-items/manual", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;
      const { description, assignee, dueDate, priority } = req.body;
      
      if (!description?.trim()) {
        return res.status(400).json({ message: "Description is required" });
      }
      
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }
      
      const item = await storage.createManualActionItem({
        caseId,
        description: description.trim(),
        assignee: assignee || null,
        dueDate: dueDate ? new Date(dueDate) : undefined,
        priority: priority || "medium",
        isManual: true,
      });
      
      await logAuditEvent(userId, "action_item_created_manual", {
        caseId,
        metadata: {
          actionItemId: item.id,
          description: item.description.substring(0, 100),
          assignee: item.assignee,
          priority: item.priority,
          isManual: true,
        },
        req,
      });
      
      res.json(item);
    } catch (error: any) {
      next(error);
    }
  });

  // Get pre-meeting briefing for a case
  app.get("/api/cases/:id/pre-meeting-briefing", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;
      
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }
      
      const briefing = await storage.getLatestPreMeetingBriefing(caseId, userId);
      res.json(briefing || null);
    } catch (error: any) {
      next(error);
    }
  });

  // Generate pre-meeting briefing for a case
  app.post("/api/cases/:id/pre-meeting-briefing", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;

      const {
        generateAndPersistPreMeetingBriefing,
      } = await import("./services/preMeetingBriefingService");

      const result = await generateAndPersistPreMeetingBriefing(caseId, userId);
      res.json({
        briefing: result.briefing,
        generationCost: result.generationCost,
      });
    } catch (error: any) {
      if (error?.name === "PreMeetingBriefingError") {
        return res.status(error.statusCode).json({ message: error.message });
      }
      next(error);
    }
  });

  const clientCareLetterSchema = z.object({
    firmName: z.string().min(1).max(200),
    firmAddress: z.string().max(500).optional(),
    firmPhone: z.string().max(50).optional(),
    firmEmail: z.string().max(200).optional(),
    sraNumber: z.string().max(50).optional(),
    feeEarnerName: z.string().min(1).max(200),
    costsEstimate: z.string().max(500).optional(),
  });

  app.post("/api/cases/:id/client-care-letter", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;

      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }
      // A care letter sets out terms of engagement with a client, so only a client matter has one.
      if (!isClientMatterKind(caseData.matterKind)) {
        return res.status(400).json({ message: "A client care letter is only produced on a client matter." });
      }

      const validatedBody = clientCareLetterSchema.parse(req.body);
      const { firmName, firmAddress, firmPhone, firmEmail, sraNumber, feeEarnerName, costsEstimate } = validatedBody;

      const { DocumentService } = await import("./services/documentService");
      const documentService = new DocumentService();
      const { PRACTICE_AREA_LABELS } = await import("@shared/schema");

      const practiceAreaLabel = caseData.practiceArea
        ? PRACTICE_AREA_LABELS[caseData.practiceArea as keyof typeof PRACTICE_AREA_LABELS] || caseData.practiceArea
        : "General";

      const result = await documentService.generateClientCareLetter({
        firmName,
        firmAddress,
        firmPhone,
        firmEmail,
        sraNumber,
        feeEarnerName,
        clientName: caseData.clientName,
        matterDescription: caseData.title,
        practiceArea: practiceAreaLabel,
        costsEstimate: costsEstimate || caseData.costsEstimate || undefined,
        matterReference: caseData.matterReference || undefined,
        paymentSafetyNotice: (await getFirmProfileForCase(caseData))?.paymentSafetyNotice,
      });

      const document = await storage.createDocument({
        caseId,
        type: "client_care_letter",
        content: result.content,
        version: 1,
        versionType: "system_generated",
        createdBy: userId,
      });

      await storage.updateCase(caseId, { clientCareLetterId: document.id }, userId);

      await logAuditEvent(userId, "document_generated", {
        caseId,
        documentId: document.id,
        req,
        metadata: {
          action: "generate_client_care_letter",
          practiceArea: caseData.practiceArea,
          generationCost: result.cost,
        },
      });

      res.json({
        document,
        generationCost: result.cost,
      });
    } catch (error: any) {
      if (error.name === "ZodError") {
        return res.status(400).json({ message: error.message });
      }
      next(error);
    }
  });

  // Get undertakings for a case
  app.get("/api/cases/:id/undertakings", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }
      const items = await storage.getUndertakingsByCase(caseId);
      res.json(items);
    } catch (error) {
      next(error);
    }
  });

  // Create/confirm an undertaking
  app.post("/api/cases/:id/undertakings", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }
      const bodySchema = z.object({
        wording: z.string().min(1, "Wording is required").max(5000),
        speaker: z.string().max(500).nullable().optional(),
        sourceQuote: z.string().max(5000).nullable().optional(),
        deadline: z.string().nullable().optional(),
        dateGiven: z.string().nullable().optional(),
        meetingSessionId: z.string().uuid().nullable().optional(),
      });
      const parsed = bodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Validation failed", errors: parsed.error.flatten().fieldErrors });
      }
      const { wording, speaker, sourceQuote, deadline, dateGiven, meetingSessionId } = parsed.data;
      const undertaking = await storage.createUndertaking({
        caseId,
        meetingSessionId: meetingSessionId || null,
        wording,
        speaker: speaker || null,
        sourceQuote: sourceQuote || null,
        deadline: deadline ? new Date(deadline) : undefined,
        status: "outstanding",
        confirmedBy: userId,
        confirmedAt: new Date(),
        dateGiven: dateGiven ? new Date(dateGiven) : new Date(),
      });

      await logAuditEvent(userId, "undertaking_confirmed", {
        caseId,
        metadata: { undertakingId: undertaking.id, wording: undertaking.wording },
        req,
      });

      res.json(undertaking);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/cases/:id/send-client-care-letter", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;

      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }

      if (!caseData.clientCareLetterId) {
        return res.status(400).json({ message: "No client care letter has been generated for this case" });
      }

      // Block delivery while litigation hold is active (same gate as share-link)
      if (caseData.litigationHold) {
        return res.status(403).json({
          message: "Client care letters cannot be shared while a litigation hold is active on this case",
        });
      }

      const sendSchema = z.object({
        recipientEmail: z.string().email(),
        recipientName: z.string().min(1).max(200).optional(),
      });
      const { recipientEmail, recipientName } = sendSchema.parse(req.body);

      const documents = await storage.getDocumentsByCase(caseId, userId);
      const careLetter = documents.find(d => d.id === caseData.clientCareLetterId && d.isActive !== false);
      if (!careLetter || careLetter.type !== "client_care_letter") {
        return res.status(404).json({ message: "Client care letter document not found" });
      }
      if (careLetter.status !== "approved") {
        return res.status(403).json({
          message: "The client care letter must be reviewed and adopted before it can be shared.",
        });
      }

      // Same delivery model as share-link: notification email carries a link only —
      // never the letter body, matter reference, or other privileged content (DPA 11.2).
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + 7);
      const sharedDocuments = ["client_care_letter"] as const;

      const shareLink = await storage.createShareLink({
        caseId,
        createdBy: userId,
        recipientEmail,
        recipientName: recipientName || caseData.clientName,
        isExternal: true,
        accessLevel: "view",
        expiresAt,
        clientConsent: true,
        smsProtection: false,
        sharedDocuments: [...sharedDocuments],
      });

      const firmProfile = await getFirmProfileForCase(caseData);
      const emailResult = await sendCaseEmail({
        to: recipientEmail,
        shareLinkId: shareLink.id,
        systemMessage:
          "You have been granted view access to a secure document. This link will expire in 7 days.",
        firmProfile: firmProfile
          ? {
              firmName: firmProfile.firmName,
              phone: firmProfile.phone || undefined,
              email: firmProfile.email || undefined,
              addressLine1: firmProfile.addressLine1 || undefined,
              addressLine2: firmProfile.addressLine2 || undefined,
              city: firmProfile.city || undefined,
              postcode: firmProfile.postcode || undefined,
              logoUrl: firmProfile.logoUrl || undefined,
            }
          : undefined,
      });

      await logAuditEvent(userId, "share_link_created", {
        caseId,
        documentId: caseData.clientCareLetterId ?? undefined,
        req,
        metadata: {
          action: "send_client_care_letter",
          delivery: "secure_share_link",
          recipientEmail,
          shareLinkId: shareLink.id,
          sharedDocuments: [...sharedDocuments],
          accessLevel: "view",
          success: emailResult.success,
          messageId: emailResult.messageId,
        },
      });

      if (!emailResult.success) {
        return res.status(500).json({ message: emailResult.error || "Failed to send secure link" });
      }

      await storage.createClientVersionTracking({
        documentId: careLetter.id,
        sentToClient: true,
        sentAt: new Date(),
        sentBy: userId,
        sentMethod: "email",
        amendmentReason: undefined,
        versionChangeWarned: false,
      });

      await storage.updateCase(caseId, { clientCareLetterSentAt: new Date() }, userId);
      res.json({
        success: true,
        messageId: emailResult.messageId,
        shareLinkId: shareLink.id,
      });
    } catch (error: any) {
      if (error.name === "ZodError") {
        return res.status(400).json({ message: error.message });
      }
      next(error);
    }
  });

  // Update an undertaking (edit wording, discharge, etc.)
  app.patch("/api/undertakings/:id", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const undertakingId = req.params.id;
      const existing = await storage.getUndertaking(undertakingId);
      if (!existing) {
        return res.status(404).json({ message: "Undertaking not found" });
      }
      const caseData = await storage.getCase(existing.caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }
      const patchSchema = z.object({
        wording: z.string().min(1).max(5000).optional(),
        deadline: z.string().nullable().optional(),
        status: z.enum(["outstanding", "discharged", "varied"]).optional(),
        dischargeNote: z.string().max(5000).optional(),
      });
      const parsed = patchSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Validation failed", errors: parsed.error.flatten().fieldErrors });
      }
      const { wording, deadline, status, dischargeNote } = parsed.data;
      const updates: Record<string, any> = {};
      if (wording !== undefined) updates.wording = wording;
      if (deadline !== undefined) updates.deadline = deadline ? new Date(deadline) : null;
      if (status !== undefined) {
        if (existing.status === "discharged" && status === "outstanding") {
          return res.status(400).json({ message: "Cannot reopen a discharged undertaking" });
        }
        updates.status = status;
        if (status === "discharged") {
          updates.dischargedAt = new Date();
          updates.dischargedBy = userId;
          if (dischargeNote) updates.dischargeNote = dischargeNote;
        }
      }
      const updated = await storage.updateUndertaking(undertakingId, updates);

      if (status === "discharged") {
        await logAuditEvent(userId, "undertaking_discharged", {
          caseId: existing.caseId,
          metadata: { undertakingId, wording: existing.wording, dischargeNote },
          req,
        });
      }

      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  // Get all outstanding undertakings (firm-wide admin view)
  // The fee earner's own outstanding undertakings, for the dashboard.
  // Undertakings LegalNote spotted in the fee earner's meetings that nobody has confirmed or
  // dismissed yet. Shown on the dashboard so none waits unseen on a matter page.
  app.get("/api/undertakings/to-confirm", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { undertakingsToConfirm } = await import("@shared/undertakingCandidates");
      const myCases = await storage.getCases(userId, false);
      const out: Array<{ caseId: string; caseTitle: string; clientName: string; wording: string; deadline: string | null; sourceQuote: string }> = [];
      for (const c of myCases) {
        const meta = (c.aiProcessingMetadata as any) || {};
        if (!Array.isArray(meta.undertakingCandidates) || meta.undertakingCandidates.length === 0) continue;
        const registered = await storage.getUndertakingsByCase(c.id);
        for (const u of undertakingsToConfirm(meta.undertakingCandidates, meta.dismissedUndertakingQuotes, registered.map((r) => r.sourceQuote))) {
          out.push({ caseId: c.id, caseTitle: c.title, clientName: c.clientName, wording: u.wording, deadline: u.deadline, sourceQuote: u.sourceQuote });
        }
      }
      res.json(out);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/undertakings/mine", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      res.json(await storage.getOutstandingUndertakingsForUser(userId));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/undertakings/outstanding", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const ADMIN_USER_ID = process.env.ADMIN_USER_ID || "48381245";
      const user = await storage.getUser(userId);
      if (userId !== ADMIN_USER_ID && user?.role !== "admin") {
        return res.status(403).json({ message: "Admin access required" });
      }
      const items = await storage.getAllOutstandingUndertakings();
      res.json(items);
    } catch (error) {
      next(error);
    }
  });

  // ---- Conflict Check (singular path per spec) ----
  app.get("/api/cases/:id/conflict-check", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) return res.status(403).json({ message: "Not authorized" });
      const records = await storage.getConflictChecksByCase(caseId);
      res.json(records);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/cases/:id/conflict-check", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) return res.status(403).json({ message: "Not authorized" });
      const parsed = insertConflictCheckSchema.safeParse({ ...req.body, caseId, performedBy: userId });
      if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });
      const record = await storage.createConflictCheck(parsed.data);
      await logAuditEvent(userId, "conflict_check_recorded", { caseId, metadata: { outcome: record.outcome }, req });
      res.status(201).json(record);
    } catch (error) {
      next(error);
    }
  });

  // ---- Conflict Checks (plural alias retained for backwards compatibility) ----
  app.get("/api/cases/:id/conflict-checks", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) return res.status(403).json({ message: "Not authorized" });
      const records = await storage.getConflictChecksByCase(caseId);
      res.json(records);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/cases/:id/conflict-checks", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) return res.status(403).json({ message: "Not authorized" });
      const parsed = insertConflictCheckSchema.safeParse({ ...req.body, caseId, performedBy: userId });
      if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });
      const record = await storage.createConflictCheck(parsed.data);
      await logAuditEvent(userId, "conflict_check_recorded", { caseId, metadata: { outcome: record.outcome }, req });
      res.status(201).json(record);
    } catch (error) {
      next(error);
    }
  });

  // ---- SRA Compliance Readiness ----
  app.get("/api/cases/:id/sra-readiness", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { isFeatureEnabledForUser } = await import("./services/featureAccessService");
      if (!(await isFeatureEnabledForUser(userId, "sraReadiness"))) {
        return res.status(404).json({ message: "Not found" });
      }
      const caseId = req.params.id;
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) return res.status(403).json({ message: "Not authorized" });
      if (!isClientMatterKind(caseData.matterKind)) {
        return res.status(404).json({ message: "Not found" });
      }

      const [
        client,
        consentLogs,
        amlDecisions,
        amlMonitoringNotes,
        conflictChecks,
        documents,
        obligations,
        undertakings,
        sessions,
        timeEntries,
      ] = await Promise.all([
        caseData.clientId ? storage.getClient(caseData.clientId) : Promise.resolve(undefined),
        storage.getConsentLogsByCase(caseId),
        storage.getAmlDecisionRecords(caseId),
        storage.getAmlMonitoringNotes(caseId),
        storage.getConflictChecksByCase(caseId),
        storage.getDocumentsByCase(caseId, userId),
        storage.getActionItemsByCase(caseId, userId),
        storage.getUndertakingsByCase(caseId),
        storage.getMeetingSessionsByCase(caseId),
        storage.getTimeEntriesByCase(caseId),
      ]);

      type ReadinessCriterion = {
        key: string;
        label: string;
        status: "green" | "amber" | "red";
        detail: string;
        sraRef: string;
        actionRoute: string | null;
        externalNote: string | null;
      };
      const criteria: ReadinessCriterion[] = [];
      const now = new Date();

      // 1. Client identity verification and AML (SRA Standard 4, MLR 2017)
      // Red: No AML risk level assigned to the client/matter record
      // Red: No AML monitoring notes or decisions recorded at all
      // Amber: AML monitoring notes recorded but no formal AML decision (trigger assessment)
      // Amber: High-risk matter with no EDD rationale recorded
      // Green: AML risk level assigned and monitoring on record
      // amlDecisions = AmlDecisionRecord[] (trigger event/concern decisions)
      // amlMonitoringNotes = AmlMonitoringNote[] (monitoring entries including EDD)
      const hasAmlDecision = amlDecisions && amlDecisions.length > 0;
      const hasAmlMonitoring = amlMonitoringNotes && amlMonitoringNotes.length > 0;
      const latestMonitoring = hasAmlMonitoring
        ? [...amlMonitoringNotes].sort((a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime())[0]
        : null;
      const clientTyped = client as ({ amlRiskLevel?: string | null } | undefined);
      const amlRiskAssigned = !!(clientTyped?.amlRiskLevel || caseData.riskLevel);
      const clientIsHighRisk = clientTyped?.amlRiskLevel === "high" || caseData.riskLevel === "high";
      const amlHasEddRationale = hasAmlMonitoring && amlMonitoringNotes.some((n) => n.eddDecision || n.eddReasoning);
      const latestRisk = latestMonitoring?.riskLevel ?? caseData.riskLevel ?? "standard";
      let amlStatus: "green" | "amber" | "red" = "green";
      let amlDetail = `AML monitoring on record. Risk level: ${latestRisk}.`;
      if (!amlRiskAssigned) {
        amlStatus = "red";
        amlDetail = "No AML risk level assigned to this matter or client. SRA AML compliance requires risk classification before acting.";
      } else if (!hasAmlMonitoring) {
        amlStatus = "red";
        amlDetail = "No AML monitoring records on file. Identity verification and source of funds must be documented before acting.";
      } else if (!hasAmlDecision && hasAmlMonitoring && amlMonitoringNotes.some(n => n.recordType === "inception")) {
        // Inception note present but no formal AML trigger decision — green if risk is assigned and inception recorded
        amlStatus = "green";
        amlDetail = `AML inception check recorded. Risk level: ${latestRisk}.`;
        if (clientIsHighRisk && !amlHasEddRationale) {
          amlStatus = "amber";
          amlDetail = "High-risk matter. Enhanced due diligence (EDD) rationale should be recorded in the monitoring notes.";
        }
      } else if (!hasAmlDecision && hasAmlMonitoring) {
        amlStatus = "amber";
        amlDetail = "AML monitoring notes recorded but no formal AML trigger decision found.";
      } else if (clientIsHighRisk && !amlHasEddRationale) {
        amlStatus = "amber";
        amlDetail = "High-risk matter. Enhanced due diligence (EDD) rationale should be recorded in the monitoring notes.";
      }
      criteria.push({
        key: "client_identity",
        label: "Client Identity and AML",
        status: amlStatus,
        detail: amlDetail,
        sraRef: "SRA AML Practice Note 2023, r.28 MLR 2017",
        actionRoute: `/cases/${caseId}?tab=compliance`,
        externalNote: "Identity verification documents held externally are not reflected here.",
      });

      // 2. Conflict of interest check (SRA Code 6.1)
      // Red: No conflict check recorded
      // Amber: Conflict identified and managed (requires ongoing review)
      const hasConflictCheck = conflictChecks && conflictChecks.length > 0;
      const latestConflict = hasConflictCheck
        ? [...conflictChecks].sort((a, b) => new Date(b.datePerformed ?? 0).getTime() - new Date(a.datePerformed ?? 0).getTime())[0]
        : null;
      criteria.push({
        key: "conflict_check",
        label: "Conflict of Interest Check",
        status: !hasConflictCheck ? "red" : latestConflict?.outcome === "conflict_managed" ? "amber" : "green",
        detail: !hasConflictCheck
          ? "No conflict check recorded. SRA Code requires a check before acting."
          : latestConflict?.outcome === "conflict_managed"
          ? "Conflict identified and managed. Management measures should be reviewed."
          : "Conflict check recorded: no conflict identified.",
        sraRef: "SRA Code of Conduct 2019, para 6.1-6.2",
        actionRoute: null,
        externalNote: "Conflicts held in a separate firm register are not reflected here.",
      });

      // 3a. Client care letter - independent Red/Amber/Green criterion
      // Red: No client care letter recorded
      // Amber: Care letter recorded but not yet acknowledged by client
      // Green: Care letter recorded and acknowledged
      const careLetterDoc = documents && documents.find((d) => d.type === "client_care_letter" && d.isActive);
      const careLetterAcknowledged = !!careLetterDoc?.acknowledgedAt;
      let careLetterStatus: "green" | "amber" | "red" = !careLetterDoc ? "red"
        : !careLetterAcknowledged ? "amber"
        : "green";
      const careLetterDetail = !careLetterDoc
        ? "No client care letter recorded in LegalNote. A care letter is required before substantive work."
        : !careLetterAcknowledged
        ? `Client care letter issued on ${careLetterDoc.createdAt ? new Date(careLetterDoc.createdAt as string).toLocaleDateString("en-GB") : "unknown date"} but not yet acknowledged by client.`
        : `Client care letter issued and acknowledged by client.`;
      criteria.push({
        key: "client_care_letter",
        label: "Client Care Letter",
        status: careLetterStatus,
        detail: careLetterDetail,
        sraRef: "SRA Code of Conduct 2019, para 8.6; SRA Transparency Rules",
        actionRoute: `/cases/${caseId}?tab=documents`,
        externalNote: "Letters held in paper or external DMS are not reflected here.",
      });

      // 3b. Consent for recording - independent Red/Amber/Green criterion
      // Red: No consent records at all
      // Red: Any consent log records a declined consent (regardless of other logs)
      // Amber: Consent has been withdrawn for at least one session
      // Green: Consent given and not withdrawn, with no declined records
      const givenConsent = consentLogs && consentLogs.some((c) => c.consentGiven === true && !c.consentWithdrawn);
      const declinedConsent = consentLogs && consentLogs.some((c) => c.consentGiven === false);
      const withdrawnConsent = consentLogs && consentLogs.some((c) => c.consentWithdrawn === true);
      let consentStatus: "green" | "amber" | "red" = "green";
      let consentDetail = "Consent recorded and confirmed for this matter.";
      if (!consentLogs || consentLogs.length === 0) {
        consentStatus = "red";
        consentDetail = "No consent records found for this matter. Consent must be recorded before any session recording.";
      } else if (declinedConsent) {
        // Any declined consent record is Red — regardless of whether other sessions have consent
        consentStatus = "red";
        consentDetail = "Consent was declined for at least one session. Recording must not proceed without documented lawful basis.";
      } else if (withdrawnConsent) {
        consentStatus = "amber";
        consentDetail = "Consent has been withdrawn for at least one session. Recordings after withdrawal should not be retained.";
      } else if (givenConsent) {
        // Amber if consent is verbal/attested only AND no care letter has been acknowledged
        // (no documentary evidence of client acknowledgement in that case)
        const allVerbalAttested = consentLogs!.filter(c => c.consentGiven === true && !c.consentWithdrawn)
          .every(c => c.consentModality === "verbal_attested");
        if (allVerbalAttested && !careLetterAcknowledged) {
          consentStatus = "amber";
          consentDetail = "Consent recorded verbally (attested) but no client acknowledgement document is on file. Consider obtaining written or electronically confirmed consent to strengthen the record.";
        } else {
          consentStatus = "green";
        }
      }
      criteria.push({
        key: "client_consent",
        label: "Consent for Recording",
        status: consentStatus,
        detail: consentDetail,
        sraRef: "GDPR Art. 6 / Art. 9; SRA Code of Conduct 2019, para 8.6",
        actionRoute: `/cases/${caseId}?tab=consent`,
        externalNote: null,
      });

      // 4. Matter record and attendance notes (SRA Code 8.7)
      // Red: Sessions exist but NO session has an attendance note
      // Amber: Sessions exist but only some have an attendance note; or no sessions at all
      // Green: All sessions have an associated attendance note
      const hasSessionNotes = sessions && sessions.length > 0;
      const sessionsWithAttendanceNotes = sessions
        ? sessions.filter((s) => documents && documents.some(
            (d) => d.isActive && d.type === "attendance_note" && d.meetingSessionId === s.id
          )).length
        : 0;
      let attendanceStatus: "green" | "amber" | "red" = "green";
      let attendanceDetail = `${sessions?.length ?? 0} session(s), each with an attendance note on file.`;
      if (!hasSessionNotes) {
        attendanceStatus = "amber";
        attendanceDetail = "No session records on file. Attendance notes should be created for all client contact.";
      } else if (sessionsWithAttendanceNotes === 0) {
        attendanceStatus = "red";
        attendanceDetail = `${sessions?.length ?? 0} session(s) recorded but no attendance notes found for any session.`;
      } else if (sessionsWithAttendanceNotes < (sessions?.length ?? 0)) {
        attendanceStatus = "amber";
        attendanceDetail = `${sessionsWithAttendanceNotes} of ${sessions?.length} session(s) have an attendance note on file.`;
      }
      criteria.push({
        key: "matter_record",
        label: "Matter Record (Attendance Notes)",
        status: attendanceStatus,
        detail: attendanceDetail,
        sraRef: "SRA Code of Conduct 2019, para 8.7",
        actionRoute: `/cases/${caseId}?tab=attendance`,
        externalNote: "Paper attendance notes or telephone records held externally are not reflected here.",
      });

      // 5. Open obligations (SRA Code 8.7)
      // Green: No open/overdue obligations
      // Green: Open obligations that are not overdue (future-dated or undated)
      // Amber: Any obligations past their due date
      const openObligations = (obligations || []).filter(
        (o) => o.status !== "completed" && o.status !== "done" && o.status !== "rejected"
      );
      const overdueObligations = openObligations.filter(
        (o) => o.dueDate && new Date(o.dueDate as string) < now
      );
      criteria.push({
        key: "obligations",
        label: "Open Obligations",
        status: overdueObligations.length > 0 ? "amber" : "green",
        detail: overdueObligations.length > 0
          ? `${overdueObligations.length} obligation(s) past due date. Prompt attention required.`
          : openObligations.length === 0
          ? "All obligations complete or closed."
          : `${openObligations.length} open obligation(s), none currently overdue.`,
        sraRef: "SRA Code of Conduct 2019, para 8.7",
        actionRoute: `/cases/${caseId}?tab=obligations`,
        externalNote: null,
      });

      // 6. Undertakings (SRA Code 1.3, Law Society Undertakings Practice Note)
      // Green: No outstanding undertakings, or all recently given (under 30 days)
      // Amber: Any undertaking outstanding for more than 30 days (requires review)
      const openUndertakings = (undertakings || []).filter((u) => u.status === "outstanding");
      const longStandingUndertakings = openUndertakings.filter((u) => {
        if (!u.dateGiven) return false;
        return (now.getTime() - new Date(u.dateGiven as string).getTime()) > 30 * 24 * 60 * 60 * 1000;
      });
      criteria.push({
        key: "undertakings",
        label: "Undertakings",
        status: longStandingUndertakings.length > 0 ? "amber" : "green",
        detail: longStandingUndertakings.length > 0
          ? `${longStandingUndertakings.length} undertaking(s) outstanding for over 30 days. Prompt discharge required.`
          : openUndertakings.length > 0
          ? `${openUndertakings.length} undertaking(s) outstanding (all given within the last 30 days).`
          : "No outstanding undertakings.",
        sraRef: "SRA Code of Conduct 2019, para 1.3; Law Society Undertakings Practice Note",
        actionRoute: `/cases/${caseId}?tab=undertakings`,
        externalNote: null,
      });

      // 7. Time recording (SRA Transparency Rules)
      // Amber: No time entries recorded where sessions exist
      const hasTimeEntries = timeEntries && timeEntries.length > 0;
      criteria.push({
        key: "time_recording",
        label: "Time Recording",
        status: hasSessionNotes && !hasTimeEntries ? "amber" : "green",
        detail: !hasTimeEntries && hasSessionNotes
          ? "Sessions recorded but no time entries found. Time recording is expected for billing transparency."
          : !hasTimeEntries
          ? "No time entries recorded for this matter."
          : `${timeEntries.length} time entr${timeEntries.length === 1 ? "y" : "ies"} recorded.`,
        sraRef: "SRA Transparency Rules 2018; SRA Code of Conduct 2019, para 8.7",
        actionRoute: `/cases/${caseId}?tab=time`,
        externalNote: "Time entries held in external billing systems are not reflected here.",
      });

      // Overall status and outstanding count
      const hasRed = criteria.some((c) => c.status === "red");
      const hasAmber = criteria.some((c) => c.status === "amber");
      const overall: "green" | "amber" | "red" = hasRed ? "red" : hasAmber ? "amber" : "green";
      const outstandingCount = criteria.filter((c) => c.status !== "green").length;

      res.json({
        overall,
        outstandingCount,
        criteria,
        disclaimer: "This readiness check is based solely on records held in LegalNote for this matter. Records held in external systems, paper files, or other practice management systems are not reflected. This check does not constitute legal advice and is not a substitute for professional regulatory review.",
      });
    } catch (error) {
      next(error);
    }
  });

  // ---- SRA Matter Report Preview (section counts for modal) ----
  app.get("/api/cases/:id/sra-report/preview", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { isFeatureEnabledForUser } = await import("./services/featureAccessService");
      if (!(await isFeatureEnabledForUser(userId, "sraReadiness"))) {
        return res.status(404).json({ message: "Not found" });
      }
      const caseId = req.params.id;
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) return res.status(403).json({ message: "Not authorized" });
      if (!isClientMatterKind(caseData.matterKind)) {
        return res.status(404).json({ message: "Not found" });
      }
      const reportData = await assembleSraReportData(caseId, userId);
      const preview = buildSraReportPreview(reportData);
      await logPersonnelMatterAccess({
        userId,
        caseId,
        resource: "export",
        req,
        metadata: { exportType: "sra_report_preview" },
      });
      res.json({
        ...preview,
        disclaimer: "This report is a complete extract of records held in LegalNote for this matter. Records held in external systems, paper files, or other practice management systems are not included. Compile only for the purpose of SRA regulatory review or file audit.",
      });
    } catch (error) {
      next(error);
    }
  });

  // ---- SRA Matter Report (compile PDF) ----
  app.post("/api/cases/:id/sra-report", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { isFeatureEnabledForUser } = await import("./services/featureAccessService");
      if (!(await isFeatureEnabledForUser(userId, "sraReadiness"))) {
        return res.status(404).json({ message: "Not found" });
      }
      const caseId = req.params.id;
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) return res.status(403).json({ message: "Not authorized" });
      if (!isClientMatterKind(caseData.matterKind)) {
        return res.status(404).json({ message: "Not found" });
      }

      const reportData = await assembleSraReportData(caseId, userId);
      const pdfBytes = compileSraReportPdf(reportData);

      await logAuditEvent(userId, "sra_report_compiled", {
        caseId,
        metadata: { reportTitle: `SRA Matter Report - ${caseData.title}` },
        req,
        severity: "critical",
      });
      await logPersonnelMatterAccess({
        userId,
        caseId,
        resource: "export",
        req,
        metadata: { exportType: "sra_report_pdf" },
      });

      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="SRA-Matter-Report-${caseId}.pdf"`
      );
      res.end(pdfBytes);
    } catch (error) {
      next(error);
    }
  });

  // Supervision sign-offs
  app.get("/api/cases/:id/supervision-signoffs", isAuthenticated, requireFeatureVisible("supervision"), async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;
      const ADMIN_USER_ID = process.env.ADMIN_USER_ID || "48381245";
      const isAdminUser = userId === ADMIN_USER_ID;
      const user = await storage.getUser(userId);
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData && !isAdminUser && !['partner', 'colp', 'admin'].includes(user?.role || '')) {
        return res.status(403).json({ message: "Not authorised" });
      }
      const signoffs = await storage.getSupervisionSignoffsByCase(caseId);
      res.json(signoffs);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/cases/:id/supervision-signoffs", isAuthenticated, requireFeatureVisible("supervision"), async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;
      const ADMIN_USER_ID = process.env.ADMIN_USER_ID || "48381245";
      const isAdminUser = userId === ADMIN_USER_ID;
      const user = await storage.getUser(userId);

      const allowedRoles = ['supervisor', 'partner', 'colp', 'admin'];
      if (!isAdminUser && !allowedRoles.includes(user?.role || '')) {
        return res.status(403).json({ message: "Supervision sign-off requires supervisor, partner, or COLP role" });
      }

      const caseRecord = await storage.getCase(caseId, userId);
      if (!caseRecord && !isAdminUser) {
        return res.status(404).json({ message: "Case not found" });
      }

      const { signoffDate, reviewNotes } = req.body;
      if (!reviewNotes || !reviewNotes.trim()) {
        return res.status(400).json({ message: "Review notes are required" });
      }

      const supervisorName = [user?.firstName, user?.lastName].filter(Boolean).join(' ') || user?.email || userId;
      const supervisorRole = user?.role || 'supervisor';

      const signoff = await storage.createSupervisionSignoff({
        caseId,
        supervisorUserId: userId,
        supervisorName,
        supervisorRole,
        signoffDate: signoffDate ? new Date(signoffDate) : new Date(),
        reviewNotes: reviewNotes.trim(),
      });

      await logAuditEvent(userId, "supervision_signoff_recorded", {
        caseId,
        metadata: { signoffId: signoff.id, supervisorName, supervisorRole },
        req,
      });

      res.status(201).json(signoff);
    } catch (error) {
      next(error);
    }
  });

  // Firm compliance overview — DISABLED pending firm-scoped isolation fix
  app.get("/api/firm/compliance-overview", isAuthenticated, async (_req, res) => {
    res.status(503).json({ message: "This endpoint is temporarily disabled" });
  });

  // Extract action items from transcript using AI
  app.post("/api/cases/:id/extract-action-items", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;
      
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) {
        return res.status(403).json({ message: "Not authorized" });
      }
      
      // A named meeting's transcript, or the latest one. The meeting must be on this matter.
      const sessionId = typeof req.body?.sessionId === "string" ? req.body.sessionId : null;
      let transcript;
      if (sessionId) {
        const session = await storage.getMeetingSession(sessionId);
        if (!session || session.caseId !== caseId) {
          return res.status(404).json({ message: "Meeting not found on this matter" });
        }
        transcript = await storage.getTranscriptBySession(sessionId);
      } else {
        transcript = await storage.getTranscriptByCase(caseId, userId);
      }
      if (!transcript || transcript.caseId !== caseId) {
        return res.status(400).json({ message: "No transcript found for this meeting" });
      }

      // Idempotency: each meeting is extracted once.
      const existingItems = await storage.getActionItemsByCase(caseId, userId);
      const { meetingHasObligations } = await import("./services/meetingObligations");
      if (await meetingHasObligations(storage, existingItems, transcript)) {
        return res.json({ items: existingItems, extractionCost: 0, skipped: true });
      }
      
      // Import document service dynamically
      const { DocumentService } = await import("./services/documentService");
      const documentService = new DocumentService();
      
      const feeEarner = await storage.getUser(userId);
      const { noteRoleTitle } = await import("@shared/professionalIdentity");
      const matterKind = String(caseData.matterKind || "client");
      const metadata = {
        title: caseData.title,
        clientName: caseData.clientName,
        matterReference: caseData.matterReference || undefined,
        recordingDate: new Date().toISOString().split('T')[0],
        // Spoken deadlines are worked out from when the meeting was transcribed, not today.
        recordingDateIso: new Date(transcript.createdAt).toISOString().split('T')[0],
        feeEarnerTitle: feeEarner ? noteRoleTitle(feeEarner) ?? undefined : undefined,
        feeEarnerName: [feeEarner?.firstName, feeEarner?.lastName].filter(Boolean).join(" ").trim() || undefined,
      };
      
      const result = await documentService.extractActionItems(transcript.content, metadata, {
        internalMeeting: matterKind === "internal" || matterKind === "firm",
        utterances: Array.isArray(transcript.utterances) ? (transcript.utterances as any[]) : undefined,
      });
      
      // Store extracted action items with originalDescription for audit trail
      const createdItems = [];
      for (const item of result.items) {
        const created = await storage.createActionItem({
          caseId,
          transcriptId: transcript.id,
          description: item.description,
          originalDescription: item.description, // Preserve AI-generated text for audit
          assignee: item.assignee || null,
          dueDate: item.dueDate ? new Date(item.dueDate) : undefined,
          priority: item.priority || "medium",
          status: 'draft', // All AI-extracted items start as draft
          sourceUtteranceIndex: item.sourceUtteranceIndex ?? undefined,
        });
        createdItems.push(created);
      }
      
      await logAuditEvent(userId, "action_items_extracted", {
        caseId,
        metadata: {
          itemCount: createdItems.length,
          transcriptId: transcript.id,
          meetingSessionId: transcript.meetingSessionId ?? null,
          cost: result.cost,
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
        },
        req,
      });
      
      res.json({
        items: createdItems,
        extractionCost: result.cost,
      });
    } catch (error: any) {
      next(error);
    }
  });

  // Protected Object storage route
  app.get("/objects/:objectPath(*)", isAuthenticated, async (req: any, res, next) => {
    const objectStorageService = new ObjectStorageService();
    try {
      const userId = req.user.claims.sub;
      const objectPath = `/objects/${req.params.objectPath}`;
      
      // SECURITY: Verify ownership using centralized storage method
      const objectInfo = await storage.findObjectByPath(objectPath, userId);
      
      // Authorization: User must own the object
      // CRITICAL: If object is unknown (null) OR not owned, deny access
      // This prevents access to legacy paths, unknown object types, and unowned objects
      if (!objectInfo) {
        // Object not found in any table - deny access
        return res.sendStatus(403);
      }
      
      if (!objectInfo.owned) {
        // Object exists but user doesn't own it - deny access
        return res.sendStatus(403);
      }
      
      // Type-specific processing (currently only audio)
      if (objectInfo.type === 'audio') {
        const audioRecording = await storage.getAudioRecording(objectInfo.objectId);
        
        if (!audioRecording) {
          return res.sendStatus(404);
        }
        
        // GDPR Compliance: Check expiration and delete if expired
        if (new Date() > audioRecording.expiresAt && !audioRecording.deletedAt) {
          if (audioRecording.filePath) {
            try {
              await deleteCaseAudioRecording({
                caseId: audioRecording.caseId,
                audioRecordingId: audioRecording.id,
                filePath: objectPath,
                trigger: "lazy_objects",
                userId,
                expiresAt: audioRecording.expiresAt,
                req,
              });
              await storage.updateAudioRecording(audioRecording.id, { deletedAt: new Date() });

              await logAuditEvent(userId, "audio_deleted", {
                caseId: audioRecording.caseId,
                audioRecordingId: audioRecording.id,
                metadata: {
                  reason: "24hr_retention_policy_expiration",
                  filePath: objectPath,
                  expiresAt: audioRecording.expiresAt.toISOString(),
                  deletedAt: new Date().toISOString(),
                },
                severity: "warning",
                req,
              });
              return res.status(410).json({ message: "Audio recording has expired (7-day retention policy)" });
            } catch (deleteError) {
              if (deleteError instanceof LitigationHoldDeletionBlockedError) {
                // Hold active — fall through to serve the file
              } else {
                console.error("Failed to delete expired audio:", deleteError);
                return res.status(410).json({ message: "Audio recording has expired (7-day retention policy)" });
              }
            }
          } else {
            return res.status(410).json({ message: "Audio recording has expired (7-day retention policy)" });
          }
        }
      }
      
      // Fetch and stream the object (ownership already verified)
      const objectFile = await objectStorageService.getObjectEntityFile(objectPath);
      objectStorageService.downloadObject(objectFile, res);
    } catch (error) {
      if (error instanceof ObjectNotFoundError) {
        return res.sendStatus(404);
      }
      next(error);
    }
  });

  // Audit trail API endpoints
  app.post("/api/audit/log", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { eventType, caseId, documentId, transcriptId, audioRecordingId, metadata, severity } = req.body;

      if (!eventType) {
        return res.status(400).json({ message: "eventType is required" });
      }

      await logAuditEvent(userId, eventType, {
        caseId,
        documentId,
        transcriptId,
        audioRecordingId,
        metadata,
        severity,
        req,
      });

      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/audit/logs", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { caseId, documentId, eventType, startDate, endDate, limit } = req.query;

      const filters: any = {};
      if (caseId) filters.caseId = caseId as string;
      if (documentId) filters.documentId = documentId as string;
      if (eventType) filters.eventType = eventType as string;
      if (startDate) filters.startDate = new Date(startDate as string);
      if (endDate) filters.endDate = new Date(endDate as string);
      if (limit) filters.limit = parseInt(limit as string, 10);

      filters.userId = userId;
      const logs = await storage.getAuditLogs(filters);

      await logAuditEvent(userId, "case_viewed", {
        metadata: { action: "audit_logs_queried", filters },
        req,
      });

      res.json(logs);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/audit/case/:caseId", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { caseId } = req.params;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : undefined;

      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) return res.status(404).json({ message: "Case not found" });

      const logs = await storage.getAuditLogsByCase(caseId, limit);

      await logAuditEvent(userId, "case_viewed", {
        caseId,
        metadata: { action: "case_audit_history_viewed" },
        req,
      });

      res.json(logs);
    } catch (error) {
      next(error);
    }
  });

  // Signed audit PDF export — DISABLED pending ownership/firm scoping fix
  app.post("/api/audit/export/signed-pdf", isAuthenticated, async (_req, res) => {
    res.status(503).json({ message: "This endpoint is temporarily disabled" });
  });

  // Admin middleware
  const isAdmin = (req: any, res: Response, next: NextFunction) => {
    const userId = req.user?.claims?.sub;
    const ADMIN_USER_ID = process.env.ADMIN_USER_ID || "48381245";
    
    if (userId !== ADMIN_USER_ID) {
      return res.status(403).json({ message: "Admin access required" });
    }
    next();
  };

  /**
   * Firm admin or managing partner of their own firm (or the platform admin) may edit
   * that firm's letterhead, logo and payment-fraud notice. Sets req.firmProfileFirmId,
   * the only firm the write may touch - it is never taken from the request body.
   */
  const canManageFirmProfile = async (req: any, res: Response, next: NextFunction) => {
    try {
      const userId = req.user?.claims?.sub;
      if (!userId) {
        return res.status(401).json({ message: "Not authenticated" });
      }
      // Same resolution as GET /api/firm: own firm, else claim a provisioned evaluation firm,
      // else a personal firm shell (whose creator is its firm admin).
      const firm = await storage.ensureUserHasFirm(userId);
      const user = await storage.getUser(userId);
      if (!user || user.firmId !== firm.id) {
        return res.status(400).json({ message: "No firm associated with your account" });
      }
      const ADMIN_USER_ID = process.env.ADMIN_USER_ID || "48381245";
      const allowed =
        userId === ADMIN_USER_ID ||
        (user.regulatoryDesignations ?? []).includes("is_firm_admin") ||
        user.primaryRole === "managing_partner";
      if (!allowed) {
        return res.status(403).json({ message: "Only your firm administrator or managing partner can update firm details" });
      }
      req.firmProfileFirmId = firm.id;
      next();
    } catch (err) {
      next(err);
    }
  };

  // Update user role (admin only)
  app.patch("/api/admin/users/:id/role", isAuthenticated, isAdmin, async (req: any, res, next) => {
    try {
      const { id } = req.params;
      const { role } = req.body;
      const validRoles = ['solicitor', 'supervisor', 'partner', 'colp', 'admin'];
      if (!validRoles.includes(role)) {
        return res.status(400).json({ message: `Invalid role. Must be one of: ${validRoles.join(', ')}` });
      }
      const updated = await storage.updateUserRole(id, role);
      if (!updated) return res.status(404).json({ message: "User not found" });
      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  // Force-update a user's locked display name (admin only)
  app.patch("/api/admin/users/:id/display-name", isAuthenticated, isAdmin, async (req: any, res, next) => {
    try {
      const nameSchema = z.object({
        firstName: z.string().min(1).max(100).transform((s) => s.trim()),
        lastName: z.string().min(1).max(100).transform((s) => s.trim()),
      });
      const { firstName, lastName } = nameSchema.parse(req.body);
      const user = await storage.confirmUserDisplayName(
        req.params.id,
        { firstName, lastName },
        { force: true },
      );
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      res.json(user);
    } catch (error: any) {
      next(error);
    }
  });

  // Admin statistics endpoints
  // How often, and why, the bot couldn't get in. Decides whether a signed-in bot is worthwhile.
  app.get("/api/admin/bot-join-failures", isAuthenticated, isAdmin, async (_req: any, res, next) => {
    try {
      const logs = await storage.getAuditLogs({ eventType: "bot_join_failed", limit: 1000 });
      const counts = new Map<string, number>();
      for (const log of logs) {
        const meta = (log.metadata ?? {}) as Record<string, unknown>;
        const key = JSON.stringify({
          reason: meta.reason ?? "unknown",
          platform: meta.platform ?? null,
          hostDomain: meta.hostDomain ?? null,
          firmId: meta.firmId ?? null,
        });
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      res.json({
        total: logs.length,
        groups: Array.from(counts, ([key, count]) => ({ ...JSON.parse(key), count })).sort(
          (a, b) => b.count - a.count,
        ),
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/admin/statistics", isAuthenticated, isAdmin, async (req: any, res, next) => {
    try {
      const stats = await storage.getAdminStatistics();
      res.json(stats);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/admin/users", isAuthenticated, isAdmin, async (req: any, res, next) => {
    try {
      const ADMIN_USER_ID = process.env.ADMIN_USER_ID || "48381245";
      const userStats = await storage.getUserStatistics();
      const enriched = userStats.map(u => ({
        ...u,
        isAdmin: u.userId === ADMIN_USER_ID,
      }));
      res.json(enriched);
    } catch (error) {
      next(error);
    }
  });

  // Mint signed DPA acceptance links (admin only — signing key never leaves the server)
  app.post("/api/admin/dpa/mint", isAuthenticated, isAdmin, async (req: any, res, next) => {
    try {
      const schema = z.object({
        evaluationPeriodDays: z.coerce.number().int().min(1).max(3650),
        feeEarnerCount: z.coerce.number().int().min(1).max(100000),
        validForDays: z.coerce.number().int().min(1).max(365),
        ref: z
          .string()
          .max(100)
          .optional()
          .transform((s) => (s?.trim() ? s.trim() : undefined)),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: "Invalid mint request",
          errors: parsed.error.flatten().fieldErrors,
        });
      }

      const { evaluationPeriodDays, feeEarnerCount, validForDays, ref } = parsed.data;
      const expiresAtUnix = Math.floor(Date.now() / 1000) + validForDays * 24 * 60 * 60;
      const expiresAt = new Date(expiresAtUnix * 1000);

      const { buildSignedKeyTermsQuery } = await import("./services/keyTermsSign");
      const query = buildSignedKeyTermsQuery(
        { evaluationPeriodDays, feeEarnerCount, expiresAtUnix },
        ref ? { ref } : undefined,
      );
      const baseUrl = getCanonicalBaseUrl(req);
      const url = `${baseUrl}/dpa?${query}`;

      res.json({
        url,
        evaluationPeriodDays,
        feeEarnerCount,
        ktExp: expiresAtUnix,
        validForDays,
        expiresAt: expiresAt.toISOString(),
        expiresAtDisplay: expiresAt.toUTCString(),
        ref: ref ?? null,
      });
    } catch (error) {
      next(error);
    }
  });

  // Mint a signed link and email it from LegalNote support (admin only)
  app.post("/api/admin/dpa/send-invite", isAuthenticated, isAdmin, async (req: any, res, next) => {
    try {
      const schema = z.object({
        recipientEmail: z.string().email().max(255),
        firmName: z
          .string()
          .max(300)
          .optional()
          .transform((s) => (s?.trim() ? s.trim() : undefined)),
        signerName: z
          .string()
          .max(200)
          .optional()
          .transform((s) => (s?.trim() ? s.trim() : undefined)),
        evaluationPeriodDays: z.coerce.number().int().min(1).max(3650),
        feeEarnerCount: z.coerce.number().int().min(1).max(100000),
        validForDays: z.coerce.number().int().min(1).max(365),
        ref: z
          .string()
          .max(100)
          .optional()
          .transform((s) => (s?.trim() ? s.trim() : undefined)),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: "Invalid send-invite request",
          errors: parsed.error.flatten().fieldErrors,
        });
      }

      const { evaluationPeriodDays, feeEarnerCount, validForDays, ref, recipientEmail, firmName, signerName } =
        parsed.data;
      const expiresAtUnix = Math.floor(Date.now() / 1000) + validForDays * 24 * 60 * 60;
      const expiresAt = new Date(expiresAtUnix * 1000);

      const { buildSignedKeyTermsQuery } = await import("./services/keyTermsSign");
      const query = buildSignedKeyTermsQuery(
        { evaluationPeriodDays, feeEarnerCount, expiresAtUnix },
        ref ? { ref } : undefined,
      );
      const baseUrl = getCanonicalBaseUrl(req);
      const url = `${baseUrl}/dpa?${query}`;

      const emailResult = await sendDpaAcceptanceInviteEmail({
        to: recipientEmail,
        acceptanceUrl: url,
        evaluationPeriodDays,
        feeEarnerCount,
        expiresAt,
        firmName,
        signerName,
      });

      if (!emailResult.success) {
        return res.status(502).json({
          message: emailResult.error || "Failed to send invitation email",
          url,
        });
      }

      await storage.createAuditLog({
        eventType: "dpa_acceptance_invite_sent",
        userId: req.user.claims.sub,
        severity: "info",
        metadata: {
          recipientEmail,
          firmName: firmName ?? null,
          signerName: signerName ?? null,
          evaluationPeriodDays,
          feeEarnerCount,
          validForDays,
          ref: ref ?? null,
          expiresAt: expiresAt.toISOString(),
          messageId: emailResult.messageId,
        },
      }).catch(() => {});

      res.json({
        success: true,
        message: `Invitation sent to ${recipientEmail}`,
        url,
        evaluationPeriodDays,
        feeEarnerCount,
        ktExp: expiresAtUnix,
        validForDays,
        expiresAt: expiresAt.toISOString(),
        expiresAtDisplay: expiresAt.toUTCString(),
        ref: ref ?? null,
        messageId: emailResult.messageId,
      });
    } catch (error) {
      next(error);
    }
  });

  // List all DPA / evaluation acceptances (admin only)
  app.get("/api/admin/dpa/acceptances", isAuthenticated, isAdmin, async (_req, res, next) => {
    try {
      const { legalAgreementAcceptances } = await import("@shared/schema");
      const { desc } = await import("drizzle-orm");
      const rows = await db
        .select({
          id: legalAgreementAcceptances.id,
          status: legalAgreementAcceptances.status,
          firmName: legalAgreementAcceptances.firmName,
          signerName: legalAgreementAcceptances.signerName,
          signerTitle: legalAgreementAcceptances.signerTitle,
          email: legalAgreementAcceptances.email,
          sraNumber: legalAgreementAcceptances.sraNumber,
          ref: legalAgreementAcceptances.ref,
          evaluationPeriodDays: legalAgreementAcceptances.evaluationPeriodDays,
          feeEarnerCount: legalAgreementAcceptances.feeEarnerCount,
          acceptedAt: legalAgreementAcceptances.acceptedAt,
          createdAt: legalAgreementAcceptances.createdAt,
          verifyToken: legalAgreementAcceptances.verifyToken,
        })
        .from(legalAgreementAcceptances)
        .orderBy(desc(legalAgreementAcceptances.createdAt));

      // verifyToken is returned only so the admin UI can build tokenised certificate
      // links; the page must not display the raw token.
      res.json(rows);
    } catch (error) {
      next(error);
    }
  });

  // Provision an evaluation firm reserved for a lead email (platform admin only)
  app.post("/api/admin/evaluation-firms", isAuthenticated, isAdmin, async (req: any, res, next) => {
    try {
      const schema = z.object({
        firmName: z.string().min(1).max(300).transform((s) => s.trim()),
        leadEmail: z.string().email().max(255),
        seatLimit: z.coerce.number().int().min(1).max(500).default(3),
        evaluationEndsAt: z.string().min(1).max(40).optional().nullable(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: "Invalid provision request",
          errors: parsed.error.flatten().fieldErrors,
        });
      }

      let evaluationEndsAt: Date | null = null;
      if (parsed.data.evaluationEndsAt) {
        const parsedEnds = parseAdminEvaluationEndsAt(parsed.data.evaluationEndsAt);
        if (!parsedEnds.ok) {
          return res.status(400).json({ message: parsedEnds.message });
        }
        evaluationEndsAt = parsedEnds.value;
      }

      const prior = await storage.getFirmByProvisionedLeadEmail(parsed.data.leadEmail);
      const wasUpdate = Boolean(prior && !prior.provisionedLeadUserId);

      const firm = await storage.provisionEvaluationFirm({
        firmName: parsed.data.firmName,
        leadEmail: parsed.data.leadEmail,
        seatLimit: parsed.data.seatLimit,
        provisionedByUserId: req.user.claims.sub,
        evaluationEndsAt,
      });

      await storage.createAuditLog({
        eventType: wasUpdate ? "evaluation_firm_provision_updated" : "evaluation_firm_provisioned",
        userId: req.user.claims.sub,
        severity: "info",
        metadata: {
          firmId: firm.id,
          firmName: firm.name,
          leadEmail: firm.provisionedLeadEmail,
          seatLimit: firm.seatLimit,
          evaluationEndsAt: firm.evaluationEndsAt,
          wasUpdate,
        },
      }).catch(() => {});

      res.status(wasUpdate ? 200 : 201).json({ ...firm, wasUpdate });
    } catch (error: any) {
      if (error?.message && /already|member/i.test(error.message)) {
        return res.status(409).json({ message: error.message });
      }
      next(error);
    }
  });

  // First-month promise: admin-only refund of a firm's first paid month (30-day window), logged to the audit trail.
  app.get("/api/admin/billing/firms", isAuthenticated, isAdmin, async (_req, res, next) => {
    try {
      const list = await storage.listSubscribedFirms();
      res.json(list.map((f) => ({
        id: f.id,
        name: f.name,
        subscriptionStatus: f.subscriptionStatus ?? null,
        subscriptionSeatQuantity: f.subscriptionSeatQuantity ?? null,
        convertedAt: f.convertedAt ?? null,
        hasSubscription: Boolean(f.stripeSubscriptionId),
      })));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/admin/billing/firms/:firmId/first-month", isAuthenticated, isAdmin, async (req: any, res, next) => {
    try {
      const firm = await storage.getFirm(req.params.firmId);
      if (!firm?.stripeSubscriptionId) return res.status(404).json({ message: "No subscription for this firm" });
      const { getFirstMonthRefundStatus } = await import("./services/firstMonthRefundService");
      const { payment, status } = await getFirstMonthRefundStatus(firm.stripeSubscriptionId);
      res.json({
        firmId: firm.id,
        paidAt: payment?.paidAt ?? null,
        amountPaid: payment?.amountPaid ?? 0,
        amountRefunded: payment?.amountRefunded ?? 0,
        currency: payment?.currency ?? "gbp",
        status,
      });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/admin/billing/firms/:firmId/refund-first-month", isAuthenticated, isAdmin, async (req: any, res, next) => {
    try {
      const body = z.object({
        reason: z.string().trim().min(3).max(500),
        cancelSubscription: z.boolean().default(true),
      }).safeParse(req.body ?? {});
      if (!body.success) return res.status(400).json({ message: "A short reason is required" });
      const firm = await storage.getFirm(req.params.firmId);
      if (!firm?.stripeSubscriptionId) return res.status(404).json({ message: "No subscription for this firm" });
      const adminUserId = req.user.claims.sub;
      const { refundFirstMonth } = await import("./services/firstMonthRefundService");
      const result = await refundFirstMonth({
        subscriptionId: firm.stripeSubscriptionId,
        firmId: firm.id,
        adminUserId,
        reason: body.data.reason,
        cancelSubscription: body.data.cancelSubscription,
      });
      if (!result.ok) return res.status(409).json({ message: "Not refundable", reason: result.reason });
      await logAuditEvent(adminUserId, "billing_first_month_refunded", {
        severity: "warning",
        req,
        metadata: {
          firmId: firm.id,
          refundId: result.refundId,
          amount: result.amount,
          currency: result.currency,
          invoiceId: result.invoiceId,
          subscriptionCanceled: result.canceled,
          reason: body.data.reason,
        },
      });
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/admin/evaluation-firms", isAuthenticated, isAdmin, async (_req, res, next) => {
    try {
      const firmsList = await storage.listEvaluationFirms();
      const { getPendingScheduledEmailsForFirms } = await import("./services/scheduledEmailService");
      const pendingByFirm = await getPendingScheduledEmailsForFirms(firmsList.map((f) => f.id));
      res.json(
        firmsList.map((firm) => {
          const pending = pendingByFirm.get(firm.id);
          return pending
            ? {
                ...firm,
                pendingScheduledEmail: {
                  id: pending.id,
                  emailType: pending.emailType,
                  sendAt: pending.sendAt,
                  toEmail: pending.toEmail,
                },
              }
            : firm;
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  // Update evaluation schedule without re-provisioning or overwriting firm details.
  app.patch("/api/admin/evaluation-firms/:firmId", isAuthenticated, isAdmin, async (req: any, res, next) => {
    try {
      const schema = z.object({
        evaluationStartsAt: z.string().min(1).max(40).optional().nullable(),
        evaluationEndsAt: z.string().min(1).max(40).optional().nullable(),
        /** @deprecated use emailNotification */
        notifyLead: z.boolean().optional(),
        emailNotification: z.enum(["none", "confirmation", "schedule_update"]).optional(),
        /** ISO datetime — if in the future, queues the email instead of sending immediately. */
        emailSendAt: z.string().datetime().optional().nullable(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: "Invalid update request",
          errors: parsed.error.flatten().fieldErrors,
        });
      }

      const firm = await storage.getFirm(req.params.firmId);
      if (!firm || !firm.isEvaluation) {
        return res.status(404).json({ message: "Evaluation firm not found." });
      }

      if (
        parsed.data.evaluationStartsAt === undefined &&
        parsed.data.evaluationEndsAt === undefined
      ) {
        const emailNotification =
          parsed.data.emailNotification ??
          (parsed.data.notifyLead ? "schedule_update" : "none");
        if (emailNotification === "none") {
          return res.status(400).json({ message: "Provide a start date, end date, or both." });
        }
      }

      let updated = firm;
      if (
        parsed.data.evaluationStartsAt !== undefined ||
        parsed.data.evaluationEndsAt !== undefined
      ) {
        const updates: {
          evaluationStartsAt?: Date | null;
          evaluationEndsAt?: Date | null;
        } = {};

        if (parsed.data.evaluationStartsAt !== undefined) {
          const parsedStarts = parseAdminEvaluationStartsAt(parsed.data.evaluationStartsAt ?? "");
          if (!parsedStarts.ok) {
            return res.status(400).json({ message: parsedStarts.message });
          }
          updates.evaluationStartsAt = parsedStarts.value;
        }

        if (parsed.data.evaluationEndsAt !== undefined) {
          const parsedEnds = parseAdminEvaluationEndsAt(parsed.data.evaluationEndsAt ?? "");
          if (!parsedEnds.ok) {
            return res.status(400).json({ message: parsedEnds.message });
          }
          updates.evaluationEndsAt = parsedEnds.value;
        }

        const saved = await storage.updateFirm(firm.id, updates);
        if (!saved) {
          return res.status(500).json({ message: "Failed to update evaluation firm." });
        }
        updated = saved;
      }

      const emailNotification =
        parsed.data.emailNotification ??
        (parsed.data.notifyLead ? "schedule_update" : "none");

      let scheduledEmail: {
        id: string;
        emailType: string;
        sendAt: Date;
        toEmail: string;
      } | null = null;

      if (emailNotification !== "none" && updated.provisionedLeadEmail) {
        const {
          scheduleEvaluationEmail,
          shouldScheduleEmail,
        } = await import("./services/scheduledEmailService");

        const sendAt = parsed.data.emailSendAt ? new Date(parsed.data.emailSendAt) : null;
        const scheduleForLater = sendAt && shouldScheduleEmail(sendAt);

        if (emailNotification === "confirmation") {
          if (!updated.evaluationStartsAt || !updated.evaluationEndsAt) {
            return res.status(400).json({
              message:
                "Both configuration (start) and end dates are required to send the evaluation confirmation email.",
            });
          }
          if (scheduleForLater && sendAt) {
            const queued = await scheduleEvaluationEmail({
              emailType: "evaluation_confirmation",
              firmId: updated.id,
              toEmail: updated.provisionedLeadEmail,
              sendAt,
              createdBy: req.user.claims.sub,
              payload: {
                firmName: updated.name,
                evaluationStartsAt: updated.evaluationStartsAt.toISOString(),
                evaluationEndsAt: updated.evaluationEndsAt.toISOString(),
              },
            });
            scheduledEmail = {
              id: queued.id,
              emailType: queued.emailType,
              sendAt: queued.sendAt,
              toEmail: queued.toEmail,
            };
          } else {
            const emailResult = await sendEvaluationFirmScheduleEmail({
              kind: "confirmation",
              to: updated.provisionedLeadEmail,
              firmName: updated.name,
              evaluationStartsAt: updated.evaluationStartsAt,
              evaluationEndsAt: updated.evaluationEndsAt,
            });
            if (!emailResult.success) {
              return res.status(502).json({
                message: emailResult.error || "Failed to send evaluation confirmation email",
                ...updated,
              });
            }
          }
        } else if (emailNotification === "schedule_update") {
          if (scheduleForLater && sendAt) {
            const queued = await scheduleEvaluationEmail({
              emailType: "evaluation_schedule_update",
              firmId: updated.id,
              toEmail: updated.provisionedLeadEmail,
              sendAt,
              createdBy: req.user.claims.sub,
              payload: {
                firmName: updated.name,
                evaluationStartsAt: updated.evaluationStartsAt?.toISOString() ?? null,
                evaluationEndsAt: updated.evaluationEndsAt?.toISOString() ?? null,
              },
            });
            scheduledEmail = {
              id: queued.id,
              emailType: queued.emailType,
              sendAt: queued.sendAt,
              toEmail: queued.toEmail,
            };
          } else {
            const emailResult = await sendEvaluationFirmScheduleEmail({
              kind: "schedule_update",
              to: updated.provisionedLeadEmail,
              firmName: updated.name,
              evaluationStartsAt: updated.evaluationStartsAt,
              evaluationEndsAt: updated.evaluationEndsAt,
            });
            if (!emailResult.success) {
              return res.status(502).json({
                message: emailResult.error || "Failed to send schedule update email",
                ...updated,
              });
            }
          }
        }
      }

      await storage.createAuditLog({
        eventType:
          emailNotification === "confirmation"
            ? scheduledEmail
              ? "evaluation_firm_confirmation_scheduled"
              : "evaluation_firm_confirmation_sent"
            : scheduledEmail
              ? "evaluation_firm_schedule_update_scheduled"
              : "evaluation_firm_schedule_updated",
        userId: req.user.claims.sub,
        severity: "info",
        metadata: {
          firmId: updated.id,
          firmName: updated.name,
          leadEmail: updated.provisionedLeadEmail,
          evaluationStartsAt: updated.evaluationStartsAt,
          evaluationEndsAt: updated.evaluationEndsAt,
          emailNotification,
          scheduledEmail,
        },
      }).catch(() => {});

      return res.json({
        ...updated,
        scheduledEmail,
      });
    } catch (error) {
      next(error);
    }
  });

  /** Mark an evaluation firm as Boutique-paid (invoice / offline settlement). */
  app.post(
    "/api/admin/evaluation-firms/:firmId/convert-paid",
    isAuthenticated,
    isAdmin,
    async (req: any, res, next) => {
      try {
        const schema = z.object({
          seatQuantity: z.number().int().min(1).max(500).optional(),
          notes: z.string().max(2000).optional(),
        });
        const parsed = schema.safeParse(req.body ?? {});
        if (!parsed.success) {
          return res.status(400).json({ message: "Invalid convert request" });
        }

        const firm = await storage.getFirm(req.params.firmId);
        if (!firm) {
          return res.status(404).json({ message: "Firm not found." });
        }

        const seats =
          parsed.data.seatQuantity ??
          firm.subscriptionSeatQuantity ??
          firm.seatLimit ??
          1;

        const updated = await storage.updateFirm(firm.id, {
          isEvaluation: false,
          subscriptionStatus: "active",
          subscriptionPlan: "boutique",
          subscriptionSeatQuantity: seats,
          seatLimit: seats,
          convertedAt: firm.convertedAt ?? new Date(),
        });

        await storage.createAuditLog({
          eventType: "evaluation_firm_converted_paid",
          userId: req.user.claims.sub,
          severity: "info",
          metadata: {
            firmId: firm.id,
            firmName: firm.name,
            seatQuantity: seats,
            notes: parsed.data.notes ?? null,
            method: "admin_invoice",
          },
        }).catch(() => {});

        return res.json(updated);
      } catch (error) {
        next(error);
      }
    },
  );

  // Email a provisioned governed-evaluation lead their first-login invite
  app.post("/api/admin/evaluation-firms/send-login-invite", isAuthenticated, isAdmin, async (req: any, res, next) => {
    try {
      const schema = z.object({
        firmId: z.string().uuid().optional(),
        email: z.string().email().max(255).optional(),
        evaluationStartsAt: z.string().min(1).max(40).optional().nullable(),
        evaluationEndsAt: z.string().min(1).max(40).optional().nullable(),
        emailNotification: z.enum(["confirmation", "schedule_update"]).optional(),
      }).refine((d) => Boolean(d.firmId || d.email), {
        message: "Provide firmId or email",
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: "Invalid request - provide a firmId or lead email",
          errors: parsed.error.flatten().fieldErrors,
        });
      }

      let firm = parsed.data.firmId
        ? await storage.getFirm(parsed.data.firmId)
        : undefined;
      if (!firm && parsed.data.email) {
        firm = await storage.getFirmByProvisionedLeadEmail(parsed.data.email);
      }
      if (!firm || !firm.isEvaluation) {
        return res.status(404).json({
          message: "No evaluation firm found for that firm or email. Provision the firm first.",
        });
      }
      if (!firm.provisionedLeadEmail) {
        return res.status(400).json({
          message: "This evaluation firm has no lead email on file.",
        });
      }

      const scheduleUpdates: {
        evaluationStartsAt?: Date | null;
        evaluationEndsAt?: Date | null;
      } = {};

      if (parsed.data.evaluationStartsAt !== undefined) {
        const parsedStarts = parseAdminEvaluationStartsAt(parsed.data.evaluationStartsAt ?? "");
        if (!parsedStarts.ok) {
          return res.status(400).json({ message: parsedStarts.message });
        }
        scheduleUpdates.evaluationStartsAt = parsedStarts.value;
      }

      if (parsed.data.evaluationEndsAt !== undefined) {
        const parsedEnds = parseAdminEvaluationEndsAt(parsed.data.evaluationEndsAt ?? "");
        if (!parsedEnds.ok) {
          return res.status(400).json({ message: parsedEnds.message });
        }
        scheduleUpdates.evaluationEndsAt = parsedEnds.value;
      }

      if (Object.keys(scheduleUpdates).length > 0) {
        const updated = await storage.updateFirm(firm.id, scheduleUpdates);
        if (updated) firm = updated;
      }

      const adminUser = await storage.getUser(req.user.claims.sub);
      const invitedByName = adminUser
        ? [adminUser.firstName, adminUser.lastName].filter(Boolean).join(" ") || adminUser.email
        : null;

      const alreadyClaimed = Boolean(firm.provisionedLeadUserId);
      const emailResult = await sendGovernedEvaluationLoginInviteEmail({
        to: firm.provisionedLeadEmail,
        firmName: firm.name,
        seatLimit: firm.seatLimit,
        evaluationEndsAt: firm.evaluationEndsAt,
        invitedByName,
        alreadyClaimed,
        configurationStartsAt: firm.evaluationStartsAt,
        emailNotification: parsed.data.emailNotification,
      });

      if (!emailResult.success) {
        return res.status(502).json({
          message: emailResult.error || "Failed to send invite email",
          firmId: firm.id,
          email: firm.provisionedLeadEmail,
        });
      }

      await storage.createAuditLog({
        eventType: alreadyClaimed
          ? "evaluation_schedule_update_sent"
          : "evaluation_login_invite_sent",
        userId: req.user.claims.sub,
        severity: "info",
        metadata: {
          firmId: firm.id,
          firmName: firm.name,
          leadEmail: firm.provisionedLeadEmail,
          alreadyClaimed,
          messageId: emailResult.messageId,
        },
      }).catch(() => {});

      res.json({
        success: true,
        message: alreadyClaimed
          ? `Schedule update sent to ${firm.provisionedLeadEmail}`
          : `Login invite sent to ${firm.provisionedLeadEmail}`,
        firmId: firm.id,
        firmName: firm.name,
        email: firm.provisionedLeadEmail,
        alreadyClaimed,
        messageId: emailResult.messageId,
      });
    } catch (error) {
      next(error);
    }
  });

  // Seed the Reeve family sample matter into a target user account (platform admin only)
  app.post("/api/admin/sample-matters/reeve", isAuthenticated, isAdmin, async (req: any, res, next) => {
    try {
      const schema = z.object({
        email: z.string().email().max(255).optional(),
        userId: z.string().min(1).max(128).optional(),
      }).refine((d) => Boolean(d.email || d.userId), {
        message: "Provide email or userId",
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: "Invalid request - provide a user email or userId",
          errors: parsed.error.flatten().fieldErrors,
        });
      }

      const { seedReeveSampleMatter } = await import("./services/seedReeveSampleMatter");
      const result = await seedReeveSampleMatter({
        userEmail: parsed.data.email,
        userId: parsed.data.userId,
      });

      if (!result.success) {
        const notFound = /no user found/i.test(result.message);
        return res.status(notFound ? 404 : 400).json(result);
      }

      await storage.createAuditLog({
        eventType: "sample_matter_seeded",
        userId: req.user.claims.sub,
        caseId: result.caseId,
        severity: "info",
        metadata: {
          sample: "reeve_family_conference",
          targetUserId: result.userId,
          targetEmail: result.userEmail,
          matterReference: "REE/FAM26-01188",
        },
      }).catch(() => {});

      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  });

  // Strategy documents API (admin only)
  app.get("/api/admin/docs", isAuthenticated, isAdmin, async (req: any, res, next) => {
    try {
      const fs = await import('fs/promises');
      const path = await import('path');
      const docsDir = path.join(process.cwd(), 'docs');
      
      const files = await fs.readdir(docsDir);
      const mdFiles = files.filter(f => f.endsWith('.md'));
      
      const docs = await Promise.all(mdFiles.map(async (filename) => {
        const filePath = path.join(docsDir, filename);
        const stats = await fs.stat(filePath);
        const content = await fs.readFile(filePath, 'utf-8');
        const firstLine = content.split('\n')[0].replace(/^#\s*/, '').trim();
        
        return {
          filename,
          title: firstLine || filename.replace('.md', '').replace(/_/g, ' '),
          size: stats.size,
          modifiedAt: stats.mtime.toISOString(),
        };
      }));
      
      res.json(docs);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/admin/docs/:filename", isAuthenticated, isAdmin, async (req: any, res, next) => {
    try {
      const fs = await import('fs/promises');
      const path = await import('path');
      const { filename } = req.params;
      
      // Security: prevent directory traversal
      if (filename.includes('..') || filename.includes('/') || !filename.endsWith('.md')) {
        return res.status(400).json({ message: "Invalid filename" });
      }
      
      const filePath = path.join(process.cwd(), 'docs', filename);
      
      // Check file size before reading (limit to 1MB to prevent blocking)
      const stats = await fs.stat(filePath);
      const MAX_FILE_SIZE = 1024 * 1024; // 1MB
      if (stats.size > MAX_FILE_SIZE) {
        return res.status(413).json({ message: "File too large for PDF export" });
      }
      
      const content = await fs.readFile(filePath, 'utf-8');
      
      res.json({ filename, content });
    } catch (error: any) {
      if (error.code === 'ENOENT') {
        return res.status(404).json({ message: "Document not found" });
      }
      next(error);
    }
  });

  // Waitlist admin endpoints
  app.get("/api/admin/waitlist", isAuthenticated, isAdmin, async (req: any, res, next) => {
    try {
      const entries = await storage.getAllWaitlistEntries();
      res.json(entries);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/admin/waitlist/stats", isAuthenticated, isAdmin, async (req: any, res, next) => {
    try {
      const stats = await storage.getWaitlistStats();
      res.json(stats);
    } catch (error) {
      next(error);
    }
  });

  app.patch("/api/admin/waitlist/:id", isAuthenticated, isAdmin, async (req: any, res, next) => {
    try {
      const { id } = req.params;
      const { status, notes } = req.body;
      
      const updates: any = {};
      if (status) updates.status = status;
      if (notes !== undefined) updates.notes = notes;
      
      if (status === 'invited') {
        updates.invitedAt = new Date();
        updates.invitedBy = req.user.claims.sub;
      }
      
      const entry = await storage.updateWaitlistEntry(id, updates);
      if (!entry) {
        return res.status(404).json({ message: "Waitlist entry not found" });
      }
      
      res.json(entry);
    } catch (error) {
      next(error);
    }
  });

  app.delete("/api/admin/waitlist/:id", isAuthenticated, isAdmin, async (req: any, res, next) => {
    try {
      const { id } = req.params;
      await storage.deleteWaitlistEntry(id);
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/admin/support/tickets", isAuthenticated, isAdmin, async (req: any, res, next) => {
    try {
      const status = typeof req.query.status === "string" ? req.query.status : undefined;
      const tickets = await storage.listSupportTicketsAdmin(status ? { status } : undefined);
      const enriched = await Promise.all(
        tickets.map(async (ticket) => {
          const user = await storage.getUser(ticket.userId);
          let firmName: string | null = null;
          if (ticket.firmId) {
            const firm = await storage.getFirm(ticket.firmId);
            firmName = firm?.name ?? null;
          }
          return {
            ...ticket,
            userEmail: user?.email ?? null,
            userName: [user?.firstName, user?.lastName].filter(Boolean).join(" ") || null,
            firmName,
          };
        }),
      );
      enriched.sort((a, b) => {
        const sev = severitySortWeight(a.severity) - severitySortWeight(b.severity);
        if (sev !== 0) return sev;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
      res.json(enriched);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/admin/support/tickets/:id", isAuthenticated, isAdmin, async (req: any, res, next) => {
    try {
      const ticket = await storage.getSupportTicketByIdAdmin(req.params.id);
      if (!ticket) return res.status(404).json({ message: "Ticket not found" });
      const user = await storage.getUser(ticket.userId);
      let firmName: string | null = null;
      if (ticket.firmId) {
        const firm = await storage.getFirm(ticket.firmId);
        firmName = firm?.name ?? null;
      }
      res.json({
        ...ticket,
        userEmail: user?.email ?? null,
        userName: [user?.firstName, user?.lastName].filter(Boolean).join(" ") || null,
        firmName,
      });
    } catch (error) {
      next(error);
    }
  });

  app.patch("/api/admin/support/tickets/:id", isAuthenticated, isAdmin, async (req: any, res, next) => {
    try {
      const adminId = req.user.claims.sub;
      const parsed = supportTicketAdminUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Validation error", errors: parsed.error.format() });
      }
      const existing = await storage.getSupportTicketByIdAdmin(req.params.id);
      if (!existing) return res.status(404).json({ message: "Ticket not found" });

      const updates: {
        status?: string;
        adminNotes?: string | null;
        resolvedAt?: Date | null;
        resolvedBy?: string | null;
      } = {};
      if (parsed.data.status) updates.status = parsed.data.status;
      if (parsed.data.adminNotes !== undefined) updates.adminNotes = parsed.data.adminNotes;
      if (parsed.data.status === "resolved" || parsed.data.status === "closed") {
        updates.resolvedAt = new Date();
        updates.resolvedBy = adminId;
      } else if (parsed.data.status === "open" || parsed.data.status === "in_progress") {
        updates.resolvedAt = null;
        updates.resolvedBy = null;
      }

      const ticket = await storage.updateSupportTicketAdmin(req.params.id, updates);
      if (!ticket) return res.status(404).json({ message: "Ticket not found" });

      const notify = parsed.data.notifyUser !== false;
      const statusChanged = parsed.data.status && parsed.data.status !== existing.status;
      if (notify && statusChanged) {
        const user = await storage.getUser(ticket.userId);
        if (user?.email) {
          void sendSupportTicketStatusEmail({
            ticket,
            userEmail: user.email,
            userName: [user.firstName, user.lastName].filter(Boolean).join(" ") || null,
            previousStatus: existing.status,
          });
        }
      }

      res.json(ticket);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/admin/support/tickets/:id/screenshots/:index", isAuthenticated, isAdmin, async (req: any, res, next) => {
    try {
      const ticket = await storage.getSupportTicketByIdAdmin(req.params.id);
      if (!ticket) return res.status(404).json({ message: "Ticket not found" });
      const index = parseInt(req.params.index, 10);
      const meta = ticket.contextMetadata as { screenshotPaths?: string[] } | null;
      const paths = meta?.screenshotPaths?.length
        ? meta.screenshotPaths
        : ticket.screenshotPath
          ? [ticket.screenshotPath]
          : [];
      const path = paths[index];
      if (!path) return res.status(404).json({ message: "Screenshot not found" });
      const objectStorageService = new ObjectStorageService();
      await objectStorageService.downloadObject(path, res);
    } catch (error) {
      if (error instanceof ObjectNotFoundError) {
        return res.status(404).json({ message: "Screenshot not found" });
      }
      next(error);
    }
  });

  // Firm profile routes - each user sees only their own firm's profile
  app.get("/api/firm-profile", isAuthenticated, async (req: any, res, next) => {
    try {
      const profile = await getFirmProfileForUser(req.user.claims.sub);
      res.json(profile || null);
    } catch (error) {
      next(error);
    }
  });

  // Update firm profile (platform admin or firm admin)
  app.put("/api/firm-profile", isAuthenticated, canManageFirmProfile, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const validatedData = insertFirmProfileSchema.parse({
        ...req.body,
        updatedBy: userId,
      });
      
      const updatedProfile = await storage.upsertFirmProfile(req.firmProfileFirmId, validatedData);
      
      await logAuditEvent(userId, "firm_profile_updated", {
        req,
        metadata: { action: "update", firmProfileId: updatedProfile.id, firmId: req.firmProfileFirmId },
      });
      
      res.json(updatedProfile);
    } catch (error: any) {
      if (error.name === "ZodError") {
        return res.status(400).json({ message: error.message });
      }
      next(error);
    }
  });

  // Patch only the logoUrl on firm profile — works even when other required fields are not yet set.
  // Used by the logo upload flow so upload always persists independently of profile completeness.
  app.patch("/api/firm-profile/logo-url", isAuthenticated, canManageFirmProfile, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { logoUrl } = req.body;
      if (typeof logoUrl !== 'string') {
        return res.status(400).json({ message: 'logoUrl must be a string (empty string to remove logo)' });
      }
      const updated = await storage.patchFirmProfileLogoUrl(req.firmProfileFirmId, logoUrl, userId);
      res.json(updated);
    } catch (error: any) {
      next(error);
    }
  });

  // Firm risk digest — DISABLED pending firm-scoped isolation fix
  app.get("/api/firm/risk-digest", isAuthenticated, async (_req, res) => {
    res.status(503).json({ message: "This endpoint is temporarily disabled" });
  });

  // Compliance score — DISABLED pending firm-scoped isolation fix
  app.get("/api/firm/compliance-score", isAuthenticated, async (_req, res) => {
    res.status(503).json({ message: "This endpoint is temporarily disabled" });
  });

  // Finance compliance overview — restricted to COFA, firm admin, and managing partner
  app.get("/api/firm/finance-compliance", isAuthenticated, requireFeatureVisible("firmComplianceDashboard"), async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const user = await storage.getUser(userId);
      if (!user) return res.status(401).json({ message: "User not found" });

      const designations: string[] = user.regulatoryDesignations ?? [];
      const primaryRole = user.primaryRole ?? "";
      const hasAccess =
        designations.includes("is_cofa") ||
        designations.includes("is_firm_admin") ||
        primaryRole === "managing_partner";

      if (!hasAccess) {
        return res.status(403).json({ message: "Access restricted to COFA, firm administrators, and managing partners." });
      }

      // Gather all active (non-archived) firm matters
      const firmCases = user.firmId
        ? await storage.getFirmCases(user.firmId, false)
        : await storage.getCases(userId, false);

      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

      // Build per-matter finance compliance data
      const matterData = await Promise.all(
        firmCases.map(async (c) => {
          const [caseTimeEntries, caseSessions] = await Promise.all([
            storage.getTimeEntriesByCase(c.id),
            storage.getMeetingSessionsByCase(c.id, userId),
          ]);

          const totalMinutes = caseTimeEntries.reduce((sum, e) => sum + e.durationMinutes, 0);
          const billableValue = caseTimeEntries.reduce((sum, e) => {
            const rate = parseFloat(e.hourlyRate) || 0;
            return sum + (rate * e.durationMinutes) / 60;
          }, 0);

          const lastEntry = caseTimeEntries.length > 0
            ? caseTimeEntries.reduce((latest, e) => new Date(e.createdAt) > new Date(latest.createdAt) ? e : latest)
            : null;

          const lastTimeEntryDate = lastEntry ? lastEntry.createdAt : null;
          const noTimeIn30Days = caseTimeEntries.length === 0 || (lastTimeEntryDate && new Date(lastTimeEntryDate) < thirtyDaysAgo);

          // Sessions with no time entry: sessions that have no time entry linked via meetingSessionId
          const sessionIdsWithEntry = new Set(caseTimeEntries.map(e => e.meetingSessionId).filter(Boolean));
          const sessionsWithNoEntry = caseSessions.filter(s => !sessionIdsWithEntry.has(s.id));

          // Billable but not communicated: time recorded but no costsEstimate on file
          const hasCostsEstimate = !!(c.costsEstimate && c.costsEstimate.trim().length > 0);

          // Unbilled: time has been recorded but no costs communication on file (costsEstimate null or empty)
          const hasTimeRecorded = caseTimeEntries.length > 0;

          return {
            caseId: c.id,
            caseTitle: c.title,
            clientName: c.clientName,
            matterReference: c.matterReference ?? null,
            practiceArea: c.practiceArea ?? null,
            createdAt: c.createdAt,
            totalMinutes,
            billableValue: Math.round(billableValue * 100) / 100,
            costsEstimate: c.costsEstimate ?? null,
            hasCostsEstimate,
            hasTimeRecorded,
            lastTimeEntryDate,
            noTimeIn30Days: !!noTimeIn30Days,
            sessionCount: caseSessions.length,
            sessionsWithNoEntryCount: sessionsWithNoEntry.length,
            timeEntryCount: caseTimeEntries.length,
          };
        })
      );

      // Compute variance: costsEstimate vs billableValue
      const mattersWithVariance = matterData.map((m) => {
        const estimatedAmount = m.costsEstimate ? parseFloat(m.costsEstimate.replace(/[^0-9.]/g, "")) : null;
        const variance = estimatedAmount !== null && !isNaN(estimatedAmount)
          ? Math.round((m.billableValue - estimatedAmount) * 100) / 100
          : null;
        return { ...m, estimatedAmount, variance };
      });

      // Summary counts
      const unbilledMatters = mattersWithVariance.filter(m => m.hasTimeRecorded && !m.hasCostsEstimate);
      const costsTransparencyFlags = mattersWithVariance.filter(m => !m.hasCostsEstimate);
      const timeGapMatters = mattersWithVariance.filter(m => m.sessionsWithNoEntryCount > 0);
      const inactiveMatters = mattersWithVariance.filter(m => m.noTimeIn30Days && m.hasTimeRecorded);

      res.json({
        summary: {
          totalActiveMatters: firmCases.length,
          unbilledCount: unbilledMatters.length,
          costsTransparencyCount: costsTransparencyFlags.length,
          timeGapCount: timeGapMatters.length,
          inactiveCount: inactiveMatters.length,
        },
        matters: mattersWithVariance,
        generatedAt: new Date().toISOString(),
      });
    } catch (error) { next(error); }
  });

  // Public compliance badge (no auth — embeddable on firm website)
  app.get("/api/public/badge/:slug", async (req, res, next) => {
    try {
      if (!isFeatureVisible("publicComplianceBadge")) {
        return res.status(404).json({ message: "Not found" });
      }
      const { slug } = req.params;
      const profile = await storage.getFirmProfileByBadgeSlug(slug);
      if (!profile) {
        return res.status(404).json({ message: "Badge not found" });
      }
      const score = await storage.getComplianceScore();
      res.json({ firmName: profile.firmName, score: score.overall, grade: score.grade, lastUpdated: score.lastUpdated });
    } catch (error) { next(error); }
  });

  app.get("/api/public/badge/:slug/image", async (_req, res) => {
    if (!isFeatureVisible("publicComplianceBadge")) {
      return res.status(404).json({ message: "Not found" });
    }
    return res.status(404).json({ message: "Not found" });
  });

  // PI Defence Pack — PDF bundle of all matter documentation for one case
  app.get("/api/cases/:id/pi-pack", isAuthenticated, requireFeatureVisible("piDefencePack"), async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;
      const caseRecord = await storage.getCase(caseId, userId);
      if (!caseRecord) return res.status(404).json({ message: "Matter not found" });

      const [docs, consentLogs, auditEntries, sessions, shareLinksForCase] = await Promise.all([
        storage.getDocumentsByCase(caseId, userId),
        storage.getConsentLogsByCase(caseId, userId),
        storage.getAuditLogsByCase(caseId, 50),
        storage.getSessionsByCase(caseId, userId),
        storage.getShareLinksByCase(caseId, userId),
      ]);
      const firmProfile = await getFirmProfileForCase(caseRecord);
      const careLetter = docs.find((d: { isActive: boolean; type: string }) => d.isActive && d.type === "client_care_letter") as
        | { content: string; createdAt: Date; acknowledgedAt: Date | null; acknowledgedByEmail: string | null }
        | undefined;

      await logPersonnelMatterAccess({
        userId,
        caseId,
        resource: "export",
        req,
        metadata: { exportType: "pi_defence_pack" },
      });

      // Return structured JSON bundle for client-side PDF generation
      res.json({
        matter: {
          title: caseRecord.title,
          matterReference: caseRecord.matterReference,
          practiceArea: caseRecord.practiceArea,
          clientName: caseRecord.clientName,
          createdAt: caseRecord.createdAt,
          riskLevel: caseRecord.riskLevel,
        },
        firm: firmProfile ? { firmName: firmProfile.firmName, sraNumber: firmProfile.sraNumber, email: firmProfile.email } : null,
        sessions: sessions.map(s => ({
          id: s.id, recordingType: s.recordingType, sessionTitle: s.sessionTitle,
          startedAt: s.startedAt, durationSeconds: s.durationSeconds, status: s.status,
        })),
        documents: docs.filter(d => d.isActive).map(d => ({
          id: d.id, type: d.type, sessionId: d.meetingSessionId,
          createdAt: d.createdAt, content: d.content,
        })),
        consentLog: consentLogs.map(c => ({
          consentGiven: c.consentGiven, consentModality: c.consentModality,
          consentTimestamp: c.consentTimestamp, disclaimerWordingText: c.disclaimerWordingText,
        })),
        auditHighlights: auditEntries.slice(0, 50).map(a => ({
          eventType: a.eventType, timestamp: a.timestamp, description: a.description,
          userId: a.userId, ipAddress: a.ipAddress,
        })),
        paymentSafety: {
          careLetterWarningIncluded: !!careLetter && careLetter.content.includes(PAYMENT_SAFETY_HEADING),
          careLetterCreatedAt: careLetter?.createdAt ?? null,
          careLetterAcknowledgedAt: careLetter?.acknowledgedAt ?? null,
          careLetterAcknowledgedByEmail: careLetter?.acknowledgedByEmail ?? null,
          secureMessages: shareLinksForCase
            .filter((l: ShareLink) => !!l.secureMessage)
            .map((l: ShareLink) => ({
              sentAt: l.createdAt,
              recipientName: l.recipientName,
              lastOpenedAt: l.accessCount > 0 ? l.lastAccessedAt ?? null : null,
              openCount: l.accessCount,
            })),
        },
        generatedAt: new Date().toISOString(),
        disclaimer: "This document pack is produced by LegalNote for professional indemnity defence purposes. It contains tamper-evident records of solicitor-client interactions.",
      });
    } catch (error) { next(error); }
  });

  // Upload firm logo (platform admin or firm admin) — stores as public object, returns URL
  app.post("/api/firm-profile/logo", isAuthenticated, canManageFirmProfile, async (req: any, res, next) => {
    try {
      const multerMod = await import('multer');
      const logoUpload = multerMod.default({
        storage: multerMod.default.memoryStorage(),
        limits: { fileSize: 2 * 1024 * 1024 }, // 2 MB
        fileFilter: (_req: any, file: any, cb: any) => {
          const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/svg+xml'];
          if (allowed.includes(file.mimetype)) {
            cb(null, true);
          } else {
            cb(new Error('Only PNG, JPG, and SVG files are allowed'));
          }
        },
      });

      await new Promise<void>((resolve, reject) => {
        logoUpload.single('logo')(req, res as any, (err: any) => {
          if (err) reject(err);
          else resolve();
        });
      });

      if (!req.file) {
        return res.status(400).json({ message: 'No file uploaded' });
      }

      const objectStorageService = new ObjectStorageService();
      const ext = req.file.mimetype === 'image/svg+xml' ? 'svg' : req.file.mimetype === 'image/png' ? 'png' : 'jpg';
      const fileKey = `public/logos/firm-logo-${Date.now()}.${ext}`;
      await objectStorageService.uploadFile(fileKey, req.file.buffer, req.file.mimetype);

      // Build a proxy URL for the logo (served through our /api/logo/serve route)
      const logoUrl = `/api/firm-profile/logo/serve?key=${encodeURIComponent(fileKey)}`;

      res.json({ logoUrl, fileKey });
    } catch (error: any) {
      next(error);
    }
  });

  // Serve firm logo from object storage (public proxy)
  app.get("/api/firm-profile/logo/serve", async (req: any, res, next) => {
    try {
      const key = req.query.key as string;
      if (!key || !key.startsWith('public/logos/')) {
        return res.status(400).json({ message: 'Invalid logo key' });
      }
      const objectStorageService = new ObjectStorageService();
      const fileBuffer = await objectStorageService.getObjectEntityFile(key);
      const ext = key.split('.').pop()?.toLowerCase();
      const contentType = ext === 'svg' ? 'image/svg+xml' : ext === 'png' ? 'image/png' : 'image/jpeg';
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(fileBuffer);
    } catch (error: any) {
      next(error);
    }
  });

  // Get user preferences
  app.get("/api/user-preferences", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const preferences = await storage.getUserPreferences(userId);
      res.json(preferences || {
        userId,
        dismissedReviewBanner: false,
        completedOnboarding: false,
        completedIntegrationsOnboarding: false,
      });
    } catch (error) {
      next(error);
    }
  });

  // Update user preferences
  app.put("/api/user-preferences", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const updatedPreferences = await storage.updateUserPreferences(userId, req.body);
      res.json(updatedPreferences);
    } catch (error) {
      next(error);
    }
  });

  // Admin usage statistics endpoint (deprecated - use /api/admin/statistics instead)
  app.get("/api/admin/usage-stats", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      
      // MVP: Admin user ID from environment or hardcoded
      // For production, move this to environment variable or database-driven role system
      const ADMIN_USER_ID = process.env.ADMIN_USER_ID || "48381245";
      
      if (userId !== ADMIN_USER_ID) {
        return res.status(403).json({ message: "Admin access required" });
      }
      
      // MVP: Get cases for the admin user to track their own API usage
      // For production with multiple users: implement storage.getAllCases() to aggregate across all users
      const allCases = await storage.getCases(userId);
      
      // Calculate date ranges
      const now = new Date();
      const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const weekStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
      
      // Initialize stats
      let totalCostToday = 0;
      let totalCostWeek = 0;
      let totalCostMonth = 0;
      let totalCostAllTime = 0;
      const costPerUser: Record<string, number> = {};
      const recentExpensiveCases: Array<{ id: string; title: string; cost: number; createdAt: string; userId: string }> = [];
      const dailyCosts: Array<{ date: string; cost: number }> = [];
      
      // Calculate daily costs for last 7 days
      const dailyCostMap: Record<string, number> = {};
      for (let i = 0; i < 7; i++) {
        const date = new Date(todayStart.getTime() - i * 24 * 60 * 60 * 1000);
        const dateStr = date.toISOString().split('T')[0];
        dailyCostMap[dateStr] = 0;
      }
      
      // Process each case
      for (const caseData of allCases) {
        const metadata = (caseData.aiProcessingMetadata as any) || {};
        const cost = metadata.totalCost || 0;
        
        if (cost > 0) {
          const caseDate = new Date(caseData.createdAt);
          const dateStr = caseDate.toISOString().split('T')[0];
          
          // Total costs
          totalCostAllTime += cost;
          
          if (caseDate >= todayStart) {
            totalCostToday += cost;
          }
          if (caseDate >= weekStart) {
            totalCostWeek += cost;
            
            // Daily costs
            if (dailyCostMap.hasOwnProperty(dateStr)) {
              dailyCostMap[dateStr] += cost;
            }
          }
          if (caseDate >= monthStart) {
            totalCostMonth += cost;
          }
          
          // Cost per user
          costPerUser[caseData.createdBy] = (costPerUser[caseData.createdBy] || 0) + cost;
          
          // Recent expensive cases
          recentExpensiveCases.push({
            id: caseData.id,
            title: caseData.title,
            cost,
            createdAt: caseData.createdAt.toISOString(),
            userId: caseData.createdBy,
          });
        }
      }
      
      // Sort and limit expensive cases
      recentExpensiveCases.sort((a, b) => b.cost - a.cost);
      const topExpensiveCases = recentExpensiveCases.slice(0, 10);
      
      // Convert daily costs to array
      for (const [date, cost] of Object.entries(dailyCostMap)) {
        dailyCosts.push({ date, cost });
      }
      dailyCosts.sort((a, b) => a.date.localeCompare(b.date));
      
      // Sort cost per user
      const topUsers = Object.entries(costPerUser)
        .map(([userId, cost]) => ({ userId, cost }))
        .sort((a, b) => b.cost - a.cost)
        .slice(0, 10);
      
      res.json({
        totalCostToday,
        totalCostWeek,
        totalCostMonth,
        totalCostAllTime,
        topUsers,
        topExpensiveCases,
        dailyCosts,
        totalCasesProcessed: allCases.filter((c: any) => (c.aiProcessingMetadata as any)?.totalCost > 0).length,
      });
    } catch (error) {
      next(error);
    }
  });

  // OAuth state management (CSRF protection)
  // In-memory store for OAuth state tokens (expires after 10 minutes)
  const oauthStateStore = new Map<string, { userId: string; provider: string; createdAt: number; popup?: boolean }>();
  
  // Cleanup expired OAuth states every 5 minutes
  setInterval(() => {
    const now = Date.now();
    for (const [state, data] of Array.from(oauthStateStore.entries())) {
      if (now - data.createdAt > 10 * 60 * 1000) { // 10 minutes
        oauthStateStore.delete(state);
      }
    }
  }, 5 * 60 * 1000);

  // OAuth Calendar Integration Routes
  
  // Direct OAuth connect route (for Settings page navigation)
  // GET endpoint that redirects to the OAuth authorization URL
  app.get("/api/oauth/connect/:provider", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const provider = req.params.provider;
      
      if (provider !== 'google') {
        return res.status(400).json({ message: "Invalid provider. Only 'google' is supported" });
      }

      // Create signed OAuth state
      const statePayload: OAuthStatePayload = {
        userId,
        provider: 'google',
        popup: false,
        nonce: generateSecureNonce(),
        createdAt: Date.now(),
        baseUrl: getCanonicalBaseUrl(req),
      };

      const signedState = signOAuthState(statePayload);

      // Get base URL from request
      const baseUrl = getCanonicalBaseUrl(req);

      try {
        const client = createGoogleOAuthClient(baseUrl);
        const owner = await storage.getUser(userId);
        const authUrl = getGoogleAuthUrl(client, signedState, {
          includeCalendarList: isBookingOwnerEmail(owner?.email),
        });
        console.log('[OAUTH] Generated Google auth URL:', authUrl);
        console.log('[OAUTH] Redirect URI used:', `${baseUrl}/api/calendar/callback/google`);

        // Redirect to OAuth authorization URL
        console.log('[OAUTH] Redirecting to:', authUrl);
        return res.redirect(authUrl);
      } catch (configError: any) {
        console.error(`[OAUTH] Failed to create Google OAuth client:`, configError.message);
        return res.status(503).json({
          message: `Google OAuth is not configured. Please contact your administrator.`,
        });
      }
    } catch (error) {
      next(error);
    }
  });

  // Initiate OAuth flow for calendar provider
  // Accepts optional sync context (caseId, deadline) for auto-sync after OAuth
  app.post("/api/calendar/auth/:provider", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const provider = req.params.provider;
      const popup = req.query.popup === 'true';
      
      if (provider !== 'google' && provider !== 'outlook') {
        return res.status(400).json({ message: "Invalid provider. Only 'google' and 'outlook' are supported" });
      }

      // Optional sync context from request body
      const { caseId, deadline, notes, priority, isAllDay } = req.body || {};

      if (provider === 'outlook') {
        try {
          const baseUrl = getCanonicalBaseUrl(req);
          const statePayload: OAuthStatePayload = {
            userId,
            provider: 'outlook',
            popup,
            nonce: generateSecureNonce(),
            createdAt: Date.now(),
            baseUrl,
            ...(caseId && deadline
              ? {
                  syncContext: {
                    caseId,
                    deadline: new Date(deadline).toISOString(),
                    notes: notes || undefined,
                    priority: priority || 'normal',
                    isAllDay: isAllDay || false,
                  },
                }
              : {}),
          };

          const signedState = signOAuthState(statePayload);
          const authUrl = getMicrosoftAuthUrl(baseUrl, signedState);

          return res.json({ authUrl });
        } catch (configError: any) {
          return res.status(503).json({
            message: 'Microsoft OAuth is not configured. Please contact your administrator.',
            details: configError.message,
          });
        }
      }

      // Google OAuth flow
      // Create signed OAuth state with sync context
      const baseUrl = getCanonicalBaseUrl(req);
      const statePayload: OAuthStatePayload = {
        userId,
        provider: 'google',
        popup,
        nonce: generateSecureNonce(),
        createdAt: Date.now(),
        baseUrl,
      };

      // Add sync context if provided
      if (caseId && deadline) {
        statePayload.syncContext = {
          caseId, // UUID string - no parsing needed
          deadline: new Date(deadline).toISOString(),
          notes: notes || undefined,
          priority: priority || 'normal',
          isAllDay: isAllDay || false,
        };
      }

      // Sign the state token
      const signedState = signOAuthState(statePayload);

      try {
        const client = createGoogleOAuthClient(baseUrl);
        const owner = await storage.getUser(userId);
        const authUrl = getGoogleAuthUrl(client, signedState, {
          includeCalendarList: isBookingOwnerEmail(owner?.email),
        });

        // Return auth URL for frontend to redirect
        res.json({ authUrl });
      } catch (error: any) {
        // OAuth credentials not configured
        if (error.message.includes('not configured')) {
          return res.status(503).json({
            message: `Google OAuth is not configured. Please contact your administrator.`,
            details: error.message,
          });
        }
        throw error;
      }
    } catch (error) {
      next(error);
    }
  });

  // OAuth callback handler with auto-sync support
  app.get("/api/calendar/callback/:provider", async (req: any, res, next) => {
    try {
      const provider = req.params.provider;
      const { code, state, error: oauthError } = req.query;

      // Check for OAuth errors (popup unknown — default to Settings redirect)
      if (oauthError) {
        return res.redirect(
          buildCalendarOAuthReturnUrl(false, {
            calendar_error: String(oauthError),
          }),
        );
      }

      if (!code || !state) {
        return res.redirect(
          buildCalendarOAuthReturnUrl(false, {
            calendar_error: 'missing_code_or_state',
          }),
        );
      }

      // Verify and decode signed state token
      const stateData = verifyOAuthState(state as string);
      
      if (!stateData) {
        console.error('Invalid or expired OAuth state token');
        return res.redirect(
          buildCalendarOAuthReturnUrl(false, { calendar_error: 'invalid_state' }),
        );
      }

      // Verify provider matches
      if (stateData.provider !== provider) {
        return res.redirect(
          buildCalendarOAuthReturnUrl(stateData.popup, {
            calendar_error: 'provider_mismatch',
          }),
        );
      }

      // Use the same base URL that was embedded in the auth request (avoids redirect_uri mismatch)
      const baseUrl = stateData.baseUrl || getCanonicalBaseUrl(req);

      try {
        if (provider === 'outlook') {
          const tokenData = await exchangeMicrosoftCode(code as string, baseUrl);

          await storage.saveCalendarIntegration({
            userId: stateData.userId,
            provider: 'outlook',
            accessToken: tokenData.accessToken,
            refreshToken: tokenData.refreshToken || undefined,
            expiresAt: tokenData.expiresAt || undefined,
            email: tokenData.email || undefined,
          });

          console.log(`[OAUTH] Outlook calendar connected for user ${stateData.userId}`);

          await storage.createAuditLog({
            eventType: 'calendar_connected',
            userId: stateData.userId,
            ipAddress: req.ip || req.socket?.remoteAddress,
            metadata: {
              provider: 'outlook',
              email: tokenData.email || 'N/A',
            },
            severity: 'info',
          });

          if (stateData.syncContext) {
            const { caseId, deadline, notes, priority, isAllDay } = stateData.syncContext;
            try {
              const caseData = await storage.getCase(caseId, stateData.userId);
              if (!caseData) {
                return res.redirect(
                  buildCalendarOAuthReturnUrl(stateData.popup, {
                    calendar_connected: 'outlook',
                    sync_error: 'case_not_found',
                    case_id: caseId,
                  }),
                );
              }

              const { Client } = await import('@microsoft/microsoft-graph-client');
              const { computeReminderSchedule } = await import('./reminderScheduler');
              const graphClient = Client.initWithMiddleware({
                authProvider: { getAccessToken: async () => tokenData.accessToken },
              });
              const deadlineDate = new Date(deadline);
              const { minutesBefore } = computeReminderSchedule({
                deadline: deadlineDate,
                isAllDay: isAllDay || false,
                priority: priority || 'normal',
              });
              const eventSubject = `${caseData.clientName} - ${caseData.title}`;
              const event: any = {
                subject: eventSubject,
                body: {
                  contentType: 'Text',
                  content: notes || `LegalNote deadline for ${caseData.clientName}${caseData.matterReference ? ` (${caseData.matterReference})` : ''}`,
                },
                isReminderOn: true,
                reminderMinutesBeforeStart: minutesBefore[0] || 15,
              };
              if (isAllDay) {
                const dateStr = deadlineDate.toISOString().split('T')[0];
                event.isAllDay = true;
                event.start = { dateTime: `${dateStr}T00:00:00`, timeZone: 'Europe/London' };
                event.end = { dateTime: `${dateStr}T23:59:59`, timeZone: 'Europe/London' };
              } else {
                const endDate = new Date(deadlineDate.getTime() + 60 * 60 * 1000);
                event.start = { dateTime: deadlineDate.toISOString(), timeZone: 'Europe/London' };
                event.end = { dateTime: endDate.toISOString(), timeZone: 'Europe/London' };
              }
              const createdEvent = await graphClient.api('/me/events').post(event);

              if (createdEvent?.id) {
                await storage.createCalendarEvent({
                  caseId,
                  userId: stateData.userId,
                  provider: 'outlook',
                  providerEventId: createdEvent.id,
                  eventType: 'deadline',
                });
              }

              await storage.updateCase(caseId, {
                syncToCalendar: true,
              }, stateData.userId);

              await storage.createAuditLog({
                eventType: 'calendar_event_created',
                userId: stateData.userId,
                caseId,
                ipAddress: req.ip || req.socket?.remoteAddress,
                metadata: {
                  provider: 'outlook',
                  eventTitle: eventSubject,
                  deadline,
                  autoSync: true,
                },
                severity: 'info',
              });

              return res.redirect(
                buildCalendarOAuthReturnUrl(stateData.popup, {
                  calendar_connected: 'outlook',
                  sync_success: 'true',
                  case_id: caseId,
                }),
              );
            } catch (syncError: any) {
              console.error('[OAUTH] Outlook auto-sync failed:', syncError);
              return res.redirect(
                buildCalendarOAuthReturnUrl(stateData.popup, {
                  calendar_connected: 'outlook',
                  sync_error: 'event_creation_failed',
                  case_id: caseId,
                }),
              );
            }
          }

          return res.redirect(
            buildCalendarOAuthReturnUrl(stateData.popup, {
              calendar_connected: 'outlook',
            }),
          );
        }

        if (provider !== 'google') {
          return res.redirect(
            buildCalendarOAuthReturnUrl(stateData.popup, {
              calendar_error: 'invalid_provider',
            }),
          );
        }

        const client = createGoogleOAuthClient(baseUrl);
        const tokenData = await exchangeGoogleCode(client, code as string);

        // Save calendar integration to storage
        await storage.saveCalendarIntegration({
          userId: stateData.userId,
          provider: 'google',
          accessToken: tokenData.accessToken,
          refreshToken: tokenData.refreshToken || undefined,
          expiresAt: tokenData.expiresAt || undefined,
          email: tokenData.email || undefined,
        });

        // Log audit event
        await storage.createAuditLog({
          eventType: 'calendar_connected',
          userId: stateData.userId,
          ipAddress: req.ip || req.socket?.remoteAddress,
          metadata: {
            provider,
            email: tokenData.email || 'N/A',
          },
          severity: 'info',
        });

        // If sync context exists, attempt to create calendar event immediately
        if (stateData.syncContext) {
          const { caseId, deadline, notes, priority, isAllDay } = stateData.syncContext;
          
          try {
            // Get case data for event details
            const caseData = await storage.getCase(caseId, stateData.userId);
            
            if (!caseData) {
              console.error(`Case ${caseId} not found for auto-sync`);
              return res.redirect(
                buildCalendarOAuthReturnUrl(stateData.popup, {
                  calendar_connected: provider,
                  sync_error: 'case_not_found',
                }),
              );
            }

            // Create calendar event with retry logic
            const maxRetries = 3;
            let lastError: any = null;
            
            for (let attempt = 1; attempt <= maxRetries; attempt++) {
              try {
                const result = await createCalendarEvent(
                  stateData.userId,
                  {
                    caseId,
                    title: caseData.title,
                    clientName: caseData.clientName,
                    matterReference: caseData.matterReference || undefined,
                    deadline: new Date(deadline),
                    notes: notes || undefined,
                    priority: priority || 'normal',
                    isAllDay: isAllDay || false,
                  },
                  storage
                );

                if (!result.success) {
                  throw new Error(result.error || 'Calendar event creation failed');
                }

                // Save calendar event to database
                if (result.eventId) {
                  await storage.createCalendarEvent({
                    caseId,
                    userId: stateData.userId,
                    provider: 'google',
                    providerEventId: result.eventId,
                    eventType: 'deadline',
                  });
                }

                // Update case to mark as synced
                await storage.updateCase(caseId, {
                  syncToCalendar: true,
                }, stateData.userId);

                // Log successful sync
                await storage.createAuditLog({
                  eventType: 'calendar_event_created',
                  userId: stateData.userId,
                  caseId,
                  ipAddress: req.ip || req.socket?.remoteAddress,
                  metadata: {
                    provider,
                    eventTitle: `${caseData.clientName} - ${caseData.caseType}`,
                    deadline: deadline,
                    autoSync: true,
                  },
                  severity: 'info',
                });

                // Success! Redirect to case page with success message
                return res.redirect(
                  buildCalendarOAuthReturnUrl(stateData.popup, {
                    calendar_connected: provider,
                    sync_success: 'true',
                    case_id: caseId,
                  }),
                );
              } catch (error: any) {
                lastError = error;
                console.error(`Calendar event creation attempt ${attempt}/${maxRetries} failed:`, error);
                
                // Exponential backoff: wait before retry
                if (attempt < maxRetries) {
                  await new Promise(resolve => setTimeout(resolve, Math.pow(2, attempt) * 1000));
                }
              }
            }

            // All retries failed
            console.error(`Calendar event creation failed after ${maxRetries} attempts:`, lastError);
            return res.redirect(
              buildCalendarOAuthReturnUrl(stateData.popup, {
                calendar_connected: provider,
                sync_error: 'event_creation_failed',
                case_id: caseId,
              }),
            );
          } catch (error: any) {
            console.error('Auto-sync error:', error);
            return res.redirect(
              buildCalendarOAuthReturnUrl(stateData.popup, {
                calendar_connected: provider,
                sync_error: 'unknown',
                case_id: caseId,
              }),
            );
          }
        }

        res.redirect(
          buildCalendarOAuthReturnUrl(stateData.popup, {
            calendar_connected: provider,
          }),
        );
      } catch (error: any) {
        console.error(`OAuth token exchange failed for ${provider}:`, error);
        const rawMessage =
          error instanceof Error ? error.message : 'token_exchange_failed';
        const calendarError =
          provider === 'outlook'
            ? mapMicrosoftOAuthErrorCode(rawMessage)
            : 'token_exchange_failed';
        res.redirect(
          buildCalendarOAuthReturnUrl(stateData.popup, {
            calendar_error: calendarError,
          }),
        );
      }
    } catch (error) {
      next(error);
    }
  });

  // Get user's calendar connections (list format)
  // In-app calendar: the signed-in user's own events, read live from their
  // connected Google and Outlook calendars. Nothing is stored; the response is
  // never cached. Meetings LegalNote is set to join carry their matter and status.
  app.get("/api/calendar/view", isAuthenticated, pollingLimiter, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const from = new Date(String(req.query.from || ""));
      const to = new Date(String(req.query.to || ""));
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) {
        return res.status(400).json({ message: "Give a valid from and to." });
      }
      if (to.getTime() - from.getTime() > CALENDAR_VIEW_MAX_DAYS * 86_400_000) {
        return res.status(400).json({ message: `Ask for ${CALENDAR_VIEW_MAX_DAYS} days or fewer.` });
      }

      const result = await getCalendarViewEvents(userId, storage, getCanonicalBaseUrl(req), from, to);
      for (const f of result.failed) {
        if (!f.needsReconnect) console.warn(`[CALENDAR_VIEW] ${f.provider} could not be read for user ${userId}: ${f.error.slice(0, 200)}`);
      }

      // Link events to LegalNote's own scheduled meetings (same user only).
      const meetings = (await storage.getScheduledMeetingsByUser(userId)).filter(
        (m) => m.status !== "cancelled" && m.startTime >= new Date(from.getTime() - 86_400_000) && m.startTime <= to,
      );
      const byEvent = new Map(meetings.map((m) => [`${m.calendarProvider}:${m.calendarEventId}`, m]));
      const matterTitles = new Map<string, string | null>();
      for (const caseId of Array.from(new Set(meetings.map((m) => m.caseId).filter((id): id is string => !!id)))) {
        const matter = await storage.getCase(caseId, userId);
        matterTitles.set(caseId, matter?.title ?? null);
      }
      const events = result.events.map((ev) => {
        const m = byEvent.get(ev.id);
        if (!m) return ev;
        return {
          ...ev,
          legalnote: {
            scheduledMeetingId: m.id,
            caseId: m.caseId ?? null,
            matterTitle: m.caseId ? matterTitles.get(m.caseId) ?? null : null,
            autoRecordEnabled: m.autoRecordEnabled,
            consentStatus: m.consentStatus,
            botStatus: m.botStatus ?? null,
          },
        };
      });

      const body: CalendarViewResponse = {
        events,
        providers: result.providers,
        failed: result.failed.map(({ provider, needsReconnect }) => ({ provider, needsReconnect })),
        connected: result.connected,
      };
      res.set("Cache-Control", "private, no-store");
      res.json(body);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/calendar/connections", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const connections = await storage.getUserCalendarIntegrations(userId);
      
      // Return safe data (don't expose tokens)
      const safeConnections = connections.map(conn => ({
        provider: conn.provider,
        email: conn.email,
        connectedAt: conn.connectedAt,
        isExpired: conn.expiresAt ? new Date(conn.expiresAt) < new Date() : false,
      }));
      
      res.json(safeConnections);
    } catch (error) {
      next(error);
    }
  });

  // Get user's OAuth connections (object format for Settings UI)
  app.get("/api/oauth/connections", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const providers = await getConnectedProviders(userId, storage);
      res.json(providers);
    } catch (error) {
      next(error);
    }
  });

  // OAuth configuration diagnostic endpoint (shows exact redirect URIs needed)
  app.get("/api/calendar/oauth-config", isAuthenticated, async (req: any, res, next) => {
    try {
      const baseUrl = getCanonicalBaseUrl(req);
      const microsoftDiagnostics = diagnoseMicrosoftCredentials();
      let outlookAdminConsentUrl: string | null = null;
      if (microsoftDiagnostics.configured && !microsoftDiagnostics.issue) {
        try {
          outlookAdminConsentUrl = getMicrosoftAdminConsentUrl(baseUrl);
        } catch {
          outlookAdminConsentUrl = null;
        }
      }

      const config = {
        baseUrl,
        redirectUris: {
          google: `${baseUrl}/api/calendar/callback/google`,
          googleLogin: `${baseUrl}/api/auth/google/callback`,
          outlook: `${baseUrl}/api/calendar/callback/outlook`,
        },
        instructions: {
          google: {
            step1: "Go to Google Cloud Console: https://console.cloud.google.com/apis/credentials",
            step2: "Select your OAuth 2.0 Client ID (the same one used for login)",
            step3: `Add this calendar redirect URI to 'Authorized redirect URIs': ${baseUrl}/api/calendar/callback/google`,
            step4: "Note: this is separate from the login URI (/api/auth/google/callback). Both must be listed if you use both features.",
            step5: "Click Save and wait a few minutes for Google to propagate changes",
          },
          outlook: {
            step1: "Go to Azure Portal → App registrations → your Microsoft app",
            step2: "Open Certificates & secrets → New client secret → copy the Value immediately (not the Secret ID)",
            step3: `Set MICROSOFT_CLIENT_SECRET (or MICROSOFT_LOGIN_CLIENT_SECRET) to that Value in your deployment secrets`,
            step4: "Open Authentication → Redirect URIs",
            step5: `Add this redirect URI: ${baseUrl}/api/calendar/callback/outlook`,
            step6: "Under API permissions, grant Calendars.ReadWrite, User.Read, and offline_access (with admin consent if required)",
            step7:
              "If users see 'Approval required', your firm's Microsoft 365 administrator must grant admin consent using the admin consent URL below (or approve the user's access request in Entra ID).",
          },
        },
        outlookAdminConsentUrl,
        status: {
          googleConfigured: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
          outlookConfigured: microsoftDiagnostics.configured && !microsoftDiagnostics.issue,
          outlookSecretSource: microsoftDiagnostics.secretSource,
          outlookIssue: microsoftDiagnostics.issue,
          outlookIssueDetail: microsoftDiagnostics.issueDetail,
        },
      };

      res.json(config);
    } catch (error) {
      next(error);
    }
  });

  // Disconnect calendar
  app.delete("/api/calendar/disconnect/:provider", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const provider = req.params.provider;

      if (provider !== 'google' && provider !== 'outlook') {
        return res.status(400).json({ message: "Invalid provider. Only 'google' and 'outlook' are supported" });
      }

      await storage.deleteCalendarIntegration(userId, provider);

      // Log audit event
      await storage.createAuditLog({
        eventType: 'calendar_disconnected',
        userId,
        ipAddress: req.ip || req.socket?.remoteAddress,
        metadata: {
          provider,
        },
        severity: 'info',
      });

      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  });

  // Legacy calendar status route (will be deprecated - use /api/oauth/connections instead)
  app.get("/api/calendar/status", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const providers = await getConnectedProviders(userId, storage);
      res.json(providers);
    } catch (error: any) {
      next(error);
    }
  });

  app.post("/api/cases/:id/sync-calendar", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { provider, notes, priority, isAllDay } = req.body;

      console.log('[SYNC] Calendar sync requested:', {
        caseId: req.params.id,
        userId,
        provider,
        hasNotes: !!notes,
        priority,
        isAllDay,
      });

      if (!provider || !['google', 'outlook'].includes(provider)) {
        return res.status(400).json({ message: "Invalid provider. Supported: 'google', 'outlook'" });
      }

      // Get case and verify access
      const caseData = await storage.getCase(req.params.id, userId);
      if (!caseData) {
        return res.status(404).json({ message: "Case not found" });
      }

      console.log('[SYNC] Case found:', {
        caseId: req.params.id,
        deadline: caseData.deadline?.toISOString(),
      });

      // Check if case has a deadline
      if (!caseData.deadline) {
        return res.status(400).json({ message: "Case must have a deadline to sync to calendar" });
      }

      // Prepare event data with notes, priority, and isAllDay flag
      const eventData = {
        caseId: req.params.id,
        title: caseData.title,
        clientName: caseData.clientName,
        matterReference: caseData.matterReference || undefined,
        deadline: new Date(caseData.deadline),
        notes: notes || caseData.textNotes || undefined,
        priority: priority || caseData.priority || 'normal',
        isAllDay: isAllDay !== undefined ? isAllDay : false,
      };

      // Check if event already exists for this provider
      const existingEvent = await storage.getCalendarEventByProvider(req.params.id, userId, provider);

      let result: { success: boolean; eventId?: string; error?: string; provider?: string };
      
      // Handle Outlook calendar sync
      if (provider === 'outlook') {
        const outlookIntegration = await storage.getCalendarIntegration(userId, 'outlook');

        if (!outlookIntegration || !outlookIntegration.accessToken || outlookIntegration.accessToken === 'replit-managed') {
          return res.status(400).json({ message: "Outlook calendar is not connected. Please connect via Settings." });
        }

        const { ensureFreshOutlookToken } = await import('./oauth');
        const baseUrl = getCanonicalBaseUrl(req);
        const accessToken = await ensureFreshOutlookToken(storage, userId, baseUrl);

        const { Client } = await import('@microsoft/microsoft-graph-client');
        const { computeReminderSchedule } = await import('./reminderScheduler');
        const graphClient = Client.initWithMiddleware({
          authProvider: { getAccessToken: async () => accessToken },
        });

        const deadlineDate = eventData.deadline;
        const { minutesBefore } = computeReminderSchedule({
          deadline: deadlineDate,
          isAllDay: eventData.isAllDay || false,
          priority: eventData.priority || 'normal',
        });

        const event: any = {
          subject: `Deadline: ${caseData.title}`,
          body: {
            contentType: 'Text',
            content: `LegalNote Case Deadline\n\nCase: ${caseData.title}\nClient: ${caseData.clientName}${eventData.notes ? `\n\nNotes: ${eventData.notes}` : ''}\n\nCase ID: ${req.params.id}\nCreated by LegalNote`,
          },
          isReminderOn: true,
          reminderMinutesBeforeStart: minutesBefore[0] || 15,
        };

        if (eventData.isAllDay) {
          const dateStr = deadlineDate.toISOString().split('T')[0];
          event.isAllDay = true;
          event.start = { dateTime: `${dateStr}T00:00:00`, timeZone: 'Europe/London' };
          event.end = { dateTime: `${dateStr}T23:59:59`, timeZone: 'Europe/London' };
        } else {
          const endDate = new Date(deadlineDate.getTime() + 60 * 60 * 1000);
          event.start = { dateTime: deadlineDate.toISOString(), timeZone: 'Europe/London' };
          event.end = { dateTime: endDate.toISOString(), timeZone: 'Europe/London' };
        }

        try {
          let outlookEventId: string | undefined;

          if (existingEvent) {
            await graphClient.api(`/me/events/${existingEvent.providerEventId}`).patch(event);
            outlookEventId = existingEvent.providerEventId;
            await storage.updateCalendarEvent(existingEvent.id, { lastUpdatedAt: new Date() });
          } else {
            const response = await graphClient.api('/me/events').post(event);
            outlookEventId = response.id;
          }

          if (outlookEventId && !existingEvent) {
            await storage.createCalendarEvent({
              caseId: req.params.id,
              userId,
              provider: 'outlook',
              providerEventId: outlookEventId,
              eventType: 'deadline',
              title: `Deadline: ${caseData.title}`,
              deadline: deadlineDate,
              isAllDay: eventData.isAllDay || false,
            });

            await storage.updateCase(req.params.id, {
              calendarSyncStatus: 'synced',
              calendarEventId: outlookEventId,
              calendarProvider: 'outlook',
            });
          }

          result = { success: true, eventId: outlookEventId, provider: 'outlook' };
        } catch (outlookError: any) {
          console.error('[SYNC] Outlook Graph API error:', outlookError);
          result = { success: false, error: outlookError.message, provider: 'outlook' };
        }
      }
      // Handle Google calendar sync via user OAuth
      else if (provider === 'google') {
        const googleIntegration = await storage.getCalendarIntegration(userId, 'google');
        if (!googleIntegration?.accessToken || googleIntegration.accessToken === 'replit-managed') {
          return res.status(400).json({ message: "Google Calendar is not connected. Please connect via Settings." });
        }

        if (existingEvent) {
          result = await updateCalendarEvent(userId, existingEvent.providerEventId, eventData, storage);
          if (result.success) {
            await storage.updateCalendarEvent(existingEvent.id, { lastUpdatedAt: new Date() });
          }
        } else {
          result = await createCalendarEvent(userId, eventData, storage);
          if (result.success && result.eventId) {
            await storage.createCalendarEvent({
              caseId: req.params.id,
              userId: userId,
              provider: 'google',
              providerEventId: result.eventId,
              eventType: 'deadline',
            });
          }
        }
      }

      if (result.success) {
        console.log('[SYNC] ✅ Calendar sync successful');
        // Update case to mark calendar sync enabled
        await storage.updateCase(req.params.id, { syncToCalendar: true }, userId);

        await logAuditEvent(userId, "calendar_synced", {
          caseId: req.params.id,
          metadata: { provider, action: existingEvent ? 'update' : 'create' },
          req,
        });

        res.json({ success: true, provider: result.provider });
      } else {
        console.error('[SYNC] ❌ Calendar sync failed:', result.error);
        await logAuditEvent(userId, "calendar_sync_failed", {
          caseId: req.params.id,
          metadata: { provider, error: result.error },
          req,
        });

        // Check if this is an OAuth token expiry issue
        const isTokenExpired = isCalendarTokenExpiredError(result.error);

        if (isTokenExpired) {
          // Don't delete the connection - just inform user they need to reconnect
          // User can manually reconnect in Settings to get fresh tokens
          res.status(401).json({ 
            success: false, 
            message: "Your calendar connection has expired. Please go to Settings and reconnect your calendar.",
            error: 'token_expired',
            requiresReconnect: true,
          });
        } else {
          res.status(500).json({ 
            success: false, 
            message: "Failed to sync to calendar",
            error: result.error 
          });
        }
      }
    } catch (error: any) {
      console.error('[SYNC] ❌ Exception during sync:', error);
      next(error);
    }
  });

  app.delete("/api/cases/:id/unsync-calendar", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { provider } = req.body;

      if (provider && !['google', 'outlook'].includes(provider)) {
        return res.status(400).json({ message: "Invalid provider. Supported: 'google', 'outlook'" });
      }

      // Get case and verify access
      const caseData = await storage.getCase(req.params.id, userId);
      if (!caseData) {
        return res.status(404).json({ message: "Case not found" });
      }

      // Get calendar events for this case
      const events = await storage.getCalendarEventsByCase(req.params.id, userId);
      
      // Filter by provider if specified
      const eventsToDelete = provider 
        ? events.filter(e => e.provider === provider)
        : events;

      // Delete events from calendars and database
      for (const event of eventsToDelete) {
        if (event.provider === 'outlook') {
          const del = await deleteOutlookCalendarEvent(
            userId,
            event.providerEventId,
            storage,
            getCanonicalBaseUrl(req),
          );
          if (!del.success) {
            console.warn('[UNSYNC] Outlook delete failed:', del.error);
          }
        } else {
          await deleteCalendarEvent(userId, event.providerEventId, storage);
        }
        await storage.deleteCalendarEvent(event.id);
      }

      // Update case to mark calendar sync disabled if all events deleted
      const remainingEvents = await storage.getCalendarEventsByCase(req.params.id, userId);
      if (remainingEvents.length === 0) {
        await storage.updateCase(req.params.id, { syncToCalendar: false }, userId);
      }

      res.json({ success: true, deletedCount: eventsToDelete.length });
    } catch (error: any) {
      next(error);
    }
  });

  // Log document export/download events
  app.post("/api/cases/:id/audit/track-change", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { action, documentId, changes } = req.body;

      if (!action || !Array.isArray(changes) || changes.length === 0) {
        return res.status(400).json({ message: "action and a non-empty changes array are required" });
      }

      const caseData = await storage.getCase(req.params.id, userId);
      if (!caseData) {
        return res.status(404).json({ message: "Case not found" });
      }

      const TEXT_CAP = 1000;
      for (const change of changes) {
        const rawText = typeof change.text === 'string' ? change.text : '';
        const fullLength = rawText.length;
        const truncated = fullLength > TEXT_CAP;
        const text = truncated ? rawText.slice(0, TEXT_CAP) : rawText;

        await logAuditEvent(userId, "track_change_action", {
          caseId: req.params.id,
          documentId: documentId || undefined,
          metadata: {
            action,
            changeId: change.changeId || null,
            changeType: change.changeType || null,
            text,
            author: change.author || null,
            changeTimestamp: change.changeTimestamp || null,
            ...(truncated ? { truncated: true, fullLength } : {}),
          },
          req,
        });
      }

      res.json({ success: true, loggedCount: changes.length });
    } catch (error: any) {
      next(error);
    }
  });

  app.post("/api/cases/:id/audit/export", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { format, documents: exportedDocs } = req.body;
      
      // Verify user has access to the case
      const caseData = await storage.getCase(req.params.id, userId);
      if (!caseData) {
        return res.status(404).json({ message: "Case not found" });
      }

      await logAuditEvent(userId, "documents_exported", {
        caseId: req.params.id,
        metadata: { 
          format: format || 'pdf',
          documents: exportedDocs || [],
          documentCount: exportedDocs?.length || 0,
        },
        req,
      });
      
      // Track document versions exported (for client version tracking)
      const allCaseDocuments = await storage.getActiveDocumentsByCase(req.params.id, userId);
      // A4: Verify document integrity before export
      const integrityFailures: string[] = [];
      for (const doc of allCaseDocuments) {
        if (doc.contentHash && doc.contentSignature) {
          const signingKey = process.env.AUDIT_SIGNING_KEY || '';
          if (signingKey) {
            const expectedSig = crypto.createHmac('sha256', signingKey)
              .update(doc.contentHash)
              .digest('hex');
            if (doc.contentSignature !== expectedSig) {
              integrityFailures.push(doc.id);
              await logAuditEvent(userId, "document_integrity_failure", {
                caseId: req.params.id,
                documentId: doc.id,
                metadata: {
                  context: "export",
                  hashValid: true,
                  signatureValid: false,
                },
                severity: "critical",
              });
            }
          }
        }
      }

      if (integrityFailures.length > 0) {
        return res.status(422).json({
          message: "Export blocked: document integrity verification failed",
          failedDocumentIds: integrityFailures,
        });
      }
      for (const doc of allCaseDocuments) {
        if ((exportedDocs || []).includes(doc.type)) {
          await storage.createClientVersionTracking({
            documentId: doc.id,
            sentToClient: true,
            sentAt: new Date(),
            sentBy: userId,
            sentMethod: 'download',
            amendmentReason: null,
            versionChangeWarned: false,
          });
        }
      }
      
      res.json({ success: true });
    } catch (error: any) {
      next(error);
    }
  });

  app.get("/api/cases/:id/audit/verify-chain", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;

      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) return res.status(404).json({ message: "Case not found" });

      const entries = await storage.getAuditLogsByCase(caseId);
      const { getAuditSigningKey, verifyAuditChainEntries } = await import("./services/auditChain");
      const signingKey = getAuditSigningKey();
      const { chainIntact, failedEntryIds } = verifyAuditChainEntries(entries, signingKey);

      res.json({
        caseId,
        totalEntries: entries.length,
        chainIntact,
        failedEntryIds,
        verifiedAt: new Date().toISOString(),
      });
    } catch (error: any) {
      next(error);
    }
  });

  app.get("/api/cases/:id/consent/verify", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const caseId = req.params.id;

      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) return res.status(404).json({ message: "Case not found" });

      const { verifyCaseConsentSealing } = await import("./services/assertSealedConsent");
      const result = await verifyCaseConsentSealing(caseId);

      res.json({
        caseId,
        ...result,
        verifiedAt: new Date().toISOString(),
      });
    } catch (error: any) {
      next(error);
    }
  });

  // ============================================
  // Recall.ai Video Conferencing Integration
  // ============================================
  
  // Check if Recall.ai is configured
  app.get("/api/recall/status", isAuthenticated, async (req: any, res, next) => {
    try {
      const { recallService } = await import("./services/recallService");
      const userId = req.user.claims.sub;
      
      const connection = await storage.getRecallConnection(userId);
      const isConfigured = recallService.isConfigured();
      
      res.json({
        configured: isConfigured,
        connected: connection?.status === 'active',
        connection: connection ? {
          status: connection.status,
          connectedAt: connection.connectedAt,
          lastSyncAt: connection.lastSyncAt,
        } : null,
      });
    } catch (error) {
      next(error);
    }
  });
  
  // Connect to Recall.ai (validate API key and create connection)
  app.post("/api/recall/connect", isAuthenticated, async (req: any, res, next) => {
    try {
      const { recallService } = await import("./services/recallService");
      const userId = req.user.claims.sub;
      
      const result = await recallService.validateConnection(userId);
      
      if (result.valid) {
        await storage.createAuditLog({
          eventType: 'recall_connected',
          userId,
          ipAddress: req.ip || req.socket?.remoteAddress,
          metadata: { message: result.message },
          severity: 'info',
        });
      }
      
      res.json(result);
    } catch (error) {
      next(error);
    }
  });
  
  // Disconnect from Recall.ai
  app.delete("/api/recall/disconnect", isAuthenticated, async (req: any, res, next) => {
    try {
      const { recallService } = await import("./services/recallService");
      const userId = req.user.claims.sub;
      
      await recallService.disconnectUser(userId);
      
      await storage.createAuditLog({
        eventType: 'recall_disconnected',
        userId,
        ipAddress: req.ip || req.socket?.remoteAddress,
        metadata: {},
        severity: 'info',
      });
      
      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  });
  
  // List available meetings for import
  app.get("/api/recall/meetings", isAuthenticated, async (req: any, res, next) => {
    try {
      const { recallService } = await import("./services/recallService");
      const userId = req.user.claims.sub;
      
      // Check if user is connected
      const connection = await storage.getRecallConnection(userId);
      if (!connection || connection.status !== 'active') {
        return res.status(400).json({ message: "Not connected to Recall.ai" });
      }
      
      const meetings = await recallService.getImportableMeetings(userId);
      res.json(meetings);
    } catch (error) {
      next(error);
    }
  });
  
  // Get user's meeting imports
  app.get("/api/recall/imports", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const imports = await storage.getMeetingImportsByUser(userId);
      res.json(imports);
    } catch (error) {
      next(error);
    }
  });
  
  // Start importing a meeting
  app.post("/api/recall/import", isAuthenticated, async (req: any, res, next) => {
    try {
      const { recallService } = await import("./services/recallService");
      const userId = req.user.claims.sub;
      const { botId, caseId, preConsentEmailId } = req.body;
      // SECURITY: Never trust client-provided consentConfirmed - always verify server-side
      
      if (!botId) {
        return res.status(400).json({ message: "Bot ID is required" });
      }
      
      // Check if user is connected
      const connection = await storage.getRecallConnection(userId);
      if (!connection || connection.status !== 'active') {
        return res.status(400).json({ message: "Not connected to Recall.ai" });
      }
      
      // Verify case access if provided
      if (caseId) {
        const caseData = await storage.getCase(caseId, userId);
        if (!caseData) {
          return res.status(404).json({ message: "Case not found" });
        }
      }
      
      // Server-side consent verification from pre-consent email acknowledgement
      let hasValidConsent = false;
      if (preConsentEmailId) {
        const consentEmail = await storage.getPreConsentEmail(preConsentEmailId);
        if (consentEmail && consentEmail.consentAcknowledged && consentEmail.userId === userId) {
          hasValidConsent = true;
        }
      }
      
      // Start the import with server-verified consent status
      const meetingImport = await recallService.startMeetingImport(
        userId,
        botId,
        caseId,
        hasValidConsent, // Only true if we verified server-side
        preConsentEmailId
      );
      
      await storage.createAuditLog({
        eventType: 'meeting_import_started',
        userId,
        caseId: caseId || undefined,
        ipAddress: req.ip || req.socket?.remoteAddress,
        metadata: {
          botId,
          platform: meetingImport.meetingPlatform,
          consentVerified: hasValidConsent,
          preConsentEmailId: preConsentEmailId || null,
        },
        severity: 'info',
      });
      
      res.json(meetingImport);
    } catch (error) {
      next(error);
    }
  });
  
  // Get import status
  app.get("/api/recall/import/:importId", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const importData = await storage.getMeetingImport(req.params.importId);
      
      if (!importData || importData.userId !== userId) {
        return res.status(404).json({ message: "Import not found" });
      }
      
      res.json(importData);
    } catch (error) {
      next(error);
    }
  });
  
  // Process a bot recording import (download from Recall.ai and trigger AI pipeline)
  app.post("/api/recall/import/:importId/process", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { importId } = req.params;

      const importRecord = await storage.getMeetingImport(importId);
      if (!importRecord || importRecord.userId !== userId) {
        return res.status(404).json({ message: "Import not found" });
      }
      // Filing a recording to a matter starts processing on its own, so a second request
      // seconds later (dashboard, matter page) finds it already underway or done. That is
      // the outcome the caller asked for: answer success rather than an error toast.
      if (importRecord.status === 'transcribing' || importRecord.status === 'completed') {
        return res.json({ message: "Processing already started", importId, alreadyStarted: true });
      }
      if (!['live', 'pending', 'failed'].includes(importRecord.status)) {
        return res.status(400).json({ message: `This recording is already ${importRecord.status} and cannot be re-processed.` });
      }
      if (!importRecord.recallBotId) {
        return res.status(400).json({ message: "No bot ID on this import" });
      }

      const {
        isUserCancelledImportMessage,
        isConsentDeclinedImportMessage,
      } = await import("@shared/liveBotLifecycle");
      if (
        isUserCancelledImportMessage(importRecord.errorMessage) ||
        isConsentDeclinedImportMessage(importRecord.errorMessage) ||
        importRecord.botStatus === 'left_user_cancelled' ||
        importRecord.botStatus === 'left_consent_declined'
      ) {
        const { reconcileTerminalMeetingImport } = await import("./services/recallProcessing");
        await reconcileTerminalMeetingImport(importRecord);
        return res.status(400).json({
          message: importRecord.errorMessage || "This meeting was not captured and cannot be processed.",
        });
      }

      const botNotDone = importRecord.botStatus && !['done', 'recording_done', 'call_ended', 'fatal'].includes(importRecord.botStatus);
      if (importRecord.status === 'live' && botNotDone) {
        return res.status(400).json({ message: "LegalNote is still in the meeting. Processing will start automatically when it finishes." });
      }

      await storage.updateMeetingImport(importId, { status: 'pending' });
      const fresh = await storage.getMeetingImport(importId);

      const { processBotRecording } = await import("./services/recallProcessing");
      processBotRecording(fresh!).catch((err) => {
        console.error('[ManualProcess] processBotRecording error:', err.message);
      });

      res.json({ message: "Processing started", importId });
    } catch (error) {
      next(error);
    }
  });
  
  // Get the active/live import for a case (used by case detail page to show processing banner)
  app.get("/api/cases/:caseId/live-import", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { caseId } = req.params;
      const imports = await storage.getMeetingImportsByCase(caseId, userId);
      // Return the most recent active import first
      const active = imports.find(i => ['live', 'pending', 'transcribing', 'failed'].includes(i.status));
      if (active) {
        // Auto-resolve stuck imports once the case already has documents or a transcript
        if (['transcribing', 'pending', 'live'].includes(active.status)) {
          const docs = await storage.getDocumentsByCase(caseId, userId);
          const hasDocs = docs && docs.length > 0;
          let hasTranscript = false;
          if (!hasDocs) {
            try {
              const t = await storage.getTranscriptByCase(caseId, userId);
              hasTranscript = !!t?.content;
            } catch {
              hasTranscript = false;
            }
          }
          if (hasDocs || hasTranscript) {
            await storage.updateMeetingImport(active.id, { status: 'completed' });
            return res.json(null);
          }
        }
        return res.json({
          importId: active.id,
          botId: active.recallBotId,
          status: active.status,
          botStatus: active.botStatus,
          errorMessage: active.errorMessage,
          createdAt: active.createdAt,
          consentMode: active.consentMode || 'pre_confirmed',
          consentConfirmed: active.consentConfirmed,
        });
      }
      // Also return clearly-ended imports where in-meeting consent is still unresolved
      // (transcribing → completed → failed) so the banner persists until consent is confirmed.
      // 'pending' is excluded: it's shown via the generic live-import banner which has
      // its own processing prompt, and the consent banner only appears once session has ended.
      const pendingConsentCompleted = imports.find(
        i => ['transcribing', 'completed', 'failed'].includes(i.status) && (i.consentMode || 'pre_confirmed') === 'in_meeting' && !i.consentConfirmed
      );
      if (pendingConsentCompleted) {
        return res.json({
          importId: pendingConsentCompleted.id,
          botId: pendingConsentCompleted.recallBotId,
          status: pendingConsentCompleted.status,
          botStatus: pendingConsentCompleted.botStatus,
          errorMessage: pendingConsentCompleted.errorMessage,
          createdAt: pendingConsentCompleted.createdAt,
          consentMode: pendingConsentCompleted.consentMode || 'pre_confirmed',
          consentConfirmed: pendingConsentCompleted.consentConfirmed,
        });
      }
      res.json(null);
    } catch (error) {
      next(error);
    }
  });

  // Link import to a case
  app.patch("/api/recall/import/:importId/link-case", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { caseId } = req.body;
      
      if (!caseId) {
        return res.status(400).json({ message: "Case ID is required" });
      }
      
      const importData = await storage.getMeetingImport(req.params.importId);
      if (!importData || importData.userId !== userId) {
        return res.status(404).json({ message: "Import not found" });
      }
      
      // Verify case access
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) {
        return res.status(404).json({ message: "Case not found" });
      }
      
      await storage.updateMeetingImport(importData.id, { caseId });
      
      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  });

  // Get all unassigned meeting imports (awaiting matter assignment)
  app.get("/api/recall/imports/unassigned", isAuthenticated, pollingLimiter, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const imports = await storage.getUnassignedMeetingImports(userId);
      const views = await toAssignableRecordings(userId, imports);
      res.json(views);
    } catch (error) {
      next(error);
    }
  });

  // Incomplete video-bot imports for recovery-style prompt on app load
  app.get("/api/recall/imports/incomplete", isAuthenticated, pollingLimiter, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const imports = await storage.getMeetingImportsByUser(userId);
      const incompleteStatuses = new Set([
        "live",
        "pending",
        "downloading",
        "transcribing",
        "awaiting_assignment",
        "failed",
      ]);
      // "downloading"/"transcribing" are healthy, self-driving background states
      // (the job queue is already working on them) - only surface them here if
      // they've been running far longer than even a long recording should take,
      // so a genuinely stuck/orphaned job is still recoverable without the
      // "unprocessed recording" prompt reappearing on every login for a normal
      // multi-hour transcription that's progressing fine.
      const activeProcessingStatuses = new Set(["downloading", "transcribing"]);
      const stuckProcessingCutoff = Date.now() - 3 * 60 * 60 * 1000; // 3 hours
      const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
      const incomplete = imports.filter((i) => {
        if (!incompleteStatuses.has(i.status) || !i.recallBotId) return false;
        if (new Date(i.createdAt).getTime() < cutoff) return false;
        if (activeProcessingStatuses.has(i.status)) {
          const startedAt = new Date(i.importedAt ?? i.createdAt).getTime();
          return startedAt < stuckProcessingCutoff;
        }
        return true;
      });

      const caseIds = Array.from(
        new Set(incomplete.map((i) => i.caseId).filter((id): id is string => !!id)),
      );
      const caseTitleById = new Map<string, string>();
      await Promise.all(
        caseIds.map(async (caseId) => {
          const c = await storage.getCase(caseId, userId);
          if (c?.title) caseTitleById.set(caseId, c.title);
        }),
      );

      const assignable = await toAssignableRecordings(userId, incomplete);
      const assignableById = new Map(assignable.map((view) => [view.id, view]));

      res.json(
        incomplete.map((i) => {
          const view = assignableById.get(i.id);
          return {
            importId: i.id,
            botId: i.recallBotId,
            caseId: i.caseId,
            caseTitle: i.caseId ? caseTitleById.get(i.caseId) || null : null,
            status: i.status,
            botStatus: i.botStatus,
            meetingTitle: i.meetingTitle,
            meetingPlatform: i.meetingPlatform,
            meetingUrl: i.meetingUrl,
            createdAt: i.createdAt,
            consentMode: i.consentMode || "pre_confirmed",
            consentConfirmed: i.consentConfirmed,
            errorMessage: i.errorMessage,
            durationSeconds: view?.durationSeconds ?? i.durationSeconds ?? null,
            meetingStartTime: view?.meetingStartTime ?? null,
            participantNames: view?.participantNames ?? [],
            participantCount: view?.participantCount ?? 0,
            hasAudio: view?.hasAudio ?? false,
            suggestedMatter: view?.suggestedMatter ?? null,
          };
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  // Preview audio for a recording that is still awaiting a matter. Range requests let the player scrub.
  app.get("/api/recall/import/:importId/audio", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const importData = await storage.getMeetingImport(req.params.importId);
      if (!importData || importData.userId !== userId) {
        return res.status(404).json({ message: "Import not found" });
      }
      if (importData.status !== "awaiting_assignment") {
        return res.status(400).json({ message: "Preview is only available before this recording is assigned" });
      }
      if (!importData.audioStoragePath) {
        return res.status(404).json({ message: "No audio stored for this recording" });
      }

      const contentType = importData.audioStoragePath.endsWith(".mp4") ? "video/mp4" : "audio/mpeg";
      const objectStorageService = new ObjectStorageService();
      await objectStorageService.downloadObject(importData.audioStoragePath, res, 300, { contentType });
    } catch (error) {
      next(error);
    }
  });

  // Assign an unassigned meeting import to a matter and trigger processing
  // Supports: { caseId } to link to existing case, or { createCase: true, caseData: { title, clientName } } to create a new matter inline
  app.post("/api/recall/import/:importId/assign", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { caseId: bodyExistingCaseId, recordingType, createCase: shouldCreateCase, caseData: newCaseData } = req.body;

      if (!shouldCreateCase && !bodyExistingCaseId) {
        return res.status(400).json({ message: "Either caseId or createCase with caseData is required" });
      }
      if (shouldCreateCase && (!newCaseData?.title)) {
        return res.status(400).json({ message: "caseData.title is required when createCase is true" });
      }

      const importData = await storage.getMeetingImport(req.params.importId);
      if (!importData || importData.userId !== userId) {
        return res.status(404).json({ message: "Import not found" });
      }

      if (importData.status !== 'awaiting_assignment') {
        return res.status(400).json({ message: "This recording is not awaiting assignment" });
      }

      let caseId = bodyExistingCaseId;

      if (shouldCreateCase) {
        // Create a new matter inline (client or internal/firm)
        const resolvedTitle = (newCaseData?.title || 'Meeting recording').trim();
        const matterKind = normalizeMatterKind(newCaseData?.matterKind);
        const isClientMatter = isClientMatterKind(matterKind);
        const resolvedClientName = (newCaseData?.clientName || '').trim();
        const requestedClientId = typeof newCaseData?.clientId === "string" && newCaseData.clientId
          ? newCaseData.clientId
          : undefined;

        if (isClientMatter && !resolvedClientName && !requestedClientId) {
          return res.status(400).json({ message: "caseData.clientName is required when createCase is true for a client matter" });
        }
        const requestedPracticeArea = typeof newCaseData?.practiceArea === "string"
          ? newCaseData.practiceArea
          : "";
        if (isClientMatter && !(PRACTICE_AREAS as readonly string[]).includes(requestedPracticeArea)) {
          return res.status(400).json({ message: "Practice area is required before the note is produced." });
        }

        // Resolve an existing client when one was picked (don't create a duplicate
        // client record), or verify ownership of a non-client-matter client link.
        let linkedClient: Awaited<ReturnType<typeof storage.getClient>> | undefined;
        if (requestedClientId) {
          linkedClient = await storage.getClient(requestedClientId, userId);
          if (!linkedClient) {
            return res.status(400).json({ message: "Invalid client: not found or not owned by you" });
          }
        }

        let newCase;
        if (isClientMatter) {
          const clientData = linkedClient ?? await storage.createClient({ name: resolvedClientName }, userId);
          newCase = await storage.createCase({
            title: resolvedTitle,
            clientId: clientData.id,
            clientName: clientData.name,
            matterKind: "client",
            instructionStatus: "enquiry",
            practiceArea: requestedPracticeArea as InsertCase["practiceArea"],
            conflictCheckCompleted: false,
            conflictCheckNote: CAPTURE_CONFLICT_DEFERRAL_NOTE,
            status: 'pending',
            priority: 'normal',
            sourceType: 'audio',
          }, userId);
        } else {
          // Non-client matters may optionally link a real client-registry record,
          // purely for cross-matter continuity - never for billing/engagement.
          newCase = await storage.createCase({
            title: resolvedTitle,
            clientId: linkedClient?.id,
            clientName: linkedClient?.name ?? partyLabelForMatterKind(matterKind),
            matterKind,
            hasExternalAttendees: !!newCaseData?.hasExternalAttendees,
            status: 'pending',
            priority: 'normal',
            sourceType: 'audio',
            conflictCheckCompleted: false,
            instructionStatus: 'not_applicable',
          }, userId);
        }
        caseId = newCase.id;
      } else {
        // Verify access to the existing case
        const caseData = await storage.getCase(caseId, userId);
        if (!caseData) {
          return res.status(404).json({ message: "Case not found" });
        }
        if (isClientMatterKind(caseData.matterKind) && !caseData.practiceArea) {
          const requestedPracticeArea = typeof req.body?.practiceArea === "string"
            ? req.body.practiceArea
            : "";
          if (!(PRACTICE_AREAS as readonly string[]).includes(requestedPracticeArea)) {
            return res.status(400).json({ message: "Practice area is required before the note is produced." });
          }
          await storage.updateCase(
            caseId,
            { practiceArea: requestedPracticeArea as InsertCase["practiceArea"] },
            userId,
          );
        }
      }

      const assignedCase = await storage.getCase(caseId, userId);
      const recordingTypeResult = validateRecordingType(
        recordingType || defaultRecordingTypeForMatterKind(assignedCase?.matterKind),
        { matterKind: assignedCase?.matterKind },
      );
      if (!recordingTypeResult.ok) {
        return res.status(400).json({ message: recordingTypeResult.message });
      }
      const resolvedRecordingType = recordingTypeResult.recordingType;

      // Create a meeting session for this recording with all required fields
      // Processing reuses this session, so the recording never lands in an older one.
      let createdSessionId: string;
      try {
        const newSession = await storage.createMeetingSession({
          caseId,
          createdBy: userId,
          recordingType: resolvedRecordingType,
          status: 'pending',
          durationSeconds: importData.durationSeconds || undefined,
        });
        createdSessionId = newSession.id;
        // Number it by when the meeting happened, even before processing runs.
        const { resolveBotMeetingStart } = await import('./services/botRecordingSession');
        await storage.updateMeetingSession(newSession.id, {
          startedAt: await resolveBotMeetingStart(storage, importData),
        });
      } catch (sessionErr) {
        console.error('[Assign] Failed to create meeting session:', sessionErr);
        return res.status(500).json({ message: "Could not add this recording as a session. Nothing was assigned - please try again." });
      }

      // Link the import to the case and mark as pending
      // The processing pipeline reads audioStoragePath to use stored recording rather than re-fetching from Recall
      await storage.updateMeetingImport(importData.id, {
        caseId,
        status: 'pending',
      });

      await storage.createAuditLog({
        eventType: 'meeting_import_assigned',
        userId,
        caseId,
        ipAddress: req.ip || req.socket?.remoteAddress,
        metadata: { importId: importData.id, caseId, recordingType: resolvedRecordingType, sessionId: createdSessionId },
        severity: 'info',
      });

      // Seal prior in-meeting attestation onto the case now that it has a matter ID.
      if (importData.consentConfirmed) {
        const { recordConsentEvent } = await import('./services/recordConsentEvent');
        const wording = consentScriptWording(importData.consentScript as never);
        await recordConsentEvent({
          caseId,
          solicitorId: userId,
          consentGiven: true,
          disclaimerScriptVersion: wording.version,
          disclaimerWordingText: wording.text,
          consentModality: 'verbal_attested',
          lawfulBasis: 'consent',
          recordingPurpose: wording.purpose,
          source: 'recall_assign_prior_attestation',
          req,
          auditMetadataExtras: {
            importId: importData.id,
            sealedOnAssignment: true,
          },
        });
      }

      // Trigger the AI processing pipeline asynchronously
      // The pipeline will use the stored audio at audioStoragePath to avoid relying on Recall URL availability
      const updatedImport = await storage.getMeetingImport(importData.id);
      if (updatedImport) {
        const { processBotRecording } = await import('./services/recallProcessing');
        processBotRecording(updatedImport, { sessionId: createdSessionId }).catch((err: Error) => {
          console.error(`[Assign] Background processing error for import ${importData.id}:`, err.message);
        });
      }

      res.json({ success: true, caseId, importId: importData.id });
    } catch (error) {
      next(error);
    }
  });

  // Discard an unassigned meeting import — GDPR: deletes stored recording from object storage
  app.post("/api/recall/import/:importId/discard", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;

      const importData = await storage.getMeetingImport(req.params.importId);
      if (!importData || importData.userId !== userId) {
        return res.status(404).json({ message: "Import not found" });
      }

      if (importData.status !== 'awaiting_assignment') {
        return res.status(400).json({ message: "Only recordings awaiting assignment can be discarded" });
      }

      const reason = typeof req.body?.reason === "string" ? req.body.reason.trim().replace(/\s+/g, " ") : "";
      if (reason.length < 3 || reason.length > 500) {
        return res.status(400).json({ message: "Write a short reason before deleting this recording." });
      }

      // GDPR: delete the stored recording from object storage BEFORE marking as discarded.
      // This is transactional — if deletion fails we do NOT mark the record discarded and return an error.
      if (importData.audioStoragePath) {
        try {
          const { ObjectStorageService } = await import('./objectStorage');
          const storageService = new ObjectStorageService();
          await storageService.deleteObjectEntity(importData.audioStoragePath);
          console.log(`[Discard] Deleted recording from object storage: ${importData.audioStoragePath}`);
        } catch (deleteErr: any) {
          // Deletion failed — do NOT mark discarded; inform caller so they can retry
          console.error(`[Discard] Storage deletion failed for import ${importData.id}:`, deleteErr.message);
          return res.status(500).json({
            message: 'Could not delete recording from storage - import not discarded. Please try again.',
            retryable: true,
          });
        }
      }

      // Storage deletion confirmed (or there was no file to delete) — now mark as discarded
      await storage.updateMeetingImport(importData.id, {
        status: 'discarded',
        audioStoragePath: null,
        errorMessage: `Discarded before assignment: ${reason}`.slice(0, 2000),
      });

      // No caseId: the recording was never filed on a matter, so the entry
      // is kept against the user and shows in Audit Logs, not on a case file.
      await storage.createAuditLog({
        eventType: 'meeting_import_discarded',
        userId,
        caseId: undefined,
        ipAddress: req.ip || req.socket?.remoteAddress,
        metadata: {
          importId: importData.id,
          audioDeleted: !!importData.audioStoragePath,
          reason,
          unassigned: true,
          meetingTitle: importData.meetingTitle ?? null,
          meetingPlatform: importData.meetingPlatform ?? null,
          meetingStartTime: importData.meetingStartTime
            ? new Date(importData.meetingStartTime).toISOString()
            : null,
          durationSeconds: importData.durationSeconds ?? null,
        },
        severity: 'warning',
      });

      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  });

  // The solicitor is about to read the consent script. Audio before this moment
  // (small talk) is not kept; the consent clip starts here. First press counts.
  // Flag a point from the meeting strip ("Undertaking given", ...). Stamped with server time,
  // placed on the kept audio when the recording is processed, and used by the attendance note.
  app.post("/api/recall/import/:importId/moments", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { isMarkedMomentKind, cleanMomentText, parseMarkedMoments, MAX_MARKED_MOMENTS } = await import("@shared/markedMoments");
      const importData = await storage.getMeetingImport(req.params.importId);
      if (!importData || importData.userId !== userId) {
        return res.status(404).json({ message: "Recording not found" });
      }
      if (importData.status !== "live") {
        return res.status(409).json({ message: "This meeting has finished, so points can no longer be flagged." });
      }
      const kind = req.body?.kind;
      if (!isMarkedMomentKind(kind)) {
        return res.status(400).json({ message: "Unknown kind of point" });
      }
      const text = cleanMomentText(req.body?.text);
      if (kind === "note" && !text) {
        return res.status(400).json({ message: "Type a note first" });
      }
      if (parseMarkedMoments(importData.markedMoments).length >= MAX_MARKED_MOMENTS) {
        return res.status(409).json({ message: "That's the most points one meeting can hold." });
      }
      const { randomUUID } = await import("crypto");
      const moment = { id: randomUUID(), kind, at: new Date().toISOString(), ...(text ? { text } : {}) };
      const updated = await storage.appendMarkedMoment(importData.id, userId, moment);
      res.json({ moment, moments: parseMarkedMoments(updated?.markedMoments) });
    } catch (error) {
      next(error);
    }
  });

  app.delete("/api/recall/import/:importId/moments/:momentId", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { parseMarkedMoments } = await import("@shared/markedMoments");
      const importData = await storage.getMeetingImport(req.params.importId);
      if (!importData || importData.userId !== userId) {
        return res.status(404).json({ message: "Recording not found" });
      }
      if (importData.status !== "live") {
        return res.status(409).json({ message: "This meeting has finished, so points can no longer be changed." });
      }
      const updated = await storage.removeMarkedMoment(importData.id, userId, String(req.params.momentId));
      res.json({ moments: parseMarkedMoments(updated?.markedMoments) });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/recall/import/:importId/consent-script-started", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const importData = await storage.getMeetingImport(req.params.importId);
      if (!importData || importData.userId !== userId) {
        return res.status(404).json({ message: "Import not found" });
      }
      if (importData.consentConfirmed) {
        return res.json({ consentScriptStartedAt: importData.consentScriptStartedAt, alreadyConsented: true });
      }
      if (importData.consentScriptStartedAt) {
        return res.json({ consentScriptStartedAt: importData.consentScriptStartedAt });
      }
      const startedAt = new Date();
      await storage.updateMeetingImport(importData.id, { consentScriptStartedAt: startedAt });
      await storage.createAuditLog({
        eventType: "consent_script_started",
        userId,
        caseId: importData.caseId || undefined,
        ipAddress: req.ip || req.socket?.remoteAddress,
        metadata: { importId: importData.id, botId: importData.recallBotId, startedAt: startedAt.toISOString() },
        severity: "info",
      });
      res.json({ consentScriptStartedAt: startedAt });
    } catch (error) {
      next(error);
    }
  });

  // Update consent status - requires audit log entry for GDPR compliance
  app.patch("/api/recall/import/:importId/consent", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { preConsentEmailId, userConfirmsVerbalConsent, elapsedSeconds, consentSource: clientConsentSource } = req.body;
      // SECURITY: Don't accept a direct "confirmed" flag - require evidence
      
      const importData = await storage.getMeetingImport(req.params.importId);
      if (!importData || importData.userId !== userId) {
        return res.status(404).json({ message: "Import not found" });
      }
      
      let consentConfirmed = false;
      let consentSource = '';
      
      // Option 1: Verify pre-consent email was acknowledged
      if (preConsentEmailId) {
        const consentEmail = await storage.getPreConsentEmail(preConsentEmailId);
        if (consentEmail && consentEmail.consentAcknowledged && consentEmail.userId === userId) {
          consentConfirmed = true;
          consentSource = 'pre_consent_email';
        } else {
          return res.status(400).json({ 
            message: "Pre-consent email has not been acknowledged by the participant" 
          });
        }
      }
      // Option 2: User attests that verbal consent was obtained during the call
      // This creates an audit trail of the user's attestation for GDPR compliance
      else if (userConfirmsVerbalConsent === true) {
        consentConfirmed = true;
        
        // Format elapsed time label for audit trail
        let elapsedLabel: string | undefined;
        if (typeof elapsedSeconds === 'number' && elapsedSeconds >= 0) {
          const m = Math.floor(elapsedSeconds / 60);
          const s = elapsedSeconds % 60;
          elapsedLabel = m > 0 ? `${m}m ${s}s` : `${s}s`;
        }

        // Determine source: prefer explicit clientConsentSource from caller; otherwise
        // infer from elapsedSeconds (in-recording) or import's consentMode (post-meeting)
        const auditSource = clientConsentSource === 'post_meeting_confirm'
          ? 'post_meeting_confirm'
          : clientConsentSource === 'in_meeting_live_panel'
          ? 'in_meeting_live_panel'
          : elapsedLabel
          ? 'in_meeting_live_panel'
          : (importData.consentMode || 'pre_confirmed') === 'in_meeting'
          ? 'post_meeting_confirm'
          : 'pre_confirmed_verbal';

        // Align API response source with audit source for consistency
        consentSource = auditSource;

        // In-meeting live confirmation with a timestamp is captured on the recording itself.
        // Post-meeting attestation remains verbal_attested (no playable consent snippet expected).
        const consentModality =
          auditSource === "in_meeting_live_panel" && typeof elapsedSeconds === "number" && elapsedSeconds >= 0
            ? "verbal_recorded"
            : "verbal_attested";

        // Seal the wording the solicitor was shown for this recording.
        const wording = consentScriptWording(importData.consentScript as never);
        if (importData.caseId) {
          const { recordConsentEvent } = await import("./services/recordConsentEvent");
          await recordConsentEvent({
            caseId: importData.caseId,
            solicitorId: userId,
            consentGiven: true,
            disclaimerScriptVersion: wording.version,
            disclaimerWordingText: wording.text,
            consentModality,
            lawfulBasis: "consent",
            recordingPurpose: wording.purpose,
            source: auditSource,
            req,
            ipAddress: req.ip || req.socket?.remoteAddress,
            auditMetadataExtras: {
              importId: importData.id,
              meetingPlatform: importData.meetingPlatform,
              ...(elapsedLabel ? { elapsedIntoRecording: elapsedLabel } : {}),
              ...(typeof elapsedSeconds === "number" ? { audioSecondsAtConsent: elapsedSeconds } : {}),
            },
          });
        } else {
          await storage.createAuditLog({
            eventType: "consent_attestation",
            userId,
            ipAddress: req.ip || req.socket?.remoteAddress,
            metadata: {
              importId: importData.id,
              attestationType: "verbal_consent_obtained",
              attestedAt: new Date().toISOString(),
              meetingPlatform: importData.meetingPlatform,
              source: auditSource,
              consentModality,
              disclaimerScriptVersion: wording.version,
              disclaimerWordingText: wording.text,
              ...(elapsedLabel ? { elapsedIntoRecording: elapsedLabel } : {}),
              ...(typeof elapsedSeconds === "number" ? { audioSecondsAtConsent: elapsedSeconds } : {}),
            },
            severity: "info",
          });
        }
      }
      
      if (!consentConfirmed) {
        return res.status(400).json({ 
          message: "Consent verification required. Provide preConsentEmailId or userConfirmsVerbalConsent." 
        });
      }
      
      // Change the bot's picture to "Consent confirmed", then "Recording for notes".
      const { shouldShowConsentConfirmedTile } = await import("@shared/botTile");
      if (shouldShowConsentConfirmedTile(importData) && importData.recallBotId) {
        const { showConsentConfirmedTile } = await import("./services/botTile");
        void showConsentConfirmedTile(importData.recallBotId);
      }

      await storage.updateMeetingImport(importData.id, { 
        consentConfirmed: true,
        // Server time of the press: measured against Recall's recording start when the
        // consent clip is cut, instead of trusting a browser timer.
        ...(consentSource === 'in_meeting_live_panel' ? { consentConfirmedAt: new Date() } : {}),
        preConsentEmailId: preConsentEmailId || undefined,
        ...(typeof elapsedSeconds === "number" && elapsedSeconds >= 0
          ? { consentElapsedSeconds: Math.round(elapsedSeconds) }
          : {}),
      });
      
      res.json({ success: true, consentSource });
    } catch (error) {
      next(error);
    }
  });

  // Log an in-meeting consent decline — no DB flag change (solicitor can still obtain later),
  // but creates an audit trail entry for GDPR traceability
  app.post("/api/recall/import/:importId/consent-decline", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { elapsedSeconds } = req.body;
      const importData = await storage.getMeetingImport(req.params.importId);
      if (!importData || importData.userId !== userId) {
        return res.status(404).json({ message: "Import not found" });
      }

      let elapsedLabel: string | undefined;
      if (typeof elapsedSeconds === 'number' && elapsedSeconds >= 0) {
        const m = Math.floor(elapsedSeconds / 60);
        const s = elapsedSeconds % 60;
        elapsedLabel = m > 0 ? `${m}m ${s}s` : `${s}s`;
      }

      // Eject the bot immediately — solicitor must not have to remove it manually
      let botLeft = false;
      let leaveError: string | undefined;
      if (importData.recallBotId) {
        try {
          const { recallService } = await import("./services/recallService");
          await recallService.leaveCall(importData.recallBotId);
          botLeft = true;
        } catch (err) {
          leaveError = err instanceof Error ? err.message : String(err);
          console.error(`[Recall] leaveCall failed on consent decline for bot ${importData.recallBotId}:`, leaveError);
        }
      }

      await storage.updateMeetingImport(importData.id, {
        status: 'failed',
        botStatus: botLeft ? 'left_consent_declined' : (importData.botStatus || 'consent_declined'),
        errorMessage: 'Client declined consent - LegalNote left the call',
        consentConfirmed: false,
      });

      await storage.createAuditLog({
        eventType: 'consent_declined',
        userId,
        caseId: importData.caseId || undefined,
        metadata: {
          importId: importData.id,
          botId: importData.recallBotId,
          declinedAt: new Date().toISOString(),
          source: 'in_meeting_live_panel',
          botLeft,
          ...(leaveError ? { leaveError } : {}),
          ...(elapsedLabel ? { elapsedIntoRecording: elapsedLabel } : {}),
        },
        severity: 'warning',
      });

      res.json({ success: true, botLeft, leaveError });
    } catch (error) {
      next(error);
    }
  });

  // Send a consent link to client during or after a live bot meeting (email or SMS)
  app.post("/api/recall/import/:importId/send-consent-link", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { contactEmail, contactMobile, contactName, source: callerSource } = req.body;

      if (!contactEmail && !contactMobile) {
        return res.status(400).json({ message: "Client email or mobile number is required" });
      }

      const importData = await storage.getMeetingImport(req.params.importId);
      if (!importData || importData.userId !== userId) {
        return res.status(404).json({ message: "Import not found" });
      }

      const crypto = await import("crypto");
      const consentToken = crypto.randomBytes(32).toString("hex");

      const baseUrl = getCanonicalBaseUrl(req);
      const consentUrl = `${baseUrl}/consent/${consentToken}`;

      const recipientName = contactName || "Client";
      const recipientEmail = contactEmail || `sms-${consentToken.substring(0, 8)}@placeholder.invalid`;
      const sender = await senderLabelForUser(userId);
      const emailSubject = "Recording consent request";
      const emailBody = [
        `${sender.capitalised} has requested recording consent for a meeting.`,
        "Respond via the LegalNote consent link. No matter details are included in this email.",
        consentUrl,
      ].join("\n\n");

      const consentEmail = await storage.createPreConsentEmail({
        userId,
        caseId: importData.caseId || undefined,
        recipientEmail,
        recipientName,
        emailSubject,
        emailBody,
        consentToken,
        emailStatus: 'pending',
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // 7 days
      });

      let deliveryMethod = contactEmail ? 'email' : 'sms';

      if (contactEmail) {
        // Send via email
        try {
          const { sendPreConsentEmail } = await import("./email");
          const result = await sendPreConsentEmail({
            to: contactEmail,
            recipientName,
            consentUrl,
            senderLabel: sender.capitalised,
          });

          if (!result.success) {
            await storage.updatePreConsentEmail(consentEmail.id, { emailStatus: 'failed' });
            return res.status(500).json({ message: "Failed to send consent email" });
          }

          await storage.updatePreConsentEmail(consentEmail.id, {
            emailStatus: 'sent',
            emailSentAt: new Date(),
          });
        } catch (emailErr: any) {
          await storage.updatePreConsentEmail(consentEmail.id, { emailStatus: 'failed' });
          return res.status(500).json({ message: "Failed to send consent email", error: emailErr.message });
        }
      } else if (contactMobile) {
        // Send via SMS
        try {
          const { formatUKPhoneNumber, sendSmsMessage } = await import("./sms");
          const formattedPhone = formatUKPhoneNumber(contactMobile);
          const smsBody = `${sender.capitalised} requests consent to record a meeting. Tap to respond: ${consentUrl}`;

          const smsResult = await sendSmsMessage(formattedPhone, smsBody);
          if (!smsResult.success) {
            await storage.updatePreConsentEmail(consentEmail.id, { emailStatus: 'failed' });
            const status = smsResult.error?.includes('not configured') ? 503 : 500;
            return res.status(status).json({
              message: smsResult.error || "Failed to send consent SMS",
            });
          }

          await storage.updatePreConsentEmail(consentEmail.id, {
            emailStatus: 'sent',
            emailSentAt: new Date(),
          });
          deliveryMethod = 'sms';
        } catch (smsErr: any) {
          await storage.updatePreConsentEmail(consentEmail.id, { emailStatus: 'failed' });
          return res.status(500).json({ message: "Failed to send consent SMS", error: smsErr.message });
        }
      }

      await storage.updateMeetingImport(importData.id, {
        preConsentEmailId: consentEmail.id,
      });

      await storage.createAuditLog({
        eventType: 'pre_consent_email_sent',
        userId,
        caseId: importData.caseId || undefined,
        metadata: {
          recipientEmail: contactEmail || undefined,
          recipientMobile: contactMobile || undefined,
          recipientName,
          consentEmailId: consentEmail.id,
          importId: importData.id,
          deliveryMethod,
          source: callerSource || 'live_meeting_panel',
        },
        severity: 'info',
      });

      res.json({ success: true, consentEmailId: consentEmail.id, deliveryMethod });
    } catch (error) {
      next(error);
    }
  });

  // ── Live Bot Workflow ──────────────────────────────────────────────────────

  // Send a bot to join a live meeting right now (ad-hoc, no calendar required)
  app.post("/api/recall/bot", isAuthenticated, async (req: any, res, next) => {
    try {
      const { recallService } = await import("./services/recallService");
      const userId = req.user.claims.sub;
      const { meetingUrl, caseId, consentMode, consentScript, scheduledMeetingId } = req.body;
      const resolvedConsentMode = consentMode === 'in_meeting' ? 'in_meeting' : 'pre_confirmed';

      // Sent from a dashboard meeting card: link the bot to that meeting so the card
      // shows its status and can send it back in. A bot sent after an earlier one left
      // continues the same meeting (one note; consent already given carries over).
      let linkedMeeting: Awaited<ReturnType<typeof storage.getScheduledMeeting>> | undefined;
      let continues: Awaited<ReturnType<typeof storage.getMeetingImport>> | undefined;
      const { meetingSchedulerService } = await import("./services/meetingSchedulerService");
      const { isBotStillActive, activeBotRefusalMessage, isSameMeetingLink, recallRefusalMessage } = await import("@shared/botSendGuard");

      // One bot per meeting, wherever it was sent from: refuse a second bot for the same link
      // and hand back the one already joining, waiting or in, so the app follows that bot.
      const sameLink = await meetingSchedulerService.findActiveBotForLink(userId, meetingUrl);
      if (sameLink) {
        return res.status(409).json({
          message: activeBotRefusalMessage(sameLink),
          alreadyActive: true,
          importId: sameLink.id,
          botId: sameLink.recallBotId,
        });
      }

      let meeting: Awaited<ReturnType<typeof storage.getScheduledMeeting>> | undefined;
      if (typeof scheduledMeetingId === 'string' && scheduledMeetingId) {
        meeting = await storage.getScheduledMeeting(scheduledMeetingId);
      } else if (meetingUrl) {
        // Sent without a meeting card (Capture, pasted link): link it to the user's meeting
        // with the same join link that is on now, so the card shows it and won't send another.
        const { isInMeetingLiveWindow } = await import("@shared/meetingBotRejoin");
        const mine = await storage.getScheduledMeetingsByUser(userId);
        meeting = mine.find((m) => isSameMeetingLink(m.meetingUrl, meetingUrl) && isInMeetingLiveWindow(m));
      }
      if (meeting && meeting.userId === userId) {
        linkedMeeting = meeting;
        const previous = meeting.meetingImportId ? await storage.getMeetingImport(meeting.meetingImportId) : undefined;
        if (previous) {
          const blocked = meetingSchedulerService.previousPartBlocksSend(previous);
          if (blocked) {
            return res.status(409).json({
              message: blocked,
              ...(isBotStillActive(previous) ? { alreadyActive: true, importId: previous.id, botId: previous.recallBotId } : {}),
            });
          }
          if (meetingSchedulerService.isContinuablePart(previous)) continues = previous;
        }
      }
      // The script shown to the solicitor; the sealed consent uses the same wording.
      const resolvedConsentScript = isConsentScript(consentScript) ? consentScript : 'client';

      if (!meetingUrl) {
        return res.status(400).json({ message: "Meeting URL is required" });
      }

      const platform = recallService.detectMeetingPlatform(meetingUrl);
      if (!platform) {
        return res.status(400).json({ message: "URL must be a Zoom, Microsoft Teams, or Google Meet link" });
      }

      if (caseId) {
        const caseData = await storage.getCase(caseId, userId);
        if (!caseData) {
          return res.status(404).json({ message: "Case not found" });
        }
      }

      if (!recallService.isConfigured()) {
        return res.status(503).json({ message: "Video conferencing integration is not configured" });
      }

      // Deploy the bot. Its picture starts on "Awaiting consent", or on "Recording for
      // notes" when consent was confirmed beforehand or carries over from a rejoin.
      const consentCarried = continues?.consentConfirmed === true;
      const { initialBotTileState } = await import("@shared/botTile");
      const tile = initialBotTileState({ consentMode: resolvedConsentMode, consentConfirmed: consentCarried });
      let bot;
      try {
        bot = await recallService.createBot(meetingUrl, 'LegalNote', { tile });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        // Surface auth failures as a clear 503 so the frontend shows a readable message
        if (msg.includes('401') || msg.toLowerCase().includes('unauthorized') || msg.toLowerCase().includes('authentication')) {
          return res.status(503).json({ message: 'Unable to connect to video conferencing service. The API key may be expired - please contact support.' });
        }
        console.error(`[Recall] Bot could not be created for ${platform}: ${msg.slice(0, 500)}`);
        // Never 502: the proxy in front of the app swaps a 502 for its own page, hiding the reason.
        return res.status(424).json({ message: recallRefusalMessage(msg) });
      }

      // Create an import record to track this live session
      const meetingImport = await storage.createMeetingImport({
        userId,
        caseId: continues?.caseId || caseId || undefined,
        recallBotId: bot.id,
        meetingPlatform: platform,
        meetingUrl,
        meetingTitle: linkedMeeting?.title,
        status: 'live',
        botStatus: recallService.getBotStatusCode(bot) || 'joining_call',
        consentConfirmed: consentCarried,
        consentMode: resolvedConsentMode,
        consentScript: (continues?.consentScript as typeof resolvedConsentScript | null | undefined) || resolvedConsentScript,
        scheduledMeetingId: linkedMeeting?.id,
        continuesImportId: continues?.id,
      });

      if (linkedMeeting) {
        await storage.updateScheduledMeeting(linkedMeeting.id, {
          recallBotId: bot.id,
          botStatus: 'joining',
          meetingImportId: meetingImport.id,
          ...(linkedMeeting.status === 'completed' ? { status: 'scheduled' } : {}),
        });
      }
      if (continues) {
        await storage.createAuditLog({
          eventType: 'live_bot_rejoined',
          userId,
          caseId: continues.caseId || caseId || undefined,
          ipAddress: req.ip || req.socket?.remoteAddress,
          metadata: {
            meetingId: linkedMeeting?.id,
            botId: bot.id,
            importId: meetingImport.id,
            continuesImportId: continues.id,
            consentCarriedOver: consentCarried,
          },
          severity: 'info',
        });
      }

      await storage.createAuditLog({
        eventType: 'live_bot_deployed',
        userId,
        caseId: caseId || undefined,
        ipAddress: req.ip || req.socket?.remoteAddress,
        metadata: { botId: bot.id, platform, meetingUrl },
        severity: 'info',
      });

      res.json({
        importId: meetingImport.id,
        botId: bot.id,
        platform,
        status: recallService.getBotStatusCode(bot),
        rejoin: !!continues,
        consentCarriedOver: consentCarried,
      });
    } catch (error) {
      next(error);
    }
  });

  // Poll the current status of a live bot
  app.get("/api/recall/bot/:botId", isAuthenticated, async (req: any, res, next) => {
    try {
      const { recallService } = await import("./services/recallService");
      const {
        isConsentDeclinedImportMessage,
        isUserCancelledImportMessage,
      } = await import("@shared/liveBotLifecycle");
      const userId = req.user.claims.sub;
      const { botId } = req.params;

      let importRecord = await storage.getMeetingImportByBotId(botId);
      if (!importRecord || importRecord.userId !== userId) {
        return res.status(404).json({ message: "Bot not found" });
      }

      // If Recall can't be reached or no longer has the bot (for example after its retention period),
      // still answer from our own record so the app can show the real state instead of "Joining" forever.
      let bot: Awaited<ReturnType<typeof recallService.getBot>>;
      try {
        bot = await recallService.getBot(botId);
      } catch (recallError) {
        console.warn(`[recall] status check failed for bot ${botId}; answering from the import record`);
        return res.json({
          importId: importRecord.id,
          botId,
          botStatus: importRecord.botStatus || null,
          subCode: null,
          importStatus: importRecord.status,
          errorMessage: importRecord.errorMessage || null,
          recallUnavailable: true,
          statusLabel: null,
          participants: [],
          meetingTitle: null,
          consentMode: importRecord.consentMode || 'pre_confirmed',
          consentConfirmed: importRecord.consentConfirmed,
        });
      }
      const botStatusCode = recallService.getBotStatusCode(bot);
      const subCode = recallService.getBotSubCode(bot);

      const alreadyDeclined =
        importRecord.botStatus === 'left_consent_declined' ||
        isConsentDeclinedImportMessage(importRecord.errorMessage);
      const alreadyCancelled =
        importRecord.botStatus === 'left_user_cancelled' ||
        isUserCancelledImportMessage(importRecord.errorMessage);

      // Only write bot status when it would not clobber a user cancel / consent decline
      if (botStatusCode && !alreadyDeclined && !alreadyCancelled) {
        await storage.updateMeetingImport(importRecord.id, {
          botStatus: botStatusCode,
        });
        importRecord = (await storage.getMeetingImport(importRecord.id)) || importRecord;
      }

      const terminal =
        botStatusCode === 'done' ||
        botStatusCode === 'recording_done' ||
        botStatusCode === 'call_ended' ||
        botStatusCode === 'fatal';
      if (
        terminal &&
        (importRecord.status === 'live' || importRecord.status === 'pending')
      ) {
        const { markAbandonedIfNeverRecorded, reconcileTerminalMeetingImport } =
          await import("./services/recallProcessing");
        const abandon = await markAbandonedIfNeverRecorded(importRecord, {
          subCode,
          botStatus: botStatusCode,
        });
        if (abandon.abandoned) {
          importRecord = (await storage.getMeetingImport(importRecord.id)) || importRecord;
        }
        importRecord = await reconcileTerminalMeetingImport(importRecord);
      } else {
        const { reconcileTerminalMeetingImport } = await import("./services/recallProcessing");
        importRecord = await reconcileTerminalMeetingImport(importRecord);
      }

      res.json({
        importId: importRecord.id,
        botId,
        botStatus: botStatusCode,
        subCode,
        importStatus: importRecord.status,
        errorMessage: importRecord.errorMessage || null,
        statusLabel: recallService.formatBotStatus(bot),
        participants: bot.meeting_participants?.map(p => ({ name: p.name })) || [],
        meetingTitle: bot.meeting_metadata?.title,
        consentMode: importRecord.consentMode || 'pre_confirmed',
        consentConfirmed: importRecord.consentConfirmed,
      });
    } catch (error) {
      next(error);
    }
  });

  // Cancel a live bot while still waiting / before recording starts (discards — no processing)
  app.post("/api/recall/bot/:botId/cancel", isAuthenticated, async (req: any, res, next) => {
    try {
      const { recallService } = await import("./services/recallService");
      const {
        USER_CANCELLED_LIVE_BOT_MESSAGE,
        isCancellableBotStatus,
      } = await import("@shared/liveBotLifecycle");
      const userId = req.user.claims.sub;
      const { botId } = req.params;

      const importRecord = await storage.getMeetingImportByBotId(botId);
      if (!importRecord || importRecord.userId !== userId) {
        return res.status(404).json({ message: "Bot not found" });
      }

      if (importRecord.status !== 'live') {
        return res.status(409).json({
          message: "This meeting session is no longer active",
          importStatus: importRecord.status,
        });
      }

      // Refresh status from Recall when possible
      let botStatus = importRecord.botStatus;
      try {
        const bot = await recallService.getBot(botId);
        botStatus = recallService.getBotStatusCode(bot) || botStatus;
      } catch {
        // proceed with stored status
      }

      if (botStatus === 'in_call_recording') {
        return res.status(409).json({
          message:
            "Recording is in progress - use Stop to leave and produce the attendance note.",
          botStatus,
          useStop: true,
        });
      }

      if (botStatus && !isCancellableBotStatus(botStatus)) {
        if (['done', 'recording_done', 'call_ended', 'fatal', 'left_consent_declined', 'left_user_cancelled'].includes(botStatus)) {
          return res.status(409).json({
            message: "LegalNote has already left this meeting",
            botStatus,
          });
        }
        return res.status(409).json({
          message: "LegalNote cannot be cancelled in the current state",
          botStatus,
        });
      }

      let botLeft = false;
      let leaveError: string | undefined;
      try {
        await recallService.leaveCall(botId);
        botLeft = true;
      } catch (err) {
        leaveError = err instanceof Error ? err.message : String(err);
        console.error(`[Recall] leaveCall failed on cancel for bot ${botId}:`, leaveError);
      }

      await storage.updateMeetingImport(importRecord.id, {
        status: 'failed',
        botStatus: botLeft ? 'left_user_cancelled' : (botStatus || 'left_user_cancelled'),
        errorMessage: USER_CANCELLED_LIVE_BOT_MESSAGE,
      });

      await storage.createAuditLog({
        eventType: 'live_bot_cancelled',
        userId,
        caseId: importRecord.caseId || undefined,
        ipAddress: req.ip || req.socket?.remoteAddress,
        metadata: {
          importId: importRecord.id,
          botId,
          botLeft,
          priorBotStatus: botStatus,
          ...(leaveError ? { leaveError } : {}),
        },
        severity: 'info',
      });

      const fresh = await storage.getMeetingImport(importRecord.id);
      res.json({
        success: true,
        botLeft,
        leaveError,
        importStatus: fresh?.status || 'failed',
        errorMessage: fresh?.errorMessage || USER_CANCELLED_LIVE_BOT_MESSAGE,
      });
    } catch (error) {
      next(error);
    }
  });

  // Stop a live bot during recording — leave the call but still produce the attendance note
  app.post("/api/recall/bot/:botId/stop", isAuthenticated, async (req: any, res, next) => {
    try {
      const { recallService } = await import("./services/recallService");
      const { isCancellableBotStatus } = await import("@shared/liveBotLifecycle");
      const userId = req.user.claims.sub;
      const { botId } = req.params;

      const importRecord = await storage.getMeetingImportByBotId(botId);
      if (!importRecord || importRecord.userId !== userId) {
        return res.status(404).json({ message: "Bot not found" });
      }

      if (importRecord.status !== 'live') {
        return res.status(409).json({
          message: "This meeting session is no longer active",
          importStatus: importRecord.status,
        });
      }

      let botStatus = importRecord.botStatus;
      try {
        const bot = await recallService.getBot(botId);
        botStatus = recallService.getBotStatusCode(bot) || botStatus;
      } catch {
        // proceed with stored status
      }

      if (
        botStatus &&
        ['done', 'recording_done', 'call_ended', 'fatal', 'left_consent_declined', 'left_user_cancelled'].includes(botStatus)
      ) {
        return res.status(409).json({
          message: "LegalNote has already left this meeting",
          botStatus,
        });
      }

      // Nothing captured yet — cancel (discard) is the right action
      if (!botStatus || isCancellableBotStatus(botStatus)) {
        return res.status(409).json({
          message: "Nothing has been recorded yet - use Cancel LegalNote instead.",
          botStatus,
          useCancel: true,
        });
      }

      let botLeft = false;
      let leaveError: string | undefined;
      try {
        await recallService.leaveCall(botId);
        botLeft = true;
      } catch (err) {
        leaveError = err instanceof Error ? err.message : String(err);
        console.error(`[Recall] leaveCall failed on stop for bot ${botId}:`, leaveError);
        return res.status(502).json({
          message: leaveError || "Could not remove LegalNote from the meeting",
          botLeft: false,
        });
      }

      // Keep import live — webhook / cron will process when Recall marks the bot done
      await storage.updateMeetingImport(importRecord.id, {
        botStatus: 'call_ended',
      });

      await storage.createAuditLog({
        eventType: 'live_bot_stopped',
        userId,
        caseId: importRecord.caseId || undefined,
        ipAddress: req.ip || req.socket?.remoteAddress,
        metadata: {
          importId: importRecord.id,
          botId,
          botLeft,
          priorBotStatus: botStatus,
          ...(leaveError ? { leaveError } : {}),
        },
        severity: 'info',
      });

      const fresh = await storage.getMeetingImport(importRecord.id);
      res.json({
        success: true,
        botLeft,
        importStatus: fresh?.status || 'live',
        botStatus: fresh?.botStatus || 'call_ended',
      });
    } catch (error) {
      next(error);
    }
  });

  // Recall.ai webhook — receives bot lifecycle events (no auth, validated by botId lookup)
  // Handles both old API (bot.status_change) and new API (bot.done, bot.call_ended, etc.)
  app.post("/api/recall/webhook", async (req, res, next) => {
    try {
      const { event, data } = req.body;

      if (!event || !data) {
        return res.status(400).json({ message: "Invalid webhook payload" });
      }

      // Ignore non-bot events
      if (!event.startsWith('bot.')) {
        return res.json({ received: true });
      }

      // Extract bot ID — present on all bot.* events
      const botId = data?.bot?.id || data?.id;
      if (!botId) {
        return res.json({ received: true });
      }

      console.log(`[Recall webhook] event=${event} botId=${botId}`);

      const importRecord = await storage.getMeetingImportByBotId(botId);
      if (!importRecord) {
        console.log(`[Recall webhook] No import found for bot ${botId} - ignoring`);
        return res.json({ received: true });
      }

      // Map new-API event names to a status code for our DB
      const eventStatusMap: Record<string, string> = {
        'bot.joining_call':                'joining',
        'bot.in_waiting_room':             'in_waiting_room',
        'bot.in_call_not_recording':       'in_call_not_recording',
        'bot.in_call_recording':           'in_call_recording',
        'bot.recording_permission_allowed':'in_call_recording',
        'bot.recording_permission_denied': 'recording_permission_denied',
        'bot.call_ended':                  'call_ended',
        'bot.done':                        'done',
        'bot.fatal':                       'fatal',
        // Legacy event
        'bot.status_change':               data?.status?.code
          || (Array.isArray(data?.status_changes) && data.status_changes.length
            ? data.status_changes[data.status_changes.length - 1].code
            : 'unknown'),
      };

      const statusCode = eventStatusMap[event] || event.replace('bot.', '');
      const webhookSubCode =
        data?.status?.sub_code ||
        data?.data?.sub_code ||
        (Array.isArray(data?.status_changes) && data.status_changes.length
          ? data.status_changes[data.status_changes.length - 1].sub_code
          : undefined);

      // Don't clobber a consent-decline / user-cancel ejection with later lifecycle events
      const alreadyDeclined =
        importRecord.botStatus === 'left_consent_declined' ||
        (typeof importRecord.errorMessage === 'string' && importRecord.errorMessage.includes('declined consent'));
      const alreadyCancelled =
        importRecord.botStatus === 'left_user_cancelled' ||
        (typeof importRecord.errorMessage === 'string' &&
          importRecord.errorMessage.toLowerCase().includes('cancelled'));
      if (!alreadyDeclined && !alreadyCancelled) {
        await storage.updateMeetingImport(importRecord.id, { botStatus: statusCode });
      }

      // bot.done = recording fully ready — trigger processing pipeline
      // Skip if solicitor already ejected the bot after consent was declined / cancelled
      if (event === 'bot.done' || statusCode === 'done') {
        if (alreadyDeclined || alreadyCancelled) {
          console.log(`[Recall webhook] Import ${importRecord.id} declined/cancelled - skipping processing`);
        } else {
          const fresh = await storage.getMeetingImport(importRecord.id);
          const declinedAfter =
            fresh?.botStatus === 'left_consent_declined' ||
            (typeof fresh?.errorMessage === 'string' && fresh.errorMessage.includes('declined consent'));
          const cancelledAfter =
            fresh?.botStatus === 'left_user_cancelled' ||
            (typeof fresh?.errorMessage === 'string' &&
              fresh.errorMessage.toLowerCase().includes('cancelled'));
          if (declinedAfter || cancelledAfter) {
            console.log(`[Recall webhook] Import ${importRecord.id} declined/cancelled - skipping processing`);
          } else {
            const { markAbandonedIfNeverRecorded, processBotRecording } = await import("./services/recallProcessing");
            const abandon = await markAbandonedIfNeverRecorded(fresh || importRecord, {
              subCode: webhookSubCode,
              botStatus: statusCode,
            });
            if (!abandon.abandoned) {
              processBotRecording(fresh || importRecord).catch((err: Error) => {
                console.error('[Recall webhook] processBotRecording error:', err.message);
              });
            }
          }
        }
      }

      // call_ended with abandon sub_code — mark failed immediately (don't wait for bot.done)
      if (
        (event === 'bot.call_ended' || statusCode === 'call_ended') &&
        !alreadyDeclined &&
        !alreadyCancelled
      ) {
        const { markAbandonedIfNeverRecorded } = await import("./services/recallProcessing");
        const fresh = await storage.getMeetingImport(importRecord.id);
        if (fresh && fresh.status === 'live') {
          await markAbandonedIfNeverRecorded(fresh, {
            subCode: webhookSubCode,
            botStatus: statusCode,
          });
        }
      }

      // bot.fatal = unrecoverable error
      if (event === 'bot.fatal' || statusCode === 'fatal') {
        const { markAbandonedIfNeverRecorded } = await import("./services/recallProcessing");
        const fresh = await storage.getMeetingImport(importRecord.id);
        const abandon = fresh
          ? await markAbandonedIfNeverRecorded(fresh, {
              subCode: webhookSubCode,
              botStatus: 'fatal',
            })
          : { abandoned: false };
        if (!abandon.abandoned) {
          await storage.updateMeetingImport(importRecord.id, {
            status: 'failed',
            errorMessage: 'LegalNote ran into an error it could not recover from during the meeting.',
          });
        }
      }

      res.json({ received: true });
    } catch (error) {
      next(error);
    }
  });
  
  // NOTE: Recall.ai webhook (POST /api/recall/webhook/bot-status) is registered in
  // index.ts before express.json() for raw body signature verification.
  
  // Pre-consent email routes
  app.post("/api/pre-consent", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { 
        recipientEmail, 
        recipientName, 
        meetingPlatform, 
        scheduledMeetingTime, 
        meetingUrl,
        caseId 
      } = req.body;
      
      if (!recipientEmail || !recipientName) {
        return res.status(400).json({ message: "Recipient email and name are required" });
      }
      
      // Generate consent token
      const consentToken = `${Date.now()}-${Math.random().toString(36).substring(2, 15)}`;
      const baseUrl = getCanonicalBaseUrl(req);
      const consentUrl = `${baseUrl}/consent/${consentToken}`;
      const scheduledAt = scheduledMeetingTime ? new Date(scheduledMeetingTime) : undefined;

      // Stored copy only - outbound HTML is owned by sendPreConsentEmail (no matter / meeting URL PII).
      const sender = await senderLabelForUser(userId);
      const emailSubject = "Recording consent request";
      const emailBody = [
        `${sender.capitalised} has requested recording consent for an upcoming meeting.`,
        "Respond via the LegalNote consent link. No matter details are included in this email.",
        consentUrl,
      ].join("\n\n");

      // Create consent email record
      const consentEmail = await storage.createPreConsentEmail({
        userId,
        caseId: caseId || undefined,
        recipientEmail,
        recipientName,
        meetingPlatform: meetingPlatform || undefined,
        scheduledMeetingTime: scheduledAt,
        meetingUrl: meetingUrl || undefined,
        emailSubject,
        emailBody,
        consentToken,
        emailStatus: 'pending',
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30 days
      });
      
      try {
        const { sendPreConsentEmail } = await import("./email");
        const result = await sendPreConsentEmail({
          to: recipientEmail,
          recipientName,
          consentUrl,
          scheduledMeetingTime: scheduledAt,
          senderLabel: sender.capitalised,
        });

        if (!result.success) {
          await storage.updatePreConsentEmail(consentEmail.id, { emailStatus: 'failed' });
          return res.status(500).json({
            message: "Failed to send consent email",
            error: result.error,
          });
        }
        
        await storage.updatePreConsentEmail(consentEmail.id, { 
          emailStatus: 'sent',
          emailSentAt: new Date(),
        });
        
        await storage.createAuditLog({
          eventType: 'pre_consent_email_sent',
          userId,
          caseId: caseId || undefined,
          ipAddress: req.ip || req.socket?.remoteAddress,
          metadata: { 
            recipientEmail, 
            recipientName,
            meetingPlatform,
            consentEmailId: consentEmail.id,
          },
          severity: 'info',
        });
      } catch (emailError: any) {
        console.error('Failed to send pre-consent email:', emailError);
        await storage.updatePreConsentEmail(consentEmail.id, { 
          emailStatus: 'failed',
        });
        return res.status(500).json({ 
          message: "Failed to send consent email",
          error: emailError.message 
        });
      }
      
      res.json({ 
        success: true, 
        consentEmailId: consentEmail.id,
        message: "Consent email sent successfully" 
      });
    } catch (error) {
      next(error);
    }
  });
  
  // Get pre-consent emails for user
  app.get("/api/pre-consent", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const emails = await storage.getPreConsentEmailsByUser(userId);
      res.json(emails);
    } catch (error) {
      next(error);
    }
  });
  
  // Public endpoint for acknowledging consent (no auth required)
  const consentResponseSchema = z.object({
    responseType: z.enum(['granted', 'declined', 'reschedule_requested']).default('granted'),
    message: z.string().max(1000).optional(),
  });

  app.post("/api/pre-consent/acknowledge/:token", async (req, res, next) => {
    try {
      const { token } = req.params;
      
      // Validate input
      const parsed = consentResponseSchema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request. Please provide a valid response type." });
      }
      const { responseType: status, message: clientMessage } = parsed.data;
      
      const consentEmail = await storage.getPreConsentEmailByToken(token);
      if (!consentEmail) {
        return res.status(404).json({ message: "Consent request not found" });
      }
      
      // Check if already responded (not just acknowledged)
      if (consentEmail.consentResponseStatus && consentEmail.consentResponseStatus !== 'awaiting') {
        return res.json({ 
          success: true, 
          alreadyAcknowledged: true,
          message: "A response has already been recorded for this consent request" 
        });
      }
      
      // Check if expired
      if (consentEmail.expiresAt && new Date(consentEmail.expiresAt) < new Date()) {
        return res.status(400).json({ message: "Consent request has expired" });
      }
      
      // Get IP address
      const ipAddress = req.headers['x-forwarded-for'] as string || req.socket.remoteAddress || 'unknown';
      
      // Record the consent response atomically (only updates if still 'awaiting')
      const updatedEmail = await storage.acknowledgePreConsentEmail(consentEmail.id, ipAddress, status, clientMessage || undefined);
      
      // If no row was updated, another request got there first
      if (!updatedEmail) {
        return res.json({ 
          success: true, 
          alreadyAcknowledged: true,
          message: "A response has already been recorded for this consent request" 
        });
      }
      
      // Update any linked scheduled meeting's consent status
      const meetings = await storage.getScheduledMeetingsByUser(consentEmail.userId);
      const linkedMeeting =
        meetings.find(m => m.preConsentEmailId === consentEmail.id) ??
        meetings.find(m => consentEmailsForMeeting([consentEmail], m).length > 0);
      if (linkedMeeting) {
        const meetingEmails = consentEmailsForMeeting(
          await storage.getPreConsentEmailsByUser(consentEmail.userId),
          linkedMeeting,
        );
        // A meeting with no join link can't be matched, so only this response counts.
        const nextConsentStatus = meetingConsentStatus(meetingEmails.length > 0 ? meetingEmails : [updatedEmail]);
        await storage.updateScheduledMeeting(linkedMeeting.id, {
          consentStatus: nextConsentStatus,
          // Rescheduling copies this flag and resets consent, so a decline must also clear it.
          ...(nextConsentStatus === 'declined' ? { autoRecordEnabled: false } : {}),
        });
        if (nextConsentStatus === 'declined') {
          try {
            const { meetingSchedulerService } = await import("./services/meetingSchedulerService");
            await meetingSchedulerService.removeBotAfterEmailDecline(linkedMeeting);
          } catch (botError) {
            console.error('[CONSENT] Failed to remove bot after email decline:', botError);
          }
        }
      }

      // Update any linked meeting import's consentConfirmed when client grants consent via digital link
      let linkedImportId: string | undefined;
      try {
        const userImports = await storage.getMeetingImportsByUser(consentEmail.userId);
        const linkedImport = userImports.find(i => i.preConsentEmailId === consentEmail.id);
        if (linkedImport && status === 'granted' && !linkedImport.consentConfirmed) {
          linkedImportId = linkedImport.id;
          // Consent given by link during the meeting changes the bot's picture too.
          const { shouldShowConsentConfirmedTile } = await import("@shared/botTile");
          if (shouldShowConsentConfirmedTile(linkedImport) && linkedImport.recallBotId) {
            const { showConsentConfirmedTile } = await import("./services/botTile");
            void showConsentConfirmedTile(linkedImport.recallBotId);
          }
          await storage.updateMeetingImport(linkedImport.id, { consentConfirmed: true });
          await storage.createAuditLog({
            eventType: 'consent_attestation',
            userId: consentEmail.userId,
            caseId: consentEmail.caseId || undefined,
            metadata: {
              importId: linkedImport.id,
              attestationType: 'digital_consent_link',
              consentEmailId: consentEmail.id,
              source: 'digital_link',
              clientIp: ipAddress,
              grantedAt: new Date().toISOString(),
            },
            severity: 'info',
          });
        }
      } catch (importErr) {
        console.error('[CONSENT] Failed to update linked meeting import:', importErr);
      }
      
      // Determine audit event type based on response
      const eventType = status === 'granted' ? 'pre_consent_acknowledged'
        : status === 'declined' ? 'pre_consent_declined'
        : 'pre_consent_reschedule_requested';
      
      await storage.createAuditLog({
        eventType,
        userId: consentEmail.userId,
        caseId: consentEmail.caseId || undefined,
        ipAddress,
        metadata: { 
          recipientEmail: consentEmail.recipientEmail,
          recipientName: consentEmail.recipientName,
          consentEmailId: consentEmail.id,
          scheduledMeetingId: linkedMeeting?.id,
          linkedImportId: linkedImportId,
          responseStatus: status,
          source: 'digital_link',
          clientMessage: clientMessage || undefined,
          ipAddress,
        },
        severity: status === 'declined' ? 'warning' : 'info',
      });
      
      // Send solicitor notification via email
      try {
        const solicitor = await storage.getUser(consentEmail.userId);
        if (solicitor?.email) {
          await sendConsentResponseNotification({
            to: solicitor.email,
            solicitorName: solicitor.firstName || 'Solicitor',
            clientName: consentEmail.recipientName,
            clientEmail: consentEmail.recipientEmail,
            responseStatus: status,
            meetingTitle: linkedMeeting?.title,
            meetingTime: consentEmail.scheduledMeetingTime || undefined,
            rescheduleNote: clientMessage || undefined,
            caseId: consentEmail.caseId || undefined,
          });
        }
      } catch (emailError) {
        console.error('[CONSENT] Failed to send solicitor notification email:', emailError);
      }
      
      // Trigger SSE notification for real-time update
      try {
        const userClients = sseClients.get(consentEmail.userId);
        if (userClients) {
          userClients.forEach(client => {
            client.write(`data: ${JSON.stringify({ type: 'consent_response', status })}\n\n`);
          });
        }
      } catch (sseError) {
        console.error('[CONSENT] Failed to send SSE notification:', sseError);
      }
      
      const sender = await senderLabelForUser(consentEmail.userId);
      const responseMessage = status === 'granted' 
        ? "Thank you for acknowledging the recording consent"
        : status === 'declined'
        ? `Your response has been recorded. ${sender.capitalised} has been notified that consent was declined.`
        : `Your reschedule request has been sent to ${sender.phrase}.`;
      
      res.json({ 
        success: true, 
        message: responseMessage 
      });
    } catch (error) {
      next(error);
    }
  });
  
  // Get consent acknowledgement page (public)
  app.get("/consent/:token", async (req, res, next) => {
    try {
      const { token } = req.params;
      
      const consentEmail = await storage.getPreConsentEmailByToken(token);
      if (!consentEmail) {
        return res.status(404).send(renderConsentNotFoundPage());
      }
      
      if (consentEmail.consentResponseStatus && consentEmail.consentResponseStatus !== 'awaiting') {
        const statusLabel = consentEmail.consentResponseStatus === 'granted' ? 'Consent granted'
          : consentEmail.consentResponseStatus === 'declined' ? 'Consent declined'
          : 'Reschedule requested';
        const respondedAt = consentEmail.consentRespondedAt 
          ? new Date(consentEmail.consentRespondedAt).toLocaleString('en-GB')
          : consentEmail.consentAcknowledgedAt 
          ? new Date(consentEmail.consentAcknowledgedAt).toLocaleString('en-GB')
          : 'earlier';
        return res.send(renderConsentAlreadyRespondedPage(statusLabel, respondedAt));
      }
      
      if (consentEmail.expiresAt && new Date(consentEmail.expiresAt) < new Date()) {
        const sender = await senderLabelForUser(consentEmail.userId);
        return res.send(renderConsentExpiredPage(sender.phrase));
      }
      
      const sender = await senderLabelForUser(consentEmail.userId);
      // Word the purpose for the meeting this link belongs to: an internal meeting is not an attendance note.
      const meetings = await storage.getScheduledMeetingsByUser(consentEmail.userId);
      const linkedMeeting =
        meetings.find(m => m.preConsentEmailId === consentEmail.id) ??
        meetings.find(m => consentEmailsForMeeting([consentEmail], m).length > 0);
      res.send(renderConsentDecisionPage(token, sender.capitalised, linkedMeeting?.recordingType));
    } catch (error) {
      next(error);
    }
  });

  // ==================== SCHEDULED MEETINGS API ====================
  
  // Get upcoming scheduled meetings (next 7 days)
  app.get("/api/scheduled-meetings", isAuthenticated, pollingLimiter, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const daysAhead = parseInt(req.query.daysAhead as string) || 7;
      
      const meetings = await storage.getUpcomingScheduledMeetings(userId, daysAhead);
      res.json(meetings);
    } catch (error: any) {
      console.error("[SCHEDULED_MEETINGS] Error listing upcoming meetings:", error);
      const msg = String(error?.message || error || "");
      if (
        msg.includes("reminder_30m_sent_at") ||
        msg.includes("reminder_10m_sent_at")
      ) {
        return res.status(500).json({
          message:
            "Database is missing meeting reminder columns. Run scripts/meeting-reminder-columns.sql (or npm run db:push), then retry.",
          code: "SCHEMA_MIGRATION_REQUIRED",
        });
      }
      next(error);
    }
  });
  
  app.get("/api/scheduled-meetings/by-case/:caseId", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { caseId } = req.params;
      
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) {
        return res.status(404).json({ message: "Case not found" });
      }
      
      const meetings = await storage.getScheduledMeetingsByCase(caseId, userId);
      res.json(meetings);
    } catch (error) {
      next(error);
    }
  });
  
  // Poll calendar and sync meetings
  app.post("/api/scheduled-meetings/sync", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      
      const { meetingSchedulerService, CalendarSyncError } = await import("./services/meetingSchedulerService");
      let meetings;
      try {
        meetings = await meetingSchedulerService.pollCalendarMeetings(userId);
      } catch (syncErr) {
        if (syncErr instanceof CalendarSyncError) {
          // Never 502: the proxy in front of the app would replace this message with its own page.
          return res.status(424).json({ message: syncErr.message, code: "calendar_sync_failed", failures: syncErr.failures });
        }
        throw syncErr;
      }
      const warnings = meetingSchedulerService.lastSyncFailures.get(userId) ?? [];
      
      await storage.createAuditLog({
        eventType: 'calendar_synced',
        userId,
        ipAddress: req.ip || req.socket?.remoteAddress,
        metadata: { meetingsCount: meetings.length },
        severity: 'info',
      });
      
      res.json({ success: true, meetings, warnings });
    } catch (error: any) {
      console.error('[SCHEDULED_MEETINGS] Error syncing calendar:', error);
      
      if (error.message?.includes('not connected')) {
        return res.status(400).json({ 
          message: "Calendar not connected. Please connect Google Calendar or Outlook in Settings.",
          needsCalendarConnection: true,
        });
      }
      
      next(error);
    }
  });

  // Create a new meeting and push it to the user's connected calendar
  // The calendar refused the saved sign-in (revoked or expired). Status 502 must not be
  // used here or below: the proxy in front of the app swaps a 502 body for its own
  // error page, so the user would see "no reply" instead of this message.
  const calendarReconnectResponse = (providerName: "Google" | "Outlook", reason?: string) => ({
    message:
      providerName === "Outlook" && reason === "outlook_unavailable"
        ? "Outlook isn't available on the Microsoft account you connected, so LegalNote can't create a Teams meeting there. Disconnect Outlook in Settings to schedule with Google Calendar, or ask IT to restore Outlook."
        : `Your ${providerName} Calendar connection has expired. Reconnect your calendar, then schedule again.`,
    code: "calendar_reconnect_required",
    needsCalendarConnection: true,
  });

  app.post("/api/scheduled-meetings", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;

      const createSchema = z.object({
        title: z.string().trim().min(1).max(500),
        description: z.string().trim().max(5000).optional().nullable(),
        startTime: z.string().min(1),
        endTime: z.string().min(1).optional().nullable(),
        meetingUrl: z.union([z.string().url().max(1000), z.literal(""), z.null()]).optional(),
        /** Default true when no meetingUrl — mint Meet (Google) or Teams (Outlook) */
        createConference: z.boolean().optional().default(true),
        caseId: z.string().min(1).optional().nullable(),
        provider: z.enum(["google", "outlook"]).optional(),
        attendees: z
          .array(
            z.object({
              email: z.string().email().max(255),
              name: z.string().trim().max(200).optional(),
            }),
          )
          .max(50)
          .optional()
          .default([]),
        clientEmail: z.union([z.string().email().max(255), z.literal(""), z.null()]).optional(),
        clientName: z.union([z.string().trim().max(200), z.literal(""), z.null()]).optional(),
        /** Same value on a retry of the same click, so a retry never makes a second meeting. */
        idempotencyKey: z.string().regex(SCHEDULE_IDEMPOTENCY_KEY_PATTERN).optional(),
      });

      const parsed = createSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: "Invalid meeting details",
          errors: parsed.error.flatten(),
        });
      }

      const data = parsed.data;
      const startTime = new Date(data.startTime);
      if (isNaN(startTime.getTime()) || startTime.getTime() <= Date.now()) {
        return res.status(400).json({
          message: "That start time has already passed. Choose a later time or another date.",
        });
      }

      let endTime: Date | undefined;
      if (data.endTime) {
        endTime = new Date(data.endTime);
        if (isNaN(endTime.getTime()) || endTime <= startTime) {
          return res.status(400).json({ message: "End time must be after start time" });
        }
      } else {
        endTime = new Date(startTime.getTime() + 60 * 60 * 1000);
      }

      if (data.caseId) {
        const caseData = await storage.getCase(data.caseId, userId);
        if (!caseData) {
          return res.status(403).json({ message: "Case not found or not authorized" });
        }
      }

      const connections = await getConnectedProviders(userId, storage);
      const outlookConnected = connections.outlook.connected;
      const googleConnected = connections.google.connected;

      if (!googleConnected && !outlookConnected) {
        return res.status(400).json({
          message: "Calendar not connected. Please connect Google Calendar or Outlook in Settings.",
          needsCalendarConnection: true,
        });
      }

      if (data.provider === "google" && !googleConnected) {
        return res.status(400).json({
          message: "Google Calendar is not connected.",
          needsCalendarConnection: true,
        });
      }
      if (data.provider === "outlook" && !outlookConnected) {
        return res.status(400).json({
          message: "Outlook Calendar is not connected.",
          needsCalendarConnection: true,
        });
      }

      const sessionProvider =
        req.user?.authProvider === "google" || req.user?.authProvider === "microsoft"
          ? req.user.authProvider
          : null;
      const provider: "google" | "outlook" =
        data.provider ||
        resolveScheduleProvider({
          sessionProvider,
          loginEmail: req.user?.claims?.email,
          googleEmail: connections.google.email,
          outlookEmail: connections.outlook.email,
          // A connection Google/Microsoft already refused is not a usable default.
          googleConnected: googleConnected && !connections.google.needsReconnect,
          outlookConnected: outlookConnected && !connections.outlook.needsReconnect,
        });

      // Google/Microsoft already refused this connection: say so before trying again.
      if (connections[provider].needsReconnect) {
        return res.status(400).json(
          calendarReconnectResponse(provider === "google" ? "Google" : "Outlook", connections[provider].reconnectReason),
        );
      }

      const providedMeetingUrl =
        data.meetingUrl && data.meetingUrl.trim().length > 0
          ? data.meetingUrl.trim()
          : undefined;
      const createConference = providedMeetingUrl ? false : data.createConference !== false;
      const attendees = (data.attendees || []).filter((a) => a.email);
      const description = data.description?.trim() || undefined;

      if (!providedMeetingUrl && !createConference) {
        return res.status(400).json({
          message:
            "Provide a meeting URL or allow LegalNote to create a Google Meet / Teams link.",
        });
      }

      const googleEventId =
        provider === "google" && data.idempotencyKey
          ? googleEventIdForScheduleRequest(userId, data.idempotencyKey)
          : undefined;
      if (googleEventId) {
        // The first attempt finished after the browser gave up (proxy 502/504 or a
        // deploy). Hand back the meeting it made instead of creating another.
        const existingMeeting = await storage.getScheduledMeetingByCalendarEvent(
          userId,
          googleEventId,
          "google",
        );
        if (existingMeeting) {
          return res.status(200).json(existingMeeting);
        }
      }

      let calendarEventId: string | undefined;
      let meetingUrl = providedMeetingUrl;
      let meetingPlatform: "zoom" | "teams" | "meet" | "webex" | undefined;

      if (provider === "outlook") {
        const outlookResult = await createOutlookMeetingCalendarEvent(
          userId,
          {
            title: data.title,
            description,
            startTime,
            endTime,
            meetingUrl: providedMeetingUrl,
            attendees,
            createConference,
          },
          storage,
          getCanonicalBaseUrl(req),
        );

        if (!outlookResult.success || !outlookResult.eventId) {
          const detail = outlookResult.error || "Unknown error";
          if (isCalendarTokenExpiredError(detail)) {
            return res.status(400).json(calendarReconnectResponse("Outlook"));
          }
          // Client-actionable Graph/Teams failures should not look like infrastructure 502s.
          const clientFault = /timed out|Teams join link|Microsoft Graph|paste a meeting|Google Meet|mailbox/i.test(
            detail,
          );
          return res.status(clientFault ? 400 : 500).json({
            message: clientFault
              ? detail
              : `Failed to create Outlook calendar event: ${detail}`,
          });
        }
        calendarEventId = outlookResult.eventId;
        if (outlookResult.meetingUrl) {
          meetingUrl = outlookResult.meetingUrl;
        }
        if (outlookResult.meetingPlatform === "teams" || outlookResult.meetingPlatform === "meet") {
          meetingPlatform = outlookResult.meetingPlatform;
        }
      } else {
        const googleResult = await createMeetingCalendarEvent(
          userId,
          {
            title: data.title,
            description,
            startTime,
            endTime,
            meetingUrl: providedMeetingUrl,
            attendees,
            createConference,
            googleEventId,
          },
          storage,
        );
        if (!googleResult.success || !googleResult.eventId) {
          const detail = googleResult.error || "Unknown error";
          if (isCalendarTokenExpiredError(detail)) {
            return res.status(400).json(calendarReconnectResponse("Google"));
          }
          // Client-actionable Google/Meet failures should not look like infrastructure 502s.
          const clientFault =
            /timed out|Google Meet|Meet link|Google Calendar|paste a meeting|not connected|not enabled/i.test(
              detail,
            );
          return res.status(clientFault ? 400 : 500).json({
            message: clientFault
              ? detail
              : `Failed to create Google calendar event: ${detail}`,
          });
        }
        calendarEventId = googleResult.eventId;
        if (googleResult.meetingUrl) {
          meetingUrl = googleResult.meetingUrl;
        }
        if (googleResult.meetingPlatform) {
          meetingPlatform = googleResult.meetingPlatform;
        }
      }

      if (!meetingPlatform && meetingUrl) {
        const urlLower = meetingUrl.toLowerCase();
        if (urlLower.includes("zoom.us")) meetingPlatform = "zoom";
        else if (urlLower.includes("teams.microsoft.com") || urlLower.includes("teams.live.com")) {
          meetingPlatform = "teams";
        } else if (urlLower.includes("meet.google.com")) meetingPlatform = "meet";
        else if (urlLower.includes("webex.com")) meetingPlatform = "webex";
      }

      if (!meetingUrl) {
        if (calendarEventId) {
          try {
            if (provider === "outlook") {
              await deleteOutlookCalendarEvent(
                userId,
                calendarEventId,
                storage,
                getCanonicalBaseUrl(req),
              );
            } else {
              await deleteCalendarEvent(userId, calendarEventId, storage);
            }
          } catch (cleanupErr) {
            console.warn(
              "[SCHEDULED_MEETINGS] Failed to clean up link-less calendar event:",
              cleanupErr,
            );
          }
        }
        return res.status(500).json({
          message: createConference
            ? "Calendar event was created without a join link. Please try again or paste a meeting URL."
            : "A meeting join URL is required so invitees can access the meeting.",
        });
      }

      const clientEmail =
        data.clientEmail && data.clientEmail.trim().length > 0
          ? data.clientEmail.trim()
          : attendees[0]?.email;
      const clientName =
        data.clientName && data.clientName.trim().length > 0
          ? data.clientName.trim()
          : clientEmail
            ? attendees.find((a) => a.email.toLowerCase() === clientEmail.toLowerCase())?.name ||
              attendees[0]?.name ||
              clientEmail
            : undefined;
      const guestClaimToken = clientEmail ? undefined : crypto.randomBytes(32).toString("hex");

      const { shouldDefaultAutoRecordEnabled } = await import("./services/featureAccessService");
      const autoRecordEnabled = await shouldDefaultAutoRecordEnabled(userId, clientEmail);

      const meeting = await storage.createScheduledMeeting({
        userId,
        caseId: data.caseId || undefined,
        calendarEventId,
        calendarProvider: provider,
        title: data.title,
        description,
        meetingUrl,
        meetingPlatform,
        startTime,
        endTime,
        attendees,
        clientEmail: clientEmail || undefined,
        clientName: clientName || undefined,
        guestClaimToken,
        autoRecordEnabled,
        consentStatus: "pending",
        status: "scheduled",
      });

      // Do not await outbound mail — email provider latency was causing Cloudflare 502s on schedule.
      if (attendees.length > 0 && meetingUrl) {
        void (async () => {
          try {
            const { sendMeetingInviteConfirmationEmail } = await import("./email");
            const schedulingUser = await storage.getUser(userId);
            const firmProfile = await storage.getFirmProfile(schedulingUser?.firmId);
            const firmName = firmProfile?.firmName?.trim() || null;
            const firmLogoUrl = firmProfile?.logoUrl?.trim() || null;
            const results = await Promise.allSettled(
              attendees.map((a) =>
                sendMeetingInviteConfirmationEmail({
                  to: a.email,
                  recipientName: a.name,
                  meetingTitle: data.title,
                  startTime,
                  endTime,
                  meetingUrl,
                  meetingPlatform,
                  firmName,
                  firmLogoUrl,
                }),
              ),
            );
            for (const r of results) {
              if (r.status === "rejected") {
                console.warn("[SCHEDULED_MEETINGS] Invite confirmation email failed:", r.reason);
              } else if (!r.value.success) {
                console.warn("[SCHEDULED_MEETINGS] Invite confirmation email failed:", r.value.error);
              }
            }
          } catch (emailErr) {
            console.warn(
              "[SCHEDULED_MEETINGS] Invite confirmation emails failed (non-blocking):",
              emailErr,
            );
          }
        })();
      }

      await storage.createAuditLog({
        eventType: "meeting_scheduled",
        userId,
        caseId: data.caseId || undefined,
        ipAddress: req.ip || req.socket?.remoteAddress,
        metadata: {
          meetingId: meeting.id,
          meetingTitle: meeting.title,
          startTime: meeting.startTime,
          calendarProvider: provider,
          calendarEventId,
          attendeeCount: attendees.length,
          guestClaimLink: Boolean(guestClaimToken),
          meetingUrl: meetingUrl || null,
          meetingPlatform: meetingPlatform || null,
          conferenceAutoCreated: createConference && !providedMeetingUrl,
          inviteEmailsQueued: attendees.length > 0,
        },
        severity: "info",
      });

      res.status(201).json(meeting);
    } catch (error) {
      console.error("[SCHEDULED_MEETINGS] Error creating meeting:", error);
      next(error);
    }
  });

  // --- Meeting booking proposals (propose times → client picks) ---
  app.post("/api/meeting-booking-proposals", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const createSchema = z.object({
        title: z.string().trim().min(1).max(500),
        description: z.string().trim().max(5000).optional().nullable(),
        clientEmail: z.union([z.string().email().max(255), z.literal(""), z.null()]).optional(),
        clientName: z.string().trim().max(200).optional().nullable(),
        caseId: z.string().min(1).optional().nullable(),
        durationMinutes: z.number().int().min(15).max(240).default(30),
        provider: z.enum(["google", "outlook"]).optional(),
        slots: z
          .array(
            z.object({
              startsAt: z.string().min(1),
              endsAt: z.string().min(1).optional(),
            }),
          )
          .min(2)
          .max(5),
        expiresAt: z.string().optional().nullable(),
      });

      const parsed = createSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: "Invalid booking proposal",
          errors: parsed.error.flatten(),
        });
      }

      const data = parsed.data;
      const {
        createMeetingBookingProposal,
      } = await import("./services/meetingBookingService");

      const proposal = await createMeetingBookingProposal({
        userId,
        title: data.title,
        description: data.description || undefined,
        clientEmail: data.clientEmail || undefined,
        clientName: data.clientName || undefined,
        caseId: data.caseId || undefined,
        durationMinutes: data.durationMinutes,
        calendarProvider: data.provider,
        slots: data.slots.map((s) => {
          const startsAt = new Date(s.startsAt);
          const endsAt = s.endsAt
            ? new Date(s.endsAt)
            : new Date(startsAt.getTime() + data.durationMinutes * 60 * 1000);
          return { startsAt, endsAt };
        }),
        expiresAt: data.expiresAt ? new Date(data.expiresAt) : undefined,
        baseUrl: getCanonicalBaseUrl(req),
      });

      res.status(201).json(proposal);
    } catch (error: any) {
      if (error?.status) {
        return res.status(error.status).json({
          message: error.message,
          needsCalendarConnection: error.needsCalendarConnection || undefined,
        });
      }
      console.error("[MEETING_BOOKING] Error creating proposal:", error);
      next(error);
    }
  });

  app.get("/api/meeting-booking-proposals", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const status =
        typeof req.query.status === "string" && req.query.status.length > 0
          ? req.query.status
          : undefined;
      const { listMeetingBookingProposals } = await import("./services/meetingBookingService");
      const proposals = await listMeetingBookingProposals(userId, { status });
      res.json(proposals);
    } catch (error) {
      console.error("[MEETING_BOOKING] Error listing proposals:", error);
      next(error);
    }
  });

  app.post(
    "/api/meeting-booking-proposals/:id/cancel",
    isAuthenticated,
    async (req: any, res, next) => {
      try {
        const userId = req.user.claims.sub;
        const { cancelMeetingBookingProposal } = await import("./services/meetingBookingService");
        const updated = await cancelMeetingBookingProposal(userId, req.params.id);
        res.json(updated);
      } catch (error: any) {
        if (error?.status) {
          return res.status(error.status).json({ message: error.message });
        }
        console.error("[MEETING_BOOKING] Error cancelling proposal:", error);
        next(error);
      }
    },
  );

  app.patch(
    "/api/meeting-booking-proposals/:id/slots",
    isAuthenticated,
    async (req: any, res, next) => {
      try {
        const userId = req.user.claims.sub;
        const patchSchema = z.object({
          removeSlotIds: z.array(z.string().min(1)).max(5).optional(),
          addSlots: z
            .array(
              z.object({
                startsAt: z.string().min(1),
                endsAt: z.string().min(1).optional(),
              }),
            )
            .max(5)
            .optional(),
          notifyClient: z.boolean().optional().default(true),
        });

        const parsed = patchSchema.safeParse(req.body);
        if (!parsed.success) {
          return res.status(400).json({
            message: "Invalid slot update",
            errors: parsed.error.flatten(),
          });
        }

        const data = parsed.data;
        if (
          (!data.removeSlotIds || data.removeSlotIds.length === 0) &&
          (!data.addSlots || data.addSlots.length === 0)
        ) {
          return res.status(400).json({ message: "No slot changes provided" });
        }

        const { updateMeetingBookingProposalSlots } = await import(
          "./services/meetingBookingService"
        );

        const proposal = await updateMeetingBookingProposalSlots({
          userId,
          proposalId: req.params.id,
          removeSlotIds: data.removeSlotIds,
          addSlots: (data.addSlots ?? []).map((s) => ({
            startsAt: new Date(s.startsAt),
            endsAt: s.endsAt ? new Date(s.endsAt) : undefined,
          })),
          notifyClient: data.notifyClient,
          baseUrl: getCanonicalBaseUrl(req),
        });

        res.json(proposal);
      } catch (error: any) {
        if (error?.status) {
          return res.status(error.status).json({ message: error.message });
        }
        console.error("[MEETING_BOOKING] Error updating proposal slots:", error);
        next(error);
      }
    },
  );

  // --- LegalNote's own discovery-call booking (legalnote.ai/talk) ---
  app.get("/api/public/discovery-call/availability", generalApiLimiter, async (req, res, next) => {
    try {
      const { getDiscoveryAvailability } = await import("./services/discoveryBookingService");
      res.setHeader("Cache-Control", "no-store");
      res.json(await getDiscoveryAvailability(getCanonicalBaseUrl(req)));
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/public/discovery-call", discoveryBookingLimiter, async (req, res, next) => {
    try {
      const bodySchema = z.object({
        startsAt: z.string().datetime(),
        name: z.string().trim().min(2).max(120),
        email: z.string().trim().toLowerCase().email().max(255),
        firm: z.string().trim().max(160).optional().nullable(),
        intakeAnswer: z.string().trim().max(600).optional().nullable(),
        source: z.string().trim().max(60).regex(/^[a-z0-9_-]*$/i).optional().nullable(),
        /** Honeypot: hidden from people, filled by bots. */
        website: z.string().max(0).optional().nullable(),
      });
      const parsed = bodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Please choose a time and enter your name and a valid email address." });
      }
      const { bookDiscoveryCall } = await import("./services/discoveryBookingService");
      const result = await bookDiscoveryCall({
        startsAt: new Date(parsed.data.startsAt),
        name: parsed.data.name,
        email: parsed.data.email,
        firm: parsed.data.firm,
        intakeAnswer: parsed.data.intakeAnswer,
        source: parsed.data.source,
        baseUrl: getCanonicalBaseUrl(req),
      });
      const { notifyHq } = await import("./services/hqWebhook");
      notifyHq({
        type: "booking.created",
        data: {
          name: parsed.data.name,
          email: parsed.data.email,
          firm: parsed.data.firm ?? null,
          startsAt: new Date(result.startsAt).toISOString(),
          source: parsed.data.source ?? null,
          intakeAnswer: parsed.data.intakeAnswer ?? null,
        },
      });
      res.json({ status: "booked", startsAt: result.startsAt, endsAt: result.endsAt, platform: result.platform });
    } catch (error: any) {
      if (error?.status) return res.status(error.status).json({ message: error.message });
      console.error("[DISCOVERY_BOOKING] Error booking call:", error);
      next(error);
    }
  });

  // --- Personal booking links (one person, one link, /talk style) ---
  const personalLinkError = (res: any, next: any, error: any, tag: string) => {
    if (error?.status) return res.status(error.status).json({ message: error.message });
    console.error(`[PERSONAL_LINK] ${tag}:`, error);
    next(error);
  };

  app.get("/api/booking-links/enabled", isAuthenticated, async (req: any, res, next) => {
    try {
      const { isLinkOwner } = await import("./services/personalBookingLinkService");
      res.json({ enabled: await isLinkOwner(req.user.claims.sub) });
    } catch (error) {
      personalLinkError(res, next, error, "Error checking access");
    }
  });

  app.get("/api/booking-links", isAuthenticated, async (req: any, res, next) => {
    try {
      const svc = await import("./services/personalBookingLinkService");
      const owner = await svc.requireLinkOwner(req.user.claims.sub);
      res.json({ links: await svc.listPersonalLinks(owner, getCanonicalBaseUrl(req)) });
    } catch (error) {
      personalLinkError(res, next, error, "Error listing links");
    }
  });

  const personalLinkBody = z.object({
    guestName: z.string().trim().min(2).max(120),
    guestEmail: z.union([z.string().trim().toLowerCase().email().max(255), z.literal(""), z.null()]).optional(),
    title: z.string().trim().min(2).max(120),
    note: z.string().trim().max(600).optional().nullable(),
    durationMinutes: z.number().int(),
    recordCall: z.boolean(),
    slots: z.array(z.string().datetime()).max(5).optional(),
    windows: z
      .array(z.object({ start: z.string().datetime(), end: z.string().datetime().nullable().optional() }))
      .max(10)
      .optional(),
    extraGuests: z
      .array(z.object({ name: z.string().trim().max(120).optional().nullable(), email: z.string().trim().toLowerCase().email().max(255) }))
      .max(8)
      .optional(),
  });
  const personalLinkBodyError = (error: z.ZodError) => {
    const field = error.issues[0]?.path[0];
    if (field === "guestEmail") return "Their email doesn't look right. Put one address there, and use Add another person for the others.";
    if (field === "extraGuests") return "One of the other email addresses doesn't look right.";
    if (field === "guestName") return "Add their name.";
    if (field === "title") return "Add what the call is about.";
    return "Please add a name, what the call is about, and the times.";
  };
  const personalLinkFields = (data: z.infer<typeof personalLinkBody>) => ({
    ...data,
    guestEmail: data.guestEmail || null,
    slots: data.slots?.map((d) => new Date(d)),
    windows: data.windows?.map((w) => ({ start: new Date(w.start), end: w.end ? new Date(w.end) : null })),
  });

  app.post("/api/booking-links", isAuthenticated, async (req: any, res, next) => {
    try {
      const bodySchema = personalLinkBody.extend({
        mode: z.enum(["open", "choose", "fixed"]),
        startsAt: z.string().datetime().optional(),
        sendEmail: z.boolean().optional(),
        emailSendAt: z.string().datetime().nullable().optional(),
      });
      const parsed = bodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: personalLinkBodyError(parsed.error) });
      }
      const svc = await import("./services/personalBookingLinkService");
      const owner = await svc.requireLinkOwner(req.user.claims.sub);
      const result = await svc.createPersonalLink(owner, {
        ...personalLinkFields(parsed.data),
        mode: parsed.data.mode,
        sendEmail: parsed.data.sendEmail,
        emailSendAt: parsed.data.emailSendAt ? new Date(parsed.data.emailSendAt) : null,
        startsAt: parsed.data.startsAt ? new Date(parsed.data.startsAt) : undefined,
        baseUrl: getCanonicalBaseUrl(req),
      });
      res.json(result);
    } catch (error) {
      personalLinkError(res, next, error, "Error creating link");
    }
  });

  app.patch("/api/booking-links/:id", isAuthenticated, async (req: any, res, next) => {
    try {
      const parsed = personalLinkBody.extend({ emailSendAt: z.string().datetime().nullable().optional() }).safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: personalLinkBodyError(parsed.error) });
      }
      const svc = await import("./services/personalBookingLinkService");
      const owner = await svc.requireLinkOwner(req.user.claims.sub);
      const { emailSendAt, ...fields } = parsed.data;
      res.json(
        await svc.updatePersonalLink(owner, req.params.id, {
          ...personalLinkFields(fields),
          emailSendAt: emailSendAt === undefined ? undefined : emailSendAt ? new Date(emailSendAt) : null,
        }),
      );
    } catch (error) {
      personalLinkError(res, next, error, "Error updating link");
    }
  });

  app.post("/api/booking-links/:id/cancel", isAuthenticated, async (req: any, res, next) => {
    try {
      const svc = await import("./services/personalBookingLinkService");
      const owner = await svc.requireLinkOwner(req.user.claims.sub);
      await svc.cancelPersonalLink(owner, req.params.id);
      res.json({ status: "cancelled" });
    } catch (error) {
      personalLinkError(res, next, error, "Error withdrawing link");
    }
  });

  app.get("/api/public/call/:token", generalApiLimiter, async (req, res, next) => {
    try {
      const { getPublicPersonalLink } = await import("./services/personalBookingLinkService");
      res.setHeader("Cache-Control", "no-store");
      res.json(await getPublicPersonalLink(req.params.token, getCanonicalBaseUrl(req)));
    } catch (error) {
      personalLinkError(res, next, error, "Error loading link");
    }
  });

  app.post("/api/public/call/:token", discoveryBookingLimiter, async (req, res, next) => {
    try {
      const bodySchema = z.object({
        startsAt: z.string().datetime(),
        name: z.string().trim().min(2).max(120),
        email: z.string().trim().toLowerCase().email().max(255),
        /** Honeypot: hidden from people, filled by bots. */
        website: z.string().max(0).optional().nullable(),
      });
      const parsed = bodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Please choose a time and enter your name and a valid email address." });
      }
      const { bookPersonalLink } = await import("./services/personalBookingLinkService");
      const result = await bookPersonalLink(req.params.token, {
        startsAt: new Date(parsed.data.startsAt),
        name: parsed.data.name,
        email: parsed.data.email,
        baseUrl: getCanonicalBaseUrl(req),
      });
      const { notifyHq } = await import("./services/hqWebhook");
      notifyHq({
        type: "booking.created",
        data: {
          name: parsed.data.name,
          email: parsed.data.email,
          firm: null,
          startsAt: result.startsAt.toISOString(),
          source: "personal_link",
          intakeAnswer: null,
        },
      });
      res.json({ status: "booked", startsAt: result.startsAt, endsAt: result.endsAt, platform: result.platform, recordCall: result.recordCall });
    } catch (error) {
      personalLinkError(res, next, error, "Error booking link");
    }
  });

  app.get("/api/book/:token", generalApiLimiter, async (req, res, next) => {
    try {
      const { getPublicBookingProposal } = await import("./services/meetingBookingService");
      const payload = await getPublicBookingProposal(req.params.token);
      res.json(payload);
    } catch (error: any) {
      if (error?.status) {
        return res.status(error.status).json({ message: error.message });
      }
      console.error("[MEETING_BOOKING] Error loading public proposal:", error);
      next(error);
    }
  });

  app.post("/api/book/:token", generalApiLimiter, async (req, res, next) => {
    try {
      const bodySchema = z.object({
        slotId: z.string().min(1).max(64),
        guestEmail: z.union([z.string().email().max(255), z.literal(""), z.null()]).optional(),
        guestName: z.string().trim().max(200).optional().nullable(),
      });
      const parsed = bodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Choose a time and enter a valid email address" });
      }

      const { bookMeetingSlot } = await import("./services/meetingBookingService");
      const result = await bookMeetingSlot({
        token: req.params.token,
        slotId: parsed.data.slotId,
        guestEmail: parsed.data.guestEmail || undefined,
        guestName: parsed.data.guestName || undefined,
        baseUrl: getCanonicalBaseUrl(req),
        ipAddress: req.ip || req.socket?.remoteAddress,
      });

      try {
        // Reload proposal owner for SSE — bookMeetingSlot already emailed them.
        const { db } = await import("./db");
        const { meetingBookingProposals } = await import("@shared/schema");
        const { eq } = await import("drizzle-orm");
        const [row] = await db
          .select({ userId: meetingBookingProposals.userId })
          .from(meetingBookingProposals)
          .where(eq(meetingBookingProposals.token, req.params.token))
          .limit(1);
        if (row?.userId) {
          const userClients = sseClients.get(row.userId);
          userClients?.forEach((client) => {
            client.write(
              `data: ${JSON.stringify({ type: "meeting_booking_confirmed" })}\n\n`,
            );
          });
        }
      } catch (sseError) {
        console.warn("[MEETING_BOOKING] SSE notify failed:", sseError);
      }

      res.json({
        status: "booked",
        startsAt: result.startsAt,
        endsAt: result.endsAt,
        meetingUrl: result.meeting.meetingUrl || null,
      });
    } catch (error: any) {
      if (error?.status) {
        return res.status(error.status).json({ message: error.message });
      }
      console.error("[MEETING_BOOKING] Error booking slot:", error);
      next(error);
    }
  });

  app.post("/api/book/:token/decline", generalApiLimiter, async (req, res, next) => {
    try {
      const bodySchema = z.object({
        note: z.string().trim().max(2000).optional().nullable(),
      });
      const parsed = bodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid decline request" });
      }

      const { declineMeetingBooking } = await import("./services/meetingBookingService");
      await declineMeetingBooking({
        token: req.params.token,
        note: parsed.data.note || undefined,
        ipAddress: req.ip || req.socket?.remoteAddress,
      });

      try {
        const { db } = await import("./db");
        const { meetingBookingProposals } = await import("@shared/schema");
        const { eq } = await import("drizzle-orm");
        const [row] = await db
          .select({ userId: meetingBookingProposals.userId })
          .from(meetingBookingProposals)
          .where(eq(meetingBookingProposals.token, req.params.token))
          .limit(1);
        if (row?.userId) {
          const userClients = sseClients.get(row.userId);
          userClients?.forEach((client) => {
            client.write(
              `data: ${JSON.stringify({ type: "meeting_booking_declined" })}\n\n`,
            );
          });
        }
      } catch (sseError) {
        console.warn("[MEETING_BOOKING] SSE notify failed:", sseError);
      }

      res.json({ status: "declined" });
    } catch (error: any) {
      if (error?.status) {
        return res.status(error.status).json({ message: error.message });
      }
      console.error("[MEETING_BOOKING] Error declining booking:", error);
      next(error);
    }
  });

  app.get("/api/join/:token", generalApiLimiter, async (req, res, next) => {
    try {
      const { getPublicGuestClaim } = await import("./services/meetingGuestClaimService");
      const payload = await getPublicGuestClaim(req.params.token);
      res.json(payload);
    } catch (error: any) {
      if (error?.status) {
        return res.status(error.status).json({ message: error.message });
      }
      console.error("[GUEST_CLAIM] Error loading meeting link:", error);
      next(error);
    }
  });

  app.post("/api/join/:token", generalApiLimiter, async (req, res, next) => {
    try {
      const bodySchema = z.object({
        email: z.string().trim().min(3).max(255),
        name: z.string().trim().max(200).optional().nullable(),
      });
      const parsed = bodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ message: "Enter a valid email address" });
      }

      const { claimGuestEmail } = await import("./services/meetingGuestClaimService");
      const result = await claimGuestEmail({
        token: req.params.token,
        email: parsed.data.email,
        name: parsed.data.name,
        baseUrl: getCanonicalBaseUrl(req),
        ipAddress: req.ip || req.socket?.remoteAddress,
      });

      try {
        const { db } = await import("./db");
        const { scheduledMeetings } = await import("@shared/schema");
        const { eq } = await import("drizzle-orm");
        const [row] = await db
          .select({ userId: scheduledMeetings.userId })
          .from(scheduledMeetings)
          .where(eq(scheduledMeetings.guestClaimToken, req.params.token))
          .limit(1);
        if (row?.userId) {
          const userClients = sseClients.get(row.userId);
          userClients?.forEach((client) => {
            client.write(`data: ${JSON.stringify({ type: "meeting_guest_email_added" })}\n\n`);
          });
        }
      } catch (sseError) {
        console.warn("[GUEST_CLAIM] SSE notify failed:", sseError);
      }

      res.json(result);
    } catch (error: any) {
      if (error?.status) {
        return res.status(error.status).json({ message: error.message });
      }
      console.error("[GUEST_CLAIM] Error saving guest email:", error);
      next(error);
    }
  });
  
  // Update scheduled meeting (enable/disable auto-record, set client info, link case)
  app.patch("/api/scheduled-meetings/:id", isAuthenticated, async (req, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { id } = req.params;
      const { autoRecordEnabled, clientEmail, clientName, caseId, title, recordingType } = req.body;
      
      const meeting = await storage.getScheduledMeeting(id);
      if (!meeting || meeting.userId !== userId) {
        return res.status(404).json({ message: "Meeting not found" });
      }
      
      if (meeting.status === 'cancelled') {
        return res.status(400).json({ message: "Cannot update a cancelled meeting" });
      }

      if (autoRecordEnabled === true) {
        const { isFeatureEnabledForUser } = await import("./services/featureAccessService");
        const allowed = await isFeatureEnabledForUser(userId, "calendarAutoRecord");
        if (!allowed) {
          return res.status(403).json({ message: "Auto-record is not available" });
        }
      }
      
      const updates: Partial<ScheduledMeeting> = {};
      if (title !== undefined) {
        if (typeof title !== 'string' || !title.trim()) {
          return res.status(400).json({ message: "Title must be a non-empty string" });
        }
        if (title.trim().length > 500) {
          return res.status(400).json({ message: "Title must be 500 characters or less" });
        }
        updates.title = title.trim();
      }
      if (autoRecordEnabled !== undefined) updates.autoRecordEnabled = !!autoRecordEnabled;
      if (clientEmail !== undefined) {
        if (clientEmail === null || clientEmail === '') {
          updates.clientEmail = null;
          if (clientName === undefined) {
            updates.clientName = null;
          }
        } else if (typeof clientEmail !== 'string') {
          return res.status(400).json({ message: "clientEmail must be a string" });
        } else if (!isConsentRecipientAmongAttendees(meeting, clientEmail)) {
          return res.status(400).json({
            message: "Consent recipient must be selected from this meeting's attendee list",
          });
        } else {
          updates.clientEmail = clientEmail.trim();
          if (clientName === undefined) {
            updates.clientName = resolveConsentRecipientName(meeting, updates.clientEmail);
          }
        }
      }
      if (clientName !== undefined) {
        updates.clientName = clientName === null || clientName === '' ? null : String(clientName).trim();
      }

      const nextEmail =
        updates.clientEmail !== undefined ? updates.clientEmail : meeting.clientEmail;
      const nextName =
        updates.clientName !== undefined ? updates.clientName : meeting.clientName;
      if (nextEmail && !nextName) {
        updates.clientName = resolveConsentRecipientName(meeting, nextEmail);
      }
      
      let linkedMatterKind: string | null | undefined;
      if (caseId !== undefined) {
        if (caseId) {
          const caseData = await storage.getCase(caseId, userId);
          if (!caseData) {
            return res.status(403).json({ message: "Case not found or not authorized" });
          }
          updates.caseId = caseId;
          linkedMatterKind = caseData.matterKind;
        } else {
          updates.caseId = null;
          updates.recordingType = null;
        }
      }

      // Meeting type for the bot recording's session, checked against the linked matter.
      const nextCaseId = updates.caseId !== undefined ? updates.caseId : meeting.caseId;
      const nextRecordingType =
        recordingType !== undefined ? recordingType : updates.caseId ? meeting.recordingType : undefined;
      if (nextRecordingType !== undefined && updates.recordingType !== null) {
        if (nextRecordingType === null || nextRecordingType === "") {
          updates.recordingType = null;
        } else if (!nextCaseId) {
          return res.status(400).json({ message: "Link a matter before choosing the meeting type" });
        } else {
          if (linkedMatterKind === undefined) {
            linkedMatterKind = (await storage.getCase(nextCaseId, userId))?.matterKind;
          }
          const check = validateRecordingType(nextRecordingType, { matterKind: linkedMatterKind });
          if (check.ok) {
            updates.recordingType = check.recordingType;
          } else if (recordingType !== undefined) {
            return res.status(400).json({ message: check.message });
          } else {
            // The new matter does not allow the earlier choice; fall back to its default.
            updates.recordingType = null;
          }
        }
      }
      
      const updated = await storage.updateScheduledMeeting(id, updates);
      res.json(updated);
    } catch (error) {
      next(error);
    }
  });
  
  // Cancel a scheduled meeting
  app.post("/api/scheduled-meetings/:id/cancel", isAuthenticated, async (req, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { id } = req.params;
      const { reason } = req.body;
      
      if (reason !== undefined && (typeof reason !== 'string' || reason.length > 1000)) {
        return res.status(400).json({ message: "Reason must be a string of 1000 characters or less" });
      }
      
      const meeting = await storage.getScheduledMeeting(id);
      if (!meeting || meeting.userId !== userId) {
        return res.status(404).json({ message: "Meeting not found" });
      }
      
      if (meeting.status !== 'scheduled') {
        return res.status(400).json({ message: `Cannot cancel a ${meeting.status} meeting` });
      }
      
      // A bot already sent to this meeting leaves with it. While it is recording, the
      // solicitor stops it from the widget instead, so the note is still produced.
      let botLeft = false;
      const liveImport = meeting.meetingImportId ? await storage.getMeetingImport(meeting.meetingImportId) : undefined;
      if (liveImport && liveImport.userId === userId && liveImport.status === 'live' && liveImport.recallBotId) {
        const { recallService } = await import("./services/recallService");
        const { USER_CANCELLED_LIVE_BOT_MESSAGE } = await import("@shared/liveBotLifecycle");
        let botStatus = liveImport.botStatus;
        try {
          botStatus = recallService.getBotStatusCode(await recallService.getBot(liveImport.recallBotId)) || botStatus;
        } catch {
          // Use the stored status.
        }
        if (botStatus === 'in_call_recording') {
          return res.status(409).json({
            message: "LegalNote is recording this meeting. Stop it from the recording widget first, then cancel.",
          });
        }
        try {
          await recallService.leaveCall(liveImport.recallBotId);
          botLeft = true;
        } catch (leaveErr) {
          console.error(`[MEETING_CANCEL] Bot could not leave: ${leaveErr instanceof Error ? leaveErr.message : leaveErr}`);
        }
        await storage.updateMeetingImport(liveImport.id, {
          status: 'failed',
          botStatus: botLeft ? 'left_user_cancelled' : (botStatus || 'left_user_cancelled'),
          errorMessage: USER_CANCELLED_LIVE_BOT_MESSAGE,
        });
      }

      // The meeting is cancelled in LegalNote even if the calendar can't be reached, so a
      // broken calendar connection never traps a meeting. The solicitor is told to remove
      // the event themselves. (Never answer 502 here: the proxy replaces it with its own page.)
      let calendarDeleteResult: { success: boolean; error?: string } | null = null;
      if (meeting.calendarEventId && !meeting.calendarEventId.startsWith('rescheduled-')) {
        try {
          if (meeting.calendarProvider === 'outlook') {
            calendarDeleteResult = await deleteOutlookCalendarEvent(
              userId,
              meeting.calendarEventId,
              storage,
              getCanonicalBaseUrl(req),
            );
          } else {
            calendarDeleteResult = await deleteCalendarEvent(userId, meeting.calendarEventId, storage);
          }
        } catch (calErr) {
          calendarDeleteResult = { success: false, error: calErr instanceof Error ? calErr.message : String(calErr) };
        }
        if (!calendarDeleteResult.success) {
          console.warn(`[MEETING_CANCEL] Calendar event not removed for meeting ${meeting.id}: ${calendarDeleteResult.error}`);
        }
      }

      const updated = await storage.updateScheduledMeeting(id, {
        status: 'cancelled',
        cancellationReason: reason || null,
      });
      
      if (meeting.clientEmail) {
        try {
          const { sendBrandedClientNoticeEmail } = await import("./email");
          const sender = await senderLabelForUser(userId);
          const who = sender.phrase
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;");
          await sendBrandedClientNoticeEmail({
            to: meeting.clientEmail,
            subject: "Meeting cancelled",
            heading: "Meeting cancelled",
            messageHtml: `<p style="margin:0 0 12px;">A meeting with ${who} has been cancelled.${reason ? " Please contact them if you need further details." : ""}</p><p style="margin:0;">If you have questions, reply to ${who} directly.</p>`,
          });
        } catch (emailErr) {
          console.log(`[MEETING_CANCEL] Notification email failed (non-blocking): ${emailErr}`);
        }
      }
      
      await storage.createAuditLog({
        eventType: 'meeting_cancelled',
        userId,
        caseId: meeting.caseId || undefined,
        ipAddress: req.ip || req.socket?.remoteAddress,
        metadata: {
          meetingId: meeting.id,
          meetingTitle: meeting.title,
          reason: reason || 'No reason provided',
          startTime: meeting.startTime,
          clientEmail: meeting.clientEmail,
          calendarEventDeleted: !!calendarDeleteResult?.success,
          botLeft,
        },
        severity: 'info',
      });

      const calendarName = meeting.calendarProvider === 'outlook' ? 'Outlook' : 'Google';
      res.json({
        ...updated,
        calendarRemoved: calendarDeleteResult ? calendarDeleteResult.success : null,
        ...(calendarDeleteResult && !calendarDeleteResult.success
          ? { calendarMessage: `Cancelled in LegalNote, but your ${calendarName} Calendar couldn't be reached. Delete the event there too.` }
          : {}),
      });
    } catch (error) {
      next(error);
    }
  });
  
  // Reschedule a meeting
  app.post("/api/scheduled-meetings/:id/reschedule", isAuthenticated, async (req, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { id } = req.params;
      const { newStartTime, newEndTime, title } = req.body;
      
      if (!newStartTime) {
        return res.status(400).json({ message: "New start time is required" });
      }

      let nextTitle: string | undefined;
      if (title !== undefined) {
        if (typeof title !== 'string' || !title.trim()) {
          return res.status(400).json({ message: "Title must be a non-empty string" });
        }
        if (title.trim().length > 500) {
          return res.status(400).json({ message: "Title must be 500 characters or less" });
        }
        nextTitle = title.trim();
      }
      
      const meeting = await storage.getScheduledMeeting(id);
      if (!meeting || meeting.userId !== userId) {
        return res.status(404).json({ message: "Meeting not found" });
      }
      
      if (meeting.status !== 'scheduled') {
        return res.status(400).json({ message: `Cannot reschedule a ${meeting.status} meeting` });
      }
      
      const parsedStart = new Date(newStartTime);
      if (isNaN(parsedStart.getTime()) || parsedStart <= new Date()) {
        return res.status(400).json({ message: "New start time must be a valid future date" });
      }
      
      let calendarEventId = `rescheduled-${meeting.calendarEventId}-${Date.now()}`;
      
      let calendarSynced = false;
      let replacementMeetingUrl = meeting.meetingUrl || undefined;
      let replacementPlatform = meeting.meetingPlatform || undefined;
      const attendeesList = Array.isArray(meeting.attendees)
        ? (meeting.attendees as Array<{ email: string; name?: string }>).filter((a) => a.email)
        : [];
      
      if (meeting.calendarEventId && !meeting.calendarEventId.startsWith('rescheduled-')) {
        try {
          if (meeting.calendarProvider === 'outlook') {
            const calResult = await deleteOutlookCalendarEvent(
              userId,
              meeting.calendarEventId,
              storage,
              getCanonicalBaseUrl(req),
            );
            if (!calResult.success) {
              return res.status(502).json({ message: `Failed to void original calendar event: ${calResult.error}` });
            }
          } else {
            const calResult = await deleteCalendarEvent(userId, meeting.calendarEventId, storage);
            if (!calResult.success) {
              return res.status(502).json({ message: `Failed to void original calendar event: ${calResult.error}` });
            }
          }
        } catch (calErr) {
          return res.status(502).json({ message: `Failed to void original calendar event: ${calErr instanceof Error ? calErr.message : String(calErr)}` });
        }
      }
      
      try {
        const parsedEnd = newEndTime ? new Date(newEndTime) : undefined;
        const eventTitle = nextTitle || meeting.title;

        if (meeting.calendarProvider === 'outlook') {
          const outlookResult = await createOutlookMeetingCalendarEvent(
            userId,
            {
              title: eventTitle,
              description: meeting.description || undefined,
              startTime: parsedStart,
              endTime: parsedEnd,
              meetingUrl: meeting.meetingUrl || undefined,
              attendees: attendeesList,
              createConference: !meeting.meetingUrl,
            },
            storage,
            getCanonicalBaseUrl(req),
          );
          if (outlookResult.success && outlookResult.eventId) {
            calendarEventId = outlookResult.eventId;
            calendarSynced = true;
            if (outlookResult.meetingUrl) replacementMeetingUrl = outlookResult.meetingUrl;
            if (outlookResult.meetingPlatform) replacementPlatform = outlookResult.meetingPlatform;
          } else {
            return res.status(502).json({ message: `Failed to create replacement calendar event: ${outlookResult.error}` });
          }
        } else {
          const newCalResult = await createMeetingCalendarEvent(userId, {
            title: eventTitle,
            description: meeting.description || undefined,
            startTime: parsedStart,
            endTime: parsedEnd,
            meetingUrl: meeting.meetingUrl || undefined,
            attendees: attendeesList,
            createConference: !meeting.meetingUrl,
          }, storage);
          if (newCalResult.success && newCalResult.eventId) {
            calendarEventId = newCalResult.eventId;
            calendarSynced = true;
            if (newCalResult.meetingUrl) replacementMeetingUrl = newCalResult.meetingUrl;
            if (newCalResult.meetingPlatform) replacementPlatform = newCalResult.meetingPlatform;
          } else {
            const detail = newCalResult.error || "Unknown error";
            const clientFault =
              /timed out|Google Meet|Meet link|Google Calendar|paste a meeting|not connected|not enabled/i.test(
                detail,
              );
            return res.status(clientFault ? 400 : 502).json({
              message: clientFault
                ? detail
                : `Failed to create replacement calendar event: ${detail}`,
            });
          }
        }
      } catch (calErr) {
        return res.status(502).json({ message: `Calendar sync failed: ${calErr instanceof Error ? calErr.message : String(calErr)}` });
      }

      if (!replacementMeetingUrl) {
        return res.status(502).json({
          message:
            "Replacement calendar event was created without a join link. Please add a meeting URL and try again.",
        });
      }
      
      const validPlatforms = ['zoom', 'teams', 'meet', 'webex'] as const;
      const platform = validPlatforms.includes(replacementPlatform as typeof validPlatforms[number])
        ? (replacementPlatform as typeof validPlatforms[number])
        : undefined;
      const provider = (meeting.calendarProvider === 'google' || meeting.calendarProvider === 'outlook')
        ? meeting.calendarProvider
        : 'google' as const;
      
      const newMeeting = await storage.createScheduledMeeting({
        userId,
        caseId: meeting.caseId || undefined,
        calendarEventId,
        calendarProvider: provider,
        title: nextTitle || meeting.title,
        description: meeting.description || undefined,
        meetingUrl: replacementMeetingUrl,
        meetingPlatform: platform,
        startTime: parsedStart,
        endTime: newEndTime ? new Date(newEndTime) : undefined,
        attendees: Array.isArray(meeting.attendees) ? meeting.attendees : [],
        clientEmail: meeting.clientEmail || undefined,
        clientName: meeting.clientName || undefined,
        autoRecordEnabled: meeting.autoRecordEnabled,
        consentStatus: 'pending',
        status: 'scheduled',
      });
      
      await storage.updateScheduledMeeting(id, {
        status: 'rescheduled',
        replacedByMeetingId: newMeeting.id,
        ...(meeting.guestClaimToken ? { guestClaimToken: null } : {}),
      });

      if (meeting.guestClaimToken) {
        await storage.updateScheduledMeeting(newMeeting.id, {
          guestClaimToken: meeting.guestClaimToken,
        });
      }

      // Fire-and-forget — do not block the reschedule response on email delivery.
      if (attendeesList.length > 0 || meeting.clientEmail) {
        void (async () => {
          try {
            const { sendMeetingInviteConfirmationEmail } = await import("./email");
            const schedulingUser = await storage.getUser(userId);
            const firmProfile = await storage.getFirmProfile(schedulingUser?.firmId);
            const firmName = firmProfile?.firmName?.trim() || null;
            const firmLogoUrl = firmProfile?.logoUrl?.trim() || null;
            const recipients =
              attendeesList.length > 0
                ? attendeesList
                : [{ email: meeting.clientEmail!, name: meeting.clientName || undefined }];
            const results = await Promise.allSettled(
              recipients.map((a) =>
                sendMeetingInviteConfirmationEmail({
                  to: a.email,
                  recipientName: a.name,
                  meetingTitle: nextTitle || meeting.title,
                  startTime: parsedStart,
                  endTime: newEndTime ? new Date(newEndTime) : undefined,
                  meetingUrl: replacementMeetingUrl!,
                  meetingPlatform: platform,
                  isReschedule: true,
                  firmName,
                  firmLogoUrl,
                }),
              ),
            );
            for (const r of results) {
              if (r.status === "rejected") {
                console.warn("[MEETING_RESCHEDULE] Invite confirmation email failed:", r.reason);
              } else if (!r.value.success) {
                console.warn("[MEETING_RESCHEDULE] Invite confirmation email failed:", r.value.error);
              }
            }
          } catch (emailErr) {
            console.log(`[MEETING_RESCHEDULE] Notification email failed (non-blocking): ${emailErr}`);
          }
        })();
      }
      
      await storage.createAuditLog({
        eventType: 'meeting_rescheduled',
        userId,
        caseId: meeting.caseId || undefined,
        ipAddress: req.ip || req.socket?.remoteAddress,
        metadata: {
          originalMeetingId: meeting.id,
          newMeetingId: newMeeting.id,
          originalStartTime: meeting.startTime,
          newStartTime: newStartTime,
          meetingTitle: nextTitle || meeting.title,
          clientEmail: meeting.clientEmail,
          calendarEventCreated: calendarSynced,
        },
        severity: 'info',
      });
      
      res.json({ originalMeeting: meeting, newMeeting });
    } catch (error) {
      next(error);
    }
  });
  
  // Who has been asked for consent to this meeting, and how they responded
  app.get("/api/scheduled-meetings/:id/consent-recipients", isAuthenticated, async (req, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const meeting = await storage.getScheduledMeeting(req.params.id);
      if (!meeting || meeting.userId !== userId) {
        return res.status(404).json({ message: "Meeting not found" });
      }

      const emails = consentEmailsForMeeting(await storage.getPreConsentEmailsByUser(userId), meeting);
      res.json(
        emails.map((e) => ({
          email: e.recipientEmail,
          emailStatus: e.emailStatus,
          response: e.consentResponseStatus,
        })),
      );
    } catch (error) {
      next(error);
    }
  });

  // Send consent emails to the people chosen from this meeting's attendees
  app.post("/api/scheduled-meetings/:id/send-consent", isAuthenticated, async (req, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { id } = req.params;

      const meeting = await storage.getScheduledMeeting(id);
      if (!meeting || meeting.userId !== userId) {
        return res.status(404).json({ message: "Meeting not found" });
      }

      const requested: unknown = req.body?.recipients ?? (meeting.clientEmail ? [meeting.clientEmail] : []);
      if (
        !Array.isArray(requested) ||
        requested.length === 0 ||
        requested.length > 50 ||
        !requested.every((r) => typeof r === "string")
      ) {
        return res.status(400).json({ message: "Choose at least one person to send the consent email to" });
      }

      const seen = new Set<string>();
      const recipients = (requested as string[])
        .map((r) => r.trim())
        .filter((r) => {
          const key = r.toLowerCase();
          if (!r || seen.has(key)) return false;
          seen.add(key);
          return true;
        });

      if (!recipients.every((r) => isConsentRecipientAmongAttendees(meeting, r))) {
        return res.status(400).json({
          message: "Consent recipient must be selected from this meeting's attendee list",
        });
      }

      const previous = consentEmailsForMeeting(await storage.getPreConsentEmailsByUser(userId), meeting);
      const alreadySent = new Set(
        previous.filter((e) => e.emailStatus !== "failed").map((e) => e.recipientEmail.toLowerCase()),
      );
      const toSend = recipients.filter((r) => !alreadySent.has(r.toLowerCase()));
      if (toSend.length === 0) {
        return res.json({ success: true, sent: [], failed: [], message: "Already sent" });
      }

      const { meetingSchedulerService } = await import("./services/meetingSchedulerService");
      const sent: string[] = [];
      const failed: string[] = [];

      for (const recipient of toSend) {
        const isSavedRecipient = meeting.clientEmail?.toLowerCase() === recipient.toLowerCase();
        const attendee = meetingAttendees(meeting).find(
          (a) => a.email.toLowerCase() === recipient.toLowerCase(),
        );
        const clientName =
          (isSavedRecipient ? attendeeDisplayName(meeting.clientName) : undefined) ??
          attendeeDisplayName(attendee?.name) ??
          null;

        let success = false;
        try {
          success = await meetingSchedulerService.sendConsentEmailForMeeting({
            ...meeting,
            clientEmail: recipient,
            clientName,
          });
        } catch (error) {
          console.error(`[SCHEDULED_MEETINGS] Consent email failed for meeting ${meeting.id}:`, error);
        }

        if (success) {
          sent.push(recipient);
          await storage.createAuditLog({
            eventType: 'pre_consent_email_sent',
            userId,
            ipAddress: req.ip || req.socket?.remoteAddress,
            metadata: { meetingId: meeting.id, recipientEmail: recipient },
            severity: 'info',
          });
        } else {
          failed.push(recipient);
        }
      }

      if (sent.length === 0) {
        return res.status(502).json({
          success: false,
          sent,
          failed,
          message: "The consent email could not be sent. Please try again.",
        });
      }

      // The card shows one recipient. A client on a LegalNote meeting stays, because reminders
      // go to them; otherwise it must be someone actually emailed.
      const savedWasEmailed =
        !!meeting.clientEmail &&
        (alreadySent.has(meeting.clientEmail.toLowerCase()) ||
          sent.some((r) => r.toLowerCase() === meeting.clientEmail!.toLowerCase()));
      if (!meeting.clientEmail || (!savedWasEmailed && isReceivedCalendarMeeting(meeting.attendees))) {
        const first = meetingAttendees(meeting).find(
          (a) => a.email.toLowerCase() === sent[0].toLowerCase(),
        );
        await storage.updateScheduledMeeting(meeting.id, {
          clientEmail: sent[0],
          clientName: attendeeDisplayName(first?.name) ?? sent[0],
        });
      }

      res.json({ success: true, sent, failed });
    } catch (error) {
      next(error);
    }
  });
  
  // LegalNote left early and was being held for a possible rejoin; the solicitor
  // says the meeting is over, so make the note from what was recorded now.
  app.post("/api/scheduled-meetings/:id/make-note-now", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const meeting = await storage.getScheduledMeeting(req.params.id);
      if (!meeting || meeting.userId !== userId) {
        return res.status(404).json({ message: "Meeting not found" });
      }
      const imp = meeting.meetingImportId ? await storage.getMeetingImport(meeting.meetingImportId) : undefined;
      if (!imp || imp.userId !== userId) {
        return res.status(400).json({ message: "There is no recording for this meeting yet." });
      }
      const ended = ['done', 'recording_done', 'call_ended'].includes(imp.botStatus || '');
      if (imp.status !== 'live' || !ended) {
        return res.status(409).json({ message: "LegalNote is still in the meeting. Use Stop to end the recording." });
      }
      await storage.updateMeetingImport(imp.id, { holdForRejoinUntil: new Date() });
      await storage.updateScheduledMeeting(meeting.id, { status: 'completed' });
      await storage.createAuditLog({
        eventType: 'meeting_rejoin_hold_released',
        userId,
        caseId: imp.caseId || undefined,
        ipAddress: req.ip || req.socket?.remoteAddress,
        metadata: { meetingId: meeting.id, importId: imp.id },
        severity: 'info',
      });
      // Only once Recall has the recording ready; otherwise the 5-minute check picks it up.
      if (imp.botStatus === 'done' || imp.botStatus === 'recording_done') {
        const { processBotRecording } = await import("./services/recallProcessing");
        const fresh = await storage.getMeetingImport(imp.id);
        processBotRecording(fresh || imp).catch((err: Error) => {
          console.error('[make-note-now] processBotRecording error:', err.message);
        });
      }
      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  });

  // Manually deploy bot for a meeting
  app.post("/api/scheduled-meetings/:id/deploy-bot", isAuthenticated, async (req, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { id } = req.params;
      
      const meeting = await storage.getScheduledMeeting(id);
      if (!meeting || meeting.userId !== userId) {
        return res.status(404).json({ message: "Meeting not found" });
      }

      if (consentDeclinedBlocksBot(meeting.consentStatus)) {
        return res.status(409).json({ message: CONSENT_DECLINED_BOT_MESSAGE });
      }

      if (!meeting.meetingUrl) {
        return res.status(400).json({ message: "No meeting URL detected for this meeting" });
      }

      const { meetingSchedulerService } = await import("./services/meetingSchedulerService");
      const result = await meetingSchedulerService.sendBotFromCard(meeting);

      if (result.success) {
        res.json({
          success: true,
          rejoin: !!result.rejoin,
          importId: result.importId,
          botId: result.botId,
          message: result.rejoin ? "LegalNote is going back into the meeting" : "LegalNote is joining the meeting",
        });
      } else {
        res.status(409).json({
          success: false,
          message: result.reason || "LegalNote could not be sent to the meeting.",
          // A bot is already joining, waiting or in: the app follows that one instead.
          ...(result.alreadyActive ? { alreadyActive: true, importId: result.importId, botId: result.botId } : {}),
        });
      }
    } catch (error) {
      next(error);
    }
  });
  
  // Set meeting URL manually (for meetings without detected URL)
  app.post("/api/scheduled-meetings/:id/set-url", isAuthenticated, async (req, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { id } = req.params;
      const link = cleanMeetingLink(req.body?.meetingUrl);
      if (!link) {
        return res.status(400).json({ message: "Enter a full Zoom, Microsoft Teams, Google Meet or Webex join link" });
      }

      const meeting = await storage.getScheduledMeeting(id);
      if (!meeting || meeting.userId !== userId) {
        return res.status(404).json({ message: "Meeting not found" });
      }

      // Consent emails are matched to a meeting by its link, so they move with it.
      const consentEmails = consentEmailsForMeeting(await storage.getPreConsentEmailsByUser(userId), meeting);
      await Promise.all(
        consentEmails.map((e) => storage.updatePreConsentEmail(e.id, { meetingUrl: link.url })),
      );

      const updated = await storage.updateScheduledMeeting(id, {
        meetingUrl: link.url,
        meetingPlatform: link.platform,
      });

      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  // Re-fetch join URL from the linked calendar event (Google Meet / Teams)
  app.post("/api/scheduled-meetings/:id/refresh-url", isAuthenticated, async (req, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { id } = req.params;

      const meeting = await storage.getScheduledMeeting(id);
      if (!meeting || meeting.userId !== userId) {
        return res.status(404).json({ message: "Meeting not found" });
      }

      const { meetingSchedulerService } = await import("./services/meetingSchedulerService");
      const updated = await meetingSchedulerService.refreshMeetingUrlFromCalendar(meeting);

      if (!updated.meetingUrl) {
        return res.status(404).json({
          message:
            "No join link found on the calendar event. Paste a meeting URL, or reschedule so LegalNote can create a Meet/Teams link.",
        });
      }

      res.json(updated);
    } catch (error: any) {
      console.error("[SCHEDULED_MEETINGS] Error refreshing meeting URL:", error);
      if (error.message?.includes("not connected")) {
        return res.status(400).json({
          message: "Calendar not connected. Please reconnect Google or Outlook in Settings.",
          needsCalendarConnection: true,
        });
      }
      next(error);
    }
  });

  // ============================
  // CLIO INTEGRATION ROUTES
  // ============================

  // Get Clio connection status
  app.get("/api/clio/status", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { clioService } = await import("./clio");

      if (!clioService.isConfigured()) {
        return res.json({
          configured: false,
          connected: false,
          message: "Clio integration not configured. Add CLIO_CLIENT_ID and CLIO_CLIENT_SECRET to connect.",
        });
      }

      const connection = await clioService.getConnection(userId);

      if (!connection) {
        return res.json({
          configured: true,
          connected: false,
        });
      }

      res.json({
        configured: true,
        connected: connection.status === "active",
        status: connection.status,
        firmName: connection.clioFirmName,
        email: connection.clioUserEmail,
        lastSyncAt: connection.lastSyncAt,
        syncEnabled: connection.syncEnabled,
      });
    } catch (error) {
      next(error);
    }
  });

  // Initiate Clio OAuth flow
  app.get("/api/clio/auth", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { clioService } = await import("./clio");

      if (!clioService.isConfigured()) {
        return res.status(503).json({
          message: "Clio integration not configured. Please contact your administrator.",
        });
      }

      const statePayload: OAuthStatePayload = {
        userId,
        provider: 'clio',
        popup: false,
        nonce: generateSecureNonce(),
        createdAt: Date.now(),
      };

      const signedState = signOAuthState(statePayload);
      const authUrl = clioService.getAuthorizationUrl(signedState);

      res.redirect(authUrl);
    } catch (error) {
      next(error);
    }
  });

  // Clio OAuth callback
  app.get("/api/clio/callback", async (req: any, res, next) => {
    try {
      const { code, state, error: oauthError } = req.query;

      if (oauthError) {
        console.error("[Clio] OAuth error:", oauthError);
        return res.redirect("/settings?tab=integrations&clio_error=" + encodeURIComponent(String(oauthError)));
      }

      if (!code || !state) {
        return res.redirect("/settings?tab=integrations&clio_error=missing_code_or_state");
      }

      const stateData = verifyOAuthState(state as string);
      
      if (!stateData || stateData.provider !== 'clio') {
        return res.redirect("/settings?tab=integrations&clio_error=invalid_state");
      }

      const { clioService } = await import("./clio");

      try {
        const tokens = await clioService.exchangeCodeForTokens(code as string);
        const userInfo = await clioService.getCurrentUser(tokens.access_token);

        await clioService.saveConnection(stateData.userId, tokens, userInfo);

        await storage.createAuditLog({
          eventType: 'clio_connected',
          userId: stateData.userId,
          ipAddress: req.ip || req.socket?.remoteAddress,
          metadata: {
            firmName: userInfo.firm.name,
            clioUserId: userInfo.user.id,
          },
          severity: 'info',
        });

        res.redirect("/settings?tab=integrations&clio_connected=true");
      } catch (exchangeError: any) {
        console.error("[Clio] Token exchange error:", exchangeError);
        res.redirect("/settings?tab=integrations&clio_error=" + encodeURIComponent("Failed to connect to Clio"));
      }
    } catch (error) {
      next(error);
    }
  });

  // Disconnect Clio
  app.post("/api/clio/disconnect", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { clioService } = await import("./clio");

      await clioService.disconnectUser(userId);

      await storage.createAuditLog({
        eventType: 'clio_disconnected',
        userId,
        ipAddress: req.ip || req.socket?.remoteAddress,
        metadata: {},
        severity: 'info',
      });

      res.json({ success: true, message: "Disconnected from Clio" });
    } catch (error) {
      next(error);
    }
  });

  // Get Clio matters list
  app.get("/api/clio/matters", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { status, search, limit, offset } = req.query;
      const { clioService } = await import("./clio");

      const accessToken = await clioService.ensureValidToken(userId);
      
      if (!accessToken) {
        return res.status(401).json({
          message: "Clio connection expired. Please reconnect.",
          requiresReconnect: true,
        });
      }

      const matters = await clioService.getMatters(accessToken, {
        status: status as string,
        search: search as string,
        limit: limit ? parseInt(limit as string, 10) : undefined,
        offset: offset ? parseInt(offset as string, 10) : undefined,
      });

      res.json(matters);
    } catch (error: any) {
      if (error.message === "CLIO_TOKEN_EXPIRED") {
        return res.status(401).json({
          message: "Clio connection expired. Please reconnect.",
          requiresReconnect: true,
        });
      }
      next(error);
    }
  });

  // Import a Clio matter as a new case
  app.post("/api/clio/matters/:matterId/import", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { matterId } = req.params;
      const { clioService } = await import("./clio");

      const accessToken = await clioService.ensureValidToken(userId);
      
      if (!accessToken) {
        return res.status(401).json({
          message: "Clio connection expired. Please reconnect.",
          requiresReconnect: true,
        });
      }

      const matter = await clioService.getMatter(accessToken, matterId);
      const caseId = await clioService.importMatterAsCase(userId, matter);

      await storage.createAuditLog({
        eventType: 'clio_matter_imported',
        userId,
        caseId,
        ipAddress: req.ip || req.socket?.remoteAddress,
        metadata: {
          clioMatterId: matterId,
          clioMatterNumber: matter.display_number,
          clientName: matter.client?.name,
        },
        severity: 'info',
      });

      res.json({
        success: true,
        caseId,
        message: `Imported matter "${matter.display_number}" as case`,
      });
    } catch (error: any) {
      if (error.message === "CLIO_TOKEN_EXPIRED") {
        return res.status(401).json({
          message: "Clio connection expired. Please reconnect.",
          requiresReconnect: true,
        });
      }
      next(error);
    }
  });

  // Link an existing case to a Clio matter
  app.post("/api/cases/:caseId/link-clio", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { caseId } = req.params;
      const { matterId } = req.body;
      const { clioService } = await import("./clio");

      const caseData = await storage.getCase(caseId);
      if (!caseData || caseData.createdBy !== userId) {
        return res.status(404).json({ message: "Case not found" });
      }

      const accessToken = await clioService.ensureValidToken(userId);
      
      if (!accessToken) {
        return res.status(401).json({
          message: "Clio connection expired. Please reconnect.",
          requiresReconnect: true,
        });
      }

      const matter = await clioService.getMatter(accessToken, matterId);
      await clioService.linkMatterToCase(userId, caseId, matter);

      await storage.createAuditLog({
        eventType: 'clio_matter_linked',
        userId,
        caseId,
        ipAddress: req.ip || req.socket?.remoteAddress,
        metadata: {
          clioMatterId: matterId,
          clioMatterNumber: matter.display_number,
        },
        severity: 'info',
      });

      res.json({
        success: true,
        message: `Linked case to Clio matter "${matter.display_number}"`,
      });
    } catch (error: any) {
      if (error.message === "CLIO_TOKEN_EXPIRED") {
        return res.status(401).json({
          message: "Clio connection expired. Please reconnect.",
          requiresReconnect: true,
        });
      }
      next(error);
    }
  });

  // Unlink a case from Clio
  app.delete("/api/cases/:caseId/link-clio", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { caseId } = req.params;
      const { clioService } = await import("./clio");

      const caseData = await storage.getCase(caseId);
      if (!caseData || caseData.createdBy !== userId) {
        return res.status(404).json({ message: "Case not found" });
      }

      await clioService.unlinkCase(caseId);

      await storage.createAuditLog({
        eventType: 'clio_matter_unlinked',
        userId,
        caseId,
        ipAddress: req.ip || req.socket?.remoteAddress,
        metadata: {},
        severity: 'info',
      });

      res.json({ success: true, message: "Unlinked case from Clio" });
    } catch (error) {
      next(error);
    }
  });

  // Get linked Clio matters for user
  app.get("/api/clio/links", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { clioService } = await import("./clio");

      const links = await clioService.getMatterLinks(userId);
      res.json(links);
    } catch (error) {
      next(error);
    }
  });

  // ============================
  // SHAREPOINT/ONEDRIVE INTEGRATION ROUTES
  // ============================

  // Get SharePoint/OneDrive connection status
  app.get("/api/storage/status", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { isStorageConnected, getStorageInfo } = await import("./sharepoint");
      
      const [sharePointConnected, oneDriveConnected] = await Promise.all([
        isStorageConnected('sharepoint'),
        isStorageConnected('onedrive'),
      ]);
      
      const connections = await storage.getUserSharePointConnections(userId);
      const sharePointConnection = connections.find(c => c.provider === 'sharepoint');
      const oneDriveConnection = connections.find(c => c.provider === 'onedrive');
      
      const result: any = {
        sharepoint: {
          available: sharePointConnected,
          connected: !!sharePointConnection,
          autoSyncEnabled: sharePointConnection?.autoSyncEnabled ?? false,
          email: sharePointConnection?.email || null,
          driveName: sharePointConnection?.driveName || null,
        },
        onedrive: {
          available: oneDriveConnected,
          connected: !!oneDriveConnection,
          autoSyncEnabled: oneDriveConnection?.autoSyncEnabled ?? false,
          email: oneDriveConnection?.email || null,
          driveName: oneDriveConnection?.driveName || null,
        },
      };
      
      // Get additional info if Replit connectors are available
      if (sharePointConnected && !sharePointConnection) {
        try {
          const info = await getStorageInfo('sharepoint');
          result.sharepoint.availableInfo = {
            email: info.email,
            drive: info.drive,
            sites: info.sites,
          };
        } catch {}
      }
      
      if (oneDriveConnected && !oneDriveConnection) {
        try {
          const info = await getStorageInfo('onedrive');
          result.onedrive.availableInfo = {
            email: info.email,
            drive: info.drive,
          };
        } catch {}
      }
      
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  // Connect SharePoint/OneDrive (save connection after Replit connector auth)
  app.post("/api/storage/connect", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { provider, driveId, siteId } = req.body;
      
      if (!provider || !['sharepoint', 'onedrive'].includes(provider)) {
        return res.status(400).json({ message: "Invalid provider. Use 'sharepoint' or 'onedrive'" });
      }
      
      const { isStorageConnected, getStorageInfo, ensureLegalNoteFolderStructure, getSiteDrives } = await import("./sharepoint");
      
      // Check if Replit connector is available
      const connectorAvailable = await isStorageConnected(provider);
      if (!connectorAvailable) {
        return res.status(400).json({ 
          message: `${provider === 'sharepoint' ? 'SharePoint' : 'OneDrive'} connector not set up. Please connect via Replit Tools first.` 
        });
      }
      
      // Get connection info
      const info = await getStorageInfo(provider);
      
      let targetDriveId = driveId;
      let targetDriveName = info.drive?.name || null;
      
      // For SharePoint, user can specify a site and drive
      if (provider === 'sharepoint' && siteId) {
        const siteDrives = await getSiteDrives(siteId);
        if (siteDrives.length > 0) {
          targetDriveId = siteDrives[0].id;
          targetDriveName = siteDrives[0].name;
        }
      } else if (!targetDriveId && info.drive) {
        targetDriveId = info.drive.id;
      }
      
      if (!targetDriveId) {
        return res.status(400).json({ message: "No drive found. Please select a drive." });
      }
      
      // Create folder structure
      const folders = await ensureLegalNoteFolderStructure(provider, targetDriveId);
      if (!folders.rootFolder) {
        return res.status(500).json({ message: "Failed to create LegalNote folder structure" });
      }
      
      // Save connection
      const connection = await storage.saveSharePointConnection({
        userId,
        provider,
        driveId: targetDriveId,
        driveName: targetDriveName,
        email: info.email,
        status: 'active',
        autoSyncEnabled: true,
      });
      
      await storage.createAuditLog({
        eventType: `${provider}_connected`,
        userId,
        ipAddress: req.ip || req.socket?.remoteAddress,
        metadata: {
          driveId: targetDriveId,
          driveName: targetDriveName,
          email: info.email,
        },
        severity: 'info',
      });
      
      res.json({
        success: true,
        connection: {
          provider: connection.provider,
          driveId: connection.driveId,
          driveName: connection.driveName,
          email: connection.email,
          autoSyncEnabled: connection.autoSyncEnabled,
        },
      });
    } catch (error) {
      next(error);
    }
  });

  // Disconnect SharePoint/OneDrive
  app.delete("/api/storage/disconnect/:provider", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { provider } = req.params;
      
      if (!['sharepoint', 'onedrive'].includes(provider)) {
        return res.status(400).json({ message: "Invalid provider" });
      }
      
      await storage.deleteSharePointConnection(userId, provider as 'sharepoint' | 'onedrive');
      
      await storage.createAuditLog({
        eventType: `${provider}_disconnected`,
        userId,
        ipAddress: req.ip || req.socket?.remoteAddress,
        metadata: {},
        severity: 'info',
      });
      
      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  });

  // Update auto-sync setting
  app.patch("/api/storage/:provider/settings", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { provider } = req.params;
      const { autoSyncEnabled } = req.body;
      
      if (!['sharepoint', 'onedrive'].includes(provider)) {
        return res.status(400).json({ message: "Invalid provider" });
      }
      
      const connection = await storage.getSharePointConnection(userId, provider as 'sharepoint' | 'onedrive');
      if (!connection) {
        return res.status(404).json({ message: "Connection not found" });
      }
      
      const updated = await storage.updateSharePointConnection(
        userId, 
        provider as 'sharepoint' | 'onedrive',
        { autoSyncEnabled }
      );
      
      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  // Sync a document to storage
  app.post("/api/storage/sync-document", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { provider, documentId, caseId } = req.body;
      
      if (!provider || !['sharepoint', 'onedrive'].includes(provider)) {
        return res.status(400).json({ message: "Invalid provider" });
      }
      
      if (!documentId || !caseId) {
        return res.status(400).json({ message: "documentId and caseId are required" });
      }
      
      const connection = await storage.getSharePointConnection(userId, provider as 'sharepoint' | 'onedrive');
      if (!connection) {
        return res.status(400).json({ message: `Not connected to ${provider}` });
      }
      
      // Get document and case
      const document = await storage.getDocument(documentId);
      const caseData = await storage.getCase(caseId, userId);
      
      if (!document || !caseData) {
        return res.status(404).json({ message: "Document or case not found" });
      }
      
      const { syncDocumentToStorage } = await import("./sharepoint");
      
      // Determine file name and content
      const ext = document.format === 'docx' ? '.docx' : '.pdf';
      const fileName = `${document.title || document.type}${ext}`;
      const content = document.content || '';
      const mimeType = document.format === 'docx' 
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : 'application/pdf';
      
      const uploaded = await syncDocumentToStorage(
        provider as 'sharepoint' | 'onedrive',
        connection.driveId,
        caseData.title,
        caseData.clientName,
        document.type,
        fileName,
        Buffer.from(content),
        mimeType
      );
      
      if (!uploaded) {
        return res.status(500).json({ message: "Failed to sync document" });
      }
      
      await storage.createAuditLog({
        eventType: 'document_synced_to_storage',
        userId,
        caseId,
        ipAddress: req.ip || req.socket?.remoteAddress,
        metadata: {
          provider,
          documentId,
          fileName,
          webUrl: uploaded.webUrl,
        },
        severity: 'info',
      });
      
      res.json({
        success: true,
        file: uploaded,
      });
    } catch (error) {
      next(error);
    }
  });

  // List SharePoint sites (for site selection UI)
  app.get("/api/storage/sharepoint/sites", isAuthenticated, async (req: any, res, next) => {
    try {
      const { isStorageConnected, getSharePointSites } = await import("./sharepoint");
      
      const connected = await isStorageConnected('sharepoint');
      if (!connected) {
        return res.status(400).json({ message: "SharePoint connector not set up" });
      }
      
      const sites = await getSharePointSites();
      res.json(sites);
    } catch (error) {
      next(error);
    }
  });

  // Get drives for a SharePoint site
  app.get("/api/storage/sharepoint/sites/:siteId/drives", isAuthenticated, async (req: any, res, next) => {
    try {
      const { siteId } = req.params;
      const { isStorageConnected, getSiteDrives } = await import("./sharepoint");
      
      const connected = await isStorageConnected('sharepoint');
      if (!connected) {
        return res.status(400).json({ message: "SharePoint connector not set up" });
      }
      
      const drives = await getSiteDrives(siteId);
      res.json(drives);
    } catch (error) {
      next(error);
    }
  });

  // DEMO DATA ENDPOINTS
  // Admin-only: these archive the caller's demo matters. Each run is audited with
  // the exact case IDs it archived, so any run can be reversed.

  const runDemoDataAction = (
    action: "seed" | "reset" | "clear",
    run: (userId: string) => Promise<{ success: boolean; message: string; archivedCaseIds: string[] }>,
  ) => async (req: any, res: any) => {
    try {
      const userId = req.user.claims.sub;
      if (userId !== getAdminUserId()) {
        return res.status(403).json({ success: false, message: "Demo data controls are restricted to administrators" });
      }

      const result = await run(userId);

      if (result.archivedCaseIds.length > 0) {
        await logAuditEvent(userId, "demo_data_archived", {
          metadata: { action, archivedCaseIds: result.archivedCaseIds, archivedCount: result.archivedCaseIds.length },
          req,
        });
      }

      if (result.success) {
        res.json(result);
      } else {
        res.status(400).json(result);
      }
    } catch (error: any) {
      console.error(`[DEMO] Error running demo data ${action}:`, error);
      res.status(500).json({
        success: false,
        message: `Failed to ${action} demo data`,
        error: process.env.NODE_ENV === 'development' ? error.message : undefined
      });
    }
  };

  // Seed demo data for demonstrations
  app.post("/api/demo/seed", isAuthenticated, runDemoDataAction("seed", async (userId) => {
    const { seedDemoData } = await import("./services/demoSeedService");
    return seedDemoData(userId);
  }));

  // Reset demo data (archive previous demo matters and re-seed)
  app.post("/api/demo/reset", isAuthenticated, runDemoDataAction("reset", async (userId) => {
    const { resetDemoData } = await import("./services/demoSeedService");
    return resetDemoData(userId);
  }));

  // Clear demo data (archive demo matters only)
  app.delete("/api/demo/clear", isAuthenticated, runDemoDataAction("clear", async (userId) => {
    const { clearDemoData } = await import("./services/demoSeedService");
    return clearDemoData(userId);
  }));

  // Public demo interaction endpoints (unauthenticated).
  // They send real email and SMS, so every input is validated, links always point at our own demo,
  // names can't carry links, and sends are capped per recipient and per IP each day.
  const demoLimiter = new DailyLimiter();
  const demoIp = (req: any) => String(req.ip || req.socket?.remoteAddress || "unknown");
  const tooMany = (res: any) => res.status(429).json({ message: "Demo send limit reached for today." });

  app.post("/api/demo/capture-lead", generalApiLimiter, async (req, res, next) => {
    try {
      if (!demoLimiter.take(`lead-ip:${demoIp(req)}`, DEMO_LIMITS.leadsPerIp)) return tooMany(res);
      const parsed = z.object({
        firstName: z.string().max(80).optional().nullable(),
        lastName: z.string().max(80).optional().nullable(),
        firmName: z.string().max(160).optional().nullable(),
        practiceArea: z.string().max(60).optional().nullable(),
        firmSize: z.string().max(40).optional().nullable(),
        region: z.string().max(80).optional().nullable(),
        sraNumber: z.string().max(20).optional().nullable(),
        billingRate: z.union([z.string().max(10), z.number()]).optional().nullable(),
        demoUrl: z.string().max(1000).optional().nullable(),
      }).safeParse(req.body ?? {});
      if (!parsed.success) return res.status(400).json({ message: "Invalid lead" });
      const { firstName, lastName, firmName, practiceArea, firmSize, region, sraNumber, billingRate, demoUrl } = parsed.data;
      const rate = billingRate != null ? parseInt(String(billingRate), 10) : NaN;
      await db.insert(demoLeads).values({
        firstName: firstName || null,
        lastName: lastName || null,
        firmName: firmName || null,
        practiceArea: practiceArea || null,
        firmSize: firmSize || null,
        region: region || null,
        sraNumber: sraNumber || null,
        billingRate: Number.isFinite(rate) ? rate : null,
        demoUrl: demoUrl && (demoUrl.startsWith(getSiteUrl()) || demoUrl.startsWith(getCanonicalBaseUrl(req))) ? demoUrl : null,
      });
      console.log(`[DEMO] Lead captured (practiceArea: ${practiceArea || 'unknown'})`);
      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/demo/leads", generalApiLimiter, async (req, res, next) => {
    try {
      if (!demoLimiter.take(`lead-ip:${demoIp(req)}`, DEMO_LIMITS.leadsPerIp)) return tooMany(res);
      const demoLeadSchema = z.object({
        email: z.string().max(255).optional().nullable(),
        name: z.string().max(255).optional().nullable(),
        mobile: z.string().max(50).optional().nullable(),
        practiceArea: z.string().max(100).optional().nullable(),
        practiceAreaLabel: z.string().max(255).optional().nullable(),
      });
      const parsed = demoLeadSchema.parse(req.body);
      await db.insert(demoLeads).values({
        email: parsed.email && isPlausibleEmail(parsed.email) ? parsed.email.trim() : null,
        name: parsed.name || null,
        mobile: parsed.mobile || null,
        practiceArea: parsed.practiceArea || null,
        practiceAreaLabel: parsed.practiceAreaLabel || null,
      });
      console.log(`[DEMO] Tour lead captured (practiceArea: ${parsed.practiceArea || 'unknown'})`);
      if (parsed.email && isPlausibleEmail(parsed.email)) {
        const { notifyHq } = await import("./services/hqWebhook");
        notifyHq({
          type: "demo.lead",
          data: { name: parsed.name || null, email: parsed.email.trim().toLowerCase(), practiceArea: parsed.practiceAreaLabel || parsed.practiceArea || null },
        });
      }
      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/demo/send-share", generalApiLimiter, async (req, res, next) => {
    try {
      const { recipientEmail, senderName, firmName, practiceArea } = req.body ?? {};
      if (!isPlausibleEmail(recipientEmail)) return res.status(400).json({ message: "A valid recipientEmail is required" });
      const to = recipientEmail.trim().toLowerCase();
      if (!demoLimiter.takeAll([[`email:${to}`, DEMO_LIMITS.emailPerRecipient], [`send-ip:${demoIp(req)}`, DEMO_LIMITS.sendsPerIp]])) return tooMany(res);
      console.log('[DEMO] Share request received');
      try {
        await sendDemoMatterShareEmail({
          to,
          senderName: cleanDemoName(senderName, 'A colleague'),
          firmName: cleanDemoName(firmName, 'their firm', 80),
          demoUrl: demoLinkFor(getSiteUrl(), practiceArea),
        });
      } catch (emailErr) {
        console.error("[DEMO] Email send failed:", emailErr);
      }
      res.json({ success: true, message: "Share notification sent" });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/demo/send-consent-sms", generalApiLimiter, async (req, res, next) => {
    try {
      const { phone, solicitorName, firmName } = req.body ?? {};
      const to = normaliseUkMobile(phone);
      if (!to) return res.status(400).json({ message: "A UK mobile number is required" });
      if (!demoLimiter.takeAll([[`sms:${to}`, DEMO_LIMITS.smsPerNumber], [`send-ip:${demoIp(req)}`, DEMO_LIMITS.sendsPerIp]])) return tooMany(res);
      console.log('[DEMO] Consent SMS request received');
      const smsBody = `${cleanDemoName(solicitorName, "Your solicitor", 40)} at ${cleanDemoName(firmName, "the firm", 60)} is requesting your consent to record your upcoming meeting. Reply YES to consent. Sent via LegalNote.`;
      if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_PHONE_NUMBER) {
        try {
          const twilio = require('twilio')(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
          await twilio.messages.create({
            body: smsBody,
            from: process.env.TWILIO_PHONE_NUMBER,
            to,
          });
          console.log('[DEMO] Consent SMS delivered');
          return res.json({ success: true, delivered: true, message: "Consent request sent to " + to });
        } catch (smsErr) {
          console.error("[DEMO] Twilio SMS send failed:", smsErr);
        }
      }
      res.json({ success: false, delivered: false, message: "SMS delivery requires Twilio configuration." });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/demo/send-colleague-link", generalApiLimiter, async (req, res, next) => {
    try {
      const { email, senderName, firmName, practiceArea } = req.body ?? {};
      if (!isPlausibleEmail(email)) return res.status(400).json({ message: "A valid email is required" });
      const to = email.trim().toLowerCase();
      if (!demoLimiter.takeAll([[`email:${to}`, DEMO_LIMITS.emailPerRecipient], [`send-ip:${demoIp(req)}`, DEMO_LIMITS.sendsPerIp]])) return tooMany(res);
      console.log('[DEMO] Colleague link request received');
      try {
        await sendDemoColleagueLinkEmail({
          to,
          senderName: cleanDemoName(senderName, 'A colleague'),
          firmName: cleanDemoName(firmName, 'their firm', 80),
          demoUrl: demoLinkFor(getSiteUrl(), practiceArea),
        });
      } catch (emailErr) {
        console.error("[DEMO] Colleague link email failed:", emailErr);
      }
      res.json({ success: true, message: "Colleague invitation sent" });
    } catch (error) {
      next(error);
    }
  });

  // TEST ENDPOINT: Trigger audio cleanup (development only)
  app.post("/api/test/trigger-audio-cleanup", async (req, res, next) => {
    try {
      // Security: Only allow in development mode
      if (process.env.NODE_ENV !== 'development') {
        return res.status(403).json({ 
          message: "This endpoint is only available in development mode" 
        });
      }

      const { cleanupExpiredAudio } = await import("./audioCleanup");
      await cleanupExpiredAudio();

      res.json({ 
        success: true, 
        message: "Audio cleanup completed successfully",
        timestamp: new Date().toISOString()
      });
    } catch (error: any) {
      console.error('[TEST] Error triggering cleanup:', error);
      res.status(500).json({ 
        success: false,
        message: "Failed to trigger audio cleanup",
        error: process.env.NODE_ENV === 'development' ? error.message : undefined
      });
    }
  });

  // Global action items (all cases for the user)
  app.get("/api/action-items/all", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const items = await storage.getAllActionItemsForUser(userId);
      res.json(items);
    } catch (error: any) {
      next(error);
    }
  });

  // In-app notifications system (simple polling + SSE)
  // Notifications are generated from audit trail events
  app.get("/api/notifications", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      
      // Generate notifications from recent audit trail events
      const { db: dbConn } = await import("./db");
      const { auditTrail, cases: casesTable } = await import("@shared/schema");
      const { eq, and, desc, gte, inArray: inArr } = await import("drizzle-orm");
      const {
        buildNotificationCopy,
        buildNotificationHref,
        resolveDocumentType,
      } = await import("./services/notificationPresentation");
      
      const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000); // last 7 days

      try {
        const { expireStaleMeetingBookingProposals } = await import(
          "./services/meetingBookingService"
        );
        await expireStaleMeetingBookingProposals(userId);
      } catch (expireErr) {
        console.warn("[NOTIFICATIONS] Booking expiry sweep failed:", expireErr);
      }
      
      const notifiableEvents = [
        'transcript_generated', 'transcription_completed',
        'document_generated', 'document_regenerated',
        'case_email_sent', 'audio_expiring_soon', 'deadline_approaching', 'consent_given',
        'case_handover_received',
        'pre_consent_acknowledged', 'pre_consent_declined', 'pre_consent_reschedule_requested',
        'meeting_reminder',
        'share_feedback_submitted',
        'meeting_booking_confirmed', 'meeting_booking_declined', 'meeting_booking_expired',
        'document_acknowledged',
        'meeting_recording_failed',
        'firm_invite_accepted',
      ];
      
      const events = await dbConn
        .select()
        .from(auditTrail)
        .where(
          and(
            eq(auditTrail.userId, userId),
            gte(auditTrail.timestamp, since),
            inArr(auditTrail.eventType, notifiableEvents)
          )
        )
        .orderBy(desc(auditTrail.timestamp))
        .limit(30);
      
      // Get case titles for events that have caseIds
      const caseIds = [...new Set(events.filter(e => e.caseId).map(e => e.caseId as string))];
      let caseMap: Map<string, any> = new Map();
      if (caseIds.length > 0) {
        const caseRecords = await dbConn.select().from(casesTable).where(inArr(casesTable.id, caseIds));
        caseMap = new Map(caseRecords.map(c => [c.id, c]));
      }
      
      // Get user's read notifications from user preferences metadata (stored in audit trail metadata)
      const readNotifications = new Set<string>();
      let markAllReadAt: Date | null = null;
      const readEvents = await dbConn
        .select()
        .from(auditTrail)
        .where(
          and(
            eq(auditTrail.userId, userId),
            eq(auditTrail.eventType, 'notification_read')
          )
        );
      readEvents.forEach(e => {
        const meta = e.metadata as any;
        if (meta?.notificationId) readNotifications.add(meta.notificationId);
        if (meta?.markAllRead) {
          const ts = meta.timestamp ? new Date(meta.timestamp) : e.timestamp;
          if (!markAllReadAt || ts > markAllReadAt) markAllReadAt = ts;
        }
      });
      
      const notifications = events.map(event => {
        const caseRecord = event.caseId ? caseMap.get(event.caseId) : null;
        const { title, message } = buildNotificationCopy(event, caseRecord);
        const href = buildNotificationHref(event);
        const documentType = resolveDocumentType(event);
        const isRead =
          readNotifications.has(event.id) ||
          (!!markAllReadAt && event.timestamp <= markAllReadAt);
        
        return {
          id: event.id,
          type: event.eventType,
          title,
          message,
          caseId: event.caseId || undefined,
          caseTitle: caseRecord?.title || undefined,
          documentId: event.documentId || undefined,
          documentType: documentType || undefined,
          href,
          createdAt: event.timestamp.toISOString(),
          readAt: isRead ? event.timestamp.toISOString() : undefined,
        };
      }).filter(n => n.title);
      
      res.json(notifications);
    } catch (error: any) {
      next(error);
    }
  });

  app.post("/api/notifications/:id/read", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const { id } = req.params;
      await logAuditEvent(userId, "notification_read", {
        metadata: { notificationId: id },
        req,
      });
      res.json({ success: true });
    } catch (error: any) {
      next(error);
    }
  });

  app.post("/api/notifications/mark-all-read", isAuthenticated, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      await logAuditEvent(userId, "notification_read", {
        metadata: { markAllRead: true, timestamp: new Date().toISOString() },
        req,
      });
      res.json({ success: true });
    } catch (error: any) {
      next(error);
    }
  });

  // SSE stream for real-time notifications
  app.get("/api/notifications/stream", isAuthenticated, (req: any, res: any) => {
    const userId = req.user.claims.sub;
    
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.flushHeaders();
    
    if (!sseClients.has(userId)) sseClients.set(userId, new Set());
    sseClients.get(userId)!.add(res);
    
    const heartbeat = setInterval(() => {
      res.write(':heartbeat\n\n');
    }, 30000);
    
    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.get(userId)?.delete(res);
    });
  });

  // ==================== Compliance Thread Routes ====================

  const requireAmlComplianceFeature = (_req: any, res: any, next: any) => {
    if (!isFeatureVisible("amlCompliance")) {
      return res.status(404).json({ message: "Not found" });
    }
    next();
  };

  const requireComplianceThread = async (req: any, res: any, next: any) => {
    try {
      const userId = req.user.claims.sub;
      const user = await storage.getUser(userId);
      if (!user?.complianceThread) {
        return res.status(403).json({ message: "Compliance Thread is not enabled. Enable it in Settings." });
      }
      next();
    } catch (error) {
      res.status(500).json({ message: "Failed to check compliance entitlement" });
    }
  };

  app.get("/api/cases/:caseId/aml-monitoring-notes", isAuthenticated, requireAmlComplianceFeature, requireComplianceThread, async (req: any, res) => {
    try {
      const { caseId } = req.params;
      const userId = req.user.claims.sub;
      const caseRecord = await storage.getCase(caseId, userId);
      if (!caseRecord) return res.status(404).json({ message: "Case not found" });
      const notes = await storage.getAmlMonitoringNotes(caseId);
      res.json(notes);
    } catch (error: any) {
      console.error("[AML] Error fetching monitoring notes:", error);
      res.status(500).json({ message: "Failed to fetch AML monitoring notes" });
    }
  });

  app.post("/api/cases/:caseId/aml-monitoring-notes", isAuthenticated, requireAmlComplianceFeature, requireComplianceThread, async (req: any, res) => {
    try {
      const { caseId } = req.params;
      const userId = req.user.claims.sub;
      const caseRecord = await storage.getCase(caseId, userId);
      if (!caseRecord) return res.status(404).json({ message: "Case not found" });

      const validatedData = insertAmlMonitoringNoteSchema.parse({
        ...req.body,
        caseId,
        userId,
      });

      const note = await storage.createAmlMonitoringNote(validatedData);

      if (validatedData.riskLevel) {
        await storage.updateCase(caseId, { riskLevel: validatedData.riskLevel }, userId);
      }

      await storage.createAuditLog({
        userId,
        eventType: "aml_monitoring_note_created",
        caseId,
        metadata: {
          recordType: validatedData.recordType,
          riskLevel: validatedData.riskLevel,
          noteId: note.id,
        },
        ipAddress: req.ip,
        userAgent: req.get("user-agent") || "",
      });

      res.status(201).json(note);
    } catch (error: any) {
      if (error.name === "ZodError") {
        return res.status(400).json({ message: "Validation error", errors: error.errors });
      }
      console.error("[AML] Error creating monitoring note:", error);
      res.status(500).json({ message: "Failed to create AML monitoring note" });
    }
  });

  app.get("/api/cases/:caseId/aml-decision-records", isAuthenticated, requireAmlComplianceFeature, requireComplianceThread, async (req: any, res) => {
    try {
      const { caseId } = req.params;
      const userId = req.user.claims.sub;
      const caseRecord = await storage.getCase(caseId, userId);
      if (!caseRecord) return res.status(404).json({ message: "Case not found" });
      const records = await storage.getAmlDecisionRecords(caseId);
      res.json(records);
    } catch (error: any) {
      console.error("[AML] Error fetching decision records:", error);
      res.status(500).json({ message: "Failed to fetch AML decision records" });
    }
  });

  app.post("/api/cases/:caseId/aml-decision-records", isAuthenticated, requireAmlComplianceFeature, requireComplianceThread, async (req: any, res) => {
    try {
      const { caseId } = req.params;
      const userId = req.user.claims.sub;
      const caseRecord = await storage.getCase(caseId, userId);
      if (!caseRecord) return res.status(404).json({ message: "Case not found" });

      const validatedData = insertAmlDecisionRecordSchema.parse({
        ...req.body,
        caseId,
        userId,
      });

      const sigPayload = JSON.stringify({
        caseId: validatedData.caseId,
        userId: validatedData.userId,
        decision: validatedData.decision,
        concernDescription: validatedData.concernDescription,
        decisionReasoning: validatedData.decisionReasoning,
        timestamp: new Date().toISOString(),
      });
      const signingKey = process.env.SESSION_SECRET;
      if (!signingKey) {
        return res.status(500).json({ message: "Server signing key not configured. Set SESSION_SECRET environment variable." });
      }
      const signatureHash = crypto.createHmac("sha256", signingKey).update(sigPayload).digest("hex");

      const record = await storage.createAmlDecisionRecord({
        ...validatedData,
        signatureHash,
      });

      await storage.createAuditLog({
        userId,
        eventType: "aml_decision_recorded",
        caseId,
        metadata: {
          decision: validatedData.decision,
          signatureHash,
          concernDescription: validatedData.concernDescription,
          decisionReasoning: validatedData.decisionReasoning,
          recordId: record.id,
        },
        ipAddress: req.ip,
        userAgent: req.get("user-agent") || "",
        severity: "high",
      });

      res.status(201).json(record);
    } catch (error: any) {
      if (error.name === "ZodError") {
        return res.status(400).json({ message: "Validation error", errors: error.errors });
      }
      console.error("[AML] Error creating decision record:", error);
      res.status(500).json({ message: "Failed to create AML decision record" });
    }
  });

  app.patch("/api/cases/:caseId/risk-level", isAuthenticated, requireAmlComplianceFeature, requireComplianceThread, async (req: any, res) => {
    try {
      const { caseId } = req.params;
      const userId = req.user.claims.sub;
      const { riskLevel } = req.body;
      const validLevel = z.enum(["low", "medium", "high"]).parse(riskLevel);
      const updated = await storage.updateCase(caseId, { riskLevel: validLevel }, userId);
      if (!updated) return res.status(404).json({ message: "Case not found" });

      await storage.createAuditLog({
        userId,
        eventType: "case_risk_level_updated",
        caseId,
        metadata: { riskLevel: validLevel },
        ipAddress: req.ip,
        userAgent: req.get("user-agent") || "",
      });

      res.json(updated);
    } catch (error: any) {
      if (error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid risk level" });
      }
      console.error("[AML] Error updating risk level:", error);
      res.status(500).json({ message: "Failed to update risk level" });
    }
  });

  app.post("/api/aml-activity-dates", isAuthenticated, requireAmlComplianceFeature, requireComplianceThread, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { caseIds } = req.body;
      if (!Array.isArray(caseIds)) return res.status(400).json({ message: "caseIds must be an array" });
      const userCases = await storage.getCases(userId);
      const ownedIds = new Set(userCases.map(c => c.id));
      const validatedCaseIds = caseIds.filter((id: string) => ownedIds.has(id));
      const dates = await storage.getLastAmlActivityDates(validatedCaseIds);
      const serialized: Record<string, string> = {};
      for (const [k, v] of Object.entries(dates)) {
        serialized[k] = v.toISOString();
      }
      res.json(serialized);
    } catch (error: any) {
      console.error("[AML] Error fetching activity dates:", error);
      res.status(500).json({ message: "Failed to fetch AML activity dates" });
    }
  });

  app.patch("/api/user/compliance-thread", isAuthenticated, requireAmlComplianceFeature, isAdmin, async (req: any, res) => {
    try {
      const { enabled, targetUserId } = req.body;
      const userId = targetUserId || req.user.claims.sub;
      if (typeof enabled !== "boolean") {
        return res.status(400).json({ message: "enabled must be a boolean" });
      }
      const updated = await storage.updateUserComplianceThread(userId, enabled);
      if (!updated) return res.status(404).json({ message: "User not found" });
      res.json(updated);
    } catch (error: any) {
      console.error("[AML] Error toggling compliance thread:", error);
      res.status(500).json({ message: "Failed to update compliance thread setting" });
    }
  });

  app.post("/api/cases/:caseId/sessions", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { caseId } = req.params;
      const caseData = await storage.getCase(caseId, userId);
      if (!caseData) return res.status(404).json({ message: "Case not found" });

      const recordingTypeResult = validateRecordingType(req.body.recordingType ?? 'full_meeting', {
        matterKind: (caseData as { matterKind?: string }).matterKind,
      });
      if (!recordingTypeResult.ok) {
        return res.status(400).json({ message: recordingTypeResult.message });
      }
      const recordingType = recordingTypeResult.recordingType;

      const castResult = normalizeMeetingCastInput(req.body.meetingCast);
      if (!castResult.ok) {
        return res.status(400).json({ message: castResult.message });
      }

      const sessionData = {
        caseId,
        recordingType,
        sessionTitle: typeof req.body.sessionTitle === "string" && req.body.sessionTitle.trim() ? req.body.sessionTitle.trim() : undefined,
        status: "pending" as const,
        notes: typeof req.body.notes === "string" ? req.body.notes : null,
        meetingCast: castResult.cast,
        createdBy: userId,
        // Answered before the meeting on an enquiry matter; processing reads
        // it instead of asking again (and marks the matter instructed on yes).
        ...(typeof req.body.instructionsTaken === "boolean"
          ? { instructionsTaken: req.body.instructionsTaken }
          : {}),
      };

      const session = await storage.createMeetingSession(sessionData);
      res.status(201).json(session);
    } catch (error: any) {
      console.error("[Sessions] Error creating session:", error);
      res.status(500).json({ message: "Failed to create session" });
    }
  });

  app.get("/api/cases/:caseId/sessions", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { caseId } = req.params;
      const sessions = await storage.getMeetingSessionsByCase(caseId, userId);
      res.json(sessions);
    } catch (error: any) {
      console.error("[Sessions] Error fetching sessions:", error);
      res.status(500).json({ message: "Failed to fetch sessions" });
    }
  });

  app.get("/api/sessions/:sessionId", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const session = await storage.getMeetingSession(req.params.sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });
      const caseData = await storage.getCase(session.caseId, userId);
      if (!caseData) return res.status(404).json({ message: "Session not found" });
      const transcript = await storage.getTranscriptBySession(session.id);
      const documents = await storage.getDocumentsBySession(session.id);
      // Strip selectedText and privilegedRedactions before returning
      // These fields must never leave the server in API responses
      const safeSessionTranscript = transcript
        ? {
            ...transcript,
            privilegedRedactions: undefined,
            redactions: ((transcript.redactions || []) as any[]).map((r: any) => {
              const { selectedText: _st, ...safeRedaction } = r;
              return safeRedaction;
            }),
          }
        : null;

      res.json({ ...session, transcript: safeSessionTranscript, documents });
    } catch (error: any) {
      console.error("[Sessions] Error fetching session:", error);
      res.status(500).json({ message: "Failed to fetch session" });
    }
  });

  app.patch("/api/sessions/:sessionId", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { sessionId } = req.params;
      const session = await storage.getMeetingSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });
      const caseData = await storage.getCase(session.caseId, userId);
      if (!caseData) return res.status(404).json({ message: "Session not found" });

      const validStatuses = ["pending", "processing", "completed", "failed"];
      const updates: Record<string, any> = {};
      if (req.body.status && validStatuses.includes(req.body.status)) {
        updates.status = req.body.status;
      }
      if (typeof req.body.durationSeconds === "number" && req.body.durationSeconds >= 0) {
        updates.durationSeconds = req.body.durationSeconds;
      }
      if (typeof req.body.notes === "string") {
        updates.notes = req.body.notes;
      }
      if (typeof req.body.sessionTitle === "string") {
        updates.sessionTitle = req.body.sessionTitle.trim() || null;
      }
      if (req.body.meetingCast !== undefined) {
        const castResult = normalizeMeetingCastInput(req.body.meetingCast);
        if (!castResult.ok) {
          return res.status(400).json({ message: castResult.message });
        }
        updates.meetingCast = castResult.cast;
      }
      if (typeof req.body.instructionsTaken === "boolean") {
        updates.instructionsTaken = req.body.instructionsTaken;
      }

      // Changing the meeting type after recording: allowed until a note is adopted.
      // The note is then produced again as a new version, and the change is audited.
      let regenerateFromDocumentId: string | null = null;
      const previousRecordingType = session.recordingType;
      if (req.body.recordingType !== undefined && req.body.recordingType !== session.recordingType) {
        const typeCheck = validateRecordingType(req.body.recordingType, { matterKind: caseData.matterKind });
        if (!typeCheck.ok) {
          return res.status(400).json({ message: typeCheck.message });
        }
        if (caseData.litigationHold) {
          return res.status(403).json({ message: "This matter is under litigation hold" });
        }
        const sessionDocs = (await storage.getDocumentsBySession(sessionId)).filter((d) => d.isActive);
        if (sessionDocs.some((d) => d.status === "approved")) {
          return res.status(409).json({
            message: "A note for this meeting has been adopted, so its type can no longer be changed.",
            code: "note_adopted",
          });
        }
        const caseMeta = (caseData.aiProcessingMetadata as { status?: string } | null) || {};
        if (session.status === "processing" || caseData.status === "processing" || caseMeta.status === "processing") {
          return res.status(409).json({
            message: "This meeting is still being processed. Change the type once the note is ready.",
            code: "still_processing",
          });
        }
        updates.recordingType = typeCheck.recordingType;
        regenerateFromDocumentId =
          sessionDocs.find((d) => d.type === "attendance_note" || d.type === "meeting_notes")?.id ?? null;
      }

      // Nothing to change (e.g. a repeat click asking for the type already set): answer
      // with the session as it stands instead of sending an empty update to the database.
      if (Object.keys(updates).length === 0) {
        return res.json(session);
      }

      const updated = await storage.updateMeetingSession(sessionId, updates);
      if (!updated) return res.status(404).json({ message: "Session not found" });

      if (updates.recordingType) {
        await storage.createAuditLog({
          eventType: "session_recording_type_changed",
          severity: "info",
          userId,
          caseId: session.caseId,
          ipAddress: req.ip,
          userAgent: req.get("user-agent"),
          metadata: {
            sessionId,
            from: previousRecordingType,
            to: updates.recordingType,
            regenerateFromDocumentId,
          },
        });
        if (regenerateFromDocumentId) {
          const { enqueueProduceDocumentVersion } = await import("./services/produceDocumentVersion");
          try {
            await enqueueProduceDocumentVersion({
              storage,
              caseId: session.caseId,
              documentId: regenerateFromDocumentId,
              userId,
              reason: `Meeting type changed from ${RECORDING_TYPE_LABELS[previousRecordingType as RecordingType] ?? previousRecordingType} to ${RECORDING_TYPE_LABELS[updates.recordingType as RecordingType] ?? updates.recordingType}. Produce the note for the new meeting type from the same meeting record.`,
            });
          } catch (produceError: any) {
            // Keep the type and the audit entry consistent: put the old type back.
            await storage.updateMeetingSession(sessionId, { recordingType: previousRecordingType });
            await storage.createAuditLog({
              eventType: "session_recording_type_changed",
              severity: "warning",
              userId,
              caseId: session.caseId,
              metadata: { sessionId, from: updates.recordingType, to: previousRecordingType, revertedBecause: produceError?.message },
            });
            return res.status(produceError?.statusCode || 500).json({
              message: produceError?.message || "Could not produce the note for the new meeting type",
            });
          }
          return res.status(202).json({ ...updated, regenerating: true });
        }
      }
      res.json(updated);
    } catch (error: any) {
      console.error("[Sessions] Error updating session:", error);
      res.status(500).json({ message: "Failed to update session" });
    }
  });

  // ========================
  // Team management routes
  // ========================

  /**
   * Middleware factory: ensures the authenticated user holds at least one of the given
   * primary roles or regulatory designations, and that their account is in the given firm.
   * Sets req.firmUser to the resolved user object on success.
   */
  const requireRole = (allowedRoles: string[], allowedDesignations: string[] = []) => {
    return async (req: any, res: any, next: any) => {
      try {
        const userId = req.user?.claims?.sub;
        if (!userId) return res.status(401).json({ message: "Not authenticated" });
        const user = await storage.getUser(userId);
        if (!user?.firmId) return res.status(400).json({ message: "No firm associated with your account" });

        const designations = user.regulatoryDesignations ?? [];
        // Access is granted if the user satisfies at least one non-empty check list.
        // An empty list is NOT a wildcard — it means that criteria is not being tested.
        // At least one non-empty list must be provided; the user must satisfy one of them.
        const roleOk = allowedRoles.length > 0 && allowedRoles.includes(user.primaryRole ?? "");
        const designationOk = allowedDesignations.length > 0 && allowedDesignations.some(d => designations.includes(d));

        if (!roleOk && !designationOk) {
          return res.status(403).json({ message: "You do not have permission to perform this action" });
        }
        req.firmUser = user;
        next();
      } catch (err) {
        next(err);
      }
    };
  };

  /** Middleware: ensures the authenticated user is a firm admin */
  const requireFirmAdmin = async (req: any, res: any, next: any) => {
    try {
      const userId = req.user?.claims?.sub;
      if (!userId) return res.status(401).json({ message: "Not authenticated" });
      const user = await storage.getUser(userId);
      if (!user?.firmId) return res.status(400).json({ message: "No firm associated with your account" });
      if (!(user.regulatoryDesignations ?? []).includes("is_firm_admin")) {
        return res.status(403).json({ message: "Only firm administrators can perform this action" });
      }
      req.firmAdminUser = user;
      req.firmUser = user;
      next();
    } catch (err) {
      next(err);
    }
  };

  // Get current user's firm (or create one if they don't have one)
  app.get("/api/firm", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const firm = await storage.ensureUserHasFirm(userId);
      res.json(enrichFirmEvaluationStatus(firm));
    } catch (error: any) {
      console.error("[Firm] Error getting firm:", error);
      res.status(500).json({ message: "Failed to get firm" });
    }
  });

  // ==================== FIRM BILLING (Boutique conversion) ====================

  app.get("/api/billing/boutique", isAuthenticated, requireFirmAdmin, async (req: any, res, next) => {
    try {
      const user = req.firmAdminUser;
      const firm = await storage.getFirm(user.firmId);
      if (!firm) return res.status(404).json({ message: "Firm not found" });

      const price = await getBoutiquePrice();
      const seats = await storage.countFirmSeatUsage(firm.id);
      const suggestedSeats = Math.max(1, seats.used || firm.seatLimit || 1);

      res.json({
        plan: "boutique",
        tier: price.tier,
        priceId: price.priceId,
        productId: price.productId,
        unitAmount: price.unitAmount,
        currency: price.currency,
        interval: price.interval,
        seatUsage: seats,
        suggestedSeats,
        hasPaidAccess: firmHasPaidAccess(firm),
        subscriptionStatus: firm.subscriptionStatus ?? null,
        subscriptionSeatQuantity: firm.subscriptionSeatQuantity ?? null,
        allowPromotionCodes: true,
        selfServe: Boolean(firm.selfServeSignupAt),
        refund: await firmRefundEligibility(firm),
      });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/billing/checkout", isAuthenticated, requireFirmAdmin, async (req: any, res, next) => {
    try {
      const user = req.firmAdminUser;
      const firm = await storage.getFirm(user.firmId);
      if (!firm) return res.status(404).json({ message: "Firm not found" });

      if (firmHasPaidAccess(firm) || selfServeFirmHasAccess(firm.subscriptionStatus)) {
        return res.status(400).json({ message: "This firm already has an active subscription." });
      }

      // This route is reachable before the allowlist (for self-serve signup). Anyone else still
      // needs the access they needed before.
      const isSelfServe = Boolean(firm.selfServeSignupAt);
      if (!isSelfServe && !(await resolveUserAccessAllowed(user.id, user.email))) {
        return res.status(403).json({ message: "Access denied", code: "NOT_ALLOWLISTED" });
      }
      if (isSelfServe) {
        const { assertSelfServeCheckoutAllowed, SignupError } = await import("./services/selfServeSignupService");
        try {
          await assertSelfServeCheckoutAllowed(firm);
        } catch (err) {
          if (err instanceof SignupError) {
            return res.status(err.statusCode).json({ message: err.message, code: err.code });
          }
          throw err;
        }
      }

      const rawSeats = Number(req.body?.seatQuantity);
      const seats = await storage.countFirmSeatUsage(firm.id);
      const seatQuantity = isSelfServe
        ? Math.min(50, Math.max(1, firm.seatLimit || 1))
        : Number.isFinite(rawSeats)
          ? Math.min(500, Math.max(1, Math.floor(rawSeats)))
          : Math.max(1, seats.used || firm.seatLimit || 1);

      const promotionCodeRaw =
        typeof req.body?.promotionCode === "string" ? req.body.promotionCode.trim() : "";
      let promotionCodeId: string | undefined;
      if (promotionCodeRaw) {
        const resolved = await resolvePromotionCodeId(promotionCodeRaw);
        if (!resolved) {
          return res.status(400).json({
            message: "That promotion code is not valid or is no longer active.",
            code: "INVALID_PROMOTION_CODE",
          });
        }
        promotionCodeId = resolved.promotionCodeId;
      }

      const price = await getBoutiquePrice("month");
      if (isSelfServe && price.tier === "legacy") {
        // Never sell online at the retired £199 price if the £149 list price ids aren't set.
        console.error("[BILLING] Self-serve checkout refused: list price ids not configured");
        return res.status(503).json({
          message: "Online checkout isn't available right now. Please try again later or talk to us.",
          code: "PRICE_NOT_CONFIGURED",
        });
      }
      const customerId = await ensureFirmStripeCustomer({
        firmId: firm.id,
        email: user.email || req.user.claims.email,
        name: firm.name,
        userId: user.id,
      });

      const baseUrl = `${req.protocol}://${req.get("host")}`;
      const metadata = {
        firmId: firm.id,
        plan: "boutique",
        tier: price.tier,
        seatQuantity: String(seatQuantity),
        convertedByUserId: user.id,
      };

      const session = await stripeService.createCheckoutSession({
        customerId,
        priceId: price.priceId,
        // {CHECKOUT_SESSION_ID} is filled in by Stripe, so /welcome can confirm the payment directly.
        successUrl: isSelfServe
          ? `${baseUrl}/welcome?checkout=success&session_id={CHECKOUT_SESSION_ID}`
          : `${baseUrl}/subscribe?checkout=success`,
        cancelUrl: isSelfServe ? `${baseUrl}/get-started?checkout=cancel` : `${baseUrl}/subscribe?checkout=cancel`,
        trialDays: 0,
        quantity: seatQuantity,
        metadata,
        subscriptionMetadata: metadata,
        allowPromotionCodes: !promotionCodeId,
        promotionCodeId,
        // The first-month refund lives here and in the terms only, never in the selling message.
        submitMessage: isSelfServe
          ? PLACEHOLDER_REFUND_SMALL_PRINT
          : undefined,
      });

      res.json({ url: session.url });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/billing/invoice-request", isAuthenticated, requireFirmAdmin, async (req: any, res, next) => {
    try {
      const user = req.firmAdminUser;
      const firm = await storage.getFirm(user.firmId);
      if (!firm) return res.status(404).json({ message: "Firm not found" });

      if (firmHasPaidAccess(firm)) {
        return res.status(400).json({ message: "This firm already has an active subscription." });
      }

      const rawSeats = Number(req.body?.seatQuantity);
      const seats = await storage.countFirmSeatUsage(firm.id);
      const seatQuantity = Number.isFinite(rawSeats)
        ? Math.min(500, Math.max(1, Math.floor(rawSeats)))
        : Math.max(1, seats.used || firm.seatLimit || 1);
      const notes =
        typeof req.body?.notes === "string" ? req.body.notes.trim().slice(0, 2000) : "";
      const promotionCode =
        typeof req.body?.promotionCode === "string"
          ? req.body.promotionCode.trim().slice(0, 64)
          : "";

      const price = await getBoutiquePrice().catch(() => null);
      const unitAmount = price?.unitAmount ?? BOUTIQUE_UNIT_AMOUNT_PENCE;
      const currency = price?.currency ?? "gbp";

      const result = await sendBoutiqueInvoiceRequestEmail({
        firmName: firm.name,
        firmId: firm.id,
        seatQuantity,
        unitAmountPence: unitAmount,
        currency,
        requesterName: [user.firstName, user.lastName].filter(Boolean).join(" ") || null,
        requesterEmail: user.email || req.user.claims.email,
        notes: notes || null,
        promotionCode: promotionCode || null,
      });

      if (!result.success) {
        return res.status(500).json({ message: result.error || "Failed to send invoice request" });
      }

      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  // First-month cancel and refund (self-serve, no LegalNote person involved).
  app.post("/api/billing/cancel-and-refund", isAuthenticated, requireFirmAdmin, async (req: any, res, next) => {
    try {
      if (req.body?.confirm !== true) {
        return res.status(400).json({ message: "Please confirm the cancellation.", code: "CONFIRM_REQUIRED" });
      }
      const user = req.firmAdminUser;
      try {
        const result = await cancelAndRefundFirstPayment({
          firmId: user.firmId,
          userId: user.id,
          ipAddress: req.ip,
          userAgent: req.get("user-agent"),
        });
        res.json({ ok: true, ...result });
      } catch (err) {
        if (err instanceof RefundError) {
          return res.status(err.statusCode).json({ message: err.message, code: err.code });
        }
        throw err;
      }
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/billing/cancel-at-period-end", isAuthenticated, requireFirmAdmin, async (req: any, res, next) => {
    try {
      if (req.body?.confirm !== true) {
        return res.status(400).json({ message: "Please confirm the cancellation.", code: "CONFIRM_REQUIRED" });
      }
      const user = req.firmAdminUser;
      try {
        res.json({ ok: true, ...(await cancelAtPeriodEnd({ firmId: user.firmId, userId: user.id, ipAddress: req.ip, userAgent: req.get("user-agent") })) });
      } catch (err) {
        if (err instanceof RefundError) return res.status(err.statusCode).json({ message: err.message, code: err.code });
        throw err;
      }
    } catch (error) {
      next(error);
    }
  });

  // ==================== SELF-SERVE SIGNUP ====================
  // Reachable before the allowlist (see isAllowlistExemptPath), so each route only touches the
  // caller's own personal firm shell.

  app.get("/api/signup/offer", generalApiLimiter, async (_req, res, next) => {
    try {
      const { isSelfServeSignupEnabled } = await import("./services/selfServeSignupService");
      const enabled = isSelfServeSignupEnabled();
      if (!enabled) return res.json({ enabled: false });
      const price = await getBoutiquePrice().catch(() => null);
      if (!price || price.tier === "legacy") return res.json({ enabled: false });
      res.json({ enabled: true, tier: price.tier, unitAmount: price.unitAmount, currency: price.currency, interval: price.interval });
    } catch (error) {
      next(error);
    }
  });

  const sendSignupError = async (res: any, err: unknown) => {
    const { SignupError } = await import("./services/selfServeSignupService");
    if (err instanceof SignupError) {
      res.status(err.statusCode).json({ message: err.message, code: err.code });
      return true;
    }
    return false;
  };

  app.get("/api/signup/state", isAuthenticated, async (req: any, res, next) => {
    try {
      const { getSignupState } = await import("./services/selfServeSignupService");
      res.json(await getSignupState(req.user.claims.sub));
    } catch (error) {
      if (!(await sendSignupError(res, error))) next(error);
    }
  });

  app.post("/api/signup/firm", isAuthenticated, dpaSigningLimiter, async (req: any, res, next) => {
    try {
      const parsed = selfServeFirmSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: "Please check the form and try again.",
          code: "VALIDATION_ERROR",
          errors: parsed.error.flatten().fieldErrors,
        });
      }
      const { saveSelfServeFirm } = await import("./services/selfServeSignupService");
      const firm = await saveSelfServeFirm(req.user.claims.sub, parsed.data);
      res.json({ ok: true, firmId: firm.id });
    } catch (error) {
      if (!(await sendSignupError(res, error))) next(error);
    }
  });

  app.get("/api/signup/terms", isAuthenticated, async (_req, res, next) => {
    try {
      const { signupTermsDocuments } = await import("./services/selfServeSignupService");
      res.json(signupTermsDocuments());
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/signup/terms", isAuthenticated, dpaSigningLimiter, async (req: any, res, next) => {
    try {
      const body = z
        .object({
          subscriptionAccepted: z.literal(true),
          dpaAccepted: z.literal(true),
          signerTitle: z.string().trim().min(2).max(120),
        })
        .safeParse(req.body);
      if (!body.success) {
        return res.status(400).json({
          message: "Tick both boxes and give your job title to continue.",
          code: "ASSENT_REQUIRED",
        });
      }
      const { acceptSelfServeTerms } = await import("./services/selfServeSignupService");
      const sealed = await acceptSelfServeTerms({
        userId: req.user.claims.sub,
        signerTitle: body.data.signerTitle,
        req,
      });

      if (sealed.verifyToken && sealed.dpaContentHash && sealed.evaluationContentHash && sealed.acceptedAt) {
        try {
          await sendLegalAgreementAcceptedEmail({
            to: sealed.email,
            firmName: sealed.firmName,
            signerName: sealed.signerName,
            signerTitle: sealed.signerTitle,
            evaluationPeriodDays: sealed.evaluationPeriodDays,
            feeEarnerCount: sealed.feeEarnerCount,
            acceptedAt: sealed.acceptedAt,
            acceptanceId: sealed.id,
            dpaContentHash: sealed.dpaContentHash,
            evaluationContentHash: sealed.evaluationContentHash,
            verifyToken: sealed.verifyToken,
            agreementKind: "subscription",
          });
        } catch (emailErr) {
          console.error("[SIGNUP] Acceptance email failed (acceptance stands):", emailErr);
        }
      }

      res.json({ ok: true, acceptanceId: sealed.id, acceptedAt: sealed.acceptedAt?.toISOString() });
    } catch (error) {
      if (!(await sendSignupError(res, error))) next(error);
    }
  });

  app.post("/api/signup/confirm-checkout", isAuthenticated, dpaSigningLimiter, async (req: any, res, next) => {
    try {
      const sessionId = typeof req.body?.sessionId === "string" ? req.body.sessionId.trim() : "";
      if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) {
        return res.status(400).json({ message: "Invalid checkout session.", code: "INVALID_SESSION" });
      }
      const { confirmCheckoutSession } = await import("./services/selfServeSignupService");
      res.json(await confirmCheckoutSession({ userId: req.user.claims.sub, sessionId }));
    } catch (error) {
      if (!(await sendSignupError(res, error))) next(error);
    }
  });

  // ==================== END SELF-SERVE SIGNUP ====================

  // ==================== END FIRM BILLING ====================
  // Firm evaluation / team value stats (firm admin only)
  app.get("/api/firm/evaluation-stats", isAuthenticated, requireFirmAdmin, async (req: any, res) => {
    try {
      const rangeParam = String(req.query.range || "today");
      const range =
        rangeParam === "48h" || rangeParam === "week" || rangeParam === "all" || rangeParam === "today"
          ? rangeParam
          : "today";
      const stats = await storage.getFirmEvaluationStats(req.firmAdminUser.firmId, range);
      res.json(stats);
    } catch (error: any) {
      console.error("[Firm] Error getting evaluation stats:", error);
      res.status(500).json({ message: "Failed to get firm evaluation stats" });
    }
  });

  // Update firm details (firm admin only)
  app.patch("/api/firm", isAuthenticated, requireFirmAdmin, async (req: any, res) => {
    try {
      const adminUser = req.firmAdminUser;

      const schema = z.object({
        name: z.string().min(1).max(200).optional(),
        sraNumber: z.string().max(20).optional().nullable(),
        addressLine1: z.string().max(200).optional().nullable(),
        addressLine2: z.string().max(200).optional().nullable(),
        city: z.string().max(100).optional().nullable(),
        postcode: z.string().max(20).optional().nullable(),
        phone: z.string().max(30).optional().nullable(),
        email: z.string().email().optional().nullable(),
        website: z.string().url().optional().nullable(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });

      const updated = await storage.updateFirm(adminUser.firmId, parsed.data);
      res.json(updated);
    } catch (error: any) {
      console.error("[Firm] Error updating firm:", error);
      res.status(500).json({ message: "Failed to update firm" });
    }
  });

  // Get team members (available to all firm members; firm admins get full details including inviteStatus)
  app.get("/api/team/members", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const user = await storage.getUser(userId);
      if (!user?.firmId) return res.status(400).json({ message: "No firm associated with your account" });
      const isAdminView = (user.regulatoryDesignations ?? []).includes("is_firm_admin");

      const members = await storage.getFirmMembers(user.firmId);
      const sanitized = members.map(m => {
        const base = {
          id: m.id,
          firstName: m.firstName,
          lastName: m.lastName,
          profileImageUrl: m.profileImageUrl,
          primaryRole: m.primaryRole,
          customRoleLabel: m.customRoleLabel,
          regulatoryDesignations: m.regulatoryDesignations,
          createdAt: m.createdAt,
        };
        if (isAdminView) {
          return {
            ...base,
            email: m.email,
            inviteStatus: m.inviteStatus,
            invitedAt: m.invitedAt,
            lastActiveAt: m.lastActiveAt,
          };
        }
        return base;
      });
      res.json(sanitized);
    } catch (error: any) {
      console.error("[Team] Error getting members:", error);
      res.status(500).json({ message: "Failed to get team members" });
    }
  });

  // Get former team members
  app.get("/api/team/members/former", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const user = await storage.getUser(userId);
      if (!user?.firmId) return res.status(400).json({ message: "No firm associated with your account" });

      const isFirmAdmin = (user.regulatoryDesignations ?? []).includes("is_firm_admin");
      if (!isFirmAdmin) return res.status(403).json({ message: "Only firm administrators can view former members" });

      const members = await storage.getFormerFirmMembers(user.firmId);
      const sanitized = members.map(m => ({
        id: m.id,
        email: m.email,
        firstName: m.firstName,
        lastName: m.lastName,
        profileImageUrl: m.profileImageUrl,
        primaryRole: m.primaryRole,
        customRoleLabel: m.customRoleLabel,
        removedAt: m.removedAt,
      }));
      res.json(sanitized);
    } catch (error: any) {
      console.error("[Team] Error getting former members:", error);
      res.status(500).json({ message: "Failed to get former members" });
    }
  });

  // Update team member's role (firm admin only)
  app.patch("/api/team/members/:memberId/role", isAuthenticated, requireFirmAdmin, async (req: any, res) => {
    try {
      const adminUser = req.firmAdminUser;
      const { memberId } = req.params;
      const targetUser = await storage.getUser(memberId);
      if (!targetUser || targetUser.firmId !== adminUser.firmId) {
        return res.status(404).json({ message: "Team member not found" });
      }

      const schema = z.object({
        primaryRole: z.string().optional().nullable(),
        customRoleLabel: z.string().max(100).optional().nullable(),
        regulatoryDesignations: z.array(z.string()).optional(),
        reason: z.string().max(500).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });

      const newDesignations = parsed.data.regulatoryDesignations ?? targetUser.regulatoryDesignations ?? [];
      const warnings: string[] = [];

      // Designation governance: warn if unique designations are being assigned to multiple people
      if (newDesignations.length > 0) {
        const allMembers = await storage.getFirmMembers(adminUser.firmId);
        const uniqueDesignations = ["is_colp", "is_cofa", "is_mlro"] as const;
        for (const des of uniqueDesignations) {
          const alreadyHolders = allMembers.filter(
            m => m.id !== memberId && (m.regulatoryDesignations ?? []).includes(des)
          );
          if (newDesignations.includes(des) && alreadyHolders.length > 0) {
            const holderName = alreadyHolders[0].firstName
              ? `${alreadyHolders[0].firstName} ${alreadyHolders[0].lastName}`
              : alreadyHolders[0].email ?? "another member";
            const desLabel = REGULATORY_DESIGNATION_LABELS[des];
            warnings.push(`${desLabel} is already assigned to ${holderName}. Each firm should typically have only one person in this role.`);
          }
        }

        // Prevent removing is_firm_admin if this is the last one
        const currentlyFirmAdmin = (targetUser.regulatoryDesignations ?? []).includes("is_firm_admin");
        const becomingFirmAdmin = newDesignations.includes("is_firm_admin");
        if (currentlyFirmAdmin && !becomingFirmAdmin) {
          const otherAdmins = allMembers.filter(
            m => m.id !== memberId && (m.regulatoryDesignations ?? []).includes("is_firm_admin")
          );
          if (otherAdmins.length === 0) {
            return res.status(400).json({
              message: "Cannot remove Firm Administrator from the last administrator. Assign another firm admin first.",
            });
          }
        }
      }

      // Log the role change (role_change_log table + audit trail)
      await storage.createRoleChangeLog({
        userId: memberId,
        firmId: adminUser.firmId,
        changedByUserId: adminUser.id,
        previousRole: targetUser.primaryRole ?? null,
        newRole: parsed.data.primaryRole ?? null,
        previousDesignations: targetUser.regulatoryDesignations ?? [],
        newDesignations,
        previousCustomRoleLabel: targetUser.customRoleLabel ?? null,
        newCustomRoleLabel: parsed.data.customRoleLabel ?? null,
        reason: parsed.data.reason ?? null,
      });
      await storage.createAuditLog({
        eventType: "team_role_changed",
        userId: adminUser.id,
        severity: "info",
        metadata: {
          targetUserId: memberId,
          firmId: adminUser.firmId,
          previousRole: targetUser.primaryRole ?? null,
          newRole: parsed.data.primaryRole ?? null,
          previousDesignations: targetUser.regulatoryDesignations ?? [],
          newDesignations,
          reason: parsed.data.reason ?? null,
        },
      }).catch(() => {});

      const updated = await storage.updateUserFirmRole(memberId, {
        primaryRole: parsed.data.primaryRole,
        customRoleLabel: parsed.data.customRoleLabel,
        regulatoryDesignations: newDesignations,
      });
      res.json({ user: updated, warnings });
    } catch (err) {
      console.error("[Team] Error updating member role:", err);
      res.status(500).json({ message: "Failed to update role" });
    }
  });

  // Offboard a team member (firm admin only)
  app.post("/api/team/members/:memberId/offboard", isAuthenticated, requireFirmAdmin, async (req: any, res) => {
    try {
      const adminUser = req.firmAdminUser;
      const { memberId } = req.params;
      if (memberId === adminUser.id) return res.status(400).json({ message: "You cannot offboard yourself" });

      const targetUser = await storage.getUser(memberId);
      if (!targetUser || targetUser.firmId !== adminUser.firmId) {
        return res.status(404).json({ message: "Team member not found" });
      }

      // Check for open matters assigned to this member (non-archived)
      const allMemberCases = await storage.getCases(memberId, false).catch(() => []);
      const activeCaseCount = allMemberCases.length;

      const schema = z.object({
        /**
         * Optional map of caseId → new assignee userId.
         * If omitted (or partial) while active cases exist, returns 409 with case list.
         * Pass ALL cases to proceed with offboarding.
         */
        reassignments: z.record(z.string(), z.string()).optional(),
      });
      const parsed = schema.safeParse(req.body);
      const reassignments = (parsed.success && parsed.data.reassignments) || {};
      const unassignedCases = allMemberCases.filter(c => !reassignments[c.id]);

      if (activeCaseCount > 0 && unassignedCases.length > 0) {
        return res.status(409).json({
          message: `This team member has ${activeCaseCount} open matter${activeCaseCount === 1 ? "" : "s"} that must be reassigned before offboarding.`,
          activeCaseCount,
          requiresConfirmation: true,
          cases: allMemberCases.map(c => ({ id: c.id, title: c.title, matterReference: c.matterReference })),
        });
      }

      // Apply reassignments for open cases, validating new assignees belong to the same firm
      const firmMembers = await storage.getFirmMembers(adminUser.firmId);
      const firmMemberIds = new Set(firmMembers.map(m => m.id));
      for (const [caseId, newAssignee] of Object.entries(reassignments)) {
        if (newAssignee && !firmMemberIds.has(newAssignee)) {
          return res.status(400).json({ message: `Assignee ${newAssignee} does not belong to your firm` });
        }
        const targetCase = allMemberCases.find(c => c.id === caseId);
        if (targetCase) {
          await storage.updateCase(caseId, { assignedToUserId: newAssignee || null }, memberId).catch(() => {});
        }
      }

      // Ensure at least one other firm admin remains
      const otherFirmAdmins = firmMembers.filter(
        m => m.id !== memberId && (m.regulatoryDesignations ?? []).includes("is_firm_admin")
      );
      if ((targetUser.regulatoryDesignations ?? []).includes("is_firm_admin") && otherFirmAdmins.length === 0) {
        return res.status(400).json({
          message: "Cannot offboard the last firm administrator. Please assign another firm admin first.",
        });
      }

      const removed = await storage.removeUserFromFirm(memberId, new Date());
      await storage.createAuditLog({
        eventType: "team_member_offboarded",
        userId: adminUser.id,
        severity: "info",
        metadata: {
          targetUserId: memberId,
          firmId: adminUser.firmId,
          reassignmentsApplied: Object.keys(reassignments).length,
        },
      }).catch(() => {});
      res.json({ message: "Team member offboarded successfully", user: removed });
    } catch (err) {
      console.error("[Team] Error offboarding member:", err);
      res.status(500).json({ message: "Failed to offboard member" });
    }
  });

  // Send team invitation (firm admin only)
  app.post("/api/team/invite", isAuthenticated, requireFirmAdmin, async (req: any, res) => {
    try {
      const invitingUser = req.firmAdminUser;
      const userId = invitingUser.id;

      const schema = z.object({
        email: z.string().email(),
        suggestedRole: z.string().optional().nullable(),
        suggestedCustomRoleLabel: z.string().max(100).optional().nullable(),
        authProvider: z.enum(["google", "microsoft"]).optional().default("google"),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });

      const { email, suggestedRole, suggestedCustomRoleLabel, authProvider } = parsed.data;
      const firmId = invitingUser.firmId!;

      // Check for existing pending invitation
      const existingInvitations = await storage.getFirmInvitations(firmId);
      const existingPending = existingInvitations.find(
        inv => inv.email.toLowerCase() === email.toLowerCase() && inv.status === "pending"
      );
      if (existingPending) {
        return res.status(400).json({ message: "A pending invitation already exists for this email address" });
      }

      const seats = await storage.countFirmSeatUsage(firmId);
      if (seats.limit != null && seats.used >= seats.limit) {
        return res.status(403).json({
          message: `Seat limit reached (${seats.used}/${seats.limit}). Contact LegalNote to add seats.`,
          seats,
        });
      }

      const firm = await storage.getFirm(firmId);
      const token = crypto.randomBytes(32).toString("hex");
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

      const invitation = await storage.createFirmInvitation({
        firmId,
        invitingUserId: userId,
        email,
        suggestedRole: suggestedRole ?? null,
        suggestedCustomRoleLabel: suggestedCustomRoleLabel ?? null,
        token,
        authProvider,
        status: "pending",
        expiresAt,
      });

      // Send email
      const invitingName = invitingUser.firstName && invitingUser.lastName
        ? `${invitingUser.firstName} ${invitingUser.lastName}`
        : invitingUser.email ?? "A team member";

      const roleLabel = suggestedRole
        ? (PRIMARY_ROLE_LABELS[suggestedRole as keyof typeof PRIMARY_ROLE_LABELS] ?? suggestedRole)
        : undefined;

      await sendInvitationEmail({
        to: email,
        invitingUserName: invitingName,
        firmName: firm?.name ?? "Your Firm",
        suggestedRole: roleLabel,
        inviteToken: token,
      });

      await storage.createAuditLog({
        eventType: "team_invitation_sent",
        userId: invitingUser.id,
        severity: "info",
        metadata: {
          invitedEmail: email,
          firmId: invitingUser.firmId,
          suggestedRole: roleLabel ?? null,
        },
      }).catch(() => {});
      res.json({ message: "Invitation sent successfully", invitation });
    } catch (error: any) {
      console.error("[Team] Error sending invitation:", error);
      res.status(500).json({ message: "Failed to send invitation" });
    }
  });

  // Get firm invitations (firm admin only)
  app.get("/api/team/invitations", isAuthenticated, requireFirmAdmin, async (req: any, res) => {
    try {
      const adminUser = req.firmAdminUser;
      const invitations = await storage.getFirmInvitations(adminUser.firmId);
      res.json(invitations);
    } catch (error: any) {
      console.error("[Team] Error getting invitations:", error);
      res.status(500).json({ message: "Failed to get invitations" });
    }
  });

  // Cancel an invitation (firm admin only)
  app.post("/api/team/invitations/:invitationId/cancel", isAuthenticated, requireFirmAdmin, async (req: any, res) => {
    try {
      const adminUser = req.firmAdminUser;
      const { invitationId } = req.params;
      const invitation = await storage.getFirmInvitation(invitationId);
      if (!invitation || invitation.firmId !== adminUser.firmId) {
        return res.status(404).json({ message: "Invitation not found" });
      }
      if (invitation.status !== "pending") {
        return res.status(400).json({ message: "Only pending invitations can be cancelled" });
      }

      const updated = await storage.updateFirmInvitation(invitationId, { status: "cancelled" });
      res.json(updated);
    } catch (error: any) {
      console.error("[Team] Error cancelling invitation:", error);
      res.status(500).json({ message: "Failed to cancel invitation" });
    }
  });

  // Get invitation details by token (public route for the accept flow)
  app.get("/api/invite/:token", async (req: any, res) => {
    try {
      const { token } = req.params;
      const invitation = await storage.getFirmInvitationByToken(token);
      if (!invitation) return res.status(404).json({ message: "Invitation not found" });
      if (invitation.status !== "pending") {
        return res.status(400).json({ message: "This invitation is no longer valid", status: invitation.status });
      }
      if (new Date() > invitation.expiresAt) {
        await storage.updateFirmInvitation(invitation.id, { status: "expired" });
        return res.status(400).json({ message: "This invitation has expired", status: "expired" });
      }
      const firm = await storage.getFirm(invitation.firmId);
      res.json({
        email: invitation.email,
        firmName: firm?.name ?? "the firm",
        suggestedRole: invitation.suggestedRole,
        suggestedCustomRoleLabel: invitation.suggestedCustomRoleLabel,
        authProvider: invitation.authProvider ?? "google",
        expiresAt: invitation.expiresAt,
      });
    } catch (err) {
      console.error("[Invite] Error getting invitation:", err);
      res.status(500).json({ message: "Failed to get invitation" });
    }
  });

  // Accept an invitation (requires authentication — user must sign in with matching email)
  app.post("/api/invite/:token/accept", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { token } = req.params;
      const invitation = await storage.getFirmInvitationByToken(token);
      if (!invitation) return res.status(404).json({ message: "Invitation not found" });
      if (invitation.status !== "pending") {
        return res.status(400).json({ message: "This invitation is no longer valid", status: invitation.status });
      }
      if (new Date() > invitation.expiresAt) {
        await storage.updateFirmInvitation(invitation.id, { status: "expired" });
        return res.status(400).json({ message: "This invitation has expired" });
      }

      const user = await storage.getUser(userId);
      if (!user) return res.status(404).json({ message: "User not found" });

      // Security: authenticated user's email must match invitation email
      if (!user.email || user.email.toLowerCase() !== invitation.email.toLowerCase()) {
        return res.status(403).json({
          message: "This invitation was sent to a different email address. Please sign in with the account matching the invited email.",
        });
      }

      const requiredProvider = invitation.authProvider ?? "google";
      const identities = await storage.getAuthIdentitiesForUser(userId);
      if (!identities.some((identity) => identity.provider === requiredProvider)) {
        const providerLabel = requiredProvider === "microsoft" ? "Microsoft" : "Google";
        return res.status(403).json({
          message: `This invitation requires you to sign in with ${providerLabel}. Please sign out and sign in with ${providerLabel} using the invited email address.`,
        });
      }

      // If user already has a firm (other than the one being joined), deny
      if (user.firmId && user.firmId !== invitation.firmId) {
        return res.status(400).json({ message: "You are already a member of another firm" });
      }

      // Assign user to firm in pending_approval state (awaiting firm admin activation)
      await storage.updateUserFirmRole(userId, {
        firmId: invitation.firmId,
        inviteStatus: "pending_approval",
        primaryRole: invitation.suggestedRole ?? user.primaryRole ?? "solicitor",
        customRoleLabel: invitation.suggestedCustomRoleLabel ?? null,
        invitedAt: new Date(),
      });

      // Mark invitation as accepted
      await storage.updateFirmInvitation(invitation.id, {
        status: "accepted",
        acceptedAt: new Date(),
        acceptedByUserId: userId,
      });

      await storage.createAuditLog({
        eventType: "firm_invite_accepted",
        userId: invitation.invitingUserId,
        metadata: {
          invitationId: invitation.id,
          acceptedByUserId: userId,
          acceptedEmail: invitation.email,
          firmId: invitation.firmId,
          firmName: (await storage.getFirm(invitation.firmId))?.name || null,
          pendingApproval: true,
        },
        severity: "info",
      });

      try {
        const userClients = sseClients.get(invitation.invitingUserId);
        userClients?.forEach((client) => {
          client.write(
            `data: ${JSON.stringify({ type: "firm_invite_accepted" })}\n\n`,
          );
        });
      } catch (sseError) {
        console.warn("[Invite] SSE notify failed:", sseError);
      }

      const firm = await storage.getFirm(invitation.firmId);
      res.json({
        message: "Invitation accepted. Your membership is pending approval by your firm administrator.",
        firm,
        pendingApproval: true,
      });
    } catch (err) {
      console.error("[Invite] Error accepting invitation:", err);
      res.status(500).json({ message: "Failed to accept invitation" });
    }
  });

  // Activate a pending member (firm admin only — completes onboarding after invitation acceptance)
  app.post("/api/team/members/:memberId/activate", isAuthenticated, requireFirmAdmin, async (req: any, res) => {
    try {
      const adminUser = req.firmAdminUser;
      const { memberId } = req.params;
      const targetUser = await storage.getUser(memberId);
      if (!targetUser || targetUser.firmId !== adminUser.firmId) {
        return res.status(404).json({ message: "Team member not found" });
      }
      if (targetUser.inviteStatus !== "pending_approval") {
        return res.status(400).json({ message: "This member is not awaiting approval" });
      }

      const updated = await storage.updateUserFirmRole(memberId, { inviteStatus: "active" });
      await storage.createAuditLog({
        eventType: "team_member_activated",
        userId: adminUser.id,
        severity: "info",
        metadata: {
          targetUserId: memberId,
          firmId: adminUser.firmId,
        },
      }).catch(() => {});
      res.json({ message: "Member activated successfully", user: updated });
    } catch (err) {
      console.error("[Team] Error activating member:", err);
      res.status(500).json({ message: "Failed to activate member" });
    }
  });

  // Get role change logs for a firm (firm admin only)
  app.get("/api/team/role-logs", isAuthenticated, requireFirmAdmin, async (req: any, res) => {
    try {
      const adminUser = req.firmAdminUser;
      const logs = await storage.getFirmRoleChangeLogs(adminUser.firmId);
      res.json(logs);
    } catch (error: any) {
      console.error("[Team] Error getting role change logs:", error);
      res.status(500).json({ message: "Failed to get role change logs" });
    }
  });

  // Get available roles metadata (for dropdowns)
  app.get("/api/team/roles", isAuthenticated, async (_req: any, res) => {
    res.json({
      primaryRoles: PRIMARY_ROLES.map(role => ({ value: role, label: PRIMARY_ROLE_LABELS[role] })),
      regulatoryDesignations: REGULATORY_DESIGNATIONS.map(d => ({ value: d, label: REGULATORY_DESIGNATION_LABELS[d] })),
    });
  });

  const httpServer = createServer(app);

  return httpServer;
}
