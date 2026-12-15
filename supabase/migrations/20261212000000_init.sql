-- =============================================================================
-- Minutely — initial schema
-- Relational chain (report §2.3.2): user → meeting → transcript → summary → action items
-- =============================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.meeting_status as enum ('queued', 'transcribing', 'summarising', 'ready', 'failed');
create type public.meeting_source as enum ('audio', 'transcript');

-- ---------------------------------------------------------------------------
-- Shared trigger: updated_at
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- meetings: one row per uploaded recording / pasted transcript (also the job queue)
-- ---------------------------------------------------------------------------
create table public.meetings (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title           text not null check (char_length(title) between 1 and 200),
  meeting_date    timestamptz not null default now(),
  source          public.meeting_source not null,
  audio_path      text,                         -- object path in the 'recordings' bucket
  audio_filename  text,
  input_text      text,                         -- pasted transcript (source = 'transcript')
  attendees       text[] not null default '{}', -- canonical names used for name resolution
  status          public.meeting_status not null default 'queued',
  stage_detail    text,                         -- human-readable progress line
  error           text,
  attempts        int not null default 0,
  claimed_at      timestamptz,
  processed_at    timestamptz,
  processing_ms   int,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint meetings_input_present check (
    (source = 'audio' and audio_path is not null) or
    (source = 'transcript' and input_text is not null and char_length(input_text) > 0)
  )
);

create index meetings_user_date_idx on public.meetings (user_id, meeting_date desc);
create index meetings_queue_idx on public.meetings (status, created_at) where status in ('queued', 'transcribing', 'summarising');

create trigger meetings_updated_at before update on public.meetings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- transcripts: output of Whisper (or parsed paste), after attendee-name resolution
-- ---------------------------------------------------------------------------
create table public.transcripts (
  id                uuid primary key default gen_random_uuid(),
  meeting_id        uuid not null unique references public.meetings (id) on delete cascade,
  user_id           uuid not null references auth.users (id) on delete cascade,
  raw_text          text not null,                -- exactly as transcribed / pasted
  text              text not null,                -- after name normalisation
  segments          jsonb not null default '[]',  -- [{start?, end?, speaker?, text}]
  language          text,
  duration_seconds  numeric,
  engine            text not null,                -- e.g. 'whisper:small@cuda' | 'pasted'
  speaker_map       jsonb not null default '{}',  -- {"Speaker 1": "Rayaan Syed", "Ryan": "Rayaan Syed"}
  name_corrections  jsonb not null default '[]',  -- [{from, to, count}]
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index transcripts_fts_idx on public.transcripts using gin (to_tsvector('english', text));

create trigger transcripts_updated_at before update on public.transcripts
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- summaries: structured LLM output
-- ---------------------------------------------------------------------------
create table public.summaries (
  id                 uuid primary key default gen_random_uuid(),
  meeting_id         uuid not null unique references public.meetings (id) on delete cascade,
  user_id            uuid not null references auth.users (id) on delete cascade,
  overview           text not null,
  key_points         jsonb not null default '[]',  -- string[]
  decisions          jsonb not null default '[]',  -- [{text, quote?}]
  topics             jsonb not null default '[]',  -- [{title, summary}]
  model              text not null,
  chunk_count        int not null default 1,
  prompt_tokens      int,
  completion_tokens  int,
  created_at         timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- action_items: first-class output (report §2.1.4, survey Q8 rank #1)
-- ---------------------------------------------------------------------------
create table public.action_items (
  id            uuid primary key default gen_random_uuid(),
  summary_id    uuid not null references public.summaries (id) on delete cascade,
  meeting_id    uuid not null references public.meetings (id) on delete cascade,
  user_id       uuid not null references auth.users (id) on delete cascade,
  description   text not null,
  owner         text,          -- canonical attendee name (or raw name if no attendee list)
  owner_raw     text,          -- name as the model produced it, before resolution
  due           text,          -- due date/phrase as stated in the meeting
  source_quote  text,
  done          boolean not null default false,
  done_at       timestamptz,
  position      int not null default 0,
  created_at    timestamptz not null default now()
);

create index action_items_user_idx on public.action_items (user_id, done, created_at desc);
create index action_items_meeting_idx on public.action_items (meeting_id, position);

create or replace function public.set_done_at()
returns trigger language plpgsql as $$
begin
  if new.done is distinct from old.done then
    new.done_at = case when new.done then now() else null end;
  end if;
  return new;
end $$;

create trigger action_items_done_at before update on public.action_items
  for each row execute function public.set_done_at();

-- ---------------------------------------------------------------------------
-- Row Level Security: every user sees only their own records.
-- The pipeline worker uses the secret (service-role) key and bypasses RLS.
-- ---------------------------------------------------------------------------
alter table public.meetings     enable row level security;
alter table public.transcripts  enable row level security;
alter table public.summaries    enable row level security;
alter table public.action_items enable row level security;

create policy "meetings: owner select" on public.meetings for select to authenticated
  using (user_id = (select auth.uid()));
create policy "meetings: owner insert" on public.meetings for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'queued');
create policy "meetings: owner update" on public.meetings for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "meetings: owner delete" on public.meetings for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "transcripts: owner select" on public.transcripts for select to authenticated
  using (user_id = (select auth.uid()));
create policy "transcripts: owner update" on public.transcripts for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "summaries: owner select" on public.summaries for select to authenticated
  using (user_id = (select auth.uid()));

create policy "action_items: owner select" on public.action_items for select to authenticated
  using (user_id = (select auth.uid()));
create policy "action_items: owner update" on public.action_items for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "action_items: owner delete" on public.action_items for delete to authenticated
  using (user_id = (select auth.uid()));

-- Column-level privileges: clients may only edit user-facing fields.
-- Pipeline state (status, attempts, ...) is written by the worker alone.
revoke insert, update on public.meetings from anon, authenticated;
grant insert (title, meeting_date, source, audio_path, audio_filename, input_text, attendees)
  on public.meetings to authenticated;
grant update (title, meeting_date, attendees) on public.meetings to authenticated;

revoke insert, update on public.transcripts from anon, authenticated;
grant update (speaker_map) on public.transcripts to authenticated;

revoke insert, update, delete on public.summaries from anon, authenticated;

revoke insert, update on public.action_items from anon, authenticated;
grant update (description, owner, due, done) on public.action_items to authenticated;

-- ---------------------------------------------------------------------------
-- Job queue: worker claims the oldest queued meeting (SKIP LOCKED → safe with N workers).
-- Jobs stuck mid-stage for 30 min (crashed worker) are reclaimed.
-- ---------------------------------------------------------------------------
create or replace function public.claim_next_meeting()
returns setof public.meetings
language plpgsql security definer set search_path = public as $$
declare
  m public.meetings;
begin
  select * into m
    from public.meetings
   where status = 'queued'
      or (status in ('transcribing', 'summarising') and claimed_at < now() - interval '30 minutes')
   order by created_at
   for update skip locked
   limit 1;

  if not found then
    return;
  end if;

  update public.meetings
     set status = (case
                     when m.source = 'audio'
                      and not exists (select 1 from public.transcripts t where t.meeting_id = m.id)
                     then 'transcribing' else 'summarising' end)::public.meeting_status,
         stage_detail = 'Picked up by worker',
         claimed_at = now(),
         attempts = attempts + 1,
         error = null
   where id = m.id
  returning * into m;

  return next m;
end $$;

revoke execute on function public.claim_next_meeting() from public, anon, authenticated;
grant execute on function public.claim_next_meeting() to service_role;

-- User-triggered reprocess. retranscribe = also re-run Whisper (audio only).
create or replace function public.requeue_meeting(p_meeting_id uuid, p_retranscribe boolean default false)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.meetings where id = p_meeting_id and user_id = auth.uid()) then
    raise exception 'meeting not found' using errcode = 'P0002';
  end if;

  if p_retranscribe then
    delete from public.transcripts where meeting_id = p_meeting_id;
  end if;

  update public.meetings
     set status = 'queued', stage_detail = 'Queued for reprocessing', error = null,
         attempts = 0, claimed_at = null
   where id = p_meeting_id;
end $$;

revoke execute on function public.requeue_meeting(uuid, boolean) from public, anon;
grant execute on function public.requeue_meeting(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Search across title, attendees, transcript, summary and action items.
-- SECURITY INVOKER → RLS still applies.
-- ---------------------------------------------------------------------------
create or replace function public.search_meetings(q text)
returns setof public.meetings
language sql stable security invoker set search_path = public as $$
  with query as (select websearch_to_tsquery('english', q) as tsq, '%' || q || '%' as pat)
  select m.*
    from public.meetings m
    cross join query
    left join public.transcripts t on t.meeting_id = m.id
    left join public.summaries s on s.meeting_id = m.id
   where m.title ilike query.pat
      or array_to_string(m.attendees, ' ') ilike query.pat
      or to_tsvector('english', coalesce(t.text, '')) @@ query.tsq
      or to_tsvector('english', coalesce(s.overview, '') || ' ' || coalesce(s.key_points::text, '') || ' '
                                || coalesce(s.decisions::text, '')) @@ query.tsq
      or exists (select 1 from public.action_items a
                  where a.meeting_id = m.id
                    and (a.description ilike query.pat or coalesce(a.owner, '') ilike query.pat))
   order by m.meeting_date desc;
$$;

grant execute on function public.search_meetings(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Storage: private bucket for recordings, path = <user_id>/<meeting_id>/<file>
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('recordings', 'recordings', false, 524288000)
on conflict (id) do nothing;

create policy "recordings: owner read" on storage.objects for select to authenticated
  using (bucket_id = 'recordings' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "recordings: owner upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'recordings' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "recordings: owner delete" on storage.objects for delete to authenticated
  using (bucket_id = 'recordings' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------------------------------------------------------------------------
-- Realtime: push status changes to the app while a meeting is processing
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.meetings;
alter publication supabase_realtime add table public.action_items;
