/* ============================================================
   CAMPANITA — qué tengo que revisar
   Cada aviso lleva el icono de lo que pasó y, al tocarlo, te deja
   en la pantalla donde se resuelve.
   ============================================================ */
(function () {
    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const money = (n) => '$' + Number(n || 0).toFixed(2);

    const K_VISTO = 'baratuss_notif_visto_v1';
    const K_ULTIMA = 'baratuss_notif_ultima_v1';

    const TIPO = {
        reembolso: { icono: '💸', vista: 'cancelaciones', color: '#b45309' },
        contingencia: { icono: '⚠️', vista: 'contingencias', color: '#b91c1c' },
        noshow: { icono: '🚫', vista: 'calendario', color: '#92400e' },
        pedido: { icono: '🛒', vista: 'pedidos', color: '#0f766e' },
        reposicion: { icono: '⏳', vista: 'reposiciones', color: '#6d28d9' },
        cierre: { icono: '🚩', vista: 'calendario', color: '#b45309' },
        cancelado: { icono: '❌', vista: 'cancelaciones', color: '#b91c1c' },
    };

    let items = [];
    let cargado = false;

    function vistos() {
        try { return new Set(JSON.parse(localStorage.getItem(K_VISTO) || '[]')); } catch (e) { return new Set(); }
    }
    function guardarVistos(s) {
        try { localStorage.setItem(K_VISTO, JSON.stringify([...s].slice(-400))); } catch (e) { }
    }
    function ultimaVisita() {
        try { return localStorage.getItem(K_ULTIMA) || new Date(Date.now() - 7 * 86400000).toISOString(); } catch (e) { return new Date(Date.now() - 7 * 86400000).toISOString(); }
    }
    function marcarVisita() {
        try { localStorage.setItem(K_ULTIMA, new Date().toISOString()); } catch (e) { }
    }

    function hace(iso) {
        if (!iso) return '';
        const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
        if (min < 1) return 'ahora';
        if (min < 60) return 'hace ' + min + ' min';
        const h = Math.floor(min / 60);
        if (h < 24) return 'hace ' + h + ' h';
        const d = Math.floor(h / 24);
        return d === 1 ? 'ayer' : 'hace ' + d + ' días';
    }

    async function traer() {
        if (!window.REAL || !REAL.tabla) return [];
        const desde = ultimaVisita();
        const p = (q) => REAL.tabla(q).catch(() => []);
        const [reemb, inc, pedidos, cancel] = await Promise.all([
            p('reembolsos?select=id,order_reference,customer_name,monto,estado,creado_en&estado=in.(pendiente_ejecucion,solicitado,pendiente)&order=creado_en.desc&limit=15'),
            p('incidencias_entrega?select=id,tipo,estado,customer_name,creado_en&estado=in.(abierta,esperando_cliente,esperando_cindy,esperando_reposicion,reembolso_pendiente)&order=id.desc&limit=25'),
            p('orders?select=reference,customer_name,total,created_at,status&created_at=gte.' + encodeURIComponent(desde) + '&order=created_at.desc&limit=15'),
            p('orders?select=reference,customer_name,total,created_at,updated_at,status&status=eq.cancelado&updated_at=gte.' + encodeURIComponent(desde) + '&order=updated_at.desc&limit=15'),
        ]);

        const out = [];
        (reemb || []).forEach(r => out.push({
            id: 'reembolso:' + r.id, tipo: 'reembolso',
            titulo: 'Devolución por pagar · ' + money(r.monto),
            detalle: (r.customer_name || 'Cliente') + (r.order_reference ? ' · ' + r.order_reference : ''),
            cuando: r.creado_en,
        }));
        (inc || []).forEach(i => {
            if (String(i.tipo) === 'no_show') out.push({
                id: 'noshow:' + i.id, tipo: 'noshow',
                titulo: 'No se presentó · ' + (i.estado === 'esperando_cindy' ? 'necesita tu respuesta' : 'esperando respuesta'),
                detalle: i.customer_name || 'Cliente', cuando: i.creado_en,
            });
            else out.push({
                id: 'contingencia:' + i.id, tipo: String(i.tipo) === 'reposicion' ? 'reposicion' : 'contingencia',
                titulo: String(i.tipo) === 'reposicion' ? 'Esperando reposición' : 'Contingencia abierta',
                detalle: i.customer_name || 'Cliente', cuando: i.creado_en,
            });
        });
        /* Cancelaciones: se avisa SIEMPRE (aunque el pedido sea viejo), porque hay
           que revisar si queda otro pedido de la misma clienta. */
        (cancel || []).forEach(o => out.push({
            id: 'cancelado:' + o.reference + ':' + (o.updated_at || ''),
            tipo: 'cancelado',
            titulo: 'Canceló su pedido · ' + money(o.total),
            detalle: (o.customer_name || 'Cliente') + ' · ' + o.reference,
            cuando: o.updated_at || o.created_at,
        }));

        (pedidos || []).forEach(o => {
            if (['cancelado', 'vencido'].includes(String(o.status))) return;
            out.push({
                id: 'pedido:' + o.reference, tipo: 'pedido',
                titulo: 'Pedido nuevo · ' + money(o.total),
                detalle: (o.customer_name || 'Cliente') + ' · ' + o.reference,
                cuando: o.created_at,
            });
        });

        /* Puntos que ya pasaron y quedaron sin cerrar (el «te olvidaste de cerrar») */
        try {
            if (window.NoShow && NoShow.paradas) {
                NoShow.paradas().filter(g => g.pasado || g.esHoy).forEach(g => out.push({
                    id: 'cierre:' + g.stop.id + ':' + g.fecha,
                    tipo: 'cierre',
                    titulo: 'Punto sin cerrar · ' + g.pedidos.length + ' sin entregar',
                    detalle: (g.stop.place || 'Punto') + ' · ' + (g.stop.slot || g.fecha),
                    cuando: (g.fecha || '') + 'T20:00:00',
                }));
            }
        } catch (e) { }

        return out.sort((a, b) => new Date(b.cuando || 0) - new Date(a.cuando || 0));
    }

    function pintar() {
        const btn = $('notifBtn'), panel = $('notifPanel'), n = $('notifN');
        if (!btn || !panel) return;
        const v = vistos();
        const sinLeer = items.filter(x => !v.has(x.id));

        if (n) {
            n.textContent = sinLeer.length > 99 ? '99+' : sinLeer.length;
            n.hidden = !sinLeer.length;
        }

        if (panel.hidden) return;

        if (!items.length) {
            panel.innerHTML = '<div class="notif__vacio">🔔<br><b>No hay nada pendiente</b><div>Cuando pase algo que tengas que revisar, aparece acá.</div></div>';
            return;
        }

        panel.innerHTML = `
            <div class="notif__head">
                <b>Notificaciones</b>
                <button class="notif__todo" data-notif-todo>Marcar todo leído</button>
            </div>
            <div class="notif__lista">
                ${items.map(x => {
                    const t = TIPO[x.tipo] || TIPO.pedido;
                    const leido = v.has(x.id);
                    return `<button class="notif__item${leido ? ' notif__item--leido' : ''}" data-notif="${esc(x.id)}" data-vista="${esc(t.vista)}">
                        <span class="notif__ico" style="border-color:${t.color}22;background:${t.color}12">${t.icono}</span>
                        <span class="notif__txt">
                            <b>${esc(x.titulo)}</b>
                            <span>${esc(x.detalle)}</span>
                        </span>
                        <span class="notif__hora">${esc(hace(x.cuando))}</span>
                        ${leido ? '' : '<span class="notif__punto"></span>'}
                    </button>`;
                }).join('')}
            </div>`;
    }

    async function cargar() {
        items = await traer();
        cargado = true;
        pintar();
    }

    function abrir(estado) {
        const panel = $('notifPanel');
        if (!panel) return;
        panel.hidden = estado === undefined ? !panel.hidden : !estado;
        if (!panel.hidden) { pintar(); if (!cargado) cargar(); }
        marcarVisita();
    }

    function iniciar() {
        const btn = $('notifBtn');
        if (!btn || btn.__listo) return;
        btn.__listo = true;

        btn.addEventListener('click', (ev) => { ev.stopPropagation(); abrir(); });

        document.addEventListener('click', (ev) => {
            const panel = $('notifPanel');
            if (!panel || panel.hidden) return;
            if (panel.contains(ev.target) || ev.target.closest('#notifBtn')) return;
            panel.hidden = true;
        });

        document.addEventListener('click', (ev) => {
            const todo = ev.target.closest && ev.target.closest('[data-notif-todo]');
            if (todo) {
                const v = vistos();
                items.forEach(x => v.add(x.id));
                guardarVistos(v);
                pintar();
                return;
            }
            const it = ev.target.closest && ev.target.closest('[data-notif]');
            if (!it) return;
            const v = vistos();
            v.add(it.getAttribute('data-notif'));
            guardarVistos(v);
            const vista = it.getAttribute('data-vista');
            const panel = $('notifPanel');
            if (panel) panel.hidden = true;
            if (vista && window.setView) setView(vista);
            pintar();
        });

        cargar();
        /* si la base todavía está cargando, se vuelve a intentar */
        setTimeout(cargar, 3000);
        setTimeout(cargar, 9000);
        /* se refresca sola cada 2 minutos */
        setInterval(() => { cargar(); }, 120000);
    }

    window.Notif = { iniciar, cargar, abrir, items: () => items };
    document.addEventListener('DOMContentLoaded', iniciar);
    if (document.readyState !== 'loading') setTimeout(iniciar, 600);
})();
