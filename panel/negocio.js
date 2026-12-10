/* ============================================================
   NEGOCIO — Clientes, Proveedores y Administración general
   ------------------------------------------------------------
   Tres módulos nuevos de la muestra:
     · Clientes      → ficha, DUI bloqueado, cambio con autorización
     · Proveedores   → quién surte qué, plazos y compras
     · Administración→ general (estilo, negocio), usuarios y asesores
   Nada de esto toca la tienda real: vive en localStorage.
   ============================================================ */
(function () {
    'use strict';

    const gid = id => document.getElementById(id);
    const plata = n => '$' + Number(n || 0).toFixed(2);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const fmtFecha = iso => {
        if (!iso) return '—';
        const d = new Date(iso);
        return d.toLocaleDateString('es-SV', { day: '2-digit', month: 'short', year: 'numeric' });
    };
    const fmtFechaHora = iso => {
        if (!iso) return '—';
        const d = new Date(iso);
        return d.toLocaleDateString('es-SV', { day: '2-digit', month: 'short' }) + ' · ' +
            d.toLocaleTimeString('es-SV', { hour: '2-digit', minute: '2-digit' });
    };
    const slug = s => String(s || '').toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '');

    const CLI_KEY = 'muestra_clientes_v2';
    const PROV_KEY = 'muestra_proveedores_v1';
    const USR_KEY = 'muestra_usuarios_v1';
    const AJU_KEY = 'muestra_ajustes_v1';
    const SOL_KEY = 'muestra_solicitudes_v1';

    /* ============================================================
       1. CATÁLOGOS
       ============================================================ */
    const FUNCIONES = [
        { k: 'cotizar', label: 'Cotizar', icon: '🧮' },
        { k: 'cobrar', label: 'Cobrar', icon: '💵' },
        { k: 'entregar', label: 'Entregar en punto', icon: '📦' },
        { k: 'inventario', label: 'Ver inventario', icon: '🗃️' },
        { k: 'descuentos', label: 'Aplicar descuentos', icon: '🏷️' },
        { k: 'contingencia', label: 'Reportar contingencia', icon: '⚠️' },
        { k: 'devoluciones', label: 'Recibir devoluciones', icon: '↩️' },
        { k: 'clientes', label: 'Ver datos de clientes', icon: '👥' }
    ];

    const PERMISOS = [
        { k: 'product.edit', label: 'Editar productos' },
        { k: 'product.delete', label: 'Eliminar productos' },
        { k: 'movement.create', label: 'Entradas / salidas' },
        { k: 'order.advance', label: 'Avanzar pedidos' },
        { k: 'clients.view', label: 'Ver clientes' },
        { k: 'clients.unlock', label: 'Desbloquear datos' },
        { k: 'users.manage', label: 'Gestionar usuarios' },
        { k: 'settings.edit', label: 'Cambiar ajustes' }
    ];

    const ROL_LABEL = { admin: 'Administrador', vendedor: 'Vendedor', asesor: 'Asesor de venta', contador: 'Contabilidad' };

    const ESTILOS = [
        { k: 'coral', label: 'Coral', accent: '#ff9686', dark: '#e07a6a', soft: '#fff1ee' },
        { k: 'azul', label: 'Azul', accent: '#6b9ce8', dark: '#4a7fd0', soft: '#eef4fd' },
        { k: 'verde', label: 'Verde', accent: '#5fbf8f', dark: '#43a173', soft: '#eafaf1' },
        { k: 'violeta', label: 'Violeta', accent: '#a48ae0', dark: '#8468c8', soft: '#f3effc' },
        { k: 'arena', label: 'Arena', accent: '#c9a97a', dark: '#ac8a5b', soft: '#faf5ec' }
    ];

    /* ============================================================
       2. SEMILLAS
       ============================================================ */
    function duiFalso(seed) {
        const s = String(seed || '12345678');
        const n = (parseInt(s.slice(-8), 10) || 12345678);
        const cuerpo = String(10000000 + (n % 89999999)).slice(0, 8);
        const dv = (parseInt(cuerpo.slice(-2), 10) % 9) + 1;
        return cuerpo + '-' + dv;
    }

    function buildClientes() {
        const mapa = new Map();

        (Store.orders || []).forEach(o => {
            const tel = o.customer_phone || ('7' + Math.abs(hash(o.customer_name)) % 9000000);
            if (!mapa.has(tel)) {
                const nombre = o.customer_name || 'Cliente';
                mapa.set(tel, {
                    id: 'cli-' + tel,
                    nombre: nombre,
                    email: slug(nombre) + '@correo.com',
                    telefono: tel,
                    dui: duiFalso(tel),
                    nacimiento: null,
                    ciudad: o.customer_city || 'San Salvador',
                    depto: o.customer_dept || 'San Salvador',
                    direccion: o.customer_address || '',
                    creado: o.created_at || new Date().toISOString(),
                    estado: 'activo',
                    notas: '',
                    whatsapp: true,
                    correo: true,
                    pedidos: 0,
                    gastado: 0,
                    ultima: null,
                    bloqueado: false
                });
            }
            const c = mapa.get(tel);
            c.pedidos++;
            c.gastado = Math.round((c.gastado + (o.total || 0)) * 100) / 100;
            const f = o.created_at || o.updated_at;
            if (f && (!c.ultima || f > c.ultima)) c.ultima = f;
        });

        const lista = [...mapa.values()];

        /* Un par de casos que no salen de pedidos, para que la lista no sea plana */
        lista.push({
            id: 'cli-77881234', nombre: 'Karla Patricia Molina', email: 'karla.molina@correo.com',
            telefono: '77881234', dui: duiFalso('77881234'), nacimiento: '1995-04-18',
            ciudad: 'Santa Tecla', depto: 'La Libertad', direccion: 'Col. Utila, pasaje 4 #12',
            creado: '2026-08-02T15:10:00.000Z', estado: 'activo', notas: 'Pidió talla M en blusas. Prefiere pago contra entrega.',
            whatsapp: true, correo: true, pedidos: 0, gastado: 0, ultima: null, bloqueado: false
        });
        lista.push({
            id: 'cli-70123456', nombre: 'Rodrigo Alfonso Peña', email: 'rpena@correo.com',
            telefono: '70123456', dui: duiFalso('70123456'), nacimiento: '1988-11-02',
            ciudad: 'Soyapango', depto: 'San Salvador', direccion: '',
            creado: '2026-03-11T09:40:00.000Z', estado: 'inactivo',
            notas: 'Reclamo por un pedido de julio: la talla no correspondía. Se le devolvió el dinero.',
            whatsapp: false, correo: true, pedidos: 0, gastado: 0, ultima: null, bloqueado: true
        });

        return lista;
    }

    function hash(str) {
        let h = 0;
        for (let i = 0; i < String(str).length; i++) h = (h * 31 + String(str).charCodeAt(i)) | 0;
        return h;
    }

    function buildProveedores() {
        return [
            {
                id: 'prov-01', nombre: 'Textiles San Miguel', rubro: 'Ropa', contacto: 'Alba Ruth Cruz',
                telefono: '2604-1122', email: 'ventas@textilessm.com', ciudad: 'San Miguel',
                plazo: 12, condiciones: '30 días · pedido mínimo $400', ultima: '2026-11-04',
                trimestre: 4260, estado: 'activo', entrega: 'Transporte propio',
                notas: 'Es la más cumplida. Si se pide antes del martes, llega el viernes.'
            },
            {
                id: 'prov-02', nombre: 'Cueros del Centro', rubro: 'Calzado', contacto: 'Marvin Orellana',
                telefono: '2225-9081', email: 'pedidos@cuerosdelcentro.com', ciudad: 'San Salvador',
                plazo: 18, condiciones: '50% anticipo · saldo contra entrega', ultima: '2026-10-21',
                trimestre: 3180, estado: 'activo', entrega: 'Retiro en bodega',
                notas: 'Los talles 35 y 36 vienen cortos. Confirmar por escrito antes de pagar.'
            },
            {
                id: 'prov-03', nombre: 'Distribuidora Belleza SV', rubro: 'Skincare y maquillaje', contacto: 'Gabriela Escobar',
                telefono: '2270-3344', email: 'gabriela@bellezasv.com', ciudad: 'Antiguo Cuscatlán',
                plazo: 7, condiciones: 'Contado · 6% de descuento', ultima: '2026-11-18',
                trimestre: 1975, estado: 'activo', entrega: 'Moto propia',
                notas: 'Exige rotación: no acepta producto con menos de 12 meses de vida.'
            },
            {
                id: 'prov-04', nombre: 'Importadora Pacífico', rubro: 'Accesorios', contacto: 'Jorge Salazar',
                telefono: '2511-7788', email: 'jsalazar@ipacifico.com', ciudad: 'La Libertad',
                plazo: 25, condiciones: '45 días · FOB', ultima: '2026-09-30',
                trimestre: 2450, estado: 'activo', entrega: 'Contenedor',
                notas: 'Buen precio, pero el pedido se atrasa cuando cae aduana.'
            },
            {
                id: 'prov-05', nombre: 'Confecciones La Unión', rubro: 'Ropa', contacto: 'Sandra Mejía',
                telefono: '2604-5566', email: 'sandra@confeccioneslau.com', ciudad: 'La Unión',
                plazo: 20, condiciones: '60 días', ultima: '2026-06-14',
                trimestre: 0, estado: 'pausado', entrega: 'Encomienda',
                notas: 'Se pausó por dos entregas con costura abierta. Reactivar solo con muestra previa.'
            },
            {
                id: 'prov-06', nombre: 'Química Dermatológica CR', rubro: 'Skincare', contacto: 'Dr. Iván Rojas',
                telefono: '2200-1155', email: 'ivan.rojas@quimicaderm.com', ciudad: 'San José, CR',
                plazo: 30, condiciones: 'Prepago · factura electrónica', ultima: '2026-11-08',
                trimestre: 1320, estado: 'activo', entrega: 'Courier internacional',
                notas: 'Único que trae los activos de vitamina C. Lote mínimo 24 unidades.'
            }
        ];
    }

    function buildUsuarios() {
        return [
            {
                id: 'usr-01', nombre: 'Cindy (dueña)', email: 'producktive.sv@hotmail.com', rol: 'admin',
                estado: 'activo', ultimo: '2026-11-24T22:40:00.000Z',
                permisos: PERMISOS.map(p => p.k), asesor: null, mfa: true
            },
            {
                id: 'usr-02', nombre: 'Fátima Reyes', email: 'fatima.reyes@producktive.com', rol: 'vendedor',
                estado: 'activo', ultimo: '2026-11-24T20:15:00.000Z',
                permisos: ['movement.create', 'order.advance', 'clients.view'], asesor: 'AS-02', mfa: false
            },
            {
                id: 'usr-03', nombre: 'Kevin Alvarado', email: 'kevin.alvarado@producktive.com', rol: 'asesor',
                estado: 'activo', ultimo: '2026-11-23T16:05:00.000Z',
                permisos: ['clients.view'], asesor: 'AS-01', mfa: false
            },
            {
                id: 'usr-04', nombre: 'Marisol Vega', email: 'marisol.vega@producktive.com', rol: 'asesor',
                estado: 'activo', ultimo: '2026-11-22T18:30:00.000Z',
                permisos: ['clients.view'], asesor: 'AS-03', mfa: false
            },
            {
                id: 'usr-05', nombre: 'Contabilidad Baratuss', email: 'contabilidad@producktive.com', rol: 'contador',
                estado: 'activo', ultimo: '2026-11-20T14:00:00.000Z',
                permisos: [], asesor: null, mfa: true
            },
            {
                id: 'usr-06', nombre: 'Brenda Sorto', email: 'brenda.sorto@producktive.com', rol: 'asesor',
                estado: 'suspendido', ultimo: '2026-09-02T11:20:00.000Z',
                permisos: [], asesor: 'AS-04', mfa: false
            }
        ];
    }

    function buildAsesores() {
        return [
            {
                id: 'AS-01', nombre: 'Kevin Alvarado', telefono: '7412-8890',
                punto: 'Punto Baratuss · Centro', turno: '9:00 – 17:00',
                comision: 3, meta: 1500, ventas: 1180, pedidos: 34, estado: 'activo',
                funciones: ['cotizar', 'cobrar', 'entregar', 'inventario', 'clientes'],
                desde: '2026-02-10'
            },
            {
                id: 'AS-02', nombre: 'Fátima Reyes', telefono: '7011-4420',
                punto: 'Punto Baratuss · Metro', turno: '12:00 – 20:00',
                comision: 4, meta: 2000, ventas: 2140, pedidos: 51, estado: 'activo',
                funciones: ['cotizar', 'cobrar', 'entregar', 'inventario', 'descuentos', 'contingencia', 'devoluciones', 'clientes'],
                desde: '2025-08-04'
            },
            {
                id: 'AS-03', nombre: 'Marisol Vega', telefono: '7788-1155',
                punto: 'Domicilio · zona Santa Tecla', turno: '10:00 – 18:00',
                comision: 5, meta: 1200, ventas: 890, pedidos: 26, estado: 'activo',
                funciones: ['cotizar', 'cobrar', 'entregar', 'inventario'],
                desde: '2026-05-19'
            },
            {
                id: 'AS-04', nombre: 'Brenda Sorto', telefono: '7055-9931',
                punto: 'Punto Baratuss · Centro', turno: '—',
                comision: 3, meta: 1500, ventas: 0, pedidos: 0, estado: 'suspendido',
                funciones: [], desde: '2025-11-02'
            }
        ];
    }

    function buildAjustes() {
        return {
            negocio: {
                nombre: 'Baratuss', eslogan: 'Ropa, calzado y belleza',
                nit: '0614-190278-101-2', telefono: '7888-2323',
                correo: 'producktive.sv@hotmail.com', direccion: 'Calle Arce #412, San Salvador'
            },
            estilo: { acento: 'coral', densidad: 'comoda', radio: 14 },
            operacion: {
                iva: 16.955, comision: 4, cupoBloque: 3,
                horasContingencia: 24, diasCredito: 90, descuentoMax: 15
            }
        };
    }

    /* ============================================================
       3. PERSISTENCIA
       ============================================================ */
    function leer(key, fallback) {
        try {
            const raw = localStorage.getItem(key);
            return raw ? JSON.parse(raw) : null;
        } catch (e) { return null; }
    }
    function guardar(key, valor) {
        try { localStorage.setItem(key, JSON.stringify(valor)); } catch (e) { }
    }

    const N = {
        clientes: [], proveedores: [], usuarios: [], asesores: [], solicitudes: [], ajustes: null,
        sel: {}, cliFiltro: { q: '', estado: '', solo: '' }, provFiltro: { q: '' },

        init() {
            /* EN MODO REAL los clientes son SOLO los de la base. Nunca se lee
               la caché de ejemplo: si no, los nombres de mentira volvían a
               aparecer encima de los reales. */
            const esReal = (typeof REAL !== 'undefined' && REAL.modo && REAL.modo() === 'real');
            if (esReal) {
                this.clientes = [];
                try { localStorage.removeItem(CLI_KEY); } catch (e) { }
            } else {
                const guardados = leer(CLI_KEY, null);
                this.clientes = (guardados && guardados.length > 2) ? guardados : [];
                if (!this.clientes.length) setTimeout(() => this.reconstruirClientes(), 260);
            }
            this.proveedores = leer(PROV_KEY, null) || buildProveedores();
            this.usuarios = leer(USR_KEY, null) || buildUsuarios();
            this.asesores = leer(USR_KEY + '_as', null) || buildAsesores();
            this.solicitudes = leer(SOL_KEY, null) || [];
            this.ajustes = Object.assign(buildAjustes(), leer(AJU_KEY, null) || {});
            this.ajustes.negocio = Object.assign(buildAjustes().negocio, this.ajustes.negocio || {});
            this.ajustes.estilo = Object.assign(buildAjustes().estilo, this.ajustes.estilo || {});
            this.ajustes.operacion = Object.assign(buildAjustes().operacion, this.ajustes.operacion || {});
            guardar(CLI_KEY, this.clientes);
            guardar(PROV_KEY, this.proveedores);
            guardar(USR_KEY, this.usuarios);
            guardar(USR_KEY + '_as', this.asesores);
            guardar(AJU_KEY, this.ajustes);
            aplanar();
        },

        reconstruirClientes() {
            /* En modo real los clientes llegan de la base (REAL): no se
               inventan ni se rearman desde los pedidos de ejemplo. */
            if (typeof REAL !== 'undefined' && REAL.modo && REAL.modo() === 'real') { this.clientes = []; return; }
            if ((!Store.orders || !Store.orders.length) && (this._reintentos = (this._reintentos || 0) + 1) < 20) {
                setTimeout(() => this.reconstruirClientes(), 250);
                return;
            }
            this.clientes = buildClientes();
            guardar(CLI_KEY, this.clientes);
            if (typeof renderClientes === 'function' && typeof VIEW !== 'undefined' && VIEW === 'clientes') renderClientes();
        },

        guardarTodo() {
            guardar(CLI_KEY, this.clientes);
            guardar(PROV_KEY, this.proveedores);
            guardar(USR_KEY, this.usuarios);
            guardar(USR_KEY + '_as', this.asesores);
            guardar(SOL_KEY, this.solicitudes);
            guardar(AJU_KEY, this.ajustes);
        },

        cliente(id) { return this.clientes.find(c => c.id === id) || null; },
        proveedor(id) { return this.proveedores.find(p => p.id === id) || null; },
        usuario(id) { return this.usuarios.find(u => u.id === id) || null; },
        asesor(id) { return this.asesores.find(a => a.id === id) || null; },
        solicitud(id) { return this.solicitudes.find(s => s.id === id) || null; },

        solicitudDe(clienteId) {
            return this.solicitudes.find(s => s.cliente === clienteId && s.estado === 'pendiente') || null;
        },

        kpisClientes() {
            const total = this.clientes.length;
            const conCompras = this.clientes.filter(c => c.pedidos > 0).length;
            const gastado = arr(this.clientes).reduce((a, c) => a + c.gastado, 0);
            const reincidentes = this.clientes.filter(c => c.pedidos > 1).length;
            const corte = Date.now() - 30 * 86400e3;
            const nuevos = this.clientes.filter(c => c.creado && new Date(c.creado).getTime() > corte).length;
            return {
                total, conCompras, reincidentes, nuevos,
                ticket: conCompras ? gastado / arr(this.clientes).reduce((a, c) => a + c.pedidos, 0) : 0,
                gastado
            };
        },

        kpisProveedores() {
            const activos = this.proveedores.filter(p => p.estado === 'activo');
            const plazo = activos.length ? arr(activos).reduce((a, p) => a + p.plazo, 0) / activos.length : 0;
            const trimestre = arr(this.proveedores).reduce((a, p) => a + (p.trimestre || 0), 0);
            return { activos: activos.length, total: this.proveedores.length, plazo, trimestre, pausados: this.proveedores.filter(p => p.estado !== 'activo').length };
        },

        validarCambio(campos) {
            const errores = [];
            if (campos.dui != null && campos.dui !== '') {
                if (!/^\d{8}-\d$/.test(campos.dui.trim())) errores.push('El DUI debe tener el formato 00000000-0');
            }
            if (campos.email != null && campos.email !== '') {
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(campos.email.trim())) errores.push('El correo no parece válido');
            }
            if (campos.telefono != null && campos.telefono !== '') {
                const t = campos.telefono.replace(/\D/g, '');
                if (t.length !== 8) errores.push('El teléfono debe tener 8 dígitos');
            }
            return errores;
        },

        crearSolicitud(clienteId, campos, motivo) {
            const c = this.cliente(clienteId);
            if (!c) return { ok: false, error: 'Cliente no encontrado' };
            if (!motivo || !motivo.trim()) return { ok: false, error: 'Escribí el motivo del cambio' };
            const errores = this.validarCambio(campos);
            if (errores.length) return { ok: false, error: errores[0] };
            if (this.solicitudDe(clienteId)) return { ok: false, error: 'Ya hay una solicitud pendiente para este cliente' };

            const codigo = 'AUT-' + Math.random().toString(36).slice(2, 7).toUpperCase();
            const s = {
                id: 'sol-' + Date.now().toString(36),
                cliente: clienteId,
                nombre: c.nombre,
                email: c.email,
                campos: Object.assign({}, campos),
                antes: { dui: c.dui, email: c.email, telefono: c.telefono },
                motivo: motivo.trim(),
                estado: 'pendiente',
                codigo: codigo,
                creada: new Date().toISOString(),
                expira: new Date(Date.now() + 48 * 3600e3).toISOString(),
                por: (Store.session && Store.session.name) || 'Administrador'
            };
            this.solicitudes.unshift(s);
            this.guardarTodo();
            return { ok: true, solicitud: s };
        },

        autorizarSolicitud(id) {
            const s = this.solicitud(id);
            if (!s || s.estado !== 'pendiente') return { ok: false, error: 'Esa solicitud ya no está pendiente' };
            const c = this.cliente(s.cliente);
            if (!c) return { ok: false, error: 'Cliente no encontrado' };

            Object.keys(s.campos).forEach(k => {
                const v = s.campos[k];
                if (v != null && String(v).trim() !== '') c[k] = String(v).trim();
            });
            c.auditoria = c.auditoria || [];
            c.auditoria.unshift({
                fecha: new Date().toISOString(),
                por: 'Cliente (autorizó)',
                accion: 'Cambio de datos bloqueados',
                detalle: 'Código ' + s.codigo + ' · motivo: ' + s.motivo
            });

            s.estado = 'autorizada';
            s.resuelta = new Date().toISOString();
            this.guardarTodo();
            return { ok: true, solicitud: s, cliente: c };
        },

        rechazarSolicitud(id) {
            const s = this.solicitud(id);
            if (!s) return { ok: false, error: 'Solicitud no encontrada' };
            s.estado = 'rechazada';
            s.resuelta = new Date().toISOString();
            this.guardarTodo();
            return { ok: true, solicitud: s };
        },

        aplicarEstilo() {
            const e = this.ajustes.estilo || {};
            const paleta = ESTILOS.find(x => x.k === e.acento) || ESTILOS[0];
            const root = document.documentElement;
            root.style.setProperty('--accent', paleta.accent);
            root.style.setProperty('--accent-dark', paleta.dark);
            root.style.setProperty('--accent-soft', paleta.soft);
            root.style.setProperty('--radius', (Number(e.radio) || 14) + 'px');
            root.classList.toggle('densidad--compacta', e.densidad === 'compacta');
        }
    };

    window.Negocio = N;

    /* ============================================================
       4. MODAL GENÉRICO
       ============================================================ */
    function abrirModal(titulo, sub, cuerpo, botones, clase) {
        const m = gid('ngModal');
        gid('ngTitulo').textContent = titulo;
        gid('ngSub').textContent = sub || '';
        gid('ngBody').innerHTML = cuerpo;
        gid('ngFoot').innerHTML = botones || '';
        const box = m.querySelector('.modal');
        box.className = 'modal modal--wide' + (clase ? ' ' + clase : '');
        m.classList.add('overlay--on');
        return m;
    }
    function cerrarModal() {
        gid('ngModal').classList.remove('overlay--on');
    }
    window.ngCerrar = cerrarModal;

    function avisar(txt) {
        if (typeof toast === 'function') toast(txt);
    }

    /* ============================================================
       5. CLIENTES
       ============================================================ */
    function enmascararDui() { return '••••••••–•'; }

    function renderClientes() {
        const k = N.kpisClientes();
        gid('cliKpis').innerHTML = `
            <div class="kpi"><div class="kpi__label">Clientes</div><div class="kpi__value">${k.total}</div><div class="kpi__sub">${k.conCompras} con compras</div></div>
            <div class="kpi kpi--good"><div class="kpi__label">Nuevos este mes</div><div class="kpi__value">${k.nuevos}</div><div class="kpi__sub">${k.reincidentes} reincidentes</div></div>
            <div class="kpi"><div class="kpi__label">Ticket promedio</div><div class="kpi__value">${plata(k.ticket)}</div><div class="kpi__sub">${plata(k.gastado)} en total</div></div>
            <div class="kpi kpi--warn"><div class="kpi__label">Cambios pendientes</div><div class="kpi__value">${N.solicitudes.filter(s => s.estado === 'pendiente').length}</div><div class="kpi__sub">esperando al cliente</div></div>`;

        const pend = N.solicitudes.filter(s => s.estado === 'pendiente');
        const aviso = gid('cliAviso');
        if (aviso) {
            if (pend.length) {
                aviso.style.display = '';
                aviso.innerHTML = `✉️ <b>${pend.length}</b> cambio${pend.length > 1 ? 's' : ''} de datos bloqueados esperando autorización del cliente.
                    <button class="btn btn--ghost btn--xs" id="btnVerSolicitudes">Ver solicitudes</button>`;
                const b = gid('btnVerSolicitudes');
                if (b) b.onclick = () => verSolicitudes();
            } else {
                aviso.style.display = 'none';
            }
        }

        const f = N.cliFiltro;
        let lista = N.clientes.slice();
        if (f.q) {
            /* Busca por nombre, correo, DUI, teléfono o ciudad.
               Los números se comparan SIN guiones y SIN el 503, así «7652-7809»,
               «76527809» y «+503 7652 7809» encuentran a la misma persona. */
            const sinFormato = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9áéíóúñü]/g, '');
            const soloDig = (s) => String(s == null ? '' : s).replace(/\D+/g, '').replace(/^0+/, '');
            const qDig = soloDig(f.q);
            const qTxt = sinFormato(f.q);
            lista = lista.filter(c => {
                const texto = sinFormato([c.nombre, c.email, c.dui, c.telefono, c.ciudad, c.depto, c.referencia]
                    .filter(Boolean).join(' '));
                if (qTxt && texto.includes(qTxt)) return true;
                if (qDig.length >= 3) {
                    const nums = soloDig([c.telefono, c.dui, c.codigo_referido].filter(Boolean).join(' '));
                    if (nums.includes(qDig)) return true;
                    /* teléfono guardado con 503 adelante */
                    if (nums.replace(/^503/, '').includes(qDig)) return true;
                }
                return false;
            });
        }
        if (f.estado) lista = lista.filter(c => c.estado === f.estado);
        if (f.solo === 'con') lista = lista.filter(c => c.pedidos > 0);
        if (f.solo === 'sin') lista = lista.filter(c => c.pedidos === 0);
        if (f.solo === 'bloq') lista = lista.filter(c => c.bloqueado);

        lista.sort((a, b) => (b.gastado || 0) - (a.gastado || 0));

        gid('cliCount').textContent = lista.length + ' de ' + N.clientes.length + ' clientes';

        gid('cliBody').innerHTML = lista.map(c => {
            const sol = N.solicitudDe(c.id);
            return `<tr class="row-cli" data-cli="${c.id}">
                <td><b>${esc(c.nombre)}</b>${c.bloqueado ? ' <span class="lock-chip">🔒 bloqueado</span>' : ''}
                    <div class="ng-mini">${esc(c.ciudad || '')} · cliente desde ${fmtFecha(c.creado)}</div></td>
                <td>${esc(c.email)}<div class="ng-mini">${esc(c.telefono)}</div></td>
                <td><span class="locked">🔒 ${enmascararDui()}</span></td>
                <td class="num">${c.pedidos || '—'}</td>
                <td class="num">${c.gastado ? plata(c.gastado) : '—'}</td>
                <td>${c.ultima ? fmtFecha(c.ultima) : '—'}</td>
                <td>${sol ? '<span class="ng-badge ng-badge--wait">✉ esperando</span>'
                    : c.estado === 'activo' ? '<span class="ng-badge ng-badge--ok">Activo</span>'
                        : '<span class="ng-badge">Inactivo</span>'}</td>
                <td style="text-align:right;"><button class="btn btn--ghost btn--xs" data-cli-open="${c.id}">Ver ficha</button></td>
            </tr>`;
        }).join('') || '<tr><td colspan="8" class="ng-vacio">No hay clientes con esos filtros.</td></tr>';

        if (gid('cliCards')) {
            gid('cliCards').innerHTML = lista.map(c => {
                const sol = N.solicitudDe(c.id);
                return `<div class="ord-card" data-cli-open="${c.id}">
                    <div class="ord-card__top">
                        <span class="ng-badge ${c.estado === 'activo' ? 'ng-badge--ok' : ''}">${c.estado === 'activo' ? 'Activo' : 'Inactivo'}</span>
                        <span class="ord-card__total">${c.gastado ? plata(c.gastado) : '$0.00'}</span>
                    </div>
                    <div class="ord-card__name">${esc(c.nombre)}</div>
                    <div class="ord-card__meta">${esc(c.email)} · ${esc(c.telefono)}</div>
                    <div class="ord-card__meta">🔒 DUI oculto · ${c.pedidos} pedido${c.pedidos === 1 ? '' : 's'}</div>
                    ${sol ? '<div class="ord-card__meta">✉ Cambio esperando autorización</div>' : ''}
                    <button class="ord-card__btn" data-cli-open="${c.id}">Ver ficha</button>
                </div>`;
            }).join('');
        }
    }

    function abrirCliente(id) {
        const c = N.cliente(id);
        if (!c) return;
        const sol = N.solicitudDe(c.id);
        const pedidos = (Store.orders || []).filter(o => o.customer_phone === c.telefono).slice(0, 5);
        const puedeDesbloquear = typeof Store.can === 'function' ? Store.can('order.advance') : true;

        const cuerpo = `
            <div class="ng-ficha">
                <div class="ng-ficha__head">
                    <div class="ng-avatar">${esc((c.nombre || '?').slice(0, 1))}</div>
                    <div>
                        <div class="ng-ficha__name">${esc(c.nombre)}</div>
                        <div class="ng-mini">${esc(c.ciudad)} · ${c.pedidos} pedidos · ${plata(c.gastado)}</div>
                    </div>
                    <div class="ng-ficha__flags">
                        ${c.bloqueado ? '<span class="lock-chip">🔒 cuenta bloqueada</span>' : ''}
                        ${sol ? '<span class="ng-badge ng-badge--wait">✉ cambio pendiente</span>' : ''}
                    </div>
                </div>

                <div class="ng-grid2">
                    <div class="ng-dato"><span>Correo</span><b>${esc(c.email)}</b></div>
                    <div class="ng-dato"><span>Teléfono</span><b>${esc(c.telefono)}</b></div>
                    <div class="ng-dato ng-dato--locked"><span>DUI <i>🔒 bloqueado</i></span><b>${enmascararDui()}</b></div>
                    <div class="ng-dato ng-dato--locked"><span>Contraseña <i>🔒 no visible</i></span><b>••••••••</b></div>
                    <div class="ng-dato"><span>Ciudad</span><b>${esc(c.ciudad)} · ${esc(c.depto)}</b></div>
                    <div class="ng-dato"><span>Dirección</span><b>${esc(c.direccion || '—')}</b></div>
                    <div class="ng-dato"><span>Cliente desde</span><b>${fmtFecha(c.creado)}</b></div>
                    <div class="ng-dato"><span>Última compra</span><b>${c.ultima ? fmtFecha(c.ultima) : '—'}</b></div>
                </div>

                <div class="ng-nota">
                    <div class="ng-nota__t">Notas internas</div>
                    <textarea id="ngCliNotas" rows="2" placeholder="Algo que convenga recordar de este cliente…">${esc(c.notas || '')}</textarea>
                </div>

                <div class="ng-nota">
                    <div class="ng-nota__t">Pedidos recientes</div>
                    ${pedidos.length ? `<table class="tbl tbl--mini"><thead><tr><th>Pedido</th><th>Fecha</th><th>Estado</th><th class="num">Total</th></tr></thead><tbody>
                        ${pedidos.map(o => `<tr><td>${esc(o.reference)}</td><td>${fmtFecha(o.created_at)}</td><td>${esc(o.state)}</td><td class="num">${plata(o.total)}</td></tr>`).join('')}
                    </tbody></table>` : '<div class="ng-mini">Todavía no tiene pedidos.</div>'}
                </div>

                ${c.auditoria && c.auditoria.length ? `<div class="ng-nota">
                    <div class="ng-nota__t">Bitácora de datos sensibles</div>
                    ${c.auditoria.slice(0, 4).map(a => `<div class="ng-audit"><b>${esc(a.accion)}</b> · ${fmtFechaHora(a.fecha)} · ${esc(a.por)}<div class="ng-mini">${esc(a.detalle || '')}</div></div>`).join('')}
                </div>` : ''}

                ${sol ? `<div class="ng-alerta">
                    <b>✉ Cambio esperando autorización del cliente</b>
                    <div class="ng-mini">Código ${esc(sol.codigo)} · enviado a ${esc(sol.email)} · expira ${fmtFechaHora(sol.expira)}</div>
                    <div class="ng-mini">Motivo: ${esc(sol.motivo)}</div>
                    <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;">
                        <button class="btn btn--primary btn--xs" data-ng-autorizar="${sol.id}">✉ Simular autorización del cliente</button>
                        <button class="btn btn--ghost btn--xs" data-ng-rechazar="${sol.id}">Rechazar</button>
                    </div>
                </div>` : ''}
            </div>`;

        const botones = `
            <button class="btn btn--ghost" onclick="ngCerrar()">Cerrar</button>
            <button class="btn btn--primary" id="ngBtnGuardarNotas">Guardar notas</button>
            ${puedeDesbloquear && !sol ? '<button class="btn btn--dark" id="ngBtnDesbloquear">🔓 Editar datos bloqueados</button>' : ''}
        `;

        abrirModal('Ficha del cliente', c.nombre, cuerpo, botones);

        gid('ngBtnGuardarNotas').onclick = () => {
            c.notas = gid('ngCliNotas').value.trim();
            N.guardarTodo();
            avisar('Notas guardadas');
        };
        const bd = gid('ngBtnDesbloquear');
        if (bd) bd.onclick = () => abrirSolicitud(c.id);

        gid('ngModal').querySelectorAll('[data-ng-autorizar]').forEach(b => {
            b.onclick = () => {
                const r = N.autorizarSolicitud(b.dataset.ngAutorizar);
                if (!r.ok) { avisar(r.error); return; }
                avisar('El cliente autorizó · datos actualizados');
                renderClientes(); abrirCliente(c.id);
            };
        });
        gid('ngModal').querySelectorAll('[data-ng-rechazar]').forEach(b => {
            b.onclick = () => {
                N.rechazarSolicitud(b.dataset.ngRechazar);
                avisar('Solicitud rechazada');
                renderClientes(); abrirCliente(c.id);
            };
        });
    }

    function abrirSolicitud(id) {
        const c = N.cliente(id);
        if (!c) return;

        const cuerpo = `
            <div class="ng-alerta ng-alerta--warn">
                <b>Estos datos no se cambian desde el panel.</b>
                <div class="ng-mini">Para modificarlos, el cliente recibe un correo con un código y un enlace de 48 horas.
                Si él no autoriza, el dato queda igual. Así nadie puede cambiar un DUI o un correo a espaldas del cliente.</div>
            </div>

            <div class="ng-grid2">
                <div class="ng-field"><label>DUI</label>
                    <input type="text" id="ngFdui" placeholder="${enmascararDui()}" autocomplete="off">
                    <div class="ng-help">Actual: ${enmascararDui()} · formato 00000000-0</div></div>
                <div class="ng-field"><label>Correo</label>
                    <input type="email" id="ngFemail" value="${esc(c.email)}">
                    <div class="ng-help">Actual: ${esc(c.email)}</div></div>
                <div class="ng-field"><label>Teléfono</label>
                    <input type="text" id="ngFtel" value="${esc(c.telefono)}">
                    <div class="ng-help">Actual: ${esc(c.telefono)}</div></div>
                <div class="ng-field"><label>Motivo del cambio <span class="req">*</span></label>
                    <input type="text" id="ngFmotivo" placeholder="Ej: el cliente escribió desde otro número"></div>
            </div>

            <div class="ng-nota">
                <div class="ng-nota__t">Correo que recibirá el cliente</div>
                <div class="ng-mail">
                    <div class="ng-mail__row"><b>Para:</b> ${esc(c.email)}</div>
                    <div class="ng-mail__row"><b>Asunto:</b> Baratuss — autorizá el cambio de tus datos</div>
                    <div class="ng-mail__body">
                        Hola ${esc((c.nombre || '').split(' ')[0] || 'cliente')}:<br><br>
                        Recibimos una solicitud para actualizar tus datos personales en Baratuss por parte de nuestro equipo:
                        <ul id="ngMailLista"><li class="ng-mini">— se completa al escribir el dato nuevo —</li></ul>
                        Si estás de acuerdo, abrí este enlace en las próximas <b>48 horas</b>:<br>
                        <span class="ng-link">https://baratuss.com/autorizar/<b id="ngCodigoMail">AUT-XXXXX</b></span><br><br>
                        Si no solicitaste este cambio, ignorá este mensaje y avisanos por WhatsApp. Tus datos no se modificarán.
                    </div>
                </div>
            </div>`;

        abrirModal('Editar datos bloqueados', c.nombre + ' · ' + c.telefono, cuerpo, `
            <button class="btn btn--ghost" onclick="ngCerrar()">Cancelar</button>
            <button class="btn btn--primary" id="ngBtnEnviar">✉ Enviar solicitud al cliente</button>
        `);

        /* La lista del correo se arma con los campos que de verdad cambian */
        const NOMBRE = { dui: 'Número de DUI', email: 'Correo electrónico', telefono: 'Teléfono de contacto' };
        const pintarLista = () => {
            const cambios = [];
            const d = gid('ngFdui').value.trim();
            const e = gid('ngFemail').value.trim();
            const t = gid('ngFtel').value.trim();
            if (d) cambios.push('dui');
            if (e && e !== c.email) cambios.push('email');
            if (t && t !== c.telefono) cambios.push('telefono');
            gid('ngMailLista').innerHTML = cambios.length
                ? cambios.map(k => '<li>' + NOMBRE[k] + '</li>').join('')
                : '<li class="ng-mini">— se completa al escribir el dato nuevo —</li>';
        };
        ['ngFdui', 'ngFemail', 'ngFtel'].forEach(id => { const el = gid(id); if (el) el.addEventListener('input', pintarLista); });

        gid('ngBtnEnviar').onclick = () => {
            const campos = {};
            const dui = gid('ngFdui').value.trim();
            const email = gid('ngFemail').value.trim();
            const tel = gid('ngFtel').value.trim();
            if (dui) campos.dui = dui;
            if (email && email !== c.email) campos.email = email;
            if (tel && tel !== c.telefono) campos.telefono = tel;

            if (!Object.keys(campos).length) { avisar('No cambiaste ningún dato'); return; }

            const r = N.crearSolicitud(id, campos, gid('ngFmotivo').value);
            if (!r.ok) { avisar(r.error); return; }

            gid('ngCodigoMail').textContent = r.solicitud.codigo;
            renderClientes();
            avisar('Solicitud enviada · código ' + r.solicitud.codigo);
            abrirCliente(id);
        };
    }

    function verSolicitudes() {
        const lista = N.solicitudes.slice(0, 20);
        const cuerpo = lista.length ? `<table class="tbl tbl--mini"><thead><tr><th>Cliente</th><th>Campos</th><th>Motivo</th><th>Estado</th><th></th></tr></thead><tbody>
            ${lista.map(s => {
                const campos = Object.keys(s.campos).map(k => k === 'dui' ? 'DUI' : k === 'email' ? 'Correo' : 'Teléfono').join(', ');
                return `<tr><td><b>${esc(s.nombre)}</b><div class="ng-mini">${esc(s.codigo)} · ${fmtFechaHora(s.creada)}</div></td>
                    <td>${esc(campos)}</td><td class="ng-mini">${esc(s.motivo)}</td>
                    <td>${s.estado === 'pendiente' ? '<span class="ng-badge ng-badge--wait">Esperando</span>'
                        : s.estado === 'autorizada' ? '<span class="ng-badge ng-badge--ok">Autorizada</span>'
                            : '<span class="ng-badge">Rechazada</span>'}</td>
                    <td style="text-align:right;">${s.estado === 'pendiente'
                        ? `<button class="btn btn--primary btn--xs" data-ng-autorizar="${s.id}">Autorizar</button>`
                        : ''}</td></tr>`;
            }).join('')}</tbody></table>` : '<div class="ng-vacio">No hay solicitudes todavía.</div>';

        abrirModal('Solicitudes de cambio', 'Datos bloqueados que esperan al cliente', cuerpo,
            '<button class="btn btn--ghost" onclick="ngCerrar()">Cerrar</button>');

        gid('ngModal').querySelectorAll('[data-ng-autorizar]').forEach(b => {
            b.onclick = () => {
                const r = N.autorizarSolicitud(b.dataset.ngAutorizar);
                if (!r.ok) { avisar(r.error); return; }
                avisar('Autorizado · datos actualizados');
                renderClientes(); verSolicitudes();
            };
        });
    }

    /* ============================================================
       6. PROVEEDORES
       ============================================================ */
    function renderProveedores() {
        /* La pantalla vieja de Proveedores se retiró: ahora vive en Compras. */
        if (!gid('provKpis')) return;
        const k = N.kpisProveedores();
        gid('provKpis').innerHTML = `
            <div class="kpi"><div class="kpi__label">Proveedores activos</div><div class="kpi__value">${k.activos}</div><div class="kpi__sub">de ${k.total} registrados</div></div>
            <div class="kpi kpi--good"><div class="kpi__label">Plazo promedio</div><div class="kpi__value">${k.plazo.toFixed(0)} días</div><div class="kpi__sub">desde el pedido</div></div>
            <div class="kpi"><div class="kpi__label">Compras del trimestre</div><div class="kpi__value">${plata(k.trimestre)}</div><div class="kpi__sub">a costo de proveedor</div></div>
            <div class="kpi kpi--warn"><div class="kpi__label">Pausados</div><div class="kpi__value">${k.pausados}</div><div class="kpi__sub">revisar antes de pedir</div></div>`;

        const q = N.provFiltro.q.toLowerCase();
        let lista = N.proveedores.slice();
        if (q) lista = lista.filter(p => (p.nombre + ' ' + p.rubro + ' ' + p.contacto + ' ' + p.ciudad).toLowerCase().includes(q));

        gid('provCount').textContent = lista.length + ' de ' + N.proveedores.length;
        gid('provBody').innerHTML = lista.map(p => `<tr class="row-prov" data-prov="${p.id}">
            <td><b>${esc(p.nombre)}</b><div class="ng-mini">${esc(p.ciudad)}</div></td>
            <td>${esc(p.contacto)}<div class="ng-mini">${esc(p.telefono)}</div></td>
            <td>${esc(p.rubro)}</td>
            <td class="num">${p.plazo} días</td>
            <td>${esc(p.condiciones)}</td>
            <td class="num">${p.trimestre ? plata(p.trimestre) : '—'}</td>
            <td>${p.estado === 'activo' ? '<span class="ng-badge ng-badge--ok">Activo</span>'
                : p.estado === 'pausado' ? '<span class="ng-badge ng-badge--warn">Pausado</span>'
                    : '<span class="ng-badge">Inactivo</span>'}</td>
            <td style="text-align:right;"><button class="btn btn--ghost btn--xs" data-prov-open="${p.id}">Ver ficha</button></td>
        </tr>`).join('') || '<tr><td colspan="8" class="ng-vacio">Sin proveedores con ese filtro.</td></tr>';

        if (gid('provCards')) {
            gid('provCards').innerHTML = lista.map(p => `<div class="ord-card" data-prov-open="${p.id}">
                <div class="ord-card__top"><span class="ng-badge ${p.estado === 'activo' ? 'ng-badge--ok' : 'ng-badge--warn'}">${p.estado}</span>
                <span class="ord-card__total">${p.plazo} días</span></div>
                <div class="ord-card__name">${esc(p.nombre)}</div>
                <div class="ord-card__meta">${esc(p.rubro)} · ${esc(p.contacto)}</div>
                <div class="ord-card__meta">${esc(p.telefono)} · ${p.trimestre ? plata(p.trimestre) : 'sin compras'}</div>
                <button class="ord-card__btn" data-prov-open="${p.id}">Ver ficha</button>
            </div>`).join('');
        }
    }

    function abrirProveedor(id) {
        const p = N.proveedor(id);
        if (!p) return;
        const productos = (Store.data ? Store.data.products : []).filter(x => (x.category || '') === (p.rubro === 'Ropa' ? 'ropa' : p.rubro === 'Calzado' ? 'calzado' : p.rubro === 'Accesorios' ? 'accesorios' : p.rubro === 'Skincare' ? 'skincare' : 'maquillaje')).slice(0, 5);

        const cuerpo = `
            <div class="ng-ficha">
                <div class="ng-ficha__head">
                    <div class="ng-avatar">${esc((p.nombre || '?').slice(0, 1))}</div>
                    <div><div class="ng-ficha__name">${esc(p.nombre)}</div>
                        <div class="ng-mini">${esc(p.rubro)} · ${esc(p.ciudad)}</div></div>
                    <div class="ng-ficha__flags"><span class="ng-badge ${p.estado === 'activo' ? 'ng-badge--ok' : 'ng-badge--warn'}">${p.estado}</span></div>
                </div>
                <div class="ng-grid2">
                    <div class="ng-dato"><span>Contacto</span><b>${esc(p.contacto)}</b></div>
                    <div class="ng-dato"><span>Teléfono</span><b>${esc(p.telefono)}</b></div>
                    <div class="ng-dato"><span>Correo</span><b>${esc(p.email)}</b></div>
                    <div class="ng-dato"><span>Entrega</span><b>${esc(p.entrega)}</b></div>
                    <div class="ng-dato"><span>Plazo</span><b>${p.plazo} días</b></div>
                    <div class="ng-dato"><span>Condiciones</span><b>${esc(p.condiciones)}</b></div>
                    <div class="ng-dato"><span>Última compra</span><b>${fmtFecha(p.ultima)}</b></div>
                    <div class="ng-dato"><span>Compras del trimestre</span><b>${p.trimestre ? plata(p.trimestre) : '—'}</b></div>
                </div>
                <div class="ng-nota"><div class="ng-nota__t">Lo que conviene recordar</div><div>${esc(p.notas || '—')}</div></div>
                <div class="ng-nota"><div class="ng-nota__t">Productos que surte en el catálogo</div>
                    ${productos.length ? productos.map(x => `<div class="ng-linea"><span>${esc(x.name)}</span><b>${plata(x.cost_price)} costo</b></div>`).join('')
                : '<div class="ng-mini">Su rubro no tiene fichas cargadas en la muestra.</div>'}
                </div>
            </div>`;
        abrirModal('Ficha del proveedor', p.nombre, cuerpo,
            `<button class="btn btn--ghost" onclick="ngCerrar()">Cerrar</button>
             <button class="btn btn--primary" onclick="ngEditarProveedor('${p.id}')">✎ Editar proveedor</button>`);
    }

    window.ngEditarProveedor = id => { cerrarModal(); setTimeout(() => formProveedor(id), 120); };
    window.ngNuevoProveedor = () => formProveedor(null);

    /* ---------- alta / edición de proveedor ---------- */
    const RUBROS = ['Ropa', 'Calzado', 'Accesorios', 'Skincare', 'Maquillaje', 'Empaque', 'Servicios'];
    const CONDICIONES = ['Contado', '15 días', '30 días', '45 días', '50% anticipo'];

    function formProveedor(id) {
        const p = id ? N.proveedor(id) : null;
        const v = f => (p && p[f] != null ? p[f] : '');
        const opt = (lista, sel) => lista.map(x => `<option value="${esc(x)}"${x === sel ? ' selected' : ''}>${esc(x)}</option>`).join('');

        const cuerpo = `
            <div class="ng-grid2">
                <div class="ng-field"><label>Nombre o razón social *</label><input id="pvNombre" value="${esc(v('nombre'))}" placeholder="Textiles La Unión"></div>
                <div class="ng-field"><label>Rubro</label><select id="pvRubro">${opt(RUBROS, v('rubro') || 'Ropa')}</select></div>
                <div class="ng-field"><label>Persona de contacto</label><input id="pvContacto" value="${esc(v('contacto'))}" placeholder="Nombre del vendedor"></div>
                <div class="ng-field"><label>Teléfono</label><input id="pvTelefono" value="${esc(v('telefono'))}" placeholder="2222 2222"></div>
                <div class="ng-field"><label>Correo</label><input id="pvEmail" type="email" value="${esc(v('email'))}" placeholder="ventas@proveedor.com"></div>
                <div class="ng-field"><label>Ciudad</label><input id="pvCiudad" value="${esc(v('ciudad'))}" placeholder="San Salvador"></div>
                <div class="ng-field"><label>Forma de entrega</label><input id="pvEntrega" value="${esc(v('entrega'))}" placeholder="Camión propio · bodega"></div>
                <div class="ng-field"><label>Plazo en días</label><input id="pvPlazo" type="number" min="0" max="180" value="${v('plazo') || 7}"></div>
                <div class="ng-field"><label>Condiciones de pago</label><select id="pvCond">${opt(CONDICIONES, v('condiciones') || 'Contado')}</select></div>
                <div class="ng-field"><label>Estado</label><select id="pvEstado">${opt(['activo', 'pausado', 'inactivo'], v('estado') || 'activo')}</select></div>
                <div class="ng-field"><label>Compras del trimestre (USD)</label><input id="pvTrim" type="number" min="0" step="0.01" value="${v('trimestre') || ''}" placeholder="0.00"></div>
                <div class="ng-field"><label>Última compra</label><input id="pvUltima" type="date" value="${(v('ultima') || '').slice(0, 10)}"></div>
            </div>
            <div class="ng-field"><label>Notas internas</label><textarea id="pvNotas" rows="2" placeholder="Lo que conviene recordar antes de pedir">${esc(v('notas'))}</textarea></div>
            <div class="ng-error" id="pvError"></div>`;

        abrirModal(
            p ? 'Editar proveedor' : 'Nuevo proveedor',
            p ? p.nombre : 'Se agrega a la lista de proveedores',
            cuerpo,
            `<button class="btn btn--ghost" onclick="ngCerrar()">Cancelar</button>
             <button class="btn btn--primary" id="pvGuardar">${p ? 'Guardar cambios' : 'Agregar proveedor'}</button>`
        );

        gid('pvGuardar').onclick = () => {
            const nombre = gid('pvNombre').value.trim();
            if (nombre.length < 2) { gid('pvError').textContent = 'Escribí el nombre del proveedor.'; return; }

            const datos = {
                nombre,
                rubro: gid('pvRubro').value,
                contacto: gid('pvContacto').value.trim(),
                telefono: gid('pvTelefono').value.trim(),
                email: gid('pvEmail').value.trim(),
                ciudad: gid('pvCiudad').value.trim(),
                entrega: gid('pvEntrega').value.trim(),
                plazo: Math.max(0, Number(gid('pvPlazo').value) || 0),
                condiciones: gid('pvCond').value,
                estado: gid('pvEstado').value,
                trimestre: Number(gid('pvTrim').value) || 0,
                ultima: gid('pvUltima').value || null,
                notas: gid('pvNotas').value.trim()
            };

            if (p) {
                Object.assign(p, datos);
                avisar('Proveedor actualizado');
            } else {
                const n = N.proveedores.length + 1;
                N.proveedores.push(Object.assign({
                    id: 'prov-' + Date.now().toString(36),
                    creado: new Date().toISOString().slice(0, 10)
                }, datos));
                avisar('Proveedor agregado: ' + nombre);
            }
            guardar(PROV_KEY, N.proveedores);
            cerrarModal();
            renderProveedores();
            if (typeof N.sync === 'function') N.sync();
        };
    }

    /* ============================================================
       7. ADMINISTRACIÓN
       ============================================================ */
    function renderAdmin() {
        const a = N.ajustes;
        const n = a.negocio, e = a.estilo, o = a.operacion;

        gid('admGeneral').innerHTML = `
            <div class="ng-cols">
                <div class="panel">
                    <div class="panel__title">Estilo de la página</div>
                    <div class="ng-help" style="margin-bottom:12px;">Se aplica al panel de inmediato y queda guardado en este navegador.</div>

                    <div class="ng-field"><label>Color de acento</label>
                        <div class="ng-swatches">
                            ${ESTILOS.map(s => `<button class="ng-swatch ${e.acento === s.k ? 'ng-swatch--on' : ''}" data-estilo="${s.k}" style="--sw:${s.accent}" title="${s.label}"></button>`).join('')}
                        </div>
                    </div>

                    <div class="ng-field"><label>Densidad</label>
                        <div class="ng-chips">
                            <button class="ng-chip ${e.densidad === 'comoda' ? 'ng-chip--on' : ''}" data-dens="comoda">Cómoda</button>
                            <button class="ng-chip ${e.densidad === 'compacta' ? 'ng-chip--on' : ''}" data-dens="compacta">Compacta</button>
                        </div>
                    </div>

                    <div class="ng-field"><label>Bordes</label>
                        <div class="ng-chips">
                            ${[10, 14, 18, 22].map(r => `<button class="ng-chip ${Number(e.radio) === r ? 'ng-chip--on' : ''}" data-radio="${r}">${r}px</button>`).join('')}
                        </div>
                    </div>
                </div>

                <div class="panel">
                    <div class="panel__title">Datos del negocio</div>
                    <div class="ng-grid2">
                        <div class="ng-field"><label>Nombre</label><input type="text" id="ngNegNombre" value="${esc(n.nombre)}"></div>
                        <div class="ng-field"><label>Eslogan</label><input type="text" id="ngNegEslogan" value="${esc(n.eslogan)}"></div>
                        <div class="ng-field"><label>NIT</label><input type="text" value="${esc(n.nit)}" disabled></div>
                        <div class="ng-field"><label>Teléfono</label><input type="text" id="ngNegTel" value="${esc(n.telefono)}"></div>
                        <div class="ng-field"><label>Correo</label><input type="email" id="ngNegCorreo" value="${esc(n.correo)}"></div>
                        <div class="ng-field"><label>Dirección</label><input type="text" id="ngNegDir" value="${esc(n.direccion)}"></div>
                    </div>
                    <button class="btn btn--primary btn--sm" id="ngBtnNegocio" style="margin-top:6px;">Guardar datos</button>
                </div>
            </div>

            <div class="panel" style="margin-top:16px;">
                <div class="panel__title">Parámetros de operación</div>
                <div class="ng-grid2">
                    <div class="ng-field"><label>IVA / factor de precio (%)</label><input type="number" step="0.001" id="ngOpIva" value="${o.iva}"></div>
                    <div class="ng-field"><label>Comisión de pasarela (%)</label><input type="number" step="0.1" id="ngOpComision" value="${o.comision}"></div>
                    <div class="ng-field"><label>Cupo por bloque de 30 min</label><input type="number" id="ngOpCupoBloque" value="${o.cupoBloque}">
                        <div class="ng-help">El total del turno se calcula: bloques × este tope. No se escribe aparte.</div></div>
                    <div class="ng-field"><label>Total de un turno (calculado)</label><input type="text" value="${(o.cupoBloque || 3) * 4} en un turno de 2 h · ${(o.cupoBloque || 3) * 5} en el matutino" disabled></div>
                    <div class="ng-field"><label>Horas para responder una contingencia</label><input type="number" id="ngOpHoras" value="${o.horasContingencia}"></div>
                    <div class="ng-field"><label>Días de vigencia de la nota de crédito</label><input type="number" id="ngOpDias" value="${o.diasCredito}"></div>
                </div>
                <button class="btn btn--primary btn--sm" id="ngBtnOperacion" style="margin-top:6px;">Guardar parámetros</button>
            </div>

            <div class="panel" style="margin-top:16px;">
                <div class="panel__title">Accesos rápidos</div>
                <div class="ng-accesos">
                    <button class="ng-acceso" data-view="usuarios"><b>👤 Usuarios y permisos</b><span>Quién entra y qué puede hacer</span></button>
                    <button class="ng-acceso" data-view="asesores"><b>💼 Asesores de venta</b><span>Personal de Baratuss, comisiones y funciones</span></button>
                    <button class="ng-acceso" data-view="contingencias"><b>⚠️ Contingencias</b><span>Qué se ofrece cuando algo se daña</span></button>
                    <button class="ng-acceso" data-view="movimientos"><b>🔄 Entradas y salidas</b><span>Todo movimiento de inventario</span></button>
                </div>
            </div>`;

        gid('admGeneral').querySelectorAll('[data-estilo]').forEach(b => {
            b.onclick = () => { N.ajustes.estilo.acento = b.dataset.estilo; N.guardarTodo(); N.aplicarEstilo(); renderAdmin(); avisar('Color actualizado'); };
        });
        gid('admGeneral').querySelectorAll('[data-dens]').forEach(b => {
            b.onclick = () => { N.ajustes.estilo.densidad = b.dataset.dens; N.guardarTodo(); N.aplicarEstilo(); renderAdmin(); };
        });
        gid('admGeneral').querySelectorAll('[data-radio]').forEach(b => {
            b.onclick = () => { N.ajustes.estilo.radio = Number(b.dataset.radio); N.guardarTodo(); N.aplicarEstilo(); renderAdmin(); };
        });
        gid('admGeneral').querySelectorAll('[data-view]').forEach(b => {
            b.onclick = () => { if (typeof setView === 'function') setView(b.dataset.view); };
        });

        gid('ngBtnNegocio').onclick = () => {
            N.ajustes.negocio = Object.assign(N.ajustes.negocio, {
                nombre: gid('ngNegNombre').value.trim() || 'Baratuss',
                eslogan: gid('ngNegEslogan').value.trim(),
                telefono: gid('ngNegTel').value.trim(),
                correo: gid('ngNegCorreo').value.trim(),
                direccion: gid('ngNegDir').value.trim()
            });
            N.guardarTodo(); avisar('Datos del negocio guardados');
        };
        gid('ngBtnOperacion').onclick = () => {
            N.ajustes.operacion = Object.assign(N.ajustes.operacion, {
                iva: Number(gid('ngOpIva').value) || 0,
                comision: Number(gid('ngOpComision').value) || 0,
                cupoBloque: Number(gid('ngOpCupoBloque').value) || 0,
                horasContingencia: Number(gid('ngOpHoras').value) || 24,
                diasCredito: Number(gid('ngOpDias').value) || 90
            });
            N.guardarTodo(); avisar('Parámetros guardados');
        };
    }

    function renderUsuarios() {
        /* No hay tabla de usuarios ni de roles en la base: no se inventan cuentas.
           Las cuentas reales con acceso están en Clientes → Cuentas con acceso. */
        N.usuarios = [];
        const activos = 0;
        gid('usrKpis').innerHTML = `
            <div class="kpi"><div class="kpi__label">Usuarios</div><div class="kpi__value">${N.usuarios.length}</div><div class="kpi__sub">${activos} activos</div></div>
            <div class="kpi"><div class="kpi__label">Administradores</div><div class="kpi__value">${N.usuarios.filter(u => u.rol === 'admin').length}</div><div class="kpi__sub">acceso total</div></div>
            <div class="kpi kpi--good"><div class="kpi__label">Con doble factor</div><div class="kpi__value">${N.usuarios.filter(u => u.mfa).length}</div><div class="kpi__sub">2FA activo</div></div>
            <div class="kpi kpi--warn"><div class="kpi__label">Suspendidos</div><div class="kpi__value">${N.usuarios.filter(u => u.estado !== 'activo').length}</div><div class="kpi__sub">sin acceso</div></div>`;

        gid('usrBody').innerHTML = `<tr><td colspan="6" style="padding:26px 14px;text-align:center;color:#a08d87">
            <div style="font-size:1.6rem">👤</div>
            <b>Todavía no hay usuarios del panel</b>
            <div class="ng-mini" style="margin-top:6px;max-width:460px;margin-left:auto;margin-right:auto">
                Esta pantalla es para las cuentas de trabajo (vendedores, bodega). Se activa cuando existan esos accesos.
                Mientras tanto, las cuentas reales de clientas están en <b>Clientes → 🔐 Cuentas con acceso</b>.
            </div></td></tr>` + N.usuarios.map(u => `<tr class="row-usr" data-usr="${u.id}">
            <td><b>${esc(u.nombre)}</b><div class="ng-mini">${esc(u.email)}</div></td>
            <td>${esc(ROL_LABEL[u.rol] || u.rol)}</td>
            <td><span class="locked">••••••••</span></td>
            <td>${u.permisos.length ? u.permisos.map(p => `<span class="ng-perm">${esc((PERMISOS.find(x => x.k === p) || {}).label || p)}</span>`).join('') : '<span class="ng-mini">sin permisos</span>'}</td>
            <td>${u.mfa ? '✅' : '—'}</td>
            <td>${u.estado === 'activo' ? '<span class="ng-badge ng-badge--ok">Activo</span>' : '<span class="ng-badge">Suspendido</span>'}</td>
            <td style="text-align:right;"><button class="btn btn--ghost btn--xs" data-usr-open="${u.id}">Permisos</button></td>
        </tr>`).join('');

        gid('usrBody').querySelectorAll('[data-usr-open]').forEach(b => {
            b.onclick = () => abrirUsuario(b.dataset.usrOpen);
        });

        if (gid('usrCards')) {
            gid('usrCards').innerHTML = N.usuarios.map(u => `<div class="ord-card" data-usr-open="${u.id}">
                <div class="ord-card__top">
                    <span class="ng-badge ${u.estado === 'activo' ? 'ng-badge--ok' : ''}">${esc(ROL_LABEL[u.rol] || u.rol)}</span>
                    <span class="ord-card__total">${u.mfa ? '🔐' : ''}</span>
                </div>
                <div class="ord-card__name">${esc(u.nombre)}</div>
                <div class="ord-card__meta">${esc(u.email)}</div>
                <div class="ord-card__meta">${u.permisos.length} permisos · ${u.estado}</div>
                <button class="ord-card__btn" data-usr-open="${u.id}">Ver permisos</button>
            </div>`).join('');
            gid('usrCards').querySelectorAll('[data-usr-open]').forEach(b => {
                b.onclick = () => abrirUsuario(b.dataset.usrOpen);
            });
        }
    }

    function abrirUsuario(id) {
        const u = N.usuario(id);
        if (!u) return;
        const esAdmin = u.rol === 'admin';
        const cuerpo = `
            <div class="ng-ficha">
                <div class="ng-ficha__head">
                    <div class="ng-avatar">${esc((u.nombre || '?').slice(0, 1))}</div>
                    <div><div class="ng-ficha__name">${esc(u.nombre)}</div><div class="ng-mini">${esc(u.email)} · ${esc(ROL_LABEL[u.rol] || u.rol)}</div></div>
                </div>
                <div class="ng-grid2">
                    <div class="ng-dato"><span>Último acceso</span><b>${fmtFechaHora(u.ultimo)}</b></div>
                    <div class="ng-dato ng-dato--locked"><span>Contraseña</span><b>••••••••</b></div>
                </div>
                <div class="ng-nota">
                    <div class="ng-nota__t">Permisos</div>
                    ${esAdmin ? '<div class="ng-mini">Un administrador tiene todos los permisos por definición; no se pueden quitar.</div>' : ''}
                    <div class="ng-perms">
                        ${PERMISOS.map(p => `<label class="ng-perm-item ${esAdmin ? 'ng-perm-item--off' : ''}">
                            <input type="checkbox" data-perm="${p.k}" ${u.permisos.indexOf(p.k) !== -1 ? 'checked' : ''} ${esAdmin ? 'disabled' : ''}>
                            <span>${esc(p.label)}</span></label>`).join('')}
                    </div>
                </div>
                <div class="ng-nota">
                    <div class="ng-nota__t">Estado de la cuenta</div>
                    <div class="ng-chips">
                        <button class="ng-chip ${u.estado === 'activo' ? 'ng-chip--on' : ''}" data-usr-estado="activo">Activo</button>
                        <button class="ng-chip ${u.estado !== 'activo' ? 'ng-chip--on' : ''}" data-usr-estado="suspendido">Suspendido</button>
                    </div>
                </div>
            </div>`;

        abrirModal('Usuario', u.nombre, cuerpo, `
            <button class="btn btn--ghost" onclick="ngCerrar()">Cerrar</button>
            <button class="btn btn--primary" id="ngBtnUsr">Guardar permisos</button>
        `);

        gid('ngModal').querySelectorAll('[data-usr-estado]').forEach(b => {
            b.onclick = () => {
                u.estado = b.dataset.usrEstado;
                N.guardarTodo(); renderUsuarios();
                gid('ngModal').querySelectorAll('[data-usr-estado]').forEach(x => x.classList.toggle('ng-chip--on', x.dataset.usrEstado === u.estado));
            };
        });

        gid('ngBtnUsr').onclick = () => {
            if (!esAdmin) {
                u.permisos = [...gid('ngModal').querySelectorAll('[data-perm]')].filter(i => i.checked).map(i => i.dataset.perm);
            }
            N.guardarTodo(); renderUsuarios(); avisar('Permisos actualizados'); cerrarModal();
        };
    }

    function renderAsesores() {
        /* Igual que usuarios: sin tabla de asesores en la base, no se inventan ventas ni comisiones. */
        N.asesores = [];
        const activos = N.asesores.filter(a => a.estado === 'activo');
        const ventas = arr(activos).reduce((x, a) => x + a.ventas, 0);
        const meta = arr(activos).reduce((x, a) => x + a.meta, 0);
        const comisiones = arr(activos).reduce((x, a) => x + a.ventas * a.comision / 100, 0);

        gid('aseKpis').innerHTML = `
            <div class="kpi"><div class="kpi__label">Asesores activos</div><div class="kpi__value">${activos.length}</div><div class="kpi__sub">de ${N.asesores.length} en planilla</div></div>
            <div class="kpi kpi--good"><div class="kpi__label">Ventas del mes</div><div class="kpi__value">${plata(ventas)}</div><div class="kpi__sub">meta ${plata(meta)}</div></div>
            <div class="kpi"><div class="kpi__label">Comisiones</div><div class="kpi__value">${plata(comisiones)}</div><div class="kpi__sub">a pagar este mes</div></div>
            <div class="kpi kpi--warn"><div class="kpi__label">Avance de meta</div><div class="kpi__value">${meta ? Math.round(ventas / meta * 100) : 0}%</div><div class="kpi__sub">del equipo</div></div>`;

        gid('aseBody').innerHTML = `<tr><td colspan="6" style="padding:26px 14px;text-align:center;color:#a08d87">
            <div style="font-size:1.6rem">💼</div>
            <b>Todavía no hay asesoras de venta</b>
            <div class="ng-mini" style="margin-top:6px;max-width:460px;margin-left:auto;margin-right:auto">
                Cuando definas comisiones, esta pantalla se llena con las ventas reales de cada asesora.
            </div></td></tr>` + N.asesores.map(a => {
            const pct = a.meta ? Math.min(100, Math.round(a.ventas / a.meta * 100)) : 0;
            return `<tr class="row-ase" data-ase="${a.id}">
                <td><b>${esc(a.nombre)}</b><div class="ng-mini">${esc(a.id)} · desde ${fmtFecha(a.desde)}</div></td>
                <td>${esc(a.punto)}<div class="ng-mini">${esc(a.turno)}</div></td>
                <td>${esc(a.telefono)}</td>
                <td class="num">${plata(a.ventas)}<div class="ng-mini">meta ${plata(a.meta)}</div>
                    <div class="ng-bar"><i style="width:${pct}%"></i></div></td>
                <td class="num">${a.comision}%</td>
                <td>${a.funciones.length ? a.funciones.slice(0, 3).map(f => `<span class="ng-perm">${esc((FUNCIONES.find(x => x.k === f) || {}).icon || '')} ${esc((FUNCIONES.find(x => x.k === f) || {}).label || f)}</span>`).join('')
                + (a.funciones.length > 3 ? ` <span class="ng-mini">+${a.funciones.length - 3}</span>` : '') : '<span class="ng-mini">sin funciones</span>'}</td>
                <td>${a.estado === 'activo' ? '<span class="ng-badge ng-badge--ok">Activo</span>' : '<span class="ng-badge">Suspendido</span>'}</td>
                <td style="text-align:right;"><button class="btn btn--ghost btn--xs" data-ase-open="${a.id}">Funciones</button></td>
            </tr>`;
        }).join('');

        if (gid('aseCards')) {
            gid('aseCards').innerHTML = N.asesores.map(a => {
                const pct = a.meta ? Math.min(100, Math.round(a.ventas / a.meta * 100)) : 0;
                return `<div class="ord-card" data-ase-open="${a.id}">
                    <div class="ord-card__top"><span class="ng-badge ${a.estado === 'activo' ? 'ng-badge--ok' : ''}">${a.estado}</span>
                        <span class="ord-card__total">${plata(a.ventas)}</span></div>
                    <div class="ord-card__name">${esc(a.nombre)}</div>
                    <div class="ord-card__meta">${esc(a.punto)}</div>
                    <div class="ord-card__meta">${a.funciones.length} funciones · ${a.comision}% comisión</div>
                    <div class="ng-bar"><i style="width:${pct}%"></i></div>
                    <button class="ord-card__btn" data-ase-open="${a.id}">Asignar funciones</button>
                </div>`;
            }).join('');
        }

        gid('aseBody').querySelectorAll('[data-ase-open]').forEach(b => b.onclick = () => abrirAsesor(b.dataset.aseOpen));
        if (gid('aseCards')) gid('aseCards').querySelectorAll('[data-ase-open]').forEach(b => b.onclick = () => abrirAsesor(b.dataset.aseOpen));
    }

    function abrirAsesor(id) {
        const a = N.asesor(id);
        if (!a) return;
        const pct = a.meta ? Math.min(100, Math.round(a.ventas / a.meta * 100)) : 0;

        const cuerpo = `
            <div class="ng-ficha">
                <div class="ng-ficha__head">
                    <div class="ng-avatar">${esc((a.nombre || '?').slice(0, 1))}</div>
                    <div><div class="ng-ficha__name">${esc(a.nombre)}</div>
                        <div class="ng-mini">${esc(a.id)} · ${esc(a.punto)}</div></div>
                    <div class="ng-ficha__flags"><span class="ng-badge ${a.estado === 'activo' ? 'ng-badge--ok' : ''}">${a.estado}</span></div>
                </div>

                <div class="ng-grid2">
                    <div class="ng-dato"><span>Teléfono</span><b>${esc(a.telefono)}</b></div>
                    <div class="ng-dato"><span>Turno</span><b>${esc(a.turno)}</b></div>
                    <div class="ng-dato"><span>Ventas del mes</span><b>${plata(a.ventas)} de ${plata(a.meta)}</b>
                        <div class="ng-bar"><i style="width:${pct}%"></i></div></div>
                    <div class="ng-dato"><span>Pedidos cerrados</span><b>${a.pedidos}</b></div>
                </div>

                <div class="ng-nota">
                    <div class="ng-nota__t">Funciones asignadas</div>
                    <div class="ng-help" style="margin-bottom:8px;">Lo que este asesor puede hacer en el punto y en el teléfono. Si se desactiva, la acción le queda bloqueada.</div>
                    <div class="ng-perms">
                        ${FUNCIONES.map(f => `<label class="ng-perm-item">
                            <input type="checkbox" data-fn="${f.k}" ${a.funciones.indexOf(f.k) !== -1 ? 'checked' : ''}>
                            <span>${f.icon} ${esc(f.label)}</span></label>`).join('')}
                    </div>
                </div>

                <div class="ng-grid2">
                    <div class="ng-field"><label>Comisión (%)</label><input type="number" id="ngAseCom" value="${a.comision}" min="0" max="20" step="0.5"></div>
                    <div class="ng-field"><label>Meta mensual ($)</label><input type="number" id="ngAseMeta" value="${a.meta}" min="0" step="50"></div>
                </div>

                <div class="ng-nota">
                    <div class="ng-nota__t">Estado</div>
                    <div class="ng-chips">
                        <button class="ng-chip ${a.estado === 'activo' ? 'ng-chip--on' : ''}" data-ase-estado="activo">Activo</button>
                        <button class="ng-chip ${a.estado !== 'activo' ? 'ng-chip--on' : ''}" data-ase-estado="suspendido">Suspendido</button>
                    </div>
                </div>
            </div>`;

        abrirModal('Asesor de venta', a.nombre, cuerpo, `
            <button class="btn btn--ghost" onclick="ngCerrar()">Cerrar</button>
            <button class="btn btn--primary" id="ngBtnAse">Guardar funciones</button>
        `);

        gid('ngModal').querySelectorAll('[data-ase-estado]').forEach(b => {
            b.onclick = () => {
                a.estado = b.dataset.aseEstado;
                N.guardarTodo();
                gid('ngModal').querySelectorAll('[data-ase-estado]').forEach(x => x.classList.toggle('ng-chip--on', x.dataset.aseEstado === a.estado));
            };
        });

        gid('ngBtnAse').onclick = () => {
            a.funciones = [...gid('ngModal').querySelectorAll('[data-fn]')].filter(i => i.checked).map(i => i.dataset.fn);
            a.comision = Number(gid('ngAseCom').value) || 0;
            a.meta = Number(gid('ngAseMeta').value) || 0;
            N.guardarTodo(); renderAsesores(); avisar('Funciones de ' + a.nombre.split(' ')[0] + ' actualizadas'); cerrarModal();
        };
    }

    /* ============================================================
       8. MENÚ DESPLEGABLE
       ============================================================ */
    function cerrarMenus() {
        document.querySelectorAll('.nav__group--open').forEach(g => g.classList.remove('nav__group--open'));
    }

    function iniciarMenu() {
        document.querySelectorAll('.nav__group > .nav__more').forEach(btn => {
            btn.addEventListener('click', e => {
                e.stopPropagation();
                const g = btn.parentElement;
                const abierto = g.classList.contains('nav__group--open');
                cerrarMenus();
                if (!abierto) g.classList.add('nav__group--open');
            });
        });
        document.addEventListener('click', () => cerrarMenus());
        document.querySelectorAll('.nav__menu [data-view]').forEach(b => {
            b.addEventListener('click', () => cerrarMenus());
        });
        document.addEventListener('keydown', e => { if (e.key === 'Escape') cerrarMenus(); });
    }

    /* ============================================================
       9. ARRANQUE
       ============================================================ */
    function aplanar() {
        /* Nada que hacer por ahora; deja el objeto listo por si se necesita
           exportar clientes a CSV más adelante. */
    }

    document.addEventListener('DOMContentLoaded', () => {
        try { N.init(); } catch (e) { console.error('Negocio init', e); }
        try { N.aplicarEstilo(); } catch (e) { }
        iniciarMenu();

        /* Clientes */
        const bc = gid('cliBuscar');
        if (bc) bc.addEventListener('input', () => { N.cliFiltro.q = bc.value.trim(); renderClientes(); });
        const fe = gid('cliFiltroEstado');
        if (fe) fe.addEventListener('change', () => { N.cliFiltro.estado = fe.value; renderClientes(); });
        const fs = gid('cliFiltroSolo');
        if (fs) fs.addEventListener('change', () => { N.cliFiltro.solo = fs.value; renderClientes(); });
        if (gid('btnNuevoCliente')) gid('btnNuevoCliente').addEventListener('click', () => avisar('Alta de clientes: se hace desde la tienda o por importación. No está en esta muestra.'));
        if (gid('btnProvExport')) gid('btnProvExport').addEventListener('click', () => avisar('Exportar proveedores a CSV: pendiente.'));
        if (gid('btnProvNuevo')) gid('btnProvNuevo').addEventListener('click', () => formProveedor(null));

        /* Delegación: abrir fichas desde tabla o tarjeta */
        document.addEventListener('click', e => {
            const cli = e.target.closest('[data-cli-open]');
            if (cli) { abrirCliente(cli.dataset.cliOpen); return; }
            const prov = e.target.closest('[data-prov-open]');
            if (prov) { abrirProveedor(prov.dataset.provOpen); return; }
        });

        const bp = gid('provBuscar');
        if (bp) bp.addEventListener('input', () => { N.provFiltro.q = bp.value.trim(); renderProveedores(); });
    });

    /* Expuestas para admin.js renderCurrent */
    window.renderClientes = renderClientes;
    window.renderProveedores = renderProveedores;
    window.renderAdmin = renderAdmin;
    window.renderUsuarios = renderUsuarios;
    window.renderAsesores = renderAsesores;

})();
