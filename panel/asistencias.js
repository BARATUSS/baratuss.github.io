/* ============================================================
   ASISTENCIAS DE ENTREGA
   ------------------------------------------------------------
   Regla del negocio: si el cliente NO confirma, no se sale a
   entregar. Esta pieza guarda la confirmación de cada pedido.

   Estados:
     ok      ✅ confirmó — se puede entregar
     no      ⏳ no contestó — BLOQUEA la salida
     reag    🔁 reagendado — sale de la parada de hoy
     (vacío) ⏳ sin confirmar — también BLOQUEA

   Se guarda en este dispositivo (localStorage). Si la tabla
   `despachos` está disponible, también se empuja al pedido en
   `estado_logistico` para que lo vea cualquier teléfono.
   ============================================================ */
(function () {
    'use strict';

    const KEY = 'muestra_asistencias_v1';
    const LIMITE_REAGENDA = 3;   // 1ª gratis · 2ª última · 3ª cancela

    const Asistencias = {
        datos: {},

        cargar() {
            try {
                const raw = JSON.parse(localStorage.getItem(KEY));
                this.datos = (raw && typeof raw === 'object') ? raw : {};
            } catch (e) { this.datos = {}; }
            return this.datos;
        },

        guardar() {
            try { localStorage.setItem(KEY, JSON.stringify(this.datos)); } catch (e) { }
        },

        de(ref) {
            if (!this.datos) this.cargar();
            return this.datos[ref] || null;
        },

        estado(ref) {
            const d = this.de(ref);
            if (d && d.estado) return d.estado;
            /* La confirmación de verdad vive en la base (bitácora del paquete).
               Si este teléfono nunca la marcó, se lee de ahí: antes la pantalla
               decía "Esperando ✅" y no dejaba entregar aunque la clienta hubiera
               confirmado. */
            try {
                /* `Store` es global del script, no cuelga de window */
                if (typeof Store !== 'undefined' && Array.isArray(Store.orders)) {
                    const o = Store.orders.find(x => x && x.reference === ref);
                    if (o) {
                        if (o.state === 'entregado') return 'ok';
                        if (o.confirmado === 'si') return 'ok';
                    }
                }
            } catch (e) { }
            return '';
        },

        reagendas(ref) {
            const d = this.de(ref);
            return d ? (Number(d.reagendas) || 0) : 0;
        },

        /* ¿Se puede entregar este pedido? Solo si el cliente confirmó */
        puedeEntregar(ref) {
            return this.estado(ref) === 'ok';
        },

        async poner(ref, estado, extra) {
            if (!ref) return;
            if (!this.datos) this.cargar();
            const previo = this.datos[ref] || {};
            const fila = Object.assign({}, previo, extra || {}, {
                estado: estado,
                en: new Date().toISOString(),
            });
            if (estado === 'reag') fila.reagendas = (Number(previo.reagendas) || 0) + 1;
            this.datos[ref] = fila;
            this.guardar();
            this.render(this.ultimaLista);   // repinta con la misma lista de la parada

            // Aviso del límite de reagendas (no cancela solo: avisa)
            if (estado === 'reag' && fila.reagendas >= LIMITE_REAGENDA) {
                if (typeof toast === 'function') {
                    toast('Esta es la 3ª reprogramación: según la regla, el pedido se cancela. Revisalo en Pedidos.', 'err');
                }
            }

            // Empuje al pedido (si `despachos` está disponible)
            try {
                if (typeof REAL !== 'undefined' && REAL && typeof REAL.escribir === 'function' && typeof Store !== 'undefined' && Store && (!Store.esReal || Store.esReal())) {
                    await REAL.escribir('PATCH', 'despachos?order_reference=eq.' + encodeURIComponent(ref),
                        { estado_logistico: estado === 'ok' ? 'confirmado_cliente' : (estado === 'reag' ? 'reagendado' : 'sin_confirmar') });
                }
            } catch (e) { /* queda en el dispositivo; no se pierde nada */ }
            return fila;
        },

        /* Botones para un pedido de la lista de reparto */
        botonera(o) {
            const ref = o && o.reference;
            if (!ref) return '';
            const est = this.estado(ref);
            const b = (v, txt, cls) => `<button type="button" class="asist__b${est === v ? ' on' : ''} ${cls || ''}" data-asist="${v}" data-ref="${String(ref).replace(/"/g, '&quot;')}">${txt}</button>`;
            const n = this.reagendas(ref);
            return `<div class="asist">
                <span class="asist__lbl">${est === 'ok' ? '✅ confirmó' : (est === 'reag' ? '🔁 reagendó' : (est === 'no' ? '⏳ no contestó' : '⏳ sin confirmar'))}${n ? ` · ${n}ª` : ''}</span>
                ${b('ok', '✅', 'asist__b--ok')}
                ${b('no', '⏳', 'asist__b--no')}
                ${b('reag', '🔁', 'asist__b--reag')}
            </div>`;
        },

        /* Cabecera: dice si se puede salir a repartir */
        render(lista) {
            const cont = document.getElementById('asistBanner');
            if (!cont) return;
            if (lista) this.ultimaLista = lista;
            const pedidos = (this.ultimaLista || []).filter(o => o && o.reference && o.state !== 'entregado');
            if (!pedidos.length) { cont.innerHTML = ''; cont.className = 'asist-banner asist-banner--vacio'; return; }

            const ok = pedidos.filter(o => this.estado(o.reference) === 'ok').length;
            const reag = pedidos.filter(o => this.estado(o.reference) === 'reag').length;
            const faltan = pedidos.length - ok - reag;
            const listo = faltan <= 0;

            cont.className = 'asist-banner ' + (listo ? 'asist-banner--ok' : 'asist-banner--block');
            cont.innerHTML = listo
                ? `<b>✅ Todos confirmaron (${ok}/${pedidos.length})</b> · podés salir a repartir${reag ? ` · ${reag} reagendado(s)` : ''}`
                : `<b>🚫 No se puede salir todavía</b><br>
                   ${faltan} de ${pedidos.length} sin confirmar · confirmá por WhatsApp y marcá ✅<br>
                   <small>Regla: si el cliente no confirma, el paquete no sale.</small>`;
        },

        /* Engancha los clics de los botones (delegación) */
        enganchar() {
            document.addEventListener('click', (ev) => {
                const b = ev.target.closest && ev.target.closest('[data-asist]');
                if (!b) return;
                ev.preventDefault();
                ev.stopPropagation();
                const ref = b.getAttribute('data-ref');
                const v = b.getAttribute('data-asist');
                const mismo = this.estado(ref) === v;
                this.poner(ref, mismo ? '' : v).then(() => this.render(this.ultimaLista));
                if (typeof toast === 'function' && !mismo) {
                    const txt = v === 'ok' ? '✅ Confirmado' : (v === 'no' ? '⏳ Marcado sin respuesta' : '🔁 Reagendado');
                    toast(txt);
                }
            });
        },
    };

    Asistencias.cargar();
    Asistencias.enganchar();
    window.Asistencias = Asistencias;
})();
