-- ============================================================================
-- Al-Motafalsifa Platform — Supabase PostgreSQL Schema & Strict RLS Security
-- Run this script once in your Supabase Dashboard -> SQL Editor -> New Query.
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. Platform Users (linked to Supabase Auth via auth_uid)
create table if not exists public.platform_users (
  id text primary key,
  auth_uid uuid unique references auth.users(id) on delete set null,
  email text unique,
  phone text,
  name text not null default '',
  role text not null default 'student' check (role in ('student', 'teacher', 'admin', 'assistant', 'parent')),
  status text not null default 'active' check (status in ('active', 'pending', 'rejected')),
  wallet_balance numeric not null default 0,
  enrolled_course_ids text[] not null default '{}',
  profile_data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists idx_platform_users_auth_uid on public.platform_users(auth_uid);
create index if not exists idx_platform_users_email on public.platform_users(email);
create index if not exists idx_platform_users_phone on public.platform_users(phone);

-- 2. Public Course Catalog (sanitized: NO raw video URLs, NO PDF URLs, NO exam answers)
create table if not exists public.courses (
  id text primary key,
  catalog_data jsonb not null,
  updated_at timestamptz not null default now()
);

-- 3. Protected Course Media & Exam Keys (strictly restricted to enrolled students & staff)
create table if not exists public.protected_course_media (
  course_id text primary key references public.courses(id) on delete cascade,
  media_payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 4. Platform Shared Store (settings, notifications, deleted_ids)
create table if not exists public.platform_store (
  key text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 5. Course Access Codes (staff-only listing; redeemed via SECURITY DEFINER RPC)
create table if not exists public.access_codes (
  code text primary key,
  course_id text,
  is_used boolean not null default false,
  used_by text,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 6. Wallet Recharge Codes (staff-only listing; redeemed via SECURITY DEFINER RPC)
create table if not exists public.wallet_codes (
  code text primary key,
  amount numeric not null default 0,
  is_used boolean not null default false,
  used_by text,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 7. Exam Submissions
create table if not exists public.exam_submissions (
  id text primary key,
  student_id text not null,
  course_id text,
  exam_id text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_exam_submissions_student_id on public.exam_submissions(student_id);
create index if not exists idx_exam_submissions_exam_id on public.exam_submissions(exam_id);
create index if not exists idx_exam_submissions_course_id on public.exam_submissions(course_id);
create index if not exists idx_exam_submissions_student_exam on public.exam_submissions(student_id, exam_id);
create index if not exists idx_access_codes_course_id on public.access_codes(course_id);
create index if not exists idx_wallet_codes_is_used on public.wallet_codes(is_used);

-- Structured attempt columns on exam_submissions for fast querying & auditing
alter table public.exam_submissions add column if not exists attempt_number integer not null default 1;
alter table public.exam_submissions add column if not exists score numeric not null default 0;
alter table public.exam_submissions add column if not exists max_score numeric not null default 0;
alter table public.exam_submissions add column if not exists percentage numeric not null default 0;
alter table public.exam_submissions add column if not exists passed boolean not null default false;
alter table public.exam_submissions add column if not exists submitted_at timestamptz not null default now();

-- Ensure every attempt for (student_id, exam_id, attempt_number) is an independent row (never overwrites prior attempts)
create unique index if not exists idx_exam_submissions_unique_attempt
  on public.exam_submissions(student_id, exam_id, attempt_number)
  where exam_id is not null;

-- 8. Dedicated Course Subscriptions (authoritative source of truth for enrollment & video access)
create table if not exists public.course_subscriptions (
  id text primary key,
  student_id text not null,
  auth_uid uuid,
  course_id text not null,
  method text not null default 'manual',
  amount numeric not null default 0,
  status text not null default 'active' check (status in ('active', 'revoked')),
  activated_by text,
  reference_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (student_id, course_id)
);

create index if not exists idx_course_subscriptions_student_id on public.course_subscriptions(student_id);
create index if not exists idx_course_subscriptions_auth_uid on public.course_subscriptions(auth_uid);
create index if not exists idx_course_subscriptions_course_id on public.course_subscriptions(course_id);
create index if not exists idx_course_subscriptions_status on public.course_subscriptions(status);

-- 9. Extra Exam Attempt Grants (granted by admin / teacher / support per student & exam)
create table if not exists public.exam_attempt_grants (
  id text primary key,
  student_id text not null,
  auth_uid uuid,
  exam_id text not null,
  course_id text,
  extra_attempts integer not null default 0 check (extra_attempts >= 0),
  granted_by text,
  granted_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (student_id, exam_id)
);

create index if not exists idx_exam_attempt_grants_student_id on public.exam_attempt_grants(student_id);
create index if not exists idx_exam_attempt_grants_auth_uid on public.exam_attempt_grants(auth_uid);
create index if not exists idx_exam_attempt_grants_exam_id on public.exam_attempt_grants(exam_id);

-- ============================================================================
-- Helper Security Functions (RLS & Role Checks)
-- ============================================================================

-- Safely detect backend service_role / secret-key / trusted internal RPC writes
-- (Never returns true for PostgREST anon/authenticated browser requests, even inside security definer triggers)
create or replace function public.is_service_role()
returns boolean
language sql
stable
set search_path = public
as $$
  select
    coalesce(auth.jwt() ->> 'role', '') = 'service_role'
    or current_setting('role', true) = 'service_role'
    or current_setting('app.bypass_user_guard', true) = 'on'
    or (
      session_user in ('postgres', 'supabase_admin')
      and coalesce(auth.jwt() ->> 'role', '') not in ('anon', 'authenticated')
    );
$$;

create or replace function public.is_platform_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_service_role()
  or exists (
    select 1
    from public.platform_users u
    where u.auth_uid = auth.uid()
      and u.role in ('admin', 'teacher', 'assistant')
      and u.status = 'active'
  )
  or lower(coalesce(auth.jwt() ->> 'email', '')) in (
    'hos098sam@gmail.com',
    'ho1029ssam@gmail.com',
    'almtflsft@gmail.com'
  );
$$;

create or replace function public.is_enrolled_in_course(p_course_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_platform_staff()
  or exists (
    select 1
    from public.course_subscriptions s
    where s.course_id = p_course_id
      and s.status = 'active'
      and (
        s.auth_uid = auth.uid()
        or s.student_id in (
          select u.id from public.platform_users u where u.auth_uid = auth.uid() and u.status = 'active'
        )
      )
  )
  or exists (
    select 1
    from public.platform_users u
    where u.auth_uid = auth.uid()
      and u.status = 'active'
      and (
        p_course_id = any(u.enrolled_course_ids)
        or (u.profile_data -> 'enrolledCourseIds') ? p_course_id
      )
  );
$$;

-- Prevent students from escalating role, status, wallet_balance, enrolled_course_ids, or auth_uid directly
create or replace function public.guard_platform_user_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_service_role() then
    new.updated_at := now();
    return new;
  end if;

  if not public.is_platform_staff() then
    new.auth_uid := old.auth_uid;
    new.role := old.role;
    new.status := old.status;
    new.wallet_balance := old.wallet_balance;
    new.enrolled_course_ids := old.enrolled_course_ids;
    -- Protect sensitive keys inside profile_data from client-side tampering
    if new.profile_data is not null then
      new.profile_data := new.profile_data
        || jsonb_build_object(
          'role', old.role,
          'status', old.status,
          'walletBalance', old.wallet_balance,
          'enrolledCourseIds', to_jsonb(coalesce(old.enrolled_course_ids, '{}'))
        );
      if old.profile_data ? 'examAttemptGrants' then
        new.profile_data := new.profile_data || jsonb_build_object('examAttemptGrants', old.profile_data -> 'examAttemptGrants');
      else
        new.profile_data := new.profile_data - 'examAttemptGrants';
      end if;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_guard_platform_user_update on public.platform_users;
create trigger trg_guard_platform_user_update
before update on public.platform_users
for each row execute function public.guard_platform_user_update();

-- Prevent self-signup with elevated roles or forged auth_uid while allowing server service_role writes
create or replace function public.guard_platform_user_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  jwt_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if public.is_service_role() then
    new.updated_at := now();
    return new;
  end if;

  if not public.is_platform_staff() then
    if auth.uid() is not null then
      new.auth_uid := auth.uid();
    end if;
    if jwt_email in ('hos098sam@gmail.com', 'ho1029ssam@gmail.com') then
      new.role := 'admin';
      new.status := 'active';
    elsif jwt_email = 'almtflsft@gmail.com' then
      new.role := 'teacher';
      new.status := 'active';
    else
      new.role := 'student';
      new.status := 'active';
      new.wallet_balance := 0;
      new.enrolled_course_ids := '{}';
      if new.profile_data is not null then
        new.profile_data := (new.profile_data - 'examAttemptGrants')
          || jsonb_build_object(
            'role', 'student',
            'status', 'active',
            'walletBalance', 0,
            'enrolledCourseIds', '[]'::jsonb
          );
      end if;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_guard_platform_user_insert on public.platform_users;
create trigger trg_guard_platform_user_insert
before insert on public.platform_users
for each row execute function public.guard_platform_user_insert();

-- ============================================================================
-- Enable Row Level Security (RLS) on ALL tables
-- ============================================================================

alter table public.platform_users enable row level security;
alter table public.courses enable row level security;
alter table public.protected_course_media enable row level security;
alter table public.platform_store enable row level security;
alter table public.access_codes enable row level security;
alter table public.wallet_codes enable row level security;
alter table public.exam_submissions enable row level security;
alter table public.course_subscriptions enable row level security;
alter table public.exam_attempt_grants enable row level security;

-- platform_users policies (strictly owner or staff ONLY; public teacher cards use public_teachers view)
drop policy if exists "users_select_own_or_staff_or_teachers" on public.platform_users;
drop policy if exists "users_select_own_or_staff" on public.platform_users;
create policy "users_select_own_or_staff"
on public.platform_users for select
using (
  auth_uid = auth.uid()
  or public.is_platform_staff()
);

-- Safe non-PII public view for teacher cards (no email, no phone, no accountNumber)
drop view if exists public.public_teachers;
create view public.public_teachers as
select
  id,
  name,
  role,
  status,
  coalesce(profile_data ->> 'subject', '') as subject,
  coalesce(profile_data ->> 'specialty', '') as specialty,
  coalesce(profile_data ->> 'avatarUrl', '') as avatar_url,
  coalesce(profile_data ->> 'teacherBio', '') as teacher_bio,
  coalesce(profile_data ->> 'schoolYear', 'الصف الأول الثانوي') as school_year
from public.platform_users
where role = 'teacher' and status = 'active';

grant select on public.public_teachers to anon, authenticated;

drop policy if exists "users_insert_self_or_staff" on public.platform_users;
create policy "users_insert_self_or_staff"
on public.platform_users for insert
with check (
  auth_uid = auth.uid()
  or public.is_platform_staff()
);

drop policy if exists "users_update_self_or_staff" on public.platform_users;
create policy "users_update_self_or_staff"
on public.platform_users for update
using (auth_uid = auth.uid() or public.is_platform_staff())
with check (auth_uid = auth.uid() or public.is_platform_staff());

drop policy if exists "users_delete_staff_only" on public.platform_users;
create policy "users_delete_staff_only"
on public.platform_users for delete
using (public.is_platform_staff());

-- courses policies (public catalog browseable; staff-only writes)
drop policy if exists "courses_public_read" on public.courses;
create policy "courses_public_read"
on public.courses for select
using (true);

drop policy if exists "courses_staff_write" on public.courses;
create policy "courses_staff_write"
on public.courses for all
using (public.is_platform_staff())
with check (public.is_platform_staff());

-- protected_course_media policies (STRICT: ONLY staff & backend service_role! Students NEVER read raw video URLs or exam keys directly)
drop policy if exists "protected_media_enrolled_or_staff_read" on public.protected_course_media;
drop policy if exists "protected_media_staff_read" on public.protected_course_media;
create policy "protected_media_staff_read"
on public.protected_course_media for select
using (public.is_platform_staff());

drop policy if exists "protected_media_staff_write" on public.protected_course_media;
create policy "protected_media_staff_write"
on public.protected_course_media for all
using (public.is_platform_staff())
with check (public.is_platform_staff());

-- platform_store policies (settings, notifications, deleted_ids)
drop policy if exists "store_public_read" on public.platform_store;
create policy "store_public_read"
on public.platform_store for select
using (key in ('settings', 'notifications', 'deleted_ids', 'competitions'));

drop policy if exists "store_staff_write" on public.platform_store;
create policy "store_staff_write"
on public.platform_store for all
using (public.is_platform_staff())
with check (public.is_platform_staff());

-- access_codes policies (staff only)
drop policy if exists "access_codes_staff_only" on public.access_codes;
create policy "access_codes_staff_only"
on public.access_codes for all
using (public.is_platform_staff())
with check (public.is_platform_staff());

-- wallet_codes policies (staff only)
drop policy if exists "wallet_codes_staff_only" on public.wallet_codes;
create policy "wallet_codes_staff_only"
on public.wallet_codes for all
using (public.is_platform_staff())
with check (public.is_platform_staff());

-- exam_submissions policies
drop policy if exists "submissions_read_own_or_staff" on public.exam_submissions;
create policy "submissions_read_own_or_staff"
on public.exam_submissions for select
using (
  public.is_platform_staff()
  or student_id = auth.uid()::text
  or exists (
    select 1 from public.platform_users u
    where u.auth_uid = auth.uid() and u.id = student_id
  )
);

drop policy if exists "submissions_insert_own_or_staff" on public.exam_submissions;
create policy "submissions_insert_own_or_staff"
on public.exam_submissions for insert
with check (
  public.is_platform_staff()
  or student_id = auth.uid()::text
  or exists (
    select 1 from public.platform_users u
    where u.auth_uid = auth.uid() and u.id = student_id
  )
);

drop policy if exists "submissions_update_staff_only" on public.exam_submissions;
create policy "submissions_update_staff_only"
on public.exam_submissions for update
using (public.is_platform_staff())
with check (public.is_platform_staff());

drop policy if exists "submissions_delete_staff_only" on public.exam_submissions;
create policy "submissions_delete_staff_only"
on public.exam_submissions for delete
using (public.is_platform_staff());

-- course_subscriptions policies (students can read own; only staff/service_role can write)
drop policy if exists "subscriptions_read_own_or_staff" on public.course_subscriptions;
create policy "subscriptions_read_own_or_staff"
on public.course_subscriptions for select
using (
  public.is_platform_staff()
  or auth_uid = auth.uid()
  or exists (
    select 1 from public.platform_users u
    where u.auth_uid = auth.uid() and u.id = student_id
  )
);

drop policy if exists "subscriptions_staff_write" on public.course_subscriptions;
create policy "subscriptions_staff_write"
on public.course_subscriptions for all
using (public.is_platform_staff())
with check (public.is_platform_staff());

-- exam_attempt_grants policies (students can read own; only staff/service_role can write)
drop policy if exists "exam_grants_read_own_or_staff" on public.exam_attempt_grants;
create policy "exam_grants_read_own_or_staff"
on public.exam_attempt_grants for select
using (
  public.is_platform_staff()
  or auth_uid = auth.uid()
  or exists (
    select 1 from public.platform_users u
    where u.auth_uid = auth.uid() and u.id = student_id
  )
);

drop policy if exists "exam_grants_staff_write" on public.exam_attempt_grants;
create policy "exam_grants_staff_write"
on public.exam_attempt_grants for all
using (public.is_platform_staff())
with check (public.is_platform_staff());

-- ============================================================================
-- Atomic Server-Side RPC Functions (Wallet & Code Redemption)
-- ============================================================================

create or replace function public.redeem_wallet_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_user public.platform_users%rowtype;
  v_code public.wallet_codes%rowtype;
  v_new_balance numeric;
  v_clean_code text := upper(trim(coalesce(p_code, '')));
begin
  if v_uid is null then
    return jsonb_build_object('success', false, 'error', 'يرجى تسجيل الدخول أولاً.');
  end if;

  select * into v_user from public.platform_users where auth_uid = v_uid for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'لم يتم العثور على ملف الطالب.');
  end if;

  select * into v_code from public.wallet_codes where upper(code) = v_clean_code for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'كود الشحن غير صحيح.');
  end if;

  if v_code.is_used then
    return jsonb_build_object('success', false, 'error', 'هذا الكود تم استخدامه مسبقاً.');
  end if;

  v_new_balance := coalesce(v_user.wallet_balance, 0) + coalesce(v_code.amount, 0);

  update public.wallet_codes
  set is_used = true,
      used_by = v_user.id,
      payload = coalesce(payload, '{}'::jsonb) || jsonb_build_object(
        'isUsed', true,
        'usedByStudentId', v_user.id,
        'usedByStudentName', v_user.name,
        'usedAt', to_char(now(), 'YYYY-MM-DD HH24:MI')
      ),
      updated_at = now()
  where code = v_code.code;

  perform set_config('app.bypass_user_guard', 'on', true);
  update public.platform_users
  set wallet_balance = v_new_balance,
      profile_data = coalesce(profile_data, '{}'::jsonb) || jsonb_build_object('walletBalance', v_new_balance),
      updated_at = now()
  where id = v_user.id;
  perform set_config('app.bypass_user_guard', 'off', true);

  return jsonb_build_object(
    'success', true,
    'amount', v_code.amount,
    'newBalance', v_new_balance
  );
end;
$$;

create or replace function public.redeem_course_access_code(p_code text, p_course_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_user public.platform_users%rowtype;
  v_code public.access_codes%rowtype;
  v_clean_code text := upper(trim(coalesce(p_code, '')));
  v_target_course text := trim(coalesce(p_course_id, ''));
  v_next_enrolled text[];
begin
  if v_uid is null then
    return jsonb_build_object('success', false, 'error', 'يرجى تسجيل الدخول أولاً.');
  end if;

  select * into v_user from public.platform_users where auth_uid = v_uid for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'لم يتم العثور على ملف الطالب.');
  end if;

  select * into v_code from public.access_codes where upper(code) = v_clean_code for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'كود الاشتراك غير صحيح.');
  end if;

  if v_code.is_used then
    return jsonb_build_object('success', false, 'error', 'تم استخدام هذا الكود مسبقاً.');
  end if;

  if coalesce(v_code.course_id, '') <> '' and v_target_course <> '' and v_code.course_id <> v_target_course then
    return jsonb_build_object('success', false, 'error', 'هذا الكود مخصص لكورس آخر.');
  end if;

  if v_target_course = '' then
    v_target_course := coalesce(v_code.course_id, '');
  end if;

  v_next_enrolled := array(
    select distinct x from unnest(coalesce(v_user.enrolled_course_ids, '{}') || array[v_target_course]) as x
    where x is not null and x <> ''
  );

  update public.access_codes
  set is_used = true,
      used_by = v_user.id,
      payload = coalesce(payload, '{}'::jsonb) || jsonb_build_object(
        'isUsed', true,
        'usedByStudentId', v_user.id,
        'usedByStudentName', v_user.name,
        'usedAt', to_char(now(), 'YYYY-MM-DD HH24:MI')
      ),
      updated_at = now()
  where code = v_code.code;

  insert into public.course_subscriptions (
    id, student_id, auth_uid, course_id, method, amount, status, reference_code, updated_at
  ) values (
    'sub_' || md5(v_user.id || '::' || v_target_course),
    v_user.id,
    v_user.auth_uid,
    v_target_course,
    'access_code',
    coalesce((v_code.payload ->> 'price')::numeric, 0),
    'active',
    v_code.code,
    now()
  )
  on conflict (student_id, course_id) do update
    set status = 'active',
        auth_uid = coalesce(excluded.auth_uid, public.course_subscriptions.auth_uid),
        method = 'access_code',
        reference_code = excluded.reference_code,
        updated_at = now();

  perform set_config('app.bypass_user_guard', 'on', true);
  update public.platform_users
  set enrolled_course_ids = v_next_enrolled,
      profile_data = coalesce(profile_data, '{}'::jsonb) || jsonb_build_object('enrolledCourseIds', to_jsonb(v_next_enrolled), '_enrolledSynced', true),
      updated_at = now()
  where id = v_user.id;
  perform set_config('app.bypass_user_guard', 'off', true);

  return jsonb_build_object(
    'success', true,
    'courseId', v_target_course,
    'enrolledCourseIds', to_jsonb(v_next_enrolled)
  );
end;
$$;

create or replace function public.enroll_with_wallet(p_course_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_user public.platform_users%rowtype;
  v_course public.courses%rowtype;
  v_price numeric;
  v_new_balance numeric;
  v_next_enrolled text[];
begin
  if v_uid is null then
    return jsonb_build_object('success', false, 'error', 'يرجى تسجيل الدخول أولاً.');
  end if;

  select * into v_user from public.platform_users where auth_uid = v_uid for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'لم يتم العثور على ملف الطالب.');
  end if;

  select * into v_course from public.courses where id = trim(coalesce(p_course_id, ''));
  if not found then
    return jsonb_build_object('success', false, 'error', 'الكورس غير موجود.');
  end if;

  if v_course.id = any(coalesce(v_user.enrolled_course_ids, '{}')) then
    return jsonb_build_object('success', true, 'alreadyEnrolled', true, 'newBalance', v_user.wallet_balance, 'enrolledCourseIds', to_jsonb(v_user.enrolled_course_ids));
  end if;

  v_price := greatest(0, coalesce((v_course.catalog_data ->> 'price')::numeric, 0));
  if coalesce(v_user.wallet_balance, 0) < v_price then
    return jsonb_build_object('success', false, 'error', 'رصيد محفظتك غير كافٍ للاشتراك في هذا الكورس.');
  end if;

  v_new_balance := coalesce(v_user.wallet_balance, 0) - v_price;
  v_next_enrolled := array(
    select distinct x from unnest(coalesce(v_user.enrolled_course_ids, '{}') || array[v_course.id]) as x
    where x is not null and x <> ''
  );

  insert into public.course_subscriptions (
    id, student_id, auth_uid, course_id, method, amount, status, updated_at
  ) values (
    'sub_' || md5(v_user.id || '::' || v_course.id),
    v_user.id,
    v_user.auth_uid,
    v_course.id,
    'wallet_balance',
    v_price,
    'active',
    now()
  )
  on conflict (student_id, course_id) do update
    set status = 'active',
        auth_uid = coalesce(excluded.auth_uid, public.course_subscriptions.auth_uid),
        method = 'wallet_balance',
        amount = excluded.amount,
        updated_at = now();

  perform set_config('app.bypass_user_guard', 'on', true);
  update public.platform_users
  set wallet_balance = v_new_balance,
      enrolled_course_ids = v_next_enrolled,
      profile_data = coalesce(profile_data, '{}'::jsonb)
        || jsonb_build_object('walletBalance', v_new_balance, 'enrolledCourseIds', to_jsonb(v_next_enrolled), '_enrolledSynced', true),
      updated_at = now()
  where id = v_user.id;
  perform set_config('app.bypass_user_guard', 'off', true);

  return jsonb_build_object(
    'success', true,
    'newBalance', v_new_balance,
    'enrolledCourseIds', to_jsonb(v_next_enrolled)
  );
end;
$$;

-- Enable Realtime replication for live cross-deployment sync
do $$
begin
  alter publication supabase_realtime add table public.courses;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.platform_store;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.platform_users;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.course_subscriptions;
exception when duplicate_object then null;
end $$;

-- Backfill existing enrollments from platform_users into course_subscriptions safely
insert into public.course_subscriptions (
  id, student_id, auth_uid, course_id, method, amount, status, created_at, updated_at
)
select
  'sub_' || md5(u.id || '::' || cid),
  u.id,
  u.auth_uid,
  cid,
  'legacy_backfill',
  0,
  'active',
  coalesce(u.updated_at, now()),
  now()
from public.platform_users u,
     lateral unnest(coalesce(u.enrolled_course_ids, '{}')) as cid
where cid is not null and trim(cid) <> ''
on conflict (student_id, course_id) do nothing;
