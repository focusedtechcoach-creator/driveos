// DriveOS — user accounts. Roles: developer, admin (teaches + full rights), office (full rights, office view), instructor (Teacher), student, parent.
// Staff accounts are created here; student/parent logins only come from onboarding (invite links) or a student's record.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const URL_ = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const STAFF = ["admin", "office", "instructor"];
const PORTAL = ["student", "parent"];

async function setting(key: string, dflt = "") {
  const { data } = await admin.from("settings").select("value").eq("key", key).maybeSingle();
  const v = data?.value;
  return typeof v === "string" ? v : v == null ? dflt : String(v);
}
async function caller(req: Request) {
  const token = (req.headers.get("Authorization") || "").replace("Bearer ", "");
  if (!token) return null;
  const { data } = await admin.auth.getUser(token);
  if (!data?.user) return null;
  const { data: p } = await admin.from("profiles").select("*").eq("id", data.user.id).eq("active", true).maybeSingle();
  return p;
}
async function findUserByEmail(email: string) {
  const { data: p } = await admin.from("profiles").select("*").ilike("email", email).maybeSingle();
  return p;
}
async function createAuthUser(email: string, password: string, full_name: string) {
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name } });
  if (error) throw new Error(error.message);
  return data.user!;
}
// Nobody can change themselves here, and nobody but a developer can touch a developer account.
function canManage(me: any, t: any) {
  if (!t || t.id === me.id) return false;
  if (me.role === "developer") return true;
  if (me.role === "admin" || me.role === "office") return t.role !== "developer";
  return false;
}
async function log(me: any, target: any, action: string, extra: Record<string, unknown> = {}) {
  await admin.from("audit_log").insert({ actor: me?.id || null, table_name: "users", row_id: target.id, action, data: { by: me?.full_name || "Self sign-up", target: target.full_name, target_role: target.role, ...extra } });
}
async function loadInvite(token: string) {
  if (!token || !/^[0-9a-f-]{36}$/i.test(token)) return null;
  const { data } = await admin.from("invites").select("*").eq("token", token).maybeSingle();
  return data;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await req.json();
    const action = b.action;

    // First login for a brand-new school database only.
    if (action === "bootstrap") {
      const { count } = await admin.from("profiles").select("*", { count: "exact", head: true }).eq("is_demo", false);
      if ((count ?? 0) > 0) return json({ error: "Setup is already complete." }, 403);
      if (!b.email || !b.password || b.password.length < 8) return json({ error: "Email and a password of 8+ characters are required." }, 400);
      const u = await createAuthUser(b.email, b.password, b.full_name || "Developer");
      await admin.from("profiles").insert({ id: u.id, role: "developer", full_name: b.full_name || "Developer", email: b.email });
      return json({ ok: true });
    }

    // ---- login creation from an invite link (no sign-in needed) ----
    if (action === "invite_info") {
      const phone = await setting("school_phone", "the office");
      const inv = await loadInvite(b.token);
      if (!inv) return json({ error: `This link isn't valid. Please call the office at ${phone}.` }, 404);
      if (inv.claimed_at) return json({ error: "This link was already used. Sign in with the email and password you created.", used: true }, 410);
      if (new Date(inv.expires_at) < new Date()) return json({ error: `This link has expired. Please call ${phone} for a new one.` }, 410);
      return json({ full_name: inv.full_name, email: inv.email, relation: inv.relation, student_name: inv.student_name, school_name: await setting("school_name", "Driving School") });
    }
    if (action === "claim_invite") {
      const inv = await loadInvite(b.token);
      if (!inv || inv.claimed_at || new Date(inv.expires_at) < new Date()) return json({ error: "This link can't be used anymore. Please call the office." }, 410);
      if (!PORTAL.includes(inv.relation)) return json({ error: "This link isn't valid." }, 400);
      const email = String(b.email || "").trim().toLowerCase();
      const name = String(b.full_name || inv.full_name || "").trim();
      if (!email || !/^\S+@\S+\.\S+$/.test(email)) return json({ error: "Enter a valid email address." }, 400);
      if (!b.password || b.password.length < 8) return json({ error: "Choose a password with at least 8 characters." }, 400);
      let profileId: string;
      const existing = await findUserByEmail(email);
      if (existing) {
        if (!PORTAL.includes(existing.role)) return json({ error: "That email belongs to a staff account. Use a different email." }, 400);
        const check = createClient(URL_, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false } });
        const { error } = await check.auth.signInWithPassword({ email, password: b.password });
        if (error) return json({ error: "You already have a login with this email. Enter that password to add this student to it.", existing: true }, 400);
        profileId = existing.id;
      } else {
        const u = await createAuthUser(email, b.password, name);
        const { error } = await admin.from("profiles").insert({ id: u.id, role: inv.relation, full_name: name, email, phone: inv.phone || null });
        if (error) throw new Error(error.message);
        profileId = u.id;
      }
      if (inv.student_id) await admin.from("student_users").upsert({ student_id: inv.student_id, profile_id: profileId, relation: inv.relation });
      await admin.from("invites").update({ claimed_at: new Date().toISOString(), profile_id: profileId }).eq("id", inv.id);
      await log(null, { id: profileId, full_name: name, role: inv.relation }, "LOGIN_CREATED", { via: "invite link" });
      return json({ ok: true, email, linked: !!inv.student_id });
    }

    const me = await caller(req);
    if (!me) return json({ error: "Not signed in." }, 401);
    const isAdmin = ["developer", "admin", "office"].includes(me.role);
    const isStaff = isAdmin || me.role === "instructor";
    const target = b.profile_id ? (await admin.from("profiles").select("*").eq("id", b.profile_id).maybeSingle()).data : null;

    if (action === "list_users") {
      if (!isAdmin) return json({ error: "Not allowed." }, 403);
      const { data: profiles } = await admin.from("profiles").select("*").order("full_name");
      const { data: links } = await admin.from("student_users").select("profile_id, relation, students(id, first_name, last_name)");
      const last: Record<string, string | null> = {};
      for (let page = 1; page < 20; page++) {
        const { data } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
        (data?.users || []).forEach((u) => (last[u.id] = u.last_sign_in_at || null));
        if (!data || data.users.length < 1000) break;
      }
      const users = (profiles || []).filter((p) => me.role === "developer" || p.role !== "developer").map((p) => ({
        ...p, last_sign_in_at: last[p.id] || null,
        students: (links || []).filter((l: any) => l.profile_id === p.id).map((l: any) => l.students),
        can_manage: canManage(me, p), can_toggle: canManage(me, p),
      }));
      return json({ users });
    }

    if (action === "impersonate") {
      if (!isAdmin || !canManage(me, target)) return json({ error: "You can't log in as this account." }, 403);
      if (!target.active) return json({ error: "Turn this login on first." }, 400);
      const { data: au } = await admin.auth.admin.getUserById(target.id);
      const email = au?.user?.email;
      if (!email) return json({ error: "This account has no email." }, 400);
      const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
      if (error) throw new Error(error.message);
      await log(me, target, "LOGIN_AS");
      return json({ ok: true, token_hash: data.properties.hashed_token, name: target.full_name });
    }

    if (action === "update_user") {
      if (!canManage(me, target)) return json({ error: "You can't change this account." }, 403);
      const upd: Record<string, unknown> = {};
      if (b.full_name) upd.full_name = b.full_name;
      if (b.phone !== undefined) upd.phone = b.phone || null;
      if (b.role && b.role !== target.role) {
        const ok = (STAFF.includes(b.role) && STAFF.includes(target.role)) || (PORTAL.includes(b.role) && PORTAL.includes(target.role));
        if (!ok) return json({ error: "That role change isn't allowed here." }, 403);
        upd.role = b.role;
      }
      if (b.email && b.email.toLowerCase() !== (target.email || "").toLowerCase()) {
        const { error } = await admin.auth.admin.updateUserById(target.id, { email: b.email, email_confirm: true });
        if (error) throw new Error(error.message);
        upd.email = b.email;
      }
      if (Object.keys(upd).length) { const { error } = await admin.from("profiles").update(upd).eq("id", target.id); if (error) throw new Error(error.message); }
      await log(me, target, "UPDATE_USER", { changes: Object.keys(upd) });
      return json({ ok: true });
    }

    if (action === "create_staff") {
      if (!isAdmin) return json({ error: "Only Admin or Office can add staff accounts." }, 403);
      if (!STAFF.includes(b.role)) return json({ error: "Invalid role." }, 400);
      if (!b.email || !b.password || b.password.length < 8) return json({ error: "Email and a temporary password of 8+ characters are required." }, 400);
      const u = await createAuthUser(b.email, b.password, b.full_name);
      const { error } = await admin.from("profiles").insert({ id: u.id, role: b.role, full_name: b.full_name, email: b.email, phone: b.phone || null });
      if (error) throw new Error(error.message);
      if (b.role === "instructor" || b.role === "admin") {
        await admin.from("instructors").insert({ profile_id: u.id, cert_number: b.cert_number || null, license_active_date: b.license_active_date || null, license_expires: b.license_expires || null, cert_type: b.cert_type || "standard" });
      }
      await admin.from("pay_rates").insert({ profile_id: u.id });
      await log(me, { id: u.id, full_name: b.full_name, role: b.role }, "CREATE_STAFF");
      return json({ ok: true, id: u.id });
    }

    // Teachers create student/parent logins during onboarding; Admin any time.
    if (action === "create_portal") {
      if (!isStaff) return json({ error: "Only teachers and admins can create student or parent logins." }, 403);
      if (!PORTAL.includes(b.relation)) return json({ error: "Invalid login type." }, 400);
      if (!b.student_id || !b.email) return json({ error: "Student and email are required." }, 400);
      let p = await findUserByEmail(b.email);
      if (p && !PORTAL.includes(p.role)) return json({ error: "That email belongs to a staff account." }, 400);
      if (!p) {
        if (!b.password || b.password.length < 8) return json({ error: "A temporary password of 8+ characters is required." }, 400);
        const u = await createAuthUser(b.email, b.password, b.full_name);
        const { data, error } = await admin.from("profiles").insert({ id: u.id, role: b.relation, full_name: b.full_name, email: b.email, phone: b.phone || null }).select().single();
        if (error) throw new Error(error.message);
        p = data;
      }
      const { error } = await admin.from("student_users").upsert({ student_id: b.student_id, profile_id: p.id, relation: b.relation });
      if (error) throw new Error(error.message);
      await log(me, p, "CREATE_PORTAL", { student_id: b.student_id });
      return json({ ok: true, id: p.id, existing: !b.password });
    }

    if (action === "set_active") {
      if (!canManage(me, target)) return json({ error: "You can't change this account." }, 403);
      await admin.from("profiles").update({ active: !!b.active }).eq("id", target.id);
      await admin.auth.admin.updateUserById(target.id, { ban_duration: b.active ? "none" : "876000h" });
      await log(me, target, b.active ? "LOGIN_ON" : "LOGIN_OFF");
      return json({ ok: true });
    }

    if (action === "reset_password") {
      if (!canManage(me, target)) return json({ error: "You can't change this account." }, 403);
      if (!b.password || b.password.length < 8) return json({ error: "Password must be 8+ characters." }, 400);
      await admin.auth.admin.updateUserById(target.id, { password: b.password });
      await log(me, target, "RESET_PASSWORD");
      return json({ ok: true });
    }

    return json({ error: "Unknown action." }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
