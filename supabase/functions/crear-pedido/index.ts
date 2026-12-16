// ============================================================================
// crear-pedido · NIVEL B (21-sep-2026) — el pedido lo arma el SERVIDOR
// ----------------------------------------------------------------------------
// El navegador SOLO manda QUÉ quiere: ids + cantidades + talla (sin precios,
// sin totales, sin envío, sin descuentos). Acá se busca el precio REAL en la
// base, se valida el cupón, se calcula el envío y el total, se verifica el
// stock y recién ahí se crea el pedido.
//
// Así nadie puede alterar el precio desde su navegador.
//
// Acciones:
//   (sin accion)   → crea el pedido
//   'cotizar'      → calcula y devuelve el desglose SIN crear nada (para mostrar)
// ============================================================================
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { verificacionActiva, telefonoVerificado, correoVerificado } from '../_shared/verificacion.ts';
import { premiarReferidor } from '../_shared/referidos.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY  = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const supabase = createClient(SUPABASE_URL, SERVICE_KEY);

// 🎁 Averigua de quién es una sesión (para el programa de referidos).
// Se pregunta a la API de autenticación: así el id que llega NO se puede falsificar.
async function usuarioDeToken(token: string): Promise<string> {
  if (!token) return '';
  try {
    const r = await fetch(SUPABASE_URL + '/auth/v1/user', {
      headers: { apikey: SERVICE_KEY, Authorization: 'Bearer ' + token },
    });
    if (!r.ok) return '';
    const u = (await r.json().catch(() => null)) as Record<string, unknown> | null;
    return u && u.id ? String(u.id) : '';
  } catch (_e) {
    return '';
  }
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

// --- Mismos números que la tienda (TIENEN que coincidir al centavo) ---------
const PRICE_FACTOR = 1.16955;   // 1.13 (IVA 13%) × 1.035 (comisión Wompi 3.50%)
const PRICE_FEE    = 0.25;      // $0.25 fija de Wompi
const C807_FEE     = 1.00;      // Retiro en agencia C807 (solo con tarjeta)
const MAX_POR_ITEM = 10;        // tope anti-abuso por producto
const MAX_ITEMS    = 20;        // tope anti-abuso de líneas

// Precio de venta al público: igual que finalPrice() de la tienda
function precioFinal(bruto: number): number {
  if (!bruto || bruto <= 0) return 0;
  const raw = Number(bruto) * PRICE_FACTOR + PRICE_FEE;
  return Math.ceil(raw * 20) / 20;      // redondeo hacia arriba al 0.05
}
const money = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

// Teléfono de El Salvador: 8 dígitos → 503XXXXXXXX
function normalizarTelefono(t: string): string | null {
  const d = String(t || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('503')) return d;
  if (d.length === 8) return '503' + d;
  return null;
}
const soloDigitos8 = (t: string) => String(t || '').replace(/\D/g, '').slice(-8);

function nuevaReferencia(): string {
  const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let sufijo = '';
  for (let i = 0; i < 6; i++) sufijo += alfabeto[Math.floor(Math.random() * alfabeto.length)];
  return 'BAR-' + Date.now() + '-' + sufijo;
}

const MOTIVOS_CUPON: Record<string, string> = {
  no_existe: 'Ese código no existe',
  inactivo: 'Ese cupón ya no está activo',
  ya_usado: 'Ese cupón ya fue usado',
  vencido: 'Ese cupón ya venció',
  no_corresponde: 'Ese cupón es de otro cliente',
};

/* Código opaco del pedido: el MISMO que va en el comprobante y en la etiqueta.
   No se puede adivinar como la referencia, así que nadie falsifica una entrega. */
function generarTokenQr(): string {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const az = crypto.getRandomValues(new Uint8Array(10));
  let t = '';
  for (let i = 0; i < 10; i++) t += abc[az[i] % abc.length];
  return t;
}


/* Del punto elegido se saca el lugar y la hora:
   "Sáb — Metrocentro (09:00-11:00) · 10:30" → { lugar: 'Metrocentro', hora: '10:30' } */
function lugarYHora(punto: string): { lugar: string; hora: string } {
  const t = String(punto || '');
  const hm = t.match(/[·•]\s*([0-9]{1,2}):([0-9]{2})/);
  const hora = hm ? String(hm[1]).padStart(2, '0') + ':' + hm[2] : '';
  let lugar = '';
  const lm = t.match(/—\s*([^()]+?)\s*\(/);
  if (lm) lugar = lm[1].trim();
  else lugar = t.split('(')[0].replace(/^[^—]*—\s*/, '').replace(/\s*·.*$/, '').trim();
  if (/c807|domicilio|coordinar/i.test(lugar)) lugar = '';
  return { lugar, hora };
}

/* Si el pedido se cae, el turno vuelve a quedar libre */
async function liberarTurno(reference: string) {
  try {
    await supabase.from('turnos_reservas').delete().eq('reference', reference);
    await supabase.from('bloques_dia').delete().eq('reference', reference);
  } catch (_e) { /* no bloquea */ }
}

/* Fecha real de la entrega a partir del punto ("Mié — Metrocentro…" / "Sáb — …").
   REGLA: nunca se agenda con menos de 24 h, así que la entrega de mañana no existe:
   se pasa a la semana siguiente. Misma regla que ve la clienta en el checkout. */
function fechaEntregaSV(punto: string, pedida?: string): string | null {
  const t = String(punto || '').toLowerCase();
  const esMie = /mi[eé]|miercoles/.test(t);
  const esSab = /s[aá]b|sabado/.test(t);
  if (!esMie && !esSab) return null;                 // C807 / domicilio / coordinar

  const sv = new Date(Date.now() - 6 * 3600 * 1000); // hora de El Salvador
  const hoy = Date.UTC(sv.getUTCFullYear(), sv.getUTCMonth(), sv.getUTCDate());

  /* Si la clienta eligió un día concreto en el checkout, ese día manda
     (siempre que respete la regla de las 24 h). */
  if (pedida && /^\d{4}-\d{2}-\d{2}$/.test(pedida)) {
    const d = Date.parse(pedida + 'T12:00:00Z');
    if (!isNaN(d) && d >= hoy + 2 * 86400000) return pedida;
  }

  const dia = esMie ? 3 : 6;
  let dif = (dia - new Date(hoy).getUTCDay() + 7) % 7;
  if (dif === 0) dif = 7;                            // siempre la próxima ocurrencia
  if (dif < 2) dif += 7;                             // mañana no se puede
  return new Date(hoy + dif * 86400000).toISOString().slice(0, 10);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  let b: Record<string, unknown> = {};
  try { b = await req.json(); } catch (_e) { /* sin body */ }

  const accion = String(b.accion || 'crear').toLowerCase();
  const cotizar = accion === 'cotizar';

  // ---------------------------------------------------------------- 1) DATOS
  const itemsEntrada = Array.isArray(b.items) ? (b.items as Record<string, unknown>[]) : [];
  const cli = (b.cliente ?? {}) as Record<string, unknown>;
  const ent = (b.entrega ?? {}) as Record<string, unknown>;
  const fac = (b.factura ?? {}) as Record<string, unknown>;

  if (!itemsEntrada.length) return json({ ok: false, error: 'El pedido no tiene productos' }, 400);
  if (itemsEntrada.length > MAX_ITEMS) return json({ ok: false, error: 'Demasiados productos en un solo pedido' }, 400);

  const nombre = String(cli.nombre || '').trim();
  if (nombre.length < 2) return json({ ok: false, error: 'Falta el nombre' }, 400);

  const telefono = normalizarTelefono(String(cli.telefono || ''));
  if (!telefono) return json({ ok: false, error: 'Necesitamos un teléfono de contacto válido (8 dígitos)' }, 400);

  // 🪪 DUI OBLIGATORIO (30-sep-2026): se usa para verificar la identidad al entregar.
  const dui = String(cli.dui || '').replace(/\D/g, '');
  if (dui.length !== 9) return json({ ok: false, error: 'Necesitamos tu DUI completo (9 dígitos, ej. 12345678-9)' }, 400);

  // 🔐 VERIFICACIÓN DE CLIENTES (24-sep-2026): estado del teléfono para ENFORZAR y para el 10%.
  const verifActiva = await verificacionActiva();
  const telVerificado = await telefonoVerificado(telefono);

  const usaWhatsapp = cli.usa_whatsapp === undefined ? true : !!cli.usa_whatsapp;
  const correo = String(cli.correo || '').trim();
  if (!usaWhatsapp && !correo) return json({ ok: false, error: 'Como no usás WhatsApp, necesitamos tu correo electrónico' }, 400);
  if (correo && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(correo)) return json({ ok: false, error: 'El correo no parece válido' }, 400);

  // 👧 MENOR DE EDAD (30-sep-2026): autorización del responsable legal.
  const esMenor = !!cli.menor_de_edad;
  const menorNombre = String(cli.menor_nombre || '').trim();
  const menorFechaNac = String(cli.menor_fecha_nac || '').trim();
  const menorTelefono = normalizarTelefono(String(cli.menor_telefono || ''));
  const responsableNombre = String(cli.responsable_nombre || '').trim();
  const responsableRelacion = String(cli.responsable_relacion || '').trim();
  const responsableTelefono = normalizarTelefono(String(cli.responsable_telefono || ''));
  const responsableCorreo = String(cli.responsable_correo || '').trim();
  const autoriza = !!cli.autorizacion;
  if (esMenor) {
    if (menorNombre.length < 2) return json({ ok: false, error: 'Falta el nombre de la menor' }, 400);
    if (!menorFechaNac) return json({ ok: false, error: 'Falta la fecha de nacimiento de la menor' }, 400);
    if (!menorTelefono) return json({ ok: false, error: 'Falta el teléfono de la menor' }, 400);
    if (responsableNombre.length < 2) return json({ ok: false, error: 'Falta el nombre del responsable legal' }, 400);
    if (!['madre', 'padre', 'tutor', 'representante'].includes(responsableRelacion)) return json({ ok: false, error: 'Elegí la relación del responsable con la menor' }, 400);
    if (!responsableTelefono) return json({ ok: false, error: 'Falta el teléfono del responsable legal' }, 400);
    if (!autoriza) return json({ ok: false, error: 'El responsable legal debe autorizar la compra' }, 400);
  }

  // Invitado que eligió verificar por CORREO (un solo medio): el correo verificado
  // también desbloquea el pedido, pero el 10% de bienvenida sigue exigiendo TELÉFONO.
  const correoVerif = correo ? await correoVerificado(correo) : false;

  // Token del carrito de la clienta: sirve para reconocer SU reserva de 5 minutos como propia
  const tokenCarrito = String(b.token || '').trim();

  const tipoEntrega = String(ent.tipo || 'retiro-punto');
  if (!['retiro-punto', 'retiro-c807'].includes(tipoEntrega)) return json({ ok: false, error: 'Forma de entrega no válida' }, 400);
  const punto = String(ent.punto || (tipoEntrega === 'retiro-c807' ? 'Agencia C807' : 'Punto BARATUSS')).trim();

  const metodo = String(b.metodo || 'efectivo').toLowerCase();
  if (!['efectivo', 'transferencia'].includes(metodo)) return json({ ok: false, error: 'Método de pago no válido (efectivo o transferencia)' }, 400);
  // C807 es SOLO con tarjeta (regla de la tienda) — aplica a efectivo Y transferencia
  if (tipoEntrega === 'retiro-c807') return json({ ok: false, error: 'El retiro en C807 es solo con pago por tarjeta' }, 400);

  const tipoFactura = String(fac.tipo || 'ninguna').toLowerCase();
  if (!['ninguna', 'consumidor', 'ccf'].includes(tipoFactura)) return json({ ok: false, error: 'Tipo de comprobante no válido' }, 400);
  if (tipoFactura === 'ccf') {
    for (const campo of ['nombre', 'nit', 'nrc', 'giro', 'direccion']) {
      if (!String(fac[campo] || '').trim()) return json({ ok: false, error: 'Para el comprobante de crédito fiscal faltan datos (' + campo + ')' }, 400);
    }
  }

  // ------------------------------------------------- 2) PRECIOS REALES + STOCK
  const ids = [...new Set(itemsEntrada.map((i) => Number(i.id)).filter((n) => Number.isFinite(n) && n > 0))];
  if (!ids.length) return json({ ok: false, error: 'Los productos no son válidos' }, 400);

  const { data: prods, error: errProds } = await supabase
    .from('inventory')
    .select('id, name, sale_price, stock, active, condition, sizes, reservado_hasta, reservado_token')
    .in('id', ids);
  if (errProds) return json({ ok: false, error: 'No pudimos consultar los productos' }, 500);

  const mapa = new Map<number, Record<string, unknown>>();
  for (const p of (prods ?? [])) mapa.set(Number(p.id), p as Record<string, unknown>);

  const items: Record<string, unknown>[] = [];
  const paraVender: { id: number; qty: number }[] = [];
  let subtotal = 0;

  for (const it of itemsEntrada) {
    const id = Number(it.id);
    const cant = Math.floor(Number(it.qty ?? 1));
    if (!Number.isFinite(id) || id <= 0) return json({ ok: false, error: 'Producto no válido' }, 400);
    if (!Number.isFinite(cant) || cant < 1) return json({ ok: false, error: 'Cantidad no válida' }, 400);
    if (cant > MAX_POR_ITEM) return json({ ok: false, error: 'Máximo ' + MAX_POR_ITEM + ' unidades por producto' }, 400);

    const p = mapa.get(id);
    if (!p) return json({ ok: false, error: 'Un producto ya no está disponible', motivo: 'no_existe', producto: id }, 409);
    if (p.active === false) return json({ ok: false, error: 'Un producto ya no está a la venta', motivo: 'no_existe', producto: id }, 409);
    if (Number(p.stock || 0) < cant) {
      return json({ ok: false, error: 'Se agotó: ' + String(p.name || 'un producto'), motivo: 'sin_stock', producto: id }, 409);
    }
    const reservadoHasta = p.reservado_hasta ? new Date(String(p.reservado_hasta)).getTime() : 0;
    const reservaActiva = reservadoHasta > Date.now() && String(p.reservado_token || '') !== '';
    // Se rechaza SOLO si la reserva es de otra persona (la propia se respeta ✅)
    if (reservaActiva && String(p.reservado_token) !== tokenCarrito) {
      return json({ ok: false, error: 'Alguien está comprando: ' + String(p.name || 'un producto') + '. Probá en unos minutos 🙏', motivo: 'reservada_por_otro', producto: id }, 409);
    }

    const talla = it.talla ?? it.size ?? null;

    /* 👗 LA TALLA ES OBLIGATORIA cuando el producto tiene tallas: si no se elige,
       no se vende. Se valida acá (servidor) y no solo en la tienda, porque un
       pedido armado a mano podría salir sin talla y la etiqueta saldría muda. */
    const tallas = Array.isArray(p.sizes)
      ? (p.sizes as unknown[]).map((s) => String(s).trim()).filter(Boolean)
      : [];
    if (tallas.length && !talla) {
      return json({
        ok: false,
        error: 'Elegí la talla de ' + String(p.name || 'un producto'),
        motivo: 'sin_talla',
        producto: id,
      }, 400);
    }
    if (talla && tallas.length && !tallas.includes(String(talla).trim())) {
      return json({
        ok: false,
        error: 'La talla ' + String(talla) + ' no está disponible en ' + String(p.name || 'un producto'),
        motivo: 'talla_invalida',
        producto: id,
      }, 400);
    }

    const precio = precioFinal(Number(p.sale_price || 0));
    if (precio <= 0) return json({ ok: false, error: 'Un producto no tiene precio válido', motivo: 'sin_precio', producto: id }, 409);

    subtotal += precio * cant;
    items.push({
      id,
      qty: cant,
      name: String(p.name || 'Producto'),
      price: precio,
      ...(talla ? { size: String(talla) } : {}),
      ...(p.condition ? { condition: String(p.condition) } : {}),
    });
    paraVender.push({ id, qty: cant });
  }
  subtotal = money(subtotal);

  // ------------------------------------------------- 3) CÓDIGO ÚNICO (cupón o referido)
  // Campo único de descuento: el SERVIDOR clasifica. Primero prueba validar_cupon
  // (tabla cupones); si responde `no_existe`, lo prueba como CÓDIGO DE AMIGA
  // (profiles.codigo_referido); si ninguna aplica, devuelve "no es válido".
  // El 10% de bienvenida sigue siendo automático (no entra por este campo).
  let descuento = 0;
  let cuponCodigo: string | null = null;
  let referidoCodigo: string | null = null;
  let referidoDescuento = 0;
  /* Quién está comprando (si tiene sesión). Se necesita fuera del bloque del
     referido: el cupón de amiga se guarda a su nombre en «Mis cupones». */
  let userId: string | null = null;
  try {
    if (b.sesion_token) userId = await usuarioDeToken(String(b.sesion_token).trim());
  } catch (_e) { /* invitada */ }

  const codigoUnico = String(
    b.codigo ?? b.cupon ?? (b.cupon_codigo ?? '') ?? (((b.referido ?? {}) as Record<string, unknown>).codigo ?? '')
  ).trim().toUpperCase();

  if (codigoUnico) {
    // 1) ¿Es un CUPÓN?
    const { data: vc, error: errCupon } = await supabase.rpc('validar_cupon', {
      p_codigo: codigoUnico,
      p_telefono: telefono,
      p_subtotal: subtotal,
    });
    if (errCupon) return json({ ok: false, error: 'No pudimos validar el código' }, 500);
    const r = vc as Record<string, unknown> | null;
    const esCupon = !!(r && r.ok === true);
    const cuponConError = !!(r && r.ok === false && String(r.motivo || '') !== 'no_existe');

    if (esCupon) {
      /* 🔐 Un cupón personal (tiene dueño) solo lo usa su dueño: la cuenta dueña
         o, si es de invitada, el mismo teléfono. El desplegable ya solo ofrece
         los propios; esto cierra la puerta si alguien escribe otro código. */
      const { data: cupFila } = await supabase
        .from('cupones').select('user_id, cliente_telefono').eq('codigo', String(r.codigo || codigoUnico).toUpperCase()).maybeSingle();
      const uid = await usuarioDeToken(String(b.sesion_token || '').trim());
      const telCupon = String((cupFila as any)?.cliente_telefono || '').replace(/\D/g, '');
      const esPersonal = !!((cupFila as any)?.user_id || telCupon);
      if (esPersonal) {
        const mismoTel = telCupon && telefono && telCupon.slice(-8) === String(telefono).replace(/\D/g, '').slice(-8);
        const mismoUser = uid && String((cupFila as any)?.user_id || '') === uid;
        if (!mismoTel && !mismoUser) {
          return json({
            ok: false,
            error: 'Ese cupón es de otra persona 🎟️ · con tu cuenta elegí uno de tus cupones.',
            motivo: 'no_corresponde',
          }, 409);
        }
      }
      descuento = money(Number(r.descuento || 0));
      cuponCodigo = String(r.codigo || codigoUnico).toUpperCase();
      if (descuento > subtotal) descuento = subtotal;   // nunca menos que $0
    } else if (cuponConError) {
      // Es un cupón, pero no aplica (vencido / usado / inactivo / de otro cliente)
      return json({
        ok: false,
        error: MOTIVOS_CUPON[String(r.motivo || '')] || 'Ese cupón no es válido',
        motivo: r.motivo,
      }, 409);
    } else {
      // no_existe → probar como CÓDIGO DE AMIGA (referido)
      //   · 10% sobre productos, tope $5, solo PRIMERA compra, no se acumula.
      //   · Puede usarlo la invitada y también la clienta con cuenta: la que
      //     escribe el código de su amiga GANA 10%, y la amiga GANA su cupón
      //     de 10% (premiarReferidor). «Las dos ganan».
      //   · No se puede usar el propio código.
      if (!userId) userId = await usuarioDeToken(String(b.sesion_token || '').trim());
      const { data: duenio } = await supabase
        .from('profiles').select('id, name, telefono_verificado, phone').eq('codigo_referido', codigoUnico).maybeSingle();
      if (!duenio) {
        return json({ ok: false, error: 'Ese código no existe, revisalo 🔍', motivo: 'codigo_invalido' }, 409);
      }
      if (userId && String(duenio.id) === String(userId)) {
        return json({ ok: false, error: 'No podés usar tu propio código 😊', motivo: 'codigo_propio' }, 409);
      }
      /* Regla de la tienda: todo el seguimiento va por WhatsApp, así que las DOS
         tienen que tener su número CONFIRMADO. Si la amiga no lo confirmó, su
         código no aplica (y no se le crea cupón). */
      if (!(duenio as any).telefono_verificado || !normalizarTelefono(String((duenio as any).phone || ''))) {
        return json({
          ok: false,
          error: 'Ese código de amiga todavía no está activo: tu amiga debe confirmar su WhatsApp primero 💛',
          motivo: 'amiga_sin_whatsapp',
        }, 409);
      }
      if (!telVerificado) {
        return json({
          ok: false,
          error: 'Para usar el código de una amiga necesitás confirmar tu WhatsApp primero 💗',
          motivo: 'verificacion_requerida',
          falta: { telefono: true, correo: false },
        }, 409);
      }
      const { count: previosTel } = await supabase
        .from('orders').select('id', { count: 'exact', head: true })
        .eq('customer_phone', telefono);
      let previosCuenta = 0;
      if (userId) {
        const { count } = await supabase
          .from('orders').select('id', { count: 'exact', head: true }).eq('user_id', userId);
        previosCuenta = count || 0;
      }
      if ((previosTel || 0) > 0 || previosCuenta > 0) {
        return json({
          ok: false,
          error: 'El descuento por referido es solo para la primera compra 💛',
          motivo: 'no_es_primera_compra',
        }, 409);
      }
      referidoCodigo = codigoUnico;
      referidoDescuento = money(Math.min(subtotal * 0.10, 5));
      descuento = referidoDescuento;
    }
  }

  // 🎁 10% DE BIENVENIDA (30-sep-2026): YA NO se aplica automático. Se entrega
  // SOLO como CUPÓN (código BIENXXXXXX que se manda por WhatsApp al crear la
  // cuenta verificada). El invitado NO recibe 10%. Sin descuento automático.
  let bienvenidaAplicada = false;

  // ---------------------------------------------------------------- 4) ENVÍO
  // Puntos de BARATUSS = gratis · C807 = $1.00 (solo tarjeta, ya bloqueado arriba)
  const envio = 0;

  // ---------------------------------------------------------------- 5) TOTAL
  const total = money(Math.max(0, subtotal + envio - descuento));
  if (total <= 0) return json({ ok: false, error: 'El total del pedido no puede ser $0' }, 400);

  const desglose = {
    items: items.map((i) => ({ id: i.id, nombre: i.name, talla: i.size ?? null, qty: i.qty, precio: i.price })),
    subtotal,
    envio,
    descuento,
    cupon_codigo: cuponCodigo,
    referido_codigo: referidoCodigo,
    referido_descuento: referidoDescuento > 0 ? referidoDescuento : null,
    bienvenida_aplicada: bienvenidaAplicada,
    total,
    telefono,
  };

  // Si solo querían cotizar (mostrar el desglose), no se crea nada
  if (cotizar) return json({ ok: true, cotizacion: true, ...desglose });

  // 🔐 ENFORZAMIENTO (10-dic-2026) — REGLA DE ORO:
  // de estas confirmaciones dependen los mensajes, así que se exigen LAS DOS:
  // el WhatsApp y el correo. Sin las dos, no hay pedido.
  // · Invitada (sin cuenta): el pedido se confirma con el WhatsApp (por ahí van los mensajes).
  // · Con cuenta: más abajo se exige la cuenta completa (correo + WhatsApp).
  if (verifActiva && !telVerificado) {
    return json({
      ok: false,
      error: 'Antes de confirmar tu pedido necesitamos confirmar tu WhatsApp 💗 (te mandamos un código de 6 números)',
      motivo: 'verificacion_requerida',
      falta: { telefono: true, correo: false },
    }, 409);
  }

  // ------------------------------------------------------------ 6) REFERENCIA
  const referencia = nuevaReferencia();

  // ------------------------------------- 6-bis) RESERVAR BLOQUE Y TURNO
  // La ruta es una sola: si otra clienta ya fijó la mañana de ese día en otro
  // lugar, este pedido no puede ocuparla. Se reserva antes de crear nada.
  const fechaTurno = fechaEntregaSV(String(punto || ''), String(b.fecha || ent.fecha || ''));
  const { lugar: lugarTurno, hora: horaTurno } = lugarYHora(String(punto || ''));
  let reservaTurno: Record<string, unknown> | null = null;
  if (fechaTurno && lugarTurno && horaTurno) {
    const { data: tk, error: errTk } = await supabase.rpc('tomar_turno', {
      p_reference: referencia,
      p_fecha: fechaTurno,
      p_lugar: lugarTurno,
      p_hora: horaTurno,
      p_capacidad: 2,
    });
    if (errTk) return json({ ok: false, error: 'No pudimos revisar el horario. Probá de nuevo 🙏' }, 500);
    reservaTurno = (tk || null) as Record<string, unknown> | null;
    if (reservaTurno && reservaTurno.ok === false) {
      const motivo = String(reservaTurno.motivo || '');
      if (motivo === 'bloque_ocupado') {
        return json({
          ok: false, motivo: 'bloque_ocupado',
          error: 'Ese día ya está agendado en ' + String(reservaTurno.lugar || 'otro punto') +
                 '. Elegí otro bloque u otra fecha 🙏',
        }, 409);
      }
      if (motivo === 'turno_lleno') {
        return json({ ok: false, motivo: 'turno_lleno', error: 'Ese horario se acaba de llenar. Elegí otro 🙏' }, 409);
      }
      if (motivo === 'hora_fuera') {
        return json({ ok: false, motivo: 'hora_fuera', error: 'Esa hora no está dentro del bloque de entrega. Elegí otra 🙏' }, 409);
      }
      return json({ ok: false, motivo: motivo || 'sin_cupo', error: 'No pudimos reservar ese horario 🙏' }, 409);
    }
  }

  // ------------------------------------------------------------ 7) PEDIDO
  const qrToken = generarTokenQr();
  const pedido: Record<string, unknown> = {
    reference: referencia,
    qr_token: qrToken,
    items,
    total,
    status: 'pendiente',
    payment_status: metodo === 'transferencia' ? 'pendiente' : 'efectivo',
    payment_method: metodo,
    delivery_type: tipoEntrega,
    delivery_fee: envio,
    delivery_point: punto,
    customer_name: nombre,
    customer_phone: telefono,
    dui: dui,
    telefono_normalizado: telefono,
    contacto_preferido: usaWhatsapp ? 'whatsapp' : 'correo',
    cupon_codigo: cuponCodigo,
    cupon_descuento: cuponCodigo ? descuento : null,
    referido_por_codigo: referidoCodigo,
    referido_descuento: referidoDescuento > 0 ? referidoDescuento : null,
    factura_tipo: tipoFactura,
    factura_por_correo: !!fac.por_correo,
    factura_por_whatsapp: !!(fac.por_whatsapp),
    // 🔐 VERIFICACIÓN (24-sep-2026): deja rastro del estado de verificación y del 10%.
    telefono_verificado: telVerificado,
    correo_verificado: correoVerif,
    verificacion_estado: verifActiva ? (telVerificado || correoVerif ? 'verificado' : 'pendiente') : 'no_requiere',
    bienvenida_aplicada: bienvenidaAplicada,
    descuento_bienvenida: bienvenidaAplicada ? descuento : 0,
    // 👧 MENOR DE EDAD (30-sep-2026): autorización del responsable legal.
    menor_de_edad: esMenor,
    menor_nombre: esMenor ? menorNombre : null,
    menor_fecha_nac: esMenor ? menorFechaNac : null,
    menor_telefono: esMenor ? menorTelefono : null,
    responsable_nombre: esMenor ? responsableNombre : null,
    responsable_relacion: esMenor ? responsableRelacion : null,
    responsable_telefono: esMenor ? responsableTelefono : null,
    responsable_correo: esMenor ? responsableCorreo : null,
    autorizacion_estado: esMenor ? 'pendiente' : null,
  };
  if (correo) pedido.customer_email = correo;

  // 📝 ¿CÓMO NOS CONOCISTE? (23-sep-2026) — opcional, para las estadísticas de la Agenda.
  // Solo se aceptan las opciones del formulario (para que no entre cualquier cosa).
  const OPCIONES_CONOCIO = ['redes', 'amiga', 'otro'];
  const conocio = (b.conocio ?? {}) as Record<string, unknown>;
  const comoConocio = String(conocio.como ?? '').trim().slice(0, 30);
  const conocioDetalle = String(conocio.detalle ?? '').trim().slice(0, 120);
  if (comoConocio && OPCIONES_CONOCIO.includes(comoConocio)) {
    pedido.como_nos_conocio = comoConocio;
    if (conocioDetalle) pedido.conocio_detalle = conocioDetalle;
  }
  if (tipoFactura === 'ccf' || tipoFactura === 'consumidor') {
    pedido.factura_nombre  = String(fac.nombre || nombre);
    pedido.factura_nit     = fac.nit ? String(fac.nit) : null;
    pedido.factura_nrc     = fac.nrc ? String(fac.nrc) : null;
    pedido.factura_giro    = fac.giro ? String(fac.giro) : null;
    pedido.factura_direccion = fac.direccion ? String(fac.direccion) : null;
  }
  /* La cuenta del pedido sale de la SESIÓN, no de lo que mande el navegador.
     Y si la cuenta no tiene correo y WhatsApp verificados, no hay pedido. */
  const duenioSesion = await usuarioDeToken(String(b.sesion_token || '').trim());
  if (duenioSesion) {
    const { data: yaVerificada } = await supabase.rpc('cuenta_verificada', { p_uid: duenioSesion });
    if (yaVerificada !== true) {
      await liberarTurno(referencia);
      return json({
        ok: false,
        error: 'Tu cuenta todavía no está verificada: confirmá tu correo y tu WhatsApp y volvé a intentar 💗',
        motivo: 'cuenta_sin_verificar',
      }, 409);
    }
    pedido.user_id = duenioSesion;
  }

  const { error: errIns } = await supabase.from('orders').insert(pedido);
  if (errIns) {
    await liberarTurno(referencia);
    return json({ ok: false, error: 'No pudimos guardar el pedido: ' + errIns.message }, 500);
  }

  // ------------------------------------------------- 8) APARTAR EL STOCK
  // Descuenta el stock de una sola vez (todo o nada). Si algo falla, se borra el pedido.
  // Usamos el token del carrito (o la referencia si no vino): así vender_carrito reconoce
  // la reserva de 5 minutos que la propia clienta hizo como suya.
  const { data: venta, error: errVenta } = await supabase.rpc('vender_carrito', {
    p_items: paraVender,
    p_token: tokenCarrito || referencia,
    p_reference: referencia,          // la venta queda en el historial del producto
  });
  const v = venta as Record<string, unknown> | null;
  if (errVenta || !v || v.ok === false) {
    await supabase.from('orders').delete().eq('reference', referencia);
    await liberarTurno(referencia);
    const motivo = String(v?.motivo || (errVenta ? errVenta.message : ''));
    const idFallo = Number(v?.producto || 0);
    const nombreFallo = idFallo ? String(mapa.get(idFallo)?.name || 'un producto') : 'un producto';
    if (motivo === 'sin_stock') return json({ ok: false, error: 'Se agotó: ' + nombreFallo, motivo: 'sin_stock', producto: idFallo }, 409);
    if (motivo === 'reservada_por_otro') return json({ ok: false, error: 'Alguien está comprando: ' + nombreFallo, motivo: 'reservada_por_otro', producto: idFallo }, 409);
    return json({ ok: false, error: 'No pudimos apartar el producto', motivo: motivo || 'error_stock' }, 409);
  }

  // ---------------------------------------------- 8-bis) FECHA REAL DE LA ENTREGA
  // El disparador crea el despacho sin fecha; acá se le pone el día que
  // corresponde al punto (miércoles o sábado), respetando las 24 h.
  try {
    const fechaEntrega = fechaEntregaSV(String(punto || ''), String(b.fecha || ent.fecha || ''));
    if (fechaEntrega) {
      await supabase.from('despachos').update({ fecha_programada: fechaEntrega }).eq('order_reference', referencia);
    }
  } catch (_e) { /* no bloquea la compra */ }

  // 🎁 Registrar el 10% de bienvenida (una sola vez por teléfono verificado).
  // Se graba recién AHORA, con el pedido ya creado y el stock apartado: si algo
  // falló antes, el pedido se borró y el 10% queda disponible para la próxima.
  if (bienvenidaAplicada) {
    try {
      await supabase.from('bienvenidas').upsert(
        { dato: telefono, order_reference: referencia, usado_en: new Date().toISOString() },
        { onConflict: 'dato' },
      );
    } catch (_e) { /* no bloquea la compra */ }
  }

  // -------------------------------------------- 9) MARCAR EL CUPÓN COMO USADO
  // Se hace acá (servidor) para que nadie pueda reutilizar el mismo cupón.
  if (cuponCodigo) {
    const { data: uso, error: errUso } = await supabase.rpc('usar_cupon', {
      p_codigo: cuponCodigo,
      p_reference: referencia,
    });
    const u = uso as Record<string, unknown> | null;
    if (errUso || !u || u.ok === false) {
      // No se pudo marcar el cupón: devolvemos todo (stock + pedido) para no dejar un descuento sin respaldo
      for (const it of paraVender) {
        await supabase.rpc('devolver_stock', { p_id: it.id, p_qty: it.qty });
      }
      await supabase.from('orders').delete().eq('reference', referencia);
      await liberarTurno(referencia);
      return json({ ok: false, error: 'No pudimos aplicar el cupón. Probá de nuevo 🙏', motivo: 'cupon_no_aplicado' }, 409);
    }
  }

  // 🎁 PREMIO DE AMIGA (30-sep-2026): si se usó un código de amiga, la amiga que
  // recomendó recibe su cupón de 10% (una sola vez por pedido). No bloquea la compra.
  if (referidoCodigo) {
    premiarReferidor(referidoCodigo, referencia, nombre);
    /* «Las dos ganan»: quien usó el código también queda con su cupón en
       «Mis cupones» (desplegable de su perfil), no solo el descuento del pedido. */
    try {
      const codigoPremioCompra = 'AMIG' + Math.random().toString(36).slice(2, 8).toUpperCase();
      const expiraCompra = new Date(Date.now() + 30 * 86400000).toISOString();
      await supabase.from('cupones').insert({
        codigo: codigoPremioCompra,
        tipo: 'porcentaje_producto',
        valor: 10,
        tope: 5,
        cliente_telefono: telefono,
        cliente_email: null,
        user_id: userId || null,
        expira_en: expiraCompra,
        activo: true,
        acumulable: false,
        un_solo_uso: true,
        origen: 'referido_usado',
      });
    } catch (eCup) { console.log('error cupón compradora referido', String(eCup)); }
  }

  // Aviso interno (Telegram) — opcional, silencioso si no está configurado
  try {
    const TG_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
    const TG_CHAT  = Deno.env.get('TELEGRAM_CHAT_ID') ?? '';
    if (TG_TOKEN && TG_CHAT) {
      await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: TG_CHAT,
          parse_mode: 'Markdown',
          text: `🛒 *Pedido ${metodo === 'transferencia' ? 'por transferencia (pendiente de pago)' : 'en efectivo'} creado por el servidor*\n📦 ${referencia}\n👤 ${nombre} · ${telefono}\n`
            + `🧮 Total calculado: $${total.toFixed(2)}` + (descuento > 0 ? ` (cupón −$${descuento.toFixed(2)})` : ''),
        }),
      });
    }
  } catch (_e) { /* silencio */ }

  return json({
    ok: true,
    reference: referencia,
    qr_token: qrToken,
    ...desglose,
    stock_apartado: true,
  });
});
