// ========================================================================
// contingencia — CONTINGENCIAS DE ENTREGA (plan v1.2 aprobado por Cindy)
// 2026-09-18
//
// Acciones:
//   reportar        → abre la incidencia y avisa al cliente (Isabel / motorista / más tarde)
//   opcion_cliente  → registra qué eligió el cliente (reagendar | reembolso | mantener)
//   aprobar_nivel   → Cindy aprueba el nivel (1..5) y se genera el cupón
//   cancelar_enojo  → cancelación por enojo en efectivo: stock + disculpa + cupón 45% AUTOMÁTICO
//   reembolso_pagado→ Cindy ya pagó el reembolso (a mano en Wompi)
//   pedir_nivel     → reenvía a Cindy el menú de niveles por WhatsApp
//
// Reglas del negocio (NO cambiar sin autorización de Cindy):
//   · Escala: 1=10%/$5 · 2=20%/$8 · 3=30%/$12 · 4=45%/$15 · 5=sin compensación
//   · El cupón cubre SOLO producto (nunca el envío), un solo uso, 30 días, no acumulable
//   · Cindy aprueba SIEMPRE... excepto la cancelación por enojo, que ya es regla (45% automático)
// ========================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY  = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const WA_TOKEN     = Deno.env.get('WHATSAPP_TOKEN') ?? Deno.env.get('WA_TOKEN') ?? '';
const PHONE_ID     = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID') ?? Deno.env.get('WA_PHONE_ID') ?? '';
const TG_TOKEN     = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
const TG_CHAT      = Deno.env.get('TELEGRAM_CHAT_ID') ?? '';
const CINDY_WA     = '50376626575';   // WhatsApp de Cindy (avisos operativos)

const supabase = createClient(SUPABASE_URL, SERVICE_KEY);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// Escala aprobada por Cindy (18-sep-2026)
const NIVELES: Record<number, { pct: number; tope: number; nombre: string }> = {
  1: { pct: 10, tope: 5,  nombre: 'Leve' },
  2: { pct: 20, tope: 8,  nombre: 'Moderado' },
  3: { pct: 30, tope: 12, nombre: 'Grave' },
  4: { pct: 45, tope: 15, nombre: 'Muy grave' },
  5: { pct: 0,  tope: 0,  nombre: 'Sin compensación' },
};
const NIVEL_ENOJO = 4;   // cancelación por enojo = siempre el mayor (45%)

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

function tel8(t: string): string {
  return String(t || '').replace(/\D/g, '').slice(-8);
}

function primerNombre(n: string): string {
  return (String(n || 'cliente').trim().split(/\s+/)[0] || 'cliente');
}

async function ahoraSV(): Promise<Date> {
  return new Date(Date.now() - 6 * 3600000);   // hora de El Salvador
}

async function sello(): Promise<string> {
  const h = await ahoraSV();
  return h.toISOString().slice(0, 16).replace('T', ' ');
}

// ===== WhatsApp =====
async function enviarTexto(tel: string, texto: string, etiqueta = ''): Promise<string | null> {
  if (!WA_TOKEN || !PHONE_ID) return null;
  try {
    const r = await fetch(`https://graph.facebook.com/v21.0/${PHONE_ID}/messages`, {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + WA_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: String(tel).replace(/\D/g, ''),
        type: 'text',
        text: { preview_url: false, body: texto },
      }),
    });
    const d = await r.json();
    const wamid = d?.messages?.[0]?.id ? String(d.messages[0].id) : null;
    console.log('WA', etiqueta, wamid ? 'OK' : JSON.stringify(d).slice(0, 160));
    return wamid;
  } catch (e) {
    console.log('error WA', String(e));
    return null;
  }
}


/* Foto real de la pieza (link público de Storage). */
async function enviarImagen(tel: string, url: string, caption = ''): Promise<string | null> {
  if (!WA_TOKEN || !PHONE_ID || !url) return null;
  try {
    const r = await fetch(`https://graph.facebook.com/v21.0/${PHONE_ID}/messages`, {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + WA_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: String(tel).replace(/\D/g, ''),
        type: 'image',
        image: { link: url, caption: caption || undefined },
      }),
    });
    const d = await r.json();
    const wamid = d?.messages?.[0]?.id ? String(d.messages[0].id) : null;
    console.log('WA IMG', wamid ? 'OK' : JSON.stringify(d).slice(0, 160));
    return wamid;
  } catch (e) { console.log('error WA img', String(e)); return null; }
}

/* Botones para apretar (máx. 3, título ≤ 20 caracteres). */
async function enviarBotones(tel: string, texto: string, botones: { id: string; titulo: string }[], etiqueta = ''): Promise<string | null> {
  if (!WA_TOKEN || !PHONE_ID) return null;
  try {
    const r = await fetch(`https://graph.facebook.com/v21.0/${PHONE_ID}/messages`, {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + WA_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: String(tel).replace(/\D/g, ''),
        type: 'interactive',
        interactive: {
          type: 'button',
          body: { text: texto.slice(0, 1024) },
          action: {
            buttons: botones.slice(0, 3).map(x => ({
              type: 'reply',
              reply: { id: x.id, title: x.titulo.slice(0, 20) },
            })),
          },
        },
      }),
    });
    const d = await r.json();
    const wamid = d?.messages?.[0]?.id ? String(d.messages[0].id) : null;
    console.log('WA-botones', etiqueta, wamid ? 'OK' : JSON.stringify(d).slice(0, 200));
    return wamid;
  } catch (e) {
    console.log('error WA-botones', String(e));
    return null;
  }
}

async function registrarSaliente(wamid: string | null, tel: string, texto: string, ref = '') {
  if (!wamid) return;
  try {
    await supabase.from('wa_mensajes').insert({
      wa_message_id: wamid,
      telefono: String(tel).replace(/\D/g, ''),
      texto,
      tipo: 'text',
      direccion: 'saliente',
      order_reference: ref || null,
      atendido_por: 'contingencia',
    });
  } catch (_e) { /* silencioso */ }
}

// ¿El cliente escribió en las últimas 24 h? (si sí, se le puede escribir texto libre)
async function ventanaAbierta(tel: string): Promise<boolean> {
  try {
    const desde = new Date(Date.now() - 24 * 3600000).toISOString();
    const { data } = await supabase.from('wa_mensajes').select('id')
      .eq('telefono', String(tel).replace(/\D/g, ''))
      .eq('direccion', 'entrante')
      .gte('creado_en', desde).limit(1);
    return !!(data && data.length);
  } catch (_e) { return false; }
}

async function avisarTelegram(texto: string) {
  if (!TG_TOKEN || !TG_CHAT) return false;
  try {
    const r = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: TG_CHAT, text: texto, parse_mode: 'Markdown' }),
    });
    return r.ok;
  } catch (_e) { return false; }
}

// ===== Cupones =====
function nuevoCodigo(nivel: number): string {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // sin caracteres confusos
  let x = '';
  for (let i = 0; i < 4; i++) x += abc[Math.floor(Math.random() * abc.length)];
  return `BARATUSS-C${nivel}-` + x;
}

async function crearCupon(opts: {
  nivel: number; telefono: string; email?: string | null; origen: string;
  incidencia_id?: number | null; referencia?: string | null;
}) {
  const n = NIVELES[opts.nivel] ?? NIVELES[2];
  if (n.pct <= 0) return null;                     // nivel 5 = sin cupón
  const codigo = nuevoCodigo(opts.nivel);
  const { error } = await supabase.from('cupones').insert({
    codigo,
    tipo: 'porcentaje_producto',
    valor: n.pct,
    tope: n.tope,
    cliente_telefono: opts.telefono || null,
    cliente_email: opts.email || null,
    origen: opts.origen,
    incidencia_id: opts.incidencia_id ?? null,
    nivel: opts.nivel,
    aprobado_por: opts.origen === 'cancelacion_enojo' ? 'regla: enojo = 45%' : 'cindy',
    expira_en: new Date(Date.now() + 30 * 86400000).toISOString(),
  });
  if (error) { console.log('error cupon', error.message); return null; }
  return { codigo, pct: n.pct, tope: n.tope, referencia: opts.referencia ?? null };
}


/* Cupón de compensación cuando no hay stock (porcentaje libre + tope). */
async function crearCuponLibre(opts: { pct: number; tope: number; telefono: string; email?: string | null; origen: string; referencia?: string | null; incidencia_id?: number | null; }) {
  const codigo = 'STK' + Math.random().toString(36).slice(2, 8).toUpperCase();
  const { error } = await supabase.from('cupones').insert({
    codigo, tipo: 'porcentaje_producto', valor: opts.pct, tope: opts.tope,
    cliente_telefono: opts.telefono || null, cliente_email: opts.email || null,
    origen: opts.origen, incidencia_id: opts.incidencia_id ?? null,
    aprobado_por: 'regla: sin stock 35%',
    expira_en: new Date(Date.now() + 30 * 86400000).toISOString(),
  });
  if (error) { console.log('error cupon libre', error.message); return null; }
  return { codigo, pct: opts.pct, tope: opts.tope };
}


/* Disculpa cuando NO hay stock: tarjeta → devolución o cupón · efectivo → cancelar + cupón. */
async function enviarDisculpaSinStock(tel: string, nom: string, ref: string, incId: number, extra = '') {
  const ped = await datosPedido(ref);
  const monto = Number(ped?.total_original || ped?.total || 0);
  const esTarjeta = /tarjeta|card|link|pago/i.test(String(ped?.payment_method || '')) && !/efectivo/i.test(String(ped?.payment_method || ''));
  const msg = esTarjeta
    ? `${nom}, te debo una disculpa 💛\n\n`
      + `No tengo otra igual de esa pieza y no puedo reponerla a tiempo.${extra}\n\n`
      + `Elegí lo que te quede mejor:\n`
      + `💳 Te devuelvo los *$${monto.toFixed(2)}* a tu tarjeta (se acredita en 5 a 10 días hábiles)\n`
      + `🎟️ O te dejo un *crédito del 35%* (hasta *$5.00*) para tu próxima compra\n\n`
      + `Perdoná de verdad la molestia 🙏`
    : `${nom}, te debo una disculpa 💛\n\n`
      + `No tengo otra igual de esa pieza y no puedo reponerla a tiempo.${extra}\n\n`
      + `Tu pedido *${ref}* queda *cancelado* y no tenés que pagar nada — el pago era contra entrega.\n\n`
      + `Para compensarte te dejo un *cupón del 35%* (hasta *$5.00*) para tu próxima compra 🎁\n\n`
      + `Perdoná de verdad la molestia 🙏`;
  const w = (await ventanaAbierta(tel))
    ? (await enviarBotones(tel, msg, esTarjeta
      ? [{ id: 'cont_reembolso', titulo: '💳 A mi tarjeta' }, { id: 'cont_credito', titulo: '🎟️ Crédito 35%' }]
      : [{ id: 'cont_credito', titulo: '🎟️ Mi cupón 35%' }, { id: 'cont_nada', titulo: 'No, gracias' }],
      'CONTINGENCIA-SIN-STOCK') || await enviarTexto(tel, msg, 'CONTINGENCIA-SIN-STOCK-TXT'))
    : null;
  await registrarSaliente(w, tel, msg, ref);
  return { enviado: !!w, esTarjeta, monto };
}

// ========================================================================
// AUTORIZACIÓN (22-sep-2026) — para acciones que cambian pedidos
// Se valida que quien llama sea un ADMINISTRADOR logueado (profiles.is_admin).
// ========================================================================

/* ---------------------------------------------------------------
   La clienta ACEPTÓ → se aplica el descuento, el paquete vuelve
   EXACTAMENTE al estado donde estaba y los mensajes se reanudan.
   Lo usan: la acción resolver_contingencia y la respuesta por WhatsApp.
   --------------------------------------------------------------- */
async function resolverAceptada(opts: {
  ref: string; incId: number; nivel: string; pct: number;
  destino: string; momento?: string; aplicarDestino?: boolean;
}) {
  const { ref, nivel, pct } = opts;
  const destino = String(opts.destino || 'liquidacion').toLowerCase();
  const ped = await datosPedido(ref);
  if (!ped) return { ok: false, error: 'pedido_no_existe' };
  const s = await sello();

  const { data: desp } = await supabase.from('despachos')
    .select('id, estado_logistico, estado_previo, notas, qty, inventory_id').eq('order_reference', ref);

  const restaurados: string[] = [];
  for (const d of desp || []) {
    const volver = d.estado_previo || 'listo';
    await supabase.from('despachos').update({
      estado_logistico: volver,
      estado_previo: null,
      contingencia_desde: null,
      mensajes_pausados: false,
      notas: (d.notas || '') + `\n✅ CONTINGENCIA RESUELTA ${s}: vuelve a ${volver} (${nivel} ${pct}%)`,
    }).eq('id', d.id);
    restaurados.push(volver);
  }

  const base = Number(ped.total_original || ped.total || 0);
  // Se calcula SIEMPRE sobre el precio original: aceptar no puede acumular descuentos.
  const nuevoTotal = Math.round(base * (1 - pct / 100) * 100) / 100;
  await supabase.from('orders').update({
    total: nuevoTotal,
    total_original: base,
    descuento_contingencia: Math.round((base - nuevoTotal) * 100) / 100,
    contingencia_activo: true,
    contingencia_nivel: nivel,
    contingencia_destino: destino,
    contingencia_momento: opts.momento || 'antes_entrega',
  }).eq('reference', ref);

  let stockAviso = 'sin cambio (la pieza se entrega)';
  if (opts.aplicarDestino === true || destino !== 'liquidacion') {
    for (const d of desp || []) {
      if (!d.inventory_id) continue;
      if (destino === 'liquidacion') {
        await supabase.rpc('devolver_stock', { p_id: Number(d.inventory_id), p_qty: Number(d.qty || 1) });
        await supabase.from('orders').update({ stock_devuelto: true }).eq('reference', ref);
        stockAviso = 'devuelto al stock (liquidación)';
      } else if (destino === 'merma' || destino === 'proveedor') {
        stockAviso = destino === 'merma' ? 'merma: no vuelve al stock' : 'proveedor: fuera hasta el reemplazo';
      }
    }
  }

  const nom = primerNombre(ped.customer_name);
  const tel = String(ped.customer_phone || '').replace(/\D/g, '');
  const texto = `¡Listo ${nom}! 💛 Quedó resuelto con un *${pct}% de descuento*.\n\n`
    + `📦 Pedido: *${ref}*\n💵 Nuevo total: *$${nuevoTotal.toFixed(2)}*\n`
    + `📅 Tu entrega sigue igual: *${ped.delivery_point || 'tu punto'}*\n\n`
    + `Muchas gracias por la paciencia 🙏 ¡Te esperamos!`;
  const wamid = (await ventanaAbierta(tel)) ? await enviarTexto(tel, texto, 'CONTINGENCIA-RESUELTA') : null;
  await registrarSaliente(wamid, tel, texto, ref);

  if (opts.incId) {
    await actualizarIncidencia(opts.incId, {
      estado: 'resuelto', opcion_cliente: 'acepto', respuesta_cliente: nivel,
      resuelto_en: new Date().toISOString(),
    }).catch(() => {});
  }

  await avisarTelegram(`✅ *CONTINGENCIA RESUELTA*\n\n📦 ${ref}\n👤 ${ped.customer_name || ''}\n`
    + `🎚️ ${nivel} · ${pct}%\n💵 ${base.toFixed(2)} → ${nuevoTotal.toFixed(2)}\n`
    + `↩️ Vuelve a: ${restaurados.join(', ') || 'listo'}\n📦 ${stockAviso}`);

  return {
    ok: true, reference: ref, nivel, pct,
    total_anterior: base, total_nuevo: nuevoTotal,
    estado_restaurado: restaurados, stock: stockAviso,
    mensajes_reanudados: true, avisado_cliente: !!wamid,
  };
}

async function esAdmin(req: Request): Promise<boolean> {
  try {
    const auth = String(req.headers.get('Authorization') || '').trim();
    const key = String(req.headers.get('apikey') || '').trim();
    // (sin expresiones raras: se quita el prefijo "Bearer " a mano)
    const tok = (auth.slice(0, 7).toLowerCase() === 'bearer ' ? auth.slice(7) : auth).trim() || key;
    if (!tok) return false;
    if (SERVICE_KEY && tok === SERVICE_KEY) return true;   // llamadas internas del sistema
    // ¿Es la CLAVE DE SERVICIO? (puede venir en formato viejo JWT o en el nuevo de 64 caracteres)
    // Se comprueba de verdad: solo la clave de servicio puede listar usuarios del sistema.
    try {
      const ra = await fetch(SUPABASE_URL + '/auth/v1/admin/users?per_page=1', {
        headers: { apikey: tok, Authorization: 'Bearer ' + tok },
      });
      if (ra.ok) return true;
    } catch (_e) { /* sigue con la validación de administrador */ }
    // 1) ¿Es un token de sesión válido?
    const ru = await fetch(SUPABASE_URL + '/auth/v1/user', {
      headers: { apikey: SERVICE_KEY, Authorization: 'Bearer ' + tok },
    });
    if (!ru.ok) return false;
    const u = await ru.json().catch(() => null);
    if (!u || !u.id) return false;
    // 2) ¿Es administrador?
    const rp = await fetch(SUPABASE_URL + '/rest/v1/profiles?id=eq.' + u.id + '&select=is_admin&limit=1', {
      headers: { apikey: SERVICE_KEY, Authorization: 'Bearer ' + SERVICE_KEY },
    });
    const filas = await rp.json().catch(() => []);
    return Array.isArray(filas) && filas.length > 0 && filas[0].is_admin === true;
  } catch (_e) { return false; }
}

async function datosPedido(ref: string) {
  const { data } = await supabase.from('orders')
    .select('reference, items, total, total_original, descuento_contingencia, contingencia_activo, cupon_descuento, delivery_fee, delivery_point, customer_name, customer_phone, customer_email, payment_status, payment_method, status')
    .eq('reference', ref).limit(1);
  return data && data[0] ? data[0] : null;
}



/* Lista interactiva (hasta 10 filas). */
async function enviarLista(tel: string, texto: string, boton: string, filas: { id: string; title: string; description?: string }[], etiqueta = ''): Promise<string | null> {
  if (!WA_TOKEN || !PHONE_ID) return null;
  try {
    const r = await fetch(`https://graph.facebook.com/v21.0/${PHONE_ID}/messages`, {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + WA_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: String(tel).replace(/\D/g, ''),
        type: 'interactive',
        interactive: {
          type: 'list',
          body: { text: texto.slice(0, 1024) },
          action: {
            button: boton.slice(0, 20),
            sections: [{ title: 'Opciones', rows: filas.slice(0, 10).map(f => ({
              id: f.id, title: f.title.slice(0, 24), description: (f.description || '').slice(0, 72),
            })) }],
          },
        },
      }),
    });
    const d = await r.json();
    const wamid = d?.messages?.[0]?.id ? String(d.messages[0].id) : null;
    console.log('WA-lista', etiqueta, wamid ? 'OK' : JSON.stringify(d).slice(0, 200));
    return wamid;
  } catch (e) { console.log('error WA-lista', String(e)); return null; }
}

const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const DIAS_CLAVE = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const sinAcento = (x: unknown) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const isoDia = (d: Date) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

/* Próximas fechas de entrega según el calendario (lugares activos). */
async function opcionesAgenda(max = 10) {
  const { data: lugares } = await supabase.from('lugares_entrega').select('*').eq('activo', true).order('orden');
  const out: { id: string; title: string; description: string; fecha: string; lugar: any }[] = [];
  const hoy = new Date();
  for (const l of lugares || []) {
    const objetivo = DIAS_CLAVE.indexOf(sinAcento(l.dia));
    if (objetivo < 0) continue;
    for (let d = 1; d <= 21; d++) {
      const f = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + d);
      if (f.getDay() !== objetivo) continue;
      out.push({
        id: `cont_dia__${l.id}__${isoDia(f)}`,
        title: `${DIAS_SEMANA[f.getDay()].slice(0, 3)} ${f.getDate()} ${MESES[f.getMonth()].slice(0, 4)}`,
        description: `${l.nombre} · ${String(l.hora_desde).slice(0, 5)}–${String(l.hora_hasta).slice(0, 5)}`,
        fecha: isoDia(f), lugar: l,
      });
      break;
    }
  }
  out.sort((a, b) => a.fecha.localeCompare(b.fecha));
  return out.slice(0, max);
}

/* Horas disponibles (turnos de 30 min) dentro de la ventana del lugar. */
function opcionesHoras(lugar: any, fecha: string) {
  const [hd, md] = String(lugar?.hora_desde || '09:00').split(':').map(Number);
  const [hh, mh] = String(lugar?.hora_hasta || '12:00').split(':').map(Number);
  const out: { id: string; title: string; description: string }[] = [];
  let t = hd * 60 + md;
  const fin = hh * 60 + mh - 30;
  while (t <= fin && out.length < 10) {
    const h = Math.floor(t / 60), m = t % 60;
    const hh2 = String(h).padStart(2, '0'), mm2 = String(m).padStart(2, '0');
    const fin2 = String(Math.floor((t + 30) / 60)).padStart(2, '0') + ':' + String((t + 30) % 60).padStart(2, '0');
    out.push({ id: `cont_hora__${lugar.id}__${fecha}__${hh2}:${mm2}`, title: `${hh2}:${mm2}`, description: `${lugar.nombre} · hasta ${fin2}` });
    t += 30;
  }
  return out;
}

/* ¿Queda otra igual para reponer la pieza? Revisa el stock real de cada línea. */
async function hayStockPedido(ref: string) {
  const ped = await datosPedido(ref);
  const items = Array.isArray(ped?.items) ? ped.items : [];
  if (!items.length) return { hay: false, faltan: ['pedido sin líneas'] };
  const ids = items.map((i: any) => Number(i.id)).filter((n: number) => n > 0);
  const { data } = await supabase.from('inventory').select('id, name, stock').in('id', ids as any);
  const mapa: Record<number, any> = {};
  for (const p of data || []) mapa[Number(p.id)] = p;
  const faltan: string[] = [];
  for (const it of items) {
    const p = mapa[Number(it.id)];
    const nec = Number(it.qty || 1);
    if (!p || Number(p.stock || 0) < nec) faltan.push(String(it.name || p?.name || 'producto'));
  }
  return { hay: faltan.length === 0, faltan };
}

async function guardarIncidencia(fila: Record<string, unknown>) {
  const { data, error } = await supabase.from('incidencias_entrega').insert(fila).select('id');
  if (error) { console.log('error incidencia', error.message); return null; }
  return data?.[0]?.id ?? null;
}

async function actualizarIncidencia(id: number, cambios: Record<string, unknown>) {
  const { data: filas } = await supabase.from('incidencias_entrega')
    .update({ ...cambios, actualizado_en: new Date().toISOString() }).eq('id', id)
    .select('id, order_reference, estado');

  /* Si la incidencia se CIERRA, el pedido vuelve a su flujo: se apaga la marca
     de contingencia para que el panel lo devuelva a Pedidos. La marca ⚠️ visual
     queda igual porque conserva nivel y destino. */
  const CIERRAN = ['resuelto', 'resuelta', 'anulada', 'cancelado_cliente', 'reembolso_pendiente'];
  const fila = Array.isArray(filas) ? filas[0] : null;
  if (fila && fila.order_reference && CIERRAN.indexOf(String(fila.estado || '')) !== -1) {
    await supabase.from('orders').update({ contingencia_activo: false }).eq('reference', fila.order_reference);
  }
}

// ========================================================================
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  let b: any = {};
  try { b = await req.json(); } catch (_e) { /* sin body */ }
  const accion = String(b.accion || '');
  console.log('contingencia:', accion);

  try {
    // =====================================================================
    // 🔒 SEGURIDAD (22-sep-2026) — TODAS las acciones de esta función
    // modifican pedidos, cupones o dinero: exigen ser ADMINISTRADOR logueado
    // (el panel) o venir del sistema interno con la clave de servicio.
    // Antes estaban abiertas: cualquiera con la clave pública podía llamarlas.
    // =====================================================================
    if (!(await esAdmin(req))) {
      console.log('contingencia RECHAZADA (sin autorización):', accion);
      return json({ ok: false, error: 'no_autorizado' }, 401);
    }

    // ---------------------------------------------------------------
    // REPORTAR contingencia
    // ---------------------------------------------------------------
    if (accion === 'reportar') {
      const ref = String(b.reference || '');
      const motivo = String(b.motivo || 'imprevisto');
      const detalle = String(b.detalle || '');
      const ped = await datosPedido(ref);
      if (!ped) return json({ ok: false, error: 'pedido_no_existe' });

      const nombre = primerNombre(ped.customer_name);
      const tel = String(ped.customer_phone || '').replace(/\D/g, '');
      const s = await sello();

      const { data: cfg } = await supabase.from('config_operativa')
        .select('clave, valor').in('clave', ['isabel_nombre', 'isabel_telefono', 'motorista_nombre', 'motorista_telefono', 'cindy_telefono']);
      const c: Record<string, string> = {};
      for (const f of cfg || []) c[f.clave] = f.valor || '';
      const isabelTel = (c['isabel_telefono'] || '').replace(/\D/g, '');
      const isabelNom = c['isabel_nombre'] || 'Isabel';
      const motTel = (c['motorista_telefono'] || '').replace(/\D/g, '');

      // 15 días hábiles por defecto (configurable en el panel)
      const { data: cfgRep } = await supabase.from('config_operativa').select('valor').eq('clave', 'reposicion_dias_habiles').limit(1);
      const DIAS_REPO = Number(cfgRep?.[0]?.valor || 15);
      const nivel = String(b.nivel || 'leve').toLowerCase();   // leve | moderado | grave
      const foto = String(b.foto_url || '');
      const pctTxt = nivel === 'grave' ? 35 : nivel === 'moderado' ? 15 : 10;
      // El 10% se calcula SIEMPRE sobre el precio original: nunca se acumula.
      const basePrecio = Number(ped.total_original || ped.total || 0);
      const yaDescontado = Number(ped.descuento_contingencia || 0) > 0;
      const precioNuevo = yaDescontado
        ? Number(ped.total || 0)
        : Math.round(basePrecio * (1 - pctTxt / 100) * 100) / 100;
      const lineaFoto = foto ? `\n📷 Mirá: ${foto}\n` : '';
      const incId = await guardarIncidencia({
        order_reference: ref, customer_name: ped.customer_name, customer_phone: tel,
        tipo: 'contingencia', motivo, detalle,
        nivel_propuesto: nivel, foto_url: foto || null,
        reposicion_dias: Number(b.reposicion_dias || DIAS_REPO) || null,
        opciones_probadas: [
          { opcion: 'isabel', resultado: 'avisado', cuando: s, telefono: isabelTel || null },
          { opcion: 'motorista', resultado: 'reserva', cuando: s, telefono: motTel || null },
          { opcion: 'cindy_mas_tarde', resultado: 'reserva', cuando: s },
        ],
        entregador: 'isabel', entregador_nombre: isabelNom, entregador_telefono: isabelTel || null,
        estado: 'esperando_cliente',
      });

      // El despacho entra en estado de contingencia (no se mandan recordatorios de la fecha vieja)
      // 🧷 Guardamos DÓNDE estaba el paquete para devolverlo EXACTAMENTE ahí al resolver.
      const { data: desp } = await supabase.from('despachos')
        .select('id, estado_logistico, notas, estado_previo').eq('order_reference', ref);
      for (const d of desp || []) {
        await supabase.from('despachos').update({
          estado_logistico: 'contingencia',
          estado_previo: d.estado_previo || d.estado_logistico || 'listo',
          contingencia_desde: new Date().toISOString(),
          mensajes_pausados: true,
          notas: (d.notas || b.notas_previas || '') + `\n⚠️ CONTINGENCIA ${s}: ${motivo}`,
        }).eq('id', d.id);
      }
      // El pedido queda marcado (registro de que se vendió/movió con contingencia)
      await supabase.from('orders').update({
        contingencia_activo: true,
        contingencia_motivo: motivo,
        total_original: basePrecio,
        contingencia_nivel: nivel,
      }).eq('reference', ref);

      // Aviso AUTOMÁTICO al cliente, con el tono que corresponde al nivel
      const detalleTxt = nivel === 'leve' ? '' : (detalle ? ` (${detalle})` : '');
      let texto = '';
      if (nivel === 'leve') {
        texto = `Hola ${nombre} 💛 Te escribo con una novedad de tu pedido *${ref}*.\n\n`
          + `La prenda tiene un detalle menor, nada que te impida usarla.${lineaFoto}\n`
          + `Te propongo entregártela igual con un *10% de descuento*: te queda en *$${precioNuevo.toFixed(2)}* `
          + `en vez de $${basePrecio.toFixed(2)}.\n\n`
          + `📅 Tu entrega sigue *igual*: mismo día, misma hora y mismo lugar.\n\n`
          + `¿Te sirve? Tocá una opción acá abajo 👇`;
      } else if (nivel === 'moderado') {
        texto = `Hola ${nombre} 💛 Te escribo con una novedad de tu pedido *${ref}*.\n\n`
          + `La prenda tiene un detalle importante${detalleTxt}.${lineaFoto}\n`
          + `Te propongo entregártela igual con un *15% de descuento*: te queda en *$${precioNuevo.toFixed(2)}* `
          + `en vez de $${basePrecio.toFixed(2)}.\n\n`
          + `📅 Tu entrega sigue *igual*: mismo día, misma hora y mismo lugar.\n\n`
          + `¿Te sirve? Tocá una opción acá abajo 👇`;
      } else {
        texto = `Hola ${nombre} 💛 Te escribo con una novedad de tu pedido *${ref}*.\n\n`
          + `Lamentablemente la pieza no quedó en condiciones de entregarse${detalleTxt} y no tengo otra igual disponible.${lineaFoto}\n`
          + `Tenés dos opciones, elegí la que te quede mejor:\n\n`
          + `1️⃣ Te devuelvo el dinero completo (*$${basePrecio.toFixed(2)}*)\n`
          + `2️⃣ Te dejo un *crédito del 35%* a favor para tu próxima compra\n\n`
          + `Tocá una opción acá abajo 👇 Perdoná la molestia de verdad 🙏`;
      }
      let wamid: string | null = null;
      if (await ventanaAbierta(tel)) {
        if (foto) {
          const wFoto = await enviarImagen(tel, foto, 'Así está la pieza de tu pedido');
          if (wFoto) await registrarSaliente(wFoto, tel, '[foto] Así está la pieza', ref);
        }
        if (nivel === 'grave') {
          wamid = await enviarBotones(tel, texto, [
            { id: 'cont_reembolso', titulo: '💵 Mi dinero' },
            { id: 'cont_credito', titulo: '🎟️ Crédito 35%' },
          ], 'CONTINGENCIA-GRAVE');
        } else {
          wamid = await enviarBotones(tel, texto, [
            { id: 'cont_acepto', titulo: '✅ Sí, dale' },
            { id: 'cont_rechazo', titulo: '❌ No, hablemos' },
          ], 'CONTINGENCIA');
        }
        if (!wamid) wamid = await enviarTexto(tel, texto, 'CONTINGENCIA-TXT');
      }
      await registrarSaliente(wamid, tel, texto, ref);

      await avisarTelegram(
        `⚠️ *CONTINGENCIA ABIERTA*\n\n📦 ${ref}\n👤 ${ped.customer_name || ''}${tel ? ' · ' + tel : ''}\n`
        + `🔎 Motivo: ${motivo}${detalle ? ' — ' + detalle : ''}\n`
        + `🎚️ Nivel: ${nivel} (${pctTxt}%)\n\n`
        + (wamid ? '✅ Se avisó automático al cliente.' : '⚠️ No se pudo avisar al cliente por WhatsApp (fuera de la ventana de 24 h): avisale vos.'));
      // 🔒 Este aviso es SOLO para administración: si el pedido es de nuestro propio
      //    número de Cindy (pruebas), no se manda, porque el cliente lo leería.
      const telCindy = String(c['cindy_telefono'] || CINDY_WA).replace(/\D/g, '');
      if (telCindy && telCindy !== tel) {
        await enviarTexto(telCindy,
          `⚠️ CONTINGENCIA en ${ref}\n👤 ${ped.customer_name || ''}\n🔎 ${motivo}\n`
          + `🎚️ ${nivel} ${pctTxt}%\n\n` + (wamid ? '✅ El cliente ya fue avisado.' : '⚠️ Avisale vos al cliente (WhatsApp cerrado).'),
          'AVISO-CINDY');
      }

      return json({ ok: true, incidencia_id: incId, avisado_cliente: !!wamid, whatsapp: wamid });
    }

    // ---------------------------------------------------------------
    // 🚪 CONTINGENCIA EN LA PUERTA (el motorista ya está entregando)
    //    Tres salidas: entregado · leve 10% en el acto · no se entregó
    // ---------------------------------------------------------------
    if (accion === 'entrega_contingencia') {
      const ref = String(b.reference || '');
      const resultado = String(b.resultado || 'entregado');   // entregado | leve10 | no_entregado
      const motivo = String(b.motivo || '');
      const foto = String(b.foto_url || '');
      const ped = await datosPedido(ref);
      if (!ped) return json({ ok: false, error: 'pedido_no_existe' });
      const s = await sello();
      const nom = primerNombre(ped.customer_name);
      const tel = String(ped.customer_phone || '').replace(/\D/g, '');
      const quien = String(b.entregador || 'motorista');

      if (resultado === 'leve10' && !foto) {
        return json({ ok: false, error: 'foto_obligatoria' });
      }

      // 1) El 10% se aplica ANTES de cerrar, para que la venta se registre al monto real
      let nuevoTotal = Number(ped.total || 0);
      let base = Number(ped.total_original || ped.total || 0);
      if (resultado === 'leve10') {
        const pct = Number(b.pct || 10);
        nuevoTotal = Math.round(base * (1 - pct / 100) * 100) / 100;
        await supabase.from('orders').update({
          total: nuevoTotal, total_original: base,
          descuento_contingencia: Math.round((base - nuevoTotal) * 100) / 100,
          contingencia_activo: true, contingencia_nivel: 'leve',
          contingencia_motivo: motivo || 'contingencia en la entrega',
          contingencia_momento: 'entrega', contingencia_destino: 'entregada',
        }).eq('reference', ref);
      }

      // 2) Estado del paquete
      const { data: desp } = await supabase.from('despachos')
        .select('id, estado_logistico, estado_previo, notas').eq('order_reference', ref);

      for (const d of desp || []) {
        if (resultado === 'no_entregado') {
          await supabase.from('despachos').update({
            estado_logistico: 'contingencia',
            estado_previo: d.estado_previo || d.estado_logistico || 'salio',
            contingencia_desde: new Date().toISOString(),
            mensajes_pausados: true,
            notas: (d.notas || '') + `\n🚫 NO ENTREGADO ${s}: ${motivo || 'sin motivo'}${foto ? ' · foto' : ''}`,
          }).eq('id', d.id);
        } else {
          await supabase.from('despachos').update({
            estado_logistico: 'entregado',
            mensajes_pausados: false,
            notas: (d.notas || '') + (resultado === 'leve10'
              ? `\n⚠️ ENTREGADO CON CONTINGENCIA ${s}: ${motivo || 'leve'} · ${nuevoTotal.toFixed(2)}`
              : `\n✅ ENTREGADO ${s} (en la puerta)`),
          }).eq('id', d.id);
        }
      }

      // 3) Ficha del caso
      const incId = await guardarIncidencia({
        order_reference: ref, customer_name: ped.customer_name, customer_phone: tel,
        tipo: 'contingencia_entrega', motivo: motivo || resultado, detalle: String(b.detalle || ''),
        entregador: quien, foto_url: foto || null,
        opciones_probadas: [{ opcion: resultado, resultado: resultado === 'no_entregado' ? 'vuelve a contingencia' : 'entregado', cuando: s }],
        estado: resultado === 'no_entregado' ? 'abierta' : 'resuelto',
        resuelto_en: resultado === 'no_entregado' ? null : new Date().toISOString(),
      }).catch(() => 0);

      // 4) Avisos
      if (resultado === 'leve10') {
        const t = `Listo ${nom} 💛 Te dejé el *${Number(b.pct || 10)}% de descuento*. `
          + `Pagás *$${nuevoTotal.toFixed(2)}* por tu pedido *${ref}*. ¡Gracias por la comprensión! 🙏`;
        const w = tel && (await ventanaAbierta(tel)) ? await enviarTexto(tel, t, 'CONTINGENCIA-PUERTA') : null;
        await registrarSaliente(w, tel, t, ref);
      }
      if (resultado === 'no_entregado') {
        await avisarTelegram(`🚫 *NO ENTREGADO EN LA PUERTA*\n\n📦 ${ref}\n👤 ${ped.customer_name || ''}\n`
          + `🔎 ${motivo || 'sin motivo'}\n👷 ${quien}\n${foto ? '📷 foto: ' + foto : '⚠️ sin foto'}\n\n`
          + `El pedido volvió a contingencia: decidí destino (liquidación / proveedor / merma).`);
      }

      return json({
        ok: true, reference: ref, resultado,
        total: nuevoTotal, incidencia_id: incId,
        estado: resultado === 'no_entregado' ? 'contingencia' : 'entregado',
      });
    }

    // ---------------------------------------------------------------
    // ✅ RESOLVER: la clienta ACEPTÓ la contingencia leve (10%) o moderada (15%)
    //    → el pedido vuelve EXACTAMENTE al estado donde estaba el paquete,
    //      se actualiza el precio, la etiqueta y se reanudan los mensajes.
    // ---------------------------------------------------------------
    if (accion === 'resolver_contingencia') {
      const ref = String(b.reference || '');
      const nivel = String(b.nivel || 'leve').toLowerCase();
      const ped = await datosPedido(ref);
      return json(await resolverAceptada({
        ref, nivel,
        pct: Number(b.pct || (nivel === 'grave' ? 35 : nivel === 'moderado' ? 15 : 10)),
        destino: String(b.destino || 'liquidacion'),
        momento: String(b.momento || 'antes_entrega'),
        aplicarDestino: b.destino_aplicar === true,
        incId: Number(b.incidencia_id || ped?.incidencia_id || 0),
      }));
    }

    // ---------------------------------------------------------------
    // 📦 LLEGÓ LA REPOSICIÓN (desde el panel): se aparta y se avisa
    // ---------------------------------------------------------------
    if (accion === 'reposicion_llego') {
      const ref = String(b.reference || '');
      const ped = await datosPedido(ref);
      if (!ped) return json({ ok: false, error: 'pedido_no_existe' });
      const s = await sello();
      const { data: desp } = await supabase.from('despachos').select('id, notas').eq('order_reference', ref);
      for (const d of desp || []) {
        await supabase.from('despachos').update({
          mensajes_pausados: true,
          notas: (d.notas || '') + `\n📦 REPOSICIÓN LLEGÓ ${s}: se le ofrece agendar o cancelar`,
        }).eq('id', d.id);
      }
      const { data: inc } = await supabase.from('incidencias_entrega')
        .select('id').eq('order_reference', ref).eq('estado', 'esperando_reposicion')
        .order('id', { ascending: false }).limit(1);
      if (inc?.[0]) await actualizarIncidencia(inc[0].id, { estado: 'reposicion_llegada' });

      const nom = primerNombre(ped.customer_name);
      const tel = String(ped.customer_phone || '').replace(/\D/g, '');
      const txt = `¡Buenas noticias ${nom}! 🎉\n\n`
        + `Ya *llegó tu pieza* y te apartamos una igual, como te prometimos.\n\n`
        + `📦 Pedido: *${ref}*\n`
        + `💰 Precio: *$${Number(ped.total || 0).toFixed(2)}*\n\n`
        + `¿Coordinamos la entrega o preferís cancelar? 👇`;
      const w = (await ventanaAbierta(tel))
        ? (await enviarBotones(tel, txt, [
            { id: 'cont_agendar', titulo: '📅 Agendar' },
            { id: 'cont_cancelar_espera', titulo: '❌ Cancelar' },
          ], 'REPOSICION-LLEGO') || await enviarTexto(tel, txt, 'REPOSICION-LLEGO-TXT'))
        : null;
      await registrarSaliente(w, tel, txt, ref);
      await avisarTelegram(`📦 *REPOSICIÓN LLEGÓ*\n\n📦 ${ref}\n👤 ${ped.customer_name || ''}\n${w ? '✅ Cliente avisada: elige agendar o cancelar.' : '⚠️ WhatsApp cerrado: avisale vos.'}`);
      return json({ ok: true, reference: ref, avisado_cliente: !!w });
    }

    // ---------------------------------------------------------------
    // ❌ CANCELAR LA ESPERA (desde el panel): cupón 35% y se cierra
    // ---------------------------------------------------------------
    if (accion === 'reposicion_cancelar') {
      const ref = String(b.reference || '');
      const ped = await datosPedido(ref);
      if (!ped) return json({ ok: false, error: 'pedido_no_existe' });
      const tel = String(ped.customer_phone || '').replace(/\D/g, '');
      const { data: inc } = await supabase.from('incidencias_entrega')
        .select('id').eq('order_reference', ref).eq('estado', 'esperando_reposicion')
        .order('id', { ascending: false }).limit(1);
      const incId = inc?.[0]?.id || 0;
      const cup = await crearCuponLibre({ pct: 35, tope: 5, telefono: tel, origen: 'contingencia_sin_stock', referencia: ref, incidencia_id: incId });
      await supabase.from('orders').update({ status: 'cancelado' }).eq('reference', ref);
      await supabase.from('despachos').update({
        estado_logistico: 'cancelado', mensajes_pausados: false,
        notas: (await sello()) + ' ❌ Se canceló la espera de reposición',
      }).eq('order_reference', ref);
      if (incId) await actualizarIncidencia(incId, { estado: 'cancelado_cliente', cupon_codigo: cup?.codigo || null, resuelto_en: new Date().toISOString() });
      const txt = `Hola ${primerNombre(ped.customer_name)} 💛\n\nCancelamos la espera de tu pedido *${ref}*, no tenés que pagar nada.\n\n`
        + (cup ? `🎁 Te dejamos un cupón del *35%* (hasta $5.00) para tu próxima compra: *${cup.codigo}*\nVale 30 días.\n\n` : '')
        + `Perdoná la demora 🙏`;
      const w = (await ventanaAbierta(tel)) ? await enviarTexto(tel, txt, 'REPOSICION-CANCEL') : null;
      await registrarSaliente(w, tel, txt, ref);
      await avisarTelegram(`❌ *ESPERA CANCELADA*\n\n📦 ${ref}\n👤 ${ped.customer_name || ''}${cup ? '\n🎁 ' + cup.codigo : ''}`);
      return json({ ok: true, reference: ref, cupon: cup?.codigo || null });
    }

    // ---------------------------------------------------------------
    // OPCIÓN ELEGIDA POR EL CLIENTE (reagendar | reembolso | mantener)
    // ---------------------------------------------------------------
    if (accion === 'opcion_cliente') {
      const opcion = String(b.opcion || '');
      let incId = Number(b.incidencia_id || 0);
      if (!incId && b.telefono) {
        const { data } = await supabase.from('incidencias_entrega').select('id')
          .eq('customer_phone', String(b.telefono).replace(/\D/g, ''))
          .in('estado', ['abierta', 'esperando_cliente', 'esperando_aprobacion'])
          .order('id', { ascending: false }).limit(1);
        incId = data?.[0]?.id ?? 0;
      }
      if (!incId) return json({ ok: false, error: 'sin_incidencia' });

      const { data: inc } = await supabase.from('incidencias_entrega').select('*').eq('id', incId).limit(1);
      const i = inc?.[0];

      const opNorm = String(opcion).toLowerCase().trim();
      const acepta = /^(1|si|sí|acepto|aceptar|dale|ok|va|de acuerdo)$/.test(opNorm);
      const rechaza = /^(2|no|rechazo|rechazar)$/.test(opNorm);
      const nivelProp = String((i as any)?.nivel_propuesto || '');
      // 📅 AGENDAR la entrega de la reposición (día → lugar → hora)
      if (opNorm === 'agendar' && i?.order_reference) {
        const telA = String(i.customer_phone || '').replace(/\D/g, '');
        const ops = await opcionesAgenda(10);
        const nomA = primerNombre(i.customer_name || i.customer_name || '');
        if (!ops.length) {
          const t0 = `Dame un momentito ${nomA} 💛 Estoy cargando las fechas y te las mando en seguida.`;
          if (await ventanaAbierta(telA)) await registrarSaliente(await enviarTexto(telA, t0, 'AGENDA-SIN-FECHAS'), telA, t0, String(i.order_reference));
          await avisarTelegram(`⚠️ ${i.order_reference}: la clienta quiso agendar pero no hay fechas en el calendario.`);
          return json({ ok: true, sin_fechas: true });
        }
        const txt = `¡Genial ${nomA}! 💛 Elegí el *día y el lugar* que te queden bien:\n\n`
          + `(son las próximas fechas de entrega de esta semana y la que viene)`;
        const w = await enviarLista(telA, txt, 'Ver días', ops.map(o => ({ id: o.id, title: o.title, description: o.description })), 'AGENDA-DIAS');
        await registrarSaliente(w, telA, txt, String(i.order_reference));
        return json({ ok: true, dias_ofrecidos: ops.length });
      }

      if (opNorm.startsWith('dia__')) {
        const [, lugarId, fecha] = opNorm.split('__');
        const telD = String(i?.customer_phone || '').replace(/\D/g, '');
        const lug = (await supabase.from('lugares_entrega').select('*').eq('id', Number(lugarId)).limit(1)).data?.[0];
        if (!lug) return json({ ok: false, error: 'lugar' });
        const horas = opcionesHoras(lug, String(fecha));
        const f = new Date(String(fecha) + 'T12:00:00');
        const bonito = `${DIAS_SEMANA[f.getDay()]} ${f.getDate()} de ${MESES[f.getMonth()]}`;
        const txt = `Perfecto 💛 *${lug.nombre}* el *${bonito}*.\n\nAhora elegí la *hora*:`;
        const w = await enviarLista(telD, txt, 'Ver horas', horas, 'AGENDA-HORAS');
        await registrarSaliente(w, telD, txt, String(i?.order_reference || ''));
        return json({ ok: true, horas_ofrecidas: horas.length });
      }

      if (opNorm.startsWith('hora__')) {
        const [, lugarId, fecha, hora] = opNorm.split('__');
        const refH = String(i?.order_reference || '');
        const pedH = await datosPedido(refH);
        const lug = (await supabase.from('lugares_entrega').select('*').eq('id', Number(lugarId)).limit(1)).data?.[0];
        if (!lug || !pedH) return json({ ok: false, error: 'datos' });
        const f = new Date(String(fecha) + 'T12:00:00');
        const bonito = `${DIAS_SEMANA[f.getDay()]} ${f.getDate()} de ${MESES[f.getMonth()]}`;
        const destino = `${DIAS_SEMANA[f.getDay()].slice(0, 3)} — ${lug.nombre} (${String(lug.hora_desde).slice(0, 5)}-${String(lug.hora_hasta).slice(0, 5)}) · ${hora}`;
        const sH = await sello();
        await supabase.from('despachos').update({
          estado_logistico: 'pendiente-preparacion',
          estado_previo: null,
          mensajes_pausados: false,
          fecha_programada: String(fecha),
          destino,
        }).eq('order_reference', refH);
        // nota con sello (sin pisar las anteriores)
        const { data: dH } = await supabase.from('despachos').select('id, notas').eq('order_reference', refH);
        for (const d of dH || []) {
          await supabase.from('despachos').update({ notas: (d.notas || '') + `\n📅 REPOSICIÓN AGENDADA ${sH}: ${bonito} ${hora} · ${lug.nombre}` }).eq('id', d.id);
        }
        // Primera etapa del pedido: "por embalar" (aparece arriba en Pedidos)
        await supabase.from('orders').update({ status: 'nuevo', delivery_point: destino, contingencia_destino: 'reposicion' }).eq('reference', refH);
        await actualizarIncidencia(incId, { estado: 'resuelto', opcion_cliente: 'agendado', resuelto_en: new Date().toISOString() }).catch(() => {});
        const itemsH = Array.isArray(pedH.items) ? pedH.items : [];
        const detH = itemsH.map((x: any) => `${x.name || 'Producto'}${x.size ? ' · ' + x.size : ''}${Number(x.qty) > 1 ? ' ×' + x.qty : ''}`).join(' · ');
        const txt = `¡Listo ${primerNombre(pedH.customer_name)}! 💛 *Así quedó tu pedido:*\n\n`
          + `📦 *${refH}*\n`
          + (detH ? `👗 ${detH}\n` : '')
          + `📅 *${bonito}* · 🕖 *${hora}*\n`
          + `📍 *${lug.nombre}*${lug.direccion ? ' — ' + lug.direccion : ''}\n`
          + `💰 Total: *$${Number(pedH.total || 0).toFixed(2)}*${/efectivo/i.test(String(pedH.payment_method || '')) ? ' (pagás al recibir)' : ''}\n\n`
          + `Cualquier cosa me escribís 🙏 ¡Gracias por esperarnos!`;
        const telH = String(pedH.customer_phone || '').replace(/\D/g, '');
        const w = (await ventanaAbierta(telH)) ? await enviarTexto(telH, txt, 'REPOSICION-AGENDADA') : null;
        await registrarSaliente(w, telH, txt, refH);
        await avisarTelegram(`📅 *REPOSICIÓN AGENDADA*\n\n📦 ${refH}\n👤 ${pedH.customer_name || ''}\n🗓 ${bonito} ${hora} · ${lug.nombre}`);
        return json({ ok: true, agendado: { fecha, hora, lugar: lug.nombre } });
      }

      // ❌ Cancelar después de la reposición
      if (opNorm === 'cancelar_espera' && i?.order_reference) {
        const refC = String(i.order_reference);
        const pedC2 = await datosPedido(refC);
        const telC2 = String(i.customer_phone || '').replace(/\D/g, '');
        const esTarC = /tarjeta|card|link|pago/i.test(String(pedC2?.payment_method || '')) && !/efectivo/i.test(String(pedC2?.payment_method || ''));
        const sC = await sello();
        if (esTarC) {
          // pago con tarjeta → se prepara la devolución (la ejecuta el admin)
          await actualizarIncidencia(incId, { estado: 'reembolso_pendiente', opcion_cliente: 'cancelar_reembolso', reembolso_monto: Number(pedC2?.total || 0), resuelto_en: new Date().toISOString() });
          await supabase.from('orders').update({ status: 'cancelado' }).eq('reference', refC);
          await supabase.from('despachos').update({ estado_logistico: 'cancelado', mensajes_pausados: false, notas: sC + ' ❌ Canceló: devolución a tarjeta pendiente' }).eq('order_reference', refC);
          const t = `Sin problema ${primerNombre(pedC2?.customer_name || '')} 💛\n\nTe devolvemos los *$${Number(pedC2?.total || 0).toFixed(2)}* a tu tarjeta. Puede tardar de 5 a 10 días hábiles en verse reflejado.\n\nGracias por avisar 🙏`;
          const w = (await ventanaAbierta(telC2)) ? await enviarTexto(telC2, t, 'CANCEL-DEVOLUCION') : null;
          await registrarSaliente(w, telC2, t, refC);
          await avisarTelegram(`💳 *DEVOLUCIÓN PENDIENTE*\n\n📦 ${refC}\n👤 ${pedC2?.customer_name || ''}\n💵 $${Number(pedC2?.total || 0).toFixed(2)} a tarjeta`);
        } else {
          // efectivo → la pieza vuelve al stock y se vende normal
          /* El stock lo devuelve la base al cancelar el pedido (una sola vez). */
          const { data: dC } = await supabase.from('despachos').select('id, inventory_id, qty, notas').eq('order_reference', refC);
          for (const d of dC || []) {
            await supabase.from('despachos').update({ estado_logistico: 'cancelado', mensajes_pausados: false, notas: (d.notas || '') + `\n${sC} ❌ Canceló: pieza devuelta al stock` }).eq('id', d.id);
          }
          await supabase.from('orders').update({ status: 'cancelado' }).eq('reference', refC);
          await actualizarIncidencia(incId, { estado: 'cancelado_cliente', opcion_cliente: 'cancelar_stock', resuelto_en: new Date().toISOString() });
          const t = `Sin problema ${primerNombre(pedC2?.customer_name || '')} 💛\n\nTu pedido *${refC}* queda cancelado y no tenés que pagar nada.\nLa pieza vuelve a estar disponible.\n\nGracias por avisarnos 🙏`;
          const w = (await ventanaAbierta(telC2)) ? await enviarTexto(telC2, t, 'CANCEL-STOCK') : null;
          await registrarSaliente(w, telC2, t, refC);
          await avisarTelegram(`❌ *CANCELÓ (efectivo)*\n\n📦 ${refC}\n👤 ${pedC2?.customer_name || ''}\n📦 La pieza volvió al stock.`);
        }
        return json({ ok: true, cancelado: true, devolucion: esTarC });
      }

      // 🕐 Esperar la reposición / no esperar
      if (opNorm === 'espero' && i?.order_reference) {
        const refE = String(i.order_reference);
        const pedE = await datosPedido(refE);
        const sE = await sello();
        const diasE = Number((i as any).reposicion_dias || 0);
        const { data: despE } = await supabase.from('despachos').select('id, notas').eq('order_reference', refE);
        for (const d of despE || []) {
          await supabase.from('despachos').update({
            estado_logistico: 'reprogramado',
            estado_previo: null,
            contingencia_desde: null,
            mensajes_pausados: true,
            notas: (d.notas || '') + `\n⏳ ESPERANDO REPOSICIÓN ${sE} (${diasE} días hábiles)`,
          }).eq('id', d.id);
        }
        await supabase.from('orders').update({ contingencia_destino: 'reposicion' }).eq('reference', refE);
        await actualizarIncidencia(incId, { estado: 'esperando_reposicion', opcion_cliente: 'espero', resuelto_en: new Date().toISOString() }).catch(() => {});
        const txtE = `¡Muchas gracias por esperarnos, ${primerNombre(pedE?.customer_name || '')}! 💛\n\n`
          + `Apenas repongamos, te *apartamos una pieza solo para vos* y coordinamos la entrega.\n\n`
          + `📦 Pedido: *${refE}*\n`
          + `💰 El precio no cambia: *$${Number(pedE?.total || 0).toFixed(2)}*\n\n`
          + `Te aviso en cuanto llegue 🙏 Gracias de verdad por la paciencia.`;
        const telE = String(i.customer_phone || '');
        if (await ventanaAbierta(telE)) await registrarSaliente(await enviarTexto(telE, txtE, 'REPOSICION-ESPERA'), telE, txtE, refE);
        await avisarTelegram(`🕐 *ESPERA LA REPOSICIÓN*\n\n📦 ${refE}\n👤 ${pedE?.customer_name || ''}\n⏳ ${Number((i as any).reposicion_dias || 0)} días hábiles · avisarle cuando llegue.`);
        return json({ ok: true, incidencia_id: incId, espera_reposicion: true });
      }

      if (opNorm === 'no_espero' && i?.order_reference) {
        await actualizarIncidencia(incId, { opcion_cliente: 'no_espero' });
        await enviarDisculpaSinStock(String(i.customer_phone || ''), primerNombre(i.customer_name || ''), String(i.order_reference), incId, '\n\nEntiendo que no quieras esperar 🙏');
        return json({ ok: true, incidencia_id: incId, no_espera: true });
      }

      // 🟢 ¿Reponemos la pieza? (respuesta a "encontramos otra igual")
      if (opNorm === 'reemplazo_si' && i?.order_reference) {
        const refR = String(i.order_reference);
        const pedR = await datosPedido(refR);
        const sR = await sello();
        const { data: despR } = await supabase.from('despachos')
          .select('id, estado_logistico, estado_previo, notas, qty, inventory_id').eq('order_reference', refR);
        for (const d of despR || []) {
          await supabase.from('despachos').update({
            estado_logistico: d.estado_previo || 'listo',
            estado_previo: null, contingencia_desde: null, mensajes_pausados: false,
            notas: (d.notas || '') + `\n🔄 REEMPLAZO ACEPTADO ${sR}: se entrega otra pieza igual`,
          }).eq('id', d.id);
        }
        // la pieza nueva sale del stock
        const itemsR = Array.isArray(pedR?.items) ? pedR.items : [];
        for (const it of itemsR) {
          const inv = await supabase.from('inventory').select('id, stock').eq('id', Number(it.id)).limit(1);
          const p0 = inv.data?.[0];
          if (p0) await supabase.from('inventory').update({ stock: Math.max(0, Number(p0.stock || 0) - Number(it.qty || 1)) }).eq('id', p0.id);
        }
        await supabase.from('orders').update({
          contingencia_activo: true, contingencia_destino: 'reemplazo',
          contingencia_nivel: 'leve', contingencia_momento: 'antes_entrega',
        }).eq('reference', refR);
        await actualizarIncidencia(incId, { estado: 'resuelto', opcion_cliente: 'reemplazo', resuelto_en: new Date().toISOString() }).catch(() => {});
        const nomR = primerNombre(pedR?.customer_name || '');
        const txtR = `¡Listo ${nomR}! 💛 Te llevo la nueva.\n\n`
          + `📦 Pedido: *${refR}*\n📅 Mismo día, misma hora y mismo lugar.\n`
          + `💰 El precio queda igual: *$${Number(pedR?.total || 0).toFixed(2)}*\n\n`
          + `Gracias por la paciencia 🙏 ¡Nos vemos!`;
        const wR = (await ventanaAbierta(String(i.customer_phone || ''))) ? await enviarTexto(String(i.customer_phone || ''), txtR, 'REEMPLAZO-OK') : null;
        await registrarSaliente(wR, String(i.customer_phone || ''), txtR, refR);
        await avisarTelegram(`🔄 *REEMPLAZO ACEPTADO*\n\n📦 ${refR}\n👤 ${pedR?.customer_name || ''}\nSe entrega otra pieza igual, mismo día/hora/lugar. Precio sin cambio.`);
        return json({ ok: true, incidencia_id: incId, reemplazo: true, reference: refR });
      }

      if ((opNorm === 'reemplazo_no' || opNorm === 'nada') && i?.order_reference) {
        await actualizarIncidencia(incId, { estado: 'cancelado_cliente', opcion_cliente: opNorm, resuelto_en: new Date().toISOString() });
        await supabase.from('orders').update({ status: 'cancelado' }).eq('reference', String(i.order_reference));
        await supabase.from('despachos').update({
          estado_logistico: 'cancelado',
          mensajes_pausados: false,
          notas: (await sello()) + ' ❌ Cliente no quiso compensación: pedido cancelado',
        }).eq('order_reference', String(i.order_reference));
        const telC0 = String(i.customer_phone || '');
        const pedN0 = await datosPedido(String(i.order_reference));
        const esTarN0 = /tarjeta|card|link|pago/i.test(String(pedN0?.payment_method || '')) && !/efectivo/i.test(String(pedN0?.payment_method || ''));
        if (await ventanaAbierta(telC0)) {
          const t0 = esTarN0
            ? `Entiendo ${primerNombre(i.customer_name || '')} 💛 Gracias por decirme.\n\nTe devuelvo el dinero de tu pedido *${i.order_reference}* a tu tarjeta y te aviso apenas esté hecho. Perdoná las molestias 🙏`
            : `Entiendo ${primerNombre(i.customer_name || '')} 💛 Gracias por decirme.\n\nTu pedido *${i.order_reference}* queda cancelado y no tenés que pagar nada. Perdoná las molestias 🙏`;
          await registrarSaliente(await enviarTexto(telC0, t0, 'REEMPLAZO-NO'), telC0, t0, String(i.order_reference));
        }
        await avisarTelegram(`🚫 *NO QUIERE REPOSICIÓN*\n\n📦 ${i.order_reference}\n👤 ${i.customer_name || ''}\nCorresponde devolución del dinero.`);
        return json({ ok: true, incidencia_id: incId, reemplazo_no: true });
      }

      // 💵 / 🎟️ sin stock: elige devolución o crédito
      if ((opNorm === 'reembolso' || opNorm === 'credito') && i?.order_reference) {
        const pedX = await datosPedido(String(i.order_reference));
        const montoX = Number(pedX?.total_original || pedX?.total || 0);
        const creditoX = Math.round(montoX * 0.35 * 100) / 100;
        await actualizarIncidencia(incId, {
          estado: 'esperando_aprobacion', opcion_cliente: opNorm,
          reembolso_monto: opNorm === 'reembolso' ? montoX : null,
          cupon_descuento: opNorm === 'credito' ? creditoX : null,
        });
        const telX = String(i.customer_phone || '');
        const esTarjetaX = /tarjeta|card|link|pago/i.test(String(pedX?.payment_method || '')) && !/efectivo/i.test(String(pedX?.payment_method || ''));
        let txtX = '';
        if (opNorm === 'reembolso') {
          txtX = esTarjetaX
            ? `Perfecto ${primerNombre(i.customer_name || '')} 💛 Te devuelvo *$${montoX.toFixed(2)}* a tu tarjeta. Puede tardar de 5 a 10 días hábiles en verse reflejado. Te aviso apenas lo procese. 🙏`
            : `Perfecto ${primerNombre(i.customer_name || '')} 💛 Tu pedido queda cancelado y no tenés que pagar nada. Perdoná las molestias 🙏`;
        } else {
          // 🎁 cupón del 35% emitido en el acto
          const cup = await crearCuponLibre({
            pct: 35, tope: 5, telefono: telX,
            origen: 'contingencia_sin_stock', referencia: String(i.order_reference), incidencia_id: incId,
          });
          if (cup) {
            await actualizarIncidencia(incId, { cupon_codigo: cup.codigo, cupon_descuento: creditoX, estado: 'resuelto', resuelto_en: new Date().toISOString() });
            txtX = `¡Listo ${primerNombre(i.customer_name || '')}! 💛\n\n`
              + `🎁 Tu cupón: *${cup.codigo}*\n`
              + `Es un *35% de descuento* (hasta $5.00) para tu próxima compra.\n`
              + `Vale 30 días y lo podés escribir en el carrito.\n\n`
              + `Y tu pedido *${i.order_reference}* queda cancelado, sin pago pendiente.\n`
              + `Gracias por la paciencia 🙏`;
          } else {
            txtX = `¡Listo ${primerNombre(i.customer_name || '')}! 💛 Te dejo el crédito del 35% anotado y te mando el código en un ratito. Tu pedido queda cancelado, sin pago pendiente.`;
          }
          // el pedido no se entrega: se cierra
          await supabase.from('orders').update({ status: 'cancelado' }).eq('reference', String(i.order_reference));
          await supabase.from('despachos').update({
            estado_logistico: 'cancelado',
            notas: (await sello()) + ' ❌ SIN STOCK: se canceló y se emitió cupón 35%',
          }).eq('order_reference', String(i.order_reference));
        }
        if (await ventanaAbierta(telX)) await registrarSaliente(await enviarTexto(telX, txtX, 'SIN-STOCK-ELECCION'), telX, txtX, String(i.order_reference));
        await avisarTelegram(opNorm === 'reembolso'
          ? `💵 *DEVOLUCIÓN PEDIDA*\n\n📦 ${i.order_reference}\n👤 ${i.customer_name || ''}\n💵 $${montoX.toFixed(2)}`
          : `🎟️ *CRÉDITO 35% PEDIDO*\n\n📦 ${i.order_reference}\n👤 ${i.customer_name || ''}\n🎟️ $${creditoX.toFixed(2)}`);
        return json({ ok: true, incidencia_id: incId, eleccion: opNorm, monto: montoX });
      }

      // 🟢 FLUJO NUEVO: si le propusimos leve o moderado y contesta SÍ/NO, se cierra solo.
      if ((nivelProp === 'leve' || nivelProp === 'moderado') && i?.order_reference) {
        if (acepta) {
          const r = await resolverAceptada({
            ref: String(i.order_reference), nivel: nivelProp,
            pct: nivelProp === 'moderado' ? 15 : 10,
            destino: 'liquidacion', momento: 'antes_entrega', incId,
          });
          return json(r);
        }
        if (rechaza) {
          await actualizarIncidencia(incId, { opcion_cliente: 'rechazo', estado: 'esperando_aprobacion', respuesta_cliente: 'rechazo' });
          // Acuse + ¿tenemos otra igual en inventario?
          const telCli = String(i.customer_phone || '').replace(/\D/g, '');
          const inv = await hayStockPedido(String(i.order_reference));
          await actualizarIncidencia(incId, { respuesta_cliente: inv.hay ? 'rechazo_hay_stock' : 'rechazo_sin_stock' });

          if (telCli && await ventanaAbierta(telCli)) {
            const nomC = primerNombre(i.customer_name || '');
            const diasRep = Number((i as any)?.reposicion_dias || 0);
            if (!inv.hay && diasRep > 0) {
              // 🔁 Se repone, pero tarda: ella decide si espera o no
              const msgE = `${nomC} 💛 Te cuento bien: hoy no tengo otra igual, pero *ya pedí la reposición* `
                + `y me llega en *${diasRep} días hábiles*.\n\n`
                + `¿Te esperás y te la llevo apenas llegue? Te aviso el día exacto y coordinamos.\n`
                + `El precio no cambia.\n\n`
                + `Si preferís no esperar, también lo resolvemos sin problema 👇`;
              const wE = await enviarBotones(telCli, msgE, [
                { id: 'cont_espero', titulo: '🕐 Sí, te espero' },
                { id: 'cont_no_espero', titulo: '❌ No espero' },
              ], 'CONTINGENCIA-REPOSICION')
                || await enviarTexto(telCli, msgE, 'CONTINGENCIA-REPOSICION-TXT');
              await registrarSaliente(wE, telCli, msgE, String(i.order_reference || ''));
              await avisarTelegram(`⏳ *REPOSICIÓN EN CAMINO*\n\n📦 ${i.order_reference}\n👤 ${i.customer_name || ''}\n📅 Llega en ${diasRep} días hábiles · esperando respuesta.`);
            } else if (inv.hay) {
              const msgA = `¡Buenas noticias ${nomC}! 💛 Revisé el inventario y *sí tengo otra igual*.\n\n`
                + `📦 Pedido: *${i.order_reference}*\n`
                + `📅 Tu entrega sigue igual: mismo día, misma hora y mismo lugar.\n`
                + `💰 El precio no cambia.\n\n`
                + `¿Te la llevo? 👇`;
              const wA = await enviarBotones(telCli, msgA, [
                { id: 'cont_reemplazo_si', titulo: '✅ Sí, perfecto' },
                { id: 'cont_reemplazo_no', titulo: '❌ No, gracias' },
              ], 'CONTINGENCIA-HAY-STOCK')
                || await enviarTexto(telCli, msgA, 'CONTINGENCIA-HAY-STOCK-TXT');
              await registrarSaliente(wA, telCli, msgA, String(i.order_reference || ''));
            } else {
              const pedC = await datosPedido(String(i.order_reference));
              const monto = Number(pedC?.total_original || pedC?.total || 0);
              const credito = Math.round(monto * 0.35 * 100) / 100;
              // Si pagó con tarjeta, la devolución vuelve a la tarjeta (no efectivo).
              const esTarjeta = /tarjeta|card|credito|crédito|debito|débito|link|pago/i.test(String(pedC?.payment_method || ''))
                && !/efectivo/i.test(String(pedC?.payment_method || ''));
              await enviarDisculpaSinStock(telCli, nomC, String(i.order_reference), incId);
            }
          }

          await avisarTelegram(`🚫 *LA CLIENTA NO ACEPTÓ*\n\n📦 ${i.order_reference}\n👤 ${i.customer_name || ''}\n🎚️ ${nivelProp}\n\nSigue en contingencia y con los mensajes pausados: falta TU decisión (liquidar, reponer o devolver).`);
          const telAdm = String(((await supabase.from('config_operativa').select('valor').eq('clave', 'cindy_telefono').limit(1)).data?.[0]?.valor) || CINDY_WA).replace(/\D/g, '');
          if (telAdm && telAdm !== String(i.customer_phone || '').replace(/\D/g, '')) {
            await enviarTexto(telAdm, `🚫 ${i.customer_name || 'La clienta'} NO aceptó la contingencia ${nivelProp} de ${i.order_reference}. El pedido sigue pausado: decidí vos liquidar, reponer o devolver.`, 'AVISO-RECHAZO');
          }
          return json({ ok: true, incidencia_id: incId, rechazo: true });
        }
      }

      await actualizarIncidencia(incId, { opcion_cliente: opcion, estado: 'esperando_aprobacion' });

      // Aviso a Cindy con el MENÚ DE NIVELES para que apruebe
      const menu = `🎚️ *Elegí el nivel para aprobar*\n\n1️⃣ Leve 10% (tope $5)\n2️⃣ Moderado 20% ($8)\n`
        + `3️⃣ Grave 30% ($12)\n4️⃣ Muy grave 45% ($15)\n5️⃣ Sin compensación\n\n`
        + `_Respondé solo el número._`;
      await avisarTelegram(`📋 CLIENTE ELIGIÓ: *${opcion}*\n📦 ${i?.order_reference || ''}\n👤 ${i?.customer_name || ''}\n\n${menu}`);
      const wamid = await enviarTexto(CINDY_WA,
        `📋 ${i?.customer_name || 'Cliente'} eligió: ${opcion.toUpperCase()} (pedido ${i?.order_reference || ''})\n\n` + menu, 'MENU-NIVEL');
      await registrarSaliente(wamid, CINDY_WA, `MENU NIVELES (${opcion})`, i?.order_reference || '');

      return json({ ok: true, incidencia_id: incId, menu_enviado: !!wamid });
    }

    // ---------------------------------------------------------------
    // APROBAR NIVEL (Cindy) → genera el cupón y cierra
    // ---------------------------------------------------------------
    if (accion === 'aprobar_nivel') {
      const incId = Number(b.incidencia_id || 0);
      const nivel = Number(b.nivel || 0);
      if (!incId || !NIVELES[nivel]) return json({ ok: false, error: 'datos' });
      const { data: inc } = await supabase.from('incidencias_entrega').select('*').eq('id', incId).limit(1);
      const i = inc?.[0];
      if (!i) return json({ ok: false, error: 'incidencia_no_existe' });

      let cupon: any = null;
      if (NIVELES[nivel].pct > 0) {
        const ped = i.order_reference ? await datosPedido(i.order_reference) : null;
        cupon = await crearCupon({
          nivel, telefono: i.customer_phone || '', email: ped?.customer_email || null,
          origen: i.tipo === 'cancelacion_enojo' ? 'cancelacion_enojo' : 'contingencia',
          incidencia_id: incId, referencia: i.order_reference,
        });
      }

      await actualizarIncidencia(incId, {
        nivel_aprobado: nivel, aprobado_por: 'cindy',
        cupon_codigo: cupon?.codigo ?? null,
        estado: 'resuelta', resuelto_en: new Date().toISOString(),
        opciones_probadas: [
          ...(Array.isArray(i.opciones_probadas) ? i.opciones_probadas : []),
          { opcion: 'nivel_' + nivel, resultado: NIVELES[nivel].nombre, cuando: await sello(), aprobado_por: 'cindy' },
        ],
      });

      const nombre = primerNombre(i.customer_name);
      if (cupon) {
        const texto = `¡Listo, ${nombre}! 🎁 Tu cupón es *${cupon.codigo}*: *${cupon.pct}% de descuento* `
          + `en el producto que quieras (hasta $${cupon.tope}).\n\n`
          + `✔️ Un solo uso ✔️ Vence en 30 días ✔️ No acumulable ✔️ No aplica al envío\n\n`
          + `Escribilo en el checkout cuando compres 💖 ¡Gracias por la paciencia!`;
        const wamid = await enviarTexto(String(i.customer_phone || ''), texto, 'CUPON');
        await registrarSaliente(wamid, String(i.customer_phone || ''), texto, i.order_reference || '');
      }

      if (i.opcion_cliente === 'reembolso') {
        await supabase.from('reembolsos').insert({
          order_reference: i.order_reference, incidencia_id: incId,
          customer_name: i.customer_name, customer_phone: i.customer_phone,
          monto: Number(b.monto || 0), motivo: i.motivo, metodo: b.metodo || 'wompi',
          estado: 'solicitado',
        });
      }

      await avisarTelegram(`✅ *Caso cerrado* (nivel ${nivel} · ${NIVELES[nivel].nombre})\n`
        + `📦 ${i.order_reference || ''}\n👤 ${i.customer_name || ''}\n`
        + (cupon ? `🎁 Cupón ${cupon.codigo} enviado (${cupon.pct}% · tope $${cupon.tope})` : '🚫 Sin compensación'));

      return json({ ok: true, nivel, cupon: cupon?.codigo ?? null });
    }

    // ---------------------------------------------------------------
    // CANCELACIÓN POR ENOJO (efectivo) → todo en un paso, cupón 45% AUTOMÁTICO
    // ---------------------------------------------------------------
    if (accion === 'cancelar_enojo') {
      const ref = String(b.reference || '');
      const detalle = String(b.detalle || '');
      const ped = await datosPedido(ref);
      if (!ped) return json({ ok: false, error: 'pedido_no_existe' });
      const s = await sello();
      const nombre = primerNombre(ped.customer_name);
      const tel = String(ped.customer_phone || '').replace(/\D/g, '');

      // 1) Devolver el stock
      let devueltos = 0;
      for (const it of (ped.items || [])) {
        const { error } = await supabase.rpc('devolver_stock', { p_id: Number(it.id), p_qty: Number(it.qty || 1) });
        if (!error) devueltos++;
      }

      // 2) Cancelar pedido y despachos (los despachos dejan de estar activos)
      await supabase.from('despachos').update({
        estado_logistico: 'cancelado',
        notas: (b.notas_previas || '') + `\n🚫 CANCELADO POR ENOJO ${s}`,
      }).eq('order_reference', ref);
      await supabase.from('orders').update({ status: 'cancelado', updated_at: new Date().toISOString() }).eq('reference', ref);

      // 3) Ficha del caso (regla ya pre-aprobada por Cindy)
      const incId = await guardarIncidencia({
        order_reference: ref, customer_name: ped.customer_name, customer_phone: tel,
        tipo: 'cancelacion_enojo', motivo: String(b.motivo || 'cliente canceló enojado'),
        detalle, entregador: 'cindy',
        opciones_probadas: [{ opcion: 'cancelar', resultado: 'stock devuelto (' + devueltos + ')', cuando: s }],
        estado: 'esperando_aprobacion', aprobado_por: 'regla: enojo = 45%',
      });

      // 4) Cupón del 45% AUTOMÁTICO (regla del negocio)
      const cupon = await crearCupon({
        nivel: NIVEL_ENOJO, telefono: tel, email: ped.customer_email || null,
        origen: 'cancelacion_enojo', incidencia_id: incId, referencia: ref,
      });

      // 5) Disculpa + cupón al cliente
      const texto = `${nombre}, te debo una disculpa sincera 🙏 No estuvo bien lo que pasó y lo lamento de verdad.\n\n`
        + `Ya *cancelamos la venta* (no se te cobra nada y el producto volvió a estar disponible).\n\n`
        + (cupon ? `Para tu *próxima compra* te dejo un cupón de *${cupon.pct}% de descuento* 🎁\n`
          + `Código: *${cupon.codigo}* (hasta $${cupon.tope})\n`
          + `✔️ Un solo uso ✔️ 30 días ✔️ No aplica al envío\n\n` : '')
        + `Gracias por la paciencia, y ojalá te pueda atender mejor la próxima 💖`;
      const wamid = (await ventanaAbierta(tel)) ? await enviarTexto(tel, texto, 'ENOJO-DISCULPA') : null;
      await registrarSaliente(wamid, tel, texto, ref);

      if (cupon) {
        await actualizarIncidencia(incId, {
          nivel_aprobado: NIVEL_ENOJO, cupon_codigo: cupon.codigo,
          estado: 'resuelta', resuelto_en: new Date().toISOString(),
        });
      }

      await avisarTelegram(
        `🚫 *CANCELACIÓN POR ENOJO*\n\n📦 ${ref}\n👤 ${ped.customer_name || ''}${tel ? ' · ' + tel : ''}\n`
        + `💵 Total: $${Number(ped.total || 0).toFixed(2)}\n📦 Stock devuelto: ${devueltos} producto(s)\n`
        + `🎁 Cupón automático: ${cupon ? cupon.codigo + ' (45%)' : 'no se pudo crear'}\n`
        + (detalle ? `📝 ${detalle}\n` : '')
        + (wamid ? '✅ Cliente avisado con la disculpa.' : '⚠️ Avisale vos al cliente (WhatsApp cerrado).'));
      await enviarTexto(CINDY_WA,
        `🚫 Cancelaste la venta ${ref} por enojo.\n📦 Stock devuelto: ${devueltos}\n`
        + `🎁 Cupón 45% generado: ${cupon?.codigo || 'ERROR'}\n` + (wamid ? '✅ Cliente ya avisado.' : '⚠️ Avisale vos.'),
        'AVISO-ENOJO');

      return json({ ok: true, incidencia_id: incId, stock_devuelto: devueltos, cupon: cupon?.codigo ?? null });
    }

    // ---------------------------------------------------------------
    // Reembolso ya pagado a mano (Cindy lo hizo en Wompi)
    // ---------------------------------------------------------------
    // ===== ESCENARIO 3 · AJUSTE DE PEDIDO (aprobado 20-sep-2026) =====
    // Se saca del pedido el producto que no se puede entregar: vuelve el stock, su
    // tarjeta queda "no disponible", el total se recalcula y, si ya pagó, el cliente
    // elige entre devolución o crédito.
    if (accion === 'ajustar') {
      const ref = String(b.reference || '');
      const items = Array.isArray(b.items) ? b.items : [];
      const motivo = String(b.motivo || 'no disponible');
      if (!ref || !items.length) return json({ ok: false, error: 'faltan datos' }, 400);

      const o = await datosPedido(ref);
      if (!o) return json({ ok: false, error: 'pedido no encontrado' }, 404);

      const { data: rpc } = await supabase.rpc('ajustar_pedido', { p_ref: ref, p_items: items, p_motivo: motivo });
      if (!rpc || rpc.ok === false) return json({ ok: false, error: (rpc && rpc.motivo) || 'no se pudo ajustar' }, 400);

      const pagado = ['pagado', 'aprobado'].includes(String(o.payment_status));
      const nombre = primerNombre(o.customer_name);
      const dif = Number(rpc.descontado || 0);
      const nuevo = Number(rpc.total_nuevo || 0);
      const antes = Number(rpc.total_anterior || 0);
      const prod = items.map((i: { name?: string; id?: number }) => i.name || ('producto #' + i.id)).join(', ');
      const todoFuera = nuevo <= 0.01;

      const incId = await guardarIncidencia({
        order_reference: ref,
        customer_name: o.customer_name, customer_phone: o.customer_phone,
        tipo: 'ajuste', motivo: motivo,
        detalle: 'Producto(s): ' + prod + ' · descontado $' + dif.toFixed(2) + ' · total $' + antes.toFixed(2) + ' → $' + nuevo.toFixed(2) + (todoFuera ? ' (pedido completo)' : ''),
        estado: pagado && !todoFuera ? 'esperando_cliente' : 'resuelto',
        reembolso_monto: dif,
        opciones_probadas: JSON.stringify(items),
      });

      // Mensaje al cliente
      const texto = todoFuera
        ? ('¡Hola ' + nombre + '! 😊 Te cuento algo de tu pedido: el *' + prod + '* se nos dañó justo antes de la entrega 😔\n\n'
           + 'Por eso damos de baja el pedido completo' + (pagado ? ' y te devolvemos el dinero 💛' : ' (no llegaste a pagarlo).') + '\n\nPerdoná el inconveniente, ya te escribo para ver cómo lo resolvemos 💛')
        : (pagado
          ? ('¡Hola ' + nombre + '! 😊 Te cuento algo de tu pedido: el *' + prod + '* se nos dañó justo antes de la entrega 😔\n\n'
             + 'Como eso ya lo tenías pagado, decime qué preferís:\n'
             + '*1)* Te devuelvo la diferencia (*$' + dif.toFixed(2) + '*) · *2)* Te dejo un crédito por $' + dif.toFixed(2) + ' para tu próxima compra 💛')
          : ('¡Hola ' + nombre + '! 😊 Te cuento algo de tu pedido: el *' + prod + '* se nos dañó justo antes de la entrega 😔 '
             + 'Por eso lo sacamos y te queda un total de *$' + nuevo.toFixed(2) + '* en vez de $' + antes.toFixed(2) + '.\n\n'
             + 'El resto de tu pedido va normal 📅 ¿Te parece bien? Cualquier cosa escribime 💛'));

      await enviarTexto(o.customer_phone, texto, 'AJUSTE');

      // Si no queda nada por entregar: el pedido se cierra (y se registra el reembolso si pagó)
      if (todoFuera) {
        await supabase.from('orders').update({ status: 'cancelado', updated_at: new Date().toISOString() }).eq('reference', ref);
        await supabase.from('despachos').update({ estado_logistico: 'cancelado', updated_at: new Date().toISOString() })
          .eq('order_reference', ref).neq('estado_logistico', 'no-disponible');
        if (pagado) {
          await supabase.from('reembolsos').insert({
            order_reference: ref, incidencia_id: incId, customer_name: o.customer_name,
            customer_phone: o.customer_phone, monto: Number(antes.toFixed(2)),
            motivo: 'producto no disponible — pedido completo', metodo: 'wompi', estado: 'solicitado',
          });
        }
      }

      const aviso = '✂️ *Ajuste de pedido*: ' + o.customer_name + ' · ' + o.customer_phone
        + '\nPedido ' + ref + '\nSe sacó: ' + prod + '\nDescontado: $' + dif.toFixed(2) + ' · Total nuevo: $' + nuevo.toFixed(2)
        + (todoFuera ? '\n\n⚠️ Se dio de baja el pedido completo.' : (pagado ? '\n\n💳 Ya estaba pagado: le mandé el menú (1 devolución / 2 crédito).' : '\n\n✅ Sin plata de por medio: paga el total ajustado al retirar.'));
      await avisarTelegram(aviso);
      await enviarTexto(CINDY_WA, aviso, 'AJUSTE-AVISO');

      return json({ ok: true, incidencia_id: incId, descontado: dif, total_nuevo: nuevo, pagado, todo_fuera: todoFuera });
    }

    // El cliente eligió qué hacer con la diferencia (1 = devolución · 2 = crédito)
    if (accion === 'ajuste_opcion') {
      const incId = Number(b.incidencia_id || 0);
      const op = String(b.opcion || '');
      if (!incId) return json({ ok: false, error: 'falta incidencia_id' }, 400);
      const { data: inc } = await supabase.from('incidencias_entrega').select('*').eq('id', incId).limit(1);
      const i = inc && inc[0];
      if (!i) return json({ ok: false, error: 'caso no encontrado' }, 404);
      const o = await datosPedido(i.order_reference);
      const dif = Number(i.reembolso_monto || 0);
      const nombre = primerNombre(i.customer_name);

      if (op === '1') {
        await supabase.from('reembolsos').insert({
          order_reference: i.order_reference, incidencia_id: incId, customer_name: i.customer_name,
          customer_phone: i.customer_phone, monto: dif, motivo: 'ajuste de pedido — pidió devolución',
          metodo: 'wompi', estado: 'solicitado',
        });
        await actualizarIncidencia(incId, { estado: 'resuelto', opcion_cliente: 'reembolso', respuesta_cliente: 'devolucion', resuelto_en: new Date().toISOString() });
        await enviarTexto(i.customer_phone, '¡Listo, ' + nombre + '! 💛 Te devolvemos *$' + dif.toFixed(2) + '* por el producto que no pudimos entregar. Cindy lo procesa y te aviso apenas esté 🙂💛', 'AJUSTE-DEV');
        await avisarTelegram('💸 *Reembolso por ajuste*: ' + i.customer_name + ' · $' + dif.toFixed(2) + '\nPedido ' + i.order_reference + '\nPagarlo a mano en Wompi y marcarlo en Contingencias.');
        await enviarTexto(CINDY_WA, '💸 *Devolución pedida* (ajuste)\n' + i.customer_name + ' · $' + dif.toFixed(2) + '\nPedido ' + i.order_reference + '\n→ Pagala en Wompi y marcala en el panel.', 'AJUSTE-DEV-C');
      } else if (op === '2') {
        const codigo = nuevoCodigo(2);
        await supabase.from('cupones').insert({
          codigo, tipo: 'credito', valor: dif, tope: dif, cliente_telefono: i.customer_phone,
          origen: 'ajuste', incidencia_id: incId, aprobado_por: 'cindy',
          expira_en: new Date(Date.now() + 30 * 86400000).toISOString(),
        });
        await actualizarIncidencia(incId, { estado: 'resuelto', opcion_cliente: 'credito', respuesta_cliente: 'credito', cupon_codigo: codigo, cupon_descuento: dif, resuelto_en: new Date().toISOString() });
        await enviarTexto(i.customer_phone, '¡Listo, ' + nombre + '! 💛 Te dejé un *crédito de $' + dif.toFixed(2) + '* para tu próxima compra.\n\nTu código es *' + codigo + '* — lo escribís en el checkout y se te descuenta. Vale 30 días 🙂', 'AJUSTE-CR');
        await avisarTelegram('🎟️ *Crédito entregado* (ajuste): ' + i.customer_name + ' · $' + dif.toFixed(2) + ' · código ' + codigo);
        await enviarTexto(CINDY_WA, '🎟️ Cliente eligió *crédito* por el ajuste\n' + i.customer_name + ' · $' + dif.toFixed(2) + '\nCódigo ' + codigo, 'AJUSTE-CR-C');
      } else {
        return json({ ok: false, error: 'opción no válida' }, 400);
      }

      // 🧾 NOTA DE CRÉDITO por correo (decisión 4a): constancia del ajuste
      if (o && o.customer_email && dif > 0) {
        const nota = '<div style="font-family:system-ui,sans-serif;max-width:560px;color:#3b2b28;">'
          + '<h2 style="color:#c2574a;margin:0 0 10px;">Nota de crédito — BARATUSS</h2>'
          + '<p>Cliente: <b>' + (i.customer_name || '') + '</b><br>Pedido: <b>' + i.order_reference + '</b><br>Fecha: ' + (await sello()) + '</p>'
          + '<p>Por el producto que no pudimos entregar, se ajustó tu pedido por un monto de <b>$' + dif.toFixed(2) + '</b> '
          + (op === '1' ? '(se te devuelve el dinero)' : '(acreditado para tu próxima compra)') + '.</p>'
          + '<p style="font-size:13px;color:#8a6b66;">Este documento respalda el ajuste de tu pedido. Cualquier duda, escribinos al WhatsApp 6285-2631 💛</p></div>';
        try {
          await fetch('https://lizybztwnlrlvsrmgnug.functions.supabase.co/pagos-noshow', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + SERVICE_KEY },
            body: JSON.stringify({ accion: 'enviar-correo', destino: o.customer_email, asunto: 'Nota de crédito de tu pedido ' + i.order_reference, html: nota }),
          });
        } catch (e) { console.log('nota de credito: no se pudo enviar', String(e)); }
      }

      return json({ ok: true, opcion: op, monto: dif });
    }

    if (accion === 'reembolso_pagado') {
      const id = Number(b.reembolso_id || 0);
      if (!id) return json({ ok: false, error: 'datos' });
      await supabase.from('reembolsos').update({
        estado: 'pagado', pagado_en: new Date().toISOString(), aprobado_por: 'cindy',
      }).eq('id', id);
      await actualizarIncidencia(Number(b.incidencia_id || 0), { estado: 'resuelta', resuelto_en: new Date().toISOString() });
      return json({ ok: true });
    }

    // ---------------------------------------------------------------
    // Reenviar a Cindy el menú de niveles
    // ---------------------------------------------------------------
    if (accion === 'pedir_nivel') {
      const incId = Number(b.incidencia_id || 0);
      const { data: inc } = await supabase.from('incidencias_entrega').select('*').eq('id', incId).limit(1);
      const i = inc?.[0];
      if (!i) return json({ ok: false, error: 'incidencia_no_existe' });
      const texto = `🎚️ *${i.customer_name || 'Cliente'}* eligió: ${(i.opcion_cliente || 'sin elegir').toUpperCase()}\n`
        + `📦 ${i.order_reference || ''}\n\n1️⃣ Leve 10%\n2️⃣ Moderado 20%\n3️⃣ Grave 30%\n4️⃣ Muy grave 45%\n5️⃣ Sin compensación\n\n_Respondé el número._`;
      const wamid = await enviarTexto(CINDY_WA, texto, 'MENU-NIVEL');
      await registrarSaliente(wamid, CINDY_WA, texto, i.order_reference || '');
      return json({ ok: true, menu_enviado: !!wamid });
    }

    // =====================================================================
    // 📍 CASO 2 (22-sep-2026): CAMBIO DE PUNTO DE ENTREGA
    // Reglas de Cindy: 2 h en puntos fijos · 24 h general · si la compra es
    // 1 día antes ya no aplica · EXCEPCIÓN: si el paquete todavía no salió,
    // se acepta igual ✅
    // =====================================================================
    if (accion === 'cambiar_punto') {
      const ref = String(b.reference || '').trim();
      const nuevoPunto = String(b.nuevo_punto || '').trim();
      const nuevoDestino = String(b.nuevo_destino || '').trim();   // ej: "Jue — Plaza Merliot (17:00-19:00)"
      const motivo = String(b.motivo || '').trim();
      const soloAvisar = b.solo_avisar === true;                   // "el paquete ya salió": avisar que no vaya
      if (!ref || (!nuevoPunto && !soloAvisar)) return json({ ok: false, error: 'faltan datos' }, 400);

      const o = await datosPedido(ref);
      if (!o) return json({ ok: false, error: 'pedido no encontrado' }, 404);
      const estadoPedido = String(o.status || '');
      if (['entregado', 'cancelado'].includes(estadoPedido)) {
        return json({ ok: false, error: 'El pedido ya está ' + estadoPedido + ': no se puede cambiar el punto' }, 400);
      }

      const { data: ds } = await supabase.from('despachos')
        .select('id, estado_logistico, destino, notas')
        .eq('order_reference', ref);
      const filas = Array.isArray(ds) ? ds : [];
      const YA_SALIO = ['salio', 'entregado', 'no-show', 'no-retirado', 'reembolsado'];
      const yaSalio = filas.some((d) => YA_SALIO.includes(String(d.estado_logistico || '')));

      const nombre = primerNombre(o.customer_name);

      // 👉 El paquete ya salió: se avisa a la clienta para que NO vaya y se pasa a la próxima salida
      if (yaSalio && !soloAvisar) {
        return json({
          ok: false, motivo: 'ya_salio',
          error: 'El paquete ya salió a entrega. Avisale YA a la clienta para que no vaya '
            + '(podés usar el botón "Avisar: no vayas" y se pasa a la próxima salida).',
          destino_actual: filas[0]?.destino || '',
        }, 409);
      }
      if (yaSalio && soloAvisar) {
        const texto = '¡Hola ' + nombre + '! 😊 Te aviso algo importante: el paquete *ya salió* '
          + 'para *' + (filas[0]?.destino || o.delivery_point || 'el punto') + '* 📦\n\n'
          + 'Si ya no te queda cómodo, *no vayas* 🙏 — decime a qué punto querés que te lo pase '
          + 'y lo mandamos en la próxima salida ✅';
        await enviarTexto(o.customer_phone, texto, 'CAMBIO-PUNTO-AVISO');
        const incAviso = await guardarIncidencia({
          order_reference: ref, customer_name: o.customer_name, customer_phone: o.customer_phone,
          tipo: 'cambio_punto', motivo: motivo || 'pidió cambio y ya había salido',
          detalle: 'AVISO "no vayas" enviado · destino actual: ' + (filas[0]?.destino || '—'),
          estado: 'resuelto', opciones_probadas: JSON.stringify(['aviso no vayas']),
        });
        await avisarTelegram('📍 AVISO "NO VAYAS" · ' + ref
          + '\nCliente: ' + (o.customer_name || '—')
          + '\n(Avisado por el panel · se pasa a la próxima salida)');
        return json({ ok: true, aviso_enviado: true, incidencia: incAviso });
      }

      // ✅ El paquete NO ha salido: se cambia el punto
      const destinoFinal = nuevoDestino || nuevoPunto;
      const notaNueva = ((filas[0]?.notas ? String(filas[0].notas) + ' | ' : '')
        + '📍 Cambio de punto a ' + destinoFinal + (motivo ? ' (' + motivo + ')' : '')).slice(-900);

      const { error: e1 } = await supabase.from('despachos')
        .update({ destino: destinoFinal, notas: notaNueva, updated_at: new Date().toISOString() })
        .eq('order_reference', ref);
      if (e1) return json({ ok: false, error: 'despachos: ' + e1.message }, 500);

      const { error: e2 } = await supabase.from('orders')
        .update({ delivery_point: nuevoPunto || destinoFinal, updated_at: new Date().toISOString() })
        .eq('reference', ref);
      if (e2) return json({ ok: false, error: 'orders: ' + e2.message }, 500);

      const textoCli = '¡Hola ' + nombre + '! 😊 Ya te cambié el punto de entrega ✅\n\n'
        + '📍 Ahora te esperamos en: *' + destinoFinal + '*\n\n'
        + 'Te aviso por acá antes de la entrega 💛';
      await enviarTexto(o.customer_phone, textoCli, 'CAMBIO-PUNTO');

      const incId = await guardarIncidencia({
        order_reference: ref, customer_name: o.customer_name, customer_phone: o.customer_phone,
        tipo: 'cambio_punto', motivo: motivo || 'la clienta pidió otro punto',
        detalle: 'De ' + (o.delivery_point || '—') + ' → ' + destinoFinal
          + (yaSalio ? ' (el paquete NO había salido ✅)' : ''),
        estado: 'resuelto', opciones_probadas: JSON.stringify({ nuevoPunto, nuevoDestino }),
      });

      await avisarTelegram('📍 CAMBIO DE PUNTO · ' + ref
        + '\nDe: ' + (o.delivery_point || '—')
        + '\nA: ' + destinoFinal
        + '\nCliente: ' + (o.customer_name || '—')
        + (motivo ? '\nMotivo: ' + motivo : ''));

      return json({ ok: true, destino: destinoFinal, incidencia: incId, puntiado: nuevoPunto });
    }

    return json({ ok: false, error: 'accion_desconocida', accion }, 400);
  } catch (e) {
    console.log('ERROR contingencia:', String(e));
    return json({ ok: false, error: String(e).slice(0, 300) });
  }
});
