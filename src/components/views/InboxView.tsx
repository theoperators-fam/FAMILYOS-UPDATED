import { useState, type FormEvent } from 'react';
import { StatusText } from '../StatusText';
import { AnimatedWords } from '../AnimatedWords';
import type { FamilyWorkspace, RoleKey } from '../../types/familyos';

interface InboxViewProps {
  workspace: FamilyWorkspace;
  currentUserRole: RoleKey;
  onAcknowledge: (messageId: string) => void;
  onSendMessage: (payload: {
    toName: string;
    toMemberId?: string;
    matterId: string;
    subject: string;
    body: string;
  }) => Promise<string> | string;
}

export function InboxView({
  workspace,
  currentUserRole,
  onAcknowledge,
  onSendMessage,
}: InboxViewProps) {
  const [toName, setToName] = useState('');
  const [matterId, setMatterId] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [error, setError] = useState('');

  const myMemberId = workspace.currentMember?.id;
  const received = workspace.inbox.filter((m) =>
    !workspace.isDemo && myMemberId ? m.toMemberId === myMemberId : m.to === currentUserRole
  );
  const sent = workspace.inbox.filter((m) =>
    !workspace.isDemo && myMemberId ? m.fromMemberId === myMemberId : m.from === currentUserRole
  );

  const liveRecipients =
    !workspace.isDemo && workspace.membersList
      ? workspace.membersList.filter((m) => m.id !== myMemberId && m.status !== 'recorded')
      : [];

  const demoRecipients = (Object.keys(workspace.people) as RoleKey[]).filter(
    (r) => r !== currentUserRole
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const matchedLive = liveRecipients.find(
      (m) =>
        m.displayName.toLowerCase() === toName.trim().toLowerCase() ||
        m.displayName.split(' ')[0].toLowerCase() === toName.trim().toLowerCase()
    );
    const err = await onSendMessage({
      toName,
      toMemberId: matchedLive?.id,
      matterId,
      subject,
      body,
    });
    if (err) {
      setError(err);
      return;
    }
    setError('');
    setToName('');
    setMatterId('');
    setSubject('');
    setBody('');
  };

  return (
    <div className="space-y-6">
      <div>
        <AnimatedWords text="Inbox" as="h1" className="font-serif-display text-3xl sm:text-4xl mb-1.5" />
        <p className="text-sm sm:text-base" style={{ color: 'var(--mute)' }}>
          Messages stay bound to their matter. Delivered, acknowledged, and completed are separate states—and you cannot message someone about a matter they are not cleared on.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="glass-panel rounded-3xl p-6 space-y-3">
        <div className="flex flex-wrap gap-3">
          <input
            list="inbox-people"
            required
            value={toName}
            onChange={(e) => setToName(e.target.value)}
            placeholder="Send to (person's name)"
            aria-label="Send to"
            className="glass-input flex-1 min-w-[180px] rounded-xl px-3.5 py-2 text-sm"
          />
          <select
            value={matterId}
            onChange={(e) => setMatterId(e.target.value)}
            aria-label="Matter"
            className="glass-input rounded-xl px-3.5 py-2 text-sm"
          >
            <option value="">No matter (direct)</option>
            {workspace.matters.map((m) => (
              <option key={m.id} value={m.id}>
                {m.code || m.id} · {m.title.slice(0, 28)}
              </option>
            ))}
          </select>
        </div>

        <input
          required
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Subject"
          aria-label="Subject"
          className="glass-input w-full rounded-xl px-3.5 py-2 text-sm"
        />

        <div className="flex flex-wrap gap-3">
          <input
            required
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Message"
            aria-label="Message"
            className="glass-input flex-1 min-w-[220px] rounded-xl px-3.5 py-2 text-sm"
          />
          <button type="submit" className="glass-btn-primary px-6 py-2 rounded-full text-sm cursor-pointer">
            Send
          </button>
        </div>

        {error && (
          <p className="text-xs" role="alert" style={{ color: 'var(--bad)' }}>
            {error}
          </p>
        )}

        <datalist id="inbox-people">
          {!workspace.isDemo
            ? liveRecipients.map((m) => <option key={m.id} value={m.displayName} />)
            : demoRecipients.map((r) => <option key={r} value={workspace.people[r].name} />)}
        </datalist>
      </form>

      <section className="space-y-3">
        <h2 className="font-serif-display text-2xl">Received</h2>
        {received.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--mute)' }}>
            No messages received yet.
          </p>
        ) : (
          received.map((msg) => (
            <article key={msg.id} className="glass-panel rounded-2xl p-5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2" style={{ color: 'var(--mute)' }}>
                  <span style={{ color: 'var(--ink)' }}>
                    From {msg.fromName || workspace.people[msg.from].name}
                  </span>
                  {msg.matterId && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular" style={{ color: 'var(--accent)' }}>
                        {workspace.matters.find((m) => m.id === msg.matterId)?.code || msg.matterId}
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>Delivered {msg.when}</span>
                </div>
                <StatusText
                  label={msg.acknowledged ? 'Acknowledged' : 'Not yet acknowledged'}
                />
              </div>
              <h3 className="font-serif-display text-xl">{msg.subject}</h3>
              <p className="text-sm leading-relaxed">{msg.body}</p>
              {!msg.acknowledged && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => onAcknowledge(msg.id)}
                    className="glass-btn-primary px-4 py-1.5 rounded-full text-xs cursor-pointer"
                  >
                    Acknowledge
                  </button>
                </div>
              )}
            </article>
          ))
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-serif-display text-2xl">Sent</h2>
        {sent.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--mute)' }}>
            Nothing sent yet.
          </p>
        ) : (
          sent.map((msg) => (
            <article key={msg.id} className="glass-panel rounded-2xl p-5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2" style={{ color: 'var(--mute)' }}>
                  <span style={{ color: 'var(--ink)' }}>
                    To {msg.toName || workspace.people[msg.to].name}
                  </span>
                  {msg.matterId && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular" style={{ color: 'var(--accent)' }}>
                        {workspace.matters.find((m) => m.id === msg.matterId)?.code || msg.matterId}
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>Delivered {msg.when}</span>
                </div>
                <StatusText
                  label={msg.acknowledged ? 'Acknowledged' : 'Not yet acknowledged'}
                />
              </div>
              <h3 className="font-serif-display text-xl">{msg.subject}</h3>
              <p className="text-sm leading-relaxed">{msg.body}</p>
            </article>
          ))
        )}
      </section>
    </div>
  );
}
