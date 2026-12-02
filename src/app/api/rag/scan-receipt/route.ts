import { NextRequest, NextResponse } from 'next/server';
import { getVercelApiKey } from '@/app/api/gemini/route';

const ALLOWED_CATEGORIES = [
  'food',
  'stay',
  'travel',
  'fuel',
  'activities',
  'drinks',
  'groceries',
  'misc',
] as const;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { dataUrl } = body || {};
    const apiKey = getVercelApiKey();

    if (!apiKey) {
      return NextResponse.json(
        { success: false, message: 'Server GEMINI_API_KEY is not configured.' },
        { status: 500 }
      );
    }

    if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) {
      return NextResponse.json(
        { success: false, message: 'Valid receipt image or PDF is required.' },
        { status: 400 }
      );
    }

    const [header, base64Data] = dataUrl.split(',');
    const mimeMatch = header?.match(/data:([^;]+);/);
    const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';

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
                    data: base64Data || '',
                  },
                },
                {
                  text: `Analyze this receipt/bill/invoice and extract the expense details as strict JSON with keys:
- "title": short descriptive merchant or bill title (e.g. "IndianOil Petrol Pump" or "Highway Dhaba Lunch")
- "amount": final total payable numeric amount (number only, no currency symbol)
- "category": strictly one of ${ALLOWED_CATEGORIES.join(', ')}
- "notes": optional short summary of items or date/invoice number

Return ONLY valid JSON with no markdown fences.`,
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 512,
            responseMimeType: 'application/json',
          },
        }),
        signal: AbortSignal.timeout(15000),
      }
    );

    if (!geminiRes.ok) {
      return NextResponse.json(
        { success: false, message: 'Could not scan receipt right now.' },
        { status: 200 }
      );
    }

    const data = await geminiRes.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const cleaned = rawText.replace(/```json\n?/gi, '').replace(/```\n?/g, '').trim();
    const parsed = JSON.parse(cleaned);

    const safeCategory = ALLOWED_CATEGORIES.includes(parsed.category)
      ? parsed.category
      : 'misc';

    return NextResponse.json({
      success: true,
      data: {
        title: typeof parsed.title === 'string' ? parsed.title.trim() : '',
        amount: typeof parsed.amount === 'number' && parsed.amount > 0 ? parsed.amount : undefined,
        category: safeCategory,
        notes: typeof parsed.notes === 'string' ? parsed.notes.trim() : '',
      },
    });
  } catch (err: any) {
    console.warn('Receipt scan error:', err?.message || err);
    return NextResponse.json(
      { success: false, message: 'Could not parse receipt details.' },
      { status: 200 }
    );
  }
}
