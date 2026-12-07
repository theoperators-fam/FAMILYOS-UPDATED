import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { randomUUID } from 'node:crypto';
import { asc, eq, sql } from 'drizzle-orm';
import { db, pool } from '../src/db/index.ts';
import { applyDatabasePolicies } from '../src/db/enforcePolicies.ts';
import { auditLog } from '../src/db/schema.ts';
import { createApiHandler, type DecodedActor } from '../src/server/app.ts';
import { evaluateObligationTiming, verifyAuditChain } from '../src/server/domain.ts';

const suffix = randomUUID().slice(0, 8);
const TOKENS: Record<string, DecodedActor> = {
  'tok-p1': {
    uid: `test-p1-${suffix}`,
    email: `p1-${suffix}@familyos.test`,
    name: 'Principal One',
    emailVerified: true,
  },
  'tok-p2': {
    uid: `test-p2-${suffix}`,
    email: `p2-${suffix}@familyos.test`,
    name: 'Principal Two',
    emailVerified: true,
  },
  'tok-mgr': {
    uid: `test-mgr-${suffix}`,
    email: `mgr-${suffix}@familyos.test`,
    name: 'Office Manager',
    emailVerified: true,
  },
  'tok-law': {
    uid: `test-law-${suffix}`,
    email: `law-${suffix}@familyos.test`,
    name: 'Outside Counsel',
    emailVerified: true,
  },
  'tok-ctr': {
    uid: `test-ctr-${suffix}`,
    email: `ctr-${suffix}@familyos.test`,
    name: 'Board Countersigner',
    emailVerified: true,
  },
  'tok-outsider': {
    uid: `test-out-${suffix}`,
    email: `out-${suffix}@familyos.test`,
    name: 'Outsider Principal',
    emailVerified: true,
  },
  'tok-unverified': {
    uid: `test-unv-${suffix}`,
    email: `unv-${suffix}@familyos.test`,
    name: 'Unverified User',
    emailVerified: false,
  },
  'tok-sp': {
    uid: `test-sp-${suffix}`,
    email: `sp-${suffix}@familyos.test`,
    name: 'Solo Principal',
    emailVerified: true,
  },
  'tok-sm': {
    uid: `test-sm-${suffix}`,
    email: `sm-${suffix}@familyos.test`,
    name: 'Solo Manager',
    emailVerified: true,
  },
};

let currentNow = new Date(Date.now() - 48 * 60 * 60 * 1000);
let server: http.Server;
let baseUrl = '';
let familyId = '';
let otherFamilyId = '';
let managerInviteToken = '';
let lawyerInviteToken = '';
let principal2InviteToken = '';
let countersignerInviteToken = '';
let restrictedMatterId = '';
let restrictedDocId = '';
let sensitiveDocId = '';
let largeDecisionId = '';
let smallDecisionId = '';
let p1MemberId = '';
let mgrMemberId = '';
let lawMemberId = '';

async function apiCall(
  token: string | null,
  method: string,
  path: string,
  body?: unknown,
  deviceId = `test-device-${suffix}`,
  customBaseUrl = baseUrl
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-device-session-id': deviceId,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${customBaseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, headers: res.headers, data };
}

describe('FAMILYOS PostgreSQL RLS, Authority Thresholds, Append-Only Audit & Hardening', () => {
  before(async () => {
    if (process.env.SQL_ADMIN_USER) {
      await applyDatabasePolicies();
    }

    const apiHandler = createApiHandler({
      database: db,
      now: () => new Date(currentNow.getTime()),
      verifyIdToken: async (tok) => {
        const actor = TOKENS[tok];
        if (!actor) throw new Error('Invalid test token');
        return actor;
      },
      rateLimits: {
        pinPerMinute: 100,
        askPerMinute: 100,
        invitePerMinute: 100,
      },
    });

    server = http.createServer(async (req, res) => {
      const handled = await apiHandler(req, res);
      if (!handled) {
        res.writeHead(404).end();
      }
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr !== 'string') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });

    const created = await apiCall('tok-p1', 'POST', '/api/families', {
      name: `Test Dynasty ${suffix}`,
      structure: 'Single-family office',
      region: 'Germany',
      adminName: 'Principal One',
      adminEmail: TOKENS['tok-p1'].email,
      backupName: 'Office Manager',
      backupEmail: TOKENS['tok-mgr'].email,
      familyMembers: [{ name: 'Minor Relative', relationship: 'Child' }],
      teamInvites: [
        { name: 'Outside Counsel', email: TOKENS['tok-law'].email, role: 'Lawyer' },
      ],
      primaryWorkflow: 'Approvals and decisions',
      principalThreshold: '$250,000',
      defaultClassification: 'Confidential',
      twoPersonApproval: true,
    });
    assert.equal(created.status, 201, `Create family failed: ${JSON.stringify(created.data)}`);
    familyId = String(created.data.familyId);

    const genInvites = (created.data.generatedInvites || []) as {
      email: string;
      inviteUrl: string;
    }[];
    const mgrUrl = genInvites.find((i) => i.email === TOKENS['tok-mgr'].email)?.inviteUrl || '';
    const lawUrl = genInvites.find((i) => i.email === TOKENS['tok-law'].email)?.inviteUrl || '';
    managerInviteToken = decodeURIComponent(mgrUrl.split('token=')[1] || '');
    lawyerInviteToken = decodeURIComponent(lawUrl.split('token=')[1] || '');
    assert.ok(managerInviteToken, 'Manager invite token should be generated');
    assert.ok(lawyerInviteToken, 'Lawyer invite token should be generated');

    const wsRes = await apiCall('tok-p1', 'GET', `/api/families/${familyId}/workspace`);
    const circles = wsRes.data.circles as { id: string; name: string; isPrincipal: boolean }[];
    const principalCircle = circles.find((c) => c.isPrincipal);
    const countersignerCircle = circles.find((c) => c.name === 'Countersigner');
    assert.ok(principalCircle, 'Principal circle must exist');
    assert.ok(countersignerCircle, 'Countersigner circle must exist');

    const p2Inv = await apiCall('tok-p1', 'POST', `/api/families/${familyId}/invitations`, {
      displayName: 'Principal Two',
      email: TOKENS['tok-p2'].email,
      roleLabel: 'Principal',
      circleId: principalCircle.id,
    });
    assert.equal(p2Inv.status, 201);
    principal2InviteToken = decodeURIComponent(
      String(p2Inv.data.inviteUrl || '').split('token=')[1] || ''
    );

    const ctrInv = await apiCall('tok-p1', 'POST', `/api/families/${familyId}/invitations`, {
      displayName: 'Board Countersigner',
      email: TOKENS['tok-ctr'].email,
      roleLabel: 'Countersigner',
      circleId: countersignerCircle.id,
    });
    assert.equal(ctrInv.status, 201);
    countersignerInviteToken = decodeURIComponent(
      String(ctrInv.data.inviteUrl || '').split('token=')[1] || ''
    );
    assert.ok(principal2InviteToken && countersignerInviteToken);

    // Create a second independent family for cross-family RLS isolation checks
    const otherCreated = await apiCall('tok-outsider', 'POST', '/api/families', {
      name: `Outsider Dynasty ${suffix}`,
      structure: 'Single-family office',
      region: 'United States',
      adminName: 'Outsider Principal',
      adminEmail: TOKENS['tok-outsider'].email,
      familyMembers: [],
      teamInvites: [],
      primaryWorkflow: 'Approvals and decisions',
      principalThreshold: '$250,000',
      defaultClassification: 'Confidential',
      twoPersonApproval: false,
    });
    assert.equal(otherCreated.status, 201);
    otherFamilyId = String(otherCreated.data.familyId);
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.end();
  });

  it('(a) invited members preview and accept single-use links from distinct devices', async () => {
    const preview = await apiCall(
      null,
      'GET',
      `/api/invitations/preview?token=${encodeURIComponent(managerInviteToken)}`
    );
    assert.equal(preview.status, 200);
    assert.equal((preview.data.invitation as { expired: boolean }).expired, false);

    const acceptMgr = await apiCall(
      'tok-mgr',
      'POST',
      '/api/invitations/accept',
      { token: managerInviteToken },
      `second-device-${suffix}`
    );
    assert.equal(acceptMgr.status, 200);
    assert.equal(acceptMgr.data.familyId, familyId);

    const replayMgr = await apiCall('tok-mgr', 'POST', '/api/invitations/accept', {
      token: managerInviteToken,
    });
    assert.equal(replayMgr.status, 409);

    const acceptLaw = await apiCall('tok-law', 'POST', '/api/invitations/accept', {
      token: lawyerInviteToken,
    });
    assert.equal(acceptLaw.status, 200);

    const acceptP2 = await apiCall('tok-p2', 'POST', '/api/invitations/accept', {
      token: principal2InviteToken,
    });
    assert.equal(acceptP2.status, 200);

    const acceptCtr = await apiCall('tok-ctr', 'POST', '/api/invitations/accept', {
      token: countersignerInviteToken,
    });
    assert.equal(acceptCtr.status, 200);
  });

  it('(b) non-participant lawyer cannot read restricted matters or documents via API or Postgres RLS', async () => {
    const wsP1 = await apiCall('tok-p1', 'GET', `/api/families/${familyId}/workspace`);
    const membersList = wsP1.data.members as { id: string; userUid: string | null }[];
    const p1Mem = membersList.find((m) => m.userUid === TOKENS['tok-p1'].uid)!;
    const p2Mem = membersList.find((m) => m.userUid === TOKENS['tok-p2'].uid)!;
    const mgrMem = membersList.find((m) => m.userUid === TOKENS['tok-mgr'].uid)!;
    const lawMem = membersList.find((m) => m.userUid === TOKENS['tok-law'].uid)!;
    assert.ok(p1Mem && p2Mem && mgrMem && lawMem);
    p1MemberId = p1Mem.id;
    mgrMemberId = mgrMem.id;
    lawMemberId = lawMem.id;

    const matRes = await apiCall('tok-p1', 'POST', `/api/families/${familyId}/matters`, {
      title: 'Private Zurich Custody Acquisition',
      priority: 'High',
      amountUsd: 500000,
      entity: 'Zurich Trust',
      ownerMemberId: mgrMem.id,
      classification: 'Confidential',
      participantMemberIds: [p1Mem.id, p2Mem.id, mgrMem.id],
    });
    assert.equal(matRes.status, 201);
    restrictedMatterId = String((matRes.data.matter as { id: string }).id);

    const doc1 = await apiCall('tok-p1', 'POST', `/api/families/${familyId}/documents`, {
      name: 'zurich-term-sheet.txt',
      mimeType: 'text/plain',
      contentBase64: Buffer.from('Secret Zurich terms').toString('base64'),
      matterId: restrictedMatterId,
      classification: 'Confidential',
      sealed: false,
      aiReadable: false,
      extractedText: 'Secret Zurich terms',
    });
    assert.equal(doc1.status, 201);
    restrictedDocId = String((doc1.data.document as { id: string }).id);

    const doc2 = await apiCall('tok-p1', 'POST', `/api/families/${familyId}/documents`, {
      name: 'principal-will.txt',
      mimeType: 'text/plain',
      contentBase64: Buffer.from('Principal estate note').toString('base64'),
      matterId: null,
      classification: 'Highly sensitive',
      sealed: false,
      aiReadable: false,
      extractedText: 'Principal estate note',
    });
    assert.equal(doc2.status, 201);
    sensitiveDocId = String((doc2.data.document as { id: string }).id);

    const wsLaw = await apiCall('tok-law', 'GET', `/api/families/${familyId}/workspace`);
    assert.equal(wsLaw.status, 200);
    const lawMatters = (wsLaw.data.matters as { id: string }[]).map((m) => m.id);
    const lawDocs = (wsLaw.data.documents as { id: string }[]).map((d) => d.id);
    assert.ok(!lawMatters.includes(restrictedMatterId), 'Lawyer API read leaked restricted matter');
    assert.ok(!lawDocs.includes(restrictedDocId), 'Lawyer API read leaked restricted matter doc');
    assert.ok(!lawDocs.includes(sensitiveDocId), 'Lawyer API read leaked Highly sensitive doc');

    const directDocRes = await apiCall(
      'tok-law',
      'GET',
      `/api/families/${familyId}/documents/${restrictedDocId}/content`
    );
    assert.ok(directDocRes.status === 403 || directDocRes.status === 404);

    // Lawyer cannot upload docs (lacks Documents edit scope)
    const lawDocUpload = await apiCall('tok-law', 'POST', `/api/families/${familyId}/documents`, {
      name: 'unauth-upload.txt',
      mimeType: 'text/plain',
      contentBase64: Buffer.from('Nope').toString('base64'),
    });
    assert.equal(lawDocUpload.status, 403);
  });

  it('(c) & (d) manager cannot approve above $250k threshold, and two-person approval requires 2 distinct non-requester approvers', async () => {
    const subLarge = await apiCall(
      'tok-mgr',
      'POST',
      `/api/families/${familyId}/matters/${restrictedMatterId}/submit`
    );
    assert.equal(subLarge.status, 201);
    largeDecisionId = String((subLarge.data.decision as { id: string }).id);

    const mgrApproveLarge = await apiCall(
      'tok-mgr',
      'POST',
      `/api/families/${familyId}/decisions/${largeDecisionId}/act`,
      { action: 'Approve' }
    );
    assert.equal(mgrApproveLarge.status, 403);

    const p1Approve = await apiCall(
      'tok-p1',
      'POST',
      `/api/families/${familyId}/decisions/${largeDecisionId}/act`,
      { action: 'Approve' }
    );
    assert.equal(p1Approve.status, 200);
    assert.equal(p1Approve.data.awaitingSecondApprover, true);
    assert.equal((p1Approve.data.decision as { status: string }).status, 'Pending');

    const p1Duplicate = await apiCall(
      'tok-p1',
      'POST',
      `/api/families/${familyId}/decisions/${largeDecisionId}/act`,
      { action: 'Approve' }
    );
    assert.equal(p1Duplicate.status, 409);

    const p2Approve = await apiCall(
      'tok-p2',
      'POST',
      `/api/families/${familyId}/decisions/${largeDecisionId}/act`,
      { action: 'Approve' }
    );
    assert.equal(p2Approve.status, 200);
    assert.equal(p2Approve.data.awaitingSecondApprover, false);
    assert.equal((p2Approve.data.decision as { status: string }).status, 'Approved');

    const smallMat = await apiCall('tok-p1', 'POST', `/api/families/${familyId}/matters`, {
      title: 'Routine Operating Expense ($50k)',
      priority: 'Low',
      amountUsd: 50000,
      entity: 'Ops LLC',
      ownerMemberId: mgrMemberId,
      participantMemberIds: [p1MemberId, mgrMemberId],
    });
    assert.equal(smallMat.status, 201);
    const smallMatId = String((smallMat.data.matter as { id: string }).id);

    const subSmall = await apiCall(
      'tok-p1',
      'POST',
      `/api/families/${familyId}/matters/${smallMatId}/submit`
    );
    assert.equal(subSmall.status, 201);
    smallDecisionId = String((subSmall.data.decision as { id: string }).id);

    const selfApprove = await apiCall(
      'tok-p1',
      'POST',
      `/api/families/${familyId}/decisions/${smallDecisionId}/act`,
      { action: 'Approve' }
    );
    assert.equal(selfApprove.status, 403);
  });

  it('(f) audit_log rejects SQL UPDATE/DELETE/TRUNCATE/non-SYSTEM INSERT & public CREATE, maintains SHA-256 chain across 20 parallel writes', async () => {
    // 20 parallel actions in one family must yield gap-free valid SHA-256 chain
    const parallelWrites = Array.from({ length: 20 }, (_, i) =>
      apiCall('tok-p1', 'POST', `/api/families/${familyId}/obligations`, {
        title: `Parallel Compliance Check #${i + 1}`,
        dueAt: '2026-10-01T12:00:00.000Z',
        ownerMemberId: mgrMemberId,
      })
    );
    const parallelResults = await Promise.all(parallelWrites);
    assert.ok(parallelResults.every((r) => r.status === 201), 'All 20 parallel actions must succeed');

    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.current_uid', 'SYSTEM', true)`);
      const rows = await tx
        .select()
        .from(auditLog)
        .where(eq(auditLog.familyId, familyId))
        .orderBy(asc(auditLog.seq));

      assert.ok(rows.length >= 24, 'Expected at least 24 audit entries including 20 parallel');
      for (let i = 0; i < rows.length; i++) {
        assert.equal(rows[i].seq, i + 1, `Gap or duplicate at seq index ${i}`);
      }

      const verification = verifyAuditChain(
        rows.map((r) => ({
          seq: r.seq,
          familyId: r.familyId,
          actorUid: r.actorUid,
          actorName: r.actorName,
          action: r.action,
          target: r.target,
          detail: r.detail,
          deviceId: r.deviceId,
          prevHash: r.prevHash,
          hash: r.hash,
          createdAtIso: r.createdAt.toISOString(),
        }))
      );
      assert.equal(verification.verified, true, 'Audit hash chain must verify cleanly');
    });

    await assert.rejects(async () => {
      await pool.query(`UPDATE audit_log SET detail = 'tampered' WHERE family_id = $1`, [familyId]);
    });

    await assert.rejects(async () => {
      await pool.query(`DELETE FROM audit_log WHERE family_id = $1`, [familyId]);
    });

    await assert.rejects(async () => {
      await pool.query(`TRUNCATE audit_log`);
    });

    // Non-SYSTEM INSERT into audit_log must fail RLS
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_uid', $1, true)`, [TOKENS['tok-p1'].uid]);
      await assert.rejects(async () => {
        await client.query(
          `INSERT INTO audit_log (id, seq, family_id, actor_uid, actor_name, action, target, detail, device_id, prev_hash, hash)
           VALUES ('forged-1', 9999, $1, $2, 'P1', 'Forge', 'T', 'D', 'dev', 'GENESIS', 'bad')`,
          [familyId, TOKENS['tok-p1'].uid]
        );
      });
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }

    // ai_studio_app_user must not have UPDATE, DELETE, TRUNCATE privilege on audit_log or CREATE on schema public
    const privRes = await pool.query(
      `SELECT has_table_privilege(current_user, 'audit_log', 'UPDATE') AS can_update,
              has_table_privilege(current_user, 'audit_log', 'DELETE') AS can_delete,
              has_table_privilege(current_user, 'audit_log', 'TRUNCATE') AS can_truncate`
    );
    assert.equal(privRes.rows[0].can_update, false);
    assert.equal(privRes.rows[0].can_delete, false);
    assert.equal(privRes.rows[0].can_truncate, false);

    await assert.rejects(async () => {
      await pool.query(`CREATE TABLE public.should_fail_${suffix} (id text)`);
    });
  });

  it('(g) ISO clock timing flips obligation status from Pending to Overdue & escalates to backup', () => {
    const dueAt = new Date('2026-06-15T12:00:00.000Z');
    const farBeforeDue = evaluateObligationTiming(dueAt, 'Pending', null, new Date('2026-06-01T12:00:00.000Z'));
    assert.equal(farBeforeDue.computedStatus, 'Pending');
    assert.equal(farBeforeDue.reminderWindow, 'T-30');
    assert.equal(farBeforeDue.escalateToBackup, false);

    const weekBeforeUnacked = evaluateObligationTiming(dueAt, 'Pending', null, new Date('2026-06-10T12:00:00.000Z'));
    assert.equal(weekBeforeUnacked.computedStatus, 'Pending');
    assert.equal(weekBeforeUnacked.reminderWindow, 'T-7');
    assert.equal(weekBeforeUnacked.escalateToBackup, true);

    const afterDue = evaluateObligationTiming(dueAt, 'Pending', null, new Date('2026-06-15T13:00:00.000Z'));
    assert.equal(afterDue.computedStatus, 'Overdue');
    assert.equal(afterDue.isOverdue, true);
    assert.equal(afterDue.reminderWindow, 'OVERDUE');
    assert.equal(afterDue.escalateToBackup, true);
  });

  it('(h) RLS enforces non-participant and cross-family isolation across all 16 domain/auth tables', async () => {
    // Seed additional rows in familyId so every table has non-empty test data
    await apiCall('tok-p1', 'POST', `/api/families/${familyId}/messages`, {
      toMemberId: mgrMemberId,
      matterId: restrictedMatterId,
      subject: 'Private Principal-Manager Note',
      body: 'Restricted matter discussion',
    });
    await apiCall('tok-p1', 'POST', `/api/families/${familyId}/sessions/register`, {
      deviceLabel: 'Principal Laptop',
      familyId,
      trustedDays: 30,
    });
    await apiCall('tok-outsider', 'POST', `/api/families/${otherFamilyId}/messages`, {
      toMemberId: `mem-${otherFamilyId.slice(4)}-p`,
      subject: 'Self',
      body: 'Nope',
    }).catch(() => {});

    // Check cross-family isolation (tok-outsider reading familyId) AND non-participant isolation (tok-law reading familyId)
    const client = await pool.connect();
    try {
      // 1. Cross-family read test: tok-outsider tries reading all 14 family-scoped tables for familyId + users/device_sessions for tok-p1
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_uid', $1, true)`, [TOKENS['tok-outsider'].uid]);

      const crossFamilyTables: [string, string, string[]][] = [
        ['approvals', 'SELECT id FROM approvals WHERE family_id = $1', [familyId]],
        ['assets', 'SELECT id FROM assets WHERE family_id = $1', [familyId]],
        ['circle_members', 'SELECT id FROM circle_members WHERE family_id = $1', [familyId]],
        ['circles', 'SELECT id FROM circles WHERE family_id = $1', [familyId]],
        ['decisions', 'SELECT id FROM decisions WHERE family_id = $1', [familyId]],
        ['device_sessions', 'SELECT id FROM device_sessions WHERE user_uid = $1', [TOKENS['tok-p1'].uid]],
        ['documents', 'SELECT id FROM documents WHERE family_id = $1', [familyId]],
        ['families', 'SELECT id FROM families WHERE id = $1', [familyId]],
        ['governance_items', 'SELECT id FROM governance_items WHERE family_id = $1', [familyId]],
        ['invitations', 'SELECT id FROM invitations WHERE family_id = $1', [familyId]],
        ['matters', 'SELECT id FROM matters WHERE family_id = $1', [familyId]],
        ['members', 'SELECT id FROM members WHERE family_id = $1', [familyId]],
        ['messages', 'SELECT id FROM messages WHERE family_id = $1', [familyId]],
        ['obligations', 'SELECT id FROM obligations WHERE family_id = $1', [familyId]],
        ['tasks', 'SELECT id FROM tasks WHERE family_id = $1', [familyId]],
        ['users', 'SELECT uid FROM users WHERE uid = $1', [TOKENS['tok-p1'].uid]],
      ];

      for (const [tbl, queryStr, params] of crossFamilyTables) {
        const res = await client.query(queryStr, params);
        assert.equal(res.rowCount, 0, `Cross-family RLS leaked rows on table ${tbl}`);
      }
      await client.query('ROLLBACK');

      // 2. Non-participant / restricted-scope read test inside familyId as tok-law (External adviser)
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_uid', $1, true)`, [TOKENS['tok-law'].uid]);

      const nonParticipantChecks: [string, string, unknown[]][] = [
        ['matters', 'SELECT id FROM matters WHERE id = $1', [restrictedMatterId]],
        ['decisions', 'SELECT id FROM decisions WHERE id = $1', [largeDecisionId]],
        ['tasks', 'SELECT id FROM tasks WHERE matter_id = $1', [restrictedMatterId]],
        ['approvals', 'SELECT id FROM approvals WHERE decision_id = $1', [largeDecisionId]],
        ['documents', 'SELECT id FROM documents WHERE id = $1 OR id = $2', [restrictedDocId, sensitiveDocId]],
        ['messages', 'SELECT id FROM messages WHERE family_id = $1', [familyId]],
        ['obligations', 'SELECT id FROM obligations WHERE family_id = $1', [familyId]],
        ['assets', 'SELECT id FROM assets WHERE family_id = $1', [familyId]],
        ['governance_items', 'SELECT id FROM governance_items WHERE family_id = $1', [familyId]],
        ['members', 'SELECT id FROM members WHERE family_id = $1 AND user_uid IS DISTINCT FROM $2', [familyId, TOKENS['tok-law'].uid]],
        ['circles', 'SELECT id FROM circles WHERE family_id = $1 AND is_principal = true', [familyId]],
        ['circle_members', 'SELECT id FROM circle_members WHERE family_id = $1 AND member_id <> $2', [familyId, lawMemberId]],
        ['invitations', 'SELECT id FROM invitations WHERE family_id = $1', [familyId]],
        ['device_sessions', 'SELECT id FROM device_sessions WHERE user_uid = $1', [TOKENS['tok-p1'].uid]],
        ['users', 'SELECT uid FROM users WHERE uid = $1', [TOKENS['tok-p1'].uid]],
      ];

      for (const [tbl, queryStr, params] of nonParticipantChecks) {
        const res = await client.query(queryStr, params);
        assert.equal(res.rowCount, 0, `Non-participant RLS leaked rows on table ${tbl}`);
      }

      // Active member can read own family row
      const ownFam = await client.query('SELECT id FROM families WHERE id = $1', [familyId]);
      assert.equal(ownFam.rowCount, 1);

      // Update with family_id change must fail trigger
      await client.query('ROLLBACK');

      // 3. Test immutable family_id trigger & UPDATE WITH CHECK as p1
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_uid', $1, true)`, [TOKENS['tok-p1'].uid]);
      await assert.rejects(async () => {
        await client.query(`UPDATE matters SET family_id = $1 WHERE id = $2`, [
          otherFamilyId,
          restrictedMatterId,
        ]);
      }, /family_id is immutable/i);
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });

  it('(i) auth rejects unverified emails on family create, invite accept, and approvals, and rejects revoked tokens', async () => {
    const createUnv = await apiCall('tok-unverified', 'POST', '/api/families', {
      name: 'Unverified Family',
      structure: 'Single-family office',
      region: 'UK',
      adminName: 'Unv',
      adminEmail: TOKENS['tok-unverified'].email,
      primaryWorkflow: 'Approvals and decisions',
      principalThreshold: '$250,000',
      defaultClassification: 'Confidential',
      twoPersonApproval: true,
    });
    assert.equal(createUnv.status, 403);
    assert.equal(createUnv.data.code, 'EMAIL_NOT_VERIFIED');

    const acceptUnv = await apiCall('tok-unverified', 'POST', '/api/invitations/accept', {
      token: 'any-token',
    });
    assert.equal(acceptUnv.status, 403);
    assert.equal(acceptUnv.data.code, 'EMAIL_NOT_VERIFIED');

    // Revoked token test using dedicated handler where verifyIdToken checks checkRevoked=true
    let sawCheckRevokedFlag = false;
    const revHandler = createApiHandler({
      database: db,
      verifyIdToken: async (tok, checkRevoked) => {
        sawCheckRevokedFlag = !!checkRevoked;
        if (tok === 'revoked-tok') throw new Error('auth/id-token-revoked');
        return TOKENS['tok-p1'];
      },
    });
    const revSrv = http.createServer(async (req, res) => {
      await revHandler(req, res);
    });
    await new Promise<void>((r) => revSrv.listen(0, '127.0.0.1', () => r()));
    const addr = revSrv.address() as { port: number };
    const revRes = await apiCall('revoked-tok', 'GET', '/api/me', undefined, 'dev', `http://127.0.0.1:${addr.port}`);
    assert.equal(revRes.status, 401);
    assert.equal(sawCheckRevokedFlag, true, 'verifyIdToken must be called with checkRevoked=true');
    await new Promise<void>((r) => revSrv.close(() => r()));

    // Unverified user trying to approve a decision -> 403
    const unvApprove = await apiCall(
      'tok-unverified',
      'POST',
      `/api/families/${familyId}/decisions/${smallDecisionId}/act`,
      { action: 'Approve' }
    );
    assert.equal(unvApprove.status, 403);
    assert.equal(unvApprove.data.code, 'EMAIL_NOT_VERIFIED');
  });

  it('(j) PIN locks after 5 failures for 15m with audit entries, and endpoints enforce rate limits', async () => {
    const setPinRes = await apiCall('tok-p2', 'POST', '/api/me/pin', { pin: '2468' });
    assert.equal(setPinRes.status, 200);

    for (let attempt = 1; attempt <= 4; attempt++) {
      const fail = await apiCall('tok-p2', 'POST', '/api/me/verify-pin', {
        pin: '0000',
        familyId,
      });
      assert.equal(fail.status, 401, `Attempt ${attempt} should return 401`);
    }

    const fifth = await apiCall('tok-p2', 'POST', '/api/me/verify-pin', {
      pin: '0000',
      familyId,
    });
    assert.equal(fifth.status, 423, '5th failed PIN must trigger 15-minute lockout (423)');
    assert.equal(fifth.data.code, 'PIN_LOCKED');

    // Even valid PIN must fail while locked
    const validWhileLocked = await apiCall('tok-p2', 'POST', '/api/me/verify-pin', {
      pin: '2468',
      familyId,
    });
    assert.equal(validWhileLocked.status, 423);

    // Check audit_log recorded all 5 PIN failure/lock events
    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.current_uid', 'SYSTEM', true)`);
      const rows = await tx
        .select()
        .from(auditLog)
        .where(eq(auditLog.familyId, familyId));
      const pinAuditEvents = rows.filter(
        (r) =>
          r.actorUid === TOKENS['tok-p2'].uid &&
          (r.action === 'Failed approval PIN attempt' || r.action === 'Locked approval PIN')
      );
      assert.equal(pinAuditEvents.length, 5, 'All 5 failed PIN attempts must be written to audit_log');
    });

    // Advance test clock 16 minutes -> PIN unlocks cleanly
    currentNow = new Date(currentNow.getTime() + 16 * 60 * 1000);
    const unlockedOk = await apiCall('tok-p2', 'POST', '/api/me/verify-pin', {
      pin: '2468',
      familyId,
    });
    assert.equal(unlockedOk.status, 200);

    // Rate limiting check (429) on PIN, Ask, and Invitation endpoints
    const throttledHandler = createApiHandler({
      database: db,
      verifyIdToken: async (tok) => TOKENS[tok]!,
      askGemini: async () => ({ text: 'ok', sources: [], readCount: 0 }),
      rateLimits: { pinPerMinute: 2, askPerMinute: 2, invitePerMinute: 2 },
    });
    const rlSrv = http.createServer(async (req, res) => {
      await throttledHandler(req, res);
    });
    await new Promise<void>((r) => rlSrv.listen(0, '127.0.0.1', () => r()));
    const rlUrl = `http://127.0.0.1:${(rlSrv.address() as { port: number }).port}`;

    // PIN rate limit
    await apiCall('tok-p2', 'POST', '/api/me/verify-pin', { pin: '2468' }, 'dev', rlUrl);
    await apiCall('tok-p2', 'POST', '/api/me/verify-pin', { pin: '2468' }, 'dev', rlUrl);
    const pin429 = await apiCall('tok-p2', 'POST', '/api/me/verify-pin', { pin: '2468' }, 'dev', rlUrl);
    assert.equal(pin429.status, 429);

    // Ask rate limit
    await apiCall('tok-p1', 'POST', `/api/families/${familyId}/ask`, { query: 'status' }, 'dev', rlUrl);
    await apiCall('tok-p1', 'POST', `/api/families/${familyId}/ask`, { query: 'status' }, 'dev', rlUrl);
    const ask429 = await apiCall('tok-p1', 'POST', `/api/families/${familyId}/ask`, { query: 'status' }, 'dev', rlUrl);
    assert.equal(ask429.status, 429);

    // Invitation rate limit: key on rightmost X-Forwarded-For IP (Google front-end), ignoring spoofed leftmost entries
    const rlHeadersA = { 'x-forwarded-for': '198.51.100.1, 203.0.113.42' };
    const r1 = await fetch(
      `${rlUrl}/api/invitations/preview?token=${encodeURIComponent(managerInviteToken)}`,
      { headers: rlHeadersA }
    );
    const r2 = await fetch(
      `${rlUrl}/api/invitations/preview?token=${encodeURIComponent(managerInviteToken)}`,
      { headers: rlHeadersA }
    );
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);

    // Spoofing a completely different leftmost X-Forwarded-For IP must STILL hit the same rate-limit bucket for 203.0.113.42 -> 429
    const spoofedLeftRes = await fetch(
      `${rlUrl}/api/invitations/preview?token=${encodeURIComponent(managerInviteToken)}`,
      { headers: { 'x-forwarded-for': '192.0.2.77, 203.0.113.42' } }
    );
    assert.equal(spoofedLeftRes.status, 429);

    // Distinct rightmost client IP over the same proxy socket gets its own bucket -> 200
    const distinctClientRes = await fetch(
      `${rlUrl}/api/invitations/preview?token=${encodeURIComponent(managerInviteToken)}`,
      { headers: { 'x-forwarded-for': '192.0.2.77, 203.0.113.99' } }
    );
    assert.equal(distinctClientRes.status, 200);

    // Normal page/health/workspace loads are never throttled
    for (let i = 0; i < 6; i++) {
      const healthRes = await apiCall(null, 'GET', '/api/health', undefined, 'dev', rlUrl);
      assert.equal(healthRes.status, 200);
    }

    await new Promise<void>((r) => rlSrv.close(() => r()));
  });

  it('(k) countersign scope completes >threshold two-person approval after 1 Principal; single-Principal break-glass enforces 24h + PIN + audit', async () => {
    // 1. Countersign flow in primary family
    const ws = await apiCall('tok-p1', 'GET', `/api/families/${familyId}/workspace`);
    const membersList = ws.data.members as { id: string; userUid: string | null }[];
    const ctrMem = membersList.find((m) => m.userUid === TOKENS['tok-ctr'].uid)!;
    assert.ok(ctrMem);

    const ctrMat = await apiCall('tok-mgr', 'POST', `/api/families/${familyId}/matters`, {
      title: 'Geneva Vault Expansion ($400k)',
      priority: 'High',
      amountUsd: 400000,
      entity: 'Geneva Trust',
      ownerMemberId: mgrMemberId,
      participantMemberIds: [p1MemberId, mgrMemberId, ctrMem.id],
    });
    assert.equal(ctrMat.status, 201);
    const ctrMatId = String((ctrMat.data.matter as { id: string }).id);

    const subCtr = await apiCall('tok-mgr', 'POST', `/api/families/${familyId}/matters/${ctrMatId}/submit`);
    assert.equal(subCtr.status, 201);
    const ctrDecId = String((subCtr.data.decision as { id: string }).id);

    // Countersigner cannot sign BEFORE Principal approves
    const earlyCtr = await apiCall('tok-ctr', 'POST', `/api/families/${familyId}/decisions/${ctrDecId}/act`, {
      action: 'Countersign',
    });
    assert.equal(earlyCtr.status, 403);

    // Principal One approves -> stays Pending (1/2)
    const p1Sign = await apiCall('tok-p1', 'POST', `/api/families/${familyId}/decisions/${ctrDecId}/act`, {
      action: 'Approve',
    });
    assert.equal(p1Sign.status, 200);
    assert.equal(p1Sign.data.awaitingSecondApprover, true);

    // Manager (no countersign scope, and is requester) cannot countersign -> 403
    const mgrCtr = await apiCall('tok-mgr', 'POST', `/api/families/${familyId}/decisions/${ctrDecId}/act`, {
      action: 'Countersign',
    });
    assert.equal(mgrCtr.status, 403);

    // Distinct countersigner completes two-person approval!
    const okCtr = await apiCall('tok-ctr', 'POST', `/api/families/${familyId}/decisions/${ctrDecId}/act`, {
      action: 'Countersign',
    });
    assert.equal(okCtr.status, 200);
    assert.equal(okCtr.data.awaitingSecondApprover, false);
    assert.equal((okCtr.data.decision as { status: string }).status, 'Approved');

    // 2. Single-Principal Break-Glass flow
    const soloFam = await apiCall('tok-sp', 'POST', '/api/families', {
      name: `Solo Principal House ${suffix}`,
      structure: 'Single-family office',
      region: 'Switzerland',
      adminName: 'Solo Principal',
      adminEmail: TOKENS['tok-sp'].email,
      backupName: 'Solo Manager',
      backupEmail: TOKENS['tok-sm'].email,
      familyMembers: [],
      teamInvites: [],
      primaryWorkflow: 'Approvals and decisions',
      principalThreshold: '$250,000',
      defaultClassification: 'Confidential',
      twoPersonApproval: true,
    });
    assert.equal(soloFam.status, 201);
    const soloFamId = String(soloFam.data.familyId);
    const soloInv = (soloFam.data.generatedInvites as { inviteUrl: string }[])[0];
    const soloMgrTok = decodeURIComponent(soloInv.inviteUrl.split('token=')[1]);
    await apiCall('tok-sm', 'POST', '/api/invitations/accept', { token: soloMgrTok });

    const soloWs = await apiCall('tok-sp', 'GET', `/api/families/${soloFamId}/workspace`);
    const soloMembers = soloWs.data.members as { id: string; userUid: string | null }[];
    const spMem = soloMembers.find((m) => m.userUid === TOKENS['tok-sp'].uid)!;
    const smMem = soloMembers.find((m) => m.userUid === TOKENS['tok-sm'].uid)!;

    const soloMat = await apiCall('tok-sm', 'POST', `/api/families/${soloFamId}/matters`, {
      title: 'Emergency Custody Rebalance ($600k)',
      priority: 'High',
      amountUsd: 600000,
      entity: 'Zurich Vault',
      ownerMemberId: smMem.id,
      participantMemberIds: [spMem.id, smMem.id],
    });
    assert.equal(soloMat.status, 201);
    const soloMatId = String((soloMat.data.matter as { id: string }).id);
    const soloSub = await apiCall('tok-sm', 'POST', `/api/families/${soloFamId}/matters/${soloMatId}/submit`);
    assert.equal(soloSub.status, 201);
    const soloDecId = String((soloSub.data.decision as { id: string }).id);

    // Break-glass requires second factor (PIN) configured
    const bgNoPin = await apiCall('tok-sp', 'POST', `/api/families/${soloFamId}/decisions/${soloDecId}/act`, {
      action: 'InitiateBreakGlass',
    });
    assert.equal(bgNoPin.status, 403);
    assert.equal(bgNoPin.data.code, 'PIN_SETUP_REQUIRED');

    await apiCall('tok-sp', 'POST', '/api/me/pin', { pin: '5678' });

    const bgInit = await apiCall('tok-sp', 'POST', `/api/families/${soloFamId}/decisions/${soloDecId}/act`, {
      action: 'InitiateBreakGlass',
      approvalPin: '5678',
    });
    assert.equal(bgInit.status, 200);
    assert.ok((bgInit.data.decision as { breakGlassUnlockAt: string }).breakGlassUnlockAt);

    // Cannot complete before 24-hour delay elapses
    currentNow = new Date(currentNow.getTime() + 23 * 60 * 60 * 1000);
    const bgEarly = await apiCall('tok-sp', 'POST', `/api/families/${soloFamId}/decisions/${soloDecId}/act`, {
      action: 'CompleteBreakGlass',
      approvalPin: '5678',
    });
    assert.equal(bgEarly.status, 409);
    assert.equal(bgEarly.data.code, 'BREAK_GLASS_DELAY_ACTIVE');

    // Advance past 24 hours -> CompleteBreakGlass succeeds & logs to audit_log
    currentNow = new Date(currentNow.getTime() + 2 * 60 * 60 * 1000);
    const bgDone = await apiCall('tok-sp', 'POST', `/api/families/${soloFamId}/decisions/${soloDecId}/act`, {
      action: 'CompleteBreakGlass',
      approvalPin: '5678',
    });
    assert.equal(bgDone.status, 200);
    assert.equal((bgDone.data.decision as { status: string }).status, 'Approved');

    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.current_uid', 'SYSTEM', true)`);
      const logs = await tx.select().from(auditLog).where(eq(auditLog.familyId, soloFamId));
      assert.ok(logs.some((l) => l.action === 'Initiated break-glass approval'));
      assert.ok(logs.some((l) => l.action === 'Executed break-glass approval'));
    });
  });

  it('(l) HTTP responses omit X-Frame-Options & allow AI Studio preview in dev, and enforce strict DENY/frame-ancestors none in production', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'development';
      const devFetch = await fetch(`${baseUrl}/api/health`, {
        headers: { 'x-forwarded-host': 'ais-dev-preview.example.run.app' },
      });
      assert.equal(devFetch.status, 200);
      assert.equal(devFetch.headers.get('x-frame-options'), null);
      const devCsp = devFetch.headers.get('content-security-policy') || '';
      assert.ok(devCsp.includes('frame-ancestors'));
      assert.ok(devCsp.includes('https://aistudio.google.com'));
      assert.ok(devCsp.includes('https://ais-dev-preview.example.run.app'));
      assert.ok(devCsp.includes('https://accounts.google.com'));
      assert.ok(devCsp.includes('https://apis.google.com'));
      assert.ok(devCsp.includes('https://*.firebaseapp.com'));
      assert.ok(devCsp.includes('https://maps.googleapis.com'));
      assert.ok(devCsp.includes('ws: wss:'));
      assert.ok(devFetch.headers.get('strict-transport-security')?.includes('max-age=31536000'));
      assert.equal(devFetch.headers.get('x-content-type-options'), 'nosniff');
      assert.ok(devFetch.headers.get('referrer-policy'));

      process.env.NODE_ENV = 'production';
      const prodRes = await apiCall(null, 'GET', '/api/health');
      assert.equal(prodRes.status, 200);
      const prodCsp = prodRes.headers.get('content-security-policy') || '';
      const scriptSrc = prodCsp
        .split(';')
        .map((s) => s.trim())
        .find((d) => d.startsWith('script-src ')) || '';
      assert.ok(prodCsp.includes("default-src 'self'"));
      assert.ok(prodCsp.includes("frame-ancestors 'none'"));
      assert.ok(!scriptSrc.includes("'unsafe-inline'"), 'Production script-src must not allow unsafe-inline');
      assert.ok(!scriptSrc.includes("'unsafe-eval'"), 'Production script-src must not allow unsafe-eval');
      assert.ok(prodRes.headers.get('strict-transport-security')?.includes('max-age=31536000'));
      assert.equal(prodRes.headers.get('x-frame-options'), 'DENY');
      assert.equal(prodRes.headers.get('x-content-type-options'), 'nosniff');
      assert.ok(prodRes.headers.get('referrer-policy'));
    } finally {
      if (prevNodeEnv === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = prevNodeEnv;
      }
    }
  });
});
