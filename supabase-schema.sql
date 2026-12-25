-- 1. Tabel profil & credit pengguna
create table if not exists public.profiles (
  id uuid references auth.users on delete cascade primary key,
  email text not null,
  role text not null default 'member' check (role in ('admin', 'member')),
  credits integer not null default 0 check (credits >= 0),
  created_at timestamptz not null default now()
);

-- 2. Tabel lisensi RyugaXMods
create table if not exists public.licenses (
  id uuid default gen_random_uuid() primary key,
  owner_id uuid references public.profiles(id) on delete cascade not null,
  owner_email text not null,
  license_key text unique not null,
  duration_days integer not null check (duration_days in (1, 3, 7, 30)),
  credit_cost integer not null default 0,
  status text not null default 'active' check (status in ('active', 'revoked')),
  note text default '',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

-- Trigger otomatis buat profil saat user baru mendaftar
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, role, credits)
  values (new.id, new.email, 'member', 0);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Helper cek role admin
create or replace function public.is_admin()
returns boolean
language sql
security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

-- Aktifkan Row Level Security (RLS)
alter table public.profiles enable row level security;
alter table public.licenses enable row level security;

-- Policy PROFILES
create policy "User lihat profil sendiri atau admin lihat semua"
  on public.profiles for select
  using (auth.uid() = id or public.is_admin());

create policy "Admin update profil dan credit"
  on public.profiles for update
  using (public.is_admin());

-- Policy LICENSES
create policy "Member lihat key sendiri, admin lihat semua"
  on public.licenses for select
  using (auth.uid() = owner_id or public.is_admin());

create policy "Admin insert bebas"
  on public.licenses for insert
  with check (public.is_admin());

create policy "Admin update semua"
  on public.licenses for update
  using (public.is_admin());

create policy "Admin hapus semua"
  on public.licenses for delete
  using (public.is_admin());

-- RPC AMAN: Generate key + potong credit atomik
create or replace function public.generate_license_key(
  p_license_key text,
  p_duration_days integer,
  p_note text default ''
)
returns public.licenses
language plpgsql
security definer set search_path = public
as $$
declare
  v_user public.profiles;
  v_cost integer;
  v_new_license public.licenses;
begin
  select * into v_user from public.profiles where id = auth.uid();
  if v_user.id is null then
    raise exception 'User tidak ditemukan';
  end if;

  -- Tarif credit per durasi
  v_cost := case p_duration_days
    when 1 then 1
    when 3 then 2
    when 7 then 5
    when 30 then 15
    else 0
  end;

  if v_cost = 0 then
    raise exception 'Durasi tidak valid';
  end if;

  if v_user.role <> 'admin' then
    if v_user.credits < v_cost then
      raise exception 'Credit tidak cukup (butuh % credit, saldo %)', v_cost, v_user.credits;
    end if;
    update public.profiles
      set credits = credits - v_cost
      where id = v_user.id;
  else
    v_cost := 0; -- Admin gratis
  end if;

  insert into public.licenses (
    owner_id, owner_email, license_key, duration_days, credit_cost, note, expires_at
  )
  values (
    v_user.id,
    v_user.email,
    p_license_key,
    p_duration_days,
    v_cost,
    coalesce(p_note, ''),
    now() + make_interval(days => p_duration_days)
  )
  returning * into v_new_license;

  return v_new_license;
end;
$$;

-- RPC AMAN: Admin tambah/kurang credit member
create or replace function public.admin_adjust_credits(
  p_member_id uuid,
  p_amount integer
)
returns public.profiles
language plpgsql
security definer set search_path = public
as $$
declare
  v_updated public.profiles;
begin
  if not public.is_admin() then
    raise exception 'Hanya admin yang bisa mengubah credit';
  end if;

  update public.profiles
    set credits = greatest(0, credits + p_amount)
    where id = p_member_id
    returning * into v_updated;

  return v_updated;
end;
$$;
