/* ============================================================
   ENCUESTA DE BIENVENIDA — resultados ANÓNIMOS
   ------------------------------------------------------------
   Muestra SOLO porcentajes: qué buscan, cómo nos conocieron y
   la edad. Nunca el nombre, el teléfono ni el código de amiga
   de quien respondió (así lo pidió Cindy).

   Datos: tabla `encuestas_perfil` (lectura solo admin por RLS).
   ============================================================ */
(function () {
    'use strict';

    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    const ETIQUETAS = {
        interes: { ropa: '👗 Ropa', accesorios: '👜 Accesorios', maquillaje: '💄 Maquillaje', skincare: '🧴 Skincare' },
        origen: { instagram: '📱 Instagram', amiga: '💬 Una amiga', otro: '✨ De casualidad' },
        edad: { 'menos18': 'Menos de 18', '18-24': '18 – 24', '25-34': '25 – 34', '35-44': '35 – 44', '45+': '45 o más' },
    };
    const PREGUNTAS = [
        { clave: 'interes', titulo: '¿Qué buscan primero?' },
        { clave: 'origen', titulo: '¿Cómo nos conocieron?' },
        { clave: 'edad', titulo: 'Edad' },
    ];

    const Encuestas = {
        filas: [],
        error: '',
        cargado: false,
        // La encuesta tiene SU PROPIO rango (no hereda el 7/30 de Análisis,
        // porque son cosas distintas: dinero vs. quién es la clienta).
        dias: 30,

        async cambiarDias(d) {
            this.dias = Number(d) || 0;
            return this.cargar();
        },

        async cargar() {
            const cont = $('encRoot');
            if (!cont) return;
            if (typeof REAL === 'undefined' || !REAL || typeof REAL.tabla !== 'function') {
                this.pintar();
                return;
            }
            this.error = '';
            try {
                // Solo las 5 columnas de la encuesta: nada de user_id ni teléfono
                let q = 'encuestas_perfil?select=interes,origen,edad,creado_en&order=creado_en.desc&limit=5000';
                if (this.dias > 0) {
                    const desde = new Date(Date.now() - this.dias * 86400000).toISOString();
                    q += '&creado_en=gte.' + desde;
                }
                this.filas = await REAL.tabla(q) || [];
            } catch (e) {
                this.error = String(e.message || e);
                this.filas = [];
            }
            this.cargado = true;
            this.pintar();
        },

        // reparte las respuestas de una pregunta en porcentajes
        contar(clave) {
            const total = this.filas.filter(f => f[clave]).length;
            const mapa = {};
            this.filas.forEach(f => {
                const v = f[clave];
                if (!v) return;
                mapa[v] = (mapa[v] || 0) + 1;
            });
            const orden = Object.keys(ETIQUETAS[clave] || {});
            return {
                total,
                items: Object.keys(mapa)
                    .map(k => ({ clave: k, nombre: (ETIQUETAS[clave] || {})[k] || k, n: mapa[k], pct: total ? Math.round(mapa[k] * 100 / total) : 0 }))
                    .sort((a, b) => {
                        if (b.n !== a.n) return b.n - a.n;
                        const ia = orden.indexOf(a.clave), ib = orden.indexOf(b.clave);
                        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
                    }),
            };
        },

        pintar() {
            const cont = $('encRoot');
            if (!cont) return;

            if (this.error) {
                cont.innerHTML = '<div class="card"><b>No se pudieron leer las encuestas.</b><div class="mini" style="margin-top:6px;">'
                    + esc(this.error) + '</div><div class="mini" style="margin-top:6px;">Necesitás sesión de administradora para verlas.</div></div>';
                return;
            }
            if (!this.filas.length) {
                cont.innerHTML = '<div class="card"><div style="font-weight:800;margin-bottom:4px;">🎁 Encuesta de bienvenida</div>'
                    + '<div class="mini">Todavía no hay respuestas' + (this.dias > 0 ? ' en los últimos ' + this.dias + ' días' : '') + '. Aparecen acá en cuanto las clientas creen su cuenta.</div></div>';
                return;
            }

            const total = this.filas.length;
            const amigas = this.filas.filter(f => f.origen === 'amiga').length;
            const ultima = this.filas[0].creado_en ? new Date(this.filas[0].creado_en) : null;

            const bloques = PREGUNTAS.map(p => {
                const c = this.contar(p.clave);
                const filas = c.items.map(it => `
                    <div class="enc-barra">
                        <div class="enc-barra__top"><span>${esc(it.nombre)}</span><b>${it.pct}% <span class="mini">(${it.n})</span></b></div>
                        <div class="enc-barra__track"><div class="enc-barra__fill" style="width:${it.pct}%"></div></div>
                    </div>`).join('');
                return `<div class="enc-bloque">
                    <div class="enc-bloque__tit">${esc(p.titulo)}</div>
                    ${filas || '<div class="mini">Sin respuestas.</div>'}
                    <div class="mini enc-bloque__pie">${c.total} respuesta${c.total === 1 ? '' : 's'}</div>
                </div>`;
            }).join('');

            cont.innerHTML = `
                <div class="card">
                    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
                        <div>
                            <div style="font-weight:800;font-size:1.02rem;">🎁 De dónde vienen y qué buscan</div>
                            <div class="mini" style="margin-top:4px;">Resultados de la encuesta de bienvenida · <b>${total}</b> respuesta${total === 1 ? '' : 's'}${ultima ? ' · última el ' + ultima.toLocaleDateString('es-SV', { day: '2-digit', month: 'short' }) : ''}</div>
                        </div>
                        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                            <div class="enc-chip">🔒 Solo porcentajes, sin nombres</div>
                            <div style="display:flex;gap:4px;background:#f4f4f4;border-radius:999px;padding:3px;">
                                <button class="enc-rango" data-dias="30" onclick="Encuestas.cambiarDias(30)">30 días</button>
                                <button class="enc-rango" data-dias="90" onclick="Encuestas.cambiarDias(90)">90 días</button>
                                <button class="enc-rango" data-dias="0" onclick="Encuestas.cambiarDias(0)">Todo</button>
                            </div>
                        </div>
                    </div>
                        <div class="mini" style="margin-top:8px;padding:8px 10px;background:#f7f7f7;border-radius:10px;line-height:1.5;">
                        Acá no se muestra el nombre, el teléfono ni el contacto de quien respondió.
                        El dato de quién recomendó se guarda aparte (solo para su premio) y se ve en su pedido, no en la encuesta.
                    </div>
                    <div class="enc-grid">${bloques}</div>
                    <div class="mini" style="margin-top:12px;">💬 <b>${amigas}</b> llegaron por recomendación de una amiga (${Math.round(amigas * 100 / total)}% de las respuestas).</div>
                </div>`;
            cont.querySelectorAll('.enc-rango').forEach(b => {
                const on = Number(b.getAttribute('data-dias')) === Number(this.dias);
                b.classList.toggle('on', on);
            });
        },
    };

    window.Encuestas = Encuestas;
})();
