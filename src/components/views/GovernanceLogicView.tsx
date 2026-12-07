import { useState } from 'react';
import { requiresPrincipal } from '../../utils/logicEngine';
import { AnimatedWords } from '../AnimatedWords';
import type { FamilyWorkspace, HouseRules, RoleKey } from '../../types/familyos';

interface GovernanceLogicViewProps {
  workspace: FamilyWorkspace;
  currentUserRole: RoleKey;
  onUpdateRules: (rules: Partial<HouseRules>) => void;
  onSwitchRole: (role: RoleKey) => void;
}

const ACCESS_DOMAINS: {
  domain: string;
  p: string;
  m: string;
  a: string;
  n: string;
  f: string;
}[] = [
  {
    domain: 'Command & KPIs',
    p: 'Full view',
    m: 'Full view',
    a: 'Hidden',
    n: 'Hidden',
    f: 'Hidden',
  },
  {
    domain: 'Matters & Assets',
    p: 'All matters',
    m: 'All matters',
    a: 'Assigned matters only',
    n: 'Assigned matters only',
    f: 'Hidden',
  },
  {
    domain: 'Authorisations & Decisions',
    p: 'Approves & rejects',
    m: 'Below threshold only',
    a: 'Hidden',
    n: 'Hidden',
    f: 'Hidden',
  },
  {
    domain: 'Obligations & Tax Filings',
    p: 'Summary alerts',
    m: 'Full management',
    a: 'Hidden',
    n: 'Hidden',
    f: 'Hidden',
  },
  {
    domain: 'Family Council & Charter',
    p: 'Full governance',
    m: 'Coordinates',
    a: 'Hidden',
    n: 'Hidden',
    f: 'Shared items only',
  },
  {
    domain: 'Immutable Ledger',
    p: 'Read-only audit',
    m: 'Read-only audit',
    a: 'Hidden',
    n: 'Hidden',
    f: 'Hidden',
  },
];

const BIG_FAMILY_PROBLEMS = [
  {
    problem: 'WhatsApp & email sprawl across 15+ relatives and advisers',
    mechanism: 'Matter-bound Inbox & participant lists',
    outcome: 'You cannot even message an adviser about a matter unless they are cleared on its participant list.',
  },
  {
    problem: 'One person prepares, approves, and wires funds',
    mechanism: '5-stage separation (Prepare → Review → Authorize → Execute → Verify)',
    outcome: 'Verifier cannot be the same person who executed or submitted the package.',
  },
  {
    problem: 'Relatives assume family name equals operational access',
    mechanism: 'Separate Family Directory vs. Permission Circles',
    outcome: 'Family members vote on charters and council dates without seeing private entity filings.',
  },
  {
    problem: 'AI assistants hallucinate or take unauthorized actions',
    mechanism: 'Scoped Record Q&A + Human Authority Lock',
    outcome: 'Queries read only AI-readable documents visible to the caller and refuse requests to approve, sign, or transfer.',
  },
];

export function GovernanceLogicView({
  workspace,
  currentUserRole,
  onUpdateRules,
  onSwitchRole,
}: GovernanceLogicViewProps) {
  const [testAmount, setTestAmount] = useState<number>(320000);
  const needsPrincipal = requiresPrincipal(testAmount, workspace.rules.principalThreshold);
  const canEditRules = workspace.isDemo
    ? currentUserRole === 'p' || currentUserRole === 'm'
    : !!(
        workspace.isPrincipal ||
        workspace.scopes?.Logic === 'edit' ||
        workspace.scopes?.Logic === 'approve'
      );

  const circles = workspace.circles || [];

  return (
    <div className="space-y-8">
      <div>
        <AnimatedWords
          text="Family office logic & house rules"
          as="h1"
          className="font-serif-display text-3xl sm:text-4xl mb-1.5"
        />
        <p className="text-sm sm:text-base max-w-2xl" style={{ color: 'var(--mute)' }}>
          Bigger families fail when authority, privacy, and accountability are left informal. Configure how {workspace.name} enforces separation of duties below.
        </p>
      </div>

      {/* Live Threshold & Rule Simulator */}
      <section className="glass-panel rounded-3xl p-6 space-y-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b" style={{ borderColor: 'var(--edge)' }}>
          <div>
            <h2 className="font-serif-display text-2xl">Authority threshold rules</h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--mute)' }}>
              Adjust house rules and test a transaction value to see who the server authorises to sign off.
            </p>
          </div>
          <span className="text-xs font-mono-tabular" style={{ color: 'var(--accent)' }}>
            Active rule: {workspace.rules.principalThreshold}
          </span>
        </div>

        <div className="grid md:grid-cols-12 gap-6 items-start">
          <div className="md:col-span-6 space-y-4">
            <div>
              <label htmlFor="sim-threshold" className="block text-xs mb-1.5" style={{ color: 'var(--mute)' }}>
                Principal sign-off threshold
              </label>
              <select
                id="sim-threshold"
                disabled={!canEditRules}
                value={workspace.rules.principalThreshold}
                onChange={(e) =>
                  onUpdateRules({
                    principalThreshold: e.target.value as HouseRules['principalThreshold'],
                  })
                }
                className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
              >
                <option value="$50,000">$50,000</option>
                <option value="$250,000">$250,000</option>
                <option value="$1,000,000">$1,000,000</option>
                <option value="Every decision">Every decision</option>
              </select>
            </div>

            <div>
              <label htmlFor="sim-amount" className="block text-xs mb-1.5" style={{ color: 'var(--mute)' }}>
                Test transaction amount (USD):{' '}
                <span className="font-mono-tabular" style={{ color: 'var(--ink)' }}>
                  ${testAmount.toLocaleString()}
                </span>
              </label>
              <input
                id="sim-amount"
                type="range"
                min={10000}
                max={2500000}
                step={10000}
                value={testAmount}
                onChange={(e) => setTestAmount(Number(e.target.value))}
                className="w-full accent-[var(--accent)] cursor-pointer"
              />
              <div className="flex justify-between text-[11px] font-mono-tabular mt-1" style={{ color: 'var(--mute)' }}>
                <span>$10,000</span>
                <span>$250,000</span>
                <span>$1,000,000</span>
                <span>$2,500,000</span>
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-sm cursor-pointer pt-1">
              <input
                type="checkbox"
                disabled={!canEditRules}
                checked={workspace.rules.twoPersonApproval}
                onChange={(e) => onUpdateRules({ twoPersonApproval: e.target.checked })}
                className="w-4 h-4 accent-[var(--accent)]"
              />
              <span>Require two-person agreement on decisions &amp; closure</span>
            </label>
          </div>

          <div className="md:col-span-6 glass-surface rounded-2xl p-5 space-y-3">
            <p className="text-xs uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
              Resulting Governance Path
            </p>
            <h3 className="font-serif-display text-2xl">
              {needsPrincipal
                ? `Principal circle required (${workspace.people.p.name})`
                : `Below Principal threshold (${workspace.people.m.name})`}
            </h3>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--mute)' }}>
              {needsPrincipal
                ? `At $${testAmount.toLocaleString()}, this exceeds the ${workspace.rules.principalThreshold} limit. Only a Principal circle member can approve.`
                : `At $${testAmount.toLocaleString()}, this sits below ${workspace.rules.principalThreshold}. Authorised staff circles may approve within their scope.`}
            </p>
            <p className="text-xs pt-2 border-t" style={{ borderColor: 'var(--edge)', color: 'var(--mute)' }}>
              {workspace.rules.twoPersonApproval
                ? 'Two-person rule ON: Decisions require two distinct approvers (never the requester or preparer).'
                : 'Two-person rule OFF: Single non-requester approval allowed below threshold.'}
            </p>
          </div>
        </div>
      </section>

      {/* Circle Scopes / Demo Matrix */}
      <section className="glass-panel rounded-3xl p-6 overflow-x-auto">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b mb-4" style={{ borderColor: 'var(--edge)' }}>
          <div>
            <h2 className="font-serif-display text-2xl">
              {!workspace.isDemo && circles.length > 0
                ? 'Circle permission scopes'
                : 'Visibility & access matrix'}
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--mute)' }}>
              {workspace.isDemo
                ? 'Demo — simulated: Click any column header to preview the Halloran workspace from that restricted seat.'
                : 'Navigation tabs and server-side API / RLS checks are derived directly from these circle scopes.'}
            </p>
          </div>
        </div>

        {!workspace.isDemo && circles.length > 0 ? (
          <table className="w-full text-left border-collapse min-w-[680px]">
            <thead>
              <tr className="border-b text-xs" style={{ borderColor: 'var(--edge)', color: 'var(--mute)' }}>
                <th className="py-3 pr-4 font-medium">Section</th>
                {circles.map((cir) => (
                  <th key={cir.id} className="py-3 px-3 font-medium">
                    <span style={{ color: 'var(--ink)' }}>{cir.name}</span>
                    {cir.isPrincipal && (
                      <span className="block text-[11px] font-normal" style={{ color: 'var(--accent)' }}>
                        Principal authority
                      </span>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y text-xs" style={{ borderColor: 'var(--edge)' }}>
              {(
                [
                  'Command',
                  'Matters',
                  'Decisions',
                  'Obligations',
                  'Documents',
                  'People',
                  'Inbox',
                  'Ask',
                  'Ledger',
                  'Family',
                  'Logic',
                ] as const
              ).map((sec) => (
                <tr key={sec}>
                  <td className="py-3 pr-4 font-medium text-sm">{sec}</td>
                  {circles.map((cir) => {
                    const level = cir.scopes[sec] || 'none';
                    return (
                      <td
                        key={`${cir.id}-${sec}`}
                        className="py-3 px-3 font-mono-tabular"
                        style={{
                          color: level === 'none' ? 'var(--mute)' : 'var(--ink)',
                          opacity: level === 'none' ? 0.55 : 1,
                        }}
                      >
                        {level}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-left border-collapse min-w-[680px]">
            <thead>
              <tr className="border-b text-xs" style={{ borderColor: 'var(--edge)', color: 'var(--mute)' }}>
                <th className="py-3 pr-4 font-medium">Workspace Area</th>
                {(['p', 'm', 'a', 'n', 'f'] as const).map((r) => (
                  <th key={r} className="py-3 px-3 font-medium">
                    <button
                      type="button"
                      onClick={() => onSwitchRole(r)}
                      className="text-left hover:underline cursor-pointer"
                      style={{ color: r === currentUserRole ? 'var(--accent)' : 'var(--ink)' }}
                    >
                      {workspace.people[r].name.split(' ')[0]}
                      <span className="block text-[11px] font-normal" style={{ color: 'var(--mute)' }}>
                        {workspace.people[r].roleLabel.split(',')[0]}
                      </span>
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y text-xs" style={{ borderColor: 'var(--edge)' }}>
              {ACCESS_DOMAINS.map((row) => (
                <tr key={row.domain}>
                  <td className="py-3.5 pr-4 font-medium text-sm">{row.domain}</td>
                  {(['p', 'm', 'a', 'n', 'f'] as const).map((r) => {
                    const val = row[r];
                    const isHidden = val === 'Hidden';
                    return (
                      <td
                        key={r}
                        className="py-3.5 px-3"
                        style={{ color: isHidden ? 'var(--mute)' : 'var(--ink)', opacity: isHidden ? 0.55 : 1 }}
                      >
                        {val}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* Mechanism-to-Outcome Chain */}
      <section className="glass-panel rounded-3xl p-6">
        <h2 className="font-serif-display text-2xl mb-4">
          How FAMILYOS solves multi-generational complexity
        </h2>
        <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
          {BIG_FAMILY_PROBLEMS.map((item) => (
            <div key={item.problem} className="py-4 grid md:grid-cols-3 gap-4 text-sm">
              <div>
                <p className="text-xs uppercase tracking-wider mb-1" style={{ color: 'var(--bad)' }}>
                  Family Pain Point
                </p>
                <p>{item.problem}</p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-wider mb-1" style={{ color: 'var(--accent)' }}>
                  Enforced Mechanism
                </p>
                <p>{item.mechanism}</p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-wider mb-1" style={{ color: 'var(--ok)' }}>
                  Practical Outcome
                </p>
                <p style={{ color: 'var(--mute)' }}>{item.outcome}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
