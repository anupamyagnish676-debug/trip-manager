'use client';

import React, { useState, useEffect } from 'react';
import { X, Plus, Users, Edit3, User, Trash2 } from 'lucide-react';
import { Member, Category, Expense, ExpenseSplit, SplitType } from '@/types';
import { formatMoney, getCurrencySymbol } from '@/lib/currency';
import { isExpensePersonal, splitAmountEqually } from '@/lib/calculations';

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
  const [splitMode, setSplitMode] = useState<'all' | 'subset' | 'custom' | 'items'>('all');
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>(
    members.map((m) => m.id)
  );
  const [customAmounts, setCustomAmounts] = useState<Record<string, string>>({});
  const makeDefaultShares = () =>
    Object.fromEntries(members.map((m) => [m.id, 1])) as Record<string, number>;

  const [lineItems, setLineItems] = useState<
    { id: string; name: string; price: string; shares: Record<string, number> }[]
  >([
    { id: 'item-1', name: '', price: '', shares: makeDefaultShares() },
  ]);
  const [gstPercent, setGstPercent] = useState<string>('');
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
      setLineItems([
        { id: `item-${Date.now()}`, name: '', price: '', shares: makeDefaultShares() },
      ]);
      setGstPercent('');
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

  const itemsSubtotal = Math.round(
    lineItems.reduce((sum, item) => sum + (parseFloat(item.price) || 0), 0) * 100
  ) / 100;

  const gstRate = Math.max(0, parseFloat(gstPercent) || 0);
  const itemsWithGst = Math.round(itemsSubtotal * (1 + gstRate / 100) * 100) / 100;

  const applyGstPercent = (pctStr: string) => {
    setGstPercent(pctStr);
    const pct = Math.max(0, parseFloat(pctStr) || 0);
    if (itemsSubtotal > 0) {
      const nextTotal = Math.round(itemsSubtotal * (1 + pct / 100) * 100) / 100;
      setAmount(nextTotal.toString());
    }
  };

  const computeItemizedSplits = (seed: string, targetTotal: number): ExpenseSplit[] => {
    const memberTotals = new Map<string, number>();
    lineItems.forEach((item) => {
      const price = parseFloat(item.price) || 0;
      const activeShares = Object.entries(item.shares).filter(([, qty]) => qty > 0);
      const totalUnits = activeShares.reduce((s, [, qty]) => s + qty, 0);
      if (price <= 0 || totalUnits <= 0) return;

      // Expand into unit slots so splitAmountEqually rotates any leftover paisa fairly
      const unitSlots: string[] = [];
      activeShares.forEach(([memberId, qty]) => {
        for (let k = 0; k < qty; k++) unitSlots.push(memberId);
      });
      const unitSplits = splitAmountEqually(price, unitSlots, `${seed}-${item.id}`);
      unitSplits.forEach((s) => {
        memberTotals.set(s.memberId, (memberTotals.get(s.memberId) || 0) + s.amount);
      });
    });

    const entries = Array.from(memberTotals.entries()).filter(([, amt]) => amt > 0);
    if (entries.length === 0 || itemsSubtotal <= 0) return [];

    // Scale proportionally to match targetTotal (handles GST / service charge / discounts)
    const targetPaise = Math.round(targetTotal * 100);
    const rawPaise = entries.map(([memberId, amt]) => {
      const exact = (amt / itemsSubtotal) * targetPaise;
      const floored = Math.floor(exact);
      return { memberId, floored, frac: exact - floored };
    });

    let remainder = targetPaise - rawPaise.reduce((s, r) => s + r.floored, 0);
    const sortedByFrac = [...rawPaise].sort((a, b) => b.frac - a.frac);
    for (let i = 0; i < sortedByFrac.length && remainder > 0; i++) {
      sortedByFrac[i].floored += 1;
      remainder -= 1;
    }

    return rawPaise
      .filter((r) => r.floored > 0)
      .map((r) => ({ memberId: r.memberId, amount: r.floored / 100 }));
  };

  const itemizedPreviewSplits =
    splitMode === 'items' && itemsSubtotal > 0
      ? computeItemizedSplits('preview', totalAmount > 0 ? totalAmount : itemsWithGst)
      : [];

  const handleAddLineItem = () => {
    setLineItems((prev) => [
      ...prev,
      { id: `item-${Date.now()}-${prev.length}`, name: '', price: '', shares: makeDefaultShares() },
    ]);
  };

  const handleRemoveLineItem = (itemId: string) => {
    setLineItems((prev) => (prev.length > 1 ? prev.filter((i) => i.id !== itemId) : prev));
  };

  const adjustLineItemShare = (itemId: string, memberId: string, delta: number) => {
    setLineItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        const current = item.shares[memberId] || 0;
        const next = Math.max(0, current + delta);
        return {
          ...item,
          shares: { ...item.shares, [memberId]: next },
        };
      })
    );
  };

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
    const effectiveTotal =
      !isPersonal && splitMode === 'items' && totalAmount <= 0 ? itemsWithGst : totalAmount;
    if (effectiveTotal <= 0 || !title.trim()) return;

    const expenseId = expenseToEdit ? expenseToEdit.id : `exp-${Date.now()}`;
    let splits: ExpenseSplit[] = [];
    let splitType: SplitType = 'equal';

    if (isPersonal) {
      splitType = 'exact';
      const beneficiaryId = currentMember?.id || paidBy;
      splits = [{ memberId: beneficiaryId, amount: effectiveTotal, isPersonal: true }];
    } else if (splitMode === 'all') {
      splits = splitAmountEqually(
        effectiveTotal,
        members.map((m) => m.id),
        expenseId
      );
    } else if (splitMode === 'subset') {
      splits = splitAmountEqually(effectiveTotal, selectedMemberIds, expenseId);
    } else if (splitMode === 'items') {
      const invalidItem = lineItems.find((item) => {
        const totalUnits = Object.values(item.shares).reduce((s, q) => s + q, 0);
        return (parseFloat(item.price) || 0) > 0 && totalUnits <= 0;
      });
      if (invalidItem) {
        alert(`Select at least 1 friend for "${invalidItem.name || 'this item'}".`);
        return;
      }
      if (itemsSubtotal <= 0) {
        alert('Please enter prices for your line items.');
        return;
      }
      splitType = 'exact';
      splits = computeItemizedSplits(expenseId, effectiveTotal);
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
      id: expenseId,
      tripId: tripId || 'trip_default',
      title: title.trim(),
      amount: effectiveTotal,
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
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-2">
                    <button
                      type="button"
                      onClick={() => setSplitMode('all')}
                      className={`rounded-xl py-2.5 px-2 text-xs font-semibold border transition-all text-center touch-manipulation min-h-[40px] ${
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
                      className={`rounded-xl py-2.5 px-2 text-xs font-semibold border transition-all text-center touch-manipulation min-h-[40px] ${
                        splitMode === 'subset'
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Selected
                    </button>
                    <button
                      type="button"
                      onClick={() => setSplitMode('items')}
                      className={`rounded-xl py-2.5 px-2 text-xs font-semibold border transition-all text-center touch-manipulation min-h-[40px] ${
                        splitMode === 'items'
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      By Items
                    </button>
                    <button
                      type="button"
                      onClick={() => setSplitMode('custom')}
                      className={`rounded-xl py-2.5 px-2 text-xs font-semibold border transition-all text-center touch-manipulation min-h-[40px] ${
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

                {splitMode === 'items' && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 flex-wrap">
                      <span className="text-slate-600 dark:text-slate-300">
                        Items: <strong className="text-slate-900 dark:text-white">{formatMoney(itemsSubtotal, currency)}</strong>
                        {gstRate > 0 && itemsSubtotal > 0 && (
                          <span> + {gstRate}% GST = <strong className="text-slate-900 dark:text-white">{formatMoney(itemsWithGst, currency)}</strong></span>
                        )}
                        {totalAmount > 0 && (
                          <span>
                            {' '}• Bill: <strong className="text-slate-900 dark:text-white">{formatMoney(totalAmount, currency)}</strong>
                          </span>
                        )}
                      </span>
                      {itemsSubtotal > 0 && totalAmount <= 0 ? (
                        <button
                          type="button"
                          onClick={() => setAmount(itemsWithGst.toString())}
                          className="text-emerald-600 dark:text-emerald-400 font-bold hover:underline"
                        >
                          Use as Bill Total ({formatMoney(itemsWithGst, currency)})
                        </button>
                      ) : itemsSubtotal > 0 && totalAmount > 0 ? (
                        <span
                          className={`font-bold ${
                            Math.abs(totalAmount - itemsWithGst) < 0.01
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : totalAmount > itemsWithGst
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-sky-600 dark:text-sky-400'
                          }`}
                        >
                          {Math.abs(totalAmount - itemsWithGst) < 0.01
                            ? gstRate > 0
                              ? `Matched (incl. ${gstRate}% GST)`
                              : 'Matched'
                            : totalAmount > itemsWithGst
                            ? `+${formatMoney(totalAmount - itemsWithGst, currency)} extra scaled`
                            : `-${formatMoney(itemsWithGst - totalAmount, currency)} discount scaled`}
                        </span>
                      ) : null}
                    </div>

                    {/* Optional GST % Row */}
                    <div className="flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800/50 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 flex-wrap">
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        GST / Tax %
                      </span>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {['0', '5', '12', '18'].map((pct) => {
                          const isSelected = (gstPercent || '0') === pct;
                          return (
                            <button
                              key={pct}
                              type="button"
                              onClick={() => applyGstPercent(pct === '0' ? '' : pct)}
                              className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition-colors touch-manipulation ${
                                isSelected
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              {pct}%
                            </button>
                          );
                        })}
                        <div className="flex items-center gap-0.5">
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="any"
                            value={gstPercent}
                            onChange={(e) => applyGstPercent(e.target.value)}
                            placeholder="0"
                            className="w-12 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-1 text-right text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                          />
                          <span className="text-[11px] text-slate-400 font-semibold">%</span>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2 max-h-60 overflow-y-auto pr-0.5">
                      {lineItems.map((item, idx) => {
                        const priceVal = parseFloat(item.price) || 0;
                        const activeCount = Object.values(item.shares).filter((q) => q > 0).length;
                        const totalUnits = Object.values(item.shares).reduce((s, q) => s + q, 0);
                        const perUnit =
                          priceVal > 0 && totalUnits > 0 ? priceVal / totalUnits : 0;
                        return (
                          <div
                            key={item.id}
                            className="rounded-xl border border-slate-200 dark:border-slate-700 p-2.5 bg-white dark:bg-slate-900/70 space-y-2"
                          >
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={item.name}
                                onChange={(e) =>
                                  setLineItems((prev) =>
                                    prev.map((x) =>
                                      x.id === item.id ? { ...x, name: e.target.value } : x
                                    )
                                  )
                                }
                                placeholder={`Item #${idx + 1} (e.g. Chicken / Roti)`}
                                className="flex-1 min-w-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-sm sm:text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                              />
                              <div className="flex items-center gap-1 shrink-0">
                                <span className="text-xs text-slate-400">{currSym}</span>
                                <input
                                  type="number"
                                  inputMode="decimal"
                                  min="0"
                                  step="any"
                                  value={item.price}
                                  onChange={(e) =>
                                    setLineItems((prev) =>
                                      prev.map((x) =>
                                        x.id === item.id ? { ...x, price: e.target.value } : x
                                      )
                                    )
                                  }
                                  placeholder="0"
                                  className="w-20 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1.5 text-right text-sm sm:text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                                />
                              </div>
                              {lineItems.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveLineItem(item.id)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 shrink-0"
                                  title="Remove item"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>

                            <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                              <span>
                                Shared by {activeCount} ({totalUnits} {totalUnits === 1 ? 'share' : 'shares'})
                                {perUnit > 0 && ` • ${formatMoney(perUnit, currency)}/share`}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setLineItems((prev) =>
                                    prev.map((x) =>
                                      x.id === item.id
                                        ? {
                                            ...x,
                                            shares:
                                              activeCount === members.length
                                                ? {}
                                                : makeDefaultShares(),
                                          }
                                        : x
                                    )
                                  )
                                }
                                className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                              >
                                {activeCount === members.length ? 'Clear' : 'All (×1)'}
                              </button>
                            </div>

                            <div className="flex flex-wrap gap-1.5">
                              {members.map((m) => {
                                const qty = item.shares[m.id] || 0;
                                const active = qty > 0;
                                return active ? (
                                  <div
                                    key={m.id}
                                    className="inline-flex items-center rounded-lg bg-emerald-600 text-white border border-emerald-600 text-[11px] font-semibold overflow-hidden"
                                  >
                                    <button
                                      type="button"
                                      onClick={() => adjustLineItemShare(item.id, m.id, -1)}
                                      className="px-1.5 py-1 hover:bg-emerald-700 touch-manipulation"
                                      title="Decrease quantity"
                                    >
                                      −
                                    </button>
                                    <span className="px-1.5 py-1">
                                      {m.name.split(' ')[0]}
                                      {qty > 1 ? ` ×${qty}` : ''}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => adjustLineItemShare(item.id, m.id, 1)}
                                      className="px-1.5 py-1 hover:bg-emerald-700 touch-manipulation"
                                      title="Increase quantity (e.g. 2 rotis vs 4 rotis)"
                                    >
                                      +
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    key={m.id}
                                    type="button"
                                    onClick={() => adjustLineItemShare(item.id, m.id, 1)}
                                    className="px-2 py-1 rounded-lg text-[11px] font-semibold border bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 touch-manipulation"
                                  >
                                    {m.name.split(' ')[0]}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={handleAddLineItem}
                      className="w-full py-2 rounded-xl border border-dashed border-emerald-400 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 text-xs font-semibold hover:bg-emerald-50/50 dark:hover:bg-emerald-950/30 transition-colors"
                    >
                      + Add Another Item
                    </button>

                    {itemizedPreviewSplits.length > 0 && (
                      <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/70 p-2.5 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            Calculated Per-Friend Share
                          </p>
                          <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                            Total: {formatMoney(totalAmount > 0 ? totalAmount : itemsWithGst, currency)}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
                          {itemizedPreviewSplits.map((s) => {
                            const name =
                              members.find((m) => m.id === s.memberId)?.name.split(' ')[0] || 'Member';
                            return (
                              <span key={s.memberId} className="text-slate-700 dark:text-slate-200">
                                {name}: <strong>{formatMoney(s.amount, currency)}</strong>
                              </span>
                            );
                          })}
                        </div>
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
              disabled={(totalAmount <= 0 && !( !isPersonal && splitMode === 'items' && itemsSubtotal > 0 )) || !title.trim()}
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
