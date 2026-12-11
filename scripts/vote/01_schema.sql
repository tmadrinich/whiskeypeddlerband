-- Whiskey Peddler song vote. Tables are prefixed wpb_ so they sit apart from
-- anything else in this Supabase project. No logins: voters pick their name.

create table if not exists public.wpb_voters (
  name text primary key,
  sort int not null default 0,
  active boolean not null default true
);

create table if not exists public.wpb_settings (
  id int primary key default 1 check (id = 1),
  votes_per_genre int not null default 30,
  cutoff int not null default 4,
  voting_open boolean not null default true
);

create table if not exists public.wpb_songs (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  artist text check (artist is null or char_length(artist) <= 120),
  genre text not null check (genre in ('rock', 'country')),
  note text check (note is null or char_length(note) <= 200),
  added_by text references public.wpb_voters(name),
  created_at timestamptz not null default now()
);
create unique index if not exists wpb_songs_title_genre
  on public.wpb_songs (lower(regexp_replace(title, '[^a-zA-Z0-9]', '', 'g')), genre);

create table if not exists public.wpb_votes (
  song_id uuid not null references public.wpb_songs(id) on delete cascade,
  voter text not null references public.wpb_voters(name),
  created_at timestamptz not null default now(),
  primary key (song_id, voter)
);

-- Enforce the per-genre budget and the open/closed switch on the server.
create or replace function public.wpb_check_vote() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  g text; used int; budget int; is_open boolean;
begin
  select votes_per_genre, voting_open into budget, is_open from wpb_settings where id = 1;
  if not is_open then raise exception 'Voting is closed'; end if;
  select genre into g from wpb_songs where id = new.song_id;
  select count(*) into used from wpb_votes v join wpb_songs s on s.id = v.song_id
    where v.voter = new.voter and s.genre = g;
  if used >= budget then
    raise exception 'Out of % votes', g;
  end if;
  return new;
end $$;

drop trigger if exists wpb_votes_budget on public.wpb_votes;
create trigger wpb_votes_budget before insert on public.wpb_votes
  for each row execute function public.wpb_check_vote();
-- Trigger-only: not callable through the API.
revoke execute on function public.wpb_check_vote() from public, anon, authenticated;

-- Row level security: anyone with the page can read, vote, unvote and add songs.
alter table public.wpb_voters enable row level security;
alter table public.wpb_settings enable row level security;
alter table public.wpb_songs enable row level security;
alter table public.wpb_votes enable row level security;

create policy wpb_voters_read on public.wpb_voters for select to anon using (true);
create policy wpb_settings_read on public.wpb_settings for select to anon using (true);
create policy wpb_songs_read on public.wpb_songs for select to anon using (true);
create policy wpb_songs_add on public.wpb_songs for insert to anon
  with check (added_by is not null and (select voting_open from public.wpb_settings where id = 1));
create policy wpb_votes_read on public.wpb_votes for select to anon using (true);
create policy wpb_votes_add on public.wpb_votes for insert to anon with check (true);
create policy wpb_votes_remove on public.wpb_votes for delete to anon
  using ((select voting_open from public.wpb_settings where id = 1));

grant select on public.wpb_voters, public.wpb_settings, public.wpb_songs, public.wpb_votes to anon;
grant insert (title, artist, genre, note, added_by) on public.wpb_songs to anon;
grant insert (song_id, voter) on public.wpb_votes to anon;
grant delete on public.wpb_votes to anon;

insert into public.wpb_settings (id) values (1) on conflict do nothing;
insert into public.wpb_voters (name, sort) values
  ('Matt', 1), ('Nate', 2), ('Trystin', 3), ('Taylor', 4), ('Kory', 5),
  ('Amber', 6), ('Emily', 7), ('Marti', 8), ('Audrey', 9)
on conflict do nothing;

-- Dec 2026: the vote moved to the members site (members Supabase project,
-- tables vote_songs / votes / vote_settings, tied to logins). These wpb_ tables
-- are kept read-only as the record of the first round.
