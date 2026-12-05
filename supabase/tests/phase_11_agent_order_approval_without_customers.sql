begin;

-- Admin approval of an agent order with no linked customers moves it from
-- pending_order to pending_customers. Linking the first customer order afterwards must
-- move it to processing (never back to pending_order).
do $$
declare
  seeded_at timestamptz := '2026-12-05T00:00:00Z'::timestamptz;
  agent_user_id uuid := '11111111-0000-4000-8000-000000000001';
  agent_profile_id uuid;
  customer_id uuid := '11111111-0000-4000-8000-000000000011';
  distribution_order_id uuid := '11111111-0000-4000-8000-000000000020';
  customer_order_id uuid := '11111111-0000-4000-8000-000000000021';
  text_result text;
begin
  if not private.is_valid_distribution_order_status_transition('pending_order', 'pending_customers') then
    raise exception 'Expected pending_order -> pending_customers to be a valid distribution transition.';
  end if;

  if private.is_valid_distribution_order_status_transition('pending_order', 'pending')
    or private.is_valid_distribution_order_status_transition('closed', 'pending_customers') then
    raise exception 'Expected unrelated distribution transitions to stay invalid.';
  end if;

  insert into auth.users (
    id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  )
  values (
    agent_user_id, 'authenticated', 'authenticated', 'phase11-agent@example.test',
    crypt('phase11-password', gen_salt('bf')), seeded_at,
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, seeded_at, seeded_at
  );

  insert into public.profile (id, user_id, first_name, last_name, display_name, phone_number, created_at, updated_at)
  values (agent_user_id, agent_user_id, 'Phase', 'Eleven', 'Phase 11 Test Agent', '09171100001', seeded_at, seeded_at);

  insert into public.agent (user_id, profile_id, status, created_at, updated_at)
  values (agent_user_id, agent_user_id, 'active', seeded_at, seeded_at)
  returning id into agent_profile_id;

  insert into public.profile (id, first_name, last_name, phone_number, address, created_at, updated_at)
  values ('11111111-0000-4000-8000-000000000091', 'Phase', 'Customer', '09171100002', 'Phase 11 Address', seeded_at, seeded_at);

  insert into public.customer (id, profile_id, assigned_agent_id)
  values (customer_id, '11111111-0000-4000-8000-000000000091', agent_profile_id);

  insert into public."order" (id, order_kind, agent_id, source, order_status, payment_status, submitted_by)
  values (distribution_order_id, 'distribution', agent_profile_id, 'agent_submitted', 'pending_order', 'unpaid', agent_user_id);

  -- Same update the admin approve action issues when there are no linked customer orders.
  update public."order"
  set order_status = 'pending_customers'
  where id = distribution_order_id
    and order_kind = 'distribution'
    and order_status = 'pending_order';

  select order_status into text_result
  from public."order"
  where id = distribution_order_id;

  if text_result <> 'pending_customers' then
    raise exception 'Expected approved agent order without customers to be pending_customers, got %', text_result;
  end if;

  insert into public."order" (
    id, order_kind, customer_id, agent_id, parent_order_id, source, order_status, payment_status, submitted_by
  )
  values (
    customer_order_id, 'customer', customer_id, agent_profile_id, distribution_order_id,
    'agent_submitted', 'processing', 'unpaid', agent_user_id
  );

  select order_status into text_result
  from public."order"
  where id = distribution_order_id;

  if text_result <> 'processing' then
    raise exception 'Expected approved agent order to become processing after its first customer order is linked, got %', text_result;
  end if;
end $$;

rollback;