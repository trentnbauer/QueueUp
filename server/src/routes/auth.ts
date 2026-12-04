import { matchesBannedIdentity } from '../services/banIdentities.js';
import { isDisplayNameBlocked } from '../services/displayNames.js';
import { recordLinkedAvatar } from '../services/avatars.js';
import { loadExportExtras } from '../services/dataExportExtras.js';
import { specsFromRow } from '../services/computerSpecs.js';
import { logAccountEvent } from '../services/accountEvents.js';
import type { FastifyInstance } from 'fastify';
import { Prisma } from '@prisma/client';
import { env } from '../config/env.js';
import { notifyAccountChange } from '../services/notifications.js';
import { prisma } from '../db/client.js';
import { getOrCreateUser, primaryProviderOf } from '../plugins/auth.js';
import { currentTermsVersion, termsAcceptanceRequired } from '../services/termsAcceptance.js';
import siteInviteRoutes from './siteInvites.js';
import { joinRoomForInvite, resolveInvite, SignupInviteRequiredError } from '../services/signupInvites.js';
import { toUserDto } from '../util/dto.js';
import { HttpError } from '../util/httpError.js';
import { guestPlayAllowed } from '../services/guestLobby.js';
import { getTurnstileConfig, verifyTurnstileToken } from '../services/turnstile.js';
import { extractSteamId64, resolveSteamId64 } from '../services/steamLibrary.js';
import { answerUnownedPlatform, setOwnedPlatforms, setProfileSlug, setShelfColor, setProfileVisibility, setPublicProfileEnabled, VALID_PLATFORMS } from '../services/userSettings.js';
import { logAdminAction } from '../services/adminAuditLog.js';
import { generateApiKeyToken, hashApiKeyToken, isApiKeyActive } from '../services/apiKeys.js';
import type { OAuthProfile } from '../services/authProviders/types.js';
import type {
  ApiKeySummary,
  CreateApiKeyRequest,
  CreateApiKeyResponse,
  DataExport,
  DataExportGame,
  DataExportLinkedIdentity,
  DataExportRoomMembership,
  DataExportVote,
  RoomPlatform,
  UpdateOwnedPlatformsRequest,
  UpdatePublicProfileRequest,
  UpdateProfileVisibilityRequest,
  VoteValue,
} from '@queueup/shared';
import { MAX_ACTIVE_API_KEYS, MAX_API_KEY_EXPIRY_DAYS } from '@queueup/shared';
import { unlockActivityBadges, unlockBadgeQuietly, unlockFeatureBadges } from '../services/badges.js';
import { purgeDeletedRoomsCreatedBy } from '../services/roomDeletion.js';
import { reportFailure } from '../services/crowdsec.js';

function toApiKeySummary(key: {
  id: string;
  label: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  expiresAt: Date | null;
  readOnly: boolean;
}): ApiKeySummary {
  return {
    id: key.id,
    label: key.label,
    createdAt: key.createdAt.toISOString(),
    lastUsedAt: key.lastUsedAt?.toISOString() ?? null,
    revokedAt: key.revokedAt?.toISOString() ?? null,
    expiresAt: key.expiresAt?.toISOString() ?? null,
    readOnly: key.readOnly,
  };
}

/** Attaches a verified secondary identity to an already-signed-in user's account, rather than
 * creating/upserting a user by oidcSub like a normal login (see getOrCreateUser). Steam is the one
 * exception - it still writes User.steamId64 as it always has (see that field's comment); every
 * other provider gets a LinkedIdentity row. Returns the URL to redirect the browser to, encoding
 * success/failure as a query param since this runs at the tail of a full-page redirect flow with
 * no other channel back to the UI. */
async function linkAccount(targetUserId: string, provider: string, profile: OAuthProfile): Promise<string> {
  // An account that belongs to someone banned cannot be linked to another QueueUp account.
  if (await matchesBannedIdentity({ oidcSub: profile.oidcSub, email: profile.email, emailVerified: false })) {
    return `${env.APP_BASE_URL}/?accountLinkError=${encodeURIComponent('That account cannot be linked.')}`;
  }
  if (provider === 'steam') {
    const steamId64 = extractSteamId64(profile.oidcSub);
    if (!steamId64) {
      return `${env.APP_BASE_URL}/?accountLinkError=${encodeURIComponent('Steam did not return a valid account.')}`;
    }

    // oidcSub is the primary-sign-in identity column - if this exact Steam account is already
    // someone's primary sign-in (a different user), it can't also be linked as a secondary identity
    // here, since resolveSteamId64() would then find two different QueueUp users claiming the
    // same Steam account.
    const primaryOwner = await prisma.user.findUnique({ where: { oidcSub: profile.oidcSub } });
    if (primaryOwner && primaryOwner.id !== targetUserId) {
      return `${env.APP_BASE_URL}/?accountLinkError=${encodeURIComponent('That Steam account already signs in to a different QueueUp account.')}`;
    }

    try {
      await prisma.user.update({ where: { id: targetUserId }, data: { steamId64 } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return `${env.APP_BASE_URL}/?accountLinkError=${encodeURIComponent('That Steam account is already linked to another QueueUp account.')}`;
      }
      throw err;
    }
    void recordLinkedAvatar(targetUserId, 'steam', profile.avatarUrl);
    await notifyAccountChange(targetUserId, 'Steam was linked as a sign-in method for your account.');
    return `${env.APP_BASE_URL}/?accountLinked=steam`;
  }

  // Same "already someone else's primary sign-in" guard as Steam above, generalized - the
  // LinkedIdentity table's own unique(oidcSub) constraint (caught as P2002 below) only protects
  // against colliding with another *linked* identity, not with someone's primary User.oidcSub.
  const primaryOwner = await prisma.user.findUnique({ where: { oidcSub: profile.oidcSub } });
  if (primaryOwner && primaryOwner.id !== targetUserId) {
    return `${env.APP_BASE_URL}/?accountLinkError=${encodeURIComponent(`That ${provider} account already signs in to a different QueueUp account.`)}`;
  }

  try {
    // Upsert rather than create so relinking the same provider (e.g. switching which Google
    // account is linked) replaces the existing row instead of failing on the (userId, provider)
    // unique constraint.
    await prisma.linkedIdentity.upsert({
      where: { userId_provider: { userId: targetUserId, provider } },
      update: { oidcSub: profile.oidcSub },
      create: { userId: targetUserId, provider, oidcSub: profile.oidcSub },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return `${env.APP_BASE_URL}/?accountLinkError=${encodeURIComponent(`That ${provider} account is already linked to another QueueUp account.`)}`;
    }
    throw err;
  }
  void recordLinkedAvatar(targetUserId, provider, profile.avatarUrl);
  await notifyAccountChange(targetUserId, `${provider} was linked as a sign-in method for your account.`);
  return `${env.APP_BASE_URL}/?accountLinked=${provider}`;
}

/** Removes a linked (non-primary) identity from a user's account. Always refuses to remove the
 * provider baked into User.oidcSub - every account has that one identity by construction (see
 * primaryProviderOf), so protecting it is what guarantees a user can never unlink their way down
 * to zero sign-in methods. */
async function unlinkAccount(userId: string, provider: string): Promise<void> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (provider === primaryProviderOf(user.oidcSub)) {
    throw new HttpError(400, `Can't unlink your primary sign-in method (${provider}).`);
  }

  if (provider === 'steam') {
    await prisma.user.update({ where: { id: userId }, data: { steamId64: null } });
    return;
  }

  await prisma.linkedIdentity.deleteMany({ where: { userId, provider } });
}

export default async function authRoutes(app: FastifyInstance) {
  await app.register(siteInviteRoutes);

  app.get('/api/auth/providers', async () => {
    if (env.DEV_FAKE_AUTH) return { providers: [], turnstileSiteKey: null, signupMode: 'open' as const, guestPlay: false };
    // The sign-in page renders the Turnstile widget (issue #665) when this is set.
    const turnstile = await getTurnstileConfig();
    return { providers: Array.from(app.authProviders.keys()), turnstileSiteKey: turnstile?.siteKey ?? null, signupMode: env.SIGNUP_MODE, guestPlay: guestPlayAllowed() };
  });

  // Whether a pasted invite would let a new account be created, so the sign-in page can say so before
  // sending the person off to a provider. Answers only yes or no (nothing about why not), and is
  // tightly rate-limited so codes cannot be guessed here.
  app.post<{ Body: { code?: unknown } }>('/api/auth/invite/check', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request) => {
    return { valid: (await resolveInvite(request.body?.code)) !== null };
  });

  // Login/callback get a tighter limit than the global default - these are the endpoints an
  // attacker would actually hammer to brute-force or abuse a sign-in flow.
  const authRateLimit = { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } };

  app.get<{ Params: { provider: string }; Querystring: { captcha?: string; invite?: string } }>('/auth/:provider/login', authRateLimit, async (request, reply) => {
    if (env.DEV_FAKE_AUTH) {
      return reply.redirect(env.APP_BASE_URL);
    }

    const provider = app.authProviders.get(request.params.provider);
    if (!provider) {
      throw new HttpError(404, `Unknown sign-in method "${request.params.provider}"`);
    }

    // Issue #665: with Turnstile on, starting a sign-in needs a solved captcha from the sign-in
    // page. A failure goes back there with a flag so the page can say so, not to a JSON error.
    const turnstile = await getTurnstileConfig();
    if (turnstile && !(await verifyTurnstileToken(turnstile.secretKey, request.query.captcha, request.ip))) {
      reportFailure(request.ip, 'captcha');
      return reply.redirect(`${env.APP_BASE_URL}${env.APP_BASE_URL.includes('?') ? '&' : '?'}signin=captcha`);
    }

    // A link attempt abandoned earlier in this session would otherwise turn this plain sign-in's
    // callback into "attach this account to whoever started the link".
    delete request.session.linkTargetUserId;
    // An invite for SIGNUP_MODE=invite rides in the session through the provider and back; it is
    // only checked when an account is actually created.
    const invite = typeof request.query.invite === 'string' ? request.query.invite.trim().slice(0, 64) : '';
    if (invite) request.session.signupInvite = invite;
    else delete request.session.signupInvite;
    const authUrl = await provider.buildAuthUrl(request);
    return reply.redirect(authUrl);
  });

  // Lets an already-signed-in user attach another provider's account without switching their
  // primary sign-in identity - e.g. to add a second way to log in, or (Steam specifically) because
  // Steam library import needs a Steam ID on file. Reuses that provider's normal OAuth/OpenID
  // handshake; only what happens after verification differs (see the linkTargetUserId branch in
  // the callback below) - regular login is untouched.
  app.get<{ Params: { provider: string } }>('/auth/:provider/link', authRateLimit, async (request, reply) => {
    if (env.DEV_FAKE_AUTH) {
      return reply.redirect(env.APP_BASE_URL);
    }

    const userId = await request.requireAuth();
    const provider = app.authProviders.get(request.params.provider);
    if (!provider) {
      throw new HttpError(404, `Unknown sign-in method "${request.params.provider}"`);
    }

    request.session.linkTargetUserId = userId;
    const authUrl = await provider.buildAuthUrl(request);
    return reply.redirect(authUrl);
  });

  app.delete<{ Params: { provider: string } }>('/auth/:provider/unlink', authRateLimit, async (request, reply) => {
    const userId = await request.requireAuth();
    await unlinkAccount(userId, request.params.provider);
    await notifyAccountChange(userId, `${request.params.provider} was unlinked as a sign-in method for your account.`);
    return reply.send({ ok: true });
  });

  app.get<{ Params: { provider: string } }>('/auth/:provider/callback', authRateLimit, async (request, reply) => {
    if (env.DEV_FAKE_AUTH) {
      return reply.redirect(env.APP_BASE_URL);
    }

    const provider = app.authProviders.get(request.params.provider);
    if (!provider) {
      throw new HttpError(404, `Unknown sign-in method "${request.params.provider}"`);
    }

    const profile = await provider.handleCallback(request);

    const linkTargetUserId = request.session.linkTargetUserId;
    if (linkTargetUserId) {
      delete request.session.linkTargetUserId;
      // Single-use, same as the sign-in branch below - a replayed callback must not pass the state check again.
      delete request.session.authCodeVerifier;
      delete request.session.authState;
      return reply.redirect(await linkAccount(linkTargetUserId, request.params.provider, profile));
    }

    let created;
    try {
      created = await getOrCreateUser(profile, { invite: request.session.signupInvite });
    } catch (err) {
      if (err instanceof SignupInviteRequiredError) {
        // Back to the sign-in page, which explains and offers a field for an invite code.
        delete request.session.authCodeVerifier;
        delete request.session.authState;
        delete request.session.signupInvite;
        return reply.redirect(`${env.APP_BASE_URL}${env.APP_BASE_URL.includes('?') ? '&' : '?'}signin=invite`);
      }
      throw err;
    }
    const { user, isNewUser, invite } = created;
    if (isNewUser && invite) await joinRoomForInvite(user.id, invite);

    // Regenerate the session ID on successful login (issues a fresh cookie) so a pre-auth session
    // ID can never carry over into an authenticated one.
    await request.session.regenerate();
    request.session.userId = user.id;
    // Issue #359: lets GET /api/me auto-open the Import Library modal on this account's very
    // first visit - see isNewAccount's comment in session.ts.
    if (isNewUser) request.session.isNewAccount = true;
    delete request.session.authCodeVerifier;
    delete request.session.authState;

    return reply.redirect(env.APP_BASE_URL);
  });

  // POST, not GET: a GET sign-out can be fired by any page that embeds an <img> or link to it.
  // The session cookie is SameSite=Lax, so a cross-site POST never carries it.
  app.post('/auth/logout', { config: { allowWhileViewingAs: true, allowWhileBanned: true } }, async (request, reply) => {
    await request.session.destroy();
    return reply.status(204).send();
  });

  app.get('/api/me', async (request, reply) => {
    const userId = await request.currentUserId();
    if (!userId) return reply.send({ user: null });

    const user = await prisma.user.findUnique({ where: { id: userId }, include: { linkedIdentities: true } });
    if (!user) return reply.send({ user: null });

    const primaryProvider = primaryProviderOf(user.oidcSub);
    // Steam is folded in here even though it isn't a LinkedIdentity row (see linkAccount above) -
    // from the frontend's perspective it's just another linked provider like any other.
    const linkedProviders = [
      primaryProvider,
      ...(user.steamId64 && primaryProvider !== 'steam' ? ['steam'] : []),
      ...user.linkedIdentities.map((identity) => identity.provider),
    ];

    // One-shot: set by the auth callback right after account creation (issue #359), cleared here
    // so only the very next /api/me call after signup ever sees it true - every later call in the
    // same or a future session sees the normal false, even without the session regenerating again.
    // While an administrator views as someone (#1102), the session's one-shot flags are theirs.
    const view = request.viewingAs();
    const isNewAccount = !view && request.session.isNewAccount === true;
    if (isNewAccount) delete request.session.isNewAccount;
    const viewer = view ? await prisma.user.findUnique({ where: { id: request.realUserId() ?? '' } }) : null;

    const termsVersion = await currentTermsVersion();
    const unbanRequested = user.bannedAt ? (await prisma.unbanRequest.count({ where: { userId: user.id, resolvedAt: null } })) > 0 : false;

    return reply.send({
      user: toUserDto(user),
      mustChangeName: user.mustChangeName,
      // Set while the operator requires the terms to be accepted and this person has not accepted the
      // current version (#1097); the app shows only the accept screen until they do. Not asked of an
      // administrator who is viewing as someone.
      termsRequired: !view && termsAcceptanceRequired(user.termsAcceptedVersion, termsVersion) ? { version: termsVersion } : null,
      banned: user.bannedAt ? { reasonCode: user.banReasonCode, reason: user.banReason, since: user.bannedAt.toISOString(), unbanRequested } : null,
      isSuperAdmin: user.isSuperAdmin,
      viewingAs: view && viewer ? { until: new Date(view.until).toISOString(), viewer: toUserDto(viewer) } : null,
      steamLinked: resolveSteamId64(user) !== null,
      ownedPlatforms: user.ownedPlatforms,
      publicProfileEnabled: user.publicProfileEnabled,
      profileVisibility: user.profileVisibility,
      profileSlug: user.profileSlug,
      shelfColor: user.shelfColor,
      primaryProvider,
      linkedProviders,
      isNewAccount,
      // Nothing can be changed while viewing as someone, so their walkthrough stays closed.
      onboardingPending: view ? false : user.onboardingPending,
    });
  });

  // The colour that tints the person's Personal Shelf, like a room's accent colour. null clears it.
  app.patch<{ Body: { colour?: unknown } }>('/api/me/shelf-colour', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request, reply) => {
    const userId = await request.requireAuth();
    const shelfColor = await setShelfColor(userId, request.body?.colour === undefined ? undefined : request.body.colour);
    void logAccountEvent(userId, 'shelf_colour', shelfColor ? `Personal Shelf colour set to ${shelfColor}.` : 'Personal Shelf colour cleared.');
    return reply.send({ shelfColor });
  });

  // Records that the person accepted the terms (#1097). The version in the body must be the current one,
  // so someone can only accept what they were shown.
  app.post<{ Body: { version?: unknown } }>('/api/me/accept-terms', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request) => {
    const userId = await request.requireAuth();
    const version = await currentTermsVersion();
    if (request.body?.version !== version) throw new HttpError(409, 'The terms changed. Reload the page to read the latest version.');
    await prisma.user.update({ where: { id: userId }, data: { termsAcceptedVersion: version, termsAcceptedAt: new Date() } });
    return { ok: true };
  });

  // The welcome walkthrough was finished or skipped; stored on the account so it isn't repeated
  // on every new browser or device.
  app.post('/api/me/onboarding-complete', async (request) => {
    const userId = await request.requireAuth();
    await prisma.user.update({ where: { id: userId }, data: { onboardingPending: false } });
    return { ok: true };
  });

  // A per-user preference, not tied to any room - scopes the Personal Shelf's add-game flow the
  // same way a Room's platform scopes it there. Empty array means "no opt-in yet", i.e. show
  // everything, so existing users see no change in behavior until they tick something.
  app.patch<{ Body: UpdateOwnedPlatformsRequest }>('/api/me/owned-platforms', async (request, reply) => {
    const userId = await request.requireAuth();
    const ownedPlatforms = await setOwnedPlatforms(userId, request.body?.platforms);
    return reply.send({ ownedPlatforms });
  });

  // The Yes / No on a platform_unowned notification: a sync found games on a console the person had
  // unticked. Yes ticks it again; No stops asking about it.
  app.post<{ Params: { platform: string }; Body: { add?: unknown } }>('/api/me/owned-platforms/:platform/answer', async (request) => {
    const userId = await request.requireAuth();
    const platform = request.params.platform as RoomPlatform;
    if (!VALID_PLATFORMS.has(platform)) throw new HttpError(400, 'Unknown console');
    const ownedPlatforms = await answerUnownedPlatform(userId, platform, request.body?.add === true);
    return { ownedPlatforms };
  });

  // Who can open your profile page: public, friends or private.
  app.patch<{ Body: UpdateProfileVisibilityRequest }>(
    '/api/me/profile-visibility',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const userId = await request.requireAuth();
      const profileVisibility = await setProfileVisibility(userId, request.body?.visibility);
      const label = { public: 'public', friends: 'friends only', private: 'private' }[profileVisibility];
      void logAccountEvent(userId, 'public_profile', `Profile visibility set to ${label}.`);
      return reply.send({ profileVisibility });
    },
  );

  // Public profile opt-in (issue #511) - superseded by /api/me/profile-visibility above, kept for
  // clients still running the previous version. - see User.publicProfileEnabled's schema doc and
  // routes/publicProfile.ts (the unauthenticated GET this gates) for what turning it on exposes.
  // Same tier as the API-key routes below - a direct, occasional Profile Settings action.
  app.patch<{ Body: UpdatePublicProfileRequest }>(
    '/api/me/public-profile',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const userId = await request.requireAuth();
      const publicProfileEnabled = await setPublicProfileEnabled(userId, request.body?.enabled);
      void logAccountEvent(userId, 'public_profile', publicProfileEnabled ? 'Public profile turned on.' : 'Public profile turned off.');
      return reply.send({ publicProfileEnabled });
    },
  );

  // Vanity name for the public profile URL (/u/<slug>). null or empty clears it.
  app.patch<{ Body: { slug?: string | null } }>(
    '/api/me/profile-slug',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const userId = await request.requireAuth();
      const profileSlug = await setProfileSlug(userId, request.body?.slug);
      if (profileSlug) void unlockFeatureBadges(userId);
      void logAccountEvent(userId, 'profile_link', profileSlug ? `Custom profile link set to /u/${profileSlug}.` : 'Custom profile link removed.');
      return reply.send({ profileSlug });
    },
  );

  // Change the display name shown to friends and room members (issue #617).
  app.patch<{ Body: { displayName?: string } }>(
    '/api/me/display-name',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const userId = await request.requireAuth();
      const raw = request.body?.displayName;
      const displayName = (typeof raw === 'string' ? raw : '').trim().replace(/\s+/g, ' ');
      if (displayName.length < 1 || displayName.length > 40) {
        throw new HttpError(400, 'Display name must be 1-40 characters.');
      }
      if (await isDisplayNameBlocked(displayName)) throw new HttpError(400, 'That display name is not allowed. Choose another.');
      const before = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { displayName: true, createdAt: true } });
      await prisma.user.update({ where: { id: userId }, data: { displayName, mustChangeName: false } });
      // Setting the name during first-run onboarding isn't news; only tell people about later changes.
      if (displayName !== before.displayName && Date.now() - before.createdAt.getTime() > 60 * 60 * 1000) {
        await notifyAccountChange(userId, `Your display name was changed to ${displayName}.`);
      }
      return reply.send({ displayName });
    },
  );

  // Personal access token management (issue #435) - these themselves are cookie-authenticated app
  // routes (Profile Settings), not part of the bearer-authenticated /api/v1 surface the keys
  // unlock. See services/apiKeys.ts for why the raw token is never stored, only its hash.
  app.get(
    '/api/me/api-keys',
    // Same tier as the POST below - a direct, occasional Profile Settings action.
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const userId = await request.requireAuth();
      const keys = await prisma.apiKey.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } });
      return reply.send({ keys: keys.map(toApiKeySummary) });
    },
  );

  app.post<{ Body: CreateApiKeyRequest }>(
    '/api/me/api-keys',
    // A direct, occasional Profile Settings action, same tier as /api/me/export below.
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const userId = await request.requireAuth();
      const rawLabel = request.body?.label;
      const label = typeof rawLabel === 'string' ? rawLabel.trim().slice(0, 100) : '';
      if (!label) throw new HttpError(400, 'A label is required');

      const { expiresInDays, readOnly } = request.body ?? {};
      if (expiresInDays != null && (!Number.isInteger(expiresInDays) || expiresInDays < 1 || expiresInDays > MAX_API_KEY_EXPIRY_DAYS)) {
        throw new HttpError(400, `Expiry must be a whole number of days from 1 to ${MAX_API_KEY_EXPIRY_DAYS}`);
      }
      if (readOnly !== undefined && typeof readOnly !== 'boolean') throw new HttpError(400, 'readOnly must be true or false');

      // Only keys that still work count towards the cap, so revoking or letting one expire frees a slot.
      const existing = await prisma.apiKey.findMany({ where: { userId }, select: { revokedAt: true, expiresAt: true } });
      if (existing.filter((k) => isApiKeyActive(k)).length >= MAX_ACTIVE_API_KEYS) {
        throw new HttpError(409, `You can have at most ${MAX_ACTIVE_API_KEYS} active API keys. Revoke one you no longer use first.`);
      }

      const token = generateApiKeyToken();
      const created = await prisma.apiKey.create({
        data: {
          userId,
          label,
          hash: hashApiKeyToken(token),
          readOnly: readOnly === true,
          expiresAt: expiresInDays != null ? new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000) : null,
        },
      });
      await notifyAccountChange(userId, `A new API key was created: ${label}${created.readOnly ? ' (read-only)' : ''}${created.expiresAt ? `, expires ${created.expiresAt.toISOString().slice(0, 10)}` : ''}.`);
      void unlockActivityBadges(userId);
      reply.status(201);
      const response: CreateApiKeyResponse = { ...toApiKeySummary(created), key: token };
      return reply.send(response);
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/me/api-keys/:id',
    // Same tier as the routes above - a direct, occasional Profile Settings action.
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const userId = await request.requireAuth();
      const key = await prisma.apiKey.findUnique({ where: { id: request.params.id } });
      if (!key || key.userId !== userId) throw new HttpError(404, 'API key not found');
      if (!key.revokedAt) {
        await prisma.apiKey.update({ where: { id: key.id }, data: { revokedAt: new Date() } });
        await notifyAccountChange(userId, `The API key ${key.label} was revoked.`);
      }
      reply.status(204);
      return reply.send();
    },
  );

  // "Download my data" (issue #243) - a safety net before the irreversible DELETE /api/me below,
  // so someone can grab a copy of what they're about to lose. Reads from the same tables Year in
  // Review does (see /api/me/year-in-review in games.ts), just without that route's windowing -
  // this is a full point-in-time snapshot, not a rolling-12-months summary. Never destructive, so
  // no confirmation gating beyond being logged in.
  app.get(
    '/api/me/export',
    // Same class of route as Year in Review - a direct, occasional Profile Settings action, not
    // something a normal session comes close to hitting. Refused while an administrator is viewing as the person: viewing is read-only, and
    // a copy of their data (with the sign-in accounts linked to them) is not something to take away.
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' }, refuseWhileViewingAs: true } },
    async (request, reply) => {
      const userId = await request.requireAuth();

      const specsRow = await prisma.userComputerSpecs.findUnique({ where: { userId } });
      const [user, games, votes, memberships] = await Promise.all([
        prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { linkedIdentities: true } }),
        // Personal Shelf (roomId null) and room games, combined - same addedBy scoping Year in
        // Review uses, just not restricted to Done/the trailing year.
        prisma.game.findMany({
          where: { addedBy: userId },
          select: {
            id: true,
            title: true,
            platform: true,
            genre: true,
            status: true,
            roomId: true,
            room: { select: { name: true } },
            createdAt: true,
            updatedAt: true,
          },
          orderBy: { createdAt: 'asc' },
        }),
        prisma.vote.findMany({
          where: { userId },
          select: {
            gameId: true,
            value: true,
            createdAt: true,
            game: { select: { title: true, roomId: true, room: { select: { name: true } } } },
          },
          orderBy: { createdAt: 'asc' },
        }),
        prisma.roomMember.findMany({
          where: { userId },
          select: { roomId: true, role: true, joinedAt: true, room: { select: { name: true } } },
          orderBy: { joinedAt: 'asc' },
        }),
      ]);

      // Every provider prefixes its oidcSub with "<provider>:" (see primaryProviderOf's doc
      // above) - accountId strips that prefix back off so the export carries the provider's own
      // account id, never a token/secret (none are stored for a linked identity to begin with).
      const accountId = (sub: string) => sub.slice(sub.indexOf(':') + 1);
      const primaryProvider = primaryProviderOf(user.oidcSub);
      const linkedIdentities: DataExportLinkedIdentity[] = [
        { provider: primaryProvider, providerAccountId: accountId(user.oidcSub) },
        ...(user.steamId64 && primaryProvider !== 'steam' ? [{ provider: 'steam', providerAccountId: user.steamId64 }] : []),
        ...user.linkedIdentities.map((identity) => ({
          provider: identity.provider,
          providerAccountId: accountId(identity.oidcSub),
        })),
      ];

      const gamesAdded: DataExportGame[] = games.map((g) => ({
        id: g.id,
        title: g.title,
        platform: g.platform,
        genre: g.genre,
        status: g.status,
        roomId: g.roomId,
        roomName: g.room?.name ?? null,
        createdAt: g.createdAt.toISOString(),
        updatedAt: g.updatedAt.toISOString(),
      }));

      const votesCast: DataExportVote[] = votes.map((v) => ({
        gameId: v.gameId,
        gameTitle: v.game.title,
        roomId: v.game.roomId,
        roomName: v.game.room?.name ?? null,
        value: v.value as VoteValue,
        createdAt: v.createdAt.toISOString(),
      }));

      const roomMemberships: DataExportRoomMembership[] = memberships.map((m) => ({
        roomId: m.roomId,
        roomName: m.room.name,
        role: m.role,
        joinedAt: m.joinedAt.toISOString(),
      }));

      const result: DataExport = {
        exportedAt: new Date().toISOString(),
        account: {
          id: user.id,
          email: user.email,
          displayName: user.displayName,
          createdAt: user.createdAt.toISOString(),
          ownedPlatforms: user.ownedPlatforms,
          shelfColor: user.shelfColor,
        },
        linkedIdentities,
        gamesAdded,
        votesCast,
        roomMemberships,
        ...(await loadExportExtras(userId)),
        computerSpecs: specsRow ? specsFromRow(specsRow) : null,
      };

      // Same download-trigger mechanism as GET /api/admin/logs/export: a plain same-origin
      // response with Content-Disposition, fetched via a plain <a href download> on the frontend
      // rather than a fetch+blob dance.
      reply.header('Content-Type', 'application/json; charset=utf-8');
      unlockBadgeQuietly(userId, 'first_export');
      reply.header('Content-Disposition', `attachment; filename="queueup-data-export-${Date.now()}.json"`);
      return result;
    },
  );

  app.delete(
    '/api/me',
    // Irreversible and, by nature, something an account only ever does once - a tight limit costs
    // nothing legitimate while blunting abuse of a compromised session.
    { config: { rateLimit: { max: 5, timeWindow: '1 hour' } } },
    async (request, reply) => {
      const userId = await request.requireAuth();

      // Room.createdBy has no cascade/set-null behavior (a room needs an unambiguous owner), so a
      // straight prisma.user.delete() would fail on a foreign key violation for anyone who still
      // owns a room - same guard already used by the admin equivalent of this route
      // (DELETE /api/admin/users/:id). Deleting or transferring ownership of those rooms first is
      // a deliberate, visible action the account owner takes via Room Settings, rather than this
      // silently destroying (or silently reassigning) rooms shared with other people.
      const createdRoomCount = await prisma.room.count({ where: { createdBy: userId, deletedAt: null } });
      if (createdRoomCount > 0) {
        throw new HttpError(
          400,
          `You still own ${createdRoomCount} room${createdRoomCount === 1 ? '' : 's'} — delete ${createdRoomCount === 1 ? 'it' : 'them'} or transfer ownership to another member (in Room Settings) before deleting your account.`,
        );
      }

      const target = await prisma.user.findUniqueOrThrow({ where: { id: userId } });

      // Written before the delete (not after) since AdminAuditLog.actorId references this same
      // user row - deleting first would make actorId point at a row that no longer exists. Once
      // the user is gone, the onDelete: SetNull on that relation clears actorId automatically,
      // same as it does for an admin-initiated deletion; actorLabel keeps the email regardless.
      await logAdminAction({
        actorId: userId,
        actorLabel: target.email,
        action: 'user.selfDelete',
        targetLabel: target.email,
      });

      // Everything else (linked identities, game ownership claims, room memberships, games added,
      // votes cast, direct notifications) cascades via the schema's onDelete: Cascade - see
      // schema.prisma's User model relations.
      // Rooms they created and already deleted (#1103) go with the account (see roomDeletion.ts).
      await purgeDeletedRoomsCreatedBy(userId);
      await prisma.user.delete({ where: { id: userId } });

      app.log.warn(
        { action: 'user.selfDelete', userId, email: target.email },
        `User ${userId} (${target.email}) deleted their own account`,
      );

      await request.session.destroy();
      reply.status(204);
      return null;
    },
  );
}
