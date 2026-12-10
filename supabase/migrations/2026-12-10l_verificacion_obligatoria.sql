-- ============================================================================
-- 2026-12-10 (4) — LA REGLA DE ORO: sin correo Y teléfono verificados no hay
--                 cuenta usable ni pedido.
-- ----------------------------------------------------------------------------
-- Qué pasó: el proyecto tiene «Confirm email» automático (mailer_autoconfirm),
-- así que Supabase daba la sesión al instante, y el registro marcaba
-- «needsVerification» pero NO lo exigía. Alguien pudo entrar sin verificar nada.
--
-- Qué queda:
--   1. Toda cuenta NUEVA nace en verificacion_estado = 'pendiente'.
--   2. Al confirmar el código de WhatsApp → telefono_verificado = true.
--   3. Al confirmar el código del correo  → correo_verificado_en = ahora.
--   4. Con los DOS → verificacion_estado = 'completa'.
--   5. Un pedido de una cuenta 'pendiente' se RECHAZA en la base.
-- Las cuentas que ya existían quedan en 'completa' (no se les rompe nada).
-- ============================================================================

alter table public.profiles
  add column if not exists verificacion_estado text not null default 'completa';

alter table public.profiles
  drop constraint if exists profiles_verificacion_estado_chk;
alter table public.profiles
  add constraint profiles_verificacion_estado_chk
  check (verificacion_estado in ('pendiente', 'completa'));

-- ahora_sv() ya existe en el proyecto; si no, se usa now()
create or replace function public.ahora_sv()
returns timestamptz
language sql
stable
as $function$ select (now() at time zone 'America/El_Salvador'); $function$;

-- ---------- 1) las cuentas nuevas nacen pendientes ----------
create or replace function public.profiles_marcar_pendiente()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  -- La administración no se verifica por WhatsApp
  if coalesce(new.is_admin, false) then
    new.verificacion_estado := 'completa';
  elsif tg_op = 'INSERT' then
    new.verificacion_estado := 'pendiente';
  end if;
  return new;
end
$function$;

drop trigger if exists trg_profiles_pendiente on public.profiles;
create trigger trg_profiles_pendiente
  before insert or update of is_admin on public.profiles
  for each row execute function public.profiles_marcar_pendiente();

-- ---------- 2) recalcular el estado según lo verificado ----------
create or replace function public.recalcular_verificacion(p_uid uuid)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_tel boolean;
  v_correo boolean;
  v_estado text;
begin
  if p_uid is null then return null; end if;

  select coalesce(telefono_verificado, false), (correo_verificado_en is not null)
    into v_tel, v_correo
    from public.profiles where id = p_uid;

  if not found then return null; end if;

  v_estado := case when v_tel and v_correo then 'completa' else 'pendiente' end;

  update public.profiles
     set verificacion_estado = v_estado,
         telefono_verificado_en = case when v_tel then coalesce(telefono_verificado_en, ahora_sv()) else telefono_verificado_en end
   where id = p_uid;

  return v_estado;
end
$function$;

-- ---------- 3) ¿esta cuenta está verificada? ----------
create or replace function public.cuenta_verificada(p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select coalesce((select verificacion_estado = 'completa' from public.profiles where id = p_uid), false);
$function$;

grant execute on function public.cuenta_verificada(uuid) to anon, authenticated, service_role;
grant execute on function public.recalcular_verificacion(uuid) to authenticated, service_role;

-- ---------- 4) ningún pedido de una cuenta sin verificar ----------
create or replace function public.bloquear_pedido_sin_verificar()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_estado text;
begin
  if new.user_id is null then return new; end if;          -- invitada: se verifica en el checkout
  select verificacion_estado into v_estado from public.profiles where id = new.user_id;
  if v_estado = 'pendiente' then
    raise exception 'cuenta_sin_verificar: falta confirmar el correo y el WhatsApp';
  end if;
  return new;
end
$function$;

drop trigger if exists trg_bloquear_pedido_sin_verificar on public.orders;
create trigger trg_bloquear_pedido_sin_verificar
  before insert on public.orders
  for each row execute function public.bloquear_pedido_sin_verificar();

-- ---------- 5) estado real de cada cuenta ----------
select u.email, p.verificacion_estado, p.telefono_verificado, p.correo_verificado_en
  from auth.users u left join public.profiles p on p.id = u.id
 order by u.created_at desc;
