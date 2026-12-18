/* Coastal Docs: "Shop drawings" tab. Letter + tapered layout (+ architect's plan) → to-scale drawing set. Needs asm.js, asm-draw.js, window.CD. */
{
const $ = i => document.getElementById(i);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch (e) { return d } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch (e) { } };
const D = { letter: null, opt: 0, tap: null, t: null, geo: null, plan: null, lay: null, dets: [], outs: [], undo: [] };

/* ---------- view ---------- */
function show(on) {
  document.body.classList.toggle('v-drw', on);
  $('tab-drw').setAttribute('aria-selected', on);
  if (on) { document.body.classList.remove('v-asm'); $('tab-asm').setAttribute('aria-selected', false); $('tab-docs').setAttribute('aria-selected', false); libs(); if (location.hash !== '#drawings') history.replaceState(null, '', '#drawings'); scrollTo(0, 0); requestAnimationFrame(fitView); }
  else if (location.hash === '#drawings') history.replaceState(null, '', location.pathname + location.search);
}
$('tab-drw').addEventListener('click', () => show(true));
['tab-asm', 'tab-docs', 'brand', 'h-find'].forEach(id => $(id) && $(id).addEventListener('click', () => { document.body.classList.remove('v-drw'); $('tab-drw').setAttribute('aria-selected', false); }));
addEventListener('hashchange', () => { if (location.hash === '#drawings') show(true); else { document.body.classList.remove('v-drw'); $('tab-drw').setAttribute('aria-selected', false); } });

let L = null;
function script(src) { return new Promise((ok, no) => { if ([...document.scripts].some(s => s.src.endsWith(src))) { const t = setInterval(() => { if ((src.includes('pdf.min') && self.pdfjsLib) || (src.includes('pdf-lib') && self.PDFLib)) { clearInterval(t); ok(); } }, 50); setTimeout(() => { clearInterval(t); ok(); }, 15000); return; } const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('Could not load ' + src)); document.head.appendChild(s); }); }
function libs() {
  L = L || Promise.all([self.pdfjsLib ? 0 : script('vendor/pdf.min.js'), self.PDFLib ? 0 : script('vendor/pdf-lib.min.js'), fetch('assets.json').then(r => r.ok ? r.json() : {}).catch(() => ({}))])
    .then(([, , assets]) => { self.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js'; return { assets }; }).catch(e => { L = null; throw e; });
  return L;
}
const msg = (id, t, err) => { const m = $(id); m.className = 'msg' + (err ? ' err' : ''); m.textContent = t; };

/* ---------- files ---------- */
function pick(id, fn) {
  const inp = $(id + '-f'), box = $(id);
  box.addEventListener('click', e => { if (!e.target.closest('select')) inp.click(); });
  ['dragenter', 'dragover'].forEach(t => box.addEventListener(t, e => { e.preventDefault(); box.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(t => box.addEventListener(t, e => { e.preventDefault(); box.classList.remove('over'); }));
  box.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) fn(f); });
  inp.addEventListener('change', e => { const f = e.target.files[0]; if (f) fn(f); e.target.value = ''; });
}
const openPdf = async f => { await libs(); const bytes = new Uint8Array(await f.arrayBuffer()); return { bytes, pdf: await pdfjsLib.getDocument({ data: bytes.slice(0) }).promise }; };
const setFile = (id, name, note) => { $(id).classList.add('has'); $(id + '-n').textContent = name; $(id + '-s').textContent = note || ''; };

pick('d-let', async f => {
  try {
    msg('d-msg', 'Reading the letter…');
    const { pdf } = await openPdf(f); const pages = [];
    for (let i = 1; i <= pdf.numPages; i++) { const p = await pdf.getPage(i); const tc = await p.getTextContent(); pages.push(tc.items.map(it => ({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width }))); }
    const Lt = ASM.parseLetter(ASM.toLines(pages)); if (!Lt.options.length) throw new Error('No roof assembly found in this PDF. Is it a Carlisle assembly letter?');
    D.letter = Lt; D.opt = 0;
    const pr = (Lt.project || '').split(/,\s*/); $('d-proj').value = pr.length > 2 ? pr.slice(0, -2).join(', ') : pr[0] || ''; $('d-loc').value = pr.length > 2 ? pr.slice(-2).join(', ') : pr.slice(1).join(', '); if (!$('d-loc').value && Lt.location) $('d-loc').value = Lt.location;
    $('d-yrs').value = Lt.warranty.years || ''; $('d-mph').value = Lt.warranty.mph || '';
    $('d-optw').hidden = Lt.options.length < 2; $('d-opt').innerHTML = Lt.options.map((o, i) => `<option value="${i}">${esc(o.title || 'Option ' + (i + 1))}</option>`).join('');
    setFile('d-let', f.name, `${Lt.options.length} assembl${Lt.options.length > 1 ? 'ies' : 'y'} · ${Lt.date || ''}`);
    useOpt(); msg('d-msg', '');
  } catch (e) { msg('d-msg', 'Could not read the letter: ' + (e.message || e), true); }
});
$('d-opt').addEventListener('change', () => { D.opt = +$('d-opt').value; useOpt(); });
function useOpt() {
  const o = D.letter.options[D.opt]; D.lay = DRAW.layersOf(o);
  const m = D.lay.mem; const att = /mechanically/i.test(D.lay.memText) ? 'Mechanically fastened' : /ballast/i.test(D.lay.memText) ? 'Ballasted' : 'Adhered';
  $('d-sys').value = `${att} ${m.fleece ? 'FleeceBACK ' : ''}${m.fam || ''}`.trim();
  const dk = D.lay.deck || ''; $('d-deck').value = /steel|metal/i.test(dk) ? 'Steel' : /concrete/i.test(dk) ? 'Concrete' : /wood|plywood/i.test(dk) ? 'Wood' : /gypsum/i.test(dk) ? 'Gypsum' : dk.replace(/\.$/, '');
  $('d-lay').innerHTML = D.lay.L.map(l => `<li>${esc(l.t)}</li>`).join('');
  const Z = DRAW.zonesOf(D.lay, D.letter.raw); $('d-perim').placeholder = Z.perimFromLetter ? `${Z.perimW} (from the letter)` : Z.differs ? '8 (letter gives no width)' : 'Only if zones differ';
  $('d-src').value = D.lay.L.some(l => l.k === 'taper') ? 'tapered' : 'deck';
  pickDets(); ready();
}

pick('d-tap', async f => {
  try {
    msg('d-msg', 'Reading the tapered layout…');
    const { pdf } = await openPdf(f); let best = null;
    for (let i = 1; i <= Math.min(pdf.numPages, 12); i++) {
      const p = await pdf.getPage(i); const paths = await DRAW.pagePaths(pdfjsLib, p), words = await DRAW.pageWords(p);
      const t = DRAW.readTapered(paths, words); const sc = t.polys.length * 10 + t.drains.length + (t.ppf ? 50 : 0);
      if (t.polys.length && (!best || sc > best.sc)) best = { sc, t, page: i };
    }
    if (!best) throw new Error('No roof outline found. The app looks for the outline lines of a vector tapered layout (not a scan).');
    D.tap = { name: f.name, page: best.page }; D.t = best.t;
    $('d-ft').value = ''; buildGeo();
    setFile('d-tap', f.name, `page ${best.page} · ${best.t.polys.length} roof area${best.t.polys.length > 1 ? 's' : ''} · ${best.t.drains.length} drains`);
    msg('d-msg', '');
  } catch (e) { msg('d-msg', 'Could not read the tapered layout: ' + (e.message || e), true); }
});
function buildGeo() {
  const t = D.t; let ppf = t.ppf;
  const all = t.polys.flat(), wpt = Math.max(...all.map(p => p[0])) - Math.min(...all.map(p => p[0]));
  const ft = DRAW.parseFt($('d-ft').value) || parseFloat($('d-ft').value);
  if (ft) ppf = wpt / ft;
  if (!ppf) { $('d-scl').innerHTML = '<b class="warn">No dimension found on the layout.</b> Type the roof\'s overall width below.'; ppf = wpt / 100; }
  else $('d-scl').innerHTML = ft ? `Scale set from the width you typed (${esc($('d-ft').value)}).` : `Scale read from the <b>${esc(t.scale[0].txt)}</b> dimension on the layout.`;
  const old = D.geo; D.geo = DRAW.toFeet(t, ppf); if (old) { D.geo.items = old.items.filter(i => !i.auto).concat(D.geo.items); }
  D.geo.drains.forEach(d => d.auto = true);
  D.cut = DRAW.sectionCut(D.geo);
  const sq = Math.round(D.geo.polys.reduce((s, q) => s + Math.abs(DRAW.area(q)), 0));
  $('d-sq').value = sq.toLocaleString('en-US');
  $('d-size').textContent = `${DRAW.fmtFtIn(D.geo.w)} x ${DRAW.fmtFtIn(D.geo.h)}`;
  $('d-ed').hidden = false; fitView(); ready(); if (D.lay) pickDets();
}
$('d-ft').addEventListener('change', () => D.t && buildGeo());

pick('d-pln', async f => {
  try {
    msg('d-msg', 'Opening the plan…');
    const { pdf } = await openPdf(f); D.planPdf = pdf; D.planName = f.name;
    $('d-pgw').hidden = pdf.numPages < 2; $('d-pg').innerHTML = Array.from({ length: pdf.numPages }, (_, i) => `<option>${i + 1}</option>`).join('');
    await planPage(1); setFile('d-pln', f.name, pdf.numPages > 1 ? `${pdf.numPages} pages` : '1 page');
    msg('d-msg', ''); startAlign();
  } catch (e) { msg('d-msg', 'Could not open the plan: ' + (e.message || e), true); }
});
$('d-pg').addEventListener('change', async () => { await planPage(+$('d-pg').value); startAlign(); });
async function planPage(n) {
  const p = await D.planPdf.getPage(n), v0 = p.getViewport({ scale: 1 }), s = Math.min(4, 5000 / Math.max(v0.width, v0.height)), v = p.getViewport({ scale: s });
  const cv = document.createElement('canvas'); cv.width = v.width; cv.height = v.height;
  await p.render({ canvasContext: cv.getContext('2d'), viewport: v }).promise;
  D.plan = { img: cv, w: v.width, h: v.height, m: null, op: 0.45 };
  if (D.geo) { const k = D.geo.w / v.width * 1.6; D.plan.m = [k, 0, 0, k, -D.geo.w * 0.3, -D.geo.h * 0.3]; }
  draw();
}

/* ---------- editor ---------- */
const cv = $('d-cv'), cx = cv.getContext('2d');
const V = { z: 5, px: 0, py: 0 }; // screen = (ft - p) * z
let tool = 'pan', dragStart = null, live = null, align = null;
const toS = p => [(p[0] - V.px) * V.z, (p[1] - V.py) * V.z];
const toF = (x, y) => [x / V.z + V.px, y / V.z + V.py];
function size() { const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1; if (cv.width !== Math.round(r.width * d) || cv.height !== Math.round(r.height * d)) { cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); } cx.setTransform(d, 0, 0, d, 0, 0); return r; }
function fitView() { if (!D.geo) return; const r = size(); if (!r.width) return; V.z = Math.min((r.width - 40) / D.geo.w, (r.height - 40) / D.geo.h); V.px = D.geo.w / 2 - r.width / 2 / V.z; V.py = D.geo.h / 2 - r.height / 2 / V.z; draw(); }
addEventListener('resize', () => draw());
function draw() {
  if (!D.geo) return; const r = size(); cx.clearRect(0, 0, r.width, r.height);
  const g = D.geo;
  if (D.plan && D.plan.m && $('d-showpl').checked) {
    const m = D.plan.m; cx.save(); cx.globalAlpha = D.plan.op; cx.setTransform(...[m[0] * V.z, m[1] * V.z, m[2] * V.z, m[3] * V.z, (m[4] - V.px) * V.z, (m[5] - V.py) * V.z].map((v, i) => v * (devicePixelRatio || 1)));
    cx.drawImage(D.plan.img, 0, 0); cx.restore();
  }
  const line = (a, b, w, c, dash) => { cx.beginPath(); cx.setLineDash(dash || []); cx.lineWidth = w; cx.strokeStyle = c; const A = toS(a), B = toS(b); cx.moveTo(...A); cx.lineTo(...B); cx.stroke(); cx.setLineDash([]); };
  for (const [a, b] of g.lines) line(a, b, 1, '#8a8a8a');
  for (const q of g.polys) { cx.beginPath(); q.forEach((p, i) => cx[i ? 'lineTo' : 'moveTo'](...toS(p))); cx.closePath(); cx.lineWidth = 2.5; cx.strokeStyle = '#111'; cx.stroke(); }
  for (const a of g.arrows) { const T = toS(a.tail), H = toS(a.tip); cx.beginPath(); cx.moveTo(...T); cx.lineTo(...H); cx.lineWidth = 1.2; cx.strokeStyle = '#13708a'; cx.stroke(); const L = Math.hypot(H[0] - T[0], H[1] - T[1]) || 1, u = [(H[0] - T[0]) / L, (H[1] - T[1]) / L]; cx.beginPath(); cx.moveTo(...H); cx.lineTo(H[0] - u[0] * 8 - u[1] * 3.5, H[1] - u[1] * 8 + u[0] * 3.5); cx.lineTo(H[0] - u[0] * 8 + u[1] * 3.5, H[1] - u[1] * 8 - u[0] * 3.5); cx.fillStyle = '#13708a'; cx.fill(); }
  if (D.cut) line(D.cut.from, D.cut.to, 1.5, '#d9534f', [8, 3, 2, 3]);
  for (const d of g.drains) for (const p of (d.pair.length === 2 ? d.pair : [d.at])) { const [x, y] = toS(p); cx.beginPath(); cx.arc(x, y, Math.max(3, 0.4 * V.z), 0, 7); cx.fillStyle = '#fff'; cx.fill(); cx.lineWidth = 1.5; cx.strokeStyle = '#13708a'; cx.stroke(); }
  for (const it of [...g.items, ...(live ? [live] : [])]) drawItem(it);
  if (g.polyAsm && (tool === 'asm' || g.polyAsm.some(n => n > 1))) g.polys.forEach((q, i) => { const c = q.reduce((s, p) => [s[0] + p[0] / q.length, s[1] + p[1] / q.length], [0, 0]); const [x, y] = toS(c); cx.beginPath(); for (let k = 0; k < 6; k++) cx[k ? 'lineTo' : 'moveTo'](x + 13 * Math.cos(k * Math.PI / 3), y + 13 * Math.sin(k * Math.PI / 3)); cx.closePath(); cx.fillStyle = '#fff'; cx.fill(); cx.lineWidth = 2; cx.strokeStyle = '#13708a'; cx.stroke(); cx.fillStyle = '#13708a'; cx.font = 'bold 13px system-ui'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(String(g.polyAsm[i] || 1), x, y); cx.textAlign = 'start'; cx.textBaseline = 'alphabetic'; });
  if (align) { align.pts.forEach((p, i) => { if (!p.roof) return; const [x, y] = toS(p.roof); cx.beginPath(); cx.arc(x, y, 9, 0, 7); cx.lineWidth = 3; cx.strokeStyle = '#e8613c'; cx.stroke(); cx.fillStyle = '#e8613c'; cx.font = 'bold 13px system-ui'; cx.fillText(String(i + 1), x + 11, y - 9); }); }
}
function drawItem(it) {
  const [x, y] = toS([it.x, it.y]), w = (it.w || 0) * V.z, h = (it.h || 0) * V.z;
  cx.lineWidth = 1.5; cx.strokeStyle = '#111'; cx.setLineDash([]);
  if (it.type === 'pad') { cx.fillStyle = 'rgba(232,97,60,.25)'; cx.fillRect(x, y, w, h); cx.strokeRect(x, y, w, h); }
  else if (it.type === 'screen') { cx.setLineDash([8, 5]); cx.lineWidth = 2.5; cx.strokeRect(x, y, w, h); cx.setLineDash([]); }
  else if (it.type === 'curb') { cx.fillStyle = 'rgba(19,112,138,.15)'; cx.fillRect(x, y, w, h); cx.strokeRect(x, y, w, h); }
  else if (it.type === 'pipe') { cx.beginPath(); cx.arc(x, y, Math.max(3, (it.d || 0.5) * V.z / 2), 0, 7); cx.stroke(); }
}
// tools
document.querySelectorAll('#d-tools [data-t]').forEach(b => b.addEventListener('click', () => setTool(b.dataset.t)));
function setTool(t) { tool = t; align = t === 'align' ? align : null; document.querySelectorAll('#d-tools [data-t]').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === t)); $('d-hint').textContent = HINT[t] || ''; draw(); }
const HINT = {
  pan: 'Drag to move around. Pinch or use + / − to zoom.',
  pad: 'Tap to drop a walkway pad, or drag a line to lay a row of pads.',
  screen: 'Drag a box around the equipment to draw a screen.',
  curb: 'Drag a box for a curb or rooftop unit.',
  pipe: 'Tap to add a pipe penetration.',
  drain: 'Tap to add a roof drain.',
  asm: 'Tap a roof area to change which assembly from the letter it gets (1, 2, 3). Areas are hatched and tagged by assembly on sheet 1.',
  erase: 'Tap a pad, screen, curb, pipe or drain to remove it.',
  align: 'Line up the plan: tap a roof corner on the black outline, then tap the same corner on the plan. Do this for two corners far apart.',
};
setTool('pan');
$('d-zi').addEventListener('click', () => zoomAt(1.4)); $('d-zo').addEventListener('click', () => zoomAt(1 / 1.4)); $('d-fit').addEventListener('click', fitView);
$('d-undo').addEventListener('click', () => { const u = D.undo.pop(); if (u) { D.geo.items = u.items; D.geo.drains = u.drains; draw(); } });
$('d-op').addEventListener('input', () => { if (D.plan) { D.plan.op = +$('d-op').value; draw(); } });
$('d-showpl').addEventListener('change', draw);
function zoomAt(f, sx, sy) { const r = cv.getBoundingClientRect(); sx = sx ?? r.width / 2; sy = sy ?? r.height / 2; const p = toF(sx, sy); V.z = Math.min(200, Math.max(0.5, V.z * f)); V.px = p[0] - sx / V.z; V.py = p[1] - sy / V.z; draw(); }
cv.addEventListener('wheel', e => { e.preventDefault(); const r = cv.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
const ptrs = new Map(); let pinch = null;
const snapshot = () => { D.undo.push({ items: D.geo.items.map(x => ({ ...x })), drains: D.geo.drains.map(d => ({ ...d })) }); if (D.undo.length > 60) D.undo.shift(); };
const padSize = () => Math.max(0.5, parseFloat($('d-padsz').value) || 2.5);
cv.addEventListener('pointerdown', e => {
  if (!D.geo) return; cv.setPointerCapture(e.pointerId); const r = cv.getBoundingClientRect(); const sx = e.clientX - r.left, sy = e.clientY - r.top;
  ptrs.set(e.pointerId, [sx, sy]);
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: V.z, c: toF((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) }; dragStart = null; live = null; return; }
  dragStart = { sx, sy, f: toF(sx, sy), px: V.px, py: V.py, moved: false };
});
cv.addEventListener('pointermove', e => {
  if (!ptrs.has(e.pointerId)) return; const r = cv.getBoundingClientRect(); const sx = e.clientX - r.left, sy = e.clientY - r.top; ptrs.set(e.pointerId, [sx, sy]);
  if (pinch && ptrs.size === 2) { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); V.z = Math.min(200, Math.max(0.5, pinch.z * d / pinch.d)); const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; V.px = pinch.c[0] - m[0] / V.z; V.py = pinch.c[1] - m[1] / V.z; draw(); return; }
  if (!dragStart) return; if (Math.hypot(sx - dragStart.sx, sy - dragStart.sy) > 6) dragStart.moved = true;
  const f = toF(sx, sy), a = dragStart.f;
  if (tool === 'pan' || tool === 'align' || tool === 'erase' || tool === 'asm' || tool === 'pipe' || tool === 'drain') { if (dragStart.moved) { V.px = dragStart.px - (sx - dragStart.sx) / V.z; V.py = dragStart.py - (sy - dragStart.sy) / V.z; draw(); } return; }
  if (!dragStart.moved) return;
  if (tool === 'screen' || tool === 'curb') live = { type: tool, x: Math.min(a[0], f[0]), y: Math.min(a[1], f[1]), w: Math.abs(f[0] - a[0]), h: Math.abs(f[1] - a[1]) };
  else if (tool === 'pad') live = null, D.row = rowPads(a, f), draw(), D.row.forEach(drawItem);
  if (tool !== 'pad') draw();
});
function rowPads(a, b) { const s = padSize(), gap = parseFloat($('d-padgap').value) || 0.5, L = Math.hypot(b[0] - a[0], b[1] - a[1]); const n = Math.max(1, Math.floor((L + gap) / (s + gap))); const u = L ? [(b[0] - a[0]) / L, (b[1] - a[1]) / L] : [1, 0]; const out = []; for (let i = 0; i < n; i++) { const c = [a[0] + u[0] * (i * (s + gap) + s / 2), a[1] + u[1] * (i * (s + gap) + s / 2)]; out.push({ type: 'pad', x: c[0] - s / 2, y: c[1] - s / 2, w: s, h: s }); } return out; }
cv.addEventListener('pointerup', e => {
  ptrs.delete(e.pointerId); if (pinch) { if (ptrs.size < 2) pinch = null; return; }
  const ds = dragStart; dragStart = null; if (!ds || !D.geo) return;
  const r = cv.getBoundingClientRect(); const f = toF(e.clientX - r.left, e.clientY - r.top);
  if (tool === 'screen' || tool === 'curb') { if (live && live.w > 0.3 && live.h > 0.3) { snapshot(); D.geo.items.push(live); } live = null; draw(); return; }
  if (tool === 'pad') { snapshot(); if (ds.moved && D.row) D.geo.items.push(...D.row); else { const s = padSize(); D.geo.items.push({ type: 'pad', x: f[0] - s / 2, y: f[1] - s / 2, w: s, h: s }); } D.row = null; draw(); return; }
  if (ds.moved) return;
  if (tool === 'pipe') { snapshot(); D.geo.items.push({ type: 'pipe', x: f[0], y: f[1], d: 0.5 }); draw(); }
  else if (tool === 'drain') { snapshot(); const sc = D.geo.polys.some(q => DRAW.onEdge(f, q, 1.5)); D.geo.drains.push(sc ? { at: f, pair: [f], scupper: true } : { at: f, pair: [[f[0] - 0.8, f[1]], [f[0] + 0.8, f[1]]] }); draw(); pickDets(); }
  else if (tool === 'erase') {
    const tol = 12 / V.z; let hit = -1;
    D.geo.items.forEach((it, i) => { if (it.type === 'pipe' ? Math.hypot(f[0] - it.x, f[1] - it.y) < tol + 0.5 : f[0] > it.x - tol && f[0] < it.x + it.w + tol && f[1] > it.y - tol && f[1] < it.y + it.h + tol) hit = i; });
    if (hit >= 0) { snapshot(); D.geo.items.splice(hit, 1); draw(); return; }
    const di = D.geo.drains.findIndex(d => Math.hypot(f[0] - d.at[0], f[1] - d.at[1]) < tol + 1); if (di >= 0) { snapshot(); D.geo.drains.splice(di, 1); draw(); }
  } else if (tool === 'asm') {
    const hits = D.geo.polys.map((q, i) => [i, q]).filter(([, q]) => DRAW.inPoly(f, q)).sort((a, b) => Math.abs(DRAW.area(a[1])) - Math.abs(DRAW.area(b[1])));
    if (!hits.length) return; const i = hits[0][0], n = Math.min(3, Math.max(2, (D.letter && D.letter.options || []).length));
    const pa = D.geo.polyAsm = D.geo.polys.map((_, k) => (D.geo.polyAsm || [])[k] || 1); pa[i] = pa[i] % n + 1; draw();
  } else if (tool === 'align' && align) alignTap(f);
});
cv.addEventListener('pointercancel', e => { ptrs.delete(e.pointerId); pinch = null; dragStart = null; live = null; });

// two-point alignment of the architect's plan to the roof outline
function startAlign() { if (!D.geo || !D.plan) return; align = { pts: [], step: 0 }; setTool('align'); $('d-showpl').checked = true; draw(); }
$('d-align').addEventListener('click', startAlign);
function alignTap(f) {
  const st = align.step;
  if (st % 2 === 0) { // snap to a roof corner
    let best = null; for (const q of D.geo.polys) for (const p of q) { const d = Math.hypot(p[0] - f[0], p[1] - f[1]); if (!best || d < best.d) best = { p, d }; }
    if (!best || best.d > 30 / V.z) { $('d-hint').textContent = 'Tap closer to a corner of the black outline.'; return; }
    align.pts.push({ roof: best.p }); align.step++; $('d-hint').textContent = `Now tap the same corner on the plan underneath.`;
  } else { // plan point in image pixels under current transform
    const m = D.plan.m, det = m[0] * m[3] - m[1] * m[2], x = f[0] - m[4], y = f[1] - m[5];
    align.pts[align.pts.length - 1].img = [(m[3] * x - m[2] * y) / det, (-m[1] * x + m[0] * y) / det]; align.step++;
    if (align.pts.length === 2) {
      const [A, B] = align.pts, di = [B.img[0] - A.img[0], B.img[1] - A.img[1]], dr = [B.roof[0] - A.roof[0], B.roof[1] - A.roof[1]];
      const s = Math.hypot(...dr) / Math.hypot(...di), th = Math.atan2(dr[1], dr[0]) - Math.atan2(di[1], di[0]), c = s * Math.cos(th), sn = s * Math.sin(th);
      D.plan.m = [c, sn, -sn, c, A.roof[0] - (c * A.img[0] - sn * A.img[1]), A.roof[1] - (sn * A.img[0] + c * A.img[1])];
      align = null; setTool('pad'); $('d-hint').textContent = 'Plan lined up. Now add walkway pads, screens, curbs and pipes. Use "Line up plan" again if it is off.';
    } else $('d-hint').textContent = 'Good. Now tap a second roof corner, far from the first.';
  }
  draw();
}

/* ---------- details ---------- */
function pickDets() {
  const docs = CD.docs(); if (!docs.length || !D.lay) return;
  const dr = (D.geo && D.geo.drains) || [], prev = new Map(D.dets.map(d => [d.id, d.on])), added = D.dets.filter(d => d.label === 'Added');
  D.dets = DRAW.pickDetails(docs, D.lay, $('d-yrs').value || D.letter.warranty.years, D.geo ? { drain: dr.some(d => !d.scupper), scupper: dr.some(d => d.scupper) } : null)
    .map(d => prev.has(d.id) && D.userTouched ? { ...d, on: prev.get(d.id) } : d);
  for (const a of added) if (!D.dets.some(d => d.id === a.id)) D.dets.push(a);
  renderDets();
}
function renderDets() {
  $('d-dets').innerHTML = D.dets.map((d, i) => `<li><input type="checkbox" data-i="${i}" ${d.on ? 'checked' : ''} aria-label="Include ${esc(d.n)}"><span><em>${esc(d.n)}</em><small>${esc(d.label || 'Added')}</small></span></li>`).join('') || '<li>Add the assembly letter to choose details.</li>';
}
$('d-dets').addEventListener('change', e => { const i = e.target.dataset.i; if (i != null) { D.dets[+i].on = e.target.checked; D.userTouched = true; } });
$('d-add').addEventListener('input', () => {
  const q = $('d-add').value.trim().toLowerCase(); if (q.length < 2) { $('d-addres').innerHTML = ''; return; }
  const ws = q.split(/\s+/); const res = CD.docs().filter(d => d.t.some(t => /Detail/.test(t)) && ws.every(w => d.n.toLowerCase().includes(w))).slice(0, 8);
  $('d-addres').innerHTML = res.map(d => `<li><button type="button" data-id="${esc(d.id)}">${esc(d.n)}<small>${esc((d.sys || []).slice(0, 3).join(', '))}</small></button></li>`).join('') || '<li class="msg">No details match.</li>';
});
$('d-addres').addEventListener('click', e => { const b = e.target.closest('[data-id]'); if (!b) return; const d = CD.docs().find(x => x.id === b.dataset.id); if (d && !D.dets.some(x => x.id === d.id)) D.dets.push({ id: d.id, n: d.n, label: 'Added', on: true }); renderDets(); $('d-add').value = ''; $('d-addres').innerHTML = ''; });

/* ---------- title block (saved on this device) ---------- */
const TB = load('cd_drw_tb', {}), SET = load('cd_asm_set', {});
const tbIds = { 'd-co': 'co', 'd-addr': 'addr', 'd-by': 'by' };
for (const [id, k] of Object.entries(tbIds)) { $(id).value = TB[k] ?? (k === 'co' ? (SET.co || 'Coastal Specified Products') : ''); $(id).addEventListener('input', () => { TB[k] = $(id).value; save('cd_drw_tb', TB); }); }
for (const [id, k, src] of [['d-rn', 'name', 'r-name'], ['d-rp', 'ph', 'r-ph'], ['d-re', 'em', 'r-em']]) { $(id).value = SET[k] || ''; $(id).addEventListener('input', () => { const S2 = load('cd_asm_set', {}); S2[k] = $(id).value; save('cd_asm_set', S2); if ($(src)) $(src).value = $(id).value; }); }
$('d-date').value = new Date().toLocaleDateString('en-US');
// logo: kept on this device as a data URL
const showLogo = () => { $('d-logo-s').textContent = TB.logo ? 'Your logo is saved on this device. Pick another file to replace it.' : 'Uses the Coastal logo unless you pick another.'; };
$('d-logo').addEventListener('change', () => { const f = $('d-logo').files[0]; if (!f) return; const r = new FileReader(); r.onload = () => { TB.logo = r.result; save('cd_drw_tb', TB); showLogo(); }; r.readAsDataURL(f); });
showLogo();
const logoBytes = async () => { if (!TB.logo) { try { const r = await fetch('logo.jpg'); return r.ok ? new Uint8Array(await r.arrayBuffer()) : null; } catch (e) { return null; } } const b = atob(TB.logo.split(',')[1] || ''); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
function ready() { $('d-go').disabled = !(D.geo && D.letter); $('d-go').textContent = D.geo && D.letter ? 'Make shop drawings (PDF)' : !D.letter ? 'Add the assembly letter' : 'Add the tapered layout'; }
ready();

/* ---------- make ---------- */
async function getDoc(d, assets) {
  if (assets[d.id]) { try { const r = await fetch(assets[d.id]); if (r.ok) return new Uint8Array(await r.arrayBuffer()); } catch (e) { } }
  try { const r = await fetch(d.f, { mode: 'cors' }); if (r.ok) return new Uint8Array(await r.arrayBuffer()); } catch (e) { }
  return null;
}
const fname = s => String(s || 'Project').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
$('d-go').addEventListener('click', async () => {
  const btn = $('d-go'); btn.disabled = true; $('d-outs').innerHTML = ''; D.outs = [];
  const prog = (p, t) => { $('d-prog').hidden = false; $('d-progi').style.width = Math.round(p * 100) + '%'; msg('d-gmsg', t); };
  try {
    const { assets } = await libs(); const SET = load('cd_asm_set', {});
    const docs = CD.docs(), want = D.dets.filter(d => d.on), details = [], missing = [];
    let n = 0;
    for (const w of want) {
      const d = docs.find(x => x.id === w.id); prog(0.05 + 0.75 * n++ / Math.max(1, want.length), `Getting detail ${n} of ${want.length}: ${w.n}`);
      const b = d && await getDoc(d, assets); if (b) details.push({ bytes: b, label: w.n, feat: w.feat }); else missing.push(w.n);
    }
    prog(0.85, 'Drawing the sheets…');
    const slopeTxt = $('d-slope').value.trim() || '1/4"', slopeIn = (() => { const m = slopeTxt.match(/(\d+)\s*\/\s*(\d+)/); return m ? m[1] / m[2] : parseFloat(slopeTxt) || 0.25; })();
    const geo = { ...D.geo };
    const r = await DRAW.buildSet(PDFLib, {
      geo, lay: D.lay, raw: D.letter.raw, perimW: parseFloat($('d-perim').value) || 0, zones: $('d-zones').value === 'on' ? true : $('d-zones').value === 'off' ? false : undefined,
      sheetLayout: $('d-shl').value === 'on' ? true : $('d-shl').value === 'off' ? false : undefined, sheetWidth: parseFloat($('d-shw').value) || 0, seamDir: $('d-seam').value || undefined,
      lays: $('d-allopt').value === 'all' || (D.geo.polyAsm || []).some(n => n > 1) ? D.letter.options.map((op, i) => ({ lay: i === D.opt ? D.lay : DRAW.layersOf(op), title: op.title || 'Option ' + (i + 1) })) : undefined, cut: D.cut, slope: slopeTxt, layout: $('d-sheets').value, deckSlope: $('d-src').value ? $('d-src').value === 'deck' : undefined, slopeIn, minTaper: parseFloat($('d-min').value) || 0, details, scale: $('d-scale').value || undefined,
      info: {
        company: $('d-co').value.trim(), logo: await logoBytes(), mfrLogo: await (async () => { try { const r = await fetch('carlisle-logo.jpg'); return r.ok ? new Uint8Array(await r.arrayBuffer()) : null; } catch (e) { return null; } })(), addr: $('d-addr').value.trim(), project: $('d-proj').value.trim(), location: $('d-loc').value.trim(),
        repName: $('d-rn').value.trim(), repPhone: $('d-rp').value.trim(), repEmail: $('d-re').value.trim(), applicator: $('d-app').value.trim(),
        system: $('d-sys').value.trim(), deck: $('d-deck').value.trim(), sqft: $('d-sq').value.replace(/[^\d.]/g, ''), years: $('d-yrs').value.trim(), mph: $('d-mph').value.trim(),
        drawnBy: $('d-by').value.trim(), date: $('d-date').value.trim(), dwgNo: $('d-no').value.trim(), letterDate: D.letter.date, taperBy: D.tap ? D.tap.name.replace(/\.pdf$/i, '') : '',
        uplift: (D.letter.raw.match(/Zone 1[^\n]+/) || [''])[0].replace(/\s+/g, ' '),
      }
    });
    const base = fname($('d-proj').value);
    D.outs.push({ name: `${base} - Shop Drawings.pdf`, blob: new Blob([r.bytes], { type: 'application/pdf' }), label: `shop drawings (PDF, ${r.sheets} sheet${r.sheets > 1 ? 's' : ''}, plan at ${r.scale} = 1'-0")` });
    prog(1, missing.length ? `Done, but ${missing.length} detail${missing.length > 1 ? 's' : ''} could not be downloaded: ${missing.join('; ')}.` : 'Done. Print at full size (36" x 24") to keep the scale.');
    if (missing.length) $('d-gmsg').className = 'msg err';
    $('d-outs').innerHTML = D.outs.map((x, i) => `<button type="button" data-save="${i}">Save ${esc(x.label)}</button>`).join('') + D.outs.map((x, i) => `<button type="button" class="sec" data-view="${i}">Preview</button>`).join('');
  } catch (e) { msg('d-gmsg', 'Something went wrong: ' + ((e && e.message) || e), true); console.error(e); }
  finally { btn.disabled = false; }
});
$('d-outs').addEventListener('click', async e => {
  const v = e.target.closest('[data-view]'); if (v) { const u = URL.createObjectURL(D.outs[+v.dataset.view].blob); open(u, '_blank'); return; }
  const b = e.target.closest('[data-save]'); if (!b) return; const x = D.outs[+b.dataset.save];
  try {
    const dl = self.claude && self.claude.use ? await Promise.race([self.claude.use('downloads'), new Promise(r => setTimeout(() => r(null), 4000))]) : null;
    if (dl) { await dl.save({ filename: x.name, data: x.blob }); msg('d-gmsg', 'Saved ' + x.name + '.'); return; }
  } catch (err) { if (err && err.code === 'declined') return; }
  const u = URL.createObjectURL(x.blob); const a = document.createElement('a'); a.href = u; a.download = x.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
});
self.DRWUI = D;
if (location.hash === '#drawings') show(true);
}
