import { NextRequest, NextResponse } from 'next/server';
import { getVercelApiKey } from '@/app/api/gemini/route';
import { callGeminiMultimodal } from '@/lib/rag/geminiHelper';

/**
 * Extracts full readable text (PNRs, tables, passenger names, policies, timings)
 * from uploaded PDFs or voucher images using discovered Gemini Flash multimodal models.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { dataUrlOrUrl, fileName } = body || {};
    const apiKey = getVercelApiKey();

    if (!apiKey) {
      return NextResponse.json(
        { success: false, error: 'MISSING_API_KEY', text: '' },
        { status: 500 }
      );
    }

    if (!dataUrlOrUrl || typeof dataUrlOrUrl !== 'string') {
      return NextResponse.json(
        { success: false, error: 'MISSING_DOCUMENT', text: '' },
        { status: 400 }
      );
    }

    let base64Data = '';
    let mimeType = 'application/pdf';

    if (dataUrlOrUrl.startsWith('data:')) {
      const [header, b64] = dataUrlOrUrl.split(',');
      const mimeMatch = header?.match(/data:([^;]+);/);
      if (mimeMatch) mimeType = mimeMatch[1];
      base64Data = b64 || '';
    } else if (/^https?:\/\//i.test(dataUrlOrUrl)) {
      const fileRes = await fetch(dataUrlOrUrl, { signal: AbortSignal.timeout(10000) });
      if (!fileRes.ok) {
        return NextResponse.json({ success: false, text: '' }, { status: 400 });
      }
      mimeType = fileRes.headers.get('content-type') || 'application/pdf';
      const arrayBuf = await fileRes.arrayBuffer();
      base64Data = Buffer.from(arrayBuf).toString('base64');
    }

    if (!base64Data) {
      return NextResponse.json({ success: false, text: '' }, { status: 400 });
    }

    const extracted = await callGeminiMultimodal({
      apiKey,
      parts: [
        {
          inlineData: {
            mimeType,
            data: base64Data,
          },
        },
        {
          text: `Extract ALL readable text, tables, passenger names, PNR/booking numbers, train/flight numbers, coach/seat/berth allocations, check-in/out times, room policies, prices, and contact numbers from this document (${fileName || 'attachment'}). Output clean plain text preserving all numbers and details accurately.`,
        },
      ],
      temperature: 0.0,
      maxOutputTokens: 4096,
      timeoutMs: 18000,
    });

    return NextResponse.json({ success: true, text: extracted });
  } catch (err: any) {
    console.warn('PDF extraction error:', err?.message || err);
    return NextResponse.json({ success: false, text: '' }, { status: 200 });
  }
}
