-- ============================================================================
-- 2026-12-10 — JUNTAR DOS PEDIDOS EN LA MISMA ENTREGA
-- ----------------------------------------------------------------------------
-- Caso: una clienta ya tiene entrega el sábado y hoy compra otra pieza.
-- Se le ofrece la MISMA entrega (un viaje, dos paquetes) siempre que falten
-- más de 24 horas.
--
-- Reglas que quedan en la base:
--   1. Si el MISMO teléfono ya tiene un turno en esa fecha/lugar/hora, el
--      nuevo pedido COMPARTE el turno: no se inserta fila nueva y NO consume
--      uno de los 2 cupos. Es una clienta, un viaje, dos paquetes.
--   2. mi_proxima_entrega() devuelve la próxima entrega de quien está
--      logueado (para que el checkout pueda ofrecerla).
-- ============================================================================

-- ---------- 1. tomar_turno con turno compartido ----------
create or replace function public.tomar_turno(p_reference text, p_fecha date, p_lugar text, p_hora time without time zone, p_capacidad integer DEFAULT 2, p_bloque text DEFAULT NULL::text)
 returns json
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_desde   time;
  v_hasta   time;
  v_bloque  text;
  v_dueno   text;
  v_sede    text;
  v_n       int;
  v_tel     text;
  v_ya      boolean;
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

  -- CLIENTA QUE YA TIENE ESA MISMA HORA: se comparte, no consume cupo.
  select o.customer_phone into v_tel
    from orders o where o.reference = p_reference;

  if v_tel is not null and length(v_tel) >= 8 then
    select true into v_ya
      from turnos_reservas t
      join orders o on o.reference = t.reference
     where t.fecha = p_fecha
       and lower(t.lugar) = lower(p_lugar)
       and t.hora = p_hora
       and o.customer_phone = v_tel
       and t.reference <> p_reference
     limit 1;

    if coalesce(v_ya, false) then
      return json_build_object('ok', true, 'compartido', true,
                               'bloque', v_bloque, 'desde', v_desde, 'hasta', v_hasta);
    end if;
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
$function$;

-- ---------- 2. la próxima entrega de quien está logueado ----------
create or replace function public.mi_proxima_entrega()
 returns json
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select json_build_object(
           'fecha', t.fecha,
           'lugar', t.lugar,
           'hora', to_char(t.hora, 'HH24:MI'),
           'reference', t.reference,
           'horas', round(extract(epoch from ((t.fecha + t.hora) - (now() at time zone 'America/El_Salvador'))) / 3600.0, 1)
         )
    from turnos_reservas t
    join orders o on o.reference = t.reference
   where o.user_id = auth.uid()
     and coalesce(o.status, '') not in ('cancelado', 'entregado', 'devuelto', 'reembolsado')
     and (t.fecha + t.hora) > (now() at time zone 'America/El_Salvador')
   order by t.fecha, t.hora
   limit 1;
$function$;

grant execute on function public.mi_proxima_entrega() to authenticated;
grant execute on function public.tomar_turno(text, date, text, time without time zone, integer, text) to anon, authenticated, service_role;

select 'ok' as estado;
