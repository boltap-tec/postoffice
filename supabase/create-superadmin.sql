-- Creates (or resets the password of) the superadmin login 9626262427.
-- 1. Replace  TYPE-YOUR-PASSWORD-HERE  below with your own password
--    (at least 8 characters, letters + numbers).
-- 2. Supabase -> SQL Editor -> New query -> paste -> Run.
-- 3. Log in on the site with mobile 9626262427 and that password.
-- Do NOT save this file with your real password in it, and never commit it to GitHub.

do $$
declare
  v_password text := 'TYPE-YOUR-PASSWORD-HERE';
  v_email    text := '9626262427@po.local';
  v_id       uuid;
begin
  if v_password = 'TYPE-YOUR-PASSWORD-HERE' or length(v_password) < 6 then
    raise exception 'Put your own password (6+ characters) in v_password first';
  end if;

  select id into v_id from auth.users where email = v_email;

  if v_id is null then
    v_id := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change, email_change_token_new)
    values (
      '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
      extensions.crypt(v_password, extensions.gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}', '{"full_name":"Superadmin"}', now(), now(),
      '', '', '', '');

    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), v_id, v_id::text,
            jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true),
            'email', now(), now(), now());
    raise notice 'Superadmin created';
  else
    update auth.users
       set encrypted_password = extensions.crypt(v_password, extensions.gen_salt('bf')),
           email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now()
     where id = v_id;
    raise notice 'Superadmin already existed - password updated';
  end if;

  -- Make sure the profile exists with the superadmin role.
  insert into public.profiles (id, mobile, full_name, role)
  values (v_id, '9626262427', 'Superadmin', 'superadmin')
  on conflict (id) do update set role = 'superadmin';
end $$;
