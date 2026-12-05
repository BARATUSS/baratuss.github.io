-- ============================================================
-- Al cancelar (o borrar) un pedido se libera su bloque y su turno
-- 2026-12-04
--
-- Así, si la única clienta que había fijado el calendario cancela,
-- las fechas vuelven a estar disponibles para las demás hasta que
-- otra clienta las vuelva a fijar.
-- ============================================================
create or replace function public.liberar_turno_pedido()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (tg_op = 'DELETE') then
    delete from turnos_reservas where reference = old.reference;
    delete from bloques_dia     where reference = old.reference;
    return old;
  end if;

  if (new.status in ('cancelado', 'vencido', 'no-retirado')
      and coalesce(old.status, '') <> new.status) then
    delete from turnos_reservas where reference = new.reference;
    delete from bloques_dia     where reference = new.reference;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_liberar_turno_estado on public.orders;
create trigger trg_liberar_turno_estado
after update of status on public.orders
for each row execute function public.liberar_turno_pedido();

drop trigger if exists trg_liberar_turno_borrado on public.orders;
create trigger trg_liberar_turno_borrado
after delete on public.orders
for each row execute function public.liberar_turno_pedido();

select 'listo' as ok;
