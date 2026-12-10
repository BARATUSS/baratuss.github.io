/* ============================================================
   RESULTADOS — ventas y pérdidas por mes y por año
   ------------------------------------------------------------
   Doce meses de historia de ejemplo para que el reporte tenga
   qué mostrar, más el mes en curso alimentado por los pedidos
   reales de la muestra.
   ============================================================ */
(function () {
    const HIST_KEY = 'muestra_historial_v1';
    const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
        'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

    const gid = id => document.getElementById(id);
    const plata = n => '$' + (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const plataCorta = n => {
        const v = Number(n) || 0;
        if (Math.abs(v) >= 1000) return '$' + (v / 1000).toFixed(1) + 'k';
        return '$' + v.toFixed(0);
    };
    const pct = (a, b) => (b ? (a / b) * 100 : 0);

    /* ---------- historia de ejemplo ---------- */
    function construir(anio) {
        const factor = anio === 2026 ? 1 : anio === 2025 ? 0.84 : 0.68;
        const estacional = [0.74, 0.80, 0.96, 1.00, 1.16, 0.90, 0.86, 0.92, 1.04, 1.10, 1.22, 1.48];
        const pedidosBase = [96, 104, 128, 133, 152, 118, 112, 121, 138, 145, 160, 196];

        return estacional.map((e, i) => {
            const pedidos = Math.round(pedidosBase[i] * e * factor);
            const ticket = 41.5 + (i % 3) * 1.7 + (i > 8 ? 2.4 : 0);
            const ventas = Math.round(pedidos * ticket * 100) / 100;
            const costo = Math.round(ventas * (0.615 + (i % 4) * 0.004) * 100) / 100;
            const descuentos = Math.round(ventas * (0.021 + (i === 11 ? 0.019 : 0)) * 100) / 100;
            const merma = Math.round(ventas * (0.008 + (i % 5) * 0.0016) * 100) / 100;
            const comisiones = Math.round(ventas * 0.04 * 100) / 100;
            return {
                mes: i, anio, pedidos, ventas, costo, descuentos, merma, comisiones,
                resultado: Math.round((ventas - costo - descuentos - merma - comisiones) * 100) / 100
            };
        });
    }

    function historia(anio) {
        try {
            const raw = localStorage.getItem(HIST_KEY);
            if (raw) {
                const d = JSON.parse(raw);
                if (d[anio]) return d[anio];
            }
        } catch (e) { }
        const nueva = construir(anio);
        try {
            const raw = localStorage.getItem(HIST_KEY);
            const d = raw ? JSON.parse(raw) : {};
            d[anio] = nueva;
            localStorage.setItem(HIST_KEY, JSON.stringify(d));
        } catch (e) { }
        return nueva;
    }

    /* El mes en curso se alimenta de los pedidos reales de la muestra */
    function mesEnCurso(fila) {
        const hoy = new Date();
        if (fila.anio !== hoy.getFullYear() || fila.mes !== hoy.getMonth()) return fila;

        const delMes = (Store.orders || []).filter(o => {
            const d = new Date(o.created_at);
            return d.getFullYear() === hoy.getFullYear() && d.getMonth() === hoy.getMonth() && o.state !== 'cancelado';
        });
        const reales = delMes.reduce((a, o) => a + (Number(o.total) || 0), 0);
        const dia = hoy.getDate();
        const diasMes = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0).getDate();
        const avance = Math.min(1, dia / diasMes);

        const ventas = Math.round((fila.ventas * avance + reales) * 100) / 100;
        const costo = Math.round(ventas * 0.62 * 100) / 100;
        const descuentos = Math.round(ventas * 0.021 * 100) / 100;
        const merma = Math.round(ventas * 0.011 * 100) / 100;
        const comisiones = Math.round(ventas * 0.04 * 100) / 100;
        return Object.assign({}, fila, {
            pedidos: fila.pedidos ? Math.round(fila.pedidos * avance) + delMes.length : delMes.length,
            ventas, costo, descuentos, merma, comisiones,
            resultado: Math.round((ventas - costo - descuentos - merma - comisiones) * 100) / 100,
            enCurso: true
        });
    }

    /* ---------- estado ---------- */
    const R = { anio: new Date().getFullYear(), mes: null };

    function filas() {
        return historia(R.anio).map(mesEnCurso);
    }

    function totales(fs) {
        return fs.reduce((a, f) => ({
            pedidos: a.pedidos + f.pedidos, ventas: a.ventas + f.ventas, costo: a.costo + f.costo,
            descuentos: a.descuentos + f.descuentos, merma: a.merma + f.merma,
            comisiones: a.comisiones + f.comisiones, resultado: a.resultado + f.resultado
        }), { pedidos: 0, ventas: 0, costo: 0, descuentos: 0, merma: 0, comisiones: 0, resultado: 0 });
    }

    /* ---------- render ---------- */
    function render() {
        /* La pantalla de Resultados se retiró del panel (la reemplaza Análisis). */
        if (!document.getElementById('resRoot')) return;
        const cont = gid('resRoot');
        if (!cont) return;

        const fs = filas();
        const t = totales(fs);
        const margen = pct(t.resultado, t.ventas);
        const maxVenta = Math.max(...fs.map(f => f.ventas), 1);

        const selectorAnios = [R.anio - 1, R.anio, R.anio + 1]
            .filter(a => a <= new Date().getFullYear())
            .map(a => `<option value="${a}"${a === R.anio ? ' selected' : ''}>${a}</option>`).join('');

        cont.innerHTML = `
            <div class="page-head">
                <div>
                    <h1>📈 Resultados</h1>
                    <p>Cómo va el negocio mes a mes: lo que entra, lo que cuesta y lo que se pierde.</p>
                </div>
                <div style="display:flex;gap:8px;align-items:center">
                    <select id="resAnio" class="res-anio">${selectorAnios}</select>
                </div>
            </div>

            <div class="kpis">
                <div class="kpi"><div class="kpi__label">Ventas ${R.anio}</div><div class="kpi__value">${plata(t.ventas)}</div><div class="kpi__sub">${t.pedidos} pedidos</div></div>
                <div class="kpi kpi--good"><div class="kpi__label">Resultado</div><div class="kpi__value">${plata(t.resultado)}</div><div class="kpi__sub">margen ${margen.toFixed(1)}%</div></div>
                <div class="kpi kpi--warn"><div class="kpi__label">Merma</div><div class="kpi__value">${plata(t.merma)}</div><div class="kpi__sub">${pct(t.merma, t.ventas).toFixed(2)}% de las ventas</div></div>
                <div class="kpi"><div class="kpi__label">Descuentos</div><div class="kpi__value">${plata(t.descuentos)}</div><div class="kpi__sub">promos y contingencias</div></div>
            </div>

            <div class="panel">
                <div class="panel__head"><div class="panel__title">Mes a mes · ${R.anio}</div></div>
                <div class="tbl-wrap">
                    <table class="tbl res-tabla">
                        <thead><tr>
                            <th>Mes</th><th class="num">Pedidos</th><th class="num">Ventas</th>
                            <th class="num">Costo</th><th class="num">Descuentos</th><th class="num">Merma</th>
                            <th class="num">Comisiones</th><th class="num">Resultado</th><th class="num">Margen</th>
                        </tr></thead>
                        <tbody>
                            ${fs.map(f => `
                                <tr class="res-fila ${f.enCurso ? 'res-fila--curso' : ''}" data-mes="${f.mes}">
                                    <td><b>${MESES[f.mes]}</b>${f.enCurso ? ' <span class="ng-badge">en curso</span>' : ''}</td>
                                    <td class="num">${f.pedidos}</td>
                                    <td class="num">${plata(f.ventas)}</td>
                                    <td class="num res-tenue">${plata(f.costo)}</td>
                                    <td class="num res-tenue">${plata(f.descuentos)}</td>
                                    <td class="num res-merma">${plata(f.merma)}</td>
                                    <td class="num res-tenue">${plata(f.comisiones)}</td>
                                    <td class="num"><b>${plata(f.resultado)}</b></td>
                                    <td class="num">${pct(f.resultado, f.ventas).toFixed(1)}%</td>
                                </tr>`).join('')}
                        </tbody>
                        <tfoot><tr>
                            <td><b>Total ${R.anio}</b></td>
                            <td class="num"><b>${t.pedidos}</b></td>
                            <td class="num"><b>${plata(t.ventas)}</b></td>
                            <td class="num">${plata(t.costo)}</td>
                            <td class="num">${plata(t.descuentos)}</td>
                            <td class="num res-merma">${plata(t.merma)}</td>
                            <td class="num">${plata(t.comisiones)}</td>
                            <td class="num"><b>${plata(t.resultado)}</b></td>
                            <td class="num"><b>${margen.toFixed(1)}%</b></td>
                        </tr></tfoot>
                    </table>
                </div>
            </div>

            <div class="panel">
                <div class="panel__head"><div class="panel__title">Ventas por mes</div></div>
                <div class="res-barras">
                    ${fs.map(f => `
                        <div class="res-barra" title="${MESES[f.mes]}: ${plata(f.ventas)}">
                            <div class="res-barra__val">${plataCorta(f.ventas)}</div>
                            <div class="res-barra__pista">
                                <div class="res-barra__fill" style="height:${Math.max(4, (f.ventas / maxVenta) * 100)}%"></div>
                            </div>
                            <div class="res-barra__mes">${MESES[f.mes].slice(0, 3)}</div>
                        </div>`).join('')}
                </div>
            </div>

            <div class="panel" id="resDetalle"></div>`;

        const sel = gid('resAnio');
        if (sel) sel.onchange = () => { R.anio = Number(sel.value); R.mes = null; render(); };

        cont.querySelectorAll('.res-fila').forEach(tr => {
            tr.onclick = () => { R.mes = Number(tr.dataset.mes); pintarDetalle(); };
        });
        pintarDetalle();
    }

    function pintarDetalle() {
        const cont = gid('resDetalle');
        if (!cont) return;
        const fs = filas();
        const f = fs[R.mes != null ? R.mes : new Date().getMonth()] || fs[0];
        const m = pct(f.resultado, f.ventas);

        cont.innerHTML = `
            <div class="panel__head">
                <div class="panel__title">${MESES[f.mes]} ${f.anio} · de dónde sale el resultado</div>
                <div class="ng-mini">${f.pedidos} pedidos · ticket ${plata(f.ventas / (f.pedidos || 1))}</div>
            </div>
            <div class="res-cascada">
                <div class="res-paso"><span>Ventas</span><b>${plata(f.ventas)}</b></div>
                <div class="res-paso res-paso--menos"><span>− Costo de la mercadería</span><b>${plata(f.costo)}</b></div>
                <div class="res-paso res-paso--menos"><span>− Descuentos y promociones</span><b>${plata(f.descuentos)}</b></div>
                <div class="res-paso res-paso--menos"><span>− Merma (contingencias)</span><b>${plata(f.merma)}</b></div>
                <div class="res-paso res-paso--menos"><span>− Comisiones de asesores</span><b>${plata(f.comisiones)}</b></div>
                <div class="res-paso res-paso--total"><span>Resultado</span><b>${plata(f.resultado)}</b></div>
                <div class="res-paso res-paso--margen"><span>Margen sobre ventas</span><b>${m.toFixed(1)}%</b></div>
            </div>
            <div class="ng-nota" style="margin:12px 14px 14px">
                <div class="ng-nota__t">De dónde salen estos números</div>
                <div class="ng-mini">
                    Los meses cerrados son historia de ejemplo para que el reporte se pueda leer.
                    El mes en curso se calcula con los pedidos reales de la muestra más el avance del mes.
                    La merma debe salir del módulo de Contingencias, no se carga a mano.
                </div>
            </div>`;
    }

    window.renderResultados = render;
})();
