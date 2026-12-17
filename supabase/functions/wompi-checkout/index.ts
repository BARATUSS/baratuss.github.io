import { serve } from 'https://deno.land/std@0.177.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { verificacionActiva, telefonoVerificado, correoVerificado, normalizarTel } from '../_shared/verificacion.ts'
import { premiarReferidor } from '../_shared/referidos.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || '';

const supabase = createClient(
  SUPABASE_URL,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
);

/* Credenciales de Wompi desde los secretos del proyecto (el repo es público). */
const WOMPI_CLIENT_ID = Deno.env.get('WOMPI_CLIENT_ID') || '';
const WOMPI_CLIENT_SECRET = Deno.env.get('WOMPI_CLIENT_SECRET') || '';

async function getWompiToken() {
  const r = await fetch('https://id.wompi.sv/connect/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: WOMPI_CLIENT_ID, client_secret: WOMPI_CLIENT_SECRET, audience: 'wompi_api' })
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error_description || d.error);
  return d.access_token;
}

// Averigua de quién es una sesión (para el programa de referidos).
// Se pregunta a la API de autenticación: así el id que llega NO se puede falsificar.
async function usuarioDeToken(token: string): Promise<string> {
  if (!token) return '';
  try {
    const r = await fetch((Deno.env.get('SUPABASE_URL') || '') + '/auth/v1/user', {
      headers: { apikey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '', Authorization: 'Bearer ' + token },
    });
    if (!r.ok) return '';
    const u = (await r.json().catch(() => null)) as Record<string, unknown> | null;
    return u && u.id ? String(u.id) : '';
  } catch (_e) {
    return '';
  }
}

// ===== FECHA DE ENTREGA =====
// La clienta elige un día concreto en el checkout (regla de las 24 h).
// Si no viene, se calcula con el día de la semana del punto.
function fechaDeEntrega(datos: any): string | null {
  const punto = String(datos?.delivery_point || '').toLowerCase();
  const esMie = /mi[eé]|miercoles/.test(punto);
  const esSab = /s[aá]b|sabado/.test(punto);
  if (!esMie && !esSab) return null;

  const sv = new Date(Date.now() - 6 * 3600 * 1000);
  const hoy = Date.UTC(sv.getUTCFullYear(), sv.getUTCMonth(), sv.getUTCDate());

  const pedida = String(datos?.fecha || datos?.fecha_entrega || datos?.entrega?.fecha || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(pedida)) {
    const d = Date.parse(pedida + 'T12:00:00Z');
    if (!isNaN(d) && d >= hoy + 2 * 86400000) return pedida;
  }

  const dia = esMie ? 3 : 6;
  let dif = (dia - new Date(hoy).getUTCDay() + 7) % 7;
  if (dif === 0) dif = 7;
  if (dif < 2) dif += 7;
  return new Date(hoy + dif * 86400000).toISOString().slice(0, 10);
}

// ===== FASE 1 ENTREGAS: alta unificada de despachos =====
// Único punto de creación (webhook aprobado + efectivo vía /create-despachos).
// IDEMPOTENTE: si ya existen despachos para la orden, no duplica (Wompi reintenta ante timeout).
async function crearDespachos(ref: string, items: any[], datos: any) {
  // ✅ VERIFICACIÓN (2026-09-18): antes, si ya existía UNA tarjeta, se cortaba acá y NUNCA se
  // creaban las que faltaban → pedido sin seguimiento. Ahora se comparan una por una
  // (producto + talla) y se crean SOLO las que faltan.
  const { data: existentes } = await supabase.from('despachos')
    .select('inventory_id, talla')
    .eq('order_reference', ref);
  const clave = (id: any, talla: any) => String(id) + '|' + String(talla || '');
  const yaHay = new Set((existentes || []).map((d: any) => clave(d.inventory_id, d.talla)));
  const faltan = (items || []).filter((it: any) => !yaHay.has(clave(it.id, it.size || it.talla)));

  if (!faltan.length) {
    // Ya estaban todas: solo se avisa al seguimiento (es idempotente, no duplica mensajes)
    await avisarSeguimiento();
    return { duplicado: true, count: (existentes || []).length, creados: 0 };
  }

  for (const item of faltan) {
    await supabase.from('despachos').insert({
      order_reference: ref,
      inventory_id: item.id,
      qty: item.qty || 1,
      talla: item.size || item.talla || null,
      nombre_capturado: item.name || null,
      imagen_url: item.image || item.imagen || null,
      metodo_entrega: datos.delivery_type || 'retiro-punto',
      destino: datos.delivery_point || null,
      fecha_programada: fechaDeEntrega(datos),
      // ⚠️ 2026-09-18: antes decía 'pendiente_confirmacion' (con guion bajo) y el panel
      // usa 'pendiente-preparacion' → esa tarjeta no aparecía en la lista de preparación.
      estado_logistico: 'pendiente-preparacion',
      customer_name: datos.customer_name || null,
      customer_phone: datos.customer_phone || null,
      visto: false
    });
  }
  // MEJORA: dispara el seguimiento AL INSTANTE (agradecimiento inmediato, sin esperar el cron de 5 min).
  // Si esto falla, el cron cada 5 minutos lo recupera igual.
  await avisarSeguimiento();

  return { creados: faltan.length, ya_existian: (existentes || []).length };
}

// Avisa a `seguimiento-entregas` para que evalúe y envíe lo que corresponda AHORA.
// Se llama en los dos caminos de `crearDespachos` (despachos nuevos y despachos ya existentes,
// estos últimos creados por el disparador de la base): si no, el mensaje salía recién a los 5 min.
// ⚠️ El aviso NO se espera: la tienda muestra el ticket en cuanto responde esta función, y enviar
// el mensaje tarda ~5 s. Con `waitUntil` la respuesta sale al instante y el envío sigue en segundo
// plano (si `EdgeRuntime` no existiera, se espera como antes para no perder el aviso).
async function avisarSeguimiento() {
  const aviso = fetch('https://lizybztwnlrlvsrmgnug.functions.supabase.co/seguimiento-entregas', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}'
  }).catch(() => { /* el cron de 5 minutos lo recupera */ });

  try {
    // @ts-ignore EdgeRuntime es propio de las Edge Functions de Supabase
    if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime?.waitUntil) {
      EdgeRuntime.waitUntil(aviso);
      return;
    }
  } catch (_e) { /* sigue abajo */ }
  await aviso;
}

serve(async (req) => {
  const url = new URL(req.url);
  const path = url.pathname.replace('/wompi-checkout', '');

  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, apikey, Authorization',
    'Content-Type': 'application/json'
  };

  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // ===== CREATE PAYMENT =====
    if (req.method === 'POST' && path === '/create-payment') {
      // ⚠️ El `total` (y el `deliveryFee`) que manda el navegador se IGNORAN a propósito:
      // el monto se calcula acá, en el servidor, igual que en crear-pedido.
      const { items, userId, deliveryType, deliveryPoint, customerName, customerPhone, token: tokenCliente,
              facturaTipo, facturaNombre, facturaNit, facturaNrc, facturaGiro, facturaDireccion, customerEmail, facturaPorCorreo, facturaPorWhatsapp,
              contactoPreferido, codigo, sesionToken, cuponCodigo, dui,
              menorDeEdad, menorNombre, menorFechaNac, menorTelefono, responsableNombre, responsableRelacion, responsableTelefono, responsableCorreo, autorizacion } = await req.json();
      if (!items?.length) return new Response(JSON.stringify({ error: 'Carrito vacio' }), { status: 400, headers: corsHeaders });

      // 🪪 DUI OBLIGATORIO (30-sep-2026): se usa para verificar la identidad al entregar.
      const duiNormalizado = String(dui || '').replace(/\D/g, '');
      if (duiNormalizado.length !== 9) return new Response(JSON.stringify({ error: 'Necesitamos tu DUI completo (9 dígitos, ej. 12345678-9)' }), { status: 400, headers: corsHeaders });

      // 👧 MENOR DE EDAD (30-sep-2026): autorización del responsable legal (igual que crear-pedido).
      const esMenorC = !!menorDeEdad;
      const mNombre = String(menorNombre || '').trim();
      const mFechaNac = String(menorFechaNac || '').trim();
      const mTelefono = normalizarTel(String(menorTelefono || ''));
      const rNombre = String(responsableNombre || '').trim();
      const rRelacion = String(responsableRelacion || '').trim();
      const rTelefono = normalizarTel(String(responsableTelefono || ''));
      const rCorreo = String(responsableCorreo || '').trim();
      if (esMenorC) {
        if (mNombre.length < 2) return new Response(JSON.stringify({ error: 'Falta el nombre de la menor' }), { status: 400, headers: corsHeaders });
        if (!mFechaNac) return new Response(JSON.stringify({ error: 'Falta la fecha de nacimiento de la menor' }), { status: 400, headers: corsHeaders });
        if (!mTelefono) return new Response(JSON.stringify({ error: 'Falta el teléfono de la menor' }), { status: 400, headers: corsHeaders });
        if (rNombre.length < 2) return new Response(JSON.stringify({ error: 'Falta el nombre del responsable legal' }), { status: 400, headers: corsHeaders });
        if (!['madre', 'padre', 'tutor', 'representante'].includes(rRelacion)) return new Response(JSON.stringify({ error: 'Elegí la relación del responsable con la menor' }), { status: 400, headers: corsHeaders });
        if (!rTelefono) return new Response(JSON.stringify({ error: 'Falta el teléfono del responsable legal' }), { status: 400, headers: corsHeaders });
        if (!autorizacion) return new Response(JSON.stringify({ error: 'El responsable legal debe autorizar la compra' }), { status: 400, headers: corsHeaders });
      }

      // 🔐 VERIFICACIÓN DE CLIENTES (24-sep-2026): hay que verificar AL MENOS un medio
      // (teléfono/WhatsApp O correo) ANTES de crear el enlace de pago. El 10% de
      // bienvenida sigue exigiendo teléfono verificado (regla de Cindy).
      const telVerif = normalizarTel(String(customerPhone || ''));
      const telVerificadoW = telVerif ? await telefonoVerificado(telVerif) : false;
      const correoVerif = String(customerEmail || '').trim() ? await correoVerificado(String(customerEmail || '').trim()) : false;
      if (await verificacionActiva()) {
        if (!telVerif || telVerif.length !== 11) {
          return new Response(JSON.stringify({ error: 'Necesitamos tu teléfono para confirmar el pedido', motivo: 'telefono_requerido' }), { status: 400, headers: corsHeaders });
        }
        if (!telVerificadoW && !correoVerif) {
          return new Response(JSON.stringify({ error: 'Antes de pagar, confirmá tu WhatsApp o tu correo 💗 (te mandamos un código de 6 números)', motivo: 'verificacion_requerida' }), { status: 409, headers: corsHeaders });
        }
      }

      // ===== PRECIOS DEL SERVIDOR (2026-09-23) =====
      // 🔒 ANTES: el monto del enlace de pago salía del body (`total`) → cualquiera podía
      // mandar $0.05 y pagar menos. AHORA: se lee el precio REAL en la base y se aplica la
      // MISMA fórmula de la tienda (idéntica a crear-pedido). Si no coincide al centavo,
      // el cliente vería un total y pagaría otro.
      const PRICE_FACTOR = 1.16955;   // 1.13 (IVA 13%) × 1.035 (comisión Wompi 3.50%)
      const PRICE_FEE    = 0.25;      // $0.25 fija de Wompi
      const C807_FEE     = 1.00;      // Retiro en agencia C807 (solo con tarjeta)
      const precioFinal = (bruto: number) => {
        if (!bruto || bruto <= 0) return 0;
        return Math.ceil((Number(bruto) * PRICE_FACTOR + PRICE_FEE) * 20) / 20;  // redondeo hacia arriba al 0.05
      };
      const money = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

      const ids = [...new Set((items || []).map((it: any) => Number(it.id)).filter((n: number) => Number.isFinite(n) && n > 0))];
      if (!ids.length) return new Response(JSON.stringify({ error: 'Los productos no son válidos' }), { status: 400, headers: corsHeaders });

      const { data: prods, error: errProds } = await supabase.from('inventory')
        .select('id, name, sale_price, stock, active, condition')
        .in('id', ids);
      if (errProds) return new Response(JSON.stringify({ error: 'No pudimos consultar los productos' }), { status: 500, headers: corsHeaders });

      const mapa = new Map<number, any>();
      for (const p of (prods || [])) mapa.set(Number(p.id), p);

      // Los items se reconstruyen del lado del servidor: id, cantidad, nombre y PRECIO reales.
      // Del navegador solo se conserva lo que NO es dinero (talla e imagen, para el ticket/despacho).
      const itemsServidor: any[] = [];
      let subtotalProductos = 0;
      for (const it of (items || [])) {
        const id = Number(it.id);
        const cant = Math.floor(Number(it.qty ?? 1));
        if (!Number.isFinite(id) || id <= 0) return new Response(JSON.stringify({ error: 'Producto no válido' }), { status: 400, headers: corsHeaders });
        if (!Number.isFinite(cant) || cant < 1) return new Response(JSON.stringify({ error: 'Cantidad no válida' }), { status: 400, headers: corsHeaders });
        const p = mapa.get(id);
        if (!p) return new Response(JSON.stringify({ error: 'Un producto ya no está disponible' }), { status: 400, headers: corsHeaders });
        if (p.active === false) return new Response(JSON.stringify({ error: 'Un producto ya no está a la venta' }), { status: 400, headers: corsHeaders });
        if (Number(p.stock || 0) < cant) {
          return new Response(JSON.stringify({ error: 'Se agotó: ' + String(p.name || 'un producto') }), { status: 409, headers: corsHeaders });
        }
        const precio = precioFinal(Number(p.sale_price || 0));
        if (precio <= 0) return new Response(JSON.stringify({ error: 'Un producto no tiene precio válido' }), { status: 409, headers: corsHeaders });

        subtotalProductos += precio * cant;
        const talla = it.size ?? it.talla ?? null;
        const imagen = it.image ?? it.imagen ?? null;
        itemsServidor.push({
          id, qty: cant, name: String(p.name || 'Producto'), price: precio,
          ...(talla ? { size: String(talla) } : {}),
          ...(p.condition ? { condition: String(p.condition) } : {}),
          ...(imagen ? { image: String(imagen) } : {}),
        });
      }
      subtotalProductos = money(subtotalProductos);

      // ===== ENVÍO (mismo criterio que la tienda, no se confía en el body) =====
      // Puntos de BARATUSS = gratis · Agencia C807 = $1.00 (solo con tarjeta)
      const tipoEntrega = String(deliveryType || 'retiro-punto');
      if (!['retiro-punto', 'retiro-c807'].includes(tipoEntrega)) {
        return new Response(JSON.stringify({ error: 'Forma de entrega no válida' }), { status: 400, headers: corsHeaders });
      }
      const envio = tipoEntrega === 'retiro-c807' ? C807_FEE : 0;

      // ===== CÓDIGO ÚNICO (cupón o referido): el SERVIDOR clasifica =====
      // Primero valida como CUPÓN (validar_cupon); si responde `no_existe`, lo prueba
      // como CÓDIGO DE AMIGA (profiles.codigo_referido). Nunca se confía en el descuento
      // del navegador: se recalcula desde los precios REALES de la base.
      let descuentoCupon = 0;
      let descuentoReferido = 0;
      let cuponAplicado: string | null = null;
      let referidoAplicado: string | null = null;
      const codigoUnico = String(codigo || cuponCodigo || '').trim().toUpperCase();
      if (codigoUnico) {
        // 1) ¿Es un cupón?
        const { data: val } = await supabase.rpc('validar_cupon', {
          p_codigo: codigoUnico,
          p_telefono: customerPhone || null,
          p_subtotal: subtotalProductos,
        });
        const esCupon = !!(val && val.ok === true);
        const cuponConError = !!(val && val.ok === false && String(val.motivo || '') !== 'no_existe');
        if (esCupon) {
          /* 🔐 Un cupón personal (tiene dueño) solo lo usa su dueño. */
          const { data: cupFila } = await supabase
            .from('cupones').select('user_id, cliente_telefono').eq('codigo', String(val.codigo || codigoUnico).toUpperCase()).maybeSingle();
          const uidCup = await usuarioDeToken(String(sesionToken || '').trim());
          const telCup = String((cupFila as any)?.cliente_telefono || '').replace(/\D/g, '');
          const esPersonalCup = !!((cupFila as any)?.user_id || telCup);
          if (esPersonalCup) {
            const mismoTelCup = telCup && (telVerif || customerPhone) && telCup.slice(-8) === String(telVerif || customerPhone).replace(/\D/g, '').slice(-8);
            const mismoUserCup = uidCup && String((cupFila as any)?.user_id || '') === uidCup;
            if (!mismoTelCup && !mismoUserCup) {
              return new Response(JSON.stringify({ error: 'Ese cupón es de otra persona 🎟️ · con tu cuenta elegí uno de tus cupones.', motivo: 'no_corresponde' }), { status: 409, headers: corsHeaders });
            }
          }
          descuentoCupon = Number(val.descuento || 0);
          cuponAplicado = String(val.codigo || codigoUnico).toUpperCase();
          if (descuentoCupon > subtotalProductos) descuentoCupon = subtotalProductos;  // nunca menos que $0
        } else if (cuponConError) {
          const msg = val.motivo === 'vencido' ? 'Ese cupón ya venció'
            : val.motivo === 'ya_usado' ? 'Ese cupón ya fue usado'
            : val.motivo === 'no_corresponde' ? 'Ese cupón es de otro cliente'
            : val.motivo === 'inactivo' ? 'Ese cupón ya no está activo'
            : 'Ese cupón no es válido';
          return new Response(JSON.stringify({ error: msg, motivo: val.motivo }), { status: 400, headers: corsHeaders });
        } else {
          // no_existe → probar como CÓDIGO DE AMIGA (referido)
          //   · Las dos ganan: quien lo usa tiene 10% (tope $5) en su primera
          //     compra, y la amiga recibe su cupón de 10% al aprobarse el pago.
          //   · Vale para invitada y para clienta con cuenta (no se usa el propio).
          const userId = await usuarioDeToken(String(sesionToken || '').trim());
          const { data: duenio } = await supabase.from('profiles')
            .select('id, name, telefono_verificado, phone').eq('codigo_referido', codigoUnico).maybeSingle();
          if (!duenio) {
            return new Response(JSON.stringify({ error: 'Ese código no existe, revisalo 🔍', motivo: 'codigo_invalido' }), { status: 409, headers: corsHeaders });
          }
          if (userId && String(duenio.id) === String(userId)) {
            return new Response(JSON.stringify({ error: 'No podés usar tu propio código 😊', motivo: 'codigo_propio' }), { status: 409, headers: corsHeaders });
          }
          /* Regla de la tienda: las DOS tienen su WhatsApp CONFIRMADO. */
          if (!(duenio as any).telefono_verificado || !normalizarTel(String((duenio as any).phone || ''))) {
            return new Response(JSON.stringify({ error: 'Ese código de amiga todavía no está activo: tu amiga debe confirmar su WhatsApp primero 💛', motivo: 'amiga_sin_whatsapp' }), { status: 409, headers: corsHeaders });
          }
          if (!telVerificadoW) {
            return new Response(JSON.stringify({ error: 'Para usar el código de una amiga necesitás confirmar tu WhatsApp primero 💗', motivo: 'verificacion_requerida' }), { status: 409, headers: corsHeaders });
          }
          const telCompra = telVerif || customerPhone || '';
          const { count: previosTel } = await supabase.from('orders').select('id', { count: 'exact', head: true })
            .eq('customer_phone', telCompra);
          let previosCuenta = 0;
          if (userId) {
            const { count } = await supabase.from('orders').select('id', { count: 'exact', head: true }).eq('user_id', userId);
            previosCuenta = count || 0;
          }
          if ((previosTel || 0) > 0 || previosCuenta > 0) {
            return new Response(JSON.stringify({ error: 'El descuento por referido es solo para la primera compra 💛', motivo: 'no_es_primera_compra' }), { status: 409, headers: corsHeaders });
          }
          referidoAplicado = codigoUnico;
          descuentoReferido = money(Math.min(subtotalProductos * 0.10, 5));
        }
      }

      // 🎁 10% DE BIENVENIDA (30-sep-2026): YA NO se aplica automático; se entrega
      // SOLO como CUPÓN (código por WhatsApp al crear la cuenta). Invitado sin 10%.
      let bienvenidaAplicada = false;
      let bienvenidaDescuento = 0;

      // ===== TOTAL (calculado acá, jamás con el `total` del navegador) =====
      const totalFinal = money(Math.max(0, subtotalProductos + envio - descuentoCupon - descuentoReferido - bienvenidaDescuento));
      if (totalFinal <= 0) {
        return new Response(JSON.stringify({ error: 'El total del pedido no puede ser $0' }), { status: 400, headers: corsHeaders });
      }

      const ref = 'BAR-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8).toUpperCase();
      const token = await getWompiToken();

      const pay = await fetch('https://api.wompi.sv/EnlacePago', {
        method: 'POST',
        headers: { 'authorization': 'Bearer ' + token, 'content-type': 'application/json' },
        body: JSON.stringify({
          identificadorEnlaceComercio: ref,
          monto: Math.round(totalFinal * 100) / 100,
          nombreProducto: 'BARATUSS - Pedido online',
          formaPago: { permitirTarjetaCreditoDebido: true, permitirPagoConPuntoAgricola: true, permitirPagoEnCuotasAgricola: false },
          // Permite reintentos: sin esto Wompi deja cantidadMaximaPagosFallidos: 0
          // y un primer rechazo de tarjeta inutiliza el enlace (pago no registrado).
          limitesDeUso: { cantidadMaximaPagosExitosos: 1, cantidadMaximaPagosFallidos: 5 },
          configuracion: {
            urlRedirect: 'https://baratuss.github.io/?ref=' + ref,
            urlRetorno: 'https://baratuss.github.io/#tienda',
            emailsNotificacion: 'cindyrubiomusic@gmail.com',
            // ⚠️ url.origin dentro de la EF devuelve "http://x.functions.supabase.co"
            // (HTTP, host viejo) → Wompi NO puede entregar el webhook. Usamos la
            // URL pública HTTPS correcta.
            urlWebhook: (SUPABASE_URL || '').replace(/\/$/, '') + '/functions/v1/wompi-checkout/webhook',
            notificarTransaccionCliente: true
          }
        })
      });

      const payData = await pay.json();
      if (!pay.ok) throw new Error(JSON.stringify(payData));

      await supabase.from('orders').insert({
        user_id: userId || null, items: itemsServidor, total: totalFinal, reference: ref,
        cupon_codigo: cuponAplicado, cupon_descuento: descuentoCupon || null,
        referido_por_codigo: referidoAplicado, referido_descuento: descuentoReferido > 0 ? descuentoReferido : null,
        status: 'pendiente', payment_status: 'pendiente',
        payment_method: 'tarjeta',
        qr_token: Array.from(crypto.getRandomValues(new Uint8Array(10)))
            .map(n => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[n % 32]).join(''),
        transaction_id: payData.idTransaccion || null,
        delivery_type: tipoEntrega,
        delivery_fee: envio,
        contacto_preferido: contactoPreferido || 'whatsapp',
        // PLAN 2 (19-sep-2026): teléfono normalizado (para avisos y búsquedas) y
        // vencimiento a las 48 h si el pago con tarjeta no se completa.
        telefono_normalizado: String(customerPhone || '').replace(/\D/g, '').length === 8
          ? '503' + String(customerPhone || '').replace(/\D/g, '')
          : String(customerPhone || '').replace(/\D/g, ''),
        pago_expira_en: new Date(Date.now() + 48 * 3600000).toISOString(),
        delivery_point: deliveryPoint || null,
        customer_name: customerName || null,
        customer_phone: customerPhone || null,
        dui: duiNormalizado,
        // Documento tributario elegido por el cliente (ejercicio de facturación)
        factura_tipo: facturaTipo || 'ninguna',
        factura_nombre: facturaNombre || null,
        factura_nit: facturaNit || null,
        factura_nrc: facturaNrc || null,
        factura_giro: facturaGiro || null,
        factura_direccion: facturaDireccion || null,
        customer_email: customerEmail || null,
        factura_por_correo: facturaPorCorreo || false,
        factura_por_whatsapp: facturaPorWhatsapp || false,
        // 🔐 VERIFICACIÓN (24-sep-2026): deja rastro del estado y del 10% de bienvenida.
        telefono_verificado: telVerificadoW,
        correo_verificado: correoVerif,
        verificacion_estado: (telVerificadoW || correoVerif) ? 'verificado' : 'pendiente',
        bienvenida_aplicada: bienvenidaAplicada,
        descuento_bienvenida: bienvenidaDescuento,
        // 👧 MENOR DE EDAD (30-sep-2026): autorización del responsable legal.
        menor_de_edad: esMenorC,
        menor_nombre: esMenorC ? mNombre : null,
        menor_fecha_nac: esMenorC ? mFechaNac : null,
        menor_telefono: esMenorC ? mTelefono : null,
        responsable_nombre: esMenorC ? rNombre : null,
        responsable_relacion: esMenorC ? rRelacion : null,
        responsable_telefono: esMenorC ? rTelefono : null,
        responsable_correo: esMenorC ? rCorreo : null,
        autorizacion_estado: esMenorC ? 'pendiente' : null,
        stock_reservado: true
      });

      // ✅ VENTA ATÓMICA de stock al confirmar el pedido (función en la base, imposible de pisar)
      // Si el producto ya se vendió o lo tiene reservado otro cliente → se rechaza el pago.
      // 🔧 ARREGLO 2026-09-23: antes se le agregaba '-' + ref, y por eso NO coincidía con la
      // reserva de 5 minutos que la propia clienta hizo al abrir el carrito → el sistema
      // respondía "reservada_por_otro" y rechazaba el 100% de los pagos con tarjeta.
      // Ahora usa el mismo token que crear-pedido (el del carrito, o la referencia si no vino).
      const tokenSesion = tokenCliente || ref;
      // ✅ VENTA ATÓMICA (2026-09-18): todo-o-nada con la misma función de la base.
      // Antes se vendía producto por producto y, si uno fallaba, los anteriores quedaban
      // vendidos sin pedido (stock desaparecido). Ya no hace falta el bucle de devolución.
      {
        const { data: venta } = await supabase.rpc('vender_carrito', {
          p_items: (itemsServidor || []).map((it: any) => ({ id: Number(it.id), qty: Number(it.qty || 1) })),
          p_token: tokenSesion,
        });
        if (!venta?.ok) {
          // ⚠️ Se borra el pedido Y sus despachos: el disparador de la base ya había creado el
          // despacho al registrar el pedido. Si quedaba suelto (huérfano), aparecía en el panel
          // como entrega activa, ensuciaba las métricas y podía generar mensajes de una compra
          // que nunca existió (bug real detectado el 2026-09-17).
          await supabase.from('despachos').delete().eq('order_reference', ref);
          await supabase.from('orders').delete().eq('reference', ref);
          return new Response(JSON.stringify({
            error: venta?.motivo === 'reservada_por_otro'
              ? 'Otra persona está comprando este producto ahora mismo. Probá en unos minutos.'
              : 'Uno de los productos acaba de venderse.'
          }), { status: 409, headers: corsHeaders });
        }
      }

      // 🎁 Registrar el 10% de bienvenida (una sola vez por teléfono verificado).
      // Con el pedido creado y el stock vendido; si algo falló antes, no se graba.
      if (bienvenidaAplicada) {
        try {
          await supabase.from('bienvenidas').upsert(
            { dato: telVerif, order_reference: ref, usado_en: new Date().toISOString() },
            { onConflict: 'dato' },
          );
        } catch (_e) { /* no bloquea el pago */ }
      }

      // (El premio de amiga se otorga en el WEBHOOK, al aprobarse el pago — no acá,
      //  para no premiar un checkout de tarjeta que nunca se completa.)

      return new Response(JSON.stringify({ paymentUrl: payData.urlEnlace, reference: ref }), { headers: corsHeaders });
    }

    // ===== WEBHOOK =====
    if (req.method === 'POST' && path === '/webhook') {
      const p = await req.json();
      // Wompi manda los campos en PascalCase (EnlacePago, ResultadoTransaccion,
      // IdTransaccion, FormaPagoUtilizada) — pero el sandbox/versiones viejas usan
      // camelCase (enlacePago, esAprobada, idTransaccion). Aceptamos AMBOS.
      const enlace = p.EnlacePago || p.enlacePago || {};
      const idTrans = p.IdTransaccion || p.idTransaccion || null;
      const forma = p.FormaPagoUtilizada || p.formaPagoUtilizada || null;
      /* Wompi manda "PagoNormal" / "PagoCuotas" / "Pago3DS…" (la FORMA de pago, no
         el medio). El pedido guarda payment_method = tarjeta/efectivo/transferencia,
         así que el webhook NO debe pisarlo con el valor de Wompi. La forma de pago
         original se guarda aparte en wompi_forma_pago para trazabilidad. */
      const formaWompi = forma ? String(forma) : null;
      const resultado = String(p.ResultadoTransaccion || p.resultadoTransaccion || '').toLowerCase();
      const aprobado = p.esAprobada === 'true' || p.EsAprobada === true
        || resultado.includes('aprobada') || resultado.includes('exitosa');
      // El identificador del enlace puede traer sufijo de reintento ("REF-R1234")
      // de versiones anteriores — lo normalizamos a la referencia real del pedido.
      const refCrudo = String(enlace.IdentificadorEnlaceComercio || enlace.identificadorEnlaceComercio || '');
      const ref = refCrudo.replace(/-R\d+$/, '');
      console.log('webhook wompi', ref, aprobado ? 'APROBADO' : 'RECHAZADO', JSON.stringify(p).slice(0, 400));
      if (ref) {
        const { data: order } = await supabase.from('orders').select('items, stock_reservado').eq('reference', ref).single();
        const items = order?.items || [];

        if (aprobado) {
          await supabase.from('orders').update({
            payment_status: 'aprobado',
            transaction_id: idTrans,
            payment_method: 'tarjeta',
            wompi_forma_pago: formaWompi,
            payment_date: new Date().toISOString(),
            status: 'pagado'
          }).eq('reference', ref);
          // Si el pedido NO reservó stock al crearse (pedido anterior al fix),
          // descontar aquí al aprobarse
          if (!order?.stock_reservado) {
            // Venta atómica (todo-o-nada) para pedidos viejos que no reservaron stock
            await supabase.rpc('vender_carrito', {
              p_items: (items || []).map((it: any) => ({ id: Number(it.id), qty: Number(it.qty || 1) })),
              p_token: 'webhook-' + ref,
            });
            await supabase.from('orders').update({ stock_reservado: true }).eq('reference', ref);
          }

          // 🎟️ Si el pedido usó un cupón, se marca como USADO (una sola vez, atómico)
          try {
            const { data: oc } = await supabase.from('orders').select('cupon_codigo').eq('reference', ref).maybeSingle();
            if (oc?.cupon_codigo) {
              await supabase.rpc('usar_cupon', { p_codigo: oc.cupon_codigo, p_reference: ref });
            }
          } catch (eCup) { console.log('error cupon webhook', String(eCup)); }

          // 🎁 PREMIO DE AMIGA (30-sep-2026): al APROBARSE el pago, la amiga que
          // recomendó recibe su cupón de 10% (una sola vez por pedido). Así no se
          // premia un checkout de tarjeta que nunca se completó.
          try {
            const { data: refOrder } = await supabase.from('orders')
              .select('referido_por_codigo, customer_name, customer_phone, user_id').eq('reference', ref).maybeSingle();
            if (refOrder?.referido_por_codigo) {
              premiarReferidor(String(refOrder.referido_por_codigo), ref, String(refOrder.customer_name || ''));
              /* «Las dos ganan»: la compradora también queda con su cupón en su perfil. */
              const yaCompra = await supabase.from('orders').select('id').eq('reference', ref).maybeSingle();
              if (yaCompra) {
                const cod = 'AMIG' + Math.random().toString(36).slice(2, 8).toUpperCase();
                await supabase.from('cupones').insert({
                  codigo: cod, tipo: 'porcentaje_producto', valor: 10, tope: 5,
                  cliente_telefono: String(refOrder.customer_phone || ''),
                  user_id: (refOrder as any).user_id || null,
                  expira_en: new Date(Date.now() + 30 * 86400000).toISOString(),
                  activo: true, acumulable: false, un_solo_uso: true, origen: 'referido_usado',
                });
              }
            }
          } catch (eRef) { console.log('error premio referido webhook', String(eRef)); }

          // ===== FASE 1 ENTREGAS: alta de despachos al aprobarse el pago =====
          // (un registro por producto — cada uno es un paquete a preparar/entregar)
          const { data: orderFull } = await supabase.from('orders')
            .select('delivery_type, delivery_point, delivery_fee, customer_name, customer_phone')
            .eq('reference', ref).single();
          if (orderFull) {
            await crearDespachos(ref, items, orderFull);
          }
        } else {
          await supabase.from('orders').update({
            payment_status: 'rechazado',
            transaction_id: idTrans,
            payment_method: 'tarjeta',
            wompi_forma_pago: formaWompi,
            payment_date: new Date().toISOString(),
            status: 'rechazado',
            stock_reservado: false
          }).eq('reference', ref);
          // ❌ Pago rechazado → DEVOLVER el stock reservado (función atómica)
          if (order?.stock_reservado) {
            for (const item of items) {
              const qty = item.qty || 1;
              await supabase.rpc('devolver_stock', { p_id: Number(item.id), p_qty: qty });
            }
          }
        }
      }
      return new Response(JSON.stringify({ status: 'ok' }), { status: 200, headers: corsHeaders });
    }

    // ===== CREATE DESPACHOS (efectivo / uso general) =====
    // Alta unificada vía EF (service role) — evita depender de policies RLS de insert
    if (req.method === 'POST' && path === '/create-despachos') {
      const { reference, items, deliveryType, deliveryPoint, customerName, customerPhone } = await req.json();
      if (!reference || !items?.length) {
        return new Response(JSON.stringify({ error: 'reference e items requeridos' }), { status: 400, headers: corsHeaders });
      }
      const result = await crearDespachos(reference, items, {
        delivery_type: deliveryType || 'retiro-punto',
        delivery_point: deliveryPoint || null,
        customer_name: customerName || null,
        customer_phone: customerPhone || null
      });
      return new Response(JSON.stringify(result), { headers: corsHeaders });
    }

    // ===== VERIFY =====
    if (req.method === 'GET' && path === '/verify') {
      const ref = url.searchParams.get('ref');
      if (!ref) return new Response(JSON.stringify({ error: 'No reference' }), { status: 400, headers: corsHeaders });
      const { data } = await supabase.from('orders').select('*').eq('reference', ref).single();
      return new Response(JSON.stringify({ order: data || null }), { headers: corsHeaders });
    }

    return new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: corsHeaders });
  } catch (e) {
    return new Response(JSON.stringify({ error: e.message }), { status: 500, headers: corsHeaders });
  }
});
