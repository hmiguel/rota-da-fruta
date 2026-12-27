-- Stars count straight away. Only what people write waits for approval.

-- Runs before submissions_limit (triggers run in alphabetical order), so these never count as undecided.
create function public.submissions_approve_stars() returns trigger
language plpgsql set search_path = ''
as $$
begin
	if new.type = 'tree_review' and (new.note is null or new.note !~ '\S') then
		new.note := null;
		if new.status = 'pending' then
			new.status := 'approved';
		end if;
	end if;
	return new;
end
$$;

create trigger submissions_approve_stars before insert on public.submissions
	for each row execute function public.submissions_approve_stars();

revoke execute on function public.submissions_approve_stars() from public, anon, authenticated;

update public.submissions set status = 'approved' where type = 'tree_review' and note is null and status = 'pending';

-- The average counts ratings whose note nobody has read yet, so it reads with its owner's rights on
-- purpose. It must never show anything but numbers.
create view public.tree_ratings as
	select tree_id, round(avg(rating), 1) as average, count(*)::int as count
	from public.submissions
	where type = 'tree_review' and status in ('pending', 'tracked', 'approved')
	group by tree_id;
revoke all on public.tree_ratings from public, anon, authenticated;
grant select on public.tree_ratings to anon;

-- For a tree's average and reviews, and for the two sender checks on every insert. The second one stays
-- tiny, since senders are erased the next day.
create index submissions_ratings on public.submissions (tree_id) where type = 'tree_review';
create index submissions_sender on public.submissions (sender, created_at) where sender is not null;

create or replace function public.submissions_limit() returns trigger
language plpgsql volatile security definer set search_path = ''
as $$
declare
	today timestamptz := public.submissions_day_start(now());
begin
	perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('public.submissions'));
	-- Senders are only needed for today's limits.
	update public.submissions set sender = null where sender is not null and created_at < today;
	if new.sender is not null and new.type = 'tree_review' and exists (
		select from public.submissions
		where type = 'tree_review' and tree_id = new.tree_id and sender = new.sender and created_at >= today
	) then
		raise sqlstate 'PT409' using message = 'already_rated';
	end if;
	if new.sender is not null
		and (select count(*) from public.submissions where sender = new.sender and created_at >= today) >= 10 then
		raise sqlstate 'PT429' using message = 'sender_limit';
	end if;
	if (select count(*) from public.submissions where created_at >= today) >= 50 then
		raise sqlstate 'PT429' using message = 'daily_limit';
	end if;
	if new.status in ('pending', 'tracked')
		and (select count(*) from public.submissions where status in ('pending', 'tracked')) >= 200 then
		raise sqlstate 'PT429' using message = 'backlog_limit';
	end if;
	return new;
end
$$;
