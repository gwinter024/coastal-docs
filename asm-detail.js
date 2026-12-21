/* Coastal Docs: draws a job-specific roof detail as line work, in the style of a Carlisle detail
   (section cut, blue membrane, dashed adhesive, hatched layers, leader callouts, detail title box).
   DETAIL.draw(c, box, spec, meta) where c is the pdf-lib drawing context from DRAW.ctx (points, y down).
   spec: { cond: parapet|curb|pipe|edge|drain, fam: EPDM|TPO|PVC, fleece, att: adhered|mf, deck: steel|concrete|wood,
           insT (in.), insN, insName, cb (cover board name or ''), cbT, vb (bool), h (in. above roof), wall: masonry|concrete|stud,
           top: coping|counter|termbar, pipeD (in.) } */
(function (root) {
'use strict';
const BLUE = [0.05, 0.22, 0.85], ORANGE = [0.85, 0.45, 0.05], RED = [0.85, 0.1, 0.1], GREY = [0.42, 0.42, 0.42], DARK = [0.15, 0.15, 0.15], METAL = [0.25, 0.25, 0.25];

const CONDS = { parapet: 'Parapet / wall flashing', curb: 'Curb / rooftop unit', pipe: 'Pipe penetration', edge: 'Roof edge (metal edge)', drain: 'Roof drain' };
function guess(text) {
  const t = String(text || '').toLowerCase();
  if (/\bdrain|sump/.test(t)) return 'drain';
  if (/\bpipe|vent stack|stack|conduit|penetration|plumbing/.test(t)) return 'pipe';
  if (/\bcurb|rtu|unit|hvac|hatch|skylight|equipment/.test(t)) return 'curb';
  if (/\bedge|eave|fascia|drip|gravel stop|gutter/.test(t)) return 'edge';
  if (/\bparapet|wall|coping|counterflash|reglet|termination/.test(t)) return 'parapet';
  return '';
}

/* read the user's title + notes for the assembly and the condition, e.g.
   "TPO fully adhered / coverboard mechanically attached / two layers of 3" InsulBase / VapAir Seal MD / steel deck / TPO up and over the parapet / coping" */
function parse(text) {
  const out = {}, lines = String(text || '').split(/\n+|;|\.\s+/).map(l => l.trim()).filter(Boolean), all = lines.join(' \n ').toLowerCase();
  const num = w => ({ one: 1, single: 1, two: 2, double: 2, three: 3 }[w] || +w);
  const inch = l => { const f = l.match(/(\d+)\s*-\s*(\d+)\s*\/\s*(\d+)\s*(?:"|”|''|in\b|inch)/); if (f) return +f[1] + f[2] / f[3]; const q = l.match(/(\d+)\s*\/\s*(\d+)\s*(?:"|”|''|in\b|inch)/); if (q) return q[1] / q[2]; const m = l.match(/(\d+(?:\.\d+)?)\s*(?:"|”|''|in\b|in\.|inch)/); return m ? +m[1] : 0; };
  if (/\bfleece/.test(all)) out.fleece = true;
  const fam = all.match(/\b(tpo|pvc|epdm)\b/); if (fam) out.fam = fam[1].toUpperCase();
  for (const raw of lines) {
    const l = raw.toLowerCase();
    const isBoard = /cover\s*-?\s*board|coverboard|\bhd\b|densdeck|dens deck|gypsum|recover(?:y)? board|securshield hd/.test(l);
    const isIns = !isBoard && /insul|polyiso|\biso\b|insulbase|securshield|hp-h|\beps\b|\bxps\b/.test(l);
    const isVb = /vap\s*-?\s*air|vapor (?:barrier|retarder)|air barrier|725\s*tr|sure-?mb|\bvb\b/.test(l);
    const isMem = !isBoard && !isIns && !isVb && /\b(tpo|pvc|epdm|membrane)\b/.test(l);
    if (isMem && /mechanically|\bmf\b|fastened/.test(l)) out.att = 'mf'; else if (isMem && /adhered/.test(l)) out.att = 'adhered';
    if (isBoard) { const t = inch(l); out.cbT = t || 0.5; const nm = /securshield hd/.test(l) ? 'SecurShield HD' : /dens ?deck/.test(l) ? 'DensDeck Prime' : /gypsum/.test(l) ? 'gypsum cover board' : /\bhd\b/.test(l) ? 'HD polyiso cover board' : 'cover board'; out.cb = (t ? (t === 0.5 ? '1/2"' : t === 0.25 ? '1/4"' : t === 0.625 ? '5/8"' : t + '"') + ' ' : '') + nm; out.cbAtt = /mechanically|fastened|attached/.test(l) && !/adhered/.test(l) ? 'mf' : /adhered/.test(l) ? 'adhered' : out.cbAtt; }
    if (isIns) {
      const ly = l.match(/\(?\b(one|single|two|double|three|\d)\)?\s+layers?/); const n = ly ? num(ly[1]) : 1; const t = inch(l);
      if (t) { out.insN = Math.max(1, Math.min(3, n)); out.insT = /total/.test(l) ? t : t * n; }
      out.insName = /insulbase/.test(l) ? 'InsulBase polyiso' : /securshield/.test(l) ? 'SecurShield polyiso' : /hp-h/.test(l) ? 'HP-H polyiso' : /\beps\b/.test(l) ? 'EPS insulation' : /\bxps\b/.test(l) ? 'XPS insulation' : 'Polyiso insulation';
    }
    if (isVb) { out.vb = true; out.vbName = /vap\s*-?\s*air/.test(l) ? 'VapAir Seal MD' : /725/.test(l) ? '725TR air & vapor barrier' : /sure-?mb/.test(l) ? 'SureMB vapor barrier' : ''; }
    if (/\bdeck\b/.test(l) && !isBoard) { if (/steel|metal/.test(l)) out.deck = 'steel'; else if (/concrete|cementitious/.test(l)) out.deck = 'concrete'; else if (/wood|plywood|osb/.test(l)) out.deck = 'wood'; }
    if (/\bwall|parapet/.test(l)) { if (/stud|sheathing/.test(l)) out.wall = 'stud'; else if (/concrete/.test(l)) out.wall = 'concrete'; else if (/brick|masonry|cmu|block/.test(l)) out.wall = 'masonry'; }
    const hh = l.match(/(\d+(?:\.\d+)?)\s*(?:"|”|in\.?|inch(?:es)?)\s*(?:high|tall|above|ht)/) || l.match(/(?:height|high)\D{0,12}(\d+(?:\.\d+)?)/); if (hh && !isIns && !isBoard) out.h = +hh[1];
    const pd = l.match(/(\d+(?:\.\d+)?)\s*(?:"|”|in\.?|inch)\s*(?:dia|diameter|pipe|vent)/); if (pd) out.pipeD = +pd[1];
  }
  if (/coping|up and over|over the (?:top|parapet|wall)|over (?:top of )?(?:the )?(?:parapet|wall)/.test(all)) out.top = 'coping';
  else if (/counter\s*-?\s*flash|reglet/.test(all)) out.top = 'counter';
  else if (/termination bar|term bar|term\.? bar/.test(all)) out.top = 'termbar';
  return out;
}

function names(s) {
  const f = s.fam || 'TPO', tp = f !== 'EPDM', brand = { EPDM: 'SURE-SEAL', TPO: 'SURE-WELD', PVC: 'SURE-FLEX' }[f] || 'SURE-WELD';
  return {
    header: tp ? 'THERMOPLASTIC ROOF MEMBRANE' : 'EPDM ROOF MEMBRANE', fam: f, tp,
    mem: (s.fleece ? 'FLEECEBACK ' : '') + `${brand} ${f} MEMBRANE` + (s.att === 'mf' ? ', MECHANICALLY FASTENED' : ', FULLY ADHERED'),
    flash: tp ? `${brand} ${f} REINFORCED FLASHING` : 'SURE-SEAL CURED EPDM FLASHING',
    seam: tp ? 'HOT-AIR WELD, 1-1/2" MIN.' : '6" SECURTAPE SPLICE WITH HP-250 PRIMER',
    adh: s.fleece ? 'FLEXIBLE FAST ADHESIVE' : `${brand} BONDING ADHESIVE`,
    wallAdh: `${brand} BONDING ADHESIVE ON SUBSTRATE AND FLASHING`,
    boot: tp ? `${brand} PRE-MOLDED ${f} PIPE BOOT, HOT-AIR WELDED TO MEMBRANE` : 'PRE-MOLDED EPDM PIPE SEAL WITH 3" SECURTAPE AT FLANGE',
    strip: tp ? `${f} FLASHING STRIP-IN, HOT-AIR WELDED, EXTEND 4" MIN. PAST FLANGE` : '6" PRESSURE-SENSITIVE COVER STRIP WITH HP-250 PRIMER',
    sealant: 'UNIVERSAL SINGLE-PLY SEALANT',
    mastic: 'WATER CUT-OFF MASTIC',
    plate: 'CARLISLE HP FASTENER & SEAM FASTENING PLATE, 12" O.C. MAX.',
  };
}

function draw(c, box, s, meta = {}) {
  s = Object.assign({ cond: 'parapet', fam: 'TPO', att: 'adhered', deck: 'steel', insT: 3, insN: 2, insName: 'POLYISO INSULATION', cb: '', cbT: 0.5, vb: false, h: 12, wall: 'masonry', top: 'counter', pipeD: 4 }, s || {});
  s.insT = Math.max(0.5, Math.min(12, +s.insT || 3)); s.insN = Math.max(1, Math.min(3, Math.round(+s.insN || 1))); s.h = Math.max(4, Math.min(48, +s.h || 12)); s.pipeD = Math.max(1, Math.min(16, +s.pipeD || 4)); s.cbT = s.cb ? Math.max(0.25, Math.min(1, +s.cbT || 0.5)) : 0;
  const N = names(s);
  // ---- frame: header band, drawing + callout area, title box
  const hb = 20, tb = 46, pad = 10;
  const bx = box.x, by = box.y, bw = box.w, bh = box.h;
  headerBand(c, bx + pad, by + 8, bw - 2 * pad, N);
  const area = { x: bx + pad + 6, y: by + hb + 18, w: (bw - 2 * pad) * 0.6, h: bh - hb - tb - 36 };
  // ---- geometry in real inches; x right, y up; y = 0 at top of deck
  const vbT = s.vb ? 0.08 : 0, Zi = vbT + s.insT, Z = Zi + s.cbT; // Z = top of membrane substrate
  const G = { s, N, vbT, Zi, Z, calls: [], ops: [] };
  const B = { parapet: parapetGeo, curb: curbGeo, pipe: pipeGeo, edge: edgeGeo, drain: drainGeo }[s.cond] || parapetGeo;
  const bounds = B(G);
  const k = Math.min(area.w / (bounds.x1 - bounds.x0), area.h / (bounds.y1 - bounds.y0));
  const ox = area.x + (area.w - (bounds.x1 - bounds.x0) * k) / 2 - bounds.x0 * k, oy = area.y + area.h - (area.h - (bounds.y1 - bounds.y0) * k) / 2 + bounds.y0 * k;
  const P = (x, y) => [ox + x * k, oy - y * k];
  const cx0 = Math.max(P(bounds.x1, 0)[0], ...G.calls.map(cl => P(cl.x, cl.y)[0])) + 34, col = { x: cx0, y: area.y + 4, w: bx + bw - pad - cx0, h: area.h };
  const D = mkPen(c, P, k);
  for (const op of G.ops) op(D);
  // break lines where the section is cut off
  for (const b of bounds.breaks || []) D.breakV(b[0], b[1], b[2]);
  callouts(c, G.calls.map(cl => ({ t: cl.t, p: P(cl.x, cl.y) })), col);
  titleBox(c, bx + pad, by + bh - tb - 6, bw - 2 * pad, tb, meta, s);
}

/* ---------- drawing helpers in real inches ---------- */
function mkPen(c, P, k) {
  const L = (x1, y1, x2, y2, o) => { const a = P(x1, y1), b = P(x2, y2); c.line(a[0], a[1], b[0], b[1], o); };
  const poly = (pts, o) => c.poly(pts.map(p => P(p[0], p[1])), o);
  const rect = (x, y, w, h, o) => { const a = P(x, y + h); c.rect(a[0], a[1], w * k, h * k, o); };
  return {
    k, P, L, poly, rect,
    insul(x0, x1, y0, y1, top) { // rigid insulation: Carlisle-style grid; top(x) for sloped tops
      const tf = top || (() => y1); const cell = Math.max(0.6, 7 / k);
      poly([[x0, y0], [x1, y0], [x1, tf(x1)], [x0, tf(x0)]], { w: 0.8 });
      for (let x = x0 + cell; x < x1 - cell * 0.3; x += cell) L(x, y0, x, Math.min(tf(x), tf(x)), { w: 0.25, c: GREY });
      for (let y = y0 + cell; y < Math.max(tf(x0), tf(x1)) - 0.05; y += cell) { // horizontal lines clipped to the top
        const xa = x0, xb = x1; const segs = []; let st = null; const n = 24;
        for (let i = 0; i <= n; i++) { const x = xa + (xb - xa) * i / n, ok = tf(x) > y + 0.05; if (ok && st === null) st = x; if ((!ok || i === n) && st !== null) { segs.push([st, ok ? x : x - (xb - xa) / n]); st = null; } }
        segs.forEach(sg => L(sg[0], y, sg[1], y, { w: 0.25, c: GREY }));
      }
    },
    board(x0, x1, y0, y1) { rect(x0, y0, x1 - x0, y1 - y0, { w: 0.7 }); const a = P(x0, y1); c.hatch(a[0], a[1], (x1 - x0) * k, (y1 - y0) * k, 3, { w: 0.25 }); },
    wood(x0, x1, y0, y1) { rect(x0, y0, x1 - x0, y1 - y0, { w: 0.7 }); L(x0, y0, x1, y1, { w: 0.35 }); L(x0, y1, x1, y0, { w: 0.35 }); },
    masonry(x0, x1, y0, y1) { rect(x0, y0, x1 - x0, y1 - y0, { w: 0.9 }); const a = P(x0, y1); c.hatch(a[0], a[1], (x1 - x0) * k, (y1 - y0) * k, 5, { w: 0.3 }); },
    concrete(x0, x1, y0, y1) {
      rect(x0, y0, x1 - x0, y1 - y0, { w: 0.9 }); const a = P(x0, y1), w = (x1 - x0) * k, h = (y1 - y0) * k; let j = 0;
      for (let yy = 3; yy < h - 2; yy += 7) for (let xx = 3 + (j++ % 2) * 4; xx < w - 2; xx += 9) { c.circle(a[0] + xx, a[1] + yy, 0.55, { fill: [0, 0, 0], noStroke: true }); if ((xx * 7 + yy * 3) % 5 < 1) c.poly([[a[0] + xx + 2, a[1] + yy + 1], [a[0] + xx + 4.5, a[1] + yy + 1], [a[0] + xx + 3.2, a[1] + yy - 1.4]], { w: 0.3 }); }
    },
    stud(x0, x1, y0, y1) { // sheathing on the roof side, stud cavity behind
      const sh = 0.625; rect(x1 - sh, y0, sh, y1 - y0, { w: 0.7 }); const a = P(x1 - sh, y1); c.hatch(a[0], a[1], sh * k, (y1 - y0) * k, 2, { w: 0.25 });
      rect(x0, y0, x1 - x0 - sh, y1 - y0, { w: 0.5, dash: [4, 2] }); L((x0 + x1 - sh) / 2, y0, (x0 + x1 - sh) / 2, y1, { w: 0.3, dash: [6, 3], c: GREY });
    },
    deck(type, x0, x1, gaps) { // y = 0 is the top of the deck
      const cut = gaps || [];
      const spans = []; let st = x0; for (const g of cut.slice().sort((a, b) => a[0] - b[0])) { if (g[0] > st) spans.push([st, g[0]]); st = Math.max(st, g[1]); } if (st < x1) spans.push([st, x1]);
      for (const [a, b] of spans) {
        if (type === 'concrete') this.concrete(a, b, -4, 0);
        else if (type === 'wood') { this.board(a, b, -0.75, 0); for (let x = a + 4; x < b - 1; x += 16) this.wood(x, Math.min(b, x + 1.5), -8, -0.75); }
        else { const fl = 6, pts = []; for (let x = a; x < b; x += fl) pts.push([x, 0], [Math.min(b, x + 2.2), 0], [Math.min(b, x + 2.8), -1.5], [Math.min(b, x + 5.0), -1.5], [Math.min(b, x + 5.6), 0]); pts.push([b, 0]); poly(pts, { open: true, w: 0.9 }); }
      }
    },
    mem(pts, o = {}) { poly(pts, { open: true, w: o.w || 2.1, c: BLUE }); },
    adh(pts) { poly(pts, { open: true, w: 1, c: ORANGE, dash: [3, 2] }); },
    weld(x0, x1, y) { for (let x = x0; x < x1; x += 0.5) L(x, y - 0.12, x + 0.25, y + 0.12, { w: 0.6, c: RED }); },
    metal(pts, o = {}) { poly(pts, { open: true, w: o.w || 1.5, c: METAL }); },
    sealant(x, y, r = 0.4, dir = 1) { const p = P(x, y); c.poly([[p[0], p[1]], [p[0] + dir * r * k * 1.6, p[1]], [p[0], p[1] - r * k * 1.6]], { fill: [0.2, 0.55, 0.25], w: 0.4, c: [0.1, 0.35, 0.15] }); },
    fastener(x, y0, y1, plate) { L(x, y0, x, y1, { w: 1.1 }); for (let y = y1 + 0.3; y < y0 - 0.2; y += 0.45) L(x - 0.18, y, x + 0.18, y - 0.18, { w: 0.4 }); if (plate) { const a = P(x - plate / 2, y0 + 0.08); c.rect(a[0], a[1], plate * k, Math.max(1.6, 0.16 * k), { fill: [0, 0, 0], w: 0.2 }); } },
    screwH(x0, x1, y) { L(x0, y, x1, y, { w: 1.1 }); const a = P(x0, y); c.rect(a[0] - 1.5, a[1] - 3, 1.5, 6, { fill: [0, 0, 0], w: 0.2 }); },
    termbar(x, y0, y1) { const a = P(x, y1); c.rect(a[0], a[1], Math.max(2, 0.18 * k), (y1 - y0) * k, { fill: [0.1, 0.1, 0.1], w: 0.3 }); },
    dimV(x, y0, y1, txt) {
      const a = P(x, y0), b = P(x, y1); c.line(a[0], a[1], b[0], b[1], { w: 0.5 }); c.arrow(a[0], (a[1] + b[1]) / 2, a[0], b[1], { w: 0.01, head: 5 }); c.arrow(a[0], (a[1] + b[1]) / 2, a[0], a[1], { w: 0.01, head: 5 });
      c.line(a[0] - 4, a[1], a[0] + 4, a[1], { w: 0.5 }); c.line(b[0] - 4, b[1], b[0] + 4, b[1], { w: 0.5 });
      c.text(txt, a[0] - 4, (a[1] + b[1]) / 2, 7, { rot: 90, align: 'center', bold: true });
    },
    breakV(x, y0, y1) { // zig-zag break line
      const ym = (y0 + y1) / 2, d = 0.9; poly([[x, y0], [x, ym - d], [x - d, ym - d / 3], [x + d, ym + d / 3], [x, ym + d], [x, y1]], { open: true, w: 0.5 });
    },
  };
}

/* the field assembly from x0 to x1 (no membrane): deck, vapor barrier, insulation layers, cover board. top(x) optional for sumps */
function field(D, G, x0, x1, o = {}) {
  const { s, vbT, Zi, Z } = G, drop = o.drop || (() => 0);
  if (!o.noDeck) D.deck(s.deck, o.deckX0 ?? x0, o.deckX1 ?? x1, o.deckGaps);
  if (s.vb) D.rect(x0, 0, x1 - x0, vbT, { fill: DARK, w: 0.3 });
  const t = s.insT / s.insN;
  for (let i = 0; i < s.insN; i++) {
    const y0 = vbT + i * t, y1 = vbT + (i + 1) * t, last = i === s.insN - 1;
    D.insul(x0, x1, y0, y1, last ? (x => y1 - drop(x)) : null);
  }
  if (s.cb && s.cbAtt === 'mf' && !o.drop) for (const fx of [x0 + (x1 - x0) * 0.55, x0 + (x1 - x0) * 0.9]) if (fx > x0 + 1 && fx < x1 - 0.5) D.fastener(fx, Z, s.deck === 'steel' ? -1.6 : -1.2, 1.6);
  if (s.cb) { if (o.drop) D.poly([[x0, Zi - drop(x0)], [x1, Zi - drop(x1)], [x1, Z - drop(x1)], [x0, Z - drop(x0)]], { w: 0.7 }); else D.board(x0, x1, Zi, Z); }
}
function fieldCalls(G, x, o = {}) { // callouts for the field layers at x
  const { s, N, vbT, Zi, Z } = G, d = o.drop || 0, out = [];
  out.push({ t: N.mem, x, y: Z + 0.1 - d });
  if (s.att === 'adhered') out.push({ t: N.adh, x: x + (o.dx || 2), y: Z + 0.02 - d });
  if (s.cb) out.push({ t: String(s.cb).toUpperCase().replace(/\s*COVER\s*BOARD$/, '') + ' COVER BOARD' + (s.cbAtt === 'mf' ? ', MECHANICALLY ATTACHED WITH CARLISLE HP FASTENERS & 3" PLATES' : s.cbAtt === 'adhered' ? ', ADHERED' : ''), x: x + (o.dx || 2) * 2, y: (Zi + Z) / 2 - d });
  out.push({ t: `${s.insN > 1 ? `(${s.insN}) LAYERS ` : ''}${String(s.insName || 'POLYISO INSULATION').toUpperCase()}, ${fmtIn(s.insT)} TOTAL`, x: x + (o.dx || 2) * 3, y: vbT + s.insT * 0.4 - d * 0.5 });
  if (s.vb) out.push({ t: s.vbName ? String(s.vbName).toUpperCase() + (/barrier|retarder/i.test(s.vbName) ? '' : ' VAPOR BARRIER') : 'VAPOR BARRIER', x: x + (o.dx || 2) * 4, y: vbT / 2 });
  out.push({ t: { steel: 'STEEL ROOF DECK', concrete: 'CONCRETE ROOF DECK', wood: 'WOOD ROOF DECK' }[s.deck] || 'ROOF DECK', x: x + (o.dx || 2) * 5, y: s.deck === 'steel' ? -0.75 : s.deck === 'wood' ? -0.4 : -2 });
  return out;
}
const fmtIn = v => { const w = Math.floor(v + 1e-6), f = v - w; const fr = f < 0.06 ? '' : f < 0.19 ? '1/8' : f < 0.31 ? '1/4' : f < 0.44 ? '3/8' : f < 0.56 ? '1/2' : f < 0.69 ? '5/8' : f < 0.81 ? '3/4' : f < 0.94 ? '7/8' : ''; const ww = f >= 0.94 ? w + 1 : w; return (ww ? ww + (fr ? '-' + fr : '') : fr || '0') + '"'; };

/* ---------- parapet / wall ---------- */
function parapetGeo(G) {
  const { s, N, Z } = G, t = s.wall === 'stud' ? 6.6 : s.wall === 'concrete' ? 8 : 10, H = s.h, top = s.top === 'coping' ? Z + Math.max(H, 6) - 3 : Z + H + 6, FR = 21;
  const yb = s.deck === 'concrete' ? -9 : -7;
  const fl = 0.14; // flashing offset from substrate
  G.ops.push(D => {
    // wall
    if (s.wall === 'stud') D.stud(-t, 0, yb, top); else if (s.wall === 'concrete') D.concrete(-t, 0, yb, top); else D.masonry(-t, 0, yb, top);
    field(D, G, 0, FR);
    // base: field membrane + fastening at the angle change
    const plateX = 1;
    D.fastener(plateX, Z, s.deck === 'steel' ? -1.6 : -1.5, 2.2);
    D.mem([[FR, Z + 0.06], [0.05, Z + 0.06]]);
    if (s.att === 'adhered') D.adh([[FR, Z + 0.01], [1.8, Z + 0.01]]);
    // flashing: from 6" onto the field, up the wall
    const fTop = s.top === 'coping' ? top : Z + H;
    if (s.top === 'coping') {
      // wood nailers on the wall top, flashing over the top and down the outside 2"
      D.wood(-t, 0, top, top + 1.5); D.wood(-t, 0, top + 1.5, top + 3);
      D.adh([[fl / 2, Z + 0.5], [fl / 2, top + 3 - 0.1]]);
      D.mem([[7, Z + 0.06 + fl], [fl, Z + 0.06 + fl], [fl, top + 3 + fl], [-t - fl, top + 3 + fl], [-t - fl, top + 0.6]]);
      D.fastener(-t + 1.5, top + 3 + fl, top + 1.8, 0); D.L(-t - fl - 0.05, top + 1.5, -t - 1.2, top + 1.5, { w: 1.1 });
      // coping with cleat
      const cy = top + 3 + 0.5;
      D.metal([[-t - 1.2, top - 1.2], [-t - 1.2, top - 0.4], [-t - 0.9, cy - 0.25], [-t - 0.9, cy], [0.9, cy + 0.35], [0.9, top + 1], [1.25, top + 0.6]]);
      D.metal([[-t - 0.5, top + 2.4], [-t - 0.5, top - 1.5], [-t - 1.6, top - 1.5]], { w: 1 });
      G.calls.push({ t: 'METAL COPING WITH CONTINUOUS CLEAT (BY OTHERS)', x: -t / 2, y: cy + 0.2 });
      G.calls.push({ t: '(2) WOOD NAILERS, FASTENED TO WALL', x: -t / 2, y: top + 0.8 });
      G.calls.push({ t: N.flash + ' OVER WALL TOP, FASTENED 12" O.C. ON OUTSIDE FACE', x: -t * 0.25, y: top + 3 + fl });
    } else {
      D.adh([[fl / 2, Z + 0.5], [fl / 2, fTop - 0.15]]);
      D.mem([[7, Z + 0.06 + fl], [fl, Z + 0.06 + fl], [fl, fTop]]);
      // termination bar + sealant
      D.termbar(fl + 0.04, fTop - 1.1, fTop - 0.1); D.screwH(fl + 0.2, -2.2, fTop - 0.6);
      D.sealant(fl + 0.2, fTop - 0.05, 0.35, 1);
      G.calls.push({ t: 'CARLISLE TERMINATION BAR FASTENED 6" O.C. WITH ' + N.mastic + ' BEHIND', x: fl + 0.25, y: fTop - 0.7 });
      G.calls.push({ t: N.sealant + ' ALONG TOP EDGE', x: fl + 0.35, y: fTop + 0.05 });
      if (s.top === 'counter') {
        const cy = fTop + 2.5;
        D.metal([[0, cy], [0.6, cy], [0.6, cy - 0.1], [0.75, fTop - 2.2], [1.1, fTop - 2.5]]);
        D.screwH(0.6, -2.2, cy - 0.5); D.sealant(0.62, cy + 0.05, 0.35, 1);
        G.calls.push({ t: 'SURFACE-MOUNTED METAL COUNTERFLASHING WITH SEALANT (BY OTHERS)', x: 0.7, y: cy - 1.2 });
      }
    }
    // splice of flashing to field membrane
    if (N.tp) D.weld(5.2, 6.8, Z + 0.06 + fl / 2); else D.rect(4, Z + 0.06, 3, fl, { fill: [0.3, 0.3, 0.3], w: 0.2 });
    if (s.top === 'coping') D.dimV(3.2, Z + 0.25, top + 3, `${fmtIn(top + 3 - Z)} TO TOP OF NAILER`); else D.dimV(3.2, Z + 0.25, Z + H, `${fmtIn(H)} (8" MIN.)`);
  });
  G.calls.push({ t: N.flash, x: 0.14, y: Z + H * 0.55 });
  G.calls.push({ t: N.wallAdh, x: 0.07, y: Z + H * 0.3 });
  G.calls.push({ t: N.seam + ' (FLASHING TO FIELD SHEET)', x: 6, y: Z + 0.12 });
  G.calls.push({ t: N.plate + ' AT BASE OF WALL', x: 1, y: Z + 0.12 });
  G.calls.push(...fieldCalls(G, 10, { dx: 1.6 }));
  G.calls.push({ t: { stud: 'STUD WALL WITH EXTERIOR-GRADE SHEATHING', concrete: 'CONCRETE WALL', masonry: 'MASONRY WALL' }[s.wall] || 'WALL', x: -t / 2, y: (Z + top) * 0.35 });
  return { x0: -t - 2, x1: FR, y0: yb - 0.5, y1: top + (s.top === 'coping' ? 5 : 1), breaks: [[FR, -1.6, Z + 0.8], [-t / 2 - 0.0001, yb, yb]].slice(0, 1) };
}

/* ---------- curb / rooftop unit ---------- */
function curbGeo(G) {
  const { s, N, Z } = G, H = s.h, FR = 21, cw = 1.5, nw = 3.5, ctop = Z + H - 1.5, yb = -4, fl = 0.14;
  G.ops.push(D => {
    field(D, G, 0, FR, { deckX0: -nw - 6, deckGaps: [[-nw - 0.5, -0.0001]] });
    // curb: insulated steel curb wall with flange on the deck, wood nailer on top
    D.metal([[3, 0.05], [0, 0.05], [0, ctop]], { w: 1.3 }); D.metal([[-cw, ctop], [-cw, 0.05], [-cw - 3, 0.05]], { w: 1.3 });
    D.insul(-cw, 0, 0.05, ctop);
    D.wood(-nw + 0.0, 0, ctop, ctop + 1.5);
    // flashing up the curb, over the nailer
    D.mem([[FR, Z + 0.06], [0.05, Z + 0.06]]);
    if (s.att === 'adhered') D.adh([[FR, Z + 0.01], [1.8, Z + 0.01]]);
    D.fastener(1, Z, -1.6, 2.2);
    D.adh([[fl / 2, Z + 0.5], [fl / 2, ctop + 1.4]]);
    D.mem([[7, Z + 0.06 + fl], [fl, Z + 0.06 + fl], [fl, ctop + 1.5 + fl], [-nw + 0.4, ctop + 1.5 + fl]]);
    D.fastener(-nw + 1.2, ctop + 1.5 + fl, ctop + 0.3, 0);
    if (N.tp) D.weld(5.2, 6.8, Z + 0.06 + fl / 2); else D.rect(4, Z + 0.06, 3, fl, { fill: [0.3, 0.3, 0.3], w: 0.2 });
    // equipment / curb cap over the top, legs down over the flashing
    const ey = ctop + 1.5 + 0.5;
    D.metal([[-nw - 9, ey], [0.8, ey], [0.8, ey - 3.2], [1.1, ey - 3.5]]);
    D.rect(-nw - 9, ey, 9 + nw + 0.8, 3.5, { w: 0.8, dash: [5, 3] });
    D.dimV(3.2, Z + 0.25, ctop + 1.5, `${fmtIn(H)} (8" MIN.)`);
  });
  G.calls.push({ t: 'EQUIPMENT / CURB CAP WITH COUNTERFLASHING LEG (BY OTHERS)', x: -nw - 4, y: ctop + 4 });
  G.calls.push({ t: N.flash + ' UP CURB AND OVER NAILER, FASTENED 12" O.C.', x: -1.2, y: ctop + 1.5 + fl });
  G.calls.push({ t: 'WOOD NAILER, FASTENED TO CURB', x: -2, y: ctop + 0.75 });
  G.calls.push({ t: 'INSULATED METAL CURB (BY OTHERS)', x: -0.75, y: (Z + ctop) / 2 + 2 });
  G.calls.push({ t: N.wallAdh, x: 0.07, y: Z + H * 0.35 });
  G.calls.push({ t: N.seam + ' (FLASHING TO FIELD SHEET)', x: 6, y: Z + 0.12 });
  G.calls.push({ t: N.plate + ' AT BASE OF CURB', x: 1, y: Z + 0.12 });
  G.calls.push(...fieldCalls(G, 10, { dx: 1.6 }));
  return { x0: -nw - 9, x1: FR, y0: yb - 0.5, y1: ctop + 6, breaks: [[FR, -1.6, Z + 0.8]] };
}

/* ---------- pipe penetration ---------- */
function pipeGeo(G) {
  const { s, N, Z } = G, r = s.pipeD / 2, W = r + 13, top = Z + 13, yb = -6, bh = 8;
  G.ops.push(D => {
    for (const sg of [-1, 1]) {
      const a = sg * (r + 0.5), b = sg * W; field(D, G, Math.min(a, b), Math.max(a, b), { noDeck: true });
    }
    D.deck(s.deck, -W, W, [[-r - 0.6, r + 0.6]]);
    D.rect(-r, yb, 2 * r, top - yb, { w: 1.1 }); D.L(-r + 0.25, yb, -r + 0.25, top, { w: 0.4, c: GREY }); D.L(r - 0.25, yb, r - 0.25, top, { w: 0.4, c: GREY });
    for (const sg of [-1, 1]) {
      D.mem([[sg * W, Z + 0.06], [sg * (r + 0.6), Z + 0.06]]);
      if (s.att === 'adhered') D.adh([[sg * W, Z + 0.01], [sg * (r + 5), Z + 0.01]]);
      // boot: flange, step, cone, collar
      D.mem([[sg * (r + 4.5), Z + 0.2], [sg * (r + 1.3), Z + 0.2], [sg * (r + 1.3), Z + 1.2], [sg * (r + 0.9), Z + 2], [sg * (r + 0.9), Z + 3], [sg * (r + 0.15), Z + bh - 1.5], [sg * (r + 0.15), Z + bh]], { w: 1.8 });
      if (N.tp) D.weld(Math.min(sg * (r + 4.4), sg * (r + 2.6)), Math.max(sg * (r + 4.4), sg * (r + 2.6)), Z + 0.14); else D.rect(Math.min(sg * (r + 4.5), sg * (r + 1.5)), Z + 0.07, 3, 0.12, { fill: [0.3, 0.3, 0.3], w: 0.2 });
      D.rect(sg > 0 ? r + 0.2 : -r - 0.65, Z + bh - 1.2, 0.45, 0.7, { fill: [0.1, 0.1, 0.1], w: 0.2 });
      D.sealant(sg * (r + 0.18), Z + bh + 0.02, 0.35, sg);
      if (!N.tp) D.L(sg * (r + 0.07), Z + bh - 1.4, sg * (r + 0.07), Z + bh - 0.4, { w: 1.4, c: [0.3, 0.3, 0.3] });
    }
    D.dimV(r + 6, Z + 0.3, Z + bh, `${bh}" MIN.`);
  });
  G.calls.push({ t: 'PIPE (BY OTHERS), CLEAN TO BARE METAL AT COLLAR', x: r - 0.3, y: top - 1 });
  G.calls.push({ t: N.sealant + ' AT TOP OF COLLAR', x: r + 0.3, y: Z + bh + 0.1 });
  G.calls.push({ t: 'STAINLESS STEEL CLAMPING BAND' + (N.tp ? '' : ' WITH ' + N.mastic + ' UNDER COLLAR'), x: r + 0.65, y: Z + bh - 0.85 });
  G.calls.push({ t: N.boot + '; CUT TO FIT PIPE DIAMETER', x: r + 0.9, y: Z + 2.6 });
  G.calls.push({ t: N.tp ? 'BOOT FLANGE HOT-AIR WELDED, 1-1/2" MIN.' : 'FLANGE SPLICED WITH 3" SECURTAPE AND HP-250 PRIMER', x: r + 3.6, y: Z + 0.2 });
  G.calls.push({ t: 'INSULATION CUT TO WITHIN 1/2" OF PIPE', x: r + 0.8, y: Z * 0.4 });
  G.calls.push(...fieldCalls(G, r + 8, { dx: 0.8 }));
  return { x0: -W, x1: W, y0: yb - 0.5, y1: top + 1, breaks: [[-W, -1.6, Z + 0.8], [W, -1.6, Z + 0.8]] };
}

/* ---------- roof edge with metal edge ---------- */
function edgeGeo(G) {
  const { s, N, Z } = G, FR = 22, nw = 5.5, yb = -10, fl = 0.14;
  G.ops.push(D => {
    // exterior wall below the deck, nailers at the edge
    D.masonry(-1, 7, yb, s.deck === 'concrete' ? -4 : -1.5);
    D.deck(s.deck, 0, FR);
    const nN = Math.max(1, Math.round(Z / 1.5)), nh = Z / nN;
    for (let i = 0; i < nN; i++) D.wood(0, nw, i * nh, (i + 1) * nh);
    field(D, G, nw, FR, { noDeck: true });
    // membrane over the nailer and down the face
    D.mem([[FR, Z + 0.06], [0, Z + 0.06], [-0.06, Z], [-0.06, -0.6]]);
    if (s.att === 'adhered') D.adh([[FR, Z + 0.01], [nw + 1, Z + 0.01]]);
    D.fastener(nw + 1, Z, -1.6, 2.2);
    // metal edge: flange on the membrane, nose down the face, cleat
    D.metal([[0.6, -1.6], [-0.5, -1.6], [-0.5, -1.2]], { w: 1 });
    D.metal([[4, Z + 0.25], [-0.25, Z + 0.25], [-0.6, Z - 0.2], [-0.6, -2.8], [0.0, -3.3]]);
    [1.2, 2.7].forEach(x => D.L(x, Z + 0.3, x, Z - 1.4, { w: 1 }));
    // strip-in over the flange
    D.mem([[8, Z + 0.06 + fl], [-0.2, Z + 0.25 + fl]], { w: 1.8 });
    if (N.tp) { D.weld(5, 7.8, Z + 0.06 + fl / 2); D.weld(0.2, 0.9, Z + 0.25 + fl / 2); }
  });
  G.calls.push({ t: N.strip, x: 6.5, y: Z + 0.2 });
  G.calls.push({ t: 'METAL EDGE (CARLISLE SECUREDGE OR EQUAL), FLANGE FASTENED 3" O.C. STAGGERED', x: 2, y: Z + 0.3 });
  G.calls.push({ t: 'CONTINUOUS CLEAT', x: -0.5, y: -1.4 });
  G.calls.push({ t: 'MEMBRANE EXTENDED OVER NAILER, 1/2" BELOW NAILER', x: -0.06, y: Z * 0.4 });
  G.calls.push({ t: 'WOOD NAILERS, SAME HEIGHT AS INSULATION, FASTENED PER FM 1-49', x: nw * 0.5, y: Z * 0.5 });
  G.calls.push({ t: N.plate + ' AT ROOF EDGE', x: nw + 1, y: Z + 0.12 });
  G.calls.push(...fieldCalls(G, 11, { dx: 1.6 }));
  G.calls.push({ t: 'EXTERIOR WALL', x: 3, y: yb + 4 });
  return { x0: -2, x1: FR, y0: yb - 0.5, y1: Z + 3, breaks: [[FR, -1.6, Z + 0.8]] };
}

/* ---------- roof drain ---------- */
function drainGeo(G) {
  const { s, N, Z } = G, W = 20, R = 6.5, S = 16, sd = Math.min(1.5, (s.insT / s.insN) * 0.8), yb = -12;
  const drop = x => { const a = Math.abs(x); return a >= S ? 0 : sd * (S - a) / (S - R); };
  G.ops.push(D => {
    for (const sg of [-1, 1]) { const a = sg * R, b = sg * W; field(D, G, Math.min(a, b), Math.max(a, b), { noDeck: true, drop }); }
    D.deck(s.deck, -W, W, [[-R - 0.5, R + 0.5]]);
    const fz = Z - sd; // drain flange level
    // bowl + outlet
    D.metal([[-R - 1, fz - 0.4], [R + 1, fz - 0.4]], { w: 1.6 });
    D.poly([[-R, fz - 0.4], [-R + 0.6, -5], [-2, -6.5], [-2, yb], [2, yb], [2, -6.5], [R - 0.6, -5], [R, fz - 0.4]], { open: true, w: 1.4 });
    // membrane down the sump onto the flange
    for (const sg of [-1, 1]) {
      const pts = []; for (let x = W; x >= R; x -= 1) pts.push([sg * x, Z + 0.06 - drop(sg * x)]); pts.push([sg * (R - 0.2), fz - 0.3], [sg * 3.2, fz - 0.3]);
      D.mem(pts);
      if (s.att === 'adhered') D.adh(pts.filter(p => Math.abs(p[0]) > R + 2).map(p => [p[0], p[1] - 0.05]));
      for (let x = 3.6; x < R - 0.4; x += 0.55) D.L(sg * x, fz - 0.36, sg * (x + 0.3), fz - 0.36, { w: 1.6, c: [0.2, 0.2, 0.2] });
      D.rect(sg > 0 ? 3.4 : -R + 0.3, fz - 0.24, R - 3.7, 0.55, { fill: [0.35, 0.35, 0.35], w: 0.3 });
      D.L(sg * 4.6, fz + 0.5, sg * 4.6, fz - 1.4, { w: 1 });
    }
    // strainer dome
    const dp = []; for (let i = 0; i <= 16; i++) { const a = Math.PI * i / 16; dp.push([-3.4 * Math.cos(a), fz + 0.3 + 4.5 * Math.sin(a)]); } D.poly(dp, { open: true, w: 1 });
    for (let x = -2.4; x <= 2.41; x += 1.2) D.L(x, fz + 0.4, x, fz + 0.3 + 4.5 * Math.sqrt(Math.max(0, 1 - (x / 3.4) ** 2)) - 0.2, { w: 0.4 });
  });
  G.calls.push({ t: 'STRAINER DOME (BY OTHERS)', x: 1.5, y: Z - sd + 3.8 });
  G.calls.push({ t: 'CLAMPING RING, ALL BOLTS INSTALLED', x: 4.6, y: Z - sd + 0.3 });
  G.calls.push({ t: N.mastic + ' UNDER MEMBRANE ON DRAIN FLANGE', x: 5.2, y: Z - sd - 0.36 });
  G.calls.push({ t: 'DRAIN BODY (BY OTHERS)', x: 2, y: -8 });
  G.calls.push({ t: `TAPERED INSULATION SUMP, ${fmtIn(sd)} DROP (4' x 4' MIN.)`, x: 13, y: Z - drop(13) - 0.5 });
  G.calls.push(...fieldCalls(G, 16, { dx: 0.6 }).map(cl => cl.y > 0 ? { ...cl, y: cl.y - drop(cl.x) } : cl));
  return { x0: -W, x1: W, y0: yb - 0.5, y1: Z + 6, breaks: [[-W, -1.6, Z + 0.8], [W, -1.6, Z + 0.8]] };
}

/* ---------- callouts down the right side ---------- */
function callouts(c, calls, col) {
  calls = calls.filter(cl => cl.t).sort((a, b) => a.p[1] - b.p[1]);
  const fs = 7.2, lh = 8.6, wMax = col.w - 6;
  const lines = calls.map(cl => wrapLines(c, cl.t, fs, wMax));
  const need = lines.reduce((a, l) => a + l.length * lh + 6, 0);
  const sc = need > col.h ? col.h / need : 1;
  let y = Math.max(col.y, Math.min(calls.length ? calls[0].p[1] - 10 : col.y, col.y + col.h - need * sc));
  // spread labels so each sits near its anchor, never overlapping
  const pos = []; let cur = col.y;
  calls.forEach((cl, i) => { const h = (lines[i].length * lh + 6) * sc; const want = Math.max(cur, cl.p[1] - h / 2); pos.push(want); cur = want + h; });
  const over = cur - (col.y + col.h); if (over > 0) { for (let i = pos.length - 1, lim = col.y + col.h; i >= 0; i--) { const h = (lines[i].length * lh + 6) * sc; pos[i] = Math.min(pos[i], lim - h); lim = pos[i]; } }
  calls.forEach((cl, i) => {
    const ty = pos[i] + fs * sc; const sx = col.x - 4;
    c.line(cl.p[0], cl.p[1], sx - 8, ty - 2.5, { w: 0.45 }); c.line(sx - 8, ty - 2.5, sx, ty - 2.5, { w: 0.45 });
    c.circle(cl.p[0], cl.p[1], 1.3, { fill: [0, 0, 0], noStroke: true });
    lines[i].forEach((ln, j) => c.text(ln, col.x, ty + j * lh * sc, fs * Math.min(1, sc + 0.1)));
  });
  void y;
}
function wrapLines(c, s, fs, w) { const out = []; let line = ''; for (const wd of String(s).split(/\s+/)) { const t = line ? line + ' ' + wd : wd; if (c.width(t, fs) > w && line) { out.push(line); line = wd; } else line = t; } if (line) out.push(line); return out; }

function headerBand(c, x, y, w, N) {
  const t = N.header, tw = c.width(t, 9.5), fw = c.width(N.fam, 10, true);
  c.rect(x, y + 3, 16, 6, { fill: BLUE, noStroke: true });
  c.text(t, x + 22, y + 10, 9.5);
  c.rect(x + 28 + tw, y + 3, w - (28 + tw) - fw - 26, 6, { fill: BLUE, noStroke: true });
  c.text(N.fam, x + w - 18 - fw, y + 10, 10, { bold: true, c: BLUE });
  c.rect(x + w - 14, y + 3, 14, 6, { fill: BLUE, noStroke: true });
}
function titleBox(c, x, y, w, h, meta, s) {
  c.rect(x, y, w, h, { w: 1.2 });
  const a = w * 0.26, b = w * 0.76;
  c.line(x + a, y, x + a, y + h, { w: 0.8 }); c.line(x + b, y, x + b, y + h, { w: 0.8 });
  c.text('PROJECT SPECIFIC', x + a / 2, y + 19, 10, { bold: true, align: 'center' }); c.text('DETAIL', x + a / 2, y + 32, 10, { bold: true, align: 'center' });
  c.line(x + a, y + h * 0.62, x + b, y + h * 0.62, { w: 0.6 });
  const tt = String(meta.title || CONDS[s.cond] || 'Detail').toUpperCase(); const ts = Math.min(10.5, 10.5 * (b - a - 14) / Math.max(1, c.width(tt, 10.5)));
  c.text(tt, x + a + 7, y + 18, ts);
  c.text((meta.sim ? 'SIM. CARLISLE ' + String(meta.sim).split(' ')[0] + '   ' : '') + (meta.ref ? 'REF. ' + String(meta.ref).toUpperCase() + '   ' : '') + 'SCALE: N.T.S.', x + a + 7, y + h - 7, 7.5);
  c.text('DETAIL NO.', x + b + 6, y + 10, 6.5, { bold: true, c: [0.3, 0.3, 0.3] });
  c.text(String(meta.code || '').toUpperCase(), x + (b + w) / 2, y + h - 10, 16, { align: 'center' });
}

root.DETAIL = { draw, guess, parse, CONDS, names };
})(typeof self !== 'undefined' ? self : this);
