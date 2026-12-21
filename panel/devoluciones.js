/* ============================================================
   DEVOLUCIONES DE PAQUETE — la clienta ya recibió y devuelve la pieza
   ------------------------------------------------------------
   · No toca el pedido original (sigue entregado).
   · Solo dentro de las 24 horas desde la ENTREGA.
   · Se deja en el punto de entrega cercano.
   · La resolución SIEMPRE lleva cupón y queda registrado cuál se mandó.
   · La pieza no vuelve al stock hasta que se recibe y se revisa.
   ============================================================ */

const Devoluciones = {
    tab: 'abiertas',
    filas: [],
    EDIT: null,          // fila abierta en el modal
    PEDIDO: null,        // pedido encontrado al buscar la referencia

    MOTIVOS: {
        roto: 'Llegó roto / quebrado',
        manchado: 'Manchado o con defecto',
        talla_color: 'No era la talla o el color',
        falto_pieza: 'Faltó una pieza',
        no_era: 'No era lo que pedí'
    },
    ESTADOS: {
        solicitada: { label: 'Solicitada', cls: 'can-pend' },
        aprobada: { label: 'Aprobada', cls: 'can-ok' },
        rechazada: { label: 'Rechazada', cls: 'can-nada' },
        en_camino: { label: 'En camino (la trae)', cls: 'can-pend' },
        recibida: { label: 'Recibida', cls: 'can-ok' },
        cerrada: { label: 'Cerrada', cls: 'can-ok' }
    },
    DESTINOS: { stock: 'Vuelve al stock', merma: 'Merma (no sirve)', proveedor: 'Devolver al proveedor' },

    _money(n) { return '$' + (Number(n) || 0).toFixed(2); },
    _esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
    _fecha(iso) {
        if (!iso) return '—';
        const d = new Date(iso);
        return d.getDate() + '/' + (d.getMonth() + 1) + '/' + String(d.getFullYear()).slice(2);
    },
    _sb() { return window.__sb || null; },

    /* ---------- datos ---------- */
    async cargar() {
        const sb = this._sb();
        if (!sb) return;
        try {
            const { data } = await sb.from('devoluciones_paquete').select('*').order('creado_en', { ascending: false });
            this.filas = data || [];
        } catch (e) { this.filas = []; }
        this.render();
    },

    lista() {
        const g = this.filas;
        if (this.tab === 'todas') return g;
        if (this.tab === 'abiertas') return g.filter(f => f.estado === 'solicitada' || f.estado === 'aprobada' || f.estado === 'en_camino');
        if (this.tab === 'recibidas') return g.filter(f => f.estado === 'recibida');
        if (this.tab === 'cerradas') return g.filter(f => f.estado === 'cerrada');
        if (this.tab === 'rechazadas') return g.filter(f => f.estado === 'rechazada');
        return g;
    },

    render() {
        const cont = document.getElementById('devRoot');
        if (!cont) return;
        const g = this.filas;
        const cuenta = e => g.filter(f => f.estado === e).length;
        const abiertas = g.filter(f => ['solicitada', 'aprobada', 'en_camino'].includes(f.estado)).length;
        const cupones = g.reduce((s, f) => s + (Number(f.cupon_valor) || 0), 0);
        const fuera = g.filter(f => f.dentro_plazo === false).length;
        const lista = this.lista();

        cont.innerHTML = `
        <div class="can-strip">
            <button class="can-num${this.tab === 'todas' ? ' can-num--on' : ''}" data-dev-tab="todas">
                <b>${g.length}</b><span>casos</span>
            </button>
            <button class="can-num can-num--alerta${this.tab === 'abiertas' ? ' can-num--on' : ''}" data-dev-tab="abiertas">
                <b>${abiertas}</b><span>abiertos</span>
                <em>${cuenta('solicitada')} sin revisar</em>
            </button>
            <button class="can-num${this.tab === 'recibidas' ? ' can-num--on' : ''}" data-dev-tab="recibidas">
                <b>${cuenta('recibida')}</b><span>pieza recibida</span>
                <em>falta cerrar y decidir destino</em>
            </button>
            <button class="can-num${this.tab === 'cerradas' ? ' can-num--on' : ''}" data-dev-tab="cerradas">
                <b>${cuenta('cerrada')}</b><span>cerradas</span>
                <em>${this._money(cupones)} en cupones</em>
            </button>
            <button class="can-num${this.tab === 'rechazadas' ? ' can-num--on' : ''}" data-dev-tab="rechazadas">
                <b>${cuenta('rechazada')}</b><span>rechazadas</span>
                <em>${fuera} fuera de las 24 h</em>
            </button>
        </div>

        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:12px 0;">
            <button class="btn btn--primary btn--sm" id="devNueva">＋ Registrar devolución</button>
            <button class="btn btn--ghost btn--sm" id="devRefrescar">↻ Actualizar</button>
            <span class="can-nota" style="margin:0;">Regla: <b>24 horas desde la entrega</b> · la pieza se deja en el <b>punto de entrega</b>.</span>
        </div>

        ${lista.length ? `
        <div class="can-table__scroll">
        <table class="can-table">
            <thead><tr>
                <th>Folio</th><th>Cliente</th><th>Producto</th><th>Motivo</th>
                <th>Plazo</th><th>Estado</th><th>Cupón</th><th></th>
            </tr></thead>
            <tbody>
            ${lista.map(f => {
                const est = this.ESTADOS[f.estado] || { label: f.estado, cls: '' };
                const plazo = f.dentro_plazo === false
                    ? '<span class="can-pend">⏰ fuera de plazo</span>'
                    : `<span class="can-ok">${f.horas_desde_entrega != null ? Number(f.horas_desde_entrega).toFixed(1) + ' h' : '—'}</span>`;
                const acciones = [];
                if (f.estado === 'solicitada') acciones.push(`<button class="btn btn--primary btn--sm" data-dev-estado="aprobada" data-dev-id="${f.id}">✅ Aprobar</button>`);
                if (f.estado === 'solicitada') acciones.push(`<button class="btn btn--ghost btn--sm" data-dev-estado="rechazada" data-dev-id="${f.id}">❌ Rechazar</button>`);
                if (f.estado === 'aprobada') acciones.push(`<button class="btn btn--primary btn--sm" data-dev-estado="en_camino" data-dev-id="${f.id}">📦 Va a dejarla</button>`);
                if (f.estado === 'en_camino') acciones.push(`<button class="btn btn--primary btn--sm" data-dev-estado="recibida" data-dev-id="${f.id}">📥 Recibida</button>`);
                if (f.estado === 'recibida') acciones.push(`<button class="btn btn--primary btn--sm" data-dev-estado="cerrada" data-dev-id="${f.id}">🔒 Cerrar</button>`);
                acciones.push(`<button class="btn btn--ghost btn--sm" data-dev-ver="${f.id}">Ver</button>`);
                return `<tr>
                    <td><b>${this._esc(f.folio || '—')}</b><div class="can-sub">${this._fecha(f.creado_en)} · ${this._esc(f.origen || '')}</div></td>
                    <td>${this._esc(f.cliente_nombre || '—')}<div class="can-sub">${this._esc(f.cliente_telefono || '')}</div></td>
                    <td>${this._esc(f.producto || '—')}<div class="can-sub">${this._esc(f.talla || '')} ${f.precio ? '· ' + this._money(f.precio) : ''}</div></td>
                    <td>${this._esc(this.MOTIVOS[f.motivo] || f.motivo || '—')}<div class="can-sub">${this._esc((f.razon || '').slice(0, 42))}</div></td>
                    <td>${plazo}</td>
                    <td><span class="${est.cls}">${est.label}</span>
                        ${f.destino ? `<div class="can-sub">${this._esc(this.DESTINOS[f.destino] || f.destino)}</div>` : ''}</td>
                    <td>${f.cupon_codigo
                        ? `<b>${this._esc(f.cupon_codigo)}</b><div class="can-sub">${f.cupon_valor ? Number(f.cupon_valor) + '%' : ''} ${f.cupon_enviado_en ? '· enviado' : '· sin enviar'}</div>`
                        : '<span class="can-nada">—</span>'}</td>
                    <td style="text-align:right;white-space:nowrap;">${acciones.join(' ')}</td>
                </tr>`;
            }).join('')}
            </tbody>
        </table>
        </div>` : `<p class="can-vacio">No hay devoluciones de paquete en esta lista.</p>`}
        `;
    },

    /* ---------- modal ---------- */
    _modal() {
        let m = document.getElementById('devModal');
        /* Si quedó un modal viejo (sin el pie de guardar), se rehace: si no,
           los botones no existen y la pestaña se rompe. */
        if (m && !m.querySelector('#devGuardar')) { m.remove(); m = null; }
        if (m) return m;
        m = document.createElement('div');
        m.className = 'overlay';
        m.id = 'devModal';
        m.innerHTML = `
        <div class="modal">
            <div class="modal__head">
                <div class="modal__title" id="devTitle">📦 Registrar devolución de paquete</div>
                <button class="iconbtn" id="devClose" style="border:none;background:transparent;">×</button>
            </div>
            <div class="modal__body">
                <div class="field">
                    <label>Pedido (referencia)</label>
                    <div style="display:flex;gap:6px;">
                        <input type="text" id="devRef" placeholder="BAR-… (dejalo vacío si no hay pedido)">
                        <button class="btn btn--ghost btn--sm" id="devBuscar">Buscar</button>
                    </div>
                    <small id="devRefInfo" style="opacity:.75;"></small>
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                    <div class="field"><label>Cliente</label><input type="text" id="devCliente"></div>
                    <div class="field"><label>Teléfono</label><input type="text" id="devTel"></div>
                </div>
                <div style="display:grid;grid-template-columns:2fr 1fr 1fr;gap:10px;">
                    <div class="field"><label>Producto</label><input type="text" id="devProducto"></div>
                    <div class="field"><label>Talla</label><input type="text" id="devTalla"></div>
                    <div class="field"><label>Precio</label><input type="number" step="0.01" id="devPrecio"></div>
                </div>
                <div class="field">
                    <label>Motivo</label>
                    <select id="devMotivo">
                        ${Object.keys(this.MOTIVOS).map(k => `<option value="${k}">${this.MOTIVOS[k]}</option>`).join('')}
                    </select>
                </div>
                <div class="field">
                    <label>Qué pasó (palabras de la clienta)</label>
                    <textarea id="devRazon" rows="3" placeholder="Ej: el cierre venía descosido"></textarea>
                </div>
                <div class="field">
                    <label>Foto o comprobante</label>
                    <input type="file" id="devFoto" accept="image/*">
                    <div id="devFotos" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;"></div>
                    <small id="devFotoInfo" style="opacity:.75;"></small>
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                    <div class="field">
                        <label>Destino de la pieza</label>
                        <select id="devDestino">
                            <option value="">— se decide al recibir —</option>
                            ${Object.keys(this.DESTINOS).map(k => `<option value="${k}">${this.DESTINOS[k]}</option>`).join('')}
                        </select>
                    </div>
                    <div class="field">
                        <label>Cupón a enviar</label>
                        <select id="devCupon">
                            <option value="">— sin cupón todavía —</option>
                            <option value="10">10% (tope $5)</option>
                            <option value="15">15% (tope $5)</option>
                            <option value="20">20% (tope $5)</option>
                            <option value="35">35% (tope $5)</option>
                        </select>
                    </div>
                </div>
                <div class="field" style="margin-bottom:0;">
                    <label>Nota interna</label>
                    <input type="text" id="devNotas" placeholder="Ej: se le dijo que lo deje en Metrocentro">
                </div>
            </div>
            <div class="modal__foot">
                <button class="btn btn--ghost" id="devCancel">Cancelar</button>
                <button class="btn btn--primary" id="devGuardar">Guardar devolución</button>
            </div>
        </div>`;
        document.body.appendChild(m);
        return m;
    },

    abrirNueva() {
        const m = this._modal();
        this.EDIT = null; this.PEDIDO = null;
        const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v == null ? '' : v; };
        set('devRef', ''); set('devCliente', ''); set('devTel', ''); set('devProducto', '');
        set('devTalla', ''); set('devPrecio', ''); set('devRazon', ''); set('devNotas', '');
        set('devMotivo', 'roto'); set('devDestino', ''); set('devCupon', '');
        document.getElementById('devRefInfo').textContent = '';
        document.getElementById('devFotoInfo').textContent = '';
        const fts = document.getElementById('devFotos'); if (fts) fts.innerHTML = '';
        document.getElementById('devTitle').textContent = '📦 Registrar devolución de paquete';
        m.classList.add('overlay--on');
    },

    abrirVer(id) {
        const f = this.filas.find(x => String(x.id) === String(id));
        if (!f) return;
        this.abrirNueva();
        this.EDIT = f;
        const set = (k, v) => { const el = document.getElementById(k); if (el) el.value = v == null ? '' : v; };
        set('devRef', f.order_reference || ''); set('devCliente', f.cliente_nombre || '');
        set('devTel', f.cliente_telefono || ''); set('devProducto', f.producto || '');
        set('devTalla', f.talla || ''); set('devPrecio', f.precio || '');
        set('devMotivo', f.motivo || 'roto'); set('devRazon', f.razon || '');
        set('devDestino', f.destino || ''); set('devNotas', f.notas || '');
        set('devCupon', f.cupon_valor || '');
        document.getElementById('devTitle').textContent = '📦 ' + (f.folio || 'Devolución') + ' · ' + (this.ESTADOS[f.estado] || {}).label;
        const fotos = document.getElementById('devFotos');
        if (fotos) {
            const lista = Array.isArray(f.fotos) ? f.fotos : [];
            fotos.innerHTML = lista.map((x, i) => {
                const u = (x && (x.url || x.path)) || '';
                return u ? `<a href="${this._esc(u)}" target="_blank" rel="noopener" class="btn btn--ghost btn--sm">📷 Foto ${i + 1}</a>` : '';
            }).join('') || '<small style="opacity:.7;">Sin fotos todavía.</small>';
        }
        document.getElementById('devRefInfo').textContent = f.entregado_en
            ? 'Entregado el ' + this._fecha(f.entregado_en) + ' · ' + (f.horas_desde_entrega != null ? Number(f.horas_desde_entrega).toFixed(1) + ' h' : '') + (f.dentro_plazo === false ? ' · FUERA DE PLAZO' : '')
            : '';
    },

    abrirDesdePedido(reference) {
        /* Entrada desde la ficha del pedido: abre el alta con la referencia ya puesta
           y busca el pedido para precargar cliente/producto/plazo. */
        if (typeof reference !== 'string' || !reference) return;
        this.abrirNueva();
        const el = document.getElementById('devRef');
        if (el) el.value = reference;
        this.buscarPedido();
    },

    async buscarPedido() {
        const sb = this._sb(); if (!sb) return;
        const ref = document.getElementById('devRef').value.trim();
        const info = document.getElementById('devRefInfo');
        if (!ref) { info.textContent = 'Escribí la referencia del pedido.'; return; }
        info.textContent = 'Buscando…';
        const { data: ord } = await sb.from('orders').select('*').eq('reference', ref).maybeSingle();
        if (!ord) { info.textContent = 'No encontré ese pedido.'; return; }
        const { data: dsp } = await sb.from('despachos').select('*').eq('order_reference', ref).limit(1);
        const d = (dsp || [])[0] || null;
        const entregado = d && d.estado_logistico === 'entregado' ? d.updated_at : null;
        const horas = entregado ? (Date.now() - new Date(entregado).getTime()) / 3600000 : null;
        this.PEDIDO = { ord, d, entregado, horas };
        const item = (ord.items && ord.items[0]) || {};
        document.getElementById('devCliente').value = ord.customer_name || '';
        document.getElementById('devTel').value = ord.customer_phone || '';
        document.getElementById('devProducto').value = item.name || '';
        document.getElementById('devTalla').value = item.talla || item.size || '';
        document.getElementById('devPrecio').value = Number(ord.total || 0).toFixed(2);
        info.textContent = (entregado ? 'Entregado el ' + this._fecha(entregado) + ' · ' + Number(horas).toFixed(1) + ' h'
            : '⚠️ Todavía no figura como entregado') + (horas != null && horas > 24 ? ' · FUERA DE LAS 24 H' : '');
    },

    async guardar() {
        const sb = this._sb(); if (!sb) return;
        const v = id => { const el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; };
        const pct = Number(document.getElementById('devCupon').value) || 0;
        const pedido = this.PEDIDO;
        const horas = pedido && pedido.horas != null ? Number(pedido.horas) : null;
        const dentro = horas == null ? null : horas <= 24;

        const fila = {
            order_reference: v('devRef') || null,
            cliente_nombre: v('devCliente') || null,
            cliente_telefono: v('devTel') || null,
            producto: v('devProducto') || null,
            talla: v('devTalla') || null,
            precio: Number(v('devPrecio')) || null,
            motivo: v('devMotivo') || null,
            razon: v('devRazon') || null,
            destino: v('devDestino') || null,
            notas: v('devNotas') || null,
            origen: 'panel',
            actualizado_en: new Date().toISOString()
        };

        /* La entrega y el plazo SOLO se reescriben si se buscó el pedido en esta pantalla;
           al editar un caso ya guardado se respetan los valores que tenía. */
        if (pedido) {
            fila.entregado_en = pedido.entregado || null;
            fila.horas_desde_entrega = horas;
            fila.dentro_plazo = dentro;
        } else if (!this.EDIT) {
            fila.entregado_en = null;
            fila.horas_desde_entrega = null;
            fila.dentro_plazo = null;
        }

        /* foto (si subió una) */
        const file = document.getElementById('devFoto').files[0];
        let fotos = (this.EDIT && this.EDIT.fotos) ? this.EDIT.fotos.slice() : [];
        if (file) {
            try {
                const path = (fila.order_reference || 'sin-pedido') + '/' + Date.now() + '-' + file.name.replace(/[^\w.\-]/g, '_');
                const up = await sb.storage.from('devoluciones').upload(path, file, { upsert: true });
                if (!up.error) {
                    const { data: signed } = await sb.storage.from('devoluciones').createSignedUrl(path, 60 * 60 * 24 * 365);
                    fotos.push({ path, url: signed ? signed.signedUrl : path });
                } else {
                    toast('No se pudo subir la foto: ' + up.error.message, true);
                }
            } catch (e) { /* la devolución se guarda igual */ }
        }
        fila.fotos = fotos;

        let guardada = null;
        if (this.EDIT) {
            const { data, error } = await sb.from('devoluciones_paquete').update(fila).eq('id', this.EDIT.id).select().maybeSingle();
            if (error) { toast(error.message, true); return; }
            guardada = data;
        } else {
            const { data, error } = await sb.from('devoluciones_paquete').insert(fila).select().maybeSingle();
            if (error) { toast(error.message, true); return; }
            guardada = data;
        }

        const yaTieneCupon = (this.EDIT && this.EDIT.cupon_codigo) || (guardada && guardada.cupon_codigo);
        if (pct && guardada && !yaTieneCupon) await this.crearCupon(guardada, pct);
        this.cerrar();
        toast('Devolución guardada');
        await this.cargar();
    },

    /* Cupón de compensación: tope $5.00, 30 días, un solo uso. */
    async crearCupon(fila, pct) {
        const sb = this._sb();
        const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        let codigo = '';
        for (let i = 0; i < 8; i++) codigo += alfabeto[Math.floor(Math.random() * alfabeto.length)];
        const expira = new Date(Date.now() + 30 * 86400000).toISOString();
        try {
            const { error } = await sb.from('cupones').insert({
                codigo, tipo: 'porcentaje_producto', valor: pct, tope: 5,
                cliente_telefono: fila.cliente_telefono || null,
                origen: 'devolucion', un_solo_uso: true, activo: true, expira_en: expira
            });
            if (error) { toast('Cupón no creado: ' + error.message, true); return; }
            await sb.from('devoluciones_paquete').update({
                cupon_codigo: codigo, cupon_tipo: 'porcentaje_producto', cupon_valor: pct,
                actualizado_en: new Date().toISOString()
            }).eq('id', fila.id);
            toast('Cupón ' + codigo + ' (' + pct + '%, tope $5)');
        } catch (e) { /* queda registrado en notas */ }
    },

    async cambiarEstado(id, estado) {
        const sb = this._sb(); if (!sb) return;
        const f = this.filas.find(x => String(x.id) === String(id));
        if (!f) return;
        if (estado === 'cerrada' && !f.destino) {
            toast('Antes de cerrar, decí qué pasa con la pieza (stock, merma o proveedor).', true);
            this.abrirVer(id);
            return;
        }
        if (estado === 'aprobada' && f.dentro_plazo === false) {
            if (!confirm('Esta devolución está FUERA de las 24 horas. ¿Aprobarla igual?')) return;
        }
        const { error } = await sb.from('devoluciones_paquete')
            .update({ estado, actualizado_en: new Date().toISOString() }).eq('id', id);
        if (error) { toast(error.message, true); return; }
        toast('Quedó en «' + (this.ESTADOS[estado] || {}).label + '»');
        await this.cargar();
    },

    cerrar() {
        const m = document.getElementById('devModal');
        if (m) m.classList.remove('overlay--on');
        this.EDIT = null; this.PEDIDO = null;
    },

    init() {
        const cont = document.getElementById('view-devoluciones');
        if (!cont) return;
        cont.addEventListener('click', e => {
            const tab = e.target.closest('[data-dev-tab]');
            if (tab) { this.tab = tab.dataset.devTab; this.render(); return; }
            const est = e.target.closest('[data-dev-estado]');
            if (est) { this.cambiarEstado(est.dataset.devId, est.dataset.devEstado); return; }
            const ver = e.target.closest('[data-dev-ver]');
            if (ver) { this.abrirVer(ver.dataset.devVer); return; }
            if (e.target.closest('#devNueva')) { this.abrirNueva(); return; }
            if (e.target.closest('#devRefrescar')) { this.cargar(); return; }
        });

        const m = this._modal();
        const on = (sel, fn) => { const el = m.querySelector(sel); if (el) el.addEventListener('click', fn); };
        m.addEventListener('click', e => { if (e.target === m) this.cerrar(); });
        on('#devClose', () => this.cerrar());
        on('#devCancel', () => this.cerrar());
        on('#devGuardar', () => this.guardar());
        on('#devBuscar', () => this.buscarPedido());
    }
};

window.Devoluciones = Devoluciones;
