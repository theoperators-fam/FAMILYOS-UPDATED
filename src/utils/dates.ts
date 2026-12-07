import type { ObligationItem, ObligationTiming } from '../types/familyos';

export function formatIsoDateShort(iso: string | null | undefined, fallback = 'No date'): string {
  if (!iso) return fallback;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return fallback;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatIsoLocalTimestamp(iso: string | null | undefined, fallback = 'Now'): string {
  if (!iso) return fallback;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return fallback;
  return d.toLocaleString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function computeClockObligationTiming(
  ob: Pick<ObligationItem, 'dueAt' | 'status' | 'acknowledgedAt'>,
  now = new Date()
): ObligationTiming {
  if (ob.status === 'Fulfilled' || ob.status === 'Waived') {
    return {
      computedStatus: ob.status,
      isOverdue: false,
      isSoon: false,
      daysUntilDue: null,
      reminderWindow: null,
      escalateToBackup: false,
    };
  }
  if (!ob.dueAt) {
    return {
      computedStatus: 'Pending',
      isOverdue: false,
      isSoon: false,
      daysUntilDue: null,
      reminderWindow: null,
      escalateToBackup: false,
    };
  }
  const due = new Date(ob.dueAt);
  if (Number.isNaN(due.getTime())) {
    return {
      computedStatus: ob.status,
      isOverdue: ob.status === 'Overdue',
      isSoon: false,
      daysUntilDue: null,
      reminderWindow: null,
      escalateToBackup: false,
    };
  }

  const diffMs = due.getTime() - now.getTime();
  const daysUntilDue = Math.ceil(diffMs / 86400_000);
  const isOverdue = diffMs < 0;
  const isSoon = !isOverdue && daysUntilDue <= 30;
  let reminderWindow: ObligationTiming['reminderWindow'] = null;
  if (isOverdue) reminderWindow = 'OVERDUE';
  else if (daysUntilDue <= 1) reminderWindow = 'T-1';
  else if (daysUntilDue <= 7) reminderWindow = 'T-7';
  else if (daysUntilDue <= 30) reminderWindow = 'T-30';

  const escalateToBackup =
    !ob.acknowledgedAt &&
    (reminderWindow === 'T-7' || reminderWindow === 'T-1' || reminderWindow === 'OVERDUE');

  return {
    computedStatus: isOverdue ? 'Overdue' : 'Pending',
    isOverdue,
    isSoon,
    daysUntilDue,
    reminderWindow,
    escalateToBackup,
  };
}
