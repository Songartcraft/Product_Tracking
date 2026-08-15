-- Admin reporting for approved commission allocations and POS payments.
-- The approved sale_claim_requests row remains the authoritative allocation.

alter table public.purchases
  drop constraint purchases_payment_check;

alter table public.purchases
  add constraint purchases_payment_check
  check (payment in ('POS', 'Cash', 'Online'));

create or replace function public.app_rpc6(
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

  if p_action = 'list_approved_claim_allocations' then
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
        'photo_url', sale.photo_url,
        'category', sale.category,
        'price', sale.price,
        'quantity', sale.quantity,
        'sale_total', round(sale.price::numeric * sale.quantity::numeric, 2),
        'payment', sale.payment,
        'sale_created_at', sale.created_at,
        'maker', maker.name,
        'logged_by_id', sale.employee_id,
        'logged_by', concat_ws(' ', logger.first_name, logger.last_name)
      ) order by cr.reviewed_at desc, cr.created_at desc)
      from public.sale_claim_requests cr
      join public.purchases sale on sale.id = cr.purchase_id
      join public.employees requester on requester.id = cr.requested_by
      join public.employees logger on logger.id = sale.employee_id
      left join public.makers maker on maker.id = sale.maker_id
      where cr.status = 'approved'
    ), '[]'::jsonb);
  end if;

  raise exception 'Unknown RPC action: %', p_action using errcode = '22023';
end;
$$;

revoke execute on function public.app_rpc6(text, text, jsonb) from public, authenticated;
grant execute on function public.app_rpc6(text, text, jsonb) to anon;
