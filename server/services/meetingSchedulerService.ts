import { google, calendar_v3 } from 'googleapis';
import { Client } from '@microsoft/microsoft-graph-client';
import { storage } from '../storage';
import type { ScheduledMeeting, InsertScheduledMeeting, CalendarIntegration } from '@shared/schema';
import { recallService } from './recallService';
import { sendPreConsentEmail, sendMeetingReminderEmail, sendClientMeetingReminderEmail, publicFacingDisplayName } from '../email';
import { senderLabelForUser } from '../clientFacingSender';
import { ensureFreshOutlookToken } from '../oauth';
import { reportCalendarTokenFailure } from '../calendarConnectionHealth';
import { calendarSyncFailureMessage } from '../calendarTokenErrors';
import { shouldSchedulerPollConnection } from '../calendarPollingGate';

export type CalendarSyncFailure = { provider: 'google' | 'outlook'; message: string };

/** Every connected calendar failed. `message` is plain English for the solicitor. */
export class CalendarSyncError extends Error {
  constructor(readonly failures: CalendarSyncFailure[]) {
    super(failures.map((f) => f.message).join(' '));
    this.name = 'CalendarSyncError';
  }
}
import { randomBytes } from 'crypto';
import {
  CONSENT_DECLINED_BOT_MESSAGE,
  consentDeclinedBlocksBot,
  isAbandonedMeetingSubCode,
  isConsentDeclinedImportMessage,
  isUserCancelledImportMessage,
  isWithinBotDeployWindow,
  messageForAbandonedSubCode,
} from '@shared/liveBotLifecycle';
import { isInManualJoinWindow } from '@shared/meetingBotRejoin';
import type { MeetingImport } from '@shared/schema';
import { emailConsentAtJoin, isReceivedCalendarMeeting, withCalendarOrganizer } from '@shared/meetingAttendees';
import { consentScriptFor, consentScriptForScheduledMeeting } from '@shared/matterKinds';
import { activeBotRefusalMessage, isBotStillActive, isSameMeetingLink } from '@shared/botSendGuard';
import { initialBotTileState } from '@shared/botTile';
import {
  detectMeetingPlatform,
  extractMeetingLink,
  unwrapSafeLink,
  type MeetingPlatform,
} from '@shared/meetingLinks';

const APP_BASE_URL = process.env.APP_URL?.replace(/\/$/, '') || 'https://legalnote.ai';

interface CalendarMeeting {
  id: string;
  title: string;
  description?: string;
  startTime: Date;
  endTime?: Date;
  meetingUrl?: string;
  meetingPlatform?: 'zoom' | 'teams' | 'meet' | 'webex';
  attendees: Array<{
    email: string;
    name?: string;
    responseStatus?: string;
  }>;
}

function refreshGoogleToken(
  refreshToken: string,
  integration: CalendarIntegration
): Promise<string> {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new Error('Google OAuth credentials not configured');
  }

  const oauth2Client = new google.auth.OAuth2(clientId, clientSecret);
  oauth2Client.setCredentials({ refresh_token: refreshToken });

  return new Promise(async (resolve, reject) => {
    try {
      const { credentials } = await oauth2Client.refreshAccessToken();
      const newAccessToken = credentials.access_token;

      if (!newAccessToken) {
        reject(new Error('Failed to refresh Google access token'));
        return;
      }

      await storage.saveCalendarIntegration({
        userId: integration.userId,
        provider: 'google',
        accessToken: newAccessToken,
        refreshToken: integration.refreshToken || undefined,
        expiresAt: credentials.expiry_date ? new Date(credentials.expiry_date) : undefined,
        calendarId: integration.calendarId || undefined,
        email: integration.email || undefined,
      });

      resolve(newAccessToken);
    } catch (error) {
      reject(error);
    }
  });
}

async function getValidAccessToken(userId: string): Promise<{ token: string; integration: CalendarIntegration }> {
  const integration = await storage.getCalendarIntegration(userId, 'google');

  if (!integration) {
    throw new Error('Calendar not connected for this user');
  }

  const now = new Date();
  const expiresAt = integration.expiresAt ? new Date(integration.expiresAt) : null;
  const needsRefresh = !expiresAt || expiresAt.getTime() - now.getTime() < 5 * 60 * 1000;

  if (needsRefresh && integration.refreshToken) {
    let newToken: string;
    try {
      newToken = await refreshGoogleToken(integration.refreshToken, integration);
    } catch (refreshErr) {
      void reportCalendarTokenFailure(storage, userId, 'google', refreshErr);
      throw refreshErr;
    }
    const updated = await storage.getCalendarIntegration(userId, 'google');
    if (!updated) {
      throw new Error('Failed to retrieve updated integration');
    }
    return { token: newToken, integration: updated };
  }

  return { token: integration.accessToken, integration };
}

function extractMeetingUrl(event: calendar_v3.Schema$Event): { url?: string; platform?: MeetingPlatform } {
  for (const entry of event.conferenceData?.entryPoints ?? []) {
    if (entry.entryPointType !== 'video' || !entry.uri) continue;
    const platform = detectMeetingPlatform(entry.uri);
    if (platform) return { url: entry.uri, platform };
  }

  if (event.hangoutLink) {
    return { url: event.hangoutLink, platform: 'meet' };
  }

  return extractMeetingLink(`${event.description || ''} ${event.location || ''}`);
}

function parseAttendees(event: calendar_v3.Schema$Event): CalendarMeeting['attendees'] {
  if (!event.attendees) {
    return [];
  }

  return event.attendees
    .filter(a => a.email && !a.self)
    .map(a => ({
      email: a.email!,
      name: a.displayName || undefined,
      responseStatus: a.responseStatus || undefined,
    }));
}

interface OutlookCalendarEvent {
  id?: string;
  subject?: string;
  body?: { content?: string };
  start?: { dateTime?: string };
  end?: { dateTime?: string };
  location?: { displayName?: string };
  onlineMeeting?: { joinUrl?: string };
  onlineMeetingUrl?: string;
  isAllDay?: boolean;
  isOrganizer?: boolean;
  organizer?: { emailAddress?: { address?: string; name?: string } };
  attendees?: Array<{
    emailAddress?: { address?: string; name?: string };
    status?: { response?: string };
    type?: string;
  }>;
}

function extractOutlookMeetingUrl(event: OutlookCalendarEvent): { url?: string; platform?: MeetingPlatform } {
  const onlineJoin = event.onlineMeeting?.joinUrl || event.onlineMeetingUrl;
  if (onlineJoin) {
    const url = unwrapSafeLink(onlineJoin);
    return { url, platform: detectMeetingPlatform(url) ?? 'teams' };
  }

  return extractMeetingLink(`${event.body?.content || ''} ${event.location?.displayName || ''}`);
}

function parseOutlookAttendees(event: OutlookCalendarEvent): CalendarMeeting['attendees'] {
  if (!event.attendees) {
    return [];
  }

  return event.attendees
    .filter(a => a.emailAddress?.address && a.type !== 'resource')
    .map(a => ({
      email: a.emailAddress!.address!,
      name: a.emailAddress!.name || undefined,
      responseStatus: a.status?.response || undefined,
    }));
}

/**
 * Meetings that already happened are read too, in their own request so they never use up the
 * room for upcoming ones. Handwriting synced from a smartpen later is matched to the meeting it
 * was written in, and an in-person meeting is often put in the calendar on the day or afterwards.
 * Only the stored list changes: reminders, consent emails and bots all look at future meetings.
 */
export const CALENDAR_LOOKBACK_HOURS = 48;

/** One list of events from two windows, without the event that spans "now" twice. */
export function mergeCalendarWindows<T extends { id?: string | null }>(past: T[], ahead: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const e of [...past, ...ahead]) {
    if (e.id) {
      if (seen.has(e.id)) continue;
      seen.add(e.id);
    }
    out.push(e);
  }
  return out;
}

function hasCalendarConnection(integration: CalendarIntegration | undefined): boolean {
  return !!(integration?.accessToken && integration.accessToken !== 'replit-managed');
}

export class MeetingSchedulerService {
  /**
   * Reads the user's connected calendars and saves upcoming meetings.
   * `fromScheduler`: the 5-minute background run. It skips a connection Google/Microsoft
   * has already refused (retrying it once a day) instead of failing on it every run.
   * A sync the solicitor asks for always tries every connection.
   */
  async pollCalendarMeetings(userId: string, opts: { fromScheduler?: boolean } = {}): Promise<ScheduledMeeting[]> {
    const googleIntegration = await storage.getCalendarIntegration(userId, 'google');
    const outlookIntegration = await storage.getCalendarIntegration(userId, 'outlook');
    const hasGoogle = hasCalendarConnection(googleIntegration);
    const hasOutlook = hasCalendarConnection(outlookIntegration);

    if (!hasGoogle && !hasOutlook) {
      throw new Error('Calendar not connected for this user');
    }

    const now = Date.now();
    const shouldPoll = (provider: 'google' | 'outlook', integration: CalendarIntegration | undefined): boolean => {
      if (!opts.fromScheduler || !integration?.needsReconnectSince) return true;
      const key = `${userId}:${provider}`;
      if (!shouldSchedulerPollConnection({
        needsReconnectSince: integration.needsReconnectSince,
        lastProbeAt: this.reconnectProbeAt.get(key),
        now,
      })) return false;
      this.reconnectProbeAt.set(key, now);
      return true;
    };

    const scheduledMeetings: ScheduledMeeting[] = [];
    const failures: CalendarSyncFailure[] = [];

    // Each calendar is read on its own, so one broken connection never hides the other's meetings.
    const providers: Array<['google' | 'outlook', () => Promise<ScheduledMeeting[]>]> = [];
    if (hasGoogle && shouldPoll('google', googleIntegration)) providers.push(['google', () => this.pollGoogleCalendarMeetings(userId)]);
    if (hasOutlook && shouldPoll('outlook', outlookIntegration)) providers.push(['outlook', () => this.pollOutlookCalendarMeetings(userId)]);

    if (providers.length === 0) {
      // Every connection is waiting for the solicitor to reconnect; the dashboard already says so.
      return [];
    }
    console.log(`[MEETING_SCHEDULER] Polling calendar for user ${userId}`);
    for (const [provider, poll] of providers) {
      try {
        scheduledMeetings.push(...await poll());
      } catch (err) {
        const raw = err instanceof Error
          ? `${err.message} ${JSON.stringify((err as { body?: unknown; response?: { data?: unknown } }).body ?? (err as { response?: { data?: unknown } }).response?.data ?? '')}`
          : String(err);
        console.warn(`[MEETING_SCHEDULER] ${provider} calendar could not be read for user ${userId}: ${raw.slice(0, 300)}`);
        // Graph returns "Outlook switched off" (AADSTS500014) on the API call, not the token
        // refresh, so flag it here too: the dashboard then says so and scheduling uses Google.
        void reportCalendarTokenFailure(storage, userId, provider, raw);
        failures.push({ provider, message: calendarSyncFailureMessage(provider, raw) });
      }
    }

    if (failures.length > 0 && failures.length === providers.length) {
      throw new CalendarSyncError(failures);
    }

    console.log(`[MEETING_SCHEDULER] Found ${scheduledMeetings.length} meetings for user ${userId}`);
    this.lastSyncFailures.set(userId, failures);
    return scheduledMeetings;
  }

  /** Calendars that couldn't be read on this user's last sync (the others still synced). */
  readonly lastSyncFailures = new Map<string, CalendarSyncFailure[]>();

  /** When the scheduler last retried a refused connection, keyed `${userId}:${provider}`. */
  private readonly reconnectProbeAt = new Map<string, number>();

  private async pollGoogleCalendarMeetings(userId: string): Promise<ScheduledMeeting[]> {
    const { token } = await getValidAccessToken(userId);

    const oauth2Client = new google.auth.OAuth2();
    oauth2Client.setCredentials({ access_token: token });

    const calendar = google.calendar({ version: 'v3', auth: oauth2Client });

    const now = new Date();
    const thirtyDaysAhead = new Date();
    thirtyDaysAhead.setDate(thirtyDaysAhead.getDate() + 30);

    const lookback = new Date(now.getTime() - CALENDAR_LOOKBACK_HOURS * 3_600_000);
    const list = (from: Date, to: Date, maxResults: number): Promise<{ data: calendar_v3.Schema$Events }> =>
      calendar.events.list({
        calendarId: 'primary',
        timeMin: from.toISOString(),
        timeMax: to.toISOString(),
        singleEvents: true,
        orderBy: 'startTime',
        maxResults,
        // Required for conferenceData / reliable Meet entry points on list responses
        conferenceDataVersion: 1,
      } as calendar_v3.Params$Resource$Events$List);
    const [response, past] = await Promise.all([
      list(now, thirtyDaysAhead, 50),
      // A failed look-back never stops the upcoming meetings syncing.
      list(lookback, now, 100).catch((err) => {
        console.warn(`[MEETING_SCHEDULER] Google look-back could not be read for user ${userId}: ${String(err?.message || err).slice(0, 200)}`);
        return null;
      }),
    ]);

    const events = mergeCalendarWindows(past?.data.items || [], response.data.items || []);
    const scheduledMeetings: ScheduledMeeting[] = [];

    for (const event of events) {
      if (!event.id || !event.summary) continue;

      if (event.start?.date && !event.start?.dateTime) continue;

      const startTime = event.start?.dateTime ? new Date(event.start.dateTime) : null;
      const endTime = event.end?.dateTime ? new Date(event.end.dateTime) : null;

      if (!startTime) continue;

      const { url: meetingUrl, platform: meetingPlatform } = extractMeetingUrl(event);
      const attendees = withCalendarOrganizer(parseAttendees(event), {
        email: event.organizer?.email,
        name: event.organizer?.displayName,
        self: event.organizer?.self,
      });

      const validPlatforms = ['zoom', 'teams', 'meet', 'webex'] as const;
      const validatedPlatform = validPlatforms.includes(meetingPlatform as typeof validPlatforms[number])
        ? (meetingPlatform as typeof validPlatforms[number])
        : undefined;

      const meetingData: InsertScheduledMeeting = {
        userId,
        calendarEventId: event.id,
        calendarProvider: 'google',
        title: event.summary,
        description: event.description || undefined,
        meetingUrl: meetingUrl || undefined,
        meetingPlatform: validatedPlatform,
        startTime,
        endTime: endTime || undefined,
        attendees: attendees,
        clientEmail: undefined,
        clientName: undefined,
        autoRecordEnabled: false,
        consentStatus: 'pending',
        status: 'scheduled',
        lastPolledAt: new Date(),
      };

      const meeting = await storage.createScheduledMeeting(meetingData);
      scheduledMeetings.push(meeting);
    }

    return scheduledMeetings;
  }

  private async pollOutlookCalendarMeetings(userId: string): Promise<ScheduledMeeting[]> {
    const accessToken = await ensureFreshOutlookToken(storage, userId, APP_BASE_URL);
    const graphClient = Client.initWithMiddleware({
      authProvider: { getAccessToken: async () => accessToken },
    });

    const now = new Date();
    const thirtyDaysAhead = new Date();
    thirtyDaysAhead.setDate(thirtyDaysAhead.getDate() + 30);

    const lookback = new Date(now.getTime() - CALENDAR_LOOKBACK_HOURS * 3_600_000);
    const view = (from: Date, to: Date) =>
      graphClient
        .api('/me/calendarView')
        .query({
          startDateTime: from.toISOString(),
          endDateTime: to.toISOString(),
          $top: 100,
          $orderby: 'start/dateTime',
          $select:
            'id,subject,body,start,end,location,isAllDay,attendees,organizer,isOrganizer,onlineMeeting,onlineMeetingUrl',
        })
        .get();
    const [response, past] = await Promise.all([
      view(now, thirtyDaysAhead),
      // A failed look-back never stops the upcoming meetings syncing.
      view(lookback, now).catch((err: unknown) => {
        console.warn(`[MEETING_SCHEDULER] Outlook look-back could not be read for user ${userId}: ${String((err as Error)?.message || err).slice(0, 200)}`);
        return null;
      }),
    ]);

    const events: OutlookCalendarEvent[] = mergeCalendarWindows<OutlookCalendarEvent>(past?.value || [], response.value || []);
    const scheduledMeetings: ScheduledMeeting[] = [];

    for (const event of events) {
      if (!event.id || !event.subject) continue;
      if (event.isAllDay || !event.start?.dateTime) continue;

      const startTime = new Date(event.start.dateTime);
      const endTime = event.end?.dateTime ? new Date(event.end.dateTime) : null;

      if (Number.isNaN(startTime.getTime())) continue;

      const { url: meetingUrl, platform: meetingPlatform } = extractOutlookMeetingUrl(event);
      const attendees = withCalendarOrganizer(parseOutlookAttendees(event), {
        email: event.organizer?.emailAddress?.address,
        name: event.organizer?.emailAddress?.name,
        self: event.isOrganizer,
      });

      const validPlatforms = ['zoom', 'teams', 'meet', 'webex'] as const;
      const validatedPlatform = validPlatforms.includes(meetingPlatform as typeof validPlatforms[number])
        ? (meetingPlatform as typeof validPlatforms[number])
        : undefined;

      // The same call can sit in two calendars (a /talk booking keeps the Teams link
      // in Outlook and sends the invite from Google). Keep one card per join link.
      if (meetingUrl) {
        const sameCall = await storage.getScheduledMeetingByMeetingUrl(userId, meetingUrl);
        if (sameCall && !(sameCall.calendarProvider === 'outlook' && sameCall.calendarEventId === event.id)) {
          continue;
        }
      }

      const meetingData: InsertScheduledMeeting = {
        userId,
        calendarEventId: event.id,
        calendarProvider: 'outlook',
        title: event.subject,
        description: event.body?.content || undefined,
        meetingUrl: meetingUrl || undefined,
        meetingPlatform: validatedPlatform,
        startTime,
        endTime: endTime || undefined,
        attendees,
        clientEmail: undefined,
        clientName: undefined,
        autoRecordEnabled: false,
        consentStatus: 'pending',
        status: 'scheduled',
        lastPolledAt: new Date(),
      };

      const meeting = await storage.createScheduledMeeting(meetingData);
      scheduledMeetings.push(meeting);
    }

    return scheduledMeetings;
  }

  /**
   * Re-fetch the join URL from the linked Google/Outlook calendar event and persist it.
   * Used when a LegalNote-scheduled meeting is missing meetingUrl (e.g. wiped by an older sync).
   */
  async refreshMeetingUrlFromCalendar(meeting: ScheduledMeeting): Promise<ScheduledMeeting> {
    if (!meeting.calendarEventId || meeting.calendarEventId.startsWith('rescheduled-')) {
      return meeting;
    }

    const validPlatforms = ['zoom', 'teams', 'meet', 'webex'] as const;
    let meetingUrl: string | undefined;
    let meetingPlatform: (typeof validPlatforms)[number] | undefined;

    if (meeting.calendarProvider === 'outlook') {
      const accessToken = await ensureFreshOutlookToken(storage, meeting.userId, APP_BASE_URL);
      const graphClient = Client.initWithMiddleware({
        authProvider: { getAccessToken: async () => accessToken },
      });
      const event = (await graphClient
        .api(`/me/events/${meeting.calendarEventId}`)
        .select('id,body,location,onlineMeeting,onlineMeetingUrl')
        .get()) as OutlookCalendarEvent;
      const extracted = extractOutlookMeetingUrl(event);
      meetingUrl = extracted.url;
      if (validPlatforms.includes(extracted.platform as (typeof validPlatforms)[number])) {
        meetingPlatform = extracted.platform as (typeof validPlatforms)[number];
      }
    } else {
      const { token } = await getValidAccessToken(meeting.userId);
      const oauth2Client = new google.auth.OAuth2();
      oauth2Client.setCredentials({ access_token: token });
      const calendar = google.calendar({ version: 'v3', auth: oauth2Client });
      const response = await calendar.events.get({
        calendarId: 'primary',
        eventId: meeting.calendarEventId,
        conferenceDataVersion: 1,
      });
      const extracted = extractMeetingUrl(response.data);
      meetingUrl = extracted.url;
      if (validPlatforms.includes(extracted.platform as (typeof validPlatforms)[number])) {
        meetingPlatform = extracted.platform as (typeof validPlatforms)[number];
      }
    }

    if (!meetingUrl) {
      return meeting;
    }

    const updated = await storage.updateScheduledMeeting(meeting.id, {
      meetingUrl,
      meetingPlatform: meetingPlatform || meeting.meetingPlatform || null,
    });
    return updated || meeting;
  }

  async sendConsentEmailForMeeting(meeting: ScheduledMeeting): Promise<boolean> {
    if (!meeting.clientEmail) {
      console.log(`[MEETING_SCHEDULER] No client email for meeting ${meeting.id}`);
      return false;
    }

    const recipientName =
      publicFacingDisplayName(meeting.clientName) ||
      (Array.isArray(meeting.attendees)
        ? (meeting.attendees as Array<{ email?: string; name?: string }>)
            .find(
              (a) =>
                typeof a?.email === "string" &&
                a.email.trim().toLowerCase() === meeting.clientEmail!.trim().toLowerCase(),
            )
            ?.name?.trim()
        : undefined);
    const resolvedRecipientName = publicFacingDisplayName(recipientName) || undefined;

    const consentToken = randomBytes(32).toString('hex');
    const baseUrl = process.env.APP_URL?.replace(/\/$/, '') || 'https://legalnote.ai';
    const consentUrl = `${baseUrl}/consent/${consentToken}`;

    // Stored copy only - outbound HTML is owned by sendPreConsentEmail (no matter titles / PII).
    const sender = await senderLabelForUser(meeting.userId);
    const emailSubject = 'Recording consent request';
    const emailBody = [
      `${sender.capitalised} has requested recording consent for an upcoming meeting.`,
      'Respond via the LegalNote consent link. No matter details are included in this email.',
      consentUrl,
    ].join('\n\n');

    const preConsentEmail = await storage.createPreConsentEmail({
      userId: meeting.userId,
      recipientEmail: meeting.clientEmail,
      // The column is required, but a calendar often has no real name for someone.
      recipientName: resolvedRecipientName ?? meeting.clientEmail,
      meetingPlatform: (['zoom', 'teams', 'meet', 'webex'] as const).includes(
        meeting.meetingPlatform as 'zoom' | 'teams' | 'meet' | 'webex'
      ) ? (meeting.meetingPlatform as 'zoom' | 'teams' | 'meet' | 'webex') : undefined,
      scheduledMeetingTime: meeting.startTime,
      meetingUrl: meeting.meetingUrl || undefined,
      emailSubject,
      emailBody,
      consentToken,
      emailStatus: 'pending',
      expiresAt: meeting.startTime,
    });

    try {
      const result = await sendPreConsentEmail({
        to: meeting.clientEmail,
        recipientName: resolvedRecipientName,
        consentUrl,
        scheduledMeetingTime: meeting.startTime,
        senderLabel: sender.capitalised,
        recordingType: meeting.recordingType,
        replyTo: (await storage.getUser(meeting.userId))?.email || undefined,
      });
      if (!result.success) {
        throw new Error(result.error || 'Email provider rejected the consent email');
      }

      await storage.updatePreConsentEmail(preConsentEmail.id, { emailStatus: 'sent' });
      await storage.updateScheduledMeeting(meeting.id, {
        consentStatus: 'sent',
        preConsentEmailId: preConsentEmail.id,
      });

      console.log(`[MEETING_SCHEDULER] Sent consent email for meeting ${meeting.id}`);
      return true;
    } catch (error) {
      console.error(`[MEETING_SCHEDULER] Failed to send consent email:`, error);
      await storage.updatePreConsentEmail(preConsentEmail.id, { emailStatus: 'failed' });
      return false;
    }
  }

  /**
   * The bot can already be in the call when a decline arrives, because it deploys
   * before the start time and the consent link stays open until then.
   */
  async removeBotAfterEmailDecline(meeting: ScheduledMeeting): Promise<void> {
    if (!meeting.recallBotId || meeting.botStatus === 'done') return;

    let botLeft = false;
    let leaveError: string | undefined;
    try {
      await recallService.leaveCall(meeting.recallBotId);
      botLeft = true;
    } catch (err) {
      leaveError = err instanceof Error ? err.message : String(err);
      console.error(`[MEETING_SCHEDULER] leaveCall failed on email decline for bot ${meeting.recallBotId}:`, leaveError);
    }

    if (meeting.meetingImportId) {
      await storage.updateMeetingImport(meeting.meetingImportId, {
        status: 'failed',
        botStatus: botLeft ? 'left_consent_declined' : 'consent_declined',
        errorMessage: 'Recording declined by email - LegalNote left the call',
        consentConfirmed: false,
      });
    }

    await storage.createAuditLog({
      eventType: 'consent_declined',
      userId: meeting.userId,
      caseId: meeting.caseId || undefined,
      ipAddress: 'server-process',
      metadata: {
        meetingId: meeting.id,
        importId: meeting.meetingImportId,
        botId: meeting.recallBotId,
        source: 'pre_consent_email',
        botLeft,
        ...(leaveError ? { leaveError } : {}),
      },
      severity: 'warning',
    });
  }

  /** Automatic (cron) deploy. Returns whether a bot was sent. */
  async deployBotForMeeting(meeting: ScheduledMeeting): Promise<boolean> {
    const result = await this.sendBot(meeting, { manual: false });
    return result.success;
  }

  /**
   * The solicitor pressed Send (or Send back in) on the meeting card. Works from
   * 5 minutes before the start until 15 minutes after the scheduled end. A bot
   * sent after an earlier one left continues the same meeting: one note, and
   * consent already given in this meeting carries over.
   */
  async sendBotFromCard(
    meeting: ScheduledMeeting,
  ): Promise<{ success: boolean; reason?: string; importId?: string; botId?: string; rejoin?: boolean; alreadyActive?: boolean }> {
    return this.sendBot(meeting, { manual: true });
  }

  /** Why the previous part of this meeting stops a new bot, or null if it doesn't. */
  previousPartBlocksSend(previous: MeetingImport): string | null {
    if (previous.botStatus === 'left_consent_declined' || isConsentDeclinedImportMessage(previous.errorMessage)) {
      return 'The client declined recording earlier in this meeting, so LegalNote will not go back in.';
    }
    if (isBotStillActive(previous)) return activeBotRefusalMessage(previous);
    return null;
  }

  /**
   * A bot of this user's that is joining, waiting or in the call for the same
   * meeting link, wherever it was sent from (card, meeting prompt, Capture).
   */
  async findActiveBotForLink(userId: string, meetingUrl: string | null | undefined): Promise<MeetingImport | undefined> {
    if (!meetingUrl) return undefined;
    const imports = await storage.getMeetingImportsByUser(userId);
    return imports
      .filter((imp) => imp.recallBotId && isSameMeetingLink(imp.meetingUrl, meetingUrl) && isBotStillActive(imp))
      .sort((a, b) => new Date(b.createdAt as any).getTime() - new Date(a.createdAt as any).getTime())[0];
  }

  /**
   * The earlier part a new bot should continue: one that recorded, wasn't cancelled or
   * failed. Its note may already be made or on its way: the later part joins the whole
   * meeting and updates that note (or offers the update once it was edited or adopted).
   */
  isContinuablePart(previous: MeetingImport | undefined): previous is MeetingImport {
    if (!previous) return false;
    if (isUserCancelledImportMessage(previous.errorMessage)) return false;
    if (previous.status === 'failed' || previous.status === 'discarded') return false;
    // It recorded something: Recall gave a recording, or the bot reached the recording state.
    return !!previous.recallRecordingId || previous.botStatus === 'in_call_recording'
      || previous.botStatus === 'call_ended' || previous.botStatus === 'done' || previous.botStatus === 'recording_done';
  }

  private async sendBot(
    meeting: ScheduledMeeting,
    opts: { manual: boolean },
  ): Promise<{ success: boolean; reason?: string; importId?: string; botId?: string; rejoin?: boolean; alreadyActive?: boolean }> {
    if (consentDeclinedBlocksBot(meeting.consentStatus)) {
      console.log(`[MEETING_SCHEDULER] Skipping bot deploy for meeting ${meeting.id} - recording declined by email`);
      return { success: false, reason: CONSENT_DECLINED_BOT_MESSAGE };
    }

    if (!meeting.meetingUrl) {
      console.error(`[MEETING_SCHEDULER] No meeting URL for meeting ${meeting.id}`);
      await storage.updateScheduledMeeting(meeting.id, { botStatus: 'failed' });
      await this.notifyRecordingFailure(meeting, 'No meeting link available for LegalNote to join');
      return { success: false, reason: 'This meeting has no join link. Add it in Edit Meeting, then try again.' };
    }

    const inWindow = opts.manual
      ? isInManualJoinWindow(meeting)
      : isWithinBotDeployWindow(new Date(meeting.startTime));
    if (!inWindow) {
      console.log(
        `[MEETING_SCHEDULER] Skipping bot deploy for meeting ${meeting.id} — outside deploy window`,
      );
      return {
        success: false,
        reason: opts.manual
          ? 'LegalNote can join from an hour before the start until 15 minutes after the scheduled end.'
          : 'LegalNote can join from 5 minutes before the start until 15 minutes after the scheduled end.',
      };
    }

    if (!recallService.isConfigured()) {
      console.error(`[MEETING_SCHEDULER] Recall.ai not configured`);
      await storage.updateScheduledMeeting(meeting.id, { botStatus: 'failed' });
      await this.notifyRecordingFailure(meeting, 'Recording service is not configured');
      return { success: false, reason: 'The recording service is not available right now. Please take your own notes.' };
    }

    const previous = meeting.meetingImportId
      ? await storage.getMeetingImport(meeting.meetingImportId)
      : undefined;
    if (previous) {
      const blocked = this.previousPartBlocksSend(previous);
      if (blocked) {
        return isBotStillActive(previous)
          ? { success: false, reason: blocked, alreadyActive: true, importId: previous.id, botId: previous.recallBotId || undefined }
          : { success: false, reason: blocked };
      }
    }
    // One bot per meeting: a bot sent for the same link from anywhere else counts too.
    const sameLink = await this.findActiveBotForLink(meeting.userId, meeting.meetingUrl);
    if (sameLink) {
      if (meeting.meetingImportId !== sameLink.id) {
        await storage.updateScheduledMeeting(meeting.id, { meetingImportId: sameLink.id, recallBotId: sameLink.recallBotId });
      }
      return {
        success: false,
        reason: activeBotRefusalMessage(sameLink),
        alreadyActive: true,
        importId: sameLink.id,
        botId: sameLink.recallBotId || undefined,
      };
    }
    const continues = opts.manual && this.isContinuablePart(previous) ? previous : undefined;

    const isRetry = !!meeting.recallBotId && meeting.botStatus === 'failed';

    try {
      await storage.updateScheduledMeeting(meeting.id, { botStatus: 'waiting' });

      // Consent everyone gave by email before the meeting counts, so it isn't asked for again.
      // Otherwise it is taken in the meeting, and the picture starts on "Awaiting consent",
      // unless this is a rejoin where consent was already given.
      let emailConsent: ReturnType<typeof emailConsentAtJoin> = { approved: false, linkTo: undefined };
      try {
        emailConsent = emailConsentAtJoin(await storage.getPreConsentEmailsByUser(meeting.userId), meeting);
      } catch (err) {
        console.warn(`[MEETING_SCHEDULER] Could not check consent emails for meeting ${meeting.id}:`, err);
      }
      const consentByEmail = emailConsent.approved && !continues?.consentConfirmed;
      const tile = initialBotTileState({
        consentMode: consentByEmail ? 'pre_confirmed' : 'in_meeting',
        consentConfirmed: continues?.consentConfirmed || consentByEmail,
      });
      const bot = await recallService.createBot(meeting.meetingUrl, 'LegalNote', { tile });
      const platform = recallService.detectMeetingPlatform(meeting.meetingUrl);

      // Participant notice when the linked matter's meeting type means the client is not there.
      // An internal meeting (such as a /talk call) never gets the client attendance-note script,
      // with or without a matter: that is what the consent email told the guest.
      let consentScript: 'client' | 'participant' = consentScriptForScheduledMeeting(meeting.recordingType, 'client');
      if (meeting.caseId) {
        try {
          const linkedCase = await storage.getCase(meeting.caseId, meeting.userId);
          if (linkedCase) {
            consentScript = consentScriptForScheduledMeeting(
              meeting.recordingType,
              consentScriptFor(linkedCase.matterKind, linkedCase.hasExternalAttendees, meeting.recordingType),
            );
          }
        } catch {
          // Keep the client script.
        }
      }

      // Verbal-primary: live import with in_meeting consent (same chain as LiveBot).
      // A rejoin keeps the earlier part's matter and script, and the consent already given.
      const consentCarried = continues?.consentConfirmed === true;
      const meetingImport = await storage.createMeetingImport({
        userId: meeting.userId,
        caseId: continues?.caseId || meeting.caseId || undefined,
        recallBotId: bot.id,
        meetingPlatform: platform || 'teams',
        meetingUrl: meeting.meetingUrl,
        meetingTitle: meeting.title,
        status: 'live',
        botStatus: recallService.getBotStatusCode(bot) || 'joining',
        consentConfirmed: consentCarried || consentByEmail,
        consentMode: consentByEmail ? 'pre_confirmed' : 'in_meeting',
        preConsentEmailId: consentByEmail ? emailConsent.linkTo?.id : undefined,
        consentScript: (continues?.consentScript as 'client' | 'participant' | null | undefined) || consentScript,
        scheduledMeetingId: meeting.id,
        continuesImportId: continues?.id,
      });

      if (consentByEmail && emailConsent.linkTo) {
        // Same record as consent given by link during a meeting.
        await storage.createAuditLog({
          eventType: 'consent_attestation',
          userId: meeting.userId,
          caseId: meetingImport.caseId || undefined,
          ipAddress: 'server-process',
          metadata: {
            importId: meetingImport.id,
            attestationType: 'digital_consent_link',
            consentEmailId: emailConsent.linkTo.id,
            source: 'pre_consent_email_at_join',
            scheduledMeetingId: meeting.id,
          },
          severity: 'info',
        });
      }

      await storage.updateScheduledMeeting(meeting.id, {
        recallBotId: bot.id,
        botStatus: 'joining',
        meetingImportId: meetingImport.id,
        // A meeting marked complete when the bot left is live again.
        ...(meeting.status === 'completed' ? { status: 'scheduled' } : {}),
      });

      if (continues) {
        await storage.createAuditLog({
          eventType: 'live_bot_rejoined',
          userId: meeting.userId,
          caseId: continues.caseId || meeting.caseId || undefined,
          ipAddress: 'server-process',
          metadata: {
            meetingId: meeting.id,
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
        userId: meeting.userId,
        caseId: meeting.caseId || undefined,
        ipAddress: 'server-process',
        metadata: {
          botId: bot.id,
          meetingId: meeting.id,
          importId: meetingImport.id,
          source: 'scheduled_auto_record',
          consentMode: 'in_meeting',
        },
        severity: 'info',
      });

      console.log(
        `[MEETING_SCHEDULER] Deployed bot ${bot.id} for meeting ${meeting.id}${isRetry ? ' (retry)' : ''}${continues ? ' (rejoin)' : ''} — verbal consent mode`,
      );
      return { success: true, importId: meetingImport.id, botId: bot.id, rejoin: !!continues };
    } catch (error) {
      console.error(`[MEETING_SCHEDULER] Failed to deploy bot:`, error);
      await storage.updateScheduledMeeting(meeting.id, { botStatus: 'failed' });
      await this.notifyRecordingFailure(
        meeting,
        error instanceof Error ? error.message : 'LegalNote could not be sent to the meeting',
      );
      const { recallRefusalMessage } = await import('@shared/botSendGuard');
      return { success: false, reason: recallRefusalMessage(error instanceof Error ? error.message : '') };
    }
  }

  /**
   * If a bot never recorded (e.g. waiting-room timeout) and the meeting is still
   * within the deploy window, clear the bot id so cron can redeploy on the next tick.
   */
  private async maybeResetForBotRetry(
    meeting: ScheduledMeeting,
    reason: string,
  ): Promise<boolean> {
    if (!meeting.autoRecordEnabled) return false;
    if (!isWithinBotDeployWindow(new Date(meeting.startTime))) return false;

    if (meeting.meetingImportId) {
      try {
        await storage.updateMeetingImport(meeting.meetingImportId, {
          status: 'failed',
          errorMessage: reason,
        });
      } catch (err) {
        console.warn('[MEETING_SCHEDULER] Failed to mark import failed on retry reset:', err);
      }
    }

    await storage.updateScheduledMeeting(meeting.id, {
      recallBotId: null,
      botStatus: null,
      meetingImportId: null,
    });
    console.log(
      `[MEETING_SCHEDULER] Cleared bot for retry on meeting ${meeting.id}: ${reason}`,
    );
    return true;
  }

  private async notifyRecordingFailure(
    meeting: ScheduledMeeting,
    reason: string,
  ): Promise<void> {
    try {
      await storage.createAuditLog({
        eventType: 'meeting_recording_failed',
        userId: meeting.userId,
        caseId: meeting.caseId || undefined,
        ipAddress: 'server-process',
        metadata: {
          meetingId: meeting.id,
          meetingTitle: meeting.title,
          reason,
        },
        severity: 'warning',
      });
    } catch (err) {
      console.warn('[MEETING_SCHEDULER] Failed to write recording failure audit:', err);
    }
  }

  async checkBotStatus(meeting: ScheduledMeeting): Promise<string | null> {
    if (!meeting.recallBotId) {
      return null;
    }

    try {
      const bot = await recallService.getBot(meeting.recallBotId);
      const statusCode = recallService.getBotStatusCode(bot) || 'unknown';
      const subCode = recallService.getBotSubCode(bot);
      const neverRecorded = recallService.botNeverRecorded(bot);

      let botStatus: string;
      switch (statusCode) {
        case 'ready':
        case 'joining':
        case 'joining_call':
          botStatus = 'joining';
          break;
        case 'in_call_recording':
          botStatus = 'in_call';
          break;
        case 'in_waiting_room':
          botStatus = 'waiting';
          break;
        case 'in_call_not_recording':
          botStatus = 'in_call';
          break;
        case 'done':
        case 'recording_done':
          botStatus = neverRecorded ? 'failed' : 'done';
          break;
        case 'call_ended':
          botStatus = neverRecorded ? 'failed' : 'done';
          break;
        case 'fatal':
        case 'analysis_failed':
          botStatus = 'failed';
          break;
        default:
          botStatus = 'waiting';
      }

      const updates: Partial<ScheduledMeeting> = { botStatus };
      if (botStatus === 'done' && meeting.botStatus !== 'done') {
        updates.status = 'completed';
      }
      await storage.updateScheduledMeeting(meeting.id, updates);

      const freshMeeting = { ...meeting, ...updates };

      if (botStatus === 'failed' && meeting.botStatus !== 'failed') {
        const abandonReason =
          isAbandonedMeetingSubCode(subCode) || neverRecorded
            ? messageForAbandonedSubCode(subCode)
            : `Bot reported status: ${statusCode}`;

        await this.notifyRecordingFailure(freshMeeting, abandonReason);

        if (neverRecorded || isAbandonedMeetingSubCode(subCode)) {
          await this.maybeResetForBotRetry(freshMeeting, abandonReason);
        }
      }

      if (botStatus === 'done' && meeting.botStatus !== 'done' && meeting.caseId) {
        try {
          await this.autoFileRecordingToCase(freshMeeting);
        } catch (err) {
          console.error(`[MEETING_SCHEDULER] Failed to auto-file recording to case:`, err);
        }
      }

      return botStatus;
    } catch (error) {
      console.error(`[MEETING_SCHEDULER] Failed to check bot status:`, error);
      return null;
    }
  }

  async autoFileRecordingToCase(meeting: ScheduledMeeting): Promise<void> {
    if (!meeting.recallBotId || !meeting.caseId) return;
    
    if (meeting.meetingImportId) {
      console.log(`[MEETING_SCHEDULER] Meeting ${meeting.id} already has import ${meeting.meetingImportId}, skipping auto-file`);
      return;
    }

    // Legacy path: imports created only after bot completion (pre-verbal-primary).
    console.log(`[MEETING_SCHEDULER] Auto-filing recording from meeting ${meeting.id} to case ${meeting.caseId}`);

    const existingImport = await recallService.startMeetingImport(
      meeting.userId,
      meeting.recallBotId,
      meeting.caseId,
      false,
      meeting.preConsentEmailId || undefined,
    );

    await storage.updateScheduledMeeting(meeting.id, {
      meetingImportId: existingImport.id,
    });

    console.log(`[MEETING_SCHEDULER] Auto-filed recording ${existingImport.id} to case ${meeting.caseId}`);
  }

  async processConsentResponse(consentToken: string, approved: boolean, ipAddress: string): Promise<boolean> {
    const preConsentEmail = await storage.getPreConsentEmailByToken(consentToken);
    if (!preConsentEmail) {
      return false;
    }

    if (approved) {
      await storage.acknowledgePreConsentEmail(preConsentEmail.id, ipAddress);
    }

    const meetings = await storage.getScheduledMeetingsByUser(preConsentEmail.userId);
    const meeting = meetings.find(m => m.preConsentEmailId === preConsentEmail.id);

    if (meeting) {
      await storage.updateScheduledMeeting(meeting.id, {
        consentStatus: approved ? 'approved' : 'declined',
      });
    }

    return true;
  }

  /**
   * Email + in-app reminders at ~30 and ~10 minutes before each upcoming synced meeting.
   * Deduped via reminder30mSentAt / reminder10mSentAt.
   */
  async sendDueMeetingReminders(): Promise<void> {
    for (const minutesBefore of [30, 10] as const) {
      const meetings = await storage.getMeetingsNeedingReminders(minutesBefore);
      for (const meeting of meetings) {
        try {
          await this.sendMeetingReminder(meeting, minutesBefore);
        } catch (error) {
          console.error(
            `[MEETING_SCHEDULER] Failed ${minutesBefore}m reminder for meeting ${meeting.id}:`,
            error,
          );
        }
      }
    }

    for (const minutesBefore of [30, 10] as const) {
      const meetings = await storage.getMeetingsNeedingClientReminders(minutesBefore);
      for (const meeting of meetings) {
        try {
          await this.sendClientMeetingReminder(meeting, minutesBefore);
        } catch (error) {
          console.error(
            `[MEETING_SCHEDULER] Failed client ${minutesBefore}m reminder for meeting ${meeting.id}:`,
            error,
          );
        }
      }
    }
  }

  private async sendClientMeetingReminder(
    meeting: ScheduledMeeting,
    minutesBefore: 30 | 10,
  ): Promise<void> {
    if (!meeting.clientEmail || !meeting.meetingUrl) return;
    // The recipient of a received invitation is there for consent; they did not
    // book through LegalNote and should not get its join reminders.
    if (isReceivedCalendarMeeting(meeting.attendees)) return;

    const user = await storage.getUser(meeting.userId);
    let firmName: string | null = null;
    let firmLogoUrl: string | null = null;
    if (user?.firmId) {
      const firmProfile = await storage.getFirmProfile(user.firmId);
      firmName = firmProfile?.firmName?.trim() || null;
      firmLogoUrl = firmProfile?.logoUrl?.trim() || null;
    }

    const emailResult = await sendClientMeetingReminderEmail({
      to: meeting.clientEmail,
      clientName: meeting.clientName || undefined,
      meetingTitle: meeting.title,
      startTime: new Date(meeting.startTime),
      kind: minutesBefore,
      meetingUrl: meeting.meetingUrl,
      meetingPlatform: meeting.meetingPlatform || undefined,
      firmName,
      firmLogoUrl,
    });

    if (!emailResult.success) {
      console.error(
        `[MEETING_SCHEDULER] Client ${minutesBefore}m reminder email failed for meeting ${meeting.id}:`,
        emailResult.error,
      );
      return;
    }

    const now = new Date();
    await storage.updateScheduledMeeting(meeting.id, {
      ...(minutesBefore === 30
        ? { clientReminder30mSentAt: now }
        : { clientReminder10mSentAt: now }),
    });

    await storage.createAuditLog({
      eventType: 'client_meeting_reminder',
      userId: meeting.userId,
      caseId: meeting.caseId || undefined,
      severity: 'info',
      metadata: {
        meetingId: meeting.id,
        minutesBefore,
        clientEmail: meeting.clientEmail,
      },
    });

    console.log(
      `[MEETING_SCHEDULER] Sent client ${minutesBefore}m reminder for meeting ${meeting.id} to ${meeting.clientEmail}`,
    );
  }

  private async sendMeetingReminder(
    meeting: ScheduledMeeting,
    minutesBefore: 30 | 10,
  ): Promise<void> {
    const user = await storage.getUser(meeting.userId);
    if (!user?.email) {
      console.warn(`[MEETING_SCHEDULER] No user email for reminder on meeting ${meeting.id}`);
      // Still mark sent so we don't retry forever without a recipient
      await this.markReminderSent(meeting.id, minutesBefore);
      this.maybeScheduleBriefPreGen(meeting, minutesBefore);
      return;
    }

    let caseTitle: string | undefined;
    if (meeting.caseId) {
      const linkedCase = await storage.getCase(meeting.caseId, meeting.userId);
      caseTitle = linkedCase?.title;
    }

    const recipientName = [user.firstName, user.lastName].filter(Boolean).join(' ') || undefined;

    const emailResult = await sendMeetingReminderEmail({
      to: user.email,
      recipientName,
      meetingTitle: meeting.title,
      startTime: new Date(meeting.startTime),
      minutesBefore,
      meetingUrl: meeting.meetingUrl || undefined,
      meetingPlatform: meeting.meetingPlatform || undefined,
      caseTitle,
    });

    if (!emailResult.success) {
      console.error(
        `[MEETING_SCHEDULER] Reminder email failed for meeting ${meeting.id}:`,
        emailResult.error,
      );
      // Do not mark sent — retry on next cron tick
      return;
    }

    await storage.createAuditLog({
      eventType: 'meeting_reminder',
      userId: meeting.userId,
      caseId: meeting.caseId || undefined,
      severity: 'info',
      metadata: {
        meetingId: meeting.id,
        meetingTitle: meeting.title,
        minutesBefore,
        meetingUrl: meeting.meetingUrl || null,
        meetingPlatform: meeting.meetingPlatform || null,
        startTime: new Date(meeting.startTime).toISOString(),
      },
    });

    await this.markReminderSent(meeting.id, minutesBefore);
    console.log(
      `[MEETING_SCHEDULER] Sent ${minutesBefore}m reminder for meeting ${meeting.id} to ${user.email}`,
    );

    this.maybeScheduleBriefPreGen(meeting, minutesBefore);
  }

  /** Fire-and-forget brief pre-gen after a successful T-30 mark (never blocks cron). */
  private maybeScheduleBriefPreGen(
    meeting: ScheduledMeeting,
    minutesBefore: 30 | 10,
  ): void {
    if (minutesBefore !== 30 || !meeting.caseId) return;
    void import("./preMeetingBriefingService").then(({ schedulePreMeetingBriefingPreGen }) => {
      schedulePreMeetingBriefingPreGen(meeting.caseId!, meeting.userId, meeting.id);
    }).catch((error) => {
      console.error(
        `[MEETING_SCHEDULER] Failed to start brief pre-gen for meeting ${meeting.id}:`,
        error,
      );
    });
  }

  private async markReminderSent(meetingId: string, minutesBefore: 30 | 10): Promise<void> {
    const now = new Date();
    if (minutesBefore === 30) {
      await storage.updateScheduledMeeting(meetingId, { reminder30mSentAt: now });
    } else {
      await storage.updateScheduledMeeting(meetingId, { reminder10mSentAt: now });
    }
  }

  async runScheduledTasks(userId: string): Promise<void> {
    // Consent emails are human-initiated only (POST /api/scheduled-meetings/:id/send-consent).
    // Cron must not originate correspondence to calendar attendees.

    const upcomingMeetings = await storage.getUpcomingScheduledMeetings(userId, 1);

    for (const meeting of upcomingMeetings) {
      if (!meeting.recallBotId || meeting.botStatus === 'done') continue;
      if (meeting.botStatus === 'failed' && meeting.meetingImportId) continue;
      await this.checkBotStatus(meeting);
    }

    const meetingsReadyForBot = await storage.getMeetingsReadyForBot(userId);
    for (const meeting of meetingsReadyForBot) {
      await this.deployBotForMeeting(meeting);
    }
  }
}

export const meetingSchedulerService = new MeetingSchedulerService();
