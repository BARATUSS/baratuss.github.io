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
