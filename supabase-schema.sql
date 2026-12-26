-- =====================================================================
-- RYUGAXMODS v4.0 SIGMA MONOLITH — FULL MIGRATION-SAFE SUPABASE SCHEMA
-- Aman dijalankan di database baru maupun database lama (tidak hapus data)
-- Sudah bebas bug:
--   1. Zero pgcrypto / gen_random_bytes (pakai gen_random_uuid() bawaan Postgres)
--   2. Trigger otomatis owner_email (licenses) & actor_email (audit_logs)
--   3. Constraint duration_days >= 0 (extend berulang kali bebas error)
--   4. Anti-recursion RLS via SECURITY DEFINER is_admin()
--   5. Saldo otomatis 2 kredit untuk member daftar baru (bisa diubah live)
--   6. Multi-aplikasi (tabel apps) + RPC verify_app_license per app_slug
--   7. Top-up QRIS manual + antrean approval admin atomik
--   8. Admin suite lengkap (bulk ops, ban HWID, assign owner, settings live)
-- =====================================================================

-- 1. TABLES
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  username text,
  full_name text,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'admin')),
  credits integer NOT NULL DEFAULT 2 CHECK (credits >= 0),
  is_banned boolean NOT NULL DEFAULT false,
  ban_reason text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS username text,
  ADD COLUMN IF NOT EXISTS full_name text,
  ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'member',
  ADD COLUMN IF NOT EXISTS credits integer NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS is_banned boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ban_reason text DEFAULT '',
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.profiles ALTER COLUMN credits SET DEFAULT 2;

CREATE TABLE IF NOT EXISTS public.apps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  key_prefix text NOT NULL DEFAULT 'RYUGA' CHECK (char_length(key_prefix) BETWEEN 2 AND 10),
  latest_version text NOT NULL DEFAULT '1.0.0',
  download_url text DEFAULT '',
  notice_text text DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  is_maintenance boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.licenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  license_key text NOT NULL,
  app_id uuid REFERENCES public.apps(id) ON DELETE SET NULL,
  app_slug text,
  owner_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  owner_email text,
  duration_days integer NOT NULL DEFAULT 1,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '1 day'),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'revoked')),
  max_devices integer NOT NULL DEFAULT 1 CHECK (max_devices >= 1),
  hwids text[] NOT NULL DEFAULT '{}',
  note text DEFAULT '',
  revoke_reason text DEFAULT '',
  revoked_at timestamptz,
  last_verified_at timestamptz,
  verify_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.licenses
  ADD COLUMN IF NOT EXISTS app_id uuid REFERENCES public.apps(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS app_slug text,
  ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS owner_email text,
  ADD COLUMN IF NOT EXISTS duration_days integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS expires_at timestamptz NOT NULL DEFAULT (now() + interval '1 day'),
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS max_devices integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS hwids text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS note text DEFAULT '',
  ADD COLUMN IF NOT EXISTS revoke_reason text DEFAULT '',
  ADD COLUMN IF NOT EXISTS revoked_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS verify_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Lepas constraint lama yang membatasi duration_days ke nilai tertentu
ALTER TABLE public.licenses DROP CONSTRAINT IF EXISTS licenses_duration_days_check;
ALTER TABLE public.licenses ADD CONSTRAINT licenses_duration_days_check CHECK (duration_days >= 0);

-- Pastikan constraint status mengizinkan active / expired / revoked
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.licenses'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.licenses DROP CONSTRAINT %I', c.conname);
  END LOOP;
  ALTER TABLE public.licenses
    ADD CONSTRAINT licenses_status_check CHECK (status IN ('active', 'expired', 'revoked'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.app_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  announcement_text text DEFAULT '',
  announcement_enabled boolean NOT NULL DEFAULT false,
  announcement_type text NOT NULL DEFAULT 'slate',
  maintenance_mode boolean NOT NULL DEFAULT false,
  registration_open boolean NOT NULL DEFAULT true,
  default_signup_credits integer NOT NULL DEFAULT 2,
  price_1d integer NOT NULL DEFAULT 1,
  price_3d integer NOT NULL DEFAULT 2,
  price_7d integer NOT NULL DEFAULT 5,
  price_30d integer NOT NULL DEFAULT 15,
  price_extend_per_day integer NOT NULL DEFAULT 1,
  qris_image_url text NOT NULL DEFAULT '/assets/qris.png',
  qris_merchant_name text NOT NULL DEFAULT 'RYUGAXMODS',
  credit_price_idr integer NOT NULL DEFAULT 1000,
  min_topup_credits integer NOT NULL DEFAULT 5,
  admin_contact_url text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS announcement_text text DEFAULT '',
  ADD COLUMN IF NOT EXISTS announcement_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS announcement_type text NOT NULL DEFAULT 'slate',
  ADD COLUMN IF NOT EXISTS maintenance_mode boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS registration_open boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS default_signup_credits integer NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS price_1d integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS price_3d integer NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS price_7d integer NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS price_30d integer NOT NULL DEFAULT 15,
  ADD COLUMN IF NOT EXISTS price_extend_per_day integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS qris_image_url text NOT NULL DEFAULT '/assets/qris.png',
  ADD COLUMN IF NOT EXISTS qris_merchant_name text NOT NULL DEFAULT 'RYUGAXMODS',
  ADD COLUMN IF NOT EXISTS credit_price_idr integer NOT NULL DEFAULT 1000,
  ADD COLUMN IF NOT EXISTS min_topup_credits integer NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS admin_contact_url text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.app_settings'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%announcement_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.app_settings DROP CONSTRAINT %I', c.conname);
  END LOOP;
  ALTER TABLE public.app_settings
    ADD CONSTRAINT app_settings_ann_type_chk
    CHECK (announcement_type IN ('slate', 'amber', 'crimson', 'gold', 'info', 'warning'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.topup_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  user_email text,
  username text,
  credits integer NOT NULL CHECK (credits > 0),
  price_per_credit_idr integer NOT NULL CHECK (price_per_credit_idr >= 0),
  amount_idr bigint NOT NULL CHECK (amount_idr >= 0),
  transfer_note text NOT NULL,
  sender_name text DEFAULT '',
  reference_code text DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  admin_note text DEFAULT '',
  processed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.banned_hwids (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hwid text NOT NULL UNIQUE,
  reason text DEFAULT '',
  banned_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid,
  actor_email text,
  action text NOT NULL,
  target text DEFAULT '',
  detail text DEFAULT '',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS actor_id uuid,
  ADD COLUMN IF NOT EXISTS actor_email text,
  ADD COLUMN IF NOT EXISTS action text,
  ADD COLUMN IF NOT EXISTS target text DEFAULT '',
  ADD COLUMN IF NOT EXISTS detail text DEFAULT '',
  ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

-- 2. MIGRASI AMAN DATA LAMA
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='licenses' AND column_name='created_by'
  ) THEN
    EXECUTE 'UPDATE public.licenses SET owner_id = created_by WHERE owner_id IS NULL AND created_by IS NOT NULL';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='licenses' AND column_name='hwid'
  ) THEN
    EXECUTE 'UPDATE public.licenses SET hwids = ARRAY[hwid] WHERE COALESCE(array_length(hwids,1),0) = 0 AND NULLIF(trim(hwid), '''') IS NOT NULL';
  END IF;
END $$;

INSERT INTO public.app_settings (id, default_signup_credits)
VALUES (1, 2)
ON CONFLICT (id) DO NOTHING;

UPDATE public.app_settings SET default_signup_credits = 2
WHERE id = 1 AND default_signup_credits IS NULL;

INSERT INTO public.apps (name, slug, key_prefix, latest_version, notice_text)
VALUES ('RyugaXMods Core', 'ryugaxmods-core', 'RYUGA', '4.0.0', 'Aplikasi default untuk lisensi utama.')
ON CONFLICT (slug) DO NOTHING;

UPDATE public.licenses l
SET app_id = a.id, app_slug = a.slug
FROM public.apps a
WHERE a.slug = 'ryugaxmods-core' AND NULLIF(trim(COALESCE(l.app_slug, '')), '') IS NULL;

UPDATE public.profiles p
SET
  email = COALESCE(NULLIF(trim(p.email), ''), u.email),
  username = COALESCE(NULLIF(trim(p.username), ''), lower(regexp_replace(split_part(COALESCE(u.email, 'user'), '@', 1), '[^a-zA-Z0-9._-]', '', 'g'))),
  full_name = COALESCE(NULLIF(trim(p.full_name), ''), NULLIF(trim(u.raw_user_meta_data->>'full_name'), ''), split_part(COALESCE(u.email, 'Member'), '@', 1))
FROM auth.users u
WHERE u.id = p.id;

UPDATE public.licenses l
SET owner_email = u.email
FROM auth.users u
WHERE u.id = l.owner_id AND NULLIF(trim(COALESCE(l.owner_email, '')), '') IS NULL;

-- Indexes
CREATE INDEX IF NOT EXISTS idx_licenses_owner_id ON public.licenses(owner_id);
CREATE INDEX IF NOT EXISTS idx_licenses_app_slug ON public.licenses(app_slug);
CREATE INDEX IF NOT EXISTS idx_licenses_status ON public.licenses(status);
CREATE INDEX IF NOT EXISTS idx_licenses_expires_at ON public.licenses(expires_at);
CREATE INDEX IF NOT EXISTS idx_licenses_key_upper ON public.licenses(upper(license_key));
CREATE INDEX IF NOT EXISTS idx_topup_user_id ON public.topup_requests(user_id);
CREATE INDEX IF NOT EXISTS idx_topup_status ON public.topup_requests(status);
CREATE INDEX IF NOT EXISTS idx_audit_created_at ON public.audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_apps_slug ON public.apps(slug);

DO $$
BEGIN
  CREATE UNIQUE INDEX uq_licenses_key_upper ON public.licenses(upper(license_key));
EXCEPTION WHEN unique_violation OR duplicate_table THEN NULL;
END $$;

-- 3. HELPERS & TRIGGERS
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'admin'
      AND COALESCE(is_banned, false) = false
  );
$$;

CREATE OR REPLACE FUNCTION public.gen_ryuga_key(p_prefix text)
RETURNS text
LANGUAGE sql
VOLATILE
SET search_path = pg_catalog
AS $$
  SELECT upper(COALESCE(NULLIF(regexp_replace(trim(COALESCE(p_prefix, '')), '[^A-Za-z0-9]', '', 'g'), ''), 'RYUGA'))
    || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4))
    || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 9, 4))
    || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 17, 4));
$$;

CREATE OR REPLACE FUNCTION public.write_audit(
  p_action text,
  p_target text DEFAULT '',
  p_detail text DEFAULT '',
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_email text;
BEGIN
  SELECT email INTO v_email FROM public.profiles WHERE id = auth.uid();
  INSERT INTO public.audit_logs (actor_id, actor_email, action, target, detail, metadata)
  VALUES (
    auth.uid(),
    COALESCE(NULLIF(trim(v_email), ''), NULLIF(trim(auth.jwt()->>'email'), ''), 'system'),
    p_action,
    COALESCE(p_target, ''),
    COALESCE(p_detail, ''),
    COALESCE(p_metadata, '{}'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.fill_license_owner_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_row jsonb;
  v_uid uuid;
  v_email text;
BEGIN
  IF NULLIF(trim(COALESCE(NEW.owner_email, '')), '') IS NULL THEN
    v_row := to_jsonb(NEW);
    v_uid := COALESCE(
      NULLIF(v_row->>'owner_id', '')::uuid,
      auth.uid()
    );
    IF v_uid IS NOT NULL THEN
      SELECT u.email INTO v_email FROM auth.users u WHERE u.id = v_uid;
    END IF;
    NEW.owner_email := COALESCE(
      NULLIF(trim(v_email), ''),
      NULLIF(trim(auth.jwt()->>'email'), ''),
      v_uid::text,
      'unknown'
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_fill_license_owner_email ON public.licenses;
CREATE TRIGGER trg_fill_license_owner_email
  BEFORE INSERT ON public.licenses
  FOR EACH ROW EXECUTE FUNCTION public.fill_license_owner_email();

CREATE OR REPLACE FUNCTION public.fill_audit_actor_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_email text;
BEGIN
  IF NULLIF(trim(COALESCE(NEW.actor_email, '')), '') IS NULL THEN
    IF NEW.actor_id IS NOT NULL THEN
      SELECT u.email INTO v_email FROM auth.users u WHERE u.id = NEW.actor_id;
    END IF;
    NEW.actor_email := COALESCE(
      NULLIF(trim(v_email), ''),
      NULLIF(trim(auth.jwt()->>'email'), ''),
      'system'
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_fill_audit_actor_email ON public.audit_logs;
CREATE TRIGGER trg_fill_audit_actor_email
  BEFORE INSERT ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.fill_audit_actor_email();

-- Auto signup dengan bonus 2 kredit (membaca default_signup_credits dari app_settings)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_bonus integer;
BEGIN
  SELECT COALESCE(default_signup_credits, 2) INTO v_bonus
  FROM public.app_settings WHERE id = 1;

  INSERT INTO public.profiles (id, email, username, full_name, role, credits, is_banned)
  VALUES (
    NEW.id,
    NEW.email,
    lower(regexp_replace(split_part(COALESCE(NEW.email, 'user'), '@', 1), '[^a-zA-Z0-9._-]', '', 'g')),
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''), split_part(COALESCE(NEW.email, 'Member'), '@', 1)),
    'member',
    GREATEST(0, COALESCE(v_bonus, 2)),
    false
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 4. RLS POLICIES
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.apps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.licenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.topup_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.banned_hwids ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_select_self_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_self_or_admin" ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "apps_select_active_or_admin" ON public.apps;
CREATE POLICY "apps_select_active_or_admin" ON public.apps
  FOR SELECT TO authenticated
  USING (is_active = true OR public.is_admin());

DROP POLICY IF EXISTS "apps_admin_manage" ON public.apps;
CREATE POLICY "apps_admin_manage" ON public.apps
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "licenses_select_own_or_admin" ON public.licenses;
CREATE POLICY "licenses_select_own_or_admin" ON public.licenses
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "settings_select_all" ON public.app_settings;
CREATE POLICY "settings_select_all" ON public.app_settings
  FOR SELECT TO anon, authenticated
  USING (id = 1);

DROP POLICY IF EXISTS "topup_select_own_or_admin" ON public.topup_requests;
CREATE POLICY "topup_select_own_or_admin" ON public.topup_requests
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "banned_hwids_admin_all" ON public.banned_hwids;
CREATE POLICY "banned_hwids_admin_all" ON public.banned_hwids
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "audit_admin_select" ON public.audit_logs;
CREATE POLICY "audit_admin_select" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- 5. CORE RPCs
CREATE OR REPLACE FUNCTION public.ensure_my_profile()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_u record;
  v_p public.profiles;
  v_bonus integer;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Belum login.');
  END IF;

  SELECT id, email, raw_user_meta_data INTO v_u FROM auth.users WHERE id = v_uid;
  SELECT COALESCE(default_signup_credits, 2) INTO v_bonus FROM public.app_settings WHERE id = 1;

  INSERT INTO public.profiles (id, email, username, full_name, role, credits, is_banned)
  VALUES (
    v_uid,
    v_u.email,
    lower(regexp_replace(split_part(COALESCE(v_u.email, 'user'), '@', 1), '[^a-zA-Z0-9._-]', '', 'g')),
    COALESCE(NULLIF(trim(v_u.raw_user_meta_data->>'full_name'), ''), split_part(COALESCE(v_u.email, 'Member'), '@', 1)),
    'member',
    GREATEST(0, COALESCE(v_bonus, 2)),
    false
  )
  ON CONFLICT (id) DO UPDATE SET
    email = COALESCE(NULLIF(trim(public.profiles.email), ''), EXCLUDED.email),
    username = COALESCE(NULLIF(trim(public.profiles.username), ''), EXCLUDED.username),
    full_name = COALESCE(NULLIF(trim(public.profiles.full_name), ''), EXCLUDED.full_name),
    updated_at = now()
  RETURNING * INTO v_p;

  RETURN to_jsonb(v_p);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_public_settings()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT to_jsonb(s) FROM public.app_settings s WHERE s.id = 1;
$$;

-- 6. KEY MANAGEMENT RPCs (MULTI-APP + ASSIGN MEMBER)
DROP FUNCTION IF EXISTS public.generate_keys(integer, integer, integer, text, text);
DROP FUNCTION IF EXISTS public.generate_keys(text, integer, integer, integer, text, text);
DROP FUNCTION IF EXISTS public.generate_keys(text, integer, integer, integer, text, text, text);

CREATE OR REPLACE FUNCTION public.generate_keys(
  p_app_slug text,
  p_days integer,
  p_qty integer,
  p_max_devices integer DEFAULT 1,
  p_note text DEFAULT '',
  p_custom_prefix text DEFAULT NULL,
  p_target_email text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof public.profiles;
  v_owner public.profiles;
  v_set public.app_settings;
  v_app public.apps;
  v_is_admin boolean;
  v_owner_id uuid;
  v_owner_email text;
  v_unit integer := 0;
  v_cost integer := 0;
  v_prefix text;
  v_keys text[] := '{}';
  v_key text;
  v_exp timestamptz;
  i integer;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Silakan login terlebih dahulu.');
  END IF;

  SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Profil tidak ditemukan.');
  END IF;
  IF COALESCE(v_prof.is_banned, false) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Akun Anda sedang ditangguhkan.');
  END IF;

  SELECT * INTO v_set FROM public.app_settings WHERE id = 1;
  v_is_admin := (v_prof.role = 'admin');

  IF NOT v_is_admin AND v_set.maintenance_mode THEN
    RETURN jsonb_build_object('success', false, 'message', 'Sistem sedang maintenance. Transaksi member dijeda.');
  END IF;

  SELECT * INTO v_app FROM public.apps WHERE slug = lower(trim(COALESCE(p_app_slug, '')));
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Aplikasi tidak ditemukan.');
  END IF;
  IF NOT v_is_admin AND NOT v_app.is_active THEN
    RETURN jsonb_build_object('success', false, 'message', 'Aplikasi ini sedang dinonaktifkan.');
  END IF;

  IF p_qty IS NULL OR p_qty < 1 OR (NOT v_is_admin AND p_qty > 10) OR (v_is_admin AND p_qty > 100) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Jumlah key di luar batas yang diizinkan.');
  END IF;
  IF p_max_devices IS NULL OR p_max_devices < 1 OR (NOT v_is_admin AND p_max_devices > 5) OR (v_is_admin AND p_max_devices > 50) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Batas perangkat HWID tidak valid.');
  END IF;
  IF p_days IS NULL OR p_days < 1 OR p_days > 3650 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Durasi hari tidak valid (1-3650).');
  END IF;

  v_owner_id := v_uid;
  v_owner_email := COALESCE(NULLIF(trim(v_prof.email), ''), NULLIF(trim(auth.jwt()->>'email'), ''), 'unknown');

  IF v_is_admin AND NULLIF(trim(COALESCE(p_target_email, '')), '') IS NOT NULL THEN
    SELECT * INTO v_owner FROM public.profiles WHERE lower(email) = lower(trim(p_target_email)) LIMIT 1;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('success', false, 'message', 'Email member tujuan tidak ditemukan.');
    END IF;
    v_owner_id := v_owner.id;
    v_owner_email := v_owner.email;
  END IF;

  IF NOT v_is_admin THEN
    IF p_days = 1 THEN v_unit := v_set.price_1d;
    ELSIF p_days = 3 THEN v_unit := v_set.price_3d;
    ELSIF p_days = 7 THEN v_unit := v_set.price_7d;
    ELSIF p_days = 30 THEN v_unit := v_set.price_30d;
    ELSE
      RETURN jsonb_build_object('success', false, 'message', 'Member hanya dapat memilih paket 1, 3, 7, atau 30 hari.');
    END IF;
    v_cost := v_unit * p_qty;
    IF v_prof.credits < v_cost THEN
      RETURN jsonb_build_object('success', false, 'message', format('Kredit tidak cukup. Butuh %s kredit, saldo Anda %s kredit.', v_cost, v_prof.credits));
    END IF;
    UPDATE public.profiles SET credits = credits - v_cost, updated_at = now()
    WHERE id = v_uid RETURNING * INTO v_prof;
  END IF;

  v_prefix := CASE
    WHEN v_is_admin AND NULLIF(trim(COALESCE(p_custom_prefix, '')), '') IS NOT NULL
      THEN left(upper(regexp_replace(trim(p_custom_prefix), '[^A-Za-z0-9]', '', 'g')), 10)
    ELSE v_app.key_prefix
  END;

  v_exp := now() + make_interval(days => p_days);

  FOR i IN 1..p_qty LOOP
    LOOP
      v_key := public.gen_ryuga_key(v_prefix);
      EXIT WHEN NOT EXISTS (SELECT 1 FROM public.licenses WHERE upper(license_key) = upper(v_key));
    END LOOP;

    INSERT INTO public.licenses (
      license_key, app_id, app_slug, owner_id, owner_email,
      duration_days, expires_at, status, max_devices, hwids, note
    ) VALUES (
      v_key, v_app.id, v_app.slug, v_owner_id, v_owner_email,
      p_days, v_exp, 'active', p_max_devices, '{}', COALESCE(left(trim(p_note), 160), '')
    );
    v_keys := array_append(v_keys, v_key);
  END LOOP;

  PERFORM public.write_audit(
    'GENERATE',
    v_app.slug,
    format('Generate %s key (%s hari) untuk %s — biaya %s kredit', p_qty, p_days, v_owner_email, v_cost),
    jsonb_build_object('app_slug', v_app.slug, 'qty', p_qty, 'days', p_days, 'cost', v_cost, 'owner_email', v_owner_email)
  );

  RETURN jsonb_build_object(
    'success', true,
    'message', format('%s key berhasil diterbitkan untuk %s.', p_qty, v_app.name),
    'keys', to_jsonb(v_keys),
    'credits_spent', v_cost,
    'remaining_credits', v_prof.credits,
    'expires_at', v_exp
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.extend_key(p_license_id uuid, p_days integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof public.profiles;
  v_set public.app_settings;
  v_lic public.licenses;
  v_is_admin boolean;
  v_cost integer := 0;
  v_exp timestamptz;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('success', false, 'message', 'Belum login.'); END IF;

  SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF COALESCE(v_prof.is_banned, false) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Akun Anda sedang ditangguhkan.');
  END IF;

  v_is_admin := (v_prof.role = 'admin');
  SELECT * INTO v_set FROM public.app_settings WHERE id = 1;
  IF NOT v_is_admin AND v_set.maintenance_mode THEN
    RETURN jsonb_build_object('success', false, 'message', 'Sistem sedang maintenance.');
  END IF;

  SELECT * INTO v_lic FROM public.licenses WHERE id = p_license_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'message', 'License key tidak ditemukan.'); END IF;
  IF NOT v_is_admin AND v_lic.owner_id IS DISTINCT FROM v_uid THEN
    RETURN jsonb_build_object('success', false, 'message', 'Anda tidak memiliki akses ke key ini.');
  END IF;
  IF NOT v_is_admin AND v_lic.status = 'revoked' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Key revoked hanya dapat dipulihkan Administrator.');
  END IF;
  IF p_days IS NULL OR p_days < 1 OR p_days > 3650 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Tambahan hari tidak valid.');
  END IF;

  IF NOT v_is_admin THEN
    v_cost := CASE p_days
      WHEN 1 THEN v_set.price_1d
      WHEN 3 THEN v_set.price_3d
      WHEN 7 THEN v_set.price_7d
      WHEN 30 THEN v_set.price_30d
      ELSE GREATEST(0, v_set.price_extend_per_day) * p_days
    END;
    IF v_prof.credits < v_cost THEN
      RETURN jsonb_build_object('success', false, 'message', format('Kredit tidak cukup. Butuh %s kredit.', v_cost));
    END IF;
    UPDATE public.profiles SET credits = credits - v_cost, updated_at = now()
    WHERE id = v_uid RETURNING * INTO v_prof;
  END IF;

  v_exp := GREATEST(COALESCE(v_lic.expires_at, now()), now()) + make_interval(days => p_days);
  UPDATE public.licenses
  SET expires_at = v_exp,
      duration_days = GREATEST(1, COALESCE(duration_days, 0) + p_days),
      status = 'active',
      revoke_reason = CASE WHEN status = 'revoked' THEN '' ELSE revoke_reason END,
      revoked_at = CASE WHEN status = 'revoked' THEN NULL ELSE revoked_at END,
      updated_at = now()
  WHERE id = p_license_id;

  PERFORM public.write_audit('EXTEND', v_lic.license_key, format('Extend +%s hari (biaya %s kredit)', p_days, v_cost));

  RETURN jsonb_build_object(
    'success', true,
    'message', format('Key diperpanjang +%s hari.', p_days),
    'new_expires_at', v_exp,
    'credits_spent', v_cost,
    'remaining_credits', v_prof.credits
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_key(p_license_id uuid, p_reason text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE v_lic public.licenses;
BEGIN
  IF auth.uid() IS NULL THEN RETURN jsonb_build_object('success', false, 'message', 'Belum login.'); END IF;
  SELECT * INTO v_lic FROM public.licenses WHERE id = p_license_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'message', 'Key tidak ditemukan.'); END IF;
  IF NOT public.is_admin() AND v_lic.owner_id IS DISTINCT FROM auth.uid() THEN
    RETURN jsonb_build_object('success', false, 'message', 'Akses ditolak.');
  END IF;

  UPDATE public.licenses
  SET status = 'revoked',
      revoke_reason = COALESCE(NULLIF(left(trim(p_reason), 200), ''), 'Dicabut melalui console'),
      revoked_at = now(),
      updated_at = now()
  WHERE id = p_license_id;

  PERFORM public.write_audit('REVOKE', v_lic.license_key, COALESCE(NULLIF(trim(p_reason), ''), 'Dicabut manual'));
  RETURN jsonb_build_object('success', true, 'message', 'License key berhasil dicabut.');
END;
$$;

CREATE OR REPLACE FUNCTION public.restore_key(p_license_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE v_lic public.licenses;
BEGIN
  IF NOT public.is_admin() THEN RETURN jsonb_build_object('success', false, 'message', 'Khusus Administrator.'); END IF;
  SELECT * INTO v_lic FROM public.licenses WHERE id = p_license_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'message', 'Key tidak ditemukan.'); END IF;

  UPDATE public.licenses
  SET status = CASE WHEN expires_at > now() THEN 'active' ELSE 'expired' END,
      revoke_reason = '',
      revoked_at = NULL,
      updated_at = now()
  WHERE id = p_license_id;

  PERFORM public.write_audit('RESTORE', v_lic.license_key, 'Key dipulihkan Administrator');
  RETURN jsonb_build_object('success', true, 'message', 'License key berhasil dipulihkan.');
END;
$$;

CREATE OR REPLACE FUNCTION public.reset_hwid(p_license_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE v_lic public.licenses;
BEGIN
  IF auth.uid() IS NULL THEN RETURN jsonb_build_object('success', false, 'message', 'Belum login.'); END IF;
  SELECT * INTO v_lic FROM public.licenses WHERE id = p_license_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'message', 'Key tidak ditemukan.'); END IF;
  IF NOT public.is_admin() AND v_lic.owner_id IS DISTINCT FROM auth.uid() THEN
    RETURN jsonb_build_object('success', false, 'message', 'Akses ditolak.');
  END IF;

  UPDATE public.licenses SET hwids = '{}', updated_at = now() WHERE id = p_license_id;
  PERFORM public.write_audit('RESET_HWID', v_lic.license_key, 'Seluruh ikatan perangkat dikosongkan');
  RETURN jsonb_build_object('success', true, 'message', 'HWID berhasil direset.');
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_key(p_license_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE v_lic public.licenses;
BEGIN
  IF NOT public.is_admin() THEN RETURN jsonb_build_object('success', false, 'message', 'Khusus Administrator.'); END IF;
  SELECT * INTO v_lic FROM public.licenses WHERE id = p_license_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'message', 'Key tidak ditemukan.'); END IF;

  DELETE FROM public.licenses WHERE id = p_license_id;
  PERFORM public.write_audit('DELETE_KEY', v_lic.license_key, 'Dihapus permanen dari database');
  RETURN jsonb_build_object('success', true, 'message', 'Key dihapus permanen.');
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_update_license_meta(
  p_license_id uuid,
  p_max_devices integer,
  p_note text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE v_lic public.licenses;
BEGIN
  IF NOT public.is_admin() THEN RETURN jsonb_build_object('success', false, 'message', 'Khusus Administrator.'); END IF;
  IF p_max_devices IS NULL OR p_max_devices < 1 OR p_max_devices > 50 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Batas HWID harus antara 1–50.');
  END IF;
  SELECT * INTO v_lic FROM public.licenses WHERE id = p_license_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'message', 'Key tidak ditemukan.'); END IF;

  UPDATE public.licenses
  SET max_devices = p_max_devices,
      note = left(trim(COALESCE(p_note, '')), 160),
      updated_at = now()
  WHERE id = p_license_id;

  PERFORM public.write_audit('UPDATE_KEY', v_lic.license_key, format('max_devices=%s note=%s', p_max_devices, left(trim(COALESCE(p_note, '')), 80)));
  RETURN jsonb_build_object('success', true, 'message', 'Metadata lisensi diperbarui.');
END;
$$;

-- 7. MANUAL QRIS TOP-UP REQUEST RPCs
CREATE OR REPLACE FUNCTION public.request_topup(
  p_credits integer,
  p_transfer_note text,
  p_sender_name text DEFAULT '',
  p_reference text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof public.profiles;
  v_set public.app_settings;
  v_req public.topup_requests;
  v_note text;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('success', false, 'message', 'Silakan login terlebih dahulu.'); END IF;
  SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid;
  IF COALESCE(v_prof.is_banned, false) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Akun Anda sedang ditangguhkan.');
  END IF;

  SELECT * INTO v_set FROM public.app_settings WHERE id = 1;
  IF p_credits IS NULL OR p_credits < GREATEST(1, v_set.min_topup_credits) THEN
    RETURN jsonb_build_object('success', false, 'message', format('Minimal pembelian adalah %s kredit.', v_set.min_topup_credits));
  END IF;
  IF p_credits > 10000 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Maksimal 10.000 kredit per tiket.');
  END IF;

  v_note := left(trim(COALESCE(p_transfer_note, '')), 200);
  IF v_note = '' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Catatan transfer wajib diisi.');
  END IF;

  INSERT INTO public.topup_requests (
    user_id, user_email, username, credits, price_per_credit_idr,
    amount_idr, transfer_note, sender_name, reference_code, status
  ) VALUES (
    v_uid, v_prof.email, v_prof.username, p_credits, v_set.credit_price_idr,
    p_credits::bigint * v_set.credit_price_idr::bigint,
    v_note,
    left(trim(COALESCE(p_sender_name, '')), 100),
    left(trim(COALESCE(p_reference, '')), 100),
    'pending'
  ) RETURNING * INTO v_req;

  PERFORM public.write_audit(
    'TOPUP_REQUEST',
    COALESCE(v_prof.email, v_uid::text),
    format('Pengajuan %s kredit (Rp %s) — catatan: %s', p_credits, v_req.amount_idr, v_note)
  );

  RETURN jsonb_build_object(
    'success', true,
    'message', 'Konfirmasi top-up terkirim. Menunggu verifikasi manual Admin.',
    'request', to_jsonb(v_req)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_process_topup(
  p_request_id uuid,
  p_decision text,
  p_admin_note text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_req public.topup_requests;
  v_dec text := lower(trim(COALESCE(p_decision, '')));
BEGIN
  IF NOT public.is_admin() THEN RETURN jsonb_build_object('success', false, 'message', 'Khusus Administrator.'); END IF;
  SELECT * INTO v_req FROM public.topup_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'message', 'Tiket tidak ditemukan.'); END IF;
  IF v_req.status <> 'pending' THEN
    RETURN jsonb_build_object('success', false, 'message', format('Tiket ini sudah diproses (%s).', v_req.status));
  END IF;

  IF v_dec = 'approve' THEN
    UPDATE public.profiles
    SET credits = credits + v_req.credits, updated_at = now()
    WHERE id = v_req.user_id;

    UPDATE public.topup_requests
    SET status = 'approved',
        admin_note = left(trim(COALESCE(NULLIF(p_admin_note, ''), 'Terverifikasi dan kredit ditambahkan')), 200),
        processed_by = auth.uid(),
        processed_at = now(),
        updated_at = now()
    WHERE id = p_request_id;

    PERFORM public.write_audit(
      'TOPUP_APPROVE',
      COALESCE(v_req.user_email, v_req.user_id::text),
      format('Approve +%s kredit (Rp %s) — catatan: %s', v_req.credits, v_req.amount_idr, v_req.transfer_note)
    );
    RETURN jsonb_build_object('success', true, 'message', format('Approve +%s kredit ke %s berhasil.', v_req.credits, COALESCE(v_req.user_email, 'member')));
  ELSIF v_dec = 'reject' THEN
    UPDATE public.topup_requests
    SET status = 'rejected',
        admin_note = left(trim(COALESCE(NULLIF(p_admin_note, ''), 'Pembayaran / catatan transfer tidak ditemukan')), 200),
        processed_by = auth.uid(),
        processed_at = now(),
        updated_at = now()
    WHERE id = p_request_id;

    PERFORM public.write_audit(
      'TOPUP_REJECT',
      COALESCE(v_req.user_email, v_req.user_id::text),
      format('Reject %s kredit — alasan: %s', v_req.credits, COALESCE(NULLIF(trim(p_admin_note), ''), 'Tidak cocok'))
    );
    RETURN jsonb_build_object('success', true, 'message', 'Tiket top-up ditolak.');
  END IF;

  RETURN jsonb_build_object('success', false, 'message', 'Keputusan tidak valid.');
END;
$$;

-- 8. ADMIN SUITE RPCs
CREATE OR REPLACE FUNCTION public.admin_upsert_app(
  p_id uuid,
  p_name text,
  p_slug text,
  p_key_prefix text,
  p_latest_version text DEFAULT '1.0.0',
  p_download_url text DEFAULT '',
  p_notice_text text DEFAULT '',
  p_is_active boolean DEFAULT true,
  p_is_maintenance boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_slug text := lower(regexp_replace(trim(COALESCE(p_slug, '')), '[^a-z0-9-]', '', 'g'));
  v_prefix text := left(upper(regexp_replace(trim(COALESCE(p_key_prefix, '')), '[^A-Za-z0-9]', '', 'g')), 10);
  v_app public.apps;
BEGIN
  IF NOT public.is_admin() THEN RETURN jsonb_build_object('success', false, 'message', 'Khusus Administrator.'); END IF;
  IF trim(COALESCE(p_name, '')) = '' OR v_slug = '' OR char_length(v_prefix) < 2 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Nama, slug (huruf kecil/angka/-), dan prefix (min 2 karakter) wajib diisi.');
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.apps (name, slug, key_prefix, latest_version, download_url, notice_text, is_active, is_maintenance, created_by)
    VALUES (
      trim(p_name), v_slug, v_prefix,
      COALESCE(NULLIF(trim(p_latest_version), ''), '1.0.0'),
      trim(COALESCE(p_download_url, '')),
      trim(COALESCE(p_notice_text, '')),
      COALESCE(p_is_active, true),
      COALESCE(p_is_maintenance, false),
      auth.uid()
    )
    RETURNING * INTO v_app;
    PERFORM public.write_audit('APP_CREATE', v_app.slug, format('Daftarkan aplikasi %s (%s)', v_app.name, v_app.key_prefix));
  ELSE
    UPDATE public.apps
    SET name = trim(p_name),
        slug = v_slug,
        key_prefix = v_prefix,
        latest_version = COALESCE(NULLIF(trim(p_latest_version), ''), '1.0.0'),
        download_url = trim(COALESCE(p_download_url, '')),
        notice_text = trim(COALESCE(p_notice_text, '')),
        is_active = COALESCE(p_is_active, true),
        is_maintenance = COALESCE(p_is_maintenance, false),
        updated_at = now()
    WHERE id = p_id
    RETURNING * INTO v_app;
    IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'message', 'Aplikasi tidak ditemukan.'); END IF;
    UPDATE public.licenses SET app_slug = v_app.slug WHERE app_id = v_app.id;
    PERFORM public.write_audit('APP_UPDATE', v_app.slug, format('Update aplikasi %s', v_app.name));
  END IF;

  RETURN jsonb_build_object('success', true, 'message', format('Aplikasi %s tersimpan.', v_app.name), 'app', to_jsonb(v_app));
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('success', false, 'message', 'Slug aplikasi sudah dipakai. Gunakan slug lain.');
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_delete_app(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE v_app public.apps;
BEGIN
  IF NOT public.is_admin() THEN RETURN jsonb_build_object('success', false, 'message', 'Khusus Administrator.'); END IF;
  SELECT * INTO v_app FROM public.apps WHERE id = p_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'message', 'Aplikasi tidak ditemukan.'); END IF;
  DELETE FROM public.apps WHERE id = p_id;
  PERFORM public.write_audit('APP_DELETE', v_app.slug, format('Hapus aplikasi %s', v_app.name));
  RETURN jsonb_build_object('success', true, 'message', 'Aplikasi dihapus.');
END;
$$;

DROP FUNCTION IF EXISTS public.admin_bulk_extend_active(integer);
CREATE OR REPLACE FUNCTION public.admin_bulk_extend_active(p_days integer, p_app_slug text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE v_cnt integer;
BEGIN
  IF NOT public.is_admin() THEN RETURN jsonb_build_object('success', false, 'message', 'Khusus Administrator.'); END IF;
  IF p_days IS NULL OR p_days < 1 OR p_days > 365 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Hari kompensasi harus 1–365.');
  END IF;

  UPDATE public.licenses
  SET expires_at = expires_at + make_interval(days => p_days),
      duration_days = GREATEST(1, COALESCE(duration_days, 0) + p_days),
      updated_at = now()
  WHERE status = 'active'
    AND expires_at > now()
    AND (NULLIF(trim(COALESCE(p_app_slug, '')), '') IS NULL OR app_slug = lower(trim(p_app_slug)));
  GET DIAGNOSTICS v_cnt = ROW_COUNT;

  PERFORM public.write_audit('BULK_EXTEND', COALESCE(NULLIF(trim(p_app_slug), ''), 'ALL_APPS'), format('+%s hari ke %s key aktif', p_days, v_cnt));
  RETURN jsonb_build_object('success', true, 'message', format('%s key aktif diperpanjang +%s hari.', v_cnt, p_days), 'count', v_cnt);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_bulk_extend_selected(p_ids uuid[], p_days integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE v_cnt integer;
BEGIN
  IF NOT public.is_admin() THEN RETURN jsonb_build_object('success', false, 'message', 'Khusus Administrator.'); END IF;
  IF p_days IS NULL OR p_days < 1 OR p_days > 365 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Hari harus 1–365.');
  END IF;
  UPDATE public.licenses
  SET expires_at = GREATEST(COALESCE(expires_at, now()), now()) + make_interval(days => p_days),
      duration_days = GREATEST(1, COALESCE(duration_days, 0) + p_days),
      status = 'active',
      revoke_reason = CASE WHEN status = 'revoked' THEN '' ELSE revoke_reason END,
      revoked_at = CASE WHEN status = 'revoked' THEN NULL ELSE revoked_at END,
      updated_at = now()
  WHERE id = ANY(COALESCE(p_ids, '{}'));
  GET DIAGNOSTICS v_cnt = ROW_COUNT;
  PERFORM public.write_audit('BULK_EXTEND', 'SELECTED', format('+%s hari ke %s key terpilih', p_days, v_cnt));
  RETURN jsonb_build_object('success', true, 'message', format('%s key terpilih diperpanjang +%s hari.', v_cnt, p_days), 'count', v_cnt);
END;
$$;

DROP FUNCTION IF EXISTS public.admin_bulk_revoke_expired();
CREATE OR REPLACE FUNCTION public.admin_bulk_revoke_expired(p_app_slug text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE v_cnt integer;
BEGIN
  IF NOT public.is_admin() THEN RETURN jsonb_build_object('success', false, 'message', 'Khusus Administrator.'); END IF;
  UPDATE public.licenses
  SET status = 'revoked', revoke_reason = 'Pembersihan massal key kedaluwarsa', revoked_at = now(), updated_at = now()
  WHERE status <> 'revoked'
    AND expires_at <= now()
    AND (NULLIF(trim(COALESCE(p_app_slug, '')), '') IS NULL OR app_slug = lower(trim(p_app_slug)));
  GET DIAGNOSTICS v_cnt = ROW_COUNT;

  PERFORM public.write_audit('BULK_REVOKE', COALESCE(NULLIF(trim(p_app_slug), ''), 'ALL_APPS'), format('Revoke %s key expired', v_cnt));
  RETURN jsonb_build_object('success', true, 'message', format('%s key kedaluwarsa berhasil direvoke.', v_cnt), 'count', v_cnt);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_bulk_revoke_selected(p_ids uuid[], p_reason text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE v_cnt integer;
BEGIN
  IF NOT public.is_admin() THEN RETURN jsonb_build_object('success', false, 'message', 'Khusus Administrator.'); END IF;
  UPDATE public.licenses
  SET status = 'revoked',
      revoke_reason = COALESCE(NULLIF(left(trim(p_reason), 200), ''), 'Bulk revoke Administrator'),
      revoked_at = now(),
      updated_at = now()
  WHERE id = ANY(COALESCE(p_ids, '{}'));
  GET DIAGNOSTICS v_cnt = ROW_COUNT;
  PERFORM public.write_audit('BULK_REVOKE', 'SELECTED', format('Revoke %s key terpilih', v_cnt));
  RETURN jsonb_build_object('success', true, 'message', format('%s key terpilih berhasil direvoke.', v_cnt), 'count', v_cnt);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_adjust_credits(
  p_user_id uuid,
  p_mode text,
  p_amount integer,
  p_note text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_t public.profiles;
  v_new integer;
BEGIN
  IF NOT public.is_admin() THEN RETURN jsonb_build_object('success', false, 'message', 'Khusus Administrator.'); END IF;
  IF p_amount IS NULL OR p_amount < 0 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Nominal kredit harus >= 0.');
  END IF;

  SELECT * INTO v_t FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'message', 'User tidak ditemukan.'); END IF;

  IF p_mode = 'add' THEN v_new := v_t.credits + p_amount;
  ELSIF p_mode = 'deduct' THEN v_new := GREATEST(0, v_t.credits - p_amount);
  ELSIF p_mode = 'set' THEN v_new := p_amount;
  ELSE RETURN jsonb_build_object('success', false, 'message', 'Mode tidak valid.');
  END IF;

  UPDATE public.profiles SET credits = v_new, updated_at = now() WHERE id = p_user_id;
  PERFORM public.write_audit('ADJUST_CREDITS', COALESCE(v_t.email, p_user_id::text), format('%s %s -> saldo %s (%s)', upper(p_mode), p_amount, v_new, COALESCE(NULLIF(trim(p_note), ''), '-')));
  RETURN jsonb_build_object('success', true, 'message', format('Saldo %s diperbarui menjadi %s kredit.', COALESCE(v_t.email, 'member'), v_new), 'new_credits', v_new);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_mass_bonus_credits(p_amount integer, p_note text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE v_cnt integer;
BEGIN
  IF NOT public.is_admin() THEN RETURN jsonb_build_object('success', false, 'message', 'Khusus Administrator.'); END IF;
  IF p_amount IS NULL OR p_amount < 1 OR p_amount > 1000 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Bonus harus 1–1000 kredit.');
  END IF;

  UPDATE public.profiles
  SET credits = credits + p_amount, updated_at = now()
  WHERE role = 'member' AND COALESCE(is_banned, false) = false;
  GET DIAGNOSTICS v_cnt = ROW_COUNT;

  PERFORM public.write_audit('MASS_BONUS', 'ALL_MEMBERS', format('Bonus +%s kredit ke %s member aktif (%s)', p_amount, v_cnt, COALESCE(NULLIF(trim(p_note), ''), '-')));
  RETURN jsonb_build_object('success', true, 'message', format('Bonus +%s kredit dikirim ke %s member aktif.', p_amount, v_cnt), 'count', v_cnt);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_update_user(
  p_user_id uuid,
  p_role text,
  p_is_banned boolean,
  p_note text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE v_t public.profiles;
BEGIN
  IF NOT public.is_admin() THEN RETURN jsonb_build_object('success', false, 'message', 'Khusus Administrator.'); END IF;
  IF p_user_id = auth.uid() AND (p_role <> 'admin' OR COALESCE(p_is_banned, false)) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Tidak dapat mencabut akses admin atau membanned akun sendiri.');
  END IF;
  IF p_role NOT IN ('member', 'admin') THEN
    RETURN jsonb_build_object('success', false, 'message', 'Role tidak valid.');
  END IF;

  SELECT * INTO v_t FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'message', 'Akun tidak ditemukan.'); END IF;

  UPDATE public.profiles
  SET role = p_role,
      is_banned = COALESCE(p_is_banned, false),
      ban_reason = CASE WHEN COALESCE(p_is_banned, false) THEN left(trim(COALESCE(p_note, '')), 160) ELSE '' END,
      updated_at = now()
  WHERE id = p_user_id;

  PERFORM public.write_audit('UPDATE_USER', COALESCE(v_t.email, p_user_id::text), format('role=%s banned=%s %s', p_role, COALESCE(p_is_banned, false), COALESCE(trim(p_note), '')));
  RETURN jsonb_build_object('success', true, 'message', 'Status akun berhasil diperbarui.');
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_update_settings(p_settings jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE v_out public.app_settings;
BEGIN
  IF NOT public.is_admin() THEN RETURN jsonb_build_object('success', false, 'message', 'Khusus Administrator.'); END IF;

  UPDATE public.app_settings
  SET
    announcement_text      = COALESCE(p_settings->>'announcement_text', announcement_text),
    announcement_enabled   = COALESCE((p_settings->>'announcement_enabled')::boolean, announcement_enabled),
    announcement_type      = COALESCE(NULLIF(p_settings->>'announcement_type', ''), announcement_type),
    maintenance_mode       = COALESCE((p_settings->>'maintenance_mode')::boolean, maintenance_mode),
    registration_open      = COALESCE((p_settings->>'registration_open')::boolean, registration_open),
    default_signup_credits = GREATEST(0, COALESCE((p_settings->>'default_signup_credits')::integer, default_signup_credits)),
    price_1d               = GREATEST(0, COALESCE((p_settings->>'price_1d')::integer, price_1d)),
    price_3d               = GREATEST(0, COALESCE((p_settings->>'price_3d')::integer, price_3d)),
    price_7d               = GREATEST(0, COALESCE((p_settings->>'price_7d')::integer, price_7d)),
    price_30d              = GREATEST(0, COALESCE((p_settings->>'price_30d')::integer, price_30d)),
    price_extend_per_day   = GREATEST(0, COALESCE((p_settings->>'price_extend_per_day')::integer, price_extend_per_day)),
    qris_image_url         = COALESCE(NULLIF(trim(p_settings->>'qris_image_url'), ''), qris_image_url),
    qris_merchant_name     = COALESCE(NULLIF(trim(p_settings->>'qris_merchant_name'), ''), qris_merchant_name),
    credit_price_idr       = GREATEST(100, COALESCE((p_settings->>'credit_price_idr')::integer, credit_price_idr)),
    min_topup_credits      = GREATEST(1, COALESCE((p_settings->>'min_topup_credits')::integer, min_topup_credits)),
    admin_contact_url      = COALESCE(trim(p_settings->>'admin_contact_url'), admin_contact_url),
    updated_at             = now()
  WHERE id = 1
  RETURNING * INTO v_out;

  PERFORM public.write_audit('UPDATE_SETTINGS', 'app_settings', 'Pengaturan global, bonus daftar, & QRIS diperbarui');
  RETURN jsonb_build_object('success', true, 'message', 'Pengaturan global diterapkan real-time.', 'settings', to_jsonb(v_out));
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_toggle_hwid_ban(p_action text, p_hwid text, p_reason text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE v_hwid text := trim(COALESCE(p_hwid, ''));
BEGIN
  IF NOT public.is_admin() THEN RETURN jsonb_build_object('success', false, 'message', 'Khusus Administrator.'); END IF;
  IF v_hwid = '' THEN RETURN jsonb_build_object('success', false, 'message', 'HWID wajib diisi.'); END IF;

  IF lower(p_action) = 'ban' THEN
    INSERT INTO public.banned_hwids (hwid, reason, banned_by)
    VALUES (v_hwid, left(trim(COALESCE(p_reason, 'Diblokir Administrator')), 200), auth.uid())
    ON CONFLICT (hwid) DO UPDATE SET reason = EXCLUDED.reason, banned_by = auth.uid();
    PERFORM public.write_audit('HWID_BAN', v_hwid, COALESCE(NULLIF(trim(p_reason), ''), 'Blacklist global'));
    RETURN jsonb_build_object('success', true, 'message', 'HWID masuk daftar blokir global.');
  ELSIF lower(p_action) = 'unban' THEN
    DELETE FROM public.banned_hwids WHERE hwid = v_hwid;
    PERFORM public.write_audit('HWID_UNBAN', v_hwid, 'Dihapus dari blacklist');
    RETURN jsonb_build_object('success', true, 'message', 'Blokir HWID dicabut.');
  END IF;

  RETURN jsonb_build_object('success', false, 'message', 'Aksi tidak valid.');
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_purge_logs(p_days integer DEFAULT 90)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE v_cnt integer;
BEGIN
  IF NOT public.is_admin() THEN RETURN jsonb_build_object('success', false, 'message', 'Khusus Administrator.'); END IF;
  IF p_days IS NULL OR p_days < 0 THEN RETURN jsonb_build_object('success', false, 'message', 'Hari tidak valid.'); END IF;

  DELETE FROM public.audit_logs WHERE created_at < (now() - make_interval(days => p_days));
  GET DIAGNOSTICS v_cnt = ROW_COUNT;
  PERFORM public.write_audit('PURGE_LOGS', 'audit_logs', format('Hapus %s log lebih lama dari %s hari', v_cnt, p_days));
  RETURN jsonb_build_object('success', true, 'message', format('%s baris log dibersihkan.', v_cnt), 'count', v_cnt);
END;
$$;

-- 9. PUBLIC CLIENT VERIFICATION RPCs (DIPANGGIL APLIKASI LUAR)
CREATE OR REPLACE FUNCTION public.verify_app_license(
  p_app_slug text,
  p_license_key text,
  p_hwid text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_slug text := lower(trim(COALESCE(p_app_slug, '')));
  v_key text := upper(trim(COALESCE(p_license_key, '')));
  v_hwid text := NULLIF(trim(COALESCE(p_hwid, '')), '');
  v_app public.apps;
  v_lic public.licenses;
  v_hwids text[];
  v_used integer;
BEGIN
  IF v_slug = '' OR v_key = '' THEN
    RETURN jsonb_build_object('valid', false, 'code', 'INVALID_INPUT', 'message', 'app_slug dan license_key wajib diisi.');
  END IF;

  IF v_hwid IS NOT NULL AND EXISTS (SELECT 1 FROM public.banned_hwids WHERE hwid = v_hwid) THEN
    RETURN jsonb_build_object('valid', false, 'code', 'HWID_BANNED', 'message', 'Perangkat ini diblokir secara permanen oleh sistem.');
  END IF;

  SELECT * INTO v_app FROM public.apps WHERE slug = v_slug;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('valid', false, 'code', 'APP_NOT_FOUND', 'message', 'Aplikasi tidak terdaftar.');
  END IF;
  IF NOT v_app.is_active THEN
    RETURN jsonb_build_object('valid', false, 'code', 'APP_DISABLED', 'message', 'Aplikasi sedang dinonaktifkan.');
  END IF;
  IF v_app.is_maintenance THEN
    RETURN jsonb_build_object(
      'valid', false, 'code', 'APP_MAINTENANCE',
      'message', COALESCE(NULLIF(v_app.notice_text, ''), 'Aplikasi sedang dalam maintenance.'),
      'latest_version', v_app.latest_version, 'download_url', v_app.download_url
    );
  END IF;

  SELECT * INTO v_lic FROM public.licenses WHERE upper(license_key) = v_key FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('valid', false, 'code', 'KEY_NOT_FOUND', 'message', 'License key tidak ditemukan.');
  END IF;

  IF lower(COALESCE(v_lic.app_slug, '')) <> v_slug THEN
    RETURN jsonb_build_object('valid', false, 'code', 'APP_MISMATCH', 'message', 'Key ini tidak berlaku untuk aplikasi ini.');
  END IF;

  IF v_lic.status = 'revoked' THEN
    RETURN jsonb_build_object('valid', false, 'code', 'KEY_REVOKED', 'message', COALESCE(NULLIF(v_lic.revoke_reason, ''), 'License key telah dicabut.'));
  END IF;

  IF v_lic.expires_at <= now() THEN
    UPDATE public.licenses SET status = 'expired', updated_at = now() WHERE id = v_lic.id AND status <> 'expired';
    RETURN jsonb_build_object('valid', false, 'code', 'KEY_EXPIRED', 'message', 'Masa aktif license key telah habis.', 'expires_at', v_lic.expires_at);
  END IF;

  v_hwids := COALESCE(v_lic.hwids, '{}');
  IF v_hwid IS NOT NULL THEN
    IF NOT (v_hwid = ANY(v_hwids)) THEN
      IF COALESCE(array_length(v_hwids, 1), 0) >= v_lic.max_devices THEN
        RETURN jsonb_build_object(
          'valid', false, 'code', 'HWID_LIMIT',
          'message', format('Batas perangkat (%s/%s) penuh. Reset HWID di panel.', COALESCE(array_length(v_hwids, 1), 0), v_lic.max_devices),
          'devices_used', COALESCE(array_length(v_hwids, 1), 0),
          'max_devices', v_lic.max_devices
        );
      END IF;
      v_hwids := array_append(v_hwids, v_hwid);
    END IF;
  END IF;

  UPDATE public.licenses
  SET hwids = v_hwids,
      status = 'active',
      last_verified_at = now(),
      verify_count = COALESCE(verify_count, 0) + 1,
      updated_at = now()
  WHERE id = v_lic.id;

  v_used := COALESCE(array_length(v_hwids, 1), 0);

  RETURN jsonb_build_object(
    'valid', true,
    'code', 'OK',
    'message', 'Lisensi valid dan aktif.',
    'app_slug', v_app.slug,
    'app_name', v_app.name,
    'license_key', v_lic.license_key,
    'status', 'active',
    'expires_at', v_lic.expires_at,
    'remaining_seconds', GREATEST(0, floor(extract(epoch from (v_lic.expires_at - now())))::bigint),
    'devices_used', v_used,
    'max_devices', v_lic.max_devices,
    'latest_version', v_app.latest_version,
    'download_url', v_app.download_url,
    'notice', v_app.notice_text
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_license(p_license_key text, p_hwid text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE v_slug text;
BEGIN
  SELECT app_slug INTO v_slug FROM public.licenses WHERE upper(license_key) = upper(trim(COALESCE(p_license_key, '')));
  IF v_slug IS NULL THEN
    RETURN jsonb_build_object('valid', false, 'code', 'KEY_NOT_FOUND', 'message', 'License key tidak ditemukan.');
  END IF;
  RETURN public.verify_app_license(v_slug, p_license_key, p_hwid);
END;
$$;

-- 10. GRANTS
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.write_audit(text, text, text, jsonb) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.fill_license_owner_email() FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.fill_audit_actor_email() FROM authenticated;

GRANT EXECUTE ON FUNCTION public.get_public_settings() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_app_license(text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_license(text, text) TO anon, authenticated;

GRANT EXECUTE ON FUNCTION public.ensure_my_profile() TO authenticated;
GRANT EXECUTE ON FUNCTION public.generate_keys(text, integer, integer, integer, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.extend_key(uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_key(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.restore_key(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reset_hwid(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_key(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_license_meta(uuid, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_topup(integer, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_process_topup(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_upsert_app(uuid, text, text, text, text, text, text, boolean, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_app(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_bulk_extend_active(integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_bulk_extend_selected(uuid[], integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_bulk_revoke_expired(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_bulk_revoke_selected(uuid[], text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_adjust_credits(uuid, text, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_mass_bonus_credits(integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_user(uuid, text, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_settings(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_toggle_hwid_ban(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_purge_logs(integer) TO authenticated;

-- 11. REALTIME PUBLICATION (SAFE)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['app_settings', 'licenses', 'topup_requests', 'apps'] LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END LOOP;
END $$;

-- 12. RELOAD POSTGREST SCHEMA CACHE
NOTIFY pgrst, 'reload schema';
