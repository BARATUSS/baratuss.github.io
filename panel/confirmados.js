/* ============================================================
   CONFIRMADOS — quién ya dijo que sí
   ------------------------------------------------------------
   Lee los despachos reales y marca, pedido por pedido:
     ✅ Confirmó      → la clienta apretó el botón
     🔁 Reagendó      → cambió día u hora
     ⏳ Sin confirmar → todavía no respondió (BLOQUEA la salida)
     ❌ No podrá      → avisó que no puede, falta resolver
   Regla del negocio: si no confirma, no se sale a entregar.
   ============================================================ */
(function () {
    'use strict';

    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
    const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

    const Confirmados = {
        filas: [],
        filtro: 'proximo',

        async cargar() {
            const cont = $('confRoot');
            if (!cont) return;
            cont.innerHTML = '<div class="card"><p class="muted">Cargando…</p></div>';
            let des = [], ord = [];
            try {
                const [d, o] = await Promise.all([
                    REAL.tabla('despachos?select=order_reference,customer_name,customer_phone,destino,fecha_programada,estado_logistico,notas,updated_at&order=fecha_programada.asc&limit=400').catch(() => []),
                    REAL.tabla('orders?select=reference,status,total&limit=400').catch(() => []),
                ]);
                des = d || []; ord = o || [];
            } catch (e) {
                cont.innerHTML = `<div class="card"><p>No se pudo leer: ${esc(e.message)}</p></div>`;
                return;
            }
            const porRef = {};
            ord.forEach(o => { porRef[o.reference] = o; });

            this.filas = des
                .filter(d => d.estado_logistico !== 'cancelado')
                .map(d => ({
                    ref: d.order_reference,
                    nombre: d.customer_name || (porRef[d.order_reference] || {}).customer_name || '',
                    tel: String(d.customer_phone || '').replace(/\D/g, ''),
                    destino: d.destino || '',
                    fecha: String(d.fecha_programada || '').slice(0, 10),
                    estado: this.clasificar(d),
                    notas: d.notas || '',
                    total: Number((porRef[d.order_reference] || {}).total || 0),
                }));
            this.pintar();
        },

        /* Qué dijo la clienta, leído de la bitácora del despacho */
        clasificar(d) {
            const n = String(d.notas || '');
            const e = String(d.estado_logistico || '');
            if (/✅ REAG-OK/.test(n)) return 'reagendo';
            if (/🚫 CANCELADO/.test(n)) return 'cancelo';
            if (/✅ CONF|📤 RESP-CONF/.test(n) || e === 'confirmado_cliente') return 'confirmo';
            if (/🔄 REPROG/.test(n) && !/📅 CAMBIO-PREG/.test(n)) return 'nopuede';
            if (/🔄 REPROG/.test(n)) return 'nopuede';
            if (/📤 CONF-2H|📤 RECORD/.test(n)) return 'avisado';
            return 'sin';
        },

        etiqueta(k) {
            return ({
                confirmo: { t: '✅ Confirmó', tono: '#16a34a', chip: 'chip--ok' },
                reagendo: { t: '🔁 Reagendó', tono: '#2563eb', chip: 'chip--info' },
                avisado: { t: '⏳ Avisado, sin respuesta', tono: '#f59e0b', chip: 'chip--warn' },
                sin: { t: '⏳ Sin confirmar', tono: '#f59e0b', chip: 'chip--warn' },
                nopuede: { t: '❌ No podrá', tono: '#dc2626', chip: 'chip--bad' },
                cancelo: { t: '🚫 Canceló', tono: '#6b7280', chip: 'chip--bad' },
            })[k] || { t: k, tono: '#6b7280', chip: '' };
        },

        proximaFecha() {
            const hoy = iso(new Date());
            const futuras = this.filas.map(f => f.fecha).filter(f => f && f >= hoy).sort();
            return futuras[0] || hoy;
        },

        lista() {
            const hoy = iso(new Date());
            if (this.filtro === 'hoy') return this.filas.filter(f => f.fecha === hoy);
            if (this.filtro === 'proximo') { const p = this.proximaFecha(); return this.filas.filter(f => f.fecha === p); }
            if (this.filtro === 'todos') return this.filas.slice().sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
            return this.filas.filter(f => f.estado === this.filtro);
        },

        pintar() {
            const cont = $('confRoot');
            if (!cont) return;
            const cuentas = { confirmo: 0, sin: 0, avisado: 0, nopuede: 0, reagendo: 0 };
            this.filas.forEach(f => { if (cuentas[f.estado] !== undefined) cuentas[f.estado]++; });
            const sinConfirmar = cuentas.sin + cuentas.avisado;

            const tarjeta = (k, valor, texto, color) => `
                <button class="op-card" data-conf-filtro="${k}" style="text-align:left;border-left:4px solid ${color}">
                    <div class="op-card__t">${texto}</div>
                    <div class="op-card__v" style="color:${color}">${valor}</div>
                </button>`;
            const activo = f => this.filtro === f ? 'outline:2px solid var(--accent,#ff9686);' : '';

            const prox = this.proximaFecha();
            const d = new Date(prox + 'T12:00');
            const fechaLarga = isNaN(d) ? prox : DIAS[d.getDay()] + ' ' + d.getDate() + ' ' + MESES[d.getMonth()];

            const filas = this.lista().map(f => {
                const et = this.etiqueta(f.estado);
                const dd = new Date(f.fecha + 'T12:00');
                const cuando = isNaN(dd) ? f.fecha : DIAS[dd.getDay()] + ' ' + dd.getDate() + '/' + (dd.getMonth() + 1);
                return `<tr>
                    <td><b>${esc(f.nombre || 'Sin nombre')}</b><div class="muted" style="font-size:11px">${esc(f.ref)}</div></td>
                    <td style="white-space:nowrap">${esc(f.tel || '—')}</td>
                    <td style="white-space:nowrap"><b>${cuando}</b><div class="muted" style="font-size:11px">${esc(f.destino)}</div></td>
                    <td><span class="chip ${et.chip}" style="color:${et.tono}">${et.t}</span></td>
                    <td style="text-align:right;white-space:nowrap">
                        ${f.tel ? `<a class="btn btn--ghost btn--sm" href="https://wa.me/503${esc(f.tel)}" target="_blank" rel="noopener">💬</a>` : ''}
                    </td>
                </tr>`;
            }).join('');

            cont.innerHTML = `
            <div class="page-head">
                <div>
                    <h1 style="margin:0">✅ Confirmados</h1>
                    <p class="muted" style="margin:4px 0 0">Si la clienta no confirma, no se sale a entregar. Próxima entrega: <b>${fechaLarga}</b></p>
                </div>
                <button class="btn btn--ghost btn--sm" id="confRefrescar">↻ Actualizar</button>
            </div>

            <div class="op-grid" style="margin-top:12px">
                ${tarjeta('proximo', this.filas.filter(f => f.fecha === prox).length, 'Para ' + fechaLarga, '#2563eb')}
                ${tarjeta('confirmo', cuentas.confirmo, 'Confirmaron', '#16a34a')}
                ${tarjeta('sin', sinConfirmar, 'Sin confirmar', '#f59e0b')}
                ${tarjeta('nopuede', cuentas.nopuede, 'No podrán', '#dc2626')}
            </div>

            <div class="card" style="margin-top:14px">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
                    <div style="font-weight:800">${this.filtro === 'todos' ? 'Todos los pedidos' : this.filtro === 'hoy' ? 'Hoy' : this.filtro === 'proximo' ? 'Próxima entrega · ' + fechaLarga : this.etiqueta(this.filtro).t}</div>
                    <button class="btn btn--ghost btn--sm" id="confTodos">Ver todos</button>
                </div>
                <table class="table" style="width:100%">
                    <thead><tr><th>Clienta</th><th>Teléfono</th><th>Entrega</th><th>Estado</th><th></th></tr></thead>
                    <tbody>${filas || '<tr><td colspan="5" class="muted">No hay pedidos en este filtro.</td></tr>'}</tbody>
                </table>
            </div>`;

            cont.querySelectorAll('[data-conf-filtro]').forEach(b => {
                b.onclick = () => { this.filtro = b.getAttribute('data-conf-filtro'); this.pintar(); };
            });
            const t = $('confTodos'); if (t) t.onclick = () => { this.filtro = 'todos'; this.pintar(); };
            const r = $('confRefrescar'); if (r) r.onclick = () => this.cargar();
        },
    };

    window.Confirmados = Confirmados;
})();
