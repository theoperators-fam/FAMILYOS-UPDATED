import { AlertTriangle, CheckCircle2, Clock, Lock, PauseCircle } from 'lucide-react';

export function getStatusTone(status: string): 'ok' | 'bad' | 'accent' | 'mute' {
  if (/Complete|Closed|Approved|Fulfilled|Acknowledged|Confirmed/i.test(status)) return 'ok';
  if (/Hold|Overdue|Blocked|Reject/i.test(status)) return 'bad';
  if (/Decision|Waiting|Pending|Awaiting/i.test(status)) return 'accent';
  return 'mute';
}

export function StatusText({ label }: { label: string }) {
  const tone = getStatusTone(label);
  const color =
    tone === 'ok'
      ? 'var(--ok)'
      : tone === 'bad'
      ? 'var(--bad)'
      : tone === 'accent'
      ? 'var(--accent)'
      : 'var(--mute)';

  const Icon =
    tone === 'ok'
      ? CheckCircle2
      : tone === 'bad'
      ? AlertTriangle
      : tone === 'accent'
      ? Clock
      : /Waived/i.test(label)
      ? Lock
      : PauseCircle;

  return (
    <span
      className="inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0"
      style={{ color }}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
