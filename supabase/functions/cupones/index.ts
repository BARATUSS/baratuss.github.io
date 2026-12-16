// ========================================================================
// cupones — validar y usar cupones (plan v1.2 · Etapa 3)
// 2026-09-18
//
// Acciones:
//   validar → ¿sirve este código? (lo usa el checkout para mostrar el descuento)
//   usar    → aplica el cupón al pedido REAL: recalcula el descuento desde los items
//             del pedido (solo producto, con tope), lo marca usado de forma atómica
//             y lo deja guardado en el pedido. Si el total del pedido no coincide con
//             lo esperado, avisa al negocio (posible manipulación desde el navegador).
//
// Reglas: solo producto (nunca envío), un solo uso, 30 días, no acumulable, con tope.
// ========================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY  = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const TG_TOKEN     = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
const TG_CHAT      = Deno.env.get('TELEGRAM_CHAT_ID') ?? '';

const supabase = createClient(SUPABASE_URL, SERVICE_KEY);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

const MOTIVOS: Record<string, string> = {
  no_existe: 'Ese código no existe',
  inactivo: 'Ese cupón ya no está activo',
  ya_usado: 'Ese cupón ya fue usado',
  vencido: 'Ese cupón ya venció',
  no_corresponde: 'Ese cupón es de otro cliente',
  pedido_no_existe: 'No encontramos el pedido',
};

async function avisarTelegram(texto: string) {
  if (!TG_TOKEN || !TG_CHAT) return;
  try {
    await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: TG_CHAT, text: texto, parse_mode: 'Markdown' }),
    });
  } catch (_e) { /* silencio */ }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  let b: any = {};
  try { b = await req.json(); } catch (_e) { /* sin body */ }
  const accion = String(b.accion || '');

  try {
    // ---------- VALIDAR ----------
    if (accion === 'validar') {
      const { data, error } = await supabase.rpc('validar_cupon', {
        p_codigo: String(b.codigo || ''),
        p_telefono: b.telefono ? String(b.telefono) : null,
        p_subtotal: Number(b.subtotal || 0) || null,
      });
      if (error) return json({ ok: false, error: error.message });
      const r = data as any;
      if (r && r.ok === false) r.mensaje = MOTIVOS[r.motivo] || 'Cupón no disponible';
      return json(r ?? { ok: false, error: 'sin_respuesta' });
    }

    // ---------- COTIZAR (cupón o código de amiga, para ver el descuento antes de pagar) ----------
    // No consume nada: solo dice si el código sirve y cuánto vale. El pedido lo
    // vuelve a validar crear-pedido (ahí sí se aplica de verdad).
    if (accion === 'cotizar') {
      const codigo = String(b.codigo || '').trim().toUpperCase();
      if (!codigo) return json({ ok: false, motivo: 'vacio' });
      try {
        const { data: vc } = await supabase.rpc('validar_cupon', {
          p_codigo: codigo,
          p_telefono: b.telefono ? String(b.telefono) : null,
          p_subtotal: Number(b.subtotal || 0) || null,
        });
        const r = vc as any;
        if (r && r.ok) return json({ ok: true, tipo: 'cupon', codigo, valor: Number(r.valor || 0), tope: r.tope ?? null, mensaje: 'Cupón aplicado' });
        if (r && r.motivo && r.motivo !== 'no_existe') {
          return json({ ok: false, tipo: 'cupon', motivo: r.motivo, mensaje: MOTIVOS[r.motivo] || 'Cupón no disponible' });
        }
      } catch (_e) { /* seguimos con referido */ }

      // Código de amiga: 10% con tope $5. «Las dos ganan»: quien lo escribe
      // tiene 10% en su primera compra y la amiga recibe su cupón de 10%.
      // Vale para invitada y para clienta con cuenta (no se usa el código propio).
      if (b.sesion_token) {
        try {
          const rq = await fetch(SUPABASE_URL + '/auth/v1/user', {
            headers: { apikey: SERVICE_KEY, Authorization: 'Bearer ' + String(b.sesion_token) },
          });
          if (rq.ok) {
            const yo = await rq.json().catch(() => null);
            const { data: perfilPropio } = await supabase.from('profiles')
              .select('id').eq('id', (yo as any)?.id || '').maybeSingle();
            if (perfilPropio && String((perfilPropio as any).id) === String((yo as any)?.id)) {
              const { data: duenio } = await supabase.from('profiles')
                .select('id').eq('codigo_referido', codigo).maybeSingle();
              if (duenio && String((duenio as any).id) === String((yo as any)?.id)) {
                return json({ ok: false, motivo: 'codigo_propio', mensaje: 'No podés usar tu propio código 😊' });
              }
            }
          }
        } catch (_e) { /* seguimos */ }
      }
      const { data: perfil } = await supabase.from('profiles')
        .select('id, name, codigo_referido, telefono_verificado, phone').eq('codigo_referido', codigo).maybeSingle();
      if (perfil) {
        /* Las DOS tienen que tener su WhatsApp confirmado (regla de la tienda). */
        if (!(perfil as any).telefono_verificado || !String((perfil as any).phone || '').trim()) {
          return json({ ok: false, motivo: 'amiga_sin_whatsapp', mensaje: 'Ese código de amiga aún no está activo: tu amiga debe confirmar su WhatsApp primero 💛' });
        }
        const nombre = String((perfil as any).name || '').split(' ')[0] || 'tu amiga';
        return json({ ok: true, tipo: 'referido', codigo, valor: 10, tope: 5, de: nombre, mensaje: 'Código de ' + nombre + ' ✅ 10% (tope $5)' });
      }
      return json({ ok: false, motivo: 'no_existe', mensaje: 'Ese código no existe. Revisá cómo te lo escribió tu amiga 💗' });
    }

    // ---------- USAR ----------
    if (accion === 'usar') {
      const ref = String(b.reference || '');
      if (!ref) return json({ ok: false, error: 'falta_reference' });

      const { data, error } = await supabase.rpc('usar_cupon', {
        p_codigo: String(b.codigo || ''),
        p_reference: ref,
      });
      if (error) return json({ ok: false, error: error.message });
      const r = data as any;

      // Verificación de total: productos + envío − descuento debe dar el total del pedido
      if (r && r.ok) {
        const { data: ped } = await supabase.from('orders')
          .select('total, delivery_fee').eq('reference', ref).limit(1);
        const totalPedido = Number(ped?.[0]?.total || 0);
        const esperado = Number(r.subtotal_productos || 0) + Number(r.envio_sin_descuento || 0) - Number(r.descuento || 0);
        if (Math.abs(esperado - totalPedido) > 0.02) {
          await avisarTelegram(
            `⚠️ *CUPÓN: el total no cuadra*\n📦 ${ref}\n🎟️ ${r.codigo} (−$${r.descuento})\n`
            + `Esperado: $${esperado.toFixed(2)} · Guardado: $${totalPedido.toFixed(2)}\n`
            + `_Revisar el pedido antes de entregar._`);
        }
      }
      return json(r ?? { ok: false, error: 'sin_respuesta' });
    }

    // ---------- DISPONIBLE (nombre de usuario / código de amiga) ----------
    // Al crear cuenta, la clienta elige su "nombre de usuario" y ese es su código
    // de amiga (profiles.codigo_referido). Acá se valida que no esté tomado.
    if (accion === 'disponible') {
      const codigo = String(b.codigo || '').trim().toUpperCase().replace(/[^A-Z0-9._-]/g, '');
      if (codigo.length < 3) return json({ ok: false, error: 'El nombre de usuario debe tener al menos 3 letras o números' });
      const { data } = await supabase.from('profiles')
        .select('id').eq('codigo_referido', codigo).maybeSingle();
      return json({ ok: true, disponible: !data, codigo });
    }

    // ---------- LISTAR (Mis cupones) ----------
    if (accion === 'listar') {
      const digitos = String(b.telefono || '').replace(/\D/g, '');
      const uid = b.user_id ? String(b.user_id) : null;
      if (!digitos && !uid) return json({ ok: false, error: 'falta_telefono' });
      let q = supabase.from('cupones')
        .select('codigo, valor, tope, expira_en, usado_en, activo, origen, creado_en')
        .order('creado_en', { ascending: false });
      if (uid) q = q.eq('user_id', uid);
      else {
        /* El teléfono viene escrito de mil formas (7888-0766 / 50378880766):
           se buscan todas las variantes para que el cupón no se pierda. */
        const sin503 = digitos.replace(/^503/, '');
        const variantes = [...new Set([digitos, sin503, '503' + sin503])].filter(Boolean);
        q = q.in('cliente_telefono', variantes.length ? variantes : [digitos]);
      }
      const { data, error } = await q;
      if (error) return json({ ok: false, error: error.message });
      return json({ ok: true, cupones: data || [] });
    }

    return json({ ok: false, error: 'accion_desconocida', accion }, 400);
  } catch (e) {
    console.log('ERROR cupones:', String(e));
    return json({ ok: false, error: String(e).slice(0, 300) });
  }
});
