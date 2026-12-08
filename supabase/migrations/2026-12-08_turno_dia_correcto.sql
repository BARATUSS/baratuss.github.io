-- ============================================================================
-- 2026-12-08 — La hora se compara con el horario DEL DÍA, no con el primero
-- ----------------------------------------------------------------------------
-- QUÉ PASÓ (compra del sábado en la tarde):
--   `lugares_entrega` tiene una fila por día y lugar:
--       Metrocentro    · miércoles 09:00-12:00
--       Metrocentro    · sábado    09:00-11:00
--       Plaza Merliot  · miércoles 14:00-16:00
--       Plaza Merliot  · sábado    12:30-14:00
--   `tomar_turno` buscaba la ventana con `order by orden limit 1` SIN mirar el
--   día: siempre agarraba la fila del MIÉRCOLES. Un sábado a las 13:00 en Plaza
--   Merliot (ventana real 12:30-14:00) se comparaba contra 14:00-16:00 del
--   miércoles → "Esa hora no está dentro del bloque". La tienda ofrecía 13:00
--   (bien) y el servidor lo rechazaba (mal), al final del checkout.
--
--   `turnos_disponibles` tenía el mismo error al calcular qué horas están llenas.
--
-- ARREGLO: las tres funciones eligen la ventana del lugar POR DÍA, y se agrega
-- `revisar_turno` (solo lectura) para avisar en el paso de Entrega, no al final.
-- ============================================================================

-- Nombre del día en español, sin acentos (como está guardado en lugares_entrega.dia)
create or replace function public.dia_semana_nombre(p_fecha date)
returns text
language sql
immutable
as $$
  select case extract(dow from p_fecha)::int
           when 0 then 'domingo'
           when 1 then 'lunes'
           when 2 then 'martes'
           when 3 then 'miercoles'
           when 4 then 'jueves'
           when 5 then 'viernes'
           else 'sabado'
         end;
$$;

-- ---------------------------------------------------------------- tomar_turno
create or replace function public.tomar_turno(p_reference text, p_fecha date, p_lugar text, p_hora time, p_capacidad integer default 2, p_bloque text default null)
returns json
language plpgsql
security definer
set search_path to 'public'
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

  -- La ventana del lugar TIENE que ser la de ese día de la semana
  if v_desde is null then
    select hora_desde, hora_hasta into v_desde, v_hasta
      from lugares_entrega
     where activo
       and lower(nombre) = lower(p_lugar)
       and (dia is null or lower(dia) = public.dia_semana_nombre(p_fecha))
     order by orden
     limit 1;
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

  return json_build_object('ok', true, 'bloque', v_bloque, 'desde', v_desde, 'hasta', v_hasta);
end
$$;

-- --------------------------------------------------------- turnos_disponibles
create or replace function public.turnos_disponibles(p_fecha date, p_lugar text)
returns table(hora time, libres integer)
language sql
security definer
set search_path to 'public'
as $$
  with ventana as (
    select hora_desde, hora_hasta
      from lugares_entrega
     where activo
       and lower(nombre) = lower(p_lugar)
       and (dia is null or lower(dia) = public.dia_semana_nombre(p_fecha))
     order by orden
     limit 1
  ),
  turnos as (
    select generate_series(
             date '2000-01-01' + (select hora_desde from ventana),
             date '2000-01-01' + (select hora_hasta from ventana) - interval '30 minutes',
             interval '30 minutes'
           )::time as hora
  )
  select t.hora,
         greatest(0, 2 - (select count(*) from turnos_reservas r
                           where r.fecha = p_fecha and lower(r.lugar) = lower(p_lugar) and r.hora = t.hora)) as libres
    from turnos t
   order by t.hora;
$$;

-- ------------------------------------------------------------- revisar_turno
-- Avisa ANTES de confirmar: mismo criterio que tomar_turno pero sin reservar.
create or replace function public.revisar_turno(p_fecha date, p_lugar text, p_hora time)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_desde  time;
  v_hasta  time;
  v_bloque text;
  v_dueno  text;
  v_sede   text;
  v_n      int;
begin
  if p_fecha is null or p_lugar is null or p_hora is null then
    return json_build_object('ok', false, 'motivo', 'faltan_datos');
  end if;

  select coalesce(bd.desde, s.hora_desde), coalesce(bd.hasta, s.hora_hasta)
    into v_desde, v_hasta
    from lugares_entrega s
    left join bloques_dia bd
           on bd.fecha = p_fecha and lower(bd.lugar) = lower(s.nombre)
   where s.activo
     and lower(s.nombre) = lower(p_lugar)
     and (s.dia is null or lower(s.dia) = public.dia_semana_nombre(p_fecha))
   order by s.orden
   limit 1;

  if v_desde is null then
    return json_build_object('ok', false, 'motivo', 'lugar_desconocido');
  end if;

  v_bloque := coalesce(public.bloque_de(v_desde), '');

  if p_hora < v_desde or p_hora >= v_hasta then
    return json_build_object('ok', false, 'motivo', 'hora_fuera', 'desde', v_desde, 'hasta', v_hasta);
  end if;

  select lugar into v_dueno from bloques_dia where fecha = p_fecha and bloque = v_bloque;
  if v_dueno is not null and lower(v_dueno) <> lower(p_lugar) then
    return json_build_object('ok', false, 'motivo', 'bloque_ocupado', 'lugar', v_dueno);
  end if;

  select bloque into v_sede
    from bloques_dia
   where fecha = p_fecha and lower(lugar) = lower(p_lugar) and bloque <> v_bloque
   limit 1;
  if v_sede is not null then
    return json_build_object('ok', false, 'motivo', 'sede_repetida', 'bloque', v_sede);
  end if;

  select count(*) into v_n
    from turnos_reservas
   where fecha = p_fecha and lower(lugar) = lower(p_lugar) and hora = p_hora;

  if v_n >= 2 then
    return json_build_object('ok', false, 'motivo', 'turno_lleno', 'hora', p_hora);
  end if;

  return json_build_object('ok', true, 'bloque', v_bloque, 'desde', v_desde, 'hasta', v_hasta, 'libres', 2 - v_n);
end
$$;

grant execute on function public.dia_semana_nombre(date) to anon, authenticated;
grant execute on function public.revisar_turno(date, text, time) to anon, authenticated;

-- --------------------------------------------------------- comprobación rápida
-- El sábado 12 de diciembre, Plaza Merliot a las 13:00 (lo que rechazaba)
select public.revisar_turno(date '2026-12-12', 'Plaza Merliot', time '13:00') as sabado_13,
       public.revisar_turno(date '2026-12-12', 'Metrocentro',  time '10:00') as sabado_metro_10,
       public.revisar_turno(date '2026-12-09', 'Plaza Merliot', time '15:00') as miercoles_15;

-- --------------------------------------------------------- bloques ya guardados
-- Los bloques que se crearon con la ventana equivocada (la del miércoles) se
-- corrigen con la ventana real del día. No toca las reservas de las clientas.
update public.bloques_dia bd
   set desde = s.hora_desde,
       hasta = s.hora_hasta
  from public.lugares_entrega s
 where s.activo
   and lower(s.nombre) = lower(bd.lugar)
   and lower(s.dia)   = public.dia_semana_nombre(bd.fecha)
   and (bd.desde <> s.hora_desde or bd.hasta <> s.hora_hasta);

select bd.fecha, bd.bloque, bd.lugar, bd.desde, bd.hasta,
       (select count(*) from public.turnos_reservas t where t.fecha = bd.fecha) as turnos
  from public.bloques_dia bd
 order by bd.fecha;
