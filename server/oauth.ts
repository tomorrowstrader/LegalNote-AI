import { OAuth2Client } from 'google-auth-library';
import { reportCalendarTokenFailure } from './calendarConnectionHealth';
import type { IStorage } from './storage';
import type { InsertCalendarIntegration } from '@shared/schema';
import crypto from 'crypto';
import {
  getMicrosoftCalendarCredentials,
  mapMicrosoftOAuthErrorCode,
} from './microsoftCredentials';

export { getMicrosoftCalendarCredentials, mapMicrosoftOAuthErrorCode, diagnoseMicrosoftCredentials } from './microsoftCredentials';

// OAuth scopes for calendar access
const GOOGLE_SCOPES = ['https://www.googleapis.com/auth/calendar.events'];

// Read-only list of the user's Google calendars. Only the owner of LegalNote's own booking
// pages (DISCOVERY_BOOKING_OWNER_EMAIL) is asked for it, so /talk can count every calendar
// they have ticked, including ones shared with them. Solicitors' consent screens don't change.
const GOOGLE_CALENDAR_LIST_SCOPE = 'https://www.googleapis.com/auth/calendar.calendarlist.readonly';

export function isBookingOwnerEmail(email: string | null | undefined): boolean {
  const owner = process.env.DISCOVERY_BOOKING_OWNER_EMAIL?.trim().toLowerCase();
  return !!owner && !!email && email.trim().toLowerCase() === owner;
}

// OAuth redirect URIs (will be constructed from environment or request origin)
const getRedirectUri = (baseUrl: string) => {
  return `${baseUrl}/api/calendar/callback/google`;
};

/**
 * Initialize Google OAuth2 Client
 */
export function createGoogleOAuthClient(baseUrl: string): OAuth2Client {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  
  if (!clientId || !clientSecret) {
    throw new Error('Google OAuth credentials not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET');
  }

  const redirectUri = getRedirectUri(baseUrl);
  
  return new OAuth2Client({
    clientId,
    clientSecret,
    redirectUri,
  });
}

/**
 * Generate Google OAuth authorization URL
 */
export function getGoogleAuthUrl(
  client: OAuth2Client,
  state: string,
  options: { includeCalendarList?: boolean } = {},
): string {
  const authUrl = client.generateAuthUrl({
    access_type: 'offline', // Request refresh token
    scope: options.includeCalendarList ? [...GOOGLE_SCOPES, GOOGLE_CALENDAR_LIST_SCOPE] : GOOGLE_SCOPES,
    state, // CSRF protection
    prompt: 'consent', // Force consent screen to ensure refresh token
  });
  
  return authUrl;
}

/**
 * Exchange Google OAuth code for tokens
 */
export async function exchangeGoogleCode(client: OAuth2Client, code: string) {
  const { tokens } = await client.getToken(code);
  
  if (!tokens.access_token) {
    throw new Error('No access token received from Google');
  }

  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token || null,
    expiresAt: tokens.expiry_date ? new Date(tokens.expiry_date) : null,
    email: null, // Will be fetched separately if needed
  };
}

/**
 * Refresh Google OAuth access token using refresh token
 */
export async function refreshGoogleToken(refreshToken: string, baseUrl: string) {
  const client = createGoogleOAuthClient(baseUrl);
  client.setCredentials({ refresh_token: refreshToken });
  
  const { credentials } = await client.refreshAccessToken();
  
  if (!credentials.access_token) {
    throw new Error('Failed to refresh Google access token');
  }

  return {
    accessToken: credentials.access_token,
    refreshToken: credentials.refresh_token || refreshToken, // Use new refresh token if provided
    expiresAt: credentials.expiry_date ? new Date(credentials.expiry_date) : null,
  };
}

/**
 * Check if token is expired or expiring soon (within 5 minutes)
 */
export function isTokenExpiringSoon(expiresAt: Date | null): boolean {
  if (!expiresAt) return false;
  
  const now = new Date();
  const fiveMinutesFromNow = new Date(now.getTime() + 5 * 60 * 1000);
  
  return expiresAt <= fiveMinutesFromNow;
}

/**
 * Automatically refresh token if needed and update in storage
 */
export async function ensureFreshToken(
  storage: IStorage,
  userId: string,
  baseUrl: string
): Promise<string> {
  const connection = await storage.getCalendarIntegration(userId, 'google');
  
  if (!connection) {
    throw new Error('No Google calendar connection found for user');
  }

  // Check if token needs refresh
  if (connection.expiresAt && isTokenExpiringSoon(connection.expiresAt)) {
    if (!connection.refreshToken) {
      throw new Error('Cannot refresh Google token - no refresh token available');
    }

    const newTokens = await refreshGoogleToken(connection.refreshToken, baseUrl);

    // Update storage with new tokens
    const updatedConnection: InsertCalendarIntegration = {
      userId: connection.userId,
      provider: 'google',
      accessToken: newTokens.accessToken,
      refreshToken: newTokens.refreshToken || connection.refreshToken,
      expiresAt: newTokens.expiresAt || undefined,
      calendarId: connection.calendarId || undefined,
      email: connection.email || undefined,
    };

    await storage.saveCalendarIntegration(updatedConnection);
    return newTokens.accessToken;
  }

  // Token is still valid
  return connection.accessToken;
}

/**
 * OAuth state payload that can include sync context
 */
export interface OAuthStatePayload {
  userId: string;
  provider: 'google' | 'outlook';
  popup: boolean;
  nonce: string;
  createdAt: number;
  /** Canonical base URL used when the auth URL was generated (keeps redirect_uri stable). */
  baseUrl?: string;
  // Optional sync context for auto-sync after OAuth
  syncContext?: {
    caseId: string; // UUID string
    deadline: string; // ISO date string
    notes?: string; // Optional deadline notes
    priority?: string; // urgent | deadline-soon | normal
    isAllDay?: boolean; // True if deadline has no specific time
  };
}

/**
 * Generate a cryptographically secure random nonce
 */
export function generateSecureNonce(): string {
  return crypto.randomBytes(16).toString('base64url');
}

/**
 * Sign OAuth state payload using HMAC
 */
export function signOAuthState(payload: OAuthStatePayload): string {
  const secret = process.env.SESSION_SECRET || 'default-oauth-secret-change-in-production';
  
  // JSON stringify the payload
  const payloadJson = JSON.stringify(payload);
  const payloadBase64 = Buffer.from(payloadJson).toString('base64url');
  
  // Create HMAC signature
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(payloadBase64);
  const signature = hmac.digest('base64url');
  
  // Return signed token: payload.signature
  return `${payloadBase64}.${signature}`;
}

/**
 * Verify and decode OAuth state token
 */
export function verifyOAuthState(signedToken: string): OAuthStatePayload | null {
  try {
    const secret = process.env.SESSION_SECRET || 'default-oauth-secret-change-in-production';
    
    // Split token into payload and signature
    const parts = signedToken.split('.');
    if (parts.length !== 2) {
      return null;
    }
    
    const [payloadBase64, signature] = parts;
    
    // Verify signature
    const hmac = crypto.createHmac('sha256', secret);
    hmac.update(payloadBase64);
    const expectedSignature = hmac.digest('base64url');
    
    if (signature !== expectedSignature) {
      console.error('OAuth state signature mismatch');
      return null;
    }
    
    // Decode payload
    const payloadJson = Buffer.from(payloadBase64, 'base64url').toString('utf-8');
    const payload: OAuthStatePayload = JSON.parse(payloadJson);
    
    // Verify token age (expire after 10 minutes)
    const tenMinutes = 10 * 60 * 1000;
    if (Date.now() - payload.createdAt > tenMinutes) {
      console.error('OAuth state expired');
      return null;
    }
    
    return payload;
  } catch (error) {
    console.error('Failed to verify OAuth state:', error);
    return null;
  }
}

/**
 * Generate a random state parameter for CSRF protection (legacy - use signOAuthState instead)
 * @deprecated Use signOAuthState for better security
 */
export function generateOAuthState(): string {
  return crypto.randomBytes(16).toString('base64url');
}

// ─── Microsoft / Outlook OAuth ───────────────────────────────────────────────

const MICROSOFT_SCOPES = [
  'https://graph.microsoft.com/Calendars.ReadWrite',
  'https://graph.microsoft.com/User.Read',
  'offline_access',
];

const getMicrosoftRedirectUri = (baseUrl: string) =>
  `${baseUrl}/api/calendar/callback/outlook`;

export function isMicrosoftCalendarConfigured(): boolean {
  try {
    getMicrosoftCalendarCredentials();
    return true;
  } catch {
    return false;
  }
}

export function getMicrosoftAuthUrl(baseUrl: string, state: string): string {
  const { clientId, tenantId } = getMicrosoftCalendarCredentials();

  const redirectUri = encodeURIComponent(getMicrosoftRedirectUri(baseUrl));
  const scope = encodeURIComponent(MICROSOFT_SCOPES.join(' '));
  const encodedState = encodeURIComponent(state);

  return (
    `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/authorize` +
    `?client_id=${clientId}` +
    `&response_type=code` +
    `&redirect_uri=${redirectUri}` +
    `&scope=${scope}` +
    `&state=${encodedState}` +
    `&prompt=consent`
  );
}

/** URL for a customer's M365 admin to grant tenant-wide consent for calendar scopes. */
export function getMicrosoftAdminConsentUrl(baseUrl: string): string {
  const { clientId } = getMicrosoftCalendarCredentials();
  const redirectUri = encodeURIComponent(getMicrosoftRedirectUri(baseUrl));
  return (
    `https://login.microsoftonline.com/organizations/adminconsent` +
    `?client_id=${clientId}` +
    `&redirect_uri=${redirectUri}`
  );
}

export async function exchangeMicrosoftCode(
  code: string,
  baseUrl: string
): Promise<{
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date | null;
  email: string | null;
}> {
  const { clientId, clientSecret, tenantId } = getMicrosoftCalendarCredentials();

  const params = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    redirect_uri: getMicrosoftRedirectUri(baseUrl),
    grant_type: 'authorization_code',
  });

  const response = await fetch(
    `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    }
  );

  const data = await response.json();

  if (!response.ok || !data.access_token) {
    const azureDetail = data.error_description || data.error || 'Unknown error';
    const code = mapMicrosoftOAuthErrorCode(String(azureDetail));
    throw new Error(code === 'token_exchange_failed' ? `Microsoft token exchange failed: ${azureDetail}` : code);
  }

  let email: string | null = null;
  try {
    const userResponse = await fetch(
      'https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName',
      { headers: { Authorization: `Bearer ${data.access_token}` } }
    );
    const userData = await userResponse.json();
    email = userData.mail || userData.userPrincipalName || null;
  } catch {
    // Non-fatal
  }

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || null,
    expiresAt: data.expires_in ? new Date(Date.now() + data.expires_in * 1000) : null,
    email,
  };
}

export async function refreshMicrosoftToken(
  refreshToken: string,
  baseUrl: string
): Promise<{
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date | null;
}> {
  const { clientId, clientSecret, tenantId } = getMicrosoftCalendarCredentials();

  const params = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
    scope: MICROSOFT_SCOPES.join(' '),
  });

  const response = await fetch(
    `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    }
  );

  const data = await response.json();

  if (!response.ok || !data.access_token) {
    const azureDetail = data.error_description || data.error || 'Unknown error';
    const code = mapMicrosoftOAuthErrorCode(String(azureDetail));
    throw new Error(code === 'token_exchange_failed' ? `Microsoft token refresh failed: ${azureDetail}` : code);
  }

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || refreshToken,
    expiresAt: data.expires_in ? new Date(Date.now() + data.expires_in * 1000) : null,
  };
}

export async function ensureFreshOutlookToken(
  storage: IStorage,
  userId: string,
  baseUrl: string
): Promise<string> {
  const connection = await storage.getCalendarIntegration(userId, 'outlook');

  if (!connection) {
    throw new Error('No Outlook calendar connection found for user');
  }

  if (connection.expiresAt && isTokenExpiringSoon(connection.expiresAt)) {
    if (!connection.refreshToken) {
      throw new Error('Cannot refresh Outlook token - no refresh token available');
    }

    let newTokens: Awaited<ReturnType<typeof refreshMicrosoftToken>>;
    try {
      newTokens = await refreshMicrosoftToken(connection.refreshToken, baseUrl);
    } catch (refreshErr) {
      void reportCalendarTokenFailure(storage, userId, 'outlook', refreshErr);
      throw refreshErr;
    }

    await storage.saveCalendarIntegration({
      userId: connection.userId,
      provider: 'outlook',
      accessToken: newTokens.accessToken,
      refreshToken: newTokens.refreshToken || connection.refreshToken,
      expiresAt: newTokens.expiresAt || undefined,
      email: connection.email || undefined,
    });

    return newTokens.accessToken;
  }

  return connection.accessToken;
}
