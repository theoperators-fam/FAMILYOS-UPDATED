import { StatusText } from '../StatusText';
import { AnimatedWords } from '../AnimatedWords';
import { requiresPrincipal } from '../../utils/logicEngine';
import type { FamilyWorkspace, RoleKey } from '../../types/familyos';

interface DecisionsViewProps {
  workspace: FamilyWorkspace;
  currentUserRole: RoleKey;
  onDecisionAction: (
    decisionId: string,
    action:
      | 'Approve'
      | 'Countersign'
      | 'Reject'
      | 'Defer'
      | 'RequestInfo'
      | 'InitiateBreakGlass'
      | 'CompleteBreakGlass'
  ) => void;
}

export function DecisionsView({
  workspace,
  currentUserRole,
  onDecisionAction,
}: DecisionsViewProps) {
  // Scripted M-0142 banner stays strictly inside the Halloran demo workspace
  const quayMatter = workspace.isDemo
    ? workspace.matters.find((m) => m.id === 'M-0142')
    : undefined;
  const quaySubmitted = workspace.isDemo
    ? workspace.decisions.some((d) => d.id === 'D-021')
    : false;
  const quayDDDone = workspace.isDemo
    ? workspace.tasks.filter((k) => k.matterId === 'M-0142' && k.phase === 0 && k.status === 'done').length
    : 0;

  const canActOnApproveScope = workspace.isDemo
    ? currentUserRole === 'p'
    : !!(workspace.isPrincipal || workspace.scopes?.Decisions === 'approve');
  const canActOnCountersignScope = !workspace.isDemo && !!(
    workspace.canCountersign || workspace.scopes?.Decisions === 'countersign'
  );
  const activePrincipalCount = !workspace.isDemo
    ? (workspace.membersList || []).filter(
        (m) => m.status === 'active' && (m.circleNames || []).some((c) => c === 'Principal')
      ).length
    : 1;

  return (
    <div className="space-y-6">
      <div>
        <AnimatedWords text="Decisions" as="h1" className="font-serif-display text-3xl sm:text-4xl mb-1.5" />
        <p className="text-sm sm:text-base" style={{ color: 'var(--mute)' }}>
          Preparing, authorising, and executing stay with different people. House threshold:{' '}
          <span className="font-mono-tabular" style={{ color: 'var(--ink)' }}>
            {workspace.rules.principalThreshold}
          </span>
          .
        </p>
      </div>

      {workspace.isDemo && quayMatter && !quaySubmitted && (
        <div className="glass-panel rounded-3xl p-6">
          <div className="flex items-center justify-between gap-3 mb-2">
            <span className="font-mono-tabular text-xs" style={{ color: 'var(--accent)' }}>
              {quayMatter.id} · Demo — awaiting submission
            </span>
            <span className="text-xs font-mono-tabular" style={{ color: 'var(--mute)' }}>
              {quayDDDone} of 3 due diligence tasks done
            </span>
          </div>
          <h2 className="font-serif-display text-2xl mb-1">{quayMatter.title}</h2>
          <p className="text-sm" style={{ color: 'var(--mute)' }}>
            Decision package is not submitted yet. Once {workspace.people.m.name} resolves the blocker and due diligence completes, it will appear here for {workspace.people.p.name}.
          </p>
        </div>
      )}

      <div className="space-y-4">
        {workspace.decisions.map((decision) => {
          const aboveThreshold = requiresPrincipal(
            decision.amountUsd,
            workspace.rules.principalThreshold
          );
          const approveCount = (decision.approvals || []).filter(
            (a) => a.action === 'Approve' || a.action === 'Countersign'
          ).length;
          const myMemberId = workspace.currentMember?.id;
          const alreadySignedByMe = !!(
            myMemberId &&
            (decision.approvals || []).some(
              (a) =>
                (a.action === 'Approve' || a.action === 'Countersign') &&
                a.approverMemberId === myMemberId
            )
          );
          const isSelfRequester = !!(
            myMemberId &&
            (decision.requestedByMemberId === myMemberId ||
              decision.preparedByMemberId === myMemberId)
          );
          const blockedByThreshold =
            !workspace.isDemo && aboveThreshold && !workspace.isPrincipal;
          const showCountersignButton =
            !workspace.isDemo &&
            workspace.rules.twoPersonApproval &&
            aboveThreshold &&
            canActOnCountersignScope &&
            !workspace.isPrincipal &&
            approveCount >= 1 &&
            !alreadySignedByMe &&
            !isSelfRequester;
          const showBreakGlass =
            !workspace.isDemo &&
            workspace.isPrincipal &&
            workspace.rules.twoPersonApproval &&
            activePrincipalCount <= 1 &&
            !isSelfRequester;
          const breakGlassUnlockMs = decision.breakGlassUnlockAt
            ? new Date(decision.breakGlassUnlockAt).getTime()
            : null;
          const breakGlassReady = breakGlassUnlockMs !== null && Date.now() >= breakGlassUnlockMs;

          return (
            <article key={decision.id} className="glass-panel rounded-3xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 text-xs">
                  <span className="font-mono-tabular" style={{ color: 'var(--accent)' }}>
                    {decision.code || decision.id}
                  </span>
                  <span aria-hidden="true" style={{ color: 'var(--mute)' }}>·</span>
                  <span className="font-mono-tabular" style={{ color: 'var(--mute)' }}>
                    {decision.matterId}
                  </span>
                  <span aria-hidden="true" style={{ color: 'var(--mute)' }}>·</span>
                  <span className="font-mono-tabular" style={{ color: 'var(--ink)' }}>
                    {decision.amountLabel}
                  </span>
                  {workspace.rules.twoPersonApproval && !workspace.isDemo && (
                    <>
                      <span aria-hidden="true" style={{ color: 'var(--mute)' }}>·</span>
                      <span className="font-mono-tabular" style={{ color: 'var(--accent)' }}>
                        {approveCount}/2 distinct approvals
                      </span>
                    </>
                  )}
                </div>
                <StatusText label={decision.status} />
              </div>

              <div>
                <h2 className="font-serif-display text-2xl mb-1.5">{decision.title}</h2>
                <p className="text-sm leading-relaxed">{decision.rationale}</p>
              </div>

              <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs" style={{ color: 'var(--mute)' }}>
                <span>Prepared by: {decision.preparedBy}</span>
                <span>Authorising seat: {aboveThreshold ? 'Principal circle (+ countersign if two-person)' : decision.authority}</span>
                {decision.note && (
                  <span style={{ color: 'var(--accent)' }}>Note: {decision.note}</span>
                )}
              </div>

              <p className="text-xs pt-3 border-t" style={{ borderColor: 'var(--edge)', color: 'var(--mute)' }}>
                {decision.riskNote}
              </p>

              {decision.status === 'Pending' && (
                <div className="pt-2 space-y-2">
                  {canActOnApproveScope && !blockedByThreshold ? (
                    <>
                      <div className="flex flex-wrap gap-2.5">
                        <button
                          type="button"
                          onClick={() => onDecisionAction(decision.id, 'Approve')}
                          className="glass-btn-primary px-5 py-2 rounded-full text-xs cursor-pointer"
                        >
                          {alreadySignedByMe
                            ? 'Already signed'
                            : isSelfRequester && !workspace.isDemo
                            ? 'Approve (blocked by self-approval rule)'
                            : 'Approve'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDecisionAction(decision.id, 'Reject')}
                          className="glass-btn px-4 py-2 rounded-full text-xs cursor-pointer"
                        >
                          Reject
                        </button>
                        <button
                          type="button"
                          onClick={() => onDecisionAction(decision.id, 'Defer')}
                          className="glass-btn px-4 py-2 rounded-full text-xs cursor-pointer"
                        >
                          Defer
                        </button>
                        <button
                          type="button"
                          onClick={() => onDecisionAction(decision.id, 'RequestInfo')}
                          className="glass-btn px-4 py-2 rounded-full text-xs cursor-pointer"
                        >
                          Request information
                        </button>
                        {showBreakGlass && !decision.breakGlassUnlockAt && (
                          <button
                            type="button"
                            onClick={() => onDecisionAction(decision.id, 'InitiateBreakGlass')}
                            className="glass-btn px-4 py-2 rounded-full text-xs cursor-pointer"
                          >
                            Break-glass (24h delay + PIN)
                          </button>
                        )}
                        {showBreakGlass && decision.breakGlassUnlockAt && (
                          <button
                            type="button"
                            disabled={!breakGlassReady}
                            onClick={() => onDecisionAction(decision.id, 'CompleteBreakGlass')}
                            className="glass-btn px-4 py-2 rounded-full text-xs cursor-pointer disabled:opacity-50"
                          >
                            {breakGlassReady
                              ? 'Complete break-glass'
                              : `Break-glass locked until ${new Date(decision.breakGlassUnlockAt).toLocaleString()}`}
                          </button>
                        )}
                      </div>
                      {!workspace.isDemo && isSelfRequester && (
                        <p className="text-[11px]" style={{ color: 'var(--mute)' }}>
                          You prepared or submitted this package — another authorised member must approve it.
                        </p>
                      )}
                    </>
                  ) : showCountersignButton ? (
                    <div className="flex flex-wrap gap-2.5">
                      <button
                        type="button"
                        onClick={() => onDecisionAction(decision.id, 'Countersign')}
                        className="glass-btn-primary px-5 py-2 rounded-full text-xs cursor-pointer"
                      >
                        Countersign (2nd signature)
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs" style={{ color: 'var(--accent)' }}>
                      {blockedByThreshold
                        ? `Above ${workspace.rules.principalThreshold} threshold: server restricts primary authorisation to a Principal circle member${
                            canActOnCountersignScope ? ' (you may countersign once a Principal approves).' : '.'
                          }`
                        : `Separation of duties active: only an authorised approver can decide.`}
                    </p>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
