import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Check, EyeOff, Layers, Lock, ShieldCheck, Users } from 'lucide-react';
import { GuillocheSeal } from './GuillocheSeal';
import { LookSwitcher } from './LookSwitcher';
import { AnimatedWords } from './AnimatedWords';
import type {
  ResolvedTheme,
  RoleKey,
  ThemePreference,
} from '../types/familyos';
import type { ServerMeResponse } from '../utils/apiClient';

interface LandingCoverProps {
  themePreference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  onChangeTheme: (preference: ThemePreference) => void;
  authUser: { email: string; displayName: string; emailVerified: boolean } | null;
  serverFamilies: ServerMeResponse['families'];
  onTryDemo: () => void;
  onOpenRealWorkspace: (familyId: string) => void;
  onStartSignIn: () => void;
  onStartCreate: () => void;
}

const PREVIEW_ROLES: {
  id: RoleKey;
  name: string;
  role: string;
  sees: string[];
  hidden: string[];
  why: string;
}[] = [
  {
    id: 'p',
    name: 'Edmund Halloran',
    role: 'Principal',
    sees: [
      'Command summary & overdue alerts',
      'All matters & next actions',
      'Decisions above $250,000 for final sign-off',
      'Operational brief & immutable ledger',
    ],
    hidden: [
      'Cannot unilaterally edit or erase ledger history',
      'Does not execute external lawyer or accountant tasks',
    ],
    why: 'The head of the family needs total clarity and final authority on major capital—without getting buried in day-to-day administrative execution.',
  },
  {
    id: 'm',
    name: 'Sofia Marchetti',
    role: 'Office Manager',
    sees: [
      'All matters, tasks, blockers & obligations',
      'People directory & circle boundaries',
      'Operational brief & closure verification',
    ],
    hidden: [
      'Cannot approve decisions above the Principal threshold',
      'Cannot close a matter if she executed the underlying work',
    ],
    why: 'Staff can prepare decision packages, chase external advisers, and verify completion—while financial and legal authorisation stays strictly with the family.',
  },
  {
    id: 'a',
    name: 'Daniel Reyes',
    role: 'External Lawyer',
    sees: [
      'Only assigned tasks on M-0142 (18 Quay Street)',
      'Messages directly tied to M-0142',
    ],
    hidden: [
      'Other family properties (Marlow Estate)',
      'Trust deed amendments (M-0146) & family council',
      'Holdings tax obligations & full family ledger',
    ],
    why: 'Outside counsel only sees the specific matter they are retained on, automatically preventing sensitive cross-entity leaks across generations.',
  },
  {
    id: 'f',
    name: 'Clara Halloran',
    role: 'Family Member',
    sees: [
      'Family Council attendance (12 Dec)',
      'Shared Family Charter draft & direct messages',
    ],
    hidden: [
      'Commercial real estate acquisitions ($2.0M)',
      'Staff operations, corporate tax filings & bank tasks',
    ],
    why: 'In larger multi-generational families, membership in the family never automatically grants administrative access to sensitive holdings or staff operations.',
  },
];

const GOVERNANCE_STAGES = [
  {
    step: '01',
    title: 'Prepare',
    owner: 'Office Manager',
    rule: 'Opens the matter, names one accountable owner, and assigns due diligence.',
  },
  {
    step: '02',
    title: 'Review',
    owner: 'External Advisers',
    rule: 'Lawyers and accountants upload evidence to scoped tasks without seeing other entities.',
  },
  {
    step: '03',
    title: 'Authorize',
    owner: 'Principal',
    rule: 'Decisions above house thresholds require formal approval, rejection, or deferral.',
  },
  {
    step: '04',
    title: 'Execute',
    owner: 'Advisers & Bank',
    rule: 'Execution tasks unlock only after formal authorisation is recorded on the ledger.',
  },
  {
    step: '05',
    title: 'Verify',
    owner: 'Independent Verifier',
    rule: 'A different person confirms every closure check and archives the matter permanently.',
  },
];

export function LandingCover({
  themePreference,
  resolvedTheme,
  onChangeTheme,
  authUser,
  serverFamilies,
  onTryDemo,
  onOpenRealWorkspace,
  onStartSignIn,
  onStartCreate,
}: LandingCoverProps) {
  const [previewRole, setPreviewRole] = useState<RoleKey>('p');
  const activePreview =
    PREVIEW_ROLES.find((r) => r.id === previewRole) || PREVIEW_ROLES[0];

  return (
    <div className="min-h-screen flex flex-col">
      {/* Minimal 3-zone top bar */}
      <header className="w-full max-w-6xl mx-auto px-4 sm:px-6 pt-5 sm:pt-6 pb-2 flex items-center justify-between gap-3 sm:gap-8">
        <span
          className="font-serif-display text-xl tracking-wide whitespace-nowrap shrink-0"
          style={{ color: 'var(--ink)' }}
        >
          FAMILYOS
        </span>
        <nav className="hidden md:flex items-center gap-7 text-sm" style={{ color: 'var(--mute)' }}>
          <a href="#logic-architecture" className="hover:opacity-100 opacity-85 transition-opacity whitespace-nowrap shrink-0">
            How the logic works
          </a>
          <a href="#five-stages" className="hover:opacity-100 opacity-85 transition-opacity whitespace-nowrap shrink-0">
            Accountability chain
          </a>
          <a href="#workspaces" className="hover:opacity-100 opacity-85 transition-opacity whitespace-nowrap shrink-0">
            Workspaces
          </a>
        </nav>
        <div className="flex items-center gap-2 sm:gap-4 shrink-0">
          {authUser ? (
            <span className="hidden sm:inline text-xs" style={{ color: 'var(--mute)' }}>
              {authUser.email}
            </span>
          ) : (
            <button
              type="button"
              onClick={onStartSignIn}
              className="glass-btn px-3.5 py-1.5 rounded-full text-xs cursor-pointer whitespace-nowrap"
            >
              Sign in
            </button>
          )}
          <LookSwitcher
            preference={themePreference}
            resolvedTheme={resolvedTheme}
            onChange={onChangeTheme}
          />
        </div>
      </header>

      {/* Hero Section */}
      <section className="max-w-6xl w-full mx-auto px-6 py-12 lg:py-20 grid lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-7 flex flex-col items-start">
          <p className="text-xs tracking-widest uppercase mb-4" style={{ color: 'var(--accent)' }}>
            Private Governance &amp; Operations
          </p>
          <AnimatedWords
            as="h1"
            segments={[
              { text: 'The operating system for' },
              { text: 'family offices.', italic: true },
            ]}
            className="font-serif-display text-4xl sm:text-5xl lg:text-6xl mb-5"
            stagger={0.14}
          />
          <p className="text-base sm:text-lg max-w-xl mb-8 leading-relaxed" style={{ color: 'var(--mute)' }}>
            When a family grows across generations, entities, and outside advisers, informal chats break down.
            FAMILYOS keeps every matter owned, every decision on the record, and every person strictly inside their lane.
          </p>

          <div className="flex flex-wrap items-center gap-3.5 mb-8">
            {serverFamilies.length > 0 ? (
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => onOpenRealWorkspace(serverFamilies[0].id)}
                className="glass-btn-primary px-6 py-3 rounded-full text-sm inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Open {serverFamilies[0].name}</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </motion.button>
            ) : (
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={onStartSignIn}
                className="glass-btn-primary px-6 py-3 rounded-full text-sm inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Sign in</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </motion.button>
            )}
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={onStartCreate}
              className="glass-btn px-6 py-3 rounded-full text-sm whitespace-nowrap shrink-0 cursor-pointer"
            >
              Create Family Workspace
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={onTryDemo}
              className="glass-btn px-5 py-3 rounded-full text-sm whitespace-nowrap shrink-0 cursor-pointer"
            >
              Try the demo
            </motion.button>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs" style={{ color: 'var(--mute)' }}>
            <span>Server-enforced circle privacy</span>
            <span aria-hidden="true">·</span>
            <span>Threshold-enforced approvals</span>
            <span aria-hidden="true">·</span>
            <span>Hash-chained append-only ledger</span>
          </div>
        </div>

        <div className="lg:col-span-5 flex justify-center">
          <div className="glass-panel rounded-3xl p-8 sm:p-10 w-full max-w-md flex flex-col items-center text-center">
            <GuillocheSeal className="w-48 h-48 sm:w-56 sm:h-56 mb-4" />
            <p className="font-serif-display text-xl mb-1" style={{ color: 'var(--ink)' }}>
              Built for multi-generational clarity
            </p>
            <p className="text-sm" style={{ color: 'var(--mute)' }}>
              Explore the read-only Halloran demo across 5 sample roles, or create a PostgreSQL-backed family workspace with invitation links and client-sealed files.
            </p>
          </div>
        </div>
      </section>

      {/* Interactive Logic Explainer for Bigger Families */}
      <section id="logic-architecture" className="max-w-6xl w-full mx-auto px-6 py-12">
        <div className="mb-8 max-w-2xl">
          <AnimatedWords
            as="h2"
            text="Why family membership is never the same as access"
            className="font-serif-display text-3xl sm:text-4xl mb-3"
            stagger={0.11}
          />
          <p className="text-base" style={{ color: 'var(--mute)' }}>
            Click any role below to see how one shared workspace isolates sensitive holdings, legal reviews, and family governance automatically.
          </p>
        </div>

        <div className="glass-panel rounded-3xl p-6 sm:p-8">
          <div className="flex flex-wrap gap-2 pb-6 border-b" style={{ borderColor: 'var(--edge)' }}>
            {PREVIEW_ROLES.map((item) => {
              const active = item.id === previewRole;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPreviewRole(item.id)}
                  className="relative px-4 py-2 rounded-full text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  style={{
                    color: active ? 'var(--accent-ink)' : 'var(--ink)',
                  }}
                >
                  {active && (
                    <motion.span
                      layoutId="landing-role-pill"
                      transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
                      className="absolute inset-0 rounded-full"
                      style={{
                        background:
                          'linear-gradient(180deg, rgba(255, 255, 255, 0.32) 0%, rgba(255, 255, 255, 0) 58%), var(--accent)',
                      }}
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10 font-medium">
                    {item.name} · {item.role}
                  </span>
                </button>
              );
            })}
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={activePreview.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.52, ease: [0.16, 1, 0.3, 1] }}
              className="grid md:grid-cols-12 gap-8 pt-6 items-start"
            >
              <div className="md:col-span-4">
                <p className="text-xs uppercase tracking-wider mb-2" style={{ color: 'var(--accent)' }}>
                  Logic Behind This Seat
                </p>
                <h3 className="font-serif-display text-2xl mb-3">{activePreview.name}</h3>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--mute)' }}>
                  {activePreview.why}
                </p>
              </div>

              <div className="md:col-span-4">
                <p className="text-xs uppercase tracking-wider mb-3 flex items-center gap-1.5" style={{ color: 'var(--ok)' }}>
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  <span>Visible &amp; Permitted</span>
                </p>
                <ul className="space-y-2.5 text-sm">
                  {activePreview.sees.map((line) => (
                    <li key={line} className="flex items-start gap-2.5">
                      <Check className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--ok)' }} aria-hidden="true" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="md:col-span-4">
                <p className="text-xs uppercase tracking-wider mb-3 flex items-center gap-1.5" style={{ color: 'var(--bad)' }}>
                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                  <span>Restricted &amp; Hidden</span>
                </p>
                <ul className="space-y-2.5 text-sm" style={{ color: 'var(--mute)' }}>
                  {activePreview.hidden.map((line) => (
                    <li key={line} className="flex items-start gap-2.5">
                      <Lock className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--bad)' }} aria-hidden="true" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
      </section>

      {/* 5-Stage Governance Chain */}
      <section id="five-stages" className="max-w-6xl w-full mx-auto px-6 py-12">
        <div className="mb-8 max-w-2xl">
          <AnimatedWords
            text="Separation of duties across 5 stages"
            as="h2"
            className="font-serif-display text-3xl sm:text-4xl mb-3"
          />
          <p className="text-base" style={{ color: 'var(--mute)' }}>
            In larger family offices, errors happen when one person prepares, approves, and pays. FAMILYOS enforces structural separation on every transaction.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {GOVERNANCE_STAGES.map((stage) => (
            <div key={stage.step} className="glass-panel rounded-2xl p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="font-mono-tabular text-xs" style={{ color: 'var(--accent)' }}>
                    {stage.step}
                  </span>
                  <span className="text-xs" style={{ color: 'var(--mute)' }}>
                    {stage.owner}
                  </span>
                </div>
                <h3 className="font-serif-display text-xl mb-2">{stage.title}</h3>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--mute)' }}>
                  {stage.rule}
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Active Workspaces */}
      <section id="workspaces" className="max-w-6xl w-full mx-auto px-6 py-12 pb-20">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
          <div>
            <AnimatedWords text="Your workspaces" as="h2" className="font-serif-display text-3xl mb-1" />
            <p className="text-sm" style={{ color: 'var(--mute)' }}>
              Open one of your private database workspaces, create a new family office, or explore the isolated read-only demo.
            </p>
          </div>
          <button
            type="button"
            onClick={onStartCreate}
            className="glass-btn px-5 py-2.5 rounded-full text-sm whitespace-nowrap shrink-0 cursor-pointer"
          >
            + New Family Office
          </button>
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          {serverFamilies.map((fam) => (
            <div key={fam.id} className="glass-panel rounded-2xl p-6 flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-center justify-between gap-3 mb-2">
                  <span className="text-xs" style={{ color: 'var(--accent)' }}>
                    {fam.structure} · {fam.region}
                  </span>
                  <span className="text-xs font-mono-tabular" style={{ color: 'var(--mute)' }}>
                    Threshold: {fam.principalThreshold}
                  </span>
                </div>
                <h3 className="font-serif-display text-2xl mb-1">{fam.name}</h3>
                <p className="text-sm" style={{ color: 'var(--mute)' }}>
                  {fam.twoPersonApproval ? 'Two-person approval enforced' : 'Single-person approval'} · Row-level security active
                </p>
              </div>

              <div className="flex items-center justify-between pt-4 border-t" style={{ borderColor: 'var(--edge)' }}>
                <span className="text-xs inline-flex items-center gap-1.5" style={{ color: 'var(--mute)' }}>
                  <Users className="w-3.5 h-3.5" />
                  Live PostgreSQL workspace
                </span>
                <button
                  type="button"
                  onClick={() => onOpenRealWorkspace(fam.id)}
                  className="glass-btn-primary px-5 py-2 rounded-full text-xs whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Open workspace
                </button>
              </div>
            </div>
          ))}

          {/* Read-only Halloran demo card */}
          <div className="glass-panel rounded-2xl p-6 flex flex-col justify-between gap-5">
            <div>
              <div className="flex items-center justify-between gap-3 mb-2">
                <span className="text-xs" style={{ color: 'var(--accent)' }}>
                  Demo — simulated · United Kingdom &amp; Ireland
                </span>
                <span className="text-xs font-mono-tabular" style={{ color: 'var(--mute)' }}>
                  Threshold: $250,000
                </span>
              </div>
              <h3 className="font-serif-display text-2xl mb-1">Halloran Family Office</h3>
              <p className="text-sm" style={{ color: 'var(--mute)' }}>
                4 seeded matters · 4 obligations · Guided role-isolation sandbox
              </p>
            </div>

            <div className="flex items-center justify-between pt-4 border-t" style={{ borderColor: 'var(--edge)' }}>
              <span className="text-xs inline-flex items-center gap-1.5" style={{ color: 'var(--mute)' }}>
                <Layers className="w-3.5 h-3.5" />
                Read-only sample · never touches real data
              </span>
              <button
                type="button"
                onClick={onTryDemo}
                className="glass-btn px-5 py-2 rounded-full text-xs whitespace-nowrap shrink-0 cursor-pointer"
              >
                Try the demo
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
