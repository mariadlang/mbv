-- Run against a disposable migrated Supabase database. All fixtures roll back.
begin;
do $$
declare
  signup_id uuid := gen_random_uuid();
  expired_id uuid := gen_random_uuid();
  paid_id uuid := gen_random_uuid();
  start_at timestamptz := statement_timestamp() - interval '1 hour';
  paid_subscription uuid := gen_random_uuid();
  access_row record;
begin
  insert into auth.users(id,email,created_at,email_confirmed_at) values
    (signup_id,'trial-'||signup_id||'@example.invalid',start_at,null),
    (expired_id,'trial-'||expired_id||'@example.invalid',start_at - interval '31 days',start_at),
    (paid_id,'trial-'||paid_id||'@example.invalid',start_at,start_at);
  perform set_config('request.jwt.claim.sub', signup_id::text, true);
  begin
    perform * from public.ensure_user_access();
    raise exception 'Unverified email was accepted';
  exception when others then
    if sqlerrm <> 'VERIFIED_EMAIL_REQUIRED' then raise; end if;
  end;
  update auth.users set email_confirmed_at=start_at where id=signup_id;
  for attempt in 1..2 loop
    select * into strict access_row from public.ensure_user_access();
    if access_row.access_status is distinct from 'trial_active' or access_row.campaign_key is distinct from 'signup-30-v1'
      or access_row.eligibility_status is distinct from 'activated' or access_row.trial_started_at is distinct from start_at or access_row.trial_ends_at is distinct from start_at + interval '30 days'
      or access_row.subscription_status is distinct from 'none' then raise exception 'Signup trial invalid'; end if;
  end loop;
  if (select count(*) from public.commercial_trial_grants where user_id=signup_id) <> 1 or
    exists(select 1 from public.billing_subscriptions where user_id in (signup_id,expired_id,paid_id))
    then raise exception 'Duplicate grant or unsolicited billing'; end if;
  perform set_config('request.jwt.claim.sub',expired_id::text,true);
  select * into strict access_row from public.ensure_user_access();
  if access_row.access_status is distinct from 'trial_expired' or access_row.premium_source is not null
    then raise exception 'Expired trial still has Premium'; end if;
  insert into public.billing_subscriptions(id,user_id,provider,provider_subscription_id,plan_interval,status,amount_minor,currency,current_period_end,provider_updated_at)
    values(paid_subscription,paid_id,'mercado_pago',paid_subscription::text,'monthly','active',299,'USD',start_at + interval '1 month',start_at);
  insert into public.billing_payments(user_id,subscription_id,provider,provider_payment_id,status,amount_minor,currency,paid_at,provider_updated_at)
    values(paid_id,paid_subscription,'mercado_pago',paid_subscription::text,'approved',299,'USD',start_at,start_at);
  perform set_config('request.jwt.claim.sub',paid_id::text,true);
  select * into strict access_row from public.ensure_user_access();
  if access_row.access_status is distinct from 'paid_monthly' or access_row.premium_source is distinct from 'paid_subscription'
    then raise exception 'Trial overrode paid subscription'; end if;
  update public.profiles set access_status='blocked' where user_id=signup_id;
  perform set_config('request.jwt.claim.sub',signup_id::text,true);
  select * into strict access_row from public.ensure_user_access();
  if access_row.access_status is distinct from 'blocked' then raise exception 'Blocked profile reopened'; end if;
end $$;
rollback;
