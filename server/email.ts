import { Resend } from 'resend';
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import { MATTER_KIND_PARTY_LABELS } from '@shared/matterKinds';
import { consentPurposePhrase } from '@shared/recordingTypes';
import { clientFacingSender } from '@shared/professionalIdentity';
import { formatEvaluationCalendarDate } from '@shared/evaluationAccess';
import type { FirmRiskDigest } from './storage';
import type { SupportTicket } from '@shared/schema';

type EmailProvider = 'resend' | 'ses';

const EMAIL_PROVIDER: EmailProvider =
  (process.env.EMAIL_PROVIDER || 'resend').toLowerCase() === 'ses' ? 'ses' : 'resend';

console.log(`[EMAIL] Active provider: ${EMAIL_PROVIDER}`);

const resend = process.env.RESEND_API_KEY
  ? new Resend(process.env.RESEND_API_KEY)
  : null;

const sesClient =
  EMAIL_PROVIDER === 'ses'
    ? new SESv2Client({ region: process.env.AWS_REGION || 'eu-west-2' })
    : null;

interface SendEmailParams {
  from: string;
  to: string | string[];
  subject: string;
  html: string;
  replyTo?: string;
  headers?: Record<string, string>;
  attachments?: Array<{ filename: string; content: string; content_id?: string }>;
}

async function sendEmail(
  params: SendEmailParams
): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const to = Array.isArray(params.to) ? params.to : [params.to];
  const { from, subject, html, replyTo, headers } = params;
  const attachments = params.attachments || [];

  if (html && !html.includes('legalnote-wordmark-white.png')) {
    console.warn(`[EMAIL] Outbound HTML may be missing the standard LegalNote brand header (subject: "${subject}")`);
  }

  try {
    if (EMAIL_PROVIDER === 'ses') {
      if (!sesClient) {
        return { success: false, error: 'SES client not configured' };
      }

      const simpleHeaders = headers
        ? Object.entries(headers).map(([Name, Value]) => ({ Name, Value }))
        : undefined;

      const result = await sesClient.send(
        new SendEmailCommand({
          FromEmailAddress: from,
          Destination: { ToAddresses: to },
          ReplyToAddresses: replyTo ? [replyTo] : undefined,
          Content: {
            Simple: {
              Subject: { Data: subject, Charset: 'UTF-8' },
              Body: { Html: { Data: html, Charset: 'UTF-8' } },
              ...(simpleHeaders ? { Headers: simpleHeaders } : {}),
            },
          },
        })
      );

      return { success: true, messageId: result.MessageId };
    }

    if (!resend) {
      return { success: false, error: 'Email service not configured' };
    }

    const { data, error } = await resend.emails.send({
      from,
      to,
      subject,
      html,
      ...(attachments.length > 0 ? { attachments } : {}),
      ...(replyTo ? { reply_to: replyTo } : {}),
      ...(headers ? { headers } : {}),
    });

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, messageId: data?.id };
  } catch (error: any) {
    return { success: false, error: error.message || 'Unknown error' };
  }
}

/** Copper accent — matches website primary, consent pages, and email CTAs. */
export const LEGALNOTE_BRAND_ACCENT = '#c97d4d';

/** @deprecated Use LEGALNOTE_BRAND_ACCENT */
export const LEGALNOTE_EMAIL_NOTE_COLOR = LEGALNOTE_BRAND_ACCENT;

/** Head tags that reduce Gmail/Apple Mail dark-mode recolouring of brand colours. */
export function legalNoteEmailHeadTags(): string {
  return `
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta name="color-scheme" content="light only">
    <meta name="supported-color-schemes" content="light">
  `;
}

/** Absolute URL for the LegalNote quill mark. Always HTTPS — SES Simple API cannot send CID inline images. */
export function legalNoteEmailIconUrl(): string {
  const base = (process.env.APP_URL || 'https://legalnote.ai').replace(/\/$/, '');
  return `${base}/assets/email/legalnote-icon-white.png?v=20260901`;
}

/** Official white-on-black wordmark — same asset as the website login/landing dark logo. */
export function legalNoteEmailWordmarkUrl(): string {
  const base = (process.env.APP_URL || 'https://legalnote.ai').replace(/\/$/, '');
  return `${base}/assets/email/legalnote-wordmark-white.png?v=20260901b`;
}

/**
 * Canonical outbound email brand mark — hosted wordmark image + tagline.
 * Uses the same white-on-black wordmark as the website (quill-in-N, all-white type).
 */
export function legalNoteTextLogoHtml(): string {
  // Cream band with the dark wordmark, matching the app's light look.
  const wordmarkSrc = legalNoteEmailWordmarkLightUrl();
  return `
    <div style="margin:0 auto;text-align:center;line-height:1;background-color:#FBF8F3;">
      <img
        src="${wordmarkSrc}"
        alt="LegalNote"
        width="200"
        height="62"
        style="display:block;margin:0 auto;width:200px;max-width:100%;height:auto;border:0;outline:none;"
      />
      <span style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:10px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:#8a7d72 !important;-webkit-text-fill-color:#8a7d72 !important;display:block;margin-top:8px;">
        Meeting to Matter
      </span>
    </div>
  `;
}

/** Full-width brand header for div-based email layouts. */
export function legalNoteBrandHeaderHtml(): string {
  return `
    <div style="text-align:center;padding:28px 24px 24px;background-color:#FBF8F3;border-bottom:1px solid #E8DFD0;">
      ${legalNoteTextLogoHtml()}
    </div>
  `;
}

/** Brand header as a table row for table-based layouts (e.g. secure share). */
export function legalNoteBrandHeaderTableRow(): string {
  return `
    <tr>
      <td align="center" style="background-color:#FBF8F3;padding:28px 24px 24px;border-bottom:1px solid #E8DFD0;">
        ${legalNoteTextLogoHtml()}
      </td>
    </tr>
  `;
}

/** Official black wordmark for light backgrounds (consent pages, etc.). */
export function legalNoteEmailWordmarkLightUrl(): string {
  const base = (process.env.APP_URL || 'https://legalnote.ai').replace(/\/$/, '');
  return `${base}/assets/email/legalnote-wordmark.png?v=20260901b`;
}

/** Brand mark for light-background HTML pages (e.g. public consent). */
export function legalNoteBrandMarkLightHtml(): string {
  const wordmarkSrc = legalNoteEmailWordmarkLightUrl();
  return `
    <div style="text-align:center;margin:0 0 28px;">
      <img
        src="${wordmarkSrc}"
        alt="LegalNote"
        width="200"
        height="62"
        style="display:block;margin:0 auto;width:200px;max-width:100%;height:auto;border:0;outline:none;"
      />
      <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:10px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:#8a7d72;margin-top:8px;">
        Meeting to Matter
      </div>
    </div>
  `;
}

interface SendCaseEmailParams {
  to: string;
  shareLinkId: string;
  /** Optional solicitor-written note. Must not include matter/client PII for data residency. */
  customMessage?: string;
  /** Automated access notice (expiry / password / SMS). Must not include matter/client PII. */
  systemMessage?: string;
  firmProfile?: {
    firmName: string;
    phone?: string;
    email?: string;
    addressLine1?: string;
    addressLine2?: string;
    city?: string;
    postcode?: string;
    logoUrl?: string;
  };
}

/**
 * Sends a secure share-link email.
 * GDPR / data residency: intentionally omits client name, case title, and matter reference
 * from subject and body. Only a generic message, optional personal note, and the link are sent.
 */
export async function sendCaseEmail(params: SendCaseEmailParams): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const {
    to,
    shareLinkId,
    customMessage,
    systemMessage,
    firmProfile
  } = params;

  // Construct the secure share link URL (publicly accessible, no authentication required)
  const baseUrl = process.env.APP_URL?.replace(/\/$/, '') || 'https://legalnote.ai';
  const shareUrl = `${baseUrl}/share/${shareLinkId}`;

  const defaultMessage =
    'You have received a secure document. Use the button below to continue. SMS verification may be required before you can view it.';

  const escapeHtml = (value: string) =>
    value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const safePersonal = customMessage
    ? escapeHtml(customMessage).replace(/\n/g, '<br>')
    : '';
  const safeSystem = systemMessage
    ? escapeHtml(systemMessage).replace(/\n/g, '<br>')
    : '';
  const safeFirmName = firmProfile?.firmName ? escapeHtml(firmProfile.firmName) : '';

  // YouSign-inspired layout: light/black split, firm branding only, white overlay card, black CTA
  const emailHtml = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      ${legalNoteEmailHeadTags()}
      <title>Secure document access</title>
    </head>
    <body style="margin:0;padding:0;background-color:#FBF8F3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FBF8F3;">
        <tr>
          <td align="center" style="padding:0;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;margin:0 auto;">
              ${firmBrandedEmailHeaderTableRow({ firmName: firmProfile?.firmName, logoUrl: firmProfile?.logoUrl })}
              <!-- Light top band with firm name only (logo omitted - often broken / clipped in clients) -->
              <tr>
                <td align="center" style="background-color:#FBF8F3;padding:40px 24px 56px;">
                  ${safeFirmName ? `
                    <h1 style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:22px;font-weight:400;line-height:1.3;color:#1a1a1a;text-align:center;">
                      ${safeFirmName}
                    </h1>
                  ` : ''}
                </td>
              </tr>

              <!-- Black lower band; white card overlaps via negative margin -->
              <tr>
                <td align="center" style="background-color:#FBF8F3;padding:0 20px 48px;">
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;margin:-24px auto 0;background-color:#ffffff;border:1px solid #E8DFD0;border-radius:20px;">
                    <tr>
                      <td style="padding:40px 32px 36px;text-align:center;">
                        <div style="width:56px;height:56px;margin:0 auto 24px;border-radius:50%;background:linear-gradient(145deg,#f0e6dc 0%,#d4a574 55%,${LEGALNOTE_BRAND_ACCENT} 100%);line-height:56px;font-size:26px;color:#ffffff;">✓</div>

                        <h2 style="margin:0 0 12px;font-family:Georgia,'Times New Roman',serif;font-size:26px;font-weight:400;line-height:1.25;color:#1a1a1a;">
                          Secure document ready
                        </h2>

                        <p style="margin:0 0 8px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;font-weight:700;line-height:1.5;color:#1a1a1a;">
                          ${safePersonal || defaultMessage}
                        </p>

                        ${safeSystem ? `
                          <p style="margin:0 0 28px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:14px;font-weight:400;line-height:1.5;color:#555555;">
                            ${safeSystem}
                          </p>
                        ` : `
                          <p style="margin:0 0 28px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:14px;font-weight:400;line-height:1.5;color:#555555;">
                            Continue to the secure portal to complete verification and view your documents.
                          </p>
                        `}

                        <!-- Black CTA with copper accent (email-safe table button) -->
                        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;">
                          <tr>
                            <td align="center" style="background-color:#2E221B;background-image:linear-gradient(180deg,#3A2B21,#2E221B);border-radius:999px;">
                              <a href="${shareUrl}" style="display:block;padding:16px 24px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;font-weight:600;text-decoration:none;color:#F1DDB0;">
                                View secure document
                              </a>
                            </td>
                          </tr>
                        </table>

                        <p style="margin:24px 0 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:11px;line-height:1.5;color:#888888;">
                          If the button does not work, copy this link into your browser:<br>
                          <a href="${shareUrl}" style="color:#555555;word-break:break-all;">${shareUrl}</a>
                        </p>
                      </td>
                    </tr>
                  </table>

                  <p style="margin:28px 20px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:11px;line-height:1.5;color:#999999;text-align:center;">
                    This email contains a confidential link intended only for the recipient.
                    If you are not the intended recipient, please delete this email and notify the sender immediately.
                    ${safeFirmName ? `<br><br>&copy; ${new Date().getFullYear()} ${safeFirmName}. All rights reserved.` : ''}
                  </p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </body>
    </html>
  `;

  try {
    const result = await sendEmail({
      from: 'LegalNote™ <support@legalnote.ai>',
      to,
      subject: 'Secure document access',
      html: emailHtml,
    });

    if (!result.success) {
      console.error('Error sending email:', result.error);
    }

    return result;
  } catch (error: any) {
    console.error('Exception sending email:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

interface SendRecordingConfirmationParams {
  to: string;
  solicitorName: string;
  caseTitle: string;
  clientName: string;
  matterReference?: string;
  recordingDuration: string;
  recordedAt: Date;
  caseId: string;
  documentsGenerated: string[];
  firmProfile?: {
    firmName: string;
    phone?: string;
    email?: string;
  };
}

/**
 * Sends a confirmation email to the solicitor when a recording is successfully saved
 */
export async function sendRecordingConfirmationEmail(params: SendRecordingConfirmationParams): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const {
    to,
    solicitorName,
    caseTitle,
    clientName,
    matterReference,
    recordingDuration,
    recordedAt,
    caseId,
    documentsGenerated,
    firmProfile
  } = params;

  const baseUrl = process.env.APP_URL?.replace(/\/$/, '') || 'https://legalnote.ai';
  const caseUrl = `${baseUrl}/cases/${caseId}`;

  const formattedDate = recordedAt.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });

  const formattedTime = recordedAt.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit'
  });

  const emailHtml = `
    <!DOCTYPE html>
    <html>
    <head>
      ${legalNoteEmailHeadTags()}
      <style>
        body {
          font-family: 'Helvetica Neue', Arial, sans-serif;
          line-height: 1.6;
          color: #333;
          max-width: 600px;
          margin: 0 auto;
          padding: 20px;
          background-color: #f9f9f9;
        }
        .container {
          background-color: #fff;
          padding: 0;
          overflow: hidden;
          border-radius: 8px;
          box-shadow: 0 2px 10px rgba(0,0,0,0.1);
        }
        .header {
          text-align: center;
          padding: 24px 30px 20px;
          margin-bottom: 0;
          border-bottom: 2px solid #22c55e;
        }
        .success-icon {
          width: 60px;
          height: 60px;
          background-color: #22c55e;
          border-radius: 50%;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          margin-bottom: 15px;
        }
        .success-icon svg {
          width: 30px;
          height: 30px;
          fill: white;
        }
        .header h1 {
          font-size: 22px;
          color: #22c55e;
          margin: 0;
        }
        .case-box {
          background-color: #f5f5f5;
          padding: 20px;
          border-radius: 6px;
          margin: 20px 0;
        }
        .case-box h3 {
          margin: 0 0 15px 0;
          font-size: 16px;
          color: #333;
        }
        .detail-row {
          display: flex;
          justify-content: space-between;
          padding: 8px 0;
          border-bottom: 1px solid #e5e5e5;
        }
        .detail-row:last-child {
          border-bottom: none;
        }
        .detail-label {
          color: #666;
          font-size: 14px;
        }
        .detail-value {
          font-weight: 600;
          font-size: 14px;
        }
        .documents-list {
          background-color: #f0fdf4;
          border: 1px solid #22c55e30;
          border-radius: 6px;
          padding: 15px 20px;
          margin: 20px 0;
        }
        .documents-list h4 {
          margin: 0 0 10px 0;
          font-size: 14px;
          color: #166534;
        }
        .documents-list ul {
          margin: 0;
          padding-left: 20px;
        }
        .documents-list li {
          padding: 3px 0;
          font-size: 14px;
          color: #166534;
        }
        .cta-button {
          display: inline-block;
          background: #2E221B;
          background-image: linear-gradient(180deg,#3A2B21,#2E221B);
          color: #F1DDB0 !important;
          padding: 14px 35px;
          text-decoration: none;
          border-radius: 999px;
          font-weight: bold;
          margin: 20px 0;
        }
        .footer {
          margin-top: 30px;
          padding-top: 20px;
          border-top: 1px solid #ddd;
          font-size: 12px;
          color: #666;
          text-align: center;
        }
        .protection-note {
          background-color: #f0f9ff;
          border-left: 4px solid #3b82f6;
          padding: 12px 15px;
          margin: 20px 0;
          font-size: 13px;
        }
        .protection-note strong {
          color: #1e40af;
        }
      </style>
    </head>
    <body>
      <div class="container">
        ${legalNoteBrandHeaderHtml()}
        <div class="header" style="border-bottom:2px solid #22c55e;">
          <div class="success-icon">
            <svg viewBox="0 0 24 24"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>
          </div>
          <h1>Recording Successfully Saved</h1>
        </div>

        <div style="padding: 0 30px 30px;">
        <p>Dear ${solicitorName},</p>

        <p>Your client meeting recording has been successfully processed and saved to LegalNote. All protection layers were active during recording.</p>

        <div class="case-box">
          <h3>Recording Details</h3>
          <div class="detail-row">
            <span class="detail-label">Case</span>
            <span class="detail-value">${caseTitle}</span>
          </div>
          <div class="detail-row">
            <span class="detail-label">Client</span>
            <span class="detail-value">${clientName}</span>
          </div>
          ${matterReference ? `
          <div class="detail-row">
            <span class="detail-label">Matter Reference</span>
            <span class="detail-value">${matterReference}</span>
          </div>
          ` : ''}
          <div class="detail-row">
            <span class="detail-label">Date</span>
            <span class="detail-value">${formattedDate}</span>
          </div>
          <div class="detail-row">
            <span class="detail-label">Time</span>
            <span class="detail-value">${formattedTime}</span>
          </div>
          <div class="detail-row">
            <span class="detail-label">Duration</span>
            <span class="detail-value">${recordingDuration}</span>
          </div>
        </div>

        ${documentsGenerated.length > 0 ? `
        <div class="documents-list">
          <h4>Documents Being Generated</h4>
          <ul>
            ${documentsGenerated.map(doc => `<li>${doc}</li>`).join('')}
          </ul>
        </div>
        ` : ''}

        <div class="protection-note">
          <strong>Protected Recording</strong><br>
          Your recording was protected with chunked uploads, network monitoring, and session auto-extension. The consent segment has been flagged for extended retention.
        </div>

        <p style="text-align: center;">
          <a href="${caseUrl}" class="cta-button">View Case</a>
        </p>

        <p style="font-size: 13px; color: #666;">
          If the button above doesn't work, copy and paste this link into your browser:<br>
          <a href="${caseUrl}">${caseUrl}</a>
        </p>

        <div class="footer">
          <p>This confirmation was sent by LegalNote</p>
          ${firmProfile?.firmName ? `<p>${firmProfile.firmName}</p>` : ''}
          <p>This is an automated message. Please do not reply to this email.</p>
        </div>
        </div>
      </div>
    </body>
    </html>
  `;

  try {
    const result = await sendEmail({
      from: 'LegalNote™ <support@legalnote.ai>',
      to,
      subject: `Recording Saved - ${clientName}${matterReference ? ` (${matterReference})` : ''} - ${formattedDate}`,
      html: emailHtml,
    });

    if (!result.success) {
      console.error('[EMAIL] Error sending recording confirmation:', result.error);
    } else {
      console.log('[EMAIL] Recording confirmation sent successfully:', result.messageId);
    }

    return result;
  } catch (error: any) {
    console.error('[EMAIL] Exception sending recording confirmation:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

interface SendPreConsentEmailParams {
  to: string;
  /** Display name only — never an email address. Omitted from greeting if missing/email-like. */
  recipientName?: string;
  /** Already resolved: firm name, else the person's name. Never a job title. */
  senderLabel?: string;
  consentUrl: string;
  /** Optional schedule context (date/time only — never matter title or client identifiers). */
  scheduledMeetingTime?: Date;
  /** Where the recipient's reply should go. The From address stays LegalNote's. */
  replyTo?: string;
  /** The meeting's recording type: an internal meeting is not described as an attendance note. */
  recordingType?: string | null;
}

function publicFacingDisplayName(name?: string | null): string | null {
  const trimmed = name?.trim();
  if (!trimmed || trimmed.includes("@")) return null;
  const internalLabels = new Set(
    Object.values(MATTER_KIND_PARTY_LABELS).filter((label): label is string => Boolean(label)),
  );
  if (internalLabels.has(trimmed)) return null;
  return trimmed;
}

/** Exported for meeting scheduler consent emails. */
export { publicFacingDisplayName };

export function buildPreConsentEmailHtml(params: SendPreConsentEmailParams): string {
  const { recipientName, consentUrl, scheduledMeetingTime, senderLabel, recordingType } = params;
  const sender = senderLabel?.trim() || "The person who sent this";

  const displayName = publicFacingDisplayName(recipientName);
  const greeting = displayName ? `Hi ${escapeHtmlPlain(displayName)},` : "Hi,";

  const meetingPhrase = scheduledMeetingTime && !isNaN(scheduledMeetingTime.getTime())
    ? (() => {
        const date = scheduledMeetingTime.toLocaleDateString("en-GB", {
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric",
          timeZone: "Europe/London",
        });
        const time = scheduledMeetingTime.toLocaleTimeString("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
          timeZone: "Europe/London",
        });
        return `your meeting on <strong style="color:#1a1a1a;font-weight:600;">${escapeHtmlPlain(date)}</strong> at <strong style="color:#1a1a1a;font-weight:600;">${escapeHtmlPlain(time)}</strong>`;
      })()
    : "an upcoming meeting";

  const sans = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
  const bodyStyle = `margin:0 0 16px;font-family:${sans};font-size:15px;line-height:1.6;color:#4a4a4a;`;

  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      ${legalNoteEmailHeadTags()}
      <title>Recording consent request</title>
    </head>
    <body style="margin:0;padding:0;background-color:#faf9f7;font-family:${sans};">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#faf9f7;">
        <tr>
          <td align="center" style="padding:0;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;margin:0 auto;">
              ${legalNoteBrandHeaderTableRow()}
              <tr>
                <td align="center" style="padding:32px 20px 16px;">
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;margin:0 auto;background-color:#ffffff;border:1px solid #ebe7e1;border-radius:12px;">
                    <tr>
                      <td style="padding:36px 32px 32px;text-align:left;">
                        <p style="margin:0 0 20px;font-family:Georgia,'Times New Roman',serif;font-size:24px;font-weight:400;line-height:1.3;color:#1a1a1a;">
                          Recording consent
                        </p>
                        <p style="${bodyStyle}">
                          ${greeting}
                        </p>
                        <p style="${bodyStyle}">
                          ${escapeHtmlPlain(sender)} has asked for your consent to record ${meetingPhrase}, ${consentPurposePhrase(recordingType)}.
                        </p>
                        <p style="${bodyStyle}">
                          If you agree, a participant called LegalNote may ask to join the meeting. If you are hosting, please admit it from the lobby or waiting room.
                        </p>
                        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:24px auto 0;">
                          <tr>
                            <td align="center" style="background-color:#2E221B;background-image:linear-gradient(180deg,#3A2B21,#2E221B);border-radius:999px;">
                              <a href="${escapeHtmlPlain(consentUrl)}" style="display:block;padding:14px 24px;font-family:${sans};font-size:15px;font-weight:600;text-decoration:none;color:#F1DDB0;">
                                Review and respond
                              </a>
                            </td>
                          </tr>
                        </table>
                        <p style="margin:20px 0 0;font-family:${sans};font-size:13px;line-height:1.55;color:#6b6b6b;">
                          You can consent or decline on the next page. If you don't respond, you may be asked during the meeting. No matter details are included in this email.
                        </p>
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>
              <tr>
                <td style="padding:8px 32px 36px;font-family:${sans};font-size:11px;line-height:1.55;color:#8a8a8a;text-align:center;">
                  If the button doesn't work, copy this link into your browser:<br>
                  <a href="${escapeHtmlPlain(consentUrl)}" style="color:#6b6b6b;word-break:break-all;">${escapeHtmlPlain(consentUrl)}</a>
                  <br><br>Sent via LegalNote · Meeting to Matter
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </body>
    </html>
  `;
}

/**
 * Pre-meeting recording consent request.
 * GDPR / data residency: omits client identifiers, matter titles, and case references.
 * Schedule date/time may be included; all matter detail stays behind the consent link.
 */
export async function sendPreConsentEmail(params: SendPreConsentEmailParams): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const { to, replyTo } = params;
  const emailHtml = buildPreConsentEmailHtml(params);

  try {
    const result = await sendEmail({
      from: 'LegalNote™ <support@legalnote.ai>',
      to,
      subject: 'Recording consent request',
      html: emailHtml,
      ...(replyTo ? { replyTo } : {}),
    });

    if (!result.success) {
      console.error('[EMAIL] Error sending pre-consent email:', result.error);
    } else {
      console.log('[EMAIL] Pre-consent email sent successfully:', result.messageId);
    }

    return result;
  } catch (error: any) {
    console.error('[EMAIL] Exception sending pre-consent email:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

/**
 * Propose-times booking email.
 * GDPR: date/time slots only — no matter titles or case references.
 * Role-neutral: never assumes the recipient is already a client of a solicitor.
 */
export async function sendMeetingBookingProposalEmail(params: {
  to: string;
  recipientName?: string;
  bookingUrl: string;
  slots: Array<{ startsAt: Date; endsAt: Date }>;
  durationMinutes: number;
  /** Firm or organiser display name when known — never a generic “solicitor” fallback. */
  organiserName?: string | null;
  firmName?: string | null;
  firmLogoUrl?: string | null;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const { to, recipientName, bookingUrl, slots, durationMinutes, organiserName, firmName, firmLogoUrl } = params;

  const displayName = publicFacingDisplayName(recipientName);
  const greeting = displayName ? `Hi ${escapeHtmlPlain(displayName)},` : "Hi,";
  const organiser = publicFacingDisplayName(organiserName || undefined);
  const whoProposed = organiser
    ? `<strong>${escapeHtmlPlain(organiser)}</strong> has offered`
    : "You've been offered";

  const slotLines = slots
    .slice()
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
    .map((s) => {
      const date = s.startsAt.toLocaleDateString("en-GB", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Europe/London",
      });
      const time = s.startsAt.toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Europe/London",
      });
      return `<li style="margin:0 0 8px;font-size:14px;line-height:1.45;color:#1a1a1a;">${escapeHtmlPlain(date)} at ${escapeHtmlPlain(time)} (UK)</li>`;
    })
    .join("");

  const emailHtml = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      ${legalNoteEmailHeadTags()}
      <title>Choose a meeting time</title>
    </head>
    <body style="margin:0;padding:0;background-color:#FBF8F3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FBF8F3;">
        <tr>
          <td align="center" style="padding:0;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;margin:0 auto;">
              ${firmBrandedEmailHeaderTableRow({ firmName: firmName || organiserName, logoUrl: firmLogoUrl })}
              <tr>
                <td align="center" style="background-color:#FBF8F3;padding:36px 24px 48px;">
                  <p style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:22px;font-weight:400;line-height:1.3;color:#1a1a1a;">
                    Choose a meeting time
                  </p>
                </td>
              </tr>
              <tr>
                <td align="center" style="background-color:#FBF8F3;padding:0 20px 48px;">
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;margin:-36px auto 0;background-color:#ffffff;border:1px solid #E8DFD0;border-radius:20px;">
                    <tr>
                      <td style="padding:40px 32px 36px;text-align:left;">
                        <p style="margin:0 0 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1a1a1a;">
                          ${greeting}
                        </p>
                        <p style="margin:0 0 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1a1a1a;">
                          ${whoProposed} a few times for a ${escapeHtmlPlain(String(durationMinutes))}-minute meeting. Please pick the option that works best for you.
                        </p>
                        <ul style="margin:0 0 24px;padding-left:20px;">
                          ${slotLines}
                        </ul>
                        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;">
                          <tr>
                            <td align="center" style="background-color:#2E221B;background-image:linear-gradient(180deg,#3A2B21,#2E221B);border-radius:999px;">
                              <a href="${escapeHtmlPlain(bookingUrl)}" style="display:block;padding:16px 24px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;font-weight:600;text-decoration:none;color:#F1DDB0;">
                                Select a time
                              </a>
                            </td>
                          </tr>
                        </table>
                        <p style="margin:24px 0 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:11px;line-height:1.5;color:#888888;">
                          If the button does not work, copy this link into your browser:<br>
                          <a href="${escapeHtmlPlain(bookingUrl)}" style="color:#555555;word-break:break-all;">${escapeHtmlPlain(bookingUrl)}</a>
                        </p>
                      </td>
                    </tr>
                  </table>
                  <p style="margin:28px 20px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:11px;line-height:1.5;color:#999999;text-align:center;">
                    If none of these times work, open the link and let them know.
                    <br><br>Sent via LegalNote - Meeting to Matter.
                  </p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </body>
    </html>
  `;

  try {
    const result = await sendEmail({
      from: 'LegalNote™ <support@legalnote.ai>',
      to,
      subject: 'Choose a meeting time',
      html: emailHtml,
    });

    if (!result.success) {
      console.error('[EMAIL] Error sending meeting booking proposal:', result.error);
    } else {
      console.log('[EMAIL] Meeting booking proposal sent:', result.messageId);
    }

    return result;
  } catch (error: any) {
    console.error('[EMAIL] Exception sending meeting booking proposal:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

/**
 * Notify recipient that proposed meeting times have changed.
 * Same GDPR constraints as the original proposal email.
 */
export async function sendMeetingBookingProposalUpdatedEmail(params: {
  to: string;
  recipientName?: string;
  bookingUrl: string;
  slots: Array<{ startsAt: Date; endsAt: Date }>;
  durationMinutes: number;
  organiserName?: string | null;
  firmName?: string | null;
  firmLogoUrl?: string | null;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const { to, recipientName, bookingUrl, slots, durationMinutes, organiserName, firmName, firmLogoUrl } = params;

  const displayName = publicFacingDisplayName(recipientName);
  const greeting = displayName ? `Hi ${escapeHtmlPlain(displayName)},` : "Hi,";
  const organiser = publicFacingDisplayName(organiserName || undefined);
  const whoUpdated = organiser
    ? `<strong>${escapeHtmlPlain(organiser)}</strong> has updated`
    : "The available times have been updated for";

  const slotLines = slots
    .slice()
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
    .map((s) => {
      const date = s.startsAt.toLocaleDateString("en-GB", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Europe/London",
      });
      const time = s.startsAt.toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Europe/London",
      });
      return `<li style="margin:0 0 8px;font-size:14px;line-height:1.45;color:#1a1a1a;">${escapeHtmlPlain(date)} at ${escapeHtmlPlain(time)} (UK)</li>`;
    })
    .join("");

  const emailHtml = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      ${legalNoteEmailHeadTags()}
      <title>Updated meeting times</title>
    </head>
    <body style="margin:0;padding:0;background-color:#FBF8F3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FBF8F3;">
        <tr>
          <td align="center" style="padding:0;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;margin:0 auto;">
              ${firmBrandedEmailHeaderTableRow({ firmName: firmName || organiserName, logoUrl: firmLogoUrl })}
              <tr>
                <td align="center" style="background-color:#FBF8F3;padding:36px 24px 48px;">
                  <p style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:22px;font-weight:400;line-height:1.3;color:#1a1a1a;">
                    Updated meeting times
                  </p>
                </td>
              </tr>
              <tr>
                <td align="center" style="background-color:#FBF8F3;padding:0 20px 48px;">
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;margin:-36px auto 0;background-color:#ffffff;border:1px solid #E8DFD0;border-radius:20px;">
                    <tr>
                      <td style="padding:40px 32px 36px;text-align:left;">
                        <p style="margin:0 0 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1a1a1a;">
                          ${greeting}
                        </p>
                        <p style="margin:0 0 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1a1a1a;">
                          ${whoUpdated} the available times for your ${escapeHtmlPlain(String(durationMinutes))}-minute meeting. Some options from the earlier message may no longer be available.
                        </p>
                        <p style="margin:0 0 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:14px;font-weight:600;line-height:1.45;color:#1a1a1a;">
                          Current options:
                        </p>
                        <ul style="margin:0 0 24px;padding-left:20px;">
                          ${slotLines}
                        </ul>
                        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;">
                          <tr>
                            <td align="center" style="background-color:#2E221B;background-image:linear-gradient(180deg,#3A2B21,#2E221B);border-radius:999px;">
                              <a href="${escapeHtmlPlain(bookingUrl)}" style="display:block;padding:16px 24px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;font-weight:600;text-decoration:none;color:#F1DDB0;">
                                View updated times
                              </a>
                            </td>
                          </tr>
                        </table>
                        <p style="margin:24px 0 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:11px;line-height:1.5;color:#888888;">
                          Your original booking link still works. If the button does not work, copy this link into your browser:<br>
                          <a href="${escapeHtmlPlain(bookingUrl)}" style="color:#555555;word-break:break-all;">${escapeHtmlPlain(bookingUrl)}</a>
                        </p>
                      </td>
                    </tr>
                  </table>
                  <p style="margin:28px 20px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:11px;line-height:1.5;color:#999999;text-align:center;">
                    If none of these times work, open the link and let them know.
                    <br><br>Sent via LegalNote - Meeting to Matter.
                  </p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </body>
    </html>
  `;

  try {
    const result = await sendEmail({
      from: 'LegalNote™ <support@legalnote.ai>',
      to,
      subject: 'Updated meeting times',
      html: emailHtml,
    });

    if (!result.success) {
      console.error('[EMAIL] Error sending meeting booking update:', result.error);
    } else {
      console.log('[EMAIL] Meeting booking update sent:', result.messageId);
    }

    return result;
  } catch (error: any) {
    console.error('[EMAIL] Exception sending meeting booking update:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

/**
 * Notify the LegalNote user when a booking proposal is accepted or declined.
 * Sent to their LegalNote account email (not calendar sync).
 */
export async function sendMeetingBookingResponseNotification(params: {
  to: string;
  recipientFirstName?: string | null;
  responseStatus: "booked" | "declined" | "email_added";
  meetingTitle: string;
  clientName?: string | null;
  clientEmail?: string | null;
  startsAt?: Date | null;
  clientMessage?: string | null;
  caseId?: string | null;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const {
    to,
    recipientFirstName,
    responseStatus,
    meetingTitle,
    clientName,
    clientEmail,
    startsAt,
    clientMessage,
    caseId,
  } = params;

  const baseUrl = process.env.APP_URL?.replace(/\/$/, "") || "https://legalnote.ai";
  const greetName = publicFacingDisplayName(recipientFirstName) || "there";
  const emailLabel = clientEmail?.includes("@") ? clientEmail : null;
  const who = publicFacingDisplayName(clientName) || emailLabel || "The recipient";

  const whenStr =
    startsAt && !isNaN(startsAt.getTime())
      ? startsAt.toLocaleString("en-GB", {
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          timeZone: "Europe/London",
        })
      : null;

  const isBooked = responseStatus === "booked";
  const isDetailsAdded = responseStatus === "email_added";
  const statusColor = isBooked || isDetailsAdded ? "#22c55e" : "#f59e0b";
  const heading = isDetailsAdded
    ? "Guest added their email"
    : isBooked
      ? "Meeting time booked"
      : "No proposed times worked";
  const subject = isDetailsAdded
    ? `Guest email added: ${meetingTitle}`
    : isBooked
      ? `Meeting booked: ${meetingTitle}`
      : `Booking response: none of the times worked - ${meetingTitle}`;

  const messageSection = clientMessage
    ? `
    <div style="background:#fef3c7;border-radius:6px;padding:16px;margin-top:16px;">
      <strong>Their message:</strong>
      <p style="margin:8px 0 0;">${escapeHtmlPlain(clientMessage)}</p>
    </div>`
    : "";

  const caseLink = caseId
    ? `<p style="margin-top:24px;"><a href="${escapeHtmlPlain(`${baseUrl}/case/${caseId}`)}" style="color:#000;text-decoration:underline;">Open matter in LegalNote</a></p>`
    : `<p style="margin-top:24px;"><a href="${escapeHtmlPlain(baseUrl)}" style="color:#000;text-decoration:underline;">Open LegalNote</a></p>`;

  const emailHtml = `
    <!DOCTYPE html>
    <html>
    <head>
      ${legalNoteEmailHeadTags()}
    </head>
    <body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;line-height:1.6;color:#1a1a1a;max-width:600px;margin:0 auto;padding:20px;background-color:#f5f5f5;">
      <div style="background:white;border-radius:8px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.08);">
        ${legalNoteBrandHeaderHtml()}
        <div style="padding:32px;">
          <div style="border-bottom:2px solid ${statusColor};padding-bottom:16px;margin-bottom:24px;">
            <h1 style="margin:0;font-size:22px;font-weight:600;">${escapeHtmlPlain(heading)}</h1>
          </div>
          <p>Hi ${escapeHtmlPlain(greetName)},</p>
          <p>
            <strong>${escapeHtmlPlain(who)}</strong>${
              emailLabel ? ` (${escapeHtmlPlain(emailLabel)})` : ""
            }
            ${
              isDetailsAdded
                ? " added their email from your meeting link. It is now on the meeting and the calendar event."
                : isBooked
                  ? " chose a time from your proposed options."
                  : " could not make any of the proposed times."
            }
          </p>
          <div style="background:#f8f9fa;border-radius:6px;padding:16px;margin:16px 0;">
            <p style="margin:0;"><strong>Meeting:</strong> ${escapeHtmlPlain(meetingTitle)}</p>
            ${whenStr ? `<p style="margin:8px 0 0;"><strong>Booked for:</strong> ${escapeHtmlPlain(whenStr)} (UK)</p>` : ""}
          </div>
          ${messageSection}
          ${
            isDetailsAdded
              ? "<p>They can join from the link you sent. You can manage the meeting from Upcoming Meetings in LegalNote.</p>"
              : isBooked
                ? "<p>The meeting has been added to your calendar with a join link. You can manage it from Upcoming Meetings in LegalNote.</p>"
                : "<p>Please propose new times or follow up directly when convenient.</p>"
          }
          ${caseLink}
          <hr style="margin:24px 0;border:none;border-top:1px solid #e5e5e5;" />
          <p style="font-size:12px;color:#666;">Automated notification from LegalNote. Please do not reply to this email.</p>
        </div>
      </div>
    </body>
    </html>
  `;

  try {
    const result = await sendEmail({
      from: "LegalNote™ <support@legalnote.ai>",
      to,
      subject,
      html: emailHtml,
    });
    if (!result.success) {
      console.error("[EMAIL] Booking response notification failed:", result.error);
    }
    return result;
  } catch (error: any) {
    console.error("[EMAIL] Booking response notification exception:", error);
    return { success: false, error: error.message || "Unknown error" };
  }
}

function escapeHtmlPlain(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Generic branded notice for clients — no matter titles or client identifiers in content. */
export async function sendBrandedClientNoticeEmail(params: {
  to: string;
  subject: string;
  heading: string;
  messageHtml: string;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const { to, subject, heading, messageHtml } = params;
  const emailHtml = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      ${legalNoteEmailHeadTags()}
      <title>${escapeHtmlPlain(subject)}</title>
    </head>
    <body style="margin:0;padding:0;background-color:#faf9f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#1a1a1a;">
      <div style="max-width:600px;margin:0 auto;background:#ffffff;">
        ${legalNoteBrandHeaderHtml()}
        <div style="padding:28px 32px 36px;">
          <h1 style="margin:0 0 16px;font-family:Georgia,'Times New Roman',serif;font-size:22px;font-weight:400;color:#3d3028;">${escapeHtmlPlain(heading)}</h1>
          <div style="font-size:15px;line-height:1.55;color:#333333;">${messageHtml}</div>
          <hr style="margin:32px 0;border:none;border-top:1px solid #e8e4df;">
          <p style="margin:0;font-size:12px;color:#8a7d72;">Sent via LegalNote - Meeting to Matter.</p>
        </div>
      </div>
    </body>
    </html>
  `;
  try {
    return await sendEmail({
      from: 'LegalNote™ <support@legalnote.ai>',
      to,
      subject,
      html: emailHtml,
    });
  } catch (error: any) {
    return { success: false, error: error.message || 'Unknown error' };
  }
}

interface SendConsentResponseNotificationParams {
  to: string;
  solicitorName: string;
  clientName: string;
  clientEmail: string;
  responseStatus: string;
  meetingTitle?: string;
  meetingTime?: Date;
  rescheduleNote?: string;
  caseId?: string;
}

export async function sendConsentResponseNotification(params: SendConsentResponseNotificationParams): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const {
    to,
    solicitorName,
    clientName,
    clientEmail,
    responseStatus,
    meetingTitle,
    meetingTime,
    rescheduleNote,
    caseId,
  } = params;

  const baseUrl = process.env.APP_URL?.replace(/\/$/, '') || 'https://legalnote.ai';

  const statusLabel = responseStatus === 'granted' ? 'Consent Granted'
    : responseStatus === 'declined' ? 'Consent Declined'
    : responseStatus === 'reschedule_requested' ? 'Reschedule Requested'
    : responseStatus;

  const statusColor = responseStatus === 'granted' ? '#22c55e'
    : responseStatus === 'declined' ? '#dc2626'
    : '#f59e0b';

  const meetingTimeStr = meetingTime
    ? meetingTime.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) +
      ' at ' + meetingTime.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
    : 'Not specified';

  const caseLink = caseId ? `<a href="${baseUrl}/cases/${caseId}" style="color: #000; text-decoration: underline;">View Case</a>` : '';

  const rescheduleSection = rescheduleNote ? `
    <div style="background: #fef3c7; border-radius: 6px; padding: 16px; margin-top: 16px;">
      <strong>Client's message:</strong>
      <p style="margin: 8px 0 0;">${rescheduleNote.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>
    </div>
  ` : '';

  const emailHtml = `
    <!DOCTYPE html>
    <html>
    <head>
      ${legalNoteEmailHeadTags()}
    </head>
    <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #1a1a1a; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
      <div style="background: white; border-radius: 8px; padding: 0; overflow: hidden; box-shadow: 0 2px 8px rgba(0,0,0,0.08);">
        ${legalNoteBrandHeaderHtml()}
        <div style="padding: 32px;">
        <div style="border-bottom: 2px solid ${statusColor}; padding-bottom: 16px; margin-bottom: 24px;">
          <h1 style="margin: 0; font-size: 24px; font-weight: 600;">Client Consent Response</h1>
        </div>
        <p>Dear ${solicitorName},</p>
        <p>Your client <strong>${clientName}</strong> (${clientEmail}) has responded to your pre-meeting consent request.</p>
        <div style="background: #f8f9fa; border-radius: 6px; padding: 16px; margin: 16px 0;">
          <p style="margin: 0;"><strong>Status:</strong> <span style="color: ${statusColor}; font-weight: 600;">${statusLabel}</span></p>
          ${meetingTitle ? `<p style="margin: 8px 0 0;"><strong>Meeting:</strong> ${meetingTitle}</p>` : ''}
          <p style="margin: 8px 0 0;"><strong>Scheduled:</strong> ${meetingTimeStr}</p>
        </div>
        ${rescheduleSection}
        ${responseStatus === 'declined' ? '<p style="color: #dc2626;"><strong>Note:</strong> No recording will be attempted for this meeting as the client has declined consent.</p>' : ''}
        ${responseStatus === 'reschedule_requested' ? '<p>Please review the client\'s request and send a new meeting time at your convenience.</p>' : ''}
        ${caseLink ? `<p style="margin-top: 24px;">${caseLink}</p>` : ''}
        <hr style="margin: 24px 0; border: none; border-top: 1px solid #e5e5e5;" />
        <p style="font-size: 12px; color: #666;">This is an automated notification from LegalNote. Please do not reply to this email.</p>
        </div>
      </div>
    </body>
    </html>
  `;

  const subject = responseStatus === 'granted'
    ? `Consent Granted: ${clientName} has approved recording`
    : responseStatus === 'declined'
    ? `Consent Declined: ${clientName} has declined recording`
    : `Reschedule Requested: ${clientName} has requested a new time`;

  try {
    const result = await sendEmail({
      from: 'LegalNote™ <support@legalnote.ai>',
      to,
      subject,
      html: emailHtml,
    });

    if (!result.success) {
      console.error('[EMAIL] Error sending consent response notification:', result.error);
    } else {
      console.log('[EMAIL] Consent response notification sent successfully:', result.messageId);
    }

    return result;
  } catch (error: any) {
    console.error('[EMAIL] Exception sending consent response notification:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

export async function sendWaitlistConfirmationEmail(to: string, firstName: string): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const emailHtml = `
    <!DOCTYPE html>
    <html>
    <head>
      ${legalNoteEmailHeadTags()}
      <style>
        body {
          font-family: Georgia, 'Times New Roman', serif;
          line-height: 1.7;
          color: #2d2520;
          max-width: 600px;
          margin: 0 auto;
          padding: 20px;
          background-color: #faf9f7;
        }
        .container {
          background: white;
          border-radius: 8px;
          padding: 0;
          overflow: hidden;
          box-shadow: 0 2px 8px rgba(0,0,0,0.06);
        }
        .content {
          margin-bottom: 24px;
          padding: 0 32px 32px;
        }
        .highlight {
          background: linear-gradient(135deg, #3d3028 0%, #5a4a3a 100%);
          padding: 20px;
          border-radius: 8px;
          margin: 24px 0;
        }
        .highlight-heading {
          color: #f0c8a0;
          font-weight: 700;
          font-size: 16px;
          display: block;
          margin-bottom: 14px;
        }
        .highlight-body {
          color: #ffffff;
          font-size: 15px;
          line-height: 1.7;
        }
        .benefits {
          background: #faf8f5;
          border-left: 3px solid #c97d4d;
          padding: 16px 20px;
          margin: 24px 0;
        }
        .benefits ul {
          margin: 0;
          padding-left: 20px;
        }
        .benefits li {
          margin-bottom: 8px;
          color: #4a3f35;
        }
        .cta-section {
          text-align: center;
          margin: 28px 0;
          padding: 20px;
          background: #fdfcfa;
          border-radius: 8px;
        }
        .cta-button {
          display: inline-block;
          background: #2E221B;
          background-image: linear-gradient(180deg,#3A2B21,#2E221B);
          color: #F1DDB0 !important;
          padding: 12px 24px;
          text-decoration: none;
          border-radius: 999px;
          font-weight: 600;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        }
        .reply-note {
          font-size: 14px;
          color: #6b5d52;
          font-style: italic;
          margin-top: 24px;
        }
        .footer {
          margin-top: 32px;
          padding-top: 16px;
          border-top: 1px solid #e8e4df;
          font-size: 12px;
          color: #8a7d72;
          text-align: center;
        }
      </style>
    </head>
    <body>
      <div class="container">
        ${legalNoteBrandHeaderHtml()}
        <div class="content" style="padding-top:28px;">
          <p>Dear ${firstName},</p>
          
          <p>Thank you for registering your interest in LegalNote. You're now on our early access waitlist.</p>
          
          <div class="highlight">
            <span class="highlight-heading">What happens next?</span>
            <span class="highlight-body">We're carefully onboarding firms during private beta to ensure the highest standards of compliance and data protection. As part of onboarding, we'll help you create contemporaneous attendance notes aligned with SRA expectations from day one. We'll be in touch as soon as we're ready to welcome your practice.</span>
          </div>
          
          <div class="benefits">
            <p style="margin: 0 0 12px 0; font-weight: 600; color: #3d3028;">LegalNote helps your practice:</p>
            <ul>
              <li>Create defensible, contemporaneous attendance notes</li>
              <li>GDPR-compliant consent-first recording with full audit trail</li>
              <li>SRA-defensible records that reduce PI exposure and protect against complaints</li>
              <li>Relieve cognitive fatigue for fee-earners with AI-powered documentation</li>
            </ul>
          </div>
          
          <p class="reply-note">Have a question on how to make your firm's meetings defensible and compliant? Simply reply to this email.</p>
          
          <p>Kind regards,<br><strong>LegalNote Client Support</strong></p>
        
          <div class="footer">
            <p>You received this email because you registered for early access to LegalNote.</p>
            <p>LegalNote\u2122 - Compliance-first legal documentation</p>
            <p>Registered Office: 71-75 Shelton Street, Covent Garden, London, WC2H 9JQ</p>
          </div>
        </div>
      </div>
    </body>
    </html>
  `;

  try {
    const result = await sendEmail({
      from: 'LegalNote\u2122 <support@legalnote.ai>',
      to,
      replyTo: 'support@legalnote.ai',
      headers: {
        'Precedence': 'bulk',
        'X-Entity-Ref-ID': Date.now().toString(),
      },
      subject: 'Welcome to the LegalNote Waitlist',
      html: emailHtml,
    });

    if (!result.success) {
      console.error('[EMAIL] Error sending waitlist confirmation:', result.error);
    } else {
      console.log('[EMAIL] Waitlist confirmation sent successfully:', result.messageId);
    }

    return result;
  } catch (error: any) {
    console.error('[EMAIL] Exception sending waitlist confirmation:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

interface WaitlistAdminNotificationParams {
  email: string;
  firstName?: string | null;
  lastName?: string | null;
  firmName?: string | null;
  firmSize?: string | null;
  role?: string | null;
  source?: string | null;
}

/**
 * Sends a notification email to admin when someone joins the waitlist
 */
export async function sendWaitlistAdminNotification(params: WaitlistAdminNotificationParams): Promise<{ success: boolean; error?: string }> {
  const { email, firstName, lastName, firmName, firmSize, role, source } = params;
  
  // support@ is a Google Workspace alias for the monitored Jazz Dennis inbox.
  // Use the alias only so the same notification is not delivered twice.
  const adminEmails = ['support@legalnote.ai'];
  
  const submittedAt = new Date().toLocaleString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/London'
  });

  const emailHtml = `
    <!DOCTYPE html>
    <html>
    <head>
      ${legalNoteEmailHeadTags()}
      <style>
        body {
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
          line-height: 1.6;
          color: #1a1a1a;
          max-width: 600px;
          margin: 0 auto;
          padding: 20px;
          background-color: #f5f5f5;
        }
        .container {
          background: white;
          border-radius: 8px;
          padding: 24px;
          box-shadow: 0 2px 8px rgba(0,0,0,0.08);
        }
        .header {
          background: linear-gradient(135deg, #c97d4d 0%, #8b5a3c 100%);
          color: white;
          padding: 16px 20px;
          border-radius: 8px 8px 0 0;
          margin: -24px -24px 20px -24px;
        }
        .header h1 {
          margin: 0;
          font-size: 18px;
          font-weight: 600;
        }
        .detail-row {
          display: flex;
          border-bottom: 1px solid #eee;
          padding: 10px 0;
        }
        .detail-row:last-child {
          border-bottom: none;
        }
        .detail-label {
          width: 120px;
          color: #666;
          font-size: 14px;
          flex-shrink: 0;
        }
        .detail-value {
          font-weight: 500;
          font-size: 14px;
          color: #1a1a1a;
        }
        .timestamp {
          font-size: 12px;
          color: #888;
          margin-top: 16px;
          padding-top: 12px;
          border-top: 1px solid #eee;
        }
      </style>
    </head>
    <body>
      <div class="container" style="padding:0;overflow:hidden;">
        ${legalNoteBrandHeaderHtml()}
        <div style="padding:24px;">
        <div style="margin-bottom:20px;">
          <h1 style="margin:0;font-size:18px;font-weight:600;color:#3d3028;">New Early Access Request</h1>
        </div>
        
        <div class="detail-row">
          <span class="detail-label">Email</span>
          <span class="detail-value">${email}</span>
        </div>
        
        ${firstName || lastName ? `
        <div class="detail-row">
          <span class="detail-label">Name</span>
          <span class="detail-value">${[firstName, lastName].filter(Boolean).join(' ')}</span>
        </div>
        ` : ''}
        
        ${firmName ? `
        <div class="detail-row">
          <span class="detail-label">Firm</span>
          <span class="detail-value">${firmName}</span>
        </div>
        ` : ''}
        
        ${firmSize ? `
        <div class="detail-row">
          <span class="detail-label">Firm Size</span>
          <span class="detail-value">${firmSize}</span>
        </div>
        ` : ''}
        
        ${role ? `
        <div class="detail-row">
          <span class="detail-label">Role</span>
          <span class="detail-value">${role}</span>
        </div>
        ` : ''}
        
        ${source ? `
        <div class="detail-row">
          <span class="detail-label">Source</span>
          <span class="detail-value">${source}</span>
        </div>
        ` : ''}
        
        <div class="timestamp">
          Submitted: ${submittedAt} (UK time)
        </div>
        </div>
      </div>
    </body>
    </html>
  `;

  try {
    const result = await sendEmail({
      from: 'LegalNote Waitlist <support@legalnote.ai>',
      to: adminEmails,
      subject: `New Early Access Request: ${firmName || email}`,
      html: emailHtml,
    });

    if (!result.success) {
      console.error('[EMAIL] Error sending admin notification:', result.error);
      return { success: false, error: result.error };
    }

    console.log('[EMAIL] Admin notification sent successfully:', result.messageId);
    return { success: true };
  } catch (error: any) {
    console.error('[EMAIL] Exception sending admin notification to', adminEmails.join(', '), ':', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

/**
 * Sends a lead magnet email for "The Defensible Record". PDF attachment is optional.
 */
export async function sendLeadMagnetEmail(
  to: string, 
  firstName: string = 'there',
  pdfBuffer?: Buffer | null
): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const hasPdf = Boolean(pdfBuffer && pdfBuffer.length > 0);
  const emailHtml = `
    <!DOCTYPE html>
    <html>
    <head>
      ${legalNoteEmailHeadTags()}
      <style>
        body {
          font-family: 'Georgia', serif;
          line-height: 1.7;
          color: #2a1f17;
          max-width: 600px;
          margin: 0 auto;
          padding: 20px;
          background-color: #faf7f4;
        }
        .header {
          background: linear-gradient(135deg, #b4523b 0%, #8b3d2b 100%);
          padding: 30px;
          border-radius: 8px 8px 0 0;
          margin: -20px -20px 30px -20px;
        }
        .header h1 {
          color: #ffffff;
          margin: 0;
          font-size: 24px;
          font-weight: normal;
        }
        .header p {
          color: rgba(255,255,255,0.85);
          margin: 8px 0 0 0;
          font-size: 14px;
        }
        .content {
          background: #ffffff;
          padding: 30px;
          border-radius: 8px;
          border: 1px solid #e8e2dc;
          margin-bottom: 20px;
        }
        h2 {
          color: #2a1f17;
          font-size: 22px;
          margin-top: 0;
          font-weight: normal;
        }
        .guide-box {
          background: #faf7f4;
          border-left: 4px solid #b4523b;
          padding: 20px;
          margin: 25px 0;
        }
        .guide-box h3 {
          color: #b4523b;
          margin: 0 0 10px 0;
          font-size: 16px;
        }
        .guide-box ul {
          margin: 0;
          padding-left: 20px;
          color: #5a4a3f;
        }
        .guide-box li {
          margin-bottom: 8px;
        }
        .cta-button {
          display: inline-block;
          background: #2E221B;
          background-image: linear-gradient(180deg,#3A2B21,#2E221B);
          color: #F1DDB0 !important;
          padding: 14px 32px;
          text-decoration: none;
          border-radius: 999px;
          font-weight: 500;
          margin: 20px 0;
        }
        .footer {
          text-align: center;
          color: #8a7a6f;
          font-size: 12px;
          margin-top: 30px;
          padding-top: 20px;
          border-top: 1px solid #e8e2dc;
        }
        .footer a {
          color: #b4523b;
          text-decoration: none;
        }
      </style>
    </head>
    <body>
      ${legalNoteBrandHeaderHtml()}
      <div class="content" style="margin-top:0;border-radius:0 0 8px 8px;">
        <h2>Hello ${firstName},</h2>
        
        <p>Thank you for your interest in creating better legal documentation.${hasPdf ? ' Your guide is attached to this email.' : ''}</p>
        
        <div class="guide-box">
          <h3>The Defensible Record</h3>
          <p style="margin: 0 0 12px 0; color: #5a4a3f;">A Solicitor's Guide to Creating Contemporaneous Evidence</p>
          <ul>
            <li>What makes a file note "defensible" in an SRA complaint</li>
            <li>The 3 elements every attendance note needs</li>
            <li>Common documentation gaps that expose firms to PI claims</li>
            <li>Sample attendance note template</li>
          </ul>
        </div>
        
        <p>This guide covers the practical frameworks solicitors need to create documentation that protects both the firm and its clients.</p>
        
        <p>When you're ready to automate this process, LegalNote captures consent, transcribes meetings with speaker identification, and generates professional attendance notes automatically.</p>
        
        <a href="https://legalnote.ai" class="cta-button">Learn More About LegalNote</a>
        
        <p style="margin-top: 30px;">Best regards,<br>The LegalNote Team</p>
      </div>
      
      <div class="footer">
        <p>LegalNote | Professional Legal Documentation<br>
        <a href="https://legalnote.ai">legalnote.ai</a></p>
        <p style="margin-top: 15px; font-size: 11px;">You received this email because you requested our free guide. We won't send marketing emails unless you opted in.</p>
      </div>
    </body>
    </html>
  `;

  try {
    const result = await sendEmail({
      from: 'LegalNote™ <support@legalnote.ai>',
      to,
      replyTo: 'support@legalnote.ai',
      headers: {
        'Precedence': 'bulk',
        'X-Entity-Ref-ID': Date.now().toString(),
      },
      subject: 'Your Guide: The Defensible Record',
      html: emailHtml,
    });

    if (!result.success) {
      console.error('[EMAIL] Error sending lead magnet:', result.error);
    } else {
      console.log('[EMAIL] Lead magnet sent successfully:', result.messageId);
    }

    return result;
  } catch (error: any) {
    console.error('[EMAIL] Exception sending lead magnet:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

/**
 * @deprecated DPA 11.2 — document body must never be emailed.
 * Client care letters are delivered via secure share link only
 * (`POST /api/cases/:id/send-client-care-letter` → `sendCaseEmail`).
 * This body-email path is retained as a hard failure so any residual
 * caller cannot silently reintroduce privileged content in email.
 */
export async function sendClientCareLetterEmail(_params: {
  to: string;
  clientName: string;
  firmName: string;
  letterContent: string;
  matterReference?: string;
  firmEmail?: string;
  firmPhone?: string;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  console.error(
    "[EMAIL] sendClientCareLetterEmail blocked: document body email is prohibited (DPA 11.2). Use share-link delivery."
  );
  return {
    success: false,
    error:
      "Client care letters cannot be sent as email body content. Use the secure share-link delivery path.",
  };
}

interface SendAcknowledgementRequestParams {
  to: string;
  clientName: string;
  caseTitle: string;
  matterReference?: string;
  token: string;
  documentLabel?: string;
  firmProfile?: {
    firmName: string;
    phone?: string;
    email?: string;
  };
}

/**
 * Sends a document acknowledgement request email with a secure one-time link
 * (Client Letter or Client Care Letter).
 */
export async function sendAcknowledgementRequestEmail(
  params: SendAcknowledgementRequestParams
): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const {
    to,
    clientName,
    caseTitle,
    matterReference,
    token,
    documentLabel = "Client Care Letter",
    firmProfile,
  } = params;

  const baseUrl = process.env.APP_URL?.replace(/\/$/, '') || 'https://legalnote.ai';
  const acknowledgeUrl = `${baseUrl}/acknowledge/${token}`;

  const sender = clientFacingSender({ firmName: firmProfile?.firmName });
  const firmName = firmProfile?.firmName?.trim() || "";
  const portalLabel = firmName
    ? `${escapeHtml(firmName)} · Secure Document Portal`
    : "Secure Document Portal";
  const footerName = firmName ? escapeHtml(firmName) : escapeHtml(sender.capitalised);
  const isCareLetter = documentLabel === "Client Care Letter";
  const noticeWhy = isCareLetter
    ? "SRA regulations require us to confirm that our clients have received and understood the terms of our engagement. Your acknowledgement creates a secure record for your protection as well as ours."
    : `${escapeHtml(sender.capitalised)} has asked you to confirm that you have received and read this letter. Your acknowledgement creates a secure record for your protection as well as theirs.`;

  const emailHtml = `
    <!DOCTYPE html>
    <html>
    <head>
      ${legalNoteEmailHeadTags()}
      <style>
        body { font-family: 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 0; }
        .header { background: linear-gradient(135deg, #1a1a2e 0%, #16213e 100%); padding: 32px 40px; }
        .header h1 { color: #fff; margin: 0; font-size: 20px; font-weight: 600; letter-spacing: -0.3px; }
        .header p { color: rgba(255,255,255,0.7); margin: 6px 0 0; font-size: 13px; }
        .content { padding: 36px 40px; background: #fff; }
        .content h2 { font-size: 18px; margin: 0 0 8px; color: #1a1a2e; }
        .content p { margin: 0 0 16px; color: #555; font-size: 14px; }
        .cta-btn { display: inline-block; background: #2E221B; background-image: linear-gradient(180deg,#3A2B21,#2E221B); color: #F1DDB0 !important; padding: 14px 28px; border-radius: 999px; text-decoration: none; font-weight: 600; font-size: 15px; margin: 8px 0 24px; }
        .notice { background: #f8f6f3; border-left: 3px solid #c0552a; padding: 14px 18px; border-radius: 0 6px 6px 0; font-size: 13px; color: #555; margin: 24px 0 0; }
        .footer { padding: 20px 40px; background: #f5f5f5; font-size: 12px; color: #888; border-top: 1px solid #e8e8e8; }
        .url-fallback { word-break: break-all; color: #888; font-size: 12px; margin-top: 12px; }
      </style>
    </head>
    <body>
      ${legalNoteBrandHeaderHtml()}
      <div class="content" style="padding:36px 40px;background:#fff;">
        <p style="margin:0 0 8px;font-size:13px;color:#8a7d72;text-transform:uppercase;letter-spacing:0.06em;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">${portalLabel}</p>
        <h2>Your ${documentLabel} is ready</h2>
        <p>Dear ${clientName},</p>
        <p>We have prepared your ${documentLabel} in connection with the matter: <strong>${caseTitle}</strong>.${matterReference ? ` (Ref: ${matterReference})` : ''}</p>
        <p>Please click the button below to read your letter and confirm that you have received and understood its contents.</p>
        <a href="${acknowledgeUrl}" class="cta-btn">Read &amp; Acknowledge Letter</a>
        <p>This is a one-time secure link. It will remain active until you have confirmed acknowledgement.</p>
        <div class="notice">
          <strong>Why are we asking you to do this?</strong><br>
          ${noticeWhy}
        </div>
        <p class="url-fallback">If the button does not work, copy and paste this link into your browser:<br>${acknowledgeUrl}</p>
      </div>
      <div class="footer">
        <p>${footerName}${firmProfile?.phone ? ` &bull; ${firmProfile.phone}` : ''}${firmProfile?.email ? ` &bull; ${firmProfile.email}` : ''}</p>
        <p>This email was sent to ${to}. If you believe you received this in error, please contact us immediately.</p>
      </div>
    </body>
    </html>
  `;

  try {
    const result = await sendEmail({
      from: 'LegalNote <noreply@legalnote.ai>',
      to,
      subject: `Action required: Please acknowledge your ${documentLabel} - ${caseTitle}`,
      html: emailHtml,
    });

    if (!result.success) {
      console.error('[EMAIL] Error sending acknowledgement request:', result.error);
    } else {
      console.log('[EMAIL] Acknowledgement request sent successfully:', result.messageId);
    }

    return result;
  } catch (error: any) {
    console.error('[EMAIL] Exception sending acknowledgement request:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

export async function sendRiskDigestEmail(params: {
  to: string;
  firmName: string;
  digest: FirmRiskDigest;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const { to, firmName, digest } = params;

  const rowStyle = 'padding: 10px 0; border-bottom: 1px solid #f0ede8;';
  const badgeStyle = (color: string) => `display:inline-block; padding:2px 8px; border-radius:3px; background:${color}; color:#fff; font-size:12px; font-weight:600;`;

  const overdueSection = digest.overdueUndertakings.length > 0 ? `
    <h3 style="color:#c0392b; margin:20px 0 10px;">Overdue Undertakings (${digest.overdueUndertakings.length})</h3>
    <table style="width:100%; border-collapse:collapse;">
      ${digest.overdueUndertakings.map(u => `
        <tr style="${rowStyle}">
          <td style="padding-right:12px;"><strong>${u.caseTitle}</strong><br/><span style="color:#666; font-size:13px;">${u.wording.slice(0, 120)}${u.wording.length > 120 ? '...' : ''}</span></td>
          <td style="white-space:nowrap; text-align:right;"><span style="${badgeStyle('#c0392b')}">${u.daysOverdue}d overdue</span></td>
        </tr>`).join('')}
    </table>` : '';

  const upcomingSection = digest.upcomingUndertakings.length > 0 ? `
    <h3 style="color:#d68910; margin:20px 0 10px;">Upcoming Undertakings - Next 7 Days (${digest.upcomingUndertakings.length})</h3>
    <table style="width:100%; border-collapse:collapse;">
      ${digest.upcomingUndertakings.map(u => `
        <tr style="${rowStyle}">
          <td><strong>${u.caseTitle}</strong><br/><span style="color:#666; font-size:13px;">${u.wording.slice(0, 120)}${u.wording.length > 120 ? '...' : ''}</span></td>
          <td style="white-space:nowrap; text-align:right;"><span style="${badgeStyle('#d68910')}">${u.daysUntil}d</span></td>
        </tr>`).join('')}
    </table>` : '';

  const amlSection = digest.highAmlCases.length > 0 ? `
    <h3 style="color:#884ea0; margin:20px 0 10px;">High/Medium AML Risk - No Recent Review (${digest.highAmlCases.length})</h3>
    <table style="width:100%; border-collapse:collapse;">
      ${digest.highAmlCases.map(c => `
        <tr style="${rowStyle}">
          <td><strong>${c.title}</strong>${c.clientName ? ` &mdash; ${c.clientName}` : ''}</td>
          <td style="white-space:nowrap; text-align:right;"><span style="${badgeStyle(c.riskLevel === 'high' ? '#c0392b' : '#d68910')}">${c.riskLevel.toUpperCase()}</span></td>
        </tr>`).join('')}
    </table>` : '';

  const cclSection = digest.unacknowledgedLetters.length > 0 ? `
    <h3 style="color:#1a5276; margin:20px 0 10px;">Unacknowledged Client Care Letters (${digest.unacknowledgedLetters.length})</h3>
    <table style="width:100%; border-collapse:collapse;">
      ${digest.unacknowledgedLetters.map(l => `
        <tr style="${rowStyle}">
          <td><strong>${l.caseTitle}</strong>${l.clientName ? ` &mdash; ${l.clientName}` : ''}</td>
          <td style="white-space:nowrap; text-align:right; color:#666; font-size:13px;">Sent ${new Date(l.sentAt).toLocaleDateString('en-GB')}</td>
        </tr>`).join('')}
    </table>` : '';

  const docSection = digest.missingSessions.length > 0 ? `
    <h3 style="color:#117a65; margin:20px 0 10px;">Matters With Undocumented Sessions (${digest.missingSessions.length})</h3>
    <table style="width:100%; border-collapse:collapse;">
      ${digest.missingSessions.map(m => `
        <tr style="${rowStyle}">
          <td><strong>${m.caseTitle}</strong></td>
          <td style="white-space:nowrap; text-align:right; color:#666; font-size:13px;">${m.documentedSessions}/${m.completedSessions} documented</td>
        </tr>`).join('')}
    </table>` : '';

  const allClear = digest.totalIssues === 0 ? '<p style="color:#117a65; font-weight:600;">No outstanding compliance issues this week.</p>' : '';

  const emailHtml = `
    <!DOCTYPE html>
    <html>
    <head>${legalNoteEmailHeadTags()}<title>Weekly Risk Digest</title></head>
    <body style="font-family: Georgia, serif; max-width: 680px; margin: 0 auto; padding: 32px 24px; color: #1a1a1a; background: #fafaf8;">
      ${legalNoteBrandHeaderHtml()}
      <div style="border-bottom: 3px solid #8b4513; padding: 20px 0; margin-bottom: 28px;">
        <p style="color:#8b4513; font-size:12px; text-transform:uppercase; letter-spacing:1px; margin:0 0 6px;">Weekly Risk Digest</p>
        <h1 style="margin:0; font-size:22px; font-weight:700;">${firmName}</h1>
        <p style="margin:6px 0 0; color:#666; font-size:13px;">Week ending ${new Date(digest.generatedAt).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
      </div>

      <div style="background:#f5f0ea; border-radius:6px; padding:16px 20px; margin-bottom:24px;">
        <strong style="font-size:16px;">${digest.totalIssues} item${digest.totalIssues !== 1 ? 's' : ''} requiring attention</strong>
        ${digest.totalIssues === 0 ? ' &mdash; all clear this week.' : ''}
      </div>

      ${allClear}
      ${overdueSection}
      ${upcomingSection}
      ${amlSection}
      ${cclSection}
      ${docSection}

      <div style="margin-top:36px; padding-top:20px; border-top:1px solid #e8e0d8; color:#999; font-size:12px;">
        <p>This digest was produced by LegalNote. Log in to your dashboard to take action on these items.</p>
        <p>${firmName}</p>
      </div>
    </body>
    </html>
  `;

  try {
    const result = await sendEmail({
      from: 'LegalNote Compliance <noreply@legalnote.ai>',
      to,
      subject: `Weekly Risk Digest - ${digest.totalIssues} item${digest.totalIssues !== 1 ? 's' : ''} - ${firmName}`,
      html: emailHtml,
    });

    if (!result.success) {
      console.error('[EMAIL] Error sending risk digest:', result.error);
    } else {
      console.log('[EMAIL] Risk digest sent successfully:', result.messageId);
    }

    return result;
  } catch (error: any) {
    console.error('[EMAIL] Exception sending risk digest:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

interface SendInvitationEmailParams {
  to: string;
  invitingUserName: string;
  firmName: string;
  suggestedRole?: string | null;
  inviteToken: string;
}

/**
 * Sends a team invitation email to a prospective team member
 */
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function sendInvitationEmail(params: SendInvitationEmailParams): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const { to, invitingUserName, firmName, suggestedRole, inviteToken } = params;

  const baseUrl = process.env.APP_URL?.replace(/\/$/, '') || 'https://legalnote.ai';

  const acceptUrl = `${baseUrl}/invite/accept/${inviteToken}`;

  const safeInvitingName = escapeHtml(invitingUserName);
  const safeFirmName = escapeHtml(firmName);
  const safeRole = suggestedRole ? escapeHtml(suggestedRole) : null;
  const safeEmail = escapeHtml(to);

  const roleText = safeRole ? `<p>You have been invited to join as: <strong>${safeRole}</strong></p>` : '';

  const emailHtml = `
    <!DOCTYPE html>
    <html>
    <head>
      ${legalNoteEmailHeadTags()}
      <style>
        body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; margin: 0; padding: 0; background: #f5f5f5; }
        .container { max-width: 600px; margin: 40px auto; background: #fff; border-radius: 8px; overflow: hidden; box-shadow: 0 2px 8px rgba(0,0,0,0.08); }
        .body { padding: 32px; }
        .cta-btn { display: inline-block; background: #2E221B; background-image: linear-gradient(180deg,#3A2B21,#2E221B); color: #F1DDB0 !important; text-decoration: none; padding: 14px 28px; border-radius: 999px; font-weight: 600; font-size: 15px; margin: 24px 0; }
        .notice { background: #faf8f5; border-radius: 6px; padding: 16px; margin-top: 24px; font-size: 13px; color: #555; }
        .url-fallback { font-size: 12px; color: #888; word-break: break-all; margin-top: 16px; }
        .footer { padding: 20px 32px; background: #f8f8f8; border-top: 1px solid #eee; font-size: 12px; color: #999; text-align: center; }
      </style>
    </head>
    <body>
      <div class="container">
        ${legalNoteBrandHeaderHtml()}
        <div style="padding: 24px 32px; border-bottom: 1px solid #e8e4df; text-align: center;">
          <p style="margin: 0; font-size: 14px; color: #8a7d72; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">Team Invitation</p>
        </div>
        <div class="body">
          <p>Hello,</p>
          <p><strong>${safeInvitingName}</strong> has invited you to join <strong>${safeFirmName}</strong> on LegalNote, the UK law firm compliance and case management platform.</p>
          ${roleText}
          <p>Click the button below to accept the invitation and set up your account. Once accepted, a firm administrator will activate your account before you gain full access.</p>
          <a href="${acceptUrl}" class="cta-btn">Accept Invitation</a>
          <div class="notice">
            <strong>This invitation expires in 7 days.</strong><br>
            If you were not expecting this invitation, you can safely ignore this email. No account will be created without your action.
          </div>
          <p class="url-fallback">If the button does not work, copy and paste this link into your browser:<br>${acceptUrl}</p>
        </div>
        <div class="footer">
          <p>${safeFirmName} via LegalNote &bull; legalnote.app</p>
          <p>This email was sent to ${safeEmail}. If you believe you received this in error, please disregard it.</p>
        </div>
      </div>
    </body>
    </html>
  `;

  try {
    const result = await sendEmail({
      from: 'LegalNote <invitations@legalnote.ai>',
      to,
      replyTo: 'support@legalnote.ai',
      subject: `You have been invited to join ${firmName} on LegalNote`,
      html: emailHtml,
    });

    if (!result.success) {
      console.error('[EMAIL] Error sending invitation email:', result.error);
    } else {
      console.log('[EMAIL] Invitation email sent successfully:', result.messageId);
    }

    return result;
  } catch (error: any) {
    console.error('[EMAIL] Exception sending invitation email:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

function formatMeetingPlatformLabel(platform?: string | null): string | null {
  if (!platform) return null;
  const key = platform.toLowerCase();
  if (key === 'meet') return 'Google Meet';
  if (key === 'teams') return 'Microsoft Teams';
  if (key === 'zoom') return 'Zoom';
  if (key === 'webex') return 'Webex';
  return platform;
}

function formatMeetingWhenUk(startTime: Date): string {
  return startTime.toLocaleString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/London',
  });
}

interface SendMeetingInviteConfirmationEmailParams {
  to: string;
  recipientName?: string;
  meetingTitle: string;
  startTime: Date;
  endTime?: Date | null;
  meetingUrl: string;
  meetingPlatform?: string | null;
  /** When true, copy reflects a reschedule rather than a new invite */
  isReschedule?: boolean;
  firmName?: string | null;
  firmLogoUrl?: string | null;
}

/**
 * Sends an invitee-facing LegalNote confirmation with the join link.
 * Complements the calendar-provider invite so clients always receive a usable URL.
 */
export async function sendMeetingInviteConfirmationEmail(
  params: SendMeetingInviteConfirmationEmailParams
): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const {
    to,
    recipientName,
    meetingTitle,
    startTime,
    endTime,
    meetingUrl,
    meetingPlatform,
    isReschedule = false,
    firmName,
    firmLogoUrl,
  } = params;

  let safeJoinUrl: string;
  try {
    const parsed = new URL(meetingUrl.trim());
    if (parsed.protocol !== 'https:') {
      return { success: false, error: 'Meeting join URL must be https' };
    }
    safeJoinUrl = parsed.href;
  } catch {
    return { success: false, error: 'Invalid meeting join URL' };
  }

  const safeName = escapeHtml(publicFacingDisplayName(recipientName) || 'there');
  const safeTitle = escapeHtml(meetingTitle);
  const platformLabel = formatMeetingPlatformLabel(meetingPlatform);
  const safePlatform = platformLabel ? escapeHtml(platformLabel) : null;
  const when = formatMeetingWhenUk(startTime);
  const endWhen =
    endTime && !isNaN(endTime.getTime())
      ? endTime.toLocaleTimeString('en-GB', {
          hour: '2-digit',
          minute: '2-digit',
          timeZone: 'Europe/London',
        })
      : null;

  const subject = isReschedule
    ? `Meeting rescheduled: ${meetingTitle}`
    : `Meeting confirmed: ${meetingTitle}`;
  const heading = isReschedule ? 'Meeting rescheduled' : 'Meeting confirmation';
  const intro = isReschedule
    ? 'Your meeting has been rescheduled. Details and the join link are below.'
    : 'You have been invited to a meeting. Details and the join link are below.';

  const emailHtml = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      ${legalNoteEmailHeadTags()}
      <title>${escapeHtml(subject)}</title>
    </head>
    <body style="margin:0;padding:0;background-color:#faf9f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#1a1a1a;">
      <div style="max-width:600px;margin:0 auto;background:#ffffff;">
        ${firmBrandedEmailHeaderHtml({ firmName, logoUrl: firmLogoUrl })}
        <div style="padding:28px 32px 36px;">
          <h1 style="margin:0 0 8px;font-family:Georgia,'Times New Roman',serif;font-size:22px;font-weight:400;color:#3d3028;">${heading}</h1>
          <p style="margin:0 0 20px;font-size:15px;line-height:1.55;color:#4a3f35;">Hi ${safeName},</p>
          <p style="margin:0 0 20px;font-size:15px;line-height:1.55;color:#4a3f35;">${intro}</p>
          <div style="background:#faf8f5;border:1px solid #e8e4df;border-radius:8px;padding:16px 18px;margin:0 0 24px;">
            <p style="margin:0 0 8px;font-size:15px;color:#3d3028;"><strong>${safeTitle}</strong></p>
            <p style="margin:0;font-size:14px;color:#555555;">${escapeHtml(when)} (UK time)${endWhen ? ` to ${escapeHtml(endWhen)}` : ''}</p>
            ${safePlatform ? `<p style="margin:8px 0 0;font-size:14px;color:#555555;">Platform: ${safePlatform}</p>` : ''}
          </div>
          <p style="margin:0 0 24px;">
            <a href="${escapeHtml(safeJoinUrl)}" style="display:inline-block;background:#2E221B;background-image:linear-gradient(180deg,#3A2B21,#2E221B);color:#F1DDB0;text-decoration:none;padding:12px 24px;border-radius:999px;font-weight:600;font-size:15px;">
              Join meeting${safePlatform ? ` (${safePlatform})` : ''}
            </a>
          </p>
          <p style="margin:0 0 8px;font-size:12px;color:#8a7d72;">If the button does not work, copy this link into your browser:</p>
          <p style="margin:0;font-size:12px;color:#555555;word-break:break-all;">
            <a href="${escapeHtml(safeJoinUrl)}" style="color:#6B4E2E;">${escapeHtml(safeJoinUrl)}</a>
          </p>
          <hr style="margin:32px 0;border:none;border-top:1px solid #e8e4df;">
          <p style="margin:0;font-size:12px;color:#8a7d72;">Sent via LegalNote - Meeting to Matter. A calendar invitation may also arrive from ${firmName?.trim() ? `${escapeHtml(firmName.trim())}'s` : "the organiser's"} calendar provider.</p>
        </div>
      </div>
    </body>
    </html>
  `;

  try {
    const result = await sendEmail({
      from: 'LegalNote™ <support@legalnote.ai>',
      to,
      subject,
      html: emailHtml,
    });

    if (!result.success) {
      console.error('[EMAIL] Failed to send meeting invite confirmation:', result.error);
    } else {
      console.log('[EMAIL] Meeting invite confirmation sent:', result.messageId);
    }

    return result;
  } catch (error: any) {
    console.error('[EMAIL] Exception sending meeting invite confirmation:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

interface SendMeetingReminderEmailParams {
  to: string;
  recipientName?: string;
  meetingTitle: string;
  startTime: Date;
  minutesBefore: 30 | 10;
  meetingUrl?: string;
  meetingPlatform?: string;
  caseTitle?: string;
}

/**
 * Sends a solicitor-facing reminder email 30 or 10 minutes before a synced calendar meeting.
 */
export async function sendMeetingReminderEmail(
  params: SendMeetingReminderEmailParams
): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const {
    to,
    recipientName,
    meetingTitle,
    startTime,
    minutesBefore,
    meetingUrl,
    meetingPlatform,
    caseTitle,
  } = params;

  const baseUrl = process.env.APP_URL?.replace(/\/$/, '') || 'https://legalnote.ai';
  const safeName = escapeHtml(publicFacingDisplayName(recipientName) || 'there');
  const safeTitle = escapeHtml(meetingTitle);
  const safeCase = caseTitle ? escapeHtml(caseTitle) : null;
  const safePlatform = meetingPlatform ? escapeHtml(meetingPlatform) : null;
  const when = startTime.toLocaleString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/London',
  });
  const subject = `Meeting in ${minutesBefore} minutes: ${meetingTitle}`;

  const joinBlock = meetingUrl
    ? `<p style="margin: 24px 0;"><a href="${escapeHtml(meetingUrl)}" style="display:inline-block;background:#2E221B;background-image:linear-gradient(180deg,#3A2B21,#2E221B);color:#F1DDB0;text-decoration:none;padding:12px 24px;border-radius:999px;font-weight:600;">Join meeting${safePlatform ? ` (${safePlatform})` : ''}</a></p>
       <p style="font-size:12px;color:#888;word-break:break-all;">${escapeHtml(meetingUrl)}</p>`
    : `<p style="color:#666;">No meeting link is stored yet - open LegalNote to add or check the calendar invite.</p>`;

  const emailHtml = `
    <!DOCTYPE html>
    <html>
    <head>${legalNoteEmailHeadTags()}</head>
    <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; margin: 0; padding: 0; background: #f5f5f5;">
      <div style="max-width: 600px; margin: 40px auto; background: #fff; border-radius: 8px; overflow: hidden;">
        ${legalNoteBrandHeaderHtml()}
        <div style="padding: 28px 32px; border-bottom: 1px solid #e8e4df;">
          <h1 style="margin: 0; font-size: 22px; color: #3d3028;">Meeting reminder</h1>
          <p style="margin: 8px 0 0; color: #8a7d72; font-size: 14px;">Starts in ${minutesBefore} minutes</p>
        </div>
        <div style="padding: 32px;">
          <p>Hi ${safeName},</p>
          <p>This is a reminder that the following meeting from your LegalNote Upcoming Meetings list starts soon:</p>
          <div style="background: #f0f4f8; border-radius: 6px; padding: 16px; margin: 20px 0;">
            <p style="margin: 0 0 8px;"><strong>${safeTitle}</strong></p>
            <p style="margin: 0; color: #555;">${escapeHtml(when)} (UK time)</p>
            ${safeCase ? `<p style="margin: 8px 0 0; color: #555;">Matter: ${safeCase}</p>` : ''}
          </div>
          ${joinBlock}
          <p style="margin-top: 24px;"><a href="${baseUrl}/" style="color: #6B4E2E;">Open LegalNote dashboard</a></p>
        </div>
        <div style="padding: 16px 32px; background: #f8f8f8; font-size: 12px; color: #999; text-align: center;">
          You received this because the meeting is synced in LegalNote Upcoming Meetings.
        </div>
      </div>
    </body>
    </html>
  `;

  try {
    const result = await sendEmail({
      from: 'LegalNote <noreply@legalnote.ai>',
      to,
      subject,
      html: emailHtml,
    });

    if (!result.success) {
      console.error('[EMAIL] Failed to send meeting reminder:', result.error);
    } else {
      console.log('[EMAIL] Meeting reminder sent:', result.messageId, `(${minutesBefore}m)`);
    }

    return result;
  } catch (error: any) {
    console.error('[EMAIL] Exception sending meeting reminder:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

/** Firm-branded email header when logo/name available; falls back to LegalNote. */
export function firmBrandedEmailHeaderHtml(params: {
  firmName?: string | null;
  logoUrl?: string | null;
}): string {
  const firmName = params.firmName?.trim();
  const logoUrl = params.logoUrl?.trim();
  if (firmName && logoUrl) {
    const safeName = escapeHtml(firmName);
    const safeLogo = escapeHtml(logoUrl);
    return `
      <div style="text-align:center;padding:28px 24px 20px;background-color:#FBF8F3;border-bottom:1px solid #E8DFD0;">
        <img src="${safeLogo}" alt="${safeName}" width="160" height="48" style="display:block;margin:0 auto;max-width:160px;max-height:48px;height:auto;border:0;" />
        <p style="margin:12px 0 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:13px;color:#6B5A4C !important;">${safeName}</p>
      </div>
    `;
  }
  if (firmName) {
    return `
      <div style="text-align:center;padding:28px 24px 20px;background-color:#FBF8F3;border-bottom:1px solid #E8DFD0;">
        <p style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:18px;font-weight:600;color:#2E221B !important;">${escapeHtml(firmName)}</p>
      </div>
    `;
  }
  return legalNoteBrandHeaderHtml();
}

/** Firm-branded header as a table row; falls back to LegalNote. */
export function firmBrandedEmailHeaderTableRow(params: {
  firmName?: string | null;
  logoUrl?: string | null;
}): string {
  const firmName = params.firmName?.trim();
  const logoUrl = params.logoUrl?.trim();
  if (firmName && logoUrl) {
    const safeName = escapeHtml(firmName);
    const safeLogo = escapeHtml(logoUrl);
    return `
      <tr>
        <td align="center" style="background-color:#FBF8F3;padding:28px 24px 20px;border-bottom:1px solid #E8DFD0;">
          <img src="${safeLogo}" alt="${safeName}" width="160" height="48" style="display:block;margin:0 auto;max-width:160px;max-height:48px;height:auto;border:0;" />
          <p style="margin:12px 0 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:13px;color:#6B5A4C !important;">${safeName}</p>
        </td>
      </tr>
    `;
  }
  if (firmName) {
    return `
      <tr>
        <td align="center" style="background-color:#FBF8F3;padding:28px 24px 20px;border-bottom:1px solid #E8DFD0;">
          <p style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:18px;font-weight:600;color:#2E221B !important;">${escapeHtml(firmName)}</p>
        </td>
      </tr>
    `;
  }
  return legalNoteBrandHeaderTableRow();
}

interface SendClientMeetingReminderEmailParams {
  to: string;
  clientName?: string;
  meetingTitle: string;
  startTime: Date;
  kind: 30 | 10;
  meetingUrl: string;
  meetingPlatform?: string;
  firmName?: string | null;
  firmLogoUrl?: string | null;
}

/** Client-facing meeting reminder with join button (GDPR-minimal — no matter title). */
export async function sendClientMeetingReminderEmail(
  params: SendClientMeetingReminderEmailParams,
): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const {
    to,
    clientName,
    meetingTitle,
    startTime,
    kind,
    meetingUrl,
    meetingPlatform,
    firmName,
    firmLogoUrl,
  } = params;

  const safeName = escapeHtml(publicFacingDisplayName(clientName) || 'there');
  const safeTitle = escapeHtml(meetingTitle);
  const safePlatform = meetingPlatform ? escapeHtml(meetingPlatform) : null;
  const when = startTime.toLocaleString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/London',
  });

  const subject = `Your meeting starts in ${kind} minutes`;
  const intro = `<p>Your meeting starts in about ${kind} minutes.</p>`;
  const joinLabel = 'Join meeting';

  const emailHtml = `
    <!DOCTYPE html>
    <html>
    <head>${legalNoteEmailHeadTags()}</head>
    <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; margin: 0; padding: 0; background: #f5f5f5;">
      <div style="max-width: 600px; margin: 40px auto; background: #fff; border-radius: 8px; overflow: hidden;">
        ${firmBrandedEmailHeaderHtml({ firmName, logoUrl: firmLogoUrl })}
        <div style="padding: 28px 32px; border-bottom: 1px solid #e8e4df;">
          <h1 style="margin: 0; font-size: 22px; color: #3d3028;">Reminder</h1>
          <p style="margin: 8px 0 0; color: #8a7d72; font-size: 14px;">Starts in ${kind} minutes</p>
        </div>
        <div style="padding: 32px;">
          <p>Hi ${safeName},</p>
          ${intro}
          <div style="background: #f0f4f8; border-radius: 6px; padding: 16px; margin: 20px 0;">
            <p style="margin: 0 0 8px;"><strong>${safeTitle}</strong></p>
            <p style="margin: 0; color: #555;">${escapeHtml(when)} (UK time)</p>
          </div>
          <p style="margin: 24px 0;"><a href="${escapeHtml(meetingUrl)}" style="display:inline-block;background:#2E221B;background-image:linear-gradient(180deg,#3A2B21,#2E221B);color:#F1DDB0;text-decoration:none;padding:14px 28px;border-radius:999px;font-weight:600;font-size:16px;">${joinLabel}${safePlatform ? ` (${safePlatform})` : ''}</a></p>
          <p style="font-size:12px;color:#888;word-break:break-all;">${escapeHtml(meetingUrl)}</p>
        </div>
        <div style="padding: 16px 32px; background: #f8f8f8; font-size: 12px; color: #999; text-align: center;">
          Secured by LegalNote
        </div>
      </div>
    </body>
    </html>
  `;

  try {
    const fromName = firmName?.trim() || 'LegalNote';
    const result = await sendEmail({
      from: `${fromName} via LegalNote <noreply@legalnote.ai>`,
      to,
      subject,
      html: emailHtml,
    });
    if (!result.success) {
      console.error('[EMAIL] Failed to send client meeting reminder:', result.error);
    } else {
      console.log('[EMAIL] Client meeting reminder sent:', result.messageId, kind);
    }
    return result;
  } catch (error: any) {
    console.error('[EMAIL] Exception sending client meeting reminder:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

function escapeHtmlEmail(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getLegalNoteEmailBaseUrl(): string {
  return process.env.APP_URL?.replace(/\/$/, '') || 'https://legalnote.ai';
}

/**
 * Shared LegalNote platform shell — wordmark header, warm brand palette, registered-office footer.
 * Used for DPA, support, waitlist-style emails, and other outbound correspondence.
 */
export function wrapLegalNoteBrandedEmail(opts: {
  eyebrow: string;
  bodyHtml: string;
  footerNote: string;
}): string {
  return `
    <!DOCTYPE html>
    <html>
    <head>
      ${legalNoteEmailHeadTags()}
      <style>
        body {
          font-family: Georgia, 'Times New Roman', serif;
          line-height: 1.7;
          color: #2d2520;
          max-width: 600px;
          margin: 0 auto;
          padding: 20px;
          background-color: #faf9f7;
        }
        .container {
          background: #ffffff;
          border-radius: 8px;
          padding: 0;
          overflow: hidden;
          box-shadow: 0 2px 8px rgba(0,0,0,0.06);
        }
        .eyebrow {
          margin: 16px 0 0;
          text-align: center;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
          font-size: 12px;
          font-weight: 600;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          color: #8a7d72;
        }
        .content {
          padding: 8px 32px 32px;
        }
        .content h2 {
          font-size: 20px;
          margin: 0 0 16px;
          color: #3d3028;
          font-weight: 600;
        }
        .content p {
          margin: 0 0 16px;
          color: #4a3f35;
          font-size: 15px;
        }
        .cta-btn {
          display: inline-block;
          background: #c97d4d;
          color: #ffffff !important;
          padding: 12px 24px;
          border-radius: 6px;
          text-decoration: none;
          font-weight: 600;
          font-size: 15px;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
          margin: 8px 8px 8px 0;
        }
        .cta-btn-secondary {
          background: #3d3028;
        }
        .notice {
          background: #faf8f5;
          border-left: 3px solid #c97d4d;
          padding: 14px 18px;
          margin: 24px 0 0;
          font-size: 13px;
          color: #4a3f35;
        }
        .meta {
          background: #faf8f5;
          border: 1px solid #e8e4df;
          padding: 16px 18px;
          border-radius: 8px;
          font-size: 13px;
          color: #4a3f35;
          margin: 16px 0 24px;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        }
        .meta code {
          font-size: 11px;
          word-break: break-all;
          color: #3d3028;
        }
        .url-fallback {
          word-break: break-all;
          color: #8a7d72;
          font-size: 12px;
          margin-top: 16px;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        }
        .footer {
          margin-top: 32px;
          padding-top: 16px;
          border-top: 1px solid #e8e4df;
          font-size: 12px;
          color: #8a7d72;
          text-align: center;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        }
        .footer p { margin: 0 0 6px; }
      </style>
    </head>
    <body>
      <div class="container">
        ${legalNoteBrandHeaderHtml()}
        <p class="eyebrow">${opts.eyebrow}</p>
        <div class="content">
          ${opts.bodyHtml}
        </div>
        <div class="footer" style="padding:0 32px 32px;">
          <p>${opts.footerNote}</p>
          <p>LegalNote\u2122 - Compliance-first legal documentation</p>
          <p>LegalNote Technologies Ltd &bull; <a href="https://legalnote.ai" style="color:#8a7d72;">legalnote.ai</a></p>
          <p>Registered Office: 71-75 Shelton Street, Covent Garden, London, WC2H 9JQ</p>
        </div>
      </div>
    </body>
    </html>
  `;
}

/**
 * Admin-initiated invite to review and accept DPA + Governed Evaluation Agreement.
 * Sent from LegalNote (noreply) — no personal sign-off; replies go to support.
 */
export async function sendDpaAcceptanceInviteEmail(params: {
  to: string;
  acceptanceUrl: string;
  evaluationPeriodDays: number;
  feeEarnerCount: number;
  expiresAt: Date;
  firmName?: string | null;
  signerName?: string | null;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const safeTo = escapeHtmlEmail(params.to);
  const safeUrl = escapeHtmlEmail(params.acceptanceUrl);
  const firmLabel = params.firmName?.trim()
    ? escapeHtmlEmail(params.firmName.trim())
    : null;
  const greeting = params.signerName?.trim()
    ? `Dear ${escapeHtmlEmail(params.signerName.trim())},`
    : "Hello,";
  const expiresDisplay = params.expiresAt.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const emailHtml = wrapLegalNoteBrandedEmail({
    eyebrow: "Agreement acceptance",
    footerNote: `This email was sent to ${safeTo}. For questions about acceptance, contact support@legalnote.ai - no reply is required.`,
    bodyHtml: `
      <h2>Review and accept LegalNote agreements</h2>
      <p>${greeting}</p>
      ${
        firmLabel
          ? `<p>LegalNote has prepared the Data Processing Agreement and Governed Evaluation Agreement for <strong>${firmLabel}</strong>.</p>`
          : `<p>LegalNote has prepared the Data Processing Agreement and Governed Evaluation Agreement for your firm&apos;s governed evaluation.</p>`
      }
      <div class="meta">
        <p style="margin:0 0 8px"><strong>Evaluation period:</strong> ${params.evaluationPeriodDays} days (from configuration date)</p>
        <p style="margin:0"><strong>Fee earners:</strong> up to ${params.feeEarnerCount}</p>
      </div>
      <p>Use the link below to review both agreements and submit your firm details. You will then receive a separate confirmation email to complete acceptance - that step verifies your email address.</p>
      <p style="text-align:center;margin:28px 0;">
        <a href="${params.acceptanceUrl}" class="cta-btn">Review agreements</a>
      </p>
      <div class="notice">
        <strong>This link expires on ${escapeHtmlEmail(expiresDisplay)}.</strong><br>
        If you are not the right person to accept on behalf of the firm, please forward this email or contact support@legalnote.ai.
      </div>
      <p class="url-fallback">If the button does not work, copy and paste this link into your browser:<br>${safeUrl}</p>
      <p style="margin-top:28px;">Kind regards,<br><strong>LegalNote</strong></p>
    `,
  });

  try {
    const result = await sendEmail({
      from: "LegalNote\u2122 <noreply@legalnote.ai>",
      to: params.to,
      replyTo: "support@legalnote.ai",
      subject: "LegalNote - review and accept agreements",
      html: emailHtml,
    });
    if (!result.success) {
      console.error("[EMAIL] Error sending DPA acceptance invite:", result.error);
    } else {
      console.log("[EMAIL] DPA acceptance invite sent:", result.messageId);
    }
    return result;
  } catch (error: any) {
    console.error("[EMAIL] Exception sending DPA acceptance invite:", error);
    return { success: false, error: error.message || "Unknown error" };
  }
}

/**
 * Step 1 → Step 2: email confirmation link so the signatory proves inbox control.
 */
export async function sendDpaConfirmationEmail(params: {
  to: string;
  firmName: string;
  signerName: string;
  confirmationToken: string;
  evaluationPeriodDays: number;
  feeEarnerCount: number;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const baseUrl = getLegalNoteEmailBaseUrl();
  const confirmUrl = `${baseUrl}/dpa/confirm/${params.confirmationToken}`;
  const safeFirm = escapeHtmlEmail(params.firmName);
  const safeName = escapeHtmlEmail(params.signerName);
  const safeTo = escapeHtmlEmail(params.to);

  const emailHtml = wrapLegalNoteBrandedEmail({
    eyebrow: 'Agreement confirmation',
    footerNote: `This email was sent to ${safeTo}.`,
    bodyHtml: `
      <h2>Confirm your email to accept</h2>
      <p>Dear ${safeName},</p>
      <p>You requested to accept LegalNote&apos;s Data Processing Agreement and Governed Evaluation Agreement on behalf of <strong>${safeFirm}</strong>.</p>
      <p>Key Terms offered: Evaluation Period of <strong>${params.evaluationPeriodDays} days</strong>; Fee Earner Count of <strong>${params.feeEarnerCount}</strong>.</p>
      <p>Click below to review both agreements and complete acceptance. This confirms you control this email address.</p>
      <p style="text-align:center;margin:28px 0;">
        <a href="${confirmUrl}" class="cta-btn">Review &amp; Accept Agreements</a>
      </p>
      <div class="notice">
        <strong>This link expires in 72 hours.</strong><br>
        If you did not request this, you can ignore this email. No agreement is formed until you affirmatively accept on the confirmation page.
      </div>
      <p class="url-fallback">If the button does not work, copy and paste this link into your browser:<br>${confirmUrl}</p>
      <p style="margin-top:28px;">Kind regards,<br><strong>LegalNote</strong></p>
    `,
  });

  try {
    const result = await sendEmail({
      from: 'LegalNote\u2122 <noreply@legalnote.ai>',
      to: params.to,
      replyTo: 'legal@legalnote.ai',
      subject: 'Confirm your email to accept the LegalNote DPA and Evaluation Agreement',
      html: emailHtml,
    });
    if (!result.success) {
      console.error('[EMAIL] Error sending DPA confirmation:', result.error);
    } else {
      console.log('[EMAIL] DPA confirmation sent:', result.messageId);
    }
    return result;
  } catch (error: any) {
    console.error('[EMAIL] Exception sending DPA confirmation:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

/**
 * Executed copy after acceptance — HTML certificate links (no attachment).
 */
export async function sendLegalAgreementAcceptedEmail(params: {
  to: string;
  firmName: string;
  signerName: string;
  signerTitle: string;
  evaluationPeriodDays: number;
  feeEarnerCount: number;
  acceptedAt: Date;
  acceptanceId: string;
  dpaContentHash: string;
  evaluationContentHash: string;
  verifyToken: string;
  /** subscription: self-serve firms (Subscription Agreement in place of the Evaluation Agreement). */
  agreementKind?: 'evaluation' | 'subscription';
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const baseUrl = getLegalNoteEmailBaseUrl();
  const isSubscription = params.agreementKind === 'subscription';
  const agreementName = isSubscription ? 'Subscription Agreement' : 'Governed Evaluation Agreement';
  const certificateUrl = `${baseUrl}/legal/acceptance/${params.acceptanceId}?token=${encodeURIComponent(params.verifyToken)}`;
  const verifyUrl = `${baseUrl}/api/legal-acceptances/${params.acceptanceId}/verify?token=${encodeURIComponent(params.verifyToken)}`;
  const acceptedUtc = params.acceptedAt.toISOString();
  const safeTo = escapeHtmlEmail(params.to);

  const emailHtml = wrapLegalNoteBrandedEmail({
    eyebrow: 'Executed acceptance certificate',
    footerNote: `This email was sent to ${safeTo}. Contact legal@legalnote.ai with questions.`,
    bodyHtml: `
      <h2>Agreements accepted</h2>
      <p>Dear ${escapeHtmlEmail(params.signerName)},</p>
      <p>This email confirms that <strong>${escapeHtmlEmail(params.firmName)}</strong> has accepted LegalNote&apos;s Data Processing Agreement and ${agreementName}.</p>
      <div class="meta">
        <p style="margin:0 0 8px"><strong>Signatory:</strong> ${escapeHtmlEmail(params.signerName)}, ${escapeHtmlEmail(params.signerTitle)}</p>
        <p style="margin:0 0 8px"><strong>Accepted at (UTC):</strong> ${acceptedUtc}</p>
        ${isSubscription ? '' : `<p style="margin:0 0 8px"><strong>Evaluation Period:</strong> ${params.evaluationPeriodDays} days</p>`}
        <p style="margin:0 0 8px"><strong>Fee Earner Count:</strong> ${params.feeEarnerCount}</p>
        <p style="margin:0 0 8px"><strong>Acceptance ID:</strong> <code>${escapeHtmlEmail(params.acceptanceId)}</code></p>
        <p style="margin:0 0 8px"><strong>DPA content hash:</strong> <code>${escapeHtmlEmail(params.dpaContentHash)}</code></p>
        <p style="margin:0"><strong>${isSubscription ? 'Subscription Agreement' : 'Evaluation'} content hash:</strong> <code>${escapeHtmlEmail(params.evaluationContentHash)}</code></p>
      </div>
      <p>LegalNote retains the exact text corresponding to each hash so the accepted version can be reproduced.</p>
      <p style="text-align:center;margin:28px 0;">
        <a href="${certificateUrl}" class="cta-btn">View certificate</a>
        <a href="${verifyUrl}" class="cta-btn cta-btn-secondary">Verify record</a>
      </p>
      <p style="margin-top:28px;">Kind regards,<br><strong>LegalNote</strong></p>
    `,
  });

  try {
    const result = await sendEmail({
      from: 'LegalNote\u2122 <noreply@legalnote.ai>',
      to: params.to,
      replyTo: 'legal@legalnote.ai',
      subject: isSubscription
        ? 'LegalNote: your accepted DPA and Subscription Agreement'
        : 'LegalNote - Executed DPA and Evaluation Agreement acceptance',
      html: emailHtml,
    });
    if (!result.success) {
      console.error('[EMAIL] Error sending acceptance certificate:', result.error);
    } else {
      console.log('[EMAIL] Acceptance certificate sent:', result.messageId);
    }
    return result;
  } catch (error: any) {
    console.error('[EMAIL] Exception sending acceptance certificate:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

/**
 * Invite a provisioned governed-evaluation lead to sign in for the first time.
 * On first login they claim the reserved firm lead seat.
 */
export async function sendGovernedEvaluationLoginInviteEmail(params: {
  to: string;
  firmName: string;
  seatLimit?: number | null;
  evaluationEndsAt?: Date | null;
  invitedByName?: string | null;
  /** When true, sends using the same templates as Save schedule (not first-login invite). */
  alreadyClaimed?: boolean;
  configurationStartsAt?: Date | null;
  emailNotification?: EvaluationFirmEmailKind;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  if (params.alreadyClaimed) {
    const kind =
      params.emailNotification ??
      (params.configurationStartsAt && params.evaluationEndsAt
        ? "confirmation"
        : "schedule_update");
    return sendEvaluationFirmScheduleEmail({
      kind,
      to: params.to,
      firmName: params.firmName,
      evaluationStartsAt: params.configurationStartsAt,
      evaluationEndsAt: params.evaluationEndsAt,
    });
  }

  const baseUrl = getLegalNoteEmailBaseUrl();
  const loginUrl = `${baseUrl}/login`;
  const safeTo = escapeHtmlEmail(params.to);
  const safeFirm = escapeHtmlEmail(params.firmName);
  const invitedBy = params.invitedByName
    ? escapeHtmlEmail(params.invitedByName)
    : null;

  const detailLines: string[] = [
    `<p style="margin:0 0 8px"><strong>Firm:</strong> ${safeFirm}</p>`,
    `<p style="margin:0 0 8px"><strong>Sign-in email:</strong> ${safeTo}</p>`,
  ];
  if (params.seatLimit != null && params.seatLimit > 0) {
    detailLines.push(
      `<p style="margin:0 0 8px"><strong>Seats:</strong> ${params.seatLimit}</p>`,
    );
  }
  if (params.evaluationEndsAt) {
    const endsDisplay = params.evaluationEndsAt.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    detailLines.push(
      `<p style="margin:0"><strong>Evaluation ends:</strong> ${escapeHtmlEmail(endsDisplay)}</p>`,
    );
  } else {
    // Keep last row without bottom margin when no end date
    detailLines[detailLines.length - 1] = detailLines[detailLines.length - 1].replace(
      'margin:0 0 8px',
      'margin:0',
    );
  }

  const emailHtml = wrapLegalNoteBrandedEmail({
    eyebrow: 'Evaluation invitation',
    footerNote: `This email was sent to ${safeTo}. Contact jazz.dennis@legalnote.ai if you are not the right person.`,
    bodyHtml: `
      <h2>Your evaluation account is ready</h2>
      ${
        invitedBy
          ? `<p>${invitedBy} has reserved a governed evaluation on LegalNote for <strong>${safeFirm}</strong>.</p>`
          : `<p>A governed evaluation on LegalNote has been reserved for <strong>${safeFirm}</strong>.</p>`
      }
      <p>Please sign in with Google or Microsoft using <strong>${safeTo}</strong>. On first login you become the firm lead and can invite colleagues within your seat allocation.</p>
      <div class="meta">
        ${detailLines.join('\n        ')}
      </div>
      <p style="text-align:center;margin:28px 0;">
        <a href="${loginUrl}" class="cta-btn">Sign in to LegalNote</a>
      </p>
      <div class="notice">
        <strong>Please use this exact email address when signing in.</strong><br>
        A different Google or Microsoft account will not claim the reserved firm.
      </div>
      <p class="url-fallback">If the button does not work, copy and paste this link into your browser:<br>${loginUrl}</p>
      <p style="margin-top:28px;">Kind regards,<br><strong>LegalNote</strong></p>
    `,
  });

  try {
    const result = await sendEmail({
      from: 'LegalNote\u2122 <noreply@legalnote.ai>',
      to: params.to,
      replyTo: 'jazz.dennis@legalnote.ai',
      subject: 'LegalNote evaluation - your account is ready',
      html: emailHtml,
    });
    if (!result.success) {
      console.error('[EMAIL] Error sending governed evaluation login invite:', result.error);
    } else {
      console.log('[EMAIL] Governed evaluation login invite sent:', result.messageId);
    }
    return result;
  } catch (error: any) {
    console.error('[EMAIL] Exception sending governed evaluation login invite:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

/** Login-first deep link so support works before and after client deploys. */
function supportAppUrl(baseUrl: string): string {
  return `${baseUrl}/login?returnTo=${encodeURIComponent("/support")}`;
}

/** In-app support guidance for governed evaluation emails (link + short steps; no image assets). */
function governedEvaluationHelpSectionHtml(baseUrl: string): string {
  const supportUrl = supportAppUrl(baseUrl);
  return `
      <div class="notice">
        <strong>Need help during your evaluation?</strong><br><br>
        Once signed in, open <strong>Help &amp; Support</strong> from the main menu - on desktop it is under your profile menu; on mobile, use the bottom navigation.<br><br>
        From there you can raise a support ticket in a few steps: choose a category, describe what happened (voice dictation works well), attach screenshots if useful, and track status until it is resolved.
      </div>
      <p style="text-align:center;margin:20px 0 0;">
        <a href="${supportUrl}" class="cta-btn cta-btn-secondary">Open Help &amp; Support</a>
      </p>
      <p style="text-align:center;font-size:13px;color:#8a7d72;margin:12px 0 0;">
        Prefer email? Write to <a href="mailto:support@legalnote.ai" style="color:#c97d4d;text-decoration:none;">support@legalnote.ai</a>
      </p>
  `;
}

export type EvaluationFirmEmailKind = "confirmation" | "schedule_update";

/** Same templates used by Save schedule and Email update admin actions. */
export async function sendEvaluationFirmScheduleEmail(params: {
  kind: EvaluationFirmEmailKind;
  to: string;
  firmName: string;
  evaluationStartsAt?: Date | null;
  evaluationEndsAt?: Date | null;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  if (params.kind === "confirmation") {
    if (!params.evaluationStartsAt || !params.evaluationEndsAt) {
      return {
        success: false,
        error: "Both configuration (start) and end dates are required for confirmation emails.",
      };
    }
    return sendGovernedEvaluationConfirmedEmail({
      to: params.to,
      firmName: params.firmName,
      evaluationStartsAt: params.evaluationStartsAt,
      evaluationEndsAt: params.evaluationEndsAt,
    });
  }
  return sendGovernedEvaluationDatesUpdatedEmail({
    to: params.to,
    firmName: params.firmName,
    evaluationEndsAt: params.evaluationEndsAt,
    configurationStartsAt: params.evaluationStartsAt,
  });
}

/**
 * Positive confirmation when a governed evaluation schedule is first configured.
 */
export async function sendGovernedEvaluationConfirmedEmail(params: {
  to: string;
  firmName: string;
  evaluationStartsAt: Date;
  evaluationEndsAt: Date;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const baseUrl = getLegalNoteEmailBaseUrl();
  const loginUrl = `${baseUrl}/login`;
  const safeTo = escapeHtmlEmail(params.to);
  const safeFirm = escapeHtmlEmail(params.firmName);

  const emailHtml = wrapLegalNoteBrandedEmail({
    eyebrow: "Evaluation confirmation",
    footerNote: `This email was sent to ${safeTo}. For questions, contact support@legalnote.ai.`,
    bodyHtml: `
      <h2>Your governed evaluation is configured</h2>
      <p>LegalNote has configured the governed evaluation for <strong>${safeFirm}</strong>. Your evaluation period is confirmed below.</p>
      <div class="meta">
        <p style="margin:0 0 8px"><strong>Firm:</strong> ${safeFirm}</p>
        <p style="margin:0 0 8px"><strong>Configuration date:</strong> ${escapeHtmlEmail(formatEvaluationCalendarDate(params.evaluationStartsAt, "start"))}</p>
        <p style="margin:0 0 8px"><strong>Evaluation ends:</strong> ${escapeHtmlEmail(formatEvaluationCalendarDate(params.evaluationEndsAt, "end"))}</p>
        <p style="margin:0"><strong>Sign-in email:</strong> ${safeTo}</p>
      </div>
      <p>Your evaluation period runs from the <strong>configuration date</strong> shown above, in line with your Governed Evaluation Agreement. Your existing account, firm details, and any matters you have already set up are <strong>unchanged</strong> - no further onboarding is required.</p>
      <p style="text-align:center;margin:28px 0 0;">
        <a href="${loginUrl}" class="cta-btn">Open LegalNote</a>
      </p>
      ${governedEvaluationHelpSectionHtml(baseUrl)}
      <p class="url-fallback">If the button does not work, copy and paste this link into your browser:<br>${loginUrl}</p>
      <p style="margin-top:28px;">Kind regards,<br><strong>LegalNote</strong></p>
    `,
  });

  try {
    const result = await sendEmail({
      from: "LegalNote\u2122 <noreply@legalnote.ai>",
      to: params.to,
      replyTo: "support@legalnote.ai",
      subject: "LegalNote evaluation - your evaluation is configured",
      html: emailHtml,
    });
    if (!result.success) {
      console.error("[EMAIL] Error sending evaluation confirmation:", result.error);
    } else {
      console.log("[EMAIL] Evaluation confirmation sent:", result.messageId);
    }
    return result;
  } catch (error: any) {
    console.error("[EMAIL] Exception sending evaluation confirmation:", error);
    return { success: false, error: error.message || "Unknown error" };
  }
}

/**
 * Notify an active evaluation lead that schedule dates were corrected.
 * Does not imply re-onboarding — existing firm setup and data are unchanged.
 */
export async function sendGovernedEvaluationDatesUpdatedEmail(params: {
  to: string;
  firmName: string;
  evaluationEndsAt?: Date | null;
  configurationStartsAt?: Date | null;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const baseUrl = getLegalNoteEmailBaseUrl();
  const loginUrl = `${baseUrl}/login`;
  const safeTo = escapeHtmlEmail(params.to);
  const safeFirm = escapeHtmlEmail(params.firmName);

  const detailLines: string[] = [
    `<p style="margin:0 0 8px"><strong>Firm:</strong> ${safeFirm}</p>`,
  ];
  if (params.configurationStartsAt) {
    detailLines.push(
      `<p style="margin:0 0 8px"><strong>Configuration date:</strong> ${escapeHtmlEmail(formatEvaluationCalendarDate(params.configurationStartsAt, "start"))}</p>`,
    );
  }
  if (params.evaluationEndsAt) {
    detailLines.push(
      `<p style="margin:0 0 8px"><strong>Evaluation ends:</strong> ${escapeHtmlEmail(formatEvaluationCalendarDate(params.evaluationEndsAt, "end"))}</p>`,
    );
  }
  detailLines.push(`<p style="margin:0"><strong>Sign-in email:</strong> ${safeTo}</p>`);

  const emailHtml = wrapLegalNoteBrandedEmail({
    eyebrow: "Evaluation schedule update",
    footerNote: `This email was sent to ${safeTo}. For questions, contact support@legalnote.ai.`,
    bodyHtml: `
      <h2>Your evaluation schedule has been updated</h2>
      <p>The governed evaluation schedule for <strong>${safeFirm}</strong> has been updated.</p>
      <p>Your existing LegalNote account, firm details, and any matters you have already set up are <strong>unchanged</strong>. No further onboarding is required - continue using the same sign-in email as before.</p>
      <div class="meta">
        ${detailLines.join("\n        ")}
      </div>
      <p>Your evaluation period runs from the <strong>configuration date</strong> shown above, in line with your Governed Evaluation Agreement.</p>
      <p style="text-align:center;margin:28px 0 0;">
        <a href="${loginUrl}" class="cta-btn">Open LegalNote</a>
      </p>
      ${governedEvaluationHelpSectionHtml(baseUrl)}
      <p class="url-fallback">If the button does not work, copy and paste this link into your browser:<br>${loginUrl}</p>
      <p style="margin-top:28px;">Kind regards,<br><strong>LegalNote</strong></p>
    `,
  });

  try {
    const result = await sendEmail({
      from: "LegalNote\u2122 <noreply@legalnote.ai>",
      to: params.to,
      replyTo: "support@legalnote.ai",
      subject: "LegalNote evaluation - schedule update",
      html: emailHtml,
    });
    if (!result.success) {
      console.error('[EMAIL] Error sending evaluation dates update:', result.error);
    } else {
      console.log('[EMAIL] Evaluation dates update sent:', result.messageId);
    }
    return result;
  } catch (error: any) {
    console.error('[EMAIL] Exception sending evaluation dates update:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

/**
 * After acceptance: ask the firm to complete evaluation configuration details.
 */
export async function sendEvaluationSetupEmail(params: {
  to: string;
  firmName: string;
  signerName: string;
  setupToken: string;
  feeEarnerCount: number;
  evaluationPeriodDays: number;
  expiresAt: Date;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const baseUrl = getLegalNoteEmailBaseUrl();
  const setupUrl = `${baseUrl}/evaluation/setup/${params.setupToken}`;
  const expiresDisplay = params.expiresAt.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const emailHtml = wrapLegalNoteBrandedEmail({
    eyebrow: 'Evaluation setup',
    footerNote: `This email was sent to ${escapeHtmlEmail(params.to)}. Contact jazz.dennis@legalnote.ai if you are not the right person.`,
    bodyHtml: `
      <h2>Next step: configure your evaluation</h2>
      <p>Dear ${escapeHtmlEmail(params.signerName)},</p>
      <p>Thank you - <strong>${escapeHtmlEmail(params.firmName)}</strong> has accepted LegalNote&apos;s Data Processing Agreement and Governed Evaluation Agreement.</p>
      <p>The evaluation period (<strong>${params.evaluationPeriodDays} days</strong>, up to <strong>${params.feeEarnerCount} fee earner${params.feeEarnerCount === 1 ? '' : 's'}</strong>) starts on the <strong>configuration date</strong>, not the acceptance date. We need a few operational details before we can configure the account and book your guided first-use session.</p>
      <p style="text-align:center;margin:28px 0;">
        <a href="${setupUrl}" class="cta-btn">Complete evaluation setup</a>
      </p>
      <div class="notice">
        <strong>Please complete within 5 working days where possible.</strong><br>
        This link expires on ${expiresDisplay}. If you are not responsible for onboarding, forward this email to the right person or reply and we will reissue the link.
      </div>
      <p class="url-fallback">If the button does not work, copy and paste this link into your browser:<br>${setupUrl}</p>
      <p style="margin-top:28px;">Kind regards,<br><strong>LegalNote</strong></p>
    `,
  });

  try {
    const result = await sendEmail({
      from: 'LegalNote\u2122 <noreply@legalnote.ai>',
      to: params.to,
      replyTo: 'jazz.dennis@legalnote.ai',
      subject: 'LegalNote evaluation - setup details needed',
      html: emailHtml,
    });
    if (!result.success) {
      console.error('[EMAIL] Error sending evaluation setup:', result.error);
    } else {
      console.log('[EMAIL] Evaluation setup sent:', result.messageId);
    }
    return result;
  } catch (error: any) {
    console.error('[EMAIL] Exception sending evaluation setup:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

/**
 * Notify LegalNote when a firm submits evaluation setup answers.
 */
export async function sendEvaluationSetupSubmittedAdminEmail(params: {
  firmName: string;
  signerEmail: string;
  setupId: string;
  acceptanceId: string;
  onboardingOwnerName: string;
  onboardingOwnerEmail: string;
  primaryAdminEmail: string;
  feeEarnerCount: number;
  feeEarnersNominated: number;
  preferredGoLive: string;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const emailHtml = wrapLegalNoteBrandedEmail({
    eyebrow: 'Admin - evaluation setup received',
    footerNote: 'Internal notification.',
    bodyHtml: `
      <h2>Setup submitted</h2>
      <p><strong>${escapeHtmlEmail(params.firmName)}</strong> has completed the evaluation configuration form.</p>
      <div class="meta">
        <p style="margin:0 0 8px"><strong>Onboarding owner:</strong> ${escapeHtmlEmail(params.onboardingOwnerName)} &lt;${escapeHtmlEmail(params.onboardingOwnerEmail)}&gt;</p>
        <p style="margin:0 0 8px"><strong>Primary admin:</strong> ${escapeHtmlEmail(params.primaryAdminEmail)}</p>
        <p style="margin:0 0 8px"><strong>Fee earners nominated:</strong> ${params.feeEarnersNominated} / ${params.feeEarnerCount}</p>
        <p style="margin:0 0 8px"><strong>Preferred go-live:</strong> ${escapeHtmlEmail(params.preferredGoLive)}</p>
        <p style="margin:0 0 8px"><strong>Signer email:</strong> ${escapeHtmlEmail(params.signerEmail)}</p>
        <p style="margin:0 0 8px"><strong>Acceptance ID:</strong> <code>${escapeHtmlEmail(params.acceptanceId)}</code></p>
        <p style="margin:0"><strong>Setup ID:</strong> <code>${escapeHtmlEmail(params.setupId)}</code></p>
      </div>
      <p>Configure the tenant, then confirm the configuration date to the firm in writing.</p>
    `,
  });

  try {
    const result = await sendEmail({
      from: 'LegalNote\u2122 <noreply@legalnote.ai>',
      to: 'support@legalnote.ai',
      replyTo: params.onboardingOwnerEmail,
      subject: `Evaluation setup received - ${params.firmName}`,
      html: emailHtml,
    });
    if (!result.success) {
      console.error('[EMAIL] Error sending setup admin notify:', result.error);
    }
    return result;
  } catch (error: any) {
    console.error('[EMAIL] Exception sending setup admin notify:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

export async function sendSupportTicketAdminNotification(params: {
  ticket: SupportTicket;
  userEmail: string | null;
  userName: string | null;
  firmName: string | null;
}): Promise<{ success: boolean; error?: string }> {
  const baseUrl = process.env.APP_URL?.replace(/\/$/, '') || 'https://legalnote.ai';
  const adminUrl = `${baseUrl}/admin/support-tickets?ticket=${params.ticket.id}`;
  const severityLabel =
    params.ticket.severity === 'blocked'
      ? 'Blocked'
      : params.ticket.severity === 'annoying'
        ? 'Issue'
        : 'Question';

  const emailHtml = wrapLegalNoteBrandedEmail({
    eyebrow: 'Support ticket',
    footerNote: 'LegalNote support queue.',
    bodyHtml: `
      <h2>${escapeHtmlEmail(params.ticket.ticketRef)} - ${escapeHtmlEmail(severityLabel)}</h2>
      <p><strong>${escapeHtmlEmail(params.ticket.title)}</strong></p>
      <div class="meta">
        <p style="margin:0 0 8px"><strong>From:</strong> ${escapeHtmlEmail(params.userName || 'User')} &lt;${escapeHtmlEmail(params.userEmail || 'unknown')}&gt;</p>
        ${params.firmName ? `<p style="margin:0 0 8px"><strong>Firm:</strong> ${escapeHtmlEmail(params.firmName)}</p>` : ''}
        <p style="margin:0 0 8px"><strong>Category:</strong> ${escapeHtmlEmail(params.ticket.category)}</p>
        <p style="margin:0 0 8px"><strong>Severity:</strong> ${escapeHtmlEmail(params.ticket.severity)}</p>
      </div>
      ${params.ticket.aiSummary ? `<p><strong>AI summary:</strong> ${escapeHtmlEmail(params.ticket.aiSummary)}</p>` : ''}
      <p style="white-space:pre-wrap">${escapeHtmlEmail(params.ticket.description)}</p>
      <p><a href="${adminUrl}">Open in admin queue</a></p>
    `,
  });

  try {
    return await sendEmail({
      from: 'LegalNote\u2122 <noreply@legalnote.ai>',
      to: 'support@legalnote.ai',
      replyTo: params.userEmail || undefined,
      subject: `[${params.ticket.ticketRef}] ${severityLabel}: ${params.ticket.title}`.slice(0, 180),
      html: emailHtml,
    });
  } catch (error: any) {
    console.error('[EMAIL] Exception sending support ticket admin notify:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

export async function sendSupportTicketReceivedEmail(params: {
  ticket: SupportTicket;
  userEmail: string;
  userName: string | null;
}): Promise<{ success: boolean; error?: string }> {
  const baseUrl = process.env.APP_URL?.replace(/\/$/, '') || 'https://legalnote.ai';
  const emailHtml = wrapLegalNoteBrandedEmail({
    eyebrow: 'We received your request',
    footerNote: 'You can reply to this email if you need to add more detail.',
    bodyHtml: `
      <p>Hi ${escapeHtmlEmail(params.userName || 'there')},</p>
      <p>Thanks for contacting LegalNote support. Your reference is <strong>${escapeHtmlEmail(params.ticket.ticketRef)}</strong>.</p>
      <p><strong>${escapeHtmlEmail(params.ticket.title)}</strong></p>
      <p>We typically respond within one business day. For urgent blockers during evaluation, mention your firm name and reference in any follow-up.</p>
      <p><a href="${supportAppUrl(baseUrl)}">View your tickets</a></p>
    `,
  });

  try {
    return await sendEmail({
      from: 'LegalNote\u2122 <noreply@legalnote.ai>',
      to: params.userEmail,
      subject: `Support request received - ${params.ticket.ticketRef}`,
      html: emailHtml,
    });
  } catch (error: any) {
    console.error('[EMAIL] Exception sending support ticket received email:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

/** Sent once when Google or Microsoft stops accepting LegalNote's saved calendar access. */
export async function sendCalendarReconnectEmail(params: {
  to: string;
  firstName: string | null;
  providerName: 'Google' | 'Outlook';
  reason?: 'expired' | 'outlook_unavailable';
}): Promise<{ success: boolean; error?: string }> {
  const baseUrl = process.env.APP_URL?.replace(/\/$/, '') || 'https://legalnote.ai';
  const calendarName = `${params.providerName} Calendar`;
  const outlookOff = params.reason === 'outlook_unavailable';
  const causeHtml = outlookOff
    ? `<p>Microsoft has switched Outlook off for the account you connected to LegalNote. This usually means the Microsoft 365 subscription for that account has ended, or your IT team has turned off LegalNote's access.</p>`
    : `<p>${calendarName} has stopped accepting LegalNote's access to your calendar. This happens when access is removed in your account settings, your password changes, or the connection expires.</p>`;
  const fixHtml = outlookOff
    ? `<p>Please ask your IT team to restore Outlook for that account, then click <strong>Reconnect</strong> on your LegalNote dashboard. If you now use a different account, disconnect Outlook in Settings and connect the new one.</p>`
    : `<p>Reconnecting takes under a minute: open LegalNote and click <strong>Reconnect</strong> on your dashboard.</p>`;
  const emailHtml = wrapLegalNoteBrandedEmail({
    eyebrow: 'Reconnect your calendar',
    footerNote: 'You are receiving this because your calendar is connected to LegalNote.',
    bodyHtml: `
      <p>Hi ${escapeHtmlEmail(params.firstName || 'there')},</p>
      ${causeHtml}
      <p>Until this is fixed, LegalNote will not pick up meetings from this calendar, so LegalNote won't join them, and LegalNote cannot add new meetings to it.</p>
      ${fixHtml}
      <p><a href="${baseUrl}/">Open LegalNote</a></p>
    `,
  });

  try {
    return await sendEmail({
      from: 'LegalNote\u2122 <noreply@legalnote.ai>',
      to: params.to,
      subject: `Reconnect your ${calendarName} to LegalNote`,
      html: emailHtml,
    });
  } catch (error: any) {
    console.error('[EMAIL] Exception sending calendar reconnect email:', error?.message);
    return { success: false, error: error?.message || 'Unknown error' };
  }
}

export async function sendSupportTicketStatusEmail(params: {
  ticket: SupportTicket;
  userEmail: string;
  userName: string | null;
  previousStatus: string;
}): Promise<{ success: boolean; error?: string }> {
  const baseUrl = process.env.APP_URL?.replace(/\/$/, '') || 'https://legalnote.ai';
  const status = params.ticket.status;
  let headline = 'Your support request was updated';
  let detail = 'The status of your request has changed.';

  if (status === 'in_progress') {
    headline = "We're looking into your request";
    detail = 'A member of the LegalNote team is now working on your ticket.';
  } else if (status === 'resolved' || status === 'closed') {
    headline = 'Your support request has been resolved';
    detail = 'If anything is still not right, reply to this email or open a new ticket in the app.';
  }

  const notesBlock = params.ticket.adminNotes
    ? `<p><strong>Note from support:</strong></p><p style="white-space:pre-wrap">${escapeHtmlEmail(params.ticket.adminNotes)}</p>`
    : '';

  const emailHtml = wrapLegalNoteBrandedEmail({
    eyebrow: params.ticket.ticketRef,
    footerNote: 'LegalNote support.',
    bodyHtml: `
      <p>Hi ${escapeHtmlEmail(params.userName || 'there')},</p>
      <h2>${escapeHtmlEmail(headline)}</h2>
      <p>${escapeHtmlEmail(detail)}</p>
      <p><strong>${escapeHtmlEmail(params.ticket.title)}</strong></p>
      <p>Status: <strong>${escapeHtmlEmail(status.replace('_', ' '))}</strong></p>
      ${notesBlock}
      <p><a href="${supportAppUrl(baseUrl)}">View in LegalNote</a></p>
    `,
  });

  try {
    return await sendEmail({
      from: 'LegalNote\u2122 <noreply@legalnote.ai>',
      to: params.userEmail,
      subject: `${params.ticket.ticketRef} - ${headline}`,
      html: emailHtml,
    });
  } catch (error: any) {
    console.error('[EMAIL] Exception sending support ticket status email:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

export async function sendDemoMatterShareEmail(params: {
  to: string;
  senderName: string;
  firmName: string;
  demoUrl?: string;
}): Promise<{ success: boolean; error?: string }> {
  const safeSender = escapeHtmlEmail(params.senderName);
  const safeFirm = escapeHtmlEmail(params.firmName);
  const cta = params.demoUrl
    ? `<p style="text-align:center;margin:28px 0;"><a href="${escapeHtmlEmail(params.demoUrl)}" class="cta-btn">View Matter Record</a></p>`
    : '';

  const emailHtml = wrapLegalNoteBrandedEmail({
    eyebrow: 'Shared with you',
    footerNote: 'Sent via LegalNote - Meeting to Matter.',
    bodyHtml: `
      <p>Hello,</p>
      <p><strong>${safeSender}</strong> at <strong>${safeFirm}</strong> has shared access to a matter record via LegalNote.</p>
      <p>This record includes a session transcript, attendance note, and audit trail.</p>
      ${cta}
    `,
  });

  try {
    return await sendEmail({
      from: 'LegalNote\u2122 <noreply@legalnote.ai>',
      to: params.to,
      subject: `${params.senderName} shared a matter record with you`,
      html: emailHtml,
    });
  } catch (error: any) {
    console.error('[EMAIL] Exception sending demo matter share email:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

export async function sendDemoColleagueLinkEmail(params: {
  to: string;
  senderName: string;
  firmName: string;
  demoUrl?: string;
}): Promise<{ success: boolean; error?: string }> {
  const safeSender = escapeHtmlEmail(params.senderName);
  const safeFirm = escapeHtmlEmail(params.firmName);
  const cta = params.demoUrl
    ? `<p style="text-align:center;margin:28px 0;"><a href="${escapeHtmlEmail(params.demoUrl)}" class="cta-btn">See the interactive walkthrough</a></p>`
    : '';

  const emailHtml = wrapLegalNoteBrandedEmail({
    eyebrow: 'Recommended for your firm',
    footerNote: 'Sent via LegalNote - Meeting to Matter.',
    bodyHtml: `
      <p>Hello,</p>
      <p><strong>${safeSender}</strong> from <strong>${safeFirm}</strong> sent you this because they believe LegalNote is relevant to your firm's compliance obligations.</p>
      ${cta}
    `,
  });

  try {
    return await sendEmail({
      from: 'LegalNote\u2122 <noreply@legalnote.ai>',
      to: params.to,
      subject: `${params.senderName} thought you should see this`,
      html: emailHtml,
    });
  } catch (error: any) {
    console.error('[EMAIL] Exception sending demo colleague link email:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

export async function sendInternalSystemAlertEmail(params: {
  to: string | string[];
  subject: string;
  bodyText: string;
}): Promise<{ success: boolean; error?: string }> {
  const safeBody = escapeHtmlEmail(params.bodyText).replace(/\n/g, '<br>');
  const emailHtml = wrapLegalNoteBrandedEmail({
    eyebrow: 'System alert',
    footerNote: 'Internal LegalNote operations notification.',
    bodyHtml: `<p style="white-space:pre-wrap">${safeBody}</p>`,
  });

  try {
    return await sendEmail({
      from: 'LegalNote System <noreply@legalnote.ai>',
      to: params.to,
      subject: params.subject,
      html: emailHtml,
    });
  } catch (error: any) {
    console.error('[EMAIL] Exception sending internal system alert:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}

/** Firm requested Boutique subscription via invoice instead of card. */
export async function sendBoutiqueInvoiceRequestEmail(params: {
  firmName: string;
  firmId: string;
  seatQuantity: number;
  unitAmountPence: number;
  currency: string;
  requesterName: string | null;
  requesterEmail: string;
  notes?: string | null;
  promotionCode?: string | null;
}): Promise<{ success: boolean; error?: string }> {
  const amount = (params.unitAmountPence / 100).toLocaleString('en-GB', {
    style: 'currency',
    currency: params.currency.toUpperCase() || 'GBP',
  });
  const monthlyTotal = (
    (params.unitAmountPence * params.seatQuantity) / 100
  ).toLocaleString('en-GB', {
    style: 'currency',
    currency: params.currency.toUpperCase() || 'GBP',
  });

  const emailHtml = wrapLegalNoteBrandedEmail({
    eyebrow: 'Invoice request',
    footerNote: 'Evaluation → paid conversion.',
    bodyHtml: `
      <h2>Boutique invoice requested</h2>
      <p><strong>${escapeHtmlEmail(params.firmName)}</strong> has asked to continue on Boutique via invoice rather than card.</p>
      <div class="meta">
        <p style="margin:0 0 8px"><strong>Firm ID:</strong> ${escapeHtmlEmail(params.firmId)}</p>
        <p style="margin:0 0 8px"><strong>From:</strong> ${escapeHtmlEmail(params.requesterName || 'Firm admin')} &lt;${escapeHtmlEmail(params.requesterEmail)}&gt;</p>
        <p style="margin:0 0 8px"><strong>Seats:</strong> ${params.seatQuantity}</p>
        <p style="margin:0 0 8px"><strong>Rate:</strong> ${escapeHtmlEmail(amount)} / seat / month</p>
        <p style="margin:0 0 8px"><strong>Estimated monthly:</strong> ${escapeHtmlEmail(monthlyTotal)}</p>
        ${params.promotionCode ? `<p style="margin:0 0 8px"><strong>Promotion code:</strong> ${escapeHtmlEmail(params.promotionCode)}</p>` : ''}
      </div>
      ${params.notes ? `<p><strong>Notes:</strong></p><p style="white-space:pre-wrap">${escapeHtmlEmail(params.notes)}</p>` : ''}
      <p>Please raise a Stripe invoice (or offline invoice) and mark the firm as paid once settled - or reply to the requester with next steps.</p>
    `,
  });

  try {
    return await sendEmail({
      from: 'LegalNote\u2122 <noreply@legalnote.ai>',
      to: ['jazz.dennis@legalnote.ai', 'support@legalnote.ai'],
      replyTo: params.requesterEmail,
      subject: `Invoice request - ${params.firmName} (${params.seatQuantity} × Boutique)`,
      html: emailHtml,
    });
  } catch (error: any) {
    console.error('[EMAIL] Exception sending boutique invoice request:', error);
    return { success: false, error: error.message || 'Unknown error' };
  }
}



function formatDiscoveryTime(startsAt: Date, endsAt?: Date): string {
  const day = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(startsAt);
  const time = (d: Date) =>
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  return endsAt ? `${day}, ${time(startsAt)} to ${time(endsAt)} UK time` : `${day}, ${time(startsAt)} UK time`;
}

/** To the visitor who booked a discovery call on legalnote.ai/talk. */
export async function sendDiscoveryBookingConfirmationEmail(params: {
  to: string;
  name: string;
  startsAt: Date;
  endsAt: Date;
  platform: string;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const firstName = escapeHtml(params.name.trim().split(/\s+/)[0] || params.name);
  const when = escapeHtml(formatDiscoveryTime(params.startsAt, params.endsAt));
  const bodyHtml = `
    <h2>Thank you, ${firstName}. You're booked in.</h2>
    <div class="meta"><strong>${when}</strong><br/>${escapeHtml(params.platform)}, 20 minutes</div>
    <p>A calendar invitation with the joining link is on its way from my diary. Please accept it so the call sits in yours.</p>
    <p>You'll also get LegalNote's recording consent email, the same one your clients would receive, because LegalNote will ask to join and take a note of our call. Agree or decline as you prefer: the call goes ahead either way.</p>
    <p>There's nothing to prepare. Please don't mention real clients or matters on the call. I'll show you the rest on a fictional matter.</p>
    <p>If the time stops working, reply to this email or to the invitation and we'll find another.</p>
    <p>Jazz Dennis<br/>Founder, LegalNote</p>
  `;
  const html = wrapLegalNoteBrandedEmail({
    eyebrow: 'Discovery call',
    bodyHtml,
    footerNote: 'You are receiving this because you booked a call at legalnote.ai/talk. See legalnote.ai/privacy for how we use your details.',
  });
  return sendEmail({
    from: 'Jazz at LegalNote <support@legalnote.ai>',
    to: params.to,
    replyTo: 'jazz.dennis@legalnote.ai',
    subject: `Booked: LegalNote call, ${formatDiscoveryTime(params.startsAt)}`,
    html,
  });
}

/** Personal booking link: the invitation to pick a time. */
export async function sendPersonalBookingInviteEmail(params: {
  to: string;
  name: string;
  title: string;
  note: string | null;
  durationMinutes: number;
  url: string;
  expiresAt: Date;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const firstName = escapeHtml(params.name.trim().split(/\s+/)[0] || params.name);
  const expires = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'long', day: 'numeric', month: 'long' }).format(params.expiresAt);
  const bodyHtml = `
    <h2>Hello ${firstName},</h2>
    <p>Please choose a time for our call: <strong>${escapeHtml(params.title)}</strong> (${params.durationMinutes} minutes, by video).</p>
    ${params.note ? `<p>${escapeHtml(params.note)}</p>` : ''}
    <p><a href="${escapeHtml(params.url)}" style="display:inline-block;padding:12px 22px;border-radius:999px;background:#2a1c14;color:#fff3e0;text-decoration:none;font-weight:600">Choose a time</a></p>
    <p>The link works once and is open until ${escapeHtml(expires)}. If none of the times suit, just reply to this email.</p>
    <p>Jazz Dennis<br/>Founder, LegalNote</p>
  `;
  const html = wrapLegalNoteBrandedEmail({
    eyebrow: 'Book a call',
    bodyHtml,
    footerNote: 'You are receiving this because Jazz Dennis invited you to book a call. See legalnote.ai/privacy for how we use your details.',
  });
  return sendEmail({
    from: 'Jazz at LegalNote <support@legalnote.ai>',
    to: params.to,
    replyTo: 'jazz.dennis@legalnote.ai',
    subject: `Choose a time: ${params.title}`,
    html,
  });
}

/** Personal booking link: confirmation to the guest. */
export async function sendPersonalBookingConfirmationEmail(params: {
  to: string;
  name: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  durationMinutes: number;
  platform: string;
  recordCall: boolean;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const firstName = escapeHtml(params.name.trim().split(/\s+/)[0] || params.name);
  const when = escapeHtml(formatDiscoveryTime(params.startsAt, params.endsAt));
  const bodyHtml = `
    <h2>Thank you, ${firstName}. You're booked in.</h2>
    <div class="meta"><strong>${escapeHtml(params.title)}</strong><br/>${when}<br/>${escapeHtml(params.platform)}, ${params.durationMinutes} minutes</div>
    <p>A calendar invitation with the joining link is on its way from my diary. Please accept it so the call sits in yours.</p>
    ${params.recordCall ? "<p>You'll also get LegalNote's recording consent email, because LegalNote will ask to join and take a note of our call. Agree or decline as you prefer: the call goes ahead either way.</p>" : ''}
    <p>If the time stops working, reply to this email or to the invitation and we'll find another.</p>
    <p>Jazz Dennis<br/>Founder, LegalNote</p>
  `;
  const html = wrapLegalNoteBrandedEmail({
    eyebrow: 'Call booked',
    bodyHtml,
    footerNote: 'You are receiving this because you booked a call with LegalNote. See legalnote.ai/privacy for how we use your details.',
  });
  return sendEmail({
    from: 'Jazz at LegalNote <support@legalnote.ai>',
    to: params.to,
    replyTo: 'jazz.dennis@legalnote.ai',
    subject: `Booked: ${params.title}, ${formatDiscoveryTime(params.startsAt)}`,
    html,
  });
}

/** Personal booking link: tell the owner the guest picked a time. */
export async function sendPersonalBookingOwnerNotification(params: {
  to: string;
  name: string;
  email: string;
  title: string;
  startsAt: Date;
  platform: string;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const rows = [
    ['Call', params.title],
    ['When', formatDiscoveryTime(params.startsAt)],
    ['Name', params.name],
    ['Email', params.email],
    ['Video', params.platform],
  ]
    .map(([k, v]) => `<strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}`)
    .join('<br/>');
  const html = wrapLegalNoteBrandedEmail({
    eyebrow: 'Booking link used',
    bodyHtml: `<h2>${escapeHtml(params.name)} has picked a time</h2><div class="meta">${rows}</div><p>The invitation is in your calendar.</p>`,
    footerNote: 'Sent by LegalNote booking links.',
  });
  return sendEmail({
    from: 'LegalNote <support@legalnote.ai>',
    to: params.to,
    subject: `Booked: ${params.title}, ${params.name}`,
    html,
  });
}

/** To the organiser when someone books a discovery call. */
export async function sendDiscoveryBookingOwnerNotification(params: {
  to: string;
  name: string;
  email: string;
  firm: string | null;
  intakeAnswer: string | null;
  source: string | null;
  startsAt: Date;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const rows = [
    ['When', formatDiscoveryTime(params.startsAt)],
    ['Name', params.name],
    ['Email', params.email],
    ['Firm', params.firm || 'Not given'],
    ['Notes today', params.intakeAnswer || 'Not given'],
    ['Came from', params.source || 'Direct'],
  ]
    .map(([k, v]) => `<strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}`)
    .join('<br/>');
  const html = wrapLegalNoteBrandedEmail({
    eyebrow: 'New discovery call',
    bodyHtml: `<h2>${escapeHtml(params.name)} has booked a call</h2><div class="meta">${rows}</div><p>The invitation is in your calendar. Add them to HQ if they're not there yet.</p>`,
    footerNote: 'Sent by legalnote.ai/talk.',
  });
  return sendEmail({
    from: 'LegalNote <support@legalnote.ai>',
    to: params.to,
    subject: `New discovery call: ${params.name}${params.firm ? `, ${params.firm}` : ''}`,
    html,
  });
}

/** Urgent ops alert: LegalNote's service account is out of credit, so LegalNote can't join any meeting. */
export async function sendRecallOutOfCreditAlertEmail(): Promise<{ success: boolean; error?: string }> {
  const emailHtml = wrapLegalNoteBrandedEmail({
    eyebrow: 'Service alert',
    footerNote: 'Sent at most once an hour while it lasts.',
    bodyHtml: `
      <h2>LegalNote can't join meetings</h2>
      <p>LegalNote has insufficient credit balance, so it can't join any meeting until the balance is topped up.</p>
      <p><strong>What to do:</strong> top up the credit balance in the meeting service's billing page, and check that automatic top-up is on with a working card.</p>
      <p>Solicitors who try to join see a message saying the LegalNote team has been alerted, with a button to email support.</p>
    `,
  });
  try {
    return await sendEmail({
      from: 'LegalNote\u2122 <noreply@legalnote.ai>',
      to: 'support@legalnote.ai',
      subject: "Urgent: LegalNote has insufficient credit and can't join meetings",
      html: emailHtml,
    });
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
}
