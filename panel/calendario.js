/* ============================================================
   CALENDARIO — miércoles y sábado, turnos, bloques y eventos
   ------------------------------------------------------------
   · Vista de mes día por día.
   · Cada día muestra sus turnos con los bloques de media hora
     y los NOMBRES de los clientes que van en cada bloque.
   · Eventos sueltos (llevar paquetes a agencia, feriados, pagos)
     con visibilidad: 🔒 solo administración o 👥 todo el equipo.
   ============================================================ */
(function () {
    'use strict';

    const gid = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const EV_KEY = 'muestra_eventos_v1';

    const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
    const AGENCIA_DIA = 4;          // jueves: salida a la agencia C807

    const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const deISO = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
    const hoyISO = () => iso(new Date());

    const TIPOS = {
        agencia: { icon: '🚚', label: 'Agencia C807', clase: 'agencia' },
        ruta: { icon: '📍', label: 'Ruta', clase: 'ruta' },
        entrega: { icon: '🏠', label: 'Entrega especial', clase: 'evento' },
        bloqueo: { icon: '🚫', label: 'No hay reparto', clase: 'evento' },
        otro: { icon: '📝', label: 'Otro', clase: 'evento' }
    };

    function leerEventos() {
        try {
            const raw = localStorage.getItem(EV_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (e) { return null; }
    }

    /* Eventos de ejemplo, relativos a hoy, para que el calendario no esté vacío */
    function eventosSemilla() {
        const out = [];
        const base = new Date(); base.setHours(0, 0, 0, 0);

        const proximo = (dia) => {
            const d = new Date(base);
            while (d.getDay() !== dia) d.setDate(d.getDate() + 1);
            return d;
        };
        const mier = proximo(3), sab = proximo(6);

        out.push({
            id: 'ev-' + Date.now().toString(36) + 'a', fecha: iso(mier), hora: '08:00',
            tipo: 'agencia', titulo: 'Llevar paquetes a agencia C807', paquetes: 6,
            nota: 'Antes de la ruta de la tarde', visibilidad: 'equipo',
            creado: new Date().toISOString()
        });
        out.push({
            id: 'ev-' + Date.now().toString(36) + 'b', fecha: iso(sab), hora: '17:00',
            tipo: 'otro', titulo: 'Pago a proveedor Textiles San Miguel', paquetes: 0,
            nota: 'Solo la dueña', visibilidad: 'admin',
            creado: new Date().toISOString()
        });
        const enDos = new Date(base); enDos.setDate(enDos.getDate() + 9);
        out.push({
            id: 'ev-' + Date.now().toString(36) + 'c', fecha: iso(enDos), hora: '09:00',
            tipo: 'bloqueo', titulo: 'No hay reparto', paquetes: 0,
            nota: 'Inventario físico', visibilidad: 'equipo',
            creado: new Date().toISOString()
        });
        return out;
    }

    const Cal = {
        eventos: [],
        ref: new Date(),
        sel: hoyISO(),
        vis: 'admin',
        filtro: { lugar: '', act: '', q: '' },

        init() {
            this.eventos = leerEventos() || eventosSemilla();
            this.guardar();
            this.ref = new Date();
            this.sel = hoyISO();
        },

        guardar() {
            try { localStorage.setItem(EV_KEY, JSON.stringify(this.eventos)); } catch (e) { }
        },

        esAdmin() {
            return Store.session && Store.session.role === 'admin';
        },

        /* Los eventos "solo admin" no existen para el resto del equipo */
        visibles() {
            return this.eventos.filter(e => this.esAdmin() || e.visibilidad !== 'admin');
        },

        delDia(fecha) {
            return this.visibles().filter(e => e.fecha === fecha).sort((a, b) => (a.hora || '').localeCompare(b.hora || ''));
        },

        crear(datos) {
            if (!datos.fecha) return { ok: false, error: 'Elegí la fecha' };
            if (!datos.titulo || !datos.titulo.trim()) return { ok: false, error: 'Escribí un título' };
            const ev = {
                id: 'ev-' + Date.now().toString(36),
                fecha: datos.fecha,
                hora: datos.hora || '09:00',
                tipo: TIPOS[datos.tipo] ? datos.tipo : 'otro',
                titulo: datos.titulo.trim(),
                paquetes: Number(datos.paquetes) || 0,
                nota: (datos.nota || '').trim(),
                visibilidad: datos.visibilidad === 'equipo' ? 'equipo' : 'admin',
                creado: new Date().toISOString()
            };
            this.eventos.push(ev);
            this.guardar();
            return { ok: true, evento: ev };
        },

        borrar(id) {
            this.eventos = this.eventos.filter(e => e.id !== id);
            this.guardar();
        }
    };

    window.Calendario = Cal;

    /* ============================================================
       RENDER
       ============================================================ */
    /* ============================================================
       FILTROS — día, lugar, actividad y cliente.
       "Encontrar más rápido" casi siempre es "¿dónde está el pedido
       de María?": por eso el buscador pesa más que los desplegables.
       ============================================================ */
    const LUGARES_FILTRO = [
        ['San Salvador', 'San Salvador'],
        ['Merliot', 'Merliot'],
        ['Casa Matriz', 'Casa Matriz'],
        ['sin', 'Sin lugar todavía']
    ];

    function filtroActivo() {
        const F = Cal.filtro || {};
        return !!(F.lugar || F.act || F.q);
    }

    function pedidosDelStop(s) {
        return (Store.orders || []).filter(o => o.stop_id === s.id && o.state !== 'cancelado');
    }

    function clienteEnStop(s, q) {
        q = q.toLowerCase();
        if (!q) return true;
        if (s.place && s.place.toLowerCase().includes(q)) return true;
        return pedidosDelStop(s).some(o =>
            String(o.customer_name || '').toLowerCase().includes(q) ||
            String(o.reference || '').toLowerCase().includes(q) ||
            String(o.customer_phone || '').includes(q));
    }

    function passaLugar(s) {
        const F = Cal.filtro || {};
        if (!F.lugar) return true;
        return F.lugar === 'sin' ? !s.place : s.place === F.lugar;
    }

    function pasaActividad(tipo) {
        const F = Cal.filtro || {};
        if (!F.act) return true;
        return F.act === tipo;
    }

    function stopsDelDia(fecha) {
        return (Store.stops || []).filter(s => s.date === fecha).sort((a, b) => a.from.localeCompare(b.from));
    }

    function renderCalendario() {
        if (!gid('calGrid')) return;

        const ref = Cal.ref;
        const anio = ref.getFullYear(), mes = ref.getMonth();
        gid('calMes').textContent = MESES[mes] + ' ' + anio;

        const primero = new Date(anio, mes, 1);
        let corrimiento = primero.getDay() - 1;          // lunes primero
        if (corrimiento < 0) corrimiento = 6;
        const inicio = new Date(anio, mes, 1 - corrimiento);

        const celdas = [];
        for (let i = 0; i < 42; i++) {
            const d = new Date(inicio);
            d.setDate(inicio.getDate() + i);
            const f = iso(d);
            const otroMes = d.getMonth() !== mes;
            const hoy = f === hoyISO();
            const sel = f === Cal.sel;

            const F = Cal.filtro || {};
            let stops = stopsDelDia(f);
            let eventos = Cal.delDia(f);
            if (F.q) {
                const q = F.q.toLowerCase();
                stops = stops.filter(s => clienteEnStop(s, q));
                eventos = eventos.filter(e => String(e.titulo || '').toLowerCase().includes(q));
            }
            stops = stops.filter(passaLugar);
            const entregas = arr(stops).reduce((a, s) => a + arr(s.blocks).reduce((x, b) => x + b.used, 0), 0);
            const hayAgencia = d.getDay() === AGENCIA_DIA && pasaActividad('agencia');
            if (!pasaActividad('evento')) eventos = [];

            const chips = [];
            if (stops.length) {
                chips.push(`<span class="cal__chip cal__chip--ruta">${stops.length > 1 ? stops.length + ' turnos' : '1 turno'} · ${entregas} paq</span>`);
                const puestos = [...new Set(stops.map(s => s.place).filter(Boolean))];
                if (puestos.length) chips.push(`<span class="cal__chip">📍 ${puestos.map(esc).join(' · ')}</span>`);
                if (stops.some(s => !s.place)) chips.push(`<span class="cal__chip cal__chip--evento">falta lugar</span>`);
            }
            if (hayAgencia) {
                chips.push(`<span class="cal__chip cal__chip--agencia">🏬 salida a agencia</span>`);
            }
            eventos.slice(0, 2).forEach(e => {
                const t = TIPOS[e.tipo] || TIPOS.otro;
                chips.push(`<span class="cal__chip cal__chip--${t.clase}">${t.icon} ${esc(e.titulo).slice(0, 18)}${e.titulo.length > 18 ? '…' : ''}${e.visibilidad === 'admin' ? ' 🔒' : ''}</span>`);
            });
            if (eventos.length > 2) chips.push(`<span class="cal__chip cal__chip--mas">+${eventos.length - 2}</span>`);
            const tenue = filtroActivo() && !chips.length;

            celdas.push(`<button class="cal__celda ${otroMes ? 'cal__celda--otro' : ''} ${hoy ? 'cal__celda--hoy' : ''} ${sel ? 'cal__celda--sel' : ''} ${tenue ? 'cal__celda--tenue' : ''}" data-fecha="${f}">
                <span class="cal__num">${d.getDate()}</span>
                <span class="cal__chips">${chips.join('')}</span>
            </button>`);
        }
        gid('calGrid').innerHTML = celdas.join('');
        const cnt = gid('calFiltroCount');
        if (cnt) {
            if (filtroActivo()) {
                const dias = celdas.filter(x => x.indexOf('cal__celda--tenue') === -1 && x.indexOf('data-fecha')).length;
                cnt.textContent = dias + ' días con coincidencias · ' + Cal.sel;
            } else cnt.textContent = '';
        }
        gid('calGrid').querySelectorAll('[data-fecha]').forEach(b => {
            b.onclick = () => { Cal.sel = b.dataset.fecha; renderCalendario(); };
        });

        renderDia();
    }

    function renderDia() {
        const cont = gid('calDia');
        if (!cont) return;
        const f = Cal.sel;
        const d = deISO(f);
        const esHoy = f === hoyISO();

        const F = Cal.filtro || {};
        let stops = stopsDelDia(f).filter(passaLugar);
        if (F.q) stops = stops.filter(s => clienteEnStop(s, F.q));
        const eventos = F.act && F.act !== 'evento' ? [] : Cal.delDia(f);

        const turnos = stops.map(s => {
            const load = Store.stopLoad(s.id);
            const bloques = (load ? load.blocks : s.blocks).map(b => {
                const nombre = (Store.orders || [])
                    .filter(o => o.stop_id === s.id && o.slot === b.time && o.state !== 'cancelado')
                    .map(o => o.customer_name || 'Cliente');
                const libre = b.cap - b.used;
                return `<div class="cal__bloque ${b.used ? '' : 'cal__bloque--libre'}">
                    <div class="cal__bloqueTop">
                        <b>${b.time}</b>
                        <span class="${libre === 0 ? 'cal__lleno' : ''}">${b.used}/${b.cap}${libre === 0 ? ' · lleno' : ''}</span>
                    </div>
                    ${nombre.length
                        ? `<div class="cal__clientes">${nombre.map(n => `<span class="cal__cliente">${esc(n)}</span>`).join('')}</div>`
                        : '<div class="cal__vacio">libre</div>'}
                </div>`;
            }).join('');

            return `<div class="cal__turno">
                <div class="cal__turnoTop">
                    <div>
                        <b>${s.from} – ${s.to}</b>
                        <div class="ng-mini">${s.place ? '📍 ' + esc(s.place) : '<span class="cal__sinlugar">sin lugar · lo elige el primer cliente</span>'}</div>
                    </div>
                    <span class="cal__turnoTotal">${load ? load.used : 0}/${s.capacity}</span>
                </div>
                <div class="cal__bloques">${bloques}</div>
            </div>`;
        }).join('');

        /* ---- quién entrega + confirmados del día ---- */
        const asig = (window.Entregadores && typeof Entregadores.asignacionDe === 'function')
            ? Entregadores.asignacionDe(f) : null;
        const CANAL_TXT = { baratuss: '🏠 Reparto Baratuss', agencia: '🚚 Agencia C807', domicilio: '🛵 Domicilio C807' };
        const quien = {
            nombre: (asig && (asig.entregador || asig.entregador_nombre)) || 'Cindy',
            tel: (asig && asig.entregador_tel) || '7662-6575',
            canal: CANAL_TXT[(asig && asig.canal) || 'baratuss'] || CANAL_TXT.baratuss,
            porDefecto: !asig
        };

        const idsHoy = {};
        stopsDelDia(f).forEach(s => { idsHoy[s.id] = true; });
        const pedidosDelDia = (Store.orders || []).filter(o =>
            o.stop_id && idsHoy[o.stop_id] && o.state !== 'cancelado' && o.state !== 'entregado');
        const confirmados = pedidosDelDia.filter(o => o.confirmado === 'si');
        const sinConfirmar = pedidosDelDia.filter(o => o.confirmado !== 'si' && o.confirmado !== 'cancelo');

        const fmt = (n) => (typeof money === 'function' ? money(n) : '$' + (Number(n) || 0).toFixed(2));

        /* ---- RUTA DEL DÍA: a dónde hay que ir (2 lugares, 3 con Casa Matriz).
           Resumen compacto; el detalle se abre al darle clic. ---- */
        const porLugar = [];
        stops.forEach(s => {
            const conf = confirmados.filter(o => o.stop_id === s.id);
            const pend = sinConfirmar.filter(o => o.stop_id === s.id);
            if (!conf.length && !pend.length) return;
            porLugar.push({ s, conf, pend });
        });
        const lugaresConRuta = porLugar.filter(x => x.conf.length);

        const filaCliente = (o, verde) => `
            <div class="cal__sumCli">
                <span class="cal__sumPunto" style="background:${verde ? 'var(--green)' : 'var(--amber)'}"></span>
                <b>${esc(o.customer_name || 'Cliente')}</b>
                <span class="ng-mini">${o.slot ? esc(o.slot) + ' · ' : ''}${esc(o.reference)} · ${fmt(o.total)}</span>
            </div>`;

        const bloqueRuta = porLugar.length ? porLugar.map(x => `
            <details class="cal__sum">
                <summary>
                    <span class="cal__sumTit">📍 <b>${esc(x.s.place || 'Lugar por definir')}</b></span>
                    <span class="cal__sumMeta">${x.s.from}–${x.s.to}${x.conf.length ? ' · ✅ ' + x.conf.length : ''}${x.pend.length ? ' · ⏳ ' + x.pend.length : ''}</span>
                </summary>
                <div class="cal__sumBody">
                    ${x.conf.map(o => filaCliente(o, true)).join('')}
                    ${x.pend.map(o => filaCliente(o, false)).join('')}
                </div>
            </details>`).join('') : '<div class="cal__vacio">Sin pedidos con lugar este día.</div>';

        const bloqueConfirmados = `<details class="cal__sum cal__sum--conf">
            <summary>
                <span class="cal__sumTit">✅ <b>Confirmados</b></span>
                <span class="cal__sumMeta">${confirmados.length} de ${pedidosDelDia.length}${sinConfirmar.length ? ' · ⏳ ' + sinConfirmar.length + ' sin confirmar' : ''}</span>
            </summary>
            <div class="cal__sumBody">
                ${confirmados.length ? confirmados.map(o => filaCliente(o, true)).join('')
                    : '<div class="cal__vacio">Todavía nadie confirmó este día.</div>'}
                ${sinConfirmar.map(o => filaCliente(o, false)).join('')}
                ${sinConfirmar.length ? '<div class="cal__vacio" style="color:var(--amber)">⏳ sin confirmar · no sale a entregar hasta que confirmen</div>' : ''}
            </div>
        </details>`;

        const bloqueEntrega = `
            <div class="cal__seccion">Quién entrega</div>
            <div class="cal__evento cal__evento--entrega" style="border-left:4px solid var(--accent)">
                <div class="cal__eventoIcon">🚚</div>
                <div class="cal__eventoBody">
                    <b>${esc(quien.nombre)} · ${esc(quien.tel)}</b>
                    <div class="ng-mini">${quien.canal}${quien.porDefecto ? ' · por defecto' : ''}</div>
                </div>
            </div>

            <div class="cal__seccion">Ruta del día <span class="ng-mini">${lugaresConRuta.length} lugar${lugaresConRuta.length === 1 ? '' : 'es'}${lugaresConRuta.length ? ' · ' + lugaresConRuta.reduce((a, x) => a + x.conf.length, 0) + ' entrega' + (lugaresConRuta.reduce((a, x) => a + x.conf.length, 0) === 1 ? '' : 's') : ''}</span></div>
            ${bloqueRuta}

            <div class="cal__seccion">Pedidos del día</div>
            ${bloqueConfirmados}
        `;

        cont.innerHTML = `
            <div class="cal__diaHead">
                <div>
                    <div class="cal__diaNombre">${DIAS[d.getDay()]} ${d.getDate()}</div>
                    <div class="ng-mini">${MESES[d.getMonth()]} ${d.getFullYear()}${esHoy ? ' · hoy' : ''}</div>
                </div>
                <button class="btn btn--ghost btn--xs" id="calAddDia">+ Evento</button>
            </div>

            ${bloqueEntrega}

            <div class="cal__seccion">Turnos de reparto</div>
            ${stops.length ? turnos : `<div class="cal__vacio">${filtroActivo() ? 'Ningún turno coincide con el filtro.' : 'Este día no tiene turnos programados.'}</div>`}

            ${d.getDay() === AGENCIA_DIA && pasaActividad('agencia') ? `
                <div class="cal__seccion">Salida a la agencia</div>
                <div class="cal__evento cal__evento--agencia">
                    <div class="cal__eventoIcon">🏬</div>
                    <div class="cal__eventoBody">
                        <b>Salida a agencia C807 · ${(Store.orders || []).filter(o => o.channel === 'agencia' && ['nuevo', 'preparacion', 'listo'].includes(o.state)).length} paquetes</b>
                        <div class="ng-mini">Llegan a la agencia en 24–48 h · el cliente retira el fin de semana</div>
                    </div>
                </div>` : ''}

            <div class="cal__seccion">Agenda</div>
            ${eventos.length ? eventos.map(e => {
            const t = TIPOS[e.tipo] || TIPOS.otro;
            return `<div class="cal__evento cal__evento--${t.clase}">
                    <div class="cal__eventoIcon">${t.icon}</div>
                    <div class="cal__eventoBody">
                        <b>${esc(e.titulo)}</b>
                        <div class="ng-mini">${e.hora}${e.paquetes ? ' · ' + e.paquetes + ' paquetes' : ''}${e.nota ? ' · ' + esc(e.nota) : ''}</div>
                    </div>
                    <span class="cal__vis" title="${e.visibilidad === 'admin' ? 'Solo administración' : 'Todo el equipo'}">${e.visibilidad === 'admin' ? '🔒' : '👥'}</span>
                    <button class="cal__del" data-borrar="${e.id}" title="Borrar">×</button>
                </div>`;
        }).join('') : '<div class="cal__vacio">Sin eventos.</div>'}
        `;

        const add = gid('calAddDia');
        if (add) add.onclick = () => abrirEvento(f);
        cont.querySelectorAll('[data-borrar]').forEach(b => {
            b.onclick = () => {
                Cal.borrar(b.dataset.borrar);
                renderCalendario();
            };
        });
    }

    /* ============================================================
       MODAL: NUEVO EVENTO
       ============================================================ */
    let visSel = 'admin';

    function pintarVis() {
        gid('evVis').querySelectorAll('[data-vis]').forEach(b => {
            b.classList.toggle('ev-vis__opt--on', b.dataset.vis === visSel);
        });
    }

    function abrirEvento(fecha) {
        gid('evFecha').value = fecha || Cal.sel || hoyISO();
        gid('evTitulo').value = '';
        gid('evHora').value = '09:00';
        gid('evPaquetes').value = '';
        gid('evNota').value = '';
        gid('evTipo').value = 'agencia';
        gid('evError').textContent = '';
        visSel = 'admin';
        pintarVis();
        gid('evModal').classList.add('overlay--on');
        setTimeout(() => gid('evTitulo').focus(), 60);
    }

    function cerrarEvento() {
        gid('evModal').classList.remove('overlay--on');
    }

    /* ============================================================
       PROGRAMAR MIÉRCOLES Y SÁBADOS
       ============================================================ */
    const CAP_BLOQUE = () => (window.Negocio && Negocio.ajustes && Negocio.ajustes.operacion
        ? Number(Negocio.ajustes.operacion.cupoBloque) || 3 : 3);

    /* La agenda se genera vacía a propósito: cada turno espera al
       primer cliente, que es el que decide el lugar. */
    function programarRutas(semanas) {
        const turnos = Store.reiniciarAgenda(semanas);
        return { ok: true, turnos };
    }

    /* ============================================================
       ARRANQUE
       ============================================================ */
    document.addEventListener('DOMContentLoaded', () => {
        try { Cal.init(); } catch (e) { console.error('Calendario', e); }

        gid('calPrev').onclick = () => { Cal.ref = new Date(Cal.ref.getFullYear(), Cal.ref.getMonth() - 1, 1); renderCalendario(); };
        gid('calNext').onclick = () => { Cal.ref = new Date(Cal.ref.getFullYear(), Cal.ref.getMonth() + 1, 1); renderCalendario(); };
        /* ---- filtros: día, lugar, actividad y cliente ---- */
        const setFiltro = () => {
            Cal.filtro = {
                lugar: gid('calFLugar') ? gid('calFLugar').value : '',
                act: gid('calFAct') ? gid('calFAct').value : '',
                q: gid('calFQ') ? gid('calFQ').value.trim() : ''
            };
            renderCalendario();
        };
        ['calFLugar', 'calFAct'].forEach(id => { const el = gid(id); if (el) el.addEventListener('change', setFiltro); });
        (function () {
            const fq = gid('calFQ');
            if (!fq) return;
            let tm = null;
            fq.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(setFiltro, 220); });
        })();
        (function () {
            const fd = gid('calFDia');
            if (!fd) return;
            fd.addEventListener('change', () => {
                if (!fd.value) return;
                Cal.sel = fd.value;
                const d = deISO(fd.value);
                Cal.ref = new Date(d.getFullYear(), d.getMonth(), 1);
                renderCalendario();
            });
        })();
        (function () {
            const fl = gid('calFLimpiar');
            if (!fl) return;
            fl.addEventListener('click', () => {
                Cal.filtro = { lugar: '', act: '', q: '' };
                if (gid('calFLugar')) gid('calFLugar').value = '';
                if (gid('calFAct')) gid('calFAct').value = '';
                if (gid('calFQ')) gid('calFQ').value = '';
                if (gid('calFDia')) gid('calFDia').value = '';
                renderCalendario();
            });
        })();

        gid('calHoy').onclick = () => { Cal.ref = new Date(); Cal.sel = hoyISO(); renderCalendario(); };

        gid('calNuevoEvento').onclick = () => abrirEvento(Cal.sel);
        gid('evClose').onclick = cerrarEvento;
        gid('evAbort').onclick = cerrarEvento;
        gid('evVis').querySelectorAll('[data-vis]').forEach(b => {
            b.onclick = () => { visSel = b.dataset.vis; pintarVis(); };
        });
        gid('evGuardar').onclick = () => {
            const r = Cal.crear({
                fecha: gid('evFecha').value,
                hora: gid('evHora').value,
                tipo: gid('evTipo').value,
                titulo: gid('evTitulo').value,
                paquetes: gid('evPaquetes').value,
                nota: gid('evNota').value,
                visibilidad: visSel
            });
            if (!r.ok) { gid('evError').textContent = r.error; return; }
            cerrarEvento();
            Cal.sel = r.evento.fecha;
            Cal.ref = deISO(r.evento.fecha);
            renderCalendario();
            if (typeof toast === 'function') toast('Evento agendado' + (r.evento.visibilidad === 'admin' ? ' · solo administración' : ' · todo el equipo'));
        };

        /* Programar rutas */
        gid('calProgramar').onclick = () => {
            gid('rutTope').textContent = CAP_BLOQUE();
            gid('rutError').textContent = '';
            gid('rutModal').classList.add('overlay--on');
        };
        gid('rutClose').onclick = () => gid('rutModal').classList.remove('overlay--on');
        gid('rutAbort').onclick = () => gid('rutModal').classList.remove('overlay--on');
        gid('rutCrear').onclick = () => {
            const semanas = Math.max(1, Math.min(12, Number(gid('rutSemanas').value) || 4));
            const r = programarRutas(semanas);
            if (!r.ok) { gid('rutError').textContent = r.error; return; }
            gid('rutModal').classList.remove('overlay--on');
            Cal.ref = new Date(); Cal.sel = hoyISO();
            renderCalendario();
            if (typeof toast === 'function') toast(r.turnos + ' turnos generados · los lugares los eligen los clientes');
        };
    });

    window.renderCalendario = renderCalendario;

})();
