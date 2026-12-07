let cachedFlashModels: string[] | null = null;

/**
 * Discovers active Gemini Flash models on the given API key,
 * excluding TTS, audio, speech, embedding, and imagen models.
 */
export async function getActiveFlashModels(apiKey: string): Promise<string[]> {
  if (cachedFlashModels && cachedFlashModels.length > 0) return cachedFlashModels;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`,
      { headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(5000) }
    );
    if (res.ok) {
      const data = await res.json();
      const models: string[] = (data?.models || [])
        .filter((m: any) => m.supportedGenerationMethods?.includes('generateContent'))
        .map((m: any) => (m.name || '').replace(/^models\//, ''))
        .filter((n: string) => {
          const l = n.toLowerCase();
          return (
            l.includes('flash') &&
            !l.includes('tts') &&
            !l.includes('audio') &&
            !l.includes('speech') &&
            !l.includes('embed') &&
            !l.includes('imagen') &&
            !l.includes('lite')
          );
        });

      if (models.length > 0) {
        models.sort((a, b) => {
          const score = (n: string) => {
            const l = n.toLowerCase();
            if (l.includes('3.8-flash')) return 140;
            if (l.includes('3.0-flash') || l.includes('3-flash')) return 130;
            if (l.includes('2.5-flash')) return 120;
            if (l.includes('2.0-flash')) return 100;
            return 80;
          };
          return score(b) - score(a);
        });
        cachedFlashModels = models;
        return models;
      }
    }
  } catch {
    // Fall back below
  }

  return ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash'];
}

/**
 * Calls Gemini multimodal (`generateContent`) trying active discovered Flash models in order.
 */
export async function callGeminiMultimodal(options: {
  apiKey: string;
  parts: any[];
  temperature?: number;
  maxOutputTokens?: number;
  responseMimeType?: string;
  timeoutMs?: number;
}): Promise<string> {
  const {
    apiKey,
    parts,
    temperature = 0.0,
    maxOutputTokens = 2048,
    responseMimeType,
    timeoutMs = 15000,
  } = options;

  const models = await getActiveFlashModels(apiKey);
  let lastErr = '';

  for (const model of models.slice(0, 4)) {
    try {
      const generationConfig: Record<string, any> = {
        temperature,
        maxOutputTokens,
      };
      if (responseMimeType) {
        generationConfig.responseMimeType = responseMimeType;
      }

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts }],
            generationConfig,
          }),
          signal: AbortSignal.timeout(timeoutMs),
        }
      );

      if (res.ok) {
        const data = await res.json();
        const text =
          data?.candidates?.[0]?.content?.parts
            ?.map((p: any) => p.text || '')
            .join('\n')
            .trim() || '';
        if (text) return text;
      } else {
        lastErr = await res.text();
      }
    } catch (e: any) {
      lastErr = e?.message || 'Request failed';
    }
  }

  throw new Error(lastErr || 'All Gemini multimodal models failed.');
}
