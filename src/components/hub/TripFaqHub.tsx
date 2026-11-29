'use client';

import React, { useState } from 'react';
import {
  Sparkles,
  Send,
  Loader2,
  Search,
  X,
  Copy,
  Check,
  Trash2,
} from 'lucide-react';
import { Trip, TripFaqItem, Member } from '@/types';
import { askGeminiTripFaq, TripFaqContextPayload } from '@/lib/geminiService';

interface TripFaqHubProps {
  trip: Trip;
  onUpdateTrip: (updatedTrip: Trip) => void;
  currentMember?: Member | null;
}

const QUICK_PROMPTS = [
  { label: '🏨 Hotel & Rooms', query: 'What are our hotel check-in/out times, room numbers, and reception phone?' },
  { label: '🚕 Cab & Driver', query: 'What is our cab driver name, phone number, and vehicle details?' },
  { label: '💸 Spending & Bills', query: 'How much total have we spent so far and what are the main expenses?' },
  { label: '🗓️ Schedule', query: 'What are the main places and activities scheduled in our itinerary?' },
  { label: '🍽️ Food & Dhabas', query: 'What are the top local food spots, dhabas, and must-try dishes?' },
];

export function TripFaqHub({ trip, onUpdateTrip }: TripFaqHubProps) {
  const [questionInput, setQuestionInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const faqs = trip.faqs || [];

  // ── Helper: Build Full Portal Context for AI ──
  const buildTripContext = (): TripFaqContextPayload => {
    // 1. Itinerary Summary
    const itinerarySummary = (trip.itineraryDays || [])
      .map((d) => {
        const acts = (d.activities || [])
          .map((a) => `  - ${a.time || 'Time TBD'}: ${a.title} @ ${a.location}${a.notes ? ` (${a.notes})` : ''}`)
          .join('\n');
        return `Day ${d.dayNumber}: "${d.title}" (${d.date || 'Date TBD'})\n${acts || '  No activities added'}`;
      })
      .join('\n\n');

    // 2. Hotels & Stays Summary
    const hotelsSummary = (trip.hotelBookings || [])
      .map((h) => {
        return `• Hotel: ${h.hotelName} (${h.location || 'Location not specified'})
  Check-in: ${h.checkInDate} at ${h.checkInTime || '12:00 PM'} | Check-out: ${h.checkOutDate} at ${h.checkOutTime || '11:00 AM'}
  Rooms: ${h.roomNumbers || 'Assigned at desk'} (${h.roomType || 'Standard'})
  Booking Ref: ${h.bookingReference || 'Direct'} | Total Bill: ${trip.currency || 'INR'} ${h.totalAmount || 'Paid'} (${h.paidStatus || 'Confirmed'})
  Reception Phone: ${h.contactPhone || 'Not logged'}${h.notes ? ` | Notes: ${h.notes}` : ''}`;
      })
      .join('\n\n');

    // 3. Commute Summary
    const tickets = (trip.transportTickets || []).map((t) => {
      return `• ${t.mode.toUpperCase()}: ${t.title} (PNR: ${t.pnr || 'N/A'})
  Route: ${t.departureStation} -> ${t.arrivalStation} | Dept: ${t.departureTime}${t.arrivalTime ? ` | Arr: ${t.arrivalTime}` : ''}
  Seats/Berths: ${t.seatsOrBerths}`;
    });

    const cab = trip.cabLogistics
      ? `• PRIVATE CAB: ${trip.cabLogistics.vehicleModel} (Plate: ${trip.cabLogistics.plateNumber})
  Driver: ${trip.cabLogistics.driverName} | Phone: ${trip.cabLogistics.driverPhone}
  Pickup: ${trip.cabLogistics.pickupLocation} at ${trip.cabLogistics.pickupTime}${trip.cabLogistics.notes ? ` | Notes: ${trip.cabLogistics.notes}` : ''}`
      : '';

    const commuteSummary = [...tickets, cab].filter(Boolean).join('\n\n');

    // 4. Expenses & Balances Summary
    const totalSpend = trip.expenses.reduce((sum, e) => sum + e.amount, 0);
    const recentBills = trip.expenses
      .slice(-10)
      .map((e) => {
        const payerName = trip.members.find((m) => m.id === e.paidBy)?.name || e.paidBy;
        return `  • "${e.title}": ${trip.currency || 'INR'} ${e.amount} (Paid by ${payerName}, Cat: ${e.category})`;
      })
      .join('\n');

    const expensesSummary = `Total Spend: ${trip.currency || 'INR'} ${totalSpend} across ${trip.expenses.length} bills.
All friends share expenses 100% equally at the end.
Recent Bills:
${recentBills || '  No bills logged yet.'}`;

    return {
      tripName: trip.name,
      destination: trip.destination,
      startDate: trip.startDate,
      endDate: trip.endDate,
      currency: trip.currency || 'INR',
      members: trip.members.map((m) => m.name),
      itinerarySummary: itinerarySummary || 'No itinerary days added yet.',
      hotelsSummary: hotelsSummary || 'No hotel bookings logged yet.',
      commuteSummary: commuteSummary || 'No transport tickets or cab logged yet.',
      expensesSummary,
    };
  };

  // ── Submit Question to AI ──
  const handleAskQuestion = async (e?: React.FormEvent, customQ?: string) => {
    if (e) e.preventDefault();
    const q = (customQ || questionInput).trim();
    if (!q) return;

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const tripContext = buildTripContext();
      const aiAnswer = await askGeminiTripFaq({
        question: q,
        tripContext,
      });

      // Save anonymously into trip.faqs
      const newFaqItem: TripFaqItem = {
        id: `faq-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        question: q,
        answer: aiAnswer,
        askedAt: new Date().toISOString(),
      };

      const updatedFaqs = [newFaqItem, ...faqs];
      onUpdateTrip({
        ...trip,
        faqs: updatedFaqs,
      });

      setQuestionInput('');
    } catch (err: any) {
      setSubmitError(err.message || 'Failed to get answer. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteFaq = (id: string) => {
    if (confirm('Delete this question from the shared FAQ list?')) {
      const updated = faqs.filter((f) => f.id !== id);
      onUpdateTrip({
        ...trip,
        faqs: updated,
      });
    }
  };

  const handleCopyAnswer = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Filtered FAQs
  const filteredFaqs = faqs.filter((f) => {
    if (!searchQuery.trim()) return true;
    const query = searchQuery.toLowerCase();
    return f.question.toLowerCase().includes(query) || f.answer.toLowerCase().includes(query);
  });

  return (
    <div className="space-y-4 max-w-3xl mx-auto">
      {/* ── CLEAN HEADER ── */}
      <div className="flex items-center justify-between gap-3 pb-1 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-indigo-500" />
            Trip AI Q&A
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Ask anything about our hotel bookings, cab, itinerary, or bills. Asked anonymously and shared with everyone.
          </p>
        </div>
        {faqs.length > 0 && (
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-full shrink-0">
            {faqs.length} Q&A{faqs.length === 1 ? '' : 's'}
          </span>
        )}
      </div>

      {/* ── CLEAN ASK BOX ── */}
      <div className="space-y-2">
        <form onSubmit={handleAskQuestion}>
          <div className="flex items-center gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-2xl p-1.5 shadow-xs focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/10 transition-all">
            <input
              type="text"
              value={questionInput}
              onChange={(e) => setQuestionInput(e.target.value)}
              placeholder="Ask anything about the trip..."
              className="flex-1 bg-transparent px-3 py-1.5 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
              disabled={isSubmitting}
            />
            <button
              type="submit"
              disabled={isSubmitting || !questionInput.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white transition-colors cursor-pointer shrink-0"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Thinking...</span>
                </>
              ) : (
                <>
                  <span>Ask</span>
                  <Send className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          </div>
        </form>

        {submitError && (
          <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-300 text-xs font-medium border border-rose-200 dark:border-rose-900/50">
            ⚠️ {submitError}
          </div>
        )}

        {/* Quick Suggestion Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1">
          <span className="text-[11px] text-slate-400 font-medium shrink-0">Quick:</span>
          {QUICK_PROMPTS.map((item, idx) => (
            <button
              key={idx}
              type="button"
              disabled={isSubmitting}
              onClick={() => {
                setQuestionInput(item.query);
                handleAskQuestion(undefined, item.query);
              }}
              className="px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 hover:bg-indigo-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-300 border border-slate-200/60 dark:border-slate-700/60 shrink-0 transition-colors cursor-pointer"
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* ── SEARCH (Only if multiple FAQs exist) ── */}
      {faqs.length > 2 && (
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search questions & answers..."
            className="w-full pl-8 pr-8 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700/80 focus:outline-none"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {/* ── FAQ LIST ── */}
      {filteredFaqs.length === 0 ? (
        <div className="p-8 rounded-2xl text-center border border-dashed border-slate-200 dark:border-slate-800 space-y-2">
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            {searchQuery ? 'No matching questions found' : 'No questions asked yet'}
          </p>
          <p className="text-xs text-slate-400 max-w-sm mx-auto">
            {searchQuery
              ? 'Try another search term or clear the filter.'
              : 'Tap any quick chip above or type a question to get instant answers from our trip details.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredFaqs.map((item) => (
            <div
              key={item.id}
              className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-2xs hover:border-slate-300 dark:hover:border-slate-700 transition-all space-y-2.5"
            >
              {/* Question Row */}
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400 font-medium">
                    <span>Anonymous</span>
                    <span>•</span>
                    <span>
                      {new Date(item.askedAt).toLocaleDateString('en-IN', {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-white leading-snug">
                    {item.question}
                  </h4>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCopyAnswer(item.id, `${item.question}\n\n${item.answer}`)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    title="Copy Q&A"
                  >
                    {copiedId === item.id ? (
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDeleteFaq(item.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                    title="Delete"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* AI Answer with clean left-border accent */}
              <div className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 pl-3 border-l-2 border-indigo-500 dark:border-indigo-400 whitespace-pre-line leading-relaxed font-normal">
                {item.answer}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
