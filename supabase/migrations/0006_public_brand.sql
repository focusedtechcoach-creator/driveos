-- School name/phone shown on the sign-in and link pages before anyone signs in. Only these three values are public.
create or replace function public_brand() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('school_name', setting_text('school_name', 'Driving School'), 'school_phone', setting_text('school_phone', ''), 'staff_prefix', setting_text('staff_prefix', ''))
$$;
revoke execute on function public_brand() from public;
grant execute on function public_brand() to anon, authenticated;
