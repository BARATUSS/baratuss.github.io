-- ============================================================
-- NO-SHOW · paso 3 — pruebas
-- Deja marcado que un caso fue una PRUEBA (no cuenta para nada)
-- y permite anularla devolviendo el pedido a como estaba.
-- ============================================================
alter table public.incidencias_entrega add column if not exists es_prueba boolean not null default false;
alter table public.incidencias_entrega add column if not exists anulada_en timestamptz;

select 'listo' as ok;
