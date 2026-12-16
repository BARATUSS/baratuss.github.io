// ============================================================
// admin-clientes — cuentas con acceso (solo administración)
//   listar   → perfiles registrados
//   eliminar → borra la cuenta de verdad (auth + perfil)
// Nunca toca cuentas de administración.
// ============================================================
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SR = Deno.env.get('SB_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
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
    .select('id,email,is_admin').eq('id', usr.user.id).maybeSingle();
  const esAdmin = !!perfil?.is_admin || ADMINS_FIJOS.includes(String(perfil?.email || '').toLowerCase());
  if (!esAdmin) return json({ ok: false, error: 'solo_admin' }, 403);

  let cuerpo: any = {};
  try { cuerpo = await req.json(); } catch { cuerpo = {}; }
  const accion = String(cuerpo.accion || 'listar');

  // ---------- LISTAR ----------
  if (accion === 'listar') {
    /* La fuente es auth.users: así salen TODAS las cuentas, incluso las que
       se registraron y todavía no tienen perfil creado. */
    const { data: authData, error: eAuth2 } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (eAuth2) return json({ ok: false, error: eAuth2.message }, 400);

    const { data: perfiles } = await admin.from('profiles')
      .select('id,name,email,phone,city,dui,is_admin,codigo_referido,created_at,verificacion_estado,telefono_verificado,correo_verificado_en');
    const porId: Record<string, any> = {};
    (perfiles || []).forEach((p: any) => { porId[p.id] = p; });

    // cuántos pedidos tiene cada una
    const { data: ordenes } = await admin.from('orders').select('user_id,customer_email');
    const porUsuario: Record<string, number> = {};
    const porCorreo: Record<string, number> = {};
    (ordenes || []).forEach((o: any) => {
      if (o.user_id) porUsuario[o.user_id] = (porUsuario[o.user_id] || 0) + 1;
      if (o.customer_email) {
        const k = String(o.customer_email).toLowerCase();
        porCorreo[k] = (porCorreo[k] || 0) + 1;
      }
    });

    const { data: bloqueos } = await admin.from('bloqueos_clientes').select('email,telefono,motivo');
    const bloqueadas: Record<string, any> = {};
    (bloqueos || []).forEach((b: any) => { if (b.email) bloqueadas[String(b.email).toLowerCase()] = b; });

    const cuentas = (authData?.users || []).map((u: any) => {
      const p = porId[u.id] || {};
      const email = u.email || p.email || '';
      return {
        id: u.id,
        nombre: p.name || (u.user_metadata && (u.user_metadata.name || u.user_metadata.full_name)) || '',
        email,
        telefono: p.phone || (u.user_metadata && u.user_metadata.phone) || '',
        ciudad: p.city || '',
        dui: p.dui || '',
        verificacion: p.verificacion_estado || 'pendiente',
        tel_verificado: !!p.telefono_verificado,
        correo_verificado: !!p.correo_verificado_en,
        codigo: p.codigo_referido || '',
        admin: !!p.is_admin || ADMINS_FIJOS.includes(String(email).toLowerCase()),
        alta: u.created_at || p.created_at,
        confirmado: !!u.email_confirmed_at || !!u.confirmed_at,
        sinPerfil: !porId[u.id],
        bloqueado: !!bloqueadas[String(email).toLowerCase()],
        motivo_bloqueo: (bloqueadas[String(email).toLowerCase()] || {}).motivo || '',
        pedidos: (porUsuario[u.id] || 0) + (porCorreo[String(email).toLowerCase()] || 0)
      };
    }).sort((a: any, b: any) => String(b.alta || '').localeCompare(String(a.alta || '')));

    return json({ ok: true, cuentas });
  }

  // ---------- ELIMINAR ----------
  if (accion === 'eliminar') {
    const id = String(cuerpo.id || '');
    const email = String(cuerpo.email || '').toLowerCase();
    if (!id && !email) return json({ ok: false, error: 'falta_id' }, 400);

    /* Buscamos la cuenta en auth (no en profiles: puede no tener perfil). */
    let usuario: any = null;
    if (id) {
      const { data } = await admin.auth.admin.getUserById(id);
      usuario = data?.user || null;
    }
    if (!usuario && email) {
      const { data: lista } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      usuario = (lista?.users || []).find((u: any) => String(u.email || '').toLowerCase() === email) || null;
    }
    if (!usuario) return json({ ok: false, error: 'no_existe' }, 404);

    const correoObjetivo = String(usuario.email || email).toLowerCase();
    if (ADMINS_FIJOS.includes(correoObjetivo)) {
      return json({ ok: false, error: 'es_administradora', mensaje: 'Esa es una cuenta de administración: no se puede eliminar.' }, 403);
    }
    const { data: perfilObjetivo } = await admin.from('profiles')
      .select('is_admin,email,phone').eq('id', usuario.id).maybeSingle();
    if (perfilObjetivo?.is_admin) {
      return json({ ok: false, error: 'es_administradora', mensaje: 'Esa es una cuenta de administración: no se puede eliminar.' }, 403);
    }

    /* Antes de borrar el usuario de auth hay que soltar lo que depende de él:
       las FK de profiles/orders/wishlists hacia auth.users NO tienen cascada y
       deleteUser fallaba («Database error deleting user»). Era lo que pasaba
       al intentar borrar a Vanessa. */
    const telPerfil = String((perfilObjetivo as any)?.phone || (usuario.user_metadata && usuario.user_metadata.phone) || '')
      .replace(/\D/g, '');

    // 1) Pedidos: se conservan (historial), solo se desenganchan de la cuenta
    await admin.from('orders').update({ user_id: null }).eq('user_id', usuario.id);
    // 2) Cosas personales: se borran
    await admin.from('wishlists').delete().eq('user_id', usuario.id);
    await admin.from('encuestas_perfil').delete().eq('user_id', usuario.id);
    // 3) Datos de verificación: se sueltan del usuario
    await admin.from('verif_datos').update({ cliente_id: null }).eq('cliente_id', usuario.id);
    // 4) Perfil ANTES que el usuario de auth (profiles_id_fkey no tiene ON DELETE CASCADE)
    const { error: ePerf } = await admin.from('profiles').delete().eq('id', usuario.id);
    if (ePerf) return json({ ok: false, error: ePerf.message, mensaje: 'No se pudo borrar el perfil: ' + ePerf.message }, 400);
    // 5) Usuario de auth
    const { error: eDel } = await admin.auth.admin.deleteUser(usuario.id);
    if (eDel) return json({ ok: false, error: eDel.message, mensaje: 'No se pudo borrar la cuenta: ' + eDel.message }, 400);
    // 6) Que el correo y el teléfono queden libres para registrarse de nuevo
    if (correoObjetivo) {
      await admin.from('verif_datos').delete().ilike('dato', correoObjetivo);
      await admin.from('verif_codigos').delete().ilike('dato', correoObjetivo);
    }
    if (telPerfil.length >= 8) {
      const ultimos8 = telPerfil.slice(-8);
      await admin.from('verif_datos').delete().eq('tipo', 'telefono').like('dato', '%' + ultimos8);
      await admin.from('verif_codigos').delete().like('dato', '%' + ultimos8);
    }

    return json({ ok: true, eliminado: correoObjetivo, id: usuario.id });
  }

  // ---------- BLOQUEAR ----------
  if (accion === 'bloquear') {
    const id = String(cuerpo.id || '');
    const email = String(cuerpo.email || '').toLowerCase();
    const motivo = String(cuerpo.motivo || '').slice(0, 300);
    let tel = String(cuerpo.telefono || '').replace(/\D/g, '');

    if (!id && !email) return json({ ok: false, error: 'falta_id' }, 400);

    let usuario: any = null;
    if (id) {
      const { data } = await admin.auth.admin.getUserById(id);
      usuario = data?.user || null;
    }
    if (!usuario && email) {
      const { data: lista } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      usuario = (lista?.users || []).find((u: any) => String(u.email || '').toLowerCase() === email) || null;
    }
    if (!usuario) return json({ ok: false, error: 'no_existe' }, 404);

    const correo = String(usuario.email || email).toLowerCase();
    if (ADMINS_FIJOS.includes(correo)) {
      return json({ ok: false, error: 'es_administradora', mensaje: 'No se puede bloquear una cuenta de administración.' }, 403);
    }
    if (!tel) {
      const { data: perfilTel } = await admin.from('profiles').select('phone').eq('id', usuario.id).maybeSingle();
      tel = String(perfilTel?.phone || '').replace(/\D/g, '');
    }

    const fila = {
      telefono: tel || null,
      motivo: motivo || 'Bloqueada por administración',
      bloqueado_por: perfil?.email || usr.user.email || ''
    };
    const { data: yaBloqueada } = await admin.from('bloqueos_clientes')
      .select('id').ilike('email', correo).maybeSingle();
    const { error: eIns } = yaBloqueada
      ? await admin.from('bloqueos_clientes').update(fila).eq('id', yaBloqueada.id)
      : await admin.from('bloqueos_clientes').insert({ email: correo, ...fila });
    if (eIns) return json({ ok: false, error: eIns.message }, 400);

    /* el bloqueo de verdad: no puede volver a entrar ni con la contraseña */
    await admin.auth.admin.updateUserById(usuario.id, { ban_duration: '876000h' });

    return json({ ok: true, bloqueado: correo, telefono: tel || null });
  }

  // ---------- DESBLOQUEAR ----------
  if (accion === 'desbloquear') {
    const email = String(cuerpo.email || '').toLowerCase();
    const id = String(cuerpo.id || '');
    if (!email && !id) return json({ ok: false, error: 'falta_id' }, 400);

    let usuario: any = null;
    if (id) {
      const { data } = await admin.auth.admin.getUserById(id);
      usuario = data?.user || null;
    }
    if (!usuario && email) {
      const { data: lista } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      usuario = (lista?.users || []).find((u: any) => String(u.email || '').toLowerCase() === email) || null;
    }

    await admin.from('bloqueos_clientes').delete().ilike('email', String(usuario?.email || email).toLowerCase());
    if (usuario) await admin.auth.admin.updateUserById(usuario.id, { ban_duration: 'none' });

    return json({ ok: true });
  }

  return json({ ok: false, error: 'accion_desconocida' }, 400);
});
