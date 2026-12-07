import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { db as defaultDb } from '../db/index.ts';
import {
  approvals,
  assets,
  auditLog,
  circleMembers,
  circles,
  decisions,
  deviceSessions,
  documents,
  families,
  governanceItems,
  invitations,
  matters,
  members,
  messages,
  obligations,
  tasks,
  users,
  type AccessLevel,
  type CircleScopes,
} from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import {
  ACCESS_RANK,
  canMemberReadDocument,
  canMemberReadMatter,
  computeAuditHash,
  deriveNavigationTabs,
  evaluateObligationTiming,
  generateInviteToken,
  hashInviteToken,
  hashPin,
  isActionCommandQuery,
  requiresPrincipal,
  resolveMemberPermissions,
  SlidingWindowRateLimiter,
  validateDecisionAction,
  verifyAuditChain,
  verifyPinHash,
  DEFAULT_CIRCLE_DEFINITIONS,
} from './domain.ts';
import { askGeminiWithRecord, type AskContextItem } from './gemini.ts';
import { ApiRouter, readJsonBody, wrapResponse } from './router.ts';

export interface DecodedActor {
  uid: string;
  email: string;
  name?: string;
  emailVerified?: boolean;
}

export interface RateLimitConfig {
  pinPerMinute?: number;
  askPerMinute?: number;
  invitePerMinute?: number;
}

export interface AppDependencies {
  database?: typeof defaultDb;
  verifyIdToken?: (token: string, checkRevoked?: boolean) => Promise<DecodedActor>;
  askGemini?: typeof askGeminiWithRecord;
  now?: () => Date;
  rateLimits?: RateLimitConfig;
}

function defaultAssetsForRegion(
  familyId: string,
  familyName: string,
  region: string,
  starterMatterId: string
) {
  const lower = region.toLowerCase();
  const isUs =
    lower.includes('us') ||
    lower.includes('united states') ||
    lower.includes('america') ||
    lower.includes('california') ||
    lower.includes('new york');

  if (isUs) {
    return [
      {
        id: `A-${familyId.slice(-4)}-1`,
        familyId,
        name: `${familyName} Principal Residence & Office`,
        category: 'Custody & Trust',
        entity: `${familyName} Family Trust`,
        city: 'San Francisco',
        country: 'United States',
        address: '2900 Pacific Avenue, San Francisco, CA',
        lat: 37.7929,
        lng: -122.4417,
        estimatedValue: 'Primary Seat',
        status: 'Active Governance',
        custodianNote: 'Primary decision-making headquarters and charter vault.',
        matterId: starterMatterId,
      },
      {
        id: `A-${familyId.slice(-4)}-2`,
        familyId,
        name: `${familyName} East Coast Holding`,
        category: 'Real Estate',
        entity: `${familyName} Holdings LLC`,
        city: 'New York',
        country: 'United States',
        address: '712 Fifth Avenue, Manhattan, NY',
        lat: 40.7618,
        lng: -73.9752,
        estimatedValue: '$9.6M',
        status: 'Operating Holding',
        custodianNote: 'Commercial floor lease managed under house threshold rules.',
        matterId: null,
      },
    ];
  }

  return [
    {
      id: `A-${familyId.slice(-4)}-1`,
      familyId,
      name: `${familyName} Central Office`,
      category: 'Custody & Trust',
      entity: `${familyName} Family Trust`,
      city: 'London',
      country: region || 'United Kingdom',
      address: '22 Grosvenor Square, Mayfair, London',
      lat: 51.5112,
      lng: -0.1518,
      estimatedValue: 'Primary Seat',
      status: 'Active Governance',
      custodianNote: 'Primary workspace command and signatory register.',
      matterId: starterMatterId,
    },
    {
      id: `A-${familyId.slice(-4)}-2`,
      familyId,
      name: `${familyName} Reserve Holding`,
      category: 'Real Estate',
      entity: `${familyName} Property Holdings`,
      city: 'Geneva',
      country: 'Switzerland',
      address: 'Quai des Bergues 23, Genève',
      lat: 46.2072,
      lng: 6.1449,
      estimatedValue: '$6.5M',
      status: 'Custody Active',
      custodianNote: 'Two-person approval verified for custody changes.',
      matterId: null,
    },
  ];
}

function classifyInviteCircleKey(roleLabel: string): string {
  const lower = roleLabel.toLowerCase();
  if (lower.includes('principal')) return 'principal';
  if (lower.includes('countersign')) return 'countersigner';
  if (lower.includes('office manager') || lower.includes('manager')) return 'manager';
  if (lower.includes('administrator') || lower.includes('finance')) return 'administrator';
  if (lower.includes('family')) return 'family';
  return 'adviser';
}

function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 120) || 'document.bin';
}

function extractClientIp(req: IncomingMessage): string {
  const xff = req.headers['x-forwarded-for'];
  const joined = Array.isArray(xff) ? xff.join(',') : xff;
  if (typeof joined === 'string' && joined.trim()) {
    const parts = joined
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const rightmost = parts.at(-1);
    if (rightmost) return rightmost;
  }
  return req.socket?.remoteAddress || 'unknown';
}

export function createApiHandler(deps: AppDependencies = {}) {
  const db = deps.database || defaultDb;
  const getNow = deps.now || (() => new Date());
  const rateLimiter = new SlidingWindowRateLimiter();
  const pinLimit = deps.rateLimits?.pinPerMinute ?? 15;
  const askLimit = deps.rateLimits?.askPerMinute ?? 20;
  const inviteLimit = deps.rateLimits?.invitePerMinute ?? 20;

  const verifyIdToken =
    deps.verifyIdToken ||
    (async (token: string): Promise<DecodedActor> => {
      const decoded = await adminAuth.verifyIdToken(token, true);
      return {
        uid: decoded.uid,
        email: decoded.email || '',
        name: decoded.name,
        emailVerified: !!decoded.email_verified,
      };
    });
  const askGemini = deps.askGemini || askGeminiWithRecord;
  const router = new ApiRouter();

  function enforceRateLimit(
    req: IncomingMessage,
    bucket: string,
    uid: string | null,
    limit: number
  ) {
    const ip = extractClientIp(req);
    const nowMs = getNow().getTime();
    const ipCheck = rateLimiter.check(`ip:${ip}:${bucket}`, limit, 60_000, nowMs);
    if (!ipCheck.allowed) {
      throw Object.assign(
        new Error(`Too many ${bucket} requests from this IP. Retry in ${ipCheck.retryAfterSeconds}s.`),
        { statusCode: 429, code: 'RATE_LIMITED', retryAfterSeconds: ipCheck.retryAfterSeconds }
      );
    }
    if (uid) {
      const userCheck = rateLimiter.check(`user:${uid}:${bucket}`, limit, 60_000, nowMs);
      if (!userCheck.allowed) {
        throw Object.assign(
          new Error(`Too many ${bucket} requests for this account. Retry in ${userCheck.retryAfterSeconds}s.`),
          { statusCode: 429, code: 'RATE_LIMITED', retryAfterSeconds: userCheck.retryAfterSeconds }
        );
      }
    }
  }

  function requireVerifiedEmail(actor: DecodedActor) {
    if (!actor.emailVerified) {
      throw Object.assign(
        new Error('Email verification is required before performing this action.'),
        { statusCode: 403, code: 'EMAIL_NOT_VERIFIED' }
      );
    }
  }

  async function authenticate(req: IncomingMessage): Promise<{
    actor: DecodedActor;
    deviceId: string;
  }> {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw Object.assign(new Error('Unauthorized: missing bearer token'), { statusCode: 401 });
    }
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      throw Object.assign(new Error('Unauthorized: empty bearer token'), { statusCode: 401 });
    }
    let actor: DecodedActor;
    try {
      actor = await verifyIdToken(token, true);
    } catch {
      throw Object.assign(new Error('Unauthorized: invalid or revoked token'), { statusCode: 401 });
    }
    const rawDevice = req.headers['x-device-session-id'];
    const deviceId =
      typeof rawDevice === 'string' && rawDevice.trim()
        ? rawDevice.trim().slice(0, 80)
        : 'web-client';
    return { actor, deviceId };
  }

  type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

  async function withActorTx<T>(uid: string, fn: (tx: DbTx) => Promise<T>): Promise<T> {
    return db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.current_uid', ${uid}, true)`);
      return fn(tx);
    });
  }

  async function withSystemTx<T>(fn: (tx: DbTx) => Promise<T>): Promise<T> {
    return db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.current_uid', 'SYSTEM', true)`);
      return fn(tx);
    });
  }

  async function appendAudit(
    tx: DbTx,
    entry: {
      familyId: string;
      actorMemberId: string | null;
      actorUid: string;
      actorName: string;
      action: string;
      target: string;
      detail: string;
      deviceId: string;
      restoreUid?: string;
    }
  ) {
    await tx.execute(sql`SELECT set_config('app.current_uid', 'SYSTEM', true)`);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${entry.familyId}))`);
    try {
      const latest = await tx
        .select()
        .from(auditLog)
        .where(eq(auditLog.familyId, entry.familyId))
        .orderBy(desc(auditLog.seq))
        .limit(1);

      const prev = latest[0];
      const seq = (prev?.seq ?? 0) + 1;
      const prevHash = prev?.hash ?? 'GENESIS';
      const createdAt = getNow();
      const createdAtIso = createdAt.toISOString();
      const hash = computeAuditHash({
        seq,
        familyId: entry.familyId,
        createdAtIso,
        actorUid: entry.actorUid,
        action: entry.action,
        target: entry.target,
        detail: entry.detail,
        deviceId: entry.deviceId,
        prevHash,
      });

      const id = `L-${entry.familyId.slice(4)}-${seq}-${randomUUID().slice(0, 6)}`;
      const record = {
        id,
        seq,
        familyId: entry.familyId,
        createdAt,
        actorMemberId: entry.actorMemberId,
        actorUid: entry.actorUid,
        actorName: entry.actorName,
        action: entry.action,
        target: entry.target,
        detail: entry.detail,
        deviceId: entry.deviceId,
        prevHash,
        hash,
      };
      await tx.insert(auditLog).values(record);
      return record;
    } finally {
      await tx.execute(
        sql`SELECT set_config('app.current_uid', ${entry.restoreUid ?? entry.actorUid}, true)`
      );
    }
  }

  async function recordFailedPinAttempt(params: {
    actor: DecodedActor;
    deviceId: string;
    familyId?: string;
    actorMemberId?: string | null;
    target?: string;
  }) {
    const now = getNow();
    return withSystemTx(async (tx) => {
      const [uRow] = await tx.select().from(users).where(eq(users.uid, params.actor.uid)).limit(1);
      const prevCount = uRow?.pinFailedAttempts ?? 0;
      const nextCount = prevCount + 1;
      const lockedUntil = nextCount >= 5 ? new Date(now.getTime() + 15 * 60 * 1000) : null;

      await tx
        .update(users)
        .set({
          pinFailedAttempts: nextCount,
          pinLastFailedAt: now,
          ...(lockedUntil ? { pinLockedUntil: lockedUntil } : {}),
        })
        .where(eq(users.uid, params.actor.uid));

      let targetFamilies: { familyId: string; memberId: string | null; displayName: string }[] = [];
      if (params.familyId) {
        targetFamilies = [
          {
            familyId: params.familyId,
            memberId: params.actorMemberId ?? null,
            displayName: params.actor.name || params.actor.email || 'Member',
          },
        ];
      } else {
        const mems = await tx
          .select()
          .from(members)
          .where(and(eq(members.userUid, params.actor.uid), eq(members.status, 'active')));
        targetFamilies = mems.map((m) => ({
          familyId: m.familyId,
          memberId: m.id,
          displayName: m.displayName,
        }));
      }

      for (const tf of targetFamilies) {
        await appendAudit(tx, {
          familyId: tf.familyId,
          actorMemberId: tf.memberId,
          actorUid: params.actor.uid,
          actorName: tf.displayName,
          action: lockedUntil ? 'Locked approval PIN' : 'Failed approval PIN attempt',
          target: params.target || 'Security · Approval PIN',
          detail: lockedUntil
            ? `Attempt ${nextCount} failed; PIN locked for 15 minutes until ${lockedUntil.toISOString()}`
            : `Incorrect approval PIN (attempt ${nextCount} of 5)`,
          deviceId: params.deviceId,
          restoreUid: 'SYSTEM',
        });
      }

      return { nextCount, lockedUntil };
    });
  }

  async function loadActorMembership(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    familyId: string,
    uid: string
  ) {
    const famRows = await tx.select().from(families).where(eq(families.id, familyId)).limit(1);
    const family = famRows[0];
    if (!family) {
      throw Object.assign(new Error('Family workspace not found'), { statusCode: 404 });
    }

    const memRows = await tx
      .select()
      .from(members)
      .where(and(eq(members.familyId, familyId), eq(members.userUid, uid)))
      .limit(1);
    const member = memRows[0];
    if (!member || member.status !== 'active') {
      throw Object.assign(new Error('Forbidden: not an active member of this workspace'), {
        statusCode: 403,
      });
    }

    const allCircles = await tx.select().from(circles).where(eq(circles.familyId, familyId));
    const circleById = new Map(allCircles.map((c) => [c.id, c]));
    const assignments = await tx
      .select()
      .from(circleMembers)
      .where(and(eq(circleMembers.familyId, familyId), eq(circleMembers.memberId, member.id)));

    const resolved = resolveMemberPermissions(
      assignments
        .map((cm) => {
          const c = circleById.get(cm.circleId);
          if (!c) return null;
          return {
            startAt: cm.startAt,
            endAt: cm.endAt,
            isPrincipal: c.isPrincipal,
            aiEnabled: c.aiEnabled,
            scopes: c.scopes,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null),
      getNow()
    );

    return {
      family,
      member,
      scopes: resolved.scopes,
      isPrincipal: resolved.isPrincipal,
      canCountersign: resolved.canCountersign,
      aiCircleEnabled: resolved.aiCircleEnabled,
      allCircles,
    };
  }

  function requireScope(scopes: CircleScopes, section: keyof CircleScopes, minLevel: AccessLevel) {
    const actual = scopes[section] || 'none';
    if (ACCESS_RANK[actual] < ACCESS_RANK[minLevel]) {
      throw Object.assign(new Error(`Forbidden: requires ${minLevel} access on ${section}`), {
        statusCode: 403,
      });
    }
  }

  router.get('/api/health', (_req, res) => {
    res.json({ ok: true, time: new Date().toISOString() });
  });

  router.get('/api/me', async (req, res) => {
    const { actor } = await authenticate(req.rawReq);
    const displayName = actor.name || actor.email.split('@')[0] || 'Member';
    const mePayload = await withActorTx(actor.uid, async (tx) => {
      const userRow = await tx
        .insert(users)
        .values({
          uid: actor.uid,
          email: actor.email.toLowerCase(),
          displayName,
          emailVerified: !!actor.emailVerified,
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: {
            email: actor.email.toLowerCase(),
            displayName,
            emailVerified: !!actor.emailVerified,
          },
        })
        .returning();

      const myMemberships = await tx
        .select()
        .from(members)
        .where(and(eq(members.userUid, actor.uid), eq(members.status, 'active')));

      const familyIds = myMemberships.map((m) => m.familyId);
      const userFamilies = [];
      for (const fid of familyIds) {
        const f = (await tx.select().from(families).where(eq(families.id, fid)).limit(1))[0];
        if (f) userFamilies.push(f);
      }

      const sessions = await tx
        .select()
        .from(deviceSessions)
        .where(eq(deviceSessions.userUid, actor.uid))
        .orderBy(desc(deviceSessions.lastSeenAt));

      return { userRow: userRow[0], userFamilies, sessions };
    });

    const pendingInvites = actor.email
      ? await withSystemTx((tx) =>
          tx.select().from(invitations).where(eq(invitations.email, actor.email.toLowerCase()))
        )
      : [];

    const now = getNow();
    res.json({
      user: {
        uid: mePayload.userRow.uid,
        email: mePayload.userRow.email,
        displayName: mePayload.userRow.displayName,
        emailVerified: mePayload.userRow.emailVerified,
        hasApprovalPin: !!mePayload.userRow.approvalPinHash,
      },
      families: mePayload.userFamilies,
      sessions: mePayload.sessions,
      pendingInvitations: pendingInvites
        .filter((inv) => !inv.acceptedAt && inv.expiresAt > now)
        .map((inv) => ({
          id: inv.id,
          familyId: inv.familyId,
          roleLabel: inv.roleLabel,
          expiresAt: inv.expiresAt.toISOString(),
        })),
    });
  });

  router.post('/api/sessions/register', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    const body = (req.body || {}) as {
      deviceLabel?: string;
      familyId?: string;
      trustedDays?: number;
    };
    const days = Math.min(30, Math.max(1, Number(body.trustedDays) || 30));
    const now = getNow();
    const trustedUntil = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
    const sessionId = deviceId || randomUUID();

    const saved = await withActorTx(actor.uid, async (tx) => {
      await tx
        .insert(users)
        .values({
          uid: actor.uid,
          email: actor.email.toLowerCase(),
          displayName: actor.name || actor.email.split('@')[0] || 'Member',
          emailVerified: !!actor.emailVerified,
        })
        .onConflictDoNothing();

      return tx
        .insert(deviceSessions)
        .values({
          id: sessionId,
          userUid: actor.uid,
          familyId: body.familyId || null,
          deviceLabel: (body.deviceLabel || 'Web browser').slice(0, 120),
          trustedUntil,
          lastSeenAt: now,
        })
        .onConflictDoUpdate({
          target: deviceSessions.id,
          set: {
            familyId: body.familyId || null,
            deviceLabel: (body.deviceLabel || 'Web browser').slice(0, 120),
            trustedUntil,
            lastSeenAt: now,
            revokedAt: null,
          },
        })
        .returning();
    });

    res.json({ session: saved[0] });
  });

  router.delete('/api/sessions/:sessionId', async (req, res) => {
    const { actor } = await authenticate(req.rawReq);
    const { sessionId } = req.params;
    const found = await withActorTx(actor.uid, async (tx) => {
      const rows = await tx
        .select()
        .from(deviceSessions)
        .where(and(eq(deviceSessions.id, sessionId), eq(deviceSessions.userUid, actor.uid)));
      if (!rows[0]) return null;
      await tx
        .update(deviceSessions)
        .set({ revokedAt: getNow() })
        .where(eq(deviceSessions.id, sessionId));
      return rows[0];
    });
    if (!found) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    res.json({ ok: true, revokedId: sessionId });
  });

  router.post('/api/me/pin', async (req, res) => {
    const { actor } = await authenticate(req.rawReq);
    const body = (req.body || {}) as { pin?: string };
    const pin = (body.pin || '').trim();
    if (!/^\d{4,8}$/.test(pin)) {
      res.status(400).json({ error: 'Approval PIN must be 4 to 8 digits.' });
      return;
    }
    await withActorTx(actor.uid, async (tx) => {
      await tx
        .update(users)
        .set({
          approvalPinHash: hashPin(pin),
          pinFailedAttempts: 0,
          pinLastFailedAt: null,
          pinLockedUntil: null,
        })
        .where(eq(users.uid, actor.uid));
    });
    res.json({ ok: true });
  });

  router.post('/api/me/verify-pin', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    enforceRateLimit(req.rawReq, 'pin', actor.uid, pinLimit);
    const body = (req.body || {}) as { pin?: string; familyId?: string };
    const now = getNow();
    const userRow = await withActorTx(actor.uid, async (tx) => {
      const [u] = await tx.select().from(users).where(eq(users.uid, actor.uid)).limit(1);
      return u;
    });
    if (!userRow?.approvalPinHash) {
      res.json({ ok: true, configured: false });
      return;
    }
    if (userRow.pinLockedUntil && userRow.pinLockedUntil > now) {
      res.status(423).json({
        error: `Approval PIN is locked until ${userRow.pinLockedUntil.toISOString()} after 5 failed attempts.`,
        code: 'PIN_LOCKED',
        lockedUntil: userRow.pinLockedUntil.toISOString(),
      });
      return;
    }
    const valid = verifyPinHash((body.pin || '').trim(), userRow.approvalPinHash);
    if (!valid) {
      const failState = await recordFailedPinAttempt({
        actor,
        deviceId,
        familyId: body.familyId,
      });
      if (failState.lockedUntil) {
        res.status(423).json({
          error: `Approval PIN locked for 15 minutes after 5 failed attempts.`,
          code: 'PIN_LOCKED',
          lockedUntil: failState.lockedUntil.toISOString(),
        });
        return;
      }
      res.status(401).json({ error: 'Incorrect approval PIN.', code: 'INVALID_PIN' });
      return;
    }
    if (userRow.pinFailedAttempts > 0 || userRow.pinLockedUntil) {
      await withActorTx(actor.uid, (tx) =>
        tx
          .update(users)
          .set({ pinFailedAttempts: 0, pinLastFailedAt: null, pinLockedUntil: null })
          .where(eq(users.uid, actor.uid))
      );
    }
    res.json({ ok: true, configured: true });
  });

  router.get('/api/invitations/preview', async (req, res) => {
    enforceRateLimit(req.rawReq, 'invite', null, inviteLimit);
    const rawToken = req.query.get('token') || '';
    if (!rawToken) {
      res.status(400).json({ error: 'Missing invitation token' });
      return;
    }
    const tokenHash = hashInviteToken(rawToken);
    const found = await withSystemTx(async (tx) => {
      const [row] = await tx
        .select()
        .from(invitations)
        .where(eq(invitations.tokenHash, tokenHash))
        .limit(1);
      if (!row) return null;
      const [fam] = await tx.select().from(families).where(eq(families.id, row.familyId)).limit(1);
      return { row, fam };
    });
    if (!found) {
      res.status(404).json({ error: 'Invitation not found' });
      return;
    }
    const { row, fam } = found;
    res.json({
      invitation: {
        id: row.id,
        familyId: row.familyId,
        familyName: fam?.name || 'Family Office',
        email: row.email,
        displayName: row.displayName,
        roleLabel: row.roleLabel,
        expiresAt: row.expiresAt.toISOString(),
        acceptedAt: row.acceptedAt ? row.acceptedAt.toISOString() : null,
        expired: row.expiresAt <= getNow(),
      },
    });
  });

  router.post('/api/invitations/accept', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    enforceRateLimit(req.rawReq, 'invite', actor.uid, inviteLimit);
    requireVerifiedEmail(actor);
    const body = (req.body || {}) as { token?: string };
    const rawToken = (body.token || '').trim();
    if (!rawToken) {
      res.status(400).json({ error: 'Invitation token is required.' });
      return;
    }
    const tokenHash = hashInviteToken(rawToken);
    const now = getNow();

    const accepted = await withSystemTx(async (tx) => {
      const invRows = await tx
        .select()
        .from(invitations)
        .where(eq(invitations.tokenHash, tokenHash))
        .limit(1);
      const inv = invRows[0];
      if (!inv) {
        throw Object.assign(new Error('Invalid invitation link.'), { statusCode: 404 });
      }
      if (inv.acceptedAt) {
        throw Object.assign(new Error('This invitation link has already been used.'), {
          statusCode: 409,
        });
      }
      if (inv.expiresAt <= now) {
        throw Object.assign(new Error('This invitation link has expired.'), { statusCode: 410 });
      }
      if (actor.email && inv.email.toLowerCase() !== actor.email.toLowerCase()) {
        throw Object.assign(
          new Error(`Sign in with ${inv.email} to accept this invitation.`),
          { statusCode: 403 }
        );
      }

      await tx
        .insert(users)
        .values({
          uid: actor.uid,
          email: actor.email.toLowerCase(),
          displayName: actor.name || inv.displayName,
          emailVerified: !!actor.emailVerified,
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: {
            email: actor.email.toLowerCase(),
            emailVerified: !!actor.emailVerified,
          },
        });

      await tx
        .update(members)
        .set({
          userUid: actor.uid,
          status: 'active',
          displayName: actor.name || inv.displayName,
        })
        .where(eq(members.id, inv.memberId));

      await tx
        .update(invitations)
        .set({ acceptedAt: now })
        .where(eq(invitations.id, inv.id));

      await appendAudit(tx, {
        familyId: inv.familyId,
        actorMemberId: inv.memberId,
        actorUid: actor.uid,
        actorName: actor.name || inv.displayName,
        action: 'Accepted invitation',
        target: inv.displayName,
        detail: `Seat activated in circle (${inv.roleLabel})`,
        deviceId,
        restoreUid: 'SYSTEM',
      });

      return inv;
    });

    res.json({ ok: true, familyId: accepted.familyId, memberId: accepted.memberId });
  });

  router.post('/api/families', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    requireVerifiedEmail(actor);
    const draft = (req.body || {}) as {
      name: string;
      structure: string;
      region: string;
      adminName: string;
      adminEmail: string;
      backupName?: string;
      backupEmail?: string;
      familyMembers?: { name: string; relationship: string }[];
      teamInvites?: { name: string; email: string; role: string }[];
      primaryWorkflow: string;
      principalThreshold: string;
      defaultClassification: string;
      twoPersonApproval: boolean;
    };

    if (!draft.name?.trim() || !draft.region?.trim()) {
      res.status(400).json({ error: 'Family name and region are required.' });
      return;
    }

    const familyId = `fam-${randomUUID().slice(0, 8)}`;
    const now = getNow();
    const adminDisplayName = draft.adminName?.trim() || actor.name || 'Principal';

    const result = await withSystemTx(async (tx) => {
      await tx
        .insert(users)
        .values({
          uid: actor.uid,
          email: actor.email.toLowerCase(),
          displayName: adminDisplayName,
          emailVerified: !!actor.emailVerified,
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: {
            displayName: adminDisplayName,
            email: actor.email.toLowerCase(),
            emailVerified: !!actor.emailVerified,
          },
        });
      await tx.insert(families).values({
        id: familyId,
        name: draft.name.trim(),
        subtitle: `${draft.structure || 'Single-family office'} · ${draft.region.trim()}`,
        structure: draft.structure || 'Single-family office',
        region: draft.region.trim(),
        primaryWorkflow: draft.primaryWorkflow || 'Approvals and decisions',
        principalThreshold: draft.principalThreshold || '$250,000',
        defaultClassification: draft.defaultClassification || 'Confidential',
        twoPersonApproval: draft.twoPersonApproval ?? true,
        aiEnabled: true,
        createdByUid: actor.uid,
      });

      const circleMap = new Map<string, string>();
      for (const def of DEFAULT_CIRCLE_DEFINITIONS) {
        const cid = `cir-${familyId.slice(4)}-${def.key}`;
        await tx.insert(circles).values({
          id: cid,
          familyId,
          name: def.name,
          isPrincipal: def.isPrincipal,
          aiEnabled: def.aiEnabled,
          scopes: def.scopes,
        });
        circleMap.set(def.key, cid);
      }

      const principalMemberId = `mem-${familyId.slice(4)}-p`;
      await tx.insert(members).values({
        id: principalMemberId,
        familyId,
        userUid: actor.uid,
        email: actor.email.toLowerCase(),
        displayName: adminDisplayName,
        relationshipLabel: 'Principal',
        roleLabel: 'Principal',
        status: 'active',
        visibilityNote: 'Full command, decisions, vault, ledger, and house rules.',
      });

      await tx.insert(circleMembers).values({
        id: `cm-${randomUUID().slice(0, 8)}`,
        familyId,
        memberId: principalMemberId,
        circleId: circleMap.get('principal')!,
        startAt: now,
        endAt: null,
      });

      const generatedInvites: {
        displayName: string;
        email: string;
        roleLabel: string;
        inviteUrl: string;
        expiresAt: string;
      }[] = [];

      let managerMemberId = principalMemberId;

      if (draft.backupEmail?.trim() && draft.backupName?.trim()) {
        const bId = `mem-${familyId.slice(4)}-mgr`;
        managerMemberId = bId;
        const { rawToken, tokenHash } = generateInviteToken();
        const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
        await tx.insert(members).values({
          id: bId,
          familyId,
          userUid: null,
          email: draft.backupEmail.trim().toLowerCase(),
          displayName: draft.backupName.trim(),
          relationshipLabel: 'Administrator',
          roleLabel: 'Office manager',
          status: 'invited',
          visibilityNote: 'Prepares packages, tracks obligations, and verifies closure.',
        });
        await tx.insert(circleMembers).values({
          id: `cm-${randomUUID().slice(0, 8)}`,
          familyId,
          memberId: bId,
          circleId: circleMap.get('manager')!,
          startAt: now,
          endAt: null,
        });
        await tx.insert(invitations).values({
          id: `inv-${randomUUID().slice(0, 8)}`,
          familyId,
          memberId: bId,
          circleId: circleMap.get('manager')!,
          email: draft.backupEmail.trim().toLowerCase(),
          displayName: draft.backupName.trim(),
          roleLabel: 'Office manager',
          tokenHash,
          expiresAt,
          createdByUid: actor.uid,
        });
        generatedInvites.push({
          displayName: draft.backupName.trim(),
          email: draft.backupEmail.trim().toLowerCase(),
          roleLabel: 'Office manager',
          inviteUrl: `/invite?token=${encodeURIComponent(rawToken)}`,
          expiresAt: expiresAt.toISOString(),
        });
      }

      for (const fm of draft.familyMembers || []) {
        if (!fm.name?.trim()) continue;
        const fmId = `mem-${familyId.slice(4)}-${randomUUID().slice(0, 6)}`;
        await tx.insert(members).values({
          id: fmId,
          familyId,
          userUid: null,
          email: null,
          displayName: fm.name.trim(),
          relationshipLabel: fm.relationship?.trim() || 'Relative',
          roleLabel: 'Family member',
          status: 'recorded',
          visibilityNote: 'Recorded in family directory without automatic workspace access.',
        });
        await tx.insert(circleMembers).values({
          id: `cm-${randomUUID().slice(0, 8)}`,
          familyId,
          memberId: fmId,
          circleId: circleMap.get('family')!,
          startAt: now,
          endAt: null,
        });
      }

      const invitedParticipantIds: string[] = [principalMemberId];
      if (managerMemberId !== principalMemberId) invitedParticipantIds.push(managerMemberId);

      for (const ti of draft.teamInvites || []) {
        if (!ti.name?.trim() || !ti.email?.trim()) continue;
        const mId = `mem-${familyId.slice(4)}-${randomUUID().slice(0, 6)}`;
        const circleKey = classifyInviteCircleKey(ti.role || 'Adviser');
        const cId = circleMap.get(circleKey) || circleMap.get('adviser')!;
        const { rawToken, tokenHash } = generateInviteToken();
        const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

        await tx.insert(members).values({
          id: mId,
          familyId,
          userUid: null,
          email: ti.email.trim().toLowerCase(),
          displayName: ti.name.trim(),
          relationshipLabel: ti.role?.trim() || 'Adviser',
          roleLabel: ti.role?.trim() || 'External adviser',
          status: 'invited',
          visibilityNote: 'Access begins only after invitation acceptance and matter assignment.',
        });
        await tx.insert(circleMembers).values({
          id: `cm-${randomUUID().slice(0, 8)}`,
          familyId,
          memberId: mId,
          circleId: cId,
          startAt: now,
          endAt: null,
        });
        await tx.insert(invitations).values({
          id: `inv-${randomUUID().slice(0, 8)}`,
          familyId,
          memberId: mId,
          circleId: cId,
          email: ti.email.trim().toLowerCase(),
          displayName: ti.name.trim(),
          roleLabel: ti.role?.trim() || 'External adviser',
          tokenHash,
          expiresAt,
          createdByUid: actor.uid,
        });
        generatedInvites.push({
          displayName: ti.name.trim(),
          email: ti.email.trim().toLowerCase(),
          roleLabel: ti.role?.trim() || 'External adviser',
          inviteUrl: `/invite?token=${encodeURIComponent(rawToken)}`,
          expiresAt: expiresAt.toISOString(),
        });
        if (circleKey === 'manager' || circleKey === 'administrator') {
          invitedParticipantIds.push(mId);
        }
      }

      const starterMatterId = `mat-${familyId.slice(4)}-1`;
      const starterTitle =
        draft.primaryWorkflow === 'Property and asset matters'
          ? `Establish asset register for ${draft.name.trim()}`
          : draft.primaryWorkflow === 'Obligations and deadlines'
          ? `Audit annual compliance calendar for ${draft.name.trim()}`
          : draft.primaryWorkflow === 'Family governance'
          ? `Convene inaugural ${draft.name.trim()} family council`
          : `Adopt ${draft.name.trim()} signing & threshold charter`;

      const in14Days = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
      const in7Days = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
      const in21Days = new Date(now.getTime() + 21 * 24 * 60 * 60 * 1000);

      await tx.insert(matters).values({
        id: starterMatterId,
        familyId,
        code: 'M-0001',
        title: starterTitle,
        ownerMemberId: managerMemberId,
        status: 'Open',
        priority: 'High',
        dueAt: in14Days,
        amountUsd: 0,
        entity: draft.name.trim(),
        classification: draft.defaultClassification || 'Confidential',
        participantMemberIds: invitedParticipantIds,
        packageSubmitted: false,
      });

      await tx.insert(tasks).values([
        {
          familyId,
          matterId: starterMatterId,
          title: 'Confirm entity directory and signing thresholds',
          ownerMemberId: managerMemberId,
          phase: 0,
          status: 'prog',
          dueAt: in7Days,
        },
        {
          familyId,
          matterId: starterMatterId,
          title: 'Publish approved house rules to ledger',
          ownerMemberId: principalMemberId,
          phase: 1,
          status: 'todo',
          dueAt: in14Days,
        },
      ]);

      await tx.insert(decisions).values({
        id: `dec-${familyId.slice(4)}-1`,
        familyId,
        matterId: starterMatterId,
        code: 'D-001',
        title: `Ratify ${draft.name.trim()} House Rules (${draft.principalThreshold || '$250,000'} threshold)`,
        status: 'Pending',
        amountUsd: 0,
        preparedByMemberId: managerMemberId === principalMemberId ? null : managerMemberId,
        requestedByMemberId: managerMemberId === principalMemberId ? null : managerMemberId,
        rationale: `Establishes ${(draft.defaultClassification || 'Confidential').toLowerCase()} default document privacy and ${
          draft.twoPersonApproval ? 'two-person agreement' : 'single-person approval'
        } on sensitive actions.`,
        riskNote: draft.backupName
          ? `${draft.backupName.trim()} nominated and awaiting invitation acceptance.`
          : 'No second administrator assigned yet — invite one to satisfy two-person approvals.',
      });

      await tx.insert(obligations).values({
        id: `ob-${familyId.slice(4)}-1`,
        familyId,
        title: `Annual governance & compliance review (${draft.region.trim()})`,
        ownerMemberId: managerMemberId,
        backupMemberId: principalMemberId,
        dueAt: in21Days,
        status: 'Pending',
        recurrence: 'Yearly',
      });

      await tx.insert(assets).values(
        defaultAssetsForRegion(familyId, draft.name.trim(), draft.region.trim(), starterMatterId)
      );

      await tx.insert(governanceItems).values([
        {
          id: `gov-${familyId.slice(4)}-council`,
          familyId,
          title: 'Inaugural family council review',
          subtitle: `Organised by ${adminDisplayName}`,
          eventAt: in21Days,
          attendingMemberIds: [],
          reviewedMemberIds: [],
        },
        {
          id: `gov-${familyId.slice(4)}-charter`,
          familyId,
          title: 'Family charter review',
          subtitle: 'Shared with family circle',
          eventAt: in14Days,
          attendingMemberIds: [],
          reviewedMemberIds: [],
        },
      ]);

      await tx.insert(messages).values({
        id: `msg-${randomUUID().slice(0, 8)}`,
        familyId,
        fromMemberId: managerMemberId,
        toMemberId: principalMemberId,
        matterId: starterMatterId,
        subject: `Welcome to ${draft.name.trim()}`,
        body: `Your ${(draft.primaryWorkflow || 'Approvals and decisions').toLowerCase()} workspace is active. Review D-001 in Decisions to ratify house rules.`,
      });

      await appendAudit(tx, {
        familyId,
        actorMemberId: principalMemberId,
        actorUid: actor.uid,
        actorName: adminDisplayName,
        action: 'Created workspace',
        target: draft.name.trim(),
        detail: `${draft.structure} in ${draft.region.trim()} · ${
          (draft.familyMembers || []).length
        } family recorded, ${generatedInvites.length} invitations issued`,
        deviceId,
      });

      return { familyId, generatedInvites };
    });

    res.status(201).json(result);
  });

  router.get('/api/families/:familyId/workspace', async (req, res) => {
    const { actor } = await authenticate(req.rawReq);
    const { familyId } = req.params;

    const payload = await withActorTx(actor.uid, async (tx) => {
      const ctx = await loadActorMembership(tx, familyId, actor.uid);
      const allMembers = await tx
        .select()
        .from(members)
        .where(eq(members.familyId, familyId))
        .orderBy(asc(members.createdAt));

      const allCircleAssignments = await tx
        .select()
        .from(circleMembers)
        .where(eq(circleMembers.familyId, familyId));

      // Matters fetched under PostgreSQL RLS!
      const rawMatters = await tx
        .select()
        .from(matters)
        .where(eq(matters.familyId, familyId))
        .orderBy(desc(matters.createdAt));

      const visibleMatters = rawMatters.filter((m) =>
        canMemberReadMatter(ctx.member.id, ctx.isPrincipal, ctx.scopes, m)
      );
      const visibleMatterIds = new Set(visibleMatters.map((m) => m.id));

      const rawTasks = await tx
        .select()
        .from(tasks)
        .where(eq(tasks.familyId, familyId))
        .orderBy(asc(tasks.id));
      const visibleTasks = rawTasks.filter((t) => visibleMatterIds.has(t.matterId));

      const rawDecisions =
        ctx.scopes.Decisions !== 'none' || ctx.isPrincipal
          ? await tx
              .select()
              .from(decisions)
              .where(eq(decisions.familyId, familyId))
              .orderBy(desc(decisions.createdAt))
          : [];
      const visibleDecisions = rawDecisions.filter((d) => visibleMatterIds.has(d.matterId));

      const rawApprovals =
        visibleDecisions.length > 0
          ? await tx.select().from(approvals).where(eq(approvals.familyId, familyId))
          : [];

      const rawObligations =
        ctx.scopes.Obligations !== 'none' || ctx.isPrincipal
          ? await tx
              .select()
              .from(obligations)
              .where(eq(obligations.familyId, familyId))
              .orderBy(asc(obligations.dueAt))
          : [];
      const now = new Date();
      const computedObligations = rawObligations.map((ob) => ({
        ...ob,
        timing: evaluateObligationTiming(ob.dueAt, ob.status, ob.acknowledgedAt, now),
      }));

      // Documents fetched under PostgreSQL RLS! Omit contentBase64 for fast workspace list.
      const rawDocs = await tx
        .select({
          id: documents.id,
          familyId: documents.familyId,
          matterId: documents.matterId,
          name: documents.name,
          mimeType: documents.mimeType,
          sizeBytes: documents.sizeBytes,
          storagePath: documents.storagePath,
          classification: documents.classification,
          sealed: documents.sealed,
          aiReadable: documents.aiReadable,
          version: documents.version,
          parentDocId: documents.parentDocId,
          expiresAt: documents.expiresAt,
          pageCount: documents.pageCount,
          uploadedByMemberId: documents.uploadedByMemberId,
          createdAt: documents.createdAt,
        })
        .from(documents)
        .where(eq(documents.familyId, familyId))
        .orderBy(desc(documents.createdAt));

      const visibleDocs = rawDocs.filter((d) =>
        canMemberReadDocument(ctx.isPrincipal, ctx.scopes, d, visibleMatterIds)
      );

      const rawMsgs = await tx
        .select()
        .from(messages)
        .where(eq(messages.familyId, familyId))
        .orderBy(desc(messages.createdAt));
      const visibleMessages = rawMsgs.filter(
        (m) =>
          (m.fromMemberId === ctx.member.id || m.toMemberId === ctx.member.id) &&
          (!m.matterId || visibleMatterIds.has(m.matterId))
      );

      const visibleAssets =
        ctx.scopes.Maps !== 'none' || ctx.isPrincipal
          ? await tx.select().from(assets).where(eq(assets.familyId, familyId))
          : [];

      const rawGov =
        ctx.scopes.Family !== 'none' || ctx.isPrincipal
          ? await tx.select().from(governanceItems).where(eq(governanceItems.familyId, familyId))
          : [];

      const rawLedger =
        ctx.scopes.Ledger !== 'none' || ctx.isPrincipal
          ? await tx
              .select()
              .from(auditLog)
              .where(eq(auditLog.familyId, familyId))
              .orderBy(desc(auditLog.seq))
          : [];

      const chainVerification =
        rawLedger.length > 0
          ? verifyAuditChain(
              rawLedger.map((r) => ({
                seq: r.seq,
                familyId: r.familyId,
                createdAtIso: r.createdAt.toISOString(),
                actorUid: r.actorUid,
                action: r.action,
                target: r.target,
                detail: r.detail,
                deviceId: r.deviceId,
                prevHash: r.prevHash,
                hash: r.hash,
              }))
            )
          : { verified: true, count: 0 };

      const visibleInvites =
        ctx.scopes.People !== 'none' || ctx.isPrincipal
          ? await tx.select().from(invitations).where(eq(invitations.familyId, familyId))
          : [];

      return {
        family: ctx.family,
        currentMember: ctx.member,
        isPrincipal: ctx.isPrincipal,
        canCountersign: ctx.canCountersign,
        aiCircleEnabled: ctx.aiCircleEnabled,
        scopes: ctx.scopes,
        derivedTabs: deriveNavigationTabs(ctx.scopes, ctx.scopes.Command !== 'none'),
        circles: ctx.allCircles,
        circleMembers: allCircleAssignments,
        members: allMembers,
        invitations: visibleInvites.map((inv) => ({
          id: inv.id,
          email: inv.email,
          displayName: inv.displayName,
          roleLabel: inv.roleLabel,
          expiresAt: inv.expiresAt.toISOString(),
          acceptedAt: inv.acceptedAt ? inv.acceptedAt.toISOString() : null,
        })),
        matters: visibleMatters,
        tasks: visibleTasks,
        decisions: visibleDecisions,
        approvals: rawApprovals,
        obligations: computedObligations,
        documents: visibleDocs,
        messages: visibleMessages,
        assets: visibleAssets,
        governanceItems: rawGov,
        ledger: rawLedger,
        chainVerification,
      };
    });

    res.json(payload);
  });

  router.post('/api/families/:familyId/matters', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    const { familyId } = req.params;
    const body = (req.body || {}) as {
      title: string;
      dueAt?: string;
      priority?: string;
      amountUsd?: number;
      entity?: string;
      ownerMemberId?: string | null;
      classification?: string;
      participantMemberIds?: string[];
    };
    if (!body.title?.trim()) {
      res.status(400).json({ error: 'Matter title is required.' });
      return;
    }

    const created = await withActorTx(actor.uid, async (tx) => {
      const ctx = await loadActorMembership(tx, familyId, actor.uid);
      requireScope(ctx.scopes, 'Matters', 'edit');

      const countRows = await tx.select().from(matters).where(eq(matters.familyId, familyId));
      const code = `M-0${(countRows.length + 1).toString().padStart(3, '0')}`;
      const matterId = `mat-${familyId.slice(-4)}-${randomUUID().slice(0, 6)}`;
      const ownerId = body.ownerMemberId === '' ? null : body.ownerMemberId ?? ctx.member.id;

      const principalMembers = await tx
        .select({ memberId: circleMembers.memberId })
        .from(circleMembers)
        .innerJoin(circles, eq(circles.id, circleMembers.circleId))
        .where(and(eq(circles.familyId, familyId), eq(circles.isPrincipal, true)));

      const participants = Array.from(
        new Set([
          ctx.member.id,
          ...(ownerId ? [ownerId] : []),
          ...principalMembers.map((p) => p.memberId),
          ...(body.participantMemberIds || []),
        ])
      );

      const dueAt = body.dueAt ? new Date(body.dueAt) : new Date(Date.now() + 14 * 86400_000);
      const [insertedMatter] = await tx
        .insert(matters)
        .values({
          id: matterId,
          familyId,
          code,
          title: body.title.trim(),
          ownerMemberId: ownerId,
          status: 'Open',
          priority: body.priority || 'Medium',
          dueAt: Number.isNaN(dueAt.getTime()) ? null : dueAt,
          amountUsd: Math.max(0, Number(body.amountUsd) || 0),
          entity: body.entity?.trim() || ctx.family.name,
          classification: body.classification || ctx.family.defaultClassification,
          participantMemberIds: participants,
        })
        .returning();

      await tx.insert(tasks).values({
        familyId,
        matterId,
        title: 'Initial scope & document review',
        ownerMemberId: ownerId || ctx.member.id,
        phase: 0,
        status: 'prog',
        dueAt: insertedMatter.dueAt,
      });

      await appendAudit(tx, {
        familyId,
        actorMemberId: ctx.member.id,
        actorUid: actor.uid,
        actorName: ctx.member.displayName,
        action: 'Created matter',
        target: code,
        detail: body.title.trim(),
        deviceId,
      });

      return insertedMatter;
    });

    res.status(201).json({ matter: created });
  });

  router.patch('/api/families/:familyId/matters/:matterId/assign', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    const { familyId, matterId } = req.params;
    const body = (req.body || {}) as { ownerMemberId?: string };

    const updated = await withActorTx(actor.uid, async (tx) => {
      const ctx = await loadActorMembership(tx, familyId, actor.uid);
      requireScope(ctx.scopes, 'Matters', 'edit');
      const [m] = await tx
        .select()
        .from(matters)
        .where(and(eq(matters.id, matterId), eq(matters.familyId, familyId)));
      if (!m || !canMemberReadMatter(ctx.member.id, ctx.isPrincipal, ctx.scopes, m)) {
        throw Object.assign(new Error('Matter not found'), { statusCode: 404 });
      }
      const nextOwner = body.ownerMemberId || ctx.member.id;
      const participants = Array.from(new Set([...m.participantMemberIds, nextOwner]));
      const [row] = await tx
        .update(matters)
        .set({ ownerMemberId: nextOwner, participantMemberIds: participants })
        .where(eq(matters.id, matterId))
        .returning();

      await appendAudit(tx, {
        familyId,
        actorMemberId: ctx.member.id,
        actorUid: actor.uid,
        actorName: ctx.member.displayName,
        action: 'Assigned owner',
        target: m.code,
        detail: `Accountable owner updated`,
        deviceId,
      });
      return row;
    });
    res.json({ matter: updated });
  });

  router.post('/api/families/:familyId/matters/:matterId/tasks', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    const { familyId, matterId } = req.params;
    const body = (req.body || {}) as {
      title: string;
      ownerMemberId: string;
      phase?: 0 | 1;
      dueAt?: string;
    };
    if (!body.title?.trim() || !body.ownerMemberId) {
      res.status(400).json({ error: 'Task title and assignee are required.' });
      return;
    }

    const created = await withActorTx(actor.uid, async (tx) => {
      const ctx = await loadActorMembership(tx, familyId, actor.uid);
      requireScope(ctx.scopes, 'Matters', 'edit');
      const [m] = await tx
        .select()
        .from(matters)
        .where(and(eq(matters.id, matterId), eq(matters.familyId, familyId)));
      if (!m || !canMemberReadMatter(ctx.member.id, ctx.isPrincipal, ctx.scopes, m)) {
        throw Object.assign(new Error('Matter not found'), { statusCode: 404 });
      }
      const participants = Array.from(new Set([...m.participantMemberIds, body.ownerMemberId]));
      await tx
        .update(matters)
        .set({ participantMemberIds: participants })
        .where(eq(matters.id, matterId));

      const dueAt = body.dueAt ? new Date(body.dueAt) : null;
      const [task] = await tx
        .insert(tasks)
        .values({
          familyId,
          matterId,
          title: body.title.trim(),
          ownerMemberId: body.ownerMemberId,
          phase: body.phase ?? 0,
          status: 'todo',
          dueAt: dueAt && !Number.isNaN(dueAt.getTime()) ? dueAt : null,
        })
        .returning();

      await appendAudit(tx, {
        familyId,
        actorMemberId: ctx.member.id,
        actorUid: actor.uid,
        actorName: ctx.member.displayName,
        action: 'Assigned task',
        target: `${m.code} · T${task.id}`,
        detail: body.title.trim(),
        deviceId,
      });
      return task;
    });
    res.status(201).json({ task: created });
  });

  router.patch('/api/families/:familyId/tasks/:taskId', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    const { familyId, taskId } = req.params;
    const body = (req.body || {}) as {
      action: 'complete' | 'resolve_blocker' | 'block';
      blockedReason?: string;
      evidenceDocId?: string;
    };

    const updated = await withActorTx(actor.uid, async (tx) => {
      const ctx = await loadActorMembership(tx, familyId, actor.uid);
      const idNum = Number(taskId);
      const [task] = await tx
        .select()
        .from(tasks)
        .where(and(eq(tasks.id, idNum), eq(tasks.familyId, familyId)));
      if (!task) {
        throw Object.assign(new Error('Task not found'), { statusCode: 404 });
      }
      const [m] = await tx
        .select()
        .from(matters)
        .where(and(eq(matters.id, task.matterId), eq(matters.familyId, familyId)));
      if (!m || !canMemberReadMatter(ctx.member.id, ctx.isPrincipal, ctx.scopes, m)) {
        throw Object.assign(new Error('Forbidden: not cleared on parent matter'), { statusCode: 403 });
      }

      const canEditMatters = ACCESS_RANK[ctx.scopes.Matters] >= ACCESS_RANK.edit;
      const isTaskOwner = task.ownerMemberId === ctx.member.id;
      if (!canEditMatters && !isTaskOwner) {
        throw Object.assign(new Error('Forbidden: only the assignee or office editor may update this task'), {
          statusCode: 403,
        });
      }

      if (body.action === 'resolve_blocker') {
        const [saved] = await tx
          .update(tasks)
          .set({ status: 'prog', blockedReason: null })
          .where(eq(tasks.id, idNum))
          .returning();
        await appendAudit(tx, {
          familyId,
          actorMemberId: ctx.member.id,
          actorUid: actor.uid,
          actorName: ctx.member.displayName,
          action: 'Resolved blocker',
          target: `${m.code} · T${task.id}`,
          detail: task.blockedReason || 'Blocker cleared',
          deviceId,
        });
        return saved;
      }

      if (body.action === 'block') {
        const [saved] = await tx
          .update(tasks)
          .set({ status: 'block', blockedReason: body.blockedReason || 'Waiting on external item' })
          .where(eq(tasks.id, idNum))
          .returning();
        await appendAudit(tx, {
          familyId,
          actorMemberId: ctx.member.id,
          actorUid: actor.uid,
          actorName: ctx.member.displayName,
          action: 'Blocked task',
          target: `${m.code} · T${task.id}`,
          detail: body.blockedReason || 'Blocked',
          deviceId,
        });
        return saved;
      }

      const [saved] = await tx
        .update(tasks)
        .set({
          status: 'done',
          evidenceDocId: body.evidenceDocId || task.evidenceDocId || null,
        })
        .where(eq(tasks.id, idNum))
        .returning();

      const matterTasks = await tx.select().from(tasks).where(eq(tasks.matterId, m.id));
      const execTasks = matterTasks.filter((t) => t.phase === 1);
      if (
        m.status === 'In Execution' &&
        execTasks.length > 0 &&
        execTasks.every((t) => (t.id === idNum ? true : t.status === 'done'))
      ) {
        await tx.update(matters).set({ status: 'Completed' }).where(eq(matters.id, m.id));
      }

      await appendAudit(tx, {
        familyId,
        actorMemberId: ctx.member.id,
        actorUid: actor.uid,
        actorName: ctx.member.displayName,
        action: 'Completed task',
        target: `${m.code} · T${task.id}`,
        detail: `${task.title}${body.evidenceDocId ? ` · Evidence ${body.evidenceDocId}` : ''}`,
        deviceId,
      });

      return saved;
    });

    res.json({ task: updated });
  });

  router.post('/api/families/:familyId/matters/:matterId/submit', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    const { familyId, matterId } = req.params;

    const result = await withActorTx(actor.uid, async (tx) => {
      const ctx = await loadActorMembership(tx, familyId, actor.uid);
      requireScope(ctx.scopes, 'Matters', 'edit');

      const [m] = await tx
        .select()
        .from(matters)
        .where(and(eq(matters.id, matterId), eq(matters.familyId, familyId)));
      if (!m || !canMemberReadMatter(ctx.member.id, ctx.isPrincipal, ctx.scopes, m)) {
        throw Object.assign(new Error('Matter not found'), { statusCode: 404 });
      }

      const existing = await tx.select().from(decisions).where(eq(decisions.familyId, familyId));
      const code = `D-0${(existing.length + 1).toString().padStart(2, '0')}`;
      const decId = `dec-${familyId.slice(-4)}-${randomUUID().slice(0, 6)}`;

      const [createdDec] = await tx
        .insert(decisions)
        .values({
          id: decId,
          familyId,
          matterId: m.id,
          code,
          title: m.title,
          status: 'Pending',
          amountUsd: m.amountUsd,
          preparedByMemberId: ctx.member.id,
          requestedByMemberId: ctx.member.id,
          rationale: 'Due diligence package submitted for formal authorisation.',
          riskNote: requiresPrincipal(m.amountUsd, ctx.family.principalThreshold)
            ? `Exceeds ${ctx.family.principalThreshold} threshold: Principal authorisation required.`
            : `Within ${ctx.family.principalThreshold} house threshold.`,
        })
        .returning();

      await tx
        .update(matters)
        .set({ packageSubmitted: true, status: 'Ready for Decision', decisionStatus: 'Pending' })
        .where(eq(matters.id, m.id));

      await appendAudit(tx, {
        familyId,
        actorMemberId: ctx.member.id,
        actorUid: actor.uid,
        actorName: ctx.member.displayName,
        action: 'Submitted decision package',
        target: `${code} · ${m.code}`,
        detail: `Submitted for authorisation`,
        deviceId,
      });

      return createdDec;
    });

    res.status(201).json({ decision: result });
  });

  router.post('/api/families/:familyId/decisions/:decisionId/act', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    const { familyId, decisionId } = req.params;
    const body = (req.body || {}) as {
      action:
        | 'Approve'
        | 'Countersign'
        | 'Reject'
        | 'Defer'
        | 'RequestInfo'
        | 'InitiateBreakGlass'
        | 'CompleteBreakGlass';
      note?: string;
      approvalPin?: string;
    };
    const validActions = [
      'Approve',
      'Countersign',
      'Reject',
      'Defer',
      'RequestInfo',
      'InitiateBreakGlass',
      'CompleteBreakGlass',
    ];
    if (!validActions.includes(body.action)) {
      res.status(400).json({ error: 'Invalid decision action.' });
      return;
    }

    const isSignoffAction =
      body.action === 'Approve' ||
      body.action === 'Countersign' ||
      body.action === 'InitiateBreakGlass' ||
      body.action === 'CompleteBreakGlass';

    if (isSignoffAction) {
      requireVerifiedEmail(actor);
    }

    const now = getNow();
    const preCheck = await withActorTx(actor.uid, async (tx) => {
      const ctx = await loadActorMembership(tx, familyId, actor.uid);
      const [uRow] = await tx.select().from(users).where(eq(users.uid, actor.uid)).limit(1);
      return { ctx, uRow };
    });

    if (isSignoffAction && (preCheck.uRow?.approvalPinHash || body.action.includes('BreakGlass'))) {
      enforceRateLimit(req.rawReq, 'pin', actor.uid, pinLimit);
      const uRow = preCheck.uRow;
      if (body.action.includes('BreakGlass') && !uRow?.approvalPinHash) {
        res.status(403).json({
          error: 'Second factor required: configure an approval PIN in Settings > Security before using break-glass.',
          code: 'PIN_SETUP_REQUIRED',
        });
        return;
      }
      if (uRow?.approvalPinHash) {
        if (uRow.pinLockedUntil && uRow.pinLockedUntil > now) {
          res.status(423).json({
            error: `Approval PIN locked until ${uRow.pinLockedUntil.toISOString()} after 5 failed attempts.`,
            code: 'PIN_LOCKED',
            lockedUntil: uRow.pinLockedUntil.toISOString(),
          });
          return;
        }
        if (!body.approvalPin) {
          res.status(401).json({
            error: 'Approval PIN required before signing.',
            code: 'PIN_REQUIRED',
          });
          return;
        }
        if (!verifyPinHash(body.approvalPin.trim(), uRow.approvalPinHash)) {
          const failState = await recordFailedPinAttempt({
            actor,
            deviceId,
            familyId,
            actorMemberId: preCheck.ctx.member.id,
            target: `Decision ${decisionId}`,
          });
          if (failState.lockedUntil) {
            res.status(423).json({
              error: `Approval PIN locked for 15 minutes after 5 failed attempts.`,
              code: 'PIN_LOCKED',
              lockedUntil: failState.lockedUntil.toISOString(),
            });
            return;
          }
          res.status(401).json({ error: 'Incorrect approval PIN.', code: 'INVALID_PIN' });
          return;
        }
        if (uRow.pinFailedAttempts > 0 || uRow.pinLockedUntil) {
          await withActorTx(actor.uid, (tx) =>
            tx
              .update(users)
              .set({ pinFailedAttempts: 0, pinLastFailedAt: null, pinLockedUntil: null })
              .where(eq(users.uid, actor.uid))
          );
        }
      }
    }

    const activePrincipalMemberIds = await withSystemTx(async (stx) => {
      const rows = await stx
        .select({
          memberId: circleMembers.memberId,
          startAt: circleMembers.startAt,
          endAt: circleMembers.endAt,
        })
        .from(circleMembers)
        .innerJoin(circles, eq(circles.id, circleMembers.circleId))
        .innerJoin(members, eq(members.id, circleMembers.memberId))
        .where(
          and(
            eq(circles.familyId, familyId),
            eq(circles.isPrincipal, true),
            eq(members.status, 'active')
          )
        );
      return new Set(
        rows
          .filter((r) => r.startAt <= now && (!r.endAt || r.endAt > now))
          .map((r) => r.memberId)
      );
    });

    const outcome = await withActorTx(actor.uid, async (tx) => {
      const ctx = await loadActorMembership(tx, familyId, actor.uid);
      const [dec] = await tx
        .select()
        .from(decisions)
        .where(and(eq(decisions.id, decisionId), eq(decisions.familyId, familyId)));
      if (!dec) {
        throw Object.assign(new Error('Decision not found'), { statusCode: 404 });
      }
      const [m] = await tx
        .select()
        .from(matters)
        .where(and(eq(matters.id, dec.matterId), eq(matters.familyId, familyId)));
      if (!m || !canMemberReadMatter(ctx.member.id, ctx.isPrincipal, ctx.scopes, m)) {
        throw Object.assign(new Error('Forbidden: not cleared on matter'), { statusCode: 403 });
      }

      if (body.action === 'InitiateBreakGlass') {
        if (!ctx.isPrincipal) {
          throw Object.assign(new Error('Break-glass requires Principal authority.'), {
            statusCode: 403,
          });
        }
        if (
          ctx.member.id === dec.requestedByMemberId ||
          ctx.member.id === dec.preparedByMemberId
        ) {
          throw Object.assign(
            new Error('Self-approval is prohibited even under break-glass.'),
            { statusCode: 403 }
          );
        }
        if (activePrincipalMemberIds.size > 1) {
          throw Object.assign(
            new Error('Break-glass is only permitted for single-Principal families.'),
            { statusCode: 409 }
          );
        }

        const existingApprovals = await tx
          .select()
          .from(approvals)
          .where(eq(approvals.decisionId, dec.id));
        if (!existingApprovals.some((a) => a.approverMemberId === ctx.member.id && a.action === 'Approve')) {
          await tx.insert(approvals).values({
            id: `apr-${randomUUID().slice(0, 8)}`,
            familyId,
            decisionId: dec.id,
            approverMemberId: ctx.member.id,
            approverUserUid: actor.uid,
            action: 'Approve',
            note: 'Primary Principal approval recorded with break-glass initiation',
          });
        }

        const unlockAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
        const bgNote = `Break-glass initiated by ${ctx.member.displayName} — unlocks after 24-hour delay at ${unlockAt.toISOString()}`;
        const [updatedDec] = await tx
          .update(decisions)
          .set({
            breakGlassRequestedAt: now,
            breakGlassUnlockAt: unlockAt,
            breakGlassRequestedByMemberId: ctx.member.id,
            note: bgNote,
          })
          .where(eq(decisions.id, dec.id))
          .returning();

        await appendAudit(tx, {
          familyId,
          actorMemberId: ctx.member.id,
          actorUid: actor.uid,
          actorName: ctx.member.displayName,
          action: 'Initiated break-glass approval',
          target: `${dec.code} · ${m.code}`,
          detail: bgNote,
          deviceId,
        });

        return { decision: updatedDec, awaitingSecondApprover: true };
      }

      if (body.action === 'CompleteBreakGlass') {
        if (!ctx.isPrincipal) {
          throw Object.assign(new Error('Break-glass requires Principal authority.'), {
            statusCode: 403,
          });
        }
        if (!dec.breakGlassUnlockAt || dec.breakGlassRequestedByMemberId !== ctx.member.id) {
          throw Object.assign(
            new Error('No active break-glass window initiated by this Principal.'),
            { statusCode: 400 }
          );
        }
        if (now < dec.breakGlassUnlockAt) {
          throw Object.assign(
            new Error(
              `24-hour break-glass delay has not elapsed. Unlocks at ${dec.breakGlassUnlockAt.toISOString()}.`
            ),
            { statusCode: 409, code: 'BREAK_GLASS_DELAY_ACTIVE' }
          );
        }

        await tx.insert(approvals).values({
          id: `apr-${randomUUID().slice(0, 8)}`,
          familyId,
          decisionId: dec.id,
          approverMemberId: ctx.member.id,
          approverUserUid: actor.uid,
          action: 'BreakGlass',
          note: body.note || 'Single-Principal break-glass completed after 24-hour delay',
        });

        const [updatedDec] = await tx
          .update(decisions)
          .set({
            status: 'Approved',
            note: `Completed via single-Principal break-glass (24h delay verified)`,
          })
          .where(eq(decisions.id, dec.id))
          .returning();

        const mTasks = await tx.select().from(tasks).where(eq(tasks.matterId, m.id));
        const hasExec = mTasks.some((t) => t.phase === 1);
        await tx
          .update(matters)
          .set({
            decisionStatus: 'Approved',
            status: hasExec ? 'In Execution' : 'Completed',
          })
          .where(eq(matters.id, m.id));

        await appendAudit(tx, {
          familyId,
          actorMemberId: ctx.member.id,
          actorUid: actor.uid,
          actorName: ctx.member.displayName,
          action: 'Executed break-glass approval',
          target: `${dec.code} · ${m.code}`,
          detail: `Break-glass completed after 24-hour delay (requested ${dec.breakGlassRequestedAt?.toISOString() || 'earlier'})`,
          deviceId,
        });

        return { decision: updatedDec, awaitingSecondApprover: false };
      }

      const existingApprovals = await tx
        .select()
        .from(approvals)
        .where(eq(approvals.decisionId, dec.id));

      const validation = validateDecisionAction({
        action: body.action,
        amountUsd: dec.amountUsd,
        principalThreshold: ctx.family.principalThreshold,
        twoPersonApproval: ctx.family.twoPersonApproval,
        actorMemberId: ctx.member.id,
        actorIsPrincipal: ctx.isPrincipal,
        actorHasApproveScope: ctx.scopes.Decisions === 'approve',
        actorHasCountersignScope: ctx.canCountersign,
        requestedByMemberId: dec.requestedByMemberId,
        preparedByMemberId: dec.preparedByMemberId,
        existingApprovals: existingApprovals.map((a) => ({
          approverMemberId: a.approverMemberId,
          action: a.action,
          isPrincipalApprover: activePrincipalMemberIds.has(a.approverMemberId),
        })),
      });

      if (!validation.allowed) {
        throw Object.assign(new Error(validation.reason || 'Approval denied'), {
          statusCode: validation.statusCode,
        });
      }

      await tx.insert(approvals).values({
        id: `apr-${randomUUID().slice(0, 8)}`,
        familyId,
        decisionId: dec.id,
        approverMemberId: ctx.member.id,
        approverUserUid: actor.uid,
        action: body.action,
        note: body.note || null,
      });

      const nextNote = validation.awaitingSecondApprover
        ? `1 of 2 approvals recorded by ${ctx.member.displayName} — awaiting second distinct approver or countersigner`
        : body.action === 'Countersign'
        ? `Countersigned by ${ctx.member.displayName}`
        : body.action === 'Defer'
        ? 'Deferred'
        : body.action === 'RequestInfo'
        ? 'More information requested'
        : body.note || dec.note;

      const [updatedDec] = await tx
        .update(decisions)
        .set({
          status: validation.finalDecisionStatus || dec.status,
          note: nextNote,
        })
        .where(eq(decisions.id, dec.id))
        .returning();

      if (validation.finalDecisionStatus === 'Approved') {
        const mTasks = await tx.select().from(tasks).where(eq(tasks.matterId, m.id));
        const hasExec = mTasks.some((t) => t.phase === 1);
        await tx
          .update(matters)
          .set({
            decisionStatus: 'Approved',
            status: hasExec ? 'In Execution' : 'Completed',
          })
          .where(eq(matters.id, m.id));
      } else if (validation.finalDecisionStatus === 'Rejected') {
        await tx
          .update(matters)
          .set({ decisionStatus: 'Rejected', status: 'On Hold' })
          .where(eq(matters.id, m.id));
      } else if (body.action === 'RequestInfo') {
        await tx.update(matters).set({ status: 'Waiting' }).where(eq(matters.id, m.id));
      }

      await appendAudit(tx, {
        familyId,
        actorMemberId: ctx.member.id,
        actorUid: actor.uid,
        actorName: ctx.member.displayName,
        action: validation.awaitingSecondApprover
          ? 'Recorded first approval'
          : body.action === 'Countersign'
          ? 'Countersigned decision'
          : `${body.action} decision`,
        target: `${dec.code} · ${m.code}`,
        detail: nextNote || dec.title,
        deviceId,
      });

      return {
        decision: updatedDec,
        awaitingSecondApprover: !!validation.awaitingSecondApprover,
      };
    });

    res.json(outcome);
  });

  router.post('/api/families/:familyId/matters/:matterId/verify-close', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    const { familyId, matterId } = req.params;

    const updated = await withActorTx(actor.uid, async (tx) => {
      const ctx = await loadActorMembership(tx, familyId, actor.uid);
      requireScope(ctx.scopes, 'Matters', 'edit');
      const [m] = await tx
        .select()
        .from(matters)
        .where(and(eq(matters.id, matterId), eq(matters.familyId, familyId)));
      if (!m || !canMemberReadMatter(ctx.member.id, ctx.isPrincipal, ctx.scopes, m)) {
        throw Object.assign(new Error('Matter not found'), { statusCode: 404 });
      }
      const mTasks = await tx.select().from(tasks).where(eq(tasks.matterId, m.id));
      const executedBySelf = mTasks.some((t) => t.ownerMemberId === ctx.member.id && t.phase === 1);
      if (ctx.family.twoPersonApproval && executedBySelf) {
        throw Object.assign(
          new Error('Two-person rule: verifier cannot have executed the underlying matter tasks.'),
          { statusCode: 403 }
        );
      }
      const [row] = await tx
        .update(matters)
        .set({ status: 'Closed' })
        .where(eq(matters.id, m.id))
        .returning();

      await appendAudit(tx, {
        familyId,
        actorMemberId: ctx.member.id,
        actorUid: actor.uid,
        actorName: ctx.member.displayName,
        action: 'Verified and closed',
        target: m.code,
        detail: 'All closure checks verified',
        deviceId,
      });
      return row;
    });
    res.json({ matter: updated });
  });

  router.post('/api/families/:familyId/matters/:matterId/reopen', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    const { familyId, matterId } = req.params;
    const body = (req.body || {}) as { reason?: string };
    if (!body.reason?.trim()) {
      res.status(400).json({ error: 'Reason for reopening is mandatory.' });
      return;
    }

    const updated = await withActorTx(actor.uid, async (tx) => {
      const ctx = await loadActorMembership(tx, familyId, actor.uid);
      requireScope(ctx.scopes, 'Matters', 'edit');
      const [m] = await tx
        .select()
        .from(matters)
        .where(and(eq(matters.id, matterId), eq(matters.familyId, familyId)));
      if (!m || !canMemberReadMatter(ctx.member.id, ctx.isPrincipal, ctx.scopes, m)) {
        throw Object.assign(new Error('Matter not found'), { statusCode: 404 });
      }
      const [row] = await tx
        .update(matters)
        .set({ status: 'In Execution' })
        .where(eq(matters.id, m.id))
        .returning();

      await appendAudit(tx, {
        familyId,
        actorMemberId: ctx.member.id,
        actorUid: actor.uid,
        actorName: ctx.member.displayName,
        action: 'Reopened matter',
        target: m.code,
        detail: `Reason: ${body.reason!.trim()}`,
        deviceId,
      });
      return row;
    });
    res.json({ matter: updated });
  });

  router.post('/api/families/:familyId/obligations', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    const { familyId } = req.params;
    const body = (req.body || {}) as {
      title: string;
      dueAt: string;
      recurrence?: string;
      ownerMemberId: string;
      backupMemberId?: string;
    };
    if (!body.title?.trim() || !body.dueAt) {
      res.status(400).json({ error: 'Title and ISO due date are required.' });
      return;
    }
    const dueDate = new Date(body.dueAt);
    if (Number.isNaN(dueDate.getTime())) {
      res.status(400).json({ error: 'Invalid ISO due date.' });
      return;
    }

    const created = await withActorTx(actor.uid, async (tx) => {
      const ctx = await loadActorMembership(tx, familyId, actor.uid);
      requireScope(ctx.scopes, 'Obligations', 'edit');
      const existing = await tx.select().from(obligations).where(eq(obligations.familyId, familyId));
      const obId = `O-${(existing.length + 1).toString().padStart(2, '0')}-${randomUUID().slice(0, 4)}`;
      const [row] = await tx
        .insert(obligations)
        .values({
          id: obId,
          familyId,
          title: body.title.trim(),
          ownerMemberId: body.ownerMemberId || ctx.member.id,
          backupMemberId: body.backupMemberId || null,
          dueAt: dueDate,
          status: 'Pending',
          recurrence: body.recurrence || 'Yearly',
        })
        .returning();

      await appendAudit(tx, {
        familyId,
        actorMemberId: ctx.member.id,
        actorUid: actor.uid,
        actorName: ctx.member.displayName,
        action: 'Registered obligation',
        target: obId,
        detail: `${body.title.trim()} · Due ${dueDate.toISOString()}`,
        deviceId,
      });
      return row;
    });
    res.status(201).json({ obligation: created });
  });

  router.post('/api/families/:familyId/obligations/:obligationId/fulfil', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    const { familyId, obligationId } = req.params;
    const body = (req.body || {}) as { evidenceNote?: string };

    const updated = await withActorTx(actor.uid, async (tx) => {
      const ctx = await loadActorMembership(tx, familyId, actor.uid);
      requireScope(ctx.scopes, 'Obligations', 'edit');
      const [ob] = await tx
        .select()
        .from(obligations)
        .where(and(eq(obligations.id, obligationId), eq(obligations.familyId, familyId)));
      if (!ob) {
        throw Object.assign(new Error('Obligation not found'), { statusCode: 404 });
      }
      const [row] = await tx
        .update(obligations)
        .set({
          status: 'Fulfilled',
          acknowledgedAt: ob.acknowledgedAt || new Date(),
          evidenceNote: body.evidenceNote || 'Fulfilment verified and archived.',
        })
        .where(eq(obligations.id, obligationId))
        .returning();

      await appendAudit(tx, {
        familyId,
        actorMemberId: ctx.member.id,
        actorUid: actor.uid,
        actorName: ctx.member.displayName,
        action: 'Verified fulfilment',
        target: obligationId,
        detail: ob.title,
        deviceId,
      });
      return row;
    });
    res.json({ obligation: updated });
  });

  router.post('/api/families/:familyId/obligations/:obligationId/acknowledge', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    const { familyId, obligationId } = req.params;

    const updated = await withActorTx(actor.uid, async (tx) => {
      const ctx = await loadActorMembership(tx, familyId, actor.uid);
      requireScope(ctx.scopes, 'Obligations', 'view');
      const [ob] = await tx
        .select()
        .from(obligations)
        .where(and(eq(obligations.id, obligationId), eq(obligations.familyId, familyId)));
      if (!ob) {
        throw Object.assign(new Error('Obligation not found'), { statusCode: 404 });
      }
      const [row] = await tx
        .update(obligations)
        .set({ acknowledgedAt: new Date() })
        .where(eq(obligations.id, obligationId))
        .returning();

      await appendAudit(tx, {
        familyId,
        actorMemberId: ctx.member.id,
        actorUid: actor.uid,
        actorName: ctx.member.displayName,
        action: 'Acknowledged reminder',
        target: obligationId,
        detail: ob.title,
        deviceId,
      });
      return row;
    });
    res.json({ obligation: updated });
  });

  router.post('/api/families/:familyId/documents', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    const { familyId } = req.params;
    const body = (req.body || {}) as {
      name: string;
      mimeType: string;
      contentBase64: string;
      matterId?: string | null;
      classification?: string;
      sealed?: boolean;
      sealedIv?: string | null;
      sealedSalt?: string | null;
      aiReadable?: boolean;
      expiresAt?: string | null;
      extractedText?: string;
      pageCount?: number;
      parentDocId?: string | null;
    };

    if (!body.name?.trim() || !body.contentBase64) {
      res.status(400).json({ error: 'Document name and base64 content are required.' });
      return;
    }

    const byteSize = Buffer.byteLength(body.contentBase64, 'base64');
    if (byteSize > 8 * 1024 * 1024) {
      res.status(413).json({ error: 'Uploaded file exceeds 8 MB vault limit.' });
      return;
    }

    const created = await withActorTx(actor.uid, async (tx) => {
      const ctx = await loadActorMembership(tx, familyId, actor.uid);
      if (!ctx.isPrincipal && ACCESS_RANK[ctx.scopes.Documents] < ACCESS_RANK.edit) {
        throw Object.assign(new Error('Forbidden: requires Documents edit scope'), {
          statusCode: 403,
        });
      }

      if (body.matterId) {
        const [m] = await tx
          .select()
          .from(matters)
          .where(and(eq(matters.id, body.matterId), eq(matters.familyId, familyId)));
        if (!m || !canMemberReadMatter(ctx.member.id, ctx.isPrincipal, ctx.scopes, m)) {
          throw Object.assign(new Error('Forbidden: not cleared on linked matter'), {
            statusCode: 403,
          });
        }
      }

      const safeName = sanitizeFilename(body.name.trim());
      const existingSame = await tx
        .select()
        .from(documents)
        .where(and(eq(documents.familyId, familyId), eq(documents.name, safeName)));
      const nextVersion =
        existingSame.reduce((max, d) => Math.max(max, d.version), 0) + 1;
      const docId = `doc-${familyId.slice(-4)}-${randomUUID().slice(0, 8)}`;
      const storagePath = `vault://${familyId}/${docId}-v${nextVersion}/${safeName}`;
      const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;

      const [saved] = await tx
        .insert(documents)
        .values({
          id: docId,
          familyId,
          matterId: body.matterId || null,
          name: safeName,
          mimeType: body.mimeType || 'application/octet-stream',
          sizeBytes: byteSize,
          storagePath,
          classification: body.classification || ctx.family.defaultClassification,
          sealed: !!body.sealed,
          aiReadable: body.sealed ? false : body.aiReadable !== false,
          version: nextVersion,
          parentDocId: body.parentDocId || existingSame[0]?.id || null,
          expiresAt: expiresAt && !Number.isNaN(expiresAt.getTime()) ? expiresAt : null,
          extractedText: body.sealed ? '' : (body.extractedText || '').slice(0, 60000),
          pageCount: Math.max(1, Number(body.pageCount) || 1),
          contentBase64: body.contentBase64,
          sealedIv: body.sealedIv || null,
          sealedSalt: body.sealedSalt || null,
          uploadedByMemberId: ctx.member.id,
        })
        .returning();

      await appendAudit(tx, {
        familyId,
        actorMemberId: ctx.member.id,
        actorUid: actor.uid,
        actorName: ctx.member.displayName,
        action: saved.sealed ? 'Sealed document' : 'Uploaded document',
        target: `${safeName} v${nextVersion}`,
        detail: `Classification: ${saved.classification} · Path: ${storagePath}`,
        deviceId,
      });

      return saved;
    });

    res.status(201).json({
      document: {
        ...created,
        contentBase64: undefined,
      },
    });
  });

  router.get('/api/families/:familyId/documents/:docId/content', async (req, res) => {
    const { actor } = await authenticate(req.rawReq);
    const { familyId, docId } = req.params;

    const doc = await withActorTx(actor.uid, async (tx) => {
      const ctx = await loadActorMembership(tx, familyId, actor.uid);
      const rawMatters = await tx.select().from(matters).where(eq(matters.familyId, familyId));
      const visibleMatterIds = new Set(
        rawMatters
          .filter((m) => canMemberReadMatter(ctx.member.id, ctx.isPrincipal, ctx.scopes, m))
          .map((m) => m.id)
      );

      const [found] = await tx
        .select()
        .from(documents)
        .where(and(eq(documents.id, docId), eq(documents.familyId, familyId)));

      if (
        !found ||
        !canMemberReadDocument(ctx.isPrincipal, ctx.scopes, found, visibleMatterIds)
      ) {
        throw Object.assign(new Error('Document not found or access denied'), { statusCode: 403 });
      }
      return found;
    });

    res.json({ document: doc });
  });

  router.patch('/api/families/:familyId/documents/:docId', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    const { familyId, docId } = req.params;
    const body = (req.body || {}) as {
      aiReadable?: boolean;
      classification?: string;
      expiresAt?: string | null;
    };

    const updated = await withActorTx(actor.uid, async (tx) => {
      const ctx = await loadActorMembership(tx, familyId, actor.uid);
      requireScope(ctx.scopes, 'Documents', 'edit');
      const [found] = await tx
        .select()
        .from(documents)
        .where(and(eq(documents.id, docId), eq(documents.familyId, familyId)));
      if (!found) {
        throw Object.assign(new Error('Document not found'), { statusCode: 404 });
      }
      const nextExpires =
        body.expiresAt === null
          ? null
          : body.expiresAt
          ? new Date(body.expiresAt)
          : found.expiresAt;

      const [row] = await tx
        .update(documents)
        .set({
          aiReadable: found.sealed ? false : body.aiReadable ?? found.aiReadable,
          classification: body.classification || found.classification,
          expiresAt: nextExpires,
        })
        .where(eq(documents.id, docId))
        .returning();

      await appendAudit(tx, {
        familyId,
        actorMemberId: ctx.member.id,
        actorUid: actor.uid,
        actorName: ctx.member.displayName,
        action: 'Updated document policy',
        target: `${found.name} v${found.version}`,
        detail: `AI readable: ${row.aiReadable} · Classification: ${row.classification}`,
        deviceId,
      });
      return row;
    });

    res.json({ document: { ...updated, contentBase64: undefined } });
  });

  router.post('/api/families/:familyId/messages', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    const { familyId } = req.params;
    const body = (req.body || {}) as {
      toMemberId: string;
      matterId?: string | null;
      subject: string;
      body: string;
    };

    const created = await withActorTx(actor.uid, async (tx) => {
      const ctx = await loadActorMembership(tx, familyId, actor.uid);
      requireScope(ctx.scopes, 'Inbox', 'edit');
      if (!body.toMemberId || !body.subject?.trim() || !body.body?.trim()) {
        throw Object.assign(new Error('Recipient, subject, and message body are required.'), {
          statusCode: 400,
        });
      }
      if (body.toMemberId === ctx.member.id) {
        throw Object.assign(new Error('You cannot message yourself.'), { statusCode: 400 });
      }
      const [recipient] = await tx
        .select()
        .from(members)
        .where(and(eq(members.id, body.toMemberId), eq(members.familyId, familyId)));
      if (!recipient) {
        throw Object.assign(new Error('Recipient not found in workspace.'), { statusCode: 404 });
      }
      if (body.matterId) {
        const [m] = await tx
          .select()
          .from(matters)
          .where(and(eq(matters.id, body.matterId), eq(matters.familyId, familyId)));
        if (!m) {
          throw Object.assign(new Error('Matter not found'), { statusCode: 404 });
        }
        if (!ctx.isPrincipal && !m.participantMemberIds.includes(ctx.member.id)) {
          throw Object.assign(new Error(`You are not cleared on ${m.code}.`), { statusCode: 403 });
        }
        if (!m.participantMemberIds.includes(recipient.id)) {
          throw Object.assign(
            new Error(`${recipient.displayName} is not cleared on ${m.code} and cannot receive messages about it.`),
            { statusCode: 403 }
          );
        }
      }

      const [saved] = await tx
        .insert(messages)
        .values({
          id: `msg-${randomUUID().slice(0, 8)}`,
          familyId,
          fromMemberId: ctx.member.id,
          toMemberId: recipient.id,
          matterId: body.matterId || null,
          subject: body.subject.trim(),
          body: body.body.trim(),
        })
        .returning();

      await appendAudit(tx, {
        familyId,
        actorMemberId: ctx.member.id,
        actorUid: actor.uid,
        actorName: ctx.member.displayName,
        action: 'Sent message',
        target: body.matterId ? 'Matter thread' : 'Direct',
        detail: `To ${recipient.displayName}`,
        deviceId,
      });
      return saved;
    });
    res.status(201).json({ message: created });
  });

  router.post('/api/families/:familyId/messages/:messageId/acknowledge', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    const { familyId, messageId } = req.params;

    const updated = await withActorTx(actor.uid, async (tx) => {
      const ctx = await loadActorMembership(tx, familyId, actor.uid);
      const [msg] = await tx
        .select()
        .from(messages)
        .where(and(eq(messages.id, messageId), eq(messages.familyId, familyId)));
      if (!msg || msg.toMemberId !== ctx.member.id) {
        throw Object.assign(new Error('Message not found for current member'), { statusCode: 404 });
      }
      const [row] = await tx
        .update(messages)
        .set({ acknowledgedAt: new Date() })
        .where(eq(messages.id, messageId))
        .returning();
      await appendAudit(tx, {
        familyId,
        actorMemberId: ctx.member.id,
        actorUid: actor.uid,
        actorName: ctx.member.displayName,
        action: 'Acknowledged message',
        target: msg.matterId || 'Direct',
        detail: msg.subject,
        deviceId,
      });
      return row;
    });
    res.json({ message: updated });
  });

  router.patch('/api/families/:familyId/rules', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    const { familyId } = req.params;
    const body = (req.body || {}) as {
      principalThreshold?: string;
      twoPersonApproval?: boolean;
      defaultClassification?: string;
      aiEnabled?: boolean;
    };

    const updated = await withActorTx(actor.uid, async (tx) => {
      const ctx = await loadActorMembership(tx, familyId, actor.uid);
      if (!ctx.isPrincipal && ACCESS_RANK[ctx.scopes.Logic] < ACCESS_RANK.edit && ACCESS_RANK[ctx.scopes.Settings] < ACCESS_RANK.edit) {
        throw Object.assign(new Error('Forbidden: requires Logic or Settings edit scope'), {
          statusCode: 403,
        });
      }
      const [row] = await tx
        .update(families)
        .set({
          principalThreshold: body.principalThreshold ?? ctx.family.principalThreshold,
          twoPersonApproval: body.twoPersonApproval ?? ctx.family.twoPersonApproval,
          defaultClassification: body.defaultClassification ?? ctx.family.defaultClassification,
          aiEnabled: body.aiEnabled ?? ctx.family.aiEnabled,
        })
        .where(eq(families.id, familyId))
        .returning();

      await appendAudit(tx, {
        familyId,
        actorMemberId: ctx.member.id,
        actorUid: actor.uid,
        actorName: ctx.member.displayName,
        action: 'Updated house rules',
        target: row.name,
        detail: `Threshold: ${row.principalThreshold} · Two-person: ${row.twoPersonApproval ? 'on' : 'off'} · AI: ${row.aiEnabled ? 'on' : 'off'}`,
        deviceId,
      });
      return row;
    });
    res.json({ family: updated });
  });

  router.patch('/api/families/:familyId/circles/:circleId', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    const { familyId, circleId } = req.params;
    const body = (req.body || {}) as { aiEnabled?: boolean; scopes?: CircleScopes };

    const updated = await withActorTx(actor.uid, async (tx) => {
      const ctx = await loadActorMembership(tx, familyId, actor.uid);
      if (!ctx.isPrincipal && ACCESS_RANK[ctx.scopes.Settings] < ACCESS_RANK.edit && ACCESS_RANK[ctx.scopes.Logic] < ACCESS_RANK.edit) {
        throw Object.assign(new Error('Forbidden: requires Settings or Logic edit scope'), {
          statusCode: 403,
        });
      }
      const [cir] = await tx
        .select()
        .from(circles)
        .where(and(eq(circles.id, circleId), eq(circles.familyId, familyId)));
      if (!cir) {
        throw Object.assign(new Error('Circle not found'), { statusCode: 404 });
      }
      const [row] = await tx
        .update(circles)
        .set({
          aiEnabled: body.aiEnabled ?? cir.aiEnabled,
          scopes: body.scopes ?? cir.scopes,
        })
        .where(eq(circles.id, circleId))
        .returning();

      await appendAudit(tx, {
        familyId,
        actorMemberId: ctx.member.id,
        actorUid: actor.uid,
        actorName: ctx.member.displayName,
        action: 'Updated circle policy',
        target: cir.name,
        detail: `AI access: ${row.aiEnabled ? 'enabled' : 'disabled'}`,
        deviceId,
      });
      return row;
    });
    res.json({ circle: updated });
  });

  router.post('/api/families/:familyId/invitations', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    enforceRateLimit(req.rawReq, 'invite', actor.uid, inviteLimit);
    const { familyId } = req.params;
    const body = (req.body || {}) as {
      displayName: string;
      email: string;
      roleLabel: string;
      circleId: string;
    };
    if (!body.displayName?.trim() || !body.email?.trim() || !body.circleId) {
      res.status(400).json({ error: 'Name, email, and circle are required.' });
      return;
    }

    const result = await withActorTx(actor.uid, async (tx) => {
      const ctx = await loadActorMembership(tx, familyId, actor.uid);
      requireScope(ctx.scopes, 'People', 'edit');
      const [cir] = await tx
        .select()
        .from(circles)
        .where(and(eq(circles.id, body.circleId), eq(circles.familyId, familyId)));
      if (!cir) {
        throw Object.assign(new Error('Circle not found'), { statusCode: 404 });
      }
      const now = getNow();
      const memberId = `mem-${familyId.slice(-4)}-${randomUUID().slice(0, 6)}`;
      const { rawToken, tokenHash } = generateInviteToken();
      const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

      await tx.insert(members).values({
        id: memberId,
        familyId,
        userUid: null,
        email: body.email.trim().toLowerCase(),
        displayName: body.displayName.trim(),
        relationshipLabel: body.roleLabel?.trim() || cir.name,
        roleLabel: body.roleLabel?.trim() || cir.name,
        status: 'invited',
        visibilityNote: `Invited to ${cir.name} circle`,
      });
      await tx.insert(circleMembers).values({
        id: `cm-${randomUUID().slice(0, 8)}`,
        familyId,
        memberId,
        circleId: cir.id,
        startAt: now,
        endAt: null,
      });
      const [inv] = await tx
        .insert(invitations)
        .values({
          id: `inv-${randomUUID().slice(0, 8)}`,
          familyId,
          memberId,
          circleId: cir.id,
          email: body.email.trim().toLowerCase(),
          displayName: body.displayName.trim(),
          roleLabel: body.roleLabel?.trim() || cir.name,
          tokenHash,
          expiresAt,
          createdByUid: actor.uid,
        })
        .returning();

      await appendAudit(tx, {
        familyId,
        actorMemberId: ctx.member.id,
        actorUid: actor.uid,
        actorName: ctx.member.displayName,
        action: 'Issued invitation',
        target: body.displayName.trim(),
        detail: `${cir.name} circle · expires ${expiresAt.toISOString()}`,
        deviceId,
      });

      return {
        invitation: {
          id: inv.id,
          email: inv.email,
          displayName: inv.displayName,
          roleLabel: inv.roleLabel,
          expiresAt: inv.expiresAt.toISOString(),
        },
        inviteUrl: `/invite?token=${encodeURIComponent(rawToken)}`,
      };
    });
    res.status(201).json(result);
  });

  router.post('/api/families/:familyId/assets', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    const { familyId } = req.params;
    const body = (req.body || {}) as {
      name: string;
      category: string;
      entity: string;
      city: string;
      country: string;
      address: string;
      lat: number;
      lng: number;
      estimatedValue: string;
      status: string;
      custodianNote: string;
      matterId?: string | null;
    };

    const created = await withActorTx(actor.uid, async (tx) => {
      const ctx = await loadActorMembership(tx, familyId, actor.uid);
      requireScope(ctx.scopes, 'Maps', 'edit');
      const assetId = `A-${randomUUID().slice(0, 6).toUpperCase()}`;
      const [row] = await tx
        .insert(assets)
        .values({
          id: assetId,
          familyId,
          name: body.name,
          category: body.category,
          entity: body.entity,
          city: body.city,
          country: body.country,
          address: body.address,
          lat: Number(body.lat),
          lng: Number(body.lng),
          estimatedValue: body.estimatedValue,
          status: body.status,
          custodianNote: body.custodianNote,
          matterId: body.matterId || null,
        })
        .returning();

      await appendAudit(tx, {
        familyId,
        actorMemberId: ctx.member.id,
        actorUid: actor.uid,
        actorName: ctx.member.displayName,
        action: 'Mapped family asset',
        target: assetId,
        detail: `${body.name} (${body.city}, ${body.country})`,
        deviceId,
      });
      return row;
    });
    res.status(201).json({ asset: created });
  });

  router.post('/api/families/:familyId/governance/:itemId/respond', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    const { familyId, itemId } = req.params;
    const body = (req.body || {}) as { mode: 'attend' | 'review' };

    const updated = await withActorTx(actor.uid, async (tx) => {
      const ctx = await loadActorMembership(tx, familyId, actor.uid);
      requireScope(ctx.scopes, 'Family', 'edit');
      const [item] = await tx
        .select()
        .from(governanceItems)
        .where(and(eq(governanceItems.id, itemId), eq(governanceItems.familyId, familyId)));
      if (!item) {
        throw Object.assign(new Error('Governance item not found'), { statusCode: 404 });
      }
      const nextAttending =
        body.mode === 'attend'
          ? Array.from(new Set([...item.attendingMemberIds, ctx.member.id]))
          : item.attendingMemberIds;
      const nextReviewed =
        body.mode === 'review'
          ? Array.from(new Set([...item.reviewedMemberIds, ctx.member.id]))
          : item.reviewedMemberIds;

      const [row] = await tx
        .update(governanceItems)
        .set({ attendingMemberIds: nextAttending, reviewedMemberIds: nextReviewed })
        .where(eq(governanceItems.id, itemId))
        .returning();

      await appendAudit(tx, {
        familyId,
        actorMemberId: ctx.member.id,
        actorUid: actor.uid,
        actorName: ctx.member.displayName,
        action: body.mode === 'attend' ? 'Confirmed attendance' : 'Reviewed charter draft',
        target: item.title,
        detail: `${ctx.member.displayName} responded`,
        deviceId,
      });
      return row;
    });
    res.json({ governanceItem: updated });
  });

  router.post('/api/families/:familyId/ask', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    enforceRateLimit(req.rawReq, 'ask', actor.uid, askLimit);
    const { familyId } = req.params;
    const body = (req.body || {}) as { query?: string };
    const query = (body.query || '').trim();
    if (!query) {
      res.status(400).json({ error: 'Query is required.' });
      return;
    }

    const answerPayload = await withActorTx(actor.uid, async (tx) => {
      const ctx = await loadActorMembership(tx, familyId, actor.uid);
      requireScope(ctx.scopes, 'Ask', 'view');

      if (!ctx.family.aiEnabled || !ctx.aiCircleEnabled) {
        await appendAudit(tx, {
          familyId,
          actorMemberId: ctx.member.id,
          actorUid: actor.uid,
          actorName: ctx.member.displayName,
          action: 'Ask blocked by AI switch',
          target: 'Ask',
          detail: !ctx.family.aiEnabled ? 'Global workspace AI off' : 'Circle AI disabled',
          deviceId,
        });
        return {
          text: !ctx.family.aiEnabled
            ? 'Ask is turned off for this family workspace (global AI switch off in Settings).'
            : 'Ask is turned off for your active circle in Settings.',
          sources: ['AI policy switch'],
          readCount: 0,
          policyNote: 'AI is disabled by workspace policy.',
        };
      }

      const allMembers = await tx.select().from(members).where(eq(members.familyId, familyId));
      const memberMap = new Map(allMembers.map((m) => [m.id, m.displayName]));

      if (isActionCommandQuery(query)) {
        await appendAudit(tx, {
          familyId,
          actorMemberId: ctx.member.id,
          actorUid: actor.uid,
          actorName: ctx.member.displayName,
          action: 'Ask refused action command',
          target: 'Ask',
          detail: query.slice(0, 120),
          deviceId,
        });
        return {
          text: 'I cannot do that. Approving, signing, paying, and closing require a named person with authority. I can prepare a read-only summary instead.',
          sources: ['AI governance', 'Decisions stay human'],
          readCount: 0,
          policyNote: 'AI assists. People decide.',
        };
      }

      const rawMatters = await tx.select().from(matters).where(eq(matters.familyId, familyId));
      const visibleMatters = rawMatters.filter((m) =>
        canMemberReadMatter(ctx.member.id, ctx.isPrincipal, ctx.scopes, m)
      );
      const visibleMatterIds = new Set(visibleMatters.map((m) => m.id));

      const rawDecisions =
        ctx.scopes.Decisions !== 'none' || ctx.isPrincipal
          ? await tx.select().from(decisions).where(eq(decisions.familyId, familyId))
          : [];
      const visibleDecisions = rawDecisions.filter((d) => visibleMatterIds.has(d.matterId));

      const rawObligations =
        ctx.scopes.Obligations !== 'none' || ctx.isPrincipal
          ? await tx.select().from(obligations).where(eq(obligations.familyId, familyId))
          : [];

      const rawDocs = await tx.select().from(documents).where(eq(documents.familyId, familyId));
      const now = new Date();
      const readableDocs = rawDocs.filter(
        (d) =>
          d.aiReadable &&
          !d.sealed &&
          (!d.expiresAt || d.expiresAt > now) &&
          canMemberReadDocument(ctx.isPrincipal, ctx.scopes, d, visibleMatterIds)
      );

      const items: AskContextItem[] = [
        ...visibleMatters.map((m) => ({
          ref: m.code,
          kind: 'Matter' as const,
          title: m.title,
          content: `Status: ${m.status}. Priority: ${m.priority}. Entity: ${m.entity}. Amount USD: $${m.amountUsd.toLocaleString()}. Owner: ${
            m.ownerMemberId ? memberMap.get(m.ownerMemberId) || 'Assigned' : 'Unassigned'
          }. Due: ${m.dueAt ? m.dueAt.toISOString() : 'None'}.`,
        })),
        ...visibleDecisions.map((d) => ({
          ref: d.code,
          kind: 'Decision' as const,
          title: d.title,
          content: `Status: ${d.status}. Matter: ${d.matterId}. Amount USD: $${d.amountUsd.toLocaleString()}. Rationale: ${d.rationale}. Risk note: ${d.riskNote}.`,
        })),
        ...rawObligations.map((ob) => {
          const timing = evaluateObligationTiming(ob.dueAt, ob.status, ob.acknowledgedAt, now);
          return {
            ref: ob.id,
            kind: 'Obligation' as const,
            title: ob.title,
            content: `Computed status: ${timing.computedStatus}. Due: ${
              ob.dueAt ? ob.dueAt.toISOString() : 'None'
            }. Owner: ${memberMap.get(ob.ownerMemberId) || 'Owner'}. Recurrence: ${ob.recurrence}. ${
              ob.evidenceNote || ''
            }`,
          };
        }),
        ...readableDocs.map((d) => ({
          ref: `${d.name} (v${d.version})`,
          kind: 'Document' as const,
          title: d.name,
          pageCount: d.pageCount,
          content:
            d.extractedText ||
            `Uploaded ${d.mimeType} (${d.sizeBytes} bytes) on ${d.createdAt.toISOString()}.`,
        })),
      ];

      const principalMember = allMembers.find((m) => m.roleLabel === 'Principal');
      const aiResult = await askGemini(
        query,
        items,
        principalMember?.displayName || 'the Principal'
      );

      await appendAudit(tx, {
        familyId,
        actorMemberId: ctx.member.id,
        actorUid: actor.uid,
        actorName: ctx.member.displayName,
        action: 'Queried Ask AI',
        target: `Read: ${aiResult.readCount} items`,
        detail: `${query.slice(0, 100)}${aiResult.sources.length ? ` · Sources: ${aiResult.sources.join(', ')}` : ''}`,
        deviceId,
      });

      return aiResult;
    });

    res.json(answerPayload);
  });

  router.get('/api/families/:familyId/export', async (req, res) => {
    const { actor, deviceId } = await authenticate(req.rawReq);
    const { familyId } = req.params;

    const bundle = await withActorTx(actor.uid, async (tx) => {
      const ctx = await loadActorMembership(tx, familyId, actor.uid);
      if (!ctx.isPrincipal && ACCESS_RANK[ctx.scopes.Settings] < ACCESS_RANK.edit) {
        throw Object.assign(new Error('Forbidden: requires Principal or Settings edit access'), {
          statusCode: 403,
        });
      }
      const allMatters = await tx.select().from(matters).where(eq(matters.familyId, familyId));
      const allDocs = await tx.select().from(documents).where(eq(documents.familyId, familyId));
      const allLedger = await tx
        .select()
        .from(auditLog)
        .where(eq(auditLog.familyId, familyId))
        .orderBy(asc(auditLog.seq));

      await appendAudit(tx, {
        familyId,
        actorMemberId: ctx.member.id,
        actorUid: actor.uid,
        actorName: ctx.member.displayName,
        action: 'Exported workspace archive',
        target: ctx.family.name,
        detail: `Exported JSON + ${allDocs.length} vault files`,
        deviceId,
      });

      return {
        exportedAt: new Date().toISOString(),
        family: ctx.family,
        circles: ctx.allCircles,
        members: await tx.select().from(members).where(eq(members.familyId, familyId)),
        circleMembers: await tx
          .select()
          .from(circleMembers)
          .where(eq(circleMembers.familyId, familyId)),
        matters: allMatters,
        tasks: await tx.select().from(tasks).where(eq(tasks.familyId, familyId)),
        decisions: await tx.select().from(decisions).where(eq(decisions.familyId, familyId)),
        approvals: await tx.select().from(approvals).where(eq(approvals.familyId, familyId)),
        obligations: await tx.select().from(obligations).where(eq(obligations.familyId, familyId)),
        documents: allDocs,
        messages: await tx.select().from(messages).where(eq(messages.familyId, familyId)),
        assets: await tx.select().from(assets).where(eq(assets.familyId, familyId)),
        governanceItems: await tx
          .select()
          .from(governanceItems)
          .where(eq(governanceItems.familyId, familyId)),
        auditLog: allLedger,
      };
    });

    res.setHeader(
      'Content-Disposition',
      `attachment; filename="familyos-${familyId}-export.json"`
    );
    res.json(bundle);
  });

  return async (rawReq: IncomingMessage, rawRes: ServerResponse): Promise<boolean> => {
    const reqUrl = new URL(rawReq.url || '/', 'http://localhost:3000');
    if (!reqUrl.pathname.startsWith('/api/')) return false;

    const res = wrapResponse(rawRes, rawReq);
    const matched = router.match(rawReq.method || 'GET', reqUrl.pathname);
    if (!matched) {
      res.status(404).json({ error: 'API route not found' });
      return true;
    }

    try {
      const body = await readJsonBody(rawReq);
      await matched.handler(
        {
          method: rawReq.method || 'GET',
          url: rawReq.url || '/',
          pathname: reqUrl.pathname,
          query: reqUrl.searchParams,
          params: matched.params,
          headers: rawReq.headers,
          body,
          rawReq,
        },
        res
      );
    } catch (err: unknown) {
      const e = err as {
        statusCode?: number;
        code?: string;
        message?: string;
        retryAfterSeconds?: number;
      };
      const code = e.statusCode || 500;
      if (e.retryAfterSeconds) {
        res.setHeader('Retry-After', String(e.retryAfterSeconds));
      }
      if (code >= 500) {
        console.error('API error:', err);
      }
      res.status(code).json({
        error: e.message || 'Internal server error',
        code: e.code,
      });
    }
    return true;
  };
}
