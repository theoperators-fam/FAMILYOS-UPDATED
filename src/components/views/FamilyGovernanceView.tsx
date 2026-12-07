import { Lock } from 'lucide-react';
import { StatusText } from '../StatusText';
import { AnimatedWords } from '../AnimatedWords';
import { formatIsoDateShort } from '../../utils/dates';
import type { FamilyWorkspace } from '../../types/familyos';

interface FamilyGovernanceViewProps {
  workspace: FamilyWorkspace;
  onConfirmAttendance: (itemId?: string) => void;
  onAcknowledgeCharter: (itemId?: string) => void;
}

export function FamilyGovernanceView({
  workspace,
  onConfirmAttendance,
  onAcknowledgeCharter,
}: FamilyGovernanceViewProps) {
  const firstName = (
    workspace.currentMember?.displayName || workspace.people.f.name
  ).split(' ')[0];

  const myMemberId = workspace.currentMember?.id || '';
  const liveItems = !workspace.isDemo ? workspace.governanceItems || [] : [];

  return (
    <div className="space-y-6">
      <div>
        <AnimatedWords
          as="h1"
          className="font-serif-display text-3xl sm:text-4xl mb-1.5"
          segments={[
            { text: 'Good evening,' },
            { text: `${firstName}.`, italic: true },
          ]}
        />
        <p className="text-sm sm:text-base" style={{ color: 'var(--mute)' }}>
          You see only the family governance items shared with you. Operational holdings, staff matters, and external contracts remain separate.
        </p>
      </div>

      <section className="glass-panel rounded-3xl px-6 py-2">
        {!workspace.isDemo && liveItems.length > 0 ? (
          <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
            {liveItems.map((item) => {
              const isCouncil = /council|meeting/i.test(item.title);
              const done = isCouncil
                ? item.attendingMemberIds.includes(myMemberId)
                : item.reviewedMemberIds.includes(myMemberId);

              return (
                <div
                  key={item.id}
                  className="py-5 flex flex-wrap items-center justify-between gap-4"
                >
                  <div>
                    <h2 className="font-serif-display text-xl mb-1">{item.title}</h2>
                    <p className="text-xs" style={{ color: 'var(--mute)' }}>
                      {item.subtitle}
                      {item.eventAt ? ` · ${formatIsoDateShort(item.eventAt)}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <StatusText
                      label={
                        done
                          ? isCouncil
                            ? 'Attendance confirmed'
                            : 'Reviewed & noted'
                          : isCouncil
                          ? 'Awaiting you'
                          : 'Pending review'
                      }
                    />
                    {!done && (
                      <button
                        type="button"
                        onClick={() =>
                          isCouncil
                            ? onConfirmAttendance(item.id)
                            : onAcknowledgeCharter(item.id)
                        }
                        className={
                          isCouncil
                            ? 'glass-btn-primary px-4 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 cursor-pointer'
                            : 'glass-btn px-4 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 cursor-pointer'
                        }
                      >
                        {isCouncil ? 'Confirm attendance' : 'Mark draft reviewed'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
            <div className="py-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-serif-display text-xl mb-1">
                  Family council meeting, 12 December
                </h2>
                <p className="text-xs" style={{ color: 'var(--mute)' }}>
                  Governance · Organised by {workspace.people.m.name}
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <StatusText
                  label={workspace.familyCouncilAttending ? 'Attendance confirmed' : 'Awaiting you'}
                />
                {!workspace.familyCouncilAttending && (
                  <button
                    type="button"
                    onClick={() => onConfirmAttendance()}
                    className="glass-btn-primary px-4 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Confirm attendance
                  </button>
                )}
              </div>
            </div>

            <div className="py-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-serif-display text-xl mb-1">Family charter review</h2>
                <p className="text-xs" style={{ color: 'var(--mute)' }}>
                  Draft shared with you · Comments due 8 December
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <StatusText
                  label={workspace.charterCommentSubmitted ? 'Reviewed & noted' : 'Pending review'}
                />
                {!workspace.charterCommentSubmitted && (
                  <button
                    type="button"
                    onClick={() => onAcknowledgeCharter()}
                    className="glass-btn px-4 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Mark draft reviewed
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      <div className="glass-panel rounded-2xl p-5 flex items-start gap-3">
        <Lock className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
        <p className="text-xs leading-relaxed" style={{ color: 'var(--mute)' }}>
          <strong className="font-medium" style={{ color: 'var(--ink)' }}>
            Family membership is not administrative access:
          </strong>{' '}
          In larger multi-generational families, separating family governance from day-to-day asset operations protects both family harmony and confidentiality.
        </p>
      </div>
    </div>
  );
}
