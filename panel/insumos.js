/* ============================================================
   INSUMOS — lo que se gasta empacando
   ------------------------------------------------------------
   Las bolsas, etiquetas, papel y cinta NO son mercancía:
     · no se venden,
     · no tienen precio de venta,
     · su capital va APARTE del capital invertido en productos.
   Por eso viven en su propia tabla y no dentro de `products`.

   Cada pedido embalado consume:
     1 bolsa (pequeña o grande, según volumen) + 1 etiqueta térmica
   ============================================================ */

const INSUMOS_KEY = 'muestra_insumos_v1';
const INSUMOS_MOV_KEY = 'muestra_insumos_movs_v1';

/* Semilla: precios de compra reales de El Salvador, en USD */
const INSUMOS_SEED = [
    {
        id: 'ins-bol-peq', sku: 'INS-BOL-PEQ', nombre: 'Bolsa kraft pequeña',
        tipo: 'bolsa', talla: 'pequena', unidad_compra: 'ciento', contenido: 100,
        stock: 300, costo_pieza: 0.045, proveedor: 'Distribuidora La Bolsa',
        minimo: 100, por_pedido: 1, activo: true
    },
    {
        id: 'ins-bol-gra', sku: 'INS-BOL-GRA', nombre: 'Bolsa kraft grande',
        tipo: 'bolsa', talla: 'grande', unidad_compra: 'ciento', contenido: 100,
        stock: 180, costo_pieza: 0.075, proveedor: 'Distribuidora La Bolsa',
        minimo: 60, por_pedido: 1, activo: true
    },
    {
        id: 'ins-eti-ter', sku: 'INS-ETI-TER', nombre: 'Etiqueta térmica 100×100',
        tipo: 'etiqueta', talla: null, unidad_compra: 'rollo', contenido: 500,
        stock: 412, costo_pieza: 0.024, proveedor: 'Impresos Cuscatlán',
        minimo: 150, por_pedido: 1, activo: true
    },
    {
        id: 'ins-pap-sed', sku: 'INS-PAP-SED', nombre: 'Papel de seda',
        tipo: 'papel', talla: null, unidad_compra: 'ciento', contenido: 100,
        stock: 240, costo_pieza: 0.032, proveedor: 'Distribuidora La Bolsa',
        minimo: 100, por_pedido: 0, activo: true
    },
    {
        id: 'ins-stk-mar', sku: 'INS-STK-MAR', nombre: 'Sticker de marca',
        tipo: 'sticker', talla: null, unidad_compra: 'ciento', contenido: 100,
        stock: 64, costo_pieza: 0.015, proveedor: 'Impresos Cuscatlán',
        minimo: 100, por_pedido: 0, activo: true
    },
    {
        id: 'ins-cin-adh', sku: 'INS-CIN-ADH', nombre: 'Cinta adhesiva',
        tipo: 'cinta', talla: null, unidad_compra: 'unidad', contenido: 1,
        stock: 4, costo_pieza: 0.75, proveedor: 'Ferretería El Tornillo',
        minimo: 2, por_pedido: 0, activo: true
    }
];

const Insumos = {

    _esc(s) { return typeof esc === 'function' ? esc(s) : String(s == null ? '' : s); },
    _money(n) { return typeof money === 'function' ? money(n) : '$' + (Number(n) || 0).toFixed(2); },

    TIPO_ICON: {
        bolsa: '🛍️', etiqueta: '🏷️', papel: '📄', sticker: '✨', cinta: '📎', otro: '📦'
    },

    /* ---------------- datos ---------------- */
    cargar(forzar) {
        /* Si el servidor ya trajo los insumos, no se pisan con la copia local */
        if (!forzar && Array.isArray(Store.insumos) && Store.insumos.length) {
            try {
                const raw = localStorage.getItem(INSUMOS_MOV_KEY);
                Store.insumosMovs = raw ? JSON.parse(raw) : [];
            } catch (e) { Store.insumosMovs = []; }
            return Store.insumos.length;
        }
        try {
            const raw = localStorage.getItem(INSUMOS_KEY);
            if (raw) {
                const l = JSON.parse(raw);
                if (Array.isArray(l) && l.length) { Store.insumos = l; }
                else throw new Error('formato');
            } else {
                Store.insumos = JSON.parse(JSON.stringify(INSUMOS_SEED));
                this.guardar(true);
            }
        } catch (e) {
            Store.insumos = JSON.parse(JSON.stringify(INSUMOS_SEED));
            this.guardar(true);
        }
        try {
            const raw = localStorage.getItem(INSUMOS_MOV_KEY);
            Store.insumosMovs = raw ? JSON.parse(raw) : [];
        } catch (e) { Store.insumosMovs = []; }
        return Store.insumos.length;
    },

    guardar(silencioso) {
        try { localStorage.setItem(INSUMOS_KEY, JSON.stringify(Store.insumos || [])); } catch (e) { }
        try { localStorage.setItem(INSUMOS_MOV_KEY, JSON.stringify((Store.insumosMovs || []).slice(0, 300))); } catch (e) { }
        if (!silencioso && typeof Sync !== 'undefined') Sync.empujar();
    },

    /* ---------------- cálculos ---------------- */
    capital() {
        return (Store.insumos || []).reduce((a, i) => a + (i.stock * i.costo_pieza), 0);
    },

    /* Mezcla real de bolsas: qué proporción de los pedidos embalados
       en los últimos 30 días salió en bolsa grande. Sin historia, 30%. */
    mezcla() {
        const desde = Date.now() - 30 * 86400e3;
        const emb = (Store.orders || []).filter(o =>
            o.packed_at && new Date(o.packed_at).getTime() > desde);
        if (emb.length < 10) return { grande: 0.3, pequena: 0.7, muestra: 0 };
        const g = emb.filter(o => this.tallaBolsa(o) === 'grande').length;
        return { grande: g / emb.length, pequena: 1 - g / emb.length, muestra: emb.length };
    },

    /* Cuántos pedidos alcanzan: manda el insumo más escaso, pero pesando
       la mezcla real (no cuenta todas las bolsas grandes como si fueran
       a usarse en todos los pedidos). */
    alcanzaPedidos() {
        const ins = Store.insumos || [];
        const peq = ins.find(i => i.tipo === 'bolsa' && i.talla === 'pequena' && i.activo);
        const gra = ins.find(i => i.tipo === 'bolsa' && i.talla === 'grande' && i.activo);
        const eti = ins.find(i => i.tipo === 'etiqueta' && i.activo);
        const mz = this.mezcla();
        const topes = [];

        if (peq && mz.pequena > 0) topes.push(peq.stock / mz.pequena);
        if (gra && mz.grande > 0) topes.push(gra.stock / mz.grande);
        if (eti) topes.push(eti.stock);
        (ins || []).filter(i => i.por_pedido > 0 && i.activo && i.tipo !== 'bolsa' && i.tipo !== 'etiqueta')
            .forEach(i => topes.push(i.stock / i.por_pedido));

        if (!topes.length) return 0;
        return Math.floor(Math.min.apply(null, topes));
    },

    bajoMinimo() {
        return (Store.insumos || []).filter(i => i.activo && i.stock <= (i.minimo || 0));
    },

    /* La bolsa sale del volumen, no del monto: calzado siempre grande */
    tallaBolsa(order) {
        if (!order || !order.items) return 'pequena';
        const piezas = arr(order.items).reduce((a, i) => a + (i.qty || 0), 0);
        const hayCalzado = order.items.some(i => {
            const p = Store.product(i.productId);
            return p && p.category === 'calzado';
        });
        if (hayCalzado) return 'grande';
        return piezas >= 3 ? 'grande' : 'pequena';
    },

    /* ---------------- consumo ---------------- */
    consumirPedido(order, tallaManual) {
        if (!Store.insumos || !Store.insumos.length) this.cargar();

        const talla = tallaManual || this.tallaBolsa(order);
        const bolsa = (Store.insumos || []).find(i => i.tipo === 'bolsa' && i.talla === talla && i.activo);
        const etiqueta = (Store.insumos || []).find(i => i.tipo === 'etiqueta' && i.activo);

        const salida = [];
        [bolsa, etiqueta].forEach(ins => {
            if (!ins) return;
            const cant = 1;
            const antes = ins.stock;
            ins.stock = Math.max(0, ins.stock - cant);
            salida.push({ sku: ins.sku, nombre: ins.nombre, cant, antes, despues: ins.stock });
        });

        if (salida.length) {
            Store.insumosMovs = Store.insumosMovs || [];
            salida.forEach(mv => {
                Store.insumosMovs.unshift({
                    fecha: new Date().toISOString(),
                    tipo: 'salida',
                    sku: mv.sku,
                    nombre: mv.nombre,
                    cant: mv.cant,
                    ref: order.reference,
                    nota: 'Embalaje de ' + order.reference
                });
            });
            this.guardar();
        }

        return { talla, salida };
    },

    entrada(id, cant) {
        const ins = (Store.insumos || []).find(i => i.id === id);
        if (!ins) return { ok: false, error: 'Insumo no encontrado' };
        const n = Number(cant);
        if (!n || n <= 0) return { ok: false, error: 'Cantidad inválida' };
        ins.stock += n;
        Store.insumosMovs = Store.insumosMovs || [];
        Store.insumosMovs.unshift({
            fecha: new Date().toISOString(), tipo: 'entrada',
            sku: ins.sku, nombre: ins.nombre, cant: n, ref: null, nota: 'Compra de insumo'
        });
        this.guardar();
        return { ok: true, insumo: ins };
    },

    /* ---------------- vista ---------------- */
    render() {
        const cont = document.getElementById('insumosRoot');
        if (!cont) return;
        if (!Store.insumos) this.cargar();

        const lista = (Store.insumos || []).slice();
        const capital = this.capital();
        const alcanza = this.alcanzaPedidos();
        const bajos = this.bajoMinimo();

        const kpis = `
            <div class="kpi-row">
                <div class="kpi kpi--good">
                    <div class="kpi__label">Capital en insumos</div>
                    <div class="kpi__value">${this._money(capital)}</div>
                    <div class="kpi__sub">aparte del capital en mercancía</div>
                </div>
                <div class="kpi">
                    <div class="kpi__label">Alcanza para</div>
                    <div class="kpi__value">${lista.length ? alcanza : '—'}</div>
                    <div class="kpi__sub">${lista.length ? 'bolsa + etiqueta · ' + Math.round(this.mezcla().grande * 100) + '% grande' : 'sin insumos cargados'}</div>
                </div>
                <div class="kpi ${bajos.length ? 'kpi--bad' : ''}">
                    <div class="kpi__label">Bajo el mínimo</div>
                    <div class="kpi__value">${bajos.length}</div>
                    <div class="kpi__sub">${bajos.length ? 'hay que reponer' : 'todo en orden'}</div>
                </div>
            </div>`;

        const filas = lista.map(i => {
            const alcanzaIns = i.por_pedido > 0 ? Math.floor(i.stock / i.por_pedido) : null;
            const bajo = i.activo && i.stock <= (i.minimo || 0);
            const compra = i.unidad_compra === 'unidad' ? 'unidad' : i.unidad_compra + ' (' + i.contenido + ')';
            return `<tr class="${bajo ? 'ins-row--bajo' : ''}">
                <td class="ins-sku">${this._esc(i.sku)}</td>
                <td>
                    <b>${this.TIPO_ICON[i.tipo] || '📦'} ${this._esc(i.nombre)}</b>
                    ${i.talla === 'grande' ? '<span class="ins-tag">grande</span>' : ''}
                    ${i.talla === 'pequena' ? '<span class="ins-tag">pequeña</span>' : ''}
                    ${i.por_pedido > 0 ? '<span class="ins-tag ins-tag--auto">automático</span>' : ''}
                </td>
                <td>${this._esc(compra)}</td>
                <td class="num"><b>${i.stock}</b> pza</td>
                <td class="num">${alcanzaIns === null ? '—' : alcanzaIns + ' pedidos'}</td>
                <td class="num">${this._money(i.costo_pieza)}</td>
                <td class="num">${i.minimo}</td>
                <td style="text-align:right;white-space:nowrap;">
                    <button class="btn btn--ghost btn--xs" data-ins-add="${i.id}">＋ Entrada</button>
                </td>
            </tr>`;
        }).join('');

        cont.innerHTML = `
            <div class="page-head">
                <div>
                    <h1>Insumos</h1>
                    <p>Bolsas, etiquetas y papel: lo que se gasta empacando. Solo aparece lo que cargues vos.</p>
                </div>
                <div><button class="btn btn--primary btn--sm" id="insNuevo">＋ Agregar insumo</button></div>
            </div>

            <div class="card" id="insFormCaja" hidden style="margin-bottom:14px">
                <div class="card__head"><h3>Nuevo insumo</h3><span class="muted">Lo que comprás para empacar</span></div>
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px 14px;padding:14px 16px">
                    <label class="cmp-lab">Nombre
                        <input id="insNombre" class="cmp-in" placeholder="Bolsa kraft 25×35"></label>
                    <label class="cmp-lab">Categoría
                        <select id="insCat" class="cmp-in">
                            <option value="empaque">Empaque</option>
                            <option value="etiqueta">Etiqueta</option>
                            <option value="marca">Marca</option>
                            <option value="otro">Otro</option>
                        </select></label>
                    <label class="cmp-lab">Se mide en
                        <select id="insUnidad" class="cmp-in">
                            <option value="unidad">Unidad</option>
                            <option value="rollo">Rollo</option>
                            <option value="hoja">Hoja</option>
                            <option value="metro">Metro</option>
                        </select></label>
                    <label class="cmp-lab">Cuántos tenés
                        <input id="insStock" class="cmp-in cmp-in--n" type="number" min="0" step="1" value="0"></label>
                    <label class="cmp-lab">Mínimo para avisar
                        <input id="insMin" class="cmp-in cmp-in--n" type="number" min="0" step="1" value="0"></label>
                    <label class="cmp-lab">Costo por unidad
                        <input id="insCosto" class="cmp-in cmp-in--n" type="number" min="0" step="0.01" value="0"></label>
                </div>
                <div style="display:flex;gap:8px;justify-content:flex-end;padding:0 16px 16px">
                    <button class="btn btn--ghost" id="insCancelar">Cancelar</button>
                    <button class="btn btn--primary" id="insGuardar">Guardar insumo</button>
                </div>
            </div>
            ${kpis}
            <div class="card">
                <div class="card__head">
                    <h3>Insumos de embalaje</h3>
                    <span class="muted">El capital de aquí no se suma al de mercancía</span>
                </div>
                <div class="tbl-wrap">
                    <table class="tbl tbl--ins" id="insTable">
                        <thead>
                            <tr>
                                <th>SKU</th>
                                <th>Insumo</th>
                                <th>Se compra por</th>
                                <th class="num">Stock</th>
                                <th class="num">Alcanza</th>
                                <th class="num">Costo pza</th>
                                <th class="num">Mínimo</th>
                                <th></th>
                            </tr>
                        </thead>
                        <tbody>${lista.length ? filas : `<tr><td colspan="8" style="padding:26px 14px;text-align:center">
                            <div style="font-size:.9rem;font-weight:700;margin-bottom:4px">No hay insumos cargados</div>
                            <div class="muted" style="font-size:.78rem">No inventamos ninguno: acá solo aparece lo que vos cargues.
                            Si querés controlar bolsas, etiquetas o cinta, agregalos con el botón de arriba.</div>
                        </td></tr>`}</tbody>
                    </table>
                </div>
            </div>
            <div class="ins-nota">
                🛍️ <b>Bolsa según el pedido:</b> 1–2 piezas → pequeña · 3 o más → grande · calzado → siempre grande.
                Se sugiere sola al embalar y se puede cambiar en el detalle del pedido.
            </div>`;

        cont.querySelectorAll('[data-ins-add]').forEach(b => {
            b.addEventListener('click', () => {
                const ins = (Store.insumos || []).find(i => i.id === b.dataset.insAdd);
                if (!ins) return;
                const txt = prompt('¿Cuántas piezas entran de ' + ins.nombre + '?', String(ins.contenido));
                if (txt === null) return;
                const r = this.entrada(ins.id, txt);
                if (!r.ok) { if (typeof toast === 'function') toast(r.error, true); return; }
                if (typeof toast === 'function') toast('＋ ' + txt + ' de ' + ins.nombre);
                this.render();
            });
        });

        /* ---- formulario para cargar un insumo de verdad ---- */
        const caja = document.getElementById('insFormCaja');
        const bn = document.getElementById('insNuevo');
        if (bn) bn.onclick = () => {
            caja.hidden = !caja.hidden;
            if (!caja.hidden) { const n = document.getElementById('insNombre'); if (n) n.focus(); }
        };
        const bc = document.getElementById('insCancelar');
        if (bc) bc.onclick = () => { caja.hidden = true; };
        const bg = document.getElementById('insGuardar');
        if (bg) bg.onclick = () => this.guardarInsumo();
    },

    _real() {
        try { return window.REAL && REAL.modo() === 'real'; }
        catch (e) { return false; }
    },
    _token() {
        try {
            const s = JSON.parse(localStorage.getItem('panel_sesion_baratuss') || 'null');
            return (s && (s.access_token || s.token)) || null;
        } catch (e) { return null; }
    },

    async guardarInsumo() {
        const v = id => { const el = document.getElementById(id); return el ? el.value : ''; };
        const nombre = String(v('insNombre')).trim();
        if (nombre.length < 3) { if (typeof toast === 'function') toast('Escribí el nombre del insumo', true); return; }

        const fila = {
            sku: 'INS-' + Date.now().toString(36).toUpperCase().slice(-6),
            nombre,
            categoria: v('insCat') || 'otro',
            unidad: v('insUnidad') || 'unidad',
            stock: Number(v('insStock')) || 0,
            minimo: Number(v('insMin')) || 0,
            costo_unitario: Number(v('insCosto')) || 0,
            activo: true
        };
        const btn = document.getElementById('insGuardar');
        if (btn) { btn.disabled = true; btn.textContent = 'Guardando…'; }

        try {
            if (this._real()) {
                const t = this._token();
                if (!t) throw new Error('Iniciá sesión como administradora');
                const r = await fetch(REAL.SB_URL + '/rest/v1/insumos', {
                    method: 'POST',
                    headers: {
                        apikey: REAL.SB_ANON, Authorization: 'Bearer ' + t,
                        'Content-Type': 'application/json', Prefer: 'return=representation'
                    },
                    body: JSON.stringify(fila)
                });
                if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.message || ('Error ' + r.status)); }
                const filas = await REAL.tabla('insumos?select=*&order=id.asc');
                Store.insumos = REAL.mapearInsumos(filas);
            } else {
                Store.insumos = (Store.insumos || []).concat([Object.assign({}, fila, {
                    id: 'ins-' + Date.now(), tipo: fila.categoria, talla: '',
                    unidad_compra: fila.unidad, contenido: 1,
                    costo_pieza: fila.costo_unitario, por_pedido: 0
                })]);
                this.guardar();
            }
            const caja = document.getElementById('insFormCaja');
            if (caja) caja.hidden = true;
            this.render();
            if (typeof toast === 'function') toast('📦 ' + nombre + ' cargado');
        } catch (e) {
            if (typeof toast === 'function') toast('No se pudo guardar: ' + e.message, true);
        } finally {
            if (btn) { btn.disabled = false; btn.textContent = 'Guardar insumo'; }
        }
    }
};

window.Insumos = Insumos;
