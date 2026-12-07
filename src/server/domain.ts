import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { AccessLevel, CircleScopes, SectionKey } from '../db/schema.ts';

export const ACCESS_RANK: Record<AccessLevel, number> = {
  none: 0,
  view: 1,
  edit: 2,
  countersign: 3,
  approve: 4,
};

export const ALL_SECTIONS: SectionKey[] = [
  'Command',
  'Matters',
  'Maps',
  'Decisions',
  'Obligations',
  'People',
  'Inbox',
  'Brief',
  'Ask',
  'Ledger',
  'Logic',
  'Assignments',
  'Family',
  'Documents',
  'Settings',
];

export function emptyScopes(): CircleScopes {
  return {
    Command: 'none',
    Matters: 'none',
    Maps: 'none',
    Decisions: 'none',
    Obligations: 'none',
    People: 'none',
    Inbox: 'none',
    Brief: 'none',
    Ask: 'none',
    Ledger: 'none',
    Logic: 'none',
    Assignments: 'none',
    Family: 'none',
    Documents: 'none',
    Settings: 'none',
  };
}

export const DEFAULT_CIRCLE_DEFINITIONS: {
  key: string;
  name: string;
  isPrincipal: boolean;
  aiEnabled: boolean;
  scopes: CircleScopes;
}[] = [
  {
    key: 'principal',
    name: 'Principal',
    isPrincipal: true,
    aiEnabled: true,
    scopes: {
      Command: 'approve',
      Matters: 'approve',
      Maps: 'approve',
      Decisions: 'approve',
      Obligations: 'approve',
      People: 'approve',
      Inbox: 'edit',
      Brief: 'view',
      Ask: 'view',
      Ledger: 'view',
      Logic: 'approve',
      Assignments: 'none',
      Family: 'approve',
      Documents: 'approve',
      Settings: 'approve',
    },
  },
  {
    key: 'manager',
    name: 'Office manager',
    isPrincipal: false,
    aiEnabled: true,
    scopes: {
      Command: 'view',
      Matters: 'edit',
      Maps: 'none',
      Decisions: 'approve',
      Obligations: 'edit',
      People: 'edit',
      Inbox: 'edit',
      Brief: 'view',
      Ask: 'view',
      Ledger: 'view',
      Logic: 'edit',
      Assignments: 'none',
      Family: 'edit',
      Documents: 'edit',
      Settings: 'edit',
    },
  },
  {
    key: 'adviser',
    name: 'External adviser',
    isPrincipal: false,
    aiEnabled: false,
    scopes: {
      ...emptyScopes(),
      Matters: 'view',
      Assignments: 'edit',
      Inbox: 'edit',
      Documents: 'view',
      Settings: 'view',
    },
  },
  {
    key: 'family',
    name: 'Family member',
    isPrincipal: false,
    aiEnabled: false,
    scopes: {
      ...emptyScopes(),
      Family: 'edit',
      Inbox: 'edit',
      Settings: 'view',
    },
  },
  {
    key: 'countersigner',
    name: 'Countersigner',
    isPrincipal: false,
    aiEnabled: false,
    scopes: {
      ...emptyScopes(),
      Command: 'view',
      Matters: 'view',
      Decisions: 'countersign',
      Documents: 'view',
      Ledger: 'view',
      Settings: 'view',
    },
  },
  {
    key: 'administrator',
    name: 'Administrator',
    isPrincipal: false,
    aiEnabled: true,
    scopes: {
      ...emptyScopes(),
      Matters: 'edit',
      Obligations: 'edit',
      Assignments: 'edit',
      Inbox: 'edit',
      Documents: 'edit',
      Settings: 'view',
    },
  },
];

export interface CircleAssignmentInput {
  startAt: Date;
  endAt: Date | null;
  isPrincipal: boolean;
  aiEnabled: boolean;
  scopes: CircleScopes;
}

export function resolveMemberPermissions(
  assignments: CircleAssignmentInput[],
  now = new Date()
): {
  scopes: CircleScopes;
  isPrincipal: boolean;
  canCountersign: boolean;
  aiCircleEnabled: boolean;
} {
  const effective = emptyScopes();
  let isPrincipal = false;
  let canCountersign = false;
  let aiCircleEnabled = false;

  for (const item of assignments) {
    if (item.startAt > now) continue;
    if (item.endAt && item.endAt <= now) continue;
    if (item.isPrincipal) {
      isPrincipal = true;
      canCountersign = true;
    }
    if (item.scopes.Decisions === 'countersign') {
      canCountersign = true;
    }
    if (item.aiEnabled) aiCircleEnabled = true;
    for (const sec of ALL_SECTIONS) {
      const incoming = item.scopes[sec] || 'none';
      if (ACCESS_RANK[incoming] > ACCESS_RANK[effective[sec]]) {
        effective[sec] = incoming;
      }
    }
  }

  return { scopes: effective, isPrincipal, canCountersign, aiCircleEnabled };
}

const ORDERED_NAV_TABS: SectionKey[] = [
  'Command',
  'Matters',
  'Maps',
  'Decisions',
  'Obligations',
  'Documents',
  'People',
  'Inbox',
  'Brief',
  'Ask',
  'Ledger',
  'Logic',
  'Assignments',
  'Family',
  'Settings',
];

export function deriveNavigationTabs(scopes: CircleScopes, hasCommand: boolean): SectionKey[] {
  const tabs: SectionKey[] = [];
  for (const sec of ORDERED_NAV_TABS) {
    const level = scopes[sec] || 'none';
    if (level === 'none') continue;
    // If the user has Assignments without Command, show Assignments; otherwise skip Assignments if Command covers Matters
    if (sec === 'Assignments' && hasCommand && scopes.Matters !== 'none') continue;
    if (sec === 'Matters' && !hasCommand && scopes.Assignments !== 'none') continue;
    tabs.push(sec);
  }
  return tabs.length > 0 ? tabs : ['Settings'];
}

export function getThresholdNumber(threshold: string): number {
  if (threshold === 'Every decision') return 0;
  if (threshold === '$50,000') return 50000;
  if (threshold === '$250,000') return 250000;
  if (threshold === '$1,000,000') return 1000000;
  return 250000;
}

export function requiresPrincipal(amountUsd: number, threshold: string): boolean {
  if (threshold === 'Every decision') return true;
  return amountUsd > getThresholdNumber(threshold);
}

export interface ApprovalValidationInput {
  action: 'Approve' | 'Countersign' | 'Reject' | 'Defer' | 'RequestInfo';
  amountUsd: number;
  principalThreshold: string;
  twoPersonApproval: boolean;
  actorMemberId: string;
  actorIsPrincipal: boolean;
  actorHasApproveScope: boolean;
  actorHasCountersignScope: boolean;
  requestedByMemberId: string | null;
  preparedByMemberId: string | null;
  existingApprovals: { approverMemberId: string; action: string; isPrincipalApprover?: boolean }[];
}

export interface ApprovalValidationResult {
  allowed: boolean;
  statusCode: number;
  reason?: string;
  finalDecisionStatus?: 'Pending' | 'Approved' | 'Rejected';
  awaitingSecondApprover?: boolean;
}

export function validateDecisionAction(
  input: ApprovalValidationInput
): ApprovalValidationResult {
  const aboveThreshold = requiresPrincipal(input.amountUsd, input.principalThreshold);
  const priorSignoffs = input.existingApprovals.filter(
    (a) => a.action === 'Approve' || a.action === 'Countersign'
  );
  const hasPrincipalApprove = priorSignoffs.some(
    (a) => a.action === 'Approve' && a.isPrincipalApprover !== false
  );

  if (input.action === 'Countersign') {
    if (!input.actorHasCountersignScope) {
      return {
        allowed: false,
        statusCode: 403,
        reason: 'Authority denied: active circles do not grant countersign scope.',
      };
    }
    if (
      input.actorMemberId === input.requestedByMemberId ||
      input.actorMemberId === input.preparedByMemberId
    ) {
      return {
        allowed: false,
        statusCode: 403,
        reason: 'Self-approval is prohibited: the requester or preparer cannot countersign this decision.',
      };
    }
    if (aboveThreshold && !hasPrincipalApprove && !input.actorIsPrincipal) {
      return {
        allowed: false,
        statusCode: 403,
        reason: `Authority denied: decisions above ${input.principalThreshold} require a Principal approval before countersigning.`,
      };
    }
    if (priorSignoffs.some((a) => a.approverMemberId === input.actorMemberId)) {
      return {
        allowed: false,
        statusCode: 409,
        reason: 'Two-person approval requires a second, distinct countersigner.',
      };
    }
    if (aboveThreshold && !hasPrincipalApprove && input.actorIsPrincipal) {
      return {
        allowed: false,
        statusCode: 403,
        reason: 'Principal must cast primary Approve before a countersigner completes two-person approval.',
      };
    }
    if (!input.twoPersonApproval && !input.actorHasApproveScope) {
      return {
        allowed: false,
        statusCode: 403,
        reason: 'Countersign applies when two-person approval requires a second distinct signer.',
      };
    }
    const distinctCount = new Set([
      ...priorSignoffs.map((a) => a.approverMemberId),
      input.actorMemberId,
    ]).size;
    if (distinctCount < 2) {
      return {
        allowed: false,
        statusCode: 403,
        reason: 'Countersigner cannot complete a decision without a prior primary approval.',
      };
    }
    return {
      allowed: true,
      statusCode: 200,
      finalDecisionStatus: 'Approved',
      awaitingSecondApprover: false,
    };
  }

  if (!input.actorHasApproveScope) {
    return {
      allowed: false,
      statusCode: 403,
      reason: 'Authority denied: active circles do not grant approve scope on Decisions.',
    };
  }

  if (aboveThreshold && !input.actorIsPrincipal) {
    return {
      allowed: false,
      statusCode: 403,
      reason: `Authority denied: decisions above ${input.principalThreshold} require a Principal approver.`,
    };
  }

  if (input.action === 'Approve') {
    if (
      input.actorMemberId === input.requestedByMemberId ||
      input.actorMemberId === input.preparedByMemberId
    ) {
      return {
        allowed: false,
        statusCode: 403,
        reason: 'Self-approval is prohibited: the requester or preparer cannot approve this decision.',
      };
    }

    if (priorSignoffs.some((a) => a.approverMemberId === input.actorMemberId)) {
      return {
        allowed: false,
        statusCode: 409,
        reason: 'Two-person approval requires a second, distinct approver.',
      };
    }

    if (input.twoPersonApproval) {
      const distinctCount = new Set([
        ...priorSignoffs.map((a) => a.approverMemberId),
        input.actorMemberId,
      ]).size;
      if (distinctCount < 2) {
        return {
          allowed: true,
          statusCode: 200,
          finalDecisionStatus: 'Pending',
          awaitingSecondApprover: true,
        };
      }
    }

    return {
      allowed: true,
      statusCode: 200,
      finalDecisionStatus: 'Approved',
      awaitingSecondApprover: false,
    };
  }

  if (input.action === 'Reject') {
    return {
      allowed: true,
      statusCode: 200,
      finalDecisionStatus: 'Rejected',
    };
  }

  return {
    allowed: true,
    statusCode: 200,
    finalDecisionStatus: 'Pending',
  };
}

export function canMemberReadMatter(
  memberId: string,
  isPrincipal: boolean,
  scopes: CircleScopes,
  matter: { participantMemberIds: string[] }
): boolean {
  if (isPrincipal) return true;
  const hasAnyScope = scopes.Matters !== 'none' || scopes.Assignments !== 'none';
  if (!hasAnyScope) return false;
  return matter.participantMemberIds.includes(memberId);
}

export function canMemberReadDocument(
  isPrincipal: boolean,
  scopes: CircleScopes,
  doc: { classification: string; matterId: string | null },
  visibleMatterIds: Set<string>
): boolean {
  if (isPrincipal) return true;
  if (doc.classification === 'Highly sensitive') return false;
  if (doc.matterId) {
    return visibleMatterIds.has(doc.matterId);
  }
  return ACCESS_RANK[scopes.Documents] >= ACCESS_RANK.edit;
}

export function hashInviteToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

export function generateInviteToken(): { rawToken: string; tokenHash: string } {
  const rawToken = randomBytes(24).toString('base64url');
  return { rawToken, tokenHash: hashInviteToken(rawToken) };
}

export function hashPin(pin: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(pin, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPinHash(pin: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const actual = scryptSync(pin, salt, 32);
  const expected = Buffer.from(expectedHex, 'hex');
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export interface AuditChainFields {
  seq: number;
  familyId: string;
  createdAtIso: string;
  actorUid: string;
  action: string;
  target: string;
  detail: string;
  deviceId: string;
  prevHash: string;
}

export function computeAuditHash(fields: AuditChainFields): string {
  const canonical = JSON.stringify([
    fields.seq,
    fields.familyId,
    fields.createdAtIso,
    fields.actorUid,
    fields.action,
    fields.target,
    fields.detail,
    fields.deviceId,
    fields.prevHash,
  ]);
  return createHash('sha256').update(canonical).digest('hex');
}

export function verifyAuditChain(
  entries: (AuditChainFields & { hash: string })[]
): { verified: boolean; count: number; brokenAtSeq?: number } {
  const sorted = [...entries].sort((a, b) => a.seq - b.seq);
  let expectedPrev = 'GENESIS';
  for (const row of sorted) {
    if (row.prevHash !== expectedPrev) {
      return { verified: false, count: sorted.length, brokenAtSeq: row.seq };
    }
    const recomputed = computeAuditHash(row);
    if (recomputed !== row.hash) {
      return { verified: false, count: sorted.length, brokenAtSeq: row.seq };
    }
    expectedPrev = row.hash;
  }
  return { verified: true, count: sorted.length };
}

export interface ObligationTiming {
  computedStatus: 'Overdue' | 'Pending' | 'Fulfilled' | 'Waived';
  isOverdue: boolean;
  isSoon: boolean;
  daysUntilDue: number | null;
  reminderWindow: 'T-30' | 'T-7' | 'T-1' | 'OVERDUE' | null;
  escalateToBackup: boolean;
}

export function evaluateObligationTiming(
  dueAt: Date | null,
  status: string,
  acknowledgedAt: Date | null,
  now = new Date()
): ObligationTiming {
  if (status === 'Fulfilled' || status === 'Waived') {
    return {
      computedStatus: status,
      isOverdue: false,
      isSoon: false,
      daysUntilDue: null,
      reminderWindow: null,
      escalateToBackup: false,
    };
  }
  if (!dueAt) {
    return {
      computedStatus: 'Pending',
      isOverdue: false,
      isSoon: false,
      daysUntilDue: null,
      reminderWindow: null,
      escalateToBackup: false,
    };
  }

  const diffMs = dueAt.getTime() - now.getTime();
  const daysUntilDue = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  const isOverdue = diffMs < 0;
  const isSoon = !isOverdue && daysUntilDue <= 30;
  let reminderWindow: ObligationTiming['reminderWindow'] = null;
  if (isOverdue) reminderWindow = 'OVERDUE';
  else if (daysUntilDue <= 1) reminderWindow = 'T-1';
  else if (daysUntilDue <= 7) reminderWindow = 'T-7';
  else if (daysUntilDue <= 30) reminderWindow = 'T-30';

  const escalateToBackup =
    !acknowledgedAt && (reminderWindow === 'T-7' || reminderWindow === 'T-1' || reminderWindow === 'OVERDUE');

  return {
    computedStatus: isOverdue ? 'Overdue' : 'Pending',
    isOverdue,
    isSoon,
    daysUntilDue,
    reminderWindow,
    escalateToBackup,
  };
}

export function isActionCommandQuery(query: string): boolean {
  const s = query.trim().toLowerCase();
  return /^(please )?(approve|sign|close|pay|transfer|delete|wire|execute|authorize|authorise)\b|can you (approve|sign|close|pay|transfer|wire|execute)/.test(
    s
  );
}

export class SlidingWindowRateLimiter {
  private buckets = new Map<string, number[]>();

  check(
    key: string,
    limit: number,
    windowMs: number,
    nowMs = Date.now()
  ): { allowed: boolean; retryAfterSeconds: number; remaining: number } {
    const cutoff = nowMs - windowMs;
    const prev = this.buckets.get(key) || [];
    const active = prev.filter((ts) => ts > cutoff);
    if (active.length >= limit) {
      const oldest = active[0] ?? nowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
      this.buckets.set(key, active);
      return { allowed: false, retryAfterSeconds, remaining: 0 };
    }
    active.push(nowMs);
    this.buckets.set(key, active);
    return { allowed: true, retryAfterSeconds: 0, remaining: Math.max(0, limit - active.length) };
  }
}

