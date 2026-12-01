// ============================================================
// BARATUSS · avisar-pedido
// Avisa a Cindy (chat privado) CADA VEZ que entra un pedido.
//
// SIN datos personales: no manda nombre, teléfono ni dirección —
// solo el código, el total, la forma de pago, cuántos artículos y
// el punto de retiro.
//
// Quién la llama: un trigger SQL (AFTER INSERT / UPDATE OF payment_status
// en `orders`) vía net.http_post ⇒ cubre TODOS los caminos de compra
// (efectivo por el servidor, tarjeta por Wompi) sin depender de la PC.
//
// Idempotencia: la tabla `avisos_pedido` (reference = PK) se reclama
// ANTES de enviar; si el insert no devuelve fila, otro ya lo tomó.
//
// Seguridad: pública (no-verify-jwt) pero exige la clave AVISO_KEY en
// el encabezado x-baratuss-key.
// ============================================================

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const TG_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') || '';
const CINDY = (Deno.env.get('SALUD_TELEGRAM_CHAT_ID') || '8635242458').trim();
const AVISO_KEY = Deno.env.get('AVISO_KEY') || '';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

const rest = (path: string, init: RequestInit = {}) =>
  fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });

/** Manda el texto al privado de Cindy. Devuelve true solo si Telegram aceptó. */
async function avisar(texto: string): Promise<boolean> {
  if (!TG_TOKEN) return false;
  try {
    const r = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: CINDY, text: texto, disable_web_page_preview: true }),
    });
    const d = await r.json().catch(() => ({}));
    return r.ok && (d as { ok?: boolean }).ok === true;
  } catch (_e) {
    return false;
  }
}

const dinero = (n: unknown) => `$${Number(n || 0).toFixed(2)}`;

function horaLocal(iso: unknown): string {
  try {
    return new Date(String(iso)).toLocaleString('es-SV', {
      timeZone: 'America/El_Salvador',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch (_e) {
    return '';
  }
}

function formaPago(m: unknown): string {
  const s = String(m || '').toLowerCase();
  if (s === 'tarjeta') return '💳 Tarjeta';
  if (s === 'efectivo') return '💵 Efectivo';
  return '—';
}

function contarArticulos(items: unknown): number {
  if (!Array.isArray(items)) return 0;
  return items.reduce((s, i) => s + (Number((i as Record<string, unknown>)?.qty) || 1), 0);
}

/** Arma el cuerpo del aviso SIN datos personales. */
function armar(p: Record<string, unknown>, prueba = false): string {
  const piezas = [
    prueba ? '🔔 PRUEBA — así se verá cada pedido nuevo' : '🛍️ NUEVO PEDIDO',
    `📦 ${p.reference ?? '—'}`,
    `💰 Total: ${dinero(p.total)}`,
    formaPago(p.payment_method),
    `🧺 ${contarArticulos(p.items)} artículo(s)`,
  ];
  if (p.delivery_point) piezas.push(`📍 Retiro: ${p.delivery_point}`);
  if (Number(p.cupon_descuento) > 0) piezas.push(`🎟️ Cupón: −${dinero(p.cupon_descuento)}`);
  piezas.push(`🕒 ${horaLocal(p.created_at)}`);
  return piezas.join('\n');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ ok: false, error: 'metodo_no_permitido' }, 405);

  const key = (req.headers.get('x-baratuss-key') || '').trim();
  if (!AVISO_KEY || key !== AVISO_KEY) return json({ ok: false, error: 'no_autorizado' }, 401);

  const body = await req.json().catch(() => ({})) as Record<string, unknown>;

  // --- Modo prueba: mensaje de ejemplo, no toca la base ---
  if (body.prueba === true) {
    const enviado = await avisar(armar({
      reference: 'BAR-PRUEBA',
      total: 14.5,
      payment_method: 'tarjeta',
      items: [{ qty: 2 }],
      delivery_point: 'Metrocentro (sábado)',
      created_at: new Date().toISOString(),
    }, true));
    return json({ ok: enviado, prueba: true });
  }

  const referencia = String(body.reference || body.referencia || '').trim();
  if (!referencia) return json({ ok: false, error: 'falta_referencia' }, 400);

  // --- 1) Reclamar el aviso (idempotente) ---
  const rc = await rest('avisos_pedido', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ reference: referencia }),
  });
  if (!rc.ok) {
    // 409 = ya reclamado por otra corrida u otra instancia ⇒ no repetir
    return json({ ok: true, ya_avisado: true });
  }
  const reclamado = await rc.json().catch(() => []);
  if (!Array.isArray(reclamado) || reclamado.length === 0) {
    return json({ ok: true, ya_avisado: true });
  }

  // --- 2) Leer el pedido ---
  const rp = await rest(
    `orders?reference=eq.${encodeURIComponent(referencia)}&select=reference,total,payment_method,payment_status,items,delivery_point,cupon_descuento,created_at&limit=1`,
  );
  const pedidos = await rp.json().catch(() => []);
  const p = Array.isArray(pedidos) ? pedidos[0] as Record<string, unknown> : null;

  if (!p) {
    // El pedido no existe (pago rechazado y borrado): liberar el reclamo
    await rest(`avisos_pedido?reference=eq.${encodeURIComponent(referencia)}`, { method: 'DELETE' });
    return json({ ok: false, error: 'pedido_no_encontrado' }, 404);
  }

  // --- 3) Enviar ---
  const enviado = await avisar(armar(p));
  if (!enviado) {
    // No salió: devolver el reclamo para que el próximo intento lo tome
    await rest(`avisos_pedido?reference=eq.${encodeURIComponent(referencia)}`, { method: 'DELETE' });
    return json({ ok: false, error: 'telegram_fallo' }, 502);
  }

  return json({ ok: true, avisado: referencia });
});
