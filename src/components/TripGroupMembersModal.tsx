'use client';

import React, { useState, useMemo } from 'react';
import {
  X,
  Users,
  Trash2,
  Check,
  KeyRound,
  Shield,
  Share2,
  UserPlus,
  Edit2,
  AlertTriangle,
  Phone,
  Wallet,
  Crown,
  Search,
  QrCode,
  Printer,
  Mail,
  Eye,
  EyeOff,
} from 'lucide-react';
import { PortalLoginQrModal } from '@/components/PortalLoginQrModal';
import { MembersExportModal } from '@/components/MembersExportModal';
import { Trip, Member, MemberRole, TripSpecialty } from '@/types';
import {
  getMemberFinancialSummary,
  rebalanceTripOnMemberRemoval,
  rebalanceTripOnMemberAddition,
  MemberFinancialSummary,
} from '@/lib/ledgerSync';
import { deleteMemberFromSupabase } from '@/lib/tripService';
import { isExpensePersonal } from '@/lib/calculations';

interface TripGroupMembersModalProps {
  isOpen: boolean;
  onClose: () => void;
  trip: Trip;
  currentMember?: Member | null;
  onSaveMembers: (updatedMembers: Member[]) => void;
  onUpdateTrip?: (updatedTrip: Trip) => void;
}

const AVATAR_PALETTE = [
  'bg-emerald-600', 'bg-blue-600', 'bg-purple-600', 'bg-pink-600',
  'bg-amber-600', 'bg-teal-600', 'bg-indigo-600', 'bg-rose-600',
  'bg-cyan-600', 'bg-orange-600',
];

export function TripGroupMembersModal({
  isOpen,
  onClose,
  trip,
  currentMember,
  onSaveMembers,
  onUpdateTrip,
}: TripGroupMembersModalProps) {
  const [members, setMembers] = useState<Member[]>(trip.members);
  const [showAddForm, setShowAddForm] = useState(false);
  const [includeInExistingExpenses, setIncludeInExistingExpenses] = useState(true);
  const [deleteTargetSummary, setDeleteTargetSummary] = useState<MemberFinancialSummary | null>(null);
  const [rebalanceStatusNotice, setRebalanceStatusNotice] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const isTripManager = Boolean(
    currentMember &&
    (currentMember.role === 'trip_manager' ||
     currentMember.role === 'finance_manager' ||
     currentMember.id === trip.financeLeadId ||
     currentMember.isFinanceLead ||
     currentMember.name.toLowerCase().includes('yagnish'))
  );

  const [editForm, setEditForm] = useState<{
    name: string;
    phone: string;
    email: string;
    loginId: string;
    password: string;
    upiId: string;
  }>({ name: '', phone: '', email: '', loginId: '', password: '', upiId: '' });
  const [savedSuccessId, setSavedSuccessId] = useState<string | null>(null);
  const [showPortalQr, setShowPortalQr] = useState(false);
  const [showMembersExport, setShowMembersExport] = useState(false);
  const [revealedPasswordIds, setRevealedPasswordIds] = useState<Record<string, boolean>>({});
  const [filterMissingUpi, setFilterMissingUpi] = useState(false);

  // New member inputs
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [specialty, setSpecialty] = useState<TripSpecialty>('none');
  const [role, setRole] = useState<MemberRole>('member');
  const [upiId, setUpiId] = useState('');

  const upiReadyCount = useMemo(() => members.filter((m) => Boolean(m.upiId?.trim())).length, [members]);
  const emailReadyCount = useMemo(() => members.filter((m) => Boolean(m.email?.trim())).length, [members]);
  const missingUpiCount = members.length - upiReadyCount;

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members.filter((m) => {
      if (filterMissingUpi && m.upiId?.trim()) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.loginId.toLowerCase().includes(q) ||
        (m.phone && m.phone.includes(q)) ||
        (m.email && m.email.toLowerCase().includes(q)) ||
        (m.upiId && m.upiId.toLowerCase().includes(q))
      );
    });
  }, [members, searchQuery, filterMissingUpi]);

  if (!isOpen) return null;

  const sharedExpensesCount = trip.expenses
    ? trip.expenses.filter((e) => !isExpensePersonal(e)).length
    : 0;

  const handleNameChange = (val: string) => {
    setName(val);
    const slug = val.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!loginId || loginId === name.toLowerCase().replace(/[^a-z0-9]/g, '')) {
      setLoginId(slug);
    }
    if (!password || password.startsWith(name.toLowerCase())) {
      setPassword(`${slug}123`);
    }
  };

  const handleAddNewMember = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isTripManager || !name.trim()) return;

    const trimmedLogin = loginId.trim() || name.trim().toLowerCase().replace(/\s+/g, '');
    const trimmedPass = password.trim() || `${trimmedLogin}123`;

    const newMember: Member = {
      id: `member_${Date.now()}`,
      name: name.trim(),
      loginId: trimmedLogin,
      password: trimmedPass,
      role,
      specialty,
      email: email.trim() || undefined,
      phone: phone.trim() || undefined,
      upiId: upiId.trim() || undefined,
      avatarColor: AVATAR_PALETTE[members.length % AVATAR_PALETTE.length],
      pin: trimmedPass,
    };

    if (onUpdateTrip) {
      const { updatedTrip, rebalancedExpensesCount } = rebalanceTripOnMemberAddition(
        trip,
        newMember,
        includeInExistingExpenses
      );
      setMembers(updatedTrip.members);
      onUpdateTrip(updatedTrip);
      if (rebalancedExpensesCount > 0) {
        setRebalanceStatusNotice(
          `Added ${newMember.name} and rebalanced ${rebalancedExpensesCount} group expense(s) equally!`
        );
        setTimeout(() => setRebalanceStatusNotice(null), 4500);
      }
    } else {
      const updated = [...members, newMember];
      setMembers(updated);
      onSaveMembers(updated);
    }

    setName('');
    setEmail('');
    setPhone('');
    setLoginId('');
    setPassword('');
    setSpecialty('none');
    setRole('member');
    setUpiId('');
    setShowAddForm(false);
  };

  const handleStartEdit = (m: Member) => {
    if (!isTripManager && m.id !== currentMember?.id) return;
    setEditingMemberId(m.id);
    setEditForm({
      name: m.name,
      phone: m.phone || '',
      email: m.email || '',
      loginId: m.loginId,
      password: m.password,
      upiId: m.upiId || '',
    });
  };

  const handleSaveEdit = (id: string) => {
    if (!isTripManager && id !== currentMember?.id) return;
    if (!editForm.name.trim() || !editForm.loginId.trim() || !editForm.password.trim()) {
      alert('Name, Login ID, and Password cannot be empty.');
      return;
    }

    const updated = members.map((m) =>
      m.id === id
        ? {
            ...m,
            name: editForm.name.trim(),
            phone: editForm.phone.trim() || undefined,
            email: editForm.email.trim() || undefined,
            loginId: editForm.loginId.trim().toLowerCase(),
            password: editForm.password.trim(),
            upiId: editForm.upiId.trim() || undefined,
          }
        : m
    );
    setMembers(updated);
    onSaveMembers(updated);
    setEditingMemberId(null);
    setSavedSuccessId(id);
    setTimeout(() => setSavedSuccessId(null), 2500);
  };

  const handleDeleteMember = (id: string) => {
    if (!isTripManager) return;
    if (members.length <= 1) {
      alert('A trip group requires at least 1 member!');
      return;
    }

    const targetMember = members.find((m) => m.id === id);
    if (!targetMember) return;

    const summary = getMemberFinancialSummary(trip, id);

    if (summary.expensesPaidCount === 0 && summary.splitsCount === 0) {
      if (confirm(`Remove "${targetMember.name}" from the trip group?`)) {
        executeMemberRemoval(id);
      }
      return;
    }

    setDeleteTargetSummary(summary);
  };

  const executeMemberRemoval = (id: string) => {
    deleteMemberFromSupabase(id).catch((err) => console.error('Error deleting member from cloud:', err));

    if (onUpdateTrip) {
      const { updatedTrip, removedMemberName, rebalancedExpensesCount, reassignedPayerCount } =
        rebalanceTripOnMemberRemoval(trip, id);
      setMembers(updatedTrip.members);
      onUpdateTrip(updatedTrip);

      const noticeParts: string[] = [`Removed ${removedMemberName}.`];
      if (rebalancedExpensesCount > 0) {
        noticeParts.push(`Rebalanced ${rebalancedExpensesCount} shared bill(s) among remaining friends.`);
      }
      if (reassignedPayerCount > 0) {
        noticeParts.push(`Reassigned ${reassignedPayerCount} paid bill(s) to Trip Lead.`);
      }
      setRebalanceStatusNotice(noticeParts.join(' '));
      setTimeout(() => setRebalanceStatusNotice(null), 5000);
    } else {
      const updated = members.filter((m) => m.id !== id);
      setMembers(updated);
      onSaveMembers(updated);
    }
    setDeleteTargetSummary(null);
  };

  const copyCredentials = (member: Member) => {
    const appUrl =
      typeof window !== 'undefined' ? `${window.location.origin}?trip=${trip.id}` : 'https://trip-manager.vercel.app';
    const text = `✈️ *${trip.name} Portal Invite*\nHey ${member.name}, you are in our trip group!\n\n🌐 Portal Link: ${appUrl}\n🔑 Trip Code: *${trip.inviteCode || trip.id}*\n\nTap the link, select your name, and sign in with your own Login ID & Password to check pending dues and split bills!`;

    navigator.clipboard.writeText(text);
    setCopiedId(member.id);
    setTimeout(() => setCopiedId(null), 2500);
  };

  const copyAllGroupCredentials = () => {
    const appUrl =
      typeof window !== 'undefined' ? `${window.location.origin}?trip=${trip.id}` : 'https://trip-manager.vercel.app';
    const lines = [
      `✈️ *${trip.name} Portal - Group Invite*`,
      `📍 Destination: ${trip.destination}`,
      `🌐 Portal Link: ${appUrl}`,
      `🔑 Trip Code: *${trip.inviteCode || trip.id}*`,
      ``,
      `Tap the link above, choose your profile, and enter your personal credentials to sign in!`,
    ];
    navigator.clipboard.writeText(lines.join('\n'));
    setCopiedId('all');
    setTimeout(() => setCopiedId(null), 2500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm sm:p-4 animate-in fade-in duration-200">
      <div className="relative w-full max-w-2xl flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl max-h-[92vh] overflow-hidden animate-slideUp sm:animate-scaleIn">
        {/* Sticky Header */}
        <div className="px-4 pt-4 pb-3 sm:px-6 sm:pt-5 sm:pb-4 border-b border-slate-100 dark:border-slate-800/80 bg-white dark:bg-slate-900 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
                <Users className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                    Friends &amp; Sign-ins
                  </h3>
                  {isTripManager ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                      <Shield className="h-2.5 w-2.5" />
                      Trip Manager
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 dark:bg-sky-950/70 border border-sky-200 dark:border-sky-800 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                      Self Edit
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {members.length} {members.length === 1 ? 'member' : 'members'} in {trip.name}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 touch-manipulation shrink-0"
              aria-label="Close modal"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Action Bar */}
          <div className="mt-3 grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={copyAllGroupCredentials}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold border transition-all min-h-[38px] touch-manipulation active:scale-[0.98] ${
                copiedId === 'all'
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
              }`}
              title="Copy WhatsApp invite message for the entire group"
            >
              {copiedId === 'all' ? (
                <Check className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Share2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
              )}
              <span className="truncate">{copiedId === 'all' ? 'Invites Copied!' : 'Copy Invites'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowPortalQr(true)}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold border bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 transition-all min-h-[38px] touch-manipulation active:scale-[0.98]"
              title="Show scannable QR code for friends to open the trip login page"
            >
              <QrCode className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="truncate">Portal QR</span>
            </button>

            <button
              type="button"
              onClick={() => setShowMembersExport(true)}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold border bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 transition-all min-h-[38px] touch-manipulation active:scale-[0.98]"
              title="Export or print PDF containing selected member details"
            >
              <Printer className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
              <span className="truncate">PDF / Print</span>
            </button>

            {isTripManager && (
              <button
                type="button"
                onClick={() => setShowAddForm((prev) => !prev)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold shadow-sm transition-all min-h-[38px] touch-manipulation active:scale-[0.98] ${
                  showAddForm
                    ? 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                    : 'bg-sky-600 hover:bg-sky-700 text-white'
                }`}
              >
                <UserPlus className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{showAddForm ? 'Cancel Add' : 'Add Member'}</span>
              </button>
            )}
          </div>

          {/* Readiness Summary Strip */}
          <div className="mt-2.5 flex items-center justify-between gap-2 flex-wrap text-[11px]">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/80 dark:border-emerald-800/70 px-2.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                <Wallet className="h-3 w-3" />
                UPI Ready: {upiReadyCount}/{members.length}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 dark:bg-sky-950/50 border border-sky-200/80 dark:border-sky-800/70 px-2.5 py-0.5 font-semibold text-sky-700 dark:text-sky-300">
                <Mail className="h-3 w-3" />
                Email Set: {emailReadyCount}/{members.length}
              </span>
            </div>
            {missingUpiCount > 0 && (
              <button
                type="button"
                onClick={() => setFilterMissingUpi((v) => !v)}
                className={`rounded-full px-2.5 py-0.5 font-bold border transition-colors touch-manipulation ${
                  filterMissingUpi
                    ? 'bg-amber-500 text-white border-amber-500'
                    : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800 hover:bg-amber-100'
                }`}
              >
                {filterMissingUpi ? `Showing Missing UPI (${missingUpiCount})` : `${missingUpiCount} Missing UPI`}
              </button>
            )}
          </div>

          {members.length > 4 && (
            <div className="relative mt-3">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by name, login ID, phone or UPI..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 pl-8 pr-3 py-2 text-base sm:text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
          )}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 py-3.5 sm:px-6 sm:py-4 space-y-3">
          {rebalanceStatusNotice && (
            <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-bold flex items-center gap-2 animate-fadeIn">
              <Check className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>{rebalanceStatusNotice}</span>
            </div>
          )}

          {/* Add Member Form */}
          {showAddForm && (
            <form
              onSubmit={handleAddNewMember}
              className="rounded-2xl border border-sky-200 dark:border-sky-900/60 bg-sky-50/60 dark:bg-sky-950/25 p-4 space-y-3 animate-in fade-in"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-sky-800 dark:text-sky-300">
                  Add Friend to Trip
                </h4>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => handleNameChange(e.target.value)}
                    placeholder="e.g. Rahul Sharma"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="e.g. 9876543210"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Email (Optional)
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="e.g. rahul@example.com"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Member Role
                  </label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as MemberRole)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  >
                    <option value="member">General Group Member</option>
                    <option value="finance_manager">Finance Manager (FM)</option>
                    <option value="trip_manager">Trip Manager (TM)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Login ID *
                  </label>
                  <input
                    type="text"
                    required
                    value={loginId}
                    onChange={(e) => setLoginId(e.target.value)}
                    placeholder="e.g. rahul"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Password *
                  </label>
                  <input
                    type="text"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="e.g. rahul123"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Receiving UPI ID (Optional)
                  </label>
                  <input
                    type="text"
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder="e.g. rahul@okaxis or 9876543210@ybl"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              {sharedExpensesCount > 0 && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-sky-100/70 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/80 cursor-pointer text-xs">
                  <input
                    type="checkbox"
                    checked={includeInExistingExpenses}
                    onChange={(e) => setIncludeInExistingExpenses(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded text-sky-600 focus:ring-sky-500 shrink-0"
                  />
                  <div>
                    <span className="font-bold text-slate-900 dark:text-white block">
                      Include in existing shared bills ({sharedExpensesCount} bills)
                    </span>
                    <span className="text-[11px] text-slate-600 dark:text-slate-400 block mt-0.5">
                      Recalculates existing shared group expenses to split equally with them.
                    </span>
                  </div>
                </label>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[36px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-sky-600 hover:bg-sky-700 px-4 py-2 text-xs font-bold text-white shadow-sm min-h-[36px]"
                >
                  Save Member
                </button>
              </div>
            </form>
          )}

          {/* Members List */}
          {filteredMembers.length === 0 ? (
            <div className="text-center py-8 text-xs text-slate-500 dark:text-slate-400">
              No members match &quot;{searchQuery}&quot;.
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredMembers.map((member) => {
                const isCopied = copiedId === member.id;
                const isEditing = editingMemberId === member.id;
                const isSelf = member.id === currentMember?.id;
                const isFM = Boolean(
                  member.isFinanceLead ||
                  member.id === trip.financeLeadId ||
                  member.role === 'finance_manager' ||
                  member.name.toLowerCase().includes('yagnish')
                );
                const canViewPassword = isTripManager || isSelf;
                const canEdit = isTripManager || isSelf;

                return (
                  <div
                    key={member.id}
                    className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-800/40 p-3.5 shadow-xs transition-colors"
                  >
                    {isEditing ? (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-700/70">
                          <h5 className="text-xs font-bold text-sky-700 dark:text-sky-300 flex items-center gap-1.5">
                            <Edit2 className="h-3.5 w-3.5" />
                            <span>{isSelf ? 'Edit Your Profile' : `Edit ${member.name}`}</span>
                          </h5>
                          <span className="text-[10px] text-slate-400">Update &amp; save</span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                          <div>
                            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                              Full Name *
                            </label>
                            <input
                              type="text"
                              required
                              value={editForm.name}
                              onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                              placeholder="e.g. Yagnish Anupam"
                              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                            />
                          </div>

                          <div>
                            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                              Phone (WhatsApp)
                            </label>
                            <input
                              type="tel"
                              value={editForm.phone}
                              onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                              placeholder="e.g. 9876543210"
                              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                            />
                          </div>

                          <div className="sm:col-span-2">
                            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                              Email Address (for PDF receipts)
                            </label>
                            <input
                              type="email"
                              value={editForm.email}
                              onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                              placeholder="e.g. yagnish@gmail.com"
                              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                            />
                          </div>

                          <div>
                            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                              Login ID *
                            </label>
                            <input
                              type="text"
                              required
                              value={editForm.loginId}
                              onChange={(e) =>
                                setEditForm({
                                  ...editForm,
                                  loginId: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''),
                                })
                              }
                              placeholder="e.g. yagnish"
                              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                            />
                          </div>

                          <div>
                            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                              Password *
                            </label>
                            <input
                              type="text"
                              required
                              value={editForm.password}
                              onChange={(e) => setEditForm({ ...editForm, password: e.target.value })}
                              placeholder="e.g. yagnish123"
                              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                            />
                          </div>

                          <div className="sm:col-span-2">
                            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                              Receiving UPI ID
                            </label>
                            <input
                              type="text"
                              value={editForm.upiId}
                              onChange={(e) => setEditForm({ ...editForm, upiId: e.target.value })}
                              placeholder="e.g. yagnish@okaxis or 9876543210@ybl"
                              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700/70">
                          <button
                            type="button"
                            onClick={() => setEditingMemberId(null)}
                            className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[36px]"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveEdit(member.id)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-bold text-white shadow-sm active:scale-95 min-h-[36px]"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>Save Changes</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {/* Top row: Avatar, Name, Badges */}
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`flex h-10 w-10 items-center justify-center rounded-xl text-white font-black text-xs shrink-0 shadow-xs ${member.avatarColor}`}
                            >
                              {member.name.slice(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                  {member.name}
                                </h4>
                                {isFM && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 dark:bg-emerald-950/80 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                                    <Crown className="h-2.5 w-2.5" />
                                    FM
                                  </span>
                                )}
                                {isSelf && (
                                  <span className="rounded-full bg-sky-100 dark:bg-sky-950/70 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                                    You
                                  </span>
                                )}
                                {member.specialty && member.specialty !== 'none' && (
                                  <span className="rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/80 dark:border-indigo-800/70 px-2 py-0.5 text-[10px] font-semibold capitalize text-indigo-700 dark:text-indigo-300">
                                    {member.specialty}
                                  </span>
                                )}
                                {savedSuccessId === member.id && (
                                  <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 animate-in fade-in">
                                    <Check className="h-2.5 w-2.5" /> Saved
                                  </span>
                                )}
                              </div>

                              {/* Contact, Email & UPI */}
                              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                                <span className="inline-flex items-center gap-1">
                                  <Phone className="h-3 w-3 text-slate-400 shrink-0" />
                                  <span>{member.phone ? `+91 ${member.phone}` : 'No phone'}</span>
                                </span>
                                <span className="inline-flex items-center gap-1 min-w-0">
                                  <Wallet className="h-3 w-3 text-slate-400 shrink-0" />
                                  <span
                                    className={
                                      member.upiId
                                        ? 'font-mono font-semibold text-emerald-600 dark:text-emerald-400 truncate max-w-[180px] sm:max-w-none'
                                        : 'italic text-amber-600 dark:text-amber-400'
                                    }
                                  >
                                    {member.upiId || 'UPI not set'}
                                  </span>
                                </span>
                                {member.email && (
                                  <span className="inline-flex items-center gap-1 min-w-0">
                                    <Mail className="h-3 w-3 text-slate-400 shrink-0" />
                                    <span className="truncate max-w-[190px] sm:max-w-none">{member.email}</span>
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {isTripManager && members.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleDeleteMember(member.id)}
                              className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors shrink-0 touch-manipulation"
                              title="Remove member"
                              aria-label={`Remove ${member.name}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>

                        {/* Bottom row: Credentials strip (self/manager only) + Actions */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                          {canViewPassword ? (
                            <div className="inline-flex items-center gap-2 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-700/60 px-2.5 py-1.5 text-[11px] font-mono text-slate-600 dark:text-slate-300 self-start sm:self-auto">
                              <KeyRound className="h-3 w-3 text-slate-400 shrink-0" />
                              <span>
                                ID: <strong className="text-slate-900 dark:text-white">{member.loginId}</strong>
                              </span>
                              <span className="text-slate-300 dark:text-slate-600">|</span>
                              <span>
                                Pass:{' '}
                                <strong className="text-slate-900 dark:text-white">
                                  {revealedPasswordIds[member.id] ? member.password : '••••••'}
                                </strong>
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setRevealedPasswordIds((prev) => ({
                                    ...prev,
                                    [member.id]: !prev[member.id],
                                  }))
                                }
                                className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 touch-manipulation"
                                title={revealedPasswordIds[member.id] ? 'Hide password' : 'Show password'}
                                aria-label={revealedPasswordIds[member.id] ? 'Hide password' : 'Show password'}
                              >
                                {revealedPasswordIds[member.id] ? (
                                  <EyeOff className="h-3.5 w-3.5" />
                                ) : (
                                  <Eye className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400 dark:text-slate-500 italic">
                              Private login credentials hidden
                            </span>
                          )}

                          <div className="flex items-center gap-2">
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => handleStartEdit(member)}
                                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-all min-h-[34px] touch-manipulation active:scale-[0.98]"
                              >
                                <Edit2 className="h-3.5 w-3.5 text-sky-500" />
                                <span>{isTripManager ? 'Edit' : 'Edit My Details'}</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => copyCredentials(member)}
                              className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold border transition-all min-h-[34px] touch-manipulation active:scale-[0.98] ${
                                isCopied
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100'
                              }`}
                              title="Copy safe WhatsApp invite link (without Login ID or Password)"
                            >
                              {isCopied ? (
                                <Check className="h-3.5 w-3.5" />
                              ) : (
                                <Share2 className="h-3.5 w-3.5 text-emerald-500" />
                              )}
                              <span>{isCopied ? 'Copied!' : 'WhatsApp'}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="px-4 py-3 sm:px-6 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/95 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 px-6 py-2.5 text-xs font-bold transition-all min-h-[40px] touch-manipulation"
          >
            Done
          </button>
        </div>
      </div>

      {/* ── REBALANCE & REMOVE CONFIRMATION MODAL ── */}
      {deleteTargetSummary && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-fadeIn">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 shrink-0">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  Rebalance &amp; Remove {deleteTargetSummary.memberName}?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  This friend has recorded financial activity in the trip:
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2 text-xs">
              {deleteTargetSummary.expensesPaidCount > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-300">
                    Bills Paid by {deleteTargetSummary.memberName}:
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white font-mono">
                    {deleteTargetSummary.expensesPaidCount} bill(s) (₹{deleteTargetSummary.expensesPaidTotal})
                  </span>
                </div>
              )}
              {deleteTargetSummary.splitsCount > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-300">Group Splits Included:</span>
                  <span className="font-bold text-slate-900 dark:text-white font-mono">
                    {deleteTargetSummary.splitsCount} split(s) (₹{deleteTargetSummary.splitsTotal} share)
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between pt-1 border-t border-slate-200 dark:border-slate-700 font-extrabold">
                <span className="text-slate-700 dark:text-slate-300">Current Net Balance:</span>
                <span
                  className={
                    deleteTargetSummary.netBalance > 0
                      ? 'text-emerald-600 dark:text-emerald-400 font-mono'
                      : deleteTargetSummary.netBalance < 0
                      ? 'text-rose-600 dark:text-rose-400 font-mono'
                      : 'text-slate-600 font-mono'
                  }
                >
                  {deleteTargetSummary.netBalance > 0
                    ? `+₹${deleteTargetSummary.netBalance} (Owed money)`
                    : deleteTargetSummary.netBalance < 0
                    ? `-₹${Math.abs(deleteTargetSummary.netBalance)} (Owes money)`
                    : '₹0 (Fully Settled)'}
                </span>
              </div>
            </div>

            <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/50 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1">
              <span className="font-black block text-amber-950 dark:text-amber-300">
                ⚡ Automatic Smart Rebalance:
              </span>
              <ul className="text-[11px] leading-relaxed space-y-0.5 list-disc list-inside">
                <li>
                  Shared group bills will automatically re-split equally among the remaining {members.length - 1}{' '}
                  friends.
                </li>
                <li>Any bills paid by {deleteTargetSummary.memberName} will be reassigned to the Trip Lead.</li>
                <li>Settle Up receiving and paying parties will automatically update with zero ledger errors.</li>
              </ul>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeleteTargetSummary(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[38px] touch-manipulation"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => executeMemberRemoval(deleteTargetSummary.memberId)}
                className="px-4 py-2 rounded-xl text-xs font-black bg-rose-600 hover:bg-rose-700 text-white min-h-[38px] touch-manipulation shadow-md shadow-rose-600/20"
              >
                Rebalance &amp; Remove Friend
              </button>
            </div>
          </div>
        </div>
      )}

      <PortalLoginQrModal
        isOpen={showPortalQr}
        onClose={() => setShowPortalQr(false)}
        trip={trip}
      />

      <MembersExportModal
        isOpen={showMembersExport}
        onClose={() => setShowMembersExport(false)}
        trip={{ ...trip, members }}
        isTripManager={isTripManager}
      />
    </div>
  );
}
