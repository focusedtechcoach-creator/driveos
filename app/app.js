/* DriveOS — driving school management app (Supabase + vanilla JS). One codebase, one Supabase project per school. */
(() => {
const CFG = window.APP_CONFIG;
// Password-reset links land here as #access_token=…&type=recovery (or #error=… if expired). Read it before the client clears the URL.
const AUTH_HASH = new URLSearchParams(location.hash.replace(/^#/, '').includes('=') ? location.hash.slice(1) : '');
let RECOVERY = AUTH_HASH.get('type') === 'recovery';
// Preferred reset link (email template): app.html?reset=<token_hash>. The code is only redeemed by this page's script,
// so email scanners that pre-open links can't use it up, and it works on any device or browser.
let RESET_HASH = new URLSearchParams(location.search).get('reset');
const AUTH_ERR = AUTH_HASH.get('error_code') || AUTH_HASH.get('error') ? (AUTH_HASH.get('error_code') === 'otp_expired' ? 'That reset link has expired or was already used. Request a new one below.' : (AUTH_HASH.get('error_description') || 'That link didn\'t work.').replace(/\+/g, ' ')) : '';
const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey);
const TZ = CFG.timezone;
const $app = document.getElementById('app');
const S = { profile: null, staff: [], staffMap: {}, settings: {}, locations: [], vehicles: [], myStudents: [], curStudent: null, counts: {} };
// School branding comes from the settings table, so the same code runs any school.
const SN = () => S.settings.school_name || 'Driving School';
const SP = () => S.settings.school_phone || '';
const tel = (p) => String(p || '').replace(/[^\d+]/g, '');
const slug = (x) => String(x || 'school').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const stripPrefix = (n) => { const px = S.settings.staff_prefix; return px ? String(n || '').replace(new RegExp('^' + String(px).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s+'), '') : String(n || ''); };
async function loadBrand() {
  if (S.brandLoaded) return; S.brandLoaded = true;
  try { const { data } = await sb.rpc('public_brand'); if (data) Object.assign(S.settings, data); } catch (e) {}
  document.title = SN();
}

/* ---------------- utils ---------------- */
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ROLE_LABEL = { developer:'Developer', admin:'Admin', office:'Office', instructor:'Teacher', student:'Student', parent:'Parent' };
const isMgr = () => ['developer','admin','office'].includes(S.profile?.role);   // full rights
const isAdmin = () => ['developer','admin','office'].includes(S.profile?.role);
const isStaff = () => ['developer','admin','office','instructor'].includes(S.profile?.role);
const isInstr = () => S.profile?.role === 'instructor';
// Teachers and Admins (who also teach) get the teacher view; Office and Developer get the office view.
// a teacher: instructors, admins, and a developer who also teaches (profiles.teaches)
const teaches = (p) => !!p && (['instructor','admin'].includes(p.role) || (p.role === 'developer' && p.teaches === true));
const teacherView = () => teaches(S.profile);
const canRequest = () => ((S.rel||{})[S.curStudent?.id] || S.profile?.role) === 'student';
const initials = (n) => (n||'?').split(/\s+/).map(x=>x[0]).slice(0,2).join('').toUpperCase();
const sname = (s) => s ? `${s.first_name} ${s.last_name}` : '—';
const staffName = (id) => S.staffMap[id]?.full_name || '—';
const fmtD = (d) => d ? new Date((d.length===10? d+'T12:00:00' : d)).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:TZ}) : '—';
const fmtDs = (d) => d ? new Date((d.length===10? d+'T12:00:00' : d)).toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',timeZone:TZ}) : '—';
const fmtT = (d) => d ? new Date(d).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:TZ}) : '';
const fmtTime = (t) => { if(!t) return ''; const [h,m]=t.split(':').map(Number); const ap=h>=12?'PM':'AM'; return `${((h+11)%12)+1}:${String(m).padStart(2,'0')} ${ap}`; };
const fmtDT = (d) => d ? `${fmtDs(d)} · ${fmtT(d)}` : '—';
const hrs = (min) => { min = Math.round(min||0); const h = Math.floor(min/60), m = min%60; return m ? `${h}h ${m}m` : `${h}h`; };
const money = (n) => '$' + Number(n||0).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const localDate = (d=new Date()) => new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
const toISO = (date, time) => new Date(`${date}T${time.length===5? time+':00' : time}`).toISOString();
const addDays = (dateStr, n) => { const d = new Date(dateStr+'T12:00:00'); d.setDate(d.getDate()+n); return d.toISOString().slice(0,10); };
const daysUntil = (dateStr) => Math.round((new Date(dateStr+'T12:00:00') - new Date(localDate()+'T12:00:00'))/86400000);
const mondayOf = (dateStr) => { const d = new Date(dateStr+'T12:00:00'); const wd = (d.getDay()+6)%7; d.setDate(d.getDate()-wd); return d.toISOString().slice(0,10); };
const durMin = (a,b) => (new Date(b)-new Date(a))/60000;
const sessMin = (s) => { const [ah,am]=s.start_time.split(':').map(Number), [bh,bm]=s.end_time.split(':').map(Number); return (bh*60+bm)-(ah*60+am); };
const pct = (v, of) => Math.max(0, Math.min(100, Math.round((v||0)/of*100)));
const bar = (v, of) => `<div class="bar ${v>=of?'done':''}"><i style="width:${pct(v,of)}%"></i></div>`;
function toast(msg, bad){ const t=document.createElement('div'); t.className='toast'+(bad?' bad':''); t.textContent=msg; document.getElementById('toast-root').appendChild(t); setTimeout(()=>t.remove(), bad?6000:2600); }
const must = (r) => { if (r.error) throw new Error(r.error.message); return r.data; };
const friendly = (e) => String(e?.message||e).replace(/^.*?ERROR:\s*/,'').replace(/^(FORFEIT_DUE|RETENTION|LOCKED|DOCS_MISSING):\s*/,'');

const ICON = {
  card:'<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
  archive:'<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4"/>',
  lock:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  file:'<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M9 13h6M9 17h4"/>',
  camera:'<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/>',
  home:'<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', cal:'<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 10h18"/>',
  inbox:'<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  book:'<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5V21h16"/>',
  users:'<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  chat:'<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  pin:'<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  car:'<path d="M5 17h14M5 17a2 2 0 1 1-4 0v-5l2-6h18l2 6v5a2 2 0 1 1-4 0"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>',
  badge:'<circle cx="12" cy="8" r="6"/><path d="M15.5 13.5L17 22l-5-3-5 3 1.5-8.5"/>',
  dollar:'<path d="M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  gear:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  pen:'<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  plus:'<path d="M12 5v14M5 12h14"/>', search:'<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  more:'<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  out:'<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>', x:'<path d="M18 6L6 18M6 6l12 12"/>',
  send:'<path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/>', card:'<rect x="1" y="4" width="22" height="16" rx="2"/><path d="M1 10h22"/>',
  left:'<path d="M15 18l-6-6 6-6"/>', right:'<path d="M9 18l6-6-6-6"/>'
};
const ic = (n) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[n]||''}</svg>`;

/* ---------------- modal ---------------- */
function modal({ title, body, submit='Save', wide=false, onSubmit, onOpen, danger }) {
  const root = document.getElementById('modal-root');
  root.innerHTML = `<div class="ov"><form class="modal ${wide?'wide':''}" novalidate>
    <div class="mh"><h3>${esc(title)}</h3><span class="sp"></span><button type="button" class="btn g sm" data-x>${ic('x')}</button></div>
    <div class="mb">${body}<div class="err" data-err></div></div>
    ${onSubmit ? `<div class="mf"><button type="button" class="btn" data-x>Cancel</button><button class="btn ${danger?'d':'p'}" type="submit">${esc(submit)}</button></div>` : ''}
  </form></div>`;
  const form = root.querySelector('form');
  // Unsaved-changes guard: any typing or change in a form with a Save button asks before closing.
  let dirty = false; const markDirty = (e) => { const t = e.target; if (e.isTrusted && t && t.type !== 'file' && !t.hasAttribute('data-nd')) dirty = true; };
  form.addEventListener('input', markDirty); form.addEventListener('change', markDirty);
  const onKey = (e) => { if (e.key === 'Escape' && document.body.contains(form)) tryClose(); };
  const close = () => { root.innerHTML = ''; document.removeEventListener('keydown', onKey); };
  const tryClose = () => { if (dirty && onSubmit && !confirm('Leave without saving?\n\nWhat you entered will not be saved.')) return; close(); };
  document.addEventListener('keydown', onKey);
  root.querySelectorAll('[data-x]').forEach(b => b.onclick = tryClose);
  root.querySelector('.ov').addEventListener('mousedown', e => { if (e.target.classList.contains('ov')) tryClose(); });
  form.onsubmit = async (e) => {
    e.preventDefault(); const btn = form.querySelector('[type=submit]'); btn.disabled = true; form.querySelector('[data-err]').textContent = '';
    try { const fd = Object.fromEntries(new FormData(form)); form.querySelectorAll('input[type=checkbox]').forEach(c => { if (c.name) fd[c.name] = c.checked; });
      const r = await onSubmit(fd, form); if (r !== false) close(); }
    catch (err) { form.querySelector('[data-err]').textContent = friendly(err); }
    finally { btn.disabled = false; }
  };
  onOpen && onOpen(form, close);
  return { form, close };
}
const inp = (name, label, val='', type='text', extra='') => `<label class="f"><span>${label}</span><input class="i" name="${name}" type="${type}" value="${esc(val)}" ${extra}></label>`;
const sel = (name, label, opts, val='', extra='') => `<label class="f"><span>${label}</span><select class="i" name="${name}" ${extra}>${opts.map(o => { const [v,t] = Array.isArray(o)?o:[o,o]; return `<option value="${esc(v)}" ${String(v)===String(val??'')?'selected':''}>${esc(t)}</option>`; }).join('')}</select></label>`;
const txt = (name, label, val='', extra='') => `<label class="f"><span>${label}</span><textarea class="i" name="${name}" ${extra}>${esc(val)}</textarea></label>`;
const chk = (name, label, on) => `<label class="chk"><input type="checkbox" name="${name}" ${on?'checked':''}> ${label}</label>`;

// Square: the server works out what's owed, adds the card fee and returns a secure Square checkout page.
async function squareCheckout(body) {
  const { data: { session } } = await sb.auth.getSession();
  const r = await fetch(`${CFG.supabaseUrl}/functions/v1/square-checkout`, { method:'POST',
    headers: { 'Content-Type':'application/json', apikey: CFG.supabaseKey, Authorization: 'Bearer ' + (session?.access_token || CFG.supabaseKey) },
    body: JSON.stringify({ ...body, return_url: location.origin + location.pathname.replace(/[^/]*$/, '') + 'app.html#/paid' }) });
  const j = await r.json().catch(() => ({ error:'Checkout is unavailable right now.' })); if (!r.ok || j.error) throw new Error(j.error || 'Checkout is unavailable right now.'); return j;
}
async function callEdge(name, body) {
  const { data: { session } } = await sb.auth.getSession();
  const r = await fetch(`${CFG.supabaseUrl}/functions/v1/${name}`, { method:'POST',
    headers: { 'Content-Type':'application/json', apikey: CFG.supabaseKey, Authorization: 'Bearer ' + (session?.access_token || CFG.supabaseKey) }, body: JSON.stringify(body) });
  const j = await r.json().catch(()=>({error:'Request failed'})); if (!r.ok || j.error) throw new Error(j.error || 'Request failed'); return j;
}
async function callFn(body) {
  const { data: { session } } = await sb.auth.getSession();
  const r = await fetch(`${CFG.supabaseUrl}/functions/v1/manage-users`, { method:'POST',
    headers: { 'Content-Type':'application/json', apikey: CFG.supabaseKey, Authorization: 'Bearer ' + (session?.access_token || CFG.supabaseKey) },
    body: JSON.stringify(body) });
  const j = await r.json().catch(()=>({error:'Request failed'})); if (!r.ok || j.error) throw new Error(j.error || 'Request failed'); return j;
}

/* ---------------- log in as (master key) ---------------- */
const IMP = () => { try { return JSON.parse(sessionStorage.getItem('dos_return') || 'null'); } catch (e) { return null; } };
async function loginAs(pid, name) {
  if (!confirm(`Log in as ${name}? You'll see the app exactly as they do. This is recorded.`)) return;
  try {
    const { data: { session } } = await sb.auth.getSession();
    const r = await callFn({ action:'impersonate', profile_id: pid });
    const prev = IMP();
    sessionStorage.setItem('dos_return', JSON.stringify(prev || { access_token: session.access_token, refresh_token: session.refresh_token, name: S.profile.full_name }));
    const { error } = await sb.auth.verifyOtp({ token_hash: r.token_hash, type: 'magiclink' });
    if (error) { if (!prev) sessionStorage.removeItem('dos_return'); throw error; }
    location.hash = ''; S.counts = {}; await start(); toast(`Now viewing as ${r.name}`);
  } catch (e) { toast(friendly(e), true); }
}
async function returnToMe() {
  const r = IMP(); if (!r) return;
  const { error } = await sb.auth.setSession({ access_token: r.access_token, refresh_token: r.refresh_token });
  sessionStorage.removeItem('dos_return');
  if (error) { toast('Please sign in again.', true); await sb.auth.signOut({ scope:'local' }); return; }
  location.hash = '#/settings/users'; S.counts = {}; await start(); toast('Back to your account');
}
function changePassword() {
  modal({ title:'Change your password', submit:'Save new password', body:`<p class="small">Signed in as <b id="cpe"></b>. Use at least 8 characters.</p>
    ${inp('p1','New password','', 'password','required autocomplete="new-password" minlength="8"')}${inp('p2','Type it again','', 'password','required autocomplete="new-password"')}`,
    onOpen: async (f) => { try { const { data } = await sb.auth.getUser(); f.querySelector('#cpe').textContent = data?.user?.email || ''; } catch (e) {} },
    onSubmit: async (d) => { if ((d.p1||'').length < 8) throw new Error('Use at least 8 characters.'); if (d.p1 !== d.p2) throw new Error('The two passwords don\'t match.');
      const { error } = await sb.auth.updateUser({ password: d.p1 }); if (error) throw error; toast('Password changed'); } });
}
function signOutOrReturn() { if (IMP()) return returnToMe(); sb.auth.signOut({ scope:'local' }); }

/* Sign-in background: looping video of the Portsmouth waterfront (media/). Phones get a portrait cut; reduced-motion users get the still. */
const loginScene = () => {
  const phone = matchMedia('(max-width: 700px) and (orientation: portrait)').matches;
  const still = phone ? 'media/login-m.jpg' : 'media/login.jpg';
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  return `<div class="scene" aria-hidden="true" style="background-image:url('${still}')">${calm ? '' : `<video autoplay muted loop playsinline preload="auto" poster="${still}" disablepictureinpicture><source src="${phone ? 'media/login-m.mp4?v=2' : 'media/login.mp4?v=2'}" type="video/mp4"></video>`}<div class="tint"></div></div>`;
};
const loginShell = (inner, foot = '') => `<div class="login">${loginScene()}<div class="box"><div class="logoplate"><img src="logo.png" alt="${esc(SN())}"></div>${inner}${foot ? `<div class="foot">${foot}</div>` : ''}</div></div>`;
const officeLine = () => `Need help? Call the ${esc(SN())} office${SP() ? ` at <a href="tel:${tel(SP())}">${esc(SP())}</a>` : ''}.`;

/* ---------------- auth ---------------- */
async function renderLogin(msg = '') {
  if (RECOVERY) return renderNewPassword();
  let boot = false; try { boot = must(await sb.rpc('needs_bootstrap')); } catch(e) {}
  $app.innerHTML = loginShell(`<div class="card"><form id="lf">
      <h2>${boot ? 'Set up the first account' : 'Sign in'}</h2>
      ${boot ? '<p>This creates the Developer account. It only appears once.</p>' : ''}
      ${msg || AUTH_ERR ? `<div class="note sm"><div>${esc(msg || AUTH_ERR)}</div></div>` : ''}
      ${boot ? inp('full_name','Your name','', 'text','required') : ''}
      ${inp('email','Email','', 'email','required autocomplete="username"')}
      ${inp('password','Password','', 'password','required autocomplete="'+(boot?'new-password':'current-password')+'"')}
      ${boot ? '' : '<div class="forgot"><a href="#" id="fpw">Forgot password?</a></div>'}
      <button class="btn p" style="width:100%;justify-content:center;padding:10px" type="submit">${boot?'Create Developer account':'Sign in'}</button>
      <div class="err" id="lerr"></div>
    </form></div>`, officeLine());
  const fpw = document.getElementById('fpw');
  if (fpw) fpw.onclick = (e) => { e.preventDefault(); renderForgot(document.querySelector('[name=email]').value); };
  document.getElementById('lf').onsubmit = async (e) => {
    e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target)); const err = document.getElementById('lerr'); err.textContent='';
    try {
      if (boot) await callFn({ action:'bootstrap', ...fd });
      const { error } = await sb.auth.signInWithPassword({ email: fd.email, password: fd.password });
      if (error) throw error; start();
    } catch (x) { err.textContent = friendly(x); }
  };
}

// Step 1 of a reset: Supabase emails a one-time link that comes back to this page.
function renderForgot(email = '') {
  $app.innerHTML = loginShell(`<div class="card"><form id="ff">
      <h2>Reset your password</h2>
      <p>Enter the email you sign in with. We'll email you a link to choose a new password.</p>
      ${inp('email','Email', email, 'email','required autocomplete="username"')}
      <button class="btn p" style="width:100%;justify-content:center;padding:10px" type="submit">Email me a reset link</button>
      <div class="err" id="ferr"></div>
      <div class="forgot c"><a href="#" id="back">Back to sign in</a></div>
    </form></div>`, officeLine());
  document.getElementById('back').onclick = (e) => { e.preventDefault(); renderLogin(); };
  document.getElementById('ff').onsubmit = async (e) => {
    e.preventDefault(); const em = String(new FormData(e.target).get('email') || '').trim(); const btn = e.target.querySelector('button[type=submit]'); const err = document.getElementById('ferr'); err.textContent = '';
    btn.disabled = true; btn.textContent = 'Sending…';
    try {
      const { error } = await sb.auth.resetPasswordForEmail(em, { redirectTo: `${location.origin}/app.html` });
      if (error) throw error;
      e.target.innerHTML = `<h2>Check your email</h2><p>If <b>${esc(em)}</b> has a login, a reset link is on its way. It works once and expires in 1 hour. Check your spam folder if you don't see it in a few minutes.</p>
        <button type="button" class="btn" style="width:100%;justify-content:center" id="back2">Back to sign in</button>`;
      document.getElementById('back2').onclick = () => renderLogin();
    } catch (x) {
      btn.disabled = false; btn.textContent = 'Email me a reset link';
      err.textContent = /rate|too many|seconds/i.test(x.message || '') ? 'Too many reset emails were sent just now. Wait a few minutes and try again.' : friendly(x);
    }
  };
}

// Step 2: the emailed link signs the person in for this one purpose; they choose a new password here.
async function renderNewPassword() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { RECOVERY = false; return renderLogin('That reset link has expired or was already used. Request a new one below.'); }
  $app.innerHTML = loginShell(`<div class="card"><form id="nf">
      <h2>Choose a new password</h2>
      <p>For <b>${esc(session.user.email || '')}</b>. Use at least 8 characters.</p>
      ${inp('p1','New password','', 'password','required autocomplete="new-password" minlength="8"')}
      ${inp('p2','Type it again','', 'password','required autocomplete="new-password"')}
      <button class="btn p" style="width:100%;justify-content:center;padding:10px" type="submit">Save and sign in</button>
      <div class="err" id="nerr"></div>
    </form></div>`, officeLine());
  document.getElementById('nf').onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); const err = document.getElementById('nerr'); err.textContent = '';
    if ((d.p1||'').length < 8) return err.textContent = 'Use at least 8 characters.';
    if (d.p1 !== d.p2) return err.textContent = 'The two passwords don\'t match.';
    try { const { error } = await sb.auth.updateUser({ password: d.p1 }); if (error) throw error;
      RECOVERY = false; history.replaceState(null, '', location.pathname + '#/'); toast('Password saved — you\'re signed in'); start();
    } catch (x) { err.textContent = friendly(x); }
  };
}

async function renderJoin(token) {
  $app.innerHTML = `<div class="login">${loginScene()}<div class="box"><div class="logoplate"><img src="logo.png" alt="${esc(SN())}"></div><div class="card" id="jc"><div class="empty">Checking your link…</div></div>
    <div class="foot">Already have a login? <a href="app.html">Sign in</a></div></div></div>`;
  const jc = document.getElementById('jc');
  let info; try { info = await callFn({ action:'invite_info', token }); } catch (e) { jc.innerHTML = `<h2>Link not available</h2><p>${esc(friendly(e))}</p><a class="btn p" href="app.html">Go to sign in</a>`; return; }
  const what = { parent:`Parent / guardian login for <b>${esc(info.student_name)}</b> (payments)`, student:'Your student login' }[info.relation];
  jc.innerHTML = `<form id="jf"><h2>Create your ${esc(SN())} login</h2><p>${what}. You'll use it to follow hours, see drive times and message your instructor.</p>
    ${inp('full_name','Your name', info.full_name||'', 'text','required')}${inp('email','Email (this is your username)', info.email||'', 'email','required autocomplete="username"')}
    ${inp('password','Choose a password (8+ characters)','', 'password','required minlength="8" autocomplete="new-password"')}${inp('password2','Confirm password','', 'password','required autocomplete="new-password"')}
    <button class="btn p" style="width:100%;justify-content:center;padding:10px" type="submit">Create my login</button><div class="err" id="jerr"></div></form>`;
  document.getElementById('jf').onsubmit = async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); const err = document.getElementById('jerr'); err.textContent = '';
    if (d.password !== d.password2) { err.textContent = 'Passwords don\'t match.'; return; }
    const btn = e.target.querySelector('button'); btn.disabled = true;
    try { const r = await callFn({ action:'claim_invite', token, full_name:d.full_name, email:d.email, password:d.password });
      const { error } = await sb.auth.signInWithPassword({ email: r.email, password: d.password }); if (error) throw error;
      history.replaceState(null, '', 'app.html'); await start(); toast(r.linked ? `Welcome to ${SN()}! Your login is ready.` : 'Your login is ready — the office will connect it to your class shortly.');
    } catch (x) { err.textContent = friendly(x); btn.disabled = false; } };
}


/* ---------- Opening-day student form (no login): QR code or texted link → one question per screen ---------- */
/* ---- hand signature pad: sign with a finger (phone/tablet) or mouse; saved as a PNG ---- */
const sigPadHtml = (id) => `<div class="sigpad"><div class="sigpad-top"><span>Sign here with your finger</span><button type="button" class="btn sm g" data-sig-clear="${id}">Clear</button></div><canvas id="${id}"></canvas><div class="sigpad-line">✕</div></div>`;
function bindSigPad(root, id, onChange, initial) {
  const cv = root.querySelector('#' + id); if (!cv) return; const g = cv.getContext('2d'); let drawing = false, strokes = initial ? 1 : 0, last = null;
  const size = () => { const r = cv.getBoundingClientRect(), k = window.devicePixelRatio || 1; cv.width = Math.round(r.width * k); cv.height = Math.round(r.height * k); g.setTransform(k, 0, 0, k, 0, 0);
    g.lineWidth = 2.6; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#0b1f4d';
    if (initial) { const im = new Image(); im.onload = () => g.drawImage(im, 0, 0, r.width, r.height); im.src = initial; } };
  size();
  const pt = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  cv.addEventListener('pointerdown', (e) => { e.preventDefault(); cv.setPointerCapture(e.pointerId); drawing = true; last = pt(e); g.beginPath(); g.arc(last.x, last.y, 1.2, 0, 7); g.fillStyle = '#0b1f4d'; g.fill(); });
  cv.addEventListener('pointermove', (e) => { if (!drawing) return; e.preventDefault(); const p = pt(e); g.beginPath(); g.moveTo(last.x, last.y); g.lineTo(p.x, p.y); g.stroke(); last = p; });
  const end = () => { if (!drawing) return; drawing = false; strokes++; onChange && onChange(strokes >= 1 ? cv.toDataURL('image/png') : ''); };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end); cv.addEventListener('pointerleave', end);
  cv.style.touchAction = 'none';
  const clr = root.querySelector(`[data-sig-clear="${id}"]`); if (clr) clr.onclick = () => { g.clearRect(0, 0, cv.width, cv.height); strokes = 0; initial = null; onChange && onChange(''); };
}
async function renderIntake(token) {
  $app.innerHTML = `<div class="ik"><div class="ik-top"><img src="logo.png" alt="${esc(SN())}"></div><div class="ik-card" id="ik"><div class="empty">Loading your class…</div></div></div>`;
  const box = document.getElementById('ik');
  let info; try { info = must(await sb.rpc('intake_info', { p_token: token })); } catch (e) { box.innerHTML = `<h2>Form not available</h2><p>${esc(friendly(e))}</p>`; return; }
  if (!info.open) { box.innerHTML = `<h2>This form is closed</h2><p>The form for class ${esc(info.class_code)} isn't open right now. Please see your instructor.</p>`; return; }
  const KEY = 'intake:' + token; let A = {}; try { A = JSON.parse(sessionStorage.getItem(KEY) || '{}'); } catch (e) {}
  const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(A)); } catch (e) {} };
  const digits = (v) => String(v || '').replace(/\D/g, '');
  const fmtPhone = (v) => { const d = digits(v).replace(/^1(?=\d{10}$)/, ''); return d.length === 10 ? `(${d.slice(0,3)}) ${d.slice(3,6)}-${d.slice(6)}` : v; };
  const tidy = (v) => { v = String(v || '').trim().replace(/\s+/g, ' '); return v && (v === v.toLowerCase() || v === v.toUpperCase()) ? v.toLowerCase().replace(/(^|[\s\-'])([a-z])/g, (m, a, b) => a + b.toUpperCase()) : v; };
  const ageOf = (d) => { if (!d) return null; const b = new Date(d + 'T12:00:00'), n = new Date(); let y = n.getFullYear() - b.getFullYear(), m = n.getMonth() - b.getMonth(); if (n.getDate() < b.getDate()) m--; if (m < 0) { y--; m += 12; } return { y, m }; };
  const schoolMail = (e) => /(\.k12\.|\.edu$|sau\d+|school|students?\.|\.us$)/i.test(String(e || '').split('@')[1] || '');
  const STEPS = [
    { id:'name', title:"What's your name?", hint:'Type it exactly as it appears on your birth certificate.', fields:[['first_name','First name','text','given-name'],['middle_name','Middle name (optional)','text','additional-name'],['last_name','Last name','text','family-name']],
      check: () => { A.first_name = tidy(A.first_name); A.middle_name = tidy(A.middle_name); A.last_name = tidy(A.last_name); return !A.first_name || !A.last_name ? 'Please type your first and last name.' : null; } },
    { id:'sex', title:'Sex', hint:'As shown on your birth certificate — the state report asks for it.', fields:[['sex','Sex','mf']], check: () => !['M','F'].includes(A.sex) ? 'Please choose one.' : null },
    { id:'dob', title:'When were you born?', fields:[['dob','Date of birth','date','bday']], live: () => { const a = ageOf(A.dob); return a ? `That makes you <b>${a.y} years, ${a.m} month${a.m===1?'':'s'}</b> old.` : ''; },
      check: () => { const a = ageOf(A.dob); if (!a) return 'Please enter your date of birth.'; if (a.y < 14 || a.y > 90) return 'Please check your date of birth.'; return null; },
      confirm: () => { const a = ageOf(A.dob); return a && (a.y < 15 || a.y > 19) ? `You entered ${fmtD(A.dob)}, which makes you ${a.y}. Is that right?` : null; } },
    { id:'phone', title:"What's your cell number?", hint:"We'll text you drive times and reminders.", fields:[['phone','Your cell (area code first)','tel','tel']],
      check: () => { A.phone = fmtPhone(A.phone); return digits(A.phone).replace(/^1(?=\d{10}$)/,'').length !== 10 ? 'Phone numbers need 10 digits, area code first.' : null; } },
    { id:'email', title:"What's your email?", hint:'Please use a personal email, not a school email — school emails often block our messages.', fields:[['email','Email','email','email']],
      check: () => { A.email = String(A.email || '').trim().toLowerCase(); return !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(A.email) ? 'Please check your email address.' : null; },
      confirm: () => schoolMail(A.email) ? `${A.email} looks like a school email. School emails often block our messages. Use it anyway?` : null },
    { id:'school', title:'What high school do you go to?', hint:'Not in high school? Tap a button below.', fields:[['high_school','High school','text','organization']], quick:['Homeschool','N/A — not in high school'],
      check: () => { A.high_school = tidy(A.high_school); return !A.high_school ? 'Please type your high school, or tap Homeschool / N/A.' : null; } },
    { id:'address', title:"What's your home address?", hint:'This is where your instructor picks you up — it has to be complete.', fields:[['address','Street number and street name','text','address-line1'],['city','Town','text','address-level2'],['zip','ZIP code','text','postal-code'],['state','State','select','address-level1']],
      check: () => { A.address = tidy(A.address); A.city = tidy(A.city); A.state = A.state || 'NH';
        if (!/^\d+\S*\s+\S+/.test(A.address || '')) return 'Start with the house number, then the street name (e.g. 12 Main Street).';
        if (!A.city) return 'Please type your town.'; if (!/^\d{5}$/.test(String(A.zip || '').trim())) return 'ZIP codes are 5 digits.'; A.zip = String(A.zip).trim(); return null; } },
    { id:'color', title:'What color is your house?', hint:'It helps your instructor find you.', fields:[['house_color','House color','text','off']], check: () => { A.house_color = tidy(A.house_color); return !A.house_color ? 'Please tell us the color of your house.' : null; } },
    { id:'addr2', title:'Do you live at a second address?', hint:'For example, if you split time between two homes. Leave blank if not.', fields:[['address2','Second address — number, street, town (optional)','text','off']], check: () => { A.address2 = tidy(A.address2); return null; } },
    { id:'parent', title:'Parent or guardian', hint:"They'll get their own login for payments and paperwork.", fields:[['parent_name','Parent / guardian full name','text','off'],['parent_phone','Their cell (area code first)','tel','off'],['parent_email','Their email (optional)','email','off']],
      check: () => { A.parent_name = tidy(A.parent_name); A.parent_phone = fmtPhone(A.parent_phone); A.parent_email = String(A.parent_email || '').trim().toLowerCase();
        if (!A.parent_name) return "Please type your parent or guardian's name."; if (digits(A.parent_phone).replace(/^1(?=\d{10}$)/,'').length !== 10) return 'Their phone number needs 10 digits, area code first.';
        if (A.parent_email && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(A.parent_email)) return 'Please check their email address.'; return null; },
      confirm: () => digits(A.parent_phone) === digits(A.phone) ? "Your parent's cell is the same as yours. Is that right?" : null },
    { id:'more', title:'Anything else we should know?', hint:'Optional — allergies, schedule notes, anything helpful.', fields:[['notes','Additional information (optional)','textarea','off']],
      extra: () => `<label class="ik-chk"><input type="checkbox" id="smsc" ${A.sms_consent ? 'checked' : ''}> <span>Yes, ${esc(info.school)} may text me and my parent/guardian about drives, reminders and school messages. Msg &amp; data rates may apply. Reply STOP to opt out.</span></label>`,
      check: (root) => { A.sms_consent = !!root.querySelector('#smsc')?.checked; return null; } },
    { id:'policy', title:'Electronic device policy', hint:'Read it, print your full name, then sign with your finger.',
      extra: () => `<div class="ik-policy">${esc(info.policy)}</div><div class="small muted mb">Class: <b>${esc(info.class_code)}</b></div>`,
      fields:[['policy_name','Print your full name','text','name']],
      extra2: () => `${sigPadHtml('psig')}<label class="ik-chk"><input type="checkbox" id="agree" ${A.agree_policy ? 'checked' : ''}> <span>I have read and agree to the electronic device policy, and I agree to sign it electronically.</span></label>`,
      bind: (root) => bindSigPad(root, 'psig', (d) => { A.policy_sig = d; save(); }, A.policy_sig),
      check: (root) => { A.agree_policy = !!root.querySelector('#agree')?.checked; A.policy_name = tidy(A.policy_name);
        if (!A.policy_name) return 'Print your full name.'; if (!A.policy_sig) return 'Sign with your finger in the signature box.'; if (!A.agree_policy) return 'Tick the box to agree to the policy.';
        const nm = (v) => String(v || '').toLowerCase().replace(/[^a-z]/g, ''); if (!nm(A.policy_name).includes(nm(A.first_name)) || !nm(A.policy_name).includes(nm(A.last_name))) return 'Sign with the same first and last name you entered at the start.'; return null; } },
  ];
  let i = Math.min(Number(A._step) || 0, STEPS.length);
  const fieldHtml = ([k, label, type, ac]) => type === 'mf' ? `<div class="ik-mf">${[['M','Male'],['F','Female']].map(([v, l]) => `<label class="ik-opt ${A[k] === v ? 'on' : ''}"><input type="radio" name="${k}" value="${v}" ${A[k] === v ? 'checked' : ''}><b>${v}</b><span>${l}</span></label>`).join('')}</div>`
    : type === 'select' ? `<label class="ik-f"><span>${label}</span><select name="${k}" autocomplete="${ac}">${['NH','ME','MA','VT'].map(x => `<option ${ (A[k] || 'NH') === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>`
    : type === 'textarea' ? `<label class="ik-f"><span>${label}</span><textarea name="${k}" rows="3">${esc(A[k] || '')}</textarea></label>`
    : `<label class="ik-f"><span>${label}</span><input name="${k}" type="${type}" value="${esc(A[k] || '')}" autocomplete="${ac}" ${type === 'tel' ? 'inputmode="tel"' : ''} ${k === 'zip' ? 'inputmode="numeric" maxlength="5"' : ''} ${['text','email'].includes(type) ? 'autocapitalize="' + (type === 'email' ? 'none' : 'words') + '" spellcheck="false"' : ''}></label>`;
  const head = (n) => `<div class="ik-prog"><i style="width:${Math.round(n / (STEPS.length + 1) * 100)}%"></i></div><div class="small muted">Class ${esc(info.class_code)} · ${esc(info.location || '')} · Step ${Math.min(n + 1, STEPS.length + 1)} of ${STEPS.length + 1}</div>`;
  const draw = () => {
    A._step = i; save();
    if (i >= STEPS.length) return review();
    const st = STEPS[i];
    box.innerHTML = `${head(i)}<h2>${st.title}</h2>${st.hint ? `<p class="ik-hint">${st.hint}</p>` : ''}${st.extra ? st.extra() : ''}
      <form id="ikf" novalidate>${(st.fields || []).map(fieldHtml).join('')}${st.quick ? `<div class="row" style="gap:6px;flex-wrap:wrap">${st.quick.map(q => `<button type="button" class="btn sm" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>` : ''}
      ${st.extra2 ? st.extra2() : ''}<div class="ik-live" id="live">${st.live ? st.live() : ''}</div><div class="ik-err" id="err"></div>
      <div class="ik-nav">${i ? '<button type="button" class="btn" id="bk">Back</button>' : ''}<button class="btn p ik-next">Next</button></div></form>`;
    const f = box.querySelector('#ikf'); if (st.bind) st.bind(box);
    const pull = () => (st.fields || []).forEach(([k, , type]) => { if (type === 'mf') { const el = f.querySelector(`[name=${k}]:checked`); A[k] = el ? el.value : ''; f.querySelectorAll('.ik-opt').forEach(o => o.classList.toggle('on', o.querySelector('input').checked)); return; } const el = f.querySelector(`[name=${k}]`); if (el) A[k] = el.value; });
    f.addEventListener('input', () => { pull(); if (st.live) box.querySelector('#live').innerHTML = st.live(); box.querySelector('#err').textContent = ''; });
    f.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { const el = f.querySelector('[name=high_school]'); el.value = b.dataset.q; A.high_school = b.dataset.q; });
    const bk = box.querySelector('#bk'); if (bk) bk.onclick = () => { pull(); i--; draw(); };
    f.onsubmit = (e) => { e.preventDefault(); pull(); const msg = st.check ? st.check(box) : null;
      if (msg) { box.querySelector('#err').textContent = msg; return; }
      const cf = st.confirm ? st.confirm() : null;
      if (cf && !A['_ok_' + st.id + ':' + JSON.stringify((st.fields||[]).map(([k]) => A[k]))]) {
        box.querySelector('#err').innerHTML = `<div class="ik-confirm">${esc(cf)}<div class="row mt" style="gap:8px"><button type="button" class="btn p sm" id="yes">Yes, it's right</button><button type="button" class="btn sm" id="no">Let me fix it</button></div></div>`;
        box.querySelector('#yes').onclick = () => { A['_ok_' + st.id + ':' + JSON.stringify((st.fields||[]).map(([k]) => A[k]))] = 1; i++; draw(); };
        box.querySelector('#no').onclick = () => { box.querySelector('#err').textContent = ''; f.querySelector('input,textarea')?.focus(); };
        return; }
      i++; draw(); };
    setTimeout(() => f.querySelector('input,textarea,select')?.focus(), 50);
  };
  const NEED = { name:['first_name','last_name'], sex:['sex'], dob:['dob'], phone:['phone'], email:['email'], school:['high_school'], address:['address','city','zip'], color:['house_color'], parent:['parent_name','parent_phone'], policy:['policy_name','policy_sig','agree_policy'] };
  const review = () => {
    const gap = STEPS.findIndex(st => (NEED[st.id] || []).some(k => !A[k]));
    if (gap >= 0) { i = gap; draw(); const e = box.querySelector('#err'); if (e) e.textContent = 'One more question before you can submit.'; return; }
    const sec = (step, rows) => `<div class="ik-rev"><div class="row"><b>${STEPS[step].title.replace(/\?$/, '')}</b><span class="sp"></span><button type="button" class="btn sm g" data-go="${step}">Edit</button></div>${rows.filter(r => r[1]).map(([l, v]) => `<div class="ik-rv"><span>${l}</span><b>${esc(v)}</b></div>`).join('')}</div>`;
    box.innerHTML = `${head(STEPS.length)}<h2>Check everything carefully</h2><p class="ik-hint">This information goes on your state driver education records. Tap <b>Edit</b> to fix anything.</p>
      ${sec(0, [['Name', [A.first_name, A.middle_name, A.last_name].filter(Boolean).join(' ')]])}${sec(1, [['Sex', A.sex === 'M' ? 'Male' : A.sex === 'F' ? 'Female' : '']])}${sec(2, [['Born', A.dob ? fmtD(A.dob) : ''], ['Age', (() => { const a = ageOf(A.dob); return a ? `${a.y} years, ${a.m} months` : ''; })()]])}
      ${sec(3, [['Cell', A.phone]])}${sec(4, [['Email', A.email]])}${sec(5, [['High school', A.high_school]])}${sec(6, [['Address', `${A.address}, ${A.city}, ${A.state || 'NH'} ${A.zip}`]])}${sec(7, [['House color', A.house_color]])}
      ${A.address2 ? sec(8, [['Second address', A.address2]]) : ''}${sec(9, [['Name', A.parent_name], ['Cell', A.parent_phone], ['Email', A.parent_email]])}${sec(10, [['Notes', A.notes], ['Texts OK', A.sms_consent ? 'Yes — student and parent' : 'No (no drive reminders by text)']])}${sec(11, [['Printed name', A.policy_name]])}${A.policy_sig ? `<div class="ik-rv"><span>Signature</span><img class="sig-img" src="${esc(A.policy_sig)}" alt="Signature"></div>` : ''}${''}
      <label class="ik-chk big"><input type="checkbox" id="ok"> <span><b>Everything above is correct.</b></span></label><div class="ik-err" id="err"></div>
      <div class="ik-nav"><button type="button" class="btn" id="bk">Back</button><button class="btn p ik-next" id="go">Submit my information</button></div>`;
    box.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { i = Number(b.dataset.go); draw(); });
    box.querySelector('#bk').onclick = () => { i = STEPS.length - 1; draw(); };
    box.querySelector('#go').onclick = async () => {
      if (!box.querySelector('#ok').checked) { box.querySelector('#err').textContent = 'Read over your answers, then tick "Everything above is correct".'; return; }
      const btn = box.querySelector('#go'); btn.disabled = true; btn.textContent = 'Sending…';
      const payload = Object.fromEntries(Object.entries(A).filter(([k]) => !k.startsWith('_')));
      try { const r = must(await sb.rpc('intake_submit', { p_token: token, p: payload })); try { sessionStorage.removeItem(KEY); } catch (e) {}
        box.innerHTML = `<div class="ik-done">✓</div><h2>You're all set, ${esc(r.first_name)}!</h2><p>Your information is saved to class <b>${esc(info.class_code)}</b>. Your instructor will double-check it when they collect your paperwork.</p>
          ${r.missing && r.missing.length ? `<div class="ik-rev"><b>Paperwork to hand in</b><ul>${r.missing.map(m => `<li>${esc(m)}</li>`).join('')}</ul><div class="small muted">Give these to your instructor. You'll also see this list in the app until it's done.</div></div>` : ''}
          <p class="ik-hint">Watch for a text with a link to create your login. Your parent/guardian gets their own.</p>`;
      } catch (e) { btn.disabled = false; btn.textContent = 'Submit my information'; box.querySelector('#err').textContent = friendly(e); }
    };
  };
  draw();
}

/* ---------- one-tap links from texts (no login) ---------- */
async function renderLink(kind, token) {
  $app.innerHTML = `<div class="login">${loginScene()}<div class="box"><div class="logoplate"><img src="logo.png" alt="${esc(SN())}"></div><div class="card" id="lc"><div class="empty">Loading…</div></div>
    <div class="foot">${SP() ? `Questions? Call <a href="tel:${tel(SP())}">${esc(SP())}</a>` : ""}</div></div></div>`;
  const lc = document.getElementById('lc');
  let i; try { const r = await sb.rpc('link_info', { p_token: token }); if (r.error) throw r.error; i = (r.data || [])[0]; } catch (e) { i = null; }
  if (!i || !i.kind) { lc.innerHTML = `<h2>Link not available</h2><p>This link isn't valid. Please open the app or call the office.</p><a class="btn p" href="app.html">Open the app</a>`; return; }
  const when = i.starts_at ? `${fmtDT(i.starts_at)}` : '';
  const phone = i.school_phone || SP();
  if (i.kind === 'forfeit') {
    if (!i.valid) { lc.innerHTML = `<h2>${esc(i.reason || 'This link is no longer active.')}</h2><p class="muted">${esc(when)}</p><a class="btn p" href="app.html">Open the app</a>`; return; }
    const within = (new Date(i.starts_at) - Date.now()) <= 24 * 3600 * 1000;
    if (!within) { lc.innerHTML = `<h2>Your drive is more than 24 hours away</h2><p>You can still request a change or cancel <b>for free</b> in the app.</p><a class="btn p" href="app.html#/drives">Open my drives</a>`; return; }
    lc.innerHTML = `<h2>Can't make your drive?</h2>
      <div class="lk-drive"><b>${esc(when)}</b><span>with ${esc(i.instructor || '')}${i.pickup ? ` · Pickup: ${esc(i.pickup)}` : ''}</span></div>
      <div class="note warn"><div><b>This drive is less than 24 hours away.</b><div class="small">If you forfeit:</div>
        <ul class="lk-list"><li>The drive is cancelled.</li><li>A <b>${money(i.fee)} forfeit fee</b> is added to your account.</li><li><b>No future drives can be scheduled until the fee is paid.</b></li>
        ${i.payer === 'student' ? '<li>You\'ll get a text with a link to pay.</li>' : '<li><b>Your parent/guardian will be notified by text</b> to pay the fee.</li>'}</ul></div></div>
      <label class="chk mb"><input type="checkbox" id="agree"> I've read this and understand the forfeit policy.</label>
      <div class="lk-btns"><button class="btn d big" id="ff" disabled>Forfeit drive — ${money(i.fee)}</button><a class="btn big" href="app.html">Keep my drive</a></div><div class="err" id="lerr"></div>`;
    const ag = lc.querySelector('#agree'), ff = lc.querySelector('#ff'); ag.onchange = () => ff.disabled = !ag.checked;
    ff.onclick = async () => { ff.disabled = true; try { const r = await sb.rpc('link_forfeit', { p_token: token }); if (r.error) throw r.error;
        lc.innerHTML = `<h2>Drive forfeited</h2><p>Your drive on <b>${esc(when)}</b> is cancelled and a <b>${money(i.fee)}</b> forfeit fee was added.</p>
          <div class="note"><div>${i.payer === 'student' ? 'We just texted you a link to pay. Once it\'s paid you can request drives again.' : `<b>Your parent/guardian has been texted</b> to pay the fee. Once it's paid you can request drives again.`}</div></div><a class="btn" href="app.html">Open the app</a>`;
      } catch (e) { lc.querySelector('#lerr').textContent = friendly(e); ff.disabled = false; } };
    return;
  }
  // pay
  if (!i.valid) { lc.innerHTML = `<h2>${esc(i.reason || 'Nothing is due.')}</h2><a class="btn p" href="app.html">Open the app</a>`; return; }
  const pct = Number(S.settings?.card_fee_pct ?? 3);
  const isForfeit = !!i.starts_at;
  lc.innerHTML = `<h2>${isForfeit ? 'Forfeit fee due' : 'Balance due'}</h2>
    <div class="lk-drive"><b>${money(i.due)}</b><span>${esc(i.student_first)}${isForfeit ? ` — drive ${esc(when)} (cancelled within 24 hours)` : ` — ${esc(SN())} account`}</span></div>
    ${isForfeit ? `<p class="small">Paying this fee lets ${i.payer === 'student' ? 'you' : esc(i.student_first)} schedule drives again right away.</p>` : ''}
    <button class="btn p big" id="pay" style="width:100%;justify-content:center">Pay ${money(i.due)} by card</button>
    <div class="small muted mt">A ${Number(i.card_fee_pct ?? 3)}% card processing fee applies to card payments. To pay by Venmo, cash or check instead, call <a href="tel:${phone.replace(/\D/g,'')}">${esc(phone)}</a>.</div>
    <div class="err" id="lerr"></div>`;
  lc.querySelector('#pay').onclick = async (e) => { e.target.disabled = true; e.target.textContent = 'Opening secure checkout…';
    try { const r = await squareCheckout({ token }); location.href = r.url; }
    catch (x) { lc.querySelector('#lerr').textContent = friendly(x); e.target.disabled = false; e.target.textContent = 'Try again'; } };
}

async function start() {
  await loadBrand();
  const jm = location.hash.match(/^#\/join\/([0-9a-f-]{36})/i); if (jm) return renderJoin(jm[1]);
  const im = location.hash.match(/^#\/intake\/([0-9a-f-]{36})/i); if (im) return renderIntake(im[1]);
  const lm = location.hash.match(/^#\/(f|pay)\/([0-9a-f-]{36})/i); if (lm) return renderLink(lm[1] === 'f' ? 'forfeit' : 'pay', lm[2]);
  if (RESET_HASH) {
    const th = RESET_HASH; RESET_HASH = null; history.replaceState(null, '', location.pathname + '#/');
    const { error } = await sb.auth.verifyOtp({ token_hash: th, type: 'recovery' });
    if (error) return renderLogin('That reset link has expired or was already used. Request a new one below.');
    RECOVERY = true; return renderNewPassword();
  }
  const { data: { session } } = await sb.auth.getSession();
  if (RECOVERY) return renderNewPassword();
  if (!session) return renderLogin();
  const { data: prof } = await sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
  if (!prof || !prof.active) { await sb.auth.signOut(); $app.innerHTML=''; toast('This account is not active. Contact the office.', true); return renderLogin(); }
  S.profile = prof;
  const st = await sb.from('settings').select('*'); (st.data||[]).forEach(r => S.settings[r.key] = r.value);
  S.locations = (await sb.from('locations').select('*').order('name')).data || [];
  if (isStaff()) {
    S.staff = (await sb.from('profiles').select('*').in('role',['developer','admin','office','instructor']).order('full_name')).data || [];
    S.staffMap = Object.fromEntries(S.staff.map(p => [p.id, p]));
    S.vehicles = (await sb.from('vehicles').select('*').order('plate')).data || [];
  } else {
    const links = (await sb.from('student_users').select('student_id, relation').eq('profile_id', prof.id)).data || [];
    S.rel = Object.fromEntries(links.map(l => [l.student_id, l.relation]));
    const ids = links.map(l => l.student_id);
    S.myStudents = ids.length ? ((await sb.from('students').select('*, classes(code, start_date, end_date, instructor_id)').in('id', ids)).data || []) : [];
    S.curStudent = S.myStudents[0] || null;
  }
  window.onhashchange = () => { const m = document.getElementById('modal-root'); if (m) m.innerHTML = ''; route(); }; route();
}
sb.auth.onAuthStateChange((ev) => { if (ev === 'PASSWORD_RECOVERY') { RECOVERY = true; setTimeout(renderNewPassword, 0); } else if (ev === 'SIGNED_OUT') { S.profile = null; renderLogin(); } });

/* ---------------- shell & routing ---------------- */
function navItems() {
  const r = S.profile.role;
  if (S.profile.role === 'parent') return [['billing','Payments','card'],['documents','Documents','file']];   // parents: payments + read-only legal documents
  if (!isStaff()) return [['home','Home','home']].concat((S.myStudents||[]).some(x => x.kind === 'driver_ed') ? [['study','Study','book']] : []).concat([['drives','Drives','cal'],['request','Request','plus'],['messages','Messages','chat'],['documents','Documents','file']]);   // students never see payments
  // 5th field = dropdown group in the sidebar (Schedule holds drives, the school calendar and availability)
  const G = ['Schedule','cal'];
  const items = [['today','Today','home'],['schedule', teacherView() ? 'My Schedule' : 'Scheduled drives','car',G],['calendar','School calendar','cal',G],['slots','Availability','clock',G],['messages','Inbox','inbox'],['classes','Classes','book'],['students','Students','users'],['documents','Documents','file'],['curriculum','Curriculum','book']];
  if (isMgr()) items.push(['payments','Payments','card']);   // teachers (instructor role) never see Payments; Vehicles is a tab inside Settings
  const P = [isMgr() ? 'Payroll' : 'My pay', 'dollar'];
  items.push(['payroll', isMgr() ? 'Payroll' : 'My pay', 'dollar', P], ['staff', isMgr() ? 'Staff' : 'My license', 'badge', P]);
  if (isMgr()) items.push(['settings','Settings','gear']);   // Users & logins (log in as) is a tab inside Settings
  return items;
}
const PAGES = {};
const defPage = () => isStaff() ? 'today' : (S.profile?.role === 'parent' ? 'billing' : 'home');
const navOpen = (g) => { try { return localStorage.getItem('nav:' + g) === '1'; } catch (e) { return false; } };
function shell(title, actions='') {
  const cur = (location.hash.slice(2).split('?')[0].split('/')[0]) || defPage();
  const items = navItems();
  // phone tab bar: a dropdown group counts once (its first page, with the group's name)
  const heads = []; items.forEach(it => { if (!it[3]) heads.push(it); else if (!heads.some(h => h.grp === it[3])) heads.push(Object.assign([it[0], it[3][0], it[3][1]], { grp: it[3] })); });
  const tabs = heads.slice(0,4); const rest = items.filter(it => !tabs.some(t => t[0] === it[0]));
  const cnt = (k) => S.counts[k] ? `<span class="cnt">${S.counts[k]}</span>` : '';
  const sideNav = () => { let out = '', i = 0; while (i < items.length) { const it = items[i];
      if (!it[3]) { out += `<a href="#/${it[0]}" class="${cur===it[0]?'on':''}">${ic(it[2])}${it[1]}${cnt(it[0])}</a>`; i++; continue; }
      const kids = []; while (i < items.length && items[i][3] === it[3]) kids.push(items[i++]); const open = kids.some(k => k[0] === cur);
      out += `<details class="ngrp" ${open || navOpen(it[3][0]) ? 'open' : ''} data-g="${esc(it[3][0])}"><summary class="${open?'on':''}">${ic(it[3][1])}${it[3][0]}<span class="chev">▾</span></summary>${kids.map(k => `<a href="#/${k[0]}" class="sub ${cur===k[0]?'on':''}">${k[1]}${cnt(k[0])}</a>`).join('')}</details>`; }
    return out; };
  $app.innerHTML = `<div class="shell">
    <aside class="side"><a class="brand" href="#/" title="Reload the app" onclick="event.preventDefault(); location.replace(location.pathname + location.search + '#/'); location.reload();" style="display:block;cursor:pointer"><img src="logo.png" alt="${esc(SN())}"></a>
      <nav class="nav">${sideNav()}</nav>
      <div class="me"><div class="avatar">${initials(S.profile.full_name)}</div><div class="who" ${IMP()?'':'id="cpw" title="Change password" style="cursor:pointer"'}><b>${esc(S.profile.full_name)}</b><span>${ROLE_LABEL[S.profile.role]}</span></div>
      <button class="btn g sm" id="tsz" title="Text size">A<span style="font-size:1.25em">A</span></button><button class="btn g sm" id="so" title="Sign out">${ic('out')}</button></div></aside>
    <div class="main"><div class="stick">${IMP() ? `<div class="imp">${ic('users')}<span>Viewing the app as <b>${esc(S.profile.full_name)}</b> (${ROLE_LABEL[S.profile.role]}). Anything you do is saved as them.</span><button class="btn sm" id="impback">Return to ${esc(IMP().name)}</button></div>` : ''}<header class="top"><img class="mlogo" src="logo.png" alt="">${S.settings.demo_mode===true?'<span class="demo hide-d">DEMO</span>':''}<h1 class="hide-m">${esc(title)}</h1><span class="sp"></span>${actions}</header></div>
      <div class="page"><h1 class="hide-d" style="font-size:20px;margin:0 0 14px">${esc(title)}</h1><div id="pg"></div></div></div>
    <nav class="tabbar">${tabs.map(t => { const [k,l,i] = t; const on = t.grp ? items.some(x => x[3] === t.grp && x[0] === cur) : cur === k; return `<a href="#/${k}" class="${on?'on':''}">${ic(i)}${l.split(' ')[0]}${cnt(k)}</a>`; }).join('')}
      <a href="javascript:void 0" id="morebtn" class="${rest.some(r=>r[0]===cur)?'on':''}">${ic('more')}More</a></nav></div>`;
  document.querySelectorAll('.ngrp').forEach(d => d.addEventListener('toggle', () => { try { localStorage.setItem('nav:' + d.dataset.g, d.open ? '1' : '0'); } catch (e) {} }));
  document.getElementById('so').onclick = () => signOutOrReturn();
  const ib = document.getElementById('impback'); if (ib) ib.onclick = returnToMe;
  document.getElementById('morebtn').onclick = () => modal({ title:'Menu', body:`<div class="sheet">${rest.map(([k,l,i]) => `<a href="#/${k}" data-x>${ic(i)}${l}</a>`).join('')}<a href="javascript:void 0" id="tsz2"><b style="width:20px;text-align:center">A</b>${document.documentElement.classList.contains('big')?'Normal text size':'Larger text'}</a>${IMP()?'':`<a href="javascript:void 0" id="cpw2">${ic('gear')}Change password</a>`}<a href="javascript:void 0" id="so2">${ic('out')}Sign out (${esc(S.profile.full_name)})</a></div>`,
    onOpen: (f, close) => { f.querySelectorAll('.sheet a[href^="#"]').forEach(a => a.addEventListener('click', close)); f.querySelector('#so2').onclick = () => { close(); signOutOrReturn(); }; f.querySelector('#tsz2').onclick = () => { close(); toggleTextSize(); }; const c2 = f.querySelector('#cpw2'); if (c2) c2.onclick = () => { close(); setTimeout(changePassword, 50); }; } });
  const cpw = document.getElementById('cpw'); if (cpw) cpw.onclick = changePassword;
  document.getElementById('tsz').onclick = toggleTextSize;
  return document.getElementById('pg');
}
async function route() {
  if (!S.profile) return;
  const [page, ...args] = (location.hash.slice(2).split('?')[0] || defPage()).split('/');
  if (page === 'requests' && isStaff()) { location.hash = '#/messages/requests'; return; }
  if (page === 'team' && isStaff()) { location.replace('#/today'); setTimeout(openTeam, 300); return; }
  if (page === 'records' && !args.length && isStaff()) { location.hash = '#/documents/records'; return; }
  const allowed = navItems().map(n => n[0]).concat(['paid']).concat(isStaff() ? ['student','class','slots','curriculum','questions','study'] : []).concat(isMgr() ? ['users','fleet','texts','import','records'] : []);
  const fn = PAGES[allowed.includes(page) ? page : defPage()];
  refreshCounts();
  try { await Promise.all([isMgr() ? loadPay() : null, isStaff() ? loadDocWait() : null]); await fn(...args); } catch (e) { console.error(e); toast(friendly(e), true); }
  window.scrollTo(0,0);
}
function setCount(key, count) { S.counts[key] = count||0; document.querySelectorAll(`a[href="#/${key}"]`).forEach(a => { if (a.closest('.tabs')) return; let c=a.querySelector('.cnt'); if(!count){c&&c.remove();return;} if(!c){c=document.createElement('span');c.className='cnt';a.appendChild(c);} c.textContent=count; }); }
async function refreshCounts() {
  if (!isStaff()) return;
  const { count } = await sb.from('drive_requests').select('*', { count:'exact', head:true }).eq('status','open').is('handled_by', null);
  setCount('messages', count);
  refreshTeam();
  if (isAdminRole()) { try { const due = must(await sb.rpc('dsmv99_due')); setCount('documents', due.length); } catch (e) {} }
}

/* ---------------- easy-read + town tags ---------------- */
function toggleTextSize() { const on = !document.documentElement.classList.contains('big'); document.documentElement.classList.toggle('big', on); try { localStorage.setItem('dos_big', on ? '1' : ''); } catch (e) {} toast(on ? 'Larger text on' : 'Normal text size'); }
try { if (localStorage.getItem('dos_big')) document.documentElement.classList.add('big'); } catch (e) {}
const TOWN_COLORS = ['#2563eb','#dc2626','#16a34a','#9333ea','#ea580c','#0891b2','#ca8a04','#db2777','#4f46e5','#059669','#b45309','#7c3aed'];
const townColor = (t) => { const k = String(t||'').trim().toLowerCase(); if (!k) return '#9ca3af'; let h = 0; for (const ch of k) h = (h*31 + ch.charCodeAt(0)) >>> 0; return TOWN_COLORS[h % TOWN_COLORS.length]; };
const townTag = (t) => t ? `<span class="town" style="--tc:${townColor(t)}"><i></i>${esc(t)}</span>` : '';
// Pickup / drop-off: "Home: 12 Maple St, Stratham, NH" or "School: Exeter High School, NH" or any typed address. Tapping opens the device's maps app.
// When a student turns 16 (from the birth date taken at onboarding). Shown next to the name until they're 16.
const sixteen = (st) => { if (!st?.dob) return null; const [y, m, d] = String(st.dob).slice(0,10).split('-').map(Number); return `${y + 16}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`; };
const sixTag = (st) => { const d = sixteen(st); if (!d) return ''; const days = Math.round((new Date(d + 'T12:00:00') - new Date(localDate() + 'T12:00:00')) / 86400000);
  if (days < 0) return days > -60 ? '<span class="six done" title="Turned 16 recently">16 ✓</span>' : '';
  return `<span class="six ${days <= 30 ? 'soon' : ''}" title="Turns 16 on ${fmtD(d)}">16 on ${fmtDs(d).replace(/^\w+,\s*/, '')}${d.slice(0,4) !== localDate().slice(0,4) ? ' ' + d.slice(0,4) : ''}</span>`; };
const placeParts = (t) => { const m = /^(Home|School):\s*(.*)$/.exec(t || ''); return m ? { kind: m[1], addr: m[2] } : { kind: '', addr: t || '' }; };
const mapUrl = (a) => { const q = encodeURIComponent(a), ua = navigator.userAgent;
  return /iPhone|iPad|iPod|Macintosh/.test(ua) ? `https://maps.apple.com/?q=${q}` : /Android/.test(ua) ? `geo:0,0?q=${q}` : `https://www.google.com/maps/search/?api=1&query=${q}`; };
const placeLine = (label, t) => { if (!t) return ''; const p = placeParts(t), url = mapUrl(p.addr);
  return `<div class="place"><span class="pl-l">${label}</span><a href="${url}" ${url.startsWith('http') ? 'target="_blank" rel="noopener"' : ''} onclick="event.stopPropagation()">${ic('pin')}${p.kind ? `<b>${p.kind}</b> · ` : ''}${esc(p.addr)}</a></div>`; };
const placesHtml = (l) => placeLine('Pick up', l.pickup) + placeLine('Drop off', l.dropoff);
const LIST = (k) => { const v = S.settings[k]; return Array.isArray(v) ? v : []; };
/* ---------- curriculum (each class follows one curriculum version) ---------- */
// UNITS = every unit of every curriculum version. A unit's seq is unique across versions, so
// chapter_marks.outline_seq / grade_items.outline_seq always point at exactly one unit.
let UNITS = [], CLASS_VER = {}, VERSIONS = [], LEGACY_VER = null;
async function loadOutline(force) {
  if (UNITS.length && !force) return UNITS;
  const [u, r, c, v] = await Promise.all([
    sb.from('curriculum_units').select('*').order('sort').then(must),
    sb.from('unit_manual_refs').select('*').then(must),
    sb.from('classes').select('id,curriculum_version_id').then(must),
    sb.from('curriculum_versions').select('*, curricula(id,name,is_default)').order('version_no').then(must) ]);
  const refs = {}; r.forEach(x => (refs[x.unit_seq] = refs[x.unit_seq] || []).push(x.section_id));
  u.forEach(x => { x.refs = refs[x.seq] || []; x.chapter = (String(x.label||'').match(/^Ch (\d+)$/) || String(x.title||'').match(/^Textbook chapter (\d+)$/) || [])[1] || null; });
  UNITS = u; VERSIONS = v; CLASS_VER = Object.fromEntries(c.map(x => [x.id, x.curriculum_version_id]));
  LEGACY_VER = (v.find(x => x.status === 'legacy') || {}).id || null;
  return UNITS;
}
const verOf = (classId) => (classId && CLASS_VER[classId]) || LEGACY_VER;
const outlineFor = (classId) => UNITS.filter(o => o.version_id === verOf(classId));
const unitBySeq = (seq) => UNITS.find(o => o.seq === Number(seq));
const classCount = (classId) => Math.max(0, ...outlineFor(classId).map(o => o.class_no));
const verClassCount = (vid) => Math.max(0, ...UNITS.filter(o => o.version_id === vid).map(o => o.class_no));
// What class #n teaches, from the curriculum, e.g. "Ch 2 — Signs, Signals, and Roadway Markings" or "Opening class"
const classChapters = (n, classId) => outlineFor(classId).filter(o => o.class_no === n).map(o => o.label + (o.title && o.title !== o.label ? ' — ' + o.title : '')).join(' & ');
const classShort = (n, classId) => outlineFor(classId).filter(o => o.class_no === n).map(o => o.label).join(' & ');
// What students read before class #n, e.g. "Drive Right Ch 1, pp. 3–17 & Drive Right Ch 3, pp. 41–61" (603's Chapter Due Dates sheet)
const readFor = (n, classId) => { const us = outlineFor(classId).filter(o => o.class_no === n);
  if (us.some(o => o.is_final)) return 'Final exam';
  if (us.length && us.every(o => o.reading)) return us.map(o => o.reading).join(' & ');
  const ch = us.map(o => o.chapter).filter(Boolean); if (ch.length) return (ch.length > 1 ? 'Drive Right Chapters ' : 'Drive Right Chapter ') + ch.join(' & ');
  return us.map(o => o.label).join(' & '); };
// School-wide days with no class (holiday breaks), set in Settings: [{ from, to, label }]
const NO_CLASS = () => (Array.isArray(S.settings.no_class_dates) ? S.settings.no_class_dates : []).filter(r => r && r.from);
const noClassOn = (d) => NO_CLASS().find(r => d >= r.from && d <= (r.to || r.from)) || null;
const fmtRange = (r) => r.to && r.to !== r.from ? `${fmtDs(r.from)} – ${fmtDs(r.to)}` : fmtDs(r.from);
const verName = (vid) => { const v = VERSIONS.find(x => x.id === vid); return v ? `${v.curricula?.name || 'Curriculum'} · v${v.version_no}` : '—'; };
const newClassVer = () => (VERSIONS.find(v => v.status === 'published' && v.curricula?.is_default) || {}).id || LEGACY_VER;
const usableVer = (v) => v.status === 'published' || (v.status === 'legacy' && v.curricula?.is_default);
// the units a student must attend for class #n (make-ups map by class number into the student's own curriculum)
const unitsForStudentClass = (student, n) => outlineFor(student.class_id).filter(o => o.class_no === n);
const passPct = () => Number(S.settings.passing_pct ?? 75);

/* ---------------- shared data ---------------- */
// Students missing required documents (not ticked and not scanned) — enrolled, but no green card until it's all in.
async function loadDocWait() { if (!isStaff()) { S.docWait = {}; return; } try { const rows = must(await sb.rpc('docs_waiting')); S.docWait = Object.fromEntries(rows.map(r => [r.student_id, r.missing])); } catch (e) { S.docWait = S.docWait || {}; } }
window.scanDocs = async (sid) => { try { const st = must(await sb.from('students').select('*').eq('id', sid).single()); studentDocs(st, () => route()); } catch (e) { toast(friendly(e), true); } };
const docTag = (sid) => { const m = (S.docWait||{})[sid]; return m && m.length ? docBubble(m) : ''; };
// "Incomplete documents" bubble: tap to see exactly what's still missing (students, parents and staff all see it)
const docBubble = (missing, showDone) => missing && missing.length ? `<details class="docbub" onclick="event.stopPropagation()"><summary>Incomplete documents (${missing.length})</summary><ul>${missing.map(m => `<li>${esc(m)}</li>`).join('')}</ul><div class="small muted">Hand these to your classroom instructor.</div></details>` : (showDone ? '<span class="docbub ok">✓ All documents in</span>' : '');
async function loadPay() { if (!isMgr()) { S.pay = {}; return; } try { const rows = must(await sb.rpc('payment_status')); S.pay = Object.fromEntries(rows.map(r => [r.student_id, r])); } catch (e) { S.pay = {}; } }
function payBadge(sid, full) { if (!isMgr()) return ''; const p = (S.pay||{})[sid]; if (!p || p.status === 'none') return '';
  const m = { paid:['green','Paid'], partial:['amber','Partially paid'], unpaid:['red','Not paid'] }[p.status];
  return `<span class="badge ${m[0]}" title="${money(p.paid)} of ${money(p.charged)} paid">${m[1]}${full && p.status!=='paid' ? ' · '+money(p.charged-p.paid)+' due' : ''}</span>`; }
async function progressMap() { const rows = must(await sb.rpc('student_progress')); return Object.fromEntries(rows.map(r => [r.student_id, r])); }
const LESSON_SEL = '*, student:students!lessons_student_id_fkey(id,first_name,last_name,class_id,kind,city), observer:students!lessons_observer_id_fkey(id,first_name,last_name,city), vehicles(plate)';
function licenseAlerts(onlyMine) {
  return (async () => {
    const days = Number(S.settings.license_alert_days || 60);
    let q = sb.from('instructors').select('*'); if (onlyMine) q = q.eq('profile_id', S.profile.id);
    const rows = (await q).data || [];
    return rows.filter(r => r.license_expires && daysUntil(r.license_expires) <= days && S.staffMap[r.profile_id]?.active !== false)
      .map(r => ({ ...r, left: daysUntil(r.license_expires) }));
  })();
}
const licenseHtml = (a) => !a.length ? '' : `<div class="note ${a.some(r=>r.left<=30)?'warn':''}">${ic('badge')}<div><b>${a.length===1 ? 'Instructor certificate expiring' : a.length+' instructor certificates expiring'}</b><div class="small">${a.map(r => `${esc(staffName(r.profile_id))} — ${r.left<0?'expired '+fmtDs(r.license_expires):fmtDs(r.license_expires)+' ('+r.left+' days)'}`).join(' · ')}</div></div>${isMgr()?'<a class="btn sm" href="#/staff">View</a>':''}</div>`;

/* ---------------- lesson form ---------------- */

/* ---------- instructor availability in the drive form: month calendar + overlap check ---------- */
function instrCalendar(f, { excludeId } = {}) {
  const q = (n) => f.querySelector(`[name=${n}]`), box = f.querySelector('#ical');
  const hm = (iso) => { const [h, m] = new Date(iso).toLocaleTimeString('en-GB', { hour:'2-digit', minute:'2-digit', timeZone:TZ }).split(':').map(Number); return h * 60 + m; };
  const t2m = (t) => { const [h, m] = (t || '0:0').split(':').map(Number); return h * 60 + m; };
  const m2t = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const lbl = (m) => fmtTime(m2t(m));
  let month = (q('date').value || localDate()).slice(0, 7), cache = {}, cur = '';
  const load = async (inst, mon) => {
    const key = inst + mon; if (cache[key]) return cache[key];
    const first = mon + '-01', next = (() => { const [y, m] = mon.split('-').map(Number); return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`; })();
    const [ls, ss] = await Promise.all([
      sb.from('lessons').select('id,starts_at,ends_at,status,kind,student:students!lessons_student_id_fkey(first_name,last_name)').eq('instructor_id', inst)
        .in('status', ['scheduled','completed']).gte('starts_at', toISO(first, '00:00')).lt('starts_at', toISO(next, '00:00')).then(must),
      sb.from('class_sessions').select('id,date,start_time,end_time,class_no,taught_by,classes(code,instructor_id,instructor_ids)').gte('date', first).lt('date', next).then(must) ]);
    const blocks = {};
    const add = (d, b) => (blocks[d] = blocks[d] || []).push(b);
    ls.filter(l => l.id !== excludeId).forEach(l => add(localDate(new Date(l.starts_at)), { s: hm(l.starts_at), e: hm(l.ends_at), what: l.student ? `${l.student.first_name} ${l.student.last_name}` : 'Drive', type: l.kind === 'private' ? 'Private drive' : 'Drive' }));
    ss.filter(x => x.taught_by ? x.taught_by === inst : (x.classes?.instructor_id === inst || (x.classes?.instructor_ids || []).includes(inst)))
      .forEach(x => add(x.date, { s: t2m(x.start_time), e: t2m(x.end_time), what: `Class ${x.class_no || ''} · ${x.classes?.code || ''}`, type: 'Class', cls: true }));
    Object.values(blocks).forEach(a => a.sort((x, y) => x.s - y.s));
    return (cache[key] = blocks);
  };
  const draw = async () => {
    const inst = q('instructor_id').value, date = q('date').value, start = t2m(q('time').value), dur = Number(q('dur').value) || 60;
    if (!inst) { box.innerHTML = '<div class="small muted">Pick an instructor to see their schedule.</div>'; return; }
    const token = inst + month + date + start + dur; cur = token;
    let blocks; try { blocks = await load(inst, month); } catch (e) { box.innerHTML = `<div class="small red">${esc(friendly(e))}</div>`; return; }
    if (cur !== token) return;
    const name = (staffName(inst) || '').split(' ')[0];
    const [y, mo] = month.split('-').map(Number), firstDow = (new Date(y, mo - 1, 1).getDay() + 6) % 7, days = new Date(y, mo, 0).getDate(), today = localDate();
    const cells = []; for (let i = 0; i < firstDow; i++) cells.push('<div class="cd pad"></div>');
    for (let d = 1; d <= days; d++) { const ds = `${month}-${String(d).padStart(2, '0')}`, b = blocks[ds] || [];
      cells.push(`<button type="button" class="cd ${ds === date ? 'sel' : ''} ${ds === today ? 'today' : ''} ${ds < today ? 'past' : ''}" data-day="${ds}"><span class="dn">${d}</span>
        <span class="bk">${b.slice(0, 3).map(x => `<i class="${x.cls ? 'c' : ''}">${lbl(x.s).replace(':00','').replace(' ','').toLowerCase()}</i>`).join('')}${b.length > 3 ? `<i class="more">+${b.length - 3}</i>` : ''}</span>
        ${b.length ? `<span class="dots">${b.slice(0, 4).map(x => `<b class="${x.cls ? 'c' : ''}"></b>`).join('')}</span>` : ''}</button>`); }
    // the day picked in the form
    const dayB = date && date.startsWith(month) ? (blocks[date] || []) : (date ? null : []);
    let dayHtml = '';
    if (date) {
      const theDay = dayB || (await load(inst, date.slice(0, 7)))[date] || [];
      const end = start + dur, clash = theDay.filter(x => x.s < end && start < x.e);
      let free = null; if (clash.length) { for (let t = Math.max(360, start); t + dur <= 1260; t += 15) { if (!theDay.some(x => x.s < t + dur && t < x.e)) { free = t; break; } } }
      dayHtml = `<div class="cday"><div class="cday-h"><b>${fmtD(date)}</b><span class="muted small">${name}'s bookings</span></div>
        ${theDay.length ? theDay.map(x => `<div class="slot ${x.cls ? 'c' : ''} ${x.s < end && start < x.e ? 'hit' : ''}"><span class="tm">${lbl(x.s)}–${lbl(x.e)}</span><span>${esc(x.type)} · ${esc(x.what)}</span></div>`).join('') : '<div class="small muted">Nothing booked this day.</div>'}
        <div class="slot new ${clash.length ? 'bad' : 'ok'}"><span class="tm">${lbl(start)}–${lbl(end)}</span><span>${clash.length ? `✕ Overlaps ${esc(clash.map(x => x.what).join(', '))}` : '✓ Open — this drive fits'}</span>${free != null ? `<button type="button" class="btn sm" data-free="${m2t(free)}">Use ${lbl(free)}</button>` : ''}</div></div>`;
    }
    const label = new Date(y, mo - 1, 15).toLocaleDateString('en-US', { month:'long', year:'numeric' });
    box.innerHTML = `<div class="cal-h"><button type="button" class="btn sm g" data-mv="-1">‹</button><b>${esc(name)} · ${label}</b><button type="button" class="btn sm g" data-mv="1">›</button></div>
      <div class="cal"><div class="cw">${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d => `<span>${d}</span>`).join('')}</div><div class="cg">${cells.join('')}</div></div>
      <div class="cal-key small muted"><span><b class="k"></b>Drive</span><span><b class="k c"></b>Class</span></div>${dayHtml}`;
    box.querySelectorAll('[data-day]').forEach(b => b.onclick = () => { q('date').value = b.dataset.day; draw(); });
    box.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => { const [yy, mm] = month.split('-').map(Number); const d = new Date(yy, mm - 1 + Number(b.dataset.mv), 1); month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; draw(); });
    const fb = box.querySelector('[data-free]'); if (fb) fb.onclick = () => { q('time').value = fb.dataset.free; draw(); };
  };
  ['instructor_id','time','dur'].forEach(n => q(n).addEventListener('change', draw));
  q('date').addEventListener('change', () => { if (q('date').value) month = q('date').value.slice(0, 7); draw(); });
  q('time').addEventListener('input', draw);
  draw();
}
async function lessonForm({ lesson, studentId, requestId, instructorId, slot } = {}) {
  const students = (await sb.from('students').select('id,first_name,last_name,kind,status,night_consent,class_id,city,address,state,zip,high_school').in('status',['enrolled','incomplete']).order('last_name')).data || [];
  const prog = await progressMap();
  const instrs = S.staff.filter(p => p.active && teaches(p));
  const L = lesson || {};
  const sid = L.student_id || studentId || '';
  const myId = S.profile.id;
  const clsInstr = async (id) => { const st = students.find(s => s.id === id); if (!st?.class_id) return ''; const c = (await sb.from('classes').select('instructor_id').eq('id', st.class_id).maybeSingle()).data; return c?.instructor_id || ''; };
  const instrId = L.instructor_id || instructorId || (teacherView() ? myId : (await clsInstr(sid)) || '');
  const defVeh = (id) => S.vehicles.find(v => v.instructor_id === id && v.active)?.id || '';
  const S0 = L.starts_at ? L : slot || {};
  const date = S0.starts_at ? localDate(new Date(S0.starts_at)) : localDate();
  const time = S0.starts_at ? new Date(S0.starts_at).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:TZ}) : '15:00';
  const dur = S0.starts_at ? Math.min(120, durMin(S0.starts_at, S0.ends_at)) : 60;
  await loadForf();
  const stOpts = [['','Select student…']].concat(students.map(s => [s.id, `${s.last_name}, ${s.first_name}${s.city?' · '+s.city:''}${s.kind==='private'?' (private)':''} — drove ${hrs(prog[s.id]?.btw_min)}`]));
  const obOpts = [['','No observer']].concat(students.filter(s=>s.kind==='driver_ed').map(s => [s.id, `${s.last_name}, ${s.first_name}${s.city?' · '+s.city:''} — observed ${hrs(prog[s.id]?.obs_min)}`]));
  const vOpts = [['','—']].concat(S.vehicles.filter(v=>v.active).map(v => [v.id, `${v.plate}${v.description?' · '+v.description:''}${v.dual_control?'':' (no dual control)'}`]));
  modal({ title: lesson ? 'Edit drive' : 'Schedule a drive', wide:true, submit: lesson ? 'Save changes' : 'Schedule drive',
    body: `<div id="ffw">${sid && S.forf?.[sid] ? `<div class="note warn"><div><b>Forfeit fee unpaid — ${money(S.forf[sid])}</b><div class="small">This drive can't be booked until it's paid${isAdmin()?' (Admin can override below)':''}.</div></div></div>` : ''}</div>
      ${slot ? `<div class="note"><div><b>${requestId ? 'Student asked for this time' : `${esc(staffName(slot.instructor_id))} is available${slot.mode === 'ask' ? ' (just ask)' : ''}`}</b><div class="small">${fmtDT(slot.starts_at)} – ${fmtT(slot.ends_at)}${requestId ? '' : ' · pick the student and the start time inside this window'}</div></div></div>` : ''}
      ${sel('student_id','Driver (behind the wheel)', stOpts, sid, 'required')}
      ${sel('observer_id','Observer in back seat (optional)', obOpts, L.observer_id||'')}
      <div class="fr3">${inp('date','Date', date, 'date','required')}${inp('time','Start time', time, 'time','required step="300"')}
      ${sel('dur','Length', [[60,'1 hour'],[90,'1.5 hours'],[120,'2 hours (hours 7–10 only)']], dur)}</div>
      <div class="fr">${sel('instructor_id','Instructor', [['','Select instructor…']].concat(instrs.map(p=>[p.id,p.full_name])), instrId, 'required')}
      ${sel('vehicle_id','Vehicle', vOpts, L.vehicle_id || defVeh(instrId))}</div>
      <div class="ical" id="ical"></div>
      <div class="b small mb" style="margin-top:4px">Pick up &amp; drop off</div>
      <div class="chips mb" id="pdq">${[['home','school','Home → School'],['school','home','School → Home'],['home','home','Home → Home'],['school','school','School → School']].map(([a,b,l]) => `<button type="button" class="chip" data-pu="${a}" data-do="${b}">${l}</button>`).join('')}</div>
      <div class="fr">${inp('pickup','Pick up at', L.pickup||'', 'text', 'placeholder="Choose above or type an address"')}${inp('dropoff','Drop off at', L.dropoff||'', 'text', 'placeholder="Choose above or type an address"')}</div>
      ${isAdmin() ? inp('override_reason','Admin override reason (only to bypass a booking rule — logged)', L.override_reason||'') : ''}
      <div class="small muted">Booking checks NH rules automatically: 6 a.m.–9 p.m. (10 p.m. with parent consent), 1 drive per student per day, 2-hour drives only after hour 6, max 10 hrs/day per instructor, dual-control vehicle.</div>`,
    onOpen: (f) => {
      instrCalendar(f, { excludeId: L.id });
      const placeOf = (kind) => { const st = students.find(x => x.id === f.querySelector('[name=student_id]').value); if (!st) return '';
        if (kind === 'home') return st.address ? 'Home: ' + [st.address, st.city, [st.state, st.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ') : '';
        return st.high_school && st.high_school !== 'Home School' ? 'School: ' + st.high_school + (st.state ? ', ' + st.state : '') : ''; };
      f.querySelectorAll('#pdq [data-pu]').forEach(b => b.onclick = () => { if (!f.querySelector('[name=student_id]').value) return toast('Choose the student first', true);
        const pu = placeOf(b.dataset.pu), dr = placeOf(b.dataset.do); f.querySelector('[name=pickup]').value = pu; f.querySelector('[name=dropoff]').value = dr;
        f.querySelectorAll('#pdq .chip').forEach(x => x.classList.toggle('on', x === b));
        if (!pu || !dr) toast(`This student has no ${!placeOf('home') ? 'home address' : 'school'} on file — type it in`, true); });
      const isel = f.querySelector('[name=instructor_id]'); if (isel && isel.tagName==='SELECT') { isel.onchange = () => { const v = defVeh(isel.value); if (v) f.querySelector('[name=vehicle_id]').value = v; };
        f.querySelector('[name=student_id]').addEventListener('change', async (e) => { if (lesson || instructorId) return; const ci = await clsInstr(e.target.value); if (ci) { isel.value = ci; isel.onchange(); } }); } },
    onSubmit: async (d) => {
      const st = students.find(s => s.id === d.student_id); if (!st) throw new Error('Choose a student.'); if (!d.instructor_id) throw new Error('Choose an instructor.');
      const startsAt = toISO(d.date, d.time); const endsAt = new Date(new Date(startsAt).getTime() + Number(d.dur)*60000).toISOString();
      const p = prog[d.student_id];
      if (st.kind === 'driver_ed' && p && !lesson) {
        const after = p.btw_min + Number(d.dur);
        if (after >= 600 && p.first_drive && d.date < addDays(p.first_drive, 35) && !d.override_reason)
          if (!confirm(`NH rule (Saf-C 3110.06): behind-the-wheel can't be completed in under 5 weeks. First drive was ${fmtD(p.first_drive)}, so hour 10 can't be before ${fmtD(addDays(p.first_drive,35))}. Save anyway?`)) return false;
        if (p.btw_week_3h_count >= 1) toast('Heads up: this student already had one week with 3+ drive hours (allowed only once).');
      }
      const row = { student_id: d.student_id, observer_id: d.observer_id || null, instructor_id: d.instructor_id, vehicle_id: d.vehicle_id || null,
        starts_at: startsAt, ends_at: endsAt, pickup: d.pickup || null, dropoff: d.dropoff || null, kind: st.kind === 'private' ? 'private' : 'driver_ed',
        override_reason: d.override_reason || null };
      if (lesson) must(await sb.from('lessons').update(row).eq('id', lesson.id));
      else { const r = must(await sb.from('lessons').insert(row).select().single());
        if (requestId) await sb.from('drive_requests').update({ status:'scheduled', handled_by: d.instructor_id, lesson_id: r.id }).eq('id', requestId);
        // availability blocks stay open for more drives unless this drive fills the whole block
        if (slot && startsAt <= new Date(slot.starts_at).toISOString() && endsAt >= new Date(slot.ends_at).toISOString()) await sb.from('open_slots').update({ status:'booked' }).eq('id', slot.id); }
      toast(lesson ? 'Drive updated' : `Drive scheduled — booking text queued for ${st.kind==='private'?'the driver':'student & parent'}`); route();
    } });
}
async function completeForm(l) {
  const st = localDate(new Date(l.starts_at));
  const t = (d) => new Date(d).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:TZ});
  const routes = S.settings.drive_routes || {};
  const prev = must(await sb.from('lessons').select('hour_no, areas, rating, starts_at, instructor_id').eq('student_id', l.student_id).eq('status','completed').neq('id', l.id).order('starts_at', { ascending:false }).limit(1));
  const guess = l.hour_no || String(Math.min(10, (prev[0] && /^\d+$/.test(prev[0].hour_no||'') ? Number(prev[0].hour_no) + 1 : 1)));
  const dur = durMin(l.starts_at, l.ends_at);
  const order = (h) => { const n = parseFloat(h); return h.includes('&') ? n + 0.5 : n; };
  const allHours = Object.keys(routes).sort((a,b) => order(a) - order(b));
  const fits = (h) => dur > 60 ? h.includes('&') : !h.includes('&');
  const startHour = (dur > 60 ? allHours.find(h => fits(h) && h.startsWith(guess)) : guess) || allHours.find(fits);
  const curRoute = l.description && Object.values(routes).flat().includes(l.description) ? l.description : (routes[startHour]||[])[0];
  const lessonSelect = `<select class="i big-sel" name="route" id="routeSel" required>${allHours.map(h => `<optgroup label="${h.includes('&') ? `Hours ${h} — 2-hour drive` : `Hour ${h}`}${fits(h)?'':' (other length)'}">${(routes[h]||[]).map(r => `<option value="${esc(r)}" data-h="${h}" ${r===curRoute?'selected':''}>${esc(r)}</option>`).join('')}</optgroup>`).join('')}</select>`;
  const sect = (name, label, list, picked, hint='') => `<details class="sect" ${picked.length?'open':''}><summary><b>${label}</b><span class="cnt" data-cnt="${name}">${picked.length?picked.length+' picked':'Tap to choose'}</span></summary>${hint?`<div class="small muted" style="margin:0 0 8px">${hint}</div>`:''}${chips(name, list, picked)}</details>`;
  const chips = (name, list, sel=[]) => `<div class="chipsel" data-name="${name}">${list.map(v => `<label class="cs"><input type="checkbox" value="${esc(v)}" ${sel.includes(v)?'checked':''}><span>${esc(v)}</span></label>`).join('')}</div>`;
  modal({ title:`Log drive — ${sname(l.student)}`, submit:'Save drive', wide:true,
    body:`${prev[0]?.areas?.length ? `<div class="note"><div><b>Work on from last time</b><div class="small">${prev[0].areas.map(esc).join(', ')} <span class="muted">— ${esc(staffName(prev[0].instructor_id))}, ${fmtDs(prev[0].starts_at)}</span></div></div></div>` : ''}
      <div class="step"><span>1</span>What was this drive?</div>
      <label class="f"><span>Driving lesson <small class="muted">— all ${Object.values(routes).flat().length} lessons from the drive sheet, by hour</small></span>${lessonSelect}</label>
      <div class="fr">${inp('start','Actual start', t(l.starts_at), 'time','required')}${inp('end','Actual end', t(l.ends_at), 'time','required')}</div>
      <div class="step"><span>2</span>How did it go?</div>
      ${sect('topics', 'Topics covered', LIST('lesson_topics'), l.topics||[])}
      ${sect('areas', 'Needs more work', LIST('areas_need_work'), l.areas||[], 'The next instructor sees these first')}
      <div class="fr">${sel('rating','Rating', [['','— optional —']].concat(LIST('instructor_ratings').map(x=>[x,x])), l.rating||'')}${sel('misc','Extra activity', [['','— optional —']].concat(LIST('misc_activities').map(x=>[x,x])), l.misc||'')}</div>
      ${txt('note','Private note for staff (optional)','', 'rows="2" placeholder="Students and parents never see this"')}
      <div class="small muted">Use drive time only, not pickup travel.</div>`,
    onOpen: (f) => {

      f.querySelectorAll('.chipsel').forEach(c => c.onchange = () => { const n = c.querySelectorAll('input:checked').length; f.querySelector(`[data-cnt="${c.dataset.name}"]`).textContent = n ? n + ' picked' : 'Tap to choose'; }); },
    onSubmit: async (d, f) => {
      const pick = (n) => [...f.querySelectorAll(`[data-name="${n}"] input:checked`)].map(i => i.value);
      const a = toISO(st, d.start), b = toISO(st, d.end); if (b <= a) throw new Error('End time must be after start.');
      if (!d.route) throw new Error('Choose the driving lesson.');
      d.hour_no = f.querySelector('#routeSel').selectedOptions[0]?.dataset.h || null;
      must(await sb.from('lessons').update({ status:'completed', actual_start:a, actual_end:b, starts_at:a, ends_at:b, hour_no:d.hour_no, description:d.route, route:d.route,
        topics:pick('topics'), areas:pick('areas'), rating:d.rating||null, misc:d.misc||null }).eq('id', l.id));
      if (d.note.trim()) must(await sb.from('lesson_notes').insert({ student_id: l.student_id, lesson_id: l.id, body: d.note, author_id: S.profile.id }));
      toast('Drive saved'); route();
    } });
}


/* manager: pick an instructor (shows how busy they are that day) */
async function pickInstructor({ title, dateISO, current, submit = 'Assign', extra = '', onPick }) {
  const instrs = S.staff.filter(p => p.active && teaches(p));
  let load = {};
  if (dateISO) { const d = localDate(new Date(dateISO)); const ls = must(await sb.from('lessons').select('instructor_id,starts_at,ends_at').eq('status','scheduled').gte('starts_at', toISO(d,'00:00')).lt('starts_at', toISO(addDays(d,1),'00:00')));
    ls.forEach(l => load[l.instructor_id] = (load[l.instructor_id]||0) + durMin(l.starts_at, l.ends_at)); }
  modal({ title, submit, body: `<div class="pick">${instrs.map(p => `<label class="pk"><input type="radio" name="iid" value="${p.id}" ${p.id===current?'checked':''} required><span><b>${esc(p.full_name)}</b>${p.area?`<small>${esc(p.area)}</small>`:''}${dateISO?`<small>${load[p.id]?hrs(load[p.id])+' of drives that day':'free that day'}</small>`:''}</span></label>`).join('')}</div>${extra}`,
    onSubmit: async (d) => { if (!d.iid) throw new Error('Pick an instructor.'); return onPick(d.iid, d); } });
}
async function lessonAction(l, act) {
  if (act === 'complete') return completeForm(l);
  if (act === 'edit') return lessonForm({ lesson: l });
  if (act === 'menu') { const past = new Date(l.ends_at) < new Date();
    const opts = [past?null:['complete','Log drive','p'], ['edit','Change date, time or details',''], isMgr()?['reassign','Give to another instructor','']:null, ['cancel','Cancel drive',''], ['forfeit','Mark as forfeit (no-show / late cancel)','d']].filter(Boolean);
    const m = modal({ title: `${sname(l.student)} — ${fmtDT(l.starts_at)}`, body: `<div class="menu">${opts.map(([a,t,c]) => `<button type="button" class="btn ${c} big" data-ma="${a}">${t}</button>`).join('')}</div>` });
    m.form.querySelectorAll('[data-ma]').forEach(b => b.onclick = () => { m.close(); lessonAction(l, b.dataset.ma); }); return; }
  if (act === 'reassign') return pickInstructor({ title: `Reassign drive — ${sname(l.student)}, ${fmtDT(l.starts_at)}`, dateISO: l.starts_at, current: l.instructor_id, submit: 'Reassign drive',
    extra: `<div class="small muted mt">The vehicle switches to the new instructor's car. NH booking rules (overlaps, 10 hrs/day) are checked.</div>`,
    onPick: async (iid) => { if (iid === l.instructor_id) return; const veh = S.vehicles.find(v => v.instructor_id === iid && v.active)?.id || l.vehicle_id;
      must(await sb.from('lessons').update({ instructor_id: iid, vehicle_id: veh }).eq('id', l.id)); toast(`Drive reassigned to ${staffName(iid)}`); route(); } });
  const hoursOut = (new Date(l.starts_at) - Date.now())/3600000;
  if (act === 'cancel') {
    const late = hoursOut < 24;
    modal({ title:'Cancel drive', submit:'Cancel drive', danger:true,
      body: `${late ? `<div class="alert">This is within 24 hours of the drive. School policy: a late cancellation is a forfeit ($${S.settings.forfeit_fee??130} flat fee). Use “Forfeit” to charge it, or cancel without a charge here.</div>`:''}${txt('reason','Reason','', 'required')}`,
      onSubmit: async (d) => { must(await sb.from('lessons').update({ status:'cancelled', cancelled_at:new Date().toISOString(), cancel_reason:d.reason }).eq('id', l.id)); toast('Drive cancelled'); route(); } });
  }
  if (act === 'forfeit') {
    const fee = Number(S.settings.forfeit_fee ?? 130);
    modal({ title:'Mark as forfeit (no-show / late cancel)', submit:'Mark forfeit', danger:true,
      body: `<p>${esc(sname(l.student))} · ${fmtDT(l.starts_at)}</p>${txt('reason','What happened','', 'required')}<div class="note warn"><div><b>A ${money(fee)} forfeit fee is added automatically.</b><div class="small">No new drives can be booked for this student until a parent pays it.${isMgr()?' Office can waive it on the student\'s Billing tab.':''}</div></div></div>`,
      onSubmit: async (d) => {
        must(await sb.from('lessons').update({ status:'forfeit', cancelled_at:new Date().toISOString(), cancel_reason:d.reason }).eq('id', l.id));
        toast('Marked as forfeit'); route(); } });
  }
}
function driveRow(l, opts={}) {
  const canAct = isMgr() || l.instructor_id === S.profile.id;
  const past = new Date(l.ends_at) < new Date();
  const statusB = { scheduled: past ? '<span class="st amber">Needs log</span>' : '', completed:'<span class="st green">Done</span>', forfeit:'<span class="st red">Forfeit</span>', cancelled:'<span class="st">Cancelled</span>', excused:'<span class="st">Excused</span>' }[l.status] || '';
  const pay = isMgr() ? (S.pay||{})[l.student_id] : null;
  const payTxt = pay && pay.status && pay.status !== 'paid' ? `<span class="st ${pay.status==='partial'?'amber':'red'}">${pay.status==='partial'?'Partly paid':'Not paid'}</span>` : '';
  const who = [l.instructor_id !== S.profile.id || isMgr() ? esc((l.instructor_id ? staffName(l.instructor_id) : (l.instructor_name || ''))) : 'You', l.vehicles?.plate ? esc(l.vehicles.plate) : ''].filter(Boolean).join(' · ');
  const btn = !canAct || l.status !== 'scheduled' ? '' : past
    ? `<button class="btn p" data-l="${l.id}" data-a="complete">Log drive</button><button class="btn g more" data-l="${l.id}" data-a="menu" title="More options">•••</button>`
    : `<button class="btn" data-l="${l.id}" data-a="menu">Options</button>`;
  return `<div class="drv calm"><div class="tm">${fmtT(l.starts_at)}<span>${hrs(durMin(l.starts_at,l.ends_at))}${l.hour_no?` · Hour ${esc(l.hour_no)}`:''}</span></div>
    <div class="inf"><div class="nm"><a href="#/student/${l.student_id}">${esc(sname(l.student))}</a>${townTag(l.student?.city)}${l.student?.kind==='private'?'<span class="st">Private</span>':''}${statusB}${payTxt}</div>
      <div class="s">${who}</div>${placesHtml(l)}
      ${l.observer ? `<div class="s">Observer: <a href="#/student/${l.observer.id}">${esc(sname(l.observer))}</a>${townTag(l.observer.city)}</div>`:''}
      ${l.status==='completed' && l.description ? `<div class="s">${esc(l.description)}${l.areas?.length?` — <span class="muted">work on ${l.areas.map(esc).join(', ')}</span>`:''}</div>`:''}</div>
    ${btn ? `<div class="act">${btn}</div>` : ''}</div>`;
}

function bindDrives(el, lessons) { el.querySelectorAll('[data-l]').forEach(b => b.onclick = () => lessonAction(lessons.find(x => x.id === b.dataset.l), b.dataset.a)); }

/* ================= STAFF PAGES ================= */
const SESS_SEL = '*, classes(id,code,instructor_id,instructor_ids,onboarded_at,locations(name))';
const sessTeacher = (s) => s.taught_by || s.classes?.instructor_id;
const iTeach = (s) => s.taught_by === S.profile.id || (!s.taught_by && (s.classes?.instructor_id === S.profile.id || (s.classes?.instructor_ids||[]).includes(S.profile.id)));
const sessRow = (s, showDate) => `<div class="drv teach" onclick="location.hash='#/class/${s.class_id}/teach/${s.id}'">
    <div class="tm">${fmtTime(s.start_time)}<span>${showDate ? fmtDs(s.date) : hrs(sessMin(s))}</span></div>
    <div class="inf"><div class="b">${ic('book')} Teaching <b>Class ${s.class_no || '?'}</b> · ${esc(classChapters(s.class_no, s.class_id) || s.topic || '')}</div>
      <div class="s">${esc(s.classes?.code||'')} · ${esc(s.classes?.locations?.name||'')} · ${esc(staffName(sessTeacher(s)))}</div></div>
    <div class="act"><span class="btn sm p">${s.date === localDate() ? 'Start class' : 'Open'}</span></div></div>`;

const grouped = (ls) => { let last = ''; return ls.map(l => { const d = fmtDs(l.starts_at); const h = d !== last ? `<div class="day">${d}</div>` : ''; last = d; return h + driveRow(l); }).join(''); };
/* ---------------- Team messages: one internal chat for all staff ---------------- */
// iPhone-style chat (mine on the right in blue, others on the left in grey, each sender's name shown).
// "Team Message" buttons open it and mark everything read. Devices that turn notifications on get a
// push notification for every new team message (send-push edge function).
const teamBadge = () => S.counts.team ? `<span class="tabn red tm-badge">${S.counts.team}</span>` : '<span class="tm-badge"></span>';
function paintTeamBadges() { document.querySelectorAll('.tm-badge').forEach(b => { const n = S.counts.team || 0; b.textContent = n || ''; b.className = n ? 'tabn red tm-badge' : 'tm-badge'; }); }
async function refreshTeam() { if (!isStaff()) return; try { S.counts.team = must(await sb.rpc('team_unread')) || 0; } catch (e) { S.counts.team = 0; } paintTeamBadges(); }
const teamBtn = (id = 'tmb', cls = 'btn') => `<button type="button" class="${cls}" id="${id}" data-team>${ic('chat')}<span>Team Message</span>${teamBadge()}</button>`;
function bindTeamButtons(root = document) { root.querySelectorAll('[data-team]').forEach(b => b.onclick = (e) => { e.preventDefault(); openTeam(); }); }
function teamBubbles(msgs) {
  return msgs.map((m, k) => { const mine = m.sender_id === S.profile.id, prev = msgs[k-1], next = msgs[k+1];
    const gap = !prev || (new Date(m.created_at) - new Date(prev.created_at)) > 3600000;
    const first = gap || prev.sender_id !== m.sender_id, last = !next || next.sender_id !== m.sender_id || (new Date(next.created_at) - new Date(m.created_at)) > 3600000;
    const p = S.staffMap?.[m.sender_id]; const who = mine ? 'You' : `${p?.full_name || 'Staff'}${p ? ' · ' + (ROLE_LABEL[p.role] || '') : ''}`;
    return `${gap ? `<div class="im-time">${fmtDT(m.created_at)}</div>` : ''}${first ? `<div class="im-who ${mine ? 'me' : ''}">${esc(who)}</div>` : ''}<div class="im ${mine ? 'me' : 'them'} ${last ? 'tail' : ''}" title="${esc(fmtDT(m.created_at))}">${esc(m.body)}</div>`; }).join('');
}
async function loadTeam(limit = 200) { const rows = must(await sb.from('team_messages').select('id,sender_id,body,created_at').order('created_at', { ascending:false }).limit(limit)); return rows.reverse(); }
let teamTimer = null;
async function openTeam() {
  if (!isStaff()) return;
  try { await sb.rpc('team_mark_read'); } catch (e) {}
  S.counts.team = 0; paintTeamBadges();
  const m = modal({ title:'Team messages', wide:true, body:`<div class="small muted mb">Everyone on staff sees this chat.</div><div id="tnote"></div>
    <div class="card im-card"><div class="thread im-thread" id="tth"><div class="empty">Loading…</div></div>
    <div class="composer im-compose"><textarea class="i" id="tmb-in" rows="1" placeholder="Message the team" data-nd></textarea><button type="button" class="btn p" id="tms" aria-label="Send">${ic('send')}</button></div></div>` });
  const f = m?.form || document.querySelector('#modal-root form'); const th = f.querySelector('#tth'), inp = f.querySelector('#tmb-in');
  let shown = '';
  const draw = async () => { if (!document.body.contains(th)) { clearInterval(teamTimer); return; }
    const msgs = await loadTeam(); const key = msgs.map(x => x.id).join();
    if (key === shown) return; shown = key; const atBottom = th.scrollHeight - th.scrollTop - th.clientHeight < 60 || !th.dataset.drawn;
    th.innerHTML = msgs.length ? teamBubbles(msgs) : '<div class="empty">No team messages yet. Say hi to everyone!</div>'; th.dataset.drawn = '1';
    if (atBottom) th.scrollTop = th.scrollHeight;
    try { await sb.rpc('team_mark_read'); } catch (e) {} };
  await draw(); clearInterval(teamTimer); teamTimer = setInterval(draw, 8000);
  pushNote(f.querySelector('#tnote'));
  const send = async () => { const body = inp.value.trim(); if (!body) return; inp.value = ''; inp.style.height = '';
    try { must(await sb.from('team_messages').insert({ body, sender_id: S.profile.id })); shown = ''; await draw(); th.scrollTop = th.scrollHeight; } catch (e) { inp.value = body; toast(friendly(e), true); } };
  f.querySelector('#tms').onclick = send;
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
  inp.addEventListener('input', () => { inp.style.height = 'auto'; inp.style.height = Math.min(inp.scrollHeight, 140) + 'px'; });
  setTimeout(() => inp.focus(), 50);
}
// Today: a short preview of the latest team messages (reading the preview doesn't mark them read)
async function teamPreviewCard() {
  let msgs = []; try { msgs = await loadTeam(6); } catch (e) {}
  return `<div class="card mb tm-prev"><div class="hd"><h3>Team messages</h3>${teamBadge()}<span class="sp"></span>${teamBtn('tmb2', 'btn sm p')}</div>
    <div class="bd"><div class="thread im-thread" style="max-height:300px">${msgs.length ? teamBubbles(msgs) : '<div class="empty">No team messages yet.</div>'}</div></div></div>`;
}

/* ---- notifications on this device (Web Push; the app must be installed to the Home Screen on iPhone) ---- */
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const b64ToU8 = (s) => { const p = '='.repeat((4 - s.length % 4) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, c => c.charCodeAt(0)); };
async function swReg() { if (!('serviceWorker' in navigator)) return null; try { return await navigator.serviceWorker.register('/sw.js', { scope: '/' }); } catch (e) { return null; } }
async function pushState() { if (!pushSupported()) return 'unsupported'; if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration('/'); const sub = reg && await reg.pushManager.getSubscription(); return sub && Notification.permission === 'granted' ? 'on' : 'off'; }
async function turnOnPush() {
  const reg = await swReg(); if (!reg) throw new Error('This browser can\'t show notifications.');
  const perm = await Notification.requestPermission(); if (perm !== 'granted') throw new Error('Notifications were not allowed. You can allow them in this device\'s settings.');
  const key = S.settings.vapid_public_key; if (!key) throw new Error('Notifications aren\'t set up yet. Try again in a minute.');
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(key) }); const j = sub.toJSON();
  must(await sb.from('push_subscriptions').upsert({ profile_id: S.profile.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, user_agent: navigator.userAgent.slice(0, 200) }, { onConflict: 'endpoint' }));
}
async function pushNote(el) {
  if (!el) return; const st = await pushState(); const ios = /iPhone|iPad/.test(navigator.userAgent), standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (st === 'on') { el.innerHTML = ''; return; }
  el.innerHTML = st === 'unsupported' ? (ios && !standalone ? `<div class="alert small mb"><span>To get notifications on this iPhone, tap <b>Share → Add to Home Screen</b>, open the app from your Home Screen, then turn them on here.</span></div>` : '')
    : st === 'denied' ? `<div class="alert small mb"><span>Notifications are blocked for this app on this device. Allow them in the browser or phone settings to get team messages.</span></div>`
    : `<div class="alert blue small mb row" style="gap:8px"><span style="flex:1">Get a notification on this device when the team sends a message.</span><button type="button" class="btn sm p" id="pon">Turn on notifications</button></div>`;
  const b = el.querySelector('#pon'); if (b) b.onclick = async () => { b.disabled = true; try { await turnOnPush(); toast('Notifications are on for this device'); el.innerHTML = ''; } catch (e) { toast(friendly(e), true); b.disabled = false; } };
}
swReg();   // notifications need the service worker registered on every load
setInterval(() => { if (S.profile && isStaff() && !document.hidden) refreshTeam(); }, 60000);   // badge stays current while the app is open
// new team message while the app is open (from the service worker) → update badges right away
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.type === 'team') refreshTeam(); });

PAGES.today = async () => {
  await todayMain();
  if (!isStaff()) return;
  const nd = document.getElementById('nd'); if (nd) nd.insertAdjacentHTML('beforebegin', teamBtn('tmb', 'btn'));
  const pg = document.getElementById('pg'); if (pg) pg.insertAdjacentHTML('afterbegin', await teamPreviewCard());
  bindTeamButtons(); refreshTeam();
};
async function todayMain() {
  const pg = shell('Today', `<button class="btn p" id="nd">${ic('plus')}<span class="hide-m">Schedule drive</span></button>`);
  document.getElementById('nd').onclick = () => lessonForm();
  await loadOutline();
  const today = localDate(); const start = toISO(today,'00:00'), end = toISO(addDays(today,1),'00:00');
  let q = sb.from('lessons').select(LESSON_SEL).gte('starts_at', start).lt('starts_at', end).neq('status','cancelled').order('starts_at');
  if (teacherView()) q = q.eq('instructor_id', S.profile.id);
  await loadForf();
  const [lessons, sessions, needLog, alerts, openReq] = await Promise.all([
    q.then(must),
    sb.from('class_sessions').select(SESS_SEL).gte('date', today).lte('date', addDays(today, 7)).order('date').order('start_time').then(must),
    (() => { let x = sb.from('lessons').select(LESSON_SEL).eq('status','scheduled').lt('ends_at', new Date().toISOString()).order('starts_at').limit(20); if (teacherView()) x = x.eq('instructor_id', S.profile.id); return x.then(must); })(),
    licenseAlerts(teacherView()),
    sb.from('drive_requests').select('id', { count:'exact', head:true }).eq('status','open').is('handled_by', null)
  ]);
  const todaySess = sessions.filter(s => s.date === today && (!isInstr() || iTeach(s)));
  const myWeek = sessions.filter(s => iTeach(s) && s.date > today).slice(0, 6);
  // Teacher view (teachers and admins): only what's needed today
  if (teacherView()) {
    const myToday = sessions.filter(s => s.date === today && iTeach(s));
    const nextCls = sessions.find(s => s.date > today && iTeach(s));
    const toLog = needLog.filter(l => !lessons.some(x => x.id === l.id));
    const classCard = (s) => { const dayOne = !s.classes?.onboarded_at && Number(s.class_no || 1) <= 1;
      return `<a class="card hero mb" href="#/class/${s.class_id}/${dayOne ? 'dayone' : 'teach/' + s.id}"><div class="cno big">${s.class_no||'?'}</div>
        <div class="inf"><div class="b">${dayOne ? 'Day one' : 'Class ' + (s.class_no||'?')} · ${fmtTime(s.start_time)}</div><div class="small muted">${esc(s.classes?.locations?.name||'')} · ${esc(dayOne ? 'Onboard your students' : classChapters(s.class_no, s.class_id))}</div></div>
        <span class="btn p">${dayOne ? 'Start onboarding' : 'Start class'}</span></a>`; };
    pg.innerHTML = `${licenseHtml(alerts)}${myToday.map(classCard).join('')}
      ${openReq.count ? `<a class="pill-link mb" href="#/messages/requests">${ic('inbox')}<span>${openReq.count} drive request${openReq.count > 1 ? 's' : ''} waiting</span><span class="sp"></span>›</a>` : ''}
      ${toLog.length ? `<div class="card mb"><div class="hd"><h3>To log</h3><span class="badge amber">${toLog.length}</span></div><div class="bd np tw">${driveTable(toLog.slice(0, 5))}</div></div>` : ''}
      <div class="card mb"><div class="hd"><h3>My drives today</h3></div><div class="bd np tw">${driveTable(lessons, [], { dayLabel:false, empty:'No drives today.' })}</div></div>
      ${nextCls ? `<a class="pill-link" href="#/class/${nextCls.class_id}/${nextCls.classes?.onboarded_at || Number(nextCls.class_no || 1) > 1 ? 'teach/' + nextCls.id : 'dayone'}">${ic('book')}<span>Next class: ${fmtDs(nextCls.date)} · ${nextCls.classes?.onboarded_at || Number(nextCls.class_no || 1) > 1 ? 'Class ' + (nextCls.class_no||'?') : 'Day one'} · ${esc(nextCls.classes?.code||'')}</span><span class="sp"></span>›</a>` : ''}`;
    bindDrives(pg, lessons.concat(toLog)); return;
  }
  pg.innerHTML = `${licenseHtml(alerts)}
    <div class="grid g4 stats mb">
      <a class="card stat" href="#/schedule"><div class="l">${isInstr()?'My drives today':'Drives today'}</div><div class="v">${lessons.length}</div><div class="s">${hrs(lessons.reduce((a,l)=>a+durMin(l.starts_at,l.ends_at),0))} behind the wheel</div></a>
      <a class="card stat" href="#/messages/requests"><div class="l">Drive requests waiting</div><div class="v" style="color:${openReq.count?'var(--red)':'inherit'}">${openReq.count||0}</div><div class="s">Open the inbox →</div></a>
      <div class="card stat"><div class="l">${isInstr()?'I teach today':'Classes today'}</div><div class="v">${todaySess.length}</div><div class="s">${todaySess.map(s=>'Class '+s.class_no).join(', ')||'None'}</div></div>
      <a class="card stat" href="#/students?need=1"><div class="l">Students who need drives</div><div class="v">→</div><div class="s">Find students near you</div></a>
    </div>
    ${needLog.length ? `<div class="card mb"><div class="hd"><h3>${isInstr()?'Drives you still need to log':'Drives waiting to be logged'}</h3><span class="badge amber">${needLog.length}</span><span class="sp"></span>${needLog.length>4?`<button class="btn sm g" id="shall">Show all</button>`:''}</div><div class="bd np tw" id="nl">${driveTable(needLog.slice(0,4))}</div></div>`:''}
    <div class="card mb"><div class="hd"><h3>${isInstr()?'My day':'Today'}</h3><span class="small muted">${fmtD(today)}</span><span class="sp"></span><a class="btn sm" href="#/schedule">Full schedule</a></div><div class="bd np tw">${driveTable(lessons, todaySess, { dayLabel:false, empty:'Nothing scheduled today.' })}</div></div>
    <div class="card"><div class="hd"><h3>${isInstr()?'My next classes to teach':'Classes this week'}</h3></div><div class="bd np tw">${driveTable([], (isInstr() ? myWeek : sessions.filter(s => s.date > today).slice(0,8)), { empty:'No classes coming up.' })}</div></div>`;
  const sa = pg.querySelector('#shall'); if (sa) sa.onclick = () => { pg.querySelector('#nl').innerHTML = driveTable(needLog); sa.remove(); bindDrives(pg.querySelector('#nl'), needLog); };
  bindDrives(pg, lessons.concat(needLog));
}


/* ---------- spreadsheet-style drive table (used on Schedule, Today, Student) ---------- */
async function loadForf() { if (!isStaff()) return {}; try { const r = must(await sb.rpc('forfeits_due')); S.forf = Object.fromEntries(r.map(x => [x.student_id, Number(x.amount)])); } catch (e) { S.forf = S.forf || {}; } return S.forf; }
const forfFlag = (sid) => isStaff() && S.forf && S.forf[sid] ? `<div class="ff">⚠ Forfeit fee unpaid · ${money(S.forf[sid])}</div>` : '';
const lessonName = (l) => { const r = (l.description || l.route || '').replace(/^\s*[\d&]+\s*-\s*/, ''); return r; };
function lessonCells(l) {
  const canAct = isMgr() || l.instructor_id === S.profile.id;
  const past = new Date(l.ends_at) < new Date();
  const st = { scheduled: past ? ['amber','Needs log'] : ['blue','Scheduled'], completed:['green','Done'], forfeit:['red','Forfeit'], cancelled:['','Cancelled'], excused:['','Excused'] }[l.status] || ['', l.status];
  const pay = isMgr() ? (S.pay||{})[l.student_id] : null;
  const payTxt = pay && pay.status && pay.status !== 'paid' && pay.status !== 'none' ? `<div class="sub ${pay.status==='partial'?'amber':'red'}">${pay.status==='partial'?'Partly paid':'Not paid'}</div>` : '';
  const act = !canAct || l.status !== 'scheduled' ? '' : past
    ? `<button class="btn sm p" data-l="${l.id}" data-a="complete">Log drive</button><button class="btn sm g more" data-l="${l.id}" data-a="menu" title="More">•••</button>`
    : `<button class="btn sm" data-l="${l.id}" data-a="menu">Options</button>`;
  return `<td class="c-time"><b>${fmtT(l.starts_at)}</b><div class="sub">${hrs(durMin(l.starts_at,l.ends_at))}</div></td>
    <td class="c-who"><a class="b" href="#/student/${l.student_id}">${esc(sname(l.student))}</a>${l.student?.kind==='private'?' <span class="tag">Private</span>':''}<div class="sub">${townTag(l.student?.city)||'&nbsp;'}</div>${placesHtml(l)}${forfFlag(l.student_id)}</td>
    <td class="c-les">${l.hour_no?`<b>Hour ${esc(l.hour_no)}</b>`:'<span class="muted nil">—</span>'}${lessonName(l)?`<div class="sub">${esc(lessonName(l))}</div>`:''}</td>
    <td class="c-ins">${esc(l.instructor_id === S.profile.id && !isMgr() ? 'You' : (l.instructor_id ? staffName(l.instructor_id) : (l.instructor_name || '')))}${l.vehicles?.plate?`<div class="sub">${esc(l.vehicles.plate)}</div>`:''}</td>
    <td class="c-obs">${l.observer ? `<a href="#/student/${l.observer.id}">${esc(sname(l.observer))}</a><div class="sub">${townTag(l.observer.city)}</div>` : '<span class="muted nil">—</span>'}</td>
    <td class="c-st"><span class="st ${st[0]}">${st[1]}</span>${payTxt}</td>
    <td class="c-act">${act}</td>`;
}
function sessCells(s) {
  return `<td class="c-time"><b>${fmtTime(s.start_time)}</b><div class="sub">${hrs(sessMin(s))}</div></td>
    <td class="c-who"><a class="b" href="#/class/${s.class_id}">${ic('book')} Class ${s.class_no||'?'}</a><div class="sub">${esc(s.classes?.code||'')}</div></td>
    <td class="c-les"><b>${esc(classChapters(s.class_no, s.class_id)||s.topic||'')}</b><div class="sub">Classroom</div></td>
    <td class="c-ins">${esc(staffName(sessTeacher(s)))}${s.taught_by && s.taught_by !== s.classes?.instructor_id ? '<div class="sub amber">Substitute</div>':''}</td>
    <td class="c-obs c-room">${esc(s.classes?.locations?.name||'')}</td>
    <td class="c-st"><span class="st purple">Class</span></td>
    <td class="c-act"><a class="btn sm" href="#/class/${s.class_id}/attendance/${s.id}">Attendance</a></td>`;
}
function driveTable(lessons, sessions = [], { days = null, empty = 'Nothing scheduled.', dayLabel = true } = {}) {
  const items = lessons.map(l => ({ t: new Date(l.starts_at), d: localDate(new Date(l.starts_at)), l }))
    .concat(sessions.map(s => ({ t: new Date(toISO(s.date, (s.start_time||'00:00').slice(0,5))), d: s.date, s })))
    .sort((a,b) => a.t - b.t);
  const dl = days || [...new Set(items.map(i => i.d))];
  const head = `<thead><tr><th>Time</th><th>Student</th><th>Lesson</th><th>Instructor</th><th>Observer / room</th><th>Status</th><th></th></tr></thead>`;
  let body = '';
  dl.forEach(d => { const its = items.filter(i => i.d === d);
    if (dayLabel) { const nd = its.filter(i => i.l && i.l.status !== 'cancelled').length, nc = its.filter(i => i.s).length;
      body += `<tr class="dayrow ${d===localDate()?'today':''}"><td colspan="7">${d===localDate()?'Today · ':''}${fmtDs(d)}<span>${nd} drive${nd===1?'':'s'}${nc?` · ${nc} class${nc===1?'':'es'}`:''}</span></td></tr>`; }
    const acc = (l) => l.status === 'scheduled' ? (new Date(l.ends_at) < new Date() ? 'amber' : 'blue') : ({ completed:'green', forfeit:'red' }[l.status] || 'grey');
    body += its.map(i => `<tr class="${i.s?'sess ac-purple':'ac-'+acc(i.l)} ${i.l && i.l.status==='cancelled'?'dim':''}">${i.s ? sessCells(i.s) : lessonCells(i.l)}</tr>`).join('');

  });
  return items.length || days ? `<table class="t stack tbl drv-t">${head}<tbody>${body}</tbody></table>` : `<div class="empty">${empty}</div>`;
}

PAGES.schedule = async () => {
  const pg = shell(teacherView() ? 'My Schedule' : 'Scheduled drives', `<button class="btn p" id="nd">${ic('plus')}<span class="hide-m">Schedule drive</span></button>`);
  document.getElementById('nd').onclick = () => lessonForm();
  await loadOutline();
  const params = new URLSearchParams(location.hash.split('?')[1]||'');
  const monday = mondayOf(params.get('w') || localDate());
  // admin/office see everyone; instructor logins start on their own drives and can switch to anyone (i=all)
  const who0 = params.get('i') ?? (S.profile.role === 'instructor' ? S.profile.id : ''); const who = who0 === 'all' ? '' : who0;
  let q = sb.from('lessons').select(LESSON_SEL).gte('starts_at', toISO(monday,'00:00')).lt('starts_at', toISO(addDays(monday,7),'00:00')).order('starts_at');
  if (who) q = q.eq('instructor_id', who);
  const [lessons, sessions] = await Promise.all([ q.then(must), sb.from('class_sessions').select(SESS_SEL).gte('date', monday).lte('date', addDays(monday,6)).order('start_time').then(must), loadForf() ]);
  const sess = who ? sessions.filter(s => sessTeacher(s) === who || (!s.taught_by && (s.classes?.instructor_ids||[]).includes(who))) : sessions;
  const instrs = S.staff.filter(p => p.active && teaches(p));
  const go = (w, i) => location.hash = `#/schedule?w=${w}&i=${i}`;
  const days = [...Array(7)].map((_,i) => addDays(monday,i));
  pg.innerHTML = `<div class="row mb">
      <button class="btn sm" id="pw">${ic('left')}</button><b>${fmtD(monday)} – ${fmtD(addDays(monday,6))}</b><button class="btn sm" id="nw">${ic('right')}</button><button class="btn sm" id="tw">This week</button>
      <span class="sp"></span><a class="btn sm" href="#/slots">${ic('plus')}Availability</a><select class="i" id="who" style="width:auto"><option value="all">Everyone</option>${instrs.map(p=>`<option value="${p.id}" ${p.id===who?'selected':''}>${p.id===S.profile.id?'Just me':esc(p.full_name)}</option>`).join('')}</select></div>
    <div class="card"><div class="bd np tw">${driveTable(lessons, sess, { days })}</div></div>
    <div class="row small muted mt"><span><i class="dot" style="background:var(--blue)"></i>Scheduled</span><span><i class="dot" style="background:var(--amber)"></i>Needs log</span><span><i class="dot" style="background:var(--green)"></i>Done</span><span><i class="dot" style="background:var(--red)"></i>Forfeit</span><span><i class="dot" style="background:#7c3aed"></i>Class</span></div>`;
  pg.querySelector('#pw').onclick = () => go(addDays(monday,-7), who);
  pg.querySelector('#nw').onclick = () => go(addDays(monday,7), who);
  pg.querySelector('#tw').onclick = () => go(localDate(), who);
  pg.querySelector('#who').onchange = (e) => go(monday, e.target.value);
  bindDrives(pg, lessons);
};

/* ---------- inbox: drive requests + conversations ---------- */
async function requestsView(el) {
  const prog = await progressMap();
  const [reqs] = await Promise.all([ sb.from('drive_requests').select('*, students(id,first_name,last_name,kind,class_id,city,classes(code,instructor_id)), lessons(starts_at,ends_at,instructor_id), open_slots(id,starts_at,ends_at,instructor_id)').eq('status','open').order('created_at').then(must), loadForf() ]);
  const open = reqs.filter(r => isMgr() || !r.handled_by || r.handled_by === S.profile.id);
  const towns = [...new Set(open.map(r => r.students?.city).filter(Boolean))].sort();
  let town = '';
  const kindL = { book:'Wants a drive', change:'Change request', cancel:'Cancel request' };
  const draw = () => {
    const list = open.filter(r => !town || r.students?.city === town).filter(r => isMgr() || !r.open_slots || r.open_slots.instructor_id === S.profile.id).sort((a,b) => (b.preferred_instructor_id===S.profile.id) - (a.preferred_instructor_id===S.profile.id));
    el.innerHTML = `<div class="chips mb"><button class="chip ${!town?'on':''}" data-t="">All towns <span>${open.length}</span></button>${towns.map(t => `<button class="chip ${town===t?'on':''}" data-t="${esc(t)}"><i class="dot" style="background:${townColor(t)}"></i>${esc(t)} <span>${open.filter(r=>r.students?.city===t).length}</span></button>`).join('')}</div>
      <div class="card"><div class="bd np tw">${list.length ? `<table class="t stack tbl req-t"><thead><tr><th>Student</th><th>Wants</th><th>When they're free</th><th>Progress</th><th>Sent</th><th></th></tr></thead><tbody>${list.map(r => { const p = prog[r.student_id] || {}; const mine = r.handled_by === S.profile.id; const pref = r.preferred_instructor_id;
        const kind = r.open_slots ? 'Your open spot' : kindL[r.kind];
        return `<tr class="${pref===S.profile.id || r.open_slots?.instructor_id===S.profile.id ? 'pref' : ''}">
          <td class="c-who"><a class="b" href="#/student/${r.student_id}">${esc(sname(r.students))}</a><div class="sub">${townTag(r.students?.city)||'&nbsp;'}</div>${forfFlag(r.student_id)}</td>
          <td><span class="st ${r.kind==='cancel'?'red':r.kind==='change'?'amber':'blue'}">${r.open_slots && r.open_slots.instructor_id!==S.profile.id ? 'Open spot' : kind}</span>
            ${pref?`<div class="sub ${pref===S.profile.id?'green':''}">${pref===S.profile.id?'★ Asked for you':'Prefers '+esc(staffName(pref))}</div>`:''}
            ${r.handled_by && r.handled_by!==S.profile.id?`<div class="sub amber">Taken by ${esc(staffName(r.handled_by))}</div>`:''}${mine && teacherView()?'<div class="sub green">Yours</div>':''}</td>
          <td class="c-msg">${r.open_slots ? `<b>${fmtDT(r.open_slots.starts_at)} – ${fmtT(r.open_slots.ends_at)}</b>${r.open_slots.instructor_id!==S.profile.id?`<div class="sub">${esc(staffName(r.open_slots.instructor_id))}'s spot</div>`:''}` : r.lessons ? `<b>Drive ${fmtDT(r.lessons.starts_at)}</b><div class="sub">with ${esc(staffName(r.lessons.instructor_id))}</div>` : ''}${r.availability && !r.open_slots ? `<div>${esc(r.availability)}</div>`:''}${r.message?`<div class="sub">${esc(r.message)}</div>`:''}</td>
          <td><div class="sub">${r.students?.kind==='private'?'Private driver':esc(r.students?.classes?.code||'')}</div>Drove <b>${hrs(p.btw_min)}</b>/10h<div class="sub">Observed ${hrs(p.obs_min)}/6h</div></td>
          <td class="c-time"><b>${fmtDs(r.created_at)}</b></td>
          <td class="c-act">${r.kind==='book' ? `<button class="btn sm p" data-take="${r.id}">${mine||isMgr()?'Schedule it':'I\'ll take it'}</button>` : `<button class="btn sm p" data-o="${r.id}">Open drive</button>`}${isMgr() && r.kind==='book'?`<button class="btn sm" data-as="${r.id}">${r.handled_by?'Reassign':'Assign'}</button>`:''}${isMgr()?`<button class="btn sm g" data-c="${r.id}">Close</button>`:''}</td></tr>`; }).join('')}</tbody></table>` : '<div class="empty">No drive requests right now.</div>'}</div></div>
      <p class="small muted">Requests from every student come here. Pick the ones near you (look for your town's color). Once you take one, it disappears for everyone else.</p>`;
    el.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { town = b.dataset.t; draw(); });
    el.querySelectorAll('[data-take]').forEach(b => b.onclick = async () => { const r = reqs.find(x => x.id === b.dataset.take);
      if (!r.handled_by && !isMgr()) { const up = await sb.from('drive_requests').update({ handled_by:S.profile.id, claimed_at:new Date().toISOString() }).eq('id', r.id).is('handled_by', null).select();
        if (!up.data?.length) { toast('Someone just took this one.', true); return route(); } r.handled_by = S.profile.id; }
      lessonForm({ studentId: r.student_id, requestId: r.id, instructorId: r.handled_by || r.open_slots?.instructor_id || undefined, slot: r.open_slots || undefined }); });
    el.querySelectorAll('[data-o]').forEach(b => b.onclick = async () => { const r = reqs.find(x => x.id === b.dataset.o);
      const l = must(await sb.from('lessons').select(LESSON_SEL).eq('id', r.lesson_id).single());
      await sb.from('drive_requests').update({ status:'closed', handled_by:S.profile.id }).eq('id', r.id);
      if (r.kind === 'cancel') lessonAction(l, 'cancel'); else lessonForm({ lesson: l }); });
    el.querySelectorAll('[data-as]').forEach(b => b.onclick = () => { const r = reqs.find(x => x.id === b.dataset.as);
      pickInstructor({ title: `Assign ${sname(r.students)}'s request`, current: r.handled_by || r.preferred_instructor_id, submit: 'Assign',
        extra: `<label class="chk mt"><input type="checkbox" name="now"> Schedule the drive now (otherwise it goes to their inbox to schedule)</label>`,
        onPick: async (iid, d) => { must(await sb.from('drive_requests').update({ handled_by: iid, claimed_at: new Date().toISOString() }).eq('id', r.id));
          if (d.now) { setTimeout(() => lessonForm({ studentId: r.student_id, requestId: r.id, instructorId: iid }), 50); } else { toast(`Assigned to ${staffName(iid)}`); route(); } } }); });
    el.querySelectorAll('[data-c]').forEach(b => b.onclick = async () => { must(await sb.from('drive_requests').update({ status:'closed', handled_by:S.profile.id }).eq('id', b.dataset.c)); toast('Request closed'); route(); });
  };
  draw();
}


/* ---------- "Just ask": instructor open spots ---------- */
/* ---------- instructor availability (0029): instructors add blocks one date at a time — bookable or "just ask" ---------- */
const AV_MODE = { book: ['Book me', 'Staff can book drives into it · students send a request'], ask: ['Just ask', 'Students text you first to ask for the time'] };
const smsLink = (phone, body) => { const d = String(phone || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return d.length === 10 ? `sms:+1${d}?&body=${encodeURIComponent(body)}` : ''; };
const hm2 = (iso) => { const [h, m] = new Date(iso).toLocaleTimeString('en-GB', { hour:'2-digit', minute:'2-digit', timeZone:TZ }).split(':').map(Number); return h * 60 + m; };
/* Week calendar of instructors' availability (+ booked drives for staff), built to stay readable with 10+ instructors.
   Staff on a wide screen: one row per instructor × one column per day, compact chips, "+N more" per cell.
   Phones: one day at a time. Scope: Mine / My classroom / All (or one instructor), plus "Open times only".
   opts: { staff: bool, onBook(slot), onRequest(slot), onAsk(slot), only: instructorId } */
const tShort = (a, b) => { const f = (iso) => { const m = hm2(iso), h = Math.floor(m / 60), mm = m % 60; return { t: `${(h + 11) % 12 + 1}${mm ? ':' + String(mm).padStart(2, '0') : ''}`, ap: h < 12 ? 'a' : 'p' }; };
  const x = f(a), y = f(b); return x.ap === y.ap ? `${x.t}–${y.t}${y.ap}` : `${x.t}${x.ap}–${y.t}${y.ap}`; };
const shortName = (s) => s ? `${s.first_name} ${(s.last_name || '')[0] || ''}.` : 'Drive';
// the parts of an availability block still free after that instructor's booked drives (at least 1 hour each)
function freeParts(o, drives, minMin = 60) {
  let parts = [[+new Date(o.starts_at), +new Date(o.ends_at)]];
  drives.filter(l => l.instructor_id === o.instructor_id).forEach(l => { const a = +new Date(l.starts_at), b = +new Date(l.ends_at);
    parts = parts.flatMap(([s, e]) => (b <= s || a >= e) ? [[s, e]] : [[s, a], [b, e]].filter(([x, y]) => y > x)); });
  const s0 = +new Date(o.starts_at), e0 = +new Date(o.ends_at);
  return parts.filter(([s, e]) => e - s >= minMin * 60000).map(([s, e]) => ({ ...o, starts_at: new Date(s).toISOString(), ends_at: new Date(e).toISOString(), partial: s !== s0 || e !== e0 }));
}
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
// instructors who teach at the same classroom locations as me (active / upcoming classes)
async function myRoomInstructors() {
  const me = S.profile.id;
  const cls = must(await sb.from('classes').select('location_id,instructor_id,instructor_ids').in('status', ['active','upcoming']));
  const mine = new Set(cls.filter(c => c.instructor_id === me || (c.instructor_ids || []).includes(me)).map(c => c.location_id).filter(Boolean));
  const ids = new Set([me]); cls.filter(c => mine.has(c.location_id)).forEach(c => [c.instructor_id, ...(c.instructor_ids || [])].filter(Boolean).forEach(i => ids.add(i)));
  return { ids, rooms: [...mine].map(id => S.locations?.find(l => l.id === id)?.name).filter(Boolean) };
}
async function availCalendar(el, opts = {}) {
  const me = S.profile.id, key = (k) => `av_${k}_${me}`;
  const canMine = opts.staff && teaches(S.profile);
  let wk = mondayOf(localDate()), who = opts.only || '';
  let scope = opts.only ? 'one' : !opts.staff ? 'all' : lsGet(key('scope'), canMine && !isMgr() ? 'mine' : 'all');
  if (!canMine && (scope === 'mine' || scope === 'room')) scope = 'all';
  let openOnly = opts.staff && lsGet(key('open'), '0') === '1';
  let day = null; const expanded = new Set(); let room = null;
  const phone = () => window.matchMedia('(max-width:700px)').matches;
  const draw = async () => {
    const from = toISO(wk, '00:00'), to = toISO(addDays(wk, 7), '00:00');
    if (!el.innerHTML) el.innerHTML = '<div class="small muted">Loading…</div>';
    let slots = [], drives = [];
    try {
      if (opts.staff) {
        [slots, drives] = await Promise.all([
          sb.from('open_slots').select('*').gte('ends_at', from).lt('starts_at', to).neq('status', 'closed').order('starts_at').then(must),
          sb.from('lessons').select('id,instructor_id,starts_at,ends_at,status,pickup,student:students!lessons_student_id_fkey(first_name,last_name,city),observer:students!lessons_observer_id_fkey(first_name,last_name)').eq('status', 'scheduled').gte('starts_at', from).lt('starts_at', to).order('starts_at').then(must) ]);
        if (scope === 'room' && !room) room = await myRoomInstructors();
      } else {
        slots = (must(await sb.rpc('portal_open_slots'))).filter(o => o.starts_at >= from && o.starts_at < to);
      }
    } catch (e) { el.innerHTML = `<div class="small red">${esc(friendly(e))}</div>`; return; }
    const allInstr = opts.staff ? S.staff.filter(p => p.active && teaches(p)).map(p => [p.id, p.full_name]) : [...new Map(slots.map(o => [o.instructor_id, o.instructor]))];
    const inScope = scope === 'one' ? new Set([who]) : scope === 'mine' ? new Set([me]) : scope === 'room' ? room.ids : null;
    const keep = (id) => !inScope || inScope.has(id);
    const vSlots = slots.filter(o => keep(o.instructor_id)), vDrives = drives.filter(l => keep(l.instructor_id));
    const nameOf = (id) => opts.staff ? staffName(id) : (slots.find(o => o.instructor_id === id)?.instructor || '');
    const days = [...Array(7)].map((_, i) => addDays(wk, i)), today = localDate();
    // every chip, by instructor and day
    const items = {}; const put = (id, ds, x) => ((items[id] = items[id] || {})[ds] = (items[id][ds] || [])).push(x);
    let nOpen = 0, nAsk = 0;
    vSlots.forEach(o => {
      const parts = opts.staff ? freeParts(o, drives) : (o.status === 'booked' ? [] : [o]);
      parts.forEach(w => { const ds = localDate(new Date(w.starts_at)); if (w.mode === 'ask') nAsk++; else nOpen++;
        put(o.instructor_id, ds, { t: hm2(w.starts_at), kind: w.mode === 'ask' ? 'ask' : 'book', slot: w,
          label: tShort(w.starts_at, w.ends_at), what: w.mode === 'ask' ? '💬 Ask' : opts.staff ? 'Open' : 'Available',
          tip: `${nameOf(o.instructor_id)} · ${fmtDs(w.starts_at)} ${fmtT(w.starts_at)} – ${fmtT(w.ends_at)}${o.area ? ' · ' + o.area : ''}${o.note ? ' · ' + o.note : ''}${w.partial ? ' (rest of the block is booked)' : ''}` }); });
    });
    if (opts.staff && !openOnly) vDrives.forEach(l => put(l.instructor_id, localDate(new Date(l.starts_at)), { t: hm2(l.starts_at), kind: 'drv',
      label: tShort(l.starts_at, l.ends_at), what: shortName(l.student),
      tip: `${staffName(l.instructor_id)} · ${fmtDs(l.starts_at)} ${fmtT(l.starts_at)} – ${fmtT(l.ends_at)} · ${sname(l.student)}${l.student?.city ? ' (' + l.student.city + ')' : ''}${l.observer ? ' · observer ' + sname(l.observer) : ''}` }));
    Object.values(items).forEach(d => Object.values(d).forEach(a => a.sort((x, y) => x.t - y.t)));
    const rowIds = (inScope ? [...inScope] : allInstr.map(([id]) => id)).filter(id => allInstr.some(([x]) => x === id) || items[id]);
    rowIds.sort((a, b) => (a === me ? -1 : b === me ? 1 : 0) || nameOf(a).localeCompare(nameOf(b)));
    const shown = rowIds.filter(id => items[id] || scope === 'mine' || scope === 'one'), hidden = rowIds.length - shown.length;
    const chip = (x) => `<button type="button" class="avc ${x.kind}" ${x.slot ? `data-sl="${x.slot.id}" data-s="${x.slot.starts_at}" data-e="${x.slot.ends_at}"` : 'tabindex="-1"'} title="${esc(x.tip)}"><b>${x.label}</b> ${esc(x.what)}</button>`;
    const cell = (id, ds, max = 3) => { const a = items[id]?.[ds] || []; const k = id + ds, open = expanded.has(k) || a.length <= max + 1;
      return a.length ? (open ? a : a.slice(0, max)).map(chip).join('') + (open ? '' : `<button type="button" class="avmore" data-x="${k}">+${a.length - max} more</button>`) : '<span class="avnone">·</span>'; };
    const nDrv = vDrives.length;
    // controls
    const seg = opts.staff && !opts.only ? `<div class="seg avscope">${[canMine && ['mine','Mine'], canMine && ['room','My classroom'], ['all','All']].filter(Boolean).map(([k, l]) => `<button type="button" class="${scope === k ? 'on' : ''}" data-sc="${k}">${l}</button>`).join('')}</div>` : '';
    const pick = opts.only ? '' : `<select class="i avwho" id="avwho"><option value="">${opts.staff ? 'One instructor…' : 'All instructors'}</option>${allInstr.map(([id, n]) => `<option value="${id}" ${scope === 'one' && id === who ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
    const tog = opts.staff ? `<label class="avtog"><input type="checkbox" id="avopen" ${openOnly ? 'checked' : ''}> Open times only</label>` : '';
    const head = `<div class="avhead"><button type="button" class="btn sm g" data-wk="-7" aria-label="Previous week">‹</button><b>Week of ${fmtDs(wk)}</b><button type="button" class="btn sm g" data-wk="7" aria-label="Next week">›</button>
        ${wk !== mondayOf(today) ? '<button type="button" class="btn sm g" data-wk="0">This week</button>' : ''}<span class="sp"></span>${seg}${pick}${tog}</div>
      <div class="avkey small muted"><span><i class="k book"></i>${opts.staff ? 'Open — tap to book' : 'Available — tap to request'}</span><span><i class="k ask"></i>Just ask — tap to ${opts.staff ? 'book after checking' : 'text the instructor'}</span>${opts.staff && !openOnly ? '<span><i class="k drv"></i>Drive booked</span>' : ''}
        <span class="sp"></span><span><b>${nOpen}</b> open${nAsk ? ` · <b>${nAsk}</b> just ask` : ''}${opts.staff ? ` · <b>${nDrv}</b> drives booked` : ''}${scope === 'room' && room?.rooms.length ? ` · ${esc(room.rooms.join(', '))}` : ''}</span></div>`;
    let body;
    if (!shown.length) body = `<div class="empty">${scope === 'mine' ? 'Nothing on your calendar this week. Add your free times under Availability.' : opts.staff ? 'No availability or drives this week.' : 'No instructor has posted open times this week. Send a request instead.'}</div>`;
    else if (phone()) {
      if (!day || !days.includes(day)) day = days.includes(today) ? today : days[0];
      const cnt = (ds) => shown.reduce((n, id) => n + (items[id]?.[ds] || []).filter(x => x.kind !== 'drv').length, 0);
      body = `<div class="avdays">${days.map(ds => { const c = cnt(ds); return `<button type="button" class="${ds === day ? 'on' : ''} ${ds < today ? 'past' : ''}" data-day="${ds}"><span>${fmtDs(ds).split(',')[0]}</span><b>${Number(ds.slice(8))}</b><i>${c ? c + ' open' : ''}</i></button>`; }).join('')}</div>
        <div class="avlist">${shown.filter(id => items[id]?.[day]).map(id => `<div class="avlrow"><div class="avln">${esc(nameOf(id))}</div><div class="avlc">${cell(id, day, 99)}</div></div>`).join('') || `<div class="empty">Nothing ${openOnly ? 'open ' : ''}on ${fmtDs(day)}.</div>`}</div>`;
    } else {
      body = `<div class="avgw"><div class="avgrid"><div class="avgc corner">${opts.staff ? 'Instructor' : ''}</div>${days.map(ds => `<div class="avgc dh ${ds === today ? 'today' : ''} ${ds < today ? 'past' : ''}">${fmtDs(ds).replace(/,.*/, '')} <b>${Number(ds.slice(8))}</b></div>`).join('')}
        ${shown.map(id => `<div class="avgc nm ${id === me ? 'me' : ''}">${esc(nameOf(id))}${id === me ? ' <span class="muted">(you)</span>' : ''}</div>${days.map(ds => `<div class="avgc cl ${ds === today ? 'today' : ''} ${ds < today ? 'past' : ''}">${cell(id, ds)}</div>`).join('')}`).join('')}</div></div>`;
    }
    el.innerHTML = head + body + (hidden ? `<div class="small muted" style="margin-top:6px">${hidden} instructor${hidden === 1 ? ' has' : 's have'} nothing${openOnly ? ' open' : ''} this week (not shown).</div>` : '');
    el.querySelectorAll('[data-wk]').forEach(b => b.onclick = () => { const n = Number(b.dataset.wk); wk = n === 0 ? mondayOf(today) : addDays(wk, n); day = null; expanded.clear(); draw(); });
    el.querySelectorAll('[data-sc]').forEach(b => b.onclick = () => { scope = b.dataset.sc; lsSet(key('scope'), scope); draw(); });
    const ws = el.querySelector('#avwho'); if (ws) ws.onchange = () => { if (ws.value) { who = ws.value; scope = 'one'; } else { scope = opts.staff ? lsGet(key('scope'), 'all') : 'all'; if (scope === 'one') scope = 'all'; } draw(); };
    const tg = el.querySelector('#avopen'); if (tg) tg.onchange = () => { openOnly = tg.checked; lsSet(key('open'), openOnly ? '1' : '0'); draw(); };
    el.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { expanded.add(b.dataset.x); draw(); });
    el.querySelectorAll('[data-day]').forEach(b => b.onclick = () => { day = b.dataset.day; draw(); });
    el.querySelectorAll('[data-sl]').forEach(b => b.onclick = () => { const o0 = slots.find(x => x.id === b.dataset.sl); if (!o0) return;
      const o = { ...o0, starts_at: b.dataset.s, ends_at: b.dataset.e };
      if (o.mode === 'ask' && opts.onAsk) return opts.onAsk(o);
      if (opts.staff && opts.onBook) return opts.onBook(o);
      if (!opts.staff && opts.onRequest) return opts.onRequest(o); });
  };
  let lastPhone = phone(); const onResize = () => { if (!el.isConnected) return window.removeEventListener('resize', onResize); if (phone() !== lastPhone) { lastPhone = phone(); draw(); } };
  window.addEventListener('resize', onResize);
  await draw();
}

/* Book a drive starting from the student: only open times that fit, best matches first —
   ① the student's class instructors ② instructors who drive near the student's town ③ everyone else. */
async function findTimes(st, cls) {
  const now = new Date(), from = now.toISOString(), to = new Date(+now + 21 * 864e5).toISOString();
  let slots, drives, mine;
  try {
    [slots, drives, mine] = await Promise.all([
      sb.from('open_slots').select('*').gte('ends_at', from).lt('starts_at', to).in('status', ['open','asked']).order('starts_at').then(must),
      sb.from('lessons').select('instructor_id,starts_at,ends_at').eq('status', 'scheduled').gte('ends_at', from).lt('starts_at', to).then(must),
      sb.from('lessons').select('starts_at').eq('status', 'scheduled').gte('starts_at', from).or(`student_id.eq.${st.id},observer_id.eq.${st.id}`).then(must) ]);
  } catch (e) { return toast(friendly(e), true); }
  const busyDays = new Set(mine.map(l => localDate(new Date(l.starts_at))));
  const classIds = new Set([cls?.instructor_id, ...(cls?.instructor_ids || [])].filter(Boolean));
  const roomIds = new Set();
  if (cls?.location_id) { try { must(await sb.from('classes').select('instructor_id,instructor_ids').eq('location_id', cls.location_id).in('status', ['active','upcoming'])).forEach(c => [c.instructor_id, ...(c.instructor_ids || [])].filter(Boolean).forEach(i => roomIds.add(i))); } catch {} }
  const town = (st.city || '').toLowerCase();
  const near = (o) => !!town && ((o.area || '').toLowerCase().includes(town) || (S.staffMap[o.instructor_id]?.area || '').toLowerCase().includes(town));
  const wins = slots.flatMap(o => freeParts(o, drives)).filter(w => new Date(w.ends_at) - Math.max(+now, +new Date(w.starts_at)) >= 3600e3)
    .map(w => ({ ...w, starts_at: new Date(Math.max(+now + 15 * 60e3, +new Date(w.starts_at))).toISOString() }))
    .filter(w => !busyDays.has(localDate(new Date(w.starts_at))) && S.staffMap[w.instructor_id]?.active !== false)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const groups = [
    ['Their class instructor' + (classIds.size > 1 ? 's' : ''), wins.filter(w => classIds.has(w.instructor_id))],
    [town ? `Near ${st.city} or same classroom` : 'Same classroom', wins.filter(w => !classIds.has(w.instructor_id) && (near(w) || roomIds.has(w.instructor_id)))],
    ['Other instructors', wins.filter(w => !classIds.has(w.instructor_id) && !near(w) && !roomIds.has(w.instructor_id))] ];
  const total = wins.length;
  const row = (w) => `<div class="ftrow"><div class="ftw"><b>${fmtDs(w.starts_at)}</b> <span>${fmtT(w.starts_at)} – ${fmtT(w.ends_at)}</span></div>
      <div class="fti">${esc(staffName(w.instructor_id))}${w.area ? `<span class="muted"> · ${esc(w.area)}</span>` : ''}${w.mode === 'ask' ? ' <span class="st amber">Just ask — check first</span>' : ''}${near(w) && classIds.has(w.instructor_id) ? ' <span class="st green">Near home</span>' : ''}</div>
      <button type="button" class="btn sm p" data-bk="${w.id}|${w.starts_at}|${w.ends_at}">Book</button></div>`;
  const body = `<div class="ftst"><b>${esc(sname(st))}</b>${st.city ? ` · ${townTag(st.city)}` : ''}${busyDays.size ? `<span class="small muted"> · already driving ${[...busyDays].sort().map(fmtDs).join(', ')} (one drive a day)</span>` : ''}</div>
    ${total ? groups.filter(([, a]) => a.length).map(([t, a], gi) => `<div class="ftg"><div class="fth">${esc(t)} <span class="muted">· ${a.length}</span></div>
      ${a.slice(0, 5).map(row).join('')}${a.length > 5 ? `<div class="ftmore" hidden>${a.slice(5).map(row).join('')}</div><button type="button" class="btn sm g" data-more>Show ${a.length - 5} more</button>` : ''}</div>`).join('')
      : '<div class="empty">No open times in the next 3 weeks. Pick a time yourself below, or ask an instructor to add availability.</div>'}
    <div class="ftfoot"><button type="button" class="btn" id="ftany">${ic('cal')}Pick another time</button></div>`;
  modal({ title: 'Book a drive', wide: true, body,
    onOpen: (f, closeModal) => {
      f.querySelectorAll('[data-more]').forEach(b => b.onclick = () => { b.previousElementSibling.hidden = false; b.remove(); });
      f.querySelectorAll('[data-bk]').forEach(b => b.onclick = () => { const [id, s, e] = b.dataset.bk.split('|'); const o = slots.find(x => x.id === id); closeModal();
        lessonForm({ slot: { ...o, starts_at: s, ends_at: e }, studentId: st.id, instructorId: o.instructor_id }); });
      f.querySelector('#ftany').onclick = () => { closeModal(); lessonForm({ studentId: st.id, instructorId: teacherView() ? S.profile.id : undefined }); };
    } });
}
// student: "Just ask" opens a text to the instructor
function askInstructor(o, s) {
  const first = String(o.instructor || '').split(' ')[0];
  const body = `Hi ${first}, this is ${S.profile.full_name}${s ? ` (${sname(s)})` : ''} from ${SN()}. Are you able to take me for a drive ${fmtDs(o.starts_at)} between ${fmtT(o.starts_at)} and ${fmtT(o.ends_at)}?`;
  const link = smsLink(o.phone, body);
  if (!link) return toast(`${o.instructor} has no cell number on file — send a request instead.`, true);
  location.href = link;
}

PAGES.slots = async () => {
  const mgr = isMgr();
  const pg = shell(mgr ? 'Instructor availability' : 'My availability', `<button class="btn p" id="ns">${ic('plus')}<span class="hide-m">Add availability</span></button>`);
  let q = sb.from('open_slots').select('*').gte('ends_at', new Date().toISOString()).order('starts_at');
  if (!mgr) q = q.eq('instructor_id', S.profile.id);
  const [slots, asks] = await Promise.all([ q.then(must), sb.from('drive_requests').select('slot_id, students(first_name,last_name)').not('slot_id','is',null).eq('status','open').then(must) ]);
  const askers = (id) => asks.filter(a => a.slot_id === id).map(a => sname(a.students));
  const stLbl = { open:['blue','Open'], asked:['amber','Student asked'], booked:['green','Booked'], closed:['','Closed'] };
  pg.innerHTML = `<div class="note"><div><b>When can you drive?</b><div class="small">Add each date and time you're free to drive. <b>Book me</b>: teachers and the office can book drives into it, and students can send a request. <b>Just ask</b>: students see it and tap to text you first. Students see everyone's availability in their app.</div></div></div>
    <div class="card mb"><div class="hd"><h3>${mgr ? 'Everyone’s availability' : 'Your availability'}</h3></div><div class="bd np tw">${slots.length ? `<table class="t stack tbl"><thead><tr><th>Date</th><th>Time</th>${mgr?'<th>Instructor</th>':''}<th>Type</th><th>Area / note</th><th>Status</th><th></th></tr></thead><tbody>${slots.map(o => `<tr><td class="c-time"><b>${fmtDs(o.starts_at)}</b></td><td>${fmtT(o.starts_at)} – ${fmtT(o.ends_at)}<div class="sub">${hrs(durMin(o.starts_at,o.ends_at))}</div></td>${mgr?`<td>${esc(staffName(o.instructor_id))}</td>`:''}<td><span class="st ${o.mode==='ask'?'amber':'green'}">${AV_MODE[o.mode||'book'][0]}</span></td><td>${esc(o.area||'')}${o.note?`<div class="sub">${esc(o.note)}</div>`:''}</td><td><span class="st ${stLbl[o.status][0]}">${stLbl[o.status][1]}</span>${askers(o.id).length?`<div class="sub">${esc(askers(o.id).join(', '))}</div>`:''}</td><td class="c-act">${askers(o.id).length?'<a class="btn sm p" href="#/messages">See request</a>':''}${o.status!=='booked'?`<button class="btn sm" data-mode="${o.id}">${o.mode==='ask'?'Make bookable':'Make “just ask”'}</button><button class="btn sm" data-del="${o.id}">Remove</button>`:''}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No availability added yet. Tap “Add availability” for each date you can drive.</div>'}</div></div>
    <div class="card"><div class="hd"><h3>Week view</h3></div><div class="bd" id="avcal"></div></div>`;
  pg.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { try { must(await sb.from('open_slots').delete().eq('id', b.dataset.del)); toast('Removed'); route(); } catch(e) { toast(friendly(e), true); } });
  pg.querySelectorAll('[data-mode]').forEach(b => b.onclick = async () => { const o = slots.find(x => x.id === b.dataset.mode); try { must(await sb.from('open_slots').update({ mode: o.mode === 'ask' ? 'book' : 'ask' }).eq('id', o.id)); toast('Changed'); route(); } catch(e) { toast(friendly(e), true); } });
  availCalendar(pg.querySelector('#avcal'), { staff:true, only: mgr ? '' : S.profile.id, onBook: (o) => lessonForm({ slot:o, instructorId:o.instructor_id }), onAsk: (o) => lessonForm({ slot:o, instructorId:o.instructor_id }) });
  document.getElementById('ns').onclick = () => { const me = S.staffMap[S.profile.id] || {};
    modal({ title:'Add availability', body:`${mgr?sel('instructor_id','Instructor', S.staff.filter(p=>p.active&&teaches(p)).map(p=>[p.id,p.full_name]), teacherView()?S.profile.id:''):''}
      <div class="fr3">${inp('date','Date', addDays(localDate(),1), 'date','required')}${inp('start','From', '15:00', 'time','required step="900"')}${inp('end','Until', '18:00', 'time','required step="900"')}</div>
      <div class="b small mb">How should students get this time?</div>
      <div class="seg mb" id="avm"><a class="on" data-m="book">${AV_MODE.book[0]}</a><a data-m="ask">${AV_MODE.ask[0]}</a></div><input type="hidden" name="mode" value="book"><div class="small muted mb" id="avmh">${AV_MODE.book[1]}</div>
      ${inp('area','Area (where you\'ll be)', me.area||'', 'text','placeholder="Exeter / Hampton"')}${inp('note','Note for students (optional)', '', 'text','placeholder="Can pick up from school"')}
      ${chk('again','Add another date after saving', false)}`,
      onOpen: (f) => f.querySelectorAll('#avm a').forEach(a => a.onclick = () => { f.querySelectorAll('#avm a').forEach(x => x.classList.toggle('on', x === a)); f.querySelector('[name=mode]').value = a.dataset.m; f.querySelector('#avmh').textContent = AV_MODE[a.dataset.m][1]; }),
      submit:'Save', onSubmit: async (d) => { const a = toISO(d.date, d.start), b = toISO(d.date, d.end); if (b <= a) throw new Error('End time must be after start.');
        if (d.date < localDate()) throw new Error('Pick today or a future date.');
        must(await sb.from('open_slots').insert({ instructor_id: d.instructor_id || S.profile.id, starts_at:a, ends_at:b, area:d.area||null, note:d.note||null, mode: d.mode === 'ask' ? 'ask' : 'book' }));
        toast(`Added ${fmtDs(d.date)} ${fmtT(a)}–${fmtT(b)}`); if (d.again) { route(); setTimeout(() => document.getElementById('ns')?.click(), 300); } else route(); } }); };
};

/* ---------- school calendar (0029): every class night, color-coded by location; staff add make-up students ---------- */
const locColor = (lid) => (S.locations.find(l => l.id === lid)?.color) || '#64748b';
PAGES.calendar = async (ym) => {
  const pg = shell('School calendar');
  const today = localDate(); const month = /^\d{4}-\d{2}$/.test(ym || '') ? ym : today.slice(0, 7);
  const [y, mo] = month.split('-').map(Number); const first = `${month}-01`, next = mo === 12 ? `${y + 1}-01-01` : `${y}-${String(mo + 1).padStart(2, '0')}-01`;
  const [sess, mk] = await Promise.all([
    sb.from('class_sessions').select('id,class_id,date,start_time,end_time,class_no,taught_by,classes(id,code,location_id,instructor_id,instructor_ids,curriculum_version_id,status)').gte('date', first).lt('date', next).order('date').order('start_time').then(must),
    sb.from('makeup_bookings').select('id,session_id,student_id,status,note,students(id,first_name,last_name,class_id,classes(code))').eq('status','booked').then(must) ]);
  sess.forEach(x => { if (x.classes) CLASS_VER[x.classes.id] = x.classes.curriculum_version_id; });
  await loadOutline();
  const mkOf = (sid) => mk.filter(m => m.session_id === sid);
  const locs = S.locations.filter(l => l.active || sess.some(x => x.classes?.location_id === l.id));
  const label = new Date(y, mo - 1, 15).toLocaleDateString('en-US', { month:'long', year:'numeric' });
  const shift = (n) => { const d = new Date(y, mo - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
  const block = (x, big) => { const c = x.classes || {}; const lc = locColor(c.location_id), loc = S.locations.find(l => l.id === c.location_id)?.name || ''; const n = mkOf(x.id).length;
    return `<button type="button" class="sblk ${big ? 'big' : ''}" data-s="${x.id}" style="--lc:${lc}"><span class="tm">${fmtTime(x.start_time)}–${fmtTime(x.end_time)}</span><b>${esc(loc)}</b>
      <span>${esc(c.code || '')} · Class ${x.class_no || '?'}${big ? ` · ${esc(classChapters(x.class_no, c.id))}` : ''}</span><span class="sub">${esc(staffName(sessTeacher(x)))}${n ? ` · +${n} make-up` : ''}</span></button>`; };
  const firstDow = (new Date(y, mo - 1, 1).getDay() + 6) % 7, nd = new Date(y, mo, 0).getDate();
  const cells = []; for (let i = 0; i < firstDow; i++) cells.push('<div class="scd pad"></div>');
  for (let d = 1; d <= nd; d++) { const ds = `${month}-${String(d).padStart(2, '0')}`;
    cells.push(`<div class="scd ${ds === today ? 'today' : ''} ${ds < today ? 'past' : ''}"><span class="dn">${d}</span>${sess.filter(x => x.date === ds).map(x => block(x)).join('')}</div>`); }
  const days = [...new Set(sess.map(x => x.date))];
  pg.innerHTML = `<div class="row mb"><a class="btn sm g" href="#/calendar/${shift(-1)}">‹</a><b style="font-size:1.1em">${label}</b><a class="btn sm g" href="#/calendar/${shift(1)}">›</a>${month !== today.slice(0,7) ? `<a class="btn sm g" href="#/calendar">Today</a>` : ''}<span class="sp"></span><span class="small muted">Tap a class to see it or add a make-up student</span></div>
    <div class="legend mb">${locs.map(l => `<span><i style="background:${esc(l.color || '#64748b')}"></i>${esc(l.name)}</span>`).join('')}</div>
    <div class="card scal-wrap"><div class="scal"><div class="scw">${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d => `<span>${d}</span>`).join('')}</div><div class="scg">${cells.join('')}</div></div></div>
    <div class="slist">${days.length ? days.map(ds => `<div class="sday ${ds === today ? 'today' : ''}"><div class="avdh">${fmtD(ds)}</div>${sess.filter(x => x.date === ds).map(x => block(x, true)).join('')}</div>`).join('') : '<div class="empty">No classes this month.</div>'}</div>`;
  pg.querySelectorAll('[data-s]').forEach(b => b.onclick = () => sessionModal(sess.find(x => x.id === b.dataset.s), mkOf(b.dataset.s)));
};
function sessionModal(x, mks) {
  const c = x.classes || {}, loc = S.locations.find(l => l.id === c.location_id)?.name || '';
  const future = x.date >= localDate();
  modal({ title: `${loc} · ${c.code}`, submit: 'Close', wide: true,
    body: `<div class="tonight"><div class="cno big" style="background:${esc(locColor(c.location_id))}">${x.class_no || '?'}</div><div><div class="b" style="font-size:1.15em">${esc(classChapters(x.class_no, c.id) || 'No chapters set')}</div>
        <div class="small muted">${fmtD(x.date)} · ${fmtTime(x.start_time)}–${fmtTime(x.end_time)} · taught by ${esc(staffName(sessTeacher(x)))}</div></div></div>
      <div class="row mt"><a class="btn sm" href="#/class/${c.id}/attendance/${x.id}" data-go>Open attendance</a><a class="btn sm g" href="#/class/${c.id}/sessions" data-go>Class syllabus</a></div>
      <h3 class="mt">Make-up students</h3>
      <div id="mkl">${mks.length ? mks.map(m => `<div class="row mkrow"><span class="grow"><b>${esc(sname(m.students))}</b> <span class="small muted">from ${esc(m.students?.classes?.code || '')}</span>${m.note ? `<div class="small muted">${esc(m.note)}</div>` : ''}</span>${future ? `<button type="button" class="btn sm" data-cx="${m.id}">Remove</button>` : ''}</div>`).join('') : '<div class="small muted">None booked.</div>'}</div>
      ${future ? `<div class="b small mt">Add a make-up student</div><input class="i" id="mq" placeholder="Type a student's name…"><div id="mr" class="mt"></div>
        <div class="small muted">They'll be on this night's roster with a Make-up badge, take the same quiz (graded into their own record), see it on their schedule, and get a reminder text.</div>` : '<div class="small muted mt">This night has passed — record make-ups on its Attendance screen.</div>'}`,
    onOpen: (f, close) => {
      f.querySelectorAll("[data-go]").forEach(a => a.addEventListener('click', close));
      f.querySelectorAll('[data-cx]').forEach(b => b.onclick = async () => { try { must(await sb.rpc('cancel_makeup', { p_id: b.dataset.cx })); toast('Removed'); close(); route(); } catch (e) { toast(friendly(e), true); } });
      const q = f.querySelector('#mq'); if (!q) return;
      q.oninput = async () => { const t = q.value.trim().replace(/[%,()]/g, ''); if (t.length < 2) { f.querySelector('#mr').innerHTML = ''; return; }
        const r = must(await sb.from('students').select('id,first_name,last_name,city,class_id,status,classes(code,curriculum_version_id)').or(`first_name.ilike.%${t}%,last_name.ilike.%${t}%`).neq('class_id', c.id).eq('kind','driver_ed').limit(8));
        f.querySelector('#mr').innerHTML = r.map(s => `<button type="button" class="btn sm mb" data-add="${s.id}">${esc(sname(s))} · ${esc(s.classes?.code || 'no class')}</button> `).join('') || '<div class="small muted">No match.</div>';
        f.querySelectorAll('[data-add]').forEach(b => b.onclick = async () => { const s = r.find(z => z.id === b.dataset.add);
          if (s.classes) CLASS_VER[s.class_id] = s.classes.curriculum_version_id;
          if (verOf(s.class_id) !== verOf(c.id) && !confirm(`${sname(s)} follows a different curriculum (${verName(verOf(s.class_id))}). Book the make-up anyway?`)) return;
          try { must(await sb.rpc('book_makeup', { p_session: x.id, p_student: s.id })); toast(`${sname(s)} booked for ${fmtDs(x.date)} — reminder text queued`); close(); route(); } catch (e) { toast(friendly(e), true); } }); };
    }, onSubmit: () => {} });
}

/* ---------- text messages (outbox) ---------- */
PAGES.texts = async () => {
  const pg = shell('Text messages');
  const rows = must(await sb.from('outbox').select('*').eq('channel','sms').order('created_at', { ascending:false }).limit(150));
  const live = S.settings.texts_live === true;
  const K = { booked:'Drive booked', remind48:'48-hour reminder', remind24:'24-hour reminder', invite:'Login invite' };
  const stc = { queued:'blue', sent:'green', failed:'red', skipped:'' };
  pg.innerHTML = `<div class="note ${live?'':'warn'}"><div><b>Texting is ${live?'ON':'OFF'}</b><div class="small">${live ? 'Texts go out instantly through the school\'s GHL number the moment a drive is booked or a reminder is due.' : 'Texts are created and queued (you can read them below) but nothing is sent until GHL is connected and Admin turns texting on.'}</div></div>${isAdmin()?`<button class="btn sm ${live?'':'p'}" id="tl">${live?'Turn off':'Turn on'}</button>`:''}</div>
    <div class="card mb"><div class="bd"><div class="row"><b>Sending number</b><span class="sp"></span>${isAdmin()?`<input class="i" id="fromn" style="max-width:220px" placeholder="Default number" value="${esc(S.settings.sms_from_number||'')}"><button class="btn sm" id="savef">Save</button>`:`<span>${esc(S.settings.sms_from_number||'GHL default number')}</span>`}</div><div class="small muted mt">Must be a number in the school's GHL account that is attached to the approved A2P campaign. Leave empty to use the account's default number. Only families marked "agreed to drive texts" get texts.</div></div></div>
    <div class="card mb"><div class="bd small"><b>When texts go out</b><div class="tl3"><div><b>When a drive is booked</b><span>Student</span></div><div><b>48 hours before</b><span>Student · can request a change or cancel in the app</span></div><div><b>24 hours before</b><span>Student · includes a one-tap forfeit link ($${S.settings.forfeit_fee??130} fee)</span></div><div><b>Forfeit, pay link, receipt</b><span>Whoever pays (parent, or the student for adults and private drives)</span></div></div></div></div>
    <div class="card"><div class="bd np tw">${rows.length ? `<table class="t stack tbl"><thead><tr><th>Created</th><th>Type</th><th>To</th><th>Message</th><th>Status</th></tr></thead><tbody>${rows.map(r => `<tr><td class="c-time"><b>${fmtDs(r.created_at)}</b><div class="sub">${fmtT(r.created_at)}</div></td><td>${esc(K[r.kind]||r.kind||'')}</td><td>${esc(r.to_address)}</td><td class="c-msg">${esc(r.body)}</td><td><span class="st ${stc[r.status]||''}">${esc(r.status)}</span>${r.error?`<div class="sub red">${esc(r.error)}</div>`:''}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No texts yet.</div>'}</div></div>`;
  const sf = pg.querySelector('#savef'); if (sf) sf.onclick = async () => { const v = pg.querySelector('#fromn').value.trim(); const d = v.replace(/\D/g,'');
    if (v && !(d.length === 10 || (d.length === 11 && d[0] === '1'))) return toast('Enter a 10-digit US number', true);
    const val = v ? '+1' + d.slice(-10) : null;
    try { must(await sb.from('settings').upsert({ key:'sms_from_number', value: val, updated_at:new Date().toISOString() })); S.settings.sms_from_number = val; toast('Sending number saved'); route(); } catch (e) { toast(friendly(e), true); } };
  const tl = pg.querySelector('#tl'); if (tl) tl.onclick = async () => {
    if (!live && !confirm('Turn texting ON? Real texts will go to students and parents (GHL charges per message). Make sure GHL is connected first.')) return;
    try { must(await sb.from('settings').upsert({ key:'texts_live', value: !live, updated_at:new Date().toISOString() })); S.settings.texts_live = !live; route(); } catch (e) { toast(friendly(e), true); } };
};


/* ======================= DOCUMENTS ======================= */
const REQ_DOCS = () => { const v = S.settings.required_documents; return Array.isArray(v) && v.length ? v : [{key:'birth_cert',label:'Birth certificate / proof of age'},{key:'policy',label:'Signed school policies'},{key:'contract',label:'School contract'},{key:'family_10h',label:'10 hours with family form'},{key:'consent',label:'Parent / guardian consent form'}]; };
const DOC_FLAG = { birth_cert:'birth_cert', policy:'policy', contract:'contract_signed', family_10h:'family_10h' };
const EXTRA_DOC = { final_exam:'Final exam (graded)', prior_hours:'Prior hours letter / certificate' };
const DEFAULT_PROGRAMS = [{key:'weeknight',name:'Weeknight',price:945},{key:'weekend',name:'Weekend',price:995},{key:'sunday',name:'Sunday Night',price:1045},{key:'summer',name:'Summer',price:945},{key:'accelerated',name:'Accelerated',price:1145}];
const PROGRAMS = () => (Array.isArray(S.settings.programs) && S.settings.programs.length ? S.settings.programs : DEFAULT_PROGRAMS);
const progName = (k) => (PROGRAMS().find(p => p.key === k) || {}).name || (k ? k[0].toUpperCase() + k.slice(1) : '');
const SCHOOL = () => ({ name: SN(), phone: SP() });
async function shrinkImage(file, max = 1800, q = 0.82) {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file;
  try { const bmp = await createImageBitmap(file); const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', q)); return blob ? new File([blob], (file.name||'photo').replace(/\.\w+$/,'') + '.jpg', { type:'image/jpeg' }) : file;
  } catch (e) { return file; }
}
/* ---- photos of documents → clean PDFs (CamScanner-style) ----
   1. find the sheet of paper and its four corners (works when the photo is tilted or taken at an angle),
   2. straighten it into a flat rectangle (perspective correction),
   3. clean it up: remove shadows and uneven light so the paper is white and the ink is crisp (colour kept),
   4. save it as a one-page PDF that looks like a scan.
   Used automatically for every document photo (putFile), and by the Admin tool that converts photos on file. */
const DOC_BUCKETS = ['student-docs', 'class-docs', 'school-docs', 'teach-resources'];
const isPhoto = (f) => /^image\//.test(f?.type || '') && f.type !== 'image/gif';
function findPageCorners(c) {
  const W = c.width, H = c.height, sw = 320, sh = Math.max(2, Math.round(320 * H / W));
  const s = document.createElement('canvas'); s.width = sw; s.height = sh; const sg = s.getContext('2d', { willReadFrequently: true });
  sg.filter = 'blur(2px)'; sg.drawImage(c, 0, 0, sw, sh); const d = sg.getImageData(0, 0, sw, sh).data, N = sw * sh;
  const L = new Uint8Array(N), hist = new Uint32Array(256);
  const sat = new Uint8Array(N);
  for (let i = 0; i < N; i++) { const r = d[i*4], g2 = d[i*4+1], b2 = d[i*4+2]; const v = (0.299 * r + 0.587 * g2 + 0.114 * b2) | 0; L[i] = v; hist[v]++; sat[i] = Math.max(r, g2, b2) - Math.min(r, g2, b2); }
  // Otsu threshold: paper (bright) vs background
  let sum = 0; for (let v = 0; v < 256; v++) sum += v * hist[v]; let sB = 0, wB = 0, best = 0, T = 128;
  for (let v = 0; v < 256; v++) { wB += hist[v]; if (!wB) continue; const wF = N - wB; if (!wF) break; sB += v * hist[v]; const mB = sB / wB, mF = (sum - sB) / wF, b = wB * wF * (mB - mF) ** 2; if (b > best) { best = b; T = v; } }
  // paper is bright and nearly colourless; skin, wood and fabric are tinted — leave them out
  for (let i = 0; i < N; i++) if (sat[i] > 38) L[i] = 0;
  // biggest bright region that touches the middle of the photo = the page
  const lab = new Int32Array(N).fill(-1); let bestSize = 0, bestId = -1; const stack = []; let id = 0;
  for (let st = 0; st < N; st++) { if (L[st] <= T || lab[st] !== -1) continue; let n = 0; stack.push(st); lab[st] = id;
    while (stack.length) { const p = stack.pop(); n++; const x = p % sw, y = (p / sw) | 0;
      if (x > 0 && lab[p-1] === -1 && L[p-1] > T) { lab[p-1] = id; stack.push(p-1); } if (x < sw-1 && lab[p+1] === -1 && L[p+1] > T) { lab[p+1] = id; stack.push(p+1); }
      if (y > 0 && lab[p-sw] === -1 && L[p-sw] > T) { lab[p-sw] = id; stack.push(p-sw); } if (y < sh-1 && lab[p+sw] === -1 && L[p+sw] > T) { lab[p+sw] = id; stack.push(p+sw); } }
    if (n > bestSize) { bestSize = n; bestId = id; } id++; }
  if (bestSize < N * 0.2) return null;
  // corners = the region's extreme points along the diagonals
  let tl = [0,0,1e9], tr = [0,0,-1e9], br = [0,0,-1e9], bl = [0,0,-1e9];
  for (let p = 0; p < N; p++) { if (lab[p] !== bestId) continue; const x = p % sw, y = (p / sw) | 0;
    if (x + y < tl[2]) tl = [x, y, x + y]; if (x - y > tr[2]) tr = [x, y, x - y]; if (x + y > br[2]) br = [x, y, x + y]; if (y - x > bl[2]) bl = [x, y, y - x]; }
  const k = W / sw, q = [tl, tr, br, bl].map(([x, y]) => [x * k, y * k]);
  const area = Math.abs(q.reduce((a, [x, y], i) => { const [x2, y2] = q[(i + 1) % 4]; return a + x * y2 - x2 * y; }, 0)) / 2;
  if (area < W * H * 0.2 || area > W * H * 0.985) return null;   // no clear page edge — keep the whole photo
  return q;
}
// homography that maps the output rectangle (0,0)-(w,h) onto the page's corners in the photo
function homography(w, h, q) {
  const src = [[0,0],[w,0],[w,h],[0,h]], A = [], b = [];
  for (let i = 0; i < 4; i++) { const [x, y] = src[i], [u, v] = q[i];
    A.push([x, y, 1, 0, 0, 0, -u*x, -u*y]); b.push(u); A.push([0, 0, 0, x, y, 1, -v*x, -v*y]); b.push(v); }
  for (let i = 0; i < 8; i++) { let m = i; for (let r = i + 1; r < 8; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
    [A[i], A[m]] = [A[m], A[i]]; [b[i], b[m]] = [b[m], b[i]];
    for (let r = 0; r < 8; r++) { if (r === i) continue; const f = A[r][i] / A[i][i]; for (let cc = i; cc < 8; cc++) A[r][cc] -= f * A[i][cc]; b[r] -= f * b[i]; } }
  return b.map((v, i) => v / A[i][i]);
}
function warpPage(c, q) {
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let w = Math.round(Math.max(dist(q[0], q[1]), dist(q[3], q[2]))), h = Math.round(Math.max(dist(q[0], q[3]), dist(q[1], q[2])));
  const k = Math.min(1, 2200 / Math.max(w, h)); w = Math.round(w * k); h = Math.round(h * k);
  const H = homography(w, h, q), sd = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data, SW = c.width, SH = c.height;
  const o = document.createElement('canvas'); o.width = w; o.height = h; const og = o.getContext('2d'); const out = og.createImageData(w, h), od = out.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const den = H[6] * x + H[7] * y + 1, u = (H[0] * x + H[1] * y + H[2]) / den, v = (H[3] * x + H[4] * y + H[5]) / den;
    const x0 = Math.min(SW - 2, Math.max(0, u | 0)), y0 = Math.min(SH - 2, Math.max(0, v | 0)), fx = Math.min(1, Math.max(0, u - x0)), fy = Math.min(1, Math.max(0, v - y0));
    const i00 = (y0 * SW + x0) * 4, i10 = i00 + 4, i01 = i00 + SW * 4, i11 = i01 + 4, oi = (y * w + x) * 4;
    for (let ch = 0; ch < 3; ch++) od[oi + ch] = (sd[i00+ch] * (1-fx) + sd[i10+ch] * fx) * (1-fy) + (sd[i01+ch] * (1-fx) + sd[i11+ch] * fx) * fy;
    od[oi + 3] = 255; }
  og.putImageData(out, 0, 0); return o;
}
// shadow / uneven-light removal: divide by a blurred "paper" estimate, then crisp the ink (colour kept)
function cleanScan(c) {
  const w = c.width, h = c.height, g = c.getContext('2d', { willReadFrequently: true });
  const bw = Math.max(8, Math.round(w / 12)), bh = Math.max(8, Math.round(h / 12)); const b = document.createElement('canvas'); b.width = bw; b.height = bh;
  const bg = b.getContext('2d', { willReadFrequently: true }); bg.drawImage(c, 0, 0, bw, bh);
  // paper estimate: brightest nearby value (ink removed), then smoothed
  let p = bg.getImageData(0, 0, bw, bh); const mx = new Uint8ClampedArray(p.data);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const o = (y * bw + x) * 4; for (let ch = 0; ch < 3; ch++) { let m = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const yy = Math.min(bh-1, Math.max(0, y+dy)), xx = Math.min(bw-1, Math.max(0, x+dx)); m = Math.max(m, p.data[(yy*bw+xx)*4+ch]); } mx[o+ch] = m; } }
  p.data.set(mx); bg.putImageData(p, 0, 0);
  const big = document.createElement('canvas'); big.width = w; big.height = h; const gg = big.getContext('2d', { willReadFrequently: true });
  gg.filter = 'blur(' + Math.round(w / 40) + 'px)'; gg.imageSmoothingQuality = 'high'; gg.drawImage(b, 0, 0, w, h);
  const P = gg.getImageData(0, 0, w, h).data, im = g.getImageData(0, 0, w, h), d = im.data;
  for (let i = 0; i < d.length; i += 4) for (let ch = 0; ch < 3; ch++) {
    let v = d[i+ch] / Math.max(40, P[i+ch]); v = v >= 0.93 ? 1 : Math.pow(Math.max(0, v / 0.93), 1.6); d[i+ch] = v * 255; }
  // gentle saturation lift so stamps and coloured ink stay readable
  for (let i = 0; i < d.length; i += 4) { const l = 0.299 * d[i] + 0.587 * d[i+1] + 0.114 * d[i+2]; for (let ch = 0; ch < 3; ch++) d[i+ch] = Math.max(0, Math.min(255, l + (d[i+ch] - l) * 1.25)); }
  g.putImageData(im, 0, 0); return c;
}
// remove things that aren't part of the document: fingers/thumbs holding the page and bits of table or background
// at the edges. Skin-coloured or dark solid areas that touch the edge of the page are painted white; thin lines and
// text are left alone (they disappear in the "opening" step), and coloured content in the middle of the page is kept.
function removeIntruders(raw, page) {
  const W = raw.width, H = raw.height, sw = 400, sh = Math.max(2, Math.round(400 * H / W)), N = sw * sh;
  const s = document.createElement('canvas'); s.width = sw; s.height = sh; const sg = s.getContext('2d', { willReadFrequently: true }); sg.drawImage(raw, 0, 0, sw, sh);
  const d = sg.getImageData(0, 0, sw, sh).data, lum = new Uint8Array(N), hist = new Uint32Array(256);
  for (let i = 0; i < N; i++) { lum[i] = (0.299 * d[i*4] + 0.587 * d[i*4+1] + 0.114 * d[i*4+2]) | 0; hist[lum[i]]++; }
  let acc = 0, paper = 230; for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > N * 0.25) { paper = v; break; } }
  let m = new Uint8Array(N);
  for (let i = 0; i < N; i++) { const r = d[i*4], g = d[i*4+1], b = d[i*4+2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const skin = r > 70 && g > 30 && b > 15 && r > g && r > b && mx - mn > 32 && r - g > 12;
    const dark = lum[i] < paper * 0.66; m[i] = skin || dark ? 1 : 0; }
  // fast square erode/dilate (separable: rows then columns)
  const pass = (src, r, isMin, horiz) => { const out = new Uint8Array(N);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) { let v = isMin ? 1 : 0;
      for (let t = -r; t <= r; t++) { const xx = horiz ? x + t : x, yy = horiz ? y : y + t; const inb = xx >= 0 && xx < sw && yy >= 0 && yy < sh;
        const b = inb ? src[yy*sw+xx] : (isMin ? 0 : 0); if (isMin && !b) { v = 0; break; } if (!isMin && b) { v = 1; break; } }
      out[y*sw+x] = v; } return out; };
  const morph = (src, r, mode) => pass(pass(src, r, mode === 'erode', true), r, mode === 'erode', false);
  const m0 = m;
  m = morph(m, 3, 'erode');                    // text and thin lines vanish
  m = morph(m, 3, 'dilate');                   // solid blobs return
  const lab = new Int32Array(N).fill(-1), stack = [], keep = new Uint8Array(N); let id = 0;
  for (let st = 0; st < N; st++) { if (!m[st] || lab[st] !== -1) continue; const px = []; let edge = false; stack.push(st); lab[st] = id;
    while (stack.length) { const p = stack.pop(); px.push(p); const x = p % sw, y = (p / sw) | 0; if (x < 3 || y < 3 || x > sw - 4 || y > sh - 4) edge = true;
      for (const q of [p-1, p+1, p-sw, p+sw]) { if (q < 0 || q >= N) continue; const qx = q % sw; if (Math.abs(qx - x) > 1) continue; if (m[q] && lab[q] === -1) { lab[q] = id; stack.push(q); } } }
    if (edge && px.length > N * 0.004) for (const p of px) keep[p] = 1; id++; }
  // thin strips of table/background right at the page edge (too thin to survive the erode step)
  const band = Math.round(sw * 0.02); for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) { if (x < band || y < band || x >= sw - band || y >= sh - band) { const i = y*sw+x; if (m0[i]) keep[i] = 1; } }
  const k2 = morph(keep, 3, 'dilate');         // small safety margin around what we remove
  let any = false; for (let i = 0; i < N; i++) if (k2[i]) { any = true; break; } if (!any) return page;
  const mk = document.createElement('canvas'); mk.width = sw; mk.height = sh; const mg = mk.getContext('2d'); const md = mg.createImageData(sw, sh);
  for (let i = 0; i < N; i++) { md.data[i*4] = md.data[i*4+1] = md.data[i*4+2] = 255; md.data[i*4+3] = k2[i] ? 255 : 0; }
  mg.putImageData(md, 0, 0);
  const pg = page.getContext('2d'); pg.imageSmoothingEnabled = true; pg.filter = 'blur(2px)'; pg.drawImage(mk, 0, 0, page.width, page.height); pg.filter = 'none';
  return page;
}
async function photoToPdf(file) {
  await loadScript('vendor/pdf-lib.min.js');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    let w = img.naturalWidth || 1700, h = img.naturalHeight || 2200; const k = Math.min(1, 2400 / Math.max(w, h)); w = Math.round(w * k); h = Math.round(h * k);
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h);
    const q = findPageCorners(c); const flat = q ? warpPage(c, q) : c;
    const raw = document.createElement('canvas'); raw.width = flat.width; raw.height = flat.height; raw.getContext('2d').drawImage(flat, 0, 0);
    const page = removeIntruders(raw, cleanScan(flat));
    const jpg = await new Promise(r => page.toBlob(r, 'image/jpeg', 0.85)); const bytes = new Uint8Array(await jpg.arrayBuffer());
    const { PDFDocument } = window.PDFLib; const pdf = await PDFDocument.create(); const im = await pdf.embedJpg(bytes);
    const pw = page.width, ph = page.height, land = pw > ph * 1.05; const PW = land ? 792 : 612, PH = land ? 612 : 792, m = 14; const sc = Math.min((PW - 2*m) / pw, (PH - 2*m) / ph);
    const pg = pdf.addPage([PW, PH]); pg.drawImage(im, { x: (PW - pw * sc) / 2, y: (PH - ph * sc) / 2, width: pw * sc, height: ph * sc });
    pdf.setTitle((file.name || 'Document').replace(/\.\w+$/, '')); pdf.setProducer('DriveOS');
    return new File([await pdf.save()], (file.name || 'document').replace(/\.\w+$/, '') + '.pdf', { type: 'application/pdf' });
  } finally { URL.revokeObjectURL(url); }
}
const DOC_TABLES = [['student_documents','student-docs','Student documents'],['class_documents','class-docs','Classroom documents'],['school_documents','school-docs','School documents'],['teach_resources','teach-resources','Teaching files']];
async function photoDocCount() { let n = 0; for (const [t] of DOC_TABLES) { try { const { count } = await sb.from(t).select('id', { count:'exact', head:true }).like('mime', 'image/%'); n += count || 0; } catch (e) {} } return n; }
async function convertPhotoDocs(onProgress) {
  let done = 0, failed = 0;
  for (const [t, bucket] of DOC_TABLES) {
    const rows = must(await sb.from(t).select('id,file_path,mime').like('mime', 'image/%'));
    for (const r of rows) {
      try { const { data, error } = await sb.storage.from(bucket).download(r.file_path); if (error) throw error;
        const pdf = await photoToPdf(new File([data], r.file_path.split('/').pop(), { type: r.mime }));
        const path = r.file_path.replace(/\.\w+$/, '') + '-scan.pdf';
        const up = await sb.storage.from(bucket).upload(path, pdf, { contentType: 'application/pdf', upsert: true }); if (up.error) throw up.error;
        must(await sb.rpc('swap_doc_pdf', { p_table: t, p_id: r.id, p_path: path })); done++;
      } catch (e) { console.error(e); failed++; }
      onProgress && onProgress(done, failed);
    }
  }
  return { done, failed };
}
async function photoPdfCard() {
  const n = await photoDocCount();
  return `<div class="card mb" id="p2pdf"><div class="hd"><h3>Document photos → PDF</h3></div><div class="bd">
    <p class="small">Every new photo of a document is saved as a clean PDF automatically, like CamScanner: the app finds the page's edges, straightens it, removes fingers, shadows and background, and saves a scan-quality PDF. The original photo is kept on record.</p>
    ${n ? `<div class="row"><span><b>${n}</b> document${n === 1 ? '' : 's'} on file ${n === 1 ? 'is' : 'are'} still a photo.</span><span class="sp"></span><button type="button" class="btn p" id="p2go">Convert ${n} to PDF</button></div><div class="small muted mt" id="p2st"></div>` : '<div class="small green">✓ Every document on file is a PDF.</div>'}</div></div>`;
}
function bindPhotoPdf(root) { const b = root.querySelector('#p2go'); if (!b) return;
  b.onclick = async () => { b.disabled = true; const st = root.querySelector('#p2st'); const n = Number((b.textContent.match(/\d+/) || [0])[0]);
    const r = await convertPhotoDocs((d, f) => { st.textContent = `Converting… ${d + f} of ${n}${f ? ` · ${f} couldn't be converted` : ''}`; });
    toast(`${r.done} document${r.done === 1 ? '' : 's'} converted to PDF${r.failed ? ` · ${r.failed} couldn't be converted` : ''}`, !!r.failed);
    const card = root.querySelector('#p2pdf'); if (card) { card.outerHTML = await photoPdfCard(); bindPhotoPdf(root); } }; }

async function putFile(bucket, folder, file) {
  // photos of documents are saved as clean PDFs (falls back to the photo if the browser can't convert it)
  if (DOC_BUCKETS.includes(bucket) && isPhoto(file)) { try { file = await photoToPdf(file); } catch (e) { console.warn('PDF conversion failed', e); } }
  const f = await shrinkImage(file); const ext = (f.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g,'');
  const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2,8)}.${ext}`;
  const { error } = await sb.storage.from(bucket).upload(path, f, { contentType: f.type || 'application/octet-stream', upsert: false });
  if (error) throw error; return { path, mime: f.type };
}
async function fileUrl(bucket, path) { const { data, error } = await sb.storage.from(bucket).createSignedUrl(path, 600); if (error) throw error; return data.signedUrl; }
const docBar = (have, need) => { const p = need ? Math.round(have / need * 100) : 100;
  return `<div class="dbar ${p>=100?'full':p>=50?'mid':'low'}"><i style="width:${p}%"></i></div><div class="sub">${have} of ${need} documents${p>=100?' · complete':''}</div>`; };

PAGES.documents = async (tab = 'students', sub) => {
  if (!isStaff()) return portalDocuments();
  // state paperwork (DSMV 99 enrollee report, DSMV 111 monthly report, DSMV 210 green cards, state records): Admin only
  const STATE_TABS = [['enrollee','Enrollee report'],['state','State reports'],['green','Green cards'],['records','State records']];
  if (!['students','classroom','school'].concat(isAdminRole() ? STATE_TABS.map(t => t[0]) : []).includes(tab)) tab = 'students';
  const pg = shell('Documents');
  // the Enrollee report (DSMV 99) lives inside the State reports tab, next to the Monthly report (DSMV 111)
  const tabs = [['students','Student documents'],['classroom','Classroom documents'],['school','School documents']].concat(isAdminRole() ? STATE_TABS.filter(t => t[0] !== 'enrollee') : []);
  const due99 = S.counts.documents || 0;
  // State reports badge: DSMV 111 reports ready to print — one per class per month with a green card issued,
  // for last month (due now / past due) and this month (ready, not due yet)
  let ready111 = 0;
  if (isAdminRole()) { try { const m0 = localDate().slice(0,7), prev = addDays(m0 + '-01', -1).slice(0,7);
    const gcs = must(await sb.from('green_cards').select('issued_at, students(class_id)').eq('status','issued').gte('issued_at', toISO(prev + '-01','00:00')));
    ready111 = new Set(gcs.filter(g => g.students?.class_id).map(g => g.students.class_id + ':' + new Date(g.issued_at).toLocaleDateString('en-CA', { timeZone:'America/New_York' }).slice(0,7))).size; } catch (e) {} }
  const nState = due99 + ready111;
  const tabBadge = (k) => k === 'state' && nState ? ` <span class="tabn ${due99 ? 'red' : ''}" title="${due99} enrollee report${due99 === 1 ? '' : 's'} due · ${ready111} monthly report${ready111 === 1 ? '' : 's'} ready (last month and this month)">${nState}</span>` : '';
  const isOn = (k) => tab === k || (k === 'state' && tab === 'enrollee');
  const stateSeg = (tab === 'state' || tab === 'enrollee') ? `<div class="seg mb"><a class="${tab==='enrollee'?'on':''}" href="#/documents/enrollee">DSMV 99 — Enrollee report${due99 ? ` <span class="tabn red">${due99}</span>` : ''}</a><a class="${tab==='state'?'on':''}" href="#/documents/state">DSMV 111 — Monthly report${ready111 ? ` <span class="tabn">${ready111}</span>` : ''}</a></div>` : '';
  pg.innerHTML = `<div class="tabs mb">${tabs.map(([k,l]) => `<a class="${isOn(k)?'on':''}" href="#/documents/${k}">${l}${tabBadge(k)}</a>`).join('')}</div>${stateSeg}<div id="dc"></div>`;
  const dc = pg.querySelector('#dc');
  await loadOutline();
  // classes this user can pick
  let cq = sb.from('classes').select('id,code,start_date,end_date,status,instructor_id,instructor_ids,location_id,meets,dsmv99_sent_at,dsmv99_sent_by,locations(name,address)').order('start_date', { ascending:false });
  let classes = must(await cq);
  if (teacherView()) { const mine = (c) => c.instructor_id === S.profile.id || (c.instructor_ids||[]).includes(S.profile.id); classes = classes.filter(mine).concat(classes.filter(c => !mine(c))); }   // own classes first, others still reachable
  const today0 = localDate();
  const pickId = (sub && classes.find(c => c.id === sub)) ? sub
    : (classes.find(c => c.start_date <= today0 && (!c.end_date || c.end_date >= today0) && c.status !== 'completed')   // running now
      || classes.find(c => c.start_date <= today0) || classes[0] || {}).id;
  const classSel = (allowAll) => `<select class="i" id="csel" style="max-width:360px">${allowAll?`<option value="all" ${sub==='all'?'selected':''}>All classes</option>`:''}${classes.map(c => `<option value="${c.id}" ${c.id===pickId && sub!=='all'?'selected':''}>${esc(c.code)} · ${esc(c.locations?.name||'')} · starts ${fmtDs(c.start_date)}</option>`).join('')}</select>`;
  const bindSel = () => { const s = dc.querySelector('#csel'); if (s) s.onchange = () => location.hash = `#/documents/${tab}/${s.value}`; };

  /* ---- state records (admin only): the 5-year file, searchable, with what's missing ---- */
  if (tab === 'records') { return stateRecords(dc, classes); }

  /* ---- student documents ---- */
  if (tab === 'students') {
    const all = sub === 'all' && isMgr();
    let q = sb.from('students').select('id,first_name,last_name,city,class_id,kind,status,birth_cert,policy_signed_at,contract_signed,family_10h').eq('kind','driver_ed').in('status',['enrolled','incomplete','completed']).order('last_name');
    if (!all && pickId) q = q.eq('class_id', pickId);
    const studs = classes.length || isMgr() ? must(await q) : [];
    const docs = studs.length ? must(await sb.from('student_documents').select('student_id,doc_key').in('student_id', studs.map(s => s.id))) : [];
    const req = REQ_DOCS(); const need = req.length;
    const haveOf = (sid) => new Set(docs.filter(d => d.student_id === sid && req.some(r => r.key === d.doc_key)).map(d => d.doc_key)).size;
    const done = studs.filter(s => haveOf(s.id) >= need).length;
    // missing paperwork on top (most missing first), complete at the bottom; alphabetical within each
    studs.sort((a, b) => (haveOf(a.id) - haveOf(b.id)) || (a.last_name||'').localeCompare(b.last_name||'') || (a.first_name||'').localeCompare(b.first_name||''));
    dc.innerHTML = `<div class="row mb">${classSel(isMgr())}<input class="i" id="q" placeholder="Search student…" style="max-width:240px"><span class="sp"></span><span class="small muted">${done} of ${studs.length} complete</span></div>
      <div class="note"><div><b>First night of class:</b> tap a student, then <b>📷 Take photo</b> for each document they hand you. It's saved to that student automatically.</div></div>
      <div class="card"><div class="bd np tw">${studs.length ? `<table class="t stack tbl"><thead><tr><th>Student</th><th>Documents</th><th>Missing</th><th></th></tr></thead><tbody>${studs.map(s => { const have = haveOf(s.id);
        const miss = req.filter(r => !docs.some(d => d.student_id === s.id && d.doc_key === r.key)).map(r => r.label);
        return `<tr data-name="${esc((s.first_name+' '+s.last_name).toLowerCase())}" class="${have>=need?'ac-green':have?'ac-amber':'ac-red'}"><td class="c-who"><a class="b" href="#/student/${s.id}">${esc(s.last_name)}, ${esc(s.first_name)}</a><div class="sub">${townTag(s.city)||'&nbsp;'}</div></td>
          <td class="c-bar" style="min-width:200px">${docBar(have, need)}</td><td class="c-msg small">${miss.length ? esc(miss.join(', ')) : '<span class="st green">All in</span>'}</td>
          <td class="c-act"><div class="row" style="gap:6px;justify-content:flex-end;flex-wrap:nowrap">${miss.length ? `<details class="rmd"><summary class="btn sm">${ic('chat')} Send a text reminder ▾</summary><div class="rmd-menu">${[['student','Send to student'],['parent','Send to parent'],['both','Send to both']].map(([k,l]) => `<button type="button" data-rm="${k}" data-rs="${s.id}">${l}</button>`).join('')}</div></details>` : ''}<button class="btn sm p" data-sd="${s.id}">${ic('camera')} Documents</button></div></td></tr>`; }).join('')}</tbody></table>` : '<div class="empty">No students in this class.</div>'}</div></div>`;
    bindSel();
    dc.querySelector('#q').oninput = (e) => { const v = e.target.value.toLowerCase(); dc.querySelectorAll('tbody tr').forEach(r => r.style.display = !v || r.dataset.name.includes(v) ? '' : 'none'); };
    dc.querySelectorAll('[data-sd]').forEach(b => b.onclick = () => studentDocs(studs.find(s => s.id === b.dataset.sd), () => route()));
    // the table scrolls sideways (which clips), so the menu is placed against the window, under its button
    dc.querySelectorAll('details.rmd').forEach(d => d.addEventListener('toggle', () => { if (!d.open) return;
      dc.querySelectorAll('details.rmd').forEach(o => { if (o !== d) o.open = false; });
      const r = d.querySelector('summary').getBoundingClientRect(), m = d.querySelector('.rmd-menu');
      m.style.top = (r.bottom + 4) + 'px'; m.style.right = Math.max(8, window.innerWidth - r.right) + 'px';
      const mh = m.offsetHeight; if (r.bottom + 4 + mh > window.innerHeight - 8) m.style.top = Math.max(8, r.top - 4 - mh) + 'px'; }));
    if (!window._rmBound) { window._rmBound = true; const shut = () => document.querySelectorAll('details.rmd[open]').forEach(o => o.open = false);
      window.addEventListener('scroll', shut, { passive:true, capture:true }); document.addEventListener('click', (e) => { if (!e.target.closest('details.rmd')) shut(); }); }
    dc.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => { const d = b.closest('details'); d.open = false; const st = studs.find(x => x.id === b.dataset.rs);
      const who = { student:'the student', parent:'the parent', both:'the student and parent' }[b.dataset.rm];
      try { const n = must(await sb.rpc('docs_reminder', { p_student: st.id, p_to: b.dataset.rm }));
        toast(`Reminder text sent to ${who} for ${st.first_name}${n > 1 ? ` (${n} texts)` : ''}`); } catch (e) { toast(friendly(e), true); } });
    return;
  }

  /* ---- school documents (generic, every classroom) ---- */
  if (tab === 'school') {
    const showArch = location.hash.includes('arch=1');
    const all = must(await sb.from('school_documents').select('*').order('sort').order('title'));
    const docs = all.filter(d => showArch ? d.archived_at : !d.archived_at); const nArch = all.filter(d => d.archived_at).length;
    const cats = [...new Set(all.map(d => d.category))];
    dc.innerHTML = `<div class="note"><div><b>Generic documents for every classroom.</b> Students see these under <b>Documents</b> in their app, each with the description below. Parents only see the ones marked <b>Legal</b> (read-only), plus their own student's saved documents.${isMgr() ? ' Upload, edit the description, or change who can see each one.' : ''}</div></div>
      ${isMgr() ? `<div class="row mb"><span class="sp"></span><button class="btn p" id="up">${ic('plus')}Upload document</button></div>` : ''}
      ${docs.length ? schoolDocList(docs, true) : `<div class="card"><div class="empty">${showArch ? 'No archived documents.' : 'No school documents yet.'}</div></div>`}
      <div class="row small muted mt"><span>Kept for 5 years (NH Saf-C 3114.05). Archived ones are hidden, not deleted.</span><span class="sp"></span>${nArch||showArch?`<a href="#/documents/school${showArch?'':'?arch=1'}">${showArch?'Back to current documents':`Show archived (${nArch})`}</a>`:''}</div>`;
    bindSchoolDocs(dc, docs);
    const form = (d = {}) => modal({ title: d.id ? 'Edit document' : 'Upload school document', wide:true, submit: d.id ? 'Save' : 'Upload',
      body:`${inp('title','Title', d.title||'', 'text','required')}<div class="fr">${inp('category','Section', d.category||'School forms', 'text','required list="sdcats"')}${sel('audience','Who can see it', SDOC_AUD, d.audience||'all')}</div><datalist id="sdcats">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
        ${txt('description','Description (what it is and what to do with it)', d.description||'', 'rows="5"')}${d.id ? '' : '<label class="f"><span>File (PDF, photo, Word…)</span><input class="i" type="file" name="file" required></label>'}`,
      onSubmit: async (v, f) => { const row = { title:v.title.trim(), category:v.category.trim() || 'School forms', audience:v.audience, description:v.description.trim() || null };
        if (!row.title) throw new Error('Add a title.');
        if (d.id) { must(await sb.from('school_documents').update(row).eq('id', d.id)); toast('Saved'); }
        else { const file = f.querySelector('[name=file]').files[0]; if (!file) throw new Error('Choose a file.'); const r = await putFile('school-docs', 'general', file);
          must(await sb.from('school_documents').insert({ ...row, file_path:r.path, mime:r.mime, uploaded_by:S.profile.id })); toast('Uploaded'); }
        route(); } });
    const up = dc.querySelector('#up'); if (up) up.onclick = () => form();
    dc.querySelectorAll('[data-sed]').forEach(b => b.onclick = () => form(docs.find(x => x.id === b.dataset.sed)));
    dc.querySelectorAll('[data-sar]').forEach(b => b.onclick = async () => { const d = docs.find(x => x.id === b.dataset.sar);
      try { must(await sb.from('school_documents').update({ archived_at: d.archived_at ? null : new Date().toISOString() }).eq('id', d.id)); toast(d.archived_at ? 'Restored' : 'Archived — hidden but kept for 5 years'); route(); } catch (e) { toast(friendly(e), true); } });
    return;
  }

  /* ---- classroom documents ---- */
  if (tab === 'classroom') {
    const c = classes.find(x => x.id === pickId);
    const showArch = location.hash.includes('arch=1');
    const allDocs = c ? must(await sb.from('class_documents').select('*').eq('class_id', c.id).order('uploaded_at', { ascending:false })) : [];
    const docs = allDocs.filter(d => showArch ? d.archived_at : !d.archived_at); const nArch = allDocs.filter(d => d.archived_at).length;
    const canUp = c && (isMgr() || c.instructor_id === S.profile.id || (c.instructor_ids||[]).includes(S.profile.id));
    dc.innerHTML = `<div class="row mb">${classSel(false)}<span class="sp"></span>${canUp?`<button class="btn p" id="up">${ic('plus')}Upload document</button>`:''}</div>
      <div class="card"><div class="bd np tw">${docs.length ? `<table class="t stack tbl"><thead><tr><th>Document</th><th>Uploaded</th><th>Students can see it</th><th></th></tr></thead><tbody>${docs.map(d => `<tr class="${d.shared_with_students?'ac-blue':'ac-grey'}">
        <td class="c-who"><b>${esc(d.title)}</b><div class="sub">${esc((d.mime||'').split('/').pop()||'file')}</div></td>
        <td class="c-time"><b>${fmtDs(d.uploaded_at)}</b><div class="sub">${esc(staffName(d.uploaded_by))}</div></td>
        <td><label class="chk" style="margin:0"><input type="checkbox" data-sh="${d.id}" ${d.shared_with_students?'checked':''} ${isMgr()||d.uploaded_by===S.profile.id?'':'disabled'}> ${d.shared_with_students?'Shared':'Staff only'}</label></td>
        <td class="c-act"><button class="btn sm" data-op="${esc(d.file_path)}">Open</button>${isMgr()||d.uploaded_by===S.profile.id?`<button class="btn sm g" data-del="${d.id}">${d.archived_at?'Restore':'Archive'}</button>`:''}</td></tr>`).join('')}</tbody></table>` : `<div class="empty">${showArch ? 'No archived documents.' : c ? 'No documents for this class yet.' : 'You are not assigned to a class yet.'}</div>`}</div></div>
      <div class="row small muted mt"><span>Documents are kept for 5 years (NH Saf-C 3114.05). Archived ones are hidden, not deleted.</span><span class="sp"></span>${nArch||showArch?`<a href="#/documents/classroom/${c?.id||''}${showArch?'':'?arch=1'}">${showArch?'Back to current documents':`Show archived (${nArch})`}</a>`:''}</div>`;
    bindSel();
    dc.querySelectorAll('[data-op]').forEach(b => b.onclick = async () => { try { window.open(await fileUrl('class-docs', b.dataset.op), '_blank'); } catch (e) { toast(friendly(e), true); } });
    dc.querySelectorAll('[data-sh]').forEach(i => i.onchange = async () => { try { must(await sb.from('class_documents').update({ shared_with_students: i.checked }).eq('id', i.dataset.sh)); toast(i.checked ? 'Students in this class can now see it' : 'Now staff only'); route(); } catch (e) { toast(friendly(e), true); } });
    dc.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { const d = docs.find(x => x.id === b.dataset.del);
      try { must(await sb.from('class_documents').update({ archived_at: d.archived_at ? null : new Date().toISOString(), shared_with_students: d.archived_at ? d.shared_with_students : false }).eq('id', d.id)); toast(d.archived_at ? 'Restored' : 'Archived — hidden but kept for 5 years'); route(); } catch (e) { toast(friendly(e), true); } });
    const up = dc.querySelector('#up'); if (up) up.onclick = () => modal({ title:`Upload to ${c.code}`, submit:'Upload',
      body:`${inp('title','Title','', 'text','required placeholder="Chapter 5 worksheet"')}<label class="f"><span>File (PDF, photo, Word…)</span><input class="i" type="file" name="file" required></label>${chk('share','Let students in this class see it (shows on their home page)', false)}`,
      onSubmit: async (d, f) => { const file = f.querySelector('[name=file]').files[0]; if (!file) throw new Error('Choose a file.');
        const r = await putFile('class-docs', c.id, file);
        must(await sb.from('class_documents').insert({ class_id:c.id, title:d.title, file_path:r.path, mime:r.mime, shared_with_students:!!d.share, uploaded_by:S.profile.id })); toast('Uploaded'); route(); } });
    return;
  }

  /* ---- enrollee report (DSMV 99): every started class, due before its 3rd meeting ---- */
  if (tab === 'enrollee') {
    const ids = classes.map(x => x.id);
    const [allSess, allStuds] = ids.length ? await Promise.all([
      sb.from('class_sessions').select('class_id,date,start_time,end_time,class_no').in('class_id', ids).order('date').then(must),
      sb.from('students').select('id,class_id,first_name,middle_name,last_name,dob,sex,address,city,state,zip,phone,parent_phone,intake_status').in('class_id', ids).in('status', ['enrolled','incomplete','completed']).order('last_name').order('first_name').then(must) ]) : [[], []];
    const today = localDate();
    const info = classes.map(x => { const ss = allSess.filter(s => s.class_id === x.id); const first = ss[0]?.date || x.start_date, third = ss[2]?.date || null;
      const started = !!first && first <= today; const n = allStuds.filter(s => s.class_id === x.id).length;
      const st = x.dsmv99_sent_at ? 'sent' : !started ? 'upcoming' : third && third < today ? 'late' : 'due';
      return { c: x, ss, first, third, started, n, st }; });
    const order = { late:0, due:1, sent:2, upcoming:3 };
    const started = info.filter(r => r.started).sort((a, b) => order[a.st] - order[b.st] || (a.third || '').localeCompare(b.third || ''));
    const upcoming = info.filter(r => !r.started).sort((a, b) => (a.first || '').localeCompare(b.first || ''));
    const pending = started.filter(r => r.st !== 'sent');
    const pick = info.find(r => r.c.id === sub) || pending[0] || started[0] || null;
    const badge = (r) => r.st === 'sent' ? `<span class="st green">Sent ${fmtDs(r.c.dsmv99_sent_at)}</span>` : r.st === 'late' ? `<span class="st red">Overdue — 3rd class was ${fmtDs(r.third)}</span>`
      : r.st === 'due' ? `<span class="st ${r.third && daysUntil(r.third) <= 2 ? 'red' : 'amber'}">Due before ${r.third ? fmtDs(r.third) : 'the 3rd class'}</span>` : `<span class="st">Starts ${fmtDs(r.first)}</span>`;
    const row = (r) => `<tr class="click ${pick && pick.c.id === r.c.id ? 'sel' : ''} ${r.st === 'late' ? 'ac-red' : r.st === 'due' ? 'ac-amber' : r.st === 'sent' ? 'ac-green' : 'ac-grey'}" data-pick="${r.c.id}">
      <td class="b">${esc(r.c.code)}<div class="sub">${esc(r.c.locations?.name || '')}</div></td><td class="small">${r.first ? fmtDs(r.first) : '—'}</td><td>${r.n}</td><td>${badge(r)}</td></tr>`;
    let detail = '';
    if (pick) {
      const studs = allStuds.filter(s => s.class_id === pick.c.id);
      const probs = studs.map(s => ({ s, miss: [!s.dob && 'birth date', !s.sex && 'sex', !(s.address && s.city && s.zip) && 'full address', !(s.phone || s.parent_phone) && 'phone'].filter(Boolean) })).filter(x => x.miss.length);
      const unchecked = studs.filter(s => s.intake_status === 'needs_review');
      detail = `<div class="card"><div class="hd"><h3>${esc(pick.c.code)} · ${esc(pick.c.locations?.name || '')}</h3><span class="sp"></span>${badge(pick)}</div><div class="bd">
        <p class="small muted">DSMV 99 — Driver Education Enrollee Report, filled in on the DMV's own form (Rev. 3/22) from the students' opening-day forms. Must reach the DMV <b>before the 3rd class meeting</b>${pick.third ? ` (<b>${fmtDs(pick.third)}</b>)` : ''}.</p>
        <p><b>${studs.length}</b> student${studs.length === 1 ? '' : 's'} on the roster${studs.length > 30 ? ` — the form holds 30, so ${Math.ceil(studs.length / 30)} copies go in the PDF` : ''}.</p>
        ${unchecked.length ? `<div class="alert small"><span><b>${unchecked.length} form${unchecked.length > 1 ? 's' : ''} not checked against ID yet:</b> ${unchecked.map(s => esc(s.first_name + ' ' + s.last_name)).join(', ')}. <a href="#/class/${pick.c.id}/dayone">Review on Day one</a></span></div>` : ''}
        ${probs.length ? `<div class="alert red small"><span><b>Missing information</b> (those boxes print blank): ${probs.map(x => `${esc(x.s.first_name + ' ' + x.s.last_name)} — ${x.miss.join(', ')}`).join('; ')}</span></div>` : studs.length ? '<div class="small green mb">✓ Every student has a birth date, sex, full address and phone.</div>' : ''}
        <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn p" id="dl99" ${studs.length ? '' : 'disabled'}>${ic('file')}Download PDF (to email)</button><button class="btn" id="pr99" ${studs.length ? '' : 'disabled'}>Print (to mail)</button><span class="sp"></span>
          ${pick.c.dsmv99_sent_at ? `<span class="small muted">Marked sent ${fmtDT(pick.c.dsmv99_sent_at)}${pick.c.dsmv99_sent_by ? ' by ' + esc(staffName(pick.c.dsmv99_sent_by)) : ''}</span><button class="btn sm g" id="un99">Undo</button>` : `<button class="btn" id="ms99" ${studs.length ? '' : 'disabled'}>✓ Mark as sent to the DMV</button>`}</div></div></div>`;
    }
    dc.innerHTML = `${pending.length ? `<div class="alert ${pending.some(r => r.st === 'late') ? 'red' : ''} mb"><span><b>${pending.length} class${pending.length > 1 ? 'es have' : ' has'} started without an enrollee report sent:</b> ${pending.map(r => esc(r.c.code)).join(', ')}. Each one is due before its 3rd class.</span></div>` : started.length ? '<div class="alert blue mb"><span>✓ Every class that has started has its enrollee report marked as sent.</span></div>' : ''}
      <div class="grid g2" style="align-items:start"><div><div class="card mb"><div class="hd"><h3>Classes that have started</h3></div><div class="bd np tw">${started.length ? `<table class="t stack tbl"><thead><tr><th>Class</th><th>Started</th><th>Students</th><th>Enrollee report</th></tr></thead><tbody>${started.map(row).join('')}</tbody></table>` : '<div class="empty">No classes have started yet.</div>'}</div></div>
        ${upcoming.length ? `<details class="card"><summary class="hd"><h3>Not started yet (${upcoming.length})</h3></summary><div class="bd np tw"><table class="t stack tbl"><tbody>${upcoming.map(row).join('')}</tbody></table></div></details>` : ''}</div>
        <div>${detail || '<div class="card"><div class="empty">Pick a class to build its report.</div></div>'}</div></div>`;
    dc.querySelectorAll('[data-pick]').forEach(r => r.onclick = () => { location.hash = `#/documents/enrollee/${r.dataset.pick}`; });
    if (pick) {
      const studs = allStuds.filter(s => s.class_id === pick.c.id);
      const go = (mode) => print99({ c: pick.c, sess: pick.ss, studs, mode });
      const dl = dc.querySelector('#dl99'); if (dl) dl.onclick = () => go('download');
      const pr = dc.querySelector('#pr99'); if (pr) pr.onclick = () => go('print');
      const ms = dc.querySelector('#ms99'); if (ms) ms.onclick = () => modal({ title: `Mark ${pick.c.code} as sent?`, submit: 'Mark as sent', body: `<p>Confirm the DSMV 99 for <b>${esc(pick.c.code)}</b> was emailed or mailed to the DMV. It's recorded with your name and today's date.</p>`,
        onSubmit: async () => { must(await sb.rpc('set_dsmv99_sent', { p_class: pick.c.id, p_sent: true })); toast('Marked as sent'); refreshCounts(); route(); } });
      const un = dc.querySelector('#un99'); if (un) un.onclick = async () => { if (!confirm('Undo "sent" for this class?')) return; try { must(await sb.rpc('set_dsmv99_sent', { p_class: pick.c.id, p_sent: false })); refreshCounts(); route(); } catch (e) { toast(friendly(e), true); } };
    }
    return;
  }

  /* ---- state forms ---- */
  if (tab === 'state') {
    const c = classes.find(x => x.id === pickId);
    const [sess, studs] = c ? await Promise.all([ sb.from('class_sessions').select('date,start_time,end_time,class_no').eq('class_id', c.id).order('date').then(must),
      sb.from('students').select('first_name,middle_name,last_name,dob,sex,address,city,state,zip,phone,parent_phone').eq('class_id', c.id).in('status',['enrolled','incomplete','completed']).order('last_name').order('first_name').then(must) ]) : [[],[]];
    const third = sess[2];
    const qp = new URLSearchParams(location.hash.split('?')[1]||''); const month = qp.get('m') || localDate().slice(0,7);
    let c111 = qp.get('c') || '';
    dc.innerHTML = `<div style="max-width:760px">
      <div class="card"><div class="hd"><h3>DSMV 111 — Driving School Monthly Report</h3></div><div class="bd">
        <p class="small">Every student in the chosen class who <b>completed</b> (green card issued) during the month, with DOB, address, phone, driving hours and certificate number. Follows the DMV form exactly (DSMV 111 Rev 3/22).</p>
        <label class="f"><span>Month</span><input class="i" type="month" id="mon" value="${month}" style="max-width:220px"></label>
        <label class="f"><span>Class</span><select class="i" id="c111" style="max-width:420px"></select></label>
        <div class="row"><button class="btn p" id="p111">Print DSMV 111</button></div>
        <div class="small mt muted" id="withc"></div></div></div></div>
      <div class="small muted mt">Prints on the DMV's own form (DSMV 111, Rev. 3/22), filled in for you. Print double-sided.</div>`;
    bindSel();
    const sel111 = dc.querySelector('#c111');
    const keepUrl = () => history.replaceState(null,'',`#/documents/state/${pickId||''}?m=${dc.querySelector('#mon').value}${c111?`&c=${c111}`:''}`);
    const showWith = async () => { const m = dc.querySelector('#mon').value; const a = m + '-01'; const b = addDays(m + '-28', 5).slice(0,7) + '-01';
      const gc = must(await sb.from('green_cards').select('student_id, students(class_id)').eq('status','issued').gte('issued_at', toISO(a,'00:00')).lt('issued_at', toISO(b,'00:00')));
      const cnt = {}; gc.forEach(g => { const k = g.students?.class_id; if (k) cnt[k] = (cnt[k]||0) + 1; });
      // classes with completions this month first, then the rest
      const ord = classes.slice().sort((x,y) => (cnt[y.id]||0) - (cnt[x.id]||0));
      if (!c111 || !classes.some(x => x.id === c111)) c111 = ord.find(x => cnt[x.id])?.id || pickId || classes[0]?.id || '';
      sel111.innerHTML = ord.map(x => `<option value="${x.id}" ${x.id===c111?'selected':''}>${esc(x.code)} · ${esc(x.locations?.name||'')} — ${cnt[x.id] ? `${cnt[x.id]} completed` : 'none completed'}</option>`).join('');
      dc.querySelector('#p111').disabled = !c111;
      const n = Object.values(cnt).reduce((t,v) => t+v, 0);
      dc.querySelector('#withc').textContent = n ? `${n} green card${n>1?'s':''} issued this month across ${Object.keys(cnt).length} class${Object.keys(cnt).length>1?'es':''}.` : 'No green cards issued this month yet.';
      keepUrl(); };
    showWith();
    dc.querySelector('#mon').onchange = () => { c111 = ''; showWith(); };
    sel111.onchange = () => { c111 = sel111.value; keepUrl(); };
    dc.querySelector('#p111').onclick = async () => {
      const c = classes.find(x => x.id === sel111.value); if (!c) return;
      const sess = must(await sb.from('class_sessions').select('date,start_time,end_time,class_no').eq('class_id', c.id).order('date'));
      const m = dc.querySelector('#mon').value; const a = m + '-01'; const b = addDays(m + '-28', 5).slice(0,7) + '-01';
      const ids = (await sb.from('students').select('id').eq('class_id', c.id)).data?.map(x => x.id) || [];
      const gc = ids.length ? must(await sb.from('green_cards').select('cert_no,btw_hours,issued_at,completed_on,students(first_name,middle_name,last_name,dob,address,city,state,zip,phone,parent_phone)').eq('status','issued').in('student_id', ids).gte('issued_at', toISO(a,'00:00')).lt('issued_at', toISO(b,'00:00'))) : [];
      gc.sort((x,y) => (x.students.last_name+x.students.first_name).localeCompare(y.students.last_name+y.students.first_name));
      if (!gc.length) { const lbl = new Date(+m.slice(0,4), +m.slice(5,7)-1, 1).toLocaleDateString('en-US', { month:'long', year:'numeric' });
        if (!confirm(`No students in ${c.code} completed (green card issued) in ${lbl}.\n\nThis report only lists students who finished that month. Print a blank form anyway?`)) return; }
      print111({ c, sess, month: m, rows: gc });
    };
    return;
  }

  /* ---- green cards ---- */
  if (tab === 'green') {
    const c = classes.find(x => x.id === pickId);
    const studs = c ? must(await sb.from('students').select('id,first_name,middle_name,last_name,dob,address,city,state,zip,status,class_id').eq('class_id', c.id).order('last_name')) : [];
    const [cards, prog, sess] = await Promise.all([ studs.length ? sb.from('green_cards').select('*').in('student_id', studs.map(s => s.id)).order('issued_at').then(must) : [], progressMap(),
      c ? sb.from('class_sessions').select('date').eq('class_id', c.id).order('date').then(must) : [] ]);
    const off = S.settings.green_card_offset || { x:0, y:0 };
    const ready = (s) => { const p = prog[s.id] || {}; return (p.classroom_min||0) >= 1800 && (p.btw_min||0) >= 600 && (p.obs_min||0) >= 360 && !(p.essays_missing > 0); };
    const started = sess[0]?.date || c?.start_date, ended = sess.length ? sess[sess.length-1].date : c?.end_date;
    const missing = (s) => [!s.dob && 'date of birth', !s.address && 'address', !s.city && 'town', !s.zip && 'zip'].filter(Boolean);
    const liveOf = (s) => cards.find(g => g.student_id === s.id && g.status === 'issued');
    const canPrint = (s) => !liveOf(s) && (ready(s) || isAdmin());
    dc.innerHTML = `<div class="row mb">${classSel(false)}<span class="sp"></span><button class="btn sm" id="align">Print alignment</button></div>
      <div class="note"><div><b>Green card = DMV form DSMV 210 (Certificate of Completion).</b><div class="small">Load the state's green cards in the printer, tick the students and print. Then type the number from the bottom-left corner of each card (like G4823010). The instructor signs and hand-writes the issue date. A misprinted card is <b>voided</b> — its number stays on record (Saf-C 3110.08(b)).</div></div></div>
      ${studs.length ? `<div class="row mb"><label class="chk"><input type="checkbox" id="all"> Select all ready</label><span class="sp"></span><button class="btn p" id="prs" disabled>Print green cards</button></div>` : ''}
      <div class="card"><div class="bd np tw">${studs.length ? `<table class="t stack tbl"><thead><tr><th style="width:36px"></th><th>Student</th><th>Hours (class / drive / observe)</th><th>Status</th><th>Green card #</th><th></th></tr></thead><tbody>${studs.map(s => { const p = prog[s.id] || {};
        const mine = cards.filter(g => g.student_id === s.id); const live = liveOf(s); const voided = mine.filter(g => g.status === 'voided'); const ok = ready(s); const miss = missing(s);
        return `<tr class="${live?'ac-green':ok?'ac-blue':'ac-grey'}"><td>${canPrint(s) ? `<input type="checkbox" data-pick="${s.id}" ${ok?'data-ready="1"':''} aria-label="Select ${esc(s.first_name)}">` : ''}</td>
          <td class="c-who"><a class="b" href="#/student/${s.id}">${esc(s.last_name)}, ${esc(s.first_name)}${s.middle_name?' '+esc(s.middle_name):''}</a><div class="sub">${miss.length?`<span class="red">Missing ${miss.join(', ')}</span>`:'DOB '+fmtDs(s.dob)}</div></td>
          <td>${hrs(p.classroom_min)} / ${hrs(p.btw_min)} / ${hrs(p.obs_min)}${p.essays_missing?`<div class="sub red">${p.essays_missing} essay(s) missing</div>`:''}</td>
          <td>${live ? `<span class="st green">Issued ${fmtDs(live.issued_at)}</span>${live.docs_override ? '<div class="sub amber">Issued without all documents</div>' : ''}` : docTag(s.id) ? docTag(s.id) : ok ? '<span class="st blue">Ready</span>' : '<span class="st">Not yet</span>'}</td>
          <td>${live ? `<b>${esc(live.cert_no)}</b>` : '<span class="muted">—</span>'}${voided.length?`<div class="sub">Voided: ${voided.map(v => esc(v.cert_no)).join(', ')}</div>`:''}</td>
          <td class="c-act">${live ? `<button class="btn sm g" data-vo="${live.id}">Void &amp; reprint</button>` : canPrint(s) ? `<button class="btn sm ${ok?'p':''}" data-one="${s.id}">${ok?'Print':'Print anyway'}</button>` : ''}</td></tr>`; }).join('')}</tbody></table>` : '<div class="empty">No students in this class.</div>'}</div></div>`;
    bindSel();
    const picks = () => [...dc.querySelectorAll('[data-pick]:checked')].map(x => studs.find(s => s.id === x.dataset.pick));
    const upd = () => { const n = picks().length; const b = dc.querySelector('#prs'); if (b) { b.disabled = !n; b.textContent = n ? `Print ${n} green card${n>1?'s':''}` : 'Print green cards'; } };
    dc.querySelectorAll('[data-pick]').forEach(x => x.onchange = upd);
    const all = dc.querySelector('#all'); if (all) all.onchange = () => { dc.querySelectorAll('[data-pick][data-ready]').forEach(x => x.checked = all.checked); upd(); };
    const go = (list) => {
      if (!list.length) return;
      const bad = list.filter(s => missing(s).length); if (bad.length) return toast(`Fill in ${bad.map(s => `${s.first_name} (${missing(s).join(', ')})`).join('; ')} before printing.`, true);
      const short = list.filter(s => !ready(s));
      if (short.length && !confirm(`${short.map(s => s.first_name).join(', ')} ${short.length>1?'are':'is'} below the state minimum hours (30 / 10 / 6) in the app. Print anyway?`)) return;
      const waiting = list.filter(s => ((S.docWait||{})[s.id] || []).length);
      const print = (override = {}) => { if (!printGreen({ list, school: SCHOOL().name, started, ended, off })) return; recordGreen({ list, prog, onDone: route, override }); };
      if (!waiting.length) return print();
      modal({ title:'Waiting for documents', submit:'Issue anyway', danger:true,
        body:`<p class="small">The green card can't be issued until every required document is in:</p>
          <ul class="small" style="margin:0 0 12px 18px;padding:0">${waiting.map(s => `<li><b>${esc(s.first_name)} ${esc(s.last_name)}</b> — ${S.docWait[s.id].map(esc).join(', ')}</li>`).join('')}</ul>
          ${txt('reason','To issue anyway, give a reason. It\'s saved on each student\'s record.','', 'required placeholder="e.g. Birth certificate seen in person; copy to follow"')}`,
        onSubmit: async (d) => { const why = String(d.reason||'').trim(); if (why.length < 5) throw new Error('Please write a reason.');
          const o = Object.fromEntries(waiting.map(s => [s.id, why])); setTimeout(() => print(o), 50); } });
    };
    dc.querySelectorAll('[data-one]').forEach(b => b.onclick = () => go([studs.find(s => s.id === b.dataset.one)]));
    const prs = dc.querySelector('#prs'); if (prs) prs.onclick = () => go(picks());
    dc.querySelectorAll('[data-vo]').forEach(b => b.onclick = () => { const g = cards.find(x => x.id === b.dataset.vo); const s = studs.find(x => x.id === g.student_id);
      modal({ title:`Void green card ${g.cert_no}?`, danger:true, submit:'Void and reprint', body:`<p class="small">The number stays on record as voided. Then load a new green card and the app will print ${esc(s.first_name)}'s details again.</p>${inp('reason','Reason','', 'text','required placeholder="Name misspelled"')}`,
        onSubmit: async (d) => { must(await sb.from('green_cards').update({ status:'voided', void_reason:d.reason, voided_at:new Date().toISOString() }).eq('id', g.id));
          await sb.from('students').update({ status:'enrolled', completed_at:null }).eq('id', s.id); toast('Voided — load a new green card');
          setTimeout(() => { if (printGreen({ list:[s], school: SCHOOL().name, started, ended, off })) recordGreen({ list:[s], prog, onDone: route, override: g.docs_override ? { [s.id]: g.docs_override } : {} }); else route(); }, 300); } }); });
    dc.querySelector('#align').onclick = () => modal({ title:'Green card print alignment', submit:'Save',
      body:`<p class="small">Print a test on plain paper, hold it over a blank green card against a window, and nudge the text until it sits on the lines. Values are in millimetres (+ moves right / down).</p><div class="fr">${inp('x','Move right (mm)', off.x||0, 'number','step="0.5"')}${inp('y','Move down (mm)', off.y||0, 'number','step="0.5"')}</div><button type="button" class="btn" id="tp">Print test on plain paper</button>`,
      onOpen: (f) => f.querySelector('#tp').onclick = () => printGreen({ test:true, school: SCHOOL().name, off:{ x:Number(f.querySelector('[name=x]').value)||0, y:Number(f.querySelector('[name=y]').value)||0 } }),
      onSubmit: async (d) => { const v = { x:Number(d.x)||0, y:Number(d.y)||0 }; must(await sb.from('settings').upsert({ key:'green_card_offset', value:v, updated_at:new Date().toISOString() })); S.settings.green_card_offset = v; toast('Alignment saved'); } });
  }
};

/* ---------- State records (Admin only): what NH requires schools to keep for 5 years (Saf-C 3114.05), per student ----------
   Checklist built from the app's own records + saved documents. "Not due yet" = the class or drives aren't finished. */
const isAdminRole = () => ['admin','developer'].includes(S.profile?.role);
async function fetchAll(make) { const out = []; for (let i = 0; ; i += 1000) { const r = must(await make().range(i, i + 999)); out.push(...r); if (r.length < 1000) return out; } }
function stateChecklist(s, ctx) {
  const c = ctx.cls[s.class_id] || null, p = ctx.prog[s.id] || {}, docs = ctx.docs[s.id] || new Set();
  const today = localDate(), ended = s.status === 'completed' || !!(c && c.end_date && c.end_date < today), done = s.status === 'completed' || !!s.locked_at;
  const green = ctx.green[s.id];
  const items = ctx.items[s.class_id] || [], fin = items.filter(it => ctx.finalSeqs.includes(it.outline_seq)), reg = items.filter(it => !ctx.finalSeqs.includes(it.outline_seq));
  const got = ctx.graded[s.id] || new Set(); const regGot = reg.filter(it => got.has(it.id)).length;
  const btw = (p.btw_min || 0) + (s.prior_btw_min || 0), obs = (p.obs_min || 0) + (s.prior_obs_min || 0), cm = p.classroom_min || 0, gc = Math.min(p.good_cause_min || 0, 240);
  const st = (ok, notDue) => ok ? 'ok' : notDue ? 'pending' : 'missing';
  const L = [
    { label:'Proof of age (birth certificate or passport)', rule:'Saf-C 3110.01(c)', s: st(s.birth_cert || docs.has('birth_cert')) },
    { label:'School policies signed by parent / guardian', rule:'Saf-C 3110.03', s: st(!!s.policy_signed_at || docs.has('policy')) },
    { label:'Classroom record — attendance and 30 hours', rule:'Saf-C 3110.04, 3110.07(b)', s: st(cm >= 1800 - gc, !ended), d: `${hrs(cm)} of 30h${gc ? ` (+${hrs(gc)} excused)` : ''}` },
    { label:'Absences documented, make-up work graded', rule:'Saf-C 3110.04(e)–(g)', s: st(!(p.essays_missing > 0)), d: p.chapters_absent ? `${p.chapters_absent} missed · ${p.essays_missing || 0} make-up essay${p.essays_missing === 1 ? '' : 's'} missing` : 'No absences' },
    { label:'Test grades recorded', rule:'Saf-C 3110.07(b)', s: st(reg.length > 0 && regGot >= reg.length, !ended), d: reg.length ? `${regGot} of ${reg.length}` : 'No tests set up' },
    { label:'Final exam grade recorded', rule:'Saf-C 3112.02(b)', s: st(fin.some(it => got.has(it.id)), !ended) },
    { label:'Final exam — photo of the graded test', rule:'Kept with classroom records', s: st(docs.has('final_exam'), !ended) },
    { label:'Behind-the-wheel record — 10 hours', rule:'Saf-C 3110.05, 3110.07(c)', s: st(btw >= 600, !done), d: `${hrs(btw)} of 10h` },
    { label:'Observation — 6 hours', rule:'Saf-C 3110.05', s: st(obs >= 360, !done), d: `${hrs(obs)} of 6h` },
    { label:'DSMV 210 certificate issued and numbered', rule:'Saf-C 3110.08', s: st(!!green, !done), d: green ? '#' + green.cert_no : '' } ];
  if (s.prior_btw_min || s.prior_obs_min) L.push({ label:'Letter / certificate for hours from another program', rule:'Saf-C 3110.08(d)–(e)', s: st(docs.has('prior_hours')) });
  const list = s.status === 'withdrawn' ? L.slice(0, 4) : L;
  const miss = list.filter(x => x.s === 'missing').length, pend = list.filter(x => x.s === 'pending').length;
  const base = s.locked_at || s.completed_at || (c && c.end_date) || s.created_at; const keep = base ? (Number(String(base).slice(0, 4)) + Number(S.settings.records_retention_years || 5)) + String(base).slice(4, 10) : '';
  return { list, miss, pend, keep, status: miss ? 'missing' : pend ? 'progress' : 'complete' };
}
async function stateRecords(dc, classes) {
  if (!isAdminRole()) { dc.innerHTML = '<div class="empty">Admin only.</div>'; return; }
  const P = new URLSearchParams(location.hash.split('?')[1] || '');
  const f = { q: P.get('q') || '', c: P.get('c') || '', l: P.get('l') || '', i: P.get('i') || '', st: P.get('st') || '' };
  dc.innerHTML = '<div class="empty">Loading records…</div>';
  const [studs, docs, prog, greens, items, grades] = await Promise.all([
    fetchAll(() => sb.from('students').select('id,first_name,last_name,dob,city,kind,status,class_id,birth_cert,policy_signed_at,prior_btw_min,prior_obs_min,locked_at,completed_at,created_at').eq('kind','driver_ed').order('last_name')),
    fetchAll(() => sb.from('student_documents').select('student_id,doc_key')), progressMap(),
    fetchAll(() => sb.from('green_cards').select('student_id,cert_no,status').eq('status','issued')),
    fetchAll(() => sb.from('grade_items').select('id,class_id,outline_seq').is('archived_at', null)),
    fetchAll(() => sb.from('grades').select('item_id,student_id,wrong,points')) ]);
  const ctx = { cls: Object.fromEntries(classes.map(c => [c.id, c])), prog, docs:{}, green:{}, items:{}, graded:{}, finalSeqs: UNITS.filter(u => u.is_final).map(u => u.seq) };
  docs.forEach(d => (ctx.docs[d.student_id] = ctx.docs[d.student_id] || new Set()).add(d.doc_key));
  greens.forEach(g => ctx.green[g.student_id] = g);
  items.forEach(it => (ctx.items[it.class_id] = ctx.items[it.class_id] || []).push(it));
  grades.forEach(g => { if (g.wrong != null || g.points != null) (ctx.graded[g.student_id] = ctx.graded[g.student_id] || new Set()).add(g.item_id); });
  const teachersOf = (c) => c ? [c.instructor_id].concat(c.instructor_ids || []).filter(Boolean) : [];
  const rows = studs.map(s => ({ s, c: ctx.cls[s.class_id] || null, k: stateChecklist(s, ctx) }));
  const show = rows.filter(({ s, c, k }) => (!f.q || (s.first_name + ' ' + s.last_name).toLowerCase().includes(f.q.toLowerCase()))
    && (!f.c || s.class_id === f.c) && (!f.l || (c && c.location_id === f.l)) && (!f.i || teachersOf(c).includes(f.i)) && (!f.st || k.status === f.st));
  const nMiss = rows.filter(r => r.k.status === 'missing').length;
  const instrs = S.staff.filter(p => teaches(p));
  const opt = (v, l, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`;
  const badge = (k) => k.status === 'missing' ? `<span class="badge red">${k.miss} missing</span>` : k.status === 'progress' ? `<span class="badge blue">In progress</span>` : `<span class="badge green">Complete</span>`;
  const icon = { ok:'<b class="green">✓</b>', missing:'<b class="red">✗</b>', pending:'<b class="muted">○</b>' };
  const word = { ok:'', missing:'<span class="badge red">Missing</span>', pending:'<span class="badge">Not due yet</span>' };
  const sc = f.c ? ctx.cls[f.c] : null;
  dc.innerHTML = `<div class="note"><div><b>State records — kept ${esc(S.settings.records_retention_years || 5)} years (NH Saf-C 3114.05).</b> Everything the state can inspect, for every student: documents on file and the records the app keeps (attendance, grades, drives, certificates). Only Admin sees this. Records can't be deleted.</div></div>
    <div class="row mb rfil" style="flex-wrap:wrap;gap:8px">
      <input class="i" id="rf-q" placeholder="Search student…" value="${esc(f.q)}" style="max-width:220px">
      <select class="i" id="rf-c" style="max-width:230px">${opt('', 'All classrooms', f.c)}${classes.map(c => opt(c.id, `${c.code} · ${c.locations?.name || ''}`, f.c)).join('')}</select>
      <select class="i" id="rf-l" style="max-width:180px">${opt('', 'All locations', f.l)}${(S.locations || []).map(l => opt(l.id, l.name, f.l)).join('')}</select>
      <select class="i" id="rf-i" style="max-width:200px">${opt('', 'All instructors', f.i)}${instrs.map(p => opt(p.id, p.full_name, f.i)).join('')}</select>
      <select class="i" id="rf-st" style="max-width:190px">${opt('', 'Any status', f.st)}${opt('missing', `Missing something (${nMiss})`, f.st)}${opt('progress', 'In progress', f.st)}${opt('complete', 'Complete', f.st)}</select>
      <span class="sp"></span><span class="small muted">${show.length} of ${rows.length} students</span></div>
    ${sc ? `<div class="card mb"><div class="hd"><h3>${esc(sc.code)} — class records</h3><span class="sp"></span><a class="btn sm p" href="#/records/${sc.id}">${ic('archive')}Class packet (zip)</a></div><div class="bd">
      <div class="row small" style="gap:16px;flex-wrap:wrap"><span>${sc.dsmv99_sent_at ? `<b class="green">✓</b> DSMV 99 enrollee report sent ${fmtDs(String(sc.dsmv99_sent_at).slice(0,10))}` : `<b class="red">✗</b> DSMV 99 enrollee report not marked sent`} <span class="muted">· Saf-C 3110.18</span></span>
      <span><b>${rows.filter(r => r.s.class_id === sc.id && r.k.status === 'complete').length}</b> of ${rows.filter(r => r.s.class_id === sc.id).length} student files complete</span><span class="muted">Monthly DSMV 111 reports: State reports tab</span></div></div></div>` : ''}
    <div class="card"><div class="bd np">${show.length ? show.map(({ s, c, k }) => `<details class="srec ${k.status}"><summary><div class="srec-h"><b>${esc(s.last_name)}, ${esc(s.first_name)}</b><span class="small muted">${esc(c ? c.code + ' · ' + (c.locations?.name || '') : 'No class')}${s.status === 'withdrawn' ? ' · withdrawn' : s.locked_at ? ' · graduated' : ''}${k.keep ? ' · keep until ' + fmtDs(k.keep) : ''}</span></div><span class="sp"></span>${badge(k)}</summary>
        <div class="srec-b"><table class="t"><tbody>${k.list.map(x => `<tr><td style="width:24px">${icon[x.s]}</td><td>${esc(x.label)}${x.d ? `<div class="sub">${esc(x.d)}</div>` : ''}</td><td class="small muted">${esc(x.rule)}</td><td>${word[x.s]}</td></tr>`).join('')}</tbody></table>
        <div class="row mt" style="gap:6px"><button class="btn sm p" data-rd="${s.id}">${ic('camera')}Documents</button><a class="btn sm" href="#/student/${s.id}">Student record</a><a class="btn sm" href="#/records/${s.class_id || 'private'}?s=${s.id}">${ic('archive')}Packet (zip)</a></div></div></details>`).join('') : '<div class="empty">No students match.</div>'}</div></div>
    <div class="small muted mt">Checklist from NH Saf-C 3100: proof of age (3110.01), signed policies (3110.03), classroom record, test and final grades (3110.07, 3112.02), absences and make-up work (3110.04), behind-the-wheel and observation records (3110.05, 3110.07), DSMV 210 certificates incl. voided numbers (3110.08), enrollee and monthly reports (3110.18–19). Kept 5 years (3114.05).</div>`;
  const go = () => { const v = { q: dc.querySelector('#rf-q').value.trim(), c: dc.querySelector('#rf-c').value, l: dc.querySelector('#rf-l').value, i: dc.querySelector('#rf-i').value, st: dc.querySelector('#rf-st').value };
    location.hash = '#/documents/records?' + new URLSearchParams(Object.entries(v).filter(([, x]) => x)).toString(); };
  ['#rf-c','#rf-l','#rf-i','#rf-st'].forEach(id => dc.querySelector(id).onchange = go);
  let t; dc.querySelector('#rf-q').oninput = () => { clearTimeout(t); t = setTimeout(go, 500); };
  dc.querySelectorAll('[data-rd]').forEach(b => b.onclick = async () => { try { const st = must(await sb.from('students').select('*').eq('id', b.dataset.rd).single()); studentDocs(st, () => route()); } catch (e) { toast(friendly(e), true); } });
  const qi = dc.querySelector('#rf-q'); if (f.q) { qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); }
}
async function studentDocs(s, onDone, opts = {}) {
  const first = opts.first || [];
  const req = REQ_DOCS().slice().sort((a, b) => (first.includes(b.key) ? 1 : 0) - (first.includes(a.key) ? 1 : 0));
  const load = async () => must(await sb.from('student_documents').select('*').eq('student_id', s.id).order('uploaded_at'));
  let docs = await load();
  const m = modal({ title:`${s.first_name} ${s.last_name} — documents`, wide:true, submit:'Done', body:'<div id="sdb"></div>', onSubmit: () => { onDone && onDone(); } });
  const box = m.form.querySelector('#sdb');
  const draw = async () => {
    const have = new Set(docs.filter(d => req.some(r => r.key === d.doc_key)).map(d => d.doc_key)).size;
    const urls = {}; await Promise.all(docs.filter(d => (d.mime||'').startsWith('image/')).map(async d => { try { urls[d.id] = await fileUrl('student-docs', d.file_path); } catch (e) {} }));
    const row = (key, label) => { const mine = docs.filter(d => d.doc_key === key);
      return `<div class="drow ${mine.length?'ok':''}"><div class="dl"><b>${mine.length?'✓':'○'}</b><div><div class="dn">${esc(label)}</div><div class="thumbs">${mine.map(d => urls[d.id] ? `<img src="${urls[d.id]}" data-v="${d.id}" alt="">` : `<button type="button" class="btn sm" data-v="${d.id}">${ic('file')} ${esc((d.mime||'file').split('/').pop())}</button>`).join('')}</div></div></div>
        <div class="da"><label class="btn ${mine.length?'':'p'}">${ic('camera')} ${mine.length?'Add page':'Take photo'}<input type="file" accept="image/*" capture="environment" data-up="${key}" hidden></label><label class="btn g">Upload file<input type="file" accept="image/*,application/pdf" data-up="${key}" multiple hidden></label></div></div>`; };
    box.innerHTML = `<div class="mb">${docBar(have, req.length)}</div>${req.map(r => row(r.key, r.label)).join('')}<div class="sh mt">For the state record</div>${row('final_exam', 'Final exam — photo of the graded test')}${(s.prior_btw_min || s.prior_obs_min) ? row('prior_hours', 'Letter / certificate for hours from another program') : ''}${row('other', 'Other documents')}<div class="small muted mt">Photos are saved straight to ${esc(s.first_name)}'s file. Only staff can see them. Kept for 5 years (NH Saf-C 3114.05) — they can't be deleted.</div>`;
    box.querySelectorAll('[data-up]').forEach(inp => inp.onchange = async () => { const files = [...inp.files]; if (!files.length) return; const key = inp.dataset.up; const lab = inp.closest('label'); lab.classList.add('busy');
      try { for (const f of files) { const r = await putFile('student-docs', s.id, f);
          must(await sb.from('student_documents').insert({ student_id:s.id, doc_key:key, label:(req.find(x => x.key === key)||{}).label || EXTRA_DOC[key] || 'Other', file_path:r.path, mime:r.mime, uploaded_by:S.profile.id })); }
        toast('Saved to ' + s.first_name + '\'s documents'); docs = await load(); draw();
      } catch (e) { toast(friendly(e), true); lab.classList.remove('busy'); } });
    box.querySelectorAll('[data-v]').forEach(el => el.onclick = async () => { const d = docs.find(x => x.id === el.dataset.v); try { window.open(urls[d.id] || await fileUrl('student-docs', d.file_path), '_blank'); } catch (e) { toast(friendly(e), true); } });
  };
  draw();
}


/* ---- Official DMV forms (app/forms/*.pdf) ----
   The DMV's own fillable PDFs are filled in place, so the printout is the legal form itself.
   More students than one form holds → extra copies of the form are added to the same PDF. */
const pdfSafe = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[–—]/g, '-').replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
const pdfDate = (x) => x ? new Date(String(x).slice(0,10) + 'T12:00').toLocaleDateString('en-US', { month:'2-digit', day:'2-digit', year:'2-digit' }) : '';
const pdfName = (s) => `${s.last_name}, ${s.first_name}${s.middle_name ? ' ' + s.middle_name.trim()[0].toUpperCase() + '.' : ''}`;
const pdfAddr = (s) => [s.address, [s.city, [s.state, s.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(Boolean).join(', ');
const pdfPhone = (p) => { const d = String(p||'').replace(/\D/g,'').replace(/^1(?=\d{10}$)/,''); return d.length === 10 ? `(${d.slice(0,3)}) ${d.slice(3,6)}-${d.slice(6)}` : String(p||''); };
const classEds = (c) => [c.instructor_id].concat((c.instructor_ids||[]).filter(x => x !== c.instructor_id)).filter(Boolean).map(staffName).join(', ');

async function fillDmvForm({ file, title, per, rows, fill, mode = 'view' }) {
  const w = mode === 'view' ? window.open('', '_blank') : null;   // opened during the click, so pop-up blockers allow it
  if (w) w.document.write(`<title>${esc(title)}</title><p style="font:16px system-ui;padding:24px">Preparing ${esc(title)}…</p>`);
  try {
    await loadScript('vendor/pdf-lib.min.js');
    const { PDFDocument, StandardFonts } = window.PDFLib;
    const bytes = await (await fetch('forms/' + file)).arrayBuffer();
    const chunks = []; for (let i = 0; i < Math.max(1, rows.length); i += per) chunks.push(rows.slice(i, i + per));
    const docs = [];
    for (const [ci, chunk] of chunks.entries()) {
      const doc = await PDFDocument.load(bytes); const form = doc.getForm(); const helv = await doc.embedFont(StandardFonts.Helvetica);
      const fit = (name, v, max = 10) => { const f = form.getTextField(name); const r = f.acroField.getWidgets()[0].getRectangle();
        let size = Math.min(max, r.height * .62); while (size > 5 && helv.widthOfTextAtSize(v, size) > r.width - 4) size -= .25; return { f, size, room: r.width - 4 }; };
      const put = (name, val, max) => { const v = pdfSafe(val); try { const { f, size } = fit(name, v, max); f.setMaxLength(undefined); f.setFontSize(size); f.setText(v); } catch (e) { console.warn('DMV form field', name, e.message); } };
      // take as many items as fit on one line of a field; returns the rest
      const take = (name, items, sep, size = 9) => { try { const r = form.getTextField(name).acroField.getWidgets()[0].getRectangle(); let n = 0;
          while (n < items.length && helv.widthOfTextAtSize(pdfSafe(items.slice(0, n + 1).join(sep)), size) <= r.width - 4) n++;
          put(name, items.slice(0, n).join(sep), size); return items.slice(n); } catch (e) { return items; } };
      fill({ put, take, rows: chunk, copy: ci + 1, copies: chunks.length });
      form.updateFieldAppearances(helv); form.flatten();
      docs.push(doc);
    }
    let out = docs[0];
    if (docs.length > 1) { out = await PDFDocument.create(); for (const d of docs) (await out.copyPages(d, d.getPageIndices())).forEach(p => out.addPage(p)); }
    out.setTitle(title);
    const url = URL.createObjectURL(new Blob([await out.save()], { type:'application/pdf' }));
    if (mode === 'print') { const fr = document.createElement('iframe'); fr.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0'; fr.src = url; document.body.appendChild(fr);
      fr.onload = () => { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { window.open(url, '_blank'); } setTimeout(() => fr.remove(), 60000); }; }
    else if (w && !w.closed) w.location.href = url;
    else { const a = document.createElement('a'); a.href = url; a.download = title.replace(/[^\w\- ]+/g, '') + '.pdf'; document.body.appendChild(a); a.click(); a.remove(); if (mode === 'download') toast('PDF downloaded — attach it to your email to the DMV'); }
    if (chunks.length > 1) toast(`${rows.length} students — the form holds ${per}, so ${chunks.length} copies are in the PDF.`);
  } catch (e) { console.error(e); if (w) w.close(); toast('Could not build the form: ' + friendly(e), true); }
}

// DSMV 99 (Rev. 3/22) — Driver Education Enrollee Report. 30 students per form: 10 on side 1, 20 on side 2.
function print99({ c, sess, studs, mode }) {
  const t = sess[0] ? `${fmtTime(sess[0].start_time)} - ${fmtTime(sess[0].end_time)}` : '';
  const dates = sess.map(x => new Date(x.date + 'T12:00').toLocaleDateString('en-US', { month:'numeric', day:'numeric' }));
  const cell = (i) => { const n = i < 10 ? i + 1 : i - 9, sfx = i >= 10 && i < 20 ? '_2' : '';
    return (k) => ({ name:'NAME OF STUDENT alphabetical Last First MIRow', dob:'DOBRow', sex:'SEX MFRow', addr:'ADDRESS Street City State Zip CodeRow', tel:'TELERow' })[k] + n + sfx; };
  return fillDmvForm({ file:'dsmv99.pdf', title:`DSMV 99 - ${c.code}`, per:30, rows:studs, mode, fill: ({ put, take, rows }) => {
    put('Approved Driving School Name', SCHOOL().name); put('Classroom Location', c.locations?.name); put('Classroom Address', c.locations?.address);
    put('Name of Driver Educators', classEds(c));
    put('Course Started', pdfDate(sess[0]?.date || c.start_date)); put('Course Completed', pdfDate(sess.length ? sess[sess.length-1].date : c.end_date));
    put('Classroom Times', t);
    const rest = take('Class Dates', dates, ', '); if (rest.length) put('Text1', rest.join(', '), 9);
    rows.forEach((s, i) => { const f = cell(i); put(f('name'), pdfName(s)); put(f('dob'), pdfDate(s.dob), 9); put(f('sex'), s.sex || ''); put(f('addr'), pdfAddr(s)); put(f('tel'), pdfPhone(s.phone || s.parent_phone)); });
  } });
}

// DSMV 111 (Rev 3/22) — Driving School Monthly Report. 33 students per form: 11 on side 1, 22 on side 2.
function print111({ c, sess, month, rows }) {
  const [yy, mm] = month.split('-'); const monthName = new Date(+yy, +mm-1, 1).toLocaleDateString('en-US', { month:'long' });
  const cell = (i) => {
    if (i < 11) { const n = i + 1; return { name:`STUDENT NAME Last First MI alphabeticalRow${n}`, dob:`DOBRow${n}`, addr:`ADDRESS Street City State  ZipRow${n}`, tel:`TELEPHONE NUMBERRow${n}`, hrs:`DRIVING HOURSRow${n}`, c1:`CERTIFICATE NUMBERRow${n}`, c2:`CERTIFICATE NUMBERRow${n}_2` }; }
    const n = i - 10;
    if (n <= 11) return { name:`Student Name Last First MIRow${n}`, dob:`DOBRow${n}_2`, addr:`ADDRESS Street City State  ZipRow${n}_2`, tel:`TELEPHONE NUMBERRow${n}_2`, hrs:`DRIVING HOURSRow${n}_2`, c1:`CERTIFICATE NUMBERRow${n}_3`, c2:`CERTIFICATE NUMBERRow${n}_4` };
    return { name:`Student Name Last First MIRow${n}`, dob:`DOBRow${n}`, addr:`ADDRESS Street City State  ZipRow${n}`, tel:`TELEPHONE NUMBERRow${n}`, hrs:`DRIVING HOURSRow${n}`, c1:`CERTIFICATE NUMBERRow${n}`, c2:`CERTIFICATE NUMBERRow${n}_2` }; };
  // the certificate box is split in two: letter prefix | number (e.g. G | 4823010)
  const cert = (no) => { const v = String(no||'').trim(); const m = v.match(/^([A-Za-z]+)[\s-]*(\d.*)$/) || v.match(/^(\S+?)[\s-]+(.+)$/); return m ? [m[1], m[2]] : ['', v]; };
  return fillDmvForm({ file:'dsmv111.pdf', title:`DSMV 111 - ${c.code} - ${monthName} ${yy}`, per:33, rows, fill: ({ put, rows }) => {
    put('Approved School Name', SCHOOL().name); put('Name of Driver Educator s', classEds(c));
    put('Classroom Location', c.locations?.name); put('Classroom Address', c.locations?.address);
    put('Course Started', pdfDate(sess[0]?.date || c.start_date)); put('Course Completed', pdfDate(sess.length ? sess[sess.length-1].date : c.end_date));
    put('month of', monthName); put('year', yy);
    rows.forEach((g, i) => { const f = cell(i), s = g.students || {}; const [c1, c2] = cert(g.cert_no);
      put(f.name, pdfName(s)); put(f.dob, pdfDate(s.dob), 8); put(f.addr, pdfAddr(s)); put(f.tel, pdfPhone(s.phone || s.parent_phone), 9);
      put(f.hrs, g.btw_hours ?? ''); put(f.c1, c1); put(f.c2, c2); });
  } });
}

const stateHead = (title) => `<div class="sh"><div>State of New Hampshire<br>Department of Safety<br>Division of Motor Vehicles</div><div class="r">Driver Education Section<br>23 Hazen Drive, Concord, NH 03305<br>(603) 227-4075</div></div><h1>${title}</h1>`;
function printDoc(title, html, landscape) {
  const w = window.open('', '_blank'); if (!w) return toast('Allow pop-ups to print', true);
  w.document.write(`<!doctype html><html><head><title>${esc(title)}</title><style>
    @page{size:letter ${landscape?'landscape':'portrait'};margin:12mm} body{font-family:Arial,Helvetica,sans-serif;color:#000;font-size:11.5px;margin:0}
    .sh{display:flex;justify-content:space-between;font-size:10.5px;line-height:1.35} .sh .r{text-align:right} h1{text-align:center;font-size:15px;letter-spacing:.06em;margin:10px 0 12px}
    table{border-collapse:collapse;width:100%} .ff td{border:1px solid #000;padding:6px 8px;vertical-align:top} .ff span{font-weight:700;margin-right:4px}
    .grid{margin-top:10px} .grid th,.grid td{border:1px solid #000;padding:4px 6px;text-align:left;height:15px} .grid th{background:#eee;font-size:10.5px} .grid small{font-weight:400}
    .cert{margin-top:14px} .sig{display:flex;gap:30px;margin-top:34px} .sig div{border-top:1px solid #000;padding-top:3px;font-size:10px} .sig div:first-child{flex:3} .sig div:last-child{flex:1}
    .foot{margin-top:10px;font-size:9.5px;text-align:right} .foot2{display:flex;justify-content:space-between;margin-top:14px;font-size:9.5px}
    .pen{margin-top:4px;font-size:9.5px;font-style:italic} .pb{break-after:page;page-break-after:always} .cont{font-weight:700;font-size:12px;margin:0 0 6px}</style></head><body>${html}<script>window.onload=()=>setTimeout(()=>window.print(),250)<\/script></body></html>`);
  w.document.close();
}
// DSMV 210 overlay: fields printed onto the DMV's pre-printed green card. Positions are a starting point; calibrate with "Print alignment".
/* DSMV 210 (Rev. 3/22) — prints data only onto the state's preprinted green card (US Letter).
   Positions in mm from the sheet's top-left, measured from real cards; fine-tune with Print alignment. */
const GREEN_POS = { last:[10,101], first:[82,101], middle:[156,101], addr:[10,117.5], city:[10,134.5], state:[64,134.5], zip:[118,134.5], dob:[172,134.5], start:[10,153], end:[172,153], school:[10,203.5] };
function printGreen({ list = [], school, started, ended, off = {}, test }) {
  const d = (x) => x ? new Date(x + 'T12:00').toLocaleDateString('en-US', { month:'2-digit', day:'2-digit', year:'numeric' }) : '';
  const rows = test ? [{ last:'Lastname', first:'First', middle:'Middle', addr:'123 Main Street', city:'Hampton', state:'NH', zip:'03842', dob:'01/01/2010', start:'01/01/2026', end:'02/01/2026', school }]
    : list.map(s => ({ last:s.last_name, first:s.first_name, middle:s.middle_name||'', addr:s.address||'', city:s.city||'', state:(s.state||'NH').toUpperCase(), zip:s.zip||'', dob:d(s.dob), start:d(started), end:d(ended), school }));
  const F = (k, v) => `<div class="f" style="left:${GREEN_POS[k][0]}mm;top:${GREEN_POS[k][1]}mm">${esc(v)}</div>`;
  const page = (r) => `<div class="pg ${test?'test':''}">${test?`<div class="lbl" style="top:6mm">ALIGNMENT TEST — print on plain paper, hold over a blank green card against a window.</div>
      ${[110.4,126.7,143.6,162,212.7].map(y => `<div class="ln" style="top:${y}mm"></div>`).join('')}`:''}
      ${Object.keys(GREEN_POS).map(k => F(k, r[k])).join('')}</div>`;
  const w = window.open('', '_blank'); if (!w) { toast('Allow pop-ups to print', true); return false; }
  w.document.write(`<!doctype html><html><head><title>DSMV 210 green cards</title><style>@page{size:letter portrait;margin:0} html,body{margin:0}
    body{font-family:Arial,Helvetica,sans-serif;color:#000}
    .pg{position:relative;width:215.9mm;height:279.4mm;overflow:hidden;page-break-after:always;break-after:page}
    .pg:last-child{page-break-after:auto;break-after:auto}
    .f{position:absolute;font-size:12pt;line-height:1;white-space:nowrap;transform:translate(${off.x||0}mm,${off.y||0}mm)}
    .test .ln{position:absolute;left:8mm;right:8mm;border-top:1px dashed #999;transform:translate(0,${off.y||0}mm)} .lbl{position:absolute;left:10mm;font-size:8pt;color:#888}
    </style></head><body>${rows.map(page).join('')}<script>window.onafterprint=()=>window.close();window.onload=()=>setTimeout(()=>window.print(),300)<\/script></body></html>`);
  w.document.close();
  return true;
}
/* After printing: record the state's preprinted number (bottom-left) for each card. */
function recordGreen({ list, prog, onDone, override = {} }) {
  const norm = (v) => { const m = String(v||'').trim().toUpperCase().replace(/\s/g,'').match(/^G?(\d{6,7})$/); return m ? 'G' + m[1] : null; };
  const next = (v, i) => { const m = norm(v); if (!m) return ''; const n = m.slice(1); return 'G' + String(+n + i).padStart(n.length, '0'); };
  const many = list.length > 1;
  const m = modal({ title:`Record green card number${many?'s':''}`, wide:many, submit:'Save', body:`
    <p class="small">Type the number printed in the <b>bottom-left corner</b> of each green card (like <b>G4823010</b>).${many?' Type the first one — the rest fill in order. Check them against the cards.':''}</p>
    <table class="t tbl"><thead><tr><th>Student</th><th>Green card #</th><th>Result</th></tr></thead><tbody>${list.map((s, i) => `<tr>
      <td class="b">${esc(s.last_name)}, ${esc(s.first_name)}</td>
      <td><input class="i" name="no_${i}" data-i="${i}" placeholder="G4823010" autocomplete="off" style="max-width:160px" ${i===0?'autofocus':''}></td>
      <td><select class="i" name="r_${i}"><option value="ok">Printed OK</option><option value="void">Misprinted — void</option><option value="skip">Didn't print</option></select></td></tr>`).join('')}</tbody></table>
    <p class="small muted">Nothing is saved until you press Save. The instructor signs and hand-writes the issue date.</p>`,
    onOpen: (f) => { const first = f.querySelector('[name=no_0]'); const touched = new Set();
      f.querySelectorAll('[data-i]').forEach(x => x.oninput = () => { if (x.dataset.i !== '0') touched.add(x.dataset.i); });
      first.addEventListener('input', () => list.forEach((_, i) => { if (i && !touched.has(String(i))) f.querySelector(`[name=no_${i}]`).value = next(first.value, i); })); },
    onSubmit: async (d) => {
      const items = list.map((s, i) => ({ s, r: d['r_'+i], no: norm(d['no_'+i]), raw: d['no_'+i] })).filter(x => x.r !== 'skip');
      const bad = items.filter(x => !x.no); if (bad.length) throw new Error(`Check the number for ${bad.map(x => x.s.first_name).join(', ')} — it should be G followed by 6 or 7 digits.`);
      const nos = items.map(x => x.no); const dup = nos.find((n, i) => nos.indexOf(n) !== i); if (dup) throw new Error(`${dup} is entered twice.`);
      const used = nos.length ? must(await sb.from('green_cards').select('cert_no').in('cert_no', nos)) : [];
      if (used.length) throw new Error(`Already on record: ${used.map(u => u.cert_no).join(', ')}. Each green card number can only be used once.`);
      const now = new Date().toISOString(); let ok = 0, vo = 0;
      for (const x of items) { const p = prog[x.s.id] || {};
        const base = { student_id:x.s.id, cert_no:x.no, classroom_hours:Math.round((p.classroom_min||0)/6)/10, btw_hours:Math.round((p.btw_min||0)/6)/10, obs_hours:Math.round((p.obs_min||0)/6)/10, completed_on:localDate(), issued_by:S.profile.id, ...(override[x.s.id] ? { docs_override: override[x.s.id] } : {}), printed_at:now };
        if (x.r === 'void') { must(await sb.from('green_cards').insert({ ...base, status:'voided', void_reason:'Misprinted', voided_at:now })); vo++; }
        else { must(await sb.from('green_cards').insert({ ...base, status:'issued' })); await sb.from('students').update({ status:'completed', completed_at:now }).eq('id', x.s.id); ok++; } }
      toast([ok && `${ok} green card${ok>1?'s':''} recorded`, vo && `${vo} voided — print ${vo>1?'them':'it'} again`].filter(Boolean).join(' · ') || 'Nothing saved');
      onDone && onDone(); } });
  return m;
}

/* ---------- classes ---------- */
PAGES.classes = async () => {
  const pg = shell('Classes', isMgr() ? `<button class="btn p" id="nc">${ic('plus')}<span class="hide-m">New class</span></button>` : '');
  if (isMgr()) document.getElementById('nc').onclick = () => classForm();
  let q = sb.from('classes').select('*, locations(name,code), students(count)').order('start_date', { ascending:false });
  const showAll = !teacherView() || location.hash.includes('all=1');
  if (!showAll) q = q.or(`instructor_id.eq.${S.profile.id},instructor_ids.cs.{${S.profile.id}}`);
  const rows = must(await q);
  const grp = { active: rows.filter(c=>c.status==='active'), upcoming: rows.filter(c=>c.status==='upcoming'), completed: rows.filter(c=>c.status==='completed') };
  const tbl = (list) => list.length ? `<table class="t stack"><thead><tr><th>Class</th><th>Location</th><th class="hide-m">Instructor</th><th>Dates</th><th>Students</th></tr></thead><tbody>${list.map(c => `<tr class="click" onclick="location.hash='#/class/${c.id}'"><td class="b">${esc(c.code)}<div class="small muted">${esc(progName(c.course_type))}</div></td><td>${esc(c.locations?.name||'')}</td><td class="hide-m">${esc(staffName(c.instructor_id))}</td><td class="small">${fmtD(c.start_date)} – ${fmtD(c.end_date)}<div class="muted">${esc(c.meets||'')}</div></td><td>${c.students?.[0]?.count||0} / ${c.capacity}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">None</div>';
  pg.innerHTML = (teacherView() ? `<div class="seg mb"><a href="#/classes" class="${showAll?'':'on'}">My classes</a><a href="#/classes?all=1" class="${showAll?'on':''}">All classes</a></div>` : '') + ['active','upcoming','completed'].map(k => `<div class="card mb"><div class="hd"><h3>${k[0].toUpperCase()+k.slice(1)}</h3><span class="badge">${grp[k].length}</span></div><div class="bd np tw">${tbl(grp[k])}</div></div>`).join('');
};
// Program defaults mirror 603's registration listings: days, times and the code suffix (0104.7N, 1220.6PS, 0123.7DW, 0621.7NSUM)
const PROGRAM_DEFAULTS = { weeknight:{ suffix:'', days:[2,3,4], start:'18:00', end:'20:00' }, sunday:{ suffix:'S', days:[0], start:'17:00', end:'19:00' },
  weekend:{ suffix:'W', days:[6,0], start:'08:00', end:'10:00' }, summer:{ suffix:'SUM', days:[2,3,4], start:'08:00', end:'10:00' }, accelerated:{ suffix:'', days:[2,3,4], start:'18:00', end:'20:00' } };
const progDef = (k) => { const p = PROGRAMS().find(x => x.key === k) || {}; const d = PROGRAM_DEFAULTS[k] || PROGRAM_DEFAULTS.weeknight;
  return { suffix: p.suffix ?? d.suffix, days: Array.isArray(p.days) && p.days.length ? p.days : d.days, start: p.start || d.start, end: p.end || d.end }; };
// 603 class code: MMDD . last digit of the year + location code + program suffix
const classCode = (start, loc, prog) => start ? `${start.slice(5,7)}${start.slice(8,10)}.${start.slice(3,4)}${loc?.code || (loc?.name||'').charAt(0).toUpperCase()}${progDef(prog).suffix}` : '';
const mdShort = (d) => `${Number(d.slice(5,7))}/${Number(d.slice(8,10))}`;
async function classForm(c) {
  c = c || {};
  await loadOutline(true);
  const curOpts = VERSIONS.filter(v => usableVer(v) || v.id === c.curriculum_version_id || (!VERSIONS.some(x => x.status === 'published') && v.status === 'legacy'))
    .map(v => [v.id, verName(v.id) + (v.id === newClassVer() ? ' (default)' : '') + ` · ${verClassCount(v.id)} classes`]);
  const instrs = S.staff.filter(p => p.active && teaches(p));
  const DAYS = [[1,'Mon'],[2,'Tue'],[3,'Wed'],[4,'Thu'],[5,'Fri'],[6,'Sat'],[0,'Sun']];
  const isNew = !c.id;
  const t12 = (t) => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}${m ? ':' + String(m).padStart(2, '0') : ''}`; };
  const ampm = (t) => Number(t.split(':')[0]) >= 12 ? 'PM' : 'AM';
  const NC = verClassCount(c.curriculum_version_id || newClassVer()) || 15;
  // Every meeting day from the first class until NC classes are scheduled; days the office taps off are skipped and the schedule runs one day longer.
  const plan = (start, days, off) => { const all = [], dates = []; if (!start || !days.length) return { all, dates };
    for (let k = 0; dates.length < NC && k < 500; k++) { const d = addDays(start, k); if (!days.includes(new Date(d + 'T12:00:00').getDay())) continue;
      all.push(d); if (!off.has(d)) dates.push(d); } return { all, dates }; };
  const dayList = (dd) => dd.slice().sort((a,b)=>((a+6)%7)-((b+6)%7)).map(n => DAYS.find(x=>x[0]===n)[1]);
  const meetsText = (dd, st, en, offs) => `${dayList(dd).join(' / ')} · ${t12(st)}–${t12(en)} ${ampm(en)}${offs.length ? ` · No class ${offs.map(mdShort).join(', ')}` : ''}`;
  const defProg = c.course_type || 'weeknight', pd = progDef(defProg);
  const top = `<div class="fr">${sel('course_type','Program', PROGRAMS().map(p => [p.key, `${p.name}${p.price ? ' · $' + p.price : ''}`]).concat(c.course_type && !PROGRAMS().some(p => p.key === c.course_type) ? [[c.course_type, progName(c.course_type)]] : []), defProg)}${sel('location_id','Classroom', S.locations.filter(l=>l.active).map(l=>[l.id,l.name]), c.location_id)}</div>
      <div class="fr">${inp('code','Class code', c.code||'', 'text','required placeholder="e.g. 0104.7N"')}${sel('instructor_id','Classroom instructor', instrs.map(p=>[p.id,p.full_name]), c.instructor_id || (teacherView() ? S.profile.id : ''))}</div>`;
  const when = isNew ? `
      <div class="fr">${inp('start_date','First class', '', 'date','required')}${inp('capacity','Capacity', 30, 'number','min="1" max="30"')}</div>
      <div class="f"><span>Meets on</span><div class="daypick">${DAYS.map(([n,l]) => `<button type="button" class="day ${pd.days.includes(n)?'on':''}" data-d="${n}">${l}</button>`).join('')}</div></div>
      <div class="fr">${inp('start_time','Starts', pd.start, 'time','required step="900"')}${inp('end_time','Ends', pd.end, 'time','required step="900"')}</div>
      <div class="plan" id="plan"></div>`
    : `<div class="fr3">${inp('start_date','Start date', c.start_date||'', 'date','required')}${inp('end_date','End date', c.end_date||'', 'date','required')}${inp('capacity','Capacity', c.capacity||30, 'number','min="1" max="30"')}</div>
      ${inp('meets','Meets', c.meets||'', 'text','placeholder="Tue / Wed / Thu · 6–8 PM"')}<div class="small muted">To move class nights, use the class's Schedule tab.</div>`;
  modal({ title: isNew ? 'New class' : 'Edit class', wide:true,
    body: top + when + `
      <div class="f"><span>Teaching team (can take attendance & grades)</span><div class="chipsel">${instrs.map(p=>`<label class="cs"><input type="checkbox" name="team_${p.id}" ${(c.instructor_ids||[]).includes(p.id)?'checked':''}><span>${esc(p.full_name)}</span></label>`).join('')}</div></div>
      ${curOpts.length > 1 ? sel('curriculum_version_id','Curriculum', curOpts, c.curriculum_version_id || newClassVer()) : ''}
      ${c.id ? sel('status','Status', [['upcoming','Upcoming'],['active','Active'],['completed','Completed']], c.status) : ''}`,
    onOpen: (f) => { if (!isNew) return;
      const q = (n) => f.querySelector(`[name=${n}]`), codeIn = q('code'); let codeAuto = true; const off = new Set();
      codeIn.addEventListener('input', () => codeAuto = false);
      const days = () => [...f.querySelectorAll('.day.on')].map(b => Number(b.dataset.d));
      const draw = () => {
        const st = q('start_date').value, dd = days(), { all, dates } = plan(st, dd, off);
        const len = sessMin({ start_time: q('start_time').value, end_time: q('end_time').value }), cap = Number(q('capacity').value) || 30;
        const span = dates.length ? Math.ceil((new Date(dates[dates.length-1]) - new Date(dates[0])) / 86400000 / 7 + 0.01) : 0;
        const bad = [], warn = [];
        if (codeAuto) codeIn.value = classCode(st, S.locations.find(l => l.id === q('location_id').value), q('course_type').value);
        if (!st) { f.querySelector('#plan').innerHTML = '<span class="muted">Pick the first class date.</span>'; return; }
        if (dd.length && !dd.includes(new Date(st + 'T12:00:00').getDay())) warn.push('The first class date isn\'t one of the meeting days.');
        if (!dd.length) bad.push('Pick at least one day.');
        if (len <= 0 || len > 120) bad.push('Each class must be 2 hours or less (NH limit).');
        if (dd.length * Math.min(len, 120) > 360) bad.push('That\'s more than 6 classroom hours a week (NH limit) — pick fewer days.');
        if (dates.length >= NC && span < 5) bad.push('NH requires the course to run at least 5 weeks — choose fewer days per week.');
        else if (dates.length >= NC && span < 6 && cap > 17) warn.push('Heads-up: if more than 17 students enroll, NH requires 6 weeks.');
        const offs = all.filter(d => off.has(d));
        f.querySelector('#plan').innerHTML = bad.length ? bad.map(b => `<div class="red">✕ ${b}</div>`).join('') :
          `<div><b>${NC} classes</b> · ${fmtDs(dates[0])} – <b>${fmtDs(dates[dates.length-1])}</b> (${span} weeks) · ${esc(meetsText(dd, q('start_time').value, q('end_time').value, offs))}</div>
           <div class="small muted mt">Tap a date to mark <b>no class</b> that day — the schedule moves one day later. Use this to match the dates on the registration listing.</div>
           <div class="cdates">${all.map(d => { const n = dates.indexOf(d) + 1, hol = noClassOn(d); return `<button type="button" class="cdate ${off.has(d)?'off':''} ${hol && !off.has(d)?'hol':''}" data-dt="${d}" title="${hol ? esc(hol.label || 'School holiday') : ''}"><small>${off.has(d) ? 'No class' : '#' + n}</small>${fmtDs(d)}</button>`; }).join('')}</div>
           ${all.some(d => noClassOn(d) && !off.has(d)) ? '<div class="small amber mt">Dates outlined in amber fall in a school holiday from Settings. Tap them if there\'s no class.</div>' : ''}${warn.map(w => `<div class="amber small">${w}</div>`).join('')}`;
        f.querySelectorAll('.cdate').forEach(b => b.onclick = () => { const d = b.dataset.dt; off.has(d) ? off.delete(d) : off.add(d); draw(); });
      };
      q('course_type').addEventListener('change', () => { const p = progDef(q('course_type').value);
        f.querySelectorAll('.day').forEach(b => b.classList.toggle('on', p.days.includes(Number(b.dataset.d)))); q('start_time').value = p.start; q('end_time').value = p.end; draw(); });
      f.querySelectorAll('.day').forEach(b => b.onclick = () => { b.classList.toggle('on'); draw(); });
      ['start_date','start_time','end_time','capacity'].forEach(n => q(n).addEventListener('input', draw));
      q('location_id').addEventListener('change', draw);
      f._off = off; draw(); },
    onSubmit: async (d, f) => {
      const team = instrs.filter(p => d['team_'+p.id]).map(p => p.id);
      if (!isNew) {
        const weeks = (new Date(d.end_date) - new Date(d.start_date)) / (7*86400000), need = Number(d.capacity) > 17 ? 6 : 5;
        if (weeks < need - 0.15 && !confirm(`This class is ${weeks.toFixed(1)} weeks long. NH requires at least ${need} weeks for a class of this size. Save anyway?`)) return false;
        const row = { code:d.code, location_id:d.location_id, instructor_id:d.instructor_id, course_type:d.course_type, start_date:d.start_date, end_date:d.end_date, capacity:Number(d.capacity)||30, meets:d.meets||null, instructor_ids: team };
        if (d.status) row.status = d.status;
        if (d.curriculum_version_id && d.curriculum_version_id !== c.curriculum_version_id) row.curriculum_version_id = d.curriculum_version_id;
        must(await sb.from('classes').update(row).eq('id', c.id)); toast('Class saved'); route(); return;
      }
      const form = document.querySelector('#modal-root form') || document;
      const dd = [...form.querySelectorAll('.day.on')].map(b => Number(b.dataset.d)), off = form._off || new Set();
      const { all, dates } = plan(d.start_date, dd, off), offs = all.filter(x => off.has(x));
      const len = sessMin({ start_time: d.start_time, end_time: d.end_time });
      if (!dd.length) throw new Error('Pick the days the class meets.');
      if (dates.length < NC) throw new Error('Pick the first class date.');
      if (len <= 0 || len > 120) throw new Error('Each class must be 2 hours or less.');
      if (dd.length * len > 360) throw new Error('More than 6 classroom hours a week isn\'t allowed in NH.');
      const span = Math.ceil((new Date(dates[NC-1]) - new Date(dates[0])) / 86400000 / 7 + 0.01);
      if (span < 5) throw new Error('NH requires the course to run at least 5 weeks — pick fewer days per week.');
      const row = { code:d.code, location_id:d.location_id, instructor_id:d.instructor_id, course_type:d.course_type, start_date:dates[0], end_date:dates[NC-1], curriculum_version_id: d.curriculum_version_id || newClassVer() || null,
        capacity:Number(d.capacity)||30, meets: meetsText(dd, d.start_time, d.end_time, offs), no_class_dates: offs, instructor_ids: team, status:'upcoming' };
      const r = must(await sb.from('classes').insert(row).select().single());
      CLASS_VER[r.id] = r.curriculum_version_id;
      must(await sb.from('class_sessions').insert(dates.map((dt, k) => ({ class_id:r.id, class_no:k+1, session_no:k+1, date:dt, start_time:d.start_time, end_time:d.end_time, topic:`Class ${k+1} · ${classChapters(k+1, r.id)}` }))));
      toast(`Class ${d.code} created with ${NC} classes`); location.hash = `#/class/${r.id}/dayone`;
    } });
}


/* ---------- chapters, essays, checklist ---------- */
const STU_CHECKS = [['birth_cert','Birth certificate'],['policy','Policies signed'],['family_10h','10 hours with family'],['contract_signed','School contract'],['sign_test','Sign test passed'],['glasses','Wears glasses / contacts']];
// document items are received only when a copy is on file — never ticked by hand (tap to photograph / upload)
const CK_DOC = { birth_cert:'birth_cert', policy:'policy', family_10h:'family_10h', contract_signed:'contract' };
const checkVal = (s, k, have) => CK_DOC[k] ? !!(have && have.has(CK_DOC[k])) : !!s[k];
function checklistHtml(s, editable, have) {
  return `<div class="cklist">${STU_CHECKS.map(([k,l]) => { const on = checkVal(s,k,have);
    if (CK_DOC[k]) return `<button type="button" class="ck ${on?'on':''}" data-ckdoc="${CK_DOC[k]}" ${editable?'':'disabled'} title="${on?'On file — tap to view or add pages':'Needed — tap to take a photo or upload it'}"><b>${on?'✓':'○'}</b>${l}<span class="small ${on?'':'muted'}" style="margin-left:auto">${on?'Received':'Needed'}</span></button>`;
    return `<button type="button" class="ck ${on?'on':''}" data-ck="${k}" ${editable?'':'disabled'}><b>${on?'✓':''}</b>${l}</button>`; }).join('')}</div>`;
}
function bindChecklist(root, s) {
  root.querySelectorAll('[data-ckdoc]:not([disabled])').forEach(b => b.onclick = () => studentDocs(s, () => route(), { first:[b.dataset.ckdoc] }));
  root.querySelectorAll('[data-ck]:not([disabled])').forEach(b => b.onclick = async () => {
    const k = b.dataset.ck, v = !b.classList.contains('on');
    try { must(await sb.rpc('set_student_check', { p_student: s.id, p_field: k, p_value: v }));
      b.classList.toggle('on', v); b.querySelector('b').textContent = v ? '✓' : '';
      if (k === 'policy') s.policy_signed_at = v ? new Date().toISOString() : null; else s[k] = v;
    } catch (e) { toast(friendly(e), true); } });
}
const wordCount = (t) => (String(t||'').trim().match(/\S+/g) || []).length;
// state of one chapter for one student: '' (not yet), present, absent (red), essay (green), makeup
const markState = (m) => !m ? '' : m.status === 'present' ? (m.made_up ? 'makeup' : 'present') : (m.essay_received ? 'essay' : 'absent');
const MARK_LABEL = { '':'Not yet', present:'Present', makeup:'Made up', absent:'Missed — essay due', essay:'Essay received' };
function essayModal(student, o, mark, onDone) {
  modal({ title: `${o.label} — make-up essay`, wide:true,
    body: `<p class="small muted">${esc(sname(student))} missed ${esc(o.label)}. They need a 500-word essay on the chapter. Paste it here, or just tick “Essay received” if it was handed in on paper.</p>
      ${txt('essay_text','Essay (optional)', mark?.essay_text||'', 'rows="9" id="et"')}
      <div class="row small mb"><span id="wc" class="badge">0 words</span><span class="muted">500 words needed</span></div>
      ${chk('essay_received','Essay received (500+ words)', mark?.essay_received)}
      <div class="mt" id="mkf"></div>`,
    onOpen: async (f) => {
      const t = f.querySelector('#et'), wc = f.querySelector('#wc');
      const upd = () => { const n = wordCount(t.value); wc.textContent = `${n} words`; wc.className = 'badge ' + (n >= 500 ? 'green' : n ? 'amber' : ''); };
      t.oninput = upd; upd();
      try { const ms = must(await sb.rpc('find_makeup', { p_class_no: o.class_no, p_version: verOf(student.class_id) }));
        f.querySelector('#mkf').innerHTML = `<div class="small b mb">Or sit in on Class ${o.class_no} at another location:</div>` + (ms.length ? ms.map(m => `<div class="row small" style="padding:4px 0"><span class="badge blue">${esc(m.class_code)}</span>${esc(m.location||'')} · ${fmtDs(m.date)} ${fmtTime(m.start_time)} · ${esc(m.instructor||'')}</div>`).join('') : '<div class="small muted">No upcoming Class ' + o.class_no + ' sessions scheduled.</div>');
      } catch (e) {}
    },
    onSubmit: async (d) => {
      const words = wordCount(d.essay_text);
      if (d.essay_received && d.essay_text && words < 500 && !confirm(`This essay is only ${words} words. Mark as received anyway?`)) return false;
      must(await sb.from('chapter_marks').upsert({ student_id: student.id, outline_seq: o.seq, status: 'absent', session_id: mark?.session_id || null, essay_received: !!d.essay_received, essay_words: words || mark?.essay_words || null, essay_text: d.essay_text || null, updated_by: S.profile.id, updated_at: new Date().toISOString() }, { onConflict: 'student_id,outline_seq' }));
      toast(d.essay_received ? 'Essay marked received' : 'Essay saved'); onDone && onDone();
    } });
}
function chapterStrip(student, marks, editable, onDone) {
  const M = Object.fromEntries(marks.map(m => [m.outline_seq, m]));
  const html = `<div class="chstrip">${outlineFor(student.class_id).map(o => { const st = markState(M[o.seq]);
    return `<button type="button" class="chc ${st}" data-seq="${o.seq}" title="${esc(o.label)}: ${MARK_LABEL[st]}"><small>Class ${o.class_no}</small>${esc(o.label)}</button>`; }).join('')}</div>
    <div class="row small mt muted"><span><i class="dot" style="background:var(--green)"></i> Present / essay in</span><span><i class="dot" style="background:var(--red)"></i> Missed — essay due</span><span><i class="dot" style="background:#cbd5e1"></i> Not yet</span></div>`;
  const bind = (root) => root.querySelectorAll('.chc').forEach(b => b.onclick = () => {
    const o = unitBySeq(b.dataset.seq), m = M[o.seq];
    if (m && m.status === 'absent' && editable) return essayModal(student, o, m, onDone);
    if (m?.essay_text) return modal({ title: o.label + ' essay', body: `<div style="white-space:pre-wrap">${esc(m.essay_text)}</div>`, submit: 'Close', onSubmit: () => {} });
    toast(`${o.label}: ${MARK_LABEL[markState(m)]}`); });
  return { html, bind };
}

PAGES.class = async (id, tab, sub, step) => {
  const c = must(await sb.from('classes').select('*, locations(name)').eq('id', id).single());
  const tabAsked = tab;
  tab = tab || (c.onboarded_at || c.status === 'completed' ? 'roster' : 'dayone');
  const canTeach = isAdmin() || c.instructor_id === S.profile.id || (c.instructor_ids||[]).includes(S.profile.id);
  await loadOutline();
  const onTeam = c.instructor_id === S.profile.id || (c.instructor_ids||[]).includes(S.profile.id);
  // Day one is over once the first class night has passed: the Day one tab is gone for good and only an Admin can add a student
  const today0 = localDate();
  const firstDate = must(await sb.from('class_sessions').select('date').eq('class_id', id).order('date').limit(1))[0]?.date || c.start_date;
  const dayOneOver = c.status === 'completed' || (!!firstDate && firstDate < today0);
  const canAdd = dayOneOver ? isAdminRole() : isStaff();
  if (dayOneOver && tab === 'dayone') tab = 'roster';
  S._classStarted = Object.assign(S._classStarted || {}, { [id]: dayOneOver });
  const pg = shell(`Class ${c.code}`, (teacherView() && !onTeam && c.status !== 'completed' ? `<button class="btn" id="jcl">${ic('plus')}Join class</button> ` : '') + (canAdd ? `<button class="btn p" id="obs">${ic('plus')}<span class="hide-m">${dayOneOver ? 'Add student' : 'Onboard student'}</span></button>` : '') + (isMgr() ? ` <button class="btn" id="ec">Edit class</button>` : ''));
  if (isMgr()) document.getElementById('ec').onclick = () => classForm(c);
  const jcl = document.getElementById('jcl'); if (jcl) jcl.onclick = async () => { try { must(await sb.rpc('join_class', { p_class: id })); toast(`You're on the teaching team for ${c.code}`); route(); } catch (e) { toast(friendly(e), true); } };
  if (canAdd) document.getElementById('obs').onclick = () => studentForm({ class_id: id, kind:'driver_ed' }, { onboard: true });
  const [students, sessions, prog] = await Promise.all([
    sb.from('students').select('*').eq('class_id', id).order('last_name').then(must),
    sb.from('class_sessions').select('*').eq('class_id', id).order('date').order('start_time').then(must),
    progressMap() ]);
  const todaySess = sessions.find(x => x.date === today0);
  if (!tabAsked && canTeach && c.onboarded_at && todaySess) tab = 'teach';
  const tabs = (dayOneOver ? [] : [['dayone','Day one']]).concat([['teach','Teach'],['roster','Roster'],['attendance','Attendance'],['gradebook','Gradebook'],['sessions','Syllabus'],['drives','Drives'],['overview','State forms']]);
  const totalSessMin = sessions.reduce((a,s)=>a+sessMin(s),0);
  pg.innerHTML = `<div class="row mb small"><span class="badge blue">${esc(c.status)}</span><span>${esc(c.locations?.name||'')}</span>·<span>${esc([c.instructor_id].concat((c.instructor_ids||[]).filter(x=>x!==c.instructor_id)).map(staffName).join(', '))}</span>·<span>${fmtD(c.start_date)} – ${fmtD(c.end_date)}</span>·<span>${students.length}/${c.capacity} students</span>·<span>${hrs(totalSessMin)} scheduled</span></div>
    <div class="tabs">${tabs.map(([k,l]) => `<a href="#/class/${id}/${k}" class="${tab===k?'on':''}">${l}</a>`).join('')}</div><div id="ct"></div>`;
  const ct = pg.querySelector('#ct');

  if (tab === 'dayone') {
    const ids = students.map(x => x.id);
    const [docs, inv, ps] = await Promise.all([ ids.length ? sb.from('student_documents').select('student_id,doc_key').in('student_id', ids).then(must) : [],
      ids.length ? sb.from('invites').select('student_id,relation,claimed_at').in('student_id', ids).then(must) : [], sb.rpc('payment_status').then(must) ]);
    const req = REQ_DOCS(); const pmap = Object.fromEntries(ps.map(x => [x.student_id, x]));
    const docCount = (sid) => new Set(docs.filter(d => d.student_id === sid && req.some(r => r.key === d.doc_key)).map(d => d.doc_key)).size;
    const done = students.filter(x => docCount(x.id) === req.length && x.address && x.dob).length;
    const toReview = students.filter(x => x.intake_status === 'needs_review').length;
    ct.innerHTML = `<div class="card mb ik-staff"><div class="bd"><div class="row" style="gap:14px;align-items:flex-start"><div style="flex:1;min-width:220px"><b>Opening day form</b><div class="small muted">Students scan the QR code with their phone camera and fill in their own information — the class is set automatically. Camera not working? Text them the link.</div></div>
        <div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn p" id="qr">${ic('file')}Show QR code</button><button class="btn" id="tx">${ic('chat')}Text the form</button><button class="btn g" id="cp">Copy link</button></div></div>
        ${toReview ? `<div class="alert small mt"><span><b>${toReview} form${toReview>1?'s':''} to review.</b> When you photograph each student's birth certificate or ID, tap <b>Review</b> and check the name and birth date match.</span></div>` : ''}</div></div>
      <div class="row mb"><button class="btn" id="ob">${ic('plus')}Add student by hand</button><span class="sp"></span><span class="small muted">${done} of ${students.length} complete</span></div>
      <div class="card"><div class="bd np tw">${students.length ? `<table class="t stack tbl"><thead><tr><th>Student</th><th>Form</th><th>Details</th><th>Documents</th><th>Logins</th><th>Tuition</th><th></th></tr></thead><tbody>${students.map(x => {
        const n = docCount(x.id), iv = inv.filter(i => i.student_id === x.id), pst = pmap[x.id];
        const miss = [!x.dob && 'DOB', !x.address && 'address', !x.phone && 'cell', x.payer === 'parent' && !x.parent_phone && 'parent cell'].filter(Boolean);
        return `<tr><td class="b"><a href="#/student/${x.id}">${esc(sname(x))}</a> ${sixTag(x)}</td>
          <td>${x.intake_status === 'needs_review' ? `<button class="btn sm p" data-rv="${x.id}">Review</button>` : x.intake_status === 'confirmed' ? '<span class="st green">✓ Checked</span>' : '<span class="small muted">Entered by staff</span>'}</td>
          <td>${miss.length ? `<span class="red small">Missing ${miss.join(', ')}</span>` : '<span class="st green">✓</span>'}</td>
          <td>${docTag(x.id) || '<span class="st green">✓ All</span>'}</td>
          <td class="small">${iv.length ? iv.map(i => `${i.relation === 'parent' ? 'Parent' : 'Student'} ${i.claimed_at ? '✓' : '· sent'}`).join('<br>') : '<span class="muted">Not sent</span>'}</td>
          <td>${pst ? `<span class="st ${pst.status==='paid'?'green':pst.status==='partial'?'blue':''}">${pst.status==='paid'?'Paid':pst.status==='none'?'—':money(pst.charged - pst.paid)+' due'}</span>` : '—'}</td>
          <td class="c-act"><button class="btn sm" data-ph="${x.id}">${ic('camera')}Photos</button><button class="btn sm g" data-ed="${x.id}">Edit</button></td></tr>`; }).join('')}</tbody></table>` : '<div class="empty">No students yet. Tap <b>Add student</b> as each one arrives.</div>'}</div></div>`;
    ct.querySelector('#ob').onclick = () => studentForm({ class_id: id, kind:'driver_ed' }, { onboard:true });
    const formUrl = (S.settings.app_url || (location.origin + location.pathname)).replace(/#.*$/, '') + '#/intake/' + c.intake_token;
    ct.querySelector('#cp').onclick = async () => { try { await navigator.clipboard.writeText(formUrl); toast('Form link copied'); } catch (e) { prompt('Copy this link:', formUrl); } };
    ct.querySelector('#qr').onclick = async () => {
      try { await loadScript('vendor/qrcode.js'); } catch (e) { return toast(friendly(e), true); }
      const q = window.qrcode(0, 'M'); q.addData(formUrl); q.make();
      const root = document.getElementById('modal-root');
      root.innerHTML = `<div class="qr-full"><button class="btn qr-x" data-x>✕ Close</button><img class="qr-logo" src="logo.png" alt=""><h1>Welcome to class ${esc(c.code)}!</h1>
        <p>Open your phone's <b>camera</b>, point it at this code, and tap the link to fill in your information.</p><div class="qr-code">${q.createSvgTag({ cellSize: 10, margin: 2, scalable: true })}</div>
        <p class="small">Can't scan it? Raise your hand and your instructor will text you the link.</p></div>`;
      const esc1 = (e) => { if (e.key === 'Escape') close(); };
      const close = () => { root.innerHTML = ''; document.removeEventListener('keydown', esc1); try { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) {} };
      root.querySelector('[data-x]').onclick = close; document.addEventListener('keydown', esc1);
      try { root.querySelector('.qr-full').requestFullscreen?.(); } catch (e) {}
    };
    ct.querySelector('#tx').onclick = () => modal({ title: `Text the form link — ${c.code}`, submit: 'Send texts',
      body: `<p class="small muted">Type each student's cell number — one per line, or separated by commas. Each gets a text from ${esc(SN())} with the form link for this class.</p>
        ${txt('phones', 'Cell numbers', '', 'rows="7" placeholder="603-555-1234&#10;(603) 555-9876" required')}
        ${S.settings.demo_mode === true ? '<div class="small amber">Demo mode: texts only go to the demo phone set in Settings.</div>' : S.settings.texts_live !== true ? '<div class="small amber">Texting is turned off in Settings, so these will wait until it\'s on.</div>' : ''}`,
      onSubmit: async (d) => {
        const list = String(d.phones || '').split(/[\n,;]+/).map(x => x.trim()).filter(Boolean);
        const bad = list.filter(x => { const n = x.replace(/\D/g, ''); return !(n.length === 10 || (n.length === 11 && n[0] === '1')); });
        if (!list.length) throw new Error('Type at least one cell number.');
        if (bad.length) throw new Error(`Check these numbers (10 digits, area code first): ${bad.join(', ')}`);
        const n = must(await sb.rpc('intake_text', { p_class: id, p_phones: list }));
        toast(`Form link texted to ${n} number${n === 1 ? '' : 's'}`);
      } });
    ct.querySelectorAll('[data-rv]').forEach(b => b.onclick = () => {
      const x = students.find(y => y.id === b.dataset.rv);
      const row = (k, v) => `<tr><th>${k}</th><td>${esc(v || '—')}</td></tr>`;
      const age = x.dob ? Math.floor((Date.now() - new Date(x.dob + 'T12:00:00')) / 31557600000) : null;
      modal({ title: `Review — ${sname(x)}`, wide: true, submit: '✓ Matches their ID — confirm',
        body: `<div class="note"><div>Compare the <b>name</b> and <b>date of birth</b> with the student's birth certificate or ID. Fix anything with <b>Edit details</b>.</div></div>
          <table class="t kv">${row('Name', [x.first_name, x.middle_name, x.last_name].filter(Boolean).join(' '))}${row('Sex', x.sex)}${row('Date of birth', x.dob ? `${fmtD(x.dob)} (age ${age})` : '')}
          ${row('Student cell', x.phone)}${row('Email', x.email)}${row('High school', x.high_school)}
          ${row('Home address', [x.address, x.city, [x.state, x.zip].filter(Boolean).join(' ')].filter(Boolean).join(', '))}${row('House color', x.house_color)}${row('Second address', x.address2)}
          ${row('Parent / guardian', x.parent_name)}${row('Parent cell', x.parent_phone)}${row('Parent email', x.parent_email)}${row('Texts OK', x.sms_consent ? 'Yes' : 'No')}${row('Additional info', x.notes)}
          ${row('Electronic device policy', x.device_policy_signed_at ? `${x.device_policy_sig ? `<img class="sig-img" src="${esc(x.device_policy_sig)}" alt="Signature"> ` : ''}Signed "${x.device_policy_name}" · ${fmtDT(x.device_policy_signed_at)}` : 'Not signed')}</table>
          <button type="button" class="btn mt" id="rved">Edit details</button>`,
        onOpen: (f, close) => { f.querySelector('#rved').onclick = () => { close(); studentForm(x); }; },
        onSubmit: async () => { must(await sb.rpc('intake_confirm', { p_student: x.id })); toast('Confirmed'); route(); } });
    });

    ct.querySelectorAll('[data-ph]').forEach(b => b.onclick = () => studentDocs(students.find(x => x.id === b.dataset.ph), () => route()));
    ct.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => studentForm(students.find(x => x.id === b.dataset.ed)));
    if (!c.onboarded_at && students.length) sb.from('classes').update({ onboarded_at: new Date().toISOString() }).eq('id', id).then(() => {});
  }


  // Drives for this class: who still needs hours + (Drives tab) every instructor's availability to book into.
  const classDrives = async (el, head, base, withCal) => {
      const ids = students.map(x => x.id); const nowIso = new Date().toISOString();
      const [asDriver, asObs] = ids.length ? await Promise.all([
        sb.from('lessons').select('student_id,starts_at').eq('status','scheduled').gte('starts_at', nowIso).in('student_id', ids).order('starts_at').then(must),
        sb.from('lessons').select('observer_id,starts_at').eq('status','scheduled').gte('starts_at', nowIso).in('observer_id', ids).order('starts_at').then(must) ]) : [[], []];
      await loadForf();
      const nextOf = (sid) => asDriver.find(l => l.student_id === sid)?.starts_at || null;
      const bookedN = (sid) => asDriver.filter(l => l.student_id === sid).length;
      const obsN = (sid) => asObs.filter(l => l.observer_id === sid).length;
      const doneHrs = (x) => { const p = prog[x.id] || {}; return (p.btw_min||0) >= 600 && (p.obs_min||0) >= 360; };
      const sort = ['need','town','name'].includes(new URLSearchParams(location.hash.split('?')[1]||'').get('sort')) ? new URLSearchParams(location.hash.split('?')[1]).get('sort') : 'need';
      const list = students.filter(x => x.status !== 'withdrawn').slice().sort((a,b) => sort === 'town' ? (a.city||'~').localeCompare(b.city||'~') || a.last_name.localeCompare(b.last_name)
        : sort === 'name' ? a.last_name.localeCompare(b.last_name) : (doneHrs(a) - doneHrs(b)) || ((prog[a.id]?.btw_min||0) - (prog[b.id]?.btw_min||0)) || a.last_name.localeCompare(b.last_name));
      const need = list.filter(x => !doneHrs(x)), none = need.filter(x => !nextOf(x.id));
      el.innerHTML = head + `<div class="alert ${none.length ? '' : 'blue'} small mb"><div><b>${need.length} of ${list.length}</b> still need hours · <b class="${none.length?'red':''}">${none.length}</b> ${none.length===1?'has':'have'} no drive booked${none.length ? ' — schedule them first' : ''} · <b>${asDriver.length}</b> drives booked</div></div>
        <div class="card"><div class="hd"><h3>Schedule drives for this class</h3><span class="sp"></span><div class="seg">${[['need','Needs hours'],['town','By town'],['name','A–Z']].map(([k,l]) => `<a class="${sort===k?'on':''}" href="${base}?sort=${k}">${l}</a>`).join('')}</div></div>
        <div class="bd np tw"><table class="t stack"><thead><tr><th>Student</th><th>Town · school</th><th>Behind the wheel (10h)</th><th>Observation (6h)</th><th>Next drive</th><th></th></tr></thead><tbody>
        ${list.map(x => { const p = prog[x.id] || {}; const nx = nextOf(x.id); const fd = (S.forf||{})[x.id];
          return `<tr><td class="b"><a href="#/student/${x.id}">${esc(sname(x))}</a> ${sixTag(x)}${x.payer==='student'?' <span class="badge">Adult</span>':''}${x.night_consent?' <span class="badge" title="Parent OK\'d drives until 10 p.m.">Night OK</span>':''}</td>
            <td>${townTag(x.city) || '<span class="muted small">No town</span>'}<div class="small muted">${esc(x.high_school||'')}</div></td>
            <td>${bar(p.btw_min,600)}<span class="small">${hrs(p.btw_min)}</span></td>
            <td>${bar(p.obs_min,360)}<span class="small">${hrs(p.obs_min)}</span>${obsN(x.id) ? `<div class="small muted">${obsN(x.id)} booked</div>` : ''}</td>
            <td class="small">${nx ? `${fmtDT(nx)}${bookedN(x.id) > 1 ? `<div class="muted">+${bookedN(x.id)-1} more</div>` : ''}` : doneHrs(x) ? '<span class="st green">Hours done ✓</span>' : '<span class="red">None booked</span>'}${fd ? `<div><span class="badge red">Forfeit $${fd} due</span></div>` : ''}</td>
            <td class="c-act">${doneHrs(x) ? '' : `<button class="btn sm ${nx?'':'p'}" data-sch="${x.id}" ${fd?'title="The forfeit fee must be paid before the next drive"':''}>${ic('cal')}Book drive</button>`}</td></tr>`; }).join('') || '<tr><td colspan="6" class="empty">No students in this class yet.</td></tr>'}
        </tbody></table></div></div>` + (withCal ? `<div class="card mt"><div class="hd"><h3>Instructors' driving availability</h3><span class="small muted">Tap a time to book a drive</span></div><div class="bd" id="cdcal"></div></div>` : '');
      el.querySelectorAll('[data-sch]').forEach(b => b.onclick = () => findTimes(students.find(x => x.id === b.dataset.sch), c));
      if (withCal) availCalendar(el.querySelector('#cdcal'), { staff:true, onBook: (o) => lessonForm({ slot:o, instructorId:o.instructor_id }), onAsk: (o) => lessonForm({ slot:o, instructorId:o.instructor_id }) });
    };

  // ---------- Teach: the guided class night — ① attendance ② lesson ③ quiz ④ drives ----------
  let teachHead = '', teachStep = null, teachSess = null;
  if (tab === 'teach') {
    teachSess = sessions.find(x => x.id === sub) || todaySess || sessions.find(x => x.date >= today0) || sessions[sessions.length - 1];
    if (!teachSess) { ct.innerHTML = '<div class="empty">Schedule the classes first (Syllabus tab → Generate classes).</div>'; return; }
    sub = teachSess.id;
    const tseqs = outlineFor(id).filter(o => o.class_no === teachSess.class_no), testSeqs = tseqs.filter(o => o.has_test).map(o => o.seq);
    const [tm, titems] = await Promise.all([
      tseqs.length ? sb.from('chapter_marks').select('student_id,status').eq('session_id', teachSess.id).eq('outline_seq', tseqs[0].seq).then(must) : [],
      testSeqs.length ? sb.from('grade_items').select('*').eq('class_id', id).is('archived_at', null).in('outline_seq', testSeqs).order('sort').then(must) : [] ]);
    const qg = titems.length ? must(await sb.from('grades').select('item_id,student_id,wrong').in('item_id', titems.map(i => i.id))) : [];
    const here = tm.filter(m => m.status === 'present').map(m => m.student_id);
    const attDone = students.length > 0 && students.every(x => tm.some(m => m.student_id === x.id));
    const quizDone = attDone && (!testSeqs.length || (here.length > 0 && titems.length >= testSeqs.length && titems.every(it => here.every(sid => qg.some(g => g.item_id === it.id && g.student_id === sid && g.wrong != null)))));
    teachStep = ['attendance','lesson','quiz','drives'].includes(step) ? step : !attDone ? 'attendance' : !quizDone ? 'lesson' : 'drives';
    const STEPS = [['attendance','Attendance', attDone], ['lesson','Teach lesson', quizDone], ['quiz', testSeqs.length ? 'Quiz grades' : 'No quiz', quizDone], ['drives','Drives', false]];
    teachHead = (!c.onboarded_at && !dayOneOver ? `<a class="pill-link mb warn" href="#/class/${id}/dayone">${ic('users')}<span><b>Day one:</b> onboard your students first</span><span class="sp"></span><span class="btn sm p">Start onboarding</span></a>` : '') + `<div class="steps mb">${STEPS.map(([k,l,d],i) => `<a href="#/class/${id}/teach/${teachSess.id}/${k}" class="${k===teachStep?'on':''} ${d?'done':''}"><b>${d?'✓':i+1}</b><span>${l}</span></a>`).join('')}</div>`;
    const sessCard = `<div class="card mb"><div class="bd"><div class="row"><select class="i" id="tss" style="max-width:420px">${sessions.map(x=>`<option value="${x.id}" ${x.id===teachSess.id?'selected':''}>Class ${x.class_no||'?'} · ${fmtDs(x.date)}${x.date===today0?' (tonight)':''} · ${esc(classChapters(x.class_no, id))}</option>`).join('')}</select></div>
        <div class="tonight mt"><div class="cno big">${teachSess.class_no||'?'}</div><div><div class="b" style="font-size:1.2em">${esc(classChapters(teachSess.class_no, id) || 'No chapters set')}</div><div class="small muted">${fmtD(teachSess.date)} · ${fmtTime(teachSess.start_time)}–${fmtTime(teachSess.end_time)} · ${esc(c.locations?.name||'')}</div>${(() => { const nx = sessions.find(x => x.date > teachSess.date && x.class_no); return nx ? `<div class="small mt">📖 <b>Assign for next class</b> (Class ${nx.class_no}, ${fmtDs(nx.date)}): ${esc(readFor(nx.class_no, id))}</div>` : ''; })()}</div></div></div></div>`;
    const wireSess = () => { const t = ct.querySelector('#tss'); if (t) t.onchange = (e) => location.hash = `#/class/${id}/teach/${e.target.value}`; };

    if (teachStep === 'lesson') {
      await loadManual();
      let lessonQs = []; try { lessonQs = must(await sb.from('question_bank').select('id,section_id,prompt,answer,answer_status').eq('active', true)); } catch (e) {}
      const lessonNotes = {}; try { must(await sb.from('unit_notes').select('*').in('unit_seq', tseqs.map(o => o.seq))).forEach(n => lessonNotes[n.unit_seq] = n.body); } catch (e) {}
      const absent = students.filter(x => tm.some(m => m.student_id === x.id && m.status === 'absent'));
      let tres = []; try { tres = must(await sb.from('teach_resources').select('*').in('unit_label', tseqs.map(o => o.label)).order('sort')); } catch (e) {}
      ct.innerHTML = teachHead + sessCard + teachGuideHtml(tseqs, tres, attDone) + `<div class="card mb"><div class="hd"><h3>Tonight's lesson</h3></div><div class="bd">
          ${tseqs.length ? lessonPlanHtml(tseqs, teachSess.id, lessonNotes, lessonQs) + (tseqs.some(o => (o.refs||[]).length) ? `<button type="button" class="btn mt" id="pquiz">${ic('file')}Print a quiz from the question bank</button>` : '') : '<div class="muted">No chapters are set for this class number.</div>'}
          ${teachSess.is_motorcycle ? '<div class="alert blue mt">Tonight includes the <b>45-minute motorcycle safety segment</b> (required by the state).</div>' : ''}
          ${teachSess.is_tractor_trailer ? '<div class="alert blue mt">Tonight includes the <b>45-minute tractor-trailer awareness segment</b> (required by the state).</div>' : ''}
          <div class="small mt">${attDone ? `<b>${here.length} of ${students.length}</b> students here.` : '<span class="red">Attendance hasn\'t been taken yet.</span>'}${absent.length ? ` Absent: ${absent.map(x => esc(sname(x))).join(', ')} — they'll owe a make-up essay.` : ''}</div></div>
        <div class="ft row"><span class="sp"></span>${testSeqs.length ? `<a class="btn p big" href="#/class/${id}/teach/${teachSess.id}/quiz">Lesson done — record quiz grades</a>` : `<a class="btn p big" href="#/class/${id}/teach/${teachSess.id}/drives">Lesson done — schedule drives</a>`}</div></div>`;
      bindLessonPlan(ct, teachSess.id); bindTeachGuide(ct);
      const pq = ct.querySelector('#pquiz'); if (pq) pq.onclick = () => quizModal(tseqs, `Class ${teachSess.class_no} · ${classChapters(teachSess.class_no, id)}`);
      wireSess(); return;
    }

    if (teachStep === 'quiz') {
      let items = titems;
      const missing = tseqs.filter(o => testSeqs.includes(o.seq) && !items.some(i => i.outline_seq === o.seq));
      if (missing.length && canTeach) { try { items = items.concat(must(await sb.from('grade_items').insert(missing.map(o => ({ class_id:id, name: o.is_final ? 'Final exam' : Number(o.class_no) === 1 ? 'Entrance Sign Exam' : 'Class ' + o.class_no + ' quiz', kind: o.is_final ? 'final' : 'test', max_points: o.questions || (Number(o.class_no) === 1 ? 20 : 25), sort: o.sort, outline_seq: o.seq }))).select())).sort((a,b) => (a.sort??0)-(b.sort??0)); } catch (e) { toast(friendly(e), true); } }
      // make-up students tonight (booked on the School calendar or added on Attendance): graded into their own class's gradebook
      const vb = must(await sb.from('makeup_bookings').select('student_id, students(id,first_name,last_name,class_id,classes(curriculum_version_id))').eq('session_id', teachSess.id).eq('status','booked'));
      const vm = must(await sb.from('chapter_marks').select('student_id,status, students(id,first_name,last_name,class_id,classes(curriculum_version_id))').eq('session_id', teachSess.id));
      const vis = new Map(); vb.concat(vm).forEach(r => { const v = r.students; if (v && v.class_id !== id && !vis.has(v.id)) { if (v.classes) CLASS_VER[v.class_id] = v.classes.curriculum_version_id; vis.set(v.id, v); } });
      const vAbsent = new Set(vm.filter(r => r.status === 'absent').map(r => r.student_id));
      const visitors = [...vis.values()], vItems = {};
      if (visitors.length && items.length) {
        const gi = must(await sb.from('grade_items').select('*').is('archived_at', null).in('class_id', [...new Set(visitors.map(v => v.class_id))]));
        for (const v of visitors) {
          const theirs = unitsForStudentClass(v, teachSess.class_no).filter(o => o.has_test);
          for (let k = 0; k < items.length; k++) { const it = items[k]; const o = theirs.find(u => u.seq === it.outline_seq) || theirs[k]; if (!o) continue;
            let mine = gi.find(g => g.class_id === v.class_id && g.outline_seq === o.seq);
            if (!mine && canTeach) { try { mine = must(await sb.from('grade_items').insert({ class_id:v.class_id, name: o.is_final ? 'Final exam' : Number(o.class_no) === 1 ? 'Entrance Sign Exam' : 'Class ' + o.class_no + ' quiz', kind: o.is_final ? 'final' : 'test', max_points: o.questions || (Number(o.class_no) === 1 ? 20 : 25), sort: o.sort, outline_seq: o.seq }).select().single()); gi.push(mine); } catch (e) { toast(friendly(e), true); } }
            if (mine) vItems[v.id + ':' + it.id] = mine; } }
        const vIds = [...new Set(Object.values(vItems).map(x => x.id))];
        if (vIds.length) qg.push(...must(await sb.from('grades').select('item_id,student_id,wrong').in('item_id', vIds).in('student_id', visitors.map(v => v.id))));
      }
      const allItems = items.concat(Object.values(vItems));
      const G = {}; qg.forEach(g => G[g.item_id+':'+g.student_id] = g); const P = passPct();
      const st = (x) => tm.find(m => m.student_id === x.id)?.status;
      // end-of-class reminders from the lesson notes (lines starting "End of class:"), e.g. Class 2: hand out the DMV Questions Packet
      let eoc = []; try { must(await sb.from('unit_notes').select('body').in('unit_seq', tseqs.map(o => o.seq))).forEach(n => String(n.body || '').split('\n').forEach(l => { if (/^\s*(\d+\.\s*)?end of class:/i.test(l)) eoc.push(l.replace(/^\s*(\d+\.\s*)?end of class:\s*/i, '')); })); } catch (e) {}
      const eocHtml = eoc.length ? `<div class="alert blue mb"><span><b>End of class:</b> ${eoc.map(esc).join(' · ')}</span></div>` : '';
      ct.innerHTML = teachHead + sessCard + eocHtml + (!testSeqs.length ? `<div class="card"><div class="bd">There's no quiz for Class ${teachSess.class_no}. <a href="#/class/${id}/teach/${teachSess.id}/drives">Go to scheduling drives →</a></div></div>` :
        `<div class="card"><div class="hd"><h3>Quiz grades</h3><span class="sp"></span><span class="small muted">Type the <b>number wrong</b> · passing is ${P}% · saves as you go</span></div>
        <div class="bd np tw"><table class="t gb"><thead><tr><th>Student</th>${items.map(it => `<th>${esc(it.name.replace(/ (test|quiz)$/,''))}<div class="muted" style="text-transform:none">${it.max_points} Q</div></th>`).join('')}</tr></thead><tbody>
        ${students.map(x => { const a = st(x) === 'absent';
          return `<tr><td class="b">${esc(sname(x))} ${sixTag(x)}${a ? ' <span class="badge red">Absent</span>' : ''}</td>${items.map(it => { const g = G[it.id+':'+x.id]; const w = g?.wrong ?? '';
            const pc = g && g.wrong != null ? Math.round((it.max_points - g.wrong) / it.max_points * 1000) / 10 : null;
            return a ? `<td class="small muted">Make-up essay</td>` : `<td><input ${canTeach?'':'disabled'} data-it="${it.id}" data-s="${x.id}" value="${w}" inputmode="numeric" placeholder="# wrong" class="${pc==null?'':pc>=P?'pass':'fail'}"><div class="pc" data-pc="${it.id}:${x.id}">${pc==null?'':pc+'%'}</div></td>`; }).join('')}</tr>`; }).join('')}
        ${visitors.map(x => { const a = vAbsent.has(x.id);
          return `<tr><td class="b">${esc(sname(x))} <span class="badge amber">Make-up</span>${a ? ' <span class="badge red">Absent</span>' : ''}</td>${items.map(hi => { const it = vItems[x.id + ':' + hi.id]; if (!it) return '<td class="small muted">—</td>';
            const g = G[it.id+':'+x.id]; const w = g?.wrong ?? ''; const pc = g && g.wrong != null ? Math.round((it.max_points - g.wrong) / it.max_points * 1000) / 10 : null;
            return a ? `<td class="small muted">Make-up essay</td>` : `<td><input ${canTeach?'':'disabled'} data-it="${it.id}" data-s="${x.id}" value="${w}" inputmode="numeric" placeholder="# wrong" class="${pc==null?'':pc>=P?'pass':'fail'}"><div class="pc" data-pc="${it.id}:${x.id}">${pc==null?'':pc+'%'}</div></td>`; }).join('')}</tr>`; }).join('')}
        </tbody></table></div><div class="ft row"><span class="small muted" id="qleft"></span><span class="sp"></span><a class="btn p big" href="#/class/${id}/teach/${teachSess.id}/drives">Next — schedule drives</a></div></div>`);
      const left = () => { const n = ct.querySelectorAll('input[data-it]').length - [...ct.querySelectorAll('input[data-it]')].filter(i => i.value.trim() !== '').length; const q = ct.querySelector('#qleft'); if (q) q.textContent = n ? `${n} score${n===1?'':'s'} still to enter` : 'All scores entered ✓'; };
      left(); wireSess();
      ct.querySelectorAll('input[data-it]').forEach(i => i.onchange = async () => {
        const it = allItems.find(x => x.id === i.dataset.it); const raw = i.value.trim(); const w = raw === '' ? null : Number(raw);
        if (w != null && (isNaN(w) || w < 0 || w > it.max_points)) { toast(`Enter 0–${it.max_points}`, true); return; }
        const pts = w == null ? null : it.max_points - w;
        try { must(await sb.from('grades').upsert({ item_id:it.id, student_id:i.dataset.s, points:pts, wrong:w, entered_by:S.profile.id, updated_at:new Date().toISOString() }, { onConflict:'item_id,student_id' }));
          const pc = pts == null ? null : Math.round(pts / it.max_points * 1000) / 10; i.className = pc==null?'':pc>=P?'pass':'fail'; ct.querySelector(`[data-pc="${it.id}:${i.dataset.s}"]`).textContent = pc==null?'':pc+'%'; left();
        } catch (e) { toast(friendly(e), true); } });
      return;
    }

    if (teachStep === 'drives') { await classDrives(ct, teachHead, `#/class/${id}/teach/${teachSess.id}/drives`, true); return; }
  }
  const attMode = tab === 'attendance' || (tab === 'teach' && teachStep === 'attendance');

  if (tab === 'drives') { await classDrives(ct, '', `#/class/${id}/drives`, true); return; }

  if (tab === 'roster') {
    ct.innerHTML = `<div class="card"><div class="hd"><h3>Students</h3><span class="sp"></span>${isStaff()?`<button class="btn sm p" id="as">${ic('plus')}Add student</button>`:''}</div><div class="bd np tw">${students.length ? `<table class="t stack"><thead><tr><th>Student</th><th>Classroom (30h)</th><th>Behind wheel (10h)</th><th>Observation (6h)</th><th class="hide-m">Missed / essays</th></tr></thead><tbody>${students.map(s => { const p = prog[s.id]||{};
      return `<tr class="click" onclick="location.hash='#/student/${s.id}'"><td class="b">${esc(sname(s))} ${sixTag(s)}${s.iep?' <span class="badge">IEP</span>':''}${s.glasses?' <span class="badge">👓</span>':''}<div>${townTag(s.city)}</div></td><td>${bar(p.classroom_min,1800)}<span class="small">${hrs(p.classroom_min)}</span></td><td>${bar(p.btw_min,600)}<span class="small">${hrs(p.btw_min)}</span></td><td>${bar(p.obs_min,360)}<span class="small">${hrs(p.obs_min)}</span></td><td class="hide-m">${p.chapters_absent ? `<span class="badge ${p.essays_missing?'red':'green'}">${p.chapters_absent} missed${p.essays_missing?` · ${p.essays_missing} due`:' · in'}</span>`:'—'}</td></tr>`; }).join('')}</tbody></table>` : '<div class="empty">No students yet.</div>'}</div></div>`;
    if (isStaff()) ct.querySelector('#as').onclick = () => studentForm({ class_id: id }, { onboard: true });
  }

  if (tab === 'sessions') {
    const mc = sessions.filter(s=>s.is_motorcycle).length, tt = sessions.filter(s=>s.is_tractor_trailer).length;
    const warn = []; const byDay = {}, byWeek = {};
    sessions.forEach(s => { byDay[s.date]=(byDay[s.date]||0)+sessMin(s); const d=new Date(s.date+'T12:00:00'); const wk = addDays(s.date, -d.getDay()); byWeek[wk]=(byWeek[wk]||0)+sessMin(s); });
    Object.entries(byDay).forEach(([d,m]) => m>120 && warn.push(`${fmtD(d)} has ${hrs(m)} of class — max 2 hours per day.`));
    Object.entries(byWeek).forEach(([w,m]) => m>360 && warn.push(`Week of ${fmtD(w)} has ${hrs(m)} — max 6 hours per week (Sun–Sat).`));
    if (sessions.length && totalSessMin < 1800) warn.push(`Only ${hrs(totalSessMin)} scheduled — NH requires at least 30 classroom hours.`);
    if (sessions.length && !mc) warn.push('No session is marked as the 45-min motorcycle safety segment.'); if (sessions.length && !tt) warn.push('No session is marked as the 45-min tractor-trailer awareness segment.');
    const NC = classCount(id) || 15;
    const missing = [...Array(NC)].map((_,i)=>i+1).filter(n => !sessions.some(x => x.class_no === n));
    const teachers = S.staff.filter(p => p.active && teaches(p));
    ct.innerHTML = `${warn.map(w=>`<div class="alert">${esc(w)}</div>`).join('')}
      ${sessions.length && missing.length ? `<div class="alert small">Not scheduled yet: Class ${missing.join(', ')}</div>`:''}
      <div class="card"><div class="hd"><h3>Classes 1–${NC}</h3><span class="small muted">${esc(verName(verOf(id)))}</span><span class="sp"></span>${isMgr()?`<button class="btn sm ${sessions.length?'':'p'}" id="gen">Generate ${NC} classes</button><button class="btn sm" id="ads">${ic('plus')}Add one</button>`:''}</div>
      <div class="bd np tw">${sessions.length?`<table class="t stack"><thead><tr><th>Class</th><th>Chapters</th><th>Date</th><th>Time</th><th>Taught by</th><th></th></tr></thead><tbody>${sessions.map(x=>`<tr><td class="b"><span class="cno">${x.class_no||'—'}</span></td><td>${esc(classChapters(x.class_no, id)||x.topic||'')} ${x.is_motorcycle?'<span class="badge blue">Motorcycle</span>':''} ${x.is_tractor_trailer?'<span class="badge blue">Tractor-trailer</span>':''}</td><td>${fmtDs(x.date)}</td><td>${fmtTime(x.start_time)}–${fmtTime(x.end_time)}</td><td>${esc(staffName(sessTeacher({ ...x, classes:c })))}${x.taught_by && x.taught_by!==c.instructor_id?' <span class="badge amber">Sub</span>':''}</td><td style="text-align:right"><a class="btn sm" href="#/class/${id}/attendance/${x.id}">Attendance</a> ${isMgr()||canTeach?`<button class="btn sm" data-es="${x.id}">Edit</button>`:''}</td></tr>`).join('')}</tbody></table>`:'<div class="empty">No classes scheduled yet. Tap “Generate ${NC} classes” to build the whole course from this class’s curriculum.</div>'}</div></div>`;
    const sessForm = (x={}) => modal({ title: x.id?'Edit class session':'Add class session',
      body:`<div class="fr">${sel('class_no','Class #', [...Array(NC)].map((_,i)=>[i+1, `Class ${i+1} · ${classChapters(i+1, id)}`]), x.class_no||missing[0]||1, isMgr()?'':'disabled')}${sel('taught_by','Taught by (substitute?)', [['','— class instructor —']].concat(teachers.map(p=>[p.id,p.full_name])), x.taught_by||'')}</div>
        ${isMgr()?`<div class="fr3">${inp('date','Date', x.date||c.start_date||'', 'date','required')}${inp('start_time','Start', (x.start_time||'18:00').slice(0,5), 'time','required')}${inp('end_time','End', (x.end_time||'20:00').slice(0,5), 'time','required')}</div>
        ${chk('is_motorcycle','Includes 45-min motorcycle safety segment', x.is_motorcycle)}${chk('is_tractor_trailer','Includes 45-min tractor-trailer awareness segment', x.is_tractor_trailer)}`:''}`,
      onSubmit: async (d) => {
        if (!isMgr()) { must(await sb.from('class_sessions').update({ taught_by: d.taught_by||null }).eq('id', x.id)); toast('Saved'); return route(); }
        const n = Number(d.class_no), off = noClassOn(d.date);
        if (off && !confirm(`${fmtDs(d.date)} is during ${off.label || 'a no-class break'} (${fmtRange(off)}). Schedule a class that day anyway?`)) return false;
        const row = { class_id:id, class_no:n, session_no:n, topic:`Class ${n} · ${classChapters(n, id)}`, date:d.date, start_time:d.start_time, end_time:d.end_time, taught_by:d.taught_by||null, is_motorcycle:!!d.is_motorcycle, is_tractor_trailer:!!d.is_tractor_trailer };
        if (x.id) must(await sb.from('class_sessions').update(row).eq('id', x.id)); else must(await sb.from('class_sessions').insert(row)); toast('Saved'); route(); } });
    ct.querySelectorAll('[data-es]').forEach(b => b.onclick = () => sessForm(sessions.find(x => x.id === b.dataset.es)));
    if (isMgr()) {
      ct.querySelector('#ads').onclick = () => sessForm();
      ct.querySelector('#gen').onclick = () => modal({ title:`Generate Classes 1–${NC}`, body:`<p class="small muted">Creates any missing classes (1–${NC}) in this class’s curriculum order, on the weekdays you pick, starting from the first date, skipping this class's no-class dates${(c.no_class_dates||[]).length ? ` (${c.no_class_dates.map(mdShort).join(', ')})` : ''}. NH limits: 2 hrs/day, 6 hrs/week.</p>
        <div class="fr">${inp('from','First class date', c.start_date||'', 'date','required')}<div></div></div>
        <div class="row mb">${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((d,i)=>`<label class="chk"><input type="checkbox" name="d${i}" ${[2,3,4].includes(i)?'checked':''}> ${d}</label>`).join('')}</div>
        <div class="fr">${inp('start_time','Start', '18:00', 'time')}${inp('end_time','End', '20:00', 'time')}</div>
        <div class="small muted">Will create: Class ${missing.join(', ') || `— (all ${NC} already exist)`}</div>`,
        submit:'Generate', onSubmit: async (d) => {
          const len = sessMin({ start_time:d.start_time, end_time:d.end_time }); if (len<=0 || len>120) throw new Error('Each class must be 2 hours or less.');
          const days = [0,1,2,3,4,5,6].filter(i => d['d'+i]); if (!days.length) throw new Error('Pick at least one weekday.');
          if (!missing.length) throw new Error(`All ${NC} classes already exist.`);
          const taken = new Set(sessions.map(x => x.date)); let cur = d.from, rows = [], i = 0;
          while (i < missing.length && rows.length < 40 && cur < addDays(d.from, 400)) { const wd = new Date(cur+'T12:00:00').getDay();
            if (days.includes(wd) && !taken.has(cur) && !(c.no_class_dates||[]).includes(cur)) { const n = missing[i++]; rows.push({ class_id:id, class_no:n, session_no:n, date:cur, start_time:d.start_time, end_time:d.end_time, topic:`Class ${n} · ${classChapters(n, id)}` }); }
            cur = addDays(cur,1); }
          must(await sb.from('class_sessions').insert(rows)); toast(`${rows.length} classes created`); route(); } });
    }
  }

  if (attMode) {
    const sess = sessions.find(x => x.id === sub) || sessions.find(x => x.date === localDate()) || sessions.filter(x => x.date <= localDate()).pop() || sessions[0];
    const view = sub === 'grid' && tab !== 'teach' ? 'grid' : 'tonight';
    const OL = outlineFor(id); const seqs = OL.filter(o => o.class_no === sess?.class_no);
    const ids = students.map(x => x.id);
    let marks = ids.length ? must(await sb.from('chapter_marks').select('*').in('student_id', ids)) : [];
    // make-up visitors: students from other classes marked on this session
    let visitors = [];
    if (sess) { const vm = must(await sb.from('chapter_marks').select('*, students(id,first_name,last_name,city,class_id)').eq('session_id', sess.id));
      visitors = vm.filter(m => m.students && m.students.class_id !== id); const seen = new Set();
      visitors = visitors.filter(m => !seen.has(m.student_id) && seen.add(m.student_id)).map(m => m.students);
      marks = marks.concat(vm.filter(m => m.students && m.students.class_id !== id));
      // make-ups booked ahead on the School calendar (0029) are on tonight's roster too
      const bk = must(await sb.from('makeup_bookings').select('student_id, students(id,first_name,last_name,city,class_id,classes(curriculum_version_id))').eq('session_id', sess.id).eq('status', 'booked'));
      bk.forEach(b => { if (b.students && !seen.has(b.student_id)) { seen.add(b.student_id); if (b.students.classes) CLASS_VER[b.students.class_id] = b.students.classes.curriculum_version_id; visitors.push(b.students); } });
      if (visitors.length) marks = marks.concat(must(await sb.from('chapter_marks').select('*').in('student_id', visitors.map(v => v.id)))); }
    const M = {}; marks.forEach(m => M[m.student_id+':'+m.outline_seq] = m);
    const canMark = isMgr() || canTeach || (sess && sess.taught_by === S.profile.id);
    const roster = students.concat(visitors);
    const rdocs = roster.length ? must(await sb.from('student_documents').select('student_id,doc_key').in('student_id', roster.map(x => x.id))) : [];
    const haveBy = {}; rdocs.forEach(d => (haveBy[d.student_id] = haveBy[d.student_id] || new Set()).add(d.doc_key));
    const checksCell = (st) => `<div class="mini">${STU_CHECKS.slice(0,3).map(([k,l]) => `<span class="${checkVal(st,k,haveBy[st.id])?'on':''}" title="${l}">${l.split(' ')[0]}</span>`).join('')}${isMgr()?payBadge(st.id):''}</div>`;
    const head = tab === 'teach' ? teachHead : `<div class="row mb"><div class="seg"><a class="${view==='tonight'?'on':''}" href="#/class/${id}/attendance/${sess?.id||''}">Tonight</a><a class="${view==='grid'?'on':''}" href="#/class/${id}/attendance/grid">Whole course</a></div><span class="sp"></span></div>`;
    if (!sess) { ct.innerHTML = '<div class="empty">Schedule the classes first (Syllabus tab → Generate classes).</div>'; return; }

    if (view === 'grid') {
      ct.innerHTML = head + `<div class="card"><div class="hd"><h3>Attendance — all chapters</h3><span class="small muted">Red = missed (essay due) · Green = present / essay in · tap a red box to record the essay</span></div>
        <div class="bd np tw"><table class="t agrid"><thead><tr><th>Student</th>${OL.map(o=>`<th title="Class ${o.class_no} · ${esc(o.label)}"><small>${o.class_no}</small>${esc(o.label.length > 6 ? o.label.replace('Ch ','').replace('Opening class','Open').replace('Signs','Sg').replace('Review','Rv').replace('Final','Fn').slice(0,6) : o.label.replace('Ch ',''))}</th>`).join('')}<th>Essays due</th></tr></thead><tbody>${students.map(st => { let due = 0;
          return `<tr><td class="b"><a href="#/student/${st.id}">${esc(sname(st))}</a> ${sixTag(st)}${townTag(st.city)}</td>${OL.map(o => { const m = M[st.id+':'+o.seq], k = markState(m); if (k==='absent') due++;
            return `<td><button class="ac ${k}" data-s="${st.id}" data-seq="${o.seq}" title="${esc(o.label)}: ${MARK_LABEL[k]}">${k==='absent'?'✕':k===''?'':'✓'}</button></td>`; }).join('')}<td>${due?`<span class="badge red">${due}</span>`:'<span class="badge green">0</span>'}</td></tr>`; }).join('')}</tbody></table></div></div>`;
      ct.querySelectorAll('.ac').forEach(b => b.onclick = () => { const st = students.find(x => x.id === b.dataset.s), o = unitBySeq(b.dataset.seq), m = M[st.id+':'+o.seq];
        if (m?.status === 'absent' && canMark) essayModal(st, o, m, () => route()); else toast(`${sname(st)} · ${o.label}: ${MARK_LABEL[markState(m)]}`); });
      return;
    }

    ct.innerHTML = head + `<div class="card mb"><div class="bd"><div class="row"><select class="i" id="ss" style="max-width:420px;font-size:1.05em">${sessions.map(x=>`<option value="${x.id}" ${x.id===sess.id?'selected':''}>Class ${x.class_no||'?'} · ${fmtDs(x.date)} · ${esc(classChapters(x.class_no, id))}</option>`).join('')}</select><span class="sp"></span>
        ${canMark?`<label class="small">Taught by <select class="i" id="tb" style="width:auto;display:inline-block">${[['', staffName(c.instructor_id)+' (class instructor)']].concat(S.staff.filter(p=>p.active&&teaches(p)&&p.id!==c.instructor_id).map(p=>[p.id,p.full_name])).map(([v,l])=>`<option value="${v}" ${(sess.taught_by||'')===v?'selected':''}>${esc(l)}</option>`).join('')}</select></label>`:''}</div>
        <div class="team mt"><span class="small muted">Teaching team</span>${[c.instructor_id].concat((c.instructor_ids||[]).filter(x => x !== c.instructor_id)).filter(Boolean).map(x => `<span class="tchip">${esc(staffName(x))}${x === c.instructor_id ? ' <i>lead</i>' : ''}</span>`).join('')}${canMark ? `<button type="button" class="btn sm g" id="addt">${ic('plus')}Add instructor</button>` : ''}</div>
        <div class="tonight mt"><div class="cno big">${sess.class_no||'?'}</div><div><div class="b" style="font-size:1.2em">${esc(classChapters(sess.class_no, id) || 'No chapters set')}</div><div class="small muted">${fmtD(sess.date)} · ${fmtTime(sess.start_time)}–${fmtTime(sess.end_time)} · ${esc(c.locations?.name||'')}</div>
          ${seqs.some(o => o.reading) ? `<div class="small mt">📖 ${esc(seqs.map(o => o.reading).filter(Boolean).join(' · '))}</div>` : ''}
          ${seqs.some(o => (o.refs||[]).length) ? `<div class="mchips mt">${seqs.flatMap(o => o.refs).map(r => `<span class="mchip">${esc(r)}</span>`).join('')}</div>` : ''}</div>
          <span class="sp"></span>${seqs.length ? `<button type="button" class="btn" id="quiz">${ic('file')}Quiz</button>` : ''}</div></div></div>
      ${seqs.length ? `<div class="card"><div class="hd"><h3>Who's here?</h3><span class="sp"></span>${canMark?`<button class="btn" id="allp">Everyone's here</button>`:''}</div>
      <div class="bd np">${roster.map(st => { const u0 = (st.class_id !== id ? unitsForStudentClass(st, sess.class_no) : seqs)[0]; const m = u0 && M[st.id+':'+u0.seq]; const k = m ? m.status : '';
        const vis = st.class_id !== id;
        return `<div class="arow" data-st="${st.id}"><div class="nm"><a class="b" href="#/student/${st.id}">${esc(sname(st))}</a> ${sixTag(st)} ${vis?'<span class="badge amber">Make-up</span>':''}${townTag(st.city)}${!vis&&sess.class_no===1?checksCell(st):''}</div>
          <div class="pa"><button type="button" class="big pbtn ${k==='present'?'on':''}" data-v="present" ${canMark?'':'disabled'}>✓ Here</button><button type="button" class="big abtn ${k==='absent'?'on':''}" data-v="absent" ${canMark?'':'disabled'}>✕ Absent</button></div></div>`; }).join('') || '<div class="empty">No students.</div>'}
      </div>${canMark?`<div class="ft row"><button class="btn" id="amk">${ic('plus')}Add make-up student</button><span class="sp"></span><button class="btn p big" id="sva">Save attendance</button></div>`:''}</div>` : '<div class="alert">This session has no Class # — edit it on the Syllabus tab.</div>'}
      ${sess.class_no===1 ? `<div class="note mt"><div><b>First night:</b> collect each student's documents — tap <b>Collect documents</b>, pick the student, and snap a photo of each one.</div><a class="btn p" href="#/documents/students/${id}">${ic('camera')} Collect documents</a></div>`:''}`;
    const qz = ct.querySelector('#quiz'); if (qz) qz.onclick = () => quizModal(seqs, `Class ${sess.class_no} · ${classChapters(sess.class_no, id)}`);
    ct.querySelector('#ss').onchange = (e) => location.hash = `#/class/${id}/${tab === 'teach' ? 'teach' : 'attendance'}/${e.target.value}`;
    const tb = ct.querySelector('#tb'); if (tb) tb.onchange = async () => { try { must(await sb.from('class_sessions').update({ taught_by: tb.value || null }).eq('id', sess.id));
      const joins = tb.value && tb.value !== c.instructor_id && !(c.instructor_ids||[]).includes(tb.value);
      toast('Saved — pay goes to ' + (tb.value ? staffName(tb.value) : staffName(c.instructor_id)) + (joins ? ` · ${staffName(tb.value)} joins the teaching team` : '')); if (joins) route(); } catch(e) { toast(friendly(e), true); } };
    const addt = ct.querySelector('#addt'); if (addt) addt.onclick = () => { const team = [c.instructor_id].concat(c.instructor_ids||[]);
      const opts = S.staff.filter(p => p.active && teaches(p) && !team.includes(p.id));
      if (!opts.length) return toast('Every teacher is already on this class');
      modal({ title:'Add an instructor', submit:'Add to class', body:`${sel('who','Instructor', opts.map(p => [p.id, p.full_name]))}<div class="small muted">They'll be on the teaching team for the rest of this class — it shows on their Today screen and they can take attendance and grades.</div>`,
        onSubmit: async (d) => { must(await sb.rpc('join_class', { p_class: id, p_instructor: d.who })); toast(`${staffName(d.who)} added to ${c.code}`); route(); } }); };
    ct.querySelectorAll('.arow').forEach(r => r.querySelectorAll('.pa button').forEach(b => b.onclick = () => { r.querySelectorAll('.pa button').forEach(x => x.classList.remove('on')); b.classList.add('on'); }));
    const allp = ct.querySelector('#allp'); if (allp) allp.onclick = () => ct.querySelectorAll('.arow .pbtn').forEach(b => b.click());
    const amk = ct.querySelector('#amk'); if (amk) amk.onclick = () => modal({ title:'Add make-up student', body:`<p class="small muted">A student from another class sitting in on Class ${sess.class_no} to make up ${esc(classChapters(sess.class_no, id))}.</p><input class="i" id="mq" data-nd placeholder="Type a name…"><div id="mr" class="mt"></div>`, submit:'Close',
      onOpen: (f) => { const q = f.querySelector('#mq'); q.oninput = async () => { if (q.value.trim().length < 2) return;
        const r = must(await sb.from('students').select('id,first_name,last_name,city,class_id,classes(code,curriculum_version_id)').or(`first_name.ilike.%${q.value.trim()}%,last_name.ilike.%${q.value.trim()}%`).neq('class_id', id).limit(8));
        f.querySelector('#mr').innerHTML = r.map(x => `<button type="button" class="btn sm mb" data-add="${x.id}">${esc(sname(x))} · ${esc(x.classes?.code||'')}</button> `).join('') || '<div class="small muted">No match.</div>';
        f.querySelectorAll('[data-add]').forEach(b => b.onclick = async () => { try {
          const who = r.find(x => x.id === b.dataset.add); if (who?.classes) CLASS_VER[who.class_id] = who.classes.curriculum_version_id;
          const theirs = unitsForStudentClass(who, sess.class_no);
          if (!theirs.length) throw new Error(`${sname(who)}'s curriculum has no Class ${sess.class_no}.`);
          if (verOf(who.class_id) !== verOf(id) && !confirm(`${sname(who)} follows a different curriculum (${verName(verOf(who.class_id))}). Their Class ${sess.class_no} covers ${theirs.map(o => o.label).join(' & ')}, but tonight is ${classChapters(sess.class_no, id)}. Record the make-up anyway?`)) return;
          must(await sb.from('chapter_marks').upsert(theirs.map(o => ({ student_id:b.dataset.add, outline_seq:o.seq, status:'present', made_up:true, session_id:sess.id, essay_received:false, updated_by:S.profile.id, updated_at:new Date().toISOString() })), { onConflict:'student_id,outline_seq' }));
          toast('Make-up recorded'); document.getElementById('modal-root').innerHTML=''; route(); } catch(e) { toast(friendly(e), true); } }); }; },
      onSubmit: () => {} });
    const sva = ct.querySelector('#sva'); if (sva) sva.onclick = async () => {
      const rows = []; ct.querySelectorAll('.arow').forEach(r => { const on = r.querySelector('.pa button.on'); if (!on) return;
        const stu = roster.find(x => x.id === r.dataset.st); const mine = stu && stu.class_id !== id ? unitsForStudentClass(stu, sess.class_no) : seqs;
        mine.forEach(o => { const old = M[r.dataset.st+':'+o.seq] || {}; rows.push({ student_id:r.dataset.st, outline_seq:o.seq, status:on.dataset.v, session_id:sess.id, made_up: on.dataset.v==='present' ? !!(old.made_up || (stu && stu.class_id !== id)) : false, essay_received: on.dataset.v==='absent' ? !!old.essay_received : false, updated_by:S.profile.id, updated_at:new Date().toISOString() }); }); });
      if (!rows.length) return toast('Tap Here or Absent for each student first', true);
      try { must(await sb.from('chapter_marks').upsert(rows, { onConflict:'student_id,outline_seq' })); toast(`Attendance saved (${ct.querySelectorAll('.arow .pa button.on').length} students)`); if (tab === 'teach') location.hash = `#/class/${id}/teach/${sess.id}/lesson`; else route(); } catch (e) { toast(friendly(e), true); } };
  }

  if (tab === 'gradebook') {
    let items = must(await sb.from('grade_items').select('*').eq('class_id', id).is('archived_at', null).order('sort').order('created_at'));
    const tests = outlineFor(id).filter(o => o.has_test);
    const missingItems = tests.filter(o => !items.some(i => i.outline_seq === o.seq));
    if (missingItems.length && canTeach) {
      try { const ins = must(await sb.from('grade_items').insert(missingItems.map(o => ({ class_id:id, name: o.is_final ? 'Final exam' : Number(o.class_no) === 1 ? 'Entrance Sign Exam' : 'Class ' + o.class_no + ' quiz', kind: o.is_final ? 'final' : 'test', max_points: o.questions || (Number(o.class_no) === 1 ? 20 : 25), sort: o.sort, outline_seq: o.seq }))).select());
        items = items.concat(ins).sort((a,b) => (a.sort??0)-(b.sort??0)); } catch (e) { toast(friendly(e), true); }
    }
    const grades = items.length ? must(await sb.from('grades').select('*').in('item_id', items.map(i=>i.id))) : [];
    const G = {}; grades.forEach(g => G[g.item_id+':'+g.student_id] = g);
    const P = passPct();
    const pctOf = (it, g) => g && g.points != null ? Math.round(Number(g.points)/Number(it.max_points)*1000)/10 : null;
    const avg = (sid, kind) => { let p=0, m=0; items.filter(it => kind ? it.kind===kind : it.kind!=='final').forEach(it => { const g = G[it.id+':'+sid]; if (g && g.points!=null) { p += Number(g.points); m += Number(it.max_points); } }); return m ? Math.round(p/m*1000)/10 : null; };
    const badge = (v) => `<span class="badge ${v==null?'':v>=P?'green':'red'}">${v==null?'—':v+'%'}</span>`;
    ct.innerHTML = `<div class="alert blue small">Type the <b>number wrong</b> — the app works out the score. Passing is <b>${P}%</b> on every quiz and exam. Tests are taken in class (Saf-C 3110.04(i)).</div>
      <div class="card"><div class="hd"><h3>Gradebook</h3><span class="sp"></span>${canTeach?`<button class="btn sm" id="agi">${ic('plus')}Extra quiz</button>`:''}</div>
      <div class="bd np tw">${items.length ? `<table class="t gb"><thead><tr><th>Student</th>${items.map(it=>`<th>${esc(it.name.replace(/ (test|quiz)$/,''))}<div class="muted" style="text-transform:none">${it.max_points} Q</div></th>`).join('')}<th>Chapter avg</th><th>Final</th></tr></thead><tbody>${students.map(st => `<tr><td class="b">${esc(sname(st))}</td>${items.map(it => { const g = G[it.id+':'+st.id]; const w = g ? (g.wrong ?? (g.points!=null ? it.max_points - g.points : '')) : ''; const pc = pctOf(it, g);
          return `<td><input ${canTeach?'':'disabled'} data-it="${it.id}" data-s="${st.id}" value="${w}" inputmode="numeric" placeholder="# wrong" class="${pc==null?'':pc>=P?'pass':'fail'}"><div class="pc" data-pc="${it.id}:${st.id}">${pc==null?'':pc+'%'}</div></td>`; }).join('')}<td data-avg="${st.id}">${badge(avg(st.id))}</td><td data-fin="${st.id}">${badge(avg(st.id,'final'))}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Gradebook will build itself from the outline.</div>'}</div></div>`;
    if (canTeach) {
      ct.querySelector('#agi').onclick = () => modal({ title:'Add a quiz', body:`${inp('name','Name','', 'text','required placeholder="Pop quiz — signs"')}${inp('max_points','Number of questions', 10, 'number','min="1"')}`,
        onSubmit: async (d) => { must(await sb.from('grade_items').insert({ class_id:id, name:d.name, kind:'quiz', max_points:Number(d.max_points)||10, sort: 100 + items.length })); route(); } });
      ct.querySelectorAll('input[data-it]').forEach(i => i.onchange = async () => {
        const it = items.find(x => x.id === i.dataset.it); const raw = i.value.trim();
        const w = raw === '' ? null : Number(raw); if (w != null && (isNaN(w) || w < 0 || w > it.max_points)) { toast(`Enter 0–${it.max_points}`, true); return; }
        const pts = w == null ? null : it.max_points - w;
        try { must(await sb.from('grades').upsert({ item_id:it.id, student_id:i.dataset.s, points:pts, wrong:w, entered_by:S.profile.id, updated_at:new Date().toISOString() }, { onConflict:'item_id,student_id' }));
          G[it.id+':'+i.dataset.s] = { points:pts, wrong:w }; const pc = pctOf(it, G[it.id+':'+i.dataset.s]);
          i.className = pc==null?'':pc>=P?'pass':'fail'; ct.querySelector(`[data-pc="${it.id}:${i.dataset.s}"]`).textContent = pc==null?'':pc+'%';
          ct.querySelector(`[data-avg="${i.dataset.s}"]`).innerHTML = badge(avg(i.dataset.s)); ct.querySelector(`[data-fin="${i.dataset.s}"]`).innerHTML = badge(avg(i.dataset.s,'final'));
        } catch (e) { toast(friendly(e), true); } });
    }
  }

  if (tab === 'overview') {
    const third = sessions[2];
    ct.innerHTML = `<div class="grid g2"><div class="card"><div class="hd"><h3>DSMV 99 — Enrollee Report</h3></div><div class="bd">
        <p class="small">Must be typed and submitted to the DMV <b>before the 3rd class meeting</b> (Saf-C 3110.18).${third?` 3rd meeting: <b>${fmtDs(third.date)}</b>.`:''}</p>
        <p>${c.dsmv99_sent_at ? `<span class="badge green">Sent ${fmtD(c.dsmv99_sent_at)}</span>` : (third && daysUntil(third.date) <= 3 ? '<span class="badge red">Due now</span>' : '<span class="badge amber">Not sent</span>')}</p>
        ${isAdminRole() ? `<div class="row"><button class="btn sm" id="p99">Print DSMV 99</button>${!c.dsmv99_sent_at ? '<button class="btn sm p" id="m99">Mark as sent</button>':''}</div>` : '<div class="small muted">Admin prints and sends state forms.</div>'}</div></div>
      <div class="card"><div class="hd"><h3>Enrollment rules</h3></div><div class="bd small">
        <p>• No enrollment after the course starts (Saf-C 3110.09).</p><p>• Students must be 15 yrs 9 mos by the first class, or turn 16 by the last (Saf-C 3110.01).</p><p>• A student who doesn't finish may resume within 6 months of their last class (Saf-C 3110.08(c)).</p></div></div></div>`;
    const p99 = ct.querySelector('#p99'); if (p99) p99.onclick = () => { location.hash = `#/documents/enrollee/${id}`; };
    const m99 = ct.querySelector('#m99'); if (m99) m99.onclick = async () => { must(await sb.rpc('set_dsmv99_sent', { p_class: id, p_sent: true })); toast('Marked as sent'); refreshCounts(); route(); };
  }
};

/* ---------- students ---------- */
const ageOn = (dob, on = localDate()) => { if (!dob) return null; const b = new Date(dob+'T12:00:00'), d = new Date(on+'T12:00:00'); let a = d.getFullYear()-b.getFullYear(); if (d < new Date(d.getFullYear(), b.getMonth(), b.getDate(), 12)) a--; return a; };
const autoPayer = (kind, dob) => (kind === 'private' || (ageOn(dob) ?? 0) >= Number(S.settings.adult_age || 18)) ? 'student' : 'parent';
function studentForm(s = {}, opts = {}) {
  const onboard = !!opts.onboard;
  modal({ title: s.id ? 'Edit student' : onboard ? (s.class_id && (S._classStarted||{})[s.class_id] ? 'Add student (Admin)' : 'Day one — add student') : 'New student', wide:true, submit: (onboard || !s.id) ? 'Save & scan documents' : 'Save', body: `
    ${onboard ? '<div class="note"><div><b>Day-one check-in.</b> Fill in the student, confirm who pays, then take photos of their documents. The student and the payer each get a text with a link to set up their login.</div></div>' : ''}
    ${sel('kind','Type', [['driver_ed','Driver education student'],['private','Private drives only']], s.kind||'driver_ed')}
    <div class="fr3">${inp('first_name','First name', s.first_name||'', 'text','required')}${inp('middle_name','Middle name', s.middle_name||'')}${inp('last_name','Last name', s.last_name||'', 'text','required')}</div>
    <div class="fr3"><div class="fr">${inp('dob','Date of birth', s.dob||'', 'date')}${sel('sex','Sex (DMV form)', [['','—'],['M','M'],['F','F']], s.sex||'')}</div>${inp('phone','Student cell', s.phone||'', 'tel')}${inp('email','Student email', s.email||'', 'email')}</div>
    <div class="fr">${inp('address','Physical address', s.address||'')}<div class="fr3">${inp('city','Town', s.city||'')}${inp('state','State', s.state||'NH', 'text','maxlength="2"')}${inp('zip','Zip', s.zip||'', 'text','inputmode="numeric" maxlength="10"')}</div></div>
    <div class="fr">${inp('high_school','School', s.high_school||'', 'text','list="schoollist"')}<div data-cls></div></div><datalist id="schoollist">${(S.settings.schools||[]).map(x => `<option value="${esc(x)}">`).join('')}</datalist>
    <div class="fr3">${inp('parent_name','Parent / guardian', s.parent_name||'')}${inp('parent_phone','Parent cell', s.parent_phone||'', 'tel')}${inp('parent_email','Parent email', s.parent_email||'', 'email')}</div>
    <div class="payerbox">${sel('payer','Who pays?', [['parent','Parent / guardian — student is under 18'],['student','Adult student pays for themself (gets a separate payments login)']], s.payer || autoPayer(s.kind||'driver_ed', s.dob))}
      <div class="small muted" data-payhint></div></div>
    <div class="optin">${chk('sms_consent', `<span><b>Text opt-in confirmed.</b> I confirm the student and parent/guardian agreed to receive texts from ${esc(SN())}: welcome &amp; login link, drive reminders and payment notices. They can reply STOP any time.</span>`, s.sms_consent ?? false)}</div>
    <div class="fr">${inp('prior_btw_min','Behind-the-wheel minutes before the app (transfer)', s.prior_btw_min||0, 'number','min="0"')}${inp('prior_obs_min','Observation minutes before the app (transfer or spreadsheet)', s.prior_obs_min||0, 'number','min="0"')}</div>
    <div class="row">${chk('sign_test','Sign test passed', s.sign_test)}${chk('glasses','Wears glasses / contacts', s.glasses)}${chk('vision_ok','Vision test passed', s.vision_ok)}${chk('night_consent','Parent consents to drives until 10 p.m.', s.night_consent)}${chk('iep','IEP / accommodations', s.iep)}</div>
    ${s.id ? sel('status','Status', [['enrolled','Enrolled'],['incomplete','Incomplete (may resume within 6 months)'],['completed','Completed'],['withdrawn','Withdrawn']], s.status) : ''}`,
    onOpen: async (f) => {
      const pay = f.querySelector('[name=payer]'), hint = f.querySelector('[data-payhint]'); let touched = !!s.payer;
      const upd = () => { const a = ageOn(f.querySelector('[name=dob]').value); const auto = autoPayer(f.querySelector('[name=kind]').value, f.querySelector('[name=dob]').value);
        if (!touched) pay.value = auto; hint.textContent = (a !== null ? `Age ${a}. ` : '') + (pay.value === 'parent' ? 'The parent gets a payments-only login. The student schedules their own drives.' : 'The student schedules drives and pays in their own login. No parent login.'); };
      pay.onchange = () => { touched = true; upd(); }; f.querySelector('[name=dob]').addEventListener('change', upd); f.querySelector('[name=kind]').addEventListener('change', upd); upd();
      const cls = must(await sb.from('classes').select('id,code,start_date,status').neq('status','completed').order('start_date'));
      if (s.class_id && !cls.find(c=>c.id===s.class_id)) cls.unshift({ id:s.class_id, code:'(current class)' });
      f.querySelector('[data-cls]').innerHTML = sel('class_id','Class', [['','— none —']].concat(cls.map(c=>[c.id, `${c.code} · starts ${fmtD(c.start_date)}`])), s.class_id || ''); },
    onSubmit: async (d) => {
      const row = { kind:d.kind, first_name:d.first_name, middle_name:d.middle_name||null, last_name:d.last_name, dob:d.dob||null, sex:d.sex||null, phone:d.phone||null, email:d.email||null, address:d.address||null, city:d.city||null, state:(d.state||'NH').toUpperCase(), zip:d.zip||null, high_school:d.high_school||null,
        class_id: d.kind==='private' ? null : (d.class_id||null), parent_name:d.parent_name||null, parent_phone:d.parent_phone||null, parent_email:d.parent_email||null,
        prior_btw_min:Number(d.prior_btw_min)||0, prior_obs_min:Number(d.prior_obs_min)||0, sms_consent:!!d.sms_consent, sign_test:!!d.sign_test, glasses:!!d.glasses, vision_ok:!!d.vision_ok, night_consent:!!d.night_consent, iep:!!d.iep,
        payer: d.payer || 'parent' };
      if (onboard) { row.onboarded_at = new Date().toISOString(); row.onboarded_by = S.profile.id; }
      if (d.status) row.status = d.status;
      if (row.class_id && row.kind === 'driver_ed') {
        const c = must(await sb.from('classes').select('start_date,end_date').eq('id', row.class_id).single());
        if (row.dob && c.start_date) { const dob = new Date(row.dob+'T12:00:00'); const m15 = new Date(dob); m15.setMonth(m15.getMonth()+189); const y16 = new Date(dob); y16.setFullYear(y16.getFullYear()+16);
          if (m15 > new Date(c.start_date+'T12:00:00') && y16 > new Date((c.end_date||c.start_date)+'T12:00:00') && !confirm('NH rule (Saf-C 3110.01): student must be 15 yrs 9 mos by the first class or turn 16 by the last class. Save anyway?')) return false; }
        if (!s.id && c.start_date && c.start_date < localDate() && !isAdminRole()) throw new Error('This class has already started — NH does not allow enrollment after the course starts (Saf-C 3110.09). Only an Admin can add a student now.');
      }
      if (s.id) { must(await sb.from('students').update(row).eq('id', s.id)); toast('Student saved'); route(); return; }
      const r = must(await sb.from('students').insert(row).select().single());
      if (onboard) {
        // tuition for the class's program, then login texts, then document photos
        try { if (r.class_id) { const c = must(await sb.from('classes').select('course_type').eq('id', r.class_id).single()); const prog = PROGRAMS().find(p => p.key === c.course_type);
            if (prog?.price) must(await sb.from('charges').insert({ student_id:r.id, kind:'balance', description:`Tuition — ${prog.name}`, amount:prog.price, status:'due' })); }
          const n = must(await sb.rpc('create_student_invites', { p_student: r.id })); toast(!row.sms_consent ? `${r.first_name} added — no texts sent (opt-in not confirmed)` : n ? `${r.first_name} added · welcome text${n>1?'s':''} with login link queued` : `${r.first_name} added — add a phone number to send login texts`, !n);
        } catch (e) { toast(friendly(e), true); }
        setTimeout(() => studentDocs(r, () => route()), 150); return;
      }
      try { const n = must(await sb.rpc('create_student_invites', { p_student: r.id }));
        toast(!row.sms_consent ? `${r.first_name} saved — no texts sent (opt-in not confirmed)` : n ? `${r.first_name} saved · welcome text${n>1?'s':''} with login link queued` : `${r.first_name} saved — add a phone number to send the login text`, !row.sms_consent || !n);
      } catch (e) { toast(friendly(e), true); }
      location.hash = `#/student/${r.id}`;
      setTimeout(() => studentDocs(r, () => route()), 400);
    } });
}

PAGES.students = async () => {
  const pg = shell('Students', isMgr() ? `<button class="btn p" id="ns">${ic('plus')}<span class="hide-m">New student</span></button>` : '');
  if (isMgr()) document.getElementById('ns').onclick = () => studentForm();
  const params = new URLSearchParams(location.hash.split('?')[1]||'');
  const [students, prog, classes] = await Promise.all([ sb.from('students').select('*, classes(code,instructor_id,location_id)').order('last_name').then(must), progressMap(), sb.from('classes').select('id,code').neq('status','completed').order('start_date').then(must) ]);
  pg.innerHTML = `<div class="row mb"><div class="search" style="flex:1;min-width:220px">${ic('search')}<input class="i" id="q" placeholder="Search by name, phone, parent, class…"></div>
    <select class="i" id="fc" style="width:auto"><option value="">All classes</option><option value="_p">Private drivers</option>${classes.map(c=>`<option value="${c.id}">${esc(c.code)}</option>`).join('')}</select>
    <label class="chk" style="margin:0"><input type="checkbox" id="fs"> Include completed students</label>
    <label class="chk" style="margin:0"><input type="checkbox" id="fn" ${params.get('need')?'checked':''}> Needs drives</label></div>
    <div class="chips mb" id="ft"></div><div class="row mb"><b id="scount"></b></div>
    <div class="card"><div class="bd np tw" id="sl"></div></div>`;
  // grouped by classroom location (the student's class location); the town stays on each student's record
  let loc = '';
  const locOf = (s) => s.kind === 'private' ? '_p' : (s.classes?.location_id || '_none');
  const ACTIVE = ['enrolled','incomplete'];
  const draw = () => {
    const q = pg.querySelector('#q').value.toLowerCase(), fc = pg.querySelector('#fc').value, withDone = pg.querySelector('#fs').checked, need = pg.querySelector('#fn').checked;
    // everything except the location filter — chip counters use this
    const base = students.filter(s => { const p = prog[s.id]||{};
      if (withDone ? !ACTIVE.concat('completed').includes(s.status) : !ACTIVE.includes(s.status)) return false;
      if (fc==='_p' && s.kind!=='private') return false; if (fc && fc!=='_p' && s.class_id!==fc) return false;
      if (need && (s.kind!=='driver_ed' || (p.btw_min>=600 && p.obs_min>=360))) return false;
      return !q || [sname(s), s.phone, s.parent_name, s.parent_phone, s.classes?.code, s.email, s.city].join(' ').toLowerCase().includes(q); });
    const cntL = (k) => base.filter(s => locOf(s) === k).length;
    const chips = S.locations.filter(l => l.active !== false || students.some(s => locOf(s) === l.id)).map(l => [l.id, l.name, locColor(l.id)])
      .concat(students.some(s => s.kind === 'private') ? [['_p','Private drivers','#64748b']] : []).concat(students.some(s => locOf(s) === '_none') ? [['_none','No class yet','#9ca3af']] : []);
    pg.querySelector('#ft').innerHTML = `<button class="chip ${!loc?'on':''}" data-t="">All locations <span class="muted">${base.length}</span></button>` + chips.map(([k,l,c]) => `<button class="chip ${loc===k?'on':''}" data-t="${k}"><i class="dot" style="background:${c}"></i>${esc(l)} <span class="muted">${cntL(k)}</span></button>`).join('');
    pg.querySelectorAll('#ft [data-t]').forEach(b => b.onclick = () => { loc = b.dataset.t; draw(); });
    // active students first, completed at the bottom; alphabetical within each
    const list = base.filter(s => !loc || locOf(s) === loc).sort((a, b) => (a.status === 'completed') - (b.status === 'completed') || (a.last_name||'').localeCompare(b.last_name||'') || (a.first_name||'').localeCompare(b.first_name||''));
    const nAct = list.filter(s => s.status !== 'completed').length, nDone = list.length - nAct;
    const where = !loc ? 'All locations' : (chips.find(c => c[0] === loc) || [,''])[1];
    pg.querySelector('#scount').innerHTML = `${esc(where)}: ${list.length} student${list.length===1?'':'s'}${withDone ? ` <span class="small muted">(${nAct} active · ${nDone} completed)</span>` : ''}`;
    pg.querySelector('#sl').innerHTML = list.length ? `<table class="t stack"><thead><tr><th>Student</th><th>Class · Instructor</th><th>Classroom</th><th>Behind wheel</th><th>Observation</th><th class="hide-m">Upcoming</th><th class="hide-m">Missed / essays</th>${isMgr()?'<th>Payment</th>':''}</tr></thead><tbody>${list.map(s => { const p = prog[s.id]||{};
      return `<tr class="click" onclick="location.hash='#/student/${s.id}'"><td class="b">${esc(sname(s))} ${sixTag(s)} ${!isMgr()?docTag(s.id):''} ${s.status!=='enrolled'?`<span class="badge">${esc(s.status)}</span>`:''}<div>${townTag(s.city)}</div><div class="small muted">${esc(s.phone||'')}</div></td>
      <td>${s.kind==='private'?'<span class="badge">Private driver</span>':esc(s.classes?.code||'—')}<div class="small muted">${esc(staffName(s.classes?.instructor_id))}</div></td>
      <td>${s.kind==='private'?'—':bar(p.classroom_min,1800)+`<span class="small">${hrs(p.classroom_min)}</span>`}</td><td>${bar(p.btw_min, s.kind==='private'?Math.max(p.btw_min,60):600)}<span class="small">${hrs(p.btw_min)}</span></td><td>${s.kind==='private'?'—':bar(p.obs_min,360)+`<span class="small">${hrs(p.obs_min)}</span>`}</td><td class="hide-m">${p.scheduled_count?`<span class="badge blue">${p.scheduled_count} scheduled</span>`:'<span class="muted">—</span>'}</td><td class="hide-m">${p.chapters_absent?`<span class="badge ${p.essays_missing?'red':'green'}">${p.chapters_absent} missed · ${p.essays_missing?p.essays_missing+' essay'+(p.essays_missing>1?'s':'')+' due':'essays in'}</span>`:'<span class="muted">—</span>'}</td>${isMgr()?`<td>${payBadge(s.id)||(docTag(s.id)?'':'<span class="muted">—</span>')}${docTag(s.id)?'<div>'+docTag(s.id)+'</div>':''}</td>`:''}</tr>`; }).join('')}</tbody></table>` : '<div class="empty">No students match.</div>';
  };
  ['q','fc','fs','fn'].forEach(k => pg.querySelector('#'+k).addEventListener(k === 'q' ? 'input' : 'change', draw)); draw();
};

PAGES.student = async (id, tab='overview') => {
  const s = must(await sb.from('students').select('*, classes(id,code,instructor_id,start_date,end_date)').eq('id', id).single());
  const pg = shell(sname(s), isStaff() ? `<button class="btn" id="rpay">${ic('dollar')}<span class="hide-m">Record payment</span></button><button class="btn" id="es">Edit</button><button class="btn p" id="sd">${ic('plus')}<span class="hide-m">Drive</span></button>` : `<button class="btn p" id="sd">${ic('plus')}<span class="hide-m">Schedule drive</span></button>`);
  document.querySelectorAll('h1').forEach(h => h.insertAdjacentHTML('beforeend', ' ' + sixTag(s)));
  if (isStaff()) { document.getElementById('es').onclick = () => studentForm(s); document.getElementById('rpay').onclick = () => recordPayment(id, sname(s)); }
  document.getElementById('sd').onclick = () => lessonForm({ studentId: id });
  const prog = (await progressMap())[id] || {};
  await loadForf();
  const classInstr = s.classes?.instructor_id;
  const tabs = [['overview','Overview'],['drives','Drives'],['notes','Internal notes'],['messages','Messages']].concat(isStaff()?[['billing','Billing'],['logins','Logins'],['complete','Completion']]:[]);
  const locked = s.locked_at && !(s.unlocked_until && new Date(s.unlocked_until) > new Date());
  const lockBar = s.locked_at ? `<div class="locked">${ic('lock')}<div class="small">${locked ? `<b>Graduated ${fmtD(s.locked_at)} — this record is read-only.</b> It's kept for ${S.settings.records_retention_years||5} years for the state.` : `<b>Correction open until ${fmtT(s.unlocked_until)}.</b> Reason: ${esc(s.unlock_reason||'')}`}</div><span class="sp"></span>${locked && isAdmin() ? '<button class="btn sm" id="unl">Correct record</button>' : ''}</div>` : '';
  pg.innerHTML = `${lockBar}${forfFlag(id) && tab!=='drives' ? `<div class="note warn"><div><b>Forfeit fee unpaid — ${money(S.forf[id])}</b><div class="small">Collect payment before booking the next drive. A parent can pay in the app${isMgr()?', or record it with “Record payment”':''}.</div></div></div>` : ''}<div class="row mb small">${s.kind==='private'?'<span class="badge">Private driver</span>':`<a class="badge blue" href="#/class/${s.class_id}">${esc(s.classes?.code||'No class')}</a>`}<span>Classroom instructor: <b>${esc(staffName(classInstr))}</b></span><span class="badge ${s.status==='completed'?'green':''}">${esc(s.status)}</span>${payBadge(s.id, true)}
    ${isInstr() && classInstr && classInstr !== S.profile.id ? `<a class="btn sm" href="#/messages/dm/${classInstr}">Message ${esc(staffName(classInstr))}</a>`:''}</div>
    <div class="tabs">${tabs.map(([k,l]) => `<a href="#/student/${id}/${k}" class="${tab===k?'on':''}">${l}</a>`).join('')}</div><div id="st"></div>`;
  const el = pg.querySelector('#st');
  const ub = pg.querySelector('#unl'); if (ub) ub.onclick = () => modal({ title:'Correct a graduated record', submit:'Open correction (30 min)',
    body:`<p class="small">Graduated records are locked for the state. Opening a correction lets you fix this student's record for 30 minutes. Your name and reason are kept permanently in the audit log.</p>${txt('reason','Reason for the correction','', 'required rows="3" placeholder="Green card printed with misspelled middle name"')}`,
    onSubmit: async (d) => { must(await sb.rpc('admin_unlock', { p_student: id, p_reason: d.reason })); toast('Correction open for 30 minutes'); route(); } });

  if (tab === 'overview') {
    await loadOutline();
    const waitDocs = (S.docWait||{})[id] || [];
    const [marks, forf, onFile] = await Promise.all([ sb.from('chapter_marks').select('*').eq('student_id', id).then(must),
      sb.from('lessons').select('id,starts_at,ends_at,cancel_reason,instructor_id').eq('student_id', id).eq('status','forfeit').order('starts_at', { ascending:false }).then(must),
      sb.from('student_documents').select('doc_key').eq('student_id', id).then(must) ]);
    const have = new Set(onFile.map(d => d.doc_key));
    const pwCard = await paperworkCard(s);
    el.innerHTML = `${waitDocs.length ? `<div class="row mb" style="align-items:flex-start;gap:10px">${docBubble(waitDocs)}<span class="small muted" style="flex:1">${esc(s.first_name)} can keep taking classes and drives, but can't get the green card until these are in.</span>${isStaff()?`<button class="btn sm p" onclick="scanDocs('${s.id}')">${ic('camera')}Scan</button>`:''}</div>` : ''}<div class="grid g3 mb">
      ${s.kind==='driver_ed'?`<div class="card stat"><div class="l">Classroom</div><div class="v">${hrs(prog.classroom_min)}<span class="small muted"> / 30h</span></div>${bar(prog.classroom_min,1800)}</div>`:''}
      <div class="card stat"><div class="l">Behind the wheel</div><div class="v">${hrs(prog.btw_min)}${s.kind==='driver_ed'?'<span class="small muted"> / 10h</span>':''}</div>${s.kind==='driver_ed'?bar(prog.btw_min,600):''}<div class="s">${prog.first_drive?`First drive ${fmtD(prog.first_drive)} · earliest finish ${fmtD(addDays(prog.first_drive,35))}`:'No drives yet'}</div></div>
      ${s.kind==='driver_ed'?`<div class="card stat"><div class="l">Observation</div><div class="v">${hrs(prog.obs_min)}<span class="small muted"> / 6h</span></div>${bar(prog.obs_min,360)}</div>`:''}</div>
      ${pwCard}${prog.chapters_absent ? `<div class="alert ${prog.essays_missing?'red':''}"><span>Missed ${prog.chapters_absent} chapter${prog.chapters_absent>1?'s':''} · ${prog.essays_missing ? `<b>${prog.essays_missing} essay${prog.essays_missing>1?'s':''} still due</b> — the course can't be completed until every essay is in.` : 'all make-up essays received.'} NH allows at most 4 hours (2 classes) of absence.</span></div>`:''}
      ${prog.btw_week_3h_count > 1 ? `<div class="alert red">This student has ${prog.btw_week_3h_count} weeks with 3+ drive hours — NH allows that only once (Saf-C 3110.06(d)).</div>`:''}
      <div class="grid g2"><div class="card"><div class="hd"><h3>Contact</h3></div><div class="bd small">
        <p><b>Student:</b> ${esc(s.phone||'—')} · ${esc(s.email||'—')}<br><b>DOB:</b> ${fmtD(s.dob)} · <b>School:</b> ${esc(s.high_school||'—')}<br><b>Address:</b> ${esc([s.address,s.city].filter(Boolean).join(', ')||'—')}</p>
        <p><b>Parent:</b> ${esc(s.parent_name||'—')}<br>${esc(s.parent_phone||'')} ${esc(s.parent_email||'')}</p></div></div>
      <div class="card"><div class="hd"><h3>First-night checklist</h3><span class="sp"></span>${isMgr()?payBadge(s.id):''}</div><div class="bd">${checklistHtml(s, true, have)}
        <div class="row small mt muted">${[['Vision test', s.vision_ok],['Night drives until 10 p.m.', s.night_consent],['IEP', s.iep]].map(([l,v])=>`<span class="badge ${v?'green':''}">${v?'✓':'—'} ${l}</span>`).join('')}</div></div></div></div>
      ${s.kind==='driver_ed' ? `<div class="card mt"><div class="hd"><h3>Classes & essays</h3><span class="small muted">Tap a red box to enter the make-up essay</span></div><div class="bd" id="chs"></div></div>`:''}
      <div class="card mt"><div class="hd"><h3>Forfeited drives</h3><span class="badge ${forf.length?'red':''}">${forf.length}</span></div><div class="bd np">${forf.length ? `<table class="t stack"><thead><tr><th>Drive</th><th>Instructor</th><th>Reason</th></tr></thead><tbody>${forf.map(l=>`<tr><td>${fmtDT(l.starts_at)}</td><td>${esc((l.instructor_id ? staffName(l.instructor_id) : (l.instructor_name || '')))}</td><td class="small">${esc(l.cancel_reason||'Cancelled under 24 hours / no-show')}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No forfeits — nice.</div>'}</div></div>`;
    bindChecklist(el, s);
    if (s.kind==='driver_ed') { const cs = chapterStrip(s, marks, true, () => route()); el.querySelector('#chs').innerHTML = cs.html; cs.bind(el.querySelector('#chs')); }
  }

  if (tab === 'drives') {
    const ls = must(await sb.from('lessons').select(LESSON_SEL).or(`student_id.eq.${id},observer_id.eq.${id}`).order('starts_at', { ascending:false }));
    await loadForf();
    const done = ls.filter(l => l.status === 'completed');
    el.innerHTML = `${forfFlag(id) ? `<div class="note warn"><div><b>Forfeit fee unpaid — ${money(S.forf[id])}</b><div class="small">No new drives can be booked until a parent pays it in the app (or the office records the payment).</div></div></div>` : ''}
      <div class="card"><div class="hd"><h3>Drive log</h3><span class="small muted">${done.filter(l=>l.student_id===id).length} drives · ${done.filter(l=>l.observer_id===id).length} observations</span><span class="sp"></span><span class="small muted">Only staff can see lesson details</span></div>
      <div class="bd np tw">${ls.length ? `<table class="t stack tbl"><thead><tr><th>Date</th><th>Role</th><th>Hour</th><th>Lesson</th><th>Instructor</th><th>Needs work</th><th>Rating</th><th>Status</th><th></th></tr></thead><tbody>${ls.map(l => {
        const past = new Date(l.ends_at) < new Date(); const can = (isMgr() || l.instructor_id === S.profile.id) && l.status === 'scheduled';
        const st = { scheduled: past ? ['amber','Needs log'] : ['blue','Scheduled'], completed:['green','Done'], forfeit:['red','Forfeit'], cancelled:['','Cancelled'], excused:['','Excused'] }[l.status] || ['', l.status];
        return `<tr class="${l.status==='cancelled'?'dim':''}"><td class="c-time"><b>${fmtDs(l.starts_at)}</b><div class="sub">${fmtT(l.starts_at)} · ${hrs(durMin(l.starts_at,l.ends_at))}</div></td>
          <td>${l.student_id===id?'Driving':'Observing'}</td><td>${l.hour_no?`<b>${esc(l.hour_no)}</b>`:'—'}</td><td>${esc(lessonName(l))||'<span class="muted">—</span>'}${(l.topics||[]).length?`<div class="sub">${esc(l.topics.join(', '))}</div>`:''}</td>
          <td>${esc((l.instructor_id ? staffName(l.instructor_id) : (l.instructor_name || '')))}</td><td>${(l.areas||[]).length?`<span class="amber-t">${esc(l.areas.join(', '))}</span>`:'<span class="muted">—</span>'}</td><td>${esc(l.rating||'—')}</td>
          <td><span class="st ${st[0]}">${st[1]}</span></td><td class="c-act">${can ? (past ? `<button class="btn sm p" data-l="${l.id}" data-a="complete">Log drive</button>` : `<button class="btn sm" data-l="${l.id}" data-a="menu">Options</button>`) : ''}</td></tr>`; }).join('')}</tbody></table>` : '<div class="empty">No drives yet.</div>'}</div></div>`;
    bindDrives(el, ls);
  }

  if (tab === 'notes') {
    const notes = must(await sb.from('lesson_notes').select('*, lessons(starts_at)').eq('student_id', id).order('created_at', { ascending:false }));
    const canWrite = ['developer','admin','instructor'].includes(S.profile.role);
    el.innerHTML = `<div class="alert blue small">Internal notes are visible to staff only — never to students or parents. Use them so the next instructor is ready.</div>
      ${canWrite ? `<div class="card mb"><div class="bd"><textarea class="i" id="nb" placeholder="e.g. Nervous on highway merges; practice 101 on-ramp next time."></textarea><div class="row mt"><span class="sp"></span><button class="btn p" id="an">Add note</button></div></div></div>`:''}
      <div class="card"><div class="bd np">${notes.length ? notes.map(n => `<div class="drv"><div class="avatar">${initials(staffName(n.author_id))}</div><div class="inf"><div class="b">${esc(staffName(n.author_id))} <span class="small muted">${fmtDT(n.created_at)}${n.lessons?` · drive ${fmtDs(n.lessons.starts_at)}`:''}</span></div><div style="white-space:pre-wrap">${esc(n.body)}</div></div></div>`).join('') : '<div class="empty">No notes yet.</div>'}</div></div>`;
    if (canWrite) el.querySelector('#an').onclick = async () => { const b = el.querySelector('#nb').value.trim(); if (!b) return; try { must(await sb.from('lesson_notes').insert({ student_id:id, body:b, author_id:S.profile.id })); route(); } catch(e){ toast(friendly(e),true); } };
  }

  if (tab === 'messages') await threadView(el, { student_id: id }, `Messages are shared with ${esc(s.first_name)} and their parents.`);

  if (tab === 'billing') {
    const [ch, pm] = await Promise.all([ sb.from('charges').select('*').eq('student_id', id).order('created_at', { ascending:false }).then(must), sb.from('payments').select('*').eq('student_id', id).order('created_at', { ascending:false }).then(must) ]);
    const due = ch.filter(c=>c.status!=='waived').reduce((a,c)=>a+Number(c.amount),0) - pm.reduce((a,p)=>a+Number(p.amount),0);
    el.innerHTML = `<div class="grid g3 mb"><div class="card stat"><div class="l">Balance due</div><div class="v" style="color:${due>0?'var(--red)':'var(--green)'}">${money(Math.max(due,0))}</div>${due<0?`<div class="s">Credit ${money(-due)}</div>`:''}</div>
      <div class="card stat"><div class="l">Charges</div><div class="v">${money(ch.filter(c=>c.status!=='waived').reduce((a,c)=>a+Number(c.amount),0))}</div></div><div class="card stat"><div class="l">Paid</div><div class="v">${money(pm.reduce((a,p)=>a+Number(p.amount),0))}</div></div></div>
      <div class="grid g2"><div class="card"><div class="hd"><h3>Charges</h3><span class="sp"></span><button class="btn sm p" id="ac">${ic('plus')}Add charge</button></div><div class="bd np">${ch.length?`<table class="t">${ch.map(c=>`<tr><td>${esc(c.description||c.kind)}<div class="small muted">${fmtD(c.created_at)} · ${esc(c.kind)}</div></td><td>${c.status==='waived'?`<s>${money(c.amount)}</s> <span class="badge">Waived</span><div class="small muted">${esc(c.waived_reason||'')}</div>`:money(c.amount)}</td><td style="text-align:right">${c.status!=='waived'?`<button class="btn sm" data-w="${c.id}">Waive</button>`:''}</td></tr>`).join('')}</table>`:'<div class="empty">No charges.</div>'}</div></div>
      <div class="card"><div class="hd"><h3>Payments</h3><span class="sp"></span><button class="btn sm p" id="ap">${ic('plus')}Record payment</button></div><div class="bd np">${pm.length?`<table class="t">${pm.map(p=>`<tr><td>${money(p.amount)}${Number(p.fee)?`<div class="small muted">+ ${money(p.fee)} card fee</div>`:''}<div class="small muted">${fmtD(p.created_at)}</div></td><td><span class="badge">${esc(p.method)}</span></td><td class="small">${esc(p.reference||'')}</td></tr>`).join('')}</table>`:'<div class="empty">No payments.</div>'}</div></div></div>
      <div class="small muted mt">Online card payments (Square) for parents will be connected in a later phase.</div>`;
    el.querySelector('#ac').onclick = () => modal({ title:'Add charge', body:`${sel('kind','Type', [['deposit','Deposit'],['balance','Course balance'],['private_drive','Private drives'],['forfeit','Forfeit'],['other','Other']])}${inp('amount','Amount ($)','', 'number','required step="0.01" min="0"')}${inp('description','Description','')}`,
      onSubmit: async (d) => { must(await sb.from('charges').insert({ student_id:id, kind:d.kind, amount:Number(d.amount), description:d.description||null })); route(); } });
    el.querySelector('#ap').onclick = () => recordPayment(id, sname(s));
    el.querySelectorAll('[data-w]').forEach(b => b.onclick = () => modal({ title:'Waive charge', danger:true, submit:'Waive', body: txt('reason','Reason (saved to the record)','', 'required'),
      onSubmit: async (d) => { must(await sb.from('charges').update({ status:'waived', waived_reason:d.reason }).eq('id', b.dataset.w)); route(); } }));
  }

  if (tab === 'logins') {
    const links = must(await sb.from('student_users').select('relation, profiles(id, full_name, email, active)').eq('student_id', id));
    const sinv = must(await sb.from('invites').select('*').eq('student_id', id).order('created_at', { ascending:false }));
    el.innerHTML = `<div class="card mb"><div class="hd"><h3>Login links</h3><span class="sp"></span><button class="btn sm p" id="sl">${ic('send')}Send login links</button></div><div class="bd">${sinv.length ? inviteChips(sinv) : '<div class="small muted">Sign-ups from the website get links automatically. For students entered by hand, tap “Send login links” to text &amp; email the parent and student.</div>'}</div></div>
    <div class="card"><div class="hd"><h3>App logins for this student</h3><span class="sp"></span><button class="btn sm" id="il">${ic('plus')}Create login manually</button></div><div class="bd np">${links.length?`<table class="t">${links.map(l=>`<tr><td class="b">${esc(l.profiles.full_name)}<div class="small muted">${esc(l.profiles.email)}</div></td><td><span class="badge blue">${ROLE_LABEL[l.relation]}</span></td><td>${l.profiles.active?'<span class="badge green">Active</span>':'<span class="badge">Off</span>'}</td><td style="text-align:right"><button class="btn sm" data-rp="${l.profiles.id}">Reset password</button> <button class="btn sm" data-ac="${l.profiles.id}" data-on="${l.profiles.active?0:1}">${l.profiles.active?'Turn off':'Turn on'}</button></td></tr>`).join('')}</table>`:'<div class="empty">No logins yet.</div>'}</div></div>
      <div class="small muted mt">Parents with more than one student use the same email — the login is linked to each child.</div>`;
    bindInviteCopy(el);
    el.querySelector('#sl').onclick = async () => { try { const n = must(await sb.rpc('create_student_invites', { p_student: id })); toast(n ? `${n} login link${n>1?'s':''} created and queued to send` : 'Add a phone or email for the parent/student first', !n); route(); } catch (e) { toast(friendly(e), true); } };
    el.querySelector('#il').onclick = () => modal({ title:'Create login', body:`${sel('relation','Login type', [['parent', s.payer==='student' ? 'Payer — payments login for this adult student' : 'Parent / guardian (payments)'],['student','Student (no payments)']])}
      ${inp('full_name','Name', s.payer==='student'?sname(s):(s.parent_name||''), 'text','required')}${inp('email','Email', s.payer==='student'?(s.email||''):(s.parent_email||''), 'email','required')}${inp('phone','Phone', s.parent_phone||'', 'tel')}
      ${inp('password','Temporary password (8+ characters — share it with them)','', 'text','minlength="8"')}<div class="small muted">Leave the password blank if this email already has a login (e.g. a parent with another student).</div>`,
      onSubmit: async (d) => { await callFn({ action:'create_portal', student_id:id, ...d }); toast('Login created'); route(); } });
    el.querySelectorAll('[data-rp]').forEach(b => b.onclick = () => modal({ title:'Reset password', body: inp('password','New temporary password','', 'text','required minlength="8"'), onSubmit: async (d) => { await callFn({ action:'reset_password', profile_id:b.dataset.rp, password:d.password }); toast('Password reset'); } }));
    el.querySelectorAll('[data-ac]').forEach(b => b.onclick = async () => { try { await callFn({ action:'set_active', profile_id:b.dataset.ac, active: b.dataset.on==='1' }); route(); } catch(e) { toast(friendly(e), true); } });
  }

  if (tab === 'complete') {
    const certs = must(await sb.from('cert_log').select('*').eq('student_id', id).order('issued_at'));
    let fin = null, chAvg = null;
    if (s.class_id) { const gi = must(await sb.from('grade_items').select('id,kind,max_points').eq('class_id', s.class_id).is('archived_at', null));
      const gr = gi.length ? must(await sb.from('grades').select('item_id,points').eq('student_id', id).in('item_id', gi.map(g=>g.id))) : [];
      const sum = (kind) => { let p=0,m=0; gi.filter(g => kind==='final' ? g.kind==='final' : g.kind!=='final').forEach(g => { const x = gr.find(r => r.item_id===g.id); if (x && x.points!=null) { p+=Number(x.points); m+=Number(g.max_points); } }); return m ? Math.round(p/m*1000)/10 : null; };
      fin = sum('final'); chAvg = sum('ch'); }
    const P = passPct();
    const att = prog; const items = [
      ['All chapters attended or essay received', (att.essays_missing||0) === 0, att.chapters_absent ? `${att.chapters_absent} missed · ${att.essays_missing||0} essay(s) due` : 'none missed'],
      ['Absences ≤ 4 hours (2 classes)', (att.chapters_absent||0) <= 4 && (att.absent_min||0) <= 240, hrs(att.absent_min)],
      [`Chapter tests average ≥ ${P}%`, chAvg != null && chAvg >= P, chAvg == null ? 'no grades yet' : chAvg + '%'],
      [`Final exam ≥ ${P}%`, fin != null && fin >= P, fin == null ? 'not taken' : fin + '%'],
      ['30 hours classroom', att.classroom_min >= 1800, hrs(att.classroom_min)],
      ['10 hours behind the wheel', att.btw_min >= 600, hrs(att.btw_min)],
      ['6 hours observation', att.obs_min >= 360, hrs(att.obs_min)],
      ['5+ weeks of behind-the-wheel', att.first_drive && att.last_drive && daysUntil(att.last_drive) - daysUntil(att.first_drive) >= 35, att.first_drive?`${fmtD(att.first_drive)} – ${fmtD(att.last_drive)}`:'—'] ];
    const ready = s.kind==='driver_ed' && items.every(i => i[1]);
    el.innerHTML = `<div class="card mb"><div class="hd"><h3>DSMV 210 — Certificate of Completion</h3></div><div class="bd">${items.map(([l,ok,v])=>`<div class="row" style="padding:4px 0"><span class="badge ${ok?'green':'red'}">${ok?'✓':'✗'}</span>${l}<span class="sp"></span><span class="small muted">${v}</span></div>`).join('')}
      <p class="small muted">The course can't be completed until every make-up essay is in and grades are at least ${P}%.</p>
      <div class="row mt">${s.status!=='completed'?`<button class="btn p" id="gc" ${ready?'':'disabled'}>Log certificate & graduate</button>${!ready&&isAdmin()?'<button class="btn" id="gco">Admin override</button>':''}`:`<span class="badge green">Graduated ${fmtD(s.completed_at)}</span>`}</div></div></div>
      <div class="card"><div class="hd"><h3>Certificate numbers</h3></div><div class="bd np">${certs.length?`<table class="t">${certs.map(c=>`<tr><td class="b">${esc(c.cert_number)}</td><td>${fmtD(c.issued_at)}</td><td>${c.voided?`<span class="badge red">Voided</span> <span class="small">${esc(c.void_reason||'')}</span>`:'<span class="badge green">Valid</span>'}</td><td style="text-align:right">${!c.voided&&isAdmin()?`<button class="btn sm d" data-v="${c.id}">Void</button>`:''}</td></tr>`).join('')}</table>`:'<div class="empty">None logged.</div>'}</div></div>`;
    const grad = () => modal({ title:'Log DSMV 210 & graduate', submit:'Graduate', body:`${inp('cert','DSMV 210 certificate number','', 'text','required')}${inp('date','Issued','' + localDate(), 'date')}<div class="small muted">Graduating will (once GHL is connected) trigger the Google review request.</div>`,
      onSubmit: async (d) => { must(await sb.from('cert_log').insert({ student_id:id, cert_number:d.cert, issued_at:d.date })); must(await sb.from('students').update({ status:'completed', completed_at:new Date().toISOString() }).eq('id', id)); toast('Graduated 🎓'); route(); } });
    const gc = el.querySelector('#gc'); if (gc) gc.onclick = grad; const gco = el.querySelector('#gco'); if (gco) gco.onclick = grad;
    el.querySelectorAll('[data-v]').forEach(b => b.onclick = () => modal({ title:'Void certificate', danger:true, submit:'Void', body: txt('reason','Reason (the number stays on record)','', 'required'),
      onSubmit: async (d) => { must(await sb.from('cert_log').update({ voided:true, void_reason:d.reason }).eq('id', b.dataset.v)); route(); } }));
  }
};

/* ---------- users & logins ---------- */
PAGES.users = async () => { location.replace('#/settings/users' + (location.hash.includes('?') ? '?' + location.hash.split('?')[1] : '')); };   // old address
async function usersPage() {
  const shellPg = shell('Settings');
  shellPg.innerHTML = settingsTabs('users') + '<div id="upg"><div class="empty">Loading logins…</div></div>';
  const pg = shellPg.querySelector('#upg');
  const params = new URLSearchParams(location.hash.split('?')[1]||'');
  const { users } = await callFn({ action:'list_users' });
  const GROUPS = [['all','All'],['admin','Admin'],['office','Office'],['instructor','Teachers'],['parent','Parents'],['student','Students']].concat(S.profile.role==='developer'?[['developer','Developer']]:[]);
  let role = params.get('r') || 'all', q = '';
  const ago = (d) => { if (!d) return 'Never signed in'; const m = Math.round((Date.now()-new Date(d))/60000); return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m/60)} hr ago` : `${Math.round(m/1440)} days ago`; };
  let audit = []; if (isAdmin()) audit = (await sb.from('audit_log').select('*').eq('table_name','users').order('at',{ascending:false}).limit(15)).data || [];
  const LBL = { LOGIN_AS:'logged in as', RESET_PASSWORD:'reset the password of', UPDATE_USER:'edited', LOGIN_OFF:'turned off the login of', LOGIN_ON:'turned on the login of' };
  pg.innerHTML = `<div class="row mb"><div class="search" style="flex:1;min-width:220px">${ic('search')}<input class="i" id="uq" placeholder="Search name, email, phone or student…"></div>${isAdmin()?'<a class="btn" href="#/staff">Add employee</a>':''}</div>
    <div class="chips mb" id="ug"></div><div class="card"><div class="bd np" id="ul"></div></div>
    <div class="small muted mt">Student, parent and private-driver logins are created from each student's page → Logins. Employees are added by Admin on the Staff page.</div>
    ${audit.length?`<div class="card mt"><div class="hd"><h3>Recent account activity</h3></div><div class="bd np"><table class="t">${audit.map(a=>`<tr><td class="small"><b>${esc(a.data?.by||'')}</b> ${LBL[a.action]||esc(a.action)} <b>${esc(a.data?.target||'')}</b> <span class="muted">(${ROLE_LABEL[a.data?.target_role]||''})</span></td><td class="small muted" style="white-space:nowrap">${fmtDT(a.at)}</td></tr>`).join('')}</table></div></div>`:''}`;
  const draw = () => {
    pg.querySelector('#ug').innerHTML = GROUPS.map(([k,l]) => { const n = k==='all' ? users.length : users.filter(u=>u.role===k).length; return `<button class="chip ${role===k?'on':''}" data-g="${k}">${l} <span>${n}</span></button>`; }).join('');
    pg.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { role = b.dataset.g; draw(); });
    const list = users.filter(u => (role==='all' || u.role===role) && (!q || [u.full_name,u.email,u.phone,...u.students.map(sname)].join(' ').toLowerCase().includes(q)));
    const order = ['developer','admin','instructor','parent','student'];
    list.sort((a,b) => order.indexOf(a.role)-order.indexOf(b.role) || a.full_name.localeCompare(b.full_name));
    pg.querySelector('#ul').innerHTML = list.length ? list.map(u => `<div class="urow ${u.active?'':'off'}">
      <div class="avatar" style="background:${['parent','student'].includes(u.role)?'var(--ink2)':'var(--blue)'}">${initials(u.full_name)}</div>
      <div class="uinf"><div class="row" style="gap:6px"><b>${esc(u.full_name)}</b><span class="badge blue">${ROLE_LABEL[u.role]}</span>${u.active?'':'<span class="badge">Login off</span>'}</div>
        <div class="small muted">${esc(u.email||'')}${u.phone?' · '+esc(u.phone):''}</div>
        ${u.students.length?`<div class="small">${u.students.map(s=>`<a href="#/student/${s.id}">${esc(sname(s))}</a>`).join(', ')}</div>`:''}
        <div class="small muted">${ago(u.last_sign_in_at)}</div></div>
      <div class="uact">${u.can_manage && u.active?`<button class="btn sm p" data-as="${u.id}">Log in as</button>`:''}${u.can_manage?`<button class="btn sm" data-ed="${u.id}">Edit</button><button class="btn sm" data-pw="${u.id}">Password</button>`:''}${u.can_toggle?`<button class="btn sm ${u.active?'d':''}" data-tg="${u.id}">${u.active?'Turn off':'Turn on'}</button>`:''}${u.id===S.profile.id&&!IMP()?'<button class="btn sm p" data-mypw>Change my password</button>':''}</div>
    </div>`).join('') : '<div class="empty">No logins match.</div>';
    const U = (id) => users.find(u => u.id === id);
    pg.querySelectorAll('[data-as]').forEach(b => b.onclick = () => loginAs(b.dataset.as, U(b.dataset.as).full_name));
    pg.querySelectorAll('[data-mypw]').forEach(b => b.onclick = changePassword);
    pg.querySelectorAll('[data-pw]').forEach(b => b.onclick = () => modal({ title:`New password for ${U(b.dataset.pw).full_name}`, body: inp('password','Temporary password (8+ characters — share it with them)','', 'text','required minlength="8"'),
      onSubmit: async (d) => { await callFn({ action:'reset_password', profile_id:b.dataset.pw, password:d.password }); toast('Password updated'); } }));
    pg.querySelectorAll('[data-tg]').forEach(b => b.onclick = async () => { const u = U(b.dataset.tg);
      if (u.active && !confirm(`Turn off ${u.full_name}'s login? Their records are kept.`)) return;
      try { await callFn({ action:'set_active', profile_id:u.id, active:!u.active }); u.active = !u.active; toast(u.active?'Login turned on':'Login turned off'); draw(); } catch (e) { toast(friendly(e), true); } });
    pg.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => { const u = U(b.dataset.ed); const portal = ['parent','student'].includes(u.role);
      const roles = portal ? [['parent','Parent'],['student','Student']] : (isAdmin() ? [['instructor','Teacher'],['admin','Admin'],['office','Office']] : [[u.role, ROLE_LABEL[u.role]]]);
      modal({ title:`Edit ${u.full_name}`, body:`${inp('full_name','Name', u.full_name, 'text','required')}<div class="fr">${inp('email','Email (their login)', u.email||'', 'email','required')}${inp('phone','Phone', u.phone||'', 'tel')}</div>${sel('role','Role', roles, u.role)}`,
        onSubmit: async (d) => { await callFn({ action:'update_user', profile_id:u.id, ...d }); Object.assign(u, d); toast('Saved'); draw(); } }); });
  };
  pg.querySelector('#uq').addEventListener('input', (e) => { q = e.target.value.toLowerCase(); draw(); });
  draw();
};

/* ---------- record a payment (office/admin) ---------- */
function recordPayment(studentId, name) {
  modal({ title: `Record payment${name ? ' — ' + name : ''}`, submit:'Record payment', body:`<div class="fr">${inp('amount','Amount received ($)','', 'number','required step="0.01" min="0.01" inputmode="decimal"')}
      ${sel('method','Paid by', [['venmo',`Venmo (${S.settings.venmo_handle||''})`],['cash','Cash'],['check','Check']].concat(isMgr() ? [['square','Card (Square, in person)'],['other','Other']] : []), 'venmo')}</div>
      ${inp('reference','Reference (Venmo name / check # / note)','')}
      <div class="small muted">Venmo, cash and check have no card fee. The payer gets a receipt by text, and the balance updates right away.</div>`,
    onSubmit: async (d) => { const amt = Number(d.amount); if (!(amt > 0)) throw new Error('Enter the amount received.');
      must(await sb.from('payments').insert({ student_id:studentId, amount:amt, method:d.method, reference:d.reference||null, recorded_by:S.profile.id })); toast(`${money(amt)} recorded`); route(); } });
}

/* ---------- login invite links ---------- */
const inviteUrl = (t) => `${location.origin}${location.pathname.replace(/[^/]*$/, '')}app.html#/join/${t}`;
function inviteChips(list) {
  if (!list.length) return '<div class="small muted">No login links (no phone or email given).</div>';
  return `<div class="invs">${list.map(i => `<div class="inv"><span class="badge ${i.claimed_at?'green':'amber'}">${i.claimed_at?'✓ Login created':'Link ready'}</span><b>${ROLE_LABEL[i.relation]}</b><span class="muted">${esc(i.full_name||'')}${i.phone?' · '+esc(i.phone):''}${i.email?' · '+esc(i.email):''}</span>${i.claimed_at?'':`<button class="btn sm" data-cp="${i.token}">Copy link</button>`}</div>`).join('')}
    <div class="small muted">Text &amp; email with the login link are queued and go out automatically once messaging is connected.</div></div>`;
}
function bindInviteCopy(root) { root.querySelectorAll('[data-cp]').forEach(b => b.onclick = async () => { const u = inviteUrl(b.dataset.cp);
  try { await navigator.clipboard.writeText(u); toast('Link copied'); } catch (e) { prompt('Copy this link:', u); } }); }

/* ---------- website sign-ups ---------- */
/* ---------- import from spreadsheets ---------- */
const loadScript = (src) => new Promise((ok, bad) => { if (document.querySelector(`script[src="${src}"]`)) return ok(); const el = document.createElement('script'); el.src = src; el.onload = ok; el.onerror = () => bad(new Error('Could not load ' + src)); document.head.appendChild(el); });
PAGES.import = async () => {
  const pg = shell('Import from spreadsheets');
  pg.innerHTML = '<div class="empty">Loading the importer…</div>';
  await Promise.all([loadScript('vendor/xlsx.mini.min.js'), loadScript('importers.js?v=2')]);
  const I = window.Importers, today = localDate();
  let files = [], res = null, picked = new Set();
  const cutoff = addDays(today, -120);
  const draw = () => {
    const sum = res ? I.summarize(I.toPayload(res, [...picked], { today })) : null;
    const pay = res ? I.toPayload(res, [...picked], { today }) : null;
    const staffFirst = new Set(S.staff.filter(p => p.active && teaches(p)).map(p => p.full_name.split(' ')[0].toLowerCase()));
    const missingStaff = pay ? [...new Set(pay.students.flatMap(st => (st.lessons || []).map(l => l.instructor)).concat(pay.classes.map(c => c.instructor)).filter(Boolean))].filter(n => !staffFirst.has(n.split(' ')[0].toLowerCase())).sort() : [];
    const TYPE = { gradebook:'Grades & attendance', drive_sheet:'Student drive sheet', student_form:'Student info form', weekly_schedule:'Weekly schedule', unknown:'Not recognized' };
    pg.innerHTML = `
      <div class="alert blue">${ic('file')}<div><b>Move the school's spreadsheets into the app.</b> Add any of these files: the <b>grade &amp; attendance workbook</b>, <b>student drive sheets</b>, <b>student info form responses</b>, and <b>weekly schedules</b>. From Google Sheets use <i>File → Download → Microsoft Excel (.xlsx)</i>. Nothing is saved until you press Import, and importing the same files again updates records instead of duplicating them.</div></div>
      <div class="card mb"><div class="bd"><label class="drop" id="drop"><input type="file" id="fi" multiple accept=".xlsx,.xls,.xlsm,.csv" hidden>
        <b>${files.length ? 'Add more files' : 'Choose spreadsheet files'}</b><span class="small muted">or drag them here — you can add as many as you like</span></label>
        ${files.length ? `<table class="t tbl mt"><thead><tr><th>File</th><th>Type</th></tr></thead><tbody>${files.map(f => `<tr><td>${esc(f.name)}</td><td><span class="badge ${f.type==='unknown'?'red':''}">${TYPE[f.type]||f.type}</span></td></tr>`).join('')}</tbody></table>` : ''}</div></div>
      ${res ? `
      <div class="card mb"><div class="hd"><h3>Classes found</h3><span class="sp"></span><span class="small muted">Checked = running now, upcoming, or ended in the last 4 months</span></div>
        <div class="bd np tw">${res.classes.length ? `<table class="t tbl"><thead><tr><th style="width:36px"><input type="checkbox" id="pall" ${picked.size===res.classes.length?'checked':''}></th><th>Class</th><th>Classroom</th><th>Program</th><th>Dates</th><th>Students</th></tr></thead><tbody>${res.classes.map(c => `<tr>
          <td><input type="checkbox" data-pc="${esc(c.code)}" ${picked.has(c.code)?'checked':''}></td><td class="b">${esc(c.code)}</td><td>${esc(c.location||'—')}</td><td>${esc(c.course_type==='private'?'Private':progName(c.course_type))}</td>
          <td class="small">${fmtDs(c.start_date)} – ${fmtDs(c.end_date)}${c.end_date < today ? ' <span class="muted">(ended)</span>' : c.start_date > today ? ' <span class="muted">(upcoming)</span>' : ' <span class="st green">running</span>'}</td><td>${c.students.length}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No classes found — add the grade &amp; attendance workbook.</div>'}</div></div>
      <div class="grid g4 stats mb">${[['Classes', sum.classes], ['Students', sum.students], ['Attendance marks', sum.marks], ['Test scores', sum.grades], ['Drives', sum.lessons], ['Students with address', sum.with_address], ['Vehicles', sum.vehicles], ['Marked NOT paid', sum.unpaid]].map(([l, v]) => `<div class="card stat"><div class="l">${l}</div><div class="v">${v}</div></div>`).join('')}</div>
      ${missingStaff.length ? `<div class="alert amber"><div><b>Instructors not in the app yet:</b> ${missingStaff.map(esc).join(', ')}. Their past drives keep their name, and payroll isn't affected. Add them on the <a href="#/staff">Staff</a> page; a new import will then link future records to them.</div></div>` : ''}
      ${(pay.warnings.length || res.used.length) ? `<details class="card mb"><summary class="hd" style="cursor:pointer"><h3>Notes from the import (${pay.warnings.length})</h3></summary><div class="bd small"><ul class="ul">${pay.warnings.concat(res.used).map(w => `<li>${esc(w)}</li>`).join('')}</ul></div></details>` : ''}
      <div class="card mb"><div class="bd small">
        <b>What happens to each record</b>
        <ul class="ul"><li>Classes, class dates, students, chapter attendance and test scores come from the grade &amp; attendance workbook.</li>
        <li>Address, date of birth, phone and email come from the student info forms and drive sheets. Students still missing them are easy to find on the Students page.</li>
        <li>Completed drives come from each student's drive sheet. They don't send texts and don't count toward this week's payroll.</li>
        <li>Students marked <b>PAID</b> get their tuition recorded as paid. For students <b>not</b> marked paid, nothing is charged: the student gets a note so the office can enter the real balance.</li>
        <li>Observation minutes from the drive sheet are added to the student's observation total.</li></ul></div></div>
      <div class="row"><span class="sp"></span><button class="btn p" id="go" ${picked.size?'':'disabled'}>Import ${picked.size} class${picked.size===1?'':'es'}</button></div>
      <div id="prog"></div>` : ''}`;
    const fi = pg.querySelector('#fi'), drop = pg.querySelector('#drop');
    fi.onchange = () => addFiles(fi.files);
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('on'); }; drop.ondragleave = () => drop.classList.remove('on');
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('on'); addFiles(e.dataTransfer.files); };
    pg.querySelectorAll('[data-pc]').forEach(b => b.onchange = () => { b.checked ? picked.add(b.dataset.pc) : picked.delete(b.dataset.pc); draw(); });
    const pa = pg.querySelector('#pall'); if (pa) pa.onchange = () => { picked = pa.checked ? new Set(res.classes.map(c => c.code)) : new Set(); draw(); };
    const go = pg.querySelector('#go'); if (go) go.onclick = () => runImport(pay);
  };
  const addFiles = async (list) => {
    const arr = [...list]; if (!arr.length) return;
    pg.querySelector('#drop').innerHTML = '<b>Reading files…</b>';
    for (const f of arr) { try { const wb = XLSX.read(await f.arrayBuffer(), { type:'array', cellDates:true }); files.push({ name:f.name, wb, type: I.detect(wb, f.name) }); }
      catch (e) { files.push({ name:f.name, wb:null, type:'unknown' }); } }
    res = I.build(files.filter(f => f.wb), { today });
    picked = new Set(res.classes.filter(c => c.end_date >= cutoff).map(c => c.code));
    draw();
  };
  const runImport = async (pay) => {
    if (!confirm(`Import ${pay.classes.length} classes and ${pay.students.length} students into the app?`)) return;
    const box = pg.querySelector('#prog'), go = pg.querySelector('#go'); go.disabled = true;
    const total = {}; const add = (r) => Object.entries(r || {}).forEach(([k, v]) => { if (typeof v === 'number') total[k] = (total[k] || 0) + v; });
    let i = 0, failed = [];
    for (const c of pay.classes) {
      i++; box.innerHTML = `<div class="card mt"><div class="bd"><b>Importing ${esc(c.code)}…</b> (${i} of ${pay.classes.length})<div class="pbar mt"><span style="width:${Math.round(i / pay.classes.length * 100)}%"></span></div></div></div>`;
      const chunk = { classes:[c], students: pay.students.filter(st => st.class_code === c.code), vehicles: i === 1 ? pay.vehicles : [] };
      const { data, error } = await sb.rpc('import_batch', { p: chunk });
      if (error) failed.push(`${c.code}: ${friendly(error)}`); else add(data);
    }
    box.innerHTML = `<div class="card mt"><div class="hd"><h3>${failed.length ? 'Import finished with problems' : 'Import complete'}</h3></div><div class="bd">
      <div class="grid g4 stats">${[['New classes', total.classes_new||0], ['Updated classes', total.classes_updated||0], ['New students', total.students_new||0], ['Updated students', total.students_updated||0], ['Attendance marks', total.attendance||0], ['Test scores', total.grades||0], ['Drives added', total.drives||0], ['Vehicles', total.vehicles||0]].map(([l, v]) => `<div class="card stat"><div class="l">${l}</div><div class="v">${v}</div></div>`).join('')}</div>
      ${total.drives_skipped ? `<p class="small muted">${total.drives_skipped} drives were already in the app and were left as they were.</p>` : ''}
      ${failed.length ? `<div class="alert red mt"><div>${failed.map(esc).join('<br>')}</div></div>` : ''}
      <div class="row mt"><a class="btn p" href="#/classes">Open classes</a><a class="btn" href="#/students">Open students</a></div></div></div>`;
    toast(failed.length ? 'Import finished — some classes need attention' : 'Import complete');
  };
  draw();
};

async function threadView(el, key, note) {
  let q = sb.from('messages').select('*').order('created_at');
  q = key.student_id ? q.eq('student_id', key.student_id) : q.is('student_id', null).or(`and(sender_id.eq.${S.profile.id},recipient_id.eq.${key.recipient_id}),and(sender_id.eq.${key.recipient_id},recipient_id.eq.${S.profile.id})`);
  const msgs = must(await q);
  const ids = [...new Set(msgs.map(m => m.sender_id))]; const names = ids.length ? Object.fromEntries((must(await sb.rpc('sender_names', { ids }))).map(r => [r.id, r])) : {};
  // iPhone-style: my messages on the right (blue), everyone else on the left (grey); name shown when the sender changes, time when there's a gap
  const bubbles = msgs.map((m, k) => { const mine = m.sender_id === S.profile.id, prev = msgs[k-1], next = msgs[k+1];
    const gap = !prev || (new Date(m.created_at) - new Date(prev.created_at)) > 3600000;
    const first = gap || prev.sender_id !== m.sender_id, last = !next || next.sender_id !== m.sender_id || (new Date(next.created_at) - new Date(m.created_at)) > 3600000;
    const nm = names[m.sender_id]; const who = nm ? `${nm.full_name}${!mine && nm.role && nm.role !== 'student' ? ' · ' + (ROLE_LABEL[nm.role] || '') : ''}` : '';
    return `${gap ? `<div class="im-time">${fmtDT(m.created_at)}</div>` : ''}${first && !mine ? `<div class="im-who">${esc(who)}</div>` : ''}<div class="im ${mine ? 'me' : 'them'} ${last ? 'tail' : ''}" title="${esc(fmtDT(m.created_at))}">${esc(m.body)}</div>`; }).join('');
  el.innerHTML = `<div class="card im-card">${note?`<div class="hd small muted">${note}</div>`:''}<div class="thread im-thread" id="th">${msgs.length ? bubbles : '<div class="empty">No messages yet.</div>'}</div>
    <div class="composer im-compose"><textarea class="i" id="mb" rows="1" placeholder="Message"></textarea><button class="btn p" id="ms" aria-label="Send">${ic('send')}</button></div></div>`;
  const mb = el.querySelector('#mb'); mb.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); el.querySelector('#ms').click(); } });
  const th = el.querySelector('#th'); th.scrollTop = th.scrollHeight;
  el.querySelector('#ms').onclick = async () => { const body = el.querySelector('#mb').value.trim(); if (!body) return;
    try { must(await sb.from('messages').insert({ ...key, body, sender_id:S.profile.id })); route(); } catch(e) { toast(friendly(e), true); } };
}
PAGES.messages = async (kind, other) => {
  if (!isStaff()) return portalMessages();
  const pg = shell('Inbox', teamBtn('nm', 'btn p')); bindTeamButtons(document.querySelector('.shell') || document);
  if (kind === 'dm' && other) { let nm = S.staffMap[other]?.full_name; if (!nm) { try { nm = must(await sb.rpc('sender_names', { ids:[other] }))[0]?.full_name; } catch (e) {} }
    pg.innerHTML = `<p><a href="#/messages/chat">← Back to inbox</a></p><h3 style="margin:0 0 10px">${esc(nm || 'Staff member')}</h3><div id="tv"></div>`; return threadView(pg.querySelector('#tv'), { recipient_id: other }, 'Staff-only conversation.'); }
  // Messages first (opens by default), Drive requests to the right with its count
  const tab = kind === 'requests' ? 'req' : 'chat';
  pg.innerHTML = `<div class="tabs"><a href="#/messages" class="${tab==='chat'?'on':''}">Messages</a><a href="#/messages/requests" class="${tab==='req'?'on':''}">Drive requests${S.counts.messages?` <span class="tabn">${S.counts.messages}</span>`:''}</a></div><div id="ib"></div>`;
  const el = pg.querySelector('#ib');
  if (tab === 'req') return requestsView(el);
  await loadForf();
  const msgs = must(await sb.from('messages').select('*, students(first_name,last_name,city)').order('created_at', { ascending:false }).limit(300));
  const threads = new Map();
  msgs.forEach(m => { const k = m.student_id ? 's:'+m.student_id : 'd:'+(m.sender_id===S.profile.id?m.recipient_id:m.sender_id); if (!threads.has(k)) threads.set(k, m); });
  const unknown = [...threads.keys()].filter(k => k.startsWith('d:') && !S.staffMap[k.slice(2)]).map(k => k.slice(2));
  const extra = unknown.length ? Object.fromEntries(must(await sb.rpc('sender_names', { ids: unknown })).map(r => [r.id, r.full_name])) : {};
  const dmName = (id) => S.staffMap[id]?.full_name || extra[id] || 'Staff member';
  let lastTeam = null; try { lastTeam = (await loadTeam(1))[0] || null; } catch (e) {}
  const teamRow = `<a class="mrow" href="javascript:void 0" data-team><div class="avatar" style="background:#0a84ff">${ic('users')}</div><div class="inf"><div class="row" style="gap:6px"><b>Team messages</b><span class="badge blue">All staff</span>${teamBadge()}${lastTeam ? `<span class="small muted">${fmtDs(lastTeam.created_at)}</span>` : ''}</div><div class="small muted">${lastTeam ? esc((lastTeam.sender_id === S.profile.id ? 'You' : (S.staffMap?.[lastTeam.sender_id]?.full_name || 'Staff')) + ': ' + lastTeam.body.slice(0, 120)) : 'Message everyone on staff'}</div></div></a>`;
  el.innerHTML = `<div class="card"><div class="bd np">${teamRow}${threads.size ? [...threads.entries()].map(([k,m]) => { const isS = k.startsWith('s:'); const who = isS ? sname(m.students) : dmName(k.slice(2));
    return `<a class="mrow" href="${isS?`#/student/${m.student_id}/messages`:`#/messages/dm/${k.slice(2)}`}"><div class="avatar" style="background:${isS?'var(--blue)':'var(--ink2)'}">${initials(who)}</div><div class="inf"><div class="row" style="gap:6px"><b>${esc(who)}</b>${isS?townTag(m.students?.city):'<span class="badge">Staff</span>'}${isS && S.forf?.[m.student_id] ? `<span class="st red">Forfeit unpaid ${money(S.forf[m.student_id])}</span>`:''}<span class="sp"></span><span class="small muted">${fmtDs(m.created_at)}</span></div><div class="small muted ell">${esc(m.body)}</div></div></a>`; }).join('') : ''}</div></div>`;
  bindTeamButtons(el);
};

/* ---------- fleet ---------- */
const CHECKS = [['dual_control','Dual control brake'],['passenger_mirror','Instructor mirror'],['student_driver_sign','Student driver sign'],['first_aid_kit','First-aid kit'],['inspection_current','Inspection current'],['insurance_current','Insurance current']];
PAGES.fleet = async () => { location.replace('#/settings/vehicles'); };   // old address
async function vehiclesPage() {
  const shellPg = shell('Settings', isMgr() ? `<button class="btn p" id="nv">${ic('plus')}<span class="hide-m">Add vehicle</span></button>` : '');
  shellPg.innerHTML = settingsTabs('vehicles') + '<div id="vpg"></div>';
  const pg = shellPg.querySelector('#vpg');
  S.vehicles = must(await sb.from('vehicles').select('*').order('plate'));
  const form = (v={}) => modal({ title: v.id?'Edit vehicle':'Add vehicle', body:`<div class="fr">${inp('plate','License plate', v.plate||'', 'text','required')}${inp('description','Vehicle', v.description||'', 'text','placeholder="2024 Ford Bronco — white"')}</div>
    ${sel('instructor_id','Assigned instructor', [['','— unassigned —']].concat(S.staff.filter(p=>p.active&&teaches(p)).map(p=>[p.id,p.full_name])), v.instructor_id||'')}
    <div class="b small mb">Safety checks</div>${CHECKS.map(([k,l])=>chk(k,l,v[k])).join('')}${v.id?chk('active','In service', v.active):''}`,
    onSubmit: async (d) => { const row = { plate:d.plate.toUpperCase(), description:d.description||null, instructor_id:d.instructor_id||null }; CHECKS.forEach(([k])=>row[k]=!!d[k]); if (v.id) row.active = !!d.active;
      if (v.id) must(await sb.from('vehicles').update(row).eq('id', v.id)); else must(await sb.from('vehicles').insert(row)); toast('Vehicle saved'); route(); } });
  if (isMgr()) document.getElementById('nv').onclick = () => form();
  pg.innerHTML = `<div class="card"><div class="bd np tw">${S.vehicles.length?`<table class="t stack"><thead><tr><th>Plate</th><th>Vehicle</th><th>Instructor</th><th>Safety</th><th></th></tr></thead><tbody>${S.vehicles.map(v => { const ok = CHECKS.filter(([k])=>v[k]).length;
    return `<tr><td class="b">${esc(v.plate)}${v.active?'':' <span class="badge">Out of service</span>'}</td><td>${esc(v.description||'')}</td><td>${esc(staffName(v.instructor_id))}</td><td><span class="badge ${ok===CHECKS.length?'green':v.dual_control?'amber':'red'}">${ok}/${CHECKS.length}</span> <span class="small muted hide-m">${CHECKS.filter(([k])=>!v[k]).map(c=>c[1]).join(', ')}</span></td><td style="text-align:right">${isMgr()?`<button class="btn sm" data-v="${v.id}">Edit</button>`:''}</td></tr>`; }).join('')}</tbody></table>`:'<div class="empty">No vehicles yet.</div>'}</div></div>
    <div class="small muted mt">Only dual-control vehicles can be booked for driver ed drives and observation (Saf-C 3110.05).</div>`;
  pg.querySelectorAll('[data-v]').forEach(b => b.onclick = () => form(S.vehicles.find(v => v.id === b.dataset.v)));
};

/* ---------- staff & licenses ---------- */
PAGES.staff = async () => {
  const pg = shell(isMgr() ? 'Staff' : 'My license', isAdmin() ? `<button class="btn p" id="ne">${ic('plus')}<span class="hide-m">Add employee</span></button>` : '');
  const [inst, rates] = await Promise.all([ sb.from('instructors').select('*').then(must), (isMgr() ? sb.from('pay_rates').select('*') : sb.from('pay_rates').select('*').eq('profile_id', S.profile.id)).then(must) ]);
  const I = Object.fromEntries(inst.map(i => [i.profile_id, i])); const R = Object.fromEntries(rates.map(r => [r.profile_id, r]));
  S.staff = must(await sb.from('profiles').select('*').in('role',['developer','admin','office','instructor']).order('full_name')); S.staffMap = Object.fromEntries(S.staff.map(p => [p.id, p]));
  // sorted by first name (A→Z, ignoring capitals), then last name
  const list = (isMgr() ? S.staff : S.staff.filter(p => p.id === S.profile.id)).slice().sort((a, b) => String(a.full_name||'').trim().localeCompare(String(b.full_name||'').trim(), 'en', { sensitivity:'base' }));
  const lic = (i) => { if (!i?.license_expires) return '<span class="badge">Not entered</span>'; const d = daysUntil(i.license_expires); return `<span class="badge ${d<0?'red':d<=30?'red':d<=Number(S.settings.license_alert_days||60)?'amber':'green'}">${d<0?'Expired':'Expires'} ${fmtD(i.license_expires)}</span>`; };
  pg.innerHTML = `${licenseHtml(await licenseAlerts(!isMgr()))}<div class="card"><div class="bd np tw"><table class="t stack"><thead><tr><th>Name</th><th>Role</th><th>Instructor certificate</th>${isAdmin()?'<th class="hide-m">Hourly rate</th>':''}<th></th></tr></thead><tbody>${list.map(p => { const i = I[p.id], r = R[p.id];
    return `<tr><td class="b">${esc(p.full_name)}${p.active?'':' <span class="badge">Inactive</span>'}<div class="small muted">${esc(p.email||'')} ${esc(p.phone||'')}</div></td><td><span class="badge blue">${ROLE_LABEL[p.role]}</span></td>
      <td>${p.role==='instructor'||i ? `${lic(i)}<div class="small muted">${i?`${esc(i.cert_type)} · #${esc(i.cert_number||'—')} · active ${fmtD(i.license_active_date)}`:''}</div>` : '<span class="muted">—</span>'}</td>
      ${isAdmin()?`<td class="hide-m small">${r?`$${r.drive_hour}/h · Private $${r.private_hour||0}/h${Number(r.office_hour)?` · Office $${r.office_hour}/h`:''}`:'—'}</td>`:''}
      <td style="text-align:right;white-space:nowrap">${isAdmin() && p.role!=='developer' ? `<button class="btn sm" data-e="${p.id}">Edit</button> ${p.id!==S.profile.id?`<button class="btn sm" data-rp="${p.id}">Password</button> <button class="btn sm ${p.active?'d':''}" data-ac="${p.id}" data-on="${p.active?0:1}">${p.active?'Remove':'Restore'}</button>`:''}`:''}</td></tr>`; }).join('')}</tbody></table></div></div>
    <div class="small muted mt">NH standard certificates are valid 3 years from issue; provisional 2 years. Renewal can be filed no sooner than 90 days before expiration (Saf-C 3105). Alerts start ${S.settings.license_alert_days||60} days out and turn red at 30.</div>`;
  const licFields = (i={}) => `<div class="fr">${sel('cert_type','Certificate type', [['standard','Standard (3 years)'],['provisional','Provisional (2 years)']], i.cert_type||'standard')}${inp('cert_number','Certificate #', i.cert_number||'')}</div>
    <div class="fr">${inp('license_active_date','Date certificate became active', i.license_active_date||'', 'date')}${inp('license_expires','Expiration (auto-filled if blank)', i.license_expires||'', 'date')}</div>`;
  const rateFields = (r={}) => !isAdmin() ? '' : `<div class="b small mb">Pay rates (Admin only)</div><div class="fr3">${inp('drive_hour','Hourly rate — classroom, drives & observation ($)', r.drive_hour ?? r.classroom_hour ?? 0, 'number','step="0.01" min="0"')}${inp('private_hour','Private drive hourly rate ($)', r.private_hour ?? 0, 'number','step="0.01" min="0"')}${inp('office_hour','Per office hour ($)', r.office_hour??0, 'number','step="0.01" min="0"')}</div>`;
  const saveLic = async (pid, d) => { const row = { profile_id:pid, cert_type:d.cert_type, cert_number:d.cert_number||null, license_active_date:d.license_active_date||null, license_expires:d.license_expires||null }; must(await sb.from('instructors').upsert(row)); };
  const saveRates = async (pid, d) => { if (!isAdmin()) return; const v = Number(d.drive_hour)||0; must(await sb.from('pay_rates').upsert({ profile_id:pid, classroom_hour:v, drive_hour:v, observation_hour:v, private_hour:Number(d.private_hour)||0, office_hour:Number(d.office_hour)||0, updated_at:new Date().toISOString() })); };
  if (isAdmin()) {
    document.getElementById('ne').onclick = () => modal({ title:'Add employee', wide:true, body:`<div class="fr">${inp('full_name','Full name','', 'text','required')}${sel('role','Role', [['instructor','Teacher'],['admin','Admin (also teaches)'],['office','Office']])}</div>
      <div class="fr">${inp('email','Email (their login)','', 'email','required')}${inp('phone','Cell','', 'tel')}</div>${inp('password','Temporary password (8+ characters — share it with them)','', 'text','required minlength="8"')}
      <div data-lic><div class="b small mb">Driver ed instructor certificate</div>${licFields()}</div>${rateFields()}`,
      onOpen: (f) => { const r = f.querySelector('[name=role]'); const t = () => f.querySelector('[data-lic]').style.display = r.value==='office'?'none':''; r.onchange = t; },
      onSubmit: async (d) => { const res = await callFn({ action:'create_staff', ...d }); if (d.role !== 'office' && (d.license_active_date || d.cert_number)) await saveLic(res.id, d); await saveRates(res.id, d); toast('Employee added'); route(); } });
    pg.querySelectorAll('[data-e]').forEach(b => b.onclick = () => { const p = S.staffMap[b.dataset.e]; modal({ title:`Edit ${p.full_name}`, wide:true,
      body:`<div class="fr">${inp('full_name','Full name', p.full_name, 'text','required')}${inp('phone','Cell', p.phone||'', 'tel')}</div>${p.id!==S.profile.id?sel('role','Role', [['instructor','Teacher'],['admin','Admin (also teaches)'],['office','Office']], p.role):''}
        <div class="b small mb">Driver ed instructor certificate</div>${licFields(I[p.id])}${rateFields(R[p.id])}`,
      onSubmit: async (d) => { const upd = { full_name:d.full_name, phone:d.phone||null }; if (d.role) upd.role = d.role; must(await sb.from('profiles').update(upd).eq('id', p.id));
        if (d.license_active_date || d.cert_number || I[p.id]) await saveLic(p.id, d); await saveRates(p.id, d); toast('Saved'); route(); } }); });
    pg.querySelectorAll('[data-rp]').forEach(b => b.onclick = () => modal({ title:'Set a new temporary password', body: inp('password','New password','', 'text','required minlength="8"'), onSubmit: async (d) => { await callFn({ action:'reset_password', profile_id:b.dataset.rp, password:d.password }); toast('Password updated'); } }));
    pg.querySelectorAll('[data-ac]').forEach(b => b.onclick = async () => { const on = b.dataset.on === '1';
      if (!on && !confirm(`Remove ${staffName(b.dataset.ac)}? Their login is turned off; their past drives, attendance and pay records are kept (5-year retention).`)) return;
      try { await callFn({ action:'set_active', profile_id:b.dataset.ac, active:on }); toast(on?'Restored':'Removed'); route(); } catch(e) { toast(friendly(e), true); } });
  }
};

/* ---------- payroll ---------- */
PAGES.payroll = async () => {
  const params = new URLSearchParams(location.hash.split('?')[1]||'');
  const monday = mondayOf(params.get('w') || localDate()); const sunday = addDays(monday,6);
  const pg = shell(isMgr() ? 'Payroll' : 'My pay', isMgr() ? `<button class="btn" id="csv">Export CSV</button><button class="btn p" id="mi">${ic('plus')}<span class="hide-m">Misc. pay</span></button>` : '');
  const from = toISO(monday,'00:00'), to = toISO(addDays(monday,7),'00:00');
  let lq = sb.from('lessons').select('instructor_id,starts_at,ends_at,status,observer_id,kind').gte('starts_at', from).lt('starts_at', to).in('status',['completed','forfeit']);
  let cq = sb.from('class_sessions').select('*, classes(instructor_id,code)').gte('date', monday).lte('date', sunday);
  let pq = sb.from('pay_items').select('*').gte('date', monday).lte('date', sunday);
  let rq = sb.from('pay_rates').select('*');
  if (!isMgr()) { lq = lq.eq('instructor_id', S.profile.id); pq = pq.eq('profile_id', S.profile.id); rq = rq.eq('profile_id', S.profile.id); }
  const [ls, cs, pi, rates] = await Promise.all([lq.then(must), cq.then(must), pq.then(must), rq.then(must)]);
  const R = Object.fromEntries(rates.map(r => [r.profile_id, r]));
  const people = (isMgr() ? S.staff.filter(p => p.active || ls.some(l=>l.instructor_id===p.id)) : [S.profile]);
  const rows = people.map(p => { const r = R[p.id] || {};
    const mine = ls.filter(l => l.instructor_id === p.id);
    const drive = mine.filter(l=>l.status==='completed' && l.kind!=='private').reduce((a,l)=>a+durMin(l.starts_at,l.ends_at),0);
    const priv = mine.filter(l=>l.status==='completed' && l.kind==='private').reduce((a,l)=>a+durMin(l.starts_at,l.ends_at),0);
    const obs = mine.filter(l=>l.status==='completed' && l.observer_id).reduce((a,l)=>a+durMin(l.starts_at,l.ends_at),0);
    const forf = mine.filter(l=>l.status==='forfeit' && l.kind!=='private').reduce((a,l)=>a+durMin(l.starts_at,l.ends_at),0);
    const pforf = mine.filter(l=>l.status==='forfeit' && l.kind==='private').reduce((a,l)=>a+durMin(l.starts_at,l.ends_at),0);
    const cls = cs.filter(s => s.date <= localDate() && (s.taught_by || s.classes?.instructor_id) === p.id).reduce((a,s)=>a+sessMin(s),0);
    const misc = pi.filter(x => x.profile_id === p.id).reduce((a,x)=>a+Number(x.amount),0);
    const rate = Number(r.drive_hour || r.classroom_hour || 0);
    const prate = Number(r.private_hour || 0);
    const total = (cls + drive + obs + forf)/60*rate + (priv + pforf)/60*prate + misc;
    const hours = cls + drive + obs + forf + priv + pforf;
    return { p, rate, prate, cls, drive, obs, forf: forf + pforf, sforf: forf, pforf, priv, hours, misc, total }; }).filter(r => isMgr() ? (r.cls||r.drive||r.priv||r.forf||r.misc||teaches(r.p)) : true);
  const seeRate = isAdmin() || !isMgr();
  const T = rows.reduce((a,r) => { ['cls','drive','obs','priv','forf','hours','misc','total'].forEach(k => a[k] += r[k]); return a; }, { cls:0, drive:0, obs:0, priv:0, forf:0, hours:0, misc:0, total:0 });
  pg.innerHTML = `<div class="row mb"><button class="btn sm" id="pw">${ic('left')}</button><b>${fmtD(monday)} – ${fmtD(sunday)}</b><button class="btn sm" id="nw">${ic('right')}</button><button class="btn sm" id="tw">This week</button></div>
    <div class="grid g4 mb stats">
      <div class="card stat"><div class="l">Total hours</div><div class="v">${hrs(T.hours)}</div><div class="s">${rows.filter(r=>r.hours).length} people worked</div></div>
      <div class="card stat"><div class="l">Classroom</div><div class="v">${hrs(T.cls)}</div></div>
      <div class="card stat"><div class="l">Drives + observation</div><div class="v">${hrs(T.drive + T.obs + T.priv)}</div><div class="s">${hrs(T.drive)} driver ed · ${hrs(T.obs)} observing · ${hrs(T.priv)} private</div></div>
      ${seeRate ? `<div class="card stat"><div class="l">Payroll this week</div><div class="v">${money(T.total)}</div><div class="s">incl. ${money(T.misc)} misc.</div></div>` : `<div class="card stat"><div class="l">Forfeits</div><div class="v">${hrs(T.forf)}</div></div>`}</div>
    <div class="card"><div class="bd np tw"><table class="t stack pay"><thead><tr><th>Staff</th>${seeRate?'<th>Rate</th><th>Private rate</th>':''}<th>Classroom</th><th>Drives</th><th>Observing</th><th>Private</th><th>Forfeits</th><th>Total hours</th><th>Misc.</th>${seeRate?'<th>Total pay</th>':''}</tr></thead><tbody>${rows.map(r => `<tr><td class="b">${esc(r.p.full_name)}<div class="small muted">${ROLE_LABEL[r.p.role]}</div></td>
      ${seeRate ? ['rate','prate'].map(k => `<td>${isAdmin() ? `<span class="rate-in">$<input class="i" type="number" min="0" step="0.25" data-${k}="${r.p.id}" value="${r[k]||''}" placeholder="0">/h</span>` : (r[k]?money(r[k])+'/h':'<span class="muted">not set</span>')}</td>`).join('') : ''}
      <td>${hrs(r.cls)}</td><td>${hrs(r.drive)}</td><td>${hrs(r.obs)}</td><td>${hrs(r.priv)}</td><td>${hrs(r.forf)}</td><td class="b">${hrs(r.hours)}</td><td>${money(r.misc)}</td>${seeRate?`<td class="b" data-tot="${r.p.id}">${money(r.total)}</td>`:''}</tr>`).join('')}
      <tr class="tot"><td class="b">Total</td>${seeRate?'<td></td><td></td>':''}<td class="b">${hrs(T.cls)}</td><td class="b">${hrs(T.drive)}</td><td class="b">${hrs(T.obs)}</td><td class="b">${hrs(T.priv)}</td><td class="b">${hrs(T.forf)}</td><td class="b">${hrs(T.hours)}</td><td class="b">${money(T.misc)}</td>${seeRate?`<td class="b" id="gtot">${money(T.total)}</td>`:''}</tr></tbody></table></div></div>
    <div class="small muted mt">Each person has an hourly rate, paid the same for classroom, drive, observation and forfeit hours, plus a separate rate for private drives. Total pay = (classroom + drives + observation + forfeits) × hourly rate + private-drive hours × private rate + misc. Classroom counts classes actually taught — a substitute gets those hours.${isAdmin() ? ' Edit a rate right in the table; it saves automatically. Only Admin can see rates.' : isMgr() ? ' Hourly rates and pay totals are visible to Admin only.' : ''}</div>
    ${pi.length?`<div class="card mt"><div class="hd"><h3>Misc. pay this week</h3></div><div class="bd np"><table class="t">${pi.map(x=>`<tr><td>${esc(staffName(x.profile_id))}</td><td>${fmtD(x.date)}</td><td>${esc(x.description)}</td><td class="b">${money(x.amount)}</td></tr>`).join('')}</table></div></div>`:''}`;
  pg.querySelectorAll('[data-rate],[data-prate]').forEach(i => i.onchange = async () => {
    const isP = 'prate' in i.dataset, pid = isP ? i.dataset.prate : i.dataset.rate, v = Math.max(0, Number(i.value) || 0); const row = rows.find(r => r.p.id === pid);
    const upd = isP ? { private_hour: v } : { drive_hour: v, classroom_hour: v, observation_hour: v };
    try { must(await sb.from('pay_rates').upsert({ profile_id: pid, ...upd, updated_at: new Date().toISOString() }));
      if (isP) row.prate = v; else row.rate = v; row.total = (row.cls + row.drive + row.obs + row.sforf)/60*row.rate + (row.priv + row.pforf)/60*row.prate + row.misc; pg.querySelector(`[data-tot="${pid}"]`).textContent = money(row.total);
      pg.querySelector('#gtot').textContent = money(rows.reduce((a,r)=>a+r.total,0)); i.classList.add('saved'); setTimeout(()=>i.classList.remove('saved'),800); toast(`${row.p.full_name}: ${isP?'private ':''}${money(v)}/h saved`);
    } catch (e) { toast(friendly(e), true); } });
  const go = (w) => location.hash = `#/payroll?w=${w}`;
  pg.querySelector('#pw').onclick = () => go(addDays(monday,-7)); pg.querySelector('#nw').onclick = () => go(addDays(monday,7)); pg.querySelector('#tw').onclick = () => go(localDate());
  if (isMgr()) {
    document.getElementById('mi').onclick = () => modal({ title:'Add misc. pay', body:`${sel('profile_id','Staff member', S.staff.filter(p=>p.active).map(p=>[p.id,p.full_name]))}<div class="fr">${inp('date','Date', localDate(), 'date')}${inp('amount','Amount ($)','', 'number','required step="0.01"')}</div>${inp('description','Description','', 'text','required placeholder="Office hours, meeting, mileage…"')}`,
      onSubmit: async (d) => { must(await sb.from('pay_items').insert({ profile_id:d.profile_id, date:d.date, amount:Number(d.amount), description:d.description })); route(); } });
    document.getElementById('csv').onclick = () => { const csv = (seeRate ? [['Staff','Role','Hourly rate','Private rate','Classroom hrs','Drive hrs','Observation hrs','Private drive hrs','Forfeit hrs','Total hrs','Misc $','Total $']].concat(rows.map(r => [r.p.full_name, ROLE_LABEL[r.p.role], r.rate.toFixed(2), r.prate.toFixed(2), (r.cls/60).toFixed(2), (r.drive/60).toFixed(2), (r.obs/60).toFixed(2), (r.priv/60).toFixed(2), (r.forf/60).toFixed(2), (r.hours/60).toFixed(2), r.misc.toFixed(2), r.total.toFixed(2)]))
      : [['Staff','Role','Classroom hrs','Drive hrs','Observation hrs','Private drive hrs','Forfeit hrs','Total hrs','Misc $']].concat(rows.map(r => [r.p.full_name, ROLE_LABEL[r.p.role], (r.cls/60).toFixed(2), (r.drive/60).toFixed(2), (r.obs/60).toFixed(2), (r.priv/60).toFixed(2), (r.forf/60).toFixed(2), (r.hours/60).toFixed(2), r.misc.toFixed(2)])))
      .map(r => r.map(v => `"${String(v).replace(/"/g,'""')}"`).join(',')).join('\n'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type:'text/csv' })); a.download = `payroll-${monday}.csv`; a.click(); };
  }
};

/* ---------- settings ---------- */
// ---------- demo mode (sample school for showcasing; one-way Go live deletes it) ----------
function demoCard() {
  if (S.profile.is_demo || !isMgr()) return '';
  if (S.settings.demo_mode !== true) return S.settings.went_live_at ? `<div class="card mb"><div class="bd small muted">${ic('check')} Live since ${esc(fmtD(S.settings.went_live_at))}. Demo data was deleted; all records are kept for 5 years.</div></div>` : '';
  return `<div class="card mb payerbox"><div class="hd"><h3>Demo mode</h3><span class="sp"></span><span class="demo" style="margin:0">DEMO</span></div><div class="bd">
    <p>The app is showing a <b>sample school</b> (fictional students, families and teachers) so you can show it off. Everything works the way it will when it's live.</p>
    <ul class="small" style="margin:8px 0 12px 18px;padding:0;line-height:1.6">
      <li>To see each role, open <a href="#/settings/users">Settings → Users &amp; logins</a> and use <b>Log in as</b>: Sarah Cole or Mike Russo (teachers), Ava Brooks (student), Dana Brooks (parent, payments only), Noah Evans (adult who pays for himself), Kelly Morgan (office admin).</li>
      <li>Texts never go to the sample families. If texting is on, they go only to the demo phone below.</li>
      <li>Card payments use Square's test mode until you switch Square to production.</li></ul>
    <div class="row" style="gap:8px;flex-wrap:wrap"><input class="i" id="demoto" style="max-width:220px" placeholder="Your cell for demo texts" value="${esc(S.settings.demo_text_to||'')}"><button class="btn sm" id="demotosave">Save demo phone</button>
      <span class="sp"></span><button class="btn sm" id="demoseed">Load demo data</button>${S.profile.role === 'developer' ? '<button class="btn sm" id="demoreset">Reset demo data…</button>' : ''}<button class="btn sm d" id="golive">Go live…</button></div>
    <div class="small muted mt" id="demostat"></div></div></div>`;
}
async function wireDemo(pg) {
  const q = (x) => pg.querySelector(x); if (!q('#golive')) return;
  const stat = q('#demostat');
  try { const st = await callEdge('demo-data', { action:'status' }); stat.textContent = `Sample data now: ${st.counts.students} students, ${st.counts.classes} classes, ${st.counts.lessons} drives.`; q('#demoseed').hidden = st.counts.students > 0; } catch (e) { stat.textContent = ''; }
  q('#demotosave').onclick = async () => { const v = q('#demoto').value.trim();
    try { must(await sb.from('settings').upsert({ key:'demo_text_to', value: v, updated_at:new Date().toISOString() })); S.settings.demo_text_to = v; toast(v ? 'Demo texts will go to ' + v : 'Demo texts turned off'); } catch (e) { toast(friendly(e), true); } };
  q('#demoseed').onclick = async (e) => { e.target.disabled = true; e.target.textContent = 'Loading…';
    try { const r = await callEdge('demo-data', { action:'seed' }); toast(`Loaded ${r.students} students, ${r.drives} drives`); route(); } catch (x) { toast(friendly(x), true); e.target.disabled = false; e.target.textContent = 'Load demo data'; } };
  const rs = q('#demoreset'); if (rs) rs.onclick = () => modal({ title:'Reset demo data', submit:'Reset demo data', danger:true,
    body: `<p>Clears every sample student, class, drive, payment and document, then loads a fresh demo school. The app stays in demo mode, and demo logins, settings, curricula and the question bank are kept.</p>
      <div class="alert"><div><b>Anything you added during the demo is cleared too</b> — students, classes, drives and payments. Real staff accounts are kept.</div></div>
      ${inp('confirm','Type RESET to confirm','', 'text', 'autocomplete="off" required')}`,
    onSubmit: async (d) => { if (d.confirm.trim().toUpperCase() !== 'RESET') throw new Error('Type RESET to confirm.');
      const r = await callEdge('demo-data', { action:'reset', confirm: d.confirm }); toast(`Demo reset — loaded ${r.students} students, ${r.drives} drives`); await loadOutline(true); route(); } });
  q('#golive').onclick = () => modal({ title:'Go live', submit:'Delete demo data and go live', danger:true,
    body: `<div class="alert"><div><b>This can't be undone.</b> Every sample student, class, drive, payment, document and demo login is deleted. Real accounts (yours and any staff you've added), settings and locations are kept.</div></div>
      <p class="small">After this, every record is kept for 5 years and can't be deleted, and demo mode can't be turned back on. Then you can import your own data from Settings → Import.</p>
      ${inp('confirm','Type GO LIVE to confirm','', 'text', 'autocomplete="off" required')}`,
    onSubmit: async (d) => { if (String(d.confirm||'').trim().toUpperCase() !== 'GO LIVE') { toast('Type GO LIVE to confirm', true); return false; }
      const r = await callEdge('demo-data', { action:'go_live', confirm: d.confirm });
      S.settings.demo_mode = false; S.settings.went_live_at = new Date().toISOString();
      toast(`You're live. Deleted ${r.students} sample students, ${r.drives} drives and ${r.files} files.`); route(); } });
}
/* ---- Square keys (developer login only). Saved encrypted in the backend (Supabase Vault); the browser can set a key but never read it back. ---- */
async function squareCard(el) {
  if (!el) return;
  const KEYS = [['SQUARE_ACCESS_TOKEN','Access token','Square Developer → your app → Credentials → Production → Access token', true],
    ['SQUARE_LOCATION_ID','Location ID','Square Developer → your app → Locations (or Square Dashboard → Account → Locations)', false],
    ['SQUARE_WEBHOOK_SIGNATURE_KEY','Webhook signature key','Square Developer → your app → Webhooks → your subscription → Signature key', true]];
  const hook = `${CFG.supabaseUrl}/functions/v1/square-webhook`;
  const draw = async () => {
    let st = [], err = '';
    try { st = must(await sb.rpc('integration_status')); } catch (e) { err = friendly(e); }
    const have = Object.fromEntries((st||[]).map(r => [r.name, r]));
    const env = have.SQUARE_ENV?.hint || 'sandbox';
    const ready = KEYS.every(([k]) => have[k]);
    el.innerHTML = `<div class="card mb"><div class="hd"><h3>Square card payments</h3><span class="badge ${ready ? (env === 'production' ? 'green' : 'amber') : 'red'}">${ready ? (env === 'production' ? 'Live' : 'Test mode (sandbox)') : 'Not set up'}</span><span class="sp"></span><span class="small muted">Developer only</span></div><div class="bd">
      ${err ? `<div class="note"><div><b>The secure key store isn't installed yet.</b><div class="small">${esc(err)}</div></div></div>` : ''}
      <p class="small">Paste the school's Square keys here when you're ready to take cards. They're saved encrypted on the server. After saving, nobody can read them back in the app — you only see the last 4 characters. Leave a box empty to keep what's saved.</p>
      <form id="sqf">${KEYS.map(([k, label, where, secret]) => `<label class="f"><span>${label} ${have[k] ? `<span class="badge green">Saved${secret ? ' · ends ' + esc(have[k].hint) : ': ' + esc(have[k].hint)}</span>` : '<span class="badge">Not set</span>'}</span>
          <input class="i" name="${k}" type="${secret ? 'password' : 'text'}" autocomplete="off" autocapitalize="off" spellcheck="false" data-nd placeholder="${have[k] ? 'Leave empty to keep the saved one' : 'Paste here'}">
          <div class="small muted">${esc(where)}</div></label>`).join('')}
        ${sel('SQUARE_ENV', 'Environment', [['sandbox','Sandbox — test cards only, no real money'],['production','Production — real card payments']], env)}
        <label class="f"><span>Webhook URL — paste into Square (Webhooks → Add subscription, event: payment.updated)</span><div class="row"><input class="i" readonly value="${esc(hook)}" id="sqhook" data-nd><button type="button" class="btn sm" id="sqcopy">Copy</button></div></label>
        <div class="row"><button class="btn p" ${err ? 'disabled' : ''}>Save keys</button><button type="button" class="btn" id="sqtest" ${ready ? '' : 'disabled'}>Test connection</button>${Object.keys(have).length ? '<span class="sp"></span><button type="button" class="btn g" id="sqclr">Remove all keys</button>' : ''}</div>
        <div class="small mt" id="sqres"></div></form></div></div>`;
    el.querySelector('#sqcopy').onclick = async () => { try { await navigator.clipboard.writeText(hook); toast('Copied'); } catch (e) { el.querySelector('#sqhook').select(); } };
    el.querySelector('#sqf').onsubmit = async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
      const env2 = d.SQUARE_ENV, changes = KEYS.map(([k]) => [k, String(d[k]||'').trim()]).filter(([, v]) => v);
      if (env2 === 'production' && env !== 'production' && !confirm('Switch Square to PRODUCTION? Families will be charged real money.')) return;
      try { for (const [k, v] of changes) must(await sb.rpc('integration_set', { p_name:k, p_value:v }));
        if (env2 !== env || !have.SQUARE_ENV) must(await sb.rpc('integration_set', { p_name:'SQUARE_ENV', p_value:env2 }));
        toast(changes.length ? 'Square keys saved' : 'Saved'); draw(); } catch (x) { toast(friendly(x), true); } };
    const clr = el.querySelector('#sqclr'); if (clr) clr.onclick = async () => { if (!confirm('Remove all Square keys? Card payments stop until they are entered again.')) return;
      try { for (const k of ['SQUARE_ACCESS_TOKEN','SQUARE_LOCATION_ID','SQUARE_WEBHOOK_SIGNATURE_KEY','SQUARE_ENV']) must(await sb.rpc('integration_set', { p_name:k, p_value:'' })); toast('Square keys removed'); draw(); } catch (x) { toast(friendly(x), true); } };
    el.querySelector('#sqtest').onclick = async () => { const out = el.querySelector('#sqres'); out.textContent = 'Checking with Square…';
      try { const r = await callEdge('square-checkout', { action:'check' });
        out.innerHTML = `<span class="badge green">Connected</span> ${esc(r.name || '')} · ${esc(r.env)} · location ${esc(r.status || '')}${r.currency ? ' · ' + esc(r.currency) : ''}. Nothing was charged.`; }
      catch (x) { out.innerHTML = `<span class="badge red">Not connected</span> ${esc(friendly(x))}`; } };
  };
  draw();
}

const settingsTabs = (on) => `<div class="tabs mb"><a class="${on==='general'?'on':''}" href="#/settings">School settings</a><a class="${on==='users'?'on':''}" href="#/settings/users">Users &amp; logins</a><a class="${on==='vehicles'?'on':''}" href="#/settings/vehicles">Vehicles</a></div>`;
PAGES.settings = async (sub) => {
  if (sub === 'users') return usersPage();
  if (sub === 'vehicles') return vehiclesPage();
  await settingsMain();
  if (isAdmin()) { const pg = document.getElementById('pg'); const tabs = pg?.querySelector('.tabs'); if (tabs) { tabs.insertAdjacentHTML('afterend', await photoPdfCard()); bindPhotoPdf(pg); } }
};
async function settingsMain() {
  const pg = shell('Settings'); setTimeout(() => wireDemo(pg), 0);
  const st = S.settings;
  pg.innerHTML = settingsTabs('general') + demoCard() + (S.profile.role === 'developer' ? '<div id="sqcard"></div>' : '') + `
    <div class="grid g2"><div class="card"><div class="hd"><h3>School policies</h3></div><div class="bd"><form id="sf">
      ${inp('forfeit_fee','Forfeit fee ($, flat per drive) — no-show or cancel within 24 hrs', st.forfeit_fee??130, 'number')}
      ${inp('private_drive_rate','Private drive rate per hour ($)', st.private_drive_rate??150, 'number')}
      ${inp('card_fee_pct','Card processing fee added to online payments (%)', st.card_fee_pct??3, 'number','min="0" max="3" step="0.1"')}
      <div class="fr">${inp('reminder_hours_first','First text reminder (hours before)', st.reminder_hours_first??48, 'number')}${inp('reminder_hours_second','Second text reminder (hours before)', st.reminder_hours_second??24, 'number')}</div>
      ${inp('license_alert_days','Start instructor certificate alerts (days before expiration)', st.license_alert_days??60, 'number','min="30" max="90"')}
      <div class="fr">${inp('passing_pct','Passing score for quizzes & exams (%)', st.passing_pct??75, 'number','min="50" max="100"')}${inp('max_requests_per_week','Drive requests per student per week', st.max_requests_per_week??3, 'number','min="1" max="10"')}</div>
      ${isAdmin()?'<button class="btn p">Save</button>':'<div class="small muted">Only Admin can change school policies.</div>'}</form></div></div>
    <div class="card"><div class="hd"><h3>Classrooms</h3></div><div class="bd np"><table class="t">${S.locations.map(l=>`<tr><td><input class="i" data-loc="${l.id}" value="${esc(l.name)}"></td><td style="width:90px"><input class="i" data-code="${l.id}" value="${esc(l.code||'')}"></td><td style="width:64px"><input type="color" class="i" data-color="${l.id}" value="${esc(l.color||'#64748b')}" title="Color on the School calendar" style="padding:2px;height:38px"></td></tr>`).join('')}</table><div class="small muted" style="padding:8px 16px 0">Each classroom's color is used on the School calendar.</div><div style="padding:12px 16px"><button class="btn p" id="sl">Save classrooms</button></div></div></div></div>
    <div class="card mt"><div class="hd"><h3>Import from spreadsheets</h3><span class="sp"></span><a class="btn p" href="#/import">${ic('file')}Open importer</a></div><div class="bd small">Bring classes, rosters, attendance, grades, drive history and vehicles over from the school's Google Sheets or Excel files. You'll see a preview before anything is saved, and running it again never makes duplicates.</div></div>
    <div class="card mt"><div class="hd"><h3>Programs &amp; prices</h3><span class="small muted">Shown on the public website and used for classes and sign-ups</span></div><div class="bd"><form id="pf">
      <div class="tw"><table class="t tbl"><thead><tr><th>Program</th><th style="width:120px">Price ($)</th><th>Schedule (shown on website)</th><th>Description</th></tr></thead><tbody>${PROGRAMS().map((p, i) => `<tr>
        <td><input class="i" name="pn_${i}" value="${esc(p.name)}" required><input type="hidden" name="pk_${i}" value="${esc(p.key)}"></td><td><input class="i" name="pp_${i}" type="number" min="0" step="1" value="${esc(p.price)}"></td>
        <td><input class="i" name="ps_${i}" value="${esc(p.schedule||'')}"></td><td><input class="i" name="pd_${i}" value="${esc(p.detail||'')}"></td></tr>`).join('')}</tbody></table></div>
      <div class="fr mt">${inp('deposit_amount','Deposit to hold a seat ($)', st.deposit_amount??395, 'number','min="0"')}${inp('school_email','School email (shown on website)', st.school_email||'', 'email')}</div>
      ${txt('schools','Schools in the sign-up list (one per line)', (st.schools||[]).join('\n'), 'rows="6"')}
      ${isAdmin()?'<button class="btn p">Save programs &amp; prices</button>':'<div class="small muted">Only Admin can change prices.</div>'}</form></div></div>
    <div class="card mt"><div class="hd"><h3>Drive log lists</h3><span class="small muted">One item per line — these fill the drop-downs instructors use after a drive</span></div><div class="bd"><form id="lf"><div class="grid g2">
      ${[['lesson_topics','Topics covered'],['areas_need_work','Areas that need work'],['instructor_ratings','Ratings'],['misc_activities','Misc. activities']].map(([k,l]) => txt(k, l, LIST(k).join('\n'), 'rows="7"')).join('')}</div>
      ${isAdmin()?'<button class="btn p">Save lists</button>':''}</form></div></div>
    <div class="card mt"><div class="hd"><h3>School holidays</h3><span class="small muted">Reminders only. When you create a class, dates in these breaks are outlined so you can tap them off. Each class keeps its own no-class dates.</span></div><div class="bd"><form id="ncf">
      ${txt('no_class', 'One per line: a date or a range, then a name (e.g. <code>2026-12-24 to 2027-01-04 Holiday break</code>)', NO_CLASS().map(r => `${r.from}${r.to && r.to !== r.from ? ' to ' + r.to : ''} ${r.label || ''}`.trim()).join('\n'), 'rows="4"')}
      <div class="small muted mb">Changing this doesn't move classes that are already scheduled — use a class's Schedule tab for those.</div>
      ${isAdmin()?'<button class="btn p">Save no-class dates</button>':''}</form></div></div>
    <div class="card mt"><div class="hd"><h3>Curriculum</h3><span class="small muted">Classes, chapters, tests and Drive Right coverage</span><span class="sp"></span><a class="btn sm" href="#/questions">Question bank</a><a class="btn sm p" href="#/curriculum">${ic('book')}Open curriculum builder</a></div><div class="bd small">Build and edit course curricula. Every curriculum must cover the whole NH Driver's Manual before it can be published, and a published version is locked so class records never change.</div></div>
    ${isAdmin() ? `<div class="card mt"><div class="hd"><h3>Records (kept 5 years)</h3></div><div class="bd small">
      <p>NH rule Saf-C 3114.05 requires every driver-education record to be kept for at least <b>5 years</b>. The app enforces this: student records, attendance, grades, drive logs, documents, green cards and payments can't be deleted until they're 5 years old — only archived. Lost or destroyed records must be reported to the DMV right away (Saf-C 3114.03).</p>
      <p>For an extra off-site copy, download the records file once a month and keep it somewhere safe.</p>
      <div class="row"><button class="btn" id="exp">Download student records (CSV)</button></div></div></div>` : ''}
    <div class="card mt"><div class="hd"><h3>Text messages</h3><span class="sp"></span><a class="btn sm p" href="#/texts">Open text log</a></div><div class="bd small">Booking texts and 48 h / 24 h reminders are created automatically. Texting is <b>${S.settings.texts_live===true?'ON':'OFF'}</b>.</div></div>
    <div class="card mt" style="display:none"><div class="hd"><h3>Text reminders (GHL — next phase)</h3></div><div class="bd small">Booked more than 48 hrs ahead → text at 48 hrs (24 hrs left to make changes) and at 24 hrs (“your instructor will pick you up…”). Booked inside 24 hrs → one confirmation text right away, no reminders.</div></div>`;
  if (S.profile.role === 'developer') {
    squareCard(pg.querySelector('#sqcard'));
    const tc = document.createElement('div'); tc.className = 'card mb'; tc.innerHTML = `<div class="bd row" style="gap:12px"><label class="chk" style="margin:0"><input type="checkbox" id="iteach" ${S.profile.teaches ? 'checked' : ''}> <b>I also teach</b></label><span class="small muted">Shows you as a teacher: other staff can see you, you can be put on classes and drives, and you open on your Today schedule. You keep developer access.</span></div>`;
    pg.querySelector('#sqcard').after(tc);
    tc.querySelector('#iteach').onchange = async (e) => { try { must(await sb.from('profiles').update({ teaches: e.target.checked }).eq('id', S.profile.id)); toast(e.target.checked ? 'You\'re set as a teacher too' : 'Teacher view off'); await start(); } catch (x) { toast(friendly(x), true); e.target.checked = !e.target.checked; } };
  }
  if (!isAdmin()) pg.querySelectorAll('#sf input, #lf textarea, #pf input, #pf textarea, #ncf textarea').forEach(i => i.disabled = true);
  pg.querySelector('#ncf').onsubmit = async (e) => { e.preventDefault(); if (!isAdmin()) return;
    const lines = String(new FormData(e.target).get('no_class') || '').split('\n').map(x => x.trim()).filter(Boolean), out = [];
    for (const ln of lines) { const m = ln.match(/^(\d{4}-\d{2}-\d{2})(?:\s*(?:to|-|–)\s*(\d{4}-\d{2}-\d{2}))?\s*(.*)$/i);
      if (!m) return toast(`Couldn't read "${ln}". Use YYYY-MM-DD or YYYY-MM-DD to YYYY-MM-DD, then a name.`, true);
      if (m[2] && m[2] < m[1]) return toast(`"${ln}": the end date is before the start date.`, true);
      out.push({ from: m[1], to: m[2] || m[1], label: m[3].trim() || 'No class' }); }
    out.sort((a, b) => a.from < b.from ? -1 : 1);
    try { must(await sb.from('settings').upsert([{ key:'no_class_dates', value:out, updated_at:new Date().toISOString() }])); S.settings.no_class_dates = out; toast('No-class dates saved'); } catch (err) { toast(friendly(err), true); } };
  pg.querySelector('#pf').onsubmit = async (e) => { e.preventDefault(); if (!isAdmin()) return; const fd = Object.fromEntries(new FormData(e.target));
    const programs = PROGRAMS().map((p, i) => ({ ...p, key: fd['pk_'+i], name: (fd['pn_'+i]||'').trim() || p.name, price: Number(fd['pp_'+i])||0, schedule: (fd['ps_'+i]||'').trim(), detail: (fd['pd_'+i]||'').trim() }));
    const schools = String(fd.schools||'').split('\n').map(x => x.trim()).filter(Boolean);
    const now = new Date().toISOString();
    try { must(await sb.from('settings').upsert([{ key:'programs', value:programs, updated_at:now }, { key:'deposit_amount', value:Number(fd.deposit_amount)||0, updated_at:now }, { key:'school_email', value:(fd.school_email||'').trim(), updated_at:now }, { key:'schools', value:schools, updated_at:now }]));
      Object.assign(S.settings, { programs, deposit_amount:Number(fd.deposit_amount)||0, school_email:(fd.school_email||'').trim(), schools }); toast('Saved — the website shows the new prices now'); } catch (err) { toast(friendly(err), true); } };
  const exp = pg.querySelector('#exp'); if (exp) exp.onclick = async () => { exp.disabled = true; try {
    const [st, prog, gc, cls, dn] = await Promise.all([ sb.from('students').select('*').order('last_name').then(must), progressMap(), sb.from('green_cards').select('student_id,cert_no,status,issued_at,void_reason').then(must),
      sb.from('classes').select('id,code').then(must), sb.from('student_documents').select('student_id').then(must) ]);
    const cn = Object.fromEntries(cls.map(c => [c.id, c.code])); const docs = {}; dn.forEach(d => docs[d.student_id] = (docs[d.student_id]||0) + 1);
    const rows = [['Last','First','DOB','Address','Town','Phone','Email','Parent','Parent phone','Class','Status','Classroom hrs','Drive hrs','Observation hrs','Green card #','Issued','Voided cards','Documents on file','Created']].concat(st.map(s => { const p = prog[s.id] || {}; const g = gc.filter(x => x.student_id === s.id); const live = g.find(x => x.status === 'issued');
      return [s.last_name, s.first_name, s.dob||'', s.address||'', s.city||'', s.phone||'', s.email||'', s.parent_name||'', s.parent_phone||'', cn[s.class_id]||'', s.status||'', ((p.classroom_min||0)/60).toFixed(1), ((p.btw_min||0)/60).toFixed(1), ((p.obs_min||0)/60).toFixed(1), live?.cert_no||'', live?.issued_at?.slice(0,10)||'', g.filter(x => x.status==='voided').map(x => x.cert_no).join(' '), docs[s.id]||0, (s.created_at||'').slice(0,10)]; }));
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g,'""')}"`).join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type:'text/csv' })); a.download = `${slug(SN())}-student-records-${localDate()}.csv`; a.click();
  } catch (e) { toast(friendly(e), true); } exp.disabled = false; };
  pg.querySelector('#lf').onsubmit = async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
    try { for (const [k,v] of Object.entries(d)) { const arr = v.split('\n').map(x => x.trim()).filter(Boolean); must(await sb.from('settings').upsert({ key:k, value: arr, updated_at:new Date().toISOString() })); S.settings[k] = arr; } toast('Lists saved'); } catch(x) { toast(friendly(x), true); } };
  pg.querySelector('#sf').onsubmit = async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
    try { for (const [k,v] of Object.entries(d)) { must(await sb.from('settings').upsert({ key:k, value: Number(v), updated_at:new Date().toISOString() })); S.settings[k] = Number(v); } toast('Settings saved'); } catch(x) { toast(friendly(x), true); } };
  pg.querySelector('#sl').onclick = async () => { try { for (const l of S.locations) { const name = pg.querySelector(`[data-loc="${l.id}"]`).value, code = pg.querySelector(`[data-code="${l.id}"]`).value, color = pg.querySelector(`[data-color="${l.id}"]`).value; must(await sb.from('locations').update({ name, code, color }).eq('id', l.id)); }
    S.locations = must(await sb.from('locations').select('*').order('name')); toast('Classrooms saved'); } catch(x) { toast(friendly(x), true); } };
};

/* ================= CURRICULUM BUILDER + QUESTION BANK ================= */
// The textbook: Drive Right (17 chapters). manual_sections holds its chapters (top) and lessons (leaves, e.g. 2.1).
const BOOK = 'Drive Right';
let MANUAL = [];
async function loadManual() { if (!MANUAL.length) MANUAL = must(await sb.from('manual_sections').select('*').order('sort')); return MANUAL; }
const manLeaves = () => MANUAL.filter(m => !MANUAL.some(c => c.parent_id === m.id));
const manTop = () => MANUAL.filter(m => !m.parent_id);
const manKids = (id) => MANUAL.filter(m => m.parent_id === id);
const secTitle = (id) => { const m = MANUAL.find(x => x.id === id); return m ? (m.parent_id ? `${m.id} ${m.title}` : `Ch ${m.id} · ${m.title} (all)`) : id; };
const refCovers = (ref, leaf) => ref === leaf.id || ref === leaf.parent_id;
const coverageOf = (units) => manLeaves().map(l => ({ ...l, classes: [...new Set(units.filter(u => (u.refs||[]).some(r => refCovers(r, l))).map(u => u.class_no))].sort((a,b) => a-b) }));
// a question belongs to a unit when the unit covers its lesson (or the lesson's whole chapter)
const qMatches = (u, q) => (u.refs||[]).some(r => r === q.section_id || r === String(q.section_id).split('.')[0]);
const VER_BADGE = { draft:['amber','Draft — not used yet'], published:['green','Published'], retired:['','Retired'], legacy:['green','In use'] };
const curTabs = (k) => `<div class="tabs"><a class="${k==='c'?'on':''}" href="#/curriculum">Curriculum</a><a class="${k==='q'?'on':''}" href="#/questions">Question bank</a><a class="${k==='s'?'on':''}" href="#/study">Student study guide</a></div>`;

PAGES.curriculum = async (cid, vid) => {
  const pg = shell('Curriculum');
  await Promise.all([loadOutline(true), loadManual()]);
  const curricula = must(await sb.from('curricula').select('*').order('name'));
  const hasPub = (c) => VERSIONS.some(v => v.curriculum_id === c.id && (v.status === 'published' || v.status === 'legacy'));
  const cur = curricula.find(c => c.id === cid) || curricula.find(c => c.is_default && hasPub(c)) || curricula.find(hasPub) || curricula[0];
  if (!cur) { pg.innerHTML = curTabs('c') + '<div class="empty">No curricula yet.</div>'; return; }
  const vers = VERSIONS.filter(v => v.curriculum_id === cur.id).sort((a,b) => b.version_no - a.version_no);
  const draft = vers.find(v => v.status === 'draft');
  const ver = vers.find(v => v.id === vid) || (isMgr() && draft) || vers.find(v => v.status === 'published') || vers[0];
  const editable = isMgr() && ver?.status === 'draft';
  const usedBy = Object.values(CLASS_VER).filter(x => x === ver?.id).length;
  const defaultCur = curricula.find(c => c.is_default && hasPub(c));
  let units = UNITS.filter(u => u.version_id === ver?.id).map(u => ({ ...u, refs: [...u.refs] })).sort((a,b) => a.sort - b.sort || a.seq - b.seq);
  let notes = {};
  if (isStaff() && units.length) { try { must(await sb.from('unit_notes').select('*').in('unit_seq', units.map(u => u.seq))).forEach(n => notes[n.unit_seq] = n.body || ''); } catch (e) {} }
  const go = (c, v) => location.hash = `#/curriculum/${c}${v ? '/' + v : ''}`;
  const [bc, bl] = VER_BADGE[ver?.status] || ['',''];

  // the curriculum / version box is hidden for everyone — curriculum changes go through Josh (directly in the database)
  const devBox = false;
  pg.innerHTML = curTabs('c') + (devBox ? `
    <div class="card mb"><div class="bd">
      <div class="row cur-top">
        <label class="f" style="margin:0;min-width:220px"><span>Curriculum</span><select class="i" id="cpick">${curricula.map(c => `<option value="${c.id}" ${c.id===cur.id?'selected':''}>${esc(c.name)}${c.is_default && hasPub(c)?' ★':''}</option>`).join('')}</select></label>
        <label class="f" style="margin:0;min-width:200px"><span>Version</span><select class="i" id="vpick">${vers.map(v => `<option value="${v.id}" ${v.id===ver?.id?'selected':''}>Version ${v.version_no} · ${esc((VER_BADGE[v.status]||['',''])[1].split(' —')[0])}</option>`).join('')}</select></label>
        <span class="sp"></span>
                ${isMgr() && !draft && vers.length ? `<button class="btn" id="nver">${ic('pen')}New version</button>` : ''}
        ${isMgr() && (ver?.status === 'published' || ver?.status === 'legacy') && !(cur.is_default) ? `<button class="btn" id="mkdef">Use for new classes</button>` : ''}
        ${editable ? `<button class="btn d" id="delv">Delete draft</button>` : ''}
      </div>
      <div class="row small mt"><span class="badge ${bc}">${esc(bl)}</span>
        ${cur.is_default && hasPub(cur) ? '<span class="badge blue">★ New classes use this curriculum</span>' : ''}
        <span class="muted">${usedBy} class${usedBy===1?'':'es'} use this version</span>
        ${ver?.published_at ? `<span class="muted">· published ${fmtD(ver.published_at)}${ver.published_by ? ' by ' + esc(staffName(ver.published_by)) : ''}</span>` : ''}</div>
      ${cur.description ? `<div class="small muted mt">${esc(cur.description)}</div>` : ''}
      ${ver?.notes ? `<div class="small mt">${esc(ver.notes)}</div>` : ''}
      ${!editable && isMgr() && ver && ver.status !== 'draft' ? `<div class="alert blue small mt"><span>This version is locked so class records never change. ${draft ? `Edit the <a href="#/curriculum/${cur.id}/${draft.id}">draft (version ${draft.version_no})</a> instead.` : 'Click <b>New version</b> to make a copy you can edit.'}</span></div>` : ''}
      ${!defaultCur && isMgr() ? '<div class="alert small mt"><span>No curriculum is set for new classes yet, so new classes use the original textbook outline. Open a published curriculum and click <b>Use for new classes</b>.</span></div>' : ''}
    </div></div>` : '') + `
    <div class="cur-grid"><div id="ed"></div><aside id="cov"></aside></div>`;

  const cpick = pg.querySelector('#cpick'); if (cpick) cpick.onchange = (e) => go(e.target.value);
  const vpick = pg.querySelector('#vpick'); if (vpick) vpick.onchange = (e) => go(cur.id, e.target.value);
  const ncur = pg.querySelector('#ncur'); if (ncur) ncur.onclick = () => newCurriculum(curricula);
  const nver = pg.querySelector('#nver'); if (nver) nver.onclick = async () => { try { const id = must(await sb.rpc('new_curriculum_version', { cid: cur.id })); toast('Draft created — edit it, then publish'); go(cur.id, id); } catch (e) { toast(friendly(e), true); } };
  const mkdef = pg.querySelector('#mkdef'); if (mkdef) mkdef.onclick = () => modal({ title:'Use for new classes?', body:`<p>New classes will follow <b>${esc(cur.name)}</b> (latest published version). Classes that already exist keep the curriculum they started with.</p>`, submit:'Use for new classes',
    onSubmit: async () => { must(await sb.from('curricula').update({ is_default:false }).eq('is_default', true)); must(await sb.from('curricula').update({ is_default:true }).eq('id', cur.id)); toast('New classes will use ' + cur.name); route(); } });
  const delv = pg.querySelector('#delv'); if (delv) delv.onclick = () => modal({ title:'Delete this draft?', danger:true, submit:'Delete draft', body:`<p>Version ${ver.version_no} of ${esc(cur.name)} has never been published, so no class uses it. Delete it?</p>`,
    onSubmit: async () => { must(await sb.from('curriculum_versions').delete().eq('id', ver.id)); const left = vers.filter(v => v.id !== ver.id);
      if (!left.length) must(await sb.from('curricula').delete().eq('id', cur.id)); toast('Draft deleted'); go(left.length ? cur.id : ''); } });

  const ed = pg.querySelector('#ed'), cov = pg.querySelector('#cov');
  const nos = () => [...new Set(units.map(u => u.class_no))].sort((a,b) => a-b);
  const chips = (u) => (u.refs||[]).length ? u.refs.slice().sort((a,b) => (MANUAL.find(m=>m.id===a)?.sort||0) - (MANUAL.find(m=>m.id===b)?.sort||0)).map(r => `<span class="mchip">${esc(secTitle(r))}</span>`).join('') : '<span class="small muted">No Drive Right lessons tagged yet</span>';

  function drawCov() {
    const c = coverageOf(units), done = c.filter(x => x.classes.length).length, miss = c.filter(x => !x.classes.length);
    cov.innerHTML = `<div class="card cov"><div class="hd"><h3>Drive Right coverage</h3><span class="sp"></span><span class="badge ${miss.length?'red':'green'}">${done} / ${c.length}</span></div>
      <div class="bd np covlist">${manTop().map(t => { const ls = c.filter(x => x.section_no === t.section_no); const ok = ls.every(x => x.classes.length);
        return `<details class="covsec" ${ok?'':'open'}><summary><i class="dot" style="background:${ok?'var(--green)':'var(--red)'}"></i><b>Ch ${t.id}</b> ${esc(t.title)} <span class="small muted">${ls.filter(x=>x.classes.length).length}/${ls.length}</span></summary>
          ${ls.map(l => `<div class="covl ${l.classes.length?'ok':'no'}"><span>${l.parent_id ? esc(l.id) + ' ' : ''}${esc(l.title)}</span><b>${l.classes.length ? 'Class ' + l.classes.join(', ') : 'Not covered'}</b></div>`).join('')}</details>`; }).join('')}</div>
      <div class="ft">${miss.length ? `<div class="alert red small"><span><b>${miss.length} lesson${miss.length>1?'s':''} of Drive Right not covered:</b> ${miss.slice(0,8).map(m => esc(m.id + ' ' + m.title)).join(', ')}${miss.length>8?` and ${miss.length-8} more`:''}.</span></div>` : '<div class="alert blue small"><span>Every lesson of Drive Right is covered.</span></div>'}
        ${editable ? `<button class="btn p big" id="pub" style="width:100%" ${miss.length?'disabled':''}>${miss.length ? 'Cover the whole book to publish' : 'Publish this version'}</button>` : ''}</div></div>`;
    const pub = cov.querySelector('#pub'); if (pub && !miss.length) pub.onclick = () => modal({ title:`Publish version ${ver.version_no}?`, submit:'Publish',
      body:`<p>Publishing locks this version so the records of every class that uses it never change. To change it later you'll make a new version.</p>${vers.some(v => v.status==='published') ? '<p class="small muted">The current published version will be retired. Classes already using it keep it.</p>' : ''}`,
      onSubmit: async () => { must(await sb.rpc('publish_curriculum_version', { vid: ver.id })); toast('Published'); route(); } });
  }

  function draw() {
    const list = nos();
    ed.innerHTML = `<div class="card"><div class="hd"><h3>${list.length} class${list.length===1?'':'es'}</h3><span class="small muted">${editable ? 'Drag a class (or use ↑ ↓) to reorder — numbers update automatically' : 'View only'}</span><span class="sp"></span>${editable ? `<button class="btn sm p" id="addc">${ic('plus')}Add class</button>` : ''}</div>
      <div class="bd np">${list.length ? list.map((n, i) => { const us = units.filter(u => u.class_no === n);
        return `<div class="cblk" data-n="${n}" ${editable?'draggable="true"':''}>
          <div class="cbh">${editable?'<span class="grip" title="Drag to reorder">⋮⋮</span>':''}<span class="cno">${n}</span><b>Class ${n}</b><span class="small muted">${esc(us.map(u => u.label).join(' & '))}</span><span class="sp"></span>
            ${editable ? `<button class="btn sm g" data-up="${n}" ${i===0?'disabled':''} title="Move up">↑</button><button class="btn sm g" data-dn="${n}" ${i===list.length-1?'disabled':''} title="Move down">↓</button><button class="btn sm" data-addu="${n}">${ic('plus')}Topic</button><button class="btn sm d" data-delc="${n}">Delete</button>` : ''}</div>
          ${us.map(u => editable ? `<div class="unit" data-seq="${u.seq}">
              <div class="fr"><label class="f"><span>Topic (short — used on attendance &amp; tests)</span><input class="i" data-f="label" value="${esc(u.label)}" maxlength="40"></label><label class="f"><span>Title</span><input class="i" data-f="title" value="${esc(u.title||'')}"></label></div>
              <div class="f"><span>Drive Right lessons</span><div class="mchips">${chips(u)}<button type="button" class="btn sm" data-pick="${u.seq}">${ic('book')}Pick lessons…</button></div></div>
              <div class="row"><label class="chk"><input type="checkbox" data-f="has_test" ${u.has_test?'checked':''}> Test</label><label class="small row" style="gap:6px"><input class="i" type="number" min="0" data-f="questions" value="${u.questions||0}" style="width:80px"> questions</label><label class="chk"><input type="checkbox" data-f="is_final" ${u.is_final?'checked':''}> Final exam</label><span class="sp"></span>${us.length>1?`<button type="button" class="btn sm g d" data-delu="${u.seq}">Remove topic</button>`:''}</div>
              <div class="fr"><label class="f"><span>Reading assignment (students see this)</span><textarea class="i" data-f="reading" rows="2" placeholder="e.g. Drive Right Ch 4, pp. 63–77">${esc(u.reading||'')}</textarea></label><label class="f"><span>Teacher notes (staff only)</span><textarea class="i" data-note="${u.seq}" rows="2">${esc(notes[u.seq]||'')}</textarea></label></div>
            </div>` : `<div class="unit ro"><div class="b">${esc(u.label)}${u.title?` <span class="muted">— ${esc(u.title)}</span>`:''}</div><div class="mchips">${chips(u)}</div>
              <div class="small muted">${u.has_test ? `${u.is_final?'Final exam':'Test'} · ${u.questions} questions` : 'No test'}${u.reading?` · 📖 ${esc(u.reading)}`:''}</div>${isStaff() && notes[u.seq] ? `<div class="small mt"><b>Teacher notes:</b> ${esc(notes[u.seq])}</div>` : ''}</div>`).join('')}
        </div>`; }).join('') : '<div class="empty">No classes yet. Tap “Add class”.</div>'}</div></div>`;
    if (editable) bindEditor();
    drawCov();
  }

  const upd = async (seq, row) => { try { must(await sb.from('curriculum_units').update(row).eq('seq', seq)); Object.assign(units.find(u => u.seq === seq), row); } catch (e) { toast(friendly(e), true); } };
  // renumber classes 1..N in the given order and topics' sort 1..M
  async function renumber(order) {
    order = order || nos(); const map = Object.fromEntries(order.map((n, i) => [n, i+1]));
    const sorted = units.slice().sort((a,b) => map[a.class_no] - map[b.class_no] || a.sort - b.sort || a.seq - b.seq);
    const changes = []; sorted.forEach((u, i) => { const row = { class_no: map[u.class_no], sort: i+1 }; if (row.class_no !== u.class_no || row.sort !== u.sort) { changes.push([u.seq, row]); Object.assign(u, row); } });
    units = sorted;
    try { await Promise.all(changes.map(([seq, row]) => sb.from('curriculum_units').update(row).eq('seq', seq).then(must))); } catch (e) { toast(friendly(e), true); }
    draw();
  }
  async function addUnit(classNo, label) {
    try { const r = must(await sb.from('curriculum_units').insert({ version_id: ver.id, class_no: classNo, sort: 10000 + units.length, label, has_test: true, questions: 10 }).select().single());
      units.push({ ...r, refs: [] }); await renumber(); } catch (e) { toast(friendly(e), true); }
  }
  function bindEditor() {
    ed.querySelector('#addc').onclick = () => addUnit((Math.max(0, ...nos())) + 1, 'New class');
    ed.querySelectorAll('[data-addu]').forEach(b => b.onclick = () => addUnit(Number(b.dataset.addu), 'New topic'));
    ed.querySelectorAll('[data-delu]').forEach(b => b.onclick = async () => { const seq = Number(b.dataset.delu);
      try { must(await sb.from('curriculum_units').delete().eq('seq', seq)); units = units.filter(u => u.seq !== seq); await renumber(); } catch (e) { toast(friendly(e), true); } });
    ed.querySelectorAll('[data-delc]').forEach(b => b.onclick = () => { const n = Number(b.dataset.delc);
      modal({ title:`Delete Class ${n}?`, danger:true, submit:'Delete', body:`<p>Removes Class ${n} and its topics from this draft. Later classes move up one number.</p>`,
        onSubmit: async () => { const gone = units.filter(u => u.class_no === n).map(u => u.seq); must(await sb.from('curriculum_units').delete().in('seq', gone)); units = units.filter(u => !gone.includes(u.seq)); await renumber(); } }); });
    const move = (n, d) => { const o = nos(); const i = o.indexOf(n); [o[i], o[i+d]] = [o[i+d], o[i]]; renumber(o); };
    ed.querySelectorAll('[data-up]').forEach(b => b.onclick = () => move(Number(b.dataset.up), -1));
    ed.querySelectorAll('[data-dn]').forEach(b => b.onclick = () => move(Number(b.dataset.dn), 1));
    // drag & drop whole classes (desktop); ↑ ↓ buttons work everywhere
    let dragN = null;
    ed.querySelectorAll('.cblk').forEach(el => {
      el.addEventListener('dragstart', (e) => { if (e.target.closest('input,textarea,button,select')) { e.preventDefault(); return; } dragN = Number(el.dataset.n); el.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; });
      el.addEventListener('dragend', () => { el.classList.remove('dragging'); ed.querySelectorAll('.cblk').forEach(x => x.classList.remove('over')); });
      el.addEventListener('dragover', (e) => { if (dragN == null) return; e.preventDefault(); ed.querySelectorAll('.cblk').forEach(x => x.classList.remove('over')); el.classList.add('over'); });
      el.addEventListener('drop', (e) => { e.preventDefault(); const to = Number(el.dataset.n); if (dragN == null || to === dragN) return;
        const o = nos().filter(x => x !== dragN); o.splice(o.indexOf(to) + (dragN < to ? 1 : 0), 0, dragN); dragN = null; renumber(o); });
    });
    ed.querySelectorAll('.unit[data-seq]').forEach(row => { const seq = Number(row.dataset.seq);
      row.querySelectorAll('[data-f]').forEach(i => i.onchange = () => { const f = i.dataset.f;
        let v = i.type === 'checkbox' ? i.checked : i.type === 'number' ? Math.max(0, Number(i.value)||0) : i.value.trim();
        if (f === 'label' && !v) { toast('A topic needs a short name', true); i.value = units.find(u => u.seq === seq).label; return; }
        if (f === 'title' || f === 'reading') v = v || null;
        upd(seq, { [f]: v }).then(() => { if (f === 'label') draw(); }); });
      const nt = row.querySelector('[data-note]'); nt.onchange = async () => { try { must(await sb.from('unit_notes').upsert({ unit_seq: seq, body: nt.value.trim() || null, updated_by: S.profile.id, updated_at: new Date().toISOString() })); notes[seq] = nt.value.trim(); toast('Notes saved'); } catch (e) { toast(friendly(e), true); } };
    });
    ed.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => pickSections(units.find(u => u.seq === Number(b.dataset.pick))));
  }
  function pickSections(u) {
    const has = new Set(u.refs);
    modal({ title:`Drive Right lessons — ${u.label}`, wide:true, submit:'Save lessons',
      body:`<p class="small muted">Tick a whole chapter, or just the lessons this class covers. Other classes that already cover a lesson are shown in grey.</p>
        <div class="mpick">${manTop().map(t => { const kids = manKids(t.id); const covElse = (id) => units.filter(x => x.seq !== u.seq && x.refs.some(r => r === id || (MANUAL.find(m=>m.id===id)?.parent_id === r))).map(x => x.class_no);
          return `<div class="mps"><label class="chk b"><input type="checkbox" data-sec="${t.id}" ${has.has(t.id)?'checked':''}> Ch ${t.id} · ${esc(t.title)}${kids.length?'':' <span class="small muted">(no lessons)</span>'}</label>
            ${kids.length ? `<div class="mpk">${kids.map(k => { const o = covElse(k.id); return `<label class="chk"><input type="checkbox" data-sub="${k.id}" data-par="${t.id}" ${has.has(k.id)||has.has(t.id)?'checked':''}> ${esc(k.id)} ${esc(k.title)}${o.length?` <span class="small muted">· Class ${[...new Set(o)].join(', ')}</span>`:''}</label>`; }).join('')}</div>` : ''}</div>`; }).join('')}</div>`,
      onOpen: (f) => {
        f.querySelectorAll('[data-sec]').forEach(c => c.onchange = () => f.querySelectorAll(`[data-par="${c.dataset.sec}"]`).forEach(k => k.checked = c.checked));
        f.querySelectorAll('[data-sub]').forEach(k => k.onchange = () => { const all = [...f.querySelectorAll(`[data-par="${k.dataset.par}"]`)]; f.querySelector(`[data-sec="${k.dataset.par}"]`).checked = all.every(x => x.checked); });
      },
      onSubmit: async (d, f) => {
        const want = []; manTop().forEach(t => { const kids = manKids(t.id); const sc = f.querySelector(`[data-sec="${t.id}"]`).checked;
          if (sc) want.push(t.id); else kids.forEach(k => { if (f.querySelector(`[data-sub="${k.id}"]`).checked) want.push(k.id); }); });
        const add = want.filter(x => !has.has(x)), del = u.refs.filter(x => !want.includes(x));
        if (del.length) must(await sb.from('unit_manual_refs').delete().eq('unit_seq', u.seq).in('section_id', del));
        if (add.length) must(await sb.from('unit_manual_refs').insert(add.map(section_id => ({ unit_seq: u.seq, section_id }))));
        u.refs = want; draw(); toast('Sections saved');
      } });
  }
  draw();
};

function newCurriculum(curricula) {
  const src = VERSIONS.filter(v => v.status !== 'draft');
  modal({ title:'New curriculum', submit:'Create',
    body:`${inp('name','Name','', 'text','required placeholder="e.g. Sunday course"')}${txt('description','Description (optional)','', 'rows="2"')}
      ${sel('from','Start from', [['','Blank — add classes myself']].concat(src.map(v => [v.id, 'Copy of ' + verName(v.id)])), '')}`,
    onSubmit: async (d) => {
      if (!d.name.trim()) throw new Error('Give it a name.');
      const c = must(await sb.from('curricula').insert({ name: d.name.trim(), description: d.description.trim() || null }).select().single());
      const v = must(await sb.from('curriculum_versions').insert({ curriculum_id: c.id, version_no: 1, status: 'draft' }).select().single());
      if (d.from) { const us = UNITS.filter(u => u.version_id === d.from).sort((a,b) => a.sort - b.sort);
        for (const u of us) { const n = must(await sb.from('curriculum_units').insert({ version_id: v.id, class_no: u.class_no, sort: u.sort, label: u.label, title: u.title, has_test: u.has_test, is_final: u.is_final, questions: u.questions, reading: u.reading }).select('seq').single());
          if (u.refs.length) must(await sb.from('unit_manual_refs').insert(u.refs.map(section_id => ({ unit_seq: n.seq, section_id })))); } }
      toast('Curriculum created'); location.hash = `#/curriculum/${c.id}/${v.id}`;
    } });
}

PAGES.questions = async (secId) => {
  const pg = shell('Question bank');
  await loadManual();
  const qs = must(await sb.from('question_bank').select('*').order('created_at'));
  qs.sort((a,b) => (MANUAL.find(m=>m.id===a.section_id)?.sort||0) - (MANUAL.find(m=>m.id===b.section_id)?.sort||0) || (a.source_no||999) - (b.source_no||999));
  const secOpts = manTop().flatMap(t => [[t.id, `Ch ${t.id} · ${t.title}`]].concat(manKids(t.id).map(k => [k.id, `   ${k.id} ${k.title}`])));
  const inSec = (q, s) => !s || q.section_id === s || String(q.section_id).split('.')[0] === s;
  const review = qs.filter(q => q.answer_status === 'needs_review' && q.active).length;
  pg.innerHTML = curTabs('q') + `
    ${review ? `<div class="alert small"><span><b>${review} answer${review>1?'s':''} still need a teacher's approval.</b> These Drive Right review questions come with drafted answers. Teachers: tap a question, check the answer against the book (edit it if needed), and tick “Answer approved”. Students only see approved questions in their Study guide.</span></div>` : `<div class="alert blue small"><span>Every answer is approved — students see all of them in their Study guide.</span></div>`}
    <div class="card"><div class="hd"><select class="i" id="qs" style="max-width:340px">${[['','All chapters']].concat(secOpts).map(([v,l]) => `<option value="${esc(v)}" ${v===(secId||'')?'selected':''}>${esc(l)}</option>`).join('')}</select>
      <input class="i" id="qf" placeholder="Search…" style="max-width:220px"><span class="sp"></span>${isMgr() ? `<button class="btn sm p" id="qa">${ic('plus')}Add question</button>` : ''}</div>
      <div class="bd np tw" id="ql"></div></div>`;
  const ql = pg.querySelector('#ql'), qsel = pg.querySelector('#qs'), qf = pg.querySelector('#qf');
  const drawQ = () => { const s = qsel.value, f = qf.value.trim().toLowerCase();
    const list = qs.filter(q => inSec(q, s) && (!f || (q.prompt + ' ' + (q.answer||'')).toLowerCase().includes(f)));
    ql.innerHTML = list.length ? `<table class="t stack"><thead><tr><th>Lesson</th><th>Question</th><th>Answer</th><th></th></tr></thead><tbody>${list.map(q => `<tr class="${isStaff()?'click':''} ${q.active?'':'muted'}" data-q="${q.id}">
      <td class="small"><span class="badge blue">${esc(q.section_id)}</span>${q.source==='drive_right'?`<div class="muted">Drive Right</div>`:''}</td>
      <td>${esc(q.prompt)}${q.active?'':' <span class="badge">Hidden</span>'}</td><td class="small">${esc(q.answer||'—')}</td>
      <td>${q.answer_status==='reviewed'?`<span class="badge green">Approved</span>${q.reviewed_by?`<div class="sub">${esc(staffName(q.reviewed_by))}</div>`:''}`:'<span class="badge amber">Needs approval</span>'}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No questions here yet.</div>';
    if (isStaff()) ql.querySelectorAll('[data-q]').forEach(r => r.onclick = () => qForm(qs.find(x => x.id === r.dataset.q))); };
  qsel.onchange = () => { history.replaceState(null, '', `#/questions${qsel.value ? '/' + qsel.value : ''}`); drawQ(); }; qf.oninput = drawQ;
  const qForm = (q = {}) => modal({ title: q.id ? 'Edit question' : 'Add question', wide:true, submit:'Save',
    body:`${sel('section_id','Drive Right lesson', secOpts, q.section_id || qsel.value || '1.1')}${txt('prompt','Question', q.prompt||'', 'rows="3" required')}${txt('answer','Answer', q.answer||'', 'rows="2"')}
      ${q.section_id ? `<div class="small muted mb">Check it in Drive Right: ${esc(bookRef(q.section_id))}</div>` : ''}
      <div class="row">${chk('reviewed','Answer approved (students will see it)', q.answer_status==='reviewed')}${isMgr() ? chk('active','Use in quizzes', q.id ? q.active : true) : ''}</div>
      ${q.source==='drive_right' ? `<div class="small muted">Drive Right review question — it can be hidden but not deleted.</div>` : ''}
      ${q.id && q.source==='custom' && isMgr() ? `<button type="button" class="btn sm d mt" id="qdel">Delete question</button>` : ''}`,
    onOpen: (f, close) => { const del = f.querySelector('#qdel'); if (del) del.onclick = async () => { if (!confirm('Delete this question?')) return; try { must(await sb.from('question_bank').delete().eq('id', q.id)); close(); toast('Deleted'); route(); } catch (e) { toast(friendly(e), true); } }; },
    onSubmit: async (d) => { if (!d.prompt.trim()) throw new Error('Type the question.');
      const row = { section_id: d.section_id, prompt: d.prompt.trim(), answer: d.answer.trim() || null, answer_status: d.reviewed ? 'reviewed' : 'needs_review', updated_at: new Date().toISOString() };
      if (isMgr()) row.active = !!d.active; else if (!q.id) row.active = true;
      if (d.reviewed && q.answer_status !== 'reviewed') { row.reviewed_by = S.profile.id; row.reviewed_at = row.updated_at; }
      if (!d.reviewed) { row.reviewed_by = null; row.reviewed_at = null; }
      if (d.reviewed && !row.answer) throw new Error('Add the answer before approving it.');
      if (q.id) must(await sb.from('question_bank').update(row).eq('id', q.id)); else must(await sb.from('question_bank').insert({ ...row, source: 'custom' }));
      toast('Saved'); route(); } });
  const qa = pg.querySelector('#qa'); if (qa) qa.onclick = () => qForm();
  drawQ();
};


// ---------- Teach: tonight's lesson plan, one expandable section per Drive Right lesson ----------
// whole-section refs open up into their subsections; teachers tick points as they cover them (saved on this device)
const leavesOf = (refs) => { const out = []; (refs||[]).forEach(r => { const kids = manKids(r); (kids.length ? kids.map(k => k.id) : [r]).forEach(id => { if (!out.includes(id)) out.push(id); }); });
  return out.sort((a,b) => (MANUAL.find(m=>m.id===a)?.sort||0) - (MANUAL.find(m=>m.id===b)?.sort||0)); };
const lpKey = (sid) => 'teach:' + sid;
const lpGet = (sid) => { try { return JSON.parse(localStorage.getItem(lpKey(sid)) || '{}'); } catch (e) { return {}; } };
const lpSet = (sid, v) => { try { localStorage.setItem(lpKey(sid), JSON.stringify(v)); } catch (e) {} };
function lessonPlanHtml(units, sid, notes, qs) {
  const done = lpGet(sid); let total = 0, ticked = 0;
  const body = units.map(o => {
    const leaves = leavesOf(o.refs);
    const secs = leaves.map(id => { const m = MANUAL.find(x => x.id === id); if (!m) return '';
      const top = m.parent_id ? MANUAL.find(x => x.id === m.parent_id) : m; const pts = Array.isArray(m.points) ? m.points : [];
      const myQs = (qs||[]).filter(q => q.section_id === id);
      const n = pts.filter((_, i) => done[id + ':' + i]).length; total += pts.length; ticked += n;
      return `<details class="tsec" data-leaf="${esc(id)}"><summary><span class="tck ${n && n === pts.length ? 'all' : ''}" data-cnt="${esc(id)}">${n}/${pts.length}</span>
          <span class="tt"><b>${m.parent_id ? esc(m.id) + ' ' : ''}${esc(m.title)}</b><span class="small muted">${BOOK} Ch ${esc(top.id)} · ${esc(top.title)}${m.page || top.page ? ' · p. ' + (m.page || top.page) : ''}</span></span></summary>
        <ul class="tpts">${pts.map((t, i) => `<li><label><input type="checkbox" data-pt="${esc(id)}:${i}" ${done[id + ':' + i] ? 'checked' : ''}><span>${esc(t)}</span></label></li>`).join('')}</ul>
        ${myQs.length ? `<div class="tq"><div class="small b">Check understanding</div><ol>${myQs.map(q => `<li>${esc(q.prompt)}<div class="small muted">Answer: ${esc(q.answer || '—')}</div></li>`).join('')}</ol></div>` : ''}
</details>`; }).join('');
    return `<div class="lp-unit"><div class="b lp-h">${o.chapter && /^\d+$/.test(o.chapter) ? 'Chapter ' + esc(o.chapter) : esc(o.label)}${o.title && !/^Textbook chapter/.test(o.title) && o.title !== o.label ? ` <span class="muted">— ${esc(o.title)}</span>` : ''}</div>
      ${o.reading ? `<div class="small mt">📖 ${esc(o.reading)}</div>` : ''}${notes && notes[o.seq] ? `<div class="small mt"><b>Teacher notes:</b> ${esc(notes[o.seq])}</div>` : ''}
      ${secs ? `<div class="tsecs">${secs}</div>` : `<div class="small muted mt">${isMgr() ? `This class isn't linked to Drive Right lessons yet — <a href="#/curriculum">tag it in Curriculum</a> so its teaching points show here.` : 'No Drive Right lessons are linked to this class yet.'}</div>`}
      <div class="small muted mt">${o.has_test ? `${o.is_final ? 'Final exam' : 'Quiz at the end'} · ${o.questions} questions` : 'No quiz for this one'}</div></div>`; }).join('');
  return (total ? `<div class="row lp-bar"><span class="small"><b id="lpdone">${ticked}</b> of ${total} points covered</span><span class="sp"></span><button type="button" class="btn sm g" id="lpopen">Expand all</button><button type="button" class="btn sm g" id="lpclose">Collapse all</button></div>` : '') + body;
}
function bindLessonPlan(root, sid) {
  const all = () => root.querySelectorAll('details.tsec');
  const o = root.querySelector('#lpopen'), c = root.querySelector('#lpclose');
  if (o) o.onclick = () => all().forEach(d => d.open = true); if (c) c.onclick = () => all().forEach(d => d.open = false);
  root.querySelectorAll('[data-pt]').forEach(b => b.onchange = () => { const v = lpGet(sid); if (b.checked) v[b.dataset.pt] = 1; else delete v[b.dataset.pt]; lpSet(sid, v);
    const leaf = b.dataset.pt.split(':')[0], boxes = root.querySelectorAll(`[data-pt^="${leaf}:"]`), n = [...boxes].filter(x => x.checked).length, cnt = root.querySelector(`[data-cnt="${leaf}"]`);
    if (cnt) { cnt.textContent = `${n}/${boxes.length}`; cnt.classList.toggle('all', n === boxes.length); }
    const d = root.querySelector('#lpdone'); if (d) d.textContent = root.querySelectorAll('[data-pt]:checked').length; });
}
// ---------- Teach: teaching guide for the class night (the school's Drive Right tests, activities and answer keys) ----------
// Files live in the private 'teach-resources' bucket (staff only). Grouped by title: student copy + answer key.
function teachGuideHtml(units, res, attDone) {
  const groups = []; res.forEach(r => { let g = groups.find(x => x.title === r.title); if (!g) groups.push(g = { title: r.title, kind: r.kind, unit: r.unit_label }); g[r.is_key ? 'key' : 'copy'] = r; });
  const btns = (g) => `${g.copy ? `<button type="button" class="btn sm p" data-tr="${esc(g.copy.file_path)}">${ic('file')}Print for students</button>` : `<span class="badge amber" title="Upload a blank copy to print for students">No blank copy — key only</span>`}${g.key ? `<button type="button" class="btn sm" data-tr="${esc(g.key.file_path)}">Answer key</button>` : ''}`;
  const item = (g) => `<div class="tg-i"><b>${esc(g.title)}</b><span class="sp"></span>${btns(g)}</div>`;
  const acts = groups.filter(g => g.kind === 'activity'), tests = groups.filter(g => g.kind === 'test'), exam = groups.filter(g => g.kind === 'exam');
  const nLess = leavesOf(units.flatMap(u => u.refs)).length;
  const steps = [
    `<li><b>Take attendance.</b> ${attDone ? '<span class="badge green">Done</span>' : '<span class="badge amber">Not yet</span>'}</li>`,
    `<li><b>Teach tonight's lessons</b> — ${units.map(u => esc(u.label + (u.title && u.title !== u.label ? ' · ' + u.title : ''))).join(' & ')}${nLess ? ` (${nLess} lesson${nLess > 1 ? 's' : ''} in the checklist below)` : ''}.</li>`,
    acts.length ? `<li><b>Class activities</b> — hand these out while you teach and go over the answers together:<div class="tg">${acts.map(item).join('')}</div></li>` : '',
    tests.length ? `<li><b>Chapter test</b> — at the end of class${tests.filter(t => t.unit === tests[0].unit).length > 1 ? ' (use one version per chapter; A and B are interchangeable)' : ''}. Check it with the key and record the number wrong:<div class="tg">${tests.map(item).join('')}</div></li>` : '',
    exam.length ? `<li><b>Final exam</b>. Afterward, take a photo of each student's graded exam (Documents → student → <b>Final exam</b>) — it goes in the state record:<div class="tg">${exam.map(item).join('')}</div></li>` : '',
    `<li><b>Assign the reading</b> for next class and schedule drives.</li>` ].filter(Boolean);
  return `<div class="card mb" data-tg-units="${esc(JSON.stringify(units.map(u => ({ c: u.class_no, l: u.label, t: u.title || '' }))))}"><div class="hd"><h3>Teaching guide</h3><span class="sp"></span><span class="small muted">Staff only · answer keys never go to students</span>${isAdmin() ? `<button type="button" class="btn sm" data-tg-add>${ic('plus')}Add file</button>` : ''}</div><div class="bd"><ol class="tguide">${steps.join('')}</ol></div></div>`;
}
// Admin: add a test / activity / exam (student copy and/or answer key) to this class night's teaching guide.
function addTeachFile(units) {
  modal({ title:'Add a teaching file', wide:true, submit:'Upload',
    body:`${units.length > 1 ? sel('unit','Which lesson tonight', units.map((u, i) => [String(i), u.l + (u.t && u.t !== u.l ? ' · ' + u.t : '')])) : `<input type="hidden" name="unit" value="0"><p class="small muted">Class ${units[0]?.c} · ${esc(units[0]?.l || '')}</p>`}
      ${inp('title','Title','', 'text','required placeholder="Entrance Sign Exam"')}
      ${sel('kind','What is it?', [['test','End-of-class test / quiz'],['activity','Class activity'],['exam','Final exam'],['other','Other']], 'test')}
      <label class="f"><span>Blank copy for students (PDF or photo)</span><input class="i" type="file" name="copy" accept="application/pdf,image/*"></label>
      <label class="f"><span>Answer key — instructors only (PDF or photo)</span><input class="i" type="file" name="key" accept="application/pdf,image/*"></label>
      <div class="small muted">Staff only. Students never see these files.</div>`,
    onSubmit: async (d, f) => { const form = f || document.querySelector('#modal-root form');
      const u = units[Number(d.unit) || 0]; const copy = form.querySelector('[name=copy]').files[0], key = form.querySelector('[name=key]').files[0];
      if (!copy && !key) throw new Error('Choose the student copy, the answer key, or both.');
      const rows = [];
      for (const [file, isKey] of [[copy, false], [key, true]]) { if (!file) continue;
        const r = await putFile('teach-resources', `teach/c${String(u.c).padStart(2,'0')}`, file);
        rows.push({ class_no: u.c, unit_label: u.l, kind: d.kind, title: d.title.trim(), is_key: isKey, file_path: r.path, mime: r.mime || file.type || 'application/pdf', sort: 50 }); }
      must(await sb.from('teach_resources').insert(rows)); toast('Added to the teaching guide'); route(); } });
}
function bindTeachGuide(root) {
  root.querySelectorAll('[data-tg-add]').forEach(b => b.onclick = () => { try { addTeachFile(JSON.parse(b.closest('[data-tg-units]').dataset.tgUnits)); } catch (e) { toast(friendly(e), true); } });
  root.querySelectorAll('[data-tr]').forEach(b => b.onclick = async () => { try { window.open(await fileUrl('teach-resources', b.dataset.tr), '_blank'); } catch (e) { toast(friendly(e), true); } }); }
// Class-night quiz: questions pulled from the bank for that night's Drive Right lessons.
async function quizModal(units, title) {
  await loadManual();
  const qs = must(await sb.from('question_bank').select('*').eq('active', true));
  const want = units.reduce((a, u) => a + (u.has_test ? (u.questions || 0) : 0), 0) || 10;
  const pool = qs.filter(q => units.some(u => qMatches(u, q)));
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  let pick = shuffle(pool).slice(0, want);
  const list = () => pick.map((q, i) => `<li><b>${esc(q.prompt)}</b><div class="small muted">Answer: ${esc(q.answer||'—')}${q.answer_status==='reviewed'?'':' <span class="badge amber">needs review</span>'}</div></li>`).join('');
  const untagged = units.every(u => !(u.refs||[]).length);
  modal({ title: `Quiz — ${title}`, wide:true, submit:'Print quiz',
    body: untagged ? `<div class="alert"><span>This class's topics aren't tagged with Drive Right lessons yet, so no questions can be pulled. An Admin or Office user can tag them under <a href="#/curriculum">Curriculum</a>.</span></div>`
      : `<p class="small muted">${pool.length} question${pool.length===1?'':'s'} in the bank match tonight's Drive Right lessons${pool.length < want ? ` — fewer than the ${want} this test calls for. Add more under <a href="#/questions">Question bank</a>.` : `; ${want} picked at random.`}</p>
        <div class="row mb"><button type="button" class="btn sm" id="qshuf">Shuffle</button><button type="button" class="btn sm" id="qkey">Print answer key</button></div><ol class="qlist" id="qli">${list()}</ol>`,
    onOpen: (f) => { const sh = f.querySelector('#qshuf'); if (!sh) return;
      sh.onclick = () => { pick = shuffle(pool).slice(0, want); f.querySelector('#qli').innerHTML = list(); };
      f.querySelector('#qkey').onclick = () => printQuiz(pick, title, true); },
    onSubmit: () => { if (untagged || !pick.length) return; printQuiz(pick, title, false); return false; } });
}
function printQuiz(pick, title, key) {
  printDoc(`${title} ${key ? 'answer key' : 'quiz'}`, `<div class="sh"><div><b>${esc(SN())}</b><br>${esc(title)}</div><div class="r">Name: ______________________<br>Date: ____________</div></div>
    <h1>${key ? 'ANSWER KEY' : 'QUIZ'}</h1><ol style="font-size:13px;line-height:1.5">${pick.map(q => `<li style="margin-bottom:14px">${esc(q.prompt)}${key ? `<div><b>${esc(q.answer||'')}</b></div>` : '<div style="border-bottom:1px solid #000;height:20px"></div>'}</li>`).join('')}</ol>
    <div class="foot">Questions from the Drive Right question bank</div>`);
}

/* ---------- Study guide: follows the class's curriculum, reading from Drive Right (students use their own copy of the book) ---------- */
const bookRef = (sid) => { const m = MANUAL.find(x => x.id === String(sid)); if (!m) return `${BOOK} ${sid}`;
  return m.parent_id ? `${BOOK} Lesson ${m.id} · ${m.title}${m.page ? ' · p. ' + m.page : ''}` : `${BOOK} Ch ${m.id} · ${m.title}${m.page ? ' · p. ' + m.page : ''}`; };
function practice(el, qs, { title, stopAfter, onDone }) {
  let i = 0, right = 0, wrong = 0; const total = qs.length;
  const end = (stopped) => { const n = right + wrong;
    el.innerHTML = `<div class="quiz"><div class="quiz-h">${esc(title)}</div><div class="quiz-score ${stopped?'bad':right/Math.max(n,1)>=0.8?'good':''}">${right} / ${n}</div>
      <div class="small muted center">${stopped ? `You missed ${wrong}. On the real DMV test, the test ends after ${stopAfter} wrong — keep studying and try again.` : right === n ? 'Perfect!' : `You missed ${wrong}. Read those sections again and try once more.`}</div>
      <div class="row mt" style="justify-content:center;gap:8px"><button class="btn p" data-again>Try again</button><button class="btn" data-close>Done</button></div></div>`;
    el.querySelector('[data-again]').onclick = () => practice(el, shuffle(qs), { title, stopAfter, onDone });
    el.querySelector('[data-close]').onclick = () => { el.innerHTML = ''; };
    onDone && onDone(right, n); };
  const draw = () => { if (i >= total) return end(false); const q = qs[i];
    el.innerHTML = `<div class="quiz"><div class="row"><div class="quiz-h">${esc(title)}</div><span class="sp"></span><span class="small muted">${i+1} of ${total} · ${right} right${stopAfter ? ` · ${wrong} missed (test ends at ${stopAfter})` : ''}</span></div>
      <div class="quiz-q">${esc(q.prompt)}</div><div class="quiz-a" hidden><div class="small muted">Answer${q.answer_status && q.answer_status !== 'reviewed' ? ' <span class="badge amber">Draft — waiting for teacher approval (demo only)</span>' : ''}</div><b>${esc(q.answer)}</b><div class="small mt muted">Review it: ${esc(bookRef(q.section_id))}</div></div>
      <div class="row mt" style="gap:8px"><button class="btn p" data-show>Show answer</button><button class="btn" data-r hidden>✓ I got it</button><button class="btn" data-w hidden>✗ I missed it</button><span class="sp"></span><button class="btn g sm" data-stop>Stop</button></div></div>`;
    el.querySelector('[data-show]').onclick = () => { el.querySelector('.quiz-a').hidden = false; el.querySelector('[data-show]').hidden = true; el.querySelector('[data-r]').hidden = false; el.querySelector('[data-w]').hidden = false; };
    el.querySelector('[data-r]').onclick = () => { right++; i++; draw(); };
    el.querySelector('[data-w]').onclick = () => { wrong++; i++; if (stopAfter && wrong > stopAfter) return end(true); draw(); };
    el.querySelector('[data-stop]').onclick = () => (right + wrong) ? end(false) : (el.innerHTML = ''); };
  draw(); el.scrollIntoView({ behavior:'smooth', block:'nearest' });
}
const shuffle = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
PAGES.study = async (classArg) => {
  const staff = isStaff();
  const pg = staff ? shell('Curriculum') : portalShell('Study guide');
  await Promise.all([loadOutline(), loadManual()]);
  let s = null, classId = null, classes = [];
  if (staff) {
    classes = must(await sb.from('classes').select('id,code,start_date,locations(name)').order('start_date', { ascending:false }));
    classId = (classes.find(c => c.id === classArg) || classes[0] || {}).id || null;
  } else { s = S.curStudent; if (!s) return noStudent(pg); classId = s.class_id; }
  const units = outlineFor(classId);
  const [sess, qsAll, prog, marks] = await Promise.all([
    staff ? (classId ? sb.from('class_sessions').select('class_no,date,start_time').eq('class_id', classId).then(must) : [])
          : sb.rpc('portal_classes').then(must).then(r => r.filter(x => x.student_id === s.id)).catch(() => []),
    sb.from('question_bank').select('id,section_id,prompt,answer,answer_status').eq('active', true).then(must),
    staff ? [] : sb.from('study_progress').select('*').eq('student_id', s.id).then(must).catch(() => []),
    staff ? [] : sb.from('chapter_marks').select('outline_seq,status,essay_received').eq('student_id', s.id).then(must).catch(() => []) ]);
  const demo = S.settings.demo_mode === true; const qs = qsAll.filter(q => q.answer && (q.answer_status === 'reviewed' || demo));
  const nums = [...new Set(units.map(u => u.class_no))].sort((a, b) => a - b);
  const dateOf = (n) => (sess.filter(x => x.class_no === n).sort((a, b) => a.date < b.date ? -1 : 1)[0] || {}).date;
  const today = localDate(); const nextN = nums.find(n => (dateOf(n) || '9999') >= today) ?? nums[nums.length - 1];
  const progOf = (n) => { const seqs = units.filter(u => u.class_no === n).map(u => u.seq); return prog.find(p => seqs.includes(p.unit_seq)); };
  const studied = nums.filter(n => progOf(n)?.studied_at).length;
  const pendingAll = qsAll.filter(q => q.answer_status !== 'reviewed').length;
  const card = (n) => { const us = units.filter(u => u.class_no === n); const fin = us.some(u => u.is_final);
    const leaves = leavesOf(us.flatMap(u => u.refs)); const secs = leaves.map(id => MANUAL.find(m => m.id === id)).filter(Boolean);
    const myQs = fin ? qs : qs.filter(q => leaves.includes(q.section_id)); const allMine = fin ? qsAll : qsAll.filter(q => leaves.includes(q.section_id));
    const p = progOf(n); const d = dateOf(n); const missed = us.some(u => marks.some(m => m.outline_seq === u.seq && m.status === 'absent' && !m.essay_received));
    const verbal = us.filter(u => u.reading).map(u => `<div class="note"><div><b>${esc(u.label)}:</b> ${esc(u.reading)}</div></div>`).join('');
    const pts = secs.filter(m => (m.points||[]).length);
    return `<details class="card mb study" data-n="${n}" ${n === nextN ? 'open' : ''}><summary class="hd"><div class="cno">${n}</div><div style="flex:1;min-width:0"><b>${esc(classChapters(n, classId) || ('Class ' + n))}</b><div class="small muted">${d ? fmtDs(d) : 'Date not set'}${n === nextN ? ' · <b>Up next</b>' : d && d < today ? ' · done' : ''}</div></div>
        ${p?.studied_at ? '<span class="badge green">✓ Studied</span>' : ''}${p?.best_total ? `<span class="badge blue">Best ${p.best_right}/${p.best_total}</span>` : ''}${missed ? '<span class="badge red">Missed — essay due</span>' : ''}</summary>
      <div class="bd">
        ${missed ? `<div class="alert red small mb"><span>You missed this class. Turn in a 500-word essay on this chapter to your instructor, and study it here.</span></div>` : ''}
        ${verbal}
        ${fin ? `<p>The final covers the whole Drive Right course. Take the practice test below — 40 questions, and it ends after 8 wrong, like the DMV knowledge test. Retake it as many times as you like.</p>` : ''}
        ${secs.length && !fin ? `<div class="sh">📖 Read in Drive Right</div><div class="study-read">${secs.map(m => `<div><span class="badge">${esc(m.id)}</span> ${esc(m.title)} <span class="muted small">p. ${m.page}</span></div>`).join('')}</div>` : ''}
        ${pts.length && !fin ? `<details class="study-pts"><summary class="sh">⭐ Key points (${pts.reduce((a, m) => a + m.points.length, 0)})</summary>${pts.map(m => `<div class="small b mt">${esc(m.title)}</div><ul class="small">${m.points.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`).join('')}</details>` : ''}
        ${allMine.length || fin ? `<div class="sh">✏️ ${fin ? 'Final practice test' : 'Practice questions'}</div>${fin ? `<div class="small muted mb">Random questions from everything covered in Classes 1–14${myQs.length >= 40 ? ' — a new mix every time' : ''}.</div>` : ''}${myQs.length ? `<button class="btn p" data-prac="${n}">${fin ? `Start practice test (${Math.min(40, myQs.length)} questions)` : `Practice ${myQs.length} question${myQs.length>1?'s':''}`}</button>` : `<div class="note"><div>${staff ? `No answers approved yet — <a href="#/questions">teachers approve them in the Question bank</a>.` : 'The practice questions open as soon as your teachers finish checking the answers.'}</div></div>`}${myQs.length && myQs.some(q => q.answer_status !== 'reviewed') ? `<div class="small amber mt">Demo: ${myQs.filter(q => q.answer_status !== 'reviewed').length} of these answers are drafts that a teacher hasn't approved yet. After go-live, students only see approved ones.</div>` : ''}<div class="mt" data-quiz="${n}"></div>` : ''}
        ${staff ? '' : `<div class="row mt"><span class="sp"></span><button class="btn ${p?.studied_at ? '' : 'p'} sm" data-done="${n}">${p?.studied_at ? 'Mark not studied' : '✓ Mark as studied'}</button></div>`}
      </div></details>`; };
  pg.innerHTML = (staff ? curTabs('s') + `<div class="row mb"><select class="i" id="csel" style="max-width:360px">${classes.map(c => `<option value="${c.id}" ${c.id===classId?'selected':''}>${esc(c.code)} · ${esc(c.locations?.name||'')}</option>`).join('')}</select><span class="sp"></span><span class="small muted">What students in this class see${pendingAll ? ` · ${pendingAll} answers waiting for approval` : ''}</span></div>` : '')
    + `<div class="card mb"><div class="bd"><div class="row"><div><b>Drive Right study guide</b><div class="small muted">Follows ${staff ? 'the' : 'your'} class schedule. Every class is open, so you can read ahead or go back.</div></div></div>
      ${staff ? '' : `<div class="mt">${bar(studied, nums.length)}<div class="small muted">${studied} of ${nums.length} classes studied</div></div>`}</div></div>`
    + (nums.length ? nums.map(card).join('') : '<div class="empty">No class schedule yet.</div>');
  const cs = pg.querySelector('#csel'); if (cs) cs.onchange = () => location.hash = '#/study/' + cs.value;
  pg.querySelectorAll('[data-prac]').forEach(b => b.onclick = () => { const n = Number(b.dataset.prac); const us = units.filter(u => u.class_no === n); const fin = us.some(u => u.is_final);
    const leaves = leavesOf(us.flatMap(u => u.refs)); const set = shuffle(fin ? qs : qs.filter(q => leaves.includes(q.section_id))).slice(0, fin ? 40 : 999);
    practice(pg.querySelector(`[data-quiz="${n}"]`), set, { title: fin ? 'Final practice test' : `Class ${n} practice`, stopAfter: fin ? 8 : 0,
      onDone: staff ? null : async (r, t) => { const p = progOf(n); if (!t || (p?.best_total && p.best_right / p.best_total >= r / t)) return;
        try { must(await sb.from('study_progress').upsert({ student_id: s.id, unit_seq: us[0].seq, best_right: r, best_total: t, updated_at: new Date().toISOString() })); toast('New best score saved'); } catch (e) { toast(friendly(e), true); } } }); });
  pg.querySelectorAll('[data-done]').forEach(b => b.onclick = async () => { const n = Number(b.dataset.done); const us = units.filter(u => u.class_no === n); const p = progOf(n);
    try { must(await sb.from('study_progress').upsert({ student_id: s.id, unit_seq: us[0].seq, studied_at: p?.studied_at ? null : new Date().toISOString(), updated_at: new Date().toISOString() })); route(); } catch (e) { toast(friendly(e), true); } });
};

/* ---------- school documents: shared list for staff and portal ---------- */
// Parents see only 'legal' documents (read-only) besides payments. 'students'/'parents' are older values kept for display.
const SDOC_AUD = [['all','Students & staff'],['legal','Legal — students, parents & staff'],['staff','Staff only']];
const SDOC_OLD = { students:'Students & staff', parents:'Staff only' };
const sdocAud = (a) => SDOC_OLD[a] || (SDOC_AUD.find(x => x[0] === a) || SDOC_AUD[0])[1];
function schoolDocList(docs, staff) {
  const cats = [...new Set(docs.map(d => d.category))];
  return cats.map(cat => `<div class="card mb"><div class="hd"><h3>${esc(cat)}</h3></div><div class="bd np">${docs.filter(d => d.category === cat).map(d => `
    <div class="sdoc"><div class="sdoc-ic">${ic('file')}</div><div class="sdoc-b"><div class="row" style="gap:8px;flex-wrap:wrap"><b>${esc(d.title)}</b>${staff ? `<span class="badge ${d.audience==='staff'?'':'blue'}">${esc(sdocAud(d.audience))}</span>` : ''}</div>
      ${d.description ? `<div class="sdoc-d">${esc(d.description)}</div>` : ''}
      <div class="row mt" style="gap:6px"><button class="btn sm p" data-sop="${d.id}">Open</button>${staff && isMgr() ? `<button class="btn sm" data-sed="${d.id}">Edit</button><button class="btn sm g" data-sar="${d.id}">${d.archived_at ? 'Restore' : 'Archive'}</button>` : ''}</div></div></div>`).join('')}</div></div>`).join('');
}
function bindSchoolDocs(root, docs) {
  root.querySelectorAll('[data-sop]').forEach(b => b.onclick = async () => { const d = docs.find(x => x.id === b.dataset.sop);
    try { window.open(d.url ? d.url : await fileUrl('school-docs', d.file_path), '_blank'); } catch (e) { toast(friendly(e), true); } });
}
// Paperwork checklist (everyone: staff, student, parent): what's been submitted and what's still needed, from student_paperwork()
async function paperworkCard(st) {
  if (!st || st.kind !== 'driver_ed') return '';
  let rows = []; try { rows = must(await sb.rpc('student_paperwork', { p_student: st.id })); } catch (e) { return ''; }
  if (!rows.length) return '';
  const done = rows.filter(r => r.status === 'submitted').length, need = rows.filter(r => r.status === 'needed').length;
  const tag = { submitted:'<span class="badge green">Submitted</span>', needed:'<span class="badge red">Still needed</span>', not_due:'<span class="badge">Not due yet</span>' };
  const mark = { submitted:'<b class="green">✓</b>', needed:'<b class="red">○</b>', not_due:'<b class="muted">○</b>' };
  return `<div class="card mb"><div class="hd"><h3>${esc(st.first_name)}'s paperwork</h3><span class="sp"></span><span class="badge ${need ? 'red' : 'green'}">${done} of ${rows.length} submitted</span></div><div class="bd np"><table class="t"><tbody>
    ${rows.map(r => `<tr><td style="width:24px">${mark[r.status] || ''}</td><td>${esc(r.label)}</td><td style="text-align:right">${tag[r.status] || ''}</td></tr>`).join('')}</tbody></table>
    ${need ? `<div class="small muted" style="padding:10px 16px">Bring anything still needed to the classroom instructor.</div>` : ''}</div></div>`;
}
// Everything the student or parent signed, read-only: e-signed device policy (name + time), school policies and contract
// (with the signed copy the instructor saved, when there is one).
function signedCard(s, saved) {
  const copy = (key) => saved.filter(d => d.doc_key === key).map(d => `<button class="btn sm" data-sv="${esc(d.file_path)}">${ic('file')}Open signed copy</button>`).join(' ');
  const row = (title, ok, detail, extra) => `<div class="sdoc"><div class="sdoc-ic">${ic('file')}</div><div class="sdoc-b"><div class="row" style="gap:8px;flex-wrap:wrap"><b>${title}</b><span class="badge ${ok ? 'green' : 'amber'}">${ok ? 'Signed' : 'Not signed yet'}</span></div>
      ${detail ? `<div class="sdoc-d">${detail}</div>` : ''}${extra ? `<div class="row mt" style="gap:6px">${extra}</div>` : ''}</div></div>`;
  const dp = s.device_policy_signed_at;
  return `<div class="card mb"><div class="hd"><h3>Signed paperwork</h3></div><div class="bd np">
    ${row('Electronic device policy', !!dp, dp ? `Signed “${esc(s.device_policy_name || '')}” · ${fmtDT(dp)}` : '', dp ? `<button class="btn sm" data-pol>View what was signed</button>` : '')}
    ${row('School policies', !!s.policy_signed_at, s.policy_signed_at ? 'Signed ' + fmtDs(String(s.policy_signed_at).slice(0,10)) : '', copy('policy'))}
    ${row('School contract', !!s.contract_signed, '', copy('contract'))}
  </div></div>`;
}
function bindSigned(root, s) { const b = root.querySelector('[data-pol]'); if (b) b.onclick = () => modal({ title:'Electronic device policy',
  body:`<div style="white-space:pre-wrap">${esc(String(S.settings.device_policy_text || ''))}</div>${s?.device_policy_signed_at ? `<div class="sigbox mt">${s.device_policy_sig ? `<img class="sig-img big" src="${esc(s.device_policy_sig)}" alt="Signature">` : ''}<div class="small"><b>${esc(s.device_policy_name || '')}</b> · signed ${esc(fmtDT(s.device_policy_signed_at))}</div></div>` : ''}` }); }
// Parent logins: read-only legal documents + their student's saved and signed documents. Nothing else.
async function parentDocuments() {
  const pg = portalShell('Documents'); const s = S.curStudent;
  const [legal, saved] = await Promise.all([
    sb.from('school_documents').select('*').eq('audience', 'legal').is('archived_at', null).order('sort').order('title').then(must),
    s ? sb.from('student_documents').select('id,doc_key,label,file_path,mime,uploaded_at').eq('student_id', s.id).order('uploaded_at').then(must).catch(() => []) : [] ]);
  let miss = []; if (s && s.kind === 'driver_ed') { try { miss = (must(await sb.rpc('my_missing_docs')).find(x => x.student_id === s.id) || {}).missing || []; } catch (e) {} }
  const signedKeys = ['policy','contract','device_policy'];
  const files = saved.filter(d => !signedKeys.includes(d.doc_key));
  pg.innerHTML = `<p class="muted mb">Legal documents and ${s ? esc(s.first_name) + "'s" : 'your student\'s'} saved paperwork. Tap <b>Open</b> to view, print or download.</p>
    ${await paperworkCard(s)}
    ${s ? signedCard(s, saved) : ''}
    <div class="card mb"><div class="hd"><h3>${s ? esc(s.first_name) + "'s documents on file" : 'Documents on file'}</h3></div><div class="bd np">
      ${files.length ? files.map(d => `<button class="li-btn" data-sv="${esc(d.file_path)}">${ic('file')}<span>${esc(d.label || 'Document')}</span><span class="sp"></span><span class="small muted">${fmtDs(String(d.uploaded_at).slice(0,10))}</span></button>`).join('') : '<div class="empty">No documents on file yet. Your instructor saves them at the first class.</div>'}</div></div>
    ${legal.length ? schoolDocList(legal, false) : ''}
    <div class="small muted center">Questions? Call the office: <a href="tel:${tel(SP())}">${esc(SP())}</a></div>`;
  bindSchoolDocs(pg, legal); bindSigned(pg, s);
  pg.querySelectorAll('[data-sv]').forEach(b => b.onclick = async () => { try { window.open(await fileUrl('student-docs', b.dataset.sv), '_blank'); } catch (e) { toast(friendly(e), true); } });
}
async function portalDocuments() {
  if (S.profile.role === 'parent') return parentDocuments();
  const pg = portalShell('Documents'); const s = S.curStudent;
  const isStu = s && (S.rel||{})[s.id] === 'student';
  const [docs, handouts, staff] = await Promise.all([
    sb.from('school_documents').select('*').is('archived_at', null).order('sort').order('title').then(must),
    isStu && s.class_id ? sb.from('class_documents').select('id,title,file_path,uploaded_at').eq('class_id', s.class_id).eq('shared_with_students', true).is('archived_at', null).order('uploaded_at', { ascending:false }).then(must).catch(() => []) : [],
    isStu && s.kind === 'driver_ed' ? sb.rpc('portal_instructors').then(must).catch(() => []) : [] ]);
  const withPhone = staff.filter(t => t.phone);
  let miss = []; if (isStu && s.kind === 'driver_ed') { try { miss = (must(await sb.rpc('my_missing_docs')).find(x => x.student_id === s.id) || {}).missing || []; } catch (e) {} }
  pg.innerHTML = `<p class="muted mb">Forms, guides and study help for driver's ed. Tap <b>Open</b> to view, print or download.</p>
    ${isStu ? await paperworkCard(s) : ''}
    ${handouts.length ? `<div class="card mb"><div class="hd"><h3>From your class</h3></div><div class="bd np">${handouts.map(h => `<button class="li-btn" data-ho="${esc(h.file_path)}">${ic('file')}<span>${esc(h.title)}</span></button>`).join('')}</div></div>` : ''}
    ${docs.length ? schoolDocList(docs, false) : '<div class="card mb"><div class="empty">No documents yet.</div></div>'}
    ${withPhone.length ? `<details class="card mb"><summary class="hd"><h3>Instructor phone numbers</h3></summary><div class="bd"><div class="note"><div><b>For students only — not parents.</b><div class="small">Text your own instructor directly. Please don't put all instructors in a group text.</div></div></div>
      <table class="t"><tbody>${withPhone.map(t => `<tr><td class="b">${esc(t.full_name)}</td><td class="small muted">${esc(t.area||'')}</td><td><a href="sms:${tel(t.phone)}">${esc(t.phone)}</a></td></tr>`).join('')}</tbody></table></div></details>` : ''}
    <div class="small muted center">Questions? Call the office: <a href="tel:${tel(SP())}">${esc(SP())}</a></div>`;
  bindSchoolDocs(pg, docs);
  pg.querySelectorAll('[data-ho]').forEach(b => b.onclick = async () => { try { window.open(await fileUrl('class-docs', b.dataset.ho), '_blank'); } catch (e) { toast(friendly(e), true); } });
}

/* ================= PORTAL (student / parent / private driver) ================= */
function portalShell(title) {
  const pg = shell(title);
  if (S.myStudents.length > 1) { const bar = document.createElement('div'); bar.className = 'row mb'; bar.innerHTML = `<span class="small muted">Student:</span><select class="i" style="width:auto" id="cs">${S.myStudents.map(s=>`<option value="${s.id}" ${s.id===S.curStudent?.id?'selected':''}>${esc(sname(s))}</option>`).join('')}</select>`;
    pg.before(bar); bar.querySelector('#cs').onchange = (e) => { S.curStudent = S.myStudents.find(s => s.id === e.target.value); route(); }; }
  return pg;
}
const feePct = () => Number(S.settings.card_fee_pct ?? 3);
const canPay = () => (S.rel||{})[S.curStudent?.id] === 'parent';   // only the parent / payer login sees balances and pays
function payBox(due) {
  if (!canPay() || due <= 0) return '';
  return `<div class="paybox"><div class="row"><div><div class="small muted">Remaining balance</div><div class="pb-amt">${money(due)}</div></div><span class="sp"></span>${ic('card')}</div>
    <div class="pb-opts"><label class="pb-o"><input type="radio" name="pbo" value="full" checked><span>Pay full balance</span></label><label class="pb-o"><input type="radio" name="pbo" value="part"><span>Other amount</span></label></div>
    <div class="pb-part" style="display:none"><input class="i" type="number" id="pbamt" min="1" step="0.01" max="${due.toFixed(2)}" placeholder="Amount ($)" inputmode="decimal"></div>
    <div class="pb-sum"><div><span>Payment</span><b id="pbs1">${money(due)}</b></div><div><span>Card processing fee (${feePct()}%)</span><b id="pbs2">${money(due*feePct()/100)}</b></div><div class="tot"><span>Total charged to card</span><b id="pbs3">${money(due*(1+feePct()/100))}</b></div></div>
    <button class="btn p pb-btn" id="pbgo">${ic('card')} Pay now</button>
    <div class="pb-alt">No fee for <b>Venmo, cash or check</b> — call <a href="tel:${SP().replace(/\D/g,'')}">${esc(SP())}</a> to arrange.</div>
    <div class="small muted pb-note">Secure checkout by Square.</div></div>`;
}
function bindPayBox(root, due, studentId) {
  const go = root.querySelector('#pbgo'); if (!go) return;
  const cur = () => root.querySelector('[name=pbo]:checked').value === 'part' ? (Number(root.querySelector('#pbamt').value) || 0) : due;
  const upd = () => { const a = cur(), f = Math.round(a*feePct())/100; root.querySelector('#pbs1').textContent = money(a); root.querySelector('#pbs2').textContent = money(f); root.querySelector('#pbs3').textContent = money(a + f); };
  root.querySelectorAll('[name=pbo]').forEach(r => r.onchange = () => { root.querySelector('.pb-part').style.display = root.querySelector('[name=pbo]:checked').value==='part' ? '' : 'none'; upd(); });
  root.querySelector('#pbamt').addEventListener('input', upd);
  go.onclick = () => {
    const part = root.querySelector('[name=pbo]:checked').value === 'part';
    const amt = part ? Number(root.querySelector('#pbamt').value) : due;
    if (!amt || amt < 1) return toast('Enter an amount of at least $1', true);
    if (amt > due + 0.001) return toast(`That's more than the balance (${money(due)})`, true);
    const fee = Math.round(amt*feePct())/100;
    modal({ title:'Confirm payment', submit:`Pay ${money(amt+fee)}`, body:`<p>Pay <b>${money(amt)}</b> toward ${esc(sname(S.curStudent))}'s account.</p>
      <div class="pb-sum"><div><span>Payment</span><b>${money(amt)}</b></div><div><span>Card processing fee (${feePct()}%)</span><b>${money(fee)}</b></div><div class="tot"><span>Total charged to card</span><b>${money(amt+fee)}</b></div></div>
      <p class="small muted">Prefer Venmo, cash or check (no fee)? Cancel and call ${esc(SP())}.</p>
      <p class="small muted">You'll finish on Square's secure checkout page, then come back here.</p>`,
      onSubmit: async () => { const r = await squareCheckout({ student_id: studentId, amount: amt }); location.href = r.url; return false; } });
  };
}
const noStudent = (pg) => pg.innerHTML = '<div class="empty">Your login isn\'t linked to a student yet. Please contact the office.</div>';
PAGES.home = async () => {
  const pg = portalShell(`Hi, ${S.profile.full_name.split(' ')[0]}`); const s = S.curStudent; if (!s) return noStudent(pg);
  if ((S.rel||{})[s.id] === 'parent') { location.hash = '#/billing'; return; }
  await loadOutline();
  const [prog, lessons, ch, pm, cls, staff, marks] = await Promise.all([ sb.rpc('student_progress').then(must), sb.rpc('portal_lessons').then(must),
    canPay() ? sb.from('charges').select('*').eq('student_id', s.id).then(must) : [], canPay() ? sb.from('payments').select('*').eq('student_id', s.id).then(must) : [],
    s.kind==='driver_ed' ? sb.rpc('portal_classes').then(must).catch(() => []) : [], sb.rpc('portal_instructors').then(must).catch(() => []),
    s.kind==='driver_ed' ? sb.from('chapter_marks').select('outline_seq,status,essay_received,made_up').eq('student_id', s.id).then(must) : [] ]);
  let mups = []; if (s.kind === 'driver_ed') { try { mups = must(await sb.rpc('portal_makeups')).filter(m => m.student_id === s.id && m.date >= localDate()); } catch (e) {} }
  const p = prog.find(x => x.student_id === s.id) || {}; const mine = lessons.filter(l => l.student_id === s.id);
  const next = mine.filter(l => l.status==='scheduled' && new Date(l.starts_at) > new Date());
  const due = ch.filter(c=>c.status!=='waived').reduce((a,c)=>a+Number(c.amount),0) - pm.reduce((a,x)=>a+Number(x.amount),0);
  const mineCls = cls.filter(c => c.student_id === s.id && c.class_no).sort((a, b) => a.date < b.date ? -1 : 1);
  const upc = mineCls.filter(c => c.date >= localDate()).slice(0, 4);
  const owed = UNITS.filter(o => marks.some(m => m.outline_seq === o.seq && m.status === 'absent' && !m.essay_received));
  let handouts = []; if (s.class_id) { try { handouts = must(await sb.from('class_documents').select('id,title,file_path,uploaded_at').eq('class_id', s.class_id).eq('shared_with_students', true).is('archived_at', null).order('uploaded_at', { ascending:false })); } catch (e) {} }
  const nx = next[0], nc = upc[0];
  const prow = (l, v, of) => `<div class="prow"><span>${l}</span>${bar(v, of)}<b>${hrs(v)}<span class="muted"> / ${of/60}h</span></b></div>`;
  let miss = []; try { miss = (must(await sb.rpc('my_missing_docs')).find(x => x.student_id === s.id) || {}).missing || []; } catch (e) {}
  pg.innerHTML = `${s.kind==='driver_ed' ? `<div class="mb">${docBubble(miss, true)}</div>` : ''}${owed.length ? `<div class="alert red"><span><b>Essay due:</b> ${owed.map(o=>esc(o.label)).join(', ')}</span></div>`:''}
    <div class="card mb"><div class="hd"><h3>Next drive</h3><span class="sp"></span>${canRequest()?`<a class="btn sm p" href="#/request">${ic('plus')}Request</a>`:''}</div>
      <div class="bd">${nx ? `<div class="big-when">${fmtDs(nx.starts_at)} · ${fmtT(nx.starts_at)}</div><div class="small muted">${nx.role==='observer'?'Observing · ':''}${esc(nx.instructor_name||'')}</div>${placesHtml(nx)}${next.length>1?`<a class="small" href="#/drives">+${next.length-1} more</a>`:''}` : '<div class="muted">No drive booked.</div>'}</div></div>
    ${s.kind==='driver_ed' && nc ? `<div class="card mb"><div class="hd"><h3>Next class</h3></div><div class="bd"><div class="big-when">${fmtDs(nc.date)} · ${fmtTime(nc.start_time)}</div><div class="small muted">Class ${nc.class_no||''} · ${esc(classChapters(nc.class_no, s.class_id))}</div>${readFor(nc.class_no, s.class_id) ? `<div class="small mt">📖 <b>Read before class:</b> ${esc(readFor(nc.class_no, s.class_id))}</div>` : ''}${outlineFor(s.class_id).filter(o => o.class_no === nc.class_no && o.reading).map(o => `<div class="small mt">📖 ${esc(o.reading)}</div>`).join('')}</div></div>` : ''}
    ${mups.length ? `<div class="card mb"><div class="hd"><h3>Make-up class${mups.length > 1 ? 'es' : ''}</h3></div><div class="bd">${mups.map(m => `<div class="mb"><div class="big-when">${fmtDs(m.date)} · ${fmtTime(m.start_time)}</div><div class="small muted">${esc(m.location || '')} · class ${esc(m.class_code)} · Class ${m.class_no || ''}${m.chapters ? ` · ${esc(m.chapters)}` : ''}</div></div>`).join('')}<div class="small muted">You'll take that night's quiz with the class.</div></div></div>` : ''}
    <div class="card mb"><div class="hd"><h3>My hours</h3></div><div class="bd">${s.kind==='driver_ed' ? prow('Classroom', p.classroom_min||0, 1800) + prow('Driving', p.btw_min||0, 600) + prow('Observing', p.obs_min||0, 360) : `<div class="prow"><span>Driving</span><b>${hrs(p.btw_min)}</b></div>`}</div></div>
    ${canPay() && due > 0 ? `<div class="card mb"><div class="bd">${payBox(due)}</div></div>` : ''}
    ${handouts.length ? `<div class="card mb"><div class="hd"><h3>Handouts</h3></div><div class="bd np">${handouts.map(h => `<button class="li-btn" data-ho="${esc(h.file_path)}">${ic('file')}<span>${esc(h.title)}</span></button>`).join('')}</div></div>` : ''}
    ${s.kind==='driver_ed' && mineCls.length ? `<details class="card mb" open><summary class="hd"><h3>Reading due dates</h3></summary><div class="bd np"><table class="t"><thead><tr><th>Class</th><th>Read</th><th>Due</th></tr></thead><tbody>${mineCls.map(c => `<tr class="${c.date < localDate() ? 'muted' : ''}"><td class="b">#${c.class_no||''}</td><td>${esc(readFor(c.class_no, s.class_id) || classChapters(c.class_no, s.class_id))}</td><td>${fmtDs(c.date)}</td></tr>`).join('')}</tbody></table></div></details>` : ''}
    ${s.kind==='driver_ed' ? `<details class="card mb"><summary class="hd"><h3>My attendance</h3></summary><div class="bd" id="chs"></div></details>` : ''}
    <div class="small muted center">Office: <a href="tel:${tel(SP())}">${esc(SP())}</a></div>`;
  if (s.kind==='driver_ed') { const cs = chapterStrip(s, marks, false); pg.querySelector('#chs').innerHTML = cs.html; cs.bind(pg.querySelector('#chs')); }
  pg.querySelectorAll('[data-ho]').forEach(b => b.onclick = async () => { try { window.open(await fileUrl('class-docs', b.dataset.ho), '_blank'); } catch (e) { toast(friendly(e), true); } });
  bindPayBox(pg, due, s.id);
};
PAGES.drives = async () => {
  const pg = portalShell('My drives'); const s = S.curStudent; if (!s) return noStudent(pg);
  const lessons = must(await sb.rpc('portal_lessons')).filter(l => l.student_id === s.id).reverse();
  const st = { scheduled:'<span class="badge blue">Scheduled</span>', completed:'<span class="badge green">Completed</span>', forfeit:'<span class="badge red">Forfeit</span>', cancelled:'<span class="badge">Cancelled</span>', excused:'<span class="badge">Excused</span>' };
  const pend = must(await sb.from('drive_requests').select('lesson_id,kind').eq('student_id', s.id).eq('status','open').not('lesson_id','is',null));
  const H = (l) => (new Date(l.starts_at) - Date.now()) / 3600000;
  const fee = Number(S.settings.forfeit_fee ?? 130);
  const up = lessons.filter(l => l.status==='scheduled' && new Date(l.starts_at) > new Date()).reverse(), past = lessons.filter(l => !up.includes(l));
  const stl = { scheduled:['blue','Scheduled'], completed:['green','Done'], forfeit:['red','Forfeit'], cancelled:['','Cancelled'], excused:['','Excused'] };
  const actions = (l) => { if (!canRequest() || l.role !== 'driver') return ''; const p = pend.find(x => x.lesson_id === l.id);
    if (p) return `<span class="st amber">${p.kind==='cancel'?'Cancel':'Change'} requested</span>`;
    return H(l) > 24 ? `<button class="btn sm" data-ch="${l.id}">Change</button><button class="btn sm" data-cx="${l.id}">Cancel</button>`
      : `<button class="btn sm d" data-ff="${l.id}">Can't make it</button>`; };
  const tbl = (ls, withAct) => `<table class="t stack tbl"><thead><tr><th>Date</th><th>Time</th><th>Type</th><th>Instructor</th><th>Pickup</th><th>Status</th>${withAct?'<th></th>':''}</tr></thead><tbody>${ls.map(l => `<tr><td class="c-time"><b>${fmtDs(l.starts_at)}</b></td><td>${fmtT(l.starts_at)} · ${hrs(durMin(l.starts_at,l.ends_at))}</td><td>${l.role==='observer'?'Observing':'Driving'}</td><td>${esc(l.instructor_name)}</td><td>${placesHtml(l) || '—'}</td><td><span class="st ${stl[l.status]?.[0]||''}">${stl[l.status]?.[1]||esc(l.status)}</span>${withAct && H(l) <= 24 ? '<div class="sub amber">Within 24 hours</div>':''}</td>${withAct?`<td class="c-act">${actions(l)}</td>`:''}</tr>`).join('')}</tbody></table>`;
  pg.innerHTML = `${canRequest() ? `<div class="note"><div><b>Need to change or cancel?</b><div class="small">Do it here at least 24 hours before your drive. Within 24 hours, cancelling counts as a forfeit: a ${money(fee)} flat fee. Your parent/guardian is texted to pay it in the parent app, and it has to be paid before your next drive can be booked.</div></div></div>` : ''}
    <div class="card mb"><div class="hd"><h3>Upcoming</h3></div><div class="bd np tw">${up.length ? tbl(up, true) : '<div class="empty">No drives scheduled.</div>'}</div></div>
    <div class="card"><div class="hd"><h3>Past drives</h3></div><div class="bd np tw">${past.length ? tbl(past, false) : '<div class="empty">No drives yet.</div>'}</div></div>`;
  const req = (lid, kind) => { const l = lessons.find(x => x.id === lid);
    modal({ title: kind==='cancel'?'Cancel this drive?':'Change this drive', submit: kind==='cancel'?'Send cancel request':'Send to instructor',
      body:`<p><b>${fmtDT(l.starts_at)}</b> with ${esc(l.instructor_name)}</p>${kind==='change'?txt('availability','When works instead?','', 'required placeholder="Thursday after 3:30"'):''}${txt('message','Message (optional)','')}`,
      onSubmit: async (d) => { must(await sb.from('drive_requests').insert({ student_id:s.id, lesson_id:lid, kind, availability:d.availability||null, message:d.message||null, requested_by:S.profile.id })); toast('Sent to your instructor'); route(); } }); };
  const priv = s.kind === 'private';
  pg.querySelectorAll('[data-ff]').forEach(b => b.onclick = () => { const l = lessons.find(x => x.id === b.dataset.ff); const f = fee;
    modal({ title:"Can't make this drive?", danger:true, submit:`Forfeit drive (${money(f)})`,
      body:`<p><b>${fmtDT(l.starts_at)}</b> with ${esc(l.instructor_name)}</p><div class="note warn"><div><b>This drive is less than 24 hours away.</b><div class="small">If you forfeit:</div><ul class="lk-list"><li>The drive is cancelled.</li><li>A <b>${money(f)} forfeit fee</b> is added.</li><li><b>No future drives can be scheduled until it's paid.</b></li><li><b>Your parent/guardian will be notified by text</b> to pay the ${money(f)} forfeit fee in the parent app.</li></ul></div></div>`,
      onSubmit: async () => { must(await sb.rpc('student_forfeit', { p_lesson: l.id })); toast('Drive forfeited — your parent/guardian was texted to pay the fee in the parent app'); route(); } }); });
  pg.querySelectorAll('[data-ch]').forEach(b => b.onclick = () => req(b.dataset.ch, 'change'));
  pg.querySelectorAll('[data-cx]').forEach(b => b.onclick = () => { const l = lessons.find(x => x.id === b.dataset.cx);
    modal({ title:'Cancel this drive?', danger:true, submit:'Cancel drive', body:`<p><b>${fmtDT(l.starts_at)}</b> with ${esc(l.instructor_name)}</p><p class="small">It's more than 24 hours away, so there's no fee. Your instructor is told right away.</p>`,
      onSubmit: async () => { must(await sb.rpc('student_cancel', { p_lesson: l.id })); toast('Drive cancelled'); route(); } }); });
};
PAGES.request = async () => {
  const pg = portalShell('Request a drive'); const s = S.curStudent; if (!s) return noStudent(pg);
  const [reqs, staff, due, slots] = await Promise.all([ sb.from('drive_requests').select('*').eq('student_id', s.id).order('created_at', { ascending:false }).limit(12).then(must), sb.rpc('portal_instructors').then(must).catch(() => []),
    sb.rpc('forfeit_due', { p_student: s.id }).then(r => Number(r.data||0)), sb.rpc('portal_open_slots').then(must).catch(() => []) ]);
  const cap = Number(S.settings.max_requests_per_week ?? 3);
  const wk = mondayOf(localDate()); const used = reqs.filter(r => r.kind === 'book' && localDate(new Date(r.created_at)) >= wk).length;
  const left = due > 0 ? 0 : Math.max(cap - used, 0);
  pg.innerHTML = `${due > 0 ? `<div class="note warn"><div><b>Forfeit fee due — ${money(due)}</b><div class="small">You missed or cancelled a drive within 24 hours. A parent can pay the fee in their app (Payments). Once it's paid you can request drives again.</div></div></div>` : ''}
    <div class="card mb"><div class="hd"><h3>When instructors can drive</h3></div><div class="bd"><p class="small muted" style="margin-top:0"><b>Available</b> times: tap to send a request. <b>💬 Just ask</b> times: tap to text that instructor and ask for the spot.</p><div id="avcal"></div></div></div>
    <div class="grid g2"><div class="card"><div class="hd"><h3>New request</h3><span class="sp"></span><span class="badge ${left?'blue':'red'}">${left} of ${cap} left this week</span></div><div class="bd"><form id="rf">
      <p class="small muted">Your request goes to every instructor. The first one who can take it schedules the drive and you'll get a confirmation.</p>
      ${sel('pref','Instructor', [['','Any instructor (fastest)']].concat(staff.map(t => [t.id, t.full_name + (t.area?` — ${t.area}`:'')])))}
      ${txt('availability','When are you available? (days, times, pickup spot)','', 'required placeholder="Tue or Thu after 3:30, pickup at Exeter High School"')}${txt('message','Anything else? (optional)','')}
      <button class="btn p big" ${left?'':'disabled'}>${left?'Send request':due>0?'Forfeit fee must be paid first':'Weekly limit reached'}</button>${left?'':`<div class="small muted mt">You can send up to ${cap} requests a week. New week starts Monday.</div>`}</form></div></div>
    <div class="card"><div class="hd"><h3>My requests</h3></div><div class="bd np">${reqs.length?`<table class="t">${reqs.map(r=>`<tr><td><span class="badge ${r.status==='open'?(r.handled_by?'blue':'amber'):r.status==='scheduled'?'green':''}">${r.status==='open'&&r.handled_by?'picked up':esc(r.status)}</span></td><td class="small">${esc(r.kind)} · ${esc(r.availability||r.message||'')}${r.preferred_instructor_id?`<div class="muted">Asked for ${esc((staff.find(t=>t.id===r.preferred_instructor_id)||{}).full_name||'an instructor')}</div>`:''}</td><td class="small muted">${fmtDs(r.created_at)}</td></tr>`).join('')}</table>`:'<div class="empty">No requests yet.</div>'}</div></div></div>`;
  const askSlot = (o) => {
    if (o.asked) return toast('You already asked for this time — your instructor will confirm.');
    if (!left) return toast(due > 0 ? 'The forfeit fee must be paid first' : 'Weekly request limit reached', true);
    modal({ title:'Ask for this spot', submit:'Send to ' + o.instructor, body:`<p><b>${fmtDT(o.starts_at)} – ${fmtT(o.ends_at)}</b> with ${esc(o.instructor)}</p>${txt('message','Pickup spot / message (optional)','', 'placeholder="Pick me up at Exeter High School"')}<div class="small muted">Counts as one of your ${cap} requests this week.</div>`,
      onSubmit: async (d) => { must(await sb.from('drive_requests').insert({ student_id:s.id, kind:'book', slot_id:o.id, preferred_instructor_id:o.instructor_id, availability:`Open spot: ${fmtDT(o.starts_at)} – ${fmtT(o.ends_at)}`, message:d.message||null, requested_by:S.profile.id }));
        toast('Sent — ' + o.instructor + ' will confirm'); route(); } }); };
  availCalendar(pg.querySelector('#avcal'), { staff:false, onRequest: askSlot, onAsk: (o) => askInstructor(o, s) });
  pg.querySelector('#rf').onsubmit = async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
    if (!d.availability?.trim()) return toast('Tell us when you are available', true);
    try { must(await sb.from('drive_requests').insert({ student_id:s.id, kind:'book', availability:d.availability, message:d.message||null, preferred_instructor_id: d.pref || null, requested_by:S.profile.id })); toast('Request sent to the instructors'); route(); } catch(x) { toast(friendly(x), true); } };
};
async function portalMessages() {
  const pg = portalShell('Messages'); const s = S.curStudent; if (!s) return noStudent(pg);
  await threadView(pg, { student_id: s.id }, 'Messages go to your instructor and the office. This conversation is just between you and the school — parents don\'t see it.');
}
/* ---------- records library (Admin): every class and student file, kept 5 years ---------- */
async function studentPacket(st) {
  const [marks, grades, lessons, pays, charges, docs, cards, notes] = await Promise.all([
    sb.from('chapter_marks').select('*').eq('student_id', st.id).then(must), sb.from('grades').select('*, grade_items(name,outline_seq,max_points)').eq('student_id', st.id).then(must),
    sb.from('lessons').select('*').eq('student_id', st.id).order('starts_at').then(must), sb.from('payments').select('*').eq('student_id', st.id).order('created_at').then(must),
    sb.from('charges').select('*').eq('student_id', st.id).order('created_at').then(must), sb.from('student_documents').select('*').eq('student_id', st.id).order('uploaded_at').then(must),
    sb.from('green_cards').select('*').eq('student_id', st.id).order('issued_at').then(must), sb.from('lesson_notes').select('*').eq('student_id', st.id).order('created_at').then(must) ]);
  const prog = (await progressMap())[st.id] || {};
  const row = (k, v) => `<tr><th>${k}</th><td>${esc(v ?? '')}</td></tr>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(sname(st))} — student record</title><style>body{font:13px Arial,sans-serif;margin:28px;color:#111}h1{font-size:20px;margin:0}h2{font-size:15px;margin:22px 0 6px;border-bottom:1px solid #999}
    table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccc;padding:4px 6px;text-align:left;vertical-align:top}th{background:#f3f3f3;width:180px}.l th{width:auto}.m{color:#555}</style></head><body>
    <h1>${esc(S.settings.school_name||'')} — Student record</h1><div class="m">${esc(sname(st))} · exported ${new Date().toLocaleString('en-US',{timeZone:TZ})} · kept per NH Saf-C 3114.05</div>
    <h2>Student</h2><table>${row('Name', [st.first_name, st.middle_name, st.last_name].filter(Boolean).join(' '))}${row('Date of birth', st.dob)}${row('Address', [st.address, st.city, st.state, st.zip].filter(Boolean).join(', '))}
      ${row('School', st.high_school)}${row('Cell / email', [st.phone, st.email].filter(Boolean).join(' · '))}${row('Parent / guardian', [st.parent_name, st.parent_phone, st.parent_email].filter(Boolean).join(' · '))}
      ${row('Class', st.classes?.code)}${row('Program', st.kind === 'private' ? 'Private drives' : 'Driver education')}${row('Who pays', st.payer === 'student' ? 'Student' : 'Parent / guardian')}
      ${row('Status', st.status + (st.locked_at ? ` — graduated ${fmtD(st.locked_at)}, record locked` : ''))}${row('Onboarded', st.onboarded_at ? fmtDT(st.onboarded_at) : '')}</table>
    <h2>Hours</h2><table>${row('Classroom', hrs(prog.classroom_min))}${row('Behind the wheel', hrs(prog.btw_min))}${row('Observation', hrs(prog.obs_min))}</table>
    <h2>Certificates (DSMV 210)</h2>${cards.length ? `<table class="l"><tr><th>Number</th><th>Status</th><th>Issued</th><th>Void reason</th></tr>${cards.map(c => `<tr><td>${esc(c.cert_no)}</td><td>${c.status}</td><td>${fmtD(c.issued_at)}</td><td>${esc(c.void_reason||'')}</td></tr>`).join('')}</table>` : '<p class="m">None</p>'}
    <h2>Classroom attendance (by chapter)</h2><table class="l"><tr><th>Chapter</th><th>Status</th><th>Make-up essay</th></tr>${outlineFor(st.class_id).map(o => { const m = marks.find(x => x.outline_seq === o.seq);
      return `<tr><td>${esc(o.label)}</td><td>${m ? m.status : '—'}</td><td>${m && m.status === 'absent' ? (m.essay_received ? 'Received' : 'Not received') : ''}</td></tr>`; }).join('')}</table>
    <h2>Test scores</h2>${grades.length ? `<table class="l"><tr><th>Test</th><th>Wrong</th><th>Score</th></tr>${grades.sort((a, b) => (a.grade_items?.outline_seq||0) - (b.grade_items?.outline_seq||0)).map(g => `<tr><td>${esc(g.grade_items?.name)}</td><td>${g.wrong ?? ''}</td><td>${g.points ?? ''} / ${g.grade_items?.max_points ?? ''}</td></tr>`).join('')}</table>` : '<p class="m">None</p>'}
    <h2>Drive log</h2>${lessons.length ? `<table class="l"><tr><th>Date</th><th>Time</th><th>Instructor</th><th>Status</th><th>Lesson / route</th><th>Rating</th></tr>${lessons.map(l => `<tr><td>${fmtD(l.starts_at)}</td><td>${fmtT(l.starts_at)}–${fmtT(l.ends_at)}</td><td>${esc(l.instructor_id ? staffName(l.instructor_id) : (l.instructor_name||''))}</td><td>${l.status}</td><td>${esc([l.hour_no, l.route].filter(Boolean).join(' · '))}</td><td>${esc(l.rating||'')}</td></tr>`).join('')}</table>` : '<p class="m">None</p>'}
    ${notes.length ? `<h2>Instructor notes</h2><table class="l">${notes.map(n => `<tr><td style="width:110px">${fmtD(n.created_at)}</td><td>${esc(n.body)}</td></tr>`).join('')}</table>` : ''}
    <h2>Charges &amp; payments</h2><table class="l"><tr><th>Date</th><th>Item</th><th>Amount</th></tr>${charges.map(c => `<tr><td>${fmtD(c.created_at)}</td><td>${esc(c.description || c.kind)}${c.status === 'waived' ? ' (waived)' : ''}</td><td>${money(c.amount)}</td></tr>`).join('')}
      ${pays.map(p => `<tr><td>${fmtD(p.created_at)}</td><td>Payment — ${p.method}${p.reference ? ' · ' + esc(p.reference) : ''}</td><td>− ${money(p.amount)}</td></tr>`).join('')}</table>
    <h2>Documents on file</h2>${docs.length ? `<table class="l">${docs.map(d => `<tr><td>${esc(d.label || d.doc_key)}</td><td>${fmtDT(d.uploaded_at)}</td><td>documents/${esc(d.file_path.split('/').pop())}</td></tr>`).join('')}</table>` : '<p class="m">None</p>'}
    </body></html>`;
  return { html, docs };
}
const safeName = (x) => String(x || '').replace(/[^\w.\- ]+/g, '').trim().replace(/\s+/g, '_') || 'file';
async function addStudentToZip(folder, st) {
  const { html, docs } = await studentPacket(st);
  folder.file('student-record.html', html);
  const d = folder.folder('documents');
  for (const doc of docs) { try { const { data, error } = await sb.storage.from('student-docs').download(doc.file_path); if (!error) d.file(doc.file_path.split('/').pop(), data); } catch (e) {} }
}
async function downloadZip(zip, name, scope, ref) {
  const blob = await zip.generateAsync({ type:'blob' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  try { await sb.from('records_exports').insert({ scope, ref_id: ref }); } catch (e) {}
}
PAGES.records = async (classId) => {
  const pg = shell('Records');
  if (!isMgr()) { pg.innerHTML = '<div class="empty">Admin only.</div>'; return; }
  await loadScript('vendor/jszip.min.js'); await loadOutline();
  const yrs = S.settings.records_retention_years || 5;
  if (!classId) {
    const cls = must(await sb.from('classes').select('id,code,start_date,end_date,status,locations(name),students(count)').order('start_date', { ascending:false }));
    const priv = must(await sb.from('students').select('id', { count:'exact', head:false }).is('class_id', null));
    const byYear = {}; cls.forEach(c => { const y = (c.start_date || '').slice(0, 4) || 'No date'; (byYear[y] = byYear[y] || []).push(c); });
    pg.innerHTML = `<div class="note"><div><b>Every student and class file, kept ${yrs} years (NH Saf-C 3114.05).</b><div class="small">Records can't be deleted, and a graduated student's record is read-only. Download a compliance packet for a student or a whole class if the state asks — it's a zip with the full record and every document photo.</div></div></div>
      <div class="row mb"><input class="i" id="rq" placeholder="Find a student by name…" style="max-width:320px"><span class="sp"></span><a class="btn" href="#/records/private">Private-drive students (${priv.length})</a></div><div id="rres"></div>
      ${Object.keys(byYear).sort().reverse().map(y => `<div class="card mb"><div class="hd"><h3>${esc(y)}</h3><span class="badge">${byYear[y].length} classes</span></div><div class="bd np tree">${byYear[y].map(c => `<a href="#/records/${c.id}">
        <b>${esc(c.code)}</b> <span class="muted small">· ${esc(c.locations?.name || '')} · ${fmtDs(c.start_date)} – ${fmtDs(c.end_date)} · ${c.students?.[0]?.count || 0} students</span></a>`).join('')}</div></div>`).join('') || '<div class="empty">No classes yet.</div>'}`;
    const rq = pg.querySelector('#rq'); let t;
    rq.oninput = () => { clearTimeout(t); t = setTimeout(async () => { const q = rq.value.trim(); const box = pg.querySelector('#rres'); if (q.length < 2) { box.innerHTML = ''; return; }
      const r = must(await sb.from('students').select('id,first_name,last_name,class_id,classes(code)').or(`first_name.ilike.%${q}%,last_name.ilike.%${q}%`).limit(20));
      box.innerHTML = `<div class="card mb"><div class="bd np tree">${r.map(x => `<a href="#/records/${x.class_id || 'private'}?s=${x.id}">${esc(sname(x))} <span class="muted small">· ${esc(x.classes?.code || 'Private')}</span></a>`).join('') || '<div class="empty">No match.</div>'}</div></div>`; }, 250); };
    return;
  }
  const isPriv = classId === 'private';
  const c = isPriv ? { code:'Private drives' } : must(await sb.from('classes').select('*, locations(name)').eq('id', classId).single());
  let q = sb.from('students').select('*, classes(code)').order('last_name'); q = isPriv ? q.is('class_id', null) : q.eq('class_id', classId);
  const studs = must(await q);
  const ids = studs.map(x => x.id);
  const [docs, cdocs] = await Promise.all([ ids.length ? sb.from('student_documents').select('student_id').in('student_id', ids).then(must) : [],
    isPriv ? [] : sb.from('class_documents').select('*').eq('class_id', classId).then(must) ]);
  const focus = new URLSearchParams(location.hash.split('?')[1] || '').get('s');
  pg.innerHTML = `<div class="row mb"><a class="btn g sm" href="#/records">← All classes</a><b>${esc(c.code)}</b>${c.locations ? `<span class="muted">· ${esc(c.locations.name)} · ${fmtDs(c.start_date)} – ${fmtDs(c.end_date)}</span>` : ''}<span class="sp"></span>
      <button class="btn p" id="cz">${ic('archive')}Download class packet</button></div>
    <div class="card mb"><div class="hd"><h3>Students</h3><span class="badge">${studs.length}</span></div><div class="bd np tw">${studs.length ? `<table class="t stack tbl"><thead><tr><th>Student</th><th>Status</th><th>Documents</th><th></th></tr></thead><tbody>${studs.map(x => `<tr class="${x.id === focus ? 'ac-blue' : ''}">
      <td class="b"><a href="#/student/${x.id}">${esc(sname(x))}</a></td><td>${x.locked_at ? `<span class="st">${ic('lock')} Graduated ${fmtDs(x.locked_at)}</span>` : esc(x.status)}</td>
      <td>${docs.filter(d => d.student_id === x.id).length}</td><td class="c-act"><button class="btn sm" data-sz="${x.id}">${ic('archive')}Student packet</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">No students.</div>'}</div></div>
    ${cdocs.length ? `<div class="card"><div class="hd"><h3>Classroom documents</h3></div><div class="bd np tree">${cdocs.map(d => `<a href="javascript:void 0" data-cd="${esc(d.file_path)}">${ic('file')} ${esc(d.title)} <span class="muted small">· ${fmtDs(d.uploaded_at)}${d.archived_at ? ' · archived' : ''}</span></a>`).join('')}</div></div>` : ''}`;
  pg.querySelectorAll('[data-cd]').forEach(a => a.onclick = async () => { try { window.open(await fileUrl('class-docs', a.dataset.cd), '_blank'); } catch (e) { toast(friendly(e), true); } });
  pg.querySelectorAll('[data-sz]').forEach(b => b.onclick = async () => { const x = studs.find(y => y.id === b.dataset.sz); b.disabled = true; b.textContent = 'Preparing…';
    try { const zip = new JSZip(); await addStudentToZip(zip, x); await downloadZip(zip, `${safeName(x.last_name)}_${safeName(x.first_name)}_record.zip`, 'student', x.id); } catch (e) { toast(friendly(e), true); }
    b.disabled = false; b.innerHTML = `${ic('archive')}Student packet`; });
  pg.querySelector('#cz').onclick = async (e) => { const b = e.currentTarget; b.disabled = true;
    try { const zip = new JSZip(); let i = 0;
      for (const x of studs) { i++; b.textContent = `Preparing ${i} of ${studs.length}…`; await addStudentToZip(zip.folder(`${safeName(x.last_name)}_${safeName(x.first_name)}`), x); }
      if (cdocs.length) { const f = zip.folder('classroom-documents'); for (const d of cdocs) { try { const { data } = await sb.storage.from('class-docs').download(d.file_path); if (data) f.file(safeName(d.title) + '_' + d.file_path.split('/').pop(), data); } catch (er) {} } }
      zip.file('roster.csv', ['Last,First,DOB,Status'].concat(studs.map(x => [x.last_name, x.first_name, x.dob || '', x.status].map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))).join('\n'));
      await downloadZip(zip, `${safeName(c.code)}_class_records.zip`, 'class', isPriv ? null : classId); toast('Class packet downloaded');
    } catch (er) { toast(friendly(er), true); }
    b.disabled = false; b.innerHTML = `${ic('archive')}Download class packet`; };
};

/* ---------- payments (Admin + Teachers) ---------- */
PAGES.payments = async () => {
  const pg = shell('Payments');
  const showAll = !teacherView() || location.hash.includes('all=1');
  const [studs, ps, forf, recent] = await Promise.all([
    sb.from('students').select('id,first_name,last_name,payer,parent_name,parent_phone,phone,class_id,status,classes(code,instructor_id,instructor_ids)').neq('status','withdrawn').then(must),
    sb.rpc('payment_status').then(must), sb.rpc('forfeits_due').then(must),
    sb.from('payments').select('*, students(first_name,last_name)').order('created_at', { ascending:false }).limit(25).then(must) ]);
  const mine = (st) => !st.classes || st.classes.instructor_id === S.profile.id || (st.classes.instructor_ids||[]).includes(S.profile.id);
  const pm = Object.fromEntries(ps.map(x => [x.student_id, x])), fm = Object.fromEntries(forf.map(x => [x.student_id, x.amount]));
  const owing = studs.filter(st => (showAll || mine(st)) && pm[st.id] && pm[st.id].charged - pm[st.id].paid > 0.004)
    .map(st => ({ ...st, due: pm[st.id].charged - pm[st.id].paid, forf: fm[st.id] || 0 })).sort((a, b) => b.forf - a.forf || b.due - a.due);
  const total = owing.reduce((t, x) => t + x.due, 0);
  const meth = { square:'Card (Square)', cash:'Cash', venmo:'Venmo', check:'Check', other:'Other' };
  pg.innerHTML = `${teacherView() ? `<div class="seg mb"><a href="#/payments" class="${showAll?'':'on'}">My classes</a><a href="#/payments?all=1" class="${showAll?'on':''}">Everyone</a></div>` : ''}
    <div class="grid g3 stats mb"><div class="card stat"><div class="l">Students owing</div><div class="v">${owing.length}</div></div>
      <div class="card stat"><div class="l">Total outstanding</div><div class="v">${money(total)}</div></div>
      <div class="card stat"><div class="l">Forfeit fees unpaid</div><div class="v">${owing.filter(x => x.forf > 0).length}</div></div></div>
    <div class="card mb"><div class="hd"><h3>Balances due</h3><span class="sp"></span><span class="small muted">Card payments are recorded automatically by Square</span></div><div class="bd np tw">${owing.length ? `<table class="t stack tbl"><thead><tr><th>Student</th><th>Class</th><th>Who pays</th><th>Due</th><th></th></tr></thead><tbody>${owing.map(x => `<tr class="${x.forf?'ac-red':''}">
      <td class="b"><a href="#/student/${x.id}/billing">${esc(sname(x))}</a>${x.forf ? `<div class="sub red">Forfeit ${money(x.forf)} — drives blocked</div>` : ''}</td><td>${esc(x.classes?.code || 'Private')}</td>
      <td class="small">${x.payer === 'student' ? 'Student' : esc(x.parent_name || 'Parent')}</td><td><b>${money(x.due)}</b></td>
      <td class="c-act"><button class="btn sm p" data-rp="${x.id}">Record cash / Venmo</button><span style="display:inline-flex;flex-direction:column;align-items:center;vertical-align:top"><button class="btn sm" data-pl="${x.id}">Text pay link</button><span class="small muted" style="font-size:11px;margin-top:2px">(Send to Parent)</span></span></td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nobody owes anything right now.</div>'}</div></div>
    <div class="card"><div class="hd"><h3>Recent payments</h3></div><div class="bd np tw">${recent.length ? `<table class="t stack tbl"><thead><tr><th>Date</th><th>Student</th><th>Method</th><th>Amount</th><th>Recorded by</th></tr></thead><tbody>${recent.map(r => `<tr>
      <td>${fmtDs(r.created_at)}</td><td>${esc(sname(r.students))}</td><td>${meth[r.method] || r.method}${r.reference ? `<div class="sub">${esc(r.reference)}</div>` : ''}</td><td>${money(r.amount)}${Number(r.fee) ? `<div class="sub">+ ${money(r.fee)} card fee</div>` : ''}</td><td class="small">${r.method === 'square' && !r.recorded_by ? 'Square' : esc(staffName(r.recorded_by))}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No payments yet.</div>'}</div></div>`;
  pg.querySelectorAll('[data-rp]').forEach(b => b.onclick = () => { const x = owing.find(o => o.id === b.dataset.rp); recordPayment(x.id, sname(x)); });
  pg.querySelectorAll('[data-pl]').forEach(b => b.onclick = async () => { const x = owing.find(o => o.id === b.dataset.pl);
    try { must(await sb.rpc('send_pay_link', { p_student: x.id })); toast(`Pay link texted to ${x.parent_name || 'the parent'}`); } catch (e) { toast(friendly(e), true); } });
};
PAGES.paid = async () => { if (S.profile) { toast('Thank you — your payment is being confirmed by Square'); location.hash = isMgr() ? '#/payments' : isStaff() ? '#/today' : '#/billing'; } };

PAGES.billing = async () => {
  const pg = portalShell('Payments'); const s = S.curStudent; if (!s) return noStudent(pg);
  const [ch, pm] = await Promise.all([ sb.from('charges').select('*').eq('student_id', s.id).order('created_at', { ascending:false }).then(must), sb.from('payments').select('*').eq('student_id', s.id).order('created_at', { ascending:false }).then(must) ]);
  const due = ch.filter(c=>c.status!=='waived').reduce((a,c)=>a+Number(c.amount),0) - pm.reduce((a,x)=>a+Number(x.amount),0);
  let miss = []; try { miss = (must(await sb.rpc('my_missing_docs')).find(x => x.student_id === s.id) || {}).missing || []; } catch (e) {}
  pg.innerHTML = `${s.kind==='driver_ed' ? `<div class="mb"><div class="small muted mb">${esc(s.first_name)}'s paperwork</div>${docBubble(miss, true)}</div>` : ''}${canPay() && due > 0 ? `<div class="card mb"><div class="bd">${payBox(due)}</div></div>` : `<div class="card mb"><div class="bd row"><div><div class="small muted">Balance due</div><div style="font-size:28px;font-weight:700;color:${due>0?'var(--red)':'var(--green)'}">${money(Math.max(due,0))}</div></div><span class="sp"></span>${due<=0?'<span class="badge green">Paid in full</span>':'<span class="small muted">A parent can pay from their login.</span>'}</div></div>`}
    <div class="grid g2"><div class="card"><div class="hd"><h3>Charges</h3></div><div class="bd np">${ch.length?`<table class="t">${ch.map(c=>`<tr><td>${esc(c.description||c.kind)}<div class="small muted">${fmtD(c.created_at)}</div></td><td>${c.status==='waived'?`<s>${money(c.amount)}</s> <span class="badge">Waived</span>`:money(c.amount)}</td></tr>`).join('')}</table>`:'<div class="empty">No charges.</div>'}</div></div>
    <div class="card"><div class="hd"><h3>Payments</h3></div><div class="bd np">${pm.length?`<table class="t">${pm.map(x=>`<tr><td>${money(x.amount)}${Number(x.fee)?`<div class="small muted">+ ${money(x.fee)} card fee</div>`:''}</td><td><span class="badge">${esc(x.method)}</span></td><td class="small muted">${fmtD(x.created_at)}</td></tr>`).join('')}</table>`:'<div class="empty">No payments yet.</div>'}</div></div></div>`;
  bindPayBox(pg, due, s.id);
};

function stackify(root) { root.querySelectorAll('table.t.stack:not([data-st])').forEach(t => { t.dataset.st = 1; const hs = [...t.querySelectorAll('thead th')].map(th => th.childNodes[0]?.textContent?.trim() || '');
  t.querySelectorAll('tbody tr').forEach(tr => [...tr.children].forEach((td, i) => { if (hs[i]) td.dataset.label = hs[i]; })); }); }
new MutationObserver(() => stackify(document)).observe(document.body, { childList:true, subtree:true });
start();
})();
