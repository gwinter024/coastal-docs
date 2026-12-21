/* Coastal Docs: read a roofing specification (Word or PDF) and work out the roof assembly.
   Output has the same shape as ASM.parseLetter, so the review screen, spec and submittal builders all work on it.
   Also builds the assembly as a Word file and as a PDF page. Works in the browser and in node (tests). */
(function (root) {
'use strict';
const ASM = root.ASM || (typeof require === 'function' ? require('./asm.js') : null);
const clean = s => String(s || '').replace(/\s+/g, ' ').replace(/\s+([,.;:])/g, '$1').trim();
const noMark = s => String(s || '').replace(/[®™]/g, '');

/* ---------- 1. Text from the file ---------- */
// docx: paragraphs with their style; hidden "note to specifier" paragraphs are skipped
async function docxLines(JSZip, bytes) {
  const z = await JSZip.loadAsync(bytes);
  const f = z.file('word/document.xml');
  if (!f) throw new Error('That Word file has no document text.');
  const xml = await f.async('string');
  const out = [];
  const paras = xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || [];
  for (const p of paras) {
    const st = (/<w:pStyle w:val="([^"]+)"/.exec(p) || [])[1] || '';
    if (/note/i.test(st)) continue;
    const ppr = (/<w:pPr>[\s\S]*?<\/w:pPr>/.exec(p) || [''])[0];
    if (/<w:vanish\/>/.test(ppr) && !/<w:r>(?:(?!<w:vanish)[\s\S])*?<w:t/.test(p)) continue;
    // drop hidden runs
    const runs = p.match(/<w:r[ >][\s\S]*?<\/w:r>/g) || [];
    let t = '';
    for (const r of runs) {
      if (/<w:vanish\/>/.test(r)) continue;
      if (/<w:tab\/>/.test(r)) t += ' ';
      t += (r.match(/<w:t[^>]*>[^<]*<\/w:t>/g) || []).map(x => x.replace(/<[^>]+>/g, '')).join('');
    }
    t = clean(t.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'"));
    if (t) out.push({ t, st });
  }
  return out;
}
// A Word copy of an assembly letter (e.g. a Roof Assembly .docx this app wrote) as letter lines:
// "Label:<tab>value" paragraphs get a label column and a value column so ASM.parseLetter reads them like the PDF.
async function docxLetterLines(JSZip, bytes) {
  const z = await JSZip.loadAsync(bytes);
  const xml = await z.file('word/document.xml').async('string');
  const un = t => t.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
  const out = [];
  for (const p of xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || []) {
    let t = '';
    for (const r of p.match(/<w:r[ >][\s\S]*?<\/w:r>/g) || []) {
      if (/<w:vanish\/>/.test(r)) continue;
      if (/<w:tab\/>/.test(r)) t += '\t';
      t += (r.match(/<w:t[^>]*>[^<]*<\/w:t>/g) || []).map(x => un(x.replace(/<[^>]+>/g, ''))).join('');
    }
    if (!t.trim()) continue;
    const parts = t.split('\t').map(x => clean(x));
    const segs = [];
    if (parts[0]) segs.push({ x: 72, w: 100, str: parts[0] });
    const rest = clean(parts.slice(1).join(' '));
    if (rest) segs.push({ x: parts[0] && !/:$/.test(parts[0]) ? 110 : 200, w: 300, str: rest });
    out.push({ page: 0, y: 0, x: segs[0].x, segs, text: clean(segs.map(x => x.str).join(' ')) });
  }
  return out;
}
function pdfLines(lines) { return lines.map(l => ({ t: l.text, st: '' })); }

// A Carlisle assembly letter (as opposed to a spec)?
// Also true for the Roof Assembly letters this app writes (same layout), so they read back exactly.
// Words can wrap onto the next line, so match any whitespace between them.
function isLetter(text) { return /considered\s+for\s+(issuance\s+of\s+)?warranty|considered\s+for\s+warranty\s+issuance|acknowledge[s]?\s+(that\s+)?the\s+following/i.test(text) && /Carlisle\s+SynTec/i.test(text) && text.length < 12000; }

/* ---------- 2. Spec -> assembly ---------- */
const COVER = /HD\b|HD Plus|DEXcell|DensDeck|SECUROCK|gypsum|cover ?board|recovery board/i;
function thkOf(t) { return (/(\d+\s*\d*\/\d+|\d+(?:\.\d+)?)\s*(?:["”″]|-?\s*inch(?:es)?\b|in\.)/i.exec(t) || [])[1] || ''; }
function sentences(lines) {
  const out = [];
  for (const l of lines) for (const s of l.t.replace(/([a-z)\]])\.(?=[A-Z][a-z])/g, '$1. ').split(/(?<=[.;])\s+(?=[A-Z0-9])/)) { const c = clean(s); if (c.length > 3) out.push(c); }
  return out;
}
function cap(s) { s = clean(s); return s.charAt(0).toUpperCase() + s.slice(1); }
function lowerFirst(s) { s = clean(s); return /^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s; }
function attachPhrase(a) {
  a = clean(noMark(a)).replace(/^[_\s:]+/, '').replace(/\.$/, '');
  if (!a) return '';
  a = a.replace(/^fully adhered/i, 'adhered').replace(/flexible fast\b(?! adhesive)/i, 'Flexible FAST Adhesive').replace(/\bmechanically attached\b/i, 'mechanically fastened');
  return lowerFirst(a);
}

function projectInfo(lines, fileName) {
  let project = '', location = '', area = '';
  const titles = lines.filter(l => /Title/i.test(l.st)).map(l => l.t)
    .filter(t => !/^SECTION\b|ROOFING$|SINGLE-PLY|THERMOSET|THERMOPLASTIC|copyright|^\d{2} \d{2} \d{2}|^GENERAL$|^PART\b/i.test(t));
  const p1 = lines.findIndex(l => /^PART 1\b/i.test(l.t));
  const pre = /^SECTION\s+\d{2}\s?\d{2}\s?\d{2}/i.test((lines[0] || {}).t || '') && p1 > 0 && p1 < 8
    ? lines.slice(1, p1).map(l => l.t).filter(t => t.length < 70 && !/ROOFING$|SINGLE-PLY|SINGE-PLY|THERMOSET|THERMOPLASTIC|copyright/i.test(t)) : [];
  if (titles.length) { project = titles[0]; area = titles[1] || ''; }
  else if (pre.length) { project = pre[0]; area = pre[1] || ''; }
  else {
    const p1i = lines.findIndex(l => /^PART\s*1/i.test(l.t));
    const head = lines.slice(0, p1i >= 0 ? Math.min(25, p1i) : 25).map(l => l.t);
    const cand = head.filter(t => t.length < 70 && /[A-Z]/.test(t) && t === t.toUpperCase() && !/^GENERAL$|SINGLE-PLY|ROOFING$|SCOPING|PROJECT NO|REVISION|^ROOF REPLACEMENT$|PREPARED|APPROVED|^SECTION|^(JANUARY|FEBRUARY|MARCH|APRIL|MAY|JUNE|JULY|AUGUST|SEPTEMBER|OCTOBER|NOVEMBER|DECEMBER)\b|^PART\s*\d|^PART\b/.test(t));
    const loc = cand.findIndex(t => /,\s*(NEW YORK|NY|NJ|NEW JERSEY|CT|CONNECTICUT|PA|[A-Z]{2})$/.test(t));
    if (loc >= 0) { location = cand[loc]; project = cand.slice(0, loc).filter(t => !/ROOF/.test(t) || cand.slice(0, loc).length === 1).join(' ') || cand[0] || ''; }
    else project = cand[0] || '';
    const tc = s => s.toLowerCase().replace(/\b([a-z])/g, c => c.toUpperCase()).replace(/\bNy\b/, 'NY');
    if (project === project.toUpperCase()) project = tc(project);
    if (location === location.toUpperCase()) location = tc(location);
  }
  if (!project && fileName && !/spec|section|^roof|^\d/i.test(fileName.replace(/^[0-9a-f]{8}-/, ''))) project = fileName.replace(/^[0-9a-f]{8}-/, '').replace(/\.(docx|pdf)$/i, '').replace(/[_]+/g, ' ');
  return { project: clean(project), location: clean(location), area: clean(area) };
}

// Part 3 "INSULATION - SYSTEM DESIGN": areas with Base/Top layers
function systemDesign(lines) {
  const i = lines.findIndex(l => /INSULATION\s*[-–]?\s*SYSTEM DESIGN/i.test(l.t));
  if (i < 0) return [];
  const areas = []; let area = null, layer = null;
  const newArea = (title, deck) => { area = { title: clean(title), deck: deck || '', layers: [] }; areas.push(area); layer = null; };
  for (let j = i + 1; j < lines.length; j++) {
    const { t, st } = lines[j];
    if (/Article|Part|EndOf/i.test(st) || (!st && /^[A-Z][A-Z \/&()-]{6,}$/.test(t) && !/LAYER/.test(t))) break;
    let m;
    if ((m = /^(Base|Top|Middle|Second|Third|Bottom|Intermediate|First|Cover)?\s*(Layer|Board|Cover ?board)\s*\d*\s*:?\s*(.*)$/i.exec(t)) && t.length < 60) {
      if (!area) newArea('');
      layer = { name: clean((m[1] || '') + ' ' + m[2]), type: '', thk: '', att: '' }; area.layers.push(layer);
      if (m[3]) layer.type = m[3];
    } else if ((m = /^Type\s*:\s*(.*)$/i.exec(t)) && layer) layer.type = m[1];
    else if ((m = /^Thickness\s*:\s*(.*)$/i.exec(t)) && layer) layer.thk = m[1];
    else if ((m = /^Attachment(?: Method)?\s*:\s*(.*)$/i.exec(t)) && layer) layer.att = m[1];
    else if (t.length < 90) {
      const d = /\(Deck:\s*([^)]+)\)/i.exec(t);
      newArea(t.replace(/\(Deck:[^)]*\)/i, '').replace(/:\s*$/, ''), d ? d[1] : '');
    }
  }
  return areas.filter(a => a.layers.length);
}

function layerValue(l) {
  let type = clean(noMark(l.type).replace(/^_+/, '').replace(/_+/g, ' '));
  const tap = /tapered/i.test(type + ' ' + l.thk);
  const t = thkOf(l.thk) || thkOf(type);
  if (t && !thkOf(type)) type = t.replace(/^\./, '0.') + '" ' + type;
  if (/1\/8|1\/4|per foot/i.test(l.thk + type) && tap && !/tapered/i.test(type)) type = 'Tapered ' + type;
  const att = attachPhrase(l.att);
  return cap(type + (att ? ' ' + att : '')) + '.';
}


/* ---------- generic (performance / multi-manufacturer) specs ---------- */
// Architect specs often describe layers by type ("Polyisocyanurate Board Insulation", "Self-Adhering-Sheet
// Vapor Retarder") under article headings instead of naming Carlisle products. Read those articles and the
// Part 3 installation clauses, and suggest the Carlisle product for each layer.
const isHead = t => { const h = t.replace(/^(\d+(\.\d+)*|[A-Z]\.)\s*/, ''); return h.length < 60 && h.length > 3 && h === h.toUpperCase() && /[A-Z]{4}/.test(h) && !/[.;:]$/.test(h); };
function article(lines, re) {
  // a numbered article ("2.03 EPDM ROOFING") first; page headers like "SECTION 075323 - EPDM ROOFING" have no body
  let i = lines.findIndex(l => /^\d+\.\d+\s/.test(l.t) && isHead(l.t) && re.test(l.t));
  if (i < 0) i = lines.findIndex(l => isHead(l.t) && re.test(l.t) && !/^SECTION\b/i.test(l.t));
  if (i < 0) i = lines.findIndex(l => isHead(l.t) && re.test(l.t));
  if (i < 0) return [];
  const out = [];
  for (let j = i + 1; j < lines.length && !isHead(lines[j].t); j++) out.push(lines[j].t);
  return out;
}
function isGeneric(text) { return /Versico|Firestone|Holcim|Johns ?Manville|\bGAF\b|Atlas Roofing|Hunter Panels|Basis-of-Design|comparable product by one of|approved equal/i.test(text); }
function genericSpec(lines, text) {
  const T = s => s.join(' ');
  const g = { layers: [], notes: [] };
  const fix = s => clean(noMark(s)).replace(/\bl(nsul)/g, 'I$1');
  // membrane
  const memA = T(article(lines, /EPDM|TPO|PVC|KEE|MEMBRANE ROOFING|SHEET ROOFING/i));
  const fam = /EPDM/i.test(memA + text.slice(0, 1500)) ? 'EPDM' : /TPO/i.test(memA) ? 'TPO' : /PVC|KEE/i.test(memA) ? 'PVC' : '';
  const fleece = /fleece[- ]?back/i.test(memA);
  const total = (/Total Membrane Thickness\s*:\s*(\d{2,3})\s*mil/i.exec(memA) || [])[1];
  const base = (/Membrane thickness\s*:\s*(\d{2,3})\s*mil/i.exec(memA) || /(\d{2,3})[- ]?mils?\b(?! thick\)?,? fleece)/i.exec(memA) || [])[1];
  const color = (/(?:Exposed Face )?Color\s*:\s*([A-Za-z]+)/i.exec(memA) || [])[1] || '';
  const wide = /ten[- ]f(oo|ee)t wide|10['’]?\s*(?:-?\s*foot|ft)?\s*wide/i.test(memA) ? "10' wide" : '';
  const fast = /flexible FAST|splatter|low-rise[^.]{0,40}urethane[^.]{0,40}(fabric|fleece)/i.test(text);
  const splat = /splatter/i.test(text);
  const mf = /mechanically fasten(ed)? (the )?(membrane|roofing)/i.test(T(article(lines, /MECHANICALLY FASTENED MEMBRANE/i))) || /MECHANICALLY FASTENED MEMBRANE ROOFING INSTALLATION/i.test(text);
  if (fam) {
    const white = /^white$/i.test(color);
    const nm = fam === 'EPDM' ? (fleece ? (white ? 'White ' : '') + 'FleeceBACK EPDM Membrane with FAT' : (white ? 'Sure-White' : 'Sure-Seal') + ' EPDM')
      : fam === 'TPO' ? (fleece ? 'FleeceBACK ' : '') + 'Sure-Weld TPO' : (fleece ? 'FleeceBACK ' : '') + 'Sure-Flex PVC';
    const mil = fleece && total ? total : base;
    let v = `${mil ? mil + ' mil ' : ''}${nm}${/Membrane/.test(nm) ? '' : ' membrane'}`;
    if (!fleece && color && !/white/i.test(color) && fam !== 'EPDM') v += ' (' + color.toLowerCase() + ')';
    if (mf) v += ' mechanically fastened';
    else if (fast || fleece) v += splat ? ' adhered with Flexible FAST splatter method' : ' adhered with Flexible FAST Adhesive';
    else if (/bonding adhesive/i.test(text)) v += ' fully adhered with bonding adhesive';
    g.mem = cap(v) + '.';
    if (!mil) g.notes.push('Membrane thickness not found in the spec.');
  }
  // part 3 attachment clauses
  const p3 = S => S.filter(Boolean).join(' ');
  const insInst = T(article(lines, /INSULATION INSTALLATION/i));
  const firstMf = /first layer[^.]{0,80}mechanical fasteners|mechanically fasten(ed)? (the )?(first|base|bottom) layer/i.test(insInst);
  const firstAdh = /first layer[^.]{0,80}adhesive/i.test(insInst) && !firstMf;
  const nextAdh = /subsequent layer[^.]{0,80}(adhesive)/i.test(insInst);
  const nextFull = /subsequent layer[^.]{0,80}full-spread/i.test(insInst) && !/subsequent layer[^.]{0,80}bead/i.test(insInst);
  const nextBead = /subsequent layer[^.]{0,80}bead/i.test(insInst) && !/subsequent layer[^.]{0,80}full-spread/i.test(insInst);
  const coverFast = /fasten cover boards/i.test(insInst);
  const coverAdh = /(set|adhere)[^.]{0,30}cover boards?[^.]{0,40}adhesive/i.test(insInst);
  const adhPhrase = splat ? 'adhered with Flexible FAST rig splatter method' : 'adhered with Flexible FAST Adhesive' + (nextFull ? ' (full spread)' : nextBead ? ' (bead applied)' : '');
  // substrate / thermal barrier board on the deck
  const sub = fix(T(article(lines, /SUBSTRATE BOARD|THERMAL BARRIER/i)));
  if (sub) {
    const th = thkOf(sub);
    const basis = /Securock/i.test(sub) ? 'USG Securock' : /DensDeck/i.test(sub) ? 'DensDeck Prime' : '';
    const subInst = T(article(lines, /SUBSTRATE BOARD INSTALLATION/i));
    g.layers.push({ pos: 0, label: 'Substrate Board', value: `${th ? th + '" ' : ''}DEXcell FA VSH Glass Mat Roof Board${basis ? ' (spec basis: ' + basis + ')' : ''}${/fasten/i.test(subInst) || /fasteners/i.test(sub) ? ' mechanically fastened to the deck' : ''}.` });
  }
  // vapor retarder
  const vr = fix(T(article(lines, /VAPOR RETARDER|VAPOR BARRIER|AIR BARRIER/i).length ? article(lines, /^(\d+(\.\d+)*\s*)?(VAPOR RETARDER|VAPOR BARRIER|AIR\/VAPOR BARRIER)$/i) : []));
  if (vr) {
    const self = /self-adher/i.test(vr);
    const mil = (/(\d{2})-mil/i.exec(vr) || [])[1];
    g.vb = self ? `VapAir Seal MD self-adhered to the ${sub ? 'substrate board' : 'roof deck'}` : /polyethylene|loose/i.test(vr) ? 'Polyethylene vapor retarder, loose laid with sealed laps' : 'Vapor barrier as specified';
    g.vb += '.';
    g.layers.push({ pos: 0.5, label: 'Vapor Barrier', value: g.vb });
  }
  // insulation
  const ins = fix(T(article(lines, /^(\d+(\.\d+)*\s*)?(ROOF )?INSULATION$/i)));
  if (ins) {
    const iso = /polyiso/i.test(ins);
    const psi = (/(\d{2})\s*psi/i.exec(ins) || [])[1];
    const nm = (psi ? psi + '-PSI ' : '') + (iso ? 'InsulBase Polyiso insulation' : 'insulation');
    const th = (/(?:total|overall)?[^.]{0,30}R-?value[^.]{0,30}?(\d{2}(?:\.\d)?)/i.exec(text) || [])[1];
    const two = /two or more layers|multiple layers|second layer|subsequent layer/i.test(insInst + ins);
    g.layers.push({ pos: 1, label: 'Insulation', value: `${nm}${firstMf ? ' mechanically fastened with Carlisle InsulFast fasteners and 3" insulation plates' : firstAdh ? ' ' + adhPhrase : ''}.` });
    if (two) g.layers.push({ pos: 2, label: 'Insulation', value: `${nm}${nextAdh ? ' ' + adhPhrase : ''}.` });
    if (/tapered/i.test(ins)) { const sl = (/(\d\/\d+)\s*inch(?:es)?\s*per\s*12\s*inches|(\d\/\d+)\s*["”]?\s*per\s*(?:foot|ft)/i.exec(ins) || []); g.layers.push({ pos: 3, label: 'Tapered Insulation', value: `Tapered InsulBase Polyisocyanurate insulation${sl[1] || sl[2] ? ' (' + (sl[1] || sl[2]) + '" per foot minimum slope)' : ''}${nextAdh ? ' ' + adhPhrase : ''}.` }); }
    if (th) g.rval = th;
    else g.notes.push('Insulation thickness or R-value not given in the spec; check the drawings.');
  }
  // cover board (often under "Insulation Accessories")
  const acc = fix(T(article(lines, /INSULATION ACCESSORIES|COVER BOARD/i)));
  const cm = /Cover Board\s*:([^]*?)(?=Protection Mat|Walkway|$)/i.exec(acc);
  if (cm) {
    const c = cm[1]; const th = thkOf(c);
    const hd = /\bHD\b|high[- ]density/i.test(c) && !/gypsum/i.test(c);
    const basis = /Securock/i.test(c) ? 'USG Securock' : /DensDeck/i.test(c) ? 'DensDeck Prime' : '';
    const att = coverAdh || (fleece && (fast || splat)) ? ' ' + adhPhrase : coverFast ? ' attached per FM RoofNav for the specified wind rating' : '';
    g.layers.push({ pos: 4, label: 'Cover Board', value: `${th ? th + '" ' : ''}${hd ? 'SecurShield HD' : 'DEXcell FA VSH Glass Mat Roof Board'}${basis ? ' (spec basis: ' + basis + ')' : ''}${att}.` });
  }
  // edge, coping, walkways, hail
  const aux = fix(text);
  const em = /Roof edge system[^:]{0,20}:\s*([^.]*(?:\.\d+[^.]*)*)/i.exec(aux) || /(SecurEdge[^.]*)/i.exec(aux);
  if (em) g.edge = cap(em[1]).replace(/\.?$/, '.');
  const co = /Coping\s*:\s*([^.;]*)/i.exec(aux);
  if (co) { const c = co[1].replace(/\s+with\b[\s\S]*$/i, '').replace(/,\s*/, ' '); g.coping = cap(c).replace(/\.?$/, '.') + (/SecurEdge|Carlisle/i.test(c) ? '' : ' By others, not part of the Carlisle system.'); }
  if (/walkway pads?/i.test(aux)) g.walk = 'Carlisle Pressure-Sensitive Walkway Pads' + (/factory-applied tape/i.test(aux) ? ' with factory-applied tape' : '') + '.';
  const hail = /hail up to (?:and including )?(\d(?:\.\d+)?)\s*(?:inch|")/i.exec(aux);
  if (hail) { const add = /additional (\d) inch[^.]{0,60}flexible FAST/i.exec(aux); g.hail = `Up to ${hail[1]}" diameter` + (add ? ` (${+hail[1] + +add[1]}" with Flexible FAST)` : '') + '.'; }
  const nol = /no dollar limit|\bNDL\b|\bNOL\b/i.test(aux);
  g.warrNote = nol ? 'No dollar limit.' : '';
  g.layers.sort((a, b) => a.pos - b.pos);
  return g;
}

// A whole project manual: keep only the Division 07 roofing sections
// (07 5x membrane roofing, 07 22 roof insulation, 07 26 vapor retarders, 07 62 flashing, 07 71/72 roof specialties).
const ROOF_SEC = /^07\s?(5\d|22|26|62|71|72)/;
function roofSections(lines) {
  const secRe = /^SECTION\s+(\d{2})\s?(\d{2})\s?(\d{2})(\.\d+)?\b\s*[-–:]?\s*(.*)$/;
  const heads = [];
  lines.forEach((l, i) => { const m = secRe.exec(l.t); if (m) heads.push({ i, num: `${m[1]} ${m[2]} ${m[3]}${m[4] || ''}`, title: clean(m[5]) }); });
  const nums = [...new Set(heads.map(h => h.num))];
  // a manual has several sections from other divisions, each closed by END OF SECTION
  const ends = lines.filter(l => /^END OF SECTION/i.test(l.t)).length;
  if (nums.length < 3 || ends < 2 || nums.filter(n => !/^07/.test(n)).length < 1 || !nums.some(n => /^07 5\d/.test(n))) return null;
  const keep = [], found = new Map();
  let cur = '';
  lines.forEach((l, i) => {
    const h = heads.find(x => x.i === i);
    if (h) { cur = h.num; if (ROOF_SEC.test(cur) && !found.has(cur)) found.set(cur, h.title); }
    if (ROOF_SEC.test(cur)) keep.push(l);
    if (/^END OF SECTION/i.test(l.t)) cur = '';
  });
  return { lines: keep, sections: [...found].map(([n, t]) => n + (t ? ' ' + t.replace(/\s*-\s*$/, '') : '')) };
}

// Code and insurer requirements and anything on top of the membrane
function requirements(text) {
  const t = text.split('\n').filter(l => !/NOTE TO SPECIFIER|Retain the|only if (the )?building is FM|Select required/i.test(l)).join('\n');
  const r = {};
  let fm = '';
  for (const m of t.matchAll(/(?:FM|Factory Mutual|FMRC)[^.\n]{0,160}?\b(?:Class\s*)?(?:1|I)A?\s*-\s*(\d{2,3})\b/gi)) { const n = +m[1]; if (n >= 60 && n % 15 === 0) { fm = String(Math.max(n, +fm || 0)); } }
  if (fm) r.fm = `FM Global Class 1-${fm} roof assembly (FM 4470), installed per the FM RoofNav listing.`;
  const ul = /\bUL\b[^.\n]{0,60}?Class\s*(A|B|C)\b/i.exec(t) || /Class\s*(A|B|C)\b[^.\n]{0,40}\bUL\b/i.exec(t);
  if (ul) r.ul = `UL 790 / ASTM E108 Class ${ul[1].toUpperCase()} fire rating${/slope/i.test(t.slice(ul.index, ul.index + 200)) ? ' for the slopes indicated' : ''}.`;
  const num = s => s.replace(/^-?/, '-');
  const up = [];
  const zone = { field: 'Zone 1 (field)', perimeter: 'Zone 2 (perimeter)', corner: 'Zone 3 (corners)' };
  for (const k of Object.keys(zone)) { const m = new RegExp(k + '[^.\\n:]{0,40}?:?\\s*(-?\\s?\\d{2,3}(?:\\.\\d+)?)\\s*(?:lbf\\s*\\/\\s*sq\\.?\\s*ft|psf|lb\\/ft)', 'i').exec(t); if (m) up.push(`${zone[k]} ${num(m[1].replace(/\s/g, ''))} psf`); }
  if (!up.length) for (const m of t.matchAll(/Zone\s*(\d['’]?)\s*[=:]?\s*(-?\s?\d{2,3}(?:\.\d+)?)\s*(?:psf|lbf)/gi)) up.push(`Zone ${m[1]} ${num(m[2].replace(/\s/g, ''))} psf`);
  if (up.length) r.uplift = up.join('; ') + '.';
  else if (/ASCE[- ]?7[^.\n]{0,80}uplift|uplift[^.\n]{0,80}ASCE[- ]?7/i.test(t)) r.uplift = 'Per ASCE 7 for the building location and exposure (pressures not listed in the spec; get them from the engineer).';
  const ob = [];
  const has = re => { const m = re.exec(t); return m && !/remove|existing|ANSI|SPRI|only available|not (be )?(used|permitted)/i.test(t.slice(Math.max(0, m.index - 80), m.index + 40)); };
  if (has(/vegetat(ive|ed) roof|green roof|garden roof|growing medium|planting medium|roof garden/i)) ob.push('Green roof (vegetated) system');
  if (has(/\bpavers?\b(?! walkway)|paver pedestal|pedestal pavers?/i)) ob.push(/pedestal/i.test(t) ? 'Pavers on pedestals' : 'Pavers');
  if (has(/synthetic turf|artificial turf|\bturf\b/i)) ob.push('Synthetic turf');
  if (has(/(stone|river rock|gravel) ballast|ballast(ed)? (roof|system|assembly)|ballast(?:ed)? at \d+/i)) ob.push('Stone ballast');
  if (ob.length) r.overburden = ob.join('; ') + ' over the membrane. Carlisle must review the overburden; a protection layer or root barrier may be required.';
  return r;
}

/* warranty length: "Warranty Period: Thirty (30) years", "20-year warranty", "Duration: 25 Years" */
const NUMW = { ten: 10, fifteen: 15, twenty: 20, 'twenty-five': 25, 'twenty five': 25, thirty: 30 };
function yearsOf(text) {
  const t = String(text || '');
  const m = /Duration\s*:\s*(\d{1,2})\s*Years?/i.exec(t)
    || /Warranty (?:Period|Term|Duration)\s*:?[^.\n]{0,30}?\(?(\d{1,2})\)?\s*[- ]?years?/i.exec(t)
    || /(\d{1,2})\)?[- ]years?\b[^.\n]{0,40}warrant/i.exec(t)
    || /warrant[^.\n]{0,60}?\(?(\d{1,2})\)?[- ]years?\b/i.exec(t);
  if (m) return m[1];
  const w = /Warranty (?:Period|Term|Duration)\s*:?\s*(ten|fifteen|twenty[- ]five|twenty|thirty)\b/i.exec(t) || /\b(ten|fifteen|twenty[- ]five|twenty|thirty)[- ]years?\b[^.\n]{0,40}warrant/i.exec(t);
  return w ? String(NUMW[w[1].toLowerCase().replace(/\s+/, ' ')] || NUMW[w[1].toLowerCase()] || '') : '';
}
/* Carlisle's minimum membrane thickness for the warranty length (EPDM 90-mil, TPO/PVC 80-mil for 25-30 years) */
function minMil(fam, years) { const y = +years || 0; return y >= 25 ? (fam === 'EPDM' ? 90 : 80) : y >= 20 ? 60 : 0; }
function fixMil(v, years, notes) {
  const mm = ASM && ASM.membraneOf ? ASM.membraneOf(v) : {};
  const fam = mm.fam || (/EPDM/i.test(v) ? 'EPDM' : /TPO/i.test(v) ? 'TPO' : /PVC|KEE/i.test(v) ? 'PVC' : '');
  const need = minMil(fam, years);
  if (!need || /fleece/i.test(v)) return v;
  const m = /(\d{2,3})(\s*[- ]?\s*mils?)\b/i.exec(v);
  if (m && +m[1] >= need) return v;
  if (m) { notes.push(`The spec calls for ${m[1]}-mil ${fam}, but a ${years}-year Carlisle warranty needs ${need}-mil. The letter uses ${need}-mil.`); return v.replace(m[0], need + '-mil'); }
  notes.push(`Membrane thickness not stated in the spec; a ${years}-year Carlisle warranty needs ${need}-mil, so the letter uses ${need}-mil.`);
  return need + '-mil ' + v.charAt(0).toLowerCase() + v.slice(1);
}
function specToLetter(lines, fileName) {
  const all = lines;
  const man = roofSections(lines);
  if (man) lines = man.lines;
  lines = lines.map(l => ({ ...l, t: l.t.replace(/\bl(nsul)/g, 'I$1') }));
  // drop running page headers and footers (PDF): short lines repeated on many pages
  const cnt = new Map(); for (const l of lines) cnt.set(l.t, (cnt.get(l.t) || 0) + 1);
  const pageish = t => /^(page\s*)?\d+(\s*(of|\/)\s*\d+)?$|^\d{2}\s?\d{2}\s?\d{2}(\.\d+)?\s*-\s*\d+$/i.test(t);
  lines = lines.filter(l => !(l.t.length < 100 && (cnt.get(l.t) >= 3 && !/^[A-Z]\.|^\d+\./.test(l.t)) || pageish(l.t)));
  const text = noMark(lines.map(l => l.t).join('\n'));
  const S = sentences(lines.map(l => ({ t: noMark(l.t) })));
  const info = man ? projectInfo(all.slice(0, Math.max(1, all.findIndex(l => /^SECTION\s+\d{2}/i.test(l.t)))).concat(all.slice(0, 60)), fileName) : projectInfo(lines, fileName);
  const notes = [];
  if (man) notes.push('Read the Division 07 roofing sections of the project manual: ' + man.sections.join('; ') + '.');

  // products named anywhere in the spec
  const found = new Map();
  const boiler = /may be (applied|used)|such as|for example|\bor equal\b|acceptable substrates|insulation attachment into|for use with|used with|used for|related sections?/i;
  const info2 = s => (thkOf(s) ? 2 : 0) + (/mechanically|adhered|fastened|bead|loose/i.test(s) ? 2 : 0) + (s.length > 30 && s.length < 260 ? 1 : 0);
  for (const s of S) {
    if (boiler.test(s)) continue;
    let txt = s;
    for (const p of ASM.CAT) if (p.re.test(txt)) {
      const cur = found.get(p.id);
      if (!cur || info2(s) > info2(cur.s)) found.set(p.id, { p, s });
      txt = txt.replace(p.re, ' ');
    }
  }
  const has = id => found.has(id);
  const prods = [...found.values()];

  // membrane
  let best = null, bs = -1;
  for (const s of S) {
    if (!/\d{2,3}\s*[- ]?\s*mil/i.test(s) || !/EPDM|TPO|PVC|KEE|Sure-?\s?(White|Seal|Weld|Flex|Tough)|FleeceBACK|membrane/i.test(s)) continue;
    if (/warranty is only available|^-|ASTM D 751|Thickness over Scrim/i.test(s)) continue;
    let sc = 0;
    if (/mechanically|adhered|fastened|installed to|VELCRO|ballast/i.test(s)) sc += 3;
    if (/fastened|adhered/i.test(s)) sc += 1;
    if (/RetroDriller|HP-X|HP Fastener|Piranha|Polymer|Seam Plate|FAST/i.test(s)) sc += 1;
    if (/membrane/i.test(s)) sc += 2;
    if (/^(Furnish|Install|Membrane)/i.test(s)) sc += 1;
    if (/-mil/i.test(s)) sc += 1;
    if (sc > bs) { bs = sc; best = s; }
  }
  const secFam = /07 ?54 ?23|\bTPO\b/i.test(text.slice(0, 600)) ? 'TPO' : /07 ?54 ?19|\bPVC\b/i.test(text.slice(0, 600)) ? 'PVC' : /07 ?53 ?00|EPDM/i.test(text.slice(0, 600)) ? 'EPDM' : '';
  const memText = best || '';
  const mm = ASM.membraneOf(memText + ' ' + (memText ? '' : text));
  if (!mm.fam && secFam) mm.fam = secFam;
  let memVal = '';
  const colorLine = (/(?:Exposed Face )?Color\s*:\s*(White|Black|Gray|Grey|Tan)/i.exec(text) || [])[1];
  if (colorLine) mm.color = /white/i.test(colorLine) ? 'White' : /gr/i.test(colorLine) ? 'Gray' : /tan/i.test(colorLine) ? 'Tan' : 'Black';
  const placement = (/MEMBRANE PLACEMENT AND ATTACHMENT\s*\(([^)]+)\)/i.exec(text) || [])[1] || '';
  const secure = S.find(s => /^Secure the membrane/i.test(s));
  if (memText && /mechanically|adhered|fastened|installed to|VELCRO/i.test(memText)) {
    memVal = memText.replace(/^(Install|Furnish|Provide)\s+/i, '');
  } else {
    const mil = mm.mil || (/(\d{2,3})\s*[- ]?\s*mil/i.exec(memText) || [])[1] || '';
    const nm = `${mil ? mil + '-mil ' : ''}${mm.fleece ? 'FleeceBACK ' + (mm.rl ? 'RL ' : mm.afx ? 'AFX ' : '') : ''}${mm.fam === 'EPDM' ? (mm.color === 'White' ? 'Sure-White EPDM' : /Sure-Tough/i.test(memText) ? 'Sure-Tough EPDM' : 'Sure-Seal EPDM') : mm.fam === 'TPO' ? (mm.color && mm.color !== 'White' ? mm.color + ' ' : 'White ') + 'Sure-Weld TPO' : mm.fam === 'PVC' ? 'Sure-Flex ' + (mm.kee ? 'KEE HP' : 'PVC') : 'single-ply'} membrane`;
    let how = '';
    if (mm.rl || /RapidLock/i.test(placement)) { const rb = prods.find(x => /RL|RapidLock/.test(x.p.name) && (x.p.art === 'ins')); how = 'installed to the ' + (rb ? rb.p.name.replace(/RapidLock/, 'RL') + ' (RapidLock) board' : 'RapidLock (RL) board') + ' with the VELCRO Brand Securable Solution technology'; }
    else if (/mechanical/i.test(placement) || mm.att === 'mf') how = secure ? 'mechanically fastened ' + secure.replace(/^Secure the membrane\s*/i, '').replace(/,?\s*centered over[\s\S]*$/i, '') : 'mechanically fastened';
    else if (mm.fleece) { const sp = (/(\d+)\s*(?:["”″]|-?inch(?:es)?)?\s*(?:o\.?c|on[- ]center)[^.]{0,20}bead/i.exec(text) || [])[1]; how = 'adhered with Flexible FAST Adhesive' + (sp ? ` at ${sp}" on center bead spacing` : ''); }
    else if (/adhered/i.test(placement)) how = 'fully adhered with bonding adhesive';
    if (!how) {
      // no attachment sentence near the membrane: weigh what the rest of the spec talks about
      const cnt = re => (text.match(re) || []).length;
      const mfHits = cnt(/mechanically[- ](?:fastened|attached)|seam fastening plates?|seam plates?|piranha|HP-X\b|perimeter (?:half )?sheets?|half[- ]sheets?|\bRUSS\b|induction weld/gi);
      const adHits = cnt(/fully[- ]adhered|bonding adhesive|adhered (?:roofing )?system|membrane adhesive|Flexible FAST|Aqua Base|Cav-?Grip/gi);
      if (mfHits >= 2 && mfHits > adHits) how = 'mechanically fastened';
      else if (adHits >= 2 && adHits > mfHits) how = 'fully adhered';
    }
    memVal = nm + (how ? ' ' + how : '');
    if (!mil) notes.push('Membrane thickness not found in the spec.');
  }
  memVal = cap(clean(memVal.replace(/0c\b/g, ' oc').replace(/at at/g, 'at'))).replace(/\.?$/, '.');

  // layers
  const sd = systemDesign(lines);
  const areas = [];
  if (sd.length) {
    for (const a of sd) {
      const fields = [];
      for (const l of a.layers.slice().reverse()) fields.push({ label: COVER.test(l.type) ? 'Cover Board' : /barrier|gypsum|DEXcell|DensDeck/i.test(l.type) && a.layers.indexOf(l) === 0 && a.layers.length > 1 ? 'Thermal Barrier' : 'Insulation', value: layerValue(l) });
      areas.push({ title: a.title, deck: a.deck, fields });
    }
  } else {
    const ins = prods.filter(x => x.p.art === 'ins' || x.p.art === 'tb');
    const hd = ins.some(x => /sshd|ibhd|hprb/.test(x.p.id));
    const fields = [];
    const val = x => {
      const s = x.s.replace(/^(Install|Furnish|Provide|Apply)\s+/i, '');
      const i = s.search(x.p.re);
      let st = i;
      const pre = s.slice(Math.max(0, i - 25), i);
      const tm = /(\d+\s*\d*\/\d+|\d+(?:\.\d+)?)\s*(?:["”″]|-?\s*inch(?:es)?)\s*(?:thick\s*)?$/i.exec(pre);
      if (tm) st = i - (pre.length - tm.index);
      if (/tapered/i.test(pre)) st = Math.min(st, s.lastIndexOf('Tapered', i));
      return cap(s.slice(Math.max(0, st))).replace(/\.?$/, '.');
    };
    const tops = [], mids = [], bots = [];
    for (const x of ins) {
      const isHd = /sshd|ibhd|hprb/.test(x.p.id);
      if (isHd) tops.push({ label: 'Cover Board', value: val(x) });
      else if (x.p.art === 'tb') (hd || !ins.some(y => y.p.art === 'ins') ? (hd ? bots : tops) : tops).push({ label: hd ? 'Thermal Barrier' : 'Cover Board', value: val(x) });
      else mids.push({ label: 'Insulation', value: val(x) });
    }
    fields.push(...tops, ...mids, ...bots);
    areas.push({ title: info.area || 'Roof Area', deck: '', fields });
    if (!ins.length) notes.push('No insulation or cover board products found. Add them below.');
  }

  // vapor barrier, primer, deck, edge, height, warranty
  const vb = prods.filter(x => x.p.art === 'vb');
  const vbVal = vb.map(x => { const m = /(self-adhered|adhered|mechanically[^.,;]*|loose[- ]laid)[^.;]{0,40}/i.exec(x.s); return x.p.name + (m ? ' ' + lowerFirst(m[0]) : ''); }).join(' or ');
  const prim = prods.filter(x => x.p.art === 'cpa' && /primer|cav-?grip|ccw/i.test(x.p.name)).map(x => x.p.name.replace(/ Adhesive \/ Primer$/, ' Primer'));
  let deck = '';
  const dl = lines.find(l => /^Deck\s*:/i.test(l.t));
  if (dl) deck = dl.t.replace(/^Deck\s*:\s*/i, '');
  if (!deck) { const m = /(?<![a-z])(?:minimum\s+)?(?:\d+[- ]gauge\s+)?(?:\d+\s*\d*\/?\d*["”]?\s*(?:thick\s*)?)?(?:existing\s+)?(?:structural\s+)?(steel|concrete|plywood|wood plank|wood|gypsum|lightweight insulating concrete|cementitious wood fiber|tectum|fiberglass panel|metal)\s+(?:roof\s+)?deck(?:ing)?/i.exec(text); if (m && !/related|section|05 31|ASTM|\bor\s*$|into\s*$/i.test(text.slice(Math.max(0, m.index - 40), m.index)) && !/^s\b/.test(text.slice(m.index + m[0].length))) deck = m[0]; }
  if (!deck && /purlin/i.test(text)) deck = 'Existing structural purlins (metal roof retrofit)';
  const edge = /SecurEdge|edge metal (system )?must be|supplied by,? Carlisle/i.test(text);
  const hm = /building height[^.\n]{0,25}?(\d+\s*(?:feet|ft|’|')[^.\n]{0,10})/i.exec(text) || /elevation\s+(\d+\s*[’']\s*[-–]?\s*\d*\s*[”"]?)/i.exec(text);
  const years = yearsOf(text);
  const mph = (/(\d{2,3})\s*[- ]?mph/i.exec(text) || [])[1] || '';
  if (!years) notes.push('Warranty length not found in the spec.');
  if (!deck) notes.push('Deck type not found in the spec.');

  // generic architect specs: describe layers by type, not by Carlisle product
  const gen = !sd.length && isGeneric(text) ? genericSpec(lines, text) : null;
  if (gen) {
    if (gen.mem) memVal = gen.mem;
    if (gen.layers.length) areas.splice(0, areas.length, { title: info.area || 'Roof Area', deck: '', fields: gen.layers.slice().reverse().map(l => ({ label: l.label, value: l.value })) });
    for (let i = notes.length - 1; i >= 0; i--) if (/^No insulation|^Membrane thickness/.test(notes[i])) notes.splice(i, 1);
    notes.push(...gen.notes);
    if (!info.project) notes.unshift('Project name not found in the spec. Type it in above.');
  }
  const req = requirements(text);
  if (memVal && years) memVal = cap(fixMil(memVal, years, notes));
  const options = areas.map(a => {
    const f = [];
    if (hm) f.push({ label: 'Building Height', value: 'Approximately ' + clean(hm[1]).replace(/[.,]$/, '').replace(/^approximately\s+/i, '').replace(/\s+(tall|high)$/i, '') + ' tall.' });
    if (req.uplift) f.push({ label: 'Uplift Pressures', value: req.uplift });
    if (req.fm) f.push({ label: 'FM Approval', value: req.fm });
    if (req.ul) f.push({ label: 'Fire Rating', value: req.ul });
    if (gen && gen.edge) f.push({ label: 'Edge Metal', value: gen.edge + (/SecurEdge/i.test(gen.edge) ? ' Supplied by Carlisle and included in the warranty.' : '') });
    else if (edge) f.push({ label: 'Edge Metal', value: 'Edge metal system must be purchased from, and supplied by, Carlisle to qualify for the requested warranty.' });
    if (gen && gen.coping) f.push({ label: 'Coping', value: gen.coping });
    f.push({ label: 'Membrane', value: memVal });
    if (req.overburden) f.push({ label: 'Overburden', value: req.overburden });
    f.push(...a.fields);
    if (gen && gen.vb) { /* already placed in the layer order */ }
    else if (vbVal) f.push({ label: 'Vapor Barrier', value: cap(vbVal).replace(/\.?$/, '.') });
    if (prim.length) f.push({ label: 'Primer', value: prim.join(' or ') + '.' });
    f.push({ label: 'Deck', value: gen && /^steel (roof )?deck$/i.test(clean(deck)) && !a.deck ? '22-gauge or heavier steel deck.' : cap(a.deck || deck || 'As indicated on the Contract Drawings').replace(/\.?$/, '.') });
    if (gen && gen.walk) f.push({ label: 'Walkways', value: gen.walk });
    if (gen && gen.hail) f.push({ label: 'Hail Coverage', value: gen.hail });
    return { title: a.title || (areas.length > 1 ? 'Roof Area' : 'Assembly'), fields: f, warranty: { years, mph } };
  });
  return {
    src: 'spec', date: '', attn: [], project: info.project, location: info.location, options,
    warranty: { years, mph }, closing: '', signer: '', notes,
    raw: text.slice(0, 20000), text,
  };
}

/* ---------- 2b. Carlisle RADIUS Roof Configurator PDF -> letter-shaped object ---------- */
// Table "COMPONENT | MATERIAL | ATTACHMENT & PLATE" (pdf.js lines with x positions, from ASM.toLines).
function isConfigurator(text) { return /RADIUS Roof Configurator|S\s?Y\s?S\s?T\s?E\s?M\s+A\s?S\s?S\s?E\s?M\s?B\s?L\s?Y\s+D\s?E\s?T\s?A\s?I\s?L\s?S/i.test(text); }
function configToLetter(lines, fileName) {
  const unsp = t => /^(?:[A-Z&#] )+[A-Z&#]$/.test(t.trim()) ? t.replace(/(?<=\S) (?=\S)/g, '').replace(/  +/g, ' ') : t;
  const T = l => l.segs.map(s => unsp(s.str)).join(' ');
  const text = noMark(lines.map(T).join('\n'));
  const hi = lines.findIndex(l => /COMPONENT/.test(T(l).replace(/\s/g, '')) && /MATERIAL/.test(T(l).replace(/\s/g, '')));
  const hdr = hi >= 0 ? lines[hi].segs : [];
  const colX = re => { const sg = hdr.find(sg => re.test(sg.str.replace(/\s/g, ''))); return sg ? sg.x : 0; };
  const matX = colX(/MATERIAL/) || 200, attX = colX(/ATTACHMENT/) || 390;
  // job block: label line followed by value lines
  const job = {}; let key = '';
  for (const l of lines.slice(0, hi >= 0 ? hi : 40)) {
    const t = clean(T(l));
    if (/^(JOB NAME|JOB ADDRESS|CITY, STATE|DESIGN NAME|CREATED BY|CREATED DATE|PROJECT NAME|BUILDING HEIGHT|WARRANTY|WIND SPEED)$/i.test(t)) { key = t.toUpperCase(); job[key] = ''; continue; }
    if (/^S\s?Y\s?S\s?T\s?E\s?M/i.test(t)) { key = ''; continue; }
    if (key && job[key] !== undefined && t && !/Configurator/i.test(t)) job[key] = clean((job[key] + ' ' + t));
  }
  const rows = []; let cur = null;
  for (const l of lines.slice(hi + 1)) {
    if (/informational and visualization purposes/i.test(T(l))) break;
    const lab = l.segs.filter(sg => sg.x < matX - 20).map(sg => sg.str).join(' ').trim();
    if (lab && /^[A-Z][A-Z #\/&0-9-]+$/.test(lab)) { cur = { comp: lab, mat: [], att: [] }; rows.push(cur); }
    if (!cur) continue;
    for (const sg of l.segs) { if (sg.x >= attX - 15) cur.att.push(sg.str); else if (sg.x >= matX - 15) cur.mat.push(sg.str); }
  }
  const kv = (arr, re) => { for (const t of arr) for (const part of t.split('|')) { const m = re.exec(part); if (m) return clean(m[1]); } return ''; };
  const attPhrase = (att, membrane) => {
    const a = att.map(t => noMark(t)).join(' | ');
    const fast = (/([A-Za-z0-9\- ]*?Fasteners?)\b/.exec(att[0] || '') || [])[1];
    const plate = kv(att, /Plate\s*:\s*(.+)/i), spc = kv(att, /(?:Spacing|Fastener Spacing|o\.c\.?)\s*:\s*(.+)/i), len = kv(att, /Length\s*:\s*(.+)/i);
    if (fast && !/adhesive/i.test(att[0] || '')) return `mechanically fastened with Carlisle ${clean(fast).replace(/^Carlisle\s+/i, '').replace(/Fastener$/i, 'Fasteners')}${plate ? ' and ' + plate.replace(/Plate$/i, 'Plates') : ''}${spc ? ' at ' + spc + (/o\.?c/i.test(spc) ? '' : ' o.c.') : ''}`;
    if (/splatter/i.test(a)) return `adhered with ${clean(att[0])} (splatter)`;
    if (/bead|ribbon/i.test(a)) return `adhered with ${clean(att[0])}${spc ? ' at ' + spc : ''}`;
    if (/self[- ]adhered/i.test(a)) return 'self-adhered';
    if (/loose/i.test(a)) return 'loose laid';
    if (/velcro|hook|rapidlock/i.test(a)) return 'installed with the VELCRO Brand Securable Solution technology';
    if (/adhesive|primer|bonding/i.test(a)) return `adhered with ${clean(att[0])}`;
    return clean(att.join(' ')).toLowerCase();
  };
  const fields = [];
  let mem = null, deck = '';
  for (const r of rows) {
    const name = noMark(clean(r.mat[0] || '')); const rest = r.mat.slice(1);
    if (!name || /^No\s/i.test(name)) continue;
    const C = r.comp.toUpperCase();
    if (/^DECK/.test(C)) { deck = name; continue; }
    if (/MEMBRANE/.test(C)) {
      const mil = kv(rest, /Thickness \(mil\)\s*:\s*(\d+)/i), w = kv(rest, /Width\s*:\s*([\d'".]+)/i), col = kv(rest, /Color\s*:\s*(\w+)/i);
      const colr = col ? col.charAt(0) + col.slice(1).toLowerCase() : '';
      const nm = /TPO|PVC|KEE/i.test(name) && colr && !new RegExp(colr, 'i').test(name) ? colr + ' ' + name : name;
      mem = { label: 'Membrane', value: cap(`${mil ? mil + '-mil ' : ''}${nm}${w ? ` [${w} wide sheets]` : ''} ${attPhrase(r.att, true)}`).replace(/\.?$/, '.') };
      fields.push(mem); continue;
    }
    const th = kv(rest, /Thickness(?: \(in\))?\s*:\s*([^|]+)/i), bs = kv(rest, /Board Size\s*:\s*([^|]+)/i);
    const label = /COVER/.test(C) ? 'Cover Board' : /INSUL/.test(C) ? 'Insulation' : /VAPOR|AIR/.test(C) ? 'Vapor Barrier' : /THERMAL/.test(C) ? 'Thermal Barrier' : /SUBSTRATE/.test(C) ? 'Substrate Board' : cap(C.toLowerCase());
    const tTxt = th && !/tapered/i.test(th) ? th.replace(/"?$/, '"') + ' ' : /tapered/i.test(th) && !/tapered/i.test(name) ? 'Tapered ' : '';
    fields.push({ label, value: cap(`${tTxt}${name}${bs ? ` [${bs.replace(/\s/g, '')} boards]` : ''} ${attPhrase(r.att)}`).replace(/\.?$/, '.') });
  }
  const years = (/(\d{1,2})[- ]?Year/i.exec(job.WARRANTY || '') || /(\d{1,2})[- ]year[^.\n]{0,40}warrant/i.exec(text) || /Warranty[^\n]{0,40}?(\d{1,2})\s*(?:-\s*)?(?:Year|Yr)/i.exec(text) || [])[1] || '';
  const mph = (/(\d{2,3})/.exec(job['WIND SPEED'] || '') || /(\d{2,3})\s*[- ]?mph/i.exec(text) || /Wind Speed[^\d\n]{0,20}(\d{2,3})/i.exec(text) || [])[1] || '';
  const hgt = (/(\d+(?:\.\d+)?)/.exec(job['BUILDING HEIGHT'] || '') || /Building Height[^\d\n]{0,20}(\d+(?:\.\d+)?)/i.exec(text) || [])[1] || '';
  const f = [];
  if (hgt) f.push({ label: 'Building Height', value: `Approximately ${hgt}' tall.` });
  f.push(...fields);
  f.push({ label: 'Deck', value: cap(deck || 'As indicated on the Contract Drawings').replace(/\.?$/, '.') });
  const notes = ['Read a Carlisle RADIUS configurator.'];
  if (!hgt) notes.push('Building height is not in the configurator: type it in below.');
  if (!mph) notes.push('Wind speed is not in the configurator: type it in below.');
  return {
    src: 'spec', date: '', attn: [], project: job['JOB NAME'] || (fileName || '').replace(/\.pdf$/i, ''), location: [job['JOB ADDRESS'], job['CITY, STATE']].filter(Boolean).join(', '),
    options: [{ title: 'Assembly', fields: f, warranty: { years, mph } }], warranty: { years, mph }, closing: '', signer: '', notes, raw: text.slice(0, 20000), text,
  };
}

/* ---------- 3. The assembly as a letter ---------- */
// Laid out like a Carlisle assembly letter (Gerard's Baldwin HS example, Jan 2026), on Coastal letterhead,
// with Carlisle's wording and no signature block.
const LETTER = {
  ack: 'This letter acknowledges the following roofing system is considered for issuance of warranty by Carlisle SynTec Systems.',
  uplift: 'Submitted for inclusion with this letter, are project specific uplift pressures that the roof system is to resist:',
  zones: 'Please note that additional perimeter zone width enhancements may be required based on project considerations for compliance with building code and/or insurance requirements.',
  intent: 'This roof assembly is not intended to modify, negate, or alter requirements as dictated by the contract documents, mandated per applicable building code, or the building owner\u2019s insurer. Unless approved by the Architect/Consultant of record, project specific roof system enhancements, exceeding those outlined in the assembly, are to be complied with.',
  enh: 'System enhancements pertaining, but not limited, to membrane thickness, insulation type and thickness, flashing height, slope requirements and membrane terminations [beyond those required by Carlisle] are to be complied with when specified unless approved by the Architect / Consultant. These conditions are considered above and beyond the scope of Carlisle review and take precedence.',
  contact: 'If you have any question or need any additional information, feel free to contact our office.',
  notCarlisle: 'This is NOT a Carlisle generated assembly, this should only be used for bidding.',
};
function letterBlocks(L, opts) {
  const o = opts || {};
  const B = [];
  const opts2 = o.only ? L.options.filter((_, i) => o.only.includes(i)) : L.options;
  const upF = opts2.map(op => op.fields.find(f => /^uplift/i.test(f.label))).find(Boolean);
  const upV = upF && /zone|psf/i.test(upF.value) && !/not listed/i.test(upF.value) ? clean(upF.value).replace(/\.$/, '') : '';
  B.push({ k: 'date', t: o.date || L.date || '' });
  const attn = (o.attn && o.attn.length ? o.attn : L.attn || []).filter(Boolean);
  if (attn.length) B.push({ k: 'attn', lines: attn.map(t => t.toUpperCase()) });
  B.push({ k: 're', lines: [L.project || '', L.location || ''].filter(Boolean) });
  B.push({ k: 'p', t: 'To Whom It May Concern:' });
  B.push({ k: 'p', t: LETTER.ack + (upV ? ' ' + LETTER.uplift : '') });
  if (upV) B.push({ k: 'center', t: upV });
  B.push({ k: 'p', t: LETTER.zones });
  for (const op of opts2) {
    if (opts2.length > 1 || (op.title && !/^(assembly|roof area)$/i.test(op.title))) B.push({ k: 'h', t: op.title });
    B.push({ k: 'fields', rows: op.fields.filter(f => !(upV && f === upF) && clean(f.value)).map(f => ({ label: f.label, value: clean(f.value) })) });
  }
  B.push({ k: 'p', t: LETTER.intent });
  B.push({ k: 'p', t: LETTER.enh });
  const y = o.years || L.warranty.years, m = o.mph || L.warranty.mph;
  B.push({ k: 'p', t: `Upon final inspection and acceptance by a Carlisle Field Service Representative, Carlisle will issue a ${y ? y + '-year warranty' : 'Carlisle warranty'}${m ? ' with ' + m + '-MPH wind speed coverage' : ''}. Unless purchased or supplied through Carlisle, please note that performance, integrity, and impact of products by others is not included under coverage of the Carlisle Warranty.` });
  B.push({ k: 'p', t: LETTER.contact });
  B.push({ k: 'b', t: LETTER.notCarlisle });
  return B;
}
const footerText = c => [c.company || 'Coastal Specified Products', c.addr, c.phone && 'Phone: ' + c.phone, c.email].filter(Boolean).join('    ');

async function assemblyPdf(PDFLib, L, opts) {
  const o = opts || {}, c = o.contact || {};
  const { PDFDocument, StandardFonts, rgb } = PDFLib;
  const doc = await PDFDocument.create();
  const F = await doc.embedFont(StandardFonts.TimesRoman), FB = await doc.embedFont(StandardFonts.TimesRomanBold), FH = await doc.embedFont(StandardFonts.Helvetica);
  let logo = null; if (o.logo) { try { logo = await doc.embedJpg(o.logo); } catch (e) { try { logo = await doc.embedPng(o.logo); } catch (e2) { } } }
  const safe = (f, s) => { let r = ''; for (const ch of String(s || '')) { try { f.encodeText(ch); r += ch; } catch (e) { r += ({ '\u2018': "'", '\u2019': "'", '\u201c': '"', '\u201d': '"', '\u2013': '-', '\u2014': '-', '\u2032': "'", '\u2033': '"' })[ch] || ''; } } return r; };
  const W = 612, H = 792, X = 60, R = W - 60, SZ = 11, LH = 13.4, ink = rgb(0, 0, 0), grey = rgb(0.45, 0.47, 0.5);
  const VX = X + 112, BOT = 78;
  let pg, y;
  const newPage = () => {
    pg = doc.addPage([W, H]);
    if (logo) { const h = 44, w = logo.width * h / logo.height; pg.drawImage(logo, { x: X - 4, y: H - 34 - h, width: w, height: h }); }
    pg.drawLine({ start: { x: X - 14, y: 44 }, end: { x: R + 14, y: 44 }, thickness: 0.5, color: rgb(0.75, 0.77, 0.8) });
    pg.drawText(safe(FH, footerText(c)), { x: X - 14, y: 32, size: 7, font: FH, color: grey });
    y = H - 104;
  };
  newPage();
  const wrap = (f, s, w) => { const out = []; let line = ''; for (const word of safe(f, s).split(/\s+/).filter(Boolean)) { const t = line ? line + ' ' + word : word; if (f.widthOfTextAtSize(t, SZ) > w && line) { out.push(line); line = word; } else line = t; } if (line) out.push(line); return out; };
  const need = h => { if (y - h < BOT) newPage(); };
  const lines = (arr, f = F, x = X, gapAfter = LH) => { need(arr.length * LH); for (const ln of arr) { pg.drawText(ln, { x, y, size: SZ, font: f, color: ink }); y -= LH; } y -= gapAfter; };
  for (const b of letterBlocks(L, o)) {
    if (b.k === 'date') lines([safe(F, b.t)]);
    else if (b.k === 'attn') { need(b.lines.length * LH); pg.drawText('Attn:', { x: X, y, size: SZ, font: F, color: ink }); lines(b.lines.map(t => safe(F, t)), F, X + 40); }
    else if (b.k === 're') { need(b.lines.length * LH); pg.drawText('Re:', { x: X, y, size: SZ, font: FB, color: ink }); lines(b.lines.map(t => safe(FB, t)), FB, X + 40); }
    else if (b.k === 'p') lines(wrap(F, b.t, R - X));
    else if (b.k === 'b') lines(wrap(FB, b.t, R - X), FB);
    else if (b.k === 'center') { const ls = wrap(F, b.t, R - X - 40); need(ls.length * LH); for (const ln of ls) { pg.drawText(ln, { x: (W - F.widthOfTextAtSize(ln, SZ)) / 2, y, size: SZ, font: F, color: ink }); y -= LH; } y -= LH; }
    else if (b.k === 'h') { const ls = wrap(FB, b.t, R - X); need(ls.length * LH + LH * 2); for (const ln of ls) { pg.drawText(ln, { x: X, y, size: SZ, font: FB, color: ink }); pg.drawLine({ start: { x: X, y: y - 1.5 }, end: { x: X + FB.widthOfTextAtSize(ln, SZ), y: y - 1.5 }, thickness: 0.6, color: ink }); y -= LH; } y -= 4; }
    else if (b.k === 'fields') {
      for (const r of b.rows) {
        const ls = wrap(F, r.value, R - VX);
        const lab = wrap(F, r.label + ':', VX - X - 6);
        need(Math.max(ls.length, lab.length) * LH);
        lab.forEach((t, i) => pg.drawText(t, { x: X, y: y - i * LH, size: SZ, font: F, color: ink }));
        ls.forEach((t, i) => pg.drawText(t, { x: VX, y: y - i * LH, size: SZ, font: F, color: ink }));
        y -= Math.max(ls.length, lab.length) * LH;
      }
      y -= LH;
    }
  }
  return await doc.save();
}

// the same letter as a Word file (logo in the header, contact line in the footer)
async function assemblyDocx(JSZip, L, opts) {
  const o = opts || {}, c = o.contact || {};
  const x = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const run = (t, b) => `<w:r>${b ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${x(t)}</w:t></w:r>`;
  const para = (inner, ppr) => `<w:p><w:pPr>${ppr || ''}</w:pPr>${inner}</w:p>`;
  const sp = '<w:spacing w:after="0"/>', gap = '<w:spacing w:after="240"/>';
  const out = [];
  for (const b of letterBlocks(L, o)) {
    if (b.k === 'date') out.push(para(run(b.t), gap));
    else if (b.k === 'attn' || b.k === 're') {
      const head = b.k === 'attn' ? 'Attn:' : 'Re:';
      b.lines.forEach((t, i) => out.push(para((i ? '' : run(head, b.k === 're')) + '<w:r><w:tab/></w:r>' + run(t, b.k === 're'), `<w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs>${i === b.lines.length - 1 ? gap : sp}`)));
    }
    else if (b.k === 'p') out.push(para(run(b.t), gap));
    else if (b.k === 'b') out.push(para(run(b.t, true), gap));
    else if (b.k === 'center') out.push(para(run(b.t), gap + '<w:jc w:val="center"/>'));
    else if (b.k === 'h') out.push(para(`<w:r><w:rPr><w:b/><w:u w:val="single"/></w:rPr><w:t xml:space="preserve">${x(b.t)}</w:t></w:r>`, '<w:spacing w:after="60"/>'));
    else if (b.k === 'fields') b.rows.forEach((r, i) => out.push(para(run(r.label + ':') + '<w:r><w:tab/></w:r>' + run(r.value), `<w:tabs><w:tab w:val="left" w:pos="2448"/></w:tabs><w:ind w:left="2448" w:hanging="2448"/>${i === b.rows.length - 1 ? gap : sp}`)));
  }
  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
  const z = new JSZip();
  const png = o.logo && o.logo[0] === 0x89;
  const ext = png ? 'png' : 'jpeg';
  let cx = 0, cy = 0;
  if (o.logo) { const d = imgSize(o.logo); const hIn = 0.62; cy = Math.round(hIn * 914400); cx = Math.round(cy * (d.w / d.h || 2.4)); }
  const hdr = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${NS}>${o.logo ? `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="1" name="Logo"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="logo.${ext}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdLogo"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>` : '<w:p/>'}</w:hdr>`;
  const ftr = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${NS}><w:p><w:pPr><w:pBdr><w:top w:val="single" w:sz="4" w:space="4" w:color="BFC4CC"/></w:pBdr></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:color w:val="737880"/><w:sz w:val="14"/></w:rPr><w:t xml:space="preserve">${x(footerText(c))}</w:t></w:r></w:p></w:ftr>`;
  z.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="${ext}" ContentType="image/${ext}"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>`);
  z.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  z.file('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdH" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/><Relationship Id="rIdF" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>`);
  z.file('word/_rels/header1.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${o.logo ? `<Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo.${ext}"/>` : ''}</Relationships>`);
  if (o.logo) z.file(`word/media/logo.${ext}`, o.logo);
  z.file('word/styles.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Bookman Old Style" w:hAnsi="Bookman Old Style" w:cs="Times New Roman"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`);
  z.file('word/header1.xml', hdr);
  z.file('word/footer1.xml', ftr);
  z.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${out.join('')}<w:sectPr><w:headerReference w:type="default" r:id="rIdH"/><w:footerReference w:type="default" r:id="rIdF"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1584" w:right="1080" w:bottom="1080" w:left="1080" w:header="576" w:footer="432" w:gutter="0"/></w:sectPr></w:body></w:document>`);
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
function imgSize(b) {
  if (b[0] === 0x89) return { w: (b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19], h: (b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23] };
  for (let i = 2; i < b.length - 9;) { if (b[i] !== 0xFF) { i++; continue; } const m = b[i + 1], len = (b[i + 2] << 8) | b[i + 3]; if (m >= 0xC0 && m <= 0xC3) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] }; i += 2 + len; }
  return { w: 240, h: 100 };
}

/* ---------- 4. Optional check against Carlisle requirements ---------- */
// Flags, not rulings: each item says what was found and what Carlisle normally needs, so the rep can confirm.
// No takeoffs or quantities.
function isPlanSet(pages) {
  const all = pages.join('\n');
  const avg = all.length / Math.max(1, pages.length);
  if (/\bPART\s*[123]\s*[-–.:]?\s*(GENERAL|PRODUCTS|EXECUTION)/i.test(all) || /END OF SECTION/i.test(all)) return false;
  return /ROOF PLAN|SCALE\s*:/i.test(all) && avg < 4000;
}
const fv = (L, re) => { for (const o of L.options) for (const f of o.fields) if (re.test(f.label)) return f.value; return ''; };
function checkSpec(L, text, a) {
  const t = String(text || '').split('\n').filter(l => !/NOTE TO SPECIFIER|Retain the|Select required/i.test(l)).join('\n');
  const out = [], W = (x) => out.push({ lvl: 'warn', t: x }), I = (x) => out.push({ lvl: 'info', t: x });
  const years = +((a && a.years) || L.warranty.years || 0), mph = +((a && a.mph) || L.warranty.mph || 0);
  const mem = fv(L, /^Membrane$/), memT = mem + ' ' + t.slice(0, 4000);
  const fam = /TPO/i.test(mem) ? 'TPO' : /PVC|KEE/i.test(mem) ? 'PVC' : /EPDM/i.test(mem) ? 'EPDM' : '';
  const mils = [...mem.matchAll(/(\d{2,3})[- ]?mil/gi)].map(m => +m[1]);
  const mil = mils.length ? Math.max(...mils) : 0;
  // base flashing height
  const fl = [...t.matchAll(/flash[^.\n]{0,80}?(\d{1,2})\s*(?:["”″]|-?\s*inch(?:es)?)\s*(?:high|above|minimum|min\.?|height)/gi)].map(m => +m[1]).filter(n => n > 0 && n < 8);
  if (fl.length) W(`The spec shows ${Math.min(...fl)}" flashing height. Carlisle requires base flashing at least 8" above the finished roof surface.`);
  // membrane thickness for the warranty length
  if (years && mil && fam) {
    const need = years >= 25 ? (fam === 'EPDM' ? 90 : 80) : years >= 20 ? 60 : 45;
    const eff = /fleece/i.test(mem) && mils.length > 1 ? Math.min(...mils) : mil;
    if (eff < need) W(`${years}-year warranty with ${eff}-mil ${fam}: Carlisle normally needs ${need}-mil or thicker for that length. Confirm with Carlisle.`);
  }
  // wind speed
  if (mph > 72) I(`${mph}-mph wind coverage is above Carlisle's standard 55 to 72 mph. Expect perimeter and corner enhancements and Carlisle-supplied edge metal; Carlisle sets them in the letter.`);
  // uplift vs FM rating
  const up = fv(L, /Uplift/i), fm = +((/Class 1-(\d{2,3})/.exec(fv(L, /^FM/)) || [])[1] || 0);
  const ps = [...up.matchAll(/-(\d{2,3}(?:\.\d+)?)\s*psf/g)].map(m => +m[1]);
  if (ps.length && fm && Math.max(...ps) > fm / 2) W(`Uplift up to -${Math.max(...ps)} psf is more than the ${fm / 2} psf design rating of FM 1-${fm} (half the tested class). Perimeter and corner enhancements, or a higher-rated assembly, are needed.`);
  else if (ps.length && !fm) I(`Uplift pressures are given (up to -${Math.max(...ps)} psf) but no FM class. Carlisle will match a tested assembly to these pressures.`);
  if (!ps.length && !fm && !/ASCE/i.test(t)) I('No uplift pressures or FM rating found. Ask the engineer for the design pressures before the assembly is submitted.');
  // hail and cover board
  const cover = L.options.some(o => o.fields.some(f => /Cover Board/i.test(f.label)));
  const hail = (/hail[^.\n]{0,40}?(\d(?:\.\d+)?)\s*(?:inch|["”])/i.exec(t) || [])[1];
  if (hail && !cover) W(`Hail coverage (${hail}") is specified but there is no cover board. Carlisle hail coverage needs a high-density cover board.`);
  if (hail && +hail > 2 && !/fleece|FAST/i.test(mem)) W(`Hail coverage over 2" generally needs a FleeceBACK membrane adhered with Flexible FAST. Confirm with Carlisle.`);
  // edge metal and coping in the warranty
  const cop = fv(L, /^Coping$/);
  if (/warrant[^.]{0,300}(coping|edge)/i.test(t) && /by others/i.test(cop)) W(`The warranty article includes coping, but the coping is ${cop.replace(/\s*By others.*$/, '')}. Carlisle only warrants Carlisle-supplied edge metal and coping.`);
  if (!/SecurEdge|edge metal|coping|fascia|gravel stop/i.test(t)) I('No roof edge or coping found. Carlisle warranties above 55 mph need Carlisle-supplied edge metal.');
  // slope
  const sl = /(1\/8)\s*(?:inch|["”])\s*per\s*(?:12\s*inches|foot|ft)/i.exec(t);
  if (sl && !/1\/4\s*(?:inch|["”])\s*per\s*(?:12|foot|ft)/i.test(t)) I('The spec allows 1/8" per foot slope. The building code calls for 1/4" per foot on new roofs, and Carlisle warranties exclude ponding damage.');
  const ul = fv(L, /Fire Rating/), stp = /(?<![\d/])(\d+\/\d+|\d+(?:\.\d+)?)\s*(?:inch|["”])\s*per\s*(?:12|foot|ft)/i.exec(t);
  if (ul && stp && (stp[1].includes('/') ? +stp[1].split('/')[0] / +stp[1].split('/')[1] : +stp[1]) > 1) I(`Slope over 1" per foot: check that the UL Class A listing covers it (many Carlisle Class A listings stop at 1" per foot).`);
  // deck
  const ga = /(\d{2})\s*[- ]?gauge[^.\n]{0,30}(steel )?deck|steel deck[^.\n]{0,30}?(\d{2})\s*[- ]?gauge/i.exec(t);
  const g = ga ? +(ga[1] || ga[3]) : 0;
  if (g > 22) W(`${g}-gauge steel deck is lighter than Carlisle's 22-gauge minimum for fastened assemblies.`);
  if (/plywood|OSB/i.test(t) && /(\d+\/\d+)\s*(?:inch|["”])[^.\n]{0,20}(plywood|OSB)/i.test(t)) { const m = /(\d+)\/(\d+)\s*(?:inch|["”])[^.\n]{0,20}(plywood|OSB)/i.exec(t); if (m && +m[1] / +m[2] < 15 / 32) W(`${m[1]}/${m[2]}" ${m[3]} is thinner than the 15/32" Carlisle needs for fastening.`); }
  // overburden, insulation thickness, other manufacturers
  if (fv(L, /Overburden/)) W('Overburden over the membrane: Carlisle reviews these assemblies separately (protection layer, root barrier, drainage, ballast weight).');
  if (!/R-?value|\bR-\d{2}/i.test(t) && !L.options.some(o => o.fields.some(f => /Insulation/.test(f.label) && /\d+(\.\d+)?\s*["”]|inch/i.test(f.value)))) I('No insulation thickness or R-value in the spec. Get it from the drawings or the energy code before submitting.');
  const eq = ['Versico', 'Firestone', 'Holcim', 'Elevate', 'Johns Manville', 'GAF', 'Sika', 'Sarnafil', 'Duro-Last', 'Mule-Hide'].filter(n => new RegExp('\\b' + n + '\\b', 'i').test(t));
  if (eq.length) I(`Other manufacturers listed as equals: ${eq.join(', ')}.`);
  return out;
}
// Roofing scope on a set of drawings: what is shown and on which pages. No counts.
const SCOPE = [
  ['Parapets', /PARAPET/i, /PARAPET[^\n]{0,40}?(\d+['’]\s*-?\s*\d+\s*["”]|\d+\s*["”])|(?<![=\d'’\/-]\s*)(\d+['’]\s*-?\s*\d+\s*["”]|\d+\s*["”])\s+(?:HIGH\s+|TALL\s+)?PARAPET/i],
  ['Roof drains and overflow drains', /ROOF DRAIN|OVERFLOW DRAIN|\bR\.?D\.?-?\d*\b/],
  ['Scuppers, gutters and leaders', /SCUPPER|GUTTER|LEADER|DOWNSPOUT/i],
  ['Curbs and rooftop units', /CURB|\bRTU\b|ROOFTOP UNIT|EXHAUST FAN|\bEF-?\d/i],
  ['Pipe and conduit penetrations', /PIPE (PENETRATION|BOOT|FLASHING)|PENETRATION|CONDUIT|VENT STACK|PLUMBING VENT/i],
  ['Skylights and roof hatches', /SKYLIGHT|ROOF HATCH|SMOKE HATCH/i],
  ['Expansion joints', /EXPANSION JOINT|AREA DIVIDER/i],
  ['Crickets, saddles and tapered insulation', /CRICKET|SADDLE|TAPERED/i],
  ['Walkways', /WALKWAY|WALK PAD/i],
  ['Equipment supports, dunnage and pipe supports', /DUNNAGE|EQUIPMENT SUPPORT|PIPE SUPPORT|SLEEPER/i],
  ['Solar / PV', /SOLAR|PHOTOVOLTAIC|\bPV\b/i],
  ['Lightning protection', /LIGHTNING/i],
  ['Davits, tie-backs and fall protection', /DAVIT|TIE-?BACK|FALL PROTECTION|GUARDRAIL/i],
  ['Green roof, pavers or turf', /VEGETATED|GREEN ROOF|PAVER|PEDESTAL|TURF/i],
  ['Edge metal and coping', /COPING|FASCIA|EDGE METAL|GRAVEL STOP|DRIP EDGE/i],
];
function planScope(pages) {
  const out = [];
  for (const [name, re, dim] of SCOPE) {
    const pg = []; const dims = new Set();
    pages.forEach((p, i) => { if (re.test(p)) { pg.push(i + 1); if (dim) for (const m of p.matchAll(new RegExp(dim.source, 'gi'))) dims.add(clean(m[1] || m[2]).replace(/\s/g, '')); } });
    if (pg.length) out.push({ name, pages: pg, dims: [...dims].slice(0, 6) });
  }
  const sheets = new Set();
  pages.forEach(p => { if (/ROOF (PLAN|DETAIL)/i.test(p)) for (const m of p.matchAll(/\b([A-Z]{1,2}-?\d{3}(?:\.\d{1,2})?)\b/g)) sheets.add(m[1]); });
  const notes = [];
  const tall = out.find(x => x.name === 'Parapets');
  if (tall && tall.dims.some(d => { const m = /(\d+)['’]-?(\d+)?/.exec(d); return m && +m[1] * 12 + +(m[2] || 0) > 24; })) notes.push('Parapets over 24" high: Carlisle needs the flashing fastened at the top and at intermediate points; check the wall substrate.');
  if (!out.some(x => /drain|Scupper/i.test(x.name))) notes.push('No roof drains or scuppers found on these pages. Check that the drainage is shown elsewhere.');
  if (out.some(x => /Solar|Green roof/.test(x.name))) notes.push('Solar or overburden on the roof: Carlisle reviews these separately.');
  return { items: out, sheets: [...sheets].slice(0, 20), notes };
}
function checkModel(L, chk, scope, opts) {
  const o = opts || {}, M = [], P = (st, t) => M.push([st, t]);
  P('ARCATTitle', 'CARLISLE REQUIREMENTS CHECK'); P('ARCATTitle', L.project || ''); P('ARCATNormal', '');
  P('ARCATNormal', 'Items to confirm before the assembly is submitted to Carlisle. These are flags from the documents, not a Carlisle review.'); P('ARCATNormal', '');
  if (chk && chk.length) { P('ARCATArticle', 'Specification'); for (const x of chk) P('ARCATParagraph', (x.lvl === 'warn' ? 'Check: ' : 'Note: ') + x.t); P('ARCATNormal', ''); }
  if (scope && scope.items.length) {
    P('ARCATArticle', 'Roofing scope shown on the drawings');
    for (const x of scope.items) P('ARCATParagraph', `${x.name}: page${x.pages.length > 1 ? 's' : ''} ${x.pages.join(', ')}${x.dims.length ? ' (' + x.dims.join(', ') + ')' : ''}.`);
    if (scope.sheets.length) P('ARCATParagraph', 'Roof sheets: ' + scope.sheets.join(', ') + '.');
    for (const n of scope.notes) P('ARCATParagraph', 'Note: ' + n);
    P('ARCATNormal', '');
  }
  if (o.contact && o.contact.name) P('ARCATNormal', 'Prepared by: ' + [o.contact.name, o.contact.company].filter(Boolean).join(', '));
  if (o.date) P('ARCATNormal', o.date);
  return { num: 'Carlisle Check', title: 'CARLISLE REQUIREMENTS CHECK', fam: '', model: M };
}

const SPEC = { docxLetterLines, isPlanSet, checkSpec, planScope, checkModel, docxLines, pdfLines, isLetter, specToLetter, isConfigurator, configToLetter, letterBlocks, assemblyPdf, assemblyDocx, systemDesign };
if (typeof module !== 'undefined' && module.exports) module.exports = SPEC; else root.SPEC = SPEC;
})(typeof self !== 'undefined' ? self : this);
