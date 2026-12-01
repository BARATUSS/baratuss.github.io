/* ============================================================
   PERSONAL — equipo y transporte
   ------------------------------------------------------------
   Agenda de quiénes entregan: empleadas, transportistas y agencias.
   Desde acá se crea, edita, desactiva y se asignan los días.
   Los horarios y las horas NO se tocan: solo cambia quién entrega.
   Si se cambia la persona de un día con pedidos, se avisa a las
   clientas por WhatsApp.
   ============================================================ */
(function () {
    'use strict';

    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
    const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    const ROLES = {
        empleado: { t: '👩 Empleada', chip: 'chip--ok' },
        transportista: { t: '🛵 Transportista', chip: 'chip--warn' },
        agencia: { t: '🚚 Agencia', chip: 'chip--info' },
    };
    const CANALES = [
        { k: 'baratuss', t: '🏠 Reparto Baratuss' },
        { k: 'agencia', t: '🚚 Agencia C807' },
        { k: 'domicilio', t: '🛵 Domicilio C807' },
    ];

    const Personal = {
        gente: [], asignaciones: [], cargado: false,

        async cargar() {
            const cont = $('persRoot');
            if (!cont) return;
            try {
                const [g, a] = await Promise.all([
                    REAL.tabla('personal?select=id,nombre,telefono,rol,zona,costo_base,activo,notas&order=id.asc&limit=200').catch(() => []),
                    REAL.tabla('entregas_dias?select=fecha,canal,personal_id,entregador,entregador_tel&order=fecha.asc&limit=400').catch(() => []),
                ]);
                this.gente = g || [];
                this.asignaciones = a || [];
                this.cargado = true;
            } catch (e) {
                cont.innerHTML = `<div class="card"><p>No se pudo leer el personal: ${esc(e.message)}</p></div>`;
                return;
            }
            this.pintar();
        },

        diasDe(id) {
            return this.asignaciones
                .filter(x => String(x.personal_id) === String(id))
                .map(x => String(x.fecha).slice(0, 10))
                .sort();
        },

        pintar() {
            const cont = $('persRoot');
            if (!cont) return;
            const hoyTxt = iso(new Date());
            const activos = this.gente.filter(p => p.activo !== false);
            const inactivos = this.gente.filter(p => p.activo === false);

            const fila = (p) => {
                const dias = this.diasDe(p.id).filter(f => f >= hoyTxt);
                const rol = ROLES[p.rol] || ROLES.empleado;
                return `<tr data-id="${p.id}" style="${p.activo === false ? 'opacity:.55' : ''}">
                    <td><b>${esc(p.nombre)}</b></td>
                    <td><span class="chip ${rol.chip}">${rol.t}</span></td>
                    <td style="white-space:nowrap">${esc(p.telefono || '—')}</td>
                    <td>${dias.length ? dias.slice(0, 4).map(f => `<span class="chip">${DIAS[new Date(f + 'T12:00').getDay()]} ${Number(f.slice(8))}</span>`).join(' ') + (dias.length > 4 ? ` <span class="muted">+${dias.length - 4}</span>` : '') : '<span class="muted">sin días</span>'}</td>
                    <td>${p.activo === false ? '<span class="chip chip--bad">inactiva</span>' : '<span class="chip chip--ok">activa</span>'}</td>
                    <td style="text-align:right;white-space:nowrap">
                        <button class="btn btn--ghost btn--sm p-editar">✏️</button>
                        <button class="btn btn--ghost btn--sm p-dias">📅 Días</button>
                        <button class="btn btn--ghost btn--sm p-estado">${p.activo === false ? '↩️ Activar' : '⏸️ Desactivar'}</button>
                    </td>
                </tr>`;
            };

            cont.innerHTML = `
            <div class="page-head" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
                <div>
                    <h1 style="margin:0">🧑‍🚚 Personal</h1>
                    <p class="muted" style="margin:4px 0 0">Quiénes entregan. Los horarios y las horas no se tocan: solo cambia la persona.</p>
                </div>
                <button class="btn btn--primary" id="pNuevo">+ Agregar persona</button>
            </div>

            <div class="card" style="margin-top:14px">
                <table class="table" style="width:100%">
                    <thead><tr><th>Nombre</th><th>Rol</th><th>Teléfono</th><th>Días asignados</th><th>Estado</th><th></th></tr></thead>
                    <tbody>${activos.map(fila).join('') || '<tr><td colspan="6" class="muted">Todavía no hay nadie. Agregá a la primera persona.</td></tr>'}</tbody>
                </table>
            </div>

            ${inactivos.length ? `<div class="card" style="margin-top:14px">
                <h3 style="margin:0 0 8px">Inactivas</h3>
                <table class="table" style="width:100%"><tbody>${inactivos.map(fila).join('')}</tbody></table>
            </div>` : ''}

            <p class="muted" style="font-size:12px;margin-top:12px">
                Por defecto entrega <b>Cindy · 7662-6575</b> todos los días (miércoles, jueves y sábado).
                Solo cambiás manualmente cuando alguien más cubre el día.
            </p>`;

            $('pNuevo').onclick = () => this.modal();
            cont.querySelectorAll('tr[data-id]').forEach(tr => {
                const id = Number(tr.dataset.id);
                const p = this.gente.find(x => x.id === id);
                tr.querySelector('.p-editar').onclick = () => this.modal(p);
                tr.querySelector('.p-dias').onclick = () => this.modalDias(p);
                tr.querySelector('.p-estado').onclick = () => this.cambiarEstado(p);
            });
        },

        modal(p) {
            const viejo = $('pModal'); if (viejo) viejo.remove();
            const caja = document.createElement('div');
            caja.id = 'pModal';
            caja.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px';
            caja.innerHTML = `<div style="background:var(--card,#fff);border-radius:16px;padding:18px;width:100%;max-width:440px">
                <h3 style="margin:0 0 12px">${p ? '✏️ Editar' : '➕ Agregar'} persona</h3>
                <label style="display:block;font-size:13px;margin-bottom:8px">Nombre
                    <input id="pN" value="${esc(p ? p.nombre : '')}" placeholder="Ej: Marta" style="width:100%;padding:8px;border-radius:8px;border:1px solid var(--border,#ddd)"></label>
                <label style="display:block;font-size:13px;margin-bottom:8px">Teléfono
                    <input id="pT" value="${esc(p ? p.telefono || '' : '')}" placeholder="7662-6575" style="width:100%;padding:8px;border-radius:8px;border:1px solid var(--border,#ddd)"></label>
                <label style="display:block;font-size:13px;margin-bottom:8px">Rol
                    <select id="pR" style="width:100%;padding:8px;border-radius:8px;border:1px solid var(--border,#ddd)">
                        ${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${p && p.rol === k ? 'selected' : ''}>${v.t}</option>`).join('')}
                    </select></label>
                <label style="display:block;font-size:13px;margin-bottom:8px">Zona o punto (opcional)
                    <input id="pZ" value="${esc(p ? p.zona || '' : '')}" placeholder="Metrocentro / San Salvador" style="width:100%;padding:8px;border-radius:8px;border:1px solid var(--border,#ddd)"></label>
                <div id="pErr" style="color:#c0392b;font-size:13px;min-height:16px;margin-bottom:6px"></div>
                <div style="display:flex;gap:8px;justify-content:flex-end">
                    <button class="btn btn--ghost" id="pCerrar">Cancelar</button>
                    <button class="btn btn--primary" id="pOk">${p ? 'Guardar' : 'Agregar'}</button>
                </div>
            </div>`;
            document.body.appendChild(caja);
            $('pCerrar').onclick = () => caja.remove();
            $('pOk').onclick = async () => {
                const cuerpo = {
                    nombre: $('pN').value.trim(),
                    telefono: $('pT').value.trim(),
                    rol: $('pR').value,
                    zona: $('pZ').value.trim(),
                };
                if (!cuerpo.nombre) { $('pErr').textContent = 'Ponele nombre.'; return; }
                try {
                    if (p) await REAL.escribir('PATCH', 'personal?id=eq.' + p.id, cuerpo);
                    else await REAL.escribir('POST', 'personal', Object.assign({ activo: true }, cuerpo));
                    caja.remove();
                    if (typeof toast === 'function') toast(p ? '✓ Guardado' : '✓ ' + cuerpo.nombre + ' agregada');
                    await this.cargar();
                } catch (e) { $('pErr').textContent = e.message; }
            };
        },

        async cambiarEstado(p) {
            try {
                await REAL.escribir('PATCH', 'personal?id=eq.' + p.id, { activo: p.activo === false });
                await this.cargar();
            } catch (e) { if (typeof toast === 'function') toast(e.message, true); }
        },

        /* Asignar días a esta persona */
        modalDias(p) {
            const viejo = $('pModal'); if (viejo) viejo.remove();
            const asignados = new Set(this.diasDe(p.id));
            const dias = [];
            const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
            for (let i = 0; i < 42 && dias.length < 12; i++) {
                const d = new Date(hoy); d.setDate(d.getDate() + i);
                if ([3, 4, 6].includes(d.getDay())) dias.push(d);   /* mié, jue, sáb */
            }
            const caja = document.createElement('div');
            caja.id = 'pModal';
            caja.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px';
            caja.innerHTML = `<div style="background:var(--card,#fff);border-radius:16px;padding:18px;width:100%;max-width:460px">
                <h3 style="margin:0 0 6px">📅 Días de ${esc(p.nombre)}</h3>
                <p class="muted" style="margin:0 0 10px;font-size:13px">Marcá los días que entrega. Se cambia solo la persona: las horas y los turnos quedan igual.</p>
                <div id="pDias" style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px">
                    ${dias.map(d => {
                        const f = iso(d);
                        const on = asignados.has(f);
                        return `<label style="display:flex;align-items:center;gap:6px;border:1px solid var(--border,#ddd);border-radius:10px;padding:6px 10px;cursor:pointer">
                            <input type="checkbox" class="p-dia" data-fecha="${f}" ${on ? 'checked' : ''}>
                            <span style="font-size:13px">${DIAS[d.getDay()]} ${d.getDate()} ${MESES[d.getMonth()]}</span>
                        </label>`;
                    }).join('')}
                </div>
                <label style="display:block;font-size:13px;margin-bottom:14px">Canal de esos días
                    <select id="pCanal" style="width:100%;padding:8px;border-radius:8px;border:1px solid var(--border,#ddd)">
                        ${CANALES.map(c => `<option value="${c.k}">${c.t}</option>`).join('')}
                    </select></label>
                <div id="pErr" style="color:#c0392b;font-size:13px;min-height:16px;margin-bottom:6px"></div>
                <div style="display:flex;gap:8px;justify-content:flex-end">
                    <button class="btn btn--ghost" id="pCerrar">Cancelar</button>
                    <button class="btn btn--primary" id="pOk">Asignar</button>
                </div>
            </div>`;
            document.body.appendChild(caja);
            $('pCerrar').onclick = () => caja.remove();
            $('pOk').onclick = async () => {
                const marcados = [...caja.querySelectorAll('.p-dia')].filter(x => x.checked).map(x => x.dataset.fecha);
                if (!marcados.length) { $('pErr').textContent = 'Marcá al menos un día.'; return; }
                const canal = $('pCanal').value;
                let avisados = 0;
                try {
                    for (const fecha of marcados) {
                        const antes = this.asignaciones.find(x => String(x.fecha).slice(0, 10) === fecha);
                        const cuerpo = {
                            fecha, canal, personal_id: p.id,
                            entregador: p.nombre, entregador_tel: p.telefono || '',
                            accion: 'escalar', decidido_en: new Date().toISOString(),
                        };
                        if (antes) await REAL.escribir('PATCH', 'entregas_dias?fecha=eq.' + fecha, cuerpo);
                        else await REAL.escribir('POST', 'entregas_dias', cuerpo);
                        /* si cambió la persona y ya había pedidos, se avisa */
                        if (antes && antes.entregador && antes.entregador !== p.nombre) {
                            avisados += await this.avisarCambio(fecha, p);
                        }
                    }
                    caja.remove();
                    if (typeof toast === 'function') toast('✓ Días asignados' + (avisados ? ' · ' + avisados + ' clienta(s) avisada(s)' : ''));
                    await this.cargar();
                } catch (e) { $('pErr').textContent = e.message; }
            };
        },

        /* Avisa a las clientas de ese día que cambió quién entrega */
        async avisarCambio(fecha, p) {
            let n = 0;
            try {
                const desp = await REAL.tabla('despachos?select=order_reference&fecha_programada=eq.' + fecha + '&limit=100') || [];
                if (!desp.length) return 0;
                const refs = desp.map(d => d.order_reference);
                const ordenes = await REAL.tabla('orders?select=reference,customer_phone,customer_name&reference=in.(' + refs.map(encodeURIComponent).join(',') + ')&limit=100') || [];
                const token = await REAL.token();
                const texto = (nombre) => 'Hola ' + (nombre || '') + ' 💛 Te avisamos un cambio: tu entrega la hará ahora *' + p.nombre + '*, comunicate al *' + (p.telefono || '') + ' para recoger tu paquete. El día y la hora siguen igual.';
                for (const o of ordenes) {
                    const tel = String(o.customer_phone || '').replace(/\D/g, '');
                    if (!tel) continue;
                    await fetch(REAL.SB_URL + '/functions/v1/wa-enviar', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', apikey: REAL.SB_ANON, Authorization: 'Bearer ' + (token || REAL.SB_ANON) },
                        body: JSON.stringify({ to: tel, texto: texto(o.customer_name) }),
                    });
                    n++;
                }
            } catch (e) { /* no corta la asignación */ }
            return n;
        },
    };

    window.Personal = Personal;
})();
