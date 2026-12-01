-- Contingencias v2 · 2026-12-01
-- 1) El paquete recuerda DÓNDE estaba antes de la contingencia (se restaura igual).
-- 2) El pedido queda marcado para siempre aunque el flujo vuelva a la normalidad.
-- 3) Se guarda el precio original y el descuento aplicado por contingencia.

alter table public.despachos add column if not exists estado_previo text;
alter table public.despachos add column if not exists contingencia_desde timestamptz;
alter table public.despachos add column if not exists mensajes_pausados boolean not null default false;

alter table public.orders add column if not exists contingencia_activo boolean not null default false;
alter table public.orders add column if not exists contingencia_motivo text;
alter table public.orders add column if not exists contingencia_nivel text;
alter table public.orders add column if not exists contingencia_destino text;
alter table public.orders add column if not exists contingencia_momento text;
alter table public.orders add column if not exists total_original numeric;
alter table public.orders add column if not exists descuento_contingencia numeric not null default 0;

alter table public.incidencias_entrega add column if not exists foto_url text;

-- Nota: las columnas son aditivas; no se toca nada de inventory ni de los pedidos existentes.
