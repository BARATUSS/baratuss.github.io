-- tomar_turno v2: el bloque manda (viene de lo que eligió la clienta)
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
  v_n       int;
begin
  if p_fecha is null or p_lugar is null or p_hora is null then
    return json_build_object('ok', false, 'motivo', 'faltan_datos');
  end if;

  -- ventana: si el bloque ya está fijado ese día, manda esa; si no, la del lugar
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

  select lugar into v_dueno
    from bloques_dia
   where fecha = p_fecha and bloque = v_bloque;

  if v_dueno is not null and lower(v_dueno) <> lower(p_lugar) then
    return json_build_object('ok', false, 'motivo', 'bloque_ocupado',
                             'bloque', v_bloque, 'lugar', v_dueno);
  end if;

  if p_hora < v_desde or p_hora >= v_hasta then
    return json_build_object('ok', false, 'motivo', 'hora_fuera', 'desde', v_desde, 'hasta', v_hasta);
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

  return json_build_object('ok', true, 'bloque', v_bloque, 'desde', v_desde, 'hasta', v_hasta,
                           'cupo', coalesce(p_capacidad, 2) - v_n - 1);
end;
$$;

grant execute on function public.tomar_turno(text, date, text, time, int, text) to service_role;
select 'listo v2' as ok;
