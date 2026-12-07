// DriveOS — create a Square payment link for what a student owes (plus the card fee).
// Who can start one: staff, the student's payer (parent, or the student when payer = student), or anyone holding a valid pay/forfeit text link.
// Keys: SQUARE_ACCESS_TOKEN, SQUARE_LOCATION_ID, SQUARE_ENV ("production" or "sandbox"). Entered by the developer in the app (Settings → Square),
// stored encrypted in Supabase Vault and read here with integration_get. Edge Function secrets with the same names still work as a fallback.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

async function setting(key: string, dflt = "") {
  const { data } = await admin.from("settings").select("value").eq("key", key).maybeSingle();
  const v = data?.value;
  return v == null ? dflt : typeof v === "string" ? v : String(v);
}
async function caller(req: Request) {
  const token = (req.headers.get("Authorization") || "").replace("Bearer ", "");
  if (!token) return null;
  const { data } = await admin.auth.getUser(token);
  if (!data?.user) return null;
  const { data: p } = await admin.from("profiles").select("*").eq("id", data.user.id).eq("active", true).maybeSingle();
  return p;
}
async function key(name: string) {
  const { data } = await admin.rpc("integration_get", { p_name: name });
  return (typeof data === "string" && data) || Deno.env.get(name) || "";
}
const money = (n: number) => Math.round(n * 100) / 100;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await req.json();
    const [ACCESS, LOC, ENV] = await Promise.all([key("SQUARE_ACCESS_TOKEN"), key("SQUARE_LOCATION_ID"), key("SQUARE_ENV")]);
    const env = ENV === "production" ? "production" : "sandbox";
    const base = env === "production" ? "https://connect.squareup.com" : "https://connect.squareupsandbox.com";
    // Developer's "Test connection": read-only lookup of the location. Charges nothing.
    if (b.action === "check") {
      const me = await caller(req);
      if (!me || me.role !== "developer") return json({ error: "Developer only." }, 403);
      if (!ACCESS || !LOC) return json({ error: "Enter the access token and location ID first." }, 400);
      const r = await fetch(`${base}/v2/locations/${encodeURIComponent(LOC)}`, { headers: { "Authorization": `Bearer ${ACCESS}`, "Square-Version": "2025-01-23" } });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return json({ error: `Square said ${r.status}: ${j?.errors?.[0]?.detail || "check the token, location ID and environment (sandbox vs production)"}` }, 400);
      return json({ ok: true, env, name: j.location?.name, status: j.location?.status, currency: j.location?.currency });
    }
    if (!ACCESS || !LOC) return json({ error: "Card payments aren't set up yet. Please call the office to pay." }, 503);

    let studentId: string | null = null, me: any = null, label = "Balance";
    if (b.token) {
      if (!/^[0-9a-f-]{36}$/i.test(b.token)) return json({ error: "This link isn't valid." }, 400);
      const { data: a } = await admin.from("action_links").select("*").eq("token", b.token).maybeSingle();
      if (!a || !["pay", "forfeit"].includes(a.kind)) return json({ error: "This link isn't valid." }, 400);
      if (a.kind === "pay" && new Date(a.expires_at) < new Date()) return json({ error: "This link has expired. Please pay in the app." }, 410);
      studentId = a.student_id;
      if (a.kind === "forfeit") label = "Forfeit fee";
    } else {
      me = await caller(req);
      if (!me) return json({ error: "Please sign in." }, 401);
      studentId = b.student_id;
      if (!studentId) return json({ error: "Pick a student." }, 400);
      const staff = ["developer", "admin", "office", "instructor"].includes(me.role);
      if (!staff) {
        const { data: s } = await admin.from("students").select("payer").eq("id", studentId).maybeSingle();
        const { data: link } = await admin.from("student_users").select("relation").eq("student_id", studentId).eq("profile_id", me.id).maybeSingle();
        if (!s || !link || link.relation !== s.payer) return json({ error: "Payments for this student are made by the " + (s?.payer === "student" ? "student" : "parent/guardian") + "." }, 403);
      }
    }

    const { data: s } = await admin.from("students").select("id, first_name, last_name").eq("id", studentId).maybeSingle();
    if (!s) return json({ error: "Student not found." }, 404);
    const { data: dueRaw, error: de } = await admin.rpc("balance_due", { p_student: s.id });
    if (de) throw new Error(de.message);
    const due = money(Number(dueRaw || 0));
    if (due <= 0) return json({ error: "Nothing is due — thank you!" }, 400);
    let amount = b.amount != null ? money(Number(b.amount)) : due;
    if (!(amount > 0)) return json({ error: "Enter an amount." }, 400);
    if (amount > due) amount = due;
    const pct = Number(await setting("card_fee_pct", "3")) || 0;
    const fee = money(amount * pct / 100);
    const total = money(amount + fee);
    const school = await setting("school_name", "Driving School");

    const { data: co, error: ce } = await admin.from("square_checkouts").insert({
      student_id: s.id, amount, fee, description: `${label} — ${s.first_name} ${s.last_name}`, status: "open", created_by: me?.id || null,
    }).select().single();
    if (ce) throw new Error(ce.message);

    let redirect = String(b.return_url || "");
    if (!/^https:\/\//.test(redirect)) redirect = (await setting("app_url", "")) + "#/paid";
    const r = await fetch(`${base}/v2/online-checkout/payment-links`, {
      method: "POST",
      headers: { "Authorization": `Bearer ${ACCESS}`, "Content-Type": "application/json", "Square-Version": "2025-01-23" },
      body: JSON.stringify({
        idempotency_key: co.id,
        quick_pay: { name: `${school}: ${label} for ${s.first_name}` + (fee > 0 ? ` (incl. ${pct}% card fee)` : ""), price_money: { amount: Math.round(total * 100), currency: "USD" }, location_id: LOC },
        checkout_options: { redirect_url: redirect, allow_tipping: false },
        payment_note: `DriveOS checkout ${co.id}`,
      }),
    });
    const j = await r.json();
    if (!r.ok || !j.payment_link) {
      await admin.from("square_checkouts").update({ status: "failed" }).eq("id", co.id);
      console.error("Square error", JSON.stringify(j.errors || j));
      return json({ error: "Card checkout couldn't be opened. Please try again or call the office." }, 502);
    }
    await admin.from("square_checkouts").update({ square_link_id: j.payment_link.id, square_order_id: j.payment_link.order_id, url: j.payment_link.url }).eq("id", co.id);
    return json({ ok: true, url: j.payment_link.url, amount, fee, total });
  } catch (e) {
    console.error(e);
    return json({ error: "Card checkout is unavailable right now." }, 500);
  }
});
