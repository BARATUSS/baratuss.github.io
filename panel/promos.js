/* ============================================================
   PROMOCIONES
   ------------------------------------------------------------
   Tres cosas parecidas que NO son lo mismo:
     · Promoción  → campaña que vos lanzás (aquí)
     · Liquidación → producto dañado con precio rebajado (Inventario)
     · Contingencia → descuento por un problema con un pedido
   Regla: una promoción NUNCA aplica sobre un producto en
   liquidación, y dos promociones no se suman (gana la más
   específica: producto > categoría > tienda).
   ============================================================ */
(function () {
    const PROMO_KEY = 'muestra_promos_v1';
    const gid = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const plata = n => '$' + (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const hoyISO = () => new Date().toISOString().slice(0, 10);
    const CATS = { ropa: 'Ropa', calzado: 'Calzado', accesorios: 'Accesorios', skincare: 'Skincare', maquillaje: 'Maquillaje' };

    const TIPOS = {
        pct: { label: 'Porcentaje', unidad: '%' },
        monto: { label: 'Monto fijo', unidad: '$' },
        envio: { label: 'Envío gratis', unidad: '' },
        '2x1': { label: '2 × 1', unidad: '' }
    };

    function leer() {
        try {
            const raw = localStorage.getItem(PROMO_KEY);
            if (raw) {
                const d = JSON.parse(raw);
                if (Array.isArray(d) && d.length) return d;
            }
        } catch (e) { }
        return semilla();
    }

    function semilla() {
        const d = n => {
            const x = new Date(); x.setDate(x.getDate() + n);
            return x.toISOString().slice(0, 10);
        };
        return [
            { id: 'promo-1', nombre: 'Semana de skincare', tipo: 'pct', valor: 15, alcance: 'categoria', objetivo: 'skincare', codigo: 'SKIN15', desde: d(-6), hasta: d(8), minimo: 25, tope: 100, usos: 37, estado: 'activa', acumulable: false },
            { id: 'promo-2', nombre: 'Envío gratis desde $40', tipo: 'envio', valor: 0, alcance: 'tienda', objetivo: '', codigo: '', desde: d(-30), hasta: d(60), minimo: 40, tope: 0, usos: 128, estado: 'activa', acumulable: false },
            { id: 'promo-3', nombre: 'Black Friday · ropa', tipo: 'pct', valor: 25, alcance: 'categoria', objetivo: 'ropa', codigo: 'BF25', desde: d(3), hasta: d(10), minimo: 0, tope: 200, usos: 0, estado: 'programada', acumulable: false },
            { id: 'promo-4', nombre: 'Liquidación de verano', tipo: 'pct', valor: 30, alcance: 'categoria', objetivo: 'calzado', codigo: '', desde: d(-70), hasta: d(-12), minimo: 0, tope: 0, usos: 94, estado: 'vencida', acumulable: false }
        ];
    }

    function guardar(lista) {
        try { localStorage.setItem(PROMO_KEY, JSON.stringify(lista)); } catch (e) { }
    }

    /* ---------- modo real: las promociones viven en Supabase ---------- */
    const ES_REAL = () => {
        try { return window.REAL && typeof REAL.modo === 'function' && REAL.modo() === 'real'; }
        catch (e) { return false; }
    };
    function _tok() {
        try {
            const s = JSON.parse(localStorage.getItem('panel_sesion_baratuss') || 'null');
            return (s && (s.access_token || s.token)) || null;
        } catch (e) { return null; }
    }
    async function rest(ruta, op) {
        const t = _tok();
        if (!t) throw new Error('Iniciá sesión como administradora');
        const o = Object.assign({}, op || {});
        o.headers = Object.assign({
            apikey: REAL.SB_ANON, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json'
        }, o.headers || {});
        const r = await fetch(REAL.SB_URL + '/rest/v1/' + ruta, o);
        const txt = await r.text();
        let d = null; try { d = txt ? JSON.parse(txt) : null; } catch (e) { d = txt; }
        if (!r.ok) throw new Error((d && (d.message || d.hint)) || ('Error ' + r.status));
        return d;
    }
    async function cargarReal() {
        const filas = await rest('promociones?select=*&order=id.desc') || [];
        return filas.map(r => ({
            id: r.id, nombre: r.nombre, tipo: r.tipo, valor: Number(r.valor) || 0,
            alcance: r.alcance, objetivo: r.objetivo || '', codigo: r.codigo || '',
            desde: r.desde || '', hasta: r.hasta || '',
            minimo: Number(r.minimo) || 0, tope: Number(r.tope) || 0,
            usos: Number(r.usos) || 0, estado: r.estado || 'activa', acumulable: !!r.acumulable
        }));
    }
    async function guardarReal(promo, esNueva) {
        const cuerpo = {
            nombre: promo.nombre, tipo: promo.tipo, valor: promo.valor,
            alcance: promo.alcance, objetivo: promo.objetivo || null,
            codigo: promo.codigo || null, desde: promo.desde || null, hasta: promo.hasta || null,
            minimo: promo.minimo || 0, tope: promo.tope || 0, acumulable: false,
            estado: promo.estado || 'activa'
        };
        if (esNueva) {
            const [fila] = await rest('promociones', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(cuerpo) });
            return fila;
        }
        await rest('promociones?id=eq.' + promo.id, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(cuerpo) });
        return promo;
    }

    let promos = [];
    let filtro = 'todas';

    const estadoReal = p => {
        const hoy = hoyISO();
        if (p.estado === 'pausada') return 'pausada';
        if (p.hasta && p.hasta < hoy) return 'vencida';
        if (p.desde && p.desde > hoy) return 'programada';
        return 'activa';
    };

    const BADGE = {
        activa: 'ng-badge--ok', programada: '', pausada: 'ng-badge--warn',
        vencida: '', agotada: 'ng-badge--warn'
    };

    async function render() {
        const cont = gid('promoRoot');
        if (!cont) return;

        if (ES_REAL()) {
            try { promos = await cargarReal(); }
            catch (e) {
                promos = [];
                cont.innerHTML = `<div class="cmp-vacio" style="margin-top:10px">No se pudieron leer las promociones: ${esc(e.message)}</div>`;
                return;
            }
        } else {
            promos = leer();
        }

        const vivas = promos.filter(p => estadoReal(p) === 'activa');
        const usos = (Array.isArray(promos) ? promos : []).reduce((a, p) => a + (Number(p.usos) || 0), 0);
        /* solo se puede calcular en dinero lo que es monto fijo; los % dependen del ticket */
        const otorgado = (Array.isArray(promos) ? promos : []).reduce((a, p) => a + (p.tipo === 'monto' ? (Number(p.usos) || 0) * (Number(p.valor) || 0) : 0), 0);

        const lista = filtro === 'todas' ? promos : promos.filter(p => estadoReal(p) === filtro);

        cont.innerHTML = `
            <div class="page-head">
                <div>
                    <h1>🏷️ Promociones</h1>
                    <p>Campañas con fecha, código y tope. No se suman entre sí ni se aplican sobre liquidación.</p>
                </div>
                <div><button class="btn btn--primary btn--sm" id="promoNueva">+ Nueva promoción</button></div>
            </div>

            <div class="kpis">
                <div class="kpi kpi--good"><div class="kpi__label">Activas hoy</div><div class="kpi__value">${vivas.length}</div><div class="kpi__sub">de ${promos.length} campañas</div></div>
                <div class="kpi"><div class="kpi__label">Usos canjeados</div><div class="kpi__value">${usos}</div><div class="kpi__sub">en todas las campañas</div></div>
                <div class="kpi kpi--warn"><div class="kpi__label">Descuento otorgado</div><div class="kpi__value">${plata(otorgado)}</div><div class="kpi__sub">solo montos fijos</div></div>
                <div class="kpi"><div class="kpi__label">Programadas</div><div class="kpi__value">${promos.filter(p => estadoReal(p) === 'programada').length}</div><div class="kpi__sub">arrancan solas</div></div>
            </div>

            <div class="panel">
                <div class="filters">
                    <div class="seg" id="promoFiltro">
                        ${['todas', 'activa', 'programada', 'pausada', 'vencida'].map(f =>
                            `<button class="${filtro === f ? 'seg--on' : ''}" data-f="${f}">${f === 'todas' ? 'Todas' : f.charAt(0).toUpperCase() + f.slice(1)}</button>`).join('')}
                    </div>
                    <span class="filters__count">${lista.length} de ${promos.length}</span>
                </div>
                <div class="tbl-wrap">
                    <table class="tbl">
                        <thead><tr>
                            <th>Campaña</th><th>Descuento</th><th>Alcance</th><th>Código</th>
                            <th>Vigencia</th><th class="num">Usos</th><th>Estado</th><th></th>
                        </tr></thead>
                        <tbody>
                        ${lista.map(p => {
            const st = estadoReal(p);
            const tipo = TIPOS[p.tipo] || TIPOS.pct;
            const desc = p.tipo === 'pct' ? p.valor + '%' : p.tipo === 'monto' ? plata(p.valor) : tipo.label;
            const alcance = p.alcance === 'tienda' ? 'Toda la tienda'
                : p.alcance === 'categoria' ? (CATS[p.objetivo] || p.objetivo)
                    : (p.objetivo || 'Producto');
            return `<tr class="promo-fila" data-id="${p.id}">
                                <td><b>${esc(p.nombre)}</b>${p.minimo ? `<div class="ng-mini">mínimo ${plata(p.minimo)}</div>` : ''}</td>
                                <td><b>${desc}</b></td>
                                <td>${esc(alcance)}</td>
                                <td>${p.codigo ? `<code>${esc(p.codigo)}</code>` : '<span class="ng-mini">automática</span>'}</td>
                                <td>${p.desde ? p.desde.slice(5) : '—'} → ${p.hasta ? p.hasta.slice(5) : 'sin fin'}</td>
                                <td class="num">${p.usos || 0}${p.tope ? ' / ' + p.tope : ''}</td>
                                <td><span class="ng-badge ${BADGE[st] || ''}">${st}</span></td>
                                <td style="text-align:right;white-space:nowrap">
                                    <button class="btn btn--ghost btn--xs" data-accion="editar" data-id="${p.id}">✎</button>
                                    <button class="btn btn--ghost btn--xs" data-accion="estado" data-id="${p.id}">${st === 'pausada' ? '▶' : '⏸'}</button>
                                </td>
                            </tr>`;
        }).join('') || '<tr><td colspan="8" class="ng-vacio">' + (promos.length ? 'No hay campañas con ese filtro.' : 'Todavía no hay campañas. Creá la primera con «Nueva promoción».') + '</td></tr>'}
                        </tbody>
                    </table>
                </div>
            </div>

            <div class="panel">
                <div class="panel__head"><div class="panel__title">Reglas que aplica el sistema</div></div>
                <div class="ng-nota" style="margin:12px 14px 16px">
                    <div class="ng-mini" style="line-height:1.7">
                        1. Una promoción <b>no se aplica sobre un producto en liquidación</b>: ese ya está rebajado.<br>
                        2. <b>Dos promociones no se suman.</b> Gana la más específica: producto → categoría → tienda.<br>
                        3. Si el descuento se come el margen, se avisa antes de publicarla.<br>
                        4. El descuento otorgado es una pérdida que aparece en <b>Resultados</b> y baja el resultado del mes.
                    </div>
                </div>
            </div>`;
        cont.querySelectorAll('[data-f]').forEach(b => {
            b.onclick = () => { filtro = b.dataset.f; render(); };
        });
        gid('promoNueva').onclick = () => formPromo(null);
        cont.querySelectorAll('[data-accion]').forEach(b => {
            b.onclick = async e => {
                e.stopPropagation();
                const p = promos.find(x => String(x.id) === String(b.dataset.id));
                if (!p) return;
                if (b.dataset.accion === 'editar') return formPromo(p);
                const nuevo = p.estado === 'pausada' ? 'activa' : 'pausada';
                try {
                    if (ES_REAL()) {
                        await rest('promociones?id=eq.' + p.id, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ estado: nuevo }) });
                    } else {
                        p.estado = nuevo;
                        guardar(promos);
                    }
                    await render();
                    if (typeof toast === 'function') toast(nuevo === 'pausada' ? 'Campaña pausada' : 'Campaña reactivada');
                } catch (err) {
                    if (typeof toast === 'function') toast('No se pudo: ' + err.message, true);
                }
            };
        });
    }

    /* ---------- formulario ---------- */
    function formPromo(p) {
        const v = f => (p && p[f] != null ? p[f] : '');
        const opt = (obj, sel) => Object.keys(obj).map(k =>
            `<option value="${k}"${k === sel ? ' selected' : ''}>${obj[k] || k}</option>`).join('');

        const cuerpo = `
            <div class="ng-grid2">
                <div class="ng-field"><label>Nombre de la campaña *</label><input id="prNombre" value="${esc(v('nombre'))}" placeholder="Semana de skincare"></div>
                <div class="ng-field"><label>Tipo de descuento</label>
                    <select id="prTipo">
                        <option value="pct"${v('tipo') === 'pct' ? ' selected' : ''}>Porcentaje</option>
                        <option value="monto"${v('tipo') === 'monto' ? ' selected' : ''}>Monto fijo</option>
                        <option value="envio"${v('tipo') === 'envio' ? ' selected' : ''}>Envío gratis</option>
                        <option value="2x1"${v('tipo') === '2x1' ? ' selected' : ''}>2 × 1</option>
                    </select>
                </div>
                <div class="ng-field"><label>Valor (% o $)</label><input id="prValor" type="number" min="0" step="0.01" value="${v('valor')}"></div>
                <div class="ng-field"><label>Alcance</label>
                    <select id="prAlcance">
                        <option value="tienda"${v('alcance') === 'tienda' ? ' selected' : ''}>Toda la tienda</option>
                        <option value="categoria"${v('alcance') === 'categoria' ? ' selected' : ''}>Una categoría</option>
                    </select>
                </div>
                <div class="ng-field"><label>Categoría</label><select id="prObjetivo">${opt(CATS, v('objetivo'))}</select></div>
                <div class="ng-field"><label>Código (opcional)</label><input id="prCodigo" value="${esc(v('codigo'))}" placeholder="SKIN15"></div>
                <div class="ng-field"><label>Desde</label><input id="prDesde" type="date" value="${v('desde')}"></div>
                <div class="ng-field"><label>Hasta</label><input id="prHasta" type="date" value="${v('hasta')}"></div>
                <div class="ng-field"><label>Compra mínima ($)</label><input id="prMinimo" type="number" min="0" step="0.01" value="${v('minimo') || 0}"></div>
                <div class="ng-field"><label>Tope de usos (0 = sin tope)</label><input id="prTope" type="number" min="0" value="${v('tope') || 0}"></div>
            </div>
            <div class="ng-aviso" id="prAviso"></div>`;

        abrirPromoModal(p ? 'Editar promoción' : 'Nueva promoción', cuerpo,
            `<button class="btn btn--ghost" onclick="promoCerrar()">Cancelar</button>
             <button class="btn btn--primary" id="prGuardar">${p ? 'Guardar cambios' : 'Crear campaña'}</button>`);

        const revisar = () => {
            const tipo = gid('prTipo').value;
            const valor = Number(gid('prValor').value) || 0;
            const av = gid('prAviso');
            if (tipo === 'pct' && valor > 15) {
                av.className = 'ng-aviso ng-aviso--warn';
                av.innerHTML = `<b>Ojo con el margen.</b> Tu margen típico es 38%. Un ${valor}% deja ${(38 - valor).toFixed(1)}% — si el costo sube, vendés a pérdida.`;
            } else if (tipo === 'pct' && valor > 0) {
                av.className = 'ng-aviso';
                av.innerHTML = `Descuento del ${valor}%. Margen estimado después: ${(38 - valor).toFixed(1)}%.`;
            } else {
                av.className = 'ng-aviso';
                av.innerHTML = '';
            }
        };
        gid('prTipo').onchange = revisar;
        gid('prValor').oninput = revisar;
        revisar();

        gid('prGuardar').onclick = async () => {
            const nombre = gid('prNombre').value.trim();
            if (nombre.length < 3) { if (typeof toast === 'function') toast('Escribí el nombre de la campaña', true); return; }
            const datos = {
                nombre,
                tipo: gid('prTipo').value,
                valor: Number(gid('prValor').value) || 0,
                alcance: gid('prAlcance').value,
                objetivo: gid('prObjetivo').value,
                codigo: gid('prCodigo').value.trim().toUpperCase(),
                desde: gid('prDesde').value,
                hasta: gid('prHasta').value,
                minimo: Number(gid('prMinimo').value) || 0,
                tope: Number(gid('prTope').value) || 0,
                acumulable: false
            };
            try {
                if (ES_REAL()) {
                    const fila = Object.assign({}, p || {}, datos);
                    await guardarReal(fila, !p);
                } else {
                    if (p) Object.assign(p, datos);
                    else promos.push(Object.assign({ id: 'promo-' + Date.now().toString(36), usos: 0, estado: 'activa' }, datos));
                    guardar(promos);
                }
                promoCerrar();
                await render();
                if (typeof toast === 'function') toast(p ? 'Campaña actualizada' : 'Campaña creada');
            } catch (e) {
                if (typeof toast === 'function') toast('No se pudo guardar: ' + e.message, true);
            }
        };
    }

    function abrirPromoModal(titulo, cuerpo, pie) {
        const m = gid('promoModal');
        gid('promoTitulo').textContent = titulo;
        gid('promoBody').innerHTML = cuerpo;
        gid('promoFoot').innerHTML = pie;
        m.classList.add('overlay--on');
    }
    window.promoCerrar = () => gid('promoModal').classList.remove('overlay--on');

    window.renderPromociones = render;
})();
