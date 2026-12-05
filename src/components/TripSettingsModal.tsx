'use client';

import React, { useState } from 'react';
import { X, Check, Trash2, Plus, RotateCcw, Shield } from 'lucide-react';
import { Trip, Member } from '@/types';
import { SUPPORTED_CURRENCIES } from '@/lib/currency';
import { rebalanceTripOnMemberRemoval, rebalanceTripOnMemberAddition } from '@/lib/ledgerSync';

interface TripSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  trip: Trip;
  onSaveTrip: (updatedTrip: Trip) => void;
  onClearAllData: () => void;
  onDeleteTrip?: () => void;
}

export function TripSettingsModal({
  isOpen,
  onClose,
  trip,
  onSaveTrip,
  onClearAllData,
  onDeleteTrip,
}: TripSettingsModalProps) {
  const [tripName, setTripName] = useState(trip.name);
  const [destination, setDestination] = useState(trip.destination);
  const [currency, setCurrency] = useState(trip.currency || 'INR');
  const [members, setMembers] = useState<Member[]>(trip.members);
  const [newMemberName, setNewMemberName] = useState('');

  const defaultLead =
    trip.members.find((m) => m.id === trip.financeLeadId) ||
    trip.members.find((m) => m.isFinanceLead || m.role === 'finance_manager') ||
    trip.members.find((m) => m.name.toLowerCase().includes('yagnish')) ||
    trip.members[0] ||
    { id: 'm_lead', name: 'Trip Manager' };

  const defaultTripManager =
    trip.members.find((m) => m.role === 'trip_manager') ||
    trip.members.find((m) => m.name.toLowerCase().includes('yagnish')) ||
    defaultLead;

  const [selectedTripManagerId, setSelectedTripManagerId] = useState<string>(
    defaultTripManager?.id || trip.members[0]?.id || ''
  );
  const [selectedFinanceLeadId, setSelectedFinanceLeadId] = useState<string>(
    defaultLead?.id || trip.members[0]?.id || ''
  );

  if (!isOpen) return null;

  const handleAddMember = () => {
    if (!newMemberName.trim()) return;
    const colors = [
      'bg-emerald-600', 'bg-blue-600', 'bg-purple-600', 'bg-pink-600',
      'bg-amber-600', 'bg-teal-600', 'bg-indigo-600', 'bg-rose-600',
    ];
    const slug = newMemberName.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    const newMember: Member = {
      id: `m-${Date.now()}`,
      name: newMemberName.trim(),
      loginId: slug,
      password: `${slug}123`,
      role: 'member',
      avatarColor: colors[members.length % colors.length],
    };
    setMembers([...members, newMember]);
    setNewMemberName('');
  };

  const handleDeleteMember = (id: string) => {
    if (members.length <= 1) {
      alert('A trip needs at least 1 member!');
      return;
    }
    setMembers(members.filter((m) => m.id !== id));
  };

  const handleSave = () => {
    let currentWorkingTrip: Trip = { ...trip };

    // Rebalance expenses safely for removed members
    const removedMemberIds = trip.members
      .map((m) => m.id)
      .filter((id) => !members.some((m) => m.id === id));

    for (const remId of removedMemberIds) {
      const { updatedTrip } = rebalanceTripOnMemberRemoval(currentWorkingTrip, remId);
      currentWorkingTrip = updatedTrip;
    }

    // Rebalance equal expenses for newly added members
    const addedMembers = members.filter((m) => !trip.members.some((old) => old.id === m.id));
    for (const newM of addedMembers) {
      const { updatedTrip } = rebalanceTripOnMemberAddition(currentWorkingTrip, newM, true);
      currentWorkingTrip = updatedTrip;
    }

    const updatedMembers = currentWorkingTrip.members.map((m) => {
      const isFm = m.id === selectedFinanceLeadId;
      const isTm = m.id === selectedTripManagerId;
      return {
        ...m,
        isFinanceLead: isFm,
        role: isTm && !isFm
          ? ('trip_manager' as const)
          : isFm
          ? ('finance_manager' as const)
          : m.role === 'finance_manager' || m.role === 'trip_manager'
          ? ('member' as const)
          : m.role,
      };
    });

    const updated: Trip = {
      ...currentWorkingTrip,
      name: tripName.trim() || 'Our Trip Group',
      destination: destination.trim() || 'Worldwide',
      currency,
      financeLeadId: selectedFinanceLeadId,
      members: updatedMembers,
    };
    onSaveTrip(updated);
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
              Trip Settings
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Manage trip details, currency, manager, and members.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="h-9 w-9 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 touch-manipulation shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="px-4 sm:px-6 py-4 space-y-5 overflow-y-auto flex-1">
          {/* 1. Trip Info & Currency */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Trip Title *
              </label>
              <input
                type="text"
                value={tripName}
                onChange={(e) => setTripName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-base sm:text-sm font-medium text-slate-900 dark:text-white min-h-[44px]"
                placeholder="e.g. Tokyo Offsite"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Destination
              </label>
              <input
                type="text"
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-base sm:text-sm font-medium text-slate-900 dark:text-white min-h-[44px]"
                placeholder="e.g. Tokyo, Japan"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Currency *
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5 text-base sm:text-sm font-medium text-slate-900 dark:text-white min-h-[44px]"
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 2. Designated Trip Manager & Finance Manager */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <Shield className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                  <span>Designated Trip Manager (TM)</span>
                </label>
                <select
                  value={selectedTripManagerId}
                  onChange={(e) => setSelectedTripManagerId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-base sm:text-sm font-semibold text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-sky-500 min-h-[44px]"
                >
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} (@{m.loginId})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <Shield className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Designated Finance Manager (FM)</span>
                </label>
                <select
                  value={selectedFinanceLeadId}
                  onChange={(e) => setSelectedFinanceLeadId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-base sm:text-sm font-semibold text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500 min-h-[44px]"
                >
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} (@{m.loginId})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {defaultLead && selectedFinanceLeadId !== defaultLead.id && (
              <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs">
                <span className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                  Restore {defaultLead.name} as FM?
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedFinanceLeadId(defaultLead.id)}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold text-[11px] flex items-center gap-1 shrink-0"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Restore</span>
                </button>
              </div>
            )}
          </div>

          {/* 3. Manage Members */}
          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider">
              Trip Members ({members.length})
            </h4>

            <div className="max-h-44 overflow-y-auto space-y-1.5 pr-0.5">
              {members.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2 text-xs border border-slate-200/80 dark:border-slate-700/70"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`flex h-7 w-7 items-center justify-center rounded-lg text-white text-[10px] font-bold shrink-0 ${m.avatarColor}`}
                    >
                      {m.name.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <span className="font-semibold text-slate-800 dark:text-slate-200 truncate block">
                        {m.name}
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono">@{m.loginId}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {m.id === selectedFinanceLeadId ? (
                      <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-800 px-2 py-0.5 rounded-md">
                        Manager
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleDeleteMember(m.id)}
                        className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors touch-manipulation"
                        title="Remove Member"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Add Member inline */}
            <div className="flex gap-2">
              <input
                type="text"
                value={newMemberName}
                onChange={(e) => setNewMemberName(e.target.value)}
                placeholder="Add friend name..."
                className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2.5 text-base sm:text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-white min-h-[44px]"
              />
              <button
                type="button"
                onClick={handleAddMember}
                className="flex items-center gap-1 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-slate-900 px-4 py-2 text-xs font-semibold touch-manipulation min-h-[44px] shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </button>
            </div>
          </div>

          {/* 4. Danger Zone */}
          <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="rounded-2xl border border-rose-200/80 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div>
                <h4 className="text-xs font-semibold text-rose-800 dark:text-rose-300">
                  Clear Expenses &amp; Rounds
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Reset bills to 0 while keeping members
                </p>
              </div>
              <button
                type="button"
                onClick={onClearAllData}
                className="rounded-xl border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950 text-rose-700 dark:text-rose-300 px-3.5 py-2 text-xs font-semibold transition-colors touch-manipulation min-h-[38px] self-start sm:self-auto"
              >
                Reset to 0
              </button>
            </div>

            {onDeleteTrip && (
              <div className="rounded-2xl border border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div>
                  <h4 className="text-xs font-semibold text-rose-900 dark:text-rose-200">
                    Delete Entire Trip
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Permanently wipe this trip from cloud
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onDeleteTrip}
                  className="rounded-xl bg-rose-600 hover:bg-rose-700 text-white px-3.5 py-2 text-xs font-semibold transition-colors flex items-center gap-1.5 touch-manipulation min-h-[38px] self-start sm:self-auto"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete Trip</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Sticky Footer Save Button */}
        <div className="px-4 sm:px-6 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
          <button
            type="button"
            onClick={handleSave}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-3 text-sm font-semibold shadow-md transition-all active:scale-98 touch-manipulation min-h-[48px]"
          >
            <Check className="h-4 w-4" />
            <span>Save Settings</span>
          </button>
        </div>
      </div>
    </div>
  );
}
