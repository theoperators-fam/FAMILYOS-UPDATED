import { useState, type FormEvent } from 'react';
import { ArrowRightLeft, Check, Copy, UserPlus } from 'lucide-react';
import { AnimatedWords } from '../AnimatedWords';
import type { FamilyWorkspace, RoleKey } from '../../types/familyos';

interface PeopleViewProps {
  workspace: FamilyWorkspace;
  currentUserRole: RoleKey;
  onSwitchRole: (role: RoleKey) => void;
  onInviteMember?: (payload: {
    displayName: string;
    email: string;
    roleLabel: string;
    circleId: string;
  }) => Promise<{ inviteUrl: string; expiresAt: string }>;
}

const SEAT_ORDER: RoleKey[] = ['p', 'f', 'm', 't', 'a', 'n'];

export function PeopleView({
  workspace,
  currentUserRole,
  onSwitchRole,
  onInviteMember,
}: PeopleViewProps) {
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('');
  const [inviteCircleId, setInviteCircleId] = useState(
    () =>
      workspace.circles?.find((c) => !c.isPrincipal && c.name.toLowerCase().includes('adviser'))
        ?.id ||
      workspace.circles?.[0]?.id ||
      ''
  );
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState('');
  const [issuedLink, setIssuedLink] = useState<{ url: string; expiresAt: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const canInvite =
    !workspace.isDemo &&
    !!onInviteMember &&
    !!(
      workspace.isPrincipal ||
      workspace.scopes?.People === 'edit' ||
      workspace.scopes?.People === 'approve'
    );

  const handleInviteSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!onInviteMember || !inviteCircleId) return;
    setInviteError('');
    setInviting(true);
    try {
      const res = await onInviteMember({
        displayName: inviteName.trim(),
        email: inviteEmail.trim(),
        roleLabel: inviteRole.trim() || 'External adviser',
        circleId: inviteCircleId,
      });
      setIssuedLink({ url: res.inviteUrl, expiresAt: res.expiresAt });
      setInviteName('');
      setInviteEmail('');
      setInviteRole('');
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Unable to create invitation.');
    } finally {
      setInviting(false);
    }
  };

  const copyIssuedLink = async () => {
    if (!issuedLink) return;
    const full = `${window.location.origin}${issuedLink.url}`;
    await navigator.clipboard.writeText(full).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  if (!workspace.isDemo && workspace.membersList) {
    const activeAndInvited = workspace.membersList.filter((m) => m.status !== 'recorded');
    const recordedFamily = workspace.membersList.filter((m) => m.status === 'recorded');
    const pendingInvites = (workspace.invitationsList || []).filter((inv) => !inv.acceptedAt);

    return (
      <div className="space-y-6">
        <div>
          <AnimatedWords text="People & circles" as="h1" className="font-serif-display text-3xl sm:text-4xl mb-1.5" />
          <p className="text-sm sm:text-base" style={{ color: 'var(--mute)' }}>
            Relationship and role labels are for display only. Actual access comes strictly from assigned circles and matter participation.
          </p>
        </div>

        <section className="glass-panel rounded-3xl px-6 py-2">
          <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
            {activeAndInvited.map((member) => {
              const isCurrent = member.id === workspace.currentMember?.id;
              const openTasks = workspace.tasks.filter(
                (k) => k.ownerMemberId === member.id && k.status !== 'done'
              ).length;
              const ownedMatters = workspace.matters.filter(
                (m) => m.ownerMemberId === member.id
              ).length;

              return (
                <div
                  key={member.id}
                  className="py-4 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-2.5">
                      <span className="text-base font-medium">{member.displayName}</span>
                      <span className="text-xs" style={{ color: 'var(--accent)' }}>
                        {member.roleLabel}
                        {member.relationshipLabel && member.relationshipLabel !== member.roleLabel
                          ? ` · ${member.relationshipLabel}`
                          : ''}
                      </span>
                      <span className="text-[11px] font-mono-tabular" style={{ color: 'var(--mute)' }}>
                        [{member.status}]
                      </span>
                    </div>
                    <p className="text-xs mt-1" style={{ color: 'var(--mute)' }}>
                      Circles: {(member.circleNames || []).join(', ') || 'None assigned'}
                      {member.email ? ` · ${member.email}` : ''}
                    </p>
                    {member.visibilityNote && (
                      <p className="text-xs mt-0.5" style={{ color: 'var(--mute)', opacity: 0.85 }}>
                        {member.visibilityNote}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-xs font-mono-tabular" style={{ color: 'var(--mute)' }}>
                      {openTasks + ownedMatters} open
                    </span>
                    {isCurrent && (
                      <span className="text-xs font-medium" style={{ color: 'var(--ok)' }}>
                        Current seat
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {canInvite && workspace.circles && workspace.circles.length > 0 && (
          <form onSubmit={handleInviteSubmit} className="glass-panel rounded-3xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              <h2 className="font-serif-display text-2xl">Issue single-use invitation link</h2>
            </div>
            <p className="text-xs" style={{ color: 'var(--mute)' }}>
              A seat activates only when the recipient signs in via their expiring link.
            </p>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="text"
                required
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                placeholder="Full name"
                aria-label="Full name"
                className="glass-input rounded-xl px-3.5 py-2 text-sm"
              />
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="Email address"
                aria-label="Email address"
                className="glass-input rounded-xl px-3.5 py-2 text-sm"
              />
              <input
                type="text"
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value)}
                placeholder="Display role label"
                aria-label="Display role label"
                className="glass-input rounded-xl px-3.5 py-2 text-sm"
              />
              <select
                value={inviteCircleId}
                onChange={(e) => setInviteCircleId(e.target.value)}
                aria-label="Permission circle"
                className="glass-input rounded-xl px-3.5 py-2 text-sm"
              >
                {workspace.circles.map((cir) => (
                  <option key={cir.id} value={cir.id}>
                    {cir.name} circle
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="submit"
                disabled={inviting}
                className="glass-btn-primary px-5 py-2 rounded-full text-xs cursor-pointer disabled:opacity-50"
              >
                {inviting ? 'Issuing link...' : 'Create invitation'}
              </button>
              {inviteError && (
                <p className="text-xs" role="alert" style={{ color: 'var(--bad)' }}>
                  {inviteError}
                </p>
              )}
            </div>

            {issuedLink && (
              <div className="glass-surface rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium" style={{ color: 'var(--ok)' }}>
                    Single-use link ready (expires {new Date(issuedLink.expiresAt).toLocaleString()})
                  </p>
                  <p className="text-xs font-mono-tabular truncate mt-0.5" style={{ color: 'var(--mute)' }}>
                    {window.location.origin}
                    {issuedLink.url}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={copyIssuedLink}
                  className="glass-btn px-3.5 py-1.5 rounded-full text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy link'}</span>
                </button>
              </div>
            )}
          </form>
        )}

        {(recordedFamily.length > 0 || pendingInvites.length > 0) && (
          <div className="grid md:grid-cols-2 gap-4">
            {recordedFamily.length > 0 && (
              <section className="glass-panel rounded-3xl p-6">
                <h2 className="font-serif-display text-xl mb-1">Recorded family members</h2>
                <p className="text-xs mb-4" style={{ color: 'var(--mute)' }}>
                  Recorded in the family tree without administrative credentials.
                </p>
                <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
                  {recordedFamily.map((fm) => (
                    <div key={fm.id} className="py-2.5 flex justify-between text-sm">
                      <span>{fm.displayName}</span>
                      <span className="text-xs" style={{ color: 'var(--mute)' }}>
                        {fm.relationshipLabel} · No workspace login
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {pendingInvites.length > 0 && (
              <section className="glass-panel rounded-3xl p-6">
                <h2 className="font-serif-display text-xl mb-1">Pending invitations</h2>
                <p className="text-xs mb-4" style={{ color: 'var(--mute)' }}>
                  Access activates only when the invitation is accepted and linked to a matter.
                </p>
                <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
                  {pendingInvites.map((inv) => (
                    <div key={inv.id} className="py-2.5 flex justify-between text-sm gap-2">
                      <div className="min-w-0">
                        <p className="truncate">{inv.displayName}</p>
                        <p className="text-xs truncate" style={{ color: 'var(--mute)' }}>
                          {inv.email}
                        </p>
                      </div>
                      <span className="text-xs shrink-0" style={{ color: 'var(--mute)' }}>
                        {inv.roleLabel} · Expires {new Date(inv.expiresAt).toLocaleDateString()}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <AnimatedWords text="People & access seats" as="h1" className="font-serif-display text-3xl sm:text-4xl mb-1.5" />
        <p className="text-sm sm:text-base" style={{ color: 'var(--mute)' }}>
          Demo — simulated sandbox: family membership is not access. Preview each sample role below.
        </p>
      </div>

      <section className="glass-panel rounded-3xl px-6 py-2">
        <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
          {SEAT_ORDER.map((roleKey) => {
            const person = workspace.people[roleKey];
            const openTasks = workspace.tasks.filter(
              (k) => k.ownerId === roleKey && k.status !== 'done'
            ).length;
            const ownedMatters = workspace.matters.filter((m) => m.ownerId === roleKey).length;
            const totalOpen = openTasks + ownedMatters;
            const isCurrent = roleKey === currentUserRole;

            return (
              <div
                key={roleKey}
                className="py-4 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-2.5">
                    <span className="text-base font-medium">{person.name}</span>
                    <span className="text-xs" style={{ color: 'var(--accent)' }}>
                      {person.roleLabel} · {person.group}
                    </span>
                  </div>
                  <p className="text-xs mt-1" style={{ color: 'var(--mute)' }}>
                    {person.scopeSummary}
                  </p>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--mute)', opacity: 0.85 }}>
                    Visibility: {person.visibilityRule}
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-xs font-mono-tabular" style={{ color: 'var(--mute)' }}>
                    {totalOpen} open
                  </span>
                  {workspace.isDemo && roleKey !== 't' && !isCurrent && (
                    <button
                      type="button"
                      onClick={() => onSwitchRole(roleKey)}
                      className="glass-btn px-3.5 py-1.5 rounded-full text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <ArrowRightLeft className="w-3 h-3" aria-hidden="true" />
                      <span>Demo: view as {person.name.split(' ')[0]}</span>
                    </button>
                  )}
                  {isCurrent && (
                    <span className="text-xs font-medium" style={{ color: 'var(--ok)' }}>
                      Current seat
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
