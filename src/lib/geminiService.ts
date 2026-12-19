/**
 * Service for interacting with the Google Gemini AI backend API.
 * Authentication is handled server-side via the Vercel GEMINI_API_KEY environment variable.
 */

async function postToGeminiApi(payload: any): Promise<any> {
  const res = await fetch('/api/gemini', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json();
  if (!res.ok) {
    const error: any = new Error(data.message || data.answer || 'Gemini AI request failed');
    error.code = data.error;
    throw error;
  }

  return data;
}

export interface GeneratedItineraryResponse {
  dayTitle: string;
  summary: string;
  activities: {
    time: string;
    title: string;
    location: string;
    notes?: string;
  }[];
  dressCodeAndTips: string[];
}

export async function generateGeminiItinerary(options: {
  destination: string;
  tripName: string;
  dayNumber: number;
  members: { id: string; name: string }[];
  preferences?: string;
  customPrompt?: string;
}): Promise<GeneratedItineraryResponse> {
  const response = await postToGeminiApi({
    action: 'generate_itinerary',
    ...options,
  });
  return response.data;
}

export interface TripWrappedResponse {
  vibeTitle: string;
  catchphrase: string;
  totalSpendFormatted?: string;
  isFallback?: boolean;
  fallbackReason?: string;
  chapters: {
    chapterNumber: number;
    title: string;
    icon: string;
    story: string;
    statBadges: string[];
  }[];
  memberSuperlatives: {
    memberName: string;
    awardTitle: string;
    reason: string;
  }[];
}

export interface TripWrappedContext {
  startDate?: string;
  endDate?: string;
  durationDays?: number;
  members?: { name: string; role: string; specialty?: string }[];
  itinerary?: {
    dayNumber: number;
    date: string;
    title: string;
    activities: { time: string; title: string; location: string; status: string; notes?: string }[];
  }[];
  commute?: {
    tickets: {
      mode: string;
      title: string;
      from: string;
      to: string;
      departureTime: string;
      arrivalTime?: string;
      seatsOrBerths?: string;
    }[];
    cab?: {
      vehicleModel: string;
      driverName: string;
      pickupLocation: string;
      pickupTime: string;
      notes?: string;
    } | null;
  };
  stays?: {
    hotelName: string;
    location?: string;
    checkInDate: string;
    checkOutDate: string;
    roomType?: string;
    paidStatus?: string;
  }[];
  votedAwards?: { title: string; winnerName: string; votes: number }[];
  peakDay?: { label: string; date: string; total: number; count: number } | null;
  biggestBill?: { title: string; amount: number; category: string; paidBy: string } | null;
}

export async function getGeminiTripWrapped(options: {
  tripName: string;
  destination: string;
  financialSummary: {
    totalSpend: number;
    currency: string;
    expenseCount: number;
    expenses: { title: string; amount: number; category: string; paidBy: string; date?: string; notes?: string }[];
    topCategories: { category: string; amount: number; pct: number }[];
    balances: { memberName: string; netBalance: number; totalPaid: number }[];
  };
  tripContext?: TripWrappedContext;
  storyStyle?: string;
  variationSeed?: number;
}): Promise<TripWrappedResponse> {
  const response = await postToGeminiApi({
    action: 'trip_wrapped',
    ...options,
  });
  return {
    ...response.data,
    isFallback: Boolean(response.isFallback),
    fallbackReason: response.fallbackReason,
  };
}

export interface TripFaqContextPayload {
  tripName: string;
  destination: string;
  startDate?: string;
  endDate?: string;
  currency?: string;
  members: string[];
  itinerarySummary?: string;
  hotelsSummary?: string;
  commuteSummary?: string;
  expensesSummary?: string;
}

export async function askGeminiTripFaq(options: {
  question: string;
  tripContext: TripFaqContextPayload;
  tripId?: string;
  viewerMemberId?: string | null;
}): Promise<string> {
  const response = await postToGeminiApi({
    action: 'trip_faq',
    ...options,
  });
  return response.answer || response.text || 'No response generated.';
}
