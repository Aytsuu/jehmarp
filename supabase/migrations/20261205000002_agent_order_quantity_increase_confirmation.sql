-- migration-phase: expand
-- owner: platform
-- lock-impact: low
-- backfill: none
-- compatible-with: worker >= 2026.08.0
-- forward-repair: supabase/migrations/20261205000002_agent_order_quantity_increase_confirmation.sql

-- Expand path: additive-only. Adds two functions and replaces three function bodies with the
-- same signatures. No table, column, policy or signature is dropped, renamed or rewritten.
--
-- Customer orders under an agent order may need more than the agent order has left. The admin
-- (or agent) now confirms first, and the agent order grows only by the overflow:
--   total = max(total, distributed after the change).
-- * set_customer_order_item_quantity: admin edits / adds a product on a customer order. It grows
--   the agent order atomically (approved order) or recomputes the pending increase (pending order),
--   refuses without allow_agent_order_increase, and refuses for paid or closed customer orders.
-- * apply_agent_order_item_quantity_increase / update_agent_order_item_quantity now recalculate
--   the agent order line commission for the new quantity (replacing a manual commission).
-- * apply_agent_order_customer_approval recomputes the needed increase at approval time instead of
--   trusting the amount stored at submission, so allocations approved meanwhile are covered.

create or replace function private.apply_agent_order_item_quantity_increase(
  target_agent_order_id uuid,
  target_product_id uuid,
  quantity_increase numeric,
  item_details text
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  existing_item_id uuid;
begin
  if quantity_increase is null or quantity_increase <= 0 then
    return;
  end if;

  select id
  into existing_item_id
  from public.order_item
  where order_id = target_agent_order_id
    and product_id = target_product_id
    and order_kind = 'distribution'
  limit 1;

  if existing_item_id is null then
    insert into public.order_item (
      order_id,
      product_id,
      partial_quantity,
      final_quantity,
      add_details,
      order_kind,
      agent_commission_amount
    )
    values (
      target_agent_order_id,
      target_product_id,
      quantity_increase,
      quantity_increase,
      item_details,
      'distribution',
      coalesce(private.calculate_product_agent_commission(target_product_id, quantity_increase, null), 0)
    );
    return;
  end if;

  update public.order_item
  set partial_quantity = partial_quantity + quantity_increase,
      final_quantity = final_quantity + quantity_increase,
      agent_commission_amount = coalesce(
        private.calculate_product_agent_commission(
          target_product_id,
          partial_quantity + quantity_increase,
          null
        ),
        0
      ),
      updated_at = now()
  where id = existing_item_id;
end;
$$;

-- Grows the agent order line so it covers required_distributed. Never lowers it.
-- Products the agent order does not carry are left alone (as before this change).
create or replace function private.ensure_agent_order_capacity(
  target_agent_order_id uuid,
  target_product_id uuid,
  required_distributed numeric,
  allow_increase boolean
)
returns numeric
language plpgsql
set search_path = ''
as $$
declare
  agent_line_id uuid;
  agent_line_quantity numeric;
  needed_increase numeric;
begin
  select id, partial_quantity
  into agent_line_id, agent_line_quantity
  from public.order_item
  where order_id = target_agent_order_id
    and product_id = target_product_id
    and order_kind = 'distribution'
  limit 1
  for update;

  if agent_line_id is null then
    return 0;
  end if;

  needed_increase := greatest(coalesce(required_distributed, 0) - agent_line_quantity, 0);

  if needed_increase <= 0 then
    return 0;
  end if;

  if not coalesce(allow_increase, false) then
    raise exception 'Confirm the agent order quantity increase before saving this customer order.';
  end if;

  perform private.apply_agent_order_item_quantity_increase(
    target_agent_order_id,
    target_product_id,
    needed_increase,
    null
  );

  return needed_increase;
end;
$$;

revoke all on function private.ensure_agent_order_capacity(uuid, uuid, numeric, boolean) from public;

create or replace function public.set_customer_order_item_quantity(
  target_order_id uuid,
  target_product_id uuid,
  new_quantity numeric,
  allow_agent_order_increase boolean default false,
  item_details text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  customer_order record;
  current_item_id uuid;
  current_quantity numeric := 0;
  agent_line_quantity numeric;
  approved_distributed numeric;
  pending_increase numeric := 0;
  needs_increase boolean := false;
  saved_item_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'An authenticated admin is required to update customer order products.';
  end if;

  if not (select private.is_admin()) then
    raise exception 'Only admins can update customer order products.';
  end if;

  if new_quantity is null or new_quantity <= 0 then
    raise exception 'Quantity must be greater than zero.';
  end if;

  select
    child_order.id,
    child_order.parent_order_id,
    child_order.order_status,
    child_order.payment_status,
    child_order.order_kind,
    child_order.converted_at
  into customer_order
  from public."order" child_order
  where child_order.id = target_order_id
    and child_order.order_kind in ('customer', 'personal')
  limit 1
  for update;

  if customer_order.id is null then
    raise exception 'Customer order was not found.';
  end if;

  if exists (select 1 from public.invoice where invoice.order_id = customer_order.id) then
    raise exception 'Order products cannot be edited after a sales invoice has been created.';
  end if;

  select order_item.id, order_item.partial_quantity
  into current_item_id, current_quantity
  from public.order_item
  where order_item.order_id = customer_order.id
    and order_item.product_id = target_product_id
    and order_item.order_kind in ('customer', 'personal')
  limit 1
  for update;

  current_quantity := coalesce(current_quantity, 0);

  if customer_order.parent_order_id is not null and customer_order.converted_at is null then
    select order_item.partial_quantity
    into agent_line_quantity
    from public.order_item
    where order_item.order_id = customer_order.parent_order_id
      and order_item.product_id = target_product_id
      and order_item.order_kind = 'distribution'
    limit 1
    for update;

    if agent_line_quantity is not null then
      -- Approved allocations on the agent order; a pending customer order is not among them.
      approved_distributed := private.agent_order_approved_distributed_quantity(
        customer_order.parent_order_id,
        target_product_id
      );

      if customer_order.order_status = 'pending' then
        pending_increase := greatest(
          new_quantity - greatest(agent_line_quantity - approved_distributed, 0),
          0
        );
        needs_increase := pending_increase > 0;
      else
        needs_increase := approved_distributed - current_quantity + new_quantity > agent_line_quantity;
      end if;

      if needs_increase and (customer_order.payment_status = 'paid' or customer_order.order_status = 'closed') then
        raise exception 'Paid or closed customer orders cannot increase their agent order quantity.';
      end if;

      if needs_increase and not coalesce(allow_agent_order_increase, false) then
        raise exception 'Confirm the agent order quantity increase before saving this customer order.';
      end if;

      if customer_order.order_status <> 'pending' then
        perform private.ensure_agent_order_capacity(
          customer_order.parent_order_id,
          target_product_id,
          approved_distributed - current_quantity + new_quantity,
          allow_agent_order_increase
        );
      end if;
    end if;
  end if;

  if current_item_id is not null then
    update public.order_item
    set partial_quantity = new_quantity,
        final_quantity = new_quantity,
        agent_order_quantity_increase = case
          when customer_order.order_status = 'pending' and agent_line_quantity is not null then pending_increase
          else agent_order_quantity_increase
        end,
        updated_at = now()
    where id = current_item_id
    returning id into saved_item_id;
  else
    insert into public.order_item (
      order_id,
      product_id,
      partial_quantity,
      final_quantity,
      add_details,
      order_kind,
      agent_order_quantity_increase
    )
    values (
      customer_order.id,
      target_product_id,
      new_quantity,
      new_quantity,
      nullif(trim(coalesce(item_details, '')), ''),
      customer_order.order_kind,
      case
        when customer_order.order_status = 'pending' and agent_line_quantity is not null then pending_increase
        else 0
      end
    )
    returning id into saved_item_id;
  end if;

  return saved_item_id;
end;
$$;

revoke all on function public.set_customer_order_item_quantity(uuid, uuid, numeric, boolean, text) from public;
revoke all on function public.set_customer_order_item_quantity(uuid, uuid, numeric, boolean, text) from anon;
grant execute on function public.set_customer_order_item_quantity(uuid, uuid, numeric, boolean, text) to authenticated;
grant execute on function public.set_customer_order_item_quantity(uuid, uuid, numeric, boolean, text) to service_role;

create or replace function public.update_agent_order_item_quantity(
  target_agent_order_item_id uuid,
  new_quantity numeric
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_item record;
  approved_distributed numeric;
begin
  if (select auth.uid()) is null then
    raise exception 'An authenticated admin is required to update agent order quantity.';
  end if;

  if not (select private.is_admin()) then
    raise exception 'Only admins can update agent order item quantity.';
  end if;

  select
    order_item.id,
    order_item.order_id,
    order_item.product_id,
    order_item.partial_quantity
  into current_item
  from public.order_item
  where order_item.id = target_agent_order_item_id
    and order_item.order_kind = 'distribution'
  limit 1;

  if current_item.id is null then
    raise exception 'Agent order item was not found.';
  end if;

  if private.agent_order_item_is_fully_paid(current_item.order_id) then
    raise exception 'Agent order quantity cannot be edited after all customer orders are fully paid.';
  end if;

  if new_quantity is null or new_quantity <= 0 then
    raise exception 'Agent order item quantity must be greater than zero.';
  end if;

  approved_distributed := private.agent_order_approved_distributed_quantity(
    current_item.order_id,
    current_item.product_id
  );

  if new_quantity < approved_distributed then
    raise exception 'Cannot set quantity below distributed customer allocations.';
  end if;

  update public.order_item
  set partial_quantity = new_quantity,
      final_quantity = new_quantity,
      agent_commission_amount = case
        when new_quantity <> current_item.partial_quantity then coalesce(
          private.calculate_product_agent_commission(current_item.product_id, new_quantity, null),
          0
        )
        else agent_commission_amount
      end,
      updated_at = now()
  where id = current_item.id;

  return current_item.id;
end;
$$;

create or replace function public.apply_agent_order_customer_approval(target_customer_order_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_order record;
  item record;
begin
  select
    parent_order.id,
    parent_order.parent_order_id,
    parent_order.order_status
  into current_order
  from public."order" parent_order
  where parent_order.id = target_customer_order_id
    and parent_order.order_kind in ('customer', 'personal')
  limit 1;

  if current_order.id is null then
    raise exception 'Customer order was not found.';
  end if;

  if current_order.parent_order_id is null then
    return current_order.id;
  end if;

  if current_order.order_status <> 'processing' then
    return current_order.id;
  end if;

  -- Recompute at approval: the agent order must cover every approved allocation, including
  -- this one, whatever was stored when the customer order was submitted.
  for item in
    select distinct order_item.product_id
    from public.order_item
    where order_item.order_id = current_order.id
      and order_item.order_kind in ('customer', 'personal')
  loop
    perform private.ensure_agent_order_capacity(
      current_order.parent_order_id,
      item.product_id,
      private.agent_order_approved_distributed_quantity(current_order.parent_order_id, item.product_id),
      true
    );
  end loop;

  update public.order_item
  set agent_order_quantity_increase = 0
  where order_id = current_order.id
    and order_kind in ('customer', 'personal')
    and agent_order_quantity_increase > 0;

  return current_order.id;
end;
$$;
