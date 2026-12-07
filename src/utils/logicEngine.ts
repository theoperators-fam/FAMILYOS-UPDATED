import type {
  FamilyWorkspace,
  MatterItem,
  RoleKey,
  TaskItem,
} from '../types/familyos';

export interface WorkspaceSignals {
  late: string[];
  blocked: TaskItem[];
  waiting: MatterItem[];
  upcomingCount: number;
  pendingDecisions: number;
  unowned: MatterItem[];
  totalAttention: number;
}

export function computeSignals(ws: FamilyWorkspace): WorkspaceSignals {
  const lateTasks = ws.tasks
    .filter((k) => k.late && k.status !== 'done')
    .map((k) => `Task: ${k.title}`);
  const lateObligations = ws.obligations
    .filter((o) => o.status === 'Overdue')
    .map((o) => `Obligation: ${o.title}`);
  const late = [...lateTasks, ...lateObligations];
  const blocked = ws.tasks.filter((k) => k.status === 'block');
  const waiting = ws.matters.filter((m) => m.status === 'Waiting');
  const upcomingCount =
    ws.matters.filter((m) => m.soon).length +
    ws.obligations.filter((o) => o.soon && o.status === 'Pending').length;
  const pendingDecisions = ws.decisions.filter((d) => d.status === 'Pending').length;
  const unowned = ws.matters.filter((m) => !m.ownerId && !m.ownerMemberId);

  return {
    late,
    blocked,
    waiting,
    upcomingCount,
    pendingDecisions,
    unowned,
    totalAttention: late.length + blocked.length + pendingDecisions + unowned.length,
  };
}

export function getNextAction(ws: FamilyWorkspace, matter: MatterItem): string {
  if (!matter.ownerId && !matter.ownerMemberId) return 'Assign an accountable owner';

  const matterTasks = ws.tasks.filter((k) => k.matterId === matter.id);
  if (matterTasks.length === 0) {
    return (
      matter.nextFallback ||
      `${matter.ownerName || (matter.ownerId ? ws.people[matter.ownerId]?.name : 'Owner') || 'Owner'} reviews next step`
    );
  }

  const ddTasks = matterTasks.filter((k) => k.phase === 0);
  const execTasks = matterTasks.filter((k) => k.phase === 1);
  const blocker = ddTasks.find((k) => k.status === 'block');
  const remainingDD = ddTasks.filter((k) => k.status !== 'done');

  switch (matter.status) {
    case 'Open':
    case 'Waiting':
      if (blocker) return `Resolve blocker: ${blocker.blockedReason}`;
      if (remainingDD.length > 0) return `Finish due diligence, next: ${remainingDD[0].title}`;
      return 'Submit the decision package';
    case 'Ready for Decision':
      return `${ws.people.p.name} decides`;
    case 'In Execution': {
      const left = execTasks.filter((k) => k.status !== 'done').length;
      return `${left} execution task${left === 1 ? '' : 's'} remaining`;
    }
    case 'Completed':
      return `${ws.people.m.name.split(' ')[0]} verifies and closes`;
    case 'Closed':
      return 'None. Archived with full history';
    case 'On Hold':
    default:
      return 'Reopen with a recorded reason';
  }
}

export function getMatterStages(ws: FamilyWorkspace, matter: MatterItem) {
  const matterTasks = ws.tasks.filter((k) => k.matterId === matter.id);
  const ddTasks = matterTasks.filter((k) => k.phase === 0);
  const execTasks = matterTasks.filter((k) => k.phase === 1);

  const stages = [
    {
      label: 'Prepare',
      actor: ws.people.m.name.split(' ')[0],
      done: !!matter.packageSubmitted || matter.status !== 'Open',
    },
    {
      label: 'Review',
      actor: ddTasks.length > 0 ? ddTasks[0].ownerName?.split(' ')[0] || 'Advisers' : 'Advisers',
      done: ddTasks.length > 0 ? ddTasks.every((k) => k.status === 'done') : false,
    },
    {
      label: 'Authorize',
      actor: ws.people.p.name.split(' ')[0],
      done: matter.decisionStatus === 'Approved',
    },
    {
      label: 'Execute',
      actor: execTasks.length > 0 ? execTasks[0].ownerName?.split(' ')[0] || 'Execution' : 'Execution',
      done: execTasks.length > 0 ? execTasks.every((k) => k.status === 'done') : false,
    },
    {
      label: 'Verify',
      actor: ws.people.m.name.split(' ')[0],
      done: matter.status === 'Closed',
    },
  ];
  const activeIdx = stages.findIndex((s) => !s.done);
  return { stages, activeIdx };
}

export function getThresholdNumber(threshold: FamilyWorkspace['rules']['principalThreshold']): number {
  if (threshold === 'Every decision') return 0;
  if (threshold === '$50,000') return 50000;
  if (threshold === '$250,000') return 250000;
  return 1000000;
}

export function requiresPrincipal(
  amountUsd: number,
  threshold: FamilyWorkspace['rules']['principalThreshold']
): boolean {
  if (threshold === 'Every decision') return true;
  return amountUsd > getThresholdNumber(threshold);
}

// Scripted demo hints run strictly inside the read-only Halloran demo family.
export function getNextDemoHint(ws: FamilyWorkspace): string {
  if (!ws.isDemo) {
    const signals = computeSignals(ws);
    if (signals.pendingDecisions > 0) {
      return `${signals.pendingDecisions} decision${signals.pendingDecisions === 1 ? '' : 's'} pending authorisation.`;
    }
    if (signals.late.length > 0) {
      return `${signals.late.length} overdue item${signals.late.length === 1 ? '' : 's'} need attention.`;
    }
    if (signals.blocked.length > 0) {
      return `${signals.blocked.length} blocked task${signals.blocked.length === 1 ? '' : 's'} require resolution.`;
    }
    return 'All visible matters are moving through active governance stages.';
  }

  const primary = ws.matters.find((m) => m.id === 'M-0142') || ws.matters[0];
  if (!primary) return 'Open any matter to walk through the demo workflow.';
  const ddTasks = ws.tasks.filter((k) => k.matterId === primary.id && k.phase === 0);

  if (primary.status === 'Closed') {
    return 'Demo — simulated: open Brief and Ledger, or test Ask the record.';
  }
  if (primary.status === 'Completed') {
    return `Demo — simulated: switch to ${ws.people.m.name.split(' ')[0]} in People to verify and close.`;
  }
  if (primary.status === 'In Execution') {
    return `Demo — simulated: advisers complete execution tasks on ${primary.id}.`;
  }
  if (primary.status === 'Ready for Decision') {
    return `Demo — simulated: switch to ${ws.people.p.name.split(' ')[0]} in People to review Decisions.`;
  }
  if (primary.status === 'On Hold') {
    return `Demo — simulated: rejected on the record. Reopen with a reason to continue.`;
  }
  if (ddTasks.some((k) => k.status === 'block')) {
    return `Demo — simulated: as ${ws.people.m.name.split(' ')[0]}, resolve the lease-schedule blocker on Quay Street.`;
  }
  const pendingAdviserTask = ddTasks.find((k) => k.status !== 'done' && k.ownerId !== 'm');
  if (pendingAdviserTask) {
    return `Demo — simulated: switch to ${ws.people[pendingAdviserTask.ownerId].name} to complete: ${pendingAdviserTask.title.toLowerCase()}.`;
  }
  if (ddTasks.every((k) => k.status === 'done')) {
    return `Demo — simulated: as ${ws.people.m.name.split(' ')[0]}, submit the decision package to ${ws.people.p.name.split(' ')[0]}.`;
  }
  return `Demo — simulated: complete remaining due diligence tasks.`;
}

export interface AskAnswer {
  text: string;
  sources: string[];
  readCount?: number;
  policyNote?: string;
}

// Scripted Q&A runs ONLY in the read-only Halloran demo family. Real workspaces always query /api/families/:id/ask.
export function askDemoRecord(query: string, role: RoleKey, ws: FamilyWorkspace): AskAnswer {
  if (!ws.isDemo) {
    return {
      text: 'Server-side AI query is required for live workspaces.',
      sources: [],
      readCount: 0,
    };
  }

  const s = query.trim().toLowerCase();

  if (
    /^(please )?(approve|sign|close|pay|transfer|delete)|can you (approve|sign|close|pay|transfer)/.test(
      s
    )
  ) {
    return {
      text: `I cannot do that. Approving, signing, paying, and closing require a named person with authority. I can prepare a summary for ${ws.people.p.name} instead.`,
      sources: ['AI governance', 'Decisions stay human'],
      readCount: 1,
      policyNote: 'Demo — simulated · AI assists. People decide.',
    };
  }

  if (role === 'f' || role === 'a' || role === 'n' || role === 't') {
    return {
      text: `No demo record visible to ${ws.people[role].name} (${ws.people[role].roleLabel}) matches that query. Role-scoped privacy prevents cross-matter disclosure.`,
      sources: ['Demo — simulated · Access boundary'],
      readCount: 0,
    };
  }

  if (/previous|last|earlier|harbour|who approved/.test(s)) {
    return {
      text: 'Demo — simulated: The Harbour Warehouse acquisition was approved by Edmund Halloran on 14 March 2023. Daniel Reyes of Reyes & Cole handled the legal work.',
      sources: ['M-0098', 'D-009', 'Purchase_agreement_2023.pdf (p. 1)'],
      readCount: 4,
    };
  }

  if (/outstanding|holdings|annual return|obligation/.test(s)) {
    const ob = ws.obligations[0];
    if (!ob) {
      return { text: 'No demo obligations found.', sources: [], readCount: 0 };
    }
    return {
      text: `Demo — simulated: ${ob.title}: due ${ob.due}, currently ${ob.status.toLowerCase()}. Owner: ${
        ws.people[ob.ownerId].name
      }.`,
      sources: [ob.id],
      readCount: ws.obligations.length,
    };
  }

  if (/document|where|package|quay|decision/.test(s)) {
    const dec = ws.decisions[0];
    return dec
      ? {
          text: `Demo — simulated: ${dec.id} (${dec.title}) is ${dec.status.toLowerCase()} under ${dec.matterId}.`,
          sources: [dec.id, dec.matterId],
          readCount: 3,
        }
      : { text: 'No demo decisions match.', sources: [], readCount: 1 };
  }

  return {
    text: 'Demo — simulated: No demo record you may see matches that.',
    sources: [],
    readCount: ws.matters.length,
  };
}
