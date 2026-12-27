-- Lets one run of the review board job (worker/board.ts) work at a time, so two never make the same card.
-- An ordinary Postgres lock would end with each request, before the job talks to Jira. This one lasts
-- until it's freed, or 5 minutes: a run that failed or crashed doesn't block the next ones for long.
create table public.board_lock (
	only_row boolean primary key default true check (only_row),
	locked_until timestamptz not null default '-infinity'
);
insert into public.board_lock default values;

alter table public.board_lock enable row level security;
revoke all on public.board_lock from public, anon, authenticated;
grant select, update on public.board_lock to service_role;

-- True for the run that gets it. The update locks the row, so two at once can't both succeed.
create function public.take_board_lock() returns boolean
language plpgsql set search_path = ''
as $$
begin
	update public.board_lock set locked_until = now() + interval '5 minutes' where only_row and locked_until < now();
	return found;
end
$$;

create function public.release_board_lock() returns void
language sql set search_path = ''
as $$ update public.board_lock set locked_until = '-infinity' where only_row $$;

revoke execute on function public.take_board_lock(), public.release_board_lock() from public, anon, authenticated;
grant execute on function public.take_board_lock(), public.release_board_lock() to service_role;
