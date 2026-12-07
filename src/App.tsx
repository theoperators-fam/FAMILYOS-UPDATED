import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { onAuthStateChanged, signOut as firebaseSignOut } from 'firebase/auth';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { AlertCircle, KeyRound, X } from 'lucide-react';
import {
  createHalloranWorkspace,
  getWorkspaceAssets,
  resolveTheme,
  TABS_BY_ROLE,
} from './data/seedWorkspace';
import { auth, getDeviceLabel } from './lib/firebase';
import {
  actOnDecisionApi,
  acknowledgeMessageApi,
  acknowledgeObligationApi,
  addObligationApi,
  addTaskApi,
  askServerRecordApi,
  assignMatterOwnerApi,
  createAssetApi,
  createInvitationApi,
  createMatterApi,
  fetchMe,
  fetchWorkspace,
  fulfilObligationApi,
  hydrateWorkspaceFromServer,
  registerDeviceSession,
  reopenMatterApi,
  respondGovernanceApi,
  sendMessageApi,
  submitDecisionPackageApi,
  updateCirclePolicyApi,
  updateDocumentPolicyApi,
  updateHouseRulesApi,
  updateTaskApi,
  uploadDocumentApi,
  verifyCloseMatterApi,
  type ServerMeResponse,
} from './utils/apiClient';
import { AmbientBackdrop } from './components/AmbientBackdrop';
import { LandingCover } from './components/LandingCover';
import { SignInModal } from './components/SignInModal';
import { CreateFamilyWizard } from './components/CreateFamilyWizard';
import { WorkspaceShell } from './components/WorkspaceShell';
import { CommandView } from './components/views/CommandView';
import { MattersView } from './components/views/MattersView';
import { MapsView } from './components/views/MapsView';
import { MapsLandingIntro } from './components/views/MapsLandingIntro';
import { DecisionsView } from './components/views/DecisionsView';
import { ObligationsView } from './components/views/ObligationsView';
import { DocumentsView } from './components/views/DocumentsView';
import { PeopleView } from './components/views/PeopleView';
import { BriefView } from './components/views/BriefView';
import { AskView } from './components/views/AskView';
import { InboxView } from './components/views/InboxView';
import { LedgerView } from './components/views/LedgerView';
import { AssignmentsView } from './components/views/AssignmentsView';
import { FamilyGovernanceView } from './components/views/FamilyGovernanceView';
import { GovernanceLogicView } from './components/views/GovernanceLogicView';
import { SettingsView } from './components/views/SettingsView';
import type {
  FamilyAssetLocation,
  FamilyWorkspace,
  HouseRules,
  LedgerEntry,
  ResolvedTheme,
  RoleKey,
  TabId,
  ThemePreference,
} from './types/familyos';

const STORAGE_THEME_KEY = 'familyos.theme.v1';

type ScreenMode = 'cover' | 'signin' | 'workspace';

function nowDemoTime(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function makeDemoLedgerEntry(
  actor: string,
  action: string,
  ref: string,
  detail: string
): LedgerEntry {
  return {
    id: `L-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    time: nowDemoTime(),
    actor,
    action,
    ref,
    detail,
  };
}

function initialInviteToken(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('token');
    return token && token.trim().length > 0 ? token.trim() : null;
  } catch {
    return null;
  }
}

export default function App() {
  const [themePreference, setThemePreference] = useState<ThemePreference>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_THEME_KEY) as ThemePreference | null;
      if (saved && ['auto', 'day', 'night'].includes(saved)) return saved;
    } catch {
      // ignore storage errors
    }
    return 'auto';
  });

  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() =>
    resolveTheme(themePreference)
  );

  const [inviteToken, setInviteToken] = useState<string | null>(() => initialInviteToken());
  const [screen, setScreen] = useState<ScreenMode>(() => (initialInviteToken() ? 'signin' : 'cover'));
  const [showCreateWizard, setShowCreateWizard] = useState(false);

  const [meData, setMeData] = useState<ServerMeResponse | null>(null);
  const [liveWorkspace, setLiveWorkspace] = useState<FamilyWorkspace | null>(null);
  const [demoWorkspace, setDemoWorkspace] = useState<FamilyWorkspace | null>(null);

  const [demoRole, setDemoRole] = useState<RoleKey>('p');
  const [activeTab, setActiveTab] = useState<TabId>('Command');
  const [selectedMatterId, setSelectedMatterId] = useState<string | null>(null);
  const [navDirection, setNavDirection] = useState<number>(1);
  const [showGuide, setShowGuide] = useState(true);
  const [showMapsIntro, setShowMapsIntro] = useState(false);
  const [returnTab, setReturnTab] = useState<TabId>('Command');
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [actionError, setActionError] = useState('');

  // Approval PIN verification modal state
  const [pinPrompt, setPinPrompt] = useState<{
    decisionId: string;
    action:
      | 'Approve'
      | 'Countersign'
      | 'Reject'
      | 'Defer'
      | 'RequestInfo'
      | 'InitiateBreakGlass'
      | 'CompleteBreakGlass';
    error?: string;
  } | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [pinSubmitting, setPinSubmitting] = useState(false);

  const refreshMe = useCallback(async (): Promise<ServerMeResponse | null> => {
    if (!auth.currentUser) {
      setMeData(null);
      return null;
    }
    try {
      const data = await fetchMe();
      setMeData(data);
      return data;
    } catch {
      setMeData(null);
      return null;
    }
  }, []);

  const loadLiveWorkspace = useCallback(async (familyId: string) => {
    const payload = await fetchWorkspace(familyId);
    const hydrated = hydrateWorkspaceFromServer(payload);
    setDemoWorkspace(null);
    setLiveWorkspace(hydrated);
    const allowed = hydrated.derivedTabs || ['Command'];
    setActiveTab((prev) => (allowed.includes(prev) ? prev : allowed[0]));
    setSelectedMatterId(null);
    setShowMapsIntro(false);
    setScreen('workspace');
    setActionError('');
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setMeData(null);
        setLiveWorkspace(null);
        return;
      }
      await refreshMe();
    });
    return () => unsub();
  }, [refreshMe]);

  useEffect(() => {
    const handler = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_THEME_KEY, themePreference);
    } catch {
      // ignore
    }

    const syncTheme = () => {
      setResolvedTheme(resolveTheme(themePreference));
    };
    syncTheme();

    if (themePreference !== 'auto') return;

    const intervalId = window.setInterval(syncTheme, 30_000);
    const onVisibility = () => {
      if (!document.hidden) syncTheme();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [themePreference]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = resolvedTheme;
    root.classList.toggle('dark', resolvedTheme === 'night');
    root.style.colorScheme = resolvedTheme === 'night' ? 'dark' : 'light';
  }, [resolvedTheme]);

  const activeWorkspace = demoWorkspace || liveWorkspace;
  const currentUserRole: RoleKey = activeWorkspace?.isDemo ? demoRole : 'p';

  const handleTryDemo = () => {
    const sample = createHalloranWorkspace();
    setDemoWorkspace(sample);
    setDemoRole('p');
    setActiveTab(TABS_BY_ROLE.p[0]);
    setSelectedMatterId(null);
    setShowMapsIntro(false);
    setActionError('');
    setScreen('workspace');
  };

  const handleOpenRealWorkspace = async (familyId: string) => {
    try {
      await loadLiveWorkspace(familyId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to open workspace.');
    }
  };

  const handleAuthenticated = async ({
    keepSignedIn,
    acceptedFamilyId,
  }: {
    keepSignedIn: boolean;
    acceptedFamilyId?: string;
  }) => {
    const me = await refreshMe();
    if (keepSignedIn) {
      await registerDeviceSession({
        deviceLabel: getDeviceLabel(),
        familyId: acceptedFamilyId || me?.families[0]?.id,
        trustedDays: 30,
      }).catch(() => {});
      await refreshMe();
    }

    if (inviteToken) {
      setInviteToken(null);
      try {
        window.history.replaceState({}, '', '/');
      } catch {
        // ignore history errors
      }
    }

    const targetFamily = acceptedFamilyId || me?.families[0]?.id;
    if (targetFamily) {
      await loadLiveWorkspace(targetFamily);
    } else {
      setScreen('cover');
    }
  };

  const handleLaunchCreatedFamily = async (familyId: string) => {
    setShowCreateWizard(false);
    await refreshMe();
    await loadLiveWorkspace(familyId);
  };

  const handleSignOut = async () => {
    setShowMapsIntro(false);
    setSelectedMatterId(null);
    if (activeWorkspace?.isDemo) {
      setDemoWorkspace(null);
      setScreen('cover');
      return;
    }
    await firebaseSignOut(auth).catch(() => {});
    setLiveWorkspace(null);
    setMeData(null);
    setScreen('cover');
  };

  const handleSwitchDemoRole = (role: RoleKey) => {
    if (!demoWorkspace) return;
    setDemoRole(role);
    const allowed = TABS_BY_ROLE[role];
    if (!allowed.includes(activeTab)) {
      setActiveTab(allowed[0]);
    }
    setSelectedMatterId(null);
  };

  const handleNavigate = (tab: TabId, matterId?: string) => {
    if (!activeWorkspace) return;
    if (tab === 'Maps' && activeTab !== 'Maps') {
      setReturnTab(activeTab);
    }
    setActiveTab(tab);
    setSelectedMatterId(matterId || null);
    if (tab === 'Maps') {
      const canSeeMaps = activeWorkspace.isDemo
        ? demoRole === 'p'
        : activeWorkspace.scopes?.Maps !== 'none';
      setShowMapsIntro(canSeeMaps);
    }
  };

  const runLiveAction = async (fn: (familyId: string) => Promise<unknown>) => {
    if (!liveWorkspace) return;
    setActionError('');
    try {
      await fn(liveWorkspace.id);
      await loadLiveWorkspace(liveWorkspace.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Operation denied by server.';
      setActionError(msg);
      throw err;
    }
  };

  const updateDemoWorkspace = (updater: (ws: FamilyWorkspace) => FamilyWorkspace) => {
    setDemoWorkspace((prev) => (prev ? updater(prev) : prev));
  };

  // Domain handlers dispatching cleanly between live PostgreSQL API and ephemeral Halloran demo
  const handleAssignOwner = (matterId: string) => {
    if (liveWorkspace && !activeWorkspace?.isDemo) {
      const targetMember =
        liveWorkspace.membersList?.find((m) =>
          (m.circleNames || []).some((c) => c.toLowerCase().includes('office manager'))
        ) || liveWorkspace.currentMember;
      if (!targetMember) return;
      void runLiveAction((fid) => assignMatterOwnerApi(fid, matterId, targetMember.id)).catch(() => {});
      return;
    }
    updateDemoWorkspace((ws) => {
      const actor = ws.people[demoRole].name;
      return {
        ...ws,
        matters: ws.matters.map((m) =>
          m.id === matterId
            ? {
                ...m,
                ownerId: 'm',
                nextFallback: `${ws.people.m.name.split(' ')[0]} sets the first task`,
              }
            : m
        ),
        ledger: [
          makeDemoLedgerEntry(
            actor,
            'Assigned owner',
            matterId,
            `Accountable owner is now ${ws.people.m.name}`
          ),
          ...ws.ledger,
        ],
      };
    });
  };

  const handleCreateMatter = (payload: {
    title: string;
    due: string;
    dueAt?: string;
    priority: 'High' | 'Medium' | 'Low';
    amountUsd: number;
    entity: string;
    ownerId: RoleKey | '';
    ownerMemberId?: string | null;
  }) => {
    if (liveWorkspace && !activeWorkspace?.isDemo) {
      void runLiveAction((fid) =>
        createMatterApi(fid, {
          title: payload.title,
          dueAt: payload.dueAt || (payload.due ? new Date(payload.due).toISOString() : undefined),
          priority: payload.priority,
          amountUsd: payload.amountUsd,
          entity: payload.entity,
          ownerMemberId: payload.ownerMemberId ?? null,
        })
      ).catch(() => {});
      return;
    }
    updateDemoWorkspace((ws) => {
      const nextNum = 147 + ws.matters.length;
      const newId = `M-0${nextNum}`;
      const actor = ws.people[demoRole].name;
      const newMatter = {
        id: newId,
        title: payload.title,
        ownerId: payload.ownerId,
        status: 'Open' as const,
        priority: payload.priority,
        due: payload.due,
        amountUsd: payload.amountUsd,
        entity: payload.entity,
        participants: ['p', 'm', 'a', 'n'] as RoleKey[],
      };
      const starterTask = {
        id: Date.now(),
        matterId: newId,
        title: 'Initial scope & document review',
        ownerId: (payload.ownerId || 'm') as RoleKey,
        phase: 0 as const,
        status: 'prog' as const,
        due: payload.due,
      };
      return {
        ...ws,
        matters: [newMatter, ...ws.matters],
        tasks: [starterTask, ...ws.tasks],
        ledger: [
          makeDemoLedgerEntry(
            actor,
            'Created matter',
            newId,
            `${payload.title} · Owner: ${
              payload.ownerId ? ws.people[payload.ownerId].name : 'Unassigned'
            }`
          ),
          ...ws.ledger,
        ],
      };
    });
  };

  const handleResolveBlocker = (taskId: number) => {
    if (liveWorkspace && !activeWorkspace?.isDemo) {
      void runLiveAction((fid) =>
        updateTaskApi(fid, taskId, { action: 'resolve_blocker' })
      ).catch(() => {});
      return;
    }
    updateDemoWorkspace((ws) => {
      const target = ws.tasks.find((k) => k.id === taskId);
      if (!target) return ws;
      const actor = ws.people[demoRole].name;
      return {
        ...ws,
        tasks: ws.tasks.map((k) =>
          k.id === taskId ? { ...k, status: 'prog', blockedReason: undefined } : k
        ),
        ledger: [
          makeDemoLedgerEntry(
            actor,
            'Resolved blocker',
            `${target.matterId} · T${target.id}`,
            `Cause cleared: ${target.blockedReason || 'blocker resolved'}`
          ),
          ...ws.ledger,
        ],
      };
    });
  };

  const handleCompleteTask = (taskId: number) => {
    if (liveWorkspace && !activeWorkspace?.isDemo) {
      void runLiveAction((fid) =>
        updateTaskApi(fid, taskId, { action: 'complete' })
      ).catch(() => {});
      return;
    }
    updateDemoWorkspace((ws) => {
      const target = ws.tasks.find((k) => k.id === taskId);
      if (!target) return ws;
      const actor = ws.people[demoRole].name;
      const updatedTasks = ws.tasks.map((k) =>
        k.id === taskId
          ? { ...k, status: 'done' as const, evidence: `Evidence_T${k.id}.pdf`, late: false }
          : k
      );
      const matter = ws.matters.find((m) => m.id === target.matterId);
      const execTasks = updatedTasks.filter(
        (k) => k.matterId === target.matterId && k.phase === 1
      );
      const executionComplete =
        matter?.status === 'In Execution' &&
        execTasks.length > 0 &&
        execTasks.every((k) => k.status === 'done');

      const newLedger = [
        makeDemoLedgerEntry(
          actor,
          'Completed task',
          `${target.matterId} · T${target.id}`,
          `${target.title}, evidence attached`
        ),
        ...ws.ledger,
      ];

      if (executionComplete) {
        newLedger.unshift(
          makeDemoLedgerEntry(
            actor,
            'Work completed',
            target.matterId,
            'Execution finished. Closure checks pending.'
          )
        );
      }

      return {
        ...ws,
        tasks: updatedTasks,
        matters: executionComplete
          ? ws.matters.map((m) =>
              m.id === target.matterId ? { ...m, status: 'Completed' } : m
            )
          : ws.matters,
        ledger: newLedger,
      };
    });
  };

  const handleAddTask = (
    matterId: string,
    title: string,
    ownerId: RoleKey,
    phase: 0 | 1,
    ownerMemberId?: string
  ) => {
    if (liveWorkspace && !activeWorkspace?.isDemo) {
      const fallbackMemberId =
        ownerMemberId ||
        liveWorkspace.currentMember?.id ||
        liveWorkspace.membersList?.[0]?.id;
      if (!fallbackMemberId) return;
      void runLiveAction((fid) =>
        addTaskApi(fid, matterId, { title, ownerMemberId: fallbackMemberId, phase })
      ).catch(() => {});
      return;
    }
    updateDemoWorkspace((ws) => {
      const actor = ws.people[demoRole].name;
      const nextId = Math.max(0, ...ws.tasks.map((k) => k.id)) + 1;
      return {
        ...ws,
        tasks: [
          ...ws.tasks,
          {
            id: nextId,
            matterId,
            title,
            ownerId,
            phase,
            status: 'todo',
          },
        ],
        matters: ws.matters.map((m) =>
          m.id === matterId && !m.participants.includes(ownerId)
            ? { ...m, participants: [...m.participants, ownerId] }
            : m
        ),
        ledger: [
          makeDemoLedgerEntry(
            actor,
            'Assigned task',
            `${matterId} · T${nextId}`,
            `${title} to ${ws.people[ownerId].name}`
          ),
          ...ws.ledger,
        ],
      };
    });
  };

  const handleSubmitDecisionPackage = (matterId: string) => {
    if (liveWorkspace && !activeWorkspace?.isDemo) {
      void runLiveAction((fid) => submitDecisionPackageApi(fid, matterId)).catch(() => {});
      return;
    }
    updateDemoWorkspace((ws) => {
      const matter = ws.matters.find((m) => m.id === matterId);
      if (!matter) return ws;
      const actor = ws.people[demoRole].name;
      const decId = matterId === 'M-0142' ? 'D-021' : `D-0${23 + ws.decisions.length}`;
      const existing = ws.decisions.find((d) => d.id === decId);

      const updatedDecisions = existing
        ? ws.decisions.map((d) =>
            d.id === decId ? { ...d, status: 'Pending' as const, note: 'Resubmitted' } : d
          )
        : [
            {
              id: decId,
              matterId,
              title:
                matterId === 'M-0142'
                  ? 'Acquire 18 Quay Street for $2.0M'
                  : matter.title,
              status: 'Pending' as const,
              amountLabel: matter.amountUsd
                ? `$${matter.amountUsd.toLocaleString()}`
                : 'Policy decision',
              amountUsd: matter.amountUsd || 0,
              preparedBy: ws.people.m.name,
              authority: ws.people.p.name,
              rationale:
                matterId === 'M-0142'
                  ? 'Title is clear, the financial review is complete, and the lease schedule and survey are in.'
                  : 'All due diligence tasks are completed with attached evidence.',
              riskNote: 'Operational check only. It is not a legal or financial opinion.',
            },
            ...ws.decisions,
          ];

      return {
        ...ws,
        matters: ws.matters.map((m) =>
          m.id === matterId
            ? { ...m, packageSubmitted: true, status: 'Ready for Decision' }
            : m
        ),
        decisions: updatedDecisions,
        inbox: [
          {
            id: `IB-${Date.now()}`,
            from: demoRole,
            to: 'p',
            subject: `Decision needed: ${matter.title}`,
            body: `The decision package (${decId}) is ready for your decision in Decisions.`,
            matterId,
            when: nowDemoTime(),
            acknowledged: false,
          },
          ...ws.inbox,
        ],
        ledger: [
          makeDemoLedgerEntry(
            actor,
            'Submitted decision package',
            `${decId} · ${matterId}`,
            `Sent to ${ws.people.p.name} for decision`
          ),
          ...ws.ledger,
        ],
      };
    });
  };

  const executeLiveDecision = async (
    decisionId: string,
    action:
      | 'Approve'
      | 'Countersign'
      | 'Reject'
      | 'Defer'
      | 'RequestInfo'
      | 'InitiateBreakGlass'
      | 'CompleteBreakGlass',
    approvalPin?: string
  ) => {
    if (!liveWorkspace) return;
    setActionError('');
    try {
      await actOnDecisionApi(liveWorkspace.id, decisionId, { action, approvalPin });
      setPinPrompt(null);
      setPinInput('');
      await loadLiveWorkspace(liveWorkspace.id);
    } catch (err) {
      const apiErr = err as { code?: string; message?: string };
      if (
        apiErr.code === 'PIN_REQUIRED' ||
        apiErr.code === 'INVALID_PIN' ||
        apiErr.code === 'PIN_LOCKED'
      ) {
        setPinPrompt({
          decisionId,
          action,
          error: apiErr.message || 'Incorrect approval PIN.',
        });
        return;
      }
      setPinPrompt(null);
      setActionError(apiErr.message || 'Decision blocked by server.');
    }
  };

  const handleDecisionAction = (
    decisionId: string,
    action:
      | 'Approve'
      | 'Countersign'
      | 'Reject'
      | 'Defer'
      | 'RequestInfo'
      | 'InitiateBreakGlass'
      | 'CompleteBreakGlass'
  ) => {
    if (liveWorkspace && !activeWorkspace?.isDemo) {
      const needsPinPrompt =
        (action === 'Approve' ||
          action === 'Countersign' ||
          action === 'InitiateBreakGlass' ||
          action === 'CompleteBreakGlass') &&
        (meData?.user.hasApprovalPin || action.includes('BreakGlass'));
      if (needsPinPrompt) {
        setPinPrompt({ decisionId, action });
        setPinInput('');
        return;
      }
      void executeLiveDecision(decisionId, action);
      return;
    }

    updateDemoWorkspace((ws) => {
      const dec = ws.decisions.find((d) => d.id === decisionId);
      if (!dec) return ws;
      const actor = ws.people[demoRole].name;
      const newInbox = [...ws.inbox];
      const newLedger = [...ws.ledger];

      let updatedDecisions = ws.decisions;
      let updatedMatters = ws.matters;

      if (action === 'Approve') {
        updatedDecisions = ws.decisions.map((d) =>
          d.id === decisionId ? { ...d, status: 'Approved' } : d
        );
        const execTasksExist = ws.tasks.some(
          (k) => k.matterId === dec.matterId && k.phase === 1
        );
        updatedMatters = ws.matters.map((m) =>
          m.id === dec.matterId
            ? {
                ...m,
                decisionStatus: 'Approved',
                status: execTasksExist ? 'In Execution' : 'Completed',
              }
            : m
        );
        newLedger.unshift(
          makeDemoLedgerEntry(
            actor,
            'Approved decision',
            `${dec.id} · ${dec.matterId}`,
            `${dec.title}${execTasksExist ? '. Execution tasks opened' : ''}`
          )
        );
        if (dec.matterId === 'M-0142') {
          newInbox.unshift(
            {
              id: `IB-${Date.now()}-a`,
              from: demoRole,
              to: 'a',
              subject: 'Approved: your execution tasks are open',
              body: 'Please sign the agreement and register the transfer.',
              matterId: dec.matterId,
              when: nowDemoTime(),
              acknowledged: false,
            },
            {
              id: `IB-${Date.now()}-n`,
              from: demoRole,
              to: 'n',
              subject: 'Approved: your execution task is open',
              body: 'Please arrange payment with the bank.',
              matterId: dec.matterId,
              when: nowDemoTime(),
              acknowledged: false,
            }
          );
        }
      } else if (action === 'Reject') {
        updatedDecisions = ws.decisions.map((d) =>
          d.id === decisionId ? { ...d, status: 'Rejected' } : d
        );
        updatedMatters = ws.matters.map((m) =>
          m.id === dec.matterId ? { ...m, status: 'On Hold', decisionStatus: 'Rejected' } : m
        );
        newLedger.unshift(
          makeDemoLedgerEntry(
            actor,
            'Rejected decision',
            `${dec.id} · ${dec.matterId}`,
            'Matter placed on hold'
          )
        );
      } else if (action === 'Defer') {
        updatedDecisions = ws.decisions.map((d) =>
          d.id === decisionId ? { ...d, note: 'Deferred' } : d
        );
        newLedger.unshift(
          makeDemoLedgerEntry(actor, 'Deferred decision', dec.id, 'Still pending')
        );
      } else if (action === 'RequestInfo') {
        updatedDecisions = ws.decisions.map((d) =>
          d.id === decisionId ? { ...d, note: 'More information requested' } : d
        );
        updatedMatters = ws.matters.map((m) =>
          m.id === dec.matterId ? { ...m, status: 'Waiting' } : m
        );
        newLedger.unshift(
          makeDemoLedgerEntry(
            actor,
            'Requested information',
            `${dec.id} · ${dec.matterId}`,
            'Matter now waiting'
          )
        );
      }

      return {
        ...ws,
        decisions: updatedDecisions,
        matters: updatedMatters,
        inbox: newInbox,
        ledger: newLedger,
      };
    });
  };

  const handlePinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!pinPrompt || !pinInput.trim()) return;
    setPinSubmitting(true);
    try {
      await executeLiveDecision(pinPrompt.decisionId, pinPrompt.action, pinInput.trim());
    } finally {
      setPinSubmitting(false);
    }
  };

  const handleVerifyAndClose = (matterId: string) => {
    if (liveWorkspace && !activeWorkspace?.isDemo) {
      void runLiveAction((fid) => verifyCloseMatterApi(fid, matterId)).catch(() => {});
      return;
    }
    updateDemoWorkspace((ws) => {
      const actor = ws.people[demoRole].name;
      return {
        ...ws,
        matters: ws.matters.map((m) =>
          m.id === matterId ? { ...m, status: 'Closed' } : m
        ),
        inbox: [
          {
            id: `IB-${Date.now()}`,
            from: demoRole,
            to: 'p',
            subject: `${matterId} is verified and closed`,
            body: 'All closure checks passed. The full history is archived on the ledger.',
            matterId,
            when: nowDemoTime(),
            acknowledged: false,
          },
          ...ws.inbox,
        ],
        ledger: [
          makeDemoLedgerEntry(actor, 'Verified and closed', matterId, 'All closure checks passed'),
          ...ws.ledger,
        ],
      };
    });
  };

  const handleReopenMatter = (matterId: string, reason: string) => {
    if (liveWorkspace && !activeWorkspace?.isDemo) {
      void runLiveAction((fid) => reopenMatterApi(fid, matterId, reason)).catch(() => {});
      return;
    }
    updateDemoWorkspace((ws) => {
      const actor = ws.people[demoRole].name;
      const matterExecTasks = ws.tasks.filter(
        (k) => k.matterId === matterId && k.phase === 1
      );
      const lastExecId = matterExecTasks[matterExecTasks.length - 1]?.id;

      return {
        ...ws,
        matters: ws.matters.map((m) =>
          m.id === matterId ? { ...m, status: 'In Execution' } : m
        ),
        tasks: lastExecId
          ? ws.tasks.map((k) =>
              k.id === lastExecId ? { ...k, status: 'todo', evidence: undefined } : k
            )
          : ws.tasks,
        ledger: [
          makeDemoLedgerEntry(actor, 'Reopened matter', matterId, `Reason: ${reason}`),
          ...ws.ledger,
        ],
      };
    });
  };

  const handleFulfilObligation = (obligationId: string) => {
    if (liveWorkspace && !activeWorkspace?.isDemo) {
      void runLiveAction((fid) => fulfilObligationApi(fid, obligationId)).catch(() => {});
      return;
    }
    updateDemoWorkspace((ws) => {
      const ob = ws.obligations.find((o) => o.id === obligationId);
      if (!ob) return ws;
      const actor = ws.people[demoRole].name;
      return {
        ...ws,
        obligations: ws.obligations.map((o) =>
          o.id === obligationId
            ? {
                ...o,
                status: 'Fulfilled',
                evidenceNote: 'Evidence attached. Next occurrence scheduled',
              }
            : o
        ),
        ledger: [
          makeDemoLedgerEntry(actor, 'Verified fulfilment', obligationId, ob.title),
          ...ws.ledger,
        ],
      };
    });
  };

  const handleAcknowledgeObligation = (obligationId: string) => {
    if (liveWorkspace && !activeWorkspace?.isDemo) {
      void runLiveAction((fid) => acknowledgeObligationApi(fid, obligationId)).catch(() => {});
      return;
    }
    updateDemoWorkspace((ws) => ({
      ...ws,
      obligations: ws.obligations.map((o) =>
        o.id === obligationId ? { ...o, acknowledgedAt: new Date().toISOString() } : o
      ),
    }));
  };

  const handleAddObligation = (payload: {
    title: string;
    due: string;
    dueAt?: string;
    recurrence: string;
    ownerId: RoleKey;
    ownerMemberId?: string;
    backupMemberId?: string;
  }) => {
    if (liveWorkspace && !activeWorkspace?.isDemo) {
      const ownerMemId =
        payload.ownerMemberId ||
        liveWorkspace.currentMember?.id ||
        liveWorkspace.membersList?.[0]?.id;
      if (!ownerMemId) return;
      void runLiveAction((fid) =>
        addObligationApi(fid, {
          title: payload.title,
          dueAt: payload.dueAt || new Date(payload.due).toISOString(),
          recurrence: payload.recurrence,
          ownerMemberId: ownerMemId,
          backupMemberId: payload.backupMemberId,
        })
      ).catch(() => {});
      return;
    }
    updateDemoWorkspace((ws) => {
      const id = `O-${35 + ws.obligations.length}`;
      const actor = ws.people[demoRole].name;
      return {
        ...ws,
        obligations: [
          {
            id,
            title: payload.title,
            ownerId: payload.ownerId,
            due: payload.due,
            status: 'Pending',
            recurrence: payload.recurrence,
            soon: true,
          },
          ...ws.obligations,
        ],
        ledger: [
          makeDemoLedgerEntry(actor, 'Registered obligation', id, payload.title),
          ...ws.ledger,
        ],
      };
    });
  };

  const handleConfirmAttendance = (itemId?: string) => {
    if (liveWorkspace && !activeWorkspace?.isDemo) {
      const targetId =
        itemId ||
        liveWorkspace.governanceItems?.find((g) => /council/i.test(g.title))?.id;
      if (!targetId) return;
      void runLiveAction((fid) => respondGovernanceApi(fid, targetId, 'attend')).catch(() => {});
      return;
    }
    updateDemoWorkspace((ws) => {
      const actor = ws.people[demoRole].name;
      return {
        ...ws,
        familyCouncilAttending: true,
        ledger: [
          makeDemoLedgerEntry(
            actor,
            'Confirmed attendance',
            'Family council',
            `${ws.people.f.name} will attend`
          ),
          ...ws.ledger,
        ],
      };
    });
  };

  const handleAcknowledgeCharter = (itemId?: string) => {
    if (liveWorkspace && !activeWorkspace?.isDemo) {
      const targetId =
        itemId ||
        liveWorkspace.governanceItems?.find((g) => /charter/i.test(g.title))?.id;
      if (!targetId) return;
      void runLiveAction((fid) => respondGovernanceApi(fid, targetId, 'review')).catch(() => {});
      return;
    }
    updateDemoWorkspace((ws) => {
      const actor = ws.people[demoRole].name;
      return {
        ...ws,
        charterCommentSubmitted: true,
        ledger: [
          makeDemoLedgerEntry(
            actor,
            'Reviewed charter draft',
            'Family charter',
            `${ws.people.f.name} marked the draft reviewed`
          ),
          ...ws.ledger,
        ],
      };
    });
  };

  const handleAcknowledgeMessage = (messageId: string) => {
    if (liveWorkspace && !activeWorkspace?.isDemo) {
      void runLiveAction((fid) => acknowledgeMessageApi(fid, messageId)).catch(() => {});
      return;
    }
    updateDemoWorkspace((ws) => {
      const msg = ws.inbox.find((m) => m.id === messageId);
      if (!msg) return ws;
      const actor = ws.people[demoRole].name;
      return {
        ...ws,
        inbox: ws.inbox.map((m) =>
          m.id === messageId ? { ...m, acknowledged: true } : m
        ),
        ledger: [
          makeDemoLedgerEntry(
            actor,
            'Acknowledged message',
            msg.matterId || 'Direct',
            `${actor} acknowledged: ${msg.subject}`
          ),
          ...ws.ledger,
        ],
      };
    });
  };

  const handleSendMessage = async ({
    toName,
    toMemberId,
    matterId,
    subject,
    body,
  }: {
    toName: string;
    toMemberId?: string;
    matterId: string;
    subject: string;
    body: string;
  }): Promise<string> => {
    if (liveWorkspace && !activeWorkspace?.isDemo) {
      const cleanTo = toName.trim().toLowerCase();
      const target =
        (toMemberId && liveWorkspace.membersList?.find((m) => m.id === toMemberId)) ||
        liveWorkspace.membersList?.find((m) => {
          const n = m.displayName.toLowerCase();
          return n === cleanTo || n.split(' ')[0] === cleanTo;
        });
      if (!target) return 'No active member in this workspace matches that name.';
      if (target.id === liveWorkspace.currentMember?.id) return 'You cannot message yourself.';
      try {
        await runLiveAction((fid) =>
          sendMessageApi(fid, {
            toMemberId: target.id,
            matterId: matterId || null,
            subject: subject.trim(),
            body: body.trim(),
          })
        );
        return '';
      } catch (err) {
        return err instanceof Error ? err.message : 'Unable to send message.';
      }
    }

    if (!demoWorkspace) return 'Workspace unavailable.';
    const cleanTo = toName.trim().toLowerCase();
    const targetRole = (Object.keys(demoWorkspace.people) as RoleKey[]).find((r) => {
      const fullName = demoWorkspace.people[r].name.toLowerCase();
      return fullName === cleanTo || fullName.split(' ')[0] === cleanTo;
    });

    if (!targetRole) return 'No one on FAMILYOS has that name.';
    if (targetRole === demoRole) return 'You cannot message yourself.';

    if (matterId) {
      const matter = demoWorkspace.matters.find((m) => m.id === matterId);
      if (matter) {
        if (!matter.participants.includes(targetRole)) {
          return `${demoWorkspace.people[targetRole].name} is not cleared on ${matterId} and cannot receive messages about it.`;
        }
        if (!matter.participants.includes(demoRole)) {
          return `You are not cleared on ${matterId}.`;
        }
      }
    }

    updateDemoWorkspace((ws) => {
      const actor = ws.people[demoRole].name;
      return {
        ...ws,
        inbox: [
          {
            id: `IB-${Date.now()}`,
            from: demoRole,
            to: targetRole,
            subject: subject.trim(),
            body: body.trim(),
            matterId,
            when: nowDemoTime(),
            acknowledged: false,
          },
          ...ws.inbox,
        ],
        ledger: [
          makeDemoLedgerEntry(
            actor,
            'Sent message',
            matterId || 'Direct',
            `To ${ws.people[targetRole].name}`
          ),
          ...ws.ledger,
        ],
      };
    });

    return '';
  };

  const handleUpdateRules = async (rulesPatch: Partial<HouseRules>) => {
    if (liveWorkspace && !activeWorkspace?.isDemo) {
      await runLiveAction((fid) =>
        updateHouseRulesApi(fid, {
          principalThreshold: rulesPatch.principalThreshold,
          twoPersonApproval: rulesPatch.twoPersonApproval,
          defaultClassification: rulesPatch.defaultClassification,
          aiEnabled: rulesPatch.aiEnabled,
        })
      );
      return;
    }
    updateDemoWorkspace((ws) => {
      const actor = ws.people[demoRole].name;
      const updatedRules = { ...ws.rules, ...rulesPatch };
      return {
        ...ws,
        rules: updatedRules,
        ledger: [
          makeDemoLedgerEntry(
            actor,
            'Updated house rules',
            ws.name,
            `Threshold: ${updatedRules.principalThreshold} · Two-person approval: ${
              updatedRules.twoPersonApproval ? 'on' : 'off'
            }`
          ),
          ...ws.ledger,
        ],
      };
    });
  };

  const handleToggleCircleAi = async (circleId: string, aiEnabled: boolean) => {
    if (!liveWorkspace) return;
    await runLiveAction((fid) => updateCirclePolicyApi(fid, circleId, { aiEnabled }));
  };

  const handleAddAsset = (asset: Omit<FamilyAssetLocation, 'id'>) => {
    if (liveWorkspace && !activeWorkspace?.isDemo) {
      void runLiveAction((fid) => createAssetApi(fid, asset)).catch(() => {});
      return;
    }
    updateDemoWorkspace((ws) => {
      const existingAssets = getWorkspaceAssets(ws);
      const id = `A-${100 + existingAssets.length + 1}`;
      const actor = ws.people[demoRole].name;
      return {
        ...ws,
        assets: [{ ...asset, id }, ...existingAssets],
        ledger: [
          makeDemoLedgerEntry(
            actor,
            'Mapped family asset',
            id,
            `${asset.name} (${asset.city}, ${asset.country})`
          ),
          ...ws.ledger,
        ],
      };
    });
  };

  const renderActiveView = () => {
    if (!activeWorkspace) return null;

    switch (activeTab) {
      case 'Command':
        return (
          <CommandView
            workspace={activeWorkspace}
            currentUserRole={currentUserRole}
            onNavigate={handleNavigate}
            onAssignOwner={handleAssignOwner}
            onCreateMatter={handleCreateMatter}
          />
        );
      case 'Matters':
        return (
          <MattersView
            workspace={activeWorkspace}
            currentUserRole={currentUserRole}
            selectedMatterId={selectedMatterId}
            onSelectMatter={setSelectedMatterId}
            onAssignOwner={handleAssignOwner}
            onResolveBlocker={handleResolveBlocker}
            onCompleteTask={handleCompleteTask}
            onAddTask={handleAddTask}
            onSubmitDecisionPackage={handleSubmitDecisionPackage}
            onVerifyAndClose={handleVerifyAndClose}
            onReopenMatter={handleReopenMatter}
          />
        );
      case 'Maps':
        return (
          <MapsView
            workspace={activeWorkspace}
            resolvedTheme={resolvedTheme}
            onNavigate={handleNavigate}
            onAddAsset={handleAddAsset}
            onReplayIntro={() => setShowMapsIntro(true)}
          />
        );
      case 'Decisions':
        return (
          <DecisionsView
            workspace={activeWorkspace}
            currentUserRole={currentUserRole}
            onDecisionAction={handleDecisionAction}
          />
        );
      case 'Obligations':
        return (
          <ObligationsView
            workspace={activeWorkspace}
            currentUserRole={currentUserRole}
            onFulfilObligation={handleFulfilObligation}
            onAcknowledgeObligation={handleAcknowledgeObligation}
            onAddObligation={handleAddObligation}
          />
        );
      case 'Documents':
        return (
          <DocumentsView
            workspace={activeWorkspace}
            onUploadDocument={async (payload) => {
              await runLiveAction((fid) => uploadDocumentApi(fid, payload));
            }}
            onUpdateDocumentPolicy={async (docId, patch) => {
              await runLiveAction((fid) => updateDocumentPolicyApi(fid, docId, patch));
            }}
          />
        );
      case 'People':
        return (
          <PeopleView
            workspace={activeWorkspace}
            currentUserRole={currentUserRole}
            onSwitchRole={handleSwitchDemoRole}
            onInviteMember={
              liveWorkspace && !activeWorkspace.isDemo
                ? async (payload) => {
                    const res = await createInvitationApi(liveWorkspace.id, payload);
                    await loadLiveWorkspace(liveWorkspace.id);
                    return {
                      inviteUrl: res.inviteUrl,
                      expiresAt: res.invitation.expiresAt,
                    };
                  }
                : undefined
            }
          />
        );
      case 'Brief':
        return <BriefView workspace={activeWorkspace} />;
      case 'Ask':
        return (
          <AskView
            workspace={activeWorkspace}
            currentUserRole={currentUserRole}
            onAskServer={
              liveWorkspace && !activeWorkspace.isDemo
                ? async (q) => {
                    const res = await askServerRecordApi(liveWorkspace.id, q);
                    await loadLiveWorkspace(liveWorkspace.id);
                    return res;
                  }
                : undefined
            }
            onSendMessage={handleSendMessage}
          />
        );
      case 'Inbox':
        return (
          <InboxView
            workspace={activeWorkspace}
            currentUserRole={currentUserRole}
            onAcknowledge={handleAcknowledgeMessage}
            onSendMessage={handleSendMessage}
          />
        );
      case 'Ledger':
        return <LedgerView workspace={activeWorkspace} />;
      case 'Assignments':
        return (
          <AssignmentsView
            workspace={activeWorkspace}
            currentUserRole={currentUserRole}
            onCompleteTask={handleCompleteTask}
          />
        );
      case 'Family':
        return (
          <FamilyGovernanceView
            workspace={activeWorkspace}
            onConfirmAttendance={handleConfirmAttendance}
            onAcknowledgeCharter={handleAcknowledgeCharter}
          />
        );
      case 'Logic':
        return (
          <GovernanceLogicView
            workspace={activeWorkspace}
            currentUserRole={currentUserRole}
            onUpdateRules={(patch) => {
              void handleUpdateRules(patch).catch(() => {});
            }}
            onSwitchRole={handleSwitchDemoRole}
          />
        );
      case 'Settings':
        return (
          <SettingsView
            workspace={activeWorkspace}
            authUser={meData?.user || null}
            sessions={meData?.sessions || []}
            onRefreshMe={async () => {
              await refreshMe();
            }}
            onUpdateRules={handleUpdateRules}
            onToggleCircleAi={handleToggleCircleAi}
            onRemoteRevokedCurrent={() => {
              void handleSignOut();
            }}
          />
        );
      default:
        return null;
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <AmbientBackdrop />

      {quotaExceeded && (
        <div
          role="alert"
          className="fixed top-3 left-1/2 -translate-x-1/2 z-50 w-[min(680px,calc(100%-2rem))] glass-veil border rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3 text-xs shadow-2xl"
          style={{ borderColor: 'var(--accent)' }}
        >
          <span>
            Google Maps quota exceeded for this key.{' '}
            <a
              href="https://developers.google.com/maps/documentation/javascript/get-api-key"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-medium"
              style={{ color: 'var(--accent)' }}
            >
              Configure an HTTP-referrer restricted Cloud project key
            </a>{' '}
            to restore tiles.
          </span>
          <button
            type="button"
            onClick={() => setQuotaExceeded(false)}
            className="glass-btn px-2.5 py-1 rounded-full text-[11px] shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="fixed top-4 right-4 z-50 w-[min(460px,calc(100%-2rem))] glass-veil border rounded-2xl px-4 py-3 flex items-start justify-between gap-3 text-xs shadow-2xl"
          style={{ borderColor: 'var(--bad)' }}
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--bad)' }} />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError('')}
            aria-label="Dismiss error"
            className="glass-btn p-1 rounded-full shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <AnimatePresence mode="wait">
        {screen === 'cover' && (
          <motion.div
            key="screen-cover"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.985 }}
            transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
          >
            <LandingCover
              themePreference={themePreference}
              resolvedTheme={resolvedTheme}
              onChangeTheme={setThemePreference}
              authUser={meData?.user || null}
              serverFamilies={meData?.families || []}
              onTryDemo={handleTryDemo}
              onOpenRealWorkspace={handleOpenRealWorkspace}
              onStartSignIn={() => setScreen('signin')}
              onStartCreate={() => setShowCreateWizard(true)}
            />
          </motion.div>
        )}

        {screen === 'signin' && (
          <motion.div
            key="screen-signin"
            initial={{ opacity: 0, scale: 0.98, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.985, y: -10 }}
            transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
          >
            <SignInModal
              inviteToken={inviteToken}
              authUser={meData?.user || null}
              onBackHome={() => {
                setInviteToken(null);
                setScreen('cover');
              }}
              onAuthenticated={handleAuthenticated}
            />
          </motion.div>
        )}

        {screen === 'workspace' &&
          activeWorkspace &&
          activeTab === 'Maps' &&
          showMapsIntro && (
            <motion.div
              key="screen-maps-intro"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
            >
              <MapsLandingIntro
                workspaceName={activeWorkspace.name}
                assets={getWorkspaceAssets(activeWorkspace)}
                onComplete={() => setShowMapsIntro(false)}
                onReturn={() => {
                  setShowMapsIntro(false);
                  setActiveTab(returnTab === 'Maps' ? 'Command' : returnTab);
                }}
              />
            </motion.div>
          )}

        {screen === 'workspace' &&
          activeWorkspace &&
          !(activeTab === 'Maps' && showMapsIntro) && (
            <motion.div
              key="screen-workspace"
              initial={{ opacity: 0, scale: 0.99 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.985 }}
              transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
            >
              <WorkspaceShell
                workspace={activeWorkspace}
                availableFamilies={(meData?.families || []).map((f) => ({ id: f.id, name: f.name }))}
                currentUserRole={currentUserRole}
                activeTab={activeTab}
                themePreference={themePreference}
                resolvedTheme={resolvedTheme}
                showGuide={showGuide}
                onChangeTheme={setThemePreference}
                onSelectWorkspace={(id) => {
                  setNavDirection(1);
                  void loadLiveWorkspace(id);
                }}
                onSelectTab={(tab) => {
                  const tabs =
                    !activeWorkspace.isDemo && activeWorkspace.derivedTabs
                      ? activeWorkspace.derivedTabs
                      : TABS_BY_ROLE[currentUserRole];
                  const nextDir = Math.sign(tabs.indexOf(tab) - tabs.indexOf(activeTab)) || 1;
                  if (tab === 'Maps' && activeTab !== 'Maps') {
                    setReturnTab(activeTab);
                  }
                  setNavDirection(nextDir);
                  setActiveTab(tab);
                  setSelectedMatterId(null);
                  setShowMapsIntro(tab === 'Maps');
                }}
                onDismissGuide={() => setShowGuide(false)}
                onSignOut={() => {
                  void handleSignOut();
                }}
                onBackHome={() => setScreen('cover')}
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={`${activeWorkspace.id}-${currentUserRole}-${activeTab}-${selectedMatterId || 'list'}`}
                    initial={{
                      opacity: 0,
                      x: selectedMatterId ? 36 : navDirection * 36,
                    }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{
                      opacity: 0,
                      x: selectedMatterId ? -28 : -navDirection * 28,
                    }}
                    transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
                  >
                    {renderActiveView()}
                  </motion.div>
                </AnimatePresence>
              </WorkspaceShell>
            </motion.div>
          )}
      </AnimatePresence>

      {/* Approval PIN re-check dialog */}
      <AnimatePresence>
        {pinPrompt && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 glass-veil flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Approval PIN re-check"
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96 }}
              onSubmit={handlePinSubmit}
              className="glass-panel rounded-3xl p-6 sm:p-7 w-full max-w-sm space-y-4"
            >
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                <h2 className="font-serif-display text-2xl">Confirm approval PIN</h2>
              </div>
              <p className="text-xs" style={{ color: 'var(--mute)' }}>
                Enter your approval PIN to authorise this decision on this trusted device.
              </p>
              <input
                type="password"
                inputMode="numeric"
                required
                autoFocus
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="Enter PIN"
                className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-tabular"
              />
              {pinPrompt.error && (
                <p className="text-xs" role="alert" style={{ color: 'var(--bad)' }}>
                  {pinPrompt.error}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPinPrompt(null);
                    setPinInput('');
                  }}
                  className="glass-btn px-4 py-2 rounded-full text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={pinSubmitting}
                  className="glass-btn-primary px-5 py-2 rounded-full text-xs cursor-pointer disabled:opacity-50"
                >
                  {pinSubmitting ? 'Verifying...' : 'Confirm & approve'}
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showCreateWizard && (
          <CreateFamilyWizard
            authUser={meData?.user || null}
            onClose={() => setShowCreateWizard(false)}
            onLaunchFamily={handleLaunchCreatedFamily}
          />
        )}
      </AnimatePresence>
    </MotionConfig>
  );
}
