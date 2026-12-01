/* ============================================================
   OPERACIÓN — el resumen de "qué hay que hacer hoy"
   No es un tablero de plata: la plata vive en Análisis.
   Acá se ve lo que está esperando una acción.
   ============================================================ */

const Operacion = {
    _iso(d) {
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    },
    _money(n) {
        return '$' + (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    },
    _esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },
    _fechaLarga(iso) {
        if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(String(iso))) return 'sin fecha';
        const d = new Date(String(iso).slice(0, 10) + 'T12:00:00');
        if (isNaN(d.getTime())) return 'sin fecha';
        const dias = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
        const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
        return dias[d.getDay()] + ' ' + d.getDate() + ' de ' + meses[d.getMonth()];
    },

    proximoTurno() {
        const hoy = this._iso(new Date());
        const futuros = (Store.stops || [])
            .filter(s => s.date >= hoy)
            .sort((a, b) => (a.date + a.from).localeCompare(b.date + b.from));
        const s = futuros[0];
        if (!s) return null;
        const libres = arr(s.blocks).reduce((a, b) => a + Math.max(0, b.cap - b.used), 0);
        const total = arr(s.blocks).reduce((a, b) => a + b.cap, 0);
        const usado = total - libres;
        return { stop: s, libres, total, usado };
    },

    /* La agencia sale los jueves: si hoy es jueves, hoy; si no, el próximo. */
    proximaAgencia() {
        const hoy = new Date();
        hoy.setHours(0, 0, 0, 0);
        const d = new Date(hoy);
        const delta = (4 - d.getDay() + 7) % 7;
        d.setDate(d.getDate() + delta);
        return this._iso(d);
    },

    render() {
        const cont = document.getElementById('opRoot');
        if (!cont || typeof Store === 'undefined') return;

        const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
        /* La lista "Pedidos de hoy" sigue usando el motor de Análisis */
        const rHoy = Analisis.calcular(hoy, hoy);

        const c = Store.orderCounts();
        const porPreparar = (c.nuevo || 0) + (c.preparacion || 0);
        const listos = c.listo || 0;
        const montoPreparar = (Store.orders || [])
            .filter(o => o.state === 'nuevo' || o.state === 'preparacion' || o.state === 'listo')
            .reduce((a, o) => a + (Number(o.total) || 0), 0);

        const ctg = (Store.contingencias || []).filter(x => x.estado === 'esperando_cliente');
        const ctgViejas = ctg.filter(x => (Date.now() - new Date(x.reportado_en || Date.now())) > 86400000);

        const can = Store.cancelaciones ? Store.cancelaciones() : { pendientes: [], montoPendiente: 0, resueltos: [] };

        const prox = this.proximoTurno();
        const salida = this.proximaAgencia();

        const f = document.getElementById('opFecha');
        if (f) f.textContent = this._fechaLarga(this._iso(hoy));

        cont.innerHTML = `
        <div class="op-grid">
            <button class="op-card" data-op-goto="preparar">
                <div class="op-card__t">Pedidos pendientes</div>
                <div class="op-card__v">${porPreparar + listos}</div>
                <div class="op-card__p">${porPreparar} por preparar · ${listos} listo${listos === 1 ? '' : 's'} sin salir<br>${this._money(montoPreparar)} en juego</div>
            </button>

            <button class="op-card ${ctg.length ? 'op-card--alerta' : ''}" data-op-goto="contingencias">
                <div class="op-card__t">Contingencias abiertas</div>
                <div class="op-card__v">${ctg.length}</div>
                <div class="op-card__p">${ctg.length === 0 ? 'nada abierto' : (ctgViejas.length ? `<b class="op-down">${ctgViejas.length} con más de 24 h</b>` : 'todas dentro de las 24 h')}</div>
            </button>

            <button class="op-card ${can.pendientes.length ? 'op-card--alerta' : ''}" data-op-goto="cancelaciones">
                <div class="op-card__t">Cancelaciones sin devolver</div>
                <div class="op-card__v">${can.pendientes.length}</div>
                <div class="op-card__p">${this._money(can.montoPendiente)} por restituir</div>
            </button>

            <button class="op-card op-card--turno" data-op-goto="calendario">
                <div class="op-card__t">Próximo turno de reparto</div>
                ${prox ? `
                    <div class="op-card__v op-card__v--sm">${this._fechaLarga(prox.stop.date)}</div>
                    <div class="op-card__p">
                        ${prox.stop.from && prox.stop.to ? prox.stop.from + '–' + prox.stop.to : (prox.stop.slot || 'horario por definir')}
                        ${prox.stop.place ? ' · 📍 ' + this._esc(prox.stop.place) : ' · <b>sin lugar</b>'}
                        ${prox.total > 0 ? ' · <b>' + prox.libres + ' cupo' + (prox.libres === 1 ? '' : 's') + '</b> libre' + (prox.libres === 1 ? '' : 's') + ' de ' + prox.total : ''}
                    </div>` : '<div class="op-card__p">No hay turnos programados.</div>'}
            </button>

            <button class="op-card" data-op-goto="calendario">
                <div class="op-card__t">Salida a agencia</div>
                ${salida ? `
                    <div class="op-card__v op-card__v--sm">${this._fechaLarga(salida)}</div>
                    <div class="op-card__p">Los jueves sale C807 · llega en 24 a 48 h</div>` : `<div class="op-card__p">Sin salida próxima.</div>`}
            </button>
        </div>

        ${this._listaHoy(rHoy)}
        `;
    },

    _listaHoy(rHoy) {
        const hoy = this._iso(new Date());
        const deHoy = (Store.orders || [])
            .filter(o => String(o.created_at).slice(0, 10) === hoy && o.state !== 'cancelado')
            .slice(0, 6);
        const activos = (Store.orders || [])
            .filter(o => ['nuevo', 'preparacion', 'listo'].indexOf(o.state) !== -1)
            .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
            .slice(0, 6);

        const MET = {
            nuevo: '🆕 Nuevo', preparacion: '🔨 En preparación',
            listo: '📦 Listo', salio: '🚚 Salió', entregado: '✔ Entregado'
        };

        return `
        <div class="op-cols">
            <section class="op-panel">
                <h3>Pedidos de hoy <span class="op-hint">${deHoy.length}${rHoy && rHoy.ingresos ? ' · ' + this._money(rHoy.ingresos) : ''}</span></h3>
                ${deHoy.length ? deHoy.map(o => `
                    <div class="op-row" data-ord="${o.id}">
                        <span class="op-row__ref">${this._esc(o.reference)}</span>
                        <span class="op-row__who">${this._esc(o.customer_name)}</span>
                        <span class="op-row__state">${MET[o.state] || o.state}</span>
                    </div>`).join('') : '<p class="op-vacio">Todavía no hay pedidos hoy.</p>'}
            </section>

            <section class="op-panel">
                <h3>Esperando salir <span class="op-hint">los más viejos primero</span></h3>
                ${activos.length ? activos.map(o => `
                    <div class="op-row" data-ord="${o.id}">
                        <span class="op-row__ref">${this._esc(o.reference)}</span>
                        <span class="op-row__who">${this._esc(o.customer_name)}</span>
                        <span class="op-row__state">${MET[o.state] || o.state}</span>
                    </div>`).join('') : '<p class="op-vacio">Nada pendiente.</p>'}
            </section>
        </div>`;
    },

    init() {
        const cont = document.getElementById('view-resumen');
        if (!cont) return;
        cont.addEventListener('click', e => {
            const g = e.target.closest('[data-op-goto]');
            if (g) {
                const destino = g.dataset.opGoto;
                if (destino === 'preparar') {
                    if (typeof setView === 'function') setView('pedidos');
                    const sel = document.getElementById('ordState');
                    if (sel) { sel.value = ''; }
                    if (typeof ORD_FILTER !== 'undefined') { ORD_FILTER.cat = ''; }
                    if (typeof renderOrdersTable === 'function') renderOrdersTable();
                } else if (typeof setView === 'function') {
                    setView(destino);
                }
                return;
            }
            const row = e.target.closest('[data-ord]');
            if (row && typeof openOrderDetail === 'function') openOrderDetail(row.dataset.ord);
        });
    }
};

window.Operacion = Operacion;
