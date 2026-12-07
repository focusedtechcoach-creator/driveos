// DriveOS — sends queued texts from the outbox through the school's GoHighLevel sub-account.
// Called instantly by a database trigger whenever a text is queued, plus a 15-minute safety-net retry.
// Does nothing until settings.texts_live = true AND secrets GHL_TOKEN + GHL_LOCATION_ID are set.
// Rows are claimed atomically (claim_texts), so overlapping runs can never send the same text twice.
// Demo mode: every text goes to settings.demo_text_to (if set) and nowhere else. Fictional 555-01xx numbers are never texted.
import { createClient } from "npm:@supabase/supabase-js@2";

const GHL = "https://services.leadconnectorhq.com";
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const e164 = (p: string) => { const d = (p || "").replace(/\D/g, ""); return d.length === 10 ? "+1" + d : d.length === 11 && d.startsWith("1") ? "+" + d : null; };

Deno.serve(async (req) => {
  // ?check=1 — read-only connection test: confirms the secrets are set and GHL accepts them. Sends nothing, returns no contact data.
  if (new URL(req.url).searchParams.get("check") === "1") {
    const token = Deno.env.get("GHL_TOKEN"), loc = Deno.env.get("GHL_LOCATION_ID");
    if (!token || !loc) return json({ ok: false, token_set: !!token, location_set: !!loc });
    const r = await fetch(`${GHL}/contacts/?locationId=${encodeURIComponent(loc)}&limit=1`, { headers: { Authorization: `Bearer ${token}`, Version: "2021-07-28", Accept: "application/json" } });
    return json({ ok: r.ok, token_set: true, location_set: true, location_id_ends: loc.slice(-4), ghl_status: r.status, note: r.ok ? "GHL accepted the token" : (await r.text()).slice(0, 160) });
  }
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: st } = await db.from("settings").select("key,value").in("key", ["texts_live", "sms_from_number", "demo_mode", "demo_text_to"]);
  const cfg = Object.fromEntries((st || []).map((r) => [r.key, r.value]));
  const token = Deno.env.get("GHL_TOKEN"), loc = Deno.env.get("GHL_LOCATION_ID");
  if (cfg.texts_live !== true) return json({ ok: true, sent: 0, note: "Texting is off" });
  if (!token || !loc) return json({ ok: false, sent: 0, note: "GHL_TOKEN / GHL_LOCATION_ID secrets not set" });
  const from = typeof cfg.sms_from_number === "string" ? e164(cfg.sms_from_number) : null;
  const demo = cfg.demo_mode === true;
  const demoTo = demo && typeof cfg.demo_text_to === "string" ? e164(cfg.demo_text_to) : null;
  const h = { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" };

  const { data: rows, error } = await db.rpc("claim_texts", { p_limit: 25 });
  if (error) return json({ ok: false, error: error.message }, 500);
  let sent = 0;
  for (const r of rows || []) {
    try {
      if (r.lesson_id && String(r.kind || "").startsWith("remind")) {
        const { data: l } = await db.from("lessons").select("status,starts_at").eq("id", r.lesson_id).maybeSingle();
        if (!l || l.status !== "scheduled" || new Date(l.starts_at) < new Date()) { await db.from("outbox").update({ status: "skipped" }).eq("id", r.id); continue; }
      }
      let phone = e164(r.to_address);
      if (!phone) throw new Error("Bad phone number");
      if (demo) {
        if (!demoTo) { await db.from("outbox").update({ status: "skipped", error: "Demo mode — no demo phone set, not sent" }).eq("id", r.id); continue; }
        phone = demoTo;
      } else if (/^\+1\d{3}55501\d{2}$/.test(phone)) { await db.from("outbox").update({ status: "skipped", error: "Fictional 555-01xx number" }).eq("id", r.id); continue; }
      const up = await fetch(`${GHL}/contacts/upsert`, { method: "POST", headers: { ...h, Version: "2021-07-28" }, body: JSON.stringify({ locationId: loc, phone, tags: ["DriveOS app"] }) });
      const uj = await up.json();
      const c = uj?.contact; if (!c?.id) throw new Error("Contact upsert failed: " + (uj?.message || up.status));
      if (c.dnd === true || c.dndSettings?.SMS?.status === "active") { await db.from("outbox").update({ status: "skipped", error: "Contact opted out (STOP / DND)" }).eq("id", r.id); continue; }
      const body: Record<string, unknown> = { type: "SMS", contactId: c.id, message: r.body };
      if (from) body.fromNumber = from;
      const sm = await fetch(`${GHL}/conversations/messages`, { method: "POST", headers: { ...h, Version: "2021-04-15" }, body: JSON.stringify(body) });
      if (!sm.ok) { const t = await sm.text(); throw new Error(`Send failed ${sm.status}: ${t.slice(0, 200)}`); }
      await db.from("outbox").update({ status: "sent", sent_at: new Date().toISOString(), error: null }).eq("id", r.id); sent++;
    } catch (e) {
      await db.from("outbox").update({ status: "failed", error: String((e as Error).message || e).slice(0, 300) }).eq("id", r.id);
    }
  }
  return json({ ok: true, sent });
});
