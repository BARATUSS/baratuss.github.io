-- ============================================================================
-- 2026-12-09 — Los turnos NO se pueden chocar (candado en la base)
-- ----------------------------------------------------------------------------
-- Hasta hoy la regla vivía solo en la función tomar_turno. Si otro camino
-- (tienda, bot, panel, un script) insertaba un turno sin llamarla, se podía
-- sobrevender una hora y chocar dos entregas. Esto lo cierra en la tabla:
--
--   1) Una referencia = un turno (no se duplica al reagendar).
--   2) Máximo 2 clientas por turno de 30 minutos (lo que la clienta pidió).
--   3) Un bloque del día pertenece a una sola sede.
-- ============================================================================

-- 1) Limpieza: si alguna referencia tuviera más de un turno, se deja el último.
delete from public.turnos_reservas a
 using public.turnos_reservas b
 where a.reference = b.reference
   and a.reference is not null
   and a.id < b.id;

create unique index if not exists turnos_reservas_reference_uidx
    on public.turnos_reservas (reference);

-- 2) y 3) Control en cada alta o cambio de turno.
create or replace function public.turnos_reservas_control()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    v_n      int;
    v_dueno  text;
    v_bloque text;
begin
    if new.fecha is null or new.lugar is null or new.hora is null then
        return new;
    end if;

    -- Cupo: 2 clientas por turno de 30 minutos.
    select count(*) into v_n
      from public.turnos_reservas
     where fecha = new.fecha
       and lower(lugar) = lower(new.lugar)
       and hora = new.hora
       and id <> new.id;

    if v_n >= 2 then
        raise exception 'turno lleno (% % %)', new.fecha, new.lugar, new.hora
            using errcode = 'P0001';
    end if;

    -- Un bloque del día pertenece a una sola sede (la primera que lo fija).
    v_bloque := case
        when new.hora < time '12:00' then 'mañana'
        when new.hora < time '18:00' then 'tarde'
        else 'noche'
    end;

    select lugar into v_dueno
      from public.bloques_dia
     where fecha = new.fecha and bloque = v_bloque
     limit 1;

    if v_dueno is not null and lower(v_dueno) <> lower(new.lugar) then
        raise exception 'ese día ya está agendado en %', v_dueno
            using errcode = 'P0001';
    end if;

    return new;
end $$;

drop trigger if exists trg_turnos_control on public.turnos_reservas;
create trigger trg_turnos_control
    before insert or update on public.turnos_reservas
    for each row execute function public.turnos_reservas_control();

-- Verificación rápida: cuántos turnos hay por fecha/lugar/hora (nunca más de 2)
select fecha, lugar, hora, count(*) as reservas
  from public.turnos_reservas
 group by 1, 2, 3
 having count(*) > 2;
