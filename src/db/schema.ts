import {
  pgTable,
  text,
  boolean,
  integer,
  timestamp,
  jsonb,
  serial,
  doublePrecision,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export type AccessLevel = 'none' | 'view' | 'edit' | 'countersign' | 'approve';
export type SectionKey =
  | 'Command'
  | 'Matters'
  | 'Maps'
  | 'Decisions'
  | 'Obligations'
  | 'People'
  | 'Inbox'
  | 'Brief'
  | 'Ask'
  | 'Ledger'
  | 'Logic'
  | 'Assignments'
  | 'Family'
  | 'Documents'
  | 'Settings';

export type CircleScopes = Record<SectionKey, AccessLevel>;

export const users = pgTable('users', {
  uid: text('uid').primaryKey(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull(),
  emailVerified: boolean('email_verified').notNull().default(false),
  approvalPinHash: text('approval_pin_hash'),
  pinFailedAttempts: integer('pin_failed_attempts').notNull().default(0),
  pinLastFailedAt: timestamp('pin_last_failed_at', { withTimezone: true }),
  pinLockedUntil: timestamp('pin_locked_until', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const deviceSessions = pgTable('device_sessions', {
  id: text('id').primaryKey(),
  userUid: text('user_uid')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  familyId: text('family_id'),
  deviceLabel: text('device_label').notNull(),
  trustedUntil: timestamp('trusted_until', { withTimezone: true }).notNull(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const families = pgTable('families', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  subtitle: text('subtitle').notNull(),
  structure: text('structure').notNull(),
  region: text('region').notNull(),
  primaryWorkflow: text('primary_workflow').notNull(),
  principalThreshold: text('principal_threshold').notNull(),
  defaultClassification: text('default_classification').notNull(),
  twoPersonApproval: boolean('two_person_approval').notNull().default(true),
  aiEnabled: boolean('ai_enabled').notNull().default(true),
  createdByUid: text('created_by_uid').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const circles = pgTable('circles', {
  id: text('id').primaryKey(),
  familyId: text('family_id')
    .notNull()
    .references(() => families.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  isPrincipal: boolean('is_principal').notNull().default(false),
  aiEnabled: boolean('ai_enabled').notNull().default(true),
  scopes: jsonb('scopes').$type<CircleScopes>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const members = pgTable('members', {
  id: text('id').primaryKey(),
  familyId: text('family_id')
    .notNull()
    .references(() => families.id, { onDelete: 'cascade' }),
  userUid: text('user_uid'),
  email: text('email'),
  displayName: text('display_name').notNull(),
  relationshipLabel: text('relationship_label').notNull(),
  roleLabel: text('role_label').notNull(),
  status: text('status').notNull().default('recorded'), // active | invited | recorded | suspended
  visibilityNote: text('visibility_note').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const circleMembers = pgTable('circle_members', {
  id: text('id').primaryKey(),
  familyId: text('family_id')
    .notNull()
    .references(() => families.id, { onDelete: 'cascade' }),
  memberId: text('member_id')
    .notNull()
    .references(() => members.id, { onDelete: 'cascade' }),
  circleId: text('circle_id')
    .notNull()
    .references(() => circles.id, { onDelete: 'cascade' }),
  startAt: timestamp('start_at', { withTimezone: true }).notNull().defaultNow(),
  endAt: timestamp('end_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const invitations = pgTable('invitations', {
  id: text('id').primaryKey(),
  familyId: text('family_id')
    .notNull()
    .references(() => families.id, { onDelete: 'cascade' }),
  memberId: text('member_id')
    .notNull()
    .references(() => members.id, { onDelete: 'cascade' }),
  circleId: text('circle_id')
    .notNull()
    .references(() => circles.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  displayName: text('display_name').notNull(),
  roleLabel: text('role_label').notNull(),
  tokenHash: text('token_hash').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  acceptedAt: timestamp('accepted_at', { withTimezone: true }),
  createdByUid: text('created_by_uid').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const matters = pgTable('matters', {
  id: text('id').primaryKey(),
  familyId: text('family_id')
    .notNull()
    .references(() => families.id, { onDelete: 'cascade' }),
  code: text('code').notNull(),
  title: text('title').notNull(),
  ownerMemberId: text('owner_member_id'),
  status: text('status').notNull().default('Open'),
  priority: text('priority').notNull().default('Medium'),
  dueAt: timestamp('due_at', { withTimezone: true }),
  amountUsd: integer('amount_usd').notNull().default(0),
  entity: text('entity').notNull(),
  asset: text('asset'),
  classification: text('classification').notNull().default('Confidential'),
  participantMemberIds: jsonb('participant_member_ids').$type<string[]>().notNull(),
  packageSubmitted: boolean('package_submitted').notNull().default(false),
  decisionStatus: text('decision_status'),
  nextFallback: text('next_fallback'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const tasks = pgTable('tasks', {
  id: serial('id').primaryKey(),
  familyId: text('family_id')
    .notNull()
    .references(() => families.id, { onDelete: 'cascade' }),
  matterId: text('matter_id')
    .notNull()
    .references(() => matters.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  ownerMemberId: text('owner_member_id').notNull(),
  phase: integer('phase').notNull().default(0),
  status: text('status').notNull().default('todo'),
  dueAt: timestamp('due_at', { withTimezone: true }),
  blockedReason: text('blocked_reason'),
  evidenceDocId: text('evidence_doc_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const decisions = pgTable('decisions', {
  id: text('id').primaryKey(),
  familyId: text('family_id')
    .notNull()
    .references(() => families.id, { onDelete: 'cascade' }),
  matterId: text('matter_id')
    .notNull()
    .references(() => matters.id, { onDelete: 'cascade' }),
  code: text('code').notNull(),
  title: text('title').notNull(),
  status: text('status').notNull().default('Pending'),
  amountUsd: integer('amount_usd').notNull().default(0),
  preparedByMemberId: text('prepared_by_member_id'),
  requestedByMemberId: text('requested_by_member_id'),
  rationale: text('rationale').notNull(),
  riskNote: text('risk_note').notNull(),
  note: text('note'),
  breakGlassRequestedAt: timestamp('break_glass_requested_at', { withTimezone: true }),
  breakGlassUnlockAt: timestamp('break_glass_unlock_at', { withTimezone: true }),
  breakGlassRequestedByMemberId: text('break_glass_requested_by_member_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const approvals = pgTable('approvals', {
  id: text('id').primaryKey(),
  familyId: text('family_id')
    .notNull()
    .references(() => families.id, { onDelete: 'cascade' }),
  decisionId: text('decision_id')
    .notNull()
    .references(() => decisions.id, { onDelete: 'cascade' }),
  approverMemberId: text('approver_member_id').notNull(),
  approverUserUid: text('approver_user_uid').notNull(),
  action: text('action').notNull(),
  note: text('note'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const obligations = pgTable('obligations', {
  id: text('id').primaryKey(),
  familyId: text('family_id')
    .notNull()
    .references(() => families.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  ownerMemberId: text('owner_member_id').notNull(),
  backupMemberId: text('backup_member_id'),
  dueAt: timestamp('due_at', { withTimezone: true }),
  status: text('status').notNull().default('Pending'),
  recurrence: text('recurrence').notNull().default('Yearly'),
  evidenceNote: text('evidence_note'),
  acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
  remindedWindows: jsonb('reminded_windows').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const documents = pgTable('documents', {
  id: text('id').primaryKey(),
  familyId: text('family_id')
    .notNull()
    .references(() => families.id, { onDelete: 'cascade' }),
  matterId: text('matter_id'),
  name: text('name').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  storagePath: text('storage_path').notNull(),
  classification: text('classification').notNull().default('Confidential'),
  sealed: boolean('sealed').notNull().default(false),
  aiReadable: boolean('ai_readable').notNull().default(true),
  version: integer('version').notNull().default(1),
  parentDocId: text('parent_doc_id'),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  extractedText: text('extracted_text').notNull().default(''),
  pageCount: integer('page_count').notNull().default(1),
  contentBase64: text('content_base64').notNull(),
  sealedIv: text('sealed_iv'),
  sealedSalt: text('sealed_salt'),
  uploadedByMemberId: text('uploaded_by_member_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const messages = pgTable('messages', {
  id: text('id').primaryKey(),
  familyId: text('family_id')
    .notNull()
    .references(() => families.id, { onDelete: 'cascade' }),
  fromMemberId: text('from_member_id').notNull(),
  toMemberId: text('to_member_id').notNull(),
  matterId: text('matter_id'),
  subject: text('subject').notNull(),
  body: text('body').notNull(),
  acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const assets = pgTable('assets', {
  id: text('id').primaryKey(),
  familyId: text('family_id')
    .notNull()
    .references(() => families.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  category: text('category').notNull(),
  entity: text('entity').notNull(),
  city: text('city').notNull(),
  country: text('country').notNull(),
  address: text('address').notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  estimatedValue: text('estimated_value').notNull(),
  status: text('status').notNull(),
  custodianNote: text('custodian_note').notNull(),
  matterId: text('matter_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const governanceItems = pgTable('governance_items', {
  id: text('id').primaryKey(),
  familyId: text('family_id')
    .notNull()
    .references(() => families.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  subtitle: text('subtitle').notNull(),
  eventAt: timestamp('event_at', { withTimezone: true }),
  attendingMemberIds: jsonb('attending_member_ids').$type<string[]>().notNull().default([]),
  reviewedMemberIds: jsonb('reviewed_member_ids').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const auditLog = pgTable(
  'audit_log',
  {
    id: text('id').primaryKey(),
    seq: integer('seq').notNull(),
    familyId: text('family_id')
      .notNull()
      .references(() => families.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    actorMemberId: text('actor_member_id'),
    actorUid: text('actor_uid').notNull(),
    actorName: text('actor_name').notNull(),
    action: text('action').notNull(),
    target: text('target').notNull(),
    detail: text('detail').notNull(),
    deviceId: text('device_id').notNull(),
    prevHash: text('prev_hash').notNull(),
    hash: text('hash').notNull(),
  },
  (table) => [uniqueIndex('audit_log_family_seq_uidx').on(table.familyId, table.seq)]
);
