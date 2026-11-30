/* ============================================================
   LISTA DE ESPERA — quién quiere lo que está agotado
   ------------------------------------------------------------
   Se alimenta del corazón ❤️ de la tienda: cada favorito es
   un cliente interesado. Acá se ve, por producto agotado,
   cuántos lo quieren y a quién avisarle cuando llegue.

   No crea tablas: usa `wishlists` (favoritos) + `profiles`.
   ============================================================ */
(function () {
    'use strict';

    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const fecha = iso => iso ? new Date(iso).toLocaleDateString('es-SV', { day: '2-digit', month: 'short' }) : '';

    const Espera = {
        datos: [],
        error: '',
        cargado: false,

        async cargar() {
            const cont = $('esperaRoot');
            if (!cont) return;
            if (typeof REAL === 'undefined' || !REAL || typeof REAL.tabla !== 'function') {
                this.pintar([]);
                return;
            }
            this.error = '';
            let favs = [], perfiles = [], inv = [];
            try {
                favs = await REAL.tabla('wishlists?select=id,user_id,product_id,created_at&order=created_at.desc&limit=500') || [];
                if (favs.length) {
                    const ids = [...new Set(favs.map(f => f.user_id).filter(Boolean))];
                    const pids = [...new Set(favs.map(f => f.product_id).filter(Boolean))];
                    if (ids.length) perfiles = await REAL.tabla('profiles?select=id,name,email,phone&id=in.(' + ids.join(',') + ')') || [];
                    if (pids.length) inv = await REAL.tabla('inventory?select=id,nombre,sale_price,stock,imagen_url&id=in.(' + pids.join(',') + ')') || [];
                }
            } catch (e) {
                this.error = String(e.message || e);
            }

            const porCliente = {};
            perfiles.forEach(p => { porCliente[p.id] = p; });
            const porProducto = {};
            inv.forEach(p => { porProducto[p.id] = p; });

            const grupos = {};
            favs.forEach(f => {
                const p = porProducto[f.product_id];
                if (!p) return;
                if (Number(p.stock || 0) > 0) return;   // solo agotados
                if (!grupos[p.id]) grupos[p.id] = { producto: p, gente: [] };
                grupos[p.id].gente.push({ favorito: f, cliente: porCliente[f.user_id] || null });
            });

            this.datos = Object.values(grupos).sort((a, b) => b.gente.length - a.gente.length);
            this.cargado = true;
            this.pintar(this.datos);
        },

        pintar(grupos) {
            const cont = $('esperaRoot');
            if (!cont) return;

            const cabecera = `<div class="panel" style="margin-top:16px;">
                <div class="panel__head">
                    <div>
                        <h2>❤️ Lista de espera</h2>
                        <p class="muted">Quién quiere lo que está agotado. Sale del corazón de la tienda: cuando el producto vuelve, estos son los clientes a avisar.</p>
                    </div>
                    <button class="btn btn--ghost btn--sm" onclick="Espera.cargar()">↻ Actualizar</button>
                </div>`;

            if (this.error) {
                cont.innerHTML = cabecera + `<div class="esp-vacio">No se pudo leer la lista (${esc(this.error)}).<br>La tabla <code>wishlists</code> solo deja ver los favoritos propios; si pasa siempre, hay que abrir la lectura al administrador.</div></div>`;
                return;
            }
            if (!grupos.length) {
                cont.innerHTML = cabecera + `<div class="esp-vacio">Nadie tiene productos agotados en favoritos todavía.<br><small>En la tienda, el cliente toca el ❤️ de un producto y aparece acá cuando se agota.</small></div></div>`;
                return;
            }

            const filas = grupos.map(g => {
                const p = g.producto;
                const gente = g.gente.map(({ favorito, cliente }) => {
                    const nom = cliente ? (cliente.name || 'Sin nombre') : 'Cliente';
                    const tel = cliente && cliente.phone ? String(cliente.phone).replace(/\D/g, '') : '';
                    const wa = tel ? `<a class="btn btn--ghost btn--xs" href="https://wa.me/503${tel.slice(-8)}" target="_blank" rel="noopener">WhatsApp</a>` : '';
                    return `<div class="esp-persona">
                        <b>${esc(nom)}</b>
                        <small>${cliente && cliente.email ? esc(cliente.email) : ''}${cliente && cliente.phone ? ' · ' + esc(cliente.phone) : ''} · ${fecha(favorito.created_at)}</small>
                        ${wa}
                    </div>`;
                }).join('');
                return `<div class="esp-grupo">
                    <div class="esp-grupo__top">
                        <b>${esc(p.nombre)}</b>
                        <span class="chip chip--bad">${g.gente.length} interesado${g.gente.length === 1 ? '' : 's'}</span>
                    </div>
                    ${gente}
                </div>`;
            }).join('');

            cont.innerHTML = cabecera + filas + `</div>`;
        },
    };

    window.Espera = Espera;
})();
