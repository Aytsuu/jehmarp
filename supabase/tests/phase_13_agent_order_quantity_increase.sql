begin;

-- Customer orders that outgrow their agent order: the agent order grows only by the overflow,
-- only after confirmation, recalculates its commission, and is recomputed at approval.
do $$
declare
  seeded_at timestamptz := '2026-12-05T00:00:00Z'::timestamptz;
  admin_user_id uuid := '13131313-0000-4000-8000-000000000001';
  agent_user_id uuid := '13131313-0000-4000-8000-000000000002';
  test_agent_id uuid := '13131313-0000-4000-8000-000000000003';
  test_customer_id uuid := '13131313-0000-4000-8000-000000000011';
  test_product_id uuid := '13131313-0000-4000-8000-000000000031';
  agent_order_id uuid := '13131313-0000-4000-8000-000000000020';
  agent_line_id uuid := '13131313-0000-4000-8000-000000000041';
  approved_child_id uuid := '13131313-0000-4000-8000-000000000101';
  pending_child_id uuid := '13131313-0000-4000-8000-000000000102';
  agent_line public.order_item;
  child_item public.order_item;
  raised boolean;
  history_count integer;
begin
  insert into auth.users (
    id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  )
  values
    (admin_user_id, 'authenticated', 'authenticated', 'phase13-admin@example.test',
     crypt('phase13-admin-password', gen_salt('bf')), seeded_at,
     '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, seeded_at, seeded_at),
    (agent_user_id, 'authenticated', 'authenticated', 'phase13-agent@example.test',
     crypt('phase13-agent-password', gen_salt('bf')), seeded_at,
     '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, seeded_at, seeded_at);

  insert into public.admin_role (user_id, role, status, created_at, updated_at)
  values (admin_user_id, 'admin', 'active', seeded_at, seeded_at);

  insert into public.profile (id, user_id, first_name, last_name, display_name, phone_number, email, address, created_at, updated_at)
  values
    (agent_user_id, agent_user_id, 'Phase', 'Thirteen Agent', 'Phase 13 Agent', '09171300002', 'phase13-agent@example.test', 'Agent Address', seeded_at, seeded_at),
    ('13131313-0000-4000-8000-000000000091', null, 'Phase', 'Thirteen Customer', 'Phase 13 Customer', '09171300011', null, 'Customer Address', seeded_at, seeded_at);

  insert into public.agent (id, user_id, profile_id, status, created_at, updated_at)
  values (test_agent_id, agent_user_id, agent_user_id, 'active', seeded_at, seeded_at);

  insert into public.customer (id, profile_id, assigned_agent_id, created_at, updated_at)
  values (test_customer_id, '13131313-0000-4000-8000-000000000091', test_agent_id, seeded_at, seeded_at);

  insert into public.product (
    id, name, category, unit_label, default_price, reseller_price,
    agent_commission_type, agent_commission_value, stock_status, is_active
  )
  values (test_product_id, 'Phase 13 Product', 'pork', 'kg', 300, 280, 'value', 20, 'in_stock', true);

  insert into public."order" (id, order_kind, agent_id, source, order_status, payment_status, submitted_by)
  values (agent_order_id, 'distribution', test_agent_id, 'agent_submitted', 'processing', 'unpaid', agent_user_id);

  insert into public.order_item (id, order_id, product_id, partial_quantity, final_quantity, order_kind, agent_commission_amount)
  values (agent_line_id, agent_order_id, test_product_id, 5, 5, 'distribution', 55);

  insert into public."order" (
    id, order_kind, customer_id, agent_id, parent_order_id, source, order_status, payment_status,
    submitted_by, approved_by, approved_at
  )
  values
    (approved_child_id, 'customer', test_customer_id, test_agent_id, agent_order_id, 'admin_manual', 'processing', 'unpaid',
     admin_user_id, admin_user_id, seeded_at),
    (pending_child_id, 'customer', test_customer_id, test_agent_id, agent_order_id, 'agent_submitted', 'pending', 'unpaid',
     agent_user_id, null, null);

  insert into public.order_item (order_id, product_id, partial_quantity, final_quantity, order_kind)
  values (approved_child_id, test_product_id, 5, 5, 'customer');

  perform set_config('request.jwt.claim.sub', admin_user_id::text, true);

  -- 1. Outgrowing the agent order without confirmation is refused.
  raised := false;
  begin
    perform public.set_customer_order_item_quantity(approved_child_id, test_product_id, 6, false, null);
  exception when others then
    raised := sqlerrm = 'Confirm the agent order quantity increase before saving this customer order.';
  end;

  if not raised then
    raise exception 'Expected an unconfirmed agent order increase to be refused';
  end if;

  -- 2. Confirmed: 5 -> 6 (only the overflow), commission recalculated (manual 55 replaced).
  perform public.set_customer_order_item_quantity(approved_child_id, test_product_id, 6, true, null);
  select * into agent_line from public.order_item where id = agent_line_id;

  if agent_line.partial_quantity <> 6 or agent_line.agent_commission_amount <> 120 then
    raise exception 'Expected agent order 6 kg with commission 120, got %', to_jsonb(agent_line);
  end if;

  -- 3. 6 -> 7 grows it again by the overflow only.
  perform public.set_customer_order_item_quantity(approved_child_id, test_product_id, 7, true, null);
  select * into agent_line from public.order_item where id = agent_line_id;

  if agent_line.partial_quantity <> 7 or agent_line.agent_commission_amount <> 140 then
    raise exception 'Expected agent order 7 kg with commission 140, got %', to_jsonb(agent_line);
  end if;

  -- 4. Lowering the customer order never lowers the agent order and needs no confirmation.
  perform public.set_customer_order_item_quantity(approved_child_id, test_product_id, 4, false, null);
  select * into agent_line from public.order_item where id = agent_line_id;

  if agent_line.partial_quantity <> 7 then
    raise exception 'Expected agent order to stay at 7 kg, got %', agent_line.partial_quantity;
  end if;

  -- 5. Pending customer order: the increase waits for approval (agent order unchanged).
  raised := false;
  begin
    perform public.set_customer_order_item_quantity(pending_child_id, test_product_id, 5, false, null);
  exception when others then
    raised := sqlerrm = 'Confirm the agent order quantity increase before saving this customer order.';
  end;

  if not raised then
    raise exception 'Expected an unconfirmed pending increase to be refused';
  end if;

  perform public.set_customer_order_item_quantity(pending_child_id, test_product_id, 5, true, 'Pending pieces');
  select * into child_item from public.order_item where order_id = pending_child_id and product_id = test_product_id;
  select * into agent_line from public.order_item where id = agent_line_id;

  if child_item.partial_quantity <> 5
    or child_item.agent_order_quantity_increase <> 2
    or child_item.order_kind <> 'customer'
    or child_item.add_details is distinct from 'Pending pieces'
    or agent_line.partial_quantity <> 7 then
    raise exception 'Expected pending item 5 kg storing +2 and agent order still 7 kg, got % / %',
      to_jsonb(child_item), to_jsonb(agent_line);
  end if;

  -- 6. Meanwhile the approved order grows within the agent order (4 -> 6 fits 7).
  perform public.set_customer_order_item_quantity(approved_child_id, test_product_id, 6, false, null);

  -- 7. Approval recomputes: approved 6 + 5 = 11, not the stored 7 + 2 = 9.
  update public."order"
  set order_status = 'processing', approved_by = admin_user_id, approved_at = seeded_at
  where id = pending_child_id;

  select * into agent_line from public.order_item where id = agent_line_id;
  select * into child_item from public.order_item where order_id = pending_child_id and product_id = test_product_id;

  if agent_line.partial_quantity <> 11 or agent_line.agent_commission_amount <> 220 or child_item.agent_order_quantity_increase <> 0 then
    raise exception 'Expected approval to grow the agent order to 11 kg (commission 220), got % / %',
      to_jsonb(agent_line), to_jsonb(child_item);
  end if;

  -- 8. Paid or closed customer orders cannot grow the agent order.
  update public."order" set order_status = 'closed' where id = approved_child_id;

  raised := false;
  begin
    perform public.set_customer_order_item_quantity(approved_child_id, test_product_id, 20, true, null);
  exception when others then
    raised := sqlerrm = 'Paid or closed customer orders cannot increase their agent order quantity.';
  end;

  if not raised then
    raise exception 'Expected a closed customer order increase to be refused';
  end if;

  -- 9. Editing the agent order line directly recalculates its commission too.
  perform public.update_agent_order_item_quantity(agent_line_id, 15);
  select * into agent_line from public.order_item where id = agent_line_id;

  if agent_line.partial_quantity <> 15 or agent_line.agent_commission_amount <> 300 then
    raise exception 'Expected agent order 15 kg with commission 300, got %', to_jsonb(agent_line);
  end if;

  -- 10. Every agent order growth leaves a quantity history row.
  select count(*) into history_count
  from public.order_item_quantity_history
  where order_item_quantity_history.order_item_id = agent_line_id
    and order_item_quantity_history.from_quantity = 5
    and order_item_quantity_history.to_quantity = 6;

  if history_count <> 1 then
    raise exception 'Expected one 5 -> 6 kg history row for the agent order, got %', history_count;
  end if;

  -- Non-admins cannot use the RPC.
  perform set_config('request.jwt.claim.sub', agent_user_id::text, true);
  raised := false;
  begin
    perform public.set_customer_order_item_quantity(pending_child_id, test_product_id, 1, true, null);
  exception when others then
    raised := sqlerrm = 'Only admins can update customer order products.';
  end;

  if not raised then
    raise exception 'Expected non-admins to be refused';
  end if;
end $$;

rollback;
