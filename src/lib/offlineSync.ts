import { Expense, Trip } from '@/types';
import { upsertExpenseToSupabase } from '@/lib/tripService';

const PENDING_EXPENSES_KEY = 'tripsplit_pending_expenses_v1';

export interface PendingExpenseItem {
  id: string;
  tripId: string;
  expense: Expense;
  queuedAt: string;
}

function readQueue(): PendingExpenseItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(PENDING_EXPENSES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeQueue(items: PendingExpenseItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(PENDING_EXPENSES_KEY, JSON.stringify(items));
  } catch (err) {
    console.warn('Failed to persist offline expense queue:', err);
  }
}

/**
 * Persists an offline-added expense to localStorage so it survives closing
 * or swiping away the browser and can sync when connectivity returns.
 */
export function enqueuePendingExpense(tripId: string, expense: Expense): PendingExpenseItem[] {
  const queue = readQueue().filter((item) => item.id !== expense.id);
  queue.push({
    id: expense.id,
    tripId,
    expense: { ...expense, tripId },
    queuedAt: new Date().toISOString(),
  });
  writeQueue(queue);
  return queue;
}

export function getPendingExpenses(tripId?: string): PendingExpenseItem[] {
  const queue = readQueue();
  if (!tripId) return queue;
  return queue.filter((item) => item.tripId === tripId);
}

export function removePendingExpense(expenseId: string): void {
  const queue = readQueue().filter((item) => item.id !== expenseId);
  writeQueue(queue);
}

/**
 * Merges queued offline expenses into a fetched Trip so local bills are
 * never overwritten by a server refresh before they finish syncing.
 */
export function mergeTripWithPendingExpenses(trip: Trip): Trip {
  const pending = getPendingExpenses(trip.id);
  if (pending.length === 0) return trip;

  const existingIds = new Set((trip.expenses || []).map((e) => e.id));
  const missingFromServer = pending
    .map((p) => p.expense)
    .filter((exp) => !existingIds.has(exp.id));

  if (missingFromServer.length === 0) return trip;

  return {
    ...trip,
    expenses: [...missingFromServer, ...(trip.expenses || [])],
  };
}

let isFlushing = false;

/**
 * Flushes queued offline expenses to Supabase using idempotent upsert.
 * Returns the list of expenses that were successfully synced.
 */
export async function flushPendingExpenses(
  tripId?: string,
  onSynced?: (expense: Expense) => void
): Promise<{ synced: Expense[]; remaining: number }> {
  if (typeof window === 'undefined' || !navigator.onLine) {
    return { synced: [], remaining: getPendingExpenses(tripId).length };
  }
  if (isFlushing) {
    return { synced: [], remaining: getPendingExpenses(tripId).length };
  }

  isFlushing = true;
  const synced: Expense[] = [];

  try {
    const queue = readQueue();
    const targets = tripId ? queue.filter((item) => item.tripId === tripId) : queue;

    for (const item of targets) {
      try {
        const ok = await upsertExpenseToSupabase(item.expense);
        if (ok) {
          removePendingExpense(item.id);
          synced.push(item.expense);
          if (onSynced) {
            onSynced(item.expense);
          }
        }
      } catch (err) {
        console.warn('Offline sync failed for expense, keeping in queue:', item.id, err);
      }
    }
  } finally {
    isFlushing = false;
  }

  return {
    synced,
    remaining: getPendingExpenses(tripId).length,
  };
}
