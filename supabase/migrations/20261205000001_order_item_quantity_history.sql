-- migration-phase: expand
-- owner: platform
-- lock-impact: low
-- backfill: none
-- compatible-with: worker >= 2026.08.0
-- forward-repair: supabase/migrations/20261205000001_order_item_quantity_history.sql

-- Expand path: additive-only. Adds a new history table, a trigger on order_item, and a
-- new branch in list_admin_activity_rows. Nothing is dropped, renamed or rewritten.
--
-- Changing an order product quantity (admin customer-order Order Products tab, admin
-- agent-order Product dialog, agent draft edits) left no trace: order_item keeps only the
-- current quantity, so Activity and notifications could not say who changed what from X
-- to Y. Record every partial_quantity change, with who made it, the same way
-- order_status_history records status changes.

create table if not exists public.order_item_quantity_history (
  id uuid primary key default extensions.gen_random_uuid(),
  -- No foreign keys to order/order_item: the trail must survive item removal.
  order_id uuid not null,
  order_item_id uuid,
  product_id uuid,
  order_kind text,
  product_name text,
  unit_label text,
  from_quantity numeric(12, 3),
  to_quantity numeric(12, 3) not null,
  changed_by uuid references auth.users (id) on delete set null,
  changed_by_name text,
  changed_at timestamptz not null default now()
);

create index if not exists order_item_quantity_history_order_id_idx
  on public.order_item_quantity_history (order_id);

create index if not exists order_item_quantity_history_changed_at_idx
  on public.order_item_quantity_history (changed_at desc);

alter table public.order_item_quantity_history enable row level security;

-- Read-only for everyone: rows are written only by the trigger below.
create policy "Admins can read order item quantity history"
  on public.order_item_quantity_history
  for select
  to authenticated
  using ((select private.is_admin()));

create policy "Agents can read accessible order item quantity history"
  on public.order_item_quantity_history
  for select
  to authenticated
  using ((select private.agent_can_access_order(order_item_quantity_history.order_id)));

grant select on public.order_item_quantity_history to authenticated;
grant all on public.order_item_quantity_history to service_role;

create or replace function private.record_order_item_quantity_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  actor_name text;
  item_product_name text;
  item_unit_label text;
begin
  if old.partial_quantity is not distinct from new.partial_quantity then
    return new;
  end if;

  select product.name, product.unit_label
  into item_product_name, item_unit_label
  from public.product
  where product.id = new.product_id;

  if actor_id is not null then
    select coalesce(
      nullif(trim(profile.display_name), ''),
      nullif(trim(concat_ws(' ', profile.first_name, profile.last_name)), ''),
      profile.email
    )
    into actor_name
    from public.profile
    where profile.user_id = actor_id
    order by profile.created_at
    limit 1;
  end if;

  insert into public.order_item_quantity_history (
    order_id,
    order_item_id,
    product_id,
    order_kind,
    product_name,
    unit_label,
    from_quantity,
    to_quantity,
    changed_by,
    changed_by_name
  )
  values (
    new.order_id,
    new.id,
    new.product_id,
    new.order_kind,
    item_product_name,
    item_unit_label,
    old.partial_quantity,
    new.partial_quantity,
    actor_id,
    actor_name
  );

  return new;
end;
$$;

drop trigger if exists record_order_item_quantity_change on public.order_item;
create trigger record_order_item_quantity_change
  after update of partial_quantity on public.order_item
  for each row
  when (old.partial_quantity is distinct from new.partial_quantity)
  execute function private.record_order_item_quantity_change();

-- Same definition as the baseline plus the 'order-item-quantity:' branch.
create or replace function public.list_admin_activity_rows(search_query text DEFAULT NULL::text, page_number integer DEFAULT 1, page_size integer DEFAULT 10)
 returns table(records jsonb, total_rows bigint)
 language sql
stable
set search_path = ''
as $function$
  with normalized as (
    select
      nullif(lower(trim(search_query)), '') as search_value,
      greatest(page_number, 1) as safe_page_number,
      least(greatest(page_size, 1), 100) as safe_page_size
  ),
  unified as (
    select
      'order-created:' || order_row.id::text as id,
      'order'::text as category,
      'Created order'::text as title,
      'Order ' || left(order_row.id::text, 8) || ' for ' || concat_ws(' ', customer_person.first_name, customer_person.last_name) as detail,
      order_row.created_at as occurred_at
    from public."order" order_row
    join public.customer
      on customer.id = order_row.customer_id
    join public.profile customer_person
      on customer_person.id = customer.profile_id
    where order_row.order_kind in ('customer', 'personal')

    union all

    select
      'order-updated:' || order_row.id::text,
      'order',
      'Updated order',
      'Order ' || left(order_row.id::text, 8) || ' is ' || order_row.order_status || ' with payment ' || order_row.payment_status,
      order_row.updated_at
    from public."order" order_row
    where order_row.order_kind in ('customer', 'personal')
      and order_row.updated_at > order_row.created_at

    union all

    select
      'agent-order-created:' || distribution_order.id::text,
      'order',
      'Created agent order',
      'Agent order ' || left(distribution_order.id::text, 8) || ' for ' || coalesce(agent_person.display_name, 'Agent'),
      distribution_order.created_at
    from public."order" distribution_order
    join public.agent agent_row
      on agent_row.id = distribution_order.agent_id
    join public.profile agent_person
      on agent_person.id = agent_row.profile_id
    where distribution_order.order_kind = 'distribution'

    union all

    select
      'order-status:' || order_status_history.id::text,
      'order',
      'Updated order status',
      'Order ' || left(order_status_history.order_id::text, 8) || ' moved from ' || coalesce(order_status_history.from_status, 'new') || ' to ' || order_status_history.to_status,
      order_status_history.changed_at
    from public.order_status_history

    union all

    select
      'order-item-quantity:' || quantity_change.id::text,
      'order',
      'Updated product quantity',
      coalesce(quantity_change.changed_by_name, 'System')
        || ' changed '
        || coalesce(quantity_change.product_name, 'a product')
        || ' on Order-' || upper(left(quantity_change.order_id::text, 6))
        || ' from ' || trim_scale(quantity_change.from_quantity)::text || ' ' || coalesce(quantity_change.unit_label, 'unit')
        || ' to ' || trim_scale(quantity_change.to_quantity)::text || ' ' || coalesce(quantity_change.unit_label, 'unit'),
      quantity_change.changed_at
    from public.order_item_quantity_history quantity_change

    union all

    select
      'customer-created:' || customer.id::text,
      'customer',
      'Added new customer',
      concat_ws(' ', customer_person.first_name, customer_person.last_name) || case when customer.is_reseller then ' - reseller' else '' end,
      customer.created_at
    from public.customer
    join public.profile customer_person
      on customer_person.id = customer.profile_id

    union all

    select
      'product-created:' || product.id::text,
      'product',
      'Added product',
      product.name || ' - ' || product.category,
      product.created_at
    from public.product

    union all

    select
      'product-updated:' || product.id::text,
      'product',
      'Updated product',
      product.name || ' is ' || case when product.is_active then 'active' else 'inactive' end || ' and ' || product.stock_status,
      product.updated_at
    from public.product
    where product.updated_at > product.created_at

    union all

    select
      'invoice-created:' || invoice.id::text,
      'invoice',
      'Created invoice',
      invoice.invoice_number || ' for order ' || left(invoice.order_id::text, 8),
      invoice.created_at
    from public.invoice

    union all

    select
      'invoice-updated:' || invoice.id::text,
      'invoice',
      'Updated invoice',
      invoice.invoice_number || ' is ' || invoice.status,
      invoice.updated_at
    from public.invoice
    where invoice.updated_at > invoice.created_at

    union all

    select
      'page-created:' || page.id::text,
      'content',
      'Created content page',
      page.title || ' (' || page.status || ')',
      page.created_at
    from public.page

    union all

    select
      'page-updated:' || page.id::text,
      'content',
      'Updated content page',
      page.title || ' is ' || page.status,
      page.updated_at
    from public.page
    where page.updated_at > page.created_at
  ),
  filtered as (
    select unified.*
    from unified
    cross join normalized
    where normalized.search_value is null
      or lower(unified.title || ' ' || unified.detail) like '%' || normalized.search_value || '%'
  ),
  counted as (
    select filtered.*, count(*) over () as total_rows
    from filtered
  ),
  paged as (
    select counted.*
    from counted
    cross join normalized
    order by counted.occurred_at desc, counted.id desc
    limit (select safe_page_size from normalized)
    offset (select (safe_page_number - 1) * safe_page_size from normalized)
  )
  select
    coalesce(
      jsonb_agg(to_jsonb(paged) - 'total_rows' order by paged.occurred_at desc, paged.id desc),
      '[]'::jsonb
    ) as records,
    coalesce(max(paged.total_rows), (select count(*) from filtered), 0)::bigint as total_rows
  from paged;
$function$;
