/* ============================================================
   VENTAS — historial de pedidos vendidos
   ------------------------------------------------------------
   REGLA: esta vista NO crea nada. Solo lee `Store.orders`.

   Pedidos  = se gestiona el proceso (preparar, entregar, contingencia…)
   Ventas   = se consulta la historia y los totales
   Caja     = el dinero que entró (todavía no existe)
   Rendimiento (Catálogo) = qué producto se vende más

   «Vendido» por defecto = salió + entregado. El resto se puede ver
   cambiando el filtro de estado.
   ============================================================ */

const VENTAS_KEY = 'muestra_ventas_filtro_v1';

const Ventas = {

    _esc(s) { return typeof esc === 'function' ? esc(s) : String(s == null ? '' : s); },
    _money(n) { return typeof money === 'function' ? money(n) : '$' + (Number(n) || 0).toFixed(2); },
    _fecha(iso) { return typeof fmtDate === 'function' ? fmtDate(iso) : String(iso || '').slice(0, 10); },
    _dia(iso) { return String(iso || '').slice(0, 10); },

    f: null,

    porDefecto() {
        const hoy = new Date();
        const desde = new Date(hoy.getTime() - 30 * 86400e3);
        return {
            desde: this._dia(desde.toISOString()),
            hasta: this._dia(hoy.toISOString()),
            producto: '', cliente: '', canal: '', estado: '', pago: ''
        };
    },

    cargar() {
        try {
            const raw = localStorage.getItem(VENTAS_KEY);
            this.f = raw ? Object.assign(this.porDefecto(), JSON.parse(raw)) : this.porDefecto();
        } catch (e) { this.f = this.porDefecto(); }
    },

    guardar() {
        try { localStorage.setItem(VENTAS_KEY, JSON.stringify(this.f)); } catch (e) { }
    },

    /* ¿Este pedido pasó por contingencia? Devuelve el caso para mostrarlo */
    casoDe(orderId) {
        return (Store.contingencias || []).find(c => c.order_id === orderId && c.estado !== 'anulada') || null;
    },

    /* ---------------- datos ---------------- */
    lista() {
        const f = this.f || this.porDefecto();
        const vendidos = ['salio', 'entregado'];

        const dePedidos = (Store.orders || []);
        const refs = new Set(dePedidos.map(o => o.reference));

        /* Ventas ya registradas en la tabla `ventas` cuyo pedido ya no existe
           (porque se borró). Antes desaparecían de esta pantalla y parecía que
           nunca se había vendido nada: la venta queda, el pedido no. */
        const archivadas = (Store.ventasTabla || [])
            .filter(v => v && v.reference && !refs.has(v.reference))
            .map(v => ({
                id: 'vta-' + v.reference,
                reference: v.reference,
                customer_name: v.cliente || '',
                customer_phone: v.telefono || '',
                state: 'entregado',
                payment_status: 'pagado',
                payment_method: v.pago || 'efectivo',
                delivery_type: '',
                created_at: v.fecha || v.fecha_entrega || '',
                total: Number(v.total) || 0,
                items: Array.isArray(v.items) ? v.items : [],
                archivada: true,
                slot: v.punto || ''
            }));

        let l = dePedidos.concat(archivadas).filter(o => {
            if (!f.estado) return vendidos.indexOf(o.state) !== -1;
            if (f.estado === 'cancelado') return o.state === 'cancelado';
            return o.state === f.estado;
        });

        /* Fecha de compra (no de entrega) */
        if (f.desde) l = l.filter(o => this._dia(o.created_at) >= f.desde);
        if (f.hasta) l = l.filter(o => this._dia(o.created_at) <= f.hasta);

        if (f.canal) l = l.filter(o => o.delivery_type === f.canal);
        if (f.pago) l = l.filter(o => o.payment_method === f.pago);

        if (f.producto) {
            l = l.filter(o => arr(o.items).some(i =>
                String(i && i.name || '').toLowerCase() === String(f.producto).toLowerCase()));
        }

        if (f.cliente) {
            const q = String(f.cliente).toLowerCase().trim();
            l = l.filter(o => String(o.reference + ' ' + o.customer_name + ' ' + o.customer_phone)
                .toLowerCase().includes(q));
        }

        return l.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    },

    totales(l) {
        const unidades = arr(l).reduce((a, o) => a + arr(o.items).reduce((x, i) => x + (i.qty || 0), 0), 0);
        const facturado = arr(l).reduce((a, o) => a + (Number(o.total) || 0), 0);
        const conCtg = l.filter(o => this.casoDe(o.id)).length;
        return {
            pedidos: l.length,
            unidades,
            facturado: Math.round(facturado * 100) / 100,
            ticket: l.length ? Math.round((facturado / l.length) * 100) / 100 : 0,
            conCtg
        };
    },

    /* ---------------- vista ---------------- */
    render() {
        const cont = document.getElementById('ventasRoot');
        if (!cont) return;
        if (!this.f) this.cargar();

        const l = this.lista();
        const t = this.totales(l);
        const f = this.f;

        /* Productos que sí se vendieron, para el filtro */
        const nombres = Array.from(new Set(
            (Store.orders || []).flatMap(o => (o.items || []).map(i => i.name)).filter(Boolean)
        )).sort((a, b) => a.localeCompare(b));

        const opciones = (lista, valor) => lista.map(x =>
            `<option value="${this._esc(x.v)}" ${String(valor) === String(x.v) ? 'selected' : ''}>${this._esc(x.t)}</option>`).join('');

        cont.innerHTML = `
            <div class="page-head">
                <div>
                    <h1>Ventas</h1>
                    <p>Historial de pedidos vendidos. Sale solo de Pedidos: acá no se crea ni se duplica nada.</p>
                </div>
                <button class="btn btn--ghost btn--sm" id="venCsv">⬇ Exportar CSV</button>
            </div>

            <div class="kpi-row">
                <div class="kpi kpi--good">
                    <div class="kpi__label">Facturado</div>
                    <div class="kpi__value">${this._money(t.facturado)}</div>
                    <div class="kpi__sub">${t.pedidos} pedidos en el rango</div>
                </div>
                <div class="kpi">
                    <div class="kpi__label">Pedidos vendidos</div>
                    <div class="kpi__value">${t.pedidos}</div>
                    <div class="kpi__sub">salió + entregado</div>
                </div>
                <div class="kpi">
                    <div class="kpi__label">Unidades</div>
                    <div class="kpi__value">${t.unidades}</div>
                    <div class="kpi__sub">artículos despachados</div>
                </div>
                <div class="kpi">
                    <div class="kpi__label">Ticket promedio</div>
                    <div class="kpi__value">${this._money(t.ticket)}</div>
                    <div class="kpi__sub">por pedido</div>
                </div>
                <div class="kpi ${t.conCtg ? 'kpi--warn' : ''}">
                    <div class="kpi__label">Con contingencia</div>
                    <div class="kpi__value">${t.conCtg}</div>
                    <div class="kpi__sub">de ${t.pedidos} pedidos</div>
                </div>
            </div>

            <div class="card">
                <div class="card__head">
                    <h3>Filtros</h3>
                    <button class="btn btn--ghost btn--xs" id="venLimpiar">Limpiar</button>
                </div>
                <div class="ven-filtros">
                    <div class="ven-f"><label>Desde</label><input type="date" id="venDesde" value="${f.desde}"></div>
                    <div class="ven-f"><label>Hasta</label><input type="date" id="venHasta" value="${f.hasta}"></div>
                    <div class="ven-f"><label>Producto</label>
                        <select id="venProducto">
                            <option value="">Todos los productos</option>
                            ${nombres.map(n => `<option value="${this._esc(n)}" ${f.producto === n ? 'selected' : ''}>${this._esc(n)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="ven-f"><label>Cliente</label>
                        <input type="text" id="venCliente" placeholder="Nombre, teléfono o referencia" value="${this._esc(f.cliente)}">
                    </div>
                    <div class="ven-f"><label>Canal de entrega</label>
                        <select id="venCanal">
                            <option value="">Todos</option>
                            ${opciones([{ v: 'domicilio', t: '🏠 Domicilio' }, { v: 'punto', t: '🏪 Punto de entrega' }, { v: 'agencia', t: '🚚 Agencia' }], f.canal)}
                        </select>
                    </div>
                    <div class="ven-f"><label>Estado</label>
                        <select id="venEstado">
                            <option value="">Vendidos (salió + entregado)</option>
                            ${opciones([
            { v: 'salio', t: '🚚 Salió (pendiente de entrega)' },
            { v: 'entregado', t: '📦 Entregado' },
            { v: 'listo', t: '✅ Listo, sin salir' },
            { v: 'preparacion', t: '🔨 En preparación' },
            { v: 'cancelado', t: '✕ Cancelados' }
        ], f.estado)}
                        </select>
                    </div>
                    <div class="ven-f"><label>Pago</label>
                        <select id="venPago">
                            <option value="">Todos</option>
                            ${opciones([{ v: 'efectivo', t: '💵 Efectivo' }, { v: 'wompi', t: '💳 Tarjeta' }, { v: 'transferencia', t: '🏦 Transferencia' }], f.pago)}
                        </select>
                    </div>
                </div>
            </div>

            <div class="card">
                <div class="card__head">
                    <h3>Pedidos vendidos</h3>
                    <span class="muted">${l.length} de ${(Store.orders || []).length} pedidos</span>
                </div>
                <div class="tbl-wrap">
                    <table class="tbl tbl--ven" id="venTable">
                        <thead>
                            <tr>
                                <th>Referencia</th>
                                <th>Fecha</th>
                                <th>Cliente</th>
                                <th>Producto</th>
                                <th>Canal</th>
                                <th>Pago</th>
                                <th class="num">Total</th>
                                <th>Estado</th>
                            </tr>
                        </thead>
                        <tbody>${this.filas(l)}</tbody>
                    </table>
                </div>
            </div>`;

        this.eventos();
    },

    filas(l) {
        if (!l.length) {
            return '<tr><td colspan="8" style="text-align:center;padding:30px;color:var(--gray-400);">No hay ventas con esos filtros.</td></tr>';
        }

        const CANAL = { domicilio: '🏠 Domicilio', punto: '🏪 Punto', agencia: '🚚 Agencia' };
        const PAGO = { efectivo: '💵 Efectivo', wompi: '💳 Tarjeta', transferencia: '🏦 Transf.' };
        const EST = {
            salio: ['🚚', 'Salió', 'ord-state--warn'],
            entregado: ['📦', 'Entregado', 'ord-state--ok'],
            listo: ['✅', 'Listo', 'ord-state--info'],
            preparacion: ['🔨', 'En preparación', 'ord-state--info'],
            cancelado: ['✕', 'Cancelado', 'ord-state--bad']
        };

        return l.map(o => {
            const ctg = this.casoDe(o.id);
            const nProd = (o.items || []).length;
            const primero = o.items[0] || {};
            const estado = EST[o.state] || ['•', o.state, ''];
            const desc = Number(o.descuento_contingencia || 0);

            /* El símbolo de contingencia va junto a la referencia */
            let marca = '';
            if (ctg) {
                const sev = ctg.severidad === 'total' ? 'grave' : ctg.severidad;
                const que = ctg.resolucion
                    ? (ctg.resolucion.descuento_pct ? ctg.resolucion.descuento_pct + '%'
                        : ctg.resolucion.tipo === 'reposicion' ? 'repuesta'
                            : ctg.resolucion.tipo === 'rechazo' ? 'rechazada' : 'resuelta')
                    : 'abierta';
                marca = `<span class="ven-ctg ven-ctg--${sev}" title="Contingencia ${sev} · ${que}">⚠</span>`;
            }

            return `<tr data-ven-ord="${o.id}">
                <td class="ven-ref">${this._esc(o.reference)} ${marca}</td>
                <td>${this._fecha(o.created_at)}</td>
                <td>${this._esc(o.customer_name)}</td>
                <td>${this._esc(primero.name || '')}${nProd > 1 ? ` <span class="ven-mas">+${nProd - 1}</span>` : ''}</td>
                <td>${CANAL[o.delivery_type] || '—'}</td>
                <td>${PAGO[o.payment_method] || '—'}</td>
                <td class="num">${this._money(o.total)}
                    ${desc ? `<div class="ven-desc">−${this._money(desc)} ctg</div>` : ''}</td>
                <td><span class="ord-state ${estado[2]}">${estado[0]} ${estado[1]}</span></td>
            </tr>`;
        }).join('');
    },

    eventos() {
        const leer = (id) => { const e = document.getElementById(id); return e ? e.value : ''; };
        const refrescar = () => {
            this.f = {
                desde: leer('venDesde'), hasta: leer('venHasta'),
                producto: leer('venProducto'), cliente: leer('venCliente'),
                canal: leer('venCanal'), estado: leer('venEstado'), pago: leer('venPago')
            };
            this.guardar();
            this.render();
        };

        ['venDesde', 'venHasta', 'venProducto', 'venCanal', 'venEstado', 'venPago'].forEach(id => {
            const e = document.getElementById(id);
            if (e) e.addEventListener('change', refrescar);
        });

        const cli = document.getElementById('venCliente');
        if (cli) {
            let tmr = null;
            cli.addEventListener('input', () => {
                clearTimeout(tmr);
                tmr = setTimeout(refrescar, 350);
            });
        }

        const limpiar = document.getElementById('venLimpiar');
        if (limpiar) {
            limpiar.addEventListener('click', () => {
                this.f = this.porDefecto();
                this.f.estado = '';
                this.guardar();
                this.render();
            });
        }

        const csv = document.getElementById('venCsv');
        if (csv) csv.addEventListener('click', () => this.exportar());

        /* Abrir el pedido desde la fila */
        const tabla = document.getElementById('venTable');
        if (tabla) {
            tabla.addEventListener('click', (e) => {
                const tr = e.target.closest('[data-ven-ord]');
                if (!tr) return;
                if (typeof renderOrderDetail === 'function') renderOrderDetail(tr.dataset.venOrd);
            });
        }
    },

    exportar() {
        const l = this.lista();
        const cab = ['Referencia', 'Fecha', 'Cliente', 'Telefono', 'Producto', 'Cantidad', 'Canal', 'Pago', 'Total', 'Estado', 'Contingencia'];
        const filas = l.map(o => {
            const ctg = this.casoDe(o.id);
            const items = (o.items || []).map(i => i.name + ' x' + i.qty).join(' | ');
            const cant = (o.items || []).reduce((a, i) => a + (i.qty || 0), 0);
            return [o.reference, this._dia(o.created_at), o.customer_name, o.customer_phone,
                items, cant, o.delivery_type, o.payment_method,
                (Number(o.total) || 0).toFixed(2), o.state, ctg ? ctg.severidad : ''];
        });

        const esc = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
        const texto = [cab, ...filas].map(f => f.map(esc).join(';')).join('\r\n');
        const blob = new Blob(['\ufeff' + texto], { type: 'text/csv;charset=utf-8;' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'ventas-' + (this.f.desde || 'todo') + '_' + (this.f.hasta || 'hoy') + '.csv';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 3000);
        if (typeof toast === 'function') toast('⬇ CSV con ' + l.length + ' ventas');
    }
};

window.Ventas = Ventas;
