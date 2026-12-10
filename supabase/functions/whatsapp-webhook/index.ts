// BARATUSS — Webhook de WhatsApp UNIFICADO
// Combina: (a) validación de firma de Meta (seguridad), (b) guardado en wa_mensajes (historial/bandeja),
// (c) DIRECTIVA DE MENSAJES aprobada por Leo: clasificar, responder dentro de la ventana gratis,
//     una sola respuesta por conversación, y derivar cambios/reclamos a decisión humana.
import { serve } from 'https://deno.land/std@0.177.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { hashCodigo, normalizarTel } from '../_shared/verificacion.ts'

const supabase = createClient(
  Deno.env.get('SUPABASE_URL') || '',
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
);

const VERIFY_TOKEN = 'baratuss_wa_2026';           // pantalla de Meta (Configuración → Webhook)
const APP_SECRET = Deno.env.get('WHATSAPP_APP_SECRET') || '';
const WA_TOKEN = Deno.env.get('META_WA_TOKEN') || '';
const PHONE_ID = Deno.env.get('META_PHONE_ID') || '';

// ===== firma de Meta (X-Hub-Signature-256) =====
async function firmaValida(raw: string, header: string | null): Promise<boolean> {
  if (!APP_SECRET) return true;                 // sin secreto configurado no se valida
  if (!header || !header.startsWith('sha256=')) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(APP_SECRET),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw));
  const hex = Array.from(new Uint8Array(mac)).map(b => b.toString(16).padStart(2, '0')).join('');
  return hex === header.slice(7);
}

function extraerTexto(msg: any): string {
  return msg.text?.body
    || msg.button?.text
    || msg.interactive?.button_reply?.title
    || msg.interactive?.list_reply?.title
    || '[mensaje no textual]';
}

// ===== DIRECTIVA DE MENSAJES (ver documento DIRECTIVA_MENSAJES.md) =====
type Clase = 'confirmacion' | 'pregunta' | 'cambio' | 'otro';

function clasificar(texto: string, idBoton?: string): Clase {
  const t = ((idBoton || '') + ' ' + (texto || '')).toLowerCase().trim();
  const cambio = ['no puedo', 'cambiar', 'reprogram', 'otro dia', 'otro día', 'moveme', 'pasemos', 'no llego', 'mejor otro', 'no voy', 'necesito cambiar'];
  /* Botones de los avisos de entrega (recordatorio / confirmación 2 h) */
  if (idBoton === 'conf_si') return 'confirmacion';
  if (idBoton === 'conf_no') return 'cambio';

  const confirmacion = ['gracias', 'ahí los espero', 'ahi los espero', 'los espero', 'ok', 'perfecto', 'sí', 'si', 'confirmo', 'confirmado', 'de acuerdo', 'dale', 'esta bien', 'está bien', 'excelente', 'muy amables', '👍', '✅', 'ahí estaré', 'ahi estare', 'estaré', 'estare'];
  const pregunta = ['?', '¿', 'cuando', 'cuándo', 'donde', 'dónde', 'hora', 'como llego', 'cómo llego', 'direccion', 'dirección'];
  for (const c of cambio) if (t.includes(c)) return 'cambio';
  for (const p of pregunta) if (t.includes(p)) return 'pregunta';
  for (const c of confirmacion) if (t.includes(c)) return 'confirmacion';
  return 'otro';
}

// ===== avisos a Telegram (grupo + privado de Leo) =====
async function avisarTelegram(texto: string) {
  const tgToken = Deno.env.get('TELEGRAM_BOT_TOKEN') || '';
  const destinos = (Deno.env.get('TELEGRAM_CHAT_ID') || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!tgToken || !destinos.length) return;
  for (const chatId of destinos) {
    try {
      await fetch('https://api.telegram.org/bot' + tgToken + '/sendMessage', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text: texto, disable_web_page_preview: true })
      });
    } catch (_e) { /* silencio */ }
  }
}

// Guarda un mensaje SALIENTE (para poder seguir su estado de entrega: sent/delivered/read/failed)
async function guardarSaliente(telefono: string, texto: string, wamid: string | null, tipo: string) {
  if (!wamid) return;
  try {
    await supabase.from('wa_mensajes').upsert({
      wa_message_id: wamid, telefono, texto, tipo, direccion: 'saliente',
      estado_entrega: 'sent', wa_timestamp: new Date().toISOString()
    }, { onConflict: 'wa_message_id', ignoreDuplicates: true });
  } catch (_e) { /* silencioso */ }
}

// ===== responder por WhatsApp (GRATIS: dentro de la ventana de 24h que abrió el cliente) =====
async function responderWhatsApp(telefono: string, texto: string): Promise<boolean> {
  if (!WA_TOKEN || !PHONE_ID) return false;
  try {
    const r = await fetch('https://graph.facebook.com/v21.0/' + PHONE_ID + '/messages', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + WA_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: telefono, type: 'text', text: { body: texto } })
    });
    const d = await r.json();
    if (d?.messages?.[0]?.id) {
      await guardarSaliente(telefono, texto, d.messages[0].id, 'text');
      return true;
    }
    // Si Meta rechazo el envio, se registra el motivo
    if (d?.error) {
      await guardarSaliente(telefono, texto, 'ERROR-' + Date.now(), 'text');
      await avisarTelegram('⚠️ NO SE PUDO ENVIAR WHATSAPP\n\nA: +' + telefono +
        '\nMotivo: ' + (d.error.title || '') + ' — ' + (d.error.message || ''));
    }
    return false;
  } catch (_e) { return false; }
}

// ===== Menú de ventanas DINÁMICO: solo muestra ventanas con cupo disponible =====
// Cupo: 20 entregas por ventana, contando TODOS los pedidos asignados (pendientes + confirmados).
const CUPO_POR_VENTANA = 20;
const VENTANAS_DEF = [
  { id: 'VEN_MIE_AM', titulo: 'Mie - Metrocentro', desc: '08:00 a 12:00' },
  { id: 'VEN_MIE_PM', titulo: 'Mie - Santa Rosa/Merliot', desc: '14:00 a 17:00' },
  { id: 'VEN_SAB_AM', titulo: 'Sab - Metrocentro', desc: '08:00 a 10:00' },
  { id: 'VEN_SAB_MD', titulo: 'Sab - Plaza Merliot', desc: '12:00 a 14:00' }
];

// Destino tal como se guarda en los despachos (para aplicar el cambio de ventana)
const DESTINOS_VENTANA: Record<string, string> = {
  'VEN_MIE_AM': 'Mié — Metrocentro (08:00-12:00)',
  'VEN_MIE_PM': 'Mié — Plaza Merliot (14:00-17:00)',
  'VEN_SAB_AM': 'Sáb — Metrocentro (08:00-10:00)',
  'VEN_SAB_MD': 'Sáb — Plaza Merliot (12:00-14:00)'
};

function proximaFecha(diaSemana: number, base: Date): Date {
  let dias = (diaSemana - base.getUTCDay() + 7) % 7;
  if (dias === 0) dias = 7;
  return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + dias));
}

// Fecha del bloque de entrega segun el texto del destino (Mié / Sáb) y la fecha del pedido
function fechaBloque(destino: string, createdAt: string): Date | null {
  const d = (destino || '').toLowerCase();
  let base = new Date(Date.now() - 6 * 3600000);   // hora local El Salvador
  if (createdAt) {
    const c = new Date(createdAt);
    if (!isNaN(c.getTime())) base = new Date(c.getTime() - 6 * 3600000);
  }
  if (d.includes('mié') || d.includes('mie')) return proximaFecha(3, base);  // 3 = miércoles
  if (d.includes('sáb') || d.includes('sab')) return proximaFecha(6, base);  // 6 = sábado
  return null;
}

function fechaBonitaISO(iso: string): string {
  const dias = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
                 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const d = new Date(iso + 'T12:00:00Z');
  return dias[d.getUTCDay()] + ' ' + d.getUTCDate() + ' de ' + meses[d.getUTCMonth()];
}

// Quién entrega: Cindy por defecto; si ese día Cindy escaló, la persona elegida.
async function personaEntrega(destino: string, createdAt: string): Promise<{ nombre: string; tel: string; canal: string }> {
  const f = fechaBloque(destino, createdAt);
  if (f) {
    const iso = f.toISOString().slice(0, 10);
    const { data } = await supabase.from('entregas_dias')
      .select('accion, canal, entregador, entregador_tel').eq('fecha', iso).maybeSingle();
    if (data && data.entregador) {
      return {
        nombre: data.entregador,
        tel: data.entregador_tel || '',
        canal: (data as any).canal || 'baratuss',
      };
    }
  }
  return { nombre: 'Cindy', tel: '7662-6575', canal: 'baratuss' };
}

function ventanaDe(destino: string): string | null {
  const d = (destino || '').toLowerCase();
  const esMie = d.includes('mié') || d.includes('mie');
  const esSab = d.includes('sáb') || d.includes('sab');
  if (esMie && d.includes('08:00-12:00')) return 'VEN_MIE_AM';
  if (esMie && d.includes('14:00-17:00')) return 'VEN_MIE_PM';
  if (esSab && d.includes('08:00-10:00')) return 'VEN_SAB_AM';
  if (esSab && d.includes('12:00-14:00')) return 'VEN_SAB_MD';
  return null;
}

// Ocupación real de cada ventana (todos los pedidos activos asignados)
async function ocupacionVentanas(): Promise<Record<string, number>> {
  const { data } = await supabase
    .from('despachos')
    .select('destino, estado_logistico')
    .neq('estado_logistico', 'entregado')
    .not('estado_logistico', 'in', '("contingencia","reprogramado","cancelado","reembolsado","no-show","no-retirado","vencido","no-disponible")')
    .limit(500);
  const cuenta: Record<string, number> = {};
  for (const d of data || []) {
    const v = ventanaDe((d as any).destino);
    if (v) cuenta[v] = (cuenta[v] || 0) + 1;
  }
  return cuenta;
}

// Ventanas bloqueadas por conflictos con el calendario personal de Cindy (las carga un proceso en la PC)
async function ventanasBloqueadas(): Promise<Set<string>> {
  try {
    const { data } = await supabase.from('ventanas_bloqueadas').select('ventana_id');
    return new Set((data || []).map((x: any) => String(x.ventana_id)));
  } catch (_e) { return new Set(); }
}

async function enviarWALista(telefono: string, nombre: string): Promise<boolean> {
  const cuenta = await ocupacionVentanas();
  const bloqueadas = await ventanasBloqueadas();
  const libres = VENTANAS_DEF.filter(v => !bloqueadas.has(v.id) && (cuenta[v.id] || 0) < CUPO_POR_VENTANA);

  // Todas llenas: no se ofrece nada, se avisa al equipo
  if (!libres.length) {
    await responderWhatsApp(telefono, 'Hola ' + nombre + ', por ahora estamos al tope de lugares en todas las ventanas 🙏 Te avisamos apenas se libere uno.');
    await avisarTelegram('⚠️ TODAS LAS VENTANAS LLENAS\n\nUn cliente pidió reprogramar (+' + telefono + ') y no hay cupo.\nRevisar si se abre un bloque extra o se lo llama.');
    return false;
  }

  const rows = libres.map(v => ({ id: v.id, title: v.titulo.slice(0, 24), description: v.desc }));
  try {
    const r = await fetch('https://graph.facebook.com/v21.0/' + PHONE_ID + '/messages', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + WA_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp', to: telefono, type: 'interactive',
        interactive: {
          type: 'list',
          header: { type: 'text', text: 'Reprogramar entrega' },
          body: { text: 'Hola ' + nombre + ', elegí la ventana que te sirva y avisamos para confirmarla:' },
          footer: { text: 'BARATUSS' },
          action: { button: 'Ver ventanas', sections: [{ title: 'Ventanas con lugar', rows }] }
        }
      })
    });
    const d = await r.json();
    return !!d?.messages;
  } catch (_e) { return false; }
}

/* ===== Botoneras y listas genéricas (para el flujo de cambio de entrega) ===== */
async function enviarBotonera(tel: string, texto: string, botones: { id: string; titulo: string }[], cabecera = ''): Promise<boolean> {
  try {
    const r = await fetch('https://graph.facebook.com/v21.0/' + PHONE_ID + '/messages', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + WA_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp', to: tel, type: 'interactive',
        interactive: {
          type: 'button',
          ...(cabecera ? { header: { type: 'text', text: cabecera.slice(0, 60) } } : {}),
          body: { text: texto },
          action: { buttons: botones.slice(0, 3).map(b => ({ type: 'reply', reply: { id: b.id, title: String(b.titulo).slice(0, 20) } })) },
        },
      }),
    });
    const d = await r.json();
    if (!d?.messages) console.log('BTN fallo', JSON.stringify(d).slice(0, 200));
    return !!d?.messages;
  } catch (_e) { return false; }
}

async function enviarListaOpciones(tel: string, cabecera: string, cuerpo: string, filas: { id: string; title: string; description?: string }[], botonLista = 'Ver opciones'): Promise<boolean> {
  try {
    const r = await fetch('https://graph.facebook.com/v21.0/' + PHONE_ID + '/messages', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + WA_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp', to: tel, type: 'interactive',
        interactive: {
          type: 'list',
          header: { type: 'text', text: cabecera.slice(0, 60) },
          body: { text: cuerpo },
          footer: { text: 'BARATUSS' },
          action: { button: botonLista.slice(0, 20), sections: [{ title: 'Opciones', rows: filas.slice(0, 10) }] },
        },
      }),
    });
    const d = await r.json();
    return !!d?.messages;
  } catch (_e) { return false; }
}

/* Días disponibles para reagendar: salen de la MISMA función que usa la tienda
   (bloques_disponibles), así se respeta el calendario, la regla de las 24 horas,
   las 2 semanas y que un día ya fijado por otra sede no se ofrezca. */
async function diasDisponibles(): Promise<{ fecha: string; lugar: string; desde: string; hasta: string; libres: number }[]> {
  try {
    const { data, error } = await supabase.rpc('bloques_disponibles', { p_dias: 14 });
    if (!error && Array.isArray(data) && data.length) {
      /* Nada antes de pasado mañana: la clienta necesita más de 24 horas.
         La fecha se calcula en hora de El Salvador (con el truco de -6 h, de noche corría un día). */
      const hoySV = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/El_Salvador' }).format(new Date());
      const [aaHoy, mmHoy, ddHoy] = hoySV.split('-').map(Number);
      const minimo = new Date(Date.UTC(aaHoy, mmHoy - 1, ddHoy + 2)).toISOString().slice(0, 10);
      return (data as any[])
        .filter(d => String(d.fecha).slice(0, 10) >= minimo && Number(d.libres) > 0)
        .map(d => ({
          fecha: String(d.fecha).slice(0, 10), lugar: String(d.lugar),
          desde: String(d.desde).slice(0, 5), hasta: String(d.hasta).slice(0, 5), libres: Number(d.libres)
        }))
        .slice(0, 8);
    }
  } catch (_e) { /* respaldo abajo */ }

  /* Respaldo (si la función falla): solo horarios de la tabla, 2 semanas. */
  const { data } = await supabase.from('lugares_entrega')
    .select('nombre, dia, hora_desde, hora_hasta, activo, orden').eq('activo', true).order('orden', { ascending: true });
  const lugares = (data || []) as any[];
  if (!lugares.length) return [];
  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const hoy = new Date(Date.now() - 6 * 3600000);
  const out: { fecha: string; lugar: string; desde: string; hasta: string; libres: number }[] = [];
  for (let i = 2; i <= 14 && out.length < 8; i++) {
    const d = new Date(hoy.getTime() + i * 86400000);
    const nombreDia = DIAS[d.getDay()];
    const iso = d.toISOString().slice(0, 10);
    for (const l of lugares) {
      const norm = (x: string) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (norm(l.dia) === norm(nombreDia)) {
        out.push({ fecha: iso, lugar: String(l.nombre),
          desde: String(l.hora_desde || '').slice(0, 5), hasta: String(l.hora_hasta || '').slice(0, 5), libres: 1 });
      }
    }
  }
  return out.slice(0, 8);
}

/* Horas de un día que de verdad tienen lugar (2 clientas por turno de 30 min). */
async function horasConLugar(fecha: string, lugar: string, desde: string, hasta: string): Promise<string[]> {
  const horas = horasDe(desde, hasta);
  if (!horas.length) return [];
  const res = await Promise.all(horas.map(async h => {
    try {
      const { data } = await supabase.rpc('revisar_turno', { p_fecha: fecha, p_lugar: lugar, p_hora: h });
      return { h, ok: !!(data && data.ok) };
    } catch (_e) { return { h, ok: false }; }
  }));
  return res.filter(r => r.ok).map(r => r.h);
}

function horasDe(desde: string, hasta: string): string[] {
  const mM = /^(\d{1,2}):(\d{2})$/.exec(desde || ''), mH = /^(\d{1,2}):(\d{2})$/.exec(hasta || '');
  if (!mM || !mH) return [];
  let m = Number(mM[1]) * 60 + Number(mM[2]);
  const fin = Number(mH[1]) * 60 + Number(mH[2]);
  const out: string[] = [];
  for (let i = 0; m < fin && i < 12; i++, m += 30) {
    out.push(String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'));
  }
  return out;
}

/* Deja el pedido como cancelado y libera la pieza. Devolución SOLO si pagó con tarjeta. */
async function cancelarPorCliente(ref: string, motivo: string, tel: string): Promise<{ ok: boolean; tarjeta: boolean; fuera?: boolean; tarde?: boolean }> {
  const { data: ord } = await supabase.from('orders').select('*').eq('reference', ref).maybeSingle();
  if (!ord) return { ok: false, tarjeta: false };

  /* Cancelar por WhatsApp SOLO dentro de las primeras 24 horas de la compra.
     Después de eso lo maneja la administración a mano (panel → Cancelaciones). */
  const creado = new Date(String((ord as any).created_at || '')).getTime();
  const horasCompra = isFinite(creado) ? (Date.now() - creado) / 3600000 : 0;
  if (horasCompra > 24) {
    await responderWhatsApp(tel, 'Pasaron *' + Math.round(horasCompra) + ' horas* desde tu compra 😔\n\n'
      + 'Solo se puede cancelar dentro de las *24 horas*. Ya sería *extratiempo*, así que por acá no es posible.\n\n'
      + 'Tocá *Asistencia* y una persona lo revisa con vos 💛');
    await enviarBotonera(tel, '¿Seguimos?',
      [{ id: 'menu_6', titulo: '👩🏻 Asistencia' }, { id: 'menu_0', titulo: '🏠 Menú' }], 'Tu pedido');
    await avisarTelegram('⏰ CANCELACIÓN FUERA DE PLAZO\n\nPedido: ' + ref +
      '\nCliente: ' + (ord as any).customer_name + '\nMotivo: ' + motivo +
      '\n(No se canceló: pasaron más de 24 h — se gestiona a mano)');
    return { ok: false, tarjeta: false, fuera: true };
  }
  /* Un pedido ya entregado NO se cancela: eso es una devolución de paquete. */
  const estadoOrden = String((ord as any).status || '').toLowerCase();
  if (/entregado|completado|cerrado/.test(estadoOrden)) {
    /* (responde aquí mismo y avisa al que llama que NO hay que agregar otro mensaje) */
    await responderWhatsApp(tel, 'Tu pedido ya figura como *entregado* 💛\n\n'
      + 'Para eso usá la opción *devolver un paquete* (tenés 24 horas desde la entrega).');
    await botonesSeguir(tel);
    return { ok: false, tarjeta: false, tarde: true };
  }

  const metodos = String((ord as any).payment_method || (ord as any).payment_status || '').toLowerCase();
  const pagadoTarjeta = /tarjeta|card|wompi|stripe/.test(metodos) || /pagado|aprobado|completado/.test(String((ord as any).payment_status || '').toLowerCase());

  /* Las piezas vuelven al stock solas: el disparador de la base lo hace al
     pasar el pedido a 'cancelado' (y una sola vez, aunque haya contingencia). */
  await supabase.from('orders').update({ status: 'cancelado', updated_at: new Date().toISOString(), contingencia_activo: false }).eq('reference', ref);
  await supabase.from('despachos').update({ estado_logistico: 'cancelado', updated_at: new Date().toISOString() }).eq('order_reference', ref);

  if (pagadoTarjeta) {
    try {
      await supabase.from('reembolsos').insert({
        order_reference: ref,
        customer_name: (ord as any).customer_name,
        customer_phone: (ord as any).customer_phone,
        monto: Number((ord as any).total || 0),
        motivo: 'cliente canceló · ' + motivo,
        metodo: 'tarjeta',
        estado: 'pendiente',
        notas: 'Generado desde WhatsApp el ' + new Date().toISOString(),
      });
    } catch (e) { console.log('reembolso error', String(e)); }
  }

  /* Si esta clienta tiene OTRO pedido activo, se le avisa a la administración
     que ese otro pedido SIGUE IGUAL: no se mueve su día, hora ni lugar. */
  const { data: otros } = await supabase.from('orders')
    .select('reference,delivery_point,status,total')
    .eq('customer_phone', String((ord as any).customer_phone || ''))
    .neq('reference', ref)
    .not('status', 'in', '("cancelado","vencido","entregado","devuelto","reembolsado")')
    .order('created_at', { ascending: false });

  const listaOtros = (otros || []).map((o: any) =>
    '• ' + o.reference + ' · ' + String(o.delivery_point || 'sin entrega'));

  await avisarTelegram('🚫 CLIENTE CANCELÓ\n\nPedido: ' + ref + '\nCliente: ' + (ord as any).customer_name +
    '\nMotivo: ' + motivo + '\nPieza: devuelta al stock' +
    (pagadoTarjeta ? '\n💳 PAGÓ CON TARJETA → devolución pendiente de $' + Number((ord as any).total || 0).toFixed(2) : '\n💵 Efectivo: no se devuelve dinero (no había pagado)') +
    (listaOtros.length
      ? '\n\n🔄 SIGUE SU OTRO PEDIDO (no se toca ni se mueve):\n' + listaOtros.join('\n')
      : '\n\n(No tiene otros pedidos activos)'));

  const despues = pagadoTarjeta
    ? 'Tu pedido quedó cancelado y ya preparamos la *devolución a tu tarjeta* (5 a 10 días hábiles).'
    : 'Tu pedido quedó cancelado. No se te cobró nada.';
  await responderWhatsApp(tel, 'Listo 💛 ' + despues + '\n\n'
    + (listaOtros.length
        ? 'Tu otro pedido sigue *igual*, sin cambios: ' + String((otros as any)[0].delivery_point || '') + ' 📦\n\n'
        : '')
    + 'Gracias por avisarnos. Te esperamos pronto en Baratuss 🛍️');
  return { ok: true, tarjeta: pagadoTarjeta };
}

// ===== MENÚ PRINCIPAL DUDU (30-sep-2026, doc "MENÚ PRINCIPAL — DUDU / BARATUSS") =====
// Cuando un cliente escribe SIN un pedido activo, se le orienta con este menú o se responde
// su consulta directa (intención clara). Todo se consulta de Supabase/config, nunca se inventa.
const SITIO_WEB = 'https://baratuss.github.io';
const MENU_PRINCIPAL = '👋 ¡Hola! Soy Dudu, asistente de Baratuss. ¿En qué puedo ayudarte?\n\n'
  + '1. 🛍️ Comprar / ver productos\n'
  + '2. 📦 Pedidos y entregas\n'
  + '3. 💳 Pagos y facturación\n'
  + '4. 🔄 Cambios y devoluciones\n'
  + '5. 🎁 Promociones y cupones\n'
  + '6. 👩🏻 Asistencia personalizada\n\n'
  + 'Tocá una opción 👇';

const METODOS_PAGO = 'Podés pagar de 3 formas 💳:\n\n'
  + '· *Efectivo* al retirar tu pedido\n'
  + '· *Tarjeta* en la web al hacer tu compra\n'
  + '· *Transferencia* (te confirmamos al verificarla)\n\n'
  + 'Los pedidos por agencia C807 se pagan solo con tarjeta.';

const POLITICA_DEVOLUCION = 'Te cuento cómo funcionan los cambios y devoluciones 💛:\n\n'
  + '· Si *el error fue nuestro* (producto dañado, incorrecto o no llegó): te lo cambiamos '
  + 'o te devolvemos tu dinero + un cupón de disculpa.\n'
  + '· Si *no te queda la talla*: lo cambiamos por otra talla si hay stock (vos pagás el envío).\n'
  + '· Tenés *24 horas* después de la entrega para pedir cambio o devolución.\n'
  + '· La pieza se deja en el *punto de entrega* más cercano.\n'
  + '· Si ya pasaron las 24 horas, lamentablemente es *extratiempo* y no se puede.\n\n'
  + 'Si querés gestionarlo, tocá *Asistencia* o devolvé el paquete 👇';

const PROMOCIONES_ACTIVAS = '🎁 Promociones vigentes:\n\n'
  + '· *10% de bienvenida* en tu primera compra al crear tu cuenta verificada 🎉\n'
  + '· *Programa de amigas*: usá el código de una amiga y las dos ganan *10%* 💕\n'
  + '· Envío por agencia C807 a *+$1.00* (solo con tarjeta)\n'
  + '· Retiro en punto BARATUSS *gratis*\n\n'
  + 'También hay cupones de descuento (10%, 20%, 30% o 45%) que te mandamos por WhatsApp cuando aplican. 💛';

const PUNTOS_ENTREGA_RESPALDO = 'Metrocentro · Plaza Merliot · Casa Matriz (Santa Tecla)';
const CUENTA_URL = 'https://baratuss.github.io/cuenta.html#pedidos';

/* Los puntos de retiro salen de la base (lugares_entrega), nunca escritos a mano:
   si mañana se agrega o se quita un punto en el calendario, el bot lo refleja. */
let _puntosCache: { cuando: number; texto: string } | null = null;
async function textoPuntosEntrega(): Promise<string> {
  if (_puntosCache && Date.now() - _puntosCache.cuando < 5 * 60 * 1000) return _puntosCache.texto;
  let texto = PUNTOS_ENTREGA_RESPALDO;
  try {
    const { data } = await supabase.from('lugares_entrega')
      .select('nombre,ciudad,orden,activo').eq('activo', true).order('orden');
    const vistos = new Set<string>();
    const lista: string[] = [];
    for (const l of ((data || []) as any[])) {
      const n = String(l.nombre || '').trim();
      if (!n || vistos.has(n.toLowerCase())) continue;
      vistos.add(n.toLowerCase());
      const ciudad = String(l.ciudad || '').trim();
      const yaDice = ciudad && n.toLowerCase().includes(ciudad.toLowerCase());
      lista.push(ciudad && !yaDice ? n + ' (' + ciudad + ')' : n);
    }
    if (lista.length) texto = lista.join(' · ');
  } catch (_e) { /* si falla la consulta, queda el respaldo */ }
  _puntosCache = { cuando: Date.now(), texto };
  return texto;
}

/* Invitación fija: el estado del pedido se ve en el perfil, no pidiendo códigos. */
const VER_EN_PERFIL = '\n\n📦 Podés ver el *estado de tu pedido* cuando quieras en tu perfil → *Mis pedidos*:\n'
  + CUENTA_URL;

/* Factura: se usa el correo con el que compró, sin pedirle que escriba nada. */
async function correoDeFactura(tNorm: string): Promise<string> {
  try {
    const { data } = await supabase.from('orders').select('customer_email,reference')
      .ilike('customer_phone', '%' + tNorm.slice(-8) + '%')
      .order('id', { ascending: false }).limit(1);
    const correo = String(((data || [])[0] as any)?.customer_email || '').trim();
    if (correo) {
      return '🧾 Tu factura se manda a *' + correo + '* cuando te entregamos el pedido.\n\n'
        + 'Si la necesitás antes (CCF) o querés otro correo, tocá 👇';
    }
    return '🧾 Tu factura se manda al correo con el que hiciste la compra, al entregar el pedido.\n\n'
      + 'Si querés cambiarlo o la necesitás antes, tocá 👇';
  } catch (_e) {
    return '🧾 Tu factura se manda al correo de tu compra al entregar el pedido.\n\nTocá 👇';
  }
}

/* Cierra el círculo: después de cualquier respuesta el cliente sigue con un toque. */
/* Lugares y días: se arma con la tabla (nombre + día + horas), nunca a mano. */
async function textoLugaresYdias(): Promise<string> {
  const base = '🕒 *Horarios de entrega*\n\n';
  const pie = '\n\n🛵 Agencia C807: *+$1.00*, solo pagando con tarjeta.';
  try {
    const { data } = await supabase.from('lugares_entrega')
      .select('nombre,ciudad,dia,hora_desde,hora_hasta,orden,activo').eq('activo', true).order('orden');
    const porLugar: { [k: string]: { nombre: string; ciudad: string; dias: string[] } } = {};
    for (const l of ((data || []) as any[])) {
      const n = String(l.nombre || '').trim();
      if (!n) continue;
      const k = n.toLowerCase();
      if (!porLugar[k]) porLugar[k] = { nombre: n, ciudad: String(l.ciudad || '').trim(), dias: [] };
      /* En la base los días van sin tilde y las horas con cero adelante: se muestran lindos. */
      const lindaHora = (h: string) => String(h || '').slice(0, 5).replace(/^0/, '');
      const DIAS: { [k: string]: string } = { lunes: 'lunes', martes: 'martes', miercoles: 'miércoles',
        jueves: 'jueves', viernes: 'viernes', sabado: 'sábado', domingo: 'domingo' };
      const h1 = lindaHora(String(l.hora_desde || ''));
      const h2 = lindaHora(String(l.hora_hasta || ''));
      const diaBase = String(l.dia || '').trim().toLowerCase();
      const dia = DIAS[diaBase] || diaBase;
      if (dia && h1) porLugar[k].dias.push(dia + ' ' + h1 + '–' + h2);
    }
    const lineas: string[] = [];
    Object.keys(porLugar).forEach(k => {
      const v = porLugar[k];
      const ciudad = v.ciudad ? ' (' + v.ciudad + ')' : '';
      lineas.push('· *' + v.nombre + '*' + ciudad + '\n   ' + (v.dias.join(' · ') || 'consultar días'));
    });
    if (lineas.length) return base + lineas.join('\n') + pie;
  } catch (_e) { /* respaldo */ }
  return base + '· *Metrocentro* (San Salvador)\n   miércoles 9:00–12:00 · sábado 9:00–11:00\n'
    + '· *Plaza Merliot* (Santa Tecla)\n   miércoles 14:00–16:00 · sábado 12:30–14:00\n'
    + '· *Casa Matriz* (Santa Tecla)\n   miércoles 19:00–21:00' + pie;
}

/* Puntos de entrega: los 3 de siempre, con ciudad y cómo llegar. */
async function textoPuntosEntregaCompleto(): Promise<string> {
  const lista = await textoPuntosEntrega();
  return '📍 *Puntos de entrega BARATUSS*\n\n'
    + lista + '\n\n'
    + '🏠 Retirar en el punto es *gratis*.\n'
    + '🛵 Agencia C807: *+$1.00*, solo pagando con tarjeta.\n\n'
    + '🏡 Casa Matriz (Santa Tecla): res. Los Cipreses 3, pje 13, pol A-4, casa #9\n'
    + 'https://maps.app.goo.gl/6z5hyqTYdJ7uGnDd8';
}

/* Facturas: cuándo se entrega y dónde verlas (Mis facturas del perfil). */
async function textoFacturas(tNorm: string): Promise<string> {
  let correo = '';
  try {
    const { data } = await supabase.from('orders').select('customer_email')
      .ilike('customer_phone', '%' + tNorm.slice(-8) + '%')
      .order('id', { ascending: false }).limit(1);
    correo = String(((data || [])[0] as any)?.customer_email || '').trim();
  } catch (_e) { /* sin correo */ }
  return '🧾 *Facturas*\n\n'
    + 'La factura se entrega cuando se completa la entrega de tu pedido.\n'
    + (correo ? 'Te la mandamos a *' + correo + '*.\n' : '')
    + '\nPodés ver todas tus facturas en tu perfil → *Mis facturas*:\n'
    + 'https://baratuss.github.io/cuenta.html#facturas';
}

/* Submenús de segundo nivel: se mandan como botones, no como párrafo. */
async function responderConBotones(intent: string, tel: string): Promise<boolean> {
  try {
    if (intent === 'entrega') {
      return await enviarBotonera(tel, 'Pedidos y entregas 📦 ¿Qué necesitás?',
        [{ id: 'sub_hor', titulo: '🕒 Horarios' },
         { id: 'sub_pun', titulo: '📍 Puntos de entrega' },
         { id: 'mi_pedido', titulo: '📦 Mi pedido' }], 'BARATUSS 💛');
    }
    if (intent === 'devolucion') {
      await responderWhatsApp(tel, POLITICA_DEVOLUCION);
      await enviarBotonera(tel, '¿Qué querés hacer?',
        [{ id: 'dev_ini', titulo: '📦 Devolver paquete' }, { id: 'menu_6', titulo: '👩🏻 Asistencia' }], 'Cambios y devoluciones');
      return true;
    }
    if (intent === 'pedido') {
      /* Mi pedido: el estado y, debajo, lo que puede hacer (todo con botones). */
      const t8 = String(tel).replace(/\D/g, '');
      const frase = await estadoPedido(t8, '');
      await responderWhatsApp(tel, frase);
      await enviarBotonera(tel, '¿Querés cambiar algo de tu pedido?',
        [{ id: 'cam_reag', titulo: '📅 Cambiar día/hora' },
         { id: 'cam_canc', titulo: '❌ Cancelar' }], 'Tu pedido');
      return true;
    }
    if (intent === 'pago') {
      return await enviarBotonera(tel, 'Pagos y facturación 💳 ¿Qué querés ver?',
        [{ id: 'pag_formas', titulo: '💳 Formas de pago' }, { id: 'pag_fact', titulo: '🧾 Facturas' }], 'BARATUSS 💛');
    }
    if (intent === 'opciones') {
      return await enviarBotonera(tel, 'Opciones de pedido 📦 ¿Qué querés hacer?',
        [{ id: 'mi_pedido', titulo: '📦 Mi pedido' },
         { id: 'cam_reag', titulo: '📅 Cambiar día/hora' },
         { id: 'cam_canc', titulo: '❌ Cancelar' }], 'BARATUSS 💛');
    }
  } catch (_e) { /* si falla, el cliente recibe el texto normal */ }
  return false;
}

async function botonesSeguir(tel: string) {
  try {
    await enviarBotonera(tel, '¿Seguimos? Si necesitás *asistencia personalizada*, tocá Asistencia 👇',
      [{ id: 'menu_0', titulo: '🏠 Menú' }, { id: 'menu_6', titulo: '👩🏻 Asistencia' }], 'BARATUSS 💛');
  } catch (_e) { /* si falla, igual puede tocar el menú */ }
}

type MenuIntent = 'menu' | 'shop' | 'producto' | 'pedido' | 'entrega' | 'pago' | 'factura' | 'devolucion' | 'promociones' | 'humano' | 'cambio'
  | 'lugares' | 'opciones' | 'formas_pago' | 'facturas' | 'horarios' | 'puntos';

function _incluye(t: string, palabras: string[]): boolean {
  return palabras.some(p => t.includes(p));
}

function clasificarMenu(texto: string, idBoton = ''): MenuIntent {
  const t = ((idBoton || '') + ' ' + (texto || '')).toLowerCase().trim();

  // Botón interactivo del menú (lista)
  if (idBoton.startsWith('menu_')) {
    const n = idBoton.slice(5);
    if (n === '1') return 'shop';
    if (n === '2') return 'entrega';
    if (n === '3') return 'pago';
    if (n === '4') return 'devolucion';
    if (n === '5') return 'promociones';
    if (n === '6') return 'humano';
    return 'menu';
  }

  // Botones de los submenús
  if (idBoton === 'sub_hor') return 'horarios';
  if (idBoton === 'sub_pun') return 'puntos';
  if (idBoton === 'sub_lug') return 'lugares';
  if (idBoton === 'sub_ped') return 'opciones';
  if (idBoton === 'mi_pedido') return 'pedido';
  if (idBoton === 'pag_formas') return 'formas_pago';
  if (idBoton === 'pag_fact') return 'facturas';

  // Volver al menú
  if (t === '0' || t === 'menu' || t === 'menú' || t === 'menú principal') return 'menu';

  // Opciones numéricas del menú (1..6): el menú dice "responde con el número"
  const mNum = t.match(/^(?:opci[oó]n\s*)?([1-6])\.?$/);
  if (mNum) {
    const n = mNum[1];
    if (n === '1') return 'shop';
    if (n === '2') return 'entrega';
    if (n === '3') return 'pago';
    if (n === '4') return 'devolucion';
    if (n === '5') return 'promociones';
    if (n === '6') return 'humano';
  }

  // 6 · Hablar con Cindy (solo el número)
  if (_incluye(t, ['hablar con cindy', 'con cindy', 'la dueña', 'la duena', 'encargad', 'gerente',
    'dueñ', 'humano', 'una persona', 'con un agente', 'atencion', 'atención'])) return 'humano';

  // 4 · Devolución / cambio de producto
  if (_incluye(t, ['devolu', 'devolver', 'reembolso', 'quebrado', 'dañado', 'danado', 'roto',
    'defectuoso', 'no me quedó', 'no me quedo', 'talla incorrecta', 'producto diferente',
    'recibí mal', 'recibi mal', 'vino mal'])) return 'devolucion';

  // 3 · Factura / CCF
  if (_incluye(t, ['factura', 'ccf', 'crédito fiscal', 'credito fiscal'])) return 'factura';

  // 5 · Promociones / cupones
  if (_incluye(t, ['promo', 'descuento', 'cupón', 'cupon', 'código de descuento',
    'codigo de descuento', 'oferta', 'rebaja', 'promoción', 'promocion'])) return 'promociones';

  // 3 · Métodos de pago
  if (_incluye(t, ['pago', 'pagar', 'tarjeta', 'efectivo', 'transferencia', 'método de pago',
    'metodo de pago', 'como pago', 'cómo pago', 'con que pago', 'con qué pago'])) return 'pago';

  // 1 · Comprar / ver productos → sitio web
  if (_incluye(t, ['comprar', 'ver productos', 'ver ropa', 'catálogo', 'catalogo', 'tienda',
    'sitio web', 'página', 'pagina', 'colección', 'coleccion'])) return 'shop';

  // Cambio de ENTREGA (solo si el "cambiar" es claramente de entrega)
  const esCambioEntrega = _incluye(t, ['reprogram', 'otro dia', 'otro día', 'moveme', 'pasemos',
    'no llego', 'mejor otro', 'no voy', 'no puedo', 'ventana', 'cambiar la entrega',
    'cambiar mi entrega', 'cambiar el día', 'cambiar el dia', 'cambiar mi pedido']);
  if (esCambioEntrega) return 'cambio';
  // "cambiar/cambio" sin contexto de entrega → cambio de PRODUCTO (devolución)
  if (_incluye(t, ['cambiar', 'cambio', 'necesito cambiar'])) return 'devolucion';

  // 2 · Estado del pedido
  if (_incluye(t, ['pedido', 'donde esta', 'dónde está', 'donde esta mi', 'estado de mi',
    'cuando llega', 'cuándo llega', 'mi orden', 'mi compra', 'que paso con', 'qué pasó con',
    'cuando me llega', 'cuándo me llega'])) return 'pedido';

  // 2 · Entrega (puntos / horarios / costo)
  if (_incluye(t, ['envío', 'envio', 'punto', 'puntos', 'entrega', 'costo', 'retiro',
    'recoger', 'horario', 'lugar', 'a donde', 'adonde', 'c807'])) return 'entrega';

  // 1 · Producto específico (stock / talla / precio)
  if (_incluye(t, ['talla', 'tallas', 'precio', 'cuánto', 'cuanto', 'stock', 'disponible',
    'tienen', 'tenés', 'tenes'])) return 'producto';

  // Código de pedido ("BRT-1024", "BAR-..."): el cliente responde al pedido del bot y quiere su estado
  if (/\b(brt|bar)-[\w-]+/i.test(t)) return 'pedido';

  // Saludo / ayuda / duda / opciones o intención poco clara → menú
  return 'menu';
}

async function telefonoCindy(): Promise<string> {
  try {
    const { data } = await supabase.from('config_operativa')
      .select('valor').eq('clave', 'contacto_hablar_con').maybeSingle();
    const v = String((data as any)?.valor || '').replace(/\D/g, '');
    if (v.length === 8) return '+503 ' + v.slice(0, 4) + '-' + v.slice(4);
    if (v.length === 11 && v.startsWith('503')) return '+503 ' + v.slice(3, 7) + '-' + v.slice(7);
    return '+503 7662-6575';
  } catch (_e) { return '+503 7662-6575'; }
}

async function fraseEstadoPedido(ref: string): Promise<string | null> {
  const { data: ord } = await supabase.from('orders')
    .select('reference, status')
    .ilike('reference', '%' + ref + '%')
    .order('id', { ascending: false }).limit(1);
  if (!ord || !ord.length) return null;
  const o = ord[0] as any;
  const r = o.reference || ref;
  if (o.status === 'cancelado') {
    return 'Tu pedido *' + r + '* fue *cancelado*. Si tenés dudas, escribinos 😊';
  }
  if (o.status === 'entregado') {
    return 'Tu pedido *' + r + '* ya fue *entregado ✅*. ¡Gracias por comprar con nosotras! 💛';
  }
  const { data: desp } = await supabase.from('despachos')
    .select('estado_logistico')
    .eq('order_reference', r);
  const estados = (desp || []).map((d: any) => d.estado_logistico || '');
  if (estados.some(e => e === 'salio')) {
    return 'Tu pedido *' + r + '* va *en camino 🚚*. Ya salió rumbo a tu punto de entrega 😊';
  }
  if (estados.some(e => e === 'listo')) {
    return 'Tu pedido *' + r + '* ya está *listo para entregar 🎉*. Te avisamos cuando salga 😊';
  }
  return 'Tu pedido *' + r + '* fue *recibido ✅* y está por prepararse. Te avisamos cuando esté listo 😊';
}

async function estadoPedido(tNorm: string, texto?: string): Promise<string> {
  try {
    // Si por costumbre el cliente manda un código (ej. BAR-…), se usa ese.
    const m = (texto || '').match(/\b(brt|bar)-[\w-]+/i);
    if (m) {
      const frase = await fraseEstadoPedido(m[0]);
      if (frase) return frase + VER_EN_PERFIL;
    }
    // Código corto (ej. MERQDR: lo último de la referencia), por si escribe desde otro número.
    const corto = (texto || '').trim().toUpperCase().match(/^[A-Z0-9]{4,8}$/);
    if (corto) {
      const { data: porCodigo } = await supabase.from('orders').select('reference')
        .ilike('reference', '%' + corto[0]).order('id', { ascending: false }).limit(1);
      const refCorto = String(((porCodigo || [])[0] as any)?.reference || '');
      if (refCorto) {
        const fraseCorta = await fraseEstadoPedido(refCorto);
        if (fraseCorta) return fraseCorta + VER_EN_PERFIL;
      }
    }
    // Si no, se busca el último pedido del número que escribe.
    const { data } = await supabase.from('orders')
      .select('reference')
      .ilike('customer_phone', '%' + tNorm.slice(-8) + '%')
      .order('id', { ascending: false }).limit(1);
    if (data && data.length) {
      const frase = await fraseEstadoPedido((data[0] as any).reference);
      if (frase) return frase + VER_EN_PERFIL;
    }
    return 'No encontré pedidos con este número 😊' + VER_EN_PERFIL
      + '\n\nSi acabás de comprar y todavía no aparece, escribinos y lo revisamos.';
  } catch (_e) {
    return 'El estado de tus pedidos lo ves en tu perfil 👇' + VER_EN_PERFIL;
  }
}

async function infoProducto(texto: string): Promise<string> {
  const stop = new Set(['hola', 'buenas', 'buenos', 'tienen', 'tenes', 'tenés', 'tiene', 'hay',
    'quiero', 'busco', 'busca', 'estoy', 'para', 'como', 'cómo', 'cuanto', 'cuánto', 'cuesta',
    'precio', 'precios', 'stock', 'disponible', 'disponibles', 'talla', 'tallas', 'color',
    'colores', 'necesito', 'me', 'el', 'la', 'los', 'las', 'un', 'una', 'de', 'en', 'y', 'o',
    'si', 'no', 'mas', 'más', 'favor', 'por', 'fav', 'q', 'x', 'porfa']);
  const palabras = (texto || '').toLowerCase().replace(/[¿?!.,]/g, ' ').split(/\s+/)
    .filter(w => w.length >= 4 && !stop.has(w));
  if (!palabras.length) {
    return '¡Hola! 😊 Contame qué producto te interesa (nombre o foto) y te confirmo '
      + 'disponibilidad, tallas y colores al toque.';
  }
  try {
    const { data } = await supabase.from('inventory')
      .select('name, sale_price, stock, sizes, colors')
      .eq('active', true)
      .ilike('name', '%' + palabras[0] + '%')
      .limit(5);
    if (data && data.length) {
      const lineas = (data as any[]).map(p => {
        const precio = p.sale_price != null ? '$' + Number(p.sale_price).toFixed(2) : 'consultar';
        const partes = ['*' + String(p.name).trim() + '* — ' + precio];
        if (p.sizes) partes.push('tallas: ' + String(p.sizes));
        if (p.colors) partes.push('colores: ' + String(p.colors));
        partes.push('disponibles: ' + (p.stock ?? 0));
        return '· ' + partes.join(' · ');
      });
      return '¡Hola! 😊 Esto encontré:\n\n' + lineas.join('\n') +
        '\n\n¿Te lo reservo? Hacemos retiro en punto BARATUSS (gratis) o envío por C807 (+$1.00).';
    }
    return '¡Hola! 😊 Contame qué producto te interesa (nombre o foto) y te confirmo '
      + 'disponibilidad, tallas y colores al toque.';
  } catch (_e) {
    return '¡Hola! 😊 Contame qué producto te interesa (nombre o foto) y te confirmo '
      + 'disponibilidad, tallas y colores al toque.';
  }
}

async function responderMenu(intent: MenuIntent, tel: string, texto: string): Promise<string | null> {
  const tNorm = String(tel).replace(/\D/g, '');

  if (intent === 'shop') {
    return '¡Claro! 🛍️ Podés ver todo nuestro catálogo y comprar en línea acá:\n\n' + SITIO_WEB;
  }
  if (intent === 'humano') {
    return '*Asistencia personalizada* 👩🏻\n\nTe atendemos al:\n\n*' + (await telefonoCindy()) + '*\n\n'
      + 'Escribinos por acá y te responde una persona de Baratuss.';
  }
  if (intent === 'factura') return await correoDeFactura(tNorm);
  if (intent === 'devolucion') {
    return POLITICA_DEVOLUCION;
  }
  if (intent === 'promociones') return PROMOCIONES_ACTIVAS;
  if (intent === 'horarios' || intent === 'lugares') return await textoLugaresYdias();
  if (intent === 'puntos') return await textoPuntosEntregaCompleto();
  if (intent === 'formas_pago') return METODOS_PAGO;
  if (intent === 'facturas') return await textoFacturas(tNorm);
  if (intent === 'pago') return METODOS_PAGO;
  if (intent === 'entrega') {
    return '¡Hola! 😊 Retiro en punto BARATUSS es *gratis*. También hay envío por agencia C807 por '
      + '*+$1.00* (solo pagando con tarjeta).\n\n📍 *Puntos de retiro:* ' + (await textoPuntosEntrega())
      + VER_EN_PERFIL;
  }
  if (intent === 'pedido') return await estadoPedido(tNorm, texto);
  if (intent === 'producto') return await infoProducto(texto);
  // 'cambio' se maneja aparte (enviarWALista); 'menu' y cualquier otro → menú principal
  return MENU_PRINCIPAL;
}

// Registro detallado de cada interacción del menú (en vez de avisar a Telegram por cada click).
async function registrarClick(telefono: string, texto: string, intent: string, respuesta: string, tipo: string) {
  try {
    await supabase.from('dudu_menu_log').insert({
      telefono, texto, intent, respuesta, tipo_respuesta: tipo
    });
  } catch (_e) { /* silencioso */ }
}

// Menú principal como LISTA interactiva (botones) — más claro que pedir que escriban un número.
async function enviarMenuPrincipal(telefono: string): Promise<boolean> {
  const rows = [
    { id: 'menu_1', title: 'Comprar productos', description: 'Ver el catálogo y comprar en línea' },
    { id: 'menu_2', title: 'Pedidos y entregas', description: 'Estado de mi pedido y puntos de retiro' },
    { id: 'menu_3', title: 'Pagos y facturación', description: 'Cómo pagar y solicitar factura' },
    { id: 'menu_4', title: 'Cambios y devoluciones', description: 'Política de cambios y devoluciones' },
    { id: 'menu_5', title: 'Promociones', description: 'Ofertas y cupones vigentes' },
    { id: 'menu_6', title: 'Asistencia personalizada', description: 'Te atiende una persona de Baratuss' }
  ];
  try {
    const r = await fetch('https://graph.facebook.com/v21.0/' + PHONE_ID + '/messages', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + WA_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp', to: telefono, type: 'interactive',
        interactive: {
          type: 'list',
          header: { type: 'text', text: 'BARATUSS 💛' },
          body: { text: '¡Hola! Soy Dudu, tu asistente de Baratuss. Elegí una opción:' },
          footer: { text: 'Menú principal' },
          action: { button: 'Ver opciones', sections: [{ title: '¿En qué te ayudo?', rows }] }
        }
      })
    });
    const d = await r.json();
    if (d?.messages?.[0]?.id) {
      await guardarSaliente(telefono, 'MENÚ PRINCIPAL (lista interactiva)', d.messages[0].id, 'interactive');
      return true;
    }
    if (d?.error) {
      await avisarTelegram('⚠️ NO SE PUDO ENVIAR EL MENÚ\n\nA: +' + telefono +
        '\nMotivo: ' + (d.error.title || '') + ' — ' + (d.error.message || ''));
    }
    return false;
  } catch (_e) { return false; }
}

serve(async (req) => {
  const url = new URL(req.url);

  // ===== VERIFICACION DE META (GET) =====
  if (req.method === 'GET') {
    const mode = url.searchParams.get('hub.mode');
    const token = url.searchParams.get('hub.verify_token');
    const challenge = url.searchParams.get('hub.challenge');
    if (mode === 'subscribe' && token === VERIFY_TOKEN) {
      return new Response(challenge || '', { status: 200, headers: { 'Content-Type': 'text/plain' } });
    }
    return new Response('Forbidden', { status: 403 });
  }

  // ===== MENSAJES ENTRANTES (POST) =====
  if (req.method === 'POST') {
    const raw = await req.text();
    const firma = req.headers.get('x-hub-signature-256');
    // Modo de prueba interno: permite simular mensajes sin firma de Meta (header x-test-key)
    const TEST_KEY = Deno.env.get('WA_TEST_KEY') || '';
    const testKeyRecibida = req.headers.get('x-test-key') || '';
    const esPrueba = !!TEST_KEY && testKeyRecibida === TEST_KEY;
    if (!esPrueba && !(await firmaValida(raw, firma))) {
      return new Response(JSON.stringify({ ok: false, error: 'firma invalida' }), {
        status: 401, headers: { 'Content-Type': 'application/json' }
      });
    }

    /* Si algo falla adentro, igual se le contesta a quien escribió. */
    let telEmergencia = '';
    try {
      const body = JSON.parse(raw || '{}');
      let guardados = 0, cruzados = 0, respondidos = 0, errores = 0;

      for (const entry of body.entry || []) {
        /* La cuenta de WhatsApp (WABA) viene en entry.id: se guarda una vez
           para poder administrar plantillas desde el panel. */
        try {
          if (entry && entry.id) {
            await supabase.from('config_operativa')
              .upsert({ clave: 'waba_id', valor: String(entry.id) }, { onConflict: 'clave' });
          }
        } catch (e) { /* no rompe el webhook */ }

        for (const change of entry.changes || []) {
          const value = change.value || {};
          const phoneNumberId = value.metadata?.phone_number_id || null;
          const displayPhone = value.metadata?.display_phone_number || null;

          const contactos: Record<string, string | null> = {};
          for (const c of value.contacts || []) {
            contactos[String(c.wa_id || '')] = c.profile?.name || null;
          }

          // ===== MEJORA: registrar los ESTADOS DE ENTREGA de los mensajes salientes =====
          for (const st of (value.statuses || [])) {
            const estado = String(st.status || '');
            const err = (st.errors && st.errors[0]) || null;
            const motivo = err ? ((err.title || '') + ': ' + (err.error_data?.details || err.message || '')) : null;
            try {
              await supabase.from('wa_mensajes').update({
                estado_entrega: estado,
                error_entrega: motivo,
                entregado_en: (estado === 'delivered' || estado === 'read') ? new Date().toISOString() : null
              }).eq('wa_message_id', String(st.id || ''));
            } catch (_e) { /* silencioso */ }
            if (estado === 'failed') {
              await avisarTelegram('⚠️ MENSAJE NO ENTREGADO POR WHATSAPP\n\nA: +' + (st.recipient_id || '?') +
                '\nMotivo: ' + (motivo || 'desconocido') +
                '\n\n(Verificar si ese número tiene WhatsApp activo)');
            }
          }

          for (const msg of value.messages || []) {
            const tel = String(msg.from || '');
            if (tel) telEmergencia = tel;
            const texto = extraerTexto(msg);
            const ts = msg.timestamp ? new Date(Number(msg.timestamp) * 1000).toISOString() : null;
            const ult8 = tel.slice(-8);

            /* Si acaba de abrir un caso de devolución de paquete, la próxima frase ES la razón. */
            try {
              const frase = String(texto || '').trim();
              /* Los botones y las listas NO son la razón: son toques. Solo cuenta lo escrito. */
              const esToque = String((msg as any).type || '') === 'interactive';
              const esComando = esToque || !frase || frase.length < 4
                || /^(menu|menú|hola|buenas|gracias|1|2|3|4|5|6|si|sí|no)$/i.test(frase);
              if (!esComando) {
                const hace3h = new Date(Date.now() - 3 * 3600000).toISOString();
                const { data: pendDev } = await supabase.from('devoluciones_paquete')
                  .select('id,folio').ilike('cliente_telefono', '%' + ult8 + '%')
                  .eq('origen', 'bot').gte('creado_en', hace3h)
                  .like('razon', '(pendiente%').order('creado_en', { ascending: false }).limit(1);
                const pDev: any = (pendDev || [])[0] || null;
                if (pDev) {
                  await supabase.from('devoluciones_paquete').update({
                    razon: frase.slice(0, 400), actualizado_en: new Date().toISOString()
                  }).eq('id', pDev.id);
                  await responderWhatsApp(tel, 'Anotado 💛 Tu caso *' + (pDev.folio || '') + '* ya quedó con lo que me contaste.\n\n'
                    + 'Te escribimos para coordinar: la pieza la dejás en el *punto de entrega* más cercano.');
                  await botonesSeguir(tel);
                  await avisarTelegram('📦 DEVOLUCIÓN: la clienta contó qué pasó\n\nCaso: ' + (pDev.folio || '') +
                    '\nTexto: ' + frase.slice(0, 300));
                  respondidos++;
                  continue;
                }
              }
            } catch (_e) { /* si falla, sigue el flujo normal */ }

            // ANTI-ABUSO: máximo 20 mensajes por hora por cliente (protege el sistema)
            try {
              const hace1h = new Date(Date.now() - 3600000).toISOString();
              const { count } = await supabase.from('wa_mensajes')
                .select('id', { count: 'exact', head: true })
                .eq('telefono', tel).eq('direccion', 'entrante').gte('wa_timestamp', hace1h);
              if ((count || 0) > 20) {
                await avisarTelegram('⚠️ EXCESO DE MENSAJES DE UN CLIENTE\n\nNúmero: +' + tel +
                  '\nMensajes en la última hora: ' + count + '\n(No se respondió automáticamente)');
                errores++;
                continue;
              }
            } catch (_e) { /* si el control falla, no se bloquea al cliente */ }

            // 1) Despacho activo de ese cliente
            const { data: desp } = await supabase
              .from('despachos')
              .select('id, notas, estado_logistico, customer_phone, customer_name, destino, order_reference, created_at')
              .ilike('customer_phone', '%' + ult8 + '%')
              .neq('estado_logistico', 'entregado')
              .not('estado_logistico', 'in', '("contingencia","reprogramado","cancelado","reembolsado","no-show","no-retirado","vencido","no-disponible")')
              .order('id', { ascending: false })
              .limit(1)
              .maybeSingle();

            // 2) Guardar SIEMPRE el mensaje (historial + bandeja del panel)
            // ⚠️ ANTI-DUPLICADO (arreglo 2026-09-18): si este mensaje YA está en la bitácora,
            // no se procesa de nuevo. Meta reintenta entregas el mismo mensaje y, sin esto,
            // el cliente recibía DOS veces la misma respuesta automática.
            if (msg.id) {
              const { data: yaEsta } = await supabase
                .from('wa_mensajes').select('id').eq('wa_message_id', String(msg.id)).limit(1);
              if (yaEsta && yaEsta.length > 0) {
                console.log('mensaje repetido ignorado:', msg.id);
                continue;
              }
            }

            const { error: errIns } = await supabase.from('wa_mensajes').upsert({
              wa_message_id: msg.id || null,
              telefono: tel,
              nombre_perfil: contactos[tel] ?? null,
              texto,
              tipo: msg.type || 'text',
              direccion: 'entrante',
              phone_number_id: phoneNumberId,
              display_phone_number: displayPhone,
              order_reference: (desp as any)?.order_reference || null,
              despacho_id: (desp as any)?.id || null,
              wa_timestamp: ts
            }, { onConflict: 'wa_message_id', ignoreDuplicates: true });
            if (errIns) errores++; else guardados++;

            // ================== VERIFICACIÓN POR WHATSAPP "escribinos primero" (sin código) ==================
            // El checkout genera un token corto (iniciar-verificacion-wa) y la clienta manda
            // "Hola BARATUSS 💛 Confirmar {TOKEN}" desde SU número. Acá se valida el token y
            // se marca ese número como verificado en verif_datos.
            const mToken = String(texto || '').match(/confirmar\s+([A-Z0-9]{6})/i);
            if (mToken) {
              try {
                const token = mToken[1].toUpperCase();
                const tNorm = normalizarTel(tel);
                const hash = await hashCodigo(token, tNorm);

                const ahoraTok = Date.now();
                const { data: pend } = await supabase.from('verif_codigos')
                  .select('id, expira_en')
                  .eq('tipo', 'telefono').eq('dato', tNorm).eq('codigo_hash', hash)
                  .is('consumido_en', null)
                  .order('creado_en', { ascending: false }).limit(1);
                const p = pend && pend.length ? pend[0] : null;

                if (p && new Date(p.expira_en).getTime() >= ahoraTok) {
                  const nowISO = new Date().toISOString();
                  await supabase.from('verif_codigos').update({ verificado_en: nowISO, consumido_en: nowISO }).eq('id', p.id);
                  const { data: existente } = await supabase.from('verif_datos')
                    .select('id').eq('tipo', 'telefono').eq('dato', tNorm).is('revocado_en', null).maybeSingle();
                  if (existente) {
                    await supabase.from('verif_datos').update({ canal: 'whatsapp', verificado_en: nowISO }).eq('id', existente.id);
                  } else {
                    await supabase.from('verif_datos').insert({ tipo: 'telefono', dato: tNorm, canal: 'whatsapp', verificado_en: nowISO });
                  }
                  await responderWhatsApp(tNorm, '¡Listo! ✅ Tu número quedó verificado. Volvé a la página y seguí con tu pedido 💛');
                  await avisarTelegram('✅ VERIFICACIÓN WHATSAPP\n\nNúmero: +' + tNorm + '\n(Token confirmado por la clienta)');
                  continue;
                } else {
                  await responderWhatsApp(tNorm, '🙈 No encontramos ese código de confirmación. Volvé a la página y tocá "Confirmar por WhatsApp" de nuevo 💛');
                  continue;
                }
              } catch (eTok) { console.log('error verificación token', String(eTok)); }
            }

            // ================== CONTINGENCIAS DE ENTREGA (plan v1.2) ==================
            // Se atiende ANTES que el resto: si el mensaje es una respuesta al menú de
            // recuperación (cliente) o al menú de niveles (Cindy), se maneja acá y se corta.
            try {
              const t8 = String(tel).replace(/\D/g, '');
              const limpio = String(texto || '').trim().toLowerCase();
              const opcionId = String(msg.interactive?.list_reply?.id || msg.interactive?.button_reply?.id || '');
              const CONT_URL = 'https://lizybztwnlrlvsrmgnug.functions.supabase.co/contingencia';
              const PAGOS_URL = 'https://lizybztwnlrlvsrmgnug.functions.supabase.co/pagos-noshow';
              /* NO-SHOW: si la clienta tiene un caso abierto, TODO lo que escribe oprime
                 se resuelve ahí (reagendar por fechas y horas, o cancelar con motivo). */
              try {
                const { data: casosNS } = await supabase.from('incidencias_entrega')
                  .select('id, estado').eq('customer_phone', t8).eq('tipo', 'no_show')
                  .in('estado', ['esperando_cliente', 'esperando_cindy', 'eligiendo_fecha', 'eligiendo_hora', 'motivo_cancelacion', 'confirmar_cancelacion'])
                  .order('id', { ascending: false }).limit(1);
                if (casosNS && casosNS.length) {
                  await fetch(PAGOS_URL, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '') },
                    body: JSON.stringify({ accion: 'noshow_opcion', incidencia_id: casosNS[0].id, opcion: opcionId, texto: String(texto || '').slice(0, 200) }),
                  });
                  continue;
                }
              } catch (eNS) { console.log('error noshow router', String(eNS)); }

              const llamarCont = async (payload: Record<string, unknown>) => {
                try {
                  const r = await fetch(CONT_URL, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '') },
                    body: JSON.stringify(payload),
                  });
                  return await r.json().catch(() => null);
                } catch (e) { console.log('error contingencia', String(e)); return null; }
              };

              // (a) CINDY aprueba un nivel (1..5)
              if (t8 === '50376626575') {
                const n = parseInt(limpio.replace(/[^1-5]/g, '').slice(0, 1), 10);
                if (n >= 1 && n <= 5) {
                  const { data: pend } = await supabase.from('incidencias_entrega').select('id')
                    .eq('estado', 'esperando_aprobacion').order('id', { ascending: false }).limit(1);
                  if (pend && pend.length) {
                    await llamarCont({ accion: 'aprobar_nivel', incidencia_id: pend[0].id, nivel: n });
                    await avisarTelegram('🎚️ Nivel ' + n + ' aprobado por Cindy (caso #' + pend[0].id + ')');
                    continue;
                  }
                }
              }

              // (a2) CINDY responde el menú de PERSONA DE ENTREGA (1 = escalar · 2 = cancelar)
              if (t8 === '50376626575') {
                const nEsc = parseInt(limpio.replace(/[^1-2]/g, '').slice(0, 1), 10);
                if (nEsc === 1 || nEsc === 2) {
                  const hoyDia = new Date(Date.now() - 6 * 3600000).toISOString().slice(0, 10);
                  const { data: pendDia } = await supabase.from('entregas_dias')
                    .select('fecha').is('accion', null).not('notificado_en', 'is', null)
                    .gte('fecha', hoyDia).order('fecha', { ascending: true }).limit(1);
                  if (pendDia && pendDia.length) {
                    const fechaDia = pendDia[0].fecha;
                    const bonita = fechaBonitaISO(fechaDia);
                    if (nEsc === 1) {
                      // ESCALAR → la siguiente persona (Isabel), y se desbloquea el día
                      const { data: cfg } = await supabase.from('config_operativa')
                        .select('clave,valor').in('clave', ['isabel_nombre', 'isabel_telefono']);
                      const mapa: Record<string, string> = {};
                      for (const c of cfg || []) mapa[c.clave] = c.valor;
                      const nombreE = mapa['isabel_nombre'] || 'Isabel';
                      const telE = mapa['isabel_telefono'] || '7888-0766';
                      await supabase.from('entregas_dias').update({
                        accion: 'escalar', entregador: nombreE, entregador_tel: telE,
                        decidido_en: new Date().toISOString()
                      }).eq('fecha', fechaDia);
                      await supabase.from('ventanas_bloqueadas').delete().eq('fecha_bloqueada', fechaDia);
                      await responderWhatsApp(t8, '¡Listo! 🙌 El ' + bonita + ' entrega ' + nombreE + ' (' + telE + '). A cada clienta le aviso quién le toca. 💛');
                      await avisarTelegram('🔗 Cindy ESCALÓ las entregas del ' + bonita + ' → ' + nombreE + ' ' + telE);
                    } else {
                      // CANCELAR → se bloquea el día (ya lo bloquea el calendario)
                      await supabase.from('entregas_dias').update({
                        accion: 'cancelar', decidido_en: new Date().toISOString()
                      }).eq('fecha', fechaDia);
                      await responderWhatsApp(t8, '¡Listo! 🚫 Cancelaste las entregas del ' + bonita + '. Ese día queda bloqueado. 💛');
                      await avisarTelegram('🚫 Cindy CANCELÓ las entregas del ' + bonita);
                    }
                    continue;
                  }
                }
              }

              // (b) CLIENTE elige del menú de recuperación (1/2/3 o palabras)
              let opcion = '';
              if (opcionId.startsWith('cont_')) opcion = opcionId.slice(5);
              else if (/^1\b/.test(limpio) || limpio.includes('reagend')) opcion = 'reagendar';
              else if (/^2\b/.test(limpio) || limpio.includes('reembolso') || limpio.includes('devolu')) opcion = 'reembolso';
              else if (/^3\b/.test(limpio) || limpio.includes('mantener') || limpio.includes('cupon') || limpio.includes('cupón')) opcion = 'mantener';

              // 🟢 ¿Está contestando la propuesta (leve/moderado) con SÍ o NO?
              if (!opcion) {
                const { data: abiertasNivel } = await supabase.from('incidencias_entrega')
                  .select('id, tipo, estado, nivel_propuesto')
                  .eq('customer_phone', t8).in('estado', ['abierta', 'esperando_cliente', 'esperando_aprobacion', 'esperando_reemplazo', 'esperando_reposicion', 'rechazo', 'reposicion_llegada', 'reembolso_pendiente'])
                  .order('id', { ascending: false }).limit(1);
                const cn = abiertasNivel ? abiertasNivel[0] : null;
                if (cn && (cn.nivel_propuesto === 'leve' || cn.nivel_propuesto === 'moderado')) {
                  let opNivel = '';
                  if (/^(1|si|sí|acepto|aceptar|dale|ok|va|de acuerdo)\b/i.test(limpio)) opNivel = '1';
                  else if (/^(2|no|rechazo|rechazar|nel)\b/i.test(limpio)) opNivel = '2';
                  if (opNivel) {
                    const rNivel = await llamarCont({ accion: 'opcion_cliente', incidencia_id: cn.id, opcion: opNivel, telefono: t8 });
                    if (rNivel && (rNivel.total_nuevo || rNivel.rechazo)) continue;  // ya quedó avisada con el precio nuevo
                  }
                }
              }

              if (opcion) {
                const { data: abiertas } = await supabase.from('incidencias_entrega').select('id, tipo, estado')
                  .eq('customer_phone', t8).in('estado', ['abierta', 'esperando_cliente', 'esperando_aprobacion', 'esperando_reemplazo', 'esperando_reposicion', 'rechazo', 'reposicion_llegada', 'reembolso_pendiente'])
                  .order('id', { ascending: false }).limit(1);
                if (abiertas && abiertas.length) {
                  const caso = abiertas[0];

                  // (b2) el NO-SHOW ya se resolvió arriba, con sus pasos

                  // (b3) AJUSTE DE PEDIDO (escenario 3): 1 = devolución · 2 = crédito
                  if (String(caso.tipo) === 'ajuste') {
                    const opAj = (/^1\b/.test(limpio) || limpio.includes('devol') || limpio.includes('devolu') || limpio.includes('dinero') || limpio.includes('reembol')) ? '1'
                      : (/^2\b/.test(limpio) || limpio.includes('credito') || limpio.includes('crédito') || limpio.includes('saldo') || limpio.includes('cupon') || limpio.includes('cupón')) ? '2'
                      : '';
                    if (opAj) {
                      try {
                        await fetch(CONT_URL, {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '') },
                          body: JSON.stringify({ accion: 'ajuste_opcion', incidencia_id: caso.id, opcion: opAj }),
                        });
                      } catch (eAj) { console.log('error ajuste opcion', String(eAj)); }
                      await responderWhatsApp(t8, opAj === '1'
                        ? '¡Listo! 💛 Cindy procesa la devolución y te aviso apenas esté 🙂'
                        : '¡Listo! 💛 Te mandé el crédito con su código para tu próxima compra 🎟️');
                      await avisarTelegram('✂️ Cliente eligió la opción *' + opAj + '* en el ajuste #' + caso.id);
                      continue;
                    }
                  }

                  // (b) CONTINGENCIA (planes anteriores)
                  const rCont = await llamarCont({ accion: 'opcion_cliente', incidencia_id: caso.id, opcion, telefono: t8 });
                  // Si la respuesta ya cerró el caso (leve/moderado), la función ya le avisó con el precio nuevo.
                  if (rCont && (rCont.total_nuevo || rCont.rechazo || rCont.reemplazo || rCont.reemplazo_no || rCont.eleccion || rCont.espera_reposicion || rCont.no_espera || rCont.dias_ofrecidos || rCont.horas_ofrecidas || rCont.agendado || rCont.cancelado || rCont.sin_fechas)) {
                    await avisarTelegram('💬 Cliente eligió *' + opcion + '* en el caso #' + caso.id);
                    continue;
                  }
                  await responderWhatsApp(t8, '¡Recibido! 🙌 Le paso tu elección a Cindy y te confirmo en un ratito 💛');
                  await avisarTelegram('💬 Cliente eligió *' + opcion + '* en el caso #' + caso.id);
                  continue;
                }
              }
            } catch (eCont) { console.log('error bloque contingencias', String(eCont)); }

            if (!desp) {
              // ===== MENÚ PRINCIPAL DUDU (30-sep-2026) =====
              // Cliente sin pedido activo: se orienta con el menú o se responde su consulta directa.
              // Cada interacción se registra en dudu_menu_log (sin avisar a Telegram por cada click).
              const idSinPedido = msg.interactive?.button_reply?.id || msg.interactive?.list_reply?.id || '';
              /* ── DEVOLUCIÓN DE PAQUETE: solo dentro de las 24 h de la entrega ── */
              if (idSinPedido === 'dev_ini' || String(idSinPedido).startsWith('dev_m|')) {
                const { data: dsDev } = await supabase.from('despachos')
                  .select('*').ilike('customer_phone', '%' + ult8 + '%')
                  .eq('estado_logistico', 'entregado')
                  .order('updated_at', { ascending: false }).limit(1);
                const dDev: any = (dsDev || [])[0] || null;

                if (idSinPedido === 'dev_ini') {
                  if (!dDev) {
                    await responderWhatsApp(tel, 'No encontré un paquete entregado con este número 🤔\n\n'
                      + 'Si ya te llegó, tocá *Asistencia* y lo revisamos juntas.');
                    await botonesSeguir(tel);
                    respondidos++;
                    continue;
                  }
                  const horasDev = (Date.now() - new Date(String(dDev.updated_at)).getTime()) / 3600000;
                  if (horasDev > 24) {
                    await responderWhatsApp(tel, 'Pasaron *' + Math.round(horasDev) + ' horas* desde tu entrega 😔\n\n'
                      + 'El plazo para cambios y devoluciones es de *24 horas*, así que ya sería *extratiempo* y por acá no se puede gestionar.\n\n'
                      + 'Si querés, tocá *Asistencia* y lo conversamos.');
                    await botonesSeguir(tel);
                    respondidos++;
                    continue;
                  }
                  await enviarListaOpciones(tel, 'Devolver un paquete',
                    'Estás dentro del plazo (' + Math.round(horasDev) + ' h desde tu entrega) 💛 ¿Qué pasó? 👇',
                    [{ id: 'dev_m|roto', title: 'Llegó roto / quebrado', description: 'Se rompió en el camino' },
                     { id: 'dev_m|manchado', title: 'Manchado o defecto', description: 'Mancha, costura, cierre…' },
                     { id: 'dev_m|talla_color', title: 'Otra talla o color', description: 'No era la que pediste' },
                     { id: 'dev_m|falto_pieza', title: 'Faltó una pieza', description: 'El paquete vino incompleto' },
                     { id: 'dev_m|no_era', title: 'No era lo que pedí', description: 'Producto equivocado' }], 'Ver motivos');
                  respondidos++;
                  continue;
                }

                /* eligió el motivo: se registra el caso (folio DEV-xxxx) */
                const motivoDev = String(idSinPedido).split('|')[1] || 'no_era';
                const horasDev2 = dDev && dDev.updated_at
                  ? (Date.now() - new Date(String(dDev.updated_at)).getTime()) / 3600000 : null;
                let folioDev = '';
                try {
                  const { data: insDev } = await supabase.from('devoluciones_paquete').insert({
                    order_reference: dDev ? (dDev.order_reference || null) : null,
                    cliente_nombre: dDev ? (dDev.customer_name || null) : null,
                    cliente_telefono: dDev ? (dDev.customer_phone || null) : ('+' + tel),
                    producto: dDev ? (dDev.nombre_capturado || null) : null,
                    talla: dDev ? (dDev.talla || null) : null,
                    motivo: motivoDev,
                    razon: '(pendiente: lo cuenta por WhatsApp)',
                    origen: 'bot', estado: 'solicitada',
                    entregado_en: dDev ? (dDev.updated_at || null) : null,
                    horas_desde_entrega: horasDev2,
                    dentro_plazo: horasDev2 == null ? null : horasDev2 <= 24,
                  }).select().maybeSingle();
                  folioDev = String((insDev && (insDev as any).folio) || '');
                } catch (_e) { /* si falla, se avisa abajo */ }

                const nombreDev = String((dDev && dDev.customer_name) || '').split(' ')[0] || 'linda';
                await responderWhatsApp(tel, 'Listo ' + nombreDev + ' 💛 Quedó registrado tu caso *' + (folioDev || 'nuevo') + '*.\n\n'
                  + 'Contame en *una frase* qué pasó (o mandame la foto por acá) y lo agrego al caso.\n\n'
                  + 'La pieza la vas a dejar en el *punto de entrega* más cercano.');
                await avisarTelegram('📦 DEVOLUCIÓN DE PAQUETE (WhatsApp)\n\nCaso: ' + (folioDev || '—') +
                  '\nCliente: ' + ((dDev && dDev.customer_name) || '—') + ' +' + tel +
                  '\nPedido: ' + ((dDev && dDev.order_reference) || '—') +
                  '\nMotivo: ' + motivoDev + '\n(Espera la razón y la foto)');
                respondidos++;
                continue;
              }

              if (idSinPedido === 'cam_reag' || idSinPedido === 'cam_canc') {
                await responderWhatsApp(tel, 'No encontré un pedido activo con este número 😊' + VER_EN_PERFIL);
                await botonesSeguir(tel);
                respondidos++;
                continue;
              }
              if (String(idSinPedido).startsWith('cont_')) {
                await responderWhatsApp(t8, '¡Recibido! 💛 Ya lo estoy revisando — te confirmo en un ratito.');
                continue;
              }
              const intent = clasificarMenu(texto, idSinPedido);

              // Submenús de segundo nivel (Pedidos y entregas · Pagos y facturación)
              if (await responderConBotones(intent, tel)) {
                respondidos++;
                await registrarClick(tel, texto, intent, 'submenú', 'botones');
                continue;
              }

              // 'cambio' (cambio de ENTREGA) mantiene el flujo de ventanas ya existente
              if (intent === 'cambio') {
                await registrarClick(tel, texto, intent, 'menú de ventanas', 'ventanas');
                await enviarWALista(tel, 'cliente');
                continue;
              }

              // 'menu' → lista interactiva (botones); si no se puede, texto plano
              if (intent === 'menu') {
                const okLista = await enviarMenuPrincipal(tel);
                if (!okLista) await responderWhatsApp(tel, MENU_PRINCIPAL);
                if (okLista) respondidos++;
                await registrarClick(tel, texto, intent, 'menú principal', 'menu');
                continue;
              }

              const respuesta = await responderMenu(intent, tel, texto);
              const ok = respuesta ? await responderWhatsApp(tel, respuesta) : false;
              if (ok) respondidos++;
              if (ok && intent !== 'humano' && intent !== 'menu') await botonesSeguir(tel);
              await registrarClick(tel, texto, intent, respuesta || '', 'texto');
              continue;
            }

            // 3) Clasificar y actuar según la DIRECTIVA
            const idInteractivo = msg.interactive?.button_reply?.id || msg.interactive?.list_reply?.id || '';
            let notas = ((desp as any).notas as string) || '';
            const nombre = String((desp as any).customer_name || 'cliente').split(' ')[0];
            const destino = (desp as any).destino || 'tu punto de entrega';
            /* Mismo reloj que el motor de seguimiento (hora de El Salvador),
               para que la bitácora quede en orden y no se mezclen horas. */
            const sello = new Date(Date.now() - 6 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
            const primeraRespuesta = !notas.includes('RESP-OK');

            // 3a) ELECCIÓN DE VENTANA → revalida cupo y decide: automático (caso seguro) o aprobación humana
            if (idInteractivo.startsWith('VEN_')) {
              const elegida = VENTANAS_DEF.find(v => v.id === idInteractivo);
              const tituloVent = elegida ? (elegida.titulo + ' (' + elegida.desc + ')') : idInteractivo;
              const destinoNuevo = DESTINOS_VENTANA[idInteractivo] || tituloVent;
              const cuenta = await ocupacionVentanas();
              const ocupada = (cuenta[idInteractivo] || 0) >= CUPO_POR_VENTANA;

              if (ocupada) {
                notas += '\n⚠️ VENTANA LLENA ' + sello + ': ' + tituloVent;
                await supabase.from('despachos').update({ notas: notas.trim().slice(-4000), visto: false }).eq('id', (desp as any).id);
                await responderWhatsApp(tel, 'Uy ' + nombre + ', esa ventana se acaba de llenar 😮 Te muestro las que todavía tienen lugar:');
                await enviarWALista(tel, nombre);
                await avisarTelegram('⚠️ VENTANA LLENA al elegir\n\nCliente: ' + (desp as any).customer_name +
                  '\nQuería: ' + tituloVent + '\n(Se le ofrecieron las disponibles)');
                continue;
              }

              // ===== ¿Caso seguro para aprobar automáticamente? =====
              // 1) NO debe haber reprogramado antes (ni automática ni manual)  2) el bloque actual NO es hoy
              const yaReprogramo = notas.includes('VENTANA CAMBIADA') ||
                                   notas.includes('VENTANA SOLICITADA') ||
                                   notas.includes('Ventana pedida');
              const primeraVez = !yaReprogramo;
              const fechaActual = fechaBloque(destino, (desp as any).created_at);
              const hoySV = new Date(Date.now() - 6 * 3600000);
              const bloqueHoy = fechaActual !== null &&
                fechaActual.toISOString().slice(0, 10) === hoySV.toISOString().slice(0, 10);
              const bloqueadasV = await ventanasBloqueadas();
              const automatico = primeraVez && !bloqueHoy && !bloqueadasV.has(idInteractivo);

              if (automatico) {
                // ✅ APROBACIÓN AUTOMÁTICA (caso seguro): se cambia la ventana y se avisa
                notas += '\n✅ VENTANA CAMBIADA (auto) ' + sello + ': ' + destinoNuevo;
                await supabase.from('despachos').update({
                  destino: destinoNuevo, notas: notas.trim().slice(-4000), visto: false
                }).eq('id', (desp as any).id);
                cruzados++;
                await responderWhatsApp(tel, '¡Listo ' + nombre + '! 🙌 Tu entrega quedó reprogramada para ' +
                  destinoNuevo + '. Te esperamos. Cualquier cosa, escribinos por acá.');
                await avisarTelegram('✅ REPROGRAMACIÓN APROBADA AUTOMÁTICAMENTE\n\nPedido: ' +
                  (desp as any).order_reference + '\nCliente: ' + (desp as any).customer_name +
                  '\nDe: ' + destino + '\nA: ' + destinoNuevo +
                  '\nCupo de la ventana nueva: ' + (cuenta[idInteractivo] || 0) + '/' + CUPO_POR_VENTANA +
                  '\n(Cliente notificado. Sin acción requerida.)');
                continue;
              }

              // 🙋 Requiere aprobación humana (última hora, segunda vez o conflicto)
              notas += '\n🔄 VENTANA SOLICITADA ' + sello + ': ' + tituloVent;
              await supabase.from('despachos').update({ notas: notas.trim().slice(-4000), visto: false }).eq('id', (desp as any).id);
              cruzados++;
              await responderWhatsApp(tel, '¡Listo ' + nombre + '! Anotamos tu preferencia: ' +
                tituloVent + '. Te confirmamos el cambio en breve. 🙌');
              await avisarTelegram('🔄 SOLICITUD DE REPROGRAMACIÓN — REQUIERE APROBACIÓN\n\nPedido: ' +
                (desp as any).order_reference + '\nCliente: ' + (desp as any).customer_name +
                '\nDe: ' + destino + '\nA: ' + tituloVent +
                '\nCupo de esa ventana: ' + (cuenta[idInteractivo] || 0) + '/' + CUPO_POR_VENTANA +
                (bloqueHoy ? '\n⚠️ Es para HOY (última hora)' : '') +
                (!primeraVez ? '\n⚠️ Ya había reprogramado antes' : '') +
                '\n\n(Decidir con Cindy antes de confirmar)');
              continue;
            }

            const clase = clasificar(texto, idInteractivo);

            // Marcas de respuesta por TIPO (una consulta o un cambio siempre merecen respuesta,
            // aunque ya se haya respondido antes una cortesía)
            const respondidoConf = notas.includes('RESP-CONF') || notas.includes('RESP-OK');
            const respondidoPreg = notas.includes('PREG-RESP');

            /* ===== CAMBIO DE ENTREGA: reagendar o cancelar ===== */
            const btnId = String(msg.interactive?.button_reply?.id || msg.interactive?.list_reply?.id || '');
            if (btnId === 'cam_reag' || btnId === 'cam_canc' || btnId.startsWith('rg_d|') ||
                btnId.startsWith('rg_h|') || btnId.startsWith('canc_')) {
              const refP = String((desp as any).order_reference || '');
              let n2 = String((desp as any).notas || '');

              if (btnId === 'cam_reag') {
                const dias = await diasDisponibles();
                if (!dias.length) {
                  await responderWhatsApp(tel, 'Por ahora no hay días abiertos en el calendario 🙏 Te escribe Cindy para coordinar.');
                } else {
                  const filas = dias.map(d => {
                    const f = new Date(d.fecha + 'T12:00:00');
                    const etq = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'][f.getDay()] + ' ' + f.getDate() + '/' + (f.getMonth() + 1);
                    return { id: ('rg_d|' + d.fecha + '|' + d.lugar + '|' + d.desde + '|' + d.hasta).slice(0, 200), title: (etq + ' · ' + d.lugar).slice(0, 24), description: d.desde + ' a ' + d.hasta };
                  });
                  await enviarListaOpciones(tel, 'Reagendar entrega', 'Elegí el día y el lugar que te sirva 👇', filas, 'Ver días');
                }
                n2 += '\n📅 REAG-PEDIDO ' + sello;
                await supabase.from('despachos').update({ notas: n2.trim().slice(-4000), visto: false }).eq('id', (desp as any).id);
                respondidos++;
                continue;
              }

              if (btnId === 'cam_canc') {
                await enviarListaOpciones(tel, 'Cancelar el pedido',
                  '¿Me contás por qué lo cancelás? 💛 Así lo dejamos anotado.',
                  [
                    { id: 'canc_ya', title: 'Ya no lo quiero', description: 'Cancelo el pedido y libero la pieza' },
                    { id: 'canc_precio', title: 'El precio / el envío', description: 'Me pareció caro' },
                    { id: 'canc_otra', title: 'Otra razón', description: 'Prefiero contarlo por acá' },
                    { id: 'canc_reag2', title: 'Mejor reagendar', description: 'Quiero cambiar el día' },
                  ], 'Ver motivos');
                n2 += '\n📅 CANC-PREGUNTA ' + sello;
                await supabase.from('despachos').update({ notas: n2.trim().slice(-4000), visto: false }).eq('id', (desp as any).id);
                respondidos++;
                continue;
              }

              if (btnId === 'canc_reag2') {
                const dias = await diasDisponibles();
                const filas = dias.map(d => {
                  const f = new Date(d.fecha + 'T12:00:00');
                  const etq = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'][f.getDay()] + ' ' + f.getDate() + '/' + (f.getMonth() + 1);
                  return { id: ('rg_d|' + d.fecha + '|' + d.lugar + '|' + d.desde + '|' + d.hasta).slice(0, 200), title: (etq + ' · ' + d.lugar).slice(0, 24), description: d.desde + ' a ' + d.hasta };
                });
                await enviarListaOpciones(tel, 'Reagendar entrega', 'Elegí el día y el lugar que te sirva 👇', filas, 'Ver días');
                respondidos++;
                continue;
              }

              if (btnId.startsWith('rg_d|')) {
                const [, fecha, lugar, desde, hasta] = btnId.split('|');
                /* Solo las horas que todavía tienen lugar (2 clientas por turno). */
                const horas = await horasConLugar(fecha, lugar, desde, hasta);
                if (!horas.length) {
                  const dias2 = await diasDisponibles();
                  const filas2 = dias2.map(d => {
                    const f = new Date(d.fecha + 'T12:00:00');
                    const etq = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'][f.getDay()] + ' ' + f.getDate() + '/' + (f.getMonth() + 1);
                    return { id: ('rg_d|' + d.fecha + '|' + d.lugar + '|' + d.desde + '|' + d.hasta).slice(0, 200), title: (etq + ' · ' + d.lugar).slice(0, 24), description: d.desde + ' a ' + d.hasta };
                  });
                  if (filas2.length) {
                    await responderWhatsApp(tel, 'Ese día ya se llenó 😔 Te muestro las otras fechas con lugar.');
                    await enviarListaOpciones(tel, 'Reagendar entrega', 'Elegí otro día 👇', filas2, 'Ver días');
                  } else {
                    await responderWhatsApp(tel, 'No quedan horarios con lugar en el calendario 🙏 Tocá *Asistencia* y te ayudamos.');
                  }
                  respondidos++;
                  continue;
                }
                const filas = horas.map(h => ({ id: ('rg_h|' + fecha + '|' + lugar + '|' + desde + '|' + hasta + '|' + h).slice(0, 200), title: h }));
                await enviarListaOpciones(tel, 'Elegí la hora', 'Día ' + fecha + ' en ' + lugar + '. Turnos de 30 minutos 👇', filas, 'Ver horas');
                n2 += '\n📅 REAG-DIA ' + sello + ': ' + fecha + ' ' + lugar;
                await supabase.from('despachos').update({ notas: n2.trim().slice(-4000), visto: false }).eq('id', (desp as any).id);
                respondidos++;
                continue;
              }

              if (btnId.startsWith('rg_h|')) {
                const [, fecha, lugar, desde, hasta, hora] = btnId.split('|');
                /* La base permite UN turno por pedido: se suelta el viejo antes de tomar el nuevo. */
                let viejoT: any = null;
                try {
                  const { data: viejos } = await supabase.from('turnos_reservas')
                    .select('fecha,lugar,hora').eq('reference', refP).limit(1);
                  viejoT = (viejos && viejos[0]) || null;
                  await supabase.from('turnos_reservas').delete().eq('reference', refP);
                  await supabase.from('bloques_dia').delete().eq('reference', refP);
                } catch (_e) { /* sigue igual */ }
                /* Se toma el turno de verdad: si se llenó mientras elegía, no se pisa a nadie. */
                let turnoOk = true, turnoDet: any = null;
                try {
                  const { data: rT } = await supabase.rpc('tomar_turno', {
                    p_reference: refP, p_fecha: fecha, p_lugar: lugar, p_hora: hora
                  });
                  turnoDet = rT || null;
                  turnoOk = !!(rT && rT.ok);
                } catch (_e) { turnoOk = false; }
                if (!turnoOk) {
                  if (viejoT) {
                    try {
                      await supabase.rpc('tomar_turno', {
                        p_reference: refP, p_fecha: String(viejoT.fecha).slice(0, 10),
                        p_lugar: String(viejoT.lugar), p_hora: String(viejoT.hora).slice(0, 5)
                      });
                    } catch (_e) { /* si tampoco se puede, queda sin turno y lo ve Cindy */ }
                  }
                  const motivoT = String(turnoDet && turnoDet.motivo || '');
                  const txtT = motivoT === 'turno_lleno' ? 'Ese horario se acaba de llenar 😔'
                    : motivoT === 'bloque_ocupado' ? 'Ese día ya está agendado en ' + String(turnoDet && turnoDet.lugar || 'otro punto') + ' 😔'
                    : motivoT === 'sede_repetida' ? 'Ese día ya hay una entrega en ' + lugar + ' 😔'
                    : 'Ese horario ya no está disponible 😔';
                  await responderWhatsApp(tel, txtT + ' Te muestro las fechas que quedan 👇');
                  const dias3 = await diasDisponibles();
                  if (dias3.length) {
                    const filas3 = dias3.map(d => {
                      const f = new Date(d.fecha + 'T12:00:00');
                      const etq = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'][f.getDay()] + ' ' + f.getDate() + '/' + (f.getMonth() + 1);
                      return { id: ('rg_d|' + d.fecha + '|' + d.lugar + '|' + d.desde + '|' + d.hasta).slice(0, 200), title: (etq + ' · ' + d.lugar).slice(0, 24), description: d.desde + ' a ' + d.hasta };
                    });
                    await enviarListaOpciones(tel, 'Reagendar entrega', 'Elegí otro día 👇', filas3, 'Ver días');
                  } else {
                    await responderWhatsApp(tel, 'No quedan horarios con lugar 🙏 Tocá *Asistencia* y lo vemos juntos.');
                  }
                  respondidos++;
                  continue;
                }
                const f = new Date(fecha + 'T12:00:00');
                const nombres = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
                const destinoNuevo = nombres[f.getDay()].slice(0, 3) + ' — ' + lugar + ' (' + desde + '-' + hasta + ') · ' + hora;
                const anterior = String((desp as any).destino || '');
                await supabase.from('despachos').update({
                  fecha_programada: fecha,
                  destino: destinoNuevo,
                  reprogramado_de: anterior,
                  estado_logistico: 'pendiente-preparacion',
                  updated_at: new Date().toISOString(),
                }).eq('order_reference', refP);
                await supabase.from('orders').update({ status: 'pendiente', delivery_point: lugar, updated_at: new Date().toISOString() }).eq('reference', refP);
                /* Se borran los avisos viejos (recordatorio y confirmación) para que
                   el motor vuelva a avisarle con la FECHA NUEVA. */
                n2 = n2.split('\n').filter(l => !/📤 RECORD-AM|📤 RECORD-PM|📤 CONF-2H|📤 RESP-CONF|✅ CONF/.test(l)).join('\n');
                n2 += '\n✅ REAG-OK ' + sello + ': ' + destinoNuevo;
                await supabase.from('despachos').update({ notas: n2.trim().slice(-4000), visto: false }).eq('id', (desp as any).id);
                await responderWhatsApp(tel, '¡Listo ' + nombre + '! 💛 Quedó reagendada.\n\n📅 *' + destinoNuevo + '*\n📦 Pedido ' + refP + '\n\nTe escribo de nuevo un día antes para confirmar.');
                await avisarTelegram('🔄 CLIENTE REAGENDÓ\n\nPedido: ' + refP + '\nNuevo: ' + destinoNuevo + '\nAntes: ' + anterior);
                respondidos++;
                continue;
              }

              if (btnId === 'canc_ya' || btnId === 'canc_precio' || btnId === 'canc_otra') {
                const motivos: Record<string, string> = {
                  canc_ya: 'ya no lo quiero',
                  canc_precio: 'el precio / el costo de envío',
                  canc_otra: 'otra razón',
                };
                const resC = await cancelarPorCliente(refP, motivos[btnId] || 'sin motivo', tel);
                if (!resC.ok) {
                  /* fuera de plazo o ya entregado: cancelarPorCliente ya respondió.
                     si no respondió (no encontró el pedido), se contesta igual. */
                  if (!resC.fuera && !resC.tarde) {
                    await responderWhatsApp(tel, 'No encontré un pedido activo con este número 🤔\n\n'
                      + 'Tocá *Asistencia* si necesitás ayuda.');
                    await botonesSeguir(tel);
                  }
                  respondidos++;
                  continue;
                }
                n2 += '\n🚫 CANCELADO ' + sello + ': ' + (motivos[btnId] || '');
                await supabase.from('despachos').update({ notas: n2.trim().slice(-4000), visto: false }).eq('id', (desp as any).id);
                respondidos++;
                continue;
              }
            }

            /* Devolución de paquete pedida con el pedido TODAVÍA sin entregar */
            if (btnId === 'dev_ini' || btnId.startsWith('dev_m|')) {
              await responderWhatsApp(tel, 'Todavía no marcamos tu pedido como *entregado* 📦\n\n'
                + 'La devolución se abre cuando ya lo recibiste (tenés *24 horas* desde ese momento).\n\n'
                + 'Si creés que hay un error, tocá *Asistencia* y lo revisamos.');
              await botonesSeguir(tel);
              respondidos++;
              continue;
            }

            if (clase === 'confirmacion') {
              if (!notas.includes('✅ CONF')) notas += '\n✅ CONF ' + sello + ': ' + texto;
              if (!respondidoConf) {
                const quien = await personaEntrega(destino, (desp as any).created_at || '');
                const cuerpoConf = quien.canal === 'agencia'
                  ? '¡Perfecto, ' + nombre + '! 💛 Tu paquete sale hacia la *agencia C807* y te aviso en cuanto llegue para que lo retires con tu DUI.'
                  : '¡Perfecto, ' + nombre + '! 💛 Ahí te esperamos.\n\n' +
                    'La persona que te entregará es *' + quien.nombre + '*, comunicate al *' + quien.tel + '* para recoger tu paquete.';
                const ok = await responderWhatsApp(tel, cuerpoConf);
                if (ok) { notas += '\n📤 RESP-CONF ' + sello; respondidos++; }
              }
              await supabase.from('despachos').update({ notas: notas.trim().slice(-4000), visto: false }).eq('id', (desp as any).id);
              cruzados++;
              await avisarTelegram('✅ CLIENTE CONFIRMÓ' + (respondidoConf ? '' : ' (respuesta enviada)') +
                '\n\nPedido: ' + (desp as any).order_reference + '\nCliente: ' + (desp as any).customer_name +
                '\nMensaje: "' + texto + '"');

            } else if (clase === 'pregunta') {
              notas += '\n💬 PREG ' + sello + ': ' + texto;
              // MEJORA: las consultas SIEMPRE reciben respuesta (no las bloquea un agradecimiento previo)
              if (!respondidoPreg) {
                const ok = await responderWhatsApp(tel,
                  'Hola ' + nombre + ' 👋 Tu entrega de BARATUSS está programada para ' + destino + '.');
                if (ok) { notas += '\n📤 PREG-RESP ' + sello; respondidos++; }
                await enviarBotonera(tel, '¿Necesitás cambiar algo? Tocá una opción 👇',
                  [{ id: 'cam_reag', titulo: 'Cambiar mi entrega' }, { id: 'menu_6', titulo: 'Hablar con Cindy' }], 'Tu entrega');
              }
              await supabase.from('despachos').update({ notas: notas.trim().slice(-4000), visto: false }).eq('id', (desp as any).id);
              cruzados++;
              await avisarTelegram('❓ CONSULTA DE CLIENTE' + (respondidoPreg ? '' : ' (respondida)') +
                '\n\nPedido: ' + (desp as any).order_reference + '\nCliente: ' + (desp as any).customer_name +
                '\nMensaje: "' + texto + '"');

            } else if (clase === 'cambio') {
              notas += '\n🔄 REPROG ' + sello + ': ' + texto;
              /* Primero se le pregunta qué quiere hacer: reagendar o cancelar. */
              const yaPreguntado = (notas.match(/📅 CAMBIO-PREG/g) || []).length;
              if (yaPreguntado === 0) {
                const okBtn = await enviarBotonera(tel,
                  'Sin problema ' + nombre + ' 💛 ¿Qué preferís hacer con tu pedido?',
                  [{ id: 'cam_reag', titulo: 'Reagendar' }, { id: 'cam_canc', titulo: 'Cancelar' }], 'Tu entrega');
                if (okBtn) { notas += '\n📅 CAMBIO-PREG ' + sello; respondidos++; }
                await supabase.from('despachos').update({ notas: notas.trim().slice(-4000), visto: false }).eq('id', (desp as any).id);
                cruzados++;
                await avisarTelegram('🔄 CLIENTE NO PODRÁ\n\nPedido: ' + (desp as any).order_reference +
                  '\nCliente: ' + (desp as any).customer_name + '\nSe le preguntó: reagendar o cancelar.');
                continue;
              }
              // Menú de ventanas: se envía la primera vez, y se reenvía si el cliente insiste (pudo perderlo). Máximo 2 envíos.
              const enviosMenu = (notas.match(/📤 MENU-VENT/g) || []).length;
              const vecesPideCambio = (notas.match(/🔄 REPROG/g) || []).length;
              if (enviosMenu === 0 || (vecesPideCambio >= 3 && enviosMenu < 2)) {
                const okLista = await enviarWALista(tel, nombre);
                if (okLista) notas += '\n📤 MENU-VENT ' + sello;
              } else {
                /* Ya se le mandó el menú de horarios: se le responde igual, con botones. */
                await enviarBotonera(tel, 'Te vuelvo a mandar las fechas disponibles 👇 Si no te aparecen, tocá una opción.',
                  [{ id: 'cam_reag', titulo: 'Ver fechas' }, { id: 'menu_6', titulo: 'Hablar con Cindy' }], 'Cambiar entrega');
              }
              await supabase.from('despachos').update({ notas: notas.trim().slice(-4000), visto: false }).eq('id', (desp as any).id);
              cruzados++;
              await avisarTelegram('🔄 CLIENTE PIDE REPROGRAMAR — REQUIERE APROBACIÓN\n\nPedido: ' +
                (desp as any).order_reference + '\nCliente: ' + (desp as any).customer_name +
                '\nMensaje: "' + texto + '"\n\n(No se respondió automáticamente: espera decisión de Cindy/Leo)');

            } else {
              notas += '\n💬 MSG ' + sello + ': ' + texto;
              await supabase.from('despachos').update({ notas: notas.trim().slice(-4000), visto: false }).eq('id', (desp as any).id);
              cruzados++;
              await avisarTelegram('💬 MENSAJE DE CLIENTE\n\nPedido: ' + (desp as any).order_reference +
                '\nCliente: ' + (desp as any).customer_name + '\nMensaje: "' + texto + '"');
              // Cindy (20-oct-2026): aunque tenga pedido activo, si escribe algo que no es de la
              // entrega (saludo, devolución, promos, etc.), se le responde con el menú de opciones.
              const intentMenu = clasificarMenu(texto, idInteractivo);
              if (intentMenu === 'menu') {
                const okLista = await enviarMenuPrincipal(tel);
                if (!okLista) await responderWhatsApp(tel, MENU_PRINCIPAL);
                if (okLista) respondidos++;
                await registrarClick(tel, texto, intentMenu, 'menú principal', 'menu');
              } else if (await responderConBotones(intentMenu, tel)) {
                respondidos++;
                await registrarClick(tel, texto, intentMenu, 'submenú', 'botones');
              } else {
                const respuestaMenu = await responderMenu(intentMenu, tel, texto);
                const okMenu = respuestaMenu ? await responderWhatsApp(tel, respuestaMenu) : false;
                if (okMenu) respondidos++;
                if (okMenu && intentMenu !== 'humano' && intentMenu !== 'menu') await botonesSeguir(tel);
                await registrarClick(tel, texto, intentMenu, respuestaMenu || '', 'texto');
              }
            }
          }
        }
      }

      return new Response(JSON.stringify({ ok: true, guardados, cruzados, respondidos, errores }), {
        status: 200, headers: { 'Content-Type': 'application/json' }
      });
    } catch (e) {
      // Red de seguridad: ninguna clienta se queda sin respuesta por un error interno.
      try {
        if (telEmergencia) {
          await responderWhatsApp(telEmergencia,
            '¡Gracias por escribir a BARATUSS! 💛 Estamos revisando tu mensaje, te contestamos en un ratito.'
            + VER_EN_PERFIL);
          await avisarTelegram('⚠️ FALLA DEL BOT — se respondió con el mensaje de respaldo\n\nA: +' +
            telEmergencia + '\nError: ' + String(e));
        }
      } catch (_e2) { /* si ni así se puede, queda el aviso de arriba */ }
      // Siempre 200 para que Meta no reintente en bucle
      return new Response(JSON.stringify({ ok: false, error: String(e) }), {
        status: 200, headers: { 'Content-Type': 'application/json' }
      });
    }
  }

  return new Response('Method not allowed', { status: 405 });
});
