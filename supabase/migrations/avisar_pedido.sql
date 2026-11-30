-- ========================================================================
-- BARATUSS · AVISO DE PEDIDO NUEVO (a Cindy, privado, SIN datos personales)
-- 2026-09-29 · pedido por Cindy
--
-- Qué hace:
--   Cada vez que entra un pedido, avisa al Telegram privado de Cindy con
--   código, total, forma de pago, cantidad de artículos y punto de retiro.
--   NO manda nombre, teléfono ni dirección.
--
-- Cómo: trigger en `orders` -> net.http_post -> Edge Function `avisar-pedido`
--       (cubre efectivo y tarjeta, funciona 24/7 desde la nube).
-- ========================================================================

-- 1) Tabla de control (idempotencia: un aviso por pedido)
create table if not exists public.avisos_pedido (
  reference  text primary key,
  enviado_en timestamptz not null default now()
);

alter table public.avisos_pedido enable row level security;
revoke all on public.avisos_pedido from anon, authenticated;
grant all on public.avisos_pedido to service_role;

-- 2) Llave que el trigger manda a la función (mismo valor que el secreto AVISO_KEY)
--    ⚠️ SEGURIDAD: la llave real NO se escribe acá (este repo es público).
--       La llave vive en: (a) config_operativa.aviso_pedido_key y (b) el secreto AVISO_KEY
--       de la Edge Function. Para reinstalar: generá una con `python -c "import secrets;print(secrets.token_hex(20))"`
--       y ponela en los dos lugares.
insert into public.config_operativa (clave, valor, notas)
values ('aviso_pedido_key', '__AVISO_KEY__',
        'Llave interna del trigger de aviso de pedido nuevo (no es de uso humano)')
on conflict (clave) do update
  set valor = excluded.valor,
      notas = excluded.notas,
      actualizado_en = now();

-- 3) Función del trigger
create or replace function public.avisar_pedido_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_url    text := 'https://lizybztwnlrlvsrmgnug.functions.supabase.co/avisar-pedido';
  v_key    text;
  v_avisar boolean := false;
begin
  -- Efectivo (y cualquier método que no sea tarjeta): avisa al crearse.
  if tg_op = 'INSERT' then
    if coalesce(new.payment_method, '') <> 'tarjeta' then
      v_avisar := true;
    elsif new.payment_status in ('pagado', 'aprobado') then
      v_avisar := true;
    end if;
  -- Tarjeta: avisa cuando Wompi confirma el pago (no por intentos rechazados).
  elsif tg_op = 'UPDATE' then
    if new.payment_status in ('pagado', 'aprobado')
       and old.payment_status is distinct from new.payment_status then
      v_avisar := true;
    end if;
  end if;

  if v_avisar then
    select valor into v_key from public.config_operativa where clave = 'aviso_pedido_key';
    if v_key is not null and v_key <> '' then
      perform net.http_post(
        url := v_url,
        body := jsonb_build_object('reference', coalesce(new.reference, '')),
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-baratuss-key', v_key),
        timeout_milliseconds := 30000
      );
    end if;
  end if;

  return new;
end;
$fn$;

drop trigger if exists trg_avisar_pedido on public.orders;
create trigger trg_avisar_pedido
after insert or update of payment_status on public.orders
for each row execute function public.avisar_pedido_trigger();

-- 4) Prueba diaria (7:00 a.m. hora de El Salvador = 13:00 UTC)
create or replace function public.avisar_pedido_prueba()
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_url text := 'https://lizybztwnlrlvsrmgnug.functions.supabase.co/avisar-pedido';
  v_key text;
begin
  select valor into v_key from public.config_operativa where clave = 'aviso_pedido_key';
  if v_key is not null and v_key <> '' then
    perform net.http_post(
      url := v_url,
      body := jsonb_build_object('prueba', true),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-baratuss-key', v_key),
      timeout_milliseconds := 30000
    );
  end if;
end;
$fn$;

revoke all on function public.avisar_pedido_prueba() from public, anon, authenticated;
grant execute on function public.avisar_pedido_prueba() to service_role;

-- 5) Programar la prueba diaria (upsert por nombre)
do $do$
declare
  v_jobid bigint;
begin
  select jobid into v_jobid from cron.job where jobname = 'aviso-pedido-prueba-diaria';
  if v_jobid is not null then
    perform cron.unschedule(v_jobid);
  end if;
end
$do$;

select cron.schedule('aviso-pedido-prueba-diaria', '0 13 * * *', 'select public.avisar_pedido_prueba();');

-- 6) Estado final
select jobid, jobname, schedule, active from cron.job order by jobid;
