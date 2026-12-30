'use client';

import React, { useState } from 'react';
import { jsPDF } from 'jspdf';
import { X, FileText, Receipt, Download, Printer, Check, Square } from 'lucide-react';
import { printPdfDocument } from '@/lib/pdfReceipt';

export type PdfPaperFormat = 'normal' | 'thermal' | 'square95';

interface PdfPrintOptionModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  filenameBase: string;
  onGeneratePdf: (format: PdfPaperFormat) => jsPDF;
}

export function PdfPrintOptionModal({
  isOpen,
  onClose,
  title,
  subtitle,
  filenameBase,
  onGeneratePdf,
}: PdfPrintOptionModalProps) {
  const [format, setFormat] = useState<PdfPaperFormat>('normal');

  if (!isOpen) return null;

  const handleDownload = () => {
    const doc = onGeneratePdf(format);
    const prefix = format === 'square95' ? '95x95_' : format === 'thermal' ? 'Thermal_' : '';
    doc.save(`${prefix}${filenameBase}.pdf`);
    onClose();
  };

  const handlePrint = () => {
    const doc = onGeneratePdf(format);
    printPdfDocument(doc);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm sm:p-4 animate-in fade-in duration-150">
      <div className="relative w-full max-w-sm rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
              {title}
            </h3>
            {subtitle && (
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 touch-manipulation shrink-0"
            aria-label="Close PDF options"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Format Selector */}
        <div className="space-y-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
            Choose Paper Format
          </span>

          <div className="grid grid-cols-1 gap-2">
            <button
              type="button"
              onClick={() => setFormat('normal')}
              className={`flex items-center justify-between gap-3 rounded-2xl p-3 border text-left transition-all touch-manipulation ${
                format === 'normal'
                  ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40 ring-1 ring-emerald-500/40'
                  : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                    format === 'normal'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <FileText className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    Normal PDF (A4)
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    21.0 × 29.7 cm • Standard document
                  </div>
                </div>
              </div>
              {format === 'normal' && (
                <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setFormat('thermal')}
              className={`flex items-center justify-between gap-3 rounded-2xl p-3 border text-left transition-all touch-manipulation ${
                format === 'thermal'
                  ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40 ring-1 ring-emerald-500/40'
                  : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                    format === 'thermal'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Receipt className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    Thermal Cut Paper
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    5.25 × 14.85 cm • Auto-paginates at ~14 cm
                  </div>
                </div>
              </div>
              {format === 'thermal' && (
                <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setFormat('square95')}
              className={`flex items-center justify-between gap-3 rounded-2xl p-3 border text-left transition-all touch-manipulation ${
                format === 'square95'
                  ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40 ring-1 ring-emerald-500/40'
                  : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                    format === 'square95'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Square className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    Square Paper (9.5 × 9.5 cm)
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    9.5 × 9.5 cm • Auto-paginates at ~8.8 cm
                  </div>
                </div>
              </div>
              {format === 'square95' && (
                <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              )}
            </button>
          </div>
        </div>

        {/* Action Buttons */}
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
