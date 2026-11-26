-- New accounts start a single 30-day trial. Existing grants, subscribers and waitlist entries are preserved.
begin;

insert into public.commercial_campaigns(campaign_key,required_consecutive_days,trial_days,active)
values ('signup-30-v1',1,30,true) on conflict (campaign_key) do nothing;
update public.commercial_campaigns set active=false where campaign_key='consistency-30-v1';
update public.launch_access_campaigns set registration_enabled=false, newsletter_registration_enabled=false,
  updated_at=statement_timestamp() where campaign_key='launch-20-v1';

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path=public,pg_temp
as $$
declare
  started timestamptz := coalesce(new.created_at, statement_timestamp());
  signup_day date := (started at time zone 'UTC')::date;
begin
  insert into public.profiles(user_id,email,display_name,role,access_status,subscription_status,trial_started_at,trial_ends_at)
  values(
    new.id,
    coalesce(new.email,''),
    coalesce(new.raw_user_meta_data->>'full_name',split_part(coalesce(new.email,''),'@',1)),
    'user','trial_active','none',started,started + interval '30 days'
  ) on conflict(user_id) do nothing;
  -- Only an actual signup receives this grant, once, independently of login or mailbox confirmation.
  if found then
    insert into public.commercial_campaign_progress(user_id,campaign_key,fixed_timezone,first_recorded_at,updated_at)
    values (new.id,'signup-30-v1','UTC',started,started);
    insert into public.commercial_trial_eligibility(user_id,campaign_key,status,qualified_period_started_on,qualified_period_ended_on,qualified_at,activated_at)
    values (new.id,'signup-30-v1','activated',signup_day,signup_day,started,started);
    insert into public.commercial_trial_grants(user_id,campaign_key,activated_by,activation_reason,trial_started_at,trial_ends_at)
    values (new.id,'signup-30-v1',new.id,'account_created',started,started + interval '30 days');
  end if;
  insert into public.marketing_preferences(user_id,email_marketing_consent,consent_source)
  values(new.id,false,'account_created') on conflict(user_id) do nothing;
  return new;
end;
$$;

create or replace function public.ensure_user_access()
returns table(
  user_id uuid,
  email text,
  display_name text,
  role text,
  access_status text,
  subscription_status text,
  trial_started_at timestamptz,
  trial_ends_at timestamptz,
  server_now timestamptz,
  eligibility_status text,
  plan_interval text,
  premium_source text,
  campaign_key text,
  current_streak_days integer,
  eligible_at timestamptz,
  current_period_starts_at timestamptz,
  current_period_ends_at timestamptz,
  next_payment_at timestamptz,
  cancel_at_period_end boolean
)
language plpgsql security definer set search_path=public,auth,pg_temp
as $$
declare
  current_id uuid := auth.uid();
  checked_at timestamptz := statement_timestamp();
  profile_row public.profiles%rowtype;
  subscription_row public.billing_subscriptions%rowtype;
  grant_row public.commercial_trial_grants%rowtype;
  eligibility_row public.commercial_trial_eligibility%rowtype;
  streak integer := 0;
  effective_status text;
  effective_subscription_status text;
  effective_source text;
  effective_plan text;
begin
  if current_id is null then raise exception 'AUTHENTICATION_REQUIRED'; end if;
  if not exists(select 1 from auth.users u where u.id=current_id and u.email_confirmed_at is not null) then
    raise exception 'VERIFIED_EMAIL_REQUIRED';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(current_id::text,202609190001));

  select p.* into profile_row from public.profiles p where p.user_id=current_id for update;
  if not found then raise exception 'ACCOUNT_NOT_FOUND'; end if;

  select g.* into grant_row
  from public.commercial_trial_grants g
  where g.user_id=current_id and g.campaign_key in ('signup-30-v1','consistency-30-v1')
  order by g.trial_ends_at desc, g.id
  limit 1 for update;
  if found and grant_row.status='active' and grant_row.trial_ends_at<=checked_at then
    update public.commercial_trial_grants g set status='expired',updated_at=checked_at
    where g.id=grant_row.id;
    grant_row.status := 'expired';
    if profile_row.email ~* '^[^@[:space:]]+@[^@[:space:]]+$'
      and not public.has_paid_premium(current_id) then
      insert into public.email_outbox(
        user_id,recipient_kind,recipient_email,template_key,dedupe_key,template_data,status
      ) values (
        current_id,'user',profile_row.email,'commercial_trial_ended',
        'commercial_trial_ended:'||grant_row.id::text,
        jsonb_build_object('trial_ended_at',grant_row.trial_ends_at),'generated'
      ) on conflict(dedupe_key) do nothing;
    end if;
  end if;

  select s.* into subscription_row
  from public.billing_subscriptions s
  where s.user_id=current_id
  order by
    case s.status
      when 'active' then 1 when 'cancel_at_period_end' then 2 when 'past_due' then 3
      when 'pending' then 4 when 'cancelled' then 5 else 6 end,
    coalesce(s.current_period_end,'infinity'::timestamptz) desc,
    s.provider_updated_at desc
  limit 1;

  select e.* into eligibility_row
  from public.commercial_trial_eligibility e
  where e.user_id=current_id and e.campaign_key=coalesce(grant_row.campaign_key,'consistency-30-v1');
  if eligibility_row.status='conflict_paid_premium'
    and not public.has_paid_premium(current_id)
    and not exists(
      select 1 from public.billing_subscriptions s
      where s.user_id=current_id
        and s.status in ('pending','active','past_due','cancel_at_period_end')
    )
    and grant_row.id is null then
    update public.commercial_trial_eligibility e set
      status='eligible',conflict_reason=null,revalidated_at=checked_at,updated_at=checked_at
    where e.user_id=current_id and e.campaign_key='consistency-30-v1'
      and e.status='conflict_paid_premium';
    eligibility_row.status := 'eligible';
    eligibility_row.conflict_reason := null;
    eligibility_row.revalidated_at := checked_at;
  end if;
  select coalesce(cp.current_streak_days,0) into streak
  from public.commercial_campaign_progress cp
  where cp.user_id=current_id and cp.campaign_key='consistency-30-v1';
  streak := coalesce(streak,0);

  effective_subscription_status := coalesce(subscription_row.status,profile_row.subscription_status,'none');
  effective_plan := subscription_row.plan_interval;
  effective_source := null;

  if profile_row.role='superadmin' then
    effective_status := 'active';
    effective_source := 'superadmin';
  elsif profile_row.access_status='blocked' then
    effective_status := 'blocked';
  elsif subscription_row.id is not null
    and subscription_row.status in ('active','cancel_at_period_end','past_due')
    and (subscription_row.current_period_end is null or subscription_row.current_period_end>checked_at)
    and exists(
      select 1 from public.billing_payments bp
      where bp.subscription_id=subscription_row.id and bp.paid_at is not null
    ) then
    effective_status := case
      when subscription_row.status='cancel_at_period_end' or subscription_row.cancel_at_period_end
        then 'cancellation_scheduled'
      when subscription_row.plan_interval='annual' then 'paid_annual'
      else 'paid_monthly' end;
    effective_source := 'paid_subscription';
  elsif grant_row.id is not null and grant_row.status='active' and grant_row.trial_ends_at>checked_at then
    effective_status := 'trial_active';
    effective_source := 'promotional_trial';
  elsif profile_row.access_status='trial' and profile_row.trial_ends_at>checked_at then
    effective_status := 'trial';
    effective_source := 'legacy';
  elsif subscription_row.status='pending' then
    effective_status := 'payment_pending';
  elsif subscription_row.status='past_due' then
    effective_status := 'payment_failed';
  elsif eligibility_row.status='eligible' then
    effective_status := 'pending_activation';
  elsif eligibility_row.status='activated' or grant_row.status='expired' then
    effective_status := 'trial_expired';
  elsif subscription_row.status in ('cancelled','ended') then
    effective_status := 'subscription_ended';
  elsif profile_row.access_status in ('legacy_premium','active') then
    effective_status := 'legacy_premium';
    effective_source := 'legacy';
  elsif profile_row.access_status in ('trial_expired','expired') then
    effective_status := 'trial_expired';
  else
    effective_status := 'free';
  end if;

  update public.profiles p set
    access_status=effective_status,
    subscription_status=effective_subscription_status,
    access_status_changed_at=case
      when p.access_status is distinct from effective_status then checked_at
      else p.access_status_changed_at end,
    updated_at=case
      when p.access_status is distinct from effective_status
        or p.subscription_status is distinct from effective_subscription_status
      then checked_at else p.updated_at end
  where p.user_id=current_id;

  return query select
    profile_row.user_id,profile_row.email,profile_row.display_name,profile_row.role,
    effective_status,effective_subscription_status,
    case when grant_row.id is not null then grant_row.trial_started_at else profile_row.trial_started_at end,
    case when grant_row.id is not null then grant_row.trial_ends_at else profile_row.trial_ends_at end,
    checked_at,
    eligibility_row.status,effective_plan,effective_source,
    case when grant_row.id is not null then grant_row.campaign_key when exists(
      select 1 from public.commercial_campaign_progress cp
      where cp.user_id=current_id and cp.campaign_key='consistency-30-v1'
    ) then 'consistency-30-v1'::text else null::text end,
    streak,eligibility_row.qualified_at,
    subscription_row.current_period_start,subscription_row.current_period_end,
    subscription_row.next_payment_at,
    coalesce(subscription_row.cancel_at_period_end,false);
end;
$$;
revoke all on function public.ensure_user_access() from public,anon;
grant execute on function public.ensure_user_access() to authenticated;

create or replace function public.admin_list_commercial_access()
returns table(
  user_id uuid,
  email text,
  display_name text,
  role text,
  access_status text,
  subscription_status text,
  trial_started_at timestamptz,
  trial_ends_at timestamptz,
  eligibility_status text,
  eligible_at timestamptz,
  eligibility_period_started_on date,
  eligibility_period_ended_on date,
  campaign_key text,
  fixed_timezone text,
  current_streak_days integer,
  trial_granted_at timestamptz,
  plan_interval text,
  conflict_reason text,
  updated_at timestamptz
)
language plpgsql security definer set search_path=public,auth,pg_temp
as $$
begin
  if not public.is_superadmin() then raise exception 'SUPERADMIN_REQUIRED'; end if;
  return query
  select
    p.user_id,p.email,p.display_name,p.role,
    case
      when p.role='superadmin' then 'active'
      when p.access_status='blocked' then 'blocked'
      when (s.status='cancel_at_period_end' or coalesce(s.cancel_at_period_end,false))
        and (s.current_period_end is null or s.current_period_end>now())
        and exists(
          select 1 from public.billing_payments bp
          where bp.subscription_id=s.id and bp.paid_at is not null
        ) then 'cancellation_scheduled'
      when s.status in ('active','past_due')
        and (s.current_period_end is null or s.current_period_end>now())
        and exists(
          select 1 from public.billing_payments bp
          where bp.subscription_id=s.id and bp.paid_at is not null
        )
        then case when s.plan_interval='annual' then 'paid_annual' else 'paid_monthly' end
      when g.status='active' and g.trial_ends_at>now() then 'trial_active'
      when p.access_status='trial' and p.trial_ends_at>now() then 'trial'
      when s.status='pending' then 'payment_pending'
      when s.status='past_due' then 'payment_failed'
      when e.status='eligible'
        or (e.status='conflict_paid_premium' and g.id is null
          and not public.has_paid_premium(p.user_id)
          and not exists(
            select 1 from public.billing_subscriptions current_subscription
            where current_subscription.user_id=p.user_id
              and current_subscription.status in ('pending','active','past_due','cancel_at_period_end')
          )) then 'pending_activation'
      when e.status='activated' or g.status='expired' then 'trial_expired'
      when s.status in ('cancelled','ended') then 'subscription_ended'
      else p.access_status end,
    coalesce(s.status,p.subscription_status),
    coalesce(g.trial_started_at,p.trial_started_at),
    coalesce(g.trial_ends_at,p.trial_ends_at),
    case
      when e.status='conflict_paid_premium' and g.id is null
        and not public.has_paid_premium(p.user_id)
        and not exists(
          select 1 from public.billing_subscriptions current_subscription
          where current_subscription.user_id=p.user_id
            and current_subscription.status in ('pending','active','past_due','cancel_at_period_end')
        ) then 'eligible'
      else e.status end,
    e.qualified_at,e.qualified_period_started_on,e.qualified_period_ended_on,
    coalesce(g.campaign_key,cp.campaign_key),cp.fixed_timezone,coalesce(cp.current_streak_days,0),
    g.created_at,s.plan_interval,
    case
      when e.status='conflict_paid_premium' and g.id is null
        and not public.has_paid_premium(p.user_id)
        and not exists(
          select 1 from public.billing_subscriptions current_subscription
          where current_subscription.user_id=p.user_id
            and current_subscription.status in ('pending','active','past_due','cancel_at_period_end')
        ) then null
      else e.conflict_reason end,
    p.updated_at
  from public.profiles p
  left join lateral (
    select candidate.* from public.commercial_trial_grants candidate
    where candidate.user_id=p.user_id and candidate.campaign_key in ('signup-30-v1','consistency-30-v1')
    order by candidate.trial_ends_at desc, candidate.id limit 1
  ) g on true
  left join public.commercial_campaign_progress cp
    on cp.user_id=p.user_id and cp.campaign_key=coalesce(g.campaign_key,'consistency-30-v1')
  left join public.commercial_trial_eligibility e
    on e.user_id=p.user_id and e.campaign_key=coalesce(g.campaign_key,'consistency-30-v1')
  left join lateral (
    select candidate.* from public.billing_subscriptions candidate
    where candidate.user_id=p.user_id
    order by
      case candidate.status
        when 'active' then 1 when 'cancel_at_period_end' then 2 when 'past_due' then 3
        when 'pending' then 4 when 'cancelled' then 5 else 6 end,
      coalesce(candidate.current_period_end,'infinity'::timestamptz) desc,
      candidate.provider_updated_at desc
    limit 1
  ) s on true
  order by
    case
      when e.status='eligible'
        or (e.status='conflict_paid_premium' and g.id is null
          and not public.has_paid_premium(p.user_id)
          and not exists(
            select 1 from public.billing_subscriptions current_subscription
            where current_subscription.user_id=p.user_id
              and current_subscription.status in ('pending','active','past_due','cancel_at_period_end')
          )) then 0
      when e.status='conflict_paid_premium' then 1 else 2 end,
    coalesce(e.qualified_at,p.created_at) desc;
end;
$$;
revoke all on function public.admin_list_commercial_access() from public,anon;
grant execute on function public.admin_list_commercial_access() to authenticated;

create or replace function public.record_commercial_activity(next_action_type text)
returns table(
  local_date date,
  fixed_timezone text,
  counted boolean,
  streak_days integer,
  eligibility_status text,
  access_status text,
  period_started_on date,
  period_ended_on date
)
language sql security definer set search_path=public,pg_temp
as $$
  select (a.server_now at time zone 'UTC')::date,'UTC'::text,false,a.current_streak_days,
         a.eligibility_status,a.access_status,null::date,null::date
  from public.ensure_user_access() a;
$$;

commit;
