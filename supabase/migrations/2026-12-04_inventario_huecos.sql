-- ============================================================
-- 2026-12-04 — HUECOS DEL INVENTARIO
--
-- 1) La venta deja su movimiento (-qty) en inventory_movements.
-- 2) Borrar o cancelar un pedido devuelve la pieza al stock, SALVO
--    que el pedido tenga una contingencia activa: en ese caso la
--    pieza ya se fue a merma / proveedor / liquidación / reemplazo /
--    reposición y no debe volver a la venta.
-- 3) El paquete nace con Cindy como entregadora por defecto.
-- ============================================================

-- 1) VENDER Y DEJAR RASTRO ------------------------------------------
drop function if exists public.vender_carrito(jsonb, text);

create or replace function public.vender_carrito(p_items jsonb, p_token text, p_reference text default null)
returns json
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  it      jsonb;
  v_id    bigint;
  v_qty   int;
  v_stock int;
  v_hasta timestamptz;
  v_tok   text;
  v_n     int := 0;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    return json_build_object('ok', false, 'motivo', 'faltan_datos');
  end if;

  -- 1) VALIDAR TODO PRIMERO (con bloqueo): si algo no está disponible, no se toca nada
  for it in select value from jsonb_array_elements(p_items) loop
    v_id  := coalesce((it->>'id')::bigint, 0);
    v_qty := greatest(coalesce((it->>'qty')::int, 1), 1);

    select stock, reservado_hasta, reservado_token
      into v_stock, v_hasta, v_tok
      from public.inventory
     where id = v_id
       for update;

    if not found then
      return json_build_object('ok', false, 'motivo', 'no_existe', 'producto', v_id);
    end if;
    if coalesce(v_stock, 0) < v_qty then
      return json_build_object('ok', false, 'motivo', 'sin_stock', 'producto', v_id);
    end if;
    if v_hasta is not null and v_hasta > now() and coalesce(v_tok, '') <> coalesce(p_token, '') then
      return json_build_object('ok', false, 'motivo', 'reservada_por_otro', 'producto', v_id);
    end if;
  end loop;

  -- 2) VENDER TODO (una sola transacción: si algo falla, se deshace completo)
  for it in select value from jsonb_array_elements(p_items) loop
    v_id  := coalesce((it->>'id')::bigint, 0);
    v_qty := greatest(coalesce((it->>'qty')::int, 1), 1);

    update public.inventory
       set stock = stock - v_qty,
           reservado_hasta = null,
           reservado_token = null
     where id = v_id;

    -- la venta queda en el historial del producto
    insert into public.inventory_movements (inventory_id, tipo, cantidad, order_reference, motivo, creado_por)
    values (v_id, 'venta', -v_qty, p_reference, 'Venta' || coalesce(' · ' || p_reference, ''), 'sistema');

    v_n := v_n + 1;
  end loop;

  return json_build_object('ok', true, 'vendidos', v_n);
end
$function$;

grant execute on function public.vender_carrito(jsonb, text, text) to anon, authenticated, service_role;

-- 2) BORRAR / CANCELAR DEVUELVE AL STOCK (salvo contingencia) --------
create or replace function public.liberar_turno_pedido()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ref   text;
  v_dev   boolean;
  v_motivo text;
  r       record;
begin
  if tg_op = 'DELETE' then
    v_ref := old.reference;
    v_dev := not coalesce(old.contingencia_activo, false);
    v_motivo := 'Pedido eliminado';
  else
    v_ref := new.reference;
    v_dev := not coalesce(new.contingencia_activo, false);
    v_motivo := 'Pedido ' || coalesce(new.status, 'cancelado');
  end if;

  -- ¿vuelve la pieza a la venta?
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
  end if;

  -- el bloque y el turno del día se liberan siempre
  delete from public.turnos_reservas where reference = v_ref;
  delete from public.bloques_dia     where reference = v_ref;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

-- el disparador de estado solo actúa cuando el pedido se cancela o vence
drop trigger if exists trg_liberar_turno_estado on public.orders;
create trigger trg_liberar_turno_estado
after update of status on public.orders
for each row
when (new.status in ('cancelado', 'vencido', 'no-retirado') and coalesce(old.status, '') <> new.status)
execute function public.liberar_turno_pedido();

drop trigger if exists trg_liberar_turno_borrado on public.orders;
create trigger trg_liberar_turno_borrado
after delete on public.orders
for each row execute function public.liberar_turno_pedido();

-- 3) CINDY ES LA ENTREGADORA POR DEFECTO ---------------------------
alter table public.despachos alter column entregador set default 'Cindy';

update public.despachos
   set entregador = 'Cindy'
 where entregador is null
   and estado_logistico not in ('entregado', 'cancelado');

select 'listo v4' as ok;
