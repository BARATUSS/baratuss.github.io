-- ============================================================================
-- POS (Punto de venta) — 2026-12-10
-- Una sola fuente de verdad: reutiliza orders / order_items / pagos / ventas /
-- inventory_movements / despachos. Solo se agrega lo que NO existe:
--   · orders.origen / orders.pos_idem   (marca de venta presencial + idempotencia)
--   · ventas.origen
--   · caja_movimientos                  (no hay caja en el sistema)
-- ============================================================================

alter table public.orders  add column if not exists origen   text not null default 'online';
alter table public.orders  add column if not exists pos_idem text;
alter table public.ventas  add column if not exists origen   text not null default 'online';

create unique index if not exists ux_orders_pos_idem
  on public.orders (pos_idem) where pos_idem is not null;

create table if not exists public.caja_movimientos (
  id              bigserial primary key,
  fecha           date not null default ((now() at time zone 'America/El_Salvador')::date),
  tipo            text not null check (tipo in ('ingreso', 'egreso', 'retiro', 'ajuste')),
  metodo          text,
  monto           numeric not null,
  order_reference text,
  motivo          text,
  creado_por      text,
  creado_en       timestamptz not null default now()
);
create index if not exists ix_caja_mov_fecha on public.caja_movimientos (fecha);

-- ── Precio de venta al público (el mismo que ve la clienta en la tienda) ────
create or replace function public.precio_venta_final(p numeric)
returns numeric language sql immutable as $function$
  select round((coalesce(p, 0) * 1.16955 + 0.25) * 20) / 20;
$function$;

-- ── El aviso de pedido (Telegram) no aplica a una venta de mostrador ────────
create or replace function public.avisar_pedido_trigger()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare
  v_url    text := 'https://lizybztwnlrlvsrmgnug.functions.supabase.co/avisar-pedido';
  v_key    text;
  v_avisar boolean := false;
begin
  if new.origen = 'pos' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if coalesce(new.payment_method, '') <> 'tarjeta' then
      v_avisar := true;
    elsif new.payment_status in ('pagado', 'aprobado') then
      v_avisar := true;
    end if;
  elsif tg_op = 'UPDATE' then
    if new.payment_status in ('pagado', 'aprobado')
       and old.payment_status is distinct from new.payment_status then
      v_avisar := true;
    end if;
  end if;

  if v_avisar then
    begin
      select valor into v_key from public.config_operativa where clave = 'aviso_pedido_key';
      if v_key is not null and v_key <> '' then
        perform net.http_post(
          url := v_url,
          body := jsonb_build_object('reference', coalesce(new.reference, '')),
          headers := jsonb_build_object('Content-Type', 'application/json', 'x-baratuss-key', v_key),
          timeout_milliseconds := 30000
        );
      end if;
    exception when others then
      null;
    end;
  end if;

  return new;
end;
$function$;

-- ═══════════════════════════════════════════════════════════════════════════
-- pos_vender: TODO en una transacción. Si algo falla, no queda nada a medias.
-- ═══════════════════════════════════════════════════════════════════════════
create or replace function public.pos_vender(
  p_items        jsonb,
  p_metodo       text,
  p_recibido     numeric default null,
  p_cliente      jsonb   default null,
  p_descuento_pct numeric default 0,
  p_motivo       text    default null,
  p_idem         text    default null,
  p_operador     text    default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_it      jsonb;
  v_p       record;
  v_cant    int;
  v_precio  numeric;
  v_sub     numeric := 0;
  v_costo   numeric := 0;
  v_desc    numeric;
  v_total   numeric;
  v_lineas  jsonb := '[]'::jsonb;
  v_ref     text;
  v_prev    text;
  v_nombre  text;
  v_fecha   date := (now() at time zone 'America/El_Salvador')::date;
  v_cambio  numeric;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    return jsonb_build_object('ok', false, 'error', 'No hay productos en la venta');
  end if;

  if coalesce(p_metodo, '') not in ('efectivo', 'transferencia', 'tarjeta', 'otro') then
    return jsonb_build_object('ok', false, 'error', 'Forma de pago no válida');
  end if;

  if coalesce(p_descuento_pct, 0) < 0 or coalesce(p_descuento_pct, 0) > 100 then
    return jsonb_build_object('ok', false, 'error', 'Descuento inválido');
  end if;

  if coalesce(p_descuento_pct, 0) > 10 and coalesce(btrim(p_motivo), '') = '' then
    return jsonb_build_object('ok', false, 'error', 'Un descuento mayor al 10% necesita motivo');
  end if;

  -- Idempotencia: el mismo intento no genera dos ventas
  if coalesce(p_idem, '') <> '' then
    select reference into v_prev from public.orders where pos_idem = p_idem limit 1;
    if v_prev is not null then
      return jsonb_build_object('ok', true, 'reference', v_prev, 'repetido', true,
                                'total', (select total from public.orders where reference = v_prev));
    end if;
  end if;

  -- Unidades: se bloquean una por una (nadie puede vender la misma pieza dos veces)
  for v_it in select * from jsonb_array_elements(p_items) loop
    v_cant := greatest(1, coalesce((v_it ->> 'qty')::int, 1));

    select id, sku, name, stock, sale_price, cost_price, sizes, reservado_hasta
      into v_p
      from public.inventory
     where id = (v_it ->> 'id')::int
       for update;

    if not found then
      return jsonb_build_object('ok', false, 'error', 'Producto no encontrado');
    end if;

    if coalesce((v_it ->> 'talla'), '') = '' and coalesce(array_length(v_p.sizes, 1), 0) > 0 then
      return jsonb_build_object('ok', false, 'error', format('%s necesita talla', v_p.name));
    end if;

    if coalesce(v_p.stock, 0) < v_cant then
      return jsonb_build_object('ok', false,
        'error', format('Sin disponibilidad: %s (quedan %s)', v_p.name, coalesce(v_p.stock, 0)));
    end if;

    if v_p.reservado_hasta is not null and v_p.reservado_hasta > now() then
      return jsonb_build_object('ok', false,
        'error', format('%s está reservado por una compra en línea', v_p.name));
    end if;

    v_precio := public.precio_venta_final(v_p.sale_price);
    v_sub    := v_sub + v_precio * v_cant;
    v_costo  := v_costo + coalesce(v_p.cost_price, 0) * v_cant;
    v_lineas := v_lineas || jsonb_build_object(
      'id', v_p.id, 'name', v_p.name, 'qty', v_cant, 'sku', coalesce(v_p.sku, ''),
      'precio', v_precio, 'talla', nullif(v_it ->> 'talla', '')
    );
  end loop;

  v_desc  := round(v_sub * coalesce(p_descuento_pct, 0) / 100.0, 2);
  v_total := v_sub - v_desc;

  v_ref := 'BAR-POS-' || to_char(now(), 'YYMMDDHH24MISS') || '-' ||
           upper(substr(md5(random()::text), 1, 4));

  v_nombre := coalesce(nullif(btrim(p_cliente ->> 'nombre'), ''), 'Consumidor final');

  insert into public.orders (reference, items, total, status, payment_status, payment_method,
                             customer_name, customer_phone, origen, pos_idem)
  values (v_ref, v_lineas, v_total, 'entregado', 'pagado', p_metodo,
          v_nombre, nullif(btrim(p_cliente ->> 'telefono'), ''), 'pos', nullif(p_idem, ''));

  -- Los despachos los crea el trigger del pedido: aquí solo se marcan entregados
  update public.despachos
     set estado_logistico = 'entregado',
         metodo_entrega   = 'pos',
         destino          = 'Punto de venta',
         fecha_programada = v_fecha,
         entregador       = p_operador,
         updated_at       = now()
   where order_reference = v_ref;

  -- Inventario: salida de cada unidad + su movimiento (historial)
  for v_it in select * from jsonb_array_elements(v_lineas) loop
    update public.inventory
       set stock = stock - (v_it ->> 'qty')::int,
           updated_at = now()
     where id = (v_it ->> 'id')::int;

    insert into public.inventory_movements (inventory_id, tipo, cantidad, order_reference, motivo, creado_por)
    values ((v_it ->> 'id')::int, 'venta_pos', -((v_it ->> 'qty')::int), v_ref,
            'Venta en punto de venta', p_operador);
  end loop;

  insert into public.pagos (order_reference, metodo, monto, estado, referencia, pagado_en)
  values (v_ref, p_metodo, v_total, 'pagado',
          nullif(btrim(p_cliente ->> 'referencia'), ''), now());

  insert into public.ventas (order_reference, fecha_compra, cliente, telefono, metodo_pago,
                             punto_entrega, total_bruto, iva_incluido, venta_neta, costo_productos,
                             utilidad_bruta, utilidad_neta, items, registrado_por, origen)
  values (v_ref, v_fecha, v_nombre, nullif(btrim(p_cliente ->> 'telefono'), ''), p_metodo,
          'Punto de venta', v_total, round(v_total - v_total / 1.13, 2), round(v_total / 1.13, 2), v_costo,
          round(v_total / 1.13 - v_costo, 2), round(v_total / 1.13 - v_costo, 2), v_lineas, p_operador, 'pos');

  -- Caja: solo entra dinero real (efectivo o transferencia ya confirmada)
  if p_metodo in ('efectivo', 'transferencia') then
    insert into public.caja_movimientos (fecha, tipo, metodo, monto, order_reference, motivo, creado_por)
    values (v_fecha, 'ingreso', p_metodo, v_total, v_ref, 'Venta POS', p_operador);
  end if;

  v_cambio := case when p_metodo = 'efectivo' and p_recibido is not null
                   then greatest(0, round(p_recibido - v_total, 2)) else 0 end;

  return jsonb_build_object(
    'ok', true,
    'reference', v_ref,
    'total', v_total,
    'subtotal', v_sub,
    'descuento', v_desc,
    'cambio', v_cambio,
    'metodo', p_metodo,
    'cliente', v_nombre,
    'items', v_lineas,
    'operador', coalesce(p_operador, ''),
    'fecha', v_fecha
  );
exception
  when unique_violation then
    -- choque de idempotencia: devolver la venta que ya existe, nunca duplicar
    select reference into v_prev from public.orders where pos_idem = p_idem limit 1;
    if v_prev is not null then
      return jsonb_build_object('ok', true, 'reference', v_prev, 'repetido', true);
    end if;
    return jsonb_build_object('ok', false, 'error', 'No se pudo registrar la venta (choque de datos)');
end;
$function$;

comment on function public.pos_vender(jsonb, text, numeric, jsonb, numeric, text, text, text) is
  'Venta presencial atómica: pedido origen pos + stock + movimientos + pago + venta + caja.';
