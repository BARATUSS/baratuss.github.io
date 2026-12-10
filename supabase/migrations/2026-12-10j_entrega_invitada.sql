-- ============================================================================
-- 2026-12-10 (2) — «YA TENÉS UNA ENTREGA» también para quien compra sin sesión
-- ----------------------------------------------------------------------------
-- Antes solo funcionaba con la sesión iniciada. Si la clienta compra como
-- invitada (o se le venció la sesión), tiene que poder ver su entrega igual.
-- Se acepta su TELÉFONO + CORREO: se devuelve la entrega solo si AMBOS
-- coinciden con un pedido suyo (no se puede adivinar uno solo).
-- ============================================================================

drop function if exists public.mi_proxima_entrega();

create or replace function public.mi_proxima_entrega(p_tel text default null, p_correo text default null)
 returns json
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  with entrada as (
    select auth.uid() as uid,
           right(regexp_replace(coalesce(p_tel, ''), '\D', '', 'g'), 8) as tel8,
           lower(trim(coalesce(p_correo, ''))) as correo
  )
  select json_build_object(
           'fecha', t.fecha,
           'lugar', t.lugar,
           'hora', to_char(t.hora, 'HH24:MI'),
           'reference', t.reference,
           'horas', round(extract(epoch from ((t.fecha + t.hora) - (now() at time zone 'America/El_Salvador'))) / 3600.0, 1)
         )
    from turnos_reservas t
    join orders o on o.reference = t.reference
   cross join entrada e
   where coalesce(o.status, '') not in ('cancelado', 'entregado', 'devuelto', 'reembolsado')
     and (t.fecha + t.hora) > (now() at time zone 'America/El_Salvador')
     and (
          o.user_id = e.uid
          or (
               length(e.tel8) = 8
               and length(e.correo) > 3
               and lower(coalesce(o.customer_email, '')) = e.correo
               and right(regexp_replace(coalesce(o.customer_phone, ''), '\D', '', 'g'), 8) = e.tel8
             )
         )
   order by t.fecha, t.hora
   limit 1;
$function$;

grant execute on function public.mi_proxima_entrega(text, text) to anon, authenticated, service_role;

select public.mi_proxima_entrega(null, null) as sin_datos,
       public.mi_proxima_entrega('7662-6575', 'cindyrh7598@gmail.com') as con_tel_y_correo,
       public.mi_proxima_entrega('7662-6575', 'otro@correo.com') as correo_que_no_coincide;
