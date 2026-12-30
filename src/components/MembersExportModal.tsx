'use client';

import React, { useState } from 'react';
import { X, FileText, Receipt, Download, Printer, Check, Users, Lock, Square } from 'lucide-react';
import { Trip } from '@/types';
import {
  MemberExportField,
  generateMembersDirectoryPdf,
  generateThermalMembersDirectoryPdf,
  printPdfDocument,
} from '@/lib/pdfReceipt';
import { PdfPaperFormat } from '@/components/PdfPrintOptionModal';

interface MembersExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  trip: Trip;
  isTripManager: boolean;
}

const ALL_FIELDS: { id: MemberExportField; label: string; managerOnly?: boolean }[] = [
  { id: 'name', label: 'Name' },
  { id: 'phone', label: 'Phone No' },
  { id: 'email', label: 'Email' },
  { id: 'loginId', label: 'Login ID' },
  { id: 'password', label: 'Password', managerOnly: true },
  { id: 'upiId', label: 'UPI ID' },
  { id: 'role', label: 'Role / Duty' },
];

export function MembersExportModal({
  isOpen,
  onClose,
  trip,
  isTripManager,
}: MembersExportModalProps) {
  const [selectedFields, setSelectedFields] = useState<MemberExportField[]>([
    'name',
    'phone',
    'loginId',
    'upiId',
  ]);
  const [format, setFormat] = useState<PdfPaperFormat>('normal');

  if (!isOpen) return null;

  const visibleFields = ALL_FIELDS.filter((f) => !f.managerOnly || isTripManager);

  const toggleField = (field: MemberExportField) => {
    setSelectedFields((prev) => {
      if (prev.includes(field)) {
        if (prev.length === 1) return prev; // Keep at least 1 field
        return prev.filter((f) => f !== field);
      }
      return [...prev, field];
    });
  };

  const buildDoc = () => {
    if (format === 'thermal' || format === 'square95') {
      return generateThermalMembersDirectoryPdf(trip, selectedFields, isTripManager, format);
    }
    return generateMembersDirectoryPdf(trip, selectedFields, isTripManager);
  };

  const handleDownload = () => {
    const doc = buildDoc();
    const prefix = format === 'square95' ? '95x95_' : format === 'thermal' ? 'Thermal_' : '';
    doc.save(`${prefix}Members_${trip.name.replace(/[^a-zA-Z0-9]/g, '_')}.pdf`);
    onClose();
  };

  const handlePrint = () => {
    const doc = buildDoc();
    printPdfDocument(doc);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm sm:p-4 animate-in fade-in duration-150">
      <div className="relative w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-sky-100 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400">
              <Users className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                Export / Print Members
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {trip.members.length} members in {trip.name}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 touch-manipulation shrink-0"
            aria-label="Close export members modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Field Extractor */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Select Details to Include
            </span>
            <div className="flex items-center gap-2 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setSelectedFields(visibleFields.map((f) => f.id))}
                className="text-sky-600 dark:text-sky-400 hover:underline"
              >
                Select All
              </button>
              <span className="text-slate-300 dark:text-slate-700">|</span>
              <button
                type="button"
                onClick={() => setSelectedFields(['name', 'phone'])}
                className="text-slate-500 dark:text-slate-400 hover:underline"
              >
                Name &amp; Phone
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {visibleFields.map((field) => {
              const checked = selectedFields.includes(field.id);
              return (
                <button
                  key={field.id}
                  type="button"
                  onClick={() => toggleField(field.id)}
                  className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-semibold border text-left transition-all touch-manipulation min-h-[38px] ${
                    checked
                      ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/40 text-sky-900 dark:text-sky-100'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <span className="flex items-center gap-1.5 truncate">
                    {field.managerOnly && <Lock className="h-3 w-3 text-amber-500 shrink-0" />}
                    <span className="truncate">{field.label}</span>
                  </span>
                  <span
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                      checked
                        ? 'bg-sky-600 border-sky-600 text-white'
                        : 'border-slate-300 dark:border-slate-600'
                    }`}
                  >
                    {checked && <Check className="h-3 w-3" />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Paper Format */}
        <div className="space-y-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
            Choose Paper Format
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setFormat('normal')}
              className={`flex items-center gap-2 rounded-xl p-2.5 border text-left transition-all touch-manipulation ${
                format === 'normal'
                  ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40'
                  : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
              }`}
            >
              <FileText className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-white">Normal A4</div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                  {selectedFields.length >= 5 ? 'Landscape table' : 'Portrait table'}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setFormat('thermal')}
              className={`flex items-center gap-2 rounded-xl p-2.5 border text-left transition-all touch-manipulation ${
                format === 'thermal'
                  ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40'
                  : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
              }`}
            >
              <Receipt className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-white">Thermal Cut</div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                  5.25 × 14.85 cm
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setFormat('square95')}
              className={`flex items-center gap-2 rounded-xl p-2.5 border text-left transition-all touch-manipulation ${
                format === 'square95'
                  ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40'
                  : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
              }`}
            >
              <Square className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-white">Square 9.5×9.5</div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                  9.5 × 9.5 cm
                </div>
              </div>
            </button>
          </div>
        </div>

        {/* Actions */}
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 transition-all min-h-[42px] touch-manipulation"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download PDF</span>
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition-all min-h-[42px] touch-manipulation"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print Directly</span>
          </button>
        </div>
      </div>
    </div>
  );
}
