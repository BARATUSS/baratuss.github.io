-- ============================================================================
-- 2026-12-10 (3) — «YA TENÉS UNA ENTREGA» con el teléfono (también sin sesión)
-- ----------------------------------------------------------------------------
-- Los pedidos reales NO guardan el correo (customer_email viene vacío), así
-- que el correo no sirve como llave. Se usa:
--   · la SESIÓN (auth.uid), o
--   · el TELÉFONO del checkout, solo de pedidos de los últimos 60 días.
-- Nunca devuelve nombre, monto ni productos: solo día, punto y hora.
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
               and right(regexp_replace(coalesce(o.customer_phone, ''), '\D', '', 'g'), 8) = e.tel8
               and o.created_at > (now() - interval '60 days')
             )
         )
   order by t.fecha, t.hora
   limit 1;
$function$;

grant execute on function public.mi_proxima_entrega(text, text) to anon, authenticated, service_role;

-- Rellenar el correo que faltaba en los pedidos (para que quede el registro completo)
update public.orders o
   set customer_email = p.email
  from public.profiles p
 where p.id = o.user_id
   and coalesce(o.customer_email, '') = '';

select public.mi_proxima_entrega('50376626575', null) as por_telefono,
       public.mi_proxima_entrega(null, null) as sin_datos,
       public.mi_proxima_entrega('00000000', null) as telefono_ajeno;
