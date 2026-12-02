import { NextRequest, NextResponse } from 'next/server';
import { getVercelApiKey } from '@/app/api/gemini/route';
import { fetchTripFromSupabase } from '@/lib/tripService';
import { syncTripToRagIndex } from '@/lib/rag/indexer';
import { Trip } from '@/types';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const apiKey = getVercelApiKey();
    if (!apiKey) {
      return NextResponse.json(
        { error: 'MISSING_API_KEY', message: 'Server GEMINI_API_KEY is not configured.' },
        { status: 500 }
      );
    }

    let trip: Trip | null = body.trip || null;
    if (!trip && body.tripId) {
      trip = await fetchTripFromSupabase(body.tripId);
    }

    if (!trip) {
      return NextResponse.json(
        { error: 'MISSING_TRIP', message: 'Trip data or valid tripId is required.' },
        { status: 400 }
      );
    }

    const result = await syncTripToRagIndex(trip, apiKey);
    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    console.error('RAG index route error:', err);
    return NextResponse.json(
      { error: 'RAG_INDEX_FAILED', message: err.message || 'Failed to index trip.' },
      { status: 500 }
    );
  }
}
