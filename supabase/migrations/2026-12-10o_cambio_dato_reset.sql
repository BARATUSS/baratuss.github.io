-- ============================================================================
-- 2026-12-10 (6) — CERRAR EL ÚLTIMO HUECO
-- Si alguien cambia el teléfono o el correo de su cuenta, la verificación de
-- ESE dato se cae: hay que confirmarlo otra vez. Sin esto, se podía verificar
-- un número y luego poner otro sin verificar (y el pedido pasaba).
-- ============================================================================

create or replace function public.profiles_cambio_dato()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if new.phone is distinct from old.phone then
    new.telefono_verificado := false;
    new.telefono_verificado_en := null;
  end if;

  if lower(coalesce(new.email, '')) <> lower(coalesce(old.email, '')) then
    new.correo_verificado_en := null;
  end if;

  if not coalesce(new.is_admin, false) then
    new.verificacion_estado := case
      when coalesce(new.telefono_verificado, false) and new.correo_verificado_en is not null then 'completa'
      else 'pendiente'
    end;
  end if;

  return new;
end
$function$;

drop trigger if exists trg_profiles_cambio_dato on public.profiles;
create trigger trg_profiles_cambio_dato
  before update of phone, email on public.profiles
  for each row execute function public.profiles_cambio_dato();

-- Prueba: cambiar el teléfono de una cuenta verificada la devuelve a 'pendiente',
-- y se restaura al final.
create temp table _log (caso text, resultado text);

insert into _log
select 'antes', p.email || ' → ' || p.verificacion_estado
  from public.profiles p where p.email = 'marisabelherrera64@gmail.com';

update public.profiles p
   set phone = '50370001234'
 where p.email = 'marisabelherrera64@gmail.com';

insert into _log
select 'después de cambiar el teléfono', p.email || ' → ' || p.verificacion_estado
      || ' · tel verificado: ' || coalesce(p.telefono_verificado::text, 'null')
  from public.profiles p where p.email = 'marisabelherrera64@gmail.com';

update public.profiles p set phone = '50378880766' where p.email = 'marisabelherrera64@gmail.com';

insert into _log
select 'restaurado (sigue pendiente hasta re-verificar)', p.email || ' → ' || p.verificacion_estado
  from public.profiles p where p.email = 'marisabelherrera64@gmail.com';

-- Dejar a Isabel como estaba (sus verificaciones reales siguen en verif_datos)
update public.profiles p
   set telefono_verificado = exists (select 1 from public.verif_datos v where v.cliente_id = p.id and v.tipo = 'telefono' and v.revocado_en is null),
       correo_verificado_en = (select min(v.verificado_en) from public.verif_datos v where v.cliente_id = p.id and v.tipo = 'correo' and v.revocado_en is null)
 where coalesce(p.is_admin, false) = false;

update public.profiles p
   set verificacion_estado = case
         when coalesce(p.telefono_verificado, false) and p.correo_verificado_en is not null then 'completa'
         else 'pendiente' end
 where coalesce(p.is_admin, false) = false;

insert into _log
select 'estado final', string_agg(p.email || ' → ' || p.verificacion_estado, ' · ' order by p.email)
  from public.profiles p;

select caso, resultado from _log;
