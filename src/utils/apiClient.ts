import { auth, getOrCreateDeviceId } from '../lib/firebase';
import { formatIsoDateShort, formatIsoLocalTimestamp, computeClockObligationTiming } from './dates';
import type {
  ApprovalRecord,
  ChainVerification,
  CircleMemberRecord,
  CircleRecord,
  CircleScopes,
  DeviceSessionRecord,
  FamilyAssetLocation,
  FamilyWorkspace,
  GovernanceItemRecord,
  HouseRules,
  InvitationSummary,
  MemberRecord,
  PersonRecord,
  RoleKey,
  TabId,
  VaultDocumentMeta,
} from '../types/familyos';

export interface ApiError extends Error {
  status?: number;
  code?: string;
}

async function authHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw Object.assign(new Error('Not signed in'), { status: 401 });
  }
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'x-device-session-id': getOrCreateDeviceId(),
  };
}

export async function apiRequest<T>(
  path: string,
  options: { method?: string; body?: unknown; skipAuth?: boolean } = {}
): Promise<T> {
  const headers: Record<string, string> = options.skipAuth
    ? { 'Content-Type': 'application/json' }
    : await authHeaders();

  const res = await fetch(path, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = (await res.json().catch(() => ({}))) as T & {
    error?: string;
    code?: string;
  };
  if (!res.ok) {
    const err: ApiError = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

export interface ServerMeResponse {
  user: {
    uid: string;
    email: string;
    displayName: string;
    emailVerified: boolean;
    hasApprovalPin: boolean;
  };
  families: {
    id: string;
    name: string;
    subtitle: string;
    structure: string;
    region: string;
    primaryWorkflow: string;
    principalThreshold: string;
    defaultClassification: string;
    twoPersonApproval: boolean;
    aiEnabled: boolean;
    createdAt: string;
  }[];
  sessions: DeviceSessionRecord[];
  pendingInvitations: {
    id: string;
    familyId: string;
    roleLabel: string;
    expiresAt: string;
  }[];
}

export interface ServerWorkspacePayload {
  family: {
    id: string;
    name: string;
    subtitle: string;
    structure: HouseRules['structure'];
    region: string;
    primaryWorkflow: string;
    principalThreshold: HouseRules['principalThreshold'];
    defaultClassification: HouseRules['defaultClassification'];
    twoPersonApproval: boolean;
    aiEnabled: boolean;
    createdAt: string;
  };
  currentMember: MemberRecord;
  isPrincipal: boolean;
  canCountersign?: boolean;
  aiCircleEnabled: boolean;
  scopes: CircleScopes;
  derivedTabs: TabId[];
  circles: CircleRecord[];
  circleMembers: CircleMemberRecord[];
  members: MemberRecord[];
  invitations: InvitationSummary[];
  matters: {
    id: string;
    code: string;
    title: string;
    ownerMemberId: string | null;
    status: FamilyWorkspace['matters'][number]['status'];
    priority: 'High' | 'Medium' | 'Low';
    dueAt: string | null;
    amountUsd: number;
    entity: string;
    asset: string | null;
    classification: string;
    participantMemberIds: string[];
    packageSubmitted: boolean;
    decisionStatus: 'Approved' | 'Rejected' | 'Pending' | null;
    nextFallback: string | null;
  }[];
  tasks: {
    id: number;
    matterId: string;
    title: string;
    ownerMemberId: string;
    phase: 0 | 1;
    status: FamilyWorkspace['tasks'][number]['status'];
    dueAt: string | null;
    blockedReason: string | null;
    evidenceDocId: string | null;
  }[];
  decisions: {
    id: string;
    matterId: string;
    code: string;
    title: string;
    status: 'Pending' | 'Approved' | 'Rejected';
    amountUsd: number;
    preparedByMemberId: string | null;
    requestedByMemberId: string | null;
    rationale: string;
    riskNote: string;
    note: string | null;
    breakGlassRequestedAt?: string | null;
    breakGlassUnlockAt?: string | null;
    breakGlassRequestedByMemberId?: string | null;
  }[];
  approvals: ApprovalRecord[];
  obligations: {
    id: string;
    title: string;
    ownerMemberId: string;
    backupMemberId: string | null;
    dueAt: string | null;
    status: 'Overdue' | 'Pending' | 'Fulfilled' | 'Waived';
    recurrence: string;
    evidenceNote: string | null;
    acknowledgedAt: string | null;
  }[];
  documents: VaultDocumentMeta[];
  messages: {
    id: string;
    fromMemberId: string;
    toMemberId: string;
    matterId: string | null;
    subject: string;
    body: string;
    acknowledgedAt: string | null;
    createdAt: string;
  }[];
  assets: FamilyAssetLocation[];
  governanceItems: GovernanceItemRecord[];
  ledger: {
    id: string;
    seq: number;
    createdAt: string;
    actorName: string;
    action: string;
    target: string;
    detail: string;
    deviceId: string;
    prevHash: string;
    hash: string;
  }[];
  chainVerification: ChainVerification;
}

function fallbackPerson(roleKey: RoleKey, label: string): PersonRecord {
  return {
    id: roleKey,
    name: label,
    roleLabel: label,
    group: roleKey === 'p' || roleKey === 'f' ? 'Family' : roleKey === 'a' || roleKey === 'n' ? 'Adviser' : 'Staff',
    scopeSummary: 'Circle-derived seat',
    email: '',
    visibilityRule: 'Scoped by active circles',
  };
}

export function hydrateWorkspaceFromServer(payload: ServerWorkspacePayload): FamilyWorkspace {
  const memberById = new Map<string, MemberRecord>();
  for (const m of payload.members) memberById.set(m.id, m);

  const circleNameById = new Map<string, string>();
  for (const c of payload.circles) circleNameById.set(c.id, c.name);

  const now = new Date();
  const activeCircleIdsByMember = new Map<string, string[]>();
  for (const cm of payload.circleMembers) {
    if (new Date(cm.startAt) <= now && (!cm.endAt || new Date(cm.endAt) > now)) {
      const list = activeCircleIdsByMember.get(cm.memberId) || [];
      list.push(circleNameById.get(cm.circleId) || 'Circle');
      activeCircleIdsByMember.set(cm.memberId, list);
    }
  }

  const enrichedMembers: MemberRecord[] = payload.members.map((m) => ({
    ...m,
    circleNames: activeCircleIdsByMember.get(m.id) || [],
  }));

  const findByCircle = (needle: string): MemberRecord | undefined =>
    enrichedMembers.find((m) =>
      (m.circleNames || []).some((cn) => cn.toLowerCase().includes(needle))
    );

  const principalMem = findByCircle('principal') || payload.currentMember;
  const managerMem = findByCircle('office manager') || principalMem;
  const lawyerMem = enrichedMembers.find((m) => /law/i.test(m.roleLabel)) || findByCircle('adviser');
  const acctMem = enrichedMembers.find((m) => /account|tax/i.test(m.roleLabel));
  const familyMem = findByCircle('family member');
  const adminMem = findByCircle('administrator');

  const toPerson = (roleKey: RoleKey, m: MemberRecord | undefined, label: string): PersonRecord =>
    m
      ? {
          id: roleKey,
          memberId: m.id,
          name: m.displayName,
          roleLabel: m.roleLabel,
          group:
            roleKey === 'p' || roleKey === 'f'
              ? 'Family'
              : roleKey === 'a' || roleKey === 'n'
              ? 'Adviser'
              : 'Staff',
          scopeSummary: m.visibilityNote || (m.circleNames || []).join(', '),
          email: m.email || '',
          visibilityRule: m.visibilityNote || `Circles: ${(m.circleNames || []).join(', ') || 'None'}`,
        }
      : fallbackPerson(roleKey, label);

  const people: Record<RoleKey, PersonRecord> = {
    p: toPerson('p', principalMem, 'Principal'),
    m: toPerson('m', managerMem, 'Office manager'),
    a: toPerson('a', lawyerMem, 'External legal adviser'),
    n: toPerson('n', acctMem, 'External accountant'),
    f: toPerson('f', familyMem, 'Family member'),
    t: toPerson('t', adminMem, 'Administrator'),
  };

  const roleForMember = (memberId: string | null | undefined): RoleKey => {
    if (!memberId) return 'm';
    if (principalMem?.id === memberId) return 'p';
    if (managerMem?.id === memberId) return 'm';
    if (lawyerMem?.id === memberId) return 'a';
    if (acctMem?.id === memberId) return 'n';
    if (familyMem?.id === memberId) return 'f';
    if (adminMem?.id === memberId) return 't';
    return 'm';
  };

  const docById = new Map<string, VaultDocumentMeta>();
  for (const d of payload.documents) docById.set(d.id, d);

  const councilItem = payload.governanceItems.find((g) => /council/i.test(g.title));
  const charterItem = payload.governanceItems.find((g) => /charter/i.test(g.title));

  return {
    id: payload.family.id,
    name: payload.family.name,
    subtitle: payload.family.subtitle,
    isDemo: false,
    createdAt: formatIsoDateShort(payload.family.createdAt, 'Active workspace'),
    rules: {
      structure: payload.family.structure,
      region: payload.family.region,
      primaryWorkflow: payload.family.primaryWorkflow,
      principalThreshold: payload.family.principalThreshold,
      defaultClassification: payload.family.defaultClassification,
      twoPersonApproval: payload.family.twoPersonApproval,
      aiEnabled: payload.family.aiEnabled,
    },
    people,
    extraFamilyMembers: enrichedMembers
      .filter((m) => m.status === 'recorded')
      .map((m) => ({ name: m.displayName, relationship: m.relationshipLabel })),
    extraInvitations: payload.invitations
      .filter((inv) => !inv.acceptedAt)
      .map((inv) => ({
        name: inv.displayName,
        email: inv.email,
        role: inv.roleLabel,
      })),
    matters: payload.matters.map((m) => ({
      id: m.id,
      code: m.code,
      title: m.title,
      ownerId: m.ownerMemberId ? roleForMember(m.ownerMemberId) : '',
      ownerMemberId: m.ownerMemberId,
      ownerName: m.ownerMemberId ? memberById.get(m.ownerMemberId)?.displayName || 'Assigned' : 'Unassigned',
      status: m.status,
      priority: m.priority,
      due: formatIsoDateShort(m.dueAt, 'No date'),
      dueAt: m.dueAt,
      amountUsd: m.amountUsd,
      entity: m.entity,
      asset: m.asset || undefined,
      classification: m.classification,
      soon: !!m.dueAt && new Date(m.dueAt).getTime() - Date.now() < 30 * 86400_000,
      nextFallback: m.nextFallback || undefined,
      packageSubmitted: m.packageSubmitted,
      decisionStatus: m.decisionStatus || undefined,
      participants: m.participantMemberIds.map(roleForMember),
      participantMemberIds: m.participantMemberIds,
      participantNames: m.participantMemberIds
        .map((pid) => memberById.get(pid)?.displayName)
        .filter((x): x is string => !!x),
    })),
    tasks: payload.tasks.map((t) => {
      const dueMs = t.dueAt ? new Date(t.dueAt).getTime() : null;
      const docName = t.evidenceDocId ? docById.get(t.evidenceDocId)?.name || t.evidenceDocId : undefined;
      return {
        id: t.id,
        matterId: t.matterId,
        title: t.title,
        ownerId: roleForMember(t.ownerMemberId),
        ownerMemberId: t.ownerMemberId,
        ownerName: memberById.get(t.ownerMemberId)?.displayName || 'Assigned',
        phase: t.phase,
        status: t.status,
        due: formatIsoDateShort(t.dueAt, undefined),
        dueAt: t.dueAt,
        late: t.status !== 'done' && dueMs !== null && dueMs < Date.now(),
        blockedReason: t.blockedReason || undefined,
        evidence: docName,
        evidenceDocId: t.evidenceDocId,
      };
    }),
    decisions: payload.decisions.map((d) => ({
      id: d.id,
      code: d.code,
      matterId: d.matterId,
      title: d.title,
      status: d.status,
      amountLabel: d.amountUsd ? `$${d.amountUsd.toLocaleString()}` : 'Governance policy',
      amountUsd: d.amountUsd,
      preparedBy: d.preparedByMemberId
        ? memberById.get(d.preparedByMemberId)?.displayName || 'Office Manager'
        : 'Office Manager',
      preparedByMemberId: d.preparedByMemberId,
      requestedByMemberId: d.requestedByMemberId,
      authority: principalMem?.displayName || 'Principal circle',
      rationale: d.rationale,
      riskNote: d.riskNote,
      note: d.note || undefined,
      breakGlassRequestedAt: d.breakGlassRequestedAt || null,
      breakGlassUnlockAt: d.breakGlassUnlockAt || null,
      breakGlassRequestedByMemberId: d.breakGlassRequestedByMemberId || null,
      approvals: payload.approvals.filter((a) => a.decisionId === d.id),
    })),
    obligations: payload.obligations.map((ob) => {
      const timing = computeClockObligationTiming({
        dueAt: ob.dueAt,
        status: ob.status,
        acknowledgedAt: ob.acknowledgedAt,
      });
      return {
        id: ob.id,
        title: ob.title,
        ownerId: roleForMember(ob.ownerMemberId),
        ownerMemberId: ob.ownerMemberId,
        ownerName: memberById.get(ob.ownerMemberId)?.displayName || 'Owner',
        backupMemberId: ob.backupMemberId,
        backupName: ob.backupMemberId ? memberById.get(ob.backupMemberId)?.displayName || null : null,
        due: formatIsoDateShort(ob.dueAt, 'None'),
        dueAt: ob.dueAt,
        status: timing.computedStatus,
        recurrence: ob.recurrence,
        soon: timing.isSoon,
        evidenceNote: ob.evidenceNote || undefined,
        acknowledgedAt: ob.acknowledgedAt,
        timing,
      };
    }),
    ledger: payload.ledger.map((l) => ({
      id: l.id,
      seq: l.seq,
      time: formatIsoLocalTimestamp(l.createdAt),
      createdAt: l.createdAt,
      actor: l.actorName,
      action: l.action,
      ref: l.target,
      detail: l.detail,
      deviceId: l.deviceId,
      prevHash: l.prevHash,
      hash: l.hash,
    })),
    inbox: payload.messages.map((msg) => ({
      id: msg.id,
      from: roleForMember(msg.fromMemberId),
      to: roleForMember(msg.toMemberId),
      fromMemberId: msg.fromMemberId,
      toMemberId: msg.toMemberId,
      fromName: memberById.get(msg.fromMemberId)?.displayName || 'Member',
      toName: memberById.get(msg.toMemberId)?.displayName || 'Member',
      subject: msg.subject,
      body: msg.body,
      matterId: msg.matterId || '',
      when: formatIsoLocalTimestamp(msg.createdAt),
      createdAt: msg.createdAt,
      acknowledged: !!msg.acknowledgedAt,
    })),
    assets: payload.assets,
    familyCouncilAttending: !!councilItem?.attendingMemberIds.includes(payload.currentMember.id),
    charterCommentSubmitted: !!charterItem?.reviewedMemberIds.includes(payload.currentMember.id),
    currentMember: payload.currentMember,
    isPrincipal: payload.isPrincipal,
    canCountersign: payload.canCountersign,
    aiCircleEnabled: payload.aiCircleEnabled,
    scopes: payload.scopes,
    derivedTabs: payload.derivedTabs,
    circles: payload.circles,
    circleMembers: payload.circleMembers,
    membersList: enrichedMembers,
    invitationsList: payload.invitations,
    documentsList: payload.documents,
    governanceItems: payload.governanceItems,
    approvalsList: payload.approvals,
    chainVerification: payload.chainVerification,
  };
}

export function fetchMe(): Promise<ServerMeResponse> {
  return apiRequest<ServerMeResponse>('/api/me');
}

export function registerDeviceSession(payload: {
  deviceLabel: string;
  familyId?: string;
  trustedDays?: number;
}) {
  return apiRequest<{ session: DeviceSessionRecord }>('/api/sessions/register', {
    method: 'POST',
    body: payload,
  });
}

export function revokeDeviceSession(sessionId: string) {
  return apiRequest<{ ok: boolean; revokedId: string }>(
    `/api/sessions/${encodeURIComponent(sessionId)}`,
    { method: 'DELETE' }
  );
}

export function setApprovalPin(pin: string) {
  return apiRequest<{ ok: boolean }>('/api/me/pin', {
    method: 'POST',
    body: { pin },
  });
}

export function verifyApprovalPin(pin: string) {
  return apiRequest<{ ok: boolean; configured: boolean }>('/api/me/verify-pin', {
    method: 'POST',
    body: { pin },
  });
}

export function previewInvitation(token: string) {
  return apiRequest<{
    invitation: {
      id: string;
      familyId: string;
      familyName: string;
      email: string;
      displayName: string;
      roleLabel: string;
      expiresAt: string;
      acceptedAt: string | null;
      expired: boolean;
    };
  }>(`/api/invitations/preview?token=${encodeURIComponent(token)}`, { skipAuth: true });
}

export function acceptInvitation(token: string) {
  return apiRequest<{ ok: boolean; familyId: string; memberId: string }>(
    '/api/invitations/accept',
    { method: 'POST', body: { token } }
  );
}

export function createFamilyWorkspace(payload: {
  name: string;
  structure: string;
  region: string;
  adminName: string;
  adminEmail: string;
  backupName?: string;
  backupEmail?: string;
  familyMembers: { name: string; relationship: string }[];
  teamInvites: { name: string; email: string; role: string }[];
  primaryWorkflow: string;
  principalThreshold: string;
  defaultClassification: string;
  twoPersonApproval: boolean;
}) {
  return apiRequest<{
    familyId: string;
    generatedInvites: {
      displayName: string;
      email: string;
      roleLabel: string;
      inviteUrl: string;
      expiresAt: string;
    }[];
  }>('/api/families', { method: 'POST', body: payload });
}

export function fetchWorkspace(familyId: string): Promise<ServerWorkspacePayload> {
  return apiRequest<ServerWorkspacePayload>(
    `/api/families/${encodeURIComponent(familyId)}/workspace`
  );
}

export function createMatterApi(
  familyId: string,
  payload: {
    title: string;
    dueAt?: string;
    priority: string;
    amountUsd: number;
    entity: string;
    ownerMemberId?: string | null;
    classification?: string;
    participantMemberIds?: string[];
  }
) {
  return apiRequest(`/api/families/${encodeURIComponent(familyId)}/matters`, {
    method: 'POST',
    body: payload,
  });
}

export function assignMatterOwnerApi(
  familyId: string,
  matterId: string,
  ownerMemberId: string
) {
  return apiRequest(
    `/api/families/${encodeURIComponent(familyId)}/matters/${encodeURIComponent(matterId)}/assign`,
    { method: 'PATCH', body: { ownerMemberId } }
  );
}

export function addTaskApi(
  familyId: string,
  matterId: string,
  payload: { title: string; ownerMemberId: string; phase: 0 | 1; dueAt?: string }
) {
  return apiRequest(
    `/api/families/${encodeURIComponent(familyId)}/matters/${encodeURIComponent(matterId)}/tasks`,
    { method: 'POST', body: payload }
  );
}

export function updateTaskApi(
  familyId: string,
  taskId: number,
  payload: { action: 'complete' | 'resolve_blocker' | 'block'; blockedReason?: string; evidenceDocId?: string }
) {
  return apiRequest(
    `/api/families/${encodeURIComponent(familyId)}/tasks/${encodeURIComponent(String(taskId))}`,
    { method: 'PATCH', body: payload }
  );
}

export function submitDecisionPackageApi(familyId: string, matterId: string) {
  return apiRequest(
    `/api/families/${encodeURIComponent(familyId)}/matters/${encodeURIComponent(matterId)}/submit`,
    { method: 'POST' }
  );
}

export function actOnDecisionApi(
  familyId: string,
  decisionId: string,
  payload: {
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
  }
) {
  return apiRequest<{ decision: unknown; awaitingSecondApprover: boolean }>(
    `/api/families/${encodeURIComponent(familyId)}/decisions/${encodeURIComponent(decisionId)}/act`,
    { method: 'POST', body: payload }
  );
}

export function verifyCloseMatterApi(familyId: string, matterId: string) {
  return apiRequest(
    `/api/families/${encodeURIComponent(familyId)}/matters/${encodeURIComponent(matterId)}/verify-close`,
    { method: 'POST' }
  );
}

export function reopenMatterApi(familyId: string, matterId: string, reason: string) {
  return apiRequest(
    `/api/families/${encodeURIComponent(familyId)}/matters/${encodeURIComponent(matterId)}/reopen`,
    { method: 'POST', body: { reason } }
  );
}

export function addObligationApi(
  familyId: string,
  payload: {
    title: string;
    dueAt: string;
    recurrence: string;
    ownerMemberId: string;
    backupMemberId?: string;
  }
) {
  return apiRequest(`/api/families/${encodeURIComponent(familyId)}/obligations`, {
    method: 'POST',
    body: payload,
  });
}

export function fulfilObligationApi(familyId: string, obligationId: string) {
  return apiRequest(
    `/api/families/${encodeURIComponent(familyId)}/obligations/${encodeURIComponent(obligationId)}/fulfil`,
    { method: 'POST', body: {} }
  );
}

export function acknowledgeObligationApi(familyId: string, obligationId: string) {
  return apiRequest(
    `/api/families/${encodeURIComponent(familyId)}/obligations/${encodeURIComponent(obligationId)}/acknowledge`,
    { method: 'POST', body: {} }
  );
}

export function uploadDocumentApi(
  familyId: string,
  payload: {
    name: string;
    mimeType: string;
    contentBase64: string;
    matterId?: string | null;
    classification: string;
    sealed: boolean;
    sealedIv?: string | null;
    aiReadable: boolean;
    expiresAt?: string | null;
    extractedText?: string;
    pageCount?: number;
  }
) {
  return apiRequest<{ document: VaultDocumentMeta }>(
    `/api/families/${encodeURIComponent(familyId)}/documents`,
    { method: 'POST', body: payload }
  );
}

export function getDocumentContent(familyId: string, docId: string) {
  return apiRequest<{
    document: VaultDocumentMeta & {
      contentBase64: string;
      sealedIv: string | null;
      extractedText: string;
    };
  }>(`/api/families/${encodeURIComponent(familyId)}/documents/${encodeURIComponent(docId)}/content`);
}

export function updateDocumentPolicyApi(
  familyId: string,
  docId: string,
  payload: { aiReadable?: boolean; classification?: string; expiresAt?: string | null }
) {
  return apiRequest<{ document: VaultDocumentMeta }>(
    `/api/families/${encodeURIComponent(familyId)}/documents/${encodeURIComponent(docId)}`,
    { method: 'PATCH', body: payload }
  );
}

export function sendMessageApi(
  familyId: string,
  payload: { toMemberId: string; matterId?: string | null; subject: string; body: string }
) {
  return apiRequest(`/api/families/${encodeURIComponent(familyId)}/messages`, {
    method: 'POST',
    body: payload,
  });
}

export function acknowledgeMessageApi(familyId: string, messageId: string) {
  return apiRequest(
    `/api/families/${encodeURIComponent(familyId)}/messages/${encodeURIComponent(messageId)}/acknowledge`,
    { method: 'POST' }
  );
}

export function updateHouseRulesApi(
  familyId: string,
  payload: {
    principalThreshold?: string;
    twoPersonApproval?: boolean;
    defaultClassification?: string;
    aiEnabled?: boolean;
  }
) {
  return apiRequest(`/api/families/${encodeURIComponent(familyId)}/rules`, {
    method: 'PATCH',
    body: payload,
  });
}

export function updateCirclePolicyApi(
  familyId: string,
  circleId: string,
  payload: { aiEnabled?: boolean; scopes?: CircleScopes }
) {
  return apiRequest(
    `/api/families/${encodeURIComponent(familyId)}/circles/${encodeURIComponent(circleId)}`,
    { method: 'PATCH', body: payload }
  );
}

export function createInvitationApi(
  familyId: string,
  payload: { displayName: string; email: string; roleLabel: string; circleId: string }
) {
  return apiRequest<{
    invitation: InvitationSummary;
    inviteUrl: string;
  }>(`/api/families/${encodeURIComponent(familyId)}/invitations`, {
    method: 'POST',
    body: payload,
  });
}

export function createAssetApi(
  familyId: string,
  payload: Omit<FamilyAssetLocation, 'id'>
) {
  return apiRequest(`/api/families/${encodeURIComponent(familyId)}/assets`, {
    method: 'POST',
    body: payload,
  });
}

export function respondGovernanceApi(
  familyId: string,
  itemId: string,
  mode: 'attend' | 'review'
) {
  return apiRequest(
    `/api/families/${encodeURIComponent(familyId)}/governance/${encodeURIComponent(itemId)}/respond`,
    { method: 'POST', body: { mode } }
  );
}

export function askServerRecordApi(familyId: string, query: string) {
  return apiRequest<{
    text: string;
    sources: string[];
    readCount: number;
    policyNote?: string;
  }>(`/api/families/${encodeURIComponent(familyId)}/ask`, {
    method: 'POST',
    body: { query },
  });
}

export function exportWorkspaceBundleApi(familyId: string) {
  return apiRequest<Record<string, unknown>>(
    `/api/families/${encodeURIComponent(familyId)}/export`
  );
}

