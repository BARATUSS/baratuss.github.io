/* ============================================================
   Impresión: etiquetas, ticket y cierre de caja.
   Todo se genera acá (sin internet): código de barras y QR se
   dibujan en el navegador y se mandan a la impresora térmica.
   ============================================================ */
const Etiqueta = (() => {

    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const money = (n) => '$' + Number(n || 0).toFixed(2);

    /* Código de barras CODE 39 en SVG (lo lee cualquier lector de súper) */
    function barrasSVG(texto, opciones) {
        const o = opciones || {};
        const alto = o.alto || 56;
        const ancho = o.ancho || 1.7;
        try {
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            window.JsBarcode(svg, String(texto), {
                format: 'CODE39',
                displayValue: false,
                margin: 0,
                width: ancho,
                height: alto,
                background: '#ffffff',
                lineColor: '#000000'
            });
            svg.setAttribute('style', 'width:100%;height:auto;max-height:' + alto + 'px');
            return svg.outerHTML;
        } catch (e) {
            return '<div style="font:12px monospace;border:1px dashed #999;padding:6px">' + esc(texto) + '</div>';
        }
    }

    /* QR en SVG, generado localmente (sin servicios externos) */
    function qrSVG(texto, tam) {
        try {
            const qr = window.qrcode(0, 'M');
            qr.addData(String(texto));
            qr.make();
            const n = qr.getModuleCount();
            const t = tam || 180;
            const m = t / n;
            let celdas = '';
            for (let r = 0; r < n; r++) {
                for (let c = 0; c < n; c++) {
                    if (qr.isDark(r, c)) {
                        celdas += `<rect x="${(c * m).toFixed(2)}" y="${(r * m).toFixed(2)}" width="${m.toFixed(2)}" height="${m.toFixed(2)}"/>`;
                    }
                }
            }
            return `<svg xmlns="http://www.w3.org/2000/svg" width="${t}" height="${t}" viewBox="0 0 ${t} ${t}"><rect width="${t}" height="${t}" fill="#fff"/><g fill="#000">${celdas}</g></svg>`;
        } catch (e) {
            return '';
        }
    }

    function imprimirHTML(html, ancho, alto) {
        const marco = document.createElement('iframe');
        marco.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
        document.body.appendChild(marco);

        const tam = alto ? `size: ${ancho} ${alto};` : `size: ${ancho} auto;`;
        const doc = marco.contentWindow.document;
        doc.open();
        doc.write(`<!doctype html><html><head><meta charset="utf-8">
            <style>
                @page { ${tam} margin: 0; }
                * { box-sizing: border-box; }
                html, body { margin: 0; padding: 0; background: #fff; color: #000;
                    font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif; }
                .hoja { width: ${ancho}; padding: 3mm; }
                svg { display: block; }
                @media screen { body { background: #eee; } .hoja { margin: 8px auto; background: #fff; box-shadow: 0 2px 10px rgba(0,0,0,.15); } }
            </style></head><body><div class="hoja">${html}</div></body></html>`);
        doc.close();

        setTimeout(() => {
            try {
                marco.contentWindow.focus();
                marco.contentWindow.print();
            } catch (e) {
                console.warn('No se pudo abrir el diálogo de impresión', e);
            }
            setTimeout(() => marco.remove(), 60000);
        }, 350);
    }

    /* ───────────── Etiqueta de producto (100×100 mm por defecto) ───────────── */
    function etiqueta(prod, opciones) {
        const o = opciones || {};
        const copias = Math.max(1, Math.min(20, Number(o.copias || 1)));
        const chica = o.tamano === 'chica';   // 50×30 mm solo código
        const codigo = prod.sku || ('BAR-' + prod.id);
        const tallas = (prod.tallas || []).join(' / ');

        const una = chica
            ? `<div style="text-align:center">
                   <div style="font-size:9pt;font-weight:700;line-height:1.1;margin-bottom:1mm">${esc(prod.nombre).slice(0, 34)}</div>
                   ${barrasSVG(codigo, { alto: 90, ancho: 1.6 })}
                   <div style="font:8pt monospace;letter-spacing:.5px;margin-top:.6mm">${esc(codigo)}</div>
               </div>`
            : `<div style="text-align:center;display:flex;flex-direction:column;height:94mm;justify-content:space-between">
                   <div>
                       <div style="font-size:8pt;letter-spacing:2px;color:#666;text-transform:uppercase">Baratuss</div>
                       <div style="font-size:13pt;font-weight:800;line-height:1.15;margin:2mm 0 1mm">${esc(prod.nombre)}</div>
                       ${tallas ? `<div style="font-size:10pt;font-weight:600">Talla ${esc(tallas)}</div>` : ''}
                   </div>
                   <div style="font-size:20pt;font-weight:800">${money(prod.precio)}</div>
                   <div>
                       ${barrasSVG(codigo, { alto: 130, ancho: 1.9 })}
                       <div style="font:9pt monospace;letter-spacing:1px;margin-top:1mm">${esc(codigo)}</div>
                   </div>
               </div>`;

        const hoja = chica
            ? Array.from({ length: copias }, () => `<div style="page-break-after:always;padding-bottom:2mm">${una}</div>`).join('')
            : Array.from({ length: copias }, () => `<div style="page-break-after:always;height:94mm">${una}</div>`).join('');

        imprimirHTML(hoja, chica ? '50mm' : '100mm', chica ? '30mm' : '100mm');
    }

    /* ───────────── Ticket de venta (térmica 80 mm) ───────────── */
    function ticket(v) {
        const lineas = (v.items || []).map(i =>
            `<tr><td>${esc(i.name)}${i.talla ? ' ' + esc(i.talla) : ''} x${i.qty}</td>
                 <td style="text-align:right">${money(Number(i.precio) * i.qty)}</td></tr>`).join('');

        const html = `
            <div style="text-align:center">
                <div style="font-size:12pt;font-weight:800;letter-spacing:3px">BARATUSS</div>
                <div style="font-size:8pt;margin-bottom:2mm">Punto de venta · Santa Tecla</div>
            </div>
            <div style="font:9pt monospace;border-top:1px dashed #000;border-bottom:1px dashed #000;padding:1.5mm 0;margin-bottom:2mm">
                <div>Venta: ${esc(v.reference)}</div>
                <div>${new Date().toLocaleString('es-SV')}</div>
                <div>Atendió: ${esc(v.operador || '')}</div>
            </div>
            <table style="width:100%;border-collapse:collapse;font:9pt monospace">${lineas}</table>
            <div style="border-top:1px dashed #000;margin-top:2mm;padding-top:1.5mm;font:10pt monospace">
                <div style="display:flex;justify-content:space-between"><span>Pago</span><span>${esc(v.metodo)}</span></div>
                ${v.descuento ? `<div style="display:flex;justify-content:space-between"><span>Descuento</span><span>-${money(v.descuento)}</span></div>` : ''}
                ${v.cambio ? `<div style="display:flex;justify-content:space-between"><span>Cambio</span><span>${money(v.cambio)}</span></div>` : ''}
                <div style="display:flex;justify-content:space-between;font-size:15pt;font-weight:800;margin-top:1.5mm"><span>TOTAL</span><span>${money(v.total)}</span></div>
            </div>
            <div style="text-align:center;margin-top:3mm">
                ${barrasSVG(v.reference, { alto: 90, ancho: 1.3 })}
                <div style="font:7pt monospace;margin-top:.5mm">${esc(v.reference)}</div>
            </div>
            <div style="text-align:center;font-size:7.5pt;margin-top:2mm">¡Gracias por tu compra! 💗<br>Cambios y devoluciones: 24 horas con este ticket.</div>`;

        imprimirHTML(html, '80mm');
    }

    /* ───────────── Cierre de caja (térmica 80 mm) ───────────── */
    function cierre(c) {
        const dif = Number(c.diferencia || 0);
        const html = `
            <div style="text-align:center">
                <div style="font-size:12pt;font-weight:800;letter-spacing:3px">BARATUSS</div>
                <div style="font-size:8pt">CIERRE DE CAJA</div>
                <div style="font-size:9pt;margin-bottom:2mm">${esc(c.fecha)}</div>
            </div>
            <div style="font:10pt monospace;border-top:1px dashed #000;padding-top:1.5mm">
                <div style="display:flex;justify-content:space-between"><span>Ventas</span><span>${c.ventas || 0}</span></div>
                <div style="display:flex;justify-content:space-between"><span>Efectivo</span><span>${money(c.efectivo)}</span></div>
                <div style="display:flex;justify-content:space-between"><span>Transferencia</span><span>${money(c.transferencia)}</span></div>
                <div style="display:flex;justify-content:space-between;margin-top:1.5mm"><span>Esperado</span><span>${money(c.esperado)}</span></div>
                <div style="display:flex;justify-content:space-between"><span>Contado</span><span>${money(c.contado)}</span></div>
                <div style="display:flex;justify-content:space-between;font-size:13pt;font-weight:800;border-top:1px solid #000;margin-top:1.5mm;padding-top:1mm">
                    <span>${dif === 0 ? 'CUADRA' : (dif > 0 ? 'SOBRA' : 'FALTA')}</span><span>${money(Math.abs(dif))}</span>
                </div>
            </div>
            <div style="font-size:8pt;margin-top:3mm">Cerró: ${esc(c.por || '')}<br>${new Date().toLocaleString('es-SV')}</div>
            <div style="text-align:center;margin-top:4mm">
                ${barrasSVG('CIERRE-' + String(c.fecha || '').replace(/\D/g, ''), { alto: 80, ancho: 1.2 })}
            </div>`;
        imprimirHTML(html, '80mm');
    }

    return { etiqueta, ticket, cierre, barrasSVG, qrSVG };
})();
