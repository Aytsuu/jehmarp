-- migration-phase: expand
-- owner: platform
-- lock-impact: low
-- backfill: none
-- compatible-with: worker >= 2026.08.0
-- forward-repair: supabase/migrations/20261205000000_allow_pending_order_to_pending_customers.sql

-- Admin approval of an agent order that has no linked customer orders yet moves the
-- distribution order from pending_order to pending_customers (approved, waiting for
-- customers). The transition rule rejected that move, so the approval failed with
-- "Invalid distribution order status transition from pending_order to pending_customers."
-- Allow it. All other transitions are unchanged.
--
-- Linking the first customer order to a pending_customers order already moves it to
-- processing through private.refresh_agent_order_status (it fires before
-- sync_agent_order_status_from_customer_link, which then finds nothing to flip), so an
-- approved order never falls back to pending_order and no trigger change is needed.

create or replace function private.is_valid_distribution_order_status_transition(
  from_status text,
  to_status text
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when from_status is null then to_status in ('pending_customers', 'pending_order', 'processing', 'closed')
    when from_status = to_status then true
    when from_status = 'pending' then to_status in ('pending_customers', 'pending_order')
    when from_status = 'pending_customers' then to_status in ('pending_order', 'processing', 'closed')
    when from_status = 'pending_order' then to_status in ('pending_customers', 'processing', 'closed')
    when from_status = 'processing' then to_status in ('closed', 'pending_customers', 'pending_order')
    when from_status = 'closed' then false
    else false
  end;
$$;
