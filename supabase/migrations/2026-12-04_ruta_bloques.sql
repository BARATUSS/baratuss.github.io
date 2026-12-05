-- ============================================================
-- RUTA DEL DÍA — un solo lugar por bloque (mañana / tarde / noche)
-- 2026-12-04
--
-- El problema: yo soy una sola persona. Si la primera clienta toma
-- el sábado por la mañana en Metrocentro, Plaza Merliot no puede
-- atender el sábado por la mañana: mi ruta ya quedó fijada.
--
-- Cómo funciona:
--  1. `bloques_dia` guarda quién es dueño de cada bloque de cada fecha.
--     Lo fija EL PRIMER PEDIDO que llega (pague o no). Es único por
--     (fecha, bloque): no pueden convivir dos lugares en la misma franja.
--  2. `turnos_reservas` cuenta los turnos de 30 minutos: 2 clientas por
--     turno en el mismo lugar.
--  3. `tomar_turno()` reserva de forma atómica (bloque + turno) y
--     devuelve el motivo si no se puede.
--  4. `bloques_disponibles()` es lo que ve la clienta: fechas concretas,
--     con su bloque y su lugar, ya respetando quién llegó primero.
-- ============================================================

-- 1) DUEÑO DEL BLOQUE ------------------------------------------------
create table if not exists public.bloques_dia (
  id          bigserial primary key,
  fecha       date not null,
  bloque      text not null check (bloque in ('mañana', 'tarde', 'noche')),
  lugar       text not null,
  desde       time not null default '09:00',
  hasta       time not null default '12:00',
  reference   text,                       -- el pedido que fijó el bloque
  created_at  timestamptz not null default now(),
  unique (fecha, bloque)
);

-- 2) TURNOS DE 30 MINUTOS (2 por turno) ------------------------------
create table if not exists public.turnos_reservas (
  id          bigserial primary key,
  fecha       date not null,
  lugar       text not null,
  hora        time not null,
  reference   text not null,
  created_at  timestamptz not null default now(),
  unique (fecha, lugar, hora, reference)
);

alter table public.bloques_dia      enable row level security;
alter table public.turnos_reservas  enable row level security;

drop policy if exists bloques_dia_lectura on public.bloques_dia;
create policy bloques_dia_lectura on public.bloques_dia for select using (true);
-- turnos_reservas: sin lectura pública (solo la clave de servicio)

create index if not exists ix_bloques_fecha      on public.bloques_dia (fecha);
create index if not exists ix_turnos_fecha_lugar on public.turnos_reservas (fecha, lugar);

-- 3) A QUÉ BLOQUE PERTENECE UNA VENTANA ------------------------------
-- Se toma la ventana cargada en `lugares_entrega` (decisión del 4-dic).
create or replace function public.bloque_de(p_hora time)
returns text
language sql immutable
as $$
  select case
    when p_hora <  time '12:00' then 'mañana'
    when p_hora <  time '18:00' then 'tarde'
    else 'noche'
  end;
$$;

-- 4) RESERVAR BLOQUE + TURNO (atómico) -------------------------------
create or replace function public.tomar_turno(
  p_reference text,
  p_fecha     date,
  p_lugar     text,
  p_hora      time,
  p_capacidad int default 2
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
  v_n       int;
begin
  if p_fecha is null or p_lugar is null or p_hora is null then
    return json_build_object('ok', false, 'motivo', 'faltan_datos');
  end if;

  select hora_desde, hora_hasta into v_desde, v_hasta
    from lugares_entrega
   where activo and lower(nombre) = lower(p_lugar)
   order by orden
   limit 1;

  if v_desde is null then
    return json_build_object('ok', false, 'motivo', 'lugar_desconocido');
  end if;

  v_bloque := bloque_de(v_desde);

  -- una sola persona: se bloquea la franja del día mientras se decide
  perform pg_advisory_xact_lock(hashtext(p_fecha::text || '|' || v_bloque));

  select lugar into v_dueno
    from bloques_dia
   where fecha = p_fecha and bloque = v_bloque;

  if v_dueno is not null and lower(v_dueno) <> lower(p_lugar) then
    return json_build_object(
      'ok', false, 'motivo', 'bloque_ocupado',
      'bloque', v_bloque, 'lugar', v_dueno
    );
  end if;

  insert into bloques_dia (fecha, bloque, lugar, desde, hasta, reference)
       values (p_fecha, v_bloque, p_lugar, v_desde, v_hasta, p_reference)
  on conflict (fecha, bloque) do nothing;

  select count(*) into v_n
    from turnos_reservas
   where fecha = p_fecha and lower(lugar) = lower(p_lugar) and hora = p_hora;

  if v_n >= coalesce(p_capacidad, 2) then
    return json_build_object('ok', false, 'motivo', 'turno_lleno', 'hora', p_hora, 'bloque', v_bloque);
  end if;

  insert into turnos_reservas (fecha, lugar, hora, reference)
       values (p_fecha, p_lugar, p_hora, p_reference)
  on conflict do nothing;

  return json_build_object(
    'ok', true, 'bloque', v_bloque,
    'desde', v_desde, 'hasta', v_hasta,
    'cupo', coalesce(p_capacidad, 2) - v_n - 1
  );
end;
$$;

-- 5) LO QUE VE LA CLIENTA -------------------------------------------
-- Fechas concretas (nunca mañana: regla de las 24 h) con el lugar que
-- tiene el bloque libre. Si otra clienta ya fijó la mañana en otro lugar,
-- ese lugar no aparece en la mañana.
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
   order by b.fecha, b.bloque;
$$;

-- 6) HORAS LIBRES DE UN DÍA Y LUGAR --------------------------------
create or replace function public.turnos_disponibles(p_fecha date, p_lugar text)
returns table (hora time, libres int)
language sql
security definer
set search_path = public
as $$
  with ventana as (
    select hora_desde, hora_hasta
      from lugares_entrega
     where activo and lower(nombre) = lower(p_lugar)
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

grant execute on function public.bloque_de(time)                   to anon, authenticated, service_role;
grant execute on function public.tomar_turno(text, date, text, time, int) to service_role;
grant execute on function public.bloques_disponibles(int)          to anon, authenticated, service_role;
grant execute on function public.turnos_disponibles(date, text)    to anon, authenticated, service_role;

select 'listo' as ok;
