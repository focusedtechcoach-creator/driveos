// DriveOS — Square webhook: when a checkout's payment completes, record it in payments (the receipt text goes out from the database trigger).
// Signature key: entered by the developer in the app (Settings → Square), stored encrypted in Vault (Edge Function secret SQUARE_WEBHOOK_SIGNATURE_KEY also works).
// SQUARE_WEBHOOK_URL (optional secret) must match the URL entered in Square; it defaults to this function's own URL.
import { createClient } from "npm:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const ok = (msg = "ok", status = 200) => new Response(msg, { status });

async function validSignature(raw: string, sig: string | null) {
  const { data: vk } = await admin.rpc("integration_get", { p_name: "SQUARE_WEBHOOK_SIGNATURE_KEY" });
  const key = (typeof vk === "string" && vk) || Deno.env.get("SQUARE_WEBHOOK_SIGNATURE_KEY");
  const url = Deno.env.get("SQUARE_WEBHOOK_URL") || `${Deno.env.get("SUPABASE_URL")}/functions/v1/square-webhook`;
  if (!key || !url || !sig) return false;
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(url + raw)));
  const expected = btoa(String.fromCharCode(...mac));
  if (expected.length !== sig.length) return false;
  let diff = 0; for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return ok("method not allowed", 405);
  const raw = await req.text();
  if (!(await validSignature(raw, req.headers.get("x-square-hmacsha256-signature")))) return ok("bad signature", 401);
  try {
    const ev = JSON.parse(raw);
    if (!String(ev.type || "").startsWith("payment.")) return ok();
    const p = ev.data?.object?.payment;
    if (!p || p.status !== "COMPLETED" || !p.order_id) return ok();
    const { data: co } = await admin.from("square_checkouts").select("*").eq("square_order_id", p.order_id).maybeSingle();
    if (!co) return ok("unknown order");
    const { data: dup } = await admin.from("payments").select("id").eq("square_payment_id", p.id).maybeSingle();
    if (dup) return ok("already recorded");
    // Tuition/fees paid = what Square collected minus the card fee portion.
    const collected = Number(p.amount_money?.amount || 0) / 100;
    const fee = Number(co.fee || 0);
    const amount = Math.round((collected - fee) * 100) / 100;
    const { error } = await admin.from("payments").insert({ student_id: co.student_id, amount, fee, method: "square", reference: p.receipt_number || p.id, square_payment_id: p.id, recorded_by: co.created_by });
    if (error && !/duplicate/i.test(error.message)) throw new Error(error.message);
    await admin.from("square_checkouts").update({ status: "paid", paid_at: new Date().toISOString() }).eq("id", co.id);
    return ok();
  } catch (e) {
    console.error(e);
    return ok("error", 500); // Square retries on non-2xx
  }
});
