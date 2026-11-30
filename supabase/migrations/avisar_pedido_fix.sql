-- ========================================================================
-- BLINDAJE: el aviso NUNCA debe romper una compra.
-- Si Telegram/pg_net falla, la transacción de la compra sigue igual.
-- (Se re-aplican solo las dos funciones; el trigger y el cron quedan igual.)
-- ========================================================================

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
      -- Un aviso que falla JAMÁS debe tumbar la compra del cliente.
      null;
    end;
  end if;

  return new;
end;
$fn$;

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
  exception when others then
    null;
  end;
end;
$fn$;

revoke all on function public.avisar_pedido_prueba() from public, anon, authenticated;
grant execute on function public.avisar_pedido_prueba() to service_role;

select tgname from pg_trigger where tgrelid = 'orders'::regclass and tgname = 'trg_avisar_pedido';
