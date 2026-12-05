'use client';

import React, { useState } from 'react';
import confetti from 'canvas-confetti';
import { ArrowRight, CheckCircle2, QrCode, Check, RotateCcw, Clock } from 'lucide-react';
import { Trip, SettlementTransfer, Member } from '@/types';
import { calculateMemberBalances, simplifyDebts } from '@/lib/calculations';
import { formatMoney } from '@/lib/currency';
import { QRCodeModal } from '@/components/QRCodeModal';
import { RequestUpiModal } from '@/components/RequestUpiModal';

interface SettleUpTabProps {
  trip: Trip;
  currentMember?: Member | null;
  onUpdateSettlement: (updatedSettlements: SettlementTransfer[]) => void;
  onUpdateMemberUpi?: (memberName: string, newUpi: string) => void;
}

export function SettleUpTab({ trip, currentMember, onUpdateSettlement, onUpdateMemberUpi }: SettleUpTabProps) {
  const [selectedPayment, setSelectedPayment] = useState<{
    payeeUpi: string;
    payeeName: string;
    amount: number;
    note: string;
  } | null>(null);

  const [requestUpiTarget, setRequestUpiTarget] = useState<{
    toMember: Member;
    fromMember: Member;
    amount: number;
  } | null>(null);

  const isOrganizer = Boolean(
    currentMember &&
    (currentMember.id === trip.financeLeadId ||
     currentMember.isFinanceLead ||
     currentMember.role === 'finance_manager' ||
     currentMember.role === 'trip_manager' ||
     currentMember.name.toLowerCase().includes('yagnish'))
  );

  const balances = calculateMemberBalances(trip);
  // Compute optimized transfers
  const transfers = simplifyDebts(balances);

  const visibleBalances = isOrganizer
    ? balances
    : balances.filter((b) => b.member.id === currentMember?.id);

  const handleMarkSettled = (transfer: SettlementTransfer) => {
    // Only the entitled receiver can verify and mark as settled
    if (currentMember?.id !== transfer.toMemberId) {
      const receiver = trip.members.find((m) => m.id === transfer.toMemberId);
      alert(`Only ${receiver?.name || 'the recipient'} can confirm receipt of this payment.`);
      return;
    }

    // Fire celebratory confetti!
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

    onUpdateSettlement(existing);
  };

  const handleUnmarkSettled = (fromId: string, toId: string) => {
    if (currentMember?.id !== toId) {
      alert('Only the recipient can undo this settlement.');
      return;
    }

    if (confirm('Reopen this settlement as pending / unpaid?')) {
      const existing = trip.settlements.filter(
        (s) => !(s.fromMemberId === fromId && s.toMemberId === toId && s.status === 'settled')
      );
      onUpdateSettlement(existing);
    }
  };

  const isTransferSettled = (fromId: string, toId: string) => {
    return trip.settlements.some(
      (s) => s.fromMemberId === fromId && s.toMemberId === toId && s.status === 'settled'
    );
  };

  const handleInitiatePayment = (transfer: SettlementTransfer, fromMember: Member, toMember: Member) => {
    const upi = toMember.upiId?.trim();
    if (!upi) {
      // Receiving UPI is not set! Do NOT show dummy UPI ID. Open Request UPI prompt!
      setRequestUpiTarget({
        toMember,
        fromMember,
        amount: transfer.amount,
      });
      return;
    }

    setSelectedPayment({
      payeeUpi: upi,
      payeeName: toMember.name,
      amount: transfer.amount,
      note: `TripSettlement_${fromMember.name.split(' ')[0]}`,
    });
  };

  return (
    <div className="space-y-6">
      {/* Overview Banner */}
      <div className="rounded-lg bg-[#171C2B] p-5 sm:p-6 text-white border border-[#232A3F]">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-[#B69A70]/20 border border-[#B69A70]/30 px-2 py-0.5 text-[11px] font-medium text-[#B69A70]">
                Min-Cash-Flow
              </span>
              <span className="text-xs text-[#8C929D]">
                {trip.members.length}-member debt simplifier
              </span>
            </div>
            <h2 className="mt-2 text-lg sm:text-xl font-semibold tracking-tight">Settlement Plan</h2>
            <p className="text-xs text-[#989FAB] mt-1 max-w-xl leading-relaxed">
              Cross-debts across all {trip.members.length} members are simplified into the minimum direct UPI transfers below.
            </p>
          </div>

          <div className="w-full sm:w-auto rounded-lg bg-white/5 px-4 py-3 border border-white/10 text-left sm:text-right shrink-0">
            <span className="text-[11px] text-[#8C929D] block">Direct Transfers</span>
            <p className="text-2xl font-semibold tabular-nums text-[#B69A70] mt-0.5">
              {transfers.length} <span className="text-xs font-normal text-[#989FAB]">total</span>
            </p>
            <span className="text-[10px] text-[#8C929D] block">
              Down from {Math.round((trip.members.length * (trip.members.length - 1)) / 2)} pairs
            </span>
          </div>
        </div>
      </div>

      {/* Simplified Transfers List */}
      <div>
        <h3 className="text-sm sm:text-base font-semibold text-[#242831] dark:text-[#F1F2F6] mb-3">
          Recommended Direct Payments
        </h3>

        {transfers.length === 0 ? (
          <div className="rounded-lg border border-[#E5E0D5] dark:border-[#262C3D] bg-white dark:bg-[#161A26] p-8 text-center">
            <CheckCircle2 className="mx-auto h-9 w-9 text-[#B69A70] mb-2" />
            <h4 className="text-sm font-semibold text-[#242831] dark:text-[#F1F2F6]">
              All {trip.members.length} Members Are Settled
            </h4>
            <p className="text-xs text-[#6E7480] dark:text-[#989FAB] mt-1">
              No pending transfers remain in the group ledger.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {transfers.map((transfer, idx) => {
              const fromMember = trip.members.find((m) => m.id === transfer.fromMemberId);
              const toMember = trip.members.find((m) => m.id === transfer.toMemberId);
              const settled = isTransferSettled(transfer.fromMemberId, transfer.toMemberId);

              if (!fromMember || !toMember) return null;

              return (
                <div
                  key={idx}
                  className={`rounded-lg border p-4 transition-colors ${
                    settled
                      ? 'border-[#E5E0D5] bg-[#F4F1EA] dark:border-[#262C3D] dark:bg-[#161A26]/60 opacity-75'
                      : 'border-[#E5E0D5] bg-white dark:border-[#262C3D] dark:bg-[#161A26]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    {/* From Member */}
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-white font-semibold text-xs ${fromMember.avatarColor}`}
                      >
                        {fromMember.name.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs sm:text-sm font-semibold text-[#242831] dark:text-[#F1F2F6] truncate">
                          {fromMember.name}
                        </p>
                        <span className="text-[10px] text-rose-700 dark:text-rose-400 font-medium block">Pays</span>
                      </div>
                    </div>

                    {/* Transfer Amount Center Arrow */}
                    <div className="flex flex-col items-center shrink-0 px-2">
                      <span className="text-sm font-semibold tabular-nums text-[#171C2B] dark:text-[#F1F2F6] whitespace-nowrap">
                        {formatMoney(transfer.amount, trip.currency)}
                      </span>
                      <div className="flex items-center gap-1 text-[#8C929D] mt-0.5">
                        <span className="h-px w-4 bg-[#E5E0D5] dark:bg-[#262C3D]"></span>
                        <ArrowRight className="h-3.5 w-3.5 text-[#B69A70]" />
                      </div>
                    </div>

                    {/* To Member */}
                    <div className="flex items-center justify-end gap-2.5 min-w-0 flex-1 text-right">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs sm:text-sm font-semibold text-[#242831] dark:text-[#F1F2F6] truncate">
                          {toMember.name}
                        </p>
                        <span className="text-[10px] text-[#9A7D52] dark:text-[#B69A70] font-medium block">Receives</span>
                      </div>
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-white font-semibold text-xs ${toMember.avatarColor}`}
                      >
                        {toMember.name.slice(0, 2).toUpperCase()}
                      </div>
                    </div>
                  </div>

                  {/* Actions Bar */}
                  <div className="mt-3 pt-3 border-t border-[#E5E0D5] dark:border-[#262C3D] flex flex-wrap items-center justify-between gap-2">
                    {settled ? (
                      <div className="flex items-center justify-between w-full">
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#171C2B] dark:text-[#B69A70]">
                          <Check className="h-3.5 w-3.5 text-[#B69A70]" /> Settled
                        </span>
                        {currentMember?.id === transfer.toMemberId && (
                          <button
                            type="button"
                            onClick={() => handleUnmarkSettled(transfer.fromMemberId, transfer.toMemberId)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-700 hover:underline"
                            title="Undo this settlement"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Undo</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <>
                        {currentMember?.id === transfer.toMemberId ? (
                          <button
                            type="button"
                            onClick={() => handleMarkSettled(transfer)}
                            className="w-full sm:w-auto flex items-center justify-center gap-1.5 rounded-md bg-[#171C2B] hover:bg-[#232A3F] text-white px-3.5 py-2 text-xs font-medium transition-colors min-h-[38px] touch-manipulation"
                          >
                            <Check className="h-3.5 w-3.5 text-[#B69A70]" />
                            <span>Confirm Received ({formatMoney(transfer.amount, trip.currency)})</span>
                          </button>
                        ) : currentMember?.id === transfer.fromMemberId ? (
                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                            <button
                              type="button"
                              onClick={() => handleInitiatePayment(transfer, fromMember, toMember)}
                              className="w-full sm:w-auto flex items-center justify-center gap-2 rounded-md bg-[#171C2B] hover:bg-[#232A3F] text-white px-3.5 py-2 text-xs font-medium transition-colors min-h-[38px] touch-manipulation"
                            >
                              <QrCode className="h-3.5 w-3.5 text-[#B69A70]" />
                              <span>Pay {toMember.name.split(' ')[0]} via UPI</span>
                            </button>

                            <span className="w-full sm:w-auto inline-flex items-center justify-center gap-1 text-[11px] font-medium text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 px-2.5 py-1.5 rounded-md text-center">
                              <Clock className="h-3 w-3 shrink-0" />
                              <span>Awaiting {toMember.name.split(' ')[0]}</span>
                            </span>
                          </div>
                        ) : (
                          <span className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 text-[11px] font-medium text-[#6E7480] dark:text-[#989FAB] bg-[#F4F1EA] dark:bg-[#1E2433] border border-[#E5E0D5] dark:border-[#262C3D] px-3 py-1.5 rounded-md">
                            <Clock className="h-3 w-3 shrink-0" />
                            <span>Pending: {fromMember.name.split(' ')[0]} → {toMember.name.split(' ')[0]}</span>
                          </span>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Individual Net Balances */}
      <div>
        <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
          <h3 className="text-sm sm:text-base font-semibold text-[#242831] dark:text-[#F1F2F6]">
            {isOrganizer ? `Member Ledger (${balances.length})` : 'My Financial Summary'}
          </h3>
          {isOrganizer ? (
            <span className="text-[11px] font-medium text-[#171C2B] dark:text-[#B69A70] bg-[#EDE9E0] dark:bg-[#1E2433] px-2.5 py-0.5 rounded">
              Organizer View
            </span>
          ) : (
            <span className="text-[11px] text-[#6E7480] dark:text-[#989FAB]">
              Your balance in {trip.name}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {visibleBalances.map((b) => {
            const isZero = Math.abs(b.netBalance) <= 0.01;
            const isOwed = !isZero && b.netBalance > 0.01;
            const isDebt = !isZero && b.netBalance < -0.01;
            const isMe = b.member.id === currentMember?.id;

            return (
              <div
                key={b.member.id}
                className={`rounded-lg border bg-white dark:bg-[#161A26] p-4 ${
                  isMe
                    ? 'border-[#B69A70] dark:border-[#B69A70]/70'
                    : 'border-[#E5E0D5] dark:border-[#262C3D]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`flex h-8 w-8 items-center justify-center rounded-md text-white font-semibold text-xs shrink-0 ${b.member.avatarColor}`}
                    >
                      {b.member.name.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-xs font-semibold text-[#242831] dark:text-[#F1F2F6] flex items-center gap-1.5 truncate">
                        <span className="truncate">{b.member.name}</span>
                        {isMe && (
                          <span className="rounded bg-[#171C2B] dark:bg-[#262C3D] text-[#B69A70] text-[9px] font-medium px-1.5 py-0.5 shrink-0">
                            You
                          </span>
                        )}
                      </h4>
                      <p className={`text-[10px] font-mono truncate ${b.member.upiId ? 'text-[#242831] dark:text-[#F1F2F6]' : 'text-[#8C929D]'}`}>
                        {b.member.upiId ? b.member.upiId : 'No UPI set'}
                      </p>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <span
                      className={`text-sm font-semibold tabular-nums ${
                        isOwed
                          ? 'text-[#171C2B] dark:text-[#B69A70]'
                          : isDebt
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-[#8C929D]'
                      }`}
                    >
                      {isOwed ? `+${formatMoney(b.netBalance, trip.currency)}` : isDebt ? `-${formatMoney(Math.abs(b.netBalance), trip.currency)}` : 'Settled'}
                    </span>
                    <p className="text-[10px] text-[#8C929D]">
                      {isOwed ? 'Gets back' : isDebt ? 'Owes' : 'Even'}
                    </p>
                  </div>
                </div>

                <div className="mt-3 pt-2.5 border-t border-[#E5E0D5] dark:border-[#262C3D] text-[11px] text-[#6E7480] dark:text-[#989FAB] space-y-1">
                  <div className="flex justify-between">
                    <span>Paid for Bills</span>
                    <span className="font-medium tabular-nums text-[#242831] dark:text-[#F1F2F6]">
                      {formatMoney(b.totalDirectPaid, trip.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Share Consumed</span>
                    <span className="font-medium tabular-nums text-[#242831] dark:text-[#F1F2F6]">
                      {formatMoney(b.totalDirectConsumption, trip.currency)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {!isOrganizer && (
          <div className="mt-3 rounded-lg bg-[#EDE9E0] dark:bg-[#1E2433] border border-[#E5E0D5] dark:border-[#262C3D] p-3 text-xs text-[#6E7480] dark:text-[#989FAB]">
            The full group financial ledger for all {balances.length} members is only visible to the trip organizer.
          </div>
        )}
      </div>

      {/* Dynamic Payment QR Modal */}
      {selectedPayment && (
        <QRCodeModal
          isOpen={true}
          onClose={() => setSelectedPayment(null)}
          payeeUpi={selectedPayment.payeeUpi}
          payeeName={selectedPayment.payeeName}
          amount={selectedPayment.amount}
          note={selectedPayment.note}
          onSaveUpi={(newUpi) => {
            if (onUpdateMemberUpi) {
              onUpdateMemberUpi(selectedPayment.payeeName, newUpi);
            }
            setSelectedPayment({ ...selectedPayment, payeeUpi: newUpi });
          }}
        />
      )}

      {/* Request UPI Modal when receiving UPI is not set */}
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
            setSelectedPayment({
              payeeUpi: savedUpi,
              payeeName: requestUpiTarget.toMember.name,
              amount: requestUpiTarget.amount,
              note: `TripSettlement_${requestUpiTarget.fromMember.name.split(' ')[0]}`,
            });
          }}
        />
      )}
    </div>
  );
}
