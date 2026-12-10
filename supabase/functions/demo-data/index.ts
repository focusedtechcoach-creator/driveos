// DriveOS — demo data for showcasing, and the one-way "Go live" that deletes it.
// Actions:
//   status   (Admin)                      → { demo_mode, went_live_at, counts }
//   seed     (Admin, or the database's own private seed key) → loads the demo school (full size: 9 demo instructors, 5 classrooms)
//   scale    (Admin, or the seed key, demo mode only, once) → grows an already-loaded demo into the full-size school
//   reset    (Developer, confirm: "RESET", demo mode only) → clears the sample school and loads it fresh (stays in demo mode)
//   go_live  (Admin, confirm: "GO LIVE")  → deletes every demo record, file and demo login; demo mode can never be turned back on
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-demo-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const BUCKETS = ["student-docs", "class-docs", "records"];

const DEMO_USERS: Record<string, { name: string; role: string; phone: string; area?: string }> = {
  admin: { name: "Kelly Morgan", role: "office", phone: "(603) 555-0170" },
  sarah: { name: "Sarah Cole", role: "instructor", phone: "(603) 555-0171", area: "Portsmouth / Rye" },
  mike: { name: "Mike Russo", role: "instructor", phone: "(603) 555-0172", area: "Exeter / Stratham" },
  jen: { name: "Jen Alvarez", role: "instructor", phone: "(603) 555-0173", area: "Dover / Durham" },
  ava: { name: "Ava Brooks", role: "student", phone: "(603) 555-0107" },
  dana: { name: "Dana Brooks", role: "parent", phone: "(603) 555-0147" },
  noah: { name: "Noah Evans", role: "student", phone: "(603) 555-0199" },
  laura: { name: "Laura Evans", role: "parent", phone: "(603) 555-0198" },
};
// 0030: the rest of a full-size school (9 demo instructors, 5 classrooms, ~140 students)
const SCALE_USERS: Record<string, { name: string; role: string; phone: string; area?: string }> = {
  lisa: { name: "Lisa Grant", role: "instructor", phone: "(603) 555-0174", area: "Portsmouth / Newington" },
  tony: { name: "Tony Marino", role: "instructor", phone: "(603) 555-0175", area: "Dover / Somersworth" },
  rachel: { name: "Rachel Kim", role: "instructor", phone: "(603) 555-0176", area: "Epping / Raymond" },
  amanda: { name: "Amanda Fox", role: "instructor", phone: "(603) 555-0177", area: "Epping / Fremont / Nottingham" },
  dan: { name: "Dan Pierce", role: "instructor", phone: "(603) 555-0178", area: "North Hampton / Hampton" },
  chris: { name: "Chris Doyle", role: "instructor", phone: "(603) 555-0179", area: "Exeter / Brentwood / Kensington" },
};

async function setting(key: string) {
  const { data } = await admin.from("settings").select("value").eq("key", key).maybeSingle();
  return data?.value;
}
async function caller(req: Request) {
  const token = (req.headers.get("Authorization") || "").replace("Bearer ", "");
  if (!token) return null;
  const { data } = await admin.auth.getUser(token);
  if (!data?.user) return null;
  const { data: p } = await admin.from("profiles").select("*").eq("id", data.user.id).eq("active", true).maybeSingle();
  return p;
}
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
function sampleDoc(title: string, who: string, school: string, i: number) {
  const lines = Array.from({ length: 9 }, (_, k) => `<rect x="70" y="${300 + k * 46}" width="${460 - ((k * 37 + i * 13) % 160)}" height="12" rx="6" fill="#d9dde6"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800">
<rect width="600" height="800" fill="#fbfaf6"/><rect x="24" y="24" width="552" height="752" fill="none" stroke="#c9ccd6" stroke-width="2"/>
<text x="300" y="110" text-anchor="middle" font-family="Georgia, serif" font-size="30" fill="#1f2a44">${esc(title)}</text>
<text x="300" y="160" text-anchor="middle" font-family="Arial, sans-serif" font-size="20" fill="#3b4256">${esc(who)}</text>
<text x="300" y="196" text-anchor="middle" font-family="Arial, sans-serif" font-size="15" fill="#6b7285">${esc(school)}</text>
<line x1="70" y1="240" x2="530" y2="240" stroke="#c9ccd6"/>${lines}
<line x1="70" y1="720" x2="280" y2="720" stroke="#3b4256"/><text x="70" y="742" font-family="Arial" font-size="13" fill="#6b7285">Signature</text>
<text x="300" y="470" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="92" fill="#d23b3b" fill-opacity="0.16" transform="rotate(-28 300 470)">SAMPLE</text>
</svg>`;
}

async function seed() {
  if ((await setting("demo_mode")) !== true) return json({ error: "The app is live. Demo data can't be loaded." }, 409);
  const { count } = await admin.from("students").select("*", { count: "exact", head: true });
  if ((count ?? 0) > 0) return json({ error: "Demo data is already loaded." }, 409);

  const ids = await demoUsers({ ...DEMO_USERS, ...SCALE_USERS });
  const { data: res, error } = await admin.rpc("seed_demo", { p: ids });
  if (error) throw new Error(error.message);
  const { data: big, error: be } = await admin.rpc("seed_demo_scale", { p: ids });
  if (be) throw new Error(be.message);
  const n = await uploadDocs(ids, { Ben: ["contract", "consent"], Jack: ["family_10h"], Ryan: ["family_10h"], Zoe: ["consent"] });

  // a class handout
  const school = String((await setting("school_name")) ?? "Driving School");
  const { data: active } = await admin.from("classes").select("id").eq("status", "active").limit(1).maybeSingle();
  if (active) {
    const path = `${active.id}/${Date.now()}-handout.svg`;
    const { error: ce } = await admin.storage.from("class-docs").upload(path, new Blob([sampleDoc("Chapter 5 worksheet", "Sharing the road", school, 3)], { type: "image/svg+xml" }), { contentType: "image/svg+xml" });
    if (!ce) await admin.from("class_documents").insert({ class_id: active.id, title: "Chapter 5 worksheet", file_path: path, mime: "image/svg+xml", shared_with_students: true, uploaded_by: ids.mike });
  }
  await admin.from("audit_log").insert({ actor: null, table_name: "settings", row_id: "demo_mode", action: "DEMO_LOADED", data: { ...res, ...big } });
  return json({ ok: true, ...res, ...big, documents: n });
}

// 0030: grow a demo that's already loaded into the full-size school (once)
async function scale() {
  if ((await setting("demo_mode")) !== true) return json({ error: "The app is live. Demo data can't be loaded." }, 409);
  const ids = await demoUsers({ ...DEMO_USERS, ...SCALE_USERS });
  const { data: big, error } = await admin.rpc("seed_demo_scale", { p: ids });
  if (error) throw new Error(error.message);
  const n = await uploadDocs(ids, {});
  await admin.from("audit_log").insert({ actor: null, table_name: "settings", row_id: "demo_mode", action: "DEMO_SCALED", data: big });
  return json({ ok: true, ...big, documents: n });
}

// demo logins (random passwords nobody knows — use "Log in as" from Users to see each one)
async function demoUsers(list: Record<string, { name: string; role: string; phone: string; area?: string }>) {
  const ids: Record<string, string> = {};
  for (const [key, u] of Object.entries(list)) {
    const email = u.name.toLowerCase().replace(/\s+/g, ".") + "@example.com";
    const { data: found } = await admin.from("profiles").select("id").ilike("email", email).maybeSingle();
    if (found) { ids[key] = found.id; continue; }
    const { data, error } = await admin.auth.admin.createUser({ email, password: crypto.randomUUID() + "Aa1!", email_confirm: true, user_metadata: { full_name: u.name } });
    if (error) throw new Error(error.message);
    const { error: pe } = await admin.from("profiles").insert({ id: data.user!.id, role: u.role, full_name: u.name, email, phone: u.phone, is_demo: true, area: u.area ?? null });
    if (pe) throw new Error(pe.message);
    ids[key] = data.user!.id;
  }
  return ids;
}

// sample document photos for students who have none yet (some are left missing a few, so the checklists look real)
async function uploadDocs(ids: Record<string, string>, missing: Record<string, string[]>) {
  const school = String((await setting("school_name")) ?? "Driving School");
  const req = ((await setting("required_documents")) as any[]) || [];
  const { data: studs } = await admin.from("students").select("id, first_name, last_name, kind, class_id").order("created_at");
  const { data: have } = await admin.from("student_documents").select("student_id");
  const done = new Set((have || []).map((r: any) => r.student_id));
  const tasks: (() => Promise<unknown>)[] = [];
  let n = 0, i = 0;
  for (const s of (studs || []).filter((x: any) => !done.has(x.id))) {
    i++;
    const miss = missing[s.first_name] || (Object.keys(missing).length ? [] : i % 9 === 0 ? ["family_10h"] : i % 13 === 0 ? ["consent", "contract"] : []);
    const docs = s.kind === "private" ? req.filter((d) => d.key === "birth_cert" || d.key === "contract") : req.filter((d) => !miss.includes(d.key));
    for (const d of docs) {
      const k = n++;
      const path = `${s.id}/${Date.now()}-${k.toString(36)}.svg`;
      tasks.push(async () => {
        const { error: ue } = await admin.storage.from("student-docs").upload(path, new Blob([sampleDoc(d.label, `${s.first_name} ${s.last_name}`, school, k)], { type: "image/svg+xml" }), { contentType: "image/svg+xml" });
        if (!ue) await admin.from("student_documents").insert({ student_id: s.id, doc_key: d.key, label: d.label, file_path: path, mime: "image/svg+xml", uploaded_by: ids.mike });
      });
    }
  }
  for (let a = 0; a < tasks.length; a += 25) await Promise.all(tasks.slice(a, a + 25).map((f) => f()));
  return n;
}

async function removeAllFiles(bucket: string) {
  let removed = 0;
  // folders are one level deep: <student or class id>/<file>
  for (let round = 0; round < 50; round++) {
    const { data: top } = await admin.storage.from(bucket).list("", { limit: 1000 });
    if (!top || !top.length) break;
    let any = false;
    for (const f of top) {
      if (f.id) { await admin.storage.from(bucket).remove([f.name]); removed++; any = true; continue; }
      const { data: inner } = await admin.storage.from(bucket).list(f.name, { limit: 1000 });
      const paths = (inner || []).filter((x) => x.id).map((x) => `${f.name}/${x.name}`);
      if (paths.length) { await admin.storage.from(bucket).remove(paths); removed += paths.length; any = true; }
    }
    if (!any) break;
  }
  return removed;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await req.json().catch(() => ({}));
    const key = req.headers.get("x-demo-key");
    let viaKey = false;
    if (key && (b.action === "seed" || b.action === "scale")) {
      const { data } = await admin.from("demo_control").select("seed_key").eq("id", 1).maybeSingle();
      viaKey = !!data && data.seed_key === key;
    }
    const me = viaKey ? null : await caller(req);
    const isAdmin = viaKey || (me && ["developer", "admin", "office"].includes(me.role) && !me.is_demo);
    if (!isAdmin) return json({ error: "Only an Admin can do this." }, 403);

    if (b.action === "status") {
      const demo = (await setting("demo_mode")) === true;
      const counts: Record<string, number> = {};
      for (const t of ["students", "classes", "lessons", "payments"]) { const { count } = await admin.from(t).select("*", { count: "exact", head: true }); counts[t] = count ?? 0; }
      return json({ demo_mode: demo, went_live_at: await setting("went_live_at"), counts });
    }
    if (b.action === "seed") return await seed();
    if (b.action === "scale") return await scale();

    if (b.action === "reset") {
      if (!me || me.role !== "developer") return json({ error: "Only the Developer can reset demo data." }, 403);
      if (String(b.confirm || "").trim().toUpperCase() !== "RESET") return json({ error: "Type RESET to confirm." }, 400);
      if ((await setting("demo_mode")) !== true) return json({ error: "The app is live — demo data can no longer be reset." }, 409);
      const { data: res, error } = await admin.rpc("demo_reset_purge", { p_by: me.id });
      if (error) throw new Error(error.message);
      let files = 0; for (const bk of BUCKETS) files += await removeAllFiles(bk);
      const out = await seed();
      const loaded = await out.json();
      if (out.status !== 200) return json({ error: "Cleared, but reloading failed: " + (loaded.error || out.status) }, 500);
      return json({ ok: true, cleared: res, files, ...loaded });
    }

    if (b.action === "go_live") {
      if (String(b.confirm || "").trim().toUpperCase() !== "GO LIVE") return json({ error: 'Type GO LIVE to confirm.' }, 400);
      if ((await setting("demo_mode")) !== true) return json({ error: "The app is already live." }, 409);
      const { data: demoUsers } = await admin.from("profiles").select("id").eq("is_demo", true);
      const { data: res, error } = await admin.rpc("go_live_purge");
      if (error) throw new Error(error.message);
      let files = 0; for (const bk of BUCKETS) files += await removeAllFiles(bk);
      for (const u of demoUsers || []) await admin.auth.admin.deleteUser(u.id);
      await admin.from("audit_log").insert({ actor: me?.id || null, table_name: "settings", row_id: "demo_mode", action: "WENT_LIVE_BY", data: { by: me?.full_name, files_deleted: files, demo_logins_deleted: (demoUsers || []).length } });
      return json({ ok: true, ...res, files, logins: (demoUsers || []).length });
    }
    return json({ error: "Unknown action." }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
