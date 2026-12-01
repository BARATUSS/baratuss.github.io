/* ============================================================
   CONTINGENCIAS — pantalla del administrador
   ------------------------------------------------------------
   Reportar un caso, ver qué opciones se le ofrecen al cliente,
   simular su respuesta y ver cómo cambia el pedido.

   Depende de store.js y contingencias.js (se cargan antes).
   ============================================================ */
(function () {

    const gid = (x) => document.getElementById(x);
    const plata = (n) => '$' + Number(n || 0).toFixed(2);
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    function avisar(msg, err) {
        try { toast(msg, err); } catch (e) { console.log(msg); }
    }

    function fecha(iso) {
        if (!iso) return '—';
        const d = new Date(iso);
        return d.toLocaleDateString('es-SV', { day: '2-digit', month: 'short' }) + ' ' +
            d.toLocaleTimeString('es-SV', { hour: '2-digit', minute: '2-digit' });
    }

    function fechaCorta(iso) {
        if (!iso) return '—';
        const d = new Date(iso + 'T12:00:00');
        return d.toLocaleDateString('es-SV', { weekday: 'short', day: '2-digit', month: 'short' });
    }

    /* ============================================================
       VISTA
       ============================================================ */
    function renderContingencias() {
        if (!Store.contingencias) Store.initContingencias();
        renderKpis();
        renderPolitica();
        renderTabla();
        renderBodega();
        renderNotas();
        renderBadge();
    }

    function renderKpis() {
        const b = Store.bodegaDanados();
        const total = Store.contingencias.filter(c => c.estado !== 'anulada').length;
        const esperando = Store.contingencias.filter(c => c.estado === 'esperando_cliente').length;
        const admin = Store.contingencias.filter(c => c.estado === 'administrativa').length;
        const resueltas = total - esperando - admin;

        /* Las tarjetas son también el selector: el resumen ES el filtro. */
        const fe = (gid('ctgFiltroEstado') || {}).value || '';
        const fd = (gid('ctgFiltroDestino') || {}).value || '';
        const on = k => k === 'destino:merma' ? fd === 'merma'
            : k === 'destino:liquidacion' ? fd === 'liquidacion'
            : k === 'estado:esperando_cliente' ? (fe === 'esperando_cliente' && !fd)
            : k === 'estado:administrativa' ? (fe === 'administrativa' && !fd)
            : k === 'estado:resuelta' ? (fe === 'resuelta' && !fd)
            : false;

        gid('ctgKpis').innerHTML = `
            <button class="kpi kpi--warn kpi--clk${on('estado:esperando_cliente') ? ' kpi--on' : ''}" data-ctgkpi="estado:esperando_cliente">
                <div class="kpi__label">Esperando al cliente${on('estado:esperando_cliente') ? ' <span class="kpi__check">✔</span>' : ''}</div>
                <div class="kpi__value">${esperando}</div>
                <div class="kpi__sub">se le ofreció, 24 h</div>
            </button>
            <button class="kpi kpi--clk${on('estado:administrativa') ? ' kpi--on' : ''}" data-ctgkpi="estado:administrativa">
                <div class="kpi__label">Administrativa${on('estado:administrativa') ? ' <span class="kpi__check">✔</span>' : ''}</div>
                <div class="kpi__value">${admin}</div>
                <div class="kpi__sub">la decide el negocio, 1 semana</div>
            </button>
            <button class="kpi kpi--clk${on('estado:resuelta') ? ' kpi--on' : ''}" data-ctgkpi="estado:resuelta">
                <div class="kpi__label">Resueltas${on('estado:resuelta') ? ' <span class="kpi__check">✔</span>' : ''}</div>
                <div class="kpi__value">${resueltas}</div>
                <div class="kpi__sub">de ${total} casos</div>
            </button>
            <button class="kpi kpi--bad kpi--clk${on('destino:merma') ? ' kpi--on' : ''}" data-ctgkpi="destino:merma">
                <div class="kpi__label">Merma acumulada${on('destino:merma') ? ' <span class="kpi__check">✔</span>' : ''}</div>
                <div class="kpi__value">${plata(b.costoMerma)}</div>
                <div class="kpi__sub">pérdida real, al costo</div>
            </button>
            <button class="kpi kpi--good kpi--clk${on('destino:liquidacion') ? ' kpi--on' : ''}" data-ctgkpi="destino:liquidacion">
                <div class="kpi__label">En liquidación${on('destino:liquidacion') ? ' <span class="kpi__check">✔</span>' : ''}</div>
                <div class="kpi__value">${plata(b.costoLiq)}</div>
                <div class="kpi__sub">todavía es inventario tuyo</div>
            </button>
        `;
    }


    function renderPolitica() {
        const cats = Object.keys(Store.politica || POLITICA_DEFAULT);
        const filas = cats.map(cat => {
            const p = Store.politicaDe(cat);
            return `<tr>
                <td><b>${esc((typeof CAT_LABEL !== 'undefined' && CAT_LABEL[cat]) || cat)}</b></td>
                <td><input class="ctg-num" type="number" min="0" max="50" data-pol="${cat}" data-k="leve" value="${p.leve}"> %</td>
                <td><input class="ctg-num" type="number" min="0" max="50" data-pol="${cat}" data-k="moderado" value="${p.moderado}"> %</td>
                <td><input class="ctg-num" type="number" min="0" max="60" data-pol="${cat}" data-k="total" value="${p.total}"> %</td>
                <td>${p.vence ? '✅' : '—'}</td>
            </tr>`;
        }).join('');

        gid('ctgPolitica').innerHTML = `
            <table class="tbl tbl--mini ctg-tabla-pol">
                <thead>
                    <tr>
                        <th>Categoría</th>
                        <th>Leve</th>
                        <th>Moderado</th>
                        <th>Total sin reponer</th>
                        <th>Caduca</th>
                    </tr>
                </thead>
                <tbody>${filas}</tbody>
            </table>`;

        gid('ctgPolitica').querySelectorAll('input[data-pol]').forEach(inp => {
            inp.addEventListener('change', () => {
                const cat = inp.dataset.pol;
                const k = inp.dataset.k;
                Store.politica[cat][k] = Math.max(0, Number(inp.value) || 0);
                Store.savePolitica();
                avisar('Política de ' + cat + ' actualizada');
            });
        });
    }

    function renderTabla() {
        const q = (gid('ctgBuscar').value || '').toLowerCase().trim();
        const fe = gid('ctgFiltroEstado').value;
        const fs = gid('ctgFiltroSeveridad').value;
        const fdEl = gid('ctgFiltroDestino');
        const fd = fdEl ? fdEl.value : '';

        let lista = Store.contingencias.filter(c => c.estado !== 'anulada');
        if (fe) lista = lista.filter(c => c.estado === fe);
        if (fs) lista = lista.filter(c => c.severidad === fs);
        if (fd) lista = lista.filter(c => c.destino === fd);
        if (q) {
            lista = lista.filter(c => {
                const o = Store.order(c.order_id) || {};
                return (c.reference + ' ' + c.name + ' ' + c.variant + ' ' + (o.customer_name || ''))
                    .toLowerCase().includes(q);
            });
        }

        gid('ctgCount').textContent = `${lista.length} de ${Store.contingencias.filter(c => c.estado !== 'anulada').length} casos`;

        if (!lista.length) {
            gid('ctgBody').innerHTML = '<tr><td colspan="9" style="text-align:center;padding:30px;color:var(--gray-400);">No hay casos con esos filtros.</td></tr>';
            if (gid('ctgCards')) gid('ctgCards').innerHTML = '<div class="ord-empty">No hay casos con esos filtros.</div>';
            return;
        }

        const filas = lista.map(c => {
            const sev = SEVERIDADES[c.severidad] || {};
            const causa = CAUSAS[c.causa] || {};
            const dest = DESTINOS[c.destino] || {};
            const o = Store.order(c.order_id) || {};
            const abierta = c.estado === 'esperando_cliente';
            const esAdmin = c.estado === 'administrativa';
            const diasRest = Math.ceil(Store.horasRestantes(c) / 24);
            const impacto = c.resolucion
                ? (c.resolucion.monto ? '-' + plata(c.resolucion.monto)
                    : c.resolucion.credito_monto ? 'NC ' + plata(c.resolucion.credito_monto)
                        : c.resolucion.tipo === 'reposicion' ? 'repuesto' : '—')
                : '—';

            return `<tr class="row-ctg" data-ctg="${c.id}">
                <td class="ctg-fecha">${fecha(c.reportado_en)}</td>
                <td><b>${esc(c.reference)}</b><div class="ctg-mini">${esc(o.customer_name || '')}</div></td>
                <td>${esc(c.name)}<div class="ctg-mini">${esc(c.variant)} · x${c.qty}</div></td>
                <td>${causa.icon || ''} ${esc(causa.label || c.causa)}</td>
                <td><span class="ctg-sev-badge ctg-sev-badge--${c.severidad}">${sev.icon || ''} ${esc(sev.label || c.severidad)}</span></td>
                <td>${abierta
                    ? `<span class="ctg-state ctg-state--wait">⏳ Esperando (${Store.horasRestantes(c)} h)</span>`
                    : esAdmin
                        ? `<span class="ctg-state ctg-state--admin">⚙ ${diasRest} día(s)</span>`
                        : `<span class="ctg-state ctg-state--done">✔ Resuelta</span>`}</td>
                <td>${dest.icon || ''} ${esc(dest.label || c.destino || '')}</td>
                <td class="num">${impacto}</td>
                <td style="text-align:right;">
                    <button class="btn btn--ghost btn--xs" data-ctg-open="${c.id}">${abierta ? 'Respondió' : esAdmin ? 'Resolver' : 'Ver'}</button>
                </td>
            </tr>`;
        }).join('');

        gid('ctgBody').innerHTML = filas;

        /* Tarjetas para el teléfono */
        if (gid('ctgCards')) {
            gid('ctgCards').innerHTML = lista.map(c => {
                const sev = SEVERIDADES[c.severidad] || {};
                const causa = CAUSAS[c.causa] || {};
                const abierta = c.estado === 'esperando_cliente';
                return `<div class="ord-card" data-ctg-open="${c.id}">
                    <div class="ord-card__top">
                        <span class="ctg-sev-badge ctg-sev-badge--${c.severidad}">${sev.icon || ''} ${esc(sev.label || '')}</span>
                        <span class="ord-card__total">${esc(c.reference)}</span>
                    </div>
                    <div class="ord-card__name">${esc(c.name)}</div>
                    <div class="ord-card__meta">${esc(c.variant)} · x${c.qty} · ${esc(causa.label || '')}</div>
                    <div class="ord-card__meta">${abierta
                        ? '⏳ Esperando al cliente · ' + Store.horasRestantes(c) + ' h'
                        : c.estado === 'administrativa'
                            ? '⚙ Administrativa · ' + Math.ceil(Store.horasRestantes(c) / 24) + ' día(s)'
                            : '✔ Resuelta'}</div>
                    <button class="ord-card__btn" data-ctg-open="${c.id}">${abierta ? 'Respondió' : c.estado === 'administrativa' ? 'Resolver' : 'Ver el caso'}</button>
                </div>`;
            }).join('');
        }
    }

    function renderBodega() {
        const b = Store.bodegaDanados();
        const bloque = (clave, icono, titulo, nota, clase) => {
            const items = b.pilas[clave] || [];
            const costo = arr(items).reduce((a, c) => a + c.costo, 0);
            return `<div class="ctg-pila ${clase}">
                <div class="ctg-pila__head">
                    <span>${icono} ${titulo}</span>
                    <b>${plata(costo)}</b>
                </div>
                <div class="ctg-pila__nota">${nota}</div>
                <div class="ctg-pila__items">
                    ${items.length ? items.slice(0, 4).map(c => `
                        <div class="ctg-pila__item">
                            <span>${esc(c.name)} · ${esc(c.variant)}</span>
                            <span>${plata(c.costo)}</span>
                        </div>`).join('') : '<div class="ctg-pila__vacio">Sin piezas</div>'}
                    ${items.length > 4 ? `<div class="ctg-pila__mas">+${items.length - 4} más</div>` : ''}
                </div>
            </div>`;
        };

        gid('ctgBodega').innerHTML =
            bloque('liquidacion', '🏷', 'Liquidación', 'Se puede vender con descuento', 'ctg-pila--liq') +
            bloque('devolucion', '↩', 'Devolución', 'Vuelve al proveedor, recuperás el costo', 'ctg-pila--dev') +
            bloque('merma', '🗑', 'Merma', 'Pérdida real, se registra al costo', 'ctg-pila--merma');
    }

    function renderNotas() {
        if (!Store.notas || !Store.notas.length) {
            gid('ctgNotas').innerHTML = '<div class="ctg-vacio">Todavía no hay notas de crédito. Se crean cuando el cliente ya pagó con tarjeta y acepta un descuento.</div>';
            return;
        }
        gid('ctgNotas').innerHTML = `
            <table class="tbl tbl--mini">
                <thead><tr><th>Código</th><th>Cliente</th><th>Pedido</th><th class="num">%</th><th class="num">Máximo</th><th>Vence</th><th>Estado</th></tr></thead>
                <tbody>${Store.notas.map(n => `<tr>
                    <td><b>${esc(n.codigo)}</b></td>
                    <td>${esc(n.cliente)}</td>
                    <td>${esc(n.pedido)}</td>
                    <td class="num">${n.porcentaje}%</td>
                    <td class="num">${plata(n.monto_max)}</td>
                    <td>${new Date(n.vence).toLocaleDateString('es-SV')}</td>
                    <td>${n.usada ? 'Usada' : '<span style="color:var(--green);font-weight:700;">Disponible</span>'}</td>
                </tr>`).join('')}</tbody>
            </table>`;
    }

    function renderBadge() {
        const n = Store.contingenciasAbiertas().length;
        const b = gid('navCtgBadge');
        if (!b) return;
        b.textContent = n;
        b.style.display = n ? '' : 'none';
    }

    /* ============================================================
       MODAL: REPORTAR
       ============================================================ */
    let sel = { pedido: null, linea: null, sev: 'leve', destino: 'liquidacion', foto: null };

    function abrirReporte(orderId) {
        if (!Store.contingencias) Store.initContingencias();

        const posibles = Store.orders.filter(o =>
            ['nuevo', 'preparacion', 'listo', 'salio'].includes(o.state));

        gid('ctgPedido').innerHTML = posibles.map(o => {
            const oo = Store.order(o.id);
            return `<option value="${o.id}" ${orderId === o.id ? 'selected' : ''}>${esc(o.reference)} · ${esc(o.customer_name)} · ${plata(o.total)}</option>`;
        }).join('');

        gid('ctgCausa').innerHTML = Object.keys(CAUSAS).map(k =>
            `<option value="${k}">${CAUSAS[k].icon} ${CAUSAS[k].label}</option>`).join('');

        gid('ctgSev').innerHTML = Object.keys(SEVERIDADES).map(k => `
            <button class="ctg-chip ${k === 'leve' ? 'ctg-chip--on' : ''}" data-sev="${k}">
                <b>${SEVERIDADES[k].icon} ${SEVERIDADES[k].label}</b>
                <span>${SEVERIDADES[k].desc}</span>
            </button>`).join('');

        gid('ctgDestino').innerHTML = Object.keys(DESTINOS).map(k => `
            <button class="ctg-chip ${k === 'liquidacion' ? 'ctg-chip--on' : ''}" data-dest="${k}">
                <b>${DESTINOS[k].icon} ${DESTINOS[k].label}</b>
                <span>${DESTINOS[k].desc}</span>
            </button>`).join('');

        sel = { pedido: orderId || posibles[0].id, linea: null, sev: 'leve', destino: 'liquidacion', foto: null };
        gid('ctgFotoPrev').innerHTML = '';
        gid('ctgFoto').value = '';
        gid('ctgNota').value = '';
        gid('ctgQty').value = 1;
        gid('ctgError').textContent = '';

        llenarLineas();
        conectarChips();
        actualizarPreview();

        gid('ctgModal').classList.add('overlay--on');
    }

    function llenarLineas() {
        const o = Store.order(sel.pedido);
        if (!o) return;
        gid('ctgLinea').innerHTML = o.items.map(it => {
            const stock = Store.stockOf(it.variantSku);
            return `<option value="${it.variantSku}">${esc(it.name)} · ${esc(it.variant)} · x${it.qty} · stock ${stock}</option>`;
        }).join('');
        sel.linea = o.items[0].variantSku;
        gid('ctgQty').max = o.items[0].qty;
        gid('ctgQty').value = 1;
    }

    function conectarChips() {
        gid('ctgSev').querySelectorAll('[data-sev]').forEach(b => {
            b.onclick = () => {
                sel.sev = b.dataset.sev;
                gid('ctgSev').querySelectorAll('[data-sev]').forEach(x =>
                    x.classList.toggle('ctg-chip--on', x.dataset.sev === sel.sev));
                /* El destino se sugiere solo, pero se puede cambiar */
                sel.destino = sel.sev === 'total' ? 'merma' : 'liquidacion';
                gid('ctgDestino').querySelectorAll('[data-dest]').forEach(x =>
                    x.classList.toggle('ctg-chip--on', x.dataset.dest === sel.destino));
                actualizarPreview();
            };
        });
        gid('ctgDestino').querySelectorAll('[data-dest]').forEach(b => {
            b.onclick = () => {
                sel.destino = b.dataset.dest;
                gid('ctgDestino').querySelectorAll('[data-dest]').forEach(x =>
                    x.classList.toggle('ctg-chip--on', x.dataset.dest === sel.destino));
                actualizarPreview();
            };
        });
    }

    function actualizarPreview() {
        const o = Store.order(sel.pedido);
        if (!o) return;
        const item = o.items.find(i => i.variantSku === sel.linea) || o.items[0];
        const op = Store.opcionesDe(o, item, sel.sev, Number((document.getElementById('ctgQty') || {}).value) || 1);
        const prod = Store.product(item.productId);
        const precio = prod ? finalPrice(prod.sale_price) : 0;
        const costo = prod ? prod.cost_price : 0;

        let avisoMargen = '';
        if (op.descuento_pct) {
            const queda = precio * (1 - op.descuento_pct / 100) - costo;
            const margen = precio ? (queda / precio) * 100 : 0;
            if (queda < 0) {
                avisoMargen = `<div class="ctg-warn">⚠ Con ${op.descuento_pct}% de descuento perdés ${plata(Math.abs(queda))} por unidad. Revisá la política.</div>`;
            } else if (margen < 8) {
                avisoMargen = `<div class="ctg-warn ctg-warn--soft">⚠ Te queda ${margen.toFixed(1)}% de margen (${plata(queda)} por unidad). Está justo.</div>`;
            }
        }

        const opciones = [];
        if (op.descuento_pct) opciones.push(`1) ${op.descuento_pct}% de descuento y se mantiene la entrega (${plata(op.monto_descuento)})`);
        if (op.reponer) opciones.push(`${opciones.length + 1}) Reponer: entrega el ${op.nueva_fecha ? fechaCorta(op.nueva_fecha.date) : '—'} a las ${op.nueva_fecha ? op.nueva_fecha.slot : '—'}`);
        if (!op.reponer && op.credito_pct) opciones.push(`${opciones.length + 1}) Cancelar + ${op.credito_pct}% de crédito (${plata(op.monto_credito)})`);
        else opciones.push(`${opciones.length + 1}) Cancelar el pedido`);

        gid('ctgPreview').innerHTML = `
            <div class="ctg-preview__title">Esto es lo que se le va a ofrecer al cliente</div>
            <div class="ctg-preview__list">${opciones.map(x => `<div>${x}</div>`).join('')}</div>
            <div class="ctg-preview__meta">
                <span>Precio ${plata(precio)}</span>
                <span>Costo ${plata(costo)}</span>
                <span>Se aplica: ${op.aplica_como === 'cobro' ? 'al monto a cobrar' : 'nota de crédito'}</span>
                <span>Destino: ${DESTINOS[sel.destino].label}</span>
            </div>
            ${avisoMargen}`;
    }

    /* ---------- MODO REAL ----------
       La ficha es la misma de siempre. Lo único distinto: al guardar se manda
       de verdad a la base y sale el mensaje a la clienta. */
    async function crearReal(o) {
        const btn = gid('ctgCreate');
        const err = gid('ctgError');
        const nivel = sel.sev === 'total' ? 'grave' : sel.sev;
        if (err) err.textContent = '';
        if (!window.CtgReal) { if (err) err.textContent = 'Falta cargar el módulo de envío.'; return; }
        btn.disabled = true;
        const antes = btn.textContent;
        try {
            let foto = '';
            if (sel.foto) {
                btn.textContent = 'Subiendo la foto…';
                const blob = await (await fetch(sel.foto)).blob();
                foto = await window.CtgReal.subirBlob(blob);
            }
            btn.textContent = 'Mandando el aviso…';
            const r = await window.CtgReal.reportar({
                reference: o.reference,
                motivo: gid('ctgCausa').value,
                nivel,
                detalle: (gid('ctgNota').value || '').trim(),
                foto_url: foto,
                reposicion_dias: 15,
            });
            gid('ctgModal').classList.remove('overlay--on');
            avisar(r.avisado_cliente ? '⚠ Contingencia avisada a la clienta' : '⚠ Contingencia registrada (WhatsApp cerrado)');
            try { if (typeof REAL !== 'undefined' && REAL.cargar) await REAL.cargar(); } catch (e) { }
            renderContingencias();
            if (typeof renderPedidos === 'function') { try { renderPedidos(); } catch (e) { } }
            try { renderGroupBadge(); } catch (e) { }
        } catch (e) {
            const m = String(e.message || e);
            if (err) err.textContent = m.indexOf('no_autorizado') >= 0 ? 'Necesitás iniciar sesión como administradora.' : m;
            if (m.indexOf('no_autorizado') >= 0 && REAL.abrirLogin) REAL.abrirLogin();
            btn.disabled = false; btn.textContent = antes;
        }
    }

    function crear() {
        const o = Store.order(sel.pedido);
        if (!o) return;
        /* En el panel publicado, guardar = avisar de verdad */
        if (typeof REAL !== 'undefined' && REAL.fuente && REAL.fuente() === 'directo') return crearReal(o);

        const item = o.items.find(i => i.variantSku === sel.linea);
        const r = Store.reportarContingencia({
            orderId: sel.pedido,
            variantSku: sel.linea,
            qty: Number(gid('ctgQty').value) || 1,
            causa: gid('ctgCausa').value,
            severidad: sel.sev,
            destino: sel.destino,
            foto: sel.foto,
            nota: gid('ctgNota').value
        });

        if (!r.ok) { gid('ctgError').textContent = r.error; return; }

        gid('ctgModal').classList.remove('overlay--on');
        avisar('⚠ Caso reportado · ' + r.contingencia.reference);
        renderContingencias();
        if (typeof renderPedidos === 'function') { try { renderPedidos(); } catch (e) { } }
        abrirResolucion(r.contingencia.id);
    }

    /* ============================================================
       MODAL: RESOLVER
       ============================================================ */
    let RES_DEST = null;   /* administrativa: liquidación o merma */
    let RES_PED = 'reposicion'; /* qué pasa con el pedido */

    function abrirResolucion(id) {
        const c = Store.contingencia(id);
        if (!c) return;
        const esAdmin = c.estado === 'administrativa';
        const espera = c.estado === 'esperando_cliente';
        RES_DEST = c.destino || (c.severidad === 'total' ? 'merma' : 'liquidacion');
        RES_PED = 'reposicion';

        const o = Store.order(c.order_id) || {};
        const sev = SEVERIDADES[c.severidad] || {};
        const causa = CAUSAS[c.causa] || {};
        const op = c.oferta || {};
        const resuelta = c.estado === 'resuelta';
        /* Cómo se aplica: se deduce del pago si el caso no lo trae guardado */
        const yaPago = o.payment_status === 'pagado' || o.payment_status === 'aprobado' || o.payment_method === 'wompi';
        op.aplica_como = op.aplica_como || (yaPago ? 'credito' : 'cobro');

        /* Impacto real de tirar el pedido: la pieza + el margen que no se gana */
        const prodC = Store.product(c.productId) || {};
        const costoPieza = Math.round((prodC.cost_price || 0) * (c.qty || 1) * 100) / 100;
        const margenPieza = Math.round(Math.max(0, (op.valor_linea || 0) - costoPieza) * 100) / 100;
        const impactoCancelar = `Pérdida ${plata(costoPieza)} (la pieza) + ${plata(margenPieza)} de margen que no se gana.`;

        gid('ctgResTitle').textContent = c.name + ' · ' + c.variant;
        gid('ctgResSub').textContent = c.reference + ' · ' + (o.customer_name || '') + ' · reportado por ' + c.reportado_por;

        const opcionesHtml = [];

        if (op.descuento_pct) {
            opcionesHtml.push(`
                <button class="ctg-opt" data-opt="descuento" ${resuelta ? 'disabled' : ''}>
                    <div class="ctg-opt__top">
                        <b>${op.descuento_pct}% de descuento</b>
                        <span>${plata(op.monto_descuento)}</span>
                    </div>
                    <div class="ctg-opt__desc">
                        Se mantiene la fecha de entrega.
                        ${op.aplica_como === 'cobro'
                    ? 'Se resta del monto a cobrar (efectivo).'
                    : 'Cupón del ' + op.descuento_pct + '% para la próxima compra (ya cobrado).'}
                    </div>
                </button>`);
        }

        if (op.reponer) {
            opcionesHtml.push(`
                <button class="ctg-opt" data-opt="reposicion" ${resuelta ? 'disabled' : ''}>
                    <div class="ctg-opt__top">
                        <b>Reponer el producto</b>
                        <span>${op.nueva_fecha ? fechaCorta(op.nueva_fecha.date) : '+1 semana'}</span>
                    </div>
                    <div class="ctg-opt__desc">
                        Mismo lugar y turno, una semana después. Se genera un código nuevo.
                    </div>
                </button>`);
        }

        opcionesHtml.push(`
            <button class="ctg-opt ctg-opt--danger" data-opt="cancelacion" ${resuelta ? 'disabled' : ''}>
                <div class="ctg-opt__top">
                    <b>Cancelar el pedido</b>
                    <span>${(!op.reponer && op.credito_pct) ? op.credito_pct + '% crédito' : 'reembolso'}</span>
                </div>
                <div class="ctg-opt__desc">
                    ${(!op.reponer && op.credito_pct)
                ? 'No hay con qué reponer: se emite nota de crédito del ' + op.credito_pct + '% (' + plata(op.monto_credito) + ').'
                : 'Se devuelve el dinero.'}
                    <br><span class="ctg-opt__impacto">${impactoCancelar}</span>
                </div>
            </button>`);

        const mensaje = Store.mensajeCliente(c);

        gid('ctgResBody').innerHTML = `
            <div class="ctg-res-head">
                <div class="ctg-res-dato">
                    <span>Severidad</span>
                    <b class="ctg-sev-badge ctg-sev-badge--${c.severidad}">${sev.icon || ''} ${sev.label}</b>
                </div>
                <div class="ctg-res-dato"><span>Causa</span><b>${causa.icon || ''} ${causa.label || ''}</b></div>
                <div class="ctg-res-dato"><span>Cantidad</span><b>${c.qty}</b></div>
                <div class="ctg-res-dato"><span>Destino</span><b>${(DESTINOS[c.destino] || {}).label || '—'}</b></div>
                <div class="ctg-res-dato"><span>Pago</span><b>${o.payment_method || '—'}</b></div>
                ${!resuelta ? `<div class="ctg-res-dato"><span>${esAdmin ? 'Plazo administración' : 'Responde en'}</span><b class="ctg-reloj">${esAdmin ? Math.ceil(Store.horasRestantes(c) / 24) + ' días' : Store.horasRestantes(c) + ' h'}</b></div>` : ''}
            </div>

            ${c.nota ? `<div class="ctg-nota">📝 ${esc(c.nota)}</div>` : ''}
            ${c.foto ? `<div class="ctg-foto"><img src="${c.foto}" alt="Foto del daño"></div>` : ''}

            ${espera || resuelta ? `<div class="ctg-msg">
                <div class="ctg-msg__head">
                    <span>💬 Mensaje que recibe el cliente</span>
                    <button class="btn btn--ghost btn--xs" id="ctgCopyMsg">Copiar</button>
                </div>
                <pre class="ctg-msg__body">${esc(mensaje)}</pre>
                <div class="ctg-msg__foot">En producción sale por WhatsApp con plantilla aprobada y la foto en el encabezado.</div>
            </div>` : `<div class="ctg-warn ctg-warn--soft" style="margin-bottom:12px;">
                🔒 Caso administrativo: <b>no se le ofrece al cliente</b>. Lo decide el negocio.
            </div>`}

            ${espera && !resuelta ? `
                <div class="ctg-opts-title">Lo que se le ofreció</div>
                <div class="ctg-oferta">
                    <b>${c.ofrecido === 'reponer' ? '📦 Reponer la pieza' : '📱 ' + (op.descuento_pct || 10) + '% de descuento'}</b>
                    <span>${c.ofrecido === 'reponer'
                ? 'La pieza dañada va a ' + ((DESTINOS[c.destino] || {}).label || 'liquidación')
                : (op.aplica_como === 'cobro'
                    ? 'Se resta del monto a cobrar (efectivo)'
                    : 'Cupón del ' + (op.descuento_pct || 10) + '% para la próxima compra (ya cobrado)') +
                  (() => {
                      const m = op.monto_descuento || Math.round((op.valor_linea || 0) * (op.descuento_pct || 0)) / 100;
                      return m > 0 ? ' · ' + plata(m) : '';
                  })()}</span>
                </div>
            ` : ''}

            ${esAdmin && !resuelta ? `
                <div class="ctg-opts-title">¿A dónde va la pieza?</div>
                ${c.severidad === 'total'
                ? `<div class="ctg-fijo">🗑 <b>Merma</b> — fijo: grave no sirve para vender.</div>`
                : c.severidad === 'leve'
                    ? `<div class="ctg-fijo">🏷 <b>Liquidación</b> — fijo: si la pieza vuelve, se liquida.</div>`
                    : `<div class="ctg-opts" style="grid-template-columns:1fr 1fr;">
                        <button class="ctg-opt ${RES_DEST === 'liquidacion' ? 'ctg-opt--on' : ''}" data-dest="liquidacion">
                            <div class="ctg-opt__top"><b>🏷 Liquidación</b></div>
                            <div class="ctg-opt__desc">Aún se puede vender con descuento.</div>
                        </button>
                        <button class="ctg-opt ${RES_DEST === 'merma' ? 'ctg-opt--on' : ''}" data-dest="merma">
                            <div class="ctg-opt__top"><b>🗑 Merma</b></div>
                            <div class="ctg-opt__desc">Pérdida total, se registra al costo.</div>
                        </button>
                        ${c.causa === 'fabrica' ? `<button class="ctg-opt ${RES_DEST === 'proveedor' ? 'ctg-opt--on' : ''}" data-dest="proveedor">
                            <div class="ctg-opt__top"><b>🏭 Devolución a proveedor</b></div>
                            <div class="ctg-opt__desc">Defecto de fábrica: se le reclama.</div>
                        </button>` : ''}
                    </div>`}
                <div class="ctg-opts-title" style="margin-top:14px;">¿Y el pedido?</div>
                <div class="ctg-opts" style="grid-template-columns:1fr 1fr;">
                    <button class="ctg-opt ${RES_PED === 'reposicion' ? 'ctg-opt--on' : ''}" data-ped="reposicion">
                        <div class="ctg-opt__top"><b>📦 Reponer y continuar</b></div>
                        <div class="ctg-opt__desc">Sale otra pieza; el pedido vuelve al flujo.</div>
                    </button>
                    <button class="ctg-opt ${RES_PED === 'cancelacion' ? 'ctg-opt--on' : ''}" data-ped="cancelacion">
                        <div class="ctg-opt__top"><b>✕ Cancelar el pedido</b></div>
                        <div class="ctg-opt__desc">Se devuelve el dinero o se emite nota de crédito.
                            <br><span class="ctg-opt__impacto">${impactoCancelar}</span></div>
                    </button>
                </div>
            ` : ''}

            ${resuelta ? `
                <div class="ctg-resuelta">
                    <div class="ctg-resuelta__title">✔ Caso resuelto</div>
                    <div>${esc((c.resolucion && c.resolucion.nota) || '')}</div>
                    <div class="ctg-resuelta__foot">
                        ${c.resolucion ? 'Por ' + esc(c.resolucion.por) + ' · ' + fecha(c.resolucion.resuelto_en) : ''}
                    </div>
                </div>
            ` : (esAdmin || espera ? '' : `
                <div class="ctg-opts-title">¿Qué eligió el cliente?</div>
                <div class="ctg-opts">${opcionesHtml.join('')}</div>
                <div class="ctg-opts-foot">
                    Al elegir se aplica solo: el pedido cambia de estado, el total se ajusta o se emite la nota de crédito.
                </div>
            `)}
        `;

        gid('ctgResFoot').innerHTML = resuelta
            ? `<button class="btn btn--ghost" id="ctgResCerrar">Cerrar</button>`
            : espera
                ? `<button class="btn btn--ghost" id="ctgResCerrar">Cerrar</button>
                   <button class="btn btn--ghost" id="ctgRechaza">❌ Rechazó la oferta</button>
                   <button class="btn btn--primary" id="ctgAcepta">✅ Aceptó la oferta</button>`
                : `<button class="btn btn--ghost" id="ctgResCerrar">Cerrar</button>
                   <button class="btn btn--primary" id="ctgResolver">Resolver el caso</button>`;

        gid('ctgResModal').classList.add('overlay--on');

        gid('ctgResCerrar').onclick = () => gid('ctgResModal').classList.remove('overlay--on');

        /* --- respondió el cliente (leve) --- */
        const acepta = gid('ctgAcepta');
        if (acepta) {
            acepta.onclick = () => {
                const r = Store.responderCliente(c.id, 'acepta');
                if (!r.ok) { avisar(r.error, true); return; }
                avisar('✔ ' + ((r.contingencia.resolucion || {}).nota || 'Cliente aceptó'));
                gid('ctgResModal').classList.remove('overlay--on');
                renderContingencias();
                try { renderPedidos(); } catch (e) { }
            };
        }

        const rechaza = gid('ctgRechaza');
        if (rechaza) {
            rechaza.onclick = () => {
                const r = Store.responderCliente(c.id, 'rechaza');
                if (!r.ok) { avisar(r.error, true); return; }
                avisar('✔ Rechazó · cupón ' + r.cupon.codigo + ' (10%) · pieza a liquidación');
                gid('ctgResModal').classList.remove('overlay--on');
                renderContingencias();
                try { renderPedidos(); } catch (e) { }
            };
        }

        /* --- caso administrativo: elegir destino y qué pasa con el pedido --- */
        gid('ctgResBody').querySelectorAll('[data-dest]').forEach(b => {
            b.onclick = () => {
                RES_DEST = b.dataset.dest;
                gid('ctgResBody').querySelectorAll('[data-dest]').forEach(x =>
                    x.classList.toggle('ctg-opt--on', x.dataset.dest === RES_DEST));
            };
        });
        gid('ctgResBody').querySelectorAll('[data-ped]').forEach(b => {
            b.onclick = () => {
                RES_PED = b.dataset.ped;
                gid('ctgResBody').querySelectorAll('[data-ped]').forEach(x =>
                    x.classList.toggle('ctg-opt--on', x.dataset.ped === RES_PED));
            };
        });

        const resolverBtn = gid('ctgResolver');
        if (resolverBtn) {
            resolverBtn.onclick = () => aplicar(c.id, RES_PED, false, { destino: RES_DEST });
        }

        gid('ctgResBody').querySelectorAll('[data-opt]').forEach(b => {
            b.onclick = () => aplicar(c.id, b.dataset.opt, false);
        });

        const copiar = gid('ctgCopyMsg');
        if (copiar) {
            copiar.onclick = () => {
                navigator.clipboard.writeText(mensaje)
                    .then(() => avisar('Mensaje copiado'))
                    .catch(() => avisar('No se pudo copiar', true));
            };
        }
    }

    function aplicar(id, tipo, automatico, extra) {
        const r = Store.resolverContingencia(id, tipo, extra);
        if (!r.ok) { avisar(r.error, true); return; }
        if (automatico) r.resolucion.por = 'Sistema (24 h sin respuesta)';

        avisar('✔ Resuelto: ' + (r.resolucion.nota || tipo));
        gid('ctgResModal').classList.remove('overlay--on');
        renderContingencias();
        try { renderPedidos(); } catch (e) { }
        if (typeof renderOrdersBadge === 'function') { try { renderOrdersBadge(); } catch (e) { } }
    }

    /* ============================================================
       EVENTOS
       ============================================================ */
    document.addEventListener('DOMContentLoaded', () => {
        try { Store.initContingencias(); } catch (e) { console.error(e); }
        renderBadge();

        gid('btnNuevaCtg').addEventListener('click', () => abrirReporte(null));
        const btnReset = gid('btnResetCtg');
        if (btnReset) btnReset.addEventListener('click', () => {
            const n = Store.resetContingencias();
            renderContingencias();
            if (typeof toast === 'function') toast('Ejemplos reiniciados · ' + n + ' casos');
        });
        gid('ctgClose').addEventListener('click', () => gid('ctgModal').classList.remove('overlay--on'));
        gid('ctgAbort').addEventListener('click', () => gid('ctgModal').classList.remove('overlay--on'));
        gid('ctgCreate').addEventListener('click', crear);
        gid('ctgResClose').addEventListener('click', () => gid('ctgResModal').classList.remove('overlay--on'));

        gid('ctgPedido').addEventListener('change', () => {
            sel.pedido = gid('ctgPedido').value;
            llenarLineas();
            actualizarPreview();
        });
        gid('ctgLinea').addEventListener('change', () => {
            sel.linea = gid('ctgLinea').value;
            const o = Store.order(sel.pedido);
            const it = o.items.find(i => i.variantSku === sel.linea);
            gid('ctgQty').max = it ? it.qty : 1;
            actualizarPreview();
        });
        gid('ctgQty').addEventListener('input', actualizarPreview);
        gid('ctgCausa').addEventListener('change', actualizarPreview);

        gid('ctgFoto').addEventListener('change', (e) => {
            const f = e.target.files && e.target.files[0];
            if (!f) { sel.foto = null; gid('ctgFotoPrev').innerHTML = ''; return; }
            const lector = new FileReader();
            lector.onload = () => {
                /* Se achica para no llenar el almacenamiento del navegador */
                const img = new Image();
                img.onload = () => {
                    const max = 420;
                    const escala = Math.min(1, max / Math.max(img.width, img.height));
                    const cv = document.createElement('canvas');
                    cv.width = Math.round(img.width * escala);
                    cv.height = Math.round(img.height * escala);
                    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
                    sel.foto = cv.toDataURL('image/jpeg', 0.76);
                    gid('ctgFotoPrev').innerHTML = `<img src="${sel.foto}" alt="Foto del daño">`;
                };
                img.src = lector.result;
            };
            lector.readAsDataURL(f);
        });

        ['ctgBuscar', 'ctgFiltroEstado', 'ctgFiltroSeveridad'].forEach(id => {
            const el = gid(id);
            if (el) el.addEventListener('input', renderTabla);
            if (el) el.addEventListener('change', renderTabla);
        });

        gid('btnPolReset').addEventListener('click', () => {
            Store.politica = JSON.parse(JSON.stringify(POLITICA_DEFAULT));
            Store.savePolitica();
            renderPolitica();
            avisar('Política restaurada a los valores sugeridos');
        });

        /* Clic en un caso (tabla o tarjeta) */
        const kpisEl = gid('ctgKpis');
        if (kpisEl) kpisEl.addEventListener('click', (e) => {
            const k = e.target.closest('[data-ctgkpi]');
            if (!k) return;
            const [tipo, valor] = k.dataset.ctgkpi.split(':');
            const feEl = gid('ctgFiltroEstado');
            const fdEl = gid('ctgFiltroDestino');
            if (tipo === 'estado') {
                feEl.value = feEl.value === valor ? '' : valor;
                fdEl.value = '';
            } else {
                const activo = fdEl.value === valor;
                feEl.value = activo ? '' : 'resuelta';
                fdEl.value = activo ? '' : valor;
            }
            renderTabla();
            renderKpis();
        });

        document.addEventListener('click', (e) => {
            const b = e.target.closest('[data-ctg-open]');
            if (b) { abrirResolucion(b.dataset.ctgOpen); return; }
        });

        /* Botón del detalle del pedido para reportar */
        document.addEventListener('click', (e) => {
            const b = e.target.closest('#btnCtgDesdePedido');
            if (b) {
                const id = b.dataset.ord;
                gid('ordModal').classList.remove('overlay--on');
                abrirReporte(id);
            }
        });
    });

    /* Expuesto para que el detalle del pedido lo use */
    window.abrirContingencia = abrirReporte;
    window.renderContingencias = renderContingencias;
    window.renderCtgBadge = renderBadge;
    window.__ctg = { renderKpis, renderPolitica, renderTabla, renderBodega, renderNotas };

})();
