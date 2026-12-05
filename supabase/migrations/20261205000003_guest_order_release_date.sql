-- migration-phase: expand
-- owner: platform
-- lock-impact: low
-- backfill: none
-- compatible-with: worker >= 2026.08.0
-- forward-repair: supabase/migrations/20261205000003_guest_order_release_date.sql

-- Expand path: additive-only. Replaces the submit_guest_order body with the same
-- signature. No table, column, policy or argument list is dropped, renamed or rewritten.
--
-- The public shop guest order form now requires a release date and time, the same as the
-- admin create-order form. Persist them on order.release_date in Asia/Manila so the admin
-- customer-order page can show the Release field for guest_shop orders too.

create or replace function public.submit_guest_order(customer_payload jsonb, item_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  inserted_customer_id uuid;
  inserted_order_id uuid;
  item jsonb;
  item_product_id uuid;
  item_quantity numeric;
  item_details text;
  requested_release_date timestamptz;
begin
  if nullif(trim(customer_payload ->> 'firstName'), '') is null then
    raise exception 'First name is required.';
  end if;

  if nullif(trim(customer_payload ->> 'lastName'), '') is null then
    raise exception 'Last name is required.';
  end if;

  if nullif(trim(customer_payload ->> 'phoneNumber'), '') is null then
    raise exception 'Phone number is required.';
  end if;

  if nullif(trim(customer_payload ->> 'address'), '') is null then
    raise exception 'Delivery address is required.';
  end if;

  if nullif(trim(customer_payload ->> 'releaseDate'), '') is null then
    raise exception 'Release date is required.';
  end if;

  if nullif(trim(customer_payload ->> 'releaseTime'), '') is null then
    raise exception 'Release time is required.';
  end if;

  requested_release_date := private.parse_schedule_timestamp(
    coalesce(customer_payload ->> 'releaseDate', ''),
    customer_payload ->> 'releaseTime'
  );

  if requested_release_date is null then
    raise exception 'Release date is required.';
  end if;

  if jsonb_typeof(item_payload) <> 'array' or jsonb_array_length(item_payload) = 0 then
    raise exception 'At least one order item is required.';
  end if;

  inserted_customer_id := private.create_customer_with_profile(
    trim(customer_payload ->> 'firstName'),
    trim(customer_payload ->> 'lastName'),
    trim(customer_payload ->> 'phoneNumber'),
    nullif(trim(customer_payload ->> 'email'), ''),
    trim(customer_payload ->> 'address')
  );

  insert into public."order" (
    customer_id,
    source,
    order_status,
    payment_status,
    order_kind,
    release_date
  )
  values (
    inserted_customer_id,
    'guest_shop',
    'pending',
    'unpaid',
    'customer',
    requested_release_date
  )
  returning id into inserted_order_id;

  for item in select value from jsonb_array_elements(item_payload)
  loop
    item_product_id := nullif(trim(item ->> 'productId'), '')::uuid;
    item_quantity := nullif(trim(item ->> 'quantity'), '')::numeric;
    item_details := nullif(trim(item ->> 'addDetails'), '');

    if item_product_id is null then
      raise exception 'Product id is required for every order item.';
    end if;

    if item_quantity is null or item_quantity <= 0 then
      raise exception 'Order item quantity must be greater than zero.';
    end if;

    if not exists (
      select 1
      from public.product
      where id = item_product_id
        and is_active = true
    ) then
      raise exception 'Product % is not available for public ordering.', item_product_id;
    end if;

    insert into public.order_item (
      order_id,
      product_id,
      partial_quantity,
      final_quantity,
      add_details,
      order_kind,
      unit_price,
      price_type,
      agent_commission_amount
    )
    select
      inserted_order_id,
      item_product_id,
      item_quantity,
      item_quantity,
      item_details,
      'customer',
      case
        when customer_row.is_reseller then product_row.reseller_price
        else product_row.default_price
      end,
      case
        when customer_row.is_reseller then 'reseller'::text
        else 'retail'::text
      end,
      0
    from public.product product_row
    cross join public.customer customer_row
    where product_row.id = item_product_id
      and customer_row.id = inserted_customer_id
      and product_row.default_price is not null
      and product_row.reseller_price is not null;

    if not found then
      raise exception 'Product % does not have valid prices for order item pricing.', item_product_id;
    end if;
  end loop;

  if not exists (
    select 1
    from public.order_item
    where order_id = inserted_order_id
      and order_kind in ('customer', 'personal')
  ) then
    raise exception 'At least one valid order item is required.';
  end if;

  return inserted_order_id;
exception
  when invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format then
    raise exception 'Order payload contains an invalid product id, quantity, or release date.';
end;
$$;
