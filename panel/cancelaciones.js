/* ============================================================
   CANCELACIONES — el pedido no se entregó y hay plata que devolver
   ------------------------------------------------------------
   No todo cancelado debe plata: en envíos solo se cobra con tarjeta.
   Si el cliente eligió efectivo y nunca recibió, no pagó nada.
   El reembolso se REGISTRA (método, monto, fecha, quién), no se marca.
   ============================================================ */

const Cancelaciones = {
    tab: 'pendientes',
    REF_ID: null,

    _money(n) {
        return '$' + (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    },
    _esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },
    _fecha(iso) {
        if (!iso) return '—';
        const d = new Date(iso);
        return d.getDate() + '/' + (d.getMonth() + 1) + '/' + String(d.getFullYear()).slice(2);
    },

    render() {
        const cont = document.getElementById('canRoot');
        if (!cont || typeof Store === 'undefined') return;

        const c = Store.cancelaciones();
        const lista = this.tab === 'pendientes' ? c.pendientes
            : this.tab === 'resueltos' ? c.resueltos
            : this.tab === 'sinDeuda' ? c.sinDeuda
            : c.todos;

        const ETAPAS = { nuevo: 'antes de preparar', preparacion: 'en preparación', listo: 'listo sin salir', salio: 'ya había salido' };
        const PAGOS = { efectivo: 'Efectivo', transferencia: 'Transferencia', wompi: 'Tarjeta (Wompi)' };

        cont.innerHTML = `
        <div class="can-strip">
            <button class="can-num${this.tab === 'todos' ? ' can-num--on' : ''}" data-can-tab="todos">
                <b>${c.todos.length}</b><span>cancelados</span>
            </button>
            <button class="can-num can-num--alerta${this.tab === 'pendientes' ? ' can-num--on' : ''}" data-can-tab="pendientes">
                <b>${c.pendientes.length}</b><span>con dinero pendiente</span>
                <em>${this._money(c.montoPendiente)} por restituir</em>
            </button>
            <button class="can-num${this.tab === 'resueltos' ? ' can-num--on' : ''}" data-can-tab="resueltos">
                <b>${this._money(c.montoDevuelto)}</b><span>ya devuelto</span>
                <em>${c.resueltos.length} caso${c.resueltos.length === 1 ? '' : 's'}</em>
            </button>
            <button class="can-num${this.tab === 'sinDeuda' ? ' can-num--on' : ''}" data-can-tab="sinDeuda">
                <b>${c.sinDeuda.length}</b><span>no deben nada</span>
                <em>efectivo nunca cobrado</em>
            </button>
        </div>

        <p class="can-nota">Tocá un cuadro para ver esos casos · <b>${c.pendientes.length}</b> tienen plata por restituir.</p>

        ${lista.length ? `
        <div class="can-table__scroll">
        <table class="can-table">
            <thead><tr>
                <th>Pedido</th><th>Cliente</th><th class="r">Monto</th><th>Motivo</th>
                <th>Canceló</th><th>Cuándo</th><th>Pago</th><th>Reembolso</th><th></th>
            </tr></thead>
            <tbody>
            ${lista.map(o => {
                const pend = Store.debeReembolso(o);
                const motivo = (Store.CANCEL_MOTIVOS[o.cancel_motivo] || {}).label || '—';
                const estado = o.refund_date
                    ? `<span class="can-ok">✔ ${this._fecha(o.refund_date)} · ${this._money(o.refund_amount)}</span>`
                    : pend ? '<span class="can-pend">Pendiente</span>' : '<span class="can-nada">No debe</span>';
                return `<tr>
                    <td><b>${this._esc(o.reference)}</b><div class="can-sub">${this._esc((o.items[0] || {}).name || '')}</div></td>
                    <td>${this._esc(o.customer_name)}<div class="can-sub">${this._esc(o.customer_phone || '')}</div></td>
                    <td class="r"><b>${this._money(o.total)}</b></td>
                    <td>${this._esc(motivo)}<div class="can-sub">${this._esc(ETAPAS[o.cancel_etapa] || o.cancel_etapa || '')}</div></td>
                    <td>${o.cancel_quien === 'cliente' ? '👤 Cliente' : '🏪 Negocio'}</td>
                    <td>${this._fecha(o.cancelled_at || o.updated_at)}</td>
                    <td>${PAGOS[o.payment_method] || o.payment_method}</td>
                    <td>${estado}</td>
                    <td style="text-align:right;white-space:nowrap;">
                        ${pend ? `<button class="btn btn--primary btn--sm" data-can-refund="${o.id}">💸 Devolver</button>` : ''}
                        <button class="btn btn--ghost btn--sm" data-can-ver="${o.id}">Ver</button>
                    </td>
                </tr>`;
            }).join('')}
            </tbody>
        </table>
        </div>` : `<p class="can-vacio">No hay cancelaciones en esta lista.</p>`}
        `;
    },

    /* ---------- modal de reembolso ---------- */
    _modal() {
        let m = document.getElementById('refundModal');
        if (m) return m;
        m = document.createElement('div');
        m.className = 'overlay';
        m.id = 'refundModal';
        m.innerHTML = `
        <div class="modal modal--confirm">
            <div class="modal__head">
                <div class="modal__title">💸 Devolver el dinero</div>
                <button class="iconbtn" id="refClose" style="border:none;background:transparent;">×</button>
            </div>
            <div class="modal__body">
                <div class="warn-box">
                    <div class="warn-box__title">Queda registrado quién y cuándo</div>
                    <div class="warn-box__list" id="refWhat"></div>
                </div>
                <div class="field" style="margin-top:14px;">
                    <label>Cómo se devuelve</label>
                    <select id="refMetodo">
                        <option value="wompi">Reverso por Wompi</option>
                        <option value="transferencia">Transferencia bancaria</option>
                        <option value="efectivo">Efectivo en tienda</option>
                    </select>
                </div>
                <div class="field">
                    <label>Monto</label>
                    <input type="number" step="0.01" min="0" id="refMonto" value="0">
                </div>
                <div class="field" style="margin-bottom:0;">
                    <label>Nota (opcional)</label>
                    <input type="text" id="refNota" placeholder="Ej: reverso 1234 en Wompi">
                </div>
            </div>
            <div class="modal__foot">
                <button class="btn btn--ghost" id="refCancel">Cancelar</button>
                <button class="btn btn--primary" id="refConfirm">Registrar devolución</button>
            </div>
        </div>`;
        document.body.appendChild(m);
        return m;
    },

    abrir(id) {
        const o = Store.order(id);
        if (!o) return;
        this.REF_ID = id;
        const m = this._modal();
        document.getElementById('refWhat').innerHTML = `
            <div><b>${this._esc(o.reference)}</b> — ${this._esc(o.customer_name)}</div>
            <div>${this._esc((o.items[0] || {}).name || '')} · ${this._money(o.total)}</div>
            <div>Pagado con tarjeta el ${this._fecha(o.created_at)}</div>`;
        document.getElementById('refMonto').value = Number(o.total).toFixed(2);
        document.getElementById('refNota').value = '';
        m.classList.add('overlay--on');
    },

    cerrar() {
        const m = document.getElementById('refundModal');
        if (m) m.classList.remove('overlay--on');
        this.REF_ID = null;
    },

    confirmar() {
        if (!this.REF_ID) return;
        const r = Store.registrarReembolso(this.REF_ID, {
            metodo: document.getElementById('refMetodo').value,
            monto: Number(document.getElementById('refMonto').value) || 0,
            nota: document.getElementById('refNota').value.trim()
        });
        if (!r.ok) { if (typeof toast === 'function') toast(r.error, true); return; }
        const o = r.order;
        this.cerrar();
        if (typeof toast === 'function') toast(`${o.reference} · ${this._money(o.refund_amount)} devueltos`);
        this.render();
        if (typeof renderOrdersBadge === 'function') renderOrdersBadge();
    },

    init() {
        const cont = document.getElementById('view-cancelaciones');
        if (!cont) return;
        cont.addEventListener('click', e => {
            const tab = e.target.closest('[data-can-tab]');
            if (tab) { this.tab = tab.dataset.canTab; this.render(); return; }
            const ref = e.target.closest('[data-can-refund]');
            if (ref) { this.abrir(ref.dataset.canRefund); return; }
            const ver = e.target.closest('[data-can-ver]');
            if (ver && typeof openOrderDetail === 'function') openOrderDetail(ver.dataset.canVer);
        });

        /* el modal vive fuera de la vista: se engancha una sola vez */
        const m = this._modal();
        m.addEventListener('click', e => { if (e.target === m) this.cerrar(); });
        m.querySelector('#refClose').addEventListener('click', () => this.cerrar());
        m.querySelector('#refCancel').addEventListener('click', () => this.cerrar());
        m.querySelector('#refConfirm').addEventListener('click', () => this.confirmar());
    }
};

window.Cancelaciones = Cancelaciones;
