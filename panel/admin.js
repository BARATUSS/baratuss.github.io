/* ============================================================
   PANEL DE INVENTARIO — lógica
   Resumen · Inventario · Entradas/Salidas · Más vendidos
   ============================================================ */

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const money = (n) => '$' + (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (n) => (Number(n) || 0).toLocaleString('en-US');

/* Fechas relativas para pedidos: "hace 3 h" cuando es reciente */
const fmtDate = (iso) => {
    const d = new Date(iso);
    const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
    if (diffMin < 1) return 'ahora';
    if (diffMin < 60) return `hace ${diffMin} min`;
    if (diffMin < 1440) return `hace ${Math.floor(diffMin / 60)} h`;
    const dias = Math.floor(diffMin / 1440);
    if (dias < 7) return `hace ${dias} d`;
    return d.toLocaleDateString('es-SV', { day: '2-digit', month: 'short' });
};

const fmtDateTime = (iso) => {
    const d = new Date(iso);
    return d.toLocaleDateString('es-SV', { day: '2-digit', month: 'short' }) + ' · ' +
        d.toLocaleTimeString('es-SV', { hour: '2-digit', minute: '2-digit' });
};
const dateShort = (iso) => {
    const d = new Date(iso);
    return d.toLocaleDateString('es-SV', { day: '2-digit', month: 'short' });
};
const dateLong = (iso) => {
    const d = new Date(iso);
    return d.toLocaleDateString('es-SV', { day: '2-digit', month: 'short', year: '2-digit' });
};

let VIEW = 'resumen';
let RANK_DAYS = 30;
let openRows = new Set();
let MV_TIPO = 'entrada';

/* ---------- TOAST ---------- */
let toastTimer = null;
function toast(msg, isErr) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.toggle('toast--err', !!isErr);
    t.classList.add('toast--on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('toast--on'), 2600);
}

/* ============================================================
   NAVEGACIÓN
   ============================================================ */
const VISTAS = ['resumen', 'pos', 'calendario', 'inventario', 'pedidos', 'clientes',
    'contingencias', 'reposiciones', 'movimientos', 'ventas', 'rendimiento', 'insumos', 'compras', 'alertas', 'catresumen', 'promociones', 'analisis', 'cancelaciones', 'devoluciones', 'admin', 'usuarios', 'asesores', 'personal', 'confirmados', 'ruta'];

const TITULOS = {
    pos: 'Punto de venta', resumen: 'Hoy', cancelaciones: 'Cancelaciones', devoluciones: 'Devoluciones', catresumen: 'Catálogo', alertas: 'Alertas de stock', ventas: 'Ventas', calendario: 'Calendario', inventario: 'Inventario',
    pedidos: 'Pedidos', clientes: 'Clientes', proveedores: 'Proveedores',
    contingencias: 'Contingencias', reposiciones: 'En espera de reposición', movimientos: 'Entradas y salidas', insumos: 'Insumos', compras: 'Compras y facturas',
    rendimiento: 'Rendimiento', ventas: 'Ventas',
    ranking: 'Más vendidos', admin: 'Administración general',
    usuarios: 'Usuarios y permisos', asesores: 'Asesores de venta', personal: 'Personal', confirmados: 'Confirmados',
    promociones: 'Promociones', analisis: 'Análisis', ruta: 'Ruta del día'
};

/* Qué vistas viven dentro de cada menú desplegable */
const GRUPOS = {
    operacion: ['resumen', 'pedidos', 'ventas', 'calendario', 'contingencias', 'reposiciones', 'cancelaciones', 'devoluciones'],
    catalogo: ['catresumen', 'inventario', 'compras', 'alertas', 'movimientos', 'insumos', 'rendimiento'],
    comercial: ['analisis', 'promociones', 'clientes', 'personal'],
    admin: ['admin', 'usuarios', 'asesores']
};

const MENU_KEY = 'muestra_menu_v1';
let MENU_ABIERTO = { operacion: true, catalogo: false, comercial: false, admin: false };

function cargarMenu() {
    try {
        const raw = localStorage.getItem(MENU_KEY);
        if (raw) Object.assign(MENU_ABIERTO, JSON.parse(raw));
    } catch (e) { /* por defecto */ }
}

function pintarGrupos() {
    document.querySelectorAll('[data-grp]').forEach(g => {
        const n = g.dataset.grp;
        g.classList.toggle('side__grp--abierto', !!MENU_ABIERTO[n]);
    });
}

function abrirGrupo(n, abrir) {
    MENU_ABIERTO[n] = abrir === undefined ? !MENU_ABIERTO[n] : !!abrir;
    try { localStorage.setItem(MENU_KEY, JSON.stringify(MENU_ABIERTO)); } catch (e) {}
    pintarGrupos();
}

function grupoDe(v) {
    return Object.keys(GRUPOS).find(g => GRUPOS[g].indexOf(v) !== -1) || null;
}

function setView(v) {
    VIEW = v;
    document.querySelectorAll('[data-view]').forEach(b => {
        b.classList.toggle('nav__link--on', b.dataset.view === v);
        b.classList.toggle('nav__menu-item--on', b.dataset.view === v);
        b.classList.toggle('side__item--on', b.dataset.view === v);
    });
    VISTAS.forEach(k => {
        const sec = $('view-' + k);
        if (sec) sec.classList.toggle('view--on', k === v);
    });
    document.querySelectorAll('.nav__group').forEach(g => {
        const dentro = (GRUPOS[g.dataset.group] || []).indexOf(v) !== -1;
        g.classList.toggle('nav__group--on', dentro);
    });
    const g = grupoDe(v);
    if (g && !MENU_ABIERTO[g]) abrirGrupo(g, true);
    const t = $('pageTitle');
    if (t) t.textContent = TITULOS[v] || 'Panel';
    document.documentElement.classList.remove('side--abierto');
    renderCurrent();
}

function renderCurrent() {
    if (VIEW === 'resumen' && typeof Operacion !== 'undefined') Operacion.render();
    if (VIEW === 'inventario') { renderInventario(); renderResumen(); }
    if (VIEW === 'catresumen' && typeof Catalogo !== 'undefined') Catalogo.resumen();
    if (VIEW === 'alertas' && typeof Catalogo !== 'undefined') Catalogo.alertas();
    if (VIEW === 'alertas' && typeof window.Espera !== 'undefined') Espera.cargar();
    if (typeof window.Reposicion !== 'undefined' && !Reposicion.__badgeCargado) {
        Reposicion.__badgeCargado = true;
        try {
            if (typeof REAL !== 'undefined' && REAL.tabla) {
                REAL.tabla('incidencias_entrega?select=id&estado=eq.esperando_reposicion').then(r => {
                    const b = document.getElementById('navRepoBadge');
                    if (b && r && r.length) { b.textContent = r.length; b.style.display = ''; }
                }).catch(() => { });
            }
        } catch (e) { }
    }
    if (VIEW === 'analisis' && typeof window.Encuestas !== 'undefined') Encuestas.cargar();
    if (VIEW === 'rendimiento' && typeof Catalogo !== 'undefined') Catalogo.ventas();
    if (VIEW === 'ventas' && typeof Ventas !== 'undefined') Ventas.render();
    if (VIEW === 'insumos' && typeof Insumos !== 'undefined') Insumos.render();
    if (VIEW === 'compras' && window.Compras) Compras.montar();
    if (VIEW === 'cancelaciones' && typeof Cancelaciones !== 'undefined') Cancelaciones.render();
    if (VIEW === 'devoluciones' && typeof Devoluciones !== 'undefined') Devoluciones.cargar();
    if (VIEW === 'pedidos') renderPedidos();
    if (VIEW === 'contingencias') renderContingencias();
    if (VIEW === 'calendario' && window.Entregadores) Entregadores.cargar();
    if (VIEW === 'personal' && window.Personal) Personal.cargar();
    if (VIEW === 'confirmados' && window.Confirmados) Confirmados.cargar();
    if (VIEW === 'ruta' && window.Ruta) Ruta.cargar();
    if (VIEW === 'reposiciones' && typeof window.Reposicion !== 'undefined') Reposicion.cargar();
    if (VIEW === 'movimientos') renderMovimientos();
    if (VIEW === 'clientes' && typeof renderClientes === 'function') renderClientes();
    if (VIEW === 'clientes' && typeof renderCuentas === 'function') renderCuentas();
    if (VIEW === 'admin' && typeof renderAdmin === 'function') renderAdmin();
    if (VIEW === 'usuarios' && typeof renderUsuarios === 'function') renderUsuarios();
    if (VIEW === 'asesores' && typeof renderAsesores === 'function') renderAsesores();
    if (VIEW === 'calendario' && typeof renderCalendario === 'function') renderCalendario();
    if (VIEW === 'analisis' && typeof Analisis !== 'undefined') Analisis.render();
    if (VIEW === 'promociones' && typeof renderPromociones === 'function') renderPromociones();
}

/* ============================================================
   VISTA 1 — RESUMEN
   ============================================================ */
function renderResumen() {
    const k = Store.kpis();

    $('kpis').innerHTML = `
        <div class="kpi kpi--accent">
            <div class="kpi__label">Productos</div>
            <div class="kpi__value">${num(k.productos)}</div>
            <div class="kpi__sub">${num(k.variantes)} variantes activas</div>
        </div>
        <div class="kpi kpi--blue">
            <div class="kpi__label">Unidades en stock</div>
            <div class="kpi__value">${num(k.units)}</div>
            <div class="kpi__sub">en bodega</div>
        </div>
        <div class="kpi kpi--green">
            <div class="kpi__label">Capital invertido</div>
            <div class="kpi__value">${money(k.capital)}</div>
            <div class="kpi__sub">a precio de costo</div>
        </div>
        <div class="kpi kpi--amber">
            <div class="kpi__label">Valor a precio de venta</div>
            <div class="kpi__value">${money(k.retail)}</div>
            <div class="kpi__sub">margen potencial <strong>${money(k.retail - k.capital)}</strong></div>
        </div>
        <div class="kpi" style="cursor:pointer" data-goto-conf="si" title="Ver los pedidos confirmados">
            <div class="kpi__label">✅ Confirmados</div>
            <div class="kpi__value">${(() => {
                const act = arr(Store.orderList({})).filter(o => ['entregado', 'cancelado'].indexOf(o.state) === -1);
                return act.filter(o => o.confirmado === 'si').length + ' <span style="font-size:16px;opacity:.55">de ' + act.length + '</span>';
            })()}</div>
            <div class="kpi__sub">${(() => {
                const act = arr(Store.orderList({})).filter(o => ['entregado', 'cancelado'].indexOf(o.state) === -1);
                const faltan = act.filter(o => o.confirmado === 'sin' || o.confirmado === 'avisado').length;
                const no = act.filter(o => o.confirmado === 'no').length;
                return faltan + ' sin confirmar · ' + no + ' no podrán';
            })()}</div>
        </div>`;
}

function renderChart() {
    const days = Store.salesByDay(14);
    const max = Math.max(1, ...days.map(d => d.units));
    const total = arr(days).reduce((a, d) => a + d.units, 0);
    const peak = arr(days).reduce((a, d) => (d.units > a.units ? d : a), arr(days)[0]);

    $('chart').innerHTML = days.map(d => {
        const h = Math.round((d.units / max) * 100);
        return `<div class="chart__col">
            <div class="chart__bar ${d.units === 0 ? 'chart__bar--zero' : ''}" style="height:${h}%">
                <span class="chart__tip">${dateLong(d.date)}<br>${d.units} u. · ${money(d.amount)}</span>
            </div>
            <span class="chart__label">${d.date.getDate()}</span>
        </div>`;
    }).join('');

    $('chartTotal').innerHTML = `Total: <strong>${num(total)} unidades</strong> en 14 días`;
    $('chartPeak').innerHTML = peak.units
        ? `Mejor día: <strong>${dateLong(peak.date)}</strong> (${peak.units} u.)`
        : 'Sin ventas en el período';
}

function fillFilterOptions() {
    const cats = [...new Set(Store.data.products.map(p => p.category))];
    let curCat = $('fCat').value;
    if (curCat && cats.indexOf(curCat) === -1) curCat = '';   // la categoría pudo quedar vacía tras un borrado
    $('fCat').innerHTML = `<option value="">Todas</option>` +
        cats.map(c => `<option value="${c}" ${curCat === c ? 'selected' : ''}>${CAT_ICON[c]} ${CAT_LABEL[c]}</option>`).join('');
    $('fCat').value = curCat;

    const auds = [...new Set(Store.data.products.map(p => p.audience))];
    let curAud = $('fAud').value;
    if (curAud && auds.indexOf(curAud) === -1) curAud = '';
    $('fAud').innerHTML = `<option value="">Todas</option>` +
        auds.map(a => `<option value="${a}" ${curAud === a ? 'selected' : ''}>${AUD_LABEL[a]}</option>`).join('');
    $('fAud').value = curAud;

    fillDeptOptions();
}

/* El selector de departamento depende de la categoría elegida */
function fillDeptOptions() {
    const cat = $('fCat').value;
    let cur = $('fDept').value;
    const depts = [...new Set(Store.data.products
        .filter(p => !cat || p.category === cat)
        .map(p => p.department))];
    if (cur && depts.indexOf(cur) === -1) cur = '';
    depts.sort((a, b) => DEPT_LABEL[a].localeCompare(DEPT_LABEL[b]));
    $('fDept').innerHTML = `<option value="">Todos</option>` +
        depts.map(d => `<option value="${d}" ${cur === d ? 'selected' : ''}>${DEPT_LABEL[d]}</option>`).join('');
    $('fDept').value = cur;
}

/* ---------- ESTADO DE ORDEN Y FILTROS POR COLUMNA ---------- */
let SORT = { key: 'name', dir: 1 };   // dir: 1 = asc, -1 = desc

const TEXT_FILTERS = ['fProd', 'fVarMin', 'fStockMin', 'fStockMax',
    'fCostMin', 'fCostMax', 'fPriceMin', 'fPriceMax', 'fValMin', 'fValMax'];
const SELECT_FILTERS = ['fCat', 'fDept', 'fAud', 'fState', 'fTipo'];

const colVal = (id) => { const el = $(id); return el ? String(el.value || '').trim() : ''; };

const numOrNull = (id) => {
    const v = colVal(id);
    if (v === '') return null;
    const n = Number(v);
    return isNaN(n) ? null : n;
};

function inRange(value, minId, maxId) {
    const min = numOrNull(minId);
    const max = numOrNull(maxId);
    if (min !== null && value < min) return false;
    if (max !== null && value > max) return false;
    return true;
}

const stateOf = (stock) => stock === 0 ? 'out' : stock <= 2 ? 'low' : 'ok';

function updateSortIndicators() {
    document.querySelectorAll('tr.th-sort th[data-sort]').forEach(th => {
        const on = th.dataset.sort === SORT.key;
        th.classList.toggle('sorted', on);
        const ind = th.querySelector('.sort-ind');
        if (ind) ind.textContent = on ? (SORT.dir === 1 ? '▲' : '▼') : '↕';
    });
}

function markActiveCols() {
    document.querySelectorAll('tr.col-filters th').forEach(th => {
        const ctrl = th.querySelector('input, select');
        th.classList.toggle('col-active', !!(ctrl && String(ctrl.value).trim() !== ''));
    });
}

function renderInventario() {
    const q = ($('invSearch').value || '').toLowerCase().trim();
    const fProd = colVal('fProd').toLowerCase();
    const fCat = colVal('fCat');
    const fDept = colVal('fDept');
    const fAud = colVal('fAud');
    const fVarMin = numOrNull('fVarMin');
    const fState = colVal('fState');
    const fTipo = colVal('fTipo');

    let list = Store.data.products.map(p => {
        const stock = Store.stockProduct(p.id);
        return {
            p, stock,
            tipo: p.tipo || 'unico',
            valor: stock * p.cost_price,
            vendidos: Store.soldQty(p.id, 30),
            estado: stateOf(stock)
        };
    });

    /* Búsqueda global (barra superior) */
    if (q) list = list.filter(r =>
        r.p.name.toLowerCase().includes(q) ||
        r.p.sku.toLowerCase().includes(q) ||
        (r.p.marca || '').toLowerCase().includes(q));

    /* Filtros por encabezado de columna */
    if (fProd) list = list.filter(r =>
        r.p.name.toLowerCase().includes(fProd) || r.p.sku.toLowerCase().includes(fProd));
    if (fCat) list = list.filter(r => r.p.category === fCat);
    if (fDept) list = list.filter(r => r.p.department === fDept);
    if (fAud) list = list.filter(r => r.p.audience === fAud);
    if (fVarMin !== null) list = list.filter(r => r.p.variants.length >= fVarMin);
    list = list.filter(r => inRange(r.stock, 'fStockMin', 'fStockMax'));
    list = list.filter(r => inRange(r.p.cost_price, 'fCostMin', 'fCostMax'));
    list = list.filter(r => inRange(r.p.sale_price, 'fPriceMin', 'fPriceMax'));
    list = list.filter(r => inRange(r.valor, 'fValMin', 'fValMax'));
    if (fState) list = list.filter(r => r.estado === fState);
    if (fTipo) list = list.filter(r => r.tipo === fTipo);

    /* Orden por encabezado */
    const rank = { out: 0, low: 1, ok: 2 };
    const sorters = {
        name:       (a, b) => a.p.name.localeCompare(b.p.name),
        category:   (a, b) => CAT_LABEL[a.p.category].localeCompare(CAT_LABEL[b.p.category]) || a.p.name.localeCompare(b.p.name),
        department: (a, b) => DEPT_LABEL[a.p.department].localeCompare(DEPT_LABEL[b.p.department]) || a.p.name.localeCompare(b.p.name),
        audience:   (a, b) => AUD_LABEL[a.p.audience].localeCompare(AUD_LABEL[b.p.audience]) || a.p.name.localeCompare(b.p.name),
        variants:   (a, b) => a.p.variants.length - b.p.variants.length,
        stock:      (a, b) => a.stock - b.stock,
        cost:       (a, b) => a.p.cost_price - b.p.cost_price,
        price:      (a, b) => a.p.sale_price - b.p.sale_price,
        value:      (a, b) => a.valor - b.valor,
        state:      (a, b) => rank[a.estado] - rank[b.estado],
        tipo:       (a, b) => a.tipo.localeCompare(b.tipo) || a.p.name.localeCompare(b.p.name)
    };
    list.sort((a, b) => (sorters[SORT.key] || sorters.name)(a, b) * SORT.dir);

    updateSortIndicators();
    markActiveCols();

    const totalProducts = Store.data.products.length;
    const totalVariants = arr(Store.data && Store.data.products).reduce((a, p) => a + arr(p.variants).length, 0);
    $('invTotalProducts').textContent = num(totalProducts);
    $('invTotalVariants').textContent = num(totalVariants);

    const activeCount = TEXT_FILTERS.concat(SELECT_FILTERS)
        .filter(id => colVal(id) !== '').length + (q ? 1 : 0);
    $('invCount').textContent = activeCount
        ? `${list.length} de ${totalProducts} productos · ${activeCount} filtro${activeCount === 1 ? '' : 's'} activo${activeCount === 1 ? '' : 's'}`
        : `${list.length} de ${totalProducts} productos`;

    if (!list.length) {
        $('invBody').innerHTML = `<tr><td colspan="12"><div class="empty-row">
            Ningún producto coincide con los filtros.</div></td></tr>`;
        return;
    }

    $('invBody').innerHTML = list.map(r => {
        const p = r.p;
        const isOpen = openRows.has(p.id);
        const estado = r.stock === 0
            ? '<span class="st st--out">Agotado</span>'
            : (r.tipo === 'unico' || r.stock > 2) ? '<span class="st st--ok">Disponible</span>'
            : '<span class="st st--low">Stock bajo</span>';

        const prodRow = `
            <tr class="row-prod ${isOpen ? 'is-open' : ''}" data-pid="${p.id}">
                <td>
                    <div class="prod-cell">
                        <div class="prod-cell__ico">${p.image_url
                ? `<img class="prod-cell__img" src="${esc(p.image_url)}" alt="" loading="lazy"
                        onerror="this.replaceWith(Object.assign(document.createElement('span'),{textContent:'${CAT_ICON[p.category] || '🛍️'}'}))">`
                : CAT_ICON[p.category]}</div>
                        <div>
                            <div class="prod-cell__name">${esc(p.name)}</div>
                            <div class="prod-cell__meta mono">${esc(p.sku)} · ${esc(p.marca)}</div>
                        </div>
                    </div>
                </td>
                <td>${CAT_LABEL[p.category]}</td>
                <td style="color:var(--gray-600);">${p.department ? esc(DEPT_LABEL[p.department] || p.department) : '—'}</td>
                <td>${p.audience ? (AUD_LABEL[p.audience] || p.audience) : '—'}</td>
                <td class="num">${p.variants.length}</td>
                <td class="num"><span class="stock-pill ${r.stock === 0 ? 'stock-pill--out' : r.stock <= 2 ? 'stock-pill--low' : ''}">${r.stock}</span></td>
                <td class="num">${money(p.cost_price)}</td>
                <td class="num">${money(p.sale_price)}</td>
                <td class="num">${money(r.valor)}</td>
                <td>${estado}</td>
                <td><span class="tipo-tag tipo-tag--${r.tipo}">${r.tipo === 'lote' ? '📦 Lote' : '🧦 Única'}</span></td>
                <td style="text-align:right;white-space:nowrap;">
                    <div class="row-actions">
                        ${Store.can('product.edit') ? `<button class="btn btn--ghost btn--sm" data-edit="${p.id}" title="Editar ficha del producto">✎</button>` : ''}
                        <button class="btn btn--ghost btn--sm" data-in="${p.id}" title="Registrar entrada">↓</button>
                        <button class="btn btn--ghost btn--sm" data-out="${p.id}" title="Registrar salida">↑</button>
                        <button class="btn btn--ghost btn--sm" data-etq="${p.id}" title="Imprimir etiqueta con código de barras">🏷</button>
                    </div>
                </td>
            </tr>`;

        if (!isOpen) return prodRow;

        const varCards = p.variants.map(v => {
            const st = Store.stockOf(v.sku);
            return `<div class="var-card">
                <div class="var-card__name">${esc(Store.variantLabel(p, v))}</div>
                <div class="var-card__sku">${esc(v.sku)}</div>
                <div class="var-card__stock" style="color:${st === 0 ? 'var(--red)' : st <= 2 ? 'var(--amber)' : 'var(--green)'}">
                    ${st} u. en stock</div>
                <div style="margin-top:7px;display:flex;gap:5px;">
                    <button class="btn btn--ghost btn--sm" style="flex:1;padding:4px 6px;font-size:.7rem;"
                        data-in="${p.id}" data-variant="${esc(v.sku)}">↓ Entrada</button>
                    <button class="btn btn--ghost btn--sm" style="flex:1;padding:4px 6px;font-size:.7rem;"
                        data-out="${p.id}" data-variant="${esc(v.sku)}">↑ Salida</button>
                </div>
            </div>`;
        }).join('');

        const attrs = Object.entries(p.attributes || {}).slice(0, 8).map(([k, v]) =>
            `<span class="attr-chip"><b>${esc(k.replace(/_/g, ' '))}:</b> ${esc(Array.isArray(v) ? v.join(', ') : String(v))}</span>`
        ).join('');

        const detail = `
            <tr class="row-detail">
                <td colspan="12">
                    <div class="detail-box">
                        <h5>Variantes (${p.variants.length})</h5>
                        <div class="var-grid">${varCards}</div>
                        <h5>Ficha técnica</h5>
                        <div class="attrs-list">${attrs || '<span class="attr-chip">Sin atributos</span>'}</div>
                        <div style="margin-top:11px;font-size:.74rem;color:var(--gray-400);">
                            Vendidos 30 días: <b style="color:var(--gray-800);">${Store.soldQty(p.id, 30)} u.</b>
                            · Condición: <b style="color:var(--gray-800);">${esc(p.condition)}</b>
                            · Etiqueta: <b style="color:var(--gray-800);">${esc(p.badge || '—')}</b>
                            ${p.style_tags && p.style_tags.length ? '· Estilo: <b style="color:var(--gray-800);">' + p.style_tags.join(' + ') + '</b>' : ''}
                        </div>
                    </div>
                </td>
            </tr>`;

        return prodRow + detail;
    }).join('');
}

/* ============================================================
   VISTA 3 — MOVIMIENTOS
   ============================================================ */
function renderMovimientos() {
    const type = $('mvType').value;
    const reason = $('mvReasonFilter').value;
    const days = $('mvDays').value ? Number($('mvDays').value) : null;

    // opciones de motivo
    const reasons = [...new Set(Store.data.movements.map(m => m.reason))].sort();
    const cur = $('mvReasonFilter').value;
    $('mvReasonFilter').innerHTML = `<option value="">Todos los motivos</option>` +
        reasons.map(r => `<option value="${esc(r)}" ${cur === r ? 'selected' : ''}>${esc(r)}</option>`).join('');

    let list = Store.movements({ type, days });
    if (reason) list = list.filter(m => m.reason === reason);

    const entradas = list.filter(m => m.type === 'entrada');
    const salidas = list.filter(m => m.type === 'salida');
    const uEnt = arr(entradas).reduce((a, m) => a + m.qty, 0);
    const uSal = arr(salidas).reduce((a, m) => a + m.qty, 0);

    $('mvKpis').innerHTML = `
        <div class="kpi kpi--green">
            <div class="kpi__label">Entradas</div>
            <div class="kpi__value">${num(uEnt)} u.</div>
            <div class="kpi__sub">${entradas.length} movimientos</div>
        </div>
        <div class="kpi kpi--red">
            <div class="kpi__label">Salidas</div>
            <div class="kpi__value">${num(uSal)} u.</div>
            <div class="kpi__sub">${salidas.length} movimientos</div>
        </div>
        <div class="kpi kpi--blue">
            <div class="kpi__label">Balance del período</div>
            <div class="kpi__value">${uEnt - uSal > 0 ? '+' : ''}${num(uEnt - uSal)}</div>
            <div class="kpi__sub">unidades netas</div>
        </div>
        <div class="kpi kpi--amber">
            <div class="kpi__label">Ventas</div>
            <div class="kpi__value">${money(salidas.filter(m => m.reason === 'Venta').reduce((a, m) => {
                const p = Store.product(m.productId);
                return a + m.qty * (p ? p.sale_price : 0);
            }, 0))}</div>
            <div class="kpi__sub">ingreso base del período</div>
        </div>`;

    $('mvCount').textContent = `${list.length} movimientos`;

    if (!list.length) {
        $('mvBody').innerHTML = `<tr><td colspan="8"><div class="empty-row">
            Sin movimientos con estos filtros.</div></td></tr>`;
        return;
    }

    const typeBadge = (m) => m.type === 'entrada'
        ? '<span class="st st--in">↓ Entrada</span>'
        : '<span class="st st--neutral" style="background:var(--red-soft);color:var(--red);">↑ Salida</span>';

    const reasonBadge = (r) => {
        const cls = r === 'Venta' ? 'st--sale' : (r === 'Merma' ? 'st--merma' : (r === 'Devolución' ? 'st--in' : 'st--neutral'));
        return `<span class="st ${cls}">${esc(r)}</span>`;
    };

    $('mvBody').innerHTML = list.slice(0, 120).map(m => {
        const p = Store.product(m.productId);
        const v = p ? p.variants.find(x => x.sku === m.variantSku) : null;
        return `<tr>
            <td style="white-space:nowrap;">${dateLong(m.date)}</td>
            <td>${typeBadge(m)}</td>
            <td>${reasonBadge(m.reason)}</td>
            <td><div class="prod-cell__name" style="font-size:.82rem;">${p ? esc(p.name) : '—'}</div>
                <div class="prod-cell__meta mono">${p ? esc(p.sku) : ''}</div></td>
            <td style="color:var(--gray-600);font-size:.8rem;">${p && v ? esc(Store.variantLabel(p, v)) : '—'}</td>
            <td class="num" style="font-weight:800;color:${m.type === 'entrada' ? 'var(--green)' : 'var(--red)'};">
                ${m.type === 'entrada' ? '+' : '−'}${m.qty}</td>
            <td class="num">${m.unitCost != null ? money(m.unitCost) : '—'}</td>
            <td class="mono">${esc(m.ref || '—')}</td>
        </tr>`;
    }).join('') + (list.length > 120
        ? `<tr><td colspan="8" style="text-align:center;color:var(--gray-400);font-size:.76rem;padding:12px;">
            Mostrando los 120 movimientos más recientes de ${list.length}.</td></tr>` : '');
}

/* ============================================================
   VISTA 4 — MÁS VENDIDOS
   ============================================================ */
function renderRanking() {
    const rows = Store.bestSellers(RANK_DAYS);
    const totalUnits = arr(rows).reduce((a, r) => a + r.units, 0);
    const totalRev = arr(rows).reduce((a, r) => a + r.revenue, 0);
    const totalCost = arr(rows).reduce((a, r) => a + r.units * r.product.cost_price, 0);
    const ticket = rows.length ? totalRev / totalUnits : 0;

    $('rankSub').textContent = RANK_DAYS === 60 ? 'Todo el historial' : `Últimos ${RANK_DAYS} días`;

    $('rankKpis').innerHTML = `
        <div class="kpi kpi--accent">
            <div class="kpi__label">Productos con venta</div>
            <div class="kpi__value">${num(rows.length)}</div>
            <div class="kpi__sub">de ${Store.data.products.length} en catálogo</div>
        </div>
        <div class="kpi kpi--blue">
            <div class="kpi__label">Unidades vendidas</div>
            <div class="kpi__value">${num(totalUnits)}</div>
            <div class="kpi__sub">${ticket ? money(ticket) + ' por unidad' : '—'}</div>
        </div>
        <div class="kpi kpi--green">
            <div class="kpi__label">Ingresos</div>
            <div class="kpi__value">${money(totalRev)}</div>
            <div class="kpi__sub">base, sin IVA</div>
        </div>
        <div class="kpi kpi--amber">
            <div class="kpi__label">Margen bruto</div>
            <div class="kpi__value">${money(totalRev - totalCost)}</div>
            <div class="kpi__sub">${totalRev ? Math.round((totalRev - totalCost) / totalRev * 100) : 0}% sobre ingresos</div>
        </div>`;

    if (!rows.length) {
        $('rankList').innerHTML = `<div class="empty-row">Sin ventas en el período.</div>`;
        $('rankBody').innerHTML = `<tr><td colspan="7"><div class="empty-row">Sin datos.</div></td></tr>`;
        $('rankCat').innerHTML = `<div class="empty-row">Sin datos.</div>`;
        return;
    }

    const max = rows[0].units;

    $('rankList').innerHTML = rows.slice(0, 12).map((r, i) => `
        <div class="rank-row">
            <div class="rank-pos ${i < 3 ? 'rank-pos--' + (i + 1) : ''}">${i + 1}</div>
            <div>
                <div class="rank-name">${esc(r.product.name)}</div>
                <div class="rank-meta">${CAT_ICON[r.product.category]} ${CAT_LABEL[r.product.category]} · ${esc(DEPT_LABEL[r.product.department])} · stock ${r.stock}</div>
                <div class="rank-bar"><div class="rank-bar__fill" style="width:${Math.round(r.units / max * 100)}%"></div></div>
            </div>
            <div class="rank-vals">
                <div class="rank-units">${r.units} u.</div>
                <div class="rank-rev">${money(r.revenue)}</div>
            </div>
        </div>`).join('');

    // Por categoría
    const byCat = {};
    rows.forEach(r => {
        const c = r.product.category;
        byCat[c] = byCat[c] || { units: 0, revenue: 0 };
        byCat[c].units += r.units;
        byCat[c].revenue += r.revenue;
    });
    const catRows = Object.entries(byCat).sort((a, b) => b[1].units - a[1].units);
    const catMax = catRows.length ? catRows[0][1].units : 1;

    $('rankCat').innerHTML = catRows.map(([c, v]) => `
        <div style="margin-bottom:13px;">
            <div style="display:flex;justify-content:space-between;font-size:.8rem;margin-bottom:5px;">
                <span style="font-weight:700;">${CAT_ICON[c]} ${CAT_LABEL[c]}</span>
                <span style="color:var(--gray-400);font-weight:650;">${v.units} u. · ${money(v.revenue)}</span>
            </div>
            <div class="rank-bar"><div class="rank-bar__fill" style="width:${Math.round(v.units / catMax * 100)}%"></div></div>
        </div>`).join('');

    $('rankBody').innerHTML = rows.map((r, i) => {
        const margen = r.revenue - r.units * r.product.cost_price;
        return `<tr>
            <td style="color:var(--gray-400);font-weight:700;">${i + 1}</td>
            <td>
                <div class="prod-cell">
                    <div class="prod-cell__ico">${CAT_ICON[r.product.category]}</div>
                    <div>
                        <div class="prod-cell__name">${esc(r.product.name)}</div>
                        <div class="prod-cell__meta mono">${esc(r.product.sku)}</div>
                    </div>
                </div>
            </td>
            <td>${CAT_LABEL[r.product.category]}</td>
            <td class="num" style="font-weight:750;">${r.units}</td>
            <td class="num">${money(r.revenue)}</td>
            <td class="num" style="color:var(--green);font-weight:650;">${money(margen)}</td>
            <td class="num">
                <span class="stock-pill ${r.stock === 0 ? 'stock-pill--out' : r.stock <= 2 ? 'stock-pill--low' : ''}">${r.stock}</span>
            </td>
        </tr>`;
    }).join('');
}

/* ============================================================
   MODAL DE MOVIMIENTO
   ============================================================ */
const REASONS = {
    entrada: ['Reabastecimiento', 'Devolución', 'Ajuste de inventario', 'Carga inicial'],
    salida: ['Venta', 'Merma', 'Ajuste de inventario', 'Transferencia']
};

function openModal(productId, variantSku, tipo) {
    MV_TIPO = tipo || 'entrada';

    $('mvProduct').innerHTML = Store.data.products
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(p => `<option value="${p.id}" ${p.id === productId ? 'selected' : ''}>${esc(p.name)} — ${CAT_LABEL[p.category]}</option>`)
        .join('');

    setTipo(MV_TIPO);
    fillVariants(variantSku);
    $('mvQty').value = 1;
    $('mvRef').value = '';
    $('mvNote').value = '';
    $('mvError').style.display = 'none';

    const p = Store.product($('mvProduct').value);
    $('mvCost').value = p ? p.cost_price.toFixed(2) : '';

    $('mvModal').classList.add('overlay--on');
    $('mvTitle').textContent = MV_TIPO === 'entrada' ? 'Registrar entrada de stock' : 'Registrar salida de stock';
}

function setTipo(tipo) {
    MV_TIPO = tipo;
    document.querySelectorAll('#mvTipo button').forEach(b => {
        b.classList.toggle('seg--on', b.dataset.tipo === tipo);
    });
    $('mvReason').innerHTML = REASONS[tipo].map(r => `<option>${r}</option>`).join('');
    $('mvCostBox').style.display = tipo === 'entrada' ? 'block' : 'none';
    $('mvTitle').textContent = tipo === 'entrada' ? 'Registrar entrada de stock' : 'Registrar salida de stock';
}

function fillVariants(preselect) {
    const p = Store.product($('mvProduct').value);
    if (!p) return;
    $('mvVariant').innerHTML = p.variants.map(v => {
        const st = Store.stockOf(v.sku);
        return `<option value="${esc(v.sku)}" ${v.sku === preselect ? 'selected' : ''}>
            ${esc(Store.variantLabel(p, v))} — ${st} u. disponibles</option>`;
    }).join('');
    updateStockNote();
}

function updateStockNote() {
    const p = Store.product($('mvProduct').value);
    const sku = $('mvVariant').value;
    if (!p) return;
    const st = Store.stockOf(sku);
    const v = p.variants.find(x => x.sku === sku);
    $('mvStock').innerHTML = st > 0
        ? `Stock actual de <b>${esc(Store.variantLabel(p, v))}</b>: <b>${st} u.</b> · Costo ${money(p.cost_price)} · Precio base ${money(p.sale_price)}`
        : `<span style="color:var(--red);font-weight:700;">Esta variante está agotada.</span> Costo ${money(p.cost_price)} · Precio base ${money(p.sale_price)}`;
}

function closeModal() {
    $('mvModal').classList.remove('overlay--on');
}

function saveMovement() {
    const productId = $('mvProduct').value;
    const variantSku = $('mvVariant').value;
    const qty = Number($('mvQty').value);
    const reason = $('mvReason').value;
    const unitCost = $('mvCost').value;
    let ref = $('mvRef').value.trim();
    const note = $('mvNote').value.trim();
    const err = $('mvError');

    if (!(qty > 0) || !Number.isInteger(qty)) {
        err.textContent = 'La cantidad debe ser un número entero mayor a 0.';
        err.style.display = 'block';
        return;
    }

    /* Referencia automática según el motivo, si no se escribió una */
    if (!ref) {
        ref = reason === 'Venta' ? 'ORD-MANUAL'
            : reason === 'Devolución' ? 'DEV-MANUAL'
            : (reason === 'Reabastecimiento' || reason === 'Carga inicial') ? 'OC-MANUAL'
            : 'AJ-MANUAL';
    }

    const res = Store.addMovement({
        productId, variantSku, type: MV_TIPO, qty, reason, unitCost, ref, note
    });

    if (!res.ok) {
        err.textContent = res.error;
        err.style.display = 'block';
        return;
    }

    closeModal();
    toast(`${MV_TIPO === 'entrada' ? 'Entrada' : 'Salida'} registrada · nuevo stock: ${res.stock} u.`);
    renderCurrent();
}

/* ============================================================
   FICHA DEL PRODUCTO — EDITAR / ELIMINAR
   ============================================================ */
let EDIT_ID = null;
let DEL_ID = null;

/* SOLO DEMO. En producción la contraseña nunca viaja al navegador:
   la valida Supabase Auth en el servidor y el borrado lo autoriza RLS
   (política DELETE solo para role = 'admin'). */
const DEMO_PASSWORD = 'admin123';

const STYLE_LABELS = { casual: 'Casual', formal: 'Formal', deportivo: 'Deportivo' };
const STYLE_CATS = ['ropa', 'calzado'];

function openEdit(productId) {
    const p = Store.product(productId);
    if (!p) return;
    if (!Store.can('product.edit')) {
        toast('Tu rol no permite editar productos', true);
        return;
    }
    EDIT_ID = productId;

    $('edTitle').textContent = p.name;
    $('edSub').textContent = `${p.sku} · ${p.variants.length} variante${p.variants.length === 1 ? '' : 's'}`;
    $('edName').value = p.name;
    $('edMarca').value = p.marca || '';

    $('edCat').innerHTML = Object.keys(CAT_LABEL).map(c =>
        `<option value="${c}" ${c === p.category ? 'selected' : ''}>${CAT_ICON[c]} ${CAT_LABEL[c]}</option>`).join('');

    $('edAud').innerHTML = Object.keys(AUD_LABEL).map(a =>
        `<option value="${a}" ${a === p.audience ? 'selected' : ''}>${AUD_LABEL[a]}</option>`).join('');

    fillEditDepts(p.category, p.department);

    $('edCond').innerHTML = ['Nuevo', 'Como nuevo', 'Usado']
        .map(c => `<option ${c === p.condition ? 'selected' : ''}>${c}</option>`).join('');

    $('edBadge').innerHTML = ['', 'Nuevo', 'Últimas unidades', 'Oferta', 'Más vendido']
        .map(b => `<option value="${b}" ${(p.badge || '') === b ? 'selected' : ''}>${b || '— Sin etiqueta —'}</option>`).join('');

    $('edActive').innerHTML = `<option value="1" ${p.active !== false ? 'selected' : ''}>Activo (visible en la tienda)</option>
                               <option value="0" ${p.active === false ? 'selected' : ''}>Inactivo (oculto)</option>`;

    $('edCost').value = p.cost_price;
    $('edPrice').value = p.sale_price;
    $('edDesc').value = p.description || '';

    renderEditStyles(p);
    renderEditAttrs(p);
    renderEditVars(p);
    refreshPricePreview();
    refreshPermsUI();

    $('edError').classList.remove('modal-error--on');
    $('editModal').classList.add('overlay--on');
    document.body.style.overflow = 'hidden';
}

function fillEditDepts(cat, selected) {
    const depts = Object.keys(DEPT_TO_CAT).filter(d => DEPT_TO_CAT[d] === cat);
    $('edDept').innerHTML = depts.map(d =>
        `<option value="${d}" ${d === selected ? 'selected' : ''}>${DEPT_LABEL[d]}</option>`).join('');
}

function renderEditStyles(p) {
    const cat = $('edCat').value;
    const wrap = $('edStyleWrap');
    if (STYLE_CATS.indexOf(cat) === -1) { wrap.style.display = 'none'; return; }
    wrap.style.display = '';
    const cur = p.style_tags || [];
    $('edStyles').innerHTML = Object.keys(STYLE_LABELS).map(k =>
        `<button type="button" class="chip-opt ${cur.indexOf(k) !== -1 ? 'chip-opt--on' : ''}" data-style="${k}">${STYLE_LABELS[k]}</button>`).join('');
}

function renderEditAttrs(p) {
    const entries = Object.entries(p.attributes || {});
    if (!entries.length) {
        $('edAttrs').innerHTML = '<div class="hint-line" style="grid-column:1/-1;">Este producto no tiene campos técnicos cargados.</div>';
        return;
    }
    $('edAttrs').innerHTML = entries.map(([k, v], i) => {
        const tipo = Array.isArray(v) ? 'array' : typeof v;
        const val = Array.isArray(v) ? v.join(', ') : String(v);
        return `<label for="edAttr${i}">${esc(k.replace(/_/g, ' '))}</label>
                <input id="edAttr${i}" data-attr="${esc(k)}" data-type="${tipo}"
                       type="${tipo === 'number' ? 'number' : 'text'}" step="any" value="${esc(val)}">`;
    }).join('');
}

function renderEditVars(p) {
    $('edVars').innerHTML = p.variants.map(v => {
        const st = Store.stockOf(v.sku);
        return `<tr>
            <td>${esc(Store.variantLabel(p, v))}</td>
            <td class="mono" style="font-size:.7rem;color:var(--gray-400);">${esc(v.sku)}</td>
            <td class="num">${st}</td>
            <td class="num"><input type="number" min="0" step="1" data-vsku="${esc(v.sku)}" value="${st}"></td>
        </tr>`;
    }).join('');
}

function refreshPricePreview() {
    const cost = Number($('edCost').value) || 0;
    const base = Number($('edPrice').value) || 0;
    const final = finalPrice(base);
    $('edFinal').value = money(final);
    const margen = base > 0 ? ((base - cost) / base * 100) : 0;
    $('edMargin').innerHTML = `Margen sobre el precio base: <b>${margen.toFixed(1)}%</b> · Precio al cliente con IVA y comisión aplicados.`;
}

function refreshPermsUI() {
    const puede = Store.can('product.delete');
    const btn = $('edDelete');
    btn.disabled = !puede;
    btn.innerHTML = puede ? '🗑 Eliminar producto' : '🔒 Solo administrador';
    $('edDangerText').textContent = puede
        ? 'Elimina el producto, sus variantes y su historial de movimientos. No se puede deshacer.'
        : 'Tu rol no tiene permiso para eliminar productos.';
}

function closeEdit() {
    $('editModal').classList.remove('overlay--on');
    document.body.style.overflow = '';
    EDIT_ID = null;
}

function saveEdit() {
    const p = Store.product(EDIT_ID);
    if (!p) return;
    const err = $('edError');
    err.classList.remove('modal-error--on');

    /* Atributos técnicos, respetando el tipo original */
    const attrs = {};
    document.querySelectorAll('#edAttrs input[data-attr]').forEach(inp => {
        const k = inp.dataset.attr;
        const raw = inp.value.trim();
        if (inp.dataset.type === 'array') {
            attrs[k] = raw ? raw.split(',').map(s => s.trim()).filter(Boolean) : [];
        } else if (inp.dataset.type === 'number') {
            attrs[k] = raw === '' ? 0 : Number(raw);
        } else if (inp.dataset.type === 'boolean') {
            attrs[k] = raw === 'true' || raw === '1';
        } else {
            attrs[k] = raw;
        }
    });

    const cat = $('edCat').value;
    const estilos = [...document.querySelectorAll('#edStyles .chip-opt--on')].map(b => b.dataset.style);

    const res = Store.updateProduct(EDIT_ID, {
        name: $('edName').value,
        marca: $('edMarca').value,
        category: cat,
        department: $('edDept').value,
        audience: $('edAud').value,
        condition: $('edCond').value,
        badge: $('edBadge').value || null,
        cost_price: $('edCost').value,
        sale_price: $('edPrice').value,
        description: $('edDesc').value,
        active: $('edActive').value === '1',
        style_tags: STYLE_CATS.indexOf(cat) !== -1 ? estilos : [],
        style_primary: STYLE_CATS.indexOf(cat) !== -1 ? (estilos[0] || null) : null,
        attributes: attrs
    });

    if (!res.ok) {
        err.textContent = res.error;
        err.classList.add('modal-error--on');
        return;
    }

    /* Ajustes de stock: cada diferencia queda como movimiento */
    let ajustes = 0, errorStock = null;
    document.querySelectorAll('#edVars input[data-vsku]').forEach(inp => {
        if (errorStock) return;
        const nuevo = Number(inp.value);
        const actual = Store.stockOf(inp.dataset.vsku);
        if (!Number.isFinite(nuevo) || nuevo < 0 || Math.round(nuevo) !== nuevo) {
            errorStock = 'El stock debe ser un entero mayor o igual a 0.';
            return;
        }
        if (nuevo === actual) return;
        const r = Store.adjustStock(EDIT_ID, inp.dataset.vsku, nuevo);
        if (!r.ok) errorStock = r.error;
        else ajustes++;
    });

    if (errorStock) {
        err.textContent = errorStock + ' La ficha se guardó; revisá el stock.';
        err.classList.add('modal-error--on');
        renderInventario();
        return;
    }

    closeEdit();
    renderCurrent();
    toast(ajustes ? `Ficha guardada · ${ajustes} ajuste(s) de stock` : 'Ficha guardada');
}

/* ---------- ELIMINAR (solo administrador) ---------- */
function openDelete(productId) {
    const p = Store.product(productId);
    if (!p) return;

    if (!Store.can('product.delete')) {
        toast('Solo un administrador puede eliminar productos', true);
        return;
    }
    DEL_ID = productId;

    const unidades = Store.stockProduct(productId);
    const movs = Store.data.movements.filter(m => m.productId === productId).length;

    $('delSku').textContent = p.sku;
    $('delWhat').innerHTML = `
        <div style="margin-bottom:6px;">Se eliminará <b>${esc(p.name)}</b> junto con todo lo asociado:</div>
        <div>• <b>${p.variants.length}</b> variante${p.variants.length === 1 ? '' : 's'}</div>
        <div>• <b>${unidades}</b> unidad${unidades === 1 ? '' : 'es'} en stock</div>
        <div>• <b>${movs}</b> movimiento${movs === 1 ? '' : 's'} de inventario</div>`;

    $('delSkuInput').value = '';
    $('delPass').value = '';
    $('delError').classList.remove('modal-error--on');
    $('delConfirm').disabled = true;

    $('delModal').classList.add('overlay--on');
    document.body.style.overflow = 'hidden';
    setTimeout(() => $('delSkuInput').focus(), 60);
}

function closeDelete() {
    $('delModal').classList.remove('overlay--on');
    document.body.style.overflow = '';
    DEL_ID = null;
}

function updateDeleteState() {
    const p = Store.product(DEL_ID);
    if (!p) return;
    const skuOk = $('delSkuInput').value.trim().toLowerCase() === p.sku.toLowerCase();
    const passOk = $('delPass').value.length > 0;
    $('delConfirm').disabled = !(skuOk && passOk);
}

function confirmDelete() {
    const p = Store.product(DEL_ID);
    if (!p) return;
    const err = $('delError');

    if ($('delSkuInput').value.trim().toLowerCase() !== p.sku.toLowerCase()) {
        err.textContent = 'El SKU no coincide con el producto.';
        err.classList.add('modal-error--on');
        return;
    }
    if ($('delPass').value !== DEMO_PASSWORD) {
        err.textContent = 'Contraseña de administrador incorrecta.';
        err.classList.add('modal-error--on');
        return;
    }

    const res = Store.deleteProduct(DEL_ID);
    if (!res.ok) {
        err.textContent = res.error;
        err.classList.add('modal-error--on');
        return;
    }

    openRows.delete(DEL_ID);
    const borrado = res.removed;
    closeDelete();
    closeEdit();
    fillFilterOptions();
    renderCurrent();
    toast(`«${borrado.name}» eliminado · ${borrado.variants} variantes`);
}

/* ============================================================
   SESIÓN Y PERMISOS (UI)
   ============================================================ */
function renderSession() {
    const s = Store.session;
    $('sessionName').textContent = s.name;
    $('sessionBox').classList.toggle('session--vend', s.role !== 'admin');
    $('roleSwitch').value = s.role;
    const nota = $('roleNote');
    if (nota) nota.style.display = s.role === 'admin' ? 'none' : 'flex';
}

/* ============================================================
   PEDIDOS — TABLERO, TABLA Y AVANCE DE ESTADO
   ============================================================ */
let ORD_SORT = { key: 'created', dir: -1 };
let ORD_FILTER = { state: '', delivery: '', q: '', cat: '', confirm: '' };
let ORD_GROUP = true;
let ORD_ABIERTOS = {};   /* estados desplegados del acordeón */
let ORD_OPEN = null;

const DELIVERY_LABEL = {
    domicilio: '🏠 Domicilio', retiro: '🏪 Punto de entrega', agencia: '🚚 Agencia',
    'retiro-punto': '🏪 Punto de entrega', punto: '🏪 Punto de entrega',
    'domicilio-c807': '🚚 Domicilio C807', c807: '🚚 Agencia C807',
    'agencia-c807': '🚚 Agencia C807', fisica: '🏍️ Entrega física', 'entrega-fisica': '🏍️ Entrega física'
};
const deliveryLabel = (k) => DELIVERY_LABEL[String(k || '').toLowerCase()] || (k ? String(k) : '—');
const ENTREGA_TIPO_LABEL = { agencia: '🚚 Agencia', fisica: '🏍️ Entrega física' };
const PAY_LABEL = { wompi: '💳 Tarjeta (Wompi)', tarjeta: '💳 Tarjeta', efectivo: '💵 Efectivo', transferencia: '💸 Transferencia' };
const PAY_STATUS_LABEL = {
    aprobado: 'aprobado', pendiente: 'pendiente', pagado: 'pagado', rechazado: 'rechazado',
    efectivo: 'se cobra al entregar', contra_entrega: 'se cobra al entregar',
    reembolsado: 'reembolsado', devuelto: 'reembolsado', parcial: 'pago parcial'
};
const payStatusLabel = (k) => PAY_STATUS_LABEL[String(k || '').toLowerCase()] || (k ? String(k) : '—');

function renderPedidos() {
    renderStageCards();
    renderFlowSummary();
    renderOrdersTable();
    renderOrdersBadge();
    renderGroupBadge();
    renderOrdStateFilter();
    renderOrdCats();
    renderOrdConf();
}

/* ============================================================
   CONFIRMADOS — el filtro que se ve arriba de la lista
   ============================================================ */
const CONFIRM_META = {
    si:       { icon: '✅', txt: 'Confirmados',    color: 'var(--green)' },
    avisado:  { icon: '⏳', txt: 'Sin confirmar',  color: 'var(--amber)' },
    no:       { icon: '❌', txt: 'No podrán',      color: 'var(--red)' },
    reagendo: { icon: '🔁', txt: 'Reagendaron',    color: 'var(--blue)' }
};

function renderOrdConf() {
    const cont = $('ordConf');
    if (!cont) return;
    const todos = arr(Store.orderList({})).filter(o => ['entregado', 'cancelado'].indexOf(o.state) === -1);
    const cuenta = k => todos.filter(o => o.confirmado === k).length;

    cont.innerHTML = Object.keys(CONFIRM_META).map(k => {
        const m = CONFIRM_META[k];
        const n = cuenta(k);
        const on = ORD_FILTER.confirm === k;
        return `<button class="chip-opt ${on ? 'chip-opt--on' : ''}" data-conf="${k}"
                    style="${on ? 'border-color:' + m.color + ';color:' + m.color : ''}">
                    ${m.icon} ${m.txt} <b>${n}</b>
                </button>`;
    }).join('') + (ORD_FILTER.confirm
        ? `<button class="chip-opt" data-conf="">✕ Quitar filtro</button>` : '');
}

/* Filtro por categoría: deja pasar el pedido si CONTIENE esa categoría */
const CATS = [
    ['ropa', 'Ropa'], ['calzado', 'Calzado'], ['accesorios', 'Accesorios'],
    ['skincare', 'Skincare'], ['maquillaje', 'Maquillaje']
];

function renderOrdCats() {
    const cont = $('ordCats');
    if (!cont) return;
    const btn = $('ordGroupBtn');
    if (btn) {
        btn.classList.toggle('on', ORD_GROUP);
        btn.textContent = ORD_GROUP ? '▤ Agrupado por estado' : '▤ Agrupar por estado';
    }
    cont.innerHTML = `<button class="ord-cat${ORD_FILTER.cat ? '' : ' on'}" data-ordcat="">Todas</button>` +
        CATS.map(([k, label]) => `<button class="ord-cat${ORD_FILTER.cat === k ? ' on' : ''}" data-ordcat="${k}">${label}</button>`).join('');
}

/* El número tiene que verse con el grupo CERRADO:
   si no, agrupar esconde el trabajo pendiente. */
function renderGroupBadge() {
    let pend = 0;
    try {
        const c = Store.orderCounts();
        pend += (c.nuevo || 0) + (c.preparacion || 0);
        pend += (Store.cancelaciones ? Store.cancelaciones().pendientes.length : 0);
        const ctg = (Store.contingencias || []).filter(x => x.estado === 'esperando_cliente').length;
        pend += ctg;

        const b = $('navRefundBadge');
        if (b) {
            const n = Store.cancelaciones ? Store.cancelaciones().pendientes.length : 0;
            b.textContent = n;
            b.style.display = n ? 'inline-block' : 'none';
        }
    } catch (e) { /* sin datos todavía */ }

    const g = $('grpNOperacion');
    if (g) {
        g.textContent = pend;
        g.hidden = pend === 0;
    }
}

function renderOrdersBadge() {
    const c = Store.orderCounts();
    const pendientes = (c.nuevo || 0) + (c.preparacion || 0) + (c.listo || 0);
    const badge = $('navOrdersBadge');
    if (!badge) return;
    badge.textContent = pendientes;
    badge.style.display = pendientes ? 'inline-block' : 'none';
}

function renderOrdStateFilter() {
    const sel = $('ordState');
    if (!sel) return;
    const cur = sel.value;
    sel.innerHTML = '<option value="">Todos los estados</option>' +
        Object.keys(ORDER_STATE_META).map(k =>
            `<option value="${k}" ${cur === k ? 'selected' : ''}>${ORDER_STATE_META[k].icon} ${ORDER_STATE_META[k].label}</option>`).join('');
    sel.value = cur;
}

function renderStageCards() {
    const c = Store.orderCounts();
    const estados = ['nuevo', 'preparacion', 'listo', 'salio', 'entregado'];
    $('stageCards').innerHTML = estados.map(k => {
        const m = ORDER_STATE_META[k];
        const activo = ORD_FILTER.state === k;
        return `<button class="stage-card stage-card--${m.color} ${activo ? 'stage-card--on' : ''}" data-stage="${k}">
            <div class="stage-card__top">
                <span class="stage-card__icon">${m.icon}</span>
                <span class="stage-card__count">${c[k] || 0}</span>
            </div>
            <div class="stage-card__label">${m.label}</div>
        </button>`;
    }).join('');
}

function renderFlowSummary() {
    const t = Store.orderTotals();
    $('flowSummary').innerHTML = `
        <div class="flow-item">
            <span class="flow-item__label">Pedidos activos</span>
            <span class="flow-item__value">${t.activos}</span>
        </div>
        <div class="flow-item">
            <span class="flow-item__label">Monto en curso</span>
            <span class="flow-item__value">${money(t.montoActivo)}</span>
        </div>
        <div class="flow-item">
            <span class="flow-item__label">Entregados</span>
            <span class="flow-item__value" style="color:var(--green);">${t.entregados}</span>
        </div>
        <div class="flow-item">
            <span class="flow-item__label">Facturado</span>
            <span class="flow-item__value">${money(t.montoEntregado)}</span>
        </div>`;
}

function renderOrdersTable() {
    let rows = Store.orderList({
        state: ORD_FILTER.state, delivery: ORD_FILTER.delivery, q: ORD_FILTER.q, cat: ORD_FILTER.cat
    });
    if (ORD_FILTER.confirm) rows = arr(rows).filter(o => o.confirmado === ORD_FILTER.confirm);

    /* Orden por encabezado */
    const k = ORD_SORT.key;
    rows.sort((a, b) => {
        let va, vb;
        if (k === 'created') { va = new Date(a.created_at); vb = new Date(b.created_at); }
        else if (k === 'reference') { va = a.reference; vb = b.reference; }
        else if (k === 'customer') { va = a.customer_name; vb = b.customer_name; }
        else if (k === 'items') { va = a.items.length; vb = b.items.length; }
        else if (k === 'total') { va = a.total; vb = b.total; }
        else if (k === 'payment') { va = a.payment_method; vb = b.payment_method; }
        else if (k === 'delivery') { va = a.delivery_type; vb = b.delivery_type; }
        else if (k === 'state') { va = ORDER_STATES.indexOf(a.state); vb = ORDER_STATES.indexOf(b.state); }
        if (va < vb) return -1 * ORD_SORT.dir;
        if (va > vb) return 1 * ORD_SORT.dir;
        return 0;
    });

    $('ordCount').textContent = `${rows.length} de ${Store.orders.length} pedidos` +
        (ORD_FILTER.state || ORD_FILTER.delivery || ORD_FILTER.q ? ' · filtros activos' : '');

    if (!rows.length) {
        const extra = (typeof REAL !== 'undefined' && REAL.fuente && REAL.fuente() === 'directo')
            ? '<br><br><b>¿Sos la administradora?</b> Iniciá sesión con tu cuenta para ver los pedidos: la base no los muestra sin sesión.'
            : '';
        $('ordBody').innerHTML = '<tr><td colspan="8" style="text-align:center;padding:34px;color:var(--gray-400);">No hay pedidos con esos filtros.' + extra + '</td></tr>';
        if ($('ordCards')) $('ordCards').innerHTML = '<div class="ord-empty">No hay pedidos con esos filtros.' + extra + '</div>';
        return;
    }

    const filaOrden = (o) => {
        const m = ORDER_STATE_META[o.state];
        if (o.state === 'espera-pago') {
        toast('⏳ Este pedido espera el pago en Wompi: no se alista hasta que el pago se confirme.', true);
        return;
    }

    const next = Store.orderNext(o);
        const puede = Store.can('order.advance');
        const itemsTxt = o.items.map(i => `${i.icon || '📦'} ${i.name}`).join('<br>');
        const nItems = arr(o.items).reduce((a, i) => a + i.qty, 0);

        return `<tr class="row-ord" data-ord="${o.id}">
            <td>
                <div class="ord-ref">${esc(o.reference)}${(o.contingencia_marca || o.etiqueta_desactualizada) ? ' <span class="ord-ref-alerta" title="' + (o.contingencia_marca ? 'Va con contingencia ' + o.contingencia_marca.nivel + ' · descuento $' + Number(o.contingencia_marca.descuento || 0).toFixed(2) + (o.contingencia_marca.destino ? ' · pieza a ' + o.contingencia_marca.destino : '') : 'El monto cambió por una contingencia: reimprimí la etiqueta') + '">⚠</span>' : ''}</div>
                <div class="ord-date">${fmtDate(o.created_at)}</div>
            </td>
            <td>
                <div class="ord-client">${esc(o.customer_name)}</div>
                <div class="ord-meta">📱 ${esc(o.customer_phone)} · ${esc(o.customer_city)}</div>
            </td>
            <td>
                <div class="ord-items">${itemsTxt}</div>
                <div class="ord-meta">${nItems} unidad${nItems === 1 ? '' : 'es'}</div>
                ${o.contingencia_marca ? `<div class="ord-meta" style="color:#c2410c;font-weight:700">⚠ Se entrega con contingencia ${o.contingencia_marca.nivel}${o.contingencia_marca.descuento ? ' · −$' + Number(o.contingencia_marca.descuento).toFixed(2) : ''}</div>` : ''}
            </td>
            <td class="num" style="font-weight:750;">${money(o.total)}</td>
            <td>
                <span class="pay-badge pay-badge--${o.payment_status}">${PAY_LABEL[o.payment_method] || o.payment_method}</span>
                <div class="ord-meta">${PAY_STATUS_LABEL[o.payment_status] || o.payment_status}</div>
            </td>
            <td>
                <div>${DELIVERY_LABEL[o.delivery_type] || o.delivery_type}</div>
                ${o.entrega_tipo && o.entrega_tipo !== 'agencia' ? `<div class="ord-meta">${ENTREGA_TIPO_LABEL[o.entrega_tipo]}</div>` : ''}
                ${o.agency ? `<div class="ord-meta">${esc(o.agency)}</div>` : ''}
            </td>
            <td><span class="ord-state ord-state--${m.color}">${m.icon} ${m.label}</span>
                ${o.state === 'cancelado' && o.cancel_motivo ? `<div class="ord-meta ord-motivo">${esc((Store.CANCEL_MOTIVOS[o.cancel_motivo] || {}).label || o.cancel_motivo)}</div>` : ''}
            </td>
            <td style="text-align:right;white-space:nowrap;">
                <div class="ord-acc">
                ${(() => {
                    if (!puede) return `<button class="btn btn--ghost btn--sm" data-lock="1" title="Solo el administrador">🔒</button>`;
                    if (o.state === 'nuevo' || o.state === 'preparacion') {
                        return `<button class="btn btn--primary btn--sm" data-pack="${o.id}" title="Embalar y generar etiqueta">📦 Embalar</button>`;
                    }
                    if (o.state === 'salio') {
                        return `<a class="ord-reparto" href="entregas.html" target="_blank" title="La entrega se marca en el panel de reparto">🚚 En reparto · se marca allá</a>`;
                    }
                    if (next) {
                        return `<button class="btn btn--primary btn--sm ord-adv" data-adv="${o.id}" title="${next.label}">${next.icon} ${next.label}</button>`;
                    }
                    return `<span style="color:var(--green);font-weight:800;">✔</span>`;
                })()}
                ${(() => {
                    if (!puede || o.state === 'cancelado') return '';
                    const real = (typeof REAL !== 'undefined' && REAL.fuente && REAL.fuente() === 'directo');
                    if (o.state === 'contingencia') {
                        return real
                            ? `<span class="ord-acc__mini" style="cursor:default" title="Se resuelve con la respuesta de la clienta o cuando repongamos">⚠ en contingencia</span>`
                            : `<button class="ord-acc__mini" data-ctgback="${o.id}" title="Devolver el pedido a su etapa anterior">↩ volver al flujo</button>`;
                    }
                    return `<button class="ord-acc__mini" data-ctg="${o.id}" title="Enviar este pedido a contingencias">⚠ contingencia</button>`;
                })()}
                </div>
            </td>
        </tr>`;
    };

    /* ---------- Agrupado por estado (o lista plana) ----------
       Agrupar por CATEGORÍA no funciona: un pedido puede tener dos y
       aparecería dos veces. Por estado sí: cada pedido tiene uno solo. */
    const agrupado = ORD_GROUP && !ORD_FILTER.state;
    if (agrupado) {
        /* Acordeón: los 5 estados siempre visibles con su conteo;
           los pedidos aparecen al abrir el estado. */
        const html = [];
        let abiertos = 0;
        const orden = ['nuevo', 'preparacion', 'listo', 'salio', 'entregado', 'cancelado', 'contingencia'];
        orden.forEach(st => {
            const grupo = rows.filter(o => o.state === st);
            if (!grupo.length) return;
            const meta = ORDER_STATE_META[st] || { icon: '', label: st };
            const monto = arr(grupo).reduce((x, o) => x + (Number(o.total) || 0), 0);
            const abierto = !!ORD_ABIERTOS[st];
            if (abierto) abiertos++;
            html.push(`<tr class="ord-grp ${abierto ? 'ord-grp--on' : ''}" data-ordgrp="${st}">
                <td colspan="8">
                    <span class="ord-grp__arrow">${abierto ? '▾' : '▸'}</span>
                    <span class="ord-grp__t">${meta.icon} ${meta.label}</span>
                    <span class="ord-grp__n">${grupo.length} pedido${grupo.length === 1 ? '' : 's'}</span>
                    <span class="ord-grp__m">${money(monto)}</span>
                </td>
            </tr>`);
            if (abierto) grupo.forEach(o => html.push(filaOrden(o)));
        });
        if (!abiertos) {
            html.push(`<tr class="ord-grp-hint"><td colspan="8">Tocá un estado para ver los pedidos y los clientes.</td></tr>`);
        }
        $('ordBody').innerHTML = html.join('');
    } else {
        $('ordBody').innerHTML = rows.map(filaOrden).join('');
    }


    /* ---------- Tarjetas para el teléfono ----------
       En pantalla chica la tabla no se lee: cada pedido pasa a ser
       una tarjeta con los datos que importan y el botón grande. */
    if ($('ordCards')) {
        $('ordCards').innerHTML = rows.map(o => {
            const m = ORDER_STATE_META[o.state];
            const next = Store.orderNext(o);
            const puede = Store.can('order.advance');
            const nItems = arr(o.items).reduce((a, i) => a + i.qty, 0);
            const embalable = o.state === 'nuevo' || o.state === 'preparacion';

            let accion = '';
            if (!puede) {
                accion = `<button class="ord-card__btn ord-card__btn--lock" data-lock="1">🔒 Solo el administrador</button>`;
            } else if (embalable) {
                accion = `<button class="ord-card__btn" data-pack="${o.id}">📦 Embalar y etiqueta</button>`;
            } else if (o.state === 'salio') {
                accion = `<a class="ord-card__btn ord-card__btn--espera" href="entregas.html" target="_blank">🚚 En reparto · se marca allá</a>`;
            } else if (next) {
                accion = `<button class="ord-card__btn" data-adv="${o.id}">${next.icon} ${next.label}</button>`;
            }

            return `<div class="ord-card" data-ord="${o.id}">
                <div class="ord-card__top">
                    <span class="ord-state ord-state--${m.color}">${m.icon} ${m.label}</span>
                    <span class="ord-card__total">${money(o.total)}</span>
                </div>
                <div class="ord-card__name">${o.contingencia_marca ? '⚠ ' : ''}${esc(o.customer_name)}</div>
                <div class="ord-card__meta">${esc(o.reference)} · ${fmtDate(o.created_at)}${o.contingencia_marca ? ' · <b style="color:#c2410c">con contingencia ' + o.contingencia_marca.nivel + '</b>' : ''}</div>
                <div class="ord-card__meta">📱 ${esc(o.customer_phone)} · ${esc(o.customer_city)}</div>
                <div class="ord-card__row">
                    <span>${PAY_LABEL[o.payment_method] || ''} · ${PAY_STATUS_LABEL[o.payment_status] || ''}</span>
                    <span>${nItems} art. · ${DELIVERY_LABEL[o.delivery_type] || ''}</span>
                </div>
                ${accion}
                ${(puede && o.state !== 'cancelado') ? (o.state === 'contingencia'
                    ? `<button class="ord-card__link" data-ctgback="${o.id}">↩ volver al flujo</button>`
                    : `<button class="ord-card__link ord-card__link--warn" data-ctg="${o.id}">⚠ enviar a contingencias</button>`) : ''}
            </div>`;
        }).join('');
    }
}

/* ---------- Embalar: un clic = listo + código + etiqueta ---------- */
function doPack(id) {
    const res = Store.packOrder(id);
    if (!res.ok) { toast(res.error, true); return null; }
    renderPedidos();
    if (ORD_OPEN === id) renderOrderDetail(id);
    const extra = res.assign ? ` · ${res.assign.stop.place} ${res.assign.slot}` : '';
    const ins = res.insumos && res.insumos.salida && res.insumos.salida.length
        ? ` · bolsa ${res.insumos.talla === 'grande' ? 'grande' : 'pequeña'} + etiqueta`
        : '';
    toast(`📦 Embalado ${res.order.reference}${extra}${ins}`);
    sincronizarEstado(res.order);
    if (res.order.token) abrirEtiqueta(res.order.id);
    return res.order;
}

function abrirEtiqueta(id) {
    const _o = Store.order(id);
    if (_o && _o.etiqueta_desactualizada) {
        _o.etiqueta_desactualizada = false;
        Store.saveOrders(true);
        renderPedidos();
    }
    const w = window.open('etiqueta.html?o=' + encodeURIComponent(id), '_blank');
    if (!w) toast('El navegador bloqueó la pestaña de la etiqueta. Permití las ventanas emergentes.', true);
    return w;
}

/* ---------- Avanzar estado ---------- */
/* ============================================================
   SINCRONIZAR EL ESTADO CON LA BASE
   El panel movía el pedido solo en su memoria; la clienta seguía
   viendo el estado viejo en "Mis pedidos". Esto lo escribe de verdad.
   ============================================================ */
const ESTADO_A_BASE = {
    nuevo: { orden: 'nuevo', despacho: 'pendiente-preparacion' },
    preparacion: { orden: 'preparando', despacho: 'pendiente-preparacion' },
    listo: { orden: 'listo', despacho: 'preparado' },
    salio: { orden: 'salio', despacho: 'salio' },
    entregado: { orden: 'entregado', despacho: 'entregado' },
    cancelado: { orden: 'cancelado', despacho: 'cancelado' }
};

/* Aviso automático cuando el paquete se marca como entregado */
async function avisarEntregado(o) {
    try {
        const tel = String(o.customer_phone || '').replace(/\D/g, '');
        if (!tel) return;
        const token = await REAL.token();
        await fetch(REAL.SB_URL + '/functions/v1/wa-enviar', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                apikey: REAL.SB_ANON,
                Authorization: 'Bearer ' + (token || REAL.SB_ANON),
            },
            body: JSON.stringify({
                to: tel,
                texto: '¡Tu paquete fue entregado! 🎉\n\nMuchas gracias por comprar en *Baratuss*, te esperamos pronto 💛',
            }),
        });
    } catch (e) { /* no rompe el cambio de estado */ }
}

async function sincronizarEstado(o) {
    if (!o || typeof REAL === 'undefined' || !REAL.fuente || REAL.fuente() !== 'directo') return;
    const map = ESTADO_A_BASE[o.state];
    if (!map) return;
    try {
        await REAL.escribir('PATCH', 'orders?reference=eq.' + encodeURIComponent(o.reference),
            { status: map.orden, updated_at: new Date().toISOString() });
        await REAL.escribir('PATCH', 'despachos?order_reference=eq.' + encodeURIComponent(o.reference),
            { estado_logistico: map.despacho, updated_at: new Date().toISOString() });
        if (o.state === 'entregado') await avisarEntregado(o);
        const fila = $('ordHistorial');
        if (fila) { /* se refresca al volver a abrir el detalle */ }
    } catch (e) {
        toast('No se pudo guardar el estado en la base: ' + e.message, true);
    }
}

/* Toda transición de estado (avanzar, sale a entrega, cancelar, corregir)
   pasa por el Store: se envuelve UNA vez para que siempre quede en la base. */
(function envolverStore() {
    if (typeof Store === 'undefined' || Store.__sync) return;
    const _adv = Store.advanceOrder;
    Store.advanceOrder = function (id, opts) {
        const r = _adv.apply(Store, arguments);
        if (r && r.ok) sincronizarEstado(Store.order(id));
        return r;
    };
    const _can = Store.cancelOrder;
    if (typeof _can === 'function') {
        Store.cancelOrder = function (id) {
            const r = _can.apply(Store, arguments);
            if (r && r.ok !== false) sincronizarEstado(Store.order(id));
            return r;
        };
    }
    Store.__sync = true;
})();

function advanceOrder(id, opts) {
    const o = Store.order(id);
    if (!o) return;

    if (!Store.can('order.advance')) {
        toast('Solo un administrador puede cambiar el estado de un pedido', true);
        return;
    }

    const next = Store.orderNext(o);

    /* 'Sale a entrega' pide elegir agencia o física */
    if (next && next.to === 'salio' && !(opts && opts.delivery_type)) {
        openShip(id);
        return;
    }

    const res = Store.advanceOrder(id, opts || {});
    if (!res.ok) { toast(res.error, true); return; }

    const meta = ORDER_STATE_META[res.to];
    toast(`${o.reference} → ${meta.icon} ${meta.label}`);
    renderPedidos();
    if (ORD_OPEN === id) renderOrderDetail(id);
    renderSession();
}

/* ---------- Modal: sale a entrega ---------- */
let SHIP_ID = null;
let SHIP_TIPO = null;

function openShip(id) {
    const o = Store.order(id);
    if (!o) return;
    SHIP_ID = id;
    SHIP_TIPO = null;
    $('shipSub').textContent = `${o.reference} · ${o.customer_name}`;
    document.querySelectorAll('#shipOptions .ship-opt').forEach(b => b.classList.remove('ship-opt--on'));
    $('shipAgencyWrap').style.display = 'none';
    $('shipNote').value = '';
    $('shipConfirm').disabled = true;
    $('shipModal').classList.add('overlay--on');
}

function closeShip() {
    $('shipModal').classList.remove('overlay--on');
    SHIP_ID = null;
    SHIP_TIPO = null;
}

function confirmShip() {
    if (!SHIP_ID || !SHIP_TIPO) return;
    const agency = SHIP_TIPO === 'agencia' ? $('shipAgency').value : null;
    const note = $('shipNote').value.trim();
    const id = SHIP_ID;
    const o = Store.order(id);

    const res = Store.advanceOrder(id, { to: 'salio', delivery_type: SHIP_TIPO, note });
    if (!res.ok) { toast(res.error, true); return; }

    if (agency) { o.agency = agency; Store.saveOrders(); }

    closeShip();
    toast(`${o.reference} → 🚚 Sale a entrega${agency ? ' · ' + agency : ''}`);
    renderPedidos();
    if (ORD_OPEN === id) renderOrderDetail(id);
}

/* ---------- Modal: cancelar ---------- */
let CANCEL_ID = null;

function openCancel(id) {
    const o = Store.order(id);
    if (!o) return;
    if (!Store.can('order.advance')) {
        toast('Solo un administrador puede cancelar pedidos', true);
        return;
    }
    CANCEL_ID = id;
    $('cancelWhat').innerHTML = `
        <div style="margin-bottom:6px;"><b>${esc(o.reference)}</b> — ${esc(o.customer_name)}</div>
        <div>• Estado actual: <b>${ORDER_STATE_META[o.state].label}</b></div>
        <div>• ${o.items.length} producto${o.items.length === 1 ? '' : 's'} · ${money(o.total)}</div>`;
    $('cancelReason').value = 'se_arrepintio';
    if ($('cancelNote')) $('cancelNote').value = '';
    $('cancelModal').classList.add('overlay--on');
}

function closeCancel() {
    $('cancelModal').classList.remove('overlay--on');
    CANCEL_ID = null;
}

function confirmCancel() {
    if (!CANCEL_ID) return;
    const motivo = $('cancelReason').value;
    const nota = $('cancelNote') ? $('cancelNote').value.trim() : '';
    const res = Store.cancelOrder(CANCEL_ID, { motivo, nota });
    if (!res.ok) { toast(res.error, true); return; }
    const o = res.order;
    const etiqueta = (Store.CANCEL_MOTIVOS[motivo] || {}).label || motivo;
    closeCancel();
    closeOrderDetail();
    toast(`${o.reference} cancelado · ${etiqueta}`);
    renderPedidos();
    if (typeof Analisis !== 'undefined' && VIEW === 'analisis') Analisis.render();
}

/* ---------- Devolución (solo sobre pedidos entregados) ---------- */
let DEV_ID = null;

function openDevolucion(id) {
    const o = Store.order(id);
    if (!o) return;
    if (o.state !== 'entregado') { toast('Solo se devuelve un pedido entregado', true); return; }
    if ((Store.reembolsos || []).some(d => d.pedido_id === o.id)) { toast('Ese pedido ya tiene una devolución', true); return; }
    DEV_ID = id;
    $('devWhat').innerHTML = `
        <div style="margin-bottom:6px;"><b>${esc(o.reference)}</b> — ${esc(o.customer_name)}</div>
        <div>• Entregado el ${(o.delivered_at || o.created_at).slice(0, 10)}</div>
        <div>• ${esc((o.items[0] || {}).name || '')} · ${money(o.total)}</div>`;
    $('devMonto').value = Number(o.total).toFixed(2);
    $('devModal').classList.add('overlay--on');
}

function closeDevolucion() {
    $('devModal').classList.remove('overlay--on');
    DEV_ID = null;
}

function confirmDevolucion() {
    if (!DEV_ID) return;
    const res = Store.registrarDevolucion(DEV_ID, {
        motivo: $('devMotivo').value,
        destino: $('devDestino').value,
        resolucion: $('devResolucion').value,
        monto: Number($('devMonto').value) || 0
    });
    if (!res.ok) { toast(res.error, true); return; }
    const d = res.devolucion;
    closeDevolucion();
    closeOrderDetail();
    toast(`Devolución registrada · ${money(d.monto)}`);
    renderPedidos();
    if (typeof Analisis !== 'undefined' && VIEW === 'analisis') Analisis.render();
}

/* ---------- Detalle del pedido ---------- */
function openOrderDetail(id) {
    ORD_OPEN = id;
    $('ordModal').classList.add('overlay--on');
    document.body.style.overflow = 'hidden';
    renderOrderDetail(id);
}

function closeOrderDetail() {
    $('ordModal').classList.remove('overlay--on');
    document.body.style.overflow = '';
    ORD_OPEN = null;
}

function renderOrderDetail(id) {
    const o = Store.order(id);
    if (!o) { closeOrderDetail(); return; }

    const m = ORDER_STATE_META[o.state];

    $('ordTitle').textContent = o.reference;
    $('ordSub').textContent = `${o.customer_name} · ${fmtDate(o.created_at)}`;

    /* Banner de estado */
    $('ordBanner').className = 'ord-state-banner ord-state-banner--' + m.color;
    $('ordBanner').innerHTML = `
        <div class="ord-state-banner__icon">${m.icon}</div>
        <div>
            <div class="ord-state-banner__label">${m.label}</div>
            <div class="ord-state-banner__hint">${stateHint(o)}</div>
        </div>`;

    /* Línea de tiempo */
    $('ordTimeline').innerHTML = renderTimeline(o);

    /* Historial real del paquete (avisos, contingencias, cambios) */
    if ($('ordHistorial')) {
        const h = Array.isArray(o.history) ? o.history : [];
        $('ordHistorial').innerHTML = h.length
            ? h.map(ev => `
                <div style="display:flex;gap:10px;align-items:flex-start;padding:7px 0;border-bottom:1px dashed var(--border,#eee)">
                    <div style="font-size:16px;line-height:1.2">${ev.icono || '•'}</div>
                    <div style="flex:1;min-width:0">
                        <div style="font-weight:700;font-size:13px">${esc(ev.titulo || '')}</div>
                        ${ev.detalle ? `<div style="font-size:12px;color:var(--muted-fg,#777)">${esc(ev.detalle)}</div>` : ''}
                    </div>
                    <div style="font-size:11px;color:var(--muted-fg,#888);white-space:nowrap">${ev.fecha ? fmtDate(ev.fecha) : ''}</div>
                </div>`).join('')
            : '<div class="muted" style="padding:8px 0">Sin movimientos registrados todavía.</div>';
    }

    /* Productos */
    $('ordItems').innerHTML = o.items.map(i => `
        <div class="ord-item">
            <div class="ord-item__ico">${i.icon || '📦'}</div>
            <div class="ord-item__main">
                <div class="ord-item__name">${esc(i.name)}</div>
                <div class="ord-item__var">${esc(i.variant || '')} · ${esc(i.sku || '')}</div>
            </div>
            <div class="ord-item__qty">×${i.qty}</div>
            <div class="ord-item__price">${money(i.unit_final * i.qty)}</div>
        </div>`).join('');

    $('ordTotals').innerHTML = `
        <div class="ord-total-row"><span>Subtotal</span><span>${money(o.subtotal)}</span></div>
        <div class="ord-total-row"><span>${deliveryLabel(o.delivery_type)} — ${o.delivery_fee ? money(o.delivery_fee) : 'Gratis'}</span><span></span></div>
        <div class="ord-total-row ord-total-row--big"><span>Total</span><span>${money(o.total)}</span></div>`;

    /* Cliente */
    $('ordCustomer').innerHTML = `
        <div class="ord-kv"><span>Cliente</span><b>${esc(o.customer_name)}</b></div>
        <div class="ord-kv"><span>Teléfono</span><b>${esc(o.customer_phone)}</b></div>
        <div class="ord-kv"><span>Entrega</span><b>${deliveryLabel(o.delivery_type)}</b></div>
        <div class="ord-kv"><span>Destino</span><b>${[o.customer_address, o.customer_city].filter(Boolean).map(esc).join(', ') || esc(o.delivery_point || '—')}</b></div>
        ${(o.stop_date || o.fecha_programada) ? `<div class="ord-kv"><span>Día agendado</span><b>${esc(String(o.stop_date || o.fecha_programada).slice(0, 10))}</b></div>` : ''}
        ${o.entrega_tipo ? `<div class="ord-kv"><span>Forma de salida</span><b>${ENTREGA_TIPO_LABEL[o.entrega_tipo]}</b></div>` : ''}
        ${o.agency ? `<div class="ord-kv"><span>Agencia</span><b>${esc(o.agency)}</b></div>` : ''}
        <div class="ord-kv"><span>Pago</span><b>${PAY_LABEL[o.payment_method] || (o.payment_method ? esc(o.payment_method) : '—')} · ${payStatusLabel(o.payment_status)}</b></div>
        ${o.token ? `<div class="ord-kv"><span>Código del paquete</span><b style="font-family:Consolas,monospace;letter-spacing:1px">${o.token}</b></div>` : ''}
        ${o.stop_id && Store.stop(o.stop_id) ? `<div class="ord-kv"><span>Parada</span><b>${esc(Store.stop(o.stop_id).place)} · ${o.slot || ''}</b></div>` : ''}
        ${o.agency_guide ? `<div class="ord-kv"><span>Guía C807</span><b>${esc(o.agency_guide)}</b></div>` : ''}
        ${o.delivered_at ? `<div class="ord-kv"><span>Entregado</span><b>${fmtDateTime(o.delivered_at)} · ${o.delivered_via === 'escaneo' ? 'escaneo en parada' : 'API C807'}</b></div>` : ''}
        ${o.no_show ? `<div class="ord-kv"><span>No show</span><b style="color:#b45309">×${o.no_show} · ${esc(o.no_show_reason || '')}</b></div>` : ''}`;

    /* Historial */
    const hist = (o.cambios || []).slice().reverse();
    const etiquetaEstado = (k) => (ORDER_STATE_META[k] ? ORDER_STATE_META[k].label : (k || '—'));
    $('ordHistory').innerHTML = hist.length
        ? hist.map(h => {
            const txt = (!h.from || h.from === h.to)
                ? `<b>${etiquetaEstado(h.to)}</b>`
                : `${etiquetaEstado(h.from)} → <b>${etiquetaEstado(h.to)}</b>`;
            const meta = [fmtDateTime(h.date), h.user, h.note].filter(Boolean).map(esc).join(' · ');
            return `<div class="ord-hist">
            <div class="ord-hist__dot" style="background:${stateColor(h.to)}"></div>
            <div>
                <div class="ord-hist__txt">${txt}</div>
                <div class="ord-hist__meta">${meta}</div>
            </div>
        </div>`;
        }).join('')
        : '<div class="hint-line">Todavía no hay cambios registrados.</div>';

    /* Pie de acciones */
    renderOrderActions(o);
    $('ordError').classList.remove('modal-error--on');
}

/* Eliminar un pedido (solo pruebas): devuelve la pieza al stock y lo borra de la base */
async function eliminarPedido(id) {
    const o = Store.order(id);
    if (!o) return;
    if (!Store.can('order.advance')) { toast('Solo la administradora puede eliminar pedidos', true); return; }

    const ok = confirm(
        '¿Eliminar el pedido ' + o.reference + '?\n\n' +
        '• Se borra de la base y de la lista\n' +
        '• La pieza vuelve al stock\n' +
        '• Se borran su despacho y sus contingencias\n\n' +
        'No se puede deshacer. Usalo solo con pedidos de prueba.'
    );
    if (!ok) return;

    const ref = o.reference;
    try {
        /* El stock lo devuelve la base al borrar la fila del pedido
           (disparador liberar_turno_pedido): no se devuelve acá para no duplicar. */
        await REAL.escribir('DELETE', 'incidencias_entrega?order_reference=eq.' + encodeURIComponent(ref));
        await REAL.escribir('DELETE', 'despachos?order_reference=eq.' + encodeURIComponent(ref));
        await REAL.escribir('DELETE', 'orders?reference=eq.' + encodeURIComponent(ref));

        Store.orders = (Store.orders || []).filter(x => x.reference !== ref);
        try { Store.saveOrders && Store.saveOrders(true); } catch (e) { }

        if (typeof closeOrderDetail === 'function') closeOrderDetail();
        renderPedidos();
        renderSession();
        toast('🗑 Pedido ' + ref + ' eliminado · pieza devuelta al stock');
    } catch (e) {
        toast('No se pudo eliminar: ' + e.message, true);
    }
}

/* Reimprimir etiqueta: sirve en cualquier estado del pedido */
document.addEventListener('click', (ev) => {
    const b = ev.target.closest && ev.target.closest('[data-eti]');
    if (!b) return;
    ev.preventDefault();
    ev.stopPropagation();
    const w = window.open('etiqueta.html?o=' + encodeURIComponent(b.getAttribute('data-eti')), '_blank');
    if (!w) toast('Permití las ventanas emergentes para abrir la etiqueta', true);
}, true);

document.addEventListener('click', (ev) => {
    const ch = ev.target.closest && ev.target.closest('[data-conf]');
    if (ch && $('ordConf') && $('ordConf').contains(ch)) {
        const v = ch.getAttribute('data-conf');
        ORD_FILTER.confirm = (ORD_FILTER.confirm === v) ? '' : v;
        renderPedidos();
        return;
    }
    const g = ev.target.closest && ev.target.closest('[data-goto-conf]');
    if (g && !$('ordConf')?.contains(g)) {
        ORD_FILTER.confirm = g.getAttribute('data-goto-conf');
        showView('pedidos');
        return;
    }
}, true);

document.addEventListener('click', (ev) => {
    const b = ev.target.closest && ev.target.closest('[data-delord]');
    if (!b) return;
    ev.stopPropagation();
    ev.preventDefault();
    eliminarPedido(b.getAttribute('data-delord'));
}, true);

function stateColor(st) {
    const c = (ORDER_STATE_META[st] || {}).color;
    return c === 'yellow' ? '#f1c40f' : c === 'blue' ? '#3498db' : c === 'green' ? '#27ae60'
        : c === 'cyan' ? '#17a2b8' : c === 'dark' ? '#2c3e50' : '#e74c3c';
}

function stateHint(o) {
    switch (o.state) {
        case 'nuevo': return 'Pedido recibido. Confirmá y empezá la preparación.';
        case 'preparacion': return 'Los productos se están alistando.';
        case 'listo': return 'Empacado y listo. Definí cómo sale.';
        case 'salio': return o.entrega_tipo === 'agencia'
            ? `En camino por agencia${o.agency ? ' · ' + o.agency : ''}.`
            : 'En camino con el motorista.';
        case 'entregado': return 'Ciclo completado.';
        case 'pendiente': return 'En espera por contingencia.';
        case 'cancelado': return 'El pedido salió del flujo.';
        default: return '';
    }
}

function renderTimeline(o) {
    const idxActual = ORDER_STATES.indexOf(o.state);
    const fueraDeFlujo = ['cancelado', 'pendiente'].indexOf(o.state) !== -1;
    return `<div class="tl">${ORDER_STATES.map((st, i) => {
        const m = ORDER_STATE_META[st];
        const hecho = !fueraDeFlujo && i < idxActual;
        const actual = !fueraDeFlujo && i === idxActual;
        const cls = hecho ? 'tl__step--done' : actual ? 'tl__step--now' : 'tl__step--next';
        return `<div class="tl__step ${cls}">
            <div class="tl__dot">${hecho ? '✓' : m.icon}</div>
            <div class="tl__label">${m.label}</div>
        </div>`;
    }).join('')}</div>`;
}

function renderOrderActions(o) {
    const puede = Store.can('order.advance');
    const next = Store.orderNext(o);
    const prev = Store.orderPrevious(o);
    const cerrado = ['entregado', 'cancelado'].indexOf(o.state) !== -1;
    const piezas = [];

    if (!puede) {
        piezas.push('<span class="hint-line" style="margin:0;margin-right:auto;">🔒 Solo el administrador puede cambiar el estado</span>');
        piezas.push(`<button class="btn btn--ghost btn--sm" data-eti="${o.id}" title="Reimprimir la etiqueta del paquete (se perdió, se mojó)">🖨 Etiqueta</button>`);
        piezas.push('<button class="btn btn--ghost" id="ordBtnClose">Cerrar</button>');
    } else {
        if (prev && !cerrado) {
            piezas.push(`<button class="btn btn--ghost btn--sm" data-back="${o.id}" title="Corregir: volver a ${prev.meta.label}">↩ ${prev.meta.label}</button>`);
        }
        if (!cerrado) {
            piezas.push(`<button class="btn btn--ghost btn--sm" data-cancelord="${o.id}">✕ Cancelar pedido</button>`);
        }
        if (o.state === 'entregado') {
            piezas.push(`<button class="btn btn--ghost btn--sm" data-devord="${o.id}" title="Registrar devolución de la pieza">📦 Devolver</button>`);
        }
        piezas.push(`<button class="btn btn--ghost btn--sm" data-delord="${o.id}" title="Borrar un pedido de prueba (devuelve la pieza al stock)" style="color:#b9453a">🗑 Eliminar</button>`);
        piezas.push('<div class="topbar__spacer"></div>');
        if (Store.can('order.advance') && o.state !== 'cancelado' && o.state !== 'contingencia') {
            piezas.push(`<button class="btn btn--ghost btn--sm" id="btnCtgDesdePedido" data-ord="${o.id}" title="El producto tuvo un problema">⚠ Contingencia</button>`);
        }
        piezas.push('<button class="btn btn--ghost" id="ordBtnClose">Cerrar</button>');

        /* Embalar reemplaza el avance a 'listo': un clic hace las dos cosas */
        const embalable = o.state === 'nuevo' || o.state === 'preparacion';

        if (o.token) {
            piezas.push(`<button class="btn btn--ghost btn--sm" data-label="${o.id}" title="Ver o reimprimir la etiqueta">🏷 Etiqueta</button>`);
        }
        if (embalable) {
            if (o.state === 'nuevo') {
                piezas.push(`<button class="btn btn--ghost btn--sm" data-adv="${o.id}">🔨 En preparación</button>`);
            }
            const tallaSug = (typeof Insumos !== 'undefined') ? Insumos.tallaBolsa(o) : 'pequena';
            const tallaSel = o.bolsa_talla || 'auto';
            piezas.push(`<div class="bolsa-pick">
                <label>🛍️ Bolsa</label>
                <select data-bolsa="${o.id}">
                    <option value="auto" ${tallaSel === 'auto' ? 'selected' : ''}>Automática (${tallaSug === 'grande' ? 'grande' : 'pequeña'})</option>
                    <option value="pequena" ${tallaSel === 'pequena' ? 'selected' : ''}>Pequeña</option>
                    <option value="grande" ${tallaSel === 'grande' ? 'selected' : ''}>Grande</option>
                </select>
            </div>`);
            piezas.push(`<button class="btn btn--primary" data-pack="${o.id}">📦 Embalar y etiqueta</button>`);
        } else if (o.state === 'salio' && !cerrado) {
            piezas.push(`<a class="btn btn--ghost" href="entregas.html" target="_blank">🚚 En reparto · la entrega se marca allá</a>`);
        } else if (next && !cerrado) {
            piezas.push(`<button class="btn btn--primary" data-adv="${o.id}">${next.icon} ${next.label}</button>`);
        }
    }
    $('ordFoot').innerHTML = piezas.join('');
}

/* Talla de bolsa elegida a mano para un pedido */
document.addEventListener('change', (e) => {
    const sel = e.target.closest('[data-bolsa]');
    if (!sel) return;
    const o = Store.order(sel.dataset.bolsa);
    if (!o) return;
    o.bolsa_talla = sel.value === 'auto' ? null : sel.value;
    Store.saveOrders(true);
    toast('Bolsa: ' + (sel.value === 'auto' ? 'automática' : sel.value));
});

function bind() {

    /* Cajón lateral en el teléfono */
    const burger = $('sideToggle');
    const scrim = $('sideScrim');
    if (burger) burger.addEventListener('click', () => document.documentElement.classList.toggle('side--abierto'));
    if (scrim) scrim.addEventListener('click', () => document.documentElement.classList.remove('side--abierto'));

    /* Tema claro / oscuro — sólo el panel de administración */
    const btnTema = $('btnTema');
    const pintarTema = () => {
        const oscuro = document.documentElement.classList.contains('tema-oscuro');
        if ($('temaIco')) $('temaIco').textContent = oscuro ? '☀️' : '🌙';
        if ($('temaTxt')) $('temaTxt').textContent = oscuro ? 'Modo claro' : 'Modo oscuro';
    };
    pintarTema();
    if (btnTema) btnTema.addEventListener('click', () => {
        const oscuro = document.documentElement.classList.toggle('tema-oscuro');
        try { localStorage.setItem('muestra_tema_v1', oscuro ? 'oscuro' : 'claro'); } catch (e) { }
        pintarTema();
    });

    /* Nav (incluye los items dentro de los menús desplegables) */
    document.querySelectorAll('[data-view]').forEach(b => {
        b.addEventListener('click', () => setView(b.dataset.view));
    });
    document.querySelectorAll('[data-goto]').forEach(b => {
        b.addEventListener('click', () => setView(b.dataset.goto));
    });

    /* Filtros por columna (fila bajo el encabezado) */
    TEXT_FILTERS.forEach(id => {
        const el = $(id);
        if (el) el.addEventListener('input', renderInventario);
    });
    SELECT_FILTERS.forEach(id => {
        const el = $(id);
        if (el) el.addEventListener('change', () => {
            if (id === 'fCat') fillDeptOptions();
            renderInventario();
        });
    });
    $('invSearch').addEventListener('input', renderInventario);

    /* Orden al hacer clic en el encabezado (también con teclado) */
    document.querySelectorAll('tr.th-sort th[data-sort]').forEach(th => {
        const ordenar = () => {
            const key = th.dataset.sort;
            if (SORT.key === key) SORT.dir *= -1;
            else { SORT.key = key; SORT.dir = 1; }
            renderInventario();
        };
        th.tabIndex = 0;
        th.setAttribute('role', 'button');
        th.setAttribute('aria-label', 'Ordenar por ' + (th.textContent || '').replace(/[▲▼↕]/g, '').trim());
        th.addEventListener('click', ordenar);
        th.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ordenar(); }
        });
    });

    /* Limpiar todos los filtros */
    $('invClear').addEventListener('click', () => {
        $('invSearch').value = '';
        TEXT_FILTERS.concat(SELECT_FILTERS).forEach(id => { if ($(id)) $(id).value = ''; });
        fillDeptOptions();
        SORT = { key: 'name', dir: 1 };
        renderInventario();
        toast('Filtros limpiados');
    });

    /* Tabla inventario: expandir / acciones */
    $('invBody').addEventListener('click', (e) => {
        const editBtn = e.target.closest('[data-edit]');
        const inBtn = e.target.closest('[data-in]');
        const outBtn = e.target.closest('[data-out]');
        const etqBtn = e.target.closest('[data-etq]');

        if (etqBtn) {
            e.stopPropagation();
            const prod = Store.data.products.find(x => String(x.id) === String(etqBtn.dataset.etq));
            if (prod) {
                const precio = Math.round((Number(prod.sale_price || 0) * 1.16955 + 0.25) * 20) / 20;
                const copias = Number(prompt('¿Cuántas etiquetas de «' + prod.name + '»?', '1') || 1);
                if (copias > 0) {
                    const chica = confirm('¿Etiqueta chica (50×30, solo código de barras)?\nAceptar = chica · Cancelar = grande (100×100)');
                    Etiqueta.etiqueta({
                        id: prod.id, nombre: prod.name, sku: prod.sku, precio,
                        tallas: arr(prod.variants).map(v => v.size).filter(Boolean)
                    }, { copias, tamano: chica ? 'chica' : 'grande' });
                }
            }
            return;
        }

        if (editBtn) {
            e.stopPropagation();
            openEdit(editBtn.dataset.edit);
            return;
        }
        if (inBtn) {
            e.stopPropagation();
            openModal(inBtn.dataset.in, inBtn.dataset.variant || null, 'entrada');
            return;
        }
        if (outBtn) {
            e.stopPropagation();
            openModal(outBtn.dataset.out, outBtn.dataset.variant || null, 'salida');
            return;
        }

        const row = e.target.closest('tr.row-prod');
        if (!row) return;
        const pid = row.dataset.pid;
        if (openRows.has(pid)) openRows.delete(pid);
        else openRows.add(pid);
        renderInventario();
    });

    /* Movimientos */
    ['mvType', 'mvReasonFilter', 'mvDays'].forEach(id => {
        $(id).addEventListener('change', renderMovimientos);
    });
    $('btnNewMv').addEventListener('click', () => openModal(null, null, 'entrada'));

    /* Ranking */
    document.querySelectorAll('#rankDays [data-days]').forEach(b => {
        b.addEventListener('click', () => {
            RANK_DAYS = Number(b.dataset.days);
            document.querySelectorAll('#rankDays [data-days]').forEach(x =>
                x.classList.toggle('nav__link--on', x === b));
            renderRanking();
        });
    });

    /* Modal */
    $('mvClose').addEventListener('click', closeModal);
    $('mvCancel').addEventListener('click', closeModal);
    $('mvModal').addEventListener('click', (e) => {
        if (e.target === $('mvModal')) closeModal();
    });

    document.querySelectorAll('#mvTipo button').forEach(b => {
        b.addEventListener('click', () => {
            setTipo(b.dataset.tipo);
            const p = Store.product($('mvProduct').value);
            if (p) $('mvCost').value = p.cost_price.toFixed(2);
        });
    });

    $('mvProduct').addEventListener('change', () => {
        fillVariants(null);
        const p = Store.product($('mvProduct').value);
        if (p) $('mvCost').value = p.cost_price.toFixed(2);
    });
    $('mvVariant').addEventListener('change', updateStockNote);
    $('mvSave').addEventListener('click', saveMovement);

    $('mvQty').addEventListener('keydown', (e) => { if (e.key === 'Enter') saveMovement(); });

    /* Exportar / reset */
    $('btnExport').addEventListener('click', () => {
        const csv = Store.exportCSV();
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'inventario-muestra.csv';
        a.click();
        URL.revokeObjectURL(url);
        toast('CSV exportado');
    });

    $('btnReset').addEventListener('click', () => {
        if (!confirm('¿Regenerar los datos de inventario? Se perderán los movimientos manuales.')) return;
        Store.reset();
        openRows.clear();
        fillFilterOptions();
        renderCurrent();
        toast('Datos regenerados');
    });

    /* Escape cierra modal */
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if ($('cancelModal').classList.contains('overlay--on')) { closeCancel(); return; }
        if ($('shipModal').classList.contains('overlay--on')) { closeShip(); return; }
        if ($('ordModal').classList.contains('overlay--on')) { closeOrderDetail(); return; }
        if ($('delModal').classList.contains('overlay--on')) { closeDelete(); return; }
        if ($('editModal').classList.contains('overlay--on')) { closeEdit(); return; }
        closeModal();
    });

    /* ---------- FICHA: editar ---------- */
    $('edClose').addEventListener('click', closeEdit);
    $('edCancel').addEventListener('click', closeEdit);
    $('editModal').addEventListener('click', (e) => { if (e.target === $('editModal')) closeEdit(); });
    $('edSave').addEventListener('click', saveEdit);

    $('edCat').addEventListener('change', () => {
        const p = Store.product(EDIT_ID);
        const deptActual = $('edDept').value;
        const sigue = DEPT_TO_CAT[deptActual] === $('edCat').value;
        fillEditDepts($('edCat').value, sigue ? deptActual : null);
        if (p) renderEditStyles(p);
    });
    $('edCost').addEventListener('input', refreshPricePreview);
    $('edPrice').addEventListener('input', refreshPricePreview);

    $('edStyles').addEventListener('click', (e) => {
        const chip = e.target.closest('.chip-opt');
        if (chip) chip.classList.toggle('chip-opt--on');
    });

    $('edDelete').addEventListener('click', () => {
        if (!EDIT_ID) return;
        openDelete(EDIT_ID);
    });

    /* ---------- FICHA: eliminar ---------- */
    $('delClose').addEventListener('click', closeDelete);
    $('delCancel').addEventListener('click', closeDelete);
    $('delModal').addEventListener('click', (e) => { if (e.target === $('delModal')) closeDelete(); });
    $('delSkuInput').addEventListener('input', updateDeleteState);
    $('delPass').addEventListener('input', updateDeleteState);
    $('delConfirm').addEventListener('click', confirmDelete);
    $('delPass').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !$('delConfirm').disabled) confirmDelete(); });

    /* ---------- SESIÓN ---------- */
    $('roleSwitch').addEventListener('change', (e) => {
        Store.setRole(e.target.value);
        renderSession();
        renderInventario();
        if (VIEW === 'pedidos') renderPedidos();
        toast(e.target.value === 'admin'
            ? 'Sesión de administrador: control total'
            : 'Sesión de vendedor: solo movimientos de stock', e.target.value !== 'admin');
    });

    /* ---------- PEDIDOS: filtros ---------- */

    /* Contingencia: un solo delegado para la tabla de escritorio y las tarjetas del teléfono */
    document.addEventListener('click', (e) => {
        const ctg = e.target.closest('[data-ctg]');
        if (ctg) {
            e.preventDefault(); e.stopPropagation();
            abrirCtgQuick(ctg.dataset.ctg); return;
        }
        const back = e.target.closest('[data-ctgback]');
        if (back) {
            e.preventDefault(); e.stopPropagation();
            const r = Store.volverDeContingencia(back.dataset.ctgback);
            if (!r.ok) { toast(r.error, true); return; }
            renderPedidos();
            try { renderGroupBadge(); } catch (err) { }
            if (typeof renderContingencias === 'function') { try { renderContingencias(); } catch (err) { } }
            toast(r.order.reference + ' volvió a ' + ((ORDER_STATE_META[r.order.state] || {}).label || 'su etapa'));
            return;
        }
    });

    $('qcSev').addEventListener('change', () => { QC_DESTINO = null; pintarAccionesCtg(); });
    $('qcCausa').addEventListener('change', (e) => {
        $('qcOtrosWrap').style.display = e.target.value === 'otros' ? '' : 'none';
        /* «Defecto de fábrica» habilita devolver al proveedor (solo moderado) */
        pintarAccionesCtg();
    });

    $('qcClose').addEventListener('click', cerrarCtgQuick);
    $('qcCancel').addEventListener('click', cerrarCtgQuick);
    $('qcSend').addEventListener('click', enviarCtgQuick);
    $('ctgQuick').addEventListener('click', (e) => { if (e.target.id === 'ctgQuick') cerrarCtgQuick(); });

    /* La foto se achica igual que en el reporte completo */
    $('qcFoto').addEventListener('change', (e) => {
        const f = e.target.files && e.target.files[0];
        const prev = $('qcFotoPrev');
        if (!f) { QC_FOTO = null; prev.innerHTML = ''; return; }
        const lector = new FileReader();
        lector.onload = () => {
            const img = new Image();
            img.onload = () => {
                const max = 420;
                const escala = Math.min(1, max / Math.max(img.width, img.height));
                const cv = document.createElement('canvas');
                cv.width = Math.round(img.width * escala);
                cv.height = Math.round(img.height * escala);
                cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
                QC_FOTO = cv.toDataURL('image/jpeg', 0.76);
                prev.innerHTML = `<img src="${QC_FOTO}" alt="Foto del daño">`;
            };
            img.src = lector.result;
        };
        lector.readAsDataURL(f);
    });

    $('ordBody').addEventListener('click', (e) => {
        const g = e.target.closest('[data-ordgrp]');
        if (!g) return;
        const st = g.dataset.ordgrp;
        ORD_ABIERTOS[st] = !ORD_ABIERTOS[st];
        renderOrdersTable();
    });

    $('ordGroupBtn').addEventListener('click', () => {
        ORD_GROUP = !ORD_GROUP;
        renderOrdersTable();
        renderOrdCats();
    });

    $('ordCats').addEventListener('click', (e) => {
        const b = e.target.closest('[data-ordcat]');
        if (!b) return;
        ORD_FILTER.cat = b.dataset.ordcat;
        renderOrdersTable();
        renderOrdCats();
    });

    $('ordSearch').addEventListener('input', (e) => {
        ORD_FILTER.q = e.target.value;
        renderOrdersTable();
    });
    $('ordDelivery').addEventListener('change', (e) => {
        ORD_FILTER.delivery = e.target.value;
        renderOrdersTable();
    });
    $('ordState').addEventListener('change', (e) => {
        ORD_FILTER.state = e.target.value;
        renderStageCards();
        renderOrdersTable();
    });
    $('ordClear').addEventListener('click', () => {
        ORD_FILTER = { state: '', delivery: '', q: '', cat: '', confirm: '' };
        $('ordSearch').value = '';
        $('ordDelivery').value = '';
        $('ordState').value = '';
        renderPedidos();
        toast('Filtros limpiados');
    });

    /* Tarjetas de estado = filtro rápido */
    $('stageCards').addEventListener('click', (e) => {
        const card = e.target.closest('[data-stage]');
        if (!card) return;
        const st = card.dataset.stage;
        ORD_FILTER.state = (ORD_FILTER.state === st) ? '' : st;
        $('ordState').value = ORD_FILTER.state;
        renderStageCards();
        renderOrdersTable();
    });

    /* Orden por encabezado en la tabla de pedidos */
    document.querySelectorAll('#ordTable tr.th-sort th[data-sort]').forEach(th => {
        const ordenar = () => {
            const key = th.dataset.sort;
            if (ORD_SORT.key === key) ORD_SORT.dir *= -1;
            else { ORD_SORT.key = key; ORD_SORT.dir = 1; }
            renderOrdersTable();
        };
        th.tabIndex = 0;
        th.setAttribute('role', 'button');
        th.addEventListener('click', ordenar);
        th.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ordenar(); }
        });
    });

    /* Tabla de pedidos: acciones o abrir detalle */
    $('ordBody').addEventListener('click', (e) => {
        const act = e.target.closest('[data-adv],[data-pack],[data-label],[data-lock]');
        if (act) {
            e.stopPropagation();
            if (act.hasAttribute('data-lock')) {
                toast('Solo el administrador puede cambiar el estado de un pedido', true);
                return;
            }
            if (act.dataset.pack) { doPack(act.dataset.pack); return; }
            if (act.dataset.label) { abrirEtiqueta(act.dataset.label); return; }
            if (act.dataset.adv) { advanceOrder(act.dataset.adv); return; }
        }
        const row = e.target.closest('tr.row-ord');
        if (row) openOrderDetail(row.dataset.ord);
    });

    /* Tarjetas del teléfono: mismo comportamiento que la tabla */
    $('ordCards').addEventListener('click', (e) => {
        const act = e.target.closest('[data-adv],[data-pack],[data-label],[data-lock]');
        if (act) {
            e.stopPropagation();
            if (act.hasAttribute('data-lock')) {
                toast('Solo el administrador puede cambiar el estado de un pedido', true);
                return;
            }
            if (act.dataset.pack) { doPack(act.dataset.pack); return; }
            if (act.dataset.label) { abrirEtiqueta(act.dataset.label); return; }
            if (act.dataset.adv) { advanceOrder(act.dataset.adv); return; }
        }
        const card = e.target.closest('.ord-card');
        if (card) openOrderDetail(card.dataset.ord);
    });

    /* Detalle del pedido */
    $('ordClose').addEventListener('click', closeOrderDetail);
    $('ordModal').addEventListener('click', (e) => { if (e.target === $('ordModal')) closeOrderDetail(); });
    $('ordFoot').addEventListener('click', (e) => {
        if (e.target.closest('#ordBtnClose')) { closeOrderDetail(); return; }

        /* Embalar y etiqueta */
        if (e.target.closest('[data-lock]')) {
            toast('Solo el administrador puede cambiar el estado de un pedido', true);
            return;
        }
        const pack = e.target.closest('[data-pack]');
        if (pack) { doPack(pack.dataset.pack); return; }
        const lbl = e.target.closest('[data-label]');
        if (lbl) { abrirEtiqueta(lbl.dataset.label); return; }

        const adv = e.target.closest('[data-adv]');
        if (adv) { advanceOrder(adv.dataset.adv); return; }
        const back = e.target.closest('[data-back]');
        if (back) {
            const o = Store.order(back.dataset.back);
            const prev = Store.orderPrevious(o);
            if (!prev) return;
            const res = Store.advanceOrder(o.id, { to: prev.to, note: 'Corrección manual' });
            if (!res.ok) { toast(res.error, true); return; }
            toast(`${o.reference} volvió a ${prev.meta.label}`);
            renderPedidos();
            renderOrderDetail(o.id);
            return;
        }
        const can = e.target.closest('[data-cancelord]');
        if (can) { openCancel(can.dataset.cancelord); return; }
        const dev = e.target.closest('[data-devord]');
        if (dev) {
            const od = Store.order(dev.dataset.devord);
            if (od && typeof Devoluciones !== 'undefined') Devoluciones.abrirDesdePedido(od.reference);
        }
    });

    /* Modal: sale a entrega */
    $('shipClose').addEventListener('click', closeShip);
    $('shipCancel').addEventListener('click', closeShip);
    $('shipModal').addEventListener('click', (e) => { if (e.target === $('shipModal')) closeShip(); });
    $('shipOptions').addEventListener('click', (e) => {
        const opt = e.target.closest('.ship-opt');
        if (!opt) return;
        SHIP_TIPO = opt.dataset.tipo;
        document.querySelectorAll('#shipOptions .ship-opt').forEach(b =>
            b.classList.toggle('ship-opt--on', b === opt));
        $('shipAgencyWrap').style.display = SHIP_TIPO === 'agencia' ? 'block' : 'none';
        $('shipConfirm').disabled = false;
    });
    $('shipConfirm').addEventListener('click', confirmShip);

    /* El modal viejo de devolución ya no existe: la pestaña Devoluciones arma
       el suyo (devoluciones.js). Si por algo quedara, se engancha sin romper. */
    if ($('devClose') && $('devCancel') && $('devConfirm') && $('devModal')) {
        $('devClose').addEventListener('click', closeDevolucion);
        $('devCancel').addEventListener('click', closeDevolucion);
        $('devConfirm').addEventListener('click', confirmDevolucion);
        $('devModal').addEventListener('click', (e) => { if (e.target === $('devModal')) closeDevolucion(); });
    }

    /* Modal: cancelar */
    $('cancelClose').addEventListener('click', closeCancel);
    $('cancelAbort').addEventListener('click', closeCancel);
    $('cancelModal').addEventListener('click', (e) => { if (e.target === $('cancelModal')) closeCancel(); });
    $('cancelConfirm').addEventListener('click', confirmCancel);

    /* Exportar / regenerar pedidos */
    $('btnOrdersExport').addEventListener('click', () => {
        const csv = Store.exportOrdersCSV();
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = 'pedidos-muestra.csv'; a.click();
        URL.revokeObjectURL(url);
        toast('CSV de pedidos exportado');
    });

    $('btnOrdersReset').addEventListener('click', () => {
        if (!confirm('¿Regenerar los pedidos? Se perderán los cambios de estado que hiciste.')) return;
        Store.resetOrders();
        renderPedidos();
        toast('Pedidos regenerados');
    });
}

/* ============================================================
   INIT
   ============================================================ */
document.addEventListener('DOMContentLoaded', async () => {
    /* CANDADO: en el panel publicado NO se ve nada sin sesión.
       Primero correo y contraseña; si no hay sesión, se corta acá. */
    if (typeof REAL !== 'undefined' && REAL.exigirLogin) {
        let hay = true;
        try { hay = await REAL.exigirLogin(); } catch (e) { hay = false; }
        if (!hay) return;
    }
    /* Ningún error queda mudo: si algo falla, se ve en pantalla */
    window.addEventListener('error', (e) => {
        try { toast('⚠ ' + (e.message || 'Error de script'), true); } catch (_) { }
        console.error('[muestra]', e.error || e.message);
    });
    window.addEventListener('unhandledrejection', (e) => {
        try { toast('⚠ ' + (e.reason && e.reason.message ? e.reason.message : e.reason), true); } catch (_) { }
    });

    Store.init();
    Store.initSession();
    /* Los pedidos de ejemplo NO se siembran en modo real: los reales llegan
       de la base (REAL) y sembrar aquí borraba/mezclaba lo verdadero. */
    const esReal = (typeof REAL !== 'undefined' && REAL.modo && REAL.modo() === 'real');
    if (!esReal) Store.initOrders();
    if (typeof Insumos !== 'undefined') { try { Insumos.cargar(); } catch (e) { console.error(e); } }
    fillFilterOptions();
    bind();
    document.querySelectorAll('[data-grp-toggle]').forEach(b => {
        b.addEventListener('click', () => abrirGrupo(b.dataset.grpToggle));
    });

    /* Cada pestaña arranca aislada: si una falla, NO puede tumbar el resto
       (antes un error acá dejaba el panel sin poder iniciar sesión). */
    const arrancar = (nombre, fn) => { try { fn(); } catch (e) { console.error('[init] ' + nombre, e); } };
    if (typeof Pos !== 'undefined') arrancar('Pos', () => Pos.init());
    if (typeof Analisis !== 'undefined') arrancar('Analisis', () => Analisis.init());
    if (typeof Operacion !== 'undefined') arrancar('Operacion', () => Operacion.init());
    if (typeof Catalogo !== 'undefined') arrancar('Catalogo', () => Catalogo.init());
    if (typeof Cancelaciones !== 'undefined') arrancar('Cancelaciones', () => Cancelaciones.init());
    if (typeof Devoluciones !== 'undefined') arrancar('Devoluciones', () => Devoluciones.init());
    cargarMenu();
    pintarGrupos();
    renderSession();
    renderOrdersBadge();
    renderGroupBadge();
    renderCurrent();

    /* ---------- selector Muestra / Real ---------- */
    (function () {
        const caja = document.getElementById('modoBtn');
        if (!caja) return;
        const actual = (typeof REAL !== 'undefined') ? REAL.modo() : 'muestra';
        caja.querySelectorAll('[data-modo]').forEach(b => {
            b.classList.toggle('is-on', b.dataset.modo === actual);
            b.addEventListener('click', () => {
                if (b.dataset.modo === actual) return;
                if (typeof REAL === 'undefined') return;
                if (b.dataset.modo === 'real' && !confirm('¿Cargar los datos reales de Baratuss?\n\nSe leen de Supabase; lo que cambies después se guarda en la base.')) return;
                REAL.ponerModo(b.dataset.modo);
            });
        });
    })();

    /* ---------- MODO MUESTRA: avisar fuerte que no se guarda nada ---------- */
    if (typeof REAL === 'undefined' || REAL.modo() !== 'real') {
        document.body.classList.add('modo-muestra');
        const avisoM = document.getElementById('modoMuestraAviso');
        if (avisoM) avisoM.hidden = false;
        const thM = document.getElementById('topHint');
        if (thM) thM.textContent = 'MODO MUESTRA · no se guarda';
    }

    /* ---------- MODO REAL: leer Supabase en vez de la muestra ---------- */
    if (typeof REAL !== 'undefined' && REAL.modo() === 'real') {
        document.body.classList.add('modo-real');
        const aviso = document.getElementById('modoRealAviso');
        if (aviso) aviso.hidden = false;
        const th = document.getElementById('topHint');
        if (th) th.textContent = 'Supabase · en vivo';
        REAL.cargar().then((info) => {
            renderOrdersBadge();
            renderGroupBadge();
            renderCurrent();

            const aviso = document.getElementById('modoRealAviso');
            if (info && !info.conInventarioReal) {
                /* Llegaron los datos de ejemplo: se dice en pantalla, no se disimula */
                if (aviso) {
                    aviso.hidden = false;
                    aviso.style.background = '#fef2f2';
                    aviso.style.borderBottomColor = '#fecaca';
                    aviso.style.color = '#991b1b';
                    aviso.innerHTML = '<b>⚠ No se pudo leer Supabase</b> · ' +
                        (info.error || 'sin detalle') +
                        '<span>Estás viendo los productos de ejemplo. Origen: ' + info.origen + '</span>';
                }
                toast('⚠ No se pudo leer Supabase: ' + (info.error || ''), true);
                return;
            }

            if (aviso) {
                aviso.innerHTML = '<b>🔌 Datos reales de Baratuss</b> · ' +
                    info.productos + ' productos · ' + info.fotos + ' con foto · ' +
                    info.pedidos + ' pedidos' +
                    '<span>Todo sale de la base real. Solo Asesores de venta sigue con datos de ejemplo.</span>';
            }
            toast('🔌 Datos reales · ' + info.productos + ' productos · ' +
                info.pedidos + ' pedidos · ' + info.fotos + ' con foto');
        }).catch((e) => {
            toast('⚠ No se pudo leer Supabase: ' + e.message, true);
        });
    }

    /* Estado compartido: lo que cambie en el teléfono se ve aquí y al revés */
    Sync.iniciar(() => {
        try { renderOrdersBadge(); } catch (_) { }
        try { renderGroupBadge(); } catch (_) { }
        try { renderCurrent(); } catch (_) { }
    });
});


/* ============================================================
   CONTINGENCIA RÁPIDA desde Pedidos
   ------------------------------------------------------------
   Un botón, severidad y foto. El pedido pasa a Contingencias al
   instante; la causa y la oferta se completan allá.
   ============================================================ */
let QC_PEDIDO = null;
let QC_FOTO = null;
let QC_OFRE = 'descuento';   /* leve: descuento | reponer */
let QC_DESTINO = null;       /* moderado: liquidacion | merma */

const QC_IDX = () => {
    const sel = document.getElementById('qcItem');
    return sel ? Number(sel.value) : 0;
};

function qcItem() {
    const o = Store.order(QC_PEDIDO);
    return o ? (o.items[QC_IDX()] || o.items[0]) : null;
}

function abrirCtgQuick(id) {
    const o = Store.order(id);
    if (!o) return;
    QC_PEDIDO = id;
    QC_FOTO = null;
    QC_OFRE = 'descuento';
    QC_DESTINO = null;

    document.getElementById('qcFotoPrev').innerHTML = '';
    document.getElementById('qcFoto').value = '';
    document.getElementById('qcOtros').value = '';
    document.getElementById('qcDesc').value = '';
    document.getElementById('qcSev').value = 'leve';

    document.getElementById('qcPedido').innerHTML =
        `<b>${esc(o.reference)}</b> — ${esc(o.customer_name)} · ${money(o.total)}`;

    /* Si el pedido trae más de un producto hay que decir cuál se rompió */
    const cont = document.getElementById('qcLinea');
    if (o.items.length > 1) {
        cont.innerHTML = `<label style="display:block;margin-bottom:4px;font-size:.78rem;font-weight:800;">¿Qué producto?</label>
            <select id="qcItem">${o.items.map((it, i) =>
            `<option value="${i}">${esc(it.name)} · ${esc(it.variant || '')}</option>`).join('')}</select>`;
        document.getElementById('qcItem').addEventListener('change', () => pintarAccionesCtg());
    } else {
        const it = o.items[0] || {};
        cont.innerHTML = `<div>${esc(it.name || '')} · ${esc(it.variant || '')}</div>`;
    }

    pintarCausasCtg();
    pintarAccionesCtg();
    document.getElementById('ctgQuick').classList.add('overlay--on');
}

function cerrarCtgQuick() {
    document.getElementById('ctgQuick').classList.remove('overlay--on');
    QC_PEDIDO = null;
    QC_FOTO = null;
}

function qcCategoria() {
    const it = qcItem();
    const prod = it ? Store.product(it.productId) : null;
    return prod ? prod.category : 'ropa';
}

function pintarCausasCtg() {
    const cat = qcCategoria();
    const lista = Store.causasDeCategoria(cat);
    document.getElementById('qcCausa').innerHTML = lista
        .map(c => `<option value="${c.key}">${c.icon} ${c.label}</option>`).join('');
    document.getElementById('qcOtrosWrap').style.display = 'none';
}

function pintarAccionesCtg() {
    const o = Store.order(QC_PEDIDO);
    const it = qcItem();
    const sev = document.getElementById('qcSev').value;
    const box = document.getElementById('qcAcciones');
    const hint = document.getElementById('qcFotoHint');
    const causa = (document.getElementById('qcCausa') || {}).value || '';
    const cat = qcCategoria();
    const prod = Store.product(it.productId);
    const pol = Store.politicaDe(cat);
    const disp = Store.disponiblesParaReponer(it.variantSku, 1);
    const costo = prod ? Math.round(prod.cost_price * 100) / 100 : 0;
    const venta = Math.round((it.unit_final || 0) * 100) / 100;
    const grave = sev === 'total';

    /* ── 2 · DESTINO: fijo por severidad, libre solo en moderado ── */
    if (sev === 'leve') QC_DESTINO = 'liquidacion';
    if (grave) QC_DESTINO = 'merma';
    if (sev === 'moderado' && !QC_DESTINO) QC_DESTINO = 'liquidacion';
    if (QC_DESTINO === 'proveedor' && !(sev === 'moderado' && causa === 'fabrica')) {
        QC_DESTINO = 'liquidacion';
    }

    /* ── 1 · ACCIÓN PARA EL CLIENTE: qué opción aplica ── */
    if (sev === 'leve') {
        if (QC_OFRE !== 'reponer') QC_OFRE = 'descuento';
    } else {
        /* Moderado y grave: reponer es la única acción para el cliente.
           Si no hay stock, el caso se guarda como administrativo. */
        QC_OFRE = disp.hay ? 'reponer' : 'ninguna';
    }

    const stockTxt = disp.hay ? `Hay ${disp.stock} disponible(s)` : 'Sin stock de esta variante';
    const reponerHtml = `
        <label class="qc-choice ${QC_OFRE === 'reponer' ? 'qc-choice--on' : ''} ${disp.hay ? '' : 'qc-choice--off'}">
            <input type="radio" name="qcOfre" value="reponer" ${QC_OFRE === 'reponer' ? 'checked' : ''} ${disp.hay ? '' : 'disabled'}>
            <span class="qc-choice__t">📦 Reponer la pieza</span>
            <span class="qc-choice__d">${stockTxt}. La dañada va al destino del paquete.</span>
        </label>`;

    let opcCliente = '';
    if (sev === 'leve') {
        opcCliente = `
            <label class="qc-choice ${QC_OFRE === 'descuento' ? 'qc-choice--on' : ''}">
                <input type="radio" name="qcOfre" value="descuento" ${QC_OFRE === 'descuento' ? 'checked' : ''}>
                <span class="qc-choice__t">📱 Ofrecer ${pol.leve}% y que se quede la pieza</span>
                <span class="qc-choice__d">Se le manda el mensaje con la foto. Si rechaza, se repone y la dañada se liquida.</span>
            </label>
            ${reponerHtml}`;
        hint.textContent = 'Leve: la foto se le envía al cliente en el mensaje.';
    } else {
        /* Moderado y grave: al cliente solo se le repone. No se le pregunta nada. */
        opcCliente = disp.hay
            ? reponerHtml
            : `<div class="qc-choice qc-choice--off">
                   <span class="qc-choice__t">📦 No hay stock para reponer</span>
                   <span class="qc-choice__d">Sin unidades de esta variante. El caso queda
                       administrativo: se decide cuando repongas o canceles.</span>
               </div>`;
        hint.textContent = (grave ? 'Grave' : 'Moderado') + ': la foto queda solo en el registro del caso.';
    }

    /* ── 2 · DESTINO DEL PAQUETE ── */
    let opcDestino = '';
    if (sev === 'leve') {
        opcDestino = `
            <div class="qc-choice qc-choice--on qc-choice--fijo">
                <span class="qc-choice__t">🏷 Liquidación — fijo</span>
                <span class="qc-choice__d">Si el cliente acepta el ${pol.leve}%, se queda la pieza.
                    Si rechaza, la pieza vuelve y va a liquidación (nunca a merma).</span>
            </div>`;
    } else if (grave) {
        opcDestino = `
            <div class="qc-choice qc-choice--on qc-choice--fijo">
                <span class="qc-choice__t">🗑 Merma — fijo</span>
                <span class="qc-choice__d">Grave no sirve para vender: la pieza se descarta.</span>
            </div>`;
    } else {
        const proveedorHtml = causa === 'fabrica'
            ? `<label class="qc-choice ${QC_DESTINO === 'proveedor' ? 'qc-choice--on' : ''}">
                   <input type="radio" name="qcDest" value="proveedor" ${QC_DESTINO === 'proveedor' ? 'checked' : ''}>
                   <span class="qc-choice__t">🏭 Devolución a proveedor</span>
                   <span class="qc-choice__d">Defecto de fábrica: se le reclama y puede venir nota de crédito.</span>
               </label>`
            : '';
        opcDestino = `
            <div class="qc-grid">
                <label class="qc-choice ${QC_DESTINO === 'liquidacion' ? 'qc-choice--on' : ''}">
                    <input type="radio" name="qcDest" value="liquidacion" ${QC_DESTINO === 'liquidacion' ? 'checked' : ''}>
                    <span class="qc-choice__t">🏷 Liquidación</span>
                    <span class="qc-choice__d">Aún se puede vender con descuento.</span>
                </label>
                <label class="qc-choice ${QC_DESTINO === 'merma' ? 'qc-choice--on' : ''}">
                    <input type="radio" name="qcDest" value="merma" ${QC_DESTINO === 'merma' ? 'checked' : ''}>
                    <span class="qc-choice__t">🗑 Merma</span>
                    <span class="qc-choice__d">No sirve: pérdida total.</span>
                </label>
                ${proveedorHtml}
            </div>`;
    }

    box.innerHTML = `
        <div class="qc-sec">
            <div class="qc-sec__t">1 · Acción para el cliente</div>
            ${opcCliente}
        </div>
        <div class="qc-sec">
            <div class="qc-sec__t">2 · Destino del paquete</div>
            ${opcDestino}
        </div>`;

    /* Cómo se aplica el % depende de si ya se cobró */
    const yaCobrado = o.payment_status === 'pagado' || o.payment_status === 'aprobado' || o.payment_method === 'wompi';
    const aplicaHtml = (QC_OFRE === 'descuento')
        ? `<div class="qc-money__aplica ${yaCobrado ? 'qc-money__aplica--card' : ''}">
               ${yaCobrado
                ? '💳 Ya cobrado (tarjeta): el ' + pol.leve + '% va como <b>cupón para la próxima compra</b>.'
                : '💵 Efectivo sin cobrar: el ' + pol.leve + '% se <b>resta del monto a pagar</b> (' + money(o.total - (venta * pol.leve / 100)) + ').'}
           </div>`
        : '';

    /* El número sigue a la combinación acción + destino */
    const margen = Math.max(0, venta - costo);
    const desc = Math.round(venta * pol.leve / 100 * 100) / 100;
    let linea1 = '';
    let linea2 = '';

    if (QC_OFRE === 'descuento') {
        linea1 = `Margen que queda ${money(margen - desc)}`;
        linea2 = `Margen normal ${money(margen)} − ${pol.leve}% (${money(desc)}) · no hay pérdida`;
    } else if (QC_OFRE === 'reponer') {
        if (QC_DESTINO === 'liquidacion') {
            linea1 = `Pérdida ${money(costo)} por ahora`;
            linea2 = `La pieza nueva se vende normal · la dañada se liquida y recuperás parte`;
        } else if (QC_DESTINO === 'proveedor') {
            linea1 = `Se le reclama al proveedor`;
            linea2 = `La pérdida depende de si repone o emite nota de crédito`;
        } else {
            linea1 = `Pérdida ${money(costo)} <span class="qc-money__n">(la pieza dañada)</span>`;
            linea2 = `La pieza nueva se vende normal: el margen de ${money(margen)} se mantiene`;
        }
    } else {
        if (QC_DESTINO === 'liquidacion') {
            linea1 = `Sin pérdida todavía <span class="qc-money__n">(sigue siendo inventario tuyo)</span>`;
            linea2 = `Lo que se pierda depende del precio al que la liquides`;
        } else if (QC_DESTINO === 'proveedor') {
            linea1 = `Sin pérdida si el proveedor la recibe`;
            linea2 = `Queda a la espera de la respuesta del proveedor`;
        } else {
            linea1 = `Pérdida ${money(costo)} <span class="qc-money__n">(a costo)</span>`;
            linea2 = `Si además cancelás el pedido, dejás de ganar ${money(margen)}`;
        }
    }

    document.getElementById('qcMoney').innerHTML = `
        ${aplicaHtml}
        <div><b>${linea1}</b></div>
        <div class="qc-money__v">${linea2}</div>`;

    box.querySelectorAll('input[name="qcOfre"], input[name="qcDest"]').forEach(inp => {
        inp.addEventListener('change', () => {
            if (inp.name === 'qcOfre') QC_OFRE = inp.value;
            if (inp.name === 'qcDest') QC_DESTINO = inp.value;
            pintarAccionesCtg();
        });
    });
}

/* Mismo formulario de siempre; en el panel publicado guarda y manda el mensaje. */
async function enviarCtgQuickReal(o) {
    const btn = document.getElementById('qcSend');
    const antes = btn ? btn.textContent : '';
    const sev = document.getElementById('qcSev').value;
    const causa = document.getElementById('qcCausa').value;
    const otros = document.getElementById('qcOtros').value.trim();
    const desc = document.getElementById('qcDesc').value.trim();
    if (causa === 'otros' && !otros) { toast('Escribí qué pasó', true); return; }
    if (!window.CtgReal) { toast('Falta el módulo de envío', true); return; }

    if (btn) { btn.disabled = true; }
    try {
        let foto = '';
        if (QC_FOTO) {
            if (btn) btn.textContent = 'Subiendo la foto…';
            const blob = await (await fetch(QC_FOTO)).blob();
            foto = await window.CtgReal.subirBlob(blob);
        }
        if (btn) btn.textContent = 'Mandando el aviso…';
        const detalle = [otros ? 'Otros: ' + otros : '', desc].filter(Boolean).join(' · ');
        const r = await window.CtgReal.reportar({
            reference: o.reference,
            motivo: causa,
            nivel: sev === 'total' ? 'grave' : sev,
            detalle,
            foto_url: foto,
            reposicion_dias: QC_OFRE === 'reponer' ? 15 : 0,
        });
        cerrarCtgQuick();
        toast(r.avisado_cliente ? '⚠ Aviso enviado a la clienta' : '⚠ Registrado (WhatsApp cerrado)');
        try { if (typeof REAL !== 'undefined' && REAL.cargar) await REAL.cargar(); } catch (e) { }
        renderPedidos();
        try { renderGroupBadge(); } catch (e) { }
        if (typeof renderContingencias === 'function') { try { renderContingencias(); } catch (e) { } }
    } catch (e) {
        toast(String(e.message || e), true);
    } finally {
        if (btn) { btn.disabled = false; btn.textContent = antes; }
    }
}

function enviarCtgQuick() {
    if (!QC_PEDIDO) return;
    const o = Store.order(QC_PEDIDO);
    if (!o) return;
    /* Panel publicado: guarda en la base y avisa por WhatsApp */
    if (typeof REAL !== 'undefined' && REAL.fuente && REAL.fuente() === 'directo') return enviarCtgQuickReal(o);

    const item = qcItem();
    const sev = document.getElementById('qcSev').value;
    const causa = document.getElementById('qcCausa').value;
    const otros = document.getElementById('qcOtros').value.trim();
    const desc = document.getElementById('qcDesc').value.trim();

    if (causa === 'otros' && !otros) { toast('Escribí qué pasó', true); return; }
    if (QC_OFRE === 'reponer') {
        const disp = Store.disponiblesParaReponer(item.variantSku, 1);
        if (!disp.hay) { toast('No hay stock para reponer esta variante', true); return; }
    }

    const r = Store.reportarContingencia({
        orderId: o.id,
        variantSku: item.variantSku,
        qty: 1,
        causa: causa,
        severidad: sev,
        /* Dos campos: qué recibe el cliente y a dónde va la pieza */
        accion: QC_OFRE === 'reponer' ? 'reposicion' : QC_OFRE,
        destino: QC_DESTINO,
        foto: QC_FOTO,
        descripcion: [otros ? 'Otros: ' + otros : '', desc].filter(Boolean).join(' · '),
        nota: ''
    });

    if (!r.ok) { toast(r.error, true); return; }

    const ref = o.reference;
    cerrarCtgQuick();
    renderPedidos();
    try { renderGroupBadge(); } catch (e) { }
    if (typeof renderContingencias === 'function') { try { renderContingencias(); } catch (e) { } }
    const donde = r.contingencia.estado === 'administrativa' ? 'Contingencia administrativa'
        : r.contingencia.estado === 'resuelta' ? 'Repuesta · pieza a ' + r.contingencia.destino
            : 'Esperando al cliente';
    toast('⚠ ' + ref + ' → ' + donde);
}
