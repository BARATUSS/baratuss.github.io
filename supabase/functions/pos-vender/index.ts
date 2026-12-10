// ============================================================
// pos-vender — Punto de venta (solo administración)
//   buscar    → productos por nombre, SKU o código escaneado
//   vender    → venta atómica (RPC pos_vender)
//   caja      → movimientos y totales del día
//   clientes  → buscar clienta para asociar la venta (opcional)
// ============================================================
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SR = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });

const ADMINS_FIJOS = ['baratusses@gmail.com', 'cindyrubiomusic@gmail.com'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, error: 'metodo' }, 405);

  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return json({ ok: false, error: 'sin_sesion' }, 401);

  const admin = createClient(SB_URL, SR, { auth: { persistSession: false } });
  const quien = createClient(SB_URL, ANON, { global: { headers: { Authorization: 'Bearer ' + token } } });

  const { data: usr, error: eUsr } = await quien.auth.getUser(token);
  if (eUsr || !usr?.user) return json({ ok: false, error: 'sesion_invalida' }, 401);

  const { data: perfil } = await admin.from('profiles')
    .select('id,email,name,is_admin').eq('id', usr.user.id).maybeSingle();
  const esAdmin = !!perfil?.is_admin || ADMINS_FIJOS.includes(String(perfil?.email || '').toLowerCase());
  if (!esAdmin) return json({ ok: false, error: 'solo_admin' }, 403);

  let cuerpo: any = {};
  try { cuerpo = await req.json(); } catch { cuerpo = {}; }
  const accion = String(cuerpo.accion || 'buscar');
  const operador = String(perfil?.name || perfil?.email || 'admin').slice(0, 80);

  // ───────────── BUSCAR PRODUCTOS ─────────────
  if (accion === 'buscar') {
    const q = String(cuerpo.q || '').trim();
    if (!q) return json({ ok: true, productos: [] });

    // Escaneo: si el texto es el SKU exacto, ese producto va primero
    const { data: exacto } = await admin.from('inventory')
      .select('id,sku,name,stock,sale_price,cost_price,sizes,image_url,active,reservado_hasta')
      .ilike('sku', q).limit(3);

    const limpio = q.replace(/[%_,()]/g, ' ').trim();
    const { data: resto, error } = await admin.from('inventory')
      .select('id,sku,name,stock,sale_price,cost_price,sizes,image_url,active,reservado_hasta')
      .or(`name.ilike.%${limpio}%,sku.ilike.%${limpio}%`)
      .order('name')
      .limit(12);
    if (error) return json({ ok: false, error: error.message }, 500);

    const vistos = new Set<number>();
    const productos: any[] = [];
    for (const p of [...(exacto || []), ...(resto || [])]) {
      if (vistos.has(p.id)) continue;
      vistos.add(p.id);
      productos.push({
        id: p.id,
        sku: p.sku || '',
        nombre: p.name || '',
        stock: p.stock ?? 0,
        precio: Number(p.sale_price || 0),
        precio_final: Number(p.precio_final ?? 0) || null,
        tallas: p.sizes || [],
        foto: p.image_url || '',
        activo: p.active !== false,
        reservado: !!p.reservado_hasta && new Date(p.reservado_hasta).getTime() > Date.now()
      });
    }
    return json({ ok: true, productos });
  }

  // ───────────── VENDER ─────────────
  if (accion === 'vender') {
    const items = Array.isArray(cuerpo.items) ? cuerpo.items : [];
    const metodo = String(cuerpo.metodo || 'efectivo');
    const { data, error } = await admin.rpc('pos_vender', {
      p_items: items,
      p_metodo: metodo,
      p_recibido: cuerpo.recibido ?? null,
      p_cliente: cuerpo.cliente ?? {},
      p_descuento_pct: Number(cuerpo.descuento_pct || 0),
      p_motivo: cuerpo.motivo ?? null,
      p_idem: String(cuerpo.idem || ''),
      p_operador: operador
    });
    if (error) return json({ ok: false, error: error.message }, 500);
    return json(data);
  }

  // ───────────── CAJA DEL DÍA ─────────────
  if (accion === 'caja') {
    const { data: res, error } = await admin.rpc('caja_resumen', {});
    if (error) return json({ ok: false, error: error.message }, 500);
    const fecha = String(res?.fecha || '');
    const { data: movs } = await admin.from('caja_movimientos')
      .select('id,tipo,metodo,monto,order_reference,motivo,creado_en')
      .eq('fecha', fecha).order('creado_en', { ascending: false }).limit(80);
    return json({ ok: true, ...(res || {}), movimientos: movs || [] });
  }

  // ───────────── CERRAR CAJA ─────────────
  if (accion === 'cerrar-caja') {
    const { data, error } = await admin.rpc('caja_cerrar', {
      p_contado: Number(cuerpo.contado),
      p_notas: cuerpo.notas ?? null,
      p_por: operador
    });
    if (error) return json({ ok: false, error: error.message }, 500);
    return json(data);
  }

  // ───────────── BUSCAR CLIENTA (opcional) ─────────────
  if (accion === 'clientes') {
    const q = String(cuerpo.q || '').trim().replace(/[%_,()]/g, ' ').trim();
    if (q.length < 2) return json({ ok: true, clientes: [] });
    const { data } = await admin.from('profiles')
      .select('id,name,email,phone,dui')
      .or(`name.ilike.%${q}%,phone.ilike.%${q}%,email.ilike.%${q}%,dui.ilike.%${q}%`)
      .limit(8);
    return json({ ok: true, clientes: data || [] });
  }

  return json({ ok: false, error: 'accion_desconocida' }, 400);
});
