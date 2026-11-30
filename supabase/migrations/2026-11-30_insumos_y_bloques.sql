-- ============================================================
--  insumos + bloques de media hora
--  30 nov 2026 · proDUCKtive / Baratuss
-- ------------------------------------------------------------
--  MIGRACIÓN ADITIVA. No borra, no altera ni un dato existente:
--    · crea 3 tablas nuevas (insumos, insumos_movimientos, turnos_bloques)
--    · agrega 1 columna opcional a entregas_dias
--    · inventory, orders, profiles y las demás quedan intactas
--
--  Cómo correrla: Supabase → SQL Editor → pegar todo → Run.
--  Se puede correr dos veces sin error (todo es IF NOT EXISTS).
-- ============================================================

-- ------------------------------------------------------------
-- 1. INSUMOS (cintas, bolsas, etiquetas, etc.)
-- ------------------------------------------------------------
create table if not exists public.insumos (
    id              bigserial primary key,
    sku             text unique,
    nombre          text not null,
    unidad          text not null default 'unidad',
    stock           numeric(12,2) not null default 0,
    minimo          numeric(12,2) not null default 0,
    costo_unitario  numeric(12,2) not null default 0,
    categoria       text,
    proveedor       text,
    notas           text,
    activo          boolean not null default true,
    creado_en       timestamptz not null default now(),
    actualizado_en  timestamptz not null default now()
);

create table if not exists public.insumos_movimientos (
    id               bigserial primary key,
    insumo_id        bigint not null references public.insumos(id) on delete cascade,
    tipo             text not null check (tipo in ('entrada', 'salida', 'ajuste')),
    cantidad         numeric(12,2) not null,
    costo_unitario   numeric(12,2),
    motivo           text,
    order_reference  text,
    creado_en        timestamptz not null default now(),
    creado_por       text
);

create index if not exists idx_insumos_activo      on public.insumos (activo);
create index if not exists idx_insumos_movs_insumo on public.insumos_movimientos (insumo_id, creado_en desc);

-- ------------------------------------------------------------
-- 2. TURNOS POR BLOQUE DE MEDIA HORA (tope 3 por bloque)
-- ------------------------------------------------------------
create table if not exists public.turnos_bloques (
    id          bigserial primary key,
    fecha       date not null,
    lugar       text not null,
    desde       time not null,
    hasta       time not null,
    cupo        int  not null default 3,
    ocupados    int  not null default 0,
    activo      boolean not null default true,
    notas       text,
    creado_en   timestamptz not null default now(),
    unique (fecha, lugar, desde)
);

create index if not exists idx_turnos_bloques_fecha on public.turnos_bloques (fecha, lugar);

-- columna opcional por si la agenda del día quiere guardar sus bloques
alter table public.entregas_dias
    add column if not exists bloques jsonb default '[]'::jsonb;

-- ------------------------------------------------------------
-- 3. updated_at automático en insumos
-- ------------------------------------------------------------
create or replace function public.toca_insumos() returns trigger
language plpgsql as $$
begin
    new.actualizado_en = now();
    return new;
end $$;

drop trigger if exists trg_insumos_touch on public.insumos;
create trigger trg_insumos_touch
    before update on public.insumos
    for each row execute function public.toca_insumos();

-- ------------------------------------------------------------
-- 4. PERMISOS (RLS)
--    · insumos y sus movimientos: solo administradores
--    · turnos_bloques: lectura pública (la tienda muestra cupos)
--    · service_role y el panel con llave de servicio pasan de largo
-- ------------------------------------------------------------
alter table public.insumos             enable row level security;
alter table public.insumos_movimientos enable row level security;
alter table public.turnos_bloques      enable row level security;

do $$
begin
    -- insumos: administradores
    if not exists (select 1 from pg_policies where tablename = 'insumos' and policyname = 'insumos_admin_todo') then
        create policy "insumos_admin_todo" on public.insumos
            for all to authenticated
            using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin))
            with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin));
    end if;

    if not exists (select 1 from pg_policies where tablename = 'insumos_movimientos' and policyname = 'insumos_movs_admin_todo') then
        create policy "insumos_movs_admin_todo" on public.insumos_movimientos
            for all to authenticated
            using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin))
            with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin));
    end if;

    -- turnos: lectura pública de los bloques activos
    if not exists (select 1 from pg_policies where tablename = 'turnos_bloques' and policyname = 'turnos_lectura_publica') then
        create policy "turnos_lectura_publica" on public.turnos_bloques
            for select to anon, authenticated
            using (activo = true);
    end if;

    if not exists (select 1 from pg_policies where tablename = 'turnos_bloques' and policyname = 'turnos_admin_todo') then
        create policy "turnos_admin_todo" on public.turnos_bloques
            for all to authenticated
            using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin))
            with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin));
    end if;
end $$;

-- ------------------------------------------------------------
-- 5. Insumos de arranque (los 6 de la muestra)
--    Si ya existe el sku, no hace nada.
-- ------------------------------------------------------------
insert into public.insumos (sku, nombre, unidad, stock, minimo, costo_unitario, categoria)
values
    ('INS-BOL-25', 'Bolsa kraft 25×35',      'unidad', 480, 100, 0.11, 'empaque'),
    ('INS-CTK',    'Cinta adhesiva 48 mm',   'rollo',   84,  20, 0.95, 'empaque'),
    ('INS-ETQ',    'Etiqueta térmica 100×100','unidad', 900, 200, 0.06, 'etiqueta'),
    ('INS-PAP',    'Papel seda',             'hoja',   600, 150, 0.03, 'empaque'),
    ('INS-STK-MAR','Sticker de marca',       'unidad',  60,  80, 0.08, 'marca'),
    ('INS-CRD',    'Tarjeta de agradecimiento','unidad', 300,  60, 0.05, 'marca')
on conflict (sku) do nothing;

-- ------------------------------------------------------------
-- 6. Verificación
-- ------------------------------------------------------------
select 'insumos' as tabla, count(*) as filas from public.insumos
union all select 'insumos_movimientos', count(*) from public.insumos_movimientos
union all select 'turnos_bloques', count(*) from public.turnos_bloques;
