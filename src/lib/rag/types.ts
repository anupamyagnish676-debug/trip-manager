export type RagSourceType =
  | 'expense'
  | 'ticket_pdf'
  | 'hotel_voucher'
  | 'itinerary'
  | 'cab'
  | 'faq'
  | 'trip_overview';

export interface RagDocumentInput {
  tripId: string;
  tripName: string;
  destination: string;
  sourceType: RagSourceType;
  sourceId: string;
  title: string;
  rawText: string;
  metadata?: Record<string, any>;
  isPrivate?: boolean;
  ownerMemberId?: string;
}

export interface RagChunk {
  id: string;
  tripId: string;
  sourceType: RagSourceType;
  sourceId: string;
  chunkIndex: number;
  title: string;
  content: string; // Contextually enriched chunk text
  contentHash: string;
  metadata: Record<string, any>;
  isPrivate: boolean;
  ownerMemberId?: string;
}

export interface RetrievedChunk {
  id: string;
  sourceType: RagSourceType;
  sourceId: string;
  chunkIndex: number;
  title: string;
  content: string;
  metadata: Record<string, any>;
  vectorScore: number;
  keywordScore: number;
  rrfScore: number;
  rerankScore?: number;
}

export interface RagRetrievalResult {
  rewrittenQuery: string;
  keywords: string[];
  chunks: RetrievedChunk[];
  usedSupabaseHybrid: boolean;
  totalCandidates: number;
}
