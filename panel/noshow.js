/* ============================================================
   CERRAR PUNTO — no show
   El no-show se marca al cerrar el punto (cuando ya te fuiste).
   De acá sale: el registro en la base, el mensaje al cliente y,
   en el segundo intento, la devolución con la retención del 10%.
   ============================================================ */
(function () {
    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const money = (n) => '$' + Number(n || 0).toFixed(2);

    const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

    let abierto = null;      // id de la parada abierta en el modal
    let trabajando = false;

    function hoyISO() {
        const d = new Date();
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }

    function fechaTxt(iso) {
        if (!iso) return 'sin fecha';
        const p = String(iso).slice(0, 10).split('-');
        if (p.length < 3) return iso;
        const d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
        return DIAS[d.getDay()] + ' ' + Number(p[2]) + ' ' + MESES[Number(p[1]) - 1];
    }

    /* ¿La parada ya terminó? (si no, avisamos antes de cerrarla) */
    function finDeParada(s) {
        const txt = String(s.slot || '') + ' ' + String(s.from || '') + ' ' + String(s.to || '');
        const horas = txt.match(/(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})/);
        if (horas) return horas[2];
        const sola = String(s.to || '').match(/(\d{1,2}:\d{2})/);
        return sola ? sola[1] : '';
    }

    function yaTermino(g) {
        if (g.pasado) return true;
        if (!g.esHoy) return false;
        const fin = finDeParada(g.stop);
        if (!fin) return true;
        const ahora = new Date();
        const [h, m] = fin.split(':').map(Number);
        return (ahora.getHours() * 60 + ahora.getMinutes()) >= (h * 60 + m);
    }

    /* Pedidos que siguen sin entregarse (y siguen vivos) */
    function pendientesDe(paradaId) {
        const orders = (window.Store && Store.orders) || [];
        return orders.filter(o =>
            o.stop_id === paradaId &&
            !['entregado', 'cancelado', 'espera-pago', 'contingencia'].includes(o.state));
    }

    function paradas() {
        const stops = (window.Store && Store.stops) || [];
        const hoy = hoyISO();
        return stops.map(s => {
            const pedidos = pendientesDe(s.id);
            return {
                stop: s,
                pedidos,
                fecha: s.date || '',
                pasado: !!s.date && s.date < hoy,
                esHoy: !!s.date && s.date === hoy,
            };
        }).filter(g => g.pedidos.length > 0)
            .sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
    }

    /* ---------------------------------------------------------------
       PINTAR
       --------------------------------------------------------------- */
    function render() {
        const root = $('noshowRoot');
        if (!root) return;
        const grupos = paradas();

        if (!grupos.length) {
            const b0 = $('navNsBadge');
            if (b0) b0.style.display = 'none';
            root.innerHTML = `
                <div class="empty" style="padding:28px;text-align:center">
                    <div style="font-size:2rem">✅</div>
                    <b>No quedó nada sin cerrar</b>
                    <div style="color:var(--gray-600);margin-top:6px">
                        Todo lo que estaba en un punto ya se entregó o ya se cerró.
                    </div>
                </div>`;
            return;
        }

        const porCerrar = grupos.filter(g => g.pasado || g.esHoy).length;

        /* El número en el menú: cuántos puntos quedaron sin cerrar */
        const badge = $('navNsBadge');
        if (badge) {
            badge.textContent = porCerrar;
            badge.style.display = porCerrar ? '' : 'none';
        }

        root.innerHTML = `
            <div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:14px">
                <div class="kpi kpi--accent" style="min-width:190px">
                    <div class="kpi__label">Sin cerrar</div>
                    <div class="kpi__value">${porCerrar}</div>
                    <div class="kpi__sub">puntos ya pasados</div>
                </div>
                <div class="kpi" style="min-width:190px">
                    <div class="kpi__label">Paquetes sin entregar</div>
                    <div class="kpi__value">${grupos.reduce((n, g) => n + g.pedidos.length, 0)}</div>
                    <div class="kpi__sub">en todos los puntos</div>
                </div>
            </div>
            ${porCerrar ? `<div style="background:#fff7ed;border:1px solid #fed7aa;color:#92400e;border-radius:12px;padding:12px 14px;margin-bottom:14px;font-size:.86rem">
                ⚠️ Tenés <b>${porCerrar}</b> punto${porCerrar > 1 ? 's' : ''} que ya pasó y quedó sin cerrar.
                Cerrá el punto para avisarle a la clienta que no vino.
            </div>` : ''}
            ${grupos.map(g => tarjeta(g)).join('')}
        `;
    }

    function tarjeta(g) {
        const s = g.stop;
        const n = g.pedidos.length;
        const plata = g.pedidos.reduce((t, o) => t + (Number(o.total) || 0), 0);
        const tono = g.pasado ? '#b45309' : (g.esHoy ? '#0f766e' : 'var(--gray-600)');
        return `
            <div style="background:#fff;border:1px solid var(--gray-200);border-left:4px solid ${tono};border-radius:14px;padding:14px 16px;margin-bottom:10px;display:flex;gap:14px;align-items:center;flex-wrap:wrap">
                <div style="flex:1;min-width:220px">
                    <div style="font-weight:800;font-size:.95rem">
                        ${esc(fechaTxt(g.fecha))} · ${esc(s.place || 'Punto')}
                    </div>
                    <div style="color:var(--gray-600);font-size:.8rem;margin-top:3px">
                        ${esc(s.slot || (s.from ? s.from + '–' + s.to : ''))} ·
                        <b style="color:${tono}">${n} sin entregar</b> · ${money(plata)}
                        · <span style="color:#0f766e">✅ ${g.pedidos.filter(o => o.confirmado === 'si').length} confirmaron</span>
                        · <span style="color:#b45309">⏳ ${g.pedidos.filter(o => o.confirmado !== 'si').length} sin confirmar</span>
                    </div>
                    ${yaTermino(g) ? '' : `<div style="color:#92400e;font-size:.78rem;margin-top:4px">⏳ Todavía no termina (hasta ${esc(finDeParada(s) || '—')}): podés seguir entregando.</div>`}
                </div>
                <button class="btn btn--primary btn--sm" data-ns-abrir="${esc(s.id)}">
                    🚫 Cerrar punto
                </button>
            </div>`;
    }

    /* ---------------------------------------------------------------
       MODAL
       --------------------------------------------------------------- */
    function modal(grupo) {
        const prev = $('nsModal');
        if (prev) prev.remove();
        const s = grupo.stop;
        const div = document.createElement('div');
        div.id = 'nsModal';
        div.style.cssText = 'position:fixed;inset:0;z-index:90;background:rgba(20,14,16,.45);display:flex;align-items:flex-start;justify-content:center;padding:24px 12px;overflow:auto';
        div.innerHTML = `
            <div style="background:#fff;border-radius:16px;max-width:640px;width:100%;box-shadow:0 20px 60px rgba(0,0,0,.25);overflow:hidden">
                <div style="padding:18px 20px;border-bottom:1px solid var(--gray-200)">
                    <div style="font-size:1.05rem;font-weight:800">Cerrar punto · ${esc(fechaTxt(grupo.fecha))}</div>
                    <div style="color:var(--gray-600);font-size:.82rem;margin-top:4px">
                        ${esc(s.place || '')} · ${esc(s.slot || '')}
                    </div>
                </div>
                <div style="padding:16px 20px">
                    ${yaTermino(grupo) ? '' : `<div style="background:#fff7ed;border:1px solid #fed7aa;color:#92400e;border-radius:10px;padding:10px 12px;margin-bottom:12px;font-size:.82rem">
                        ⏳ Este punto todavía no termina (hasta ${esc(finDeParada(s) || '—')}). Si cerrás ahora, se les avisa antes de tiempo.
                    </div>`}
                    <div style="font-size:.86rem;color:var(--gray-700);margin-bottom:12px">
                        Marcá quién <b>sí</b> retiró su pedido. A los que queden marcados se les avisa:
                        si <b>confirmó y no vino</b>, «no te vimos»; si <b>nunca confirmó</b>, «no nos confirmaste, no salimos con tu pedido».
                    </div>
                    ${grupo.pedidos.map(o => `
                        <label style="display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border:1px solid var(--gray-200);border-radius:10px;margin-bottom:8px;cursor:pointer">
                            <input type="checkbox" data-ns-ped="${esc(o.reference)}" checked style="margin-top:3px;width:18px;height:18px">
                            <span style="flex:1">
                                <b style="font-size:.88rem">${esc(o.customer_name || 'Cliente')}</b>
                                <span style="color:var(--gray-500);font-size:.78rem"> · ${esc(o.reference)}</span>
                                <div style="color:var(--gray-600);font-size:.78rem;margin-top:2px">
                                    ${o.confirmado === 'si' ? '<b style="color:#0f766e">✅ confirmó</b>' : '<b style="color:#b45309">⏳ no confirmó</b>'}
                                    · ⏰ ${esc(o.slot || '—')} · ${money(o.total)}
                                    ${Number(o.no_show) > 0 ? `· <b style="color:#b45309">ya faltó ${Number(o.no_show)} ${Number(o.no_show) === 1 ? 'vez' : 'veces'}</b>` : ''}
                                    ${(/tarjeta|wompi/i.test(String(o.payment_method || '')) || String(o.payment_status || '').toLowerCase() === 'aprobado') ? '· 💳 tarjeta' : '· 💵 efectivo'}
                                </div>
                            </span>
                        </label>`).join('')}
                    <div style="font-size:.78rem;color:var(--gray-600);margin-top:10px;background:#f9fafb;border-radius:10px;padding:10px 12px">
                        <b>1er aviso:</b> se le ofrece reagendar sin costo.<br>
                        <b>2do aviso:</b> se cancela; si pagó con tarjeta se prepara la devolución del 90% (se retiene 10% por gastos de administración).
                    </div>
                </div>
                <div style="padding:14px 20px;border-top:1px solid var(--gray-200);display:flex;gap:10px;justify-content:flex-end;background:#fcfcfd">
                    <button class="btn btn--ghost btn--sm" data-ns-cerrar>Cancelar</button>
                    <button class="btn btn--primary btn--sm" data-ns-avisar>🚫 Avisar a los que no llegaron</button>
                </div>
            </div>`;
        document.body.appendChild(div);
        div.addEventListener('click', (ev) => {
            if (ev.target === div || ev.target.hasAttribute('data-ns-cerrar')) { div.remove(); abierto = null; }
        });
    }

    /* ---------------------------------------------------------------
       MARCAR (una sola llamada para todos)
       --------------------------------------------------------------- */
    async function avisar(refs) {
        if (trabajando) return;
        trabajando = true;
        const btn = document.querySelector('[data-ns-avisar]');
        if (btn) { btn.disabled = true; btn.textContent = 'Avisando…'; }
        try {
            const t = (window.REAL && REAL.token) ? await REAL.token() : null;
            const r = await fetch(REAL.SB_URL + '/functions/v1/pagos-noshow', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    apikey: REAL.SB_ANON,
                    Authorization: 'Bearer ' + (t || REAL.SB_ANON),
                },
                body: JSON.stringify({ accion: 'noshow-lote', referencias: refs, motivo: 'No se retiró en el punto' }),
            });
            const d = await r.json().catch(() => ({}));
            if (!r.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + r.status));

            const bien = (d.resultados || []).filter(x => x.ok);
            const mal = (d.resultados || []).filter(x => !x.ok);
            const cancelados = bien.filter(x => x.cancelado);
            const conDevolucion = bien.filter(x => x.reembolso);

            const m = $('nsModal'); if (m) m.remove(); abierto = null;

            let msg = '✓ ' + bien.length + ' avisado' + (bien.length === 1 ? '' : 's');
            if (cancelados.length) msg += ' · ' + cancelados.length + ' cancelado' + (cancelados.length === 1 ? '' : 's');
            if (conDevolucion.length) msg += ' · devolución preparada';
            if (mal.length) msg += ' · ✕ ' + mal.length + ' con error';
            if (window.toast) toast(msg, mal.length ? 'warn' : 'ok');

            if (window.REAL && REAL.cargar) {
                await REAL.cargar().catch(() => null);
            }
            render();
        } catch (e) {
            if (window.toast) toast('✕ ' + (e.message || 'no se pudo avisar'), 'err');
            const b2 = document.querySelector('[data-ns-avisar]');
            if (b2) { b2.disabled = false; b2.textContent = '🚫 Avisar a los que no llegaron'; }
        } finally {
            trabajando = false;
        }
    }

    /* ---------------------------------------------------------------
       ARRANQUE
       --------------------------------------------------------------- */
    function montar() {
        render();
        const root = $('noshowRoot');
        if (root && !root.__nsListo) {
            root.__nsListo = true;
            root.addEventListener('click', (ev) => {
                const ab = ev.target.closest('[data-ns-abrir]');
                if (ab) {
                    const id = ab.getAttribute('data-ns-abrir');
                    const g = paradas().find(x => x.stop.id === id);
                    if (g) { abierto = id; modal(g); }
                }
            });
        }
        if (!document.__nsGlobal) {
            document.__nsGlobal = true;
            document.addEventListener('click', (ev) => {
                if (!ev.target.closest || !ev.target.closest('[data-ns-avisar]')) return;
                const cajas = [...document.querySelectorAll('[data-ns-ped]')].filter(c => c.checked);
                if (!cajas.length) { if (window.toast) toast('Marcá al menos un pedido', 'warn'); return; }
                avisar(cajas.map(c => c.getAttribute('data-ns-ped')));
            });
        }
    }

    window.NoShow = { montar: montar, render: render, paradas: paradas };
})();
