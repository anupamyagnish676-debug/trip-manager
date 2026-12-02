import { supabase, isSupabaseConfigured } from './supabase';

const BUCKET_NAME = 'trip-files';

function dataUrlToBlob(dataUrl: string): { blob: Blob; mimeType: string } {
  const [header, base64Data] = dataUrl.split(',');
  const mimeMatch = header?.match(/data:([^;]+);/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'application/pdf';
  const binary = atob(base64Data || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { blob: new Blob([bytes], { type: mimeType }), mimeType };
}

/**
 * Uploads a ticket PDF or hotel voucher (Data URL or File) to Supabase Storage (`trip-files` bucket).
 * Returns the permanent public HTTPS URL, or null if storage is unavailable/not migrated yet.
 */
export async function uploadTripDocumentToCloud(options: {
  tripId: string;
  docId: string;
  dataUrlOrFile: string | File;
  fileName?: string;
}): Promise<string | null> {
  if (!supabase || !isSupabaseConfigured()) return null;

  const { tripId, docId, dataUrlOrFile, fileName } = options;

  // Already a cloud URL
  if (typeof dataUrlOrFile === 'string' && /^https?:\/\//i.test(dataUrlOrFile)) {
    return dataUrlOrFile;
  }

  try {
    let blob: Blob;
    let contentType = 'application/pdf';

    if (typeof dataUrlOrFile === 'string') {
      if (!dataUrlOrFile.startsWith('data:')) return null;
      const converted = dataUrlToBlob(dataUrlOrFile);
      blob = converted.blob;
      contentType = converted.mimeType;
    } else {
      blob = dataUrlOrFile;
      contentType = dataUrlOrFile.type || 'application/pdf';
    }

    const safeName = (fileName || `${docId}.pdf`).replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `${tripId}/${docId}_${safeName}`;

    const { error: uploadError } = await supabase.storage
      .from(BUCKET_NAME)
      .upload(storagePath, blob, {
        contentType,
        upsert: true,
      });

    if (uploadError) {
      console.warn('Supabase Storage upload failed (using local fallback):', uploadError.message);
      return null;
    }

    const { data: publicData } = supabase.storage
      .from(BUCKET_NAME)
      .getPublicUrl(storagePath);

    return publicData?.publicUrl || null;
  } catch (err) {
    console.warn('Cloud document upload error:', err);
    return null;
  }
}

/**
 * Downloads a file cleanly from either a Data URL or a public Supabase HTTPS URL.
 */
export async function triggerDocumentDownload(url: string, fileName: string): Promise<void> {
  if (/^https?:\/\//i.test(url)) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
        return;
      }
    } catch {
      // Fallback to opening in new tab
    }
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }

  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.target = '_blank';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

/**
 * Extracts readable text from an uploaded PDF or voucher image via `/api/rag/extract-pdf`
 * so Modern RAG can index full ticket/voucher contents.
 */
export async function extractDocumentTextForRag(
  dataUrlOrUrl: string,
  fileName?: string
): Promise<string | undefined> {
  if (!dataUrlOrUrl) return undefined;
  try {
    const res = await fetch('/api/rag/extract-pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataUrlOrUrl, fileName }),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return undefined;
    const data = await res.json();
    return data?.text ? String(data.text) : undefined;
  } catch {
    return undefined;
  }
}
