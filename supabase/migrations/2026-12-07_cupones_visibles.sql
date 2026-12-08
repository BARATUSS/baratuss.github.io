-- ============================================================================
-- Los cupones existen pero la clienta no los puede ver
-- ----------------------------------------------------------------------------
-- `cupones` solo tenía política para administración, así que "Mis cupones"
-- consultaba y recibía la lista VACÍA (sin error). La clienta veía
-- "No tenés cupones por ahora" aunque el cupón estuviera creado.
-- Se agrega SOLO lectura de los propios (por cuenta o por correo).
-- No se toca la política de administración ni se permite escribir.
-- ============================================================================

drop policy if exists "cupones: la clienta ve los suyos" on public.cupones;

create policy "cupones: la clienta ve los suyos"
on public.cupones
for select
to authenticated
using (
    user_id = auth.uid()
    or lower(cliente_email) = lower(coalesce((select p.email from public.profiles p where p.id = auth.uid()), ''))
);

-- Verificación: ¿el cupón de Isabel se puede leer como ella?
do $$
declare n int;
begin
    set local role authenticated;
    perform set_config('request.jwt.claims',
        '{"sub":"e9e57589-7f7e-4de0-9cbd-8c7b453dc906","role":"authenticated","email":"marisabelherrera64@gmail.com"}', true);
    select count(*) into n from public.cupones;
    raise notice 'cupones que ve Isabel: %', n;
end $$;
