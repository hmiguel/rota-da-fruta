-- Items waiting for a card on the review board are an outbox. A run of the job (worker/board.ts) claims
-- some, and other runs don't see those for 5 minutes. If a run fails, its items come back by themselves.
alter table public.submissions add column claimed_until timestamptz;

create function public.claim_for_board(how_many int) returns setof public.submissions
language sql volatile set search_path = ''
as $$
	with due as (
		select id from public.submissions
		where status = 'pending' and external_ref is null and (claimed_until is null or claimed_until < now())
		order by created_at
		limit how_many
		-- Two runs at once take different items instead of waiting for each other.
		for update skip locked
	)
	update public.submissions s set claimed_until = now() + interval '5 minutes'
	from due where s.id = due.id
	returning s.*
$$;

revoke execute on function public.claim_for_board(int) from public, anon, authenticated;
grant execute on function public.claim_for_board(int) to service_role;
