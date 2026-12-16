// ============================================================================
// BARATUSS · _shared/referidos.ts · 30-sep-2026
// Programa de amigas: cuando una clienta usa el código de una amiga, la amiga
// que RECOMENDÓ recibe un cupón de 10% (tope $5, 30 días). Se llama una sola vez
// por pedido (idempotente vía orders.referido_premiado).
// ============================================================================
import { supabase, normalizarTel, generarTokenCorto, enviarTexto } from './verificacion.ts';

const PORCENTAJE = 10;
const TOPE = 5;
const DIAS_VALIDEZ = 30;

export async function premiarReferidor(codigoReferido: string, refPedido: string, nombreAmiga: string) {
  if (!codigoReferido || !refPedido) return;
  try {
    // 1) ¿De quién es el código? La amiga tiene que tener su WhatsApp CONFIRMADO
    //    (regla de la tienda: todo el seguimiento es por WhatsApp).
    const { data: duenio } = await supabase.from('profiles')
      .select('id, name, phone, email, telefono_verificado, verificacion_estado')
      .eq('codigo_referido', codigoReferido.toUpperCase())
      .maybeSingle();
    if (!duenio?.id) return;
    const telAmiga = normalizarTel(String((duenio as any).phone || ''));
    const confirmadoAmiga = !!(duenio as any).telefono_verificado && !!telAmiga;
    if (!confirmadoAmiga) {
      console.log('premio referido: la amiga no tiene WhatsApp confirmado →', duenio.id);
      return;
    }

    // 2) Idempotente: un solo premio por pedido.
    const { data: ya } = await supabase.from('orders')
      .select('id').eq('reference', refPedido).eq('referido_premiado', true).maybeSingle();
    if (ya) return;

    const codigoPremio = 'AMIG' + generarTokenCorto(6);
    const expira = new Date(Date.now() + DIAS_VALIDEZ * 86400000).toISOString();

    const { error: errCup } = await supabase.from('cupones').insert({
      codigo: codigoPremio,
      tipo: 'porcentaje_producto',
      valor: PORCENTAJE,
      tope: TOPE,
      cliente_telefono: telAmiga,
      cliente_email: duenio.email || null,
      user_id: duenio.id,
      expira_en: expira,
      activo: true,
      acumulable: false,
      un_solo_uso: true,
      origen: 'referido',
    });
    if (errCup) { console.log('premio referido: error cupón', errCup.message); return; }

    await supabase.from('orders').update({ referido_premiado: true }).eq('reference', refPedido);

    const texto = '🎉 ¡' + (nombreAmiga ? nombreAmiga + ' ' : '') + 'usó tu código de amiga! 💛\n\n'
      + 'Te regalamos tu *Cupón de amiga*: *10% de descuento*.\n\n'
      + 'Ya está guardado en tu cuenta, en *Mis cupones*. Cuando compres, solo elegís «Cupón de amiga» y se aplica solo.\n\n'
      + '⏰ Vale ' + DIAS_VALIDEZ + ' días · tope $' + TOPE + ' · un solo uso.';
    await enviarTexto(telAmiga, texto, 'PREMIO_REFERIDO');
  } catch (e) {
    console.log('premio referido: excepción', String(e));
  }
}
