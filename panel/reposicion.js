/* ============================================================
   EN ESPERA DE REPOSICIÓN
   ------------------------------------------------------------
   Pedidos cuya pieza se dañó, la clienta NO aceptó el descuento
   y decidió ESPERAR a que repongamos (15 días hábiles).

   Acá el admin ve la lista y tiene dos salidas:
     1) 📦 Llegó la pieza → se aparta y se le avisa para coordinar
     2) ❌ Cancelar la espera → cupón 35% (tope $5) y se cierra

   Datos reales: incidencias_entrega + orders + despachos.
   Acciones: función `contingencia` (reposicion_llego / reposicion_cancelar).
   ============================================================ */
(function () {
    'use strict';

    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const money = n => '$' + (Number(n) || 0).toFixed(2);
    const fecha = iso => iso ? new Date(iso).toLocaleDateString('es-SV', { day: '2-digit', month: 'short' }) : '';
    const SB = 'https://lizybztwnlrlvsrmgnug.supabase.co';
    const ANON = 'sb_publishable_m85uJKNu8Izi5ujT8ukWWQ_XvEMOToA';

    async function invocar(accion, body) {
        const t = (typeof REAL !== 'undefined' && REAL.token) ? await REAL.token() : null;
        const r = await fetch(SB + '/functions/v1/contingencia', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                apikey: ANON,
                Authorization: 'Bearer ' + (t || ANON),
            },
            body: JSON.stringify(Object.assign({ accion: accion }, body || {})),
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + r.status));
        return d;
    }

    const Reposicion = {
        filas: [],
        error: '',

        async cargar() {
            const cont = $('reposicionRoot');
            if (!cont) return;
            cont.innerHTML = `<p class="muted">Cargando…</p>`;
            try {
                if (typeof REAL === 'undefined' || typeof REAL.tabla !== 'function') throw new Error('sin datos reales');
                const inc = await REAL.tabla('incidencias_entrega?select=id,order_reference,customer_name,customer_phone,reposicion_dias,creado_en,estado&estado=eq.esperando_reposicion&order=id.desc&limit=100') || [];
                if (!inc.length) { this.filas = []; this.pintar(); return; }

                const refs = [...new Set(inc.map(i => i.order_reference).filter(Boolean))];
                const lista = refs.map(r => '"' + r + '"').join(',');
                const pedidos = await REAL.tabla('orders?select=reference,customer_name,customer_phone,total,delivery_point,items,payment_method&reference=in.(' + encodeURIComponent(lista) + ')') || [];
                const desp = await REAL.tabla('despachos?select=order_reference,notas,estado_logistico&order_reference=in.(' + encodeURIComponent(lista) + ')') || [];
                const porRef = {};
                pedidos.forEach(p => porRef[p.reference] = p);
                const despPorRef = {};
                desp.forEach(d => { if (!despPorRef[d.order_reference]) despPorRef[d.order_reference] = d; });

                this.filas = inc.map(i => ({
                    inc: i,
                    pedido: porRef[i.order_reference] || null,
                    despacho: despPorRef[i.order_reference] || null,
                }));
                this.error = '';
            } catch (e) {
                this.error = String(e.message || e);
                this.filas = [];
            }
            this.pintar();
        },

        pintar() {
            const cont = $('reposicionRoot');
            if (!cont) return;

            if (this.error) {
                cont.innerHTML = `<div class="card"><b>No se pudo leer la lista</b><p class="muted">${esc(this.error)}</p></div>`;
                return;
            }
            if (!this.filas.length) {
                cont.innerHTML = `<div class="card"><b>⏳ Nada en espera</b>
                    <p class="muted">Cuando una clienta decida esperar la reposición de una pieza, aparece acá con su pedido y los días que faltan.</p></div>`;
                return;
            }

            const cab = `<div class="kpis">
                <div class="kpi"><div class="kpi__label">Pedidos en espera</div><div class="kpi__value">${this.filas.length}</div></div>
                <div class="kpi kpi--amber"><div class="kpi__label">Días de reposición</div><div class="kpi__value">15 hábiles</div><div class="kpi__sub">se configura en General</div></div>
            </div>`;

            const filas = this.filas.map(f => {
                const p = f.pedido || {};
                const items = Array.isArray(p.items) ? p.items : [];
                const detalle = items.map(i => `${esc(i.name || 'Producto')}${i.size ? ' · ' + esc(i.size) : ''}${i.qty > 1 ? ' ×' + i.qty : ''}`).join(' · ');
                const tel = String(p.customer_phone || f.inc.customer_phone || '').replace(/\D/g, '');
                const wa = tel ? `<a class="btn btn--ghost btn--xs" href="https://wa.me/${tel}" target="_blank" rel="noopener">WhatsApp</a>` : '';
                const dias = Number(f.inc.reposicion_dias || 15);
                const desde = f.inc.creado_en ? new Date(f.inc.creado_en) : null;
                const vence = desde ? new Date(desde.getTime() + dias * 86400000) : null;
                return `<div class="card" style="margin-bottom:12px">
                    <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:flex-start">
                        <div>
                            <b>${esc(p.customer_name || f.inc.customer_name || 'Cliente')}</b>
                            <div class="muted" style="font-size:13px">${esc(f.inc.order_reference || '')} · ${detalle || 'sin detalle'}</div>
                            <div class="muted" style="font-size:13px">${money(p.total)} · ${esc(p.delivery_point || 'punto a coordinar')}</div>
                        </div>
                        <div style="text-align:right">
                            <span class="chip chip--warn">⏳ esperando ${dias} días hábiles</span>
                            <div class="muted" style="font-size:12px;margin-top:4px">desde ${fecha(f.inc.creado_en)}${vence ? ' · aprox. ' + fecha(vence.toISOString()) : ''}</div>
                        </div>
                    </div>
                    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
                        <button class="btn btn--primary btn--xs" data-repo-llego="${esc(f.inc.order_reference)}">📦 Llegó la pieza</button>
                        <button class="btn btn--ghost btn--xs" data-repo-cancelar="${esc(f.inc.order_reference)}">❌ Cancelar la espera</button>
                        ${wa}
                    </div>
                </div>`;
            }).join('');

            cont.innerHTML = cab + filas;
            cont.querySelectorAll('[data-repo-llego]').forEach(b => {
                b.addEventListener('click', () => this.llego(b.dataset.repoLlego, b));
            });
            cont.querySelectorAll('[data-repo-cancelar]').forEach(b => {
                b.addEventListener('click', () => this.cancelar(b.dataset.repoCancelar, b));
            });
        },

        async llego(ref, btn) {
            const texto = window.prompt('¿Qué día coordinás la entrega?\n(Ejemplo: miércoles 17 de diciembre, 19:30 · Casa Matriz)', '');
            if (texto === null) return;
            if (btn) { btn.disabled = true; btn.textContent = 'Avisando…'; }
            try {
                const r = await invocar('reposicion_llego', { reference: ref, fecha_texto: texto });
                window.alert(r.avisado_cliente
                    ? '✅ Pieza apartada y clienta avisada por WhatsApp.'
                    : '✅ Pieza apartada. ⚠️ No se pudo avisar por WhatsApp (ventana cerrada): avisale vos.');
                await this.cargar();
            } catch (e) {
                window.alert('No se pudo: ' + e.message);
                if (btn) { btn.disabled = false; btn.textContent = '📦 Llegó la pieza'; }
            }
        },

        async cancelar(ref, btn) {
            if (!window.confirm('Se cancela el pedido y se emite un cupón del 35% (tope $5). ¿Seguimos?')) return;
            if (btn) { btn.disabled = true; btn.textContent = 'Cancelando…'; }
            try {
                const r = await invocar('reposicion_cancelar', { reference: ref });
                window.alert('✅ Pedido cancelado.' + (r.cupon ? '\n🎁 Cupón: ' + r.cupon : ''));
                await this.cargar();
            } catch (e) {
                window.alert('No se pudo: ' + e.message);
                if (btn) { btn.disabled = false; btn.textContent = '❌ Cancelar la espera'; }
            }
        },
    };

    window.Reposicion = Reposicion;
})();
