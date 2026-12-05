-- ============================================================
-- 2026-12-05 — v6: cerrar un pedido devuelve el stock UNA vez
--
-- `cerrar_pedido_sin_venta` devolvía las piezas y acto seguido ponía el
-- pedido en 'cancelado'. Con el disparador nuevo (que también devuelve),
-- se sumaban dos veces. Ahora la base es la única que devuelve:
--   1) el disparador devuelve la pieza,
--   2) nunca devuelve una pieza ya entregada,
--   3) si hay contingencia activa (merma, proveedor, liquidación…), no toca stock.
-- ============================================================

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
              where order_reference = v_ref
                and inventory_id is not null
                and coalesce(estado_logistico, '') <> 'entregado' loop
      update public.inventory
         set stock = coalesce(stock, 0) + r.qty
       where id = r.inventory_id;

      insert into public.inventory_movements (inventory_id, tipo, cantidad, order_reference, motivo, creado_por)
      values (r.inventory_id, 'devolucion', r.qty, v_ref, v_motivo, 'sistema');
    end loop;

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

-- El cierre ya no mueve stock: lo hace el disparador al pasar a cancelado.
create or replace function public.cerrar_pedido_sin_venta(p_ref text, p_motivo text default 'cancelado')
returns json
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_existe boolean;
  v_piezas int := 0;
begin
  select true into v_existe from orders where reference = p_ref;
  if v_existe is null then
    return json_build_object('ok', false, 'motivo', 'pedido_no_existe');
  end if;

  select count(*) into v_piezas
    from despachos
   where order_reference = p_ref
     and inventory_id is not null
     and coalesce(estado_logistico, '') <> 'entregado';

  update orders
     set status = p_motivo,
         updated_at = now()
   where reference = p_ref;

  update despachos
     set estado_logistico = p_motivo,
         updated_at = now(),
         notas = coalesce(notas, '') || E'\n🔒 ' || p_motivo || ' ' || to_char(now() - interval '6 hours', 'YYYY-MM-DD HH24:MI')
   where order_reference = p_ref
     and estado_logistico not in ('entregado');

  return json_build_object('ok', true, 'items_devueltos', v_piezas, 'estado', p_motivo);
end $function$;

-- Ventana del no-show, configurable desde el panel (horas)
insert into public.config_operativa (clave, valor, notas)
values ('noshow_cierre_horas', '24', 'Horas que espera la respuesta al mensaje de no-show antes de cancelar solo')
on conflict (clave) do nothing;

select 'listo v6' as ok;
