import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronRight, Home, LogOut, Menu, X } from 'lucide-react';
import { TABS_BY_ROLE } from '../data/seedWorkspace';
import { getNextDemoHint } from '../utils/logicEngine';
import { LookSwitcher } from './LookSwitcher';
import type {
  FamilyWorkspace,
  ResolvedTheme,
  RoleKey,
  TabId,
  ThemePreference,
} from '../types/familyos';

interface WorkspaceShellProps {
  workspace: FamilyWorkspace;
  availableFamilies: { id: string; name: string }[];
  currentUserRole: RoleKey;
  activeTab: TabId;
  themePreference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  showGuide: boolean;
  onChangeTheme: (preference: ThemePreference) => void;
  onSelectWorkspace: (id: string) => void;
  onSelectTab: (tab: TabId) => void;
  onDismissGuide: () => void;
  onSignOut: () => void;
  onBackHome: () => void;
  children: ReactNode;
}

export function WorkspaceShell({
  workspace,
  availableFamilies,
  currentUserRole,
  activeTab,
  themePreference,
  resolvedTheme,
  showGuide,
  onChangeTheme,
  onSelectWorkspace,
  onSelectTab,
  onDismissGuide,
  onSignOut,
  onBackHome,
  children,
}: WorkspaceShellProps) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const visibleTabs =
    !workspace.isDemo && workspace.derivedTabs && workspace.derivedTabs.length > 0
      ? workspace.derivedTabs
      : TABS_BY_ROLE[currentUserRole];

  const myMemberId = workspace.currentMember?.id;
  const unreadCount = workspace.inbox.filter((m) =>
    myMemberId ? m.toMemberId === myMemberId && !m.acknowledged : m.to === currentUserRole && !m.acknowledged
  ).length;

  const activeSeatName =
    workspace.currentMember?.displayName || workspace.people[currentUserRole].name;
  const activeSeatRole =
    workspace.currentMember?.roleLabel || workspace.people[currentUserRole].roleLabel;

  const demoHint = getNextDemoHint(workspace);

  const tabLabel = (tab: TabId) =>
    tab === 'Logic' ? 'Family Logic' : tab === 'Maps' ? 'MAPS' : tab;

  return (
    <div className="min-h-screen flex flex-col lg:flex-row">
      {/* Desktop Frosted Sidebar (260px) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 p-4">
        <div className="glass-panel rounded-3xl flex flex-col justify-between h-[calc(100vh-2rem)] sticky top-4 p-5">
          <div className="space-y-6 overflow-y-auto pr-1">
            <div>
              <button
                type="button"
                onClick={onBackHome}
                className="font-serif-display text-2xl tracking-wide text-left block cursor-pointer transition-opacity hover:opacity-80"
              >
                FAMILYOS
              </button>
              {workspace.isDemo && (
                <p className="text-[11px] mt-1 font-medium" style={{ color: 'var(--accent)' }}>
                  Demo — simulated
                </p>
              )}
              {availableFamilies.length > 1 && !workspace.isDemo ? (
                <select
                  aria-label="Active workspace"
                  value={workspace.id}
                  onChange={(e) => onSelectWorkspace(e.target.value)}
                  className="glass-input w-full rounded-xl px-2.5 py-1.5 text-xs mt-2"
                >
                  {availableFamilies.map((ws) => (
                    <option key={ws.id} value={ws.id}>
                      {ws.name}
                    </option>
                  ))}
                </select>
              ) : (
                <p className="text-xs mt-1 truncate" style={{ color: 'var(--mute)' }}>
                  {workspace.name}
                </p>
              )}
            </div>

            <nav aria-label="Workspace sections" className="space-y-1 relative">
              {visibleTabs.map((tab) => {
                const active = tab === activeTab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => onSelectTab(tab)}
                    aria-current={active ? 'page' : undefined}
                    className="relative w-full flex items-center justify-between px-3.5 py-2 rounded-xl text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    style={{
                      color: active ? 'var(--ink)' : 'var(--mute)',
                    }}
                  >
                    {active && (
                      <motion.span
                        layoutId="desktop-nav-pill"
                        transition={{ duration: 0.52, ease: [0.16, 1, 0.3, 1] }}
                        className="absolute inset-0 rounded-xl"
                        style={{
                          background: 'var(--glass-active)',
                          border: '1px solid var(--edge)',
                        }}
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10">{tabLabel(tab)}</span>
                    {tab === 'Inbox' && unreadCount > 0 && (
                      <span
                        className="relative z-10 font-mono-tabular text-xs"
                        style={{ color: 'var(--accent)' }}
                      >
                        {unreadCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Active Seat (read-only name & role only) & Session Controls */}
          <div className="pt-4 border-t space-y-3" style={{ borderColor: 'var(--edge)' }}>
            <div>
              <p
                className="text-[11px] uppercase tracking-wider mb-1"
                style={{ color: 'var(--mute)' }}
              >
                Active seat
              </p>
              <div className="space-y-0.5">
                <p className="text-xs font-medium truncate" style={{ color: 'var(--ink)' }}>
                  {activeSeatName}
                </p>
                <p className="text-[11px] truncate" style={{ color: 'var(--mute)' }}>
                  {activeSeatRole}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={onBackHome}
                className="glass-btn px-3 py-1.5 rounded-full text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Home className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Home</span>
              </button>
              <button
                type="button"
                onClick={onSignOut}
                className="glass-btn px-3 py-1.5 rounded-full text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{workspace.isDemo ? 'Exit demo' : 'Sign out'}</span>
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar (3-zone contract) */}
        <header className="px-4 sm:px-8 pt-4 pb-2">
          <div className="glass-panel rounded-2xl px-3 sm:px-6 py-2.5 sm:py-3 flex items-center justify-between gap-2 sm:gap-4 lg:gap-6">
            {/* Zone 1: Brand / Breadcrumb */}
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setMobileNavOpen((v) => !v)}
                aria-label="Toggle navigation"
                className="lg:hidden glass-btn p-2 rounded-full shrink-0 cursor-pointer"
              >
                {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              </button>
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="font-serif-display text-base whitespace-nowrap shrink-0 hidden sm:inline md:hidden">
                  FAMILYOS
                </span>
                <span className="hidden md:inline truncate max-w-[170px]" style={{ color: 'var(--mute)' }}>
                  {workspace.name}
                </span>
                <ChevronRight
                  className="w-3.5 h-3.5 hidden sm:inline shrink-0"
                  style={{ color: 'var(--mute)' }}
                  aria-hidden="true"
                />
                <span className="font-medium truncate">{tabLabel(activeTab)}</span>
                {workspace.isDemo && (
                  <span className="text-[11px] hidden sm:inline" style={{ color: 'var(--accent)' }}>
                    · Demo — simulated
                  </span>
                )}
              </div>
            </div>

            {/* Zone 2: Active Seat Context */}
            <div
              className="hidden md:flex items-center gap-2 text-xs whitespace-nowrap shrink-0"
              style={{ color: 'var(--mute)' }}
            >
              <span style={{ color: 'var(--ink)' }}>{activeSeatName}</span>
              <span aria-hidden="true">·</span>
              <span>{activeSeatRole}</span>
            </div>

            {/* Zone 3: Day / Auto / Night Switcher */}
            <div className="flex items-center gap-2 shrink-0">
              <LookSwitcher
                preference={themePreference}
                resolvedTheme={resolvedTheme}
                onChange={onChangeTheme}
              />
            </div>
          </div>

          {/* Mobile Navigation Drawer */}
          <AnimatePresence>
            {mobileNavOpen && (
              <motion.div
                initial={{ opacity: 0, y: -8, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.98 }}
                transition={{ duration: 0.48, ease: [0.16, 1, 0.3, 1] }}
                className="lg:hidden glass-panel rounded-2xl mt-2 p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2 pb-2 border-b text-xs" style={{ borderColor: 'var(--edge)' }}>
                  <span className="font-serif-display text-sm">FAMILYOS</span>
                  <span className="truncate" style={{ color: 'var(--mute)' }}>
                    {workspace.name}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {visibleTabs.map((tab) => {
                    const active = tab === activeTab;
                    return (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => {
                          onSelectTab(tab);
                          setMobileNavOpen(false);
                        }}
                        className={`px-3.5 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 cursor-pointer ${
                          active ? 'glass-btn-primary' : 'glass-btn'
                        }`}
                      >
                        {tabLabel(tab)}
                        {tab === 'Inbox' && unreadCount > 0 ? ` · ${unreadCount}` : ''}
                      </button>
                    );
                  })}
                </div>
                <div
                  className="pt-3 border-t flex flex-wrap items-center justify-between gap-2"
                  style={{ borderColor: 'var(--edge)' }}
                >
                  <div className="min-w-0 flex-1">
                    <p
                      className="text-[10px] uppercase tracking-wider"
                      style={{ color: 'var(--mute)' }}
                    >
                      Active seat
                    </p>
                    <p className="text-xs font-medium truncate" style={{ color: 'var(--ink)' }}>
                      {activeSeatName} ·{' '}
                      <span className="font-normal" style={{ color: 'var(--mute)' }}>
                        {activeSeatRole}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="glass-btn px-3 py-1.5 rounded-full text-xs cursor-pointer"
                  >
                    {workspace.isDemo ? 'Exit demo' : 'Sign out'}
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </header>

        {/* Scrollable Workspace Viewport */}
        <main className="flex-1 px-4 sm:px-8 py-6 pb-28 max-w-5xl w-full mx-auto overflow-x-hidden">
          {children}
        </main>

        {/* Dismissible Guided Walkthrough Pill */}
        <AnimatePresence>
          {showGuide && (
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 16 }}
              transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
              className="fixed bottom-4 left-1/2 lg:left-[calc(50%+8rem)] -translate-x-1/2 z-30 w-[min(600px,calc(100%-2rem))]"
            >
              <div
                className="glass-veil border rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3 shadow-2xl"
                style={{ borderColor: 'var(--edge-strong)' }}
              >
                <p className="text-xs leading-snug">
                  <strong className="font-medium mr-1.5" style={{ color: 'var(--accent)' }}>
                    {workspace.isDemo ? 'Demo — simulated:' : 'Status:'}
                  </strong>
                  <span>{demoHint}</span>
                </p>
                <button
                  type="button"
                  onClick={onDismissGuide}
                  aria-label="Dismiss guide"
                  className="p-1 rounded-full hover:opacity-100 opacity-75 shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
