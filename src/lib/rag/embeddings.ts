let cachedEmbeddingModel: string | null = null;

/**
 * Dynamically discovers the best available Gemini embedding model on the API key
 * (e.g., gemini-embedding-001, text-embedding-004, embedding-001).
 */
async function discoverEmbeddingModel(apiKey: string): Promise<string> {
  if (cachedEmbeddingModel) return cachedEmbeddingModel;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`,
      { headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(5000) }
    );
    if (res.ok) {
      const data = await res.json();
      const models: string[] = (data?.models || [])
        .filter((m: any) => m.supportedGenerationMethods?.includes('embedContent'))
        .map((m: any) => (m.name || '').replace(/^models\//, ''))
        .filter(Boolean);

      if (models.length > 0) {
        models.sort((a, b) => {
          const score = (n: string) => {
            const l = n.toLowerCase();
            if (l.includes('gemini-embedding-001')) return 100;
            if (l.includes('text-embedding-004')) return 90;
            if (l.includes('gemini-embedding')) return 80;
            if (l.includes('embedding-001')) return 70;
            return 50;
          };
          return score(b) - score(a);
        });
        cachedEmbeddingModel = models[0];
        return cachedEmbeddingModel;
      }
    }
  } catch {
    // Fallback below
  }

  return 'gemini-embedding-001';
}

/**
 * Generates a single 768-dimension dense embedding using the discovered Gemini embedding model.
 */
export async function embedText(
  text: string,
  apiKey: string,
  taskType: 'RETRIEVAL_QUERY' | 'RETRIEVAL_DOCUMENT' = 'RETRIEVAL_QUERY'
): Promise<number[] | null> {
  if (!apiKey || !text.trim()) return null;

  const primaryModel = await discoverEmbeddingModel(apiKey);
  const candidates = Array.from(
    new Set([primaryModel, 'gemini-embedding-001', 'text-embedding-004'])
  );

  for (const model of candidates) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:embedContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: `models/${model}`,
            content: { parts: [{ text: text.slice(0, 8000) }] },
            taskType,
            outputDimensionality: 768,
          }),
          signal: AbortSignal.timeout(8000),
        }
      );
      if (res.ok) {
        const data = await res.json();
        const values = data?.embedding?.values;
        if (Array.isArray(values) && values.length > 0) {
          cachedEmbeddingModel = model;
          return values.slice(0, 768);
        }
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

/**
 * Generates 768-dimension dense embeddings in batches (up to 40 per request) for fast indexing.
 */
export async function embedTextsBatch(
  texts: string[],
  apiKey: string
): Promise<(number[] | null)[]> {
  if (!apiKey || texts.length === 0) return texts.map(() => null);

  const primaryModel = await discoverEmbeddingModel(apiKey);
  const candidates = Array.from(
    new Set([primaryModel, 'gemini-embedding-001', 'text-embedding-004'])
  );

  const results: (number[] | null)[] = new Array(texts.length).fill(null);
  const BATCH_SIZE = 40;

  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const slice = texts.slice(i, i + BATCH_SIZE);

    for (const model of candidates) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:batchEmbedContents?key=${apiKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              requests: slice.map((t) => ({
                model: `models/${model}`,
                content: { parts: [{ text: t.slice(0, 8000) }] },
                taskType: 'RETRIEVAL_DOCUMENT',
                outputDimensionality: 768,
              })),
            }),
            signal: AbortSignal.timeout(12000),
          }
        );
        if (res.ok) {
          const data = await res.json();
          const embeddings = data?.embeddings || [];
          let gotAny = false;
          embeddings.forEach((emb: any, idx: number) => {
            if (Array.isArray(emb?.values) && emb.values.length > 0) {
              results[i + idx] = emb.values.slice(0, 768);
              gotAny = true;
            }
          });
          if (gotAny) {
            cachedEmbeddingModel = model;
            break;
          }
        }
      } catch {
        // Try next candidate
      }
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
