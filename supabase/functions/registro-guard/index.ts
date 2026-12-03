// ============================================================
// registro-guard — revisa ANTES de crear la cuenta
//   · el correo se puede registrar una sola vez
//   · el teléfono se puede usar una sola vez…
//     salvo que sea el teléfono del RESPONSABLE de una menor
//   · si la cuenta está bloqueada, no se puede volver a registrar
// ============================================================
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SR = Deno.env.get('SB_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });

const digitos = (t: unknown) => String(t || '').replace(/\D/g, '');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, error: 'metodo' }, 405);

  let cuerpo: any = {};
  try { cuerpo = await req.json(); } catch { cuerpo = {}; }

  const email = String(cuerpo.email || '').trim().toLowerCase();
  const telefono = digitos(cuerpo.telefono);
  const esResponsable = cuerpo.esResponsable === true || cuerpo.rol === 'responsable';

  const admin = createClient(SB_URL, SR, { auth: { persistSession: false } });

  /* ---------- 1) ¿está bloqueada? ---------- */
  if (email) {
    const { data: bl } = await admin.from('bloqueos_clientes').select('motivo').ilike('email', email).maybeSingle();
    if (bl) return json({ ok: false, motivo: 'bloqueado', mensaje: 'Esta cuenta está bloqueada. Escribinos por WhatsApp para revisar tu caso.' });
  }
  if (telefono) {
    const { data: bl } = await admin.from('bloqueos_clientes').select('motivo').eq('telefono', telefono).maybeSingle();
    if (bl) return json({ ok: false, motivo: 'bloqueado', mensaje: 'Este número está bloqueado. Escribinos por WhatsApp para revisar tu caso.' });
  }

  /* ---------- 2) correo: una sola vez ---------- */
  if (email) {
    const { data: lista } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    const yaEsta = (lista?.users || []).some((u: any) => String(u.email || '').toLowerCase() === email);
    if (yaEsta) {
      return json({
        ok: false, motivo: 'correo_usado',
        mensaje: 'Ese correo ya tiene cuenta. Entrá con tu contraseña o recuperala con «¿Olvidaste tu contraseña?».'
      });
    }
  }

  /* ---------- 3) teléfono: una sola vez (salvo responsable) ---------- */
  if (telefono && !esResponsable) {
    const { data: perfiles } = await admin.from('profiles').select('phone').not('phone', 'is', null);
    const usado = (perfiles || []).some((p: any) => digitos(p.phone) === telefono);
    if (usado) {
      return json({
        ok: false, motivo: 'telefono_usado',
        mensaje: 'Ese WhatsApp ya está registrado en otra cuenta. Usá otro número o entrá a tu cuenta.'
      });
    }
  }

  return json({ ok: true });
});
