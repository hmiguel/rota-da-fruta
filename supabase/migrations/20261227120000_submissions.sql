-- Feedback, reviews and tree reports. They arrive through the site's API (api/handler.ts) as `pending`
-- and stay private until someone approves them. See supabase/README.md.

create type public.submission_type as enum (
	'ripe', 'picked', 'gone', 'wrong_species', 'not_public', 'missing_tree', 'tree_review', 'idea', 'problem', 'other'
);
create type public.submission_category as enum ('report', 'review', 'feedback');
create type public.submission_status as enum ('pending', 'tracked', 'approved', 'rejected', 'archived');

create table public.submissions (
	id uuid primary key default gen_random_uuid(),
	type public.submission_type not null,
	-- A type missing from this list gives null, which is refused: add new types here too.
	category public.submission_category not null generated always as (
		case
			when type in ('ripe', 'picked', 'gone', 'wrong_species', 'not_public', 'missing_tree')
				then 'report'::public.submission_category
			when type = 'tree_review' then 'review'::public.submission_category
			when type in ('idea', 'problem', 'other') then 'feedback'::public.submission_category
		end
	) stored,
	-- The id in static/trees.json. Trees aren't in the database, so nothing checks it exists.
	tree_id text check (char_length(tree_id) between 1 and 100),
	species text check (char_length(species) between 1 and 40),
	-- Which fruit it really is, when someone reports that the map is wrong. Only for reviewing.
	actual_species text check (char_length(actual_species) between 1 and 40),
	-- Portugal, with the Azores and Madeira.
	lng double precision check (lng between -31.4 and -6.1),
	lat double precision check (lat between 30.0 and 42.2),
	-- In halves.
	rating numeric check (rating between 0.5 and 5 and rating * 2 = trunc(rating * 2)),
	note text check (char_length(note) <= 500),
	lang text not null check (lang in ('pt', 'en')),
	status public.submission_status not null default 'pending',
	-- The card on the review board, once there is one.
	external_ref text unique,
	-- Always empty for now; for when people can sign in.
	user_id uuid,
	-- Who sent it: a code made from the IP address, different every day.
	-- Erased when an item is accepted on a later day.
	sender text check (char_length(sender) between 1 and 100),
	created_at timestamptz not null default now(),
	status_changed_at timestamptz,

	-- A check that gives null passes, so these compare with `is null` and never give null themselves.
	constraint tree_id_when_needed check ((tree_id is not null) = (category <> 'feedback' and type <> 'missing_tree')),
	constraint species_when_needed check ((species is not null) = (category <> 'feedback')),
	constraint actual_species_when_wrong check (
		actual_species is null or (type = 'wrong_species' and actual_species is distinct from species)
	),
	constraint place_when_needed check (
		(lng is not null) = (type = 'missing_tree') and (lat is not null) = (type = 'missing_tree')
	),
	constraint rating_when_needed check ((rating is not null) = (type = 'tree_review')),
	constraint note_when_needed check (category <> 'feedback' or (note is not null and note ~ '\S')),
	constraint feedback_stays_private check (not (category = 'feedback' and status = 'approved'))
);

create index submissions_created_at on public.submissions (created_at);
create index submissions_status on public.submissions (status, created_at);

create function public.submissions_status_changed() returns trigger
language plpgsql set search_path = ''
as $$
begin
	if new.status is distinct from old.status then
		new.status_changed_at := now();
	end if;
	return new;
end
$$;

create trigger submissions_status_changed before update on public.submissions
	for each row execute function public.submissions_status_changed();

-- Only the API can send, with the service role. Visitors can read approved items, nothing else.
-- Feedback is never public.
alter table public.submissions enable row level security;
revoke all on public.submissions from public, anon, authenticated;
grant all on public.submissions to service_role;

grant select (id, type, category, tree_id, species, lng, lat, rating, note, created_at) on public.submissions to anon;
create policy "Visitors can read approved items" on public.submissions
	for select to anon using (status = 'approved' and category <> 'feedback');

-- Spam limits: 10 a day from one sender, 50 a day from everyone, and 200 waiting for a decision.
-- Supabase answers HTTP 429 with the message sender_limit, daily_limit or backlog_limit.
create function public.submissions_day_start(at timestamptz) returns timestamptz
language sql stable set search_path = ''
as $$ select date_trunc('day', at at time zone 'Europe/Lisbon') at time zone 'Europe/Lisbon' $$;

-- Security definer: it counts every row, whoever inserts. The lock makes simultaneous inserts queue up
-- (the tests can't check that: they have one connection), and because the function is volatile each
-- count sees rows added earlier in the same request.
create function public.submissions_limit() returns trigger
language plpgsql volatile security definer set search_path = ''
as $$
declare
	today timestamptz := public.submissions_day_start(now());
begin
	perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('public.submissions'));
	-- Senders are only needed for today's limit.
	update public.submissions set sender = null where sender is not null and created_at < today;
	if new.sender is not null
		and (select count(*) from public.submissions where sender = new.sender and created_at >= today) >= 10 then
		raise sqlstate 'PT429' using message = 'sender_limit';
	end if;
	if (select count(*) from public.submissions where created_at >= today) >= 50 then
		raise sqlstate 'PT429' using message = 'daily_limit';
	end if;
	if (select count(*) from public.submissions where status in ('pending', 'tracked')) >= 200 then
		raise sqlstate 'PT429' using message = 'backlog_limit';
	end if;
	return new;
end
$$;

create trigger submissions_limit before insert on public.submissions
	for each row execute function public.submissions_limit();

-- Triggers still run; this only stops the functions being called through the API.
revoke execute on function
	public.submissions_status_changed(), public.submissions_day_start(timestamptz), public.submissions_limit()
	from public, anon, authenticated;
