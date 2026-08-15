-- Persistent, auditable commission claims for logged sales.
-- Existing purchase rows continue to record who originally logged each sale.

create table if not exists public.claim_commission_settings (
  id boolean primary key default true check (id),
  working_hours numeric(5,2) not null default 25
    check (working_hours between 0 and 100),
  workshop_materials numeric(5,2) not null default 45
    check (workshop_materials between 0 and 100),
  own_materials numeric(5,2) not null default 75
    check (own_materials between 0 and 100),
  updated_at timestamptz not null default now()
);

insert into public.claim_commission_settings (
  id, working_hours, workshop_materials, own_materials
) values (true, 25, 45, 75)
on conflict (id) do nothing;

create table if not exists public.sale_claim_requests (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases(id) on delete cascade,
  requested_by uuid not null references public.employees(id) on delete restrict,
  context text not null check (context in (
    'working_hours',
    'workshop_materials',
    'own_materials'
  )),
  commission_rate numeric(5,2) not null
    check (commission_rate between 0 and 100),
  commission_amount numeric(12,2) not null
    check (commission_amount >= 0),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  reviewed_by uuid references public.admins(id) on delete set null,
  reviewed_at timestamptz
);

create index if not exists sale_claim_requests_requested_by_idx
  on public.sale_claim_requests (requested_by);

create index if not exists sale_claim_requests_reviewed_by_idx
  on public.sale_claim_requests (reviewed_by);

create index if not exists sale_claim_requests_pending_created_idx
  on public.sale_claim_requests (created_at desc)
  where status = 'pending';

create unique index if not exists sale_claim_requests_one_active_per_sale_idx
  on public.sale_claim_requests (purchase_id)
  where status in ('pending', 'approved');

alter table public.claim_commission_settings enable row level security;
alter table public.sale_claim_requests enable row level security;

revoke all on table public.claim_commission_settings from public, anon, authenticated;
revoke all on table public.sale_claim_requests from public, anon, authenticated;

create or replace function public.app_rpc5(
  p_secret text,
  p_action text,
  p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expected_secret text;
  v_claim_id uuid;
  v_purchase record;
  v_settings public.claim_commission_settings%rowtype;
  v_rate numeric(5,2);
  v_working numeric(5,2);
  v_workshop numeric(5,2);
  v_own numeric(5,2);
begin
  select value
  into v_expected_secret
  from public.app_runtime_settings
  where key = 'rpc_secret_sha256';

  if v_expected_secret is null
    or encode(extensions.digest(coalesce(p_secret, ''), 'sha256'), 'hex') <> v_expected_secret
  then
    raise exception 'Invalid RPC secret' using errcode = '28000';
  end if;

  if p_action = 'get_claim_settings' then
    select * into v_settings
    from public.claim_commission_settings
    where id = true;

    return jsonb_build_object(
      'working_hours', v_settings.working_hours,
      'workshop_materials', v_settings.workshop_materials,
      'own_materials', v_settings.own_materials
    );
  end if;

  if p_action = 'set_claim_settings' then
    begin
      v_working := (p_payload->>'working_hours')::numeric;
      v_workshop := (p_payload->>'workshop_materials')::numeric;
      v_own := (p_payload->>'own_materials')::numeric;
    exception when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'Commission percentages must be between 0 and 100.' using errcode = '22023';
    end;

    if v_working is null or v_working not between 0 and 100
      or v_workshop is null or v_workshop not between 0 and 100
      or v_own is null or v_own not between 0 and 100
    then
      raise exception 'Commission percentages must be between 0 and 100.' using errcode = '22023';
    end if;

    update public.claim_commission_settings
    set working_hours = v_working,
        workshop_materials = v_workshop,
        own_materials = v_own,
        updated_at = now()
    where id = true
    returning * into v_settings;

    return jsonb_build_object(
      'working_hours', v_settings.working_hours,
      'workshop_materials', v_settings.workshop_materials,
      'own_materials', v_settings.own_materials
    );
  end if;

  if p_action = 'create_claim_request' then
    if coalesce(p_payload->>'context', '') not in (
      'working_hours',
      'workshop_materials',
      'own_materials'
    ) then
      raise exception 'Choose one claim option.' using errcode = '22023';
    end if;

    select p.id, p.price, p.quantity
    into v_purchase
    from public.purchases p
    where p.id = (p_payload->>'purchase_id')::uuid;

    if not found then
      raise exception 'Sale not found.' using errcode = 'P0002';
    end if;

    select * into v_settings
    from public.claim_commission_settings
    where id = true;

    v_rate := case p_payload->>'context'
      when 'working_hours' then v_settings.working_hours
      when 'workshop_materials' then v_settings.workshop_materials
      when 'own_materials' then v_settings.own_materials
    end;

    insert into public.sale_claim_requests (
      purchase_id,
      requested_by,
      context,
      commission_rate,
      commission_amount
    ) values (
      v_purchase.id,
      (p_payload->>'requested_by')::uuid,
      p_payload->>'context',
      v_rate,
      round((v_purchase.price::numeric * v_purchase.quantity::numeric) * v_rate / 100, 2)
    )
    returning id into v_claim_id;

    return (
      select jsonb_build_object(
        'id', cr.id,
        'purchase_id', cr.purchase_id,
        'requested_by_id', cr.requested_by,
        'requested_by', concat_ws(' ', requester.first_name, requester.last_name),
        'context', cr.context,
        'status', cr.status,
        'commission_rate', cr.commission_rate,
        'commission_amount', cr.commission_amount,
        'created_at', cr.created_at,
        'reviewed_at', cr.reviewed_at,
        'photo_url', sale.photo_url,
        'category', sale.category,
        'price', sale.price,
        'quantity', sale.quantity,
        'sale_created_at', sale.created_at,
        'maker', maker.name,
        'logged_by_id', sale.employee_id,
        'logged_by', concat_ws(' ', logger.first_name, logger.last_name)
      )
      from public.sale_claim_requests cr
      join public.purchases sale on sale.id = cr.purchase_id
      join public.employees requester on requester.id = cr.requested_by
      join public.employees logger on logger.id = sale.employee_id
      left join public.makers maker on maker.id = sale.maker_id
      where cr.id = v_claim_id
    );
  end if;

  if p_action = 'list_employee_claim_requests' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', cr.id,
        'purchase_id', cr.purchase_id,
        'requested_by_id', cr.requested_by,
        'requested_by', concat_ws(' ', requester.first_name, requester.last_name),
        'context', cr.context,
        'status', cr.status,
        'commission_rate', cr.commission_rate,
        'commission_amount', cr.commission_amount,
        'created_at', cr.created_at,
        'reviewed_at', cr.reviewed_at,
        'category', sale.category,
        'price', sale.price,
        'quantity', sale.quantity
      ) order by cr.created_at desc)
      from public.sale_claim_requests cr
      join public.purchases sale on sale.id = cr.purchase_id
      join public.employees requester on requester.id = cr.requested_by
      where cr.requested_by = (p_payload->>'requested_by')::uuid
        and cr.status in ('pending', 'approved')
    ), '[]'::jsonb);
  end if;

  if p_action = 'list_pending_claim_requests' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', cr.id,
        'purchase_id', cr.purchase_id,
        'requested_by_id', cr.requested_by,
        'requested_by', concat_ws(' ', requester.first_name, requester.last_name),
        'context', cr.context,
        'status', cr.status,
        'commission_rate', cr.commission_rate,
        'commission_amount', cr.commission_amount,
        'created_at', cr.created_at,
        'photo_url', sale.photo_url,
        'category', sale.category,
        'price', sale.price,
        'quantity', sale.quantity,
        'sale_created_at', sale.created_at,
        'maker', maker.name,
        'logged_by_id', sale.employee_id,
        'logged_by', concat_ws(' ', logger.first_name, logger.last_name)
      ) order by cr.created_at asc)
      from public.sale_claim_requests cr
      join public.purchases sale on sale.id = cr.purchase_id
      join public.employees requester on requester.id = cr.requested_by
      join public.employees logger on logger.id = sale.employee_id
      left join public.makers maker on maker.id = sale.maker_id
      where cr.status = 'pending'
    ), '[]'::jsonb);
  end if;

  if p_action = 'approve_claim_request' then
    update public.sale_claim_requests
    set status = 'approved',
        reviewed_by = (p_payload->>'reviewed_by')::uuid,
        reviewed_at = now()
    where id = (p_payload->>'id')::uuid
      and status = 'pending'
    returning id into v_claim_id;

    if not found then
      raise exception 'Claim request is no longer pending.' using errcode = '22023';
    end if;

    return (
      select jsonb_build_object(
        'id', cr.id,
        'purchase_id', cr.purchase_id,
        'status', cr.status,
        'commission_rate', cr.commission_rate,
        'commission_amount', cr.commission_amount,
        'reviewed_at', cr.reviewed_at
      )
      from public.sale_claim_requests cr
      where cr.id = v_claim_id
    );
  end if;

  if p_action = 'reject_claim_request' then
    update public.sale_claim_requests
    set status = 'rejected',
        reviewed_by = (p_payload->>'reviewed_by')::uuid,
        reviewed_at = now()
    where id = (p_payload->>'id')::uuid
      and status = 'pending'
    returning id into v_claim_id;

    if not found then
      raise exception 'Claim request is no longer pending.' using errcode = '22023';
    end if;

    return (
      select jsonb_build_object(
        'id', cr.id,
        'purchase_id', cr.purchase_id,
        'status', cr.status,
        'reviewed_at', cr.reviewed_at
      )
      from public.sale_claim_requests cr
      where cr.id = v_claim_id
    );
  end if;

  raise exception 'Unknown RPC action: %', p_action using errcode = '22023';
end;
$$;

revoke execute on function public.app_rpc5(text, text, jsonb) from public, authenticated;
grant execute on function public.app_rpc5(text, text, jsonb) to anon;
