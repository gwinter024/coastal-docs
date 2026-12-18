/* Coastal Docs: Jobs saved in a shared Dropbox folder (Dropbox sign-in with OAuth PKCE, no server).
   Each person signs in with their own Dropbox. Gerard owns /Claude/Coastal and shares it; for a teammate
   the shared folder shows up in their Dropbox as "Coastal", which the app finds (and mounts) by itself. */
{
const $ = i => document.getElementById(i);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch (e) { return d } };
const save = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)) } catch (e) { } };

// Dropbox app key (public, safe to ship in the page with PKCE). Paste it here once Gerard registers the app,
// or set it on a device under Jobs > Dropbox setup.
const APP_KEY = 'g7mhye60jzuyaan';
const OWNER_PATH = '/Claude/Coastal', SHARED_NAME = 'coastal';
const key = () => load('cd_dbx_key', '') || APP_KEY;
const redirect = () => location.origin + location.pathname;
const inFrame = (() => { try { return self !== top } catch (e) { return true } })();
let tok = load('cd_dbx', null); // {refresh, access, exp, name, root}
let jobsCache = null;

/* ---------- sign-in (PKCE) ---------- */
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function signIn() {
  if (!key()) throw new Error('The Dropbox app key is not set yet. Open "Dropbox setup" below and paste it.');
  const ver = b64u(crypto.getRandomValues(new Uint8Array(48)));
  const ch = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ver)));
  const st = b64u(crypto.getRandomValues(new Uint8Array(12)));
  save('cd_dbx_pkce', { ver, st, k: key() });
  location.href = 'https://www.dropbox.com/oauth2/authorize?' + new URLSearchParams({
    client_id: key(), response_type: 'code', code_challenge: ch, code_challenge_method: 'S256',
    redirect_uri: redirect(), token_access_type: 'offline', state: st
  });
}
async function tokenCall(body) {
  const r = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', body: new URLSearchParams(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error_description || j.error || 'Dropbox sign-in failed (' + r.status + ')');
  return j;
}
async function finishSignIn() {
  const q = new URLSearchParams(location.search);
  if (!q.has('code') && !q.has('error')) return false;
  const p = load('cd_dbx_pkce', null); save('cd_dbx_pkce', null);
  history.replaceState(null, '', location.pathname + '#jobs');
  if (q.has('error')) { jobsMsg(q.get('error') === 'access_denied' ? 'Dropbox sign-in was cancelled.' : 'Dropbox sign-in failed: ' + (q.get('error_description') || q.get('error')), true); return true; }
  if (!p || p.st !== q.get('state')) { jobsMsg('Dropbox sign-in could not be finished on this screen. Tap "Sign in with Dropbox" again.', true); return true; }
  try {
    const j = await tokenCall({ code: q.get('code'), grant_type: 'authorization_code', code_verifier: p.ver, client_id: p.k, redirect_uri: redirect() });
    tok = { refresh: j.refresh_token, access: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000, k: p.k };
    save('cd_dbx', tok);
    const me = await api('users/get_current_account', null); tok.name = me.name && me.name.display_name; save('cd_dbx', tok);
  } catch (e) { jobsMsg(e.message, true); }
  return true;
}
async function access() {
  if (!tok) throw new Error('Not signed in to Dropbox.');
  if (tok.access && Date.now() < tok.exp) return tok.access;
  const j = await tokenCall({ grant_type: 'refresh_token', refresh_token: tok.refresh, client_id: tok.k || key() });
  tok.access = j.access_token; tok.exp = Date.now() + (j.expires_in - 60) * 1000; save('cd_dbx', tok);
  return tok.access;
}
function signOut() {
  if (tok && tok.access) fetch('https://api.dropboxapi.com/2/auth/token/revoke', { method: 'POST', headers: { Authorization: 'Bearer ' + tok.access } }).catch(() => { });
  tok = null; jobsCache = null; save('cd_dbx', null); render();
}

/* ---------- API ---------- */
// Dropbox-API-Arg must be plain ASCII
const argHdr = o => JSON.stringify(o).replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
async function api(ep, body, retry) {
  const r = await fetch('https://api.dropboxapi.com/2/' + ep, { method: 'POST', headers: { Authorization: 'Bearer ' + await access(), ...(body === null ? {} : { 'Content-Type': 'application/json' }) }, body: body === null ? undefined : JSON.stringify(body) });
  if (r.status === 401 && !retry) { tok.exp = 0; return api(ep, body, true); }
  if (r.status === 429 && (retry || 0) < 3) { await new Promise(ok => setTimeout(ok, 1500 * ((retry || 0) + 1))); return api(ep, body, (retry || 0) + 1); }
  const t = await r.text(); let j; try { j = JSON.parse(t) } catch (e) { j = { error_summary: t } }
  if (!r.ok) { const e = new Error(j.error_summary || ('Dropbox error ' + r.status)); e.dbx = j; e.status = r.status; throw e; }
  return j;
}
async function upload(path, blob, retry) {
  const r = await fetch('https://content.dropboxapi.com/2/files/upload', { method: 'POST', headers: { Authorization: 'Bearer ' + await access(), 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': argHdr({ path, mode: 'overwrite', autorename: false, mute: true }) }, body: blob });
  if (r.status === 401 && !retry) { tok.exp = 0; return upload(path, blob, 1); }
  if (r.status === 429 && (retry || 0) < 4) { await new Promise(ok => setTimeout(ok, 2000 * ((retry || 0) + 1))); return upload(path, blob, (retry || 0) + 1); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error_summary || ('Upload failed (' + r.status + ')'));
  return j;
}
// Where the Coastal folder is in THIS person's Dropbox
async function root() {
  if (tok.root) return tok.root;
  const set = load('cd_dbx_path', '');
  if (set) return (tok.root = set);
  let shared = [];
  try { let j = await api('sharing/list_folders', { limit: 200 }); shared = j.entries; while (j.cursor) { j = await api('sharing/list_folders/continue', { cursor: j.cursor }); shared = shared.concat(j.entries); } } catch (e) { }
  const sf = shared.find(f => f.path_lower === OWNER_PATH.toLowerCase()) || shared.find(f => (f.name || '').toLowerCase() === SHARED_NAME);
  if (sf) {
    if (!sf.path_lower) { const m = await api('sharing/mount_folder', { shared_folder_id: sf.shared_folder_id }); sf.path_lower = m.path_lower; sf.path_display = m.path_display; }
    tok.root = sf.path_display || sf.path_lower;
  } else {
    try { const m = await api('files/get_metadata', { path: OWNER_PATH }); tok.root = m.path_display; }
    catch (e) { throw new Error('The shared Coastal folder was not found in this Dropbox. Ask Gerard to share it with the email you use for Dropbox, accept the invite, then tap Refresh.'); }
  }
  save('cd_dbx', tok); return tok.root;
}
const webUrl = (dir, file) => 'https://www.dropbox.com/home' + dir.split('/').map(encodeURIComponent).join('/') + (file ? '?preview=' + encodeURIComponent(file) : '');
const clean = s => String(s || '').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 90);
// "Harrison HS Fitness Center, Harrison, NY" -> "Harrison HS Fitness Center"
function jobName(project) {
  const pr = String(project || '').split(/,\s*/).filter(Boolean);
  return clean(pr.length > 2 ? pr.slice(0, -2).join(', ') : pr[0] || '') || 'Untitled job';
}

/* ---------- save a job ---------- */
// files: [{name, blob}] ; inputs come first (letter, plans), then generated files
async function saveJob(job, files, onProg) {
  const dir = (await root()) + '/' + clean(job);
  const done = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i]; if (!f || !f.blob) continue;
    onProg && onProg(i, files.length, f.name);
    const r = await upload(dir + '/' + clean(f.name.replace(/\.(\w+)$/, '')) + (f.name.match(/\.\w+$/) || [''])[0], f.blob);
    done.push(r);
  }
  jobsCache = null;
  return { dir, done };
}
const auto = () => load('cd_dbx_auto', true);
// Adds the "Save to Dropbox" row under a set of outputs. getFiles() returns [{name, blob}].
function offer(box, job, getFiles) {
  if (!box) return;
  let el = box.querySelector('.dbx'); if (!el) { el = document.createElement('div'); el.className = 'dbx'; box.appendChild(el); }
  if (!tok) {
    el.innerHTML = `<p class="msg">${key() && !inFrame ? 'To keep this job in the shared Dropbox folder, sign in on the <a href="#jobs" class="dbx-go">Jobs</a> tab first (your files here stay until you leave the page, so save them first).' : 'Jobs are saved to Dropbox from the team app. See the <a href="#jobs" class="dbx-go">Jobs</a> tab.'}</p>`;
    return;
  }
  el.innerHTML = `<label class="f">Save to Dropbox job folder<input class="dbx-job" value="${esc(job)}"></label><button type="button" class="dbx-save">Save to Dropbox</button><p class="msg dbx-msg"></p>`;
  const go = async () => {
    const b = el.querySelector('.dbx-save'), m = el.querySelector('.dbx-msg'); b.disabled = true; m.className = 'msg dbx-msg';
    try {
      const files = getFiles();
      const r = await saveJob(el.querySelector('.dbx-job').value || job, files, (i, n, name) => { m.textContent = `Saving ${i + 1} of ${n} to Dropbox: ${name}`; });
      m.innerHTML = `Saved ${r.done.length} file${r.done.length > 1 ? 's' : ''} to <a href="${esc(webUrl(r.dir))}" target="_blank" rel="noopener">${esc(r.dir.replace(/^.*\/(?=[^/]+\/[^/]+$)/, ''))}</a> in Dropbox.`;
      b.textContent = 'Save to Dropbox again';
    } catch (e) { m.className = 'msg dbx-msg err'; m.textContent = 'Could not save to Dropbox: ' + e.message; }
    finally { b.disabled = false; }
  };
  el.querySelector('.dbx-save').addEventListener('click', go);
  if (auto()) go();
}
document.addEventListener('click', e => { if (e.target.closest('.dbx-go')) { e.preventDefault(); show(true); } });

/* ---------- Jobs tab ---------- */
function jobsMsg(t, err) { const m = $('j-msg'); if (m) { m.className = 'msg' + (err ? ' err' : ''); m.textContent = t || ''; } }
function show(on) {
  document.body.classList.toggle('v-job', on);
  $('tab-job').setAttribute('aria-selected', on);
  if (on) {
    document.body.classList.remove('v-asm', 'v-drw');
    ['tab-asm', 'tab-docs', 'tab-drw'].forEach(id => $(id) && $(id).setAttribute('aria-selected', false));
    if (location.hash !== '#jobs') history.replaceState(null, '', '#jobs');
    scrollTo(0, 0); render();
  } else if (location.hash === '#jobs') history.replaceState(null, '', location.pathname + location.search);
}
$('tab-job').addEventListener('click', () => show(true));
addEventListener('hashchange', () => show(location.hash === '#jobs'));
['tab-asm', 'tab-docs', 'tab-drw', 'brand', 'h-find'].forEach(id => $(id) && $(id).addEventListener('click', () => show(false)));

const when = s => { const d = new Date(s); return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };
const size = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
async function listJobs() {
  const r = await root();
  let j = await api('files/list_folder', { path: r, recursive: true, limit: 2000 }), ents = j.entries;
  while (j.has_more) { j = await api('files/list_folder/continue', { cursor: j.cursor }); ents = ents.concat(j.entries); }
  const base = r.toLowerCase() + '/', jobs = new Map();
  for (const e of ents) {
    if (!e.path_lower.startsWith(base)) continue;
    const rest = e.path_display.slice(base.length), top = rest.split('/')[0];
    if (!jobs.has(top.toLowerCase())) jobs.set(top.toLowerCase(), { name: top, dir: r + '/' + top, files: [], t: '' });
    const jb = jobs.get(top.toLowerCase());
    if (e['.tag'] === 'folder' && rest === top) { jb.name = top; jb.dir = e.path_display; }
    if (e['.tag'] === 'file') { if (rest === top) { jobs.delete(top.toLowerCase()); continue; } jb.files.push(e); if (e.server_modified > jb.t) jb.t = e.server_modified; }
  }
  return [...jobs.values()].sort((a, b) => (b.t || '').localeCompare(a.t || '') || a.name.localeCompare(b.name));
}
async function render(force) {
  const box = $('j-list'), acct = $('j-acct');
  $('j-key').value = load('cd_dbx_key', '') || ''; $('j-path').value = load('cd_dbx_path', '') || ''; $('j-auto').checked = auto();
  $('j-q').closest('label').hidden = inFrame || !tok;
  if (inFrame) { acct.innerHTML = `<p class="msg">Dropbox sign-in works in the team app, not inside this preview. Open <a href="https://gwinter024.github.io/coastal-docs/#jobs" target="_blank" rel="noopener">gwinter024.github.io/coastal-docs</a> on your phone or laptop.</p>`; box.innerHTML = ''; return; }
  if (!tok) {
    acct.innerHTML = `<button type="button" class="big" id="j-in">Sign in with Dropbox</button><p class="msg">Each person signs in with their own Dropbox. Jobs are kept in the shared <b>Coastal</b> folder that Gerard shares with the team.</p>`;
    $('j-in').addEventListener('click', () => signIn().catch(e => jobsMsg(e.message, true)));
    box.innerHTML = ''; return;
  }
  acct.innerHTML = `<div class="j-top"><span>Signed in${tok.name ? ' as <b>' + esc(tok.name) + '</b>' : ''}${tok.root ? ' · <a href="' + esc(webUrl(tok.root)) + '" target="_blank" rel="noopener">' + esc(tok.root) + '</a>' : ''}</span><span><button type="button" class="lnk" id="j-ref">Refresh</button> <button type="button" class="lnk" id="j-out">Sign out</button></span></div>`;
  $('j-ref').addEventListener('click', () => render(true)); $('j-out').addEventListener('click', signOut);
  if (force) jobsCache = null;
  if (!jobsCache) { box.innerHTML = '<p class="msg">Loading jobs from Dropbox…</p>'; try { jobsCache = await listJobs(); jobsMsg(''); render(); return; } catch (e) { box.innerHTML = ''; jobsMsg(e.message, true); return; } }
  const q = $('j-q').value.trim().toLowerCase();
  const list = jobsCache.filter(j => !q || j.name.toLowerCase().includes(q) || j.files.some(f => f.name.toLowerCase().includes(q)));
  box.innerHTML = !jobsCache.length ? '<p class="msg">No jobs yet. Make a spec, submittal or shop drawings and they are saved here.</p>'
    : !list.length ? '<p class="msg">No job matches that search.</p>'
    : list.map(j => `<details class="job"><summary><b>${esc(j.name)}</b><small>${j.files.length} file${j.files.length !== 1 ? 's' : ''}${j.t ? ' · ' + when(j.t) : ''}</small></summary><ul>${j.files.sort((a, b) => a.name.localeCompare(b.name)).map(f => { const dir = f.path_display.slice(0, f.path_display.lastIndexOf('/')); return `<li><a href="${esc(webUrl(dir, f.name))}" target="_blank" rel="noopener">${esc(f.name)}</a><small>${size(f.size)} · ${when(f.server_modified)}</small></li>`; }).join('')}</ul><a class="lnk j-open" href="${esc(webUrl(j.dir))}" target="_blank" rel="noopener">Open folder in Dropbox</a></details>`).join('');
}
$('j-q').addEventListener('input', () => jobsCache && render());
$('j-auto').addEventListener('change', e => save('cd_dbx_auto', e.target.checked));
$('j-setsave').addEventListener('click', () => {
  const k = $('j-key').value.trim(), p = $('j-path').value.trim().replace(/\/+$/, '');
  if (k !== (load('cd_dbx_key', '') || '')) { save('cd_dbx_key', k || null); if (tok && tok.k !== (k || APP_KEY)) { tok = null; save('cd_dbx', null); } }
  save('cd_dbx_path', p ? (p.startsWith('/') ? p : '/' + p) : null); if (tok) { delete tok.root; save('cd_dbx', tok); }
  jobsCache = null; jobsMsg('Saved.'); render();
});

self.DBXJOB = { offer, saveJob, jobName, signedIn: () => !!tok };
finishSignIn().then(back => { if (back || location.hash === '#jobs') show(true); });
}
