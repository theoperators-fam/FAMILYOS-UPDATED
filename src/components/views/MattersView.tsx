import { useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Check, Eye, FileText, Plus, Search, XCircle } from 'lucide-react';
import { StatusText } from '../StatusText';
import { AnimatedWords } from '../AnimatedWords';
import { DocumentPreviewModal } from '../DocumentPreviewModal';
import { getMatterStages, getNextAction, requiresPrincipal } from '../../utils/logicEngine';
import type { FamilyWorkspace, RoleKey, VaultDocumentMeta } from '../../types/familyos';

interface MattersViewProps {
  workspace: FamilyWorkspace;
  currentUserRole: RoleKey;
  selectedMatterId: string | null;
  onSelectMatter: (matterId: string | null) => void;
  onAssignOwner: (matterId: string) => void;
  onResolveBlocker: (taskId: number) => void;
  onCompleteTask: (taskId: number) => void;
  onAddTask: (
    matterId: string,
    title: string,
    ownerId: RoleKey,
    phase: 0 | 1,
    ownerMemberId?: string
  ) => void;
  onSubmitDecisionPackage: (matterId: string) => void;
  onVerifyAndClose: (matterId: string) => void;
  onReopenMatter: (matterId: string, reason: string) => void;
}

const TASK_STATE_LABEL: Record<string, string> = {
  todo: 'Not started',
  prog: 'In progress',
  block: 'Blocked',
  done: 'Completed',
};

export function MattersView({
  workspace,
  currentUserRole,
  selectedMatterId,
  onSelectMatter,
  onAssignOwner,
  onResolveBlocker,
  onCompleteTask,
  onAddTask,
  onSubmitDecisionPackage,
  onVerifyAndClose,
  onReopenMatter,
}: MattersViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [reopenReason, setReopenReason] = useState('');
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskOwner, setNewTaskOwner] = useState<RoleKey>('a');
  const [newTaskMemberId, setNewTaskMemberId] = useState<string>(
    workspace.membersList?.[0]?.id || workspace.currentMember?.id || ''
  );
  const [newTaskPhase, setNewTaskPhase] = useState<0 | 1>(0);
  const [showAddTask, setShowAddTask] = useState(false);
  const [previewDocName, setPreviewDocName] = useState<string | null>(null);
  const [previewVaultDoc, setPreviewVaultDoc] = useState<VaultDocumentMeta | null>(null);

  const canEditMatters = workspace.isDemo
    ? currentUserRole === 'm' || currentUserRole === 'p'
    : !!(
        workspace.isPrincipal ||
        workspace.scopes?.Matters === 'edit' ||
        workspace.scopes?.Matters === 'approve'
      );

  const canVerifyAndSubmit = workspace.isDemo
    ? currentUserRole === 'm'
    : canEditMatters;

  const selectedMatter = selectedMatterId
    ? workspace.matters.find((m) => m.id === selectedMatterId) || null
    : null;

  if (selectedMatter) {
    const matterTasks = workspace.tasks.filter((k) => k.matterId === selectedMatter.id);
    const ddTasks = matterTasks.filter((k) => k.phase === 0);
    const execTasks = matterTasks.filter((k) => k.phase === 1);
    const allDDDone = ddTasks.length > 0 && ddTasks.every((k) => k.status === 'done');
    const allExecDone = execTasks.every((k) => k.status === 'done');
    const { stages, activeIdx } = getMatterStages(workspace, selectedMatter);
    const nextAction = getNextAction(workspace, selectedMatter);

    const myMemberId = workspace.currentMember?.id;
    const executedBySelf = workspace.isDemo
      ? currentUserRole === 'a' || currentUserRole === 'n'
      : !!myMemberId && execTasks.some((t) => t.ownerMemberId === myMemberId);

    const closureChecks = [
      { label: 'All tasks completed', passed: matterTasks.every((k) => k.status === 'done') },
      {
        label: workspace.isDemo
          ? 'Evidence attached to every task'
          : 'Execution deliverables recorded',
        passed: workspace.isDemo
          ? matterTasks.every((k) => !!k.evidence)
          : matterTasks.every((k) => k.status === 'done'),
      },
      {
        label: 'Decision recorded by an authorised person',
        passed: selectedMatter.decisionStatus === 'Approved',
      },
      {
        label: 'Verifier did not execute the underlying work',
        passed: !executedBySelf,
      },
    ];

    const demoDocs = workspace.isDemo
      ? [
          ...(selectedMatter.id === 'M-0142'
            ? ['Sale_agreement_draft.pdf', 'Seller_ID_pack.pdf']
            : ['Matter_mandate.pdf']),
          ...matterTasks.filter((k) => k.evidence).map((k) => k.evidence as string),
        ]
      : [];

    const matterVaultDocs = (workspace.documentsList || []).filter(
      (d) => d.matterId === selectedMatter.id
    );

    const handleReopenSubmit = (e: FormEvent) => {
      e.preventDefault();
      if (!reopenReason.trim()) return;
      onReopenMatter(selectedMatter.id, reopenReason.trim());
      setReopenReason('');
    };

    const handleAddTaskSubmit = (e: FormEvent) => {
      e.preventDefault();
      if (!newTaskTitle.trim()) return;
      onAddTask(
        selectedMatter.id,
        newTaskTitle.trim(),
        newTaskOwner,
        newTaskPhase,
        !workspace.isDemo ? newTaskMemberId || workspace.currentMember?.id : undefined
      );
      setNewTaskTitle('');
      setShowAddTask(false);
    };

    const needsPrincipal =
      selectedMatter.amountUsd !== undefined &&
      requiresPrincipal(selectedMatter.amountUsd, workspace.rules.principalThreshold);

    const ownerDisplay =
      selectedMatter.ownerName ||
      (selectedMatter.ownerId ? workspace.people[selectedMatter.ownerId].name : 'Unassigned');

    const activeMembers = (workspace.membersList || []).filter(
      (m) => m.status === 'active' || m.status === 'invited'
    );

    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => onSelectMatter(null)}
          className="glass-btn px-4 py-1.5 rounded-full text-xs inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Back to matters</span>
        </button>

        <div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs mb-2" style={{ color: 'var(--mute)' }}>
            <span className="font-mono-tabular" style={{ color: 'var(--accent)' }}>
              {selectedMatter.code || selectedMatter.id}
            </span>
            <span aria-hidden="true">·</span>
            <StatusText label={selectedMatter.status} />
            <span aria-hidden="true">·</span>
            <span>{selectedMatter.priority} priority</span>
            <span aria-hidden="true">·</span>
            <span>Owner {ownerDisplay}</span>
            <span aria-hidden="true">·</span>
            <span>Due {selectedMatter.due}</span>
          </div>
          <AnimatedWords
            key={selectedMatter.id}
            text={selectedMatter.title}
            as="h1"
            className="font-serif-display text-3xl sm:text-4xl"
            stagger={0.11}
          />
          {selectedMatter.amountUsd !== undefined && selectedMatter.amountUsd > 0 && (
            <p className="text-xs mt-2 font-mono-tabular" style={{ color: 'var(--mute)' }}>
              Value ${selectedMatter.amountUsd.toLocaleString()} ·{' '}
              {needsPrincipal
                ? `Exceeds ${workspace.rules.principalThreshold} house limit — Principal authorisation required`
                : `Within ${workspace.rules.principalThreshold} threshold`}
            </p>
          )}
        </div>

        {/* 5-Stage Governance Chain */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {stages.map((stage, idx) => {
            const isCurrent = !stage.done && idx === activeIdx;
            return (
              <div
                key={stage.label}
                className="rounded-2xl p-3.5 border transition-colors"
                style={{
                  borderColor: isCurrent ? 'var(--accent)' : 'var(--edge)',
                  background: stage.done ? 'var(--glass-elevated)' : 'var(--glass)',
                }}
              >
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-medium" style={{ color: 'var(--ink)' }}>
                    {stage.done ? '✓ ' : ''}
                    {stage.label}
                  </span>
                  <span className="font-mono-tabular" style={{ color: 'var(--mute)' }}>
                    0{idx + 1}
                  </span>
                </div>
                <p className="text-xs" style={{ color: 'var(--mute)' }}>
                  {stage.actor}
                </p>
              </div>
            );
          })}
        </div>

        {/* Next Action Callout */}
        <div className="glass-panel rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-wider mb-1" style={{ color: 'var(--accent)' }}>
              Next required action
            </p>
            <p className="text-base">{nextAction}</p>
          </div>
          {canVerifyAndSubmit &&
            ['Open', 'Waiting'].includes(selectedMatter.status) &&
            allDDDone && (
              <button
                type="button"
                onClick={() => onSubmitDecisionPackage(selectedMatter.id)}
                className="glass-btn-primary px-5 py-2.5 rounded-full text-xs whitespace-nowrap shrink-0 cursor-pointer"
              >
                Submit decision package
              </button>
            )}
        </div>

        {/* Tasks List */}
        <section className="glass-panel rounded-3xl p-6">
          <div className="flex items-center justify-between pb-3 border-b" style={{ borderColor: 'var(--edge)' }}>
            <h2 className="font-serif-display text-2xl">Tasks &amp; evidence</h2>
            {canEditMatters && (
              <button
                type="button"
                onClick={() => setShowAddTask((v) => !v)}
                className="glass-btn px-3.5 py-1.5 rounded-full text-xs inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add task</span>
              </button>
            )}
          </div>

          <AnimatePresence>
            {showAddTask && (
              <motion.form
                initial={{ opacity: 0, y: -8, scale: 0.99 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.99 }}
                transition={{ duration: 0.48, ease: [0.16, 1, 0.3, 1] }}
                onSubmit={handleAddTaskSubmit}
                className="py-4 border-b flex flex-wrap gap-2.5 items-end"
                style={{ borderColor: 'var(--edge)' }}
              >
                <div className="flex-1 min-w-[200px]">
                  <label className="block text-xs mb-1" style={{ color: 'var(--mute)' }}>
                    Task title
                  </label>
                  <input
                    required
                    value={newTaskTitle}
                    onChange={(e) => setNewTaskTitle(e.target.value)}
                    placeholder="e.g. Confirm environmental survey"
                    className="glass-input w-full rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs mb-1" style={{ color: 'var(--mute)' }}>
                    Assignee
                  </label>
                  {!workspace.isDemo && activeMembers.length > 0 ? (
                    <select
                      value={newTaskMemberId}
                      onChange={(e) => setNewTaskMemberId(e.target.value)}
                      className="glass-input rounded-xl px-3 py-2 text-sm"
                    >
                      {activeMembers.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.displayName} ({m.roleLabel})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <select
                      value={newTaskOwner}
                      onChange={(e) => setNewTaskOwner(e.target.value as RoleKey)}
                      className="glass-input rounded-xl px-3 py-2 text-sm"
                    >
                      <option value="a">{workspace.people.a.name} (Lawyer)</option>
                      <option value="n">{workspace.people.n.name} (Accountant)</option>
                      <option value="m">{workspace.people.m.name} (Manager)</option>
                    </select>
                  )}
                </div>
                <div>
                  <label className="block text-xs mb-1" style={{ color: 'var(--mute)' }}>
                    Stage
                  </label>
                  <select
                    value={newTaskPhase}
                    onChange={(e) => setNewTaskPhase(Number(e.target.value) as 0 | 1)}
                    className="glass-input rounded-xl px-3 py-2 text-sm"
                  >
                    <option value={0}>Due diligence (pre-decision)</option>
                    <option value={1}>Execution (post-approval)</option>
                  </select>
                </div>
                <button type="submit" className="glass-btn-primary px-4 py-2 rounded-full text-xs cursor-pointer">
                  Add
                </button>
              </motion.form>
            )}
          </AnimatePresence>

          {matterTasks.length === 0 ? (
            <p className="py-6 text-sm" style={{ color: 'var(--mute)' }}>
              No tasks added to this matter yet.
            </p>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
              {matterTasks.map((task) => {
                const isActivePhase =
                  task.phase === 0
                    ? ['Open', 'Waiting'].includes(selectedMatter.status)
                    : selectedMatter.status === 'In Execution';
                const isOwner = workspace.isDemo
                  ? task.ownerId === currentUserRole
                  : canEditMatters || task.ownerMemberId === myMemberId;
                const canResolve = task.status === 'block' && canVerifyAndSubmit;
                const canComplete =
                  task.status !== 'done' &&
                  task.status !== 'block' &&
                  isOwner &&
                  isActivePhase;

                return (
                  <div
                    key={task.id}
                    className="py-4 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium">{task.title}</span>
                        {task.evidence && (
                          <button
                            type="button"
                            onClick={() => {
                              const foundVault = (workspace.documentsList || []).find(
                                (d) => d.id === task.evidenceDocId || d.name === task.evidence
                              );
                              setPreviewVaultDoc(foundVault || null);
                              setPreviewDocName(task.evidence || null);
                            }}
                            className="text-xs font-mono-tabular inline-flex items-center gap-1 hover:underline cursor-pointer"
                            style={{ color: 'var(--ok)' }}
                          >
                            <span>· {task.evidence}</span>
                          </button>
                        )}
                      </div>
                      <p className="text-xs mt-1" style={{ color: 'var(--mute)' }}>
                        <span>{task.ownerName || workspace.people[task.ownerId].name}</span>
                        <span> · {task.phase === 0 ? 'Due diligence' : 'Execution'}</span>
                        {task.due && <span> · Due {task.due}</span>}
                        {task.status === 'block' && task.blockedReason && (
                          <span style={{ color: 'var(--bad)' }}>
                            {' '}
                            · Blocked: {task.blockedReason}
                          </span>
                        )}
                        {task.phase === 1 && !isActivePhase && task.status !== 'done' && (
                          <span> · Starts after Principal approval</span>
                        )}
                      </p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <StatusText label={TASK_STATE_LABEL[task.status]} />
                      {canResolve && (
                        <button
                          type="button"
                          onClick={() => onResolveBlocker(task.id)}
                          className="glass-btn px-3.5 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Resolve blocker
                        </button>
                      )}
                      {canComplete && (
                        <button
                          type="button"
                          onClick={() => onCompleteTask(task.id)}
                          className="glass-btn-primary px-3.5 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Complete
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <p className="text-xs pt-4 border-t" style={{ borderColor: 'var(--edge)', color: 'var(--mute)' }}>
            Entity: {selectedMatter.entity || workspace.name}
            {selectedMatter.asset ? ` · Asset: ${selectedMatter.asset}` : ''} · Cleared participants:{' '}
            {selectedMatter.participantNames && selectedMatter.participantNames.length > 0
              ? selectedMatter.participantNames.join(', ')
              : selectedMatter.participants.map((id) => workspace.people[id].name).join(', ')}
          </p>
        </section>

        {/* Documents */}
        <section className="glass-panel rounded-3xl p-6">
          <h2 className="font-serif-display text-2xl mb-3">Documents</h2>
          <p className="text-xs mb-4" style={{ color: 'var(--mute)' }}>
            Classification defaults to {(selectedMatter.classification || workspace.rules.defaultClassification).toLowerCase()}. Visible only to cleared participants.
          </p>

          {workspace.isDemo ? (
            <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
              {demoDocs.map((doc) => (
                <div key={doc} className="py-3 flex items-center justify-between gap-4">
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewVaultDoc(null);
                      setPreviewDocName(doc);
                    }}
                    className="flex items-center gap-2.5 text-sm font-mono-tabular hover:underline text-left cursor-pointer"
                  >
                    <FileText className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
                    <span>{doc}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewVaultDoc(null);
                      setPreviewDocName(doc);
                    }}
                    className="glass-btn px-3.5 py-1 rounded-full text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Preview</span>
                  </button>
                </div>
              ))}
            </div>
          ) : matterVaultDocs.length === 0 ? (
            <p className="text-xs" style={{ color: 'var(--mute)' }}>
              No documents attached to {selectedMatter.code || selectedMatter.id} yet. Upload files in the Document Vault.
            </p>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
              {matterVaultDocs.map((doc) => (
                <div key={doc.id} className="py-3 flex items-center justify-between gap-4">
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewVaultDoc(doc);
                      setPreviewDocName(doc.name);
                    }}
                    className="flex items-center gap-2.5 text-sm font-mono-tabular hover:underline text-left cursor-pointer"
                  >
                    <FileText className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
                    <span>
                      {doc.name} (v{doc.version})
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewVaultDoc(doc);
                      setPreviewDocName(doc.name);
                    }}
                    className="glass-btn px-3.5 py-1 rounded-full text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Preview</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Closure Checks */}
        {['Completed', 'Closed'].includes(selectedMatter.status) && (
          <section className="glass-panel rounded-3xl p-6">
            <h2 className="font-serif-display text-2xl mb-4">Closure verification checks</h2>
            <div className="space-y-2.5 mb-5">
              {closureChecks.map((check) => (
                <div key={check.label} className="flex items-center gap-2.5 text-sm">
                  {check.passed ? (
                    <Check className="w-4 h-4 shrink-0" style={{ color: 'var(--ok)' }} aria-hidden="true" />
                  ) : (
                    <XCircle className="w-4 h-4 shrink-0" style={{ color: 'var(--bad)' }} aria-hidden="true" />
                  )}
                  <span style={{ color: check.passed ? 'var(--ok)' : 'var(--bad)' }}>
                    {check.label}
                  </span>
                </div>
              ))}
            </div>
            {canVerifyAndSubmit && selectedMatter.status === 'Completed' && allExecDone && (
              <button
                type="button"
                onClick={() => onVerifyAndClose(selectedMatter.id)}
                className="glass-btn-primary px-5 py-2.5 rounded-full text-xs cursor-pointer"
              >
                Verify and close matter
              </button>
            )}
          </section>
        )}

        {/* Reopen Matter */}
        {canEditMatters &&
          ['Closed', 'Completed', 'On Hold'].includes(selectedMatter.status) && (
            <form onSubmit={handleReopenSubmit} className="glass-panel rounded-2xl p-5 flex flex-wrap gap-3">
              <input
                required
                value={reopenReason}
                onChange={(e) => setReopenReason(e.target.value)}
                placeholder="Mandatory reason for reopening matter"
                aria-label="Reason for reopening"
                className="glass-input flex-1 min-w-[220px] rounded-xl px-3.5 py-2 text-sm"
              />
              <button type="submit" className="glass-btn px-5 py-2 rounded-full text-xs cursor-pointer">
                Reopen matter
              </button>
            </form>
          )}

        <AnimatePresence>
          {previewDocName && (
            <DocumentPreviewModal
              docName={previewDocName}
              docList={workspace.isDemo ? demoDocs : matterVaultDocs.map((d) => d.name)}
              vaultDoc={previewVaultDoc}
              workspace={workspace}
              matter={selectedMatter}
              onSelectDoc={(name) => {
                setPreviewDocName(name);
                setPreviewVaultDoc(matterVaultDocs.find((d) => d.name === name) || null);
              }}
              onClose={() => {
                setPreviewDocName(null);
                setPreviewVaultDoc(null);
              }}
            />
          )}
        </AnimatePresence>
      </div>
    );
  }

  const statuses = ['All', 'Open', 'Waiting', 'Ready for Decision', 'In Execution', 'Closed'];
  const filteredMatters = workspace.matters.filter((m) => {
    const matchesStatus = statusFilter === 'All' || m.status === statusFilter;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      m.title.toLowerCase().includes(q) ||
      m.id.toLowerCase().includes(q) ||
      (m.code && m.code.toLowerCase().includes(q));
    return matchesStatus && matchesSearch;
  });

  return (
    <div className="space-y-6">
      <div>
        <AnimatedWords text="Matters" as="h1" className="font-serif-display text-3xl sm:text-4xl mb-1.5" />
        <p className="text-sm sm:text-base" style={{ color: 'var(--mute)' }}>
          Each matter has one accountable owner, a lifecycle status, and a single next action.
        </p>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 p-1 glass-surface rounded-full">
          {statuses.map((st) => {
            const active = statusFilter === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className="relative px-3 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                style={{ color: active ? 'var(--accent-ink)' : 'var(--mute)' }}
              >
                {active && (
                  <motion.span
                    layoutId="matters-filter-pill"
                    transition={{ duration: 0.52, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute inset-0 rounded-full"
                    style={{
                      background:
                        'linear-gradient(180deg, rgba(255, 255, 255, 0.32) 0%, rgba(255, 255, 255, 0) 58%), var(--accent)',
                    }}
                    aria-hidden="true"
                  />
                )}
                <span className="relative z-10 font-medium">{st}</span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            className="w-3.5 h-3.5 absolute left-3.5 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--mute)' }}
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ID or title..."
            aria-label="Search matters"
            className="glass-input w-full rounded-full pl-9 pr-4 py-1.5 text-xs"
          />
        </div>
      </div>

      <section className="glass-panel rounded-3xl px-6 py-2">
        {filteredMatters.length === 0 ? (
          <p className="py-8 text-sm text-center" style={{ color: 'var(--mute)' }}>
            No matters match your filter.
          </p>
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
            {filteredMatters.map((matter) => {
              const isUnassigned = !matter.ownerId && !matter.ownerMemberId;
              return (
                <div
                  key={matter.id}
                  className="py-4 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-2.5">
                      <span className="font-mono-tabular text-xs" style={{ color: 'var(--accent)' }}>
                        {matter.code || matter.id}
                      </span>
                      <span className="text-base">{matter.title}</span>
                    </div>
                    <p className="text-xs mt-1" style={{ color: 'var(--mute)' }}>
                      {isUnassigned
                        ? 'No owner'
                        : matter.ownerName || workspace.people[matter.ownerId as RoleKey]?.name}{' '}
                      · Due {matter.due} · {getNextAction(workspace, matter)}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <StatusText label={matter.status} />
                    {isUnassigned && canEditMatters && (
                      <button
                        type="button"
                        onClick={() => onAssignOwner(matter.id)}
                        className="glass-btn px-3.5 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Assign to me
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onSelectMatter(matter.id)}
                      className="glass-btn-primary px-4 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Open
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
