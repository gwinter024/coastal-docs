/* Coastal Docs: "Spec & submittal" view. Needs asm.js and window.CD from index.html. */
{
const $ = i => document.getElementById(i);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch (e) { return d } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch (e) { } };
const today = () => new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
const S = { letter: null, bytes: null, name: '', sel: [], items: [], extras: [], app: null, war: '', a: null, outs: [] };
let libs = null;

/* ---------- view switching ---------- */
function view(v) {
  document.body.classList.toggle('v-asm', v === 'asm');
  $('tab-docs').setAttribute('aria-selected', v !== 'asm');
  $('tab-asm').setAttribute('aria-selected', v === 'asm');
  if (v === 'asm') { getLibs(); if (location.hash && location.hash !== '#drawings' && location.hash !== '#detail') history.replaceState(null, '', location.pathname + location.search); }
  else if (location.hash !== '#find') history.replaceState(null, '', '#find');
}
$('tab-docs').addEventListener('click', () => { view('docs'); scrollTo(0, 0); });
$('tab-asm').addEventListener('click', () => { view('asm'); scrollTo(0, 0); });
$('brand').addEventListener('click', e => { e.preventDefault(); view('asm'); scrollTo(0, 0); });
// home shortcut: tap to pick a file, or drop one on it
const qd = $('qdrop');
qd.addEventListener('click', () => { view('asm'); $('lf').click(); });
['dragenter', 'dragover'].forEach(t => qd.addEventListener(t, e => { e.preventDefault(); qd.classList.add('over'); }));
['dragleave', 'drop'].forEach(t => qd.addEventListener(t, e => { e.preventDefault(); qd.classList.remove('over'); }));
qd.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) readLetter(f); });
addEventListener('hashchange', () => view(location.hash === '#find' ? 'docs' : 'asm'));
view(location.hash === '#find' ? 'docs' : 'asm');
$('h-find').addEventListener('click', () => { view('docs'); scrollTo(0, 0); $('q').focus(); });

/* ---------- libraries (own files, loaded on first use) ---------- */
function script(src) { return new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('Could not load ' + src)); document.head.appendChild(s); }); }
function getLibs() {
  libs = libs || Promise.all([script('vendor/pdf.min.js'), script('vendor/pdf-lib.min.js'), script('vendor/jszip.min.js'),
    fetch('spec-template.json').then(r => r.json()),
    fetch('assets.json').then(r => r.ok ? r.json() : {}).catch(() => ({}))])
    .then(([, , , tpl, assets]) => { self.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js'; return { tpl, assets }; })
    .catch(e => { libs = null; throw e; });
  return libs;
}

/* ---------- read the letter ---------- */
const drop = $('drop');
['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) readLetter(f); });
$('lf').addEventListener('change', e => { const f = e.target.files[0]; if (f) readLetter(f); e.target.value = ''; });
// a letter dropped anywhere on the page while in this view
addEventListener('dragover', e => { if (document.body.classList.contains('v-asm') || e.target.closest?.('#qdrop')) e.preventDefault(); });
addEventListener('drop', e => { if (document.body.classList.contains('v-asm') && !drop.contains(e.target)) { e.preventDefault(); const f = e.dataTransfer?.files?.[0]; if (f) readLetter(f); } });

async function pdfText(bytes) {
  const pdf = await self.pdfjsLib.getDocument({ data: bytes.slice(0) }).promise;
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    if (pdf.numPages > 40 && i % 20 === 1) $('lmsg').textContent = `Reading page ${i} of ${pdf.numPages}…`;
    const p = await pdf.getPage(i);
    const tc = await p.getTextContent();
    pages.push(tc.items.map(it => ({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width })));
  }
  return pages;
}
async function readLetter(file) {
  view('asm');
  const m = $('lmsg'); m.className = 'msg'; m.textContent = 'Reading ' + file.name + '…';
  try {
    await getLibs();
    const isDocx = /\.docx$/i.test(file.name) || /wordprocessingml/.test(file.type);
    const isPdf = /pdf$/i.test(file.type) || /\.pdf$/i.test(file.name);
    if (/\.doc$/i.test(file.name)) throw new Error('Old .doc files cannot be read. Open it in Word and save it as .docx (or PDF), then drop it here.');
    if (!isDocx && !isPdf) throw new Error('Drop a PDF or a Word (.docx) file.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    let L; S.pages = null; S.plan = null; S.letter = null; $('c-chk').hidden = true;
    if (isDocx) {
      const dl = await SPEC.docxLines(JSZip, bytes);
      // a Word copy of an assembly letter (such as a Roof Assembly this app wrote) reads as a letter
      if (SPEC.isLetter(dl.map(x => x.t).join('\n'))) { L = ASM.parseLetter(await SPEC.docxLetterLines(JSZip, bytes)); S.pages = [L.raw]; }
      else { L = SPEC.specToLetter(dl, file.name); S.pages = [L.text || '']; }
    }
    else {
      const pg = await pdfText(bytes);
      S.pages = pg.map(items => items.map(it => it.str).join(' '));
      if (SPEC.isPlanSet(S.pages)) {
        S.plan = { name: file.name, project: file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ') };
        $('rev').hidden = true; $('dropt').textContent = file.name; $('drops').textContent = 'Tap to read a different letter, spec or drawing set.';
        m.textContent = $('o-chk').checked ? `Read ${S.pages.length} drawing page${S.pages.length > 1 ? 's' : ''}. The roofing scope found is listed below.` : 'This looks like a set of drawings. Turn on "Check against Carlisle requirements" below to list the roofing scope shown on them.';
        runCheck(); return;
      }
      const lines = ASM.toLines(pg);
      const txt = lines.map(l => l.text).join('\n');
      if (!txt.trim()) throw new Error('No text found in this PDF. If it is a scan (a picture), ask for the original PDF or the Word file.');
      L = SPEC.isConfigurator(txt) ? SPEC.configToLetter(lines, file.name) : SPEC.isLetter(txt) ? ASM.parseLetter(lines) : SPEC.specToLetter(SPEC.pdfLines(lines), file.name);
    }
    const fromSpec = L.src === 'spec';
    if (!L.options.length || !L.options[0].fields.length) throw new Error(fromSpec ? 'No roof assembly found in this file.' : 'No assembly found in this PDF. If it is a scan (a picture of the letter), ask Carlisle for the original PDF.');
    S.letter = L; S.bytes = fromSpec || isDocx ? null : bytes; S.name = file.name; S.file = file; S.extras = []; S.outs = []; S.fromSpec = fromSpec;
    // "Option 1 / Option 2" are alternatives: start with the first. Deck areas: take them all.
    S.sel = L.options.length > 1 && L.options.every(o => /^option/i.test(o.title)) ? [0] : L.options.map((_, i) => i);
    $('dropt').textContent = file.name;
    $('drops').textContent = 'Tap to read a different letter or spec.';
    $('rev-h').textContent = fromSpec ? 'Check the roof assembly from the spec' : 'Check what the letter says';
    $('o-asm-l').hidden = !fromSpec;
    if (fromSpec) { $('o-asm').checked = true; $('o-spec').checked = false; $('o-sub').checked = false; } else { $('o-asm').checked = false; restoreOut(); }
    outUI();
    m.textContent = fromSpec
      ? `${/RADIUS/.test(L.notes[0] || '') ? 'Read a Carlisle RADIUS configurator' : 'Read a specification'}. Below is the roof assembly it describes${L.options.length > 1 ? ' (' + L.options.length + ' roof areas)' : ''}. Check and correct anything before you make it.${L.notes.filter(n => !/^Read a Carlisle RADIUS/.test(n)).length ? ' ' + L.notes.filter(n => !/^Read a Carlisle RADIUS/.test(n)).join(' ') : ''}`
      : `Found ${L.options.length} ${L.options.length === 1 ? 'assembly' : 'assemblies'} in the letter${L.signer ? ' from ' + L.signer : ''}. Check the details below.`;
    $('a-proj').value = L.project; $('a-loc').value = L.location; $('a-date').value = L.date;
    $('s-title').value = L.project; $('b-date').value = today(); $('b-con').value = guessContractor(L);
    $('outs').innerHTML = ''; $('gmsg').textContent = '';
    $('a-dist').value = ''; $('a-att').value = '';
    { const hf = L.options.map(o => o.fields.find(f => /height/i.test(f.label))).find(Boolean); $('a-ht').value = hf ? ((/(\d+(?:\.\d+)?)/.exec(hf.value) || [])[1] || '') : ''; } $('a-attn-l').hidden = !fromSpec; $('a-attn').value = (L.attn || []).join('\n') || localStorage.getItem('cd_asm_attn') || '';
    if (fromSpec && !L.date) { L.date = longDate(); $('a-date').value = L.date; }
    renderOpts(); refresh(true); fasten(); runCheck();
    $('rev').hidden = false;
    $('rev').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  } catch (e) {
    m.className = 'msg err'; m.textContent = (e && e.message) || 'Could not read that file.';
  }
}
function guessContractor(L) {
  // letters addressed to a contractor (not to the rep) name it in the Attn block
  if (L.attn.some(t => /coastal specified/i.test(t))) return '';
  const co = L.attn.slice(1).find(t => !/^\d/.test(t) && !/,\s*[A-Z]{2}\s+\d{5}/.test(t)) || '';
  return co;
}

/* ---------- optional Carlisle check (off by default) ---------- */
$('o-chk').checked = false;
function runCheck() {
  const on = $('o-chk').checked && ((S.letter && S.fromSpec) || S.plan);
  S.chk = null; S.scope = null;
  const box = $('c-chk');
  box.hidden = !on;
  if (!on) return;
  const plans = !!S.plan || (S.pages && SPEC.isPlanSet(S.pages));
  S.scope = plans ? SPEC.planScope(S.pages) : null;
  S.chk = S.letter && S.fromSpec ? SPEC.checkSpec(S.letter, S.letter.text, S.a) : [];
  if (S.plan) $('lmsg').textContent = `Read ${S.pages.length} drawing page${S.pages.length > 1 ? 's' : ''}. The roofing scope found is listed below.`;
  const h = [];
  h.push(...S.chk.map(x => `<li class="${x.lvl}"><b>${x.lvl === 'warn' ? 'Check' : 'Note'}</b>${esc(x.t)}</li>`));
  if (!S.chk.length && !S.scope) h.push('<li>Nothing flagged by the checks the app knows about.</li>');
  if (S.scope) {
    h.push('<h3>Roofing scope on the drawings</h3>');
    if (!S.scope.items.length) h.push('<li>No roofing items found in the text of these pages. Scanned drawings have no text to read.</li>');
    h.push(...S.scope.items.map(x => `<li><b>${esc(x.name)}</b>Page${x.pages.length > 1 ? 's' : ''} ${esc(x.pages.join(', '))}${x.dims.length ? ' · ' + esc(x.dims.join(', ')) : ''}</li>`));
    if (S.scope.sheets.length) h.push(`<li><b>Roof sheets</b>${esc(S.scope.sheets.join(', '))}</li>`);
    h.push(...S.scope.notes.map(n => `<li class="warn"><b>Check</b>${esc(n)}</li>`));
  }
  $('chk-list').innerHTML = h.join('');
}
async function chkReport() {
  const { tpl } = await getLibs();
  const L = S.letter || { project: S.plan.project, options: [] };
  if (S.letter) L.project = $('a-proj').value.trim() || L.project;
  const rep = { name: $('r-name').value.trim(), company: $('r-co').value.trim() };
  const z = new JSZip();
  for (const [k, v] of Object.entries(ASM.docxParts(tpl, SPEC.checkModel(L, S.chk, S.scope, { contact: rep, date: today() })))) z.file(k, v);
  const blob = await z.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  return { name: `${fname(L.project || 'Project')} - Carlisle Check.docx`, blob, label: 'Carlisle check (Word)' };
}
$('o-chk').addEventListener('change', () => {
  runCheck();
  if (S.plan && !$('o-chk').checked) $('lmsg').textContent = 'This looks like a set of drawings. Turn on "Check against Carlisle requirements" below to list the roofing scope shown on them.';
});
['a-yrs', 'a-mph'].forEach(id => $(id).addEventListener('change', runCheck));
$('chk-save').addEventListener('click', async () => { try { await saveOut(await chkReport()); } catch (e) { $('lmsg').className = 'msg err'; $('lmsg').textContent = 'Could not make the check report: ' + ((e && e.message) || e); } });

/* ---------- review ---------- */
// grow each box to its text (no big empty boxes on a laptop, no hidden text on a phone)
const fit = t => { if (!t.offsetParent) return; t.style.height = 'auto'; t.style.height = (t.scrollHeight + 2) + 'px'; };
const fitAll = () => requestAnimationFrame(() => document.querySelectorAll('#a-opts textarea').forEach(fit));
addEventListener('resize', fitAll);
function renderOpts() {
  const L = S.letter;
  $('a-opts').innerHTML = L.options.map((o, i) => `<div class="opt"><label><input type="checkbox" data-opt="${i}" ${S.sel.includes(i) ? 'checked' : ''}>${esc(o.title)}</label>
    ${o.fields.map((f, j) => `<div class="fld${f.add ? ' auto' : ''}"><b>${esc(f.label)}${f.add ? ' <small>Pattern added</small>' : ''}</b><textarea rows="${Math.min(6, Math.max(1, Math.ceil(f.value.length / 42)))}" id="fv-${i}-${j}" data-o="${i}" data-f="${j}" aria-label="${esc(o.title + ' ' + f.label)}">${esc(f.value)}</textarea></div>`).join('')}</div>`).join('');
  fitAll();
}
$('a-opts').addEventListener('change', e => {
  const c = e.target.closest('[data-opt]'); if (!c) return;
  const i = +c.dataset.opt;
  S.sel = c.checked ? [...new Set([...S.sel, i])].sort() : S.sel.filter(x => x !== i);
  refresh(true);
});
let tm;
$('a-opts').addEventListener('input', e => {
  const t = e.target.closest('textarea[data-o]'); if (!t) return;
  const fd = S.letter.options[+t.dataset.o].fields[+t.dataset.f];
  fd.value = t.value; if (fd.auto) fd.edited = true; fit(t);
  clearTimeout(tm); tm = setTimeout(() => refresh(true), 400);
});
['a-yrs', 'a-mph'].forEach(id => $(id).addEventListener('input', () => refresh(false)));
/* fastening patterns from Carlisle's tables when the spec does not lay them out (spec-made assemblies only) */
let ft;
function fasten() {
  const on = !!(S.letter && S.fromSpec && self.ASMF);
  $('a-dist-l').hidden = !on; $('a-att-l').hidden = !on; $('a-ht-l').hidden = !on; $('a-fast').hidden = true;
  if (!on) return;
  // the height box is the building height row of every roof area
  const ht = parseFloat($('a-ht').value);
  if (ht > 0) for (const op of S.letter.options) {
    const v = `Approximately ${ht}' tall.`, f = op.fields.find(f => /height/i.test(f.label));
    if (f) f.value = v; else op.fields.unshift({ label: 'Building Height', value: v });
  }
  ASMF.addFastening(S.letter, { location: $('a-loc').value, height: ht > 0 ? ht : 0, years: $('a-yrs').value.trim(), mph: $('a-mph').value.trim(), dist: $('a-dist').value, att: $('a-att').value });
  $('a-fast').hidden = !S.letter.options.some(o => o.fields.some(f => f.add));
  renderOpts();
}
['a-yrs', 'a-mph'].forEach(id => $(id).addEventListener('input', () => { clearTimeout(ft); ft = setTimeout(fasten, 500); }));
$('a-dist').addEventListener('change', fasten);
$('a-att').addEventListener('change', fasten);
$('a-loc').addEventListener('change', () => { if (S.letter && S.fromSpec) fasten(); });
$('a-ht').addEventListener('input', () => { clearTimeout(ft); ft = setTimeout(fasten, 500); });
// rebuild the added rows after a membrane, insulation, deck or height row is changed (on leaving the box)
$('a-opts').addEventListener('change', e => { const t = e.target.closest('textarea[data-o]'); if (!t) return; const f = S.letter.options[+t.dataset.o].fields[+t.dataset.f]; if (f) fasten(); });
$('a-attn').addEventListener('input', () => localStorage.setItem('cd_asm_attn', $('a-attn').value));
function longDate() { return new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }); }

function refresh(rebuild) {
  if (!S.letter) return;
  const a = ASM.analyse(S.letter, S.sel);
  if (rebuild) { $('a-yrs').value = a.years; $('a-mph').value = a.mph; }
  a.years = $('a-yrs').value.trim(); a.mph = $('a-mph').value.trim();
  S.a = a;
  $('a-sum').innerHTML = [
    ['Membrane', a.mem.name || 'not found'], ['System', a.mem.fam || '?'],
    ['Deck', a.decks.join(' / ') || 'not stated'], ['Warranty', a.years ? a.years + ' yr' + (a.mph ? ', ' + a.mph + ' MPH' : '') : 'not stated'],
  ].map(([k, v]) => `<span>${esc(k)}: <b>${esc(v)}</b></span>`).join('');
  const SECN = { EPDM: '07 53 00 EPDM', TPO: '07 54 23 TPO', PVC: '07 54 19 PVC' };
  const gs = ASM.famGroups(S.letter, S.sel);
  $('s-sum').innerHTML = gs.map(g => `<span>Section <b>${esc(SECN[g.fam])}</b> for ${esc(g.idx.map(i => S.letter.options[i].title).join(', '))}</span>`).join('') +
    `<span>Products found: <b>${a.prods.length + a.mems.length}</b></span><span>${gs.length > 1 ? gs.length + ' Word files' : 'Word file'} in the ARCAT format of your examples</span>`;
  if (rebuild) {
    const docs = CD.docs();
    const keep = new Map(S.items.filter(x => x.user).map(x => [x.doc.id, x]));
    S.items = ASM.submittalItems(docs, a);
    for (const x of keep.values()) if (!S.items.some(y => y.doc && y.doc.id === x.doc.id)) S.items.push(x);
    const w = ASM.pickWarranty(docs, a, S.letter);
    S.war = w ? w.id : '';
    renderWar(); renderItems();
  }
  if (!S.sel.length) $('a-sum').innerHTML = '<span><b>Tick at least one assembly above.</b></span>';
}
function renderWar() {
  const ws = CD.docs().filter(d => d.s.includes('Sample Warranty')).sort((a, b) => a.n.localeCompare(b.n));
  $('b-war').innerHTML = '<option value="">No sample warranty</option>' + ws.map(d => `<option value="${esc(d.id)}" ${d.id === S.war ? 'selected' : ''}>${esc(d.n)}</option>`).join('');
}
$('b-war').addEventListener('change', e => { S.war = e.target.value; });
function renderItems() {
  const groups = ['Membrane', 'Assembly', 'Accessories', 'Added'];
  let h = '';
  for (const g of groups) {
    const list = S.items.map((x, i) => [x, i]).filter(([x]) => (x.group || 'Added') === g);
    if (!list.length) continue;
    h += `<p class="grp">${esc({ Membrane: 'Membrane: data sheet and installation', Assembly: 'From the letter: data sheet and installation for each product', Accessories: 'Standard accessories', Added: 'Added by you' }[g])}</p><ul class="items">` +
      list.map(([x, i]) => `<li class="${x.doc ? '' : 'miss'}${x.kind === 'inst' ? ' inst' : ''}"><input type="checkbox" data-it="${i}" ${x.on ? 'checked' : ''} ${x.doc ? '' : 'disabled'} aria-label="Include ${esc(x.doc ? x.doc.n : x.title)}"><span>${x.kind === 'inst' ? '<em>Installation:</em> ' + esc(x.doc ? x.doc.n : x.title) : esc(x.title) + `<small>${x.doc ? esc(x.doc.n) : 'No data sheet found in the library'}</small>`}</span>${x.user ? `<button type="button" data-rm="${i}" aria-label="Remove">×</button>` : ''}</li>`).join('') + '</ul>';
  }
  if (S.extras.length) h += '<p class="grp">Your PDFs</p><ul class="items">' + S.extras.map((x, i) => `<li><span>${esc(x.title)}</span><button type="button" data-rx="${i}" aria-label="Remove">×</button></li>`).join('') + '</ul>';
  $('b-list').innerHTML = h;
}
$('b-list').addEventListener('change', e => { const c = e.target.closest('[data-it]'); if (c) S.items[+c.dataset.it].on = c.checked; });
$('b-list').addEventListener('click', e => {
  const r = e.target.closest('[data-rm]'); if (r) { S.items.splice(+r.dataset.rm, 1); renderItems(); return; }
  const x = e.target.closest('[data-rx]'); if (x) { S.extras.splice(+x.dataset.rx, 1); renderItems(); }
});

/* add from library */
let at;
$('b-add').addEventListener('input', () => { clearTimeout(at); at = setTimeout(addSearch, 150); });
function addSearch() {
  const q = CD.norm($('b-add').value);
  if (q.length < 2) { $('b-addres').innerHTML = ''; return; }
  const toks = q.split(' ');
  const hits = CD.docs().map(d => [CD.score(d, toks), d]).filter(x => x[0]).sort((a, b) => b[0] - a[0]).slice(0, 12).map(x => x[1]);
  $('b-addres').innerHTML = hits.map(d => `<li><button type="button" data-add="${esc(d.id)}">${esc(d.n)}</button></li>`).join('') || '<li><button type="button" disabled>No matches</button></li>';
}
$('b-addres').addEventListener('click', e => {
  const b = e.target.closest('[data-add]'); if (!b) return;
  const d = CD.docs().find(x => x.id === b.dataset.add);
  if (d && !S.items.some(x => x.doc && x.doc.id === d.id)) S.items.push({ title: d.n.replace(/\s*Product Data Sheet.*$/i, '').trim() || d.n, doc: d, group: 'Added', on: true, user: true });
  $('b-add').value = ''; $('b-addres').innerHTML = ''; renderItems();
});

/* own PDFs, applicator letter, cover */
$('b-xbtn').addEventListener('click', () => $('b-x').click());
$('b-x').addEventListener('change', async e => {
  for (const f of e.target.files) S.extras.push({ title: f.name.replace(/\.pdf$/i, ''), bytes: new Uint8Array(await f.arrayBuffer()) });
  e.target.value = ''; renderItems();
});
$('b-appbtn').addEventListener('click', () => $('b-app').click());
$('b-app').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  S.app = { title: 'Authorized Applicator Letter', bytes: new Uint8Array(await f.arrayBuffer()) };
  $('b-appname').textContent = f.name; e.target.value = '';
});
$('b-covbtn').addEventListener('click', () => $('b-cov').click());
$('b-cov').addEventListener('change', e => {
  const f = e.target.files[0]; if (!f) return;
  const r = new FileReader();
  r.onload = () => { try { localStorage.setItem('cd_asm_cover', r.result); } catch (err) { $('gmsg').textContent = 'The picture is too large to keep on this device, but it will be used this time.'; } setCover(r.result); };
  r.readAsDataURL(f); e.target.value = '';
});
$('b-covclr').addEventListener('click', () => { try { localStorage.removeItem('cd_asm_cover'); } catch (e) { } setCover(''); });
let coverURL = '';
function setCover(u) { coverURL = u || ''; $('b-covimg').hidden = !u; $('b-covclr').hidden = !u; if (u) $('b-covimg').src = u; else $('b-covimg').removeAttribute('src'); }
try { setCover(localStorage.getItem('cd_asm_cover') || ''); } catch (e) { }

/* saved settings */
const SET = load('cd_asm_set', {});
const setIds = { 'r-name': 'name', 'r-co': 'co', 'r-ph': 'ph', 'r-em': 'em', 'b-by': 'by' };
for (const [id, k] of Object.entries(setIds)) { if (SET[k]) $(id).value = SET[k]; $(id).addEventListener('input', () => { SET[k] = $(id).value; save('cd_asm_set', SET); }); }
// contact card folds to one line once it is filled in
function repUI(fold) {
  const v = ['r-name', 'r-ph', 'r-em'].map(i => $(i).value.trim()), co = $('r-co').value.trim();
  const ok = v.every(Boolean);
  $('r-sumt').textContent = [v[0] + (co ? ', ' + co : ''), v[1], v[2]].join(' · ');
  if (fold !== undefined) $('c-rep').classList.toggle('done', ok && fold);
}
repUI(true);
$('r-edit').addEventListener('click', () => { $('c-rep').classList.remove('done'); $('r-name').focus(); });
const outSel = () => ({ asm: $('o-asm').checked && !$('o-asm-l').hidden, spec: $('o-spec').checked, sub: $('o-sub').checked });
function outUI() {
  const o = outSel();
  $('c-spec').hidden = !o.spec; $('c-sub').hidden = !o.sub;
  const parts = [o.asm && 'roof assembly', o.spec && 'specification', o.sub && 'submittal package'].filter(Boolean);
  $('go').textContent = parts.length ? 'Make ' + parts.join(parts.length > 2 ? ', ' : ' and ').replace(/, (?=[^,]*$)/, ' and ') : 'Choose what to make';
}
function restoreOut() { const v = load('cd_asm_out2', { spec: true, sub: true }); $('o-spec').checked = !!v.spec; $('o-sub').checked = !!v.sub; }
restoreOut();
document.querySelectorAll('input[name=out]').forEach(r => r.addEventListener('change', () => { if (!S.fromSpec) save('cd_asm_out2', { spec: $('o-spec').checked, sub: $('o-sub').checked }); outUI(); })); outUI();

/* ---------- generate ---------- */
const fname = s => String(s || 'Project').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
function prog(p, t) { $('prog').hidden = false; $('progi').style.width = Math.round(p * 100) + '%'; $('gmsg').className = 'msg'; $('gmsg').textContent = t; }
async function getDoc(d, assets) {
  // 1) straight from Carlisle (works when the app is hosted on its own site)
  try { const r = await fetch(d.f, { mode: 'cors' }); if (r.ok) return new Uint8Array(await r.arrayBuffer()); } catch (e) { }
  // 2) copy stored with the app
  if (assets[d.id]) { try { const r = await fetch(assets[d.id]); if (r.ok) return new Uint8Array(await r.arrayBuffer()); } catch (e) { } }
  return null;
}
const ASM_PDF = ao => SPEC.assemblyPdf(PDFLib, S.letter, ao);
$('go').addEventListener('click', async () => {
  if (!S.letter || !S.sel.length) { $('gmsg').className = 'msg err'; $('gmsg').textContent = 'Read a letter and tick at least one assembly first.'; return; }
  const rep = { name: $('r-name').value.trim(), company: $('r-co').value.trim(), phone: $('r-ph').value.trim(), email: $('r-em').value.trim() };
  if (!$('a-proj').value.trim()) { $('gmsg').className = 'msg err'; $('gmsg').textContent = 'Type the project name in step 1 first. It goes on every page and in the file names.'; $('a-proj').focus(); return; }
  const need = [['r-name', 'name'], ['r-ph', 'phone'], ['r-em', 'email']].filter(([id]) => !$(id).value.trim());
  if (need.length) { $('gmsg').className = 'msg err'; $('gmsg').textContent = 'Add your ' + need.map(x => x[1]).join(', ') + ' under "Your contact info" first. It goes next to Carlisle in the spec and on the submittal cover.'; $(need[0][0]).focus(); return; }
  const btn = $('go'); btn.disabled = true; $('outs').innerHTML = ''; S.outs = [];
  try {
    const { tpl, assets } = await getLibs();
    const o = outSel(), a = S.a, L = S.letter;
    if (!o.asm && !o.spec && !o.sub) throw new Error('Choose what to make in step 2.');
    L.project = $('a-proj').value.trim(); L.location = $('a-loc').value.trim(); L.date = $('a-date').value.trim();
    const base = fname(L.project);
    let asmPdf = null;
    // a letter read from Word has no PDF to put in the submittal: write it out as a Roof Assembly PDF
    if ((S.fromSpec && (o.asm || o.sub)) || (!S.fromSpec && !S.bytes && o.sub)) {
      // Coastal letterhead: logo and address from the shop drawing title block settings (saved on this device)
      let tb = {}; try { tb = JSON.parse(localStorage.getItem('cd_drw_tb') || '{}'); } catch (e) { }
      let logo = null;
      if (tb.logo) { const b = atob(tb.logo.split(',')[1] || ''); logo = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) logo[i] = b.charCodeAt(i); }
      else logo = await fetch('logo.jpg').then(r => r.ok ? r.arrayBuffer() : null).then(b => b && new Uint8Array(b)).catch(() => null);
      const attn = $('a-attn').value.split('\n').map(t => t.trim()).filter(Boolean);
      const ao = { contact: Object.assign({ addr: tb.addr || '' }, rep), years: a.years, mph: a.mph, date: L.date || longDate(), only: S.sel, attn, logo };
      asmPdf = await ASM_PDF(ao);
      if (o.asm && S.fromSpec) {
        prog(0.02, 'Writing the roof assembly letter…');
        const blob = new Blob([await SPEC.assemblyDocx(JSZip, L, ao)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
        S.outs.push({ name: `${base} - Roof Assembly.docx`, blob, label: 'Roof assembly (Word)' });
        S.outs.push({ name: `${base} - Roof Assembly.pdf`, blob: new Blob([asmPdf], { type: 'application/pdf' }), label: 'Roof assembly (PDF)' });
      }
    }
    if (S.fromSpec && $('o-chk').checked) { runCheck(); S.outs.push(await chkReport()); }
    if (o.spec) {
      prog(0.03, 'Writing the specification…');
      const gs = ASM.famGroups(L, S.sel);
      for (const g of gs) {
        const ga = ASM.analyse(L, g.idx); ga.years = a.years; ga.mph = a.mph;
        const spec = ASM.specModel(L, ga, { project: $('s-title').value.trim(), rvalue: $('s-r').value.trim(), rep });
        const z = new JSZip();
        for (const [k, v] of Object.entries(ASM.docxParts(tpl, spec))) z.file(k, v);
        const blob = await z.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
        S.outs.push({ name: `${base} - Spec ${spec.num.replace(/ /g, '')}${gs.length > 1 ? ' ' + g.fam : ''}.docx`, blob, label: `Specification ${spec.num} ${g.fam} (Word)` });
      }
    }
    let missing = [];
    if (o.sub) {
      const docs = CD.docs();
      const list = [];
      if (S.app) list.push({ title: S.app.title, bytes: S.app.bytes });
      if (S.fromSpec) list.push({ title: 'Roof Assembly', bytes: asmPdf }); else list.push({ title: L.own || !S.bytes ? 'Roof Assembly' : 'Assembly Letter', bytes: S.bytes || asmPdf });
      const w = docs.find(d => d.id === S.war); if (w) list.push({ title: w.n, doc: w });
      for (const x of S.items) {
        if (!x.on || !x.doc) continue;
        list.push({ title: x.kind === 'inst' && !/install/i.test(x.doc.n) ? x.doc.n + ' (Installation)' : x.doc.n, doc: x.doc });
        if ($('b-sds').checked && x.doc.t.includes('Product Data Sheet')) { const sd = ASM.sdsFor(docs, x.title); if (sd && !list.some(y => y.doc && y.doc.id === sd.id)) list.push({ title: sd.n, doc: sd }); }
      }
      for (const x of S.extras) list.push({ title: x.title, bytes: x.bytes });
      const need = list.filter(x => x.doc);
      let n = 0;
      for (const x of need) {
        prog(0.05 + 0.8 * n / need.length, `Getting ${++n} of ${need.length}: ${x.doc.n}`);
        x.bytes = await getDoc(x.doc, assets); x.url = x.doc.f;
      }
      prog(0.9, 'Putting the package together…');
      let cover = null;
      if (coverURL) { const bin = atob(coverURL.slice(coverURL.indexOf(',') + 1)); const b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); cover = { bytes: b, type: coverURL.slice(5, coverURL.indexOf(';')) }; }
      const logo = await fetch('logo.jpg').then(r => r.ok ? r.arrayBuffer() : null).then(b => b && new Uint8Array(b)).catch(() => null);
      const r = await ASM.buildSubmittal(PDFLib, { logo, project: L.project, location: L.location, contractor: $('b-con').value.trim(), preparedBy: $('b-by').value.trim() || rep.company, contact: rep, date: $('b-date').value.trim(), system: a.mems.map(m => m.name).filter(Boolean).join(' / ') + (a.mems.length ? ' roof system' + (a.mems.length > 1 ? 's' : '') : ''), cover, sections: list });
      missing = r.report.filter(x => !x.ok);
      S.outs.push({ name: `${base} - Submittal.pdf`, blob: new Blob([r.bytes], { type: 'application/pdf' }), label: `Submittal package (PDF, ${r.pages} pages)` });
    }
    prog(1, missing.length ? `Done. ${missing.length} document${missing.length > 1 ? 's' : ''} could not be downloaded and got a placeholder page: ${missing.map(x => x.title).join('; ')}.` : 'Done. Save your files below.');
    if (missing.length) $('gmsg').className = 'msg err';
    $('outs').innerHTML = S.outs.map((x, i) => `<button type="button" data-save="${i}">Save ${esc(x.label)}</button>`).join('');
  } catch (e) {
    $('gmsg').className = 'msg err'; $('gmsg').textContent = 'Something went wrong: ' + ((e && e.message) || e);
  } finally { btn.disabled = false; }
});
$('outs').addEventListener('click', async e => {
  const b = e.target.closest('[data-save]'); if (!b) return;
  await saveOut(S.outs[+b.dataset.save]);
});
async function saveOut(x) {
  try {
    const dl = self.claude && self.claude.use ? await Promise.race([self.claude.use('downloads'), new Promise(r => setTimeout(() => r(null), 4000))]) : null;
    if (dl) { await dl.save({ filename: x.name, data: x.blob }); $('gmsg').className = 'msg'; $('gmsg').textContent = 'Saved ' + x.name + '.'; return; }
  } catch (err) {
    if (err && err.code === 'declined') return;
    if (err && !/unavailable|not_granted|capability/.test(err.code || '')) { $('gmsg').className = 'msg err'; $('gmsg').textContent = 'Could not save: ' + (err.message || err.code); return; }
  }
  const u = URL.createObjectURL(x.blob);
  const a = document.createElement('a'); a.href = u; a.download = x.name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60000);
}
}
