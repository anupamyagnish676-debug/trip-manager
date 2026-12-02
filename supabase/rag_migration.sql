-- ==============================================================================
-- MODERN RAG PIPELINE MIGRATION (pgvector + PostgreSQL Full-Text + Hybrid RRF)
-- Run this once in your Supabase Dashboard -> SQL Editor
-- ==============================================================================

-- 1. Enable pgvector extension for dense vector similarity search
create extension if not exists vector;

-- 2. Create trip_documents table for chunked & contextually enriched embeddings
create table if not exists public.trip_documents (
    id text primary key,
    trip_id text not null references public.trips(id) on delete cascade,
    source_type text not null,          -- 'expense' | 'ticket_pdf' | 'hotel_voucher' | 'itinerary' | 'cab' | 'faq'
    source_id text not null,            -- ID of the underlying bill, ticket, hotel, etc.
    chunk_index integer not null default 0,
    title text,
    content text not null,              -- Contextually enriched chunk text
    content_hash text not null,         -- SHA-256 hash for incremental indexing (avoids redundant embedding)
    metadata jsonb not null default '{}'::jsonb,
    is_private boolean not null default false,
    owner_member_id text,               -- Set when is_private = true (strict personal expense privacy)
    embedding vector(768),              -- Gemini text-embedding-004 (768 dimensions)
    fts tsvector generated always as (to_tsvector('english', coalesce(title, '') || ' ' || content)) stored,
    created_at timestamptz default timezone('utc'::text, now()) not null,
    updated_at timestamptz default timezone('utc'::text, now()) not null
);

-- 3. Indexes for fast filtering, HNSW dense vector search, and GIN sparse keyword search
create index if not exists idx_trip_documents_trip_id on public.trip_documents (trip_id);
create index if not exists idx_trip_documents_source on public.trip_documents (trip_id, source_type, source_id);
create index if not exists idx_trip_documents_fts on public.trip_documents using gin (fts);
create index if not exists idx_trip_documents_embedding on public.trip_documents using hnsw (embedding vector_cosine_ops);

-- 4. Row-Level Security & Policies
alter table public.trip_documents enable row level security;

drop policy if exists "Allow public all on trip_documents" on public.trip_documents;
create policy "Allow public all on trip_documents" on public.trip_documents for all using (true) with check (true);

grant all on public.trip_documents to anon, authenticated;

-- 5. Hybrid Search RPC with Reciprocal Rank Fusion (RRF) + Privacy Pre-filtering
create or replace function public.match_trip_documents_hybrid(
    query_text text,
    query_embedding vector(768),
    match_trip_id text,
    viewer_member_id text default null,
    match_count integer default 12,
    rrf_k integer default 60
)
returns table (
    id text,
    trip_id text,
    source_type text,
    source_id text,
    chunk_index integer,
    title text,
    content text,
    metadata jsonb,
    is_private boolean,
    owner_member_id text,
    vector_score double precision,
    keyword_score double precision,
    rrf_score double precision
)
language sql
stable
as $$
with
  -- Privacy & multi-tenant pre-filter
  accessible_docs as (
    select d.*
    from public.trip_documents d
    where d.trip_id = match_trip_id
      and (
        d.is_private = false
        or (viewer_member_id is not null and d.owner_member_id = viewer_member_id)
      )
  ),
  -- Dense semantic vector search
  vector_raw as (
    select
      a.id,
      (1 - (a.embedding <=> query_embedding))::double precision as v_score
    from accessible_docs a
    where a.embedding is not null
    order by a.embedding <=> query_embedding asc
    limit greatest(match_count * 2, 20)
  ),
  vector_ranked as (
    select
      id,
      v_score,
      row_number() over (order by v_score desc) as v_rank
    from vector_raw
  ),
  -- Sparse full-text keyword search (catches exact PNRs, train numbers, names, amounts)
  keyword_raw as (
    select
      a.id,
      ts_rank_cd(a.fts, websearch_to_tsquery('english', query_text))::double precision as k_score
    from accessible_docs a
    where a.fts @@ websearch_to_tsquery('english', query_text)
    order by k_score desc
    limit greatest(match_count * 2, 20)
  ),
  keyword_ranked as (
    select
      id,
      k_score,
      row_number() over (order by k_score desc) as k_rank
    from keyword_raw
  ),
  -- Reciprocal Rank Fusion (RRF)
  fused as (
    select
      coalesce(v.id, k.id) as doc_id,
      coalesce(v.v_score, 0.0) as vector_score,
      coalesce(k.k_score, 0.0) as keyword_score,
      (
        coalesce(1.0 / (rrf_k + v.v_rank), 0.0) +
        coalesce(1.0 / (rrf_k + k.k_rank), 0.0)
      )::double precision as rrf_score
    from vector_ranked v
    full outer join keyword_ranked k on v.id = k.id
  )
select
  a.id,
  a.trip_id,
  a.source_type,
  a.source_id,
  a.chunk_index,
  a.title,
  a.content,
  a.metadata,
  a.is_private,
  a.owner_member_id,
  f.vector_score,
  f.keyword_score,
  f.rrf_score
from fused f
join accessible_docs a on a.id = f.doc_id
order by f.rrf_score desc
limit match_count;
$$;
