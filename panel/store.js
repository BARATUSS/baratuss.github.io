/* ============================================================
   STORE — DATOS FALSOS DE INVENTARIO
   Catálogo semilla que cubre las 5 categorías y todos los
   tipos de variante (talla×color, color, tono, presentación,
   variante única y sin variantes).

   El stock NO se guarda: se calcula desde los movimientos
   (entradas - salidas), igual que debe funcionar en producción.
   Persistencia: localStorage. Nada toca Supabase.
   ============================================================ */

/* ---------- PRECIO (misma fórmula que la tienda real) ---------- */
function finalPrice(price) {
    const p = Number(price);
    if (!p || p <= 0) return 0;
    const raw = p * 1.16955 + 0.25;
    return Math.ceil(raw * 20) / 20;
}

/* ---------- RNG determinista (mismos números en cada carga) ---------- */
function mulberry32(seed) {
    return function () {
        seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const DAY = 86400000;
const daysAgo = (n) => new Date(Date.now() - n * DAY).toISOString();

/* ============================================================
   CATÁLOGO SEMILLA — 34 productos / 26 departamentos
   ============================================================ */
const SEED_PRODUCTS = [
    /* ---------------- ROPA ---------------- */
    { dept: 'blusas', name: 'Blusa Oversize de Lino', marca: 'Vogue', aud: 'mujer',
      estilo: ['casual'], primary: 'casual', cost: 6.50, price: 18.00, base: 12, boost: 4,
      attrs: { tela: 'Lino', tipo_manga: 'Manga larga', escote: 'Redondo', corte: 'Oversize', estampado: 'Liso', forro: false },
      vars: { talla: ['S', 'M', 'L'], color: ['Blanco', 'Beige'] } },

    { dept: 'blusas', name: 'Camisa Formal Manga Larga', marca: 'Arrow', aud: 'hombre',
      estilo: ['formal'], primary: 'formal', cost: 7.00, price: 19.50, base: 10,
      attrs: { tela: 'Algodón', tipo_manga: 'Manga larga', escote: 'Alto', corte: 'Slim', estampado: 'Liso', forro: false },
      vars: { talla: ['S', 'M', 'L', 'XL'], color: ['Blanco', 'Celeste'] } },

    { dept: 'blusas', name: 'Camiseta Niño Estampada', marca: 'Sin marca', aud: 'nino',
      estilo: ['casual'], primary: 'casual', cost: 3.00, price: 8.50, base: 14, low: true,
      attrs: { tela: 'Algodón', tipo_manga: 'Manga corta', escote: 'Redondo', corte: 'Regular', estampado: 'Gráfico', forro: false },
      vars: { talla: ['4T', '6', '8'], color: ['Blanco', 'Azul'] } },

    { dept: 'vestidos', name: 'Vestido Midi Floral', marca: 'Vogue', aud: 'mujer',
      estilo: ['casual', 'formal'], primary: 'casual', cost: 8.50, price: 24.00, base: 10, boost: 9,
      attrs: { tela: 'Viscosa', largo: 'Midi', tipo_manga: 'Manga corta', escote: 'En V', estampado: 'Floral', forro: true, lavado: 'Lavadora agua fría' },
      vars: { talla: ['S', 'M', 'L'], color: ['Negro', 'Rosado'] } },

    { dept: 'vestidos', name: 'Vestido de Fiesta Satinado', marca: 'Zara', aud: 'mujer',
      estilo: ['formal'], primary: 'formal', cost: 12.00, price: 34.00, base: 6,
      attrs: { tela: 'Satinada', largo: 'Largo', tipo_manga: 'Sin manga', escote: 'Espalda abierta', estampado: 'Liso', forro: true, lavado: 'Solo lavandería' },
      vars: { talla: ['XS', 'S', 'M'], color: ['Negro', 'Vino'] } },

    { dept: 'pantalones', name: 'Jean Wide Leg Tiro Alto', marca: 'Levi\'s', aud: 'mujer',
      estilo: ['casual'], primary: 'casual', cost: 9.00, price: 26.00, base: 9, boost: 7,
      attrs: { tela: 'Denim', tipo_corte: 'Wide leg', tiro: 'Alto', largo: 'Completo', bolsillos: true, cierre: 'Cremallera' },
      vars: { talla: ['S', 'M', 'L'], color: ['Azul', 'Negro'] } },

    { dept: 'pantalones', name: 'Pantalón Formal Gabardina', marca: 'Arrow', aud: 'hombre',
      estilo: ['formal'], primary: 'formal', cost: 10.00, price: 28.00, base: 8,
      attrs: { tela: 'Gabardina', tipo_corte: 'Recto', tiro: 'Medio', largo: 'Completo', bolsillos: true, cierre: 'Cremallera' },
      vars: { talla: ['M', 'L', 'XL'], color: ['Negro', 'Beige'] } },

    { dept: 'abrigos', name: 'Chaqueta Denim Oversize', marca: 'Levi\'s', aud: 'mujer',
      estilo: ['casual'], primary: 'casual', cost: 11.00, price: 32.00, base: 7,
      attrs: { tela: 'Denim', tipo_cierre: 'Botones', impermeable: false, capucha: false, forro: false, temporada: 'Media estación' },
      vars: { talla: ['S', 'M', 'L'], color: ['Azul', 'Celeste'] } },

    { dept: 'abrigos', name: 'Abrigo de Lana con Botones', marca: 'Zara', aud: 'mujer',
      estilo: ['formal'], primary: 'formal', cost: 18.00, price: 48.00, base: 5, low: true,
      attrs: { tela: 'Lana', tipo_cierre: 'Botones', impermeable: false, capucha: false, forro: true, temporada: 'Invierno' },
      vars: { talla: ['S', 'M'], color: ['Beige', 'Marrón'] } },

    { dept: 'interior', name: 'Set Brasier de Encaje', marca: 'Vogue', aud: 'mujer',
      estilo: ['casual'], primary: 'casual', cost: 4.50, price: 14.00, base: 15,
      attrs: { tela: 'Encaje', tipo_prenda: 'Set', copa: 'Sin varilla', soporte: 'Medio', forro: true },
      vars: { talla: ['S', 'M', 'L'], color: ['Negro', 'Nude'] } },

    { dept: 'interior', name: 'Pijama de Algodón Infantil', marca: 'Sin marca', aud: 'nino',
      estilo: ['casual'], primary: 'casual', cost: 5.00, price: 13.00, base: 11,
      attrs: { tela: 'Algodón', tipo_prenda: 'Pijama', copa: 'No aplica', soporte: 'No aplica', forro: false },
      vars: { talla: ['4T', '6', '8'], color: ['Azul', 'Gris'] } },

    /* ---------------- CALZADO ---------------- */
    { dept: 'zapatillas', name: 'Zapatilla Running Air Pro', marca: 'Nike', aud: 'hombre',
      estilo: ['deportivo', 'casual'], primary: 'deportivo', cost: 18.00, price: 45.00, base: 8, boost: 12,
      attrs: { tipo_suela: 'Espuma reactiva', amortiguacion: 'Alta', tipo_cierre: 'Cordón', disciplina: ['Running', 'Gym'], pisada: 'Neutra', capellada: 'Malla', drop_mm: 8, transpirable: true },
      vars: { talla: ['40', '41', '42', '43'], color: ['Negro', 'Blanco'] } },

    { dept: 'zapatillas', name: 'Zapatilla Urbana Knit', marca: 'Adidas', aud: 'unisex',
      estilo: ['casual', 'deportivo'], primary: 'casual', cost: 14.00, price: 36.00, base: 9, boost: 8,
      attrs: { tipo_suela: 'EVA', amortiguacion: 'Media', tipo_cierre: 'Cordón', disciplina: ['Casual', 'Caminata'], pisada: 'Neutra', capellada: 'Tejido knit', drop_mm: 10, transpirable: true },
      vars: { talla: ['38', '39', '40', '41'], color: ['Gris', 'Azul'] } },

    { dept: 'formales', name: 'Zapato Oxford de Cuero', marca: 'Clarks', aud: 'hombre',
      estilo: ['formal'], primary: 'formal', cost: 22.00, price: 55.00, base: 6,
      attrs: { tipo_charol: 'Oxford', material: 'Cuero genuino', suela: 'Cuero', ancho_horma: 'Normal', tacon_cm: 2.5, plantilla: 'Acolchada' },
      vars: { talla: ['39', '40', '41', '42'], color: ['Marrón', 'Negro'] } },

    { dept: 'sandalias', name: 'Sandalia de Tiras Taco Bajo', marca: 'Vogue', aud: 'mujer',
      estilo: ['casual'], primary: 'casual', cost: 9.00, price: 28.00, base: 10, boost: 5,
      attrs: { tipo_tacon: 'Taco bajo', tipo_tiras: 'Tiras finas', suela: 'Goma', altura_tacon_cm: 4, ajustable: true },
      vars: { talla: ['35', '36', '37', '38'], color: ['Beige', 'Negro'] } },

    { dept: 'botas', name: 'Bota Caña Alta de Gamuza', marca: 'Zara', aud: 'mujer',
      estilo: ['casual', 'formal'], primary: 'casual', cost: 16.00, price: 44.00, base: 5, low: true,
      attrs: { altura_cana_cm: 35, material: 'Gamuza', impermeable: false, cierre: 'Cremallera', tipo_suela: 'Taco', temporada: 'Invierno' },
      vars: { talla: ['36', '37', '38'], color: ['Marrón', 'Negro'] } },

    { dept: 'infantil', name: 'Zapatilla Escolar con Velcro', marca: 'Sin marca', aud: 'nino',
      estilo: ['casual'], primary: 'casual', cost: 7.00, price: 19.00, base: 13, boost: 10,
      attrs: { grupo_edad: 'Escolar (6-12 años)', tipo_cierre: 'Velcro', material: 'Textil', puntera_reforzada: true, suela_antideslizante: true, planta_extraible: true, escolar: true },
      vars: { talla: ['26', '28', '30', '32'], color: ['Negro', 'Azul'] } },

    { dept: 'infantil', name: 'Chatita de Niña Brillante', marca: 'Sin marca', aud: 'nina',
      estilo: ['formal', 'casual'], primary: 'formal', cost: 6.00, price: 17.00, base: 9,
      attrs: { grupo_edad: 'Niño (2-6 años)', tipo_cierre: 'Velcro', material: 'Sintético', puntera_reforzada: false, suela_antideslizante: true, planta_extraible: false, escolar: false },
      vars: { talla: ['24', '26', '28'], color: ['Rosado', 'Plateado'] } },

    /* ---------------- ACCESORIOS ---------------- */
    { dept: 'bolsos', name: 'Bolso Tote de Lona', marca: 'Sin marca', aud: 'mujer',
      estilo: ['casual'], primary: 'casual', cost: 8.00, price: 24.00, base: 12, boost: 6,
      attrs: { tipo_bolso: 'Tote', material: 'Lona', dimensiones: '38 × 32 × 12 cm', tipo_cierre: 'Cremallera', asas: 'Largas', forro_interno: true },
      vars: { color: ['Beige', 'Negro', 'Marrón'] } },

    { dept: 'bisuteria', name: 'Collar de Acero Baño de Oro', marca: 'Sin marca', aud: 'unisex',
      estilo: ['casual'], primary: 'casual', cost: 3.00, price: 12.00, base: 20,
      attrs: { tipo_pieza: 'Collar', material: 'Baño de oro', medida: '45 cm', con_piedra: false, tipo_piedra: 'Sin piedra', hipoalergenico: true },
      vars: { color: ['Dorado'] } },

    { dept: 'sombreros', name: 'Gorra Bucket de Algodón', marca: 'Sin marca', aud: 'unisex',
      estilo: ['casual'], primary: 'casual', cost: 3.50, price: 11.00, base: 16,
      attrs: { tipo_sombrero: 'Bucket', material: 'Algodón', talla_ajustable: true, proteccion_uv: 'UPF 30', lavable: true },
      vars: { color: ['Negro', 'Beige', 'Verde'] } },

    { dept: 'cinturones', name: 'Cinturón de Cuero Clásico', marca: 'Sin marca', aud: 'hombre',
      estilo: ['formal'], primary: 'formal', cost: 6.00, price: 18.00, base: 10,
      attrs: { material: 'Cuero genuino', ancho_cm: 3.5, tipo_hebilla: 'Clásica', talla_min: '80 cm', talla_max: '100 cm', compartimentos: 0 },
      vars: { color: ['Negro', 'Marrón'] } },

    { dept: 'lentes', name: 'Lentes de Sol Aviador UV400', marca: 'Sin marca', aud: 'unisex',
      estilo: ['casual'], primary: 'casual', cost: 5.00, price: 16.00, base: 14, boost: 7,
      attrs: { tipo_lente: 'Lentes de sol', proteccion_uv: 'UV400', material_marco: 'Metal', polarizado: false, forma: 'Aviador', movimiento: 'No aplica' },
      vars: { color: ['Negro', 'Dorado'] } },

    /* ---------------- SKINCARE ---------------- */
    { dept: 'limpieza', name: 'Gel Limpiador con Niacinamida', marca: 'CeraVe', aud: 'unisex',
      estilo: [], primary: '', cost: 4.00, price: 14.50, base: 18, boost: 9,
      attrs: { tipo_limpiador: 'Gel', piel: 'Mixta', volumen_ml: 200, ph: 5.5, textura: 'Gel', sin_jabon: true },
      vars: { presentacion: ['100 ml', '200 ml'] } },

    { dept: 'tratamiento', name: 'Sérum de Vitamina C 10%', marca: 'La Roche-Posay', aud: 'unisex',
      estilo: [], primary: '', cost: 6.50, price: 22.00, base: 12, boost: 11,
      attrs: { activo_principal: 'Vitamina C', concentracion: '10%', volumen_ml: 30, piel: 'Todo tipo', textura: 'Sérum ligero', momento_uso: 'AM' },
      vars: { presentacion: ['30 ml'] } },

    { dept: 'solar', name: 'Protector Solar Facial SPF 50', marca: 'La Roche-Posay', aud: 'unisex',
      estilo: [], primary: '', cost: 6.00, price: 18.00, base: 20, boost: 14,
      attrs: { spf: 50, pa: 'PA++++', tipo_filtro: 'Híbrido', textura: 'Fluida', volumen_ml: 50, con_color: false, resistente_agua: true, apto_embarazo: true },
      vars: { presentacion: ['50 ml', '100 ml'] } },

    { dept: 'mascarillas', name: 'Mascarilla de Arcilla Purificante', marca: 'The Ordinary', aud: 'unisex',
      estilo: [], primary: '', cost: 1.80, price: 6.50, base: 24,
      attrs: { tipo_mascarilla: 'De arcilla', activo: 'Purificante', presentacion: 'Unidad', tiempo_min: 10, reutilizable: false },
      vars: { presentacion: ['Unidad', 'Caja x5'] } },

    { dept: 'corporal', name: 'Crema Corporal de Karité', marca: 'Nivea', aud: 'unisex',
      estilo: [], primary: '', cost: 4.50, price: 15.00, base: 15,
      attrs: { zona: 'Cuerpo completo', textura: 'Crema', volumen_ml: 400, activo: 'Manteca de karité', aroma: 'Sin fragancia', vegano: false },
      vars: { presentacion: ['200 ml', '400 ml'] } },

    /* ---------------- MAQUILLAJE ---------------- */
    { dept: 'labial', name: 'Labial Mate Larga Duración', marca: 'Maybelline', aud: 'mujer',
      estilo: [], primary: '', cost: 3.20, price: 9.50, base: 18, boost: 13,
      attrs: { acabado: 'Mate', larga_duracion: true, transferible: false, volumen_g: 5, vegano: true },
      vars: { tono: ['Rojo cereza', 'Nude rosado', 'Vino'] } },

    { dept: 'base', name: 'Base Líquida Cobertura Media', marca: 'L\'Oréal', aud: 'mujer',
      estilo: [], primary: '', cost: 5.00, price: 16.00, base: 12,
      attrs: { cobertura: 'Media', acabado: 'Natural', tipo_piel: 'Mixta', subtono: 'Neutro', volumen_ml: 30, spf: 20 },
      vars: { tono: ['210 Beige', '310 Arena', '420 Canela'] } },

    { dept: 'ojos', name: 'Paleta de Sombras Neutros', marca: 'NYX', aud: 'mujer',
      estilo: [], primary: '', cost: 4.50, price: 15.00, base: 9,
      attrs: { producto: 'Paleta', acabado: 'Satinado', resistente_agua: false, volumen_g: 12 },
      vars: { tono: ['Neutros'] } },

    { dept: 'rubor', name: 'Rubor en Polvo Shimmer', marca: 'Maybelline', aud: 'mujer',
      estilo: [], primary: '', cost: 2.80, price: 9.00, base: 14,
      attrs: { acabado: 'Shimmer', formato: 'Polvo', pigmentacion: 'Media' },
      vars: { tono: ['Durazno', 'Rosado'] } },

    { dept: 'unas', name: 'Esmalte Gel Secado Rápido', marca: 'Sally Hansen', aud: 'mujer',
      estilo: [], primary: '', cost: 1.50, price: 5.50, base: 22,
      attrs: { tipo_unas: 'Gel', acabado: 'Efecto gel', volumen_ml: 14, secado_rapido: true, vegano: true },
      vars: { tono: ['Rojo', 'Nude', 'Negro'] } },

    { dept: 'kits', name: 'Kit de Maquillaje 12 Piezas', marca: 'Sin marca', aud: 'mujer',
      estilo: [], primary: '', cost: 9.00, price: 28.00, base: 4, low: true,
      attrs: { piezas: 12, incluye: '1 paleta 12 tonos, 1 rubor, 2 brochas, 1 labial, 1 máscara', paleta_tonos: 'Cálidos', estuche: true, ideal_para: 'Regalo' },
      vars: {} }
];

/* ============================================================
   CONSTRUCCIÓN DEL ESTADO
   ============================================================ */
const STORE_KEY = 'muestra_inventario_v2';
const SESSION_KEY = 'muestra_sesion_v1';
const ORDERS_KEY = 'muestra_pedidos_v2';
const STOPS_KEY = 'muestra_paradas_v1';
const DEVOL_KEY = 'muestra_devoluciones_v1';

/* ---------- PARADAS Y CUPOS ----------
   El tope es POR BLOQUE de media hora, no por parada: el total del
   turno es la suma de sus bloques. Así no hay dos números que puedan
   contradecirse (20 de parada con 3 bloques de 5 = 15). */
const SLOT_MINUTES = 30;
const BLOCK_CAP = 3;

const TOKEN_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/* Código público del paquete. No es secuencial: nadie puede
   adivinar el de otro cliente cambiando un número. */
function makeToken(rnd) {
    let s = 'BM';
    for (let i = 0; i < 10; i++) s += TOKEN_ALPHABET[Math.floor(rnd() * TOKEN_ALPHABET.length)];
    return s;
}

/* Bloques de media hora entre dos horas 'HH:MM' */
function slotTimes(from, to) {
    const out = [];
    const [h1, m1] = from.split(':').map(Number);
    const [h2, m2] = to.split(':').map(Number);
    let cur = h1 * 60 + m1;
    const end = h2 * 60 + m2;
    while (cur < end) {
        out.push(String(Math.floor(cur / 60)).padStart(2, '0') + ':' + String(cur % 60).padStart(2, '0'));
        cur += SLOT_MINUTES;
    }
    return out;
}

let SEED_STOPS = null;

function buildStopSeed() {
    /* La agenda la llenan los clientes: turnos sin lugar, miércoles y sábado.
       Antes había rutas fijas (Santa Ana, Soyapango, San Miguel) que no
       existen en el modelo nuevo y ensuciaban el calendario y el resumen. */
    const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const PLAN = {
        3: [{ from: '09:00', to: '11:30' }, { from: '14:00', to: '16:00' }, { from: '19:00', to: '21:00' }],
        6: [{ from: '09:00', to: '11:30' }, { from: '12:30', to: '14:00' }]
    };
    const stops = [];
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const fin = new Date(hoy);
    fin.setDate(fin.getDate() + 28);

    for (const d = new Date(hoy); d <= fin; d.setDate(d.getDate() + 1)) {
        const plan = PLAN[d.getDay()];
        if (!plan) continue;
        plan.forEach(p => {
            const blocks = slotTimes(p.from, p.to).map(t => ({ time: t, cap: BLOCK_CAP, used: 0 }));
            stops.push({
                id: 'stop-' + iso(d).replace(/-/g, '') + '-' + p.from.replace(':', ''),
                place: null, city: '', date: iso(d), from: p.from, to: p.to,
                capacity: arr(blocks).reduce((a, b) => a + b.cap, 0),
                blocks
            });
        });
    }
    return stops;
}

/* ---------- FLUJO DE PEDIDOS ----------
   Nuevo pedido → En preparación → Listo para entrega → Salió → Entregado.
   'Pendiente' existe como estado pero SOLO se alcanza por el botón de
   contingencia, que se implementará después. */
const ORDER_STATES = ['nuevo', 'preparacion', 'listo', 'salio', 'entregado'];

const ORDER_STATE_META = {
    'espera-pago': { label: 'Esperando pago',   color: 'yellow', icon: '⏳' },
    nuevo:       { label: 'Nuevo pedido',       color: 'yellow', icon: '🆕' },
    preparacion: { label: 'En preparación',     color: 'blue',   icon: '🔨' },
    listo:       { label: 'Listo para entrega', color: 'green',  icon: '✅' },
    salio:       { label: 'Salió',              color: 'cyan',   icon: '🚚' },
    entregado:   { label: 'Entregado',          color: 'dark',   icon: '📦' },
    contingencia:{ label: 'Con contingencia',   color: 'red',    icon: '⚠️' },
    pendiente:   { label: 'Pendiente',          color: 'red',    icon: '⏳' },
    cancelado:   { label: 'Cancelado',          color: 'red',    icon: '❌' }
};

const ORDER_NEXT = {
    nuevo:       { to: 'preparacion', label: 'En preparación',  icon: '🔨' },
    preparacion: { to: 'listo',       label: 'Listo para entrega', icon: '✅' },
    listo:       { to: 'salio',       label: 'Sale a entrega',  icon: '🚚' },
    salio:       { to: 'entregado',   label: 'Marcar entregado', icon: '📦' }
};

const CAT_LABEL = { ropa: 'Ropa', calzado: 'Calzado', accesorios: 'Accesorios', skincare: 'Skincare', maquillaje: 'Maquillaje' };
const CAT_ICON = { ropa: '👗', calzado: '👟', accesorios: '👜', skincare: '🧴', maquillaje: '💄' };
const AUD_LABEL = { mujer: 'Mujer', hombre: 'Hombre', nina: 'Niña', nino: 'Niño', unisex: 'Unisex' };

const DEPT_TO_CAT = {
    blusas: 'ropa', vestidos: 'ropa', pantalones: 'ropa', abrigos: 'ropa', interior: 'ropa',
    zapatillas: 'calzado', formales: 'calzado', sandalias: 'calzado', botas: 'calzado', infantil: 'calzado',
    bolsos: 'accesorios', bisuteria: 'accesorios', sombreros: 'accesorios', cinturones: 'accesorios', lentes: 'accesorios',
    limpieza: 'skincare', tratamiento: 'skincare', solar: 'skincare', mascarillas: 'skincare', corporal: 'skincare',
    labial: 'maquillaje', base: 'maquillaje', ojos: 'maquillaje', rubor: 'maquillaje', unas: 'maquillaje', kits: 'maquillaje'
};

const DEPT_LABEL = {
    blusas: 'Blusas y camisas', vestidos: 'Vestidos', pantalones: 'Pantalones y faldas',
    abrigos: 'Abrigos y chaquetas', interior: 'Interior y baño',
    zapatillas: 'Zapatillas y deportivos', formales: 'Zapatos formales', sandalias: 'Sandalias y chatas',
    botas: 'Botas', infantil: 'Calzado infantil',
    bolsos: 'Bolsos y carteras', bisuteria: 'Bisutería y joyería', sombreros: 'Sombreros y gorros',
    cinturones: 'Cinturones y billeteras', lentes: 'Lentes y relojes',
    limpieza: 'Limpieza facial', tratamiento: 'Tratamiento facial', solar: 'Protección solar',
    mascarillas: 'Mascarillas', corporal: 'Cuidado corporal',
    labial: 'Labial', base: 'Base y corrector', ojos: 'Ojos', rubor: 'Rubor e iluminador',
    unas: 'Uñas', kits: 'Kits y paletas'
};

const slug = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '').toUpperCase().slice(0, 6);

const cat3 = (cat) => ({ ropa: 'ROP', calzado: 'CAL', accesorios: 'ACC', skincare: 'SKN', maquillaje: 'MAQ' }[cat]);

/* Expande las variantes de un producto (producto cartesiano de sus ejes) */
function expandVariants(p, skuBase) {
    const axes = Object.entries(p.vars || {});
    if (!axes.length) {
        return [{ sku: skuBase, options: {}, delta: 0 }];
    }
    let combos = [{}];
    axes.forEach(([code, values]) => {
        const next = [];
        combos.forEach(c => values.forEach(v => next.push(Object.assign({}, c, { [code]: v }))));
        combos = next;
    });
    return combos.map(opts => {
        const suffix = Object.values(opts).map(v => slug(v)).join('-');
        return { sku: `${skuBase}-${suffix}`, options: opts, delta: 0 };
    });
}

function buildSeed() {
    const rnd = mulberry32(20261123);
    const products = [];
    const movements = [];
    let mvId = 0;
    let ordSeq = 1040;

    SEED_PRODUCTS.forEach((p, i) => {
        const cat = DEPT_TO_CAT[p.dept];
        const id = 'p' + String(i + 1).padStart(2, '0');
        const skuBase = `${cat3(cat)}-${p.dept.slice(0, 3).toUpperCase()}-${String(i + 1).padStart(3, '0')}`;

        const variants = expandVariants(p, skuBase);
        const product = {
            id, sku: skuBase, name: p.name, marca: p.marca,
            category: cat, department: p.dept, audience: p.aud,
            style_tags: p.estilo || [], style_primary: p.primary || null,
            cost_price: p.cost, sale_price: p.price,
            condition: 'Nuevo',
            badge: (p.low ? 'Últimas unidades' : (p.boost > 8 ? 'Nuevo' : null)),
            description: `${p.name} — ${DEPT_LABEL[p.dept]}. ${p.marca}.`,
            pais_origen: 'China', active: true,
            attributes: p.attrs || {},
            variants: variants.map(v => ({ sku: v.sku, options: v.options, precio_delta: v.delta, active: true }))
        };
        products.push(product);

        /* --- Entrada inicial: stock de apertura por variante --- */
        const opening = {};
        variants.forEach(v => {
            const qty = p.base + Math.floor(rnd() * 5);
            opening[v.sku] = qty;
            movements.push({
                id: 'm' + (++mvId), date: daysAgo(52 + Math.floor(rnd() * 6)),
                type: 'entrada', reason: 'Carga inicial',
                productId: id, variantSku: v.sku, qty,
                unitCost: p.cost, ref: 'INV-INICIAL', note: 'Inventario de apertura'
            });
        });

        /* --- Ventas simuladas en los últimos 45 días --- */
        const soldByVariant = {};
        variants.forEach(v => { soldByVariant[v.sku] = 0; });

        const nSales = (p.boost || 4) + Math.floor(rnd() * 3);
        for (let s = 0; s < nSales; s++) {
            const v = variants[Math.floor(rnd() * variants.length)];
            // El tope sale del stock de apertura REAL de esta variante
            const disponible = opening[v.sku] - soldByVariant[v.sku];
            if (disponible <= 0) continue;
            const qty = Math.min(1 + Math.floor(rnd() * 3), disponible);
            const date = daysAgo(1 + Math.floor(rnd() * 44));
            const unit = finalPrice(p.price);

            movements.push({
                id: 'm' + (++mvId), date,
                type: 'salida', reason: 'Venta',
                productId: id, variantSku: v.sku, qty,
                unitCost: null, ref: 'ORD-' + (++ordSeq), note: ''
            });
            soldByVariant[v.sku] += qty;
        }

        /* --- Reabastecimiento para los productos que más rotan --- */
        if (p.boost && p.boost >= 8) {
            const v = variants[0];
            movements.push({
                id: 'm' + (++mvId), date: daysAgo(12),
                type: 'entrada', reason: 'Reabastecimiento',
                productId: id, variantSku: v.sku, qty: 12,
                unitCost: p.cost, ref: 'OC-' + (8000 + i), note: 'Reposición de temporada'
            });
            movements.push({
                id: 'm' + (++mvId), date: daysAgo(6),
                type: 'entrada', reason: 'Reabastecimiento',
                productId: id, variantSku: v.sku, qty: 8,
                unitCost: p.cost, ref: 'OC-' + (8100 + i), note: ''
            });
        }

        /* --- Productos de baja rotación: ajuste por merma --- */
        if (p.low) {
            const vsku = variants[0].sku;
            if (opening[vsku] - soldByVariant[vsku] > 0) {
                movements.push({
                    id: 'm' + (++mvId), date: daysAgo(9),
                    type: 'salida', reason: 'Merma',
                    productId: id, variantSku: vsku, qty: 1,
                    unitCost: null, ref: 'AJ-' + (300 + i), note: 'Unidad dañada en bodega'
                });
            }
        }
    });

    /* --- Una devolución para que el historial tenga los 4 tipos --- */
    const devol = products.find(p => p.department === 'labial');
    if (devol) {
        movements.push({
            id: 'm' + (++mvId), date: daysAgo(4),
            type: 'entrada', reason: 'Devolución',
            productId: devol.id, variantSku: devol.variants[0].sku, qty: 1,
            unitCost: devol.cost_price, ref: 'ORD-1102', note: 'Cliente cambió de tono'
        });
    }

    movements.sort((a, b) => b.date.localeCompare(a.date));

    return { products, movements, nextMv: mvId + 1, nextOrd: ordSeq + 1, createdAt: new Date().toISOString() };
}

/* ============================================================
   SEMILLA DE PEDIDOS
   Pedidos repartidos en todos los estados del flujo, con entrega
   a agencia y física, para poder recorrer el proceso completo.
   ============================================================ */
const NOMBRES = [
    'María José Rivera', 'Carlos Ernesto Mejía', 'Ana Lucía Portillo', 'José Antonio Flores',
    'Gabriela Sofía Rivas', 'Luis Fernando Chávez', 'Karla Patricia Gómez', 'Roberto Enrique Ayala',
    'Andrea Beatriz Núñez', 'Miguel Ángel Hernández', 'Rosa Elena Martínez', 'Diego Alejandro Cruz',
    'Sofía Margarita López', 'Óscar Armando Ramírez', 'Valeria Nicole Escobar', 'Wilmer Josué Aguilar',
    'Fátima Alejandra Reyes', 'Mauricio Alexander Tobar', 'Cristina Isabel Molina', 'Sergio Antonio Fuentes'
];

/* Apellidos para armar clientes nuevos: sin esto, todos los compradores
   ya existían y la métrica "nuevos vs recurrentes" siempre daría cero. */
const APELLIDOS = ['Villatoro', 'Cañas', 'Bonilla', 'Lemus', 'Guzmán', 'Alvarenga',
                   'Zelaya', 'Quijano', 'Mendoza', 'Alas', 'Barahona', 'Interiano'];
const CIUDADES = [
    { ciudad: 'San Salvador', depto: 'San Salvador' },
    { ciudad: 'Santa Ana', depto: 'Santa Ana' },
    { ciudad: 'San Miguel', depto: 'San Miguel' },
    { ciudad: 'Soyapango', depto: 'San Salvador' },
    { ciudad: 'Sonsonate', depto: 'Sonsonate' },
    { ciudad: 'La Libertad', depto: 'La Libertad' },
    { ciudad: 'Usulután', depto: 'Usulután' },
    { ciudad: 'Ahuachapán', depto: 'Ahuachapán' }
];
const AGENCIAS = ['Cargo Trans Express', 'Envía SV', 'Turbus Cargo', 'Vargas Express'];

/* Deterministic pseudo-aleatorio para que la semilla sea estable */
function seeded(seed) {
    let s = seed;
    return () => {
        s = (s * 1103515245 + 12345) % 2147483648;
        return s / 2147483648;
    };
}

function buildOrderSeed(products) {
    const rnd = seeded(20261124);
    const pick = arr => arr[Math.floor(rnd() * arr.length)];
    const pickInt = (min, max) => min + Math.floor(rnd() * (max - min + 1));
    const pool = products.filter(p => p.variants.length > 0);

    /* Patrón de DEMANDA: cuándo compra la gente, no cuándo se entrega.
       La compra es online, así que el día de la semana importa por sí solo. */
    const PESO_DIA = { 0: 1.20, 1: 0.85, 2: 1.55, 3: 1.25, 4: 0.80, 5: 1.05, 6: 1.45 };
    const PESO_SEM = { 1: 0.85, 2: 1.60, 3: 1.15, 4: 1.00, 5: 0.65 };

    const MOTIVOS = [
        { motivo: 'se_arrepintio', quien: 'cliente' },
        { motivo: 'no_contesto', quien: 'cliente' },
        { motivo: 'direccion_mala', quien: 'cliente' },
        { motivo: 'sin_stock', quien: 'negocio' },
        { motivo: 'pago_rechazado', quien: 'negocio' },
        { motivo: 'duplicado', quien: 'cliente' }
    ];

    const orders = [];
    let seq = 1040;
    let unicos = 0;

    /* 45% caras nuevas, el resto clientes que ya compraron alguna vez */
    function nombreCliente() {
        if (rnd() < 0.45) {
            unicos++;
            return NOMBRES[unicos % NOMBRES.length] + ' ' + APELLIDOS[Math.floor(unicos / NOMBRES.length) % APELLIDOS.length];
        }
        return NOMBRES[Math.floor(rnd() * NOMBRES.length)];
    }

    function armarItem() {
        const prod = pick(pool);
        const v = pick(prod.variants);
        return {
            productId: prod.id,
            variantSku: v.sku,
            name: prod.name,
            variant: Store.variantLabel ? Store.variantLabel(prod, v) : '',
            sku: prod.sku,
            qty: 1,
            unit_price: prod.sale_price,
            unit_final: finalPrice(prod.sale_price),
            unit_cost: Number(prod.cost_price) || 0,
            icon: CAT_ICON[prod.category],
            category: prod.category
        };
    }

    for (let atras = 150; atras >= 0; atras--) {
        const dia = new Date();
        dia.setHours(0, 0, 0, 0);
        dia.setDate(dia.getDate() - atras);
        const sem = Math.min(5, Math.ceil(dia.getDate() / 7));
        const peso = PESO_DIA[dia.getDay()] * (PESO_SEM[sem] || 1);
        const n = rnd() < peso * 0.78 ? (rnd() < 0.25 ? 2 : 1) : 0;

        for (let k = 0; k < n; k++) {
            const items = [];
            const nItems = rnd() < 0.72 ? 1 : 2;
            const usados = [];
            for (let j = 0; j < nItems; j++) {
                let it, guard = 0;
                do { it = armarItem(); guard++; } while (usados.indexOf(it.variantSku) !== -1 && guard < 25);
                usados.push(it.variantSku);
                items.push(it);
            }

            const loc = pick(CIUDADES);
            const metodoPago = rnd() < 0.46 ? 'wompi' : (rnd() < 0.70 ? 'efectivo' : 'transferencia');
            const canal = rnd() < 0.62 ? 'punto' : (rnd() < 0.62 ? 'agencia' : 'domicilio');
            const envio = canal === 'domicilio' ? 3 : (canal === 'agencia' ? 1 : 0);
            const subtotal = Math.round(arr(items).reduce((a, i) => a + i.unit_final * i.qty, 0) * 100) / 100;
            const total = Math.round((subtotal + envio) * 100) / 100;

            const created = new Date(dia);
            created.setHours(pickInt(9, 21), pickInt(0, 59), 0, 0);

            /* Los últimos días siguen en marcha; lo viejo ya se entregó */
            let estado = 'entregado';
            if (atras <= 9) {
                const bolsa = atras <= 2 ? ['nuevo', 'nuevo', 'preparacion', 'preparacion', 'listo']
                    : atras <= 5 ? ['preparacion', 'listo', 'listo', 'salio']
                    : ['listo', 'salio', 'entregado', 'entregado'];
                estado = pick(bolsa);
            }

            let cancel = null;
            if (estado !== 'salio' && rnd() < 0.10) {
                cancel = pick(MOTIVOS);
                estado = 'cancelado';
            }

            /* Historial coherente hasta el estado alcanzado */
            const pasos = [];
            const idxFinal = ORDER_STATES.indexOf(estado === 'cancelado' ? 'listo' : estado);
            for (let i = 0; i <= idxFinal; i++) pasos.push(ORDER_STATES[i]);
            const history = [];
            let cursor = new Date(created);
            pasos.forEach((st, i) => {
                if (i === 0) return;
                cursor = new Date(cursor.getTime() + pickInt(2, 12) * 3600000);
                if (cursor > new Date()) cursor = new Date(Date.now() - 1800000);
                history.push({ date: cursor.toISOString(), from: pasos[i - 1], to: st, user: 'Administrador', note: '' });
            });
            if (cancel) {
                const etapa = pick(['nuevo', 'preparacion', 'listo']);
                history.push({
                    date: new Date(cursor.getTime() + pickInt(1, 20) * 3600000).toISOString(),
                    from: etapa, to: 'cancelado', user: 'Administrador',
                    note: cancel.motivo
                });
            }

            const entregado = estado === 'entregado';
            const delivered_at = entregado
                ? (history.filter(h => h.to === 'entregado').pop() || {}).date || created.toISOString()
                : null;

            /* Un pago rechazado nunca se cobró: no hay nada que devolver */
            const rechazado = !!(cancel && cancel.motivo === 'pago_rechazado');
            const reembolsado = !!(cancel && metodoPago === 'wompi' && !rechazado && rnd() < 0.55);

            orders.push({
                id: 'ord-' + (seq + orders.length),
                reference: 'PEDIDO-BM-' + String(seq + orders.length).padStart(5, '0'),
                customer_name: nombreCliente(),
                customer_phone: '7' + pickInt(1000000, 9999999),
                customer_address: canal === 'domicilio'
                    ? pick(['Col. Escalón', 'Barrio San Miguelito', 'Res. Altos de la Cima', 'Col. Layco', 'Urb. Lomas de San Francisco']) + ' #' + pickInt(1, 40) + '-' + pick(['A', 'B', 'C'])
                    : (canal === 'agencia' ? 'Agencia C807' : 'Punto Baratuss'),
                customer_city: loc.ciudad,
                customer_dept: loc.depto,
                delivery_type: canal === 'punto' ? 'retiro' : (canal === 'agencia' ? 'agencia' : 'domicilio'),
                delivery_fee: envio,
                agency: canal === 'agencia' ? 'Agencia C807' : null,
                entrega_tipo: canal === 'punto' ? null : (canal === 'agencia' ? 'agencia' : 'fisica'),
                channel: canal,
                payment_method: metodoPago,
                payment_status: rechazado ? 'rechazado'
                    : metodoPago === 'wompi' ? 'aprobado' : (entregado ? 'pagado' : 'pendiente'),
                items,
                discount: 0,
                subtotal,
                total,
                state: estado,
                cancel_motivo: cancel ? cancel.motivo : null,
                cancel_quien: cancel ? cancel.quien : null,
                cancel_etapa: cancel ? (history[history.length - 1] || {}).from : null,
                /* La mitad de las cancelaciones con tarjeta ya devolvieron la plata */
                refund_date: reembolsado ? new Date(new Date(cursor).getTime() + 2 * 86400000).toISOString() : null,
                refund_method: reembolsado ? 'wompi' : null,
                refund_amount: reembolsado ? total : null,
                refund_by: reembolsado ? 'Administrador' : null,
                history,
                note: '',
                created_at: created.toISOString(),
                updated_at: created.toISOString(),
                delivered_at,
                delivered_via: entregado ? (canal === 'punto' ? 'escaneo' : 'api-c807') : null,
                seed_v2: true
            });
        }
    }

    /* ---------- Canal, código público y parada ----------
       'punto'     → lo entrega Baratuss en una parada (escaneo)
       'agencia'   → el cliente retira en una agencia de C807
       'domicilio' → C807 lo lleva a la casa                        */
    const rndTok = mulberry32(90210);
    const stops = buildStopSeed();
    let stopTurn = 0;

    orders.forEach(o => {
        o.channel = o.entrega_tipo === 'agencia' ? 'agencia'
            : o.delivery_type === 'domicilio' ? 'domicilio'
            : 'punto';

        /* El código del paquete se crea al embalar, no al vender:
           un pedido sin embalar no tiene etiqueta. */
        const sinEmbalar = o.state === 'nuevo' || o.state === 'preparacion';
        o.token = sinEmbalar ? null : makeToken(rndTok);

        if (sinEmbalar) {
            o.packed_at = null;
            o.label_prints = 0;
        } else {
            o.packed_at = o.created_at;
            o.label_prints = 1;
        }

        o.stop_id = null;
        o.slot = null;
        o.agency_guide = o.channel === 'agencia'
            ? 'C807-' + (70000 + Number(o.id.split('-')[1]))
            : null;

        if (o.state === 'entregado') {
            const last = o.history[o.history.length - 1];
            o.delivered_at = last ? last.date : o.created_at;
            o.delivered_via = o.channel === 'punto' ? 'escaneo' : 'api-c807';
        } else {
            o.delivered_at = null;
            o.delivered_via = null;
        }

        /* Los que se entregan en mano necesitan turno en una parada.
           Se reparten entre paradas para que el panel tenga variedad. */
        if (o.channel === 'punto' && (o.state === 'listo' || o.state === 'salio')) {
            for (let k = 0; k < stops.length; k++) {
                const cand = stops[(stopTurn + k) % stops.length];
                if (!cand.blocks.some(b => b.used < b.cap)) continue;
                const block = cand.blocks.find(b => b.used < b.cap);
                block.used++;
                o.stop_id = cand.id;
                o.slot = block.time;
                stopTurn = (stopTurn + k + 1) % stops.length;
                break;
            }
        }
    });

    SEED_STOPS = stops;

    return orders.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
}

/* Devoluciones sobre pedidos ya entregados: pieza que vuelve */
function buildDevolucionSeed(orders) {
    const rnd = seeded(77123);
    const pick = arr => arr[Math.floor(rnd() * arr.length)];
    const MOTIVOS = ['no_le_quedo', 'no_le_gusto', 'llego_danado', 'otro_producto'];
    const DESTINOS = ['stock', 'liquidacion', 'merma'];
    const RESOL = ['reembolso', 'credito', 'cambio'];

    const entregados = orders.filter(o => o.state === 'entregado' && !o.seed_devuelto);
    const devs = [];
    let n = 1;

    entregados.forEach(o => {
        if (rnd() > 0.11) return;
        o.seed_devuelto = true;
        const motivo = pick(MOTIVOS);
        const base = new Date(o.delivered_at || o.created_at);
        base.setDate(base.getDate() + 2 + Math.floor(rnd() * 4));
        if (base > new Date()) return;
        devs.push({
            id: 'dev-' + (9000 + n++),
            pedido_id: o.id,
            referencia: o.reference,
            cliente: o.customer_name,
            sku: (o.items[0] || {}).sku || '',
            nombre: (o.items[0] || {}).name || '',
            qty: 1,
            motivo,
            destino: pick(DESTINOS),
            resolucion: pick(RESOL),
            monto: Number(o.total) || 0,
            estado: 'resuelta',
            fecha: base.toISOString(),
            nota: '',
            seed_v2: true
        });
    });
    return devs;
}




/* ============================================================
   API DEL STORE
   ============================================================ */
/* 🛟 Nunca llamar .reduce/.filter sobre algo que puede venir vacío o faltante */
function arr(x) { return Array.isArray(x) ? x : []; }

const Store = {
    data: null,

    init() {
        try {
            const raw = localStorage.getItem(STORE_KEY);
            if (raw) {
                this.data = JSON.parse(raw);
                if (!this.data.products || !this.data.movements) throw new Error('formato');
                this.migrarTipos();
                return false;
            }
        } catch (e) { /* se reconstruye */ }
        this.data = buildSeed();
        this.migrarTipos();
        this.save();
        return true;
    },

    save() {
        try { localStorage.setItem(STORE_KEY, JSON.stringify(this.data)); } catch (e) {}
    },

    reset() {
        localStorage.removeItem(STORE_KEY);
        this.data = buildSeed();
        this.save();
    },

    /* ============================================================
       MODO REAL — el panel leyendo Supabase
       ------------------------------------------------------------
       `hydrate()` reemplaza los datos de la muestra por los reales.
       NO escribe en la base: solo carga. Las escrituras siguen en
       localStorage hasta que se habiliten operación por operación.
       ============================================================ */
    modo: 'muestra',

    hydrate(datos) {
        this.modo = 'real';
        this.data.products = datos.products || [];
        this.data.movements = datos.movements || [];
        this.orders = datos.orders || [];
        this.stops = datos.stops || [];
        this.contingencias = datos.contingencias || [];
        this.cupones = datos.cupones || [];
        this.reembolsos = datos.reembolsos || [];
        this.proveedores = datos.proveedores || [];
        this.usuarios = datos.usuarios || [];
        this.configReal = datos.config || {};
        this.ventasTabla = datos.ventasTabla || [];
        this._hidratadoEn = new Date().toISOString();

        /* Guardar copia local para que las vistas no dependan de la red */
        try {
            this.saveData(true);
            this.saveOrders(true);
            if (this.saveContingencias) this.saveContingencias(true);
            if (this.saveStops) this.saveStops(true);
        } catch (e) { }
        return true;
    },

    esReal() { return this.modo === 'real'; },

    /* Empuja un cambio a Supabase cuando el panel trabaja con datos reales.
       Si falla, se avisa: nunca se dice "guardado" sin confirmación del servidor. */
    _empujarReal(fn, aviso) {
        if (typeof REAL === 'undefined') return;
        /* En modo muestra el cambio NO llega a la base: se avisa, no se calla. */
        if (this.modo !== 'real') {
            if (typeof toast === 'function') {
                toast('⚠ Estás en MODO MUESTRA: «' + (aviso || 'cambio') + '» NO se guardó. Pasá a Real y repetilo.', true);
            }
            return;
        }
        Promise.resolve().then(fn)
            .then(() => { if (typeof toast === 'function') toast('✓ Guardado en Supabase' + (aviso ? ' · ' + aviso : '')); })
            .catch(e => {
                console.error('[Supabase]', e);
                if (typeof toast === 'function') toast('⚠ No se guardó en Supabase: ' + e.message, true);
            });
    },

    products() { return this.data.products; },

    product(id) { return this.data.products.find(p => p.id === id); },

    productBySku(sku) { return this.data.products.find(p => p.sku === sku); },

    variant(productId, variantSku) {
        const p = this.product(productId);
        if (!p) return null;
        return p.variants.find(v => v.sku === variantSku) || null;
    },

    allVariants() {
        const out = [];
        this.data.products.forEach(p => p.variants.forEach(v => out.push({ product: p, variant: v })));
        return out;
    },

    /* Stock calculado desde los movimientos */
    stockOf(variantSku) {
        let n = 0;
        this.data.movements.forEach(m => {
            if (m.variantSku !== variantSku) return;
            n += (m.type === 'entrada' ? 1 : -1) * m.qty;
        });
        return n;
    },

    stockProduct(productId) {
        const p = this.product(productId);
        if (!p) return 0;
        return arr(p.variants).reduce((a, v) => a + this.stockOf(v.sku), 0);
    },

    soldQty(productId, sinceDays) {
        const limit = sinceDays ? Date.now() - sinceDays * DAY : 0;
        let n = 0;
        this.data.movements.forEach(m => {
            if (m.productId !== productId || m.reason !== 'Venta') return;
            if (sinceDays && new Date(m.date).getTime() < limit) return;
            n += m.qty;
        });
        return n;
    },

    revenue(productId, sinceDays) {
        const limit = sinceDays ? Date.now() - sinceDays * DAY : 0;
        let n = 0;
        this.data.movements.forEach(m => {
            if (m.productId !== productId || m.reason !== 'Venta') return;
            if (sinceDays && new Date(m.date).getTime() < limit) return;
            const p = this.product(productId);
            n += m.qty * p.sale_price;   // ingreso base, sin IVA ni comisión
        });
        return n;
    },

    /* Ventas totales por día (para el gráfico) */
    salesByDay(days) {
        const out = [];
        const today = Date.now();
        for (let i = days - 1; i >= 0; i--) {
            const dayStart = new Date(today - i * DAY);
            dayStart.setHours(0, 0, 0, 0);
            const dayEnd = new Date(dayStart.getTime() + DAY);
            let units = 0, amount = 0;
            this.data.movements.forEach(m => {
                if (m.reason !== 'Venta') return;
                const t = new Date(m.date).getTime();
                if (t >= dayStart.getTime() && t < dayEnd.getTime()) {
                    units += m.qty;
                    amount += m.qty * this.product(m.productId).sale_price;
                }
            });
            out.push({ date: dayStart, units, amount });
        }
        return out;
    },

    bestSellers(days, limit) {
        const rows = this.data.products.map(p => ({
            product: p,
            units: this.soldQty(p.id, days),
            revenue: this.revenue(p.id, days),
            stock: this.stockProduct(p.id)
        })).filter(r => r.units > 0);
        rows.sort((a, b) => b.units - a.units || b.revenue - a.revenue);
        return limit ? rows.slice(0, limit) : rows;
    },

    /* ============================================================
       PIEZA ÚNICA vs LOTE
       ------------------------------------------------------------
       Una pieza única nunca "se está acabando": cuando se vende, se
       vendió. Solo los lotes entran a las alertas de stock.
       ============================================================ */
    migrarTipos() {
        let cambio = false;
        (this.data.products || []).forEach(p => {
            if (p.tipo) return;
            const maxStock = (p.variants || []).reduce((m, v) => Math.max(m, this.stockOf(v.sku)), 0);
            p.tipo = maxStock > 1 ? 'lote' : 'unico';
            if (p.punto_reposicion == null) p.punto_reposicion = 2;
            cambio = true;
        });
        if (cambio) this.save();
        return cambio;
    },

    /* Solo lotes: agotados y por debajo del punto de reposición */
    alertasStock() {
        const out = [];
        (this.data.products || []).forEach(p => {
            if ((p.tipo || 'unico') !== 'lote') return;
            (p.variants || []).forEach(v => {
                const st = this.stockOf(v.sku);
                const min = Number(p.punto_reposicion == null ? 2 : p.punto_reposicion);
                if (st > min) return;
                out.push({ p, v, st, min, nivel: st === 0 ? 'agotado' : 'bajo' });
            });
        });
        return out.sort((a, b) => a.st - b.st);
    },

    /* Meta de ventas: inventada a mano, guardada aparte */
    metaVentas() {
        try { return Number(localStorage.getItem('muestra_meta_v1')) || 0; } catch (e) { return 0; }
    },
    setMetaVentas(n) {
        const v = Math.max(0, Number(n) || 0);
        try { localStorage.setItem('muestra_meta_v1', String(v)); } catch (e) { }
        if (typeof Sync !== 'undefined') Sync.empujar();
        return v;
    },

    pausarProducto(id, pausar) {
        if (!this.can('product.edit')) return { ok: false, error: 'Solo un administrador puede pausar productos' };
        const p = (this.data.products || []).find(x => x.id === id);
        if (!p) return { ok: false, error: 'Producto no encontrado' };
        p.active = !pausar;
        this.save();
        this._empujarReal(() => REAL.guardarProducto(p), pausar ? 'pausado' : 'activo');
        return { ok: true, product: p };
    },

    kpis() {
        const products = this.data.products;
        let units = 0, capital = 0, retail = 0, agotados = 0, bajos = 0, variantes = 0;
        products.forEach(p => {
            p.variants.forEach(v => {
                const st = this.stockOf(v.sku);
                variantes++;
                units += st;
                capital += st * p.cost_price;
                /* En modo real `sale_price` YA es el precio final de la tienda:
                   aplicarle la fórmula ×1.16955 inflaría el valor del inventario. */
                retail += st * (this.modo === 'real' ? (Number(p.sale_price) || 0) : finalPrice(p.sale_price));
                if (st === 0) agotados++;
                else if (st <= 2) bajos++;
            });
        });
        const monthSales = this.bestSellers(30).reduce((a, r) => a + r.revenue, 0);
        const monthUnits = this.bestSellers(30).reduce((a, r) => a + r.units, 0);
        return { productos: products.length, variantes, units, capital, retail, agotados, bajos, monthSales, monthUnits };
    },

    /* Precio de costo de una variante (para congelarlo en la línea) */
    costoDeSku(sku) {
        for (const p of (this.data.products || [])) {
            if (p.sku === sku) return Number(p.cost_price) || 0;
            const v = (p.variants || []).find(x => x.sku === sku);
            if (v) return Number(p.cost_price) || 0;
        }
        return 0;
    },

    /* La línea guarda el costo del día que se vendió: si mañana sube el
       costo, la ganancia de los meses pasados NO cambia sola. */
    itemsConCosto(items) {
        return (items || []).map(it => Object.assign({}, it, {
            unit_cost: it.unit_cost != null ? Number(it.unit_cost) : this.costoDeSku(it.sku)
        }));
    },

    /* Registrar movimiento (entrada / salida) */
    addMovement({ productId, variantSku, type, qty, reason, unitCost, note, ref }) {
        const p = this.product(productId);
        if (!p) return { ok: false, error: 'Producto no encontrado' };
        const v = p.variants.find(x => x.sku === variantSku);
        if (!v) return { ok: false, error: 'Variante no encontrada' };

        const n = Number(qty);
        if (!(n > 0) || !Number.isInteger(n)) return { ok: false, error: 'La cantidad debe ser un entero mayor a 0' };

        if (type === 'salida') {
            const actual = this.stockOf(variantSku);
            if (n > actual) return { ok: false, error: `Solo hay ${actual} unidades disponibles en esta variante` };
        }

        const mv = {
            id: 'm' + (this.data.nextMv++),
            date: new Date().toISOString(),
            type, reason: reason || (type === 'entrada' ? 'Entrada manual' : 'Salida manual'),
            productId, variantSku, qty: n,
            unitCost: type === 'entrada' ? Number(unitCost || p.cost_price) : null,
            ref: ref || (type === 'entrada' ? 'OC-MANUAL' : 'AJ-MANUAL'),
            note: note || ''
        };
        this.data.movements.unshift(mv);
        this.save();
        this._empujarReal(() => REAL.guardarMovimiento(p, mv), 'stock ' + this.stockOf(variantSku));
        return { ok: true, movement: mv, stock: this.stockOf(variantSku) };
    },

    /* ---------- SESIÓN Y PERMISOS (simulados) ----------
       En producción el rol NO se decide en el navegador: viaja en el JWT de
       Supabase Auth y lo validan RLS + la Edge Function. Aquí se simula para
       poder demostrar la restricción dentro de la consola. */
    ROLES: {
        admin:    { label: 'Administrador', can: ['product.edit', 'product.delete', 'movement.create', 'order.advance'] },
        vendedor: { label: 'Vendedor',      can: ['movement.create'] }
    },

    session: { user: 'admin', name: 'Administrador', role: 'admin' },

    initSession() {
        try {
            const raw = localStorage.getItem(SESSION_KEY);
            if (raw) this.session = JSON.parse(raw);
        } catch (e) { /* usa la sesión por defecto */ }
        this.saveSession();
    },

    saveSession() {
        try { localStorage.setItem(SESSION_KEY, JSON.stringify(this.session)); } catch (e) {}
    },

    setRole(role) {
        if (!this.ROLES[role]) return false;
        this.session.role = role;
        this.session.name = this.ROLES[role].label;
        this.saveSession();
        return true;
    },

    can(action) {
        const r = this.ROLES[this.session && this.session.role];
        return !!r && r.can.indexOf(action) !== -1;
    },

    /* ---------- EDICIÓN DE FICHA ---------- */
    updateProduct(id, patch) {
        const p = this.product(id);
        if (!p) return { ok: false, error: 'Producto no encontrado' };
        if (!this.can('product.edit')) return { ok: false, error: 'Tu rol no permite editar productos' };

        if (!String(patch.name || '').trim()) return { ok: false, error: 'El nombre es obligatorio' };
        const cost = Number(patch.cost_price);
        const price = Number(patch.sale_price);
        if (!(cost >= 0)) return { ok: false, error: 'El costo debe ser un número mayor o igual a 0' };
        if (!(price > 0)) return { ok: false, error: 'El precio debe ser mayor a 0' };
        if (price < cost) return { ok: false, error: 'El precio no puede ser menor al costo' };

        Object.assign(p, {
            name: String(patch.name).trim(),
            marca: String(patch.marca || '').trim(),
            category: patch.category || p.category,
            department: patch.department || p.department,
            audience: patch.audience || p.audience,
            style_tags: Array.isArray(patch.style_tags) ? patch.style_tags : [],
            style_primary: patch.style_primary || null,
            condition: patch.condition || p.condition,
            badge: patch.badge === undefined ? p.badge : patch.badge,
            cost_price: cost,
            sale_price: price,
            description: patch.description === undefined ? p.description : patch.description,
            attributes: patch.attributes || p.attributes,
            active: patch.active !== false
        });
        this.save();
        this._empujarReal(() => REAL.guardarProducto(p), esc(p.name));
        return { ok: true, product: p };
    },

    /* Ajustar stock crea un movimiento con la diferencia (no pisa el stock) */
    adjustStock(productId, variantSku, newQty) {
        if (!this.can('product.edit')) return { ok: false, error: 'Tu rol no permite editar inventario' };
        const actual = this.stockOf(variantSku);
        const target = Math.round(Number(newQty));
        if (!Number.isFinite(target) || target < 0) return { ok: false, error: 'El stock debe ser un entero mayor o igual a 0' };
        const diff = target - actual;
        if (diff === 0) return { ok: true, changed: false };
        return this.addMovement({
            productId, variantSku,
            type: diff > 0 ? 'entrada' : 'salida',
            qty: Math.abs(diff),
            reason: 'Ajuste de inventario',
            ref: 'AJ-EDICION',
            note: `Ajuste desde la ficha: ${actual} → ${target}`
        });
    },

    /* Elimina producto + variantes + historial. IRREVERSIBLE. */
    deleteProduct(id) {
        if (!this.can('product.delete')) return { ok: false, error: 'Solo un administrador puede eliminar productos' };
        const p = this.product(id);
        if (!p) return { ok: false, error: 'Producto no encontrado' };

        /* Con datos reales NO se borra: se pausa. El inventario y las fotos
           son la fuente de verdad y no se destruyen desde el panel. */
        if (this.modo === 'real') {
            const r = this.pausarProducto(id, true);
            return { ok: r.ok, pausado: true, removed: { sku: p.sku }, aviso: 'En modo real el producto se pausa; no se borra de la base.' };
        }

        const removed = {
            name: p.name,
            sku: p.sku,
            variants: p.variants.length,
            units: this.stockProduct(id),
            movements: this.data.movements.filter(m => m.productId === id).length
        };
        this.data.products = this.data.products.filter(x => x.id !== id);
        this.data.movements = this.data.movements.filter(m => m.productId !== id);
        this.save();
        return { ok: true, removed };
    },

    movements({ type, productId, days } = {}) {
        let list = [...this.data.movements];
        if (type) list = list.filter(m => m.type === type);
        if (productId) list = list.filter(m => m.productId === productId);
        if (days) {
            const limit = Date.now() - days * DAY;
            list = list.filter(m => new Date(m.date).getTime() >= limit);
        }
        return list.sort((a, b) => b.date.localeCompare(a.date));
    },

    variantLabel(product, variant) {
        const vals = Object.values(variant.options || {});
        return vals.length ? vals.join(' / ') : 'Única presentación';
    },

    /* ============================================================
       PEDIDOS
       ============================================================ */
    orders: [],

    initOrders() {
        try {
            const raw = localStorage.getItem(ORDERS_KEY);
            if (raw) {
                this.orders = JSON.parse(raw);
                if (!Array.isArray(this.orders)) throw new Error('formato');
                /* Los datos viejos no tienen costo congelado ni 150 días
                   de historia: se rehacen para que el análisis tenga de
                   dónde leer. Si ya son de la semilla nueva, se respetan. */
                if (!this.orders.some(o => o.seed_v2)) throw new Error('semilla vieja');
                this.initStops();
                this.refreshStops();
                this.initDevoluciones();
                return false;
            }
        } catch (e) { /* se reconstruye */ }
        this.orders = buildOrderSeed(this.data.products);
        this.saveOrders();
        this.initStops();
        this.refreshStops();
        this.initDevoluciones();
        return true;
    },

    saveOrders(silencioso) {
        try { localStorage.setItem(ORDERS_KEY, JSON.stringify(this.orders)); } catch (e) { }
        if (!silencioso && typeof Sync !== 'undefined') Sync.empujar();
    },

    resetOrders() {
        localStorage.removeItem(ORDERS_KEY);
        localStorage.removeItem(STOPS_KEY);
        localStorage.removeItem(DEVOL_KEY);
        this.orders = buildOrderSeed(this.data.products);
        this.saveOrders();
        this.initStops();
        this.refreshStops();
    },

    order(id) { return this.orders.find(o => o.id === id) || null; },

    /* Pedidos filtrados por estado, entrega o texto */
    orderList({ state, delivery, q, cat } = {}) {
        let list = [...this.orders];
        if (state) list = list.filter(o => o.state === state);
        if (delivery) list = list.filter(o => o.delivery_type === delivery);
        /* Un pedido puede tener dos categorías: el filtro deja pasar el
           pedido si CONTIENE esa categoría. No lo duplica. */
        if (cat) list = list.filter(o => (o.items || []).some(i => i.category === cat));
        if (q) {
            const s = q.toLowerCase().trim();
            list = list.filter(o =>
                o.reference.toLowerCase().includes(s) ||
                (o.customer_name || '').toLowerCase().includes(s) ||
                (o.customer_phone || '').includes(s) ||
                o.items.some(i => i.name.toLowerCase().includes(s)));
        }
        return list.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    },

    /* Cantidad de pedidos por estado (para las tarjetas del tablero) */
    orderCounts() {
        const out = {};
        Object.keys(ORDER_STATE_META).forEach(k => { out[k] = 0; });
        this.orders.forEach(o => { out[o.state] = (out[o.state] || 0) + 1; });
        out.todos = this.orders.length;
        return out;
    },

    orderTotals() {
        const activos = this.orders.filter(o => ['nuevo', 'preparacion', 'listo', 'salio'].indexOf(o.state) !== -1);
        const entregados = this.orders.filter(o => o.state === 'entregado');
        return {
            activos: activos.length,
            montoActivo: activos.reduce((a, o) => a + o.total, 0),
            entregados: entregados.length,
            montoEntregado: entregados.reduce((a, o) => a + o.total, 0)
        };
    },

    /* ¿A dónde puede ir este pedido? */
    orderNext(order) {
        if (!order) return null;
        return ORDER_NEXT[order.state] || null;
    },

    /* Estados a los que se puede volver (corregir un error) */
    orderPrevious(order) {
        const i = ORDER_STATES.indexOf(order.state);
        if (i <= 0) return null;
        const prev = ORDER_STATES[i - 1];
        return { to: prev, meta: ORDER_STATE_META[prev] };
    },

    /* Avanzar / retroceder estado. Solo administrador. */
    advanceOrder(id, { to, delivery_type, note, origen } = {}) {
        if (!this.can('order.advance')) {
            return { ok: false, error: 'Solo un administrador puede cambiar el estado de un pedido' };
        }
        const o = this.order(id);
        if (!o) return { ok: false, error: 'Pedido no encontrado' };
        if (o.state === 'entregado' && !to) return { ok: false, error: 'El pedido ya fue entregado' };

        const destino = to || (ORDER_NEXT[o.state] && ORDER_NEXT[o.state].to);
        if (!destino) return { ok: false, error: 'Este pedido no tiene un siguiente estado' };
        if (!ORDER_STATE_META[destino]) return { ok: false, error: 'Estado inválido' };
        if (destino === o.state) return { ok: false, error: 'El pedido ya está en ese estado' };

        /* La entrega se confirma en el panel de Reparto (escaneo del paquete
           o confirmación en el punto). Si se pudiera cerrar también desde
           Pedidos, el reparto quedaría descuadrado. */
        if (destino === 'entregado' && origen !== 'reparto') {
            return { ok: false, error: 'La entrega se confirma en el panel de Reparto, no desde Pedidos' };
        }

        const anterior = o.state;
        o.state = destino;

        /* 'Sale a entrega' exige definir agencia o física */
        if (destino === 'salio' && delivery_type) {
            o.entrega_tipo = delivery_type;   // 'agencia' | 'fisica'
        }

        o.history = o.history || [];
        o.history.push({
            date: new Date().toISOString(),
            from: anterior,
            to: destino,
            user: this.session.name,
            note: note || ''
        });
        o.updated_at = new Date().toISOString();

        this.saveOrders();
        return { ok: true, order: o, from: anterior, to: destino };
    },

    /* Cancelar pedido (no forma parte del flujo; requiere admin) */
    /* Motivos cerrados: sin lista fija no se puede responder
       "por qué perdemos pedidos". */
    CANCEL_MOTIVOS: {
        se_arrepintio:  { label: 'El cliente se arrepintió', quien: 'cliente' },
        no_contesto:    { label: 'No contestó / no se pudo contactar', quien: 'cliente' },
        direccion_mala: { label: 'Dirección incorrecta', quien: 'cliente' },
        duplicado:      { label: 'Pedido duplicado', quien: 'cliente' },
        sin_stock:      { label: 'Sin stock', quien: 'negocio' },
        pago_rechazado: { label: 'Pago rechazado', quien: 'negocio' },
        contingencia:   { label: 'Contingencia (pieza dañada)', quien: 'negocio' },
        otro:           { label: 'Otro', quien: 'negocio' }
    },

    cancelOrder(id, opts) {
        if (!this.can('order.advance')) {
            return { ok: false, error: 'Solo un administrador puede cancelar pedidos' };
        }
        const o = this.order(id);
        if (!o) return { ok: false, error: 'Pedido no encontrado' };
        if (o.state === 'entregado') return { ok: false, error: 'Un pedido entregado no se cancela: se registra una devolución' };
        if (o.state === 'cancelado') return { ok: false, error: 'Ese pedido ya está cancelado' };
        if (o.state === 'salio') return { ok: false, error: 'El paquete ya salió a reparto: no se cancela, se devuelve' };

        const d = typeof opts === 'string' ? { motivo: opts } : (opts || {});
        const mot = this.CANCEL_MOTIVOS[d.motivo] ? d.motivo : 'otro';
        const quien = d.quien || this.CANCEL_MOTIVOS[mot].quien;

        o.history = o.history || [];
        o.history.push({
            date: new Date().toISOString(),
            from: o.state, to: 'cancelado',
            user: this.session.name,
            note: this.CANCEL_MOTIVOS[mot].label + (d.nota ? ' · ' + d.nota : '')
        });
        o.cancel_etapa = o.state;        // en qué punto del flujo murió
        o.cancel_motivo = mot;
        o.cancel_quien = quien;
        o.cancelled_at = new Date().toISOString();
        o.state = 'cancelado';
        o.updated_at = new Date().toISOString();
        this.saveOrders();
        return { ok: true, order: o };
    },

    /* ============================================================
       DEVOLUCIONES — el cliente ya recibió y quiere devolver
       Contingencia = el problema ocurre ANTES de entregar.
       Devolución   = ocurre DESPUÉS. Nunca las dos sobre el mismo pedido.
       ============================================================ */
    DEVOL_MOTIVOS: {
        no_le_quedo:   { label: 'No le quedó / talla equivocada' },
        no_le_gusto:   { label: 'No le gustó' },
        llego_danado:  { label: 'Llegó dañado' },
        otro_producto: { label: 'Llegó otro producto' },
        otro:          { label: 'Otro' }
    },
    DEVOL_DESTINOS: {
        stock:       'Vuelve a stock',
        liquidacion: 'A liquidación',
        merma:       'A merma'
    },
    DEVOL_RESOL: {
        reembolso: 'Reembolso al medio de pago',
        credito:   'Nota de crédito',
        cambio:    'Cambio por otra pieza'
    },

    /* REEMBOLSOS = devoluciones de DINERO de un pedido cancelado.
       No confundir con «Devoluciones de paquete» (tabla devoluciones_paquete). */
    reembolsos: [],

    initDevoluciones(forzar) {
        if (!forzar) {
            try {
                const raw = localStorage.getItem(DEVOL_KEY);
                if (raw) {
                    const d = JSON.parse(raw);
                    if (Array.isArray(d)) { this.reembolsos = d; return false; }
                }
            } catch (e) { /* se siembra */ }
        }
        this.reembolsos = buildDevolucionSeed(this.orders || []);
        this.saveDevoluciones();
        return true;
    },

    /* ---------- REEMBOLSO DE UNA CANCELACIÓN ----------
       Solo aplica a pedidos cobrados con tarjeta: si el cliente eligió
       efectivo o transferencia y nunca se le entregó, no pagó nada.
       El reembolso se REGISTRA (método, monto, fecha, quién), no se
       marca con un tilde: mañana hay que poder probar que la plata salió. */
    REFUND_METODOS: {
        wompi: 'Reverso por Wompi',
        transferencia: 'Transferencia bancaria',
        efectivo: 'Efectivo en tienda'
    },

    debeReembolso(o) {
        if (!o || o.state !== 'cancelado') return false;
        if (o.refund_date) return false;
        /* En envíos solo se cobra con tarjeta. Si no está aprobado, no hay plata. */
        return o.payment_method === 'wompi' && ['aprobado', 'pagado'].indexOf(o.payment_status) !== -1;
    },

    registrarReembolso(id, datos) {
        if (!this.can('order.advance')) return { ok: false, error: 'Solo un administrador registra reembolsos' };
        const o = this.order(id);
        if (!o) return { ok: false, error: 'Pedido no encontrado' };
        if (o.state !== 'cancelado') return { ok: false, error: 'Solo se reembolsa un pedido cancelado' };
        if (o.refund_date) return { ok: false, error: 'Ese pedido ya tiene reembolso registrado' };
        const d = datos || {};
        o.refund_date = new Date().toISOString();
        o.refund_method = this.REFUND_METODOS[d.metodo] ? d.metodo : 'wompi';
        o.refund_amount = d.monto != null ? Number(d.monto) : Number(o.total) || 0;
        o.refund_by = this.session.name;
        o.refund_note = d.nota || '';
        o.payment_status = 'reembolsado';
        this.saveOrders();
        return { ok: true, order: o };
    },

    cancelaciones() {
        const src = (this.orders || []).filter(o => o.state === 'cancelado');
        const pendientes = src.filter(o => this.debeReembolso(o));
        const resueltos = src.filter(o => !!o.refund_date);
        const sinDeuda = src.filter(o => !o.refund_date && !this.debeReembolso(o));
        return {
            todos: src,
            pendientes,
            resueltos,
            sinDeuda,
            montoPendiente: pendientes.reduce((a, o) => a + (Number(o.total) || 0), 0),
            montoDevuelto: resueltos.reduce((a, o) => a + (Number(o.refund_amount) || 0), 0)
        };
    },

    saveDevoluciones(silencioso) {
        try { localStorage.setItem(DEVOL_KEY, JSON.stringify(this.reembolsos)); } catch (e) {}
        if (!silencioso && typeof Sync !== 'undefined') Sync.empujar();
    },

    registrarDevolucion(pedidoId, datos) {
        if (!this.can('order.advance')) return { ok: false, error: 'Solo un administrador registra devoluciones' };
        const o = this.order(pedidoId);
        if (!o) return { ok: false, error: 'Pedido no encontrado' };
        if (o.state !== 'entregado') return { ok: false, error: 'Solo se devuelve un pedido entregado' };
        if ((this.reembolsos || []).some(d => d.pedido_id === o.id)) {
            return { ok: false, error: 'Ese pedido ya tiene una devolución registrada' };
        }
        const d = datos || {};
        const motivo = this.DEVOL_MOTIVOS[d.motivo] ? d.motivo : 'otro';
        const item = (o.items || [])[0] || {};
        const dev = {
            id: 'dev-' + (9000 + (this.reembolsos || []).length + 1),
            pedido_id: o.id,
            referencia: o.reference,
            cliente: o.customer_name,
            sku: d.sku || item.sku || '',
            nombre: d.nombre || item.name || '',
            qty: Number(d.qty) || 1,
            motivo,
            destino: this.DEVOL_DESTINOS[d.destino] ? d.destino : 'stock',
            resolucion: this.DEVOL_RESOL[d.resolucion] ? d.resolucion : 'credito',
            monto: d.monto != null ? Number(d.monto) : Number(o.total) || 0,
            estado: d.estado || 'solicitada',
            fecha: new Date().toISOString(),
            nota: d.nota || ''
        };
        this.reembolsos.push(dev);
        o.devolucion_id = dev.id;
        this.saveDevoluciones();
        this.saveOrders();
        return { ok: true, devolucion: dev };
    },

    /* ============================================================
       PARADAS, CUPOS Y ENTREGA EN PUNTO
       ============================================================ */
    stops: [],

    initStops() {
        try {
            const raw = localStorage.getItem(STOPS_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed) && parsed.length) {
                    /* Paradas viejas de las rutas fijas (Santa Ana, Soyapango…)
                       no pertenecen al modelo nuevo: se rehace la agenda. */
                    const raras = parsed.some(s => s.place && this.LUGARES.indexOf(s.place) === -1);
                    if (!raras) { this.stops = parsed; return false; }
                }
            }
        } catch (e) { /* se reconstruye */ }
        this.stops = SEED_STOPS || buildStopSeed();
        this.saveStops();
        return true;
    },

    saveStops(silencioso) {
        try { localStorage.setItem(STOPS_KEY, JSON.stringify(this.stops)); } catch (e) { }
        if (!silencioso && typeof Sync !== 'undefined') Sync.empujar();
    },

    resetStops() {
        localStorage.removeItem(STOPS_KEY);
        this.stops = SEED_STOPS || buildStopSeed();
        this.saveStops();
    },

    stop(id) { return (this.stops || []).find(s => s.id === id) || null; },

    /* ============================================================
       AGENDA DINÁMICA — el calendario lo llenan los clientes
       ------------------------------------------------------------
       Dos lugares: San Salvador y Merliot. Un turno (día + franja)
       nace SIN lugar; el primer cliente que elige lo define.
       El otro turno del mismo día sólo puede usar el lugar que
       quedó libre: no se puede estar en dos lugares a la vez.
       ============================================================ */
    LUGARES: ['San Salvador', 'Merliot', 'Casa Matriz'],

    PLANTILLA: {
        3: [{ turno: 'Matutino', from: '09:00', to: '11:30' },
            { turno: 'Diurno', from: '14:00', to: '16:00' },
            { turno: 'Nocturno', from: '19:00', to: '21:00' }],
        6: [{ turno: 'Matutino', from: '09:00', to: '11:30' },
            { turno: 'Diurno', from: '12:30', to: '14:00' }]
    },

    esDiaDeRuta(date) { return !!this.PLANTILLA[new Date(date + 'T12:00:00').getDay()]; },

    lugaresUsados(date, exceptoId) {
        return [...new Set((this.stops || [])
            .filter(s => s.date === date && s.id !== exceptoId && s.place)
            .map(s => s.place))];
    },

    /* Lugares que todavía puede elegir este turno */
    lugaresLibres(date, stopId) {
        const usados = this.lugaresUsados(date, stopId);
        return this.LUGARES.filter(l => !usados.includes(l));
    },

    elegirLugar(stopId, lugar) {
        const s = this.stop(stopId);
        if (!s) return { ok: false, msg: 'Ese turno ya no existe.' };
        if (s.place) return { ok: true, stop: s };
        if (!this.lugaresLibres(s.date, s.id).includes(lugar)) {
            return { ok: false, msg: 'Ese día ya se visita ' + lugar + '. Los demás turnos van a los lugares libres.' };
        }
        s.place = lugar;
        s.city = lugar;
        this.saveStops();
        return { ok: true, stop: s };
    },

    crearTurno(date, from, to, lugar) {
        const id = 'stop-' + date.replace(/-/g, '') + '-' + from.replace(':', '');
        if (this.stop(id)) return this.stop(id);
        const blocks = slotTimes(from, to).map(t => ({ time: t, cap: BLOCK_CAP, used: 0 }));
        const s = {
            id, place: lugar || null, city: lugar || '', date, from, to,
            capacity: arr(blocks).reduce((a, b) => a + b.cap, 0), blocks: arr(blocks)
        };
        this.stops.push(s);
        return s;
    },

    /* Rehace la agenda de las próximas semanas. Los turnos quedan sin
       lugar a propósito: los define el primer cliente que reserve. */
    reiniciarAgenda(semanas) {
        semanas = semanas || 4;
        const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
        const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        const hoyStr = iso(hoy);
        const futuros = new Set(this.stops.filter(s => s.date >= hoyStr).map(s => s.id));
        (this.orders || []).forEach(o => {
            if (o.stop_id && futuros.has(o.stop_id) && ['nuevo', 'preparacion', 'listo'].includes(o.state)) {
                o.stop_id = null; o.slot = null;
            }
        });
        this.stops = this.stops.filter(s => s.date < hoyStr);
        const fin = new Date(hoy); fin.setDate(fin.getDate() + semanas * 7);
        let creados = 0;
        for (const d = new Date(hoy); d <= fin; d.setDate(d.getDate() + 1)) {
            const plan = this.PLANTILLA[d.getDay()];
            if (!plan) continue;
            plan.forEach(p => { this.crearTurno(iso(d), p.from, p.to, null); creados++; });
        }
        this.refreshStops();
        this.saveOrders();
        return creados;
    },

    /* Próximo día de la semana pedido (0=domingo … 6=sábado) */
    proximoDia(dow, desde) {
        const d = desde ? new Date(desde + 'T12:00:00') : new Date();
        d.setHours(12, 0, 0, 0);
        const delta = (dow - d.getDay() + 7) % 7;
        d.setDate(d.getDate() + (delta === 0 ? 7 : delta));
        return d.toISOString().slice(0, 10);
    },

    /* ---------- Alta de pedido desde la pantalla del cliente ---------- */
    crearPedidoCliente(datos) {
        const d = datos || {};
        const s = this.stop(d.stopId);
        if (!s) return { ok: false, msg: 'Ese turno ya no existe.' };
        const b = s.blocks.find(x => x.time === d.slot);
        if (!b) return { ok: false, msg: 'Ese horario ya no existe.' };
        if (b.used >= b.cap) return { ok: false, msg: 'Ese horario se llenó. Elegí otro.' };

        const num = 1040 + this.orders.length + 1;
        const now = new Date().toISOString();
        const o = {
            id: 'ord-' + num,
            reference: 'PEDIDO-BM-' + String(num).padStart(5, '0'),
            customer_name: d.nombre,
            customer_phone: d.telefono || '',
            customer_address: s.place ? 'Punto ' + s.place : 'Punto por definir',
            customer_city: s.city || '',
            customer_dept: '',
            delivery_type: 'retiro',
            delivery_fee: 0,
            agency: null,
            entrega_tipo: 'fisica',
            payment_method: d.pago || 'efectivo',
            payment_status: 'pendiente',
            items: this.itemsConCosto(d.items),
            discount: Number(d.descuento) || 0,
            subtotal: d.total || 0,
            total: d.total || 0,
            state: 'nuevo',
            channel: 'punto',
            history: [{ state: 'nuevo', date: now, note: 'Reservado en la web' }],
            note: d.nota || '',
            created_at: now,
            updated_at: now,
            token: null,
            stop_id: s.id,
            slot: d.slot
        };
        this.orders.unshift(o);
        b.used++;
        this.saveOrders();
        this.saveStops();
        return { ok: true, order: o, stop: s };
    },

    /* ---------- Pedido a agencia: sale los jueves, llega en 24–48 h -------- */
    crearPedidoAgencia(datos) {
        const d = datos || {};
        const num = 1040 + this.orders.length + 1;
        const now = new Date().toISOString();
        const sale = d.diaEspecifico || this.proximoDia(4);           // 4 = jueves
        const eta1 = new Date(sale + 'T12:00:00'); eta1.setDate(eta1.getDate() + 1);
        const eta2 = new Date(sale + 'T12:00:00'); eta2.setDate(eta2.getDate() + 2);
        const extra = Number(d.recargo) || 0;
        const o = {
            id: 'ord-' + num,
            reference: 'PEDIDO-BM-' + String(num).padStart(5, '0'),
            customer_name: d.nombre,
            customer_phone: d.telefono || '',
            customer_address: 'Agencia C807',
            customer_city: '',
            customer_dept: '',
            delivery_type: 'retiro',
            delivery_fee: extra,
            agency: 'Agencia C807',
            entrega_tipo: 'agencia',
            payment_method: d.pago || 'efectivo',
            payment_status: 'pendiente',
            items: this.itemsConCosto(d.items),
            discount: Number(d.descuento) || 0,
            subtotal: d.total || 0,
            total: (Number(d.total) || 0) + extra,
            state: 'nuevo',
            channel: 'agencia',
            agency_drop: sale,
            agency_eta: eta1.toISOString().slice(0, 10) + ' a ' + eta2.toISOString().slice(0, 10),
            dia_especifico: !!d.diaEspecifico,
            history: [{ state: 'nuevo', date: now, note: d.diaEspecifico ? 'Día específico con recargo' : 'Salida del jueves' }],
            note: d.nota || '',
            created_at: now,
            updated_at: now,
            token: null,
            stop_id: null,
            slot: null
        };
        this.orders.unshift(o);
        this.saveOrders();
        return { ok: true, order: o };
    },

    /* El uso de cada bloque se recalcula desde los pedidos reales:
       así no quedan cupos fantasma si un pedido se cancela. */
    refreshStops() {
        (this.stops || []).forEach(s => s.blocks.forEach(b => { b.used = 0; }));
        (this.orders || []).forEach(o => {
            if (!o.stop_id || !o.slot || o.state === 'cancelado') return;
            const s = this.stop(o.stop_id);
            if (!s) return;
            const b = s.blocks.find(x => x.time === o.slot);
            if (b) b.used++;
        });
        this.migrarCupos();
        this.saveStops();
    },

    /* El tope es por bloque. Las paradas viejas se ajustan solas:
       el bloque nunca queda con menos tope que paquetes ya asignados. */
    migrarCupos() {
        (this.stops || []).forEach(s => {
            (s.blocks || []).forEach(b => {
                const cap = Math.max(BLOCK_CAP, b.used || 0);
                if (b.cap !== cap) b.cap = cap;
            });
            const total = arr(s.blocks).reduce((a, b) => a + b.cap, 0);
            s.capacity = total;
        });
    },

    /* Paradas de hoy (o de una fecha) con su carga */
    stopsOf(date) {
        const today = date || new Date().toISOString().slice(0, 10);
        return (this.stops || [])
            .filter(s => s.date === today)
            .sort((a, b) => a.from.localeCompare(b.from));
    },

    stopLoad(stopId) {
        const s = this.stop(stopId);
        if (!s) return null;
        const orders = (this.orders || []).filter(o => o.stop_id === stopId && o.state !== 'cancelado');
        const delivered = orders.filter(o => o.state === 'entregado').length;
        return {
            stop: s,
            blocks: s.blocks.map(b => Object.assign({}, b, { free: Math.max(0, b.cap - b.used) })),
            used: arr(s.blocks).reduce((a, b) => a + b.used, 0),
            capacity: s.capacity,
            orders,
            delivered,
            pending: orders.length - delivered
        };
    },

    /* Primer bloque con cupo libre */
    nextFreeSlot(stopId) {
        const s = this.stop(stopId);
        if (!s) return null;
        const b = s.blocks.find(x => x.used < x.cap);
        return b ? b.time : null;
    },

    /* ¿A qué parada y turno entra este pedido? */
    autoAssignStop(order) {
        for (const s of (this.stops || [])) {
            const slot = this.nextFreeSlot(s.id);
            if (slot) {
                order.stop_id = s.id;
                order.slot = slot;
                return { stop: s, slot };
            }
        }
        return null;
    },

    /* ------------------------------------------------------------
       EMBALAR: un solo clic cambia el estado y habilita la etiqueta.
       Nunca dos botones separados: se desincronizan.
       ------------------------------------------------------------ */
    packOrder(id) {
        if (!this.can('order.advance')) return { ok: false, error: 'Solo un administrador puede embalar pedidos' };
        const o = this.order(id);
        if (!o) return { ok: false, error: 'Pedido no encontrado' };
        if (o.state === 'entregado' || o.state === 'cancelado') {
            return { ok: false, error: 'Este pedido ya está cerrado' };
        }
        if (o.state === 'listo') {
            return { ok: true, order: o, already: true, warning: 'Este pedido ya estaba embalado' };
        }

        const anterior = o.state;
        o.state = 'listo';
        o.packed_at = new Date().toISOString();
        if (!o.token) o.token = makeToken(Math.random);

        /* Asignar parada y cupo si se entrega en punto */
        let assign = null;
        if (o.channel === 'punto' && !o.stop_id) {
            assign = this.autoAssignStop(o);
            if (assign) {
                const b = assign.stop.blocks.find(x => x.time === assign.slot);
                if (b) b.used++;
                this.saveStops();
            }
        }

        o.history = o.history || [];
        o.history.push({
            date: new Date().toISOString(),
            from: anterior, to: 'listo',
            user: this.session.name,
            note: 'Embalado · etiqueta generada' + (assign ? ` · ${assign.stop.place} ${assign.slot}` : '')
        });
        o.updated_at = new Date().toISOString();
        this.saveOrders();
        /* Embalaje: una bolsa (según volumen) y una etiqueta térmica.
           Si no hay insumos cargados no rompe nada; solo no descuenta. */
        let insumos = null;
        try {
            if (typeof Insumos !== 'undefined') insumos = Insumos.consumirPedido(o, o.bolsa_talla);
        } catch (e) { }

        return { ok: true, order: o, assign, insumos };
    },

    /* Reimprimir usa el MISMO código: nunca genera uno nuevo */
    reprintLabel(id) {
        const o = this.order(id);
        if (!o) return { ok: false, error: 'Pedido no encontrado' };
        if (!o.token) return { ok: false, error: 'Este pedido todavía no tiene etiqueta' };
        o.label_prints = (o.label_prints || 0) + 1;
        this.saveOrders();
        return { ok: true, order: o, prints: o.label_prints };
    },

    labelUrl(id) { return 'etiqueta.html?o=' + encodeURIComponent(id); },

    /* ------------------------------------------------------------
       ESCANEO
       ------------------------------------------------------------ */
    resolveCode(code) {
        const c = String(code || '').trim().toUpperCase().replace(/[\s-]/g, '');
        if (!c) return null;
        return (this.orders || []).find(o =>
            (o.token && o.token.toUpperCase() === c) ||
            o.reference.toUpperCase().replace(/[\s-]/g, '') === c ||
            o.id.toUpperCase() === c
        ) || null;
    },

    /* Un escaneo NO cierra el pedido: dice qué se puede hacer con él */
    scanAtStop(stopId, code) {
        const o = this.resolveCode(code);
        if (!o) return { ok: false, reason: 'no-existe', error: 'Código no reconocido' };
        if (o.state === 'entregado') {
            return {
                ok: false, reason: 'ya-entregado', order: o,
                error: 'Ya fue entregado el ' + new Date(o.delivered_at).toLocaleString('es-SV')
            };
        }
        if (o.state === 'cancelado') {
            return { ok: false, reason: 'cancelado', order: o, error: 'Este pedido fue cancelado' };
        }
        if (o.stop_id && stopId && o.stop_id !== stopId) {
            const other = this.stop(o.stop_id);
            return {
                ok: false, reason: 'otra-parada', order: o,
                error: 'Este paquete es de ' + (other ? other.place : 'otra parada'),
                otherPlace: other ? other.place : null
            };
        }
        if (o.channel !== 'punto') {
            return {
                ok: false, reason: 'otro-canal', order: o,
                error: 'Este pedido va por ' + (o.channel === 'agencia' ? 'agencia C807' : 'domicilio C807') + ', no lo entregas tú'
            };
        }
        if (o.state !== 'listo' && o.state !== 'salio') {
            return { ok: false, reason: 'no-listo', order: o, error: 'Todavía no está embalado' };
        }
        return { ok: true, order: o, due: this.amountDue(o) };
    },

    /* Lo que hay que cobrar al entregar */
    amountDue(order) {
        if (!order) return 0;
        if (order.payment_status === 'pagado' || order.payment_status === 'aprobado') return 0;
        return Math.round(order.total * 100) / 100;
    },

    deliverAtStop(stopId, orderId, { amountReceived } = {}) {
        if (!this.can('order.advance')) return { ok: false, error: 'Solo un administrador puede marcar entregas' };
        const o = this.order(orderId);
        if (!o) return { ok: false, error: 'Pedido no encontrado' };
        if (o.state === 'entregado') return { ok: false, error: 'Este pedido ya fue entregado' };

        const due = this.amountDue(o);
        if (due > 0 && (amountReceived === undefined || amountReceived === null || amountReceived === '')) {
            return { ok: false, error: 'Faltan cobrar $' + due.toFixed(2) };
        }

        o.state = 'entregado';
        o.delivered_at = new Date().toISOString();
        o.delivered_via = 'escaneo';
        o.delivered_by = this.session.name;
        if (due > 0) {
            o.payment_status = 'pagado';
            o.cash_collected = due;
        }

        o.history = o.history || [];
        o.history.push({
            date: o.delivered_at, from: 'listo', to: 'entregado',
            user: this.session.name,
            note: 'Entregado en parada' + (due > 0 ? ' · cobrado $' + due.toFixed(2) : ' · sin cobro')
        });
        o.updated_at = o.delivered_at;
        this.saveOrders();

        /* En modo real la entrega tiene que quedar en Supabase: si no, al
           recargar el paquete vuelve a "listo" y parece que no se entregó. */
        if (window.REAL && typeof REAL.entregarPedido === 'function' && REAL.modo && REAL.modo() === 'real') {
            REAL.entregarPedido(o.reference, { por: this.session.name, cobrado: due })
                .catch(e => { if (window.toast) toast('⚠ La entrega no se guardó: ' + e.message, 'err'); });
        }

        return { ok: true, order: o, due };
    },

    /* No show: el pedido NO se cancela, queda pendiente para reagendar */
    markNoShow(orderId, reason) {
        if (!this.can('order.advance')) return { ok: false, error: 'Solo un administrador puede marcar no show' };
        const o = this.order(orderId);
        if (!o) return { ok: false, error: 'Pedido no encontrado' };
        if (o.state === 'entregado') return { ok: false, error: 'Este pedido ya fue entregado' };

        o.no_show = (o.no_show || 0) + 1;
        o.no_show_reason = reason || 'No se presentó';
        o.no_show_at = new Date().toISOString();
        o.state = 'pendiente';

        o.history = o.history || [];
        o.history.push({
            date: o.no_show_at, from: 'listo', to: 'pendiente',
            user: this.session.name,
            note: 'No show #' + o.no_show + ' · ' + o.no_show_reason
        });
        o.updated_at = o.no_show_at;
        this.saveOrders();
        return { ok: true, order: o, attempt: o.no_show };
    },

    /* Pedidos de una parada que quedaron sin entregar */
    pendingAtStop(stopId) {
        return (this.orders || []).filter(o =>
            o.stop_id === stopId && o.state !== 'entregado' && o.state !== 'cancelado');
    },

    /* ------------------------------------------------------------
       RASTREO DEL CLIENTE
       ------------------------------------------------------------ */
    trackingByToken(token) {
        const c = String(token || '').trim().toUpperCase();
        const o = (this.orders || []).find(x => x.token && x.token.toUpperCase() === c);
        if (!o) return null;
        return { order: o, stop: o.stop_id ? this.stop(o.stop_id) : null };
    },

    exportOrdersCSV() {
        const lines = [['Referencia', 'Cliente', 'Teléfono', 'Ciudad', 'Entrega', 'Método de entrega', 'Estado', 'Pago', 'Total', 'Creado'].join(',')];
        this.orders.forEach(o => {
            lines.push([
                o.reference, `"${o.customer_name}"`, o.customer_phone, `"${o.customer_city}"`,
                o.delivery_type, o.entrega_tipo || '', ORDER_STATE_META[o.state].label,
                o.payment_method, o.total.toFixed(2), new Date(o.created_at).toLocaleDateString('es-SV')
            ].join(','));
        });
        return lines.join('\n');
    },

    exportCSV() {
        const lines = [['SKU', 'Producto', 'Categoría', 'Departamento', 'Audiencia', 'Variante', 'Stock', 'Costo', 'Precio base', 'Precio cliente', 'Valor stock'].join(',')];
        this.data.products.forEach(p => p.variants.forEach(v => {
            const st = this.stockOf(v.sku);
            lines.push([
                v.sku, `"${p.name}"`, CAT_LABEL[p.category], DEPT_LABEL[p.department], AUD_LABEL[p.audience],
                `"${this.variantLabel(p, v)}"`, st, p.cost_price.toFixed(2), p.sale_price.toFixed(2),
                finalPrice(p.sale_price).toFixed(2), (st * p.cost_price).toFixed(2)
            ].join(','));
        }));
        return lines.join('\n');
    }
};

/* ============================================================
   SINCRONIZACIÓN ENTRE DISPOSITIVOS
   ------------------------------------------------------------
   El localStorage es de cada navegador: la compu y el teléfono
   nunca se ven entre sí. Este módulo guarda el estado en el
   servidor (servidor.py) para que los dos vean lo mismo.

   - `empujar()` se llama solo cada vez que algo cambia.
   - `revisar()` pregunta cada 3 segundos si otro dispositivo
     cambió algo, y si sí, redibuja la pantalla.
   - Si la página se abrió con doble clic (file://), no hay
     servidor y todo sigue funcionando como antes, local.
   ============================================================ */
const Sync = {
    version: 0,
    pushTimer: null,
    pollTimer: null,
    oyentes: [],
    listo: false,           // hasta que arranque, no se envía nada
    estado: 'local',        // 'local' | 'servidor' | 'sin-conexion'

    disponible() {
        return location.protocol === 'http:' || location.protocol === 'https:';
    },

    on(fn) { if (typeof fn === 'function') this.oyentes.push(fn); },

    avisar() {
        this.oyentes.forEach(fn => {
            try { fn(); } catch (e) { console.error('[sync]', e); }
        });
    },

    async jalar() {
        if (!this.disponible()) return null;
        try {
            const r = await fetch('api/estado?t=' + Date.now(), { cache: 'no-store' });
            if (!r.ok) return null;
            return await r.json();
        } catch (e) {
            return null;
        }
    },

    /* Se llama en cada cambio: agrupa varios cambios seguidos en un solo envío */
    empujar() {
        if (!this.disponible()) return;
        /* Antes de arrancar no se envía nada: un dispositivo con datos
           viejos en localStorage pisaría lo que ya está en el servidor. */
        if (!this.listo) return;
        clearTimeout(this.pushTimer);
        this.pushTimer = setTimeout(() => this._enviar(), 250);
    },

    async _enviar() {
        /* En modo real los datos vienen de Supabase: no se empujan al archivo de la muestra */
        if (typeof Store !== 'undefined' && Store.modo === 'real') { this.estado = 'real'; return true; }
        try {
            const r = await fetch('api/estado', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    orders: Store.orders,
                    stops: Store.stops,
                    reembolsos: Store.reembolsos || [],
                    contingencias: Store.contingencias || [],
                    politica: Store.politica || null,
                    notas: Store.notas || [],
                    cupones: Store.cupones || [],
                    insumos: Store.insumos || []
                })
            });
            if (!r.ok) throw new Error('HTTP ' + r.status);
            const d = await r.json();
            if (d && typeof d.version === 'number') this.version = d.version;
            this.estado = 'servidor';
            return true;
        } catch (e) {
            this.estado = 'sin-conexion';
            return false;
        }
    },

    _aplicar(remoto) {
        if (!remoto || !Array.isArray(remoto.orders)) return false;
        Store.orders = remoto.orders;
        if (Array.isArray(remoto.stops) && remoto.stops.length) Store.stops = remoto.stops;
        if (Array.isArray(remoto.reembolsos)) Store.reembolsos = remoto.reembolsos;
        if (Array.isArray(remoto.contingencias)) Store.contingencias = remoto.contingencias;
        if (remoto.politica) Store.politica = remoto.politica;
        if (Array.isArray(remoto.notas)) Store.notas = remoto.notas;
        if (Array.isArray(remoto.cupones)) Store.cupones = remoto.cupones;
        if (Array.isArray(remoto.insumos) && remoto.insumos.length) Store.insumos = remoto.insumos;
        try { localStorage.setItem('muestra_cupones_v1', JSON.stringify(Store.cupones || [])); } catch (e) { }
        try { localStorage.setItem('muestra_insumos_v1', JSON.stringify(Store.insumos || [])); } catch (e) { }
        if (Store.migrarCupos) Store.migrarCupos();   // el tope es por bloque, no por parada
        Store.saveOrders(true);      // silencioso: no reenviar al servidor
        Store.saveStops(true);
        if (Store.saveDevoluciones) Store.saveDevoluciones(true);
        if (Store.saveContingencias) Store.saveContingencias(true);
        if (Store.savePolitica) Store.savePolitica(true);
        if (Store.saveNotas) Store.saveNotas(true);
        this.version = remoto.version;
        return true;
    },

    /* Arranque: si el servidor ya tiene datos, mandan ellos.
       Si está vacío, se siembra con lo que hay en este dispositivo. */
    async iniciar(render) {
        if (!this.disponible()) {
            this.estado = 'local';
            return false;
        }

        const remoto = await this.jalar();

        if (remoto && Array.isArray(remoto.orders) && remoto.orders.length && remoto.version > 0) {
            this._aplicar(remoto);
            this.estado = 'servidor';
            if (render) render();
        } else {
            const ok = await this._enviar();
            this.estado = ok ? 'servidor' : 'sin-conexion';
        }

        this.listo = true;
        clearInterval(this.pollTimer);
        this.pollTimer = setInterval(() => this.revisar(render), 3000);
        return true;
    },

    /* Pregunta si otro dispositivo cambió algo */
    async revisar(render) {
        if (!this.disponible()) return;
        const remoto = await this.jalar();
        if (!remoto || typeof remoto.version !== 'number') {
            this.estado = 'sin-conexion';
            return;
        }
        this.estado = 'servidor';
        if (remoto.version === this.version) return;
        if (!this._aplicar(remoto)) return;
        this.avisar();
        if (render) render();
    },

    /* Fuerza un envío inmediato (botones de "Regenerar", ajustes, etc.) */
    async sincronizarAhora() {
        clearTimeout(this.pushTimer);
        return this._enviar();
    }
};

window.Sync = Sync;
