-- ---------------------------------------------------------------------------
-- Name list: people who come up often in a user's meetings, with the spellings speech
-- recognition tends to produce for them ("Sui" for "Soo Wei").
--
-- The worker adds the list to every meeting's name resolution as a second tier after the
-- meeting's own attendees: Whisper is primed with the names, close misspellings are corrected,
-- and "heard as" spellings are always replaced (worker/src/names.ts).
-- ---------------------------------------------------------------------------

create table public.known_names (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 100),
  aliases     text[] not null default '{}'
                check (cardinality(aliases) <= 20 and char_length(array_to_string(aliases, '')) <= 1000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- One entry per name per user, ignoring case and surrounding spaces.
create unique index known_names_user_name_idx on public.known_names (user_id, lower(btrim(name)));

create trigger known_names_updated_at before update on public.known_names
  for each row execute function public.set_updated_at();

alter table public.known_names enable row level security;

create policy "known_names: owner select" on public.known_names for select to authenticated
  using (user_id = (select auth.uid()));
create policy "known_names: owner insert" on public.known_names for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "known_names: owner update" on public.known_names for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "known_names: owner delete" on public.known_names for delete to authenticated
  using (user_id = (select auth.uid()));

-- Clients may only write the name and its spellings; ownership comes from auth.uid().
revoke insert, update on public.known_names from anon, authenticated;
grant insert (name, aliases) on public.known_names to authenticated;
grant update (name, aliases) on public.known_names to authenticated;
