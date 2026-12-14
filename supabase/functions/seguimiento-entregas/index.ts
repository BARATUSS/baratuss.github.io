// BARATUSS — Seguimiento automático de entregas EN LA NUBE (no depende de ninguna PC)
// Corre por cron de Supabase cada 5 minutos. Envía: agradecimiento (plantilla), recordatorio
// día antes (mañana y tarde), confirmación 2h antes, resumen go/no-go a Cindy, y libera reservas.
import { serve } from 'https://deno.land/std@0.177.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const supabase = createClient(
  Deno.env.get('SUPABASE_URL') || '',
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
);
const WA_TOKEN = Deno.env.get('META_WA_TOKEN') || '';
const PHONE_ID = Deno.env.get('META_PHONE_ID') || '';
const TG_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') || '';
const TG_CHATS = (Deno.env.get('TELEGRAM_CHAT_ID') || '').split(',').map(s => s.trim()).filter(Boolean);
const CINDY_WA = '50376626575';   // WhatsApp de Cindy (avisos go/no-go)
const MS_DIA = 86400000;

// Plantillas por paso: PRIMERO la versión corregida (emojis y acentos bien) y, mientras Meta
// la revisa, la versión anterior que ya está aprobada. Así el cambio es automático y sin
// ventana sin mensajes: si la nueva todavía no está aprobada, Meta la rechaza y se usa la vieja.
const PLANTILLAS: Record<string, string[]> = {
  // Se prueba en orden: la última versión corregida (v3), después v2 y al final la vieja.
  // ⚠️ Las versiones viejas tienen los emojis rotos (?): apenas Meta apruebe las v3,
  // el sistema las usa solo, sin tocar nada más.
  agradecimiento: ['pedido_confirmado_baratuss_v4', 'pedido_confirmado_baratuss_v3', 'pedido_confirmado_baratuss_v2', 'pedido_confirmado_baratuss'],
  recordatorio: ['recordatorio_entrega_botones', 'recordatorio_entrega_baratuss_v3', 'recordatorio_entrega_baratuss_v2', 'recordatorio_entrega_baratuss'],
  confirmacion: ['confirmacion_entrega_botones', 'recordatorio_entrega_baratuss_v3', 'recordatorio_entrega_baratuss_v2', 'recordatorio_entrega_baratuss'],
  retiro: ['pedido_listo_retiro_baratuss_v3', 'pedido_listo_retiro_baratuss_v2', 'pedido_listo_retiro_baratuss'],
  gracias: ['gracias_entrega_baratuss'],
};

// ===== utilidades =====
function ahoraSV(): Date { return new Date(Date.now() - 6 * 3600000); }  // hora local El Salvador

function normalizarTel(tel: string): string {
  let t = (tel || '').replace(/\D/g, '');
  if (t.startsWith('0')) t = '503' + t.slice(1);
  if (t.length === 8) t = '503' + t;
  return t;
}

// Devuelve el wamid (identificador del mensaje en Meta) o null si falló.
// El wamid es lo que permite después saber si el mensaje LLEGÓ (Meta manda el estado después).
async function enviarPlantilla(tel: string, plantilla: string, params: string[], etiqueta = ''): Promise<string | null> {
  if (!WA_TOKEN || !PHONE_ID) return null;
  try {
    const r = await fetch('https://graph.facebook.com/v21.0/' + PHONE_ID + '/messages', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + WA_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp', to: normalizarTel(tel), type: 'template',
        template: {
          name: plantilla, language: { code: 'es' },
          components: [{ type: 'body', parameters: params.map(p => ({ type: 'text', text: String(p) })) }]
        }
      })
    });
    const d = await r.json();
    const wamid = d?.messages?.[0]?.id ? String(d.messages[0].id) : null;
    console.log('PLANTILLA', plantilla, '->', tel, etiqueta, wamid ? 'OK' : JSON.stringify(d).slice(0, 180));
    return wamid;
  } catch (e) { console.log('error plantilla', String(e)); return null; }
}

// Prueba las versiones en orden (corregida y, si falla, la aprobada anterior)
type Envio = { wamid: string; plantilla: string; texto?: string };

async function enviarConRespaldo(tel: string, paso: string, params: string[], etiqueta = '',
                                extra: string[] = []): Promise<Envio | null> {
  const candidatas = PLANTILLAS[paso] || [paso];
  for (const p of candidatas) {
    // Las v4 llevan un parámetro más (la entrega). Las viejas, no: si se las mandamos,
    // Meta las rechaza. Así cada versión recibe exactamente lo que espera.
    /* Cada plantilla tiene su propio número de variables:
       · recordatorio_entrega_botones → nombre, fecha, lugar
       · confirmacion_entrega_botones → nombre, lugar
       · v4 → lleva un parámetro más (la entrega)
       · las viejas → las tres de siempre */
    let usar = params;
    if (p === 'confirmacion_entrega_botones') usar = [params[0], params[2] || params[1]];
    else if (p === 'recordatorio_entrega_botones') usar = [params[0], params[1], params[2]];
    else if (p.includes('_v4') && extra.length) usar = params.concat(extra);
    const wamid = await enviarPlantilla(tel, p, usar, etiqueta);
    if (wamid) return { wamid, plantilla: p, texto: '(plantilla: ' + p + ')' };
  }
  return null;
}

// ¿El cliente nos escribió en las últimas 24 h? Si sí, se le puede mandar TEXTO LIBRE
// (mensaje natural, con emojis, sin depender de que Meta apruebe una plantilla).
async function ventanaAbierta(tel: string): Promise<boolean> {
  try {
    const desde = new Date(Date.now() - 24 * 3600000).toISOString();
    const { data } = await supabase.from('wa_mensajes')
      .select('id')
      .eq('telefono', normalizarTel(tel))
      .eq('direccion', 'entrante')
      .gte('creado_en', desde)
      .limit(1);
    return !!(data && data.length);
  } catch (_e) { return false; }
}

async function enviarTexto(tel: string, texto: string, etiqueta = ''): Promise<string | null> {
  if (!WA_TOKEN || !PHONE_ID) return null;
  try {
    const r = await fetch('https://graph.facebook.com/v21.0/' + PHONE_ID + '/messages', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + WA_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp', to: normalizarTel(tel), type: 'text',
        text: { preview_url: false, body: texto }
      })
    });
    const d = await r.json();
    const wamid = d?.messages?.[0]?.id ? String(d.messages[0].id) : null;
    console.log('TEXTO', etiqueta, '->', tel, wamid ? 'OK' : JSON.stringify(d).slice(0, 160));
    return wamid;
  } catch (e) { console.log('error texto', String(e)); return null; }
}

// Mensajes con voz BARATUSS: cercanos, alegres, con emojis (se usan con la ventana abierta)
function textoNatural(paso: string, nombre: string, ref: string, monto: string,
                      fecha: string, destino: string): string {
  if (paso === 'agradecimiento') {
    return '🎉 ¡Gracias por tu compra, ' + nombre + '! 💖\n\n'
      + '📦 Pedido: ' + ref + '\n💵 Total: ' + monto + '\n'
      + '📅 Entrega: ' + destino + '\n\n'
      + 'Ya lo estamos preparando. Te escribo también el día antes para confirmar. '
      + '¡Gracias por apoyar a BARATUSS! 🙌';
  }
  if (paso === 'recordatorio') {
    return '¡Hola ' + nombre + '! 👋 Te recuerdo tu entrega de BARATUSS:\n\n'
      + '📅 ' + fecha + '\n📍 ' + destino + '\n\n'
      + '¿Me confirmás? Respondé *CONFIRMAR* y te espero 🛍️ '
      + 'o *REPROGRAMAR* si te queda mejor otro día. 😊';
  }
  if (paso === 'gracias') {
    return '¡Gracias por tu compra, ' + nombre + '! 💖 Esperamos que la disfrutes 🛍️\n\n'
      + 'Si te gustó, etiquetános en Instagram (@baratuss_sv) — nos ayuda un montón 📸\n\n'
      + 'Cualquier cosa que necesites, escribinos por acá 😊';
  }
  if (paso === 'confirmacion') {
    return '¡Hola ' + nombre + '! ⏰ Ya casi nos vemos:\n\n📍 ' + destino
      + '\n\n¡Te espero! 🛍️ Si necesitás algo, escribime por acá.';
  }
  return '';
}

// Envía el paso: si el cliente ya escribió (ventana de 24 h) manda TEXTO natural;
// si no, usa la plantilla aprobada (única forma fuera de la ventana).
/* Botones para apretar (sólo dentro de la ventana de 24 h). */
function botonesDe(paso: string): { id: string; titulo: string }[] {
  if (paso === 'confirmacion') return [{ id: 'conf_si', titulo: '✅ Sí, ahí estaré' }, { id: 'conf_no', titulo: '🔁 Quiero cambiar' }];
  if (paso === 'recordatorio') return [{ id: 'conf_si', titulo: '✅ Confirmo' }, { id: 'conf_no', titulo: '🔁 Cambiar día' }];
  return [];
}

async function enviarBotones(tel: string, texto: string, botones: { id: string; titulo: string }[], etiqueta = ''): Promise<string | null> {
  if (!WA_TOKEN || !PHONE_ID) return null;
  try {
    const r = await fetch(`https://graph.facebook.com/v21.0/${PHONE_ID}/messages`, {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + WA_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: normalizarTel(tel),
        type: 'interactive',
        interactive: {
          type: 'button',
          body: { text: texto },
          action: { buttons: botones.slice(0, 3).map(x => ({ type: 'reply', reply: { id: x.id, title: String(x.titulo).slice(0, 20) } })) },
        },
      }),
    });
    const d = await r.json();
    const wamid = d?.messages?.[0]?.id ? String(d.messages[0].id) : null;
    console.log('WA BTN', etiqueta, wamid ? 'OK' : JSON.stringify(d).slice(0, 160));
    return wamid;
  } catch (e) { console.log('error WA btn', String(e)); return null; }
}

async function enviarPaso(tel: string, paso: string, params: string[], etiqueta: string,
                          natural: string, extra: string[] = []): Promise<Envio | null> {
  if (natural && await ventanaAbierta(tel)) {
    /* Con la ventana abierta se manda con BOTONES: la clienta sólo aprieta. */
    const btn = botonesDe(paso);
    const wamid = btn.length ? await enviarBotones(tel, natural, btn, etiqueta) : await enviarTexto(tel, natural, etiqueta);
    if (wamid) return { wamid, plantilla: 'texto-libre', texto: natural };
  }
  return await enviarConRespaldo(tel, paso, params, etiqueta, extra);
}

// Registra el saliente en la bitácora con su wamid: así el webhook puede actualizar
// "entregado / leído / falló" cuando Meta manda el estado (sin esto no se sabe si llegó).
async function registrarSaliente(wamid: string | null, tel: string, plantilla: string, ref: string,
                                 contenido = '') {
  if (!wamid) return;
  try {
    await supabase.from('wa_mensajes').insert({
      wa_message_id: wamid,
      telefono: normalizarTel(tel),
      // Si el mensaje se mandó como TEXTO LIBRE, se guarda el texto real (historial completo)
      texto: contenido || ('(plantilla: ' + plantilla + ')'),
      tipo: 'template',
      direccion: 'saliente',
      order_reference: ref || null,
      atendido_por: 'seguimiento-entregas',
      estado_entrega: 'sent',
      wa_timestamp: new Date().toISOString()
    });
  } catch (_e) { /* no rompe el envío si falla el registro */ }
}

async function avisarTG(texto: string) {
  if (!TG_TOKEN) return;
  for (const chat of TG_CHATS) {
    try {
      await fetch('https://api.telegram.org/bot' + TG_TOKEN + '/sendMessage', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chat, text: texto, disable_web_page_preview: true })
      });
    } catch (_e) { /* silencio */ }
  }
}

function proximaFecha(diaSemana: number, base: Date): Date {
  // 0 = HOY (si el día de entrega es hoy, la fecha es hoy).
  // ⚠️ Antes esto forzaba dias=7 cuando coincidía el día → el sistema creía que la entrega
  // era la semana siguiente y por eso el aviso de "1 hora antes" NUNCA se enviaba.
  const dias = (diaSemana - base.getUTCDay() + 7) % 7;
  return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + dias));
}

function fechaBloque(destino: string, createdAt: string): Date | null {
  const d = (destino || '').toLowerCase();
  let base = ahoraSV();
  if (createdAt) {
    const c = new Date(createdAt);
    if (!isNaN(c.getTime())) base = new Date(c.getTime() - 6 * 3600000);
  }
  if (d.includes('mié') || d.includes('mie')) return proximaFecha(3, base);   // 3 = miércoles
  if (d.includes('sáb') || d.includes('sab')) return proximaFecha(6, base);   // 6 = sábado
  return null;
}

function horaInicio(destino: string): number {
  const d = String(destino || '');
  /* 1) La hora EXACTA que eligió la clienta: "… (09:00-12:00) · 09:00" */
  const exacta = d.match(/·\s*(\d{1,2}):(\d{2})\s*$/);
  if (exacta) return Number(exacta[1]) + Number(exacta[2]) / 60;
  /* 2) Si viene solo el rango, se toma la apertura: "(14:00-16:00)" */
  const rango = d.match(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/);
  if (rango) return Number(rango[1]) + Number(rango[2]) / 60;
  return 8;
}

// "sábado 19 de septiembre" — se usa en los mensajes naturales (más humano que 19/09/2026)
function fechaBonita(f: Date): string {
  const dias = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
                 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  return dias[f.getUTCDay()] + ' ' + f.getUTCDate() + ' de ' + meses[f.getUTCMonth()];
}

function fmtFecha(f: Date): string {
  const dd = String(f.getUTCDate()).padStart(2, '0');
  const mm = String(f.getUTCMonth() + 1).padStart(2, '0');
  return dd + '/' + mm + '/' + f.getUTCFullYear();
}

// Datos de la orden asociada: el monto y si está PAGADA.
// Un pedido de tarjeta abandonado (sin pagar) todavía NO es una compra: no se agradece ni se
// recuerda hasta que Meta/Wompi confirma el pago (antes se saludaba igual: se creaba el despacho
// al iniciar el pago, no al pagarlo).
async function datosOrden(ref: string): Promise<{ monto: string; pagado: boolean; existe: boolean; responsable_telefono: string; menor_nombre: string }> {
  const { data } = await supabase.from('orders')
    .select('total, payment_status, payment_method, status, responsable_telefono, menor_nombre').eq('reference', ref).limit(1).maybeSingle();
  // Sin pedido asociado = despacho huérfano (el pago falló y se borró el pedido). NO se le escribe
  // a nadie por una compra que no existe.
  if (!data) return { monto: '—', pagado: false, existe: false, responsable_telefono: '', menor_nombre: '' };
  const estado = String(data.payment_status || '').toLowerCase();
  const sinPagar = ['pendiente', 'rechazado', 'cancelado', 'fallido'].includes(estado);
  return {
    monto: '$' + Number(data.total || 0).toFixed(2),
    pagado: !sinPagar,
    existe: true,
    responsable_telefono: String(data.responsable_telefono || ''),
    menor_nombre: String(data.menor_nombre || ''),
  };
}

async function marcar(despId: number, notas: string, marca: string) {
  const nuevas = ((notas || '') + '\n' + marca).trim().slice(-4000);
  await supabase.from('despachos').update({ notas: nuevas }).eq('id', despId);
  return nuevas;
}

// Marca TODOS los despachos del mismo pedido (un pedido con varios productos = varios despachos,
// pero el cliente debe recibir UN solo mensaje por pedido)
async function marcarPedido(ref: string, notas: string, marca: string) {
  const nuevas = ((notas || '') + '\n' + marca).trim().slice(-4000);
  if (ref) await supabase.from('despachos').update({ notas: nuevas }).eq('order_reference', ref);
  return nuevas;
}

// ANTI-DUPLICADO ATÓMICO: reclama el pedido ANTES de enviar.
// Un solo UPDATE ... WHERE notas NOT LIKE '%MARCA%' RETURNING id: si dos ejecuciones coinciden
// (dos relojes, o el aviso instantáneo del checkout + el reloj), solo UNA escribe filas.
// La que recibe 0 filas NO envía. Así la carrera queda cerrada en la base, no en el código.
async function reclamarPedido(ref: string, notas: string, marca: string, guarda: string): Promise<boolean> {
  if (!ref) return false;
  const nuevas = ((notas || '') + '\n' + marca).trim().slice(-4000);
  const { data, error } = await supabase.from('despachos')
    .update({ notas: nuevas })
    .eq('order_reference', ref)
    .or('notas.is.null,notas.not.like.%' + guarda + '%')
    .select('id');
  if (error) { console.log('reclamo error', guarda, JSON.stringify(error).slice(0, 150)); return false; }
  return !!(data && data.length);
}

// Si el envío falla después de reclamar, se devuelve la marca para que el próximo ciclo reintente
async function devolverReclamo(ref: string, notas: string) {
  if (!ref) return;
  await supabase.from('despachos').update({ notas }).eq('order_reference', ref);
}

// ===== proceso principal =====
serve(async (_req) => {
  const hoy = ahoraSV();
  const hoyStr = fmtFecha(hoy);
  const hora = hoy.getUTCHours();
  const resumen = new Map<string, { total: number; conf: number; destino: string }>();
  // Para el go/no-go: guardamos los pedidos de cada bloque, así se marca ANTES de avisar
  const resumenGrupo = new Map<string, { ref: string; notas: string }[]>();
  const log: string[] = [];

  // 0. Liberar reservas vencidas (libera productos que nadie terminó de comprar)
  try {
    const { data } = await supabase.rpc('liberar_reservas_vencidas');
    if (data) log.push('reservas liberadas: ' + data);
  } catch (_e) { /* silencio */ }

  const { data: despachos } = await supabase
    .from('despachos')
    .select('id, order_reference, customer_name, customer_phone, destino, notas, estado_logistico, created_at')
    .neq('estado_logistico', 'entregado')
    // ⚠️ CONTINGENCIAS (2026-09-18): los despachos en contingencia, reprogramados, cancelados
    // o reembolsados NO reciben recordatorios de la fecha vieja (los maneja la EF `contingencia`).
    // Se excluyen los que están fuera del flujo normal (planes 2 y 3)
    .not('estado_logistico', 'in', '("contingencia","reprogramado","cancelado","reembolsado","no-show","no-retirado","vencido","no-disponible")')
    .order('id', { ascending: false })
    .limit(50);

  // ANTI-DUPLICADO: un pedido con varios productos genera varios despachos,
  // pero el cliente debe recibir UN solo mensaje por pedido y por tipo.
  const pedidosAgrad = new Set<string>();
  const pedidosRecAM = new Set<string>();
  const pedidosRecPM = new Set<string>();
  const pedidosConf2h = new Set<string>();
  // ============================================================
  // (0) AGRADECIMIENTO SIEMPRE — también si el pedido está en contingencia.
  //     El "gracias por tu compra" no depende de la entrega: sale igual.
  // ============================================================
  try {
    const { data: porAgradecer } = await supabase
      .from('despachos')
      .select('id, order_reference, customer_name, customer_phone, destino, notas, created_at')
      .not('notas', 'ilike', '%AGRAD%')
      .not('estado_logistico', 'in', '("cancelado","reembolsado")')
      .order('id', { ascending: false })
      .limit(40);
    for (const d of porAgradecer || []) {
      const ref = d.order_reference || '';
      if (!ref || pedidosAgrad.has(ref)) continue;
      const tel = d.customer_phone || '';
      if (!tel) continue;
      const orden = await datosOrden(ref);
      if (!orden.existe) continue;
      const notas = d.notas || '';
      const nombre = String(d.customer_name || 'cliente').split(' ')[0];
      const destino = d.destino || 'tu punto de entrega';
      if (await reclamarPedido(ref, notas, '📤 AGRAD ' + sello, 'AGRAD')) {
        const env = await enviarPaso(tel, 'agradecimiento', [nombre, ref, orden.monto], 'AGRADECIMIENTO',
          textoNatural('agradecimiento', nombre, ref, orden.monto, '', destino), ['Sáb 19/09 · ' + destino]);
        if (env) {
          await registrarSaliente(env.wamid, tel, env.plantilla, ref, env.texto || '');
          pedidosAgrad.add(ref);
          log.push('AGRAD(temprano) -> ' + tel + ' [' + env.plantilla + ']');
        } else {
          await devolverReclamo(ref, notas);
        }
      }
    }
  } catch (e) { log.push('AGRAD pase: ' + String(e).slice(0, 80)); }

  for (const d of despachos || []) {
    const n = d.notas || '';
    const r = d.order_reference || '';
    if (!r) continue;
    if (n.includes('AGRAD')) pedidosAgrad.add(r);
    if (n.includes('RECORD-AM')) pedidosRecAM.add(r);
    if (n.includes('RECORD-PM')) pedidosRecPM.add(r);
    if (n.includes('CONF-2H')) pedidosConf2h.add(r);
  }

  for (const d of despachos || []) {
    const tel = d.customer_phone;
    const notas0 = d.notas || '';
    const notas = notas0;
    const nombre = String(d.customer_name || 'cliente').split(' ')[0];
    const ref = d.order_reference || '';
    const destino = d.destino || 'tu punto de entrega';
    const fecha = fechaBloque(destino, d.created_at);
    if (!tel || !fecha) continue;
    // Un pedido sin pagar (tarjeta abandonada) aún no es una compra: se espera al pago.
    // Y un despacho sin pedido (el pago falló y se borró el pedido) no se toca: no se le escribe
    // a nadie por una compra que no existe.
    const orden = await datosOrden(ref);
    if (!orden.existe) continue;
    if (!orden.pagado) continue;
    const fechaStr = fmtFecha(fecha);
    const fechaLarga = fechaBonita(fecha);
    const hi = horaInicio(destino);
    const sello = hoy.toISOString().slice(0, 16).replace('T', ' ');

    /* ¿La clienta ya contestó? Si dijo que sí, que no, que no puede o canceló
       DESPUÉS del último reagendamiento, no se le mandan más recordatorios ni
       la confirmación de 2 horas. Antes se le seguían mandando y esos avisos
       tapaban su respuesta en la bitácora (por eso no salía en Confirmados). */
    const corte = Math.max(notas.lastIndexOf('REAG-OK'), notas.lastIndexOf('REAG-DIA'));
    const cola = corte >= 0 ? notas.slice(corte + 7) : notas;
    const yaContesto = /✅\s*CONF|CONF-SI|RESP-CONF|NO-PODRA|NO_PODRA|REPROG|CANCELADO|CONF-NO/i.test(cola);

    // (1) AGRADECIMIENTO (uno solo por PEDIDO, aunque tenga varios productos)
    if (!notas.includes('AGRAD') && !pedidosAgrad.has(ref)) {
      const monto = orden.monto;
      if (await reclamarPedido(ref, notas, '📤 AGRAD ' + sello, 'AGRAD')) {
        const env = await enviarPaso(tel, 'agradecimiento', [nombre, ref, monto], 'AGRADECIMIENTO',
          textoNatural('agradecimiento', nombre, ref, monto, '', destino), ['Sáb 19/09 · ' + destino]);
        if (env) {
          await registrarSaliente(env.wamid, tel, env.plantilla, ref, env.texto || '');
          pedidosAgrad.add(ref);
          log.push('AGRAD -> ' + tel + ' [' + env.plantilla + ']');
          // 👧 MENOR (30-sep-2026): también se le avisa al responsable legal de la compra.
          const telResp = normalizarTel(String(orden.responsable_telefono || ''));
          if (telResp && telResp !== tel) {
            const menorNombre = String(orden.menor_nombre || '').trim();
            const naturalResp = '👧 ' + (menorNombre || nombre) + ' hizo una compra en BARATUSS 💖\n\n'
              + '📦 Pedido: ' + ref + '\n💵 Total: ' + monto + '\n📅 Entrega: ' + destino + '\n\n'
              + 'Como responsable legal, te avisamos. ¡Gracias!';
            const envR = await enviarPaso(telResp, 'agradecimiento', [menorNombre || nombre, ref, monto], 'AGRADECIMIENTO-RESPONSABLE',
              naturalResp, ['Sáb 19/09 · ' + destino]);
            if (envR) {
              await registrarSaliente(envR.wamid, telResp, envR.plantilla, ref, '🧑‍⚖️ ' + (envR.texto || ''));
              log.push('AGRAD-RESP -> ' + telResp + ' [' + envR.plantilla + ']');
            }
          }
        } else {
          await devolverReclamo(ref, notas);
          log.push('AGRAD FALLO (se reintenta) -> ' + tel);
        }
      }
    }

    // (2) RECORDATORIO el día antes (mañana y tarde)
    const difDias = Math.round((fecha.getTime() - new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), hoy.getUTCDate())).getTime()) / MS_DIA);
    /* El recordatorio del día antes sale SIEMPRE, haya confirmado o no.
       Si ya confirmó no se le vuelve a preguntar: se le recuerda la cita. */
    if (difDias === 1) {
      if (hora >= 8 && hora < 12 && !notas.includes('RECORD-AM') && !pedidosRecAM.has(ref)) {
        if (await reclamarPedido(ref, notas, '📤 RECORD-AM ' + sello, 'RECORD-AM')) {
          const textoRec = yaContesto
            ? `¡Hola ${nombre}! 👋 Te recuerdo tu entrega de mañana\n\n📅 ${fechaLarga}\n📍 ${destino}\n\nAhí te esperamos 💛`
            : textoNatural('recordatorio', nombre, ref, '', fechaLarga, destino);
          const env = await enviarPaso(tel, 'recordatorio', [nombre, fechaLarga, destino], 'RECORD-AM', textoRec);
          if (env) {
            await registrarSaliente(env.wamid, tel, env.plantilla, ref, env.texto || '');
            pedidosRecAM.add(ref);
            log.push('RECORD-AM -> ' + tel + ' [' + env.plantilla + ']');
          } else {
            await devolverReclamo(ref, notas);
            log.push('RECORD-AM FALLO (se reintenta) -> ' + tel);
          }
        }
      } else if (hora >= 14 && hora < 21 && !notas.includes('RECORD-PM') && !pedidosRecPM.has(ref)) {
        if (await reclamarPedido(ref, notas, '📤 RECORD-PM ' + sello, 'RECORD-PM')) {
          const textoRecPm = yaContesto
            ? `¡Hola ${nombre}! 👋 Te recuerdo tu entrega de mañana\n\n📅 ${fechaLarga}\n📍 ${destino}\n\nAhí te esperamos 💛`
            : textoNatural('recordatorio', nombre, ref, '', fechaLarga, destino);
          const env = await enviarPaso(tel, 'recordatorio', [nombre, fechaLarga, destino], 'RECORD-PM', textoRecPm);
          if (env) {
            await registrarSaliente(env.wamid, tel, env.plantilla, ref, env.texto || '');
            pedidosRecPM.add(ref);
            log.push('RECORD-PM -> ' + tel + ' [' + env.plantilla + ']');
          } else {
            await devolverReclamo(ref, notas);
            log.push('RECORD-PM FALLO (se reintenta) -> ' + tel);
          }
        }
      }
    }

    // (3) AVISO 2 horas antes (mismo día) — una sola por PEDIDO, llegue o no confirmación
    /* Antes se saltaba si la clienta ya había confirmado y por eso el aviso de
       2 horas nunca le llegaba a quien sí respondió. Ahora le llega a todas:
       a quien no contestó se le pide la confirmación, y a quien ya confirmó se
       le recuerda la cita (sin volver a preguntarle lo mismo). */
    if (fechaStr === hoyStr && !notas.includes('CONF-2H') && !pedidosConf2h.has(ref)) {
      /* OJO: antes se restaba solo la HORA en punto ((hi - hora) * 60), así que
         a las 11:30 para una entrega de las 13:30 daba 150 min (faltaban 2 h
         exactas) y el aviso se iba a las 12:00 = 1 h 30 antes. Ahora se cuenta
         también el minuto: a las 11:30 son 120 → sale a las 2 h justas. */
      const minutos = Math.round(hi * 60 - (hoy.getUTCHours() * 60 + hoy.getUTCMinutes()));
      if (minutos >= 0 && minutos <= 120) {
        if (await reclamarPedido(ref, notas, '📤 CONF-2H ' + sello, 'CONF-2H')) {
          const texto2h = yaContesto
            ? `¡Hola ${nombre}! 👋 En 2 horas te esperamos en ${destino} 🛍️\n\nSi te surgió algo, escribime por acá y lo vemos.`
            : textoNatural('confirmacion', nombre, ref, '', 'HOY', destino);
          const env = await enviarPaso(tel, 'confirmacion', [nombre, 'HOY ' + destino, destino], 'CONFIRMACION-2H', texto2h);
          if (env) {
            await registrarSaliente(env.wamid, tel, env.plantilla, ref, env.texto || '');
            pedidosConf2h.add(ref);
            log.push('CONF-2H -> ' + tel + ' [' + env.plantilla + ']');
          } else {
            await devolverReclamo(ref, notas);
            log.push('CONF-2H FALLO (se reintenta) -> ' + tel);
          }
        }
      }
    }

    // (4) Datos para el go/no-go
    const clave = fechaStr + '|' + hi + '|' + destino;
    const r = resumen.get(clave) || { total: 0, conf: 0, destino };
    r.total++;
    const ultimoSi = Math.max(notas.lastIndexOf('✅ CONF'), notas.lastIndexOf('CONF-SI'), notas.lastIndexOf('RESP-CONF'));
    const ultimoNo = Math.max(notas.lastIndexOf('NO-PODRA'), notas.lastIndexOf('NO_PODRA'), notas.lastIndexOf('CANCELADO'), notas.lastIndexOf('REPROG'));
    if (ultimoSi >= 0 && ultimoSi > ultimoNo) r.conf++;
    resumen.set(clave, r);
    const grupo = resumenGrupo.get(clave) || [];
    grupo.push({ ref: ref, notas: notas });
    resumenGrupo.set(clave, grupo);
  }

  // (5) Go/no-go a Cindy (día de la entrega, a las 7 y a las 13)
  for (const [clave, r] of resumen.entries()) {
    const [fechaStr, hiStr] = clave.split('|');
    const hi = Number(hiStr);
    if (fechaStr !== hoyStr) continue;
    const esManana = hi === 8 && hora === 7;
    const esTarde = hi === 14 && hora === 13;
    if (!esManana && !esTarde) continue;
    // ⚠️ ANTI-DUPLICADO (arreglo 2026-09-19): este aviso NO tenía marca, así que se enviaba
    // en CADA corrida dentro de la hora (7 y 13) → llegaba ~12 veces. Bug real reportado por
    // Cindy. Ahora se marca ANTES de enviar (misma marca atómica que los otros pasos).
    const marcaGo = esManana ? 'GONOGO-AM' : 'GONOGO-PM';
    const grupoGo = resumenGrupo.get(clave) || [];
    if (grupoGo.some((g) => (g.notas || '').includes(marcaGo))) continue;   // ya se avisó hoy
    const selloGo = ahoraSV().toISOString().slice(0, 16).replace('T', ' ');
    for (const g of grupoGo) {
      if (g.ref) await marcarPedido(g.ref, g.notas, '🔔 ' + marcaGo + ' ' + selloGo);
    }

    const aviso = '📋 BARATUSS — bloque de ' + (esManana ? 'hoy (mañana)' : 'hoy (tarde)') + ': ' +
      r.total + ' pedido(s), ' + r.conf + ' confirmado(s).\n' + r.destino + '\n' +
      (r.conf > 0 ? '✅ SÍ vas: hay clientes confirmados.' : '❌ Dejá el bloque: nadie confirmó (ahorrás el viaje).');
    const env = await enviarPaso(CINDY_WA, 'retiro', ['Cindy', 'resumen del día', r.destino], 'GO/NO-GO', aviso);
    if (!env) {
      // Si falló el envío, se quita la marca para que el próximo ciclo lo reintente
      for (const g of grupoGo) { if (g.ref) await devolverReclamo(g.ref, g.notas); }
      log.push('go/no-go FALLO (se reintenta): ' + clave);
      continue;
    }
    await registrarSaliente(env.wamid, CINDY_WA, env.plantilla, '', env.texto || '');
    await avisarTG(aviso);
    log.push('go/no-go enviado: ' + clave);
  }

  // (7) MENÚ ESCALAR/CANCELAR a Cindy — días de entrega con actividad sin decidir
  try {
    const hoyISO = hoy.toISOString().slice(0, 10);
    const { data: pendDias } = await supabase
      .from('entregas_dias')
      .select('fecha')
      .eq('cindy_ocupada', true)
      .is('accion', null)
      .is('notificado_en', null)
      .gte('fecha', hoyISO)
      .order('fecha', { ascending: true })
      .limit(10);
    for (const pd of pendDias || []) {
      const f = pd.fecha;
      // reclamo atómico: solo quien escribe notificado_en envía (anti-duplicado)
      const nowISO = new Date().toISOString();
      const { data: reclamado } = await supabase
        .from('entregas_dias')
        .update({ notificado_en: nowISO })
        .eq('fecha', f)
        .is('notificado_en', null)
        .select('fecha');
      if (!reclamado || !reclamado.length) continue;   // ya lo reclamó otra corrida

      const menu = '📅 Tenés una actividad marcada el ' + fechaBonita(new Date(f + 'T12:00:00Z')) +
        '.\n¿Qué hacemos con las entregas de ese día?\n\n' +
        '1️⃣ Escalar → la hace la siguiente persona (Isabel)\n' +
        '2️⃣ Cancelar entregas\n\nRespondé 1 o 2 💛';
      const env = await enviarPaso(CINDY_WA, 'retiro', ['Cindy', 'persona de entrega', f], 'MENU-ENTREGA', menu);
      if (env) {
        await registrarSaliente(env.wamid, CINDY_WA, env.plantilla, '', env.texto || '');
        await avisarTG(menu);
        log.push('MENU-ENTREGA -> Cindy (' + f + ')');
      } else {
        await supabase.from('entregas_dias').update({ notificado_en: null }).eq('fecha', f);
        log.push('MENU-ENTREGA FALLO (se reintenta) -> ' + f);
      }
    }
  } catch (e) { log.push('error menú escalar/cancelar: ' + String(e).slice(0, 90)); }

  // (6) AGRADECIMIENTO POST-ENTREGA
  //     Cuando el pedido se entrega completo, se manda UN mensaje de agradecimiento
  //     (y una invitación suave a etiquetar en Instagram). Se manda una sola vez por
  //     pedido, con la misma marca atómica que los otros pasos.
  try {
    const corte = new Date(Date.now() - 2 * MS_DIA).toISOString();
    const { data: entregados } = await supabase
      .from('despachos')
      .select('id, order_reference, customer_name, customer_phone, destino, notas, updated_at')
      .eq('estado_logistico', 'entregado')
      .gte('updated_at', corte)
      .order('id', { ascending: false })
      .limit(50);

    const yaAgradecidos = new Set<string>();
    for (const d of entregados || []) {
      if ((d.notas || '').includes('GRACIAS-ENT')) yaAgradecidos.add(d.order_reference || '');
    }

    for (const d of entregados || []) {
      const ref = d.order_reference || '';
      const tel = d.customer_phone;
      if (!ref || !tel || yaAgradecidos.has(ref)) continue;

      // Solo cuando TODO el pedido está entregado
      const { count: pendientes } = await supabase
        .from('despachos')
        .select('id', { count: 'exact', head: true })
        .eq('order_reference', ref)
        .neq('estado_logistico', 'entregado');
      if ((pendientes ?? 0) > 0) continue;

      const nombre = String(d.customer_name || 'cliente').split(' ')[0];
      const sello = ahoraSV().toISOString().slice(0, 16).replace('T', ' ');
      if (!(await reclamarPedido(ref, d.notas || '', '💖 GRACIAS-ENT ' + sello, 'GRACIAS-ENT'))) continue;

      const env = await enviarPaso(tel, 'gracias', [nombre], 'GRACIAS-ENTREGA',
        textoNatural('gracias', nombre, ref, '', '', d.destino || ''));
      if (env) {
        await registrarSaliente(env.wamid, tel, env.plantilla, ref, env.texto || '');
        yaAgradecidos.add(ref);
        log.push('GRACIAS-ENT -> ' + tel + ' [' + env.plantilla + ']');
      } else {
        await devolverReclamo(ref, d.notas || '');
        log.push('GRACIAS-ENT FALLO (se reintenta) -> ' + tel);
      }
    }
  } catch (e) { log.push('error gracias post-entrega: ' + String(e).slice(0, 90)); }

  return new Response(JSON.stringify({ ok: true, despachos: (despachos || []).length, log }), {
    status: 200, headers: { 'Content-Type': 'application/json' }
  });
});
