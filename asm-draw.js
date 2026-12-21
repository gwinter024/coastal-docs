/* Coastal Docs: roof drawing set. Reads a tapered insulation layout PDF (vector), and draws a
   to-scale 24x36 drawing set with pdf-lib. Needs pdf.js and pdf-lib loaded. */
(function (root) {
'use strict';

/* ---------- 1. pull vector paths out of a PDF page with pdf.js ---------- */
function mul(a, b) { return [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]]; }
function app(m, x, y) { return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
function col(args) {
  if (typeof args[0] === 'string' && args[0][0] === '#') { const h = args[0]; return [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16)); }
  const a = Array.from(args[0] && args[0].length ? args[0] : args);
  if (a.length === 1) return [a[0] * 255, a[0] * 255, a[0] * 255].map(Math.round);
  if (a.length === 3) return a.map(v => Math.round(v <= 1 && !Number.isInteger(v) ? v * 255 : v));
  if (a.length === 4) { const [c, m, y, k] = a; return [c, m, y].map(v => Math.round(255 * (1 - Math.min(1, v + k)))); }
  return [0, 0, 0];
}
async function pagePaths(pdfjs, page) {
  const O = pdfjs.OPS, ol = await page.getOperatorList();
  const out = []; let st = { m: page.getViewport({ scale: 1 }).transform.slice(), sc: [0, 0, 0], fc: [0, 0, 0], lw: 1 }; const stack = [];
  let cur = []; // subpaths: {pts, closed}
  const flush = (stroke, fill) => { for (const s of cur) if (s.pts.length > 1 || fill) out.push({ pts: s.pts, closed: s.closed, stroke: stroke ? st.sc : null, fill: fill ? st.fc : null, lw: st.lw * Math.hypot(st.m[0], st.m[1]) }); cur = []; };
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i], a = ol.argsArray[i];
    switch (fn) {
      case O.save: stack.push({ ...st }); break;
      case O.restore: if (stack.length) st = stack.pop(); break;
      case O.transform: st.m = mul(st.m, a); break;
      case O.paintFormXObjectBegin: stack.push({ ...st }); if (a[0]) st.m = mul(st.m, a[0]); break;
      case O.paintFormXObjectEnd: if (stack.length) st = stack.pop(); break;
      case O.setLineWidth: st.lw = a[0]; break;
      case O.setStrokeRGBColor: case O.setStrokeGray: case O.setStrokeCMYKColor: case O.setStrokeColor: st.sc = col(a); break;
      case O.setFillRGBColor: case O.setFillGray: case O.setFillCMYKColor: case O.setFillColor: st.fc = col(a); break;
      case O.constructPath: {
        const ops = a[0], c = a[1]; let k = 0, s = null;
        const P = (x, y) => app(st.m, x, y);
        for (const op of ops) {
          if (op === O.moveTo) { s = { pts: [P(c[k], c[k + 1])], closed: false }; cur.push(s); k += 2; }
          else if (op === O.lineTo) { if (!s) { s = { pts: [], closed: false }; cur.push(s); } s.pts.push(P(c[k], c[k + 1])); k += 2; }
          else if (op === O.curveTo) { if (s) s.pts.push(P(c[k + 4], c[k + 5])); s && (s.curve = true); k += 6; }
          else if (op === O.curveTo2 || op === O.curveTo3) { if (s) s.pts.push(P(c[k + 2], c[k + 3])); s && (s.curve = true); k += 4; }
          else if (op === O.closePath) { if (s) s.closed = true; }
          else if (op === O.rectangle) { const [x, y, w, h] = c.slice(k, k + 4); s = { pts: [P(x, y), P(x + w, y), P(x + w, y + h), P(x, y + h)], closed: true }; cur.push(s); k += 4; }
        }
        break;
      }
      case O.stroke: flush(true, false); break;
      case O.closeStroke: cur.forEach(s => s.closed = true); flush(true, false); break;
      case O.fill: case O.eoFill: flush(false, true); break;
      case O.fillStroke: case O.eoFillStroke: case O.closeFillStroke: case O.closeEOFillStroke: flush(true, true); break;
      case O.endPath: cur = []; break;
    }
  }
  return out;
}
// words in viewport space (y down, page rotation applied); y = baseline
async function pageWords(page) {
  const tc = await page.getTextContent(), vt = page.getViewport({ scale: 1 }).transform;
  return tc.items.filter(it => it.str.trim()).map(it => { const t = mul(vt, it.transform); return { s: it.str, x: t[4], y: t[5], w: it.width * Math.hypot(t[0], t[1]) / Math.hypot(it.transform[0], it.transform[1]), h: Math.hypot(t[2], t[3]), up: Math.abs(t[0]) < Math.abs(t[1]) }; });
}

/* ---------- 2. understand a tapered layout ---------- */
const near = (c, t, tol = 40) => c && Math.abs(c[0] - t[0]) <= tol && Math.abs(c[1] - t[1]) <= tol && Math.abs(c[2] - t[2]) <= tol;
const RED = [128, 0, 0], NAVY = [0, 0, 128], GREEN = [0, 255, 0], BLUE = [0, 0, 255];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const key = p => p.map(v => Math.round(v * 2) / 2).join(',');
function area(poly) { let s = 0; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; }
function dedupe(pts) { const o = []; for (const p of pts) if (!o.length || dist(o[o.length - 1], p) > 0.3) o.push(p); if (o.length > 2 && dist(o[0], o[o.length - 1]) < 0.3) o.pop(); return o; }
function segsOf(paths) { const s = []; for (const p of paths) { const q = p.pts; for (let i = 1; i < q.length; i++) s.push([q[i - 1], q[i]]); if (p.closed && q.length > 2) s.push([q[q.length - 1], q[0]]); } return s; }
function uniqSegs(segs) { const m = new Map(); for (const [a, b] of segs) { if (dist(a, b) < 0.5) continue; const k1 = key(a) + '|' + key(b), k2 = key(b) + '|' + key(a); if (!m.has(k1) && !m.has(k2)) m.set(k1, [a, b]); } return [...m.values()]; }

// "72' 9"" → feet
function parseFt(s) {
  const m = String(s).replace(/[’′]/g, "'").replace(/[”″]/g, '"').match(/(\d+(?:\.\d+)?)\s*'\s*-?\s*(\d+(?:\s+\d+\/\d+)?(?:\.\d+)?)?\s*(?:"|'')?/);
  if (!m) return null; let inch = 0;
  if (m[2]) { const [w, f] = m[2].split(/\s+/); inch = +w; if (f) { const [n, d] = f.split('/'); inch += n / d; } }
  return +m[1] + inch / 12;
}
// find a dimension string and the dimension line it labels → points per foot
function findScale(words, paths) {
  // join words on the same baseline so "72'" + "9"" reads as one
  const rows = []; for (const w of [...words].sort((a, b) => a.x - b.x)) { const r = rows.find(r => Math.abs(r.y - w.y) < 2 && w.x - (r.x + r.w) < 14); if (r) { r.s += ' ' + w.s; r.w = w.x + w.w - r.x; } else rows.push({ ...w }); }
  const blacks = paths.filter(p => p.stroke && p.stroke[0] < 60 && p.stroke[1] < 60 && p.stroke[2] < 60);
  const segs = segsOf(blacks);
  const cands = [];
  for (const r of rows) {
    if (!/^\s*\d+\s*['’′]\s*-?\s*(\d+(\s+\d+\/\d+)?\s*["”″]?)?\s*$/.test(r.s)) continue;
    const ft = parseFt(r.s); if (!ft) continue;
    const cy = r.y - r.h * 0.35, cx = r.x + r.w / 2;
    // horizontal: segments on the text's line, left and right of it
    const hs = segs.filter(([a, b]) => Math.abs(a[1] - b[1]) < 0.5 && Math.abs(a[1] - cy) < Math.max(5, r.h));
    if (hs.length) {
      let lo = Math.min(...hs.map(s => Math.min(s[0][0], s[1][0]))), hi = Math.max(...hs.map(s => Math.max(s[0][0], s[1][0])));
      // extension ticks crossing the line extend to their x
      for (const [a, b] of segs) if (Math.abs(a[0] - b[0]) < 0.5 && Math.min(a[1], b[1]) <= cy + 2 && Math.max(a[1], b[1]) >= cy - 2) { if (a[0] < lo && lo - a[0] < 8) lo = a[0]; if (a[0] > hi && a[0] - hi < 8) hi = a[0]; }
      if (lo < cx && hi > cx && hi - lo > 20) cands.push({ ft, pt: hi - lo, ppf: (hi - lo) / ft, txt: r.s, at: [lo, cy, hi, cy] });
    }
  }
  return cands;
}

function readTapered(paths, words) {
  const reds = paths.filter(p => p.stroke && near(p.stroke, RED, 50) && p.pts.length >= 3);
  // roof areas: closed red polygons, deduped
  const polys = [], seen = new Set();
  for (const p of reds) {
    let pts = dedupe(p.pts); if (pts.length < 3) continue;
    const closed = p.closed || dist(p.pts[0], p.pts[p.pts.length - 1]) < 1;
    if (!closed) continue;
    const k = pts.map(key).sort().join(';'); if (seen.has(k)) continue; seen.add(k);
    if (Math.abs(area(pts)) < 50) continue;
    polys.push(pts);
  }
  // some layouts draw the outline as loose 2-point segments: stitch them into closed loops
  const redSegs = uniqSegs(segsOf(paths.filter(p => p.stroke && near(p.stroke, RED, 50) && p.pts.length === 2 && !p.closed)));
  const usedS = new Set();
  for (let i = 0; i < redSegs.length; i++) {
    if (usedS.has(i)) continue;
    const loop = [redSegs[i][0], redSegs[i][1]], idx = [i]; let ok = false;
    for (let guard = 0; guard < 200; guard++) {
      const end = loop[loop.length - 1];
      if (loop.length > 3 && dist(end, loop[0]) < 1) { ok = true; break; }
      const j = redSegs.findIndex((s, k) => !idx.includes(k) && !usedS.has(k) && (dist(s[0], end) < 1 || dist(s[1], end) < 1));
      if (j < 0) break;
      idx.push(j); loop.push(dist(redSegs[j][0], end) < 1 ? redSegs[j][1] : redSegs[j][0]);
    }
    if (!ok) continue;
    idx.forEach(k => usedS.add(k));
    const pts = dedupe(loop); if (pts.length < 3 || Math.abs(area(pts)) < 50) continue;
    const k = pts.map(key).sort().join(';'); if (seen.has(k)) continue; seen.add(k); polys.push(pts);
  }
  // a small loop inside a bigger one is a curb / roof opening, not a roof area
  const curbs = [];
  for (let i = polys.length - 1; i >= 0; i--) {
    const q = polys[i], A = Math.abs(area(q));
    if (polys.some((o, j) => j !== i && Math.abs(area(o)) > A * 4 && q.every(pt => inPoly(pt, o) || onEdge(pt, o)))) { curbs.unshift(q); polys.splice(i, 1); }
  }
  const navy = paths.filter(p => near(p.stroke || p.fill, NAVY, 50) || near(p.stroke || p.fill, BLUE, 50));
  // drains: small filled navy dots; pair dots closer than 12pt
  const dots = paths.filter(p => p.fill && p.pts.length >= 4 && (near(p.stroke || p.fill, NAVY, 50) || near(p.fill, NAVY, 50))).map(p => { const xs = p.pts.map(q => q[0]), ys = p.pts.map(q => q[1]); return { c: [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2], r: (Math.max(...xs) - Math.min(...xs)) / 2 }; }).filter(d => d.r < 4);
  const drains = []; const used = new Set();
  dots.forEach((d, i) => { if (used.has(i)) return; used.add(i); const j = dots.findIndex((e, k) => !used.has(k) && dist(d.c, e.c) < 12); if (j >= 0) { used.add(j); drains.push({ at: [(d.c[0] + dots[j].c[0]) / 2, (d.c[1] + dots[j].c[1]) / 2], pair: [d.c, dots[j].c] }); } else drains.push({ at: d.c, pair: [d.c] }); });
  // stroked navy/blue lines: split into arrows (short pieces) and hips/valleys
  const ns = uniqSegs(segsOf(navy.filter(p => p.stroke && !(p.fill && p.pts.length > 4 && dist(p.pts[0], p.pts[2] || p.pts[0]) < 4))));
  const scale = findScale(words, paths);
  const ppf = scale.length ? scale[0].ppf : null;
  const short = ppf ? 3.2 * ppf : 14;
  const lines = [], arrows = [];
  // an arrow = a shaft with two short head pieces meeting at one end
  const heads = ns.filter(([a, b]) => dist(a, b) < short * 0.6);
  const longs = ns.filter(s => !heads.includes(s));
  const isDrainLink = ([a, b]) => drains.some(d => d.pair.length === 2 && dist(a, d.pair[0]) < 2 && dist(b, d.pair[1]) < 2 || d.pair.length === 2 && dist(b, d.pair[0]) < 2 && dist(a, d.pair[1]) < 2);
  const usedHead = new Set();
  for (const s of longs) {
    if (isDrainLink(s)) continue;
    let arrow = null;
    for (const end of [s[0], s[1]]) {
      const hh = heads.filter(h => !usedHead.has(h) && (dist(h[0], end) < 0.8 || dist(h[1], end) < 0.8));
      if (hh.length >= 2) { arrow = end; hh.slice(0, 2).forEach(h => usedHead.add(h)); break; }
    }
    if (arrow && dist(s[0], s[1]) < 16 * (ppf || 4)) arrows.push({ tip: arrow, tail: arrow === s[0] ? s[1] : s[0] });
    else lines.push(s);
  }
  // heads pointing at nothing (tiny arrows drawn as 2 heads + short shaft) — pair heads that share a tip
  const loose = heads.filter(h => !usedHead.has(h) && !isDrainLink(h));
  for (let i = 0; i < loose.length; i++) for (let j = i + 1; j < loose.length; j++) {
    const a = loose[i], b = loose[j]; if (usedHead.has(a) || usedHead.has(b)) continue;
    for (const pa of a) for (const pb of b) if (dist(pa, pb) < 0.6) {
      const oa = pa === a[0] ? a[1] : a[0], ob = pb === b[0] ? b[1] : b[0];
      const mid = [(oa[0] + ob[0]) / 2, (oa[1] + ob[1]) / 2];
      // find shaft: a short segment starting at the tip
      const shaft = loose.find(h => h !== a && h !== b && !usedHead.has(h) && (dist(h[0], pa) < 0.6 || dist(h[1], pa) < 0.6));
      const tail = shaft ? (dist(shaft[0], pa) < 0.6 ? shaft[1] : shaft[0]) : [pa[0] + (mid[0] - pa[0]) * 2.5, pa[1] + (mid[1] - pa[1]) * 2.5];
      arrows.push({ tip: pa, tail, small: true }); usedHead.add(a); usedHead.add(b); if (shaft) usedHead.add(shaft);
    }
  }
  const greens = uniqSegs(segsOf(paths.filter(p => p.stroke && near(p.stroke, GREEN, 60))));
  // a drain on the outside edge of a roof area is a scupper
  for (const d of drains) d.scupper = polys.some(q => onEdge(d.at, q, ppf ? ppf * 1.5 : 5));
  return { polys, curbs, drains, lines, arrows, greens, scale, ppf };
}
function onEdge(p, poly, tol = 1.5) { for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1; const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)); if (Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy) <= tol) return true; } return false; }

const DRAW_X = {};

/* ---------- 3. geometry in feet ---------- */
// geo: { polys:[[x,y]..], drains:[{at}], lines:[[a,b]], arrows:[{tip,tail,small}], ppf } in PDF points (y down) → feet, origin at top-left of roof
function toFeet(t, ppf) {
  ppf = ppf || t.ppf; const all = t.polys.flat(); const mx = Math.min(...all.map(p => p[0])), my = Math.min(...all.map(p => p[1]));
  const f = p => [(p[0] - mx) / ppf, (p[1] - my) / ppf];
  return {
    polys: t.polys.map(q => q.map(f)), drains: t.drains.map(d => ({ at: f(d.at), pair: d.pair.map(f), scupper: !!d.scupper })), curbs: (t.curbs || []).map(q => q.map(f)),
    lines: t.lines.map(s => s.map(f)), arrows: t.arrows.map(a => ({ tip: f(a.tip), tail: f(a.tail), small: a.small })),
    items: (t.curbs || []).map(q => { const xs = q.map(p => f(p)[0]), ys = q.map(p => f(p)[1]); return { type: 'curb', x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), auto: true }; }), w: (Math.max(...all.map(p => p[0])) - mx) / ppf, h: (Math.max(...all.map(p => p[1])) - my) / ppf
  };
}
function inPoly(p, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
function rayHit(o, d, poly) { let best = Infinity; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; const ex = b[0] - a[0], ey = b[1] - a[1]; const den = d[0] * ey - d[1] * ex; if (Math.abs(den) < 1e-9) continue; const t = ((a[0] - o[0]) * ey - (a[1] - o[1]) * ex) / den, u = ((a[0] - o[0]) * d[1] - (a[1] - o[1]) * d[0]) / den; if (t > 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) best = Math.min(best, t); } return best; }
// where to cut the tapered cross-section: from a drain, straight up-slope to the roof edge, in the biggest area
function sectionCut(g) {
  const polys = [...g.polys].sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)));
  for (const poly of polys) {
    const ds = g.drains.filter(d => inPoly(d.at, poly) || onEdge(d.at, poly, 0.6)); if (!ds.length) continue;
    const ar = g.arrows.filter(a => !a.small && inPoly(a.tip, poly));
    let best = null;
    for (const a of ar) {
      const L = dist(a.tip, a.tail); const d = [(a.tip[0] - a.tail[0]) / L, (a.tip[1] - a.tail[1]) / L];
      for (const dr of ds) {
        const up = [-d[0], -d[1]], o0 = [dr.at[0] + up[0] * 0.05, dr.at[1] + up[1] * 0.05], len = rayHit(o0, up, poly); if (!isFinite(len)) continue;
        // the arrow should sit on that ray
        const v = [a.tail[0] - dr.at[0], a.tail[1] - dr.at[1]], along = v[0] * up[0] + v[1] * up[1], off = Math.abs(v[0] * up[1] - v[1] * up[0]);
        if (along <= 0 || along > len) continue;
        const sc = off + Math.abs(len - 22) * 0.05; if (!best || sc < best.sc) best = { sc, from: dr.at, to: [dr.at[0] + up[0] * len, dr.at[1] + up[1] * len], len, scupper: !!dr.scupper };
      }
    }
    // no arrow lines up: cut straight across the roof from the drain, the long way that stays inside
    if (!best) for (const dr of ds) for (const up of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const o0 = [dr.at[0] + up[0] * 0.05, dr.at[1] + up[1] * 0.05]; if (!inPoly(o0, poly)) continue;
      const len = rayHit(o0, up, poly); if (!isFinite(len) || len < 4) continue;
      const sc = Math.abs(len - 30); if (!best || sc < best.sc) best = { sc, from: dr.at, to: [dr.at[0] + up[0] * len, dr.at[1] + up[1] * len], len, scupper: !!dr.scupper };
    }
    if (best) return best;
  }
  return null;
}

/* ---------- 4. what the letter says, as drawable layers ---------- */
const frac = v => { const m = String(v).trim().match(/^(?:(\d+)\s+)?(\d+)\/(\d+)$/); return m ? (m[1] ? +m[1] : 0) + m[2] / m[3] : parseFloat(v) || 0; };
function inches(s) { const m = String(s).replace(/[”″“]/g, '"').match(/(\d+(?:\.\d+)?(?:\s+\d+\/\d+)?|\d+\/\d+)\s*(?:"|-?inch|in\b)/i); if (!m) return 0; return /\//.test(m[1]) ? frac(m[1]) : parseFloat(m[1]); }
function fieldsOf(opt) { const F = {}; for (const f of (opt && opt.fields) || []) F[f.label.toLowerCase()] = f.value; return F; }
function cleanTM(s) { return String(s || '').replace(/[®™]/g, '').replace(/\s+/g, ' ').trim(); }
function layersOf(opt) {
  const F = fieldsOf(opt), get = re => { for (const k in F) if (re.test(k)) return cleanTM(F[k]); return ''; };
  const L = [];
  const mem = get(/^membrane/), m = (root.ASM && root.ASM.membraneOf) ? root.ASM.membraneOf(mem) : { fam: /TPO/.test(mem) ? 'TPO' : /PVC/.test(mem) ? 'PVC' : 'EPDM', fleece: /fleece/i.test(mem) };
  const memName = mem.split(/\s+(?:adhered|mechanically|fully|loose|ballasted|attached|installed|with)\b/i)[0];
  if (mem) L.push({ k: 'membrane', t: memName.replace(/membrane$/i, '').trim() + ' membrane', th: 0.15 });
  const adh = (mem.match(/(?:adhered|attached)\s+(?:with|using)\s+([^.,;]+)/i) || [])[1] || '';
  const bead = (mem.match(/(\d+(?:\.\d+)?)\s*(?:"|”|-?inch)\s*(?:on center|o\.?c\.?)/i) || [])[1];
  if (adh) L.push({ k: 'adhesive', t: adh.replace(/\s+at\s+\d.*$/i, '').trim() + (bead ? ` (${bead}" o.c. bead spacing)` : ''), th: 0.05 });
  if (/mechanically/i.test(mem)) L.push({ k: 'fastener', t: 'Membrane fastened ' + (mem.match(/mechanically fastened\s+([^.]+)/i) || ['', ''])[1], th: 0 });
  const cb = get(/cover\s*board|recover/);
  const cbFast = cb.match(/(\d+)\s+(?:Carlisle\s+)?([A-Za-z\- ]*?fasteners?)\s+and\s+([\d.\/"” ]+[^,.]*plates?)/i);
  if (cb) {
    const th = inches(cb) || 0.5;
    const nm = cb.split(/\s*:\s*|\s+(?:mechanically|adhered|loose|attached|installed)\b/i)[0];
    L.push({ k: 'board', t: (/^\d/.test(nm) ? '' : (cb.match(/^[^:]*:\s*([\d\/]+\s*["”])/) ? cb.match(/^[^:]*:\s*([\d\/]+\s*["”])/)[1].replace('”', '"') + ' ' : '')) + nm + (/4'\s*x\s*8'/i.test(cb) ? ' (4x8 boards)' : ''), th, att: cb });
  }
  if (cbFast) L.push({ k: 'fastener', t: `Carlisle ${cbFast[2].replace(/^Carlisle\s*/i, '')} & ${cbFast[3].replace(/insulation\s+/i, '').trim()} (${cbFast[1]} per board)`, th: 0, n: +cbFast[1] });
  const insAll = ((opt && opt.fields) || []).filter(f => /^insulation/i.test(f.label)).map(f => cleanTM(f.value));
  const ins = insAll.join(' / ');
  let insFastN = 0, insFastTxt = '';
  insAll.forEach((one, idx) => {
    const nLay = /two layers/i.test(one) ? 2 : /three layers/i.test(one) ? 3 : /(\d) layers/i.test(one) ? +one.match(/(\d) layers/i)[1] : 1;
    const th = inches(one) || 2;
    const prod = /InsulBase/i.test(one) ? 'InsulBase Polyiso' : /SecurShield/i.test(one) ? 'SecurShield Polyiso' : /HP-H/i.test(one) ? 'HP-H Polyiso' : /EPS/i.test(one) ? 'EPS' : /XPS/i.test(one) ? 'XPS' : 'Polyiso';
    const psi = (one.match(/(\d+)\s*-?\s*PSI/i) || [])[1];
    const att = (one.match(/(loose laid|mechanically fastened[^.]*|adhered[^.]*)/i) || [])[1] || '';
    const fm = one.match(/(\d+)\s+(?:Carlisle\s+)?([A-Za-z\- ]*?fasteners?)\s+and\s+([\d.\/"” ]+[^,.]*?plates?)/i);
    if (fm && !insFastN) { insFastN = +fm[1]; insFastTxt = `Carlisle ${fm[2].replace(/^Carlisle\s*/i, '')} & ${fm[3].replace(/insulation\s+/i, '').trim()} (${fm[1]} per 4x8 board)`; }
    const short = att ? (/loose/i.test(att) ? 'loose laid' : /mechanically/i.test(att) ? 'mechanically fastened' : /adhered/i.test(att) ? att.replace(/\s+at\s+\d.*$/i, '').toLowerCase() : att.toLowerCase()) : '';
    if (/taper/i.test(one)) L.push({ k: 'taper', t: `Carlisle tapered ${prod} insulation`, th: 1.5, att });
    for (let i = 0; i < nLay; i++) L.push({ k: 'insul', t: `${th}" Carlisle ${prod}${psi ? ' ' + psi + ' psi' : ''}${short && i === nLay - 1 ? ' - ' + short : ''}`, th, att });
    if (/flute fill/i.test(one)) L.push({ k: 'insul', t: 'Flute fill', th: 0.5 });
  });
  const ins2 = get(/^insulation\s*2|^base\s*layer|^underlayment|^thermal barrier/);
  if (ins2 && !insAll.includes(ins2)) L.push({ k: 'insul', t: ins2.split(/\./)[0], th: inches(ins2) || 1 });
  if (insFastN && !cbFast) { const at = L.findIndex(l => l.k === 'insul' || l.k === 'taper'); L.splice(at < 0 ? L.length : at, 0, { k: 'fastener', t: insFastTxt, th: 0, n: insFastN }); }
  const vb = get(/vapor|air barrier/);
  if (vb) L.push({ k: 'vb', t: vb.replace(/\.$/, ''), th: 0.1 });
  const deck = get(/^deck|substrate/);
  if (deck) L.push({ k: 'deck', t: deck.replace(/\.$/, ''), th: /steel|metal/i.test(deck) ? 1.5 : 4, steel: /steel|metal/i.test(deck), concrete: /concrete|cementitious|gypsum/i.test(deck), wood: /wood|plywood|osb/i.test(deck) });
  const fastN = (cbFast && +cbFast[1]) || insFastN || 0;
  const bb = cb.match(/adhered with\s+([^,]*?)\s+at\s+(\d+)\s*(?:"|”|-?inch)\s*(?:on center|o\.?\s*c\.?)/i);
  const bbPer = (cb.match(/(\d+)\s*(?:"|”|-?inch)\s*(?:on center|o\.?\s*c\.?)\s*bead spacing in (?:a|the)\s*(?:minimum\s*)?(\d+)'?\s*(?:wide\s*)?perimeter/i) || []);
  const boardBead = bb ? { sp: +bb[2], adh: cleanTM(bb[1]), per: bbPer[1] ? +bbPer[1] : 0, perW: bbPer[2] ? +bbPer[2] : 0 } : null;
  if (boardBead) { const bi = L.findIndex(l => l.k === 'board'); if (bi >= 0) L.splice(bi + 1, 0, { k: 'adhesive', t: `${boardBead.adh} (${boardBead.sp}" o.c. beads in field${boardBead.per ? `, ${boardBead.per}" o.c. in ${boardBead.perW}' perimeter` : ''})`, th: 0.05 }); }
  return { L, fields: (opt && opt.fields) || [], mem: m, memText: mem, bead: bead ? +bead : 0, boardBead, fastN, fastPer: cbFast ? 'board' : insFastN ? '4x8' : '', attachTxt: mem, deck: deck, ins, edge: get(/edge/), F };
}

/* ---------- 5. pick Carlisle details for the system ---------- */
const DETAIL_RULES = [
  // [label, regexes tried in order (FB- = FleeceBACK, U- = universal, {fam} = TPO/PVC), feature key, on by default]
  ['Roof drain', [/^FB-6A\.1/, /^U-6A\b(?!.*(TPO|PVC))/, /^U-6A .*{fam}/], 'drain', true],
  ['Scupper', [/^FB-18A\.1/, /^U-18A\.1/, /^U-18A Scupper at Deck/, /^U-18A {fam}/], 'scupper', true],
  ['Pipe seal', [/^FB-8A\.1/, /^U-8A\.1/, /^U-8A Pressure/, /^U-8A {fam}/], 'pipe', true],
  ['Field fabricated pipe flashing', [/^FB-8B\b/, /^U-8B\.1/, /^U-8B Field/, /^U-8B {fam}/], 'pipe', true],
  ['Parapet / curb flashing', [/^FB-12A\.1B/, /^U-12B Parapet/, /^U-12A {fam}/], 'curb', true],
  ['Inside corner', [/^FB-15A\.1/, /^U-15D\.1/, /^U-15D EPDM/, /^U-15A {fam}/], 'corner', true],
  ['Outside corner', [/^FB-15B\.1/, /^U-15G\.1/, /^U-15E Outside/, /^U-15D {fam}/], 'corner', true],
  ['Membrane splice', [/^FB-2A\.1/, /^U-2A\.1/, /^U-2A EPDM/, /^U-2A {fam}/], 'splice', true],
  ['Board attachment with bead adhesive', [/^A-27G\b/], 'beads', true],
  ['Edge metal', [/^FB-1D\.1/, /^U-1A\.1/, /^U-1A SecurEdge/, /^U-1A {fam}/], 'edge', true],
  ['Pourable sealer pocket', [/^FB-16A\.1/, /^U-16A\.1/, /^U-16A Pressure/, /^U-16A {fam}/], 'pocket', false],
  ['Membrane terminations', [/^FB-9\b/, /^U-9 Membrane/, /^U-9 {fam}/], 'wall', false],
  ['Splice intersection', [/^U-2B\.1/, /^U-2B EPDM/, /^U-2B {fam}/], 'splice', false],
];
// feats (optional): { drain, scupper, beads, edge } from the roof plan and letter; others default on/off per rule
function pickDetails(docs, lay, years, feats) {
  const fam = lay.mem.fam || 'EPDM', fleece = !!lay.mem.fleece, long = +years >= 25 || /90/.test(lay.mem.mil || '');
  feats = Object.assign({ drain: true, scupper: false, beads: !!lay.boardBead, edge: !!lay.edge || /SecurEdge|edge metal/i.test(JSON.stringify(lay.F || {})) }, feats || {});
  const det = docs.filter(d => (d.t || []).some(t => /Detail/.test(t)));
  const sysOk = d => !d.sys || !d.sys.length || d.sys.some(s => s === fam || (fleece && s === 'FleeceBACK ' + fam));
  const out = [], seen = new Set();
  for (const [label, res, feat, dflt] of DETAIL_RULES) {
    if (feat in feats && feats[feat] === false && (feat === 'drain' || feat === 'scupper' || feat === 'beads')) continue;
    if (feat === 'scupper' && !feats.scupper) continue;
    for (let re of res) {
      const src = re.source;
      if (/\^FB/.test(src) && !fleece) continue;
      if (/\{fam\}/.test(src) && fam === 'EPDM') continue;
      if (fam !== 'EPDM' && !/\{fam\}|\^FB|\^A-/.test(src)) continue;
      if (/\^U-.*\\\.1/.test(src) && !long) continue;
      re = new RegExp(src.replace('{fam}', fam));
      const d = det.find(d => re.test(d.n) && sysOk(d));
      if (d) { if (!seen.has(d.id)) { seen.add(d.id); out.push({ id: d.id, n: d.n, label, feat, on: feat === 'edge' ? feats.edge : dflt }); } break; }
    }
  }
  return out;
}

/* ---------- 6. the sheets ---------- */
const SCALES = [[1 / 2, '1/2"'], [3 / 8, '3/8"'], [1 / 4, '1/4"'], [3 / 16, '3/16"'], [1 / 8, '1/8"'], [3 / 32, '3/32"'], [1 / 16, '1/16"'], [1 / 32, '1/32"']];
function ctx(PDFLib, pdf, page, fonts) {
  const { rgb, degrees, LineCapStyle } = PDFLib; const H = page.getHeight();
  const K = c => c ? rgb(c[0], c[1], c[2]) : undefined;
  const c = {
    page, H, fonts, rgb,
    line(x1, y1, x2, y2, o = {}) { page.drawLine({ start: { x: x1, y: H - y1 }, end: { x: x2, y: H - y2 }, thickness: o.w ?? 0.6, color: K(o.c) || rgb(0, 0, 0), dashArray: o.dash, lineCap: o.cap ? LineCapStyle.Round : undefined, opacity: o.op }); },
    poly(pts, o = {}) { if (pts.length < 2) return; const d = 'M' + pts.map(p => p[0].toFixed(2) + ' ' + p[1].toFixed(2)).join(' L') + (o.open ? '' : ' Z'); page.drawSvgPath(d, { x: 0, y: H, borderColor: o.noStroke ? undefined : (K(o.c) || rgb(0, 0, 0)), borderWidth: o.noStroke ? 0 : (o.w ?? 0.6), color: o.fill ? K(o.fill) : undefined, borderDashArray: o.dash, opacity: o.fop, borderOpacity: o.op }); },
    rect(x, y, w, h, o = {}) { page.drawRectangle({ x, y: H - y - h, width: w, height: h, borderColor: o.noStroke ? undefined : (K(o.c) || rgb(0, 0, 0)), borderWidth: o.noStroke ? 0 : (o.w ?? 0.6), color: o.fill ? K(o.fill) : undefined, borderDashArray: o.dash }); },
    circle(x, y, r, o = {}) { page.drawCircle({ x, y: H - y, size: r, borderColor: o.noStroke ? undefined : (K(o.c) || rgb(0, 0, 0)), borderWidth: o.noStroke ? 0 : (o.w ?? 0.6), color: o.fill ? K(o.fill) : undefined }); },
    width(s, size, bold) { return (bold ? fonts.b : fonts.r).widthOfTextAtSize(String(s), size); },
    text(s, x, y, size, o = {}) {
      s = String(s ?? '').replace(/[^\x20-\x7E°±×]/g, ch => ({ '’': "'", '‘': "'", '“': '"', '”': '"', '–': '-', '—': '-', '½': '1/2', '¼': '1/4', '¾': '3/4' }[ch] || ''));
      const f = o.bold ? fonts.b : fonts.r, w = f.widthOfTextAtSize(s, size);
      let dx = o.align === 'center' ? -w / 2 : o.align === 'right' ? -w : 0;
      if (o.rot) { const r = o.rot * Math.PI / 180; page.drawText(s, { x: x + dx * Math.cos(r), y: H - y + dx * Math.sin(r), size, font: f, color: K(o.c) || rgb(0, 0, 0), rotate: degrees(o.rot) }); }
      else page.drawText(s, { x: x + dx, y: H - y, size, font: f, color: K(o.c) || rgb(0, 0, 0) });
      return w;
    },
    wrap(s, x, y, size, maxW, o = {}) { const words = String(s || '').split(/\s+/); let line = '', yy = y; const lh = o.lh || size * 1.25; for (const w of words) { const t = line ? line + ' ' + w : w; if (c.width(t, size, o.bold) > maxW && line) { c.text(line, x, yy, size, o); yy += lh; line = w; } else line = t; } if (line) { c.text(line, x, yy, size, o); yy += lh; } return yy; },
    arrow(x1, y1, x2, y2, o = {}) { // tail → tip, filled head
      c.line(x1, y1, x2, y2, o); const L = Math.hypot(x2 - x1, y2 - y1) || 1, ux = (x2 - x1) / L, uy = (y2 - y1) / L, hl = o.head || 7, hw = hl * 0.38;
      c.poly([[x2, y2], [x2 - ux * hl - uy * hw, y2 - uy * hl + ux * hw], [x2 - ux * hl + uy * hw, y2 - uy * hl - ux * hw]], { fill: o.c || [0, 0, 0], w: 0.3, c: o.c });
    },
    hatch(x, y, w, h, gap, o = {}) { // 45° lines clipped to a rectangle
      for (let s = -h; s < w; s += gap) { let x1 = x + s, y1 = y + h, x2 = x + s + h, y2 = y; if (x1 < x) { y1 -= (x - x1); x1 = x; } if (x2 > x + w) { y2 += (x2 - x - w); x2 = x + w; } if (y1 > y && x2 > x1) c.line(x1, y1, x2, y2, { w: o.w ?? 0.35, c: o.c }); }
    },
  };
  return c;
}
const IN = 72;

function titleBlock(c, I, sheetNo, sheets, W, Hh) {
  const x0 = W - 36 - 3.1 * IN, y0 = 36, w = 3.1 * IN, h = Hh - 72, pad = 7;
  c.rect(x0, y0, w, h, { w: 1.4 });
  let y = y0;
  const box = (hh, fn) => { fn(y, hh); y += hh; c.line(x0, y, x0 + w, y, { w: 0.9 }); };
  const lab = (t, yy) => c.text(t.toUpperCase(), x0 + pad, yy + 11, 6.5, { bold: true, c: [0.25, 0.25, 0.25] });
  box(1.15 * IN, yy => { if (I.logoImg) { const im = I.logoImg, sc = Math.min((w - 2 * pad) / im.width, 0.62 * IN / im.height), iw = im.width * sc, ih = im.height * sc; c.page.drawImage(im, { x: x0 + (w - iw) / 2, y: c.H - (yy + 6) - ih, width: iw, height: ih }); if (I.addr) c.wrap(I.addr, x0 + pad + 4, yy + 6 + ih + 10, 7.5, w - 2 * pad - 8); c.text('Carlisle SynTec Systems representative', x0 + w / 2, yy + 78, 7.5, { align: 'center', c: [0.3, 0.3, 0.3] }); return; }
    c.text(I.company || 'Coastal Specified Products', x0 + w / 2, yy + 34, 13, { bold: true, align: 'center' }); if (I.addr) c.wrap(I.addr, x0 + pad + 4, yy + 50, 7.5, w - 2 * pad - 8); c.text('Carlisle SynTec Systems representative', x0 + w / 2, yy + 74, 7.5, { align: 'center', c: [0.3, 0.3, 0.3] }); });
  box(0.95 * IN, yy => { lab('Project title and location', yy); const e = c.wrap((I.project || '').toUpperCase(), x0 + pad, yy + 27, 11, w - 2 * pad, { bold: true }); c.wrap((I.location || '').toUpperCase(), x0 + pad, e + 1, 8.5, w - 2 * pad); });
  box(0.85 * IN, yy => { lab('Prepared by', yy); let e = c.wrap(I.repName || '', x0 + pad, yy + 25, 9.5, w - 2 * pad, { bold: true }); e = c.wrap([I.repPhone, I.repEmail].filter(Boolean).join('  |  '), x0 + pad, e, 7.5, w - 2 * pad); });
  box(0.45 * IN, yy => { lab('Applicator', yy); c.text(I.applicator || '', x0 + pad, yy + 26, 9); });
  box(0.75 * IN, yy => {
    lab('System', yy); c.text((I.system || '').toUpperCase(), x0 + pad, yy + 25, 9.5, { bold: true });
    c.text('Roof deck: ' + (I.deck || ''), x0 + pad, yy + 38, 8); c.text('Total sq. ft.: ' + (I.sqft ? Number(I.sqft).toLocaleString('en-US') : ''), x0 + pad, yy + 49, 8);
  });
  box(0.55 * IN, yy => { lab('Warranty', yy); c.text(`${I.years || '__'}-year total system   ${I.mph || '__'} MPH wind speed`, x0 + pad, yy + 27, 8.5); c.text('Insulation: see roof assembly', x0 + pad, yy + 37, 7.5); });
  box(0.7 * IN, yy => { lab('Notes', yy); c.wrap(I.notes || 'Refer to specifications, the Carlisle assembly letter and Carlisle details for the system.', x0 + pad, yy + 22, 6.8, w - 2 * pad); });
  box(0.95 * IN, yy => { c.wrap('As a supplier of materials and design guidance only, the preparer does not assume responsibility for errors in design, engineering, quantities or dimensions. The architect and/or roofing contractor shall verify all dimensions, sizes and existing conditions. Tapered layout per manufacturer\'s tapered design. Not for construction without review by the design professional of record.', x0 + pad, yy + 11, 6.2, w - 2 * pad, { c: [0.2, 0.2, 0.2] }); });
  box(0.6 * IN, yy => { lab('Revisions', yy); (I.revs || []).slice(0, 2).forEach((r, i) => c.text(r, x0 + pad, yy + 23 + i * 10, 7)); });
  // legend
  const ly = y; lab('Legend', ly);
  const L = [['pad', 'Walkway pads'], ['screen', 'Equipment screen'], ['curb', 'Curb / equipment'], ['drain', 'Roof drain'], ['arrow', 'Slope direction'], ['ridge', 'Ridge / valley / cricket'], ['pipe', 'Pipe penetration'], ['cut', 'Section cut'], ['det', 'Detail no. / sheet']].concat(I.zones ? [['perim', 'Zone 2 - perimeter'], ['corner', 'Zone 3 - corners']] : []);
  L.forEach(([k, t], i) => {
    const yy = ly + 24 + i * 15, sx = x0 + pad + 4;
    if (k === 'pad') { c.rect(sx, yy - 8, 10, 10, { w: 0.6 }); c.hatch(sx, yy - 8, 10, 10, 2.5); }
    else if (k === 'screen') c.line(sx - 2, yy - 3, sx + 22, yy - 3, { w: 1.6, dash: [5, 3] });
    else if (k === 'curb') c.rect(sx, yy - 9, 18, 11, { w: 1 });
    else if (k === 'drain') { c.circle(sx + 4, yy - 3, 2.6); c.circle(sx + 12, yy - 3, 2.6); }
    else if (k === 'arrow') c.arrow(sx, yy - 3, sx + 22, yy - 3, { w: 0.8, head: 6 });
    else if (k === 'ridge') c.line(sx - 2, yy - 3, sx + 22, yy - 3, { w: 0.5, c: [0.35, 0.35, 0.35] });
    else if (k === 'pipe') c.circle(sx + 8, yy - 3, 3);
    else if (k === 'cut') { c.line(sx - 2, yy - 3, sx + 22, yy - 3, { w: 1.2, dash: [8, 2, 2, 2] }); }
    else if (k === 'det') bubble(c, sx + 9, yy - 3, '1', 'A2', 7);
    else if (k === 'perim' || k === 'corner') c.rect(sx, yy - 9, 18, 11, { w: 0.5, fill: ZONE_FILL[k] });
    c.text(t, sx + 30, yy, 7.5);
  });
  // approval stamp (reviewer's box)
  const ay = ly + 24 + L.length * 15 + 4; c.line(x0, ay, x0 + w, ay, { w: 0.9 }); lab('Approval', ay);
  c.rect(x0 + pad, ay + 18, w - 2 * pad, 1.25 * IN, { w: 0.5, dash: [4, 3] });
  // manufacturer block (Carlisle) above the drawing number
  const my = y0 + h - 1.25 * IN - 0.95 * IN; c.line(x0, my, x0 + w, my, { w: 0.9 });
  lab('Roof system manufacturer', my);
  if (I.mfrImg) { const im = I.mfrImg, ih = 30, iw = Math.min(w - 2 * pad, im.width * ih / im.height); c.page.drawImage(im, { x: x0 + (w - iw) / 2, y: c.H - (my + 15) - iw * im.height / im.width, width: iw, height: iw * im.height / im.width }); }
  else c.text('CARLISLE SYNTEC SYSTEMS', x0 + w / 2, my + 36, 14, { bold: true, align: 'center' });
  c.text('P.O. Box 7000, Carlisle, PA 17013  |  800.479.6832', x0 + w / 2, my + (I.mfrImg ? 55 : 50), 7, { align: 'center', c: [0.3, 0.3, 0.3] });
  c.text('www.carlislesyntec.com', x0 + w / 2, my + (I.mfrImg ? 64 : 60), 7, { align: 'center', c: [0.3, 0.3, 0.3] });
  y = y0 + h - 1.25 * IN; c.line(x0, y, x0 + w, y, { w: 0.9 });
  const cw = w / 2;
  c.line(x0 + cw, y, x0 + cw, y0 + h, { w: 0.6 }); c.line(x0, y + 0.62 * IN, x0 + w, y + 0.62 * IN, { w: 0.6 });
  const cell = (t, v, xx, yy, big) => { c.text(t.toUpperCase(), xx + pad, yy + 11, 6.5, { bold: true, c: [0.25, 0.25, 0.25] }); c.text(v || '', xx + pad, yy + (big ? 35 : 31), big ? 15 : 10, { bold: !!big }); };
  cell('Drawn by', I.drawnBy, x0, y); cell('Date', I.date, x0 + cw, y);
  cell('Drawing no.', I.dwgNo, x0, y + 0.62 * IN, true); cell('Sheet', 'A' + sheetNo, x0 + cw, y + 0.62 * IN, true); c.text(`${sheetNo} OF ${sheets}`, x0 + w - pad, y + 0.62 * IN + 35, 8, { align: 'right', c: [0.3, 0.3, 0.3] });
  return x0;
}

function sheetFrame(c, W, Hh) { c.rect(36, 36, W - 72, Hh - 72, { w: 1.8 }); }

function fmtFtIn(ft) { const tot = Math.round(ft * 12); const f = Math.floor(tot / 12), i = tot - f * 12; return `${f}'-${i}"`; }
function titleMark(c, x, y, title, scale, o = {}) {
  const s = o.size || 20; const w = c.text(title.toUpperCase(), x, y, s, { bold: true });
  c.line(x, y + 5, x + Math.max(w, 120), y + 5, { w: 1.6 });
  if (scale) c.text('SCALE: ' + scale, x, y + 5 + s * 0.75, s * 0.55);
  return w;
}

function drawPlan(c, g, box, opt) {
  // pick the largest standard scale that fits
  const lab = 7 * IN / 12;
  let sc = SCALES.find(([v]) => g.w * v * IN + 0.5 * IN < box.w && g.h * v * IN + 1.1 * IN < box.h) || SCALES[SCALES.length - 1];
  if (opt.scale) sc = SCALES.find(s => s[1] === opt.scale) || sc;
  const k = sc[0] * IN; // sheet points per foot
  const ox = box.x + (box.w - g.w * k) / 2, oy = box.y + (box.h - 0.9 * IN - g.h * k) / 2;
  const P = p => [ox + p[0] * k, oy + p[1] * k];
  if (opt.zoneW > 0) drawZones(c, g, P, opt.zoneW);
  // hips/valleys/crickets
  for (const [a, b] of g.lines) { const A = P(a), B = P(b); c.line(A[0], A[1], B[0], B[1], { w: 0.45, c: [0.45, 0.45, 0.45] }); }
  // items under the outline
  for (const it of g.items || []) drawItem(c, it, P, k);
  // assembly hatch + tag per roof area (when areas use different assemblies)
  const pa = g.polyAsm || [], tags = opt.asmTags ?? pa.some(n => n > 1);
  if (tags && !opt.layoutOnly) g.polys.forEach((q, i) => { const n = pa[i] || 1; if (opt.lays > 1 || pa.some(m => m > 1)) hatchAsm(c, q.map(P), n); const [lx, ly] = P(labelPoint(q)); hexTag(c, lx, ly, n, 12); });
  if (opt.seams) drawSeams(c, g, P, k, opt.seams);
  // roof areas
  for (const q of g.polys) c.poly(q.map(P), { w: 2.6 });
  // drains
  g.drains.forEach((d, i) => {
    const pts = d.pair.length === 2 ? d.pair : [d.at]; pts.forEach(p => { const [x, y] = P(p); c.circle(x, y, Math.max(2.5, 0.75 * k / 2), { w: 0.7, fill: [1, 1, 1] }); });
    if (opt.drainLabels !== false) { const [x, y] = P(d.at); const lx = x - 0.55 * IN, ly = y - 0.6 * IN; c.line(lx + 6, ly + 3, x - 3, y - 3, { w: 0.5 }); c.text(d.scupper ? 'Scupper' : 'Roof Drain', lx, ly, 9, { align: 'center' }); }
  });
  // slope arrows
  for (const a of opt.layoutOnly ? [] : g.arrows) {
    const T = P(a.tail), H = P(a.tip);
    if (a.small) { const L = Math.hypot(H[0] - T[0], H[1] - T[1]) || 1, u = [(H[0] - T[0]) / L, (H[1] - T[1]) / L], len = Math.max(L, 1.8 * k); c.arrow(H[0] - u[0] * len, H[1] - u[1] * len, H[0], H[1], { w: 0.6, head: 4.5 }); }
    else c.arrow(T[0], T[1], H[0], H[1], { w: 1, head: 9 });
  }
  // slope note in each area (at the arrow farthest from drains)
  const slope = opt.slope || '1/4"';
  for (const q of opt.layoutOnly ? [] : g.polys) {
    const big = g.arrows.filter(a => !a.small && inPoly(a.tip, q)); if (!big.length) continue;
    const R = q.map(P); let done = false;
    for (const a of big) { if (done) break; const T = P(a.tail), Hd = P(a.tip), L = Math.hypot(Hd[0] - T[0], Hd[1] - T[1]) || 1, nx = -(Hd[1] - T[1]) / L, ny = (Hd[0] - T[0]) / L;
      for (const sgn of [1, -1]) { const tx = (T[0] + Hd[0]) / 2 + nx * sgn * 0.85 * IN, ty = (T[1] + Hd[1]) / 2 + ny * sgn * 0.85 * IN; const w2 = 42;
        if ([[tx - w2, ty - 10], [tx + w2, ty - 10], [tx - w2, ty + 14], [tx + w2, ty + 14]].every(p => inPoly(p, R))) { c.text(`Slope: ${slope} = 1'`, tx, ty, 10, { align: 'center' }); c.text('(Typical)', tx, ty + 12, 10, { align: 'center' }); done = true; break; } } }
  }
  // section cut
  if (opt.cut && !opt.layoutOnly) {
    const A = P(opt.cut.from), B = P(opt.cut.to), L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1, u = [(B[0] - A[0]) / L, (B[1] - A[1]) / L];
    const A2 = [A[0] - u[0] * 18, A[1] - u[1] * 18], B2 = [B[0] + u[0] * 18, B[1] + u[1] * 18];
    c.line(A2[0], A2[1], B2[0], B2[1], { w: 1.1, dash: [10, 3, 3, 3] });
    for (const E of [A2, B2]) { const ex = E === A2 ? -1 : 1, cx = E[0] + u[0] * 12 * ex, cy = E[1] + u[1] * 12 * ex; c.circle(cx, cy, 11, { w: 1, fill: [1, 1, 1] }); c.line(cx - 11, cy, cx + 11, cy, { w: 0.6 }); c.text('A', cx, cy - 2.5, 8.5, { bold: true, align: 'center' }); c.text(String(opt.cutSheet || 2), cx, cy + 8.5, 7, { align: 'center' }); }
  }
  if (opt.callouts && opt.callouts.length) planCallouts(c, g, P, box, opt.callouts);
  if (opt.zoneW > 0) c.text(`ROOF ZONES: ZONE 2 PERIMETER IS ${opt.zoneW}' WIDE; ZONE 3 CORNERS ARE ${opt.zoneW}'x${opt.zoneW}' (TYP.). SEE ROOF ZONE ATTACHMENT.`, ox + 0.45 * IN, oy + g.h * k + 0.42 * IN, 8, { bold: true });
  // dimensions: overall
  const dimY = oy - 0.35 * IN; const x1 = ox, x2 = ox + g.w * k;
  c.line(x1, dimY, x2, dimY, { w: 0.5 }); [x1, x2].forEach(x => { c.line(x, dimY - 5, x, dimY + 5, { w: 0.5 }); c.line(x - 3, dimY + 3, x + 3, dimY - 3, { w: 0.9 }); });
  c.text(fmtFtIn(g.w), (x1 + x2) / 2, dimY - 4, 9, { align: 'center', bg: true });
  const dimX = ox - 0.35 * IN, y1 = oy, y2 = oy + g.h * k;
  c.line(dimX, y1, dimX, y2, { w: 0.5 }); [y1, y2].forEach(y => { c.line(dimX - 5, y, dimX + 5, y, { w: 0.5 }); c.line(dimX - 3, y + 3, dimX + 3, y - 3, { w: 0.9 }); });
  c.text(fmtFtIn(g.h), dimX - 4, (y1 + y2) / 2, 9, { align: 'center', rot: 90 });
  // title + graphic scale
  const ty = Math.min(box.y + box.h - 0.35 * IN, oy + g.h * k + 0.75 * IN);
  titleMark(c, box.x + box.w * 0.55, ty, opt.title || 'Roof Plan', `${sc[1]} = 1'-0"`, { size: 22 });
  const bx = box.x + box.w * 0.55 + 2.6 * IN, by = ty + 8, step = (sc[0] >= 1 / 8 ? 4 : 8) * k; // 4' or 8' ticks
  for (let i = 0; i < 4; i++) c.rect(bx + i * step, by, step, 5, { w: 0.5, fill: i % 2 ? [1, 1, 1] : [0, 0, 0] });
  [0, 1, 2, 4].forEach(i => c.text(String(i * step / k) + "'", bx + i * step, by + 15, 7, { align: 'center' }));
  // north arrow
  if (opt.north !== false) { const nx = box.x + box.w - 0.6 * IN, ny = box.y + box.h - 0.75 * IN; c.circle(nx, ny, 16, { w: 0.8 }); c.poly([[nx, ny - 20], [nx - 6, ny + 8], [nx, ny + 3], [nx + 6, ny + 8]], { fill: [0, 0, 0], w: 0.4 }); c.text('N', nx, ny - 24, 9, { bold: true, align: 'center' }); c.text('(verify)', nx, ny + 28, 6, { align: 'center' }); }
  return { k, sc, ox, oy };
}
function drawItem(c, it, P, k) {
  const [x, y] = P([it.x, it.y]), w = it.w * k, h = it.h * k;
  if (it.type === 'pad') { c.rect(x, y, w, h, { w: 0.7, fill: [1, 1, 1] }); c.hatch(x, y, w, h, Math.max(2.2, w / 6)); }
  else if (it.type === 'screen') c.rect(x, y, w, h, { w: 2, dash: [9, 5] });
  else if (it.type === 'curb') c.rect(x, y, w, h, { w: 1.2, fill: [1, 1, 1] });
  else if (it.type === 'pipe') c.circle(x, y, Math.max(2, (it.d || 0.5) * k / 2), { w: 0.8, fill: [1, 1, 1] });
  else if (it.type === 'hatch') { c.rect(x, y, w, h, { w: 1, fill: [1, 1, 1] }); c.line(x, y, x + w, y + h / 2, { w: 0.5 }); c.line(x, y + h, x + w, y + h / 2, { w: 0.5 }); }
  else if (it.type === 'note') c.text(it.text || '', x, y, 9);
}

// layer text in shop-drawing style: upper case with board size and attachment, e.g. '1/2" ... COVER BOARD (4'x4' BOARDS)- ADHERED WITH FLEXIBLE FAST ADHESIVE'
function shopText(t, lay) {
  let s = String(t || '');
  const l = (lay.L || []).find(x => x.t === t);
  if (l && l.k === 'board' && l.att) {
    const a = cleanTM(l.att); s = s.replace(/\s*\(4x8 boards\)/i, '') + (/4'\s*x\s*4'/i.test(a) ? " (4'x4' BOARDS)" : /4'\s*x\s*8'/i.test(a) ? " (4'x8' BOARDS)" : '');
    const m = a.match(/(mechanically fastened|loose laid|adhered with\s+[^,;]*?)(?:\s+at\s+\d|,|;|\.|$)/i); if (m) s += '- ' + m[1].replace(/mechanically/i, 'mech.');
  }
  if (l && l.k === 'membrane' && lay.memText) { const m = lay.memText.match(/(adhered|mechanically (?:fastened|attached)|induction welded|ballasted)(?:\s+with\s+([^,;.]*?))?(?:\s+at\s+\d|,|;|\.|$)/i); if (m) s += '- ' + (m[1] + (m[2] && !(lay.L || []).some(x => x.k === 'adhesive') ? ' with ' + m[2] : '')).replace(/mechanically/i, 'mech.'); }
  return s.replace(/\s+-\s+/g, '- ').toUpperCase().replace(/(\d')X(\d')/g, '$1x$2');
}
// stepped roof assembly section (NTS) with callouts
function drawAssembly(c, lay, box, ao = {}) {
  const L = lay.L.filter(l => l.k !== 'fastener' && l.k !== 'adhesive');
  const fas = lay.L.find(l => l.k === 'fastener');
  const iMem = lay.L.findIndex(l => l.k === 'membrane'), iBoard = lay.L.findIndex(l => l.k === 'board');
  const adh = lay.L.find((l, i) => l.k === 'adhesive' && i === iMem + 1);
  const bAdh = iBoard >= 0 && lay.L[iBoard + 1] && lay.L[iBoard + 1].k === 'adhesive' ? lay.L[iBoard + 1] : null;
  const visH = l => ({ membrane: 9, board: 16, insul: 40, taper: 34, vb: 6, deck: 30 }[l.k] || 14);
  const order = [...L].reverse(); // bottom up
  const x0 = box.x, wTot = box.w * (box.w < 12 * IN ? 0.36 : 0.52), yBase = box.y + box.h - 0.55 * IN, n = order.length;
  const step = n > 1 ? wTot * 0.55 / (n - 1) : 0;
  let y = yBase; const rows = [];
  order.forEach((l, i) => {
    const h = visH(l), xr = x0 + wTot - i * step, top = y - h;
    if (l.k === 'deck' && !l.concrete && !l.wood) {
      const fl = 26; let pts = []; for (let x = x0; x < xr; x += fl) pts.push([x, top], [Math.min(xr, x + fl * 0.4), top], [Math.min(xr, x + fl * 0.55), y], [Math.min(xr, x + fl * 0.88), y], [Math.min(xr, x + fl), top]);
      c.poly(pts, { open: true, w: 1 });
    } else if (l.k === 'deck') { c.rect(x0, top, xr - x0, h, { w: 1 }); for (let j = 0; j < (xr - x0) / 6; j++) c.circle(x0 + 3 + (j * 37 % (xr - x0 - 6)), top + 4 + (j * 13 % (h - 7)), 0.6, { fill: [0, 0, 0], noStroke: true }); }
    else if (l.k === 'vb') c.rect(x0, top, xr - x0, h, { w: 0.6, fill: [0.15, 0.15, 0.15] });
    else if (l.k === 'insul') { c.rect(x0, top, xr - x0, h, { w: 0.9 }); for (let x = x0 + 14; x < xr - 4; x += 12) c.line(x, top + 3, x, y - 3, { w: 0.35 }); }
    else if (l.k === 'taper') { c.poly([[x0, y], [xr, y], [xr, top], [x0, top + h * 0.6]], { w: 0.9 }); for (let x = x0 + 14; x < xr - 4; x += 12) { const t = top + h * 0.6 * (1 - (x - x0) / (xr - x0)); c.line(x, t + 3, x, y - 3, { w: 0.35 }); } }
    else if (l.k === 'board') { c.rect(x0, top, xr - x0, h, { w: 0.9 }); c.hatch(x0, top, xr - x0, h, 4, { w: 0.25 }); }
    else if (l.k === 'membrane') { c.rect(x0, top, xr - x0, h, { w: 0.9, fill: lay.mem.fam === 'EPDM' ? [0.12, 0.12, 0.12] : [0.93, 0.93, 0.93] }); }
    rows.push({ l, xr, top, bot: y, ax: xr - step * 0.45, ay: top + h / 2 });
    y = top - (l.k === 'board' && adh ? 4 : 0) - ((l.k === 'insul' || l.k === 'taper') && bAdh && order[i + 1] && order[i + 1].k === 'board' ? 4 : 0);
  });
  const bRow = rows.find(r => r.l.k === 'board'), mRow = rows.find(r => r.l.k === 'membrane');
  if (adh && bRow && mRow) for (let x = x0 + 8; x < bRow.xr - 4; x += 14) c.circle(x, bRow.top - 2, 2, { fill: [0.55, 0.55, 0.55], w: 0.3 });
  const insRows = rows.filter(r => r.l.k === 'insul' || r.l.k === 'taper');
  const topIns = insRows.length ? insRows.reduce((a, b) => a.top < b.top ? a : b) : null;
  if (bAdh && bRow) for (let x = x0 + 10; x < bRow.xr - 6; x += 22) c.circle(x, bRow.bot + 2, 2, { fill: [0.55, 0.55, 0.55], w: 0.3 });
  let fx = 0, fy = 0;
  const fRow = lay.fastPer === '4x8' ? topIns : bRow;
  if (fas && fRow) { const bottom = insRows.length ? Math.max(...insRows.map(r => r.bot)) + 8 : fRow.bot; const xs = [x0 + (fRow.xr - x0) * 0.35, fRow.xr - step * 0.6]; xs.forEach(x => { c.line(x, fRow.top - 1, x, bottom, { w: 1.1 }); c.rect(x - 7, fRow.top - 2.5, 14, 2, { fill: [0, 0, 0], w: 0.3 }); }); fx = xs[1]; fy = fRow.top - 1.5; }
  // callouts, top layer first; anchors move right as layers go down so leaders never cross
  const call = [];
  for (const r of [...rows].reverse()) {
    call.push({ t: r.l.t, x: r.ax, y: r.ay });
    if (r.l.k === 'membrane' && adh) call.push({ t: adh.t, x: (bRow ? bRow.xr - step * 0.25 : r.ax), y: bRow ? bRow.top - 2 : r.ay });
    if (r.l.k === 'board' && bAdh) call.push({ t: bAdh.t, x: r.xr - step * 0.2, y: r.bot + 2 });
    if (r.l.k === 'board' && fas) call.push({ t: fas.t, x: fx, y: fy });
  }
  if (fas && !bRow && fRow) call.splice(1, 0, { t: fas.t, x: fx, y: fy });
  const tx = x0 + wTot + 0.9 * IN, top0 = Math.max(box.y + 0.15 * IN, y - 0.5 * IN), gap = Math.min(17, (yBase - top0 - 10) / Math.max(1, call.length));
  const availW = box.x + box.w - tx - 4, up = t => shopText(t, lay);
  const fs = Math.max(5, Math.min(8.5, ...call.map(cl => 8.5 * availW / Math.max(1, c.width(up(cl.t), 8.5)))));
  call.forEach((cl, i) => { const ty = top0 + i * gap + 6; c.line(cl.x, cl.y, tx - 36, ty - 3, { w: 0.45 }); c.line(tx - 36, ty - 3, tx - 4, ty - 3, { w: 0.45 }); c.circle(cl.x, cl.y, 1.4, { fill: [1, 1, 1], w: 0.6 }); c.text(up(cl.t), tx, ty, fs); });
  // * attachment notes under the callouts, as on distributor shop drawings
  let ny = top0 + call.length * gap + 10;
  for (const n of ao.notes || []) { if (ny > yBase - 4) break; ny = c.wrap(n, tx, ny, Math.min(fs, 7.5), availW, { bold: true }) + 3; }
  titleMark(c, x0 + wTot * 0.15, box.y + box.h - 0.05 * IN - (ao.sub ? 12 : 0), ao.title || 'Roof Assembly', 'N.T.S.', { size: ao.size || 18 });
  if (ao.tag) { const sx = x0 + wTot * 0.15 - 0.95 * IN, sy = box.y + box.h - 0.05 * IN - 34; c.rect(sx, sy, 0.5 * IN, 0.5 * IN, { w: 0.8, fill: [1, 1, 1] }); if (ao.hatch) hatchAsm(c, [[sx, sy], [sx + 36, sy], [sx + 36, sy + 36], [sx, sy + 36]], ao.tag); hexTag(c, sx + 18, sy + 52, ao.tag, 10); }
  if (ao.sub) c.text(ao.sub, x0 + wTot * 0.15, box.y + box.h - 0.05 * IN + 17, 8, { bold: true });
}

// tapered cross-section: drain → high edge, horizontal to scale, vertical exaggerated
function drawTaperSection(c, lay, cut, opt, box) {
  const slope = opt.slopeIn || 0.25, t0 = opt.minTaper ?? 0.5, len = cut ? cut.len : 24;
  const base = lay.L.filter(l => l.k === 'insul').reduce((s, l) => s + l.th, 0);
  const board = (lay.L.find(l => l.k === 'board') || { th: 0 }).th;
  const hs = SCALES.find(([v]) => len * v * IN < box.w - 2.6 * IN) || SCALES[SCALES.length - 1];
  const kx = hs[0] * IN; const labH = 12 * 12 + 0.5 * IN; const vs = [[3, '3"'], [2, '2"'], [1.5, '1-1/2"'], [1, '1"']].find(([v]) => (base + t0 + slope * len + board + 3.5) * v * IN / 12 < box.h - 1.2 * IN - labH) || [1, '1"'];
  const ky = vs[0] * IN / 12; // sheet pt per inch of thickness
  const x0 = box.x + 0.9 * IN, xD = x0, xE = x0 + len * kx, yDeck = box.y + box.h - 1.15 * IN;
  const Y = inch => yDeck - inch * ky;
  // deck
  const deckL = lay.L.find(l => l.k === 'deck');
  if (deckL && deckL.steel) { const fl = 0.5 * kx; for (let x = xD - 30; x < xE + 6; x += fl * 2) c.poly([[x, Y(0)], [x + fl * 0.7, Y(0)], [x + fl, Y(-1.5)], [x + fl * 1.7, Y(-1.5)], [x + fl * 2, Y(0)]], { open: true, w: 0.9 }); }
  else c.rect(xD - 30, Y(0), xE - xD + 60, 4 * ky, { w: 0.9 });
  let cur = 0.06;
  if (lay.L.find(l => l.k === 'vb')) { c.rect(xD - 30, Y(cur), xE - xD + 60, cur * ky + 1, { fill: [0.15, 0.15, 0.15], noStroke: true }); cur += 0.0; }
  // flat insulation layers
  for (const l of lay.L.filter(l => l.k === 'insul')) { c.rect(xD - 30, Y(cur + l.th), xE - xD + 30, l.th * ky, { w: 0.8 }); for (let x = xD - 30 + 4 * 12 * kx / 12; x < xE; x += 4 * kx) c.line(x, Y(cur + l.th), x, Y(cur), { w: 0.3 }); cur += l.th; }
  // tapered panels, 4' wide
  const tBot = cur, rise = slope * len;
  const top = x => Y(tBot + t0 + slope * (x - xD) / kx);
  c.poly([[xD - 30, Y(tBot)], [xE, Y(tBot)], [xE, top(xE)], [xD, top(xD)], [xD - 30, top(xD)]], { w: 0.9 });
  for (let f = 4; f < len; f += 4) { const x = xD + f * kx; c.line(x, Y(tBot), x, top(x), { w: 0.35 }); }
  for (let f = 0; f <= len + 0.01; f += 4) { const x = xD + Math.min(f, len) * kx; const th = t0 + slope * Math.min(f, len); c.text((Math.round(th * 8) / 8).toString().replace(/\.125$/, ' 1/8').replace(/\.25$/, ' 1/4').replace(/\.375$/, ' 3/8').replace(/\.5$/, ' 1/2').replace(/\.625$/, ' 5/8').replace(/\.75$/, ' 3/4').replace(/\.875$/, ' 7/8').replace(/^0 /, '') + '"', x, Y(tBot) - (top(x) - Y(tBot)) * -0.5 + 3, 7, { align: 'center', c: [0.25, 0.25, 0.25] }); }
  // cover board + membrane follow the slope
  const ob = 0.0; const tb = x => top(x) - board * ky;
  if (board) { c.poly([[xD - 30, top(xD)], [xD, top(xD)], [xE, top(xE)], [xE, tb(xE)], [xD, tb(xD)], [xD - 30, tb(xD)]], { w: 0.8 }); }
  const mY = x => tb(x) - 2.2;
  c.poly([[xD - 30, mY(xD)], [xD, mY(xD)], [xE + 1, mY(xE)]], { open: true, w: 2.4, c: lay.mem.fam === 'EPDM' ? [0, 0, 0] : [0.35, 0.35, 0.35] });
  // drain at the low end
  const dw = 0.9 * kx, dx = xD - 30;
  c.rect(dx - dw / 2 + 15, Y(0) - 2, dw, mY(xD) - Y(0) + 2 + 4 * ky * 0 + (Y(0) - mY(xD)), { w: 0 , noStroke: true});
  c.line(dx + 15 - dw / 2, mY(xD) - 3, dx + 15 + dw / 2, mY(xD) - 3, { w: 3 });
  c.rect(dx + 15 - dw * 0.3, mY(xD) - 3, dw * 0.6, Y(-1.5) + 30 - mY(xD) + 3, { w: 0.9 });
  c.poly([[dx + 15 - dw * 0.25, mY(xD) - 3], [dx + 15, mY(xD) - 14], [dx + 15 + dw * 0.25, mY(xD) - 3]], { w: 0.8, fill: [1, 1, 1] });
  // high end: wood nailer + edge metal
  const edgeTop = mY(xE);
  c.rect(xE, edgeTop + 2.2, 0.6 * kx + 6, Y(0) - edgeTop - 2.2, { w: 0.8 }); c.line(xE, edgeTop + 2.2, xE + 0.6 * kx + 6, Y(0), { w: 0.3 }); c.line(xE, Y(0), xE + 0.6 * kx + 6, edgeTop + 2.2, { w: 0.3 });
  const fx = xE + 0.6 * kx + 6; c.poly([[xE - 6, edgeTop - 1], [fx + 4, edgeTop - 1], [fx + 4, edgeTop + 40], [fx, edgeTop + 44]], { open: true, w: 1.6 });
  c.line(xE + 1, mY(xE), fx + 4, edgeTop - 1, { w: 2.4 });
  // labels
  const lab = (t, ax, ay, lx, ly, al) => { c.line(ax, ay, lx, ly, { w: 0.45 }); c.circle(ax, ay, 1.3, { fill: [0, 0, 0], noStroke: true }); c.text(t, lx + (al === 'right' ? -3 : 3), ly + 3, 8, { align: al }); };
  const mem = lay.L.find(l => l.k === 'membrane'), adh = lay.L.find(l => l.k === 'adhesive'), cb = lay.L.find(l => l.k === 'board'), fas = lay.L.find(l => l.k === 'fastener');
  const iB = lay.L.indexOf(cb), bAdh = cb && lay.L[iB + 1] && lay.L[iB + 1].k === 'adhesive' && lay.L[iB + 1] !== adh ? lay.L[iB + 1] : null;
  const midx = xD + len * kx * 0.30, lx = xD + len * kx * 0.62, ly0 = box.y + 0.3 * IN;
  const callouts = [mem && [mem.t, midx, mY(midx)], adh && [adh.t, midx + 20, mY(midx + 20) + 2], cb && [cb.t + (fas && lay.fastPer !== '4x8' ? ` - ${fas.t.replace(/^Carlisle\s*/, '')}` : ''), midx + 0.06 * len * kx, tb(midx + 0.06 * len * kx) + board * ky / 2], bAdh && [bAdh.t, midx + 0.09 * len * kx, top(midx + 0.09 * len * kx) - 1], fas && lay.fastPer === '4x8' && [fas.t + ' through tapered and flat insulation', midx + 0.105 * len * kx, top(midx + 0.105 * len * kx) + 4], [`Carlisle tapered insulation, ${opt.slopeTxt || '1/4"'} per foot (${t0}" min.), 4' panels`, midx + 0.12 * len * kx, (top(midx + 0.12 * len * kx) + Y(tBot)) / 2], ...lay.L.filter(l => l.k === 'insul').map((l, i, a) => [l.t, midx + (0.18 + i * 0.06) * len * kx, Y(a.slice(0, a.length - i).reduce((s, q) => s + q.th, 0)) + l.th * ky / 2 + 0]), lay.L.find(l => l.k === 'vb') && [lay.L.find(l => l.k === 'vb').t, midx + 0.31 * len * kx, Y(0.03)], deckL && [deckL.t, midx + 0.36 * len * kx, Y(-0.7)]].filter(Boolean);
  callouts.forEach((cl, i) => lab(cl[0], cl[1], cl[2], lx, ly0 + i * 13, 'left'));
  lab(cut && cut.scupper ? 'Scupper at roof edge (see scupper detail)' : 'Roof drain with clamping ring (verify sump per detail)', dx + 15, mY(xD) - 6, xD - 0.3 * IN, Y(-1.5) + 26, 'left');
  lab(/SecurEdge/i.test(lay.edge || '') ? 'Carlisle SecurEdge edge metal over wood nailers' : 'Edge metal over wood nailers (see edge detail)', fx + 4, edgeTop + 18, Math.min(fx + 0.4 * IN, box.x + box.w - 2.6 * IN), Y(-1.5) + 26, 'left');
  // dims
  const dy = Y(-1.5) + 16; c.line(xD, dy, xE, dy, { w: 0.5 }); [xD, xE].forEach(x => { c.line(x, dy - 4, x, dy + 4, { w: 0.5 }); c.line(x - 3, dy + 3, x + 3, dy - 3, { w: 0.9 }); });
  c.text(fmtFtIn(len) + (cut && cut.scupper ? ' (scupper to high point)' : ' (drain to high point)'), (xD + xE) / 2, dy - 3, 8, { align: 'center' });
  c.text(`Total tapered rise ${Math.round(rise * 100) / 100}" over ${fmtFtIn(len)}`, (xD + xE) / 2, dy + 11, 7.5, { align: 'center', c: [0.3, 0.3, 0.3] });
  titleMark(c, box.x + 0.1 * IN, box.y + box.h - 0.2 * IN, 'A  Tapered Section', `${hs[1]} = 1'-0" horizontal, ${vs[1]} = 1'-0" vertical (vertical exaggerated)`, { size: 16 });
}

// roof section where the deck itself slopes (no tapered field insulation): every layer runs parallel to the deck
function drawSlopedSection(c, lay, cut, opt, box) {
  const slope = opt.slopeIn || 0.25, len = cut ? cut.len : 24, rise = slope * len;
  const Ls = lay.L.filter(l => ['membrane', 'board', 'insul', 'vb', 'deck'].includes(l.k)).reverse(); // bottom up
  const th = l => l.k === 'deck' ? 1.5 : l.k === 'membrane' ? 0.35 : l.k === 'vb' ? 0.15 : Math.max(0.5, l.th);
  const stack = Ls.reduce((a, l) => a + th(l), 0);
  const hs = SCALES.find(([v]) => len * v * IN < box.w - 3 * IN) || SCALES[SCALES.length - 1];
  const kx = hs[0] * IN, labH = 1.9 * IN;
  const vs = [[3, '3"'], [2, '2"'], [1.5, '1-1/2"'], [1, '1"'], [0.75, '3/4"'], [0.5, '1/2"']].find(([v]) => (rise + stack + 2) * v * IN / 12 < box.h - 0.9 * IN - labH) || [0.5, '1/2"'];
  const ky = vs[0] * IN / 12, xD = box.x + 0.9 * IN, xE = xD + len * kx, yBase = box.y + box.h - 0.95 * IN;
  const Y = (inch, x) => yBase - (inch + slope * (x - xD) / kx) * ky;
  let cur = 0; const rows = [];
  for (const l of Ls) {
    const a = cur, b = cur + th(l), pts = [[xD - 24, Y(a, xD)], [xE, Y(a, xE)], [xE, Y(b, xE)], [xD - 24, Y(b, xD)]];
    if (l.k === 'membrane') c.poly(pts, { w: 0.6, fill: lay.mem.fam === 'EPDM' ? [0.1, 0.1, 0.1] : [0.9, 0.9, 0.9] });
    else if (l.k === 'vb') c.poly(pts, { w: 0.4, fill: [0.2, 0.2, 0.2] });
    else { c.poly(pts, { w: 0.8 }); if (l.k === 'insul') for (let f = 4; f < len; f += 4) { const x = xD + f * kx; c.line(x, Y(a, x), x, Y(b, x), { w: 0.3 }); } if (l.k === 'deck') for (let f = 1; f < len; f += 2) { const x = xD + f * kx; c.circle(x, (Y(a, x) + Y(b, x)) / 2, 0.7, { fill: [0, 0, 0], noStroke: true }); } }
    rows.push({ l, a, b }); cur = b;
  }
  const memTop = x => Y(cur, x);
  // low end: scupper / drain; high end: nailer + edge metal
  c.rect(xD - 30, memTop(xD) - 2, 8, Y(0, xD) - memTop(xD) + 2 + 1.5 * ky, { w: 1.2 });
  const eT = memTop(xE); c.rect(xE, eT + 1, 0.5 * kx + 6, Y(0, xE) - eT - 1, { w: 0.8 }); c.line(xE, eT + 1, xE + 0.5 * kx + 6, Y(0, xE), { w: 0.3 });
  const fx = xE + 0.5 * kx + 6; c.poly([[xE - 6, eT - 1], [fx + 4, eT - 1], [fx + 4, eT + 34], [fx, eT + 38]], { open: true, w: 1.6 });
  // labels
  const lab = (t, ax, ay, lx, ly) => { c.line(ax, ay, lx, ly, { w: 0.45 }); c.circle(ax, ay, 1.3, { fill: [0, 0, 0], noStroke: true }); c.text(t, lx + 3, ly + 3, 8); };
  const lx = xD + len * kx * 0.55, ly0 = box.y + 0.3 * IN; const adh = lay.L.find(l => l.k === 'adhesive'), fas = lay.L.find(l => l.k === 'fastener');
  const list = [...rows].reverse().map((r, i) => { const x = xD + len * kx * (0.12 + i * 0.05); return [r.l.t, x, (Y(r.a, x) + Y(r.b, x)) / 2]; });
  if (adh) list.splice(1, 0, [adh.t, xD + len * kx * 0.1, Y(rows[rows.length - 1].a, xD + len * kx * 0.1)]);
  const ads = lay.L.filter(l => l.k === 'adhesive'); if (ads[1]) { const bi = list.findIndex(x => /board/i.test(x[0])); const br = rows.find(r => r.l.k === 'board'); if (bi >= 0 && br) list.splice(bi + 1, 0, [ads[1].t, xD + len * kx * 0.16, Y(br.a, xD + len * kx * 0.16)]); }
  if (fas) list.splice(3, 0, [fas.t, xD + len * kx * 0.2, Y(rows.find(r => r.l.k === 'insul') ? rows.filter(r => r.l.k === 'insul').pop().b : cur, xD + len * kx * 0.2)]);
  list.forEach((cl, i) => lab(cl[0], cl[1], cl[2], lx, ly0 + i * 13));
  lab(cut && cut.scupper ? 'Scupper at roof edge (see scupper detail)' : 'Roof drain (see drain detail)', xD - 26, memTop(xD) + 4, xD - 0.3 * IN, yBase + 22);
  lab(/SecurEdge/i.test(lay.edge || '') ? 'Carlisle SecurEdge edge metal over wood nailers' : 'Edge metal / flashing over wood nailers (see details)', fx + 4, eT + 18, Math.min(fx + 0.3 * IN, box.x + box.w - 2.8 * IN), yBase + 22);
  const dy = yBase + 10; c.line(xD, dy, xE, dy, { w: 0.5 }); [xD, xE].forEach(x => { c.line(x, dy - 4, x, dy + 4, { w: 0.5 }); c.line(x - 3, dy + 3, x + 3, dy - 3, { w: 0.9 }); });
  c.text(`${fmtFtIn(len)} - deck slopes ${opt.slopeTxt || '1/4"'} per foot (rise ${Math.round(rise * 10) / 10}")`, (xD + xE) / 2, dy - 3, 8, { align: 'center' });
  if (opt.crickets) c.text('Tapered crickets per the tapered layout (not shown in this section)', (xD + xE) / 2, dy + 11, 7.5, { align: 'center', c: [0.3, 0.3, 0.3] });
  titleMark(c, box.x + 0.1 * IN, box.y + box.h - 0.2 * IN, 'A  Roof Section', `${hs[1]} = 1'-0" horizontal, ${vs[1]} = 1'-0" vertical (vertical exaggerated)`, { size: 16 });
}
function drawSection(c, lay, cut, opt, box) { return (opt.deckSlope ? drawSlopedSection : drawTaperSection)(c, lay, cut, opt, box); }

function drawBoard(c, n, box) {
  const fit = Math.min((box.w - 1.4 * IN) / 96, (box.h - 1.5 * IN) / 48), x0 = box.x + (box.w - 96 * fit) / 2, y0 = box.y + 0.55 * IN;
  c.rect(x0, y0, 96 * fit, 48 * fit, { w: 1 });
  const grid = { 4: [2, 2], 5: [2, 3], 6: [2, 3], 8: [2, 4], 10: [2, 5], 12: [3, 4], 16: [4, 4], 20: [4, 5], 24: [4, 6], 32: [4, 8] }[n] || [Math.min(4, Math.ceil(Math.sqrt(n / 2))), Math.ceil(n / Math.min(4, Math.ceil(Math.sqrt(n / 2))))];
  const [r, cc] = grid; const xs = [], ys = [];
  for (let j = 0; j < r; j++) ys.push(r === 1 ? 24 : 6 + j * 36 / (r - 1));
  for (let i = 0; i < cc; i++) xs.push(cc === 1 ? 48 : 6 + i * 84 / (cc - 1));
  let k = 0; ys.forEach((yy, j) => xs.forEach((xx, i) => { if (k++ < n) { const sx = x0 + (xx + (n === 5 && j === 0 && i === 2 ? 0 : 0)) * fit, sy = y0 + yy * fit; c.circle(sx, sy, 3.2, { w: 0.8 }); c.circle(sx, sy, 0.9, { fill: [0, 0, 0], noStroke: true }); } }));
  const dim = (a, b, y, t) => { c.line(x0 + a * fit, y, x0 + b * fit, y, { w: 0.4 }); [a, b].forEach(v => c.line(x0 + v * fit - 2.5, y + 2.5, x0 + v * fit + 2.5, y - 2.5, { w: 0.8 })); c.text(t, x0 + (a + b) / 2 * fit, y - 3, 7, { align: 'center' }); };
  dim(0, xs[0], y0 - 10, '6"'); if (xs.length > 1) dim(xs[0], xs[1], y0 - 10, Math.round(xs[1] - xs[0]) + '"');
  const vd = (a, b, t) => { const x = x0 + 96 * fit + 12; c.line(x, y0 + a * fit, x, y0 + b * fit, { w: 0.4 }); c.text(t, x + 5, y0 + (a + b) / 2 * fit + 3, 7); };
  vd(0, ys[0], '6"'); if (ys.length > 1) vd(ys[0], ys[1], Math.round(ys[1] - ys[0]) + '"');
  c.text(`4' x 8' BOARDS (${n} FASTENERS PER 4' x 8' BOARD)`, x0 + 48 * fit, y0 + 48 * fit + 20, 9, { align: 'center', bold: true });
  c.text('Pattern is schematic. Follow Carlisle detail A-27A / MF-27 for exact spacing.', x0 + 48 * fit, y0 + 48 * fit + 32, 7, { align: 'center', c: [0.3, 0.3, 0.3] });
  titleMark(c, box.x + 0.1 * IN, box.y + box.h - 0.15 * IN, 'Board Attachment', 'N.T.S.', { size: 15 });
}
function drawBeads(c, sp, box, txt) {
  const fit = Math.min((box.w - 2.2 * IN) / 48, (box.h - 1.4 * IN) / 48), x0 = box.x + 1.45 * IN, y0 = box.y + 0.45 * IN;
  c.rect(x0, y0, 48 * fit, 48 * fit, { w: 0.9, dash: [6, 3] });
  if (sp) {
    let dir = 1; const pts = []; for (let y = sp / 2; y < 48; y += sp) { const a = dir > 0 ? [2, 46] : [46, 2]; pts.push([x0 + a[0] * fit, y0 + y * fit], [x0 + a[1] * fit, y0 + y * fit]); dir = -dir; }
    for (let i = 0; i + 1 < pts.length; i++) c.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], { w: 2.2, c: [0.15, 0.15, 0.15] });
    for (let y = 0; y < 48 - sp / 2; y += sp) { const yy = y0 + (y + sp / 2) * fit; c.line(x0 - 14, yy, x0 - 4, yy, { w: 0.4 }); if (y + sp < 48) c.text(sp + '"', x0 - 18, yy + sp * fit / 2 + 3, 7, { align: 'right' }); }
    const bx = box.x + 0.15 * IN; c.rect(bx, y0 + 18 * fit, 0.95 * IN, 0.55 * IN, { w: 1.2 }); c.text(sp + '"', bx + 0.475 * IN, y0 + 18 * fit + 18, 13, { align: 'center', bold: true }); c.text('BEAD SPACING', bx + 0.475 * IN, y0 + 18 * fit + 32, 7, { align: 'center' });
  } else c.wrap(txt || 'Adhesive per Carlisle installation instructions.', x0 + 10, y0 + 20, 9, 48 * fit - 20);
  c.text("4'", x0 + 48 * fit + 10, y0 + 24 * fit, 9);
  titleMark(c, box.x + 0.1 * IN, box.y + box.h - 0.15 * IN, 'Membrane Adhesive', 'N.T.S.', { size: 15 });
}


/* ---------- 7. roof zones, shop notes, detail callouts (learned from distributor shop drawings) ---------- */
const ZN = ['field', 'perim', 'corner'];
const ZONE_FILL = { field: [1, 1, 1], perim: [0.86, 0.86, 0.86], corner: [0.68, 0.68, 0.68] };
const ZONE_NAME = { field: 'Zone 1 - field', perim: 'Zone 2 - perimeter', corner: 'Zone 3 - corners' };
// one letter line -> fasteners per board or bead spacing in each zone
function zoneParse(v) {
  const s = cleanTM(v).replace(/[”″“]/g, '"').replace(/[’‘]/g, "'");
  const kind = /bead/i.test(s) && /on center|o\.\s?c/i.test(s) ? 'bead' : /fastener/i.test(s) && /mechanically|fastened|attached/i.test(s) ? 'fast' : '';
  if (!kind) return null;
  const nums = [], re = /(\d+(?:\.\d+)?)/g; let m;
  while ((m = re.exec(s))) {
    const before = s.slice(Math.max(0, m.index - 1), m.index), after = s.slice(re.lastIndex, re.lastIndex + 40);
    if (/[x'.\/\d-]/i.test(before) || /^\s*(?:'|x\b|x\d|\/|-?\s*psi|-?\s*mil\b|\s*layers?)/i.test(after)) continue;
    if (kind === 'fast') { if (/^\s*(?:"|-?inch)/i.test(after) || !/^\s*(?:carlisle|[a-z\-™ ]*fasteners?|per\b|in\b|at\b)/i.test(after)) continue; }
    else if (!/^\s*(?:"|-?inch(?:es)?)\s*(?:on center|o\.\s?c)/i.test(after)) continue;
    nums.push({ n: +m[1], i: m.index });
  }
  if (!nums.length) return null;
  const out = { field: 0, perim: 0, corner: 0 };
  nums.forEach((x, k) => {
    const sc = s.slice(x.i, k + 1 < nums.length ? nums[k + 1].i : s.length).toLowerCase();
    const all = /all (?:roof )?zones|throughout|field,? perimeter,? and corners?/.test(sc);
    const f = /field/.test(sc), p = /perimeter/.test(sc), c = /corner/.test(sc);
    if (all || (!f && !p && !c)) { ZN.forEach(z => { if (all || !out[z]) out[z] = x.n; }); return; }
    if (f) out.field = x.n; if (p) out.perim = x.n; if (c) out.corner = x.n;
  });
  if (!out.field) out.field = out.perim || out.corner; if (!out.perim) out.perim = out.field; if (!out.corner) out.corner = out.perim;
  return Object.assign({ kind }, out);
}
function prodName(label, v) {
  if (/^membrane/i.test(label)) return 'membrane';
  let n = cleanTM(v).split(/:|\[|\(|\s+(?:mechanically|adhered|loose|attached|fully|installed|set)\b/i)[0];
  n = n.replace(/^(?:two|three|\d)\s+layers?\s+of\s+/i, '').replace(/^[\d.\/\s"”-]+(?:thick)?\s*/i, '').replace(/\b\d+-?\s*PSI\b\s*/i, '').replace(/polyisocyanurate/i, 'polyiso').trim();
  return n || label;
}
function zonesOf(lay, raw, perimW) {
  const rows = []; let w = 0;
  for (const f of (lay && lay.fields) || []) {
    if (!/^(membrane|cover|insulation|recover|base|substrate board|thermal)/i.test(f.label)) continue;
    const v = cleanTM(f.value).replace(/[’‘]/g, "'");
    const wm = v.match(/(\d+(?:\.\d+)?)\s*(?:'|ft\.?|foot|feet)\s*(?:wide\s*)?perimeter/i); if (wm) w = Math.max(w, +wm[1]);
    const z = zoneParse(v); if (!z) continue;
    const fm = v.match(/(?:Carlisle\s+)?([A-Za-z\-™ ]*?fasteners?)\s+and\s+([\d.\/"” ]*[^,.;]*?plates?)/i);
    const am = v.match(/(?:adhered|set|attached)\s+(?:with|in|using)\s+([^,;]*?)\s+(?:at|in)\s+\d/i);
    rows.push(Object.assign(z, { label: f.label, prod: prodName(f.label, v), board: /4'\s*x\s*4'/i.test(v) ? "4'x4'" : "4'x8'", fast: fm ? `Carlisle ${fm[1].trim().replace(/^Carlisle\s*/i, '').trim()} and ${fm[2].trim()}` : 'Carlisle fasteners and plates', adh: am ? am[1].trim() : 'Flexible FAST Adhesive' }));
  }
  const differs = rows.some(r => r.field !== r.perim || r.perim !== r.corner);
  const width = +perimW || w || (differs ? 8 : 0);
  const R = String(raw || '').replace(/\s+/g, ' ');
  const up = R.match(/(\d+(?:\.\d+)?)\s*-?\s*PSF\s+uplift/i) || R.match(/allowance of\s+(\d+(?:\.\d+)?)\s*-?\s*PSF/i);
  const pr = R.match(/Zone 1\s*\[?Field\]?\s*=\s*[^;]+;[^;]+;\s*Zone 3[^=]*=\s*-?[\d.]+\s*PSF/i);
  return { rows, differs, perimW: width, perimFromLetter: !!w && !perimW, uplift: up ? up[1] : '', pressures: pr ? pr[0] : '' };
}
function deckWord(lay) { const d = (lay.L || []).find(l => l.k === 'deck'); return !d ? '' : d.steel ? 'steel ' : d.concrete ? (/gypsum/i.test(d.t) ? 'gypsum ' : 'concrete ') : d.wood ? 'wood ' : ''; }
// "*MECH. FASTEN THE ..." style notes, like the attachment notes on distributor shop drawings
function shopNotes(lay, Z) {
  const out = [], W = Z.perimW, dk = deckWord(lay);
  for (const r of Z.rows) {
    const P = r.prod.toUpperCase(), same = r.field === r.perim && r.perim === r.corner, cornerSame = r.corner === r.perim;
    if (r.kind === 'fast') {
      const z = same ? `${r.field} PER ${r.board} BOARD IN ALL ROOF ZONES`
        : `${r.field} PER ${r.board} BOARD IN THE FIELD, ${r.perim} PER BOARD IN ${cornerSame ? `A ${W}' WIDE PERIMETER/CORNER ZONE` : `THE ${W}' WIDE PERIMETER, & ${r.corner} PER BOARD IN THE ${W}'x${W}' CORNERS`}`;
      out.push(`*MECH. FASTEN THE ${P} TO THE ${dk.toUpperCase()}ROOF DECK WITH ${r.fast.toUpperCase()} AT ${z}`);
    } else {
      const z = same ? `${r.field}" O.C. IN ALL ROOF ZONES` : `${r.field}" O.C. IN THE FIELD & ${r.perim}" O.C. IN ${cornerSame ? `A ${W}' WIDE PERIMETER/CORNER ZONE` : `THE ${W}' WIDE PERIMETER & ${r.corner}" O.C. IN THE CORNERS`}`;
      out.push(`*ADHERE THE ${P} WITH ${r.adh.toUpperCase()} BEADS SPACED AT ${z}`);
    }
  }
  if (Z.uplift) out.push(`*ASSEMBLY TESTED PER ANSI/FM 4474 FOR A ${Z.uplift} PSF UPLIFT RATING`);
  if (Z.pressures) out.push('*DESIGN PRESSURES: ' + Z.pressures.toUpperCase());
  return out;
}
// perimeter band and corner squares of a roof area (feet)
function zoneGeom(poly, w) {
  const n = poly.length, s = Math.sign(area(poly)) || 1, U = (a, b) => { const L = dist(a, b) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; };
  const inner = [];
  for (let i = 0; i < n; i++) {
    const a = poly[(i - 1 + n) % n], b = poly[i], c = poly[(i + 1) % n], u1 = U(a, b), u2 = U(b, c);
    const n1 = [-u1[1] * s, u1[0] * s], n2 = [-u2[1] * s, u2[0] * s];
    const p1 = [b[0] + n1[0] * w, b[1] + n1[1] * w], p2 = [b[0] + n2[0] * w, b[1] + n2[1] * w];
    const den = u1[0] * u2[1] - u1[1] * u2[0];
    if (Math.abs(den) < 1e-6) { inner.push(p1); continue; }
    const t = ((p2[0] - p1[0]) * u2[1] - (p2[1] - p1[1]) * u2[0]) / den; inner.push([p1[0] + u1[0] * t, p1[1] + u1[1] * t]);
  }
  const ok = Math.sign(area(inner)) === s && Math.abs(area(inner)) > 0.05 * Math.abs(area(poly)) && inner.every(p => inPoly(p, poly));
  const corners = [];
  for (let i = 0; i < n; i++) {
    const a = poly[(i - 1 + n) % n], b = poly[i], c = poly[(i + 1) % n], la = dist(a, b), lc = dist(b, c); if (la < 1 || lc < 1) continue;
    const u1 = U(a, b), u2 = U(b, c), cr = u1[0] * u2[1] - u1[1] * u2[0];
    if (cr * s < 0.3) continue; // convex corners only
    const wa = Math.min(w, la), wc = Math.min(w, lc);
    corners.push([b, [b[0] + u2[0] * wc, b[1] + u2[1] * wc], [b[0] + u2[0] * wc - u1[0] * wa, b[1] + u2[1] * wc - u1[1] * wa], [b[0] - u1[0] * wa, b[1] - u1[1] * wa]]);
  }
  return { inner: ok ? inner : null, corners };
}
function drawZones(c, g, P, w) {
  for (const q of g.polys) {
    const z = zoneGeom(q, w);
    c.poly(q.map(P), { fill: ZONE_FILL.perim, noStroke: true });
    if (z.inner) { c.poly(z.inner.map(P), { fill: [1, 1, 1], noStroke: true }); c.poly(z.inner.map(P), { w: 0.5, dash: [6, 3], c: [0.35, 0.35, 0.35] }); }
    for (const k of z.corners) c.poly(k.map(P), { fill: ZONE_FILL.corner, w: 0.4, c: [0.35, 0.35, 0.35] });
  }
}
const W2 = four => four ? 48 : 96;
function miniBoard(c, x, y, wpt, r, val) {
  const four = r.board === "4'x4'", bw = four ? wpt * 0.5 : wpt, bh = wpt * 0.5, f = bh / 48;
  c.rect(x, y, bw, bh, { w: 0.8, fill: [1, 1, 1] });
  if (r.kind === 'fast') {
    const n = val, grid = { 4: [2, 2], 5: [2, 3], 6: [2, 3], 8: [2, 4], 9: [3, 3], 10: [2, 5], 12: [3, 4], 16: [4, 4], 18: [3, 6], 20: [4, 5], 24: [4, 6], 32: [4, 8] }[n] || [Math.min(4, Math.ceil(Math.sqrt(n / 2))), Math.ceil(n / Math.min(4, Math.ceil(Math.sqrt(n / 2))))];
    const [rr, cc] = grid; let k = 0;
    for (let j = 0; j < rr; j++) for (let i = 0; i < cc; i++) if (k++ < n) { const fx = cc === 1 ? 0.5 : (6 + i * ((four ? 48 : 96) - 12) / (cc - 1)) / (four ? 48 : 96), fy = rr === 1 ? 0.5 : (6 + j * 36 / (rr - 1)) / 48; c.circle(x + fx * bw, y + fy * bh, Math.max(1.6, bh / 22), { w: 0.6 }); }
    // dimension ticks along the top (6" from the edge, then even spacing), like the shop drawings
    const cols = [...new Set(Array.from({ length: cc }, (_, i) => cc === 1 ? (four ? 24 : 48) : 6 + i * ((four ? 48 : 96) - 12) / (cc - 1)))], W = four ? 48 : 96, xs = [0, ...cols, W];
    for (let i = 0; i + 1 < xs.length; i++) { const a = x + xs[i] / W * bw, b = x + xs[i + 1] / W * bw; c.line(a, y - 6, b, y - 6, { w: 0.35 }); c.line(a - 2, y - 4, a + 2, y - 8, { w: 0.6 }); if (bw > 70) c.text(Math.round(xs[i + 1] - xs[i]) + '"', (a + b) / 2, y - 8, 5.5, { align: 'center' }); }
    c.line(x + bw - 2, y - 4, x + bw + 2, y - 8, { w: 0.6 });
  } else {
    const pts = []; let dir = 1; for (let yy = val / 2; yy < 48; yy += val) { const a = dir > 0 ? [3, W2(four) - 3] : [W2(four) - 3, 3]; pts.push([x + a[0] / W2(four) * bw, y + yy * f], [x + a[1] / W2(four) * bw, y + yy * f]); dir = -dir; }
    for (let i = 0; i + 1 < pts.length; i++) c.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], { w: 1.3, c: [0.8, 0.1, 0.75] });
    for (let yy = 0; yy + val / 2 < 48; yy += val) { const ya = y + (yy === 0 ? 0 : yy - val / 2) * f, yb = y + Math.min(48, yy + val / 2) * f; c.line(x - 6, ya, x - 6, yb, { w: 0.35 }); c.line(x - 8, ya + 2, x - 4, ya - 2, { w: 0.6 }); if (bh > 50) c.text((yy === 0 ? val / 2 : val) + '"', x - 8, (ya + yb) / 2 + 2, 5.5, { align: 'right' }); }
  }
  return bw;
}
function drawZoneLegend(c, Z, box) {
  c.text('ROOF ZONE ATTACHMENT', box.x, box.y + 14, 13, { bold: true }); c.line(box.x, box.y + 18, box.x + 2.6 * IN, box.y + 18, { w: 1.2 });
  const zs = Z.differs ? ZN : ['field'], cw = box.w / zs.length, top = box.y + 34, rows = Z.rows;
  zs.forEach((z, i) => {
    const x = box.x + i * cw;
    c.rect(x, top, 16, 12, { w: 0.6, fill: Z.differs ? ZONE_FILL[z] : [1, 1, 1] });
    c.text(Z.differs ? ZONE_NAME[z].toUpperCase() + (z === 'perim' ? ` (${Z.perimW}' WIDE)` : z === 'corner' ? ` (${Z.perimW}'x${Z.perimW}')` : '') : 'ALL ROOF ZONES', x + 22, top + 10, 8.5, { bold: true });
    const rh = Math.min((box.h - 60) / Math.max(1, rows.length), cw * 0.36 + 30), bw = Math.min(cw * 0.55, (rh - 28) * 2);
    rows.forEach((r, j) => {
      const y = top + 24 + j * rh, v = r[z];
      miniBoard(c, x + 16, y + 6, bw, r, v);
      const tx = x + 16 + bw, mw = cw - bw - 24;
      let e = c.wrap(r.kind === 'fast' ? `${v} FASTENERS PER ${r.board} BOARD` : `${v}" O.C. BEAD SPACING`, tx, y + 10, 8, mw, { bold: true });
      c.wrap(r.prod.toUpperCase() + (r.kind === 'bead' ? ` (${r.board} BOARDS)` : ''), tx, e, 7, mw, { c: [0.25, 0.25, 0.25] });
    });
  });
}
// membrane sheet layout: seams every (sheet width - lap); half sheets in the perimeter zone along the long sides
function sheetWidthOf(lay) { const t = String((lay && lay.memText) || '').replace(/[’']/g, "'"); const m = t.match(/(\d+(?:\.\d+)?)\s*'\s*(?:-\s*0"?\s*)?(?:wide)?\s*(?:membrane\s*)?(?:sheets?|rolls?)/i); return m ? +m[1] : 0; }
function drawSeams(c, g, P, k, o) {
  const W = o.width || 10, lap = 0.5, step = W - lap, perim = o.perimW || 0, vert = o.dir === 'v';
  const all = g.polys.flat(), lo = Math.min(...all.map(p => vert ? p[0] : p[1])), hi = Math.max(...all.map(p => vert ? p[0] : p[1]));
  const pos = []; let v = lo;
  while (v < hi - 0.5) { const inPer = perim && (v - lo < perim || hi - v < perim); v += inPer ? step / 2 : step; if (v < hi - 0.5) pos.push(v); }
  const polysS = g.polys.map(q => q.map(p => vert ? [p[1], p[0]] : p));
  for (const t of pos) for (const qs of polysS) { const xs = scanX([qs], t); for (let i = 0; i + 1 < xs.length; i += 2) { const A = P(vert ? [t, xs[i]] : [xs[i], t]), B = P(vert ? [t, xs[i + 1]] : [xs[i + 1], t]); c.line(A[0], A[1], B[0], B[1], { w: 0.9, c: [0.1, 0.25, 0.85] }); } }
  if (perim) for (const q of g.polys) { const z = zoneGeom(q, perim); if (z.inner) { c.poly(z.inner.map(P), { w: 0.6, dash: [5, 3], c: [0.8, 0.1, 0.75] }); } }
  return pos.length;
}
// lines at an angle, clipped to a polygon (sheet coords)
function scanX(polys, y) { const xs = []; for (const q of polys) for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])); } return xs.sort((p, q) => p - q); }
function hatchPoly(c, pts, ang, gap, o = {}) {
  const ca = Math.cos(ang), sa = Math.sin(ang), R = p => [p[0] * ca + p[1] * sa, -p[0] * sa + p[1] * ca], B = p => [p[0] * ca - p[1] * sa, p[0] * sa + p[1] * ca];
  const q = pts.map(R), ys = q.map(p => p[1]);
  for (let y = Math.min(...ys) + gap / 2; y < Math.max(...ys); y += gap) { const xs = scanX([q], y); for (let i = 0; i + 1 < xs.length; i += 2) { const A = B([xs[i], y]), Bp = B([xs[i + 1], y]); c.line(A[0], A[1], Bp[0], Bp[1], { w: o.w ?? 0.35, c: o.c, dash: o.dash }); } }
}
const ASM_HATCH = [null, [[Math.PI / 4, 9]], [[Math.PI / 4, 9], [-Math.PI / 4, 9]], [[0, 6, [1, 4]]], [[-Math.PI / 4, 6]], [[Math.PI / 2, 7]]];
function hatchAsm(c, pts, n) { for (const [a, g, d] of ASM_HATCH[n] || ASM_HATCH[1]) hatchPoly(c, pts, a, g, { w: 0.4, c: [0.3, 0.3, 0.3], dash: d }); }
function labelPoint(q) {
  let cx = 0, cy = 0; q.forEach(p => { cx += p[0]; cy += p[1]; }); cx /= q.length; cy /= q.length; if (inPoly([cx, cy], q)) return [cx, cy];
  const ys = q.map(p => p[1]), y = (Math.min(...ys) + Math.max(...ys)) / 2, xs = scanX([q], y); let best = null;
  for (let i = 0; i + 1 < xs.length; i += 2) if (!best || xs[i + 1] - xs[i] > best[1] - best[0]) best = [xs[i], xs[i + 1]];
  return best ? [(best[0] + best[1]) / 2, y] : [cx, cy];
}
function hexTag(c, x, y, n, r = 11) { const pts = []; for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; pts.push([x + r * Math.cos(a), y + r * Math.sin(a)]); } c.poly(pts, { w: 1, fill: [1, 1, 1] }); c.text(String(n), x, y + r * 0.35, r * 0.95, { bold: true, align: 'center' }); }
function detCode(label) { const m = String(label || '').match(/^([A-Z]{1,3}-\d+[A-Z]?(?:\.\d+[A-Z]?)?)/); return m ? m[1] : ''; }
function bubble(c, x, y, num, sheet, r = 12) { c.circle(x, y, r, { w: 1, fill: [1, 1, 1] }); c.line(x - r, y, x + r, y, { w: 0.6 }); c.text(String(num), x, y - 3, r * 0.75, { bold: true, align: 'center' }); c.text(String(sheet), x, y + r * 0.72, r * 0.58, { align: 'center' }); }
// detail callouts on the plan: one per kind of item, pointing at the first one
function planCallouts(c, g, P, box, calls) {
  const used = [];
  const target = f => { if (f === 'drain') { const d = g.drains.find(d => !d.scupper); return d && d.at; } if (f === 'scupper') { const d = g.drains.find(d => d.scupper); return d && d.at; }
    const it = (g.items || []).find(i => f === 'pipe' ? i.type === 'pipe' : f === 'curb' ? (i.type === 'curb' || i.type === 'hatch') : f === 'pocket' ? i.type === 'pocket' : false); return it && (it.type === 'pipe' ? [it.x, it.y] : [it.x + it.w / 2, it.y + it.h / 2]); };
  const NAME = { drain: 'DRAIN', scupper: 'SCUPPER', pipe: 'PIPE', curb: 'CURB', pocket: 'SEALANT POCKET' };
  for (const cl of calls) {
    const t = target(cl.feat); if (!t) continue;
    const [tx, ty] = P(t); let bx = tx + 0.75 * IN, by = ty - 0.7 * IN;
    if (bx + 1.1 * IN > box.x + box.w) bx = tx - 0.75 * IN; if (by < box.y + 16) by = ty + 0.7 * IN;
    while (used.some(u => Math.hypot(u[0] - bx, u[1] - by) < 0.55 * IN)) by += 0.5 * IN;
    used.push([bx, by]);
    const L = Math.hypot(tx - bx, ty - by) || 1; c.line(bx + (tx - bx) / L * 12, by + (ty - by) / L * 12, tx, ty, { w: 0.5 }); c.circle(tx, ty, 1.5, { fill: [0, 0, 0], noStroke: true });
    bubble(c, bx, by, cl.num, cl.sheet);
    const left = bx < tx; c.text(cl.code ? cl.code + ' TYP.' : 'TYP.', bx + (left ? -16 : 16), by - 1, 7.5, { bold: true, align: left ? 'right' : 'left' }); c.text(NAME[cl.feat] || '', bx + (left ? -16 : 16), by + 8, 6.5, { align: left ? 'right' : 'left' });
  }
}
function detailCell(c, d, x, y, w, h) { // title strip under each detail: bubble + Carlisle detail name
  if (!d || d.i) return; const by = y + h - 15; bubble(c, x + 18, by, d.num, d.sheet, 11);
  c.text(String(d.label || '').toUpperCase().slice(0, 60), x + 36, by - 1, 8, { bold: true }); c.text(((d.sub ? d.sub + '  ·  ' : '') + 'N.T.S.').toUpperCase(), x + 36, by + 9, 6.5);
}

/* job-specific detail: one 11x8.5 page, drawing on the left (sketch/photo, crop of the architect's plan, or a Carlisle detail it is similar to), notes on the right.
   cd: { title, ref, simName, notes, img: {bytes, png}, base: bytes of a Carlisle detail PDF } */
async function customDetailPdf(PDFLib, cd, o = {}) { // o: { size: [w,h] inches, tb: info for a title strip (single-detail sheets) }
  const { PDFDocument, StandardFonts } = PDFLib;
  const pdf = await PDFDocument.create(); const fonts = { r: await pdf.embedFont(StandardFonts.Helvetica), b: await pdf.embedFont(StandardFonts.HelveticaBold) };
  const W = (o.size ? o.size[0] : 11) * IN, H = (o.size ? o.size[1] : 8.5) * IN, page = pdf.addPage([W, H]), c = ctx(PDFLib, pdf, page, fonts);
  const big = W > 12 * IN, stripH = o.tb ? (big ? 1.45 : 1.25) * IN : 0;
  const m = 22, nw = (big ? 3.6 : 2.9) * IN, dx = m, dy = m, dw = W - 2 * m - nw - 10, dh = H - 2 * m - (stripH ? stripH + 8 : 0);
  c.rect(dx, dy, dw, dh, { w: 0.8 });
  let drew = false;
  if (cd.draw && root.DETAIL) { // line-work detail drawn by the app; a sketch, if kept, goes small in the corner for reference
    root.DETAIL.draw(c, { x: dx, y: dy, w: dw, h: dh }, cd.draw, { title: cd.title, code: o.tb ? o.tb.dwgNo : '', sim: cd.simName, ref: cd.ref }); drew = true;
  }
  if (!drew && cd.img && cd.img.bytes) { try { const im = cd.img.png ? await pdf.embedPng(cd.img.bytes) : await pdf.embedJpg(cd.img.bytes); const sc = Math.min((dw - 16) / im.width, (dh - 16) / im.height), iw = im.width * sc, ih = im.height * sc; page.drawImage(im, { x: dx + (dw - iw) / 2, y: H - dy - (dh + ih) / 2, width: iw, height: ih }); drew = true; } catch (e) { } }
  if (!drew && cd.pdf && cd.pdf.bytes) { try { const [emb] = await pdf.embedPdf(cd.pdf.bytes, [cd.pdf.page || 0]); const sc = Math.min((dw - 16) / emb.width, (dh - 16) / emb.height); page.drawPage(emb, { x: dx + (dw - emb.width * sc) / 2, y: H - dy - (dh + emb.height * sc) / 2, xScale: sc, yScale: sc }); drew = true; } catch (e) { } }
  if (!drew && cd.base) { try { const [emb] = await pdf.embedPdf(cd.base, [0]); const sc = Math.min((dw - 16) / emb.width, (dh - 16) / emb.height); page.drawPage(emb, { x: dx + (dw - emb.width * sc) / 2, y: H - dy - (dh + emb.height * sc) / 2, xScale: sc, yScale: sc }); drew = true; } catch (e) { } }
  if (!drew) c.text('DRAWING TO FOLLOW', dx + dw / 2, dy + dh / 2, 16, { bold: true, align: 'center', c: [0.55, 0.55, 0.55] });
  // notes column
  const nx = W - m - nw; c.rect(nx, dy, nw, dh, { w: 0.8 });
  c.rect(nx, dy, nw, 24, { fill: [0.07, 0.44, 0.54], noStroke: true });
  c.text('PROJECT SPECIFIC DETAIL', nx + nw / 2, dy + 16, 10, { bold: true, align: 'center', c: [1, 1, 1] });
  let y = dy + 42; y = c.wrap(String(cd.title || 'Job-specific detail').toUpperCase(), nx + 10, y, 11, nw - 20, { bold: true }) + 6;
  if (cd.ref) { c.text('REF. ' + String(cd.ref).toUpperCase(), nx + 10, y, 8.5, { bold: true }); y += 13; }
  if (cd.simName) { y = c.wrap('SIM. CARLISLE DETAIL ' + String(cd.simName).toUpperCase(), nx + 10, y, 8.5, nw - 20, { bold: true }) + 4; }
  c.line(nx + 10, y, nx + nw - 10, y, { w: 0.5 }); y += 14;
  c.text('NOTES:', nx + 10, y, 8.5, { bold: true }); y += 13;
  const notes = String(cd.notes || '').split(/\n+/).map(t => t.trim()).filter(Boolean);
  notes.forEach((t, i) => { c.text((i + 1) + '.', nx + 10, y, 8); y = c.wrap(t.toUpperCase(), nx + 24, y, 8, nw - 34) + 5; });
  const fy = dy + dh - 46; c.line(nx, fy, nx + nw, fy, { w: 0.5 });
  if (cd.draw && cd.inset && cd.inset.bytes) { try { const im = cd.inset.png ? await pdf.embedPng(cd.inset.bytes) : await pdf.embedJpg(cd.inset.bytes); const room = fy - y - 30; if (room > 50) { const sc = Math.min((nw - 20) / im.width, Math.min(room, 2.4 * IN) / im.height), iw = im.width * sc, ih = im.height * sc, ix = nx + (nw - iw) / 2, iy = fy - ih - 18; c.text('FIELD SKETCH (REFERENCE ONLY)', nx + 10, iy - 5, 6.5, { bold: true }); page.drawImage(im, { x: ix, y: H - iy - ih, width: iw, height: ih }); c.rect(ix, iy, iw, ih, { w: 0.4 }); } } catch (e) { } }
  c.wrap('Job-specific detail. Installer to verify field conditions. Confirm with Carlisle where required for the warranty.', nx + 10, fy + 14, 6.8, nw - 20);
  if (o.tb) await detailStrip(PDFLib, pdf, c, o.tb, m, H - m - stripH, W - 2 * m, stripH);
  return await pdf.save();
}
/* title strip across the bottom of a single-detail sheet: logo + company | project | prepared by | Carlisle | detail no. / scale / date / drawn by */
async function detailStrip(PDFLib, pdf, c, I, x0, y0, w, h) {
  const emb = async b => { if (!b) return null; try { b = b instanceof Uint8Array ? b : new Uint8Array(b); return b[0] === 0x89 ? await pdf.embedPng(b) : await pdf.embedJpg(b); } catch (e) { return null; } };
  const logo = await emb(I.logo), mfr = await emb(I.mfrLogo), pad = 7, grey = [0.25, 0.25, 0.25];
  c.rect(x0, y0, w, h, { w: 1.2 });
  const cols = [0.2, 0.27, 0.2, 0.15, 0.18].map(f => f * w); let x = x0; const xs = cols.map(cw => { const a = x; x += cw; return a; });
  xs.slice(1).forEach(xx => c.line(xx, y0, xx, y0 + h, { w: 0.8 }));
  const lab = (t, xx, yy) => c.text(t.toUpperCase(), xx + pad, yy + 10, 6.2, { bold: true, c: grey });
  // 1. company
  { const cw = cols[0]; if (logo) { const sc = Math.min((cw - 2 * pad) / logo.width, (h - 30) / logo.height), iw = logo.width * sc, ih = logo.height * sc; c.page.drawImage(logo, { x: xs[0] + (cw - iw) / 2, y: c.H - (y0 + 5) - ih, width: iw, height: ih }); if (I.addr) c.text(I.addr, xs[0] + cw / 2, y0 + h - 16, 6.5, { align: 'center' }); }
    else { c.wrap(I.company || 'Coastal Specified Products', xs[0] + pad, y0 + 24, 11, cw - 2 * pad, { bold: true }); if (I.addr) c.wrap(I.addr, xs[0] + pad, y0 + h - 26, 6.8, cw - 2 * pad); }
    c.text('Carlisle SynTec Systems representative', xs[0] + cw / 2, y0 + h - 6, 6, { align: 'center', c: [0.3, 0.3, 0.3] }); }
  // 2. project
  { const cw = cols[1]; lab('Project / location', xs[1], y0); let e = c.wrap(String(I.project || '').toUpperCase(), xs[1] + pad, y0 + 26, 10.5, cw - 2 * pad, { bold: true }); c.wrap(String(I.location || '').toUpperCase(), xs[1] + pad, e + 1, 8, cw - 2 * pad);
    if (I.system) c.wrap('SYSTEM: ' + String(I.system).toUpperCase(), xs[1] + pad, y0 + h - 10, 7, cw - 2 * pad); }
  // 3. prepared by
  { const cw = cols[2]; lab('Prepared by', xs[2], y0); let e = c.wrap(I.repName || '', xs[2] + pad, y0 + 26, 9.5, cw - 2 * pad, { bold: true }); [I.repPhone, I.repEmail].filter(Boolean).forEach(t => { e = c.wrap(t, xs[2] + pad, e, 7.5, cw - 2 * pad); });
    if (I.applicator) c.wrap('Applicator: ' + I.applicator, xs[2] + pad, y0 + h - 10, 7, cw - 2 * pad); }
  // 4. manufacturer
  { const cw = cols[3]; lab('Roof system manufacturer', xs[3], y0); if (mfr) { const sc = Math.min((cw - 2 * pad) / mfr.width, (h * 0.42) / mfr.height), iw = mfr.width * sc, ih = mfr.height * sc; c.page.drawImage(mfr, { x: xs[3] + (cw - iw) / 2, y: c.H - (y0 + 16) - ih, width: iw, height: ih }); }
    else c.text('CARLISLE SYNTEC SYSTEMS', xs[3] + cw / 2, y0 + 36, 8.5, { bold: true, align: 'center' });
    c.text('800.479.6832  |  carlislesyntec.com', xs[3] + cw / 2, y0 + h - 8, 6, { align: 'center', c: [0.3, 0.3, 0.3] }); }
  // 5. detail no., scale, date, drawn by
  { const cw = cols[4], hx = xs[4], mid = y0 + h * 0.55; c.line(hx, mid, hx + cw, mid, { w: 0.6 }); c.line(hx + cw / 2, mid, hx + cw / 2, y0 + h, { w: 0.6 });
    lab('Detail no.', hx, y0); c.text(String(I.dwgNo || '').toUpperCase(), hx + pad, y0 + h * 0.55 - 9, 17, { bold: true }); c.text('SCALE: ' + String(I.scale || 'N.T.S.').toUpperCase(), hx + cw - pad, y0 + 22, 7.5, { align: 'right', bold: true });
    lab('Date', hx, mid); c.text(I.date || '', hx + pad, y0 + h - 8, 8.5); lab('Drawn by', hx + cw / 2, mid); c.text(I.drawnBy || '', hx + cw / 2 + pad, y0 + h - 8, 8.5); }
}

/* opts: { geo (feet), lay, lays:[{lay,title}], raw (letter text), perimW, zones, cut, info, details:[{bytes,label,feat}], slope:'1/4"', slopeIn, minTaper } */
async function buildSet(PDFLib, o) {
  const { PDFDocument, StandardFonts } = PDFLib;
  const pdf = await PDFDocument.create(); const fonts = { r: await pdf.embedFont(StandardFonts.Helvetica), b: await pdf.embedFont(StandardFonts.HelveticaBold) };
  const W = 36 * IN, Hh = 24 * IN;
  // details: pack into cells, 4 per row
  const detPages = [];
  const dets = [...(o.details || []).filter(d => d.custom), ...(o.details || []).filter(d => !d.custom)];
  for (const d of dets) {
    if (d.custom) { try { d.bytes = await customDetailPdf(PDFLib, d.custom); d.label = d.custom.title || 'Job-specific detail'; d.sub = [d.custom.ref && 'REF. ' + d.custom.ref, d.custom.simName && 'SIM. CARLISLE ' + (detCode(d.custom.simName) || d.custom.simName)].filter(Boolean).join('  ·  '); d.maxPages = 1; } catch (e) { (o.report || []).push('Could not draw ' + (d.custom.title || 'a job-specific detail')); continue; } }
    try { const src = await PDFDocument.load(d.bytes, { ignoreEncryption: true }); const n = Math.min(src.getPageCount(), d.maxPages || 3); for (let i = 0; i < n; i++) detPages.push({ src, i, label: d.label, feat: d.feat, sub: d.sub }); } catch (e) { (o.report || []).push('Could not read detail ' + (d.label || '')); }
  }
  const per2 = 8, perN = 6; // sheet 2 has 2 rows of details + a drawn row; later sheets 3 rows
  const Z = o.lay ? zonesOf(o.lay, o.raw, o.perimW) : { rows: [], differs: false, perimW: 0 };
  const zoneW = o.lay && (o.zones === true || (o.zones !== false && Z.differs)) ? Z.perimW || 8 : 0;
  const numberDets = (from, to, sheetNo) => { let k = 0; detPages.slice(from, to).forEach(d => { if (d.i === 0) k++; d.num = k; d.sheet = 'A' + sheetNo; }); };
  const callsOf = () => { const out = [], seen = new Set(); for (const d of detPages) if (d.i === 0 && d.feat && !seen.has(d.feat) && /^(drain|scupper|pipe|curb|pocket)$/.test(d.feat)) { seen.add(d.feat); out.push({ feat: d.feat, num: d.num, sheet: d.sheet, code: detCode(d.label) }); } return out; };
  o = Object.assign({}, o, { Z, zoneW, info: Object.assign({}, o.info, { zones: zoneW > 0 }) });
  // small roof and up to 8 detail pages: everything on one sheet (plan, assembly, tapered section | details)
  const tbW = 3.1 * IN, gw0 = W - 72 - tbW - 36, colW = gw0 * 0.42;
  const fitsSmall = o.geo && SCALES.some(([v]) => v >= 1 / 8 && o.geo.w * v * IN + 1.2 * IN < colW && o.geo.h * v * IN + 1.6 * IN < (Hh - 72) * 0.5);
  const shl = o.lay && (o.sheetLayout === true || (o.sheetLayout !== false && /mechanically (?:fastened|attached)|induction|rhinobond/i.test(o.lay.memText || '')));
  if (o.layout !== 'full' && !shl && detPages.length <= 8 && fitsSmall) { numberDets(0, 8, 1); return oneSheet(pdf, PDFLib, fonts, Object.assign(o, { callouts: callsOf() }), detPages, W, Hh); }
  const extra = Math.max(0, Math.ceil((detPages.length - per2) / perN));
  const sheets = 2 + extra + (shl ? 1 : 0);
  numberDets(0, per2, 2); for (let s2 = 0; s2 < extra; s2++) numberDets(per2 + s2 * perN, per2 + (s2 + 1) * perN, 3 + s2);
  const info = { ...o.info };
  if (info.mfrLogo && !info.mfrImg) { try { const b = info.mfrLogo instanceof Uint8Array ? info.mfrLogo : new Uint8Array(info.mfrLogo); info.mfrImg = (b[0] === 0x89 ? await pdf.embedPng(b) : await pdf.embedJpg(b)); } catch (e) { (o.report || []).push('Could not read the Carlisle logo'); } }
  if (info.logo && !info.logoImg) { try { const b = info.logo instanceof Uint8Array ? info.logo : new Uint8Array(info.logo); info.logoImg = (b[0] === 0x89 ? await pdf.embedPng(b) : await pdf.embedJpg(b)); } catch (e) { (o.report || []).push('Could not read the logo image'); } }
  // sheet 1
  let page = pdf.addPage([W, Hh]); let c = ctx(PDFLib, pdf, page, fonts);
  sheetFrame(c, W, Hh); let tbx = titleBlock(c, info, 1, sheets, W, Hh);
  const area1 = { x: 0.9 * IN, y: 0.8 * IN, w: tbx - 0.9 * IN - 0.4 * IN, h: Hh - 1.6 * IN };
  const asmBox = { x: area1.x + area1.w * 0.33, y: area1.y, w: area1.w * 0.62, h: 5.4 * IN };
  const lays = o.lays && o.lays.length > 1 ? o.lays.slice(0, 3) : null;
  if (lays) lays.forEach((A, i) => { const bw = asmBox.w / lays.length; drawAssembly(c, A.lay, { x: asmBox.x + i * bw, y: asmBox.y, w: bw - 0.15 * IN, h: asmBox.h }, { tag: i + 1, hatch: true, title: `Roof Assembly ${i + 1}`, sub: String(A.title || '').replace(/^option\s*\d*[:.-]?\s*/i, '').slice(0, 40).toUpperCase(), size: 14, notes: shopNotes(A.lay, zonesOf(A.lay, o.raw, o.perimW)) }); });
  else if (o.lay && o.lay.L.length) drawAssembly(c, o.lay, asmBox, { notes: shopNotes(o.lay, Z) });
  const planBox = { x: area1.x, y: area1.y + 5.9 * IN, w: area1.w, h: area1.h - 5.9 * IN };
  const plan = drawPlan(c, o.geo, planBox, { slope: o.slope, cut: o.cut, scale: o.scale, cutSheet: 2, zoneW, callouts: callsOf(), lays: lays ? lays.length : 1, asmTags: !!lays || undefined });
  // general notes (top-left)
  const notes = o.notes || defaultNotes(o);
  c.text('GENERAL NOTES', area1.x, area1.y + 10, 11, { bold: true }); c.line(area1.x, area1.y + 14, area1.x + 2.9 * IN, area1.y + 14, { w: 1 });
  let ny = area1.y + 28; notes.forEach((n, i) => { c.text((i + 1) + '.', area1.x, ny, 7.5); ny = c.wrap(n, area1.x + 14, ny, 7.5, area1.w * 0.3 - 14) + 2; });
  // sheet 2
  page = pdf.addPage([W, Hh]); c = ctx(PDFLib, pdf, page, fonts);
  sheetFrame(c, W, Hh); tbx = titleBlock(c, info, 2, sheets, W, Hh);
  const gx = 36, gw = tbx - 36, gy = 36, gh = Hh - 72;
  const placeDetails = async (list, rows, rowH, y0, cols = 4) => {
    const cw = gw / cols; let i = 0;
    for (let r = 0; r < rows && i < list.length; r++) for (let col = 0; col < cols && i < list.length; col++, i++) {
      const d = list[i], x = gx + col * cw, y = y0 + r * rowH; c.rect(x, y, cw, rowH, { w: 0.9 });
      const strip = d.i ? 0 : 30, [emb] = await pdf.embedPdf(d.src, [d.i]); const s = Math.min((cw - 16) / emb.width, (rowH - 16 - strip) / emb.height);
      page.drawPage(emb, { x: x + (cw - emb.width * s) / 2, y: c.H - y - rowH + strip + (rowH - strip - emb.height * s) / 2, xScale: s, yScale: s });
      detailCell(c, d, x, y, cw, rowH);
    }
  };
  const rowH = gh * 0.34;
  await placeDetails(detPages.slice(0, per2), 2, rowH, gy);
  const by = gy + 2 * rowH, bh = gh - 2 * rowH;
  c.rect(gx, by, gw / 2, bh, { w: 0.9 }); c.rect(gx + gw / 2, by, gw / 4, bh, { w: 0.9 }); c.rect(gx + gw * 0.75, by, gw / 4, bh, { w: 0.9 });
  if (o.lay) drawSection(c, o.lay, o.cut, { slopeIn: o.slopeIn, slopeTxt: o.slope, minTaper: o.minTaper, deckSlope: o.deckSlope ?? !o.lay.L.some(l => l.k === 'taper'), crickets: o.geo && o.geo.lines.length > 0 }, { x: gx + 10, y: by + 8, w: gw / 2 - 20, h: bh - 16 });
  if (Z.rows.length) { c.rect(gx + gw / 2, by, gw / 2, bh, { w: 0.9, fill: [1, 1, 1] }); drawZoneLegend(c, Z, { x: gx + gw / 2 + 14, y: by + 10, w: gw / 2 - 28, h: bh - 20 }); }
  else {
    if (o.lay && o.lay.fastN) drawBoard(c, o.lay.fastN, { x: gx + gw / 2 + 8, y: by + 8, w: gw / 4 - 16, h: bh - 16 }); else c.text('Board attachment: see assembly letter', gx + gw / 2 + 20, by + 40, 9);
    drawBeads(c, o.lay ? o.lay.bead : 0, { x: gx + gw * 0.75 + 8, y: by + 8, w: gw / 4 - 16, h: bh - 16 }, o.lay && o.lay.memText);
  }
  // further detail sheets
  for (let s = 0; s < extra; s++) {
    page = pdf.addPage([W, Hh]); c = ctx(PDFLib, pdf, page, fonts);
    sheetFrame(c, W, Hh); tbx = titleBlock(c, info, 3 + s, sheets, W, Hh);
    await placeDetails(detPages.slice(per2 + s * perN, per2 + (s + 1) * perN), 2, gh / 2, gy, 3);
  }
  if (shl) { // membrane sheet layout plan
    page = pdf.addPage([W, Hh]); c = ctx(PDFLib, pdf, page, fonts);
    sheetFrame(c, W, Hh); tbx = titleBlock(c, info, sheets, sheets, W, Hh);
    const sw = +o.sheetWidth || sheetWidthOf(o.lay) || 10, pw = zoneW || Z.perimW || 0;
    const box = { x: 0.9 * IN, y: 1.4 * IN, w: tbx - 1.3 * IN, h: Hh - 2.2 * IN };
    drawPlan(c, o.geo, box, { scale: o.scale, zoneW: 0, layoutOnly: true, north: true, drainLabels: false, title: 'Sheet Layout Plan', seams: { width: sw, perimW: pw, dir: o.seamDir } });
    const nt = [`MEMBRANE SHEETS ARE ${sw}' WIDE (SEAM LINES SHOWN IN BLUE, ${sw - 0.5}' COVERAGE WITH 6" LAPS). RUN SHEETS PERPENDICULAR TO THE STEEL DECK FLUTES.`,
      pw ? `HALF-WIDTH SHEETS IN THE ${pw}' WIDE PERIMETER ZONE (DASHED MAGENTA LINE).` : 'PERIMETER HALF SHEETS PER CARLISLE SPECIFICATION FOR THE WARRANTY AND WIND SPEED.',
      'MEMBRANE SECUREMENT IN THE SEAMS PER THE CARLISLE ASSEMBLY LETTER; SEE CARLISLE DETAILS MF-2A / MF-2B (SEAM FASTENING) OR RB-2 (RHINOBOND).',
      'LAYOUT IS SCHEMATIC. INSTALLER MUST VERIFY DECK FLUTE DIRECTION AND FIELD DIMENSIONS BEFORE LAYING OUT SHEETS.'];
    let yy = 0.95 * IN; c.text('SHEET LAYOUT NOTES', box.x, yy - 12, 11, { bold: true }); nt.forEach(n => { yy = c.wrap('*' + n, box.x, yy + 4, 8.5, box.w * 0.62, { bold: true }); });
  }
  pdf.setTitle(`${info.project || 'Roof'} - Shop drawings`); pdf.setCreator('Coastal Docs');
  return { bytes: await pdf.save(), sheets, scale: plan.sc[1] };
}
async function oneSheet(pdf, PDFLib, fonts, o, detPages, W, Hh) {
  const info = { ...o.info };
  if (info.mfrLogo && !info.mfrImg) { try { const b = info.mfrLogo instanceof Uint8Array ? info.mfrLogo : new Uint8Array(info.mfrLogo); info.mfrImg = (b[0] === 0x89 ? await pdf.embedPng(b) : await pdf.embedJpg(b)); } catch (e) { (o.report || []).push('Could not read the Carlisle logo'); } }
  if (info.logo && !info.logoImg) { try { const b = info.logo instanceof Uint8Array ? info.logo : new Uint8Array(info.logo); info.logoImg = (b[0] === 0x89 ? await pdf.embedPng(b) : await pdf.embedJpg(b)); } catch (e) { (o.report || []).push('Could not read the logo image'); } }
  const page = pdf.addPage([W, Hh]); const c = ctx(PDFLib, pdf, page, fonts);
  sheetFrame(c, W, Hh); const tbx = titleBlock(c, info, 1, 1, W, Hh);
  const gx = 36, gw = tbx - 36, gy = 36, gh = Hh - 72, lw = gw * 0.42;
  const hPlan = gh * 0.5, hAsm = gh * 0.22, hSec = gh - hPlan - hAsm;
  [[gy, hPlan], [gy + hPlan, hAsm], [gy + hPlan + hAsm, hSec]].forEach(([y, h]) => c.rect(gx, y, lw, h, { w: 0.9 }));
  const plan = drawPlan(c, o.geo, { x: gx + 0.75 * IN, y: gy + 0.55 * IN, w: lw - 1.1 * IN, h: hPlan - 0.7 * IN }, { slope: o.slope, cut: o.cut, scale: o.scale, cutSheet: 1, north: true, zoneW: o.zoneW, callouts: o.callouts });
  if (o.lay && o.lay.L.length) drawAssembly(c, o.lay, { x: gx + 0.3 * IN, y: gy + hPlan + 0.1 * IN, w: lw - 0.5 * IN, h: hAsm - 0.15 * IN }, { notes: shopNotes(o.lay, o.Z) });
  if (o.lay) drawSection(c, o.lay, o.cut, { slopeIn: o.slopeIn, slopeTxt: o.slope, minTaper: o.minTaper, deckSlope: o.deckSlope ?? !o.lay.L.some(l => l.k === 'taper'), crickets: o.geo && o.geo.lines.length > 0 }, { x: gx + 10, y: gy + hPlan + hAsm + 8, w: lw - 20, h: hSec - 16 });
  const dx = gx + lw, dw = gw - lw, cw = dw / 4, rh = gh / 2;
  for (let i = 0; i < 8; i++) {
    const x = dx + (i % 4) * cw, y = gy + Math.floor(i / 4) * rh; c.rect(x, y, cw, rh, { w: 0.9 });
    const d = detPages[i]; if (!d) continue;
    const strip = d.i ? 0 : 30, [emb] = await pdf.embedPdf(d.src, [d.i]); const s = Math.min((cw - 14) / emb.width, (rh - 14 - strip) / emb.height);
    page.drawPage(emb, { x: x + (cw - emb.width * s) / 2, y: c.H - y - rh + strip + (rh - strip - emb.height * s) / 2, xScale: s, yScale: s });
    detailCell(c, d, x, y, cw, rh);
  }
  pdf.setTitle(`${info.project || 'Roof'} - Shop drawings`); pdf.setCreator('Coastal Docs');
  return { bytes: await pdf.save(), sheets: 1, scale: plan.sc[1] };
}
function defaultNotes(o) {
  const lay = o.lay || { L: [] }, I = o.info || {};
  return [
    `Roof system: ${I.system || 'per Carlisle assembly letter'}. Install per the Carlisle assembly letter dated ${I.letterDate || '(see letter)'} and current Carlisle specifications and details.`,
    `Tapered insulation layout per ${I.taperBy || 'the tapered insulation design'}; slope ${o.slope || '1/4"'} per foot typical. Crickets and saddles as shown.`,
    'Installer must verify all field dimensions, drain and scupper locations and product specifications for accuracy. Contractor is responsible for verification of all field conditions and compliance with building code issues.',
    'All edge metal, flashings and accessories shall be Carlisle-supplied where required for the specified warranty.',
    I.uplift ? 'Design uplift pressures: ' + I.uplift : 'Uplift: per assembly letter and project requirements.',
    'Walkway pads, equipment screens and penetrations shown are approximate; coordinate with architectural and MEP drawings.',
  ];
}

Object.assign(DRAW_X, { ctx, customDetailPdf, toFeet, sectionCut, layersOf, pickDetails, buildSet, inPoly, onEdge, SCALES, fmtFtIn, zonesOf, zoneParse, shopNotes, zoneGeom });

const DRAW = Object.assign({ pagePaths, pageWords, readTapered, findScale, parseFt, area }, DRAW_X);
if (typeof module !== 'undefined' && module.exports) module.exports = DRAW; else root.DRAW = DRAW;
})(typeof self !== 'undefined' ? self : this);
