-- Relleno: los pedidos que ya existen también fijan su bloque (decisión del 4-dic)
insert into public.bloques_dia (fecha, bloque, lugar, desde, hasta, reference)
select '2026-12-05'::date, 'mañana', 'Metrocentro', '09:00'::time, '11:00'::time, 'BAR-1796089949414-JE4KDC'
where not exists (select 1 from public.bloques_dia where fecha = '2026-12-05' and bloque = 'mañana');

insert into public.turnos_reservas (fecha, lugar, hora, reference)
select '2026-12-05'::date, 'Metrocentro', '10:30'::time, 'BAR-1796089949414-JE4KDC'
where not exists (
  select 1 from public.turnos_reservas
   where fecha = '2026-12-05' and lugar = 'Metrocentro' and hora = '10:30' and reference = 'BAR-1796089949414-JE4KDC'
);

select b.fecha, b.bloque, b.lugar, b.reference,
       (select count(*) from public.turnos_reservas t where t.reference = b.reference) as turnos
  from public.bloques_dia b;
