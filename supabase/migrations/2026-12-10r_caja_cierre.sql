-- ============================================================================
-- Cierre de caja (2026-12-10)
-- Una caja por día: se compara el efectivo que DEBERÍA haber con el contado.
-- No se borra ni se corrige un cierre: es un registro (auditoría).
-- ============================================================================

create table if not exists public.caja_cierres (
  id           bigserial primary key,
  fecha        date not null unique,
  esperado     numeric not null,
  contado      numeric not null,
  diferencia   numeric not null,
  efectivo     numeric not null default 0,
  transferencia numeric not null default 0,
  ventas       integer not null default 0,
  notas        text,
  cerrado_por  text,
  cerrado_en   timestamptz not null default now()
);

-- ── Resumen de la caja del día (lo que ve la pantalla) ──────────────────────
create or replace function public.caja_resumen(p_fecha date default null)
returns jsonb
language sql
security definer
set search_path to 'public'
as $function$
  with f as (
    select coalesce(p_fecha, (now() at time zone 'America/El_Salvador')::date) as fecha
  ),
  m as (
    select c.* from public.caja_movimientos c, f where c.fecha = f.fecha
  )
  select jsonb_build_object(
    'fecha', (select fecha from f),
    'efectivo', coalesce((select sum(monto) from m where metodo = 'efectivo' and tipo = 'ingreso'), 0)
              - coalesce((select sum(monto) from m where metodo = 'efectivo' and tipo in ('egreso', 'retiro')), 0),
    'transferencia', coalesce((select sum(monto) from m where metodo = 'transferencia' and tipo = 'ingreso'), 0),
    'otros', coalesce((select sum(monto) from m where metodo not in ('efectivo', 'transferencia') and tipo = 'ingreso'), 0),
    'ventas', (select count(*) from m where tipo = 'ingreso'),
    'movimientos', (select count(*) from m),
    'cierre', (select to_jsonb(x) from public.caja_cierres x, f where x.fecha = f.fecha)
  );
$function$;

-- ── Cerrar la caja del día ──────────────────────────────────────────────────
create or replace function public.caja_cerrar(
  p_contado numeric,
  p_notas   text default null,
  p_por     text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_hoy  date := (now() at time zone 'America/El_Salvador')::date;
  v_res  jsonb;
  v_esp  numeric;
  v_efe  numeric;
  v_tra  numeric;
  v_ven  int;
  v_id   bigint;
begin
  if p_contado is null or p_contado < 0 then
    return jsonb_build_object('ok', false, 'error', 'Escribí cuánto efectivo contaste');
  end if;

  if exists (select 1 from public.caja_cierres where fecha = v_hoy) then
    return jsonb_build_object('ok', false, 'error', 'La caja de hoy ya está cerrada',
      'cierre', (select to_jsonb(x) from public.caja_cierres x where x.fecha = v_hoy));
  end if;

  v_res := public.caja_resumen(v_hoy);
  v_efe := coalesce((v_res ->> 'efectivo')::numeric, 0);
  v_tra := coalesce((v_res ->> 'transferencia')::numeric, 0);
  v_ven := coalesce((v_res ->> 'ventas')::int, 0);
  v_esp := v_efe;

  insert into public.caja_cierres (fecha, esperado, contado, diferencia, efectivo, transferencia, ventas, notas, cerrado_por)
  values (v_hoy, v_esp, p_contado, round(p_contado - v_esp, 2), v_efe, v_tra, v_ven, nullif(btrim(p_notas), ''), p_por)
  returning id into v_id;

  return jsonb_build_object(
    'ok', true,
    'id', v_id,
    'fecha', v_hoy,
    'esperado', v_esp,
    'contado', p_contado,
    'diferencia', round(p_contado - v_esp, 2),
    'efectivo', v_efe,
    'transferencia', v_tra,
    'ventas', v_ven,
    'por', coalesce(p_por, '')
  );
end;
$function$;

comment on function public.caja_cerrar(numeric, text, text) is
  'Cierre de caja del día: esperado (efectivo de las ventas) vs contado.';
