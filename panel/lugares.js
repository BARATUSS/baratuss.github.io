/* ============================================================
   LUGARES DE ENTREGA — se administran desde el Calendario
   ------------------------------------------------------------
   Metrocentro, Plaza Merliot y Casa Matriz (la casa de Cindy).
   Casa Matriz no se conoce: por eso cada lugar guarda su
   dirección y su link de Google Maps.

   · Lee y escribe en Supabase (`lugares_entrega`).
   · En modo muestra (sin datos reales) usa localStorage.
   · Para Maps no hace falta ninguna llave: se guarda el link
     o la dirección y se abre con google.com/maps/search.
   ============================================================ */
(function () {
    'use strict';

    const gid = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const KEY = 'muestra_lugares_v1';

    const DIAS = { miercoles: 'Miércoles', sabado: 'Sábado', coordinar: 'A coordinar' };

    const SEED = [
        { nombre: 'Metrocentro', dia: 'miercoles', hora_desde: '09:00', hora_hasta: '12:00', direccion: 'Metrocentro, San Salvador', maps_url: 'https://www.google.com/maps/search/?api=1&query=Metrocentro+San+Salvador', orden: 1 },
        { nombre: 'Plaza Merliot', dia: 'miercoles', hora_desde: '14:00', hora_hasta: '16:00', direccion: 'Plaza Merliot, Santa Tecla', maps_url: 'https://www.google.com/maps/search/?api=1&query=Plaza+Merliot+Santa+Tecla', orden: 2 },
        { nombre: 'Casa Matriz', dia: 'miercoles', hora_desde: '19:00', hora_hasta: '21:00', direccion: '', maps_url: '', orden: 3 },
        { nombre: 'Metrocentro', dia: 'sabado', hora_desde: '09:00', hora_hasta: '11:00', direccion: 'Metrocentro, San Salvador', maps_url: 'https://www.google.com/maps/search/?api=1&query=Metrocentro+San+Salvador', orden: 4 },
        { nombre: 'Plaza Merliot', dia: 'sabado', hora_desde: '12:30', hora_hasta: '14:00', direccion: 'Plaza Merliot, Santa Tecla', maps_url: 'https://www.google.com/maps/search/?api=1&query=Plaza+Merliot+Santa+Tecla', orden: 5 },
    ];

    const Lugares = {
        datos: [],
        editando: null,        // id del lugar que se está editando (null = nuevo)
        cargado: false,
        error: '',

        hhmm(t) { return t ? String(t).slice(0, 5) : ''; },

        hora12(t) {
            const h = this.hhmm(t);
            if (!h) return '';
            const [H, M] = h.split(':').map(Number);
            const h12 = ((H + 11) % 12) + 1;
            return h12 + ':' + String(M).padStart(2, '0') + ' ' + (H < 12 ? 'AM' : 'PM');
        },

        ventana(l) {
            if (!l.hora_desde && !l.hora_hasta) return 'horario a coordinar';
            return this.hora12(l.hora_desde) + ' – ' + this.hora12(l.hora_hasta);
        },

        // Link para abrir el punto en Google Maps (no necesita llave)
        mapsDe(l) {
            if (l.maps_url) return l.maps_url;
            if (l.lat && l.lng) return 'https://www.google.com/maps/search/?api=1&query=' + l.lat + ',' + l.lng;
            if (l.direccion) return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(l.direccion);
            return '';
        },

        /* Saca lat/lng de un link de Google Maps si los trae */
        coordsDe(url) {
            const s = String(url || '');
            let m = /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(s);
            if (m) return { lat: Number(m[1]), lng: Number(m[2]) };
            m = /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/.exec(s);
            if (m) return { lat: Number(m[1]), lng: Number(m[2]) };
            m = /[?&]q=(-?\d+\.\d+),(-?\d+\.\d+)/.exec(s);
            if (m) return { lat: Number(m[1]), lng: Number(m[2]) };
            return {};
        },

        esReal() {
            try {
                if (typeof REAL === 'undefined' || !REAL || typeof REAL.tabla !== 'function') return false;
                if (typeof Store === 'undefined' || !Store) return false;
                if (typeof Store.esReal === 'function') return Store.esReal();
                return Store.modo === 'real';
            } catch (e) { return false; }
        },

        leerLocal() {
            let raw = null;
            try { raw = JSON.parse(localStorage.getItem(KEY)); } catch (e) { raw = null; }
            if (!Array.isArray(raw) || !raw.length) {
                raw = SEED.map((s, i) => Object.assign({ id: i + 1, activo: true }, s));
                this.datos = raw;
                this.guardarLocal();
            }
            return raw;
        },

        async cargar() {
            let filas = null;
            this.enNube = false;
            if (this.esReal()) {
                try {
                    filas = await REAL.tabla('lugares_entrega?select=*&order=orden.asc,id.asc');
                    this.error = '';
                } catch (e) {
                    this.error = String(e.message || e);
                    filas = null;
                }
            }
            if (Array.isArray(filas) && filas.length) {
                this.datos = filas.map(f => Object.assign({}, f, {
                    hora_desde: this.hhmm(f.hora_desde),
                    hora_hasta: this.hhmm(f.hora_hasta),
                }));
                this.enNube = true;
                this.guardarLocal();          // copia local de respaldo
            } else {
                // Sin tabla (o modo muestra): se trabaja con lo guardado en este dispositivo.
                this.datos = this.leerLocal();
            }
            this.cargado = true;
            this.render();
            return this.datos;
        },

        /* Aplica un cambio en la lista local (siempre funciona) */
        aplicarLocal(datos) {
            if (this.editando) {
                const i = this.datos.findIndex(x => String(x.id) === String(this.editando));
                if (i >= 0) this.datos[i] = Object.assign({}, this.datos[i], datos);
            } else {
                const id = Math.max(0, ...this.datos.map(x => Number(x.id) || 0)) + 1;
                datos.id = id;
                datos.orden = this.datos.length + 1;
                datos.activo = datos.activo !== false;
                this.datos.push(datos);
            }
            this.guardarLocal();
        },

        guardarLocal() {
            try { localStorage.setItem(KEY, JSON.stringify(this.datos)); } catch (e) { }
        },

        render() {
            const cont = gid('lugLista');
            if (!cont) return;

            let cabecera = '';
            if (this.error) {
                cabecera = `<div class="lug-aviso">
                    <b>Casa Matriz y los demás lugares se guardan en este dispositivo.</b><br>
                    Para que la tienda y otros dispositivos los vean falta crear la tabla en Supabase.
                    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
                        <a class="btn btn--ghost btn--xs" href="https://supabase.com/dashboard/project/lizybztwnlrlvsrmgnug/sql/new" target="_blank" rel="noopener">Abrir SQL Editor</a>
                        <button class="btn btn--ghost btn--xs" type="button" onclick="Lugares.copiarSQL()">Copiar el SQL</button>
                    </div>
                    <small style="display:block;margin-top:6px;opacity:.75;">(${esc(this.error)})</small>
                </div>`;
            }

            if (!this.datos.length) {
                cont.innerHTML = cabecera + `<div class="lug-aviso">Todavía no hay lugares. Agregá el primero con el botón de arriba.</div>`;
                return;
            }

            const filas = this.datos.map(l => {
                const maps = this.mapsDe(l);
                const sinCasa = l.nombre === 'Casa Matriz' && !l.direccion;
                return `<div class="lug-fila${l.activo === false ? ' lug-fila--off' : ''}">
                    <div class="lug-fila__dia">
                        <b>${esc(DIAS[l.dia] || '—')}</b>
                        <small>${esc(this.ventana(l))}</small>
                    </div>
                    <div class="lug-fila__lugar">
                        <b>${esc(l.nombre)}</b>
                        <small>${l.direccion ? esc(l.direccion) : (sinCasa ? '⚠️ Falta la dirección de tu casa' : 'Sin dirección')}</small>
                    </div>
                    <div class="lug-fila__acc">
                        ${maps ? `<a class="btn btn--ghost btn--xs" href="${esc(maps)}" target="_blank" rel="noopener">🗺️ Maps</a>` : ''}
                        <button class="btn btn--ghost btn--xs" onclick="Lugares.editar(${l.id})">Editar</button>
                        <button class="btn btn--ghost btn--xs" onclick="Lugares.alternar(${l.id})">${l.activo === false ? 'Activar' : 'Pausar'}</button>
                    </div>
                </div>`;
            }).join('');

            const faltan = this.datos.filter(l => !l.direccion).length;
            cont.innerHTML = cabecera
                + (faltan ? `<div class="lug-aviso lug-aviso--suave">Faltan ${faltan} dirección(es) por poner. Casa Matriz es tu casa: agregala con el link de Google Maps.</div>` : '')
                + filas;
        },

        copiarSQL() {
            const sql = [
                'create table if not exists public.lugares_entrega (',
                '  id bigint generated by default as identity primary key,',
                '  nombre text not null, dia text, hora_desde time, hora_hasta time,',
                '  direccion text, maps_url text, lat double precision, lng double precision,',
                '  activo boolean not null default true, orden int not null default 0,',
                '  creado_en timestamptz not null default now()',
                ');',
                'alter table public.lugares_entrega enable row level security;',
                'create policy "lugares_lee_todos" on public.lugares_entrega for select to anon, authenticated using (true);',
                'create policy "lugares_admin_escribe" on public.lugares_entrega for all to authenticated',
                '  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin = true))',
                '  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin = true));'
            ].join('\n');
            try {
                navigator.clipboard.writeText(sql);
                _avisar('SQL copiado — pegalo en el SQL Editor de Supabase');
            } catch (e) {
                _avisar('No se pudo copiar; usá el archivo del repositorio', true);
            }
        },

        abrir(id) {
            this.editando = id || null;
            const l = id ? this.datos.find(x => String(x.id) === String(id)) : null;
            const f = gid('lugForm');
            if (!f) return;
            f.hidden = false;
            gid('lugNombre').value = l ? l.nombre : '';
            gid('lugDia').value = l ? (l.dia || 'coordinar') : 'miercoles';
            gid('lugDesde').value = l ? this.hhmm(l.hora_desde) : '19:00';
            gid('lugHasta').value = l ? this.hhmm(l.hora_hasta) : '21:00';
            gid('lugDireccion').value = l ? (l.direccion || '') : '';
            gid('lugMaps').value = l ? (l.maps_url || '') : '';
            gid('lugActivo').checked = l ? l.activo !== false : true;
            gid('lugEliminar').hidden = !l;
            gid('lugFormTitulo').textContent = l ? 'Editar lugar' : 'Nuevo lugar';
            gid('lugNombre').focus();
        },

        editar(id) { this.abrir(id); },

        cerrar() {
            const f = gid('lugForm');
            if (f) f.hidden = true;
            this.editando = null;
        },

        leerForm() {
            const nombre = (gid('lugNombre').value || '').trim();
            if (!nombre) { _avisar('Poné el nombre del lugar', true); return null; }
            const dia = gid('lugDia').value || 'coordinar';
            const desde = gid('lugDesde').value || null;
            const hasta = gid('lugHasta').value || null;
            if (dia !== 'coordinar' && (!desde || !hasta)) { _avisar('Poné la hora desde y hasta', true); return null; }
            const maps = (gid('lugMaps').value || '').trim();
            const coords = this.coordsDe(maps);
            return {
                nombre,
                dia,
                hora_desde: desde,
                hora_hasta: hasta,
                direccion: (gid('lugDireccion').value || '').trim() || null,
                maps_url: maps || null,
                lat: coords.lat || null,
                lng: coords.lng || null,
                activo: gid('lugActivo').checked,
            };
        },

        /* Guarda SIEMPRE en este dispositivo; si la tabla existe, también en Supabase */
        async guardar() {
            const datos = this.leerForm();
            if (!datos) return;
            const editando = this.editando;

            this.aplicarLocal(datos);
            this.cerrar();
            this.render();
            _avisar('Lugar guardado');

            if (!this.esReal()) return;
            try {
                if (editando) {
                    await REAL.escribir('PATCH', 'lugares_entrega?id=eq.' + editando, datos);
                } else {
                    const copia = Object.assign({}, datos);
                    delete copia.id;
                    copia.orden = this.datos.length;
                    await REAL.escribir('POST', 'lugares_entrega', copia);
                }
                this.error = '';
                await this.cargar();
                _avisar('Lugar guardado y publicado en la tienda');
            } catch (e) {
                this.error = String(e.message || e);
                this.render();
            }
        },

        async alternar(id) {
            const l = this.datos.find(x => String(x.id) === String(id));
            if (!l) return;
            const nuevo = l.activo === false;
            l.activo = nuevo;
            this.guardarLocal();
            this.render();
            if (!this.esReal()) return;
            try { await REAL.escribir('PATCH', 'lugares_entrega?id=eq.' + id, { activo: nuevo }); }
            catch (e) { this.error = String(e.message || e); this.render(); }
        },

        async eliminar() {
            if (!this.editando) return;
            if (!confirm('¿Borrar este lugar? No se puede deshacer.')) return;
            const id = this.editando;
            this.datos = this.datos.filter(x => String(x.id) !== String(id));
            this.guardarLocal();
            this.cerrar();
            this.render();
            _avisar('Lugar borrado');
            if (!this.esReal()) return;
            try { await REAL.escribir('DELETE', 'lugares_entrega?id=eq.' + id); }
            catch (e) { this.error = String(e.message || e); this.render(); }
        },

        /* Abre Google Maps con la dirección escrita (para sacar el link) */
        verEnMapa() {
            const dir = (gid('lugDireccion').value || '').trim();
            const maps = (gid('lugMaps').value || '').trim();
            const url = maps || (dir ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(dir) : '');
            if (!url) { _avisar('Escribí la dirección primero', true); return; }
            window.open(url, '_blank', 'noopener');
        },

        /* Pega el link de Maps y completa lat/lng + dirección si se puede */
        usarLinkMaps() {
            const url = (gid('lugMaps').value || '').trim();
            if (!url) { _avisar('Pegá el link de Google Maps', true); return; }
            const c = this.coordsDe(url);
            if (c.lat) {
                _avisar('Link leído: ' + c.lat.toFixed(5) + ', ' + c.lng.toFixed(5));
            } else {
                _avisar('El link no trae coordenadas, pero se guarda igual');
            }
        },
    };

    function _avisar(msg, error) {
        // ⚠️ Ojo: acá NO se puede llamar a `avisar` — este archivo está dentro de un
        // IIFE y la función se llamaba a sí misma (recursión infinita). Se usa el
        // toast global del panel (admin.js) y, si no existe, la consola.
        try {
            if (typeof window.toast === 'function') { window.toast(String(msg), !!error); return; }
        } catch (e) { }
        console.log(msg);
    }

    window.Lugares = Lugares;

    document.addEventListener('DOMContentLoaded', () => {
        const nuevo = gid('lugNuevo');
        if (nuevo) nuevo.addEventListener('click', () => Lugares.abrir(null));
        const guardar = gid('lugGuardar');
        if (guardar) guardar.addEventListener('click', e => { e.preventDefault(); Lugares.guardar(); });
        const cancelar = gid('lugCancelar');
        if (cancelar) cancelar.addEventListener('click', e => { e.preventDefault(); Lugares.cerrar(); });
        const borrar = gid('lugEliminar');
        if (borrar) borrar.addEventListener('click', e => { e.preventDefault(); Lugares.eliminar(); });
        const ver = gid('lugVerMapa');
        if (ver) ver.addEventListener('click', e => { e.preventDefault(); Lugares.verEnMapa(); });
        const leer = gid('lugLeerLink');
        if (leer) leer.addEventListener('click', e => { e.preventDefault(); Lugares.usarLinkMaps(); });
        Lugares.cargar();
    });
})();
