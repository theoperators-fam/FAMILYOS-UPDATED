import { useState } from 'react';
import { CheckCircle2, Search, ShieldAlert } from 'lucide-react';
import { AnimatedWords } from '../AnimatedWords';
import type { FamilyWorkspace } from '../../types/familyos';

interface LedgerViewProps {
  workspace: FamilyWorkspace;
}

export function LedgerView({ workspace }: LedgerViewProps) {
  const [search, setSearch] = useState('');

  const filtered = workspace.ledger.filter((entry) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      entry.action.toLowerCase().includes(q) ||
      entry.actor.toLowerCase().includes(q) ||
      entry.ref.toLowerCase().includes(q) ||
      entry.detail.toLowerCase().includes(q)
    );
  });

  const chain = workspace.chainVerification;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <AnimatedWords text="Ledger" as="h1" className="font-serif-display text-3xl sm:text-4xl mb-1.5" />
          {workspace.isDemo ? (
            <p className="text-sm sm:text-base" style={{ color: 'var(--mute)' }}>
              Demo — simulated governance log. Switch to a live workspace for the PostgreSQL trigger-protected, hash-chained append-only ledger.
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-3 text-sm" style={{ color: 'var(--mute)' }}>
              <span>Append-only governance log enforced by PostgreSQL triggers.</span>
              {chain && (
                <span
                  className="inline-flex items-center gap-1.5 font-mono-tabular text-xs font-medium"
                  style={{ color: chain.verified ? 'var(--ok)' : 'var(--bad)' }}
                >
                  {chain.verified ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Chain verified ({chain.count} entries)</span>
                    </>
                  ) : (
                    <>
                      <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Chain mismatch at #{chain.brokenAtSeq}</span>
                    </>
                  )}
                </span>
              )}
            </div>
          )}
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
            placeholder="Filter ledger..."
            aria-label="Filter ledger"
            className="glass-input w-full rounded-full pl-9 pr-4 py-1.5 text-xs"
          />
        </div>
      </div>

      <section className="glass-panel rounded-3xl px-6 py-2">
        {filtered.length === 0 ? (
          <p className="py-8 text-sm text-center" style={{ color: 'var(--mute)' }}>
            No ledger entries match your filter.
          </p>
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
            {filtered.map((entry) => (
              <div
                key={entry.id}
                className="py-4 flex flex-wrap items-baseline justify-between gap-4"
              >
                <div>
                  <p className="text-sm font-medium">
                    <span>{entry.action}</span>
                    <span className="mx-2" style={{ color: 'var(--mute)' }} aria-hidden="true">·</span>
                    <span className="font-mono-tabular text-xs" style={{ color: 'var(--accent)' }}>
                      {entry.ref}
                    </span>
                  </p>
                  <p className="text-xs mt-1" style={{ color: 'var(--mute)' }}>
                    {entry.detail}
                  </p>
                  {entry.hash && (
                    <p className="text-[11px] font-mono-tabular mt-1" style={{ color: 'var(--mute)', opacity: 0.75 }}>
                      #{entry.seq} · hash {entry.hash.slice(0, 12)}… · prev {entry.prevHash?.slice(0, 8)}… · device {entry.deviceId?.slice(0, 8)}
                    </p>
                  )}
                </div>
                <span className="text-xs font-mono-tabular whitespace-nowrap" style={{ color: 'var(--mute)' }}>
                  {entry.actor} · {entry.time}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
