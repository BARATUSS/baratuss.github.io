/**
 * wa-plantillas — administración de plantillas de WhatsApp (solo administradoras).
 *
 * WhatsApp sólo deja mandar BOTONES cuando el cliente escribió en las últimas 24 h.
 * Para los avisos que salen solos (recordatorio del día antes y confirmación 2 h
 * antes) hay que usar PLANTILLAS con botones de respuesta rápida. Esta función
 * las crea y las lista sin sacar el token de Meta del servidor.
 *
 * Acciones (POST):
 *   { accion: 'waba' }                        → datos de la cuenta de WhatsApp
 *   { accion: 'listar' }                      → plantillas existentes
 *   { accion: 'crear', nombre, categoria, idioma, texto, botones: ['…','…'] }
 */
import { serve } from 'https://deno.land/std@0.177.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const supabase = createClient(
  Deno.env.get('SUPABASE_URL') || '',
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
);

const WA_TOKEN = Deno.env.get('WHATSAPP_TOKEN') || '';
const PHONE_ID = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID') || '';
const GRAPH = 'https://graph.facebook.com/v21.0';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });

async function wabaId(): Promise<string> {
  const cache = await supabase.from('config_operativa').select('valor').eq('clave', 'waba_id').maybeSingle();
  if (cache?.data?.valor) return String(cache.data.valor);
  const r = await fetch(`${GRAPH}/${PHONE_ID}?fields=whatsapp_business_account`, {
    headers: { Authorization: `Bearer ${WA_TOKEN}` },
  });
  const d = await r.json();
  const id = d?.whatsapp_business_account?.id || '';
  if (id) await supabase.from('config_operativa').upsert({ clave: 'waba_id', valor: id }, { onConflict: 'clave' });
  else console.log('WABA no encontrada:', JSON.stringify(d).slice(0, 400));
  return id;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, error: 'metodo no permitido' }, 405);

  // ===== solo administradoras =====
  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!jwt) return json({ ok: false, error: 'sin sesion' }, 401);
  const { data: userData, error: errAuth } = await supabase.auth.getUser(jwt);
  if (errAuth || !userData?.user) return json({ ok: false, error: 'sesion invalida' }, 401);
  const { data: perfil } = await supabase.from('profiles').select('is_admin').eq('id', userData.user.id).maybeSingle();
  if (!perfil?.is_admin) return json({ ok: false, error: 'no autorizado' }, 403);

  let b: any = {};
  try { b = await req.json(); } catch { /* sin body */ }
  const accion = String(b.accion || 'listar');

  if (!WA_TOKEN || !PHONE_ID) return json({ ok: false, error: 'faltan secretos de WhatsApp' }, 500);

  try {
    const waba = await wabaId();
    if (!waba && accion !== 'waba' && accion !== 'descubrir') return json({ ok: false, error: 'no se pudo leer la cuenta de WhatsApp (WABA)' }, 500);

    if (accion === 'waba') {
      const r = await fetch(`${GRAPH}/${PHONE_ID}?fields=display_phone_number,verified_name,whatsapp_business_account`, {
        headers: { Authorization: `Bearer ${WA_TOKEN}` },
      });
      const crudo = await r.json();
      if (!waba) return json({ ok: false, error: 'sin WABA', crudo }, 500);
      return json({ ok: true, waba, datos: crudo });
    }

    if (accion === 'listar') {
      const r = await fetch(`${GRAPH}/${waba}/message_templates?limit=100&fields=name,status,category,language,components,rejected_reason`, {
        headers: { Authorization: `Bearer ${WA_TOKEN}` },
      });
      const d = await r.json();
      const lista = (d?.data || []).map((t: any) => ({
        nombre: t.name, estado: t.status, categoria: t.category, idioma: t.language,
        motivo: t.rejected_reason || '',
        botones: (t.components || []).filter((c: any) => c.type === 'BUTTONS')
          .flatMap((c: any) => (c.buttons || []).map((x: any) => x.text)),
        cuerpo: ((t.components || []).find((c: any) => c.type === 'BODY') || {}).text || '',
        variables: (((t.components || []).find((c: any) => c.type === 'BODY') || {}).text || '').match(/\{\{\d+\}\}/g)?.length || 0,
      }));
      return json({ ok: true, waba, plantillas: lista });
    }

    /* Enviar una plantilla a un número (para probar antes de que salga sola) */
    if (accion === 'enviar') {
      const plantilla = String(b.plantilla || '').trim();
      const telefono = String(b.telefono || '').replace(/\D/g, '');
      const params: string[] = Array.isArray(b.params) ? b.params.map((x: any) => String(x)) : [];
      if (!plantilla) return json({ ok: false, error: 'falta la plantilla' }, 400);
      if (telefono.length < 8) return json({ ok: false, error: 'teléfono inválido' }, 400);

      const to = telefono.length === 8 ? '503' + telefono : telefono;
      const cuerpo: any = {
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: { name: plantilla, language: { code: 'es' } },
      };
      if (params.length) cuerpo.template.components = [{ type: 'body', parameters: params.map(t => ({ type: 'text', text: t })) }];

      const r = await fetch(`${GRAPH}/${PHONE_ID}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${WA_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpo),
      });
      const d = await r.json();
      const wamid = d?.messages?.[0]?.id || null;
      return json({ ok: !!wamid, to, plantilla, wamid, respuesta: wamid ? undefined : d });
    }

    if (accion === 'crear') {
      const nombre = String(b.nombre || '').trim();
      const texto = String(b.texto || '').trim();
      const botones: string[] = Array.isArray(b.botones) ? b.botones.slice(0, 3).map((x: string) => String(x).slice(0, 25)) : [];
      if (!/^[a-z0-9_]{3,512}$/.test(nombre)) return json({ ok: false, error: 'nombre invalido (minúsculas y _)' }, 400);
      if (!texto) return json({ ok: false, error: 'texto vacio' }, 400);

      /* Meta exige un EJEMPLO de cada variable ({{1}}, {{2}}…) al crear la
         plantilla; sin eso la rechaza al instante con INVALID_FORMAT. */
      const nVars = (texto.match(/\{\{\d+\}\}/g) || []).length;
      const muestras: string[] = Array.isArray(b.muestras)
        ? b.muestras.map((x: any) => String(x))
        : (nVars ? Array.from({ length: nVars }, (_, i) => ['María', 'Metrocentro', 'miércoles 10:00'][i] || 'dato') : []);
      const compBody: any = { type: 'BODY', text: texto };
      if (nVars) compBody.example = { body_text: [muestras.slice(0, nVars)] };
      const components: any[] = [compBody];
      if (botones.length) {
        components.push({ type: 'BUTTONS', buttons: botones.map(t => ({ type: 'QUICK_REPLY', text: t })) });
      }
      const r = await fetch(`${GRAPH}/${waba}/message_templates`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${WA_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: nombre,
          language: String(b.idioma || 'es'),
          category: String(b.categoria || 'UTILITY'),
          components,
        }),
      });
      const d = await r.json();
      return json({ ok: r.ok, respuesta: d, enviado: { nombre, texto, botones } }, r.ok ? 200 : 400);
    }

    if (accion === 'descubrir') {
      const urls = [
        `${GRAPH}/me/whatsapp_business_accounts`,
        `${GRAPH}/me/businesses`,
        `${GRAPH}/${PHONE_ID}?fields=verified_name,display_phone_number`,
      ];
      const salida: any[] = [];
      for (const u of urls) {
        const r = await fetch(u, { headers: { Authorization: `Bearer ${WA_TOKEN}` } });
        salida.push({ url: u.replace(`${GRAPH}/`, ''), status: r.status, datos: await r.json().catch(() => ({})) });
      }
      return json({ ok: true, waba, salida });
    }

    return json({ ok: false, error: 'accion desconocida' }, 400);
  } catch (e) {
    return json({ ok: false, error: String(e) }, 500);
  }
});
