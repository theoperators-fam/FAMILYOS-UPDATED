import { useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Calendar, List, Plus } from 'lucide-react';
import { StatusText } from '../StatusText';
import { AnimatedWords } from '../AnimatedWords';
import { computeClockObligationTiming, formatIsoDateShort } from '../../utils/dates';
import type { FamilyWorkspace, RoleKey } from '../../types/familyos';

interface ObligationsViewProps {
  workspace: FamilyWorkspace;
  currentUserRole: RoleKey;
  onFulfilObligation: (obligationId: string) => void;
  onAcknowledgeObligation?: (obligationId: string) => void;
  onAddObligation: (payload: {
    title: string;
    due: string;
    dueAt?: string;
    recurrence: string;
    ownerId: RoleKey;
    ownerMemberId?: string;
    backupMemberId?: string;
  }) => void;
}

export function ObligationsView({
  workspace,
  currentUserRole,
  onFulfilObligation,
  onAcknowledgeObligation,
  onAddObligation,
}: ObligationsViewProps) {
  const [filter, setFilter] = useState<'All' | 'Overdue' | 'Pending' | 'Fulfilled' | 'Waived'>('All');
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');
  const [showAdd, setShowAdd] = useState(false);
  const [title, setTitle] = useState('');
  const [due, setDue] = useState(() => {
    const d = new Date(Date.now() + 25 * 86400_000);
    return workspace.isDemo ? '31 Jan' : d.toISOString().slice(0, 10);
  });
  const [recurrence, setRecurrence] = useState('Yearly');
  const [ownerId, setOwnerId] = useState<RoleKey>('m');
  const [ownerMemberId, setOwnerMemberId] = useState(workspace.currentMember?.id || '');
  const [backupMemberId, setBackupMemberId] = useState('');

  const canEdit = workspace.isDemo
    ? currentUserRole === 'm'
    : !!(
        workspace.isPrincipal ||
        workspace.scopes?.Obligations === 'edit' ||
        workspace.scopes?.Obligations === 'approve'
      );

  const enriched = workspace.obligations.map((ob) => {
    if (workspace.isDemo || !ob.dueAt) return ob;
    const timing = computeClockObligationTiming({
      dueAt: ob.dueAt,
      status: ob.status,
      acknowledgedAt: ob.acknowledgedAt,
    });
    return {
      ...ob,
      status: timing.computedStatus,
      soon: timing.isSoon,
      timing,
    };
  });

  const filtered = enriched.filter((o) => filter === 'All' || o.status === filter);
  const activeMembers = (workspace.membersList || []).filter(
    (m) => m.status === 'active' || m.status === 'invited'
  );

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onAddObligation({
      title: title.trim(),
      due: due.trim(),
      dueAt: !workspace.isDemo && due ? new Date(due).toISOString() : undefined,
      recurrence,
      ownerId,
      ownerMemberId: !workspace.isDemo ? ownerMemberId : undefined,
      backupMemberId: !workspace.isDemo && backupMemberId ? backupMemberId : undefined,
    });
    setTitle('');
    setShowAdd(false);
  };

  // Group obligations by month for Calendar mode
  const calendarGroups = filtered.reduce<Record<string, typeof filtered>>((acc, ob) => {
    const key = ob.dueAt
      ? new Date(ob.dueAt).toLocaleDateString(undefined, { year: 'numeric', month: 'long' })
      : ob.due || 'Unscheduled';
    acc[key] = acc[key] || [];
    acc[key].push(ob);
    return acc;
  }, {});

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <AnimatedWords text="Obligations" as="h1" className="font-serif-display text-3xl sm:text-4xl mb-1.5" />
          <p className="text-sm sm:text-base" style={{ color: 'var(--mute)' }}>
            Fulfilled, pending, overdue, and waived obligations computed dynamically from ISO due dates. Reminders trigger at T-30, T-7, and T-1 days.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex p-1 glass-surface rounded-full">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`px-3 py-1 rounded-full text-xs inline-flex items-center gap-1 cursor-pointer ${
                viewMode === 'list' ? 'glass-btn-primary' : ''
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>List</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`px-3 py-1 rounded-full text-xs inline-flex items-center gap-1 cursor-pointer ${
                viewMode === 'calendar' ? 'glass-btn-primary' : ''
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Calendar</span>
            </button>
          </div>

          {canEdit && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => setShowAdd((v) => !v)}
              className="glass-btn-primary px-4 py-2 rounded-full text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add obligation</span>
            </motion.button>
          )}
        </div>
      </div>

      <AnimatePresence>
        {showAdd && (
          <motion.form
            initial={{ opacity: 0, y: -10, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.985 }}
            transition={{ duration: 0.48, ease: [0.16, 1, 0.3, 1] }}
            onSubmit={handleSubmit}
            className="glass-panel rounded-2xl p-5 space-y-3.5"
          >
            <h2 className="font-serif-display text-xl">Register recurring obligation</h2>
            <div className="grid sm:grid-cols-4 gap-3">
              <div className="sm:col-span-4">
                <label className="block text-xs mb-1" style={{ color: 'var(--mute)' }}>
                  Obligation title
                </label>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. File Trust Beneficiaries Register"
                  className="glass-input w-full rounded-xl px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs mb-1" style={{ color: 'var(--mute)' }}>
                  Due date
                </label>
                <input
                  required
                  type={workspace.isDemo ? 'text' : 'date'}
                  value={due}
                  onChange={(e) => setDue(e.target.value)}
                  className="glass-input w-full rounded-xl px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs mb-1" style={{ color: 'var(--mute)' }}>
                  Cadence
                </label>
                <select
                  value={recurrence}
                  onChange={(e) => setRecurrence(e.target.value)}
                  className="glass-input w-full rounded-xl px-3 py-2 text-sm"
                >
                  <option value="Monthly">Monthly</option>
                  <option value="Quarterly">Quarterly</option>
                  <option value="Yearly">Yearly</option>
                </select>
              </div>
              <div>
                <label className="block text-xs mb-1" style={{ color: 'var(--mute)' }}>
                  Owner
                </label>
                {!workspace.isDemo && activeMembers.length > 0 ? (
                  <select
                    value={ownerMemberId}
                    onChange={(e) => setOwnerMemberId(e.target.value)}
                    className="glass-input w-full rounded-xl px-3 py-2 text-sm"
                  >
                    {activeMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.displayName}
                      </option>
                    ))}
                  </select>
                ) : (
                  <select
                    value={ownerId}
                    onChange={(e) => setOwnerId(e.target.value as RoleKey)}
                    className="glass-input w-full rounded-xl px-3 py-2 text-sm"
                  >
                    <option value="m">{workspace.people.m.name}</option>
                    <option value="t">{workspace.people.t.name}</option>
                  </select>
                )}
              </div>
              {!workspace.isDemo && activeMembers.length > 0 && (
                <div>
                  <label className="block text-xs mb-1" style={{ color: 'var(--mute)' }}>
                    Escalation member
                  </label>
                  <select
                    value={backupMemberId}
                    onChange={(e) => setBackupMemberId(e.target.value)}
                    className="glass-input w-full rounded-xl px-3 py-2 text-sm"
                  >
                    <option value="">None</option>
                    {activeMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.displayName}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowAdd(false)} className="glass-btn px-4 py-1.5 rounded-full text-xs cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="glass-btn-primary px-5 py-1.5 rounded-full text-xs cursor-pointer">
                Save obligation
              </button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      <div className="flex flex-wrap gap-1.5 p-1 glass-surface rounded-full w-fit">
        {(['All', 'Overdue', 'Pending', 'Fulfilled', 'Waived'] as const).map((item) => {
          const active = filter === item;
          return (
            <button
              key={item}
              type="button"
              onClick={() => setFilter(item)}
              className="relative px-3.5 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              style={{ color: active ? 'var(--accent-ink)' : 'var(--mute)' }}
            >
              {active && (
                <motion.span
                  layoutId="obligations-filter-pill"
                  transition={{ duration: 0.52, ease: [0.16, 1, 0.3, 1] }}
                  className="absolute inset-0 rounded-full"
                  style={{
                    background:
                      'linear-gradient(180deg, rgba(255, 255, 255, 0.32) 0%, rgba(255, 255, 255, 0) 58%), var(--accent)',
                  }}
                  aria-hidden="true"
                />
              )}
              <span className="relative z-10 font-medium">{item}</span>
            </button>
          );
        })}
      </div>

      {viewMode === 'calendar' ? (
        <div className="grid md:grid-cols-2 gap-4">
          {Object.entries(calendarGroups).map(([monthLabel, items]) => (
            <section key={monthLabel} className="glass-panel rounded-3xl p-5 space-y-3">
              <h2 className="font-serif-display text-xl pb-2 border-b" style={{ borderColor: 'var(--edge)' }}>
                {monthLabel}
              </h2>
              <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
                {items.map((ob) => (
                  <div key={ob.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-medium text-sm">{ob.title}</p>
                      <p style={{ color: 'var(--mute)' }}>
                        {formatIsoDateShort(ob.dueAt, ob.due)} · {ob.ownerName || workspace.people[ob.ownerId].name}
                        {ob.timing?.reminderWindow ? ` · ${ob.timing.reminderWindow}` : ''}
                      </p>
                    </div>
                    <StatusText label={ob.status} />
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <section className="glass-panel rounded-3xl px-6 py-2">
          <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
            {filtered.map((ob) => (
              <div key={ob.id} className="py-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-baseline gap-2.5">
                    <span className="font-mono-tabular text-xs" style={{ color: 'var(--accent)' }}>
                      {ob.id}
                    </span>
                    <span className="text-base">{ob.title}</span>
                    {ob.timing?.reminderWindow && (
                      <span
                        className="text-xs font-mono-tabular"
                        style={{
                          color:
                            ob.timing.reminderWindow === 'OVERDUE' || ob.timing.reminderWindow === 'T-1'
                              ? 'var(--bad)'
                              : 'var(--accent)',
                        }}
                      >
                        · {ob.timing.reminderWindow}
                      </span>
                    )}
                    {ob.timing?.escalateToBackup && ob.backupName && (
                      <span className="text-xs" style={{ color: 'var(--bad)' }}>
                        · Escalated to {ob.backupName}
                      </span>
                    )}
                  </div>
                  <p className="text-xs mt-1" style={{ color: 'var(--mute)' }}>
                    {ob.ownerName || workspace.people[ob.ownerId].name} · Due {ob.due} · {ob.recurrence}
                    {ob.evidenceNote ? ` · ${ob.evidenceNote}` : ''}
                    {ob.acknowledgedAt ? ' · Reminder acknowledged' : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <StatusText label={ob.status} />
                  {!workspace.isDemo &&
                    ['Overdue', 'Pending'].includes(ob.status) &&
                    !ob.acknowledgedAt &&
                    onAcknowledgeObligation && (
                      <button
                        type="button"
                        onClick={() => onAcknowledgeObligation(ob.id)}
                        className="glass-btn px-3.5 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Acknowledge reminder
                      </button>
                    )}
                  {['Overdue', 'Pending'].includes(ob.status) && canEdit && (
                    <button
                      type="button"
                      onClick={() => onFulfilObligation(ob.id)}
                      className="glass-btn-primary px-4 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Record fulfilment
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
