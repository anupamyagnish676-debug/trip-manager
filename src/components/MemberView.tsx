'use client';

import React, { useState } from 'react';
import {
  TrendingDown,
  TrendingUp,
  QrCode,
  CheckCircle2,
  Smartphone,
  Plus,
  Receipt,
  Share2,
  ChevronDown,
  ChevronUp,
  FileText,
  Download,
  Edit3,
  KeyRound,
  Check,
  Clock,
  RotateCcw,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { Member, Trip, SettlementTransfer } from '@/types';
import { calculateMemberBalances, simplifyDebts, generateUpiUrl, isExpensePersonal } from '@/lib/calculations';
import { formatMoney } from '@/lib/currency';
import { downloadExpenseInvoice, downloadMemberStatement } from '@/lib/pdfReceipt';
import { RequestUpiModal } from '@/components/RequestUpiModal';

interface MemberViewProps {
  trip: Trip;
  currentMember: Member;
  onOpenQR?: (payeeUpi: string, payeeName: string, amount: number, note: string) => void;
  onUpdateSettlement?: (settlements: SettlementTransfer[]) => void;
  onOpenAddExpense?: () => void;
  onUpdateMemberUpi?: (newUpi: string) => void;
  onOpenChangePassword?: () => void;
}

export function MemberView({
  trip,
  currentMember,
  onOpenQR,
  onUpdateSettlement,
  onOpenAddExpense,
  onUpdateMemberUpi,
  onOpenChangePassword,
}: MemberViewProps) {
  const [showHistory, setShowHistory] = useState(true);
  const [filterType, setFilterType] = useState<'all' | 'group' | 'personal'>('all');
  const [requestUpiTarget, setRequestUpiTarget] = useState<{
    toMember: Member;
    fromMember: Member;
    amount: number;
  } | null>(null);
  const [isEditingMyUpi, setIsEditingMyUpi] = useState(false);
  const [myUpiInput, setMyUpiInput] = useState(currentMember.upiId || '');
  const [savedUpiSuccess, setSavedUpiSuccess] = useState(false);

  const balances = calculateMemberBalances(trip);
  const myBalance = balances.find((b) => b.member.id === currentMember.id);
  const settlements = simplifyDebts(balances);

  const iOweTo = settlements.filter(
    (s) => s.fromMemberId === currentMember.id && s.status !== 'settled'
  );
  const owesMe = settlements.filter(
    (s) => s.toMemberId === currentMember.id && s.status !== 'settled'
  );
  const settledToMe = trip.settlements.filter(
    (s) => s.toMemberId === currentMember.id && s.status === 'settled'
  );

  const getMember = (id: string) => trip.members.find((m) => m.id === id);

  // All expenses that involve the user:
  // - Either the user is in splits (group bill or personal bill for them)
  // - OR the user paid for a shared group bill
  const myExpenses = trip.expenses.filter((e) => {
    const isPersonal = isExpensePersonal(e);
    return e.splits.some((s) => s.memberId === currentMember.id) || (!isPersonal && e.paidBy === currentMember.id);
  });

  // Group share consumed (only from shared group bills)
  const groupShareConsumed = trip.expenses
    .filter((e) => !isExpensePersonal(e))
    .reduce((sum, e) => {
      const mySplit = e.splits.find((s) => s.memberId === currentMember.id);
      return sum + (mySplit?.amount || 0);
    }, 0);

  // Personal spend (100% solo purchases for this member)
  const personalSpend = trip.expenses
    .filter((e) => isExpensePersonal(e) && (e.splits[0]?.memberId === currentMember.id || e.paidBy === currentMember.id))
    .reduce((sum, e) => sum + e.amount, 0);

  // Grand Total Out-of-Pocket: Group Share + Personal Spend
  const grandTotalCost = groupShareConsumed + personalSpend;

  // Filtered expenses for the breakdown list
  const filteredExpenses = myExpenses.filter((e) => {
    const isPersonal = isExpensePersonal(e);
    if (filterType === 'group') return !isPersonal;
    if (filterType === 'personal') return isPersonal;
    return true;
  });

  const rawNet = myBalance?.netBalance || 0;
  const net = Math.abs(rawNet) <= 0.01 ? 0 : rawNet;

  const handleMarkSettlementPaid = (transfer: SettlementTransfer) => {
    // Only the entitled receiver can confirm payment
    if (currentMember.id !== transfer.toMemberId) {
      alert(`Only ${getMember(transfer.toMemberId)?.name || 'the recipient'} can confirm receipt of this payment.`);
      return;
    }

    confetti({
      particleCount: 80,
      spread: 70,
      origin: { y: 0.6 },
    });

    const existing = [...trip.settlements];
    existing.push({
      ...transfer,
      status: 'settled',
      settledAt: new Date().toISOString(),
    });

    if (onUpdateSettlement) {
      onUpdateSettlement(existing);
    }
  };

  const handleUnmarkSettlement = (fromId: string, toId: string) => {
    if (currentMember.id !== toId) {
      alert('Only the recipient can undo this settlement.');
      return;
    }
    if (confirm('Reopen this settlement as pending / unpaid?')) {
      const updated = trip.settlements.filter(
        (s) => !(s.fromMemberId === fromId && s.toMemberId === toId && s.status === 'settled')
      );
      if (onUpdateSettlement) {
        onUpdateSettlement(updated);
      }
    }
  };

  const handleRemindFriend = (friendName: string, amount: number) => {
    const text = encodeURIComponent(
      `Hey ${friendName}! Just a quick ping from our trip "${trip.name}" — your pending share is ${formatMoney(amount, trip.currency)}. Let me know once you settle up via UPI! 🙌`
    );
    window.open(`https://wa.me/?text=${text}`, '_blank');
  };

  return (
    <div className="space-y-5">
      {/* ── TOP MEMBER BAR ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-lg border border-[#E5E0D5] dark:border-[#262C3D] bg-white dark:bg-[#161A26] p-4 sm:p-5">
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            className={`flex h-11 w-11 items-center justify-center rounded-lg text-white font-semibold text-sm flex-shrink-0 ${
              currentMember.avatarColor || 'bg-[#171C2B]'
            }`}
          >
            {currentMember.name.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm sm:text-base font-semibold text-[#242831] dark:text-[#F1F2F6] truncate">
                {currentMember.name}
              </h3>
              {onOpenChangePassword && (
                <button
                  type="button"
                  onClick={onOpenChangePassword}
                  className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium border transition-colors flex-shrink-0 ${
                    currentMember.hasChangedPassword
                      ? 'bg-[#EDE9E0] dark:bg-[#1E2433] text-[#6E7480] dark:text-[#989FAB] border-[#E5E0D5] dark:border-[#262C3D] hover:text-[#242831]'
                      : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800'
                  }`}
                  title="Change login password"
                >
                  <KeyRound className="h-2.5 w-2.5" />
                  <span>{currentMember.hasChangedPassword ? 'Password Set' : 'Set Password'}</span>
                </button>
              )}
            </div>
            <div className="flex items-center gap-2 text-xs text-[#6E7480] dark:text-[#989FAB] mt-1 flex-wrap">
              <span>
                UPI:{' '}
                <strong className={currentMember.upiId ? 'text-[#242831] dark:text-[#F1F2F6] font-mono font-medium' : 'text-amber-700 font-medium'}>
                  {currentMember.upiId || 'Not set'}
                </strong>
              </span>
              {onUpdateMemberUpi && !isEditingMyUpi && (
                <button
                  type="button"
                  onClick={() => {
                    setIsEditingMyUpi(true);
                    setMyUpiInput(currentMember.upiId || '');
                  }}
                  className="text-[11px] font-medium text-[#171C2B] dark:text-[#B69A70] hover:underline inline-flex items-center gap-1"
                >
                  <Edit3 className="h-3 w-3" />
                  <span>{currentMember.upiId ? 'Edit' : 'Set UPI'}</span>
                </button>
              )}
              {savedUpiSuccess && (
                <span className="text-[10px] bg-[#171C2B] text-[#B69A70] px-2 py-0.5 rounded font-medium animate-fadeIn">
                  Saved
                </span>
              )}
            </div>

            {isEditingMyUpi && (
              <div className="mt-2.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <input
                  type="text"
                  value={myUpiInput}
                  onChange={(e) => setMyUpiInput(e.target.value)}
                  placeholder="e.g. yourname@okaxis or 9876543210@ybl"
                  className="flex-1 rounded-lg border border-[#171C2B] dark:border-[#B69A70] bg-[#F4F1EA] dark:bg-[#1E2433] px-3 py-1.5 text-base sm:text-xs font-mono text-[#242831] dark:text-[#F1F2F6] focus:outline-none"
                />
                <div className="flex items-center gap-1.5 justify-end">
                  <button
                    type="button"
                    onClick={() => setIsEditingMyUpi(false)}
                    className="px-2.5 py-1 text-xs text-[#6E7480] hover:text-[#242831]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (onUpdateMemberUpi) {
                        onUpdateMemberUpi(myUpiInput.trim());
                      }
                      setIsEditingMyUpi(false);
                      setSavedUpiSuccess(true);
                      setTimeout(() => setSavedUpiSuccess(false), 2500);
                    }}
                    className="px-3 py-1 bg-[#171C2B] hover:bg-[#232A3F] text-white rounded-lg text-xs font-medium"
                  >
                    Save
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {onOpenAddExpense && (
          <button
            onClick={onOpenAddExpense}
            className="flex items-center justify-center gap-1.5 rounded-lg bg-[#171C2B] hover:bg-[#232A3F] text-white px-4 py-2 text-xs font-medium transition-colors active:scale-[0.99] touch-manipulation min-h-[38px] w-full sm:w-auto shrink-0"
          >
            <Plus className="h-4 w-4 text-[#B69A70] shrink-0" />
            <span>Add Expense</span>
          </button>
        )}
      </div>

      {/* ── FINANCIAL OVERVIEW HERO CARD ── */}
      <div className="rounded-lg bg-[#171C2B] text-white p-5 sm:p-6 border border-[#232A3F]">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-[11px] font-medium ${
                net > 0
                  ? 'bg-[#B69A70]/20 text-[#B69A70] border border-[#B69A70]/30'
                  : net < 0
                  ? 'bg-rose-500/20 text-rose-100 border border-rose-300/30'
                  : 'bg-white/10 text-white/90'
              }`}>
                {net > 0 ? 'Owed by group' : net < 0 ? 'You owe group' : 'Settled'}
              </span>
              <span className="text-[11px] text-[#8C929D]">Net Balance</span>
            </div>
            <p className="text-3xl sm:text-4xl font-semibold tabular-nums tracking-tight text-white mt-2.5">
              {net > 0 ? `+${formatMoney(net, trip.currency)}` : net < 0 ? `-${formatMoney(Math.abs(net), trip.currency)}` : formatMoney(0, trip.currency)}
            </p>
            <p className="text-xs text-[#989FAB] mt-2 max-w-lg leading-relaxed">
              {net > 0
                ? 'Your direct payments exceed your share — pending reimbursements are listed below.'
                : net < 0
                ? 'Your share of trip expenses exceeds what you paid. Settle directly via UPI below.'
                : 'All group expenses are balanced with zero pending dues.'}
            </p>
          </div>
        </div>

        {/* 3-Column Supporting Metrics */}
        <div className="mt-5 pt-4 border-t border-white/10 grid grid-cols-3 gap-3 sm:gap-6">
          <div>
            <p className="text-[10px] sm:text-[11px] text-[#8C929D] uppercase tracking-wider font-medium">Group Share</p>
            <p className="text-sm sm:text-lg font-semibold tabular-nums text-white mt-0.5 truncate">
              {formatMoney(groupShareConsumed, trip.currency)}
            </p>
          </div>
          <div>
            <p className="text-[10px] sm:text-[11px] text-[#8C929D] uppercase tracking-wider font-medium">Personal</p>
            <p className="text-sm sm:text-lg font-semibold tabular-nums text-white mt-0.5 truncate">
              {formatMoney(personalSpend, trip.currency)}
            </p>
          </div>
          <div>
            <p className="text-[10px] sm:text-[11px] text-[#8C929D] uppercase tracking-wider font-medium">Total Spend</p>
            <p className="text-sm sm:text-lg font-semibold tabular-nums text-[#B69A70] mt-0.5 truncate">
              {formatMoney(grandTotalCost, trip.currency)}
            </p>
          </div>
        </div>
      </div>

      {/* ── SETTLEMENT DUES: WHO I NEED TO PAY ── */}
      {iOweTo.length > 0 && (
        <div className="rounded-lg border border-[#E5E0D5] dark:border-[#262C3D] bg-white dark:bg-[#161A26] p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs sm:text-sm font-semibold text-[#242831] dark:text-[#F1F2F6] flex items-center gap-2">
              <TrendingDown className="h-4 w-4 text-rose-700" />
              <span>Transfers You Need to Make</span>
            </h4>
            <span className="text-[11px] font-medium text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200/80 dark:border-rose-800/60 px-2 py-0.5 rounded">
              {iOweTo.length} Pending
            </span>
          </div>

          <div className="divide-y divide-[#E5E0D5] dark:divide-[#262C3D]">
            {iOweTo.map((s, idx) => {
              const to = getMember(s.toMemberId);
              const noteText = `${trip.name}_Settlement_${currentMember.name}`;
              const upiUrl = to?.upiId
                ? generateUpiUrl({
                    upiId: to.upiId,
                    payeeName: to.name,
                    amount: s.amount,
                    note: noteText,
                  })
                : null;

              return (
                <div
                  key={idx}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`flex h-9 w-9 items-center justify-center rounded-md text-white text-xs font-semibold flex-shrink-0 ${
                        to?.avatarColor || 'bg-[#171C2B]'
                      }`}
                    >
                      {to?.name.slice(0, 2).toUpperCase() || '??'}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-semibold text-[#242831] dark:text-[#F1F2F6] truncate">
                        Pay {to?.name}
                      </p>
                      <p className="text-[11px] text-[#8C929D] font-mono truncate">{to?.upiId || 'No UPI ID set'}</p>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between sm:justify-end gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#E5E0D5] dark:border-[#262C3D]">
                    <span className="text-sm sm:text-base font-semibold tabular-nums text-rose-700 dark:text-rose-400">
                      {formatMoney(s.amount, trip.currency)}
                    </span>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {upiUrl && (
                        <a
                          href={upiUrl}
                          className="flex items-center gap-1 rounded-md bg-[#171C2B] hover:bg-[#232A3F] text-white px-3 py-1.5 text-xs font-medium transition-colors min-h-[34px] touch-manipulation"
                        >
                          <Smartphone className="h-3.5 w-3.5 text-[#B69A70]" />
                          <span>Pay App</span>
                        </a>
                      )}

                      {onOpenQR && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!to?.upiId?.trim()) {
                              if (to) {
                                setRequestUpiTarget({
                                  toMember: to,
                                  fromMember: currentMember,
                                  amount: s.amount,
                                });
                              } else {
                                alert('Receiving UPI ID is not set.');
                              }
                              return;
                            }
                            onOpenQR(to.upiId.trim(), to.name, s.amount, noteText);
                          }}
                          className="p-2 rounded-md border border-[#E5E0D5] dark:border-[#262C3D] hover:bg-[#F4F1EA] dark:hover:bg-[#1E2433] text-[#242831] dark:text-[#F1F2F6] transition-colors min-h-[34px] min-w-[34px] flex items-center justify-center touch-manipulation"
                          title={to?.upiId ? 'Show UPI QR Code' : 'Receiving UPI not set — Request UPI'}
                        >
                          <QrCode className="h-4 w-4 text-[#171C2B] dark:text-[#B69A70]" />
                        </button>
                      )}

                      <span className="text-[11px] font-medium text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 px-2.5 py-1 rounded-md flex items-center gap-1">
                        <Clock className="h-3 w-3 shrink-0" />
                        <span>Awaiting confirmation</span>
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── WHO OWES ME ── */}
      {owesMe.length > 0 && (
        <div className="rounded-lg border border-[#E5E0D5] dark:border-[#262C3D] bg-white dark:bg-[#161A26] p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs sm:text-sm font-semibold text-[#242831] dark:text-[#F1F2F6] flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-[#B69A70] shrink-0" />
              <span>Incoming Reimbursements</span>
            </h4>
            <span className="text-[11px] font-medium text-[#171C2B] dark:text-[#F1F2F6] bg-[#EDE9E0] dark:bg-[#1E2433] px-2 py-0.5 rounded shrink-0">
              {owesMe.length} Expected
            </span>
          </div>

          <div className="divide-y divide-[#E5E0D5] dark:divide-[#262C3D]">
            {owesMe.map((s, idx) => {
              const from = getMember(s.fromMemberId);
              return (
                <div
                  key={idx}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                >
                  <div className="flex items-center justify-between sm:justify-start gap-2.5 min-w-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`flex h-9 w-9 items-center justify-center rounded-md text-white text-xs font-semibold shrink-0 ${
                          from?.avatarColor || 'bg-[#171C2B]'
                        }`}
                      >
                        {from?.name.slice(0, 2).toUpperCase() || '??'}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-semibold text-[#242831] dark:text-[#F1F2F6] truncate">{from?.name}</p>
                        <p className="text-[10px] text-[#8C929D] font-mono truncate">{from?.upiId || 'Direct UPI'}</p>
                      </div>
                    </div>
                    <span className="sm:hidden text-sm font-semibold tabular-nums text-[#171C2B] dark:text-[#B69A70] shrink-0">
                      +{formatMoney(s.amount, trip.currency)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#E5E0D5] dark:border-[#262C3D]">
                    <span className="hidden sm:inline text-sm font-semibold tabular-nums text-[#171C2B] dark:text-[#B69A70] mr-1 shrink-0">
                      +{formatMoney(s.amount, trip.currency)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleMarkSettlementPaid(s)}
                      className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1 rounded-md bg-[#171C2B] hover:bg-[#232A3F] text-white px-3 py-1.5 text-xs font-medium transition-colors touch-manipulation min-h-[34px]"
                      title="Confirm this friend has paid you"
                    >
                      <Check className="h-3.5 w-3.5 text-[#B69A70]" />
                      <span>Confirm Received</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemindFriend(from?.name || 'Friend', s.amount)}
                      className="inline-flex items-center justify-center gap-1 rounded-md bg-[#F4F1EA] hover:bg-[#E5E0D5] dark:bg-[#1E2433] dark:hover:bg-[#262C3D] border border-[#E5E0D5] dark:border-[#262C3D] text-[#242831] dark:text-[#F1F2F6] px-2.5 py-1.5 text-xs font-medium transition-colors min-h-[34px] touch-manipulation"
                      title="Send WhatsApp payment reminder"
                    >
                      <Share2 className="h-3 w-3" />
                      <span>Remind</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── RECEIVED REIMBURSEMENTS (HISTORY WITH UNDO) ── */}
      {settledToMe.length > 0 && (
        <div className="rounded-lg border border-[#E5E0D5] dark:border-[#262C3D] bg-[#F4F1EA]/70 dark:bg-[#161A26]/70 p-4 space-y-2.5">
          <h4 className="text-xs font-semibold text-[#242831] dark:text-[#F1F2F6] flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 text-[#B69A70]" />
            <span>Confirmed &amp; Settled ({settledToMe.length})</span>
          </h4>
          <div className="space-y-1.5">
            {settledToMe.map((s, idx) => {
              const from = getMember(s.fromMemberId);
              return (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-2 rounded-md bg-white dark:bg-[#161A26] p-2.5 border border-[#E5E0D5] dark:border-[#262C3D] text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-[#242831] dark:text-[#F1F2F6]">{from?.name || 'Friend'}</span>
                    <span className="text-[11px] text-[#171C2B] dark:text-[#B69A70] font-medium tabular-nums bg-[#EDE9E0] dark:bg-[#1E2433] px-2 py-0.5 rounded">
                      Received {formatMoney(s.amount, trip.currency)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleUnmarkSettlement(s.fromMemberId, s.toMemberId)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-700 hover:text-rose-800 dark:text-rose-400 hover:underline"
                    title="Undo this confirmation if money was not actually received"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Undo</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── ALL SETTLED STATE ── */}
      {net === 0 && iOweTo.length === 0 && owesMe.length === 0 && (
        <div className="rounded-lg border border-[#E5E0D5] dark:border-[#262C3D] bg-white dark:bg-[#161A26] p-6 text-center">
          <CheckCircle2 className="h-7 w-7 text-[#B69A70] mx-auto mb-2" />
          <p className="text-sm font-semibold text-[#242831] dark:text-[#F1F2F6]">
            You are completely settled up
          </p>
          <p className="text-xs text-[#6E7480] dark:text-[#989FAB] mt-1">
            No pending settlement transfers remaining in the group ledger.
          </p>
        </div>
      )}

      {/* ── MY EXPENSE FEED ── */}
      <div className="rounded-lg border border-[#E5E0D5] dark:border-[#262C3D] bg-white dark:bg-[#161A26] overflow-hidden">
        <div className="w-full flex flex-col sm:flex-row sm:items-center justify-between p-4 sm:px-5 gap-3 border-b border-[#E5E0D5] dark:border-[#262C3D]">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              className="flex items-center gap-2 hover:opacity-80 transition-opacity text-left"
            >
              <Receipt className="h-4 w-4 text-[#B69A70] flex-shrink-0" />
              <span className="text-xs sm:text-sm font-semibold text-[#242831] dark:text-[#F1F2F6]">
                My Trip Expenses ({myExpenses.length})
              </span>
              <span className="text-xs text-[#8C929D] ml-0.5 inline-flex items-center">
                {showHistory ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </span>
            </button>

            <div className="flex items-center gap-1 bg-[#EDE9E0] dark:bg-[#1E2433] p-0.5 rounded-md text-[11px] font-medium overflow-x-auto max-w-full">
              <button
                type="button"
                onClick={() => setFilterType('all')}
                className={`px-2.5 py-1 rounded transition-colors shrink-0 ${
                  filterType === 'all'
                    ? 'bg-white dark:bg-[#161A26] text-[#171C2B] dark:text-[#F1F2F6]'
                    : 'text-[#6E7480] hover:text-[#242831] dark:hover:text-[#F1F2F6]'
                }`}
              >
                All ({myExpenses.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterType('group')}
                className={`px-2.5 py-1 rounded transition-colors shrink-0 ${
                  filterType === 'group'
                    ? 'bg-white dark:bg-[#161A26] text-[#171C2B] dark:text-[#F1F2F6]'
                    : 'text-[#6E7480] hover:text-[#242831] dark:hover:text-[#F1F2F6]'
                }`}
              >
                Shared ({myExpenses.filter((e) => !isExpensePersonal(e)).length})
              </button>
              <button
                type="button"
                onClick={() => setFilterType('personal')}
                className={`px-2.5 py-1 rounded transition-colors shrink-0 ${
                  filterType === 'personal'
                    ? 'bg-white dark:bg-[#161A26] text-[#9A7D52] dark:text-[#B69A70]'
                    : 'text-[#6E7480] hover:text-[#242831] dark:hover:text-[#F1F2F6]'
                }`}
              >
                Personal ({myExpenses.filter((e) => isExpensePersonal(e)).length})
              </button>
            </div>
          </div>

          {myExpenses.length > 0 && (
            <button
              type="button"
              onClick={() => downloadMemberStatement(trip, currentMember)}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-md bg-[#F4F1EA] hover:bg-[#E5E0D5] dark:bg-[#1E2433] dark:hover:bg-[#262C3D] text-[#242831] dark:text-[#F1F2F6] px-3 py-1.5 text-xs font-medium transition-colors border border-[#E5E0D5] dark:border-[#262C3D] touch-manipulation min-h-[34px]"
              title="Download Personal Expense Statement (PDF)"
            >
              <Download className="h-3.5 w-3.5 shrink-0 text-[#8C929D]" />
              <span>Statement (PDF)</span>
            </button>
          )}
        </div>

        {showHistory && (
          <div className="divide-y divide-[#E5E0D5] dark:divide-[#262C3D]">
            {filteredExpenses.length === 0 ? (
              <p className="text-center text-xs text-[#8C929D] py-6">
                {filterType === 'personal'
                  ? 'No personal expenses recorded yet.'
                  : 'No bills found matching this filter.'}
              </p>
            ) : (
              filteredExpenses.map((exp) => {
                const payer = trip.members.find((m) => m.id === exp.paidBy) || { name: 'Friend' };
                const isPayer = exp.paidBy === currentMember.id;
                const isPersonal = isExpensePersonal(exp);

                const mySplit = exp.splits.find((s) => s.memberId === currentMember.id);
                const myShareAmount = isPersonal ? exp.amount : (mySplit?.amount || 0);

                return (
                  <div
                    key={exp.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 sm:px-5 hover:bg-[#F4F1EA]/60 dark:hover:bg-[#1E2433]/50 text-xs transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-semibold text-[#242831] dark:text-[#F1F2F6] text-sm truncate">{exp.title}</p>
                        {isPersonal ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#F4F1EA] text-[#9A7D52] dark:bg-[#1E2433] dark:text-[#B69A70] border border-[#B69A70]/40">
                            Personal
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#EDE9E0] text-[#6E7480] dark:bg-[#1E2433] dark:text-[#989FAB]">
                            Shared
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#6E7480] dark:text-[#989FAB] mt-1">
                        {isPersonal ? (
                          <>Private spend · Total <strong className="text-[#242831] dark:text-[#F1F2F6] font-medium tabular-nums">{formatMoney(exp.amount, trip.currency)}</strong></>
                        ) : (
                          <>{isPayer ? 'You paid' : `Paid by ${payer.name}`} · Bill <strong className="text-[#242831] dark:text-[#F1F2F6] font-medium tabular-nums">{formatMoney(exp.amount, trip.currency)}</strong></>
                        )}
                      </p>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#E5E0D5] dark:border-[#262C3D]">
                      <div className="text-left sm:text-right">
                        <span className="text-[10px] text-[#8C929D] uppercase tracking-wider font-medium block">
                          {isPersonal ? 'Personal' : 'Your Share'}
                        </span>
                        <span className={`font-semibold tabular-nums text-xs sm:text-sm ${
                          isPersonal
                            ? 'text-[#9A7D52] dark:text-[#B69A70]'
                            : 'text-[#171C2B] dark:text-[#F1F2F6]'
                        }`}>
                          {formatMoney(myShareAmount, trip.currency)}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => downloadExpenseInvoice(trip, exp, currentMember)}
                        className="inline-flex items-center gap-1.5 rounded-md bg-[#F4F1EA] dark:bg-[#1E2433] hover:bg-[#E5E0D5] dark:hover:bg-[#262C3D] text-[#242831] dark:text-[#F1F2F6] border border-[#E5E0D5] dark:border-[#262C3D] px-2.5 py-1.5 text-xs font-medium transition-colors shrink-0 min-h-[32px] touch-manipulation"
                        title="Download PDF Slip"
                      >
                        <FileText className="h-3.5 w-3.5 text-[#8C929D] shrink-0" />
                        <span>Slip</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Request UPI Modal when payee has not set receiving UPI */}
      {requestUpiTarget && currentMember && (
        <RequestUpiModal
          isOpen={true}
          onClose={() => setRequestUpiTarget(null)}
          toMember={requestUpiTarget.toMember}
          fromMember={requestUpiTarget.fromMember}
          amount={requestUpiTarget.amount}
          trip={trip}
          onSaveUpi={onUpdateMemberUpi}
          onUpiSaved={(savedUpi) => {
            if (onOpenQR) {
              const noteText = `${trip.name}_Settlement_${currentMember.name}`;
              onOpenQR(savedUpi, requestUpiTarget.toMember.name, requestUpiTarget.amount, noteText);
            }
          }}
        />
      )}
    </div>
  );
}
