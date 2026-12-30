'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Wallet, Receipt, Scale, QrCode, Users, Plus, Sparkles, Share2,
  Trash2, Calendar, MapPin, CheckCircle2, ArrowRight, TrendingDown,
  RotateCcw, Database, Cloud, CloudOff, Settings, LogOut, Shield,
  Briefcase, Bell, ChevronDown, Menu, X, Compass, Edit2, User,
  TrendingUp, FileText, KeyRound, ExternalLink, Download,
  Mail, Loader2, Check, WifiOff, RefreshCw,
} from 'lucide-react';
import { Trip, Expense, PaymentCapture, SettlementTransfer, Category, Member, AppSession } from '@/types';
import { INITIAL_TRIP } from '@/lib/mockData';
import { formatMoney, getCurrencySymbol } from '@/lib/currency';
import { AddExpenseModal } from '@/components/AddExpenseModal';
import { SettleUpTab } from '@/components/SettleUpTab';
import { QRCodeModal } from '@/components/QRCodeModal';
import { PortalLoginQrModal } from '@/components/PortalLoginQrModal';
import { PdfPrintOptionModal } from '@/components/PdfPrintOptionModal';
import { WhatsAppExportModal } from '@/components/WhatsAppExportModal';
import { TripSettingsModal } from '@/components/TripSettingsModal';
import { TripGroupMembersModal } from '@/components/TripGroupMembersModal';
import { ChangePasswordModal } from '@/components/ChangePasswordModal';
import { LoginScreen } from '@/components/LoginScreen';
import { MemberView } from '@/components/MemberView';
import { TripHubTab } from '@/components/TripHubTab';
import { calculateMemberBalances, simplifyDebts, isExpensePersonal } from '@/lib/calculations';
import { isSupabaseConfigured } from '@/lib/supabase';
import { getSession, saveSession, clearSession } from '@/lib/session';
import {
  generateExpenseInvoicePdf,
  generateOverallTripReportPdf,
  generateThermalExpenseInvoicePdf,
  generateThermalOverallTripReportPdf,
} from '@/lib/pdfReceipt';
import {
  fetchTripFromSupabase, seedTripToSupabase, insertExpenseToSupabase,
  upsertExpenseToSupabase, deleteExpenseFromSupabase, insertPaymentToSupabase, saveSettlementToSupabase,
  syncAllSettlementsToSupabase,
  subscribeToTripRealtime, updateTripInSupabase, clearTripExpensesAndPayments,
  fetchLatestTripFromSupabase, deleteTripFromSupabase, wipeAllDatabaseAndStorage,
  findTripByCodeOrId,
} from '@/lib/tripService';
import {
  enqueuePendingExpense,
  getPendingExpenses,
  mergeTripWithPendingExpenses,
  flushPendingExpenses,
} from '@/lib/offlineSync';

const CATEGORY_ICONS: Record<Category, string> = {
  food: '🍽️', stay: '🏨', travel: '🚕', fuel: '⛽',
  activities: '⛷️', drinks: '🍻', groceries: '🛒', misc: '✨',
};

type TabKey = 'my_view' | 'expenses' | 'settle' | 'members' | 'hub';

export default function TripFinancePortal() {
  const [trip, setTrip] = useState<Trip>(INITIAL_TRIP);
  const [session, setSession] = useState<AppSession | null>(null);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<TabKey>('my_view');
  const [isAddExpenseOpen, setIsAddExpenseOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isGroupMembersOpen, setIsGroupMembersOpen] = useState(false);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [sendingEmailExpenseId, setSendingEmailExpenseId] = useState<string | null>(null);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [isCloudSyncing, setIsCloudSyncing] = useState(false);
  const [customQrModal, setCustomQrModal] = useState<{
    payeeUpi: string; payeeName: string; amount?: number; note?: string;
  } | null>(null);
  const [copiedTripCode, setCopiedTripCode] = useState(false);
  const [isPortalQrOpen, setIsPortalQrOpen] = useState(false);
  const [billsPdfModalTarget, setBillsPdfModalTarget] = useState<
    | { type: 'overall' }
    | { type: 'expense'; expense: Expense }
    | null
  >(null);
  const [isOnline, setIsOnline] = useState(true);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [isSyncingOffline, setIsSyncingOffline] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const hasSupabase = isSupabaseConfigured();

  // Automatically sync theme with device/system preferences (Light / Dark / Night mode)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const applyTheme = (matches: boolean) => {
      if (matches) {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
    };
    applyTheme(mq.matches);
    const handler = (e: MediaQueryListEvent) => applyTheme(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  // Active member (every member is equal; fallback to first member if session member desynced)
  const currentMember = session
    ? (trip.members.find((m) => m.id === session.memberId) || trip.members[0] || null)
    : (trip.members[0] || null);

  // Check if current user is the designated Trip Manager / Finance Manager
  const isTripManager = Boolean(
    currentMember &&
    (currentMember.id === trip.financeLeadId ||
     currentMember.isFinanceLead ||
     currentMember.role === 'finance_manager' ||
     currentMember.role === 'trip_manager' ||
     currentMember.name.toLowerCase().includes('yagnish'))
  );
  const isOrganizer = isTripManager;

  // ── Load session on mount ──
  useEffect(() => {
    const s = getSession();
    if (s && trip.members.length > 0 && !trip.members.some((m) => m.id === s.memberId)) {
      clearSession();
      setSession(null);
    } else {
      setSession(s);
    }
    setSessionChecked(true);
    if (s?.isFirstLogin && s.memberId) {
      const isCustomInStorage = typeof window !== 'undefined' && localStorage.getItem('pwd_custom_' + s.memberId) === 'true';
      if (!isCustomInStorage) {
        setIsChangePasswordOpen(true);
      }
    }
  }, [trip.members]);

  const handleLoggedIn = () => {
    const s = getSession();
    setSession(s);
    setActiveTab('my_view');
    if (s?.isFirstLogin && s.memberId) {
      const isCustomInStorage = typeof window !== 'undefined' && localStorage.getItem('pwd_custom_' + s.memberId) === 'true';
      if (!isCustomInStorage) {
        setIsChangePasswordOpen(true);
      }
    }
  };

  const handleSaveNewPassword = (newPassword: string) => {
    if (!currentMember) return;
    const cleanPass = newPassword.trim();
    if (typeof window !== 'undefined') {
      localStorage.setItem('pwd_custom_' + currentMember.id, 'true');
    }
    const updatedMembers = trip.members.map((m) =>
      m.id === currentMember.id
        ? { ...m, password: cleanPass, hasChangedPassword: true }
        : m
    );
    const updatedTrip = { ...trip, members: updatedMembers };
    saveTripState(updatedTrip);

    if (session) {
      const updatedSession = { ...session, isFirstLogin: false };
      saveSession(updatedSession);
      setSession(updatedSession);
    }
  };

  // Respect chosen Finance Manager / Lead if valid, otherwise default to Yagnish or first member
  const normalizeFinanceLead = (t: Trip): Trip => {
    if (!t.members || t.members.length === 0) return t;
    const existingLead =
      (t.financeLeadId ? t.members.find((m) => m.id === t.financeLeadId) : undefined) ||
      t.members.find((m) => m.isFinanceLead || m.role === 'finance_manager');
    const yagnish = t.members.find((m) => m.name.toLowerCase().includes('yagnish'));
    const targetLeadId = existingLead ? existingLead.id : (yagnish ? yagnish.id : t.members[0]?.id);

    const updatedMembers = t.members.map((m) => {
      const isLead = m.id === targetLeadId;
      return {
        ...m,
        isFinanceLead: isLead,
        role: isLead ? ('finance_manager' as const) : m.role === 'finance_manager' ? ('member' as const) : m.role,
      };
    });

    // Clean out only the original dummy preseeded entries so user data is never lost
    const DUMMY_IDS = new Set([
      'act-1-1', 'act-1-2', 'act-1-3', 'act-1-4',
      'act-2-1', 'act-2-2', 'act-2-3',
      'act-3-1', 'act-3-2', 'act-3-3',
    ]);
    const cleanItinerary = (t.itineraryDays || []).filter(
      (d) => !d.activities?.some((a) => DUMMY_IDS.has(a.id))
    );
    const cleanTickets = (t.transportTickets || []).filter(
      (tk) => tk.id !== 'ticket-1' && tk.id !== 'ticket-2'
    );
    const cleanCab = t.cabLogistics?.driverName === 'Ramesh Pradhan' ? undefined : t.cabLogistics;

    return {
      ...t,
      financeLeadId: targetLeadId,
      members: updatedMembers,
      itineraryDays: cleanItinerary,
      transportTickets: cleanTickets,
      cabLogistics: cleanCab,
    };
  };

  // ── Load trip data (with offline cache fallback & pending-bill preservation) ──
  const loadTripData = useCallback(async (targetTripId?: string) => {
    try { localStorage.removeItem('trip_split_data_v2'); } catch {}

    let reqId = targetTripId;
    if (!reqId && typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      reqId = params.get('trip') || params.get('code') || undefined;
    }
    if (!reqId && typeof window !== 'undefined') {
      reqId = localStorage.getItem('active_trip_id') || undefined;
    }

    const loadCachedTrip = (fallbackId?: string): boolean => {
      try {
        const cachedRaw =
          (fallbackId ? localStorage.getItem(`trip_portal_${fallbackId}`) : null) ||
          localStorage.getItem('trip_portal_clean_v1');
        if (cachedRaw) {
          const cached = mergeTripWithPendingExpenses(normalizeFinanceLead(JSON.parse(cachedRaw)));
          setTrip(cached);
          setPendingSyncCount(getPendingExpenses(cached.id).length);
          return true;
        }
      } catch (e) {
        console.warn('Cached trip load warning:', e);
      }
      return false;
    };

    const onlineNow = typeof navigator === 'undefined' ? true : navigator.onLine;

    if (hasSupabase && onlineNow) {
      setIsCloudSyncing(true);
      try {
        // Flush any queued offline bills BEFORE overwriting local state from Supabase
        await flushPendingExpenses(reqId);

        let cloudTrip = reqId ? await fetchTripFromSupabase(reqId) : null;
        if (!cloudTrip && reqId) {
          cloudTrip = await findTripByCodeOrId(reqId);
        }
        if (!cloudTrip) {
          cloudTrip = await fetchLatestTripFromSupabase();
        }

        if (cloudTrip) {
          let normalized = normalizeFinanceLead(cloudTrip);

          // Safeguard: Preserve hotelBookings and faqs from local cache if cloud returned empty
          try {
            const localSaved =
              localStorage.getItem(`trip_portal_${normalized.id}`) ||
              localStorage.getItem('trip_portal_clean_v1');
            if (localSaved) {
              const parsed = JSON.parse(localSaved);
              if ((!normalized.hotelBookings || normalized.hotelBookings.length === 0) && parsed.hotelBookings?.length > 0) {
                normalized.hotelBookings = parsed.hotelBookings;
              }
              if ((!normalized.faqs || normalized.faqs.length === 0) && parsed.faqs?.length > 0) {
                normalized.faqs = parsed.faqs;
              }
            }
          } catch {}

          normalized = mergeTripWithPendingExpenses(normalized);
          setTrip(normalized);
          setPendingSyncCount(getPendingExpenses(normalized.id).length);

          const curSession = getSession();
          if (curSession && !normalized.members.some((m) => m.id === curSession.memberId)) {
            clearSession();
            setSession(null);
          }
          try {
            const cleanForStorage = sanitizeForLocalStorage(normalized);
            localStorage.setItem('active_trip_id', normalized.id);
            localStorage.setItem(`trip_portal_${normalized.id}`, JSON.stringify(cleanForStorage));
            localStorage.setItem('trip_portal_clean_v1', JSON.stringify(cleanForStorage));
          } catch {}
        } else if (!loadCachedTrip(reqId)) {
          try {
            if (reqId) localStorage.removeItem(`trip_portal_${reqId}`);
            localStorage.removeItem('active_trip_id');
            localStorage.removeItem('trip_portal_clean_v1');
            clearSession();
          } catch {}
          setSession(null);
          setTrip(INITIAL_TRIP);
        }
      } catch (err) {
        console.warn('Cloud fetch failed, falling back to offline cache:', err);
        if (!loadCachedTrip(reqId)) {
          setTrip(normalizeFinanceLead(INITIAL_TRIP));
        }
      }
      setIsCloudSyncing(false);
    } else {
      if (!loadCachedTrip(reqId)) {
        setTrip(normalizeFinanceLead(INITIAL_TRIP));
      }
    }
    setIsInitialLoading(false);
  }, [hasSupabase]);

  useEffect(() => {
    loadTripData();
    if (hasSupabase && trip.id) {
      const unsubscribe = subscribeToTripRealtime(trip.id, () => loadTripData(trip.id));
      return () => unsubscribe();
    }
  }, [loadTripData, hasSupabase, trip.id]);

  // ── Helper to keep localStorage lean and prevent 5MB QuotaExceededError ──
  const sanitizeForLocalStorage = (t: Trip): Trip => {
    return {
      ...t,
      transportTickets: (t.transportTickets || []).map((tk) => {
        if (tk.ticketPdfUrl && tk.ticketPdfUrl.length > 100000) {
          return { ...tk, ticketPdfUrl: undefined, hasPdf: true };
        }
        return tk;
      }),
      hotelBookings: (t.hotelBookings || []).map((h) => {
        if (h.voucherPdfUrl && h.voucherPdfUrl.length > 100000) {
          return { ...h, voucherPdfUrl: undefined, hasVoucher: true };
        }
        return h;
      }),
    };
  };

  // ── Save trip ──
  const saveTripState = (updated: Trip) => {
    const normalized = normalizeFinanceLead(updated);
    setTrip(normalized);
    try {
      const cleanForStorage = sanitizeForLocalStorage(normalized);
      localStorage.setItem(`trip_portal_${normalized.id}`, JSON.stringify(cleanForStorage));
      localStorage.setItem('trip_portal_clean_v1', JSON.stringify(cleanForStorage));
      localStorage.setItem('active_trip_id', normalized.id);
    } catch (e) {
      console.warn('LocalStorage save warning:', e);
    }
    if (hasSupabase) {
      updateTripInSupabase(normalized).catch((err) => console.error('Cloud sync error:', err));
    }
  };

  const totalTripSpend = trip.expenses.reduce((sum, e) => sum + e.amount, 0);
  const totalGroupSpend = trip.expenses.filter((e) => !isExpensePersonal(e)).reduce((sum, e) => sum + e.amount, 0);
  const totalPersonalSpend = trip.expenses.filter((e) => isExpensePersonal(e)).reduce((sum, e) => sum + e.amount, 0);
  const myPersonalSpend = trip.expenses
    .filter((e) => isExpensePersonal(e) && (e.paidBy === currentMember?.id || e.splits.some((s) => s.memberId === currentMember?.id)))
    .reduce((sum, e) => sum + e.amount, 0);

  // ── Shared Group Bills Filter for Trip Bills tab ──
  // Personal expenses are shown only in each member's Overview (MemberView) & Personal Statement PDF.
  const visibleExpenses = trip.expenses.filter((exp) => !isExpensePersonal(exp));

  // ── Email Dispatch Helper for Bills (Sent to all members with personalized share & balance) ──
  const sendBillNotificationEmail = async (
    exp: Expense,
    isResend = false,
    tripOverride?: Trip
  ): Promise<boolean> => {
    try {
      const activeTrip = tripOverride || trip;
      const paidByName =
        exp.paidBy === 'POT'
          ? 'Trip Pot (Common Pool)'
          : activeTrip.members.find((m) => m.id === exp.paidBy)?.name || 'Trip Member';

      // Collect all configured member emails
      const memberEmails = activeTrip.members
        .map((m) => m.email?.trim())
        .filter((em): em is string => Boolean(em && em.includes('@')));

      const uniqueRecipients = Array.from(new Set(memberEmails));

      const splitsWithNames = (exp.splits || []).map((s) => {
        const member = activeTrip.members.find((m) => m.id === s.memberId);
        return {
          name: member?.name || 'Member',
          email: member?.email?.trim(),
          amount: s.amount,
        };
      });

      const balances = calculateMemberBalances(activeTrip);
      const pendingTransfers = simplifyDebts(balances);
      const memberSummaries = activeTrip.members
        .filter((m) => Boolean(m.email?.trim() && m.email.includes('@')))
        .map((m) => {
          const bal = balances.find((b) => b.member.id === m.id);
          const myPending = pendingTransfers
            .filter((t) => t.fromMemberId === m.id)
            .map((t) => ({
              toName: activeTrip.members.find((mem) => mem.id === t.toMemberId)?.name || 'Member',
              amount: t.amount,
            }));
          const totalPendingDue = Math.round(myPending.reduce((sum, p) => sum + p.amount, 0) * 100) / 100;
          return {
            name: m.name,
            email: m.email!.trim(),
            totalPendingDue,
            pendingPayees: myPending,
            netBalance: bal?.netBalance ?? 0,
          };
        });

      // Generate the official PDF Invoice & Split Voucher to attach with the email
      let pdfBase64: string | undefined;
      let pdfFileName: string | undefined;
      try {
        const doc = generateExpenseInvoicePdf(activeTrip, exp, currentMember || undefined);
        const dataUri = doc.output('datauristring');
        pdfBase64 = dataUri.includes('base64,') ? dataUri.split('base64,')[1] : dataUri;
        const invoiceNumber = `INV-${(activeTrip.inviteCode || 'TRIP').toUpperCase()}-${exp.id.slice(-6).toUpperCase()}`;
        const cleanTitle = exp.title.replace(/[^a-zA-Z0-9]/g, '_');
        pdfFileName = `${invoiceNumber}_${cleanTitle}.pdf`;
      } catch (pdfErr) {
        console.warn('PDF invoice generation for email attachment error:', pdfErr);
      }

      const isPersonal = isExpensePersonal(exp);
      // Personal bills are strictly private: only email the person who logged it as their private invoice. Never broadcast to others!
      const targetRecipients = isPersonal
        ? activeTrip.members
            .filter((m) => m.id === exp.paidBy)
            .map((m) => m.email?.trim())
            .filter((em): em is string => Boolean(em && em.includes('@')))
        : uniqueRecipients;

      const res = await fetch('/api/send-bill-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tripName: activeTrip.name,
          destination: activeTrip.destination,
          billTitle: exp.title,
          category: exp.category,
          amount: exp.amount,
          currency: activeTrip.currency || 'INR',
          paidByName,
          paidAt: exp.paidAt,
          notes: exp.notes,
          isPersonal,
          recipients: targetRecipients,
          splits: splitsWithNames,
          memberSummaries: isPersonal ? undefined : memberSummaries,
          portalUrl: typeof window !== 'undefined' ? window.location.origin : undefined,
          isResend,
          pdfBase64,
          pdfFileName,
        }),
      });

      const data = await res.json();
      if (data.success) {
        if (isResend) {
          const list = data.sentTo && data.sentTo.length > 0 ? data.sentTo.join(', ') : 'All registered members';
          alert(`✅ Bill email successfully resent to all friends:\n${list}`);
        }
        return true;
      } else if (data.skipped) {
        if (isResend) {
          alert(`⚠️ Notice: ${data.message}`);
        }
        return false;
      } else {
        if (isResend) {
          alert(`❌ Failed to send email: ${data.error || 'Server error'}`);
        }
        return false;
      }
    } catch (e: any) {
      console.warn('Bill email notification caught error:', e);
      if (isResend) {
        alert(`❌ Email dispatch error: ${e?.message || e}`);
      }
      return false;
    }
  };

  const handleResendBillEmail = async (exp: Expense) => {
    if (!isTripManager) {
      alert('Only the designated Trip Manager / Finance Manager can resend bill emails.');
      return;
    }
    setSendingEmailExpenseId(exp.id);
    await sendBillNotificationEmail(exp, true);
    setSendingEmailExpenseId(null);
  };

  // ── Handlers ──
  const syncOfflineQueue = useCallback(async () => {
    if (!hasSupabase || typeof navigator === 'undefined' || !navigator.onLine) return;
    const pendingBefore = getPendingExpenses(trip.id);
    if (pendingBefore.length === 0) {
      setPendingSyncCount(0);
      return;
    }

    setIsSyncingOffline(true);
    try {
      const { synced, remaining } = await flushPendingExpenses(trip.id, (exp) => {
        sendBillNotificationEmail(exp, false, trip).catch((err) =>
          console.warn('Synced offline bill email warning:', err)
        );
      });
      setPendingSyncCount(remaining);
      if (synced.length > 0) {
        await loadTripData(trip.id);
      }
    } finally {
      setIsSyncingOffline(false);
    }
  }, [hasSupabase, trip, loadTripData]);

  // Register PWA Service Worker & online/offline listeners
  useEffect(() => {
    if (typeof window === 'undefined') return;
    setIsOnline(navigator.onLine);
    setPendingSyncCount(getPendingExpenses(trip.id).length);

    let swRegistration: ServiceWorkerRegistration | null = null;
    const hadController = Boolean('serviceWorker' in navigator && navigator.serviceWorker.controller);
    let reloadedForSw = false;

    const handleControllerChange = () => {
      if (hadController && !reloadedForSw) {
        reloadedForSw = true;
        window.location.reload();
      }
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
      navigator.serviceWorker
        .register('/sw.js', { updateViaCache: 'none' })
        .then((reg) => {
          swRegistration = reg;
          reg.update().catch(() => {});
        })
        .catch((err) => console.warn('Service worker registration skipped:', err));
    }

    const handleOnline = () => {
      setIsOnline(true);
      syncOfflineQueue();
      swRegistration?.update().catch(() => {});
    };
    const handleOffline = () => setIsOnline(false);
    const handleResume = () => {
      const onlineNow = navigator.onLine;
      setIsOnline(onlineNow);
      if (onlineNow) {
        swRegistration?.update().catch(() => {});
        if (getPendingExpenses(trip.id).length > 0) {
          syncOfflineQueue();
        }
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        handleResume();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', handleResume);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      }
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', handleResume);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [trip.id, syncOfflineQueue]);

  // Automatically sync whenever device is online and queued offline bills exist
  useEffect(() => {
    if (isOnline && pendingSyncCount > 0 && !isSyncingOffline) {
      syncOfflineQueue();
    }
  }, [isOnline, pendingSyncCount, isSyncingOffline, syncOfflineQueue]);

  const handleAddExpense = async (newExp: Expense) => {
    const expWithTrip = { ...newExp, tripId: trip.id };
    const updated = { ...trip, expenses: [expWithTrip, ...trip.expenses] };
    saveTripState(updated);

    const onlineNow = typeof navigator === 'undefined' ? true : navigator.onLine;
    if (hasSupabase && onlineNow) {
      try {
        const ok = await insertExpenseToSupabase(expWithTrip);
        if (ok) {
          sendBillNotificationEmail(expWithTrip, false, updated).catch((err) =>
            console.warn('Auto bill email dispatch error:', err)
          );
          return;
        }
      } catch (err) {
        console.warn('Online expense insert failed, queueing offline:', err);
      }
    }

    // Offline or network failure: persist in localStorage queue until back online
    enqueuePendingExpense(trip.id, expWithTrip);
    setPendingSyncCount(getPendingExpenses(trip.id).length);
  };

  const handleUpdateExpense = async (updatedExp: Expense) => {
    if (hasSupabase && typeof navigator !== 'undefined' && !navigator.onLine) {
      alert('You are offline. Please reconnect to edit existing bills so group balances stay in sync.');
      return;
    }
    const isOwnPersonal =
      isExpensePersonal(updatedExp) &&
      (updatedExp.paidBy === currentMember?.id ||
        updatedExp.splits.some((s) => s.memberId === currentMember?.id));

    if (!isTripManager && !isOwnPersonal) {
      alert('Only the designated Trip Manager can modify shared group expenses.');
      return;
    }
    const updated = {
      ...trip,
      expenses: trip.expenses.map((e) => (e.id === updatedExp.id ? updatedExp : e)),
    };
    saveTripState(updated);
    if (hasSupabase) await upsertExpenseToSupabase(updatedExp);
    setEditingExpense(null);
  };

  const handleDeleteExpense = async (id: string) => {
    if (hasSupabase && typeof navigator !== 'undefined' && !navigator.onLine) {
      alert('You are offline. Please reconnect to delete bills so group balances stay in sync.');
      return;
    }
    const target = trip.expenses.find((e) => e.id === id);
    const isOwnPersonal = Boolean(
      target &&
        isExpensePersonal(target) &&
        (target.paidBy === currentMember?.id ||
          target.splits.some((s) => s.memberId === currentMember?.id))
    );

    if (!isTripManager && !isOwnPersonal) {
      alert('Only the designated Trip Manager can delete shared group expenses.');
      return;
    }
    const confirmMsg = isOwnPersonal
      ? 'Delete your personal expense? Your private personal spend will update immediately.'
      : 'Delete this bill? Settlements and balances will automatically recalculate.';

    if (confirm(confirmMsg)) {
      const updated = { ...trip, expenses: trip.expenses.filter((e) => e.id !== id) };
      saveTripState(updated);
      if (hasSupabase) await deleteExpenseFromSupabase(id);
    }
  };

  const handleUpdateSettlement = async (updatedSettlements: SettlementTransfer[]) => {
    if (hasSupabase && typeof navigator !== 'undefined' && !navigator.onLine) {
      alert('You are offline. Please reconnect to confirm or undo settlements so everyone stays in sync.');
      return;
    }
    const updated = { ...trip, settlements: updatedSettlements };
    saveTripState(updated);
    if (hasSupabase) {
      await syncAllSettlementsToSupabase(trip.id, updatedSettlements);
    }
  };

  const handleSaveTripSettings = async (updatedTrip: Trip) => {
    if (!isTripManager) {
      alert('Only the designated Trip Manager can modify trip settings.');
      return;
    }
    saveTripState(updatedTrip);
    if (hasSupabase) await updateTripInSupabase(updatedTrip);
  };

  const handleClearAllData = async () => {
    if (!isTripManager) {
      alert('Only the designated Trip Manager can clear trip data.');
      return;
    }
    if (confirm('Clear all bills and settlements to start fresh from 0? Member list will be preserved.')) {
      const freshTrip: Trip = { ...trip, expenses: [], payments: [], settlements: [], collectionRounds: [] };
      saveTripState(freshTrip);
      if (hasSupabase) await clearTripExpensesAndPayments(trip.id);
      setIsSettingsOpen(false);
    }
  };

  const handleDeleteTrip = async () => {
    if (!isTripManager) {
      alert('Only the designated Trip Manager can delete the trip.');
      return;
    }
    if (confirm(`Permanently delete "${trip.name}" and all data? You will return to the Create Trip screen.`)) {
      if (hasSupabase) {
        await deleteTripFromSupabase(trip.id);
      }
      try {
        localStorage.removeItem(`trip_portal_${trip.id}`);
        localStorage.removeItem('active_trip_id');
        localStorage.removeItem('trip_portal_clean_v1');
        clearSession();
      } catch {}
      setSession(null);
      setTrip(INITIAL_TRIP);
      setIsSettingsOpen(false);
    }
  };

  const handleLogout = () => {
    clearSession();
    setSession(null);
    setActiveTab('my_view');
  };

  const handleUpdateMemberUpi = (payeeName: string, newUpi: string) => {
    const cleanUpi = newUpi.trim();
    const updatedMembers = trip.members.map((m) =>
      m.name.toLowerCase() === payeeName.toLowerCase() || m.id === payeeName
        ? { ...m, upiId: cleanUpi }
        : m
    );
    const updatedTrip = { ...trip, members: updatedMembers };
    saveTripState(updatedTrip);
    if (customQrModal) {
      setCustomQrModal({ ...customQrModal, payeeUpi: cleanUpi });
    }
  };

  const TAB_ORDER: TabKey[] = ['my_view', 'expenses', 'settle', 'members', 'hub'];

  const handleMainTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if (
      isAddExpenseOpen ||
      isExportOpen ||
      isSettingsOpen ||
      isGroupMembersOpen ||
      isChangePasswordOpen ||
      Boolean(customQrModal)
    ) {
      touchStartRef.current = null;
      return;
    }
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [data-no-swipe], .overflow-x-auto')) {
      touchStartRef.current = null;
      return;
    }
    const touch = e.touches[0];
    if (touch) {
      touchStartRef.current = { x: touch.clientX, y: touch.clientY };
    }
  };

  const handleMainTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start) return;

    const touch = e.changedTouches[0];
    if (!touch) return;

    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;

    // Require clear horizontal swipe (>65px and >1.6x vertical delta)
    if (Math.abs(dx) < 65 || Math.abs(dx) < Math.abs(dy) * 1.6) return;

    const currentIdx = TAB_ORDER.indexOf(activeTab);
    if (currentIdx === -1) return;

    if (dx < 0 && currentIdx < TAB_ORDER.length - 1) {
      setActiveTab(TAB_ORDER[currentIdx + 1]);
    } else if (dx > 0 && currentIdx > 0) {
      setActiveTab(TAB_ORDER[currentIdx - 1]);
    }
  };

  // ── Universal Tabs (Identical for ALL members) ──
  const allTabs: { key: TabKey; label: string; mobileLabel: string; icon: React.ReactNode; count?: number }[] = [
    { key: 'my_view', label: 'Overview', mobileLabel: 'Overview', icon: <User className="h-4 w-4" /> },
    { key: 'expenses', label: 'Trip Bills', mobileLabel: 'Bills', icon: <Receipt className="h-4 w-4" />, count: visibleExpenses.length },
    { key: 'settle', label: 'Settle Up', mobileLabel: 'Settle Up', icon: <Scale className="h-4 w-4 text-emerald-500" /> },
    { key: 'members', label: 'Friends', mobileLabel: 'Friends', icon: <Users className="h-4 w-4" />, count: trip.members.length },
    { key: 'hub', label: 'Trip Hub', mobileLabel: 'Trip Hub', icon: <Compass className="h-4 w-4 text-cyan-500" /> },
  ];

  if (!sessionChecked || isInitialLoading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950 flex flex-col items-center justify-center p-4">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-emerald-500 border-t-transparent mb-3 shadow-lg" />
        <p className="text-xs text-slate-400 font-medium tracking-wide">Loading trip portal...</p>
      </div>
    );
  }

  if (!session) {
    return (
      <LoginScreen
        trip={trip}
        onLoggedIn={handleLoggedIn}
        onUpdateTrip={saveTripState}
        onSelectTrip={(id) => loadTripData(id)}
      />
    );
  }

  const currencySymbol = getCurrencySymbol(trip.currency);
  const balances = calculateMemberBalances(trip);

  return (
    <div className="min-h-screen ambient-glow-bg text-slate-900 dark:text-slate-100 transition-colors flex flex-col font-sans">
      {/* ── TOP NAVBAR ── */}
      <header className="relative z-30 glass-panel border-b border-slate-200/70 dark:border-slate-800/70 shadow-xs">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-3 py-2.5 sm:px-6 sm:py-3">
          {/* Brand & Trip Info */}
          <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
            <div className="flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-2xl bg-gradient-to-tr from-emerald-600 via-teal-500 to-cyan-500 text-white shadow-md shadow-emerald-500/20 font-black text-base sm:text-lg flex-shrink-0 ring-1 ring-emerald-500/30">
              {currencySymbol}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                <h1 className="text-sm sm:text-base font-black text-slate-900 dark:text-white tracking-tight truncate max-w-[140px] sm:max-w-none">
                  {trip.name}
                </h1>
                {trip.inviteCode && (
                  <button
                    onClick={() => {
                      const appUrl = typeof window !== 'undefined' ? `${window.location.origin}?trip=${trip.id}` : '';
                      navigator.clipboard.writeText(appUrl || trip.inviteCode!);
                      setCopiedTripCode(true);
                      setTimeout(() => setCopiedTripCode(false), 2000);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/90 dark:hover:bg-slate-700/90 px-2.5 py-0.5 text-[10px] font-mono font-bold text-slate-700 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700 transition-all shadow-2xs active:scale-95 flex-shrink-0 touch-manipulation min-h-[26px]"
                    title="Click to copy trip invite link"
                  >
                    <span className="text-slate-400 font-normal">Code:</span>
                    <strong className="text-emerald-600 dark:text-emerald-400">{trip.inviteCode}</strong>
                    {copiedTripCode ? (
                      <span className="text-emerald-600 dark:text-emerald-400 font-black text-[9px] flex items-center gap-0.5">
                        <Check className="h-2.5 w-2.5" /> Copied!
                      </span>
                    ) : (
                      <Share2 className="h-2.5 w-2.5 text-slate-400" />
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsPortalQrOpen(true)}
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/60 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/80 transition-all shadow-2xs active:scale-95 flex-shrink-0 touch-manipulation min-h-[26px]"
                  title="Show Portal Login QR for friends to scan"
                >
                  <QrCode className="h-3 w-3" />
                  <span className="hidden sm:inline">Portal QR</span>
                </button>
                {hasSupabase ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[9px] font-extrabold text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                    <Cloud className="h-2.5 w-2.5" /> Live
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[9px] font-extrabold text-amber-700 dark:text-amber-400 border border-amber-500/20">
                    <CloudOff className="h-2.5 w-2.5" /> Offline
                  </span>
                )}
              </div>
              <p className="text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5 truncate font-medium">
                <MapPin className="h-3 w-3 text-emerald-500 flex-shrink-0" />
                <span className="truncate">{trip.destination} • {trip.members.length} friends • Currency: {trip.currency || 'INR'} ({currencySymbol})</span>
              </p>
            </div>
          </div>

          {/* Right Action Bar: Ultra-clean & Professional */}
          <div className="flex items-center gap-2 relative flex-shrink-0">
            {/* User Identity & Menu Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
                className="flex items-center gap-2 rounded-2xl glass-card hover:border-slate-300 dark:hover:border-slate-600 p-1 sm:p-1.5 sm:pr-2.5 transition-all touch-manipulation shadow-2xs"
              >
                <div className={`flex h-8 w-8 items-center justify-center rounded-xl text-white text-xs font-black shadow-xs flex-shrink-0 ${currentMember?.avatarColor || 'bg-slate-500'}`}>
                  {currentMember?.name.slice(0, 2).toUpperCase() || '??'}
                </div>
                <div className="text-left hidden sm:block">
                  <p className="text-xs font-bold text-slate-900 dark:text-white leading-tight truncate max-w-[110px]">
                    {currentMember?.name}
                  </p>
                  <p className="text-[10px] text-slate-400 font-mono">
                    @{currentMember?.loginId || 'member'}
                  </p>
                </div>
                <ChevronDown className={`h-3.5 w-3.5 text-slate-400 transition-transform duration-200 ${isUserMenuOpen ? 'rotate-180' : ''}`} />
              </button>

              {/* Modern User Dropdown Menu */}
              {isUserMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setIsUserMenuOpen(false)}
                  />
                  <div className="absolute right-0 top-full mt-2 w-56 max-w-[calc(100vw-1.5rem)] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-1.5 z-50 animate-in fade-in slide-in-from-top-2 duration-150">
                    <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800">
                      <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {currentMember?.name}
                      </p>
                      <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono truncate">
                        {currentMember?.upiId ? `UPI: ${currentMember.upiId}` : 'No UPI ID set'}
                      </p>
                    </div>

                    <div className="py-1 space-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setIsUserMenuOpen(false);
                          setIsExportOpen(true);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors text-left"
                      >
                        <Share2 className="h-4 w-4 text-emerald-500" />
                        <span>WhatsApp Summary</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setIsUserMenuOpen(false);
                          setIsGroupMembersOpen(true);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors text-left"
                      >
                        <Users className="h-4 w-4 text-sky-500" />
                        <span>Friends & Sign-Ins</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setIsUserMenuOpen(false);
                          setIsChangePasswordOpen(true);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors text-left"
                      >
                        <KeyRound className="h-4 w-4 text-amber-500" />
                        <span>Change Password</span>
                      </button>

                      {isTripManager && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsUserMenuOpen(false);
                            setIsSettingsOpen(true);
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors text-left"
                        >
                          <Settings className="h-4 w-4 text-slate-400" />
                          <span>Trip Settings</span>
                        </button>
                      )}
                    </div>

                    <div className="pt-1 border-t border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => {
                          setIsUserMenuOpen(false);
                          handleLogout();
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl transition-colors text-left"
                      >
                        <LogOut className="h-4 w-4" />
                        <span>Switch User / Sign Out</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Integrated Desktop & Tablet Navigation Bar */}
        <div className="hidden sm:block border-t border-slate-200/60 dark:border-slate-800/60 bg-white/50 dark:bg-slate-900/40 backdrop-blur-md">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-2">
            <nav className="flex space-x-1.5 p-1 rounded-2xl bg-slate-200/60 dark:bg-slate-800/60 border border-slate-300/40 dark:border-slate-700/40">
              {allTabs.map((tab) => {
                const isActive = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    onClick={() => setActiveTab(tab.key)}
                    className={`flex items-center gap-2 rounded-xl px-4 py-1.5 text-xs font-bold transition-all whitespace-nowrap active:scale-98 ${
                      isActive
                        ? 'bg-white text-slate-950 dark:bg-slate-950 dark:text-white shadow-xs font-black'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-white/40 dark:hover:bg-slate-700/40'
                    }`}
                  >
                    <span className={isActive ? 'text-emerald-500' : 'text-slate-400'}>
                      {tab.icon}
                    </span>
                    <span>{tab.label}</span>
                    {tab.count !== undefined && (
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                        isActive
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                          : 'bg-slate-300/60 dark:bg-slate-700/60 text-slate-600 dark:text-slate-300'
                      }`}>
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="hidden md:flex items-center gap-2.5">
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-800 dark:text-emerald-300 text-xs font-bold shadow-2xs">
                <span>💎 Total Spend:</span>
                <strong className="font-black text-slate-900 dark:text-white">{formatMoney(totalTripSpend, trip.currency)}</strong>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* ── MAIN CONTENT AREA ── */}
      <main
        key={activeTab}
        onTouchStart={handleMainTouchStart}
        onTouchEnd={handleMainTouchEnd}
        className="mx-auto max-w-6xl w-full overflow-x-clip px-3 sm:px-6 py-4 sm:py-6 space-y-5 sm:space-y-6 pb-28 sm:pb-8"
      >
        {/* ── OFFLINE / PENDING SYNC BANNER ── */}
        {(!isOnline || pendingSyncCount > 0) && (
          <div
            className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-xs ${
              !isOnline
                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                : 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-900 dark:text-sky-200'
            }`}
          >
            <div className="flex items-center gap-2">
              {!isOnline ? (
                <WifiOff className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
              ) : (
                <RefreshCw className={`h-4 w-4 text-sky-600 dark:text-sky-400 shrink-0 ${isSyncingOffline ? 'animate-spin' : ''}`} />
              )}
              <span className="font-semibold">
                {!isOnline
                  ? `Offline Mode — Viewing cached trip.${pendingSyncCount > 0 ? ` ${pendingSyncCount} bill(s) saved on device & will auto-sync when online.` : ' New bills will save locally & auto-sync when online.'}`
                  : `Network restored — syncing ${pendingSyncCount} offline bill(s) automatically...`}
              </span>
            </div>
          </div>
        )}

        {/* ── TAB 1: MY OVERVIEW & DUES ── */}
        {activeTab === 'my_view' && (currentMember || trip.members[0]) && (
          <MemberView
            trip={trip}
            currentMember={currentMember || trip.members[0]}
            onOpenQR={(payeeUpi, payeeName, amount, note) =>
              setCustomQrModal({ payeeUpi, payeeName, amount, note })
            }
            onUpdateSettlement={handleUpdateSettlement}
            onUpdateMemberUpi={(newUpi) => handleUpdateMemberUpi((currentMember || trip.members[0]).id, newUpi)}
            onOpenChangePassword={() => setIsChangePasswordOpen(true)}
            onOpenAddExpense={() => {
              setEditingExpense(null);
              setIsAddExpenseOpen(true);
            }}
            onDeleteExpense={handleDeleteExpense}
          />
        )}

        {/* ── TAB 2: TRIP BILLS & EXPENSE FEED ── */}
        {activeTab === 'expenses' && (
          <div className="space-y-4">
            {/* Clean Header */}
            <div className="flex items-center justify-between flex-wrap gap-3 pb-2 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                  Trip Bills
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Shared: <span className="font-semibold text-slate-800 dark:text-slate-200">{formatMoney(totalGroupSpend, trip.currency)}</span>{' '}
                  • {visibleExpenses.length} {visibleExpenses.length === 1 ? 'bill' : 'bills'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {visibleExpenses.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setBillsPdfModalTarget({ type: 'overall' })}
                    className="flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 px-3 py-2 text-xs font-semibold shadow-2xs transition-colors touch-manipulation min-h-[38px]"
                    title="Download or Print Trip Bills PDF (Normal A4 / Thermal)"
                  >
                    <Download className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                    <span className="hidden sm:inline">Export / Print PDF</span>
                  </button>
                )}

                <button
                  onClick={() => {
                    setEditingExpense(null);
                    setIsAddExpenseOpen(true);
                  }}
                  className="flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-white hover:bg-slate-800 dark:hover:bg-slate-100 text-white dark:text-slate-900 px-3.5 py-2 text-xs font-semibold shadow-2xs transition-colors touch-manipulation min-h-[38px]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Bill</span>
                </button>
              </div>
            </div>

            {/* Clean Ledger List */}
            <div className="space-y-2.5">
              {visibleExpenses.map((exp) => {
                const isPersonal = isExpensePersonal(exp);
                const payer = trip.members.find((m) => m.id === exp.paidBy) || { name: 'Friend', avatarColor: 'bg-slate-600' };
                const myShare = exp.splits.find((s) => s.memberId === currentMember?.id);
                const isMyPayment = exp.paidBy === currentMember?.id;

                return (
                  <div
                    key={exp.id}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-4 shadow-2xs hover:border-slate-300 dark:hover:border-slate-700 hover:-translate-y-0.5 hover:shadow-sm transition-all duration-200"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700/60 text-lg shrink-0 mt-0.5">
                          {CATEGORY_ICONS[exp.category] || '💸'}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                              {exp.title}
                            </h4>
                            {isPersonal && (
                              <span className="rounded-md bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200/80 dark:border-purple-800 px-1.5 py-0.5 text-[10px] font-semibold">
                                Personal
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                            <span>
                              Paid by{' '}
                              <span className={isMyPayment ? 'font-semibold text-slate-800 dark:text-slate-200' : 'font-medium text-slate-700 dark:text-slate-300'}>
                                {isMyPayment ? 'You' : payer.name}
                              </span>
                            </span>
                            <span>•</span>
                            {isPersonal ? (
                              <span className="text-purple-600 dark:text-purple-400 font-medium">Private solo spend</span>
                            ) : (
                              <>
                                <span>{exp.splits.length} split</span>
                                {myShare && (
                                  <>
                                    <span>•</span>
                                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                                      Your share {formatMoney(myShare.amount, trip.currency)}
                                    </span>
                                  </>
                                )}
                              </>
                            )}
                            <span>•</span>
                            <span className="font-mono text-[10px] text-slate-400">
                              {exp.paidAt?.includes('T')
                                ? new Date(exp.paidAt).toLocaleString('en-IN', {
                                    day: '2-digit',
                                    month: 'short',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })
                                : exp.paidAt}
                            </span>
                          </div>

                          {exp.notes && (
                            <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1 truncate">
                              {exp.notes}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span className="text-sm sm:text-base font-bold tabular-nums text-slate-900 dark:text-white">
                          {formatMoney(exp.amount, trip.currency)}
                        </span>
                      </div>
                    </div>

                    {/* Clean Compact Action Footer */}
                    <div className="flex items-center justify-end gap-1.5 mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setBillsPdfModalTarget({ type: 'expense', expense: exp })}
                        title="Download or Print Bill Receipt (Normal A4 / Thermal)"
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/80 px-2.5 py-1.5 text-[11px] font-semibold transition-colors touch-manipulation min-h-[32px]"
                      >
                        <FileText className="h-3 w-3 text-slate-500 dark:text-slate-400 shrink-0" />
                        <span>Invoice / Print</span>
                      </button>

                      {isTripManager && (
                        <button
                          type="button"
                          onClick={() => handleResendBillEmail(exp)}
                          disabled={sendingEmailExpenseId === exp.id}
                          title="Resend Bill Email Notification"
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/80 px-2.5 py-1.5 text-[11px] font-semibold transition-colors disabled:opacity-50 touch-manipulation min-h-[32px]"
                        >
                          {sendingEmailExpenseId === exp.id ? (
                            <Loader2 className="h-3 w-3 animate-spin text-slate-500 shrink-0" />
                          ) : (
                            <Mail className="h-3 w-3 text-slate-500 dark:text-slate-400 shrink-0" />
                          )}
                          <span>{sendingEmailExpenseId === exp.id ? 'Sending...' : 'Email'}</span>
                        </button>
                      )}

                      {(isTripManager || (isPersonal && isMyPayment)) && (
                        <>
                          <button
                            onClick={() => {
                              setEditingExpense(exp);
                              setIsAddExpenseOpen(true);
                            }}
                            title="Edit Bill"
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition-colors touch-manipulation min-h-[32px] min-w-[32px] flex items-center justify-center"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteExpense(exp.id)}
                            title="Delete Bill"
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 transition-colors touch-manipulation min-h-[32px] min-w-[32px] flex items-center justify-center"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}

              {visibleExpenses.length === 0 && (
                <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center bg-white dark:bg-slate-900 shadow-2xs space-y-3">
                  <div className="h-11 w-11 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center mx-auto">
                    <Receipt className="h-5 w-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">No trip bills logged yet</h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Add meals, stays, taxis, train tickets, or personal expenses.
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      setEditingExpense(null);
                      setIsAddExpenseOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-white hover:bg-slate-800 dark:hover:bg-slate-100 text-white dark:text-slate-900 px-4 py-2 text-xs font-semibold shadow-2xs transition-colors"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add First Bill</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── TAB 3: GROUP SETTLEMENT MATRIX ── */}
        {activeTab === 'settle' && (
          <SettleUpTab
            trip={trip}
            currentMember={currentMember}
            onUpdateSettlement={handleUpdateSettlement}
            onUpdateMemberUpi={handleUpdateMemberUpi}
          />
        )}

        {/* ── TAB 4: GROUP FRIENDS & BALANCES ── */}
        {activeTab === 'members' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-3 pb-2 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                  Friends ({trip.members.length})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isOrganizer
                    ? 'Roster, UPI details & individual balances'
                    : 'Trip roster & receiving UPI details'}
                </p>
              </div>
              {isOrganizer && (
                <button
                  onClick={() => setIsGroupMembersOpen(true)}
                  className="flex items-center gap-1.5 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-slate-900 px-3.5 py-2 text-xs font-semibold shadow-2xs hover:bg-slate-800 dark:hover:bg-slate-100 transition-colors touch-manipulation min-h-[38px]"
                >
                  <Users className="h-3.5 w-3.5" />
                  <span>Manage Friends</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {trip.members.map((member) => {
                const bal = balances.find((b) => b.member.id === member.id);
                const rawNet = bal?.netBalance || 0;
                const net = Math.abs(rawNet) <= 0.99 ? 0 : rawNet;
                const isMe = member.id === currentMember?.id;
                const canSeeFinancials = isOrganizer || isMe;

                return (
                  <div
                    key={member.id}
                    className={`rounded-2xl border p-4 shadow-2xs bg-white dark:bg-slate-900 hover:-translate-y-0.5 hover:shadow-sm transition-all duration-200 ${
                      isMe
                        ? 'border-emerald-500/50 dark:border-emerald-500/40'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`flex h-10 w-10 items-center justify-center rounded-xl text-white font-bold text-xs shrink-0 ${member.avatarColor}`}>
                          {member.name.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h4 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                              {member.name}
                            </h4>
                            {isMe && (
                              <span className="rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800 text-[10px] font-semibold px-1.5 py-0.5">
                                You
                              </span>
                            )}
                          </div>
                          <p className={`text-[11px] font-mono truncate mt-0.5 ${member.upiId ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-slate-400'}`}>
                            {member.upiId || 'No UPI ID set'}
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        {canSeeFinancials ? (
                          <>
                            <p className={`text-xs sm:text-sm font-bold tabular-nums ${
                              net > 0 ? 'text-emerald-600 dark:text-emerald-400' : net < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400'
                            }`}>
                              {net > 0 ? `+${formatMoney(net, trip.currency)}` : net < 0 ? `-${formatMoney(Math.abs(net), trip.currency)}` : 'Settled'}
                            </p>
                            <p className="text-[10px] text-slate-400">
                              {net > 0 ? 'gets back' : net < 0 ? 'owes' : 'even'}
                            </p>
                          </>
                        ) : (
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded-md">
                            Member
                          </span>
                        )}
                      </div>
                    </div>

                    {(canSeeFinancials || isOrganizer || isMe) && (
                      <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 text-[11px]">
                        {canSeeFinancials ? (
                          <span className="text-slate-500 dark:text-slate-400">
                            Paid: <strong className="text-slate-800 dark:text-slate-200 tabular-nums">{formatMoney(bal?.totalDirectPaid || 0, trip.currency)}</strong>
                          </span>
                        ) : (
                          <span />
                        )}

                        {(isOrganizer || isMe) && (
                          <button
                            type="button"
                            onClick={() => setIsGroupMembersOpen(true)}
                            className="inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-750 min-h-[30px] touch-manipulation"
                          >
                            {member.upiId ? (isMe ? 'Edit UPI' : 'Edit') : (isMe ? 'Set My UPI' : 'Set UPI')}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Category Spend Breakdown */}
            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-base font-bold text-slate-900 dark:text-white mb-4">Trip Category Breakdown</h3>
              <div className="space-y-3">
                {Object.entries(
                  trip.expenses.reduce((acc, curr) => {
                    acc[curr.category] = (acc[curr.category] || 0) + curr.amount;
                    return acc;
                  }, {} as Record<Category, number>)
                ).map(([cat, amount]) => {
                  const pct = totalTripSpend > 0 ? (amount / totalTripSpend) * 100 : 0;
                  return (
                    <div key={cat} className="space-y-1">
                      <div className="flex justify-between text-xs font-semibold">
                        <span className="capitalize flex items-center gap-1.5">
                          <span>{CATEGORY_ICONS[cat as Category] || '💸'}</span>
                          <span>{cat}</span>
                        </span>
                        <span className="text-slate-900 dark:text-white">
                          {formatMoney(amount, trip.currency)} ({pct.toFixed(0)}%)
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div className="h-full bg-emerald-500 rounded-full transition-all duration-500" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ── TAB 5: TRIP HUB (ITINERARY, COMMUTE, AWARDS, WRAPPED) ── */}
        {activeTab === 'hub' && (
          <TripHubTab
            trip={trip}
            currentMember={currentMember || trip.members[0]}
            isTripManager={isTripManager}
            onUpdateTrip={saveTripState}
          />
        )}
      </main>

      {/* ── MODALS ── */}
      <AddExpenseModal
        isOpen={isAddExpenseOpen}
        onClose={() => {
          setIsAddExpenseOpen(false);
          setEditingExpense(null);
        }}
        members={trip.members}
        currentMember={currentMember}
        onAddExpense={handleAddExpense}
        onUpdateExpense={handleUpdateExpense}
        expenseToEdit={editingExpense}
        tripId={trip.id}
        currency={trip.currency}
      />

      <WhatsAppExportModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        trip={trip}
      />

      {customQrModal && (
        <QRCodeModal
          isOpen={true}
          onClose={() => setCustomQrModal(null)}
          payeeUpi={customQrModal.payeeUpi}
          payeeName={customQrModal.payeeName}
          amount={customQrModal.amount || 0}
          note={customQrModal.note || 'TripSettlement'}
          title={`Pay ${customQrModal.payeeName}`}
          onSaveUpi={(newUpi) => handleUpdateMemberUpi(customQrModal.payeeName, newUpi)}
        />
      )}

      <PortalLoginQrModal
        isOpen={isPortalQrOpen}
        onClose={() => setIsPortalQrOpen(false)}
        trip={trip}
      />

      {billsPdfModalTarget && (
        <PdfPrintOptionModal
          isOpen={true}
          onClose={() => setBillsPdfModalTarget(null)}
          title={
            billsPdfModalTarget.type === 'overall'
              ? 'Trip Bills Report'
              : billsPdfModalTarget.expense.title
          }
          subtitle={
            billsPdfModalTarget.type === 'overall'
              ? `${trip.name} • Group Bills Summary`
              : `${trip.name} • Bill Receipt`
          }
          filenameBase={
            billsPdfModalTarget.type === 'overall'
              ? `Bills_${trip.name.replace(/[^a-zA-Z0-9]/g, '_')}`
              : `Invoice_${billsPdfModalTarget.expense.title.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 20)}_${billsPdfModalTarget.expense.id.slice(-4)}`
          }
          onGeneratePdf={(format) => {
            if (billsPdfModalTarget.type === 'overall') {
              return format === 'thermal' || format === 'square95'
                ? generateThermalOverallTripReportPdf(trip, currentMember || undefined, format)
                : generateOverallTripReportPdf(trip, currentMember || undefined);
            }
            return format === 'thermal' || format === 'square95'
              ? generateThermalExpenseInvoicePdf(trip, billsPdfModalTarget.expense, currentMember || undefined, format)
              : generateExpenseInvoicePdf(trip, billsPdfModalTarget.expense, currentMember || undefined);
          }}
        />
      )}

      <TripSettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        trip={trip}
        onSaveTrip={handleSaveTripSettings}
        onClearAllData={handleClearAllData}
        onDeleteTrip={handleDeleteTrip}
      />

      <TripGroupMembersModal
        isOpen={isGroupMembersOpen}
        onClose={() => setIsGroupMembersOpen(false)}
        trip={trip}
        currentMember={currentMember}
        onUpdateTrip={(updatedTrip) => saveTripState(updatedTrip)}
        onSaveMembers={(updatedMembers) => {
          const lead =
            updatedMembers.find((m) => m.isFinanceLead) ||
            updatedMembers.find((m) => m.role === 'finance_manager') ||
            updatedMembers.find((m) => m.name.toLowerCase().includes('yagnish')) ||
            updatedMembers[0];
          const updated = {
            ...trip,
            financeLeadId: lead?.id || trip.financeLeadId,
            members: updatedMembers,
          };
          saveTripState(updated);
        }}
      />

      {currentMember && (
        <ChangePasswordModal
          isOpen={isChangePasswordOpen}
          onClose={() => {
            setIsChangePasswordOpen(false);
            if (session?.isFirstLogin) {
              const updatedSession = { ...session, isFirstLogin: false };
              saveSession(updatedSession);
              setSession(updatedSession);
            }
          }}
          currentMember={currentMember}
          isFirstLogin={Boolean(session?.isFirstLogin && !currentMember.hasChangedPassword)}
          onSavePassword={handleSaveNewPassword}
        />
      )}

      {/* ── MOBILE BOTTOM NAVIGATION BAR ── */}
      <nav className="sm:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 border-t border-slate-200/80 dark:border-slate-800/80 backdrop-blur-2xl px-1.5 py-1.5 flex justify-around items-center shadow-[0_-8px_30px_rgba(0,0,0,0.08)] dark:shadow-[0_-8px_30px_rgba(0,0,0,0.35)] pb-[max(0.6rem,env(safe-area-inset-bottom))]">
        {allTabs.map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`flex flex-col items-center justify-center flex-1 py-1 px-1 rounded-2xl transition-all duration-200 relative touch-manipulation active:scale-90 ${
                isActive
                  ? 'text-emerald-600 dark:text-emerald-400 font-black'
                  : 'text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300'
              }`}
            >
              <div
                className={`p-1.5 rounded-2xl transition-all duration-200 relative ${
                  isActive
                    ? 'bg-emerald-500/15 dark:bg-emerald-400/20 text-emerald-600 dark:text-emerald-400 scale-105 shadow-2xs'
                    : ''
                }`}
              >
                {tab.icon}
                {tab.count !== undefined && tab.count > 0 && (
                  <span className="absolute -top-1 -right-1 h-4 min-w-[16px] px-1 rounded-full bg-emerald-600 text-[9px] font-black text-white flex items-center justify-center shadow-xs border border-white dark:border-slate-900">
                    {tab.count}
                  </span>
                )}
              </div>
              <span className={`text-[10px] mt-0.5 tracking-tight truncate max-w-[64px] ${isActive ? 'font-black' : 'font-medium'}`}>
                {tab.mobileLabel}
              </span>
              {isActive && (
                <span className="w-1 h-1 rounded-full bg-emerald-500 dark:bg-emerald-400 mt-0.5 animate-pulse" />
              )}
            </button>
          );
        })}
      </nav>

      {/* ── FLOATING ACTION BUTTON FOR ADD BILL (Context-Aware for Mobile) ── */}
      {(activeTab === 'expenses' || activeTab === 'my_view') && (
        <button
          type="button"
          onClick={() => {
            setEditingExpense(null);
            setIsAddExpenseOpen(true);
          }}
          className="fixed bottom-20 right-4 sm:bottom-6 sm:right-6 z-30 flex items-center gap-2 rounded-full bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white px-4 py-2.5 sm:px-5 sm:py-3 text-xs sm:text-sm font-black shadow-xl shadow-emerald-600/30 transition-all hover:scale-105 active:scale-95 border border-emerald-400/40 touch-manipulation"
          title="Add a new trip bill"
        >
          <Plus className="h-4 w-4 sm:h-5 sm:w-5" />
          <span>Add Bill</span>
        </button>
      )}
    </div>
  );
}
