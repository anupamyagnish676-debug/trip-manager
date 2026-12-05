'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Receipt, Scale, Users, Plus, Share2,
  Trash2, MapPin,
  Cloud, CloudOff, Settings, LogOut,
  ChevronDown, Compass, Edit2, User,
  FileText, KeyRound, Download,
  Mail, Loader2, Check, Search,
} from 'lucide-react';
import { Trip, Expense, SettlementTransfer, Category, AppSession } from '@/types';
import { INITIAL_TRIP } from '@/lib/mockData';
import { formatMoney, getCurrencySymbol } from '@/lib/currency';
import { AddExpenseModal } from '@/components/AddExpenseModal';
import { SettleUpTab } from '@/components/SettleUpTab';
import { QRCodeModal } from '@/components/QRCodeModal';
import { WhatsAppExportModal } from '@/components/WhatsAppExportModal';
import { TripSettingsModal } from '@/components/TripSettingsModal';
import { TripGroupMembersModal } from '@/components/TripGroupMembersModal';
import { ChangePasswordModal } from '@/components/ChangePasswordModal';
import { LoginScreen } from '@/components/LoginScreen';
import { MemberView } from '@/components/MemberView';
import { TripHubTab } from '@/components/TripHubTab';
import { calculateMemberBalances, isExpensePersonal } from '@/lib/calculations';
import { isSupabaseConfigured } from '@/lib/supabase';
import { getSession, saveSession, clearSession } from '@/lib/session';
import { downloadExpenseInvoice, downloadOverallTripReport, generateExpenseInvoicePdf } from '@/lib/pdfReceipt';
import {
  fetchTripFromSupabase, insertExpenseToSupabase,
  upsertExpenseToSupabase, deleteExpenseFromSupabase,
  syncAllSettlementsToSupabase,
  subscribeToTripRealtime, updateTripInSupabase, clearTripExpensesAndPayments,
  fetchLatestTripFromSupabase, deleteTripFromSupabase,
  findTripByCodeOrId,
} from '@/lib/tripService';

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
  const [customQrModal, setCustomQrModal] = useState<{
    payeeUpi: string; payeeName: string; amount?: number; note?: string;
  } | null>(null);
  const [copiedTripCode, setCopiedTripCode] = useState(false);
  const [billSearch, setBillSearch] = useState('');
  const [billFilter, setBillFilter] = useState<'all' | 'shared' | 'personal'>('all');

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

  // ── Load trip data ──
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

    if (hasSupabase) {
      let cloudTrip = reqId ? await fetchTripFromSupabase(reqId) : null;
      if (!cloudTrip && reqId) {
        cloudTrip = await findTripByCodeOrId(reqId);
      }
      if (!cloudTrip) {
        // Look for the latest trip in Supabase
        cloudTrip = await fetchLatestTripFromSupabase();
      }

      if (cloudTrip) {
        const normalized = normalizeFinanceLead(cloudTrip);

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

        setTrip(normalized);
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
      } else {
        // No trips in cloud! Do not re-upload stale deleted trips
        try {
          if (reqId) localStorage.removeItem(`trip_portal_${reqId}`);
          localStorage.removeItem('active_trip_id');
          localStorage.removeItem('trip_portal_clean_v1');
          clearSession();
        } catch {}
        setSession(null);
        setTrip(INITIAL_TRIP);
      }
    } else {
      try {
        const tripId = reqId || INITIAL_TRIP.id;
        const saved =
          localStorage.getItem(`trip_portal_${tripId}`) ||
          localStorage.getItem('trip_portal_clean_v1');
        if (saved) setTrip(normalizeFinanceLead(JSON.parse(saved)));
        else setTrip(normalizeFinanceLead(INITIAL_TRIP));
      } catch (e) { console.error(e); }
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
  const myPersonalSpend = trip.expenses
    .filter((e) => isExpensePersonal(e) && (e.paidBy === currentMember?.id || e.splits.some((s) => s.memberId === currentMember?.id)))
    .reduce((sum, e) => sum + e.amount, 0);

  // ── Personal Expense Privacy Filter ──
  // Shared group bills are visible to all members.
  // Personal expenses are strictly PRIVATE: only visible to the member who logged it.
  const visibleExpenses = trip.expenses.filter((exp) => {
    const isPersonal = isExpensePersonal(exp);
    if (!isPersonal) return true;
    return exp.paidBy === currentMember?.id || exp.splits.some((s) => s.memberId === currentMember?.id);
  });

  // ── Email Dispatch Helper for Bills (Sent to all members) ──
  const sendBillNotificationEmail = async (exp: Expense, isResend = false): Promise<boolean> => {
    try {
      const paidByName =
        exp.paidBy === 'POT'
          ? 'Trip Pot (Common Pool)'
          : trip.members.find((m) => m.id === exp.paidBy)?.name || 'Trip Member';

      // Collect all configured member emails
      const memberEmails = trip.members
        .map((m) => m.email?.trim())
        .filter((em): em is string => Boolean(em && em.includes('@')));

      const uniqueRecipients = Array.from(new Set(memberEmails));

      const splitsWithNames = (exp.splits || []).map((s) => ({
        name: trip.members.find((m) => m.id === s.memberId)?.name || 'Member',
        amount: s.amount,
      }));

      // Generate the official PDF Invoice & Split Voucher to attach with the email
      let pdfBase64: string | undefined;
      let pdfFileName: string | undefined;
      try {
        const doc = generateExpenseInvoicePdf(trip, exp, currentMember || undefined);
        const dataUri = doc.output('datauristring');
        pdfBase64 = dataUri.includes('base64,') ? dataUri.split('base64,')[1] : dataUri;
        const invoiceNumber = `INV-${(trip.inviteCode || 'TRIP').toUpperCase()}-${exp.id.slice(-6).toUpperCase()}`;
        const cleanTitle = exp.title.replace(/[^a-zA-Z0-9]/g, '_');
        pdfFileName = `${invoiceNumber}_${cleanTitle}.pdf`;
      } catch (pdfErr) {
        console.warn('PDF invoice generation for email attachment error:', pdfErr);
      }

      const isPersonal = isExpensePersonal(exp);
      // Personal bills are strictly private: only email the person who logged it as their private invoice. Never broadcast to others!
      const targetRecipients = isPersonal
        ? trip.members
            .filter((m) => m.id === exp.paidBy)
            .map((m) => m.email?.trim())
            .filter((em): em is string => Boolean(em && em.includes('@')))
        : uniqueRecipients;

      const res = await fetch('/api/send-bill-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tripName: trip.name,
          destination: trip.destination,
          billTitle: exp.title,
          category: exp.category,
          amount: exp.amount,
          currency: trip.currency || 'INR',
          paidByName,
          paidAt: exp.paidAt,
          notes: exp.notes,
          isPersonal,
          recipients: targetRecipients,
          splits: splitsWithNames,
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
  const handleAddExpense = async (newExp: Expense) => {
    const updated = { ...trip, expenses: [newExp, ...trip.expenses] };
    saveTripState(updated);
    if (hasSupabase) await insertExpenseToSupabase(newExp);

    // Auto-dispatch email notification to all members when ANYONE enters a bill
    sendBillNotificationEmail(newExp, false).catch((err) =>
      console.warn('Auto bill email dispatch error:', err)
    );
  };

  const handleUpdateExpense = async (updatedExp: Expense) => {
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

  // ── Universal Tabs (Identical for ALL members) ──
  const allTabs: { key: TabKey; label: string; mobileLabel: string; icon: React.ReactNode; count?: number }[] = [
    { key: 'my_view', label: 'Overview', mobileLabel: 'Overview', icon: <User className="h-4 w-4" /> },
    { key: 'expenses', label: 'Trip Bills', mobileLabel: 'Bills', icon: <Receipt className="h-4 w-4" />, count: visibleExpenses.length },
    { key: 'settle', label: 'Settle Up', mobileLabel: 'Settle Up', icon: <Scale className="h-4 w-4" /> },
    { key: 'members', label: 'Friends', mobileLabel: 'Friends', icon: <Users className="h-4 w-4" />, count: trip.members.length },
    { key: 'hub', label: 'Trip Hub', mobileLabel: 'Trip Hub', icon: <Compass className="h-4 w-4" /> },
  ];

  if (!sessionChecked || isInitialLoading) {
    return (
      <div className="min-h-screen bg-[#F6F7F3] dark:bg-[#0E1310] flex flex-col items-center justify-center p-4">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#153D32] dark:border-[#349172] border-t-transparent mb-3" />
        <p className="text-xs text-[#67736B] dark:text-[#93A198] font-medium tracking-wide">Loading TripSplit...</p>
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
  const filteredBills = visibleExpenses.filter((exp) => {
    const isPersonal = isExpensePersonal(exp);
    if (billFilter === 'shared' && isPersonal) return false;
    if (billFilter === 'personal' && !isPersonal) return false;
    const q = billSearch.trim().toLowerCase();
    if (!q) return true;
    const payerName = trip.members.find((m) => m.id === exp.paidBy)?.name.toLowerCase() || '';
    return (
      exp.title.toLowerCase().includes(q) ||
      (exp.category || '').toLowerCase().includes(q) ||
      payerName.includes(q) ||
      (exp.notes || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="min-h-screen ambient-glow-bg text-[#202923] dark:text-[#EFF3F0] transition-colors flex flex-col font-sans">
      {/* ── TOP NAVBAR ── */}
      <header className="sticky top-0 z-30 glass-panel">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          {/* Brand & Trip Identity */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl bg-[#153D32] text-white font-semibold text-base flex-shrink-0">
              {currencySymbol}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-sm sm:text-[15px] font-semibold text-[#202923] dark:text-[#EFF3F0] tracking-tight truncate max-w-[150px] sm:max-w-none">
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
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#F0F2ED] hover:bg-[#E6ECE7] dark:bg-[#1B241F] dark:hover:bg-[#243029] px-2 py-0.5 text-[11px] font-mono font-medium text-[#202923] dark:text-[#EFF3F0] border border-[#E6ECE7] dark:border-[#243029] transition-colors active:scale-95 flex-shrink-0 touch-manipulation min-h-[24px]"
                    title="Copy trip invite link"
                  >
                    <span className="text-[#67736B] dark:text-[#93A198] font-sans">Code</span>
                    <strong className="text-[#153D32] dark:text-[#D9EFE3]">{trip.inviteCode}</strong>
                    {copiedTripCode ? (
                      <Check className="h-3 w-3 text-[#26745B]" />
                    ) : (
                      <Share2 className="h-3 w-3 text-[#67736B] dark:text-[#93A198]" />
                    )}
                  </button>
                )}
                {hasSupabase ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-[#D9EFE3]/70 dark:bg-[#163329] px-2 py-0.5 text-[10px] font-medium text-[#153D32] dark:text-[#D9EFE3]">
                    <Cloud className="h-2.5 w-2.5" /> Live
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60">
                    <CloudOff className="h-2.5 w-2.5" /> Offline
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#67736B] dark:text-[#93A198] flex items-center gap-1.5 mt-0.5 truncate">
                <MapPin className="h-3 w-3 text-[#26745B] flex-shrink-0" />
                <span className="truncate">{trip.destination} · {trip.members.length} members · {trip.currency || 'INR'}</span>
              </p>
            </div>
          </div>

          {/* Right Action Bar */}
          <div className="flex items-center gap-2 relative flex-shrink-0">
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
                className="flex items-center gap-2 rounded-xl bg-white dark:bg-[#151C18] border border-[#E6ECE7] dark:border-[#243029] hover:border-[#26745B]/40 p-1 sm:p-1.5 sm:pr-2.5 transition-colors touch-manipulation"
              >
                <div className={`flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-lg text-white text-xs font-semibold flex-shrink-0 ${currentMember?.avatarColor || 'bg-[#153D32]'}`}>
                  {currentMember?.name.slice(0, 2).toUpperCase() || '??'}
                </div>
                <div className="text-left hidden sm:block">
                  <p className="text-xs font-medium text-[#202923] dark:text-[#EFF3F0] leading-tight truncate max-w-[110px]">
                    {currentMember?.name}
                  </p>
                  <p className="text-[10px] text-[#67736B] dark:text-[#93A198] font-mono">
                    @{currentMember?.loginId || 'member'}
                  </p>
                </div>
                <ChevronDown className={`h-3.5 w-3.5 text-[#67736B] transition-transform duration-150 ${isUserMenuOpen ? 'rotate-180' : ''}`} />
              </button>

              {isUserMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setIsUserMenuOpen(false)}
                  />
                  <div className="absolute right-0 top-full mt-2 w-56 max-w-[calc(100vw-1.5rem)] rounded-xl bg-white dark:bg-[#151C18] border border-[#E6ECE7] dark:border-[#243029] shadow-lg p-1.5 z-50 animate-fadeIn">
                    <div className="px-3 py-2 border-b border-[#E6ECE7] dark:border-[#243029]">
                      <p className="text-xs font-semibold text-[#202923] dark:text-[#EFF3F0] truncate">
                        {currentMember?.name}
                      </p>
                      <p className="text-[10px] text-[#26745B] dark:text-[#D9EFE3] font-mono truncate mt-0.5">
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
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-[#202923] dark:text-[#EFF3F0] hover:bg-[#F6F7F3] dark:hover:bg-[#1B241F] rounded-lg transition-colors text-left"
                      >
                        <Share2 className="h-3.5 w-3.5 text-[#26745B]" />
                        <span>WhatsApp Summary</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setIsUserMenuOpen(false);
                          setIsGroupMembersOpen(true);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-[#202923] dark:text-[#EFF3F0] hover:bg-[#F6F7F3] dark:hover:bg-[#1B241F] rounded-lg transition-colors text-left"
                      >
                        <Users className="h-3.5 w-3.5 text-[#67736B]" />
                        <span>Friends &amp; Sign-Ins</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setIsUserMenuOpen(false);
                          setIsChangePasswordOpen(true);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-[#202923] dark:text-[#EFF3F0] hover:bg-[#F6F7F3] dark:hover:bg-[#1B241F] rounded-lg transition-colors text-left"
                      >
                        <KeyRound className="h-3.5 w-3.5 text-[#67736B]" />
                        <span>Change Password</span>
                      </button>

                      {isTripManager && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsUserMenuOpen(false);
                            setIsSettingsOpen(true);
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-[#202923] dark:text-[#EFF3F0] hover:bg-[#F6F7F3] dark:hover:bg-[#1B241F] rounded-lg transition-colors text-left"
                        >
                          <Settings className="h-3.5 w-3.5 text-[#67736B]" />
                          <span>Trip Settings</span>
                        </button>
                      )}
                    </div>

                    <div className="pt-1 border-t border-[#E6ECE7] dark:border-[#243029]">
                      <button
                        type="button"
                        onClick={() => {
                          setIsUserMenuOpen(false);
                          handleLogout();
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition-colors text-left"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>Switch User / Sign Out</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Desktop & Tablet Navigation Bar */}
        <div className="hidden sm:block border-t border-[#E6ECE7] dark:border-[#243029] bg-white/70 dark:bg-[#151C18]/80">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-6">
            <nav className="flex items-center gap-1">
              {allTabs.map((tab) => {
                const isActive = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    onClick={() => setActiveTab(tab.key)}
                    className={`relative flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      isActive
                        ? 'text-[#153D32] dark:text-[#D9EFE3] font-semibold'
                        : 'text-[#67736B] hover:text-[#202923] dark:text-[#93A198] dark:hover:text-[#EFF3F0]'
                    }`}
                  >
                    <span className={isActive ? 'text-[#26745B] dark:text-[#349172]' : 'text-[#87928A]'}>
                      {tab.icon}
                    </span>
                    <span>{tab.label}</span>
                    {tab.count !== undefined && (
                      <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium tabular-nums ${
                        isActive
                          ? 'bg-[#D9EFE3] text-[#153D32] dark:bg-[#163329] dark:text-[#D9EFE3]'
                          : 'bg-[#F0F2ED] text-[#67736B] dark:bg-[#1B241F] dark:text-[#93A198]'
                      }`}>
                        {tab.count}
                      </span>
                    )}
                    {isActive && (
                      <span className="absolute bottom-0 left-2 right-2 h-0.5 rounded-full bg-[#153D32] dark:bg-[#349172]" />
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="hidden md:flex items-center gap-2 text-xs text-[#67736B] dark:text-[#93A198]">
              <span>Total Spend</span>
              <strong className="font-semibold tabular-nums text-[#202923] dark:text-[#EFF3F0]">
                {formatMoney(totalTripSpend, trip.currency)}
              </strong>
            </div>
          </div>
        </div>
      </header>

      {/* ── MAIN CONTENT AREA ── */}
      <main className="mx-auto max-w-6xl w-full overflow-x-clip px-3 sm:px-6 py-4 sm:py-6 space-y-5 sm:space-y-6 pb-28 sm:pb-8">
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
          />
        )}

        {/* ── TAB 2: TRIP BILLS & EXPENSE FEED ── */}
        {activeTab === 'expenses' && (
          <div className="space-y-4">
            {/* Header */}
            <div className="flex items-center justify-between flex-wrap gap-3 pb-3 border-b border-[#E6ECE7] dark:border-[#243029]">
              <div>
                <h3 className="text-base sm:text-lg font-semibold text-[#202923] dark:text-[#EFF3F0] tracking-tight">
                  Trip Bills
                </h3>
                <p className="text-xs text-[#67736B] dark:text-[#93A198] mt-0.5 tabular-nums">
                  Shared <span className="font-medium text-[#202923] dark:text-[#EFF3F0]">{formatMoney(totalGroupSpend, trip.currency)}</span>
                  {myPersonalSpend > 0 && (
                    <span>
                      {' '}· Personal <span className="font-medium text-purple-600 dark:text-purple-400">{formatMoney(myPersonalSpend, trip.currency)}</span>
                    </span>
                  )}{' '}
                  · {visibleExpenses.length} {visibleExpenses.length === 1 ? 'entry' : 'entries'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {visibleExpenses.length > 0 && (
                  <button
                    type="button"
                    onClick={() => downloadOverallTripReport(trip, currentMember || undefined)}
                    className="flex items-center gap-1.5 rounded-xl border border-[#E6ECE7] dark:border-[#243029] bg-white dark:bg-[#151C18] hover:bg-[#F6F7F3] dark:hover:bg-[#1B241F] text-[#202923] dark:text-[#EFF3F0] px-3 py-2 text-xs font-medium transition-colors touch-manipulation min-h-[36px]"
                    title="Download consolidated PDF statement of trip bills"
                  >
                    <Download className="h-3.5 w-3.5 text-[#67736B]" />
                    <span className="hidden sm:inline">Export PDF</span>
                  </button>
                )}

                <button
                  onClick={() => {
                    setEditingExpense(null);
                    setIsAddExpenseOpen(true);
                  }}
                  className="flex items-center gap-1.5 rounded-xl bg-[#153D32] hover:bg-[#1C4E40] text-white px-3.5 py-2 text-xs font-medium transition-colors touch-manipulation min-h-[36px]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Bill</span>
                </button>
              </div>
            </div>

            {/* Search & Filter Toolbar */}
            {visibleExpenses.length > 0 && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="relative flex-1 max-w-sm">
                  <Search className="h-3.5 w-3.5 text-[#67736B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={billSearch}
                    onChange={(e) => setBillSearch(e.target.value)}
                    placeholder="Search bills, category, or payer..."
                    className="w-full rounded-xl border border-[#E6ECE7] dark:border-[#243029] bg-white dark:bg-[#151C18] pl-8 pr-3 py-2 text-base sm:text-xs text-[#202923] dark:text-[#EFF3F0] placeholder:text-[#87928A] focus:outline-none focus:border-[#26745B]"
                  />
                </div>
                <div className="inline-flex items-center rounded-xl bg-[#F0F2ED] dark:bg-[#1B241F] p-1 border border-[#E6ECE7] dark:border-[#243029] self-start sm:self-auto">
                  {(['all', 'shared', 'personal'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setBillFilter(f)}
                      className={`px-3 py-1 rounded-lg text-xs font-medium capitalize transition-colors ${
                        billFilter === f
                          ? 'bg-white dark:bg-[#151C18] text-[#153D32] dark:text-[#D9EFE3] shadow-2xs'
                          : 'text-[#67736B] dark:text-[#93A198] hover:text-[#202923] dark:hover:text-[#EFF3F0]'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Financial Ledger List */}
            <div className="rounded-xl border border-[#E6ECE7] dark:border-[#243029] bg-white dark:bg-[#151C18] divide-y divide-[#E6ECE7] dark:divide-[#243029] overflow-hidden">
              {filteredBills.map((exp) => {
                const isPersonal = isExpensePersonal(exp);
                const payer = trip.members.find((m) => m.id === exp.paidBy) || { name: 'Friend', avatarColor: 'bg-[#153D32]' };
                const myShare = exp.splits.find((s) => s.memberId === currentMember?.id);
                const isMyPayment = exp.paidBy === currentMember?.id;

                return (
                  <div
                    key={exp.id}
                    className="p-3.5 sm:px-5 sm:py-4 hover:bg-[#F6F7F3]/70 dark:hover:bg-[#1B241F]/60 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#F0F2ED] dark:bg-[#1B241F] border border-[#E6ECE7] dark:border-[#243029] text-base shrink-0 mt-0.5">
                          {CATEGORY_ICONS[exp.category] || '💸'}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="text-sm font-semibold text-[#202923] dark:text-[#EFF3F0] truncate">
                              {exp.title}
                            </h4>
                            <span className="rounded-md bg-[#F0F2ED] dark:bg-[#1B241F] text-[#67736B] dark:text-[#93A198] px-1.5 py-0.5 text-[10px] font-medium capitalize">
                              {exp.category}
                            </span>
                            {isPersonal && (
                              <span className="rounded-md bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200/80 dark:border-purple-800 px-1.5 py-0.5 text-[10px] font-medium">
                                Personal
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#67736B] dark:text-[#93A198] mt-1">
                            <span>
                              Paid by{' '}
                              <span className="font-medium text-[#202923] dark:text-[#EFF3F0]">
                                {isMyPayment ? 'You' : payer.name}
                              </span>
                            </span>
                            <span>·</span>
                            {isPersonal ? (
                              <span className="text-purple-600 dark:text-purple-400">Private solo spend</span>
                            ) : (
                              <>
                                <span>{exp.splits.length} split</span>
                                {myShare && (
                                  <>
                                    <span>·</span>
                                    <span className="text-[#26745B] dark:text-[#D9EFE3] font-medium tabular-nums">
                                      Your share {formatMoney(myShare.amount, trip.currency)}
                                    </span>
                                  </>
                                )}
                              </>
                            )}
                            <span>·</span>
                            <span className="font-mono text-[10px] text-[#87928A]">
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
                            <p className="text-[11px] text-[#87928A] mt-1 truncate">
                              {exp.notes}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span className="text-sm sm:text-base font-semibold tabular-nums text-[#202923] dark:text-[#EFF3F0]">
                          {formatMoney(exp.amount, trip.currency)}
                        </span>
                      </div>
                    </div>

                    {/* Contextual Action Row */}
                    <div className="flex items-center justify-end gap-1.5 mt-2.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => downloadExpenseInvoice(trip, exp, currentMember || undefined)}
                        title="Download PDF Invoice Slip"
                        className="inline-flex items-center gap-1 rounded-lg bg-[#F6F7F3] hover:bg-[#E6ECE7] dark:bg-[#1B241F] dark:hover:bg-[#243029] text-[#202923] dark:text-[#EFF3F0] border border-[#E6ECE7] dark:border-[#243029] px-2.5 py-1 text-[11px] font-medium transition-colors touch-manipulation min-h-[30px]"
                      >
                        <FileText className="h-3 w-3 text-[#67736B] shrink-0" />
                        <span>Slip</span>
                      </button>

                      {isTripManager && (
                        <button
                          type="button"
                          onClick={() => handleResendBillEmail(exp)}
                          disabled={sendingEmailExpenseId === exp.id}
                          title="Resend Bill Email Notification"
                          className="inline-flex items-center gap-1 rounded-lg bg-[#F6F7F3] hover:bg-[#E6ECE7] dark:bg-[#1B241F] dark:hover:bg-[#243029] text-[#202923] dark:text-[#EFF3F0] border border-[#E6ECE7] dark:border-[#243029] px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 touch-manipulation min-h-[30px]"
                        >
                          {sendingEmailExpenseId === exp.id ? (
                            <Loader2 className="h-3 w-3 animate-spin text-[#67736B] shrink-0" />
                          ) : (
                            <Mail className="h-3 w-3 text-[#67736B] shrink-0" />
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
                            className="rounded-lg p-1.5 text-[#67736B] hover:bg-[#F0F2ED] hover:text-[#202923] dark:hover:bg-[#1B241F] dark:hover:text-[#EFF3F0] transition-colors touch-manipulation min-h-[30px] min-w-[30px] flex items-center justify-center"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteExpense(exp.id)}
                            title="Delete Bill"
                            className="rounded-lg p-1.5 text-[#67736B] hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 transition-colors touch-manipulation min-h-[30px] min-w-[30px] flex items-center justify-center"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}

              {visibleExpenses.length > 0 && filteredBills.length === 0 && (
                <div className="p-8 text-center text-xs text-[#67736B] dark:text-[#93A198]">
                  No bills match your search or filter.
                </div>
              )}
            </div>

            {visibleExpenses.length === 0 && (
              <div className="rounded-xl border border-dashed border-[#E6ECE7] dark:border-[#243029] p-10 text-center bg-white dark:bg-[#151C18] space-y-3">
                <div className="h-11 w-11 rounded-xl bg-[#F0F2ED] dark:bg-[#1B241F] text-[#153D32] dark:text-[#D9EFE3] flex items-center justify-center mx-auto">
                  <Receipt className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-[#202923] dark:text-[#EFF3F0]">No trip bills logged yet</h4>
                  <p className="text-xs text-[#67736B] dark:text-[#93A198] mt-1">
                    Add meals, stays, taxis, train tickets, or personal expenses.
                  </p>
                </div>
                <button
                  onClick={() => {
                    setEditingExpense(null);
                    setIsAddExpenseOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#153D32] hover:bg-[#1C4E40] text-white px-4 py-2 text-xs font-medium transition-colors"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add First Bill</span>
                </button>
              </div>
            )}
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
          <div className="space-y-5">
            <div className="flex items-center justify-between flex-wrap gap-3 pb-3 border-b border-[#E6ECE7] dark:border-[#243029]">
              <div>
                <h3 className="text-base sm:text-lg font-semibold text-[#202923] dark:text-[#EFF3F0] tracking-tight">
                  Friends ({trip.members.length})
                </h3>
                <p className="text-xs text-[#67736B] dark:text-[#93A198] mt-0.5">
                  {isOrganizer
                    ? 'Roster, UPI details & individual balances'
                    : 'Trip roster & receiving UPI details'}
                </p>
              </div>
              {isOrganizer && (
                <button
                  onClick={() => setIsGroupMembersOpen(true)}
                  className="flex items-center gap-1.5 rounded-xl bg-[#153D32] hover:bg-[#1C4E40] text-white px-3.5 py-2 text-xs font-medium transition-colors touch-manipulation min-h-[36px]"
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
                const net = Math.abs(rawNet) <= 0.01 ? 0 : rawNet;
                const isMe = member.id === currentMember?.id;
                const canSeeFinancials = isOrganizer || isMe;

                return (
                  <div
                    key={member.id}
                    className={`rounded-xl border p-4 bg-white dark:bg-[#151C18] transition-colors ${
                      isMe
                        ? 'border-[#26745B] dark:border-[#349172]'
                        : 'border-[#E6ECE7] dark:border-[#243029]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`flex h-9 w-9 items-center justify-center rounded-lg text-white font-semibold text-xs shrink-0 ${member.avatarColor}`}>
                          {member.name.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h4 className="text-sm font-semibold text-[#202923] dark:text-[#EFF3F0] truncate">
                              {member.name}
                            </h4>
                            {isMe && (
                              <span className="rounded-md bg-[#D9EFE3] dark:bg-[#163329] text-[#153D32] dark:text-[#D9EFE3] text-[10px] font-medium px-1.5 py-0.5">
                                You
                              </span>
                            )}
                          </div>
                          <p className={`text-[11px] font-mono truncate mt-0.5 ${member.upiId ? 'text-[#26745B] dark:text-[#D9EFE3]' : 'text-[#87928A]'}`}>
                            {member.upiId || 'No UPI ID set'}
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        {canSeeFinancials ? (
                          <>
                            <p className={`text-xs sm:text-sm font-semibold tabular-nums ${
                              net > 0 ? 'text-[#26745B] dark:text-[#349172]' : net < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-[#87928A]'
                            }`}>
                              {net > 0 ? `+${formatMoney(net, trip.currency)}` : net < 0 ? `-${formatMoney(Math.abs(net), trip.currency)}` : 'Settled'}
                            </p>
                            <p className="text-[10px] text-[#87928A]">
                              {net > 0 ? 'gets back' : net < 0 ? 'owes' : 'even'}
                            </p>
                          </>
                        ) : (
                          <span className="text-[10px] text-[#67736B] dark:text-[#93A198] font-medium bg-[#F0F2ED] dark:bg-[#1B241F] px-2 py-1 rounded-md">
                            Member
                          </span>
                        )}
                      </div>
                    </div>

                    {(canSeeFinancials || isOrganizer || isMe) && (
                      <div className="mt-3 pt-2.5 border-t border-[#E6ECE7] dark:border-[#243029] flex items-center justify-between gap-2 text-[11px]">
                        {canSeeFinancials ? (
                          <span className="text-[#67736B] dark:text-[#93A198]">
                            Paid <strong className="text-[#202923] dark:text-[#EFF3F0] tabular-nums">{formatMoney(bal?.totalDirectPaid || 0, trip.currency)}</strong>
                          </span>
                        ) : (
                          <span />
                        )}

                        {(isOrganizer || isMe) && (
                          <button
                            type="button"
                            onClick={() => setIsGroupMembersOpen(true)}
                            className="inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[#F6F7F3] dark:bg-[#1B241F] text-[#202923] dark:text-[#EFF3F0] border border-[#E6ECE7] dark:border-[#243029] hover:bg-[#E6ECE7] dark:hover:bg-[#243029] min-h-[30px] touch-manipulation"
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
            <div className="rounded-xl border border-[#E6ECE7] dark:border-[#243029] bg-white dark:bg-[#151C18] p-5">
              <h3 className="text-sm font-semibold text-[#202923] dark:text-[#EFF3F0] mb-4">Trip Category Breakdown</h3>
              <div className="space-y-3">
                {Object.entries(
                  trip.expenses.reduce((acc, curr) => {
                    acc[curr.category] = (acc[curr.category] || 0) + curr.amount;
                    return acc;
                  }, {} as Record<Category, number>)
                ).map(([cat, amount]) => {
                  const pct = totalTripSpend > 0 ? (amount / totalTripSpend) * 100 : 0;
                  return (
                    <div key={cat} className="space-y-1.5">
                      <div className="flex justify-between text-xs font-medium">
                        <span className="capitalize flex items-center gap-1.5 text-[#202923] dark:text-[#EFF3F0]">
                          <span>{CATEGORY_ICONS[cat as Category] || '💸'}</span>
                          <span>{cat}</span>
                        </span>
                        <span className="text-[#202923] dark:text-[#EFF3F0] tabular-nums">
                          {formatMoney(amount, trip.currency)} <span className="text-[#67736B]">({pct.toFixed(0)}%)</span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#F0F2ED] dark:bg-[#1B241F] overflow-hidden">
                        <div className="h-full bg-[#26745B] dark:bg-[#349172] rounded-full transition-all duration-300" style={{ width: `${pct}%` }} />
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
      <nav className="sm:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#151C18]/95 border-t border-[#E6ECE7] dark:border-[#243029] backdrop-blur-md px-1.5 py-1.5 flex justify-around items-center pb-[max(0.6rem,env(safe-area-inset-bottom))]">
        {allTabs.map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`flex flex-col items-center justify-center flex-1 py-1 px-1 rounded-xl transition-colors relative touch-manipulation active:scale-95 ${
                isActive
                  ? 'text-[#153D32] dark:text-[#D9EFE3] font-semibold'
                  : 'text-[#87928A] hover:text-[#202923] dark:hover:text-[#EFF3F0]'
              }`}
            >
              <div
                className={`p-1.5 rounded-lg transition-colors relative ${
                  isActive
                    ? 'bg-[#D9EFE3] dark:bg-[#163329] text-[#153D32] dark:text-[#D9EFE3]'
                    : ''
                }`}
              >
                {tab.icon}
                {tab.count !== undefined && tab.count > 0 && (
                  <span className="absolute -top-1 -right-1 h-4 min-w-[16px] px-1 rounded-full bg-[#153D32] dark:bg-[#26745B] text-[9px] font-semibold text-white flex items-center justify-center border border-white dark:border-[#151C18]">
                    {tab.count}
                  </span>
                )}
              </div>
              <span className={`text-[10px] mt-0.5 tracking-tight truncate max-w-[64px] ${isActive ? 'font-semibold' : 'font-medium'}`}>
                {tab.mobileLabel}
              </span>
            </button>
          );
        })}
      </nav>

      {/* ── FLOATING ACTION BUTTON FOR ADD BILL ── */}
      {(activeTab === 'expenses' || activeTab === 'my_view') && (
        <button
          type="button"
          onClick={() => {
            setEditingExpense(null);
            setIsAddExpenseOpen(true);
          }}
          className="fixed bottom-20 right-4 sm:bottom-6 sm:right-6 z-30 flex items-center gap-2 rounded-xl bg-[#153D32] hover:bg-[#1C4E40] text-white px-4 py-2.5 sm:px-4.5 sm:py-3 text-xs sm:text-sm font-semibold shadow-md transition-colors active:scale-95 touch-manipulation"
          title="Add a new trip bill"
        >
          <Plus className="h-4 w-4" />
          <span>Add Bill</span>
        </button>
      )}
    </div>
  );
}
