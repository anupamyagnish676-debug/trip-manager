'use client';

import React, { useState } from 'react';
import {
  Sparkles,
  Send,
  Loader2,
  HelpCircle,
  Search,
  MessageSquare,
  Bot,
  User,
  ShieldCheck,
  CheckCircle2,
  Trash2,
  Copy,
  Check,
  Calendar,
  Building,
  Car,
  Receipt,
  Phone,
} from 'lucide-react';
import { Trip, TripFaqItem, Member } from '@/types';
import { askGeminiTripFaq, TripFaqContextPayload } from '@/lib/geminiService';
import { formatMoney } from '@/lib/currency';

interface TripFaqHubProps {
  trip: Trip;
  onUpdateTrip: (updatedTrip: Trip) => void;
  currentMember?: Member | null;
}

const PRESET_QUICK_QUESTIONS = [
  '🏨 What are our hotel check-in / check-out times and room numbers?',
  '🚕 What is our cab driver\'s phone number and car plate?',
  '💸 How much have we spent so far and who paid for what?',
  '🗓️ What are the main spots planned in our itinerary?',
  '☕ What are the best local food specialties and highway dhabas in ' + '{dest}?',
];

export function TripFaqHub({ trip, onUpdateTrip, currentMember }: TripFaqHubProps) {
  const [questionInput, setQuestionInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<'all' | 'stay' | 'travel' | 'expenses' | 'itinerary'>('all');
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

      // Categorize question automatically
      const qLower = q.toLowerCase();
      let category: 'stay' | 'travel' | 'expenses' | 'itinerary' | 'general' = 'general';
      if (qLower.includes('hotel') || qLower.includes('room') || qLower.includes('stay') || qLower.includes('checkout') || qLower.includes('check-in')) {
        category = 'stay';
      } else if (qLower.includes('driver') || qLower.includes('cab') || qLower.includes('train') || qLower.includes('pnr') || qLower.includes('ticket')) {
        category = 'travel';
      } else if (qLower.includes('money') || qLower.includes('bill') || qLower.includes('spent') || qLower.includes('cost') || qLower.includes('share')) {
        category = 'expenses';
      } else if (qLower.includes('plan') || qLower.includes('day') || qLower.includes('itinerary') || qLower.includes('time') || qLower.includes('where')) {
        category = 'itinerary';
      }

      // Save anonymously into trip.faqs
      const newFaqItem: TripFaqItem = {
        id: `faq-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        question: q,
        answer: aiAnswer,
        askedAt: new Date().toISOString(),
        category,
      };

      const updatedFaqs = [newFaqItem, ...faqs];
      onUpdateTrip({
        ...trip,
        faqs: updatedFaqs,
      });

      setQuestionInput('');
    } catch (err: any) {
      setSubmitError(err.message || 'Failed to get answer from AI. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteFaq = (id: string) => {
    if (confirm('Delete this question from the shared trip FAQ board?')) {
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
    setTimeout(() => setCopiedId(null), 2500);
  };

  // Filtered FAQs
  const filteredFaqs = faqs.filter((f) => {
    const matchesCategory = activeCategory === 'all' || f.category === activeCategory;
    const matchesSearch =
      !searchQuery.trim() ||
      f.question.toLowerCase().includes(searchQuery.toLowerCase()) ||
      f.answer.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  return (
    <div className="space-y-4 animate-fadeIn">
      {/* ── HEADER BANNER ── */}
      <div className="rounded-2xl sm:rounded-3xl bg-gradient-to-br from-indigo-900 via-slate-900 to-sky-950 p-4 sm:p-6 text-white shadow-xl border border-indigo-800/40 space-y-3">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-black bg-gradient-to-r from-indigo-500 to-sky-500 text-white shadow-xs">
                <Bot className="h-3.5 w-3.5" />
                <span>24/7 Group AI Concierge</span>
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                <ShieldCheck className="h-3 w-3" />
                <span>100% Anonymous Q&A</span>
              </span>
            </div>
            <h2 className="text-lg sm:text-2xl font-black tracking-tight">
              Trip Knowledge & Group FAQ Hub
            </h2>
            <p className="text-xs text-slate-300 max-w-xl">
              Ask anything about our hotel bookings, room numbers, commute tickets, itinerary timings, or group expenses. AI answers instantly using real portal data, and questions are saved for everyone with identities hidden!
            </p>
          </div>

          <div className="rounded-xl sm:rounded-2xl bg-white/10 backdrop-blur-md px-3.5 py-2.5 border border-white/10 text-left sm:text-right shrink-0">
            <span className="text-[10px] text-slate-300 block uppercase font-bold tracking-wider">
              Shared Knowledge Base
            </span>
            <p className="text-lg sm:text-xl font-black text-sky-400">
              {faqs.length} <span className="text-xs font-normal text-slate-300">Q&As saved</span>
            </p>
          </div>
        </div>
      </div>

      {/* ── QUESTION INPUT CARD ── */}
      <div className="glass-card p-4 sm:p-5 rounded-2xl sm:rounded-3xl border border-indigo-200/80 dark:border-indigo-900/80 bg-white/80 dark:bg-slate-900/80 shadow-md space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
              Ask a Question to the Trip AI
            </h3>
          </div>
          <span className="text-[10px] text-slate-500 dark:text-slate-400 italic">
            🔒 Asked anonymously
          </span>
        </div>

        <form onSubmit={handleAskQuestion} className="space-y-2.5">
          <div className="relative">
            <textarea
              rows={2}
              value={questionInput}
              onChange={(e) => setQuestionInput(e.target.value)}
              placeholder={`Ask anything about ${trip.name} (e.g., "What time is hotel check-out?", "Who paid for dinner?", "What is driver's number?")...`}
              className="w-full p-3 rounded-2xl bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 resize-none transition-all placeholder:text-slate-400"
            />
          </div>

          {submitError && (
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs font-semibold border border-rose-200 dark:border-rose-900">
              ⚠️ {submitError}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              ⚡ Answers with real itinerary, hotel vouchers, tickets & expenses.
            </p>

            <button
              type="submit"
              disabled={isSubmitting || !questionInput.trim()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black bg-gradient-to-r from-indigo-600 to-sky-600 hover:from-indigo-500 hover:to-sky-500 text-white shadow-md shadow-indigo-600/25 transition-all touch-manipulation min-h-[40px] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>AI Analyzing Portal Data...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>Ask AI Concierge</span>
                </>
              )}
            </button>
          </div>
        </form>

        {/* Quick Inspiration Pills */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
            Tap to Ask Instantly:
          </span>
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
            {PRESET_QUICK_QUESTIONS.map((pq, idx) => {
              const formatted = pq.replace('{dest}', trip.destination || 'Odisha');
              return (
                <button
                  key={idx}
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => {
                    setQuestionInput(formatted);
                    handleAskQuestion(undefined, formatted);
                  }}
                  className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-slate-700 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-300 border border-slate-200 dark:border-slate-700 shrink-0 transition-colors touch-manipulation text-left"
                >
                  {formatted}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── FILTER & SEARCH ROW ── */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
        {/* Category Pills */}
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5">
          {[
            { id: 'all', label: 'All Q&As', icon: MessageSquare },
            { id: 'stay', label: '🏨 Stays & Hotels', icon: Building },
            { id: 'travel', label: '🚗 Commute', icon: Car },
            { id: 'expenses', label: '💸 Bills & Splits', icon: Receipt },
            { id: 'itinerary', label: '🗓️ Schedule', icon: Calendar },
          ].map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCategory(cat.id as any)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 touch-manipulation ${
                activeCategory === cat.id
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-xs'
                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Search Input */}
        <div className="relative min-w-[200px]">
          <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search group questions..."
            className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 focus:outline-none min-h-[36px]"
          />
        </div>
      </div>

      {/* ── FAQ LIST ── */}
      {filteredFaqs.length === 0 ? (
        <div className="glass-card p-8 rounded-3xl text-center border border-dashed border-slate-300 dark:border-slate-700 space-y-3">
          <div className="h-12 w-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto text-xl shadow-xs">
            🤖
          </div>
          <h4 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
            {searchQuery ? 'No matching questions found' : 'No questions asked yet!'}
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {searchQuery
              ? 'Try a different keyword or tap one of the suggested questions above.'
              : 'Be the first to ask! Tap any of the quick suggestions above or type your own question. Your identity will stay 100% anonymous.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredFaqs.map((item) => (
            <div
              key={item.id}
              className="glass-card p-4 sm:p-5 rounded-2xl sm:rounded-3xl border border-slate-200/90 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 shadow-sm space-y-3 transition-all hover:border-indigo-300 dark:hover:border-indigo-900"
            >
              {/* Question Row */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="h-7 w-7 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center shrink-0 mt-0.5">
                    <User className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[11px] font-black text-slate-500 dark:text-slate-400">
                        Anonymous Friend
                      </span>
                      <span className="text-[10px] text-slate-400 dark:text-slate-500">
                        • {new Date(item.askedAt).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <h4 className="text-sm font-black text-slate-900 dark:text-white mt-0.5 leading-snug">
                      {item.question}
                    </h4>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCopyAnswer(item.id, `${item.question}\n\n${item.answer}`)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[32px] min-w-[32px] flex items-center justify-center touch-manipulation"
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
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 min-h-[32px] min-w-[32px] flex items-center justify-center touch-manipulation"
                    title="Delete Question"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* AI Answer Box */}
              <div className="p-3.5 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/60 text-xs sm:text-sm text-slate-800 dark:text-slate-200 space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-black text-indigo-700 dark:text-indigo-400 uppercase tracking-wider">
                  <Bot className="h-3.5 w-3.5" />
                  <span>AI Concierge Response</span>
                </div>
                <div className="whitespace-pre-line font-medium leading-relaxed">
                  {item.answer}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
