/* ============================================================
   RUTA DEL DÍA — lo que la clienta ya fijó
   ------------------------------------------------------------
   La ruta NO se arma desde el panel: la fija la clienta cuando
   compra (elige día, punto y hora). Acá solo se ve el resultado:
   qué día, qué sede en cada bloque, cuántos turnos van tomados,
   quién entrega y qué pedidos van. Al cancelar, el bloque se
   libera solo, así que no hay nada que asignar ni soltar a mano.
   Desde acá también se cierra el punto del día.
   ============================================================ */
(function () {
    const root = () => document.getElementById('rutaRoot');
    const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
    const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    const ICONO = { 'mañana': '🌅', 'tarde': '🌇', 'noche': '🌙' };
    const ORDEN = { 'mañana': 1, 'tarde': 2, 'noche': 3 };

    let datos = { bloques: [], lugares: [], turnos: [], despachos: [] };

    const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const hoy = () => iso(new Date());
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    function fechaLarga(f) {
        const d = new Date(String(f) + 'T12:00:00');
        return DIAS[d.getDay()] + ' ' + d.getDate() + ' ' + MESES[d.getMonth()];
    }
    const horaCorta = t => String(t || '').slice(0, 5);

    async function cargar() {
        const desde = hoy();
        const hasta = iso(new Date(Date.now() + 70 * 86400000));
        const [bloques, lugares, turnos, despachos] = await Promise.all([
            REAL.tabla('bloques_dia?select=fecha,bloque,lugar,desde,hasta,reference&fecha=gte.' + desde + '&order=fecha.asc').catch(() => []),
            REAL.tabla('lugares_entrega?select=nombre,ciudad,dia,hora_desde,hora_hasta,activo,orden&order=orden.asc').catch(() => []),
            REAL.tabla('turnos_reservas?select=fecha,lugar,hora&fecha=gte.' + desde + '&order=fecha.asc').catch(() => []),
            REAL.tabla('despachos?select=order_reference,customer_name,fecha_programada,destino,estado_logistico,entregador&fecha_programada=gte.' + desde + '&fecha_programada=lte.' + hasta).catch(() => []),
        ]);
        datos = {
            bloques: bloques || [],
            lugares: (lugares || []).filter(l => l.activo),
            turnos: turnos || [],
            despachos: (despachos || []).filter(d => d.estado_logistico !== 'cancelado'),
        };
        pintar();
    }

    const pedidosDe = f => datos.despachos.filter(d => String(d.fecha_programada || '').slice(0, 10) === f);

    function ciudadDe(nombre) {
        const l = datos.lugares.find(x => String(x.nombre || '').toLowerCase() === String(nombre || '').toLowerCase());
        return (l && l.ciudad) || '';
    }

    /* turnos tomados en esa sede/día, contra los que caben en la ventana */
    function turnosDe(fecha, lugar, desde, hasta) {
        const usados = datos.turnos.filter(t => t.fecha === fecha &&
            String(t.lugar || '').toLowerCase() === String(lugar || '').toLowerCase()).length;
        const ini = Number(String(desde).slice(0, 2)) * 60 + Number(String(desde).slice(3, 5) || 0);
        const fin = Number(String(hasta).slice(0, 2)) * 60 + Number(String(hasta).slice(3, 5) || 0);
        const cupos = Math.max(1, Math.round((fin - ini) / 30)) * 2;
        return { usados, cupos };
    }

    /* Solo los días que la clienta ya fijó: bloques con dueño o pedidos con fecha */
    function fechasConRuta() {
        const set = {};
        datos.bloques.forEach(b => { if (b.fecha >= hoy()) set[b.fecha] = 1; });
        datos.despachos.forEach(d => {
            const f = String(d.fecha_programada || '').slice(0, 10);
            if (f && f >= hoy()) set[f] = 1;
        });
        return Object.keys(set).sort().slice(0, 12);
    }

    function bloquesDe(fecha) {
        return datos.bloques
            .filter(b => b.fecha === fecha)
            .map(b => ({ bloque: b.bloque, desde: horaCorta(b.desde), hasta: horaCorta(b.hasta), dueno: b.lugar }))
            .sort((a, b) => (ORDEN[a.bloque] || 9) - (ORDEN[b.bloque] || 9));
    }

    function pintar() {
        const cont = root();
        if (!cont) return;

        const fechas = fechasConRuta();
        if (!fechas.length) {
            cont.innerHTML = `
            <div class="card" style="padding:28px;text-align:center">
                <div style="font-size:2rem">🗺️</div>
                <h3 style="margin:6px 0">Todavía no hay ruta</h3>
                <p class="muted" style="margin:0">La ruta se arma sola cuando una clienta compra y elige día, punto y hora.
                No hay nada que asignar desde acá.</p>
            </div>`;
            return;
        }

        const totalPedidos = fechas.reduce((n, f) => n + pedidosDe(f).length, 0);

        cont.innerHTML = `
        <div class="kpis">
            <div class="kpi"><span class="kpi__n">${fechas.length}</span><span class="kpi__t">días con ruta</span></div>
            <div class="kpi"><span class="kpi__n">${totalPedidos}</span><span class="kpi__t">pedidos agendados</span></div>
        </div>
        <p class="hint">La ruta la fija la clienta al comprar: elige el día y el punto, y ese bloque queda para esa sede.
        Si cancela, el bloque se libera solo.</p>
        ${fechas.map(f => {
            const bloques = bloquesDe(f);
            const pedidos = pedidosDe(f);
            const dia = f === hoy() ? 'hoy' : fechaLarga(f);
            const entregador = (pedidos.find(p => p.entregador) || {}).entregador || '';
            return `
            <div class="ruta-dia">
                <div class="ruta-dia__cab">
                    <strong>📅 ${esc(dia)}</strong>
                    <span class="ruta-dia__n">${pedidos.length ? pedidos.length + ' pedido' + (pedidos.length > 1 ? 's' : '') : 'sin pedidos · no hace falta ir'}</span>
                    ${entregador ? `<span class="chip">🏷️ Entrega ${esc(entregador)}</span>` : ''}
                    ${pedidos.length ? `<button class="btn btn--ghost btn--sm" data-cerrar="${f}">🔒 Cerrar punto</button>` : ''}
                </div>
                ${bloques.length ? bloques.map(b => {
                    const t = turnosDe(f, b.dueno, b.desde, b.hasta);
                    const delBloque = pedidos.filter(p => String(p.destino || '').indexOf(b.dueno) !== -1);
                    return `
                    <div class="ruta-bloque">
                        <span class="ruta-bloque__ico">${ICONO[b.bloque] || '•'}</span>
                        <span class="ruta-bloque__bloque">${esc(b.bloque)} <small>${esc(b.desde)}–${esc(b.hasta)}</small></span>
                        <span class="ruta-bloque__sede">📍 ${esc(b.dueno)}${ciudadDe(b.dueno) ? ' — ' + esc(ciudadDe(b.dueno)) : ''}</span>
                        <span class="ruta-bloque__cupo">${delBloque.length} pedido${delBloque.length === 1 ? '' : 's'} · ${t.usados}/${t.cupos} turnos</span>
                    </div>`;
                }).join('') : '<div class="hint">Ese día tiene pedidos pero no hay bloque fijado: revisá el pedido.</div>'}
                ${pedidos.length ? `<div class="ruta-dia__pedidos">${pedidos.map(p =>
                    `<span class="chip">${esc(String(p.order_reference || '').slice(-6))} · ${esc(String(p.destino || '').slice(0, 40))} · ${esc(p.estado_logistico || '')}</span>`).join('')}</div>` : ''}
            </div>`;
        }).join('')}`;

        cont.querySelectorAll('[data-cerrar]').forEach(b => {
            b.onclick = () => {
                if (typeof setView === 'function') { setView('noshow'); window.scrollTo(0, 0); }
            };
        });
    }

    window.Ruta = { cargar: cargar, pintar: pintar };
})();
