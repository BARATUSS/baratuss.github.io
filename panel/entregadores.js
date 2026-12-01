/* ============================================================
   QUIÉN ENTREGA — por día (canal + responsable)
   ------------------------------------------------------------
   Cada día de entrega se define:
     · CANAL: Baratuss (reparto propio) · Agencia C807 · Domicilio C807
     · RESPONSABLE: una persona de la agenda de personal
       (empleada, transportista o agencia)
   Se guarda en `entregas_dias`: fecha, canal, personal_id y una
   copia del nombre/teléfono (por si esa persona se borra después).
   El default es Cindy · 7662-6575.
   ============================================================ */
(function () {
    'use strict';

    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
    const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

    const POR_DEFECTO = { nombre: 'Cindy', tel: '7662-6575' };
    const CANALES = [
        { k: 'baratuss', t: '🏠 Reparto Baratuss' },
        { k: 'agencia', t: '🚚 Agencia C807' },
        { k: 'domicilio', t: '🛵 Domicilio C807' },
    ];
    const ROLES = { empleado: '👩 Empleada', transportista: '🛵 Transportista', agencia: '🚚 Agencia' };

    const Entregadores = {
        dias: [], asignaciones: [], personal: [],

        /* los próximos 8 días de entrega (miércoles y sábado) */
        proximos() {
            const out = [];
            const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
            for (let i = 0; i < 42 && out.length < 8; i++) {
                const d = new Date(hoy); d.setDate(d.getDate() + i);
                if (d.getDay() === 3 || d.getDay() === 6) out.push(d);
            }
            return out;
        },

        async cargar() {
            const cont = $('calEntregadores');
            if (!cont) return;
            this.dias = this.proximos();
            try {
                const [asig, pers] = await Promise.all([
                    REAL.tabla('entregas_dias?select=fecha,canal,personal_id,entregador,entregador_tel&order=fecha.asc&limit=300').catch(() => []),
                    REAL.tabla('personal?select=id,nombre,telefono,rol,activo&order=id.asc&limit=200').catch(() => []),
                ]);
                this.asignaciones = asig || [];
                this.personal = (pers || []).filter(p => p.activo !== false);
            } catch (e) { this.asignaciones = []; this.personal = []; }
            this.pintar();
        },

        asignacionDe(f) {
            return this.asignaciones.find(x => String(x.fecha).slice(0, 10) === f) || null;
        },

        pintar() {
            const cont = $('calEntregadores');
            if (!cont) return;
            const hoyTxt = iso(new Date());

            const opcionesPersona = (selId) => this.personal.map(p =>
                `<option value="${p.id}" ${String(selId) === String(p.id) ? 'selected' : ''}>${esc(p.nombre)}${p.rol && p.rol !== 'empleado' ? ' · ' + ROLES[p.rol].slice(2) : ''}</option>`
            ).join('');

            const filas = this.dias.map(d => {
                const f = iso(d);
                const a = this.asignacionDe(f);
                const canal = (a && a.canal) || 'baratuss';
                const pid = a && a.personal_id ? a.personal_id : (this.personal[0] ? this.personal[0].id : '');
                const tel = (a && a.entregador_tel) || POR_DEFECTO.tel;
                const esHoy = f === hoyTxt;
                const sinAsignar = !a || !a.entregador;
                return `<tr data-fecha="${f}">
                    <td>
                        <b>${DIAS[d.getDay()].slice(0, 3)} ${d.getDate()} ${MESES[d.getMonth()]}</b>
                        ${esHoy ? ' <span class="chip chip--ok">hoy</span>' : ''}
                        ${sinAsignar ? ' <span class="chip chip--warn" title="Sin responsable asignado">⚠ sin asignar</span>' : ''}
                    </td>
                    <td>
                        <select class="ed-canal" style="width:100%;padding:6px;border-radius:8px;border:1px solid var(--border,#ddd)">
                            ${CANALES.map(c => `<option value="${c.k}" ${canal === c.k ? 'selected' : ''}>${c.t}</option>`).join('')}
                        </select>
                    </td>
                    <td>
                        <select class="ed-persona" style="width:100%;padding:6px;border-radius:8px;border:1px solid var(--border,#ddd)">
                            ${opcionesPersona(pid) || '<option value="">— agregá personal —</option>'}
                        </select>
                    </td>
                    <td style="white-space:nowrap;font-size:12px;color:var(--muted,#777)">${esc(tel)}</td>
                    <td style="text-align:right"><button class="btn btn--primary btn--sm ed-guardar">Guardar</button></td>
                </tr>`;
            }).join('');

            cont.innerHTML = `
            <div class="card" style="margin:0 0 16px">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:6px">
                    <h3 style="margin:0">🧑‍🚚 Quién entrega cada día</h3>
                    <div style="display:flex;gap:8px;flex-wrap:wrap">
                        <button class="btn btn--ghost btn--sm" id="edNuevaPersona">+ Agregar a la agenda</button>
                        <span class="muted" style="font-size:12px;align-self:center">Por defecto: <b>Cindy</b> · 7662-6575</span>
                    </div>
                </div>
                <p class="muted" style="margin:0 0 10px;font-size:13px">Elegí el canal y la persona. Ese nombre y teléfono son los que se le dicen a la clienta al confirmar.</p>
                <table class="table" style="width:100%">
                    <thead><tr><th>Día</th><th>Canal</th><th>Responsable</th><th>Teléfono</th><th></th></tr></thead>
                    <tbody>${filas}</tbody>
                </table>
            </div>`;

            cont.querySelectorAll('tr[data-fecha]').forEach(tr => {
                tr.querySelector('.ed-guardar').onclick = () => this.guardar(tr);
            });
            const b = $('edNuevaPersona');
            if (b) b.onclick = () => this.nuevaPersona();
        },

        async guardar(tr) {
            const fecha = tr.dataset.fecha;
            const canal = tr.querySelector('.ed-canal').value;
            const pid = tr.querySelector('.ed-persona').value;
            const p = this.personal.find(x => String(x.id) === String(pid));
            if (!p) { if (typeof toast === 'function') toast('Elegí quién entrega', true); return; }
            const btn = tr.querySelector('.ed-guardar');
            btn.disabled = true; btn.textContent = 'Guardando…';
            try {
                const cuerpo = {
                    fecha, canal,
                    personal_id: p.id,
                    entregador: p.nombre,
                    entregador_tel: p.telefono || '',
                    accion: 'escalar',
                    decidido_en: new Date().toISOString(),
                };
                if (this.asignacionDe(fecha)) await REAL.escribir('PATCH', 'entregas_dias?fecha=eq.' + fecha, cuerpo);
                else await REAL.escribir('POST', 'entregas_dias', cuerpo);
                const i = this.asignaciones.findIndex(x => String(x.fecha).slice(0, 10) === fecha);
                if (i >= 0) this.asignaciones[i] = cuerpo; else this.asignaciones.push(cuerpo);
                if (typeof toast === 'function') toast('✓ ' + fecha + ' → ' + p.nombre);
                btn.textContent = '✓';
                setTimeout(() => { this.pintar(); }, 700);
            } catch (e) {
                if (typeof toast === 'function') toast('No se pudo guardar: ' + e.message, true);
                btn.disabled = false; btn.textContent = 'Guardar';
            }
        },

        nuevaPersona() {
            const viejo = $('edModal'); if (viejo) viejo.remove();
            const caja = document.createElement('div');
            caja.id = 'edModal';
            caja.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px';
            caja.innerHTML = `<div style="background:var(--card,#fff);border-radius:16px;padding:18px;width:100%;max-width:420px">
                <h3 style="margin:0 0 10px">➕ Agregar a la agenda</h3>
                <label style="display:block;font-size:13px;margin-bottom:8px">Nombre
                    <input id="edN" placeholder="Ej: Marta" style="width:100%;padding:8px;border-radius:8px;border:1px solid var(--border,#ddd)"></label>
                <label style="display:block;font-size:13px;margin-bottom:8px">Teléfono
                    <input id="edT" placeholder="7662-6575" style="width:100%;padding:8px;border-radius:8px;border:1px solid var(--border,#ddd)"></label>
                <label style="display:block;font-size:13px;margin-bottom:8px">Rol
                    <select id="edR" style="width:100%;padding:8px;border-radius:8px;border:1px solid var(--border,#ddd)">
                        <option value="empleado">👩 Empleada</option>
                        <option value="transportista">🛵 Transportista</option>
                        <option value="agencia">🚚 Agencia</option>
                    </select></label>
                <div id="edErr" style="color:#c0392b;font-size:13px;min-height:16px;margin-bottom:6px"></div>
                <div style="display:flex;gap:8px;justify-content:flex-end">
                    <button class="btn btn--ghost" id="edCerrar">Cancelar</button>
                    <button class="btn btn--primary" id="edOk">Agregar</button>
                </div>
            </div>`;
            document.body.appendChild(caja);
            caja.querySelector('#edCerrar').onclick = () => caja.remove();
            caja.querySelector('#edOk').onclick = async () => {
                const nombre = caja.querySelector('#edN').value.trim();
                const tel = caja.querySelector('#edT').value.trim();
                const rol = caja.querySelector('#edR').value;
                if (!nombre) { caja.querySelector('#edErr').textContent = 'Ponele nombre.'; return; }
                try {
                    await REAL.escribir('POST', 'personal', { nombre, telefono: tel, rol, activo: true });
                    caja.remove();
                    if (typeof toast === 'function') toast('✓ ' + nombre + ' en la agenda');
                    await this.cargar();
                } catch (e) { caja.querySelector('#edErr').textContent = e.message; }
            };
        },
    };

    window.Entregadores = Entregadores;
})();
