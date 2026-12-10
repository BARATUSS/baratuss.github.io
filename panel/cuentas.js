/* ============================================================
   CUENTAS CON ACCESO — quién puede entrar a la tienda
   ------------------------------------------------------------
   Distinto de «Clientes» (que son los que compran, salgan o no
   de un pedido). Acá salen TODAS las cuentas registradas y se
   pueden eliminar una por una, menos las de administración.
   ============================================================ */
(function () {
    'use strict';

    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    let cuentas = [];
    let cargando = false;
    let q = '';

    const fecha = (iso) => {
        if (!iso) return '—';
        const d = new Date(iso);
        if (isNaN(d)) return '—';
        return d.toLocaleDateString('es-SV', { day: '2-digit', month: 'short', year: 'numeric' });
    };

    async function sesion() {
        try {
            const s = JSON.parse(localStorage.getItem('panel_sesion_baratuss') || 'null');
            return (s && (s.access_token || s.token)) || null;
        } catch (e) { return null; }
    }

    async function llamar(accion, extra) {
        const tok = await sesion();
        if (!tok) throw new Error('Iniciá sesión como administradora');
        const r = await fetch(REAL.SB_URL + '/functions/v1/admin-clientes', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                apikey: REAL.SB_ANON,
                Authorization: 'Bearer ' + tok
            },
            body: JSON.stringify(Object.assign({ accion }, extra || {}))
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !d.ok) throw new Error(d.mensaje || d.error || ('Error ' + r.status));
        return d;
    }

    function pintar() {
        const cont = $('cliCuentas');
        if (!cont) return;

        /* Busca por nombre, correo, DUI, teléfono o código de amiga.
           Los números se comparan sin guiones y sin el 503. */
        const sinFormato = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9áéíóúñü]/g, '');
        const soloDig = (s) => String(s == null ? '' : s).replace(/\D+/g, '').replace(/^0+/, '');
        const qDig = soloDig(q);
        const qTxt = sinFormato(q);
        const lista = cuentas.filter(c => {
            if (!q) return true;
            const texto = sinFormato([c.nombre, c.email, c.dui, c.telefono, c.codigo, c.ciudad].filter(Boolean).join(' '));
            if (qTxt && texto.includes(qTxt)) return true;
            if (qDig.length >= 3) {
                const nums = soloDig([c.telefono, c.dui, c.codigo].filter(Boolean).join(' '));
                if (nums.includes(qDig) || nums.replace(/^503/, '').includes(qDig)) return true;
            }
            return false;
        });

        cont.innerHTML = `
            <div class="page-head" style="margin-bottom:10px">
                <div>
                    <h2 style="margin:0;font-size:1.02rem">🔐 Cuentas con acceso <span class="ng-mini">(${cuentas.length})</span></h2>
                    <p style="margin:4px 0 0;font-size:.78rem;color:var(--gray-500)">
                        Todas las que pueden entrar a la tienda, compren o no. Las cuentas de administración no se pueden borrar.
                    </p>
                </div>
                <div style="display:flex;gap:8px;align-items:center">
                    <input id="ctaBuscar" type="text" placeholder="Nombre, DUI, teléfono…" value="${esc(q)}"
                        style="padding:9px 12px;border:1.5px solid var(--gray-200);border-radius:10px;font-size:.82rem;min-width:190px">
                    <button class="btn btn--ghost btn--sm" id="ctaRefrescar">↻</button>
                </div>
            </div>

            ${cargando ? '<div class="ng-mini" style="padding:14px">Cargando cuentas…</div>' : `
            <div class="tbl-wrap">
                <table class="tbl">
                    <thead><tr>
                        <th>Cuenta</th><th>Contacto</th><th>Código de amiga</th>
                        <th class="num">Pedidos</th><th>Alta</th><th>Estado</th><th></th>
                    </tr></thead>
                    <tbody>
                        ${lista.length ? lista.map(c => `
                            <tr>
                                <td><b>${esc(c.nombre || '(sin nombre)')}</b>
                                    ${c.admin ? '<span class="lock-chip">🔒 admin</span>' : ''}
                                    ${(!c.admin && c.verificacion === 'pendiente') ? '<span class="lock-chip" style="background:#fff4e5;color:#a15c00;border-color:#f3d5a6">⚠ sin verificar</span>' : ''}</td>
                                <td>${esc(c.email)}<div class="ng-mini">${esc(c.telefono || '—')}</div></td>
                                <td><span style="font-weight:700;letter-spacing:.06em">${esc(c.codigo || '—')}</span></td>
                                <td class="num">${c.pedidos || '—'}</td>
                                <td>${fecha(c.alta)}</td>
                                <td>${c.bloqueado
                                    ? '<span class="lock-chip">🚫 bloqueada</span>'
                                    : (c.confirmado ? '<span class="ng-badge ng-badge--ok">Activa</span>' : '<span class="ng-badge">Sin confirmar</span>')}</td>
                                <td style="text-align:right;white-space:nowrap">
                                    ${c.admin ? '<span class="ng-mini">protegida</span>' : `
                                        ${c.bloqueado
                                            ? `<button class="btn btn--ghost btn--xs" data-cta-unblock="${esc(c.id)}" data-cta-mail="${esc(c.email)}">🔓 Desbloquear</button>`
                                            : `<button class="btn btn--ghost btn--xs" data-cta-block="${esc(c.id)}" data-cta-mail="${esc(c.email)}"
                                                 title="No puede volver a registrarse ni entrar" style="color:#8a5a1f">🚫 Bloquear</button>`}
                                        <button class="btn btn--ghost btn--xs" data-cta-del="${esc(c.id)}"
                                             data-cta-mail="${esc(c.email)}" style="color:#b9453a">🗑 Eliminar</button>`}
                                </td>
                            </tr>`).join('')
                            : '<tr><td colspan="6" class="ng-vacio">No hay cuentas con ese filtro.</td></tr>'}
                    </tbody>
                </table>
            </div>`}
        `;

        const b = $('ctaBuscar');
        if (b) {
            b.addEventListener('input', () => { q = b.value; pintar(); });
            b.focus();
            b.setSelectionRange(q.length, q.length);
        }
        const r = $('ctaRefrescar');
        if (r) r.addEventListener('click', () => cargar(true));
    }

    async function cargar(forzar) {
        if (cargando) return;
        if (cuentas.length && !forzar) { pintar(); return; }
        cargando = true; pintar();
        try {
            const d = await llamar('listar');
            cuentas = d.cuentas || [];
        } catch (e) {
            const cont = $('cliCuentas');
            if (cont) cont.innerHTML = `<div class="ng-aviso" style="display:block">⚠️ ${esc(e.message)}</div>`;
            cargando = false;
            return;
        }
        cargando = false;
        pintar();
    }

    async function eliminar(id, email) {
        const c = cuentas.find(x => x.id === id) || {};
        const aviso = c.pedidos
            ? `\n\n⚠️ Esta cuenta tiene ${c.pedidos} pedido(s). Los pedidos NO se borran: se quedan en el historial, pero ella pierde el acceso.`
            : '';
        const ok = confirm(
            '¿Eliminar la cuenta de ' + (c.nombre || email) + ' (' + email + ')?\n\n' +
            '• Se borra su acceso a la tienda\n' +
            '• No va a poder entrar más\n' +
            '• No se puede deshacer' + aviso
        );
        if (!ok) return;

        try {
            await llamar('eliminar', { id, email });
            cuentas = cuentas.filter(x => x.id !== id);
            pintar();
            if (typeof toast === 'function') toast('🗑 Cuenta de ' + email + ' eliminada');
            else alert('Cuenta eliminada');
        } catch (e) {
            alert('No se pudo eliminar: ' + e.message);
        }
    }

    async function bloquear(id, email) {
        const motivo = prompt(
            '¿Por qué bloqueás la cuenta de ' + email + '?\n\n' +
            '(queda guardado para auditoría: por ejemplo «fraude», «uso indebido»)\n\n' +
            'Al bloquear: no puede entrar, no puede volver a registrarse con ese correo ni con ese WhatsApp.'
        );
        if (motivo === null) return;
        try {
            await llamar('bloquear', { id, email, motivo: motivo || '' });
            const c = cuentas.find(x => x.id === id);
            if (c) { c.bloqueado = true; c.motivo_bloqueo = motivo; }
            pintar();
            if (typeof toast === 'function') toast('🚫 ' + email + ' bloqueada');
        } catch (e) { alert('No se pudo bloquear: ' + e.message); }
    }

    async function desbloquear(id, email) {
        if (!confirm('¿Quitar el bloqueo de ' + email + '?\n\nVa a poder entrar otra vez y registrarse de nuevo.')) return;
        try {
            await llamar('desbloquear', { id, email });
            const c = cuentas.find(x => x.id === id);
            if (c) { c.bloqueado = false; c.motivo_bloqueo = ''; }
            pintar();
            if (typeof toast === 'function') toast('🔓 ' + email + ' desbloqueada');
        } catch (e) { alert('No se pudo desbloquear: ' + e.message); }
    }

    document.addEventListener('click', (ev) => {
        const b = ev.target.closest && ev.target.closest('[data-cta-del],[data-cta-block],[data-cta-unblock]');
        if (!b) return;
        ev.preventDefault();
        const id = b.getAttribute('data-cta-del') || b.getAttribute('data-cta-block') || b.getAttribute('data-cta-unblock');
        const mail = b.getAttribute('data-cta-mail');
        if (b.hasAttribute('data-cta-del')) eliminar(id, mail);
        else if (b.hasAttribute('data-cta-block')) bloquear(id, mail);
        else desbloquear(id, mail);
    });

    window.renderCuentas = function () {
        if (!$('cliCuentas')) return;
        cargar(false);
    };
    window.__cuentasRecargar = () => cargar(true);
})();
