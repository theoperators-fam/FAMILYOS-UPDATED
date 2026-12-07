import { useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Plus } from 'lucide-react';
import { StatusText } from '../StatusText';
import { AnimatedWords } from '../AnimatedWords';
import { computeSignals, getNextAction } from '../../utils/logicEngine';
import type { FamilyWorkspace, RoleKey, TabId } from '../../types/familyos';

interface CommandViewProps {
  workspace: FamilyWorkspace;
  currentUserRole: RoleKey;
  onNavigate: (tab: TabId, matterId?: string) => void;
  onAssignOwner: (matterId: string) => void;
  onCreateMatter: (payload: {
    title: string;
    due: string;
    dueAt?: string;
    priority: 'High' | 'Medium' | 'Low';
    amountUsd: number;
    entity: string;
    ownerId: RoleKey | '';
    ownerMemberId?: string | null;
  }) => void;
}

export function CommandView({
  workspace,
  currentUserRole,
  onNavigate,
  onAssignOwner,
  onCreateMatter,
}: CommandViewProps) {
  const signals = computeSignals(workspace);
  const firstName = (
    workspace.currentMember?.displayName || workspace.people[currentUserRole].name
  ).split(' ')[0];

  const [showNewMatter, setShowNewMatter] = useState(false);
  const [title, setTitle] = useState('');
  const [entity, setEntity] = useState('');
  const [due, setDue] = useState(() => {
    const d = new Date(Date.now() + 14 * 86400_000);
    return workspace.isDemo ? '30 Dec' : d.toISOString().slice(0, 10);
  });
  const [amount, setAmount] = useState('150000');
  const [priority, setPriority] = useState<'High' | 'Medium' | 'Low'>('Medium');
  const [ownerId, setOwnerId] = useState<RoleKey | ''>('m');
  const [ownerMemberId, setOwnerMemberId] = useState<string>(
    workspace.currentMember?.id || ''
  );

  const canCreateMatter = workspace.isDemo
    ? currentUserRole === 'm' || currentUserRole === 'p'
    : !!(
        workspace.isPrincipal ||
        workspace.scopes?.Matters === 'edit' ||
        workspace.scopes?.Matters === 'approve'
      );

  const statusCounts = workspace.matters.reduce<Record<string, number>>((acc, m) => {
    acc[m.status] = (acc[m.status] || 0) + 1;
    return acc;
  }, {});

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onCreateMatter({
      title: title.trim(),
      due: due.trim() || 'No date',
      dueAt: !workspace.isDemo && due ? new Date(due).toISOString() : undefined,
      priority,
      amountUsd: Number(amount) || 0,
      entity: entity.trim() || workspace.name,
      ownerId,
      ownerMemberId: !workspace.isDemo ? ownerMemberId || null : undefined,
    });
    setTitle('');
    setEntity('');
    setShowNewMatter(false);
  };

  const kpis: { label: string; count: number; targetTab: TabId; tone?: string }[] = [
    { label: 'Overdue', count: signals.late.length, targetTab: 'Matters', tone: 'var(--bad)' },
    { label: 'Blocked', count: signals.blocked.length, targetTab: 'Matters', tone: 'var(--bad)' },
    { label: 'Waiting', count: signals.waiting.length, targetTab: 'Matters' },
    { label: 'Upcoming', count: signals.upcomingCount, targetTab: 'Matters' },
    {
      label: 'Decision required',
      count: signals.pendingDecisions,
      targetTab: 'Decisions',
      tone: 'var(--accent)',
    },
  ];

  const activeAssignableMembers = (workspace.membersList || []).filter(
    (m) => m.status === 'active' || m.status === 'invited'
  );

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <AnimatedWords
            key={firstName}
            as="h1"
            segments={[
              { text: 'Good evening,' },
              { text: `${firstName}.`, italic: true },
            ]}
            className="font-serif-display text-3xl sm:text-4xl mb-1.5"
            stagger={0.14}
          />
          <p className="text-sm sm:text-base" style={{ color: 'var(--mute)' }}>
            {signals.totalAttention > 0
              ? `${signals.totalAttention} items need attention. Everything else is on track.`
              : 'Nothing needs attention. Every matter has an owner and a next action.'}
          </p>
        </div>

        {canCreateMatter && (
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => setShowNewMatter((v) => !v)}
            className="glass-btn-primary px-4 py-2 rounded-full text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>New matter</span>
          </motion.button>
        )}
      </div>

      <AnimatePresence>
        {showNewMatter && (
          <motion.form
            initial={{ opacity: 0, y: -10, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.985 }}
            transition={{ duration: 0.48, ease: [0.16, 1, 0.3, 1] }}
            onSubmit={handleCreate}
            className="glass-panel rounded-2xl p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-serif-display text-xl">Open a new matter</h2>
              <button
                type="button"
                onClick={() => setShowNewMatter(false)}
                className="text-xs glass-btn px-3 py-1 rounded-full cursor-pointer"
              >
                Cancel
              </button>
            </div>
            <div className="grid sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2">
                <label htmlFor="nm-title" className="block text-xs mb-1" style={{ color: 'var(--mute)' }}>
                  Matter summary
                </label>
                <input
                  id="nm-title"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Establish education sub-trust for grandchildren"
                  className="glass-input w-full rounded-xl px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="nm-entity" className="block text-xs mb-1" style={{ color: 'var(--mute)' }}>
                  Entity or trust
                </label>
                <input
                  id="nm-entity"
                  value={entity}
                  onChange={(e) => setEntity(e.target.value)}
                  placeholder={`e.g. ${workspace.name}`}
                  className="glass-input w-full rounded-xl px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="nm-amt" className="block text-xs mb-1" style={{ color: 'var(--mute)' }}>
                  Value (USD) — checked against {workspace.rules.principalThreshold} rule
                </label>
                <input
                  id="nm-amt"
                  type="number"
                  min="0"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="glass-input w-full rounded-xl px-3.5 py-2 text-sm font-mono-tabular"
                />
              </div>
              <div>
                <label htmlFor="nm-owner" className="block text-xs mb-1" style={{ color: 'var(--mute)' }}>
                  Accountable owner
                </label>
                {!workspace.isDemo && activeAssignableMembers.length > 0 ? (
                  <select
                    id="nm-owner"
                    value={ownerMemberId}
                    onChange={(e) => setOwnerMemberId(e.target.value)}
                    className="glass-input w-full rounded-xl px-3 py-2 text-sm"
                  >
                    {activeAssignableMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.displayName} ({m.roleLabel})
                      </option>
                    ))}
                    <option value="">Leave unassigned (flags attention)</option>
                  </select>
                ) : (
                  <select
                    id="nm-owner"
                    value={ownerId}
                    onChange={(e) => setOwnerId(e.target.value as RoleKey | '')}
                    className="glass-input w-full rounded-xl px-3 py-2 text-sm"
                  >
                    <option value="m">{workspace.people.m.name} (Office manager)</option>
                    <option value="t">{workspace.people.t.name} (Administrator)</option>
                    <option value="">Leave unassigned (flags attention)</option>
                  </select>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="nm-pri" className="block text-xs mb-1" style={{ color: 'var(--mute)' }}>
                    Priority
                  </label>
                  <select
                    id="nm-pri"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as 'High' | 'Medium' | 'Low')}
                    className="glass-input w-full rounded-xl px-3 py-2 text-sm"
                  >
                    <option value="High">High</option>
                    <option value="Medium">Medium</option>
                    <option value="Low">Low</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="nm-due" className="block text-xs mb-1" style={{ color: 'var(--mute)' }}>
                    Target date
                  </label>
                  <input
                    id="nm-due"
                    type={workspace.isDemo ? 'text' : 'date'}
                    value={due}
                    onChange={(e) => setDue(e.target.value)}
                    className="glass-input w-full rounded-xl px-3 py-2 text-sm"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end">
              <button type="submit" className="glass-btn-primary px-5 py-2 rounded-full text-xs cursor-pointer">
                Create &amp; record on ledger
              </button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {/* 5-Tile KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {kpis.map((item) => (
          <motion.button
            key={item.label}
            type="button"
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.96 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            onClick={() => onNavigate(item.targetTab)}
            className="glass-panel rounded-2xl p-4 text-left cursor-pointer"
          >
            <span
              className="block font-serif-display text-3xl font-mono-tabular mb-1"
              style={{ color: item.count > 0 && item.tone ? item.tone : 'var(--ink)' }}
            >
              {item.count}
            </span>
            <span className="text-xs block" style={{ color: 'var(--mute)' }}>
              {item.label}
            </span>
          </motion.button>
        ))}
      </div>

      {/* Matters Ownership & Next Action Table */}
      <section className="glass-panel rounded-3xl p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b" style={{ borderColor: 'var(--edge)' }}>
          <h2 className="font-serif-display text-2xl">
            Every matter, its owner, and its next action
          </h2>
          <span className="text-xs font-mono-tabular" style={{ color: 'var(--mute)' }}>
            {Object.entries(statusCounts)
              .map(([k, v]) => `${k} · ${v}`)
              .join('  /  ')}
          </span>
        </div>

        <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
          {workspace.matters.map((matter) => {
            const ownerName =
              matter.ownerName ||
              (matter.ownerId ? workspace.people[matter.ownerId].name : 'No owner');
            const isUnassigned = !matter.ownerId && !matter.ownerMemberId;
            const nextAction = getNextAction(workspace, matter);
            return (
              <div
                key={matter.id}
                className="py-4 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                    <span className="font-mono-tabular text-xs" style={{ color: 'var(--accent)' }}>
                      {matter.code || matter.id}
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigate('Matters', matter.id)}
                      className="text-left text-base font-normal hover:underline cursor-pointer"
                    >
                      {matter.title}
                    </button>
                  </div>
                  <p className="text-xs mt-1" style={{ color: 'var(--mute)' }}>
                    <span style={{ color: isUnassigned ? 'var(--bad)' : 'var(--mute)' }}>
                      {isUnassigned ? 'No owner' : ownerName}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span>{nextAction}</span>
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <StatusText label={matter.status} />
                  {isUnassigned && canCreateMatter && (
                    <button
                      type="button"
                      onClick={() => onAssignOwner(matter.id)}
                      className="glass-btn-primary px-3.5 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Assign to me
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Recent Activity */}
      <section className="glass-panel rounded-3xl p-6">
        <div className="flex items-center justify-between pb-3 border-b" style={{ borderColor: 'var(--edge)' }}>
          <h2 className="font-serif-display text-2xl">Recent activity</h2>
          <button
            type="button"
            onClick={() => onNavigate('Ledger')}
            className="text-xs hover:underline cursor-pointer"
            style={{ color: 'var(--accent)' }}
          >
            View full ledger
          </button>
        </div>

        <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
          {workspace.ledger.slice(0, 4).map((entry) => (
            <div key={entry.id} className="py-3.5 flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <p className="text-sm">
                  <span>{entry.action}</span>
                  <span className="mx-2" style={{ color: 'var(--mute)' }} aria-hidden="true">·</span>
                  <span className="font-mono-tabular text-xs" style={{ color: 'var(--accent)' }}>
                    {entry.ref}
                  </span>
                </p>
                <p className="text-xs mt-0.5" style={{ color: 'var(--mute)' }}>
                  {entry.detail}
                </p>
              </div>
              <span className="text-xs font-mono-tabular whitespace-nowrap" style={{ color: 'var(--mute)' }}>
                {entry.actor} · {entry.time}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
