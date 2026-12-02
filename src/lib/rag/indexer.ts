import { Trip } from '@/types';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { buildTripRagDocuments, chunkDocumentWithContext } from './chunker';
import { embedTextsBatch } from './embeddings';
import { RagChunk } from './types';

export interface IndexSyncResult {
  totalChunks: number;
  embeddedAndUpserted: number;
  skippedUnchanged: number;
  deletedStale: number;
  tableReady: boolean;
}

/**
 * Incrementally indexes a Trip into Supabase `trip_documents`:
 * - Uses SHA-256 content hashes so unchanged bills/tickets/itinerary items are NOT re-embedded.
 * - Deletes stale chunks whose source items were removed.
 * - Gracefully no-ops if `trip_documents` hasn't been migrated yet.
 */
export async function syncTripToRagIndex(
  trip: Trip,
  apiKey: string
): Promise<IndexSyncResult> {
  const docs = buildTripRagDocuments(trip);
  const allChunks: RagChunk[] = docs.flatMap(chunkDocumentWithContext);

  if (!supabase || !isSupabaseConfigured()) {
    return {
      totalChunks: allChunks.length,
      embeddedAndUpserted: 0,
      skippedUnchanged: 0,
      deletedStale: 0,
      tableReady: false,
    };
  }

  try {
    // 1. Fetch existing chunk IDs, hashes, and whether embedding is present
    const { data: existingRows, error: fetchErr } = await supabase
      .from('trip_documents')
      .select('id, content_hash, embedding')
      .eq('trip_id', trip.id);

    if (fetchErr) {
      // Table probably not migrated yet (42P01)
      return {
        totalChunks: allChunks.length,
        embeddedAndUpserted: 0,
        skippedUnchanged: 0,
        deletedStale: 0,
        tableReady: false,
      };
    }

    const existingMap = new Map<string, { hash: string; hasEmbedding: boolean }>();
    (existingRows || []).forEach((r: any) => {
      existingMap.set(r.id, {
        hash: r.content_hash,
        hasEmbedding: r.embedding !== null && r.embedding !== undefined,
      });
    });

    // 2. Determine which chunks are new, modified, or missing an embedding
    const chunksToUpsert = allChunks.filter((c) => {
      const existing = existingMap.get(c.id);
      return !existing || existing.hash !== c.contentHash || !existing.hasEmbedding;
    });
    const activeIds = new Set(allChunks.map((c) => c.id));
    const staleIds = Array.from(existingMap.keys()).filter((id) => !activeIds.has(id));

    // 3. Delete stale chunks
    if (staleIds.length > 0) {
      await supabase.from('trip_documents').delete().in('id', staleIds);
    }

    // 4. Batch embed & upsert only changed/new chunks
    if (chunksToUpsert.length > 0) {
      const embeddings = await embedTextsBatch(
        chunksToUpsert.map((c) => c.content),
        apiKey
      );

      const payload = chunksToUpsert.map((c, idx) => ({
        id: c.id,
        trip_id: c.tripId,
        source_type: c.sourceType,
        source_id: c.sourceId,
        chunk_index: c.chunkIndex,
        title: c.title,
        content: c.content,
        content_hash: c.contentHash,
        metadata: c.metadata,
        is_private: c.isPrivate,
        owner_member_id: c.ownerMemberId || null,
        embedding: embeddings[idx] ? `[${embeddings[idx]!.join(',')}]` : null,
        updated_at: new Date().toISOString(),
      }));

      await supabase.from('trip_documents').upsert(payload, { onConflict: 'id' });
    }

    return {
      totalChunks: allChunks.length,
      embeddedAndUpserted: chunksToUpsert.length,
      skippedUnchanged: allChunks.length - chunksToUpsert.length,
      deletedStale: staleIds.length,
      tableReady: true,
    };
  } catch (err) {
    console.warn('RAG index sync skipped:', err);
    return {
      totalChunks: allChunks.length,
      embeddedAndUpserted: 0,
      skippedUnchanged: 0,
      deletedStale: 0,
      tableReady: false,
    };
  }
}
