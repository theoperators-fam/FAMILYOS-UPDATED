import { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import { Check, CheckCircle2, Copy, X } from 'lucide-react';
import { auth, applyAuthPersistence, getDeviceLabel } from '../lib/firebase';
import { createFamilyWorkspace, registerDeviceSession } from '../utils/apiClient';
import { AnimatedWords } from './AnimatedWords';
import type { CreateFamilyDraft } from '../types/familyos';

interface GeneratedInviteLink {
  displayName: string;
  email: string;
  roleLabel: string;
  inviteUrl: string;
  expiresAt: string;
}

interface CreateFamilyWizardProps {
  authUser: { email: string; displayName: string; emailVerified: boolean } | null;
  onClose: () => void;
  onLaunchFamily: (familyId: string) => Promise<void>;
}

const STEPS = [
  'Your family office',
  'Administrators',
  'People',
  'Rules of the house',
  'Review',
];

const RELATIONSHIPS = [
  'Spouse or partner',
  'Child',
  'Parent',
  'Sibling',
  'Grandchild',
  'Other relative',
];

const TEAM_ROLES = [
  'Office manager',
  'Administrator',
  'Finance',
  'Lawyer',
  'Accountant',
  'Other adviser',
];

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function CreateFamilyWizard({
  authUser,
  onClose,
  onLaunchFamily,
}: CreateFamilyWizardProps) {
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState(1);
  const [draft, setDraft] = useState<CreateFamilyDraft>({
    name: '',
    structure: 'Single-family office',
    region: '',
    adminName: authUser?.displayName || '',
    adminEmail: authUser?.email || '',
    adminPassword: '',
    backupName: '',
    backupEmail: '',
    familyMembers: [],
    teamInvites: [],
    primaryWorkflow: 'Approvals and decisions',
    principalThreshold: '$250,000',
    defaultClassification: 'Confidential',
    twoPersonApproval: true,
    confirmAuthority: false,
    confirmPrivacy: false,
  });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [createdResult, setCreatedResult] = useState<{
    familyId: string;
    name: string;
    generatedInvites: GeneratedInviteLink[];
  } | null>(null);
  const [copiedUrl, setCopiedUrl] = useState('');

  // Step 3 temporary inputs
  const [famName, setFamName] = useState('');
  const [famRel, setFamRel] = useState('');
  const [teamName, setTeamName] = useState('');
  const [teamEmail, setTeamEmail] = useState('');
  const [teamRole, setTeamRole] = useState('');

  const thresholdDesc =
    draft.principalThreshold === 'Every decision'
      ? 'every decision needs the principal'
      : `decisions above ${draft.principalThreshold} need the principal`;

  const goStep = (nextIdx: number) => {
    setDirection(nextIdx >= step ? 1 : -1);
    setStep(nextIdx);
  };

  const ensureAuthenticated = async () => {
    if (auth.currentUser) return;
    await applyAuthPersistence(true);
    try {
      const cred = await createUserWithEmailAndPassword(
        auth,
        draft.adminEmail.trim(),
        draft.adminPassword
      );
      if (draft.adminName.trim()) {
        await updateProfile(cred.user, { displayName: draft.adminName.trim() });
      }
      try {
        await sendEmailVerification(cred.user);
      } catch {
        // Ignore transient verification email error
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('auth/email-already-in-use')) {
        await signInWithEmailAndPassword(
          auth,
          draft.adminEmail.trim(),
          draft.adminPassword
        );
      } else {
        throw err;
      }
    }
  };

  const handleGoogleSignInInline = async () => {
    setError('');
    try {
      await applyAuthPersistence(true);
      const cred = await signInWithPopup(auth, new GoogleAuthProvider());
      setDraft((d) => ({
        ...d,
        adminName: d.adminName || cred.user.displayName || '',
        adminEmail: cred.user.email || d.adminEmail,
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^Firebase:\s*/i, '') : 'Google sign-in failed.');
    }
  };

  const validateAndNext = async () => {
    setError('');
    if (step === 0) {
      if (draft.name.trim().length < 2 || !draft.region.trim()) {
        setError('Enter the family or office name and the country or region.');
        return;
      }
    }
    if (step === 1) {
      if (!draft.adminName.trim() || !EMAIL_RE.test(draft.adminEmail.trim())) {
        setError('Enter your name and a valid email.');
        return;
      }
      if (!auth.currentUser && draft.adminPassword.length < 8) {
        setError('Use a password of at least 8 characters, or sign in with Google below.');
        return;
      }
      if (draft.backupName.trim() || draft.backupEmail.trim()) {
        if (
          !draft.backupName.trim() ||
          !EMAIL_RE.test(draft.backupEmail.trim()) ||
          draft.backupEmail.trim().toLowerCase() === draft.adminEmail.trim().toLowerCase()
        ) {
          setError(
            'For the second administrator, enter a name and a different valid email, or leave both empty.'
          );
          return;
        }
      }
    }
    if (step === 4) {
      if (!draft.confirmAuthority || !draft.confirmPrivacy) {
        setError('Please confirm both statements to continue.');
        return;
      }
      setSubmitting(true);
      try {
        await ensureAuthenticated();
        const res = await createFamilyWorkspace({
          name: draft.name.trim(),
          structure: draft.structure,
          region: draft.region.trim(),
          adminName: draft.adminName.trim(),
          adminEmail: draft.adminEmail.trim(),
          backupName: draft.backupName.trim() || undefined,
          backupEmail: draft.backupEmail.trim() || undefined,
          familyMembers: draft.familyMembers,
          teamInvites: draft.teamInvites,
          primaryWorkflow: draft.primaryWorkflow,
          principalThreshold: draft.principalThreshold,
          defaultClassification: draft.defaultClassification,
          twoPersonApproval: draft.twoPersonApproval,
        });
        await registerDeviceSession({
          deviceLabel: getDeviceLabel(),
          familyId: res.familyId,
          trustedDays: 30,
        }).catch(() => {});
        setCreatedResult({
          familyId: res.familyId,
          name: draft.name.trim(),
          generatedInvites: res.generatedInvites || [],
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to create family workspace.';
        if (msg.includes('auth/operation-not-allowed')) {
          setError('Email/password sign-up is disabled in Firebase Console. Sign in with Google on Step 2 to continue.');
        } else {
          setError(msg.replace(/^Firebase:\s*/i, ''));
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }
    goStep(step + 1);
  };

  const addFamilyMember = () => {
    if (!famName.trim()) {
      setError('Enter a family member name first.');
      return;
    }
    setError('');
    setDraft((d) => ({
      ...d,
      familyMembers: [
        ...d.familyMembers,
        { name: famName.trim(), relationship: famRel.trim() || 'Other relative' },
      ],
    }));
    setFamName('');
    setFamRel('');
  };

  const addTeamInvite = () => {
    if (!teamName.trim() || !EMAIL_RE.test(teamEmail.trim())) {
      setError('Enter a name and a valid email to invite.');
      return;
    }
    setError('');
    setDraft((d) => ({
      ...d,
      teamInvites: [
        ...d.teamInvites,
        {
          name: teamName.trim(),
          email: teamEmail.trim(),
          role: teamRole.trim() || 'Other adviser',
        },
      ],
    }));
    setTeamName('');
    setTeamEmail('');
    setTeamRole('');
  };

  const copyInviteUrl = async (relativeUrl: string) => {
    const full = `${window.location.origin}${relativeUrl}`;
    await navigator.clipboard.writeText(full).catch(() => {});
    setCopiedUrl(relativeUrl);
    window.setTimeout(() => setCopiedUrl(''), 2000);
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.45 }}
      className="fixed inset-0 z-50 glass-veil flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Create family office"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 18 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 14 }}
        transition={{ duration: 0.58, ease: [0.16, 1, 0.3, 1] }}
        className="glass-panel rounded-3xl w-full max-w-2xl p-6 sm:p-8 my-auto relative overflow-hidden"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close wizard"
          className="absolute top-5 right-5 p-2 rounded-full glass-btn cursor-pointer z-10"
        >
          <X className="w-4 h-4" />
        </button>

        {createdResult ? (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
            className="space-y-5"
          >
            <div>
              <AnimatedWords
                text={`The ${createdResult.name} workspace is live.`}
                as="h1"
                className="font-serif-display text-3xl mb-1 pr-10"
              />
              <p className="text-sm" style={{ color: 'var(--mute)' }}>
                Saved to PostgreSQL with active circle boundaries and append-only audit chain.
              </p>
            </div>

            <div className="divide-y glass-surface rounded-2xl px-5" style={{ borderColor: 'var(--edge)' }}>
              <div className="py-3.5 flex items-start gap-3">
                <CheckCircle2 className="w-4 h-4 mt-1 shrink-0" style={{ color: 'var(--ok)' }} />
                <div>
                  <p className="text-sm font-medium">Principal seat active</p>
                  <p className="text-xs" style={{ color: 'var(--mute)' }}>
                    {draft.adminName} ({draft.adminEmail})
                  </p>
                </div>
              </div>
              <div className="py-3.5 flex items-start gap-3">
                <CheckCircle2 className="w-4 h-4 mt-1 shrink-0" style={{ color: 'var(--ok)' }} />
                <div>
                  <p className="text-sm font-medium">
                    {draft.familyMembers.length} family members recorded
                  </p>
                  <p className="text-xs" style={{ color: 'var(--mute)' }}>
                    Every member stored in PostgreSQL without automatic administrative access.
                  </p>
                </div>
              </div>
              <div className="py-3.5 flex items-start gap-3">
                <CheckCircle2 className="w-4 h-4 mt-1 shrink-0" style={{ color: 'var(--ok)' }} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    {createdResult.generatedInvites.length} single-use invitation links issued
                  </p>
                  <p className="text-xs mb-2" style={{ color: 'var(--mute)' }}>
                    Seats activate only after the invitee opens their link on any device and accepts.
                  </p>
                  {createdResult.generatedInvites.length > 0 && (
                    <div className="space-y-2 pt-1">
                      {createdResult.generatedInvites.map((inv) => (
                        <div
                          key={inv.inviteUrl}
                          className="glass-panel rounded-xl p-2.5 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-medium truncate">
                              {inv.displayName} · {inv.roleLabel}
                            </p>
                            <p className="truncate font-mono-tabular" style={{ color: 'var(--mute)' }}>
                              {inv.email}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => copyInviteUrl(inv.inviteUrl)}
                            className="glass-btn px-3 py-1 rounded-full text-xs inline-flex items-center gap-1 shrink-0 cursor-pointer"
                          >
                            {copiedUrl === inv.inviteUrl ? (
                              <>
                                <Check className="w-3 h-3" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>Copy link</span>
                              </>
                            )}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => onLaunchFamily(createdResult.familyId)}
                className="glass-btn-primary px-6 py-2.5 rounded-full text-sm cursor-pointer"
              >
                Launch {createdResult.name}
              </button>
            </div>
          </motion.div>
        ) : (
          <div>
            {/* Progress bars */}
            <div className="flex gap-1.5 mb-5 pr-10">
              {STEPS.map((label, idx) => (
                <div
                  key={label}
                  className="h-1 flex-1 rounded-full transition-colors duration-700"
                  style={{
                    background: idx <= step ? 'var(--accent)' : 'var(--edge)',
                  }}
                />
              ))}
            </div>

            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={step}
                initial={{ opacity: 0, x: direction * 28 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -direction * 28 }}
                transition={{ duration: 0.52, ease: [0.16, 1, 0.3, 1] }}
              >
                <p className="text-xs font-mono-tabular mb-1" style={{ color: 'var(--mute)' }}>
                  Step {step + 1} of {STEPS.length}
                </p>
                <AnimatedWords text={STEPS[step]} as="h1" className="font-serif-display text-3xl mb-2" />

                {/* Step 1 */}
                {step === 0 && (
                  <div className="space-y-4">
                    <p className="text-sm" style={{ color: 'var(--mute)' }}>
                      A private workspace for one family and everything it manages.
                    </p>
                    <div>
                      <label htmlFor="cf-name" className="block text-xs mb-1.5" style={{ color: 'var(--mute)' }}>
                        Family or office name
                      </label>
                      <input
                        id="cf-name"
                        type="text"
                        value={draft.name}
                        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                        placeholder="For example, the Aldridge Family Office"
                        className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                      />
                    </div>

                    <div>
                      <span className="block text-xs mb-1.5" style={{ color: 'var(--mute)' }}>
                        Structure
                      </span>
                      <div className="space-y-2.5">
                        {(
                          [
                            [
                              'Single-family office',
                              'One family and its entities, assets and responsibilities.',
                            ],
                            [
                              'Multi-family office',
                              'Several families, each in a fully separated space. One family never sees another.',
                            ],
                          ] as const
                        ).map(([value, desc]) => {
                          const checked = draft.structure === value;
                          return (
                            <label
                              key={value}
                              className="block rounded-2xl p-3.5 border cursor-pointer transition-colors"
                              style={{
                                borderColor: checked ? 'var(--accent)' : 'var(--edge)',
                                background: checked ? 'var(--glass-elevated)' : 'transparent',
                              }}
                            >
                              <div className="flex items-start gap-3">
                                <input
                                  type="radio"
                                  name="structure"
                                  checked={checked}
                                  onChange={() => setDraft({ ...draft, structure: value })}
                                  className="mt-1 accent-[var(--accent)]"
                                />
                                <div>
                                  <strong className="block text-sm font-medium">{value}</strong>
                                  <span className="text-xs" style={{ color: 'var(--mute)' }}>
                                    {desc}
                                  </span>
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label htmlFor="cf-region" className="block text-xs mb-1.5" style={{ color: 'var(--mute)' }}>
                        Country or region
                      </label>
                      <input
                        id="cf-region"
                        type="text"
                        value={draft.region}
                        onChange={(e) => setDraft({ ...draft, region: e.target.value })}
                        placeholder="For example, Switzerland, Rwanda, or United Kingdom"
                        className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                      />
                    </div>
                  </div>
                )}

                {/* Step 2: Administrators */}
                {step === 1 && (
                  <div className="space-y-4">
                    <p className="text-sm" style={{ color: 'var(--mute)' }}>
                      You create the workspace. A second administrator keeps it running if you are away.
                    </p>
                    <div className="grid sm:grid-cols-2 gap-3.5">
                      <div>
                        <label htmlFor="cf-an" className="block text-xs mb-1.5" style={{ color: 'var(--mute)' }}>
                          Your full name
                        </label>
                        <input
                          id="cf-an"
                          type="text"
                          value={draft.adminName}
                          onChange={(e) => setDraft({ ...draft, adminName: e.target.value })}
                          placeholder="Your name"
                          className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                        />
                      </div>
                      <div>
                        <label htmlFor="cf-ae" className="block text-xs mb-1.5" style={{ color: 'var(--mute)' }}>
                          Your email
                        </label>
                        <input
                          id="cf-ae"
                          type="email"
                          value={draft.adminEmail}
                          disabled={!!auth.currentUser}
                          onChange={(e) => setDraft({ ...draft, adminEmail: e.target.value })}
                          placeholder="you@example.com"
                          className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm disabled:opacity-70"
                        />
                      </div>
                    </div>

                    {auth.currentUser ? (
                      <div className="glass-surface rounded-xl px-3.5 py-2.5 text-xs flex items-center justify-between">
                        <span>Signed in as {auth.currentUser.email}</span>
                        <span style={{ color: 'var(--ok)' }}>Verified session</span>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <div>
                          <label htmlFor="cf-ap" className="block text-xs mb-1.5" style={{ color: 'var(--mute)' }}>
                            Password (8 characters or more)
                          </label>
                          <input
                            id="cf-ap"
                            type="password"
                            value={draft.adminPassword}
                            onChange={(e) => setDraft({ ...draft, adminPassword: e.target.value })}
                            className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={handleGoogleSignInInline}
                          className="glass-btn px-4 py-2 rounded-full text-xs cursor-pointer"
                        >
                          Or authenticate with Google
                        </button>
                      </div>
                    )}

                    <div className="pt-3 border-t" style={{ borderColor: 'var(--edge)' }}>
                      <p className="text-sm font-medium mb-2.5">Second administrator (recommended)</p>
                      <div className="grid sm:grid-cols-2 gap-3.5">
                        <div>
                          <label htmlFor="cf-bn" className="block text-xs mb-1.5" style={{ color: 'var(--mute)' }}>
                            Full name
                          </label>
                          <input
                            id="cf-bn"
                            type="text"
                            value={draft.backupName}
                            onChange={(e) => setDraft({ ...draft, backupName: e.target.value })}
                            placeholder="A trusted person or office manager"
                            className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                          />
                        </div>
                        <div>
                          <label htmlFor="cf-be" className="block text-xs mb-1.5" style={{ color: 'var(--mute)' }}>
                            Email
                          </label>
                          <input
                            id="cf-be"
                            type="email"
                            value={draft.backupEmail}
                            onChange={(e) => setDraft({ ...draft, backupEmail: e.target.value })}
                            placeholder="name@example.com"
                            className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Step 3: People */}
                {step === 2 && (
                  <div className="space-y-6">
                    <div>
                      <h3 className="font-serif-display text-xl mb-1">Family members</h3>
                      <p className="text-xs mb-3" style={{ color: 'var(--mute)' }}>
                        Every member added here is persisted to PostgreSQL without granting automatic administrative credentials.
                      </p>
                      {draft.familyMembers.length > 0 && (
                        <div className="divide-y mb-3 glass-surface rounded-xl px-4" style={{ borderColor: 'var(--edge)' }}>
                          {draft.familyMembers.map((fm, idx) => (
                            <div key={`${fm.name}-${idx}`} className="py-2.5 flex items-center justify-between text-sm">
                              <span>
                                {fm.name}{' '}
                                <span className="text-xs" style={{ color: 'var(--mute)' }}>
                                  · {fm.relationship}
                                </span>
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setDraft((d) => ({
                                    ...d,
                                    familyMembers: d.familyMembers.filter((_, i) => i !== idx),
                                  }))
                                }
                                className="text-xs glass-btn px-3 py-1 rounded-full cursor-pointer"
                              >
                                Remove
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <input
                          type="text"
                          value={famName}
                          onChange={(e) => setFamName(e.target.value)}
                          placeholder="Full name"
                          aria-label="Family member name"
                          className="glass-input flex-1 min-w-[140px] rounded-xl px-3 py-2 text-sm"
                        />
                        <input
                          type="text"
                          list="cf-rel-list"
                          value={famRel}
                          onChange={(e) => setFamRel(e.target.value)}
                          placeholder="Relationship"
                          aria-label="Relationship"
                          className="glass-input flex-1 min-w-[140px] rounded-xl px-3 py-2 text-sm"
                        />
                        <datalist id="cf-rel-list">
                          {RELATIONSHIPS.map((r) => (
                            <option key={r} value={r} />
                          ))}
                        </datalist>
                        <button
                          type="button"
                          onClick={addFamilyMember}
                          className="glass-btn px-4 py-2 rounded-full text-sm cursor-pointer"
                        >
                          Add
                        </button>
                      </div>
                    </div>

                    <div className="pt-4 border-t" style={{ borderColor: 'var(--edge)' }}>
                      <h3 className="font-serif-display text-xl mb-1">Team and advisers</h3>
                      <p className="text-xs mb-3" style={{ color: 'var(--mute)' }}>
                        Every invite creates a single-use expiring invitation token. Seats activate only upon acceptance.
                      </p>
                      {draft.teamInvites.length > 0 && (
                        <div className="divide-y mb-3 glass-surface rounded-xl px-4" style={{ borderColor: 'var(--edge)' }}>
                          {draft.teamInvites.map((ti, idx) => (
                            <div key={`${ti.email}-${idx}`} className="py-2.5 flex items-center justify-between text-sm">
                              <span>
                                {ti.name}{' '}
                                <span className="text-xs" style={{ color: 'var(--mute)' }}>
                                  · {ti.role} · {ti.email}
                                </span>
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setDraft((d) => ({
                                    ...d,
                                    teamInvites: d.teamInvites.filter((_, i) => i !== idx),
                                  }))
                                }
                                className="text-xs glass-btn px-3 py-1 rounded-full cursor-pointer"
                              >
                                Remove
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <input
                          type="text"
                          value={teamName}
                          onChange={(e) => setTeamName(e.target.value)}
                          placeholder="Full name"
                          aria-label="Invitee name"
                          className="glass-input flex-1 min-w-[120px] rounded-xl px-3 py-2 text-sm"
                        />
                        <input
                          type="email"
                          value={teamEmail}
                          onChange={(e) => setTeamEmail(e.target.value)}
                          placeholder="Email"
                          aria-label="Invitee email"
                          className="glass-input flex-1 min-w-[140px] rounded-xl px-3 py-2 text-sm"
                        />
                        <input
                          type="text"
                          list="cf-role-list"
                          value={teamRole}
                          onChange={(e) => setTeamRole(e.target.value)}
                          placeholder="Role"
                          aria-label="Invitee role"
                          className="glass-input flex-1 min-w-[120px] rounded-xl px-3 py-2 text-sm"
                        />
                        <datalist id="cf-role-list">
                          {TEAM_ROLES.map((r) => (
                            <option key={r} value={r} />
                          ))}
                        </datalist>
                        <button
                          type="button"
                          onClick={addTeamInvite}
                          className="glass-btn px-4 py-2 rounded-full text-sm cursor-pointer"
                        >
                          Invite
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Step 4 */}
                {step === 3 && (
                  <div className="space-y-4">
                    <p className="text-sm" style={{ color: 'var(--mute)' }}>
                      Start with the one workflow your family office needs most. Add the rest once it is running.
                    </p>

                    <div className="space-y-2">
                      {(
                        [
                          ['Approvals and decisions', 'Who asked, who decided, and why.'],
                          ['Property and asset matters', 'Acquisitions, maintenance and the people involved.'],
                          ['Obligations and deadlines', 'Filings, renewals and payments, each with an owner.'],
                          ['Family governance', 'Meetings, minutes and family decisions.'],
                        ] as const
                      ).map(([wf, desc]) => {
                        const checked = draft.primaryWorkflow === wf;
                        return (
                          <label
                            key={wf}
                            className="block rounded-2xl p-3 border cursor-pointer transition-colors"
                            style={{
                              borderColor: checked ? 'var(--accent)' : 'var(--edge)',
                              background: checked ? 'var(--glass-elevated)' : 'transparent',
                            }}
                          >
                            <div className="flex items-start gap-3">
                              <input
                                type="radio"
                                name="primaryWorkflow"
                                checked={checked}
                                onChange={() => setDraft({ ...draft, primaryWorkflow: wf })}
                                className="mt-1 accent-[var(--accent)]"
                              />
                              <div>
                                <strong className="block text-sm font-medium">{wf}</strong>
                                <span className="text-xs" style={{ color: 'var(--mute)' }}>
                                  {desc}
                                </span>
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>

                    <div className="grid sm:grid-cols-2 gap-3.5">
                      <div>
                        <label htmlFor="cf-lim" className="block text-xs mb-1.5" style={{ color: 'var(--mute)' }}>
                          Decisions above this amount need the principal
                        </label>
                        <select
                          id="cf-lim"
                          value={draft.principalThreshold}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              principalThreshold: e.target.value as CreateFamilyDraft['principalThreshold'],
                            })
                          }
                          className="glass-input w-full rounded-xl px-3 py-2.5 text-sm"
                        >
                          <option value="$50,000">$50,000</option>
                          <option value="$250,000">$250,000</option>
                          <option value="$1,000,000">$1,000,000</option>
                          <option value="Every decision">Every decision</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="cf-cls" className="block text-xs mb-1.5" style={{ color: 'var(--mute)' }}>
                          Documents are private by default as
                        </label>
                        <select
                          id="cf-cls"
                          value={draft.defaultClassification}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              defaultClassification: e.target
                                .value as CreateFamilyDraft['defaultClassification'],
                            })
                          }
                          className="glass-input w-full rounded-xl px-3 py-2.5 text-sm"
                        >
                          <option value="Ordinary">Ordinary</option>
                          <option value="Confidential">Confidential</option>
                          <option value="Highly sensitive">Highly sensitive</option>
                        </select>
                      </div>
                    </div>

                    <label className="flex items-start gap-2.5 text-sm cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={draft.twoPersonApproval}
                        onChange={(e) => setDraft({ ...draft, twoPersonApproval: e.target.checked })}
                        className="mt-0.5 w-4 h-4 accent-[var(--accent)]"
                      />
                      <span>Two people must agree on sensitive actions (recommended)</span>
                    </label>
                  </div>
                )}

                {/* Step 5 */}
                {step === 4 && (
                  <div className="space-y-4">
                    <p className="text-sm" style={{ color: 'var(--mute)' }}>
                      Check the setup. You can adjust all of it inside Family Logic later.
                    </p>

                    <div className="divide-y glass-surface rounded-2xl px-5" style={{ borderColor: 'var(--edge)' }}>
                      <div className="py-3 flex items-center justify-between gap-4">
                        <div>
                          <p className="text-sm font-medium">{draft.name}</p>
                          <p className="text-xs" style={{ color: 'var(--mute)' }}>
                            {draft.structure} · {draft.region}
                          </p>
                        </div>
                        <button type="button" onClick={() => goStep(0)} className="glass-btn px-3 py-1 rounded-full text-xs cursor-pointer">
                          Edit
                        </button>
                      </div>
                      <div className="py-3 flex items-center justify-between gap-4">
                        <div>
                          <p className="text-sm font-medium">Administrators</p>
                          <p className="text-xs" style={{ color: 'var(--mute)' }}>
                            {draft.adminName} · {draft.adminEmail}
                            {draft.backupName ? `; ${draft.backupName}` : '; no second administrator yet'}
                          </p>
                        </div>
                        <button type="button" onClick={() => goStep(1)} className="glass-btn px-3 py-1 rounded-full text-xs cursor-pointer">
                          Edit
                        </button>
                      </div>
                      <div className="py-3 flex items-center justify-between gap-4">
                        <div>
                          <p className="text-sm font-medium">People</p>
                          <p className="text-xs" style={{ color: 'var(--mute)' }}>
                            {draft.familyMembers.length} family members, {draft.teamInvites.length} invitations
                          </p>
                        </div>
                        <button type="button" onClick={() => goStep(2)} className="glass-btn px-3 py-1 rounded-full text-xs cursor-pointer">
                          Edit
                        </button>
                      </div>
                      <div className="py-3 flex items-center justify-between gap-4">
                        <div>
                          <p className="text-sm font-medium">First workflow and rules</p>
                          <p className="text-xs" style={{ color: 'var(--mute)' }}>
                            {draft.primaryWorkflow} · {thresholdDesc} · two-person approval{' '}
                            {draft.twoPersonApproval ? 'on' : 'off'}
                          </p>
                        </div>
                        <button type="button" onClick={() => goStep(3)} className="glass-btn px-3 py-1 rounded-full text-xs cursor-pointer">
                          Edit
                        </button>
                      </div>
                    </div>

                    <label className="flex items-start gap-2.5 text-sm cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.confirmAuthority}
                        onChange={(e) => setDraft({ ...draft, confirmAuthority: e.target.checked })}
                        className="mt-1 w-4 h-4 accent-[var(--accent)]"
                      />
                      <span>I have the authority to set up this workspace for this family.</span>
                    </label>

                    <label className="flex items-start gap-2.5 text-sm cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.confirmPrivacy}
                        onChange={(e) => setDraft({ ...draft, confirmPrivacy: e.target.checked })}
                        className="mt-1 w-4 h-4 accent-[var(--accent)]"
                      />
                      <span>
                        The people I add know their details are being recorded, and I will keep only what is needed.
                      </span>
                    </label>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>

            {error && (
              <p className="text-xs mt-4" role="alert" style={{ color: 'var(--bad)' }}>
                {error}
              </p>
            )}

            <div className="flex items-center justify-between mt-7 pt-5 border-t" style={{ borderColor: 'var(--edge)' }}>
              <button
                type="button"
                onClick={() => (step === 0 ? onClose() : goStep(step - 1))}
                className="glass-btn px-5 py-2 rounded-full text-sm cursor-pointer"
              >
                {step === 0 ? 'Back to home' : 'Back'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={validateAndNext}
                className="glass-btn-primary px-6 py-2 rounded-full text-sm cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Creating...' : step === 4 ? 'Create family' : 'Continue'}
              </button>
            </div>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}
