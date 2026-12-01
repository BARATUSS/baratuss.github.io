/* ============================================================
   ANÁLISIS — qué pasó en un período
   ------------------------------------------------------------
   Regla de oro: se corta por FECHA DE COMPRA (created_at),
   no por fecha de entrega. La compra es online: lo que importa
   es cuándo la gente decide comprar, no cuándo se le lleva.
   El dinero se puede ver también por entrega, con el interruptor.
   ============================================================ */

const Analisis = {
    periodo: '30',
    custom: { desde: null, hasta: null },
    ordenTop: 'ingresos',
    modo: 'compra',          // 'compra' | 'entrega'
    tab: 'periodo',          // 'periodo' | 'mensual'

    /* ---------------- utilidades ---------------- */
    _d(x) { const d = new Date(x); d.setHours(0, 0, 0, 0); return d; },
    _iso(d) {
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    },
    _money(n) {
        const v = Number(n) || 0;
        return '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    },
    _num(n) { return (Number(n) || 0).toLocaleString('en-US'); },
    _pct(n) { return (Number(n) || 0).toFixed(1) + '%'; },
    _esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },

    /* ---------------- rango del período ---------------- */
    rango() {
        const hoy = this._d(new Date());
        let desde, hasta = hoy, etiqueta;

        if (this.periodo === 'custom' && this.custom.desde && this.custom.hasta) {
            desde = this._d(this.custom.desde);
            hasta = this._d(this.custom.hasta);
            etiqueta = this._iso(desde) + ' → ' + this._iso(hasta);
        } else if (this.periodo === 'mes') {
            desde = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
            etiqueta = 'Este mes';
        } else if (this.periodo === 'hoy') {
            desde = new Date(hoy);
            etiqueta = 'Hoy';
        } else {
            const dias = Number(this.periodo) || 30;
            desde = new Date(hoy);
            desde.setDate(desde.getDate() - (dias - 1));
            etiqueta = 'Últimos ' + dias + ' días';
        }

        const diasTotal = Math.round((hasta - desde) / 86400000) + 1;
        const prevHasta = new Date(desde);
        prevHasta.setDate(prevHasta.getDate() - 1);
        const prevDesde = new Date(prevHasta);
        prevDesde.setDate(prevDesde.getDate() - (diasTotal - 1));

        return { desde, hasta, etiqueta, diasTotal, prevDesde, prevHasta };
    },

    _fechaDe(o) {
        return this.modo === 'entrega' ? (o.delivered_at || null) : (o.created_at || null);
    },

    /* ---------------- cálculo del período ---------------- */
    calcular(desde, hasta) {
        const d0 = this._d(desde), d1 = this._d(hasta);
        d1.setHours(23, 59, 59, 999);

        const r = {
            pedidos: 0, ingresos: 0, envios: 0, cobrado: 0, unidades: 0,
            costo: 0, descuentos: 0, comisiones: 0, mermas: 0, devuelto: 0,
            ganancia: 0, margen: 0, ticket: 0,
            cancelados: 0, cancelMonto: 0, cancelMotivos: {}, cancelQuien: {}, cancelEtapa: {},
            devoluciones: 0, devMonto: 0, devMotivos: {},
            porCanal: {}, porPago: {}, productos: {},
            serie: {}, dow: [0, 0, 0, 0, 0, 0, 0], dowPedidos: [0, 0, 0, 0, 0, 0, 0],
            sem: {}, nuevos: 0, recurrentes: 0
        };

        const enRango = f => { const d = new Date(f); return f && d >= d0 && d <= d1; };

        /* --- primer pedido de cada cliente (para nuevos vs recurrentes) --- */
        const primeraCompra = {};
        (Store.orders || []).forEach(o => {
            const n = (o.customer_name || '').trim().toLowerCase();
            if (!n || !o.created_at) return;
            if (!primeraCompra[n] || new Date(o.created_at) < new Date(primeraCompra[n])) primeraCompra[n] = o.created_at;
        });

        const vistos = {};

        (Store.orders || []).forEach(o => {
            const f = this._fechaDe(o);
            if (!enRango(f)) return;

            if (o.state === 'cancelado') {
                r.cancelados++;
                r.cancelMonto += Number(o.total) || 0;
                const m = o.cancel_motivo || 'otro';
                r.cancelMotivos[m] = (r.cancelMotivos[m] || 0) + 1;
                const q = o.cancel_quien || 'negocio';
                r.cancelQuien[q] = (r.cancelQuien[q] || 0) + 1;
                const e = o.cancel_etapa || 'nuevo';
                r.cancelEtapa[e] = (r.cancelEtapa[e] || 0) + 1;
                return;
            }

            /* «Vendido» = salió o entregado. Un pedido en preparación todavía
               no es venta: así Análisis y Ventas dan el mismo número. */
            if (o.state !== 'salio' && o.state !== 'entregado') return;

            r.pedidos++;
            r.ingresos += Number(o.subtotal) || 0;
            r.envios += Number(o.delivery_fee) || 0;
            r.cobrado += Number(o.total) || 0;
            r.descuentos += Number(o.discount) || 0;
            if (o.payment_method === 'wompi') r.comisiones += (Number(o.total) || 0) * 0.04;

            const canal = o.channel || 'punto';
            r.porCanal[canal] = (r.porCanal[canal] || 0) + (Number(o.total) || 0);
            const pago = o.payment_method || 'efectivo';
            if (!r.porPago[pago]) r.porPago[pago] = { pedidos: 0, monto: 0 };
            r.porPago[pago].pedidos++;
            r.porPago[pago].monto += Number(o.total) || 0;

            (o.items || []).forEach(it => {
                const qty = Number(it.qty) || 0;
                r.unidades += qty;
                r.costo += (Number(it.unit_cost) || 0) * qty;

                const key = it.sku || it.name;
                if (!r.productos[key]) r.productos[key] = { nombre: it.name || key, sku: it.sku, unidades: 0, ingresos: 0, ganancia: 0 };
                const p = r.productos[key];
                p.unidades += qty;
                p.ingresos += (Number(it.unit_final) || 0) * qty;
                p.ganancia += ((Number(it.unit_final) || 0) - (Number(it.unit_cost) || 0)) * qty;
            });

            /* serie por día */
            const iso = this._iso(new Date(f));
            r.serie[iso] = (r.serie[iso] || 0) + (Number(o.total) || 0);
            const dow = new Date(f).getDay();
            r.dow[dow] += Number(o.total) || 0;
            r.dowPedidos[dow]++;
            const sem = Math.min(5, Math.ceil(new Date(f).getDate() / 7));
            r.sem[sem] = (r.sem[sem] || 0) + (Number(o.total) || 0);

            const nombre = (o.customer_name || '').trim().toLowerCase();
            if (nombre && !vistos[nombre]) {
                vistos[nombre] = true;
                const primera = primeraCompra[nombre];
                r[enRango(primera) ? 'nuevos' : 'recurrentes']++;
            }
        });

        /* --- devoluciones del período --- */
        (Store.devoluciones || []).forEach(d => {
            if (!enRango(d.fecha)) return;
            r.devoluciones++;
            r.devMonto += Number(d.monto) || 0;
            const m = d.motivo || 'otro';
            r.devMotivos[m] = (r.devMotivos[m] || 0) + 1;
        });

        /* --- mermas del período (contingencias con destino merma) --- */
        (Store.contingencias || []).forEach(c => {
            if (c.destino !== 'merma') return;
            if (!enRango(c.fecha || c.created_at)) return;
            r.mermas += Number(c.valor || c.monto || c.credit || 0) || 0;
        });

        r.ganancia = r.ingresos - r.costo - r.descuentos - r.mermas - r.comisiones - r.devMonto;
        r.margen = r.ingresos > 0 ? (r.ganancia / r.ingresos) * 100 : 0;
        r.ticket = r.pedidos > 0 ? r.cobrado / r.pedidos : 0;
        r.tasaCancel = (r.pedidos + r.cancelados) > 0 ? (r.cancelados / (r.pedidos + r.cancelados)) * 100 : 0;
        r.tasaDevol = r.pedidos > 0 ? (r.devoluciones / r.pedidos) * 100 : 0;

        return r;
    },

    /* ---------------- serie diaria rellenada ---------------- */
    serieDiaria(desde, hasta, serie) {
        const out = [];
        const d = this._d(desde);
        const fin = this._d(hasta);
        while (d <= fin) {
            const iso = this._iso(d);
            out.push({ iso, valor: serie[iso] || 0, dow: d.getDay() });
            d.setDate(d.getDate() + 1);
        }
        return out;
    },

    /* ---------------- render ---------------- */
    render() {
        const cont = document.getElementById('anRoot');
        if (!cont) return;
        if (typeof Store === 'undefined' || !Store.orders) {
            cont.innerHTML = '<p class="an-vacio">Todavía no hay datos.</p>';
            return;
        }

        const rg = this.rango();
        const hoy = this.calcular(rg.desde, rg.hasta);
        const prev = this.calcular(rg.prevDesde, rg.prevHasta);

        cont.innerHTML = this._cabecera(rg)
            + (this.tab === 'mensual' ? this._cierreMensual() : this._periodo(rg, hoy, prev));
    },

    _cabecera(rg) {
        const chip = (k, txt) => `<button class="an-chip${this.periodo === k ? ' an-chip--on' : ''}" data-an-periodo="${k}">${txt}</button>`;
        return `
        <div class="an-head">
            <div class="an-tabs">
                <button class="an-tab${this.tab === 'periodo' ? ' an-tab--on' : ''}" data-an-tab="periodo">Período</button>
                <button class="an-tab${this.tab === 'mensual' ? ' an-tab--on' : ''}" data-an-tab="mensual">Cierre mensual</button>
            </div>
            ${this.tab === 'periodo' ? `
            <div class="an-chips">
                ${chip('7', '7 días')}${chip('mes', 'Este mes')}${chip('30', '30 días')}${chip('90', '90 días')}${chip('custom', 'Fechas')}
            </div>
            <div class="an-modo">
                <span>Contar por</span>
                <button class="${this.modo === 'compra' ? 'on' : ''}" data-an-modo="compra">Fecha de compra</button>
                <button class="${this.modo === 'entrega' ? 'on' : ''}" data-an-modo="entrega">Fecha de entrega</button>
            </div>
            ${this.periodo === 'custom' ? `
            <div class="an-fechas">
                <input type="date" id="anDesde" value="${this.custom.desde || ''}">
                <span>→</span>
                <input type="date" id="anHasta" value="${this.custom.hasta || ''}">
                <button class="btn btn--sm" data-an-aplicar="1">Aplicar</button>
            </div>` : ''}
            <div class="an-rango">${rg.etiqueta} · ${rg.diasTotal} días · comparado con ${this._iso(rg.prevDesde)} → ${this._iso(rg.prevHasta)}</div>
            ` : ''}
        </div>`;
    },

    _delta(actual, anterior, esMoneda) {
        if (!anterior) {
            if (!actual) return '<span class="an-d an-d--flat">sin datos antes</span>';
            return '<span class="an-d an-d--up">nuevo</span>';
        }
        const p = ((actual - anterior) / Math.abs(anterior)) * 100;
        if (!isFinite(p)) return '<span class="an-d an-d--flat">—</span>';
        const cls = p > 0.5 ? 'an-d--up' : p < -0.5 ? 'an-d--down' : 'an-d--flat';
        const signo = p > 0 ? '+' : '';
        return `<span class="an-d ${cls}">${signo}${p.toFixed(1)}% vs antes</span>`;
    },

    _kpi(titulo, valor, delta, pie) {
        return `<div class="an-kpi">
            <div class="an-kpi__t">${titulo}</div>
            <div class="an-kpi__v">${valor}</div>
            ${delta || ''}
            ${pie ? `<div class="an-kpi__p">${pie}</div>` : ''}
        </div>`;
    },

    _periodo(rg, r, prev) {
        const serie = this.serieDiaria(rg.desde, rg.hasta, r.serie);
        const maxSerie = Math.max(1, ...serie.map(x => x.valor));
        const maxDow = Math.max(1, ...r.dow);
        const maxSem = Math.max(1, ...Object.values(r.sem).concat([1]));
        const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
        const dowOrden = [1, 2, 3, 4, 5, 6, 0];

        const top = Object.values(r.productos)
            .sort((a, b) => b[this.ordenTop] - a[this.ordenTop])
            .slice(0, 3);

        const canalTxt = { punto: 'Punto Baratuss', agencia: 'Agencia C807', domicilio: 'Domicilio C807' };
        const pagoTxt = { efectivo: 'Efectivo', transferencia: 'Transferencia', wompi: 'Tarjeta (Wompi)' };
        const etapaTxt = { nuevo: 'antes de preparar', preparacion: 'en preparación', listo: 'listo sin salir' };

        return `
        <div class="an-kpis">
            ${this._kpi('Ingresos', this._money(r.ingresos), this._delta(r.ingresos, prev.ingresos), this._money(r.envios) + ' de envíos')}
            ${this._kpi('Pedidos', this._num(r.pedidos), this._delta(r.pedidos, prev.pedidos), r.unidades + ' unidades')}
            ${this._kpi('Ticket promedio', this._money(r.ticket), this._delta(r.ticket, prev.ticket), 'incluye envío')}
            ${this._kpi('Ganancia', this._money(r.ganancia), this._delta(r.ganancia, prev.ganancia), 'margen ' + this._pct(r.margen))}
            ${this._kpi('Descuentos', this._money(r.descuentos), this._delta(r.descuentos, prev.descuentos), 'otorgados')}
            ${this._kpi('Devoluciones', this._money(r.devMonto), this._delta(r.devMonto, prev.devMonto), this._pct(r.tasaDevol) + ' de los pedidos')}
        </div>

        <div class="an-grid">
            <section class="an-block an-block--wide">
                <h3>📅 Cuándo compran <span class="an-hint">por ${this.modo === 'compra' ? 'fecha de compra' : 'fecha de entrega'}</span></h3>
                <div class="an-bars">
                    ${serie.map(x => `<i class="an-bar" style="height:${Math.max(2, (x.valor / maxSerie) * 100)}%" title="${x.iso}: ${this._money(x.valor)}"></i>`).join('')}
                </div>
                <div class="an-bars__pie"><span>${serie[0].iso}</span><span>${serie[serie.length - 1].iso}</span></div>
            </section>

            <section class="an-block">
                <h3>Día de la semana</h3>
                ${dowOrden.map(d => `
                    <div class="an-row">
                        <span class="an-row__k">${DIAS[(d + 6) % 7]}</span>
                        <div class="an-line"><i style="width:${(r.dow[d] / maxDow) * 100}%"></i></div>
                        <span class="an-row__v">${this._money(r.dow[d])}</span>
                    </div>`).join('')}
                <p class="an-nota">Compra, no entrega: acá no aparecen los miércoles y sábados de reparto.</p>
            </section>

            <section class="an-block">
                <h3>Semana del mes</h3>
                ${[1, 2, 3, 4, 5].map(s => `
                    <div class="an-row">
                        <span class="an-row__k">Sem ${s}</span>
                        <div class="an-line"><i style="width:${((r.sem[s] || 0) / maxSem) * 100}%"></i></div>
                        <span class="an-row__v">${this._money(r.sem[s] || 0)}</span>
                    </div>`).join('')}
                <p class="an-nota">La semana 5 solo tiene los días que sobran del mes.</p>
            </section>

            <section class="an-block an-block--wide">
                <h3>🏆 Top 3 del período
                    <span class="an-sort">
                        <button class="${this.ordenTop === 'unidades' ? 'on' : ''}" data-an-orden="unidades">Unidades</button>
                        <button class="${this.ordenTop === 'ingresos' ? 'on' : ''}" data-an-orden="ingresos">Ingresos</button>
                        <button class="${this.ordenTop === 'ganancia' ? 'on' : ''}" data-an-orden="ganancia">Ganancia</button>
                    </span>
                </h3>
                ${top.length ? `<table class="an-table">
                    <thead><tr><th>Producto</th><th class="r">Unid.</th><th class="r">Ingresos</th><th class="r">Ganancia</th></tr></thead>
                    <tbody>${top.map(p => `<tr>
                        <td>${this._esc(p.nombre)}<span class="an-sku">${this._esc(p.sku || '')}</span></td>
                        <td class="r">${p.unidades}</td>
                        <td class="r">${this._money(p.ingresos)}</td>
                        <td class="r">${this._money(p.ganancia)}</td>
                    </tr>`).join('')}</tbody>
                </table>` : '<p class="an-vacio">Sin ventas en este período.</p>'}
            </section>

            <section class="an-block">
                <h3>Cómo pagan</h3>
                <table class="an-table an-table--sm">
                    <thead><tr><th>Método</th><th class="r">Ped.</th><th class="r">Monto</th></tr></thead>
                    <tbody>
                    ${Object.keys(r.porPago).length ? Object.entries(r.porPago)
                        .sort((a, b) => b[1].monto - a[1].monto)
                        .map(([k, v]) => `<tr><td>${pagoTxt[k] || k}</td><td class="r">${v.pedidos}</td><td class="r">${this._money(v.monto)}</td></tr>`).join('')
                        : '<tr><td colspan="3" class="an-vacio">Sin datos</td></tr>'}
                    </tbody>
                </table>
            </section>

            <section class="an-block">
                <h3>Por canal</h3>
                <table class="an-table an-table--sm">
                    <thead><tr><th>Canal</th><th class="r">Monto</th></tr></thead>
                    <tbody>
                    ${Object.keys(r.porCanal).length ? Object.entries(r.porCanal)
                        .sort((a, b) => b[1] - a[1])
                        .map(([k, v]) => `<tr><td>${canalTxt[k] || k}</td><td class="r">${this._money(v)}</td></tr>`).join('')
                        : '<tr><td colspan="2" class="an-vacio">Sin datos</td></tr>'}
                    </tbody>
                </table>
                <p class="an-nota">Efectivo solo existe en el punto: pago y canal van pegados.</p>
            </section>

            <section class="an-block an-block--wide">
                <h3>✅ Calidad del período</h3>
                <div class="an-tres">
                    <div class="an-mini">
                        <div class="an-mini__t">Cancelaciones</div>
                        <div class="an-mini__v">${r.cancelados} <small>(${this._pct(r.tasaCancel)})</small></div>
                        <div class="an-mini__p">${this._money(r.cancelMonto)} perdidos</div>
                        ${Object.keys(r.cancelMotivos).length ? `<ul class="an-list">${Object.entries(r.cancelMotivos)
                            .sort((a, b) => b[1] - a[1]).slice(0, 4)
                            .map(([k, v]) => `<li>${this._esc((Store.CANCEL_MOTIVOS[k] || {}).label || k)} <b>${v}</b></li>`).join('')}</ul>` : '<p class="an-vacio">Ninguna</p>'}
                        ${Object.keys(r.cancelEtapa).length ? `<p class="an-nota">${Object.entries(r.cancelEtapa).map(([k, v]) => (etapaTxt[k] || k) + ': ' + v).join(' · ')}</p>` : ''}
                    </div>
                    <div class="an-mini">
                        <div class="an-mini__t">Devoluciones</div>
                        <div class="an-mini__v">${r.devoluciones} <small>(${this._pct(r.tasaDevol)})</small></div>
                        <div class="an-mini__p">${this._money(r.devMonto)} devueltos</div>
                        ${Object.keys(r.devMotivos).length ? `<ul class="an-list">${Object.entries(r.devMotivos)
                            .sort((a, b) => b[1] - a[1]).slice(0, 4)
                            .map(([k, v]) => `<li>${this._esc((Store.DEVOL_MOTIVOS[k] || {}).label || k)} <b>${v}</b></li>`).join('')}</ul>` : '<p class="an-vacio">Ninguna</p>'}
                    </div>
                    <div class="an-mini">
                        <div class="an-mini__t">Clientes</div>
                        <div class="an-mini__v">${r.nuevos} <small>nuevos</small></div>
                        <div class="an-mini__p">${r.recurrentes} ya habían comprado</div>
                        <div class="an-line an-line--slim"><i style="width:${r.pedidos ? (r.nuevos / r.pedidos) * 100 : 0}%"></i></div>
                        <p class="an-nota">"Nuevo" = su primer pedido fue en este período.</p>
                    </div>
                </div>
            </section>
        </div>`;
    },

    /* ---------------- cierre mensual ---------------- */
    _cierreMensual() {
        const hoy = new Date();
        const filas = [];
        for (let k = 11; k >= 0; k--) {
            const d = new Date(hoy.getFullYear(), hoy.getMonth() - k, 1);
            const fin = new Date(d.getFullYear(), d.getMonth() + 1, 0);
            const r = this.calcular(d, fin);
            filas.push({ d, r });
        }
        const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
        const tot = arr(filas).reduce((a, f) => ({
            pedidos: a.pedidos + f.r.pedidos, ingresos: a.ingresos + f.r.ingresos,
            costo: a.costo + f.r.costo, descuentos: a.descuentos + f.r.descuentos,
            mermas: a.mermas + f.r.mermas, comisiones: a.comisiones + f.r.comisiones,
            devuelto: a.devuelto + f.r.devMonto, ganancia: a.ganancia + f.r.ganancia
        }), { pedidos: 0, ingresos: 0, costo: 0, descuentos: 0, mermas: 0, comisiones: 0, devuelto: 0, ganancia: 0 });

        return `
        <div class="an-grid">
            <section class="an-block an-block--wide">
                <h3>📈 Últimos 12 meses <span class="an-hint">costo real de cada línea, no un porcentaje inventado</span></h3>
                <div class="an-table__scroll">
                <table class="an-table">
                    <thead><tr>
                        <th>Mes</th><th class="r">Ped.</th><th class="r">Ingresos</th><th class="r">Costo</th>
                        <th class="r">Desc.</th><th class="r">Merma</th><th class="r">Comis.</th><th class="r">Devol.</th>
                        <th class="r">Ganancia</th><th class="r">Margen</th>
                    </tr></thead>
                    <tbody>
                    ${filas.map(f => {
                        const r = f.r;
                        const margen = r.ingresos > 0 ? (r.ganancia / r.ingresos) * 100 : 0;
                        return `<tr class="${f.d.getMonth() === hoy.getMonth() && f.d.getFullYear() === hoy.getFullYear() ? 'an-tr--hoy' : ''}">
                            <td>${meses[f.d.getMonth()]} ${String(f.d.getFullYear()).slice(2)}</td>
                            <td class="r">${r.pedidos}</td>
                            <td class="r">${this._money(r.ingresos)}</td>
                            <td class="r">${this._money(r.costo)}</td>
                            <td class="r">${this._money(r.descuentos)}</td>
                            <td class="r">${this._money(r.mermas)}</td>
                            <td class="r">${this._money(r.comisiones)}</td>
                            <td class="r">${this._money(r.devMonto)}</td>
                            <td class="r ${r.ganancia < 0 ? 'an-neg' : ''}">${this._money(r.ganancia)}</td>
                            <td class="r">${this._pct(margen)}</td>
                        </tr>`;
                    }).join('')}
                    </tbody>
                    <tfoot><tr>
                        <td><b>Año</b></td>
                        <td class="r"><b>${tot.pedidos}</b></td>
                        <td class="r"><b>${this._money(tot.ingresos)}</b></td>
                        <td class="r">${this._money(tot.costo)}</td>
                        <td class="r">${this._money(tot.descuentos)}</td>
                        <td class="r">${this._money(tot.mermas)}</td>
                        <td class="r">${this._money(tot.comisiones)}</td>
                        <td class="r">${this._money(tot.devuelto)}</td>
                        <td class="r"><b>${this._money(tot.ganancia)}</b></td>
                        <td class="r">${this._pct(tot.ingresos ? (tot.ganancia / tot.ingresos) * 100 : 0)}</td>
                    </tr></tfoot>
                </table>
                </div>
            </section>
        </div>`;
    },

    /* ---------------- eventos ---------------- */
    init() {
        const cont = document.getElementById('view-analisis');
        if (!cont) return;
        cont.addEventListener('click', e => {
            const t = e.target.closest('[data-an-periodo],[data-an-tab],[data-an-modo],[data-an-orden],[data-an-aplicar]');
            if (!t) return;
            if (t.dataset.anPeriodo) { this.periodo = t.dataset.anPeriodo; this.tab = 'periodo'; }
            if (t.dataset.anTab) this.tab = t.dataset.anTab;
            if (t.dataset.anModo) this.modo = t.dataset.anModo;
            if (t.dataset.anOrden) this.ordenTop = t.dataset.anOrden;
            if (t.dataset.anAplicar) {
                const d = document.getElementById('anDesde').value;
                const h = document.getElementById('anHasta').value;
                if (d && h) { this.custom = { desde: d, hasta: h }; this.periodo = 'custom'; this.tab = 'periodo'; }
            }
            this.render();
        });
    }
};

window.Analisis = Analisis;
