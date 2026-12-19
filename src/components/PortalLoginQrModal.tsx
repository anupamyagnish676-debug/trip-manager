'use client';

import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { X, Copy, Check, Download, QrCode, ShieldCheck } from 'lucide-react';
import { Trip } from '@/types';

interface PortalLoginQrModalProps {
  isOpen: boolean;
  onClose: () => void;
  trip: Trip;
}

export function PortalLoginQrModal({ isOpen, onClose, trip }: PortalLoginQrModalProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const portalUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}?trip=${encodeURIComponent(trip.id)}`
      : `https://trip-manager.vercel.app?trip=${encodeURIComponent(trip.id)}`;

  useEffect(() => {
    if (isOpen && canvasRef.current) {
      QRCode.toCanvas(
        canvasRef.current,
        portalUrl,
        {
          width: 220,
          margin: 2,
          color: {
            dark: '#0f172a',
            light: '#ffffff',
          },
        },
        (err) => {
          if (err) console.error('Portal QR error:', err);
        }
      );
    }
  }, [isOpen, portalUrl]);

  if (!isOpen) return null;

  const handleCopyLink = () => {
    navigator.clipboard.writeText(portalUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleDownloadQr = () => {
    if (!canvasRef.current) return;
    const dataUrl = canvasRef.current.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${(trip.inviteCode || trip.name).replace(/[^a-zA-Z0-9_-]/g, '_')}_Portal_QR.png`;
    a.click();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-150">
      <div className="relative w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
              <QrCode className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                Portal Login QR
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {trip.name} • {trip.destination}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 touch-manipulation"
            aria-label="Close Portal QR modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* QR Code Box */}
        <div className="flex flex-col items-center justify-center rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
          <div className="rounded-2xl bg-white p-3 shadow-sm border border-slate-200">
            <canvas ref={canvasRef} className="block" />
          </div>

          {trip.inviteCode && (
            <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-3 py-1 text-xs font-mono">
              <span className="text-slate-500 dark:text-slate-400">Trip Code:</span>
              <strong className="text-emerald-700 dark:text-emerald-400">{trip.inviteCode}</strong>
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={handleCopyLink}
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-bold border transition-all min-h-[40px] touch-manipulation ${
              copiedLink
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
            }`}
          >
            {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5 text-emerald-500" />}
            <span>{copiedLink ? 'Copied!' : 'Copy Link'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadQr}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition-all min-h-[40px] touch-manipulation"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Save QR PNG</span>
          </button>
        </div>

        {/* Security Note */}
        <div className="flex items-start gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 p-2.5 text-[11px] text-slate-500 dark:text-slate-400">
          <ShieldCheck className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
          <span>
            Friends scan this QR to open <strong>{trip.name}</strong> directly and sign in with their own Login ID &amp; Password.
          </span>
        </div>
      </div>
    </div>
  );
}
