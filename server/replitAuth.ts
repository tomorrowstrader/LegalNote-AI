import crypto from "crypto";
import passport from "passport";
import { Strategy as GoogleStrategy } from "passport-google-oauth20";
import * as client from "openid-client";
import { Strategy as MicrosoftStrategy } from "openid-client/passport";
import session from "express-session";
import type { Express, RequestHandler, Request, Response } from "express";
import connectPg from "connect-pg-simple";
import { AuthEmailCollisionError, AuthEmailRequiredError, storage } from "./storage";
import { describeAuthFailure } from "./authLinkedEmail";
import { selfServeFirmHasAccess } from "@shared/selfServeSignup";

const SESSION_TTL = 4 * 60 * 60 * 1000;
const MICROSOFT_LOGIN_SCOPES = "openid profile email https://graph.microsoft.com/User.Read";

/** Reject open redirects - only same-origin relative paths are allowed. */
function sanitizeReturnTo(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  let path = value;
  try {
    if (value.includes("%")) {
      const decoded = decodeURIComponent(value);
      if (decoded !== value) path = decoded;
    }
  } catch {
    return null;
  }
  if (!path.startsWith("/")) return null;
  if (path.startsWith("//")) return null;
  if (path.includes("://")) return null;
  if (path.includes("\\")) return null;
  return path;
}

function storeOAuthReturnTo(req: Request): void {
  const returnTo = sanitizeReturnTo(req.query.returnTo);
  if (returnTo) {
    (req.session as { oauthReturnTo?: string }).oauthReturnTo = returnTo;
  }
}

function consumeOAuthReturnTo(req: Request): string {
  const stored = (req.session as { oauthReturnTo?: string }).oauthReturnTo;
  delete (req.session as { oauthReturnTo?: string }).oauthReturnTo;
  return sanitizeReturnTo(stored) ?? "/";
}

function startOAuthWithReturnTo(
  req: Request,
  res: Response,
  next: (err?: unknown) => void,
  authenticate: (req: Request, res: Response, next: (err?: unknown) => void) => void,
) {
  storeOAuthReturnTo(req);
  req.session.save((saveErr) => {
    if (saveErr) return next(saveErr);
    authenticate(req, res, next);
  });
}

export {
  getAccessAllowlist,
  getAdminUserId,
  isAccessAllowlistEnforced,
  isUserAccessAllowed,
  isUserOnStaticAllowlist,
} from "./accessAllowlist";

import {
  isAccessAllowlistEnforced,
  isUserOnStaticAllowlist,
} from "./accessAllowlist";

/**
 * Full invite-only check: static allowlist, waitlist-approved, or intentional firm membership.
 * Firm membership only counts for evaluation/paid/provisioned firms, or users who were invited
 * onto a firm (invitedBy set). Auto-created personal firms alone must not bypass the allowlist.
 */
export async function resolveUserAccessAllowed(
  userId: string,
  email?: string | null,
): Promise<boolean> {
  if (!isAccessAllowlistEnforced()) return true;
  if (isUserOnStaticAllowlist(userId, email)) return true;

  const dbUser = await storage.getUser(userId);
  if (dbUser?.inviteStatus === "suspended") return false;

  if (dbUser?.firmId) {
    const firm = await storage.getFirm(dbUser.firmId);
    if (firm && isIntentionalFirmAccess(firm, dbUser)) {
      return true;
    }
  }

  const emailToCheck = (email ?? dbUser?.email)?.trim().toLowerCase();
  if (emailToCheck) {
    const waitlistEntry = await storage.getWaitlistEntryByEmail(emailToCheck);
    // Schema statuses: pending | invited | active | declined - treat invited/active as granted.
    if (
      waitlistEntry?.status === "approved" ||
      waitlistEntry?.status === "invited" ||
      waitlistEntry?.status === "active"
    ) {
      return true;
    }
  }

  return false;
}

/** Firm membership that intentionally grants product access (not auto-created personal shells). */
export function isIntentionalFirmAccess(
  firm: {
    isEvaluation?: boolean | null;
    provisionedLeadEmail?: string | null;
    subscriptionStatus?: string | null;
    convertedAt?: Date | string | null;
    selfServeSignupAt?: Date | string | null;
  },
  user: { invitedBy?: string | null },
): boolean {
  // Self-serve firms: access follows the live subscription only (a refund or cancellation ends it,
  // for the admin and for every colleague they invited).
  if (firm.selfServeSignupAt) return selfServeFirmHasAccess(firm.subscriptionStatus);
  if (firm.isEvaluation) return true;
  if (firm.provisionedLeadEmail) return true;
  if (firm.convertedAt) return true;
  const status = String(firm.subscriptionStatus || "").toLowerCase();
  if (status === "active" || status === "trialing") return true;
  // Team invite: firm admin invited this user - do not require env allowlist edits per hire.
  if (user.invitedBy) return true;
  return false;
}

/**
 * Paths that may proceed past the allowlist after a valid session exists.
 * Everything else that uses isAuthenticated is denied with 403.
 * Logout is not listed - it never uses isAuthenticated.
 */
export function isAllowlistExemptPath(method: string, path: string): boolean {
  if (path === "/api/auth/user") return true;
  // Self-serve signup: a signed-in person who hasn't paid yet may create their firm, accept the
  // terms and start checkout. Nothing else (no recording, matters or clients) until the firm pays.
  if (/^\/api\/signup(\/|$)/.test(path)) return true;
  if (method === "POST" && path === "/api/billing/checkout") return true;
  // Invite accept: POST /api/invite/:token/accept
  if (method === "POST" && /^\/api\/invite\/[^/]+\/accept\/?$/.test(path)) {
    return true;
  }
  return false;
}

export function getSession() {
  const pgStore = connectPg(session);
  const sessionStore = new pgStore({
    conString: process.env.DATABASE_URL,
    createTableIfMissing: false,
    ttl: SESSION_TTL / 1000,
    tableName: "sessions",
  });
  const isProduction = process.env.NODE_ENV === "production" || !!process.env.REPLIT_DOMAINS;
  return session({
    secret: process.env.SESSION_SECRET!,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    // Keep active solicitors signed in while they work (e.g. long document production).
    rolling: true,
    cookie: {
      httpOnly: true,
      secure: isProduction,
      sameSite: "lax",
      maxAge: SESSION_TTL,
    },
  });
}

async function upsertGoogleUser(profile: any) {
  const email = profile.emails?.[0]?.value || null;
  const firstName = profile.name?.givenName || null;
  const lastName = profile.name?.familyName || null;
  const profileImageUrl = profile.photos?.[0]?.value || null;

  return storage.resolveGoogleAuthUser({
    providerUserId: profile.id,
    email,
    firstName,
    lastName,
    profileImageUrl,
  });
}

// Sign-in comes back to APP_URL (app.legalnote.ai once the website and app are split).
function getCallbackURL(): string {
  const port = process.env.PORT || "5000";
  return process.env.APP_URL
    ? `${process.env.APP_URL}/api/auth/google/callback`
    : `http://localhost:${port}/api/auth/google/callback`;
}

function getMicrosoftLoginCallbackURL(): string {
  const port = process.env.PORT || "5000";
  return process.env.APP_URL
    ? `${process.env.APP_URL}/api/auth/microsoft/callback`
    : `http://localhost:${port}/api/auth/microsoft/callback`;
}

function buildSessionUser(
  user: {
    id: string;
    email?: string | null;
    firstName?: string | null;
    lastName?: string | null;
    profileImageUrl?: string | null;
  },
  authProvider: "google" | "microsoft",
) {
  return {
    claims: {
      sub: user.id,
      email: user.email ?? null,
      first_name: user.firstName ?? null,
      last_name: user.lastName ?? null,
      profile_image_url: user.profileImageUrl ?? null,
    },
    authProvider,
    expires_at: Math.floor(Date.now() / 1000) + SESSION_TTL / 1000,
  };
}

function completeOAuthLogin(
  req: Request,
  res: Response,
  authenticatedUser?: Express.User | false,
) {
  const redirectPath = consumeOAuthReturnTo(req);
  const sessionUser =
    authenticatedUser && typeof authenticatedUser === "object"
      ? authenticatedUser
      : req.user;
  if (!sessionUser) {
    console.error("[AUTH] OAuth callback completed with no authenticated user");
    return res.redirect("/login?error=session_error");
  }

  // Passport ≥0.6 regenerates the session inside logIn. Do not call
  // req.session.regenerate() first - that races with Passport and can
  // leave a cookie for an empty session → /api/auth/user 401 after redirect.
  req.logIn(sessionUser, (loginErr) => {
    if (loginErr) {
      console.error("[AUTH] Login failed:", loginErr);
      return res.redirect("/login?error=session_error");
    }
    // Readable by the app so "/" can show a spinner instead of the public
    // homepage while /api/auth/user confirms the new session.
    const isProduction = process.env.NODE_ENV === "production" || !!process.env.REPLIT_DOMAINS;
    res.cookie("ln_post_login", "1", {
      maxAge: 60_000,
      httpOnly: false,
      secure: isProduction,
      sameSite: "lax",
      path: "/",
    });
    res.redirect(redirectPath);
  });
}

/**
 * Passport only invokes a custom verify-result callback when that function is
 * passed to authenticate() itself. Wiring it as Express `next` makes a
 * successful sign-in call next() with no user, after the session is already
 * saved. The handler then redirects to /login?error=auth_failed, and the
 * login page flashes that failure before bouncing to the dashboard.
 */
function respondToOAuthResult(
  req: Request,
  res: Response,
  next: (err?: unknown) => void,
  err: unknown,
  user?: Express.User | false,
) {
  if (err instanceof AuthEmailCollisionError) {
    return res.redirect("/login?error=email_already_registered");
  }
  if (err instanceof AuthEmailRequiredError) {
    return res.redirect("/login?error=email_required");
  }
  if (err) {
    // Never show a raw 500 JSON page mid sign-in: log the real reason and go back to login.
    console.error(
      "[AUTH] OAuth callback failed:",
      JSON.stringify({ path: req.path, ...describeAuthFailure(err) }),
    );
    return res.redirect("/login?error=auth_failed");
  }
  if (!user) return res.redirect("/login?error=auth_failed");
  completeOAuthLogin(req, res, user);
}

export async function setupAuth(app: Express) {
  app.set("trust proxy", 1);
  app.use(getSession());
  app.use(passport.initialize());
  app.use(passport.session());

  const clientID = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

  if (!clientID || !clientSecret) {
    console.warn("[AUTH] GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET not set - Google OAuth disabled");
  } else {
    const callbackURL = getCallbackURL();
    console.log(`[AUTH] Google OAuth configured with callback: ${callbackURL}`);

    passport.use(
      new GoogleStrategy(
        {
          clientID,
          clientSecret,
          callbackURL,
          scope: ["openid", "email", "profile"],
          state: true,
        },
        async (_accessToken: string, _refreshToken: string, profile: any, done: any) => {
          try {
            const user = await upsertGoogleUser(profile);
            done(null, buildSessionUser({
              id: user.id,
              email: user.email || profile.emails?.[0]?.value || null,
              firstName: user.firstName || profile.name?.givenName || null,
              lastName: user.lastName || profile.name?.familyName || null,
              profileImageUrl: user.profileImageUrl || profile.photos?.[0]?.value || null,
            }, "google"));
          } catch (error) {
            done(error, null);
          }
        }
      )
    );
  }

  const microsoftClientId = process.env.MICROSOFT_LOGIN_CLIENT_ID;
  const microsoftClientSecret = process.env.MICROSOFT_LOGIN_CLIENT_SECRET;
  const microsoftTenantId = process.env.MICROSOFT_LOGIN_TENANT_ID || "common";

  if (!microsoftClientId || !microsoftClientSecret) {
    console.warn(
      "[AUTH] MICROSOFT_LOGIN_CLIENT_ID or MICROSOFT_LOGIN_CLIENT_SECRET not set - Microsoft login disabled",
    );
  } else {
    const microsoftCallbackURL = getMicrosoftLoginCallbackURL();
    console.log(`[AUTH] Microsoft login configured with callback: ${microsoftCallbackURL}`);

    const microsoftConfig = await client.discovery(
      new URL(`https://login.microsoftonline.com/${microsoftTenantId}/v2.0`),
      microsoftClientId,
      { redirect_uris: [microsoftCallbackURL] },
      client.ClientSecretPost(microsoftClientSecret),
    );

    passport.use(
      "microsoft",
      new MicrosoftStrategy(
        {
          config: microsoftConfig,
          callbackURL: microsoftCallbackURL,
          scope: MICROSOFT_LOGIN_SCOPES,
          name: "microsoft",
        },
        async (tokens, done) => {
          try {
            const claims = tokens.claims();
            const providerUserId = typeof claims?.oid === "string" ? claims.oid : null;
            if (!providerUserId) {
              throw new Error("Microsoft login missing oid claim");
            }

            const rawEmail =
              (typeof claims?.email === "string" && claims.email) ||
              (typeof claims?.preferred_username === "string" && claims.preferred_username) ||
              (typeof claims?.upn === "string" && claims.upn) ||
              null;

            const user = await storage.resolveMicrosoftAuthUser({
              providerUserId,
              email: rawEmail,
              firstName: typeof claims?.given_name === "string" ? claims.given_name : null,
              lastName: typeof claims?.family_name === "string" ? claims.family_name : null,
              profileImageUrl: null,
            });

            done(null, buildSessionUser({
              id: user.id,
              email: user.email ?? rawEmail,
              firstName: user.firstName,
              lastName: user.lastName,
              profileImageUrl: user.profileImageUrl,
            }, "microsoft"));
          } catch (error) {
            done(error, null);
          }
        },
      ),
    );
  }

  passport.serializeUser((user: Express.User, cb) => cb(null, user));
  passport.deserializeUser((user: Express.User, cb) => cb(null, user));

  app.get("/api/login", (_req, res) => {
    if (process.env.PREVIEW_MODE === "true") {
      return res.redirect("/?preview_blocked=true");
    }
    res.redirect("/login");
  });

  app.get("/api/auth/google", (req, res, next) => {
    if (process.env.PREVIEW_MODE === "true") {
      return res.redirect("/?preview_blocked=true");
    }
    startOAuthWithReturnTo(req, res, next, (req, res, next) => {
      passport.authenticate("google", {
        scope: ["openid", "email", "profile"],
        prompt: "select_account",
      })(req, res, next);
    });
  });

  app.get("/api/auth/google/callback", (req, res, next) => {
    passport.authenticate("google", (err: unknown, user?: Express.User | false) => {
      respondToOAuthResult(req, res, next, err, user);
    })(req, res, next);
  });

  app.get("/api/auth/microsoft", (req, res, next) => {
    if (process.env.PREVIEW_MODE === "true") {
      return res.redirect("/?preview_blocked=true");
    }
    if (!process.env.MICROSOFT_LOGIN_CLIENT_ID || !process.env.MICROSOFT_LOGIN_CLIENT_SECRET) {
      return res.redirect("/login?error=auth_failed");
    }
    startOAuthWithReturnTo(req, res, next, (req, res, next) => {
      // Force account picker so a laptop SSO session cannot silently sign someone else in.
      passport.authenticate("microsoft", {
        prompt: "select_account",
      })(req, res, next);
    });
  });

  app.get("/api/auth/microsoft/callback", (req, res, next) => {
    passport.authenticate("microsoft", (err: unknown, user?: Express.User | false) => {
      respondToOAuthResult(req, res, next, err, user);
    })(req, res, next);
  });

  app.get("/api/logout", (req, res) => {
    req.logout(() => {
      req.session.destroy((err) => {
        if (err) {
          console.error("[AUTH] Session destroy error:", err);
        }
        res.clearCookie("connect.sid");
        res.redirect("/");
      });
    });
  });
}

export const isAuthenticated: RequestHandler = async (req, res, next) => {
  if (process.env.PREVIEW_MODE === "true") {
    return res.status(401).json({ message: "Preview mode - authentication disabled" });
  }

  const user = req.user as any;

  if (!req.isAuthenticated() || !user?.claims?.sub) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  const now = Math.floor(Date.now() / 1000);
  if (user.expires_at && now > user.expires_at) {
    return res.status(401).json({ message: "Session expired" });
  }

  // Sliding expiry: authenticated activity extends the in-session TTL so long
  // Meeting-to-Matter runs don't strand the SPA on a cached "processing" card.
  // (Cookie rolling alone is not enough - this custom expires_at gate must move too.)
  const slideThresholdSec = 5 * 60;
  const sessionTtlSec = SESSION_TTL / 1000;
  const remainingSec = typeof user.expires_at === "number" ? user.expires_at - now : 0;
  if (!user.expires_at || remainingSec < sessionTtlSec - slideThresholdSec) {
    user.expires_at = now + sessionTtlSec;
    if (req.session) {
      const session = req.session as any;
      if (session.passport) session.passport.user = user;
      // Top-level write marks the session dirty so connect-pg-simple persists it
      session.lastAuthenticatedAt = now;
      session.touch();
    }
  }

  const userId = user.claims.sub as string;
  // Prefer session claim; fall back to DB email so allowlist-by-email works when
  // claims.email is null (same source /api/auth/user uses for accessAllowed).
  let email =
    typeof user.claims?.email === "string" && user.claims.email.trim()
      ? user.claims.email
      : null;
  if (
    !isAllowlistExemptPath(req.method, req.path) &&
    isAccessAllowlistEnforced()
  ) {
    if (!email) {
      try {
        const dbUser = await storage.getUser(userId);
        email = dbUser?.email ?? null;
        if (email && user.claims) {
          user.claims.email = email;
        }
      } catch (err) {
        console.error("[AUTH] Failed to resolve user email for allowlist check:", err);
      }
    }
    const allowed = await resolveUserAccessAllowed(userId, email);
    if (!allowed) {
      return res.status(403).json({
        message: "Access denied",
        code: "NOT_ALLOWLISTED",
      });
    }
  }

  return next();
};
