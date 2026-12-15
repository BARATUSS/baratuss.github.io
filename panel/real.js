/* ============================================================
   REAL.JS — el panel trabajando con los datos de verdad
   ------------------------------------------------------------
   LEE de Supabase a través del servidor local (/api/sb/*), que
   guarda la service_role llave del lado del servidor. El navegador
   nunca la ve.

   MODO LECTURA: por ahora solo lee. Ninguna escritura del panel
   toca las tablas reales — eso se habilita después, operación por
   operación.

   LO QUE NUNCA SE TOCA:
     · inventory  →  los 39 productos, precios, stock
     · las fotos  →  bucket `productos` (images[] / image_url)
   ============================================================ */

const REAL = {

    CLAVE_MODO: 'muestra_datos',   /* 'muestra' | 'real' */

    /* El modo viaja en la URL (?datos=real). La URL manda porque la vista
       tiene que poder abrirse siempre igual, sin depender del navegador. */
    modo() {
        try {
            const q = new URLSearchParams(location.search).get('datos');
            if (q === 'real' || q === 'muestra') {
                localStorage.setItem(this.CLAVE_MODO, q);
                return q;
            }
            /* Publicado, el panel abre en REAL (y pide sesión). La muestra con
               datos de ejemplo queda para el panel local de prueba. */
            if (localStorage.getItem(this.CLAVE_MODO)) return localStorage.getItem(this.CLAVE_MODO);
            return window.PANEL_MODO_DEFECTO || (this.fuente() === 'directo' ? 'real' : 'muestra');
        } catch (e) { return 'muestra'; }
    },

    ponerModo(m) {
        try { localStorage.setItem(this.CLAVE_MODO, m); } catch (e) { }
        /* Misma página, cambiando solo el parámetro (antes apuntaba a
           admin.html, que dentro de /panel/ no existe → 404). */
        location.href = location.pathname + '?datos=' + encodeURIComponent(m);
    },

    _esc(s) { return typeof esc === 'function' ? esc(s) : String(s == null ? '' : s); },

    lista(v) {
        if (v == null) return [];
        if (Array.isArray(v)) return v.filter(x => x != null && x !== '');
        if (typeof v === 'string') {
            const t = v.trim();
            if (!t) return [];
            if (t.startsWith('[')) { try { const j = JSON.parse(t); return Array.isArray(j) ? j : [t]; } catch (e) { } }
            return t.split(/[,|]/).map(x => x.trim()).filter(Boolean);
        }
        return [String(v)];
    },

    /* Dos caminos para llegar a la base:
         · 'proxy'    → servidor local (la llave de servicio queda del lado del servidor)
         · 'directo'  → Supabase con la llave pública + la sesión del administrador
       El panel que está en el sitio usa 'directo'. */

    fuente() {
        if (window.PANEL_FUENTE) return window.PANEL_FUENTE;
        /* Red de seguridad: publicado no existe el proxy local, así que va directo */
        const h = location.hostname;
        return (h === '127.0.0.1' || h === 'localhost' || h === '') ? 'proxy' : 'directo';
    },

    /* ---------- SESIÓN SIN DEPENDER DE NINGÚN CDN ----------
       Se habla directo con la API de Auth de Supabase. Si un día el CDN
       de supabase-js no carga, el panel igual puede entrar. */
    SB_URL: 'https://lizybztwnlrlvsrmgnug.supabase.co',
    SB_ANON: 'sb_publishable_m85uJKNu8Izi5ujT8ukWWQ_XvEMOToA',
    CLAVE_SESION: 'panel_sesion_baratuss',

    guardarSesion(d) {
        try {
            localStorage.setItem(this.CLAVE_SESION, JSON.stringify({
                access_token: d.access_token,
                refresh_token: d.refresh_token,
                expira: Date.now() + ((d.expires_in || 3600) * 1000),
                email: (d.user && d.user.email) || ''
            }));
        } catch (e) { }
    },

    sesionGuardada() {
        try { return JSON.parse(localStorage.getItem(this.CLAVE_SESION) || 'null'); } catch (e) { return null; }
    },

    async token() {
        let s = this.sesionGuardada();
        if (s && s.access_token) {
            if (s.expira - 90000 > Date.now()) return s.access_token;
            try {
                const r = await fetch(this.SB_URL + '/auth/v1/token?grant_type=refresh_token', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', apikey: this.SB_ANON },
                    body: JSON.stringify({ refresh_token: s.refresh_token })
                });
                if (r.ok) { const d = await r.json(); this.guardarSesion(d); return d.access_token; }
            } catch (e) { }
            try { localStorage.removeItem(this.CLAVE_SESION); } catch (e) { }
        }
        try {
            if (window.__sb) {
                const { data } = await window.__sb.auth.getSession();
                return (data && data.session) ? data.session.access_token : null;
            }
        } catch (e) { }
        return null;
    },

    async login(correo, clave) {
        const r = await fetch(this.SB_URL + '/auth/v1/token?grant_type=password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', apikey: this.SB_ANON },
            body: JSON.stringify({ email: correo, password: clave })
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) {
            const m0 = String(d.error_description || d.msg || d.error || '');
            throw new Error(/invalid login credentials/i.test(m0) ? 'Correo o contraseña incorrectos' : (m0 || 'Correo o contraseña incorrectos'));
        }
        this.guardarSesion(d);
        return d;
    },

    async salir() {
        try { localStorage.removeItem(this.CLAVE_SESION); } catch (e) { }
        try { if (window.__sb) await window.__sb.auth.signOut(); } catch (e) { }
        location.reload();
    },

    async tabla(consulta) {
        if (this.fuente() === 'directo') {
            const t = await this.token();
            const r = await fetch(this.SB_URL + '/rest/v1/' + consulta, {
                headers: {
                    apikey: this.SB_ANON,
                    Authorization: 'Bearer ' + (t || this.SB_ANON),
                    Accept: 'application/json'
                }
            });
            if (!r.ok) throw new Error('HTTP ' + r.status + ' en ' + consulta.split('?')[0]);
            return r.json();
        }
        const r = await fetch('/api/sb/' + consulta, { headers: { Accept: 'application/json' } });
        if (!r.ok) throw new Error('HTTP ' + r.status + ' en ' + consulta.split('?')[0]);
        return r.json();
    },


    /* ============================================================
       ENTRADA DEL ADMINISTRADOR (solo cuando el panel va directo a
       Supabase, o sea publicado en el sitio). La contraseña se escribe
       acá y viaja a Supabase Auth; nunca pasa por otro lado.
       ============================================================ */
    async sesionActiva() {
        if (this.fuente() !== 'directo') return true;   /* el proxy ya tiene permiso */
        return !!(await this.token());
    },

    pintarBotonEntrar() {
        const barra = document.querySelector('.topbar2__spacer');
        if (!barra || document.getElementById('btnEntrar')) return;
        const b = document.createElement('button');
        b.id = 'btnEntrar';
        b.className = 'side__modo-btn';
        b.style.cssText = 'max-width:150px;margin-right:10px;';
        b.textContent = 'Entrar';
        b.onclick = () => this.abrirLogin();
        barra.parentNode.insertBefore(b, barra.nextSibling);
    },

    /* ---------- CANDADO DE ENTRADA (panel publicado) ----------
       Antes el panel abría en "muestra" con datos de ejemplo y NO pedía
       entrar: quien recibía el enlace veía el panel. Ahora, sin sesión,
       solo se ve la pantalla de correo y contraseña. */
    async exigirLogin() {
        if (this.fuente() !== 'directo') return true;
        /* Sin sesión guardada → se muestra el candado YA (no se espera a
           ningún CDN ni a la red). Con sesión guardada se revalida/renueva
           y, si ya no sirve, también se pide entrar. */
        const s = this.sesionGuardada();
        if (s && s.access_token) {
            if (await this.token()) return true;
        }
        this.pantallaLogin();
        return false;
    },

    pantallaLogin() {
        document.documentElement.classList.add('sin-sesion');
        if (document.getElementById('loginCaja')) return;
        const caja = document.createElement('div');
        caja.id = 'loginCaja';
        caja.className = 'login--gate';
        caja.innerHTML = `
            <div class="login__fondo"></div>
            <form class="login__card" autocomplete="on">
                <div class="login__marca">BARATUSS</div>
                <h3>Entrar al panel</h3>
                <p>Solo administración. Escribí tu correo y contraseña.</p>
                <input type="email" name="correo" placeholder="correo@ejemplo.com" autocomplete="username" spellcheck="false" autocapitalize="none" required>
                <div style="position:relative">
                    <input type="password" name="clave" placeholder="Contraseña" autocomplete="current-password" spellcheck="false" style="width:100%" required>
                    <button type="button" class="login__ojo" aria-label="Ver contraseña" style="position:absolute;right:8px;top:50%;transform:translateY(-50%);border:0;background:none;cursor:pointer;font-size:17px">👁</button>
                </div>
                <div class="login__error" hidden></div>
                <button type="submit">Entrar</button>
            </form>`;
        document.body.appendChild(caja);
        const form = caja.querySelector('form');
        const err = caja.querySelector('.login__error');
        const ojo = caja.querySelector('.login__ojo');
        if (ojo) ojo.onclick = () => {
            const c = form.querySelector('input[name=clave]');
            c.type = c.type === 'password' ? 'text' : 'password';
            ojo.textContent = c.type === 'password' ? '👁' : '🙈';
        };
        form.onsubmit = async (ev) => {
            ev.preventDefault();
            const btn = form.querySelector('button[type=submit]');
            btn.disabled = true; btn.textContent = 'Entrando…';
            err.hidden = true;
            try {
                const correo = String((form.querySelector('input[name=correo]') || {}).value || '').replace(/\s+/g, '').toLowerCase();
                const clave = String((form.querySelector('input[name=clave]') || {}).value || '');
                await this.login(correo, clave);
                document.documentElement.classList.remove('sin-sesion');
                location.href = location.pathname + '?datos=real';
            } catch (e) {
                err.hidden = false;
                err.textContent = String(e && e.message ? e.message : 'No se pudo entrar');
                btn.disabled = false; btn.textContent = 'Entrar';
            }
        };
        try { (form.querySelector('input[name=correo]') || {}).focus(); } catch (e) { }
    },

    abrirLogin() {
        if (document.getElementById('loginCaja')) { document.getElementById('loginCaja').hidden = false; return; }
        const caja = document.createElement('div');
        caja.id = 'loginCaja';
        caja.innerHTML = `
            <div class="login__fondo"></div>
            <form class="login__card" autocomplete="off">
                <h3>Entrar al panel</h3>
                <p>Con la cuenta de administrador de Baratuss.</p>
                <input type="email" name="correo" placeholder="correo@ejemplo.com" autocomplete="off" spellcheck="false" autocapitalize="none" required>
                <div style="position:relative">
                    <input type="password" name="clave" placeholder="Contraseña" autocomplete="new-password" spellcheck="false" style="width:100%" required>
                    <button type="button" class="login__ojo" style="position:absolute;right:8px;top:50%;transform:translateY(-50%);border:0;background:none;cursor:pointer;font-size:17px">👁</button>
                </div>
                <label style="display:flex;gap:8px;align-items:center;font-size:13px;margin:6px 0 0">
                    <input type="checkbox" name="recordar" checked> Recordarme en este equipo
                </label>
                <div class="login__error" hidden></div>
                <button type="submit">Entrar</button>
                <button type="button" class="login__cerrar">Cancelar</button>
            </form>`;
        document.body.appendChild(caja);
        const form = caja.querySelector('form');
        const err = caja.querySelector('.login__error');
        caja.querySelector('.login__cerrar').onclick = () => caja.remove();
        const ojo = caja.querySelector('.login__ojo');
        if (ojo) ojo.onclick = () => {
            const c = form.querySelector('input[name=clave]');
            c.type = c.type === 'password' ? 'text' : 'password';
            ojo.textContent = c.type === 'password' ? '👁' : '🙈';
        };
        form.onsubmit = async (ev) => {
            ev.preventDefault();
            const btn = form.querySelector('button[type=submit]');
            btn.disabled = true; btn.textContent = 'Entrando…';
            try {
                const correo = String((form.querySelector('input[name=correo]') || {}).value || '').replace(/\s+/g, '').toLowerCase();
                const clave = String((form.querySelector('input[name=clave]') || {}).value || '').replace(/^\s+|\s+$/g, '');
                await this.login(correo, clave);
                caja.remove();
                await this.cargar();
                if (typeof renderCurrent === 'function') renderCurrent();
                if (typeof toast === 'function') toast('✓ Sesión iniciada');
            } catch (e) {
                err.hidden = false;
                err.innerHTML = e.message + '<br><small>Probé con: <b>' + (correo || '(vacío)') + '</b> · clave de ' + (clave ? clave.length : 0) + ' caracteres</small>';
                btn.disabled = false; btn.textContent = 'Entrar';
            }
        };
    },

    /* ---------------- cargar todo y poblar el panel ---------------- */
    async cargar() {
        const [inv, ord, inc, cup, ree, des, mov, prov, prof, cfg, ven, ins, histEst] = await Promise.all([
            this.tabla('inventory?select=*&order=id.desc&limit=2000').catch(e => {
                this.ultimoError = e.message;
                this.falloInventario = true;
                return [];
            }),
            this.tabla('orders?select=*&order=created_at.desc&limit=2000').catch(() => []),
            this.tabla('incidencias_entrega?select=*&order=creado_en.desc&limit=500').catch(() => []),
            this.tabla('cupones?select=*&order=creado_en.desc&limit=500').catch(() => []),
            this.tabla('reembolsos?select=*&order=creado_en.desc&limit=500').catch(() => []),
            this.tabla('despachos?select=*&limit=2000').catch(() => []),
            this.tabla('inventory_movements?select=*&order=creado_en.desc&limit=2000').catch(() => []),
            this.tabla('proveedores?select=*&limit=500').catch(() => []),
            this.tabla('profiles?select=id,name,email,phone,dui,is_admin,city,created_at&limit=500').catch(() => []),
            this.tabla('config_operativa?select=clave,valor&limit=200').catch(() => []),
            this.tabla('ventas?select=*&order=fecha_compra.desc&limit=2000').catch(() => []),
            this.tabla('insumos?select=*&order=id.asc').catch(() => []),
            this.tabla('pedido_estado_historial?select=order_reference,status,payment_status,changed_at&order=changed_at.asc&limit=5000').catch(() => [])
        ]);

        if (!(await this.sesionActiva())) {
            this.pintarBotonEntrar();
            if (this.fuente() === 'directo') setTimeout(() => this.abrirLogin(), 900);
        }

        const datos = this.mapear({ inv, ord, inc, cup, ree, des, mov, prov, prof, cfg, ven, histEst });
        /* Quien entra al panel publicado es la administradora: se le da el rol completo. */
        try { if (this.fuente() === 'directo' && typeof Store !== 'undefined' && Store.setRole) Store.setRole('admin'); } catch (e) { }
        Store.hydrate(datos);

        /* Insumos reales (la tabla existe): se muestran los de la base, no los de ejemplo. */
        try { Store.insumos = this.mapearInsumos(ins); } catch (e) { }
        this.ultimos = datos;
        this.aplicarNegocio(datos);

        /* Negocio.init() corre en su propio DOMContentLoaded y puede pisar
           clientes/proveedores/usuarios con la caché de la muestra: se vuelve
           a aplicar después, sin escribir nada en disco. */
        [400, 1200, 2500].forEach(ms => setTimeout(() => {
            this.aplicarNegocio(datos);
            if (typeof renderCurrent === 'function') renderCurrent();
        }, ms));

        /* Rastro para la interfaz */
        window.__real = {
            origen: this.fuente(),
            error: this.ultimoError || null,
            conInventarioReal: datos.products.some(p => p.inventario_id),
            cargado: new Date().toISOString(),
            productos: datos.products.length,
            pedidos: datos.orders.length,
            incidencias: datos.contingencias.length,
            fotos: datos.products.filter(p => p.image_url).length
        };
        return window.__real;
    },



    /* ============================================================
       ESCRITURA — el panel guarda en Supabase
       ------------------------------------------------------------
       Solo columnas que existen en `inventory`. Nunca se toca:
         · images / image_url  (las fotos)
         · tipo               (nuevo/usado lo define el catálogo)
         · id / sku / created_at
       ============================================================ */
    etiquetaCondicion(c, tipo) {
        const v = String(c || '').toLowerCase();
        if (v === 'segunda-mano' || (!v && tipo === 'usado')) return 'Segunda mano';
        if (v === 'como-nuevo') return 'Como nuevo';
        return 'Nuevo';
    },

    async escribir(metodo, ruta, cuerpo) {
        if (this.fuente() === 'directo' && !(await this.token())) {
            throw new Error('Iniciá sesión para guardar');
        }
        let url = '/api/sb/' + ruta;
        const cab = { 'Content-Type': 'application/json', 'Prefer': 'return=representation' };
        if (this.fuente() === 'directo') {
            url = this.SB_URL + '/rest/v1/' + ruta;
            const t = await this.token();
            cab.apikey = this.SB_ANON;
            cab.Authorization = 'Bearer ' + (t || this.SB_ANON);
        }
        const r = await fetch(url, {
            method: metodo,
            headers: cab,
            body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo)
        });
        const t = await r.text();
        if (!r.ok) throw new Error('Supabase ' + r.status + ' · ' + t.slice(0, 180));
        return t ? JSON.parse(t) : null;
    },

    /* ENTREGA — se guarda en la base, no solo en la pantalla.
       Antes el panel de reparto cambiaba el pedido en memoria y al refrescar
       volvía a "listo": la entrega nunca quedaba registrada. */
    async entregarPedido(reference, opts) {
        const o = opts || {};
        /* Con el código de reparto no hay sesión de administrador: la entrega la
           guarda la función del servidor, que sí tiene la llave de servicio. */
        if (window.__repartoPin) {
            const r = await fetch(this.SB_URL + '/functions/v1/reparto-api', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', apikey: this.SB_ANON, Authorization: 'Bearer ' + this.SB_ANON },
                body: JSON.stringify({
                    pin: window.__repartoPin,
                    accion: 'entregar',
                    reference,
                    por: o.por || '',
                    cobrado: Number(o.cobrado) || 0
                })
            });
            const d = await r.json().catch(() => ({}));
            if (!r.ok || !d.ok) throw new Error(d.error || ('HTTP ' + r.status));
            return true;
        }
        const ref = encodeURIComponent(reference);
        const sello = new Date().toLocaleString('es-SV', { timeZone: 'America/El_Salvador', hour12: false });
        const des = (await this.tabla('despachos?select=id,notas&order_reference=eq.' + ref).catch(() => [])) || [];
        await this.escribir('PATCH', 'orders?reference=eq.' + ref, {
            status: 'entregado',
            payment_status: 'pagado',
            updated_at: new Date().toISOString(),
        });
        for (const d of des) {
            const linea = '✅ ENTREGADO ' + sello + (o.por ? ' · ' + o.por : '') +
                (Number(o.cobrado) > 0 ? ' · cobrado $' + Number(o.cobrado).toFixed(2) : ' · sin cobro');
            await this.escribir('PATCH', 'despachos?id=eq.' + d.id, {
                estado_logistico: 'entregado',
                updated_at: new Date().toISOString(),
                notas: ((d.notas || '').trim() + '\n' + linea).trim(),
            });
        }
        return true;
    },

    /* NO SHOW — se guarda de verdad (incidencia + WhatsApp con opciones).
       Antes la pantalla de Reparto solo lo marcaba en memoria: no quedaba en la
       base y a la clienta no le llegaba nada. */
    async noShowPedido(reference, motivo) {
        const ref = String(reference || '').trim();
        if (!ref) throw new Error('Falta el pedido');

        if (window.__repartoPin) {
            const r = await fetch(this.SB_URL + '/functions/v1/reparto-api', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', apikey: this.SB_ANON, Authorization: 'Bearer ' + this.SB_ANON },
                body: JSON.stringify({ pin: window.__repartoPin, accion: 'noshow', reference: ref, motivo: motivo || '' })
            });
            const d = await r.json().catch(() => ({}));
            if (!r.ok || !d.ok) throw new Error(d.error || ('HTTP ' + r.status));
            return d;
        }

        /* Con sesión de administración: directo a pagos-noshow */
        const tok = await this.token();
        const r = await fetch(this.SB_URL + '/functions/v1/pagos-noshow', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', apikey: this.SB_ANON, Authorization: 'Bearer ' + (tok || this.SB_ANON) },
            body: JSON.stringify({ accion: 'noshow', reference: ref, motivo: motivo || '' })
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !d.ok) throw new Error(d.error || ('HTTP ' + r.status));
        return d;
    },

    async noShowLote(referencias, motivo) {
        const refs = Array.isArray(referencias) ? referencias : [];
        if (!refs.length) return { ok: true, hechos: 0, resultados: [] };

        if (window.__repartoPin) {
            const r = await fetch(this.SB_URL + '/functions/v1/reparto-api', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', apikey: this.SB_ANON, Authorization: 'Bearer ' + this.SB_ANON },
                body: JSON.stringify({ pin: window.__repartoPin, accion: 'noshow-lote', referencias: refs, motivo: motivo || '' })
            });
            const d = await r.json().catch(() => ({}));
            if (!r.ok || !d.ok) throw new Error(d.error || ('HTTP ' + r.status));
            return d;
        }

        const tok = await this.token();
        const r = await fetch(this.SB_URL + '/functions/v1/pagos-noshow', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', apikey: this.SB_ANON, Authorization: 'Bearer ' + (tok || this.SB_ANON) },
            body: JSON.stringify({ accion: 'noshow-lote', referencias: refs, motivo: motivo || '' })
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !d.ok) throw new Error(d.error || ('HTTP ' + r.status));
        return d;
    },

    /* Vuelca un producto del panel a la fila de inventory */
    async guardarProducto(p) {
        if (!p || !p.inventario_id) return null;
        const stock = (p.variants || []).reduce((a, v) => a + (Store.stockOf(v.sku) || 0), 0);
        const cuerpo = {
            name: p.name,
            category: p.category,
            cost_price: Number(p.cost_price) || 0,
            sale_price: Number(p.sale_price) || 0,
            description: p.description || '',
            badge: p.badge || null,
            active: p.active !== false,
            condition: p._condition || (p.condition === 'Segunda mano' ? 'segunda-mano' : 'nuevo'),
            sizes: (p.attributes && p.attributes.tallas) || [],
            colors: (p.attributes && p.attributes.colores) || [],
            stock: stock,
            updated_at: new Date().toISOString()
        };
        return this.escribir('PATCH', 'inventory?id=eq.' + p.inventario_id, cuerpo);
    },

    /* Registra el movimiento y ajusta el stock en la misma operación */
    async guardarMovimiento(p, mov) {
        if (!p || !p.inventario_id) return null;
        await this.escribir('POST', 'inventory_movements', {
            inventory_id: p.inventario_id,
            tipo: mov.type === 'entrada' ? 'entrada' : 'salida',
            cantidad: Math.abs(Number(mov.qty) || 0),
            motivo: mov.reason || (mov.type === 'entrada' ? 'Entrada' : 'Salida'),
            costo_unitario: Number(mov.unitCost) || Number(p.cost_price) || 0,
            order_reference: mov.ref || null,
            creado_en: new Date().toISOString(),
            creado_por: 'panel'
        });
        return this.guardarProducto(p);
    },

    /* Alta de producto nuevo */
    async crearProducto(p) {
        const cuerpo = {
            sku: p.sku, name: p.name, category: p.category,
            tipo: p._tipoReal || 'nuevo',
            cost_price: Number(p.cost_price) || 0,
            sale_price: Number(p.sale_price) || 0,
            description: p.description || '',
            active: p.active !== false,
            condition: p._condition || 'nuevo',
            sizes: (p.attributes && p.attributes.tallas) || [],
            colors: (p.attributes && p.attributes.colores) || [],
            images: p.images || (p.image_url ? [p.image_url] : []),
            image_url: p.image_url || null,
            stock: Number(p.stock_inicial) || 0
        };
        const filas = await this.escribir('POST', 'inventory', cuerpo);
        if (filas && filas[0]) { p.inventario_id = filas[0].id; p.id = 'sb' + filas[0].id; }
        return filas;
    },

    async borrarProducto(inventarioId) {
        return this.escribir('DELETE', 'inventory?id=eq.' + inventarioId);
    },

    /* ---------------- clientes, proveedores y usuarios reales ---------------- */
    aplicarNegocio(datos) {
        const N = window.Negocio;
        if (!N) return;

        /* Clientes: salen de los pedidos reales, igual que en la muestra.
           Se dejan SOLO en memoria para no pisar la caché de la muestra. */
        const mapa = new Map();
        (datos.orders || []).forEach(o => {
            const tel = o.customer_phone || ('ref-' + o.reference);
            if (!mapa.has(tel)) {
                mapa.set(tel, {
                    id: 'cli-' + tel,
                    nombre: o.customer_name || 'Cliente',
                    email: '',
                    telefono: o.customer_phone || '',
                    dui: '',
                    nacimiento: null,
                    ciudad: o.customer_city || '',
                    depto: o.customer_dept || '',
                    direccion: o.customer_address || '',
                    creado: o.created_at || new Date().toISOString(),
                    estado: 'activo',
                    notas: '',
                    whatsapp: !!o.customer_phone,
                    correo: false,
                    pedidos: 0,
                    gastado: 0,
                    ultima: null,
                    bloqueado: false
                });
            }
            const c = mapa.get(tel);
            c.pedidos++;
            c.gastado = Math.round((c.gastado + (Number(o.total) || 0)) * 100) / 100;
            const f = o.created_at;
            if (f && (!c.ultima || f > c.ultima)) c.ultima = f;
        });
        /* Las CUENTAS también son clientes: se suman a la tabla aunque todavía
           no tengan pedidos, con su DUI y su correo (así se pueden buscar). */
        const soloDig = (x) => String(x == null ? '' : x).replace(/\D+/g, '');
        (datos.profiles || []).forEach(p => {
            if (p.is_admin) return;                     /* la administración no es cliente */
            const tel = String(p.phone || '').trim();
            const clave = soloDig(tel).replace(/^503/, '');
            let c = null;
            if (clave.length >= 7) {
                c = [...mapa.values()].find(x => soloDig(x.telefono).replace(/^503/, '') === clave) || null;
            }
            if (!c && p.email) {
                c = [...mapa.values()].find(x => String(x.email || '').toLowerCase() === String(p.email).toLowerCase()) || null;
            }
            if (!c) {
                c = {
                    id: 'cli-' + (tel || p.id),
                    nombre: p.name || 'Cliente', email: p.email || '', telefono: tel, dui: p.dui || '',
                    nacimiento: null, ciudad: p.city || '', depto: '', direccion: '',
                    creado: p.created_at || new Date().toISOString(), estado: 'activo', notas: '',
                    whatsapp: !!tel, correo: !!p.email, pedidos: 0, gastado: 0, ultima: null, bloqueado: false
                };
                mapa.set(tel || ('pf-' + p.id), c);
            }
            c.email = c.email || p.email || '';
            c.dui = c.dui || p.dui || '';
            c.ciudad = c.ciudad || p.city || '';
            c.correo = !!c.email;
        });

        N.clientes = [...mapa.values()];

        /* Proveedores de la tabla real (hoy está vacía: 0 registrados) */
        if (datos.proveedores) {
            N.proveedores = datos.proveedores.map((p, i) => ({
                id: p.id || ('prov-' + i),
                nombre: p.nombre || 'Proveedor',
                rubro: p.rubro || '',
                contacto: p.contacto || '',
                telefono: p.telefono || '',
                email: p.email || '',
                ciudad: p.ciudad || '',
                plazo: p.plazo || null,
                condiciones: p.terminos || '',
                ultima: p.ultima_compra || null,
                trimestre: Number(p.compras_trimestre) || 0,
                estado: p.estado || 'activo',
                entrega: p.entrega || '',
                notas: [p.instagram ? 'IG ' + p.instagram : '', p.notas || ''].filter(Boolean).join(' · ')
            }));
        }

        /* Sin tabla real todavía: asesores y promociones se quedan con el
           ejemplo, y el aviso de arriba lo dice para que nadie se confunda. */
        N.sinTabla = true;

        /* Usuarios del panel ← profiles */
        if (datos.usuarios && datos.usuarios.length) {
            const permisosAdmin = (N.usuarios.find(u => u.rol === 'admin') || {}).permisos || ['*'];
            N.usuarios = datos.usuarios.map((u, i) => ({
                id: u.id || ('usr-' + i),
                nombre: u.nombre || u.correo || 'Usuario',
                email: u.correo || '',
                rol: u.rol === 'admin' ? 'admin' : 'cliente',
                estado: 'activo',
                ultimo: null,
                permisos: u.rol === 'admin' ? permisosAdmin : [],
                asesor: null,
                mfa: false
            }));
        }

        this.negocioListo = true;
    },

    /* ---------------- traducir las tablas al modelo del panel ---------------- */
    /* ---- insumos: de la tabla real al formato que usa la vista ---- */
    mapearInsumos(filas) {
        return (filas || []).map(r => {
            const cat = String(r.categoria || '').toLowerCase();
            const nom = String(r.nombre || '').toLowerCase();
            let tipo = cat || 'otro', talla = '';
            if (cat.includes('etiqueta') || nom.includes('etiqueta')) tipo = 'etiqueta';
            else if (nom.includes('bolsa')) { tipo = 'bolsa'; talla = /grande/.test(nom) ? 'grande' : 'pequena'; }
            const costo = Number(r.costo_unitario) || 0;
            return {
                id: r.id, sku: r.sku || '', nombre: r.nombre || '',
                tipo, talla, categoria: r.categoria || '',
                unidad: r.unidad || 'unidad', unidad_compra: r.unidad || 'unidad', contenido: 1,
                stock: Number(r.stock) || 0, minimo: Number(r.minimo) || 0,
                costo_pieza: costo, costo_unitario: costo,
                por_pedido: (tipo === 'bolsa' || tipo === 'etiqueta') ? 1 : 0,
                activo: r.activo !== false, proveedor: r.proveedor || '', notas: r.notas || ''
            };
        });
    },

    mapear({ inv, ord, inc, cup, ree, des, mov, prov, prof, cfg, ven, histEst }) {

        const CAT_ICON = { ropa: '👗', calzado: '👟', accesorios: '💍', skincare: '🧴', maquillaje: '💄' };

        /* ---- HISTORIAL DE CAMBIOS (de verdad) ----
           La base guarda una foto cada vez que cambia el estado o el pago
           (tabla pedido_estado_historial: estado, estado de pago, fecha).
           De dos fotos seguidas sale el cambio: de dónde a dónde y cuándo.
           Antes esta pantalla recibía el historial del paquete (que no tiene
           "de dónde / a dónde") y por eso salía "undefined → undefined". */
        const fotosPorRef = {};
        (histEst || []).forEach(r => {
            const k = String(r.order_reference || '');
            if (!k) return;
            (fotosPorRef[k] = fotosPorRef[k] || []).push(r);
        });
        const cambiosDeEstado = (ref) => {
            const fotos = fotosPorRef[String(ref || '')] || [];
            const salida = [];
            let previo = null;
            fotos.forEach(f => {
                const est = String(f.status || '');
                const pago = String(f.payment_status || '');
                if (!previo) {
                    salida.push({ from: '', to: est, date: f.changed_at, note: 'pedido creado · pago ' + pago });
                } else if (est !== previo.status) {
                    salida.push({
                        from: String(previo.status || ''), to: est, date: f.changed_at,
                        note: pago !== String(previo.payment_status || '') ? 'pago: ' + previo.payment_status + ' → ' + pago : ''
                    });
                } else if (pago !== String(previo.payment_status || '')) {
                    salida.push({ from: est, to: est, date: f.changed_at, note: 'pago: ' + previo.payment_status + ' → ' + pago });
                }
                previo = f;
            });
            return salida;
        };
        const porInventarioId = {};

        /* ---- 1. PRODUCTOS (inventory + fotos) ---- */
        const products = inv.map(r => {
            const tallas = this.lista(r.sizes);
            const colores = this.lista(r.colors);
            const fotos = this.lista(r.images);
            const portada = fotos[0] || r.image_url || null;
            const opciones = {};
            if (tallas.length) opciones.talla = tallas.join(' / ');
            if (colores.length) opciones.color = colores.join(' / ');

            const sku = r.sku || ('BAR-' + r.id);
            const p = {
                id: 'sb' + r.id,
                inventario_id: r.id,
                sku: sku,
                name: r.name || ('Producto ' + r.id),
                marca: null,
                category: r.category || 'ropa',
                department: null,
                audience: null,
                style_tags: [],
                cost_price: Number(r.cost_price) || 0,
                sale_price: Number(r.sale_price) || 0,
                original_price: r.original_price != null ? Number(r.original_price) : null,
                condition: this.etiquetaCondicion(r.condition, r.tipo),
                _condition: r.condition || (r.tipo === 'usado' ? 'segunda-mano' : 'nuevo'),
                badge: r.badge || null,
                description: r.description || '',
                pais_origen: null,
                active: r.active !== false,
                emoji: r.emoji || CAT_ICON[r.category] || '🛍️',
                image_url: portada,
                images: fotos,
                attributes: { tallas: tallas, colores: colores },
                variantes_reales: 1,
                tipo: 'unico',
                variants: [{ sku: sku, options: opciones, precio_delta: 0, active: r.active !== false }],
                _stock: Number(r.stock) || 0,
                _creado: r.created_at || null
            };
            porInventarioId[r.id] = p;
            return p;
        });

        /* ---- 2. PARADAS / TURNOS desde los despachos ---- */
        const stops = [];
        const porDestino = {};
        (des || []).forEach(d => {
            const destino = d.destino || 'Sin destino';
            if (!porDestino[destino]) {
                const m = /^(.*?)\s*[—–-]\s*(.*?)\s*\(([^)]*)\)/.exec(destino) || [null, '', destino, ''];
                const slot = (m[3] || '').trim();
                const partes = slot.split(/[–-]/);
                porDestino[destino] = {
                    id: 'sb-stop-' + stops.length,
                    /* La fecha va SOLO como '2026-12-05': si se cuela la hora
                       ('2026-12-05T00:00:00+00:00') la parada no coincide con el
                       día y el calendario se queda sin confirmados. */
                    date: String(d.fecha_programada || d.created_at || '').slice(0, 10),
                    day: m[1] || '',
                    place: m[2] || destino,
                    slot: slot,
                    from: (partes[0] || '').trim(),
                    to: (partes[1] || '').trim(),
                    cap: 99,
                    blocks: [],
                    notes: 'Derivado de despachos'
                };
                stops.push(porDestino[destino]);
            }
        });

        const stopPorReferencia = {};
        (des || []).forEach(d => { if (d.order_reference) stopPorReferencia[d.order_reference] = d.destino; });

        /* ---- 3. PEDIDOS ---- */
        const ESTADO = { nuevo: 'nuevo', pendiente: 'preparacion', preparando: 'preparacion', listo: 'listo', salio: 'salio', entregado: 'entregado', vencido: 'cancelado', cancelado: 'cancelado' };
        const CANAL = { 'retiro-punto': 'punto', punto: 'punto', retiro: 'punto', agencia: 'agencia', domicilio: 'domicilio', 'envio-domicilio': 'domicilio' };
        /* Pedidos con contingencia ABIERTA: salen de su etapa y pasan a Contingencia
           hasta que se resuelva (la clienta acepta, o reponemos). */
        /* Cerradas: el pedido vuelve a su etapa normal. `prueba_anulada` entra acá:
           es lo que deja el botón de anular una prueba y NO es una contingencia abierta
           (si no, la ficha queda "en contingencia", sin botones y fuera de Confirmados). */
        const CTG_CERRADA = ['resuelto', 'resuelta', 'anulada', 'prueba_anulada', 'cancelado_cliente', 'reembolso_pendiente'];
        /* Solo las incidencias que SON contingencia. Un NO SHOW (la clienta no
           llegó) es otro caso: va por su propio flujo y NO debe salir en
           Contingencias ni marcar el pedido como "contingencia" (eso pintaba el
           mensaje de «llegó con un defecto» en un no-show). */
        const TIPOS_CTG = ['contingencia', 'contingencia_entrega', 'cancelacion_enojo', 'cambio_punto'];
        const esCtg = (x) => !!x && TIPOS_CTG.indexOf(String(x.tipo || '').toLowerCase()) !== -1;
        const ctgAbierta = {};
        (inc || []).forEach(x => {
            if (!esCtg(x) || !x.order_reference) return;
            if (CTG_CERRADA.indexOf(String(x.estado || '')) !== -1) return;
            ctgAbierta[x.order_reference] = String(x.estado || 'abierta');
        });

        const orders = (ord || []).map(o => {
            const items = (o.items || []).map(i => {
                const p = porInventarioId[i.id] || porInventarioId[Number(i.id)];
                const precio = Number(i.price) || 0;
                return {
                    productId: p ? p.id : null,
                    variantSku: p ? p.variants[0].sku : null,
                    name: i.name || (p ? p.name : 'Producto'),
                    variant: p ? Object.values(p.variants[0].options || {}).join(' / ') : '',
                    sku: p ? p.sku : '',
                    qty: Number(i.qty) || 1,
                    unit_price: precio,
                    unit_final: precio,
                    unit_cost: p ? p.cost_price : 0,
                    icon: p ? (CAT_ICON[p.category] || '🛍️') : '🛍️',
                    category: p ? p.category : 'ropa'
                };
            });
            const subtotal = arr(items).reduce((a, i) => a + i.unit_final * i.qty, 0);
            const estado = ESTADO[o.status] || 'preparacion';
            const enCtg = o.contingencia_activo === true || !!ctgAbierta[o.reference];
            const canal = CANAL[o.delivery_type] || 'punto';
            const destino = stopPorReferencia[o.reference];
            const stop = destino ? porDestino[destino] : null;

            /* ---- HISTORIAL DEL PAQUETE ----
               Todo lo que le pasó, en orden: creación, avisos enviados,
               contingencias, cambios de estado y entrega. */
            const hist = [];
            hist.push({ fecha: o.created_at, icono: '🛒', titulo: 'Pedido creado', detalle: Number(o.total || 0).toFixed(2) });
            const filaDesp = (des || []).find(d => d.order_reference === o.reference);
            if (filaDesp && filaDesp.notas) {
                String(filaDesp.notas).split('\n').forEach(linea => {
                    const t = String(linea || '').trim();
                    if (!t) return;
                    const mf = t.match(/(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/);
                    const fecha = mf ? mf[1] + 'T' + mf[2] + ':00' : null;
                    const limpio = mf ? t.replace(mf[0], '').trim() : t;
                    const ic = (limpio.match(/^[^\w\s]{1,2}/) || [''])[0];
                    hist.push({ fecha, icono: ic || '•', titulo: limpio.replace(/^[^\w\s]{1,2}\s*/, ''), detalle: '' });
                });
            }
            (inc || []).filter(x => x.order_reference === o.reference).forEach(x => {
                const esNoShow = String(x.tipo || '').toLowerCase() === 'no_show';
                hist.push(esNoShow ? {
                    fecha: x.creado_en, icono: '🚫',
                    titulo: 'No show: ' + String(x.motivo || 'no se presentó'),
                    detalle: String(x.estado || ''),
                } : {
                    fecha: x.creado_en, icono: '⚠️',
                    titulo: 'Contingencia: ' + String(x.motivo || ''),
                    detalle: String(x.nivel_propuesto || '') + (x.nivel_aprobado ? ' · aprobado ' + x.nivel_aprobado : '') + ' · ' + String(x.estado || ''),
                });
            });
            /* ---- ¿YA CONFIRMÓ? ----
               Se lee de la bitácora del paquete, de la última línea hacia atrás:
               lo último que dijo la clienta manda. */
            const notasTxt = String((filaDesp && filaDesp.notas) || '');
            const lineas = notasTxt.split('\n').map(x => String(x || '').trim()).filter(Boolean).reverse();
            let confirmado = 'sin', confirmadoEn = null;
            const fechaDeLinea = (ln) => {
                const m = ln.match(/(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/);
                return m ? m[1] + 'T' + m[2] + ':00' : null;
            };
            /* PASADA 1 — lo que contestó la clienta (la respuesta más reciente manda).
               Los recordatorios NO cuentan como respuesta: antes un RECORD-PM escrito
               después del "✅ Confirmo" borraba la confirmación y la clienta desaparecía
               de Confirmados. */
            for (const ln of lineas) {
                if (/CANCELADO/i.test(ln)) { confirmado = 'cancelo'; confirmadoEn = fechaDeLinea(ln); break; }
                if (/REAG-OK/i.test(ln)) { confirmado = 'reagendo'; confirmadoEn = fechaDeLinea(ln); break; }
                if (/NO-PODRA|NO_PODRA|conf_no/i.test(ln)) { confirmado = 'no'; confirmadoEn = fechaDeLinea(ln); break; }
                if (/REPROG/i.test(ln)) { confirmado = 'no'; confirmadoEn = fechaDeLinea(ln); break; }
                if (/RESP-CONF|CONF-SI|\bCONF\b/i.test(ln) && !/CONF-2H|REAG/i.test(ln)) { confirmado = 'si'; confirmadoEn = fechaDeLinea(ln); break; }
            }
            /* PASADA 2 — solo si nunca contestó: ¿se le avisó? */
            if (confirmado === 'sin') {
                for (const ln of lineas) {
                    if (/RECORD|CONF-2H/i.test(ln)) { confirmado = 'avisado'; confirmadoEn = fechaDeLinea(ln); break; }
                }
            }

            const historial = hist.map(x => Object.assign({}, x, { fecha: x.fecha && String(x.fecha).length <= 10 ? x.fecha + 'T12:00:00' : x.fecha }))
                .sort((a2, b2) => new Date(a2.fecha || 0) - new Date(b2.fecha || 0));

            /* Tarjeta: el pedido NO cuenta hasta que Wompi confirma el pago.
               Antes todo caía en "efectivo" y se veía como si fuera a cobrar en la entrega. */
            const pmTxt = String(o.payment_method || '').toLowerCase();
            const psTxt = String(o.payment_status || '').toLowerCase();
            /* Si no hay forma de pago guardada y el pedido quedó en 'pendiente',
               vino de la pasarela: es tarjeta. (Efectivo y transferencia siempre se guardan.) */
            const esTarjeta = /tarjeta|wompi|card|visa|master/.test(pmTxt)
                || !!o.transaction_id
                || psTxt === 'aprobado'
                || (!pmTxt && psTxt === 'pendiente');
            const pagoPendiente = esTarjeta && !/aprobado|pagado|completado/.test(psTxt);

            return {
                id: 'sb-' + o.id,
                reference: o.reference,
                token: o.qr_token || null,
                sb_id: o.id,
                customer_name: o.customer_name || 'Cliente',
                customer_phone: o.customer_phone || '',
                customer_address: o.customer_address || '',
                customer_city: o.customer_city || '',
                customer_dept: null,
                delivery_type: canal,
                channel: canal,
                delivery_fee: Number(o.delivery_fee) || 0,
                agency: canal === 'agencia' ? 'Agencia C807' : null,
                entrega_tipo: canal === 'punto' ? null : (canal === 'agencia' ? 'agencia' : 'fisica'),
                payment_method: esTarjeta ? 'wompi' : (o.payment_method || 'efectivo'),
                payment_status: o.payment_status || 'pendiente',
                items, discount: Number(o.cupon_descuento) || 0,
                subtotal: Math.round(subtotal * 100) / 100,
                total: Number(o.total) || Math.round(subtotal * 100) / 100,
                state: enCtg ? 'contingencia' : (pagoPendiente ? 'espera-pago' : estado),
                prev_state: enCtg ? estado : null,
                contingencia_estado: enCtg ? (ctgAbierta[o.reference] || 'contingencia') : null,
                /* Marca PERMANENTE: la pieza ya se vendió con contingencia.
                   Queda para siempre, aunque el caso esté resuelto. */
                contingencia_marca: (o.contingencia_nivel || Number(o.descuento_contingencia) > 0)
                    ? {
                        nivel: o.contingencia_nivel || 'leve',
                        destino: o.contingencia_destino || null,
                        descuento: Number(o.descuento_contingencia) || 0,
                        antes: Number(o.total_original) || null
                    }
                    : null,
                stop_id: stop ? stop.id : null,
                slot: stop ? stop.slot : null,
                no_show: Number(o.no_show) || 0,
                no_show_at: o.no_show_at || null,
                agendamientos: Number(o.agendamientos) || 0,
                created_at: o.created_at,
                updated_at: o.updated_at || o.created_at,
                cancel_motivo: estado === 'cancelado' ? (o.status === 'vencido' ? 'vencido' : 'otro') : null,
                cancel_quien: estado === 'cancelado' ? 'cliente' : null,
                history: historial,
                cambios: cambiosDeEstado(o.reference),
                confirmado,
                confirmado_en: confirmadoEn,
                _status_real: o.status
            };
        });
        const porReferencia = {};
        orders.forEach(o => { porReferencia[o.reference] = o; });

        /* ---- 4. MOVIMIENTOS: reconstruir la historia para que el stock cuadre ----
           `inventory.stock` ya viene neto de ventas. Para que el panel calcule
           bien (y el ranking tenga datos) se registra:
             entrada inicial = stock actual + unidades vendidas
             salida "Venta"  = una por pedido vendido
           El neto queda exactamente en el stock real. */
        const vendidasPorProducto = {};
        const movimientos = [];
        let mid = 0;

        orders.forEach(o => {
            if (o.state !== 'salio' && o.state !== 'entregado') return;
            o.items.forEach(it => {
                if (!it.productId) return;
                vendidasPorProducto[it.productId] = (vendidasPorProducto[it.productId] || 0) + (it.qty || 0);
                movimientos.push({
                    id: 'sb-v' + (++mid),
                    date: o.created_at || new Date().toISOString(),
                    type: 'salida',
                    qty: it.qty || 1,
                    variantSku: it.variantSku,
                    productId: it.productId,
                    reason: 'Venta',
                    unitCost: it.unit_cost || 0,
                    note: o.reference,
                    ref: o.reference,
                    ubicacion: 'vendido'
                });
            });
        });

        products.forEach(p => {
            const total = (p._stock || 0) + (vendidasPorProducto[p.id] || 0);
            if (total > 0) {
                movimientos.unshift({
                    id: 'sb-mv' + (++mid),
                    date: p._creado || new Date().toISOString(),
                    type: 'entrada',
                    qty: total,
                    variantSku: p.variants[0].sku,
                    productId: p.id,
                    reason: 'Carga inicial desde Supabase',
                    unitCost: p.cost_price,
                    note: 'Stock real + vendido (' + (vendidasPorProducto[p.id] || 0) + ')',
                    ubicacion: 'inventario'
                });
            }
        });

        /* movimientos reales de la tabla (si algún día hay) */
        (mov || []).forEach(m => {
            const p = porInventarioId[m.inventory_id];
            if (!p) return;
            const tipo = String(m.tipo || '').toLowerCase();
            movimientos.push({
                id: 'sb-mvx' + (++mid),
                date: m.creado_en || new Date().toISOString(),
                type: (tipo.indexOf('entrada') === 0 || tipo === 'reabastecimiento') ? 'entrada' : 'salida',
                qty: Math.abs(Number(m.cantidad) || 0),
                variantSku: p.variants[0].sku,
                productId: p.id,
                reason: m.motivo || 'Movimiento',
                unitCost: Number(m.costo_unitario) || p.cost_price,
                note: m.order_reference || '',
                ubicacion: 'inventario'
            });
        });

        const movements = movimientos;

        /* ---- 5. CONTINGENCIAS ← incidencias_entrega ---- */
        const ESTADO_CTG = { abierta: 'administrativa', en_proceso: 'administrativa', esperando_cliente: 'esperando_cliente', resuelto: 'resuelta', resuelta: 'resuelta', cerrada: 'resuelta' };
        const contingencias = (inc || []).filter(esCtg).map(x => {
            const o = porReferencia[x.order_reference] || null;
            const item = o && o.items[0] ? o.items[0] : null;
            const est = ESTADO_CTG[String(x.estado || '').toLowerCase()] || 'administrativa';
            return {
                id: 'sb-ctg-' + x.id,
                sb_id: x.id,
                order_id: o ? o.id : null,
                reference: x.order_reference,
                productId: item ? item.productId : null,
                name: item ? item.name : '—',
                variant: item ? item.variant : '',
                variantSku: item ? item.variantSku : null,
                categoria: item ? item.category : null,
                qty: item ? item.qty : 1,
                causa: 'otros',
                severidad: 'moderado',
                destino: x.reembolso_monto ? 'devolucion' : 'liquidacion',
                accion_cliente: x.cupon_codigo ? 'descuento' : 'ninguna',
                ofrecido: x.cupon_codigo ? 'descuento' : null,
                respuesta: x.respuesta_cliente || null,
                cupon: x.cupon_codigo ? { codigo: x.cupon_codigo, pct: x.cupon_descuento } : null,
                foto: null,
                nota: [x.tipo, x.motivo, x.detalle].filter(Boolean).join(' · '),
                descripcion: x.detalle || '',
                reportado_por: x.aprobado_por || 'Sistema',
                reportado_en: x.creado_en,
                estado: est,
                plazo: null,
                oferta: {
                    descuento_pct: x.cupon_descuento || 0,
                    credito_pct: 0,
                    reponer: false,
                    nueva_fecha: null,
                    aplica_como: x.cupon_codigo ? 'cupon' : 'cobro',
                    valor_linea: item ? item.unit_final * item.qty : 0,
                    qty: 1,
                    monto_descuento: 0,
                    monto_credito: Number(x.reembolso_monto) || 0
                },
                resolucion: est === 'resuelta' ? {
                    tipo: x.reembolso_monto ? 'cancelacion' : 'otro',
                    resuelto_en: x.resuelto_en,
                    por: x.aprobado_por || 'Sistema',
                    nota: [x.opcion_cliente, x.respuesta_cliente, x.motivo].filter(Boolean).join(' · '),
                    monto: Number(x.reembolso_monto) || 0
                } : null,
                _real: true
            };
        });

        /* ---- 6. CUPONES / REEMBOLSOS / PROVEEDORES / USUARIOS / CONFIG ---- */
        const cupones = (cup || []).map(c => ({
            codigo: c.codigo, pct: Number(c.valor) || 0, tipo: c.tipo,
            creado_en: c.creado_en, expira: c.expira_en, usado: !!c.usado_en,
            cliente: c.cliente_telefono || c.cliente_email || null,
            origen: c.origen || 'contingencia', activo: c.activo !== false
        }));

        const devoluciones = (ree || []).map(r => ({
            id: 'sb-re-' + r.id, reference: r.order_reference, monto: Number(r.monto) || 0,
            motivo: r.motivo, metodo: r.metodo, estado: r.estado,
            creado_en: r.creado_en, pagado_en: r.pagado_en, notas: r.notas
        }));

        const proveedores = (prov || []).map(p => ({
            id: 'sb-prov-' + p.id, nombre: p.nombre, contacto: p.contacto,
            telefono: p.telefono, email: p.email, instagram: p.instagram,
            terminos: p.terminos, notas: p.notas, creado_en: p.creado_en
        }));

        const usuarios = (prof || []).map(u => ({
            id: 'sb-u-' + u.id, nombre: u.name, correo: u.email, telefono: u.phone,
            ciudad: u.city, rol: u.is_admin ? 'admin' : 'cliente',
            permisos: u.is_admin ? ['todo'] : []
        }));

        const config = {};
        (cfg || []).forEach(c => { config[c.clave] = c.valor; });

        /* ---- 7. VENTAS registradas (tabla ventas) ----
           Llevan cliente, pago y fecha de entrega: si el pedido se borra, esta
           fila es el único rastro que queda de la venta. */
        const ventasTabla = (ven || []).map(v => ({
            reference: v.order_reference, fecha: v.fecha_compra,
            fecha_entrega: v.fecha_entrega, cliente: v.cliente, telefono: v.telefono,
            pago: v.metodo_pago, punto: v.punto_entrega,
            total: Number(v.total_bruto) || 0, costo: Number(v.costo_productos) || 0,
            utilidad: Number(v.utilidad_neta) || 0, items: v.items
        }));

        return { products, movements, orders, stops, contingencias, cupones, reembolsos: devoluciones, proveedores, usuarios, config, ventasTabla };
    }
};

window.REAL = REAL;
