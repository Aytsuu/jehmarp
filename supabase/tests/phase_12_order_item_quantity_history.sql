begin;

-- Changing an order product quantity must leave a "who changed which product from X to Y"
-- trail that admin Activity can show.
do $$
declare
  seeded_at timestamptz := '2026-12-05T00:00:00Z'::timestamptz;
  agent_user_id uuid := '12121212-0000-4000-8000-000000000001';
  agent_profile_id uuid;
  target_product_id uuid := '12121212-0000-4000-8000-000000000031';
  distribution_order_id uuid := '12121212-0000-4000-8000-000000000020';
  target_item_id uuid := '12121212-0000-4000-8000-000000000041';
  history_count integer;
  history_row public.order_item_quantity_history;
  activity jsonb;
begin
  insert into auth.users (
    id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  )
  values (
    agent_user_id, 'authenticated', 'authenticated', 'phase12-agent@example.test',
    crypt('phase12-password', gen_salt('bf')), seeded_at,
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, seeded_at, seeded_at
  );

  insert into public.profile (id, user_id, first_name, last_name, display_name, phone_number, created_at, updated_at)
  values (agent_user_id, agent_user_id, 'Phase', 'Twelve', 'Phase 12 Test Agent', '09171200001', seeded_at, seeded_at);

  insert into public.agent (user_id, profile_id, status, created_at, updated_at)
  values (agent_user_id, agent_user_id, 'active', seeded_at, seeded_at)
  returning id into agent_profile_id;

  insert into public.product (
    id, name, category, unit_label, default_price, reseller_price,
    agent_commission_type, agent_commission_value, stock_status, is_active
  )
  values (target_product_id, 'Phase 12 Product', 'pork', 'kg', 300, 280, 'value', 20, 'in_stock', true);

  insert into public."order" (id, order_kind, agent_id, source, order_status, payment_status, submitted_by)
  values (distribution_order_id, 'distribution', agent_profile_id, 'agent_submitted', 'pending_order', 'unpaid', agent_user_id);

  insert into public.order_item (id, order_id, product_id, partial_quantity, final_quantity, order_kind, unit_price, price_type)
  values (target_item_id, distribution_order_id, target_product_id, 10, 10, 'distribution', null, null);

  select count(*) into history_count
  from public.order_item_quantity_history
  where order_item_quantity_history.order_item_id = target_item_id;

  if history_count <> 0 then
    raise exception 'Expected inserting an order item to record no quantity change, got % rows', history_count;
  end if;

  perform set_config('request.jwt.claim.sub', agent_user_id::text, true);

  update public.order_item
  set partial_quantity = 12.5
  where id = target_item_id;

  -- Saving the same quantity again is not a change.
  update public.order_item
  set partial_quantity = 12.5
  where id = target_item_id;

  select count(*) into history_count
  from public.order_item_quantity_history
  where order_item_quantity_history.order_item_id = target_item_id;

  if history_count <> 1 then
    raise exception 'Expected exactly one quantity change row, got %', history_count;
  end if;

  select * into history_row
  from public.order_item_quantity_history
  where order_item_quantity_history.order_item_id = target_item_id;

  if history_row.order_id <> distribution_order_id
    or history_row.from_quantity <> 10
    or history_row.to_quantity <> 12.5
    or history_row.changed_by is distinct from agent_user_id
    or history_row.changed_by_name is distinct from 'Phase 12 Test Agent'
    or history_row.product_name is distinct from 'Phase 12 Product'
    or history_row.unit_label is distinct from 'kg'
    or history_row.order_kind is distinct from 'distribution' then
    raise exception 'Unexpected quantity change row: %', to_jsonb(history_row);
  end if;

  select records into activity
  from public.list_admin_activity_rows('Phase 12 Product', 1, 10);

  if not exists (
    select 1
    from jsonb_array_elements(activity) as activity_row
    where activity_row->>'title' = 'Updated product quantity'
      and activity_row->>'category' = 'order'
      and activity_row->>'detail' = 'Phase 12 Test Agent changed Phase 12 Product on Order-121212 from 10 kg to 12.5 kg'
  ) then
    raise exception 'Expected admin activity to list the quantity change, got %', activity;
  end if;
end $$;

rollback;
