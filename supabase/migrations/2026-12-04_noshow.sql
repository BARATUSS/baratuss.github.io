-- ============================================================
-- NO-SHOW · paso 1
-- El no-show deja de vivir solo en el navegador: se guarda en el pedido.
-- ============================================================
alter table public.orders add column if not exists no_show int not null default 0;
alter table public.orders add column if not exists no_show_at timestamptz;
alter table public.orders add column if not exists no_show_motivo text;
alter table public.orders add column if not exists agendamientos int not null default 0;

-- El reembolso necesita saber cuánto se retuvo y por qué
alter table public.reembolsos add column if not exists monto_bruto numeric;
alter table public.reembolsos add column if not exists retencion_pct numeric;
alter table public.reembolsos add column if not exists retencion_monto numeric;

-- Reglas configurables desde la base (no hay que tocar código para cambiarlas)
insert into public.config_operativa (clave, valor, notas) values
  ('noshow_retencion_pct', '10', 'Porcentaje que se retiene por gastos de administracion en el 2do no-show'),
  ('noshow_max_agendamientos', '2', 'Cuantas veces se puede agendar antes de cancelar'),
  ('noshow_reserva_dias', '2', 'Dias que se guarda la pieza mientras la clienta responde')
on conflict (clave) do nothing;

select 'listo' as ok;
