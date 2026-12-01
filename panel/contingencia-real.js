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
                    <label>Foto del detalle<br>
                        <input type="file" id="ctgFotoFile" accept="image/*" style="display:block;margin-top:4px;width:100%">
                        <span class="muted" style="font-size:12px">Sacala con la cámara del teléfono o subí una del equipo.</span>
                        <img id="ctgFotoPrev" alt="" style="display:none;max-width:180px;border-radius:10px;margin-top:8px">
                    </label>
                    <label>…o pegá un link (opcional)<br><input id="ctgFoto" placeholder="https://…" style="width:100%"></label>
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

            const fin = $('ctgFotoFile');
            if (fin) fin.addEventListener('change', () => {
                const f = fin.files && fin.files[0];
                const prev = $('ctgFotoPrev');
                if (!f || !prev) return;
                prev.src = URL.createObjectURL(f);
                prev.style.display = 'block';
            });

            const btn = $('ctgEnviar');
            if (btn) btn.addEventListener('click', () => this.declarar());
        },

        /* Achica la foto en el equipo (máx. 1280 px) antes de subirla. */
        comprimir(file) {
            return new Promise((resolve, reject) => {
                const img = new Image();
                const url = URL.createObjectURL(file);
                img.onload = () => {
                    const max = 1280;
                    let w = img.width, h = img.height;
                    if (w > max || h > max) {
                        const k = Math.min(max / w, max / h);
                        w = Math.round(w * k); h = Math.round(h * k);
                    }
                    const c = document.createElement('canvas');
                    c.width = w; c.height = h;
                    c.getContext('2d').drawImage(img, 0, 0, w, h);
                    URL.revokeObjectURL(url);
                    c.toBlob(b => b ? resolve(b) : reject(new Error('no se pudo procesar la foto')), 'image/jpeg', 0.85);
                };
                img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('el archivo no es una imagen')); };
                img.src = url;
            });
        },

        /* Para que la ficha original del panel use el mismo camino */
        async subirBlob(blob) {
            const token = await REAL.token();
            if (!token) throw new Error('sin sesión');
            const nombre = 'ctg-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7) + '.jpg';
            const r = await fetch(SB + '/storage/v1/object/contingencias/' + nombre, {
                method: 'POST',
                headers: { apikey: ANON, Authorization: 'Bearer ' + token, 'Content-Type': 'image/jpeg', 'x-upsert': 'true' },
                body: blob,
            });
            if (!r.ok) throw new Error('no se pudo subir la foto (' + r.status + ')');
            return SB + '/storage/v1/object/public/contingencias/' + nombre;
        },

        reportar(body) { return invocar('reportar', body); },

        async subirFoto(file) {
            const token = await REAL.token();
            if (!token) throw new Error('sin sesión');
            const blob = await this.comprimir(file);
            const nombre = 'ctg-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7) + '.jpg';
            const r = await fetch(SB + '/storage/v1/object/contingencias/' + nombre, {
                method: 'POST',
                headers: { apikey: ANON, Authorization: 'Bearer ' + token, 'Content-Type': 'image/jpeg', 'x-upsert': 'true' },
                body: blob,
            });
            if (!r.ok) {
                const d = await r.text().catch(() => '');
                throw new Error('no se pudo subir la foto (' + r.status + ') ' + d.slice(0, 80));
            }
            return SB + '/storage/v1/object/public/contingencias/' + nombre;
        },


        /* ---------- Ficha rápida desde el pedido (modal) ---------- */
        abrir(reference) {
            if (!reference) { alert('No encontré el pedido.'); return; }
            const prev = document.getElementById('ctgModal');
            if (prev) prev.remove();

            const caja = document.createElement('div');
            caja.id = 'ctgModal';
            caja.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center;padding:0';
            caja.innerHTML = `
            <div style="background:var(--card,#fff);width:100%;max-width:560px;max-height:92vh;overflow:auto;border-radius:18px 18px 0 0;padding:18px 16px 22px">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                    <h3 style="margin:0;font-size:17px">⚠️ Contingencia · ${esc(reference)}</h3>
                    <button type="button" id="ctgX" style="border:0;background:none;font-size:22px;cursor:pointer">✕</button>
                </div>
                <p class="muted" style="margin:0 0 12px;font-size:13px">Al guardar sale el mensaje a la clienta y queda el registro.</p>

                <label style="display:block;font-size:13px;margin-bottom:8px">Causa
                    <select id="mCausa" style="width:100%;padding:9px;border-radius:10px;border:1px solid var(--border,#ddd)">
                        ${CAUSAS.map(c => `<option value="${c[0]}">${c[1]}</option>`).join('')}
                    </select>
                </label>

                <label style="display:block;font-size:13px;margin-bottom:8px">Nivel
                    <select id="mNivel" style="width:100%;padding:9px;border-radius:10px;border:1px solid var(--border,#ddd)">
                        <option value="leve">Leve · 10% de descuento</option>
                        <option value="moderado">Moderado · 15%</option>
                        <option value="grave">Grave · sin stock (devolución o cupón)</option>
                    </select>
                </label>

                <label style="display:block;font-size:13px;margin-bottom:8px">¿Se repone?
                    <select id="mRepo" style="width:100%;padding:9px;border-radius:10px;border:1px solid var(--border,#ddd)">
                        <option value="0">No se repone</option>
                        <option value="15">Sí · 15 días hábiles</option>
                        <option value="10">Sí · 10 días hábiles</option>
                        <option value="7">Sí · 7 días</option>
                    </select>
                </label>

                <label style="display:block;font-size:13px;margin-bottom:8px">Detalle (opcional)
                    <input id="mDetalle" placeholder="Ej: hilo suelto en el ruedo" style="width:100%;padding:9px;border-radius:10px;border:1px solid var(--border,#ddd)">
                </label>

                <label style="display:block;font-size:13px;margin-bottom:8px">Foto
                    <input type="file" id="mFoto" accept="image/*" style="width:100%;margin-top:4px">
                    <img id="mFotoPrev" alt="" style="display:none;max-width:150px;border-radius:10px;margin-top:8px">
                </label>

                <div id="mEstado" style="font-size:13px;min-height:18px;margin:6px 0 10px"></div>
                <button type="button" id="mGuardar" class="btn btn--primary" style="width:100%;padding:13px">⚠️ Guardar y avisar a la clienta</button>
            </div>`;
            document.body.appendChild(caja);

            const cerrar = () => caja.remove();
            caja.querySelector('#ctgX').onclick = cerrar;
            caja.addEventListener('click', ev => { if (ev.target === caja) cerrar(); });

            const fin = caja.querySelector('#mFoto');
            fin.addEventListener('change', () => {
                const f = fin.files && fin.files[0];
                const pv = caja.querySelector('#mFotoPrev');
                if (!f || !pv) return;
                pv.src = URL.createObjectURL(f); pv.style.display = 'block';
            });

            const btn = caja.querySelector('#mGuardar');
            const est = caja.querySelector('#mEstado');
            btn.onclick = async () => {
                btn.disabled = true; btn.textContent = 'Guardando…';
                try {
                    let foto = '';
                    if (fin.files && fin.files[0]) { est.textContent = 'Subiendo la foto…'; foto = await this.subirFoto(fin.files[0]); }
                    est.textContent = 'Mandando el aviso…';
                    const r = await invocar('reportar', {
                        reference: reference,
                        motivo: caja.querySelector('#mCausa').value,
                        nivel: caja.querySelector('#mNivel').value,
                        detalle: caja.querySelector('#mDetalle').value.trim(),
                        foto_url: foto,
                        reposicion_dias: Number(caja.querySelector('#mRepo').value) || 0,
                    });
                    est.innerHTML = r.avisado_cliente
                        ? '✅ Mensaje enviado a la clienta.'
                        : '✅ Registrado. ⚠️ WhatsApp cerrado: avisale vos.';
                    if (typeof toast === 'function') toast(r.avisado_cliente ? '⚠️ Contingencia avisada' : '⚠️ Contingencia registrada');
                    setTimeout(async () => {
                        cerrar();
                        try { if (typeof REAL !== 'undefined' && REAL.cargar) await REAL.cargar(); } catch (e) { }
                        if (typeof renderPedidos === 'function') renderPedidos();
                        try { renderGroupBadge(); } catch (e) { }
                        if (window.CtgReal) CtgReal.cargar();
                    }, 1200);
                } catch (e) {
                    est.textContent = '❌ ' + e.message;
                    btn.disabled = false; btn.textContent = '⚠️ Guardar y avisar a la clienta';
                }
            };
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
                foto_url: '',
                reposicion_dias: Number($('ctgRepo').value) || 0,
            };
            const btn = $('ctgEnviar');
            if (btn) { btn.disabled = true; btn.textContent = 'Enviando…'; }
            if (estado) estado.textContent = '';
            try {
                const fi = $('ctgFotoFile');
                const file = fi && fi.files ? fi.files[0] : null;
                if (file) {
                    if (estado) estado.textContent = 'Subiendo la foto…';
                    body.foto_url = await this.subirFoto(file);
                }
                if (!body.foto_url) { const lu = $('ctgFoto'); body.foto_url = lu ? lu.value.trim() : ''; }
                if (estado) estado.textContent = 'Mandando el aviso…';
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
