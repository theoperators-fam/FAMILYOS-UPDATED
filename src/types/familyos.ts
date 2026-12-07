export type ThemePreference = 'auto' | 'day' | 'night';
export type ResolvedTheme = 'day' | 'night';

export type RoleKey = 'p' | 'm' | 'a' | 'n' | 'f' | 't';
export type AccessLevel = 'none' | 'view' | 'edit' | 'countersign' | 'approve';

export type TabId =
  | 'Command'
  | 'Matters'
  | 'Maps'
  | 'Decisions'
  | 'Obligations'
  | 'Documents'
  | 'People'
  | 'Inbox'
  | 'Brief'
  | 'Ask'
  | 'Ledger'
  | 'Logic'
  | 'Assignments'
  | 'Family'
  | 'Settings';

export type CircleScopes = Record<TabId, AccessLevel>;

export type MatterStatus =
  | 'Open'
  | 'Waiting'
  | 'Ready for Decision'
  | 'In Execution'
  | 'Completed'
  | 'Closed'
  | 'On Hold';

export type TaskStatus = 'todo' | 'prog' | 'block' | 'done';

export interface PersonRecord {
  id: RoleKey;
  memberId?: string;
  name: string;
  roleLabel: string;
  group: 'Family' | 'Staff' | 'Adviser';
  scopeSummary: string;
  email: string;
  visibilityRule: string;
}

export interface CircleRecord {
  id: string;
  familyId: string;
  name: string;
  isPrincipal: boolean;
  aiEnabled: boolean;
  scopes: CircleScopes;
}

export interface CircleMemberRecord {
  id: string;
  memberId: string;
  circleId: string;
  startAt: string;
  endAt: string | null;
}

export interface MemberRecord {
  id: string;
  familyId: string;
  userUid: string | null;
  email: string | null;
  displayName: string;
  relationshipLabel: string;
  roleLabel: string;
  status: 'active' | 'invited' | 'recorded' | 'suspended';
  visibilityNote: string;
  circleNames?: string[];
}

export interface TaskItem {
  id: number;
  matterId: string;
  title: string;
  ownerId: RoleKey;
  ownerMemberId?: string;
  ownerName?: string;
  phase: 0 | 1;
  status: TaskStatus;
  due?: string;
  dueAt?: string | null;
  late?: boolean;
  blockedReason?: string;
  evidence?: string;
  evidenceDocId?: string | null;
}

export interface MatterItem {
  id: string;
  code?: string;
  title: string;
  ownerId: RoleKey | '';
  ownerMemberId?: string | null;
  ownerName?: string;
  status: MatterStatus;
  priority: 'High' | 'Medium' | 'Low';
  due: string;
  dueAt?: string | null;
  amountUsd?: number;
  entity?: string;
  asset?: string;
  classification?: string;
  soon?: boolean;
  nextFallback?: string;
  packageSubmitted?: boolean;
  decisionStatus?: 'Approved' | 'Rejected' | 'Pending';
  participants: RoleKey[];
  participantMemberIds?: string[];
  participantNames?: string[];
}

export interface ApprovalRecord {
  id: string;
  decisionId: string;
  approverMemberId: string;
  approverUserUid: string;
  action: string;
  note: string | null;
  createdAt: string;
}

export interface DecisionItem {
  id: string;
  code?: string;
  matterId: string;
  title: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  amountLabel: string;
  amountUsd: number;
  preparedBy: string;
  preparedByMemberId?: string | null;
  requestedByMemberId?: string | null;
  authority: string;
  rationale: string;
  riskNote: string;
  note?: string;
  breakGlassRequestedAt?: string | null;
  breakGlassUnlockAt?: string | null;
  breakGlassRequestedByMemberId?: string | null;
  approvals?: ApprovalRecord[];
}

export interface ObligationTiming {
  computedStatus: 'Overdue' | 'Pending' | 'Fulfilled' | 'Waived';
  isOverdue: boolean;
  isSoon: boolean;
  daysUntilDue: number | null;
  reminderWindow: 'T-30' | 'T-7' | 'T-1' | 'OVERDUE' | null;
  escalateToBackup: boolean;
}

export interface ObligationItem {
  id: string;
  title: string;
  ownerId: RoleKey;
  ownerMemberId?: string;
  ownerName?: string;
  backupMemberId?: string | null;
  backupName?: string | null;
  due: string;
  dueAt?: string | null;
  status: 'Overdue' | 'Pending' | 'Fulfilled' | 'Waived';
  recurrence: string;
  soon?: boolean;
  evidenceNote?: string;
  acknowledgedAt?: string | null;
  timing?: ObligationTiming;
}

export interface VaultDocumentMeta {
  id: string;
  familyId: string;
  matterId: string | null;
  name: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
  classification: 'Ordinary' | 'Confidential' | 'Highly sensitive' | string;
  sealed: boolean;
  aiReadable: boolean;
  version: number;
  parentDocId: string | null;
  expiresAt: string | null;
  pageCount: number;
  uploadedByMemberId: string;
  createdAt: string;
}

export interface LedgerEntry {
  id: string;
  seq?: number;
  time: string;
  createdAt?: string;
  actor: string;
  action: string;
  ref: string;
  detail: string;
  deviceId?: string;
  prevHash?: string;
  hash?: string;
}

export interface InboxMessage {
  id: string;
  from: RoleKey;
  to: RoleKey;
  fromMemberId?: string;
  toMemberId?: string;
  fromName?: string;
  toName?: string;
  subject: string;
  body: string;
  matterId: string;
  when: string;
  createdAt?: string;
  acknowledged: boolean;
}

export interface GovernanceItemRecord {
  id: string;
  title: string;
  subtitle: string;
  eventAt: string | null;
  attendingMemberIds: string[];
  reviewedMemberIds: string[];
}

export interface HouseRules {
  structure: 'Single-family office' | 'Multi-family office';
  region: string;
  primaryWorkflow: string;
  principalThreshold: '$50,000' | '$250,000' | '$1,000,000' | 'Every decision';
  defaultClassification: 'Ordinary' | 'Confidential' | 'Highly sensitive';
  twoPersonApproval: boolean;
  aiEnabled?: boolean;
}

export type AssetCategory =
  | 'Real Estate'
  | 'Operating & Logistics'
  | 'Custody & Trust'
  | 'Philanthropy';

export interface FamilyAssetLocation {
  id: string;
  name: string;
  category: AssetCategory;
  entity: string;
  city: string;
  country: string;
  address: string;
  lat: number;
  lng: number;
  estimatedValue: string;
  status: string;
  custodianNote: string;
  matterId?: string;
}

export interface ChainVerification {
  verified: boolean;
  count: number;
  brokenAtSeq?: number;
}

export interface InvitationSummary {
  id: string;
  email: string;
  displayName: string;
  roleLabel: string;
  expiresAt: string;
  acceptedAt: string | null;
}

export interface DeviceSessionRecord {
  id: string;
  userUid: string;
  familyId: string | null;
  deviceLabel: string;
  trustedUntil: string;
  lastSeenAt: string;
  revokedAt: string | null;
  createdAt: string;
}

export interface FamilyWorkspace {
  id: string;
  name: string;
  subtitle: string;
  isDemo: boolean;
  createdAt: string;
  rules: HouseRules;
  people: Record<RoleKey, PersonRecord>;
  extraFamilyMembers: { name: string; relationship: string }[];
  extraInvitations: { name: string; email: string; role: string }[];
  matters: MatterItem[];
  tasks: TaskItem[];
  decisions: DecisionItem[];
  obligations: ObligationItem[];
  ledger: LedgerEntry[];
  inbox: InboxMessage[];
  assets?: FamilyAssetLocation[];
  familyCouncilAttending: boolean;
  charterCommentSubmitted: boolean;
  // Server-backed governance metadata (populated for real database workspaces)
  currentMember?: MemberRecord;
  isPrincipal?: boolean;
  canCountersign?: boolean;
  aiCircleEnabled?: boolean;
  scopes?: CircleScopes;
  derivedTabs?: TabId[];
  circles?: CircleRecord[];
  circleMembers?: CircleMemberRecord[];
  membersList?: MemberRecord[];
  invitationsList?: InvitationSummary[];
  documentsList?: VaultDocumentMeta[];
  governanceItems?: GovernanceItemRecord[];
  approvalsList?: ApprovalRecord[];
  chainVerification?: ChainVerification;
}

export interface CreateFamilyDraft {
  name: string;
  structure: 'Single-family office' | 'Multi-family office';
  region: string;
  adminName: string;
  adminEmail: string;
  adminPassword: string;
  backupName: string;
  backupEmail: string;
  familyMembers: { name: string; relationship: string }[];
  teamInvites: { name: string; email: string; role: string }[];
  primaryWorkflow:
    | 'Approvals and decisions'
    | 'Property and asset matters'
    | 'Obligations and deadlines'
    | 'Family governance';
  principalThreshold: '$50,000' | '$250,000' | '$1,000,000' | 'Every decision';
  defaultClassification: 'Ordinary' | 'Confidential' | 'Highly sensitive';
  twoPersonApproval: boolean;
  confirmAuthority: boolean;
  confirmPrivacy: boolean;
}
