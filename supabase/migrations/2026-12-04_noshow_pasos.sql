-- ============================================================
-- NO-SHOW · paso 2 — conversación por pasos
-- El caso guarda en qué paso va (reagendar: fecha → hora;
-- cancelar: motivo → confirmación) y lo que eligió la clienta.
-- ============================================================
alter table public.incidencias_entrega add column if not exists datos jsonb not null default '{}'::jsonb;
alter table public.incidencias_entrega add column if not exists intento int;
alter table public.incidencias_entrega add column if not exists motivo_cliente text;
alter table public.incidencias_entrega add column if not exists reagendado_a date;
alter table public.incidencias_entrega add column if not exists reagendado_hora text;

select 'listo' as ok;
