/* ============================================================
   CONTINGENCIAS — cuándo un producto tiene problemas
   ------------------------------------------------------------
   Un pedido puede fallar: la pieza se dañó, se perdió, se la
   robaron o caducó. Este módulo registra el caso, decide qué
   opciones se le ofrecen al cliente y aplica el resultado.

   Reglas (acordadas):
     LEVE      10%  · la pieza sirve · va a liquidación
     MODERADO  15%  · sirve con reservas · va a liquidación
     TOTAL     se repone, o 35% de crédito si no hay con qué

   El descuento se resta del cobro si pagó efectivo o
   transferencia; si pagó con tarjeta se entrega como nota de
   crédito para la próxima compra.
   ============================================================ */

const CONT_KEY = 'muestra_contingencias_v1';
const POL_KEY = 'muestra_politica_v1';
const NOTA_KEY = 'muestra_notas_v1';

const CAUSAS = {
    danado: { label: 'Se dañó', icon: '💔', desc: 'Golpe, mancha, costura abierta' },
    fabrica: { label: 'Defecto de fábrica', icon: '🧵', desc: 'Llegó así: mancha de tela, costura mal hecha' },
    perdido: { label: 'Se perdió', icon: '❓', desc: 'No aparece en bodega' },
    extraviado: { label: 'Se extravió en ruta', icon: '📦', desc: 'Salió y no llegó' },
    robado: { label: 'Se lo robaron', icon: '🚫', desc: 'Hurto en bodega o en ruta' },
    caducado: { label: 'Caducó', icon: '📅', desc: 'Pasó la fecha de vencimiento', solo: ['skincare', 'maquillaje'] },
    otros: { label: 'Otros', icon: '📝', desc: 'Se describe abajo' }
};

/* Plazos: al cliente 24 h, a administración una semana */
const HORAS_CLIENTE = 24;
const DIAS_ADMIN = 7;
const plazoDe = (estado) => new Date(Date.now() + (estado === 'esperando_cliente' ? HORAS_CLIENTE * 3600e3 : DIAS_ADMIN * 86400e3)).toISOString();

const SEVERIDADES = {
    leve: { label: 'Leve', desc: 'Daño cosmético, la pieza sirve', icon: '🟡' },
    moderado: { label: 'Moderado', desc: 'Daño visible, sirve con reservas', icon: '🟠' },
    total: { label: 'Grave', desc: 'No sirve para vender', icon: '🔴' }
};

const DESTINOS = {
    liquidacion: { label: 'Liquidación', icon: '🏷', desc: 'Se vende con descuento' },
    devolucion: { label: 'Devolución', icon: '↩', desc: 'Vuelve al proveedor' },
    merma: { label: 'Merma', icon: '🗑', desc: 'Pérdida total' }
};

const POLITICA_DEFAULT = {
    ropa: { leve: 10, moderado: 15, total: 35, vence: false, aviso: 0 },
    calzado: { leve: 10, moderado: 15, total: 35, vence: false, aviso: 0 },
    accesorios: { leve: 10, moderado: 15, total: 35, vence: false, aviso: 0 },
    skincare: { leve: 10, moderado: 15, total: 35, vence: true, aviso: 30 },
    maquillaje: { leve: 10, moderado: 15, total: 35, vence: true, aviso: 60 },
    kits: { leve: 10, moderado: 15, total: 35, vence: false, aviso: 0 }
};

/* Cuántas horas tiene el cliente para contestar antes de que el
   sistema decida por él (para que ningún pedido quede colgado). */
const CONT_HORAS_RESPUESTA = 24;

const round2 = (n) => Math.round(Number(n) * 100) / 100;
const isoDia = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

function buildContingenciaSeed(orders) {
    const listas = orders.filter(o => o.state === 'listo' || o.state === 'preparacion');
    const casos = [];

    if (listas[0]) {
        const o = listas[0];
        const it = o.items[0];
        casos.push({
            id: 'ctg-seed-1',
            order_id: o.id, reference: o.reference,
            productId: it.productId, name: it.name, variant: it.variant,
            variantSku: it.variantSku, qty: 1,
            causa: 'danado', severidad: 'leve',
            destino: 'liquidacion', foto: null, nota: 'Mancha en la manga derecha',
            reportado_por: 'Vendedor', reportado_en: new Date(Date.now() - 3600e3 * 3).toISOString(),
            estado: 'esperando_cliente',
            oferta: { descuento_pct: 10, credito_pct: 0, reponer: true, nueva_fecha: null },
            resolucion: null
        });
    }

    if (listas[1]) {
        const o = listas[1];
        const it = o.items[0];
        casos.push({
            id: 'ctg-seed-2',
            order_id: o.id, reference: o.reference,
            productId: it.productId, name: it.name, variant: it.variant,
            variantSku: it.variantSku, qty: 1,
            causa: 'danado', severidad: 'moderado',
            destino: 'liquidacion', foto: null, nota: 'Cierre defectuoso',
            reportado_por: 'Administrador', reportado_en: new Date(Date.now() - 86400e3).toISOString(),
            estado: 'resuelta',
            oferta: { descuento_pct: 15, credito_pct: 0, reponer: true, nueva_fecha: null },
            resolucion: {
                tipo: 'descuento', descuento_pct: 15, monto: round2(o.total * 0.15),
                aplicado_como: 'efectivo', resuelto_en: new Date(Date.now() - 86400e3 * 0.7).toISOString(),
                por: 'Cliente', nota: 'El cliente aceptó el descuento'
            }
        });
    }

    if (listas[2]) {
        const o = listas[2];
        const it = o.items[0];
        casos.push({
            id: 'ctg-seed-3',
            order_id: o.id, reference: o.reference,
            productId: it.productId, name: it.name, variant: it.variant,
            variantSku: it.variantSku, qty: 1,
            causa: 'extraviado', severidad: 'total',
            destino: 'merma', foto: null, nota: 'La caja llegó vacía de la agencia',
            reportado_por: 'Administrador', reportado_en: new Date(Date.now() - 86400e3 * 2).toISOString(),
            estado: 'resuelta',
            oferta: { descuento_pct: 0, credito_pct: 35, reponer: true, nueva_fecha: null },
            resolucion: {
                tipo: 'reposicion', nueva_fecha: null, resuelto_en: new Date(Date.now() - 86400e3 * 1.8).toISOString(),
                por: 'Cliente', nota: 'Se repuso con una unidad nueva'
            }
        });
    }

    if (listas[3]) {
        const o = listas[3];
        const it = o.items[0];
        casos.push({
            id: 'ctg-seed-4',
            order_id: o.id, reference: o.reference,
            productId: it.productId, name: it.name, variant: it.variant,
            variantSku: it.variantSku, qty: 1,
            causa: 'caducado', severidad: 'total',
            destino: 'merma', foto: null, nota: 'Lote vencido en bodega',
            reportado_por: 'Administrador', reportado_en: new Date(Date.now() - 86400e3 * 4).toISOString(),
            estado: 'resuelta',
            oferta: { descuento_pct: 0, credito_pct: 35, reponer: false, nueva_fecha: null },
            resolucion: {
                tipo: 'cancelacion', credito_pct: 35, credito_monto: round2(o.total * 0.35),
                resuelto_en: new Date(Date.now() - 86400e3 * 3.5).toISOString(),
                por: 'Cliente', nota: 'No había con qué reponer: se emitió nota de crédito 35%'
            }
        });
    }

    /* Coherencia de la semilla: un caso abierto siempre tiene su pedido
       congelado en la etapa «contingencia». Antes el caso existía pero el
       pedido seguía apareciendo como «en preparación» y se podía despachar. */
    casos.filter(c => c.estado === 'esperando_cliente').forEach(c => {
        const o = orders.find(x => x.id === c.order_id);
        if (o && o.state !== 'contingencia' && o.state !== 'cancelado') {
            o.prev_state = o.state;
            o.state = 'contingencia';
        }
    });

    return casos;
}

Object.assign(Store, {

    /* ---------------- política ---------------- */
    politica: null,
    contingencias: [],
    notas: [],

    initContingencias() {
        try {
            const rawC = localStorage.getItem(CONT_KEY);
            if (rawC) {
                const c = JSON.parse(rawC);
                if (Array.isArray(c)) this.contingencias = c;
                else throw new Error('formato');
            } else {
                this.contingencias = buildContingenciaSeed(this.orders);
                this.saveContingencias(true);
            }
        } catch (e) {
            this.contingencias = buildContingenciaSeed(this.orders);
            this.saveContingencias(true);
        }

        try {
            const rawP = localStorage.getItem(POL_KEY);
            this.politica = rawP ? JSON.parse(rawP) : JSON.parse(JSON.stringify(POLITICA_DEFAULT));
        } catch (e) {
            this.politica = JSON.parse(JSON.stringify(POLITICA_DEFAULT));
        }

        try {
            const rawN = localStorage.getItem(NOTA_KEY);
            this.notas = rawN ? JSON.parse(rawN) : [];
        } catch (e) { this.notas = []; }

        try {
            const rawCu = localStorage.getItem('muestra_cupones_v1');
            this.cupones = rawCu ? JSON.parse(rawCu) : [];
        } catch (e) { this.cupones = []; }

        return this.contingencias.length;
    },

    saveContingencias(silencioso) {
        try { localStorage.setItem(CONT_KEY, JSON.stringify(this.contingencias)); } catch (e) { }
        if (!silencioso && typeof Sync !== 'undefined') Sync.empujar();
    },

    savePolitica(silencioso) {
        try { localStorage.setItem(POL_KEY, JSON.stringify(this.politica)); } catch (e) { }
        if (!silencioso && typeof Sync !== 'undefined') Sync.empujar();
    },

    /* Volver a los ejemplos: borra los casos y deja solo los de la semilla.
       Los pedidos que quedaron congelados vuelven al estado que tenían. */
    resetContingencias() {
        try { localStorage.removeItem(CONT_KEY); } catch (e) { }
        this.contingencias = buildContingenciaSeed(this.orders);

        this.orders.forEach(o => {
            if (o.state === 'contingencia') {
                const h = (o.history || []).slice().reverse().find(x => x.to === 'contingencia');
                o.state = (h && h.from) || 'listo';
                o.updated_at = new Date().toISOString();
                o.history.push({
                    date: o.updated_at, from: 'contingencia', to: o.state,
                    user: 'Administrador', note: 'Se reiniciaron los ejemplos'
                });
            }
        });

        this.saveContingencias(true);
        this.saveOrders();
        return this.contingencias.length;
    },

    saveNotas(silencioso) {
        try { localStorage.setItem(NOTA_KEY, JSON.stringify(this.notas)); } catch (e) { }
        if (!silencioso && typeof Sync !== 'undefined') Sync.empujar();
    },

    politicaDe(categoria) {
        const p = (this.politica || POLITICA_DEFAULT)[categoria];
        return p || (this.politica || POLITICA_DEFAULT).ropa;
    },

    contingencia(id) { return this.contingencias.find(c => c.id === id) || null; },

    contingenciasDe(orderId) { return this.contingencias.filter(c => c.order_id === orderId); },

    contingenciasAbiertas() {
        return this.contingencias.filter(c =>
            c.estado === 'esperando_cliente' || c.estado === 'abierta' || c.estado === 'administrativa');
    },

    /* Listas para el formulario: una sola fuente de verdad.
       «Caducó» solo aparece en skincare y maquillaje. */
    causasDeCategoria(cat) {
        const out = [];
        Object.keys(CAUSAS).forEach(k => {
            const c = CAUSAS[k];
            if (c.solo && c.solo.indexOf(cat) === -1) return;
            out.push({ key: k, label: c.label, icon: c.icon, desc: c.desc });
        });
        return out;
    },

    severidadesParaForm() {
        return ['leve', 'moderado', 'total'].map(k => ({
            key: k, label: SEVERIDADES[k].label, icon: SEVERIDADES[k].icon, desc: SEVERIDADES[k].desc
        }));
    },

    /* ¿Hay con qué reponer? La segunda pieza tiene que salir del stock
       vendible, no de la que ya está reservada en otro pedido. */
    disponiblesParaReponer(variantSku, qty) {
        const cant = Math.max(1, Number(qty) || 1);
        return { hay: this.stockOf(variantSku) >= cant, stock: this.stockOf(variantSku), qty: cant };
    },

    /* Cupón de disculpa: 10% para la próxima compra */
    emitirCupon(pct, order, motivo) {
        const codigo = 'DISC-' + Math.random().toString(36).slice(2, 7).toUpperCase();
        const cupon = {
            codigo, pct: Number(pct) || 10, motivo: motivo || 'Disculpa por contingencia',
            order_id: order ? order.id : null, reference: order ? order.reference : null,
            cliente: order ? order.customer_name : null, telefono: order ? order.customer_phone : null,
            emitido_en: new Date().toISOString(), usado: false, vence: new Date(Date.now() + 90 * 86400e3).toISOString()
        };
        this.cupones = this.cupones || [];
        this.cupones.unshift(cupon);
        try { localStorage.setItem('muestra_cupones_v1', JSON.stringify(this.cupones)); } catch (e) { }
        if (typeof Sync !== 'undefined') Sync.empujar();
        return cupon;
    },

    /* Lo que hay que hacer según severidad, stock y forma de pago.
       Los montos se calculan sobre la LÍNEA afectada, no sobre el pedido
       completo: un pedido puede traer tres cosas y solo una se dañó. */
    opcionesDe(order, item, severidad, qty) {
        const prod = this.product(item.productId);
        const pol = this.politicaDe(prod ? prod.category : 'ropa');
        const cant = Math.max(1, Number(qty) || item.qty || 1);
        const stock = this.stockOf(item.variantSku);
        const hayStock = stock >= cant;
        const valorLinea = round2((item.unit_final || 0) * cant);
        const pago = order.payment_method;
        const yaCobrado = order.payment_status === 'pagado' || order.payment_status === 'aprobado';

        let descuento = 0;
        let credito = 0;

        if (severidad === 'leve') descuento = pol.leve;
        if (severidad === 'moderado') descuento = pol.moderado;
        if (severidad === 'total' && !hayStock) credito = pol.total;

        const aplicaComo = yaCobrado || pago === 'tarjeta' ? 'credito' : 'cobro';

        return {
            severidad,
            qty: cant,
            descuento_pct: descuento,
            credito_pct: credito,
            reponer: hayStock,
            stock,
            nueva_fecha: hayStock ? this.fechaReposicion(order) : null,
            aplica_como: aplicaComo,
            valor_linea: valorLinea,
            monto_descuento: descuento ? round2(valorLinea * descuento / 100) : 0,
            monto_credito: credito ? round2(valorLinea * credito / 100) : 0,
            costo: prod ? round2(prod.cost_price * cant) : 0,
            precio: prod ? round2(finalPrice(prod.sale_price)) : null
        };
    },

    /* Reemplazo: mismo lugar y turno, pero una semana después */
    fechaReposicion(order) {
        let st = order.stop_id ? this.stop(order.stop_id) : null;

        /* Si el pedido todavía no tiene parada, se usa la del cliente
           (o la primera) para poder prometer una fecha concreta. */
        if (!st) {
            const ciudad = (order.customer_city || '').toLowerCase();
            const ordenadas = (this.stops || []).slice().sort((a, b) => (a.date < b.date ? -1 : 1));
            st = ordenadas.find(s => (s.city || '').toLowerCase() === ciudad) || ordenadas[0];
        }
        if (!st) return null;
        const d = new Date(st.date + 'T12:00:00');
        d.setDate(d.getDate() + 7);
        const fecha = isoDia(d);

        let nueva = this.stops.find(s => s.place === st.place && s.date === fecha);
        if (!nueva) {
            nueva = JSON.parse(JSON.stringify(st));
            nueva.id = st.id + '-r' + fecha.replace(/-/g, '');
            nueva.date = fecha;
            nueva.blocks = (nueva.blocks || []).map(b => Object.assign({}, b, { used: 0 }));
            this.stops.push(nueva);
            this.saveStops(true);
        }

        const libre = (nueva.blocks || []).find(b => (b.used || 0) < (b.cap || 5));
        return {
            stop_id: nueva.id, date: fecha, place: nueva.place,
            slot: order.slot || (libre && libre.time) || (nueva.blocks[0] && nueva.blocks[0].time),
            hay_cupo: !!libre
        };
    },

    /* ---------------- reportar ---------------- */
    reportarContingencia({ orderId, variantSku, qty, causa, severidad, destino, foto, nota, descripcion, ofrecido, accion }) {
        if (!this.can('order.advance')) {
            return { ok: false, error: 'Solo un administrador puede reportar contingencias' };
        }
        const o = this.order(orderId);
        if (!o) return { ok: false, error: 'Pedido no encontrado' };

        const item = o.items.find(i => i.variantSku === variantSku);
        if (!item) return { ok: false, error: 'Esa variante no está en el pedido' };

        /* Una sola contingencia abierta por línea: si ya hay una
           esperando respuesta, no se puede reportar otra igual. */
        const abierta = this.contingencias.find(x =>
            x.order_id === o.id && x.variantSku === variantSku && x.estado !== 'resuelta');
        if (abierta) {
            return { ok: false, error: 'Ya hay un caso abierto para esa línea de ' + o.reference };
        }

        const cant = Math.max(1, Math.min(Number(qty) || 1, item.qty));
        const op = this.opcionesDe(o, item, severidad, cant);

        /* Quién decide y qué pasa con la pieza:
           leve      → se le ofrece al cliente (24 h); la rota va a liquidación
           moderado  → no se le ofrece; administración decide (1 semana)
           grave     → merma directa, también con su semana para confirmar */
        const prodCtg = this.product(item.productId);

        /* ── Dos campos independientes ─────────────────────────────
           1) ACCIÓN PARA EL CLIENTE
              descuento  → se le ofrece el % y espera respuesta (24 h)
              reposicion → se le repone sin preguntar; se aplica ya
              ninguna    → no se le da nada; decide administración
           2) DESTINO DEL PAQUETE
              leve     → liquidación (fijo)
              moderado → liquidación / merma / devolución a proveedor
              grave    → merma (fijo)
           ──────────────────────────────────────────────────────── */
        const crudo = accion || ofrecido || (severidad === 'leve' ? 'descuento' : 'ninguna');
        const accionCliente = crudo === 'reponer' ? 'reposicion'
            : crudo === 'reposicion' ? 'reposicion'
                : crudo === 'descuento' ? 'descuento' : 'ninguna';

        const destinoInicial = severidad === 'leve' ? 'liquidacion'
            : severidad === 'total' ? 'merma'
                : (destino || 'liquidacion');

        /* Reponer se resuelve en el acto más abajo; nace en administrativa
           para que `resolverContingencia` pueda aplicarlo (no acepta casos ya resueltos). */
        const estadoInicial = accionCliente === 'descuento' ? 'esperando_cliente' : 'administrativa';

        const ctg = {
            id: 'ctg-' + Date.now().toString(36),
            order_id: o.id,
            reference: o.reference,
            productId: item.productId,
            name: item.name,
            variant: item.variant,
            variantSku: item.variantSku,
            categoria: prodCtg ? prodCtg.category : null,
            qty: cant,
            causa: causa || 'danado',
            severidad,
            destino: destinoInicial,
            accion_cliente: accionCliente,
            ofrecido: accionCliente === 'descuento' ? 'descuento' : null,
            respuesta: null,
            cupon: null,
            foto: foto || null,
            nota: nota || descripcion || '',
            descripcion: descripcion || '',
            reportado_por: (this.session && this.session.name) || 'Administrador',
            reportado_en: new Date().toISOString(),
            estado: estadoInicial,
            plazo: plazoDe(estadoInicial),
            oferta: {
                descuento_pct: op.descuento_pct,
                credito_pct: op.credito_pct,
                reponer: op.reponer,
                nueva_fecha: op.nueva_fecha,
                aplica_como: op.aplica_como,
                valor_linea: op.valor_linea,
                qty: op.qty,
                monto_descuento: op.monto_descuento,
                monto_credito: op.monto_credito
            },
            resolucion: null
        };

        this.contingencias.unshift(ctg);

        /* La pieza sale del inventario vendible y queda apartada */
        this.data.movements.unshift({
            id: 'm' + Date.now().toString(36),
            date: new Date().toISOString(),
            type: 'salida',
            reason: 'Contingencia · ' + (CAUSAS[ctg.causa] ? CAUSAS[ctg.causa].label : ctg.causa),
            productId: item.productId,
            variantSku: item.variantSku,
            qty: cant,
            unitCost: (this.product(item.productId) || {}).cost_price || 0,
            ref: ctg.id,
            note: ctg.nota,
            ubicacion: ctg.destino
        });

        /* El pedido queda congelado hasta que el cliente responda */
        const desde = o.state;
        o.prev_state = desde;
        o.state = 'contingencia';
        o.updated_at = new Date().toISOString();
        o.history.push({
            date: o.updated_at, from: desde, to: 'contingencia',
            user: ctg.reportado_por,
            note: SEVERIDADES[severidad].label + ' · ' + (CAUSAS[ctg.causa] ? CAUSAS[ctg.causa].label : ctg.causa)
        });

        this.saveContingencias(true);
        this.saveOrders(true);
        this.saveData ? this.saveData(true) : null;

        /* Reponer es una decisión del negocio, no una pregunta al cliente:
           se aplica en el acto (sale la unidad nueva, la dañada va al destino). */
        if (accionCliente === 'reposicion') {
            const rr = this.resolverContingencia(ctg.id, 'reposicion', { destino: destinoInicial });
            return { ok: rr.ok, error: rr.error, contingencia: ctg, opciones: op, resolucion: rr };
        }

        return { ok: true, contingencia: ctg, opciones: op };
    },

    /* ----------------- volver al flujo -----------------
       Enviar un pedido a contingencias no puede ser una puerta de un
       solo sentido: si se marcó por error o la pieza estaba sana,
       vuelve a la etapa exacta donde estaba y el stock regresa. */
    volverDeContingencia(orderId) {
        if (!this.can('order.advance')) return { ok: false, error: 'Solo un administrador puede devolverlo al flujo' };
        const o = this.order(orderId);
        if (!o) return { ok: false, error: 'Pedido no encontrado' };
        if (o.state !== 'contingencia') return { ok: false, error: 'Ese pedido no está en contingencias' };

        const caso = (this.contingencias || []).find(c => c.order_id === o.id && c.estado !== 'resuelta');
        if (caso) {
            caso.estado = 'anulada';
            caso.anulada_en = new Date().toISOString();
            caso.anulada_por = (this.session && this.session.name) || 'Administrador';
            const item = o.items.find(i => i.variantSku === caso.variantSku);
            if (item) {
                this.data.movements.unshift({
                    id: 'm' + Date.now().toString(36),
                    date: new Date().toISOString(),
                    type: 'entrada', reason: 'Contingencia anulada',
                    productId: item.productId, variantSku: item.variantSku, qty: caso.qty,
                    unitCost: (this.product(item.productId) || {}).cost_price || 0,
                    ref: caso.id, note: 'Se devolvió el pedido al flujo'
                });
            }
            this.saveContingencias(true);
        }

        const desde = o.state;
        o.state = o.prev_state || 'preparacion';
        o.prev_state = null;
        o.updated_at = new Date().toISOString();
        o.history.push({ date: o.updated_at, from: desde, to: o.state, user: (this.session && this.session.name) || 'Administrador', note: 'Vuelve al flujo' });
        this.saveOrders(true);
        return { ok: true, order: o };
    },

    /* ---------------- resolver ---------------- */
    resolverContingencia(id, tipo, extra) {
        if (!this.can('order.advance')) {
            return { ok: false, error: 'Solo un administrador puede resolver contingencias' };
        }
        const c = this.contingencia(id);
        if (!c) return { ok: false, error: 'Contingencia no encontrada' };
        if (c.estado === 'resuelta') return { ok: false, error: 'Ese caso ya está resuelto' };

        const o = this.order(c.order_id);
        if (!o) return { ok: false, error: 'El pedido ya no existe' };

        const ahora = new Date().toISOString();
        const res = { tipo, resuelto_en: ahora, por: (this.session && this.session.name) || 'Administrador', nota: '' };

        if (tipo === 'descuento') {
            /* Si el caso viene de antes y no trae `aplica_como`, se deduce del pago:
               ya cobrado (tarjeta o efectivo en el punto) → cupón, si no → se resta. */
            const yaPago = o.payment_status === 'pagado' || o.payment_status === 'aprobado' || o.payment_method === 'wompi';
            const aplicaComo = c.oferta.aplica_como || (yaPago ? 'credito' : 'cobro');
            const pct = c.oferta.descuento_pct || 0;
            const monto = c.oferta.monto_descuento || round2((c.oferta.valor_linea || 0) * pct / 100);
            res.descuento_pct = pct;
            res.monto = monto;

            if (aplicaComo === 'cobro') {
                o.total = round2(o.total - monto);
                o.descuento_contingencia = round2((o.descuento_contingencia || 0) + monto);
                o.total_actualizado_en = ahora;
                o.etiqueta_desactualizada = true;
                res.aplicado_como = 'cobro';
                res.total_nuevo = o.total;
                res.nota = 'Descuento aplicado al monto a cobrar · nuevo total ' + o.total.toFixed(2);
            } else {
                /* Ya se cobró (tarjeta o efectivo en el punto): el 10% no se puede
                   restar del monto, se entrega como cupón para la próxima compra. */
                const cupon = this.emitirCupon(pct, o, 'Contingencia ' + c.reference);
                res.aplicado_como = 'cupon';
                res.cupon_codigo = cupon.codigo;
                res.cupon_pct = pct;
                res.nota = 'Cupón ' + cupon.codigo + ' (' + pct + '%) para la próxima compra';
                c.cupon = cupon;
            }

            o.state = o.prev_state || 'listo';
            o.prev_state = null;
            o.history.push({
                date: ahora, from: 'contingencia', to: o.state, user: 'Administrador',
                note: 'Cliente aceptó ' + pct + '% de descuento'
            });
            c.destino = 'liquidacion';
        }

        if (tipo === 'reposicion') {
            const nf = c.oferta.nueva_fecha || this.fechaReposicion(o);
            if (!nf) return { ok: false, error: 'No hay parada para reprogramar' };

            /* El reemplazo sale del inventario y la pieza dañada queda
               apartada en su destino (merma / liquidación). */
            this.data.movements.unshift({
                id: 'm' + Date.now().toString(36) + 'r',
                date: ahora,
                type: 'salida',
                reason: 'Reposición por contingencia',
                productId: c.productId,
                variantSku: c.variantSku,
                qty: c.qty,
                unitCost: (this.product(c.productId) || {}).cost_price || 0,
                ref: c.id,
                note: 'Unidad de reemplazo para ' + c.reference,
                ubicacion: 'reposicion'
            });

            o.stop_id = nf.stop_id;
            o.slot = nf.slot;
            o.token = null;
            o.packed_at = null;
            o.label_prints = 0;
            o.state = 'preparacion';
            o.updated_at = ahora;
            o.history.push({
                date: ahora, from: 'contingencia', to: 'preparacion', user: 'Administrador',
                note: 'Reposición · nueva entrega ' + nf.date + ' ' + nf.slot
            });

            res.nueva_fecha = nf;
            res.nota = 'Se repone: entrega el ' + nf.date + ' a las ' + nf.slot;
            /* La pieza rota sigue el destino que fijó la severidad
               (leve → liquidación · moderado → lo elegido · grave → merma) */
            if (extra && extra.destino) c.destino = extra.destino;
            else if (!c.destino) c.destino = c.severidad === 'total' ? 'merma' : 'liquidacion';
        }

        if (tipo === 'cancelacion') {
            o.state = 'cancelado';
            o.cancel_motivo = 'contingencia';
            o.cancel_quien = 'negocio';
            o.updated_at = ahora;
            o.history.push({
                date: ahora, from: 'contingencia', to: 'cancelado', user: 'Administrador',
                note: 'Cliente canceló por contingencia'
            });

            if (c.severidad === 'total' && !c.oferta.reponer) {
                const pctC = c.oferta.credito_pct || 35;
                const base = c.oferta.valor_linea || 0;
                const nota = this.crearNotaCredito(o, pctC, 'Pérdida total ' + c.reference, base);
                res.credito_pct = pctC;
                res.credito_monto = round2(base * pctC / 100);
                res.codigo_credito = nota.codigo;
                res.nota = 'Cancelado + nota de crédito ' + res.credito_pct + '% (' + nota.codigo + ')';
            } else {
                res.nota = 'Pedido cancelado';
            }
            c.destino = (extra && extra.destino) || (c.severidad === 'total' ? 'merma' : 'liquidacion');
        }

        c.estado = 'resuelta';
        c.resuelto_en = ahora;
        c.resolucion = res;

        this.saveContingencias(true);
        this.saveOrders(true);
        return { ok: true, contingencia: c, order: o, resolucion: res };
    },

    /* El cliente no contestó: el sistema decide para que no quede colgado */
    autoResolverVencidas() {
        const limite = Date.now() - CONT_HORAS_RESPUESTA * 3600e3;
        let n = 0;
        this.contingencias.forEach(c => {
            if (c.estado !== 'esperando_cliente') return;
            if (new Date(c.reportado_en).getTime() > limite) return;
            const tipo = c.severidad === 'total' ? (c.oferta.reponer ? 'reposicion' : 'cancelacion') : 'descuento';
            const r = this.resolverContingencia(c.id, tipo);
            if (r.ok) { r.resolucion.por = 'Sistema (24 h sin respuesta)'; n++; }
        });
        return n;
    },

    horasRestantes(c) {
        const fin = c.plazo
            ? new Date(c.plazo).getTime()
            : new Date(c.reportado_en).getTime() + CONT_HORAS_RESPUESTA * 3600e3;
        return Math.max(0, Math.round((fin - Date.now()) / 3600e3));
    },

    /* El cliente contestó. Solo aplica a los casos que se le ofrecieron
       (leve): acepta el 10% o rechaza y se le manda el cupón de disculpa. */
    responderCliente(id, respuesta, nota) {
        if (!this.can('order.advance')) return { ok: false, error: 'Solo un administrador puede registrar la respuesta' };
        const c = this.contingencia(id);
        if (!c) return { ok: false, error: 'Contingencia no encontrada' };
        if (c.estado !== 'esperando_cliente') return { ok: false, error: 'Ese caso no está esperando al cliente' };

        const o = this.order(c.order_id);
        c.respuesta = respuesta;
        c.respuesta_en = new Date().toISOString();
        if (nota) c.nota = (c.nota ? c.nota + ' · ' : '') + nota;

        if (respuesta === 'acepta') {
            const tipo = c.ofrecido === 'reponer' ? 'reposicion' : 'descuento';
            const r = this.resolverContingencia(id, tipo, { destino: c.destino });
            if (r.ok) {
                const R = r.contingencia.resolucion;
                R.por = 'Cliente';
                R.nota = 'Cliente aceptó · ' + (R.nota || '');
            }
            return r;
        }

        /* Rechaza: disculpa con cupón del 10% y la pieza dañada va a liquidación.
           El pedido se cancela porque el cliente no se queda con la pieza. */
        const cupon = this.emitirCupon(10, o, 'Disculpa · ' + c.reference);
        c.cupon = cupon;
        c.destino = 'liquidacion';
        if (o) {
            const ahora = new Date().toISOString();
            o.state = 'cancelado';
            o.prev_state = null;
            o.cancel_motivo = 'contingencia';
            o.cancel_quien = 'negocio';
            o.cancelled_at = ahora;
            o.updated_at = ahora;
            o.history.push({
                date: ahora, from: 'contingencia', to: 'cancelado', user: 'Administrador',
                note: 'El cliente rechazó la oferta · cupón ' + cupon.codigo + ' (10%)'
            });
            this.saveOrders(true);
        }

        c.estado = 'resuelta';
        c.resuelto_en = new Date().toISOString();
        c.resolucion = {
            tipo: 'rechazo', resuelto_en: c.resuelto_en, por: 'Cliente',
            cupon_pct: 10, cupon_codigo: cupon.codigo,
            nota: 'Rechazó la oferta · cupón 10% ' + cupon.codigo + ' · pieza a liquidación'
        };
        this.saveContingencias(true);
        return { ok: true, contingencia: c, order: o, cupon };
    },

    /* ---------------- notas de crédito ---------------- */
    crearNotaCredito(order, pct, motivo, base) {
        const valor = base != null && base > 0 ? base : order.total;
        const nota = {
            id: 'nc-' + Date.now().toString(36),
            codigo: 'NC-' + Math.random().toString(36).slice(2, 7).toUpperCase(),
            cliente: order.customer_name,
            telefono: order.customer_phone,
            pedido: order.reference,
            porcentaje: pct,
            monto_max: round2(valor * pct / 100),
            motivo: motivo || '',
            creada: new Date().toISOString(),
            vence: new Date(Date.now() + 90 * 86400e3).toISOString(),
            usada: false
        };
        this.notas.unshift(nota);
        this.saveNotas(true);
        return nota;
    },

    /* ---------------- bodega de dañados ---------------- */
    bodegaDanados() {
        const pilas = { liquidacion: [], devolucion: [], merma: [] };
        let costoMerma = 0, costoLiq = 0, pendientes = 0;

        this.contingencias.forEach(c => {
            const destino = c.destino || 'merma';
            const prod = this.product(c.productId);
            const costo = prod ? round2(prod.cost_price * c.qty) : 0;

            if (c.estado !== 'resuelta') pendientes++;

            if (!pilas[destino]) pilas[destino] = [];
            pilas[destino].push(Object.assign({}, c, { costo }));

            if (destino === 'merma') costoMerma += costo;
            if (destino === 'liquidacion') costoLiq += costo;
        });

        return { pilas, costoMerma: round2(costoMerma), costoLiq: round2(costoLiq), pendientes };
    },

    /* ---------------- mensaje al cliente ---------------- */
    mensajeCliente(c) {
        const nombre = (this.order(c.order_id) || {}).customer_name || 'cliente';
        const op = c.oferta || {};
        const pct = op.descuento_pct || 10;
        const f = op.nueva_fecha;
        const lineas = [];

        lineas.push('Hola ' + nombre.split(' ')[0] + ', te escribimos de Baratuss.');
        lineas.push('');
        lineas.push('Tu pedido ' + c.reference + ' (' + c.name + ' · ' + c.variant + ') llegó con un detalle: ' +
            ((CAUSAS[c.causa] || {}).label || c.causa).toLowerCase() + '.');
        lineas.push('Te mandamos la foto para que veas cómo llegó.');
        lineas.push('');

        if (c.ofrecido === 'reponer') {
            lineas.push('Te reponemos la pieza sin costo: la entrega sería el ' +
                (f ? f.date + ' a las ' + f.slot : 'mismo día de la semana siguiente') + '.');
            lineas.push('Si preferís, te la dejamos con ' + pct + '% de descuento y te la quedás así.');
        } else {
            lineas.push('Te ofrecemos ' + pct + '% de descuento y te la dejamos con la fecha de entrega que ya tenías.');
            if (op.reponer) lineas.push('Si preferís, te reponemos la pieza sin costo.');
        }

        lineas.push('');
        lineas.push('Si ninguna te sirve, te devolvemos el dinero y te dejamos un cupón del 10% para tu próxima compra.');
        lineas.push('');
        lineas.push('Contestanos con lo que prefieras y lo resolvemos hoy mismo. 🙌');
        return lineas.join('\n');
    }
});
