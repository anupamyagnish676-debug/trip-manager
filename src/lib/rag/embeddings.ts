const GEMINI_EMBEDDING_URL =
  'https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent';
const GEMINI_BATCH_EMBEDDING_URL =
  'https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:batchEmbedContents';

/**
 * Generates a single 768-dimension dense embedding using Gemini text-embedding-004.
 */
export async function embedText(
  text: string,
  apiKey: string,
  taskType: 'RETRIEVAL_QUERY' | 'RETRIEVAL_DOCUMENT' = 'RETRIEVAL_QUERY'
): Promise<number[] | null> {
  if (!apiKey || !text.trim()) return null;
  try {
    const res = await fetch(`${GEMINI_EMBEDDING_URL}?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'models/text-embedding-004',
        content: { parts: [{ text: text.slice(0, 8000) }] },
        taskType,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.embedding?.values || null;
  } catch {
    return null;
  }
}

/**
 * Generates 768-dimension dense embeddings in batches (up to 50 per request) for fast indexing.
 */
export async function embedTextsBatch(
  texts: string[],
  apiKey: string
): Promise<(number[] | null)[]> {
  if (!apiKey || texts.length === 0) return texts.map(() => null);

  const results: (number[] | null)[] = new Array(texts.length).fill(null);
  const BATCH_SIZE = 40;

  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const slice = texts.slice(i, i + BATCH_SIZE);
    try {
      const res = await fetch(`${GEMINI_BATCH_EMBEDDING_URL}?key=${apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requests: slice.map((t) => ({
            model: 'models/text-embedding-004',
            content: { parts: [{ text: t.slice(0, 8000) }] },
            taskType: 'RETRIEVAL_DOCUMENT',
          })),
        }),
        signal: AbortSignal.timeout(12000),
      });
      if (res.ok) {
        const data = await res.json();
        const embeddings = data?.embeddings || [];
        embeddings.forEach((emb: any, idx: number) => {
          if (emb?.values) {
            results[i + idx] = emb.values;
          }
        });
      }
    } catch {
      // Leave null on batch failure; keyword search still works
    }
  }

  return results;
}

/**
 * Cosine similarity between two vectors (used for in-memory fallback scoring).
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a || !b || a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}
