/* ============================================================
   POS — Punto de venta (Baratuss)
   Cobrar en un solo lugar: buscar / escanear → carrito → cobrar.
   Todo lo que se guarda pasa por la función de la base (pos_vender),
   que es atómica y evita ventas duplicadas.
   ============================================================ */
const Pos = (() => {
    const FN = REAL.SB_URL + '/functions/v1/pos-vender';
    const IVA_MUL = 1.16955;
    const IVA_SUM = 0.25;

    let carrito = [];       // {id, sku, nombre, precio, qty, talla, tallas, stock, foto}
    let metodo = 'efectivo';
    let descuento = 0;
    let cliente = null;     // {nombre, telefono, referencia}
    let cobrando = false;
    let ultimoTicket = null;
    let streamScan = null, detector = null, scanning = false;

    const $ = (id) => document.getElementById(id);
    const money = (n) => '$' + Number(n || 0).toFixed(2);
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    function precioFinal(base) {
        return Math.round((Number(base || 0) * IVA_MUL + IVA_SUM) * 20) / 20;
    }

    async function token() {
        try {
            const s = JSON.parse(localStorage.getItem('panel_sesion_baratuss') || 'null');
            return (s && (s.access_token || s.token)) || null;
        } catch (_e) { return null; }
    }

    async function api(cuerpo) {
        const t = await token();
        if (!t) throw new Error('Tu sesión caducó. Volvé a entrar al panel.');
        const r = await fetch(FN, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + t },
            body: JSON.stringify(cuerpo)
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || 'Error del servidor');
        return d;
    }

    // ────────────────────────── CARRITO ──────────────────────────
    function totales() {
        const sub = carrito.reduce((s, l) => s + l.precio * l.qty, 0);
        const desc = Math.round(sub * descuento * 100) / 100;
        return { sub, desc, total: Math.max(0, sub - desc) };
    }

    function pintarCarrito() {
        const caja = $('posCarrito');
        if (!caja) return;

        if (!carrito.length) {
            caja.innerHTML = '<div class="pos-vacio">Todavía no agregaste nada.<br>Escaneá el código o buscá el producto arriba.</div>';
        } else {
            caja.innerHTML = carrito.map((l, i) => `
                <div class="pos-linea">
                    <div>
                        <div class="pos-linea-nom">${esc(l.nombre)}</div>
                        <div class="pos-linea-sub">${esc(l.sku || '')} · ${money(l.precio)} c/u</div>
                    </div>
                    <div class="pos-qty">
                        <button type="button" data-menos="${i}">−</button>
                        <span>${l.qty}</span>
                        <button type="button" data-mas="${i}">+</button>
                    </div>
                    ${(l.tallas && l.tallas.length) ? `
                        <select class="pos-talla" data-talla="${i}">
                            <option value="">Talla…</option>
                            ${l.tallas.map(t => `<option value="${esc(t)}" ${l.talla === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}
                        </select>` : '<span></span>'}
                    <div class="pos-linea-total">${money(l.precio * l.qty)}</div>
                    <button class="pos-quitar" type="button" data-quitar="${i}" title="Quitar">✕</button>
                </div>`).join('');
        }

        const t = totales();
        $('posSubtotal').textContent = money(t.sub);
        $('posDescuento').textContent = t.desc ? '−' + money(t.desc) : money(0);
        $('posTotal').textContent = money(t.total);

        const faltaTalla = carrito.some(l => (l.tallas && l.tallas.length) && !l.talla);
        const btn = $('posCobrar');
        btn.disabled = cobrando || !carrito.length || faltaTalla;
        btn.textContent = cobrando ? 'Registrando…' : (faltaTalla ? 'Elegí la talla' : 'Cobrar ' + money(t.total));

        pintarCambio();
    }

    function pintarCambio() {
        const caja = $('posCambio');
        if (!caja) return;
        const t = totales();
        if (metodo !== 'efectivo') { caja.innerHTML = ''; return; }
        const rec = Number(($('posRecibido') || {}).value || 0);
        caja.innerHTML = rec > 0 ? `<div class="pos-total-row"><span>Cambio</span><b>${money(Math.max(0, rec - t.total))}</b></div>` : '';
    }

    function agregar(p) {
        if (!p.activo) { aviso('Ese producto está pausado y no se puede vender.', 'error'); return; }
        if (p.reservado) { aviso('Esa pieza está reservada por una compra en línea.', 'error'); return; }
        if (Number(p.stock) <= 0) { aviso('No queda disponibilidad de ' + p.nombre + '.', 'error'); return; }

        const ya = carrito.find(l => l.id === p.id);
        if (ya) {
            if (ya.qty + 1 > Number(p.stock)) { aviso('Solo hay ' + p.stock + ' de ' + p.nombre + '.', 'error'); return; }
            ya.qty++;
        } else {
            carrito.push({
                id: p.id, sku: p.sku, nombre: p.nombre,
                precio: precioFinal(p.precio), qty: 1, talla: null,
                tallas: Array.isArray(p.tallas) ? p.tallas : [],
                stock: Number(p.stock), foto: p.foto
            });
        }
        pintarCarrito();
    }

    // ────────────────────────── BUSCAR ──────────────────────────
    let tBusca = null;
    async function buscar(q) {
        const caja = $('posResultados');
        if (!q || q.trim().length < 1) { caja.innerHTML = ''; return; }
        try {
            const d = await api({ accion: 'buscar', q: q.trim() });
            const lista = d.productos || [];
            if (!lista.length) {
                caja.innerHTML = '<div class="pos-vacio">No hay coincidencias. Revisá el código o el nombre.</div>';
                return;
            }
            caja.innerHTML = lista.map((p, i) => {
                const sin = !p.activo || p.stock <= 0 || p.reservado;
                return `<div class="pos-res-item" data-idx="${i}" data-sin="${sin ? 1 : 0}">
                    ${p.foto ? `<img class="pos-res-foto" src="${esc(p.foto)}" alt="">` : '<div class="pos-res-foto">👗</div>'}
                    <div>
                        <div class="pos-res-nom">${esc(p.nombre)}</div>
                        <div class="pos-res-sku">${esc(p.sku || 'sin SKU')}${p.tallas && p.tallas.length ? ' · ' + p.tallas.join(' / ') : ''}</div>
                    </div>
                    <div class="pos-res-precio">${money(precioFinal(p.precio))}</div>
                    <div class="pos-res-stock" data-cero="${p.stock <= 0 ? 1 : 0}">${p.stock > 0 ? p.stock + ' disp.' : 'agotado'}</div>
                    <button class="pos-etq" type="button" data-etq="${i}" title="Imprimir etiqueta">🏷</button>
                </div>`;
            }).join('');
            caja._lista = lista;

            // Escaneo: si el texto coincide con un SKU exacto, se agrega solo
            const exacto = lista.find(p => String(p.sku || '').toLowerCase() === q.trim().toLowerCase());
            if (exacto && !exacto.reservado && exacto.stock > 0 && exacto.activo) {
                agregar(exacto);
                $('posBuscar').value = '';
                caja.innerHTML = '';
            }
        } catch (e) {
            caja.innerHTML = `<div class="pos-vacio">${esc(e.message)}</div>`;
        }
    }

    function aviso(texto, tipo) {
        const el = $('posMsg');
        if (!el) return;
        el.className = 'pos-msg ' + (tipo === 'error' ? 'pos-msg--error' : 'pos-msg--ok');
        el.textContent = texto;
        clearTimeout(aviso._t);
        aviso._t = setTimeout(() => { el.textContent = ''; }, 5000);
    }

    // ────────────────────────── COBRAR ──────────────────────────
    async function cobrar() {
        if (cobrando || !carrito.length) return;
        const t = totales();
        if (t.total <= 0) { aviso('El total no puede ser cero.', 'error'); return; }

        cobrando = true;
        pintarCarrito();
        try {
            const idem = 'POS-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
            const d = await api({
                accion: 'vender',
                items: carrito.map(l => ({ id: l.id, qty: l.qty, talla: l.talla })),
                metodo,
                recibido: metodo === 'efectivo' ? Number(($('posRecibido') || {}).value || 0) : null,
                cliente: {
                    nombre: (cliente && cliente.nombre) || 'Consumidor final',
                    telefono: (cliente && cliente.telefono) || '',
                    referencia: ($('posReferencia') || {}).value || ''
                },
                descuento_pct: descuento * 100,
                motivo: ($('posMotivo') || {}).value || null,
                idem
            });

            if (!d || d.ok === false) throw new Error((d && d.error) || 'No se pudo registrar la venta');

            ultimoTicket = d;
            pintarTicket(d);
            carrito = []; cliente = null; descuento = 0;
            if ($('posRecibido')) $('posRecibido').value = '';
            if ($('posReferencia')) $('posReferencia').value = '';
            if ($('posMotivo')) $('posMotivo').value = '';
            if ($('posCliente')) $('posCliente').value = '';
            marcarDescuento(0);
            $('posBuscar').value = '';
            $('posResultados').innerHTML = '';
            aviso('✅ Venta ' + d.reference + ' registrada. Cambio: ' + money(d.cambio || 0), 'ok');
            cargarCaja();
        } catch (e) {
            aviso('No se registró: ' + e.message, 'error');
        } finally {
            cobrando = false;
            pintarCarrito();
        }
    }

    function pintarTicket(d) {
        const caja = $('posTicket');
        if (!caja) return;
        const fecha = new Date();
        caja.className = 'pos-ticket pos-ticket--on';
        caja.innerHTML = `
            <h2>Baratuss · Venta ${esc(d.reference)}</h2>
            <div class="pos-tk-sub">${fecha.toLocaleString('es-SV')} · ${esc(d.operador || '')}</div>
            <table>
                ${(d.items || []).map(i => `<tr><td>${esc(i.name)}${i.talla ? ' · ' + esc(i.talla) : ''} ×${i.qty}</td><td style="text-align:right">${money(Number(i.precio) * i.qty)}</td></tr>`).join('')}
                <tr><td>Pago</td><td style="text-align:right">${esc(d.metodo || '')}</td></tr>
                ${d.descuento ? `<tr><td>Descuento</td><td style="text-align:right">−${money(d.descuento)}</td></tr>` : ''}
                ${(d.cambio || 0) > 0 ? `<tr><td>Cambio</td><td style="text-align:right">${money(d.cambio)}</td></tr>` : ''}
            </table>
            <div class="pos-tk-total">${money(d.total)}</div>
            <div class="pos-qr">
                ${Etiqueta.qrSVG(d.reference, 180)}
                <div>Ese cuadrito es el <b>QR de la venta</b>: guarda el número <b>${esc(d.reference)}</b>.<br>
                Al escanearlo, el lector lo escribe igual que si lo teclees.</div>
            </div>
            <div class="pos-tk-acciones">
                <button class="btn btn--dark btn--xs" type="button" id="posImprimir">🖨 Imprimir ticket</button>
                <button class="btn btn--xs" type="button" id="posEtiquetas">🏷 Etiquetas</button>
                <button class="btn btn--xs" type="button" id="posNueva">Nueva venta</button>
            </div>`;

        const imp = $('posImprimir');
        if (imp) imp.onclick = () => Etiqueta.ticket(d);

        const etq = $('posEtiquetas');
        if (etq) etq.onclick = () => {
            const items = d.items || [];
            const chica = confirm('¿Etiquetas chicas (50×30, solo código)?\nAceptar = chica · Cancelar = grande (100×100)');
            let i = 0;
            const siguiente = () => {
                if (i >= items.length) return;
                const it = items[i++];
                Etiqueta.etiqueta({
                    id: it.id, nombre: it.name, sku: it.sku || '', precio: Number(it.precio),
                    tallas: it.talla ? [it.talla] : []
                }, { copias: 1, tamano: chica ? 'chica' : 'grande' });
                setTimeout(siguiente, 1400);   // una por una, para no atropellar la impresora
            };
            siguiente();
        };

        const nv = $('posNueva');
        if (nv) nv.onclick = () => {
            caja.className = 'pos-ticket';
            $('posBuscar').focus();
        };
    }

    // ────────────────────────── CAJA ──────────────────────────
    async function cargarCaja() {
        const caja = $('posCaja');
        if (!caja) return;
        if (!(await token())) { caja.innerHTML = ''; return; }
        try {
            const d = await api({ accion: 'caja' });
            const cerrada = d.cierre && d.cierre.id;
            caja.innerHTML = `
                <div class="pos-label">Caja de hoy ${cerrada ? '· CERRADA' : ''}</div>
                <div class="pos-total-row"><span>Efectivo</span><b>${money(d.efectivo)}</b></div>
                <div class="pos-total-row"><span>Transferencia</span><b>${money(d.transferencia)}</b></div>
                <div class="pos-total-row"><span>Ventas</span><b>${d.ventas || 0}</b></div>
                ${cerrada
                    ? `<div class="pos-total-row" style="color:#1d7a3d"><span>Cierre</span><b>${money(d.cierre.contado)} · ${Number(d.cierre.diferencia) === 0 ? 'cuadra' : (Number(d.cierre.diferencia) > 0 ? 'sobra ' + money(d.cierre.diferencia) : 'falta ' + money(Math.abs(d.cierre.diferencia)))}</b></div>
                       <button class="btn btn--xs" type="button" id="posVerCierre" style="margin-top:8px">Ver cierre</button>`
                    : `<button class="btn btn--dark btn--xs" type="button" id="posCerrarCaja" style="margin-top:8px">Cerrar caja del día</button>`}`;

            const bc = $('posCerrarCaja');
            if (bc) bc.onclick = () => abrirCierre(d);
            const vc = $('posVerCierre');
            if (vc) vc.onclick = () => Etiqueta.cierre(d.cierre);
        } catch (e) {
            caja.innerHTML = `<div class="pos-msg pos-msg--error">${esc(e.message)}</div>`;
        }
    }

    function abrirCierre(d) {
        const m = $('posCierreModal');
        if (!m) return;
        m.classList.add('pos-modal--on');
        $('posCierreEsp').textContent = money(d.efectivo);
        $('posCierreContado').value = '';
        $('posCierreNotas').value = '';
        $('posCierreMsg').textContent = '';
        setTimeout(() => $('posCierreContado').focus(), 100);
    }

    async function cerrarCaja() {
        const contado = Number(($('posCierreContado') || {}).value);
        if (!isFinite(contado) || contado < 0) { $('posCierreMsg').textContent = 'Escribí cuánto contaste.'; return; }
        const btn = $('posCierreOk');
        btn.disabled = true;
        try {
            const d = await api({ accion: 'cerrar-caja', contado, notas: ($('posCierreNotas') || {}).value });
            if (!d || d.ok === false) throw new Error((d && d.error) || 'No se pudo cerrar');
            $('posCierreModal').classList.remove('pos-modal--on');
            aviso('✅ Caja cerrada. ' + (Number(d.diferencia) === 0 ? 'Cuadra exacto.' : (Number(d.diferencia) > 0 ? 'Sobra ' + money(d.diferencia) : 'Falta ' + money(Math.abs(d.diferencia)))), 'ok');
            Etiqueta.cierre(d);
            cargarCaja();
        } catch (e) {
            $('posCierreMsg').textContent = 'No se cerró: ' + e.message;
        } finally {
            btn.disabled = false;
        }
    }

    function marcarDescuento(pct) {
        descuento = pct;
        document.querySelectorAll('.pos-chip[data-desc]').forEach(b => {
            b.classList.toggle('pos-chip--on', Number(b.dataset.desc) === pct * 100);
        });
        const caja = $('posDescCaja');
        if (caja) caja.style.display = pct > 0 ? '' : 'none';
        pintarCarrito();
    }

    // ────────────────────────── ESCANEAR CON CÁMARA ──────────────────────────
    async function abrirEscaner() {
        const modal = $('posScanModal');
        const video = $('posScanVideo');
        const msg = $('posScanMsg');
        if (!modal || !video) return;

        msg.className = 'pos-msg';
        msg.textContent = '';
        modal.classList.add('pos-modal--on');

        const sinLector = !('BarcodeDetector' in window);
        if (sinLector) {
            msg.className = 'pos-msg pos-msg--error';
            msg.textContent = 'Este navegador no sabe leer códigos con la cámara. Probá en Chrome o Edge, o escribí el nombre o el SKU.';
        }

        try {
            streamScan = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } });
            video.srcObject = streamScan;
            await video.play();

            if (!sinLector) {
                detector = new window.BarcodeDetector({
                    formats: ['code_39', 'code_128', 'qr_code', 'ean_13', 'upc_a', 'itf']
                });
                scanning = true;
                cicloEscaneo();
            }
        } catch (e) {
            msg.className = 'pos-msg pos-msg--error';
            msg.textContent = 'No se pudo abrir la cámara: ' + (e && e.message ? e.message : e);
        }
    }

    async function cicloEscaneo() {
        if (!scanning) return;
        const video = $('posScanVideo');
        try {
            const codigos = await detector.detect(video);
            if (codigos && codigos.length) {
                const leido = String(codigos[0].rawValue || '').trim();
                cerrarEscaner();
                if (leido) {
                    const q = $('posBuscar');
                    q.value = leido;
                    await buscar(leido);
                    q.value = '';
                }
                return;
            }
        } catch (_e) { /* sigue intentando */ }
        setTimeout(cicloEscaneo, 300);
    }

    function cerrarEscaner() {
        scanning = false;
        if (streamScan) {
            streamScan.getTracks().forEach(t => { try { t.stop(); } catch (_e) { } });
            streamScan = null;
        }
        const v = $('posScanVideo');
        if (v) { try { v.srcObject = null; } catch (_e) { } }
        const m = $('posScanModal');
        if (m) m.classList.remove('pos-modal--on');
    }

    // ────────────────────────── INIT ──────────────────────────
    function bind() {
        const q = $('posBuscar');
        if (!q) return;

        q.addEventListener('input', () => {
            clearTimeout(tBusca);
            const v = q.value;
            tBusca = setTimeout(() => buscar(v), 220);
        });

        q.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            clearTimeout(tBusca);
            buscar(q.value);
        });

        $('posResultados').addEventListener('click', (e) => {
            const etq = e.target.closest('[data-etq]');
            if (etq) {
                e.stopPropagation();
                const lista = $('posResultados')._lista || [];
                const p = lista[Number(etq.dataset.etq)];
                if (!p) return;
                const copias = Number(prompt('¿Cuántas etiquetas? (chica = 50×30 mm, grande = 100×100 mm)\nEscribí el número y elegí el tamaño abajo.', '1') || 1);
                if (!copias) return;
                const chica = confirm('¿Etiqueta chica (50×30, solo código de barras)?\nAceptar = chica · Cancelar = grande (100×100)');
                Etiqueta.etiqueta(p, { copias, tamano: chica ? 'chica' : 'grande' });
                return;
            }
            const it = e.target.closest('.pos-res-item');
            if (!it) return;
            if (it.dataset.sin === '1') { aviso('Ese producto no está disponible.', 'error'); return; }
            const lista = $('posResultados')._lista || [];
            const p = lista[Number(it.dataset.idx)];
            if (p) agregar(p);
        });

        $('posCarrito').addEventListener('click', (e) => {
            const mas = e.target.closest('[data-mas]');
            const menos = e.target.closest('[data-menos]');
            const quitar = e.target.closest('[data-quitar]');
            if (mas) {
                const i = Number(mas.dataset.mas);
                if (carrito[i].qty + 1 > carrito[i].stock) { aviso('Solo hay ' + carrito[i].stock + '.', 'error'); return; }
                carrito[i].qty++; pintarCarrito();
            } else if (menos) {
                const i = Number(menos.dataset.menos);
                carrito[i].qty--;
                if (carrito[i].qty <= 0) carrito.splice(i, 1);
                pintarCarrito();
            } else if (quitar) {
                carrito.splice(Number(quitar.dataset.quitar), 1);
                pintarCarrito();
            }
        });

        $('posCarrito').addEventListener('change', (e) => {
            const sel = e.target.closest('[data-talla]');
            if (!sel) return;
            carrito[Number(sel.dataset.talla)].talla = sel.value || null;
            pintarCarrito();
        });

        document.querySelectorAll('.pos-chip[data-pago]').forEach(b => {
            b.onclick = () => {
                metodo = b.dataset.pago;
                document.querySelectorAll('.pos-chip[data-pago]').forEach(x => x.classList.toggle('pos-chip--on', x === b));
                const ef = $('posEfectivo');
                if (ef) ef.style.display = metodo === 'efectivo' ? '' : 'none';
                const tr = $('posTransfer');
                if (tr) tr.style.display = metodo === 'transferencia' ? '' : 'none';
                pintarCarrito();
            };
        });

        document.querySelectorAll('.pos-chip[data-desc]').forEach(b => {
            b.onclick = () => {
                const pct = Number(b.dataset.desc) / 100;
                if (pct > 0.10) { aviso('Más de 10% requiere motivo; escribilo abajo.', 'error'); }
                marcarDescuento(pct);
            };
        });

        if ($('posRecibido')) $('posRecibido').addEventListener('input', pintarCambio);
        if ($('posCobrar')) $('posCobrar').onclick = cobrar;
        if ($('posScan')) $('posScan').onclick = abrirEscaner;
        if ($('posScanCerrar')) $('posScanCerrar').onclick = cerrarEscaner;
        if ($('posCierreOk')) $('posCierreOk').onclick = cerrarCaja;
        if ($('posCierreCancelar')) $('posCierreCancelar').onclick = () => $('posCierreModal').classList.remove('pos-modal--on');
    }

    function init() {
        bind();
        marcarDescuento(0);
        pintarCarrito();
        cargarCaja();
        setTimeout(() => { const q = $('posBuscar'); if (q) q.focus(); }, 200);
    }

    return { init, estado: () => ({ carrito: carrito.map(l => ({ ...l })), totales: totales() }) };
})();
