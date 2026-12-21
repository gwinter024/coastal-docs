/* Coastal Docs: read a Carlisle assembly letter and build a spec (.docx) and a submittal (.pdf).
   No UI here: index.html calls ASM.*  Works in the browser and in node (for tests). */
(function (root) {
'use strict';

const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December';
const clean = s => String(s || '').replace(/\s+/g, ' ').replace(/\s+([,.;:])/g, '$1').trim();
const norm = s => String(s || '').toLowerCase().replace(/[®™]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/* ---------- 1. Letter text -> lines ---------- */
// pages: [[{str,x,y,w}]] (pdf.js text items, y up)
function toLines(pages) {
  const out = [];
  pages.forEach((items, pi) => {
    const rows = [];
    for (const it of items) {
      if (!it.str || !it.str.trim()) continue;
      let r = rows.find(r => Math.abs(r.y - it.y) < 2.5);
      if (!r) rows.push(r = { y: it.y, items: [] });
      r.items.push(it);
    }
    rows.sort((a, b) => b.y - a.y);
    for (const r of rows) {
      r.items.sort((a, b) => a.x - b.x);
      // merge items into segments split on visible gaps
      const segs = [];
      for (const it of r.items) {
        const last = segs[segs.length - 1];
        if (last && it.x - (last.x + last.w) < 12) { last.str += (it.x - (last.x + last.w) > 1.5 && !/\s$/.test(last.str) ? ' ' : '') + it.str; last.w = it.x + it.w - last.x; }
        else segs.push({ x: it.x, w: it.w, str: it.str });
      }
      const text = clean(segs.map(s => s.str).join(' '));
      if (!text) continue;
      if (/^_{5,}/.test(text) || /P\.O\. Box 7000/i.test(text) || /Page \d+ of \d+/i.test(text)) continue;
      out.push({ page: pi, y: r.y, x: segs[0].x, segs, text });
    }
  });
  return out;
}

/* ---------- 2. Lines -> letter ---------- */
const LABEL_RE = /^([A-Z][A-Za-z0-9 \/&().'’-]{1,40}):$/;
function parseLetter(lines) {
  const L = { date: '', attn: [], project: '', location: '', options: [], warranty: { years: '', mph: '' }, closing: '', signer: '', raw: lines.map(l => l.text).join('\n') };
  if (!lines.length) return L;
  const xs = lines.map(l => Math.round(l.x));
  const margin = Math.min(...xs.filter(x => xs.filter(y => Math.abs(y - x) < 3).length >= 3));
  const atM = l => Math.abs(l.x - margin) < 6;
  const d = lines.find(l => new RegExp('^(' + MONTHS + ')\\s+\\d{1,2},?\\s+\\d{4}').test(l.text));
  if (d) L.date = d.text;
  const grab = re => {
    const i = lines.findIndex(l => re.test(l.text));
    if (i < 0) return [];
    const v = [lines[i].text.replace(re, '').trim()];
    for (let j = i + 1; j < lines.length && !atM(lines[j]); j++) v.push(lines[j].text);
    return v.filter(Boolean);
  };
  L.attn = grab(/^Attn:?/i);
  const re = grab(/^Re:?/i);
  L.project = re[0] || '';
  L.location = re[1] || '';
  // "Re: Harrison HS Fitness Center Addition, Harrison, NY" on one line: split off the town
  { const m = !L.location && /^(.{4,}?),\s*([A-Za-z .'-]+,\s*(?:[A-Z]{2}|New York|New Jersey|Connecticut|Pennsylvania)\b.*)$/.exec(L.project); if (m) { L.project = m[1]; L.location = m[2]; } }

  let s = lines.findIndex(l => /acknowledge|following\b.{0,25}\broof(ing)? (system|assembl)/i.test(l.text));
  if (s < 0) { const w = lines.findIndex(l => /^To Whom It May Concern|^Dear\b/i.test(l.text)); if (w >= 0) s = w; }
  if (s >= 0) { while (s < lines.length && !/\.\s*$/.test(lines[s].text)) s++; s++; } else s = 0;
  let e = lines.findIndex((l, i) => i > s && /^(This roof assembly is not intended|System enhancements|Upon final inspection|If you have any questions|Sincerely)/i.test(l.text));
  if (e < 0) e = lines.length;
  L.closing = lines.slice(e).map(l => l.text).join(' ');

  // value column = most common x of second segment on label lines
  const vx = [];
  for (const l of lines.slice(s, e)) if (l.segs.length > 1 && LABEL_RE.test(clean(l.segs[0].str))) vx.push(Math.round(l.segs[1].x));
  const valueX = vx.length ? vx.sort((a, b) => vx.filter(v => v === b).length - vx.filter(v => v === a).length)[0] : margin + 100;

  let opt = null, field = null, uplift = '';
  const newOpt = title => { opt = { title, fields: [], warranty: { years: '', mph: '' } }; L.options.push(opt); field = null; };
  // boilerplate between the opening and the first assembly (it must not become an option title)
  const PROSE = /^Please note that additional perimeter|perimeter zone width enhancements|considerations for compliance with building code|^Submitted for inclusion|project specific uplift pressures|system is to resist:?$/i;
  for (const l of lines.slice(s, e)) {
    const first = clean(l.segs[0].str);
    if (!field && PROSE.test(l.text)) continue;
    // "Zone 1 (field) -78 psf; Zone 2 ..." line under the uplift sentence: keep it as a field
    if (!field && /Zone\s*1\b.*psf/i.test(l.text)) { uplift = clean((uplift + ' ' + l.text)); continue; }
    const m = LABEL_RE.exec(first);
    const inline = !m && atM(l) && /^([A-Z][A-Za-z \/&-]{1,30}):\s+(.+)$/.exec(l.text);
    if ((m || inline) && atM(l) && !/^Option\b/i.test(first)) {
      if (!opt) newOpt('');
      const label = clean((m ? m[1] : inline[1]));
      const value = m ? clean(l.segs.slice(1).map(x => x.str).join(' ')) : clean(inline[2]);
      field = { label, value };
      opt.fields.push(field);
    } else if (field && l.x > valueX - 10 && !(Math.abs(l.x - valueX) > 10 && l.x > valueX + 40 && l.text.length < 40)) {
      field.value = clean(field.value + ' ' + l.text);
    } else {
      newOpt(l.text);
    }
  }
  // keep only real assemblies (header lines such as Attn:/Re: never make an option)
  L.options = L.options.filter(o => o.fields.some(f => /membrane|insulation|board|deck|barrier|underlayment/i.test(f.label)));
  if (!uplift) { const u = lines.slice(0, e).find(l => /Zone\s*1\b.*psf/i.test(l.text)); if (u) uplift = u.text; }
  if (uplift) L.options.forEach(o => { if (!o.fields.some(f => /uplift/i.test(f.label))) o.fields.unshift({ label: 'Uplift Pressures', value: uplift }); });
  if (!L.options.length) L.options.push({ title: '', fields: [], warranty: { years: '', mph: '' } });
  const wre = /(\d{1,2})[- ]year[^.]{0,60}?(\d{2,3})[- ]?MPH/i;
  const gw = wre.exec(L.closing) || wre.exec(L.raw);
  if (gw) L.warranty = { years: gw[1], mph: gw[2] };
  L.options.forEach((o, i) => {
    const w = wre.exec(o.title);
    o.warranty = w ? { years: w[1], mph: w[2] } : { ...L.warranty };
    if (!o.title) o.title = L.options.length > 1 ? 'Option ' + (i + 1) : 'Assembly';
    o.title = o.title.replace(/\s*[–-]\s*(\d)/, ' $1');
  });
  // a Roof Assembly letter written by this app (not by Carlisle)
  L.own = /NOT a Carlisle generated assembly/i.test(L.raw);
  const sg = lines.findIndex(l => /^Sincerely/i.test(l.text));
  if (sg >= 0) { const n = lines.slice(sg + 1, sg + 6).map(l => l.text); const i = n.findIndex(t => /Analyst|Manager|Engineer|Specialist|Director/i.test(t)); if (i > 0) L.signer = n[i - 1] + ', ' + n[i]; }
  return L;
}

/* ---------- 3. Product catalog ---------- */
// art: spec article. pds: exact Carlisle document name. spec(ctx, text) -> spec paragraph.
const T = s => () => s;
const thk = t => (/(\d+(?:\.\d+)?|\d+\/\d+|\d+ \d+\/\d+)\s*(?:["”″]|-?inch(?:es)?\b|in\.)/i.exec(t) || [])[1] || '';
const psi = t => (/(\d{2,3})[- ]?PSI/i.exec(t) || [])[1] || '';
const CAT = [
  // air / vapor barriers
  { id: 'vap725', name: 'VapAir Seal 725TR', re: /725\s*TR/i, art: 'vb', pds: 'VapAir Seal 725TR Air and Vapor Barrier / Temporary Roof Product Data Sheet (PDS)',
    spec: T('VapAir Seal 725TR Air/Vapor Barrier: A 40-mil composite consisting of 35-mils of self-adhering rubberized asphalt laminated to a 5-mil woven polypropylene film.'),
    inst: ['Prime the substrate with CAV-GRIP III or CCW-702 as required by the manufacturer and allow to dry.', 'Install VapAir Seal 725TR with minimum 2-1/2 inch side laps and 6 inch end laps, rolling the entire sheet and all laps with a weighted roller to ensure full adhesion.'] },
  { id: 'vapmd', name: 'VapAir Seal MD', re: /VapAir Seal MD/i, art: 'vb', pds: 'VapAir Seal MD Product Data Sheet',
    spec: T('VapAir Seal MD Air/Vapor Barrier: A self-adhering air and vapor barrier for use over approved roof decks and substrates.') },
  { id: 'suremb70sa', name: 'SureMB 70 SA Base Ply', re: /SureMB\s*70\s*-?SA|SA\s*70\b|70\s*SA\b/i, art: 'vb', pds: 'SureMB 70 SA Base Ply Product Data Sheet PDS',
    spec: T('SureMB 70 SA Base Ply Air/Vapor Barrier: A smooth sand-surfaced SBS (Styrene-Butadiene-Styrene) self-adhered membrane manufactured with a fiberglass mat saturated and coated with SBS-modified bitumen and a poly release liner, meeting ASTM D6163 Type I Grade S. FM and UL approved when used as a vapor barrier. Designed for use as an air and vapor barrier and/or temporary roof (up to 90 days); insulation may be adhered directly to it with Flexible FAST Adhesive.'),
    inst: ['Ensure the substrate is clean, dry and free of moisture, and at least 40 degrees F (4.4 degrees C). Prime the substrate with CCW-702 or CAV-GRIP III.',
      'Roll out the membrane to align the roll, fold the sheet back halfway, remove the release liner and set in place; repeat on the opposite half. Alternatively, pull back the release liner 6 to 12 inches, adhere the starting edge and pull the liner to roll the sheet in.',
      'Roll the membrane with a 100 to 150 lb roller and roll all seams with a 2 inch or stand-up seam roller. Below 40 degrees F (4.4 degrees C), heat may be applied to ensure proper seam contact.'] },
  { id: 'vaptrp', name: 'VapAir Seal TR Plus', re: /TR Plus/i, art: 'vb', pds: 'VapAir Seal TR Plus Product Data Sheet (PDS)',
    spec: T('VapAir Seal TR Plus Air/Vapor Barrier / Temporary Roof: A self-adhering air and vapor barrier and temporary roof.') },
  // boards
  { id: 'dexfavsh', name: 'DEXcell FA VSH Glass Mat Roof Board', re: /DEXcell FA VSH/i, art: 'tb', pds: 'DEXcell FA VSH® Glass Mat Roof Board Product Data Sheet',
    spec: (c, t) => `DEXcell FA VSH Glass Mat Roof Board: A glass-mat faced gypsum roof board meeting ASTM C1177.${thk(t) ? ' Thickness: ' + thk(t) + ' inch.' : ''}` },
  { id: 'dexfa', name: 'DEXcell FA Glass Mat Roof Board', re: /DEXcell FA(?! VSH)/i, art: 'tb', pds: 'DEXcell FA Glass Mat Roof Board Product Data Sheet',
    spec: (c, t) => `DEXcell FA Glass Mat Roof Board: A non-combustible, glass-mat faced gypsum roof board meeting ASTM C1177.${thk(t) ? ' Thickness: ' + thk(t) + ' inch.' : ''}` },
  { id: 'dexcem', name: 'DEXcell Cement Roof Board', re: /DEXcell Cement/i, art: 'tb', pds: 'DEXcell Cement Roof Board',
    spec: (c, t) => `DEXcell Cement Roof Board: A cementitious roof board.${thk(t) ? ' Thickness: ' + thk(t) + ' inch.' : ''}` },
  { id: 'dex', name: 'DEXcell Glass Mat Roof Board', re: /DEXcell(?! (FA|Cement))/i, art: 'tb', pds: 'DEXcell Glass Mat Roof Board Product Data Sheet',
    spec: (c, t) => `DEXcell Glass Mat Roof Board: A glass-mat faced gypsum roof board meeting ASTM C1177.${thk(t) ? ' Thickness: ' + thk(t) + ' inch.' : ''}` },
  { id: 'ddstorm', name: 'DensDeck StormX Prime', re: /StormX/i, art: 'tb', pds: 'DensDeck StormX Prime Roof Board Product Data Sheet',
    spec: (c, t) => `DensDeck StormX Prime Roof Board: A glass-mat faced gypsum roof board meeting ASTM C1177.${thk(t) ? ' Thickness: ' + thk(t) + ' inch.' : ''}` },
  { id: 'ddprime', name: 'DensDeck Prime', re: /DensDeck Prime|DensDeck®? Prime/i, art: 'tb', pds: 'DensDeck Prime Roof Board Product Data Sheet',
    spec: (c, t) => `DensDeck Prime Roof Board: A glass-mat faced gypsum roof board meeting ASTM C1177.${thk(t) ? ' Thickness: ' + thk(t) + ' inch.' : ''}` },
  { id: 'securock', name: 'SECUROCK Gypsum-Fiber Roof Board', re: /SECUROCK/i, art: 'tb', pds: 'USG SECUROCK Gypsum-Fiber Roof Board Product Data Sheet (PDS)',
    spec: (c, t) => `USG SECUROCK Gypsum-Fiber Roof Board: A gypsum-fiber roof board meeting ASTM C1278.${thk(t) ? ' Thickness: ' + thk(t) + ' inch.' : ''}` },
  { id: 'hprb', name: 'HP Recovery Board', re: /HP Recovery Board/i, art: 'ins', pds: 'HP Recovery Board Product Data Sheet Product Data Sheet',
    spec: (c, t) => `HP Recovery Board: A high-density wood fiber recovery board.${thk(t) ? ' Thickness: ' + thk(t) + ' inch.' : ''}` },
  // cover boards and insulation (specific first)
  { id: 'sshdplus', name: 'SecurShield HD Plus', re: /SecurShield®?\s*HD Plus/i, art: 'ins', pds: 'SecurShield HD Plus Product Data Sheet',
    spec: (c, t) => `Carlisle SecurShield HD Plus Cover Board: A high-density polyisocyanurate cover board with coated-glass facers meeting ASTM C1289, Type II, Class 4.${thk(t) ? ' Thickness: ' + thk(t) + ' inch.' : ''}` },
  { id: 'sshdcomprl', name: 'SecurShield HD Composite RapidLock', re: /SecurShield®?\s*HD Composite\s*(RapidLock|RL)/i, art: 'ins', pds: 'SecurShield HD Composite RapidLock Polyiso Insulation Product Data Sheet',
    spec: (c, t) => `Carlisle SecurShield HD Composite RapidLock (RL): A factory-laminated composite of a SecurShield HD high-density polyisocyanurate cover board and a polyisocyanurate insulation core, meeting ASTM C1289, with a RapidLock "hook" facer for use with FleeceBACK RL membranes.${thk(t) ? ' Thickness: ' + thk(t) + ' inch.' : ''}` },
  { id: 'sshdcomp', name: 'SecurShield HD Composite', re: /SecurShield®?\s*HD Composite/i, art: 'ins', pds: 'SecurShield HD Composite Polyiso Insulation Product Data Sheet (PDS)',
    spec: (c, t) => `Carlisle SecurShield HD Composite: A factory-laminated composite of a 1/2 inch SecurShield HD high-density polyisocyanurate cover board and a polyisocyanurate insulation core, meeting ASTM C1289, Type II.${thk(t) ? ' Thickness: ' + thk(t) + ' inch.' : ''}` },
  { id: 'sshdrl', name: 'SecurShield HD RapidLock', re: /SecurShield®?\s*HD\s*(RapidLock|RL)/i, art: 'ins', pds: 'SecurShield HD RapidLock RL Polyiso Insulation PDS',
    spec: (c, t) => `Carlisle SecurShield HD RL Cover Board: A rigid insulation panel composed of a high-density, closed-cell polyisocyanurate foam core laminated to moisture resistant coated-glass fiber-mat facer for use as a cover board or recover board meeting ASTM C1289, Type II, Class 4, Grade 1 (80 psi).${thk(t) ? ' Thickness: ' + thk(t) + ' inch, 4 ft by 8 ft panels.' : ''} SecurShield HD RL has an additional "hook" facer to be used with the "loop" fleece of the FleeceBACK RL membrane.` },
  { id: 'sshd', name: 'SecurShield HD', re: /SecurShield®?\s*HD(?!\s*(Plus|Composite|RapidLock|RL|EPS|Non|NH))/i, art: 'ins', pds: 'SecurShield HD Polyiso with ReadyFlash Technology Product Data Sheet',
    spec: (c, t) => `Carlisle SecurShield HD Cover Board: A high-density, closed-cell polyisocyanurate foam core laminated to coated-glass fiber-mat facers meeting ASTM C1289, Type II, Class 4, Grade 1 (80 psi).${thk(t) ? ' Thickness: ' + thk(t) + ' inch.' : ''}` },
  { id: 'ssrl', name: 'SecurShield RapidLock', re: /SecurShield®?\s*(RapidLock|RL)/i, art: 'ins', pds: 'SecurShield RapidLock (RL) Polyiso Insulation Product Data Sheet',
    spec: (c, t) => `Carlisle SecurShield RapidLock (RL): Polyisocyanurate insulation with coated-glass facers meeting ASTM C1289, Type II, Class 2, with a RapidLock "hook" facer for use with FleeceBACK RL membranes.${thk(t) ? ' Thickness: ' + thk(t) + ' inch.' : ''}` },
  { id: 'sstap', name: 'SecurShield Tapered', re: /Tapered[^.;]{0,25}SecurShield|SecurShield[^.;]{0,25}Tapered/i, art: 'ins', pds: 'SecurShield POLYISO Tapered Insulation PDS',
    spec: () => 'Carlisle SecurShield Tapered Polyisocyanurate: Tapered rigid board with coated-glass facers meeting ASTM C1289, Type II, Class 2. Slope as indicated on the Contract Drawings.' },
  { id: 'ss', name: 'SecurShield Polyiso', re: /SecurShield(?!®?\s*(HD|RapidLock|RL|Tapered|NH))/i, art: 'ins', pds: 'SecurShield Polyiso with ReadyFlash Technology Product Data Sheet (PDS)',
    spec: (c, t) => `Carlisle SecurShield Polyisocyanurate: Rigid board with coated-glass facers meeting ASTM C1289, Type II, Class 2.${thk(t) ? ' Thickness: ' + thk(t) + ' inch.' : ''}` },
  { id: 'ibhd', name: 'InsulBase HD', re: /InsulBase®?\s*HD/i, art: 'ins', pds: 'InsulBase HD Polyiso Insulation Product Data Sheet',
    spec: (c, t) => `Carlisle InsulBase HD: A high-density polyisocyanurate board with glass fiber reinforced facers meeting ASTM C1289, Type II, Class 5.${thk(t) ? ' Thickness: ' + thk(t) + ' inch.' : ''}` },
  { id: 'ibrl', name: 'InsulBase RapidLock', re: /InsulBase®?\s*(RapidLock|RL)/i, art: 'ins', pds: 'InsulBase RapidLock RL Polyiso Insulation PDS',
    spec: (c, t) => `Carlisle InsulBase RapidLock (RL): Polyisocyanurate insulation with a RapidLock "hook" facer for use with FleeceBACK RL membranes, meeting ASTM C1289, Type II.${thk(t) ? ' Thickness: ' + thk(t) + ' inch.' : ''}` },
  { id: 'ibtap', name: 'InsulBase Tapered', re: /Tapered[^.;]{0,25}InsulBase|InsulBase[^.;]{0,25}Tapered/i, art: 'ins', pds: 'InsulBase Tapered Polyiso Product Data Sheet',
    spec: (c, t) => `Polyisocyanurate InsulBase Tapered: Carlisle InsulBase tapered rigid board with glass fiber reinforced facers (GRF) on both sides, meeting or exceeding the requirements of ASTM C 1289, Type II, Class 1. Compressive Strength: ${psi(t) === '25' ? 'Grade 3 (25 psi) (172 kPa)' : 'Grade 2 (20 psi) (138 kPa)'}. Slope as indicated on the Contract Drawings.` },
  { id: 'ib', name: 'InsulBase Polyiso', re: /InsulBase(?!®?\s*(HD|RapidLock|RL|Tapered|NH))/i, art: 'ins', pds: 'InsulBase Polyiso Insulation Product Data Sheet (PDS)',
    spec: (c, t) => `Polyisocyanurate InsulBase: Carlisle InsulBase. Rigid board with glass fiber reinforced facers (GRF) on both sides, meeting or exceeding the requirements of ASTM C 1289, Type II, Class 1. Compressive Strength: ${psi(t) === '25' ? 'Grade 3 (25 psi) (172 kPa)' : 'Grade 2 (20 psi) (138 kPa)'}. Density: 2 lb per cubic foot (24 kg/cu m) minimum.${thk(t) ? ' Thickness: ' + thk(t) + ' inch.' : ''}` },
  { id: 'stormbase', name: 'StormBase Polyiso', re: /StormBase/i, art: 'ins', pds: 'StormBase Polyiso Product Data Sheet PDS',
    spec: (c, t) => `Carlisle StormBase Polyisocyanurate insulation meeting ASTM C1289.${thk(t) ? ' Thickness: ' + thk(t) + ' inch.' : ''}` },
  { id: 'insulfoamtap', name: 'InsulFoam Tapered EPS', re: /InsulFoam[^.;]{0,20}Tapered|Tapered[^.;]{0,20}InsulFoam/i, art: 'ins', pds: 'InsulFoam Tapered Insulation Product Data Sheet',
    spec: () => 'InsulFoam Tapered Expanded Polystyrene (EPS) insulation meeting ASTM C578. Slope as indicated on the Contract Drawings.' },
  { id: 'insulfoam', name: 'InsulFoam EPS', re: /InsulFoam(?![^.;]{0,20}Tapered)/i, art: 'ins', pds: 'InsulFoam Flat EPS Product Data Sheet (PDS)',
    spec: (c, t) => `InsulFoam Expanded Polystyrene (EPS) insulation meeting ASTM C578.${thk(t) ? ' Thickness: ' + thk(t) + ' inch.' : ''}` },
  // insulation adhesives
  { id: 'ffast', name: 'Flexible FAST Adhesive', re: /Flexible FAST/i, art: 'insadh', pds: 'Flexible FAST Adhesive Product Data Sheet PDS', idoc: ['Flexible FAST Quick Reference Guide'],
    spec: T('Flexible FAST Adhesive: A spray or extruded applied, two-component polyurethane, low-rise expanding foam adhesive used for attaching approved insulations to compatible substrates (concrete, cellular lightweight insulating concrete, gypsum, cementitious wood fiber, wood or steel) or existing smooth or gravel surfaced BUR, modified bitumen or cap sheets.'),
    more: ['Flexible FAST Dual Cartridge Adhesive: A two-component, polyurethane construction grade, low-rise expanding adhesive designed for bonding insulation to various substrates using a portable applicator.',
      'Flexible FAST Dual Tank Adhesive: A two-component, polyurethane construction grade, low-rise expanding adhesive designed for bonding insulation to various substrates using a portable applicator.',
      'Flexible FAST 5 gallon Jug Adhesive: A two-component, polyurethane construction grade, low-rise expanding adhesive designed for bonding insulation to various substrates, packaged for use with spray application rigs.'] },
  { id: 'olybond', name: 'OlyBond500 Adhesive', re: /OlyBond/i, art: 'insadh', pds: 'OlyBond500® Adhesive Product Data Sheet',
    spec: T('OlyBond500 Adhesive: A two-component, low-rise polyurethane foam insulation adhesive.') },
  // membrane adhesives, primers
  { id: 'cavgrip3', name: 'CAV-GRIP III Adhesive / Primer', re: /CAV[- ]?GRIP\s*(III|3)/i, art: 'cpa', pds: 'CAV-GRIP III Adhesive / Primer Product Data Sheet PDS', idoc: ['CAV-GRIP III Adhesive/Primer Installation Advisory'],
    spec: T('CAV-GRIP III Low-VOC Adhesive/Primer: A low-VOC, solvent-based, aerosol contact adhesive and primer used for bonding membranes and for priming substrates, including concrete prior to the installation of VapAir Seal self-adhering air and vapor barriers.') },
  { id: 'ccw702', name: 'CCW-702 Primer', re: /CCW-?702/i, art: 'cpa', pds: 'CCW-702 and 702LV Product Data Sheet PDS',
    spec: T('CCW-702 / CCW-702LV Primer: A primer used to prepare concrete and other approved substrates prior to the installation of self-adhering air and vapor barriers.') },
  { id: 'b9030', name: 'Sure-Seal 90-8-30A Bonding Adhesive', re: /90-8-30A/i, art: 'cpa', pds: '90-8-30A Bonding Adhesive Product Data Sheet PDS',
    spec: T('Sure-Seal 90-8-30A Bonding Adhesive: A neoprene-based contact adhesive used to bond EPDM membrane and flashings to approved substrates.') },
  { id: 'x23', name: 'EPDM x-23 Low-VOC Bonding Adhesive', re: /x-23/i, art: 'cpa', pds: 'EPDM x-23 Low-VOC Bonding Adhesive Product Data Sheet PDS',
    spec: T('x-23 Low-VOC Bonding Adhesive: A low-VOC contact adhesive used to bond EPDM membrane and flashings to approved substrates.') },
  { id: 'aqua120', name: 'Aqua Base 120 Bonding Adhesive', re: /Aqua Base/i, art: 'cpa', pds: 'Aqua Base 120 Bonding Adhesive Product Data Sheet',
    spec: T('Aqua Base 120 Bonding Adhesive: A water-based bonding adhesive used to bond membranes to approved porous substrates.') },
  { id: 'twpo-adh', name: 'Sure-Weld TPO Bonding Adhesive', re: /Sure-Weld[^.;]{0,10}Bonding Adhesive|TPO Bonding Adhesive/i, art: 'cpa', pds: 'Sure-Weld TPO Bonding Adhesive Product Data Sheet PDS',
    spec: T('Sure-Weld Bonding Adhesive: A solvent-based contact adhesive used to bond TPO membrane and flashings to approved substrates.') },
  { id: 'pvc-lvadh', name: 'Sure-Flex PVC Low-VOC Bonding Adhesive', re: /PVC Low-VOC Bonding|Sure-Flex[^.;]{0,20}Bonding Adhesive/i, art: 'cpa', pds: 'Sure-Flex PVC Low-VOC Bonding Adhesive Product Data Sheet PDS',
    spec: T('Sure-Flex PVC Low-VOC Bonding Adhesive: A low-VOC contact adhesive used to bond PVC membrane and flashings to approved substrates.') },
  { id: 'cavgrippvc', name: 'CAV-GRIP PVC Adhesive', re: /CAV-?GRIP[^.;]{0,5}PVC/i, art: 'cpa', pds: 'CAV-GRIP® PVC Adhesive Product Data Sheet PDS',
    spec: T('CAV-GRIP PVC Low-VOC Adhesive: An aerosol contact adhesive used to bond PVC membranes to approved substrates.') },
  { id: 'lvbond', name: 'Low-VOC Bonding Adhesive', re: /Low-VOC Bonding Adhesive/i, art: 'cpa', pds: 'Low-VOC Bonding Adhesive Product Data Sheet PDS',
    spec: T('Low-VOC Bonding Adhesive: A low-VOC contact adhesive used to bond membrane and flashings to approved substrates.') },
  // fasteners and plates
  { id: 'asap', name: 'ASAP InsulFast Fasteners', re: /ASAP/i, art: 'fast', pds: 'ASAP InsulFast Fasteners Product Data Sheet PDS',
    spec: T('ASAP InsulFast Fasteners: Pre-assembled InsulFast fastener and 3 inch insulation plate for insulation attachment into steel or wood decks.') },
  { id: 'insulfast', name: 'InsulFast Fasteners', re: /InsulFast(?! Plate)/i, art: 'fast', pds: 'InsulFast Fasteners Product Data Sheet PDS',
    spec: T('InsulFast Fasteners: Threaded, #12 fastener with #3 Phillips head used with 3 inch (76 mm) diameter Insulation Plates. For insulation attachment into steel or wood decks.') },
  { id: 'retro', name: 'RetroDriller Fasteners', re: /RetroDriller/i, art: 'fast', pds: 'RetroDriller Fasteners Product Data Sheet PDS',
    spec: T('RetroDriller Fasteners: Carlisle RetroDriller Fasteners are used to attach single-ply membrane systems to structural steel purlins (up to 3/16 inch) in standing-seam metal roof retrofit applications. RetroDriller Fasteners have a 1/2 inch drill point that drills into structural purlins and are Factory Mutual (FM) Approved.') },
  { id: 'hpxpir', name: 'Piranha Plates', re: /Piranha/i, art: 'fast', pds: 'HP-X Fasteners and PIRANHA Plates Product Data Sheet',
    spec: T('Piranha Plates: A 2-3/8 inch (60 mm) diameter metal barbed fastening plate used with Carlisle HP-X, CD-10 or HD 14-10 Fasteners for membrane securement. This plate can be used for insulation securement.') },
  { id: 'hpx', name: 'HP-X Fasteners', re: /HP-X(?!tra)/i, art: 'fast', pds: 'HP-X Fastener Product Data Sheet PDS',
    spec: T('HP-X Fasteners: Heavy-duty #15 threaded fastener with #3 Phillips drive for membrane and insulation attachment into steel, wood or structural concrete decks.') },
  { id: 'hpf', name: 'HP Fasteners', re: /\bHP Fasteners?\b/i, art: 'fast', pds: 'HP Fastener Product Data Sheet (PDS)',
    spec: T('HP Fasteners: Heavy-duty #14 fastener used for insulation and membrane attachment into steel, wood or structural concrete decks.') },
  { id: 'cd10', name: 'CD-10 Concrete Fastener', re: /CD-10/i, art: 'fast', pds: 'CD-10 Concrete Fastener Product Data Sheet PDS',
    spec: T('CD-10 Concrete Fasteners: Fasteners for attachment into structural concrete decks.') },
  { id: 'hpps', name: 'HP Polymer Seam Plates', re: /Polymer Seam Plate/i, art: 'fast', pds: 'HP Polymer Seam Plates Product Data Sheet PDS',
    spec: T('HP Polymer Seam Plates: Polymer seam plates used with HP-X fasteners for membrane attachment over steel decks.') },
  { id: 'seam2', name: '2" Seam Fastening Plates', re: /Seam Fastening Plate|2["”]\s*seam plate/i, art: 'fast', pds: '2" Seam Fastening Plates Product Data Sheet PDS',
    spec: T('Seam Fastening Plates: 2 inch diameter metal plates used for membrane attachment.') },
  { id: 'insplate', name: 'Insulation Fastening Plates', re: /(3["”″]|3-inch|3 inch)\s*(insulation )?plates?|Insulation (Fastening )?Plates?/i, art: 'fast', pds: 'Insulation Fastening Plates Product Data Sheet PDS',
    spec: T('Insulation Fastening Plate: Nominal 3 inch (76 mm) diameter FM approved metal plate used for insulation attachment.') },
  // edge metal
  { id: 'edge', name: 'Carlisle SecurEdge edge metal', re: /Edge metal|SecurEdge/i, art: 'edge', pds: '',
    spec: T('SecurEdge 200: A snap-on edge system consisting of a 24 gauge galvanized metal water dam. Finish as noted on the Finish Schedule of the Contract Drawings. Edge metal must be purchased from, and supplied by, Carlisle to qualify for the specified warranty.') },
];

// standard accessories per membrane family
const ACC = {
  EPDM: w => [
    ['Water Cut-Off Mastic', 'Water Cut-Off Mastic Product Data Sheet PDS'],
    ['Low-VOC Primer', 'Low-VOC EPDM and TPO Primer Product Data Sheet PDS'],
    ['Weathered Membrane Cleaner', 'Weathered Membrane Cleaner Product Data Sheet PDS'],
    w ? ['Sure-White Lap Sealant', 'Sure-White EPDM Lap Sealant Product Data Sheet'] : ['Lap Sealant', 'Sure-Seal EPDM Lap Sealant Product Data Sheet (PDS)'],
    w ? ['White One-Part Pourable Sealer', 'White One-Part Pourable Sealer Product Data Sheet PDS'] : ['One-Part Pourable Sealer', 'Sure-Seal EPDM One Part Pourable Sealer Product Data Sheet PDS'],
    ['Pressure-Sensitive Pourable Sealer Pockets', 'Pressure-Sensitive Pourable Sealer Pockets Product Data Sheet'],
    ['Pressure-Sensitive Elastoform Flashing', 'EPDM Pressure-Sensitive Elastoform Flashing Product Data Sheet (PDS)'],
    ['Pressure-Sensitive Cured Cover Strip', 'EPDM Pressure-Sensitive Cured Cover Strip Product Data Sheet (PDS)'],
    ['Pressure-Sensitive Pipe Seals', 'Pressure-Sensitive Pipe Seals Product Data Sheet (PDS)'],
    ['Pressure-Sensitive T-Joint Covers', 'EPDM Pressure-Sensitive T-Joint Covers Product Data Sheet PDS'],
    ['Pressure-Sensitive Inside/Outside Corners', 'Pressure-Sensitive Inside/Outside Corners Product Data Sheet'],
  ],
  TPO: () => [
    ['Weathered Membrane Cleaner', 'Weathered Membrane Cleaner Product Data Sheet PDS'],
    ['Sure-Weld TPO Cut-Edge Sealant', 'Sure-Weld TPO Cut-Edge Sealant Product Data Sheet PDS'],
    ['Water Cut-Off Mastic', 'Water Cut-Off Mastic Product Data Sheet PDS'],
    ['Universal Single-Ply Sealant', 'Universal Single-Ply Sealant Product Data Sheet'],
    ['Sure-Weld TPO Non-Reinforced Flashing', 'Sure-Weld TPO Non-Reinforced Flashing Product Data Sheet PDS'],
    ['Sure-Weld TPO Pipe Seals', 'Sure-Weld TPO Pipe Seals Product Data Sheet (PDS/TDB)'],
    ['Sure-Weld TPO T-Joint Covers', 'Sure-Weld TPO T-Joint Covers Product Data Sheet PDS'],
    ['Sure-Weld TPO Inside Corners', 'Sure-Weld TPO Inside Corners Product Data Sheet PDS'],
    ['Sure-Weld TPO Outside Corners', 'Sure-Weld TPO Outside Corners Product Data Sheet PDS'],
    ['Sure-Weld TPO Molded Sealant Pockets', 'Sure-Weld TPO Molded Sealant Pockets Product Data Sheet PDS'],
  ],
  PVC: () => [
    ['Sure-Flex PVC and KEE HP Membrane Cleaner', 'Sure-Flex PVC and KEE HP Membrane Cleaner Product Data Sheet (PDS)'],
    ['PVC Cut-Edge Sealant', 'PVC Cut-Edge Sealant Product Data Sheet PDS'],
    ['Water Cut-Off Mastic', 'Water Cut-Off Mastic Product Data Sheet PDS'],
    ['Universal Single-Ply Sealant', 'Universal Single-Ply Sealant Product Data Sheet'],
    ['Sure-Flex PVC Non-Reinforced Flashing', 'Sure-Flex PVC Non-Reinforced Flashing Product Data Sheet'],
    ['Sure-Flex PVC Pipe Seals', 'Sure-Flex PVC Pipe Seals Product Data Sheet (PDS)'],
    ['Sure-Flex PVC T-Joint Covers', 'Sure-Flex PVC T-Joint Covers Product Data Sheet'],
    ['Sure-Flex PVC Inside Corners', 'Sure-Flex PVC Inside Corners Product Data Sheet'],
    ['Sure-Flex PVC Outside Corners', 'Sure-Flex PVC Outside Corners Product Data Sheet'],
    ['Sure-Flex PVC Molded Sealant Pockets', 'Sure-Flex PVC Molded Sealant Pockets Product Data Sheet'],
  ],
};

/* ---------- 4. Membrane ---------- */
function membraneOf(text) {
  const t = String(text || '');
  const fam = /TPO|Sure-Weld/i.test(t) ? 'TPO' : /PVC|Sure-Flex|KEE/i.test(t) ? 'PVC' : /EPDM|Sure-Seal|Sure-White|Sure-Tough|Rubber/i.test(t) ? 'EPDM' : '';
  const mil = (/(\d{2,3})[- ]?mil/i.exec(t) || [])[1] || '';
  const fleece = /FleeceBACK/i.test(t);
  const rl = /RapidLock|\bRL\b/i.test(t);
  const afx = /AFX/i.test(t);
  const color = /white|Sure-White/i.test(t) ? 'White' : /gray|grey/i.test(t) ? 'Gray' : /tan\b/i.test(t) ? 'Tan' : fam === 'EPDM' ? 'Black' : 'White';
  const kee = /KEE/i.test(t);
  const reinforced = /Sure-Tough|reinforced/i.test(t) && !/non-reinforced/i.test(t);
  const att = /mechanically (fastened|attached)/i.test(t) ? 'mf' : /ballast/i.test(t) ? 'bal' : /(Flexible FAST|FAST™|FAST adhesive|splatter|bead)/i.test(t) ? 'fast' : rl ? 'rl' : /adhered|adhesive/i.test(t) ? 'adh' : fleece ? 'fast' : 'adh';
  let pds = '', name = '';
  if (fam === 'EPDM') {
    if (fleece && rl) pds = 'FleeceBACK RapidLock RL EPDM Membrane Product Data Sheet';
    else if (fleece && afx) pds = 'FleeceBACK AFX EPDM Membrane Product Data Sheet (PDS)';
    else if (fleece) pds = 'FleeceBACK EPDM Membranes w/FAT Product Data Sheet (PDS)';
    else if (/Sure-Tough/i.test(t) || reinforced) pds = 'Sure-Tough EPDM Reinforced Membrane Product Data Sheet (PDS)';
    else if (color === 'White') pds = 'Sure-White EPDM Membrane Product Data Sheet (PDS)';
    else pds = 'Sure-Seal EPDM Dusted Non-Reinforced Membrane Product Data Sheet PDS';
    name = `${mil ? mil + '-mil ' : ''}${fleece ? 'FleeceBACK ' + (rl ? 'RapidLock (RL) ' : afx ? 'AFX ' : '') : ''}${color === 'White' ? 'Sure-White' : /Sure-Tough/i.test(t) ? 'Sure-Tough' : 'Sure-Seal'} EPDM`;
  } else if (fam === 'TPO') {
    if (fleece && rl) pds = 'FleeceBACK RapidLock RL TPO Membrane PDS';
    else if (fleece && afx) pds = 'FleeceBACK AFX TPO Membranes Product Data Sheet';
    else if (fleece) pds = 'FleeceBACK TPO Membranes Product Data Sheet PDS';
    else if (/SAT/.test(t)) pds = 'Sure-Weld TPO SAT Reinforced Membrane Product Data Sheet';
    else if (/SeamShield/i.test(t)) pds = 'Sure-Weld TPO with SeamShield Protective Film Product Data Sheet (PDS)';
    else pds = 'Sure-Weld TPO Reinforced Membrane Product Data Sheet PDS';
    name = `${mil ? mil + '-mil ' : ''}${fleece ? 'FleeceBACK ' + (rl ? 'RapidLock (RL) ' : afx ? 'AFX ' : '') : ''}Sure-Weld TPO (${color})`;
  } else if (fam === 'PVC') {
    if (fleece && rl) pds = 'FleeceBACK RapidLock RL PVC Membrane Product Data Sheet';
    else if (fleece && kee) pds = 'FleeceBACK KEE HP Polyester Membrane Product Data Sheet';
    else if (fleece) pds = 'FleeceBACK PVC Polyester Membrane Product Data Sheet';
    else if (kee) pds = 'Sure-Flex KEE HP Membrane Product Data Sheet';
    else pds = 'Sure-Flex PVC Membrane Product Data Sheet';
    name = `${mil ? mil + '-mil ' : ''}${fleece ? 'FleeceBACK ' + (rl ? 'RapidLock (RL) ' : '') : ''}Sure-Flex ${kee ? 'KEE HP' : 'PVC'} (${color})`;
  }
  return { fam, mil, fleece, rl, afx, color, kee, reinforced, att, pds, name };
}

/* ---------- 5. Analyse letter options ---------- */
const LAYER_LABELS = /insulation|cover ?board|recover|thermal barrier|roof board|underlayment|board/i;
function analyse(letter, optIdx) {
  const opts = (optIdx && optIdx.length ? optIdx : letter.options.map((_, i) => i)).map(i => letter.options[i]).filter(Boolean);
  const all = opts.flatMap(o => o.fields);
  const memF = all.find(f => /membrane/i.test(f.label));
  const mem = membraneOf(memF ? memF.value : all.map(f => f.value).join(' '));
  const found = new Map();
  for (const f of all) {
    if (f.auto) continue; // fastening rows added from Carlisle's tables name optional products; not part of the assembly list
    let txt = (f.label + ': ' + (f.add ? f.value.replace(f.add, '') : f.value)).replace(/[®™]/g, '');
    for (const p of CAT) {
      if (p.re.test(txt)) {
        if (!found.has(p.id)) found.set(p.id, { ...p, text: f.value, label: f.label });
        // stop the generic InsulBase/SecurShield matching inside the same phrase
        txt = txt.replace(p.re, ' ');
      }
    }
  }
  const prods = [...found.values()];
  const decks = [...new Set(all.filter(f => /^deck/i.test(f.label)).map(f => f.value))];
  const years = Math.max(0, ...opts.map(o => +o.warranty.years || 0)) || +letter.warranty.years || '';
  const mph = Math.max(0, ...opts.map(o => +o.warranty.mph || 0)) || +letter.warranty.mph || '';
  const edge = all.some(f => /edge metal/i.test(f.label));
  const height = (all.find(f => /height/i.test(f.label)) || {}).value || '';
  // each roof area can have its own membrane (e.g. EPDM on two buildings, TPO on a metal roof)
  const mems = [];
  for (const o of opts) {
    const f = o.fields.find(f => /membrane/i.test(f.label));
    const mm = membraneOf(f ? f.value : o.fields.map(f => f.value).join(' '));
    mm.metal = /purlin|RetroDriller|metal roof|standing[- ]seam/i.test(o.title + ' ' + o.fields.map(f => f.value).join(' '));
    if (!mems.some(x => x.pds === mm.pds && x.att === mm.att && x.metal === mm.metal)) mems.push(mm);
  }
  return { opts, mem, mems, prods, decks, years: String(years || ''), mph: String(mph || ''), edge, height };
}
// selected roof areas grouped by membrane family: one specification section per family
function famGroups(letter, sel) {
  const g = new Map();
  for (const i of sel) {
    const o = letter.options[i]; if (!o) continue;
    const f = o.fields.find(f => /membrane/i.test(f.label));
    const fam = membraneOf(f ? f.value : o.fields.map(f => f.value).join(' ')).fam || 'EPDM';
    if (!g.has(fam)) g.set(fam, []);
    g.get(fam).push(i);
  }
  return [...g].map(([fam, idx]) => ({ fam, idx }));
}
// Carlisle installation documents for a membrane system ([doc name, ticked by default])
function systemInstallDocs(m) {
  const out = [];
  const g = (n, on = true) => out.push([n, on]);
  if (m.fam === 'EPDM') {
    if (m.fleece && m.rl) g('FleeceBACK RL EPDM Form Spec');
    else if (m.fleece && m.att === 'mf') g('Sure-Seal EPDM FleeceBACK Mechanically Fastened Guide Spec');
    else if (m.fleece) g('FleeceBACK EPDM with FAST Adhesive Adhered Guide Spec');
    else if (m.att === 'mf' && /Sure-Tough/i.test(m.name)) g('Sure-Tough EPDM Mechanically Fastened Form Spec');
    else if (m.att === 'mf') g('EPDM Mechanically Fastened Roofing System Guide Spec');
    else g('Sure-Seal / Sure-White EPDM Adhered Roofing System Guide Spec');
    if (m.metal) g('Metal Retrofit Roofing System Specification & Details - EPDM', false);
  } else if (m.fam === 'TPO') {
    if (m.fleece && m.rl) g('FleeceBACK RL TPO Form Spec');
    else if (m.fleece && m.att === 'mf') g('FleeceBACK TPO Mechanically Fastened Roofing System Guide Spec');
    else if (m.fleece) g('FleeceBACK TPO Adhered Roofing System Guide Spec');
    else if (m.att === 'mf') g('Sure-Weld TPO Mechanically-Fastened Guide Spec');
    else g('Sure-Weld Fully Adhered Guide Specification');
    if (m.metal) g('Metal Retrofit - TPO and PVC', false);
  } else if (m.fam === 'PVC') {
    if (m.fleece && m.rl) g('FleeceBACK RL PVC Form Spec');
    else if (m.fleece && m.att === 'mf') g('Sure-Flex PVC FleeceBACK Mechanically-Fastened Guide Spec');
    else if (m.fleece) g('Sure-Flex PVC FleeceBACK Adhered Guide Spec');
    else if (m.att === 'mf') g('Sure-Flex PVC Mechanically Fastened Guide Spec');
    else g('Sure-Flex PVC Adhered Guide Spec');
    if (m.metal) g('Metal Retrofit - TPO and PVC', false);
  }
  return out;
}
function edgeDetail(m) {
  if (m.fleece) return 'FB-1D.1 Carlisle SecurEdge 200';
  if (m.fam === 'TPO') return 'U-1D TPO SecurEdge 200';
  if (m.fam === 'PVC') return 'U-1D PVC SecurEdge 200';
  return m.att === 'mf' ? 'MF-1A SecurEdge 200' : 'U-1A SecurEdge 200';
}

/* ---------- 6. Documents for the submittal ---------- */
function makeFinder(docs) {
  const by = new Map();
  for (const d of docs) by.set(norm(d.n), d);
  return name => name ? (by.get(norm(name)) || docs.find(d => norm(d.n).startsWith(norm(name))) || null) : null;
}
function pickWarranty(docs, a, letter) {
  const txt = (letter.raw || '').toLowerCase();
  const p = /puncture/.test(txt), h = /hail/.test(txt);
  const e2e = a.edge;
  let name = (e2e ? 'Edge-to-Edge - ' : '') + 'Carlisle Golden Seal Total Roofing System Warranty';
  if (e2e) name += p && h ? ' w/ Limited Coverage for Hail & Accidental Punctures' : p ? ' w/ Limited Coverage for Accidental Punctures' : h ? ' w/ Limited Coverage for Hail' : '';
  else name += p && h ? ' - Puncture & Hail' : p ? ' - Puncture' : h ? ' - Hail' : '';
  name += ' - Sample Copy';
  return makeFinder(docs)(name);
}
// Every product named in the letter gets its product data sheet followed by its installation document(s).
function submittalItems(docs, a) {
  const find = makeFinder(docs);
  const items = [];
  const add = (title, docName, group, kind = 'pds', on = true) => {
    const d = find(docName);
    if (!items.some(x => (d && x.doc && x.doc.id === d.id) || (!d && x.title === title))) items.push({ title, doc: d, group, kind, on: !!d && on });
  };
  const mems = a.mems && a.mems.length ? a.mems : [a.mem];
  for (const m of mems) {
    if (m.pds) add(m.name + ' Membrane', m.pds, 'Membrane');
    for (const [n, on] of systemInstallDocs(m)) add(m.name + ' installation', n, 'Membrane', 'inst', on);
  }
  const order = ['tb', 'vb', 'ins', 'insadh', 'cpa', 'fast', 'edge'];
  for (const art of order) for (const p of a.prods.filter(p => p.art === art)) {
    if (p.pds) add(p.name, p.pds, 'Assembly');
    for (const n of p.idoc || []) add(p.name + ' installation', n, 'Assembly', 'inst');
    if (p.id === 'edge') for (const m of mems) add('SecurEdge 200 installation detail', edgeDetail(m), 'Assembly', 'inst');
  }
  if (a.prods.some(p => p.art === 'ins' || p.art === 'tb')) add('Insulation attachment', 'G-09 Insulation Attachment and Details Spec Supplement', 'Assembly', 'inst', false);
  const fams = [...new Set(mems.map(m => m.fam).filter(Boolean))];
  for (const f of fams) if (ACC[f]) for (const [t, n] of ACC[f](mems.some(m => m.fam === f && m.color === 'White'))) add(t, n, 'Accessories');
  return items;
}
// SDS: best effort match by product words
function sdsFor(docs, title) {
  const words = norm(title).split(' ').filter(w => w.length > 2 && !/^(product|data|sheet|pds|membrane|the|and|with)$/.test(w));
  let best = null, bs = 0;
  for (const d of docs) {
    if (!d.t.includes('Safety Data Sheet')) continue;
    const n = norm(d.n);
    const s = words.filter(w => n.includes(w)).length;
    if (s > bs) { bs = s; best = d; }
  }
  return bs >= Math.min(2, words.length) ? best : null;
}

/* ---------- 7. Specification model ---------- */
const SECT = { EPDM: ['07 53 00', 'EPDM THERMOSET SINGLE-PLY ROOFING', 'EPDM thermoset single-ply roofing.', 'ETHYLENE, PROPYLENE, DIENE TERPOLYMER (EPDM) MEMBRANE'],
  TPO: ['07 54 23', 'TPO THERMOPLASTIC SINGLE-PLY ROOFING', 'TPO thermoplastic single-ply roofing.', 'THERMOPLASTIC POLYOLEFIN (TPO) MEMBRANE'],
  PVC: ['07 54 19', 'PVC THERMOPLASTIC SINGLE-PLY ROOFING', 'PVC thermoplastic single-ply roofing.', 'POLYVINYL CHLORIDE (PVC) MEMBRANE'] };

function layerRows(o) {
  const rows = [];
  for (const f of o.fields) {
    if (!LAYER_LABELS.test(f.label) || /^membrane$/i.test(f.label)) continue;
    const v = f.value;
    const cut = v.search(/\b(mechanically|adhered|loose[- ]laid|loose laid|installed|fastened)\b/i);
    const type = clean((cut > 0 ? v.slice(0, cut) : v).replace(/[®™]/g, '').replace(/\[[^\]]*\]/g, '').replace(/^[\d\/."” ]+(thick)?\s*/i, ''));
    const t = thk(v);
    const attach = cut > 0 ? clean(v.slice(cut).replace(/[®™]/g, '')).replace(/\.$/, '') : 'As required by Carlisle for the specified warranty';
    rows.push({ label: f.label, type: type || v, thickness: (/\b(two|2) layers?\b/i.test(v) ? 'Two layers, each ' : /\b(three|3) layers?\b/i.test(v) ? 'Three layers, each ' : '') + (/tapered/i.test(v) ? 'Tapered' + (t ? ', ' + t + ' inch' : '') + ' (slope as indicated on the Contract Drawings)' : t ? t + ' inch' : 'As indicated on the Contract Drawings'), attach: attach.charAt(0).toUpperCase() + attach.slice(1) });
  }
  // top-down order as in letter = top first; spec lists base layer first
  return rows.reverse();
}

function specModel(letter, a, s) {
  // s: {project, rep:{name,company,phone,email}, notes:true, rvalue}
  const fam = a.mem.fam || 'EPDM';
  const [num, title, incl, memArt] = SECT[fam];
  // assembly read from a spec, or a Roof Assembly letter this app wrote: not a Carlisle letter
  const own = !!(letter.own || letter.src === 'spec');
  const M = [];
  const P = (st, t) => M.push([st, t]);
  const note = t => { if (s.notes !== false) P('ARCATnote', '** NOTE TO SPECIFIER ** ' + t); };
  const noMark = t => String(t || '').replace(/[®™]/g, '');
  const optsWith = fn => a.opts.filter(o => o.fields.some(fn)).map(o => o.title).join(', ');
  P('ARCATTitle', 'SECTION ' + num); P('ARCATTitle', ''); P('ARCATTitle', title);
  if (s.project) P('ARCATTitle', s.project);
  const areas = a.opts.map(o => o.title).filter(t => t && !/^(assembly|option \d+)$/i.test(t));
  if (areas.length) P('ARCATTitle', areas.join(' / '));
  P('ARCATNormal', '');
  P('ARCATNormal', 'Based on ' + (own ? 'roof assembly' : 'Carlisle assembly letter') + (letter.date ? ' dated ' + letter.date : '') + (letter.signer ? ' (' + letter.signer + ')' : '') + '. Roof areas: ' + a.opts.map(o => o.title).join('; ') + '.');
  P('ARCATNormal', '');
  // PART 1
  P('ARCATPart', 'GENERAL');
  P('ARCATArticle', 'SECTION INCLUDES');
  P('ARCATParagraph', incl); P('ARCATParagraph', 'Membrane flashings.'); P('ARCATParagraph', 'Metal flashings.'); P('ARCATParagraph', 'Roof insulation.');
  if (a.prods.some(p => p.art === 'vb')) P('ARCATParagraph', 'Air and vapor barrier.');
  P('ARCATArticle', 'RELATED SECTIONS');
  ['Section 05 31 23 - Steel Roof Decking.', 'Section 06 10 00 - Rough Carpentry.', 'Section 07 62 00 - Sheet Metal Flashing and Trim.', 'Section 07 70 00 - Roof and Wall Specialties and Accessories.'].forEach(t => P('ARCATParagraph', t));
  P('ARCATArticle', 'REFERENCES');
  P('ARCATParagraph', 'American Society of Civil Engineers (ASCE) - ASCE 7 - Minimum Design Loads for Buildings and Other Structures, Current Revision.');
  P('ARCATParagraph', 'ANSI/SPRI WD-1 "Wind Design Standard for Roofing Assemblies".');
  P('ARCATParagraph', 'ASTM International (ASTM):');
  const astm = [];
  if (a.prods.some(p => /ib|ss/.test(p.id))) astm.push('ASTM C 1289 - Standard Specification for Faced Rigid Cellular Polyisocyanurate Thermal Insulation Board.');
  if (a.prods.some(p => p.art === 'tb')) astm.push('ASTM C 1177 - Standard Specification for Glass Mat Gypsum Substrate for Use as Sheathing.');
  if (a.prods.some(p => /insulfoam/.test(p.id))) astm.push('ASTM C 578 - Standard Specification for Rigid, Cellular Polystyrene Thermal Insulation.');
  if (fam === 'EPDM') astm.push('ASTM D 412 - Standard Test Methods for Vulcanized Rubber and Thermoplastic Elastomers-Tension.', 'ASTM D 624 - Standard Test Method for Tear Strength of Conventional Vulcanized Rubber and Thermoplastic Elastomers.', 'ASTM D 4637 - Standard Specification for EPDM Sheet Used In Single-Ply Roof Membrane.');
  if (fam === 'TPO') astm.push('ASTM D 6878 - Standard Specification for Thermoplastic Polyolefin Based Sheet Roofing.');
  if (fam === 'PVC') astm.push(a.mem.kee ? 'ASTM D 6754 - Standard Specification for Ketone Ethylene Ester Based Sheet Roofing.' : 'ASTM D 4434 - Standard Specification for Poly(Vinyl Chloride) Sheet Roofing.');
  astm.push('ASTM D 4263 - Standard Test Method for Indicating Moisture in Concrete by the Plastic Sheet Method.', 'ASTM E 96 - Standard Test Methods for Water Vapor Transmission of Materials.');
  astm.forEach(t => P('ARCATSubPara', t));
  P('ARCATParagraph', 'International Code Council (ICC):'); P('ARCATSubPara', 'International Building Code (IBC).');
  P('ARCATParagraph', 'National Roofing Contractors Association (NRCA) - Low Slope Roofing and Waterproofing Manual, Current Edition.');
  P('ARCATParagraph', 'Sheet Metal and Air Conditioning Contractors National Association, Inc. (SMACNA) - Architectural Sheet Metal Manual.');
  P('ARCATParagraph', 'Underwriters Laboratories (UL):'); P('ARCATSubPara', 'TGFU R1306 - "Roofing Systems and Materials Guide".'); P('ARCATSubPara', 'UL-790 - Standard Test Method for Fire Tests of Roof Coverings.');
  P('ARCATArticle', 'DESIGN CRITERIA');
  P('ARCATParagraph', 'Wind Uplift Performance:');
  P('ARCATSubPara', 'Roof system is designed to withstand wind uplift forces as calculated using the current revision of ASCE-7.');
  P('ARCATSubPara', a.mph ? `Roof system shall qualify for a Carlisle warranty with ${a.mph} MPH wind speed coverage, as stated in the Carlisle assembly letter.` : 'Carlisle offers a standard 120 MPH wind speed warranty. Please contact Carlisle if a higher wind speed warranty is desired.');
  P('ARCATParagraph', 'Fire Resistance Performance:'); P('ARCATSubPara', 'Roof system will achieve a UL Class A rating when tested in accordance with UL-790.');
  if (s.rvalue) P('ARCATParagraph', 'Thermal Performance: Roof system will achieve a minimum R value not less than R - ' + s.rvalue + '.');
  P('ARCATParagraph', 'Drainage: Provide a roof system with positive drainage where all standing water dissipates within 48 hours after precipitation ends.');
  P('ARCATParagraph', 'Building Codes:'); P('ARCATSubPara', 'Roof system will meet the requirements of all federal, state and local code bodies having jurisdiction.');
  P('ARCATArticle', 'SUBMITTALS');
  P('ARCATParagraph', 'Submit under provisions of Section 01 30 00.');
  P('ARCATParagraph', "Product Data: Manufacturer's data sheets on each product to be used, including:");
  ['Preparation instructions and recommendations.', 'Storage and handling requirements and recommendations.', 'Installation methods.'].forEach(t => P('ARCATSubPara', t));
  P('ARCATParagraph', 'Detail Drawings:');
  P('ARCATSubPara', 'Submit approved plan, section, elevation or isometric drawings which detail the appropriate methods for all flashing conditions found on the project.');
  P('ARCATSubPara', 'Coordinate approved drawings with locations found on the Contract Drawings.');
  P('ARCATParagraph', 'Carlisle assembly letter confirming the roof system is acceptable for issuance of the specified warranty.');
  P('ARCATArticle', 'QUALITY ASSURANCE');
  P('ARCATParagraph', 'Manufacturer Qualifications: All products specified in this section will be supplied by a single manufacturer with a minimum of twenty (20) years experience.');
  P('ARCATParagraph', 'Installer Qualifications:');
  P('ARCATSubPara', 'All products listed in this section are to be installed by a single installer with a minimum of five (5) years demonstrated experience in installing products of the same type and scope as specified.');
  P('ARCATSubPara', 'Installer must be a Carlisle Authorized Roofing Applicator capable of extending the specified Carlisle warranty.');
  P('ARCATArticle', 'DELIVERY, STORAGE, AND HANDLING');
  P('ARCATParagraph', "Store products in manufacturer's unopened packaging until ready for installation.");
  P('ARCATParagraph', 'Store and dispose of hazardous materials, and materials contaminated by hazardous materials, in accordance with requirements of local authorities having jurisdiction.');
  P('ARCATArticle', 'PROJECT CONDITIONS');
  ["Maintain environmental conditions (temperature, humidity, and ventilation) within limits recommended by manufacturer for optimum results. Do not install products under environmental conditions outside manufacturer's absolute limits.",
    "Refer to Carlisle's Roofing System specification, Part II - Application, for General Job Site Considerations.",
    'Safety Data Sheets (SDS) must be on location at all times during the transportation, storage and application of materials.',
    'When positioning membrane sheets, exercise care to locate all field splices away from low spots and out of drain sumps. All field splices should be shingled to prevent bucking of water.',
    'When loading materials onto the roof, the Carlisle Authorized Roofing Applicator must comply with the requirements of the building owner to prevent overloading and possible disturbance to the building structure.',
    "Proceed with roofing work only when weather conditions are in compliance with the manufacturer's recommended limitations, and when conditions will permit the work to proceed in accordance with the manufacturer's requirements and recommendations.",
    'Proceed with work so new roofing materials are not subject to construction traffic. When necessary, new roof sections shall be protected and inspected upon completion for possible damage.',
    'Provide protection, such as 3/4 inch thick plywood, for all roof areas exposed to traffic during construction. Plywood must be smooth and free of fasteners and splinters.',
    'The surface on which the insulation or roofing membrane is to be applied shall be clean, smooth, dry, and free of projections or contaminants that would prevent proper application of or be incompatible with the new installation, such as fins, sharp edges, foreign materials, oil and grease.',
    'New roofing shall be complete and weathertight at the end of the work day.',
    'Contaminants such as grease, fats and oils shall not be allowed to come in direct contact with the roofing membrane.'].forEach(t => P('ARCATParagraph', t));
  P('ARCATArticle', 'WARRANTY');
  P('ARCATParagraph', "At project closeout, provide to Owner or Owners Representative an executed copy of the manufacturer's Total System warranty, outlining its terms, conditions, and exclusions from coverage.");
  P('ARCATSubPara', (a.years ? a.years + ' years' : 'Duration as stated in the Carlisle assembly letter') + (a.mph ? `, with ${a.mph} MPH wind speed coverage.` : '.'));
  if (/puncture/i.test(letter.raw)) P('ARCATSubPara', 'Coverage to be extended to include accidental punctures in accordance with terms stated in the Warranty document.');
  if (/hail/i.test(letter.raw)) P('ARCATSubPara', 'Coverage to be extended to include hail in accordance with terms stated in the Warranty document.');
  if (a.edge) P('ARCATSubPara', 'Coverage to be extended to include roof edge metal water tightness in accordance with terms stated in the Warranty document.');
  // PART 2
  P('ARCATPart', 'PRODUCTS');
  P('ARCATArticle', 'MANUFACTURERS');
  const r = s.rep || {};
  const repTxt = [[r.name, r.phone].filter(Boolean).join(' '), r.email, r.company].filter(Boolean).join('; ');
  P('ARCATParagraph', 'Acceptable Manufacturer: Carlisle SynTec Systems, which is located at: P. O. Box 7000; Carlisle, PA 17013; Toll Free Tel: 800-4-SYNTEC; Tel: 717-245-7000; Fax: 717-245-7053; ' + (repTxt ? repTxt + '; ' : '') + 'Web: https://www.carlislesyntec.com.');
  P('ARCATParagraph', 'Requests for substitutions will be considered in accordance with provisions of Section 01 60 00.');
  P('ARCATArticle', 'SCOPE / APPLICATION');
  P('ARCATParagraph', 'Roof System: Provide a waterproof roof system, capable of withstanding uplift forces as specified in Design Criteria.');
  P('ARCATParagraph', 'Base Flashing: Provide a waterproof, fully adhered base flashing system at all penetrations, plane transitions and terminations.');
  P('ARCATParagraph', 'Insulation: Provide a roof insulation system beneath the finish membrane.');
  const art = (key, heading, extra) => {
    const ps = a.prods.filter(p => p.art === key);
    if (!ps.length && !extra) return;
    P('ARCATArticle', heading);
    for (const p of ps) { P('ARCATParagraph', p.spec({ fam }, p.text)); (p.more || []).forEach(t => P('ARCATParagraph', t)); }
    (extra || []).forEach(t => P('ARCATParagraph', t));
  };
  art('vb', 'AIR AND VAPOR BARRIER');
  art('tb', 'THERMAL BARRIER / ROOF BOARD');
  art('ins', 'INSULATION');
  art('insadh', 'INSULATION ADHESIVE');
  // membrane
  P('ARCATArticle', memArt);
  const m = a.mem;
  if (fam === 'EPDM') {
    if (m.fleece) {
      P('ARCATParagraph', `Furnish FleeceBACK ${m.rl ? 'RapidLock (RL) ' : m.afx ? 'AFX ' : ''}${m.color === 'White' ? 'Sure-White' : 'Sure-Seal'} (EPDM) ${m.mil || '115'}-mil membrane. The membrane shall conform to the minimum physical properties of ASTM D4637, Type III (Fabric-backed membrane). Membrane sheets are 10' wide and 50' or 100' long and incorporate factory-applied splice tape (FAT) along the length of the membrane.`);
      if ((m.mil || '115') === '115') { P('ARCATParagraph', 'Dynamic Puncture Resistance (ASTM D5635-04a) of 20 joules for 115-mil.'); P('ARCATParagraph', 'Static Puncture Resistance (ASTM D120) of 19 lbf for 115-mil.'); }
    } else if (m.reinforced) P('ARCATParagraph', `Furnish Sure-Tough reinforced EPDM ${m.mil || '60'}-mil membrane conforming to the minimum physical properties of ASTM D4637, Type II (scrim or fabric internally reinforced).`);
    else P('ARCATParagraph', `Furnish ${m.color === 'White' ? 'Sure-White' : 'Sure-Seal'} non-reinforced EPDM ${m.mil || '60'}-mil membrane (${m.color}) conforming to the minimum physical properties of ASTM D4637, Type I.`);
  } else if (fam === 'TPO') {
    P('ARCATParagraph', `Furnish ${m.fleece ? 'FleeceBACK ' + (m.rl ? 'RapidLock (RL) ' : m.afx ? 'AFX ' : '') : ''}Sure-Weld reinforced TPO ${m.mil || '60'}-mil membrane (${m.color}) conforming to the minimum physical properties of ASTM D6878${m.fleece ? ', with a polyester fleece backing' : ''}.`);
  } else {
    P('ARCATParagraph', `Furnish ${m.fleece ? 'FleeceBACK ' + (m.rl ? 'RapidLock (RL) ' : '') : ''}Sure-Flex ${m.kee ? 'KEE HP' : 'PVC'} ${m.mil || '60'}-mil membrane (${m.color}) conforming to the minimum physical properties of ${m.kee ? 'ASTM D6754' : 'ASTM D4434, Type III'}${m.fleece ? ', with a polyester fleece backing' : ''}.`);
  }
  const cpaExtra = [];
  if (m.fleece && (m.att === 'fast') && a.prods.some(p => p.id === 'ffast')) cpaExtra.push('Flexible FAST Adhesive: A spray or extruded applied, two-component, polyurethane, low-rise expanding foam adhesive used to securely bond FleeceBACK membranes to a variety of substrates.');
  if (fam === 'EPDM') cpaExtra.push('Sure-Seal Low-VOC Primer: Used to prepare EPDM membrane splice areas and flashings prior to the application of pressure-sensitive products.', 'Lap Sealant: Used to seal exposed edges of membrane splices and flashings.', 'Pourable Sealer: Used to seal around hard-to-flash penetrations within sealant pockets.', 'Water Cut-Off Mastic: Used beneath terminations to provide a compression seal.', 'Weathered Membrane Cleaner: Used to clean exposed or weathered membrane prior to splicing or flashing.');
  if (fam === 'TPO') cpaExtra.push('Sure-Weld TPO Cut-Edge Sealant: Used to seal cut edges of reinforced TPO membrane.', 'Weathered Membrane Cleaner: Used to clean exposed or weathered membrane prior to hot-air welding.', 'Water Cut-Off Mastic: Used beneath terminations to provide a compression seal.', 'Universal Single-Ply Sealant: Used as a sealant at terminations and within sealant pockets.');
  if (fam === 'PVC') cpaExtra.push('Sure-Flex PVC and KEE HP Membrane Cleaner: Used to clean membrane prior to hot-air welding.', 'PVC Cut-Edge Sealant: Used to seal cut edges of reinforced PVC membrane.', 'Water Cut-Off Mastic: Used beneath terminations to provide a compression seal.', 'Universal Single-Ply Sealant: Used as a sealant at terminations and within sealant pockets.');
  art('cpa', 'CLEANERS, PRIMERS, ADHESIVES AND SEALANTS', cpaExtra);
  art('fast', 'FASTENING COMPONENTS');
  P('ARCATArticle', 'FLASHING ACCESSORIES');
  if (fam === 'EPDM') ['Pressure-Sensitive Elastoform Flashing: Uncured EPDM flashing with factory-laminated pressure-sensitive tape, for flashing inside and outside corners and penetrations.', 'Pressure-Sensitive Cured Cover Strip: Cured EPDM strip with factory-laminated pressure-sensitive tape, for stripping in metal edges and end laps.', 'Pressure-Sensitive Pipe Seals, T-Joint Covers, Inside/Outside Corners and Pourable Sealer Pockets: Pre-molded EPDM accessories with factory-laminated pressure-sensitive tape.'].forEach(t => P('ARCATParagraph', t));
  else { const n = fam === 'TPO' ? 'Sure-Weld TPO' : 'Sure-Flex PVC'; [n + ' Non-Reinforced Flashing: Used for flashing inside and outside corners, penetrations and other details where reinforced membrane is impractical.', n + ' Pipe Seals, T-Joint Covers, Inside and Outside Corners and Molded Sealant Pockets: Pre-molded accessories for hot-air welding to the field membrane.'].forEach(t => P('ARCATParagraph', t)); }
  art('edge', 'EDGINGS AND TERMINATIONS', a.prods.some(p => p.art === 'edge') ? null : ['Termination Bar, edge metal and copings as noted on the Contract Drawings and as required by Carlisle.']);
  // PART 3
  P('ARCATPart', 'EXECUTION');
  P('ARCATArticle', 'EXAMINATION');
  P('ARCATParagraph', 'Do not begin installation until substrates have been properly prepared.');
  P('ARCATParagraph', 'If substrate preparation is the responsibility of another installer, notify Architect of unsatisfactory preparation before proceeding.');
  P('ARCATArticle', 'PREPARATION');
  P('ARCATParagraph', 'Clean surfaces thoroughly prior to installation.');
  P('ARCATParagraph', 'Prepare surfaces using the methods recommended by the manufacturer for achieving the best result for the substrate under the project conditions.');
  P('ARCATParagraph', 'Do not commence work until all other work trades have completed jobs that require them to traverse the deck on foot or with equipment.');
  const vbF = a.opts.flatMap(o => o.fields).find(f => /vapor/i.test(f.label));
  if (vbF) P('ARCATParagraph', 'Air/Vapor Barrier: Install ' + vbF.value.replace(/\.$/, '') + ', in accordance with the manufacturer\'s current application guidelines.');
  else P('ARCATParagraph', 'A vapor retarder / temporary roof (Carlisle VapAir Seal 725TR Air & Vapor Barrier/Temporary Roof or Carlisle VapAir Seal MD Air & Vapor Barrier) may be applied to protect the inside of the structure prior to the roof system installation.');
  const prim = a.opts.flatMap(o => o.fields).find(f => /primer/i.test(f.label));
  if (prim) P('ARCATParagraph', 'Primer: Prime the deck with ' + noMark(prim.value).replace(/\.$/, '') + (a.opts.length > 1 ? ' (' + optsWith(f => /primer/i.test(f.label)) + ')' : '') + '.');
  for (const p of a.prods.filter(p => p.art === 'vb')) { P('ARCATParagraph', p.name + ':'); (p.inst || ["Install in accordance with the manufacturer's current application guidelines, rolling all laps."]).forEach(t => P('ARCATSubPara', t)); }
  for (const p of a.prods.filter(p => p.art === 'cpa' && /primer|cav-?grip|ccw/i.test(p.name)))
    P('ARCATSubPara', `${p.name}: Apply to clean, dry substrates at the coverage rate published by the manufacturer and allow to flash off before installing subsequent materials. Follow the manufacturer's installation advisory for temperature limits and equipment.`);
  note('Insulation layers and attachment below are taken from the Carlisle assembly letter. Confirm with the Contract Drawings.');
  P('ARCATArticle', 'INSULATION - SYSTEM DESIGN');
  for (const o of a.opts) {
    const deck = (o.fields.find(f => /^deck/i.test(f.label)) || {}).value;
    P('ARCATParagraph', `${o.title}${deck ? ' (Deck: ' + deck.replace(/\.$/, '') + ')' : ''}:`);
    for (const l of layerRows(o)) {
      P('ARCATSubPara', l.label + ':');
      P('ARCATSubSub1', 'Type: ' + l.type);
      P('ARCATSubSub1', 'Thickness: ' + l.thickness);
      P('ARCATSubSub1', 'Attachment Method: ' + l.attach);
    }
  }
  P('ARCATArticle', 'INSULATION PLACEMENT');
  ['Install insulation or membrane underlayment in multiple layers over the substrate with boards butted tightly together with no joints or gaps greater than 1/4 inch (6 mm). Stagger joints both horizontally and vertically.',
    "Secure insulation to the substrate with the required mechanical fasteners or insulation adhesive in accordance with the manufacturer's current application guidelines.",
    'Do not install wet, damaged or warped insulation boards.',
    'Stagger joints in one direction unless joints are to be taped. Install insulation boards snug. Gaps between board joints shall not exceed 1/4 inch (6 mm). Fill all gaps in excess of 1/4 inch (6 mm) with same insulation material.',
    'Wood nailers must be at least 3 1/2 inches (89 mm) wide or 1 inch (25 mm) wider than adjacent metal flange. Thickness must equal that of insulation but not less than 1 inch (25 mm) thickness.',
    'Miter and fill the edges of the insulation boards at ridges, valleys and other changes in plane to prevent open joints or irregular surfaces. Avoid breaking or crushing of the insulation at the corners.',
    'Do not install any more insulation than will be completely waterproofed each day.'].forEach(t => P('ARCATParagraph', t));
  P('ARCATArticle', 'INSULATION ATTACHMENT');
  const allTxt = a.opts.flatMap(o => o.fields).map(f => f.value).join(' ');
  for (const o of a.opts) {
    const ls = o.fields.filter(f => LAYER_LABELS.test(f.label) && !/^membrane$/i.test(f.label));
    if (!ls.length) continue;
    P('ARCATParagraph', o.title + ': install the following as stated in the Carlisle assembly letter.');
    for (const f of ls) P('ARCATSubPara', f.label + ': ' + noMark(f.value).replace(/\s*\[/g, ' (').replace(/\]/g, ')').replace(/\s+/g, ' ').replace(/\.?$/, '.'));
  }
  for (const p of a.prods.filter(p => p.art === 'insadh')) {
    P('ARCATParagraph', `${p.name}: Apply in continuous beads at the spacing listed above for each layer (field, perimeter and corners) as stated in the Carlisle assembly letter. Set boards into the adhesive before it skins over, walk in or roll each board, and add temporary weight until the adhesive cures. Follow the manufacturer's quick reference guide for coverage rates and temperature limits.`);
  }
  for (const p of a.prods.filter(p => p.art === 'fast' && /InsulFast|ASAP|HP Fastener|HP-X Fastener|CD-10/i.test(p.name)))
    P('ARCATParagraph', `${p.name}: Install at the rate and pattern stated in the Carlisle assembly letter (field, perimeter and corners) with the penetration into the deck required by the manufacturer. Drive fasteners flush with the plate; do not overdrive.`);
  if (/mechanically fastened|mechanically attached/i.test(allTxt)) P('ARCATParagraph', 'Mechanically fastened insulation: Secure each board with Carlisle fasteners and 3 inch insulation plates at the fastening rate stated in the Carlisle assembly letter and required for the specified warranty and wind uplift performance, in the field, perimeter and corners.');
  if (/adhered|adhesive/i.test(layerRows({ fields: a.opts.flatMap(o => o.fields) }).map(l => l.attach).join(' ')))
    P('ARCATParagraph', 'Install insulation layers, maximum 4 feet by 4 feet (1220 mm by 1220 mm), applied with adhesive, coverage rate as necessary to achieve the specified attachment and uplift rating. Press each board firmly into place after adhesive develops strings when touched, typically 1-1/2 to 2 minutes after adhesive was applied, and roll with a weighted roller. Add temporary weight and use relief cuts to ensure boards are well adhered. Stagger the joints of additional layers by a minimum of 6 inches (152 mm).');
  if (/loose[- ]laid/i.test(allTxt)) P('ARCATParagraph', 'Loose laid layers: Install loose laid layers as stated in the Carlisle assembly letter; overlying layers shall be attached through to the deck as specified.');
  // membrane placement
  if (m.fleece && m.rl) {
    P('ARCATArticle', `MEMBRANE PLACEMENT AND ATTACHMENT (FleeceBACK RapidLock Fully Adhered)`);
    P('ARCATParagraph', 'Prior to membrane placement, the surface of the RapidLock insulation must be cleaned of dust and other foreign matter using a fine push broom or a blower.');
    P('ARCATParagraph', 'Remove the RapidLock fleece release film on one half of the sheet starting from the split in the liner at the middle of the sheet, or pull both release liners off simultaneously from underneath the membrane at a low angle.');
    P('ARCATParagraph', `Roll the membrane onto the substrate while avoiding wrinkles. Maintain a large curve (radius) on the leading edge of the membrane to help eliminate creases and bubbles that cannot be removed after the sheet is in place.`);
    P('ARCATParagraph', `Broom the sheet and then roll the membrane in place using a 30" wide 150-lb weighted segmented roller, starting from the middle of the sheet and working towards the outer edge.`);
  } else if (m.fleece && m.att !== 'mf') {
    P('ARCATArticle', 'MEMBRANE PLACEMENT AND ATTACHMENT (FleeceBACK Fully Adhered)');
    const memTxt = a.opts.flatMap(o => o.fields).filter(f => /membrane/i.test(f.label)).map(f => f.value).join(' ');
    const msp = (/(\d+(?:\.\d+)?)\s*(?:["”″]|-?inch(?:es)?)?\s*(?:o\.?c\.?|on[- ]center)/i.exec(memTxt) || [])[1];
    P('ARCATParagraph', `Apply Flexible FAST Adhesive to the substrate${/splatter/i.test(memTxt) ? ' in a splatter pattern or' : ''} in beads spaced ${msp ? msp + ' inches on center, as stated in the Carlisle assembly letter,' : 'as stated in the Carlisle assembly letter'} in the field, perimeter and corners.`);
    P('ARCATParagraph', 'Position the FleeceBACK membrane into the adhesive before it skins over, avoiding wrinkles, and roll the membrane with a weighted segmented roller to ensure full contact.');
  } else if (m.att === 'mf') {
    P('ARCATArticle', 'MEMBRANE PLACEMENT AND ATTACHMENT (Mechanically Attached)');
    P('ARCATParagraph', "Unroll and position membrane without stretching. Allow the membrane to relax for approximately 1/2 hour prior to attachment. Provide and secure both perimeter and field membrane sheets in accordance with the manufacturer's most current specifications and details.");
    for (const o of a.opts) {
      const f = o.fields.find(f => /membrane/i.test(f.label)); if (!f) continue;
      const i = f.value.search(/mechanically (fastened|attached)/i); if (i < 0) continue;
      const how = noMark(f.value.slice(i)).replace(/\s*\[[^\]]*\]/g, '').replace(/\s+/g, ' ').replace(/^mechanically (fastened|attached)\s*/i, '').replace(/\band (fastened|secured|attached) with\b/i, 'with').replace(/\.$/, '');
      // first sentence = fasteners and plates; the rest (sheet widths, half sheets, coastal note) gets its own paragraph
      const k = how.search(/\.\s+(?=[A-Z0-9])/), first = k < 0 ? how : how.slice(0, k), rest = k < 0 ? '' : how.slice(k + 1).trim();
      P('ARCATParagraph', `${a.opts.length > 1 ? o.title + ': ' : ''}Secure the membrane ${first}, centered over the pre-printed marks approximately 1-1/2 inches from the edge of the membrane sheet.`);
      if (rest) P('ARCATParagraph', rest.replace(/\.?$/, '.'));
    }
    P('ARCATParagraph', "Install adjoining membrane sheets in the same manner, overlapping to cover the fasteners and plates, in accordance with the manufacturer's current application requirements.");
  } else {
    P('ARCATArticle', 'MEMBRANE PLACEMENT AND ATTACHMENT (Fully Adhered)');
    P('ARCATParagraph', 'Position membrane sheets over the acceptable substrate without stretching. Allow the membrane to relax before bonding.');
    P('ARCATParagraph', 'Fold the sheet back onto itself and apply bonding adhesive to the exposed underside of the membrane and the corresponding substrate area at the coverage rate required by the manufacturer. Do not apply bonding adhesive to the splice area.');
    P('ARCATParagraph', 'Roll the coated membrane into the coated substrate while avoiding wrinkles, and brush down the bonded section with a stiff push broom to achieve full contact.');
  }
  P('ARCATParagraph', 'Position and unroll successive sheets and align to provide for the minimum splice width required by the manufacturer.');
  P('ARCATArticle', 'MEMBRANE SPLICING');
  if (fam === 'EPDM') {
    ['Overlap adjacent sheets and mark a line 1/2 inch out from the top sheet.',
      'Fold the top sheet back and clean the dry splice area (minimum 2 1/2 inches (64 mm) wide) of both membrane sheets with Sure-Seal Primer as required by the membrane manufacturer.',
      'Where Splice Tape is not Factory-Applied, apply Splice Tape to bottom sheet with the edge of the release film along the marked line. Press tape onto the sheet using hand pressure. Overlap tape roll ends a minimum of 1 inch (13 mm).',
      'Remove the release film and press the top sheet onto the tape using hand pressure.',
      'Roll the seam toward the splice edge with a 2 inch (51 mm) wide steel roller.',
      'Install Pressure-Sensitive "T" Joint Cover, a 6 inch wide (152 mm) section of Pressure-Sensitive Elastoform Flashing over all field splice intersections.',
      m.fleece ? 'At end laps, butt the membrane together and overlay with 6" wide Sure-Seal Pressure Sensitive Cured Cover Strip or Pressure Sensitive Overlayment Strip.' : 'When using non-Pressure-Sensitive Elastoform Flashing, seal edges of flashing with Lap Sealant.',
      'The use of Lap Sealant with tape splices is optional except at tape overlaps and cut edges of reinforced membrane where Lap Sealant is required.'].forEach(t => P('ARCATParagraph', t));
  } else {
    ['All seams shall be hot-air welded. Seam overlaps shall be a minimum of 3 inches (76 mm) wide when automatic machine welding and 4 inches (102 mm) when hand welding, with a minimum weld width of 1-1/2 inches (38 mm).',
      'Clean the splice area of weathered or contaminated membrane with ' + (fam === 'TPO' ? 'Weathered Membrane Cleaner' : 'Sure-Flex PVC and KEE HP Membrane Cleaner') + ' prior to welding.',
      'Probe all welded seams with a rounded tip probe to verify seam integrity, and repair any voids the same day.',
      fam === 'TPO' ? 'Seal all cut edges of reinforced TPO membrane with Sure-Weld TPO Cut-Edge Sealant.' : 'Seal all cut edges of reinforced PVC membrane where required by the manufacturer.',
      m.fleece ? 'At FleeceBACK end laps, butt the membrane together and overlay with a heat-welded cover strip as required by the manufacturer.' : 'Install T-Joint Covers at all field splice intersections where required by the manufacturer.'].forEach(t => P('ARCATParagraph', t));
  }
  P('ARCATArticle', 'FLASHING');
  if (fam === 'EPDM') { P('ARCATParagraph', 'Wall and curb flashing shall be cured EPDM membrane. Continue the deck membrane as wall flashing where practicable.'); }
  else P('ARCATParagraph', `Wall and curb flashing shall be reinforced ${fam} membrane adhered with bonding adhesive and hot-air welded to the field membrane.`);
  P('ARCATParagraph', "Follow manufacturer's typical flashing procedures for all wall, curb, and penetration flashing including metal edging/coping and roof drain applications.");
  if (a.prods.some(p => p.art === 'edge')) {
    P('ARCATArticle', 'EDGE METAL');
    P('ARCATParagraph', "Install Carlisle SecurEdge edge metal over continuous wood nailers in accordance with the manufacturer's installation instructions and details. Fasten the water dam / anchor bar at the spacing required by the manufacturer for the building height and wind speed.");
    P('ARCATParagraph', 'Edge metal must be purchased from, and supplied by, Carlisle to qualify for the specified warranty' + (a.height ? ' (building height: ' + noMark(a.height).replace(/\.$/, '') + ')' : '') + '.');
  }
  P('ARCATArticle', 'WALKWAYS');
  P('ARCATParagraph', 'Install walkways at all traffic concentration points (such as roof hatches, access doors, rooftop ladders, etc.) and all locations as identified on the Contract Drawings.');
  P('ARCATParagraph', `Adhere walkways pads to the ${fam} membrane in accordance with the manufacturer's current application guidelines.`);
  P('ARCATArticle', 'DAILY SEALS');
  P('ARCATParagraph', 'On phased roofing, when the completion of flashings and terminations is not achieved by the end of the work day, a daily seal must be performed to temporarily close the membrane to prevent water infiltration.');
  P('ARCATParagraph', fam === 'EPDM' ? "Use Sure-Seal Pourable Sealer or other acceptable membrane seal in accordance with the manufacturer's requirements." : "Use Water Cut-Off Mastic or other acceptable membrane seal in accordance with the manufacturer's requirements.");
  P('ARCATArticle', 'CLEAN UP');
  P('ARCATParagraph', 'Perform daily clean-up to collect all wrappings, empty containers, paper, and other debris from the project site. Upon completion, all debris must be disposed of in a legally acceptable manner.');
  P('ARCATParagraph', "Prior to the manufacturer's inspection for warranty, the applicator must perform a pre-inspection to review all work and to verify all flashing has been completed as well as the application of all caulking.");
  P('ARCATArticle', 'PROTECTION');
  P('ARCATParagraph', 'Protect installed products until completion of project.');
  P('ARCATParagraph', 'Touch-up, repair or replace damaged products before Substantial Completion.');
  P('ARCATEndOfSection', 'END OF SECTION');
  // don't call our own assembly a Carlisle letter (the Submittals line still asks for Carlisle's letter)
  if (own) M.forEach(r => { if (!/^Carlisle assembly letter confirming/.test(r[1])) r[1] = r[1].replace(/(the|in) Carlisle assembly letter/g, '$1 roof assembly'); });
  return { num, title, fam, model: M };
}

/* ---------- 8. docx ---------- */
const xesc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function docxParts(tpl, spec) {
  const body = spec.model.map(([st, t]) => {
    const num = st === 'ARCATPart' ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : '';
    const jc = st === 'ARCATTitle' || st === 'ARCATEndOfSection' ? '<w:jc w:val="center"/>' : '';
    return `<w:p><w:pPr><w:pStyle w:val="${st}"/>${num}${jc}</w:pPr>${t ? `<w:r><w:t xml:space="preserve">${xesc(t)}</w:t></w:r>` : ''}</w:p>`;
  }).join('');
  const files = {};
  for (const [k, v] of Object.entries(tpl)) {
    if (k.startsWith('__')) continue;
    files[k] = /footer\d\.xml$/.test(k) ? v.replace(/07 53 00/g, spec.num) : v;
  }
  files['word/document.xml'] = tpl.__head + body + tpl.__sect + tpl.__tail;
  return files;
}


/* ---------- 9. Submittal PDF (pdf-lib) ---------- */
// o: {project, location, contractor, preparedBy, contact:{name,company,phone,email}, date, cover:{bytes,type}|null, sections:[{title, bytes|null, url}]}
async function buildSubmittal(PDFLib, o) {
  const { PDFDocument, StandardFonts, rgb, PDFName, PDFString } = PDFLib;
  const out = await PDFDocument.create();
  out.setTitle((o.project || 'Project') + ' - Submittal');
  out.setCreator('Coastal Docs');
  const F = await out.embedFont(StandardFonts.Helvetica), FB = await out.embedFont(StandardFonts.HelveticaBold), FI = await out.embedFont(StandardFonts.HelveticaOblique);
  const safe = (f, s) => { let r = ''; for (const ch of String(s || '')) { try { f.encodeText(ch); r += ch; } catch (e) { r += ({ '\u2018': "'", '\u2019': "'", '\u201c': '"', '\u201d': '"', '\u2013': '-', '\u2014': '-', '\u2032': "'", '\u2033': '"' })[ch] || ''; } } return r; };
  const W = 612, H = 792, blue = rgb(0.11, 0.30, 0.57), ink = rgb(0.1, 0.12, 0.15), grey = rgb(0.4, 0.43, 0.47);
  const center = (pg, text, y, f, size, color) => { const t = safe(f, text); let s = size; while (f.widthOfTextAtSize(t, s) > W - 80 && s > 9) s -= 1; pg.drawText(t, { x: (W - f.widthOfTextAtSize(t, s)) / 2, y, size: s, font: f, color }); };
  const report = [];
  // load sections
  const loaded = [];
  for (const s of o.sections) {
    let doc = null;
    if (s.bytes) { try { doc = await PDFDocument.load(s.bytes, { ignoreEncryption: true }); } catch (e) { doc = null; } }
    if (!doc) report.push({ title: s.title, ok: false, url: s.url });
    else report.push({ title: s.title, ok: true, pages: doc.getPageCount() });
    loaded.push({ ...s, doc, pages: doc ? doc.getPageCount() : 1 });
  }
  const perToc = 32, tocPages = Math.max(1, Math.ceil(loaded.length / perToc));
  let pageNo = 1 + tocPages + 1; // cover + toc, first section page
  for (const s of loaded) { s.start = pageNo; pageNo += s.pages; }
  // cover
  const cv = out.addPage([W, H]);
  let y = H - 90;
  if (o.logo) { try { const lb = o.logo, li = lb[0] === 0x89 ? await out.embedPng(lb) : await out.embedJpg(lb); const ls = Math.min(150 / li.width, 56 / li.height); cv.drawImage(li, { x: 40, y: H - 24 - li.height * ls, width: li.width * ls, height: li.height * ls }); } catch (e) { } }
  if (o.cover && o.cover.bytes) {
    try {
      const img = /png/i.test(o.cover.type) ? await out.embedPng(o.cover.bytes) : await out.embedJpg(o.cover.bytes);
      const maxW = W, maxH = 330, sc = Math.min(maxW / img.width, maxH / img.height);
      const w = img.width * sc, h = img.height * sc;
      cv.drawImage(img, { x: (W - w) / 2, y: H - 110 - h, width: w, height: h });
      y = H - 110 - h - 70;
    } catch (e) { y = H - 260; }
  } else {
    cv.drawRectangle({ x: 0, y: H - 200, width: W, height: 120, color: blue });
    if (o.preparedBy) center(cv, String(o.preparedBy).toUpperCase(), H - 148, FB, 22, rgb(1, 1, 1));
    y = H - 290;
  }
  center(cv, String(o.project || '').toUpperCase(), y, F, 26, blue); y -= 24;
  if (o.location) { center(cv, String(o.location).toUpperCase(), y, FI, 13, blue); } y -= 52;
  center(cv, 'SUBMITTAL', y, F, 24, blue); y -= 56;
  if (o.contractor) { center(cv, 'CARLISLE AUTHORIZED APPLICATOR', y, FI, 13, blue); y -= 28; center(cv, String(o.contractor).toUpperCase(), y, F, 24, blue); y -= 40; }
  if (o.system) { center(cv, o.system, y, F, 12, grey); y -= 18; }
  const c = o.contact || {};
  if (c.name || c.phone || c.email) {
    cv.drawLine({ start: { x: 150, y: 132 }, end: { x: W - 150, y: 132 }, thickness: 0.6, color: grey });
    if (c.name) center(cv, c.name + (c.company ? ', ' + c.company : ''), 112, FB, 12, ink);
    const cl = [c.phone, c.email].filter(Boolean).join('   |   ');
    if (cl) center(cv, cl, 95, F, 11, ink);
  }
  const foot = [o.preparedBy ? 'Prepared by ' + o.preparedBy : '', o.date || ''].filter(Boolean).join('  -  ');
  if (foot) center(cv, foot, 60, F, 10, grey);
  // toc
  const tocs = [];
  for (let t = 0; t < tocPages; t++) {
    const pg = out.addPage([W, H]); tocs.push(pg);
    center(pg, 'Table of Contents', H - 80, FB, 18, ink);
    const rows = loaded.slice(t * perToc, (t + 1) * perToc);
    let ry = H - 125;
    rows.forEach((s, i) => {
      const n = t * perToc + i + 1, size = 10.5;
      const left = safe(F, n + '.'), title = safe(F, s.title), num = String(s.start);
      let tt = title; const maxW = W - 72 - 72 - 40 - 30;
      while (F.widthOfTextAtSize(tt, size) > maxW && tt.length > 5) tt = tt.slice(0, -2);
      if (tt !== title) tt = tt.trimEnd() + '...';
      pg.drawText(left, { x: 72, y: ry, size, font: F, color: ink });
      pg.drawText(tt, { x: 100, y: ry, size, font: F, color: s.doc ? ink : grey });
      const tw = F.widthOfTextAtSize(tt, size), nw = F.widthOfTextAtSize(num, size);
      let dots = ''; const dw = F.widthOfTextAtSize('.', size);
      const room = (W - 72 - nw - 6) - (100 + tw + 6);
      if (room > dw) dots = '.'.repeat(Math.floor(room / (dw + 0.6)));
      pg.drawText(dots, { x: 100 + tw + 6, y: ry, size, font: F, color: grey, characterSpacing: 0.6 });
      pg.drawText(num, { x: W - 72 - nw, y: ry, size, font: F, color: ink });
      s._link = { pg, rect: [72, ry - 3, W - 72, ry + 11] };
      ry -= 19;
    });
  }
  // sections
  for (const s of loaded) {
    if (s.doc) {
      const pages = await out.copyPages(s.doc, s.doc.getPageIndices());
      pages.forEach(p => out.addPage(p));
      s.first = pages[0];
    } else {
      const pg = out.addPage([W, H]); s.first = pg;
      center(pg, s.title, H - 200, FB, 18, ink);
      center(pg, 'This document could not be added automatically.', H - 240, F, 12, grey);
      if (s.url) center(pg, 'Download it from: ' + s.url, H - 262, F, 8, blue);
    }
  }
  // clickable contents
  try {
    for (const s of loaded) {
      if (!s._link || !s.first) continue;
      const annot = out.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: s._link.rect, Border: [0, 0, 0], Dest: [s.first.ref, 'Fit'] });
      const ref = out.context.register(annot);
      s._link.pg.node.addAnnot(ref);
    }
  } catch (e) { }
  const bytes = await out.save();
  return { bytes, report, pages: out.getPageCount() };
}

const ASM = { buildSubmittal, toLines, parseLetter, analyse, famGroups, systemInstallDocs, membraneOf, submittalItems, pickWarranty, sdsFor, specModel, docxParts, makeFinder, CAT, norm, clean };
if (typeof module !== 'undefined' && module.exports) module.exports = ASM; else root.ASM = ASM;
})(typeof self !== 'undefined' ? self : this);
