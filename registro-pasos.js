/* ============================================================
   REGISTRO POR PASOS — una pregunta por pantalla
   ------------------------------------------------------------
   Envuelve el formulario que ya existe (no lo reescribe): toma
   los bloques reales del DOM, los reparte en pasos y agrega la
   barra de avance. Si algo falla, el formulario queda como está.
   ============================================================ */
(function () {
    'use strict';

    const $ = (id) => document.getElementById(id);
    const MAX_USUARIO = 8;

    let pasos = [];       // [{ id, nodos:[], valida(), alEntrar() }]
    let actual = 0;
    let montado = false;

    /* ---------- utilidades ---------- */
    const grupo = (el) => (el ? (el.closest('.form-group') || el) : null);
    const soloDigitos = (s) => String(s || '').replace(/\D/g, '');
    const correoOk = (s) => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(String(s || '').trim());

    function avisar(txt) {
        const err = $('register-error');
        if (!err) return;
        if (!txt) { err.style.display = 'none'; err.textContent = ''; return; }
        err.style.display = '';
        err.textContent = txt;
        if (err.scrollIntoView) err.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }

    /* ---------- barra ---------- */
    function pintarBarra() {
        const total = pasos.length || 1;
        const n = Math.min(actual + 1, total);
        const pct = Math.round((n / total) * 100);
        const num = $('rpNum'), fill = $('rpFill'), pctEl = $('rpPct');
        if (num) num.textContent = 'Paso ' + n + ' de ' + total;
        if (pctEl) pctEl.textContent = pct + '%';
        if (fill) fill.style.width = pct + '%';
    }

    /* ---------- navegación ---------- */
    function ir(n, sinScroll) {
        if (n < 0 || n >= pasos.length) return;
        actual = n;
        pasos.forEach((p, idx) => {
            p.nodos.forEach(nd => {
                if (!nd) return;
                if (nd.dataset && nd.dataset.rpKeep === '1') {
                    /* f1/f2: fuera del paso se ocultan; dentro, los ordena toggleRegMenorForm */
                    nd.style.display = (idx === actual) ? '' : 'none';
                    return;
                }
                nd.classList.toggle('rp-step', idx !== actual);
                nd.classList.toggle('rp-step--on', idx === actual);
                nd.style.display = (idx === actual) ? '' : 'none';
            });
        });
        pintarBarra();
        const barra = document.querySelector('#register-form .rp-barra');
        if (barra) barra.style.display = (pasos[actual] && pasos[actual].id === 'encuesta') ? 'none' : '';
        const nav = $('rpNav');
        if (nav) {
            nav.querySelector('#rpBack').style.visibility = actual === 0 ? 'hidden' : 'visible';
            nav.querySelector('#rpNext').textContent = (actual === pasos.length - 1) ? '🎁 Crear mi cuenta' : 'Continuar →';
        }
        avisar('');
        if (!sinScroll) {
            const primero = pasos[actual].nodos.filter(Boolean)[0];
            if (primero && primero.scrollIntoView) primero.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
        if (pasos[actual].alEntrar) pasos[actual].alEntrar();
    }

    function siguiente() {
        const p = pasos[actual];
        if (!p) return;
        let mal = null;
        try { mal = p.valida ? p.valida() : null; } catch (e) { mal = null; }
        if (mal) { avisar(mal); return; }

        if (actual === pasos.length - 1) {
            const btn = $('register-submit');
            if (btn) btn.click();
            return;
        }
        ir(actual + 1);
    }

    /* ---------- sugerencias de usuario ---------- */
    function sugerirUsuario() {
        const caja = $('rpSugerencias');
        const inp = $('register-username');
        if (!caja || !inp) return;

        const nombre = ($('register-name') && $('register-name').value) ||
            ($('reg-menor-nombre') && $('reg-menor-nombre').value) || '';
        const base = String(nombre).trim().toUpperCase()
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')   // sin tildes
            .replace(/[^A-Z ]/g, '')
            .split(/\s+/).filter(Boolean);

        if (!base.length) { caja.innerHTML = ''; return; }
        const pila = base[0].slice(0, MAX_USUARIO - 1);
        const opciones = [];
        const vistos = {};
        const meter = (v) => {
            v = String(v).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, MAX_USUARIO);
            if (v.length < 3 || vistos[v]) return;
            vistos[v] = 1; opciones.push(v);
        };
        meter(pila);
        meter(pila + '1');
        meter(pila + '23');
        if (base[1]) meter(pila.slice(0, 4) + base[1].slice(0, 3));

        caja.innerHTML = '<div class="rp-sug__t">¿No sabés qué poner? Probá uno:</div>' +
            opciones.slice(0, 3).map(v => `<button type="button" class="rp-sug" data-u="${v}">${v}</button>`).join('');
    }

    /* ---------- montaje ---------- */
    function montar() {
        const form = $('register-form');
        if (!form || montado) return;
        const radioEdad = document.querySelector('input[name="reg-mayor-edad"]');
        if (!radioEdad) return;
        montado = true;

        const edadBox = grupo(radioEdad);
        const f1 = $('reg-f1');
        const f2 = $('reg-f2');
        const usuario = grupo($('register-username'));
        const clave = grupo($('register-password'));
        const encuesta = $('encuesta-box');
        const refWrap = $('encRefWrap');
        const submit = $('register-submit');
        const switchLogin = document.querySelector('#switch-to-login');

        /* barra arriba del formulario */
        const barra = document.createElement('div');
        barra.className = 'rp-barra';
        barra.innerHTML = '<div class="rp-barra__txt"><span id="rpNum">Paso 1</span><span id="rpPct">0%</span></div>' +
            '<div class="rp-barra__rail"><span id="rpFill"></span></div>';
        form.insertBefore(barra, form.firstChild);

        /* botones de navegación */
        const nav = document.createElement('div');
        nav.id = 'rpNav';
        nav.className = 'rp-nav';
        nav.innerHTML = '<button type="button" class="rp-nav__back" id="rpBack">← Atrás</button>' +
            '<button type="button" class="rp-nav__next" id="rpNext">Continuar →</button>';
        if (submit && submit.parentNode) submit.parentNode.insertBefore(nav, submit);
        nav.querySelector('#rpBack').addEventListener('click', () => ir(actual - 1));
        nav.querySelector('#rpNext').addEventListener('click', siguiente);

        /* el código de amiga vive DENTRO de la encuesta: lo sacamos para que
           pueda ser su propio paso sin quedar oculto con ella */
        if (refWrap && encuesta && encuesta.contains(refWrap)) {
            form.insertBefore(refWrap, nav);
        }

        /* sugerencias debajo del usuario */
        if (usuario) {
            const sug = document.createElement('div');
            sug.id = 'rpSugerencias';
            sug.className = 'rp-sug';
            usuario.appendChild(sug);
            sug.addEventListener('click', (ev) => {
                const b = ev.target.closest('[data-u]');
                if (!b) return;
                const inp = $('register-username');
                inp.value = b.getAttribute('data-u');
                inp.dispatchEvent(new Event('input', { bubbles: true }));
                sug.querySelectorAll('.rp-sug').forEach(x => x.classList.remove('rp-sug--on'));
                b.classList.add('rp-sug--on');
            });
        }

        /* --- pasos --- */
        const esMenor = () => (document.querySelector('input[name="reg-mayor-edad"]:checked') || {}).value === 'no';

        pasos = [];

        pasos.push({
            id: 'edad',
            nodos: [edadBox],
            valida: () => null
        });

        if (f1) f1.dataset.rpKeep = '1';
        if (f2) f2.dataset.rpKeep = '1';

        pasos.push({
            id: 'datos',
            nodos: [f1, f2],
            alEntrar: () => { try { if (typeof toggleRegMenorForm === 'function') toggleRegMenorForm(); } catch (e) { } },
            valida: () => {
                if (esMenor()) {
                    if (soloDigitos($('reg-menor-telefono').value).length < 8) return '📱 Escribí el WhatsApp de la menor.';
                    if (!correoOk($('register-email-menor').value)) return '📧 Revisá el correo de la menor.';
                    if (!$('reg-responsable-nombre').value.trim()) return '👩‍⚖️ Falta el nombre del responsable.';
                    if (!$('reg-responsable-relacion').value) return '👩‍⚖️ Elegí la relación con la menor.';
                    if (soloDigitos($('reg-responsable-telefono').value).length < 8) return '📱 Falta el teléfono del responsable.';
                    if (soloDigitos($('register-dui-menor').value).length < 9) return '🪪 Falta el DUI del responsable.';
                    if (!$('reg-menor-autorizacion').checked) return '🔒 El responsable debe autorizar la cuenta.';
                    return null;
                }
                const nom = ($('register-name').value || '').trim();
                if (nom.length < 3) return '✏️ Escribí tu nombre completo.';
                const dui = soloDigitos($('register-dui').value);
                if (dui.length !== 9) return '🪪 El DUI lleva 9 números (12345678-9).';
                if (soloDigitos($('register-phone').value).length < 8) return '📱 Escribí tu WhatsApp.';
                if (!correoOk($('register-email').value)) return '📧 Revisá tu correo.';
                return null;
            }
        });

        pasos.push({
            id: 'clave',
            nodos: [clave],
            valida: () => {
                const v = $('register-password').value || '';
                if (v.length < 6) return '🔑 La contraseña necesita al menos 6 caracteres.';
                return null;
            }
        });

        pasos.push({
            id: 'usuario',
            nodos: [usuario],
            alEntrar: sugerirUsuario,
            valida: () => {
                const u = ($('register-username').value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
                if (u.length < 3) return '👤 Elegí tu código de amiga (mínimo 3 letras o números).';
                if (u.length > MAX_USUARIO) return '👤 El código no puede pasar de ' + MAX_USUARIO + ' caracteres.';
                $('register-username').value = u;
                return null;
            }
        });

        pasos.push({
            id: 'encuesta',
            nodos: [encuesta],
            valida: () => {
                const falta = [];
                if (!document.querySelector('input[name="enc-interes"]:checked')) falta.push('qué te gustaría ver');
                if (!document.querySelector('input[name="enc-origen"]:checked')) falta.push('cómo nos conociste');
                if (!document.querySelector('input[name="enc-edad"]:checked')) falta.push('tu edad');
                if (falta.length) return '💛 Falta: ' + falta.join(', ') + '.';
                return null;
            }
        });

        pasos.push({
            id: 'amiga',
            nodos: [refWrap],
            alEntrar: () => {
                /* solo se muestra si dijo que llegó por una amiga */
                const origen = (document.querySelector('input[name="enc-origen"]:checked') || {}).value;
                if (origen !== 'amiga') {
                    ir(actual + 1, true);
                }
            },
            valida: () => null
        });

        pasos.push({
            id: 'final',
            nodos: [ (function () {
                const d = document.createElement('div');
                d.className = 'rp-final';
                d.innerHTML = '<div class="rp-final__ico">🎁</div>' +
                    '<div class="rp-final__t">¡Ya casi!</div>' +
                    '<div class="rp-final__s">Revisá que todo esté bien. Al crear tu cuenta se activa tu <b>10%</b> de bienvenida y tu código de amiga.</div>';
                form.insertBefore(d, nav);
                return d;
            })() ],
            valida: () => null
        });

        /* PRIMERA PREGUNTA: sí/no tiene que coincidir con el texto */
        const lbl = edadBox && edadBox.querySelector('label');
        if (lbl) lbl.textContent = '¿Eres mayor de edad?';

        if (edadBox) {
            const fila = edadBox.querySelector('div');
            if (fila) fila.classList.add('rp-edad');
            edadBox.querySelectorAll('input[name="reg-mayor-edad"]').forEach(r => {
                const cont = r.closest('label');
                if (!cont) return;
                cont.classList.add('rp-edad__opt');
                /* quitamos el texto "Sí"/"No" suelto y ponemos uno claro */
                Array.from(cont.childNodes).forEach(n => { if (n.nodeType === 3) n.remove(); });
                const span = document.createElement('span');
                span.textContent = (r.value === 'si') ? 'Sí, soy mayor de 18' : 'No, soy menor de 18';
                cont.appendChild(span);
                r.addEventListener('change', () => {
                    edadBox.querySelectorAll('.rp-edad__opt').forEach(o => o.classList.remove('rp-edad__opt--on'));
                    if (r.checked) cont.classList.add('rp-edad__opt--on');
                });
                if (r.checked) cont.classList.add('rp-edad__opt--on');
            });
            const ayuda = edadBox.querySelector('small');
            if (ayuda) ayuda.textContent = 'Si sos menor de edad, pedimos la autorización de tu mamá, papá o responsable.';
        }

        /* avanzar solos al elegir la edad */
        document.querySelectorAll('input[name="reg-mayor-edad"]').forEach(r => {
            r.addEventListener('change', () => {
                try { if (typeof toggleRegMenorForm === 'function') toggleRegMenorForm(); } catch (e) { }
                setTimeout(() => { if (actual === 0) ir(1); }, 120);
            });
        });

        /* la encuesta ya avanza sola: cuando termina (encListo.on) seguimos */
        const listo = $('encListo');
        if (listo && window.MutationObserver) {
            new MutationObserver(() => {
                if (listo.classList.contains('on') && pasos[actual] && pasos[actual].id === 'encuesta') {
                    setTimeout(() => { ir(actual + 1); }, 500);
                }
            }).observe(listo, { attributes: true, attributeFilter: ['class'] });
        }

        /* usuario: mayúsculas y tope de 8 */
        const inpU = $('register-username');
        if (inpU) {
            inpU.setAttribute('maxlength', String(MAX_USUARIO));
            inpU.addEventListener('input', () => {
                const limpio = inpU.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, MAX_USUARIO);
                if (inpU.value !== limpio) inpU.value = limpio;
            });
        }

        /* Enter avanza */
        form.addEventListener('keydown', (ev) => {
            if (ev.key !== 'Enter') return;
            const t = ev.target;
            if (t && t.tagName === 'TEXTAREA') return;
            if (t && t.type === 'submit') return;
            ev.preventDefault();
            siguiente();
        });

        /* ocultar el submit: lo dispara el botón Continuar del último paso */
        if (submit) submit.style.display = 'none';
        if (switchLogin && switchLogin.parentNode) switchLogin.parentNode.style.display = 'none';

        ir(0, true);
    }

    /* Reintenta montar cuando abren el registro (el form se muestra después) */
    const vigilante = setInterval(() => {
        const form = $('register-form');
        if (form && form.style.display !== 'none') {
            montar();
            if (montado) clearInterval(vigilante);
        }
    }, 400);

    document.addEventListener('DOMContentLoaded', () => setTimeout(montar, 300));
    if (document.readyState !== 'loading') setTimeout(montar, 300);
})();
