/* ============================================================
   CONTINGENCIA REAL — declararla desde el panel
   ------------------------------------------------------------
   Reemplaza la maqueta para lo que importa: elegir un pedido
   REAL, llenar la ficha (causa, nivel, detalle, reposición, foto)
   y que el sistema mande el PRIMER mensaje a la clienta.

   Después de eso todo sigue atado al estado:
     · paquete → 'contingencia'  (recordatorio y confirmación pausados)
     · la clienta responde por WhatsApp (SÍ / NO / esperar / cancelar)
   ============================================================ */
(function () {
    'use strict';

    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const SB = 'https://lizybztwnlrlvsrmgnug.supabase.co';
    const ANON = 'sb_publishable_m85uJKNu8Izi5ujT8ukWWQ_XvEMOToA';

    const CAUSAS = [
        ['danado', '🧵 Prenda dañada / con detalle'],
        ['fabrica', '🏭 Defecto de fábrica'],
        ['perdido', '📦 Paquete perdido'],
        ['extraviado', '🔍 Extraviado en ruta'],
        ['robado', '🚨 Robado'],
        ['caducado', '⏰ No llegó a tiempo'],
        ['otros', '✏️ Otro motivo'],
    ];

    async function invocar(accion, body) {
        const t = (typeof REAL !== 'undefined' && REAL.token) ? await REAL.token() : null;
        const r = await fetch(SB + '/functions/v1/contingencia', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: 'Bearer ' + (t || ANON) },
            body: JSON.stringify(Object.assign({ accion: accion }, body || {})),
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + r.status));
        return d;
    }

    const CtgReal = {
        pedidos: [],
        abiertas: [],
        error: '',

        async cargar() {
            const cont = $('ctgRealRoot');
            if (!cont) return;
            cont.innerHTML = `<p class="muted">Cargando pedidos…</p>`;
            try {
                if (typeof REAL === 'undefined' || typeof REAL.tabla !== 'function') throw new Error('sin datos reales');
                const token = REAL.token ? await REAL.token() : null;
                if (!token) {
                    cont.innerHTML = `<div class="card" style="border:1px solid #f0c36d;background:#fff8e6">
                        <h3 style="margin-top:0">🔒 Iniciá sesión para declarar contingencias</h3>
                        <p class="muted">La base no muestra pedidos sin sesión. Entrá con tu cuenta de administradora y volvé a esta pantalla.</p>
                        <button class="btn btn--primary" id="ctgLogin">Entrar</button>
                    </div>`;
                    const b = $('ctgLogin');
                    if (b) b.onclick = () => { if (REAL.abrirLogin) REAL.abrirLogin(); };
                    return;
                }
                const ord = await REAL.tabla('orders?select=reference,customer_name,customer_phone,total,status,payment_method,items,delivery_point&status=not.in.(cancelado,entregado,reembolsado)&order=created_at.desc&limit=40') || [];
                const inc = await REAL.tabla('incidencias_entrega?select=id,order_reference,customer_name,estado,motivo,nivel_propuesto,reposicion_dias,creado_en&estado=not.in.(resuelto,resuelta,anulada,cancelado_cliente,reembolso_pendiente)&order=id.desc&limit=30') || [];
                this.pedidos = ord;
                this.abiertas = inc;
                this.error = '';
            } catch (e) {
                this.error = String(e.message || e);
                this.pedidos = []; this.abiertas = [];
            }
            this.pintar();
        },

        pintar() {
            const cont = $('ctgRealRoot');
            if (!cont) return;
            if (this.error) {
                cont.innerHTML = `<div class="card"><b>No se pudo leer</b><p class="muted">${esc(this.error)}</p></div>`;
                return;
            }

            const opciones = this.pedidos.map(o => {
                const its = Array.isArray(o.items) ? o.items : [];
                const det = its.map(i => (i.name || '') + (i.size ? ' ' + i.size : '')).join(', ');
                return `<option value="${esc(o.reference)}">${esc(o.customer_name || 'Cliente')} · ${esc(o.reference)} · ${esc(det)} · $${Number(o.total || 0).toFixed(2)}</option>`;
            }).join('');

            const abiertas = this.abiertas.length ? this.abiertas.map(i => `
                <tr>
                    <td><b>${esc(i.order_reference || '')}</b><div class="muted" style="font-size:12px">${esc(i.customer_name || '')}</div></td>
                    <td>${esc(i.motivo || '')}</td>
                    <td><span class="chip chip--warn">${esc(i.estado || '')}</span></td>
                    <td>${esc(i.nivel_propuesto || '')}${i.reposicion_dias ? ' · ' + i.reposicion_dias + ' días' : ''}</td>
                    <td><a class="btn btn--ghost btn--xs" href="https://wa.me/${String(i.customer_phone || '').replace(/\D/g, '')}" target="_blank" rel="noopener">WhatsApp</a></td>
                </tr>`).join('') : `<tr><td colspan="5" class="muted">No hay contingencias abiertas.</td></tr>`;

            cont.innerHTML = `
            <div class="card" style="margin-bottom:16px">
                <h3 style="margin-top:0">⚠️ Declarar contingencia (real)</h3>
                <p class="muted" style="margin-top:0">Al guardar, el sistema pausa recordatorio y confirmación y <b>le manda el primer mensaje a la clienta</b> por WhatsApp.</p>
                <div style="display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))">
                    <label>Pedido<br><select id="ctgPedido" style="width:100%">${opciones || '<option value="">— no hay pedidos activos —</option>'}</select></label>
                    <label>Causa<br><select id="ctgCausa" style="width:100%">${CAUSAS.map(c => `<option value="${c[0]}">${c[1]}</option>`).join('')}</select></label>
                    <label>Nivel<br><select id="ctgNivel" style="width:100%">
                        <option value="leve">Leve · 10% de descuento</option>
                        <option value="moderado">Moderado · 15%</option>
                        <option value="grave">Grave · sin stock (cupón 35% o devolución)</option>
                    </select></label>
                    <label>¿Se repone?<br><select id="ctgRepo" style="width:100%">
                        <option value="0">No se repone</option>
                        <option value="15">Sí · 15 días hábiles</option>
                        <option value="10">Sí · 10 días hábiles</option>
                        <option value="7">Sí · 7 días</option>
                    </select></label>
                </div>
                <div style="display:grid;gap:10px;margin-top:10px;grid-template-columns:1fr">
                    <label>Detalle (opcional)<br><input id="ctgDetalle" placeholder="Ej: hilo suelto en el ruedo" style="width:100%"></label>
                    <label>Foto del detalle (link, opcional)<br><input id="ctgFoto" placeholder="https://…" style="width:100%"></label>
                </div>
                <div style="margin-top:12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">
                    <button class="btn btn--primary" id="ctgEnviar">⚠️ Declarar y avisar a la clienta</button>
                    <span id="ctgEstado" class="muted"></span>
                </div>
            </div>

            <div class="card">
                <h3 style="margin-top:0">Contingencias abiertas</h3>
                <table class="table" style="width:100%">
                    <thead><tr><th>Pedido</th><th>Causa</th><th>Estado</th><th>Nivel / reposición</th><th></th></tr></thead>
                    <tbody>${abiertas}</tbody>
                </table>
            </div>`;

            const btn = $('ctgEnviar');
            if (btn) btn.addEventListener('click', () => this.declarar());
        },

        async declarar() {
            const ref = $('ctgPedido') ? $('ctgPedido').value : '';
            const estado = $('ctgEstado');
            if (!ref) { if (estado) estado.textContent = 'Elegí un pedido.'; return; }
            const body = {
                reference: ref,
                motivo: $('ctgCausa').value,
                nivel: $('ctgNivel').value,
                detalle: $('ctgDetalle').value.trim(),
                foto_url: $('ctgFoto').value.trim(),
                reposicion_dias: Number($('ctgRepo').value) || 0,
            };
            const btn = $('ctgEnviar');
            if (btn) { btn.disabled = true; btn.textContent = 'Enviando…'; }
            if (estado) estado.textContent = '';
            try {
                const r = await invocar('reportar', body);
                if (estado) {
                    estado.innerHTML = r.avisado_cliente
                        ? '✅ Listo: contingencia abierta y <b>mensaje enviado</b> a la clienta.'
                        : '✅ Contingencia abierta. ⚠️ No se pudo avisar por WhatsApp (fuera de la ventana de 24 h): avisale vos.';
                }
                await this.cargar();
            } catch (e) {
                if (String(e.message).indexOf('no_autorizado') >= 0) {
                    if (estado) estado.innerHTML = '🔒 Necesitás iniciar sesión como administradora.';
                    if (typeof REAL !== 'undefined' && REAL.abrirLogin) REAL.abrirLogin();
                } else if (estado) estado.textContent = '❌ ' + e.message;
                if (btn) { btn.disabled = false; btn.textContent = '⚠️ Declarar y avisar a la clienta'; }
            }
        },
    };

    window.CtgReal = CtgReal;
})();
