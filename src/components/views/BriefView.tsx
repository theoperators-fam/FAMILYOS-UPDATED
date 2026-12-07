import { computeSignals, getNextAction } from '../../utils/logicEngine';
import { AnimatedWords } from '../AnimatedWords';
import type { FamilyWorkspace } from '../../types/familyos';

interface BriefViewProps {
  workspace: FamilyWorkspace;
}

export function BriefView({ workspace }: BriefViewProps) {
  const signals = computeSignals(workspace);
  const completedTasks = workspace.tasks.filter((k) => k.status === 'done').map((k) => k.title);
  const hasBlockers = signals.blocked.length > 0;

  const recommendation = workspace.isDemo
    ? signals.late.length > 0
      ? 'Chase the overdue tax review today. It is currently holding up the decision package.'
      : 'No urgent intervention suggested. Proceed along the active matter stages.'
    : signals.late.length > 0
    ? `Follow up on ${signals.late[0]}. It is past its scheduled ISO due date.`
    : 'No overdue items detected against the current clock.';

  const missingInfo = workspace.isDemo
    ? hasBlockers
      ? 'Lease schedule and survey from the seller on M-0142.'
      : 'None recorded across active matters.'
    : hasBlockers
    ? signals.blocked
        .map((k) => `${k.matterId}: ${k.blockedReason || k.title}`)
        .join(' · ')
    : 'None recorded across visible matters.';

  const sections = [
    { title: 'Completed', items: completedTasks },
    { title: 'Overdue', items: signals.late },
    {
      title: 'Blocked',
      items: signals.blocked.map((k) => `${k.title}: ${k.blockedReason || 'Blocked'}`),
    },
    {
      title: 'Waiting',
      items: signals.waiting.map((m) => `${m.code || m.id} ${m.title}`),
    },
    {
      title: 'Needs management',
      items: [
        ...workspace.decisions
          .filter((d) => d.status === 'Pending')
          .map((d) => `Decision: ${d.title}`),
        ...signals.unowned.map((m) => `No owner: ${m.title}`),
      ],
    },
    {
      title: 'Next across all matters',
      items: workspace.matters.map((m) => `${m.code || m.id}: ${getNextAction(workspace, m)}`),
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <AnimatedWords text="Operational brief" as="h1" className="font-serif-display text-3xl sm:text-4xl mb-1.5" />
        <p className="text-sm sm:text-base" style={{ color: 'var(--mute)' }}>
          Confirmed facts, unconfirmed recommendations, and missing information are strictly separated.
        </p>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        {sections.map((sec) => (
          <section key={sec.title} className="glass-panel rounded-3xl p-6">
            <h2 className="font-serif-display text-xl mb-3">{sec.title}</h2>
            {sec.items.length > 0 ? (
              <ul className="space-y-2 text-sm list-disc pl-5">
                {sec.items.map((item, idx) => (
                  <li key={`${sec.title}-${idx}`}>{item}</li>
                ))}
              </ul>
            ) : (
              <p className="text-sm" style={{ color: 'var(--mute)' }}>
                None.
              </p>
            )}
          </section>
        ))}
      </div>

      <section className="glass-panel rounded-3xl p-6 space-y-4">
        <div>
          <p className="text-xs uppercase tracking-wider mb-1" style={{ color: 'var(--accent)' }}>
            Recommendation, not confirmed
          </p>
          <p className="text-sm leading-relaxed">{recommendation}</p>
        </div>

        <div className="pt-4 border-t" style={{ borderColor: 'var(--edge)' }}>
          <p className="text-xs uppercase tracking-wider mb-1" style={{ color: 'var(--bad)' }}>
            Missing information
          </p>
          <p className="text-sm leading-relaxed">{missingInfo}</p>
        </div>
      </section>
    </div>
  );
}
