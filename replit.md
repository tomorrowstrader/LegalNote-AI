# LegalNote - Replit Configuration

## Overview
LegalNote is a professional legal documentation platform designed for solicitors and law firms. Its primary purpose is to streamline the creation of attendance notes, AI summaries, and searchable transcripts from client meetings. The platform ensures GDPR compliance, manages client consent, and provides professional document workflows with firm branding. LegalNote is positioned as a "compliance-first documentation tool" that records, transcribes, and formats solicitors' own work, explicitly avoiding legal analysis to mitigate SRA compliance risks and PI insurance liability.

## User Preferences
**Communication Style:** Simple, everyday language.

**Architectural Preferences:**
- When architectural constraints force backend proxy solutions (e.g., CORS blocking direct uploads), **always choose proper industry-standard implementations over quick hacks**, even if it takes longer to implement
- Prioritize correct architecture from the start rather than temporary workarounds that become technical debt
- Use multipart/form-data for file uploads (industry standard) rather than base64 encoding in JSON (bandwidth inefficient, memory intensive)

## System Architecture

### Frontend Architecture
- **Framework**: React with TypeScript using Vite.
- **UI Component Library**: Shadcn UI with Radix UI primitives, black gradient theme, Inter font.
- **Routing**: Wouter for client-side routing.
- **State Management**: TanStack Query for server state and async operations.
- **Key Features**: Quick Record with Consent Flow, Global Search, Document Version Control, Transcript Redaction, Client Version Tracking, Tabbed Document Viewer, Role-Based UI, Comprehensive Quick Actions (e.g., Download Document, Email to Client, Share Link with Optional SMS 2FA), Firm Branding on Exports, Interactive Onboarding, Admin Setup, Email/SMS/Calendar Integrations, Video Conferencing Import, Comprehensive Audit Trail with CSV export, Track Changes/Redline, Comments and Annotations, Visual Version Diff, Master Record Framing with Export Footers, Global Action Items View, Real-Time Notifications (SSE), Case Templates, Log a Call, Enhanced Search Filters, Compliance Thread (AML/KYC), Client Registry (searchable client records with AML risk continuity, linked matters, inline creation from New Note), Time Recording (post-session billable time prompt, per-case time entries, firm-level time summary with CSV export, Clio push stub, hourly rate in user profile), Undertakings Tracker (AI detection from transcripts, per-case register with confirmation UI, discharge workflow with audit trail, firm-wide admin dashboard at `/undertakings`, pre-meeting briefing integration), A4 Paginated Editor (Word-like page simulation with grey gutters, page labels at 1122px intervals, fixed 794px width in edit mode), Page View Mode (read-only A4 page rendering in DocumentViewer via PageView.tsx — hidden TipTap measurement editor distributes content into 930px content-height page cards with 224px grey gutter widgets between them; toggle button in DocumentViewer toolbar switches between draft/page view), Solicitor Editor Tools (Redaction Mark — black bar over selected text with audit trail; Legal Field Tokens — inline client name / matter ref / date / solicitor / firm tokens; Legal ribbon group in editor toolbar), Client Care Letter Acknowledgement (solicitor sends one-time secure email link; public page at `/acknowledge/:token` — branded, mobile-friendly; client reads letter and confirms; acknowledged status and date shown in DocumentViewer), Managing Partner Risk Digest (weekly Monday 7AM email + in-app preview at Settings → Growth; overdue/upcoming undertakings, AML review gaps, unacknowledged CCLs, undocumented sessions), Compliance Score + Public Badge (5-dimension score: consent/AML/undertakings/CCL/documentation; A–F grade; public `/badge/:slug` page; embed code for firm website; Settings → Growth tab), PI Defence Pack (per-matter jsPDF export via quick actions dropdown; bundles sessions, consent log, documents, audit trail with tamper-evidence disclaimer; endpoint GET /api/cases/:id/pi-pack), Supervision Log recording type (SQE-compliant training log produced by AI from supervision session recording; structured sections: Matters Reviewed, Competencies Addressed, Supervisor Feedback, Development Actions, Supervisee Reflections), and Legal Aid Matter template (case template in New Note flow with pre-meeting checklist; AI document generation produces mandatory Legal Aid Record section — funding category, representation order, means test, interests of justice, CLA/DSCC reference, disbursements).

### Backend Architecture
- **Runtime**: Node.js with Express.js (TypeScript-based).
- **API Design**: RESTful API with modular routes and custom error handling.
- **Storage Layer**: Interface-based storage (`IStorage`) with Drizzle ORM for database integration.

### Data Storage Solutions
- **Database**: PostgreSQL via Drizzle ORM, connected through Neon serverless.
- **Schema**: Includes Users (with complianceThread flag, hourlyRate, firmId FK to firms, primaryRole, customRoleLabel, regulatoryDesignations array, inviteStatus, invitedBy, invitedAt, removedAt, lastActiveAt), Firms (name, sraNumber, address fields, phone, email, website, logoUrl — one per firm), Firm Invitations (email, firmId, invitingUserId, token, status: pending/accepted/declined/cancelled/expired, expiresAt, suggestedRole), Role Change Logs (userId, firmId, changedByUserId, previousRole, newRole, previousDesignations, newDesignations, reason — audit trail for all role changes), Clients (name, email, phone, address, dateOfBirth, companyName, amlRiskLevel, amlRiskLastReviewed, clioClientId, createdBy — per-user isolation), Cases (with templateId for case template tracking, sourceType: audio/text/dictation, riskLevel for AML, nullable clientId FK to clients, practiceArea for 15 UK matter types, conflictCheckCompleted/conflictCheckNote for conflict of interest audit trail, clientCareLetterId for auto-generated letters, costsEstimate), Meeting Sessions (multi-session per case with recording type: Full Meeting, Telephone Call, File Note, Court Hearing, Police Station, Supervision, Internal Meeting), Consent Logs, Transcripts (with optional meetingSessionId FK), Documents (types: attendance_note, summary, client_care_letter; with optional meetingSessionId FK; acknowledgedAt/acknowledgedByEmail/acknowledgedIp/acknowledgedToken for client care letter acknowledgement workflow), Document Comments, Client Version Tracking, User Preferences, Firm Profile (with digestEnabled, digestEmail, digestFrequency, complianceBadgeEnabled, complianceBadgeSlug for Growth features; legacy singleton kept for backward compat), Calendar Events, Share Links, Meeting Imports, Pre-Consent Emails (with consentResponseStatus: awaiting/granted/declined/reschedule_requested, consentRespondedAt, rescheduleRequestNote for full consent lifecycle), AML Monitoring Notes, AML Decision Records, Time Entries (linked to cases/sessions/users with duration, description, hourlyRate, status, Clio integration), Undertakings (wording, speaker, sourceQuote, deadline, status: outstanding/discharged, confirmedBy, dischargedAt, dischargedBy, dischargeNote, dateGiven — linked to caseId), Conflict Checks (standalone per-case records with performedBy, datePerformed, outcome: no_conflict|conflict_managed, notes — distinct from the boolean conflictCheckCompleted field on cases), and Audit Trail. Zod schema validation.

- **Session Management**: Designed for PostgreSQL session store.

### Authentication & Authorization
- **Authentication**: Google OAuth 2.0 via passport-google-oauth20, session-based with secure cookies and user isolation. Branded login page at `/login` with "Continue with Google" button.
- **Authorization**: Enforced at storage, route, object, and UI levels using ACLs.

### Self-serve signup (built 4 Dec 2026, off until the Subscription Agreement text is in)
A firm can go from `/get-started` to paying with nobody from LegalNote involved: sign in with Google or Microsoft, name the firm (name, SRA number, role, fee earners, up to 50), accept the Subscription Agreement and the DPA in-app, then pay £149 per fee earner a month in Stripe Checkout (one price for every firm since 6 Dec 2026; the £99 founding offer is withdrawn). The Stripe webhook makes the firm active, and `/welcome` waits for that before opening the app. The firm admin then sees a three-step checklist on the Dashboard (`FirstRunChecklist`). The signup converts the personal firm shell from `ensureUserHasFirm` and never creates a second firm. Before payment, only `/api/signup/*` and `POST /api/billing/checkout` get past the allowlist (`isAllowlistExemptPath`). For self-serve firms, access follows the live subscription only (`selfServeFirmHasAccess`): a cancellation or refund ends it for everyone at the firm, including invited colleagues. The acceptance is sealed in `legal_agreement_acceptances` like the evaluation one (`agreementKind = subscription`, with the Subscription Agreement hash in the evaluation columns). Settings > Firm has "Cancel and refund" for 30 London days after the first payment (`shared/refundWindow.ts`, `cancelAndRefundFirstPayment`), and "Cancel subscription" (at the end of the period) after that. Both are audited. Switch: `SELF_SERVE_SIGNUP_ENABLED=true`, and it stays off while `docs/legal/masters/SUBSCRIPTION_AGREEMENT.md` is the placeholder.

### Security Architecture
- **General Security**: Server-side file validation, access control, UUID-based resources, rate limiting, input sanitization (Zod, path traversal, XSS, SQL injection), network security (CSP, CORS, HSTS, Helmet), error sanitization.
- **Audit Logging**: Comprehensive event tracking with HMAC-SHA256 signatures for tamper detection.
- **Session Security**: 4-hour timeout with warning and activity-based extension.
- **Reliability & Data Protection**: 7-day audio retention, GDPR-compliant data retention cleanup service, consent documentation.
- **Share Link Security**: SMS Two-Factor Authentication (Twilio) and optional bcrypt-hashed password protection.

### System Design Choices
- **Reminder System**: Production-grade, timezone-aware (Europe/London) scheduler using Luxon for calendar reminders with template-based rules, smart fallback, deduplication, and priority-based scheduling.
- **Automated Testing**: Comprehensive unit testing with Vitest for critical business logic.

## External Dependencies

- **UI & Styling**: Tailwind CSS, custom CSS variables, Google Fonts (Inter, JetBrains Mono).
- **Form Management**: React Hook Form with Hookform Resolvers, Zod for validation.
- **Date Handling**: date-fns (frontend), Luxon (backend).
- **Icons**: Lucide React.
- **Audio Recording & Storage**: MediaRecorder API, Replit Object Storage with presigned URL uploads (Uppy + AWS S3).
- **AI Services**: AssemblyAI (primary transcription with speaker diarization), Anthropic Claude 3.7 Sonnet (document generation — attendance notes and summaries, with post-generation verification pass), OpenAI GPT-4o (AML trigger detection, action item extraction, transcript correction).
- **Transcription Accuracy Pipeline**: AssemblyAI Word Boost (auto-injects client names, matter refs, UK legal terms, plus practice-area-specific vocabulary from 15 UK matter types) followed by GPT-4o post-processing for context-aware correction.
- **Practice Area Support**: 15 UK practice areas with per-area word boost lists (`server/services/practiceAreaConfig.ts`), AI prompt context injection, AML risk defaults (HIGH for conveyancing/commercial property, LOW for criminal defence, MEDIUM otherwise), and SRA-compliant client care letter generation.
- **Email Service**: Resend API.
- **SMS Service**: Twilio API for platform-level SMS two-factor authentication.
- **Calendar Integration**: Google Calendar API (googleapis) and Microsoft Outlook/Graph API via Replit connector for bidirectional sync.
- **Video Conferencing**: Recall.ai API for post-call recording import from Zoom, Microsoft Teams, and Google Meet.
- **Practice Management**: Clio Manage integration via OAuth 2.0 for matter import and linking.
- **Document Export**: jsPDF (PDF generation), docx (Word document generation).
- **Testing**: Vitest with happy-dom.
- **Cloud Storage (SharePoint/OneDrive)**: Firm-wide integration via Replit connector.

## Public Demo System (Task #61)

The public demo at `/demo/:practiceArea` has been fully rebuilt as a multi-screen interactive experience:

### New Files
- `client/src/components/demo/DemoShell.tsx` — Navigation shell with 5-screen tab bar, firm name, practice area badge, "Demo" watermark, sticky CTA
- `client/src/components/demo/DemoTour.tsx` — 8-step coach mark tour system with localStorage state, anchored tooltip bubbles, step navigation
- `client/src/components/demo/DemoDashboard.tsx` — Full dashboard screen (greeting, 4 stat cards, compliance score gauge, obligations, matters list, documents)
- `client/src/components/demo/DemoCaseDetail.tsx` — Tabbed case detail (Sessions, Documents, Transcript, Compliance/Undertakings/Time, Audit)
- `client/src/components/demo/DemoDocumentViewer.tsx` — A4-framed attendance note with letterhead, formatted content, export toolbar (demo-only toasts)
- `client/src/components/demo/DemoTranscript.tsx` — Diarized transcript with speaker labels, timestamps, 2000+ word content
- `client/src/components/demo/DemoAuditTrail.tsx` — Chronological audit log with HMAC-SHA256 fingerprints, event icons

### Extended Data Layer (`client/src/data/demoData.ts`)
- Added `DemoLeadMatter`, `DemoSession`, `DemoTranscriptTurn`, `DemoUndertaking`, `DemoTimeEntry`, `DemoAuditEntry` interfaces
- Added `personaliseLeadMatter()` function for full personalisation
- Rich lead matter content for Family (child arrangements), Employment (constructive dismissal), and Conveyancing (purchase) — each with 2000+ word diarized transcripts, full audit trails, undertakings, time entries, attendance note body
- All other practice areas fall back to the family lead matter

### DemoGenerator Update
- Added inline iframe preview of the generated demo URL so sender can see exactly what the prospect will see