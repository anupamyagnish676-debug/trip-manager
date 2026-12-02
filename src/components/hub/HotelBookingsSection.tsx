'use client';

import React, { useState, useEffect } from 'react';
import {
  Building,
  Plus,
  Calendar,
  Clock,
  Phone,
  FileText,
  Upload,
  ExternalLink,
  Edit2,
  Trash2,
  X,
  CheckCircle2,
  Copy,
  Check,
  AlertCircle,
  Receipt,
  BedDouble,
  MapPin,
  Eye,
} from 'lucide-react';
import { HotelBooking } from '@/types';
import { formatMoney } from '@/lib/currency';
import { saveDocument, getDocument } from '@/lib/documentStorage';
import { uploadTripDocumentToCloud, extractDocumentTextForRag } from '@/lib/storageService';

interface HotelBookingsSectionProps {
  tripId?: string;
  hotelBookings: HotelBooking[];
  currency?: string;
  destination?: string;
  startDate?: string;
  endDate?: string;
  onUpdateHotels: (updated: HotelBooking[]) => void;
  externalAddTrigger?: number;
  hideHeaderAddButton?: boolean;
}

export function HotelBookingsSection({
  tripId = 'shared',
  hotelBookings,
  currency = 'INR',
  destination = 'Odisha',
  startDate,
  endDate,
  onUpdateHotels,
  externalAddTrigger = 0,
  hideHeaderAddButton = false,
}: HotelBookingsSectionProps) {
  const [isOpenModal, setIsOpenModal] = useState(false);
  const [editingHotel, setEditingHotel] = useState<HotelBooking | null>(null);

  // Form States
  const [hotelName, setHotelName] = useState('');
  const [hotelLocation, setHotelLocation] = useState('');
  const [checkInDate, setCheckInDate] = useState(startDate || '');
  const [checkOutDate, setCheckOutDate] = useState(endDate || '');
  const [checkInTime, setCheckInTime] = useState('12:00 PM');
  const [checkOutTime, setCheckOutTime] = useState('11:00 AM');
  const [roomType, setRoomType] = useState('Deluxe AC Room');
  const [roomNumbers, setRoomNumbers] = useState('');
  const [bookingReference, setBookingReference] = useState('');
  const [totalAmount, setTotalAmount] = useState<number | ''>('');
  const [paidStatus, setPaidStatus] = useState<'fully_paid' | 'pay_at_hotel' | 'partially_paid'>('fully_paid');
  const [contactPhone, setContactPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [voucherUrl, setVoucherUrl] = useState<string | undefined>(undefined);
  const [voucherName, setVoucherName] = useState<string | undefined>(undefined);

  // Copy state
  const [copiedRefId, setCopiedRefId] = useState<string | null>(null);

  // Preview voucher state
  const [previewVoucher, setPreviewVoucher] = useState<{ url: string; name: string } | null>(null);

  const handleCopyRef = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedRefId(id);
    setTimeout(() => setCopiedRefId(null), 2000);
  };

  const handleOpenAddModal = () => {
    setEditingHotel(null);
    setHotelName('');
    setHotelLocation(destination);
    setCheckInDate(startDate || '');
    setCheckOutDate(endDate || '');
    setCheckInTime('12:00 PM');
    setCheckOutTime('11:00 AM');
    setRoomType('Deluxe AC Room');
    setRoomNumbers('');
    setBookingReference('');
    setTotalAmount('');
    setPaidStatus('fully_paid');
    setContactPhone('');
    setNotes('');
    setVoucherUrl(undefined);
    setVoucherName(undefined);
    setIsOpenModal(true);
  };

  useEffect(() => {
    if (externalAddTrigger > 0) {
      handleOpenAddModal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalAddTrigger]);

  const handleOpenEditModal = (h: HotelBooking) => {
    setEditingHotel(h);
    setHotelName(h.hotelName);
    setHotelLocation(h.location || '');
    setCheckInDate(h.checkInDate);
    setCheckOutDate(h.checkOutDate);
    setCheckInTime(h.checkInTime || '12:00 PM');
    setCheckOutTime(h.checkOutTime || '11:00 AM');
    setRoomType(h.roomType || '');
    setRoomNumbers(h.roomNumbers || '');
    setBookingReference(h.bookingReference || '');
    setTotalAmount(h.totalAmount !== undefined ? h.totalAmount : '');
    setPaidStatus(h.paidStatus || 'fully_paid');
    setContactPhone(h.contactPhone || '');
    setNotes(h.notes || '');
    setVoucherUrl(h.voucherPdfUrl);
    setVoucherName(h.voucherPdfName);
    setIsOpenModal(true);
  };

  const handleFileUpload = (file: File) => {
    if (file.size > 6 * 1024 * 1024) {
      alert('Hotel voucher / bill document must be smaller than 6MB.');
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => {
      setVoucherUrl(reader.result as string);
      setVoucherName(file.name);
    };
    reader.readAsDataURL(file);
  };

  const handleSaveHotel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hotelName.trim() || !checkInDate.trim() || !checkOutDate.trim()) {
      alert('Please fill in hotel name and check-in / check-out dates.');
      return;
    }

    const hotelId = editingHotel ? editingHotel.id : `hotel-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    let finalVoucherUrl = voucherUrl;
    let extractedText = editingHotel?.extractedText;

    if (voucherUrl && (voucherUrl !== editingHotel?.voucherPdfUrl || !editingHotel?.extractedText)) {
      saveDocument(`hotel_doc_${hotelId}`, voucherUrl).catch(() => {});
      const [cloudUrl, pdfText] = await Promise.all([
        uploadTripDocumentToCloud({
          tripId,
          docId: `hotel_${hotelId}`,
          dataUrlOrFile: voucherUrl,
          fileName: voucherName || `${hotelName.trim()}_Voucher.pdf`,
        }),
        extractDocumentTextForRag(voucherUrl, voucherName),
      ]);
      if (cloudUrl) finalVoucherUrl = cloudUrl;
      if (pdfText) extractedText = pdfText;
    }

    const payload: HotelBooking = {
      id: hotelId,
      hotelName: hotelName.trim(),
      location: hotelLocation.trim() || undefined,
      checkInDate: checkInDate.trim(),
      checkOutDate: checkOutDate.trim(),
      checkInTime: checkInTime.trim() || undefined,
      checkOutTime: checkOutTime.trim() || undefined,
      roomType: roomType.trim() || undefined,
      roomNumbers: roomNumbers.trim() || undefined,
      bookingReference: bookingReference.trim() || undefined,
      totalAmount: typeof totalAmount === 'number' ? totalAmount : undefined,
      paidStatus,
      contactPhone: contactPhone.trim() || undefined,
      notes: notes.trim() || undefined,
      voucherPdfUrl: finalVoucherUrl,
      voucherPdfName: voucherName,
      extractedText,
    };

    let updated: HotelBooking[];
    if (editingHotel) {
      updated = hotelBookings.map((h) => (h.id === editingHotel.id ? payload : h));
    } else {
      updated = [...hotelBookings, payload];
    }

    onUpdateHotels(updated);
    setIsOpenModal(false);
    setEditingHotel(null);
  };

  const handleDeleteHotel = (id: string) => {
    if (!confirm('Are you sure you want to delete this hotel stay?')) return;
    const updated = hotelBookings.filter((h) => h.id !== id);
    onUpdateHotels(updated);
  };

  return (
    <div className="space-y-3.5">
      {/* ── SECTION HEADER ── */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tracking-tight">
            Hotel Stays &amp; Accommodations
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Room numbers, check-in schedules, reception contacts &amp; booking vouchers
          </p>
        </div>

        {!hideHeaderAddButton && (
          <button
            type="button"
            onClick={handleOpenAddModal}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-900 dark:bg-white hover:bg-slate-800 dark:hover:bg-slate-100 text-white dark:text-slate-900 min-h-[38px] touch-manipulation shadow-2xs cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Hotel Stay</span>
          </button>
        )}
      </div>

      {/* ── EMPTY STATE ── */}
      {hotelBookings.length === 0 && (
        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl text-center border border-dashed border-slate-300 dark:border-slate-700 space-y-2.5 shadow-2xs">
          <div className="h-10 w-10 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center mx-auto">
            <Building className="h-4 w-4" />
          </div>
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            No hotel stays or room vouchers logged yet
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Add hotel reservations so everyone has room numbers, check-in times, reception contacts, and vouchers in one place.
          </p>
          <button
            type="button"
            onClick={handleOpenAddModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-slate-900 dark:bg-white hover:bg-slate-800 dark:hover:bg-slate-100 text-white dark:text-slate-900 min-h-[38px] touch-manipulation cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add First Hotel Stay</span>
          </button>
        </div>
      )}

      {/* ── HOTEL CARDS GRID ── */}
      {hotelBookings.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
          {hotelBookings.map((hotel) => {
            const isFullyPaid = hotel.paidStatus === 'fully_paid';
            const isPayAtHotel = hotel.paidStatus === 'pay_at_hotel';

            return (
              <div
                key={hotel.id}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3.5 shadow-2xs transition-colors"
              >
                {/* Top Row: Hotel Name, Location, Badges & Actions */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="h-9 w-9 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-center text-slate-700 dark:text-slate-200 shrink-0 mt-0.5">
                      <Building className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {hotel.hotelName}
                        </h4>
                        {hotel.location && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                            <MapPin className="h-2.5 w-2.5" />
                            <span>{hotel.location}</span>
                          </span>
                        )}
                      </div>

                      {hotel.roomType && (
                        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1">
                          <BedDouble className="h-3 w-3 text-slate-400" />
                          <span>{hotel.roomType}</span>
                          {hotel.roomNumbers && (
                            <span className="text-slate-800 dark:text-slate-200 font-semibold">
                              • Rooms: {hotel.roomNumbers}
                            </span>
                          )}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleOpenEditModal(hotel)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[32px] min-w-[32px] flex items-center justify-center touch-manipulation"
                      title="Edit Hotel"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteHotel(hotel.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 min-h-[32px] min-w-[32px] flex items-center justify-center touch-manipulation"
                      title="Delete Hotel"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Key Details Grid */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  {/* Check-In */}
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60 space-y-0.5">
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">
                      Check-In
                    </span>
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {hotel.checkInDate}
                    </p>
                    <p className="text-[11px] text-slate-500 font-medium">
                      {hotel.checkInTime || '12:00 PM'}
                    </p>
                  </div>

                  {/* Check-Out */}
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60 space-y-0.5">
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">
                      Check-Out
                    </span>
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {hotel.checkOutDate}
                    </p>
                    <p className="text-[11px] text-slate-500 font-medium">
                      {hotel.checkOutTime || '11:00 AM'}
                    </p>
                  </div>
                </div>

                {/* Pricing, Payment Status & Booking Ref */}
                <div className="flex items-center justify-between gap-2 flex-wrap pt-1 text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                        isFullyPaid
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                          : isPayAtHotel
                          ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                          : 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800'
                      }`}
                    >
                      {isFullyPaid
                        ? 'Fully Paid'
                        : isPayAtHotel
                        ? 'Pay at Hotel'
                        : 'Advance Paid'}
                    </span>

                    {hotel.totalAmount !== undefined && (
                      <span className="font-bold text-slate-900 dark:text-white">
                        {formatMoney(hotel.totalAmount, currency)}
                      </span>
                    )}
                  </div>

                  {hotel.bookingReference && (
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] text-slate-400">Ref:</span>
                      <span className="font-mono font-bold text-slate-700 dark:text-slate-300 text-[11px]">
                        {hotel.bookingReference}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyRef(hotel.id, hotel.bookingReference!)}
                        className="p-1 rounded text-slate-400 hover:text-slate-600"
                        title="Copy Reference"
                      >
                        {copiedRefId === hotel.id ? (
                          <Check className="h-3 w-3 text-emerald-500" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </button>
                    </div>
                  )}
                </div>

                {/* Notes & Special Reminders */}
                {hotel.notes && (
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50 px-3 py-2 rounded-xl border border-slate-200/60 dark:border-slate-700/50">
                    {hotel.notes}
                  </p>
                )}

                {/* Action Buttons: Phone & Voucher */}
                <div className="flex items-center gap-2 pt-1 flex-wrap">
                  {hotel.contactPhone && (
                    <a
                      href={`tel:${hotel.contactPhone.replace(/\s+/g, '')}`}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-semibold bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 min-h-[38px] touch-manipulation transition-colors"
                    >
                      <Phone className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>Call Reception</span>
                    </a>
                  )}

                  {hotel.voucherPdfUrl || hotel.voucherPdfName ? (
                    <button
                      type="button"
                      onClick={async () => {
                        let url = hotel.voucherPdfUrl;
                        if (!url) {
                          url = (await getDocument(`hotel_doc_${hotel.id}`)) || (await getDocument(hotel.id)) || undefined;
                          if (url && url.startsWith('data:')) {
                            uploadTripDocumentToCloud({
                              tripId,
                              docId: `hotel_${hotel.id}`,
                              dataUrlOrFile: url,
                              fileName: hotel.voucherPdfName || `${hotel.hotelName}_Voucher.pdf`,
                            }).then((cloudUrl) => {
                              if (cloudUrl) {
                                const migrated = hotelBookings.map((item) =>
                                  item.id === hotel.id ? { ...item, voucherPdfUrl: cloudUrl } : item
                                );
                                onUpdateHotels(migrated);
                              }
                            }).catch(() => {});
                          }
                        }
                        if (url) {
                          setPreviewVoucher({
                            url,
                            name: hotel.voucherPdfName || 'Hotel_Voucher.pdf',
                          });
                        } else {
                          alert('This voucher was uploaded only on the original device before cloud storage was enabled. Please re-upload it once from that device (or as Trip Manager) to sync it across all devices.');
                        }
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white min-h-[38px] touch-manipulation shadow-2xs transition-colors cursor-pointer"
                    >
                      <Receipt className="h-3.5 w-3.5" />
                      <span>View Voucher &amp; Bill</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleOpenEditModal(hotel)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-200 min-h-[38px] touch-manipulation"
                    >
                      <Upload className="h-3.5 w-3.5 text-slate-400" />
                      <span>Attach Bill / Voucher</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── MODAL: ADD / EDIT HOTEL STAY ── */}
      {isOpenModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-3xl p-5 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-3.5 animate-fadeIn max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Building className="h-4 w-4 text-emerald-500" />
                <span>{editingHotel ? 'Edit Hotel Stay & Bill' : 'Add Hotel Stay & Bill'}</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsOpenModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveHotel} className="space-y-3">
              {/* Hotel Name & Location */}
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Hotel / Resort Name *
                </label>
                <input
                  type="text"
                  required
                  value={hotelName}
                  onChange={(e) => setHotelName(e.target.value)}
                  placeholder="e.g. Deomali Eco Hilltop Resort"
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Location / Area (Optional)
                </label>
                <input
                  type="text"
                  value={hotelLocation}
                  onChange={(e) => setHotelLocation(e.target.value)}
                  placeholder="e.g. Putsil Valley, Koraput"
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white outline-none"
                />
              </div>

              {/* Check-In Dates & Times */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Check-In Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={checkInDate}
                    onChange={(e) => setCheckInDate(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Check-In Time
                  </label>
                  <input
                    type="text"
                    value={checkInTime}
                    onChange={(e) => setCheckInTime(e.target.value)}
                    placeholder="12:00 PM"
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white outline-none"
                  />
                </div>
              </div>

              {/* Check-Out Dates & Times */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Check-Out Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={checkOutDate}
                    onChange={(e) => setCheckOutDate(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Check-Out Time
                  </label>
                  <input
                    type="text"
                    value={checkOutTime}
                    onChange={(e) => setCheckOutTime(e.target.value)}
                    placeholder="11:00 AM"
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white outline-none"
                  />
                </div>
              </div>

              {/* Room Type & Room Numbers */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Room Type
                  </label>
                  <input
                    type="text"
                    value={roomType}
                    onChange={(e) => setRoomType(e.target.value)}
                    placeholder="2x Mountain Cottages"
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Room Numbers
                  </label>
                  <input
                    type="text"
                    value={roomNumbers}
                    onChange={(e) => setRoomNumbers(e.target.value)}
                    placeholder="Rooms 204, 205"
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 dark:text-white outline-none"
                  />
                </div>
              </div>

              {/* Amount, Payment Status & Booking Ref */}
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Total Amount ({currency})
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={totalAmount}
                    onChange={(e) => setTotalAmount(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder="7500"
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 dark:text-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Paid Status
                  </label>
                  <select
                    value={paidStatus}
                    onChange={(e: any) => setPaidStatus(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-2 py-2 text-xs text-slate-900 dark:text-white outline-none cursor-pointer"
                  >
                    <option value="fully_paid">✅ Fully Paid</option>
                    <option value="pay_at_hotel">🏨 Pay at Hotel</option>
                    <option value="partially_paid">⏳ Advance Paid</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Booking ID / PNR
                  </label>
                  <input
                    type="text"
                    value={bookingReference}
                    onChange={(e) => setBookingReference(e.target.value)}
                    placeholder="MMT983120"
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 dark:text-white outline-none"
                  />
                </div>
              </div>

              {/* Contact Phone & Notes */}
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Reception / Host Contact Phone
                </label>
                <input
                  type="tel"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Notes & Check-in Reminders
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Free breakfast included, ID proofs mandatory at front desk"
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white outline-none resize-none"
                />
              </div>

              {/* Voucher / Bill Document Upload */}
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Hotel Voucher / Bill PDF / Image
                </label>
                <div className="flex items-center gap-2">
                  <label className="flex-1 flex items-center justify-center gap-2 border border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-500 rounded-xl py-2 px-3 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer bg-slate-50 dark:bg-slate-800/50 hover:bg-emerald-50/50 transition-colors">
                    <Upload className="h-4 w-4 text-emerald-500" />
                    <span className="truncate">
                      {voucherName ? voucherName : 'Upload Bill / Voucher (PDF or Image)'}
                    </span>
                    <input
                      type="file"
                      accept="application/pdf,image/*"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleFileUpload(file);
                      }}
                      className="hidden"
                    />
                  </label>

                  {voucherUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setVoucherUrl(undefined);
                        setVoucherName(undefined);
                      }}
                      className="p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-xl"
                      title="Remove Attachment"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Form Buttons */}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsOpenModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 min-h-[38px] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white min-h-[38px] cursor-pointer shadow-xs"
                >
                  {editingHotel ? 'Update Stay' : 'Save Hotel Stay'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL: PREVIEW VOUCHER / BILL ── */}
      {previewVoucher && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-2xl rounded-3xl p-5 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-3.5 animate-fadeIn max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
              <div className="flex items-center gap-2 truncate">
                <FileText className="h-4 w-4 text-emerald-500 shrink-0" />
                <span className="text-sm font-black text-slate-900 dark:text-white truncate">
                  {previewVoucher.name}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={previewVoucher.url}
                  download={previewVoucher.name}
                  className="px-3 py-1.5 rounded-xl text-xs font-black bg-emerald-600 text-white hover:bg-emerald-700"
                >
                  Download
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewVoucher(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto rounded-2xl bg-slate-100 dark:bg-slate-950 p-2 flex items-center justify-center min-h-[350px]">
              {previewVoucher.url.startsWith('data:application/pdf') ? (
                <iframe
                  src={previewVoucher.url}
                  className="w-full h-[500px] rounded-xl border-none"
                  title="PDF Voucher"
                />
              ) : (
                <img
                  src={previewVoucher.url}
                  alt="Hotel Voucher"
                  className="max-h-[500px] w-auto object-contain rounded-xl shadow-md"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
