import { Trip } from '@/types';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { buildTripRagDocuments, chunkDocumentWithContext } from './chunker';
import { embedText } from './embeddings';
import { RagChunk, RagRetrievalResult, RetrievedChunk } from './types';

const MULTILINGUAL_SYNONYMS: Record<string, string[]> = {
  train: ['train', 'pnr', 'coach', 'berth', 'seat', 'station', 'express', 'irctc', 'ଟ୍ରେନ', 'rail'],
  time: ['time', 'timing', 'ketebele', 'kab', 'departure', 'arrival', 'schedule', 'କେତେବେଳେ'],
  hotel: ['hotel', 'stay', 'homestay', 'room', 'checkin', 'checkout', 'ରହିବା', 'कमरा'],
  cab: ['cab', 'driver', 'car', 'vehicle', 'pickup', 'taxi', 'auto', 'ଗାଡ଼ି'],
  money: ['money', 'spend', 'expense', 'bill', 'cost', 'total', 'kete', 'kitna', 'ଟଙ୍କା', 'खर्च', 'paid'],
  food: ['food', 'eat', 'lunch', 'dinner', 'breakfast', 'chai', 'snack', 'ଖାଇବା', 'खाना'],
};

/**
 * Step 1 (Modern RAG Query Transformation):
 * Rewrites multilingual (Odia / Hindi / Hinglish / English) queries into clean
 * search keywords + English semantic query for high-recall retrieval.
 */
export async function transformQueryForRetrieval(
  rawQuery: string,
  apiKey?: string
): Promise<{ rewrittenQuery: string; keywords: string[] }> {
  const qLower = rawQuery.toLowerCase();
  const expandedTerms = new Set<string>();

  // Fast deterministic multilingual expansion
  for (const terms of Object.values(MULTILINGUAL_SYNONYMS)) {
    if (terms.some((t) => qLower.includes(t))) {
      terms.slice(0, 5).forEach((t) => expandedTerms.add(t));
    }
  }

  // Extract alphanumeric identifiers (PNRs, train numbers, dates, names)
  const tokens = rawQuery
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  tokens.forEach((t) => expandedTerms.add(t));

  // Optional LLM query rewrite if non-ASCII or short ambiguous query
  const hasNonAscii = /[^\x00-\x7F]/.test(rawQuery);
  if (apiKey && (hasNonAscii || tokens.length <= 4)) {
    try {
      const res = await fetch(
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
                    text: `Rewrite this travel/expense question into a concise English search query (max 15 words) preserving all names, numbers, PNRs, and dates. Return ONLY the rewritten query.\nQuestion: "${rawQuery}"`,
                  },
                ],
              },
            ],
            generationConfig: { temperature: 0.0, maxOutputTokens: 60 },
          }),
          signal: AbortSignal.timeout(4500),
        }
      );
      if (res.ok) {
        const data = await res.json();
        const rewritten = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (rewritten) {
          return {
            rewrittenQuery: rewritten,
            keywords: Array.from(expandedTerms),
          };
        }
      }
    } catch {
      // Fall back to deterministic expansion
    }
  }

  const rewrittenQuery =
    expandedTerms.size > 0
      ? `${rawQuery} ${Array.from(expandedTerms).slice(0, 8).join(' ')}`.trim()
      : rawQuery;

  return {
    rewrittenQuery,
    keywords: Array.from(expandedTerms),
  };
}

/**
 * In-memory Hybrid RRF fallback when `trip_documents` hasn't been migrated in Supabase yet.
 */
function runInMemoryHybridRrf(
  chunks: RagChunk[],
  queryText: string,
  keywords: string[],
  viewerMemberId?: string | null,
  topK: number = 12
): RetrievedChunk[] {
  const accessible = chunks.filter(
    (c) => !c.isPrivate || (viewerMemberId && c.ownerMemberId === viewerMemberId)
  );

  const queryTerms = Array.from(
    new Set([
      ...queryText.toLowerCase().split(/\s+/).filter((w) => w.length >= 2),
      ...keywords.map((k) => k.toLowerCase()),
    ])
  );

  const scored = accessible.map((c) => {
    const hay = `${c.title} ${c.content}`.toLowerCase();
    let keywordHits = 0;
    let exactIdBoost = 0;

    for (const term of queryTerms) {
      if (hay.includes(term)) {
        keywordHits += 1;
        // Boost exact numeric codes (PNRs, train numbers, amounts)
        if (/^\d{4,}$/.test(term)) {
          exactIdBoost += 2.5;
        }
      }
    }

    const keywordScore = queryTerms.length > 0 ? keywordHits / queryTerms.length : 0;
    const vectorScore = keywordScore * 0.85; // Semantic proxy when no DB vector index

    return {
      chunk: c,
      keywordScore: keywordScore + exactIdBoost,
      vectorScore,
    };
  });

  // Rank separately for RRF fusion
  const byKeyword = [...scored].sort((a, b) => b.keywordScore - a.keywordScore);
  const bySource = [...scored].sort((a, b) => b.vectorScore - a.vectorScore);

  const kRankMap = new Map<string, number>();
  byKeyword.forEach((item, idx) => kRankMap.set(item.chunk.id, idx + 1));

  const vRankMap = new Map<string, number>();
  bySource.forEach((item, idx) => vRankMap.set(item.chunk.id, idx + 1));

  const RRF_K = 60;
  return scored
    .map((item) => {
      const rK = kRankMap.get(item.chunk.id) || 999;
      const rV = vRankMap.get(item.chunk.id) || 999;
      const rrfScore = 1 / (RRF_K + rK) + 1 / (RRF_K + rV);
      return {
        id: item.chunk.id,
        sourceType: item.chunk.sourceType,
        sourceId: item.chunk.sourceId,
        chunkIndex: item.chunk.chunkIndex,
        title: item.chunk.title,
        content: item.chunk.content,
        metadata: item.chunk.metadata,
        vectorScore: item.vectorScore,
        keywordScore: item.keywordScore,
        rrfScore,
      };
    })
    .sort((a, b) => b.rrfScore - a.rrfScore)
    .slice(0, topK);
}

/**
 * Step 3 (Modern RAG Reranking):
 * Reranks Hybrid RRF candidates by combining RRF score + exact entity/source-type affinity.
 */
export function rerankChunks(
  candidates: RetrievedChunk[],
  rawQuery: string,
  keywords: string[],
  finalTopK: number = 6
): RetrievedChunk[] {
  const qLower = rawQuery.toLowerCase();
  const normalizedTerms = Array.from(
    new Set([...keywords.map((k) => k.toLowerCase()), ...qLower.split(/\s+/).filter((w) => w.length > 2)])
  );

  const scored = candidates.map((c) => {
    const hay = `${c.title} ${c.content}`.toLowerCase();
    let entityMatches = 0;
    for (const term of normalizedTerms) {
      if (hay.includes(term)) entityMatches += 1;
    }

    // Source-type intent boost
    let intentBoost = 0;
    if (/train|pnr|coach|berth|seat|flight|ticket|bus/.test(qLower) && c.sourceType === 'ticket_pdf') {
      intentBoost += 0.015;
    }
    if (/hotel|room|stay|homestay|check-?in|check-?out/.test(qLower) && c.sourceType === 'hotel_voucher') {
      intentBoost += 0.015;
    }
    if (/cab|driver|pickup|car|vehicle/.test(qLower) && c.sourceType === 'cab') {
      intentBoost += 0.015;
    }
    if (/day|itinerary|schedule|plan|visit|spot/.test(qLower) && c.sourceType === 'itinerary') {
      intentBoost += 0.012;
    }
    if (/bill|spend|cost|money|paid|rupee|inr|expense/.test(qLower) && c.sourceType === 'expense') {
      intentBoost += 0.012;
    }

    const rerankScore = c.rrfScore + entityMatches * 0.008 + intentBoost;
    return { ...c, rerankScore };
  });

  return scored.sort((a, b) => (b.rerankScore || 0) - (a.rerankScore || 0)).slice(0, finalTopK);
}

/**
 * Full Modern RAG Retrieval Pipeline:
 * 1. Query Transformation (multilingual -> search query + entity keywords)
 * 2. Dense Embedding of query (`text-embedding-004`)
 * 3. Hybrid Search (pgvector + tsvector RRF in Supabase, or in-memory RRF fallback)
 * 4. Strict privacy pre-filtering (trip_id + viewer_member_id)
 * 5. Reranking to top-K high-signal chunks
 */
export async function retrieveModernRagContext(options: {
  query: string;
  tripId?: string;
  viewerMemberId?: string | null;
  trip?: Trip | null;
  apiKey?: string;
  topK?: number;
}): Promise<RagRetrievalResult> {
  const { query, tripId, viewerMemberId, trip, apiKey, topK = 6 } = options;

  // 1. Transform query
  const { rewrittenQuery, keywords } = await transformQueryForRetrieval(query, apiKey);

  // 2. Embed rewritten query
  const queryEmbedding = apiKey
    ? await embedText(rewrittenQuery, apiKey, 'RETRIEVAL_QUERY')
    : null;

  // 3. Try Supabase Hybrid RRF RPC if configured & tripId provided
  if (supabase && isSupabaseConfigured() && tripId && queryEmbedding) {
    try {
      const { data, error } = await supabase.rpc('match_trip_documents_hybrid', {
        query_text: rewrittenQuery,
        query_embedding: `[${queryEmbedding.join(',')}]`,
        match_trip_id: tripId,
        viewer_member_id: viewerMemberId || null,
        match_count: 15,
        rrf_k: 60,
      });

      if (!error && Array.isArray(data) && data.length > 0) {
        const candidates: RetrievedChunk[] = data.map((row: any) => ({
          id: row.id,
          sourceType: row.source_type,
          sourceId: row.source_id,
          chunkIndex: row.chunk_index,
          title: row.title || '',
          content: row.content,
          metadata: row.metadata || {},
          vectorScore: Number(row.vector_score || 0),
          keywordScore: Number(row.keyword_score || 0),
          rrfScore: Number(row.rrf_score || 0),
        }));

        const reranked = rerankChunks(candidates, query, keywords, topK);
        return {
          rewrittenQuery,
          keywords,
          chunks: reranked,
          usedSupabaseHybrid: true,
          totalCandidates: candidates.length,
        };
      }
    } catch {
      // Fall back to in-memory Hybrid RRF if RPC not created yet
    }
  }

  // 4. In-memory Hybrid RRF fallback over trip data
  if (trip) {
    const docs = buildTripRagDocuments(trip);
    const allChunks = docs.flatMap(chunkDocumentWithContext);
    const candidates = runInMemoryHybridRrf(
      allChunks,
      rewrittenQuery,
      keywords,
      viewerMemberId,
      15
    );
    const reranked = rerankChunks(candidates, query, keywords, topK);
    return {
      rewrittenQuery,
      keywords,
      chunks: reranked,
      usedSupabaseHybrid: false,
      totalCandidates: candidates.length,
    };
  }

  return {
    rewrittenQuery,
    keywords,
    chunks: [],
    usedSupabaseHybrid: false,
    totalCandidates: 0,
  };
}
