/* reparto-api — lectura del reparto con un código corto, sin pedir la contraseña
   de administración en el teléfono. La llave de servicio se queda en el servidor:
   el navegador solo manda el código y recibe los datos que la pantalla de Reparto
   ya sabe pintar (las mismas tablas que lee el panel).

   El código vive en config_operativa.reparto_pin (por defecto 6285). */

import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Usá POST" }, 405);

  let pin = "";
  let cuerpo: Record<string, unknown> = {};
  try {
    cuerpo = await req.json();
    pin = String(cuerpo?.pin ?? "");
  } catch {
    return json({ error: "Falta el código" }, 400);
  }

  const sb = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const { data: cfg } = await sb.from("config_operativa").select("clave,valor");
  const esperado = String(
    (cfg || []).find((c: { clave: string }) => c.clave === "reparto_pin")?.valor || "6285",
  ).trim();

  if (pin.trim() !== esperado) {
    return json({ error: "Código incorrecto" }, 401);
  }

  /* ---- NO SHOW desde el teléfono (cerrar parada), sin sesión ----
     Todo el no-show vive en `pagos-noshow` (registra el intento, deja la
     incidencia «esperando cliente» y le manda el WhatsApp con las opciones).
     Aquí solo se reenvía con la llave de servicio: el teléfono no tiene
     sesión de administración. */
  if (cuerpo?.accion === "noshow" || cuerpo?.accion === "noshow-lote") {
    const fn = Deno.env.get("SUPABASE_URL")!.replace(/\/$/, "") + "/functions/v1/pagos-noshow";
    const cuerpoNs = cuerpo.accion === "noshow"
      ? { accion: "noshow", reference: String(cuerpo.reference || ""), motivo: String(cuerpo.motivo || "") }
      : { accion: "noshow-lote", referencias: cuerpo.referencias || [], motivo: String(cuerpo.motivo || "") };
    const r = await fetch(fn, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
        "apikey": Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      },
      body: JSON.stringify(cuerpoNs),
    });
    const d = await r.json().catch(() => ({ ok: false, error: "respuesta inválida" }));
    return json(d, r.status);
  }

  /* ---- Marcar entregado desde el teléfono, sin sesión ---- */
  if (cuerpo?.accion === "entregar") {
    const ref = String(cuerpo.reference || "").trim();
    if (!ref) return json({ error: "Falta el pedido" }, 400);
    const cobrado = Number(cuerpo.cobrado) || 0;
    const por = String(cuerpo.por || "").trim();
    const sello = new Intl.DateTimeFormat("es-SV", {
      timeZone: "America/El_Salvador",
      day: "numeric",
      month: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(new Date());

    const { error: e1 } = await sb.from("orders").update({
      status: "entregado",
      payment_status: "pagado",
      updated_at: new Date().toISOString(),
    }).eq("reference", ref);
    if (e1) return json({ error: "No se pudo guardar el pedido: " + e1.message }, 500);

    const { data: des } = await sb.from("despachos").select("id,notas").eq("order_reference", ref);
    const linea = "✅ ENTREGADO " + sello + (por ? " · " + por : "") +
      (cobrado > 0 ? " · cobrado $" + cobrado.toFixed(2) : " · sin cobro");
    for (const d of des || []) {
      await sb.from("despachos").update({
        estado_logistico: "entregado",
        updated_at: new Date().toISOString(),
        notas: ((d.notas || "").trim() + "\n" + linea).trim(),
      }).eq("id", d.id);
    }
    return json({ ok: true, lineas: linea });
  }

  /* ---- Eliminar un pedido de prueba desde el teléfono, sin sesión ----
     Borra el rastro y el pedido; la pieza vuelve al stock por el disparador
     liberar_turno_pedido (AFTER DELETE). Solo para pruebas. */
  if (cuerpo?.accion === "eliminar") {
    const ref = String(cuerpo.reference || "").trim();
    if (!ref) return json({ error: "Falta el pedido" }, 400);
    await sb.from("incidencias_entrega").delete().eq("order_reference", ref);
    await sb.from("despachos").delete().eq("order_reference", ref);
    await sb.from("pedido_estado_historial").delete().eq("order_reference", ref);
    const { error } = await sb.from("orders").delete().eq("reference", ref);
    if (error) return json({ error: "No se pudo eliminar: " + error.message }, 500);
    return json({ ok: true });
  }

  const traer = async (tabla: string, sel: string) => {
    const { data, error } = await sb.from(tabla).select(sel).limit(5000);
    if (error) return [];
    return data || [];
  };

  const [inv, ord, inc, cup, ree, des, mov, prov, prof, cfg2, ven, histEst] = await Promise.all([
    traer("inventory", "*"),
    traer("orders", "*"),
    traer("incidencias_entrega", "*"),
    traer("cupones", "*"),
    traer("reembolsos", "*"),
    traer("despachos", "*"),
    traer("inventory_movements", "*"),
    traer("proveedores", "*"),
    traer("profiles", "id,name,email,phone,is_admin,city"),
    traer("config_operativa", "clave,valor"),
    traer("ventas", "*"),
    traer("pedido_estado_historial", "order_reference,status,payment_status,changed_at"),
  ]);

  return json({ ok: true, inv, ord, inc, cup, ree, des, mov, prov, prof, cfg: cfg2, ven, histEst });
});
