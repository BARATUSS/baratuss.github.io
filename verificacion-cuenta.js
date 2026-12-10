/* ============================================================
   VERIFICACIÓN OBLIGATORIA DE LA CUENTA (regla de oro)
   ------------------------------------------------------------
   Una cuenta recién creada NO sirve hasta confirmar:
     · el WhatsApp (código de 6 números)
     · el correo   (código de 6 números)
   Mientras falte uno, esta ventana no se puede cerrar y la
   base rechaza cualquier pedido de esa cuenta.
   ============================================================ */
(function () {
    const URL_WA_ENVIAR = 'https://lizybztwnlrlvsrmgnug.functions.supabase.co/enviar-codigo-wa';
    const URL_WA_OK = 'https://lizybztwnlrlvsrmgnug.functions.supabase.co/verificar-codigo-wa';
    const URL_CORREO_ENVIAR = 'https://lizybztwnlrlvsrmgnug.functions.supabase.co/enviar-codigo-correo';
    const URL_CORREO_OK = 'https://lizybztwnlrlvsrmgnug.functions.supabase.co/verificar-codigo-correo';

    let yaRevisado = false;
    let perfil = null;

    const sb = () => (typeof getSupabase === 'function' ? getSupabase() : null);
    const toast = (t) => { try { if (typeof showToast === 'function') showToast(t); } catch (e) { } };

    async function headersConSesion() {
        const c = sb();
        let tok = null;
        try { const s = await c.auth.getSession(); tok = s && s.data && s.data.session ? s.data.session.access_token : null; } catch (e) { }
        return {
            'Content-Type': 'application/json',
            'apikey': (typeof SUPABASE_ANON_KEY !== 'undefined' ? SUPABASE_ANON_KEY : ''),
            ...(tok ? { Authorization: 'Bearer ' + tok } : {}),
        };
    }

    function pintar(html) {
        let caja = document.getElementById('verifCuenta');
        if (!caja) {
            caja = document.createElement('div');
            caja.id = 'verifCuenta';
            caja.className = 'overlay';
            caja.style.zIndex = '99999';
            document.body.appendChild(caja);
        }
        caja.innerHTML = `<div class="modal" style="max-width:430px">
            <div class="modal__head"><div class="modal__title">🔐 Verificá tu cuenta</div></div>
            <div class="modal__body">${html}</div>
        </div>`;
        caja.style.display = 'flex';
    }

    function cerrar() {
        const caja = document.getElementById('verifCuenta');
        if (caja) caja.style.display = 'none';
    }

    function falta() {
        const tel = perfil && perfil.telefono_verificado;
        const correo = perfil && perfil.correo_verificado_en;
        return { tel: !tel, correo: !correo };
    }

    function pintarPasos(msg) {
        const f = falta();
        if (!f.tel && !f.correo) { cerrar(); toast('✅ ¡Cuenta verificada! Ya podés comprar 💗'); return; }
        const correo = (perfil && perfil.email) || '';
        const tel = (perfil && perfil.phone) || '';
        pintar(`
            <p style="margin:0 0 12px;font-size:.86rem;color:#555">
                Para comprar con tu cuenta necesitamos confirmar <b>tu correo</b> y <b>tu WhatsApp</b>.
                Son dos códigos de 6 números. Es una sola vez.
            </p>
            ${msg ? `<p style="margin:0 0 12px;font-size:.82rem;color:#c2412f;font-weight:600">${msg}</p>` : ''}

            <div style="border:1.5px solid ${f.correo ? '#ff9686' : '#d7f5e2'};border-radius:12px;padding:12px;margin-bottom:10px">
                <b style="font-size:.86rem">${f.correo ? '1️⃣ Tu correo' : '✅ Correo verificado'}</b>
                <div style="display:flex;gap:6px;margin-top:8px">
                    <input id="vuCorreo" type="email" value="${correo}" placeholder="tu@correo.com"
                        style="flex:1;padding:9px;border:1.5px solid #e6e6e6;border-radius:9px;font-size:.85rem" ${f.correo ? '' : 'disabled'}>
                    ${f.correo ? '<button id="vuCorreoEnviar" style="padding:9px 12px;border:none;border-radius:9px;background:#ff9686;color:#fff;font-weight:700;font-size:.8rem">Enviar</button>' : ''}
                </div>
                ${f.correo ? `<div style="display:flex;gap:6px;margin-top:8px">
                    <input id="vuCorreoCodigo" inputmode="numeric" maxlength="6" placeholder="6 números"
                        style="flex:1;padding:9px;border:1.5px solid #e6e6e6;border-radius:9px;font-size:.95rem;letter-spacing:.2em;text-align:center">
                    <button id="vuCorreoOk" style="padding:9px 12px;border:none;border-radius:9px;background:#111;color:#fff;font-weight:700;font-size:.8rem">Confirmar</button>
                </div>
                <div id="vuCorreoMsg" style="font-size:.78rem;color:#666;margin-top:6px"></div>` : ''}
            </div>

            <div style="border:1.5px solid ${f.tel ? '#ff9686' : '#d7f5e2'};border-radius:12px;padding:12px">
                <b style="font-size:.86rem">${f.tel ? '2️⃣ Tu WhatsApp' : '✅ WhatsApp verificado'}</b>
                <div style="display:flex;gap:6px;margin-top:8px">
                    <input id="vuTel" type="tel" value="${tel}" placeholder="0000-0000"
                        style="flex:1;padding:9px;border:1.5px solid #e6e6e6;border-radius:9px;font-size:.85rem" ${f.tel ? '' : 'disabled'}>
                    ${f.tel ? '<button id="vuTelEnviar" style="padding:9px 12px;border:none;border-radius:9px;background:#ff9686;color:#fff;font-weight:700;font-size:.8rem">Enviar</button>' : ''}
                </div>
                ${f.tel ? `<div style="display:flex;gap:6px;margin-top:8px">
                    <input id="vuTelCodigo" inputmode="numeric" maxlength="6" placeholder="6 números"
                        style="flex:1;padding:9px;border:1.5px solid #e6e6e6;border-radius:9px;font-size:.95rem;letter-spacing:.2em;text-align:center">
                    <button id="vuTelOk" style="padding:9px 12px;border:none;border-radius:9px;background:#111;color:#fff;font-weight:700;font-size:.8rem">Confirmar</button>
                </div>
                <div id="vuTelMsg" style="font-size:.78rem;color:#666;margin-top:6px"></div>` : ''}
            </div>

            <button id="vuSalir" style="margin-top:14px;background:none;border:none;color:#999;font-size:.78rem;text-decoration:underline;cursor:pointer">
                Prefiero salir de mi cuenta
            </button>
        `);

        const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
        const ponerMsg = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };

        on('vuCorreoEnviar', async () => {
            const correo = (document.getElementById('vuCorreo').value || '').trim().toLowerCase();
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(correo)) { ponerMsg('vuCorreoMsg', '✏️ Escribí bien tu correo'); return; }
            ponerMsg('vuCorreoMsg', '📨 Mandando el código…');
            try {
                const r = await fetch(URL_CORREO_ENVIAR, {
                    method: 'POST', headers: await headersConSesion(),
                    body: JSON.stringify({ correo, nombre: (perfil && perfil.name) || '', forzar: true }),
                });
                const d = await r.json().catch(() => ({}));
                ponerMsg('vuCorreoMsg', d && d.ok ? '💗 Te mandamos un código a tu correo. Revisá también el spam.' : '😕 No pudimos mandarlo: ' + ((d && d.motivo) || ''));
            } catch (e) { ponerMsg('vuCorreoMsg', '😕 Error de conexión'); }
        });

        on('vuCorreoOk', async () => {
            const correo = (document.getElementById('vuCorreo').value || '').trim().toLowerCase();
            const codigo = (document.getElementById('vuCorreoCodigo').value || '').replace(/\D/g, '');
            if (codigo.length !== 6) { ponerMsg('vuCorreoMsg', '✏️ Son 6 números'); return; }
            ponerMsg('vuCorreoMsg', '⏳ Confirmando…');
            try {
                const r = await fetch(URL_CORREO_OK, {
                    method: 'POST', headers: await headersConSesion(),
                    body: JSON.stringify({ correo, codigo }),
                });
                const d = await r.json().catch(() => ({}));
                if (d && d.ok) { await recargarPerfil(); pintarPasos('✅ Correo confirmado'); }
                else if (d && d.motivo === 'expirado') ponerMsg('vuCorreoMsg', '⏰ Venció. Pedí otro código.');
                else if (d && d.motivo === 'incorrecto') ponerMsg('vuCorreoMsg', '🤔 No coincide. Te quedan ' + (d.intentos_restantes || 0) + ' intentos.');
                else ponerMsg('vuCorreoMsg', '😕 No se pudo confirmar.');
            } catch (e) { ponerMsg('vuCorreoMsg', '😕 Error de conexión'); }
        });

        on('vuTelEnviar', async () => {
            const tel = (document.getElementById('vuTel').value || '').replace(/\D/g, '');
            if (tel.length < 8) { ponerMsg('vuTelMsg', '✏️ Escribí tu número completo'); return; }
            ponerMsg('vuTelMsg', '📲 Mandando el código por WhatsApp…');
            try {
                const r = await fetch(URL_WA_ENVIAR, {
                    method: 'POST', headers: await headersConSesion(),
                    body: JSON.stringify({ telefono: tel, nombre: (perfil && perfil.name) || '', forzar: true }),
                });
                const d = await r.json().catch(() => ({}));
                ponerMsg('vuTelMsg', d && d.ok ? '💗 Te mandamos el código por WhatsApp.' : '😕 No pudimos mandarlo: ' + ((d && d.motivo) || ''));
            } catch (e) { ponerMsg('vuTelMsg', '😕 Error de conexión'); }
        });

        on('vuTelOk', async () => {
            const tel = (document.getElementById('vuTel').value || '').replace(/\D/g, '');
            const codigo = (document.getElementById('vuTelCodigo').value || '').replace(/\D/g, '');
            if (codigo.length !== 6) { ponerMsg('vuTelMsg', '✏️ Son 6 números'); return; }
            ponerMsg('vuTelMsg', '⏳ Confirmando…');
            try {
                const r = await fetch(URL_WA_OK, {
                    method: 'POST', headers: await headersConSesion(),
                    body: JSON.stringify({ telefono: tel, codigo }),
                });
                const d = await r.json().catch(() => ({}));
                if (d && d.ok) { await recargarPerfil(); pintarPasos('✅ WhatsApp confirmado'); }
                else if (d && d.motivo === 'expirado') ponerMsg('vuTelMsg', '⏰ Venció. Pedí otro código.');
                else if (d && d.motivo === 'incorrecto') ponerMsg('vuTelMsg', '🤔 No coincide. Te quedan ' + (d.intentos_restantes || 0) + ' intentos.');
                else ponerMsg('vuTelMsg', '😕 No se pudo confirmar.');
            } catch (e) { ponerMsg('vuTelMsg', '😕 Error de conexión'); }
        });

        on('vuSalir', async () => {
            try { await sb().auth.signOut(); } catch (e) { }
            location.reload();
        });
    }

    async function recargarPerfil() {
        const c = sb();
        if (!c) return;
        try {
            const s = await c.auth.getSession();
            const uid = s && s.data && s.data.session ? s.data.session.user.id : null;
            if (!uid) return;
            const { data } = await c.from('profiles')
                .select('name,email,phone,telefono_verificado,correo_verificado_en,verificacion_estado,is_admin')
                .eq('id', uid).maybeSingle();
            perfil = data || null;
        } catch (e) { }
    }

    /* Revisa si la cuenta está pendiente y, si lo está, bloquea la tienda */
    async function revisar() {
        const c = sb();
        if (!c) return;
        await recargarPerfil();
        if (!perfil) return;
        if (perfil.is_admin) { cerrar(); return; }
        if (perfil.verificacion_estado === 'completa') { cerrar(); return; }
        pintarPasos('');
    }

    document.addEventListener('DOMContentLoaded', () => {
        setTimeout(() => { revisar().catch(() => { }); }, 1400);
        const c = sb();
        if (c && c.auth && c.auth.onAuthStateChange) {
            c.auth.onAuthStateChange((ev) => {
                if (ev === 'SIGNED_IN' || ev === 'TOKEN_REFRESHED') setTimeout(() => { revisar().catch(() => { }); }, 600);
                if (ev === 'SIGNED_OUT') cerrar();
            });
        }
    });

    window.VerificacionCuenta = { revisar, cerrar };
})();
