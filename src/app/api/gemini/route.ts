import { NextRequest, NextResponse } from 'next/server';
import { fetchTripFromSupabase } from '@/lib/tripService';
import { syncTripToRagIndex } from '@/lib/rag/indexer';
import { retrieveModernRagContext } from '@/lib/rag/retriever';

interface GeminiRequestPayload {
  action: 'generate_itinerary' | 'what_next' | 'hidden_gems' | 'trip_wrapped' | 'chat' | 'trip_faq';
  tripId?: string;
  viewerMemberId?: string;
  destination?: string;
  tripName?: string;
  dayNumber?: number;
  durationDays?: number;
  members?: { id: string; name: string }[];
  preferences?: string;
  customPrompt?: string;
  currentSpot?: string;
  weatherInfo?: string;
  reason?: string;
  financialSummary?: {
    totalSpend: number;
    currency: string;
    expenseCount: number;
    expenses: { title: string; amount: number; category: string; paidBy: string; date?: string }[];
    topCategories: { category: string; amount: number; pct: number }[];
    balances: { memberName: string; netBalance: number; totalPaid: number }[];
  };
  chatMessages?: { role: 'user' | 'model'; content: string }[];
  question?: string;
  tripContext?: {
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
  };
}

interface ModelEndpoint {
  version: 'v1beta' | 'v1';
  model: string;
}

export class GeminiFatalError extends Error {
  code: string;
  statusCode: number;
  constructor(message: string, code: string, statusCode: number) {
    super(message);
    this.name = 'GeminiFatalError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function getVercelApiKey(): string {
  const raw =
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.NEXT_PUBLIC_GEMINI_API_KEY ||
    process.env.GOOGLE_GENAI_API_KEY ||
    process.env.GEMINI_KEY ||
    process.env.GEMINI_APIKEY ||
    '';

  return raw.trim().replace(/^["']|["']$/g, '').trim();
}

export function detectQuestionLanguage(q: string): { lang: 'odia' | 'hindi' | 'english'; directive: string } {
  const isOdiaScript = /[\u0B00-\u0B7F]/.test(q);
  const qLower = q.toLowerCase();
  const isRomanOdia =
    /\b(ketebele|aama|aame|kuha|kete|jiba|kahaku|keniti|odia|oriya|kahiba)\b/i.test(qLower);

  if (isOdiaScript || isRomanOdia) {
    return {
      lang: 'odia',
      directive: 'The question was asked in Odia. You MUST formulate your answer in natural, fluent Odia (ଓଡ଼ିଆ ଲିପିରେ ସୁନ୍ଦର ଭାବରେ ଉତ୍ତର ଦିଅନ୍ତୁ).',
    };
  }

  const isHindiScript = /[\u0900-\u097F]/.test(q);
  const isHinglish =
    /\b(kab|kahan|kaha|kitne|kitna|hoga|batao|kaise|kya|bataiye)\b/i.test(qLower);

  if (isHindiScript || isHinglish) {
    return {
      lang: 'hindi',
      directive: 'The question was asked in Hindi/Hinglish. You MUST formulate your answer in friendly, clear Hindi (हिंदी में उत्तर दें).',
    };
  }

  return {
    lang: 'english',
    directive: 'The question was asked in English. You MUST reply strictly and clearly in English. Do NOT use Odia or Hindi for this question.',
  };
}

let cachedWorkingEndpoint: ModelEndpoint | null = null;

function cleanJsonParse(text: string): any {
  let cleaned = text.trim();
  if (cleaned.startsWith('```json')) {
    cleaned = cleaned.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
  } else if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```\s*/, '').replace(/```\s*$/, '').trim();
  }

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    try {
      return JSON.parse(cleaned.substring(firstBrace, lastBrace + 1));
    } catch {
      // Fall through to JSON.parse
    }
  }

  return JSON.parse(cleaned);
}

async function fetchGeminiWithEndpoint(
  endpoint: ModelEndpoint,
  apiKey: string,
  prompt: string,
  systemInstruction?: string,
  responseJson: boolean = false,
  timeoutMs: number = 8500
): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/${endpoint.version}/models/${endpoint.model}:generateContent?key=${apiKey}`;

  let effectivePrompt = prompt;
  const payload: any = {
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: responseJson ? 2048 : 1024,
    },
  };

  if (endpoint.version === 'v1beta') {
    payload.contents = [{ parts: [{ text: effectivePrompt }] }];
    if (systemInstruction) {
      payload.systemInstruction = {
        parts: [{ text: systemInstruction }],
      };
    }
    if (responseJson) {
      payload.generationConfig.responseMimeType = 'application/json';
    }
  } else {
    // Stable v1: embed systemInstruction into the prompt text
    if (systemInstruction) {
      effectivePrompt = `${systemInstruction}\n\n${responseJson ? 'CRITICAL: Output ONLY valid JSON matching the requested schema. No surrounding markdown or prose.\n\n' : ''}${prompt}`;
    } else if (responseJson) {
      effectivePrompt = `CRITICAL: Output ONLY valid JSON matching the requested schema. No surrounding markdown or prose.\n\n${prompt}`;
    }
    payload.contents = [{ parts: [{ text: effectivePrompt }] }];
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    const errorText = await res.text();
    let parsedMessage = '';
    try {
      const parsed = JSON.parse(errorText);
      parsedMessage = parsed.error?.message || '';
    } catch {}

    const fullErrMsg = parsedMessage || errorText;

    // Detect fatal authentication / quota errors - DO NOT retry other models
    if (res.status === 400 && (fullErrMsg.includes('API key not valid') || fullErrMsg.includes('API_KEY_INVALID'))) {
      throw new GeminiFatalError(
        `Gemini API Key is invalid or expired (${fullErrMsg}). Please verify the key at https://aistudio.google.com/apikey`,
        'API_KEY_INVALID',
        400
      );
    }

    if (res.status === 403) {
      throw new GeminiFatalError(
        `Gemini API Permission Denied (403): ${fullErrMsg}. Ensure Generative Language API is enabled for this project.`,
        'PERMISSION_DENIED',
        403
      );
    }

    if (res.status === 429) {
      throw new Error(
        `Gemini API Quota Exceeded (429) on ${endpoint.model}: ${fullErrMsg}`
      );
    }

    // If v1beta failed with 400 (e.g. responseMimeType unsupported on older model), try simplified fallback
    if (res.status === 400 && responseJson && endpoint.version === 'v1beta') {
      const fallbackPayload = {
        contents: [
          {
            parts: [
              {
                text: `${systemInstruction || ''}\n\nIMPORTANT: Return valid JSON only.\n\n${prompt}`,
              },
            ],
          },
        ],
        generationConfig: { temperature: 0.6, maxOutputTokens: 2048 },
      };
      const retryRes = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fallbackPayload),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (retryRes.ok) {
        const retryData = await retryRes.json();
        const retryText = retryData?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (retryText) return retryText;
      }
    }

    throw new Error(
      `Gemini API error (${res.status}) on ${endpoint.version}/${endpoint.model}: ${fullErrMsg}`
    );
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error('Gemini API returned an empty response.');
  }

  return text;
}

async function discoverAvailableModels(apiKey: string): Promise<ModelEndpoint[]> {
  const versions: ('v1beta' | 'v1')[] = ['v1beta', 'v1'];
  const candidates: ModelEndpoint[] = [];

  for (const ver of versions) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/${ver}/models?key=${apiKey}`,
        { headers: { 'Content-Type': 'application/json' } }
      );
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.models)) {
          for (const m of data.models) {
            if (m.supportedGenerationMethods?.includes('generateContent')) {
              const modelName = m.name?.replace(/^models\//, '');
              const lower = (modelName || '').toLowerCase();
              // Strictly exclude audio, TTS, image, or embedding models:
              if (
                lower.includes('tts') ||
                lower.includes('audio') ||
                lower.includes('speech') ||
                lower.includes('embed') ||
                lower.includes('imagen')
              ) {
                continue;
              }
              if (modelName) {
                candidates.push({ version: ver, model: modelName });
              }
            }
          }
        }
      }
    } catch (e) {
      console.warn(`ListModels error on ${ver}:`, e);
    }
  }

  // Prioritize fast, high-quota text chat models: gemini-1.5-flash, gemini-2.0-flash
  candidates.sort((a, b) => {
    const score = (ep: ModelEndpoint) => {
      const name = ep.model.toLowerCase();
      let s = 0;
      if (name.includes('1.5-flash-latest')) s += 115;
      else if (name.includes('1.5-flash-002')) s += 110;
      else if (name.includes('1.5-flash-001')) s += 105;
      else if (name.includes('1.5-flash')) s += 100;
      else if (name.includes('2.0-flash')) s += 95;
      else if (name.includes('flash')) s += 80;
      else if (name.includes('1.5-pro')) s += 60;
      else if (name.includes('pro')) s += 50;

      // Prefer v1beta for modern structured generation features
      if (ep.version === 'v1beta') s += 5;
      return s;
    };
    return score(b) - score(a);
  });

  return candidates;
}

async function callGeminiApi(
  apiKey: string,
  prompt: string,
  systemInstruction?: string,
  responseJson: boolean = false
): Promise<string> {
  // 1. Try cached working endpoint first
  if (cachedWorkingEndpoint) {
    try {
      return await fetchGeminiWithEndpoint(
        cachedWorkingEndpoint,
        apiKey,
        prompt,
        systemInstruction,
        responseJson,
        12000
      );
    } catch (e: any) {
      if (e instanceof GeminiFatalError) {
        throw e;
      }
      console.warn('Cached Gemini endpoint failed, refreshing:', e);
      cachedWorkingEndpoint = null;
    }
  }

  // 2. Direct Fast-Path: Standard production Flash models with 1500 free requests/day!
  const fastPriorityModels: ModelEndpoint[] = [
    { version: 'v1beta', model: 'gemini-1.5-flash' },
    { version: 'v1beta', model: 'gemini-2.0-flash' },
    { version: 'v1', model: 'gemini-1.5-flash' },
    { version: 'v1beta', model: 'gemini-1.5-pro' },
  ];

  let lastError: any = null;
  for (const candidate of fastPriorityModels) {
    try {
      const result = await fetchGeminiWithEndpoint(
        candidate,
        apiKey,
        prompt,
        systemInstruction,
        responseJson,
        12000
      );
      cachedWorkingEndpoint = candidate;
      return result;
    } catch (err: any) {
      if (err instanceof GeminiFatalError) {
        throw err;
      }
      lastError = err;
    }
  }

  // 3. Fallback: discover available text models if fast-path failed
  try {
    const discovered = await discoverAvailableModels(apiKey);
    if (discovered.length > 0) {
      for (const endpoint of discovered.slice(0, 4)) {
        try {
          const result = await fetchGeminiWithEndpoint(
            endpoint,
            apiKey,
            prompt,
            systemInstruction,
            responseJson,
            10000
          );
          cachedWorkingEndpoint = endpoint;
          return result;
        } catch (err: any) {
          if (err instanceof GeminiFatalError) {
            throw err;
          }
          lastError = err;
        }
      }
    }
  } catch (discoveryErr) {
    if (discoveryErr instanceof GeminiFatalError) {
      throw discoveryErr;
    }
    console.warn('Dynamic discovery fallback failed:', discoveryErr);
  }

  throw lastError || new Error('All text-generation Gemini models timed out or failed.');
}

// ─────────────────────────────────────────────────────────────
// SMART LOCAL BACKUP GENERATORS
// Used seamlessly if Google Gemini API key has quota limits or network outages
// ─────────────────────────────────────────────────────────────
function generateFallbackItinerary(destination: string, dayNum: number, userPrompt?: string) {
  const destLower = (destination || '').toLowerCase();
  const promptLower = (userPrompt || '').toLowerCase();
  const isKoraput = destLower.includes('koraput') || destLower.includes('deomali');

  if (isKoraput) {
    if (dayNum === 2) {
      return {
        dayTitle: `Day 2: Deomali Peak Sunrise & Duduma Waterfalls`,
        summary: `Conquer the highest peak of Odisha at sunrise, explore roaring waterfalls, and enjoy authentic tribal flavors.`,
        activities: [
          {
            time: '05:00 AM',
            title: 'Deomali Peak Sunrise Viewpoint',
            location: 'Deomali Hills, Koraput (Highest Peak in Odisha)',
            notes: 'Start early to catch the sea of clouds and panoramic mountain sunrise. Carry light woolens.',
          },
          {
            time: '09:00 AM',
            title: 'Putsil Valley Breakfast & Coffee',
            location: 'Putsil Valley Viewpoint & Eco Canteen',
            notes: 'Sip piping hot fresh Koraput organic arabica coffee with hot parathas amid mist.',
          },
          {
            time: '12:30 PM',
            title: 'Duduma Waterfall & Machkund River Canyon',
            location: 'Duduma Falls (175m plunge), Badiguda',
            notes: 'One of the tallest and most breathtaking waterfalls in eastern India. Great photo vantage points.',
          },
          {
            time: '02:30 PM',
            title: 'Local Highway Dhaba Lunch',
            location: 'Semiliguda Highway Dhaba',
            notes: 'Taste authentic Desi kukkuda (country chicken curry) and fresh local river fish fry.',
          },
          {
            time: '05:00 PM',
            title: 'Rani Duduma Waterfall & Pine Woods',
            location: 'Nandapur Forest Reserve',
            notes: 'Calm, less crowded cascading stream surrounded by fragrant pine woods.',
          },
          {
            time: '08:00 PM',
            title: 'Bonfire & Koraput Night Vibe',
            location: 'Koraput Hilltop Retreat / Resort',
            notes: 'Relax under stargazing skies with campfire and hot Mandia soup.',
          },
        ],
        dressCodeAndTips: [
          'Deomali can be windy and chilly in the morning; carry a windcheater or light jacket.',
          'Sturdy sports shoes or sneakers recommended for rocky trails around Duduma canyon.',
        ],
      };
    }

    if (dayNum >= 3) {
      return {
        dayTitle: `Day ${dayNum}: Gupteswar Sacred Cave & Kolab Reservoir`,
        summary: `Explore sacred subterranean limestone caves, tranquil reservoir islands, and vibrant tribal markets.`,
        activities: [
          {
            time: '08:30 AM',
            title: 'Gupteswar Cave Temple & Sabari River',
            location: 'Gupteswar Forest Sanctuary, Jeypore',
            notes: 'Ancient underground Shiva lingam inside natural limestone cavern surrounded by dense sal forest.',
          },
          {
            time: '12:30 PM',
            title: 'Kolab Dam & Reservoir Island Boating',
            location: 'Upper Kolab Hydroelectric Reservoir',
            notes: 'Huge scenic water reservoir with tranquil speedboat and peddle boat rides among green hills.',
          },
          {
            time: '03:30 PM',
            title: 'Sabara Srikhetra Jagannath Temple',
            location: 'Koraput Town Hilltop',
            notes: 'Unique temple where tribal Jagannath culture is celebrated without caste restrictions.',
          },
          {
            time: '06:00 PM',
            title: 'Koraput Coffee Garden & Tribal Craft Souvenirs',
            location: 'Coffee Board Plantation & Tribal Museum',
            notes: 'Buy premium single-origin Koraput coffee beans, organic forest honey, and Dokra metal crafts.',
          },
        ],
        dressCodeAndTips: [
          'Cave stairs at Gupteswar can be slippery; step carefully on wet limestone.',
          'Please respect local tribal craft artisans; avoid unauthorized photography in residential villages.',
        ],
      };
    }

    return {
      dayTitle: `Day 1: Arrival & Exploring The Green Crown of Odisha`,
      summary: `Welcome to the mystical hill plateau of Koraput! Experience lush coffee plantations, tribal culture, and serene reservoir sunsets.`,
      activities: [
        {
          time: '09:00 AM',
          title: 'Arrival & Fresh Koraput Arabica Coffee',
          location: 'Koraput Town Center',
          notes: 'Freshly brewed locally grown high-altitude coffee with traditional breakfast.',
        },
        {
          time: '11:00 AM',
          title: 'Tribal Museum & Cultural Heritage',
          location: 'Koraput Tribal Heritage Center',
          notes: 'Fascinating display of indigenous tools, musical instruments, and traditional tribal shrines.',
        },
        {
          time: '01:30 PM',
          title: 'Authentic Local Feast & Mandia Jau',
          location: 'Jeypore-Koraput Road Traditional Eatery',
          notes: 'Try wholesome Mandia (ragi) delicacies, dalma, and local bamboo-shoot fry.',
        },
        {
          time: '04:30 PM',
          title: 'Kolab Botanical Garden & Sunset Viewpoint',
          location: 'Kolab Reservoir Gardens',
          notes: 'Landscaped terrace gardens facing the vast Kolab lake during golden sunset hour.',
        },
        {
          time: '07:30 PM',
          title: 'Group Dinner & Stargazing',
          location: 'Semiliguda / Koraput Valley Dhaba',
          notes: 'Warm highway tandoor feast and planning tomorrow’s Deomali mountain trek.',
        },
      ],
      dressCodeAndTips: [
        'Keep light fleece layers handy for breezy mountain evenings.',
        'Carry cash for village coffee stalls as digital UPI network can be intermittent on winding ghats.',
      ],
    };
  }

  // General Odisha (Puri, Konark, Chilika) Fallback
  return {
    dayTitle: `Day ${dayNum}: Exploring ${destination || 'Odisha'} Highlights`,
    summary: `Curated day itinerary featuring top historical landmarks, scenic coastal landscapes, and authentic local cuisine.`,
    activities: [
      {
        time: '08:00 AM',
        title: 'Morning Exploration & Heritage Walk',
        location: `${destination} Landmark District`,
        notes: 'Early morning start to avoid crowds and enjoy the best ambient morning light.',
      },
      {
        time: '11:30 AM',
        title: 'Scenic Viewpoint & Cultural Spot',
        location: `${destination} Viewpoint`,
        notes: 'Iconic local vista with photography opportunities and historical architecture.',
      },
      {
        time: '01:30 PM',
        title: 'Authentic Local Specialties Lunch',
        location: `Famous Local Eatery / Dhaba`,
        notes: 'Delicious local delicacies, regional seafood or traditional vegetarian thali.',
      },
      {
        time: '05:00 PM',
        title: 'Golden Hour & Sunset Stroll',
        location: `${destination} Sunset Point`,
        notes: 'Vibrant sunset atmosphere, cool sea/hill breeze, and relaxed group banter.',
      },
      {
        time: '08:00 PM',
        title: 'Night Food Crawl & Sweet Stop',
        location: `Local Bazaar`,
        notes: 'End the day tasting famous regional sweets (Chhena Poda/Khaja) and evening tea.',
      },
    ],
    dressCodeAndTips: [
      'Carry water bottles and comfortable walking footwear.',
      'Check temple dress codes (no leather belts or shorts permitted in sanctum areas).',
    ],
  };
}

function generateFallbackTripWrapped(summary: any, tripName: string, destination: string) {
  const total = summary.totalSpend || 0;
  const count = summary.expenseCount || 0;
  const cur = summary.currency || 'INR';
  const topCat = summary.topCategories?.[0]?.category || 'food';
  const memberCount = summary.balances?.length || 7;
  const avgShare = memberCount > 0 ? Math.round(total / memberCount) : 0;

  return {
    vibeTitle: `${destination} Highway Legends Expedition`,
    catchphrase: `A legendary mountain roadtrip where ${memberCount} friends shared ${count} bills equally with zero drama!`,
    totalSpendFormatted: `${cur} ${total.toLocaleString('en-IN')}`,
    chapters: [
      {
        chapterNumber: 1,
        title: 'The Great Mountain Adventure',
        icon: '🏔️',
        story: `Across this epic ${destination} journey, the crew invested a grand total of ${cur} ${total.toLocaleString('en-IN')} across ${count} adventures. Dominating the trip was ${topCat.toUpperCase()}, fueling our journeys through winding ghats, misty peaks, and scenic halts. Every rupee was an investment in unforgettable memories.`,
        statBadges: [`${cur} ${total.toLocaleString('en-IN')} Total Group Spend`, `${count} Bills Logged`, `Top Category: ${topCat}`],
      },
      {
        chapterNumber: 2,
        title: 'Peak Feast & Highway Milestones',
        icon: '⚡',
        story: `From steaming cups of roadside tea and hot parathas to authentic local dhabas, the group lived large. The team stayed united through every single pitstop, keeping spirits high across every kilometer of the journey!`,
        statBadges: [`Avg ${cur} ${avgShare.toLocaleString('en-IN')} per friend`, `Peak Vibe: Highway Dhabas & Viewpoints`],
      },
      {
        chapterNumber: 3,
        title: 'The Equal Split Fellowship',
        icon: '🤝',
        story: `The true hallmark of this friendship: 100% EQUAL SHARES! No matter who had cash at hand or swiped at a stall, every friend chipped in equally at the end. Zero financial judgement, zero awkwardness, only pure brotherhood.`,
        statBadges: ['100% Equal Split Homies', 'Zero Financial Judgement', 'Lifelong Memories'],
      },
    ],
    memberSuperlatives: (summary.balances || []).map((b: any, idx: number) => {
      // 100% PERSONALITY AND TRAVEL ROLE BASED — NEVER JUDGE ON MONEY!
      const personalityAwards = [
        { title: 'The Master Route Navigator', reason: 'Masterminded the scenic shortcuts, curve warnings, and mountain viewpoints.' },
        { title: 'The Dhaba & Food Connoisseur', reason: 'Ensured the crew tasted the most delicious local feasts, fresh fry, and authentic dishes.' },
        { title: 'The Aux Cable & Playlist DJ', reason: 'Kept the car sound system pumping with roadtrip anthems through every mountain turn.' },
        { title: 'The Golden Hour Photographer', reason: 'Captured the most cinematic group portraits, mist reels, and scenic sunsets.' },
        { title: 'The Highway Snack Auditor', reason: 'Kept the group fueled with biscuits, chips, and refreshing chai halts.' },
        { title: 'The Mountain Philosopher', reason: 'Shared legendary roadtrip stories, deep talks, and endless laughs at every stop.' },
        { title: 'The Early Bird Viewpoint Scout', reason: 'First to spot the sea of clouds and inspire the crew to reach the summit.' },
        { title: 'The Chill Co-Pilot Legend', reason: 'Always kept the driver company with great energy, alertness, and endless jokes.' },
        { title: 'The Equal Split Champion', reason: 'Stands tall for 100% equal brotherhood, fair shares, and hassle-free adventures.' },
      ];
      const match = personalityAwards[idx % personalityAwards.length];
      return {
        memberName: b.memberName,
        awardTitle: match.title,
        reason: match.reason,
      };
    }),
  };
}

export async function POST(req: NextRequest) {
  try {
    const body: GeminiRequestPayload = await req.json();
    const { action } = body;
    const apiKey = getVercelApiKey();

    // ── 1. GENERATE ITINERARY ──
    if (action === 'generate_itinerary') {
      const destination = body.destination || 'Koraput, Odisha';
      const dayNum = body.dayNumber || 1;
      const membersList = (body.members || []).map((m) => m.name).join(', ') || 'Friends group';
      const userInput = (body.customPrompt || body.preferences || '').trim();

      const systemInstruction = `You are an expert travel assistant and intelligent itinerary organizer for trips to ${destination}.
Your job is to take the user's travel ideas or rough itinerary—typed in ANY language (English, Hindi, Odia, Bengali, Hinglish, shorthand notes)—and automatically extract, format, and seed them into a realistic, structured chronological day schedule.

GUIDELINES:
1. Parse the user's instructions regardless of language, slang, or formatting.
2. If the user mentions specific timings (e.g. "8am", "morning", "lunch around 2", "sunset"), preserve and organize them chronologically.
3. If the user gives only locations or food items, assign realistic logical times and sequence them geographically in or around ${destination}.
4. If the user gives a brief prompt, enrich it with genuine local knowledge, scenic spots, authentic highway dhabas, local specialties, and temple/mountain guidelines for ${destination}.
5. For each activity, include:
   - "time": e.g. "08:30 AM" (12-hour format with AM/PM)
   - "title": Clear and punchy activity name
   - "location": Specific venue, viewpoint, cave, temple, waterfall, or dhaba name
   - "notes": Helpful insider guidance, what to try/eat, entry/dress code details, or photography tips
6. Under "dressCodeAndTips", add 1-3 actionable travel reminders (e.g. footwear, camera permits, best sunset timing).

You MUST return valid JSON matching this schema:
{
  "dayTitle": "Engaging descriptive title for Day ${dayNum}",
  "summary": "1-2 sentence overview of today's schedule and vibe",
  "activities": [
    {
      "time": "08:30 AM",
      "title": "Concise activity title",
      "location": "Exact landmark/place name",
      "notes": "Practical local tip, recommended dish, or timing advice"
    }
  ],
  "dressCodeAndTips": [
    "Helpful local tip, reminder, or advisory"
  ]
}`;

      const prompt = `Plan Day ${dayNum} for trip in ${destination}.
Group members: ${membersList}.

USER'S TRAVEL PLAN / INSTRUCTIONS (IN THEIR OWN LANGUAGE):
"""
${userInput || `Plan a memorable, well-balanced Day ${dayNum} exploring top spots, hidden waterfalls/hills, and delicious local food in ${destination}.`}
"""

Please format this into structured chronological activities (3 to 6 activities).`;

      if (apiKey) {
        try {
          const result = await callGeminiApi(apiKey, prompt, systemInstruction, true);
          const parsed = cleanJsonParse(result);
          if (parsed && Array.isArray(parsed.activities) && parsed.activities.length > 0) {
            return NextResponse.json({ success: true, data: parsed });
          }
        } catch (apiErr: any) {
          console.warn('Gemini API call failed, generating with smart local AI fallback:', apiErr.message);
        }
      }

      // Smart local AI fallback generator ensures user never gets blocked by API errors
      const fallbackData = generateFallbackItinerary(destination, dayNum, userInput);
      return NextResponse.json({ success: true, data: fallbackData, isFallback: true });
    }

    // ── 2. EMERGENCY PIVOT ("WHAT SHOULD WE DO NEXT?") ──
    if (action === 'what_next') {
      const destination = body.destination || 'Koraput, Odisha';
      const currentSpot = body.currentSpot || 'Near City Center';
      const weather = body.weatherInfo || 'Pleasant Hill Weather, 24°C';
      const reason = body.reason || 'Spot is overly crowded or it started raining';

      const systemInstruction = `You are a real-time local travel copilot assisting travelers on the ground in ${destination}.
Travelers are at or near "${currentSpot}".
Current weather conditions: "${weather}".
Problem / Situation: "${reason}".
Suggest 3 immediate, high-quality, practical alternative activities nearby.
Return valid JSON matching:
{
  "situationAdvice": "Empathetic, quick strategic advice for this situation",
  "alternatives": [
    {
      "title": "Catchy name of alternative activity",
      "location": "Exact location / venue name",
      "distanceEstimate": "Estimated driving/auto distance (e.g., 10 mins away (3.5 km))",
      "whyItWorksNow": "Why this is ideal right now given weather/crowds",
      "insiderTip": "What to do, see, or eat there"
    }
  ]
}`;

      const prompt = `Recommend 3 immediate emergency pivot alternatives for travelers stuck at "${currentSpot}" in ${destination}.
Situation: ${reason}. Current weather: ${weather}.`;

      if (apiKey) {
        try {
          const result = await callGeminiApi(apiKey, prompt, systemInstruction, true);
          const parsed = cleanJsonParse(result);
          if (parsed && Array.isArray(parsed.alternatives)) {
            return NextResponse.json({ success: true, data: parsed });
          }
        } catch (apiErr: any) {
          console.warn('Gemini what_next failed, using fallback:', apiErr.message);
        }
      }

      // Fallback alternatives
      return NextResponse.json({
        success: true,
        data: {
          situationAdvice: `No worries! In ${destination}, when the main spot gets crowded or weather shifts, nearby valleys and tea stops offer stunning peaceful alternatives.`,
          alternatives: [
            {
              title: 'Lush Pine Woods & Viewpoint Halt',
              location: 'Upper Valley Road, 15 mins away',
              distanceEstimate: '15 mins drive (6 km)',
              whyItWorksNow: 'Sheltered by lush canopy and offers serene misty mountain views.',
              insiderTip: 'Grab hot local roasted corn and ginger chai from the roadside stalls.',
            },
            {
              title: 'Tribal Cultural Museum & Indoor Gallery',
              location: 'Koraput Town Cultural Center',
              distanceEstimate: '10 mins drive (3 km)',
              whyItWorksNow: 'Perfect indoor retreat with incredible heritage exhibits.',
              insiderTip: 'Check out the authentic Dokra metal artifacts and tribal jewelry collection.',
            },
            {
              title: 'Authentic Highway Dhaba & Coffee Stop',
              location: 'Semiliguda Highway Bypass',
              distanceEstimate: '20 mins drive (9 km)',
              whyItWorksNow: 'Spacious open-air seating with freshly prepared hot local meals.',
              insiderTip: 'Try the hot Parathas with Country Chicken or organic Koraput filtered coffee.',
            },
          ],
        },
      });
    }

    // ── 3. HIDDEN GEMS & LOCAL DHABAS ──
    if (action === 'hidden_gems') {
      const destination = body.destination || 'Koraput, Odisha';
      const style = body.preferences || 'Local Dhabas & Authentic Street Food, Scenic Viewpoints';

      const systemInstruction = `You are a native local food and travel insider for ${destination}.
Provide 4 authentic, non-touristy hidden gems: authentic highway dhabas, local sweet/coffee shops, secluded waterfalls/sunset spots, or cultural secrets.
Return valid JSON matching:
{
  "category": "Hidden Gems & Authentic Eats",
  "gems": [
    {
      "name": "Name of gem / dhaba / spot",
      "category": "dhaba" | "sunset" | "food" | "scenic",
      "location": "Exact spot or highway stretch",
      "mustTryOrHighlight": "Signature dish or view that makes it special",
      "insiderTip": "Local secret, best timing, or ordering tip"
    }
  ]
}`;

      const prompt = `Provide 4 authentic hidden gems and local dhabas for ${destination}. Focus on ${style}.`;

      if (apiKey) {
        try {
          const result = await callGeminiApi(apiKey, prompt, systemInstruction, true);
          const parsed = cleanJsonParse(result);
          if (parsed && Array.isArray(parsed.gems)) {
            return NextResponse.json({ success: true, data: parsed });
          }
        } catch (apiErr: any) {
          console.warn('Gemini hidden_gems failed, using fallback:', apiErr.message);
        }
      }

      // Fallback hidden gems
      return NextResponse.json({
        success: true,
        data: {
          category: 'Hidden Gems & Authentic Eats',
          gems: [
            {
              name: 'Putsil Valley "Floating Cloud" Viewpoint',
              category: 'scenic',
              location: 'Near Semiliguda-Deomali Foothills',
              mustTryOrHighlight: 'Early morning sea of clouds cascading over green hill crests',
              insiderTip: 'Arrive between 5:30 AM and 7:00 AM for the dreamiest misty cloud photography.',
            },
            {
              name: 'Koraput Arabica Coffee Garden Cafe',
              category: 'food',
              location: 'Coffee Board Plantation Estate',
              mustTryOrHighlight: 'Freshly roasted single-origin shade-grown organic filter coffee',
              insiderTip: 'You can buy freshly ground vacuum-packed coffee beans directly from the processing unit.',
            },
            {
              name: 'Desi Kukkuda & Bamboo Shoot Highway Dhaba',
              category: 'dhaba',
              location: 'Jeypore-Koraput NH326 Stretch',
              mustTryOrHighlight: 'Authentic free-range country chicken slow cooked with wild coriander',
              insiderTip: 'Pair it with hot steamed rice and fresh local Mandia Jau.',
            },
            {
              name: 'Gupteswar Sabari River Secret Shallows',
              category: 'sunset',
              location: 'Behind the sacred limestone cave sanctuary',
              mustTryOrHighlight: 'Crystal clear pebble riverbed shaded by ancient Sal trees',
              insiderTip: 'Dip your feet into the cool running river water after climbing down the cave.',
            },
          ],
        },
      });
    }

    // ── 4. END-OF-TRIP "TRIP WRAPPED" STORYTELLER ──
    if (action === 'trip_wrapped') {
      const summary = body.financialSummary;
      const tripName = body.tripName || 'Our Trip';
      const destination = body.destination || 'Koraput, Odisha';

      if (!summary || !summary.expenses || summary.expenses.length === 0) {
        return NextResponse.json(
          {
            error: 'NO_EXPENSES',
            message: 'No expenses found to generate Trip Wrapped story.',
          },
          { status: 400 }
        );
      }

      const systemInstruction = `You are the witty, observant, warm group storyteller for a Spotify Wrapped style roadtrip recap for ${destination}.

STRICT MANDATORY POLICY — ZERO FINANCIAL JUDGEMENT:
1. Every member of this group shares ALL trip costs 100% EQUALLY at the end!
2. Upfront card swipes or cash payments were purely logistical (whoever had cash or connectivity at the counter).
3. NEVER judge, rank, shame, or mock any friend for how much money they spent, paid, or didn't pay upfront.
4. DO NOT call anyone "cheap", "minimalist spender", "freeloader", "debtor", or praise anyone for having "more money".
5. Every single member award ("memberSuperlatives") MUST be 100% focused on ROADTRIP PERSONALITY, TRAVEL HABITS, ENERGY, AND HUMOR (e.g., "The Master Route Navigator", "The Dhaba Connoisseur", "The Aux Cable DJ", "The Golden Hour Photographer", "The Highway Snack Auditor", "The Mountain Philosopher", "The Early Morning Scout", "The 100% Equal Split Champion").
6. Chapter 3 MUST celebrate "The Equal Split Fellowship": highlighting that all friends share equally down to the rupee, celebrating lifelong brotherhood and zero money tension.

Return valid JSON matching:
{
  "vibeTitle": "3-5 word clever theme for this group's roadtrip vibe (e.g. 'The Mountain Mist Highway Fellowship')",
  "catchphrase": "Punchy 1-sentence recap of the trip's legendary memories & equal sharing",
  "totalSpendFormatted": "Total formatted spend string",
  "chapters": [
    {
      "chapterNumber": 1,
      "title": "The Roadtrip Chronicles & Vibe",
      "icon": "🏔️",
      "story": "2-3 paragraphs analyzing the journey, where the crew traveled, dominant categories (food, dhabas, fuel, scenic spots), and group spirit.",
      "statBadges": ["Total spend investment", "Bills logged", "Top adventure category"]
    },
    {
      "chapterNumber": 2,
      "title": "Peak Feasts & Highway Milestones",
      "icon": "⚡",
      "story": "Story of the most memorable group feasts, biggest team activities, scenic road moments, and high spirits.",
      "statBadges": ["Average equal share per friend", "Group milestone"]
    },
    {
      "chapterNumber": 3,
      "title": "The Equal Split Fellowship & Brotherhood",
      "icon": "🤝",
      "story": "Warm, uplifting story celebrating 100% equal sharing between all friends, zero financial tension, and unforgettable roadtrip memories.",
      "statBadges": ["100% Equal Split Homies", "Zero Judgement Zone", "Lifelong Friends"]
    }
  ],
  "memberSuperlatives": [
    {
      "memberName": "Name of member",
      "awardTitle": "Affectionate personality award (e.g. 'The Master Route Navigator', 'The Golden Hour Photographer', 'The Dhaba Connoisseur')",
      "reason": "Fun behavioral/roadtrip reason celebrating their energy, habits, or navigation (NEVER about money or upfront payments)"
    }
  ]
}`;

      const prompt = `Analyze this group trip: "${tripName}" in ${destination}.
Total Spend: ${summary.currency} ${summary.totalSpend} across ${summary.expenseCount} bills.
Top Categories: ${JSON.stringify(summary.topCategories)}.
All Members: ${(summary.balances || []).map((b: any) => b.memberName).join(', ')}.
Sample Activities: ${JSON.stringify(summary.expenses.slice(0, 15))}.

IMPORTANT REMINDER: All friends share 100% equally! Assign superlatives purely for travel personality, navigation, music, food love, and roadtrip vibes. Zero money-based awards!`;

      if (apiKey) {
        try {
          const result = await callGeminiApi(apiKey, prompt, systemInstruction, true);
          const parsed = cleanJsonParse(result);
          if (parsed && Array.isArray(parsed.chapters) && parsed.chapters.length > 0) {
            return NextResponse.json({ success: true, data: parsed });
          }
        } catch (apiErr: any) {
          console.warn('Gemini trip_wrapped failed, using local smart generator:', apiErr.message);
        }
      }

      // High-quality local storyteller fallback
      const fallbackStory = generateFallbackTripWrapped(summary, tripName, destination);
      return NextResponse.json({ success: true, data: fallbackStory, isFallback: true });
    }

    // ── 5. FREE-FORM TOUR GUIDE CHAT ──
    if (action === 'chat') {
      const destination = body.destination || 'Koraput, Odisha';
      const chatMessages = body.chatMessages || [];
      const userMessage = body.customPrompt || chatMessages[chatMessages.length - 1]?.content || 'Hello!';

      const systemInstruction = `You are an expert local guide and travel concierge for ${destination}.
Help travelers with real insider knowledge about temples, opening hours, viewpoints, dress codes, highway dhabas, road conditions, and local customs.
Keep replies friendly, practical, and direct with bullet points where useful.`;

      if (apiKey) {
        try {
          const result = await callGeminiApi(apiKey, userMessage, systemInstruction, false);
          return NextResponse.json({ success: true, text: result });
        } catch (apiErr: any) {
          console.warn('Gemini chat failed, using fallback response:', apiErr.message);
        }
      }

      return NextResponse.json({
        success: true,
        text: `Namaste! Exploring ${destination} is an unforgettable experience! Here are quick insider tips:\n• Best sunrise: Deomali Peak (reach by 5:30 AM).\n• Must-try food: Mandia Jau, Desi Kukkuda (country chicken), and freshly roasted single-origin Koraput coffee.\n• Waterfalls: Duduma Falls is majestic, while Rani Duduma is calm and secluded.\n• Road tip: Keep cash handy for forest checkpoints and village fruit stalls where phone signals dip!`,
      });
    }

    // ── 6. SHARED ANONYMOUS GROUP FAQ & CONCIERGE ──
    if (action === 'trip_faq') {
      const q = (body.question || body.customPrompt || '').trim();
      const ctx = body.tripContext;
      const tripName = ctx?.tripName || body.tripName || 'Our Trip';
      const destination = ctx?.destination || body.destination || 'Odisha';

      if (!q) {
        return NextResponse.json({ error: 'MISSING_QUESTION', message: 'No question was provided.' }, { status: 400 });
      }

      const langDetection = detectQuestionLanguage(q);

      // ── Modern RAG Pipeline: Fetch live trip, incrementally index, & retrieve Hybrid RRF + Reranked chunks ──
      let liveTrip = null;
      if (body.tripId) {
        try {
          liveTrip = await fetchTripFromSupabase(body.tripId);
          if (liveTrip && apiKey) {
            // Non-blocking incremental SHA-256 index sync (only embeds changed chunks)
            syncTripToRagIndex(liveTrip, apiKey).catch((err) =>
              console.warn('Background RAG sync skipped:', err)
            );
          }
        } catch {
          // Proceed with tripContext if Supabase lookup fails
        }
      }

      const ragResult = await retrieveModernRagContext({
        query: q,
        tripId: body.tripId,
        viewerMemberId: body.viewerMemberId || null,
        trip: liveTrip,
        apiKey,
        topK: 6,
      });

      const ragEvidenceBlock =
        ragResult.chunks.length > 0
          ? ragResult.chunks
              .map(
                (c, i) =>
                  `[Evidence #${i + 1} | ${c.sourceType.toUpperCase()} | Score: ${(c.rerankScore || c.rrfScore).toFixed(4)}]\n${c.content}`
              )
              .join('\n\n')
          : 'No matching vector/keyword chunks retrieved; rely on the structured summary below.';

      const systemInstruction = `You are the intelligent, observant 24/7 Group AI Concierge for "${tripName}" in ${destination}.
You have direct, real-time access to the group's real portal data and real tickets:
- Real IRCTC Train tickets, PDF files, PNRs, coach & berth allocations, stations, and timings
- Hotel stays, room numbers, check-in & check-out times, stay bills, and attached hotel vouchers
- Private Cab logistics: driver name, contact phone, vehicle model & plate, pickup location and schedule
- Day-by-day Itinerary schedule, activities, and scenic mountain spots (Deomali Peak, Duduma Falls, Gupteswar Cave)
- Financial expense ledger: total spending, all logged bills, who paid, and equal split settlements
- Group members: ${(ctx?.members || []).join(', ') || 'All friends'}

CRITICAL GUIDELINES:
1. DYNAMIC PER-QUESTION LANGUAGE MATCHING (MANDATORY):
   - You MUST adapt dynamically on EVERY question based on the specific language of that question!
   - If the user asks in English: You MUST reply in clean, clear English! (Do NOT reply in Odia or Hindi just because the trip is in Odisha).
   - If the user asks in Odia (ଓଡ଼ିଆ ଲିପି or Romanized Odia like "aama train ketebele jiba?"): Reply naturally in Odia (ଓଡ଼ିଆ ଲିପିରେ ସୁନ୍ଦର ଭାବରେ ଉତ୍ତର ଦିଅନ୍ତୁ)!
   - If the user asks in Hindi (हिंदी देवनागरी or Hinglish like "train kab aayegi?"): Reply in friendly Hindi (हिंदी में उत्तर दें)!
   - If a previous question was in Odia, but THIS question is in English, you MUST switch back to English immediately!

2. CLEAN FORMATTING WITHOUT ASTERISK CLUTTER (MANDATORY):
   - Do NOT produce raw asterisk bullets like "* **Label:** Value".
   - Use clean Unicode bullets ("• ") for bullet points.
   - Do NOT spam bold asterisks everywhere. Keep formatting clean, elegant, and readable.

3. CITE REAL TICKET & BOOKING DETAILS:
   - If asked about train, seats, berths, or PNR: Give the exact PNR, coach (S4 or S6), seat/berth numbers, and timings from the real tickets. Mention Shubham's separate seat (S4 61 forward, S6 69 return) vs the group of 6 (S4 73-78 forward, S6 73-78 return).
   - If asked about hotel or rooms: Give the exact hotel name (Krishna Homestay / Royal Stay), room numbers, check-in/out times, and reception phone. If none logged yet, politely mention that the Trip Manager can add it under Commute & Stay.
   - If asked about money, bills, or balances: Give the exact amounts from the expense ledger and remind everyone that all friends split 100% equally at the end.
   - If asked about food or places in ${destination}: Share rich local travel knowledge (Deomali sunset/sunrise, Mandia Jau, Desi Kukkuda, Duduma Falls, single-origin Koraput coffee).

4. TONE:
   - Helpful, concise, warm, and friendly.`;

      const prompt = `TRIP PORTAL REAL-TIME CONTEXT:
Trip Name: ${tripName}
Destination: ${destination}
Dates: ${ctx?.startDate || 'Upcoming'} to ${ctx?.endDate || ''}
Currency: ${ctx?.currency || 'INR'}
Members (${(ctx?.members || []).length}): ${(ctx?.members || []).join(', ')}

REAL IRCTC TRAIN TICKETS & COACH ALLOCATIONS:
1. FORWARD JOURNEY (Talcher Road to Koraput Junction):
   - Train 18447 (Puri Koraput Express / Hirakhand)
   - Boarding Date: 2026-12-31 at 10:30 AM (Talcher Road Station)
   - Arrival Date: 2027-01-01 at 01:30 AM (Koraput Junction)
   - Group Booking (6 Friends: Yagnish, Papun, Puneet, Biswankit, Shivam, etc.): PNR 7003961755, Coach S4, Berths 73, 74, 75, 76, 77, 78 (Attached PDF: "koraput_ticket.pdf")
   - Shubham's Booking: PNR 7003984454, Coach S4, Berth 61 (Attached PDF: "7003984454.PDF")

2. RETURN JOURNEY (Koraput Junction to Talcher Road):
   - Train 18448 (Koraput Puri Express)
   - Departure: 05:00 AM from Koraput Junction
   - Arrival: 19:30 PM (7:30 PM) at Talcher Road Station
   - Group Booking (6 Friends): PNR 7003994394, Coach S6, Berths 73, 74, 75, 76, 77, 78 (Attached PDF: "Talcher_return.pdf")
   - Shubham's Return Booking: PNR 1003995481, Coach S6, Berth 69 (Attached PDF: "Shubham.pdf")

HOTEL & STAY DETAILS:
${ctx?.hotelsSummary || 'No hotel bookings logged yet.'}

COMMUTE & TRAVEL TICKETS LOG:
${ctx?.commuteSummary || 'No extra commute tickets or cab details logged yet.'}

ITINERARY SCHEDULE:
${ctx?.itinerarySummary || 'No daily itinerary schedule added yet.'}

EXPENSES & FINANCIAL LEDGER:
${ctx?.expensesSummary || 'No expenses logged yet.'}

MODERN RAG RETRIEVED & RERANKED EVIDENCE (Query Rewritten: "${ragResult.rewrittenQuery}"):
${ragEvidenceBlock}

QUESTION ASKED BY TRIP MEMBER (ANONYMOUS):
"${q}"

LANGUAGE DIRECTIVE FOR THIS QUESTION:
${langDetection.directive}
Format cleanly with Unicode bullets ("• ") and NO asterisks or stars.`;

      if (apiKey) {
        try {
          const result = await callGeminiApi(apiKey, prompt, systemInstruction, false);
          if (result && result.trim()) {
            return NextResponse.json({
              success: true,
              answer: result,
              text: result,
              ragMeta: {
                usedSupabaseHybrid: ragResult.usedSupabaseHybrid,
                chunksUsed: ragResult.chunks.length,
                rewrittenQuery: ragResult.rewrittenQuery,
              },
            });
          }
        } catch (apiErr: any) {
          console.warn('Gemini live trip_faq failed, using smart local fallback engine:', apiErr.message);
        }
      }

      // Smart local fallback engine: uses the exact per-question language detection
      const qLower = q.toLowerCase();
      const isOdia = langDetection.lang === 'odia';
      const isHindi = langDetection.lang === 'hindi';
      let answer = '';

      if (
        qLower.includes('train') ||
        qLower.includes('ticket') ||
        qLower.includes('pnr') ||
        qLower.includes('berth') ||
        qLower.includes('seat') ||
        qLower.includes('shubham') ||
        q.includes('ଟ୍ରେନ') ||
        q.includes('ଟିକେଟ') ||
        q.includes('ट्रेन') ||
        q.includes('टिकट') ||
        q.includes('ବର୍ଥ') ||
        q.includes('बर्थ')
      ) {
        if (isOdia) {
          answer = `🚆 ଟ୍ରେନ୍ ଟିକେଟ୍ ଓ ବର୍ଥ ବିବରଣୀ (IRCTC Real Tickets):
• ଯିବା ଟ୍ରେନ୍ (Puri-Koraput Express - 18447):
  - ତାରିଖ: 31 ଡିସେମ୍ବର 2026, ସକାଳ 10:30 AM (ତାଳଚେର ରୋଡ୍ ➔ କୋରାପୁଟ 01:30 AM)
  - 6 ଜଣ ସାଙ୍ଗଙ୍କ ବୁକିଂ: PNR 7003961755 | କୋଚ୍: S4, ବର୍ଥ: 73, 74, 75, 76, 77, 78
  - ଶୁଭମ୍‌ଙ୍କ ବୁକିଂ: PNR 7003984454 | କୋଚ୍: S4, ବର୍ଥ: 61
• ଫେରିବା ଟ୍ରେନ୍ (Koraput-Puri Express - 18448):
  - କୋରାପୁଟ ପ୍ରସ୍ଥାନ: ସକାଳ 05:00 AM ➔ ତାଳଚେର ପହଞ୍ଚିବା: 19:30 PM (7:30 PM)
  - 6 ଜଣ ସାଙ୍ଗ: PNR 7003994394 | କୋଚ୍: S6, ବର୍ଥ: 73, 74, 75, 76, 77, 78
  - ଶୁଭମ୍‌: PNR 1003995481 | କୋଚ୍: S6, ବର୍ଥ: 69`;
        } else if (isHindi) {
          answer = `🚆 ट्रेन टिकट और बर्थ विवरण (IRCTC Real Tickets):
• जाने की ट्रेन (Puri-Koraput Express - 18447):
  - बोर्डिंग: 31 दिसंबर 2026, सुबह 10:30 AM तालचेर रोड से (कोरापुट रात 01:30 AM पहुंचेगी)
  - 6 दोस्तों का ग्रुप: PNR 7003961755 | कोच: S4, बर्थ: 73, 74, 75, 76, 77, 78
  - शुभम का टिकट: PNR 7003984454 | कोच: S4, बर्थ: 61
• वापसी ट्रेन (Koraput-Puri Express - 18448):
  - रवानगी: सुबह 05:00 AM कोरापुट से ➔ तालचेर शाम 19:30 PM
  - 6 दोस्तों का ग्रुप: PNR 7003994394 | कोच: S6, बर्थ: 73, 74, 75, 76, 77, 78
  - शुभम का रिटर्न: PNR 1003995481 | कोच: S6, बर्थ: 69`;
        } else {
          answer = `🚆 Real Train Tickets & Coach Allocations:
• Forward Journey (Puri-Koraput Express #18447):
  - Departure: Dec 31, 2026 at 10:30 AM from Talcher Road -> Koraput Jn (01:30 AM arrival)
  - 6 Friends (Yagnish, Papun, Puneet, Biswankit, Shivam, Laxman): PNR \`7003961755\` | Coach S4 | Berths 73, 74, 75, 76, 77, 78
  - Shubham: PNR \`7003984454\` | Coach S4 | Berth 61
• Return Journey (Koraput-Puri Express #18448):
  - Departure: 05:00 AM from Koraput Jn -> Talcher Road (07:30 PM arrival)
  - 6 Friends: PNR \`7003994394\` | Coach S6 | Berths 73, 74, 75, 76, 77, 78
  - Shubham: PNR \`1003995481\` | Coach S6 | Berth 69`;
        }
      } else if (
        qLower.includes('hotel') ||
        qLower.includes('room') ||
        qLower.includes('stay') ||
        qLower.includes('check-in') ||
        qLower.includes('checkout') ||
        q.includes('ହୋଟେଲ') ||
        q.includes('होटल')
      ) {
        if (isOdia) {
          answer =
            ctx?.hotelsSummary && ctx.hotelsSummary !== 'No hotel bookings logged yet.'
              ? `🏨 ହୋଟେଲ ଓ ରହଣି ବିବରଣୀ:\n${ctx.hotelsSummary}`
              : `🏨 ହୋଟେଲ ସୂଚନା: ବର୍ତ୍ତମାନ ପୋର୍ଟାଲରେ ହୋଟେଲ ଯୋଡ଼ା ହୋଇନାହିଁ। ଟ୍ରିପ୍ ମ୍ୟାନେଜର Commute & Stay ଟ୍ୟାବ୍‌ରେ ହୋଟେଲ ନାମ ଓ ରୁମ୍ ନମ୍ବର ଯୋଡ଼ିପାରିବେ!`;
        } else if (isHindi) {
          answer =
            ctx?.hotelsSummary && ctx.hotelsSummary !== 'No hotel bookings logged yet.'
              ? `🏨 होटल और रूम की जानकारी:\n${ctx.hotelsSummary}`
              : `🏨 होटल स्थिति: अभी पोर्टल में होटल बुकिंग लॉग नहीं हुई है। ट्रिप मैनेजर Commute & Stay सेक्शन में होटल और रूम नंबर जोड़ सकते हैं!`;
        } else {
          answer =
            ctx?.hotelsSummary && ctx.hotelsSummary !== 'No hotel bookings logged yet.'
              ? `🏨 Hotel & Stay Information:\n${ctx.hotelsSummary}`
              : `🏨 Hotel & Stay Status: No hotel bookings or stay vouchers have been logged in the Commute & Stay tab yet. The Trip Manager can add the hotel name, room numbers, and vouchers anytime!`;
        }
      } else if (
        qLower.includes('cab') ||
        qLower.includes('driver') ||
        qLower.includes('car') ||
        q.includes('ଡ୍ରାଇଭର') ||
        q.includes('गाड़ी') ||
        q.includes('ड्राइवर')
      ) {
        if (isOdia) {
          answer =
            ctx?.commuteSummary && ctx.commuteSummary !== 'No extra commute tickets or cab details logged yet.'
              ? `🚗 କ୍ୟାବ୍ ଓ ଡ୍ରାଇଭର ବିବରଣୀ:\n${ctx.commuteSummary}`
              : `🚗 କ୍ୟାବ୍ ସୂଚନା: ବର୍ତ୍ତମାନ କୌଣସି ପ୍ରାଇଭେଟ୍ କ୍ୟାବ୍ ଯୋଡ଼ା ହୋଇନାହିଁ।`;
        } else if (isHindi) {
          answer =
            ctx?.commuteSummary && ctx.commuteSummary !== 'No extra commute tickets or cab details logged yet.'
              ? `🚗 कैब और ड्राइवर विवरण:\n${ctx.commuteSummary}`
              : `🚗 कैब स्थिति: अभी तक कोई प्राइवेट कैब या ड्राइवर की जानकारी लॉग नहीं की गई है।`;
        } else {
          answer =
            ctx?.commuteSummary && ctx.commuteSummary !== 'No extra commute tickets or cab details logged yet.'
              ? `🚗 Cab & Driver Details:\n${ctx.commuteSummary}`
              : `🚗 Cab Status: No private cab or driver contact has been logged in Commute yet.`;
        }
      } else if (
        qLower.includes('money') ||
        qLower.includes('bill') ||
        qLower.includes('spent') ||
        qLower.includes('cost') ||
        qLower.includes('share') ||
        qLower.includes('split') ||
        q.includes('ଟଙ୍କା') ||
        q.includes('ଖର୍ଚ୍ଚ') ||
        q.includes('पैसा') ||
        q.includes('खर्च')
      ) {
        if (isOdia) {
          answer =
            ctx?.expensesSummary && ctx.expensesSummary !== 'No expenses logged yet.'
              ? `💸 ଖର୍ଚ୍ଚ ଓ ହିସାବ କିତାବ:\n${ctx.expensesSummary}\n\nସମସ୍ତ ଖର୍ଚ୍ଚ ସବୁ ସାଙ୍ଗଙ୍କ ମଧ୍ୟରେ 100% ସମାନ ଭାବରେ ବଣ୍ଟାଯିବ!`
              : `💸 ଖର୍ଚ୍ଚ ସୂଚନା: ଏପର୍ଯ୍ୟନ୍ତ କୌଣସି ବିଲ୍ ଯୋଡ଼ା ହୋଇନାହିଁ।`;
        } else if (isHindi) {
          answer =
            ctx?.expensesSummary && ctx.expensesSummary !== 'No expenses logged yet.'
              ? `💸 ग्रुप खर्च और बिल विवरण:\n${ctx.expensesSummary}\n\nट्रिप के सभी खर्च सभी दोस्तों में 100% बराबर बांटे जाएंगे!`
              : `💸 खर्च स्थिति: अभी तक कोई बिल दर्ज नहीं किया गया है।`;
        } else {
          answer =
            ctx?.expensesSummary && ctx.expensesSummary !== 'No expenses logged yet.'
              ? `💸 Financial Summary & Expenses:\n${ctx.expensesSummary}\n\nNote: All friends share every single bill 100% equally in the end!`
              : `💸 Expense Ledger Status: No bills have been logged yet!`;
        }
      } else {
        if (isOdia) {
          answer = `🤖 ${destination} ଟ୍ରିପ୍ ସହାୟକ:
ଆମ ଟ୍ରିପ୍ ପାଇଁ ସବୁ ତଥ୍ୟ ପୋର୍ଟାଲରେ ଉପଲବ୍ଧ ଅଛି:
• ଟ୍ରେନ୍ ଓ ହୋଟେଲ: ଉପରେ 'Commute & Stay' ଟ୍ୟାବ୍ ଦେଖନ୍ତୁ (PNR, କୋଚ୍ S4/S6, ବର୍ଥ ସବୁ ଲଗ୍ ହୋଇଛି)।
• ହିସାବ କିତାବ: 'Expenses' ଟ୍ୟାବ୍‌ରେ ସମସ୍ତ ବିଲ୍ 100% ସମାନ ଭାଗ ହୋଇଛି।
• ଦର୍ଶନୀୟ ସ୍ଥାନ: ଦେଓମାଳି ପର୍ବତ ସୂର୍ଯ୍ୟୋଦୟ, ଡୁଡୁମା ଜଳପ୍ରପାତ ଓ ଗୁପ୍ତେଶ୍ୱର ମନ୍ଦିର!`;
        } else if (isHindi) {
          answer = `🤖 ${destination} ट्रिप गाइड:
हमारे ट्रिप की पूरी जानकारी पोर्टल में उपलब्ध है:
• ट्रेन और होटल: 'Commute & Stay' टैब में टिकट (PNR, कोच S4/S6, बर्थ) और रूम चेक करें।
• खर्च और बिल: 'Expenses' टैब में सभी बिल 100% बराबर बांटे गए हैं।
• घूमने की जगहें: देवमाली पीक, डुडुमा वॉटरफॉल और गुप्तेश्वर गुफा!`;
        } else {
          answer = `🤖 Trip Concierge for ${destination}:
All trip information is logged in the portal:
• Commute & Stay: Real train tickets (PNRs, coach S4/S6, berths) & hotel stays.
• Expenses: Group bill tracking with 100% equal sharing.
• Highlights: Deomali Peak sunrise, Duduma Falls, Gupteswar Cave, and authentic local cuisine!`;
        }
      }

      return NextResponse.json({ success: true, answer, text: answer });

      return NextResponse.json({ success: true, answer, text: answer });
    }

    return NextResponse.json({ error: 'INVALID_ACTION', message: `Unknown action: ${action}` }, { status: 400 });
  } catch (error: any) {
    console.error('Error in /api/gemini route:', error);
    return NextResponse.json(
      {
        error: 'GEMINI_ERROR',
        message: error.message || 'Internal error while processing Gemini AI request.',
      },
      { status: 500 }
    );
  }
}
