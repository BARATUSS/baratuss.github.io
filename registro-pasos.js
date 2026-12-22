/* ============================================================
   REGISTRO POR PASOS — una pregunta por pantalla
   ------------------------------------------------------------
   Envuelve el formulario que ya existe (no lo reescribe):
   toma cada bloque real del DOM, los reparte en pasos y agrega
   la barra de avance. Si algo falla, el formulario queda igual.

   Dos caminos:
     · mayor → nombre+DUI · WhatsApp · correo+contraseña · usuario
     · menor → la menor · WhatsApp · correo+contraseña · responsable · usuario
   Después, en los dos: encuesta → código de amiga (si aplica) → listo.
   ============================================================ */
(function () {
    'use strict';

    const $ = (id) => document.getElementById(id);
    const MAX_USUARIO = 8;

    let pasos = [];
    let todosLosNodos = [];
    let actual = 0;
    let montado = false;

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

    function pintarBarra() {
        const total = pasos.length || 1;
        const n = Math.min(actual + 1, total);
        const pct = Math.round((n / total) * 100);
        const num = $('rpNum'), fill = $('rpFill'), pctEl = $('rpPct');
        if (num) num.textContent = 'Paso ' + n + ' de ' + total;
        if (pctEl) pctEl.textContent = pct + '%';
        if (fill) fill.style.width = pct + '%';
        const barra = document.querySelector('#register-form .rp-barra');
        if (barra) barra.style.display = (pasos[actual] && pasos[actual].id === 'encuesta') ? 'none' : '';
    }

    function apagarTodo() {
        todosLosNodos.forEach(nd => {
            if (!nd) return;
            nd.style.display = 'none';
            nd.classList.remove('rp-step', 'rp-step--on');
        });
    }

    function ir(n, sinScroll) {
        if (n < 0) return;
        if (n >= pasos.length) n = pasos.length - 1;
        actual = n;
        apagarTodo();
        (pasos[actual].nodos || []).forEach(nd => {
            if (!nd) return;
            nd.style.display = '';
            nd.classList.add('rp-step--on', 'rp-step');
        });
        pintarBarra();
        const nav = $('rpNav');
        if (nav) {
            nav.querySelector('#rpBack').style.visibility = actual === 0 ? 'hidden' : 'visible';
            const next = nav.querySelector('#rpNext');
            const pActual = pasos[actual];
            // En el paso de WhatsApp la confirmación ES el avance: no hay un segundo
            // botón «Continuar →». Solo «Atrás» y «Confirmar por WhatsApp».
            const esWhatsapp = pActual && (pActual.id === 'whatsapp');
            next.textContent = (actual === pasos.length - 1) ? '🎁 Crear mi cuenta' : 'Continuar →';
            next.style.display = esWhatsapp ? 'none' : '';
        }
        avisar('');
        if (!sinScroll) {
            const primero = (pasos[actual].nodos || []).filter(Boolean)[0];
            if (primero && primero.scrollIntoView) primero.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
        if (pasos[actual].alEntrar) pasos[actual].alEntrar();
    }

    async function siguiente() {
        const p = pasos[actual];
        if (!p) return;
        let mal = null;
        try { mal = p.valida ? await p.valida() : null; }
        catch (e) {
            // 🔒 (21-dic-2026) FAIL-CLOSED: si la validación revienta, NO se avanza.
            // Antes se hacía `mal = null` y el flujo seguía de largo, saltándose el
            // candado. Ahora un error detiene el paso y se avisa.
            console.error('validación del paso ' + (p.id || '?') + ' falló', e);
            mal = '😕 No pudimos validar este paso. Reintentá en un momento.';
        }
        if (mal) { avisar(mal); return; }
        if (actual === pasos.length - 1) {
            const btn = $('register-submit');
            if (btn) btn.click();
            return;
        }
        ir(actual + 1);
    }

    function sugerirUsuario() {
        const caja = $('rpSugerencias');
        const inp = $('register-username');
        if (!caja || !inp) return;
        const nombre = ($('register-name') && $('register-name').value) ||
            ($('reg-menor-nombre') && $('reg-menor-nombre').value) || '';
        const base = String(nombre).trim().toUpperCase()
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[^A-Z ]/g, '')
            .split(/\s+/).filter(Boolean);
        if (!base.length) { caja.innerHTML = ''; return; }

        const pila = base[0].slice(0, MAX_USUARIO - 1);
        const opciones = [], vistos = {};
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

        /* AUTOMÁTICO: si todavía no escribió nada, se lo ponemos nosotros
           (opciones ya viene del nombre). Se puede editar o tocar otro. */
        if (!String(inp.value || '').trim() && opciones[0]) {
            inp.value = opciones[0];
            inp.dispatchEvent(new Event('input', { bubbles: true }));
            const b0 = caja.querySelector('[data-u]');
            if (b0) b0.classList.add('rp-sug--on');
        }
    }

    /* ------------------------------------------------------------ */
    function montar() {
        const form = $('register-form');
        if (!form || montado) return;
        const radioEdad = document.querySelector('input[name="reg-mayor-edad"]');
        if (!radioEdad) return;
        montado = true;

        const edadBox = grupo(radioEdad);
        const f1 = $('reg-f1');
        const f2 = $('reg-f2');
        const encuesta = $('encuesta-box');
        const refWrap = $('encRefWrap');
        const submit = $('register-submit');
        const switchLogin = document.querySelector('#switch-to-login');

        const barra = document.createElement('div');
        barra.className = 'rp-barra';
        barra.innerHTML = '<div class="rp-barra__txt"><span id="rpNum">Paso 1</span><span id="rpPct">0%</span></div>' +
            '<div class="rp-barra__rail"><span id="rpFill"></span></div>';
        form.insertBefore(barra, form.firstChild);

        const nav = document.createElement('div');
        nav.id = 'rpNav';
        nav.className = 'rp-nav';
        nav.innerHTML = '<button type="button" class="rp-nav__back" id="rpBack">← Atrás</button>' +
            '<button type="button" class="rp-nav__next" id="rpNext">Continuar →</button>';
        if (submit && submit.parentNode) submit.parentNode.insertBefore(nav, submit);
        nav.querySelector('#rpBack').addEventListener('click', () => ir(actual - 1));
        nav.querySelector('#rpNext').addEventListener('click', siguiente);

        const mover = (nd) => { if (nd) form.insertBefore(nd, nav); return nd; };

        const gName = mover(grupo($('register-name')));
        const gDui = mover(grupo($('register-dui')));
        const gTel = mover(grupo($('register-phone')));

        const gMenorNombre = mover(grupo($('reg-menor-nombre')));
        const gMenorFecha = mover(grupo($('reg-menor-fecha-nac')));
        const gMenorTel = mover(grupo($('reg-menor-telefono')));
        const gMenorMail = mover(grupo($('register-email-menor')));
        const gRespNombre = mover(grupo($('reg-responsable-nombre')));
        const gRespRel = mover(grupo($('reg-responsable-relacion')));
        const gRespTel = mover(grupo($('reg-responsable-telefono')));
        const gRespMail = mover(grupo($('reg-responsable-correo')));
        const gRespDui = mover(grupo($('register-dui-menor')));
        const gAut = mover(grupo($('reg-menor-autorizacion')));

        const gMail = mover(grupo($('register-email')));
        const gCodigoCorreo = mover(grupo($('reg-verif-correo-codigo')));
        const gCodigoCorreoMenor = mover(grupo($('reg-verif-correo-codigo-menor')));
        const gPass = grupo($('register-password'));
        const gPass2 = grupo($('register-password2'));
        const gUser = grupo($('register-username'));

        [f1, f2].forEach(x => { if (x) x.style.display = 'none'; });

        if (refWrap && encuesta && encuesta.contains(refWrap)) form.insertBefore(refWrap, nav);

        if (gUser) {
            const sug = document.createElement('div');
            sug.id = 'rpSugerencias';
            sug.className = 'rp-sug';
            gUser.appendChild(sug);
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

        const dFinal = document.createElement('div');
        dFinal.className = 'rp-final';
        dFinal.innerHTML = '<div class="rp-final__ico">🎁</div>' +
            '<div class="rp-final__t">¡Ya casi!</div>' +
            '<div class="rp-final__s">Al crear tu cuenta se activa tu <b>10%</b> de bienvenida y tu código de amiga.</div>';
        form.insertBefore(dFinal, nav);

        /* --- pregunta de edad --- */
        const lbl = edadBox && edadBox.querySelector('label');
        if (lbl) lbl.textContent = '¿Eres mayor de edad?';
        if (edadBox) {
            const fila = edadBox.querySelector('div');
            if (fila) fila.classList.add('rp-edad');
            edadBox.querySelectorAll('input[name="reg-mayor-edad"]').forEach(r => {
                const cont = r.closest('label');
                if (!cont) return;
                cont.classList.add('rp-edad__opt');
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

        const esMenor = () => (document.querySelector('input[name="reg-mayor-edad"]:checked') || {}).value === 'no';

        const pasoEdad = { id: 'edad', nodos: [edadBox], valida: () => null };

        const correoDe = () => {
            const mail = esMenor() ? $('register-email-menor') : $('register-email');
            return String((mail && mail.value) || '').trim().toLowerCase();
        };
        let confirmandoEnPaso = false;

        /* ---------- CORREO REPETIDO: se avisa MIENTRAS se escribe ----------
           Pregunta al servidor SI el correo ya tiene cuenta (mismo guard que
           corre al final). Así la clienta no llena todo para enterarse recién
           al tocar «Crear cuenta» que ese correo ya no sirve. */
        const correoHint = (id) => $(id);
        const correoCampos = () => esMenor()
            ? { inp: $('register-email-menor'), hint: 'register-email-hint-menor' }
            : { inp: $('register-email'), hint: 'register-email-hint' };
        let _correoUsado = '';
        let _correoTimer = null;

        const pintarHint = (hintEl, motivo) => {
            if (!hintEl) return;
            if (!motivo) { hintEl.style.display = 'none'; hintEl.textContent = ''; return; }
            hintEl.style.display = '';
            hintEl.style.color = '#b9453a';
            hintEl.textContent = motivo;
        };

        const chequearCorreoUsado = async (correo) => {
            const v = String(correo || '').trim().toLowerCase();
            _correoUsado = '';
            const { inp, hint } = correoCampos();
            const hintEl = correoHint(hint);
            if (!v || !correoOk(v)) { pintarHint(hintEl, ''); return; }
            try {
                const url = ((typeof SUPABASE_URL !== 'undefined' && SUPABASE_URL) || 'https://lizybztwnlrlvsrmgnug.supabase.co') + '/functions/v1/registro-guard';
                const key = (typeof SUPABASE_ANON_KEY !== 'undefined' && SUPABASE_ANON_KEY) || 'sb_publishable_m85uJKNu8Izi5ujT8ukWWQ_XvEMOToA';
                const r = await fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'apikey': key, 'Authorization': 'Bearer ' + key },
                    body: JSON.stringify({ email: v })
                });
                const d = await r.json().catch(() => ({}));
                // Solo interesa decir «correo repetido» o «bloqueado» aquí mismo.
                if (d && d.ok === false && (d.motivo === 'correo_usado' || d.motivo === 'bloqueado')) {
                    _correoUsado = v;
                    pintarHint(hintEl, '⚠️ ' + (d.mensaje || 'Ese correo ya tiene cuenta. Usá otro o entrá con tu contraseña.'));
                } else {
                    _correoUsado = '';
                    pintarHint(hintEl, '');
                }
            } catch (_e) { /* sin red: no bloqueamos; el guard del final igual lo ataja */ }
        };

        /* ---------- TELÉFONO YA REGISTRADO A OTRA CUENTA ----------
           🚫 (21-dic-2026) Igual que el correo, se pregunta a registro-guard si ese
           número ya pertenece a otra cuenta. Devuelve un mensaje de error (string)
           para frenar el avance, o '' si está libre / es del responsable de una menor. */
        const telBloqueadoPorOtraCuenta = async (tel) => {
            const dig = soloDigitos(tel || '');
            if (dig.length < 8) return '';
            try {
                const w = typeof window !== 'undefined' ? window : globalThis;
                const url = ((typeof SUPABASE_URL !== 'undefined' && SUPABASE_URL) || 'https://lizybztwnlrlvsrmgnug.supabase.co') + '/functions/v1/registro-guard';
                const key = (typeof SUPABASE_ANON_KEY !== 'undefined' && SUPABASE_ANON_KEY) || 'sb_publishable_m85uJKNu8Izi5ujT8ukWWQ_XvEMOToA';
                const r = await fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'apikey': key, 'Authorization': 'Bearer ' + key },
                    body: JSON.stringify({ telefono: dig })
                });
                const d = await r.json().catch(() => ({}));
                if (d && d.ok === false && (d.motivo === 'telefono_usado' || d.motivo === 'bloqueado')) {
                    return '⛔ ' + (d.mensaje || 'Ese WhatsApp ya está registrado a otra cuenta. Usá otro número o entrá a tu cuenta.');
                }
                return '';
            } catch (_e) {
                // 🔒 (22-dic-2026) FAIL-CLOSED: si no se puede preguntar a registro-guard
                // (red caída, CORS, etc.), NO se deja pasar a ciegas: se avisa y se frena.
                // Antes devolvía '' y el número ajeno avanzaba igual.
                return '📱 No pudimos comprobar si este número está libre. Reintentá en un momento.';
            }
        };

        ['register-email', 'register-email-menor'].forEach(id => {
            const inp = $(id);
            if (!inp) return;
            inp.addEventListener('input', () => {
                // se limpia el aviso apenas cambia el correo
                const { hint } = correoCampos();
                const hintEl = correoHint(hint);
                if (hintEl) { hintEl.style.display = 'none'; hintEl.textContent = ''; }
                _correoUsado = '';
                clearTimeout(_correoTimer);
                _correoTimer = setTimeout(() => chequearCorreoUsado(inp.value), 500);
            });
            inp.addEventListener('blur', () => {
                clearTimeout(_correoTimer);
                chequearCorreoUsado(inp.value);
            });
        });

        /* PASO CORREO: correo + contraseña + confirmar contraseña (con ojito 👁).
           Al tocar «Continuar» se manda el código solo y se abre el paso de digitar el código. */
        const pasoCorreoClave = {
            id: 'correo',
            valida: async () => {
                const mail = esMenor() ? $('register-email-menor') : $('register-email');
                if (!correoOk(mail.value)) return '📧 Revisá el correo.';
                // 🔴 Correo repetido: se frena acá, no al final. Si el aviso en vivo
                // ya lo marcó, no avanza; si no, se vuelve a preguntar una vez.
                if (_correoUsado === correoDe()) return '⚠️ Ese correo ya tiene cuenta. Usá otro o entrá con tu contraseña.';
                await chequearCorreoUsado(correoDe());
                if (_correoUsado === correoDe()) return '⚠️ Ese correo ya tiene cuenta. Usá otro o entrá con tu contraseña.';
                const v = $('register-password').value || '';
                if (v.length < 6) return '🔑 La contraseña necesita al menos 6 caracteres.';
                const v2 = $('register-password2') ? ($('register-password2').value || '') : v;
                if (v2 !== v) return '🔑 Las contraseñas no coinciden. Escribilas iguales (tocá el ojito 👁 para verlas).';
                // Si el correo ya está confirmado antes, no hace falta código.
                // (pero si es de OTRA cuenta, ´en_uso´, no se salta: el guard lo frena antes)
                try { const _ec = await estadoCorreoVerif(correoDe()); if (_ec === 'verificado') return null; } catch (_e) { }
                avisar('📨 Mandando el código a tu correo…');
                const r = esMenor()
                    ? await regVerificarCorreoTarget('register-email-menor', 'reg-verif-correo-enviar-menor', 'reg-verif-correo-codigo-menor', 'reg-verif-correo-confirmar-menor', 'reg-verif-correo-msg-menor', true)
                    : await regVerificarCorreoTarget('register-email', 'reg-verif-correo-enviar', 'reg-verif-correo-codigo', 'reg-verif-correo-confirmar', 'reg-verif-correo-msg', true);
                avisar('');
                if (r && (r.ok || r.motivo === 'ya_verificado')) return null;
                if (r && r.motivo === 'cooldown') return '⏳ Esperá ' + (r.segundos_reenvio || 30) + ' segundos y tocá «Continuar» otra vez.';
                if (r && r.motivo === 'sin_credenciales') return '😕 El envío de correo no está disponible ahora. Probá más tarde.';
                return '😕 No pudimos mandar el código a tu correo. Revisá que esté bien escrito y tocá «Continuar» otra vez.';
            }
        };

        /* PASO CÓDIGO: solo digitar el código de 6 números que llegó al correo.
           Al escribir los 6 números, se confirma solo y avanza al siguiente paso
           (no hay botón «Confirmar»: el botón «Continuar →» hace lo mismo). */
        const pasoCodigo = {
            id: 'codigo',
            alEntrar: async () => {
                try { if (await estadoCorreoVerif(correoDe()) === 'verificado') { ir(actual + 1, true); return; } } catch (_e) { }
                const cod = esMenor() ? $('reg-verif-correo-codigo-menor') : $('reg-verif-correo-codigo');
                if (cod) setTimeout(() => { try { cod.focus(); } catch (_e) { } }, 150);
            },
            valida: async () => {
                const cod = ((esMenor() ? $('reg-verif-correo-codigo-menor') : $('reg-verif-correo-codigo')).value || '').replace(/\D/g, '');
                if (cod.length !== 6) return '✏️ Escribí el código de 6 números que te llegó por correo.';
                confirmandoEnPaso = true;
                const r = esMenor()
                    ? await regConfirmarCorreoTarget('register-email-menor', 'reg-verif-correo-codigo-menor', 'reg-verif-correo-confirmar-menor', 'reg-verif-correo-msg-menor')
                    : await regConfirmarCorreoTarget('register-email', 'reg-verif-correo-codigo', 'reg-verif-correo-confirmar', 'reg-verif-correo-msg');
                confirmandoEnPaso = false;
                if (r && r.ok) return null;
                if (r && r.motivo === 'incorrecto') return '🤔 El código no coincide. Te quedan ' + (r.intentos_restantes || 0) + ' intentos.';
                if (r && r.motivo === 'expirado') return '⏰ El código venció. Tocá «Reenviar código» y te llega otro.';
                if (r && r.motivo === 'demasiados_intentos') return '🙈 Muchos intentos fallidos. Tocá «Reenviar código» para recibir uno nuevo.';
                return '😕 No pudimos confirmar el código. Probá de nuevo.';
            }
        };

        /* Auto-avance del código: al escribir los 6 números se confirma solo
           y pasa a la siguiente ventana (solo se dispara una vez por valor). */
        let autoCod = '';
        const autoConfirmarCodigo = async (inp) => {
            if (!inp) return;
            const v = String(inp.value || '').replace(/\D/g, '');
            if (v.length !== 6 || v === autoCod) return;
            if (!pasos[actual] || pasos[actual].id !== 'codigo') return;
            const esCodActual = inp === (esMenor() ? $('reg-verif-correo-codigo-menor') : $('reg-verif-correo-codigo'));
            if (!esCodActual) return;
            autoCod = v;
            try { inp.blur(); } catch (_e) { }
            await siguiente();
            if (!(pasos[actual] && pasos[actual].id !== 'codigo')) autoCod = ''; // si falló, permite reintentar
        };
        ['reg-verif-correo-codigo', 'reg-verif-correo-codigo-menor'].forEach(id => {
            const inp = $(id);
            if (!inp) return;
            inp.addEventListener('input', () => {
                const v = String(inp.value || '').replace(/\D/g, '').slice(0, 6);
                if (inp.value !== v) inp.value = v;
                if (v.length === 6) autoConfirmarCodigo(inp);
                else autoCod = '';
            });
        });

        /* Si confirma con el botón «Confirmar» del paso, avanza solo al siguiente paso. */
        document.addEventListener('reg-correo-confirmado', () => {
            if (confirmandoEnPaso) return;
            if (pasos[actual] && pasos[actual].id === 'codigo') setTimeout(() => { if (pasos[actual] && pasos[actual].id === 'codigo') ir(actual + 1); }, 350);
        });

        /* Al confirmar el WhatsApp, la confirmación ES el paso siguiente: avanza solo
           (igual que el correo). El botón «Continuar →» del nav hace lo mismo si
           prefiere tocar ahí. */
        document.addEventListener('reg-wa-confirmado', () => {
            if (!pasos[actual] || pasos[actual].id !== 'whatsapp') return;
            const tel = esMenor() ? $('reg-menor-telefono') : $('register-phone');
            const limpio = soloDigitos(tel && tel.value);
            if (limpio.length < 8) return;   // el paso todavía valida el número
            // 🚫 (21-dic-2026) Antes de avanzar, preguntar a registro-guard si ese número
            // ya es de OTRA cuenta (mira profiles.phone + perfiles de responsables). El
            // auto-avance NO puede saltarse este candado: el valida() no corre en este camino.
            (async () => {
                const bloqueado = await telBloqueadoPorOtraCuenta(limpio);
                if (bloqueado) { avisar(bloqueado); return; }
                if (!(pasos[actual] && pasos[actual].id === 'whatsapp')) return;
                ir(actual + 1);
            })();
        });

        const pasoUsuario = {
            id: 'usuario',
            nodos: [gUser],
            alEntrar: sugerirUsuario,
            valida: () => {
                const u = ($('register-username').value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
                if (u.length < 3) return '👤 Elegí tu código de amiga (mínimo 3 letras o números).';
                if (u.length > MAX_USUARIO) return '👤 El código no puede pasar de ' + MAX_USUARIO + ' caracteres.';
                $('register-username').value = u;
                return null;
            }
        };

        const pasoEncuesta = {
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
        };

        const pasoAmiga = {
            id: 'amiga',
            nodos: [refWrap],
            alEntrar: () => {
                const origen = (document.querySelector('input[name="enc-origen"]:checked') || {}).value;
                if (origen !== 'amiga') ir(actual + 1, true);
            },
            valida: () => null
        };

        const pasoFinal = { id: 'final', nodos: [dFinal], valida: () => null };

        const pasosAdulto = [
            pasoEdad,
            {
                id: 'nombre',
                nodos: [gName, gDui],
                valida: () => {
                    if (($('register-name').value || '').trim().length < 3) return '✏️ Escribí tu nombre completo.';
                    if (soloDigitos($('register-dui').value).length !== 9) return '🪪 El DUI lleva 9 números (12345678-9).';
                    return null;
                }
            },
            {
                id: 'whatsapp',
                nodos: [gTel],
                valida: async () => {
                    const tel = soloDigitos($('register-phone').value);
                    if (tel.length < 8) return '📱 Escribí tu WhatsApp y confirmalo.';
                    // 🚫 (21-dic-2026) Si el número ya está registrado a otra cuenta,
                    // se bloquea acá mismo (registro-guard, con la excepción del
                    // responsable de una menor decidida contra la base).
                    const guardado = await telBloqueadoPorOtraCuenta(tel);
                    if (guardado) return guardado;
                    // La confirmación ES el paso. Consulta DIRECTA y fail-CLOSED:
                    // si la red falla o no se puede comprobar, NO se avanza
                    // (regla de oro: sin confirmación no hay cuenta).
                    try {
                        const w = typeof window !== 'undefined' ? window : globalThis;
                        const url = (w.VERIF_ESTADO_URL) || 'https://lizybztwnlrlvsrmgnug.functions.supabase.co/verificacion-estado';
                        const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ telefono: tel }) });
                        const d = await r.json().catch(() => ({}));
                        if (!d || !d.ok) return '📱 No pudimos comprobar tu WhatsApp. Tocá «Confirmar por WhatsApp» y reintentá.';
                        // 🚫 (21-dic-2026) El número ya es de OTRA cuenta → no se avanza.
                        if (d.telefono_en_uso) return '⛔ Ese WhatsApp ya está registrado a otra cuenta. Usá otro número o entrá a tu cuenta.';
                        if (d.interruptor === 'activo' && !d.telefono_verificado) {
                            return '📱 Todavía falta confirmar tu WhatsApp. Tocá «Confirmar por WhatsApp» y, al confirmarse, pasás al siguiente paso solo.';
                        }
                    } catch (_e) {
                        return '📱 No pudimos comprobar tu WhatsApp. Tocá «Confirmar por WhatsApp» y reintentá.';
                    }
                    return null;
                }
            },
            Object.assign({}, pasoCorreoClave, { nodos: [gMail, gPass, gPass2] }),
            Object.assign({}, pasoCodigo, { nodos: [gCodigoCorreo] }),
            pasoUsuario, pasoEncuesta, pasoAmiga, pasoFinal
        ];

        const pasosMenor = [
            pasoEdad,
            {
                id: 'menor',
                nodos: [gMenorNombre, gMenorFecha],
                valida: () => {
                    if (($('reg-menor-nombre').value || '').trim().length < 3) return '✏️ Escribí el nombre de la menor.';
                    if (!$('reg-menor-fecha-nac').value) return '📅 Falta la fecha de nacimiento.';
                    return null;
                }
            },
            {
                id: 'whatsapp',
                nodos: [gMenorTel],
                valida: async () => {
                    const tel = soloDigitos($('reg-menor-telefono').value);
                    if (tel.length < 8) return '📱 Escribí el WhatsApp de la menor.';
                    // 🚫 (21-dic-2026) Si el número ya está registrado a otra cuenta,
                    // se bloquea acá mismo (registro-guard, con la excepción del
                    // responsable de una menor decidida contra la base).
                    const guardado = await telBloqueadoPorOtraCuenta(tel);
                    if (guardado) return guardado;
                    // fail-CLOSED: si no se puede comprobar, NO avanzar.
                    try {
                        const w = typeof window !== 'undefined' ? window : globalThis;
                        const url = (w.VERIF_ESTADO_URL) || 'https://lizybztwnlrlvsrmgnug.functions.supabase.co/verificacion-estado';
                        const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ telefono: tel }) });
                        const d = await r.json().catch(() => ({}));
                        if (!d || !d.ok) return '📱 No pudimos comprobar el WhatsApp de la menor. Tocá «Confirmar por WhatsApp» y reintentá.';
                        // 🚫 (21-dic-2026) Ese número ya es de OTRA cuenta → no se avanza.
                        if (d.telefono_en_uso) return '⛔ Ese WhatsApp ya está registrado a otra cuenta. Usá otro número o entrá a tu cuenta.';
                        if (d.interruptor === 'activo' && !d.telefono_verificado) {
                            return '📱 Todavía falta confirmar el WhatsApp de la menor. Tocá «Confirmar por WhatsApp» y, al confirmarse, pasás al siguiente paso solo.';
                        }
                    } catch (_e) {
                        return '📱 No pudimos comprobar el WhatsApp de la menor. Tocá «Confirmar por WhatsApp» y reintentá.';
                    }
                    return null;
                }
            },
            Object.assign({}, pasoCorreoClave, { nodos: [gMenorMail, gPass, gPass2] }),
            Object.assign({}, pasoCodigo, { nodos: [gCodigoCorreoMenor] }),
            {
                id: 'responsable',
                nodos: [gRespNombre, gRespRel, gRespTel, gRespMail, gRespDui, gAut],
                valida: async () => {
                    if (($('reg-responsable-nombre').value || '').trim().length < 3) return '👩‍⚖️ Falta el nombre del responsable.';
                    if (!$('reg-responsable-relacion').value) return '👩‍⚖️ Elegí la relación con la menor.';
                    const telResp = soloDigitos($('reg-responsable-telefono').value);
                    if (telResp.length < 8) return '📱 Falta el teléfono del responsable.';
                    // 🚫 (21-dic-2026) Si el número del responsable ya es de OTRA cuenta, se bloquea.
                    const guardado = await telBloqueadoPorOtraCuenta(telResp);
                    if (guardado) return guardado;
                    // El teléfono del responsable también se VERIFICA (no solo se llena):
                    // sin confirmación no se avanza (fail-closed).
                    try {
                        const w = typeof window !== 'undefined' ? window : globalThis;
                        const url = (w.VERIF_ESTADO_URL) || 'https://lizybztwnlrlvsrmgnug.functions.supabase.co/verificacion-estado';
                        const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ telefono: telResp }) });
                        const d = await r.json().catch(() => ({}));
                        if (!d || !d.ok) return '📱 No pudimos comprobar el teléfono del responsable. Tocá «Confirmar por WhatsApp» y reintentá.';
                        if (d.telefono_en_uso) return '⛔ Ese WhatsApp del responsable ya está registrado a otra cuenta. Usá otro número.';
                        if (d.interruptor === 'activo' && !d.telefono_verificado) {
                            return '📱 Todavía falta confirmar el teléfono del responsable. Tocá «Confirmar por WhatsApp» y, al confirmarse, pasás al siguiente paso solo.';
                        }
                    } catch (_e) {
                        return '📱 No pudimos comprobar el teléfono del responsable. Tocá «Confirmar por WhatsApp» y reintentá.';
                    }
                    if (soloDigitos($('register-dui-menor').value).length !== 9) return '🪪 El DUI del responsable lleva 9 números.';
                    if (!$('reg-menor-autorizacion').checked) return '🔒 El responsable debe autorizar la cuenta.';
                    return null;
                }
            },
            pasoUsuario, pasoEncuesta, pasoAmiga, pasoFinal
        ];

        todosLosNodos = [];
        [pasosAdulto, pasosMenor].forEach(lista => lista.forEach(p => (p.nodos || []).forEach(nd => {
            if (nd && todosLosNodos.indexOf(nd) === -1) todosLosNodos.push(nd);
        })));

        function armarCamino() { pasos = esMenor() ? pasosMenor : pasosAdulto; }

        document.querySelectorAll('input[name="reg-mayor-edad"]').forEach(r => {
            r.addEventListener('change', () => {
                armarCamino();
                setTimeout(() => { if (actual === 0) ir(1); }, 120);
            });
        });

        const listo = $('encListo');
        if (listo && window.MutationObserver) {
            new MutationObserver(() => {
                if (listo.classList.contains('on') && pasos[actual] && pasos[actual].id === 'encuesta') {
                    setTimeout(() => { ir(actual + 1); }, 500);
                }
            }).observe(listo, { attributes: true, attributeFilter: ['class'] });
        }

        const inpU = $('register-username');
        if (inpU) {
            inpU.setAttribute('maxlength', String(MAX_USUARIO));
            inpU.addEventListener('input', () => {
                const limpio = inpU.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, MAX_USUARIO);
                if (inpU.value !== limpio) inpU.value = limpio;
            });
        }

        form.addEventListener('keydown', (ev) => {
            if (ev.key !== 'Enter') return;
            const t = ev.target;
            if (t && t.tagName === 'TEXTAREA') return;
            if (t && t.type === 'submit') return;
            ev.preventDefault();
            siguiente();
        });

        if (submit) submit.style.display = 'none';
        if (switchLogin && switchLogin.parentNode) switchLogin.parentNode.style.display = 'none';

        armarCamino();
        ir(0, true);
        window.__rp = { ir, siguiente, get pasos() { return pasos; }, get actual() { return actual; } };
    }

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

/* ============================================================
   ¿SALIR SIN QUERER?
   ------------------------------------------------------------
   Si la clienta ya escribió algo en el registro y cierra el
   formulario (o recarga la página), se le pregunta antes de
   perderlo. No pregunta si no escribió nada ni cuando acaba
   de enviar el formulario.
   ============================================================ */
(function () {
    'use strict';
    let enviando = false;
    let salidaOk = false;

    const $ = (id) => document.getElementById(id);
    const modalAbierto = () => {
        const m = $('auth-modal'), f = $('register-form');
        return !!(m && m.classList.contains('modal--open') && f && f.style.display !== 'none');
    };
    const CAMPOS = ['register-name', 'register-dui', 'register-phone', 'register-email', 'register-password',
        'register-username', 'reg-menor-nombre', 'reg-menor-fecha-nac', 'register-email-menor',
        'reg-responsable-nombre', 'reg-responsable-telefono', 'reg-responsable-correo'];
    const hayEscrito = () => CAMPOS.some(id => { const el = $(id); return el && String(el.value || '').trim().length > 0; });
    const proteger = () => modalAbierto() && hayEscrito() && !enviando && !salidaOk;

    function dialogo(alSalir) {
        const viejo = $('rpSalida');
        if (viejo) viejo.remove();
        const caja = document.createElement('div');
        caja.id = 'rpSalida';
        caja.className = 'rp-salida';
        caja.innerHTML =
            '<div class="rp-salida__card" role="dialog" aria-modal="true" aria-labelledby="rpSalidaT">' +
                '<div class="rp-salida__ico">⚠️</div>' +
                '<h3 class="rp-salida__t" id="rpSalidaT">¿Seguro que querés salir?</h3>' +
                '<p class="rp-salida__p">Si cerrás ahora se borra lo que llevás escrito y tenés que empezar de nuevo.</p>' +
                '<button type="button" class="rp-salida__seguir" id="rpSalidaSeguir">Seguir completando</button>' +
                '<button type="button" class="rp-salida__ir" id="rpSalidaIr">Salir y borrar lo escrito</button>' +
            '</div>';
        document.body.appendChild(caja);
        const quitar = () => caja.remove();
        caja.querySelector('#rpSalidaSeguir').onclick = quitar;
        caja.querySelector('#rpSalidaIr').onclick = () => { quitar(); alSalir(); };
        caja.addEventListener('click', (ev) => { if (ev.target === caja) quitar(); });
        setTimeout(() => { const b = $('rpSalidaSeguir'); if (b) b.focus(); }, 30);
    }

    function armar() {
        if (typeof window.closeAllModals !== 'function') return setTimeout(armar, 300);
        if (window.closeAllModals.__protegido) return;
        const original = window.closeAllModals;
        const envuelto = function () {
            if (proteger()) {
                dialogo(() => { salidaOk = true; original.apply(window, arguments); salidaOk = false; });
                return;
            }
            return original.apply(window, arguments);
        };
        envuelto.__protegido = true;
        window.closeAllModals = envuelto;

        const form = $('register-form');
        if (form) {
            form.addEventListener('submit', () => {
                enviando = true;
                setTimeout(() => { if (!modalAbierto()) enviando = false; }, 2000);
            }, true);
            const err = $('register-error');
            if (err && typeof MutationObserver === 'function') {
                new MutationObserver(() => { if (String(err.textContent || '').trim()) enviando = false; })
                    .observe(err, { childList: true, characterData: true, subtree: true });
            }
        }
    }

    window.addEventListener('beforeunload', (ev) => {
        if (!proteger()) return;
        ev.preventDefault();
        ev.returnValue = '';
    });

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(armar, 400));
    else setTimeout(armar, 400);
})();
