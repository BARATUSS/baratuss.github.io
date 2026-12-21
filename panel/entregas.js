/* ============================================================
   PANEL MÓVIL DE ENTREGA — lógica
   Escanear NO cierra el pedido: identifica el paquete y muestra
   la acción que corresponde. El cierre siempre lo confirma el
   administrador, porque en efectivo hay que cobrar.
   ============================================================ */
(function () {

    Store.init();
    Store.initSession();
    Store.initOrders();

    /* Estado compartido: si alguien entrega desde otro teléfono,
       esta pantalla se actualiza sola en menos de 3 segundos. */
    if (window.Sync) Sync.iniciar(() => { try { render(); } catch (_) { } });

    const $ = (id) => document.getElementById(id);

    let stopId = null;
    let stream = null;
    let rafId = null;

    /* ------------------------------------------------------------
       UTILIDADES
       ------------------------------------------------------------ */
    const money = (n) => '$' + Number(n).toFixed(2);
    const hora = (iso) => iso
        ? new Date(iso).toLocaleTimeString('es-SV', { hour: '2-digit', minute: '2-digit' })
        : '';
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    /* Los pedidos de ejemplo del panel (PEDIDO-BM-xxxxx) NUNCA se operan:
       en Reparto se entrega sobre la base real. Si aparecen, es que la base
       no se pudo leer y hay que avisarlo, no mostrar paquetes que no existen. */
    const esDemo = (o) => /^PEDIDO-BM-/i.test(String((o && o.reference) || ''));
    const fechaCorta = (iso) => {
        if (!iso) return '';
        const d = new Date(String(iso).slice(0, 10) + 'T12:00:00');
        if (isNaN(d)) return '';
        return ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'][d.getDay()] + ' ' + d.getDate() + '/' + (d.getMonth() + 1);
    };
    const fechaDe = (o) => {
        const s = (Store.stops || []).find(x => x.id === (o && o.stop_id));
        return (s && s.date) || (o && o.date) || '';
    };

    let toastTimer = null;
    function toast(msg, kind) {
        const t = $('toast');
        t.textContent = msg;
        t.className = 'toast on' + (kind ? ' ' + kind : '');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { t.className = 'toast'; }, kind === 'err' ? 4200 : 2800);
    }

    /* ------------------------------------------------------------
       PARADA ACTUAL
       ------------------------------------------------------------ */
    function pickStop() {
        const url = new URLSearchParams(location.search).get('stop');
        if (url && Store.stop(url)) return url;
        const hoy = Store.stopsOf();
        if (hoy.length) return hoy[0].id;
        return (Store.stops[0] || {}).id || null;
    }

    function renderStops() {
        const hoy = Store.stopsOf();
        const lista = hoy.length ? hoy : Store.stops;
        $('stops').innerHTML = lista.map(s => {
            const load = Store.stopLoad(s.id);
            return `<button class="stopchip${s.id === stopId ? ' on' : ''}" data-stop="${s.id}">
                ${esc(s.city)} · ${s.from}–${s.to} <span style="opacity:.7">${load ? load.used : 0}/${s.capacity}</span>
            </button>`;
        }).join('');
    }

    function renderHeader() {
        const s = Store.stop(stopId);
        if (!s) {
            $('place').textContent = 'Sin paradas';
            $('placeSub').textContent = '';
            return;
        }
        const load = Store.stopLoad(stopId);
        const hoy = new Date().toISOString().slice(0, 10);
        const cuando = s.date === hoy ? 'hoy' : new Date(s.date + 'T12:00:00').toLocaleDateString('es-SV', { day: '2-digit', month: 'short' });

        $('place').firstChild.nodeValue = s.place;
        $('placeSub').textContent = `${s.from}–${s.to} · ${cuando} · tope ${s.capacity} paquetes`;

        $('progBig').textContent = load.delivered;
        $('progTot').textContent = load.orders.length;
        $('progCap').textContent = `${load.pending} por entregar`;
        const pct = load.orders.length ? Math.round(load.delivered / load.orders.length * 100) : 0;
        $('bar').style.width = pct + '%';
    }

    /* ------------------------------------------------------------
       LISTA DE PAQUETES
       ------------------------------------------------------------ */
    function renderList() {
        const load = Store.stopLoad(stopId);
        if (!load) { $('list').innerHTML = '<div class="empty">Elegí una parada.</div>'; return; }

        const reales = load.orders.filter(o => !esDemo(o));
        const demoFuera = load.orders.length - reales.length;
        const pendientes = reales.filter(o => o.state !== 'entregado')
            .sort((a, b) => (a.slot || '').localeCompare(b.slot || '') || a.customer_name.localeCompare(b.customer_name));
        const hechos = reales.filter(o => o.state === 'entregado')
            .sort((a, b) => (b.delivered_at || '').localeCompare(a.delivered_at || ''));

        $('pendingTitle').textContent = pendientes.length
            ? `Por entregar · ${pendientes.length}`
            : 'Todo entregado';

        const fila = (o, done) => {
            const due = Store.amountDue(o);
            const cash = !done && due > 0;
            // Candado de asistencia: sin confirmación del cliente el paquete no se entrega
            const confirmado = done || !window.Asistencias || Asistencias.puedeEntregar(o.reference);
            return `<div class="pkg${done ? ' pkg--done' : ''}">
                <div class="pkg__main">
                    <div class="pkg__name">${esc(o.customer_name)}</div>
                    <div class="pkg__meta">
                        <span>${esc(o.reference)}</span>
                        ${(fechaDe(o) || o.slot) ? `<span>📅 ${esc(fechaCorta(fechaDe(o)))}${o.slot ? ' · ⏰ ' + esc(o.slot) : ''}</span>` : ''}
                        ${done ? `<span>✔ ${hora(o.delivered_at)}</span>` : ''}
                        ${o.no_show ? `<span style="color:#b45309">no show ×${o.no_show}</span>` : ''}
                    </div>
                </div>
                ${done
                    ? `<span class="pkg__due pkg__due--paid">${due > 0 ? money(due) + ' por cobrar' : 'Pagado'}</span>`
                    : `<span class="pkg__due">${cash ? money(due) + ' a cobrar' : 'Pagado'}</span>
                       ${confirmado
                           ? `<button class="pkg__go" data-entregar="${o.id}">✅ Entregado</button>`
                           : `<button class="pkg__go pkg__go--lock" disabled title="El cliente no ha confirmado">Esperando ✅</button>`}`}
                ${done ? '' : (window.Asistencias ? Asistencias.botonera(o) : '')}
                <button class="pkg__del" data-delrep="${o.id}" title="Eliminar este pedido (devuelve la pieza al inventario)">🗑</button>
            </div>`;
        };

        let html = pendientes.map(o => fila(o, false)).join('');
        if (!reales.length) {
            html = `<div class="empty" style="border-color:#dc2626">
                <b style="color:#dc2626">No se pudo leer la base</b><br>
                Esta parada solo tenía pedidos de ejemplo (${demoFuera}), que no existen en el comercio.
                Recargá con <b>Actualizar</b>; si sigue igual, volvé a entrar desde el panel.
            </div>`;
        } else if (!pendientes.length) {
            html = '<div class="empty">No queda nada pendiente en esta parada.<br>Podés cerrarla.</div>';
        }
        if (hechos.length) {
            html += `<div class="list__title" style="margin-top:18px">Entregados · ${hechos.length}</div>`;
            html += hechos.map(o => fila(o, true)).join('');
        }
        $('list').innerHTML = html;

        // Banner de asistencias: dice si se puede salir a repartir
        if (window.Asistencias) Asistencias.render(pendientes);
    }

    function render() {
        renderStops();
        renderHeader();
        renderList();
    }

    /* ------------------------------------------------------------
       HOJA INFERIOR
       ------------------------------------------------------------ */
    function openSheet(html) {
        $('sheetBody').innerHTML = html;
        $('sheetBg').classList.add('on');
    }

    function closeSheet() {
        $('sheetBg').classList.remove('on');
        $('sheetBody').innerHTML = '';
    }

    /* Confirmación de entrega */
    function openConfirm(o) {
        const due = Store.amountDue(o);
        const items = o.items.map(i => `${i.qty}× ${esc(i.name)} <span style="opacity:.7">(${esc(i.variant)})</span>`).join('<br>');

        openSheet(`
            <h3>Confirmar entrega</h3>
            <div class="sheet__name">${esc(o.customer_name)}</div>
            <div class="sheet__ref">${esc(o.reference)} · ${esc(o.token)}</div>
            <div class="sheet__items">${items}</div>

            ${due > 0
                ? `<div class="money"><small>Cobrar en efectivo</small><b>${money(due)}</b></div>`
                : `<div class="money money--paid"><b>PAGADO</b><small>No hay que cobrar</small></div>`}

            <div class="sheet__actions">
                ${due > 0
                    ? `<button class="go" data-act="deliver" data-id="${o.id}" data-amt="${due}">💵 Cobrar ${money(due)} y entregar</button>
                       <button class="ghost" data-act="nowpay" data-id="${o.id}">Entregar sin cobrar (no recomendado)</button>`
                    : `<button class="go" data-act="deliver" data-id="${o.id}" data-amt="0">✔ Confirmar entregado</button>`}
                <button class="ghost" data-act="cancel">Cancelar</button>
            </div>
        `);

        /* El admin puede cerrar con la cámara tras confirmar */
        navigator.vibrate && navigator.vibrate(30);
    }

    /* No show, individual */
    function openNoShow(o) {
        openSheet(`
            <h3>No show</h3>
            <div class="sheet__name">${esc(o.customer_name)}</div>
            <div class="sheet__ref">${esc(o.reference)}</div>
            <div class="sheet__items">El pedido <b>no se cancela</b>: queda pendiente para reagendar
            o para retiro en agencia. Se registra el intento.</div>
            <input class="note-in" id="nsNote" placeholder="Motivo (opcional): no llegó, no contesta…">
            <div class="sheet__actions">
                <button class="go" id="nsGo" style="background:#b45309;border-color:#b45309" data-act="noshow-go" data-id="${o.id}">Marcar no show</button>
                <button class="ghost" data-act="cancel">Cancelar</button>
            </div>
        `);
    }

    /* Cierre de parada */
    function openCloseStop() {
        const pend = Store.pendingAtStop(stopId);
        window.__pendCierre = pend.map(o => o.reference);
        if (!pend.length) {
            openSheet(`
                <h3>Cerrar parada</h3>
                <div class="sheet__name">Todo entregado</div>
                <div class="sheet__items">No queda ningún paquete pendiente en esta parada.</div>
                <div class="sheet__actions">
                    <button class="go" data-act="cancel">Listo</button>
                </div>
            `);
            return;
        }

        openSheet(`
            <h3>Cerrar parada · ${pend.length} sin entregar</h3>
            <div class="sheet__items" style="margin-bottom:14px">Marcá qué pasó con cada uno.</div>
            ${pend.map(o => `
                <div class="pkg" style="margin-bottom:9px">
                    <div class="pkg__main">
                        <div class="pkg__name">${esc(o.customer_name)}</div>
                        <div class="pkg__meta"><span>${esc(o.reference)}</span><span>⏰ ${o.slot || '—'}</span></div>
                    </div>
                    <button class="pkg__go" style="background:#fff;border-color:#b45309;color:#b45309"
                        data-act="noshow" data-id="${o.id}">No vino</button>
                </div>
            `).join('')}
            <div class="sheet__actions">
                <button class="pk" style="background:#b45309;border-color:#b45309;color:#fff" data-act="noshow-todo">No vino ninguno (${pend.length})</button>
                <button class="ghost" data-act="cancel">Dejar pendiente por ahora</button>
            </div>
        `);
    }

    /* ------------------------------------------------------------
       ACCIONES
       ------------------------------------------------------------ */
    function handleCode(code) {
        if (!stopId) { toast('Elegí una parada primero', 'err'); return; }

        const r = Store.scanAtStop(stopId, code);

        if (!r.ok) {
            if (r.reason === 'otra-parada') {
                toast('⚠ ' + r.error + '. Ese paquete no se entrega acá.', 'warn');
            } else if (r.reason === 'ya-entregado') {
                toast('✔ ' + r.error, 'warn');
            } else if (r.reason === 'otro-canal') {
                toast('✕ ' + r.error, 'warn');
            } else {
                toast('✕ ' + r.error, 'err');
            }
            return;
        }

        openConfirm(r.order);
    }

    function doDeliver(orderId, amount) {
        const r = Store.deliverAtStop(stopId, orderId, { amountReceived: Number(amount) || 0 });
        if (!r.ok) { toast('✕ ' + r.error, 'err'); return; }
        closeSheet();
        render();
        toast('✔ Entregado: ' + r.order.customer_name + (r.due > 0 ? ' · cobrado ' + money(r.due) : ''), 'ok');
        navigator.vibrate && navigator.vibrate([40, 40, 40]);
    }

    async function doNoShow(orderId) {
        const note = ($('nsNote') && $('nsNote').value.trim()) || 'No se presentó';
        const o = Store.order(orderId);
        if (!o) { toast('✕ No encontré el pedido', 'err'); return; }
        const btn = $('nsGo');
        if (btn) { if (btn.disabled) return; btn.disabled = true; btn.textContent = 'Enviando…'; }

        /* Se guarda en la base: incidencia «esperando cliente» + WhatsApp con
           [Reagendar] [No podré]. Queda pendiente de respuesta, no cancelado. */
        try {
            if (window.REAL && REAL.noShowPedido) await REAL.noShowPedido(o.reference, note);
            else { const r = Store.markNoShow(orderId, note); if (!r.ok) throw new Error(r.error); }
        } catch (e) {
            if (btn) { btn.disabled = false; btn.textContent = 'Marcar no show'; }
            toast('✕ No se pudo marcar: ' + (e && e.message ? e.message : 'error'), 'err');
            return;
        }
        closeSheet();
        toast('✔ No show enviado a ' + (o.customer_name || 'la clienta') + ' · esperando su respuesta', 'warn');
        navigator.vibrate && navigator.vibrate([40, 40, 40]);
        await recargar();
    }

    /* Eliminar un pedido (solo pruebas): borra de la base y la pieza vuelve al stock
       (el disparador liberar_turno_pedido lo hace al borrar la fila). */
    function openEliminar(o) {
        openSheet(`
            <h3>Eliminar pedido</h3>
            <div class="sheet__name">${esc(o.customer_name)}</div>
            <div class="sheet__ref">${esc(o.reference)}</div>
            <div class="sheet__items">Se borra de la base y la pieza <b>vuelve al inventario</b>.
            Solo para pedidos de prueba. No se puede deshacer.</div>
            <div class="sheet__actions">
                <button class="go" data-act="eliminar-go" data-id="${o.id}" style="background:#b9453a;border-color:#b9453a">🗑 Eliminar</button>
                <button class="ghost" data-act="cancel">Cancelar</button>
            </div>
        `);
    }

    async function doEliminar(orderId) {
        const o = Store.order(orderId);
        if (!o) { toast('✕ No encontré el pedido', 'err'); return; }
        if (esDemo(o)) { toast('Los pedidos de ejemplo no se eliminan', 'warn'); return; }
        const ref = o.reference;
        try {
            if (window.__repartoPin) {
                const r = await fetch(REAL.SB_URL + '/functions/v1/reparto-api', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', apikey: REAL.SB_ANON, Authorization: 'Bearer ' + REAL.SB_ANON },
                    body: JSON.stringify({ pin: window.__repartoPin, accion: 'eliminar', reference: ref })
                });
                const d = await r.json().catch(() => ({}));
                if (!r.ok || !d.ok) throw new Error(d.error || ('HTTP ' + r.status));
            } else if (window.REAL && REAL.escribir) {
                await REAL.escribir('DELETE', 'incidencias_entrega?order_reference=eq.' + encodeURIComponent(ref));
                await REAL.escribir('DELETE', 'despachos?order_reference=eq.' + encodeURIComponent(ref));
                await REAL.escribir('DELETE', 'orders?reference=eq.' + encodeURIComponent(ref));
            } else {
                toast('✕ No hay conexión con la base', 'err');
                return;
            }
            closeSheet();
            toast('🗑 Pedido ' + ref + ' eliminado · pieza devuelta al stock', 'warn');
            await recargar();
        } catch (e) {
            toast('✕ No se pudo eliminar: ' + (e && e.message ? e.message : 'error'), 'err');
        }
    }

    /* Cerrar la parada de un tirón: todos los pendientes quedan como no show
       (uno por uno en la base, cada uno con su WhatsApp). */
    async function doNoShowTodos() {
        const refs = (window.__pendCierre || []).slice();
        if (!refs.length) { closeSheet(); return; }
        const ok = confirm('¿Marcar ' + refs.length + ' pedido(s) como «no vino»? Se les manda el mensaje y quedan pendientes de respuesta.');
        if (!ok) return;
        try {
            if (window.REAL && REAL.noShowLote) await REAL.noShowLote(refs, 'No se presentó (cerré la parada)');
            else refs.forEach(rf => { const o = Store.orders.find(x => x.reference === rf); if (o) Store.markNoShow(o.id, 'No se presentó'); });
        } catch (e) {
            toast('✕ ' + (e && e.message ? e.message : 'No se pudo'), 'err');
            return;
        }
        closeSheet();
        toast('✔ ' + refs.length + ' pedido(s) en no show · esperando respuesta', 'warn');
        await recargar();
    }

    /* Después de guardar: volver a leer de la base y repintar */
    async function recargar() {
        try {
            if (typeof window.__repartoRecargar === 'function') await window.__repartoRecargar();
            else render();
        } catch (e) { render(); }
    }

    /* ------------------------------------------------------------
       ESCÁNER
       ------------------------------------------------------------ */
    async function startCamera() {
        /* El navegador solo presta la cámara en HTTPS (o en localhost).
           Sin esto el usuario veía un error técnico incomprensible. */
        if (!window.isSecureContext) {
            toast('La cámara del teléfono solo abre con HTTPS. Entrá por el enlace https:// o escribí el código a mano.', 'warn');
            $('codeInput').focus();
            return;
        }
        if (!('BarcodeDetector' in window)) {
            toast('Este navegador no lee QR con la cámara. Escribí el código a mano o abrí el panel en Chrome para Android.', 'warn');
            $('codeInput').focus();
            return;
        }
        try {
            stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: 'environment' } }, audio: false
            });
        } catch (e) {
            toast('No se pudo abrir la cámara: ' + (e.name === 'NotAllowedError' ? 'permiso denegado' : e.message), 'err');
            return;
        }

        const video = $('camVideo');
        video.srcObject = stream;
        await video.play();
        $('cam').classList.add('on');
        $('camMsg').textContent = 'Apuntá al QR del paquete';

        let detector;
        try {
            detector = new BarcodeDetector({ formats: ['qr_code'] });
        } catch (e) {
            stopCamera();
            toast('El lector de QR no está disponible en este equipo.', 'err');
            return;
        }

        let last = '';
        const tick = async () => {
            if (!stream) return;
            try {
                const codes = await detector.detect(video);
                if (codes && codes.length) {
                    const val = codes[0].rawValue;
                    if (val && val !== last) {
                        last = val;
                        stopCamera();
                        handleCode(val);
                        return;
                    }
                }
            } catch (e) { /* frame ilegible, seguimos */ }
            rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
    }

    function stopCamera() {
        if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
        if (stream) {
            stream.getTracks().forEach(t => t.stop());
            stream = null;
        }
        $('camVideo').srcObject = null;
        $('cam').classList.remove('on');
    }

    /* ------------------------------------------------------------
       EVENTOS
       ------------------------------------------------------------ */
    $('stops').addEventListener('click', (e) => {
        const b = e.target.closest('[data-stop]');
        if (!b) return;
        stopId = b.dataset.stop;
        render();
    });

    $('list').addEventListener('click', (e) => {
        /* Entrega directa: sin escanear y sin entrar a la ficha.
           Es el botón que se usa cuando el escáner no está a mano. */
        const d = e.target.closest('[data-entregar]');
        if (d) {
            const o = Store.order(d.dataset.entregar);
            if (!o) return;
            if (o.state === 'entregado') { toast('✔ Ese pedido ya está entregado', 'warn'); return; }
            /* Si hay dinero pendiente, se abre la ficha para cobrar y entregar en el
               mismo paso: nunca se entrega un paquete con saldo sin registrarlo. */
            if (Store.amountDue(o) > 0) { openConfirm(o); return; }
            if (!confirm('¿Marcar como ENTREGADO el pedido de ' + o.customer_name + '?')) return;
            doDeliver(o.id, 0);
            return;
        }
        const del = e.target.closest('[data-delrep]');
        if (del) {
            const o = Store.order(del.dataset.delrep);
            if (o) openEliminar(o);
            return;
        }
        const b = e.target.closest('[data-open]');
        if (!b) return;
        const o = Store.order(b.dataset.open);
        if (o) openConfirm(o);
    });

    $('sheetBody').addEventListener('click', (e) => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        const act = b.dataset.act;
        const id = b.dataset.id;

        if (act === 'cancel') { closeSheet(); return; }
        if (act === 'deliver') { doDeliver(id, b.dataset.amt); return; }
        if (act === 'nowpay') {
            /* Segundo aviso: entregar sin cobrar es una fuga de dinero */
            const o = Store.order(id);
            openSheet(`
                <h3>Sin cobro</h3>
                <div class="sheet__name">¿Entregar sin cobrar?</div>
                <div class="sheet__items">
                    ${esc(o.customer_name)} debe <b>${money(Store.amountDue(o))}</b>.
                    Si confirmás, el pedido queda como pagado y el dinero no aparece en caja.
                </div>
                <div class="sheet__actions">
                    <button class="go" data-act="deliver" data-id="${id}" data-amt="0">Sí, entregar sin cobrar</button>
                    <button class="ghost" data-act="cancel">Mejor no</button>
                </div>
            `);
            return;
        }
        if (act === 'noshow') { const o = Store.order(id); if (o) openNoShow(o); return; }
        if (act === 'noshow-go') { doNoShow(id); return; }
        if (act === 'noshow-todo') { doNoShowTodos(); return; }
        if (act === 'eliminar-go') { doEliminar(id); return; }
    });

    $('sheetBg').addEventListener('click', (e) => {
        if (e.target === $('sheetBg')) closeSheet();
    });

    $('scanBtn').addEventListener('click', startCamera);
    $('camClose').addEventListener('click', stopCamera);

    $('codeGo').addEventListener('click', () => {
        const v = $('codeInput').value.trim();
        if (!v) { $('codeInput').focus(); return; }
        $('codeInput').value = '';
        handleCode(v);
    });

    $('codeInput').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); $('codeGo').click(); }
    });

    $('btnClose').addEventListener('click', openCloseStop);
    $('btnRefresh').addEventListener('click', async () => {
        /* En modo real el botón tiene que VOLVER A LEER LA BASE. Antes re-sembraba
           los pedidos de ejemplo (Store.initOrders) y borraba lo que se acababa de
           cargar: por eso al actualizar "desaparecía" todo. */
        if (typeof window.__recargar === 'function') {
            try { await window.__recargar(); toast('Actualizado', 'ok'); }
            catch (e) { toast('✕ No se pudo actualizar: ' + (e && e.message ? e.message : 'revisá la conexión'), 'err'); }
            return;
        }
        Store.initOrders();
        const s = Store.stop(stopId);
        if (!s) stopId = pickStop();
        render();
        toast('Actualizado', 'ok');
    });

    /* Para que la página pueda repintar sin volver a sembrar ejemplos */
    window.__pintarReparto = () => {
        const s = Store.stop(stopId);
        if (!s) stopId = pickStop();
        render();
    };

    /* Cambios hechos en el admin (otra pestaña) se reflejan acá */
    window.addEventListener('storage', (e) => {
        if (!e.key) return;
        if (e.key.indexOf('muestra_') !== 0) return;
        Store.initOrders();
        render();
    });

    function onlineState() {
        $('offline').classList.toggle('on', !navigator.onLine);
    }
    window.addEventListener('online', onlineState);
    window.addEventListener('offline', onlineState);
    onlineState();

    /* ------------------------------------------------------------
       ARRANQUE
       ------------------------------------------------------------ */
    stopId = pickStop();
    render();

    /* Para pruebas desde la consola */
    window.ENTREGAS = {
        get stopId() { return stopId; },
        setStop: (id) => { stopId = id; render(); },
        handleCode, render, openConfirm, doDeliver, doNoShow, Store
    };

})();
