-- =====================================================================
-- MERMA / PÉRDIDA en "Ajustar pedido" (nov-2026)
-- Cindy: cuando un producto se dañó / se perdió / no aparece, NO debe
-- volver al stock vendible; debe marcarse como MERMA y su COSTO quedar
-- registrado como PÉRDIDA (gastos + movimiento de inventario).
-- =====================================================================

CREATE OR REPLACE FUNCTION public.ajustar_pedido(p_ref text, p_items jsonb, p_motivo text DEFAULT 'no disponible'::text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_items   jsonb;
  v_total   numeric;
  v_it      jsonb;
  v_id      bigint;
  v_qty     int;
  v_talla   text;
  v_precio  numeric;
  v_resta   numeric := 0;
  v_count   int := 0;
  v_cost    numeric;
  v_nombre  text;
  v_es_merma boolean;
begin
  select items, total into v_items, v_total from public.orders where reference = p_ref;
  if v_items is null then
    return json_build_object('ok', false, 'motivo', 'pedido_no_existe');
  end if;
  if coalesce(jsonb_array_length(p_items), 0) = 0 then
    return json_build_object('ok', false, 'motivo', 'sin_items');
  end if;

  -- ¿Es pérdida (merma)? Se dañó / se perdió / no aparece → la pieza no vuelve al stock
  v_es_merma := lower(coalesce(p_motivo, '')) in
    ('se dañó', 'se daño', 'se perdio', 'se perdió', 'no está', 'no esta');

  for v_it in select * from jsonb_array_elements(p_items) loop
    v_id   := coalesce((v_it->>'id')::bigint, -1);
    v_qty  := coalesce((v_it->>'qty')::int, 1);
    v_talla := nullif(v_it->>'talla', '');
    if v_id <= 0 then continue; end if;

    -- costo y nombre del producto (para registrar la pérdida)
    select coalesce(cost_price, 0), name into v_cost, v_nombre
      from public.inventory where id = v_id;
    v_nombre := coalesce(v_nombre, 'Producto #' || v_id);

    if v_es_merma then
      -- MERMA: NO se devuelve al stock; se limpia la reserva y se registra la pérdida
      update public.inventory
         set reservado_hasta = null, reservado_token = null, updated_at = now()
       where id = v_id;
      insert into public.gastos (categoria, descripcion, monto, creado_por)
       values ('merma',
               v_nombre || ' × ' || v_qty || ' — ' || coalesce(p_motivo, 'no disponible') || ' (pedido ' || p_ref || ')',
               v_cost * v_qty, 'sistema');
      insert into public.inventory_movements (inventory_id, tipo, cantidad, order_reference, costo_unitario, motivo)
       values (v_id, 'merma', -v_qty, p_ref, v_cost, coalesce(p_motivo, 'no disponible'));
    else
      -- producto aún vendible: se devuelve al stock
      perform devolver_stock(v_id, v_qty);
    end if;

    -- sus tarjetas de despacho quedan 'no-disponible' (salen de las listas)
    if v_talla is null then
      update public.despachos
         set estado_logistico = 'no-disponible', updated_at = now(),
             notas = coalesce(notas, '') || E'\n✂️ NO DISPONIBLE: ' || coalesce(p_motivo, '') || ' ' ||
                     to_char(now() - interval '6 hours', 'YYYY-MM-DD HH24:MI')
       where order_reference = p_ref and inventory_id = v_id
         and coalesce(estado_logistico, '') <> 'entregado';
    else
      update public.despachos
         set estado_logistico = 'no-disponible', updated_at = now(),
             notas = coalesce(notas, '') || E'\n✂️ NO DISPONIBLE: ' || coalesce(p_motivo, '') || ' ' ||
                     to_char(now() - interval '6 hours', 'YYYY-MM-DD HH24:MI')
       where order_reference = p_ref and inventory_id = v_id and coalesce(talla, '') = v_talla
         and coalesce(estado_logistico, '') <> 'entregado';
    end if;

    -- cuánto hay que descontar del total (precio del propio pedido)
    v_precio := null;
    select coalesce((x->>'price')::numeric, 0) into v_precio
      from jsonb_array_elements(v_items) x
     where (x->>'id')::bigint = v_id
       and (v_talla is null or coalesce(x->>'size', x->>'talla', '') = v_talla)
     limit 1;
    if v_precio is null then
      select coalesce((x->>'price')::numeric, 0) into v_precio
        from jsonb_array_elements(v_items) x where (x->>'id')::bigint = v_id limit 1;
    end if;
    v_resta := v_resta + coalesce(v_precio, 0) * v_qty;
    v_count := v_count + 1;
  end loop;

  update public.orders
     set total = greatest(0, round(coalesce(v_total, 0) - v_resta, 2)),
         updated_at = now()
   where reference = p_ref;

  return json_build_object('ok', true, 'items_ajustados', v_count,
                           'descontado', round(v_resta, 2),
                           'total_anterior', v_total,
                           'total_nuevo', greatest(0, round(coalesce(v_total, 0) - v_resta, 2)),
                           'merma', v_es_merma);
end $function$;
