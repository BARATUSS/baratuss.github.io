/* ============================================================
   QUIÉN ENTREGA — por día
   ------------------------------------------------------------
   Se asigna la persona que entrega cada miércoles y sábado.
   El default es Cindy · 7662-6575.
   Se guarda en la tabla real `entregas_dias` (fecha, accion,
   entregador, entregador_tel). De ahí lo lee el WhatsApp para
   decirle a la clienta con quién coordina.
   ============================================================ */
(function () {
    'use strict';

    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
    const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

    const POR_DEFECTO = { nombre: 'Cindy', tel: '7662-6575' };
    const PERSONAS = [
        { nombre: 'Cindy', tel: '7662-6575' },
        { nombre: 'Baratuss (correo oficial)', tel: '', oculto: true },
        { nombre: 'Otra persona…', tel: '', libre: true },
    ];

    const Entregadores = {
        filas: [],
        dias: [],

        /* los próximos 8 días de entrega (miércoles 3 y sábado 6) */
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
            const dias = this.proximos();
            this.dias = dias;
            let filas = [];
            try {
                if (typeof REAL !== 'undefined' && REAL.tabla) {
                    filas = await REAL.tabla('entregas_dias?select=fecha,entregador,entregador_tel&order=fecha.asc&limit=200') || [];
                }
            } catch (e) { filas = []; }
            this.filas = filas;
            this.pintar();
        },

        deFecha(isoFecha) {
            const f = this.filas.find(x => String(x.fecha).slice(0, 10) === isoFecha);
            return (f && f.entregador) ? { nombre: f.entregador, tel: f.entregador_tel || '' } : null;
        },

        pintar() {
            const cont = $('calEntregadores');
            if (!cont) return;
            const hoyTxt = iso(new Date());

            const filas = this.dias.map(d => {
                const f = iso(d);
                const quien = this.deFecha(f) || POR_DEFECTO;
                const esHoy = f === hoyTxt;
                return `<tr data-fecha="${f}">
                    <td>
                        <b>${DIAS[d.getDay()].slice(0, 3)} ${d.getDate()} ${MESES[d.getMonth()]}</b>
                        ${esHoy ? ' <span class="chip chip--ok">hoy</span>' : ''}
                    </td>
                    <td><input class="ed-nombre" value="${esc(quien.nombre)}" style="width:100%;max-width:180px;padding:6px;border-radius:8px;border:1px solid var(--border,#ddd)"></td>
                    <td><input class="ed-tel" value="${esc(quien.tel)}" placeholder="7662-6575" style="width:100%;max-width:130px;padding:6px;border-radius:8px;border:1px solid var(--border,#ddd)"></td>
                    <td style="text-align:right"><button class="btn btn--primary btn--sm ed-guardar">Guardar</button></td>
                </tr>`;
            }).join('');

            cont.innerHTML = `
            <div class="card" style="margin:0 0 16px">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px">
                    <h3 style="margin:0">🧑‍🚚 Quién entrega cada día</h3>
                    <span class="muted" style="font-size:12px">Por defecto: <b>Cindy</b> · 7662-6575</span>
                </div>
                <p class="muted" style="margin:0 0 10px;font-size:13px">Este nombre y teléfono son los que se le dicen a la clienta cuando confirma su entrega.</p>
                <table class="table" style="width:100%">
                    <thead><tr><th>Día</th><th>Quién entrega</th><th>Teléfono</th><th></th></tr></thead>
                    <tbody>${filas}</tbody>
                </table>
            </div>`;

            cont.querySelectorAll('tr[data-fecha]').forEach(tr => {
                tr.querySelector('.ed-guardar').onclick = () => this.guardar(tr);
            });
        },

        async guardar(tr) {
            const fecha = tr.dataset.fecha;
            const nombre = (tr.querySelector('.ed-nombre').value || '').trim() || POR_DEFECTO.nombre;
            const tel = (tr.querySelector('.ed-tel').value || '').trim() || (nombre === 'Cindy' ? POR_DEFECTO.tel : '');
            const btn = tr.querySelector('.ed-guardar');
            btn.disabled = true; btn.textContent = 'Guardando…';
            try {
                if (!(typeof REAL !== 'undefined' && REAL.escribir)) throw new Error('sin conexión a la base');
                const existe = this.filas.find(x => String(x.fecha).slice(0, 10) === fecha);
                const cuerpo = { fecha, accion: 'escalar', entregador: nombre, entregador_tel: tel, decidido_en: new Date().toISOString() };
                if (existe) await REAL.escribir('PATCH', 'entregas_dias?fecha=eq.' + fecha, cuerpo);
                else await REAL.escribir('POST', 'entregas_dias', cuerpo);
                const i = this.filas.findIndex(x => String(x.fecha).slice(0, 10) === fecha);
                if (i >= 0) this.filas[i] = cuerpo; else this.filas.push(cuerpo);
                if (typeof toast === 'function') toast('✓ ' + fecha + ' → ' + nombre);
                btn.textContent = '✓ Guardado';
                setTimeout(() => { btn.disabled = false; btn.textContent = 'Guardar'; }, 1200);
            } catch (e) {
                if (typeof toast === 'function') toast('No se pudo guardar: ' + e.message, true);
                btn.disabled = false; btn.textContent = 'Guardar';
            }
        },
    };

    window.Entregadores = Entregadores;
})();
