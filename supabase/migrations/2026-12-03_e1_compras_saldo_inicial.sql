-- =====================================================================
-- E1 · Compras y facturas de proveedor  ·  Baratuss  ·  2026-12-03
-- Solo aditivo: CREATE TABLE / ADD COLUMN / INSERT.
-- No se borra, no se altera ni se mueve ningún dato existente.
-- =====================================================================

-- ---------------------------------------------------------------- 1
-- Proveedores con datos fiscales (El Salvador)
alter table public.proveedores
  add column if not exists nit        text,
  add column if not exists nrc        text,
  add column if not exists giro       text,
  add column if not exists direccion  text,
  add column if not exists tipo_doc   text default 'CCF',
  add column if not exists plazo_dias integer default 0,
  add column if not exists activo     boolean default true;

-- ---------------------------------------------------------------- 2
-- fac_recibidas pasa a ser la CABECERA de la compra
alter table public.fac_recibidas
  add column if not exists proveedor_id      bigint references public.proveedores(id),
  add column if not exists fecha_recepcion   date,
  add column if not exists estado_pago       text default 'pendiente',
  add column if not exists pagado            numeric default 0,
  add column if not exists descuento         numeric default 0,
  add column if not exists observaciones     text,
  add column if not exists registrado_por    text,
  add column if not exists origen            text default 'proveedor',
  add column if not exists updated_at        timestamptz default now();

-- una factura no se registra dos veces para el mismo proveedor
create unique index if not exists ux_fac_recibidas_control
  on public.fac_recibidas (proveedor_id, numero_control)
  where numero_control is not null;

-- ---------------------------------------------------------------- 3
-- Líneas de la compra: cada línea va a mercancía, insumo o gasto
create table if not exists public.compra_lineas (
  id                  bigserial primary key,
  fac_recibida_id     integer references public.fac_recibidas(id) on delete cascade,
  linea_no            integer,
  descripcion_original text,
  clasificacion       text default 'mercancia',   -- mercancia | insumo | gasto
  inventory_id        integer,                    -- sin FK: inventory es intocable
  insumo_id           bigint references public.insumos(id),
  cantidad_facturada  numeric default 0,
  unidad              text default 'unidad',
  precio_unitario     numeric default 0,
  descuento           numeric default 0,
  iva                 numeric default 0,
  total_linea         numeric default 0,
  tallas              text[],                     -- ['M/L'] cuando una pieza sirve para varias
  color               text,
  creado_en           timestamptz default now()
);

create index if not exists ix_compra_lineas_fac on public.compra_lineas (fac_recibida_id);
create index if not exists ix_compra_lineas_inv on public.compra_lineas (inventory_id);
create index if not exists ix_compra_lineas_ins on public.compra_lineas (insumo_id);

-- ---------------------------------------------------------------- 4
-- compras (hoy vacía) = registro de ENTRADA de mercancía por línea
alter table public.compras
  add column if not exists compra_linea_id bigint references public.compra_lineas(id),
  add column if not exists fac_recibida_id integer references public.fac_recibidas(id),
  add column if not exists proveedor_id    bigint references public.proveedores(id),
  add column if not exists clasificacion   text default 'mercancia',
  add column if not exists insumo_id       bigint references public.insumos(id);

-- ---------------------------------------------------------------- 5
-- Medidas de la etiqueta: las define la administradora (mm)
insert into public.config_operativa (clave, valor, notas)
select * from (values
  ('etiqueta_ancho_mm', '50', 'Ancho de la etiqueta en milímetros'),
  ('etiqueta_alto_mm',  '30', 'Alto de la etiqueta en milímetros'),
  ('etiqueta_talla_modo','rango', 'rango = M/L en una sola pieza · individual = una talla por pieza'),
  ('etiqueta_mostrar_precio','no', 'Si la etiqueta lleva precio o no')
) v
where not exists (select 1 from public.config_operativa c where c.clave = v.column1);

-- ---------------------------------------------------------------- 6
-- SALDO INICIAL: proveedor genérico + una factura con las 39 piezas y 6 insumos
insert into public.proveedores (nombre, nit, nrc, giro, tipo_doc, notas, activo)
select 'Saldo inicial (sin factura)', null, null, 'Inventario de arranque',
       'SIN-DOC', 'Piezas que ya estaban en bodega antes de este sistema. No tiene factura de origen.', true
where not exists (select 1 from public.proveedores where nombre = 'Saldo inicial (sin factura)');

-- cabecera
insert into public.fac_recibidas
  (tipo, numero, numero_control, fecha_emision, proveedor, nit_proveedor, items, subtotal, iva, total,
   estado_pago, pagado, origen, observaciones, registrado_por, fecha_recepcion, proveedor_id)
select 'SIN-DOC', 'SI-2026-12', 'SI-2026-12-001', current_date,
       'Saldo inicial (sin factura)', null, '[]'::jsonb, 0, 0, 0,
       'pagada', 0, 'saldo_inicial', 'Inventario de arranque al 2026-12-03', 'admin', current_date,
       (select id from public.proveedores where nombre = 'Saldo inicial (sin factura)' limit 1)
where not exists (select 1 from public.fac_recibidas where origen = 'saldo_inicial');

-- líneas de MERCANCÍA (una por producto: cantidad = stock actual, costo = costo actual)
insert into public.compra_lineas
  (fac_recibida_id, linea_no, descripcion_original, clasificacion, inventory_id,
   cantidad_facturada, unidad, precio_unitario, total_linea, tallas, color)
select (select id from public.fac_recibidas where origen = 'saldo_inicial' limit 1),
       row_number() over (order by i.id),
       i.name, 'mercancia', i.id,
       coalesce(i.stock, 0), 'unidad', coalesce(i.cost_price, 0),
       coalesce(i.stock, 0) * coalesce(i.cost_price, 0),
       i.sizes, nullif(i.colors, '')
from public.inventory i
where not exists (
  select 1 from public.compra_lineas cl
  join public.fac_recibidas f on f.id = cl.fac_recibida_id
  where f.origen = 'saldo_inicial' and cl.inventory_id = i.id
);

-- líneas de INSUMO (cantidad = stock actual, costo = costo unitario actual)
insert into public.compra_lineas
  (fac_recibida_id, linea_no, descripcion_original, clasificacion, insumo_id,
   cantidad_facturada, unidad, precio_unitario, total_linea)
select (select id from public.fac_recibidas where origen = 'saldo_inicial' limit 1),
       1000 + row_number() over (order by s.id),
       s.nombre, 'insumo', s.id,
       coalesce(s.stock, 0), coalesce(s.unidad, 'unidad'), coalesce(s.costo_unitario, 0),
       coalesce(s.stock, 0) * coalesce(s.costo_unitario, 0)
from public.insumos s
where not exists (
  select 1 from public.compra_lineas cl
  join public.fac_recibidas f on f.id = cl.fac_recibida_id
  where f.origen = 'saldo_inicial' and cl.insumo_id = s.id
);

-- totales de la cabecera = suma de sus líneas
update public.fac_recibidas f
set subtotal = coalesce(t.sub, 0),
    total    = coalesce(t.sub, 0) + coalesce(f.iva, 0),
    pagado   = coalesce(t.sub, 0) + coalesce(f.iva, 0)
from (select fac_recibida_id, sum(total_linea) sub from public.compra_lineas group by fac_recibida_id) t
where t.fac_recibida_id = f.id and f.origen = 'saldo_inicial';
