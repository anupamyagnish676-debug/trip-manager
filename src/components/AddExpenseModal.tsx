'use client';

import React, { useState, useEffect, useRef } from 'react';
import { X, Plus, Users, Wallet, Tag, Edit3, Camera, Loader2, Sparkles } from 'lucide-react';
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
  const [isScanningReceipt, setIsScanningReceipt] = useState(false);
  const [scanStatusMsg, setScanStatusMsg] = useState<string | null>(null);
  const receiptInputRef = useRef<HTMLInputElement | null>(null);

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

  const handleReceiptScan = (file: File) => {
    if (file.size > 6 * 1024 * 1024) {
      setScanStatusMsg('Receipt file must be under 6MB.');
      return;
    }
    setIsScanningReceipt(true);
    setScanStatusMsg(null);
    const reader = new FileReader();
    reader.onloadend = async () => {
      try {
        const res = await fetch('/api/rag/scan-receipt', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dataUrl: reader.result as string }),
        });
        const result = await res.json();
        if (result?.success && result.data) {
          if (result.data.title) setTitle(result.data.title);
          if (result.data.amount) setAmount(String(result.data.amount));
          if (result.data.category) setCategory(result.data.category);
          if (result.data.notes && !notes) setNotes(result.data.notes);
          setScanStatusMsg('Receipt scanned — review and save below.');
        } else {
          setScanStatusMsg('Could not read receipt clearly. Please enter manually.');
        }
      } catch {
        setScanStatusMsg('Receipt scan failed. Please enter manually.');
      } finally {
        setIsScanningReceipt(false);
      }
    };
    reader.readAsDataURL(file);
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
      paidAt: expenseToEdit ? expenseToEdit.paidAt : new Date().toISOString().split('T')[0],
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
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 overflow-y-auto animate-in fade-in duration-200">
      <div className="relative w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white p-5 sm:p-6 shadow-2xl dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 max-h-[90vh] overflow-y-auto">
        <button
          onClick={onClose}
          className="absolute right-3 top-3 sm:right-4 sm:top-4 rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 touch-manipulation"
        >
          <X className="h-5 w-5" />
        </button>

        <h3 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2 pr-8">
          <span>{expenseToEdit ? '✏️' : '➕'}</span> {expenseToEdit ? 'Edit Trip Expense' : 'Log New Trip Expense'}
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          {expenseToEdit
            ? 'Adjust who paid, bill amount, or split breakdown'
            : 'Record a shared group bill or track your private personal expense'}
        </p>

        {/* ── Group vs Personal Expense Switcher ── */}
        <div className="mt-4 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setIsPersonal(false)}
            className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-bold transition-all touch-manipulation ${
              !isPersonal
                ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-sm border border-emerald-500/30'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>👥 Group Expense (Split)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setIsPersonal(true);
              if (currentMember) setPaidBy(currentMember.id);
            }}
            className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-bold transition-all touch-manipulation ${
              isPersonal
                ? 'bg-white dark:bg-slate-900 text-purple-700 dark:text-purple-300 shadow-sm border border-purple-500/30'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <span>👤 Personal (Just for Me)</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {/* Optional AI Receipt Scanner */}
          {!expenseToEdit && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 px-3 py-2">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 truncate">
                  {scanStatusMsg || 'Auto-fill from a receipt photo (Optional)'}
                </span>
              </div>
              <input
                ref={receiptInputRef}
                type="file"
                accept="image/*,application/pdf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleReceiptScan(f);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={isScanningReceipt}
                onClick={() => receiptInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 shrink-0 disabled:opacity-50"
              >
                {isScanningReceipt ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" />
                    <span>Scanning...</span>
                  </>
                ) : (
                  <>
                    <Camera className="h-3 w-3 text-indigo-500" />
                    <span>Scan Receipt</span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* Title & Amount */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Description / Title *
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Riverside Cafe Lunch"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5 sm:py-2 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Amount ({currSym}) *
              </label>
              <input
                type="number"
                required
                min="1"
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder={`${currSym} 0`}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5 sm:py-2 text-base sm:text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          {/* Category */}
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Category
            </label>
            <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
              {CATEGORIES.map((cat) => (
                <button
                  type="button"
                  key={cat.value}
                  onClick={() => setCategory(cat.value)}
                  className={`flex flex-col items-center justify-center rounded-xl p-1.5 sm:p-2 text-xs border transition-all touch-manipulation ${
                    category === cat.value
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 font-bold'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <span className="text-base sm:text-lg">{cat.icon}</span>
                  <span className="truncate w-full text-center mt-1 text-[10px] sm:text-[11px]">{cat.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Paid By Selector */}
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Who Paid for This?
            </label>
            <select
              value={paidBy}
              onChange={(e) => setPaidBy(e.target.value)}
              disabled={isPersonal && Boolean(currentMember)}
              className={`w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5 sm:py-2 text-base sm:text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 ${
                isPersonal ? 'focus:ring-purple-500 bg-purple-50/30 dark:bg-purple-950/20' : 'focus:ring-emerald-500'
              }`}
            >
              {isPersonal && currentMember ? (
                <option value={currentMember.id}>
                  👤 {currentMember.name} (Yourself)
                </option>
              ) : (
                members.map((m) => (
                  <option key={m.id} value={m.id}>
                    👤 {m.name}
                  </option>
                ))
              )}
            </select>
            {isPersonal && currentMember && (
              <p className="text-[10px] text-purple-600 dark:text-purple-400 mt-1 font-medium">
                🔒 Personal spend is strictly for your own private purchases ({currentMember.name}).
              </p>
            )}
          </div>

          {/* Split Mode Options or Personal Notice */}
          {isPersonal ? (
            <div className="rounded-2xl border border-purple-200 dark:border-purple-900/60 bg-purple-50/70 dark:bg-purple-950/30 p-3.5 space-y-1.5 animate-in fade-in">
              <div className="flex items-center gap-2">
                <span className="text-base">👤</span>
                <h4 className="text-xs font-bold text-purple-900 dark:text-purple-200">
                  Personal Expense (Paid by You)
                </h4>
              </div>
              <p className="text-[11px] text-purple-700 dark:text-purple-300 leading-relaxed">
                You paid directly out of your own pocket. This is tracked strictly in your private personal budget and will <strong>NOT</strong> create any debt with other friends.
              </p>
            </div>
          ) : (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  How to Split?
                </label>
                <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    onClick={() => setSplitMode('all')}
                    className={`rounded-xl py-2 px-2 text-[11px] sm:text-xs font-semibold border transition-all text-center touch-manipulation ${
                      splitMode === 'all'
                        ? 'border-emerald-500 bg-emerald-500 text-white'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    All Friends
                  </button>
                  <button
                    type="button"
                    onClick={() => setSplitMode('subset')}
                    className={`rounded-xl py-2 px-2 text-[11px] sm:text-xs font-semibold border transition-all text-center touch-manipulation ${
                      splitMode === 'subset'
                        ? 'border-emerald-500 bg-emerald-500 text-white'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Selected Only
                  </button>
                  <button
                    type="button"
                    onClick={() => setSplitMode('custom')}
                    className={`rounded-xl py-2 px-2 text-[11px] sm:text-xs font-semibold border transition-all text-center touch-manipulation ${
                      splitMode === 'custom'
                        ? 'border-emerald-500 bg-emerald-500 text-white'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Exact Amounts
                  </button>
                </div>
              </div>

              {/* Conditional Split Pickers */}
              {splitMode === 'all' && totalAmount > 0 && (
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 text-xs text-slate-600 dark:text-slate-300 flex justify-between items-center">
                  <span>Split across all {members.length} members:</span>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">
                    {formatMoney(totalAmount / members.length, currency)} / person
                  </span>
                </div>
              )}

              {splitMode === 'subset' && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 max-h-40 overflow-y-auto space-y-1.5">
                  <p className="text-[11px] text-slate-400 mb-2">Check the friends who participated:</p>
                  <div className="grid grid-cols-2 gap-2">
                    {members.map((m) => {
                      const isChecked = selectedMemberIds.includes(m.id);
                      return (
                        <label
                          key={m.id}
                          className={`flex items-center gap-2 rounded-lg p-2 text-xs cursor-pointer border ${
                            isChecked
                              ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/40 text-slate-900 dark:text-white font-medium'
                              : 'border-slate-200 dark:border-slate-800 text-slate-500'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleMemberSelection(m.id)}
                            className="rounded text-emerald-600 focus:ring-emerald-500"
                          />
                          <span className="truncate">{m.name}</span>
                        </label>
                      );
                    })}
                  </div>
                  {selectedMemberIds.length > 0 && totalAmount > 0 && (
                    <div className="mt-2 text-right text-xs font-bold text-emerald-600 dark:text-emerald-400">
                      {formatMoney(totalAmount / selectedMemberIds.length, currency)} per participant
                    </div>
                  )}
                </div>
              )}

              {splitMode === 'custom' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px] px-1 bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700">
                    <span className="text-slate-600 dark:text-slate-300">
                      Allocated: <strong className="text-slate-900 dark:text-white">{formatMoney(allocatedTotal, currency)}</strong> of {formatMoney(totalAmount, currency)}
                    </span>
                    <span className={`font-bold ${
                      Math.abs(remainingToAllocate) < 0.01
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : remainingToAllocate > 0
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}>
                      {Math.abs(remainingToAllocate) < 0.01
                        ? '✅ Exactly Matched'
                        : remainingToAllocate > 0
                        ? `${formatMoney(remainingToAllocate, currency)} remaining`
                        : `${formatMoney(Math.abs(remainingToAllocate), currency)} over bill`}
                    </span>
                  </div>

                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 max-h-48 overflow-y-auto space-y-2">
                    {members.map((m) => (
                      <div key={m.id} className="flex items-center justify-between text-xs gap-2">
                        <span className="text-slate-700 dark:text-slate-300 truncate w-36 font-medium">{m.name}</span>
                        <div className="flex items-center gap-1">
                          <span className="text-slate-400">{currSym}</span>
                          <input
                            type="number"
                            placeholder="0"
                            min="0"
                            step="any"
                            value={customAmounts[m.id] || ''}
                            onChange={(e) => handleCustomAmountChange(m.id, e.target.value)}
                            className="w-24 rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1 text-right text-xs bg-white dark:bg-slate-900 font-bold"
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
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Notes (Optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Bill paid via Rohan GPay, receipt attached"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {/* Submit */}
          <div className="pt-2">
            <button
              type="submit"
              disabled={totalAmount <= 0 || !title.trim()}
              className={`w-full flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold text-white shadow-lg disabled:opacity-50 transition-all active:scale-98 min-h-[44px] touch-manipulation ${
                isPersonal
                  ? 'bg-purple-600 hover:bg-purple-700 shadow-purple-600/30'
                  : 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/30'
              }`}
            >
              {expenseToEdit ? <Edit3 className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {expenseToEdit
                ? (isPersonal ? 'Save Personal Spend' : 'Save Changes & Recalculate')
                : (isPersonal ? 'Save Personal Spend (Just for Me)' : 'Save Expense & Update Balances')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
