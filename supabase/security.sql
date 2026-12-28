-- ============================================================================
-- منصة المتفلسفة / سوزان التعليمية — security.sql
-- Migration Hardening Script (2026-12-28 Security Audit)
-- Run in Supabase Dashboard -> SQL Editor (same existing project).
-- ============================================================================
-- IMPORTANT SCHEMA DIFFERENCES VS PROMPT EXAMPLES:
-- 1. public.platform_users.id is TEXT (NOT uuid). The auth link column is
--    auth_uid uuid UNIQUE REFERENCES auth.users(id).
-- 2. public.platform_users full name column is `name` (NOT `full_name`).
-- 3. Teacher `subject`, `specialty`, `avatarUrl`, `teacherBio`, `schoolYear`
--    live inside `profile_data` (jsonb), NOT top-level columns.
-- 4. public.exam_submissions links to the student via `student_id` (text),
--    which may equal auth.uid()::text OR platform_users.id (mapped via auth_uid).
-- 5. Support tickets previously lived in `platform_store` key='support_tickets'.
--    This migration creates dedicated `public.support_tickets` & `public.support_messages`
--    tables with strict RLS while keeping legacy store data intact for migration.
-- 6. Role checks read STRICTLY from public.platform_users.role (never from
--    user_metadata, never from hardcoded email lists, never from client body).
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 0. Required extensions
-- ----------------------------------------------------------------------------
create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Helper functions reading role strictly from public.platform_users.role
-- ----------------------------------------------------------------------------
create or replace function public.current_platform_user_id()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select u.id
  from public.platform_users u
  where u.auth_uid = auth.uid()
  limit 1;
$$;

create or replace function public.current_platform_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select lower(coalesce(u.role, 'student'))
  from public.platform_users u
  where u.auth_uid = auth.uid()
    and coalesce(u.status, 'active') = 'active'
  limit 1;
$$;

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_platform_role() = 'admin';
$$;

create or replace function public.is_platform_teacher_or_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_platform_role() in ('admin', 'teacher');
$$;

create or replace function public.is_platform_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_platform_role() in ('admin', 'teacher', 'assistant');
$$;

revoke all on function public.current_platform_user_id() from public;
revoke all on function public.current_platform_role() from public;
revoke all on function public.is_platform_admin() from public;
revoke all on function public.is_platform_teacher_or_admin() from public;
revoke all on function public.is_platform_staff() from public;

grant execute on function public.current_platform_user_id() to authenticated;
grant execute on function public.current_platform_role() to authenticated;
grant execute on function public.is_platform_admin() to authenticated;
grant execute on function public.is_platform_teacher_or_admin() to authenticated;
grant execute on function public.is_platform_staff() to authenticated;

-- ----------------------------------------------------------------------------
-- 2. New Security Tables: audit_log, parents_link, parent_otps,
--    login_attempts, support_tickets, support_messages
-- ----------------------------------------------------------------------------
create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_auth_uid uuid,
  actor_user_id text,
  actor_role text not null,
  action text not null,
  target_table text not null,
  target_id text,
  metadata jsonb not null default '{}'::jsonb,
  ip_address text,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_log_created_at on public.audit_log (created_at desc);
create index if not exists idx_audit_log_actor on public.audit_log (actor_auth_uid);
create index if not exists idx_audit_log_target on public.audit_log (target_table, target_id);

create table if not exists public.parents_link (
  id uuid primary key default gen_random_uuid(),
  parent_user_id text not null references public.platform_users(id) on delete cascade,
  student_user_id text not null references public.platform_users(id) on delete cascade,
  status text not null default 'approved' check (status in ('pending', 'approved', 'revoked')),
  approved_by text references public.platform_users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (parent_user_id, student_user_id)
);

create index if not exists idx_parents_link_parent on public.parents_link (parent_user_id);
create index if not exists idx_parents_link_student on public.parents_link (student_user_id);

create table if not exists public.parent_links (
  id uuid primary key default gen_random_uuid(),
  parent_auth_uid uuid not null,
  student_auth_uid uuid not null,
  created_at timestamptz not null default now(),
  unique (parent_auth_uid, student_auth_uid)
);

create index if not exists idx_parent_links_parent on public.parent_links (parent_auth_uid);
create index if not exists idx_parent_links_student on public.parent_links (student_auth_uid);

create table if not exists public.parent_otps (
  id uuid primary key default gen_random_uuid(),
  phone_hash text not null,
  parent_user_id text references public.platform_users(id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0,
  max_attempts integer not null default 3,
  consumed_at timestamptz,
  ip_address text,
  created_at timestamptz not null default now()
);

create index if not exists idx_parent_otps_phone_created on public.parent_otps (phone_hash, created_at desc);
create index if not exists idx_parent_otps_expires on public.parent_otps (expires_at);

create table if not exists public.login_attempts (
  id uuid primary key default gen_random_uuid(),
  ip_hash text not null,
  email_hash text not null,
  failed_count integer not null default 0,
  first_failed_at timestamptz not null default now(),
  last_failed_at timestamptz not null default now(),
  locked_until timestamptz,
  updated_at timestamptz not null default now(),
  unique (ip_hash, email_hash)
);

create index if not exists idx_login_attempts_locked on public.login_attempts (locked_until);

create table if not exists public.support_tickets (
  id text primary key,
  user_id text not null references public.platform_users(id) on delete cascade,
  auth_uid uuid not null,
  student_name text not null default '',
  student_phone text not null default '',
  school_year text not null default '',
  status text not null default 'open' check (status in ('open', 'in_progress', 'closed')),
  unread_by_admin integer not null default 0,
  unread_by_student integer not null default 0,
  last_message_text text not null default '',
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_support_tickets_user on public.support_tickets (user_id);
create index if not exists idx_support_tickets_auth_uid on public.support_tickets (auth_uid);
create index if not exists idx_support_tickets_status on public.support_tickets (status);

create table if not exists public.support_messages (
  id text primary key,
  ticket_id text not null references public.support_tickets(id) on delete cascade,
  sender_auth_uid uuid not null,
  sender_role text not null check (sender_role in ('student', 'admin', 'teacher', 'assistant')),
  sender_name text not null default '',
  body text not null default '',
  image_url text,
  created_at timestamptz not null default now()
);

create index if not exists idx_support_messages_ticket on public.support_messages (ticket_id, created_at asc);

-- ----------------------------------------------------------------------------
-- 3. Lock & drop public_teachers VIEW, replace with safe SECURITY DEFINER RPC
--    Returns ONLY non-PII public teacher fields (no email, no phone).
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from pg_views
    where schemaname = 'public' and viewname = 'public_teachers'
  ) then
    -- Step 1a: Lock writes and enforce invoker security on the view first
    execute 'revoke insert, update, delete, truncate on public.public_teachers from anon, authenticated, public';
    execute 'alter view public.public_teachers set (security_invoker = true)';
    -- Step 1b: Drop the writable view after locking it
    execute 'drop view public.public_teachers cascade';
  end if;
end $$;

create or replace function public.list_teachers()
returns table (
  id text,
  name text,
  status text,
  school_year text,
  subject text,
  specialty text,
  avatar_url text,
  teacher_bio text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    u.id,
    u.name,
    u.status,
    coalesce(u.profile_data ->> 'schoolYear', '') as school_year,
    coalesce(u.profile_data ->> 'subject', '') as subject,
    coalesce(u.profile_data ->> 'specialty', '') as specialty,
    coalesce(u.profile_data ->> 'avatarUrl', '') as avatar_url,
    coalesce(u.profile_data ->> 'teacherBio', '') as teacher_bio
  from public.platform_users u
  where lower(coalesce(u.role, '')) = 'teacher'
    and coalesce(u.status, 'active') = 'active'
  order by u.name asc;
$$;

revoke all on function public.list_teachers() from public;
grant execute on function public.list_teachers() to anon, authenticated;

-- Revoke direct execute on redeem_course_access_code (all overloads) from browser roles.
-- Only Edge Functions / server-side service_role may invoke it.
do $$
declare
  fn record;
begin
  for fn in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'redeem_course_access_code'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', fn.sig);
    execute format('grant execute on function %s to service_role', fn.sig);
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 4. Lock down ALL existing & new tables in schema `public`
--    (a) Enable RLS on every table dynamically
--    (b) Revoke write privileges from anon and authenticated
--    (c) Revoke sequence usage/update from anon
--    (d) Set security_invoker = true & revoke writes on all remaining views
-- ----------------------------------------------------------------------------
do $$
declare
  rec record;
begin
  -- Tables
  for rec in
    select schemaname, tablename
    from pg_tables
    where schemaname = 'public'
  loop
    execute format('alter table %I.%I enable row level security', rec.schemaname, rec.tablename);
    execute format('revoke insert, update, delete, truncate on %I.%I from anon', rec.schemaname, rec.tablename);
    execute format('revoke insert, update, delete, truncate on %I.%I from authenticated', rec.schemaname, rec.tablename);
    execute format('revoke all on %I.%I from public', rec.schemaname, rec.tablename);
  end loop;

  -- Sequences
  for rec in
    select sequence_schema, sequence_name
    from information_schema.sequences
    where sequence_schema = 'public'
  loop
    execute format('revoke all on sequence %I.%I from anon', rec.sequence_schema, rec.sequence_name);
    execute format('revoke update on sequence %I.%I from authenticated', rec.sequence_schema, rec.sequence_name);
  end loop;

  -- Views
  for rec in
    select schemaname, viewname
    from pg_views
    where schemaname = 'public'
  loop
    execute format('revoke insert, update, delete, truncate on %I.%I from anon, authenticated, public', rec.schemaname, rec.viewname);
    execute format('alter view %I.%I set (security_invoker = true)', rec.schemaname, rec.viewname);
  end loop;
end $$;

-- Default privileges for any future tables created in schema `public`
alter default privileges in schema public revoke insert, update, delete, truncate on tables from anon;
alter default privileges in schema public revoke insert, update, delete, truncate on tables from authenticated;
alter default privileges in schema public revoke all on sequences from anon;

-- ----------------------------------------------------------------------------
-- 5. Narrow explicit table GRANTs (least privilege — zero browser writes on
--    users, courses, media, payments, subscriptions, access codes, or settings).
--    All sensitive writes go ONLY through Supabase Edge Functions (service_role).
-- ----------------------------------------------------------------------------
revoke all on public.access_codes from public, anon, authenticated;
revoke all on public.wallet_codes from public, anon, authenticated;
revoke all on public.protected_course_media from public, anon, authenticated;
revoke all on public.parent_otps from public, anon, authenticated;
revoke all on public.login_attempts from public, anon, authenticated;

revoke select on public.platform_users from anon;
revoke select on public.course_subscriptions from anon;
revoke select on public.exam_submissions from anon;
revoke select on public.exam_attempt_grants from anon;
revoke select on public.audit_log from anon, authenticated;
revoke select on public.parents_link from anon;
revoke select on public.parent_links from anon;
revoke select on public.support_tickets from anon;
revoke select on public.support_messages from anon;

-- Public read-only catalog & strictly filtered public store keys
grant select on public.courses to anon, authenticated;
grant select on public.platform_store to anon, authenticated;

-- Authenticated read grants (strictly scoped by RLS below)
grant select on public.platform_users to authenticated;
grant select on public.course_subscriptions to authenticated;
grant select on public.exam_attempt_grants to authenticated;
grant select on public.exam_submissions to authenticated;
grant insert on public.exam_submissions to authenticated;
grant select on public.parents_link to authenticated;
grant select on public.parent_links to authenticated;
grant select on public.support_tickets to authenticated;
grant insert on public.support_tickets to authenticated;
grant select on public.support_messages to authenticated;
grant insert on public.support_messages to authenticated;

-- Audit log is readable ONLY by admins (writes are service_role Edge Functions only)
grant select on public.audit_log to authenticated;

-- ----------------------------------------------------------------------------
-- 6. Drop all overly broad legacy RLS policies and apply strict policies
-- ----------------------------------------------------------------------------
do $$
declare
  pol record;
begin
  for pol in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in (
        'platform_users',
        'courses',
        'protected_course_media',
        'platform_store',
        'access_codes',
        'wallet_codes',
        'course_subscriptions',
        'exam_submissions',
        'exam_attempt_grants',
        'audit_log',
        'parents_link',
        'parent_links',
        'parent_otps',
        'login_attempts',
        'support_tickets',
        'support_messages'
      )
  loop
    execute format('drop policy if exists %I on %I.%I', pol.policyname, pol.schemaname, pol.tablename);
  end loop;
end $$;

-- platform_users: users read ONLY their own row; admin reads via policy / Edge Function; ZERO browser writes
create policy "platform_users_select_own"
on public.platform_users
for select
to authenticated
using (
  auth_uid = auth.uid()
  or public.is_platform_admin()
);

-- courses: public read-only catalog; writes ONLY via server/Edge Functions (service_role)
create policy "courses_select_public"
on public.courses
for select
to anon, authenticated
using (true);

-- platform_store: ONLY non-sensitive public keys readable; ZERO browser writes
create policy "platform_store_select_public_keys"
on public.platform_store
for select
to anon, authenticated
using (key in ('public_settings', 'catalog_meta'));

-- course_subscriptions: students read their own only; writes ONLY via Edge Function (service_role)
create policy "subscriptions_select_own"
on public.course_subscriptions
for select
to authenticated
using (
  auth_uid = auth.uid()
  or student_id = auth.uid()::text
  or student_id = public.current_platform_user_id()
  or public.is_platform_admin()
);

-- exam_attempt_grants: students read their own only; writes ONLY via Edge Function
create policy "grants_select_own"
on public.exam_attempt_grants
for select
to authenticated
using (
  auth_uid = auth.uid()
  or student_id = public.current_platform_user_id()
  or public.is_platform_teacher_or_admin()
);

-- exam_submissions: student inserts/reads own ONLY; teacher grades own course submissions; admin all
create policy "submissions_select_own_or_teacher"
on public.exam_submissions
for select
to authenticated
using (
  student_id = auth.uid()::text
  or student_id = public.current_platform_user_id()
  or public.is_platform_admin()
  or (
    public.current_platform_role() = 'teacher'
    and exists (
      select 1 from public.courses c
      where c.id = exam_submissions.course_id
        and (
          coalesce(c.catalog_data ->> 'instructorId', '') = public.current_platform_user_id()
          or coalesce(c.catalog_data ->> 'teacherId', '') = public.current_platform_user_id()
          or coalesce(c.catalog_data ->> 'instructorId', '') = auth.uid()::text
        )
    )
  )
);

create policy "submissions_insert_own"
on public.exam_submissions
for insert
to authenticated
with check (
  student_id = auth.uid()::text
  or student_id = public.current_platform_user_id()
);

-- parents_link / parent_links: parent sees own approved links only; writes ONLY via Admin Edge Function
create policy "parents_link_select_own"
on public.parents_link
for select
to authenticated
using (
  parent_user_id = public.current_platform_user_id()
  or student_user_id = public.current_platform_user_id()
  or public.is_platform_admin()
);

create policy "parent_links_select_own"
on public.parent_links
for select
to authenticated
using (
  parent_auth_uid = auth.uid()
  or student_auth_uid = auth.uid()
  or public.is_platform_admin()
);

-- support_tickets: student inserts/reads own ONLY; reading others = Edge Function / admin
create policy "support_tickets_select_own"
on public.support_tickets
for select
to authenticated
using (
  auth_uid = auth.uid()
  or user_id = public.current_platform_user_id()
);

create policy "support_tickets_insert_own"
on public.support_tickets
for insert
to authenticated
with check (
  auth_uid = auth.uid()
  and user_id = public.current_platform_user_id()
  and status = 'open'
);

-- support_messages: student inserts/reads messages in own ticket ONLY
create policy "support_messages_select_own"
on public.support_messages
for select
to authenticated
using (
  exists (
    select 1 from public.support_tickets t
    where t.id = support_messages.ticket_id
      and (t.auth_uid = auth.uid() or t.user_id = public.current_platform_user_id())
  )
);

create policy "support_messages_insert_own"
on public.support_messages
for insert
to authenticated
with check (
  sender_auth_uid = auth.uid()
  and sender_role = 'student'
  and exists (
    select 1 from public.support_tickets t
    where t.id = support_messages.ticket_id
      and (t.auth_uid = auth.uid() or t.user_id = public.current_platform_user_id())
  )
);

-- audit_log: admin read-only; no client writes
create policy "audit_log_admin_select"
on public.audit_log
for select
to authenticated
using (public.is_platform_admin());

-- protected_course_media, access_codes, wallet_codes, parent_otps, login_attempts:
-- ZERO client policies (100% blocked from anon/authenticated; accessible ONLY via service_role).

-- ----------------------------------------------------------------------------
-- 7. Verification helper queries (run manually after applying migration)
-- ----------------------------------------------------------------------------
-- a) Ensure anon cannot write anywhere:
--    select table_name, privilege_type from information_schema.role_table_grants
--    where grantee = 'anon' and table_schema = 'public'
--      and privilege_type in ('INSERT','UPDATE','DELETE','TRUNCATE');
--    -- Expect 0 rows.
--
-- b) Ensure public.list_teachers() returns safe public fields only:
--    select * from public.list_teachers();
--
-- c) Cleanup Dec 28 test support ticket if present in platform_store:
--    update public.platform_store
--    set data = (
--      select coalesce(jsonb_agg(item), '[]'::jsonb)
--      from jsonb_array_elements(coalesce(data, '[]'::jsonb)) as item
--      where coalesce(item->>'studentName', '') <> 'طالب مسجل'
--    ), updated_at = now()
--    where key = 'support_tickets';

commit;
