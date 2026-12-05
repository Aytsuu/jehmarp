begin;

-- Guest shop orders must store a required release date and time, the same as admin-created
-- customer orders: Asia/Manila, on public.order.release_date.
do $$
declare
  test_product_id uuid;
  test_order_id uuid;
  stored_release_date timestamptz;
  raised boolean;
begin
  insert into public.product (
    name, category, unit_label, default_price, reseller_price, stock_status, is_active
  )
  values (
    'Phase 14 Public Product', 'chicken', 'kg', 150, 120, 'in_stock', true
  )
  returning id into test_product_id;

  raised := false;
  begin
    perform public.submit_guest_order(
      jsonb_build_object(
        'firstName', 'Guest',
        'lastName', 'Buyer',
        'phoneNumber', '09170000000',
        'address', 'Temporary public order address'
      ),
      jsonb_build_array(
        jsonb_build_object('productId', test_product_id, 'quantity', 1)
      )
    );
  exception when others then
    raised := sqlerrm = 'Release date is required.';
  end;

  if not raised then
    raise exception 'Expected submit_guest_order to require a release date';
  end if;

  raised := false;
  begin
    perform public.submit_guest_order(
      jsonb_build_object(
        'firstName', 'Guest',
        'lastName', 'Buyer',
        'phoneNumber', '09170000000',
        'address', 'Temporary public order address',
        'releaseDate', '2026-12-18'
      ),
      jsonb_build_array(
        jsonb_build_object('productId', test_product_id, 'quantity', 1)
      )
    );
  exception when others then
    raised := sqlerrm = 'Release time is required.';
  end;

  if not raised then
    raise exception 'Expected submit_guest_order to require a release time';
  end if;

  select public.submit_guest_order(
    jsonb_build_object(
      'firstName', 'Guest',
      'lastName', 'Buyer',
      'phoneNumber', '09170000000',
      'email', 'guest@example.com',
      'address', 'Temporary public order address',
      'releaseDate', '2026-12-18',
      'releaseTime', '09:30'
    ),
    jsonb_build_array(
      jsonb_build_object(
        'productId', test_product_id,
        'quantity', 2,
        'addDetails', 'Cut into portions'
      )
    )
  )
  into test_order_id;

  select release_date
  into stored_release_date
  from public."order"
  where id = test_order_id
    and source = 'guest_shop';

  if stored_release_date is distinct from ('2026-12-18T09:30:00'::timestamp at time zone 'Asia/Manila') then
    raise exception 'Expected release_date 2026-12-18 09:30 Asia/Manila, got %', stored_release_date;
  end if;
end $$;

rollback;
