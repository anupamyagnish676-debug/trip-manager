'use client';

import React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export interface DrawerActionItem {
  id: string;
  label: string;
  description?: string;
  icon: React.ReactNode;
  onClick: () => void;
  variant?: 'primary' | 'default' | 'danger';
  disabled?: boolean;
}

interface ActionDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  actions: DrawerActionItem[];
}

export function ActionDrawer({
  isOpen,
  onClose,
  title,
  subtitle,
  actions,
}: ActionDrawerProps) {
  if (!isOpen) return null;

  const mainActions = actions.filter((a) => a.variant !== 'danger');
  const dangerActions = actions.filter((a) => a.variant === 'danger');

  const drawerContent = (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs transition-opacity"
        onClick={onClose}
      />

      {/* Drawer Panel */}
      <div className="relative z-10 w-full max-w-xs sm:max-w-sm bg-white dark:bg-slate-900 h-full border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col justify-between p-5 animate-in slide-in-from-right duration-200">
        <div className="space-y-5 overflow-y-auto">
          {/* Header */}
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="min-w-0 pr-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {title}
              </h3>
              {subtitle && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {subtitle}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close drawer"
              className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Main Actions */}
          <div className="space-y-2">
            {mainActions.map((item) => {
              const isPrimary = item.variant === 'primary';
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={item.disabled}
                  onClick={() => {
                    onClose();
                    item.onClick();
                  }}
                  className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-left transition-colors disabled:opacity-50 ${
                    isPrimary
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs'
                      : 'bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/70'
                  }`}
                >
                  <span className="shrink-0">{item.icon}</span>
                  <div className="min-w-0 flex-1">
                    <span className="text-xs font-semibold block truncate">
                      {item.label}
                    </span>
                    {item.description && (
                      <span
                        className={`text-[10px] block truncate ${
                          isPrimary
                            ? 'text-emerald-100'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {item.description}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Danger Actions (Bottom) */}
        {dangerActions.length > 0 && (
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
            {dangerActions.map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={item.disabled}
                onClick={() => {
                  onClose();
                  item.onClick();
                }}
                className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-left bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-600 dark:text-rose-400 border border-rose-200/80 dark:border-rose-900/60 transition-colors disabled:opacity-50"
              >
                <span className="shrink-0">{item.icon}</span>
                <div className="min-w-0 flex-1">
                  <span className="text-xs font-semibold block truncate">
                    {item.label}
                  </span>
                  {item.description && (
                    <span className="text-[10px] text-rose-500/80 dark:text-rose-400/70 block truncate">
                      {item.description}
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(drawerContent, document.body) : drawerContent;
}
