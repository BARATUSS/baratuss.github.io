/* ============================================================
   RUTA DEL DÍA — quién entrega dónde, bloque por bloque
   Regla: una sola persona. En cada día hay bloques (mañana / tarde /
   noche) y cada bloque pertenece a UNA sede. Lo fija el primer pedido
   que llega; si esa clienta cancela, el bloque se libera y vuelve a
   estar disponible para las demás. Acá se ve todo eso y se puede
   liberar o asignar a mano.
   ============================================================ */
(function () {
    const root = () => document.getElementById('rutaRoot');
    const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
    const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    const ICONO = { 'mañana': '🌅', 'tarde': '🌇', 'noche': '🌙' };
    const ORDEN = { 'mañana': 1, 'tarde': 2, 'noche': 3 };

    let datos = { bloques: [], lugares: [], turnos: [], despachos: [] };

    function iso(d) {
        return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    }
    function mas(dias) {
        const d = new Date();
        d.setHours(12, 0, 0, 0);
        d.setDate(d.getDate() + dias);
        return d;
    }
    function fechaLarga(f) {
        const d = new Date(String(f) + 'T12:00:00');
        return DIAS[d.getDay()] + ' ' + d.getDate() + ' ' + MESES[d.getMonth()];
    }
    function horaCorta(t) { return String(t || '').slice(0, 5); }

    async function cargar() {
        const desde = iso(mas(0));
        const hasta = iso(mas(70));
        const [bloques, lugares, turnos, despachos] = await Promise.all([
            REAL.tabla('bloques_dia?select=fecha,bloque,lugar,desde,hasta,reference&order=fecha.asc').catch(() => []),
            REAL.tabla('lugares_entrega?select=nombre,ciudad,dia,hora_desde,hora_hasta,activo,orden&order=orden.asc').catch(() => []),
            REAL.tabla('turnos_reservas?select=fecha,lugar,hora&order=fecha.asc').catch(() => []),
            REAL.tabla('despachos?select=order_reference,fecha_programada,destino,estado_logistico,entregador&fecha_programada=gte.' + desde + '&fecha_programada=lte.' + hasta).catch(() => []),
        ]);
        datos = { bloques: bloques || [], lugares: (lugares || []).filter(l => l.activo), turnos: turnos || [], despachos: despachos || [] };
        pintar();
    }

    /* Los bloques que ese día pueden existir según los puntos activos */
    function bloquesDelDia(fecha) {
        const dow = new Date(fecha + 'T12:00:00').getDay();
        const dia = dow === 3 ? 'miercoles' : (dow === 6 ? 'sabado' : null);
        if (!dia) return [];
        const out = {};
        datos.lugares.filter(l => l.dia === dia).forEach(l => {
            const bloque = Number(horaCorta(l.hora_desde).split(':')[0]) < 12 ? 'mañana'
                : (Number(horaCorta(l.hora_desde).split(':')[0]) < 18 ? 'tarde' : 'noche');
            if (!out[bloque]) out[bloque] = { bloque, desde: horaCorta(l.hora_desde), hasta: horaCorta(l.hora_hasta), natural: l.nombre };
        });
        // lo que ya está fijado en la base manda
        datos.bloques.filter(b => b.fecha === fecha).forEach(b => {
            out[b.bloque] = { bloque: b.bloque, desde: horaCorta(b.desde), hasta: horaCorta(b.hasta), dueno: b.lugar, reference: b.reference, natural: (out[b.bloque] || {}).natural };
        });
        return Object.values(out).sort((a, b) => ORDEN[a.bloque] - ORDEN[b.bloque]);
    }

    function turnosDe(fecha, lugar, bloque) {
        const b = bloque;
        const usados = datos.turnos.filter(t => t.fecha === fecha && String(t.lugar).toLowerCase() === String(lugar).toLowerCase()).length;
        const ini = Number(String(b.desde).split(':')[0]) * 60 + Number(String(b.desde).split(':')[1]);
        const fin = Number(String(b.hasta).split(':')[0]) * 60 + Number(String(b.hasta).split(':')[1]);
        const cupos = Math.max(1, Math.floor((fin - ini) / 30)) * 2;
        return { usados, cupos };
    }

    function pedidosDe(fecha) {
        return datos.despachos.filter(d => String(d.fecha_programada || '').slice(0, 10) === fecha);
    }

    function ciudadDe(nombre) {
        const l = datos.lugares.find(x => String(x.nombre || '').toLowerCase() === String(nombre || '').toLowerCase());
        return (l && l.ciudad) || '';
    }

    function sedesDisponibles() {
        const vistas = {};
        datos.lugares.forEach(l => { vistas[l.nombre] = 1; });
        return Object.keys(vistas);
    }

    function pintar() {
        const cont = root();
        if (!cont) return;

        const fechas = [];
        for (let i = 2; i <= 63; i++) {           // desde pasado mañana: regla de las 24 h
            const f = iso(mas(i));
            const dow = new Date(f + 'T12:00:00').getDay();
            if (dow === 3 || dow === 6) fechas.push(f);
            if (fechas.length >= 8) break;
        }

        const conPedidos = fechas.filter(f => pedidosDe(f).length).length;
        const libres = fechas.reduce((n, f) => n + bloquesDelDia(f).filter(b => !b.dueno).length, 0);

        cont.innerHTML = `
        <div class="kpis">
            <div class="kpi"><span class="kpi__n">${fechas.length}</span><span class="kpi__t">próximas fechas</span></div>
            <div class="kpi"><span class="kpi__n">${conPedidos}</span><span class="kpi__t">con pedidos</span></div>
            <div class="kpi"><span class="kpi__n">${libres}</span><span class="kpi__t">bloques libres</span></div>
        </div>
        <p class="hint">Cada bloque del día lo toma <strong>una sola sede</strong>, y lo fija el primer pedido. Si esa clienta cancela, el bloque vuelve a quedar libre.</p>
        ${fechas.map(f => {
            const bloques = bloquesDelDia(f);
            const pedidos = pedidosDe(f);
            return `
            <div class="ruta-dia">
                <div class="ruta-dia__cab">
                    <strong>📅 ${fechaLarga(f)}</strong>
                    <span class="ruta-dia__n">${pedidos.length ? pedidos.length + ' pedido' + (pedidos.length > 1 ? 's' : '') : 'sin pedidos · no hace falta ir'}</span>
                    <button class="btn btn--ghost btn--sm" data-liberar="${f}">🔓 Liberar día</button>
                </div>
                ${bloques.length ? bloques.map(b => {
                    const t = b.dueno ? turnosDe(f, b.dueno, b) : { usados: 0, cupos: 0 };
                    const sedes = sedesDisponibles();
                    return `
                    <div class="ruta-bloque${b.dueno ? '' : ' ruta-bloque--libre'}">
                        <span class="ruta-bloque__ico">${ICONO[b.bloque] || '•'}</span>
                        <span class="ruta-bloque__bloque">${b.bloque} <small>${b.desde}–${b.hasta}</small></span>
                        <span class="ruta-bloque__sede">${b.dueno ? '📍 ' + b.dueno + (ciudadDe(b.dueno) ? ' — ' + ciudadDe(b.dueno) : '') : 'libre'}</span>
                        <span class="ruta-bloque__cupo">${b.dueno ? t.usados + '/' + t.cupos + ' turnos' : '—'}</span>
                        <select class="ruta-bloque__sel" data-fecha="${f}" data-bloque="${b.bloque}" data-desde="${b.desde}" data-hasta="${b.hasta}">
                            <option value="">— asignar sede —</option>
                            ${sedes.map(s => `<option value="${s}"${b.dueno === s ? ' selected' : ''}>${s}${ciudadDe(s) ? ' — ' + ciudadDe(s) : ''}</option>`).join('')}
                        </select>
                    </div>`;
                }).join('') : '<div class="hint">Ese día no hay puntos configurados.</div>'}
                ${pedidos.length ? `<div class="ruta-dia__pedidos">${pedidos.map(p =>
                    `<span class="chip">${String(p.order_reference || '').slice(-6)} · ${String(p.destino || '').slice(0, 40)} · ${p.estado_logistico || ''}</span>`).join('')}</div>` : ''}
            </div>`;
        }).join('')}
        <div id="rutaMsg" class="hint"></div>`;

        cont.querySelectorAll('[data-liberar]').forEach(b => {
            b.onclick = async () => {
                const f = b.dataset.liberar;
                if (!confirm('¿Liberar el ' + fechaLarga(f) + '? Se borran las reservas de bloque y de turno de ese día, y vuelve a estar disponible para todas.')) return;
                await REAL.escribir('DELETE', 'bloques_dia?fecha=eq.' + f);
                await REAL.escribir('DELETE', 'turnos_reservas?fecha=eq.' + f);
                aviso('🔓 Día liberado: vuelve a estar disponible');
                cargar();
            };
        });

        cont.querySelectorAll('.ruta-bloque__sel').forEach(sel => {
            sel.onchange = async () => {
                const sede = sel.value;
                if (!sede) return;
                const fecha = sel.dataset.fecha;
                const bloque = sel.dataset.bloque;
                const cuerpo = { fecha, bloque, lugar: sede, desde: sel.dataset.desde + ':00', hasta: sel.dataset.hasta + ':00', reference: null };
                const existente = datos.bloques.find(x => x.fecha === fecha && x.bloque === bloque);
                if (existente) await REAL.escribir('PATCH', 'bloques_dia?fecha=eq.' + fecha + '&bloque=eq.' + encodeURIComponent(bloque), cuerpo);
                else await REAL.escribir('POST', 'bloques_dia', cuerpo);
                aviso('✅ ' + bloque + ' del ' + fechaLarga(fecha) + ' → ' + sede);
                cargar();
            };
        });
    }

    function aviso(t) {
        const m = document.getElementById('rutaMsg');
        if (m) { m.textContent = t; setTimeout(() => { m.textContent = ''; }, 4000); }
        else if (window.toast) toast(t);
    }

    window.Ruta = { cargar, pintar };
})();
