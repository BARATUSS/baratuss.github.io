/* ============================================================
   CATÁLOGO — resumen, alertas de stock y ventas
   ------------------------------------------------------------
   Regla: cada cosa vive en un solo lado.
     · Inventario  = qué tengo y cuánto vale (costo y venta juntos)
     · Alertas     = qué se me acaba — SOLO lotes
     · Ventas      = cuánto salió y si voy bien con la meta
   ============================================================ */

const Catalogo = {

    _esc(s) { return typeof esc === 'function' ? esc(s) : String(s == null ? '' : s); },
    _money(n) { return typeof money === 'function' ? money(n) : '$' + (Number(n) || 0).toFixed(2); },
    _num(n) { return typeof num === 'function' ? num(n) : String(n); },

    /* ------------------------------------------------------------
       1. RESUMEN — tres números, cada uno lleva a su vista
       ------------------------------------------------------------ */
    _treintaDias() {
        const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
        const desde = new Date(hoy); desde.setDate(desde.getDate() - 29);
        const r = Analisis.calcular(desde, hoy);
        return { ingresos: r.ingresos, unidades: r.unidades, pedidos: r.pedidos };
    },

    resumen() {
        const cont = document.getElementById('catRoot');
        if (!cont) return;

        const k = Store.kpis();
        const m30 = this._treintaDias();
        const alt = Store.alertasStock();
        const agotados = alt.filter(a => a.nivel === 'agotado').length;
        const bajos = alt.length - agotados;

        cont.innerHTML = `
        <div class="cat-grid">
            <button class="cat-card" data-cat-goto="inventario">
                <span class="cat-card__icon">🧦</span>
                <span class="cat-card__t">Productos</span>
                <b class="cat-card__v">${this._num(k.productos)}</b>
                <span class="cat-card__p">${this._num(k.variantes)} variantes · ${this._num(k.units)} unidades en stock</span>
            </button>

            <button class="cat-card ${alt.length ? 'cat-card--alerta' : 'cat-card--ok'}" data-cat-goto="alertas">
                <span class="cat-card__icon">${alt.length ? '⚠️' : '✅'}</span>
                <span class="cat-card__t">Alertas de stock</span>
                <b class="cat-card__v">${this._num(alt.length)}</b>
                <span class="cat-card__p">${alt.length
                ? `${agotados} agotado${agotados === 1 ? '' : 's'} · ${bajos} por acabarse`
                : 'nada por acabarse'}</span>
            </button>

            <button class="cat-card" data-cat-goto="ventas">
                <span class="cat-card__icon">💰</span>
                <span class="cat-card__t">Vendido en 30 días</span>
                <b class="cat-card__v">${this._money(m30.ingresos)}</b>
                <span class="cat-card__p">${this._num(m30.unidades)} unidades · ${this._num(m30.pedidos)} pedidos</span>
            </button>
        </div>

        <div class="cat-nota">
            <b>Capital invertido ${this._money(k.capital)}</b> · valor a precio de venta ${this._money(k.retail)}
            · margen potencial <b>${this._money(k.retail - k.capital)}</b> — el detalle está en Inventario.
        </div>`;
    },

    /* ------------------------------------------------------------
       2. ALERTAS DE STOCK — solo lotes
       ------------------------------------------------------------ */
    alertas() {
        const cont = document.getElementById('alertRoot');
        if (!cont) return;

        const alt = Store.alertasStock();
        const agotados = alt.filter(a => a.nivel === 'agotado');
        const bajos = alt.filter(a => a.nivel === 'bajo');
        const valorReponer = arr(alt).reduce((a, x) => a + Math.max(0, x.min - x.st + 1) * (x.p.cost_price || 0), 0);
        const unicos = (Store.data.products || []).filter(p => (p.tipo || 'unico') === 'unico').length;

        cont.innerHTML = `
        <div class="kpis" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr));">
            <div class="kpi kpi--red">
                <div class="kpi__label">Agotados</div>
                <div class="kpi__value">${agotados.length}</div>
                <div class="kpi__sub">sin ninguna unidad</div>
            </div>
            <div class="kpi kpi--warn">
                <div class="kpi__label">Por acabarse</div>
                <div class="kpi__value">${bajos.length}</div>
                <div class="kpi__sub">en o bajo el punto de reposición</div>
            </div>
            <div class="kpi">
                <div class="kpi__label">Reponer costaría</div>
                <div class="kpi__value">${this._money(valorReponer)}</div>
                <div class="kpi__sub">para volver al punto</div>
            </div>
            <div class="kpi kpi--green">
                <div class="kpi__label">Piezas únicas</div>
                <div class="kpi__value">${unicos}</div>
                <div class="kpi__sub">no entran en alertas</div>
            </div>
        </div>

        ${alt.length ? `
        <div class="panel">
            <div class="panel__title">Lo que se está acabando</div>
            <div class="tbl-wrap">
                <table class="tbl">
                    <thead><tr>
                        <th>Producto</th><th>Variante</th><th class="num">Stock</th><th class="num">Avisa en</th>
                        <th>Estado</th><th class="num">Costo reponer</th><th style="text-align:right;">Acciones</th>
                    </tr></thead>
                    <tbody>
                    ${alt.map(x => `<tr>
                        <td>
                            <div class="prod-cell__name">${this._esc(x.p.name)}</div>
                            <div class="prod-cell__meta mono">${this._esc(x.p.sku)}</div>
                        </td>
                        <td class="mono">${this._esc(Object.values(x.v.options || {}).join(' / ') || '—')}</td>
                        <td class="num"><b class="${x.st === 0 ? 'al-agot' : 'al-bajo'}">${x.st}</b></td>
                        <td class="num">≤ ${x.min}</td>
                        <td><span class="al-tag">${x.st === 0 ? 'Agotado' : 'Por acabarse'}</span></td>
                        <td class="num">${this._money(Math.max(0, x.min - x.st + 1) * (x.p.cost_price || 0))}</td>
                        <td style="text-align:right;white-space:nowrap;">
                            <button class="btn btn--primary btn--sm" data-al-reponer="${x.v.sku}">＋ Reponer</button>
                            <button class="btn btn--ghost btn--sm" data-al-pausar="${x.p.id}">⏸ Pausar</button>
                        </td>
                    </tr>`).join('')}
                    </tbody>
                </table>
            </div>
        </div>` : `
        <div class="panel">
            <div class="al-vacio">
                <div class="al-vacio__icon">✅</div>
                <div class="al-vacio__t">Nada por acabarse</div>
                <div class="al-vacio__p">
                    Las ${unicos} piezas únicas no entran en esta lista: cuando se venden, se vendieron.
                    Cuando cargues un producto <b>por lote</b>, va a aparecer acá al llegar a su punto de reposición.
                </div>
            </div>
        </div>`}

        <p class="cat-nota">
            Regla: <b>pieza única</b> no avisa — se vende y se termina. <b>Lote</b> avisa cuando queda
            en el punto de reposición que le pusiste al crearlo.
        </p>`;
    },

    /* ------------------------------------------------------------
       3. VENTAS — meta, 30 días, 14 días y el ranking
       ------------------------------------------------------------ */
    ventas() {
        const cont = document.getElementById('ventRoot');
        if (!cont) return;

        const k = Store.kpis();
        const meta = Store.metaVentas();
        const m30 = this._treintaDias();

        const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
        const inicioMes = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
        const rMes = Analisis.calcular(inicioMes, hoy);
        const vendidoMes = rMes.ingresos;

        const diaDelMes = hoy.getDate();
        const diasDelMes = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0).getDate();
        const ritmo = diaDelMes ? vendidoMes / diaDelMes : 0;
        const proyeccion = ritmo * diasDelMes;
        const pct = meta > 0 ? (vendidoMes / meta) * 100 : null;
        const alcanza = meta > 0 && proyeccion >= meta;

        cont.innerHTML = `
        <div class="ven-meta ${meta > 0 ? (alcanza ? 'ven-meta--ok' : 'ven-meta--alerta') : ''}">
            <div class="ven-meta__left">
                <div class="ven-meta__t">Meta del mes</div>
                <div class="ven-meta__row">
                    <span class="ven-meta__cur">$</span>
                    <input type="number" min="0" step="10" id="venMeta" value="${meta || ''}" placeholder="0.00">
                    <button class="btn btn--primary btn--sm" id="venMetaSave">Guardar</button>
                </div>
                ${meta > 0 ? `
                <div class="ven-barra"><span style="width:${Math.min(100, pct).toFixed(1)}%"></span></div>
                <div class="ven-meta__sub">
                    <b>${pct.toFixed(0)}%</b> de la meta · faltan <b>${this._money(Math.max(0, meta - vendidoMes))}</b>
                </div>` : `
                <div class="ven-meta__sub">Poné un número y el panel te dice si llegás.</div>
                <div class="ven-meta__hint">Referencia: capital invertido ${this._money(k.capital)} · valor a precio de venta ${this._money(k.retail)}</div>`}
            </div>

            <div class="ven-meta__nums">
                <div class="ven-num">
                    <span>Vendido este mes</span>
                    <b>${this._money(vendidoMes)}</b>
                    <em>${rMes.pedidos} pedido${rMes.pedidos === 1 ? '' : 's'}</em>
                </div>
                <div class="ven-num">
                    <span>Proyección del mes</span>
                    <b class="${meta > 0 ? (alcanza ? 'ok' : 'mal') : ''}">${this._money(proyeccion)}</b>
                    <em>al ritmo de ${this._money(ritmo)}/día</em>
                </div>
                <div class="ven-num">
                    <span>Últimos 30 días</span>
                    <b>${this._money(m30.ingresos)}</b>
                    <em>${this._num(m30.unidades)} unidades</em>
                </div>
            </div>
        </div>

        <div class="panel">
            <div class="panel__head">
                <div>
                    <div class="panel__title">Ventas de los últimos 14 días</div>
                    <div class="panel__sub">Unidades vendidas por día</div>
                </div>
            </div>
            <div class="panel__body">
                <div class="chart" id="chart"></div>
                <div style="display:flex;justify-content:space-between;margin-top:10px;font-size:.76rem;color:var(--gray-400);">
                    <span id="chartTotal"></span>
                    <span id="chartPeak"></span>
                </div>
            </div>
        </div>`;

        if (typeof renderChart === 'function') renderChart();
        if (typeof renderRanking === 'function') renderRanking();
    },

    init() {
        const cont = document.getElementById('view-catresumen');
        if (cont && !cont.dataset.listo) {
            cont.dataset.listo = '1';
            cont.addEventListener('click', e => {
                const b = e.target.closest('[data-cat-goto]');
                if (b && typeof setView === 'function') setView(b.dataset.catGoto);
            });
        }

        const al = document.getElementById('view-alertas');
        if (al && !al.dataset.listo) {
            al.dataset.listo = '1';
            al.addEventListener('click', e => {
                const rep = e.target.closest('[data-al-reponer]');
                if (rep) {
                    if (typeof openModal === 'function') openModal(null, rep.dataset.alReponer, 'entrada');
                    return;
                }
                const pau = e.target.closest('[data-al-pausar]');
                if (pau) {
                    const r = Store.pausarProducto(pau.dataset.alPausar, true);
                    if (!r.ok) { if (typeof toast === 'function') toast(r.error, true); return; }
                    if (typeof toast === 'function') toast(r.product.name + ' pausado en la tienda');
                    Catalogo.alertas();
                }
            });
        }

        const ve = document.getElementById('view-rendimiento');
        if (ve && !ve.dataset.listo) {
            ve.dataset.listo = '1';
            ve.addEventListener('click', e => {
                const b = e.target.closest('#venMetaSave');
                if (!b) return;
                const inp = document.getElementById('venMeta');
                const v = Store.setMetaVentas(inp ? inp.value : 0);
                if (typeof toast === 'function') toast(v ? 'Meta del mes: ' + Catalogo._money(v) : 'Meta borrada');
                Catalogo.ventas();
            });
        }
    }
};

window.Catalogo = Catalogo;
