/* ============================================================
   COMPRAS · facturas de proveedor, líneas y entradas de mercancía
   ------------------------------------------------------------
   Una compra = una factura del proveedor, registrada UNA vez.
   Cada línea puede ser mercancía, insumo o gasto.
   La cabecera vive en fac_recibidas; las líneas en compra_lineas.
   ============================================================ */
(function () {
    'use strict';

    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const money = (n) => '$' + (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const fecha = (iso) => {
        if (!iso) return '—';
        const d = new Date(String(iso).length <= 10 ? iso + 'T12:00:00' : iso);
        return isNaN(d) ? '—' : d.toLocaleDateString('es-SV', { day: '2-digit', month: 'short', year: 'numeric' });
    };

    /* Las 5 categorías del catálogo: existen desde ya, aunque todavía no tengan productos.
       Cuando cargues skincare y maquillaje aparecen solas en el filtro. */
    const CATS_PROD = [
        ['ropa', '👗', 'Ropa'], ['calzado', '👟', 'Calzado'], ['accesorios', '💍', 'Accesorios'],
        ['skincare', '🧴', 'Skincare'], ['maquillaje', '💄', 'Maquillaje']
    ];
    const ETIQ_INS = { empaque: '📦 Empaque', etiqueta: '🏷️ Etiqueta', marca: '💖 Marca', otro: '🔧 Otro' };

    const sinAcentos = (t) => String(t == null ? '' : t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

    const S = {
        tab: 'facturas',          // facturas | registrar | proveedores
        facturas: [],
        lineas: [],               // líneas de la factura abierta
        abierta: null,
        proveedores: [],
        productos: [],
        insumos: [],
        cargando: false,
        error: '',
        filtroProv: null,         // ver las facturas de un proveedor
        borrador: null            // compra en captura
    };

    /* ---------- acceso a la base (REST con la sesión del panel) ---------- */
    function sesion() {
        try {
            const s = JSON.parse(localStorage.getItem('panel_sesion_baratuss') || 'null');
            return (s && (s.access_token || s.token)) || null;
        } catch (e) { return null; }
    }
    async function rest(ruta, opciones) {
        const tok = sesion();
        if (!tok) throw new Error('Iniciá sesión como administradora');
        const o = Object.assign({}, opciones || {});
        o.headers = Object.assign({
            apikey: REAL.SB_ANON,
            Authorization: 'Bearer ' + tok,
            'Content-Type': 'application/json'
        }, o.headers || {});
        const r = await fetch(REAL.SB_URL + '/rest/v1/' + ruta, o);
        const txt = await r.text();
        let d = null;
        try { d = txt ? JSON.parse(txt) : null; } catch (e) { d = txt; }
        if (!r.ok) throw new Error((d && (d.message || d.hint)) || ('Error ' + r.status));
        return d;
    }
    const get = (ruta) => rest(ruta, { method: 'GET' });
    const post = (tabla, cuerpo) => rest(tabla, { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(cuerpo) });
    const patch = (ruta, cuerpo) => rest(ruta, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(cuerpo) });

    /* ---------- carga ---------- */
    async function cargar() {
        S.cargando = true; S.error = '';
        pintar();
        try {
            const [fac, prov, inv, ins] = await Promise.all([
                get('fac_recibidas?select=*&order=fecha_emision.desc,id.desc&limit=200'),
                get('proveedores?select=*&order=nombre.asc'),
                get('inventory?select=id,sku,name,stock,cost_price,sizes,colors,category&order=name.asc'),
                get('insumos?select=id,sku,nombre,stock,unidad,costo_unitario&order=nombre.asc')
            ]);
            S.facturas = fac || [];
            S.proveedores = prov || [];
            S.productos = inv || [];
            S.insumos = ins || [];
        } catch (e) {
            S.error = e.message;
        }
        S.cargando = false;
        pintar();
    }

    /* ---------- cálculos ---------- */
    function kpis() {
        const hoy = new Date();
        const mes = hoy.getMonth(), anio = hoy.getFullYear();
        let mesTotal = 0, porPagar = 0, nMes = 0;
        S.facturas.forEach(f => {
            if (f.origen === 'saldo_inicial') return;
            const d = new Date(String(f.fecha_emision || '') + 'T12:00:00');
            const t = Number(f.total) || 0;
            if (!isNaN(d) && d.getMonth() === mes && d.getFullYear() === anio) { mesTotal += t; nMes++; }
            if (f.estado_pago !== 'pagada') porPagar += (t - (Number(f.pagado) || 0));
        });
        return { mesTotal, porPagar, nMes, n: S.facturas.length };
    }

    const nombreProv = (f) => {
        if (f.proveedores && f.proveedores.nombre) return f.proveedores.nombre;
        const p = S.proveedores.find(x => String(x.id) === String(f.proveedor_id));
        return p ? p.nombre : (f.proveedor || 'Sin proveedor');
    };

    const CHIP = {
        pagada: '<span class="ng-badge ng-badge--ok">Pagada</span>',
        parcial: '<span class="ng-badge" style="background:#fff3d6;color:#8a5a1f">Parcial</span>',
        pendiente: '<span class="ng-badge" style="background:#ffe6e0;color:#b9453a">Pendiente</span>'
    };

    /* ---------- pintado ---------- */
    function pintar() {
        const cont = $('comprasRoot');
        if (!cont) return;

        if (S.cargando) { cont.innerHTML = '<div class="ng-vacio">Cargando compras…</div>'; return; }
        if (S.error) {
            cont.innerHTML = `<div class="ng-vacio" style="color:#b9453a">No se pudo cargar: ${esc(S.error)}
                <div style="margin-top:10px"><button class="btn btn--ghost btn--sm" onclick="Compras.cargar()">↻ Reintentar</button></div></div>`;
            return;
        }

        const k = kpis();
        cont.innerHTML = `
            <div class="cmp-kpis">
                <div class="cmp-kpi">
                    <span class="cmp-kpi__ico">🧾</span>
                    <div><div class="cmp-kpi__lab">Compras de este mes</div>
                         <div class="cmp-kpi__val">${money(k.mesTotal)}</div>
                         <div class="cmp-kpi__sub">${k.nMes} factura${k.nMes === 1 ? '' : 's'}</div></div>
                </div>
                <div class="cmp-kpi ${k.porPagar > 0 ? 'is-alert' : ''}">
                    <span class="cmp-kpi__ico">💸</span>
                    <div><div class="cmp-kpi__lab">Por pagar</div>
                         <div class="cmp-kpi__val">${money(k.porPagar)}</div>
                         <div class="cmp-kpi__sub">${k.porPagar > 0 ? 'saldo con proveedores' : 'todo al día'}</div></div>
                </div>
                <div class="cmp-kpi">
                    <span class="cmp-kpi__ico">📚</span>
                    <div><div class="cmp-kpi__lab">Facturas</div>
                         <div class="cmp-kpi__val">${k.n}</div>
                         <div class="cmp-kpi__sub">incluye saldo inicial</div></div>
                </div>
                <div class="cmp-kpi">
                    <span class="cmp-kpi__ico">🏭</span>
                    <div><div class="cmp-kpi__lab">Proveedores</div>
                         <div class="cmp-kpi__val">${S.proveedores.length}</div>
                         <div class="cmp-kpi__sub">${S.proveedores.filter(x => !x.nit).length} sin NIT</div></div>
                </div>
            </div>

            <div class="cmp-tabs">
                <button class="cmp-tab ${S.tab === 'facturas' ? 'is-on' : ''}" data-cmp-tab="facturas">🧾 Facturas recibidas</button>
                <button class="cmp-tab ${S.tab === 'registrar' ? 'is-on' : ''}" data-cmp-tab="registrar">＋ Registrar compra</button>
                <button class="cmp-tab ${S.tab === 'proveedores' ? 'is-on' : ''}" data-cmp-tab="proveedores">🏭 Proveedores</button>
            </div>

            <div id="cmpCuerpo">${cuerpo()}</div>
        `;
    }

    function cuerpo() {
        if (S.tab === 'registrar') return vistaRegistrar();
        if (S.tab === 'proveedores') return vistaProveedores();
        return vistaFacturas();
    }

    function vistaFacturas() {
        if (!S.facturas.length) return '<div class="ng-vacio">Todavía no hay facturas registradas.</div>';
        const filtro = S.filtroProv ? S.proveedores.find(p => String(p.id) === String(S.filtroProv)) : null;
        const lista = filtro ? S.facturas.filter(f => String(f.proveedor_id) === String(filtro.id)) : S.facturas;
        const chipFiltro = filtro ? `<div class="cmp-nota" style="margin-bottom:10px">Facturas de <b>${esc(filtro.nombre)}</b> · ${lista.length}
            <button class="btn btn--ghost btn--xs" id="cmpQuitarFiltro" style="margin-left:8px">ver todas</button></div>` : '';
        if (filtro && !lista.length) return chipFiltro + '<div class="ng-vacio">Este proveedor todavía no tiene facturas registradas.</div>';
        return chipFiltro + `
            <div class="cmp-card">
            <table class="cmp-tabla">
                <thead><tr>
                    <th>Fecha</th><th>Proveedor</th><th>Documento</th>
                    <th class="num">Total</th><th>Pago</th><th></th>
                </tr></thead>
                <tbody>
                ${lista.map(f => `
                    <tr>
                        <td>${fecha(f.fecha_emision)}</td>
                        <td><b>${esc(nombreProv(f))}</b>
                            ${f.origen === 'saldo_inicial' ? '<div class="ng-mini">inventario de arranque</div>' : (f.nit_proveedor ? `<div class="ng-mini">NIT ${esc(f.nit_proveedor)}</div>` : '')}</td>
                        <td>${esc(f.tipo || '—')} ${esc(f.numero || '')}
                            <div class="ng-mini">${esc(f.numero_control || 'sin número de control')}</div></td>
                        <td class="num"><b>${money(f.total)}</b></td>
                        <td>${CHIP[f.estado_pago] || CHIP.pendiente}</td>
                        <td style="text-align:right"><button class="btn btn--ghost btn--xs" data-cmp-ver="${f.id}">Ver</button></td>
                    </tr>`).join('')}
                </tbody>
            </table></div>`;
    }

    /* ---------- opciones del vínculo: buscador + categoría ---------- */
    function opcionesRef(l) {
        const cat = (S.borrador && S.borrador.catFiltro) || '';
        const q = sinAcentos(l.buscar || '');
        let html = '<option value="">' + (l.clasificacion === 'gasto' ? '—' : '— sin vincular —') + '</option>';

        if (l.clasificacion === 'gasto') return html;

        if (l.clasificacion === 'insumo') {
            html += `<option value="nuevo" ${l.ref === 'nuevo' ? 'selected' : ''}>＋ Crear insumo nuevo…</option>`;
            const items = (S.insumos || []).filter(x => !q || sinAcentos(x.nombre + ' ' + (x.categoria || '')).includes(q));
            const grupos = {};
            items.forEach(x => { const k = x.categoria || 'otro'; (grupos[k] = grupos[k] || []).push(x); });
            Object.keys(grupos).forEach(k => {
                html += `<optgroup label="${esc(ETIQ_INS[k] || k)} (${grupos[k].length})">`;
                grupos[k].forEach(x => {
                    html += `<option value="i${x.id}" ${l.ref === 'i' + x.id ? 'selected' : ''}>${esc(x.nombre)} · ${esc(x.unidad || 'unidad')}</option>`;
                });
                html += '</optgroup>';
            });
            if (!items.length) html += '<option value="" disabled>— no hay insumos que coincidan —</option>';
            return html;
        }

        const buscar = (p) => !q || sinAcentos([p.name, p.sku, p.category, p.colors,
            Array.isArray(p.sizes) ? p.sizes.join(' ') : p.sizes].filter(Boolean).join(' ')).includes(q);
        const prods = (S.productos || []).filter(p => (!cat || p.category === cat) && buscar(p));
        let puestos = 0;
        CATS_PROD.forEach(([k, ic, txt]) => {
            const del = prods.filter(p => (p.category || '') === k);
            if (!del.length) return;
            puestos += del.length;
            html += `<optgroup label="${ic} ${txt} (${del.length})">`;
            del.forEach(p => {
                html += `<option value="p${p.id}" ${l.ref === 'p' + p.id ? 'selected' : ''}>${esc(p.name)} · ${esc(p.sku || '')}${p.colors ? ' · ' + esc(p.colors) : ''}</option>`;
            });
            html += '</optgroup>';
        });
        const otras = prods.filter(p => !CATS_PROD.some(([k]) => (p.category || '') === k));
        if (otras.length) {
            html += `<optgroup label="🛍️ Sin categoría (${otras.length})">`;
            otras.forEach(p => {
                html += `<option value="p${p.id}" ${l.ref === 'p' + p.id ? 'selected' : ''}>${esc(p.name)} · ${esc(p.sku || '')}</option>`;
            });
            html += '</optgroup>';
        }
        if (!puestos && !otras.length) {
            html += '<option value="" disabled>— nada coincide con la búsqueda —</option>';
        }
        return html;
    }

    function vistaProveedores() {
        const form = `
            <div class="cmp-card" id="cmpProvCaja" hidden style="margin-bottom:14px">
                <div class="cmp-cardHead">
                    <h3>Nuevo proveedor</h3>
                    <p>Con estos datos la compra después se puede declarar como crédito fiscal.</p>
                </div>
                <div class="cmp-grid">
                    <label class="cmp-lab">Nombre o razón social *
                        <input id="prvNombre" class="cmp-in" placeholder="Distribuidora La Moda"></label>
                    <label class="cmp-lab">NIT
                        <input id="prvNit" class="cmp-in" placeholder="0614-123456-101-2"></label>
                    <label class="cmp-lab">NRC
                        <input id="prvNrc" class="cmp-in" placeholder="123456-7"></label>
                    <label class="cmp-lab">Giro
                        <input id="prvGiro" class="cmp-in" placeholder="Venta de ropa al por mayor"></label>
                    <label class="cmp-lab">Con quién se habla
                        <input id="prvContacto" class="cmp-in" placeholder="Doña Marta"></label>
                    <label class="cmp-lab">Teléfono
                        <input id="prvTel" class="cmp-in" placeholder="2222-3333"></label>
                    <label class="cmp-lab">Correo
                        <input id="prvMail" class="cmp-in" placeholder="ventas@proveedor.com"></label>
                    <label class="cmp-lab">Dirección
                        <input id="prvDir" class="cmp-in" placeholder="San Salvador"></label>
                    <label class="cmp-lab">Días de crédito
                        <input id="prvPlazo" class="cmp-in cmp-in--n" type="number" min="0" step="1" value="0"></label>
                </div>
                <div class="cmp-acciones">
                    <span class="cmp-nota">El NIT y el NRC se pueden dejar vacíos, pero sin ellos la compra no es deducible.</span>
                    <div style="display:flex;gap:8px">
                        <button class="btn btn--ghost" id="prvCancelar">Cancelar</button>
                        <button class="btn btn--primary" id="prvGuardar">Guardar proveedor</button>
                    </div>
                </div>
            </div>`;

        const boton = `<div class="page-head" style="margin-bottom:12px">
                <div><h2 style="margin:0;font-size:1rem">🏭 Proveedores</h2>
                <p style="margin:3px 0 0;font-size:.78rem;color:#a08d87">Son los que aparecen en el desplegable al registrar una compra.</p></div>
                <div><button class="btn btn--primary btn--sm" id="prvNuevo">＋ Nuevo proveedor</button></div>
            </div>`;

        if (!S.proveedores.length) {
            return boton + form + `<div class="cmp-card cmp-vacio">Todavía no hay proveedores.<br>
                <button class="btn btn--primary" id="prvNuevo2" style="margin-top:12px">＋ Agregar el primero</button></div>`;
        }

        return boton + form + `
            <div class="cmp-card">
            <table class="cmp-tabla">
                <thead><tr><th>Proveedor</th><th>NIT / NRC</th><th>Contacto</th><th class="num">Compras</th><th class="num">Debe</th><th class="num">Última</th><th></th></tr></thead>
                <tbody>
                ${S.proveedores.map(p => {
                    const compras = S.facturas.filter(f => String(f.proveedor_id) === String(p.id))
                        .sort((a, b2) => String(b2.fecha_emision).localeCompare(String(a.fecha_emision)));
                    const total = compras.reduce((a, f) => a + (Number(f.total) || 0), 0);
                    const debe = compras.filter(f => f.estado_pago !== 'pagada')
                        .reduce((a, f) => a + Math.max(0, (Number(f.total) || 0) - (Number(f.pagado) || 0)), 0);
                    const ultima = compras[0] ? fecha(compras[0].fecha_emision) : null;
                    const tel = String(p.telefono || '').replace(/[^0-9]/g, '');
                    return `<tr>
                        <td><b>${esc(p.nombre)}</b>${p.activo === false ? ' <span class="ng-mini">(inactivo)</span>' : ''}
                            ${p.giro ? `<div class="ng-mini">${esc(p.giro)}</div>` : ''}</td>
                        <td>${p.nit ? esc(p.nit) : '<span class="ng-mini" style="color:#b9453a">falta NIT</span>'}
                            ${p.nrc ? `<div class="ng-mini">NRC ${esc(p.nrc)}</div>` : ''}</td>
                        <td>${esc(p.contacto || '—')}
                            <div class="ng-mini">${tel ? `<a href="tel:${tel}" style="color:inherit">${esc(p.telefono)}</a>` : ''}
                            ${tel ? ` · <a href="https://wa.me/503${tel}" target="_blank" rel="noopener" style="color:inherit">WhatsApp</a>` : ''}
                            ${p.email ? `<div>${esc(p.email)}</div>` : ''}</div></td>
                        <td class="num">${compras.length}<div class="ng-mini">${money(total)}</div></td>
                        <td class="num">${debe > 0 ? `<b style="color:#b9453a">${money(debe)}</b><div class="ng-mini">por pagar</div>` : '<span class="ng-mini" style="color:#2f8f5b">al día</span>'}</td>
                        <td class="num">${ultima ? `<span class="ng-mini">${ultima}</span>` : '<span class="ng-mini">—</span>'}</td>
                        <td style="text-align:right;white-space:nowrap">
                            <button class="btn btn--ghost btn--xs" data-cmp-verprov="${p.id}">Compras</button>
                            <button class="btn btn--ghost btn--xs" data-cmp-prov="${p.id}">✎</button>
                        </td>
                    </tr>`;
                }).join('')}
                </tbody>
            </table></div>
            <p class="ng-mini" style="margin-top:10px">El NIT y el NRC son los que permiten que la compra sea deducible. Si un proveedor no los tiene, se guarda igual pero queda marcado.</p>`;
    }

    /* ---------- registrar compra ---------- */
    function borradorNuevo() {
        return {
            proveedor_id: '', tipo: 'CCF', numero: '', numero_control: '',
            fecha_emision: new Date().toISOString().slice(0, 10),
            fecha_recepcion: new Date().toISOString().slice(0, 10),
            iva: 0, descuento: 0, estado_pago: 'pendiente', observaciones: '', sumarColores: false,
            foto_url: null, pdf_url: null,
            catFiltro: '',
            lineas: [{ desc: '', clasificacion: 'mercancia', ref: '', cant: 1, costo: 0, sumar: true, buscar: '' }]
        };
    }

    function vistaRegistrar() {
        if (!S.borrador) S.borrador = borradorNuevo();
        const b = S.borrador;

        const opcionesProv = ['<option value="">— elegir proveedor —</option>']
            .concat(S.proveedores.map(p => `<option value="${p.id}" ${String(b.proveedor_id) === String(p.id) ? 'selected' : ''}>${esc(p.nombre)}</option>`)).join('');

        const total = b.lineas.reduce((a, l) => a + (Number(l.cant) || 0) * (Number(l.costo) || 0), 0);

        return `
        <div class="cmp-card">
            <div class="cmp-cardHead">
                <h3>Registrar una compra</h3>
                <p>Una línea por cada artículo de la factura. Si trae 3 vestidos y 50 bolsas, son <b>2 líneas</b>:
                   una con «Va a: Mercancía» y otra con «Va a: Insumo».</p>
            </div>
            <div class="cmp-grid">
                <label class="cmp-lab">Proveedor
                    <select id="cmpProv" class="cmp-in">${opcionesProv}</select></label>
                <label class="cmp-lab">Tipo de documento
                    <select id="cmpTipo" class="cmp-in">
                        ${['CCF', 'FACTURA', 'RECIBO', 'SIN-DOC'].map(t => `<option ${b.tipo === t ? 'selected' : ''}>${t}</option>`).join('')}
                    </select></label>
                <label class="cmp-lab">N° de control
                    <input id="cmpCtrl" class="cmp-in" value="${esc(b.numero_control)}" placeholder="A1B2-0001"></label>

                <label class="cmp-lab">N° de factura
                    <input id="cmpNum" class="cmp-in" value="${esc(b.numero)}"></label>
                <label class="cmp-lab">Fecha de la factura
                    <input id="cmpFecha" type="date" class="cmp-in" value="${esc(b.fecha_emision)}"></label>
                <label class="cmp-lab">Llegó a bodega
                    <input id="cmpRecep" type="date" class="cmp-in" value="${esc(b.fecha_recepcion)}"></label>
            </div>

            <div class="cmp-secHead">
                <b>Líneas de la factura</b>
                <button class="btn btn--ghost btn--sm" id="cmpAddLinea">＋ Agregar línea</button>
            </div>

            <div class="cmp-cats" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
                <span class="cmp-nota" style="margin-right:2px">Buscar en:</span>
                <button class="btn btn--xs ${!b.catFiltro ? 'btn--primary' : 'btn--ghost'}" data-cmp-cat="">Todas (${S.productos.length})</button>
                ${CATS_PROD.map(([k, ic, txt]) => {
                    const n = S.productos.filter(p => (p.category || '') === k).length;
                    return `<button class="btn btn--xs ${b.catFiltro === k ? 'btn--primary' : 'btn--ghost'}" data-cmp-cat="${k}" ${n ? '' : 'style="opacity:.55"'}>${ic} ${txt} (${n})</button>`;
                }).join('')}
            </div>

            <div class="cmp-lineasWrap">
            <table class="cmp-tabla cmp-tabla--lineas">
                <thead><tr>
                    <th style="width:30%">Descripción</th><th style="width:15%">Va a</th><th>Producto / insumo</th>
                    <th class="num" style="width:80px">Cant.</th><th class="num" style="width:100px">Costo</th><th class="num" style="width:90px">Total</th><th style="width:40px"></th>
                </tr></thead>
                <tbody>
                ${b.lineas.map((l, i) => `
                    <tr>
                        <td><input class="cmp-in" data-cmp-l="desc" data-i="${i}" value="${esc(l.desc)}" placeholder="Vestido Margaritas M/L"></td>
                        <td><select class="cmp-in" data-cmp-l="clasificacion" data-i="${i}">
                                <option value="mercancia" ${l.clasificacion === 'mercancia' ? 'selected' : ''}>Mercancía</option>
                                <option value="insumo" ${l.clasificacion === 'insumo' ? 'selected' : ''}>Insumo</option>
                                <option value="gasto" ${l.clasificacion === 'gasto' ? 'selected' : ''}>Gasto</option>
                            </select></td>
                        <td>
                            ${l.clasificacion === 'gasto'
                                ? '<span class="ng-mini">—</span>'
                                : `<input class="cmp-in" data-cmp-buscar="${i}" value="${esc(l.buscar || '')}"
                                        placeholder="buscar: nombre, código, color" style="margin-bottom:6px;font-size:.76rem">
                                   <select class="cmp-in" data-cmp-l="ref" data-i="${i}" data-sel="${i}">${opcionesRef(l)}</select>`}
                            ${l.clasificacion === 'mercancia' ? `<input class="cmp-in" style="margin-top:6px;font-size:.76rem" data-cmp-l="color" data-i="${i}" value="${esc(l.color || '')}" placeholder="Color / tono (opcional)">` : ''}
                        </td>
                        <td class="num"><input class="cmp-in cmp-in--n" type="number" min="0" step="1" data-cmp-l="cant" data-i="${i}" value="${l.cant}"></td>
                        <td class="num"><input class="cmp-in cmp-in--n" type="number" min="0" step="0.01" data-cmp-l="costo" data-i="${i}" value="${l.costo}"></td>
                        <td class="num">${money((Number(l.cant) || 0) * (Number(l.costo) || 0))}</td>
                        <td><button class="btn btn--ghost btn--xs" data-cmp-del="${i}" title="Quitar">✕</button></td>
                    </tr>`).join('')}
                </tbody>
            </table></div>

            <div class="cmp-card" style="margin-top:14px">
                <div class="cmp-cardHead" style="padding:0 0 10px;border:none">
                    <h3 style="font-size:.86rem">📎 La factura en papel</h3>
                    <p>Subí la foto o el PDF tal como te la dieron. Queda guardada como respaldo de lo que se pagó.</p>
                </div>
                <div class="cmp-grid">
                    <label class="cmp-lab">Foto de la factura
                        <input id="cmpFoto" class="cmp-in" type="file" accept="image/*" style="padding:7px 8px;height:auto">
                        <span class="cmp-nota" id="cmpFotoEstado">${b.foto_url ? '✅ foto cargada' : 'JPG o PNG del papel'}</span>
                    </label>
                    <label class="cmp-lab">Documento (PDF o XML)
                        <input id="cmpDoc" class="cmp-in" type="file" accept="application/pdf,text/xml,application/xml,.xml" style="padding:7px 8px;height:auto">
                        <span class="cmp-nota" id="cmpDocEstado">${b.pdf_url ? '✅ documento cargado' : 'PDF o XML del proveedor'}</span>
                    </label>
                </div>
                ${(b.foto_url || b.pdf_url) ? `<div class="cmp-nota" style="margin-top:6px">
                    ${b.foto_url ? `<a href="${esc(b.foto_url)}" target="_blank" rel="noopener">📷 ver la foto</a>` : ''}
                    ${b.foto_url && b.pdf_url ? ' · ' : ''}
                    ${b.pdf_url ? `<a href="${esc(b.pdf_url)}" target="_blank" rel="noopener">📄 ver el documento</a>` : ''}</div>` : ''}
            </div>

            <div class="cmp-cierre">
            <div class="cmp-grid" style="margin-top:0">
                <label class="cmp-lab">Estado de pago
                    <select id="cmpPago" class="cmp-in">
                        ${[['pendiente', 'Pendiente'], ['parcial', 'Pago parcial'], ['pagada', 'Pagada']].map(([v, t]) => `<option value="${v}" ${b.estado_pago === v ? 'selected' : ''}>${t}</option>`).join('')}
                    </select></label>
                <label class="cmp-lab">Observaciones
                    <input id="cmpObs" class="cmp-in" value="${esc(b.observaciones)}" placeholder="opcional"></label>
                <label class="cmp-lab" style="text-transform:none;letter-spacing:normal;font-weight:500;color:#6d5a55;font-size:.78rem;display:flex;gap:8px;align-items:flex-start;margin-top:26px">
                    <input id="cmpSumarColores" type="checkbox" ${b.sumarColores ? 'checked' : ''} style="width:16px;height:16px;accent-color:#ff9686;margin-top:2px">
                    <span>Agregar los colores nuevos a la ficha del producto</span>
                </label>
            </div>
            <div class="cmp-resumen">
                <div class="cmp-resumen__row"><span>Subtotal</span><b id="cmpSub">${money(total)}</b></div>
                <div class="cmp-resumen__row"><span>IVA 13%</span><b id="cmpIva">${money(Math.round(total * 0.13 * 100) / 100)}</b></div>
                <div class="cmp-resumen__row cmp-resumen__row--tot"><span>Total</span><b id="cmpTot">${money(total + Math.round(total * 0.13 * 100) / 100)}</b></div>
            </div>
            </div>

            <div class="cmp-acciones">
                <span class="cmp-nota">Las líneas de <b>mercancía</b> suman al stock · las de <b>insumo</b> al insumo · las de <b>gasto</b> solo quedan en la factura.</span>
                <div style="display:flex;gap:8px">
                    <button class="btn btn--ghost" id="cmpCancelar">Cancelar</button>
                    <button class="btn btn--primary" id="cmpGuardar">💾 Guardar compra</button>
                </div>
            </div>
        </div>`;
    }

    /* ---------- ver factura ---------- */
    async function verFactura(id) {
        const f = S.facturas.find(x => String(x.id) === String(id));
        if (!f) return;
        S.abierta = f; S.lineas = [];
        pintarDetalle();
        try {
            S.lineas = await get('compra_lineas?fac_recibida_id=eq.' + id + '&order=linea_no.asc') || [];
        } catch (e) { S.lineas = []; }
        pintarDetalle();
    }

    function pintarDetalle() {
        const f = S.abierta;
        let cont = $('cmpDetalle');
        if (!cont) {
            cont = document.createElement('div');
            cont.id = 'cmpDetalle';
            cont.className = 'ng-modal';
            document.body.appendChild(cont);
        }
        if (!f) { cont.remove(); return; }

        const totalLineas = S.lineas.reduce((a, l) => a + (Number(l.total_linea) || 0), 0);
        cont.innerHTML = `
            <div class="ng-modal__box" style="max-width:760px">
                <div class="ng-modal__head">
                    <b>${esc(f.tipo || '')} ${esc(f.numero || '')} · ${esc(nombreProv(f))}</b>
                    <button class="btn btn--ghost btn--xs" id="cmpCerrarDet">✕</button>
                </div>
                <div class="ng-modal__body">
                    <div class="ng-grid3" style="gap:10px;font-size:.8rem">
                        <div><span class="ng-mini">Emisión</span><br>${fecha(f.fecha_emision)}</div>
                        <div><span class="ng-mini">Recepción</span><br>${fecha(f.fecha_recepcion || f.fecha_emision)}</div>
                        <div><span class="ng-mini">Estado</span><br>${CHIP[f.estado_pago] || CHIP.pendiente}</div>
                        <div><span class="ng-mini">N° control</span><br>${esc(f.numero_control || '—')}</div>
                        <div><span class="ng-mini">NIT proveedor</span><br>${esc(f.nit_proveedor || '—')}</div>
                        <div><span class="ng-mini">Origen</span><br>${f.origen === 'saldo_inicial' ? 'Inventario de arranque' : 'Compra'}</div>
                    </div>
                    <table class="tbl" style="margin-top:14px">
                        <thead><tr><th>#</th><th>Descripción</th><th>Va a</th><th></th><th class="num">Cant.</th><th class="num">Costo</th><th class="num">Total</th></tr></thead>
                        <tbody>
                        ${(S.lineas || []).map(l => `<tr>
                            <td>${l.linea_no}</td>
                            <td>${esc(l.descripcion_original)}
                                ${(l.tallas && l.tallas.length) ? `<div class="ng-mini">tallas ${esc(l.tallas.join(' · '))}</div>` : ''}</td>
                            <td><span class="ng-mini">${esc(l.clasificacion)}</span></td>
                            <td>${l.clasificacion === 'mercancia' ? `<button class="btn btn--ghost btn--xs" data-cmp-tag="${l.id}" title="Imprimir etiquetas de esta línea">🏷</button>` : ''}</td>
                            <td class="num">${l.cantidad_facturada}</td>
                            <td class="num">${money(l.precio_unitario)}</td>
                            <td class="num">${money(l.total_linea)}</td>
                        </tr>`).join('') || '<tr><td colspan="7" class="ng-mini">Cargando líneas…</td></tr>'}
                        </tbody>
                    </table>
                    <div style="text-align:right;margin-top:12px;font-size:.9rem">
                        Líneas: <b>${money(totalLineas)}</b> · IVA: <b>${money(f.iva)}</b> · Total factura: <b>${money(f.total)}</b>
                        ${Number(f.pagado) ? `<div class="ng-mini">Pagado ${money(f.pagado)} · saldo ${money((Number(f.total) || 0) - (Number(f.pagado) || 0))}</div>` : ''}
                    </div>
                </div>
                <div class="ng-modal__foot">
                    ${f.foto_url ? `<a class="btn btn--ghost btn--sm" href="${esc(f.foto_url)}" target="_blank" rel="noopener">📷 Ver foto</a>` : ''}
                    ${f.pdf_url ? `<a class="btn btn--ghost btn--sm" href="${esc(f.pdf_url)}" target="_blank" rel="noopener">📄 Ver documento</a>` : ''}
                    ${f.estado_pago !== 'pagada' ? `<button class="btn btn--primary btn--sm" data-cmp-pagar="${f.id}">✓ Marcar pagada</button>` : ''}
                    <button class="btn btn--ghost btn--sm" id="cmpCerrarDet2">Cerrar</button>
                </div>
            </div>`;
    }

    /* ---------- guardar ---------- */
    async function guardar() {
        const b = S.borrador;
        const btn = $('cmpGuardar');
        const lineasOk = b.lineas.filter(l => (Number(l.cant) || 0) > 0 && (l.desc || l.ref));
        if (!b.proveedor_id) return alert('Elegí el proveedor.');
        if (!lineasOk.length) return alert('Agregá al menos una línea con cantidad.');

        const sinVincular = lineasOk.filter(l => (l.clasificacion === 'mercancia' || l.clasificacion === 'insumo') && !l.ref);
        if (sinVincular.length) {
            return alert('Estas líneas no están vinculadas, así que no van a sumar a ningún inventario:\n\n· ' +
                sinVincular.map(l => l.desc || '(sin descripción)').join('\n· ') +
                '\n\nElegí el producto o insumo en la columna «Producto o insumo», o cambiá la línea a «Gasto» si no entra al inventario.');
        }

        btn.disabled = true; btn.textContent = 'Guardando…';
        try {
            const prov = S.proveedores.find(p => String(p.id) === String(b.proveedor_id));
            const subtotal = lineasOk.reduce((a, l) => a + (Number(l.cant) || 0) * (Number(l.costo) || 0), 0);
            const iva = Math.round(subtotal * 0.13 * 100) / 100;

            const [fac] = await post('fac_recibidas', {
                tipo: b.tipo, numero: b.numero || null, numero_control: b.numero_control || null,
                fecha_emision: b.fecha_emision, fecha_recepcion: b.fecha_recepcion,
                proveedor_id: Number(b.proveedor_id), proveedor: prov ? prov.nombre : null,
                nit_proveedor: prov ? (prov.nit || null) : null,
                items: lineasOk.map(l => ({ descripcion: l.desc, cantidad: Number(l.cant), costo: Number(l.costo) })),
                subtotal, iva, total: Math.round((subtotal + iva) * 100) / 100,
                estado_pago: b.estado_pago, pagado: b.estado_pago === 'pagada' ? Math.round((subtotal + iva) * 100) / 100 : 0,
                descuento: 0, origen: 'proveedor', observaciones: b.observaciones || null,
                foto_url: b.foto_url || null, pdf_url: b.pdf_url || null,
                registrado_por: 'admin'
            });

            let n = 0;
            for (const l of lineasOk) {
                n++;
                const esIns = l.clasificacion === 'insumo';
                const esMer = l.clasificacion === 'mercancia';
                const idInv = esMer && String(l.ref).startsWith('p') ? Number(l.ref.slice(1)) : null;

                /* insumo nuevo: se crea en el momento, con esta misma compra */
                let idIns = null;
                if (esIns && l.ref === 'nuevo') {
                    const creado = await post('insumos', {
                        sku: 'INS-' + Date.now().toString(36).toUpperCase().slice(-6),
                        nombre: String(l.desc || 'Insumo nuevo').slice(0, 80),
                        categoria: 'otro', unidad: 'unidad',
                        stock: 0, minimo: 0, costo_unitario: Number(l.costo) || 0, activo: true
                    });
                    const fila = Array.isArray(creado) ? creado[0] : creado;
                    idIns = fila && fila.id;
                    if (idIns) S.insumos.push({ id: idIns, nombre: fila.nombre, unidad: 'unidad', stock: 0, costo_unitario: fila.costo_unitario });
                } else if (esIns && String(l.ref).startsWith('i')) {
                    idIns = Number(l.ref.slice(1));
                }
                const total = Math.round((Number(l.cant) || 0) * (Number(l.costo) || 0) * 100) / 100;

                await post('compra_lineas', {
                    fac_recibida_id: fac.id, linea_no: n,
                    descripcion_original: l.desc || (idInv ? (S.productos.find(p => p.id === idInv) || {}).name : '') || (idIns ? ((S.insumos.find(x => x.id === idIns) || {}).nombre || '') : ''),
                    clasificacion: l.clasificacion,
                    inventory_id: idInv, insumo_id: idIns,
                    cantidad_facturada: Number(l.cant) || 0,
                    unidad: esIns ? ((S.insumos.find(s => s.id === idIns) || {}).unidad || 'unidad') : 'unidad',
                    precio_unitario: Number(l.costo) || 0, total_linea: total,
                    tallas: idInv ? ((S.productos.find(p => p.id === idInv) || {}).sizes || null) : null,
                    color: l.color ? String(l.color).trim() : null
                });

                /* entrada al inventario */
                /* el color nuevo entra a la ficha del producto solo si lo pidió */
                if (esMer && idInv && l.color && b.sumarColores) {
                    const prod = S.productos.find(x => x.id === idInv);
                    const actuales = String(prod.colors || '').split(',').map(x => x.trim()).filter(Boolean);
                    const nuevoColor = String(l.color).trim();
                    if (nuevoColor && !actuales.some(c => c.toLowerCase() === nuevoColor.toLowerCase())) {
                        const csv = actuales.concat([nuevoColor]).join(', ');
                        await patch('inventory?id=eq.' + idInv, { colors: csv });
                        prod.colors = csv;
                    }
                }

                if (esMer && idInv && l.sumar !== false) {
                    const p = S.productos.find(x => x.id === idInv);
                    const nuevo = (Number(p.stock) || 0) + (Number(l.cant) || 0);
                    await patch('inventory?id=eq.' + idInv, { stock: nuevo });
                    p.stock = nuevo;
                    await post('inventory_movements', {
                        inventory_id: idInv, tipo: 'entrada', cantidad: Number(l.cant) || 0,
                        proveedor_id: Number(b.proveedor_id), costo_unitario: Number(l.costo) || 0,
                        motivo: 'Compra ' + (b.numero_control || b.numero || fac.id), creado_por: 'admin'
                    });
                }
                if (esIns && idIns && l.sumar !== false) {
                    const s = S.insumos.find(x => x.id === idIns);
                    const nuevo = (Number(s.stock) || 0) + (Number(l.cant) || 0);
                    await patch('insumos?id=eq.' + idIns, { stock: nuevo });
                    s.stock = nuevo;
                    await post('insumos_movimientos', {
                        insumo_id: idIns, tipo: 'entrada', cantidad: Number(l.cant) || 0,
                        motivo: 'Compra ' + (b.numero_control || b.numero || fac.id), creado_por: 'admin'
                    });
                }
            }

            S.borrador = null;
            S.tab = 'facturas';
            await cargar();
            if (typeof toast === 'function') toast('🧾 Compra guardada');
        } catch (e) {
            alert('No se pudo guardar: ' + e.message);
            btn.disabled = false; btn.textContent = '💾 Guardar compra';
        }
    }

    /* ---------- eventos ---------- */
    function enlazar() {
        document.addEventListener('click', async (ev) => {
            const t = ev.target.closest && ev.target.closest('[data-cmp-tab],[data-cmp-ver],[data-cmp-pagar],[data-cmp-prov]');
            if (t && t.hasAttribute('data-cmp-tab')) {
                S.tab = t.getAttribute('data-cmp-tab');
                if (S.tab === 'registrar' && !S.borrador) S.borrador = borradorNuevo();
                pintar(); return;
            }
            if (t && t.hasAttribute('data-cmp-ver')) { verFactura(t.getAttribute('data-cmp-ver')); return; }
            if (t && t.hasAttribute('data-cmp-pagar')) {
                const id = t.getAttribute('data-cmp-pagar');
                if (!confirm('¿Marcar esta factura como pagada?')) return;
                try {
                    await patch('fac_recibidas?id=eq.' + id, { estado_pago: 'pagada', pagado: (S.abierta && S.abierta.total) || 0 });
                    await cargar();
                    if (S.abierta) { S.abierta.estado_pago = 'pagada'; pintarDetalle(); }
                } catch (e) { alert('No se pudo: ' + e.message); }
                return;
            }
            if (t && t.hasAttribute('data-cmp-prov')) { editarProv(t.getAttribute('data-cmp-prov')); return; }

            const catBtn = ev.target.closest && ev.target.closest('[data-cmp-cat]');
            if (catBtn && S.borrador) {
                S.borrador.catFiltro = catBtn.getAttribute('data-cmp-cat') || '';
                pintar();
                return;
            }

            const id = ev.target.id;
            if (id === 'prvNuevo' || id === 'prvNuevo2') {
                const c = $('cmpProvCaja');
                if (c) { c.hidden = false; const n = $('prvNombre'); if (n) n.focus(); }
                return;
            }
            if (id === 'prvCancelar') { const c = $('cmpProvCaja'); if (c) c.hidden = true; return; }
            if (id === 'prvGuardar') { guardarProveedor(); return; }
            if (id === 'cmpQuitarFiltro') { S.filtroProv = null; pintar(); return; }
            const tag = ev.target.getAttribute && ev.target.getAttribute('data-cmp-tag');
            if (tag) { imprimirEtiquetas(tag); return; }
            const verProv = ev.target.getAttribute && ev.target.getAttribute('data-cmp-verprov');
            if (verProv) { S.filtroProv = verProv; S.tab = 'facturas'; pintar(); return; }
            if (id === 'cmpCerrarDet' || id === 'cmpCerrarDet2') { S.abierta = null; pintarDetalle(); return; }
            if (id === 'cmpAddLinea') {
                S.borrador.lineas.push({ desc: '', clasificacion: 'mercancia', ref: '', cant: 1, costo: 0, sumar: true, buscar: '' });
                pintar(); return;
            }
            if (id === 'cmpCancelar') { S.borrador = null; S.tab = 'facturas'; pintar(); return; }
            if (id === 'cmpGuardar') { guardar(); return; }

            const del = ev.target.closest && ev.target.closest('[data-cmp-del]');
            if (del) {
                const i = Number(del.getAttribute('data-cmp-del'));
                S.borrador.lineas.splice(i, 1);
                if (!S.borrador.lineas.length) S.borrador.lineas.push({ desc: '', clasificacion: 'mercancia', ref: '', cant: 1, costo: 0, sumar: true, buscar: '' });
                pintar(); return;
            }
        });

        document.addEventListener('input', (ev) => {
            const el = ev.target;
            if (el.id === 'cmpProv') { S.borrador.proveedor_id = el.value; return; }
            if (el.id === 'cmpTipo') { S.borrador.tipo = el.value; return; }
            if (el.id === 'cmpNum') { S.borrador.numero = el.value; return; }
            if (el.id === 'cmpCtrl') { S.borrador.numero_control = el.value; return; }
            if (el.id === 'cmpFecha') { S.borrador.fecha_emision = el.value; return; }
            if (el.id === 'cmpRecep') { S.borrador.fecha_recepcion = el.value; return; }
            if (el.id === 'cmpPago') { S.borrador.estado_pago = el.value; return; }
            if (el.id === 'cmpObs') { S.borrador.observaciones = el.value; return; }
            if (el.id === 'cmpFoto') { adjuntar('foto'); return; }
            if (el.id === 'cmpDoc') { adjuntar('doc'); return; }
            if (el.id === 'cmpSumarColores') { S.borrador.sumarColores = el.checked; return; }

            /* buscador de la línea: filtra sin repintar la tabla (no pierde el foco) */
            if (el.hasAttribute && el.hasAttribute('data-cmp-buscar') && S.borrador) {
                const i = Number(el.getAttribute('data-cmp-buscar'));
                const l = S.borrador.lineas[i];
                if (!l) return;
                l.buscar = el.value;
                const sel = document.querySelector('[data-sel="' + i + '"]');
                if (!sel) return;
                sel.innerHTML = opcionesRef(l);
                const utiles = [...sel.querySelectorAll('option')].filter(o => o.value && o.value !== 'nuevo' && !o.disabled);
                /* si la búsqueda deja una sola pieza, se vincula sola */
                if (utiles.length === 1 && !l.ref) {
                    l.ref = utiles[0].value;
                    sel.value = l.ref;
                }
                return;
            }

            if (el.hasAttribute && el.hasAttribute('data-cmp-l') && S.borrador) {
                const i = Number(el.getAttribute('data-i'));
                const campo = el.getAttribute('data-cmp-l');
                const l = S.borrador.lineas[i];
                if (!l) return;
                l[campo] = (campo === 'cant' || campo === 'costo') ? Number(el.value) || 0 : el.value;
                if (campo === 'clasificacion') l.ref = '';
                /* repintar solo los totales y la columna de producto sin perder el foco */
                if (campo === 'clasificacion') { pintar(); }
                else {
                    const fila = el.closest('tr');
                    const celda = fila.querySelectorAll('td')[5];
                    if (celda) celda.textContent = money((Number(l.cant) || 0) * (Number(l.costo) || 0));
                    const tot = S.borrador.lineas.reduce((a, x) => a + (Number(x.cant) || 0) * (Number(x.costo) || 0), 0);
                    const ivaN = Math.round(tot * 0.13 * 100) / 100;
                    const s1 = document.getElementById('cmpSub'), s2 = document.getElementById('cmpIva'), s3 = document.getElementById('cmpTot');
                    if (s1) s1.textContent = money(tot);
                    if (s2) s2.textContent = money(ivaN);
                    if (s3) s3.textContent = money(tot + ivaN);
                }
            }
        });
    }

    /* ---------- etiquetas por línea (una por color) ---------- */
    function imprimirEtiquetas(lineaId) {
        const l = (S.lineas || []).find(x => String(x.id) === String(lineaId));
        if (!l) return;
        const prod = S.productos.find(p => String(p.id) === String(l.inventory_id));
        if (!prod) return alert('Esta línea no está vinculada a un producto del inventario.');
        const item = {
            n: prod.name,
            c: l.color || '',
            t: Array.isArray(prod.sizes) ? prod.sizes.join(' / ') : (prod.sizes || ''),
            k: prod.sku || ('P' + prod.id),
            q: Number(l.cantidad_facturada) || 1
        };
        const url = 'etiqueta-producto.html?d=' + encodeURIComponent(JSON.stringify({ items: [item] }));
        const w = window.open(url, '_blank');
        if (!w) alert('El navegador bloqueó la ventana. Permití las ventanas emergentes para imprimir etiquetas.');
    }

    /* ---------- adjuntar la factura (foto o documento) ---------- */
    async function subirArchivo(archivo) {
        const tok = sesion();
        if (!tok) throw new Error('Iniciá sesión como administradora');
        const limpio = String(archivo.name || 'archivo')
            .toLowerCase().replace(/[^a-z0-9.]+/g, '-').slice(-40);
        const ruta = 'fac-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7) + '-' + limpio;
        const r = await fetch(REAL.SB_URL + '/storage/v1/object/facturas/' + ruta, {
            method: 'POST',
            headers: {
                apikey: REAL.SB_ANON,
                Authorization: 'Bearer ' + tok,
                'Content-Type': archivo.type || 'application/octet-stream',
                'x-upsert': 'true'
            },
            body: archivo
        });
        if (!r.ok) {
            const t = await r.text();
            throw new Error(t && t.length < 200 ? t : ('no se pudo subir (' + r.status + ')'));
        }
        return REAL.SB_URL + '/storage/v1/object/public/facturas/' + ruta;
    }

    async function adjuntar(que) {
        const el = que === 'foto' ? $('cmpFoto') : $('cmpDoc');
        const estado = que === 'foto' ? $('cmpFotoEstado') : $('cmpDocEstado');
        const archivo = el && el.files && el.files[0];
        if (!archivo) return;
        if (archivo.size > 12 * 1024 * 1024) {
            if (estado) estado.textContent = '⚠️ el archivo pasa de 12 MB';
            return;
        }
        if (estado) estado.textContent = '⏳ subiendo…';
        try {
            const url = await subirArchivo(archivo);
            if (que === 'foto') S.borrador.foto_url = url; else S.borrador.pdf_url = url;
            if (estado) estado.textContent = '✅ ' + (que === 'foto' ? 'foto cargada' : 'documento cargado');
            if (typeof toast === 'function') toast('📎 adjunto guardado');
        } catch (e) {
            if (estado) estado.textContent = '⚠️ ' + e.message;
        }
    }

    async function guardarProveedor() {
        const v = (id) => { const el = $(id); return el ? el.value.trim() : ''; };
        const nombre = v('prvNombre');
        if (nombre.length < 3) return alert('Escribí el nombre del proveedor.');
        const btn = $('prvGuardar');
        if (btn) { btn.disabled = true; btn.textContent = 'Guardando…'; }
        try {
            const nit = v('prvNit');
            if (nit) {
                const ya = await get('proveedores?select=id,nombre&nit=eq.' + encodeURIComponent(nit));
                if (ya && ya.length) {
                    alert('Ese NIT ya está registrado con «' + ya[0].nombre + '».');
                    if (btn) { btn.disabled = false; btn.textContent = 'Guardar proveedor'; }
                    return;
                }
            }
            await post('proveedores', {
                nombre,
                contacto: v('prvContacto') || null,
                nit: nit || null,
                nrc: v('prvNrc') || null,
                giro: v('prvGiro') || null,
                telefono: v('prvTel') || null,
                email: v('prvMail') || null,
                direccion: v('prvDir') || null,
                plazo_dias: Number(v('prvPlazo')) || 0,
                tipo_doc: 'CCF', activo: true
            });
            const prov = await get('proveedores?select=*&order=nombre.asc');
            S.proveedores = prov || [];
            const c = $('cmpProvCaja');
            if (c) c.hidden = true;
            pintar();
            if (typeof toast === 'function') toast('🏭 ' + nombre + ' agregado');
        } catch (e) {
            alert('No se pudo guardar: ' + e.message);
        } finally {
            if (btn) { btn.disabled = false; btn.textContent = 'Guardar proveedor'; }
        }
    }

    async function editarProv(id) {
        const p = S.proveedores.find(x => String(x.id) === String(id));
        if (!p) return;
        const nit = prompt('NIT del proveedor ' + p.nombre, p.nit || '');
        if (nit === null) return;
        const nrc = prompt('NRC (número de registro de contribuyente)', p.nrc || '');
        if (nrc === null) return;
        const giro = prompt('Giro', p.giro || '');
        try {
            await patch('proveedores?id=eq.' + id, { nit: nit || null, nrc: nrc || null, giro: giro || null });
            await cargar(); S.tab = 'proveedores'; pintar();
        } catch (e) { alert('No se pudo guardar: ' + e.message); }
    }

    function montar() {
        if (!document.getElementById('comprasRoot')) return;
        pintar();
        if (!S.facturas.length && !S.cargando) cargar();
    }

    window.Compras = { montar, cargar, S };
    document.addEventListener('DOMContentLoaded', () => { if ($('comprasRoot')) montar(); });
    enlazar();
})();
