/* ============================================================
   MI CUENTA — pedidos, favoritos, cupones, facturas y datos
   ------------------------------------------------------------
   Lee con la sesión del cliente (RLS: cada quien ve lo suyo).
   Novedades: compara el estado del pedido con el último visto
   guardado en este dispositivo y marca los que cambiaron.
   ============================================================ */
(function () {
    'use strict';

    const SUPABASE_URL = 'https://lizybztwnlrlvsrmgnug.supabase.co';
    const SUPABASE_ANON_KEY = 'sb_publishable_m85uJKNu8Izi5ujT8ukWWQ_XvEMOToA';
    const KEY_VISTO = 'cuenta_pedidos_visto_v1';

    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const money = n => '$' + Number(n || 0).toFixed(2);

    let sb = null, yo = null, perfil = null;

    function toast(m) {
        const t = $('toast');
        if (!t) return;
        t.textContent = m; t.className = 'toast on';
        clearTimeout(toast._t);
        toast._t = setTimeout(() => { t.className = 'toast'; }, 2600);
    }

    const ESTADOS = {
        pendiente: ['Pendiente', 'warn'],
        pagado: ['Pagado', 'ok'],
        aprobado: ['Pagado', 'ok'],
        preparando: ['Preparando', 'warn'],
        listo: ['Listo para entrega', 'ok'],
        en_ruta: ['En ruta', 'ok'],
        enviado: ['En camino', 'ok'],
        entregado: ['Entregado', 'ok'],
        cancelado: ['Cancelado', 'bad'],
        rechazado: ['Pago rechazado', 'bad'],
        devuelto: ['Devuelto', 'bad'],
    };

    function chip(status) {
        const [txt, cls] = ESTADOS[status] || [status || '—', ''];
        return `<span class="chip ${cls ? 'chip--' + cls : ''}">${esc(txt)}</span>`;
    }

    const fmtFecha = iso => iso
        ? new Date(iso).toLocaleDateString('es-SV', { day: '2-digit', month: 'short', year: 'numeric' })
        : '';

    /* ---------------- novedades (notificación de compra) ---------------- */
    function visto() {
        try { return JSON.parse(localStorage.getItem(KEY_VISTO)) || {}; } catch (e) { return {}; }
    }
    function marcarVisto(ref, status) {
        const v = visto(); v[ref] = status;
        try { localStorage.setItem(KEY_VISTO, JSON.stringify(v)); } catch (e) { }
    }

    /* ---------------- el paquete: dónde va ---------------- */
    const MAPA_PAQUETE = {
        'pendiente-preparacion': { txt: 'En preparación', icon: '🔨', tono: '#2563eb' },
        'nuevo': { txt: 'Nuevo pedido', icon: '🆕', tono: '#2563eb' },
        'preparado': { txt: 'Listo para entrega', icon: '📦', tono: '#2563eb' },
        'listo': { txt: 'Listo para entrega', icon: '📦', tono: '#2563eb' },
        'salio': { txt: 'Salió', icon: '🚚', tono: '#7c3aed' },
        'en_ruta': { txt: 'Salió', icon: '🚚', tono: '#7c3aed' },
        'entregado': { txt: 'Entregado', icon: '📬', tono: '#16a34a' },
        'contingencia': { txt: 'En contingencia', icon: '⚠️', tono: '#dc2626' },
        'reprogramado': { txt: 'Reprogramado', icon: '📅', tono: '#f59e0b' },
        'cancelado': { txt: 'Cancelado', icon: '✕', tono: '#dc2626' },
        'espera-pago': { txt: 'Esperando el pago', icon: '⏳', tono: '#f59e0b' }
    };

    const PASOS = [
        { k: 'nuevo', t: 'Nuevo pedido', i: '🆕', sub: 'Recibimos tu pedido.' },
        { k: 'preparacion', t: 'En preparación', i: '🔨', sub: 'Los productos se están alistando.' },
        { k: 'listo', t: 'Listo para entrega', i: '📦', sub: 'Tu paquete ya está empacado.' },
        { k: 'salio', t: 'Salió', i: '🚚', sub: 'Va en camino a entregarte.' },
        { k: 'entregado', t: 'Entregado', i: '📬', sub: '¡Ya lo tenés con vos!' }
    ];

    const ABIERTOS = new Set();

    /* Pedido con tarjeta: no está "en preparación" hasta que Wompi confirma el pago */
    function pagoPendiente(o) {
        const ps = String(o.payment_status || '').toLowerCase();
        const pm = String(o.payment_method || '').toLowerCase();
        const esTarjeta = /tarjeta|wompi|card/.test(pm) || !!o.transaction_id || ps === 'aprobado'
            || (!pm && ps === 'pendiente');
        return esTarjeta && !/aprobado|pagado|completado/.test(ps);
    }

    function pasoDe(o, d, abierta) {
        const e = String((d && d.estado_logistico) || o.status || '');
        if (pagoPendiente(o)) return 0;
        if (abierta) return 1;
        if (/entregado/.test(e)) return 4;
        if (/salio|en_ruta|en camino/.test(e)) return 3;
        if (/preparado|listo|empacado/.test(e)) return 2;
        if (/preparacion|pendiente|nuevo|proceso/.test(e)) return /pendiente-preparacion/.test(e) ? 1 : 1;
        return 1;
    }

    function hace(f) {
        const d = new Date(f);
        if (isNaN(d)) return '';
        const min = Math.round((Date.now() - d.getTime()) / 60000);
        if (min < 2) return 'ahora';
        if (min < 60) return 'hace ' + min + ' min';
        const h = Math.round(min / 60);
        if (h < 24) return 'hace ' + h + ' h';
        const dias = Math.round(h / 24);
        return dias === 1 ? 'ayer' : 'hace ' + dias + ' d';
    }

    function bloquePaquete(o, d, incs) {
        const abierta = incs.find(i => ['resuelto', 'resuelta', 'anulada', 'cancelado_cliente'].indexOf(String(i.estado)) === -1);
        const clave = pagoPendiente(o) ? 'espera-pago'
            : (abierta ? 'contingencia' : (d ? String(d.estado_logistico || '') : String(o.status || '')));
        const m = MAPA_PAQUETE[clave] || { txt: 'En preparación', icon: '🔨', tono: '#2563eb' };
        const actual = pasoDe(o, d, abierta);
        const abierto = ABIERTOS.has(o.reference);
        const entrega = d && d.destino ? `${esc(d.destino)}` : (o.delivery_point ? esc(o.delivery_point) : '');

        /* --- historial: solo lo que la clienta puede leer --- */
        const eventos = [];
        if (o.created_at) eventos.push({ f: o.created_at, i: '🛒', t: 'Pedido creado', sub: money(o.total) });
        if (d && d.notas) {
            String(d.notas).split('\n').forEach(linea => {
                const t = String(linea || '').trim();
                if (!t) return;
                if (/cindy|decidir|pulso|interno/i.test(t)) return;
                const mf = t.match(/(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/);
                if (!mf) return;
                const f = mf[1] + 'T' + mf[2] + ':00';
                const traducido =
                    /AGRAD/i.test(t) ? { i: '💛', t: 'Te confirmamos tu pedido' } :
                    /RESP-CONF|CONF.*RESP/i.test(t) ? { i: '✅', t: 'Confirmaste tu entrega' } :
                    /CONF-2H/i.test(t) ? { i: '⏰', t: 'Te pedimos confirmar 2 horas antes' } :
                    /RECORD/i.test(t) ? { i: '⏰', t: 'Te enviamos el recordatorio de entrega' } :
                    /REPROG/i.test(t) ? { i: '📅', t: 'Coordinamos un cambio de fecha' } :
                    /CONTINGENCIA RESUELTA/i.test(t) ? { i: '✅', t: 'La novedad de tu pieza quedó resuelta' } :
                    /CONTINGENCIA/i.test(t) ? { i: '⚠️', t: 'Hubo una novedad con tu pieza y te avisamos' } :
                    /ESPERANDO REPOSICI/i.test(t) ? { i: '⏳', t: 'Estamos reponiendo tu pieza' } :
                    /REPOSICI/i.test(t) ? { i: '📦', t: 'Coordinamos la entrega de tu reposición' } :
                    /REEMPLAZO/i.test(t) ? { i: '📦', t: 'Te enviamos otra pieza igual' } :
                    /ENTREGA AGENDADA|AGENDAD/i.test(t) ? { i: '📅', t: 'Coordinamos la entrega de tu pedido' } :
                    /ENTREGADO/i.test(t) ? { i: '📬', t: 'Entregado' } : null;
                if (!traducido) return;
                eventos.push({ f, i: traducido.i, t: traducido.t });
            });
        }
        const yaHayNovedad = eventos.some(e => /novedad/i.test(e.t));
        if (!yaHayNovedad) {
            incs.forEach(i => eventos.push({
                f: i.creado_en, i: '⚠️',
                t: 'Novedad con tu pedido: ' + String(i.motivo || 'contingencia'),
                sub: i.nivel_aprobado ? 'resuelta · ' + String(i.estado) : String(i.estado)
            }));
        }
        eventos.sort((a, b) => new Date(a.f) - new Date(b.f));

        /* --- barra de pasos --- */
        const pasos = PASOS.map((p, idx) => {
            const hecho = idx < actual, esActual = idx === actual && actual < 4;
            const color = hecho || idx === actual ? '#ff9686' : '#e5e7eb';
            const icono = hecho ? '✓' : (idx === actual ? p.i : '');
            const circulo = `<div style="width:34px;height:34px;border-radius:50%;display:flex;align-items:center;justify-content:center;
                background:${hecho ? '#ff9686' : (esActual ? '#fff' : '#fff')};border:2px solid ${color};
                color:${hecho ? '#fff' : (idx === actual ? '#ff9686' : '#c9cbd1')};font-size:${hecho ? '16px' : '15px'};
                ${esActual ? 'box-shadow:0 0 0 4px rgba(255,150,134,.18)' : ''}">${icono}</div>`;
            const linea = idx < PASOS.length - 1
                ? `<div style="flex:1;height:2px;background:${idx < actual ? '#ff9686' : '#eaecef'};margin-top:-18px"></div>` : '';
            return `<div style="display:flex;align-items:flex-start;flex:${idx < PASOS.length - 1 ? '1' : '0'};min-width:0">
                <div style="display:flex;flex-direction:column;align-items:center;gap:6px;width:86px">
                    ${circulo}
                    <span style="font-size:10.5px;text-align:center;line-height:1.15;color:${idx === actual ? '#111' : '#8a8f98'};font-weight:${idx === actual ? '700' : '500'}">${p.t}</span>
                </div>${linea}
            </div>`;
        }).join('');

        return `<div data-pkg="${esc(o.reference)}" style="margin-top:10px">
            <button type="button" class="pkg__bar" data-pkg-toggle="${esc(o.reference)}"
                style="width:100%;text-align:left;cursor:pointer;display:flex;align-items:center;gap:8px;
                padding:9px 11px;border-radius:12px;border:1px solid var(--border,#eee);background:var(--soft,#fafafa)">
                <span style="font-size:15px">${m.icon}</span>
                <span style="flex:1;min-width:0">
                    <span style="display:block;font-weight:800;font-size:13px;color:${m.tono}">${esc(m.txt)}</span>
                    ${entrega ? `<span style="display:block;font-size:11.5px;color:var(--muted,#777)">${entrega}</span>` : ''}
                </span>
                <span style="font-size:11.5px;color:var(--muted,#888);white-space:nowrap">${abierto ? 'Ocultar' : 'Ver detalle'} ▾</span>
            </button>

            <div data-pkg-detalle style="display:${abierto ? 'block' : 'none'};margin-top:10px">
                <div style="background:${pagoPendiente(o) ? '#fff7e6' : '#eef4fc'};border-radius:12px;padding:12px 14px;display:flex;gap:12px;align-items:flex-start">
                    <span style="font-size:24px;line-height:1">${pagoPendiente(o) ? '⏳' : (abierta ? '⚠️' : PASOS[actual].i)}</span>
                    <div>
                        <div style="font-weight:800;font-size:15px;color:#1f2937">${esc(pagoPendiente(o) ? 'Esperando el pago' : (abierta ? 'Hay una novedad con tu pedido' : PASOS[actual].t))}</div>
                        <div style="font-size:12.5px;color:#55607a;margin-top:2px">${esc(pagoPendiente(o) ? 'Tu pedido se alista en cuanto se confirme el pago con tarjeta. Si ya pagaste, se actualiza solo en unos minutos.' : (abierta ? 'Te escribimos por WhatsApp para resolverlo juntas.' : PASOS[actual].sub))}</div>
                        ${pagoPendiente(o) ? `<button type="button" class="btn btn--primary btn--sm" data-pagar="${esc(o.reference)}"
                            style="margin-top:10px">💳 Volver a pagar</button>
                        <div data-pagar-msg="${esc(o.reference)}" style="font-size:12px;color:#8a6b66;margin-top:6px"></div>` : ''}
                    </div>
                </div>

                <div style="display:flex;align-items:flex-start;margin:18px 0 6px">${pasos}</div>

                <div style="margin-top:14px;border:1px solid var(--border,#eee);border-radius:12px;overflow:hidden">
                    <div style="padding:9px 12px;background:var(--soft,#fafafa);font-weight:800;font-size:13px">🕐 Historial del paquete</div>
                    <div style="padding:4px 12px 10px">
                        ${eventos.map(e => `<div style="display:flex;gap:10px;align-items:flex-start;padding:9px 0;border-bottom:1px solid var(--border,#f0f0f0)">
                            <span style="font-size:15px;line-height:1.2">${e.i}</span>
                            <span style="flex:1;min-width:0">
                                <span style="display:block;font-size:13px;font-weight:600;color:#1f2937">${esc(e.t)}</span>
                                ${e.sub ? `<span style="display:block;font-size:11.5px;color:#8a8f98">${esc(e.sub)}</span>` : ''}
                            </span>
                            <span style="font-size:11px;color:#9aa0a6;white-space:nowrap">${hace(e.f)}</span>
                        </div>`).join('') || '<div style="font-size:12.5px;color:#8a8f98;padding:10px 0">Todavía no hay movimientos.</div>'}
                    </div>
                </div>
            </div>
        </div>`;
    }

    /* ---------------- pedidos ---------------- */
    async function cargarPedidos() {
        const cont = $('listaPedidos');
        const { data, error } = await sb.from('orders')
            .select('id,reference,total,status,payment_status,payment_method,transaction_id,created_at,delivery_point,delivery_type,items,factura_numero')
            .eq('user_id', yo.id)
            .order('created_at', { ascending: false })
            .limit(60);

        const quien = yo && yo.email ? yo.email : '';
        if (error) {
            cont.innerHTML = `<div class="empty">No se pudieron cargar tus pedidos (${esc(error.message)}).<br>
                <span style="font-size:12px;color:#999">Sesión: ${esc(quien)}</span><br>
                <button class="btn btn--ghost btn--sm" onclick="location.reload()">Reintentar</button></div>`;
            return;
        }
        if (!data || !data.length) {
            const esAdmin = /baratuss|cindyrubiomusic/i.test(quien);
            cont.innerHTML = `<div class="empty">
                ${esAdmin
                    ? `Estás con la cuenta de <b>administración</b> (${esc(quien)}).<br>Los pedidos de clientas se ven desde el panel, no acá.<br><a href="panel/">Ir al panel →</a>`
                    : `Todavía no tenés pedidos.<br><a href="index.html">Ver la tienda →</a>`}
                <br><span style="font-size:12px;color:#999">Sesión: ${esc(quien)}</span>
                <br><button class="btn btn--ghost btn--sm" onclick="location.reload()">↻ Actualizar</button>
            </div>`;
            return;
        }

        /* ---- seguimiento del paquete (la clienta ve dónde va) ---- */
        const refs = data.map(o => o.reference);
        const [dsp, inc] = await Promise.all([
            sb.from('despachos').select('order_reference,estado_logistico,fecha_programada,destino,notas,updated_at').in('order_reference', refs),
            sb.from('incidencias_entrega').select('order_reference,estado,motivo,nivel_propuesto,nivel_aprobado,creado_en,resuelto_en').in('order_reference', refs)
        ]);
        const dspPorRef = {};
        (dsp.data || []).forEach(d => { if (!dspPorRef[d.order_reference] || new Date(d.updated_at) > new Date(dspPorRef[d.order_reference].updated_at)) dspPorRef[d.order_reference] = d; });
        const incPorRef = {};
        (inc.data || []).forEach(i => { (incPorRef[i.order_reference] = incPorRef[i.order_reference] || []).push(i); });

        const v = visto();
        let nuevas = 0;
        const barra = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;font-size:12px;color:#8a8f98">
            <span>${data.length} pedido${data.length === 1 ? '' : 's'} · ${esc(quien)}</span>
            <button class="btn btn--ghost btn--sm" id="refPedidos">↻ Actualizar</button>
        </div>`;
        cont.innerHTML = barra + data.map(o => {
            const cambio = v[o.reference] && v[o.reference] !== o.status;
            if (cambio) nuevas++;
            let items = [];
            try {
                items = typeof o.items === 'string' ? JSON.parse(o.items) : (o.items || []);
            } catch (e) { items = []; }
            const lista = (items || []).slice(0, 6).map(it => {
                const nom = it.name || it.nombre || ('Producto ' + (it.id || ''));
                const qty = it.qty || it.cantidad || 1;
                const talla = it.size || it.talla ? ` · ${esc(it.size || it.talla)}` : '';
                return `<li><span>${esc(nom)}${talla} ×${qty}</span></li>`;
            }).join('');
            return `<div class="card">
                <div class="card__top">
                    <div>
                        <div class="card__ref">${esc(o.reference)} ${cambio ? '<span class="chip chip--ok">actualizado</span>' : ''}</div>
                        <div class="card__fecha">${fmtFecha(o.created_at)}${o.delivery_point ? ' · ' + esc(o.delivery_point) : ''}</div>
                    </div>
                    <div class="card__total">${money(o.total)}</div>
                </div>
                <div style="margin-top:8px">${dspPorRef[o.reference] ? '' : chip(o.status)}</div>
                ${lista ? `<ul class="card__items">${lista}</ul>` : ''}
                ${bloquePaquete(o, dspPorRef[o.reference], incPorRef[o.reference] || [])}
            </div>`;
        }).join('');

        /* abrir / cerrar el detalle del pedido */
        cont.querySelectorAll('[data-pkg-toggle]').forEach(btn => {
            btn.onclick = () => {
                const ref = btn.getAttribute('data-pkg-toggle');
                const det = btn.parentElement.querySelector('[data-pkg-detalle]');
                const rot = btn.querySelector('span:last-child');
                const abre = det.style.display === 'none';
                det.style.display = abre ? 'block' : 'none';
                if (abre) ABIERTOS.add(ref); else ABIERTOS.delete(ref);
                if (rot) rot.textContent = abre ? 'Ocultar ▾' : 'Ver detalle ▾';
            };
        });

        /* tocar la tarjeta también abre el detalle */
        cont.querySelectorAll('.card').forEach(card => {
            const btn = card.querySelector('[data-pkg-toggle]');
            if (!btn) return;
            card.style.cursor = 'pointer';
            card.addEventListener('click', ev => {
                if (ev.target.closest('[data-pkg-detalle]')) return;
                if (ev.target.closest('button') || ev.target.closest('a')) return;
                btn.click();
            });
        });

        const rf = $('refPedidos');
        if (rf) rf.onclick = () => { rf.textContent = 'Actualizando…'; cargarPedidos(); };

        const b = $('bPedidos');
        if (b) b.innerHTML = nuevas ? `<span class="badge">${nuevas}</span>` : '';
        if (nuevas) {
            $('novedades').innerHTML = `<div class="aviso"><b>Tenés ${nuevas} pedido(s) con novedades.</b> Te marcamos cuáles cambiaron de estado.</div>`;
        }
        // lo visto se actualiza al abrir la pestaña de pedidos
        data.forEach(o => marcarVisto(o.reference, o.status));
    }

    /* ---------------- 🔁 volver a pagar un pedido pendiente ---------------- */
    async function reintentarPago(ref, btn) {
        if (!ref) return;
        const msg = document.querySelector('[data-pagar-msg="' + (window.CSS && CSS.escape ? CSS.escape(ref) : ref) + '"]');
        if (btn) { btn.disabled = true; }
        if (msg) msg.textContent = '⏳ Preparando el enlace de pago…';
        try {
            // La sesión de la cuenta va en el header: el servidor comprueba que el pedido sea tuyo.
            const s = await sb.auth.getSession();
            const tok = s && s.data && s.data.session ? s.data.session.access_token : '';
            if (!tok) { if (msg) msg.textContent = 'Iniciá sesión para pagar tu pedido.'; return; }
            const r = await fetch(SUPABASE_URL + '/functions/v1/pagos-noshow', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY, 'Authorization': 'Bearer ' + tok },
                body: JSON.stringify({ accion: 'reintentar-pago', reference: ref })
            });
            const d = await r.json().catch(() => ({}));
            if (d && d.ok && d.url) {
                if (msg) msg.textContent = '✅ Redirigiendo a la pasarela de pago…';
                window.location.href = d.url;
            } else {
                const detalle = (d && (d.error || d.error)) || 'No se pudo preparar el pago.';
                if (msg) msg.textContent = '😕 ' + detalle;
                toast('😕 ' + detalle);
            }
        } catch (_e) {
            if (msg) msg.textContent = '😕 Error de conexión. Probá de nuevo.';
        } finally {
            if (btn) btn.disabled = false;
        }
    }

    /* ---------------- favoritos ---------------- */
    async function cargarFavoritos() {
        const cont = $('listaFav');
        const { data: favs, error } = await sb.from('wishlists').select('id,product_id,created_at').eq('user_id', yo.id);
        if (error) { cont.innerHTML = `<div class="empty">No se pudieron cargar tus favoritos.</div>`; return; }
        if (!favs || !favs.length) {
            cont.innerHTML = `<div class="empty">Todavía no guardaste favoritos.</div>`;
            return;
        }
        const ids = favs.map(f => f.product_id).filter(Boolean);
        let prods = [];
        if (ids.length) {
            const r = await sb.from('inventory').select('id,nombre,sale_price,imagen_url,stock,estado').in('id', ids);
            prods = r.data || [];
        }
        const porId = {};
        prods.forEach(p => { porId[p.id] = p; });

        cont.innerHTML = favs.map(f => {
            const p = porId[f.product_id];
            if (!p) return '';
            const agotado = Number(p.stock || 0) <= 0;
            return `<div class="card fav">
                <img src="${esc(p.imagen_url || '')}" alt="" onerror="this.style.visibility='hidden'">
                <div style="flex:1">
                    <div class="fav__name">${esc(p.nombre)}</div>
                    <div class="fav__price">${money(p.sale_price)} ${agotado ? '<span class="chip chip--bad">agotado</span>' : ''}</div>
                </div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
                    <a class="btn btn--ghost btn--sm" href="index.html">Ver</a>
                    <button class="btn btn--ghost btn--sm" data-quitar="${f.id}">Quitar</button>
                </div>
            </div>`;
        }).join('') || `<div class="empty">Todavía no guardaste favoritos.</div>`;

        const b = $('bFav');
        if (b) b.innerHTML = favs.length ? `<span class="badge">${favs.length}</span>` : '';
    }

    async function quitarFavorito(id) {
        const { error } = await sb.from('wishlists').delete().eq('id', id).eq('user_id', yo.id);
        if (error) { toast('No se pudo quitar'); return; }
        toast('Quitado de favoritos');
        cargarFavoritos();
    }

    /* ---------------- cupones ---------------- */
    /* El código interno no dice nada (AMIG7K2P): se le pone nombre para que se entienda */
    function nombreCupon(c) {
        const o = String((c && c.origen) || '').toLowerCase();
        if (o === 'referido' || o === 'amiga') return '💛 Cupón de amiga';
        if (o === 'bienvenida') return '🎁 Cupón de bienvenida';
        if (o === 'contingencia' || o === 'compensacion') return '🎟️ Cupón de compensación';
        if (o === 'promocion' || o === 'promo') return '✨ Cupón de promoción';
        return '🎟️ Cupón BARATUSS';
    }
    function explicaCupon(c) {
        const o = String((c && c.origen) || '').toLowerCase();
        if (o === 'referido' || o === 'amiga') return 'Te lo ganaste porque una amiga compró con tu código';
        if (o === 'bienvenida') return 'Regalo por crear tu cuenta';
        if (o === 'contingencia' || o === 'compensacion') return 'Compensación por un inconveniente con tu pedido';
        if (o === 'promocion' || o === 'promo') return 'Promoción de BARATUSS';
        return 'Descuento en tu próxima compra';
    }

    async function cargarCupones() {
        const cont = $('listaCupones');
        const correo = (perfil && perfil.email) || (yo.email || '');
        let filas = [];
        const r1 = await sb.from('cupones').select('codigo,valor,tipo,tope,origen,expira_en,usado_en,activo').eq('user_id', yo.id);
        if (!r1.error && r1.data) filas = r1.data;
        if (!filas.length && correo) {
            const r2 = await sb.from('cupones').select('codigo,valor,tipo,tope,origen,expira_en,usado_en,activo').eq('cliente_email', correo);
            if (!r2.error && r2.data) filas = r2.data;
        }
        if (!filas.length) {
            cont.innerHTML = `<div class="empty">No tenés cupones por ahora.<br>Al registrarte ganás 10% de bienvenida.</div>`;
            return;
        }
        const hoy = Date.now();
        cont.innerHTML = filas.map(c => {
            const vencido = c.expira_en && new Date(c.expira_en).getTime() < hoy;
            const usado = !!c.usado_en;
            const estado = usado ? '<span class="chip chip--bad">usado</span>' : (vencido ? '<span class="chip chip--bad">vencido</span>' : '<span class="chip chip--ok">disponible</span>');
            const cuando = c.expira_en ? 'Vence ' + fmtFecha(c.expira_en) : 'Sin vencimiento';
            return `<div class="card cupon">
                <div class="cupon__code">${esc(c.codigo)}</div>
                <div style="flex:1">
                    <div class="fav__name">${nombreCupon(c)}${String(c.tipo || '').includes('porcentaje')
                        ? ' · ' + Number(c.valor) + '% de descuento' + (c.tope ? ' (tope ' + money(c.tope) + ')' : '')
                        : ' · ' + money(c.valor) + ' de descuento'}</div>
                    <div class="mini" style="margin-top:2px">${explicaCupon(c)}</div>
                    <div class="mini">${cuando} ${estado}</div>
                </div>
                ${!usado && !vencido ? `<button class="btn btn--ghost btn--sm" data-copiar="${esc(c.codigo)}">Copiar</button>` : ''}
            </div>`;
        }).join('');
        const b = $('bCup');
        const libres = filas.filter(c => !c.usado_en && (!c.expira_en || new Date(c.expira_en).getTime() >= hoy)).length;
        if (b) b.innerHTML = libres ? `<span class="badge">${libres}</span>` : '';
    }

    /* ---------------- comprobantes de compra ---------------- */
    /* Toda compra es un «comprobante de compra». La FACTURA se emite recién
       cuando el pedido se entrega (regla del negocio). */
    async function cargarComprobantes() {
        const cont = $('listaComprobantes');
        if (!cont) return;
        const { data, error } = await sb.from('orders')
            .select('id,reference,total,status,payment_status,payment_method,created_at,delivery_point,delivery_type,items,factura_numero')
            .eq('user_id', yo.id)
            .order('created_at', { ascending: false })
            .limit(60);
        if (error) { cont.innerHTML = `<div class="empty">No se pudieron cargar tus comprobantes.</div>`; return; }
        if (!data || !data.length) { cont.innerHTML = `<div class="empty">Todavía no tenés comprobantes de compra.</div>`; return; }
        const refs = data.map(o => o.reference);
        const { data: dsp } = await sb.from('despachos')
            .select('order_reference,estado_logistico,updated_at').in('order_reference', refs);
        const dspPorRef = {};
        (dsp || []).forEach(d => { if (!dspPorRef[d.order_reference] || new Date(d.updated_at) > new Date(dspPorRef[d.order_reference].updated_at)) dspPorRef[d.order_reference] = d; });
        cont.innerHTML = data.map(o => {
            const est = String((dspPorRef[o.reference] && dspPorRef[o.reference].estado_logistico) || o.status || '');
            const entregado = /entregado/i.test(est);
            let items = [];
            try { items = typeof o.items === 'string' ? JSON.parse(o.items) : (o.items || []); } catch (e) { items = []; }
            const lista = (items || []).slice(0, 6).map(it => {
                const nom = it.name || it.nombre || ('Producto ' + (it.id || ''));
                const qty = it.qty || it.cantidad || 1;
                return `<li><span>${esc(nom)} ×${qty}</span></li>`;
            }).join('');
            return `<div class="card">
                <div class="card__top">
                    <div>
                        <div class="card__ref">${esc(o.reference)} ${entregado ? '<span class="chip chip--ok">entregado</span>' : ''}</div>
                        <div class="card__fecha">${fmtFecha(o.created_at)}${o.delivery_point ? ' · ' + esc(o.delivery_point) : ''}</div>
                    </div>
                    <div class="card__total">${money(o.total)}</div>
                </div>
                ${lista ? `<ul class="card__items">${lista}</ul>` : ''}
                <div class="mini" style="margin-top:8px;">${entregado ? '📄 Tu factura ya está disponible en «Facturas».' : '🧾 Comprobante de compra · la factura se emite al entregar el pedido.'}</div>
            </div>`;
        }).join('');
    }

    /* ---------------- facturas ---------------- */
    async function cargarFacturas() {
        const cont = $('listaFacturas');
        const correo = (perfil && perfil.email) || (yo.email || '');
        if (!correo) { cont.innerHTML = `<div class="empty">No hay facturas a tu nombre.</div>`; return; }
        const { data, error } = await sb.from('fac_facturas')
            .select('numero,numero_control,fecha_emision,total,estado,pdf_url')
            .eq('email_cliente', correo)
            .order('fecha_emision', { ascending: false })
            .limit(40);
        if (error) { cont.innerHTML = `<div class="empty">No se pudieron cargar tus facturas.</div>`; return; }
        if (!data || !data.length) { cont.innerHTML = `<div class="empty">Todavía no tenés facturas emitidas.<br><span class="mini">La factura se emite cuando tu pedido se entrega.</span></div>`; return; }
        cont.innerHTML = data.map(f => `<div class="card">
            <div class="card__top">
                <div>
                    <div class="card__ref">Factura ${esc(f.numero || '—')}</div>
                    <div class="card__fecha">${fmtFecha(f.fecha_emision)}</div>
                </div>
                <div class="card__total">${money(f.total)}</div>
            </div>
            <div class="row">
                ${f.pdf_url ? `<a class="btn btn--ghost btn--sm" href="${esc(f.pdf_url)}" target="_blank" rel="noopener">Ver PDF</a>` : '<span class="mini">Sin PDF adjunto</span>'}
            </div>
        </div>`).join('');
    }

    /* ---------------- mis datos ---------------- */
    async function cargarDatos() {
        const { data } = await sb.from('profiles')
            .select('name,email,phone,address,city,dui,codigo_referido,ccf_razon_social,ccf_nit,ccf_nrc,ccf_giro,ccf_direccion')
            .eq('id', yo.id).maybeSingle();
        perfil = data || {};
        $('dNombre').value = perfil.name || '';
        $('dCorreo').value = perfil.email || yo.email || '';
        if ($('dUsuario')) $('dUsuario').value = perfil.codigo_referido || '';
        $('dTelefono').value = perfil.phone || '';
        $('dDireccion').value = perfil.address || '';
        $('dCiudad').value = perfil.city || '';
        pintarCCF();
        const nom = (perfil.name || '').split(' ')[0];
        if (nom) $('hola').textContent = 'Hola, ' + nom;
        pintarInvita();
    }

    /* ---------------- 🎁 invitá a una amiga ---------------- */
    function pintarInvita() {
        const box = $('invitaCard');
        if (!box) return;
        const codigo = (perfil && perfil.codigo_referido) ? String(perfil.codigo_referido) : '';
        if (!codigo) { box.innerHTML = ''; return; }
        const texto = encodeURIComponent('¡Mirá BARATUSS! 💖 Usá mi código ' + codigo + ' y tenés 10% en tu primera compra: https://baratuss.github.io');
        box.innerHTML = `
          <div class="card" style="border:1.5px solid #ffd9d2;background:linear-gradient(135deg,#fff7f5,#fff);">
            <div style="font-weight:800;font-size:1rem;color:#b9453a;">🎁 Invitá a una amiga</div>
            <div class="mini" style="margin:6px 0 12px;line-height:1.5;">
              Ella gana <b>10%</b> en su primera compra (tope $5) y vos ganás tu premio cuando ella reciba su pedido.
            </div>
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
              <div style="font-family:ui-monospace,monospace;font-weight:800;letter-spacing:2px;font-size:1.15rem;padding:10px 16px;background:#fff;border:1.5px dashed #ffb3a6;border-radius:12px;">${esc(codigo)}</div>
              <button class="btn btn--primary btn--sm" id="btnCopiarRef">Copiar</button>
              <a class="btn btn--ghost btn--sm" target="_blank" rel="noopener" href="https://wa.me/?text=${texto}">Compartir por WhatsApp</a>
            </div>
          </div>`;
        const b = $('btnCopiarRef');
        if (b) b.addEventListener('click', async () => {
            try { await navigator.clipboard.writeText(codigo); toast('Código copiado ✅'); }
            catch (e) { toast('Tu código es ' + codigo); }
        });
    }

    async function guardarDatos() {
        const cambios = {
            phone: ($('dTelefono').value || '').trim() || null,
            address: ($('dDireccion').value || '').trim() || null,
            city: ($('dCiudad').value || '').trim() || null,
        };

        /* 👤 Nombre de usuario (código de amiga): editable desde el perfil.
           Máximo 8 caracteres (letras/números) y no puede estar tomado. */
        const uEl = $('dUsuario');
        if (uEl) {
            const actual = String((perfil && perfil.codigo_referido) || '').toUpperCase();
            const u = String(uEl.value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
            uEl.value = u;
            if (u.length < 3) { toast('El nombre de usuario necesita al menos 3 letras o números'); return; }
            if (u !== actual) {
                try {
                    const r = await fetch(SUPABASE_URL + '/functions/v1/cupones', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY, 'Authorization': 'Bearer ' + SUPABASE_ANON_KEY },
                        body: JSON.stringify({ accion: 'disponible', codigo: u })
                    });
                    const d = await r.json().catch(() => ({}));
                    if (d && d.ok === true && d.disponible === false) { toast('Ese nombre de usuario ya está en uso. Probá otro.'); return; }
                } catch (_e) { /* si no se pudo comprobar, se intenta guardar igual */ }
                cambios.codigo_referido = u;
            }
        }

        const { error } = await sb.from('profiles').update(cambios).eq('id', yo.id);
        if (error) {
            if (error.code === '23505') toast('Ese nombre de usuario ya está en uso. Probá otro.');
            else toast('No se pudo guardar: ' + error.message);
            return;
        }
        toast('Datos guardados');
        cargarDatos();
    }


    /* ---------------- comprobante de crédito fiscal (CCF) ---------------- */
    function pintarCCF() {
        if (!$('ccfRazon')) return;
        $('ccfRazon').value = perfil.ccf_razon_social || perfil.name || '';
        $('ccfNit').value = perfil.ccf_nit || '';
        $('ccfNrc').value = perfil.ccf_nrc || '';
        $('ccfGiro').value = perfil.ccf_giro || '';
        $('ccfDireccion').value = perfil.ccf_direccion || perfil.address || '';
        // Si ya tiene datos cargados, la tarjeta abre sola
        if (perfil.ccf_nit) {
            $('ccfForm').hidden = false;
            $('ccfToggle').textContent = 'Editar datos';
        }
    }

    async function guardarCCF() {
        const msg = $('ccfMsg');
        const razon = ($('ccfRazon').value || '').trim();
        const nit = ($('ccfNit').value || '').trim();
        const nrc = ($('ccfNrc').value || '').trim();
        const giro = ($('ccfGiro').value || '').trim();
        const dir = ($('ccfDireccion').value || '').trim();
        const nitDig = nit.replace(/\D/g, '');
        const nrcDig = nrc.replace(/\D/g, '');
        msg.style.color = '#b9453a';
        if (razon.length < 3) { msg.textContent = '⚠️ Escribí la razón social.'; return; }
        if (nitDig.length < 9 || nitDig.length > 14) { msg.textContent = '⚠️ Revisá el NIT (0000-000000-000-0).'; return; }
        if (nrcDig.length < 5 || nrcDig.length > 7) { msg.textContent = '⚠️ Revisá el NRC (00000-0).'; return; }
        if (giro.length < 3) { msg.textContent = '⚠️ Escribí el giro o actividad económica.'; return; }
        if (dir.length < 5) { msg.textContent = '⚠️ Escribí la dirección fiscal.'; return; }

        msg.style.color = '#6b5c25';
        msg.textContent = '💾 Enviando…';
        const { error } = await sb.from('profiles').update({
            ccf_razon_social: razon, ccf_nit: nit, ccf_nrc: nrc,
            ccf_giro: giro, ccf_direccion: dir,
        }).eq('id', yo.id);
        if (error) { msg.style.color = '#b9453a'; msg.textContent = '⚠️ No se pudo guardar: ' + error.message; return; }

        // La solicitud queda registrada para emitir el CCF en PDF
        const { error: err2 } = await sb.from('ccf_solicitudes').insert({
            user_id: yo.id, email: (perfil && perfil.email) || (yo.email || ''),
            razon_social: razon, nit, nrc, giro, direccion: dir, estado: 'pendiente',
        });
        msg.style.color = '#1a7f4b';
        msg.textContent = err2
            ? '✅ Datos guardados. (No pudimos registrar la solicitud: ' + err2.message + ')'
            : '✅ ¡Enviado! Emitimos tu CCF y te llega en PDF a ' + ((perfil && perfil.email) || yo.email || 'tu correo') + '.';
        perfil.ccf_razon_social = razon; perfil.ccf_nit = nit; perfil.ccf_nrc = nrc;
        perfil.ccf_giro = giro; perfil.ccf_direccion = dir;
        $('ccfToggle').textContent = 'Editar datos';
        toast('Datos fiscales guardados');
    }

    /* ---------------- 🔴 EN VIVO (16-dic-2026) ----------------
       Si cambia el estado del pedido o del paquete, esta pantalla se
       actualiza sola: sin darle «Actualizar» ni recargar la página.
       Va por Supabase Realtime (postgres_changes) y, por si el canal
       se cae, hay un refresco cada 20 s mientras la pestaña se ve. */
    let _rtPedidos = null, _rtTimer = null;
    async function enVivo() {
        if (!sb || !yo) return;
        /* El token de la sesión va ANTES de suscribir: si no, el canal puede
           quedar con rol anónimo y la RLS no le manda los cambios. */
        try {
            const s = await sb.auth.getSession();
            const tok = s && s.data && s.data.session ? s.data.session.access_token : null;
            if (tok && sb.realtime && typeof sb.realtime.setAuth === 'function') {
                try { await sb.realtime.setAuth(tok); } catch (_e) { }
            }
        } catch (_e) { }
        const refrescar = () => {
            const panel = $('p-pedidos');
            const activo = panel && panel.classList.contains('on');
            if (!activo) {
                /* No está mirando Pedidos: solo se le avisa, sin marcarlo visto */
                const nv = $('novedades');
                if (nv) nv.innerHTML = '<div class="aviso"><b>Tu pedido cambió de estado.</b> Abrí «Pedidos» para verlo.</div>';
                return;
            }
            clearTimeout(_rtTimer);
            _rtTimer = setTimeout(() => { try { cargarPedidos(); } catch (_e) { } }, 350);
        };
        try {
            if (_rtPedidos) { try { sb.removeChannel(_rtPedidos); } catch (_e) { } _rtPedidos = null; }
            _rtPedidos = sb.channel('cuenta-pedidos-' + yo.id)
                .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: 'user_id=eq.' + yo.id }, refrescar)
                .on('postgres_changes', { event: '*', schema: 'public', table: 'despachos' }, refrescar)
                .on('postgres_changes', { event: '*', schema: 'public', table: 'incidencias_entrega' }, refrescar)
                .subscribe((st) => {
                    if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT' || st === 'CLOSED') {
                        setTimeout(() => { try { enVivo(); } catch (_e) { } }, 3000);
                    }
                });
        } catch (_e) { }
        if (!window.__rtPedidosTimer) {
            window.__rtPedidosTimer = setInterval(() => {
                if (document.visibilityState === 'visible') refrescar();
            }, 20000);
        }
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') refrescar();
        });
    }

    /* ---------------- arranque ---------------- */
    async function init() {
        if (!window.supabase || !window.supabase.createClient) {
            $('listaPedidos').innerHTML = '<div class="empty">Falta cargar la librería. Recargá la página.</div>';
            return;
        }
        sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
        const { data: ses } = await sb.auth.getSession();
        yo = ses && ses.session ? ses.session.user : null;

        if (!yo) {
            $('sinSesion').hidden = false;
            $('conSesion').hidden = true;
            $('holaSub').textContent = 'Iniciá sesión para ver tus pedidos y cupones.';
            return;
        }

        $('sinSesion').hidden = true;
        $('conSesion').hidden = false;
        $('btnSalir').hidden = false;

        await cargarDatos();
        cargarPedidos();
        enVivo();
        cargarFavoritos();
        cargarCupones();
        cargarComprobantes();
        cargarFacturas();
        if ($('ccfToggle')) {
            $('ccfToggle').addEventListener('click', () => {
                const f = $('ccfForm');
                f.hidden = !f.hidden;
                $('ccfToggle').textContent = f.hidden ? 'Pedir CCF' : 'Ocultar';
                if (!f.hidden) $('ccfRazon').focus();
            });
        }
        if ($('ccfGuardar')) $('ccfGuardar').addEventListener('click', guardarCCF);

        /* Si entró con #cupones, #facturas… abre esa pestaña */
        const h = (location.hash || '').replace('#', '');
        if (h) abrirTab(h);
        window.addEventListener('hashchange', () => abrirTab((location.hash || '').replace('#', '')));
    }

    /* ---------------- pestaña por hash (#cupones, #facturas…) ---------------- */
    const TABS = ['pedidos', 'cupones', 'comprobantes', 'facturas', 'favoritos', 'datos'];
    function abrirTab(id) {
        if (!id || TABS.indexOf(id) === -1) return;
        document.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t.getAttribute('data-tab') === id));
        document.querySelectorAll('.panel').forEach(p => p.classList.toggle('on', p.id === 'p-' + id));
        if (id === 'pedidos') { const n = $('novedades'); if (n) n.innerHTML = ''; cargarPedidos(); }
        if (id === 'favoritos') cargarFavoritos();
        if (id === 'cupones') cargarCupones();
        if (id === 'comprobantes') cargarComprobantes();
        if (id === 'facturas') cargarFacturas();
        if (id === 'datos') cargarDatos();
    }

    document.addEventListener('click', (ev) => {
        const tab = ev.target.closest && ev.target.closest('.tab');
        if (tab) {
            const id = tab.getAttribute('data-tab');
            document.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t === tab));
            document.querySelectorAll('.panel').forEach(p => p.classList.toggle('on', p.id === 'p-' + id));
            if (id === 'pedidos') { $('novedades').innerHTML = ''; cargarPedidos(); }
            if (id === 'favoritos') cargarFavoritos();
            if (id === 'cupones') cargarCupones();
            if (id === 'comprobantes') cargarComprobantes();
            if (id === 'facturas') cargarFacturas();
            if (id === 'datos') cargarDatos();
            return;
        }
        const q = ev.target.closest && ev.target.closest('[data-quitar]');
        if (q) { quitarFavorito(q.getAttribute('data-quitar')); return; }
        const pg = ev.target.closest && ev.target.closest('[data-pagar]');
        if (pg) { reintentarPago(pg.getAttribute('data-pagar'), pg); return; }
        const c = ev.target.closest && ev.target.closest('[data-copiar]');
        if (c) {
            const code = c.getAttribute('data-copiar');
            try { navigator.clipboard.writeText(code); toast('Código copiado: ' + code); }
            catch (e) { toast('Código: ' + code); }
            return;
        }
    });

    const salir = $('btnSalir');
    if (salir) salir.addEventListener('click', async () => {
        if (sb) await sb.auth.signOut();
        location.href = 'index.html';
    });

    const guardar = $('btnGuardarDatos');
    if (guardar) guardar.addEventListener('click', guardarDatos);

    /* Red de seguridad: si algo falla, se ve en pantalla en vez de quedar vacío */
    window.addEventListener('error', ev => {
        const c = document.getElementById('listaPedidos');
        if (c && !c.innerHTML.trim()) {
            c.innerHTML = '<div class="empty">No se pudo cargar la lista.<br><span style="font-size:12px;color:#999">' +
                String(ev.message || 'error') + '</span><br><button class="btn btn--ghost btn--sm" onclick="location.reload()">↻ Reintentar</button></div>';
        }
    });

    /* Enlace directo: cuenta.html#pedidos (el bot de WhatsApp manda este link) */
    (function abrirTabDelEnlace() {
        const pedido = (location.hash || '').replace('#', '').trim().toLowerCase();
        if (!pedido) return;
        const t = document.querySelector('.tab[data-tab="' + pedido + '"]');
        if (t) setTimeout(() => { try { t.click(); } catch (_e) {} }, 80);
    })();

    init();
})();
