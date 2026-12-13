import { sql } from "drizzle-orm";
import { pgTable, pgEnum, text, varchar, timestamp, boolean, integer, jsonb, unique, numeric } from "drizzle-orm/pg-core";
import type { MarkedMoment } from "./markedMoments";
import type { AudioClock, ClockCheck, InkLine, InkStroke, MeetingWindow, PenClockReading } from "./ink";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { verificationWarningSchema, type VerificationWarning } from "./verificationWarnings";
import { PAYMENT_SAFETY_NOTICE_MAX_LENGTH, SECURE_MESSAGE_MAX_LENGTH } from "./paymentSafety";
import {
  MATTER_KINDS,
} from "./matterKinds";
import type { MeetingCast } from "./meetingCast";

export {
  MATTER_KINDS,
  MATTER_KIND_LABELS,
  MATTER_KIND_PARTY_LABELS,
  isClientMatterKind,
  isMatterKind,
  normalizeMatterKind,
  partyLabelForMatterKind,
  requiresClientConsent,
  requiresClientForMatter,
  requiresParticipantConsent,
  requiresSealedConsentForProcessing,
  type MatterKind,
} from "./matterKinds";

// Firms table — one record per independent law firm
export const firms = pgTable("firms", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  sraNumber: text("sra_number"),
  addressLine1: text("address_line_1"),
  addressLine2: text("address_line_2"),
  city: text("city"),
  postcode: text("postcode"),
  country: text("country").default("United Kingdom"),
  phone: text("phone"),
  email: text("email"),
  website: text("website"),
  logoUrl: text("logo_url"),
  /** Evaluation / enterprise onboarding: max active members including lead (null = unlimited). */
  seatLimit: integer("seat_limit"),
  /** When true, firm was provisioned by LegalNote for a governed evaluation. */
  isEvaluation: boolean("is_evaluation").notNull().default(false),
  /** Lead email reserved before first login (normalised lowercase). */
  provisionedLeadEmail: text("provisioned_lead_email"),
  provisionedLeadUserId: varchar("provisioned_lead_user_id"),
  provisionedByUserId: varchar("provisioned_by_user_id"),
  provisionedAt: timestamp("provisioned_at"),
  /** Configuration / evaluation start date (written confirmation to firm). */
  evaluationStartsAt: timestamp("evaluation_starts_at"),
  evaluationEndsAt: timestamp("evaluation_ends_at"),
  /** Stripe customer for firm-level billing (Boutique / paid conversion). */
  stripeCustomerId: varchar("stripe_customer_id"),
  stripeSubscriptionId: varchar("stripe_subscription_id"),
  /** active | trialing | past_due | canceled | unpaid | incomplete … */
  subscriptionStatus: varchar("subscription_status"),
  /** e.g. boutique */
  subscriptionPlan: varchar("subscription_plan"),
  /** Paid seat quantity on the active subscription. */
  subscriptionSeatQuantity: integer("subscription_seat_quantity"),
  /** When the firm first converted from evaluation (or went paid). */
  convertedAt: timestamp("converted_at"),
  /** Set when a firm was created through the public self-serve signup (no LegalNote admin step). */
  selfServeSignupAt: timestamp("self_serve_signup_at"),
  /** First subscription invoice paid: starts the 30-day first-month refund window. */
  firstPaidAt: timestamp("first_paid_at"),
  firstInvoiceId: varchar("first_invoice_id"),
  /** When the firm took the first-month cancel and refund (one per firm). */
  refundedAt: timestamp("refunded_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Primary role enum values
export const PRIMARY_ROLES = [
  "managing_partner",
  "partner",
  "legal_director",
  "senior_solicitor",
  "solicitor",
  "associate",
  "trainee_solicitor",
  "legal_executive",
  "consultant",
  "paralegal",
  "licensed_conveyancer",
  "costs_lawyer",
  "barrister",
  "practice_manager",
  "compliance_manager",
  "accounts_finance",
  "legal_secretary",
  "firm_admin_only",
  "custom",
] as const;

export type PrimaryRole = typeof PRIMARY_ROLES[number];

export const PRIMARY_ROLE_LABELS: Record<PrimaryRole, string> = {
  managing_partner: "Managing Partner",
  partner: "Partner",
  legal_director: "Legal Director",
  senior_solicitor: "Senior Solicitor",
  solicitor: "Solicitor",
  associate: "Associate",
  trainee_solicitor: "Trainee Solicitor",
  legal_executive: "Legal Executive (CILEx)",
  consultant: "Consultant Solicitor",
  paralegal: "Paralegal",
  licensed_conveyancer: "Licensed Conveyancer",
  costs_lawyer: "Costs Lawyer",
  barrister: "Barrister",
  practice_manager: "Practice Manager",
  compliance_manager: "Compliance Manager",
  accounts_finance: "Accounts and Finance",
  legal_secretary: "Legal Secretary",
  firm_admin_only: "Firm Administrator",
  custom: "Custom",
};

// Regulatory designation flags
export const REGULATORY_DESIGNATIONS = [
  "is_colp",
  "is_cofa",
  "is_mlro",
  "is_supervisor",
  "is_firm_admin",
] as const;

export type RegulatoryDesignation = typeof REGULATORY_DESIGNATIONS[number];

export const REGULATORY_DESIGNATION_LABELS: Record<RegulatoryDesignation, string> = {
  is_colp: "Compliance Officer for Legal Practice (COLP)",
  is_cofa: "Compliance Officer for Finance and Administration (COFA)",
  is_mlro: "Money Laundering Reporting Officer (MLRO)",
  is_supervisor: "Designated Supervisor",
  is_firm_admin: "Firm Administrator",
};

// Invite/member status
export const INVITE_STATUSES = ["pending_approval", "active", "suspended"] as const;
export type InviteStatus = typeof INVITE_STATUSES[number];

// Session storage table (Required for Replit Auth)
export const sessions = pgTable(
  "sessions",
  {
    sid: varchar("sid").primaryKey(),
    sess: jsonb("sess").notNull(),
    expire: timestamp("expire").notNull(),
  },
);

// Users table (Updated for Replit Auth + Stripe + Firm roles)
export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  email: varchar("email").unique(),
  firstName: varchar("first_name"),
  lastName: varchar("last_name"),
  /** Set when the user confirms their display name; OAuth must not overwrite after this. */
  displayNameConfirmedAt: timestamp("display_name_confirmed_at"),
  profileImageUrl: varchar("profile_image_url"),
  stripeCustomerId: varchar("stripe_customer_id"),
  stripeSubscriptionId: varchar("stripe_subscription_id"),
  subscriptionStatus: varchar("subscription_status"), // active, trialing, past_due, canceled, unpaid
  subscriptionPlan: varchar("subscription_plan"), // solo, team
  trialEndsAt: timestamp("trial_ends_at"),
  complianceThread: boolean("compliance_thread").notNull().default(false),
  hourlyRate: text("hourly_rate"),
  // Firm membership fields
  firmId: varchar("firm_id").references(() => firms.id),
  primaryRole: text("primary_role"), // One of PRIMARY_ROLES
  customRoleLabel: text("custom_role_label"), // When primaryRole === 'custom'
  regulatoryDesignations: text("regulatory_designations").array().notNull().default(sql`ARRAY[]::text[]`),
  inviteStatus: text("invite_status").default("active"), // pending_approval, active, suspended
  invitedBy: varchar("invited_by"), // userId who sent the invite
  invitedAt: timestamp("invited_at"),
  removedAt: timestamp("removed_at"),
  lastActiveAt: timestamp("last_active_at"),
  role: varchar("role").default("solicitor"), // solicitor, supervisor, partner, colp, admin
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Provider subjects (Google sub, Entra oid, …). users.id is the permanent principal.
export const authIdentities = pgTable("auth_identities", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  provider: text("provider").notNull(), // google | microsoft
  providerUserId: text("provider_user_id").notNull(),
  emailAtLink: text("email_at_link"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  providerSubjectUnique: unique().on(table.provider, table.providerUserId),
  userProviderUnique: unique().on(table.userId, table.provider),
}));

export const clients = pgTable("clients", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  firmId: varchar("firm_id").references(() => firms.id),
  name: text("name").notNull(),
  email: text("email"),
  phone: text("phone"),
  address: text("address"),
  dateOfBirth: timestamp("date_of_birth"),
  companyName: text("company_name"),
  amlRiskLevel: text("aml_risk_level"), // low, medium, high
  amlRiskLastReviewed: timestamp("aml_risk_last_reviewed"),
  clioClientId: text("clio_client_id"),
  createdBy: varchar("created_by").notNull().references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const PRACTICE_AREAS = [
  "residential_conveyancing",
  "commercial_property",
  "wills_probate",
  "lasting_power_of_attorney",
  "family_divorce_financial",
  "family_children_arrangements",
  "employment_employee",
  "employment_employer",
  "personal_injury_rta",
  "clinical_negligence",
  "housing_tenancy",
  "debt_litigation",
  "criminal_defence",
  "immigration",
  "corporate_commercial",
] as const;

export type PracticeArea = typeof PRACTICE_AREAS[number];

export const PRACTICE_AREA_LABELS: Record<PracticeArea, string> = {
  residential_conveyancing: "Residential Conveyancing",
  commercial_property: "Commercial Property",
  wills_probate: "Wills & Probate",
  lasting_power_of_attorney: "Lasting Power of Attorney",
  family_divorce_financial: "Family (Divorce / Financial Remedy)",
  family_children_arrangements: "Family (Children / Arrangements)",
  employment_employee: "Employment (Employee)",
  employment_employer: "Employment (Employer)",
  personal_injury_rta: "Personal Injury / RTA",
  clinical_negligence: "Clinical Negligence",
  housing_tenancy: "Housing / Tenancy",
  debt_litigation: "Debt / Litigation",
  criminal_defence: "Criminal Defence",
  immigration: "Immigration",
  corporate_commercial: "Corporate / Commercial",
};

export const practiceAreaEnum = pgEnum("practice_area_enum", PRACTICE_AREAS as unknown as [string, ...string[]]);

export const cases = pgTable("cases", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  firmId: varchar("firm_id").references(() => firms.id),
  title: text("title").notNull(),
  /** Denormalised party label. For non-client matters this is "Non-client". */
  clientName: text("client_name").notNull(),
  clientId: varchar("client_id").references(() => clients.id),
  /** client = solicitor–client work; internal = non-client meetings (legacy firm collapsed to internal). */
  matterKind: text("matter_kind").notNull().default("client"),
  /** Non-client meetings only: people outside the firm are attending (triggers participant consent). */
  hasExternalAttendees: boolean("has_external_attendees").notNull().default(false),
  matterReference: text("matter_reference"),
  createdBy: varchar("created_by").notNull().references(() => users.id),
  assignedToUserId: varchar("assigned_to_user_id").references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  status: text("status").notNull().default("pending"),
  priority: text("priority").notNull().default("normal"),
  sourceType: text("source_type").notNull(),
  templateId: text("template_id"),
  parentCaseId: varchar("parent_case_id").references(() => cases.id),
  riskLevel: text("risk_level"),
  practiceArea: practiceAreaEnum("practice_area"),
  conflictCheckCompleted: boolean("conflict_check_completed").notNull().default(false),
  conflictCheckNote: text("conflict_check_note"),
  clientCareLetterId: varchar("client_care_letter_id").references(() => documents.id),
  clientCareLetterSentAt: timestamp("client_care_letter_sent_at"),
  costsEstimate: text("costs_estimate"),
  textNotes: text("text_notes"),
  reviewed: boolean("reviewed").notNull().default(false),
  archived: boolean("archived").notNull().default(false),
  aiProcessingMetadata: jsonb("ai_processing_metadata").default({}),
  deadline: timestamp("deadline"),
  syncToCalendar: boolean("sync_to_calendar").notNull().default(false),
  deadlineIsAllDay: boolean("deadline_is_all_day").notNull().default(false),
  litigationHold: boolean("litigation_hold").notNull().default(false),
  litigationHoldAppliedAt: timestamp("litigation_hold_applied_at"),
  litigationHoldAppliedBy: varchar("litigation_hold_applied_by").references(() => users.id),
  litigationHoldReason: text("litigation_hold_reason"),
  litigationHoldReleasedAt: timestamp("litigation_hold_released_at"),
  litigationHoldReleasedBy: varchar("litigation_hold_released_by").references(() => users.id),
  litigationHoldReleaseReason: text("litigation_hold_release_reason"),
  supervisorId: varchar("supervisor_id").references(() => users.id),
  supervisorName: text("supervisor_name"),
  /**
   * enquiry = instructions have not been taken. instructed = the firm is retained.
   * Existing rows stay instructed. New matters are opened as an enquiry from the app.
   */
  instructionStatus: text("instruction_status").notNull().default("instructed"),
});

export const quickNotes = pgTable("quick_notes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  caseId: varchar("case_id").notNull().references(() => cases.id),
  content: text("content").notNull(),
  createdBy: varchar("created_by").notNull().references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const COLP_REVIEW_STATUSES = [
  "awaiting_review",
  "reviewed_preserve",
  "reviewed_delete",
] as const;
export type ColpReviewStatus = (typeof COLP_REVIEW_STATUSES)[number];

export const audioRecordings = pgTable("audio_recordings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  caseId: varchar("case_id").notNull().references(() => cases.id),
  meetingSessionId: varchar("meeting_session_id").references(() => meetingSessions.id),
  filePath: text("file_path"), // Storage path for audio file
  consentSegmentPath: text("consent_segment_path"), // Storage path for preserved consent segment (timestamp-based)
  consentDurationSeconds: integer("consent_duration_seconds"), // Exact duration of consent segment (from start to consent confirmation)
  mimeType: text("mime_type"), // MIME type of audio (audio/webm, audio/wav, etc.)
  duration: integer("duration"), // Duration in seconds
  recordedAt: timestamp("recorded_at").notNull().defaultNow(),
  expiresAt: timestamp("expires_at").notNull(), // 7 days from recording
  deletedAt: timestamp("deleted_at"), // Actual deletion timestamp
  // colpReviewStatus = 'awaiting_review' is the internal grace-window marker. There is deliberately
  // NO COLP review workflow (Option 2a); it simply marks audio as being in the 30-day post-release
  // grace buffer before auto-deletion. The colp* field names are retained for forward-compatibility.
  holdReleaseGraceUntil: timestamp("hold_release_grace_until"),
  colpReviewStatus: text("colp_review_status"),
});

export const consentLogs = pgTable("consent_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  caseId: varchar("case_id").notNull().references(() => cases.id),
  audioRecordingId: varchar("audio_recording_id").references(() => audioRecordings.id),
  solicitorId: varchar("solicitor_id").notNull().references(() => users.id),
  consentGiven: boolean("consent_given").notNull(),
  consentTimestamp: timestamp("consent_timestamp").notNull().defaultNow(),
  disclaimerScriptVersion: text("disclaimer_script_version").notNull(), // Track which disclaimer was used
  disclaimerWordingText: text("disclaimer_wording_text"), // Actual text shown/read to client for future defensibility
  consentModality: text("consent_modality").notNull(), // verbal_recorded, verbal_attested, electronic
  ipAddress: text("ip_address"),
  deletionTimestamp: timestamp("deletion_timestamp"), // If consent declined
  deletionReason: text("deletion_reason"), // consent_declined, client_request, retention_expired
  lawfulBasis: text("lawful_basis"), // GDPR Article 6 basis: consent, contract, legitimate_interests
  recordingPurpose: text("recording_purpose"), // Why recording is being made
  consentWithdrawn: boolean("consent_withdrawn").notNull().default(false),
  withdrawalTimestamp: timestamp("withdrawal_timestamp"),
  withdrawalReason: text("withdrawal_reason"),
  withdrawnBy: varchar("withdrawn_by").references(() => users.id),
  contentHash: text("content_hash"),
  contentSignature: text("content_signature"),
  sealingStatus: text("sealing_status").notNull().default("sealed"), // sealed | pre_sealing
});

export const RECORDING_TYPES = [
  "full_meeting",
  "telephone_call",
  "file_note",
  "court_hearing",
  "police_station",
  "internal_meeting",
] as const;
export type RecordingType = typeof RECORDING_TYPES[number];

export const RECORDING_TYPE_LABELS: Record<RecordingType, string> = {
  full_meeting: "Full Meeting",
  telephone_call: "Telephone Call",
  file_note: "File Note",
  court_hearing: "Court Hearing",
  police_station: "Police Station",
  internal_meeting: "Internal Meeting",
};

export const meetingSessions = pgTable("meeting_sessions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  caseId: varchar("case_id").notNull().references(() => cases.id),
  recordingType: text("recording_type").notNull().default("full_meeting"),
  sessionTitle: text("session_title"),
  startedAt: timestamp("started_at").notNull().defaultNow(),
  durationSeconds: integer("duration_seconds"),
  status: text("status").notNull().default("pending"),
  notes: text("notes"),
  /** Who advised, who attended, and who the client is for this meeting. */
  meetingCast: jsonb("meeting_cast").$type<MeetingCast | null>(),
  /** Null inherits the matter. True or false is this meeting's own answer. */
  instructionsTaken: boolean("instructions_taken"),
  createdBy: varchar("created_by").notNull().references(() => users.id),
  /** Flagged points placed on the kept audio, used when the attendance note is written. */
  markedMoments: jsonb("marked_moments").$type<MarkedMoment[]>().default([]),
  /** Server time to kept-audio mapping, for placing handwritten lines (shared/ink.ts). */
  audioClock: jsonb("audio_clock").$type<AudioClock | null>(),
});

export const transcripts = pgTable("transcripts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  caseId: varchar("case_id").notNull().references(() => cases.id),
  meetingSessionId: varchar("meeting_session_id").references(() => meetingSessions.id),
  content: text("content").notNull(),
  utterances: jsonb("utterances").default([]),
  speakerCount: integer("speaker_count"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  contentHash: text("content_hash"),
  contentSignature: text("content_signature"),
  redactions: jsonb("redactions").default([]),
  privilegedRedactions: jsonb("privileged_redactions").default([]), // Stores original text of privilege-basis redactions, access-controlled
});

// AI-extracted or manually created action items
export const actionItems = pgTable("action_items", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  caseId: varchar("case_id").notNull().references(() => cases.id),
  transcriptId: varchar("transcript_id").references(() => transcripts.id), // Nullable for manual items
  description: text("description").notNull(),
  originalDescription: text("original_description"), // Preserves AI-generated text before edits
  assignee: text("assignee"), // "Solicitor", "Client", or specific name
  dueDate: timestamp("due_date"),
  priority: text("priority").notNull().default("medium"), // high, medium, low
  status: text("status").notNull().default("draft"), // draft, approved, rejected
  approvedBy: varchar("approved_by").references(() => users.id),
  approvedAt: timestamp("approved_at"),
  completed: boolean("completed").notNull().default(false),
  completedAt: timestamp("completed_at"),
  completedBy: varchar("completed_by").references(() => users.id),
  sourceUtteranceIndex: integer("source_utterance_index"),
  isManual: boolean("is_manual").notNull().default(false), // True if manually created by solicitor
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Pre-meeting briefings - AI-generated summaries from all prior meetings on a case
export const preMeetingBriefings = pgTable("pre_meeting_briefings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  caseId: varchar("case_id").notNull().references(() => cases.id),
  content: text("content").notNull(),
  generatedAt: timestamp("generated_at").notNull().defaultNow(),
  generatedBy: varchar("generated_by").notNull().references(() => users.id),
  sourceMeetingCount: integer("source_meeting_count").notNull().default(0),
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  cost: text("cost"), // Stored as string for precision
});

export const documents = pgTable("documents", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  caseId: varchar("case_id").notNull().references(() => cases.id),
  meetingSessionId: varchar("meeting_session_id").references(() => meetingSessions.id),
  transcriptSnapshotId: varchar("transcript_snapshot_id").references(() => transcripts.id),
  type: text("type").notNull(), // attendance_note, summary
  content: text("content").notNull(),
  contentHash: text("content_hash"), // SHA-256 hash for integrity verification
  contentSignature: text("content_signature"),
  version: integer("version").notNull().default(1),
  versionType: text("version_type").notNull(), // system_generated, further_produced, fee_earner_amended, fee_earner_approved
  createdAt: timestamp("created_at").notNull().defaultNow(),
  createdBy: varchar("created_by").notNull().references(() => users.id),
  isActive: boolean("is_active").notNull().default(true), // Current version flag
  parentVersionId: varchar("parent_version_id"), // Self-referential FK to previous version - set manually to avoid circular reference
  status: text("status").notNull().default("draft"), // draft, approved
  approvedBy: varchar("approved_by").references(() => users.id),
  approvedAt: timestamp("approved_at"),
  approvalComment: text("approval_comment"),
  /** Structured post-generation verifier findings (legacy plain strings are coerced on read). */
  verificationWarnings: jsonb("verification_warnings").$type<VerificationWarning[] | null>(),
  isShortRecording: boolean("is_short_recording").default(false),
  acknowledgedAt: timestamp("acknowledged_at"),
  acknowledgedByEmail: text("acknowledged_by_email"),
  acknowledgedIp: text("acknowledged_ip"),
  acknowledgedToken: text("acknowledged_token"),
  solicitorReasoningNote: text("solicitor_reasoning_note"),
  reasoningGapsReviewed: boolean("reasoning_gaps_reviewed").default(false),
  reasoningGapsReviewedAt: timestamp("reasoning_gaps_reviewed_at"),
  reasoningGapsIdentified: integer("reasoning_gaps_identified"),
  reasoningGapsFilled: integer("reasoning_gaps_filled"),
});

export const clientVersionTracking = pgTable("client_version_tracking", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  documentId: varchar("document_id").notNull().references(() => documents.id),
  sentToClient: boolean("sent_to_client").notNull().default(false),
  sentAt: timestamp("sent_at"),
  sentBy: varchar("sent_by").references(() => users.id),
  sentMethod: text("sent_method"), // email, download, etc
  amendmentReason: text("amendment_reason"), // Why document was amended after sending
  versionChangeWarned: boolean("version_change_warned").notNull().default(false), // Warned solicitor about sending different version
});

export const userPreferences = pgTable("user_preferences", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().unique().references(() => users.id),
  dismissedReviewBanner: boolean("dismissed_review_banner").notNull().default(false),
  completedOnboarding: boolean("completed_onboarding").notNull().default(false),
  /** First-login integrations wizard (calendar + video + meeting sync). Replays until finished. */
  completedIntegrationsOnboarding: boolean("completed_integrations_onboarding").notNull().default(false),
  consentWorkflowPreferences: jsonb("consent_workflow_preferences").default({}),
  sendRecordingConfirmationEmails: boolean("send_recording_confirmation_emails").notNull().default(false),
});

export const auditTrail = pgTable("audit_trail", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  eventType: text("event_type").notNull(), // Comprehensive event types:
  // Recording lifecycle: recording_started, consent_given, consent_declined, audio_uploaded
  // Audio playback: audio_playback_started, audio_playback_paused, audio_seeked, audio_deleted
  // AI operations: transcript_generated, document_generated, document_regenerated
  // Document modifications: document_edited, transcript_redacted
  // Document review: document_approved, document_unlocked
  // Exports: document_exported_pdf, document_exported_word, audit_exported_csv
  // Case actions: case_created, case_viewed, case_updated, case_priority_changed, case_assigned, case_email_sent, calendar_synced, calendar_sync_failed
  // System events: user_login, user_logout, session_expired
  userId: varchar("user_id").notNull().references(() => users.id),
  caseId: varchar("case_id").references(() => cases.id),
  documentId: varchar("document_id").references(() => documents.id),
  transcriptId: varchar("transcript_id").references(() => transcripts.id),
  audioRecordingId: varchar("audio_recording_id").references(() => audioRecordings.id),
  timestamp: timestamp("timestamp").notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  metadata: jsonb("metadata").default({}), // Additional context like { documentType, oldValue, newValue, action, recordingDuration, playbackPosition, etc }
  severity: text("severity").notNull().default("info"), // info, warning, critical
  previousEntryId: varchar("previous_entry_id"),
  chainHash: text("chain_hash"),
  payloadVersion: integer("payload_version").notNull().default(1), // 1 = legacy; 2 = includes audioRecordingId in signed payload
});

export const dsarRequests = pgTable("dsar_requests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  requestType: text("request_type").notNull(), // access, erasure, restriction, rectification, portability, objection
  requesterName: text("requester_name").notNull(),
  requesterEmail: text("requester_email").notNull(),
  requesterPhone: text("requester_phone"),
  requesterRelationship: text("requester_relationship").notNull(), // data_subject, legal_representative, third_party_authorised
  verificationMethod: text("verification_method"), // id_check, email_confirmation, phone_verification
  verifiedAt: timestamp("verified_at"),
  verifiedBy: varchar("verified_by").references(() => users.id),
  receivedAt: timestamp("received_at").notNull().defaultNow(),
  acknowledgedAt: timestamp("acknowledged_at"),
  acknowledgedBy: varchar("acknowledged_by").references(() => users.id),
  dueDate: timestamp("due_date").notNull(), // ICO 30-day deadline
  status: text("status").notNull().default("received"), // received, acknowledged, processing, awaiting_verification, completed, rejected
  dataLocated: jsonb("data_located").default([]), // Array of {type, location, caseId, description}
  dataProvided: jsonb("data_provided").default([]), // Array of {type, description, providedAt, method}
  dataWithheld: jsonb("data_withheld").default([]), // Array of {type, description, legalBasis, reasoning}
  completedAt: timestamp("completed_at"),
  completedBy: varchar("completed_by").references(() => users.id),
  responseMethod: text("response_method"), // email, post, secure_download
  notes: text("notes"), // Internal notes about the request
  handledBy: varchar("handled_by").references(() => users.id), // Assigned handler
  createdBy: varchar("created_by").notNull().references(() => users.id),
});

export const securityIncidents = pgTable("security_incidents", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  incidentType: text("incident_type").notNull(), // failed_access, suspicious_activity, privilege_concern, confidentiality_breach, data_breach
  severity: text("severity").notNull().default("medium"), // low, medium, high, critical
  status: text("status").notNull().default("open"), // open, investigating, resolved, escalated
  reportedAt: timestamp("reported_at").notNull().defaultNow(),
  reportedBy: varchar("reported_by").references(() => users.id),
  affectedUserId: varchar("affected_user_id").references(() => users.id),
  affectedCaseId: varchar("affected_case_id").references(() => cases.id),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  description: text("description").notNull(),
  investigationNotes: text("investigation_notes"),
  investigatedBy: varchar("investigated_by").references(() => users.id),
  investigationStartedAt: timestamp("investigation_started_at"),
  resolvedAt: timestamp("resolved_at"),
  resolvedBy: varchar("resolved_by").references(() => users.id),
  resolution: text("resolution"),
  remedialActions: jsonb("remedial_actions").default([]), // Array of {action, takenAt, takenBy, description}
  notifiedParties: jsonb("notified_parties").default([]), // Array of {party, notifiedAt, method} for ICO/client notifications
});

export const firmProfile = pgTable("firm_profile", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  /** Owning firm. One profile per firm; rows with no firm are never read (see firmProfileScopeMigration). */
  firmId: varchar("firm_id").references(() => firms.id).unique(),
  firmName: text("firm_name").notNull(),
  logoUrl: text("logo_url"), // URL to logo in object storage
  addressLine1: text("address_line_1"),
  addressLine2: text("address_line_2"),
  city: text("city"),
  postcode: text("postcode"),
  country: text("country").default("United Kingdom"),
  phone: text("phone"),
  email: text("email"),
  website: text("website"),
  sraNumber: text("sra_number"), // SRA firm registration number
  
  // Document Preferences
  includeLocation: boolean("include_location").notNull().default(true),
  showFullSolicitorName: boolean("show_full_solicitor_name").notNull().default(true),
  includeClientConfirmation: boolean("include_client_confirmation").notNull().default(false),

  // Risk Digest (Managing Partner weekly email)
  digestEnabled: boolean("digest_enabled").notNull().default(false),
  digestEmail: text("digest_email"),
  digestFrequency: text("digest_frequency").default("weekly"), // weekly | monthly

  // Compliance Badge (public-facing score)
  complianceBadgeEnabled: boolean("compliance_badge_enabled").notNull().default(false),
  complianceBadgeSlug: text("compliance_badge_slug"),

  /** Firm-written payment-fraud warning inserted word for word into every client care letter (null = LegalNote default wording). */
  paymentSafetyNotice: text("payment_safety_notice"),

  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  updatedBy: varchar("updated_by").references(() => users.id),
  complianceCodeHash: text("compliance_code_hash"),
  complianceCodeSetAt: timestamp("compliance_code_set_at"),
  complianceCodeSetBy: varchar("compliance_code_set_by").references(() => users.id),
});

export const calendarIntegrations = pgTable("calendar_integrations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  provider: text("provider").notNull(), // google, outlook
  accessToken: text("access_token").notNull(), // Encrypted OAuth access token
  refreshToken: text("refresh_token"), // Encrypted OAuth refresh token
  expiresAt: timestamp("expires_at"), // Token expiration time
  calendarId: text("calendar_id"), // Primary calendar ID for the provider
  email: text("email"), // Calendar account email
  connectedAt: timestamp("connected_at").notNull().defaultNow(),
  lastSyncAt: timestamp("last_sync_at"),
  /** Set when Google/Microsoft refused the saved sign-in; cleared when tokens are saved again. */
  needsReconnectSince: timestamp("needs_reconnect_since"),
  /** Why: "expired" (reconnect fixes it) or "outlook_unavailable" (IT must restore Outlook first). */
  needsReconnectReason: text("needs_reconnect_reason"),
  /** One reconnect email per outage; cleared with needsReconnectSince. */
  reconnectEmailSentAt: timestamp("reconnect_email_sent_at"),
}, (table) => ({
  // Compound unique constraint: each user can have one Google and one Outlook connection
  userProviderUnique: unique().on(table.userId, table.provider),
}));

export const calendarEvents = pgTable("calendar_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  caseId: varchar("case_id").notNull().references(() => cases.id),
  userId: varchar("user_id").notNull().references(() => users.id),
  provider: text("provider").notNull(), // google, outlook
  providerEventId: text("provider_event_id").notNull(), // External calendar event ID
  eventType: text("event_type").notNull().default("deadline"), // deadline, hearing, meeting
  syncedAt: timestamp("synced_at").notNull().defaultNow(),
  lastUpdatedAt: timestamp("last_updated_at"),
});

export const shareLinks = pgTable("share_links", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  caseId: varchar("case_id").notNull().references(() => cases.id),
  createdBy: varchar("created_by").notNull().references(() => users.id),
  recipientEmail: text("recipient_email").notNull(),
  recipientName: text("recipient_name").notNull(),
  isExternal: boolean("is_external").notNull().default(true), // External vs internal sharing
  organization: text("organization"), // External recipient's organization
  accessLevel: text("access_level").notNull().default("view"), // view, download
  expiresAt: timestamp("expires_at").notNull(),
  password: text("password"), // Optional password protection
  clientConsent: boolean("client_consent").notNull().default(false),
  accessCount: integer("access_count").notNull().default(0),
  lastAccessedAt: timestamp("last_accessed_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  smsProtection: boolean("sms_protection").notNull().default(false), // Whether SMS verification is required
  smsPhoneNumber: text("sms_phone_number"), // Phone number for SMS verification
  smsVerificationCode: text("sms_verification_code"), // The code sent via SMS
  smsCodeExpiresAt: timestamp("sms_code_expires_at"), // When the SMS code expires
  smsVerified: boolean("sms_verified").notNull().default(false), // Whether SMS verification was completed
  smsVerifiedAt: timestamp("sms_verified_at"), // When SMS verification was completed
  smsCodeSentCount: integer("sms_code_sent_count").notNull().default(0), // Rate limit: max 5 SMS sends per link
  smsVerificationAttempts: integer("sms_verification_attempts").notNull().default(0), // Rate limit: max 5 attempts per code (reset on each new code)
  sharedDocuments: text("shared_documents").array().notNull().default(sql`ARRAY['client_letter']::text[]`), // Document types to share: attendance_note, client_letter, client_care_letter, summary, transcript
  /** Secure Message: fee-earner-written sensitive text (e.g. payment details). Only ever shown after SMS verification; never put in the notification email. */
  secureMessage: text("secure_message"),
});

// Recall.ai video conferencing connection (per-user OAuth)
export const recallConnections = pgTable("recall_connections", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  status: text("status").notNull().default("active"), // active, disconnected, error
  connectedAt: timestamp("connected_at").notNull().defaultNow(),
  lastSyncAt: timestamp("last_sync_at"),
  metadata: jsonb("metadata").default({}), // Stores Recall account info, capabilities
}, (table) => ({
  userUnique: unique().on(table.userId),
}));

// Meeting imports from Recall.ai
export const meetingImports = pgTable("meeting_imports", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  caseId: varchar("case_id").references(() => cases.id), // Linked case (null if not yet linked)
  recallBotId: text("recall_bot_id").notNull(), // Recall.ai bot ID
  recallRecordingId: text("recall_recording_id"), // Recall.ai recording ID
  meetingPlatform: text("meeting_platform").notNull(), // zoom, teams, meet
  meetingUrl: text("meeting_url"), // Original meeting URL
  meetingTitle: text("meeting_title"),
  meetingStartTime: timestamp("meeting_start_time"),
  meetingEndTime: timestamp("meeting_end_time"),
  durationSeconds: integer("duration_seconds"),
  participants: jsonb("participants").default([]), // Array of {email, name, joined_at}
  status: text("status").notNull().default("pending"), // live, pending, downloading, transcribing, completed, failed
  botStatus: text("bot_status"), // Recall.ai bot status for live workflow: joining, in_waiting_room, in_call_not_recording, in_call_recording, call_ended, done, fatal
  audioStoragePath: text("audio_storage_path"), // Path in object storage
  errorMessage: text("error_message"),
  consentConfirmed: boolean("consent_confirmed").notNull().default(false), // Whether consent was confirmed for this import
  consentMode: text("consent_mode").notNull().default("pre_confirmed"), // pre_confirmed | in_meeting
  /** Script the solicitor was shown: client | participant. Null was always the client script. */
  consentScript: text("consent_script"),
  consentElapsedSeconds: integer("consent_elapsed_seconds"), // Seconds into recording when verbal consent was confirmed
  preConsentEmailId: varchar("pre_consent_email_id").references(() => preConsentEmails.id), // Link to pre-meeting consent email
  recallCostUSD: text("recall_cost_usd"), // Cost for this recording from Recall.ai (stored as text for precision)
  createdAt: timestamp("created_at").notNull().defaultNow(),
  importedAt: timestamp("imported_at"), // When recording was successfully imported
  /** The dashboard meeting this bot was sent to, when it came from a meeting card. */
  scheduledMeetingId: varchar("scheduled_meeting_id"),
  /** Set on a bot sent back into the same meeting: the earlier part it continues. */
  continuesImportId: varchar("continues_import_id"),
  /** When Recall says this bot's recording began (server clock reference for consent times). */
  recordingStartedAt: timestamp("recording_started_at"),
  /** Server time the solicitor pressed "Start consent script". Audio before it is not kept. */
  consentScriptStartedAt: timestamp("consent_script_started_at"),
  /** Server time the solicitor confirmed consent. Preferred over the browser's elapsed count. */
  consentConfirmedAt: timestamp("consent_confirmed_at"),
  /** The bot left before the scheduled end: hold processing so a rejoin joins the same note. */
  holdForRejoinUntil: timestamp("hold_for_rejoin_until"),
  /** Points the solicitor flagged from the meeting strip (shared/markedMoments.ts). */
  markedMoments: jsonb("marked_moments").$type<MarkedMoment[]>().default([]),
  /** Server time to kept-audio mapping, for placing handwritten lines (shared/ink.ts). */
  audioClock: jsonb("audio_clock").$type<AudioClock | null>(),
});

/**
 * Handwritten pages (shared/ink.ts): stylus, photographed page or smart pen.
 * The strokes or photo are the record; recognised text is an index to them.
 * caseId is null while a page waits in the fee earner's Unfiled pages tray.
 */
export const inkPages = pgTable("ink_pages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  caseId: varchar("case_id").references(() => cases.id),
  meetingSessionId: varchar("meeting_session_id").references(() => meetingSessions.id),
  /** A live bot meeting whose session is made when the recording is processed. */
  meetingImportId: varchar("meeting_import_id"),
  source: text("source").notNull(), // stylus | photo | neolab_live | neolab_offline
  pageRef: text("page_ref"), // Ncode section.owner.note.page, or null
  pageNumber: integer("page_number").notNull().default(1),
  status: text("status").notNull().default("open"), // open | closed
  strokes: jsonb("strokes").$type<InkStroke[]>().notNull().default([]),
  strokeCount: integer("stroke_count").notNull().default(0),
  dotCount: integer("dot_count").notNull().default(0),
  firstWrittenAt: timestamp("first_written_at"),
  lastWrittenAt: timestamp("last_written_at"),
  closedAt: timestamp("closed_at"),
  contentHash: text("content_hash"),
  imageKey: text("image_key"),
  imageMime: text("image_mime"),
  clockCheck: jsonb("clock_check").$type<ClockCheck | null>(),
  evidence: text("evidence"),
  recognitionStatus: text("recognition_status").notNull().default("not_run"), // not_run | processing | done | failed
  recognisedLines: jsonb("recognised_lines").$type<InkLine[]>(),
  correctedLines: jsonb("corrected_lines").$type<InkLine[]>(),
  verifiedAt: timestamp("verified_at"),
  includeInNote: boolean("include_in_note").notNull().default(true),
  deviceLabel: text("device_label"),
  /** Pen writing synced later: the meeting it was written in, offered for the fee earner to confirm. */
  suggestedTarget: jsonb("suggested_target").$type<(MeetingWindow & { afterEnd: boolean }) | null>(),
  /** Filed to a calendar meeting: every page from that meeting goes into the same session. */
  scheduledMeetingId: varchar("scheduled_meeting_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export type InkPage = typeof inkPages.$inferSelect;

/**
 * The pen register: each smartpen belongs to one fee earner. Its clock readings are kept so a
 * later sync can tell whether the clock moved between checks.
 */
export const pens = pgTable("pens", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  macAddress: text("mac_address").notNull().unique(),
  deviceName: text("device_name"),
  subName: text("sub_name"),
  firmware: text("firmware"),
  protocol: text("protocol"),
  label: text("label"),
  passwordSet: boolean("password_set").notNull().default(false),
  status: text("status").notNull().default("active"), // active | lost
  clockReadings: jsonb("clock_readings").$type<PenClockReading[]>().notNull().default([]),
  registeredAt: timestamp("registered_at").notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at"),
  /** The current connection. Writing must carry this id, so it is tied to a connection in which
   *  the pen itself showed it is password protected. A new connection replaces it. */
  connectionId: varchar("connection_id"),
  /** How the pen showed protection on that connection: pen_asked (it demanded its password),
   *  set_now / changed (a password was set on it just now), or none. */
  connectionProof: text("connection_proof"),
  connectedAt: timestamp("connected_at"),
});

export type Pen = typeof pens.$inferSelect;

/** Fee-earner uploaded/pasted transcripts for derivation (no audio / AssemblyAI). */
export const transcriptImports = pgTable("transcript_imports", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  caseId: varchar("case_id").notNull().references(() => cases.id),
  meetingSessionId: varchar("meeting_session_id").references(() => meetingSessions.id),
  transcriptId: varchar("transcript_id").references(() => transcripts.id),
  source: text("source").notNull().default("paste"), // paste | file
  originalFilename: text("original_filename"),
  mimeType: text("mime_type"),
  byteSize: integer("byte_size"),
  sourceContentHash: text("source_content_hash"),
  characterCount: integer("character_count"),
  speakerCount: integer("speaker_count"),
  recordingType: text("recording_type").notNull().default("full_meeting"),
  sessionTitle: text("session_title"),
  meetingAt: timestamp("meeting_at"),
  durationSeconds: integer("duration_seconds"),
  generateClientLetter: boolean("generate_client_letter").notNull().default(true),
  authorityAttested: boolean("authority_attested").notNull().default(false),
  authorityAttestedAt: timestamp("authority_attested_at"),
  status: text("status").notNull().default("pending"), // pending, processing, completed, failed
  errorMessage: text("error_message"),
  jobId: text("job_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  completedAt: timestamp("completed_at"),
});

export const insertTranscriptImportSchema = createInsertSchema(transcriptImports).omit({
  id: true,
  createdAt: true,
  completedAt: true,
}).extend({
  caseId: z.string().uuid(),
  meetingSessionId: z.string().uuid().optional(),
  transcriptId: z.string().uuid().optional(),
  source: z.enum(["paste", "file"]).default("paste"),
  originalFilename: z.string().max(500).optional(),
  mimeType: z.string().max(200).optional(),
  byteSize: z.number().int().min(0).optional(),
  sourceContentHash: z.string().max(128).optional(),
  characterCount: z.number().int().min(0).optional(),
  speakerCount: z.number().int().min(0).optional(),
  recordingType: z.enum(["full_meeting", "telephone_call", "file_note", "court_hearing", "police_station"]).default("full_meeting"),
  sessionTitle: z.string().max(200).optional(),
  meetingAt: z.coerce.date().optional(),
  durationSeconds: z.number().int().min(0).max(43200).optional(),
  generateClientLetter: z.boolean().default(true),
  authorityAttested: z.boolean(),
  status: z.enum(["pending", "processing", "completed", "failed"]).default("pending"),
  errorMessage: z.string().max(2000).optional(),
  jobId: z.string().max(200).optional(),
});

export type InsertTranscriptImport = z.infer<typeof insertTranscriptImportSchema>;
export type TranscriptImport = typeof transcriptImports.$inferSelect;

/** Body for POST /api/cases/:id/transcript-imports */
export const createTranscriptImportRequestSchema = z.object({
  content: z.string().min(40).max(1000000),
  recordingType: z.enum(["full_meeting", "telephone_call", "file_note", "court_hearing", "police_station"]).default("full_meeting"),
  sessionTitle: z.string().max(200).optional(),
  meetingDate: z.string().min(1).max(40), // ISO date or datetime
  durationMinutes: z.number().int().min(0).max(720).optional(),
  generateClientLetter: z.boolean().default(true),
  authorityAttested: z.literal(true),
  source: z.enum(["paste", "file"]).default("paste"),
  originalFilename: z.string().max(500).optional(),
});
export type CreateTranscriptImportRequest = z.infer<typeof createTranscriptImportRequestSchema>;

// Scheduled meetings from calendar integration (for auto-recording)
export const scheduledMeetings = pgTable("scheduled_meetings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  caseId: varchar("case_id").references(() => cases.id),
  calendarEventId: text("calendar_event_id").notNull(),
  calendarProvider: text("calendar_provider").notNull().default("google"), // google, outlook
  title: text("title").notNull(),
  description: text("description"),
  meetingUrl: text("meeting_url"),
  meetingPlatform: text("meeting_platform"), // zoom, teams, meet, webex
  startTime: timestamp("start_time").notNull(),
  endTime: timestamp("end_time"),
  attendees: jsonb("attendees").default([]), // Array of {email, name, responseStatus}
  clientEmail: text("client_email"),
  clientName: text("client_name"),
  autoRecordEnabled: boolean("auto_record_enabled").notNull().default(false),
  /** Meeting type chosen when the matter is linked. Null uses the matter's default. */
  recordingType: text("recording_type"),
  consentStatus: text("consent_status").notNull().default("pending"), // pending, sent, approved, declined, expired
  preConsentEmailId: varchar("pre_consent_email_id").references(() => preConsentEmails.id),
  recallBotId: text("recall_bot_id"),
  botStatus: text("bot_status"), // waiting, joining, in_call, done, failed
  meetingImportId: varchar("meeting_import_id"),
  status: text("status").notNull().default("scheduled"), // scheduled, cancelled, rescheduled, completed
  replacedByMeetingId: varchar("replaced_by_meeting_id"),
  cancellationReason: text("cancellation_reason"),
  reminder30mSentAt: timestamp("reminder_30m_sent_at"),
  reminder10mSentAt: timestamp("reminder_10m_sent_at"),
  clientReminder30mSentAt: timestamp("client_reminder_30m_sent_at"),
  clientReminder10mSentAt: timestamp("client_reminder_10m_sent_at"),
  clientReminderStartSentAt: timestamp("client_reminder_start_sent_at"),
  /** Secret for /join/:token when the meeting was scheduled without a guest email. */
  guestClaimToken: text("guest_claim_token"),
  lastPolledAt: timestamp("last_polled_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => ({
  userCalendarEventUnique: unique().on(table.userId, table.calendarEventId, table.calendarProvider),
  guestClaimTokenUnique: unique("scheduled_meetings_guest_claim_token_unique").on(table.guestClaimToken),
}));

// Pre-meeting consent emails for video calls
export const preConsentEmails = pgTable("pre_consent_emails", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  caseId: varchar("case_id").references(() => cases.id), // Optional: link to existing case
  recipientEmail: text("recipient_email").notNull(),
  recipientName: text("recipient_name").notNull(),
  meetingPlatform: text("meeting_platform"), // zoom, teams, meet
  scheduledMeetingTime: timestamp("scheduled_meeting_time"),
  meetingUrl: text("meeting_url"),
  emailSubject: text("email_subject").notNull(),
  emailBody: text("email_body").notNull(),
  consentToken: text("consent_token").notNull(), // Unique token for consent acknowledgement
  consentAcknowledged: boolean("consent_acknowledged").notNull().default(false),
  consentAcknowledgedAt: timestamp("consent_acknowledged_at"),
  consentAcknowledgedIp: text("consent_acknowledged_ip"),
  consentResponseStatus: text("consent_response_status").notNull().default("awaiting"), // awaiting, granted, declined, reschedule_requested
  consentRespondedAt: timestamp("consent_responded_at"),
  rescheduleRequestNote: text("reschedule_request_note"),
  emailSentAt: timestamp("email_sent_at"),
  emailStatus: text("email_status").notNull().default("pending"), // pending, sent, failed, bounced
  createdAt: timestamp("created_at").notNull().defaultNow(),
  expiresAt: timestamp("expires_at"), // Consent expires after a period
});

/**
 * Solicitor proposes multiple meeting slots; client picks one via public /book/:token.
 * On accept → scheduled_meetings + calendar event (same downstream path as fixed schedule).
 */
export const meetingBookingProposals = pgTable("meeting_booking_proposals", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  caseId: varchar("case_id").references(() => cases.id),
  token: text("token").notNull().unique(),
  title: text("title").notNull(),
  description: text("description"),
  /** Null when the organiser shares the link directly and the guest enters their email. */
  clientEmail: text("client_email"),
  clientName: text("client_name"),
  durationMinutes: integer("duration_minutes").notNull().default(30),
  calendarProvider: text("calendar_provider").notNull().default("google"), // google, outlook
  status: text("status").notNull().default("pending"), // pending, booked, declined, expired, cancelled
  selectedSlotId: varchar("selected_slot_id"),
  scheduledMeetingId: varchar("scheduled_meeting_id").references(() => scheduledMeetings.id),
  declineNote: text("decline_note"),
  emailSentAt: timestamp("email_sent_at"),
  emailStatus: text("email_status").notNull().default("pending"), // pending, sent, failed; personal links also scheduled, sending
  respondedAt: timestamp("responded_at"),
  expiresAt: timestamp("expires_at").notNull(),
  /**
   * "proposal" (a solicitor's offered times), "discovery" (a call booked on legalnote.ai/talk),
   * or a personal link from LegalNote's own team: "personal_open" (any free time),
   * "personal_choose" (one of the offered slots) or "personal_fixed" (a time already agreed).
   */
  bookingKind: text("booking_kind").notNull().default("proposal"),
  /** Discovery calls only: the booked start, unique per organiser so a time can't be taken twice. */
  bookedStartsAt: timestamp("booked_starts_at"),
  /** Discovery calls only: the visitor's firm, their optional answer, and where the link came from. */
  guestFirm: text("guest_firm"),
  intakeAnswer: text("intake_answer"),
  source: text("source"),
  calendarEventId: text("calendar_event_id"),
  /** Personal links only: whether LegalNote joins the call (consent email + bot). */
  recordCall: boolean("record_call").notNull().default(false),
  /** Personal links only: other people invited to the call besides the main guest. */
  extraGuests: jsonb("extra_guests").$type<Array<{ name: string; email: string }>>(),
  /** Personal "choose" links only: the times and windows as the owner entered them, for editing. */
  offeredWindows: jsonb("offered_windows").$type<Array<{ start: string; end: string | null }>>(),
  /** Personal links only: when the invite email goes out, if it was scheduled (emailStatus "scheduled"). */
  emailSendAt: timestamp("email_send_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const meetingBookingSlots = pgTable("meeting_booking_slots", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  proposalId: varchar("proposal_id")
    .notNull()
    .references(() => meetingBookingProposals.id, { onDelete: "cascade" }),
  startsAt: timestamp("starts_at").notNull(),
  endsAt: timestamp("ends_at").notNull(),
  status: text("status").notNull().default("available"), // available, selected, withdrawn
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// SharePoint/OneDrive connections (per-user, Replit-managed)
export const sharePointConnections = pgTable("share_point_connections", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  provider: text("provider").notNull(), // sharepoint, onedrive
  driveId: text("drive_id").notNull(), // Microsoft Graph drive ID
  driveName: text("drive_name"), // Display name (e.g., "Documents" or "OneDrive")
  email: text("email"), // User's Microsoft account email
  status: text("status").notNull().default("active"), // active, disconnected, error
  autoSyncEnabled: boolean("auto_sync_enabled").notNull().default(true), // Auto-sync documents
  lastSyncAt: timestamp("last_sync_at"),
  connectedAt: timestamp("connected_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => ({
  // Each user can have one SharePoint and one OneDrive connection
  userProviderUnique: unique().on(table.userId, table.provider),
}));

// Clio Practice Management System integration (OAuth 2.0)
export const clioConnections = pgTable("clio_connections", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  accessToken: text("access_token").notNull(), // Encrypted access token
  refreshToken: text("refresh_token").notNull(), // Encrypted refresh token
  tokenExpiresAt: timestamp("token_expires_at").notNull(),
  clioUserId: text("clio_user_id"), // Clio user ID
  clioFirmId: text("clio_firm_id"), // Clio firm ID
  clioFirmName: text("clio_firm_name"), // Clio firm name for display
  clioUserEmail: text("clio_user_email"), // Connected Clio account email
  status: text("status").notNull().default("active"), // active, expired, disconnected, error
  lastSyncAt: timestamp("last_sync_at"), // Last successful sync timestamp
  syncEnabled: boolean("sync_enabled").notNull().default(true), // Allow auto-sync
  metadata: jsonb("metadata").default({}), // Additional Clio account info
  connectedAt: timestamp("connected_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => ({
  userUnique: unique().on(table.userId),
}));

// Clio Matter-Case linking (maps Clio matters to LegalNote cases)
export const clioMatterLinks = pgTable("clio_matter_links", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  caseId: varchar("case_id").notNull().references(() => cases.id),
  clioMatterId: text("clio_matter_id").notNull(), // Clio matter ID
  clioMatterNumber: text("clio_matter_number"), // Clio matter reference number
  clioMatterDescription: text("clio_matter_description"), // Clio matter description
  clioClientId: text("clio_client_id"), // Clio client ID
  clioClientName: text("clio_client_name"), // Clio client name
  syncDirection: text("sync_direction").notNull().default("clio_to_legalnote"), // clio_to_legalnote, legalnote_to_clio, bidirectional
  lastSyncAt: timestamp("last_sync_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  userMatterUnique: unique().on(table.userId, table.clioMatterId),
  caseMatterUnique: unique().on(table.caseId),
}));

// Input validation helpers
const sanitizeString = (str: string) => str.trim();

// Insert schemas with enhanced validation and length limits
export const insertUserSchema = createInsertSchema(users).omit({
  createdAt: true,
  updatedAt: true,
}).extend({
  email: z.string().email().max(255).transform(sanitizeString).optional(),
  firstName: z.string().max(100).transform(sanitizeString).optional(),
  lastName: z.string().max(100).transform(sanitizeString).optional(),
  profileImageUrl: z.string().url().max(500).optional(),
});

export const upsertUserSchema = createInsertSchema(users).pick({
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  profileImageUrl: true,
}).extend({
  id: z.string().uuid(),
  email: z.string().email().max(255).transform(sanitizeString).optional(),
  firstName: z.string().max(100).transform(sanitizeString).optional(),
  lastName: z.string().max(100).transform(sanitizeString).optional(),
  profileImageUrl: z.string().url().max(500).optional(),
});

export const insertClientSchema = createInsertSchema(clients).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  createdBy: true,
}).extend({
  name: z.string().min(1).max(200).transform(sanitizeString),
  email: z.string().email().max(255).transform(sanitizeString).optional(),
  phone: z.string().max(50).transform(sanitizeString).optional(),
  address: z.string().max(1000).transform(sanitizeString).optional(),
  dateOfBirth: z.date().optional(),
  companyName: z.string().max(200).transform(sanitizeString).optional(),
  amlRiskLevel: z.enum(["low", "medium", "high"]).optional(),
  amlRiskLastReviewed: z.date().optional(),
  clioClientId: z.string().max(100).optional(),
});

export const insertCaseSchema = createInsertSchema(cases).omit({
  id: true,
  createdAt: true,
  createdBy: true,
  aiProcessingMetadata: true,
  litigationHoldAppliedAt: true,
  litigationHoldAppliedBy: true,
  litigationHoldReleasedAt: true,
  litigationHoldReleasedBy: true,
  litigationHoldReleaseReason: true,
  clientCareLetterId: true,
  clientCareLetterSentAt: true,
  matterKind: true,
  hasExternalAttendees: true,
}).extend({
  title: z.string().min(1).max(500).transform(sanitizeString),
  /** Optional for non-client matters; server fills Non-client party label when omitted. */
  clientName: z.string().max(200).default("").transform(sanitizeString),
  clientId: z.string().uuid().optional(),
  matterKind: z.enum(MATTER_KINDS).default("client"),
  hasExternalAttendees: z.boolean().default(false),
  matterReference: z.string().max(100).transform(sanitizeString).optional(),
  status: z.enum(["pending", "processing", "review_required", "completed"]).default("pending"),
  priority: z.enum(["urgent", "deadline-soon", "normal"]).default("normal"),
  sourceType: z.enum(["audio", "text", "dictation"]),
  templateId: z.string().max(100).optional(),
  parentCaseId: z.string().uuid().optional(),
  riskLevel: z.enum(["low", "medium", "high"]).optional(),
  practiceArea: z.enum(PRACTICE_AREAS).optional(),
  conflictCheckCompleted: z.boolean().default(false),
  conflictCheckNote: z.string().max(2000).transform(sanitizeString).optional(),
  instructionStatus: z.enum(["enquiry", "instructed", "not_applicable"]).default("instructed"),
  costsEstimate: z.string().max(500).transform(sanitizeString).optional(),
  textNotes: z.string().max(100000).optional(), // 100KB limit for text notes
  litigationHold: z.boolean().default(false),
  litigationHoldReason: z.string().max(2000).optional(),
});

export const insertQuickNoteSchema = createInsertSchema(quickNotes).omit({
  id: true,
  createdAt: true,
  createdBy: true, // Security: Server assigns this from authenticated session
}).extend({
  content: z.string().min(1).max(50000).transform(sanitizeString), // 50KB limit per quick note
  caseId: z.string().uuid(),
});

export const insertAudioRecordingSchema = createInsertSchema(audioRecordings).omit({
  id: true,
  recordedAt: true,
  expiresAt: true, // Server calculates this (7 days from creation)
  deletedAt: true,
}).extend({
  caseId: z.string().uuid(),
  filePath: z.string().max(500)
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9\-_\.\/]*[a-zA-Z0-9]$/) // Must start/end with alphanumeric
    .refine((path) => !path.includes('..'), { message: 'Path traversal detected: .. not allowed' })
    .refine((path) => !path.startsWith('/'), { message: 'Absolute paths not allowed' })
    .refine((path) => !path.includes('//'), { message: 'Consecutive slashes not allowed' })
    .refine((path) => !path.includes('\\'), { message: 'Backslashes not allowed' })
    .optional(),
  duration: z.number().int().min(0).max(14400).optional(), // Max 4 hours
});

export const insertConsentLogSchema = createInsertSchema(consentLogs).omit({
  id: true,
  consentTimestamp: true,
  withdrawalTimestamp: true,
}).extend({
  caseId: z.string().uuid(),
  audioRecordingId: z.string().uuid().optional(),
  solicitorId: z.string().min(1), // Replit Auth IDs are not UUIDs, just require non-empty string
  consentGiven: z.boolean(),
  disclaimerScriptVersion: z.string().max(50),
  disclaimerWordingText: z.string().max(5000).optional(), // Actual consent wording for defensibility
  consentModality: z.enum(["verbal_recorded", "verbal_attested", "electronic"]),
  ipAddress: z.string().max(50).optional(), // Allow both IPv4 and IPv6
  deletionReason: z.enum(["consent_declined", "client_request", "retention_expired"]).optional(),
  lawfulBasis: z.enum(["consent", "contract", "legitimate_interests", "legal_obligation"]).optional(),
  recordingPurpose: z.string().max(1000).optional(),
  consentWithdrawn: z.boolean().default(false),
  withdrawalReason: z.string().max(1000).optional(),
  withdrawnBy: z.string().min(1).optional(),
});

export const insertMeetingSessionSchema = createInsertSchema(meetingSessions).omit({
  id: true,
  startedAt: true,
}).extend({
  caseId: z.string().uuid(),
  recordingType: z.enum(["full_meeting", "telephone_call", "file_note", "court_hearing", "police_station"]).default("full_meeting"),
  sessionTitle: z.string().max(200).optional(),
  durationSeconds: z.number().int().min(0).max(43200).optional(),
  status: z.enum(["pending", "processing", "completed", "failed"]).default("pending"),
  notes: z.string().max(50000).optional(),
  createdBy: z.string().min(1),
});

export const insertTranscriptSchema = createInsertSchema(transcripts).omit({
  id: true,
  createdAt: true,
}).extend({
  caseId: z.string().uuid(),
  meetingSessionId: z.string().uuid().optional(),
  content: z.string().max(1000000),
});

export const insertActionItemSchema = createInsertSchema(actionItems).omit({
  id: true,
  createdAt: true,
}).extend({
  caseId: z.string().uuid(),
  transcriptId: z.string().uuid(),
  description: z.string().min(1).max(1000),
  assignee: z.string().optional(),
  dueDate: z.date().optional(),
  priority: z.enum(["high", "medium", "low"]).default("medium"),
  completed: z.boolean().default(false),
  sourceUtteranceIndex: z.number().int().optional()
});

export const insertPreMeetingBriefingSchema = createInsertSchema(preMeetingBriefings).omit({
  id: true,
  generatedAt: true,
}).extend({
  caseId: z.string().uuid(),
  content: z.string().max(100000),
  generatedBy: z.string().min(1),
  sourceMeetingCount: z.number().int().min(0).default(0),
  inputTokens: z.number().int().optional(),
  outputTokens: z.number().int().optional(),
  cost: z.string().optional(),
});

export const insertDocumentSchema = createInsertSchema(documents).omit({
  id: true,
  createdAt: true,
}).extend({
  caseId: z.string().uuid(),
  meetingSessionId: z.string().uuid().optional(),
  transcriptSnapshotId: z.string().uuid().optional(),
  type: z.enum(["attendance_note", "meeting_notes", "summary", "transcript", "client_care_letter", "client_letter"]),
  content: z.string().max(1000000), // 1MB max for documents
  version: z.number().int().min(1).default(1),
  versionType: z.enum([
    "system_generated",
    "further_produced",
    "fee_earner_amended",
    "fee_earner_approved",
    "supervisor_approved",
  ]),
  createdBy: z.string().uuid(),
  isActive: z.boolean().default(true),
  parentVersionId: z.string().uuid().optional(),
  verificationWarnings: z.array(verificationWarningSchema).optional(),
  isShortRecording: z.boolean().optional().default(false),
});

export const insertClientVersionTrackingSchema = createInsertSchema(clientVersionTracking).omit({
  id: true,
}).extend({
  documentId: z.string().uuid(),
  sentToClient: z.boolean().default(false),
  sentBy: z.string().uuid().optional(),
  sentMethod: z.enum(["email", "download", "portal"]).optional(),
  amendmentReason: z.string().max(1000).transform(sanitizeString).optional(),
  versionChangeWarned: z.boolean().default(false),
});

export const insertUserPreferencesSchema = createInsertSchema(userPreferences).omit({
  id: true,
}).extend({
  userId: z.string().min(1), // Replit Auth IDs are not UUIDs
  dismissedReviewBanner: z.boolean().default(false),
  completedOnboarding: z.boolean().default(false),
  completedIntegrationsOnboarding: z.boolean().default(false),
  sendRecordingConfirmationEmails: z.boolean().default(false),
});

export const insertAuditTrailSchema = createInsertSchema(auditTrail).omit({
  id: true,
  timestamp: true,
}).extend({
  eventType: z.string().min(1).max(100), // Flexible to allow all AuditEventType values from server/auditLog.ts
  userId: z.string().min(1), // Replit Auth IDs are not UUIDs
  caseId: z.string().uuid().optional(),
  documentId: z.string().uuid().optional(),
  transcriptId: z.string().uuid().optional(),
  audioRecordingId: z.string().uuid().optional(),
  ipAddress: z.string().max(50).optional(), // Allow both IPv4 and IPv6
  userAgent: z.string().max(500).optional(),
  metadata: z.record(z.any()).optional(),
  severity: z.enum(["info", "warning", "critical"]).default("info"),
});

export const insertDsarRequestSchema = createInsertSchema(dsarRequests).omit({
  id: true,
  receivedAt: true,
  acknowledgedAt: true,
  completedAt: true,
}).extend({
  requestType: z.enum(["access", "erasure", "restriction", "rectification", "portability", "objection"]),
  requesterName: z.string().min(1).max(200).transform(sanitizeString),
  requesterEmail: z.string().email().max(255),
  requesterPhone: z.string().max(50).optional(),
  requesterRelationship: z.enum(["data_subject", "legal_representative", "third_party_authorised"]),
  verificationMethod: z.enum(["id_check", "email_confirmation", "phone_verification"]).optional(),
  dueDate: z.date(),
  status: z.enum(["received", "acknowledged", "processing", "awaiting_verification", "completed", "rejected"]).default("received"),
  responseMethod: z.enum(["email", "post", "secure_download"]).optional(),
  notes: z.string().max(10000).optional(),
  createdBy: z.string().min(1),
});

export const insertSecurityIncidentSchema = createInsertSchema(securityIncidents).omit({
  id: true,
  reportedAt: true,
}).extend({
  incidentType: z.enum(["failed_access", "suspicious_activity", "privilege_concern", "confidentiality_breach", "data_breach"]),
  severity: z.enum(["low", "medium", "high", "critical"]).default("medium"),
  status: z.enum(["open", "investigating", "resolved", "escalated"]).default("open"),
  description: z.string().min(1).max(10000),
  ipAddress: z.string().ip().optional(),
  userAgent: z.string().max(500).optional(),
  investigationNotes: z.string().max(50000).optional(),
  resolution: z.string().max(10000).optional(),
});

export const insertFirmProfileSchema = createInsertSchema(firmProfile).omit({
  id: true,
  // Set by the server from the signed-in user's firm, never from the request body
  firmId: true,
  updatedAt: true,
  // Only POST /api/firm/compliance-code may set these (it checks the current code first)
  complianceCodeHash: true,
  complianceCodeSetAt: true,
  complianceCodeSetBy: true,
}).extend({
  firmName: z.string().min(1).max(200).transform(sanitizeString),
  // Relative proxy URLs (e.g. /api/firm-profile/logo/serve?key=...) or absolute https URLs
  logoUrl: z.union([
    z.literal(''),
    z.string().url().max(500),
    z.string().max(500).regex(/^\/api\/firm-profile\/logo\/serve\?key=/),
  ]).optional(),
  addressLine1: z.string().max(200).transform(sanitizeString).optional(),
  addressLine2: z.string().max(200).transform(sanitizeString).optional(),
  city: z.string().max(100).transform(sanitizeString).optional(),
  postcode: z.string().max(20).transform(sanitizeString).optional(),
  country: z.string().max(100).transform(sanitizeString).default("United Kingdom"),
  phone: z.string().max(50).transform(sanitizeString).optional(),
  email: z.string().email().max(255).transform(sanitizeString).optional().or(z.literal('')),
  website: z.string().url().max(500).optional(),
  sraNumber: z.string().max(50).transform(sanitizeString).optional(),
  digestEnabled: z.boolean().optional(),
  digestEmail: z.string().email().max(255).optional(),
  digestFrequency: z.enum(["weekly", "monthly"]).optional(),
  complianceBadgeEnabled: z.boolean().optional(),
  complianceBadgeSlug: z.string().max(100).regex(/^[a-z0-9-]+$/).optional(),
  paymentSafetyNotice: z.string().max(PAYMENT_SAFETY_NOTICE_MAX_LENGTH).optional().nullable(),
  updatedBy: z.string().min(1).optional(), // Replit Auth IDs are not UUIDs
});

export const insertCalendarIntegrationSchema = createInsertSchema(calendarIntegrations).omit({
  id: true,
  connectedAt: true,
  needsReconnectSince: true,
  needsReconnectReason: true,
  reconnectEmailSentAt: true,
}).extend({
  userId: z.string().min(1), // Replit Auth IDs are not UUIDs
  provider: z.enum(["google", "outlook"]),
  accessToken: z.string().min(1),
  refreshToken: z.string().optional(),
  calendarId: z.string().max(500).optional(),
  email: z.string().email().max(255).optional(),
});

export const insertCalendarEventSchema = createInsertSchema(calendarEvents).omit({
  id: true,
  syncedAt: true,
}).extend({
  caseId: z.string().uuid(),
  userId: z.string().min(1), // Replit Auth IDs are not UUIDs
  provider: z.enum(["google", "outlook"]),
  providerEventId: z.string().min(1).max(500),
  eventType: z.enum(["deadline", "hearing", "meeting"]).default("deadline"),
});

export const insertShareLinkSchema = createInsertSchema(shareLinks).omit({
  id: true,
  createdAt: true,
  accessCount: true,
  lastAccessedAt: true,
  smsVerified: true,
  smsVerifiedAt: true,
}).extend({
  caseId: z.string().uuid(),
  createdBy: z.string().min(1), // Replit Auth IDs are not UUIDs
  recipientEmail: z.string().email().max(255).transform(sanitizeString),
  recipientName: z.string().min(1).max(200).transform(sanitizeString),
  isExternal: z.boolean().default(true),
  organization: z.string().max(200).transform(sanitizeString).optional(),
  accessLevel: z.enum(["view", "download"]).default("view"),
  password: z.string().max(200).optional(),
  clientConsent: z.boolean().default(false),
  smsProtection: z.boolean().default(false),
  smsPhoneNumber: z.string().max(50).transform(sanitizeString).optional(),
  smsVerificationCode: z.string().max(10).optional(),
  smsCodeExpiresAt: z.date().optional(),
  sharedDocuments: z.array(z.enum(["attendance_note", "summary", "transcript", "client_letter", "client_care_letter"])).default(["client_letter"]),
  secureMessage: z.string().max(SECURE_MESSAGE_MAX_LENGTH).optional(),
});

export const insertRecallConnectionSchema = createInsertSchema(recallConnections).omit({
  id: true,
  connectedAt: true,
}).extend({
  userId: z.string().min(1), // Replit Auth IDs are not UUIDs
  status: z.enum(["active", "disconnected", "error"]).default("active"),
});

export const insertMeetingImportSchema = createInsertSchema(meetingImports).omit({
  id: true,
  createdAt: true,
}).extend({
  userId: z.string().min(1), // Replit Auth IDs are not UUIDs
  caseId: z.string().uuid().optional(),
  recallBotId: z.string().min(1).max(500),
  recallRecordingId: z.string().max(500).optional(),
  meetingPlatform: z.enum(["zoom", "teams", "meet", "webex"]),
  meetingUrl: z.string().url().max(1000).optional(),
  meetingTitle: z.string().max(500).transform(sanitizeString).optional(),
  durationSeconds: z.number().int().min(0).max(43200).optional(), // Max 12 hours
  status: z.enum(["live", "pending", "downloading", "transcribing", "completed", "failed"]).default("pending"),
  botStatus: z.string().max(100).optional(),
  consentConfirmed: z.boolean().default(false),
});

export const insertScheduledMeetingSchema = createInsertSchema(scheduledMeetings).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  reminder30mSentAt: true,
  reminder10mSentAt: true,
  clientReminder30mSentAt: true,
  clientReminder10mSentAt: true,
  clientReminderStartSentAt: true,
}).extend({
  userId: z.string().min(1),
  caseId: z.string().optional(),
  calendarEventId: z.string().min(1).max(500),
  calendarProvider: z.enum(["google", "outlook"]).default("google"),
  title: z.string().min(1).max(500).transform(sanitizeString),
  description: z.string().max(5000).transform(sanitizeString).optional(),
  meetingUrl: z.string().url().max(1000).optional(),
  meetingPlatform: z.enum(["zoom", "teams", "meet", "webex"]).optional(),
  clientEmail: z.string().email().max(255).transform(sanitizeString).optional(),
  clientName: z.string().max(200).transform(sanitizeString).optional(),
  autoRecordEnabled: z.boolean().default(false),
  consentStatus: z.enum(["pending", "sent", "approved", "declined", "expired"]).default("pending"),
  botStatus: z.enum(["waiting", "joining", "in_call", "done", "failed"]).optional(),
  status: z.enum(["scheduled", "cancelled", "rescheduled", "completed"]).default("scheduled"),
  replacedByMeetingId: z.string().optional(),
  cancellationReason: z.string().max(1000).optional(),
});

export const insertPreConsentEmailSchema = createInsertSchema(preConsentEmails).omit({
  id: true,
  createdAt: true,
  consentAcknowledged: true,
  consentAcknowledgedAt: true,
  consentAcknowledgedIp: true,
  consentResponseStatus: true,
  consentRespondedAt: true,
  rescheduleRequestNote: true,
}).extend({
  userId: z.string().min(1), // Replit Auth IDs are not UUIDs
  caseId: z.string().uuid().optional(),
  recipientEmail: z.string().email().max(255).transform(sanitizeString),
  recipientName: z.string().min(1).max(200).transform(sanitizeString),
  meetingPlatform: z.enum(["zoom", "teams", "meet", "webex"]).optional(),
  meetingUrl: z.string().url().max(1000).optional(),
  emailSubject: z.string().min(1).max(500).transform(sanitizeString),
  emailBody: z.string().min(1).max(10000),
  consentToken: z.string().min(1).max(100),
  emailStatus: z.enum(["pending", "sent", "failed", "bounced"]).default("pending"),
});

export const insertSharePointConnectionSchema = createInsertSchema(sharePointConnections).omit({
  id: true,
  connectedAt: true,
  updatedAt: true,
}).extend({
  userId: z.string().min(1), // Replit Auth IDs are not UUIDs
  provider: z.enum(["sharepoint", "onedrive"]),
  driveId: z.string().min(1).max(500),
  driveName: z.string().max(500).optional(),
  email: z.string().email().max(255).optional(),
  status: z.enum(["active", "disconnected", "error"]).default("active"),
  autoSyncEnabled: z.boolean().default(true),
});

export const insertClioConnectionSchema = createInsertSchema(clioConnections).omit({
  id: true,
  connectedAt: true,
  updatedAt: true,
}).extend({
  userId: z.string().min(1), // Replit Auth IDs are not UUIDs
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  tokenExpiresAt: z.date(),
  clioUserId: z.string().max(100).optional(),
  clioFirmId: z.string().max(100).optional(),
  clioFirmName: z.string().max(500).optional(),
  clioUserEmail: z.string().email().max(255).optional(),
  status: z.enum(["active", "expired", "disconnected", "error"]).default("active"),
  syncEnabled: z.boolean().default(true),
});

export const insertClioMatterLinkSchema = createInsertSchema(clioMatterLinks).omit({
  id: true,
  createdAt: true,
}).extend({
  userId: z.string().min(1), // Replit Auth IDs are not UUIDs
  caseId: z.string().uuid(),
  clioMatterId: z.string().min(1).max(100),
  clioMatterNumber: z.string().max(100).optional(),
  clioMatterDescription: z.string().max(5000).optional(),
  clioClientId: z.string().max(100).optional(),
  clioClientName: z.string().max(500).optional(),
  syncDirection: z.enum(["clio_to_legalnote", "legalnote_to_clio", "bidirectional"]).default("clio_to_legalnote"),
});

// Types
export type InsertUser = z.infer<typeof insertUserSchema>;
export type UpsertUser = z.infer<typeof upsertUserSchema>;
export type User = typeof users.$inferSelect;
export type AuthIdentity = typeof authIdentities.$inferSelect;
export type InsertAuthIdentity = typeof authIdentities.$inferInsert;

export type InsertClient = z.infer<typeof insertClientSchema>;
export type Client = typeof clients.$inferSelect;

export type InsertCase = {
  title: string;
  clientName: string;
  clientId?: string;
  matterKind?: MatterKind;
  matterReference?: string;
  status?: "pending" | "processing" | "review_required" | "completed";
  priority?: "urgent" | "deadline-soon" | "normal";
  sourceType: "audio" | "text" | "dictation";
  templateId?: string;
  parentCaseId?: string;
  riskLevel?: "low" | "medium" | "high";
  practiceArea?: PracticeArea;
  conflictCheckCompleted?: boolean;
  conflictCheckNote?: string;
  costsEstimate?: string;
  textNotes?: string;
  litigationHold?: boolean;
  litigationHoldReason?: string;
  assignedToUserId?: string;
  firmId?: string;
  reviewed?: boolean;
  archived?: boolean;
  deadline?: Date | null;
  syncToCalendar?: boolean;
  deadlineIsAllDay?: boolean;
  supervisorId?: string;
  supervisorName?: string;
};
export type Case = typeof cases.$inferSelect;

export type InsertQuickNote = z.infer<typeof insertQuickNoteSchema>;
export type QuickNote = typeof quickNotes.$inferSelect;

export type InsertAudioRecording = z.infer<typeof insertAudioRecordingSchema>;
export type AudioRecording = typeof audioRecordings.$inferSelect;

export type InsertConsentLog = z.infer<typeof insertConsentLogSchema>;
export type ConsentLog = typeof consentLogs.$inferSelect;

export type InsertMeetingSession = z.infer<typeof insertMeetingSessionSchema>;
export type MeetingSession = typeof meetingSessions.$inferSelect;

export type InsertTranscript = z.infer<typeof insertTranscriptSchema>;
export type Transcript = typeof transcripts.$inferSelect;

export type InsertActionItem = z.infer<typeof insertActionItemSchema>;
export type ActionItem = typeof actionItems.$inferSelect;

export type InsertPreMeetingBriefing = z.infer<typeof insertPreMeetingBriefingSchema>;
export type PreMeetingBriefing = typeof preMeetingBriefings.$inferSelect;

export type InsertDocument = z.infer<typeof insertDocumentSchema>;
export type Document = typeof documents.$inferSelect;

export type InsertClientVersionTracking = z.infer<typeof insertClientVersionTrackingSchema>;
export type ClientVersionTracking = typeof clientVersionTracking.$inferSelect;

export type InsertUserPreferences = z.infer<typeof insertUserPreferencesSchema>;
export type UserPreferences = typeof userPreferences.$inferSelect;

export type InsertAuditTrail = z.infer<typeof insertAuditTrailSchema>;
export type AuditTrail = typeof auditTrail.$inferSelect;

export type InsertDsarRequest = z.infer<typeof insertDsarRequestSchema>;
export type DsarRequest = typeof dsarRequests.$inferSelect;

export type InsertSecurityIncident = z.infer<typeof insertSecurityIncidentSchema>;
export type SecurityIncident = typeof securityIncidents.$inferSelect;

export type InsertFirmProfile = z.infer<typeof insertFirmProfileSchema>;
export type FirmProfile = typeof firmProfile.$inferSelect;

export type InsertCalendarIntegration = z.infer<typeof insertCalendarIntegrationSchema>;
export type CalendarIntegration = typeof calendarIntegrations.$inferSelect;

export type InsertCalendarEvent = z.infer<typeof insertCalendarEventSchema>;
export type CalendarEvent = typeof calendarEvents.$inferSelect;

export type InsertShareLink = z.infer<typeof insertShareLinkSchema>;
export type ShareLink = typeof shareLinks.$inferSelect;

export type InsertRecallConnection = z.infer<typeof insertRecallConnectionSchema>;
export type RecallConnection = typeof recallConnections.$inferSelect;

export type InsertMeetingImport = z.infer<typeof insertMeetingImportSchema>;
export type MeetingImport = typeof meetingImports.$inferSelect;

export type InsertPreConsentEmail = z.infer<typeof insertPreConsentEmailSchema>;
export type PreConsentEmail = typeof preConsentEmails.$inferSelect;

export type InsertScheduledMeeting = z.infer<typeof insertScheduledMeetingSchema>;
export type ScheduledMeeting = typeof scheduledMeetings.$inferSelect;

export type MeetingBookingProposal = typeof meetingBookingProposals.$inferSelect;
export type MeetingBookingSlot = typeof meetingBookingSlots.$inferSelect;

export type InsertClioConnection = z.infer<typeof insertClioConnectionSchema>;
export type ClioConnection = typeof clioConnections.$inferSelect;

export type InsertClioMatterLink = z.infer<typeof insertClioMatterLinkSchema>;
export type ClioMatterLink = typeof clioMatterLinks.$inferSelect;

export type InsertSharePointConnection = z.infer<typeof insertSharePointConnectionSchema>;
export type SharePointConnection = typeof sharePointConnections.$inferSelect;

// Recording Sessions - Server-side tracking for recovery across devices/browsers
export const recordingSessions = pgTable("recording_sessions", {
  id: varchar("id").primaryKey(), // Same as chunk session ID
  userId: varchar("user_id").notNull().references(() => users.id),
  caseId: varchar("case_id").references(() => cases.id), // Linked when case is created
  status: text("status").notNull().default("active"), // active, interrupted, recovered, completed, cancelled
  mimeType: text("mime_type").notNull(),
  chunksReceived: integer("chunks_received").notNull().default(0),
  totalBytes: integer("total_bytes").notNull().default(0),
  consentChunkNumber: integer("consent_chunk_number"), // Which chunk contains consent confirmation
  consentElapsedSeconds: integer("consent_elapsed_seconds"), // Time in recording when consent given
  startedAt: timestamp("started_at").notNull().defaultNow(),
  lastActivityAt: timestamp("last_activity_at").notNull().defaultNow(),
  interruptedAt: timestamp("interrupted_at"), // When session was detected as interrupted
  recoveredAt: timestamp("recovered_at"), // When user recovered the session
  completedAt: timestamp("completed_at"), // When recording was finalized successfully
});

export const insertRecordingSessionSchema = createInsertSchema(recordingSessions).omit({
  startedAt: true,
  lastActivityAt: true,
});

export type InsertRecordingSession = z.infer<typeof insertRecordingSessionSchema>;
export type RecordingSession = typeof recordingSessions.$inferSelect;

// Search History for quick re-access to recent searches
export const searchHistory = pgTable("search_history", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  query: text("query").notNull(),
  filters: jsonb("filters").default({}), // { dateRange, status, documentType }
  resultCount: integer("result_count").notNull().default(0),
  searchedAt: timestamp("searched_at").notNull().defaultNow(),
});

export const insertSearchHistorySchema = createInsertSchema(searchHistory).omit({
  id: true,
  searchedAt: true,
});

export type InsertSearchHistory = z.infer<typeof insertSearchHistorySchema>;
export type SearchHistory = typeof searchHistory.$inferSelect;

// Early Access Waitlist - Pre-launch interest capture
export const waitlist = pgTable("waitlist", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  email: varchar("email").notNull().unique(),
  firstName: varchar("first_name"),
  lastName: varchar("last_name"),
  firmName: varchar("firm_name"),
  firmSize: varchar("firm_size"), // solo, 2-5, 6-10, 10+
  role: varchar("role"), // solicitor, partner, it_admin, other
  source: varchar("source").notNull().default("landing_page"), // landing_page, linkedin, referral, etc.
  status: varchar("status").notNull().default("pending"), // pending, invited, active, declined
  gdprConsent: boolean("gdpr_consent").notNull().default(false),
  marketingConsent: boolean("marketing_consent").notNull().default(false),
  notes: text("notes"), // Admin notes
  invitedAt: timestamp("invited_at"),
  invitedBy: varchar("invited_by").references(() => users.id),
  signupAt: timestamp("signup_at").notNull().defaultNow(),
  ipAddress: varchar("ip_address"),
  referralCode: varchar("referral_code"),
});

export const insertWaitlistSchema = createInsertSchema(waitlist).omit({
  id: true,
  signupAt: true,
  invitedAt: true,
  invitedBy: true,
});

export type InsertWaitlist = z.infer<typeof insertWaitlistSchema>;
export type Waitlist = typeof waitlist.$inferSelect;

// LinkedIn Post Performance Tracking
export const linkedinPostPerformance = pgTable("linkedin_post_performance", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  postNumber: integer("post_number").notNull(),
  postedAt: timestamp("posted_at"),
  interactions60m: integer("interactions_60m"),
  interactions24h: integer("interactions_24h"),
  impressions3d: integer("impressions_3d"),
  interactions3d: integer("interactions_3d"),
  comments3d: integer("comments_3d"),
  interactions7d: integer("interactions_7d"),
  impressions: integer("impressions"),
  membersReached: integer("members_reached"),
  profileViewers: integer("profile_viewers"),
  followersGained: integer("followers_gained"),
  reactions: integer("reactions"),
  comments: integer("comments"),
  reposts: integer("reposts"),
  saves: integer("saves"),
  sends: integer("sends"),
  impressions60m: integer("impressions_60m"),
  membersReached60m: integer("members_reached_60m"),
  profileViewers60m: integer("profile_viewers_60m"),
  followersGained60m: integer("followers_gained_60m"),
  reactions60m: integer("reactions_60m"),
  comments60m: integer("comments_60m"),
  reposts60m: integer("reposts_60m"),
  saves60m: integer("saves_60m"),
  sends60m: integer("sends_60m"),
  impressions24h: integer("impressions_24h"),
  membersReached24h: integer("members_reached_24h"),
  profileViewers24h: integer("profile_viewers_24h"),
  followersGained24h: integer("followers_gained_24h"),
  reactions24h: integer("reactions_24h"),
  comments24h: integer("comments_24h"),
  reposts24h: integer("reposts_24h"),
  saves24h: integer("saves_24h"),
  sends24h: integer("sends_24h"),
  impressions7d: integer("impressions_7d"),
  membersReached7d: integer("members_reached_7d"),
  profileViewers7d: integer("profile_viewers_7d"),
  followersGained7d: integer("followers_gained_7d"),
  reactions7d: integer("reactions_7d"),
  comments7d: integer("comments_7d"),
  reposts7d: integer("reposts_7d"),
  saves7d: integer("saves_7d"),
  sends7d: integer("sends_7d"),
  notes: text("notes"),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertLinkedinPostPerformanceSchema = createInsertSchema(linkedinPostPerformance).omit({
  id: true,
  updatedAt: true,
});

export type InsertLinkedinPostPerformance = z.infer<typeof insertLinkedinPostPerformanceSchema>;
export type LinkedinPostPerformance = typeof linkedinPostPerformance.$inferSelect;

export const linkedinConnectionMilestones = pgTable("linkedin_connection_milestones", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  date: timestamp("date").notNull(),
  connectionCount: integer("connection_count").notNull(),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertLinkedinConnectionMilestoneSchema = createInsertSchema(linkedinConnectionMilestones).omit({
  id: true,
  createdAt: true,
});

export type InsertLinkedinConnectionMilestone = z.infer<typeof insertLinkedinConnectionMilestoneSchema>;
export type LinkedinConnectionMilestone = typeof linkedinConnectionMilestones.$inferSelect;

export const linkedinInboundLeads = pgTable("linkedin_inbound_leads", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: varchar("name").notNull(),
  company: varchar("company"),
  linkedinUrl: varchar("linkedin_url"),
  triggerPostNumber: integer("trigger_post_number"),
  leadType: varchar("lead_type"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertLinkedinInboundLeadSchema = createInsertSchema(linkedinInboundLeads).omit({
  id: true,
  createdAt: true,
});

export type InsertLinkedinInboundLead = z.infer<typeof insertLinkedinInboundLeadSchema>;
export type LinkedinInboundLead = typeof linkedinInboundLeads.$inferSelect;

export const linkedinHookVariants = pgTable("linkedin_hook_variants", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  postNumber: integer("post_number").notNull(),
  variant: text("variant").notNull(),
  used: boolean("used").default(false),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertLinkedinHookVariantSchema = createInsertSchema(linkedinHookVariants).omit({
  id: true,
  createdAt: true,
});

export type InsertLinkedinHookVariant = z.infer<typeof insertLinkedinHookVariantSchema>;
export type LinkedinHookVariant = typeof linkedinHookVariants.$inferSelect;

export const linkedinPostChatMessages = pgTable("linkedin_post_chat_messages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  postNumber: integer("post_number").notNull(),
  role: varchar("role", { length: 20 }).notNull(),
  content: text("content").notNull(),
  parsedType: varchar("parsed_type", { length: 20 }),
  parsedContent: text("parsed_content"),
  parsedExplanation: text("parsed_explanation"),
  parsedResponse: text("parsed_response"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertLinkedinPostChatMessageSchema = createInsertSchema(linkedinPostChatMessages).omit({
  id: true,
  createdAt: true,
});

export type InsertLinkedinPostChatMessage = z.infer<typeof insertLinkedinPostChatMessageSchema>;
export type LinkedinPostChatMessage = typeof linkedinPostChatMessages.$inferSelect;

export const documentComments = pgTable("document_comments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  documentId: varchar("document_id").notNull().references(() => documents.id),
  userId: varchar("user_id").notNull().references(() => users.id),
  selectedText: text("selected_text").notNull(),
  commentText: text("comment_text").notNull(),
  resolved: boolean("resolved").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertDocumentCommentSchema = createInsertSchema(documentComments).omit({
  id: true,
  createdAt: true,
}).extend({
  documentId: z.string().uuid(),
  userId: z.string().min(1),
  selectedText: z.string().min(1).max(10000),
  commentText: z.string().min(1).max(10000),
  resolved: z.boolean().default(false),
});

export type InsertDocumentComment = z.infer<typeof insertDocumentCommentSchema>;
export type DocumentComment = typeof documentComments.$inferSelect;

export const amlMonitoringNotes = pgTable("aml_monitoring_notes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  caseId: varchar("case_id").notNull().references(() => cases.id),
  userId: varchar("user_id").notNull().references(() => users.id),
  recordType: text("record_type").notNull(), // inception, monitoring, completion
  riskLevel: text("risk_level"), // low, medium, high
  sourceOfFundsStatus: text("source_of_funds_status"),
  eddDecision: text("edd_decision"),
  eddReasoning: text("edd_reasoning"),
  notes: text("notes").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertAmlMonitoringNoteSchema = createInsertSchema(amlMonitoringNotes).omit({
  id: true,
  createdAt: true,
}).extend({
  caseId: z.string().uuid(),
  userId: z.string().min(1),
  recordType: z.enum(["inception", "monitoring", "completion"]),
  riskLevel: z.enum(["low", "medium", "high"]).optional(),
  sourceOfFundsStatus: z.string().max(2000).optional(),
  eddDecision: z.string().max(500).optional(),
  eddReasoning: z.string().max(5000).optional(),
  notes: z.string().min(1).max(50000),
});

export type InsertAmlMonitoringNote = z.infer<typeof insertAmlMonitoringNoteSchema>;
export type AmlMonitoringNote = typeof amlMonitoringNotes.$inferSelect;

export const amlDecisionRecords = pgTable("aml_decision_records", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  caseId: varchar("case_id").notNull().references(() => cases.id),
  userId: varchar("user_id").notNull().references(() => users.id),
  concernDescription: text("concern_description").notNull(),
  decision: text("decision").notNull(), // proceed, decline_to_act, sar_considered
  decisionReasoning: text("decision_reasoning").notNull(),
  signatureHash: text("signature_hash"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertAmlDecisionRecordSchema = createInsertSchema(amlDecisionRecords).omit({
  id: true,
  createdAt: true,
}).extend({
  caseId: z.string().uuid(),
  userId: z.string().min(1),
  concernDescription: z.string().min(1).max(10000),
  decision: z.enum(["proceed", "decline_to_act", "sar_considered"]),
  decisionReasoning: z.string().min(1).max(50000),
  signatureHash: z.string().optional(),
});

export type InsertAmlDecisionRecord = z.infer<typeof insertAmlDecisionRecordSchema>;
export type AmlDecisionRecord = typeof amlDecisionRecords.$inferSelect;

export const externalDocumentRefs = pgTable("external_document_refs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  caseId: varchar("case_id").notNull().references(() => cases.id),
  createdBy: varchar("created_by").notNull().references(() => users.id),
  description: text("description").notNull(),
  documentType: text("document_type").notNull(),
  documentDate: timestamp("document_date"),
  providedBy: text("provided_by").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertExternalDocumentRefSchema = createInsertSchema(externalDocumentRefs).omit({
  id: true,
  createdAt: true,
  createdBy: true,
}).extend({
  caseId: z.string().uuid(),
  description: z.string().min(1).max(2000),
  documentType: z.string().min(1).max(200),
  documentDate: z.coerce.date().optional(),
  providedBy: z.string().min(1).max(200),
});

export type InsertExternalDocumentRef = z.infer<typeof insertExternalDocumentRefSchema>;
export type ExternalDocumentRef = typeof externalDocumentRefs.$inferSelect;

export const timeEntries = pgTable("time_entries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  meetingSessionId: varchar("meeting_session_id").references(() => meetingSessions.id),
  caseId: varchar("case_id").notNull().references(() => cases.id),
  userId: varchar("user_id").notNull().references(() => users.id),
  durationMinutes: integer("duration_minutes").notNull(),
  description: text("description").notNull(),
  hourlyRate: text("hourly_rate").notNull(),
  status: text("status").notNull().default("draft"),
  clioTimeEntryId: text("clio_time_entry_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertTimeEntrySchema = createInsertSchema(timeEntries).omit({
  id: true,
  createdAt: true,
}).extend({
  caseId: z.string().min(1),
  userId: z.string().min(1),
  durationMinutes: z.number().int().min(1),
  description: z.string().min(1).max(5000),
  hourlyRate: z.string().regex(/^\d+(\.\d{1,2})?$/, "Must be a valid decimal number"),
  status: z.enum(["draft", "confirmed"]).default("draft"),
  meetingSessionId: z.string().optional(),
  clioTimeEntryId: z.string().optional(),
});

export type InsertTimeEntry = z.infer<typeof insertTimeEntrySchema>;
export type TimeEntry = typeof timeEntries.$inferSelect;

export const undertakings = pgTable("undertakings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  caseId: varchar("case_id").notNull().references(() => cases.id),
  meetingSessionId: varchar("meeting_session_id").references(() => meetingSessions.id),
  wording: text("wording").notNull(),
  speaker: text("speaker"),
  sourceQuote: text("source_quote"),
  deadline: timestamp("deadline"),
  status: text("status").notNull().default("outstanding"),
  confirmedBy: varchar("confirmed_by").references(() => users.id),
  confirmedAt: timestamp("confirmed_at"),
  dischargedAt: timestamp("discharged_at"),
  dischargedBy: varchar("discharged_by").references(() => users.id),
  dischargeNote: text("discharge_note"),
  dateGiven: timestamp("date_given").notNull().defaultNow(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertUndertakingSchema = createInsertSchema(undertakings).omit({
  id: true,
  createdAt: true,
}).extend({
  caseId: z.string().uuid(),
  meetingSessionId: z.string().uuid().optional().nullable(),
  wording: z.string().min(1).max(10000),
  speaker: z.string().max(500).optional(),
  sourceQuote: z.string().max(10000).optional(),
  deadline: z.coerce.date().optional(),
  status: z.enum(["outstanding", "discharged", "varied"]).default("outstanding"),
  confirmedBy: z.string().optional(),
  confirmedAt: z.coerce.date().optional(),
  dischargedAt: z.coerce.date().optional(),
  dischargedBy: z.string().optional(),
  dischargeNote: z.string().max(5000).optional(),
  dateGiven: z.coerce.date().optional(),
});

export type InsertUndertaking = z.infer<typeof insertUndertakingSchema>;
export type Undertaking = typeof undertakings.$inferSelect;

// Firm invitations — sent by a firm admin to invite new members
export const firmInvitations = pgTable("firm_invitations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  firmId: varchar("firm_id").notNull().references(() => firms.id),
  invitingUserId: varchar("inviting_user_id").notNull().references(() => users.id),
  email: text("email").notNull(),
  suggestedRole: text("suggested_role"), // One of PRIMARY_ROLES
  suggestedCustomRoleLabel: text("suggested_custom_role_label"),
  token: text("token").notNull().unique(),
  authProvider: text("auth_provider").notNull().default("google"), // google | microsoft
  status: text("status").notNull().default("pending"), // pending, accepted, declined, cancelled, expired
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  acceptedAt: timestamp("accepted_at"),
  acceptedByUserId: varchar("accepted_by_user_id").references(() => users.id),
});

export const insertFirmInvitationSchema = createInsertSchema(firmInvitations).omit({
  id: true,
  createdAt: true,
  acceptedAt: true,
  acceptedByUserId: true,
}).extend({
  firmId: z.string().uuid(),
  invitingUserId: z.string().min(1),
  email: z.string().email().max(255),
  suggestedRole: z.enum(PRIMARY_ROLES).optional(),
  suggestedCustomRoleLabel: z.string().max(200).optional(),
  token: z.string().min(1),
  authProvider: z.enum(["google", "microsoft"]).default("google"),
  status: z.enum(["pending", "accepted", "declined", "cancelled", "expired"]).default("pending"),
  expiresAt: z.date(),
});

export type InsertFirmInvitation = z.infer<typeof insertFirmInvitationSchema>;
export type FirmInvitation = typeof firmInvitations.$inferSelect;

// Role change log — audit trail for role and designation changes
export const roleChangeLogs = pgTable("role_change_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  firmId: varchar("firm_id").notNull().references(() => firms.id),
  changedByUserId: varchar("changed_by_user_id").notNull().references(() => users.id),
  previousRole: text("previous_role"),
  newRole: text("new_role"),
  previousDesignations: text("previous_designations").array().notNull().default(sql`ARRAY[]::text[]`),
  newDesignations: text("new_designations").array().notNull().default(sql`ARRAY[]::text[]`),
  previousCustomRoleLabel: text("previous_custom_role_label"),
  newCustomRoleLabel: text("new_custom_role_label"),
  reason: text("reason"),
  changedAt: timestamp("changed_at").notNull().defaultNow(),
});

export const insertRoleChangeLogSchema = createInsertSchema(roleChangeLogs).omit({
  id: true,
  changedAt: true,
}).extend({
  userId: z.string().min(1),
  firmId: z.string().uuid(),
  changedByUserId: z.string().min(1),
  previousRole: z.string().optional(),
  newRole: z.string().optional(),
  previousDesignations: z.array(z.string()).default([]),
  newDesignations: z.array(z.string()).default([]),
  reason: z.string().max(2000).optional(),
});

export type InsertRoleChangeLog = z.infer<typeof insertRoleChangeLogSchema>;
export type RoleChangeLog = typeof roleChangeLogs.$inferSelect;

// Firms insert schema
export const insertFirmSchema = createInsertSchema(firms).omit({
  id: true,
  createdAt: true,
}).extend({
  name: z.string().min(1).max(300),
  sraNumber: z.string().max(50).optional(),
  addressLine1: z.string().max(200).optional(),
  addressLine2: z.string().max(200).optional(),
  city: z.string().max(100).optional(),
  postcode: z.string().max(20).optional(),
  country: z.string().max(100).default("United Kingdom"),
  phone: z.string().max(50).optional(),
  email: z.string().email().max(255).optional(),
  website: z.string().url().max(500).optional(),
  logoUrl: z.string().url().max(500).optional(),
  seatLimit: z.number().int().min(1).max(500).optional().nullable(),
  isEvaluation: z.boolean().optional(),
  provisionedLeadEmail: z.string().email().max(255).optional().nullable(),
  provisionedLeadUserId: z.string().optional().nullable(),
  provisionedByUserId: z.string().optional().nullable(),
  provisionedAt: z.date().optional().nullable(),
  evaluationStartsAt: z.date().optional().nullable(),
  evaluationEndsAt: z.date().optional().nullable(),
  stripeCustomerId: z.string().optional().nullable(),
  stripeSubscriptionId: z.string().optional().nullable(),
  subscriptionStatus: z.string().optional().nullable(),
  subscriptionPlan: z.string().optional().nullable(),
  subscriptionSeatQuantity: z.number().int().min(1).max(500).optional().nullable(),
  convertedAt: z.date().optional().nullable(),
});

export type InsertFirm = z.infer<typeof insertFirmSchema>;
export type Firm = typeof firms.$inferSelect;

// Conflict of Interest checks (per-matter, standalone record)
export const conflictChecks = pgTable("conflict_checks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  caseId: varchar("case_id").notNull().references(() => cases.id),
  performedBy: varchar("performed_by").notNull().references(() => users.id),
  datePerformed: timestamp("date_performed").notNull().defaultNow(),
  outcome: text("outcome").notNull(), // no_conflict | conflict_managed
  notes: text("notes"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertConflictCheckSchema = createInsertSchema(conflictChecks).omit({
  id: true,
  createdAt: true,
  datePerformed: true,
}).extend({
  caseId: z.string().uuid(),
  performedBy: z.string().min(1),
  outcome: z.enum(["no_conflict", "conflict_managed"]),
  notes: z.string().max(5000).optional(),
});

export type InsertConflictCheck = z.infer<typeof insertConflictCheckSchema>;
export type ConflictCheck = typeof conflictChecks.$inferSelect;

// Supervision sign-offs - immutable records of supervisor oversight on each matter
export const supervisionSignoffs = pgTable("supervision_signoffs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  caseId: varchar("case_id").notNull().references(() => cases.id),
  supervisorUserId: varchar("supervisor_user_id").notNull().references(() => users.id),
  supervisorName: text("supervisor_name").notNull(),
  supervisorRole: text("supervisor_role").notNull(),
  signoffDate: timestamp("signoff_date").notNull(),
  reviewNotes: text("review_notes").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertSupervisionSignoffSchema = createInsertSchema(supervisionSignoffs).omit({
  id: true,
  createdAt: true,
}).extend({
  caseId: z.string().uuid(),
  supervisorUserId: z.string().min(1),
  supervisorName: z.string().min(1).max(200),
  supervisorRole: z.string().min(1).max(100),
  signoffDate: z.coerce.date(),
  reviewNotes: z.string().min(1).max(10000),
});

export type InsertSupervisionSignoff = z.infer<typeof insertSupervisionSignoffSchema>;
export type SupervisionSignoff = typeof supervisionSignoffs.$inferSelect;

export const demoLeads = pgTable("demo_leads", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  firstName: text("first_name"),
  lastName: text("last_name"),
  firmName: text("firm_name"),
  practiceArea: text("practice_area"),
  practiceAreaLabel: text("practice_area_label"),
  firmSize: text("firm_size"),
  region: text("region"),
  sraNumber: text("sra_number"),
  billingRate: integer("billing_rate"),
  demoUrl: text("demo_url"),
  email: text("email"),
  mobile: text("mobile"),
  name: text("name"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertDemoLeadSchema = createInsertSchema(demoLeads).omit({ id: true, createdAt: true });
export type InsertDemoLead = z.infer<typeof insertDemoLeadSchema>;
export type DemoLead = typeof demoLeads.$inferSelect;

/** Tracks DocuSign DPA signing envelopes started from the public /dpa page */
export const dpaSigningEnvelopes = pgTable("dpa_signing_envelopes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  envelopeId: text("envelope_id").notNull(),
  email: text("email").notNull(),
  firmName: text("firm_name").notNull(),
  signerName: text("signer_name").notNull(),
  signerTitle: text("signer_title"),
  companyNumber: text("company_number"),
  address: text("address"),
  sraNumber: text("sra_number"),
  ref: text("ref"),
  status: text("status").notNull().default("sent"),
  clientUserId: text("client_user_id").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertDpaSigningEnvelopeSchema = createInsertSchema(dpaSigningEnvelopes).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertDpaSigningEnvelope = z.infer<typeof insertDpaSigningEnvelopeSchema>;
export type DpaSigningEnvelope = typeof dpaSigningEnvelopes.$inferSelect;

/**
 * Content-addressed retention of accepted legal master text.
 * PK is SHA-256 of exact bytes; ON CONFLICT DO NOTHING at insert.
 * Immutable — never update or delete once written (clause 18.4 / 12.4 retrieval).
 */
export const legalDocumentSnapshots = pgTable("legal_document_snapshots", {
  contentHash: text("content_hash").primaryKey(),
  documentSlug: text("document_slug").notNull(), // dpa | evaluation | subscription
  text: text("text").notNull(),
  byteLength: integer("byte_length").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export type LegalDocumentSnapshot = typeof legalDocumentSnapshots.$inferSelect;

/**
 * Click-to-accept records for DPA + Governed Evaluation Agreement.
 * Sole evidence of each agreement (DPA 18.4 / Evaluation 12.4).
 */
export const legalAgreementAcceptances = pgTable("legal_agreement_acceptances", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  status: text("status").notNull().default("pending_email"), // pending_email | accepted | expired | superseded
  confirmationToken: text("confirmation_token").notNull().unique(),
  confirmationExpiresAt: timestamp("confirmation_expires_at").notNull(),
  confirmedAt: timestamp("confirmed_at"),
  acceptedAt: timestamp("accepted_at"),
  firmName: text("firm_name").notNull(),
  signerName: text("signer_name").notNull(),
  signerTitle: text("signer_title").notNull(),
  email: text("email").notNull(),
  sraNumber: text("sra_number"),
  ref: text("ref"),
  evaluationPeriodDays: integer("evaluation_period_days").notNull(),
  feeEarnerCount: integer("fee_earner_count").notNull(),
  identityMethod: text("identity_method").notNull().default("email_confirmed"),
  requestIpAddress: text("request_ip_address"),
  requestUserAgent: text("request_user_agent"),
  confirmIpAddress: text("confirm_ip_address"),
  confirmUserAgent: text("confirm_user_agent"),
  acceptedByUserId: varchar("accepted_by_user_id").references(() => users.id),
  affirmativeAssent: boolean("affirmative_assent").notNull().default(false),
  dpaAccepted: boolean("dpa_accepted").notNull().default(false),
  evaluationAccepted: boolean("evaluation_accepted").notNull().default(false),
  dpaContentHash: text("dpa_content_hash"),
  evaluationContentHash: text("evaluation_content_hash"),
  acceptancePayloadHash: text("acceptance_payload_hash"),
  acceptanceContentSignature: text("acceptance_content_signature"),
  /** Opaque token for verify/certificate access without a user account. */
  verifyToken: text("verify_token").unique(),
  auditTrailEntryId: varchar("audit_trail_entry_id"),
  /**
   * evaluation: DPA + Governed Evaluation Agreement (email-confirmed).
   * subscription: DPA + Subscription Agreement, accepted in-app by a Google/Microsoft-verified user.
   * For subscription rows the evaluation* columns hold the Subscription Agreement (the commercial
   * agreement the DPA relies on), so sealing and verification work unchanged.
   */
  agreementKind: text("agreement_kind").notNull().default("evaluation"),
  firmId: varchar("firm_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertLegalAgreementAcceptanceSchema = createInsertSchema(legalAgreementAcceptances).omit({
  id: true,
  createdAt: true,
  confirmedAt: true,
  acceptedAt: true,
  affirmativeAssent: true,
  dpaAccepted: true,
  evaluationAccepted: true,
  dpaContentHash: true,
  evaluationContentHash: true,
  acceptancePayloadHash: true,
  acceptanceContentSignature: true,
  verifyToken: true,
  auditTrailEntryId: true,
  acceptedByUserId: true,
}).extend({
  firmName: z.string().min(1).max(300),
  signerName: z.string().min(1).max(200),
  signerTitle: z.string().min(1).max(200),
  email: z.string().email().max(255),
  sraNumber: z.string().max(50).optional().nullable(),
  ref: z.string().max(100).optional().nullable(),
  evaluationPeriodDays: z.number().int().min(1).max(3650),
  feeEarnerCount: z.number().int().min(1).max(100000),
  identityMethod: z.enum(["email_confirmed"]).default("email_confirmed"),
  status: z.enum(["pending_email", "accepted", "expired", "superseded"]).default("pending_email"),
  confirmationToken: z.string().min(1),
  confirmationExpiresAt: z.date(),
});

export type InsertLegalAgreementAcceptance = z.infer<typeof insertLegalAgreementAcceptanceSchema>;
export type LegalAgreementAcceptance = typeof legalAgreementAcceptances.$inferSelect;

/**
 * Post-acceptance evaluation configuration questionnaire.
 * Tokenised link emailed after DPA + Evaluation Agreement are sealed.
 */
export const evaluationOnboardingSetups = pgTable("evaluation_onboarding_setups", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  acceptanceId: varchar("acceptance_id")
    .notNull()
    .references(() => legalAgreementAcceptances.id),
  setupToken: text("setup_token").notNull().unique(),
  status: text("status").notNull().default("pending"), // pending | submitted | expired
  expiresAt: timestamp("expires_at").notNull(),
  /** Snapshot of acceptance context for the form. */
  firmName: text("firm_name").notNull(),
  signerName: text("signer_name").notNull(),
  signerEmail: text("signer_email").notNull(),
  feeEarnerCount: integer("fee_earner_count").notNull(),
  evaluationPeriodDays: integer("evaluation_period_days").notNull(),
  sraNumberFromAcceptance: text("sra_number_from_acceptance"),
  /** Submitted answers (null until submitted). */
  onboardingOwnerName: text("onboarding_owner_name"),
  onboardingOwnerEmail: text("onboarding_owner_email"),
  onboardingOwnerPhone: text("onboarding_owner_phone"),
  operationalSameAsOwner: boolean("operational_same_as_owner"),
  operationalContactName: text("operational_contact_name"),
  operationalContactEmail: text("operational_contact_email"),
  dpContactName: text("dp_contact_name"),
  dpContactEmail: text("dp_contact_email"),
  dpContactRole: text("dp_contact_role"),
  firmLegalName: text("firm_legal_name"),
  companiesHouseNumber: text("companies_house_number"),
  sraNumber: text("sra_number"),
  /** [{ name, email }] — up to feeEarnerCount */
  feeEarners: jsonb("fee_earners").$type<Array<{ name: string; email: string }>>(),
  primaryAdminName: text("primary_admin_name"),
  primaryAdminEmail: text("primary_admin_email"),
  preferredGoLive: text("preferred_go_live"),
  authGoogle: boolean("auth_google"),
  authMicrosoft: boolean("auth_microsoft"),
  practiceAreas: text("practice_areas"),
  meetingTypes: jsonb("meeting_types").$type<string[]>(),
  letterheadPhone: text("letterhead_phone"),
  letterheadEmail: text("letterhead_email"),
  letterheadAddress: text("letterhead_address"),
  firstUseAttendeeName: text("first_use_attendee_name"),
  firstUseCalendarPreference: text("first_use_calendar_preference"),
  internalChecksConfirmed: boolean("internal_checks_confirmed"),
  submittedAt: timestamp("submitted_at"),
  submitIpAddress: text("submit_ip_address"),
  submitUserAgent: text("submit_user_agent"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export type EvaluationOnboardingSetup = typeof evaluationOnboardingSetups.$inferSelect;

export const evaluationOnboardingSubmitSchema = z.object({
  onboardingOwnerName: z.string().min(1).max(200).transform((s) => s.trim()),
  onboardingOwnerEmail: z.string().email().max(255).transform((s) => s.trim().toLowerCase()),
  onboardingOwnerPhone: z.string().min(1).max(50).transform((s) => s.trim()),
  operationalSameAsOwner: z.boolean(),
  operationalContactName: z.string().max(200).optional().transform((s) => s?.trim() || undefined),
  operationalContactEmail: z
    .string()
    .email()
    .max(255)
    .optional()
    .or(z.literal(""))
    .transform((s) => (s && s.length > 0 ? s.trim().toLowerCase() : undefined)),
  dpContactName: z.string().min(1).max(200).transform((s) => s.trim()),
  dpContactEmail: z.string().email().max(255).transform((s) => s.trim().toLowerCase()),
  dpContactRole: z.string().min(1).max(100).transform((s) => s.trim()),
  firmLegalName: z.string().min(1).max(300).transform((s) => s.trim()),
  companiesHouseNumber: z.string().min(1).max(20).transform((s) => s.trim()),
  sraNumber: z.string().min(1).max(50).transform((s) => s.trim()),
  feeEarners: z
    .array(
      z.object({
        name: z.string().min(1).max(200).transform((s) => s.trim()),
        email: z.string().email().max(255).transform((s) => s.trim().toLowerCase()),
      }),
    )
    .min(1)
    .max(100),
  primaryAdminName: z.string().min(1).max(200).transform((s) => s.trim()),
  primaryAdminEmail: z.string().email().max(255).transform((s) => s.trim().toLowerCase()),
  preferredGoLive: z.string().min(1).max(500).transform((s) => s.trim()),
  authGoogle: z.boolean(),
  authMicrosoft: z.boolean(),
  practiceAreas: z.string().max(500).optional().transform((s) => s?.trim() || undefined),
  meetingTypes: z.array(z.string().max(50)).max(10).default([]),
  letterheadPhone: z.string().max(50).optional().transform((s) => s?.trim() || undefined),
  letterheadEmail: z
    .string()
    .email()
    .max(255)
    .optional()
    .or(z.literal(""))
    .transform((s) => (s && s.length > 0 ? s.trim().toLowerCase() : undefined)),
  letterheadAddress: z.string().max(500).optional().transform((s) => s?.trim() || undefined),
  firstUseAttendeeName: z.string().max(200).optional().transform((s) => s?.trim() || undefined),
  firstUseCalendarPreference: z.string().max(200).optional().transform((s) => s?.trim() || undefined),
  internalChecksConfirmed: z.literal(true),
}).superRefine((data, ctx) => {
  if (!data.authGoogle && !data.authMicrosoft) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Select at least one sign-in method (Google or Microsoft).",
      path: ["authGoogle"],
    });
  }
  if (!data.operationalSameAsOwner) {
    if (!data.operationalContactName) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Required",
        path: ["operationalContactName"],
      });
    }
    if (!data.operationalContactEmail) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Required",
        path: ["operationalContactEmail"],
      });
    }
  }
});

export type EvaluationOnboardingSubmit = z.infer<typeof evaluationOnboardingSubmitSchema>;

/** Body for POST /api/dpa/request (Key Terms from signed link — not free-form). */
export const dpaRequestSchema = z.object({
  firmName: z.string().min(1).max(300).transform((s) => s.trim()),
  signerName: z.string().min(1).max(200).transform((s) => s.trim()),
  signerTitle: z.string().min(1).max(200).transform((s) => s.trim()),
  email: z.string().email().max(255).transform((s) => s.trim().toLowerCase()),
  sraNumber: z
    .string()
    .max(50)
    .optional()
    .transform((s) => (s?.trim() ? s.trim() : undefined)),
  ref: z
    .string()
    .max(100)
    .optional()
    .transform((s) => (s?.trim() ? s.trim() : undefined)),
  evaluationPeriodDays: z.coerce.number().int().min(1).max(3650),
  feeEarnerCount: z.coerce.number().int().min(1).max(100000),
  /** Unix seconds — mandatory expiry on every minted link. */
  ktExp: z.coerce.number().int().positive(),
  /** HMAC-SHA256(AUDIT_SIGNING_KEY, `${days}|${count}|${ktExp}`) */
  keyTermsSig: z.string().min(1).max(128),
});
export type DpaRequest = z.infer<typeof dpaRequestSchema>;

export const dpaConfirmBodySchema = z.object({
  dpaAccepted: z.literal(true),
  evaluationAccepted: z.literal(true),
});
export type DpaConfirmBody = z.infer<typeof dpaConfirmBodySchema>;

/**
 * Privacy-safe product insights (Moment A/B feedback).
 * Never store case titles, client names, note text, or transcripts here.
 * caseId is opaque dedupe only.
 */
export const productInsights = pgTable("product_insights", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  firmId: varchar("firm_id").references(() => firms.id),
  caseId: varchar("case_id").references(() => cases.id),
  eventType: text("event_type").notNull(), // adopt_feedback | value_pulse_shown
  accuracy: text("accuracy"), // accurate | mostly | needs_work
  speed: text("speed"), // fast | fine | slow
  comment: text("comment"),
  meetingDurationSeconds: integer("meeting_duration_seconds"),
  metadata: jsonb("metadata").default({}),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertProductInsightSchema = createInsertSchema(productInsights).omit({
  id: true,
  createdAt: true,
});

export type InsertProductInsight = z.infer<typeof insertProductInsightSchema>;
export type ProductInsight = typeof productInsights.$inferSelect;

export const adoptFeedbackBodySchema = z
  .object({
    caseId: z.string().min(1).max(64),
    accuracy: z.enum(["accurate", "mostly", "needs_work"]).optional(),
    speed: z.enum(["fast", "fine", "slow"]).optional(),
    comment: z.string().trim().max(280).optional(),
    meetingDurationSeconds: z.number().int().min(0).max(60 * 60 * 24).nullable().optional(),
    dismissed: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.dismissed && !data.accuracy) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Accuracy is required",
        path: ["accuracy"],
      });
    }
  });
export type AdoptFeedbackBody = z.infer<typeof adoptFeedbackBodySchema>;

/**
 * Inbound corrections from secure-share recipients (clients / external solicitors).
 * Gated by the same SMS/password verification as document access.
 */
export const shareFeedback = pgTable("share_feedback", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  shareLinkId: varchar("share_link_id").notNull().references(() => shareLinks.id),
  caseId: varchar("case_id").notNull().references(() => cases.id),
  documentId: varchar("document_id").references(() => documents.id),
  documentType: text("document_type"),
  recipientName: text("recipient_name"),
  recipientEmail: text("recipient_email"),
  category: text("category").notNull().default("correction"), // correction | clarification | other
  selectedText: text("selected_text"),
  message: text("message").notNull(),
  resolved: boolean("resolved").notNull().default(false),
  resolvedAt: timestamp("resolved_at"),
  resolvedBy: varchar("resolved_by").references(() => users.id),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertShareFeedbackSchema = createInsertSchema(shareFeedback).omit({
  id: true,
  createdAt: true,
  resolvedAt: true,
  resolvedBy: true,
});

export type InsertShareFeedback = z.infer<typeof insertShareFeedbackSchema>;
export type ShareFeedback = typeof shareFeedback.$inferSelect;

export const shareFeedbackBodySchema = z.object({
  documentId: z.string().min(1).max(64).optional(),
  documentType: z.string().min(1).max(64).optional(),
  selectedText: z.string().trim().max(2000).optional(),
  message: z.string().trim().min(1).max(2000),
  category: z.enum(["correction", "clarification", "other"]).default("correction"),
});
export type ShareFeedbackBody = z.infer<typeof shareFeedbackBodySchema>;

/** In-app support tickets (firm users → LegalNote support). */
export const supportTickets = pgTable("support_tickets", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  ticketRef: text("ticket_ref").notNull(),
  userId: varchar("user_id").notNull().references(() => users.id),
  firmId: varchar("firm_id").references(() => firms.id),
  caseId: varchar("case_id").references(() => cases.id),
  category: text("category").notNull(),
  severity: text("severity").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  rawTranscript: text("raw_transcript"),
  aiSummary: text("ai_summary"),
  status: text("status").notNull().default("open"),
  screenshotPath: text("screenshot_path"),
  contextMetadata: jsonb("context_metadata").default({}),
  adminNotes: text("admin_notes"),
  resolvedAt: timestamp("resolved_at"),
  resolvedBy: varchar("resolved_by").references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertSupportTicketSchema = createInsertSchema(supportTickets).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertSupportTicket = z.infer<typeof insertSupportTicketSchema>;
export type SupportTicket = typeof supportTickets.$inferSelect;

export const supportTicketPreviewBodySchema = z.object({
  category: z.enum([
    "record_meeting",
    "livebot",
    "share",
    "calendar",
    "documents",
    "login",
    "other",
  ]),
  severity: z.enum(["blocked", "annoying", "question"]),
  description: z.string().trim().min(10).max(8000),
});

export const supportTicketCreateBodySchema = supportTicketPreviewBodySchema.extend({
  caseId: z.string().uuid().optional().nullable(),
  title: z.string().trim().min(3).max(200).optional(),
  polishedDescription: z.string().trim().min(10).max(8000).optional(),
  aiSummary: z.string().trim().max(2000).optional(),
  pageUrl: z.string().trim().max(500).optional(),
  userAgent: z.string().trim().max(500).optional(),
});

export const supportTicketAdminUpdateSchema = z.object({
  status: z.enum(["open", "in_progress", "resolved", "closed"]).optional(),
  adminNotes: z.string().trim().max(4000).optional().nullable(),
  notifyUser: z.boolean().optional(),
});

export type SupportTicketPreviewBody = z.infer<typeof supportTicketPreviewBodySchema>;
export type SupportTicketCreateBody = z.infer<typeof supportTicketCreateBodySchema>;
export type SupportTicketAdminUpdateBody = z.infer<typeof supportTicketAdminUpdateSchema>;
