-- ==============================================================================
-- SUPABASE STORAGE BUCKET FOR TRIP TICKETS & HOTEL VOUCHERS
-- Run this once in your Supabase Dashboard -> SQL Editor
-- ==============================================================================

-- 1. Create public bucket 'trip-files'
insert into storage.buckets (id, name, public)
values ('trip-files', 'trip-files', true)
on conflict (id) do update set public = true;

-- 2. Allow public read, upload, update, and delete in 'trip-files'
drop policy if exists "Public read trip-files" on storage.objects;
create policy "Public read trip-files"
on storage.objects for select
using (bucket_id = 'trip-files');

drop policy if exists "Public insert trip-files" on storage.objects;
create policy "Public insert trip-files"
on storage.objects for insert
with check (bucket_id = 'trip-files');

drop policy if exists "Public update trip-files" on storage.objects;
create policy "Public update trip-files"
on storage.objects for update
using (bucket_id = 'trip-files');

drop policy if exists "Public delete trip-files" on storage.objects;
create policy "Public delete trip-files"
on storage.objects for delete
using (bucket_id = 'trip-files');
