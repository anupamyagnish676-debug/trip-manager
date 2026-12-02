import { NextRequest, NextResponse } from 'next/server';
import { getVercelApiKey } from '@/app/api/gemini/route';

/**
 * Extracts full readable text (PNRs, tables, passenger names, policies, timings)
 * from uploaded PDFs or voucher images using Gemini multimodal, ready for Modern RAG chunking.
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

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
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
            },
          ],
          generationConfig: {
            temperature: 0.0,
            maxOutputTokens: 4096,
          },
        }),
        signal: AbortSignal.timeout(15000),
      }
    );

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      console.warn('Gemini PDF extraction failed:', errText);
      return NextResponse.json({ success: false, text: '' }, { status: 200 });
    }

    const data = await geminiRes.json();
    const extracted =
      data?.candidates?.[0]?.content?.parts
        ?.map((p: any) => p.text || '')
        .join('\n')
        .trim() || '';

    return NextResponse.json({ success: true, text: extracted });
  } catch (err: any) {
    console.warn('PDF extraction error:', err?.message || err);
    return NextResponse.json({ success: false, text: '' }, { status: 200 });
  }
}
