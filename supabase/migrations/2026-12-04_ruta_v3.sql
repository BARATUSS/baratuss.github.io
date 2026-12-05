-- ============================================================
-- RUTA v3 — una sede no se repite el mismo día
-- 2026-12-04
--
-- Regla de la dueña: no puede quedarse todo el día en el mismo
-- lugar (sería perder horas sin hacer nada). Entonces:
--   · un bloque pertenece a una sola sede   (ya estaba)
--   · y una sede toma UN solo bloque por día (nuevo)
-- Si alguien reserva en Metrocentro por la mañana, Metrocentro
-- desaparece de la tarde y la tarde es de la otra sede.
-- ============================================================

-- 1) una sede, un bloque por día -------------------------------------
alter table public.bloques_dia
    drop constraint if exists bloques_dia_fecha_lugar_key;

alter table public.bloques_dia
    add constraint bloques_dia_fecha_lugar_key unique (fecha, lugar);

-- 2) reservar: rechaza si esa sede ya tiene otro bloque ese día ------
create or replace function public.tomar_turno(
  p_reference text,
  p_fecha     date,
  p_lugar     text,
  p_hora      time,
  p_capacidad int default 2,
  p_bloque    text default null
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_desde   time;
  v_hasta   time;
  v_bloque  text;
  v_dueno   text;
  v_sede    text;
  v_n       int;
begin
  if p_fecha is null or p_lugar is null or p_hora is null then
    return json_build_object('ok', false, 'motivo', 'faltan_datos');
  end if;

  select desde, hasta into v_desde, v_hasta
    from bloques_dia
   where fecha = p_fecha and bloque = coalesce(p_bloque, '')
   limit 1;

  if v_desde is null then
    select hora_desde, hora_hasta into v_desde, v_hasta
      from lugares_entrega
     where activo and lower(nombre) = lower(p_lugar)
     order by orden limit 1;
  end if;

  if v_desde is null then
    return json_build_object('ok', false, 'motivo', 'lugar_desconocido');
  end if;

  v_bloque := coalesce(p_bloque, public.bloque_de(v_desde));

  perform pg_advisory_xact_lock(hashtext(p_fecha::text || '|' || v_bloque));

  -- ¿otra sede ya tomó este bloque?
  select lugar into v_dueno
    from bloques_dia
   where fecha = p_fecha and bloque = v_bloque;

  if v_dueno is not null and lower(v_dueno) <> lower(p_lugar) then
    return json_build_object('ok', false, 'motivo', 'bloque_ocupado',
                             'bloque', v_bloque, 'lugar', v_dueno);
  end if;

  -- ¿esta sede ya tiene otro bloque ese mismo día?
  select bloque into v_sede
    from bloques_dia
   where fecha = p_fecha and lower(lugar) = lower(p_lugar) and bloque <> v_bloque
   limit 1;

  if v_sede is not null then
    return json_build_object('ok', false, 'motivo', 'sede_repetida',
                             'lugar', p_lugar, 'bloque', v_sede);
  end if;

  if p_hora < v_desde or p_hora >= v_hasta then
    return json_build_object('ok', false, 'motivo', 'hora_fuera', 'desde', v_desde, 'hasta', v_hasta);
  end if;

  insert into bloques_dia (fecha, bloque, lugar, desde, hasta, reference)
       values (p_fecha, v_bloque, p_lugar, v_desde, v_hasta, p_reference)
  on conflict do nothing;

  select count(*) into v_n
    from turnos_reservas
   where fecha = p_fecha and lower(lugar) = lower(p_lugar) and hora = p_hora;

  if v_n >= coalesce(p_capacidad, 2) then
    return json_build_object('ok', false, 'motivo', 'turno_lleno', 'hora', p_hora, 'bloque', v_bloque);
  end if;

  insert into turnos_reservas (fecha, lugar, hora, reference)
       values (p_fecha, p_lugar, p_hora, p_reference)
  on conflict do nothing;

  return json_build_object('ok', true, 'bloque', v_bloque, 'desde', v_desde, 'hasta', v_hasta,
                           'cupo', coalesce(p_capacidad, 2) - v_n - 1);
end;
$$;

grant execute on function public.tomar_turno(text, date, text, time, int, text) to service_role;

-- 3) disponibilidad: la sede que ya tomó un bloque no vuelve a salir
create or replace function public.bloques_disponibles(p_dias int default 21)
returns table (
  fecha   date,
  bloque  text,
  lugar   text,
  desde   time,
  hasta   time,
  libres  int
)
language sql
security definer
set search_path = public
as $$
  with dias as (
    select d::date as fecha
      from generate_series((current_date + 2)::timestamp,
                           (current_date + coalesce(p_dias, 21))::timestamp,
                           interval '1 day') d
  ),
  base as (
    select dd.fecha,
           s.nombre      as lugar,
           s.hora_desde  as desde,
           s.hora_hasta  as hasta,
           bloque_de(s.hora_desde) as bloque
      from dias dd
      join lugares_entrega s
        on s.activo
       and ((extract(dow from dd.fecha) = 3 and s.dia = 'miercoles')
         or (extract(dow from dd.fecha) = 6 and s.dia = 'sabado'))
  )
  select b.fecha,
         b.bloque,
         b.lugar,
         coalesce(bd.desde, b.desde) as desde,
         coalesce(bd.hasta, b.hasta) as hasta,
         greatest(0,
           ((extract(epoch from (coalesce(bd.hasta, b.hasta) - coalesce(bd.desde, b.desde))) / 1800)::int * 2)
           - (select count(*) from turnos_reservas t
               where t.fecha = b.fecha and lower(t.lugar) = lower(b.lugar))
         ) as libres
    from base b
    left join bloques_dia bd
           on bd.fecha = b.fecha and bd.bloque = b.bloque and lower(bd.lugar) = lower(b.lugar)
   where not exists (
           select 1 from bloques_dia o
            where o.fecha = b.fecha
              and o.bloque = b.bloque
              and lower(o.lugar) <> lower(b.lugar)
         )
     -- una sede que ya tomó un bloque ese día no se vuelve a ofrecer
     and not exists (
           select 1 from bloques_dia d2
            where d2.fecha = b.fecha
              and lower(d2.lugar) = lower(b.lugar)
              and d2.bloque <> b.bloque
         )
   order by b.fecha, b.bloque, b.lugar;
$$;

grant execute on function public.bloques_disponibles(int) to anon, authenticated, service_role;

-- 4) La ciudad de cada sede (para mostrar "Casa Matriz — Santa Tecla")
alter table public.lugares_entrega add column if not exists ciudad text;

update public.lugares_entrega set ciudad = 'Santa Tecla'
 where ciudad is null and nombre in ('Casa Matriz', 'Plaza Merliot');

update public.lugares_entrega set ciudad = 'San Salvador'
 where ciudad is null and nombre = 'Metrocentro';

select 'listo v3' as ok;
