'use client';

import React, { useState, useEffect } from 'react';
import { X, Plus, Users, Edit3, User } from 'lucide-react';
import { Member, Category, Expense, ExpenseSplit, SplitType } from '@/types';
import { formatMoney, getCurrencySymbol } from '@/lib/currency';
import { isExpensePersonal } from '@/lib/calculations';

interface AddExpenseModalProps {
  isOpen: boolean;
  onClose: () => void;
  members: Member[];
  currentMember?: Member | null;
  onAddExpense: (expense: Expense) => void;
  onUpdateExpense?: (expense: Expense) => void;
  expenseToEdit?: Expense | null;
  potBalance?: number;
  tripId?: string;
  currency?: string;
}

const CATEGORIES: { label: string; value: Category; icon: string }[] = [
  { label: 'Food & Meals', value: 'food', icon: '🍽️' },
  { label: 'Stay / Hotel', value: 'stay', icon: '🏨' },
  { label: 'Travel / Cab', value: 'travel', icon: '🚕' },
  { label: 'Fuel & Tolls', value: 'fuel', icon: '⛽' },
  { label: 'Activities & Sports', value: 'activities', icon: '⛷️' },
  { label: 'Drinks & Party', value: 'drinks', icon: '🍻' },
  { label: 'Groceries', value: 'groceries', icon: '🛒' },
  { label: 'Misc', value: 'misc', icon: '✨' },
];

export function AddExpenseModal({
  isOpen,
  onClose,
  members,
  currentMember,
  onAddExpense,
  onUpdateExpense,
  expenseToEdit,
  potBalance,
  tripId,
  currency,
}: AddExpenseModalProps) {
  const [isPersonal, setIsPersonal] = useState<boolean>(false);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<Category>('food');
  const [paidBy, setPaidBy] = useState<string>(currentMember?.id || members[0]?.id || '');
  const [splitMode, setSplitMode] = useState<'all' | 'subset' | 'custom'>('all');
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>(
    members.map((m) => m.id)
  );
  const [customAmounts, setCustomAmounts] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState('');

  const currSym = getCurrencySymbol(currency);

  useEffect(() => {
    if (expenseToEdit) {
      const expIsPersonal = isExpensePersonal(expenseToEdit);
      setIsPersonal(expIsPersonal);
      setTitle(expenseToEdit.title);
      setAmount(expenseToEdit.amount.toString());
      setCategory(expenseToEdit.category);
      setPaidBy(expenseToEdit.paidBy || currentMember?.id || members[0]?.id || '');
      setNotes(expenseToEdit.notes || '');
      if (expenseToEdit.splitType === 'exact') {
        setSplitMode('custom');
        const custom: Record<string, string> = {};
        expenseToEdit.splits.forEach((s) => {
          custom[s.memberId] = s.amount.toString();
        });
        setCustomAmounts(custom);
      } else if (expenseToEdit.splits.length === members.length) {
        setSplitMode('all');
        setSelectedMemberIds(members.map((m) => m.id));
      } else {
        setSplitMode('subset');
        setSelectedMemberIds(expenseToEdit.splits.map((s) => s.memberId));
      }
    } else {
      setIsPersonal(false);
      setTitle('');
      setAmount('');
      setCategory('food');
      setPaidBy(currentMember?.id || members[0]?.id || '');
      setSplitMode('all');
      setSelectedMemberIds(members.map((m) => m.id));
      setCustomAmounts({});
      setNotes('');
    }
  }, [expenseToEdit, isOpen, members, currentMember]);

  if (!isOpen) return null;

  const totalAmount = parseFloat(amount) || 0;

  const allocatedTotal = Object.values(customAmounts).reduce(
    (sum, val) => sum + (parseFloat(val) || 0),
    0
  );
  const remainingToAllocate = Math.round((totalAmount - allocatedTotal) * 100) / 100;

  const toggleMemberSelection = (id: string) => {
    if (selectedMemberIds.includes(id)) {
      if (selectedMemberIds.length > 1) {
        setSelectedMemberIds(selectedMemberIds.filter((mId) => mId !== id));
      }
    } else {
      setSelectedMemberIds([...selectedMemberIds, id]);
    }
  };

  const handleCustomAmountChange = (memberId: string, val: string) => {
    setCustomAmounts((prev) => ({
      ...prev,
      [memberId]: val,
    }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (totalAmount <= 0 || !title.trim()) return;

    let splits: ExpenseSplit[] = [];
    let splitType: SplitType = 'equal';

    if (isPersonal) {
      splitType = 'exact';
      const beneficiaryId = currentMember?.id || paidBy;
      splits = [{ memberId: beneficiaryId, amount: totalAmount, isPersonal: true }];
    } else if (splitMode === 'all') {
      const perHead = Math.round((totalAmount / members.length) * 100) / 100;
      splits = members.map((m) => ({ memberId: m.id, amount: perHead }));
    } else if (splitMode === 'subset') {
      const perHead = Math.round((totalAmount / selectedMemberIds.length) * 100) / 100;
      splits = selectedMemberIds.map((id) => ({ memberId: id, amount: perHead }));
    } else {
      splitType = 'exact';
      splits = members
        .map((m) => ({
          memberId: m.id,
          amount: parseFloat(customAmounts[m.id] || '0') || 0,
        }))
        .filter((s) => s.amount > 0);
    }

    const finalExpense: Expense = {
      id: expenseToEdit ? expenseToEdit.id : `exp-${Date.now()}`,
      tripId: tripId || 'trip_default',
      title: title.trim(),
      amount: totalAmount,
      category,
      paidBy,
      paidAt: expenseToEdit ? expenseToEdit.paidAt : new Date().toISOString(),
      splitType,
      splits,
      notes: notes.trim() || undefined,
      isPersonal: Boolean(isPersonal),
    };

    if (expenseToEdit && onUpdateExpense) {
      onUpdateExpense(finalExpense);
    } else {
      onAddExpense(finalExpense);
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in duration-200">
      <div className="relative w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 shadow-2xl border-t sm:border border-slate-200 dark:border-slate-800 max-h-[92dvh] sm:max-h-[90vh] flex flex-col overflow-hidden animate-slideUp sm:animate-scaleIn">
        {/* Mobile Drag Handle */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <div className="h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        {/* Sticky Header */}
        <div className="px-4 sm:px-6 pt-2 sm:pt-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
              {expenseToEdit ? 'Edit Trip Expense' : 'Log New Expense'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {expenseToEdit
                ? 'Adjust payer, amount, or split breakdown'
                : 'Shared group bill or private personal spend'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="h-9 w-9 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 touch-manipulation shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="px-4 sm:px-6 py-4 space-y-4 overflow-y-auto flex-1">
            {/* Group vs Personal Expense Switcher */}
            <div className="p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => setIsPersonal(false)}
                className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl text-xs font-semibold transition-all touch-manipulation min-h-[42px] ${
                  !isPersonal
                    ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-xs border border-emerald-500/30'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Users className="h-3.5 w-3.5 shrink-0" />
                <span>Group Split</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsPersonal(true);
                  if (currentMember) setPaidBy(currentMember.id);
                }}
                className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl text-xs font-semibold transition-all touch-manipulation min-h-[42px] ${
                  isPersonal
                    ? 'bg-white dark:bg-slate-900 text-purple-700 dark:text-purple-300 shadow-xs border border-purple-500/30'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <User className="h-3.5 w-3.5 shrink-0" />
                <span>Personal Only</span>
              </button>
            </div>

            {/* Title & Amount */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Description / Title *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Riverside Cafe Lunch"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Amount ({currSym}) *
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  required
                  min="1"
                  step="any"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder={`${currSym} 0`}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-base sm:text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 min-h-[44px]"
                />
              </div>
            </div>

            {/* Category */}
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Category
              </label>
              <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
                {CATEGORIES.map((cat) => (
                  <button
                    type="button"
                    key={cat.value}
                    onClick={() => setCategory(cat.value)}
                    className={`flex flex-col items-center justify-center rounded-xl py-2 px-1 text-xs border transition-all touch-manipulation min-h-[56px] ${
                      category === cat.value
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 font-semibold'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <span className="text-base sm:text-lg leading-none">{cat.icon}</span>
                    <span className="truncate w-full text-center mt-1.5 text-[10px] sm:text-[11px]">{cat.label.split(' ')[0]}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Paid By Selector */}
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Who Paid?
              </label>
              <select
                value={paidBy}
                onChange={(e) => setPaidBy(e.target.value)}
                disabled={isPersonal && Boolean(currentMember)}
                className={`w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-base sm:text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 min-h-[44px] ${
                  isPersonal ? 'focus:ring-purple-500 bg-purple-50/30 dark:bg-purple-950/20' : 'focus:ring-emerald-500'
                }`}
              >
                {isPersonal && currentMember ? (
                  <option value={currentMember.id}>
                    {currentMember.name} (Yourself)
                  </option>
                ) : (
                  members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))
                )}
              </select>
              {isPersonal && currentMember && (
                <p className="text-[11px] text-purple-600 dark:text-purple-400 mt-1 font-medium">
                  Private personal spend for {currentMember.name} only.
                </p>
              )}
            </div>

            {/* Split Mode Options or Personal Notice */}
            {isPersonal ? (
              <div className="rounded-2xl border border-purple-200 dark:border-purple-900/60 bg-purple-50/70 dark:bg-purple-950/30 p-3.5 space-y-1">
                <h4 className="text-xs font-bold text-purple-900 dark:text-purple-200">
                  Personal Expense (Private)
                </h4>
                <p className="text-[11px] text-purple-700 dark:text-purple-300 leading-relaxed">
                  Tracked strictly in your private personal budget and will <strong>NOT</strong> create any group debt or appear to other friends.
                </p>
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    How to Split?
                  </label>
                  <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                    <button
                      type="button"
                      onClick={() => setSplitMode('all')}
                      className={`rounded-xl py-2.5 px-2 text-xs font-semibold border transition-all text-center touch-manipulation min-h-[42px] ${
                        splitMode === 'all'
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      All Friends
                    </button>
                    <button
                      type="button"
                      onClick={() => setSplitMode('subset')}
                      className={`rounded-xl py-2.5 px-2 text-xs font-semibold border transition-all text-center touch-manipulation min-h-[42px] ${
                        splitMode === 'subset'
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Selected
                    </button>
                    <button
                      type="button"
                      onClick={() => setSplitMode('custom')}
                      className={`rounded-xl py-2.5 px-2 text-xs font-semibold border transition-all text-center touch-manipulation min-h-[42px] ${
                        splitMode === 'custom'
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Exact
                    </button>
                  </div>
                </div>

                {/* Conditional Split Pickers */}
                {splitMode === 'all' && totalAmount > 0 && (
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 text-xs text-slate-600 dark:text-slate-300 flex justify-between items-center border border-slate-200/70 dark:border-slate-700/60">
                    <span>Split across {members.length} friends:</span>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">
                      {formatMoney(totalAmount / members.length, currency)} / person
                    </span>
                  </div>
                )}

                {splitMode === 'subset' && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 max-h-44 overflow-y-auto space-y-2">
                    <p className="text-[11px] text-slate-400">Select friends included in this bill:</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {members.map((m) => {
                        const isChecked = selectedMemberIds.includes(m.id);
                        return (
                          <label
                            key={m.id}
                            className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs cursor-pointer border min-h-[42px] touch-manipulation ${
                              isChecked
                                ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/40 text-slate-900 dark:text-white font-semibold'
                                : 'border-slate-200 dark:border-slate-800 text-slate-500'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleMemberSelection(m.id)}
                              className="h-4 w-4 rounded text-emerald-600 focus:ring-emerald-500 shrink-0"
                            />
                            <span className="truncate">{m.name}</span>
                          </label>
                        );
                      })}
                    </div>
                    {selectedMemberIds.length > 0 && totalAmount > 0 && (
                      <div className="pt-1 text-right text-xs font-bold text-emerald-600 dark:text-emerald-400">
                        {formatMoney(totalAmount / selectedMemberIds.length, currency)} / person
                      </div>
                    )}
                  </div>
                )}

                {splitMode === 'custom' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700">
                      <span className="text-slate-600 dark:text-slate-300">
                        Allocated: <strong className="text-slate-900 dark:text-white">{formatMoney(allocatedTotal, currency)}</strong>
                      </span>
                      <span className={`font-bold ${
                        Math.abs(remainingToAllocate) < 0.01
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : remainingToAllocate > 0
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}>
                        {Math.abs(remainingToAllocate) < 0.01
                          ? 'Matched'
                          : remainingToAllocate > 0
                          ? `${formatMoney(remainingToAllocate, currency)} left`
                          : `${formatMoney(Math.abs(remainingToAllocate), currency)} over`}
                      </span>
                    </div>

                    <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 max-h-48 overflow-y-auto space-y-2">
                      {members.map((m) => (
                        <div key={m.id} className="flex items-center justify-between text-xs gap-2">
                          <span className="text-slate-700 dark:text-slate-300 truncate flex-1 font-medium">{m.name}</span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-slate-400">{currSym}</span>
                            <input
                              type="number"
                              inputMode="decimal"
                              placeholder="0"
                              min="0"
                              step="any"
                              value={customAmounts[m.id] || ''}
                              onChange={(e) => handleCustomAmountChange(m.id, e.target.value)}
                              className="w-24 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-right text-base sm:text-xs bg-white dark:bg-slate-900 font-bold min-h-[38px]"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {/* Optional Notes */}
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Notes (Optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Paid via UPI, bill details"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 min-h-[44px]"
              />
            </div>
          </div>

          {/* Sticky Mobile Footer Submit Button */}
          <div className="px-4 sm:px-6 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
            <button
              type="submit"
              disabled={totalAmount <= 0 || !title.trim()}
              className={`w-full flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold text-white shadow-md disabled:opacity-50 transition-all active:scale-98 min-h-[48px] touch-manipulation ${
                isPersonal
                  ? 'bg-purple-600 hover:bg-purple-700 shadow-purple-600/20'
                  : 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/20'
              }`}
            >
              {expenseToEdit ? <Edit3 className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              <span>
                {expenseToEdit
                  ? (isPersonal ? 'Save Personal Spend' : 'Save Changes')
                  : (isPersonal ? 'Save Personal Spend' : 'Save Expense')}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
