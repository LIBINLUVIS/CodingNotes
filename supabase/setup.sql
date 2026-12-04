-- =====================================================================
--  My learning notes: Supabase setup
--  Paste this whole file into Supabase -> SQL Editor -> New query -> Run.
--  BEFORE running: replace  you@example.com  below with YOUR login email.
--  Safe to re-run.
-- =====================================================================

-- 1) Who is the owner? (the only person allowed to upload / delete)
create or replace function public.is_notes_owner()
returns boolean
language sql
stable
as $$
  select coalesce(auth.jwt() ->> 'email', '') = 'libinluvis10@gmail.com'   -- <== CHANGE ME
$$;

-- 2) Notes table (title, description, and where the PDF lives in storage)
create table if not exists public.notes (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(title) between 1 and 120),
  description text check (char_length(description) <= 1000),
  file_path   text not null unique,
  file_size   bigint,
  created_at  timestamptz not null default now()
);

alter table public.notes enable row level security;

grant select on public.notes to anon, authenticated;
grant insert, delete on public.notes to authenticated;

drop policy if exists "Anyone can read notes"  on public.notes;
drop policy if exists "Owner can add notes"    on public.notes;
drop policy if exists "Owner can delete notes" on public.notes;

create policy "Anyone can read notes"
  on public.notes for select
  to anon, authenticated
  using (true);

create policy "Owner can add notes"
  on public.notes for insert
  to authenticated
  with check (public.is_notes_owner());

create policy "Owner can delete notes"
  on public.notes for delete
  to authenticated
  using (public.is_notes_owner());

-- 3) Storage bucket: public read, PDFs only, 50 MB max per file
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('notes', 'notes', true, 52428800, array['application/pdf'])
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- 4) Storage policies: only the owner can upload / delete files.
--    (Public URLs are readable by anyone because the bucket is public.
--     The SELECT policy below is needed by the API for the owner to delete files.)
drop policy if exists "Owner can upload note files" on storage.objects;
drop policy if exists "Owner can read note files"   on storage.objects;
drop policy if exists "Owner can delete note files" on storage.objects;

create policy "Owner can upload note files"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'notes' and public.is_notes_owner());

create policy "Owner can read note files"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'notes' and public.is_notes_owner());

create policy "Owner can delete note files"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'notes' and public.is_notes_owner());
