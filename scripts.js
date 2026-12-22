// ========================================================================
// BARATUSS — Complete e-commerce system
// ========================================================================

// ===== SUPABASE CONFIG =====
const SUPABASE_URL = 'https://lizybztwnlrlvsrmgnug.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_m85uJKNu8Izi5ujT8ukWWQ_XvEMOToA';
const WOMPI_API_URL = 'https://lizybztwnlrlvsrmgnug.functions.supabase.co/wompi-checkout';
// NIVEL B (21-sep-2026): el pedido lo arma el servidor (nadie puede tocar los precios)
const CREAR_PEDIDO_URL = 'https://lizybztwnlrlvsrmgnug.functions.supabase.co/crear-pedido';
const VERIF_ESTADO_URL = 'https://lizybztwnlrlvsrmgnug.functions.supabase.co/verificacion-estado';
const VERIF_ENVIAR_URL = 'https://lizybztwnlrlvsrmgnug.functions.supabase.co/enviar-codigo-wa';
const VERIF_CONFIRMAR_URL = 'https://lizybztwnlrlvsrmgnug.functions.supabase.co/verificar-codigo-wa';
const VERIF_CORREO_ENVIAR_URL = 'https://lizybztwnlrlvsrmgnug.functions.supabase.co/enviar-codigo-correo';
const VERIF_CORREO_CONFIRMAR_URL = 'https://lizybztwnlrlvsrmgnug.functions.supabase.co/verificar-codigo-correo';
const VERIF_WA_TOKEN_URL = 'https://lizybztwnlrlvsrmgnug.functions.supabase.co/iniciar-verificacion-wa';
let supabaseClient = null;

function getSupabase() {
    if (supabaseClient) return supabaseClient;
    if (window.supabase && window.supabase.createClient) {
        supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
        return supabaseClient;
    }
    return null;
}

// 📝 ¿CÓMO NOS CONOCISTE? (23-sep-2026)
// Pregunta OPCIONAL del checkout. Si elige "Otra forma", se abre la cajita para escribir.
function mostrarConocioDetalle() {
    const sel = document.getElementById('checkout-como-conocio');
    const caja = document.getElementById('checkout-conocio-detalle');
    if (!sel || !caja) return;
    const mostrar = sel.value === 'otro';
    caja.style.display = mostrar ? '' : 'none';
    if (!mostrar) caja.value = '';
}

// La sesión de la cuenta (obligatoria para usar el código de amiga/referido ✅)
async function sesionDeCuenta() {
    try {
        const c = getSupabase();
        if (!c) return null;
        const { data } = await c.auth.getSession();
        return (data && data.session && data.session.access_token) || null;
    } catch (e) { return null; }
}

// ===== PRICING (IVA 13% + comisión Wompi 3.50% + $0.25) =====
const PRICE_FACTOR = 1.16955;  // 1.13 × 1.035 (IVA 13% + comisión Wompi 3.50%)
const PRICE_FEE = 0.25;
function finalPrice(price) {
    if (!price) return 0;
    const raw = Number(price) * PRICE_FACTOR + PRICE_FEE;
    // Redondear al 0.05 más cercano hacia arriba: 7.52 → 7.55
    return Math.ceil(raw * 20) / 20;
}

// Color nombre → hex (puntitos en la tienda)
function colorHex(name) {
    const map = {
        'negro': '#1a1a1a', 'blanco': '#f5f5f5', 'gris': '#9e9e9e', 'rojo': '#e74c3c',
        'azul': '#2980b9', 'verde': '#27ae60', 'amarillo': '#f1c40f', 'rosado': '#ff9686',
        'morado': '#8e44ad', 'naranja': '#e67e22', 'marrón': '#6d4c41', 'beige': '#d7c4a3'
    };
    return map[name.toLowerCase()] || '#cccccc';
}

// ===== PRODUCT DATA (fallback si Supabase falla) =====
let products = [
    { id: 1, name: 'Vestido Floral Primavera', category: 'ropa', price: 49.99, originalPrice: 69.99, badge: 'Oferta', imgClass: 'p-1', emoji: '👗' },
    { id: 2, name: 'Camisa Premium Blanca', category: 'ropa', price: 39.99, originalPrice: null, badge: null, imgClass: 'p-2', emoji: '👔' },
    { id: 3, name: 'Chaqueta Oversize', category: 'ropa', price: 89.99, originalPrice: null, badge: 'Nuevo', imgClass: 'p-4', emoji: '🧥' },
    { id: 4, name: 'Sudadera con Capucha', category: 'ropa', price: 44.99, originalPrice: null, badge: null, imgClass: 'p-5', emoji: '🏷️' },
    { id: 5, name: 'Jeans Skinny Azul', category: 'ropa', price: 54.99, originalPrice: null, badge: null, imgClass: 'p-7', emoji: '👖' },
    { id: 6, name: 'Camisa Negra', category: 'ropa', price: 5.00, originalPrice: null, badge: 'Nuevo', imgClass: 'p-9', emoji: '🖤' },
    { id: 7, name: 'Bolso Tote de Cuero', category: 'accesorios', price: 59.99, originalPrice: 79.99, badge: 'Oferta', imgClass: 'p-3', emoji: '👜' },
    { id: 8, name: 'Gafas de Sol Aviador', category: 'accesorios', price: 29.99, originalPrice: 39.99, badge: 'Oferta', imgClass: 'p-6', emoji: '🕶️' },
    { id: 9, name: 'Reloj Deportivo', category: 'accesorios', price: 34.99, originalPrice: null, badge: 'Nuevo', imgClass: 'p-8', emoji: '⌚' },
    { id: 10, name: 'Collar Minimalista', category: 'accesorios', price: 19.99, originalPrice: null, badge: null, imgClass: 'p-12', emoji: '📿' },
    { id: 11, name: 'Crema Facial Hidratante', category: 'skincare', price: 24.99, originalPrice: null, badge: null, imgClass: 'p-10', emoji: '🧴' },
    { id: 12, name: 'Sérum Vitamina C', category: 'skincare', price: 34.99, originalPrice: 44.99, badge: 'Oferta', imgClass: 'p-11', emoji: '✨' },
];

// Cargar productos desde Supabase (inventario)
async function loadProductsFromSupabase() {
    const client = getSupabase();
    if (!client) return;
    try {
        const { data, error } = await client
            .from('inventory')
            .select('id, name, category, sale_price, original_price, badge, img_class, emoji, tipo, stock, image_url, images, colors, description, sizes, condition, reservado_hasta, reservado_token')
            .eq('active', true)
            // Incluir agotados: se muestran con etiqueta "AGOTADO" y compra bloqueada
            .order('id', { ascending: true });
        
        if (error) throw error;
        if (data && data.length > 0) {
            products = data.map(p => ({
                id: p.id,
                name: p.name,
                category: p.category || 'ropa',
                price: finalPrice(p.sale_price),
                originalPrice: p.original_price ? finalPrice(p.original_price) : null,
                badge: p.badge || null,
                imgClass: p.img_class || 'p-1',
                emoji: p.emoji || '🛍️',
                tipo: p.tipo || 'nuevo',
                stock: p.stock || 0,
                image: p.image_url || null,
                images: Array.isArray(p.images) ? p.images.filter(Boolean) : (p.image_url ? [p.image_url] : []),
                description: p.description || null,
                sizes: Array.isArray(p.sizes) ? p.sizes.filter(Boolean) : null,
                condition: p.condition || null,
                colors: p.colors || null,
                reservadoHasta: p.reservado_hasta || null,
                reservadoToken: p.reservado_token || null
            }));
            renderProducts(currentFilter);
            ajustarCarritoAlStock(true);   // un carrito viejo no puede pedir más de lo que hay
            updateCartUI();
        }
    } catch (e) {
        console.log('Usando productos de respaldo:', e.message);
    }
    productosEnVivo(client);
}

/* 👁️ CATÁLOGO EN VIVO (16-dic-2026): si cambia el stock, el precio, el nombre o se
   agrega/agota un producto en el panel, la tienda se repinta sola (sin refrescar). */
function productosEnVivo(client) {
    if (!client || window.__stockLiveInit) return;
    window.__stockLiveInit = true;
    let timer = null;
    const recargar = () => {
        clearTimeout(timer);
        timer = setTimeout(() => { try { loadProductsFromSupabase(); } catch (_e) { } }, 500);
    };
    try {
        const ch = client.channel('stock-live');
        ch.on('postgres_changes',
            { event: 'UPDATE', schema: 'public', table: 'inventory' },
            (payload) => {
                const nuevo = payload.new || {};
                const prod = products.find(p => p.id === nuevo.id);
                if (!prod) { recargar(); return; }
                const stockAntes = prod.stock || 0;
                const stockNuevo = Number(nuevo.stock) || 0;
                if (stockNuevo !== stockAntes) {
                    prod.stock = stockNuevo;
                    renderProducts(currentFilter);
                    // Si el producto se ve en el modal abierto, actualizar el aviso de stock
                    const detailStock = $('detail-stock');
                    if (detailProduct && detailProduct.id === nuevo.id && detailStock) {
                        detailStock.textContent = stockNuevo <= 0 ? '❌ Agotado' : (stockNuevo <= 3 ? `⚠️ Solo quedan ${stockNuevo}` : `✅ Disponible (${stockNuevo})`);
                    }
                    // Si otro comprador se llevó unidades, el carrito se ajusta al stock real
                    ajustarCarritoAlStock(true);
                }
                // otros cambios del catálogo (precio, nombre, foto, activo…) → se recarga la lista
                if (finalPrice(nuevo.sale_price) !== Number(prod.price) ||
                    String(nuevo.name || '') !== String(prod.name || '') ||
                    nuevo.active === false || nuevo.image_url !== prod.image ||
                    String(nuevo.description || '') !== String(prod.description || '')) {
                    recargar();
                }
            }
        ).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'inventory' }, recargar)
         .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'inventory' }, recargar)
         .subscribe();
    } catch (e) {
        window.__stockLiveInit = false;
        console.log('Sin tiempo real:', e.message);
    }
}

// ===== STATE =====
let cart = JSON.parse(localStorage.getItem('baratuss_cart')) || [];
let currentFilter = 'all';
let currentUser = null;
let wishlist = new Set();
let isSupabaseReady = false;

// ===== DOM REFS =====
const $ = id => document.getElementById(id);
const productsGrid = $('products-grid');
const cartSidebar = $('cart-sidebar');
const cartOverlay = $('cart-overlay');
const cartCount = $('cart-count');
const cartItems = $('cart-items');
const cartFooter = $('cart-footer');
const cartTotal = $('cart-total');
const toast = $('toast');
const header = $('header');

// ===== SUPABASE CHECK =====
function checkSupabase() {
    const client = getSupabase();
    if (client) {
        isSupabaseReady = true;
        return true;
    }
    // Retry after a brief delay for CDN to load
    setTimeout(() => {
        const retry = getSupabase();
        if (retry) {
            isSupabaseReady = true;
            initApp();
        }
    }, 1500);
    return false;
}

// ===== AUTH — GET SUPABASE CLIENT =====
function sb() {
    return getSupabase();
}

/* 👁 Ver / ocultar la contraseña (para que la clienta esté segura de lo que escribe) */
function verClave(id, btn) {
    const el = document.getElementById(id);
    if (!el) return;
    const mostrar = el.type === 'password';
    el.type = mostrar ? 'text' : 'password';
    if (btn) {
        btn.textContent = mostrar ? '🙈' : '👁';
        btn.setAttribute('aria-label', mostrar ? 'Ocultar contraseña' : 'Mostrar contraseña');
        btn.setAttribute('aria-pressed', mostrar ? 'true' : 'false');
    }
}

/* 🎉 Pantalla de gracias + vuelta al home */
let _graciasTimer = null;

function irAlHome() {
    if (_graciasTimer) { clearTimeout(_graciasTimer); _graciasTimer = null; }
    const g = document.getElementById('gracias-cuenta');
    if (g) { g.style.display = 'none'; g.setAttribute('aria-hidden', 'true'); }
    try { closeAllModals(); } catch (_e) { }
    // Si ya estamos en la tienda (flujo con carrito), no recargamos: volvemos al inicio.
    const enHome = /^\/(index\.html)?$/.test(location.pathname) || document.getElementById('tienda');
    if (enHome) {
        try { history.replaceState(null, '', '/'); } catch (_e) { }
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
    }
    window.location.href = window.location.origin + '/';
}

/* ¿Seguir con la compra? → abre el checkout con lo que ya tiene en el carrito
   (sin pasar por la tienda ni por la puerta de pago otra vez). */
function continuarConCompra() {
    if (_graciasTimer) { clearTimeout(_graciasTimer); _graciasTimer = null; }
    const g = document.getElementById('gracias-cuenta');
    if (g) { g.style.display = 'none'; g.setAttribute('aria-hidden', 'true'); }
    try { closeAllModals(); } catch (_e) { }
    // Si el carrito se vació por el camino, a la tienda.
    if (typeof cart === 'undefined' || !Array.isArray(cart) || cart.length === 0) { irAlHome(); return; }
    // Ya hay cuenta (recién creada) → no volver a la puerta de pago: directo al checkout.
    try { checkoutInvitado = false; } catch (_e) { }
    try { openCheckoutModal(); } catch (_e) { console.error('continuarConCompra', _e); irAlHome(); }
}

function mostrarGraciasCuenta(nombre) {
    const g = document.getElementById('gracias-cuenta');
    const n = document.getElementById('gracias-nombre');
    if (n) n.textContent = nombre ? (', ' + String(nombre).split(' ')[0]) : '';
    // Con carrito: preguntamos si sigue con la compra o va a la tienda.
    const conCarrito = (typeof cart !== 'undefined' && Array.isArray(cart) && cart.length > 0);
    const txt = $('gracias-txt'), bCompra = $('gracias-compra'), bTienda = $('gracias-tienda');
    if (txt && bCompra && bTienda) {
        if (conCarrito) {
            txt.style.display = '';
            bCompra.style.display = '';
            bTienda.textContent = 'Seguir explorando la tienda';
        } else {
            txt.style.display = 'none';
            bCompra.style.display = 'none';
            bTienda.textContent = 'Ir a la tienda →';
        }
    }
    if (g) {
        g.style.display = 'flex';
        g.setAttribute('aria-hidden', 'false');
    } else { window.location.href = window.location.origin + '/'; return; }
    try { showToast('✅ ¡Cuenta creada! Ya estás dentro 💗'); } catch (_e) { }
    // a los 8 segundos vuelve sola a la tienda (por si no toca el botón)
    if (_graciasTimer) clearTimeout(_graciasTimer);
    _graciasTimer = setTimeout(() => { if (g.style.display === 'flex') irAlHome(); }, 8000);
}

// ===== AUTH — Register =====
async function registerUser(name, email, phone, dui, password, menor, username) {
    const client = sb();
    if (!client) return { error: 'Supabase no conectado' };
    
    const { data, error } = await client.auth.signUp({
        email, password,
        options: { data: { name, phone, dui, username } }
    });
    if (error) return { error: error.message };
    // 🔴 Correo repetido: Supabase devuelve "usuario" sin identidades y SIN error.
    if (data && data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        return { error: 'already registered' };
    }

    // Create profile
    if (data.user) {
        let codigo = String(username || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || null;
        const fila = {
            id: data.user.id,
            name,
            email,
            phone,
            dui,
            codigo_referido: codigo,
            address: '',
            city: '',
            // 👧 MENOR EN CREAR CUENTA (30-sep-2026)
            menor_de_edad: !!menor,
            menor_nombre: menor ? menor.menorNombre : null,
            menor_fecha_nac: menor ? menor.menorFechaNac : null,
            responsable_nombre: menor ? menor.responsableNombre : null,
            responsable_relacion: menor ? menor.responsableRelacion : null,
            responsable_telefono: menor ? menor.responsableTelefono : null,
            responsable_correo: menor ? menor.responsableCorreo : null,
            autorizacion_estado: menor ? 'pendiente' : null
        };

        /* El perfil NO puede fallar en silencio (antes se ignoraba el error y la
           cuenta quedaba creada en auth pero sin perfil → aparecía «sin verificar»
           y no podía comprar). Se intenta, se corrige solo y si no, se avisa. */
        let errPerfil = null;
        for (let intento = 0; intento < 4; intento++) {
            const { error: e1 } = await client.from('profiles').insert(fila);
            errPerfil = e1;
            if (!e1) break;
            // El perfil ya existe (reintento de la misma cuenta) → actualizarlo
            if (e1.code === '23505' && /profiles_pkey|profiles_id/i.test(String(e1.message || ''))) {
                const { error: e2 } = await client.from('profiles').update(fila).eq('id', data.user.id);
                errPerfil = e2;
                break;
            }
            // Nombre de usuario (código de amiga) ya tomado → se genera otro solo
            if (e1.code === '23505' && /codigo_referido/i.test(String(e1.message || ''))) {
                const raiz = (codigo || 'AMIGA').slice(0, 5).replace(/[^A-Z0-9]/g, '') || 'AMIGA';
                codigo = (raiz + String(Math.floor(10 + Math.random() * 89))).slice(0, 8);
                fila.codigo_referido = codigo;
                continue;
            }
            break;
        }
        if (errPerfil) return { error: 'perfil: ' + (errPerfil.message || errPerfil.code || 'error') };

        /* La cuenta nace verificada (correo + WhatsApp confirmados antes de crearla).
           Si por lo que sea quedó 'pendiente', se recalcula desde la evidencia. */
        try {
            const { data: p } = await client.from('profiles').select('verificacion_estado').eq('id', data.user.id).maybeSingle();
            if (p && p.verificacion_estado !== 'completa') {
                await client.rpc('recalcular_verificacion', { p_uid: data.user.id });
                const { data: p2 } = await client.from('profiles').select('verificacion_estado').eq('id', data.user.id).maybeSingle();
                if (p2 && p2.verificacion_estado !== 'completa') return { error: 'cuenta_quedo_sin_verificar' };
            }
        } catch (_e) { /* si no se pudo comprobar, seguimos */ }
    }
    return { data, needsVerification: true };
}

// 🎁 Bienvenida (30-sep-2026): al crear la cuenta verificada, mandar el cupón de 10% por WhatsApp.
async function enviarCuponBienvenida(tel, nombre, userId) {
    try {
        const r = await fetch(SUPABASE_URL + '/functions/v1/bienvenida-cupon', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': 'Bearer ' + SUPABASE_ANON_KEY
            },
            body: JSON.stringify({ telefono: tel, nombre: nombre || '', user_id: userId || null })
        });
        return await r.json();
    } catch (e) {
        console.log('bienvenida-cupon', String(e));
        return { ok: false };
    }
}

// ===== AUTH — Login =====",
async function loginUser(email, password) {
    const client = sb();
    if (!client) return { error: 'Supabase no conectado' };
    
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) return { error: error.message };
    return { data };
}

// ===== AUTH — Logout =====
async function logoutUser() {
    const client = sb();
    if (client) await client.auth.signOut();
    currentUser = null;
    try { reiniciarPedidosEnVivo(); } catch (_e) { }
    try { pintarCuponSegunSesion(); } catch (_e) { }
    wishlist.clear();
    updateAuthUI();
    closeAllModals();
    showToast('Sesión cerrada');
}

// ===== AUTH — Password Reset =====
async function resetPassword(email) {
    const client = sb();
    if (!client) return { error: 'Supabase no conectado' };
    const { error } = await client.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin + '/'
    });
    return { error: error?.message };
}

// ===== AUTH — Check Session =====
async function checkSession() {
    if (!isSupabaseReady) checkSupabase();
    const client = sb();
    if (!client) return;
    setupPasswordRecovery();
    
    const { data: { session } } = await client.auth.getSession();
    if (session?.user) {
        currentUser = session.user;
        await loadProfile();
        await loadWishlist();
    }
    updateAuthUI();
    try { pedidosEnVivo(); } catch (_e) { }
}

// ===== PROFILE — Load =====
async function loadProfile() {
    if (!currentUser) return;
    const client = sb();
    const { data } = await client.from('profiles').select('*').eq('id', currentUser.id).single();
    if (data) {
        currentUser.profile = data;
        $('profile-name').value = data.name || '';
        $('profile-email').value = data.email || currentUser.email;
        $('profile-phone').value = data.phone || '';
        $('profile-address').value = data.address || '';
        $('profile-city').value = data.city || '';
        // 👤 Código de amiga (30-sep-2026): el "nombre de usuario" elegido al crear la cuenta.
        const codigoEl = $('perfil-codigo-referido');
        if (codigoEl) codigoEl.textContent = data.codigo_referido || '—';
    }
}

// ===== PROFILE — Pestañas (perfil / mis cupones) =====
function cambiarTabPerfil(tab) {
    document.querySelectorAll('.profile-tab').forEach(b => {
        b.classList.toggle('profile-tab--active', b.dataset.tab === tab);
    });
    const perfil = $('tab-perfil');
    const cupones = $('tab-cupones');
    if (perfil) perfil.style.display = tab === 'perfil' ? '' : 'none';
    if (cupones) {
        cupones.style.display = tab === 'cupones' ? '' : 'none';
        if (tab === 'cupones') cargarMisCupones();
    }
}

function copiarCodigoAmiga() {
    const codigo = ($('perfil-codigo-referido')?.textContent || '').trim();
    if (!codigo || codigo === '—') { showToast('Todavía no tenés código de amiga'); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(codigo).then(() => showToast('📋 Código copiado: ' + codigo));
    } else {
        showToast('Tu código: ' + codigo);
    }
}

// 🎟️ "Mis cupones": lista los cupones de la clienta (por su teléfono del perfil).
async function cargarMisCupones() {
    const lista = $('mis-cupones-lista');
    if (!lista) return;
    const tel = (currentUser?.profile?.phone || $('profile-phone')?.value || '').trim();
    if (!tel) {
        lista.innerHTML = '<div style="text-align:center;color:var(--gray-400);padding:20px;font-size:.9rem;">Agregá tu teléfono en "Mi perfil" para ver tus cupones 💛</div>';
        return;
    }
    lista.innerHTML = '<div style="text-align:center;color:var(--gray-400);padding:20px;font-size:.9rem;">Cargando tus cupones…</div>';
    try {
        const r = await fetch(SUPABASE_URL + '/functions/v1/cupones', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY, 'Authorization': 'Bearer ' + SUPABASE_ANON_KEY },
            body: JSON.stringify({ accion: 'listar', telefono: tel, user_id: (u && u.id) || null })
        });
        const d = await r.json().catch(() => ({}));
        const cupones = (d && d.ok && Array.isArray(d.cupones)) ? d.cupones : [];
        if (!cupones.length) {
            lista.innerHTML = '<div style="text-align:center;color:var(--gray-400);padding:24px;font-size:.9rem;">Todavía no tenés cupones 🎟️<br><small>Te avisamos por WhatsApp cuando te regalemos uno 💛</small></div>';
            return;
        }
        lista.innerHTML = cupones.map(c => {
            const usado = !!c.usado_en;
            const vencido = c.expira_en && new Date(c.expira_en) < new Date();
            const estado = usado ? 'Usado' : (vencido ? 'Vencido' : 'Activo');
            const color = usado || vencido ? '#b3a5a2' : '#1a7f4b';
            const fecha = c.expira_en ? new Date(c.expira_en).toLocaleDateString('es-SV', { day: 'numeric', month: 'short' }) : '';
            return `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 14px;border:1.5px solid #eee;border-radius:12px;background:${usado || vencido ? '#fafafa' : '#f4fbf6'};">
                <div style="min-width:0;">
                    <div style="font-weight:700;letter-spacing:1px;">${c.codigo}</div>
                    <div style="font-size:.8rem;color:#6a5a56;">${Number(c.valor)}% de descuento${c.tope ? ' · tope $' + Number(c.tope).toFixed(2) : ''}</div>
                    ${fecha ? `<div style="font-size:.72rem;color:#a08a86;">Vence ${fecha}</div>` : ''}
                </div>
                <span style="font-size:.72rem;font-weight:700;color:${color};white-space:nowrap;">${estado}</span>
            </div>`;
        }).join('');
    } catch (_e) {
        lista.innerHTML = '<div style="text-align:center;color:var(--gray-400);padding:20px;font-size:.9rem;">No pudimos cargar tus cupones. Intentá de nuevo 💗</div>';
    }
}

// ===== PROFILE — Save =====
async function saveProfile(data) {
    if (!currentUser) return { error: 'No has iniciado sesión' };
    const client = sb();
    const { error } = await client.from('profiles').upsert({
        id: currentUser.id,
        ...data,
        updated_at: new Date().toISOString()
    });
    if (error) return { error: error.message };
    currentUser.profile = { ...currentUser.profile, ...data };
    showToast('Perfil actualizado ✅');
    return { success: true };
}

// ===== ORDERS — Create =====
// ===== STOCK: descontar inventario automáticamente al vender =====
async function decreaseStock(items) {
    try {
        for (const item of items) {
            const qty = item.qty || 1;
            // Leer stock actual
            const r = await fetch(SUPABASE_URL + '/rest/v1/inventory?select=stock&id=eq.' + item.id, {
                headers: {
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': 'Bearer ' + SUPABASE_ANON_KEY
                }
            });
            const rows = await r.json().catch(() => []);
            const current = Array.isArray(rows) && rows.length ? (Number(rows[0].stock) || 0) : 0;
            const nuevo = Math.max(0, current - qty);
            await fetch(SUPABASE_URL + '/rest/v1/inventory?id=eq.' + item.id, {
                method: 'PATCH',
                headers: {
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': 'Bearer ' + SUPABASE_ANON_KEY,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ stock: nuevo, updated_at: new Date().toISOString() })
            });
            // Actualizar en memoria (para que desaparezca al instante)
            const prod = products.find(p => p.id === item.id);
            if (prod) prod.stock = nuevo;
        }
        // Re-render para ocultar agotados inmediatamente
        if (typeof renderProducts === 'function') renderProducts(currentFilter);
    } catch (e) {
        console.log('Error descontando stock:', e.message);
    }
}

async function createOrder(items, total, delivery = {}) {
    if (!currentUser) return { error: 'Inicia sesión para comprar' };
    const client = sb();
    const { data, error } = await client.from('orders').insert({
        user_id: currentUser.id,
        items,
        total,
        status: 'pendiente',
        // Fase 1 entregas: persistir datos de entrega (caso suelto #1 del reporte caos)
        delivery_type: delivery.deliveryType || 'retiro-punto',
        delivery_fee: delivery.fee || 0,
        delivery_point: delivery.point || null,
        customer_name: delivery.name || null,
        customer_phone: delivery.phone || null,
        reference: delivery.reference || null
    }).select().single();
    return { data, error: error?.message };
}

// ===== ORDERS — Load =====
async function loadOrders() {
    if (!currentUser) return [];
    const client = sb();
    const { data } = await client.from('orders')
        .select('*')
        .eq('user_id', currentUser.id)
        .order('created_at', { ascending: false });
    return data || [];
}

/* 🔴 PEDIDOS EN VIVO (16-dic-2026): si el paquete cambia de estado o el pago se
   confirma, el modal «Mis pedidos» se repinta solo — sin recargar la página. */
function reiniciarPedidosEnVivo() {
    const client = sb();
    try {
        if (client && window.__rtPedidosCliente) client.removeChannel(window.__rtPedidosCliente);
    } catch (_e) { }
    window.__rtPedidosCliente = null;
    window.__rtPedidosUid = null;
    clearTimeout(window.__rtPedidosT);
}

async function pedidosEnVivo() {
    const client = sb();
    if (!client || !currentUser) return;
    const uid = currentUser.id;
    if (window.__rtPedidosUid === uid) return;
    reiniciarPedidosEnVivo();
    window.__rtPedidosUid = uid;
    /* El token de la sesión se le pasa al socket ANTES de suscribir: si no,
       el canal puede quedar con el rol anónimo y la RLS no le manda nada. */
    try {
        const ses = await client.auth.getSession();
        const tok = ses && ses.data && ses.data.session ? ses.data.session.access_token : null;
        if (tok && client.realtime && typeof client.realtime.setAuth === 'function') {
            try { await client.realtime.setAuth(tok); } catch (_e) { }
        }
    } catch (_e) { }
    const refrescar = () => {
        const m = document.getElementById('orders-modal');
        if (!m || !m.classList.contains('modal--open')) return;   // solo si está mirando «Mis pedidos»
        clearTimeout(window.__rtPedidosT);
        window.__rtPedidosT = setTimeout(() => { try { renderOrders(); } catch (_e) { } }, 300);
    };
    try {
        window.__rtPedidosCliente = client.channel('pedidos-cliente-' + uid)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: 'user_id=eq.' + uid }, refrescar)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'despachos' }, refrescar)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'incidencias_entrega' }, refrescar)
            .subscribe((status) => {
                if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
                    if (window.__rtPedidosUid === uid) {
                        window.__rtPedidosUid = null;
                        setTimeout(() => { try { pedidosEnVivo(); } catch (_e) { } }, 3000);
                    }
                }
            });
    } catch (_e) { window.__rtPedidosUid = null; }
}

// ===== WISHLIST — Add/Remove =====
async function toggleWishlist(productId) {
    if (!currentUser) {
        showToast('Inicia sesión para guardar favoritos');
        openModal('login');
        return;
    }
    
    const client = sb();
    if (wishlist.has(productId)) {
        await client.from('wishlists').delete()
            .eq('user_id', currentUser.id)
            .eq('product_id', productId);
        wishlist.delete(productId);
        showToast('💔 Se quitó de tus favoritos');
    } else {
        await client.from('wishlists').insert({
            user_id: currentUser.id,
            product_id: productId
        });
        wishlist.add(productId);
        showToast('❤️ Se agregó a tus favoritos');
    }
    updateWishlistUI();
    renderProducts(currentFilter);
}

// ===== WISHLIST — Load =====
async function loadWishlist() {
    if (!currentUser) return;
    const client = sb();
    const { data } = await client.from('wishlists').select('product_id').eq('user_id', currentUser.id);
    wishlist = new Set(data?.map(d => d.product_id) || []);
    updateWishlistUI();
}

// ===== WISHLIST — Get wishlist product data =====
function getWishlistProducts() {
    return products.filter(p => wishlist.has(p.id));
}

// ===== RENDER PRODUCTS =====
// ============================================================
// 🗂️ GRUPOS DE CATEGORÍAS (23-sep-2026)
// Un botón puede mostrar VARIAS categorías juntas:
// "Belleza" muestra Maquillaje + Skincare + Belleza ✅
// ============================================================
const GRUPOS_CATEGORIA = {
    belleza: ['belleza', 'maquillaje', 'skincare'],
};
function productosDelFiltro(filter) {
    if (filter === 'all') return products;
    const grupo = GRUPOS_CATEGORIA[filter];
    if (grupo) {
        return products.filter(p => grupo.includes(String(p.category || '').toLowerCase()));
    }
    return products.filter(p => p.category === filter);
}
// Muestra u oculta los sub-filtros (dentro de Belleza) y marca el botón correcto
function actualizarSubfiltros(filter) {
    const sub = document.getElementById('subfiltros-belleza');
    if (!sub) return;
    const esBelleza = ['belleza', 'maquillaje', 'skincare'].includes(filter);
    sub.style.display = esBelleza ? '' : 'none';
    sub.querySelectorAll('.filter-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.filter === filter);
    });
    if (esBelleza) {
        // el chip principal de "Belleza" queda marcado
        document.querySelectorAll('.filter-btn:not(.filter-btn--sub)').forEach(b => b.classList.remove('active'));
        document.querySelector('.filter-btn[data-filter="belleza"]')?.classList.add('active');
    }
}

function renderProducts(filter) {
    const filtered = productosDelFiltro(filter);
    // Mostrar TODOS: los agotados aparecen con etiqueta roja y compra bloqueada
    
    productsGrid.innerHTML = filtered.map((p, posicion) => {
        const isFav = wishlist.has(p.id);
        const agotado = (p.stock || 0) <= 0;
        // Reservada por otro cliente (reserva activa de 5 min que no es la mía)
        const reservadaPorOtro = !agotado && p.reservadoHasta && new Date(p.reservadoHasta) > new Date() && p.reservadoToken !== sessionToken();
        const bloqueado = agotado || reservadaPorOtro;
        return `
        <div class="product-card ${bloqueado ? 'product-card--agotado' : ''}" data-id="${p.id}" style="cursor:pointer;">
            <button class="wish-btn ${isFav ? 'wish-btn--active' : ''}" data-id="${p.id}" aria-label="Favoritos">
                <i class="${isFav ? 'fas' : 'far'} fa-heart"></i>
            </button>
            <div class="product-card__img ${p.imgClass}">
                <span class="product-card__placeholder" aria-hidden="true" onclick="event.stopPropagation(); if(this.parentElement.classList.contains('foto-error')) reintentarFoto(this.parentElement);">${p.emoji}</span>
                ${p.image ? `<img src="${p.image}" alt="${p.name}" class="product-card__photo" loading="${posicion < 6 ? 'eager' : 'lazy'}"${posicion < 2 ? ' fetchpriority="high"' : ''} decoding="async" onload="fotoCargada(this)" onerror="fotoFallo(this)">` : ''}
                <button class="product-card__zoom" type="button" title="Ampliar foto" aria-label="Ampliar foto" onclick="event.stopPropagation(); abrirZoomProducto(${p.id}, 0)"><i class="fas fa-search-plus"></i></button>
                ${p.badge ? `<span class="badge">${p.badge}</span>` : ''}
                ${p.condition === 'segunda-mano' ? `<span class="badge badge--condition">♻️ Segunda mano</span>` : ''}
                ${p.condition === 'como-nuevo' ? `<span class="badge badge--condition">✨ Como nuevo</span>` : ''}
                ${agotado ? `<span class="badge badge--agotado">❌ AGOTADO</span>` : ''}
                ${reservadaPorOtro ? `<span class="badge badge--agotado">🔒 RESERVADA</span>` : ''}
            </div>
            ${(p.images && p.images.length > 1) ? `<div class="product-card__thumbs" onclick="event.stopPropagation()">${p.images.map((url, ti) => `
                <img src="${url}" class="product-card__thumb ${ti === 0 ? 'product-card__thumb--active' : ''}" data-idx="${ti}" onclick="switchProductPhoto(${p.id}, ${ti}, this)" alt="" loading="lazy">`).join('')}
            </div>` : ''}
            <div class="product-card__body">
                <div class="product-card__category">${capitalize(p.category)}</div>
                <div class="product-card__name">${p.name}</div>
                ${p.colors ? `<div class="product-card__colors" title="${p.colors}">${p.colors.split(',').map(c => `<span class="product-color-dot" style="background:${colorHex(c.trim())}"></span>`).join('')}<small>${p.colors}</small></div>` : ''}
                <div class="product-card__price">
                    <span class="current">$${p.price.toFixed(2)}</span>
                    ${p.originalPrice ? `<span class="original">$${p.originalPrice.toFixed(2)}</span>` : ''}
                </div>
                ${agotado
                    ? `<div class="agotado-msg">❌ Agotado — pronto reponemos</div>`
                    : `<button class="add-to-cart" data-id="${p.id}">
                    <i class="fas fa-shopping-bag"></i> Añadir
                </button>`}
                ${p.id === 6 && !agotado ? `<button class="add-to-cart buy-now-wompi" data-id="${p.id}" style="display:block;text-align:center;margin-top:8px;padding:10px;background:#ff9686;color:white;border-radius:10px;font-size:0.8rem;font-weight:500;border:none;cursor:pointer;width:100%;">⚡ Comprar ahora</button>` : ''}
            </div>
        </div>`;
    }).join('');

    // Attach events
    document.querySelectorAll('.add-to-cart').forEach(btn => {
        btn.addEventListener('click', e => { e.stopPropagation(); addToCart(parseInt(btn.dataset.id)); });
    });
    document.querySelectorAll('.wish-btn').forEach(btn => {
        btn.addEventListener('click', e => { e.stopPropagation(); toggleWishlist(parseInt(btn.dataset.id)); });
    });
}

function capitalize(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

// ===== CATEGORY CARD / FILTER LINK CLICKS =====
document.querySelectorAll('.cat-card, .filter-link').forEach(el => {
    el.addEventListener('click', function(e) {
        if (this.classList.contains('filter-link')) e.preventDefault();
        const filter = this.dataset.filter;
        document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
        document.querySelector(`.filter-btn[data-filter="${filter}"]`)?.classList.add('active');
        currentFilter = filter;
        actualizarSubfiltros(filter);
        renderProducts(filter);
        document.getElementById('tienda').scrollIntoView({ behavior: 'smooth' });
    });
});

// ===== FOTOS EN EL CELULAR (22-sep-2026) =====
// Antes: mientras la foto cargaba quedaba un hueco blanco, y si fallaba se borraba sin avisar.
// Ahora: se ve el icono del producto, avisa si falla y se puede reintentar tocando.
function fotoCargada(img) {
    img.classList.add('cargada');
    const caja = img.parentElement;
    if (caja) { caja.classList.add('con-foto'); caja.classList.remove('foto-error'); }
}
function fotoFallo(img) {
    const caja = img.parentElement;
    if (!caja) return;
    img.classList.remove('cargada');
    img.style.display = 'none';
    caja.classList.add('foto-error');
    // Un reintento automático (por si fue un parpadeo de la red)
    if (!caja.dataset.reintento) {
        caja.dataset.reintento = '1';
        setTimeout(() => { reintentarFoto(caja); }, 1800);
    }
}
function reintentarFoto(caja) {
    const img = caja && caja.querySelector('.product-card__photo');
    if (!img) return;
    caja.classList.remove('foto-error');
    delete caja.dataset.reintento;
    img.style.display = '';
    img.src = img.src.split('?')[0] + '?r=' + Date.now();
}

// ════════════════════════════════════════════════════════════════════
// 🎠 CARRUSEL DE IMÁGENES DE LA PORTADA (23-sep-2026)
// Fotos que van pasando solas, detrás del logo grande y del texto.
// 👉 PARA CAMBIARLAS: reemplazá esta lista por las fotos que mande Cindy
//    (pueden ser las direcciones de la tienda o archivos en assets/)
// ════════════════════════════════════════════════════════════════════
const HERO_IMAGENES = [
    // 📸 Fotos elegidas por Cindy (23-sep-2026) — imágenes libres de derechos.
    // Van pasando EN ESTE ORDEN, cada 7 segundos ✅
    'https://lizybztwnlrlvsrmgnug.supabase.co/storage/v1/object/public/productos/portada/hero-1.jpg',            // 1) chica con bolsas de compras
    'https://lizybztwnlrlvsrmgnug.supabase.co/storage/v1/object/public/productos/portada/hero-4.jpg',            // 2) labios rojos con brochita (maquillaje)
    'https://lizybztwnlrlvsrmgnug.supabase.co/storage/v1/object/public/productos/portada/hero-2.jpg',            // 3) rutina de skincare (espejo)
    'https://lizybztwnlrlvsrmgnug.supabase.co/storage/v1/object/public/productos/portada/categoria-accesorios.jpg', // 4) manos con anillos
    'https://lizybztwnlrlvsrmgnug.supabase.co/storage/v1/object/public/productos/portada/hero-3.jpg',            // 5) chicas con parches de skincare
];
const HERO_SEGUNDOS = 7;   // cada cuántos segundos cambia la foto

// 🎬 Video que arranca el carrusel (23-sep-2026) — se ve primero y después siguen las fotos.
// Sin audio (así los navegadores lo dejan arrancar solo ✅). Para quitarlo: dejalo en '' ✅
const HERO_VIDEO = '';   // (23-sep-2026) Cindy prefirió la portada solo con fotos: se ve más limpio ✅
const HERO_VIDEO_MAX = 9;  // segundos máximos del video (por si no avisa que terminó)

function iniciarCarruselHero() {
    const caja = document.getElementById('hero-carrusel');
    if (!caja) return;

    // 1) Preparo TODAS las fotos
    HERO_IMAGENES.forEach((url) => {
        const img = document.createElement('img');
        img.src = url;
        img.alt = '';
        caja.appendChild(img);
    });
    const imgs = caja.querySelectorAll('img');
    if (!imgs.length) return;

    let i = 0, t = null;
    const menosMovimiento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const parar = () => { if (t) { clearInterval(t); t = null; } };
    const pasar = () => {
        imgs[i].classList.remove('activa');
        i = (i + 1) % imgs.length;
        imgs[i].classList.add('activa');
    };
    const arrancar = () => { if (!t && imgs.length > 1) t = setInterval(pasar, HERO_SEGUNDOS * 1000); };

    // 2) Las fotos empiezan (después del video, o de una si no hay video)
    let empezaron = false;
    const empezarFotos = () => {
        if (empezaron) return;
        empezaron = true;
        imgs[0].classList.add('activa');
        if (!menosMovimiento) arrancar();
        // Si sale de la pestaña, se pausa (no gasta datos ni batería)
        document.addEventListener('visibilitychange', () => document.hidden ? parar() : arrancar());
    };

    // 3) 🎬 El video va primero
    if (HERO_VIDEO && !menosMovimiento) {
        const vid = document.createElement('video');
        vid.src = HERO_VIDEO;
        vid.muted = true;
        vid.defaultMuted = true;
        vid.playsInline = true;
        vid.setAttribute('muted', '');
        vid.setAttribute('playsinline', '');
        vid.preload = 'auto';
        vid.style.opacity = '0';
        caja.insertBefore(vid, caja.firstChild);

        let yaPaso = false;
        const pasarALasFotos = () => {
            if (yaPaso) return;
            yaPaso = true;
            vid.classList.remove('activa');
            empezarFotos();
        };
        vid.addEventListener('loadeddata', () => vid.classList.add('activa'));
        vid.addEventListener('ended', pasarALasFotos);
        vid.addEventListener('error', pasarALasFotos);
        const arranque = vid.play();
        if (arranque && arranque.then) {
            arranque.then(() => {
                vid.classList.add('activa');
                setTimeout(pasarALasFotos, HERO_VIDEO_MAX * 1000);
            }).catch(pasarALasFotos);   // si el navegador no lo deja arrancar solo → directo a las fotos
        } else {
            setTimeout(pasarALasFotos, HERO_VIDEO_MAX * 1000);
        }
    } else {
        empezarFotos();
    }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciarCarruselHero);
else iniciarCarruselHero();

// ===== GALERÍA DE FOTOS =====
function switchProductPhoto(id, idx, el) {
    const product = products.find(p => p.id === id);
    if (!product || !product.images || !product.images[idx]) return;
    const card = el.closest('.product-card');
    const photo = card?.querySelector('.product-card__photo');
    if (photo) {
        photo.src = product.images[idx];
        photo.removeAttribute('onerror');
    }
    card?.querySelectorAll('.product-card__thumb').forEach(t => t.classList.remove('product-card__thumb--active'));
    el.classList.add('product-card__thumb--active');
}

// ===== MODAL DETALLE PRODUCTO =====
let detailProduct = null;
let detailPhotoIdx = 0;
let detailSize = null;

function openDetailModal(id) {
    const p = products.find(x => x.id === id);
    if (!p) return;
    // Cerrar cualquier otro overlay abierto (carrito, login, checkout)
    try { closeCart?.(); } catch (e) {}
    try { closeAllModals?.(); } catch (e) {}
    try { closeCheckoutModal?.(); } catch (e) {}
    detailProduct = p;
    detailPhotoIdx = 0;
    detailSize = null;
    $('detail-category').textContent = capitalize(p.category);
    // Condición del producto (si aplica)
    const condLabel = p.condition === 'nuevo' ? '🆕 Nuevo' :
        p.condition === 'segunda-mano' ? '♻️ De segunda mano' :
        p.condition === 'como-nuevo' ? '✨ De segunda mano como nuevo' : '';
    $('detail-condition').textContent = condLabel;
    $('detail-condition').style.display = condLabel ? 'inline-block' : 'none';
    $('detail-name').textContent = p.name;
    $('detail-price').textContent = '$' + p.price.toFixed(2);
    $('detail-original').textContent = p.originalPrice ? '$' + p.originalPrice.toFixed(2) : '';
    $('detail-desc').textContent = p.description || 'Sin descripción por ahora.';
    // Tallas
    const sizesBox = $('detail-sizes');
    if (p.sizes && p.sizes.length) {
        sizesBox.innerHTML = '<div class="detail__sizes-label">Tallas:</div>' + p.sizes.map(s =>
            `<button class="detail__size-btn" data-size="${s}" onclick="selectDetailSize(this, '${s}')">${s}</button>`).join('');
        sizesBox.style.display = '';
    } else {
        sizesBox.innerHTML = '';
        sizesBox.style.display = 'none';
    }
    // Colores
    const colorsBox = $('detail-colors');
    if (p.colors) {
        colorsBox.innerHTML = '<div class="detail__colors-label">Colores:</div>' + p.colors.split(',').map(c => c.trim()).map(c =>
            `<span class="product-color-dot" style="background:${colorHex(c)}" title="${c}"></span>`).join('') +
            `<small style="margin-left:6px;">${p.colors}</small>`;
        colorsBox.style.display = '';
    } else {
        colorsBox.style.display = 'none';
    }
    // Stock
    const reservadaOtro = p.reservadoHasta && new Date(p.reservadoHasta) > new Date() && p.reservadoToken !== sessionToken();
    const agotadoModal = (p.stock || 0) <= 0 || reservadaOtro;
    $('detail-stock').textContent = reservadaOtro ? '🔒 Reservada por otra persona' : (agotadoModal ? '❌ Agotado' : (p.stock <= 3 ? `⚠️ Solo quedan ${p.stock}` : `✅ Disponible (${p.stock})`));
    $('detail-stock').style.color = agotadoModal ? '#d32f2f' : (p.stock <= 3 ? '#e67e22' : '#27ae60');
    // Botones: si está agotado, mostrar mensaje rojo y ocultar compra
    $('detail-add-cart').style.display = agotadoModal ? 'none' : '';
    $('detail-buy-now').style.display = agotadoModal ? 'none' : '';
    $('detail-agotado-msg').style.display = agotadoModal ? 'block' : 'none';
    // Galería
    const imgs = p.images && p.images.length ? p.images : (p.image ? [p.image] : []);
    if (imgs.length) {
        $('detail-photo').src = imgs[0];
        $('detail-photo').style.display = '';
        $('detail-thumbs').innerHTML = imgs.length > 1 ? imgs.map((url, i) =>
            `<img src="${url}" class="detail__thumb ${i === 0 ? 'detail__thumb--active' : ''}" onclick="switchDetailPhoto(${i}, this)" alt="">`).join('') : '';
    } else {
        $('detail-photo').style.display = 'none';
        $('detail-thumbs').innerHTML = `<span style="font-size:4rem;padding:40px;">${p.emoji || '🛍️'}</span>`;
    }
    $('detail-overlay').style.display = 'block';
    $('detail-modal').style.display = 'grid';
    // Forzar visibilidad directa (sin depender de clases CSS)
    $('detail-modal').style.opacity = '1';
    $('detail-modal').style.pointerEvents = 'auto';
    // Transform según pantalla: desktop centrado, móvil con media query (translateX)
    if (window.innerWidth > 700) {
        $('detail-modal').style.transform = 'translate(-50%, -50%) scale(1)';
    } else {
        $('detail-modal').style.transform = '';
    }
    $('detail-modal').classList.add('modal--open');
    $('detail-overlay').classList.add('open');
    document.body.style.overflow = 'hidden';
}

function closeDetailModal() {
    $('detail-overlay').style.display = 'none';
    $('detail-modal').style.display = 'none';
    $('detail-modal').style.opacity = '0';
    $('detail-modal').classList.remove('modal--open');
    $('detail-overlay').classList.remove('open');
    document.body.style.overflow = '';
    detailProduct = null;
}

function switchDetailPhoto(idx, el) {
    detailPhotoIdx = idx;
    if (!detailProduct) return;
    const imgs = detailProduct.images && detailProduct.images.length ? detailProduct.images : [detailProduct.image];
    $('detail-photo').src = imgs[idx];
    document.querySelectorAll('.detail__thumb').forEach(t => t.classList.remove('detail__thumb--active'));
    el.classList.add('detail__thumb--active');
}

// ===== ZOOM / LIGHTBOX =====
let zoomIndex = 0, zoomScale = 1, zoomTx = 0, zoomTy = 0;
let zoomDragging = false, zoomStartX = 0, zoomStartY = 0, touchDist = 0;

let zoomListaManual = null;   // cuando el zoom se abre desde una tarjeta de la tienda
function abrirZoomProducto(id, idx) {
    const p = products.find(x => x.id === id);
    if (!p) return;
    const imgs = (p.images && p.images.length) ? p.images : (p.image ? [p.image] : []);
    if (!imgs.length) { showToast('📷 Este producto todavía no tiene foto'); return; }
    zoomListaManual = imgs;
    openZoom(idx);
}

function zoomImagesList() {
    if (zoomListaManual && zoomListaManual.length) return zoomListaManual;
    if (!detailProduct) return [];
    return detailProduct.images && detailProduct.images.length
        ? detailProduct.images
        : (detailProduct.image ? [detailProduct.image] : []);
}

function applyZoomTransform() {
    $('zoom-photo').style.transform = 'translate(' + zoomTx + 'px,' + zoomTy + 'px) scale(' + zoomScale + ')';
}

function resetZoom() { zoomScale = 1; zoomTx = 0; zoomTy = 0; applyZoomTransform(); }

function openZoom(idx) {
    const imgs = zoomImagesList();
    if (!imgs.length) return;
    zoomIndex = Math.min(idx, imgs.length - 1);
    resetZoom();
    $('zoom-photo').src = imgs[zoomIndex];
    const multi = imgs.length > 1;
    $('zoom-counter').textContent = multi ? (zoomIndex + 1) + ' / ' + imgs.length : '';
    $('zoom-counter').style.display = multi ? '' : 'none';
    $('zoom-prev').style.display = multi ? '' : 'none';
    $('zoom-next').style.display = multi ? '' : 'none';
    $('zoom-overlay').classList.add('open');
    document.body.style.overflow = 'hidden';
}

function closeZoom() {
    zoomListaManual = null;
    $('zoom-overlay').classList.remove('open');
    if (!$('detail-modal').classList.contains('modal--open')) document.body.style.overflow = '';
}

function zoomStep(dir) {
    const imgs = zoomImagesList();
    if (imgs.length < 2) return;
    zoomIndex = (zoomIndex + dir + imgs.length) % imgs.length;
    $('zoom-photo').src = imgs[zoomIndex];
    resetZoom();
    $('zoom-counter').textContent = (zoomIndex + 1) + ' / ' + imgs.length;
}

function toggleZoom() {
    if (zoomScale > 1) { resetZoom(); }
    else { zoomScale = 2.5; zoomTx = 0; zoomTy = 0; applyZoomTransform(); }
}

// Abrir al hacer clic en la foto principal del modal de detalle
$('detail-photo').addEventListener('click', () => openZoom(detailPhotoIdx));

// Cerrar: botón X, clic fuera de la imagen, tecla Escape
$('zoom-close').addEventListener('click', closeZoom);
$('zoom-overlay').addEventListener('click', (e) => {
    if (e.target === $('zoom-overlay') || e.target === $('zoom-stage')) closeZoom();
});
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && $('zoom-overlay').classList.contains('open')) closeZoom();
});

// Botones de zoom
$('zoom-in').addEventListener('click', () => {
    zoomScale = Math.min(6, zoomScale * 1.4); applyZoomTransform();
});
$('zoom-out').addEventListener('click', () => {
    zoomScale = Math.max(1, zoomScale / 1.4);
    if (zoomScale === 1) { zoomTx = 0; zoomTy = 0; }
    applyZoomTransform();
});
$('zoom-reset').addEventListener('click', resetZoom);
$('zoom-prev').addEventListener('click', () => zoomStep(-1));
$('zoom-next').addEventListener('click', () => zoomStep(1));

// Rueda del mouse para zoom (sobre la imagen)
$('zoom-stage').addEventListener('wheel', (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    zoomScale = Math.min(6, Math.max(1, zoomScale * factor));
    if (zoomScale === 1) { zoomTx = 0; zoomTy = 0; }
    applyZoomTransform();
}, { passive: false });

// Doble clic: acercar / alejar
$('zoom-photo').addEventListener('dblclick', (e) => { e.preventDefault(); toggleZoom(); });

// Arrastrar para mover la imagen cuando hay zoom (mouse)
$('zoom-stage').addEventListener('mousedown', (e) => {
    if (zoomScale <= 1) return;
    zoomDragging = true;
    zoomStartX = e.clientX - zoomTx;
    zoomStartY = e.clientY - zoomTy;
    e.preventDefault();
});
window.addEventListener('mousemove', (e) => {
    if (!zoomDragging) return;
    zoomTx = e.clientX - zoomStartX;
    zoomTy = e.clientY - zoomStartY;
    applyZoomTransform();
});
window.addEventListener('mouseup', () => { zoomDragging = false; });

// Soporte táctil: pellizco para zoom + dedo para mover
$('zoom-stage').addEventListener('touchstart', (e) => {
    if (e.touches.length === 1 && zoomScale > 1) {
        zoomDragging = true;
        const t = e.touches[0];
        zoomStartX = t.clientX - zoomTx;
        zoomStartY = t.clientY - zoomTy;
    } else if (e.touches.length === 2) {
        zoomDragging = false;
        touchDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    }
}, { passive: true });
$('zoom-stage').addEventListener('touchmove', (e) => {
    if (e.touches.length === 2 && touchDist > 0) {
        const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
        zoomScale = Math.min(6, Math.max(1, zoomScale * (d / touchDist)));
        touchDist = d;
        if (zoomScale === 1) { zoomTx = 0; zoomTy = 0; }
        applyZoomTransform();
    } else if (e.touches.length === 1 && zoomDragging) {
        const t = e.touches[0];
        zoomTx = t.clientX - zoomStartX;
        zoomTy = t.clientY - zoomStartY;
        applyZoomTransform();
    }
}, { passive: true });
$('zoom-stage').addEventListener('touchend', () => { zoomDragging = false; touchDist = 0; });

function selectDetailSize(btn, size) {
    detailSize = size;
    document.querySelectorAll('.detail__size-btn').forEach(b => b.classList.remove('detail__size-btn--active'));
    btn.classList.add('detail__size-btn--active');
}

$('detail-close').addEventListener('click', closeDetailModal);
$('detail-overlay').addEventListener('click', closeDetailModal);
// Delegación: clic en cualquier tarjeta de producto abre el modal
document.addEventListener('click', (e) => {
    const card = e.target.closest('.product-card');
    if (!card) return;
    // No abrir si el clic fue en botones internos (añadir, favorito, miniaturas)
    if (e.target.closest('.add-to-cart') || e.target.closest('.wish-btn') || e.target.closest('.product-card__thumb')) return;
    const id = parseInt(card.dataset.id);
    if (id && typeof openDetailModal === 'function') openDetailModal(id);
});
$('detail-add-cart').addEventListener('click', () => {
    if (!detailProduct) return;
    if (detailProduct.sizes && detailProduct.sizes.length && !detailSize) {
        showToast('⚠️ Elegí una talla primero');
        return;
    }
    addToCart(detailProduct.id, detailSize);
    closeDetailModal();
});
$('detail-buy-now').addEventListener('click', () => {
    if (!detailProduct) return;
    if (detailProduct.sizes && detailProduct.sizes.length && !detailSize) {
        showToast('⚠️ Elegí una talla primero');
        return;
    }
    addToCart(detailProduct.id, detailSize);
    closeDetailModal();
    openCheckoutModal();   // FPP primero (¿cómo quieres pagar?), la puerta FIC viene después
});

// ===== CART OPERATIONS =====
// ═══ RESERVA REAL DE 5 MINUTOS (21-sep-2026) ═══
// Antes la tienda MOSTRABA "reservada" pero nadie creaba la reserva. Ahora sí:
// al agregar al carrito se aparta el producto por 5 minutos para esa clienta.
async function reservarMiCarrito(items) {
    if (!items || !items.length) return;
    try {
        await fetch(STOCK_API_URL + '/reservar', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                items: items.map(i => ({ id: i.id, qty: i.qty || 1 })),
                token: sessionToken(),
                minutos: RESERVA_MINUTOS
            })
        });
    } catch (_e) { /* si falla la red, no se bloquea la compra */ }
}
async function liberarMiReserva(items) {
    if (!items || !items.length) return;
    try {
        await fetch(STOCK_API_URL + '/liberar', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                items: items.map(i => ({ id: i.id, qty: i.qty || 1 })),
                token: sessionToken()
            })
        });
    } catch (_e) { /* silencioso */ }
}

function addToCart(id, size) {
    const product = products.find(p => p.id === id);
    if (!product) return;

    // 👗 TALLA OBLIGATORIA: si el producto tiene tallas, no se puede añadir sin elegir una.
    // Cualquier botón "Añadir" (tarjeta, favoritos, comprar ahora) pasa por acá, así que
    // este es el único candado que hace falta. Si no eligió, se abre la ficha para que elija.
    const tallas = Array.isArray(product.sizes) ? product.sizes.filter(Boolean) : [];
    if (tallas.length && !size) {
        showToast('⚠️ Elegí tu talla primero');
        if (typeof openDetailModal === 'function') openDetailModal(id);
        return;
    }
    if (size && tallas.length && tallas.indexOf(size) < 0) {
        showToast('❌ Esa talla no está disponible');
        return;
    }

    const key = size ? id + '-' + size : String(id);
    let existing = cart.find(item => item.key === key);
    const reservaMs = RESERVA_MINUTOS * 60 * 1000;
    const ahora = Date.now();

    // Si el producto sigue en el carrito pero su reserva de 5 min ya venció,
    // NO lo sumamos como una segunda unidad (solo hay 1): lo volvemos a reservar fresco.
    const expiro = !!(existing && existing.reservadoHasta && existing.reservadoHasta < ahora);
    if (expiro) {
        cart = cart.filter(item => item.key !== key);
        existing = null;
    }

    // 🛒 LÍMITE DE STOCK (30-sep-2026): no dejar sumar más unidades de las que hay.
    // Antes se podía dar "Añadir" 3 veces a un producto con stock 1 y el carrito
    // marcaba 3. Ahora se queda en el tope (contando todas las tallas) y avisa.
    const stockDisp = Math.max(0, Number(product.stock) || 0);
    const totalEnCarrito = cart.filter(i => i.id === id).reduce((s, i) => s + (i.qty || 0), 0);
    if (totalEnCarrito >= stockDisp) {
        showToast(stockDisp <= 0 ? '❌ Agotado' : '⚠️ Solo hay ' + stockDisp + ' de este producto');
        return;
    }

    if (existing) {
        existing.qty += 1;
        existing.reservadoHasta = ahora + reservaMs;
    } else {
        cart.push({ key, id, size: size || null, name: product.name, price: product.price, image: product.image || null, qty: 1, reservadoHasta: ahora + reservaMs });
    }
    saveCart();
    updateCartUI();
    reservarMiCarrito([{ id: id, qty: (existing ? existing.qty : 1) }]);   // aparta 5 min
    showToast('🛒 Se agregó a tu carrito' + (size ? ' · talla ' + size : ''));
}
function removeFromCart(key) {
    const quitado = cart.find(item => item.key === key);
    cart = cart.filter(item => item.key !== key);
    saveCart();
    updateCartUI();
    if (quitado) liberarMiReserva([{ id: quitado.id, qty: quitado.qty || 1 }]);   // suelto la reserva
}
function updateQty(key, delta) {
    const item = cart.find(i => i.key === key);
    if (!item) return;

    // 🛒 TOPE REAL DE INVENTARIO: el "+" del carrito no puede pasar de lo que hay.
    // Si solo existe 1 unidad, la segunda se rechaza (antes sumaba y quedaba descuadrado
    // con el inventario). Se cuenta el total del producto entre todas sus tallas.
    if (delta > 0) {
        const prod = products.find(p => p.id === item.id);
        if (!prod) { showToast('❌ Este producto ya no está disponible'); removeFromCart(key); return; }
        const stockDisp = prod ? Math.max(0, Number(prod.stock) || 0) : 0;
        const totalEnCarrito = cart.filter(i => i.id === item.id).reduce((s, i) => s + (i.qty || 0), 0);
        if (stockDisp <= 0) { showToast('❌ Se agotó mientras lo mirabas'); return; }
        if (totalEnCarrito >= stockDisp) {
            showToast('⚠️ Solo hay ' + stockDisp + (stockDisp === 1 ? ' unidad' : ' unidades') + ' de este producto');
            return;
        }
    }

    item.qty += delta;
    if (item.qty <= 0) { removeFromCart(key); return; }
    item.reservadoHasta = Date.now() + RESERVA_MINUTOS * 60 * 1000;
    saveCart(); updateCartUI();
    // La reserva de 5 min se renueva con la cantidad nueva
    reservarMiCarrito([{ id: item.id, qty: item.qty }]);
}
function getCartTotal() { return cart.reduce((sum, item) => sum + item.price * item.qty, 0); }
function saveCart() { localStorage.setItem('baratuss_cart', JSON.stringify(cart)); }

// 🛒 El carrito nunca puede pedir más de lo que hay en inventario.
// Se corre al cargar la página (por si quedó guardado un carrito viejo con 2 de 1),
// al cambiar el stock en vivo y antes de abrir el checkout.
function ajustarCarritoAlStock(avisar) {
    if (!Array.isArray(products) || products.length === 0) return false;   // catálogo aún sin cargar
    let cambio = false;
    cart = cart.filter(item => {
        const prod = products.find(p => p.id === item.id);
        if (!prod) { cambio = true; return false; }                        // ya no existe / está pausado
        const stock = Math.max(0, Number(prod.stock) || 0);
        if (stock <= 0) { cambio = true; return false; }                    // agotado
        // Tiene tallas y la línea quedó sin talla (carrito viejo): hay que volver a elegirla
        const tallas = Array.isArray(prod.sizes) ? prod.sizes.filter(Boolean) : [];
        if (tallas.length && !item.size) { cambio = true; return false; }
        if ((item.qty || 1) > stock) { item.qty = stock; cambio = true; }   // recorta al tope
        return true;
    });
    if (cambio) {
        saveCart();
        updateCartUI();
        if (avisar) showToast('🛒 Ajustamos tu carrito al inventario disponible');
    }
    return cambio;
}

// Quita del carrito los productos cuya reserva de 5 min ya venció, para que no
// queden "fantasmas" que se vean en el carrito pero ya estén libres en la tienda.
function limpiarReservasExpiradas(silencioso) {
    const ahora = Date.now();
    const antes = cart.length;
    cart = cart.filter(item => !(item.reservadoHasta && item.reservadoHasta < ahora));
    if (cart.length < antes) {
        saveCart();
        updateCartUI();
        if (!silencioso) showToast('⏰ Se liberó un producto de tu carrito (pasaron 5 min). Agregalo de nuevo 💛');
    }
    return cart.length < antes;
}

function updateCartUI() {
    const totalItems = cart.reduce((sum, item) => sum + item.qty, 0);
    cartCount.textContent = totalItems;
    if (cart.length === 0) {
        cartItems.innerHTML = '<div class="cart-empty"><i class="fas fa-shopping-bag"></i><p>Tu carrito está vacío</p></div>';
        cartFooter.style.display = 'none';
        return;
    }
    cartFooter.style.display = 'block';
    cartItems.innerHTML = cart.map(item => {
        // Tope por producto: si ya está todo lo que hay, el "+" se apaga
        const prod = products.find(p => p.id === item.id);
        const tope = prod ? Math.max(0, Number(prod.stock) || 0) : 0;
        const enCarrito = cart.filter(i => i.id === item.id).reduce((s, i) => s + (i.qty || 0), 0);
        const lleno = prod ? enCarrito >= tope : false;
        return `
        <div class="cart-item">
            <div class="cart-item__img">${item.image ? `<img src="${item.image}" alt="${item.name}" class="cart-item__photo" onerror="this.replaceWith(document.createTextNode('🛍️'))">` : (item.emoji || '🛍️')}</div>
            <div class="cart-item__info">
                <div class="cart-item__name">${item.name}${item.size ? ` <small style="color:#888;">(${item.size})</small>` : ''}</div>
                <div class="cart-item__price">$${(item.price * item.qty).toFixed(2)}</div>
                <div class="cart-item__qty">
                    <button onclick="updateQty('${item.key}', -1)">−</button>
                    <span>${item.qty}</span>
                    <button onclick="updateQty('${item.key}', 1)" ${lleno ? 'disabled title="Ya está todo el inventario disponible" style="opacity:.35;cursor:not-allowed;"' : ''}>+</button>
                </div>
                ${lleno ? `<div class="cart-item__tope" style="font-size:.72rem;color:#b07b3a;margin-top:4px;">Máximo disponible: ${tope}</div>` : ''}
            </div>
            <button class="cart-item__remove" onclick="removeFromCart('${item.key}')"><i class="fas fa-trash-alt"></i></button>
        </div>`;
    }).join('');
    cartTotal.textContent = `$${getCartTotal().toFixed(2)}`;

    // 🎁 Si el cupón de bienvenida (10%) está aplicado, se refleja acá en ROJO
    // y se muestra el total ya con el descuento.
    const base = getCartTotal();
    const esBienvenida = !!(codigoAplicado && String(codigoAplicado.origen || '').toLowerCase() === 'bienvenida');
    const desc = esBienvenida ? descuentoCodigo(base) : 0;
    const dBox = $('cart-descuento-bienvenida');
    const fBox = $('cart-total-final');
    if (dBox) {
        if (desc > 0) {
            dBox.style.display = 'flex';
            $('cart-descuento-bienvenida-monto').textContent = '−$' + desc.toFixed(2);
        } else {
            dBox.style.display = 'none';
        }
    }
    if (fBox) {
        if (desc > 0) {
            fBox.style.display = 'flex';
            $('cart-total-final-monto').textContent = '$' + Math.max(0, base - desc).toFixed(2);
        } else {
            fBox.style.display = 'none';
        }
    }
}

// ===== TARJETAS DE DÍA Y PUNTO DE ENTREGA (reemplazan visualmente al desplegable) =====
// El <select id="checkout-point"> sigue siendo la fuente de datos: las tarjetas solo lo manejan.
function proximaFechaDia(diaSemana) {          // 3 = miércoles, 6 = sábado
    const hoy = new Date();
    const base = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
    let dif = (diaSemana - base.getDay() + 7) % 7;
    if (dif === 0) dif = 7;                    // siempre la PRÓXIMA ocurrencia
    /* REGLA: no se agenda con menos de 24 h. Si la entrega cae mañana,
       no se ofrece: se pasa a la semana siguiente (miércoles o sábado). */
    if (dif < 2) dif += 7;
    base.setDate(base.getDate() + dif);
    return base;
}

/* ============================================================
   LUGARES DE ENTREGA DESDE EL PANEL
   El panel (Calendario → Lugares) guarda nombre, día, ventana,
   dirección y link de Maps en la tabla `lugares_entrega`.
   Si la tabla responde, reemplaza la lista fija del checkout.
   Si no existe todavía, queda la lista fija (nada se rompe).
   ============================================================ */
const DIAS_LUGAR = { miercoles: 'Mié', sabado: 'Sáb' };

function hhmmCorto(t) { return String(t || '').slice(0, 5); }

async function cargarLugaresReales() {
    const sb = getSupabase();
    const sel = $('checkout-point');
    if (!sb || !sel) return false;

    let filas = null;
    try {
        const r = await sb.from('lugares_entrega').select('*').eq('activo', true).order('orden', { ascending: true });
        if (r.error) throw r.error;
        filas = r.data || [];
    } catch (e) {
        return false; // tabla ausente o sin permiso: se respeta la lista fija
    }
    if (!filas.length) return false;

    const grupos = { miercoles: [], sabado: [], coordinar: [] };
    filas.forEach(l => {
        const k = grupos[l.dia] ? l.dia : 'coordinar';
        grupos[k].push(l);
    });

    const etiquetaGrupo = {
        miercoles: '📅 Miércoles',
        sabado: '📅 Sábado',
        coordinar: '🏠 Casa Matriz — Santa Tecla (noche)'
    };

    let html = '';
    ['miercoles', 'sabado', 'coordinar'].forEach(dia => {
        const lista = grupos[dia];
        if (!lista.length) return;
        html += '<optgroup label="' + etiquetaGrupo[dia] + '">';
        lista.forEach(l => {
            const d = hhmmCorto(l.hora_desde), h = hhmmCorto(l.hora_hasta);
            const ventana = d && h ? d + '–' + h : 'coordinar hora';
            const nombre = l.direccion ? l.nombre + ' — ' + l.direccion : l.nombre;
            const prefijo = DIAS_LUGAR[dia] ? DIAS_LUGAR[dia] + ' — ' : '';
            const valor = prefijo + l.nombre + (d && h ? ' (' + d + '-' + h + ')' : '');
            html += '<option value="' + valor.replace(/"/g, '&quot;') + '">' + nombre.replace(/</g, '&lt;') + ' · ' + ventana + '</option>';
        });
        html += '</optgroup>';
    });

    if (!html) return false;
    sel.innerHTML = html;
    if (typeof renderPuntosCards === 'function') renderPuntosCards();
    if (typeof renderHorasPuntos === 'function') renderHorasPuntos();
    return true;
}

/* ============================================================
   RUTA DEL DÍA — un solo lugar por bloque
   Yo soy una sola persona: si la primera clienta tomó la mañana del
   sábado en Metrocentro, Plaza Merliot no puede ofrecer esa misma
   mañana. `bloques_dia` dice quién es dueño de cada bloque y acá se
   marca la tarjeta como ocupada (el servidor igual lo valida).
   ============================================================ */
let BLOQUES_DIA_CACHE = null;

function bloqueDeHora(t) {
    const h = Number(String(t || '09:00').split(':')[0]);
    if (h < 12) return 'mañana';
    if (h < 18) return 'tarde';
    return 'noche';
}

function fechaISO(d) {
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

async function cargarBloquesDia() {
    if (BLOQUES_DIA_CACHE) return BLOQUES_DIA_CACHE;
    const sb = getSupabase();
    const mapa = {};
    try {
        if (sb) {
            const { data } = await sb.from('bloques_dia').select('fecha,bloque,lugar');
            (data || []).forEach(b => { mapa[b.fecha + '|' + b.bloque] = b.lugar; });
        }
    } catch (e) { /* si falla, todo queda disponible y el servidor decide */ }
    BLOQUES_DIA_CACHE = mapa;
    return mapa;
}

async function marcarBloquesOcupados() {
    const cont = $('puntos-cards');
    if (!cont) return;
    const mapa = await cargarBloquesDia();
    cont.querySelectorAll('.punto-card').forEach(btn => {
        const valor = btn.dataset.valor || '';
        const esSab = /s[áa]b/i.test(valor);
        const esMie = /mi[eé]/i.test(valor);
        if (!esSab && !esMie) return;
        const m = valor.match(/\((\d{1,2}):(\d{2})\s*-/);
        const desde = m ? (String(m[1]).padStart(2, '0') + ':' + m[2]) : '09:00';
        const lugar = (valor.split('—')[1] || '').split('(')[0].trim();
        const fecha = fechaISO(proximaFechaDia(esSab ? 6 : 3));
        const dueno = mapa[fecha + '|' + bloqueDeHora(desde)];
        const chico = btn.querySelector('small');
        if (dueno && dueno.toLowerCase() !== lugar.toLowerCase()) {
            /* No está disponible: se OCULTA (la clienta solo ve lo que puede elegir) */
            btn.classList.add('punto-card--ocupado');
            btn.disabled = true;
            btn.dataset.ocupado = '1';
            btn.style.display = 'none';
            if (chico) chico.textContent = '🚫 Ese día la ruta está en ' + dueno;
        } else {
            btn.classList.remove('punto-card--ocupado');
            btn.disabled = false;
            btn.style.display = '';
            delete btn.dataset.ocupado;
        }
    });
    /* Si un día se quedó sin ninguna opción, se oculta el día completo */
    cont.querySelectorAll('.puntos-dia').forEach(g => {
        const libres = [...g.querySelectorAll('.punto-card')].filter(b => b.style.display !== 'none');
        g.style.display = libres.length ? '' : 'none';
    });
}

/* ============================================================
   «YA TENÉS UNA ENTREGA» — juntar dos pedidos en un solo viaje
   ------------------------------------------------------------
   Solo se ofrece si faltan MÁS DE 24 HORAS (si no, no alcanza a
   prepararse la pieza nueva). Si ella prefiere otra fecha, se
   oculta la tarjeta y siguen los horarios normales.
   ============================================================ */
async function sugerirMiEntrega() {
    const caja = $('mi-entrega-card');
    if (!caja) return;
    window.__miEntrega = null;
    caja.style.display = 'none';
    caja.className = 'mi-entrega-card';
    caja.innerHTML = '';
    const sb = getSupabase();
    if (!sb) return;
    /* Sirve con sesión Y sin sesión: si no hay sesión se usa el teléfono (y el
       correo si está) que la clienta escribió en el checkout. */
    const elTel = $('checkout-phone'), elMail = $('checkout-email');
    const tel = elTel ? String(elTel.value || '').trim() : '';
    const correo = elMail ? String(elMail.value || '').trim() : '';
    let mi = null;
    try {
        const { data, error } = await sb.rpc('mi_proxima_entrega', {
            p_tel: tel || null,
            p_correo: correo || null,
        });
        if (error) return;
        mi = data || null;
    } catch (e) { return; }
    if (!mi || !mi.fecha || !mi.lugar || !mi.hora) return;

    const fecha = String(mi.fecha).slice(0, 10);
    const horas = Number(mi.horas);
    const d = new Date(fecha + 'T12:00:00');
    const lindo = d.toLocaleDateString('es-SV', { weekday: 'long', day: 'numeric', month: 'long' });

    /* Menos de 24 h: se avisa y NO se ofrece juntarla */
    if (isFinite(horas) && horas <= 24) {
        caja.className = 'mi-entrega-card mi-aviso';
        caja.innerHTML = '<strong>⏰ Tu próxima entrega es muy pronto</strong>' +
            'Es el ' + lindo + ' y faltan menos de 24 horas, así que esta pieza no alcanza ' +
            'a ir con esa. Elegí otra fecha abajo 👇';
        caja.style.display = '';
        return;
    }

    /* Solo si esa fecha está entre las que el calendario ofrece hoy */
    if (!PUNTOS_POR_FECHA[fecha]) return;

    window.__miEntrega = { fecha: fecha, lugar: String(mi.lugar), hora: String(mi.hora).slice(0, 5) };
    const h12 = (function (h) {
        const [H, M] = String(h).split(':').map(Number);
        const suf = H >= 12 ? 'PM' : 'AM';
        const hh = H % 12 === 0 ? 12 : H % 12;
        return hh + ':' + String(M || 0).padStart(2, '0') + ' ' + suf;
    })(window.__miEntrega.hora);

    caja.innerHTML = '<strong>📦 Ya tenés una entrega el ' + lindo + '</strong>' +
        'Va a <b>' + window.__miEntrega.lugar + '</b> a las <b>' + h12 + '</b>. ' +
        '¿Querés que esta pieza vaya en la misma entrega?' +
        '<div class="mi-entrega-btns">' +
        '<button type="button" class="mi-si" onclick="juntarConMiEntrega()">Sí, ahí mismo</button>' +
        '<button type="button" onclick="elegirOtraFecha()">Elegir otra fecha</button>' +
        '</div>';
    caja.style.display = '';
}

/* «No, quiero otra fecha» → se oculta y quedan los horarios normales */
function elegirOtraFecha() {
    const caja = $('mi-entrega-card');
    if (caja) caja.style.display = 'none';
    window.__miEntrega = null;
}

/* Copia su entrega: mismo día, mismo punto y misma hora */
function juntarConMiEntrega() {
    const mi = window.__miEntrega;
    if (!mi) return;
    const caja = $('mi-entrega-card');
    if (caja) {
        caja.innerHTML = '<strong>✅ Va en tu entrega de esa fecha</strong>' +
            'Mismo punto (<b>' + mi.lugar + '</b>) y misma hora (<b>' + mi.hora + '</b>).';
    }
    const dia = document.querySelector('#puntos-cards .dia-card[data-fecha="' + mi.fecha + '"]');
    if (dia) elegirDia(dia);
    const puntos = [...document.querySelectorAll('#puntos-lugares .punto-card')];
    const p = puntos.find(b => String(b.dataset.valor || '').toLowerCase().indexOf(mi.lugar.toLowerCase()) !== -1);
    if (p) elegirPunto(p);
    window.__juntando = true;
    setTimeout(() => {
        const cards = [...document.querySelectorAll('#horas-cards .hora-card')];
        const h = cards.find(b => String(b.dataset.valor || '').slice(0, 5) === mi.hora);
        if (h) { h.disabled = false; h.classList.remove('hora-card--no'); elegirHora(h); }
        window.__juntando = false;
    }, 260);
}

/* Al escribir su teléfono/correo, se vuelve a preguntar si ya tiene entrega */
(function () {
    let t = null;
    const reintentar = () => { clearTimeout(t); t = setTimeout(() => { try { sugerirMiEntrega(); } catch (e) {} }, 500); };
    const enganchar = () => {
        ['checkout-phone', 'checkout-email'].forEach(id => {
            const el = document.getElementById(id);
            if (el && !el.dataset.miEntregaOn) {
                el.dataset.miEntregaOn = '1';
                el.addEventListener('change', reintentar);
                el.addEventListener('blur', reintentar);
            }
        });
    };
    document.addEventListener('DOMContentLoaded', enganchar);
    setTimeout(enganchar, 1500);
    window.__reintentarMiEntrega = reintentar;
})();

async function renderPuntosCards() {
    const sel = $('checkout-point');
    const cont = $('puntos-cards');
    if (!sel || !cont) return;

    cont.innerHTML = '<div class="puntos-cargando">Buscando los días con lugar…</div>';

    /* Solo lo que de verdad tiene cupo: fechas concretas, con su sede y su
       ventana. La base decide: una sede por bloque y una sede por día. */
    let filas = [], sitios = [];
    const sb = getSupabase();
    if (sb) {
        try {
            const { data } = await sb.rpc('bloques_disponibles', { p_dias: 14 });
            filas = Array.isArray(data) ? data : [];
        } catch (e) { filas = []; }
        try {
            const { data } = await sb.from('lugares_entrega').select('nombre,direccion,maps_url,ciudad').eq('activo', true);
            sitios = Array.isArray(data) ? data : [];
        } catch (e) { sitios = []; }
    }
    const sitioDe = (nombre) => sitios.find(z => String(z.nombre || '').toLowerCase() === String(nombre || '').toLowerCase()) || {};
    if (!filas.length) {
        cont.innerHTML = '<div class="puntos-vacio">No hay días con lugar por ahora. Escribinos y te avisamos.</div>';
        return;
    }

    const porFecha = {};
    filas.forEach(f => {
        if (Number(f.libres) <= 0) return;
        (porFecha[f.fecha] = porFecha[f.fecha] || []).push(f);
    });
    if (!Object.keys(porFecha).length) {
        cont.innerHTML = '<div class="puntos-vacio">No hay días con lugar por ahora. Escribinos y te avisamos.</div>';
        return;
    }
    PUNTOS_POR_FECHA = porFecha;
    window.__sitiosEntrega = sitios;

    /* 1️⃣ DÍAS: solo el más próximo de cada día de entrega (2 semanas). */
    const NOMBRE_DIA = { 0: 'Domingo', 1: 'Lunes', 2: 'Martes', 3: 'Miércoles', 4: 'Jueves', 5: 'Viernes', 6: 'Sábado' };
    const porDia = {};
    Object.keys(porFecha).sort().forEach(f => {
        const wd = new Date(f + 'T12:00:00').getDay();
        if (!porDia[wd]) porDia[wd] = f;
    });
    const dias = Object.keys(porDia).map(Number).sort((a, b) => porDia[a].localeCompare(porDia[b]))
        .slice(0, 2)
        .map(wd => ({ wd, fecha: porDia[wd] }));

    cont.innerHTML = `
        <div class="dias-cards">
            ${dias.map(d => `<button type="button" class="dia-card" data-fecha="${d.fecha}" onclick="elegirDia(this)">
                <span class="dia-card__ico">📅</span>
                <strong>${NOMBRE_DIA[d.wd]}</strong>
                <small>${new Date(d.fecha + 'T12:00:00').toLocaleDateString('es-SV', { day: 'numeric', month: 'long' })}</small>
            </button>`).join('')}
        </div>
        <div id="puntos-lugares" class="puntos-lugares" style="display:none"></div>`;
    if (typeof sugerirMiEntrega === 'function') sugerirMiEntrega();
}

/* 2️⃣ LUGARES del día elegido → 3️⃣ las horas salen solas al elegir el lugar */
var PUNTOS_POR_FECHA = {};
function elegirDia(btn) {
    const f = btn.dataset.fecha;
    const caja = $('puntos-lugares');
    if (!caja) return;
    document.querySelectorAll('#puntos-cards .dia-card').forEach(b => b.classList.toggle('dia-card--activo', b === btn));

    const sitios = window.__sitiosEntrega || [];
    const sitioDe = (n) => sitios.find(z => String(z.nombre || '').toLowerCase() === String(n || '').toLowerCase()) || {};
    const filas = (PUNTOS_POR_FECHA[f] || []).slice().sort((a, b) => String(a.desde).localeCompare(String(b.desde)));
    const d = new Date(f + 'T12:00:00');
    const corto = { 0: 'Dom', 1: 'Lun', 2: 'Mar', 3: 'Mié', 4: 'Jue', 5: 'Vie', 6: 'Sáb' }[d.getDay()];
    const lindo = d.toLocaleDateString('es-SV', { weekday: 'long', day: 'numeric', month: 'long' });

    caja.innerHTML = `<div class="puntos-lugares__cab">¿Dónde la querés? <small>${lindo}</small></div>` +
        filas.map(x => {
            const desde = String(x.desde).slice(0, 5), hasta = String(x.hasta).slice(0, 5);
            const valor = corto + ' — ' + x.lugar + ' (' + desde + '-' + hasta + ')';
            const s = sitioDe(x.lugar);
            return `<button type="button" class="punto-card" data-fecha="${f}"
                        data-maps="${s.maps_url || ''}"
                        data-valor="${valor.replace(/"/g, '&quot;')}" onclick="elegirPunto(this)">
                <span class="punto-card__check">📍</span>
                <span class="punto-card__txt">
                    <strong>${x.lugar}${s.ciudad ? ' — ' + s.ciudad : ''}</strong>
                    <small>🕒 ${desde} a ${hasta} · ${x.libres} turnos libres · 🚚 Entrega gratis</small>
                    ${s.direccion ? `<small class="punto-card__dir">🏠 ${s.direccion}</small>` : ''}
                    ${s.maps_url ? `<a class="punto-card__mapa" href="${s.maps_url}" target="_blank" rel="noopener"
                          onclick="event.stopPropagation()">🗺️ Ver en Google Maps</a>` : ''}
                </span></button>`;
        }).join('');
    caja.style.display = '';

    /* Al cambiar de día se borra la elección anterior */
    const sel = $('checkout-point');
    if (sel) { sel.value = ''; sel.dataset.fecha = ''; }
    const hora = $('checkout-hora');
    if (hora) hora.value = '';
    const g = $('checkout-hora-group');
    if (g) g.style.display = 'none';
    if (typeof renderHorasPuntos === 'function') renderHorasPuntos();
}

/* ============================================================
   HORA EXACTA DEL DÍA ELEGIDO
   El mapa pide bloques de 30 minutos: Mié 9:00-12:00 / 14:00-16:00 /
   19:00-21:00 · Sáb 9:00-11:00 / 12:30-14:00.
   Los turnos se generan desde la ventana que tiene cada punto.
   ============================================================ */
function horariosDelPunto(valor) {
    const m = /\((\d{2}):(\d{2})\s*-\s*(\d{2}):(\d{2})\)/.exec(String(valor || ''));
    if (!m) return [];
    const desde = Number(m[1]) * 60 + Number(m[2]);
    const hasta = Number(m[3]) * 60 + Number(m[4]);
    const lista = [];
    for (let t = desde; t <= hasta; t += 30) {
        const h = Math.floor(t / 60), mm = t % 60;
        const h12 = ((h + 11) % 12) + 1;
        const suf = h < 12 ? 'AM' : 'PM';
        lista.push({
            valor: String(h).padStart(2, '0') + ':' + String(mm).padStart(2, '0'),
            texto: h12 + ':' + String(mm).padStart(2, '0') + ' ' + suf,
        });
    }
    return lista;
}

function renderHorasPuntos() {
    const sel = $('checkout-point');
    const cont = $('horas-cards');
    const grupo = $('checkout-hora-group');
    const campo = $('checkout-hora');
    if (!sel || !cont || !grupo || !campo) return;

    const lista = horariosDelPunto(sel.value);
    if (!lista.length) {
        grupo.style.display = 'none';
        cont.innerHTML = '';
        campo.value = '';
        return;
    }
    grupo.style.display = '';
    const actual = campo.value;
    cont.innerHTML = lista.map(h =>
        `<button type="button" class="hora-card${h.valor === actual ? ' hora-card--activo' : ''}"
                 data-valor="${h.valor}" onclick="elegirHora(this)">${h.texto}</button>`
    ).join('');
    if (actual && !lista.some(h => h.valor === actual)) campo.value = '';
    marcarHorasLlenas();
}

/* Las horas SIN CUPO quedan grises y no se pueden tocar (2 clientas por turno).
   Así la clienta nunca escoge una hora que el servidor le va a rechazar. */
async function marcarHorasLlenas() {
    const sel = $('checkout-point');
    const cont = $('horas-cards');
    const campo = $('checkout-hora');
    if (!sel || !cont || !sel.value) return;
    const lugar = (String(sel.value).split('—')[1] || '').split('(')[0].trim();
    const fecha = sel.dataset.fecha || '';
    const sb = getSupabase();
    if (!sb || !lugar || !fecha) return;

    let porHora = {};
    try {
        const { data } = await sb.rpc('turnos_disponibles', { p_fecha: fecha, p_lugar: lugar });
        (data || []).forEach(h => { porHora[String(h.hora).slice(0, 5)] = Number(h.libres); });
    } catch (e) {
        return; /* si la consulta falla, se muestran todas y el servidor decide al confirmar */
    }

    let libres = 0;
    const mia = window.__miEntrega;
    const suHora = mia && String(mia.fecha) === String(fecha) ? String(mia.hora).slice(0, 5) : null;
    cont.querySelectorAll('.hora-card').forEach(b => {
        const v = String(b.dataset.valor || '').slice(0, 5);
        const n = porHora[v];
        /* Su propia hora (la de la entrega que ya tiene) nunca se bloquea */
        const lleno = n !== undefined && n <= 0 && v !== suHora;
        b.classList.toggle('hora-card--no', lleno);
        b.disabled = lleno;
        b.setAttribute('aria-disabled', lleno ? 'true' : 'false');
        if (lleno) {
            b.title = 'Sin cupo';
            b.classList.remove('hora-card--activo');
            if (campo && String(campo.value || '').slice(0, 5) === v) campo.value = '';
        } else {
            b.title = '';
            libres++;
        }
    });

    const aviso = $('horas-aviso');
    if (aviso) {
        const mensaje = libres === 0
            ? '😔 Ese día ya no tiene horas libres. Elegí otra fecha.'
            : '';
        aviso.textContent = mensaje;
        aviso.style.display = mensaje ? '' : 'none';
    }
    if (typeof updateCheckoutUI === 'function') updateCheckoutUI();
}

async function elegirHora(btn) {
    const campo = $('checkout-hora');
    const sel = $('checkout-point');
    if (!campo || !btn || !sel) return;
    const hora = String(btn.dataset.valor || '').slice(0, 5);
    campo.value = btn.dataset.valor;
    document.querySelectorAll('.hora-card').forEach(b => b.classList.toggle('hora-card--activo', b === btn));
    updateCheckoutUI();

    /* ⏰ Se revisa AQUÍ, no al final: si esa hora no entra en el horario del día
       o el turno está lleno, se avisa en el momento y no deja seguir. */
    const lugar = (String(sel.value || '').split('—')[1] || '').split('(')[0].trim();
    const fecha = sel.dataset.fecha;
    const sb = getSupabase();
    if (!sb || !lugar || !fecha) return;
    /* Si es la hora de la entrega que ya tiene, se comparte: no se valida contra el cupo. */
    const mi0 = window.__miEntrega;
    if (mi0 && String(mi0.fecha) === String(fecha) && String(mi0.hora).slice(0, 5) === hora
        && String(mi0.lugar).toLowerCase() === String(lugar).toLowerCase()) return;
    try {
        const { data } = await sb.rpc('revisar_turno', { p_fecha: fecha, p_lugar: lugar, p_hora: hora });
        const r = data || {};
        if (r.ok === false) {
            campo.value = '';
            btn.classList.remove('hora-card--activo');
            btn.classList.add('hora-card--no');
            btn.disabled = true;
            const desde = String(r.desde || '').slice(0, 5), hasta = String(r.hasta || '').slice(0, 5);
            const txt = r.motivo === 'hora_fuera'
                ? 'A las ' + hora + ' no se entrega en ' + lugar + ' (es de ' + desde + ' a ' + hasta + ')'
                : r.motivo === 'turno_lleno' ? 'Ese horario se acaba de llenar'
                : r.motivo === 'bloque_ocupado' ? 'Ese día ya está agendado en ' + (r.lugar || 'otro punto')
                : r.motivo === 'sede_repetida' ? 'Ese día ya hay una entrega en ' + lugar
                : 'Ese horario no está disponible';
            showToast('⚠️ ' + txt + ' · elegí otra hora');
            updateCheckoutUI();
        }
    } catch (e) { /* si la revisión falla, el servidor vuelve a validar al confirmar */ }
}

// Punto + hora en un solo texto (lo que se guarda en el pedido)
function puntoElegido() {
    const dm = document.querySelector('input[name="delivery-method"]:checked')?.value || 'punto';
    const selC807 = $('checkout-c807-point');
    if (dm === 'c807') {
        return (selC807 && selC807.value) ? selC807.value : 'Agencia C807';
    }
    const base = ($('checkout-point') && $('checkout-point').value) ? $('checkout-point').value : 'Punto BARATUSS';
    const hora = ($('checkout-hora') && $('checkout-hora').value) ? $('checkout-hora').value : '';
    return hora ? base + ' · ' + hora : base;
}

function elegirPunto(btn) {
    const sel = $('checkout-point');
    if (!sel || !btn) return;
    const valor = btn.dataset.valor;
    const existe = [...sel.options].some(o => o.value === valor);
    if (!existe) {
        const opt = document.createElement('option');
        opt.value = valor;
        opt.textContent = valor;
        if (btn.dataset.maps) opt.setAttribute('data-maps', btn.dataset.maps);
        sel.appendChild(opt);
    }
    sel.value = valor;
    if (btn.dataset.fecha) sel.dataset.fecha = btn.dataset.fecha;
    if (typeof showPointWhatsApp === 'function') showPointWhatsApp();
    if (typeof renderHorasPuntos === 'function') renderHorasPuntos();
    document.querySelectorAll('.punto-card').forEach(b => {
        const activo = b === btn;
        b.classList.toggle('punto-card--activo', activo);
        const chk = b.querySelector('.punto-card__check');
        if (chk) chk.textContent = activo ? '✅' : '📍';
    });
}

// ===== RESUMEN DE LA COMPRA (dentro del cuadro de pago) =====
// Muestra foto, talla, cantidad, precio y total de lo que se está comprando.
function mostrarResumenCompra() {
    const cont = $('checkout-resumen');
    if (!cont) return;
    if (!cart.length) { cont.style.display = 'none'; return; }
    cont.innerHTML = cart.map(item => `
        <div class="checkout-resumen__item">
            <div class="checkout-resumen__img">${item.image ? `<img src="${item.image}" alt="${item.name}" onerror="this.replaceWith(document.createTextNode('🛍️'))">` : '🛍️'}</div>
            <div class="checkout-resumen__txt">
                <strong>${item.name}${item.size ? ' · Talla ' + item.size : ''}</strong>
                <small>${item.qty} × $${Number(item.price).toFixed(2)}</small>
            </div>
            <div class="checkout-resumen__precio">$${(item.price * item.qty).toFixed(2)}</div>
            <button type="button" class="checkout-resumen__remove" onclick="quitarDelCheckout('${item.key}')" title="Quitar este producto" aria-label="Quitar">🗑️</button>
        </div>`).join('') +
        `<div class="checkout-resumen__item" style="border-top:1.5px solid #e5e5e5;">
            <div class="checkout-resumen__txt"><strong>Total</strong></div>
            <div class="checkout-resumen__precio">$${getCartTotal().toFixed(2)}</div>
        </div>`;
    cont.style.display = '';
}

// 🗑️ Quitar un producto desde el resumen del checkout (30-sep-2026).
// Refresca el resumen, los totales y, si se vacía el carrito, cierra el cuadro.
function quitarDelCheckout(key) {
    removeFromCart(key);
    if (!cart.length) {
        closeCheckoutModal();
        showToast('🗑️ Quitaste todos los productos del carrito');
        return;
    }
    mostrarResumenCompra();
    renderResumenFinal();
    updateCheckoutUI();
    showToast('🗑️ Producto quitado');
}

// ===== CART SIDEBAR =====
function openCart() { limpiarReservasExpiradas(); ajustarCarritoAlStock(false); cartSidebar.classList.add('open'); cartOverlay.classList.add('open'); document.body.style.overflow = 'hidden'; videoCarrito('play'); }
// 🎬 El video del carrito arranca al abrirlo y se pausa al cerrarlo (así no gasta datos ✅)
function videoCarrito(accion) {
    const v = document.getElementById('cart-video-el');
    if (!v) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    try {
        if (accion === 'play') { v.muted = true; v.play().catch(() => {}); }
        else { v.pause(); }
    } catch (e) { /* nada: si falla, no pasa nada ✅ */ }
}

function closeCart() { cartSidebar.classList.remove('open'); cartOverlay.classList.remove('open'); document.body.style.overflow = ''; videoCarrito('pause'); }
document.getElementById('cart-btn').addEventListener('click', openCart);
document.getElementById('cart-close').addEventListener('click', closeCart);
cartOverlay.addEventListener('click', closeCart);

// ===== FILTERS =====
document.querySelectorAll('.filter-btn').forEach(btn => {
    btn.addEventListener('click', function() {
        const f = this.dataset.filter;
        if (this.classList.contains('filter-btn--sub')) {
            // Sub-filtro (dentro de Belleza): se mantiene encendido el chip "Belleza" de arriba
            document.querySelectorAll('.filter-btn--sub').forEach(b => b.classList.remove('active'));
            this.classList.add('active');
        } else {
            document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
            this.classList.add('active');
            actualizarSubfiltros(f);
        }
        currentFilter = f;
        renderProducts(f);
    });
});

// ===== TOAST =====
function showToast(msg) { toast.textContent = msg; toast.classList.add('show'); clearTimeout(toast._timer); toast._timer = setTimeout(() => toast.classList.remove('show'), 3200); }

// ===== MODALS =====
function openModal(name) {
    document.querySelectorAll('.modal').forEach(m => m.classList.remove('modal--open'));
    document.getElementById('modal-overlay').classList.add('open');
    if (name === 'auth') document.getElementById('auth-modal').classList.add('modal--open');
    if (name === 'profile') document.getElementById('profile-modal').classList.add('modal--open');
    if (name === 'orders') { document.getElementById('orders-modal').classList.add('modal--open'); renderOrders(); }
    document.body.style.overflow = 'hidden';
}
function closeAllModals() {
    document.querySelectorAll('.modal').forEach(m => m.classList.remove('modal--open'));
    document.getElementById('modal-overlay').classList.remove('open');
    document.body.style.overflow = '';
}
document.getElementById('modal-overlay').addEventListener('click', closeAllModals);
document.getElementById('auth-close').addEventListener('click', closeAllModals);
document.getElementById('profile-close').addEventListener('click', closeAllModals);
document.getElementById('orders-close').addEventListener('click', closeAllModals);

/* ============================================================
   NOVEDADES DE PEDIDOS (notificación de compra)
   Compara el estado de cada pedido con el último que el cliente
   vio (localStorage). Si cambió, se lo avisa acá mismo con un
   banner que lleva a Mi cuenta.
   ============================================================ */
async function revisarNovedadesPedidos() {
    const sb = getSupabase();
    if (!sb || !currentUser || !currentUser.id) return;
    let filas = null;
    try {
        const r = await sb.from('orders').select('reference,status,total').eq('user_id', currentUser.id).limit(40);
        if (r.error) throw r.error;
        filas = r.data || [];
    } catch (e) { return; }
    if (!filas.length) return;

    let visto = {};
    try { visto = JSON.parse(localStorage.getItem('cuenta_pedidos_visto_v1')) || {}; } catch (e) { visto = {}; }
    const nuevas = filas.filter(o => o.reference && visto[o.reference] && visto[o.reference] !== o.status);
    if (!nuevas.length) return;

    const viejo = document.getElementById('novedades-banner');
    if (viejo) viejo.remove();
    const div = document.createElement('div');
    div.id = 'novedades-banner';
    div.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);top:78px;z-index:9998;background:#241f1e;color:#fff;' +
        'padding:11px 16px;border-radius:14px;font-size:.82rem;font-weight:600;display:flex;gap:10px;align-items:center;' +
        'box-shadow:0 10px 30px rgba(0,0,0,.18);max-width:92vw;';
    div.innerHTML = '<span>📦 Tenés ' + nuevas.length + ' pedido(s) con novedades</span>' +
        '<a href="cuenta.html" style="color:#ff9686;text-decoration:none;font-weight:800;">Ver →</a>' +
        '<button type="button" style="background:none;border:none;color:#fff;opacity:.6;font-size:1rem;cursor:pointer;" aria-label="Cerrar">×</button>';
    div.querySelector('button').addEventListener('click', () => div.remove());
    document.body.appendChild(div);
    setTimeout(() => { if (div.parentNode) div.remove(); }, 12000);
}

// ===== AUTH UI =====
function updateAuthUI() {
    const logged = document.getElementById('user-logged');
    const notLogged = document.getElementById('user-not-logged');
    const greeting = document.getElementById('user-greeting');
    const userBtn = document.getElementById('user-btn');
    
    if (currentUser) {
        logged.style.display = '';
        notLogged.style.display = 'none';
        const name = currentUser.profile?.name || currentUser.email?.split('@')[0] || 'Usuario';
        greeting.textContent = `¡Hola, ${name}!`;
        userBtn.innerHTML = '<i class="fas fa-user-check"></i>';
        userBtn.style.color = 'var(--accent)';
        setTimeout(() => { try { revisarNovedadesPedidos(); } catch (e) { } }, 900);
    } else {
        logged.style.display = 'none';
        notLogged.style.display = '';
        userBtn.innerHTML = '<i class="fas fa-user"></i>';
        userBtn.style.color = '';
    }
}

// ===== USER MENU (handled by onclick in HTML) =====
const userMenu = document.getElementById('user-menu');
// Close when clicking outside
document.addEventListener('click', function(e) {
    if (!userMenu.contains(e.target) && e.target.id !== 'user-btn') {
        userMenu.classList.remove('user-menu--open');
    }
}, false);

// ===== AUTH — Form Toggles =====
document.getElementById('switch-to-register').addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('login-form').style.display = 'none';
    document.getElementById('register-form').style.display = '';
    document.getElementById('reset-form').style.display = 'none';
    document.getElementById('auth-title').textContent = 'Crear cuenta';
});
document.getElementById('switch-to-login').addEventListener('click', (e) => {
    e.preventDefault();
    showLoginForm();
});
document.getElementById('switch-to-login-reset').addEventListener('click', (e) => {
    e.preventDefault();
    showLoginForm();
});
document.getElementById('switch-to-reset').addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('login-form').style.display = 'none';
    document.getElementById('register-form').style.display = 'none';
    document.getElementById('reset-form').style.display = '';
    document.getElementById('auth-title').textContent = 'Recuperar contraseña';
});

function showLoginForm() {
    document.getElementById('login-form').style.display = '';
    document.getElementById('register-form').style.display = 'none';
    document.getElementById('reset-form').style.display = 'none';
    document.getElementById('auth-title').textContent = 'Iniciar sesión';
}

// ===== AUTH — Login Submit =====
document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('login-submit');
    btn.disabled = true; btn.textContent = 'Iniciando...';
    
    const result = await loginUser(
        document.getElementById('login-email').value,
        document.getElementById('login-password').value
    );
    
    btn.disabled = false; btn.textContent = 'Iniciar sesión';
    
    if (result.error) {
        showToast('❌ ' + result.error);
        return;
    }
    
    currentUser = result.data.user;
    await loadProfile();
    await loadWishlist();
    updateAuthUI();
    try { pedidosEnVivo(); } catch (_e) { }
    try { pintarCuponSegunSesion(); } catch (_e) { }
    closeAllModals();
    if (continuarCheckoutTrasLogin) {
        continuarCheckoutTrasLogin = false;
        openCheckoutModal();
        reanudarCheckoutTrasPuerta();
    }
    showToast('¡Bienvenida/o a BARATUSS! 🎉');
    e.target.reset();
});

// 🛟 RED DE SEGURIDAD: si algo falla dentro del registro (una promesa rechazada),
// nunca se queda "congelado": se avisa y el botón vuelve a estar usable.
window.addEventListener('unhandledrejection', (ev) => {
    const form = document.getElementById('register-form');
    if (!form || form.style.display === 'none') return;
    const b = document.getElementById('register-submit');
    if (b) { b.disabled = false; b.textContent = 'Crear cuenta'; }
    const caja = document.getElementById('register-error');
    if (caja) { caja.style.display = ''; caja.textContent = '⚠️ Algo falló al crear la cuenta. Probá otra vez.'; }
    try { showToast('⚠️ Algo falló al crear la cuenta. Probá otra vez.'); } catch (_e) { }
});

// ===== AUTH — Register Submit =====
document.getElementById('register-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('register-submit');
    // Muestra el motivo JUSTO arriba del botón (además del aviso flotante),
    // para que nunca quede un "no pasa nada" sin explicación.
    const regFalla = (msg) => {
        const caja = $('register-error');
        if (caja) {
            caja.style.display = '';
            caja.style.color = '#b9453a';
            caja.textContent = '⚠️ ' + msg;
            caja.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        showToast('⚠️ ' + msg);
        return false;
    };
    const regLimpiaError = () => { const caja = $('register-error'); if (caja) { caja.style.display = 'none'; caja.textContent = ''; } };
    regLimpiaError();
    // Señal de vida: si al tocar «Crear cuenta» no aparece esto, el clic no llegó al código.
    const cajaVida = $('register-error');
    if (cajaVida) { cajaVida.style.display = ''; cajaVida.style.color = '#8a6b66'; cajaVida.textContent = '⏳ Revisando tus datos…'; }
    // 👧 MENOR (30-sep-2026): validar la autorización si dijo que no es mayor de edad.
    const menor = datosRegMenor();
    // Con novalidate el navegador ya no frena en silencio: todo se avisa acá.
    const nombreReg = (document.getElementById(menor ? 'reg-menor-nombre' : 'register-name').value || '').trim();
    if (nombreReg.length < 2) { regFalla('Escribí tu nombre completo.'); return; }
    const correoReg = regCorreo();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(correoReg)) { regFalla('Escribí un correo válido (ej. nombre@gmail.com).'); return; }
    const claveReg = document.getElementById('register-password').value || '';
    if (claveReg.length < 6) { regFalla('La contraseña necesita 6 caracteres o más.'); return; }

    const duiEl = document.getElementById(menor ? 'register-dui-menor' : 'register-dui');
    const dui = normalizarDUI(duiEl ? duiEl.value : '');
    if (!dui) { regFalla('Escribí tu DUI completo (9 dígitos, ej. 12345678-9).'); return; }
    if (menor) {
        if (menor.menorNombre.length < 2) { showToast('👧 Escribí el nombre de la menor'); return; }
        if (!menor.menorFechaNac) { showToast('👧 Poné la fecha de nacimiento de la menor'); return; }
        if (!menor.menorTelefono) { showToast('👧 Escribí el teléfono de la menor'); return; }
        if (menor.responsableNombre.length < 2) { showToast('👧 Escribí el nombre del responsable legal'); return; }
        if (!menor.responsableRelacion) { showToast('👧 Elegí la relación del responsable'); return; }
        if (!menor.responsableTelefono) { showToast('👧 Escribí el teléfono del responsable legal'); return; }
        if (!menor.autorizacion) { showToast('👧 El responsable debe autorizar (marcá la casilla)'); return; }
    } else if (!normalizarTelefono(document.getElementById('register-phone').value)) {
        regFalla('Escribí tu teléfono de 8 dígitos (ej. 7000-0000).'); return;
    }
    // 🔒 VERIFICACIÓN (30-sep-2026): mayor un medio · menor correo + 2 teléfonos.
    btn.disabled = true; btn.textContent = 'Verificando…';
    const verif = await regVerificacionCompleta();
    btn.disabled = false; btn.textContent = 'Crear cuenta';
    if (!verif || typeof verif.ok === 'undefined') {
        regFalla('No pudimos comprobar tu verificación. Reintentá en un momento.');
        return;
    }
    if (!verif.ok) {
        const target = $('register-email') || $('register-phone');
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const nombres = {
            correo: 'tu correo',
            whatsapp: 'tu WhatsApp',
            'telefono-menor': 'el teléfono de la menor',
            'telefono-responsable': 'el teléfono del responsable'
        };
        const listos = verif.faltan.map(f => nombres[f] || f);
        regFalla('Falta confirmar ' + listos.join(' y ') + ': tocá «Enviar código» y escribí el código de 6 números en el recuadro de arriba.');
        return;
    }
    // 👤 Nombre de usuario = código de amiga (30-sep-2026): validar y chequear que esté libre.
    const username = (document.getElementById('register-username').value || '').trim().toUpperCase().replace(/[^A-Z0-9._-]/g, '');
    if (username.length < 3) { regFalla('Elegí un nombre de usuario de al menos 3 letras o números (es tu código de amiga).'); return; }
    if (username.length > 8) { regFalla('El nombre de usuario puede tener máximo 8 caracteres.'); return; }

    // 🎁 Encuesta de perfilamiento: las 3 preguntas se contestan al crear la cuenta
    const encuesta = leerEncuesta();
    if (!encuesta) {
        const box = $('encuesta-box');
        if (box) box.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const faltan = 3 - encRespuestas().filter(Boolean).length;
        encuestaRecordar(encPasoPendiente());
        regFalla(faltan === 1 ? 'Te falta 1 respuesta de la encuesta (arriba) para crear la cuenta.' : 'Te faltan ' + faltan + ' respuestas de la encuesta (arriba).');
        return;
    }

    btn.disabled = true; btn.textContent = 'Creando cuenta...';
    const cajaCrea = $('register-error');
    if (cajaCrea) { cajaCrea.style.display = ''; cajaCrea.textContent = '⏳ Creando tu cuenta… no cierres esta ventana.'; }

    try {
        const disp = await fetchLimite(SUPABASE_URL + '/functions/v1/cupones', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY, 'Authorization': 'Bearer ' + SUPABASE_ANON_KEY },
            body: JSON.stringify({ accion: 'disponible', codigo: username })
        }, 6000).then(r => r.json()).catch(() => ({}));
        if (disp && disp.ok === true && disp.disponible === false) {
            btn.disabled = false; btn.textContent = 'Crear cuenta';
            regFalla('Ese nombre de usuario ya está en uso. Probá con otro (ej. tu nombre + números).');
            return;
        }
    } catch (_e) { /* si no se pudo consultar, seguimos; el servidor de todos modos guarda el código */ }

    const name = menor ? menor.menorNombre : document.getElementById('register-name').value;
    const phone = regTelefono();

    /* Un correo una sola vez · un WhatsApp una sola vez (salvo responsable de una menor)
       · y si la cuenta está bloqueada, no se puede volver a registrar. */
    try {
        const g = await fetchLimite(SUPABASE_URL + '/functions/v1/registro-guard', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY, 'Authorization': 'Bearer ' + SUPABASE_ANON_KEY },
            body: JSON.stringify({ email: regCorreo(), telefono: phone, esResponsable: false })
        }, 8000).then(r => r.json()).catch(() => null);
        if (g && g.ok === false) {
            btn.disabled = false; btn.textContent = 'Crear cuenta';
            regFalla(g.mensaje || 'No pudimos validar el registro. Probá de nuevo.');
            return;
        }
    } catch (_e) { /* si no responde, seguimos: el servidor igual rechaza el correo repetido */ }

    const result = await registerUser(
        name,
        regCorreo(),
        phone,
        dui,
        document.getElementById('register-password').value,
        menor,
        username
    );
    
    btn.disabled = false; btn.textContent = 'Crear cuenta';
    
    if (result.error) {
        const err = String(result.error);
        if (/cuenta_sin_confirmar/i.test(err)) {
            regFalla('Antes de crear la cuenta tenés que confirmar tu correo y tu WhatsApp (mirá los recuadros de arriba). Si no llega el código, tocá «Reenviar».');
        } else if (/cuenta_quedo_sin_verificar/i.test(err)) {
            regFalla('Tu cuenta se creó pero quedó sin verificar. Escribinos por WhatsApp al 6285-2631 y la activamos al instante.');
        } else if (/^perfil:/i.test(err)) {
            regFalla('No pudimos guardar tu perfil: ' + err.replace(/^perfil:\s*/i, '') + '. Probá otra vez; si sigue, escribinos por WhatsApp al 6285-2631.');
        } else if (/already registered|already exists|ya registrado|User already/i.test(err)) {
            regFalla('Ese correo ya tiene cuenta. Entrá con «Iniciar sesión» o probá con otro correo.');
        } else if (/password/i.test(err) && /6|weak|short/i.test(err)) {
            regFalla('La contraseña es muy corta: usá 6 caracteres o más.');
        } else {
            regFalla('No pudimos crear la cuenta: ' + err);
        }
        return;
    }
    
    // 🎁 Bienvenida + encuesta (los datos se leen ANTES de limpiar el formulario)
    const nuevoUserId = result?.data?.user?.id || null;
    const correoNuevo = regCorreo();
    const claveNueva = document.getElementById('register-password').value;
    guardarEncuesta(nuevoUserId, encuesta, phone);
    // 🎁 El cupón de bienvenida se crea ANTES de seguir: si la clienta va directo
    // al checkout, el cupón ya existe y aparece en el resumen. Se espera con tope
    // para no trabar el alta si el envío de WhatsApp se cuelga.
    try {
        await Promise.race([
            enviarCuponBienvenida(phone, name, nuevoUserId),
            new Promise(res => setTimeout(() => res({ ok: false, error: 'timeout' }), 6000))
        ]);
    } catch (_e) { /* la cuenta ya está creada; el cupón igual lo manda el retry del checkout */ }
    e.target.reset();

    // Entra directo: no la mandamos a "iniciar sesión" otra vez
    regLimpiaError();
    const entra = await Promise.race([
        loginUser(correoNuevo, claveNueva).catch(() => ({ error: 'no' })),
        new Promise(res => setTimeout(() => res({ error: 'tiempo' }), 12000))
    ]);
    // 🎉 SIEMPRE se ve el resultado: pantalla de gracias y vuelta a la tienda.
    mostrarGraciasCuenta(name || '');
    if (!(entra && !entra.error)) {
        try { showLoginForm(); } catch (_e) { }
    }
});

/* ============================================================
   ENCUESTA DE PERFILAMIENTO (3 preguntas) → cupón de 10%
   Se responde al crear la cuenta. Guarda en `encuestas_perfil`
   (si la tabla no existe todavía, la respuesta no se pierde:
   queda en localStorage y se reintenta después).
   ============================================================ */
/* ============================================================
   ENCUESTA DE BIENVENIDA — 3 pasos, un toque por pregunta
   Las respuestas se guardan en los radios ocultos de siempre
   (enc-interes / enc-origen / enc-edad): leerEncuesta() y el
   guardado en `encuestas_perfil` siguen igual.
   ============================================================ */
const ENC_PASOS = ['interes', 'origen', 'edad'];
let encPasoActual = 0;

function encRespuestas() {
    return ENC_PASOS.map(q => document.querySelector('input[name="enc-' + q + '"]:checked')?.value || null);
}

function encPasoPendiente() {
    const r = encRespuestas();
    const i = r.findIndex(x => !x);
    return i < 0 ? ENC_PASOS.length - 1 : i;
}

function encuestaIrA(n) {
    encPasoActual = Math.max(0, Math.min(ENC_PASOS.length - 1, n));
    const resp = encRespuestas();

    document.querySelectorAll('.enc__step').forEach(p => {
        p.classList.toggle('on', Number(p.dataset.step) === encPasoActual);
    });
    document.querySelectorAll('.enc-opt').forEach(b => {
        const idx = ENC_PASOS.indexOf(b.dataset.q);
        b.classList.toggle('on', resp[idx] === b.dataset.v);
    });

    const hechas = resp.filter(Boolean).length;
    const bar = document.getElementById('encBar');
    if (bar) bar.style.width = Math.round(hechas / ENC_PASOS.length * 100) + '%';

    const listo = document.getElementById('encListo');
    if (listo) listo.classList.toggle('on', hechas === ENC_PASOS.length);

    const back = document.getElementById('encBack');
    if (back) back.hidden = encPasoActual === 0;
}

function elegirEncuesta(boton) {
    if (!boton) return;
    const q = boton.dataset.q, v = boton.dataset.v;
    const input = document.querySelector('input[name="enc-' + q + '"][value="' + v + '"]');
    if (input) input.checked = true;

    encuestaIrA(encPasoActual);          // pinta la elegida y la barra

    // 🎁 Si dijo «una amiga», se resalta (no se esconde) el campo del código de abajo.
    // Nunca frena la encuesta: 3 toques y listo.
    const wrap = $('encRefWrap');
    const inp = $('enc-ref-codigo');
    if (wrap) {
        const esAmiga = (q === 'origen' && v === 'amiga');
        wrap.style.borderColor = esAmiga ? '#ff9686' : '#ffd9d2';
        wrap.style.boxShadow = esAmiga ? '0 0 0 3px rgba(255,150,134,.18)' : 'none';
        if (esAmiga && inp) setTimeout(() => inp.focus(), 260);
    }

    const siguiente = encPasoPendiente();
    setTimeout(() => encuestaIrA(siguiente), 230);   // pasa sola a la que falta
}

// Enter en el campo del código: lo guarda y sigue (no frena nada)
document.addEventListener('DOMContentLoaded', () => {
    const inp = $('enc-ref-codigo');
    if (!inp) return;
    inp.addEventListener('blur', encuestaGuardarCodigoAmiga);
    inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); encuestaGuardarCodigoAmiga(); } });
});

function encuestaGuardarCodigoAmiga() {
    const inp = $('enc-ref-codigo');
    const msg = $('enc-ref-msg');
    const codigo = (inp && inp.value ? inp.value : '').trim().toUpperCase().replace(/[^A-Z0-9._-]/g, '');
    if (!codigo) { try { localStorage.removeItem('baratuss_referido'); } catch (e) { } return; }
    if (codigo.length < 3) {
        if (msg) { msg.style.color = '#b9453a'; msg.textContent = '🤔 Ese código es muy corto: es su nombre de usuario (ej. CINDY93).'; }
        return;
    }
    if (inp) inp.value = codigo;
    try { localStorage.setItem('baratuss_referido', codigo); } catch (e) { }
    if (msg) { msg.style.color = '#1a7f4b'; msg.textContent = '✅ Guardado. Las dos ganan 10% en la primera compra.'; }
}

// Un solo listener para toda la encuesta
document.addEventListener('click', (ev) => {
    const opt = ev.target.closest && ev.target.closest('.enc-opt');
    if (opt) { ev.preventDefault(); elegirEncuesta(opt); return; }
    const back = ev.target.closest && ev.target.closest('#encBack');
    if (back) { ev.preventDefault(); encuestaIrA(encPasoActual - 1); }
});

function encuestaRecordar(n) {
    const box = document.getElementById('encuesta-box');
    if (box) {
        box.classList.remove('enc--nudge');
        void box.offsetWidth;
        box.classList.add('enc--nudge');
    }
    encuestaIrA(n);
}

function leerEncuesta() {
    const v = (n) => document.querySelector('input[name="' + n + '"]:checked')?.value || null;
    const r = { interes: v('enc-interes'), origen: v('enc-origen'), edad: v('enc-edad') };
    if (!r.interes || !r.origen || !r.edad) return null;
    // 🎁 Código de amiga (opcional). Se toma si lo escribió, aunque no haya tocado
    // «Una amiga»: mejor guardarlo que perderle el premio a las dos.
    const inpRef = document.getElementById('enc-ref-codigo');
    const cRef = (inpRef && inpRef.value ? inpRef.value : '').trim().toUpperCase().replace(/[^A-Z0-9._-]/g, '');
    r.codigo_referido = cRef.length >= 3 ? cRef : null;
    return r;
}

// Reintenta mandar las encuestas que quedaron guardadas localmente
async function flushEncuestasPendientes() {
    let cola = [];
    try { cola = JSON.parse(localStorage.getItem('baratuss_encuestas_pend') || '[]'); } catch (e) { return; }
    if (!cola.length) return;
    const quedan = [];
    for (const fila of cola) {
        try {
            const res = await fetch(SUPABASE_URL + '/rest/v1/encuestas_perfil', {
                method: 'POST',
                headers: {
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': 'Bearer ' + SUPABASE_ANON_KEY,
                    'Content-Type': 'application/json',
                    'Prefer': 'return=minimal'
                },
                body: JSON.stringify(fila)
            });
            if (!res.ok) quedan.push(fila);
        } catch (e) { quedan.push(fila); }
    }
    try { localStorage.setItem('baratuss_encuestas_pend', JSON.stringify(quedan)); } catch (e) { }
}

async function guardarEncuesta(userId, r, telefono) {
    const fila = {
        user_id: userId || null,
        telefono: telefono || null,
        interes: r.interes,
        origen: r.origen,
        edad: r.edad,
        codigo_referido: r.codigo_referido || null,
        creado_en: new Date().toISOString(),
    };
    // El código viaja al checkout para no tener que pedirlo dos veces
    try {
        if (r.codigo_referido) localStorage.setItem('baratuss_referido', r.codigo_referido);
    } catch (e) { }
    try {
        const res = await fetch(SUPABASE_URL + '/rest/v1/encuestas_perfil', {
            method: 'POST',
            headers: {
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': 'Bearer ' + SUPABASE_ANON_KEY,
                'Content-Type': 'application/json',
                'Prefer': 'return=minimal'
            },
            body: JSON.stringify(fila)
        });
        if (res.ok) return true;
    } catch (e) { /* tabla pendiente o sin red */ }
    try {
        const cola = JSON.parse(localStorage.getItem('baratuss_encuestas_pend') || '[]');
        cola.push(fila);
        localStorage.setItem('baratuss_encuestas_pend', JSON.stringify(cola));
    } catch (e) { }
    return false;
}

// 🔒 Verificación al crear cuenta (30-sep-2026): conecta los botones.
$('reg-verif-correo-enviar')?.addEventListener('click', regVerificarCorreo);
$('reg-verif-correo-confirmar')?.addEventListener('click', regConfirmarCorreo);
$('reg-verif-correo-enviar-menor')?.addEventListener('click', regVerificarCorreoMenor);
$('reg-verif-correo-confirmar-menor')?.addEventListener('click', regConfirmarCorreoMenor);
$('reg-verif-wa').addEventListener('click', regVerificarWhatsApp);
$('reg-verif-wa-menor').addEventListener('click', regVerificarWhatsAppMenor);
$('reg-verif-wa-resp').addEventListener('click', regVerificarWhatsAppResponsable);

// ===== AUTH — Reset Submit =====
document.getElementById('reset-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('reset-submit');
    btn.disabled = true; btn.textContent = 'Enviando...';
    
    const result = await resetPassword(document.getElementById('reset-email').value);
    btn.disabled = false; btn.textContent = 'Enviar link';
    
    if (result.error) {
        showToast('❌ ' + result.error);
        return;
    }
    showToast('📬 Revisá tu correo para restablecer');
    showLoginForm();
    e.target.reset();
});

// ===== AUTH — Recuperar contraseña (nueva contraseña) =====
// Tras hacer clic en el link del correo, Supabase dispara PASSWORD_RECOVERY
// (o llega el hash #type=recovery en la URL). Mostramos el formulario de nueva contraseña.
let recoveryHandlerReady = false;

function showNewPasswordForm() {
    document.getElementById('login-form').style.display = 'none';
    document.getElementById('register-form').style.display = 'none';
    document.getElementById('reset-form').style.display = 'none';
    document.getElementById('new-password-form').style.display = '';
    document.getElementById('auth-title').textContent = '🔑 Elegí tu nueva contraseña';
    openModal('auth');
}

function setupPasswordRecovery() {
    const client = sb();
    if (!client || recoveryHandlerReady) return;
    recoveryHandlerReady = true;

    client.auth.onAuthStateChange((event) => {
        if (event === 'PASSWORD_RECOVERY') {
            showNewPasswordForm();
        }
        /* Si entra o sale de su cuenta, la lista de cupones se repinta: la clienta
           con sesión nunca ve el mensaje de invitada. */
        if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'TOKEN_REFRESHED') {
            try { if (typeof cargarCuponesCheckout === 'function') setTimeout(cargarCuponesCheckout, 120); } catch (_e) {}
            /* «Ya tenés una entrega»: la sesión puede llegar DESPUÉS de pintar el
               checkout; si no se reintenta acá, la clienta con cuenta no la ve. */
            try { if (typeof sugerirMiEntrega === 'function') setTimeout(sugerirMiEntrega, 200); } catch (_e) {}
            /* En vivo: al entrar la sesión, se engancha el canal de pedidos */
            try { setTimeout(() => { try { if (event === 'SIGNED_OUT') reiniciarPedidosEnVivo(); else pedidosEnVivo(); } catch (_e) {} }, 500); } catch (_e) {}
        }
    });

    // Fallback: si el link del correo ya trae #access_token=...&type=recovery
    // al cargar (por timing del onAuthStateChange), lo detectamos igual.
    if (window.location.hash.indexOf('type=recovery') !== -1) {
        showNewPasswordForm();
    }
}

document.getElementById('new-password-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const client = sb();
    if (!client) { showToast('❌ Supabase no conectado'); return; }

    const btn = document.getElementById('new-password-submit');
    const pass = document.getElementById('new-password').value;
    const pass2 = document.getElementById('new-password-confirm').value;

    if (pass.length < 6) { showToast('❌ La contraseña debe tener al menos 6 caracteres'); return; }
    if (pass !== pass2) { showToast('❌ Las contraseñas no coinciden'); return; }

    btn.disabled = true; btn.textContent = 'Guardando...';
    const { error } = await client.auth.updateUser({ password: pass });
    btn.disabled = false; btn.textContent = 'Guardar contraseña';

    if (error) {
        showToast('❌ ' + error.message);
        return;
    }

    showToast('✅ Contraseña actualizada');
    currentUser = null;
    updateAuthUI();
    closeAllModals();
    e.target.reset();
    // Limpiar el hash (evita re-disparar la recuperación) y volver al inicio
    setTimeout(() => { window.location.href = window.location.origin + '/'; }, 900);
});

// ===== PROFILE — Open =====
document.getElementById('open-profile').addEventListener('click', (e) => {
    e.preventDefault();
    userMenu.classList.remove('user-menu--open');
    if (currentUser) {
        loadProfile();
        openModal('profile');
    }
});

// ===== PROFILE — Save =====
document.getElementById('profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const result = await saveProfile({
        name: document.getElementById('profile-name').value,
        phone: document.getElementById('profile-phone').value,
        address: document.getElementById('profile-address').value,
        city: document.getElementById('profile-city').value
    });
    if (result.error) showToast('❌ ' + result.error);
    else { updateAuthUI(); closeAllModals(); }
});

// ===== ORDERS — Open & Render =====
document.getElementById('open-orders').addEventListener('click', (e) => {
    e.preventDefault();
    userMenu.classList.remove('user-menu--open');
    if (currentUser) openModal('orders');
    else { showToast('Inicia sesión para ver tus pedidos'); openModal('auth'); }
});

async function renderOrders() {
    const container = document.getElementById('orders-body');
    const orders = await loadOrders();

    if (orders.length === 0) {
        container.innerHTML = '<div class="orders-empty"><i class="fas fa-box-open"></i><p>Todavía no tenés pedidos</p></div>';
        return;
    }

    /* ---- el paquete: dónde va ---- */
    const client = sb();
    const refs = orders.map(o => o.reference).filter(Boolean);
    let despachos = [], incidencias = [];
    if (refs.length) {
        const [dsp, inc] = await Promise.all([
            client.from('despachos').select('order_reference,estado_logistico,fecha_programada,destino,notas,updated_at').in('order_reference', refs),
            client.from('incidencias_entrega').select('order_reference,estado,motivo,nivel_aprobado,creado_en').in('order_reference', refs)
        ]);
        despachos = dsp.data || [];
        incidencias = inc.data || [];
    }
    const dspPorRef = {};
    despachos.forEach(d => { if (!dspPorRef[d.order_reference] || new Date(d.updated_at) > new Date(dspPorRef[d.order_reference].updated_at)) dspPorRef[d.order_reference] = d; });
    const incPorRef = {};
    incidencias.forEach(i => { (incPorRef[i.order_reference] = incPorRef[i.order_reference] || []).push(i); });

    container.innerHTML = orders.map(o => `
        <div class="order-card">
            <div class="order-card__header">
                <span class="order-card__id">${o.reference || '#' + String(o.id).slice(0, 8)}</span>
                <span class="order-card__status status--${o.status}">${capitalize(o.status)}</span>
            </div>
            <div class="order-card__items">
                ${(o.items || []).map(i => `<span>${i.emoji || ''} ${i.name} × ${i.qty}</span>`).join(', ')}
            </div>
            <div class="order-card__footer">
                <span>${new Date(o.created_at).toLocaleDateString('es-SV', { year: 'numeric', month: 'long', day: 'numeric' })}</span>
                <strong>$${parseFloat(o.total).toFixed(2)}</strong>
            </div>
            ${pkgSeguimiento(o, dspPorRef[o.reference], incPorRef[o.reference] || [])}
        </div>
    `).join('');

    container.querySelectorAll('[data-pkg-toggle]').forEach(btn => {
        btn.onclick = () => {
            const det = btn.parentElement.querySelector('[data-pkg-detalle]');
            const rot = btn.querySelector('[data-pkg-rot]');
            const abre = det.style.display === 'none';
            det.style.display = abre ? 'block' : 'none';
            if (rot) rot.textContent = abre ? 'Ocultar ▾' : 'Ver detalle ▾';
        };
    });

    /* 🔁 Volver a pagar un pedido que quedó esperando el pago con tarjeta.
       Llama a pagos-noshow (accion reintentar-pago) con la sesión de la cuenta;
       el servidor comprueba que el pedido sea de quien lo pide y devuelve un
       enlace NUEVO de Wompi para el mismo pedido. */
    container.querySelectorAll('[data-pagar]').forEach(btn => {
        btn.onclick = async (ev) => {
            ev.stopPropagation();
            const ref = btn.getAttribute('data-pagar');
            const msg = container.querySelector('[data-pagar-msg="' + (window.CSS && CSS.escape ? CSS.escape(ref) : ref) + '"]');
            btn.disabled = true;
            if (msg) msg.textContent = '⏳ Preparando el enlace de pago…';
            try {
                const tok = await sesionDeCuenta();
                if (!tok) { if (msg) msg.textContent = 'Iniciá sesión para pagar tu pedido.'; return; }
                const r = await fetch(SUPABASE_URL + '/functions/v1/pagos-noshow', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY, 'Authorization': 'Bearer ' + tok },
                    body: JSON.stringify({ accion: 'reintentar-pago', reference: ref })
                });
                const d = await r.json().catch(() => ({}));
                if (d && d.ok && d.url) {
                    if (msg) msg.textContent = '✅ Redirigiendo a la pasarela de pago…';
                    window.location.href = d.url;
                } else {
                    const detalle = (d && d.error) || 'No se pudo preparar el pago.';
                    if (msg) msg.textContent = '😕 ' + detalle;
                    showToast('😕 ' + detalle);
                }
            } catch (_e) {
                if (msg) msg.textContent = '😕 Error de conexión. Probá de nuevo.';
            } finally {
                btn.disabled = false;
            }
        };
    });
}

/* Seguimiento del paquete para el modal de la tienda */
function pkgSeguimiento(o, d, incs) {
    if (!d && !incs.length) return '';
    const PASOS = [
        { t: 'Nuevo pedido', i: '🆕', sub: 'Recibimos tu pedido.' },
        { t: 'En preparación', i: '🔨', sub: 'Los productos se están alistando.' },
        { t: 'Listo para entrega', i: '📦', sub: 'Tu paquete ya está empacado.' },
        { t: 'Salió', i: '🚚', sub: 'Va en camino a entregarte.' },
        { t: 'Entregado', i: '📬', sub: '¡Ya lo tenés con vos!' }
    ];
    const abierta = incs.find(i => ['resuelto', 'resuelta', 'anulada', 'cancelado_cliente'].indexOf(String(i.estado)) === -1);
    const ps2 = String(o.payment_status || '').toLowerCase();
    const pm2 = String(o.payment_method || '').toLowerCase();
    const tarjeta2 = /tarjeta|wompi|card/.test(pm2) || !!o.transaction_id || ps2 === 'aprobado'
        || (!pm2 && ps2 === 'pendiente');
    const pagoPend = tarjeta2 && !/aprobado|pagado|completado/.test(ps2);
    const e = String((d && d.estado_logistico) || o.status || '');
    let actual = 1;
    if (abierta) actual = 1;
    else if (/entregado/.test(e)) actual = 4;
    else if (/salio|en_ruta/.test(e)) actual = 3;
    else if (/preparado|listo/.test(e)) actual = 2;

    const hace = f => {
        const dd = new Date(f); if (isNaN(dd)) return '';
        const min = Math.round((Date.now() - dd) / 60000);
        if (min < 2) return 'ahora';
        if (min < 60) return 'hace ' + min + ' min';
        const h = Math.round(min / 60);
        if (h < 24) return 'hace ' + h + ' h';
        const dias = Math.round(h / 24);
        return dias === 1 ? 'ayer' : 'hace ' + dias + ' d';
    };

    const eventos = [];
    if (o.created_at) eventos.push({ f: o.created_at, i: '🛒', t: 'Pedido creado', sub: '$' + parseFloat(o.total || 0).toFixed(2) });
    if (d && d.notas) {
        String(d.notas).split('\n').forEach(linea => {
            const t = String(linea || '').trim();
            if (!t || /cindy|decidir|pulso|interno/i.test(t)) return;
            const mf = t.match(/(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/);
            if (!mf) return;
            const f = mf[1] + 'T' + mf[2] + ':00';
            const tr =
                /AGRAD/i.test(t) ? { i: '💛', t: 'Te confirmamos tu pedido' } :
                /RESP-CONF|CONF.*RESP/i.test(t) ? { i: '✅', t: 'Confirmaste tu entrega' } :
                /CONF-2H/i.test(t) ? { i: '⏰', t: 'Te pedimos confirmar 2 horas antes' } :
                /RECORD/i.test(t) ? { i: '⏰', t: 'Te enviamos el recordatorio de entrega' } :
                /REPROG/i.test(t) ? { i: '📅', t: 'Coordinamos un cambio de fecha' } :
                /CONTINGENCIA RESUELTA/i.test(t) ? { i: '✅', t: 'La novedad de tu pieza quedó resuelta' } :
                /CONTINGENCIA/i.test(t) ? { i: '⚠️', t: 'Hubo una novedad con tu pieza y te avisamos' } :
                /ESPERANDO REPOSICI/i.test(t) ? { i: '⏳', t: 'Estamos reponiendo tu pieza' } :
                /REPOSICI/i.test(t) ? { i: '📦', t: 'Coordinamos la entrega de tu reposición' } :
                /REEMPLAZO/i.test(t) ? { i: '📦', t: 'Te enviamos otra pieza igual' } :
                /ENTREGA AGENDADA|AGENDAD/i.test(t) ? { i: '📅', t: 'Coordinamos la entrega de tu pedido' } :
                /ENTREGADO/i.test(t) ? { i: '📬', t: 'Entregado' } : null;
            if (tr) eventos.push({ f, i: tr.i, t: tr.t });
        });
    }
    if (!eventos.some(x => /novedad/i.test(x.t))) {
        incs.forEach(i => eventos.push({ f: i.creado_en, i: '⚠️', t: 'Novedad con tu pedido: ' + (i.motivo || 'contingencia'), sub: i.nivel_aprobado ? 'resuelta' : '' }));
    }
    eventos.sort((a, b) => new Date(a.f) - new Date(b.f));

    const pasos = PASOS.map((p, idx) => {
        const hecho = idx < actual;
        const color = hecho || idx === actual ? '#ff9686' : '#e5e7eb';
        const circulo = `<div style="width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;
            background:${hecho ? '#ff9686' : '#fff'};border:2px solid ${color};font-size:14px;
            color:${hecho ? '#fff' : (idx === actual ? '#ff9686' : '#c9cbd1')}">${hecho ? '✓' : (idx === actual ? p.i : '')}</div>`;
        const linea = idx < PASOS.length - 1 ? `<div style="flex:1;height:2px;background:${idx < actual ? '#ff9686' : '#eaecef'};margin-top:-16px"></div>` : '';
        return `<div style="display:flex;align-items:flex-start;flex:${idx < PASOS.length - 1 ? '1' : '0'};min-width:0">
            <div style="display:flex;flex-direction:column;align-items:center;gap:5px;width:72px">
                ${circulo}
                <span style="font-size:9.5px;text-align:center;line-height:1.15;color:${idx === actual ? '#111' : '#8a8f98'};font-weight:${idx === actual ? '700' : '500'}">${p.t}</span>
            </div>${linea}
        </div>`;
    }).join('');

    return `<div style="margin-top:10px">
        <button type="button" data-pkg-toggle style="width:100%;text-align:left;cursor:pointer;display:flex;align-items:center;gap:8px;
            padding:9px 11px;border-radius:12px;border:1px solid #eee;background:#fafafa">
            <span style="font-size:15px">${pagoPend ? '⏳' : (abierta ? '⚠️' : PASOS[actual].i)}</span>
            <span style="flex:1;min-width:0">
                <span style="display:block;font-weight:800;font-size:13px;color:${pagoPend ? '#b45309' : (abierta ? '#dc2626' : '#2563eb')}">${pagoPend ? 'Esperando el pago' : (abierta ? 'En contingencia' : PASOS[actual].t)}</span>
                ${d && d.destino ? `<span style="display:block;font-size:11.5px;color:#777">${d.destino}</span>` : ''}
            </span>
            <span data-pkg-rot style="font-size:11.5px;color:#888;white-space:nowrap">Ver detalle ▾</span>
        </button>
        <div data-pkg-detalle style="display:none;margin-top:10px">
            <div style="background:#eef4fc;border-radius:12px;padding:12px 14px;display:flex;gap:12px;align-items:flex-start">
                <span style="font-size:22px;line-height:1">${abierta ? '⚠️' : PASOS[actual].i}</span>
                <div>
                    <div style="font-weight:800;font-size:14px;color:#1f2937">${abierta ? 'Hay una novedad con tu pedido' : PASOS[actual].t}</div>
                    <div style="font-size:12px;color:#55607a;margin-top:2px">${abierta ? 'Te escribimos por WhatsApp para resolverlo juntas.' : PASOS[actual].sub}</div>
                    ${pagoPend ? `<button type="button" class="btn btn--primary btn--sm" data-pagar="${String(o.reference || '')}"
                        style="margin-top:10px">💳 Volver a pagar</button>
                    <div data-pagar-msg="${String(o.reference || '')}" style="font-size:12px;color:#8a6b66;margin-top:6px"></div>` : ''}
                </div>
            </div>
            <div style="display:flex;align-items:flex-start;margin:16px 0 6px">${pasos}</div>
            <div style="margin-top:12px;border:1px solid #eee;border-radius:12px;overflow:hidden">
                <div style="padding:9px 12px;background:#fafafa;font-weight:800;font-size:12.5px">🕐 Historial del paquete</div>
                <div style="padding:4px 12px 10px">
                    ${eventos.map(ev => `<div style="display:flex;gap:10px;align-items:flex-start;padding:8px 0;border-bottom:1px solid #f3f3f3">
                        <span style="font-size:14px;line-height:1.2">${ev.i}</span>
                        <span style="flex:1;min-width:0">
                            <span style="display:block;font-size:12.5px;font-weight:600;color:#1f2937">${ev.t}</span>
                            ${ev.sub ? `<span style="display:block;font-size:11px;color:#8a8f98">${ev.sub}</span>` : ''}
                        </span>
                        <span style="font-size:10.5px;color:#9aa0a6;white-space:nowrap">${hace(ev.f)}</span>
                    </div>`).join('') || '<div style="font-size:12px;color:#8a8f98;padding:10px 0">Todavía no hay movimientos.</div>'}
                </div>
            </div>
        </div>
    </div>`;
}

// ===== WISHLIST — Open & UI =====
document.getElementById('open-wishlist-menu').addEventListener('click', (e) => {
    e.preventDefault();
    userMenu.classList.remove('user-menu--open');
    openWishlist();
});
document.getElementById('wishlist-btn').addEventListener('click', openWishlist);

function openWishlist() {
    const sidebar = document.getElementById('wishlist-sidebar');
    const items = document.getElementById('wishlist-items');
    const wishes = getWishlistProducts();
    
    if (wishes.length === 0) {
        items.innerHTML = '<div class="cart-empty"><i class="fas fa-heart"></i><p>No tenés favoritos aún</p></div>';
    } else {
        items.innerHTML = wishes.map(p => `
            <div class="cart-item">
                <div class="cart-item__img ${p.imgClass}">${p.emoji}</div>
                <div class="cart-item__info">
                    <div class="cart-item__name">${p.name}</div>
                    <div class="cart-item__price">$${p.price.toFixed(2)}</div>
                    <button class="add-to-cart" data-id="${p.id}" style="margin-top:8px;padding:8px 16px;background:var(--gray-100);border:none;border-radius:8px;cursor:pointer;font-size:0.8rem;">🛒 Añadir al carrito</button>
                </div>
                <button class="cart-item__remove" onclick="toggleWishlist(${p.id})"><i class="fas fa-trash-alt"></i></button>
            </div>
        `).join('');
        
        document.querySelectorAll('#wishlist-items .add-to-cart').forEach(btn => {
            btn.addEventListener('click', () => { addToCart(parseInt(btn.dataset.id)); });
        });
    }
    
    sidebar.classList.add('open');
    cartOverlay.classList.add('open');
    document.body.style.overflow = 'hidden';
}

document.getElementById('wishlist-close').addEventListener('click', () => {
    document.getElementById('wishlist-sidebar').classList.remove('open');
    cartOverlay.classList.remove('open');
    document.body.style.overflow = '';
});

function updateWishlistUI() {
    document.getElementById('wish-count').textContent = wishlist.size;
}

// ===== CHECKOUT — Método de pago =====
const C807_FEE = 1.00; // Retiro en agencia C807 (solo tarjeta)
const DELIVERY_FEE = C807_FEE; // compatibilidad

// (30-nov-2026) Se quitó el aviso «Entrega coordinada con Cindy»: el cliente
// elige punto + día + hora y con eso alcanza. Se deja la función vacía para no
// romper las llamadas antiguas.
function showPointWhatsApp() { }

// Muestra la dirección de la agencia C807 elegida + link a Google Maps
function showC807Address() {
    const sel = $('checkout-c807-point');
    if (!sel) return;
    const opt = sel.options[sel.selectedIndex];
    const addrBox = $('checkout-c807-address');
    if (!addrBox || !opt) return;
    const address = opt.getAttribute('data-address');
    const mapsUrl = opt.getAttribute('data-maps');
    if (address) {
        $('c807-address-name').textContent = opt.textContent.trim();
        $('c807-address-text').textContent = address;
        addrBox.style.display = '';
        const mapsLink = $('c807-address-maps');
        if (mapsLink) {
            if (mapsUrl) {
                mapsLink.href = mapsUrl;
                mapsLink.style.display = 'inline-block';
            } else {
                mapsLink.style.display = 'none';
            }
        }
    } else {
        addrBox.style.display = 'none';
    }
}

// ===== RESERVA DE STOCK (10 minutos) — Fase 1+2 entregas =====
const STOCK_API_URL = 'https://lizybztwnlrlvsrmgnug.functions.supabase.co/stock-api';
const RESERVA_MINUTOS = 10;
let reservaTimerId = null;

function sessionToken() {
    let t = localStorage.getItem('baratuss_sesion');
    if (!t) {
        t = 'web-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
        localStorage.setItem('baratuss_sesion', t);
    }
    return t;
}

// Reserva los productos del carrito al entrar al checkout (el primero que llega gana)
// `minutos` permite extender la reserva durante la verificación (la clienta necesita
// tiempo para recibir el código de WhatsApp y confirmarlo → 20 min).
async function reservarCarrito(minutos = RESERVA_MINUTOS) {
    if (!cart.length) return true;
    try {
        const r = await fetch(STOCK_API_URL + '/reservar', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                items: cart.map(i => ({ id: i.id, qty: i.qty || 1 })),
                token: sessionToken(),
                minutos: minutos
            })
        });
        const d = await r.json();
        if (!d.ok) {
            let msg = 'No pudimos reservar tu pedido 😕';
            if (d.motivo === 'reservada_por_otro') msg = '😮 Otra persona está comprando este producto ahora mismo. Probá en unos minutos.';
            else if (d.motivo === 'sin_stock') msg = '❌ Este producto acaba de venderse.';
            showToast(msg);
            if (d.producto) {
                cart = cart.filter(i => String(i.id) !== String(d.producto));
                saveCart(); updateCartUI();
            }
            return false;
        }
        cart = cart.map(i => ({ ...i, reservadoHasta: Date.now() + minutos * 60 * 1000 }));
        saveCart();
        iniciarTimerReserva(minutos * 60);
        return true;
    } catch (e) {
        console.log('Error reservando stock:', e.message);
        return true; // si falla la red, no bloqueamos la compra
    }
}

// Venta definitiva (descuento atomico en el servidor)
async function venderCarrito(items) {
    try {
        const r = await fetch(STOCK_API_URL + '/vender', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                items: items.map(i => ({ id: i.id, qty: i.qty || 1 })),
                token: sessionToken()
            })
        });
        return await r.json();
    } catch (e) {
        console.log('Error en venta de stock:', e.message);
        return { ok: true }; // no bloquear si falla la red
    }
}

// Devuelve el stock de los productos (se usa cuando el pedido NO se pudo guardar)
async function devolverCarrito(items) {
    for (const it of items) {
        try {
            await fetch(SUPABASE_URL + '/rest/v1/rpc/devolver_stock', {
                method: 'POST',
                headers: {
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': 'Bearer ' + SUPABASE_ANON_KEY,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ p_id: Number(it.id), p_qty: Number(it.qty || 1) })
            });
        } catch (e) {
            console.log('No se pudo devolver el stock de', it.id, e.message);
        }
    }
}

// Avisa al negocio por Telegram cuando algo no salió bien con un pedido
async function avisarFalloPedido(datos) {
    try {
        await fetch(SUPABASE_URL + '/functions/v1/avisar-fallo', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': 'Bearer ' + SUPABASE_ANON_KEY
            },
            body: JSON.stringify(datos)
        });
    } catch (_e) { /* silencioso: no romper la experiencia del cliente */ }
}

// Pantalla de fallo: NUNCA mostrar ticket falso. Mensaje claro + WhatsApp directo.
function mostrarFalloPedido(waUrl, items, total, detalle) {
    const viejo = document.getElementById('fallo-pedido');
    if (viejo) viejo.remove();
    const lista = (items || []).map(i => (i.qty || 1) + '× ' + i.name).join(' · ');
    const div = document.createElement('div');
    div.id = 'fallo-pedido';
    div.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.55);display:flex;'
        + 'align-items:center;justify-content:center;z-index:99999;padding:16px;';
    div.innerHTML =
        '<div style="background:#fff;border-radius:18px;max-width:420px;width:100%;padding:24px;'
        + 'text-align:center;font-family:inherit;">'
        + '<div style="font-size:2.2rem;margin-bottom:8px;">😕</div>'
        + '<h3 style="margin:0 0 8px;font-size:1.05rem;color:#333;">No pudimos registrar tu pedido</h3>'
        + '<p style="font-size:.85rem;color:#666;line-height:1.5;margin:0 0 14px;">'
        + 'No se te cobró nada y <strong>tu stock quedó liberado</strong>.<br>'
        + 'Escribinos por WhatsApp y lo cerramos al instante 🙌</p>'
        + '<div style="background:#fff6f4;border-radius:12px;padding:10px 12px;font-size:.78rem;'
        + 'color:#8a5b52;margin-bottom:14px;text-align:left;">' + lista
        + '<br><strong>Total: $' + Number(total || 0).toFixed(2) + '</strong></div>'
        + '<a href="' + waUrl + '" target="_blank" rel="noopener" style="display:block;background:#25D366;'
        + 'color:#fff;padding:12px;border-radius:100px;text-decoration:none;font-weight:700;'
        + 'font-size:.9rem;margin-bottom:8px;">💬 Escribir por WhatsApp</a>'
        + '<button onclick="document.getElementById(\'fallo-pedido\').remove()" style="background:none;'
        + 'border:none;color:#999;font-size:.8rem;cursor:pointer;">Cerrar</button></div>';
    document.body.appendChild(div);
    if (detalle) console.log('Detalle del fallo del pedido:', detalle);
}

// Contador visible de la reserva
function iniciarTimerReserva(segundos) {
    const aviso = $('reserva-aviso');
    const t = $('reserva-timer');
    if (!aviso || !t) return;
    aviso.style.display = '';
    let s = segundos;
    clearInterval(reservaTimerId);
    const pintar = () => {
        const m = Math.floor(s / 60);
        const ss = String(s % 60).padStart(2, '0');
        t.textContent = m + ':' + ss;
    };
    pintar();
    reservaTimerId = setInterval(() => {
        s--;
        if (s <= 0) {
            clearInterval(reservaTimerId);
            aviso.innerHTML = '⏰ <b>Tu reserva expiró.</b> Volvé a seleccionar el producto.';
            return;
        }
        pintar();
    }, 1000);
}

// ===== CÓDIGO ÚNICO (cupón o referido) — clasificación EN SERVIDOR =====
// Un solo input para todo. El navegador solo cotiza; el servidor decide si es
// cupón (validar_cupon) o código de amiga (profiles.codigo_referido) y recalcula.
let codigoAplicado = null;   // { codigo, tipo, valor, tope } — lo llena la cotización del servidor

// Descuento SOLO sobre productos (el envío nunca lleva descuento), con tope
function descuentoCodigo(baseTotal) {
    if (!codigoAplicado || !baseTotal) return 0;
    const bruto = Number(baseTotal) * Number(codigoAplicado.valor || 0) / 100;
    const tope = (codigoAplicado.tope === null || codigoAplicado.tope === undefined) ? 1e9 : Number(codigoAplicado.tope);
    return Math.round(Math.min(bruto, tope) * 100) / 100;
}

// El código elegido en el <select> (lo manda al servidor, que es quien clasifica
// cupón vs referido). codigoAplicado es solo la cotización visual del cupón.
function codigoEnviado() {
    // El campo de escribir solo lo usa la invitada; con cuenta manda el cupón del
    // desplegable (el de bienvenida queda aplicado solo).
    if (esInvitadoCheckout()) {
        const ref = $('ref-amiga-codigo');
        if (ref && ref.value && ref.value.trim()) return ref.value.trim().toUpperCase().replace(/[^A-Z0-9._-]/g, '');
    }
    const sel = $('cupon-select');
    return (sel && sel.value ? sel.value.trim().toUpperCase() : null);
}

/* 🔐 ¿Qué puede escribir cada quien? (20-dic-2026)
   · CUPÓN (descuento propio): solo el desplegable de sus cupones si tiene sesión.
     La invitada NO ve la lista (no tiene cupones), escribe un código si le dieron uno.
   · El código de amiga/referido es SOLO al CREAR la cuenta: en el checkout ya no se
     pregunta ni se escribe. */
function esInvitadoCheckout() {
    return !currentUser;
}

function pintarCuponSegunSesion() {
    /* 🎟️ El campo para ESCRIBIR un cupón solo lo ve la INVITADA. Con cuenta, los
       cupones van en el desplegable de arriba; no se escribe código ni se pregunta
       por amigas (el código de amiga es solo al CREAR la cuenta). */
    const wrap = $('ref-amiga-wrap');
    const solo = $('cupon-solo-lista');
    const tit = $('ref-amiga-titulo');
    const invitado = esInvitadoCheckout();
    if (wrap) wrap.style.display = invitado ? '' : 'none';
    if (solo) solo.style.display = 'none';
    if (tit) {
        tit.innerHTML = '…o escribí el código de tu cupón <span style="font-weight:400;color:#b3a5a2;">(si te dieron uno)</span>';
    }
}


/* 🎁 CÓDIGO DE AMIGA en el checkout
   El servidor decide (cupones?accion=cotizar): cupón o código de referido.
   Aquí solo se muestra el descuento; crear-pedido lo vuelve a validar. */
async function aplicarReferido() {
    const inp = $('ref-amiga-codigo');
    const msg = $('cupon-msg');
    const codigo = (inp && inp.value ? inp.value : '').trim().toUpperCase().replace(/[^A-Z0-9._-]/g, '');
    const decir = (txt, color) => { if (msg) { msg.style.display = ''; msg.style.color = color; msg.textContent = txt; } };
    if (codigo.length < 3) { decir('✏️ Escribí el código de tu cupón.', '#b9453a'); return; }
    if (inp) inp.value = codigo;
    decir('⏳ Revisando el código…', '#8a6b66');
    try {
        const tel = normalizarTelefono($('checkout-phone')?.value || '');
        const r = await fetch(SUPABASE_URL + '/functions/v1/cupones', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY, 'Authorization': 'Bearer ' + SUPABASE_ANON_KEY },
            body: JSON.stringify({ accion: 'cotizar', codigo: codigo, telefono: tel || null, subtotal: getCartTotal(), sesion_token: await sesionDeCuenta() })
        });
        const d = await r.json().catch(() => ({}));
        if (d && d.ok) {
            codigoAplicado = { codigo: d.codigo || codigo, tipo: d.tipo || 'referido', valor: Number(d.valor || 0), tope: (d.tope === null || d.tope === undefined) ? null : Number(d.tope) };
            const desc = descuentoCodigo(getCartTotal());
            const quien = d.de ? ' de ' + d.de : '';
            decir('✅ Código' + quien + ' aplicado · −$' + desc.toFixed(2) + (d.tipo === 'referido' ? ' (10% en tu primera compra)' : ''), '#1a7f4b');
            try { localStorage.setItem('baratuss_referido', codigoAplicado.codigo); } catch (e) { }
            const sel = $('cupon-select'); if (sel) sel.value = '';
        } else {
            codigoAplicado = null;
            decir('❌ ' + (d && d.mensaje ? d.mensaje : 'Ese cupón no sirve.'), '#b9453a');
        }
    } catch (e) {
        codigoAplicado = null;
        decir('📡 No pudimos revisar el código. Probá otra vez en un momento.', '#b9453a');
    }
    updateCheckoutUI();
    updateCartUI();
}

function initRefAmiga() {
    const inp = $('ref-amiga-codigo');
    if (!inp) return;
    // El código que dejó en la encuesta al crear la cuenta viene puesto
    try {
        const guardado = localStorage.getItem('baratuss_referido');
        if (guardado && !inp.value) inp.value = guardado;
    } catch (e) { }
    // Enter aplica, sin esperar el botón
    inp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); aplicarReferido(); }
    });
    // Al escribir, se limpia el cupón elegido en la lista (un solo código a la vez)
    inp.addEventListener('input', () => {
        const sel = $('cupon-select');
        if (sel && sel.value && inp.value.trim()) { sel.value = ''; codigoAplicado = null; }
    });
}

// 🎟️ Cupones del cliente en el checkout: puebla el <select> con los cupones ACTIVOS
// de la clienta (endpoint /cupones acción listar). Ya no se escribe el código.
let _cuponesCliente = [];
let _retryBienvenida = false;

/* El código interno no le dice nada a la clienta: se muestra el nombre del cupón */
function nombreCuponCliente(c) {
    const o = String((c && c.origen) || '').toLowerCase();
    if (o === 'referido' || o === 'amiga' || o === 'referido_usado') return '💛 Cupón de amiga';
    if (o === 'bienvenida') return '🎁 Cupón de bienvenida';
    if (o === 'contingencia' || o === 'compensacion') return '🎟️ Cupón de compensación';
    if (o === 'promocion' || o === 'promo') return '✨ Cupón de promoción';
    return '🎟️ Cupón BARATUSS';
}

async function cargarCuponesCheckout() {
    const sel = $('cupon-select');
    if (!sel) return;
    sel.innerHTML = '<option value="">Sin cupón 🎟️</option>';
    _cuponesCliente = [];

    /* Manda la SESIÓN, no la variable: si la clienta ya inició sesión, es clienta
       aunque currentUser todavía no se haya cargado (nunca debe verse como invitada). */
    let u = currentUser || null;
    try {
        const c = sb();
        if (!u && c && c.auth) {
            const ses = await c.auth.getSession();
            u = (ses && ses.data && ses.data.session && ses.data.session.user) || null;
            if (u) currentUser = u;
        }
    } catch (_e) { /* sin sesión → invitada */ }

    /* La pantalla de cupones depende de la sesión: invitada escribe códigos;
       con cuenta solo ve el desplegable de sus cupones del perfil. */
    pintarCuponSegunSesion();

    const tel = normalizarTelefono($('checkout-phone')?.value || '')
        || ((u && u.profile && u.profile.phone) || (u && (u.phone || (u.user_metadata && u.user_metadata.phone))) || '').trim();
    try {
        const r = await fetch(SUPABASE_URL + '/functions/v1/cupones', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': 'Bearer ' + SUPABASE_ANON_KEY
            },
            body: JSON.stringify({ accion: 'listar', telefono: tel, user_id: (u && u.id) || currentUser?.id || null })
        });
        const d = await r.json().catch(() => ({}));
        const cupones = (d && d.ok && Array.isArray(d.cupones)) ? d.cupones : [];
        _cuponesCliente = cupones.filter(c => !c.usado_en && (!c.expira_en || new Date(c.expira_en) > new Date()) && c.activo !== false);
        _cuponesCliente.forEach(c => {
            const opt = document.createElement('option');
            opt.value = c.codigo;
            /* Se muestra con nombre, no el código interno: la clienta no sabe qué es "AMIG7K2P" */
            opt.textContent = nombreCuponCliente(c) + ' · ' + Number(c.valor) + '% de descuento'
                + (c.tope ? ' (tope $' + Number(c.tope).toFixed(2) + ')' : '');
            sel.appendChild(opt);
        });
        if (!_cuponesCliente.length) {
            const opt = document.createElement('option');
            opt.value = '';
            opt.textContent = u ? 'No tenés cupones disponibles 🎟️' : 'Entrá a tu cuenta para ver tus cupones 🎟️';
            sel.appendChild(opt);
        }
        /* La etiqueta dice cuántos tiene, para que se note que la lista está ahí */
        const lab = document.querySelector('#cupon-box label');
        if (lab) {
            if (!u) lab.innerHTML = '🎟️ ¿Tenés un cupón? <span style="font-weight:400;color:#b3a5a2;">(escribilo abajo)</span>';
            else if (_cuponesCliente.length) lab.innerHTML = '🎟️ Tus cupones (' + _cuponesCliente.length + ') — elegí uno';
            else lab.innerHTML = '🎟️ No tenés cupones disponibles <span style="font-weight:400;color:#b3a5a2;">(te avisamos por WhatsApp cuando te regalemos uno)</span>';
        }
        /* 🎁 Primera compra: el cupón de bienvenida (10%) se aplica solo a la factura. */
        if (u && !codigoAplicado) {
            const bienvenida = _cuponesCliente.find(c => String(c.origen || '').toLowerCase() === 'bienvenida');
            if (bienvenida) {
                if (sel) sel.value = bienvenida.codigo;
                codigoAplicado = {
                    codigo: bienvenida.codigo,
                    tipo: 'cupon',
                    origen: 'bienvenida',
                    valor: Number(bienvenida.valor || 0),
                    tope: (bienvenida.tope === null || bienvenida.tope === undefined) ? null : Number(bienvenida.tope)
                };
                const msg = $('cupon-msg');
                if (msg) { msg.style.display = ''; msg.style.color = '#b9453a'; msg.style.fontWeight = '700'; msg.textContent = '🎁 ¡Se agregó tu 10% de bienvenida! −$' + descuentoCodigo(getCartTotal()).toFixed(2) + ' (se descuenta al final)'; }
                updateCheckoutUI();
                updateCartUI();
            } else if (!_retryBienvenida) {
                /* 🩹 Si la clienta acaba de crear la cuenta, el cupón puede llegar un
                   pelín DESPUÉS de este listado (race). Se reintenta una sola vez. */
                _retryBienvenida = true;
                setTimeout(() => { _retryBienvenida = false; cargarCuponesCheckout(); }, 1500);
            }
        }
    } catch (_e) {
        /* sin conexión → queda "Sin cupón" */
    }
}

// Al elegir un cupón del select, lo aplica (el descuento ya viene en la lista).
function aplicarCuponSelect() {
    const sel = $('cupon-select');
    const msg = $('cupon-msg');
    const codigo = (sel && sel.value ? sel.value.trim().toUpperCase() : '');
    if (!codigo) { quitarCodigo(); return; }
    const refInp = $('ref-amiga-codigo'); if (refInp) refInp.value = '';
    const c = _cuponesCliente.find(x => x.codigo === codigo);
    if (c) {
        codigoAplicado = {
            codigo: c.codigo,
            tipo: 'cupon',
            origen: String(c.origen || '').toLowerCase(),
            valor: Number(c.valor || 0),
            tope: (c.tope === null || c.tope === undefined) ? null : Number(c.tope)
        };
        const desc = descuentoCodigo(getCartTotal());
        if (String(c.origen || '').toLowerCase() === 'bienvenida') {
            if (msg) { msg.style.display = ''; msg.style.color = '#b9453a'; msg.style.fontWeight = '700'; msg.textContent = '🎁 ¡Se agregó tu 10% de bienvenida! −$' + desc.toFixed(2) + ' (se descuenta al final)'; }
        } else {
            if (msg) { msg.style.display = ''; msg.style.color = '#1a7f4b'; msg.textContent = '✅ Cupón ' + c.codigo + ' aplicado: −$' + desc.toFixed(2); }
        }
    } else {
        codigoAplicado = null;
        if (msg) { msg.style.display = ''; msg.style.color = '#b9453a'; msg.textContent = '❌ Ese cupón ya no está disponible'; }
    }
    updateCheckoutUI();
    updateCartUI();
}

function quitarCodigo() {
    codigoAplicado = null;
    const msg = $('cupon-msg');
    if (msg) { msg.style.display = 'none'; msg.textContent = ''; }
    const sel = $('cupon-select');
    if (sel) sel.value = '';
    const refInp = $('ref-amiga-codigo');
    if (refInp) refInp.value = '';
    updateCheckoutUI();
    updateCartUI();
}

function initCuponUI() {
    const sel = $('cupon-select');
    if (sel) sel.addEventListener('change', aplicarCuponSelect);
    initRefAmiga();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initCuponUI);
else initCuponUI();

// ===== PLAN 2 (19-sep-2026): teléfono obligatorio, WhatsApp y pago adelantado =====
const EF_PAGOS = SUPABASE_URL + '/functions/v1/pagos-noshow';
const HEADERS_PAGOS = {
    'Content-Type': 'application/json',
    'apikey': SUPABASE_ANON_KEY,
    'Authorization': 'Bearer ' + SUPABASE_ANON_KEY
};

/* 🔐 VERIFICAR CÓDIGOS CON LA SESIÓN DE LA CUENTA
   Las edge functions verificar-codigo-wa / verificar-codigo-correo usan el
   token de la SESIÓN (header Authorization) para saber a QUÉ cuenta marcarle
   el teléfono/correo como verificado. Si se manda el token anónimo (HEADERS_PAGOS),
   la base responde ok pero el perfil queda en 'pendiente' y el pedido se bloquea.
   Este helper manda el token de la sesión si existe; si no hay sesión (invitado
   en el checkout), cae al anónimo como antes. */
async function headersVerif() {
    let tok = null;
    try { tok = await sesionDeCuenta(); } catch (_e) { }
    return {
        'Content-Type': 'application/json',
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': 'Bearer ' + (tok || SUPABASE_ANON_KEY)
    };
}

// ===== 🎁 10% DE BIENVENIDA (display) — 24-sep-2026 =====
// REGLA (30-sep-2026): el 10% de bienvenida YA NO se aplica solo. Ahora se entrega
// únicamente como CUPÓN (código BIENXXXXXX que se manda por WhatsApp al CREAR la
// cuenta verificada). El invitado NO recibe 10%. Por eso el descuento automático
// queda desactivado: el único camino es el cupón que entra en el paso "Cupón".
//   (El servidor también dejó de aplicar el 10% automático; ver crear-pedido/wompi-checkout.)
let _bienvenida = { tel: '', aplica: false, consultado: false };

function descuentoBienvenida(subtotal) {
    return 0;   // 🎁 sin descuento automático: el 10% es SOLO por cupón
}

// Consulta el estado del teléfono (verificado + si le toca el 10%). No revela de quién es.
async function consultarBienvenida(force) {
    const tel = normalizarTelefono(($('checkout-phone')?.value || ''));
    if (!tel) { _bienvenida = { tel: '', aplica: false, consultado: true }; updateCheckoutUI(); return; }
    if (!force && _bienvenida.tel === tel && _bienvenida.consultado) { updateCheckoutUI(); return; }
    _bienvenida = { tel, aplica: false, consultado: false };
    try {
        const r = await fetch(VERIF_ESTADO_URL, {
            method: 'POST', headers: HEADERS_PAGOS,
            body: JSON.stringify({ telefono: tel })
        });
        const d = await r.json().catch(() => ({}));
        const aplica = false;   // 🎁 10% solo por cupón: el descuento automático está desactivado
        _bienvenida = { tel, aplica, consultado: true };
    } catch (_e) {
        _bienvenida = { tel, aplica: false, consultado: true };
    }
    updateCheckoutUI();
}

// Normaliza el teléfono: 8 dígitos (7000-0000) → 503XXXXXXXX. Devuelve '' si no es válido.
function normalizarTelefono(v) {
    let t = String(v || '').replace(/\D/g, '');
    if (t.startsWith('0')) t = '503' + t.slice(1);
    if (t.length === 8) t = '503' + t;
    return (t.length === 11 && t.startsWith('503')) ? t : '';
}

// Valida nombre + teléfono ANTES de crear el pedido. Si la clienta eligió verificar
// por CORREO, valida y devuelve el correo (es su medio de contacto). El correo del
// documento tributario sigue viviendo en datosFactura.
// 🪪 DUI (30-sep-2026): normaliza a 9 dígitos (sin guiones ni espacios).
function normalizarDUI(v) {
    const d = String(v || '').replace(/\D/g, '');
    return d.length === 9 ? d : '';
}

/* 🪪 DUI (16-dic-2026): la clienta escribe solo los números, SIN guion.
   La pantalla lo formatea sola: 8 dígitos + «-» + el último (12345678-9).
   No deja escribir más de 9 dígitos (los legales de El Salvador). */
function formatearDUI(el) {
    if (!el) return;
    const d = String(el.value || '').replace(/\D/g, '').slice(0, 9);
    const f = d.length > 8 ? d.slice(0, 8) + '-' + d.slice(8) : d;
    if (el.value !== f) el.value = f;
}
(function () {
    const CAMPOS_DUI = ['register-dui', 'register-dui-menor', 'checkout-dui', 'checkout-dui-responsable'];
    const esDui = (el) => !!(el && el.id && CAMPOS_DUI.indexOf(el.id) >= 0);
    const aplicar = (ev) => { if (esDui(ev.target)) formatearDUI(ev.target); };
    document.addEventListener('input', aplicar, true);
    document.addEventListener('focusin', aplicar, true);
    document.addEventListener('blur', aplicar, true);
})();

// 👧 MENOR DE EDAD (30-sep-2026): lee el formulario y devuelve los datos (o null si no es menor).
function toggleMenorForm() {
    const esMenor = document.querySelector('input[name="menor-edad"]:checked')?.value === 'si';
    // Identidad (paso 3): nombre + DUI del mayor, o datos de identidad del menor/responsable.
    const idMayor = $('identidad-mayor-form');
    const idMenor = $('identidad-menor-form');
    if (idMayor) idMayor.style.display = esMenor ? 'none' : '';
    if (idMenor) idMenor.style.display = esMenor ? '' : 'none';
    // Contacto (paso 4): teléfono del mayor, o teléfonos del menor y su responsable.
    const coMayor = $('contacto-mayor-form');
    const coMenor = $('contacto-menor-form');
    if (coMayor) coMayor.style.display = esMenor ? 'none' : '';
    if (coMenor) coMenor.style.display = esMenor ? '' : 'none';
    // 👧 Para menor, los teléfonos se confirman con los botones del formulario
    // (el bloque de verificación por WhatsApp del mayor no aplica).
    const verifWa = $('checkout-verificacion');
    if (verifWa) verifWa.style.display = esMenor ? 'none' : '';
}

function datosMenor() {
    const esMenor = document.querySelector('input[name="menor-edad"]:checked')?.value === 'si';
    if (!esMenor) return null;
    const menorNombre = ($('menor-nombre').value || '').trim();
    const menorFechaNac = ($('menor-fecha-nac').value || '').trim();
    const menorTelefono = normalizarTelefono($('menor-telefono').value);
    const responsableNombre = ($('responsable-nombre').value || '').trim();
    const responsableRelacion = ($('responsable-relacion').value || '').trim();
    const responsableTelefono = normalizarTelefono($('responsable-telefono').value);
    const responsableCorreo = ($('responsable-correo').value || '').trim();
    const autorizacion = !!$('menor-autorizacion').checked;
    return { esMenor, menorNombre, menorFechaNac, menorTelefono, responsableNombre, responsableRelacion, responsableTelefono, responsableCorreo, autorizacion };
}

// 👧 MENOR EN CREAR CUENTA (30-sep-2026): 1ª pregunta "¿eres mayor?"; según respuesta, F-1 o F-2.
function toggleRegMenorForm() {
    const esMenor = document.querySelector('input[name="reg-mayor-edad"]:checked')?.value === 'no';
    const f1 = $('reg-f1');
    const f2 = $('reg-f2');
    if (f1) f1.style.display = esMenor ? 'none' : '';
    if (f2) f2.style.display = esMenor ? '' : 'none';
    // La verificación y el correo van pegados a cada campo (F-1 o F-2),
    // así que al mostrar/ocultar F-1/F-2 ya queda todo en su lugar.
}

function datosRegMenor() {
    const esMenor = document.querySelector('input[name="reg-mayor-edad"]:checked')?.value === 'no';
    if (!esMenor) return null;
    return {
        esMenor: true,
        menorNombre: ($('reg-menor-nombre').value || '').trim(),
        menorFechaNac: ($('reg-menor-fecha-nac').value || '').trim(),
        menorTelefono: normalizarTelefono($('reg-menor-telefono').value),
        responsableNombre: ($('reg-responsable-nombre').value || '').trim(),
        responsableRelacion: ($('reg-responsable-relacion').value || '').trim(),
        responsableTelefono: normalizarTelefono($('reg-responsable-telefono').value),
        responsableCorreo: ($('reg-responsable-correo').value || '').trim(),
        autorizacion: !!$('reg-menor-autorizacion').checked
    };
}

// ══════════════════════════════════════════════════════════════════════
// 🔒 VERIFICACIÓN AL CREAR CUENTA (30-sep-2026)
// Antes de crear la cuenta se confirman correo (código 6) y WhatsApp
// ("escribinos primero"), reutilizando los endpoints del checkout.
// ══════════════════════════════════════════════════════════════════════
function regTelefono() {
    const menor = datosRegMenor();
    return normalizarTelefono(menor ? $('reg-menor-telefono').value : $('register-phone').value);
}
function regCorreo() {
    const menor = datosRegMenor();
    const el = $(menor ? 'register-email-menor' : 'register-email');
    return (el ? (el.value || '') : '').trim().toLowerCase();
}

async function regVerificarCorreoTarget(emailInputId, enviarId, codigoId, confirmarId, msgId, forzar) {
    const correo = ($(emailInputId).value || '').trim().toLowerCase();
    const msg = $(msgId);
    if (!correo || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(correo)) {
        msg.textContent = '✏️ Escribí bien tu correo arriba 👆';
        return { ok: false, motivo: 'correo_invalido' };
    }
    const btn = $(enviarId);
    btn.disabled = true;
    msg.textContent = '📨 Pidiendo el código…';
    try {
        const r = await fetchLimite(VERIF_CORREO_ENVIAR_URL, {
            method: 'POST', headers: HEADERS_PAGOS,
            body: JSON.stringify({
                correo,
                nombre: (($('register-name').value || $('reg-menor-nombre').value) || '').trim(),
                // 👉 Si la clienta pide un código, SE MANDA, aunque el correo ya esté
                // confirmado. Antes el servidor se negaba y la pantalla no se movía.
                forzar: true
            })
        }, 12000);
        const d = await r.json().catch(() => ({}));

        // 🔴 El caso que confundía: el correo YA está confirmado → no se manda nada.
        if (d && d.ok && d.motivo === 'ya_verificado') {
            // 🚫 (21-dic-2026) Si ese correo ya es de OTRA cuenta, se bloquea acá:
            // no puede crear una cuenta con un dato ajeno. Alerta en esta ventana.
            if (d.en_uso) {
                msg.innerHTML = '⛔ <b>' + correo + '</b> ya está registrado a otra cuenta.'
                    + '<br><span style="color:#b00020;">Entrá con tu contraseña o usá otro correo.</span>';
                msg.style.color = '#b00020';
                btn.disabled = false;
                return { ok: false, motivo: 'correo_en_uso' };
            }
            msg.innerHTML = '✅ <b>' + correo + ' ya está confirmado.</b> No hace falta código: seguí con el siguiente paso.'
                + '<br><a href="#" style="color:#3a52a8;font-weight:700;font-size:.74rem;" onclick="event.preventDefault();'
                + 'regVerificarCorreoTarget(\'' + emailInputId + '\',\'' + enviarId + '\',\'' + codigoId + '\',\'' + confirmarId + '\',\'' + msgId + '\',true);">'
                + 'Igual quiero recibir un código nuevo</a>';
            const cod = $(codigoId); if (cod) cod.disabled = false;
            const conf = $(confirmarId); if (conf) conf.style.display = '';
            btn.style.display = '';   // el botón se queda: puede volver a pedirlo
            btn.disabled = false;
            return d;
        }

        if (d && d.ok) {
            const mins = Number(d.vigencia_seg) === 180 ? '3 minutos' : (Number(d.vigencia_seg) ? Math.round(Number(d.vigencia_seg) / 60) + ' minutos' : 'unos minutos');
            msg.innerHTML = '📬 ¡Listo! Te mandamos un código de 6 números a <b>' + correo + '</b>.'
                + '<br><span style="color:#8a6b66;">⏱️ Vale ' + mins + '. Copialo tal cual (sin espacios) y pegalo acá arriba.</span>';
            const cod = $(codigoId); if (cod) { cod.disabled = false; cod.focus(); }
            const conf = $(confirmarId); if (conf) conf.style.display = '';
            return d;
        }
        const m = d && d.motivo;
        if (m === 'cooldown') msg.textContent = '⏳ Esperá ' + (d.segundos_reenvio || 30) + ' segundos para pedir otro.';
        else if (m === 'limite_envios' || m === 'limite_ip') msg.textContent = '⏳ Pediste muchos códigos seguidos. Esperá unos minutos (o confirmá por WhatsApp 💬).';
        else if (m === 'sin_credenciales') msg.textContent = '😕 El envío de correo no está disponible ahora. Confirmá por WhatsApp 💬';
        else if (m === 'correo_invalido') msg.textContent = '✏️ Ese correo no parece válido.';
        else msg.textContent = '😕 No pudimos mandar el código. Probá de nuevo en un momento.';
        return d;
    } catch (_e) {
        msg.textContent = '📡 Error de conexión. Probá de nuevo en un momento.';
        return { ok: false, motivo: 'red' };
    } finally {
        btn.disabled = false;
    }
}

/* Mira si el correo del registro ya está confirmado (sin pulsar nada) */
async function regEstadoCorreoInicial() {
    const correo = (($('register-email') || {}).value || '').trim().toLowerCase();
    if (!correo || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(correo)) return;
    const estado = await estadoCorreoVerif(correo);
    const msg = $('reg-verif-correo-msg');
    const btn = $('reg-verif-correo-enviar');
    const conf = $('reg-verif-correo-confirmar');
    const cod = $('reg-verif-correo-codigo');
    if (estado === 'verificado' && msg) {
        msg.innerHTML = '✅ <b>' + correo + ' ya está confirmado.</b> Podés seguir sin código…'
            + '<br><span style="color:#8a6b66;">…o pedir uno nuevo igual, con el botón de arriba.</span>';
        if (btn) { btn.style.display = ''; btn.textContent = '📧 Enviar código igual'; }
        if (conf) conf.style.display = '';
        if (cod) cod.disabled = false;
    } else if (estado === 'pendiente' && msg) {
        if (btn) btn.style.display = '';
        if (conf) conf.style.display = '';
        if (cod) cod.disabled = false;
        if (/ya está confirmado/i.test(msg.textContent)) msg.textContent = '';
    }
}

async function regConfirmarCorreoTarget(emailInputId, codigoId, confirmarId, msgId) {
    const correo = ($(emailInputId).value || '').trim().toLowerCase();
    const codigo = ($(codigoId).value || '').replace(/\D/g, '');
    if (codigo.length !== 6) { showToast('✏️ Escribí los 6 números del código'); return { ok: false, motivo: 'codigo_invalido' }; }
    if (!correo) { showToast('📧 Escribí primero tu correo'); return { ok: false, motivo: 'correo_invalido' }; }
    const btn = $(confirmarId);
    if (btn) btn.disabled = true;
    try {
        const r = await fetchLimite(VERIF_CORREO_CONFIRMAR_URL, {
            method: 'POST', headers: await headersVerif(),
            body: JSON.stringify({ correo, codigo })
        }, 12000);
        const d = await r.json().catch(() => ({}));
        if (d && d.ok) {
            $(msgId).textContent = '🎉 ¡Correo confirmado!';
            $(msgId).style.color = '#1a7f4b';
            $(codigoId).value = '';
            // 📬 Ya confirmado: se quita la leyenda de «si no llega en 2 minutos, revisá SPAM».
            const spam = $(msgId === 'reg-verif-correo-msg-menor' ? 'reg-verif-correo-spam-menor' : 'reg-verif-correo-spam');
            if (spam) spam.style.display = 'none';
            showToast('✅ ¡Correo confirmado!');
            /* Avisa al registro por pasos que ya puede avanzar solo. */
            try { document.dispatchEvent(new CustomEvent('reg-correo-confirmado', { detail: { codigoId } })); } catch (_e) { }
            return d;
        }
        const m = d && d.motivo;
        if (m === 'incorrecto') $(msgId).textContent = '🤔 Código incorrecto. Te quedan ' + (d.intentos_restantes || 0) + ' intentos.';
        else if (m === 'expirado') $(msgId).textContent = '⏰ Código vencido. Pedí uno nuevo.';
        else if (m === 'demasiados_intentos') $(msgId).textContent = '🙈 Muchos intentos. Pedí un código nuevo.';
        else if (m === 'sin_codigo') $(msgId).textContent = '🤔 Primero pedí el código (botón «Reenviar código»).';
        else $(msgId).textContent = '😕 No pudimos confirmar. Probá de nuevo.';
        $(codigoId).value = '';
        return d;
    } catch (_e) {
        $(msgId).textContent = '😕 Error de conexión. Probá de nuevo.';
        return { ok: false, motivo: 'red' };
    } finally {
        if (btn) btn.disabled = false;
    }
}

function regVerificarCorreo(forzar) { return regVerificarCorreoTarget('register-email', 'reg-verif-correo-enviar', 'reg-verif-correo-codigo', 'reg-verif-correo-confirmar', 'reg-verif-correo-msg', forzar); }
function regConfirmarCorreo() { return regConfirmarCorreoTarget('register-email', 'reg-verif-correo-codigo', 'reg-verif-correo-confirmar', 'reg-verif-correo-msg'); }
function regVerificarCorreoMenor(forzar) { return regVerificarCorreoTarget('register-email-menor', 'reg-verif-correo-enviar-menor', 'reg-verif-correo-codigo-menor', 'reg-verif-correo-confirmar-menor', 'reg-verif-correo-msg-menor', forzar); }
function regConfirmarCorreoMenor() { regConfirmarCorreoTarget('register-email-menor', 'reg-verif-correo-codigo-menor', 'reg-verif-correo-confirmar-menor', 'reg-verif-correo-msg-menor'); }

let _pollRegWA = null;
async function regVerificarWhatsAppTarget(telInputId, btnId, msgId, nombreId) {
    const tel = normalizarTelefono($(telInputId).value);
    if (!tel) { showToast('📱 Escribí primero el teléfono'); return; }
    const btn = $(btnId);
    btn.disabled = true;
    $(msgId).textContent = '📨 Preparando tu confirmación…';
    const ventana = window.open('', '_blank');
    try {
        const r = await fetch(VERIF_WA_TOKEN_URL, {
            method: 'POST', headers: HEADERS_PAGOS,
            body: JSON.stringify({ telefono: tel, nombre: (nombreId ? ($(nombreId).value || '').trim() : '') })
        });
        const d = await r.json().catch(() => ({}));
        if (d && d.ok && d.ya_verificado) {
            if (ventana) ventana.close();
            // 🚫 (21-dic-2026) Si ese WhatsApp ya es de OTRA cuenta, se bloquea acá:
            // no puede crear una cuenta con un número ajeno. Alerta en esta ventana.
            if (d.en_uso) {
                $(msgId).innerHTML = '⛔ Ese WhatsApp ya está registrado a otra cuenta.'
                    + '<br><span style="color:#b00020;">Entrá a tu cuenta o usá otro número.</span>';
                $(msgId).style.color = '#b00020';
                if (btn) { btn.disabled = false; btn.textContent = '📲 Confirmar por WhatsApp'; }
                return;
            }
            $(msgId).textContent = '🎉 ¡Ya estaba confirmado!';
            $(msgId).style.color = '#1a7f4b';
            if (btn) { btn.disabled = true; btn.textContent = '✅ Confirmado'; }
            showToast('✅ ¡WhatsApp ya estaba confirmado!');
            /* Ya está verificado: avanza solo al siguiente paso. */
            try { document.dispatchEvent(new CustomEvent('reg-wa-confirmado')); } catch (_e) { }
        } else if (d && d.ok) {
            const link = d.wa_link || ('https://wa.me/50362852631?text=' + encodeURIComponent('Hola BARATUSS 💛 Confirmar ' + (d.token || '')));
            if (ventana) ventana.location.href = link; else window.open(link, '_blank', 'noopener');
            $(msgId).innerHTML = '📲 Tocá <b>ENVIAR</b> en WhatsApp y volvé acá (se confirma sola): <a href="' + link + '" target="_blank" rel="noopener" style="color:#25D366;font-weight:700;">💬 Abrir WhatsApp</a>';
            regPollWhatsAppTarget(tel, msgId, btnId);
        } else {
            if (ventana) ventana.close();
            const m = d && d.motivo;
            if (m === 'cooldown') $(msgId).textContent = '⏳ Esperá ' + (d.segundos_reenvio || 30) + ' segundos para pedir otra.';
            else $(msgId).textContent = '😕 No pudimos preparar la confirmación. Probá de nuevo.';
        }
    } catch (_e) {
        if (ventana) ventana.close();
        $(msgId).textContent = '😕 Error de conexión. Probá de nuevo.';
    } finally {
        // No re-habilitar si ya quedó en «✅ Confirmado» (branch ya_verificado).
        if (btn && btn.textContent !== '✅ Confirmado') btn.disabled = false;
    }
}

function regVerificarWhatsApp() { regVerificarWhatsAppTarget('register-phone', 'reg-verif-wa', 'reg-verif-wa-msg', 'register-name'); }
function regVerificarWhatsAppMenor() { regVerificarWhatsAppTarget('reg-menor-telefono', 'reg-verif-wa-menor', 'reg-verif-wa-menor-msg', 'reg-menor-nombre'); }
function regVerificarWhatsAppResponsable() { regVerificarWhatsAppTarget('reg-responsable-telefono', 'reg-verif-wa-resp', 'reg-verif-wa-resp-msg', 'reg-responsable-nombre'); }
// 👧 MENOR COMO INVITADO (30-sep-2026): verificar teléfono de la menor y del responsable.
function verificarWhatsAppMenor() { regVerificarWhatsAppTarget('menor-telefono', 'menor-verif-wa', 'menor-verif-wa-msg', 'menor-nombre'); }
function verificarWhatsAppResponsable() { regVerificarWhatsAppTarget('responsable-telefono', 'responsable-verif-wa', 'responsable-verif-wa-msg', 'responsable-nombre'); }

function regPollWhatsAppTarget(tel, msgId, btnId) {
    if (_pollRegWA) clearInterval(_pollRegWA);
    let intentos = 0;
    _pollRegWA = setInterval(async () => {
        intentos++;
        if (intentos > 40) {
            clearInterval(_pollRegWA); _pollRegWA = null;
            $(msgId).textContent = '🕐 Todavía no vemos tu mensaje. Tocá el botón de nuevo.';
            const b = btnId ? $(btnId) : null;
            if (b) b.disabled = false;
            return;
        }
        // 🚫 (21-dic-2026) Consulta DIRECTA a verificacion-estado (no telefonoEstaVerificado,
        // que es fail-OPEN para la venta): en el registro hay que distinguir «verificado» de
        // «verificado por OTRA cuenta». Si el número ya tiene dueño, se frena acá mismo.
        let d = null;
        try {
            const r = await fetch(VERIF_ESTADO_URL, {
                method: 'POST', headers: HEADERS_PAGOS,
                body: JSON.stringify({ telefono: tel })
            });
            d = await r.json().catch(() => ({}));
        } catch (_e) { return; }

        if (d && d.telefono_en_uso) {
            clearInterval(_pollRegWA); _pollRegWA = null;
            $(msgId).innerHTML = '⛔ Ese WhatsApp ya está registrado a otra cuenta.'
                + '<br><span style="color:#b00020;">Usá otro número o entrá a tu cuenta.</span>';
            $(msgId).style.color = '#b00020';
            const b = btnId ? $(btnId) : null;
            if (b) { b.disabled = false; b.textContent = '📲 Confirmar por WhatsApp'; }
            return;
        }

        const ok = !!(d && d.telefono_verificado);
        if (ok) {
            clearInterval(_pollRegWA); _pollRegWA = null;
            $(msgId).textContent = '🎉 ¡WhatsApp confirmado!';
            $(msgId).style.color = '#1a7f4b';
            // Deja el botón en estado "confirmado": ya no se ve como botón de "continuar".
            const b = btnId ? $(btnId) : null;
            if (b) { b.disabled = true; b.textContent = '✅ Confirmado'; }
            showToast('✅ ¡WhatsApp confirmado!');
            /* Avisa al registro por pasos que ya puede avanzar solo (mismo patrón
               que el correo: la confirmación ES el paso siguiente). */
            try { document.dispatchEvent(new CustomEvent('reg-wa-confirmado')); } catch (_e) { }
        }
    }, 3000);
}

/* Red con límite de tiempo: si el servidor no contesta, NO se queda congelado. */
async function fetchLimite(url, opts, ms) {
    const tope = ms || 6000;
    const ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    const t = setTimeout(() => { if (ctl) { try { ctl.abort(); } catch (_e) { } } }, tope);
    try {
        return await Promise.race([
            fetch(url, Object.assign({}, opts || {}, ctl ? { signal: ctl.signal } : {})),
            new Promise((_, rechazar) => setTimeout(() => rechazar(new Error('tiempo_agotado')), tope + 50))
        ]);
    } finally { clearTimeout(t); }
}

async function regEstadoVerificacion(payload) {
    try {
        const r = await fetchLimite(VERIF_ESTADO_URL, {
            method: 'POST', headers: HEADERS_PAGOS,
            body: JSON.stringify(payload)
        }, 6000);
        const d = await r.json().catch(() => ({}));
        if (d && d.interruptor === 'activo') {
            return { correo_verificado: !!d.correo_verificado, telefono_verificado: !!d.telefono_verificado };
        }
        return { correo_verificado: true, telefono_verificado: true };
    } catch (_e) {
        return { correo_verificado: true, telefono_verificado: true };   // si falla, no bloquear
    }
}

async function regVerificacionCompleta() {
    const menor = datosRegMenor();
    const correo = regCorreo();
    const res = { ok: true, faltan: [] };
    if (menor) {
        // 👧 Menor: correo de la menor + teléfono de la menor + teléfono del responsable.
        const telMenor = normalizarTelefono($('reg-menor-telefono').value);
        const telResp = normalizarTelefono($('reg-responsable-telefono').value);
        const dCorreo = await regEstadoVerificacion({ correo });
        const dMenor = telMenor ? await regEstadoVerificacion({ telefono: telMenor }) : { telefono_verificado: false };
        const dResp = telResp ? await regEstadoVerificacion({ telefono: telResp }) : { telefono_verificado: false };
        if (!dCorreo.correo_verificado) res.faltan.push('correo');
        if (!dMenor.telefono_verificado) res.faltan.push('telefono-menor');
        if (!dResp.telefono_verificado) res.faltan.push('telefono-responsable');
    } else {
        // 🙋 Mayor: las DOS — correo Y WhatsApp. De esto dependen los mensajes
        // y la cuenta: si falta una, la cuenta no se puede crear.
        const tel = normalizarTelefono($('register-phone').value);
        const d = await regEstadoVerificacion(tel ? { correo, telefono: tel } : { correo });
        if (!d.correo_verificado) res.faltan.push('correo');
        if (!d.telefono_verificado) res.faltan.push('whatsapp');
    }
    res.ok = res.faltan.length === 0;
    return res;
}

function validarDatosCompra() {
    const menor = datosMenor();
    // 🪪 Con cuenta el nombre, teléfono y DUI salen del perfil (no se preguntan en el
    // checkout): si los campos quedaron vacíos, los tomamos de la cuenta para no pedir
    // «Escribí el nombre» sin tener dónde escribirlo.
    const perfil = (currentUser && currentUser.profile) || {};
    // 🧾 user_metadata vive en el JWT (se guarda al registrarse): es más confiable que
    // currentUser.profile, que depende de que la query de `profiles` haya respondido.
    const meta = (currentUser && currentUser.user_metadata) || {};
    let nombre, tel, dui;
    if (menor) {
        // 👧 Menor: la identidad del pedido es la menor; el DUI es del responsable.
        nombre = menor.menorNombre;
        tel = menor.menorTelefono;
        dui = normalizarDUI($('checkout-dui-responsable').value);
    } else {
        nombre = ($('checkout-name').value || '').trim() || (perfil.name || '').trim() || (meta.name || '').trim();
        tel = normalizarTelefono($('checkout-phone').value) || normalizarTelefono(perfil.phone) || normalizarTelefono(meta.phone);
        dui = normalizarDUI($('checkout-dui').value) || normalizarDUI(perfil.dui) || normalizarDUI(meta.dui);
    }
    if (!nombre) { showToast('📝 Falta tu nombre (paso Identidad, campo «Nombre completo»)'); return null; }
    if (!tel) {
        showToast('📱 Falta tu teléfono para coordinar la entrega (paso Contacto)');
        mostrarAvisoTel('❌ Ese número no parece correcto — escribilo así: 7000-0000', false);
        return null;
    }
    mostrarAvisoTel('✅ Te escribiremos al ' + tel.slice(3, 7) + '-' + tel.slice(7), true);
    // 🪪 DUI OBLIGATORIO (30-sep-2026)
    if (!dui) { showToast('🪪 Falta tu DUI (paso Identidad, campo «Tu DUI» — 9 dígitos, ej. 12345678-9)'); return null; }
    const medio = menor ? 'whatsapp' : medioVerificacion();
    let correo = null;
    if (medio === 'correo') {
        correo = ($('checkout-verif-email').value || '').trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(correo)) {
            showToast('📧 Escribí un correo válido para confirmar tu compra');
            return null;
        }
    }
    // 👧 MENOR DE EDAD (30-sep-2026): validar la autorización si es menor.
    if (menor) {
        if (menor.menorNombre.length < 2) { showToast('👧 Escribí el nombre de la menor'); return null; }
        if (!menor.menorFechaNac) { showToast('👧 Poné la fecha de nacimiento de la menor'); return null; }
        if (!menor.menorTelefono) { showToast('👧 Escribí el teléfono de la menor'); return null; }
        if (menor.responsableNombre.length < 2) { showToast('👧 Escribí el nombre del responsable legal'); return null; }
        if (!menor.responsableRelacion) { showToast('👧 Elegí la relación del responsable'); return null; }
        if (!menor.responsableTelefono) { showToast('👧 Escribí el teléfono del responsable'); return null; }
        if (!menor.autorizacion) { showToast('👧 El responsable debe autorizar la compra (marcá la casilla)'); return null; }
    }
    return { nombre, tel, dui, preferido: medio, correo, menor };
}

// 🪪 Pre-rellena los campos ocultos del checkout con los datos de la cuenta, para que
// el resumen y la validación final no le pidan «nombre» a quien ya inició sesión.
function poblarDatosDeSesion() {
    if (!currentUser) return;
    const perfil = currentUser.profile || {};
    const meta = currentUser.user_metadata || {};
    const set = (id, v) => { const el = $(id); if (el && v && !el.value) el.value = v; };
    set('checkout-name', ((perfil.name || meta.name || '') + '').trim());
    set('checkout-phone', perfil.phone || meta.phone || '');
    set('checkout-dui', perfil.dui || meta.dui || '');
    set('checkout-email', perfil.email || currentUser.email || '');
}

// 👤 IDENTIDAD (paso 3, solo invitado): valida nombre + DUI (o identidad de la menor + responsable).
// Es la primera mitad del formulario, separada del teléfono/verificación (paso Contacto).
function validarIdentidad() {
    const menor = datosMenor();
    if (menor) {
        if (menor.menorNombre.length < 2) { showToast('👧 Escribí el nombre de la menor'); return false; }
        if (!menor.menorFechaNac) { showToast('👧 Poné la fecha de nacimiento de la menor'); return false; }
        if (menor.responsableNombre.length < 2) { showToast('👧 Escribí el nombre del responsable legal'); return false; }
        if (!menor.responsableRelacion) { showToast('👧 Elegí la relación del responsable'); return false; }
        if (!normalizarDUI($('checkout-dui-responsable').value)) { showToast('🪪 Escribí el DUI del responsable (9 dígitos)'); return false; }
        return true;
    }
    const nombre = ($('checkout-name').value || '').trim();
    if (!nombre) { showToast('📝 Escribí tu nombre completo'); return false; }
    if (!normalizarDUI($('checkout-dui').value)) { showToast('🪪 Escribí tu DUI completo (9 dígitos, ej. 12345678-9)'); return false; }
    return true;
}

function resumenIdentidad() {
    const menor = datosMenor();
    if (menor) return '👤 ' + menor.menorNombre.split(' ')[0] + ' (menor)';
    const nombre = ($('checkout-name').value || '').trim();
    return '👤 ' + (nombre.split(' ')[0] || '');
}

function mostrarAvisoTel(msg, ok) {
    const el = $('telefono-aviso');
    if (!el) return;
    el.textContent = msg || '';
    el.style.color = ok ? '#1a7f4b' : '#b9453a';
    el.style.display = msg ? '' : 'none';
}

// Bloquea el pago en efectivo cuando el cliente ya no retiró antes (2ª vez → pago adelantado)
function bloquearEfectivo(on) {
    const radio = document.querySelector('input[name="pay-method"][value="efectivo"]');
    const aviso = $('pago-adelantado-aviso');
    if (!radio) return;
    if (on) {
        if (radio.checked) document.querySelector('input[name="pay-method"][value="tarjeta"]').checked = true;
        radio.disabled = true;
        const label = radio.closest('label');
        if (label) { label.style.opacity = '.45'; label.style.pointerEvents = 'none'; }
        if (aviso) aviso.style.display = '';
    } else {
        radio.disabled = false;
        const label = radio.closest('label');
        if (label) { label.style.opacity = ''; label.style.pointerEvents = ''; }
        if (aviso) aviso.style.display = 'none';
    }
}

// Al escribir el teléfono: guarda el intento (recuperación de carrito) y consulta
// si el cliente tiene entregas sin retirar → pide pago adelantado.
async function revisarClienteEnCheckout() {
    const tel = normalizarTelefono($('checkout-phone').value);
    if (!tel) { bloquearEfectivo(false); return; }
    const nombre = $('checkout-name').value.trim();
    try {
        if (cart.length) {
            fetch(EF_PAGOS, {
                method: 'POST', headers: HEADERS_PAGOS,
                body: JSON.stringify({ accion: 'guardar-intento', telefono: tel, nombre, items: cart, total: getCartTotal() })
            }).catch(() => {});
        }
        const r = await fetch(EF_PAGOS, {
            method: 'POST', headers: HEADERS_PAGOS,
            body: JSON.stringify({ accion: 'consultar-cliente', telefono: tel })
        });
        const d = await r.json().catch(() => ({}));
        bloquearEfectivo(!!(d && d.pago_adelantado));
    } catch (_e) { bloquearEfectivo(false); }
}

// ══════════════════════════════════════════════════════════════════════
// 🔐 VERIFICACIÓN DE CLIENTES (24-sep-2026) — confirmar WhatsApp antes de pagar
// El servidor (crear-pedido / wompi-checkout) EXIGE el teléfono verificado
// cuando el interruptor `plan_verificacion_clientes` está ACTIVO. Acá está la
// pantalla que le permite a la clienta verificarlo en el momento.
// ══════════════════════════════════════════════════════════════════════
async function telefonoEstaVerificado(tel) {
    try {
        const r = await fetch(VERIF_ESTADO_URL, {
            method: 'POST', headers: HEADERS_PAGOS,
            body: JSON.stringify({ telefono: tel })
        });
        const d = await r.json().catch(() => ({}));
        if (!d || d.interruptor !== 'activo') return true;   // sin verificación → libre
        return !!(d && d.telefono_verificado);
    } catch (_e) { return true; }   // si no se puede consultar, NO bloquear la venta
}

// ===== VERIFICACIÓN POR WHATSAPP "escribinos primero" (sin código, 25-sep-2026) =====
// El botón pide un token corto al backend (iniciar-verificacion-wa), abre WhatsApp con
// un mensaje preescrito y hace polling de verificacion-estado hasta que el webhook
// (whatsapp-webhook) marque ese número como verificado. No se escribe ningún código.
let _pollVerifWA = null;

async function iniciarVerificacionWhatsApp() {
    const tel = normalizarTelefono($('checkout-phone').value);
    if (!tel) { showToast('📱 Escribí primero tu teléfono'); return; }
    const nombre = $('checkout-name').value.trim();
    const btn = $('verif-enviar');
    btn.disabled = true;
    $('verif-msg').textContent = '📨 Preparando tu confirmación…';
    // Abrimos la pestaña YA (dentro del gesto del clic) para que el navegador no la bloquee.
    const ventana = window.open('', '_blank');
    try {
        const r = await fetch(VERIF_WA_TOKEN_URL, {
            method: 'POST', headers: HEADERS_PAGOS,
            body: JSON.stringify({ telefono: tel, nombre })
        });
        const d = await r.json().catch(() => ({}));
        if (d && d.ok && d.ya_verificado) {
            if (ventana) ventana.close();
            $('verif-msg').textContent = '🎉 ¡Tu WhatsApp ya estaba confirmado! Ya podés continuar 💗';
            terminarVerificacionWhatsApp();
            return;
        }
        if (d && d.ok) {
            const link = d.wa_link || ('https://wa.me/50362852631?text=' + encodeURIComponent('Hola BARATUSS 💛 Confirmar ' + (d.token || '')));
            if (ventana) ventana.location.href = link; else window.open(link, '_blank', 'noopener');
            $('verif-msg').innerHTML = '📲 Te abrimos WhatsApp con un mensaje listo. <b>Tocá ENVIAR</b> y volvé acá: se confirma sola. 👇<br>'
                + '<a href="' + link + '" target="_blank" rel="noopener" style="display:inline-block;margin:8px 0;padding:10px 16px;background:#25D366;color:#fff;border-radius:10px;font-weight:700;text-decoration:none;">💬 Abrir WhatsApp y enviar</a>';
            const estado = $('verif-estado');
            estado.style.display = '';
            estado.style.color = '#1a7f4b';
            estado.textContent = '⏳ Esperando tu mensaje… (esto se confirma solo)';
            iniciarPollingVerificacion(tel);
        } else {
            if (ventana) ventana.close();
            const motivo = d && d.motivo;
            if (motivo === 'cooldown') {
                $('verif-msg').textContent = '⏳ Esperá ' + (d.segundos_reenvio || 30) + ' segundos para pedir otra confirmación.';
            } else if (motivo === 'limite_envios' || motivo === 'limite_ip') {
                $('verif-msg').innerHTML = '⏳ Pediste muchas confirmaciones seguidas. Esperá un momento y volvé a intentarlo.';
            } else {
                $('verif-msg').innerHTML = '😕 No pudimos preparar la confirmación por WhatsApp. Esperá un momento y volvé a intentarlo.';
            }
        }
    } catch (_e) {
        if (ventana) ventana.close();
        $('verif-msg').innerHTML = '😕 Error de conexión. Probá de nuevo en un momento.';
    } finally {
        btn.disabled = false;
    }
}

function iniciarPollingVerificacion(tel) {
    detenerPollingVerificacion();
    let intentos = 0;
    _pollVerifWA = setInterval(async () => {
        intentos++;
        if (intentos > 40) {   // ~2 minutos
            detenerPollingVerificacion();
            const estado = $('verif-estado');
            if (estado) {
                estado.textContent = '🕐 Todavía no vemos tu mensaje. Revisá que lo hayas enviado y tocá el botón de nuevo 💗';
                estado.style.color = '#b9453a';
            }
            return;
        }
        const ok = await telefonoEstaVerificado(tel);
        if (ok) {
            detenerPollingVerificacion();
            terminarVerificacionWhatsApp();
        }
    }, 3000);
}

function detenerPollingVerificacion() {
    if (_pollVerifWA) { clearInterval(_pollVerifWA); _pollVerifWA = null; }
}

function terminarVerificacionWhatsApp() {
    detenerPollingVerificacion();
    $('checkout-verificacion').style.display = 'none';
    const estado = $('verif-estado');
    if (estado) { estado.style.display = 'none'; estado.textContent = ''; }
    showToast('✅ ¡WhatsApp confirmado!');
    consultarBienvenida(true);   // 🎁 al quedar verificado, recalculamos si le toca el 10%
    // Avanza solo: si sigue en el paso de contacto, continúa al cupón.
    if (checkoutPasoActual === 2) setTimeout(() => continuarPaso(2), 400);
}

// ===== MEDIO DE VERIFICACIÓN (09-dic-2026): solo WhatsApp =====
// El selector "¿por dónde querés confirmar?" y el correo se quitaron: la compra
// invitada se confirma SIEMPRE por WhatsApp. El correo ya no es medio de verificación.
function medioVerificacion() {
    return 'whatsapp';
}

function cambiarMedioVerificacion() {
    // Ya no hay selección de medio: la compra invitada se confirma siempre por WhatsApp.
    // Solo dejamos que el bloque de WhatsApp arranque oculto (lo muestra garantizarVerificacion).
    const gWa = $('checkout-verificacion');
    if (gWa) gWa.style.display = 'none';
}

async function correoEstaVerificado(correo) {
    try {
        const r = await fetch(VERIF_ESTADO_URL, {
            method: 'POST', headers: HEADERS_PAGOS,
            body: JSON.stringify({ correo: (correo || '').trim().toLowerCase() })
        });
        const d = await r.json().catch(() => ({}));
        if (!d || d.interruptor !== 'activo') return true;   // sin verificación → libre
        return !!(d && d.correo_verificado);
    } catch (_e) { return true; }   // si no se puede consultar, NO bloquear la venta
}

/* ============================================================
   VERIFICACIÓN POR CORREO — estado claro, sin mentir nunca
   Estados del panel:
     inicial   → "Enviarme el código"
     enviado   → "🔄 Reenviar código" + cuenta atrás (30 s)
     verificado→ ✅ ya confirmado, sin botones de envío
   ============================================================ */
let verifCorreoTimer = null;

function correoValido(c) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(c || '').trim()); }

function pintarCorreoVerificado() {
    const correo = ($('checkout-verif-email')?.value || '').trim().toLowerCase();
    const msg = $('verif-correo-msg');
    if (msg) msg.innerHTML = '✅ <b>' + (correo || 'Tu correo') + ' ya está confirmado.</b> Podés seguir sin código (tocá «Crear cuenta»)'
        + '<br><small style="color:#8a6b66;">…o pedir uno igual con el botón de arriba.</small>';
    // El botón de enviar NO se esconde nunca: si lo pide, se le manda igual
    const enviar = $('verif-correo-enviar'); if (enviar) { enviar.style.display = ''; enviar.disabled = false; enviar.textContent = 'Enviar código igual 📧'; }
    const re = $('verif-correo-reenviar'); if (re) { re.hidden = true; re.disabled = true; }
    // Todo sigue visible: si pide un código, lo va a poder escribir
    const fila = $('verif-correo-fila'); if (fila) fila.style.display = '';
    const inp = $('verif-correo-codigo'); if (inp) inp.disabled = false;
    const conf = $('verif-correo-confirmar'); if (conf) conf.style.display = '';
    const ayu = $('verif-correo-ayuda'); if (ayu) ayu.style.display = '';
    clearInterval(verifCorreoTimer);
    pararVigencia();
}

function pintarCorreoInicial() {
    const enviar = $('verif-correo-enviar'); if (enviar) { enviar.style.display = ''; enviar.disabled = false; enviar.textContent = 'Enviarme el código 📧'; }
    const re = $('verif-correo-reenviar'); if (re) { re.hidden = true; re.disabled = false; }
    const fila = $('verif-correo-fila'); if (fila) fila.style.display = '';
    const ayu = $('verif-correo-ayuda'); if (ayu) ayu.style.display = '';
    const inp = $('verif-correo-codigo'); if (inp) inp.disabled = false;
    const conf = $('verif-correo-confirmar'); if (conf) { conf.style.display = ''; conf.textContent = 'Confirmar ✅'; }
    clearInterval(verifCorreoTimer);
    pararVigencia();
}

/* El botón de reenvío cuenta 30 s y después se habilita */
function arrancarCuentaReenvio(segundos) {
    const re = $('verif-correo-reenviar');
    const enviar = $('verif-correo-enviar');
    if (!re) return;
    if (enviar) enviar.style.display = 'none';     // ya se envió: manda el de reenvío
    re.hidden = false;
    clearInterval(verifCorreoTimer);
    let s = Math.max(0, Number(segundos) || 30);
    const pintar = () => {
        if (s > 0) {
            re.disabled = true;
            re.textContent = '🔄 Reenviar en 0:' + String(s).padStart(2, '0');
            s--;
        } else {
            clearInterval(verifCorreoTimer);
            re.disabled = false;
            re.textContent = '🔄 Reenviar código';
        }
    };
    pintar();
    verifCorreoTimer = setInterval(pintar, 1000);
}

/* Vigencia visible del código (1 minuto por defecto): el cliente ve cuánto le queda */
let verifVenceTimer = null;

function pararVigencia() {
    clearInterval(verifVenceTimer);
    const el = $('verif-correo-vence');
    if (el) el.textContent = '';
}

function textoVigenciaUi(seg) {
    const n = Number(seg);
    if (!Number.isFinite(n) || n <= 0) return '1 minuto';
    return n % 60 === 0 ? (n === 60 ? '1 minuto' : (n / 60) + ' minutos') : n + ' segundos';
}

function mmss(t) {
    const m = Math.floor(t / 60);
    const r = t % 60;
    return m + ':' + String(r).padStart(2, '0');
}

function arrancarVigencia(segundos) {
    const el = $('verif-correo-vence');
    clearInterval(verifVenceTimer);
    if (!el) return;
    const n = Number(segundos);
    let s = Number.isFinite(n) ? Math.max(0, Math.round(n)) : 60;
    if (s === 0) { el.style.color = '#b45309'; el.textContent = '⏳ Sin código vigente'; }
    const pintar = () => {
        if (s > 0) {
            el.style.color = '#b45309';
            el.textContent = '⏳ El código vence en ' + mmss(s);
            s--;
        } else {
            clearInterval(verifVenceTimer);
            el.style.color = '#b91c1c';
            el.textContent = '⌛ El código venció — tocá «🔄 Reenviar código» y llega otro al instante.';
            clearInterval(verifCorreoTimer);
            const re = $('verif-correo-reenviar');
            if (re) { re.disabled = false; re.textContent = '🔄 Reenviar código'; re.hidden = false; }
            const msg = $('verif-correo-msg');
            if (msg) msg.textContent = '⌛ Ese código ya venció. Pedí uno nuevo, es un toque.';
        }
    };
    pintar();
    verifVenceTimer = setInterval(pintar, 1000);
}

/* Le pregunta al servidor si ese correo ya está confirmado (para no mostrar botones al aire) */
async function estadoCorreoVerif(correo) {
    try {
        const r = await fetch(VERIF_ESTADO_URL, {
            method: 'POST', headers: HEADERS_PAGOS,
            body: JSON.stringify({ correo: String(correo || '').trim().toLowerCase() })
        });
        const d = await r.json().catch(() => ({}));
        if (!d || !d.interruptor) return 'desconocido';
        if (d.interruptor !== 'activo') return 'libre';
        // 🚫 (21-dic-2026) Un correo ya de OTRA cuenta no puede saltarse el código:
        // se marca aparte para que el alta lo bloquee en vez de «ya confirmado».
        if (d.correo_en_uso) return 'en_uso';
        return d.correo_verificado ? 'verificado' : 'pendiente';
    } catch (_e) { return 'desconocido'; }
}

async function revisarPanelCorreo() {
    /* 🛟 Solo aplica al panel de verificación del CHECKOUT (checkout-verif-email).
       Si ese campo no está en pantalla (p.ej. al abrir «Crear cuenta»), no hace nada:
       antes lanzaba TypeError y el usuario veía «Algo falló al crear la cuenta». */
    const inp = $('checkout-verif-email');
    if (!inp) return;
    const correo = (inp.value || '').trim().toLowerCase();
    if (!correoValido(correo)) return;
    const estado = await estadoCorreoVerif(correo);
    if (estado === 'verificado') { pintarCorreoVerificado(); return; }
    if (estado === 'pendiente') {
        pintarCorreoInicial();
        const msg = $('verif-correo-msg');
        if (msg && /ya está confirmado/i.test(msg.textContent)) {
            msg.textContent = '💗 Te mandamos un código de 6 números a tu correo.';
        }
    }
}

async function enviarCodigoCorreo(forzar) {
    // forzar = true → aunque el correo ya esté confirmado, manda un código nuevo
    /* 🛟 Panel de verificación del CHECKOUT. Si no está en el DOM, no hace nada. */
    const inpCorreo = $('checkout-verif-email');
    const msgCorreo = $('verif-correo-msg');
    if (!inpCorreo || !msgCorreo) return;
    const correo = (inpCorreo.value || '').trim().toLowerCase();
    if (!correo || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(correo)) {
        msgCorreo.textContent = '✏️ Escribí bien tu correo (ej. tu@correo.com)';
        return;
    }
    const btn = $('verif-correo-enviar');
    if (btn) btn.disabled = true;
    msgCorreo.textContent = '📨 Mandándote el código por correo…';
    try {
        const r = await fetch(VERIF_CORREO_ENVIAR_URL, {
            method: 'POST', headers: HEADERS_PAGOS,
            body: JSON.stringify({ correo, nombre: $('checkout-name').value.trim(), forzar: true })
        });
        const d = await r.json().catch(() => ({}));

        // 1) El correo YA estaba confirmado: no se manda nada (y está bien)
        if (d && d.ok && d.motivo === 'ya_verificado') {
            // El servidor no manda código porque el correo YA está confirmado:
            // el panel lo dice y esconde los botones de envío (nunca "te lo mandé" en falso).
            pintarCorreoVerificado();
            const panel = $('checkout-verificacion-correo');
            if (panel) panel.style.display = 'none';
            showToast('✅ Tu correo ya estaba confirmado');
            return;
        }

        // 2) Código nuevo enviado
        if (d && d.ok) {
            const seg = Number(d.segundos_reenvio) || 30;
            $('verif-correo-msg').innerHTML = '📬 ¡Listo! Te mandamos un <b>código nuevo</b> de 6 números a <b>' + correo + '</b>.<br>'
                + '<small style="color:#6b7280;">⏱️ Vale <b>' + textoVigenciaUi(d.vigencia_seg) + '</b>: tenelo a mano. Si no lo ves, mirá en <b>Spam / Promociones</b>.</small>';
            arrancarCuentaReenvio(seg);
            arrancarVigencia(d.vigencia_seg || 60);
            const inp2 = $('verif-correo-codigo');
            if (inp2) { inp2.disabled = false; inp2.value = ''; inp2.focus(); }
            return;
        }

        // 3) No se pudo: explicar el motivo real
        const motivo = d && d.motivo;
        if (motivo === 'cooldown') {
            const seg = Number(d.segundos_reenvio) || 30;
            $('verif-correo-msg').textContent = '⏳ Ya te mandamos uno hace un momento. Podés pedir otro en ' + seg + ' segundos.';
            arrancarCuentaReenvio(seg);
        } else if (motivo === 'limite_envios' || motivo === 'limite_ip') {
            $('verif-correo-msg').innerHTML = '⏳ Pediste varios códigos seguidos (el sistema frena para no gastar el correo).<br>'
                + 'Probá en un rato, confirmá por WhatsApp, o escribile a Cindy 💗';
            btn.disabled = false;
        } else if (motivo === 'correo_invalido') {
            $('verif-correo-msg').textContent = '✏️ Ese correo no parece válido. Revisalo y probá otra vez.';
            btn.disabled = false;
        } else {
            $('verif-correo-msg').innerHTML = '😕 No pudimos mandar el código por correo.<br>'
                + 'Probá de nuevo en unos segundos o confirmá por WhatsApp 💬';
            btn.disabled = false;
        }
    } catch (_e) {
        $('verif-correo-msg').textContent = '😕 Error de conexión. Probá de nuevo 💗';
        btn.disabled = false;
    }
}

// El correo cambió: volvemos al estado inicial y consultamos
document.addEventListener('blur', (ev) => {
    if (ev.target && ev.target.id === 'checkout-verif-email' && ev.target.value) {
        setTimeout(() => { try { revisarPanelCorreo(); } catch (_x) { } }, 150);
    }
    if (ev.target && ev.target.id === 'register-email' && ev.target.value) {
        setTimeout(() => { try { regEstadoCorreoInicial(); } catch (_x) { } }, 150);
    }
}, true);

document.addEventListener('change', (ev) => {
    if (ev.target && ev.target.id === 'checkout-verif-email') {
        pintarCorreoInicial();
        $('verif-correo-msg').textContent = '💗 Te mandamos un código de 6 números a tu correo.';
        revisarPanelCorreo();
    }
});

async function confirmarCodigoCorreo() {
    /* 🛟 Panel de verificación del CHECKOUT. Si no está en el DOM, no hace nada. */
    const inpCorreo = $('checkout-verif-email');
    if (!inpCorreo) return;
    const correo = (inpCorreo.value || '').trim().toLowerCase();
    const codigo = ($('verif-correo-codigo').value || '').replace(/\D/g, '');
    if (codigo.length !== 6) { showToast('✏️ Escribí los 6 números del código'); return; }
    if (!correo) { showToast('📧 Escribí primero tu correo'); return; }
    const btn = $('verif-correo-confirmar');
    btn.disabled = true;
    try {
        const r = await fetch(VERIF_CORREO_CONFIRMAR_URL, {
            method: 'POST', headers: await headersVerif(),
            body: JSON.stringify({ correo, codigo })
        });
        const d = await r.json().catch(() => ({}));
        if (d && d.ok) {
            $('verif-correo-msg').textContent = '🎉 ¡Tu correo quedó confirmado! Ya podés confirmar tu pedido 💗';
            $('checkout-verificacion-correo').style.display = 'none';
            pararVigencia();
            $('verif-correo-codigo').value = '';
            showToast('✅ ¡Correo confirmado!');
        } else {
            const motivo = d && d.motivo;
            if (motivo === 'incorrecto') $('verif-correo-msg').textContent = '🤔 Ese código no coincide. Probá otra vez 👇 (te quedan ' + (d.intentos_restantes || 0) + ' intentos)';
            else if (motivo === 'expirado') { $('verif-correo-msg').textContent = '⏰ Ese código ya venció. Pedí uno nuevo 💗'; arrancarVigencia(0); }
            else if (motivo === 'demasiados_intentos') $('verif-correo-msg').textContent = '🙈 Probaste muchas veces. Escribile a Cindy 💗';
            else $('verif-correo-msg').textContent = '😕 No pudimos confirmar el código. Escribile a Cindy 💗';
            $('verif-correo-codigo').value = '';
        }
    } catch (_e) {
        $('verif-correo-msg').textContent = '😕 Error de conexión. Probá de nuevo 💗';
    } finally {
        btn.disabled = false;
    }
}

async function garantizarVerificacion() {
    // 👧 MENOR (30-sep-2026): verificar también el teléfono de la menor y del responsable.
    const _menor = datosMenor();
    if (_menor) {
        const _telMenor = normalizarTelefono($('menor-telefono').value);
        const _telResp = normalizarTelefono($('responsable-telefono').value);
        if (_telMenor && !(await telefonoEstaVerificado(_telMenor))) {
            showToast('👧 Confirmá el WhatsApp de la menor para seguir 💗');
            return false;
        }
        if (_telResp && !(await telefonoEstaVerificado(_telResp))) {
            showToast('👧 Confirmá el WhatsApp del responsable para seguir 💗');
            return false;
        }
        return true;   // 👧 para menor alcanza con los dos teléfonos confirmados
    }
    const medio = medioVerificacion();
    if (medio === 'correo') {
        const correo = ($('checkout-verif-email').value || '').trim().toLowerCase();
        if (!correo) { showToast('📧 Escribí tu correo para confirmar'); return false; }
        if (await correoEstaVerificado(correo)) return true;
        $('checkout-verificacion-correo').style.display = '';
        $('verif-correo-msg').textContent = '💗 Antes de pagar, confirmá tu correo: te mandamos un código de 6 números. 🔒';
        $('verif-correo-codigo').value = '';
        reservarCarrito(20);
        showToast('📧 Confirmá tu correo para seguir 💗');
        return false;
    }
    // WhatsApp (flujo "escribinos primero", sin código)
    const tel = normalizarTelefono($('checkout-phone').value);
    if (!tel) return true;
    if (await telefonoEstaVerificado(tel)) return true;
    $('checkout-verificacion').style.display = '';
    $('verif-msg').textContent = '💗 Antes de pagar, confirmá tu WhatsApp: te damos un mensaje listo para enviar y listo. 🔒';
    const estado = $('verif-estado');
    if (estado) { estado.style.display = 'none'; estado.textContent = ''; }
    reservarCarrito(20);
    showToast('📱 Confirmá tu WhatsApp para seguir 💗');
    return false;
}

// ===== PUERTA DE PAGO (24-sep-2026): 3 opciones antes del checkout =====
let continuarCheckoutTrasLogin = false;

function openPagarGate() {
    if (cart.length === 0) return;
    reservarCarrito();   // reserva 5 min mientras decide (mismo patrón que el checkout)
    closeCart();
    $('pagar-gate-overlay').style.display = '';
    $('pagar-gate').style.display = '';
    // FIX (24-sep-2026): la puerta usa la clase .modal (opacity:0 por defecto) — sin
    // .modal--open / .open quedaba INVISIBLE y con el body con overflow:hidden la página
    // parecía congelada ("no sale nada y se traba"). Igual que openModal()/closeAllModals().
    $('pagar-gate-overlay').classList.add('open');
    $('pagar-gate').classList.add('modal--open');
    document.body.style.overflow = 'hidden';
}

function closePagarGate() {
    $('pagar-gate-overlay').style.display = 'none';
    $('pagar-gate').style.display = 'none';
    $('pagar-gate-overlay').classList.remove('open');
    $('pagar-gate').classList.remove('modal--open');
    document.body.style.overflow = '';
}

function gateIrLogin() {
    closePagarGate();
    continuarCheckoutTrasLogin = true;
    openModal('auth');
    showLoginForm();
}

function gateIrRegistro() {
    closePagarGate();
    continuarCheckoutTrasLogin = true;
    openModal('auth');
    document.getElementById('login-form').style.display = 'none';
    document.getElementById('register-form').style.display = '';
    document.getElementById('reset-form').style.display = 'none';
    document.getElementById('auth-title').textContent = 'Crear cuenta';
}

function gateIrInvitado() {
    closePagarGate();
    checkoutInvitado = true;      // compra sin cuenta: sí se piden edad y datos
    openCheckoutModal();
}

// ===== CHECKOUT PROGRESIVO (24-sep-2026) · pasos colapsables + puerta FIC =====
/* ============================================================
   PASOS DEL CHECKOUT — se muestran según quién está comprando
   ------------------------------------------------------------
   CON SESIÓN  → Pago · Entrega · Confirmar · Factura
                 (nombre, teléfono y DUI salen del perfil: no se preguntan)
   INVITADA    → Pago · Edad · Identidad · Contacto · Entrega · Confirmar · Factura
                 El CUPÓN se escribe directo en el paso Confirmar (ya no es un paso aparte).
   Fuera: "Más artículos" (repetía el carrito) y el paso "Cupón" (el código va en el resumen).
   ============================================================ */
const CHECKOUT_PASOS_TODOS = [
    { id: 'step-pago',      icono: '💳', titulo: 'Pago' },
    { id: 'step-fve',       icono: '🎂', titulo: 'Edad',            soloInvitado: true },
    { id: 'step-identidad', icono: '👤', titulo: 'Identidad',       soloInvitado: true },
    { id: 'step-contacto',  icono: '💌', titulo: 'Contacto',        soloInvitado: true },
    { id: 'step-entrega',   icono: '📦', titulo: 'Entrega' },
    { id: 'step-confirmar', icono: '🛍️', titulo: 'Confirmar' },
    { id: 'step-ffo',       icono: '🧾', titulo: 'Factura' },
];
let CHECKOUT_PASOS = [];          // los que aplican a esta compra (se arma al abrir)
let checkoutInvitado = false;     // true = eligió "seguir como invitada" en la puerta

function pasosCheckout() {
    const invitada = !currentUser || checkoutInvitado;
    return CHECKOUT_PASOS_TODOS.filter(p => !p.soloInvitado || invitada);
}
let checkoutPasoActual = 0;
let checkoutCompletados = {};
let checkoutResumenes = {};
let _coConfirmado = false;

function renderCheckoutProgress() {
    const cont = $('checkout-progress');
    if (!cont) return;
    cont.innerHTML = CHECKOUT_PASOS.map((p, i) => {
        const hecho = !!checkoutCompletados[p.id];
        const activo = i === checkoutPasoActual;
        const cls = activo ? 'checkout-progress__step--active' : (hecho ? 'checkout-progress__step--done' : '');
        return `<div class="checkout-progress__step ${cls}" onclick="editarPaso(${i})">
            <span class="checkout-progress__dot">${hecho ? '✓' : (i + 1)}</span>
            <span class="checkout-progress__label">${p.icono} ${p.titulo}</span>
        </div>`;
    }).join('');

    /* Dónde está parada: "Paso 2 de 7 · 💌 Datos" */
    let info = $('coPasoInfo');
    if (!info) {
        info = document.createElement('div');
        info.id = 'coPasoInfo';
        info.style.cssText = 'font-size:.82rem;font-weight:800;color:#b9453a;margin:0 0 8px;text-align:center;letter-spacing:.01em';
        cont.parentNode.insertBefore(info, cont);
    }
    const p = CHECKOUT_PASOS[checkoutPasoActual] || {};
    info.textContent = 'Paso ' + (checkoutPasoActual + 1) + ' de ' + CHECKOUT_PASOS.length +
        ' · ' + (p.icono || '') + ' ' + (p.titulo || '');
}

function refrescarPasos() {
    CHECKOUT_PASOS.forEach((p, i) => {
        const sec = $(p.id);
        if (!sec) return;
        const activo = i === checkoutPasoActual;
        const hecho = !!checkoutCompletados[p.id];
        sec.classList.toggle('checkout-step--active', activo);
        sec.classList.toggle('checkout-step--done', !activo && hecho);
        const resumen = sec.querySelector('.checkout-step__resumen');
        const estado = sec.querySelector('.checkout-step__estado');
        if (resumen) resumen.textContent = (hecho && checkoutResumenes[p.id]) ? checkoutResumenes[p.id] : '';
        if (estado) estado.textContent = activo ? 'Abierto' : (hecho ? '✓ Listo' : ((p.id === 'step-ffo' || p.id === '') ? 'Opcional' : (i === 0 ? 'Elegir' : 'Completar')));

        /* Botón "← Atrás" en cada paso menos el primero */
        const body = sec.querySelector('.checkout-step__body');
        if (body && i > 0 && !body.querySelector('.checkout-step__back')) {
            const atras = document.createElement('button');
            atras.type = 'button';
            atras.className = 'checkout-step__back';
            atras.innerHTML = '← Atrás';
            atras.onclick = () => irAPaso(Math.max(0, i - 1));
            body.insertBefore(atras, body.firstChild);
        }
    });
    renderCheckoutProgress();
}

function irAPaso(i) {
    i = Math.max(0, Math.min(i, CHECKOUT_PASOS.length - 1));
    const atrasando = i < checkoutPasoActual;
    checkoutPasoActual = i;
    refrescarPasos();
    const pasoAhora = CHECKOUT_PASOS[i] || {};
    if (pasoAhora.id === 'step-confirmar' && typeof cargarCuponesCheckout === 'function') setTimeout(cargarCuponesCheckout, 80);
    if (pasoAhora.id === 'step-confirmar' && typeof renderResumenFinal === 'function') setTimeout(renderResumenFinal, 0);
    if (pasoAhora.id === 'step-entrega' && typeof renderPuntosCards === 'function') setTimeout(renderPuntosCards, 80);
    const sec = $(CHECKOUT_PASOS[i] && CHECKOUT_PASOS[i].id);
    if (sec) {
        /* Se desliza desde el lado hacia donde va */
        sec.classList.toggle('checkout-step--back', atrasando);
        setTimeout(() => sec.classList.remove('checkout-step--back'), 420);
        const caja = document.querySelector('#checkout-modal .modal__body');
        if (caja && typeof caja.scrollTo === 'function') caja.scrollTo({ top: 0, behavior: 'smooth' });
        else if (typeof sec.scrollIntoView === 'function') setTimeout(() => sec.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    }
}

// Tocar el chip/paso lo reabre (solo el actual o uno ya completado)
function editarPaso(i) {
    if (checkoutCompletados[CHECKOUT_PASOS[i].id] || i <= checkoutPasoActual) irAPaso(i);
}

function marcarCompletado(i, resumen) {
    checkoutCompletados[CHECKOUT_PASOS[i].id] = true;
    if (resumen) checkoutResumenes[CHECKOUT_PASOS[i].id] = resumen;
    refrescarPasos();
}

function iniciarCheckoutPasos() {
    CHECKOUT_PASOS = pasosCheckout();
    checkoutPasoActual = 0;
    checkoutCompletados = {};
    checkoutResumenes = {};
    _coConfirmado = false;
    codigoAplicado = null;
    if ($('cupon-select')) $('cupon-select').value = '';
    if ($('checkout-hora')) $('checkout-hora').value = '';
    if ($('checkout-hora-group')) $('checkout-hora-group').style.display = 'none';

    // Se ocultan TODAS las secciones y se muestran solo las de esta compra
    document.querySelectorAll('.checkout-step').forEach(sec => {
        sec.style.display = 'none';
        sec.classList.remove('checkout-step--active', 'checkout-step--done');
        const resumen = sec.querySelector('.checkout-step__resumen');
        if (resumen) resumen.textContent = '';
    });
    CHECKOUT_PASOS.forEach((p, i) => {
        const sec = $(p.id);
        if (!sec) return;
        sec.style.display = '';
        const num = sec.querySelector('.checkout-step__num');
        if (num) num.textContent = i + 1;                 // numeración 1..N sin huecos
        const head = sec.querySelector('.checkout-step__head');
        if (head) head.onclick = () => editarPaso(i);      // reemplaza el onclick fijo del HTML
    });

    // Con sesión: los datos ya están en el perfil y el paso "Datos" no existe
    if (currentUser && !checkoutInvitado) {
        const perfil = currentUser.profile || {};
        if (perfil.name && $('checkout-name')) $('checkout-name').value = perfil.name;
        if (perfil.phone && $('checkout-phone')) $('checkout-phone').value = perfil.phone;
        if (perfil.dui && $('checkout-dui')) $('checkout-dui').value = perfil.dui;
    } else {
        premarcarContacto();
    }

    irAPaso(0);
}

async function premarcarContacto() {
    const tel = normalizarTelefono($('checkout-phone').value);
    const nombre = ($('checkout-name').value || '').trim();
    if (!tel || !nombre) return;
    if (await telefonoEstaVerificado(tel)) {
        const idx = CHECKOUT_PASOS.findIndex(x => x.id === 'step-contacto');
        if (idx >= 0) marcarCompletado(idx, '💌 ' + nombre.split(' ')[0] + ' · ' + tel.slice(3, 7) + '-' + tel.slice(7));
    }
}

function continuarPaso(i) {
    const paso = CHECKOUT_PASOS[i];
    if (!paso) return;
    const siguiente = () => irAPaso(Math.min(i + 1, CHECKOUT_PASOS.length - 1));

    if (paso.id === 'step-pago') {
        // FPP — ¿cómo querés pagar? (define si C807 está disponible)
        const pm = document.querySelector('input[name="pay-method"]:checked')?.value || 'tarjeta';
        marcarCompletado(i, pm === 'tarjeta' ? '💳 Tarjeta (Wompi)' : (pm === 'transferencia' ? '💸 Transferencia' : '💵 Efectivo'));
        updateCheckoutUI();
        siguiente();
        return;
    }
    if (paso.id === 'step-fve') {
        // FVE — ¿menor de edad? El formulario de datos se ajusta solo.
        const esMenor = document.querySelector('input[name="menor-edad"]:checked')?.value === 'si';
        marcarCompletado(i, esMenor ? '🎂 Menor (con responsable)' : '🎂 Mayor de edad');
        toggleMenorForm();
        siguiente();
        return;
    }
    if (paso.id === 'step-identidad') {
        // Identidad (solo invitado): nombre + DUI (o identidad de la menor + responsable).
        if (!validarIdentidad()) return;
        marcarCompletado(i, resumenIdentidad());
        siguiente();
        return;
    }
    if (paso.id === 'step-contacto') {
        // Contacto + verificación (solo cuando no hay sesión)
        const datos = validarDatosCompra();
        if (!datos) return;
        garantizarVerificacion().then(ok => {
            if (!ok) return;
            marcarCompletado(i, '💌 ' + datos.nombre.split(' ')[0] + ' · ' + datos.tel.slice(3, 7) + '-' + datos.tel.slice(7));
            consultarBienvenida(true);
            siguiente();
        });
        return;
    }
    if (paso.id === 'step-entrega') {
        const dm = document.querySelector('input[name="delivery-method"]:checked')?.value || 'punto';
        // Con retiro en punto hay que elegir la HORA exacta, no solo el día
        if (dm === 'punto' && !($('checkout-hora') && $('checkout-hora').value)) {
            const cuadro = $('checkout-hora-group');
            if (cuadro) { cuadro.style.display = ''; cuadro.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
            showToast('⏰ Elegí la hora de tu entrega');
            return;
        }
        const punto = puntoElegido();
        marcarCompletado(i, '📦 ' + (dm === 'c807' ? 'Agencia C807 · ' + punto : punto));
        siguiente();
        updateCheckoutUI();
        return;
    }
    if (paso.id === 'step-confirmar') {
        marcarCompletado(i, '🛍️ Revisá tu pedido');
        siguiente();
        return;
    }
    if (paso.id === 'step-ffo') {
        // FFO — ¿factura? (consumidor final / crédito fiscal / ninguna)
        const tipo = tipoFacturaElegido();
        marcarCompletado(i, tipo === 'ninguna' ? 'Sin factura' : (tipo === 'ccf' ? '🧾 CCF' : '🧾 Consumidor final'));
        siguiente();
        toggleFacturaUI();
        return;
    }
    // step-fcc: último paso, se cierra con el botón "Confirmar pedido".
}

function renderResumenFinal() {
    const box = $('checkout-resumen-final');
    if (!box) return;
    const dm = document.querySelector('input[name="delivery-method"]:checked')?.value || 'punto';
    const punto = puntoElegido();
    const pm = document.querySelector('input[name="pay-method"]:checked')?.value || 'tarjeta';
    const nombre = ($('checkout-name').value || '').trim() || '—';
    const tel = normalizarTelefono($('checkout-phone').value);
    const telTxt = tel ? tel.slice(3, 7) + '-' + tel.slice(7) : '—';
    const baseTotal = getCartTotal();
    const fee = (pm !== 'efectivo' && dm === 'c807') ? C807_FEE : 0;
    const desc = descuentoCodigo(baseTotal);
    const descBienvenida = codigoAplicado ? 0 : descuentoBienvenida(baseTotal);
    const codigoMostrar = codigoEnviado();
    const esBienvenida = !!(codigoAplicado && String(codigoAplicado.origen || '').toLowerCase() === 'bienvenida');
    const totalFinal = Math.max(0, baseTotal + fee - desc - descBienvenida);
    const filas = [
        ['📦 Entrega', dm === 'c807' ? 'Agencia C807' : punto],
        ['💌 Contacto', nombre + ' · ' + telTxt],
        ['🎟️ Código', codigoMostrar ? codigoMostrar + (codigoAplicado ? ' (−$' + desc.toFixed(2) + ')' : '') : 'Sin cupón'],
        ['💳 Pago', pm === 'tarjeta' ? 'Tarjeta (Wompi)' : (pm === 'transferencia' ? 'Transferencia' : 'Efectivo')],
    ];
    // 🎁 El 10% de bienvenida se muestra en ROJO y bien claro, deducido del total.
    if (esBienvenida && desc > 0) filas.push(['🎁 10% de bienvenida', '−$' + desc.toFixed(2)]);
    else if (descBienvenida > 0) filas.push(['🎁 10% de bienvenida', '−$' + descBienvenida.toFixed(2)]);
    filas.push(['🧾 Total', '$' + totalFinal.toFixed(2)]);
    box.innerHTML = filas.map(([l, v]) =>
        `<div class="checkout-resumen-final__row"${/bienvenida/.test(l) ? ' style="color:#b9453a;font-weight:700;"' : ''}><span class="checkout-resumen-final__label">${l}</span><span class="checkout-resumen-final__valor"${/bienvenida/.test(l) ? ' style="color:#b9453a;font-weight:700;"' : ''}>${v}</span></div>`
    ).join('');
}

document.querySelectorAll('.checkout-step__continue').forEach(btn => {
    btn.addEventListener('click', () => {
        // El índice depende de qué pasos se muestran, así que se resuelve por id
        const sec = btn.closest('.checkout-step');
        let idx = sec ? CHECKOUT_PASOS.findIndex(p => p.id === sec.id) : -1;
        if (idx < 0) idx = Number(btn.getAttribute('data-paso'));
        continuarPaso(idx);
    });
});

// ===== PUERTA (FIC) → REANUDAR EN FVE (paso 1) =====
function reanudarCheckoutTrasPuerta() {
    if (!CHECKOUT_PASOS.length) return;
    const pm = document.querySelector('input[name="pay-method"]:checked')?.value || 'tarjeta';
    marcarCompletado(0, pm === 'tarjeta' ? '💳 Tarjeta (Wompi)' : (pm === 'transferencia' ? '💸 Transferencia' : '💵 Efectivo'));
    irAPaso(Math.min(1, CHECKOUT_PASOS.length - 1));
    updateCheckoutUI();
}

// ===== FCO · ver más artículos =====
function verMasArticulos() {
    closeCheckoutModal();
    showToast('🛍️ Seguí mirando — tu carrito sigue guardado 💛');
}

// ===== CO · contacto bloqueado (datos + confirmación Sí/No) =====
function coDatos() {
    const menor = datosMenor();
    let nombre, tel, dui;
    if (menor) {
        nombre = menor.menorNombre;
        tel = menor.menorTelefono || normalizarTelefono($('menor-telefono').value);
        dui = normalizarDUI($('checkout-dui-responsable').value);
    } else {
        nombre = ($('checkout-name').value || '').trim();
        tel = normalizarTelefono($('checkout-phone').value);
        dui = normalizarDUI($('checkout-dui').value);
    }
    const correo = ($('checkout-verif-email').value || '').trim() || (currentUser && currentUser.profile ? (currentUser.profile.email || '') : '');
    return { nombre, tel, dui, correo };
}

function renderCoresumen() {
    const el = $('co-resumen');
    if (!el) return;
    const d = coDatos();
    const telTxt = d.tel ? d.tel.slice(3, 7) + '-' + d.tel.slice(7) : '—';
    el.innerHTML =
        '<div style="display:flex;justify-content:space-between;gap:10px;"><span style="color:#8a6b66;">👤 Nombre</span><span style="text-align:right;">' + (d.nombre || '—') + '</span></div>'
        + '<div style="display:flex;justify-content:space-between;gap:10px;"><span style="color:#8a6b66;">🪪 DUI</span><span style="text-align:right;">' + (d.dui || '—') + '</span></div>'
        + '<div style="display:flex;justify-content:space-between;gap:10px;"><span style="color:#8a6b66;">📱 Celular</span><span style="text-align:right;">' + telTxt + '</span></div>'
        + '<div style="display:flex;justify-content:space-between;gap:10px;"><span style="color:#8a6b66;">📧 Correo</span><span style="text-align:right;">' + (d.correo || '—') + '</span></div>';
}

function coConfirmarSi() {
    _coConfirmado = true;
    const ed = $('co-editar');
    if (ed) ed.style.display = 'none';
    const asist = $('co-asistencia');
    if (asist) asist.style.display = 'none';
    renderCoresumen();
    showToast('✅ Datos confirmados');
}

function coConfirmarNo() {
    _coConfirmado = false;
    const ed = $('co-editar');
    if (ed) {
        ed.style.display = '';
        $('co-phone-edit').value = ($('checkout-phone') ? $('checkout-phone').value : '') || '';
        $('co-email-edit').value = ($('checkout-verif-email') ? $('checkout-verif-email').value : '') || (currentUser && currentUser.profile ? (currentUser.profile.email || '') : '');
    }
    const msg = $('co-msg');
    if (msg) msg.style.display = 'none';
    const asist = $('co-asistencia');
    if (asist) asist.style.display = 'none';
}

async function coVerificarEdicion() {
    const msg = $('co-msg');
    const asist = $('co-asistencia');
    const tel = normalizarTelefono($('co-phone-edit').value);
    const email = ($('co-email-edit').value || '').trim().toLowerCase();
    if (!tel) { if (msg) { msg.style.display = ''; msg.style.color = '#b9453a'; msg.textContent = '❌ Escribí un teléfono válido de 8 dígitos (ej. 7000-0000)'; } return; }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { if (msg) { msg.style.display = ''; msg.style.color = '#b9453a'; msg.textContent = '❌ Escribí un correo válido'; } return; }
    if (msg) { msg.style.display = ''; msg.style.color = '#8a5b52'; msg.textContent = '⏳ Verificando…'; }
    if ($('checkout-phone')) $('checkout-phone').value = $('co-phone-edit').value;
    if (email && $('checkout-verif-email')) $('checkout-verif-email').value = email;
    const okTel = await telefonoEstaVerificado(tel);
    const okEmail = email ? await correoEstaVerificado(email) : true;
    if (okTel && okEmail) {
        _coConfirmado = true;
        if (msg) { msg.style.color = '#1a7f4b'; msg.textContent = '✅ ¡Datos corregidos y verificados!'; }
        if (asist) asist.style.display = 'none';
        renderCoresumen();
        consultarBienvenida(true);
    } else {
        _coConfirmado = false;
        if (msg) { msg.style.color = '#b9453a'; msg.textContent = '😕 No pudimos verificar tus datos. Tocá Asistencia y te ayudamos por WhatsApp 💗'; }
        if (asist) asist.style.display = '';
    }
}

// Bindings de CO/FCO
const _coSi = $('co-si');
if (_coSi) _coSi.addEventListener('click', coConfirmarSi);
const _coNo = $('co-no');
if (_coNo) _coNo.addEventListener('click', coConfirmarNo);
const _coVer = $('co-verificar');
if (_coVer) _coVer.addEventListener('click', coVerificarEdicion);
const _fcoVerMas = $('fco-ver-mas');
if (_fcoVerMas) _fcoVerMas.addEventListener('click', verMasArticulos);

function openCheckoutModal() {
    // Antes de cobrar: el carrito tiene que estar en paz con el inventario y con las tallas.
    if (ajustarCarritoAlStock(true)) return;
    if (cart.length === 0) return;

    // ═══ FIC · ¿YA TIENE SESIÓN? ═══
    // Con sesión se pasa directo a pagar: no se pregunta nada, no se verifican
    // datos ni se repite el formulario. Sin sesión se pregunta UNA sola vez.
    if (!currentUser && !checkoutInvitado) {
        closeCart();
        openPagarGate();
        return;
    }
    if (currentUser) checkoutInvitado = false;

    reservarMiCarrito(cart);
    closeCart();
    iniciarCheckoutPasos();
    pintarCheckoutAbierto();
}

// Todo lo que se refresca al abrir el checkout (lo usan las dos entradas)
function pintarCheckoutAbierto() {
    updateCheckoutUI();
    poblarDatosDeSesion();
    try { pintarCuponSegunSesion(); } catch (_e) { }
    consultarBienvenida();          // 10% de bienvenida: consulta y refresca el total
    mostrarResumenCompra();
    renderPuntosCards();            // días/puntos con la fecha real de la próxima entrega
    renderHorasPuntos();            // turnos de 30 min del punto que esté elegido
    toggleFacturaUI();
    if (typeof showPointWhatsApp === 'function') showPointWhatsApp();
    reservarCarrito();              // aparta 5 min (el primero que llega gana)
    $('checkout-overlay').style.display = '';
    $('checkout-modal').style.display = '';
    // Los bloques de verificación arrancan ocultos (solo salen si hacen falta)
    if ($('checkout-verificacion')) $('checkout-verificacion').style.display = 'none';
}

function closeCheckoutModal() {
    $('checkout-overlay').style.display = 'none';
    $('checkout-modal').style.display = 'none';
}

function updateCheckoutUI() {
    const method = document.querySelector('input[name="pay-method"]:checked').value;
    const isCash = method === 'efectivo' || method === 'transferencia';  // ambos son presenciales (sin C807)
    
    const deliveryMethod = document.querySelector('input[name="delivery-method"]:checked')?.value || 'punto';
    const wantsC807 = deliveryMethod === 'c807';
    
    // C807 SOLO con tarjeta: si paga efectivo, la opción desaparece por completo
    const c807Radio = $('delivery-c807');
    const c807Label = c807Radio ? c807Radio.closest('label') : null;
    if (c807Label) c807Label.style.display = isCash ? 'none' : '';
    
    const c807Note = $('checkout-c807-note'); // puede no existir (opción oculta)
    const pointGroup = $('checkout-point-group');
    const c807Group = $('checkout-c807-group');
    
    if (isCash) {
        // Efectivo: solo puntos BARATUSS. Forzar selección a "punto"
        if (c807Radio) c807Radio.checked = false;
        const puntoRadio = document.querySelector('input[name="delivery-method"][value="punto"]');
        if (puntoRadio) puntoRadio.checked = true;
        if (c807Note) c807Note.style.display = 'none';
        if (pointGroup) pointGroup.style.display = '';
        if (c807Group) c807Group.style.display = 'none';
    } else if (wantsC807) {
        // Tarjeta + C807: ocultar puntos BARATUSS, mostrar agencias C807
        if (c807Note) c807Note.style.display = 'none';
        if (pointGroup) pointGroup.style.display = 'none';
        if (c807Group) c807Group.style.display = '';
        if (typeof showC807Address === 'function') showC807Address();
    } else {
        // Tarjeta + punto BARATUSS: mostrar selector de puntos
        if (c807Note) c807Note.style.display = 'none';
        if (pointGroup) pointGroup.style.display = '';
        if (c807Group) c807Group.style.display = 'none';
    }
    
    // Fee: C807 = $1.00 (solo tarjeta), puntos BARATUSS = $0
    const fee = (!isCash && wantsC807) ? C807_FEE : 0;
    
    const baseTotal = getCartTotal();
    const descCupon = descuentoCodigo(baseTotal);
    // 🎁 10% de bienvenida: NO se acumula con cupón/referido (regla del servidor).
    const descBienvenida = codigoAplicado ? 0 : descuentoBienvenida(baseTotal);
    const totalConFee = Math.max(0, baseTotal + fee - descCupon - descBienvenida);
    $('checkout-total').textContent = '$' + totalConFee.toFixed(2);
    const breakdown = $('checkout-breakdown');
    if (breakdown) {
        // 🎁 Si el cupón aplicado es el de bienvenida (10%), se marca en ROJO y claro.
        const esBienvenida = !!(codigoAplicado && String(codigoAplicado.origen || '').toLowerCase() === 'bienvenida');
        breakdown.innerHTML =
            (fee > 0 ? `<small style="opacity:.7;display:block;margin-top:4px;">Retiro C807: +$${fee.toFixed(2)}</small>` : '')
            + (descBienvenida > 0
                ? `<small style="display:block;margin-top:4px;color:#b9453a;font-weight:700;">🎁 10% de bienvenida: −$${descBienvenida.toFixed(2)}</small>`
                : '')
            + (descCupon > 0
                ? `<small style="display:block;margin-top:4px;color:${esBienvenida ? '#b9453a' : '#1a7f4b'};${esBienvenida ? 'font-weight:700;' : ''}">${esBienvenida ? '🎁 ¡Se agregó tu 10% de bienvenida!' : '🎟️ Código ' + codigoAplicado.codigo}: −$${descCupon.toFixed(2)}`
                  + ` <a href="#" onclick="quitarCodigo();return false;" style="color:#b9453a;">(quitar)</a></small>`
                : '');
    }
    // Si ya completó entrega y cambió el método de pago, refresco el chip del paso 1
    if (checkoutCompletados['step-entrega']) {
        const dm2 = document.querySelector('input[name="delivery-method"]:checked')?.value || 'punto';
        const punto2 = puntoElegido();
        checkoutResumenes['step-entrega'] = '📦 ' + (dm2 === 'c807' ? 'Agencia C807 · ' + punto2 : punto2);
        refrescarPasos();
    }
}

document.querySelectorAll('input[name="pay-method"], input[name="delivery-method"]').forEach(r => {
    r.addEventListener('change', updateCheckoutUI);
});
$('checkout-close').addEventListener('click', closeCheckoutModal);
$('checkout-overlay').addEventListener('click', closeCheckoutModal);

// ===== CHECKOUT — Wompi SV (tarjeta) =====
async function wompiCheckout() {
    if (cart.length === 0) return;
    
    // Datos de retiro (tarjeta puede elegir punto BARATUSS o C807)
    // PLAN 2: nombre + teléfono (+ correo si no usa WhatsApp) validados ANTES de cobrar
    const datos = validarDatosCompra();
    if (!datos) return;
    const name = datos.nombre;
    const phone = datos.tel;
    const deliveryMethod = document.querySelector('input[name="delivery-method"]:checked').value;
    const isC807 = deliveryMethod === 'c807';
    const punto = puntoElegido();
    const fee = isC807 ? C807_FEE : 0;
    const baseTotal = getCartTotal();
    const descCuponTarjeta = descuentoCodigo(baseTotal);
    const total = Math.max(0, baseTotal + fee - descCuponTarjeta);

    // Documento tributario (opcional, decidido por el cliente): se valida ANTES de cobrar
    const fac = datosFactura();
    if (!fac.ok) { showToast(fac.error); return; }

    showToast('🔄 Procesando pago...');
    
    try {
        const response = await fetch(WOMPI_API_URL + '/create-payment', {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': 'Bearer ' + SUPABASE_ANON_KEY
            },
            body: JSON.stringify({
                items: cart,
                total: total,
                userId: currentUser?.id || null,
                deliveryType: isC807 ? 'retiro-c807' : 'retiro-punto',
                deliveryFee: fee,
                deliveryPoint: punto,
                customerName: name || null,
                customerPhone: phone || null,
                dui: datos.dui,
                // PLAN 2: si no usa WhatsApp, el correo es el canal de aviso
                contactoPreferido: datos.preferido,
                token: sessionToken(),
                // Documento tributario (si el cliente lo pidió)
                facturaTipo: fac.datos.factura_tipo,
                facturaNombre: fac.datos.factura_nombre,
                facturaNit: fac.datos.factura_nit,
                facturaNrc: fac.datos.factura_nrc,
                facturaGiro: fac.datos.factura_giro,
                facturaDireccion: fac.datos.factura_direccion,
                customerEmail: datos.correo || fac.datos.customer_email || null,
                facturaPorCorreo: datos.preferido === 'correo' ? true : fac.datos.factura_por_correo,
                facturaPorWhatsapp: datos.preferido === 'whatsapp',
                // 🎟️ Código único (cupón o referido): el servidor clasifica y recalcula
                codigo: codigoEnviado(),
                sesionToken: await sesionDeCuenta(),
                // 👧 MENOR DE EDAD (30-sep-2026)
                menorDeEdad: datos.menor ? true : false,
                menorNombre: datos.menor ? datos.menor.menorNombre : null,
                menorFechaNac: datos.menor ? datos.menor.menorFechaNac : null,
                menorTelefono: datos.menor ? (datos.menor.menorTelefono || null) : null,
                responsableNombre: datos.menor ? datos.menor.responsableNombre : null,
                responsableRelacion: datos.menor ? datos.menor.responsableRelacion : null,
                responsableTelefono: datos.menor ? (datos.menor.responsableTelefono || null) : null,
                responsableCorreo: datos.menor ? (datos.menor.responsableCorreo || null) : null,
                autorizacion: datos.menor ? datos.menor.autorizacion : false
            })
        });
        
        const data = await response.json();
        
        if (!response.ok) {
            showToast('❌ Error: ' + (data.error || 'Error al procesar pago'));
            return;
        }
        
        // Save order reference
        if (data.reference) {
            localStorage.setItem('baratuss_last_ref', data.reference);
        }
        
        // Guardar ticket pendiente (se muestra al volver de Wompi con ?ref=)
        const mapsSel = isC807 ? $('checkout-c807-point') : null;
        const mapsUrl = mapsSel && mapsSel.selectedOptions.length ? mapsSel.selectedOptions[0].getAttribute('data-maps') : null;
        localStorage.setItem('baratuss_pending_ticket', JSON.stringify({
            name: name,
            phone: phone,
            ref: data.reference || ref,
            items: [...cart],
            punto: punto,
            mapsUrl: mapsUrl,
            ...fac.datos,
            total: total,
            descuento: descCuponTarjeta,
            codigo: codigoAplicado ? codigoAplicado.codigo : null,
            metodo: 'tarjeta'
        }));
        
        // La orden ya fue creada por la Edge Function /create-payment con TODOS los datos
        // (delivery_type, delivery_point, customer_name/phone, user_id) y su reference.
        // ❌ Eliminada la llamada duplicada a createOrder(): insertaba una 2ª orden sin
        // reference que quedaba 'pendiente' para siempre (bug del reporte caos #1).
        // "Mis pedidos" carga por user_id y la orden de la EF ya lo tiene.
        
        // ✅ Actualizar stock local (la Edge Function ya lo reservó en la base)
        // Así el artículo desaparece al instante y nadie más puede pedirlo
        for (const item of cart) {
            const qty = item.qty || 1;
            const prod = products.find(p => p.id === item.id);
            if (prod) prod.stock = Math.max(0, (prod.stock || 0) - qty);
        }
        if (typeof renderProducts === 'function') renderProducts(currentFilter);
        
        // Clear cart and redirect to Wompi
        cart = [];
        saveCart();
        updateCartUI();
        setTimeout(closeCart, 500);
        
        // Redirect to Wompi payment page
        window.location.href = data.paymentUrl;
        
    } catch (e) {
        showToast('❌ Error de conexión: ' + e.message);
    }
}

// ===== CHECKOUT — Efectivo (contra entrega / retiro) =====
async function cashCheckout() {
    const method = document.querySelector('input[name="pay-method"]:checked')?.value || 'efectivo';
    const datos = validarDatosCompra();
    if (!datos) return;
    const name = datos.nombre;
    const phone = datos.tel;

    // Documento tributario (opcional, decidido por el cliente): se valida ANTES de vender el stock
    const fac = datosFactura();
    if (!fac.ok) { showToast(fac.error); return; }

    // Efectivo: siempre retiro en punto BARATUSS (C807 no existe con efectivo)
    const punto = puntoElegido();
    const fee = 0; // puntos BARATUSS son gratis
    
    const items = [...cart];
    const baseTotal = getCartTotal();
    const descCupon = descuentoCodigo(baseTotal);
    // NIVEL B: el total y la referencia definitivos los devuelve el servidor
    let total = Math.max(0, baseTotal + fee - descCupon);
    let ref = '';
    let descuentoPedido = 0;   // 🎟️ descuento real del cupón (lo da el servidor)
    let codigoPedido = null;   // 🎟️ código usado (cupón o amiga)
    
    showToast('🔄 Procesando pedido...');
    
    // ═══════════════════════════════════════════════════════════════════════
    // NIVEL B (21-sep-2026) · el pedido lo arma el SERVIDOR
    // El navegador solo manda QUÉ quiere (ids + cantidades + talla). El servidor
    // busca los precios reales, valida el cupón, calcula el envío y el total,
    // aparta el stock y crea el pedido. Nadie puede tocar los números.
    // ═══════════════════════════════════════════════════════════════════════
    try {

        // El pedido lo crea el SERVIDOR: la tienda solo dice QUÉ se lleva el cliente.
        // (?simular_fallo=1 en la URL fuerza el fallo para poder probar este camino)
        const simularFallo = new URLSearchParams(location.search).get('simular_fallo') === '1';
        let orderErr = '';
        if (simularFallo) {
            orderErr = 'SIMULACIÓN de fallo (prueba pedida desde la URL)';
        } else {
            try {
                const facTipo = (fac.datos && fac.datos.factura_tipo) ? fac.datos.factura_tipo : 'ninguna';
                const resp = await fetch(CREAR_PEDIDO_URL, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'apikey': SUPABASE_ANON_KEY,
                        'Authorization': 'Bearer ' + SUPABASE_ANON_KEY
                    },
                    body: JSON.stringify({
                        fecha: (function () { const el = $('checkout-point'); return (el && el.dataset && el.dataset.fecha) || null; })(),
                        items: items.map(i => ({ id: i.id, qty: i.qty || 1, talla: i.size || null })),
                        cliente: {
                            nombre: name,
                            telefono: phone,
                            dui: datos.dui,
                            correo: datos.correo || fac.datos.customer_email || null,
                            usa_whatsapp: datos.preferido === 'whatsapp',
                            ...(datos.menor ? {
                                menor_de_edad: true,
                                menor_nombre: datos.menor.menorNombre,
                                menor_fecha_nac: datos.menor.menorFechaNac,
                                menor_telefono: datos.menor.menorTelefono || null,
                                responsable_nombre: datos.menor.responsableNombre,
                                responsable_relacion: datos.menor.responsableRelacion,
                                responsable_telefono: datos.menor.responsableTelefono || null,
                                responsable_correo: datos.menor.responsableCorreo || null,
                                autorizacion: datos.menor.autorizacion
                            } : {})
                        },
                        conocio: {
                            como: (document.getElementById('checkout-como-conocio') || {}).value || null,
                            detalle: (document.getElementById('checkout-conocio-detalle') || {}).value || null
                        },
                        sesion_token: await sesionDeCuenta(),
                        entrega: { tipo: 'retiro-punto', punto: punto,
                                   fecha: (function () { const el = $('checkout-point'); return (el && el.dataset && el.dataset.fecha) || null; })() },
                        codigo: codigoEnviado(),
                        factura: {
                            tipo: facTipo,
                            nombre: fac.datos.factura_nombre,
                            nit: fac.datos.factura_nit,
                            nrc: fac.datos.factura_nrc,
                            giro: fac.datos.factura_giro,
                            direccion: fac.datos.factura_direccion,
                            por_correo: datos.preferido === 'correo' ? true : !!fac.datos.factura_por_correo,
                            por_whatsapp: datos.preferido === 'whatsapp'
                        },
                        metodo: method,
                        token: sessionToken(),
                        user_id: currentUser ? currentUser.id : null
                    })
                });
                const creado = await resp.json().catch(() => ({}));
                if (resp.ok && creado && creado.ok) {
                    ref = creado.reference;                 // ← la referencia la da el servidor
                    total = Number(creado.total || 0);      // ← y el total también
                    descuentoPedido = Number(creado.descuento || 0);  // 🎟️ descuento real del cupón
                    codigoPedido = creado.cupon_codigo || creado.referido_codigo || null;
                } else {
                    const motivo = (creado && creado.motivo) || '';
                    const msg = motivo === 'sin_stock'
                            ? '😮 ' + (creado.error || 'Se agotó un producto') + ' — quitalo del carrito para seguir'
                        : motivo === 'reservada_por_otro'
                            ? '😮 Otra persona está comprando este producto ahora mismo. Intentá en unos minutos.'
                        : motivo === 'ya_usado' ? '🎟️ ' + (creado.error || 'Ese cupón ya fue usado')
                        : '❌ ' + ((creado && creado.error) || 'No se pudo registrar el pedido');
                    showToast(msg);
                    // Si el problema es un producto, lo saco del carrito para que pueda seguir
                    if ((motivo === 'sin_stock' || motivo === 'reservada_por_otro') && creado.producto) {
                        cart = cart.filter(i => String(i.id) !== String(creado.producto));
                        saveCart(); updateCartUI(); updateCheckoutUI();
                    }
                    // Si el código ya no sirve, lo saco del checkout
                    if (codigoAplicado && ['ya_usado', 'no_existe', 'vencido', 'inactivo', 'no_corresponde'].includes(motivo)) {
                        codigoAplicado = null; updateCheckoutUI();
                    }
                    return;
                }
            } catch (insertErr) {
                orderErr = (insertErr && insertErr.message) ? insertErr.message : String(insertErr);
            }
        }

        // ✅ VERIFICACIÓN (2026-09-18 · actualizado con Nivel B): el pedido YA quedó creado
        // por el servidor (con el stock apartado en la misma operación). Acá solo revisamos
        // que no haya habido error para no mostrar un ticket falso.
        const orderOk = !orderErr && !!ref;

        if (!orderOk) {
            console.log('⚠️ El pedido NO se guardó:', orderErr);
            // 1) NO se devuelve stock desde acá: con Nivel B el servidor crea el pedido y
            //    aparta el stock en la misma operación, así que si falló no se tocó nada.
            // 2) respaldo local: si el cliente recarga, no se pierden sus datos
            try {
                localStorage.setItem('baratuss_pedido_fallido', JSON.stringify({
                    pedido: orderPayload, fecha: new Date().toISOString(), error: orderErr
                }));
            } catch (_e) { /* sin espacio en el navegador */ }
            // 3) alerta al negocio (para que Cindy se entere al instante)
            await avisarFalloPedido({
                reference: ref, nombre: name, telefono: phone, total: total,
                items: (items || []).map(i => ({ id: i.id, qty: i.qty || 1, name: i.name })),
                motivo: orderErr
            });
            // 4) mensaje claro al cliente (sin ticket falso) + WhatsApp
            const detalleWa = (items || []).map(i => (i.qty || 1) + 'x ' + i.name).join(', ');
            const waUrl = 'https://wa.me/50362852631?text=' + encodeURIComponent(
                'Hola BARATUSS 🙋 Intenté hacer un pedido y no se registró.\nPedido: ' + detalleWa
                + '\nTotal: $' + Number(total || 0).toFixed(2) + '\n¿Me ayudan a cerrarlo?');
            mostrarFalloPedido(waUrl, items, total, orderErr);
            showToast('😕 No se pudo registrar el pedido — escribinos por WhatsApp');
            return;
        }
        
        // 🎟️ CUPÓN: ya lo validó y lo marcó como usado el SERVIDOR (dentro de crear-pedido),
        // en la misma operación que el pedido. Acá no hay nada que hacer.

        // Alta de despachos (las tarjetas de preparación) + ✅ VERIFICACIÓN (2026-09-18).
        // Antes no se revisaba nada: si fallaban, el pedido existía pero NO aparecía en el
        // panel, sin recordatorios ni aviso de entrega, y el cliente llegaba sin estar en la lista.
        try {
            const rd = await fetch(WOMPI_API_URL + '/create-despachos', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': 'Bearer ' + SUPABASE_ANON_KEY
                },
                body: JSON.stringify({
                    reference: ref,
                    items: items,
                    deliveryType: 'retiro-punto',
                    deliveryPoint: punto,
                    customerName: name || null,
                    customerPhone: phone || null
                })
            });
            const dd = await rd.json().catch(() => ({}));
            const listas = Number(dd && dd.creados ? dd.creados : 0)
                + Number(dd && dd.ya_existian ? dd.ya_existian : (dd && dd.count ? dd.count : 0));
            if (!rd.ok || listas < items.length) {
                console.log('⚠️ Faltan tarjetas de despacho:', JSON.stringify(dd));
                await avisarFalloPedido({
                    reference: ref, nombre: name, telefono: phone, total: total,
                    items: (items || []).map(i => ({ id: i.id, qty: i.qty || 1, name: i.name })),
                    motivo: 'El pedido se guardó, pero faltan tarjetas de despacho ('
                        + listas + ' de ' + items.length + ')'
                });
            }
        } catch (despErr) {
            console.log('No se pudo crear el despacho:', despErr.message);
            await avisarFalloPedido({
                reference: ref, nombre: name, telefono: phone, total: total,
                items: (items || []).map(i => ({ id: i.id, qty: i.qty || 1, name: i.name })),
                motivo: 'No se pudo contactar el alta de despachos: ' + (despErr.message || despErr)
            });
        }
        
        // El stock ya quedó apartado por el servidor en la MISMA operación del pedido (Nivel B)
        
        // Si no está logueado y no hay supabase, igual confirmamos
        codigoAplicado = null;   // el código ya quedó usado: se limpia del checkout
        cart = [];
        saveCart();
        updateCartUI();
        closeCheckoutModal();
        
        // Confirmación con ticket
        showToast('✅ Pedido confirmado');
        showTicket({
            name: name,
            phone: phone,
            ref: ref,
            items: items,
            punto: punto,
            mapsUrl: null,
            total: total,
            descuento: descuentoPedido,
            codigo: codigoPedido,
            metodo: method,
            // Documento tributario elegido por el cliente (para el botón "Ver mi factura")
            ...fac.datos
        });
        
    } catch (e) {
        showToast('❌ Error: ' + e.message);
    }
}

// ===== TICKET DE COMPRA =====
function showTicket(data) {
    $('ticket-ref').textContent = '#' + data.ref;
    $('ticket-name').textContent = data.name + (data.phone ? ' · ' + data.phone : '');
    $('ticket-point').textContent = data.punto || 'Por coordinar';
    $('ticket-total').textContent = '$' + data.total.toFixed(2);

    // 🎟️ Descuento del cupón (30-sep-2026): visible en el comprobante de compra
    const descRow = $('ticket-descuento-row');
    const descVal = $('ticket-descuento');
    const descCod = $('ticket-cupon-codigo');
    const desc = Number(data.descuento || 0);
    if (descRow) {
        if (desc > 0) {
            descRow.style.display = '';
            if (descVal) descVal.textContent = '−$' + desc.toFixed(2);
            if (descCod) descCod.textContent = data.codigo ? '· ' + data.codigo : '';
        } else {
            descRow.style.display = 'none';
        }
    }
    
    // Items con código (id)
    const itemsHtml = (data.items || []).map(it => `
        <div class="ticket__item">
            <span class="ticket__item-name">${it.qty || 1}× ${it.name}${it.size ? ` (${it.size})` : ''}
                <span class="ticket__item-code">· #${it.id}</span>
            </span>
            <span>$${((it.price || 0) * (it.qty || 1)).toFixed(2)}</span>
        </div>`).join('');
    $('ticket-items').innerHTML = itemsHtml || '<div class="ticket__item">—</div>';
    
    // Link Google Maps si aplica (C807 o Casa Matriz)
    const mapsRow = $('ticket-maps-row');
    const mapsLink = $('ticket-maps-link');
    if (data.mapsUrl) {
        mapsLink.href = data.mapsUrl;
        mapsRow.style.display = '';
    } else {
        mapsRow.style.display = 'none';
    }
    
    // Documento tributario: si el cliente lo pidió, se guarda y se ofrece el botón en el ticket
    const contFac = $('ticket-factura');
    if (contFac) {
        if (data.factura_tipo && data.factura_tipo !== 'ninguna') {
            _facturaPedido = {
                factura_tipo: data.factura_tipo,
                factura_nombre: data.factura_nombre, factura_nit: data.factura_nit,
                factura_nrc: data.factura_nrc, factura_giro: data.factura_giro,
                factura_direccion: data.factura_direccion, customer_email: data.customer_email,
                ref: data.ref, token: data.qr_token, items: data.items, total: data.total,
                name: data.name, phone: data.phone, punto: data.punto,
            };
            const etiqueta = data.factura_tipo === 'ccf' ? 'comprobante de crédito fiscal' : 'factura de consumidor final';
            contFac.innerHTML = `<button class="btn btn--outline btn--full" onclick="verFactura()">🧾 Ver mi ${etiqueta}</button>`
                + (data.customer_email ? `<small style="display:block;margin-top:6px;text-align:center;color:#888;">📧 También a ${data.customer_email}</small>` : '');
        } else {
            contFac.innerHTML = '';
        }
    }

    // 🧾 COMPROBANTE + QR (efectivo): recibo interno para que Cindy/entregadora lo
    // escaneen al entregar. Lleva referencia + total + punto. NO es factura (la
    // factura de efectivo la manda enviar-factura recién al ENTREGADO).
    const qrBox = $('ticket-qr');
    const compBox = $('ticket-comprobante');
    const pagoBox = $('ticket-pago');
    if (qrBox) {
        if (data.metodo === 'efectivo') {
            if (compBox) compBox.style.display = '';
            const qrPayload = JSON.stringify({
                ref: data.ref,
                t: data.qr_token || data.token || '',
                total: Number(data.total || 0),
                punto: data.punto || ''
            });
            qrBox.innerHTML = '';
            try {
                const qr = qrcode(0, 'M');   // nivel de corrección M
                qr.addData(qrPayload);
                qr.make();
                qrBox.innerHTML = qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true });
            } catch (e) {
                qrBox.innerHTML = '';
            }
            qrBox.style.display = '';
            if (pagoBox) {
                pagoBox.style.display = '';
                pagoBox.innerHTML = '💵 <b>Pago en efectivo al retirar</b><br>'
                    + '<small style="color:#8a6b66;">Cindy/entregadora escanea este código al entregar tu pedido.</small>';
            }
        } else if (data.metodo === 'transferencia') {
            qrBox.style.display = 'none';
            if (compBox) compBox.style.display = 'none';
            if (pagoBox) {
                pagoBox.style.display = '';
                pagoBox.innerHTML = '💸 <b>Transferencia pendiente de confirmación</b><br>'
                    + '<small style="color:#8a6b66;">Te avisamos por WhatsApp cuando verifiquemos tu pago ✅</small>';
            }
        } else {
            qrBox.style.display = 'none';
            if (compBox) compBox.style.display = 'none';
            if (pagoBox) { pagoBox.style.display = 'none'; pagoBox.innerHTML = ''; }
        }
    }

    // Cerrar checkout y mostrar ticket
    closeCheckoutModal();
    $('ticket-overlay').style.display = 'block';
    $('ticket-modal').style.display = 'block';
    $('ticket-modal').style.opacity = '1';
    $('ticket-modal').style.pointerEvents = 'auto';
    $('ticket-modal').classList.add('modal--open');
}

function closeTicket() {
    $('ticket-overlay').style.display = 'none';
    $('ticket-modal').style.display = 'none';
    $('ticket-modal').classList.remove('modal--open');
}
$('ticket-close').addEventListener('click', closeTicket);
$('ticket-overlay').addEventListener('click', closeTicket);
$('ticket-done').addEventListener('click', closeTicket);

// ============================================================
// DOCUMENTO TRIBUTARIO — EJERCICIO DE FACTURACIÓN (2026-09-17)
// El CLIENTE decide si quiere comprobante (factura de consumidor final o
// comprobante de crédito fiscal) y si lo quiere por correo. Los precios de la
// tienda YA incluyen IVA (13%), así que el documento lo desglosa hacia atrás.
// ⚠️ Mientras el emisor no tenga NRC y autorización de DTE de Hacienda, el
// documento se emite marcado como SIMULACIÓN (sin valor fiscal).
// ============================================================
const EMISOR = {
    nombre: 'BARATUSS',
    razonSocial: 'Cindy Rubio — persona natural',
    nit: 'PENDIENTE',
    nrc: 'PENDIENTE',
    giro: 'Comercio al por menor de prendas de vestir, accesorios y cosméticos',
    direccion: 'San Salvador, El Salvador',
    telefono: '+503 6285 2631',
    correo: 'baratusses@gmail.com',
    establecimiento: '0001',
    simulacion: true,     // ← poner false cuando existan NRC + DTE autorizado
};
const IVA_TASA = 0.13;
let _facturaPedido = null;

function tipoFacturaElegido() {
    const r = document.querySelector('input[name="factura-tipo"]:checked');
    return r ? r.value : 'ninguna';
}

function toggleFacturaUI() {
    const tipo = tipoFacturaElegido();
    const datos = $('factura-datos');
    const correoGrupo = $('factura-correo-grupo');
    const quiereCorreo = !!($('factura-por-correo') && $('factura-por-correo').checked);
    if (datos) datos.style.display = tipo === 'ninguna' ? 'none' : '';
    if (tipo !== 'ninguna' && currentUser && currentUser.email) {
        const ce = $('checkout-email');
        if (ce && !ce.value) ce.value = currentUser.email;
    }
    const ccfForm = $('factura-ccf-form');
    if (ccfForm) ccfForm.style.display = tipo === 'ccf' ? '' : 'none';
    if (correoGrupo) correoGrupo.style.display = quiereCorreo ? '' : 'none';
    // Si ya cargó sus datos fiscales en Mi cuenta, se los dejamos puestos
    if (tipo === 'ccf') precargarCCF();
}


/* 🏢 Rellena el CCF con lo que la clienta ya guardó en Mi cuenta → Facturas */
let _ccfPrecargado = false;
async function precargarCCF() {
    if (_ccfPrecargado || !currentUser || !sb()) return;
    _ccfPrecargado = true;
    try {
        const { data } = await sb().from('profiles')
            .select('ccf_razon_social,ccf_nit,ccf_nrc,ccf_giro,ccf_direccion,name')
            .eq('id', currentUser.id).maybeSingle();
        if (!data) return;
        const poner = (id, val) => { const el = $(id); if (el && !el.value && val) el.value = val; };
        poner('factura-nombre', data.ccf_razon_social || data.name);
        poner('factura-nit', data.ccf_nit);
        poner('factura-nrc', data.ccf_nrc);
        poner('factura-giro', data.ccf_giro);
        poner('factura-direccion', data.ccf_direccion);
    } catch (_e) { }
}

// Valida SOLO si el cliente pidió documento. Devuelve { ok, error, datos }
function datosFactura() {
    const tipo = tipoFacturaElegido();
    const d = {
        factura_tipo: tipo, factura_por_correo: false, customer_email: null,
        factura_nombre: null, factura_nit: null, factura_nrc: null,
        factura_giro: null, factura_direccion: null,
    };
    if (tipo === 'ninguna') return { ok: true, datos: d };

    const porCorreo = !!($('factura-por-correo') && $('factura-por-correo').checked);
    d.factura_por_correo = porCorreo;
    if (porCorreo) {
        // Si está con sesión, usamos el correo de su cuenta (no la obligamos a escribirlo)
        let correo = ($('checkout-email') ? $('checkout-email').value : '').trim();
        if (!correo && currentUser && currentUser.email) {
            correo = currentUser.email;
            if ($('checkout-email')) $('checkout-email').value = correo;
        }
        if (!/^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/.test(correo)) {
            return { ok: false, error: '📧 Escribí un correo válido para enviarte el documento' };
        }
        d.customer_email = correo;
    }
    if (tipo === 'ccf') {
        const nombre = ($('factura-nombre') ? $('factura-nombre').value : '').trim();
        const nit = ($('factura-nit') ? $('factura-nit').value : '').trim();
        const nrc = ($('factura-nrc') ? $('factura-nrc').value : '').trim();
        const giro = ($('factura-giro') ? $('factura-giro').value : '').trim();
        const dir = ($('factura-direccion') ? $('factura-direccion').value : '').trim();
        if (!nombre) return { ok: false, error: '🏢 Escribí el nombre o razón social del CCF (está en el recuadro amarillo)' };
        const nitDig = nit.replace(/\D/g, '');
        const nrcDig = nrc.replace(/\D/g, '');
        if (nitDig.length < 9 || nitDig.length > 14) {
            return { ok: false, error: '🏢 Revisá el NIT: se escribe 0000-000000-000-0 (ej. 0614-150590-101-5)' };
        }
        if (nrcDig.length < 5 || nrcDig.length > 7) {
            return { ok: false, error: '🏢 Revisá el NRC: se escribe 00000-0 (ej. 123456-7)' };
        }
        if (!giro) return { ok: false, error: '🏢 Falta el giro o actividad económica' };
        if (!dir) return { ok: false, error: '🏢 Falta la dirección del receptor' };
        d.factura_nombre = nombre; d.factura_nit = nit; d.factura_nrc = nrc;
        d.factura_giro = giro; d.factura_direccion = dir;
        _ccfPrecargado = false;
    } else {
        d.factura_nombre = ($('checkout-name') ? $('checkout-name').value : '').trim() || 'Consumidor final';
    }
    return { ok: true, datos: d };
}

function documentoHTML(p) {
    const total = Number(p.total || 0);
    const gravada = total / (1 + IVA_TASA);
    const iva = total - gravada;
    const esCCF = p.factura_tipo === 'ccf';
    const f = new Date();
    const fechaTxt = f.toLocaleDateString('es-SV') + ' ' + f.toLocaleTimeString('es-SV', { hour: '2-digit', minute: '2-digit' });
    const correlativo = 'SIM-' + (esCCF ? 'CCF' : 'CF') + '-' + String(p.ref || '').slice(-6);
    const filas = (p.items || []).map(it => {
        const sub = (it.price || 0) * (it.qty || 1);
        return `<tr>
            <td class="num">${it.qty || 1}</td>
            <td>${it.name}${it.size ? ' · Talla ' + it.size : ''}<span class="mini"> · cód. #${it.id}</span></td>
            <td class="num">$${((sub / (1 + IVA_TASA)) / (it.qty || 1)).toFixed(2)}</td>
            <td class="num">$${(sub / (1 + IVA_TASA)).toFixed(2)}</td>
        </tr>`;
    }).join('');

    // ===== CÓDIGO QR =====
    // ⚠️ En un DTE autorizado el QR debe llevar el enlace oficial de consulta de Hacienda
    // (ambiente + código de generación + fecha de emisión). Mientras no exista autorización de DTE,
    // el QR lleva los datos del documento para poder verificarlo escaneando.
    let qrHtml = '';
    try {
        if (typeof qrcode === 'function') {
            const q = qrcode(0, 'M');
            q.addData([
                (esCCF ? 'COMPROBANTE DE CRÉDITO FISCAL' : 'FACTURA DE CONSUMIDOR FINAL') + ' — ' + EMISOR.nombre,
                'N°: ' + correlativo,
                'Fecha: ' + fechaTxt,
                'Emisor — NIT: ' + EMISOR.nit + ' / NRC: ' + EMISOR.nrc,
                'Receptor: ' + (p.factura_nombre || p.name || 'Consumidor final'),
                'Total: $' + total.toFixed(2),
                'Referencia: ' + (p.ref || '—'),
                EMISOR.simulacion ? 'DOCUMENTO DE SIMULACIÓN — SIN VALOR FISCAL' : '',
            ].filter(Boolean).join('\n'));
            q.make();
            qrHtml = `<div class="factura__qr">${q.createSvgTag({ cellSize: 3, margin: 1 })}<small>Escaneá para verificar este documento</small></div>`;
        }
    } catch (e) { qrHtml = ''; }

    return `
    ${EMISOR.simulacion ? '<div class="factura__simulacion">SIMULACIÓN — DOCUMENTO SIN VALOR FISCAL</div>' : ''}
    <div class="factura__cabecera">
        <div class="factura__emisor">
            <div class="factura__emisor-nombre">${EMISOR.nombre}</div>
            <div class="factura__dato">${EMISOR.razonSocial}</div>
            <div class="factura__dato">NIT: ${EMISOR.nit} · NRC: ${EMISOR.nrc}</div>
            <div class="factura__dato">Giro: ${EMISOR.giro}</div>
            <div class="factura__dato">Dirección: ${EMISOR.direccion}</div>
            <div class="factura__dato">Tel. ${EMISOR.telefono} · ${EMISOR.correo}</div>
            <div class="factura__dato">Establecimiento: ${EMISOR.establecimiento}</div>
        </div>
        <div class="factura__tipo-caja">
            <div class="factura__tipo">${esCCF ? 'COMPROBANTE DE CRÉDITO FISCAL' : 'FACTURA DE CONSUMIDOR FINAL'}</div>
            <div class="factura__numero">N° ${correlativo}</div>
            <div class="factura__dato">Fecha de emisión: ${fechaTxt}</div>
            <div class="factura__dato">Condición de pago: contado</div>
            <div class="factura__dato">Referencia interna: ${p.ref || '—'}</div>
        </div>
    </div>

    <div class="factura__bloque">
        <div class="factura__titulo">Datos del comprador</div>
        <div class="factura__grid">
            <div><span>Nombre</span>${p.factura_nombre || 'Consumidor final'}</div>
            <div><span>NIT</span>${esCCF ? (p.factura_nit || '—') : '—'}</div>
            <div><span>NRC</span>${esCCF ? (p.factura_nrc || '—') : '—'}</div>
            <div><span>Giro</span>${esCCF ? (p.factura_giro || '—') : '—'}</div>
            <div class="ancho"><span>Dirección</span>${esCCF ? (p.factura_direccion || '—') : '—'}</div>
            <div class="ancho"><span>Correo</span>${p.customer_email || '—'}</div>
            <div><span>Teléfono</span>${p.phone || '—'}</div>
            <div><span>Entrega</span>${p.punto || '—'}</div>
        </div>
    </div>

    <table class="factura__tabla">
        <thead>
            <tr><th>Cant.</th><th>Descripción</th><th class="num">P. unitario</th><th class="num">Ventas gravadas</th></tr>
        </thead>
        <tbody>${filas}</tbody>
    </table>

    <div class="factura__totales">
        <div><span>Ventas gravadas</span><strong>$${gravada.toFixed(2)}</strong></div>
        <div><span>IVA 13% (incluido)</span><strong>$${iva.toFixed(2)}</strong></div>
        <div class="total"><span>Total a pagar</span><strong>$${total.toFixed(2)}</strong></div>
    </div>

    ${qrHtml}

    <div class="factura__pie">
        El IVA (13%) ya está incluido en los precios. Documento generado electrónicamente el ${fechaTxt}.
        ${EMISOR.simulacion
            ? '⚠️ Documento de PRUEBA del sistema de facturación: no tiene valor fiscal mientras el emisor no cuente con NRC y la autorización de Documentos Tributarios Electrónicos (DTE) del Ministerio de Hacienda.'
            : 'Entrega: por correo electrónico o en el punto de retiro.'}
    </div>`;
}

function verFactura(pedido) {
    if (pedido) _facturaPedido = pedido;
    if (!_facturaPedido) return;
    const doc = $('factura-doc');
    if (doc) doc.innerHTML = documentoHTML(_facturaPedido);
    const aviso = $('factura-aviso');
    if (aviso) {
        aviso.textContent = _facturaPedido.customer_email
            ? 'Se enviará a ' + _facturaPedido.customer_email
            : 'Podés imprimirlo o guardarlo en PDF.';
    }
    const enviar = $('factura-enviar');
    if (enviar) enviar.style.display = _facturaPedido.customer_email ? '' : 'none';
    const ov = $('factura-overlay'), mo = $('factura-modal');
    if (ov) ov.style.display = 'block';
    if (mo) { mo.style.display = 'block'; mo.classList.add('modal--open'); }
}

function cerrarFactura() {
    const ov = $('factura-overlay'), mo = $('factura-modal');
    if (ov) ov.style.display = 'none';
    if (mo) { mo.style.display = 'none'; mo.classList.remove('modal--open'); }
}

(function initFacturaUI() {
    document.querySelectorAll('input[name="factura-tipo"]').forEach(r => r.addEventListener('change', toggleFacturaUI));
    const chk = $('factura-por-correo');
    if (chk) chk.addEventListener('change', toggleFacturaUI);
    const c = $('factura-close'), o = $('factura-overlay'), im = $('factura-imprimir');
    if (c) c.addEventListener('click', cerrarFactura);
    if (o) o.addEventListener('click', cerrarFactura);
    if (im) im.addEventListener('click', () => window.print());
    const en = $('factura-enviar');
    if (en) en.addEventListener('click', () => {
        alert('El envío automático por correo se activa en el próximo paso (falta conectar el servicio de correo).\n\nTu documento ya quedó registrado con el correo ' + ((_facturaPedido && _facturaPedido.customer_email) || '') + '.');
    });
})();

const _telInput = $('checkout-phone');
if (_telInput) {
    _telInput.addEventListener('blur', revisarClienteEnCheckout);
    _telInput.addEventListener('change', revisarClienteEnCheckout);
    _telInput.addEventListener('blur', consultarBienvenida);
    _telInput.addEventListener('change', consultarBienvenida);
}

// ===== BOTÓN PRINCIPAL DE CHECKOUT =====
$('checkout-btn').addEventListener('click', openCheckoutModal);
$('pagar-gate-close').addEventListener('click', closePagarGate);
$('pagar-gate-overlay').addEventListener('click', closePagarGate);
$('gate-login').addEventListener('click', gateIrLogin);
$('gate-crear-cuenta').addEventListener('click', gateIrRegistro);
$('gate-invitado').addEventListener('click', gateIrInvitado);
$('checkout-confirm').addEventListener('click', async () => {
    /* Un toque = un pedido. Sin esto, el doble toque (o el dedo temblando en el
       teléfono) creaba DOS pedidos: el segundo se borraba solo y su borrado
       devolvía al inventario una pieza que sí se había vendido en el primero. */
    if (window.__pedidoEnviando) return;
    window.__pedidoEnviando = true;
    const boton = $('checkout-confirm');
    const textoBoton = boton ? boton.innerHTML : '';
    if (boton) { boton.disabled = true; boton.innerHTML = '⏳ Registrando tu pedido…'; }
    const soltar = () => {
        window.__pedidoEnviando = false;
        if (boton) { boton.disabled = false; boton.innerHTML = textoBoton; }
    };
    try {
        const method = document.querySelector('input[name="pay-method"]:checked').value;
        // 🔐 VERIFICACIÓN DE CLIENTES (24-sep-2026): confirmar WhatsApp ANTES de pagar.
        if (!(await garantizarVerificacion())) { soltar(); return; }   // muestra el bloque y frena
        if (method === 'tarjeta') {
            closeCheckoutModal();
            wompiCheckout();
        } else {
            cashCheckout();
        }
    } catch (e) {
        console.log('confirmar pedido:', e);
    } finally {
        /* Se suelta solo si la compra no cerró la pantalla (si salió bien, el
           modal ya se cerró y no hay botón que devolver) */
        setTimeout(soltar, 1200);
    }
});

// 🔐 Botón de verificación de WhatsApp: se conecta por onclick en el HTML (igual que los de correo).

// Sincroniza el medio por defecto (correo recomendado) al cargar.
cambiarMedioVerificacion();

// ===== NEWSLETTER =====
document.getElementById('newsletter-form').addEventListener('submit', (e) => {
    e.preventDefault();
    showToast('📬 ¡Bienvenida/o a BARATUSS!');
    e.target.reset();
});

// ===== CONTACT =====
document.getElementById('contact-form').addEventListener('submit', (e) => {
    e.preventDefault();
    showToast('📩 Mensaje enviado. Te responderemos pronto.');
    e.target.reset();
});

// ===== HEADER SCROLL =====
window.addEventListener('scroll', () => { header.classList.toggle('scrolled', window.scrollY > 50); });

// ===== MOBILE MENU =====
const hamburger = document.getElementById('hamburger');
const navMenu = document.getElementById('nav-menu');
hamburger.addEventListener('click', () => navMenu.classList.toggle('open'));
document.querySelectorAll('.nav__link').forEach(link => {
    link.addEventListener('click', () => navMenu.classList.remove('open'));
});

// ===== NAV ACTIVE LINK =====
document.querySelectorAll('.nav__link').forEach(link => {
    link.addEventListener('click', function() {
        document.querySelectorAll('.nav__link').forEach(l => l.classList.remove('active'));
        this.classList.add('active');
    });
});

// ===== OPEN AUTH FROM HEADER/BUTTONS =====
document.getElementById('open-login').addEventListener('click', (e) => {
    e.preventDefault(); userMenu.classList.remove('user-menu--open');
    showLoginForm(); openModal('auth');
});
document.getElementById('open-register').addEventListener('click', (e) => {
    // (El panel de verificación del checkout NO aplica al registro: si el
    //  campo checkout-verif-email no existe, revisarPanelCorreo no hace nada.)
    setTimeout(() => { try { regEstadoCorreoInicial(); } catch (_x) { } }, 700);
    e.preventDefault(); userMenu.classList.remove('user-menu--open');
    document.getElementById('login-form').style.display = 'none';
    document.getElementById('register-form').style.display = '';
    document.getElementById('reset-form').style.display = 'none';
    document.getElementById('auth-title').textContent = 'Crear cuenta';
    openModal('auth');
    setTimeout(() => { try { encuestaIrA(encPasoPendiente()); } catch (e) { } }, 60);
});
document.getElementById('logout-btn').addEventListener('click', (e) => { e.preventDefault(); logoutUser(); });

// Footer links
document.getElementById('footer-login')?.addEventListener('click', (e) => { e.preventDefault(); showLoginForm(); openModal('auth'); });
document.getElementById('footer-register')?.addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('login-form').style.display = 'none';
    document.getElementById('register-form').style.display = '';
    document.getElementById('auth-title').textContent = 'Crear cuenta';
    openModal('auth');
});
document.getElementById('footer-orders')?.addEventListener('click', (e) => {
    e.preventDefault();
    if (currentUser) openModal('orders');
    else { showToast('Inicia sesión para ver tus pedidos'); openModal('auth'); }
});

// ===== INIT =====
function initApp() {
    // Precios finales con IVA + comisión para el fallback local
    products = products.map(p => ({
        ...p,
        price: finalPrice(p.price),
        originalPrice: p.originalPrice ? finalPrice(p.originalPrice) : null
    }));
    // Actualizar carritos viejos guardados con precios base
    cart = cart.map(item => {
        if (!item.key) item.key = String(item.id);  // migrar carritos viejos
        const p = products.find(x => x.id === item.id);
        return p ? { ...item, price: p.price } : item;
    });
    saveCart();
    limpiarReservasExpiradas(true);   // quitar lo que ya venció de sesiones anteriores
    renderProducts();
    updateCartUI();
    loadProductsFromSupabase();
    checkSession();
    
    // Ticket pendiente: mostrar al volver de Wompi (?ref=) o si hay uno guardado sin confirmar
    const params = new URLSearchParams(window.location.search);
    if (params.get('ref')) {
        const pending = localStorage.getItem('baratuss_pending_ticket');
        if (pending) {
            try {
                const ticket = JSON.parse(pending);
                localStorage.removeItem('baratuss_pending_ticket');
                setTimeout(() => showTicket(ticket), 800);
            } catch (e) {}
        }
    }
}

initApp();

// Lugares del panel (si la tabla aún no existe, deja la lista fija)
setTimeout(() => { try { cargarLugaresReales(); } catch (e) { } }, 1500);

// Reintenta subir encuestas que hayan quedado pendientes (si la tabla ya existe)
setTimeout(() => { try { flushEncuestasPendientes(); } catch (e) { } }, 4000);

// 🛟 Si el navegador bloqueara el envío (campo inválido que no se puede enfocar),
// el clic lo explica en rojo en vez de quedarse mudo.
(function () {
    const b = document.getElementById('register-submit');
    const f = document.getElementById('register-form');
    if (!b || !f) return;
    b.addEventListener('click', () => {
        let malo = null;
        try {
            Array.prototype.forEach.call(f.elements, (el) => {
                if (malo || !el.willValidate) return;
                if (!el.checkValidity()) malo = el;
            });
        } catch (_e) { }
        if (malo) {
            const caja = document.getElementById('register-error');
            if (caja) {
                caja.style.display = '';
                caja.textContent = '⚠️ Falta completar: ' + (malo.previousElementSibling && malo.previousElementSibling.textContent || malo.id);
            }
        }
    }, true);
})();
