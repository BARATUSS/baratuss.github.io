-- =====================================================================
-- Promociones reales · Baratuss · 2026-12-03
-- Solo aditivo. Nada existente se toca.
-- =====================================================================
create table if not exists public.promociones (
  id          bigserial primary key,
  nombre      text not null,
  tipo        text not null default 'pct',      -- pct | monto | envio | 2x1
  valor       numeric not null default 0,
  alcance     text not null default 'tienda',   -- tienda | categoria | producto
  objetivo    text,
  codigo      text,
  desde       date,
  hasta       date,
  minimo      numeric default 0,
  tope        integer default 0,
  usos        integer default 0,
  estado      text default 'activa',            -- activa | pausada
  acumulable  boolean default false,
  creado_por  text,
  creado_en   timestamptz default now(),
  updated_at  timestamptz default now()
);

create unique index if not exists ux_promociones_codigo
  on public.promociones (upper(codigo))
  where codigo is not null and codigo <> '';

alter table public.promociones enable row level security;

drop policy if exists promo_lee_todos on public.promociones;
create policy promo_lee_todos on public.promociones
  for select to anon, authenticated using (true);

drop policy if exists promo_admin_escribe on public.promociones;
create policy promo_admin_escribe on public.promociones
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin = true))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin = true));
