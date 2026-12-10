-- ============================================================================
-- 2026-12-10 (5) — RECONCILIACIÓN: la verificación se deduce de la EVIDENCIA
-- ----------------------------------------------------------------------------
-- Nada de «cuenta completa» por defecto: se mira verif_datos.
--   · teléfono verificado  = existe una fila no revocada con ese número
--   · correo verificado    = existe una fila no revocada con ese correo
--   · con LOS DOS          = la cuenta queda 'completa'
--   · falta uno            = 'pendiente' (no puede comprar)
-- Además se rellena verif_datos.cliente_id para que quede ligado a la cuenta.
-- ============================================================================

-- 1) Ligar las verificaciones viejas a su cuenta
update public.verif_datos v
   set cliente_id = p.id
  from public.profiles p
 where v.cliente_id is null
   and v.revocado_en is null
   and (
        (v.tipo = 'correo' and lower(v.dato) = lower(p.email))
     or (v.tipo = 'telefono' and right(regexp_replace(v.dato, '\D', '', 'g'), 8)
            = right(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), 8)
         and length(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g')) >= 8)
   );

-- 2) Poner las banderas del perfil según lo que de verdad está verificado
update public.profiles p
   set telefono_verificado = exists (
         select 1 from public.verif_datos v
          where v.cliente_id = p.id and v.tipo = 'telefono' and v.revocado_en is null),
       telefono_verificado_en = (
         select min(v.verificado_en) from public.verif_datos v
          where v.cliente_id = p.id and v.tipo = 'telefono' and v.revocado_en is null),
       correo_verificado_en = (
         select min(v.verificado_en) from public.verif_datos v
          where v.cliente_id = p.id and v.tipo = 'correo' and v.revocado_en is null)
 where coalesce(p.is_admin, false) = false;

-- 3) Estado: completa SOLO con los dos; si no, pendiente
update public.profiles p
   set verificacion_estado = case
         when coalesce(p.telefono_verificado, false) and p.correo_verificado_en is not null then 'completa'
         else 'pendiente'
       end
 where coalesce(p.is_admin, false) = false;

-- 4) La administración nunca queda pendiente
update public.profiles set verificacion_estado = 'completa' where coalesce(is_admin, false) = true;

-- 5) ¿Quién quedó pendiente?
select p.email,
       p.verificacion_estado as estado,
       coalesce(p.telefono_verificado, false) as tel_ok,
       (p.correo_verificado_en is not null) as correo_ok
  from public.profiles p
 order by p.verificacion_estado desc, p.email;
