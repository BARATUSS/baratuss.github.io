-- ============================================================
-- 2026-12-04 — v5: la devolución al stock ocurre UNA sola vez
--
-- El disparador ahora es el único que devuelve piezas al cancelar
-- o borrar. Para que ningún camino (WhatsApp, contingencia, panel)
-- devuelva dos veces, el pedido lleva la marca `stock_devuelto`.
-- ============================================================

alter table public.orders add column if not exists stock_devuelto boolean not null default false;

create or replace function public.liberar_turno_pedido()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ref    text;
  v_dev    boolean;
  v_motivo text;
  r        record;
begin
  if tg_op = 'DELETE' then
    v_ref := old.reference;
    v_dev := not coalesce(old.contingencia_activo, false) and not coalesce(old.stock_devuelto, false);
    v_motivo := 'Pedido eliminado';
  else
    v_ref := new.reference;
    v_dev := not coalesce(new.contingencia_activo, false) and not coalesce(new.stock_devuelto, false);
    v_motivo := 'Pedido ' || coalesce(new.status, 'cancelado');
  end if;

  if v_dev then
    for r in select inventory_id, coalesce(qty, 1) as qty
               from public.despachos
              where order_reference = v_ref and inventory_id is not null loop
      update public.inventory
         set stock = coalesce(stock, 0) + r.qty
       where id = r.inventory_id;

      insert into public.inventory_movements (inventory_id, tipo, cantidad, order_reference, motivo, creado_por)
      values (r.inventory_id, 'devolucion', r.qty, v_ref, v_motivo, 'sistema');
    end loop;

    -- marca: esta pieza ya volvió, no se vuelve a sumar
    if tg_op <> 'DELETE' then
      update public.orders set stock_devuelto = true where reference = v_ref;
    end if;
  end if;

  delete from public.turnos_reservas where reference = v_ref;
  delete from public.bloques_dia     where reference = v_ref;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

select 'listo v5' as ok;
