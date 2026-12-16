// ========================================================================
// pagos-noshow — PLAN 2 (pagos pendientes y abandono) + PLAN 3 (NO_SHOW)
// Aprobado por Cindy el 19-sep-2026  ·  BARATUSS
//
// Qué hace:
//   · Recordatorios amables al que no completó el pago  (2 h y 24 h)
//   · A las 48 h: cierra el pedido sin pagar y DEVUELVE el stock
//   · Recuperación del carrito abandonado (Nivel B): UN solo mensaje
//   · NO_SHOW: manda el menú de opciones, recuerda a las 2 h y a las 48 h
//     cierra el caso (efectivo) o te avisa (tarjeta ya pagada)
//   · Detecta si un número NO tiene WhatsApp → avisa por correo y te avisa a vos
//
// Acciones:
//   {accion:'revisar'}            → la corre el cron (todo lo automático)
//   {accion:'noshow', reference}  → botón "🚫 No vino" del panel
//   {accion:'noshow_opcion', incidencia_id, opcion}  → respuesta del cliente al menú
//   {accion:'guardar-intento', telefono, nombre, items, total} → carrito abandonado
//   {accion:'consultar-cliente', telefono} → ¿tiene no-shows? (para pedir pago adelantado)
// ========================================================================
import { serve } from 'https://deno.land/std@0.177.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const supabase = createClient(SUPABASE_URL, SERVICE_KEY);

const WA_TOKEN = Deno.env.get('META_WA_TOKEN') || '';
const PHONE_ID = Deno.env.get('META_PHONE_ID') || '';
const TG_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') || '';
const TG_CHATS = (Deno.env.get('TELEGRAM_CHAT_ID') || '').split(',').map(s => s.trim()).filter(Boolean);
const G_ID = Deno.env.get('GOOGLE_CLIENT_ID') || '';
const G_SECRET = Deno.env.get('GOOGLE_CLIENT_SECRET') || '';
const G_REFRESH = Deno.env.get('GOOGLE_REFRESH_TOKEN') || '';
const G_FROM = Deno.env.get('FACTURA_REMITENTE') || 'BARATUSS <baratusses@gmail.com>';

/* Los avisos internos NO salen por WhatsApp al teléfono de una clienta:
   van a Telegram y a la campanita del panel. (Antes se duplicaban en el chat
   de la clienta cuando su número coincidía con el de Cindy.) */
const ADMIN_WA_APAGADO = true;
const CONTACTO_CINDY = '7662-6575';      // número que se le pasa al cliente (menú no-show)
const TEL_NEGOCIO = '6285-2631';
const HORAS_VENCE = 48;                  // regla de Cindy: 48 horas
/* Las credenciales de Wompi NUNCA van en el código (el repo es público):
   se leen de los secretos del proyecto. */
const WOMPI_CLIENT_ID = Deno.env.get('WOMPI_CLIENT_ID') || '';
const WOMPI_CLIENT_SECRET = Deno.env.get('WOMPI_CLIENT_SECRET') || '';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

// ===== utilidades =====
function ahoraSV(): Date { return new Date(Date.now() - 6 * 3600000); }
function sello(): string { return ahoraSV().toISOString().slice(0, 16).replace('T', ' '); }
function normalizarTel(tel: string): string {
  let t = (tel || '').replace(/\D/g, '');
  if (t.startsWith('0')) t = '503' + t.slice(1);
  if (t.length === 8) t = '503' + t;
  return t;
}
function primerNombre(n: string): string { return String(n || 'cliente').split(' ')[0]; }
// Fecha límite (48 h) en hora de El Salvador, para la plantilla de trámite
function fechaLimiteTexto(o: { created_at?: string; pago_expira_en?: string | null }): string {
  const base = o.pago_expira_en
    ? new Date(o.pago_expira_en)
    : new Date(new Date(o.created_at || Date.now()).getTime() + HORAS_VENCE * 3600000);
  const sv = new Date(base.getTime() - 6 * 3600000);
  const p = (n: number) => String(n).padStart(2, '0');
  return p(sv.getUTCDate()) + '/' + p(sv.getUTCMonth() + 1) + ' a las ' + p(sv.getUTCHours()) + ':' + p(sv.getUTCMinutes());
}

function productoDe(items: any[]): string {
  const it = (items || [])[0] || {};
  const n = String(it.name || 'tu producto');
  return (items || []).length > 1 ? n + ' (+' + ((items || []).length - 1) + ' más)' : n;
}

async function avisarTG(texto: string) {
  if (!TG_TOKEN) return;
  for (const chat of TG_CHATS) {
    try {
      await fetch('https://api.telegram.org/bot' + TG_TOKEN + '/sendMessage', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chat, text: texto, disable_web_page_preview: true }),
      });
    } catch (e) { console.log('TG err', String(e)); }
  }
}

// ===== correo (Gmail API, mismas credenciales que las facturas) =====
const erroresCorreo: string[] = [];
async function correo(destino: string, asunto: string, html: string): Promise<boolean> {
  if (!G_ID || !G_SECRET || !G_REFRESH || !destino) {
    erroresCorreo.push('faltan credenciales o destino (' + (!G_ID ? 'sin cliente ' : '') + (!G_REFRESH ? 'sin refresh ' : '') + (!destino ? 'sin correo' : '') + ')');
    return false;
  }
  try {
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: G_ID, client_secret: G_SECRET, refresh_token: G_REFRESH, grant_type: 'refresh_token' }),
    });
    const t = await r.json();
    if (!t.access_token) { erroresCorreo.push('token: ' + JSON.stringify(t).slice(0, 120)); console.log('correo: sin token', JSON.stringify(t).slice(0, 150)); return false; }
    // Igual que en las facturas (que ya funciona): base64url SIN relleno ('=')
    const b64 = (s: string) => btoa(unescape(encodeURIComponent(s)));
    const b64url = (s: string) => b64(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const envolver = (c: string) => (c.match(/.{1,76}/g) || []).join('\r\n');
    const cab = ['From: ' + G_FROM, 'To: ' + destino, 'Subject: =?UTF-8?B?' + b64(asunto) + '?=', 'MIME-Version: 1.0',
                 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64'].join('\r\n');
    const raw = b64url(cab + '\r\n\r\n' + envolver(b64(html)));
    const e = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST', headers: { 'Authorization': 'Bearer ' + t.access_token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw }),
    });
    const d = await e.json();
    console.log('correo ->', destino, e.ok ? 'OK' : JSON.stringify(d).slice(0, 150));
    if (!e.ok) erroresCorreo.push('envio: ' + JSON.stringify(d).slice(0, 140));
    return e.ok;
  } catch (e) { console.log('correo err', String(e)); return false; }
}

// ===== WhatsApp =====
function esSinWhatsApp(d: any): string {
  const code = Number(d?.error?.code || 0);
  const msg = String(d?.error?.message || '');
  if (code === 131026 || code === 133010 || /not (a )?whatsapp|no whatsapp|not registered/i.test(msg)) return 'sin_whatsapp';
  if (code === 131047 || /re-engagement|24 hour|24-hour/i.test(msg)) return 'ventana_cerrada';
  return '';
}

async function marcarSinWhatsApp(tel: string, motivo: string) {
  try {
    await supabase.from('wa_telefonos').upsert({ telefono: normalizarTel(tel), tiene_whatsapp: false, motivo, detectado_en: new Date().toISOString() });
    await supabase.from('orders').update({ whatsapp_estado: 'sin_whatsapp' })
      .in('telefono_normalizado', [normalizarTel(tel)]).in('status', ['pendiente', 'pagado', 'efectivo']);
  } catch (e) { console.log('marcarSinWhatsApp', String(e)); }
}

type EnvioWA = { wamid: string | null; error: string };
async function enviarTexto(tel: string, texto: string, etiqueta = ''): Promise<EnvioWA> {
  if (!WA_TOKEN || !PHONE_ID) return { wamid: null, error: 'sin_token' };
  try {
    const r = await fetch('https://graph.facebook.com/v21.0/' + PHONE_ID + '/messages', {
      method: 'POST', headers: { 'Authorization': 'Bearer ' + WA_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: normalizarTel(tel), type: 'text', text: { preview_url: false, body: texto } }),
    });
    const d = await r.json();
    const wamid = d?.messages?.[0]?.id ? String(d.messages[0].id) : null;
    const err = wamid ? '' : (esSinWhatsApp(d) || 'error_envio');
    console.log('TEXTO', etiqueta, '->', tel, wamid ? 'OK' : JSON.stringify(d).slice(0, 160));
    if (!wamid && err === 'sin_whatsapp') await marcarSinWhatsApp(tel, 'meta:' + String(d?.error?.code || ''));
    return { wamid, error: err };
  } catch (e) { console.log('error texto', String(e)); return { wamid: null, error: 'excepcion' }; }
}

async function enviarPlantilla(tel: string, plantilla: string, params: string[], etiqueta = ''): Promise<EnvioWA> {
  if (!WA_TOKEN || !PHONE_ID) return { wamid: null, error: 'sin_token' };
  try {
    const r = await fetch('https://graph.facebook.com/v21.0/' + PHONE_ID + '/messages', {
      method: 'POST', headers: { 'Authorization': 'Bearer ' + WA_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp', to: normalizarTel(tel), type: 'template',
        template: { name: plantilla, language: { code: 'es' }, components: [{ type: 'body', parameters: params.map(p => ({ type: 'text', text: String(p) })) }] },
      }),
    });
    const d = await r.json();
    const wamid = d?.messages?.[0]?.id ? String(d.messages[0].id) : null;
    const err = wamid ? '' : (esSinWhatsApp(d) || 'error_envio');
    console.log('PLANTILLA', plantilla, '->', tel, etiqueta, wamid ? 'OK' : JSON.stringify(d).slice(0, 160));
    if (!wamid && err === 'sin_whatsapp') await marcarSinWhatsApp(tel, 'meta:' + String(d?.error?.code || ''));
    return { wamid, error: err };
  } catch (e) { console.log('error plantilla', String(e)); return { wamid: null, error: 'excepcion' }; }
}

/* Botones para apretar (máx. 3, título ≤ 20 caracteres). */
async function enviarBotones(tel: string, texto: string, botones: { id: string; titulo: string }[], etiqueta = ''): Promise<EnvioWA> {
  if (!WA_TOKEN || !PHONE_ID) return { wamid: null, error: 'sin_token' };
  try {
    const r = await fetch('https://graph.facebook.com/v21.0/' + PHONE_ID + '/messages', {
      method: 'POST', headers: { 'Authorization': 'Bearer ' + WA_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp', to: normalizarTel(tel), type: 'interactive',
        interactive: {
          type: 'button',
          body: { text: texto },
          action: { buttons: botones.slice(0, 3).map(b => ({ type: 'reply', reply: { id: b.id, title: b.titulo.slice(0, 20) } })) },
        },
      }),
    });
    const d = await r.json();
    const wamid = d?.messages?.[0]?.id ? String(d.messages[0].id) : null;
    const err = wamid ? '' : (esSinWhatsApp(d) || 'error_envio');
    console.log('BOTONES', etiqueta, '->', tel, wamid ? 'OK' : JSON.stringify(d).slice(0, 160));
    if (!wamid && err === 'sin_whatsapp') await marcarSinWhatsApp(tel, 'meta:' + String(d?.error?.code || ''));
    return { wamid, error: err };
  } catch (e) { console.log('error botones', String(e)); return { wamid: null, error: 'excepcion' }; }
}

/* Avisa con botones si hay ventana de 24 h; si no, cae al aviso normal (texto/plantilla/correo). */
async function avisarConBotones(tel: string, texto: string, botones: { id: string; titulo: string }[], opciones: { correo?: string; asunto?: string; html?: string; ref?: string; etiqueta: string; plantilla?: string; params?: string[] }): Promise<string> {
  /* 1) Si la clienta escribió en las últimas 24 h → botones interactivos (WhatsApp). */
  if (tel && await ventanaAbierta(tel)) {
    const e = await enviarBotones(tel, texto, botones, opciones.etiqueta);
    if (e.wamid) { await registrarSaliente(e.wamid, tel, 'botones', opciones.ref || '', texto); return 'botones'; }
  }
  /* 2) Ventana cerrada: WhatsApp NO deja mandar texto suelto → se manda la
        PLANTILLA aprobada (también con botones). Sin esto caía al correo. */
  if (tel && opciones.plantilla) {
    const e = await enviarPlantilla(tel, opciones.plantilla, opciones.params || [], opciones.etiqueta);
    if (e.wamid) { await registrarSaliente(e.wamid, tel, 'plantilla:' + opciones.plantilla, opciones.ref || '', texto); return 'plantilla'; }
  }
  return await avisar(tel, { texto, correo: opciones.correo, asunto: opciones.asunto, html: opciones.html, ref: opciones.ref, etiqueta: opciones.etiqueta });
}

async function ventanaAbierta(tel: string): Promise<boolean> {
  try {
    const desde = new Date(Date.now() - 24 * 3600000).toISOString();
    const { data } = await supabase.from('wa_mensajes').select('id')
      .eq('telefono', normalizarTel(tel)).eq('direccion', 'entrante').gte('creado_en', desde).limit(1);
    return !!(data && data.length);
  } catch (_e) { return false; }
}

async function registrarSaliente(wamid: string | null, tel: string, plantilla: string, ref: string, contenido = '') {
  if (!wamid) return;
  try {
    await supabase.from('wa_mensajes').insert({
      wa_message_id: wamid, telefono: normalizarTel(tel), direccion: 'saliente',
      atendido_por: 'pagos-noshow', order_reference: ref || null,
      texto: contenido || ('(plantilla: ' + plantilla + ')'),
    });
  } catch (e) { console.log('registrarSaliente', String(e)); }
}

// Envía por WhatsApp: texto libre si hay ventana; si no, plantilla; si no hay ninguna, correo
async function avisar(tel: string, opciones: { texto: string; plantilla?: string; params?: string[]; correo?: string; asunto?: string; html?: string; ref?: string; etiqueta: string }): Promise<string> {
  const { texto, plantilla, params = [], correo: mail, asunto, html, ref = '', etiqueta } = opciones;
  if (await ventanaAbierta(tel)) {
    const e = await enviarTexto(tel, texto, etiqueta);
    if (e.wamid) { await registrarSaliente(e.wamid, tel, 'texto-libre', ref, texto); return 'texto'; }
    if (e.error === 'sin_whatsapp') { /* sigue al correo */ }
  }
  if (plantilla) {
    const e = await enviarPlantilla(tel, plantilla, params, etiqueta);
    if (e.wamid) { await registrarSaliente(e.wamid, tel, plantilla, ref); return 'plantilla'; }
  }
  if (mail && html) {
    const ok = await correo(mail, asunto || 'BARATUSS — tu pedido', html);
    if (ok) return 'correo';
  }
  return 'no_enviado';
}

// ===== Wompi: enlace de pago nuevo (para el recordatorio) =====
async function enlaceWompi(ref: string, monto: number): Promise<string | null> {
  try {
    const r = await fetch('https://id.wompi.sv/connect/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: WOMPI_CLIENT_ID, client_secret: WOMPI_CLIENT_SECRET, audience: 'wompi_api' }),
    });
    const t = await r.json();
    if (!t.access_token) return null;
    const p = await fetch('https://api.wompi.sv/EnlacePago', {
      method: 'POST', headers: { 'authorization': 'Bearer ' + t.access_token, 'content-type': 'application/json' },
      body: JSON.stringify({
        identificadorEnlaceComercio: ref,
        monto: Math.round(monto * 100) / 100,
        nombreProducto: 'BARATUSS - Pedido online',
        formaPago: { permitirTarjetaCreditoDebido: true, permitirPagoConPuntoAgricola: true, permitirPagoEnCuotasAgricola: false },
        // ⚠️ Sin limitesDeUso Wompi deja cantidadMaximaPagosFallidos: 0 ⇒ si la primera
        // tarjeta es rechazada el enlace queda inutilizable y los intentos siguientes
        // no se registran como transacción. Permitimos varios reintentos.
        limitesDeUso: { cantidadMaximaPagosExitosos: 1, cantidadMaximaPagosFallidos: 5 },
        configuracion: {
          urlRedirect: 'https://baratuss.github.io/?ref=' + ref,
          urlRetorno: 'https://baratuss.github.io/#tienda',
          urlWebhook: SUPABASE_URL + '/functions/v1/wompi-checkout/webhook',
          emailsNotificacion: 'cindyrubiomusic@gmail.com',
        },
      }),
    });
    const d = await p.json();
    const url = d?.urlEnlace || d?.url || null;
    console.log('enlace wompi', ref, url ? 'OK' : JSON.stringify(d).slice(0, 140));
    return url;
  } catch (e) { console.log('enlaceWompi err', String(e)); return null; }
}

// ===== mensajes (voz BARATUSS, aprobados por Cindy) =====
function msjPago1(nombre: string, producto: string, enlace: string): string {
  return '¡Hola ' + nombre + '! 😊 Tu pedido del *' + producto + '* quedó esperando el pago.\n\n'
    + '¿Te dio algún problema la tarjeta? Te dejo el enlace otra vez 👉 ' + enlace + '\n\n'
    + 'Y si preferís, podés pagar en efectivo al retirarlo 💛';
}
function msjPago2(nombre: string, producto: string): string {
  return 'Hola ' + nombre + ' 👋 Te escribo una última vez por tu *' + producto + '*.\n\n'
    + 'Si ya no lo querés, no hay ningún problema 🙂 — en 24 h se libera solo y vuelve a la tienda.\n\n'
    + 'Si sí lo querés, avisame y te lo dejo apartado 💛';
}
function msjCarrito(nombre: string, producto: string): string {
  return '¡Hola ' + nombre + '! 😊 Vi que estabas por llevarte el *' + producto + '* y quedó a medias…\n\n'
    + '¿Te ayudo a terminar? Si querés te lo dejo apartado un ratito 💛';
}
function msjNoShowEfectivo(nombre: string, punto: string, producto: string): string {
  return '¡Hola ' + nombre + '! 👋 Hoy te esperamos en ' + punto + ' y no te vimos.\n\n'
    + 'Tu *' + producto + '* te lo guardamos *48 horas*. ¿Qué preferís?\n'
    + '*1)* Te lo llevo al próximo Mié/Sáb\n'
    + '*2)* Cancelamos el pedido\n'
    + '*3)* Escribime al ' + CONTACTO_CINDY + ' 👩\n\n'
    + '_(Si querés asegurarla, avisame antes de las 48 h — puede que se venda a otra persona 💛)_';
}
function msjNoShowPagado(nombre: string, punto: string): string {
  return '¡Hola ' + nombre + '! 👋 Hoy no te pudimos ver en ' + punto + ', pero *tu pedido ya está pagado* así que no perdés nada 🙂\n\n'
    + 'Decime qué preferís:\n'
    + '*1)* Te lo guardo para el próximo punto\n'
    + '*2)* Te devuelvo el dinero\n'
    + '*3)* Te dejo el saldo a favor para otra compra 💛';
}
function htmlSimple(titulo: string, cuerpo: string): string {
  return '<div style="font-family:system-ui,Segoe UI,sans-serif;max-width:560px;margin:0 auto;color:#3b2b28;">'
    + '<div style="background:#ff9686;color:#fff;padding:18px 22px;border-radius:14px 14px 0 0;font-size:19px;font-weight:700;">'
    + '🛍️ BARATUSS</div><div style="border:1px solid #ffe4de;border-top:none;border-radius:0 0 14px 14px;padding:22px;">'
    + '<h2 style="margin:0 0 12px;font-size:17px;color:#c2574a;">' + titulo + '</h2>'
    + '<div style="font-size:15px;line-height:1.6;">' + cuerpo.replace(/\n/g, '<br>') + '</div>'
    + '<p style="margin-top:22px;font-size:13px;color:#8a6b66;">Cualquier cosa escribinos al WhatsApp ' + TEL_NEGOCIO + ' 💛</p>'
    + '</div></div>';
}

// ========================================================================
// PASADA AUTOMÁTICA (la corre el cron cada 10 minutos)
// ========================================================================
async function revisar() {
  const log: string[] = [];
  const hace = (h: number) => new Date(Date.now() - h * 3600000).toISOString();

  // ── (1) RECORDATORIOS DE PAGO (2 h y 24 h) ──────────────────────────
  try {
    const { data: sinPagar } = await supabase.from('orders')
      .select('id, reference, customer_name, customer_phone, customer_email, items, total, created_at, aviso_pago, payment_status, status, delivery_point, pago_expira_en')
      .in('payment_status', ['pendiente', 'creado', 'rechazado'])
      .not('status', 'in', '("cancelado","entregado","vencido","no-retirado")')
      .lte('created_at', hace(2))
      .order('created_at', { ascending: true })
      .limit(40);

    for (const o of sinPagar || []) {
      const avisos = (o.aviso_pago || {}) as Record<string, string>;
      const tel = o.customer_phone || '';
      const nombre = primerNombre(o.customer_name);
      const producto = productoDe(o.items || []);
      const horas = (Date.now() - new Date(o.created_at).getTime()) / 3600000;

      // Recordatorio 1 (a las 2 h)
      if (!avisos.r1 && horas >= 2 && !String(avisos.r1_fallo || '').includes('sin_whatsapp')) {
        const enlace = await enlaceWompi(o.reference, Number(o.total) || 0) || 'https://baratuss.github.io';
        const limite = fechaLimiteTexto(o);
        const via = await avisar(tel, {
          texto: msjPago1(nombre, producto, enlace),
          // Plantilla "de trámite" (utilidad): habla del pedido, la referencia y el plazo
          plantilla: ((globalThis as Record<string, unknown>)._usarPlantillaPago === true) ? 'pago_pendiente_baratuss_v2' : undefined,
          params: [o.reference, limite, enlace],
          correo: o.customer_email || undefined, asunto: 'Tu pedido en BARATUSS quedó esperando el pago',
          html: htmlSimple('Tu pedido te está esperando 💛', msjPago1(nombre, producto, enlace)),
          ref: o.reference, etiqueta: 'PAGO-1',
        });
        avisos.r1 = sello() + ' (' + via + ')';
        await supabase.from('orders').update({ aviso_pago: avisos }).eq('id', o.id);
        log.push('PAGO-1 ' + o.reference + ' -> ' + via);
        if (via === 'no_enviado') {
          await avisarTG('⚠️ No pude recordarle el pago a ' + o.customer_name + ' (' + tel + ')\n'
            + 'Pedido ' + o.reference + ' · $' + Number(o.total).toFixed(2)
            + '\nNo tiene WhatsApp y no dejó correo → conviene llamarlo 📞');
        }
      }

      // Recordatorio 2 (a las 24 h) — el último
      if (avisos.r1 && !avisos.r2 && horas >= 24) {
        const via = await avisar(tel, {
          texto: msjPago2(nombre, producto),
          plantilla: ((globalThis as Record<string, unknown>)._usarPlantillaPago === true) ? 'pago_pendiente_baratuss_v2' : undefined,
          params: [o.reference, fechaLimiteTexto(o), 'https://baratuss.github.io'],
          correo: o.customer_email || undefined, asunto: 'Último recordatorio de tu pedido en BARATUSS',
          html: htmlSimple('Último recordatorio 🙂', msjPago2(nombre, producto)),
          ref: o.reference, etiqueta: 'PAGO-2',
        });
        avisos.r2 = sello() + ' (' + via + ')';
        await supabase.from('orders').update({ aviso_pago: avisos }).eq('id', o.id);
        log.push('PAGO-2 ' + o.reference + ' -> ' + via);
      }
    }
  } catch (e) { log.push('err recordatorios: ' + String(e).slice(0, 90)); }

  // ── (2) VENCIMIENTO A LAS 48 H ──────────────────────────────────────
  try {
    const { data: venc } = await supabase.rpc('expirar_pedidos_sin_pagar', { p_horas: HORAS_VENCE });
    const n = Number(venc?.expirados || 0);
    if (n > 0) {
      const detalle = (venc?.pedidos || []).map((p: any) => '· ' + p.cliente + ' — ' + p.reference + ' ($' + Number(p.total || 0).toFixed(2) + ')').join('\n');
      await avisarTG('⌛ *' + n + ' pedido(s) sin pagar vencieron* (más de ' + HORAS_VENCE + ' h)\n' + detalle
        + '\n\n✅ El stock ya volvió a la tienda.');
      log.push('vencidos: ' + n);
      // aviso amable al cliente (solo si se puede)
      for (const p of venc?.pedidos || []) {
        if (!p.telefono) continue;
        await avisar(p.telefono, {
          texto: 'Hola ' + primerNombre(p.cliente) + ' 👋 Tu pedido *' + p.reference + '* se cerró porque quedó ' + HORAS_VENCE + ' h sin completar el pago, así que el producto volvió a la tienda.\n\nSi todavía lo querés, podés comprarlo de nuevo cuando quieras 💛',
          correo: undefined, ref: p.reference, etiqueta: 'PAGO-VENCIDO',
        });
      }
    }
  } catch (e) { log.push('err vencimiento: ' + String(e).slice(0, 90)); }

  // ── (3) RECUPERACIÓN DE CARRITO (Nivel B, UN mensaje) ───────────────
  try {
    const { data: carritos } = await supabase.from('carritos_abandonados')
      .select('telefono, nombre, items, total, creado_en')
      .is('avisado_en', null)
      .eq('convertido', false)
      .lte('creado_en', hace(0.5))     // 30 minutos
      .gte('creado_en', hace(48))
      .limit(20);

    for (const c of carritos || []) {
      // ¿Ya compró después? entonces no se le escribe nada
      const { data: compro } = await supabase.from('orders')
        .select('id').eq('telefono_normalizado', c.telefono).gte('created_at', c.creado_en).limit(1);
      if (compro && compro.length) {
        await supabase.from('carritos_abandonados').update({ convertido: true }).eq('telefono', c.telefono);
        continue;
      }
      const via = await avisar(c.telefono, {
        texto: msjCarrito(primerNombre(c.nombre || ''), productoDe(c.items || [])),
        correo: undefined, etiqueta: 'CARRITO',
      });
      await supabase.from('carritos_abandonados').update({ avisado_en: new Date().toISOString() }).eq('telefono', c.telefono);
      log.push('CARRITO ' + c.telefono + ' -> ' + via);
    }
    // limpieza: los datos se borran solos a los 30 días
    await supabase.from('carritos_abandonados').delete().lt('borrar_en', new Date().toISOString());
  } catch (e) { log.push('err carritos: ' + String(e).slice(0, 90)); }

  // ── (4) NO_SHOW: recordatorio a las 2 h y cierre automático ───
  /* Ventana configurable (`noshow_cierre_horas`, por defecto 24 h). Antes era
     fija en 48 h. Si la clienta no contesta nada —ni el aviso de 24 h, ni el
     de 2 h, ni el mensaje de no-show— el pedido se cancela solo: se libera el
     turno, la pieza vuelve al stock y, si pagó con tarjeta, queda la devolución
     preparada con la retención de la política. */
  let HORAS_NS = 24;
  try {
    const { data: cfgNs } = await supabase.from('config_operativa').select('valor').eq('clave', 'noshow_cierre_horas').maybeSingle();
    const n = Number(cfgNs?.valor);
    if (Number.isFinite(n) && n > 0) HORAS_NS = n;
  } catch (_e) { /* queda en 24 */ }
  try {
    const { data: casos } = await supabase.from('incidencias_entrega')
      .select('id, order_reference, customer_name, customer_phone, creado_en, estado, notas, datos, intento, es_prueba')
      .eq('tipo', 'no_show')
      .in('estado', ['esperando_cliente', 'esperando_cindy', 'eligiendo_fecha', 'eligiendo_hora', 'motivo_cancelacion', 'confirmar_cancelacion'])
      .order('id', { ascending: false })
      .limit(40);

    for (const c of casos || []) {
      const horas = (Date.now() - new Date(c.creado_en).getTime()) / 3600000;

      // Recordatorio amable a las 2 h — SOLO si todavía no tocó nada (si está eligiendo, no se interrumpe)
      if (horas >= 2 && horas < HORAS_NS && c.estado === 'esperando_cliente' && !(c.notas || '').includes('NS-RECORD')) {
        const e = await avisarConBotones(c.customer_phone, 'Te dejo el mensaje de nuevo por si no lo viste 😊\n\n¿Qué querés hacer con tu pedido?', [
          { id: 'REAG', titulo: 'Reagendar' },
          { id: 'CANCEL', titulo: 'Cancelar mi pedido' },
        ], { ref: c.order_reference || undefined, etiqueta: 'NS-RECORD' });
        if (e !== 'no_enviado') {
          await supabase.from('incidencias_entrega').update({ notas: ((c.notas || '') + '\n🔔 NS-RECORD ' + sello()).trim() }).eq('id', c.id);
        }
      }

      // A las 48 h sin respuesta: se cancela (y si pagó con tarjeta, se prepara la devolución)
      if (horas >= HORAS_NS) {
        if (c.es_prueba) {
          /* Una prueba no se cancela sola: se anula y el pedido queda como estaba */
          const ahora = new Date().toISOString();
          await supabase.from('incidencias_entrega').update({ estado: 'prueba_anulada', anulada_en: ahora, resuelto_en: ahora }).eq('id', c.id);
          await notaDespacho(String(c.order_reference), '🧪 Prueba anulada sola (' + HORAS_NS + ' h) · el pedido vuelve a como estaba');
          log.push('NS-PRUEBA-ANULADA ' + c.order_reference);
        } else {
          const r: any = await cerrarNoShow(String(c.order_reference), c, 'no respondió en ' + HORAS_NS + ' horas', 'automático');
          if (r) log.push('NS-CIERRE ' + c.order_reference + (r.reembolso ? ' · devolución $' + r.reembolso.neto : ' · efectivo'));
        }
      }
    }
  } catch (e) { log.push('err no-show: ' + String(e).slice(0, 90)); }

  // La plantilla de pago se usa SOLO si Cindy la autorizó (costo por mensaje).
  // Mientras esté en 'off', los recordatorios salen por ventana de 24 h o correo.
  const { data: cfg } = await supabase.from('config_operativa')
    .select('valor').eq('clave', 'recordatorio_pago_plantilla').maybeSingle();
  (globalThis as Record<string, unknown>)._usarPlantillaPago = String(cfg?.valor || 'off') === 'on';
  return { ok: true, log, plantilla_pago: String(cfg?.valor || 'off'), errores_correo: erroresCorreo.length ? erroresCorreo : undefined };
}

// ========================================================================
// ACCIONES
// ========================================================================
/* ══════════════════════════════════════════════════════════════
   NO SHOW — flujo por pasos (mapa MNS → MRAC / MCCA → MCF)
   MNS  : "no te presentaste, ¿qué querés hacer?"   [Reagendar][Cancelar]
   MRAC : elige fecha y lugar de la próxima semana, después la hora
   MCCA : motivo de la cancelación → confirma sí/no → MCF
   ══════════════════════════════════════════════════════════════ */

/* Deja una línea en el historial del paquete (la ficha del pedido la muestra) */
async function notaDespacho(reference: string, linea: string) {
  try {
    const { data } = await supabase.from('despachos').select('id, notas').eq('order_reference', reference);
    if (!data || !data.length) return;
    for (const d of data) {
      const notas = ((d.notas || '') + '\n' + linea + ' · ' + sello()).trim();
      await supabase.from('despachos').update({ notas }).eq('id', d.id);
    }
  } catch (e) { console.log('notaDespacho', String(e)); }
}

function sinAcentos(t: string): string {
  return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

function fechaSV(d = new Date()): string {
  const sv = new Date(d.getTime() - 6 * 3600000);
  const p = (n: number) => String(n).padStart(2, '0');
  return sv.getUTCFullYear() + '-' + p(sv.getUTCMonth() + 1) + '-' + p(sv.getUTCDate());
}

function sumarDias(iso: string, n: number): string {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const MES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DIA_CORTO = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const DIA_LARGO = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];

function fechaLarga(iso: string): string {
  const d = new Date(iso + 'T12:00:00Z');
  return DIA_CORTO[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MES_CORTO[d.getUTCMonth()];
}

function diaDe(iso: string): string {
  return DIA_LARGO[new Date(iso + 'T12:00:00Z').getUTCDay()] || '';
}

/* Lista interactiva (hasta 10 filas) */
async function enviarLista(tel: string, texto: string, boton: string, filas: { id: string; title: string; description?: string }[], etiqueta = ''): Promise<EnvioWA> {
  if (!WA_TOKEN || !PHONE_ID) return { wamid: null, error: 'sin_token' };
  try {
    const r = await fetch('https://graph.facebook.com/v21.0/' + PHONE_ID + '/messages', {
      method: 'POST', headers: { 'Authorization': 'Bearer ' + WA_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp', to: normalizarTel(tel), type: 'interactive',
        interactive: {
          type: 'list',
          body: { text: texto },
          action: {
            button: boton.slice(0, 20),
            sections: [{ title: 'Opciones', rows: filas.slice(0, 10).map(f => ({ id: f.id.slice(0, 200), title: f.title.slice(0, 24), description: String(f.description || '').slice(0, 72) })) }],
          },
        },
      }),
    });
    const d = await r.json();
    const wamid = d?.messages?.[0]?.id ? String(d.messages[0].id) : null;
    const err = wamid ? '' : (esSinWhatsApp(d) || 'error_envio');
    console.log('LISTA', etiqueta, '->', tel, wamid ? 'OK' : JSON.stringify(d).slice(0, 160));
    return { wamid, error: err };
  } catch (e) { console.log('error lista', String(e)); return { wamid: null, error: 'excepcion' }; }
}

async function avisarLista(tel: string, texto: string, boton: string, filas: { id: string; title: string; description?: string }[], opciones: { correo?: string; asunto?: string; html?: string; ref?: string; etiqueta: string }): Promise<string> {
  if (tel && await ventanaAbierta(tel)) {
    const e = await enviarLista(tel, texto, boton, filas, opciones.etiqueta);
    if (e.wamid) { await registrarSaliente(e.wamid, tel, 'lista', opciones.ref || '', texto); return 'lista'; }
  }
  return await avisar(tel, { texto, correo: opciones.correo, asunto: opciones.asunto, html: opciones.html, ref: opciones.ref, etiqueta: opciones.etiqueta });
}

/* Próximas entregas: los días ya programados (1 semana) con los puntos que abren ese día */
async function proximasEntregas(): Promise<{ fecha: string; lugar: string; desde: string; hasta: string }[]> {
  /* REGLA: no se agenda con menos de 24 h. Reagendar para mañana no se ofrece:
     se muestra desde pasado mañana en adelante (miércoles o sábado). */
  /* Se pregunta a la base qué bloques están libres: respeta las 24 h, la
     ruta (un lugar por bloque, el primero que llegó manda) y que el bloque
     no esté lleno. Si la función no respondiera, se cae al cálculo simple. */
  const { data: bloques, error: errBloques } = await supabase.rpc('bloques_disponibles', { p_dias: 21 });
  if (!errBloques && Array.isArray(bloques) && bloques.length) {
    const out = (bloques as Record<string, unknown>[])
      .filter(b => Number(b.libres || 0) > 0)
      .map(b => ({
        fecha: String(b.fecha),
        lugar: String(b.lugar),
        desde: String(b.desde || '').slice(0, 5),
        hasta: String(b.hasta || '').slice(0, 5),
      }));
    if (out.length) return out.slice(0, 10);
  }

  const hoy = sumarDias(fechaSV(), 2);
  const limite = sumarDias(hoy, 8);
  const { data: dias } = await supabase.from('entregas_dias').select('fecha')
    .gte('fecha', hoy).lte('fecha', limite).order('fecha', { ascending: true });
  const { data: lugares } = await supabase.from('lugares_entrega')
    .select('nombre, dia, hora_desde, hora_hasta, activo').eq('activo', true);
  const out: { fecha: string; lugar: string; desde: string; hasta: string }[] = [];
  for (const d of (dias || [])) {
    const dia = diaDe(String(d.fecha));
    for (const l of (lugares || [])) {
      if (sinAcentos(l.dia) !== dia) continue;
      out.push({ fecha: String(d.fecha), lugar: String(l.nombre || 'Punto'), desde: String(l.hora_desde || '').slice(0, 5), hasta: String(l.hora_hasta || '').slice(0, 5) });
    }
  }
  return out.slice(0, 10);
}

function horasDe(desde: string, hasta: string): string[] {
  const a = (desde || '09:00').split(':').map(Number);
  const b = (hasta || '11:00').split(':').map(Number);
  const out: string[] = [];
  let m = (a[0] || 9) * 60 + (a[1] || 0);
  const fin = (b[0] || 11) * 60 + (b[1] || 0);
  while (m < fin && out.length < 10) {
    out.push(String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'));
    m += 30;
  }
  return out;
}

/* ¿La clienta había confirmado su entrega? (queda escrito en el paquete como "✅ CONF") */
async function yaConfirmo(reference: string): Promise<boolean> {
  try {
    const { data } = await supabase.from('despachos').select('notas').eq('order_reference', reference).limit(1);
    const notas = String((data && data[0] && data[0].notas) || '');
    return /✅\s*CONF|CONF\s+\d/i.test(notas);
  } catch (_e) { return false; }
}

/* ── Mensajes del mapa ── */
function msjNoShow(nombre: string, punto: string, intento: number, tope: number, confirmo = true): string {
  const ultima = intento >= tope;
  const cabeza = confirmo
    ? '¡Hola ' + nombre + '! 👋 Te esperamos hoy en ' + punto + ' y no te vimos 😔'
    : '¡Hola ' + nombre + '! 👋 No nos confirmaste para hoy en ' + punto + ', así que no salimos con tu pedido 😔';
  return cabeza + '\n\n'
    + '¿Qué querés hacer con tu pedido?'
    + (ultima ? '\n\nOjo: esta es la *última oportunidad* — si no lo retirás, se cancela.' : '\n\nPodés reagendarlo *sin costo* una vez.');
}

/* 5 motivos, en texto corto: WhatsApp corta el título a 24 caracteres
   y la descripción a 72. Si son muchos, la lista se ve incompleta. */
const MOTIVOS = [
  { t: 'Ya no lo quiero',       d: 'Cambié de opinión' },
  { t: 'Talla o color',         d: 'No era lo que esperaba' },
  { t: 'No me alcanza',         d: 'Por ahora no puedo pagarlo' },
  { t: 'Lo compré en otro lado', d: 'Ya lo conseguí en otra tienda' },
  { t: 'No puedo ir',           d: 'No tengo cómo llegar al punto' },
];

const filasMotivos = () => MOTIVOS.map((m, i) => ({ id: 'M|' + i, title: m.t, description: m.d }));

/* ── Cancelación (con o sin respuesta) ── */
async function cerrarNoShow(reference: string, inc: any, motivoCliente: string, quien: string) {
  const { data: o } = await supabase.from('orders')
    .select('reference, customer_name, customer_phone, customer_email, total, payment_status, payment_method, status')
    .eq('reference', reference).maybeSingle();
  if (!o) return null;

  const ps = String(o.payment_status || '').toLowerCase();
  const pagado = ['pagado', 'aprobado', 'completado'].includes(ps);
  const esTarjeta = /tarjeta|wompi|card|visa|master/.test(String(o.payment_method || '').toLowerCase()) || pagado;
  const nombre = primerNombre(o.customer_name);
  const ahora = new Date().toISOString();

  const cfg = async (k: string, def: string) => {
    const { data } = await supabase.from('config_operativa').select('valor').eq('clave', k).maybeSingle();
    return String(data?.valor || def);
  };
  const pctRet = Math.max(0, Math.min(100, Number(await cfg('noshow_retencion_pct', '10')) || 0));

  const esPrueba = !!(inc && inc.es_prueba);
  await notaDespacho(reference, (esPrueba ? '🧪 PRUEBA · ' : '') + '❌ Cancelado · motivo: ' + (motivoCliente || 'sin motivo') + ' · por ' + quien);
  if (!esPrueba) {
    await supabase.rpc('cerrar_pedido_sin_venta', { p_ref: reference, p_motivo: 'cancelado' });
    /* Al cancelar se libera el turno y, si ese pedido era el dueño del bloque,
       el bloque queda libre para que otra clienta pueda agendar ese día. */
    try {
      await supabase.from('turnos_reservas').delete().eq('reference', reference);
      await supabase.from('bloques_dia').delete().eq('reference', reference);
    } catch (_e) { /* no bloquea la cancelación */ }
  } else {
    /* Prueba: se marca cancelado para ver los mensajes, pero el stock NO se toca
       (así se puede anular y el pedido vuelve tal cual estaba). */
    await supabase.from('orders').update({ status: 'cancelado', updated_at: ahora }).eq('reference', reference);
    await notaDespacho(reference, '🧪 PRUEBA · el stock no se movió');
  }
  try {
    await supabase.from('pedido_estado_historial').insert({
      order_reference: reference, status: 'cancelado', payment_status: o.payment_status || null, changed_at: ahora,
    });
  } catch (_e) { /* el trigger ya lo escribe */ }

  const bruto = Math.round(Number(o.total || 0) * 100) / 100;
  const retenido = Math.round(bruto * pctRet) / 100;
  const neto = Math.round((bruto - retenido) * 100) / 100;
  let reembolso: any = null;

  if (esTarjeta && bruto > 0) {
    const { data: rb } = await supabase.from('reembolsos').insert({
      order_reference: reference, incidencia_id: inc ? inc.id : null,
      customer_name: o.customer_name, customer_phone: o.customer_phone,
      monto: neto, monto_bruto: bruto, retencion_pct: pctRet, retencion_monto: retenido,
      motivo: 'canceló por no show · ' + (motivoCliente || 'sin motivo') + ' · se retiene ' + pctRet + '% por gastos de administración',
      metodo: 'wompi', estado: 'pendiente_ejecucion',
      notas: 'Devolver $' + neto.toFixed(2) + ' de $' + bruto.toFixed(2) + ' en el panel de Wompi.',
    }).select('id').single();
    reembolso = { bruto, retenido, neto, id: rb?.id || null };
  }

  if (inc) {
    await supabase.from('incidencias_entrega').update({
      estado: esPrueba ? 'prueba_cancelada' : (esTarjeta ? 'reembolso_pendiente' : 'no_retirado'),
      motivo_cliente: motivoCliente || null,
      resuelto_en: ahora,
      respuesta_cliente: quien,
      reembolso_monto: esTarjeta ? neto : null,
      datos: Object.assign({}, inc.datos || {}, { cerrado_por: quien }),
    }).eq('id', inc.id);
  }

  /* MCF — mensaje final */
  const lamentamos = 'Lamentamos escuchar eso 💛 Ojalá nos vuelvas a visitar pronto.';
  let texto = lamentamos + '\n\nTu pedido *' + reference + '* quedó *cancelado*.\n'
    + 'La pieza vuelve a la tienda y tu motivo quedó guardado.';
  if (esTarjeta && reembolso) {
    texto = lamentamos + '\n\nTu pedido *' + reference + '* quedó *cancelado*.\n\n'
      + 'Pagaste: *$' + bruto.toFixed(2) + '*\n'
      + 'Se retiene el ' + pctRet + '% por gastos de administración: *$' + retenido.toFixed(2) + '*\n'
      + 'Te devolvemos: *$' + neto.toFixed(2) + '* a la misma tarjeta.\n\n'
      + 'La pieza vuelve a la tienda. Te aviso por acá en cuanto la devolución esté lista 💛';
  } else if (!esTarjeta) {
    texto = lamentamos + '\n\nTu pedido *' + reference + '* quedó *cancelado*.\n\n'
      + 'Pagabas en efectivo, así que no hay cobro ni devolución: no pagaste nada.\n'
      + 'La pieza vuelve a la tienda 💛';
  }
  await avisar(o.customer_phone || '', {
    texto, correo: o.customer_email || undefined,
    asunto: 'Tu pedido ' + reference + ' fue cancelado',
    html: htmlSimple('Pedido cancelado', texto), ref: reference, etiqueta: 'MCF',
  });

  /* Aviso a Cindy */
  let aviso = '❌ *Pedido cancelado* (no show): ' + o.customer_name + ' · ' + o.customer_phone
    + '\nPedido ' + reference + ' · $' + bruto.toFixed(2)
    + '\nMotivo: *' + (motivoCliente || 'no respondió') + '*'
    + '\nCerrado por: ' + quien;
  if (reembolso) {
    aviso += '\n\n💸 *Devolución a preparar en Wompi*\nPagó: $' + reembolso.bruto.toFixed(2)
      + '\nRetenés (' + pctRet + '%): $' + reembolso.retenido.toFixed(2)
      + '\nLe devolvés: *$' + reembolso.neto.toFixed(2) + '*';
  } else {
    aviso += '\n\n💵 Era efectivo: no hay devolución. El stock volvió.';
  }
  await avisarTG(aviso);


  return { bruto, retenido, neto, reembolso, esTarjeta };
}

/* ── 1) MARCAR: se manda el MNS con las dos opciones ── */
async function marcarNoShow(reference: string, motivoManual = '', esPrueba = false) {
  const { data: o } = await supabase.from('orders')
    .select('reference, customer_name, customer_phone, customer_email, items, total, payment_status, payment_method, delivery_point, status, no_show')
    .eq('reference', reference).maybeSingle();
  if (!o) return json({ ok: false, error: 'pedido no encontrado' }, 404);
  if (['entregado', 'cancelado', 'vencido', 'no-retirado'].includes(String(o.status))) {
    return json({ ok: false, error: 'ese pedido ya está cerrado (' + o.status + ')' }, 400);
  }

  const punto = String(o.delivery_point || 'el punto de entrega').replace(/^\w+\s—\s/, '');
  const nombre = primerNombre(o.customer_name);
  const intento = Number(o.no_show || 0) + 1;
  const ahora = new Date().toISOString();

  const cfg = async (k: string, def: string) => {
    const { data } = await supabase.from('config_operativa').select('valor').eq('clave', k).maybeSingle();
    return String(data?.valor || def);
  };
  const tope = Math.max(1, Number(await cfg('noshow_max_agendamientos', '2')) || 2);

  await supabase.from('orders').update({
    no_show: intento, no_show_at: ahora, no_show_motivo: motivoManual || 'no retiró',
  }).eq('reference', reference);

  await supabase.from('despachos')
    .update({ estado_logistico: 'no-show', updated_at: ahora })
    .eq('order_reference', reference).not('estado_logistico', 'in', '("entregado","cancelado")');

  const { data: inc } = await supabase.from('incidencias_entrega').insert({
    order_reference: reference,
    customer_name: o.customer_name, customer_phone: o.customer_phone,
    tipo: 'no_show',
    motivo: 'no se presentó · intento ' + intento,
    detalle: (esPrueba ? '🧪 PRUEBA · ' : '') + 'Marcado al cerrar el punto el ' + sello(),
    estado: 'esperando_cliente',
    opciones_probadas: JSON.stringify(['MNS enviado']),
    intento, datos: {}, es_prueba: esPrueba,
  }).select('id').single();

  /* Cerrar avisos anteriores que hayan quedado abiertos */
  if (inc) {
    await supabase.from('incidencias_entrega').update({ estado: 'reemplazado', resuelto_en: ahora })
      .eq('order_reference', reference).eq('tipo', 'no_show').eq('estado', 'esperando_cliente')
      .neq('id', inc.id);
  }

  await notaDespacho(reference, (esPrueba ? '🧪 ' : '') + '🚫 No show · intento ' + intento + ' · se le envió el mensaje con las opciones');

  const confirmo = await yaConfirmo(reference);
  const texto = msjNoShow(nombre, punto, intento, tope, confirmo);
  const via = await avisarConBotones(o.customer_phone || '', texto, [
    { id: 'REAG', titulo: 'Reagendar' },
    { id: 'CANCEL', titulo: 'Cancelar mi pedido' },
  ], {
    correo: o.customer_email || undefined,
    asunto: 'No te vimos hoy — tu pedido BARATUSS',
    html: htmlSimple('No te vimos hoy 👋', texto), ref: reference, etiqueta: 'MNS',
    plantilla: 'no_show_entrega_botones_v1', params: [nombre, punto],
  });

  const aviso = '🚫 *No vino* (intento ' + intento + '/' + tope + '): ' + o.customer_name + ' · ' + o.customer_phone
    + '\nPedido ' + reference + ' · $' + Number(o.total || 0).toFixed(2)
    + '\nSe le mandó el mensaje por ' + via + '.'
    + (intento >= tope ? '\n\n⚠️ Es la *última*: si no responde en 48 h se cancela solo.' : '');
  await avisarTG(aviso);


  return json({ ok: true, incidencia_id: inc?.id || null, via, intento, tope, cancelado: false, reembolso: null });
}

/* ── 2) LA CLIENTA RESPONDE: reagendar o cancelar ── */
async function opcionNoShow(incidencia_id: number, opcion: string, textoLibre = '') {
  const { data: inc } = await supabase.from('incidencias_entrega').select('*').eq('id', incidencia_id).maybeSingle();
  if (!inc) return json({ ok: false, error: 'caso no encontrado' }, 404);
  const { data: o } = await supabase.from('orders').select('*').eq('reference', inc.order_reference).maybeSingle();
  if (!o) return json({ ok: false, error: 'pedido no encontrado' }, 404);

  const nombre = primerNombre(o.customer_name);
  const tel = o.customer_phone || '';
  const op = String(opcion || '').trim();
  const txt = sinAcentos(textoLibre || opcion || '');
  const estado = String(inc.estado || '');
  const datos = Object.assign({}, inc.datos || {});
  const intento = Number(inc.intento || o.no_show || 1);
  const tope = Math.max(1, Number((await supabase.from('config_operativa').select('valor').eq('clave', 'noshow_max_agendamientos').maybeSingle()).data?.valor || 2));

  const esReagendar = op === 'REAG' || /^1$/.test(op) || /reagend|proximo punto|guard/.test(txt);
  const esCancelar = op === 'CANCEL' || /^2$/.test(op) || (/cancel|ya no|devolu/.test(txt) && !/^no$/.test(txt));

  /* ── paso 1: el menú ── */
  if (estado === 'esperando_cliente' || estado === 'abierta') {
    if (esReagendar) {
      await notaDespacho(o.reference, '📅 Eligió reagendar');
      const opciones = await proximasEntregas();
      if (!opciones.length) {
        await avisar(tel, {
          texto: '¡Claro que sí! 💛 Dame un momento y te escribo con las fechas disponibles.',
          correo: o.customer_email || undefined, asunto: 'Reagendamos tu pedido', ref: o.reference, etiqueta: 'MRAC-SIN-FECHAS',
        });
        await supabase.from('incidencias_entrega').update({ estado: 'esperando_cindy' }).eq('id', inc.id);

        return json({ ok: true, paso: 'sin_fechas' });
      }
      await supabase.from('incidencias_entrega').update({ estado: 'eligiendo_fecha', datos }).eq('id', inc.id);
      await avisarLista(tel, 'Podés reagendar para las siguientes fechas 👇\n*Si ya la pagaste, no pagás nada de nuevo.*',
        'Ver fechas', opciones.map(x => ({
          id: 'F|' + x.fecha + '|' + x.lugar,
          title: fechaLarga(x.fecha) + ' · ' + x.lugar,
          description: x.desde + ' a ' + x.hasta,
        })), { correo: o.customer_email || undefined, asunto: 'Elegí tu nueva entrega', ref: o.reference, etiqueta: 'MRAC' });
      return json({ ok: true, paso: 'eligiendo_fecha' });
    }

    if (esCancelar) {
      await notaDespacho(o.reference, '❌ Quiso cancelar el pedido');
      await supabase.from('incidencias_entrega').update({ estado: 'motivo_cancelacion', datos }).eq('id', inc.id);
      await avisarLista(tel, 'Lamentamos que quieras cancelar tu pedido 😔\n\n*Dejanos conocer el motivo de tu cancelación:*',
        'Ver motivos', filasMotivos(),
        { correo: o.customer_email || undefined, asunto: '¿Nos contás por qué?', ref: o.reference, etiqueta: 'MCCA' });
      return json({ ok: true, paso: 'motivo_cancelacion' });
    }
    /* No entendimos: se le repite el menú con los dos botones */
    const punto = String(o.delivery_point || 'tu punto de entrega').replace(/^\w+\s—\s/, '');
    await avisarConBotones(tel, msjNoShow(nombre, punto, intento, 2, await yaConfirmo(o.reference)), [
      { id: 'REAG', titulo: 'Reagendar' },
      { id: 'CANCEL', titulo: 'Cancelar mi pedido' },
    ], { correo: o.customer_email || undefined, asunto: '¿Qué hacemos con tu pedido?', ref: o.reference, etiqueta: 'MNS-REPITE' });
    return json({ ok: true, paso: 'menu_otra_vez' });
  }

  /* Se puede arrepentir en cualquier paso: si estando en fechas/horas dice cancelar, se cambia */
  if (esCancelar && (estado === 'eligiendo_fecha' || estado === 'eligiendo_hora')) {
    await supabase.from('incidencias_entrega').update({ estado: 'motivo_cancelacion', datos }).eq('id', inc.id);
    await avisarLista(tel, 'Lamentamos que quieras cancelar tu pedido 😔\n\n*Dejanos conocer el motivo de tu cancelación:*',
      'Ver motivos', filasMotivos(),
      { correo: o.customer_email || undefined, asunto: '¿Nos contás por qué?', ref: o.reference, etiqueta: 'MCCA' });
    return json({ ok: true, paso: 'motivo_cancelacion' });
  }

  /* ── paso 2a: eligió fecha y lugar ── */
  if (estado === 'eligiendo_fecha') {
    if (!op.startsWith('F|')) {
      const otraVez = await proximasEntregas();
      if (!otraVez.length) {
        await avisar(tel, {
          texto: '¡Claro que sí! 💛 Dame un momento y te escribo con las fechas disponibles.',
          correo: o.customer_email || undefined, asunto: 'Reagendamos tu pedido', ref: o.reference, etiqueta: 'MRAC-SIN-FECHAS',
        });
        await supabase.from('incidencias_entrega').update({ estado: 'esperando_cindy' }).eq('id', inc.id);
        await avisarTG('📅 *Reagendar sin fechas cargadas*: ' + o.customer_name + ' · ' + o.reference + '\nNo hay días en el calendario. Escribile vos 💛');
        return json({ ok: true, paso: 'sin_fechas' });
      }
      await avisarLista(tel, 'Elegí una de estas fechas, tocando la opción 👇',
        'Ver fechas', otraVez.map(x => ({
          id: 'F|' + x.fecha + '|' + x.lugar,
          title: fechaLarga(x.fecha) + ' · ' + x.lugar,
          description: x.desde + ' a ' + x.hasta,
        })), { correo: o.customer_email || undefined, asunto: 'Elegí tu nueva entrega', ref: o.reference, etiqueta: 'MRAC-REPITE' });
      return json({ ok: true, paso: 'eligiendo_fecha_otra_vez' });
    }
    const [, fecha, lugar] = op.split('|');
    const opciones = await proximasEntregas();
    const elegido = opciones.find(x => x.fecha === fecha && x.lugar === lugar);
    if (!elegido) {
      const deNuevo = await proximasEntregas();
      await avisarLista(tel, 'Esa fecha ya no está disponible 🙏 Estas son las que quedan:',
        'Ver fechas', deNuevo.map(x => ({
          id: 'F|' + x.fecha + '|' + x.lugar,
          title: fechaLarga(x.fecha) + ' · ' + x.lugar,
          description: x.desde + ' a ' + x.hasta,
        })), { correo: o.customer_email || undefined, asunto: 'Elegí tu nueva entrega', ref: o.reference, etiqueta: 'MRAC-OTRA-VEZ' });
      return json({ ok: true, paso: 'eligiendo_fecha_otra_vez' });
    }
    const horas = horasDe(elegido.desde, elegido.hasta);
    datos.fecha = fecha; datos.lugar = lugar; datos.desde = elegido.desde; datos.hasta = elegido.hasta;
    await notaDespacho(o.reference, '🗓 Eligió ' + fechaLarga(fecha) + ' · ' + lugar);
    await supabase.from('incidencias_entrega').update({ estado: 'eligiendo_hora', datos }).eq('id', inc.id);
    await avisarLista(tel, '¡Perfecto! *' + fechaLarga(fecha) + ' en ' + lugar + '* 📍\n¿A qué hora te queda bien?',
      'Ver horas', horas.map(h => ({ id: 'H|' + h, title: h, description: '' })),
      { correo: o.customer_email || undefined, asunto: '¿A qué hora?', ref: o.reference, etiqueta: 'MRAC-HORA' });
    return json({ ok: true, paso: 'eligiendo_hora' });
  }

  /* ── paso 2b: eligió la hora → se reagenda de verdad ── */
  if (estado === 'eligiendo_hora') {
    const fecha = datos.fecha; const lugar = datos.lugar;
    const horasDeEseDia = (fecha && datos.desde && datos.hasta) ? horasDe(String(datos.desde), String(datos.hasta)) : [];

    const volverAHoras = async (texto: string) => {
      if (!fecha || !lugar || !horasDeEseDia.length) {
        const fechas = await proximasEntregas();
        await avisarLista(tel, 'Ups, se me perdió la fecha 🙏 Elegí de nuevo, por favor:',
          'Ver fechas', fechas.map(x => ({ id: 'F|' + x.fecha + '|' + x.lugar, title: fechaLarga(x.fecha) + ' · ' + x.lugar, description: x.desde + ' a ' + x.hasta })),
          { correo: o.customer_email || undefined, asunto: 'Elegí tu nueva entrega', ref: o.reference, etiqueta: 'MRAC-REPITE' });
        await supabase.from('incidencias_entrega').update({ estado: 'eligiendo_fecha', datos }).eq('id', inc.id);
        return json({ ok: true, paso: 'eligiendo_fecha_otra_vez' });
      }
      await avisarLista(tel, texto, 'Ver horas',
        horasDeEseDia.map(h => ({ id: 'H|' + h, title: h, description: '' })),
        { correo: o.customer_email || undefined, asunto: '¿A qué hora?', ref: o.reference, etiqueta: 'MRAC-HORA-REPITE' });
      return json({ ok: true, paso: 'eligiendo_hora_otra_vez' });
    };

    let hora = op.startsWith('H|') ? op.split('|')[1] : '';
    if (!hora) {
      /* Escribió la hora a mano: "10", "10:00", "10 am", "a las 9:30" */
      const m = /(\d{1,2})\s*[:.h]?\s*(\d{2})?\s*(am|pm|a\.m|p\.m)?/.exec(sinAcentos(textoLibre || opcion || ''));
      if (m) {
        let hh = Number(m[1]); const mm = m[2] ? Number(m[2]) : 0;
        const suf = String(m[3] || '').replace(/\./g, '');
        if (/pm/.test(suf) && hh < 12) hh += 12;
        if (/am/.test(suf) && hh === 12) hh = 0;
        const cand = String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
        if (horasDeEseDia.includes(cand)) hora = cand;
      }
    }
    if (!hora) return await volverAHoras('Tocá la hora que te queda bien 👇');
    if (horasDeEseDia.length && !horasDeEseDia.includes(hora)) {
      return await volverAHoras('Esa hora no está dentro del bloque 🙏 Elegí una de estas:');
    }
    const destino = diaDe(fecha) + ' — ' + lugar + ' (' + datos.desde + '–' + datos.hasta + ')';
    const ahora = new Date().toISOString();

    /* Se actualizan los campos SIN tocar notas y el historial se escribe aparte,
       para no borrar lo que ya tenía el paquete. */
    /* Se reserva el turno ANTES de mover nada: la ruta es una sola y la
       clienta anterior pudo haber tomado ese bloque. */
    const { data: tk } = await supabase.rpc('tomar_turno', {
      p_reference: o.reference,
      p_fecha: fecha,
      p_lugar: lugar,
      p_hora: hora,
      p_capacidad: 2,
    });
    if (tk && (tk as Record<string, unknown>).ok === false) {
      const ocupado = String((tk as Record<string, unknown>).motivo || '') === 'bloque_ocupado';
      const otras = await proximasEntregas();
      await avisarLista(tel,
        ocupado
          ? 'Uy, ese día la ruta ya quedó en otro punto 🙏 Elegí otra de estas:'
          : 'Ese horario se acaba de llenar 🙏 Elegí otra de estas:',
        'Ver fechas', otras.map(x => ({
          id: 'F|' + x.fecha + '|' + x.lugar,
          title: fechaLarga(x.fecha) + ' · ' + x.lugar,
          description: x.desde + ' a ' + x.hasta,
        })), { correo: o.customer_email || undefined, asunto: 'Elegí tu nueva entrega', ref: o.reference, etiqueta: 'MRAC-OCUPADO' });
      await supabase.from('incidencias_entrega').update({ estado: 'eligiendo_fecha', datos }).eq('id', inc.id);
      return json({ ok: true, paso: 'eligiendo_fecha_otra_vez' });
    }

    await supabase.from('despachos').update({
      fecha_programada: fecha, destino, estado_logistico: 'pendiente-preparacion',
      prioridad: true, reprogramado_de: 'no-show', updated_at: ahora,
    }).eq('order_reference', o.reference).not('estado_logistico', 'in', '("entregado","cancelado")');
    await notaDespacho(o.reference, '🔁 REAG-OK · ' + fechaLarga(fecha) + ' ' + hora + ' · ' + lugar);

    await supabase.from('orders').update({ delivery_point: destino, updated_at: ahora }).eq('reference', o.reference);

    await supabase.from('incidencias_entrega').update({
      estado: 'resuelto', opcion_cliente: 'reprogramar', respuesta_cliente: 'reagenda',
      reagendado_a: fecha, reagendado_hora: hora, resuelto_en: ahora,
      datos: Object.assign({}, datos, { hora }),
    }).eq('id', inc.id);

    const texto = '¡Listo, ' + nombre + '! ✅ Te esperamos el *' + fechaLarga(fecha) + '* a las *' + hora
      + '* en *' + lugar + '*.\n\nTe vuelvo a avisar el día antes y 2 horas antes. Si necesitás cambiarlo, escribime 💛';
    await avisar(tel, {
      texto, correo: o.customer_email || undefined, asunto: 'Tu nueva entrega BARATUSS',
      html: htmlSimple('Ya quedó reagendado ✅', texto), ref: o.reference, etiqueta: 'REAG-OK',
    });

    await avisarTG('🔁 *Reagendó*: ' + o.customer_name + ' · ' + o.reference
      + '\n' + fechaLarga(fecha) + ' ' + hora + ' · ' + lugar + '\nVolvió al flujo normal ✅');


    return json({ ok: true, paso: 'reagendado', fecha, hora, lugar });
  }

  /* ── paso 2c: motivo de la cancelación ── */
  if (estado === 'motivo_cancelacion') {
    /* Si vuelve a tocar el botón (o escribe "cancelar"), se le muestra la lista otra vez
       en vez de tomar la palabra como si fuera el motivo. */
    if (esCancelar || op === 'CANCEL') {
      await avisarLista(tel, 'Estos son los motivos, tocá el que se parezca más a tu caso 👇',
        'Ver motivos', filasMotivos(),
        { correo: o.customer_email || undefined, asunto: '¿Por qué cancelás?', ref: o.reference, etiqueta: 'MCCA-OTRA-VEZ' });
      return json({ ok: true, paso: 'motivo_cancelacion' });
    }
    if (/^(si|sí|no|ok|dale)$/.test(txt)) {
      await avisarLista(tel, 'Contame primero el motivo, por favor 👇',
        'Ver motivos', filasMotivos(),
        { correo: o.customer_email || undefined, asunto: '¿Por qué cancelás?', ref: o.reference, etiqueta: 'MCCA-REPITE' });
      return json({ ok: true, paso: 'motivo_cancelacion' });
    }
    let motivo = '';
    if (op.startsWith('M|')) {
      const i = Number(op.split('|')[1]);
      motivo = MOTIVOS[i] ? MOTIVOS[i].t : 'Otro';
    } else {
      motivo = String(textoLibre || opcion || '').slice(0, 160) || 'Otro';
    }
    datos.motivo = motivo;
    await notaDespacho(o.reference, '📝 Motivo de la cancelación: ' + motivo);
    await supabase.from('incidencias_entrega').update({
      estado: 'confirmar_cancelacion', motivo_cliente: motivo, datos,
    }).eq('id', inc.id);
    const texto = 'Gracias por contarnos 🙏\nMotivo: *' + motivo + '*\n\n'
      + '¿Seguro que deseas cancelar el pedido *' + o.reference + '*?';
    await avisarConBotones(tel, texto, [
      { id: 'SI', titulo: 'Sí, cancelar' },
      { id: 'NO', titulo: 'No, lo dejo' },
    ], { correo: o.customer_email || undefined, asunto: 'Confirmá la cancelación', ref: o.reference, etiqueta: 'MCCA-CONFIRMA' });
    return json({ ok: true, paso: 'confirmar_cancelacion', motivo });
  }

  /* ── paso 2d: confirma sí o no ── */
  if (estado === 'confirmar_cancelacion') {
    const diceSi = op === 'SI' || /^(si|sí|confirmo|dale|ok)$/.test(txt);
    const diceNo = op === 'NO' || /^(no|cancelar la cancelacion|mejor no|lo dejo)$/.test(txt);
    if (diceNo) {
      await notaDespacho(o.reference, '↩️ Se arrepintió: no canceló');
      await supabase.from('incidencias_entrega').update({ estado: 'esperando_cliente', datos }).eq('id', inc.id);
      await avisarConBotones(tel, '¡Está bien! 💛 No cancelamos nada, tu pedido sigue en pie.\n\n¿Qué querés hacer?', [
        { id: 'REAG', titulo: 'Reagendar' },
        { id: 'CANCEL', titulo: 'Cancelar mi pedido' },
      ], {
        correo: o.customer_email || undefined, asunto: 'Tu pedido sigue en pie', ref: o.reference, etiqueta: 'MNS-OTRA-VEZ',
      });
      return json({ ok: true, paso: 'no_cancela' });
    }
    if (!diceSi) {
      await avisarConBotones(tel, 'Perdoná, no te entendí 😅 ¿Cancelamos el pedido *' + o.reference + '*?', [
        { id: 'SI', titulo: 'Sí, cancelar' },
        { id: 'NO', titulo: 'No, lo dejo' },
      ], { correo: o.customer_email || undefined, asunto: 'Confirmá la cancelación', ref: o.reference, etiqueta: 'MCCA-CONFIRMA-REPITE' });
      return json({ ok: true, paso: 'confirmar_cancelacion_otra_vez' });
    }
    const r = await cerrarNoShow(o.reference, inc, datos.motivo || 'por la clienta', 'clienta');
    return json({ ok: true, paso: 'cancelado', reembolso: r ? r.reembolso : null, pagado: r ? r.esTarjeta : false });
  }

  /* ── esperando a Cindy: la clienta escribió y el caso está en manos de ella ── */
  if (estado === 'esperando_cindy') {
    const ultimo = String(datos.aviso_espera_en || '');
    const horas = ultimo ? (Date.now() - new Date(ultimo).getTime()) / 3600000 : 999;
    if (horas >= 12) {
      await avisar(tel, {
        texto: '¡Hola ' + nombre + '! 💛 Ya le avisé a Cindy, ella te escribe personalmente en un rato para resolverlo.',
        correo: o.customer_email || undefined, asunto: 'Ya le avisé a Cindy', ref: o.reference, etiqueta: 'ESPERA-CINDY',
      });
      await supabase.from('incidencias_entrega').update({ datos: Object.assign({}, datos, { aviso_espera_en: new Date().toISOString() }) }).eq('id', inc.id);
      await avisarTG('💬 ' + o.customer_name + ' (' + tel + ') escribió por el pedido ' + o.reference + '\nEstá esperando que le escribas 💛');
    }
    return json({ ok: true, paso: 'esperando_cindy' });
  }

  return json({ ok: false, error: 'ese caso ya está cerrado (' + estado + ')' }, 400);
}

// ¿La llamada es interna (cron / otro servicio)? Se acepta la clave del servicio o
// cualquier token con privilegios de servicio (se comprueba leyendo una tabla con RLS).
/* Solo un ADMINISTRADOR logueado puede marcar no-shows (o la clave de servicio). */
async function esAdmin(req: Request): Promise<boolean> {
  try {
    const auth = String(req.headers.get('Authorization') || '').trim();
    const key = String(req.headers.get('apikey') || '').trim();
    const tok = (auth.slice(0, 7).toLowerCase() === 'bearer ' ? auth.slice(7) : auth).trim() || key;
    if (!tok) return false;
    if (SERVICE_KEY && tok === SERVICE_KEY) return true;
    /* ¿Es la clave de servicio? Se comprueba de verdad: solo ella puede listar usuarios. */
    try {
      const ra = await fetch(SUPABASE_URL + '/auth/v1/admin/users?per_page=1', {
        headers: { apikey: SERVICE_KEY, Authorization: 'Bearer ' + tok },
      });
      if (ra.ok) return true;
    } catch (_e) { /* sigue con la validación de administrador */ }
    const ru = await fetch(SUPABASE_URL + '/auth/v1/user', { headers: { apikey: SERVICE_KEY, Authorization: 'Bearer ' + tok } });
    if (!ru.ok) return false;
    const u = await ru.json().catch(() => null);
    if (!u || !u.id) return false;
    const rp = await fetch(SUPABASE_URL + '/rest/v1/profiles?id=eq.' + u.id + '&select=is_admin&limit=1', {
      headers: { apikey: SERVICE_KEY, Authorization: 'Bearer ' + SERVICE_KEY },
    });
    const filas = await rp.json().catch(() => []);
    return Array.isArray(filas) && filas.length > 0 && filas[0].is_admin === true;
  } catch (_e) { return false; }
}

async function esLlamadaInterna(req: Request): Promise<boolean> {
  const auth = String(req.headers.get('Authorization') || '').trim();
  const key = String(req.headers.get('apikey') || '').trim();
  const tok = auth.replace(/^Bearer\s+/i, '') || key;
  if (!tok) return false;
  if (SERVICE_KEY && (tok === SERVICE_KEY || auth.includes(SERVICE_KEY))) return true;
  try {
    const r = await fetch(SUPABASE_URL + '/rest/v1/wa_telefonos?select=telefono&limit=1', {
      headers: { apikey: tok, Authorization: 'Bearer ' + tok },
    });
    return r.ok;
  } catch (_e) { return false; }
}

/* ¿Quién llama? Devuelve el id de la cuenta dueña del token de sesión. */
async function usuarioDeSesion(req: Request): Promise<string> {
  try {
    const auth = String(req.headers.get('Authorization') || '').trim();
    const tok = auth.replace(/^Bearer\s+/i, '');
    if (!tok || tok === SERVICE_KEY) return '';
    const r = await fetch(SUPABASE_URL + '/auth/v1/user', { headers: { apikey: SERVICE_KEY, Authorization: 'Bearer ' + tok } });
    if (!r.ok) return '';
    const u = (await r.json().catch(() => null)) as Record<string, unknown> | null;
    return u && u.id ? String(u.id) : '';
  } catch (_e) { return ''; }
}

// ========================================================================
serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const body = await req.json().catch(() => ({}));
    const accion = String(body.accion || 'revisar');

    // Acciones automáticas: solo con la clave del servicio (las llama el cron)
    if (accion === 'revisar') {
      if (!(await esLlamadaInterna(req))) return json({ ok: false, error: 'no autorizado' }, 401);
      return json(await revisar());
    }

    if (accion === 'noshow') {
      if (!(await esAdmin(req))) return json({ ok: false, error: 'solo un administrador puede marcar no show' }, 401);
      if (!body.reference) return json({ ok: false, error: 'falta reference' }, 400);
      return await marcarNoShow(String(body.reference), String(body.motivo || ''), body.prueba === true);
    }
    /* Reenviar SOLO el mensaje de no show (sin sumar otro intento ni tocar el
       pedido): sirve para reenviarlo cuando la plantilla recién se aprueba. */
    if (accion === 'noshow_reenviar') {
      if (!(await esAdmin(req))) return json({ ok: false, error: 'solo un administrador' }, 401);
      const ref = String(body.reference || '');
      if (!ref) return json({ ok: false, error: 'falta reference' }, 400);
      const { data: o } = await supabase.from('orders')
        .select('reference, customer_name, customer_phone, customer_email, delivery_point, no_show')
        .eq('reference', ref).maybeSingle();
      if (!o) return json({ ok: false, error: 'pedido no encontrado' }, 404);
      const punto = String(o.delivery_point || 'el punto de entrega').replace(/^\w+\s—\s/, '');
      const nombre = primerNombre(o.customer_name);
      const intento = Math.max(1, Number(o.no_show || 1));
      const tope = Math.max(1, Number((await supabase.from('config_operativa').select('valor').eq('clave', 'noshow_max_agendamientos').maybeSingle()).data?.valor || 2));
      const texto = msjNoShow(nombre, punto, intento, tope, await yaConfirmo(ref));
      const via = await avisarConBotones(o.customer_phone || '', texto, [
        { id: 'REAG', titulo: 'Reagendar' },
        { id: 'CANCEL', titulo: 'Cancelar mi pedido' },
      ], {
        correo: o.customer_email || undefined,
        asunto: 'No te vimos hoy — tu pedido BARATUSS',
        html: htmlSimple('No te vimos hoy 👋', texto), ref, etiqueta: 'MNS-REENVIO',
        plantilla: 'no_show_entrega_botones_v1', params: [nombre, punto],
      });
      await notaDespacho(ref, '📤 Mensaje de no show reenviado por ' + via);
      return json({ ok: via !== 'no_enviado', via, reference: ref });
    }

    /* Anular una prueba: el pedido vuelve a como estaba y no queda nada sucio */
    if (accion === 'anular-prueba') {
      if (!(await esAdmin(req))) return json({ ok: false, error: 'solo un administrador' }, 401);
      const ref = String(body.reference || '');
      if (!ref) return json({ ok: false, error: 'falta reference' }, 400);
      const { data: casos } = await supabase.from('incidencias_entrega')
        .select('id, es_prueba').eq('order_reference', ref).eq('tipo', 'no_show');
      if (!(casos || []).some(c => c.es_prueba)) {
        return json({ ok: false, error: 'ese pedido no tiene un no-show de prueba' }, 400);
      }
      const ahora = new Date().toISOString();
      await supabase.from('incidencias_entrega').update({ estado: 'prueba_anulada', anulada_en: ahora, resuelto_en: ahora })
        .eq('order_reference', ref).eq('tipo', 'no_show').eq('es_prueba', true);
      await supabase.from('reembolsos').delete().eq('order_reference', ref).eq('estado', 'pendiente_ejecucion');
      await supabase.from('orders').update({ no_show: 0, no_show_at: null, no_show_motivo: null, status: String(body.status || 'listo'), updated_at: ahora }).eq('reference', ref);
      await supabase.from('despachos').update({ estado_logistico: String(body.despacho || 'preparado'), updated_at: ahora })
        .eq('order_reference', ref).in('estado_logistico', ['no-show', 'cancelado', 'pendiente-preparacion']);
      await notaDespacho(ref, '🧪 Prueba anulada · el pedido vuelve a como estaba');
      return json({ ok: true, reference: ref });
    }

    /* Cerrar el punto de una sola vez: el panel manda la lista de los que no llegaron */
    if (accion === 'noshow-lote') {
      if (!(await esAdmin(req))) return json({ ok: false, error: 'solo un administrador puede marcar no show' }, 401);
      const refs: string[] = Array.isArray(body.referencias) ? body.referencias.map((x: unknown) => String(x)) : [];
      if (!refs.length) return json({ ok: false, error: 'falta la lista de pedidos' }, 400);
      const resultados: any[] = [];
      for (const ref of refs.slice(0, 40)) {
        try {
          const resp = await marcarNoShow(ref, String(body.motivo || ''), body.prueba === true);
          const d = await resp.clone().json().catch(() => ({}));
          resultados.push({ reference: ref, ok: !!d.ok, intento: d.intento || null, cancelado: !!d.cancelado, error: d.error || null, reembolso: d.reembolso || null });
        } catch (e) {
          resultados.push({ reference: ref, ok: false, error: String(e).slice(0, 120) });
        }
      }
      return json({ ok: true, hechos: resultados.filter(r => r.ok).length, resultados });
    }
    if (accion === 'noshow_opcion') {
      if (!body.incidencia_id) return json({ ok: false, error: 'falta incidencia_id' }, 400);
      return await opcionNoShow(Number(body.incidencia_id), String(body.opcion || ''), String(body.texto || ''));
    }
    if (accion === 'guardar-intento') {
      const tel = normalizarTel(String(body.telefono || ''));
      if (!tel || tel.length < 11) return json({ ok: false, error: 'telefono invalido' }, 400);
      const { data: ya } = await supabase.from('carritos_abandonados').select('telefono, avisado_en').eq('telefono', tel).maybeSingle();
      if (ya && ya.avisado_en) return json({ ok: true, omitido: 'ya avisado' });   // nunca más de 1 mensaje
      await supabase.from('carritos_abandonados').upsert({
        telefono: tel, nombre: body.nombre || null, items: body.items || [],
        total: Number(body.total || 0), actualizado_en: new Date().toISOString(),
      });
      return json({ ok: true, guardado: tel });
    }
    // Correo genérico (interno): lo usan otras funciones para avisos/notas de crédito
    if (accion === 'enviar-correo') {
      if (!(await esLlamadaInterna(req))) return json({ ok: false, error: 'no autorizado' }, 401);
      const ok = await correo(String(body.destino || ''), String(body.asunto || 'BARATUSS'), String(body.html || ''));
      return json({ ok, via: ok ? 'correo' : 'no_enviado', errores: erroresCorreo });
    }
    if (accion === 'consultar-cliente') {
      const tel = normalizarTel(String(body.telefono || ''));
      const { data: ns } = await supabase.rpc('no_shows_cliente', { p_telefono: tel });
      const { data: wa } = await supabase.from('wa_telefonos').select('tiene_whatsapp, motivo').eq('telefono', tel).maybeSingle();
      return json({ ok: true, ...(ns || {}), whatsapp: wa || null });
    }

    /* 🔁 VOLVER A PAGAR un pedido que quedó esperando el pago con tarjeta.
       Lo usa el botón "Volver a pagar" de "Mis pedidos" (cuenta.html).
       Solo el DUEÑO del pedido, solo si es con tarjeta y sigue sin pagar.
       Devuelve un enlace NUEVO de Wompi para el mismo pedido (el webhook lo
       cierra igual, porque el identificador arranca con la misma referencia). */
    if (accion === 'reintentar-pago') {
      const ref = String(body.reference || '').trim();
      if (!ref) return json({ ok: false, error: 'falta reference' }, 400);

      // ¿Quién llama? La sesión de la cuenta (no el id que mande el navegador).
      const uid = await usuarioDeSesion(req);
      if (!uid) return json({ ok: false, error: 'iniciá sesión para pagar tu pedido' }, 401);

      const { data: o } = await supabase.from('orders')
        .select('reference, user_id, total, payment_method, payment_status, status, pago_expira_en, created_at')
        .eq('reference', ref).maybeSingle();
      if (!o) return json({ ok: false, error: 'pedido no encontrado' }, 404);
      if (String(o.user_id || '') !== uid) return json({ ok: false, error: 'ese pedido no es de tu cuenta' }, 403);

      const metodo = String(o.payment_method || '').toLowerCase();
      const ps = String(o.payment_status || '').toLowerCase();
      if (!/tarjeta|wompi|card/.test(metodo)) return json({ ok: false, error: 'este pedido no se paga con tarjeta' }, 400);
      if (/aprobado|pagado|completado/.test(ps)) return json({ ok: false, error: 'este pedido ya está pagado' }, 400);
      if (['cancelado', 'vencido', 'entregado', 'no-retirado'].includes(String(o.status || '').toLowerCase())) {
        return json({ ok: false, error: 'este pedido ya se cerró' }, 400);
      }
      if (o.pago_expira_en && new Date(o.pago_expira_en).getTime() < Date.now()) {
        return json({ ok: false, error: 'el plazo para pagar este pedido ya venció' }, 400);
      }

      const enlace = await enlaceWompi(ref, Number(o.total) || 0);
      if (!enlace) return json({ ok: false, error: 'no pudimos generar el enlace de pago' }, 500);
      return json({ ok: true, url: enlace, reference: ref });
    }

    return json({ ok: false, error: 'acción desconocida: ' + accion }, 400);
  } catch (e) {
    console.log('ERROR pagos-noshow', String(e));
    return json({ ok: false, error: String(e).slice(0, 200) }, 500);
  }
});
