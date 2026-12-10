// DriveOS — Web Push notifications for Team messages.
// Called by the database trigger on team_messages (body: { message_id }). Also: POST ?init=1 makes sure the
// server's VAPID key pair exists and returns the public key (the app needs it to turn notifications on).
// The key pair is generated here, on first use, and stored in push_keys (service-role only). It is never printed.
// Each message is pushed once: pushed_at is claimed atomically, and only messages under 5 minutes old are sent.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const b64u = (buf: Uint8Array) => btoa(String.fromCharCode(...buf)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

// deno-lint-ignore no-explicit-any
async function keys(db: any): Promise<{ publicKey: string; privateKey: string }> {
  const { data } = await db.from("push_keys").select("public_key, private_jwk").eq("id", 1).maybeSingle();
  if (data) return { publicKey: data.public_key, privateKey: data.private_jwk.d };
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
  const pub = new Uint8Array([4, ...unb64u(jwk.x!), ...unb64u(jwk.y!)]);
  const publicKey = b64u(pub);
  const { error } = await db.from("push_keys").insert({ id: 1, public_key: publicKey, private_jwk: jwk });
  if (error) { // another call created it first — use theirs
    const { data: d2 } = await db.from("push_keys").select("public_key, private_jwk").eq("id", 1).single();
    await db.from("settings").upsert({ key: "vapid_public_key", value: d2.public_key });
    return { publicKey: d2.public_key, privateKey: d2.private_jwk.d };
  }
  await db.from("settings").upsert({ key: "vapid_public_key", value: publicKey });
  return { publicKey, privateKey: jwk.d! };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const k = await keys(db);
  if (new URL(req.url).searchParams.get("init") === "1") return json({ ok: true, publicKey: k.publicKey });

  const { message_id } = await req.json().catch(() => ({}));
  if (!message_id) return json({ ok: false, note: "message_id required" }, 400);
  const since = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const { data: msg } = await db.from("team_messages").update({ pushed_at: new Date().toISOString() })
    .eq("id", message_id).is("pushed_at", null).gte("created_at", since).select("id, sender_id, body").maybeSingle();
  if (!msg) return json({ ok: true, sent: 0, note: "Already sent, too old, or not found" });

  const { data: sender } = await db.from("profiles").select("full_name").eq("id", msg.sender_id).maybeSingle();
  const { data: staff } = await db.from("profiles").select("id").in("role", ["developer", "admin", "office", "instructor"]).eq("active", true).neq("id", msg.sender_id);
  const ids = (staff || []).map((p: { id: string }) => p.id);
  if (!ids.length) return json({ ok: true, sent: 0 });
  const { data: subs } = await db.from("push_subscriptions").select("id, endpoint, p256dh, auth").in("profile_id", ids);
  const { data: st } = await db.from("settings").select("value").eq("key", "school_name").maybeSingle();

  webpush.setVapidDetails("mailto:josh@focusedtechos.com", k.publicKey, k.privateKey);
  const body = msg.body.length > 180 ? msg.body.slice(0, 177) + "…" : msg.body;
  const payload = JSON.stringify({ title: `Team message · ${sender?.full_name || "Staff"}`, body, tag: "team", url: "/app#/team", school: st?.value || "" });
  let sent = 0, removed = 0;
  await Promise.all((subs || []).map(async (s: { id: string; endpoint: string; p256dh: string; auth: string }) => {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400, urgency: "high" }); sent++; }
    catch (e) { const code = (e as { statusCode?: number }).statusCode; if (code === 404 || code === 410) { await db.from("push_subscriptions").delete().eq("id", s.id); removed++; } }
  }));
  return json({ ok: true, sent, removed });
});
