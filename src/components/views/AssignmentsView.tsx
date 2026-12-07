import { useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { Eye, Lock } from 'lucide-react';
import { StatusText } from '../StatusText';
import { AnimatedWords } from '../AnimatedWords';
import { DocumentPreviewModal } from '../DocumentPreviewModal';
import type { FamilyWorkspace, RoleKey } from '../../types/familyos';

interface AssignmentsViewProps {
  workspace: FamilyWorkspace;
  currentUserRole: RoleKey;
  onCompleteTask: (taskId: number) => void;
}

const TASK_STATE_LABEL: Record<string, string> = {
  todo: 'Not started',
  prog: 'In progress',
  block: 'Blocked',
  done: 'Completed',
};

export function AssignmentsView({
  workspace,
  currentUserRole,
  onCompleteTask,
}: AssignmentsViewProps) {
  const [previewDoc, setPreviewDoc] = useState<string | null>(null);
  const myMemberId = workspace.currentMember?.id;
  const actorName = workspace.currentMember?.displayName || workspace.people[currentUserRole].name;
  const visibilityRule =
    workspace.currentMember?.visibilityNote || workspace.people[currentUserRole].visibilityRule;

  const myTasks = workspace.tasks.filter((k) =>
    !workspace.isDemo && myMemberId ? k.ownerMemberId === myMemberId : k.ownerId === currentUserRole
  );
  const evidenceDocs = myTasks.filter((k) => k.evidence).map((k) => k.evidence as string);
  const previewVaultDoc =
    previewDoc && !workspace.isDemo
      ? (workspace.documentsList || []).find((d) => d.name === previewDoc)
      : undefined;

  return (
    <div className="space-y-6">
      <div>
        <AnimatedWords
          text="Your assignments"
          as="h1"
          className="font-serif-display text-3xl sm:text-4xl mb-1.5"
        />
        <p className="text-sm sm:text-base" style={{ color: 'var(--mute)' }}>
          You see only the work explicitly assigned to {actorName}. Other family matters, trusts, and ledgers are not visible.
        </p>
      </div>

      <section className="glass-panel rounded-3xl px-6 py-2">
        {myTasks.length === 0 ? (
          <p className="py-8 text-sm text-center" style={{ color: 'var(--mute)' }}>
            No tasks are currently assigned to you.
          </p>
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
            {myTasks.map((task) => {
              const parentMatter = workspace.matters.find((m) => m.id === task.matterId);
              const isActivePhase =
                parentMatter &&
                (task.phase === 0
                  ? ['Open', 'Waiting'].includes(parentMatter.status)
                  : parentMatter.status === 'In Execution');
              const canComplete =
                task.status !== 'done' && task.status !== 'block' && !!isActivePhase;

              return (
                <div
                  key={task.id}
                  className="py-4 flex flex-wrap items-center justify-between gap-4"
                >
                  <div>
                    <div className="flex flex-wrap items-baseline gap-2.5">
                      <span className="font-mono-tabular text-xs" style={{ color: 'var(--accent)' }}>
                        {parentMatter?.code || task.matterId}
                      </span>
                      <span className="text-base font-medium">{task.title}</span>
                      {task.evidence && (
                        <button
                          type="button"
                          onClick={() => setPreviewDoc(task.evidence || null)}
                          className="text-xs font-mono-tabular inline-flex items-center gap-1 hover:underline cursor-pointer"
                          style={{ color: 'var(--ok)' }}
                        >
                          <span>· {task.evidence}</span>
                        </button>
                      )}
                    </div>
                    <p className="text-xs mt-1" style={{ color: 'var(--mute)' }}>
                      {parentMatter ? parentMatter.title : task.matterId}
                      {task.due && ` · Due ${task.due}`}
                      {task.phase === 1 && !isActivePhase && task.status !== 'done'
                        ? ' · Starts after Principal approval'
                        : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <StatusText label={TASK_STATE_LABEL[task.status]} />
                    {task.evidence && (
                      <button
                        type="button"
                        onClick={() => setPreviewDoc(task.evidence || null)}
                        className="glass-btn px-3 py-1.5 rounded-full text-xs inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Preview</span>
                      </button>
                    )}
                    {canComplete && (
                      <button
                        type="button"
                        onClick={() => onCompleteTask(task.id)}
                        className="glass-btn-primary px-4 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Complete with evidence
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className="glass-panel rounded-2xl p-5 flex items-start gap-3">
        <Lock className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
        <p className="text-xs leading-relaxed" style={{ color: 'var(--mute)' }}>
          <strong className="font-medium" style={{ color: 'var(--ink)' }}>
            Why your view is scoped:
          </strong>{' '}
          {visibilityRule}
        </p>
      </div>

      <AnimatePresence>
        {previewDoc && (
          <DocumentPreviewModal
            docName={previewDoc}
            docList={evidenceDocs}
            vaultDoc={previewVaultDoc}
            workspace={workspace}
            onSelectDoc={setPreviewDoc}
            onClose={() => setPreviewDoc(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
