-- Apply only after a controlled rollout. This migration never projects existing observations.
create unique index if not exists trading_trade_events_client_event_full
  on public.trading_trade_events (client_event_id);

alter table public.trading_trade_events
  add column if not exists observer_device_id text,
  add column if not exists observer_raw jsonb;

alter table public.trading_trades
  add column if not exists observer_as_of timestamptz;

grant select, insert on public.trading_trade_frames to service_role;

create table public.trading_observer_reviews (
  workspace_id uuid not null references public.jarvis_workspaces(id),
  review_id text not null,
  trade_id text not null,
  as_of timestamptz not null,
  disposition text not null check (disposition in ('DISPUTED', 'VALIDATED', 'TRADER_CORRECTION')),
  evidence_ids text[] not null,
  review_note text not null,
  projection jsonb,
  recorded_at timestamptz not null default now(),
  primary key (workspace_id, review_id)
);
alter table public.trading_observer_reviews enable row level security;
revoke all on public.trading_observer_reviews from public, anon, authenticated;
grant select, insert on public.trading_observer_reviews to service_role;

-- A trusted reviewer supplies a complete, independently validated trade snapshot.
-- Device uploads cannot invoke this function or supply a review disposition.
create function public.record_observer_review(
  p_workspace uuid, p_review_id text, p_trade_id text, p_as_of timestamptz,
  p_disposition text, p_evidence_ids text[], p_note text, p_projection jsonb
) returns text
language plpgsql security invoker set search_path = ''
as $$
declare
  previous_review public.trading_observer_reviews;
  trade public.trading_trades;
  previous_trade public.trading_trades;
begin
  if p_review_id is null or btrim(p_review_id) = '' or p_trade_id is null or btrim(p_trade_id) = ''
      or p_as_of is null or not isfinite(p_as_of) or p_note is null or btrim(p_note) = ''
      or p_disposition is null or p_disposition not in ('DISPUTED', 'VALIDATED', 'TRADER_CORRECTION')
      or coalesce(cardinality(p_evidence_ids), 0) = 0 then
    raise exception 'Invalid Observer review';
  end if;

  -- Serialize all reviews in this workspace, including the first review of a new trade.
  perform 1 from public.jarvis_workspaces where id = p_workspace;
  if not found then raise exception 'Unknown review workspace'; end if;
  perform pg_advisory_xact_lock(hashtextextended('observer review:' || p_workspace::text, 0));

  select * into previous_review from public.trading_observer_reviews
    where workspace_id = p_workspace and review_id = p_review_id;
  if found then
    if (previous_review.trade_id, previous_review.as_of, previous_review.disposition,
        previous_review.evidence_ids, previous_review.review_note, previous_review.projection)
      is distinct from (p_trade_id, p_as_of, p_disposition, p_evidence_ids, p_note, p_projection) then
      raise exception 'Review ID already has different content';
    end if;
    return 'DUPLICATE';
  end if;

  if exists (
    select 1 from unnest(p_evidence_ids) as evidence(event_id)
    where not exists (
      select 1 from public.trading_trade_events e where e.workspace_id = p_workspace
        and e.client_event_id = evidence.event_id and e.trade_id = p_trade_id
        and e.observer_raw is not null and e.at <= p_as_of
    )
  ) then raise exception 'Review evidence is missing, unrelated or newer than the snapshot'; end if;

  if (p_disposition = 'DISPUTED' and p_projection is not null)
      or (p_disposition <> 'DISPUTED' and jsonb_typeof(p_projection) is distinct from 'object') then
    raise exception 'Invalid review projection';
  end if;

  insert into public.trading_observer_reviews
    (workspace_id, review_id, trade_id, as_of, disposition, evidence_ids, review_note, projection)
  values (p_workspace, p_review_id, p_trade_id, p_as_of, p_disposition, p_evidence_ids, p_note, p_projection);
  if p_disposition = 'DISPUTED' then return 'DISPUTED'; end if;

  select * into previous_trade from public.trading_trades where id = p_trade_id for update;
  if found then
    if previous_trade.workspace_id <> p_workspace or previous_trade.observer_as_of is null then
      raise exception 'Trade is owned by another workspace or writer';
    end if;
  end if;

  trade := jsonb_populate_record(null::public.trading_trades, p_projection);
  if trade.symbol is null or btrim(trade.symbol) = '' or trade.side is null or trade.side not in ('LONG', 'SHORT')
      or trade.status is null or trade.status not in ('OPEN', 'CLOSED')
      or trade.quantity is null or not (trade.quantity between 1 and 2147483647)
      or trunc(trade.quantity) <> trade.quantity or trade.entry_price is null
      or not (trade.entry_price between 0.00000001 and 1000000000000)
      or trade.opened_at is null or not isfinite(trade.opened_at) or trade.opened_at > p_as_of
      or trade.session_day is null or not isfinite(trade.session_day)
      or (trade.status = 'OPEN' and (trade.closed_at is not null or trade.exit_price is not null or trade.realized_pnl is not null))
      or (trade.status = 'CLOSED' and (trade.closed_at is null or not isfinite(trade.closed_at)
          or trade.closed_at < trade.opened_at or trade.closed_at > p_as_of
          or trade.exit_price is null or not (trade.exit_price between 0.00000001 and 1000000000000)))
      or (trade.realized_pnl is not null and not (trade.realized_pnl between -1000000000000 and 1000000000000))
      or (trade.max_quantity is not null and (not (trade.max_quantity between trade.quantity and 2147483647)
          or trunc(trade.max_quantity) <> trade.max_quantity))
      or exists (select 1 from unnest(array[trade.initial_stop, trade.initial_target, trade.stop_price, trade.target_price,
          trade.mfe_price, trade.mae_price]) as prices(price)
          where price is not null and not (price between 0.00000001 and 1000000000000)) then
    raise exception 'Invalid validated trade snapshot';
  end if;
  if previous_trade.observer_as_of >= p_as_of then return 'SUPERSEDED'; end if;
  if previous_trade.status = 'CLOSED' and trade.status <> 'CLOSED' then
    raise exception 'A closed trade cannot be reopened by a review';
  end if;

  insert into public.trading_trades as existing
    (id, workspace_id, symbol, side, quantity, max_quantity, status, entry_price, exit_price, initial_stop,
     initial_target, stop_price, target_price, opened_at, closed_at, session_day, realized_pnl, pnl_source,
     mfe_price, mae_price, prepared_at, source, observer_as_of, updated_at)
  values
    (p_trade_id, p_workspace, trade.symbol, trade.side, trade.quantity, trade.max_quantity, trade.status,
     trade.entry_price, trade.exit_price, trade.initial_stop, trade.initial_target, trade.stop_price,
     trade.target_price, trade.opened_at, trade.closed_at, trade.session_day, trade.realized_pnl,
     case when trade.realized_pnl is not null then 'OBSERVED' end, trade.mfe_price, trade.mae_price,
     trade.prepared_at, 'observer-journal-reviewed', p_as_of, now())
  on conflict (id) do update set
    symbol = excluded.symbol, side = excluded.side, quantity = excluded.quantity, max_quantity = excluded.max_quantity,
    status = excluded.status, entry_price = excluded.entry_price, exit_price = excluded.exit_price,
    initial_stop = excluded.initial_stop, initial_target = excluded.initial_target, stop_price = excluded.stop_price,
    target_price = excluded.target_price, opened_at = excluded.opened_at, closed_at = excluded.closed_at,
    session_day = excluded.session_day, realized_pnl = excluded.realized_pnl, pnl_source = excluded.pnl_source,
    mfe_price = excluded.mfe_price, mae_price = excluded.mae_price, prepared_at = excluded.prepared_at,
    observer_as_of = excluded.observer_as_of, updated_at = excluded.updated_at
  where existing.workspace_id = p_workspace and existing.observer_as_of < p_as_of;
  if not found then raise exception 'Trade projection conflicted with another writer'; end if;

  if trade.status = 'CLOSED' then
    insert into public.jarvis_runtime_events (id, workspace_id, type, domain, source, importance, occurred_at, summary)
    values ('observer-reviewed-close:' || p_workspace::text || ':' || p_trade_id, p_workspace,
      'trading.journal_trade_closed', 'TRADING', 'jarvis.trading.observer-journal', 'NORMAL', trade.closed_at,
      trade.symbol || ' ' || trade.side || ' closed and validated')
    on conflict (id) do nothing;
  end if;
  return 'PROJECTED';
end;
$$;
revoke execute on function public.record_observer_review(uuid,text,text,timestamptz,text,text[],text,jsonb) from public, anon, authenticated;
grant execute on function public.record_observer_review(uuid,text,text,timestamptz,text,text[],text,jsonb) to service_role;
