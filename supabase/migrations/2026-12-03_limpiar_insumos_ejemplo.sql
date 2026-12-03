-- Quitar los insumos de ejemplo (los 6 que nunca existieron) y sus líneas de saldo inicial
delete from public.compra_lineas where clasificacion = 'insumo';

delete from public.insumos;

update public.fac_recibidas f
set subtotal = coalesce(t.sub, 0),
    total    = coalesce(t.sub, 0) + coalesce(f.iva, 0),
    pagado   = coalesce(t.sub, 0) + coalesce(f.iva, 0)
from (select fac_recibida_id, sum(total_linea) sub from public.compra_lineas group by fac_recibida_id) t
where t.fac_recibida_id = f.id and f.origen = 'saldo_inicial';

select (select count(*) from insumos) insumos,
       (select count(*) from compra_lineas where clasificacion='insumo') lineas_insumo,
       (select count(*) from compra_lineas) lineas_total,
       (select round(total::numeric,2) from fac_recibidas where origen='saldo_inicial') total_saldo;
