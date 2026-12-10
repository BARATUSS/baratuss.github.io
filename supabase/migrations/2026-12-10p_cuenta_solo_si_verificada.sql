-- ============================================================================
-- 2026-12-10 (7) — «NO HAY CONFIRMACIÓN, PUES NO HAY CUENTA»
-- ----------------------------------------------------------------------------
-- La cuenta NO se crea si el correo y el WhatsApp no están confirmados.
-- Esto es literal: el candado va en auth.users, antes del INSERT. Da igual
-- si alguien llama a la API directo, desde la tienda o desde donde sea.
--
-- · Correo: tiene que existir en verif_datos (tipo correo, no revocado)
-- · WhatsApp: el teléfono del registro, verificado (tipo telefono)
-- · La administración (service_role / dashboard) queda exenta.
-- ============================================================================

create or replace function public.auth_usuario_sin_verificar()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_rol text;
  v_correo text;
  tel_raw text;
  tel8 text;
  hay_correo boolean;
  hay_tel boolean;
begin
  -- La administración crea cuentas a mano (panel/dashboard): exenta
  begin
    v_rol := coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '');
  exception when others then
    v_rol := '';
  end;
  /* OJO: dentro de una función SECURITY DEFINER, current_user es el DUEÑO
     (postgres) y eximiría a todo el mundo. Por eso se mira session_user. */
  if v_rol = 'service_role' or session_user in ('postgres', 'supabase_admin') then
    return new;
  end if;

  v_correo := lower(trim(coalesce(new.email, '')));
  tel_raw  := regexp_replace(coalesce(new.raw_user_meta_data ->> 'phone', ''), '\D', '', 'g');
  tel8     := right(tel_raw, 8);

  select exists (
    select 1 from public.verif_datos v
     where v.tipo = 'correo' and v.revocado_en is null and lower(v.dato) = v_correo
  ) into hay_correo;

  select exists (
    select 1 from public.verif_datos v
     where v.tipo = 'telefono' and v.revocado_en is null
       and right(regexp_replace(v.dato, '\D', '', 'g'), 8) = tel8
       and length(tel8) = 8
  ) into hay_tel;

  if not hay_correo or not hay_tel then
    raise exception 'cuenta_sin_confirmar: confirmá tu correo y tu WhatsApp antes de crear la cuenta';
  end if;

  return new;
end
$function$;

drop trigger if exists trg_auth_usuario_verificado on auth.users;
create trigger trg_auth_usuario_verificado
  before insert on auth.users
  for each row execute function public.auth_usuario_sin_verificar();

comment on function public.auth_usuario_sin_verificar() is
  'Candado: no se crea ninguna cuenta si el correo y el WhatsApp no están confirmados en verif_datos.';
