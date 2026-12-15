-- Meetings created from a link. The worker fetches the link (never the browser), so the
-- transcript or recording is pulled server-side, with private/loopback addresses blocked.

alter table public.meetings
  add column source_url text
    check (source_url is null or (char_length(source_url) <= 2048 and source_url ~* '^https?://')),
  -- Fields the user left blank, for the worker to fill from the link (e.g. a Fathom title/date).
  add column autofill text[] not null default '{}'
    check (autofill <@ array['title', 'date']::text[]);

alter table public.meetings drop constraint meetings_input_present;
alter table public.meetings add constraint meetings_input_present check (
  (source = 'audio' and audio_path is not null) or
  (source = 'transcript' and input_text is not null and char_length(input_text) > 0) or
  (source = 'link' and source_url is not null)
);

grant insert (source_url, autofill) on public.meetings to authenticated;

-- Editing the title or date by hand means the worker must no longer overwrite it.
grant update (autofill) on public.meetings to authenticated;

-- Links without a transcript yet start in the transcribing stage, like uploads.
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
                     when m.source in ('audio', 'link')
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
