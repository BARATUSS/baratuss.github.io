-- ============================================================================
-- 2026-12-08 — La devolución al stock nunca inventa piezas
-- ----------------------------------------------------------------------------
-- QUÉ PASÓ (compra de Isabel, 8 dic 17:37):
--   El botón de confirmar se tocó dos veces. Se creó el pedido A (vendió la
--   pieza: −1) y un segundo después el pedido B, que ya no pudo vender nada
--   (stock 0) y por eso se borró solo. Pero el borrado disparaba esta función,
--   que devolvía +1 a partir de los despachos del pedido B… aunque B nunca
--   había vendido. Resultado: el top de Isabel volvía a estar disponible.
--
-- LA REGLA NUEVA:
--   Solo se devuelve lo que de verdad se vendió y que todavía no se devolvió,
--   calculado con los movimientos del propio pedido (venta − devoluciones).
--   Si un pedido no vendió nada, borrarlo no toca el inventario.
-- ============================================================================

create or replace function public.liberar_turno_pedido()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ref    text;
  v_motivo text;
  v_puede  boolean;
  v_neto   int;
  r        record;
begin
  if tg_op = 'DELETE' then
    v_ref    := old.reference;
    v_motivo := 'Pedido eliminado';
    v_puede  := not coalesce(old.contingencia_activo, false) and not coalesce(old.stock_devuelto, false);
  else
    v_ref    := new.reference;
    v_motivo := 'Pedido ' || coalesce(new.status, 'cancelado');
    v_puede  := not coalesce(new.contingencia_activo, false) and not coalesce(new.stock_devuelto, false);
  end if;

  if v_puede then
    /* neto = lo vendido menos lo ya devuelto, producto por producto */
    for r in
      select m.inventory_id,
             sum(case when m.tipo = 'venta'      then -m.cantidad
                      when m.tipo = 'devolucion' then -m.cantidad
                      else 0 end) as neto
        from public.inventory_movements m
       where m.order_reference = v_ref
         and m.inventory_id is not null
       group by m.inventory_id
    loop
      v_neto := coalesce(r.neto, 0);
      if v_neto > 0 then
        update public.inventory
           set stock = coalesce(stock, 0) + v_neto
         where id = r.inventory_id;

        insert into public.inventory_movements (inventory_id, tipo, cantidad, order_reference, motivo, creado_por)
        values (r.inventory_id, 'devolucion', v_neto, v_ref, v_motivo, 'sistema');
      end if;
    end loop;

    if tg_op <> 'DELETE' then
      update public.orders set stock_devuelto = true where reference = v_ref;
    end if;
  end if;

  delete from public.turnos_reservas where reference = v_ref;
  delete from public.bloques_dia     where reference = v_ref;

  /* Si el pedido se BORRA, su paquete se va con él (antes quedaba huérfano y
     seguía apareciendo en Reparto). Al cancelar (UPDATE) el paquete se queda,
     porque es el historial de lo que pasó con esa pieza. */
  if tg_op = 'DELETE' then
    delete from public.despachos where order_reference = v_ref;
    return old;
  end if;
  return new;
end
$$;

-- ---------------------------------------------------------------------------
-- Arreglo de los datos de la compra de Isabel:
--   1) el despacho del pedido duplicado (que ya no existe) queda huérfano
--   2) el top vuelve a estar vendido (0 en stock), como corresponde
-- ---------------------------------------------------------------------------
delete from public.despachos
 where order_reference = 'BAR-1796751479363-DGTLDZ'
   and not exists (select 1 from public.orders o where o.reference = 'BAR-1796751479363-DGTLDZ');

update public.inventory
   set stock = 0
 where id = 16 and stock > 0;

insert into public.inventory_movements (inventory_id, tipo, cantidad, order_reference, motivo, creado_por)
select 16, 'ajuste', -1, 'BAR-1796751479074-MERQDR',
       'Corrección: la pieza es del pedido de Isabel (el borrado del duplicado la devolvió por error)', 'sistema'
 where not exists (
   select 1 from public.inventory_movements
    where inventory_id = 16 and tipo = 'ajuste' and order_reference = 'BAR-1796751479074-MERQDR'
 );

select 'listo: stock no inventa piezas' as ok,
       (select stock from public.inventory where id = 16) as stock_top,
       (select count(*) from public.despachos) as despachos;
