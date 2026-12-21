/* Coastal Docs – fastening patterns for roof assemblies made from a spec.
   When the spec does not lay out the plate pattern, this adds it from Carlisle's published tables:
   - Mechanically fastened membranes: seam fastener spacing, field sheet width and perimeter half sheets
     (Sure-Weld TPO / Sure-Flex PVC / EPDM Specifications 07/2026, Table IX; 25/30-year adds one perimeter sheet).
   - Insulation and cover boards: fasteners and plates per 4'x8' board (Carlisle Insulation Field Guide
     INS_CST-12217 09.04.26, filled out with Table II / III of the same specifications) and adhesive bead spacing
     (Tables IV / V).
   - Coastal note (Coastal Specified Products rule): 4 miles or less from a coastline or large body of water,
     a minimum of 3 perimeter half sheets.
   Every added row carries auto:'fasten' so it can be rebuilt when the warranty, wind speed or distance changes;
   rows the user edits are kept. No quantities or takeoffs. */
(function (root) {
'use strict';

const SPEEDS = ['55/72', '80', '90', '100', '110', '120'];
const mfIdx = mph => { const m = +mph || 0; return m <= 55 ? 0 : m <= 72 ? 1 : m <= 80 ? 2 : m <= 90 ? 3 : m <= 100 ? 4 : m <= 110 ? 5 : 6; };
const spIdx = mph => { const m = +mph || 0; return m <= 72 ? 0 : m <= 80 ? 1 : m <= 90 ? 2 : m <= 100 ? 3 : m <= 110 ? 4 : 5; };
const A = 'A'; // must be adhered (Flexible FAST ribbons 4" o.c. or splatter), not fastened
const _ = null; // do not install at this wind speed

/* fasteners & plates per 4'x8' board, top layer fastened under an adhered membrane
   [55/72, 80, 90, 100, 110, 120] */
const T25 = { // Insulation Field Guide (09.04.26) + Table II (up to 25-year)
  ib: { '1.0': [16, _, _, _, _, _], '1.5': [10, 10, 12, _, _, _], '2.0': [8, 8, 12, _, _, _] },
  ss: { '1.0': [16, _, _, _, _, _], '1.5': [10, 10, 12, _, _, _], '2.0': [8, 8, 8, 16, _, _] },
  hdcomp: { '1.5': [6, 6, 6, _, _, _], '2.0': [6, 6, 6, 8, 12, 16] },
  hdeps: { '2.0': [8, 8, 12, 16, _, _] },
  stormbase: { any: [8, 8, 8, 16, 16, 16] },
  sshd: { any: [8, 10, 12, 20, A, A] },
  hdplus: { any: [8, 8, 10, 12, 16, 20] },
  gyp: { '0.25': [10, 12, 16, _, _, _], '0.375': [8, 12, _, _, _, _], '0.4375': [8, 8, 12, 16, _, _], '0.5': [8, 8, 12, 16, A, A], '0.625': [8, 8, 8, 12, 12, 16] },
  ecostorm: { any: [8, 8, 8, 12, 16, 16] },
  hprb: { any: [16, _, _, _, _, _] },
};
const T25_12 = { ib: { '1.0': [16, _, _], '1.5': [15, 15, 20], '2.0': [12, 12, 20] } }; // 4'x12' boards (20 psi only)
const T30 = { // Table III (30-year)
  ib: { '1.0': [16, _, _, _, _, _], '1.5': [16, _, _, _, _, _], '2.0': [12, 16, 16, _, _, _] },
  ss: { '1.0': [16, _, _, _, _, _], '1.5': [16, 20, 24, _, _, _], '2.0': [12, 16, 16, 24, _, _] },
  hdcomp: { '2.0': [8, 10, 12, 16, 16, 16] },
  hdeps: { '2.0': [12, 12, 16, _, _, _] },
  stormbase: { any: [10, 12, 12, 16, 16, 16] },
  sshd: { any: [12, 16, 24, A, A, A] },
  hdplus: { any: [10, 12, 16, 20, 24, 24] },
  gyp: { '0.25': [16, _, _, _, _, _], '0.375': [16, 18, _, _, _, _], '0.4375': [16, 16, _, _, _, _], '0.5': [12, 16, 18, A, A, A], '0.625': [10, 12, 12, 16, 16, 16] },
  ecostorm: { any: [10, 12, 16, 16, 24, 24] },
};
const T30_12 = { ib: { '1.0': [16, _, _], '1.5': [24, _, _], '2.0': [20, 24, 24] } };
/* adhesive bead spacing for an adhered cover board / insulation [field, perimeter, corner] (Tables IV / V) */
const BEAD25 = [[12, 6, 6], [12, 6, 6], [12, 6, 4], [6, 4, 4], [4, 4, 4], [4, 4, 4]];
const BEAD30 = [[12, 6, 4], [12, 6, 4], [6, 6, 4], [6, 4, 4], [4, 4, 4], [4, 4, 4]];
/* substrate fastening under an adhered board, per 4'x8' (Tables IV / V) */
const SUB25 = { poly: { '1.0': [16, 16, 16, 16, 16, 16], '1.5': [10, 10, 12, 16, 16, 16], '2.0': [8, 8, 12, 16, 16, 16] },
  gyp: { '0.25': [10, 12, 16, _, _, _], '0.375': [8, 12, 16, _, _, _], '0.4375': [8, 12, 16, _, _, _], '0.5': [8, 8, 12, 16, 16, 16], '0.625': [8, 8, 8, 12, 12, 16] } };
const SUB30 = { poly: { '1.0': [16, 16, 16, 16, 16, 16], '1.5': [16, 16, 16, 16, 16, 16], '2.0': [12, 16, 16, 16, 16, 16] }, gyp: { '0.25': [16, _, _, _, _, _], '0.375': [16, 18, _, _, _, _], '0.4375': [_, _, _, _, _, _], '0.5': [12, 16, 16, 16, 16, 16], '0.625': [10, 12, 12, 16, 16, 16] } };

/* mechanically fastened membrane, Table IX (22-ga steel, plywood, wood plank, structural concrete), up to 20-year.
   [55, 72, 80, 90, 100 MPH][height 0 = up to 60', 1 = 61'-100'] -> { wide: [far, near, spacing", star], narrow: [far, near, spacing"] }
   far = more than 4 miles from a coastline or large body of water, near = 4 miles or less.
   Same numbers in the TPO, PVC and EPDM tables. star = 6" o.c. that may go to 12" o.c. with HP-XTRA fasteners. */
const MF = [
  [{ wide: [1, 2, 12], narrow: [1, 2, 12] }, { wide: [2, 3, 6, 1], narrow: [2, 3, 12] }],
  [{ wide: [2, 3, 12], narrow: [2, 3, 12] }, { wide: [3, 4, 6, 1], narrow: [3, 4, 12] }],
  [{ wide: [2, 3, 12], narrow: [2, 3, 12] }, { wide: [3, 4, 6, 1, 12], narrow: [3, 4, 12] }], // 80 MPH 61'-100' 10': 4 sheets @ 12" near the coast (as printed)
  [{ wide: [3, 4, 12], narrow: [3, 4, 12] }, { wide: [4, 5, 6, 1], narrow: [4, 5, 12] }],
  [{ wide: [4, 6, 12], narrow: [4, 6, 12] }, { wide: [5, 6, 6, 1], narrow: [5, 6, 12] }],
];
const MF_ALL = [[12, 6], [6, 6]]; // 110 / 120 MPH: all half-width sheets across the whole roof, spacing by height
const SHEETS = { // field width (wide/narrow) and perimeter half-sheet width
  TPO: { wide: "10'", narrow: "8'", pw: { wide: "6'", narrow: "4'" }, all: "6'", tbl: 'Sure-Weld TPO Specification, Table IX' },
  PVC: { wide: "10'", narrow: '81"', pw: { wide: "5'", narrow: '40.5"' }, all: "5'", tbl: 'Sure-Flex PVC/KEE HP Specification, Table IX' },
  EPDM: { wide: "10'", narrow: "8'", pw: { wide: "5' or 6.5'", narrow: "5'" }, all: "5' or 6.5'", tbl: 'EPDM Specification, Table IX/X' },
};
// FleeceBACK membranes mechanically fastened: FleeceBACK Specification 07/2026, Attachment II, Table IX (same counts as above)
const FB_SHEETS = {
  TPO: { wide: "12'", narrow: "12'", pw: { wide: "6'", narrow: "6'" }, all: "6'", tbl: 'FleeceBACK Specification, Attachment II, Table IX' },
  PVC: { wide: "10'", narrow: "10'", pw: { wide: "5'", narrow: "5'" }, all: "5'", tbl: 'FleeceBACK Specification, Attachment II, Table IX' },
  EPDM: { wide: "10'", narrow: "10'", pw: { wide: "5' (10' sheet fastened down the middle at 12\" o.c.)", narrow: "5' (10' sheet fastened down the middle at 12\" o.c.)" }, all: "5'", tbl: 'FleeceBACK Specification, Attachment II, Table IX' },
};
const COAST_NOTE = 'If the building is within 4 miles of a body of water, 3 perimeter half sheets minimum.';
/* towns with some area within about 4 miles of the ocean, a bay, the Sound or a large river (NY metro, Long Island, NJ, CT shore).
   Used only when the distance is not chosen: the letter then carries the coastal note. */
const COAST_TOWNS = ('new york|manhattan|brooklyn|bronx|queens|staten island|long island city|astoria|flushing|jamaica|far rockaway|rockaway|howard beach|college point|whitestone|bayside|douglaston|' +
  // Nassau
  'valley stream|elmont|lynbrook|rockville centre|oceanside|island park|long beach|lido beach|point lookout|atlantic beach|lawrence|inwood|cedarhurst|woodmere|hewlett|far rockaway|east rockaway|baldwin|freeport|merrick|north merrick|bellmore|north bellmore|wantagh|seaford|massapequa|massapequa park|north massapequa|roosevelt|uniondale|hempstead|west hempstead|garden city|malverne|oceanside|' +
  'great neck|kings point|port washington|manhasset|sands point|roslyn|glen cove|sea cliff|glen head|oyster bay|bayville|locust valley|mill neck|centre island|cove neck|syosset|jericho|east norwich|plainview|bethpage|hicksville|levittown|westbury|carle place|mineola|new hyde park|' +
  // Suffolk
  'amityville|copiague|lindenhurst|babylon|west babylon|north babylon|bay shore|brightwaters|islip|east islip|islip terrace|sayville|west sayville|oakdale|bohemia|holbrook|ronkonkoma|bayport|blue point|patchogue|east patchogue|medford|bellport|brookhaven|shirley|mastic|mastic beach|center moriches|east moriches|moriches|eastport|westhampton|westhampton beach|quogue|hampton bays|southampton|bridgehampton|sag harbor|east hampton|amagansett|montauk|riverhead|jamesport|mattituck|cutchogue|southold|greenport|orient|shelter island|wading river|shoreham|rocky point|sound beach|miller place|mount sinai|port jefferson|port jefferson station|setauket|east setauket|stony brook|st. james|saint james|smithtown|kings park|fort salonga|northport|east northport|centerport|greenlawn|huntington|huntington station|cold spring harbor|lloyd harbor|lloyd neck|halesite|commack|deer park|dix hills|melville|farmingdale|' +
  // Westchester / Hudson
  'yonkers|mount vernon|new rochelle|pelham|larchmont|mamaroneck|rye|rye brook|port chester|harrison|white plains|scarsdale|hastings-on-hudson|dobbs ferry|irvington|tarrytown|sleepy hollow|ossining|croton-on-hudson|peekskill|nyack|piermont|haverstraw|newburgh|beacon|poughkeepsie|kingston|' +
  // New Jersey
  'jersey city|hoboken|weehawken|union city|west new york|north bergen|edgewater|fort lee|bayonne|newark|elizabeth|linden|perth amboy|sayreville|south amboy|keyport|keansburg|atlantic highlands|highlands|sea bright|red bank|long branch|asbury park|belmar|point pleasant|toms river|seaside heights|lavallette|brick|bradley beach|ocean grove|spring lake|manasquan|' +
  // Connecticut shore
  'greenwich|stamford|darien|norwalk|westport|fairfield|bridgeport|stratford|milford|new haven|west haven|east haven|branford|guilford|madison|old saybrook|new london|groton|mystic').split('|');
const WATER_WORDS = /\b(beach|bay|harbor|harbour|shore|shores|island|point|port|neck|haven|sound|cove|inlet|marina|landing|on-hudson|waterfront)\b/i;
function coastalTown(loc) {
  const t = String(loc || '').toLowerCase().replace(/\s+/g, ' ');
  if (!t.trim()) return false;
  if (WATER_WORDS.test(t)) return true;
  return COAST_TOWNS.some(n => new RegExp('(^|[^a-z])' + n.replace(/[.]/g, '\\.') + '([^a-z]|$)').test(t));
}
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };

const clean = s => String(s || '').replace(/[®™]/g, '').replace(/\s+/g, ' ').trim();
// first thickness in inches as a number ("1/2", "1-1/2", "2.6", "½")
function inches(t) {
  const s = String(t || '').replace(/½/g, '1/2').replace(/¼/g, '1/4').replace(/¾/g, '3/4').replace(/⅝/g, '5/8').replace(/⅜/g, '3/8').replace(/[”″]/g, '"');
  const m = /(?:^|[^\d\/.])(\d+(?:\.\d+)?(?:[- ]\d+\/\d+)?|\d+\/\d+)\s*(?:"|-?\s*inch(?:es)?\b|in\.)/i.exec(s);
  if (!m) return 0;
  const v = m[1];
  const mix = /^(\d+)[- ](\d+)\/(\d+)$/.exec(v); if (mix) return +mix[1] + mix[2] / mix[3];
  const fr = /^(\d+)\/(\d+)$/.exec(v); if (fr) return fr[1] / fr[2];
  return +v;
}
const polyBand = t => t >= 2 ? '2.0' : t >= 1.5 ? '1.5' : '1.0';
const gypKey = t => { const ks = [0.25, 0.375, 0.4375, 0.5, 0.625]; let best = '0.5', d = 9; for (const k of ks) if (Math.abs(k - t) < d) { d = Math.abs(k - t); best = String(k); } return best; };
const frac = t => ({ 0.25: '1/4"', 0.375: '3/8"', 0.4375: '7/16"', 0.5: '1/2"', 0.625: '5/8"' })[t] || (t ? t + '"' : '');

// what kind of board a layer is
function boardOf(v) {
  const s = clean(v).toLowerCase();
  if (/\bvapor|air barrier|725tr|vapair/.test(s) && !/insul|board/.test(s)) return null;
  let k = '';
  if (/hd plus/.test(s)) k = 'hdplus';
  else if (/hd (?:rl )?composite|hd comp\b/.test(s)) k = /eps/.test(s) ? 'hdeps' : 'hdcomp';
  else if (/stormbase/.test(s)) k = 'stormbase';
  else if (/securshield hd|insulbase hd|high[- ]density|\bhd\b.*(?:polyiso|cover)|hd polyiso/.test(s)) k = 'sshd';
  else if (/hp recovery|wood ?fiber|fiberboard/.test(s)) k = 'hprb';
  else if (/ecostorm/.test(s)) k = 'ecostorm';
  else if (/densdeck|securock|dexcell|gypsum|glass[- ]mat|cement (?:roof )?board|stormx|profast/.test(s)) k = 'gyp';
  else if (/eps\b|expanded polystyrene|insulfoam|xps|extruded polystyrene|foamular|deckmate|mineral wool|toprock|r-tech|fan ?fold|vacuum insulated|advanc-r|perlite|lightweight insulating/.test(s)) k = 'other';
  else if (/securshield|coated glass|cgf/.test(s)) k = 'ss';
  else if (/insulbase|polyiso|isocyanurate|\bgrf\b|insulation/.test(s)) k = 'ib';
  else if (/cover ?board/.test(s)) k = 'gyp';
  if (!k) return null;
  const t = inches(s);
  const tapered = /tapered/.test(s);
  return { k, t, tapered, rl: /\brl\b|rapidlock/.test(s), name: k === 'other' ? 'this board' : clean(v).split(/,|\s+(?:mechanically|adhered|fully|loose|installed|set|attached|fastened)\b/i)[0].replace(/^(?:two|three|\d)\s+layers?\s+of\s+/i, '') };
}
const attachOf = v => { const s = clean(v); return /loose[- ]?la(id|y)/i.test(s) ? 'loose' : /adhered|adhesive|\bFAST\b|bead|ribbon|splatter|polyurethane|hot asphalt|mopped/i.test(s) ? 'adh' : /mechanically|fastened|fasteners?|attached with|screw/i.test(s) ? 'mf' : ''; };
const hasPattern = v => /\d+\s*(?:carlisle\s+)?(?:[a-z\-]+\s+)?(?:fasteners?|plates?)\b(?!\s*(?:length|type))|\bper\s+(?:4|board)|fasteners?\s+per|\bo\.?\s?c\b|on[- ]center|bead spacing|ribbons?\s+(?:spaced|at)|splatter|full[- ]coverage|full spray/i.test(clean(v));

function deckClass(v) {
  const s = clean(v).toLowerCase();
  if (!s) return '';
  if (/\bosb\b|oriented strand/.test(s)) return 'osb';
  if (/lightweight|\blwc\b|lwic|insulating concrete|gypsum|tectum|cementitious|wood fiber/.test(s)) return 'light';
  if (/purlin|metal roof|standing[- ]seam/.test(s)) return 'retro';
  if (/concrete/.test(s)) return 'conc';
  if (/steel|metal deck/.test(s)) return 'steel';
  if (/plywood|plank|wood/.test(s)) return 'wood';
  return '';
}
const heightFt = v => { const m = /(\d+(?:\.\d+)?)\s*(?:'|’|ft|feet|foot)/i.exec(String(v || '')) || /(\d+(?:\.\d+)?)/.exec(String(v || '')); return m ? +m[1] : 0; };

// count of perimeter / half sheets the spec itself states (0 if none)
function statedHalfSheets(text) {
  const re = /\b(\d|one|two|three|four|five|six|seven)\b\s*(?:\(\d\)\s*)?(?:additional\s+)?(?:(?:[\d'’”".\-\s]|feet|foot|ft|or)*wide\s+)?(?:perimeter|half)[- ]?(?:membrane\s+)?sheets?/ig;
  let m, n = 0;
  while ((m = re.exec(String(text || '')))) { const v = /\d/.test(m[1]) ? +m[1] : WORDS[m[1].toLowerCase()]; if (v > n) n = v; }
  return n;
}
// does the spec give a seam fastener spacing (not the guide-spec "6 to 12 inches depending on project criteria")
function statesSeamSpacing(memVal, text) {
  if (/\d+\s*(?:["”″]|-?inch(?:es)?)\s*(?:o\.?\s?c|on[- ]center)/i.test(clean(memVal))) return true;
  const re = /(?:seam|splice|lap|membrane)[^.]{0,160}?(\d+)\s*(?:["”″]|-?\s*inch(?:es)?)\s*(?:max(?:imum)?\.?\s*)?(?:o\.?\s?c|on[- ]center)[^.]{0,40}/ig;
  let m; while ((m = re.exec(String(text || '')))) { if (!/\bto\s+\d+\s*(?:["”″]|inch)|depending|minimum to|project criteria/i.test(m[0])) return true; }
  return false;
}

const patternWords = n => ({
  6: '2 rows of 3, rows 12" in from the long edges',
  8: '2 rows of 4, rows 12" in from the long edges, 24" apart along the board',
  12: '3 rows of 4, rows 12" apart',
  24: '4 rows of 6',
  32: '4 rows of 8',
})[n] || '';
const perBoard = (n, size) => `${n} fasteners and plates per ${size || "4'x8'"} board${patternWords(n) && !size ? ' (' + patternWords(n) + ')' : ''}`;

/* the rows for one roof area */
function areaRows(opt, ctx) {
  const F = opt.fields;
  const memF = F.find(f => /^membrane$/i.test(f.label)) || F.find(f => /membrane/i.test(f.label) && !f.auto);
  if (!memF) return { mem: [], layer: new Map(), notes: [] };
  const mm = root.ASM ? root.ASM.membraneOf(memF.value) : { fam: '', att: '' };
  const fam = mm.fam || 'TPO';
  const years = +ctx.years || 0, sp = spIdx(ctx.mph), spLbl = ctx.mph ? (+ctx.mph >= 55 ? SPEEDS[sp] : SPEEDS[0]) : SPEEDS[0];
  const deckF = F.find(f => /^deck/i.test(f.label));
  const dk = deckClass(deckF ? deckF.value : '');
  const hF = F.find(f => /height/i.test(f.label));
  const ht = +ctx.height || heightFt(hF ? hF.value : '') || 0;
  const hi = ht > 60 ? 1 : 0;
  const mem = [], layer = new Map(), notes = [];
  const thirty = years >= 26;
  const windTxt = ctx.mph ? `${ctx.mph} MPH` : '55 MPH (wind speed not stated)';
  const htTxt = ht ? `${ht}' tall (${ht > 100 ? "over 100'" : hi ? "61'-100'" : "up to 60'"} row)` : "up to 60' (height not stated)";

  if (ht > 100) notes.push('Building over 100 ft tall: Carlisle must review the attachment before bidding.');

  /* ---- mechanically fastened membrane ---- */
  const isMF = (ctx.att ? ctx.att === 'mf' : mm.att === 'mf') && !mm.metal;
  if (isMF && dk !== 'retro') {
    const fb = !!mm.fleece;
    const sh = (fb ? FB_SHEETS : SHEETS)[fam] || SHEETS.TPO;
    const dkOk = !dk || dk === 'steel' || dk === 'wood' || dk === 'conc';
    const plate = fam === 'EPDM' ? 'Polymer Seam Plates' : 'Piranha Plates', fx = fam === 'EPDM' ? 'HP' : 'HP-X';
    const fastener = dk === 'conc' ? `Carlisle HD 14-10 or CD-10 Fasteners and ${plate}`
      : dk ? `Carlisle ${fx} Fasteners and ${plate}` : `Carlisle ${fx} Fasteners and ${plate} (HD 14-10 or CD-10 Fasteners into structural concrete)`;
    // the fastener and plate the spec names, if it names one
    const sm = /\b(HP-XTRA|HP-X|HP|HD 14-10|CD-10|Purlin)\s+(?:Fasteners?|Screws?)\s+(?:and|with)\s+(?:(?:\d+(?:-\d\/\d)?\s*(?:"|”|inch)\s*)?(?:HP\s+)?(?:Piranha(?:\s+XTRA)?|Polymer Seam|Seam Fastening|Seam|RhinoBond|Induction)\s+Plates?)/i.exec(clean(memF.value + ' ' + (ctx.text || '')));
    const named = sm ? 'Carlisle ' + clean(sm[0]).replace(/\bfastener\b/i, 'Fasteners').replace(/\bplate\b/i, 'Plates') : '';
    const fz = named || fastener;
    const xtra = fam === 'EPDM' ? 'HP-XTRA Fasteners and 2-3/8" Polymer Seam Plates' : 'HP-XTRA Fasteners and Piranha XTRA Plates';
    const src = `Carlisle ${sh.tbl}: ${windTxt}, building ${htTxt}${thirty ? ', 25/30-year' : ''}`;
    const memSays = statesSeamSpacing(memF.value, ctx.text);
    const stated = statedHalfSheets(memF.value + '\n' + (ctx.text || ''));
    if (!dkOk) {
      mem.push({ label: 'Seam Fastening', value: `Seam fastener spacing and number of perimeter half sheets for ${dk === 'osb' ? 'an OSB' : 'a lightweight concrete, gypsum or Tectum'} deck are set by Carlisle ${dk === 'osb' ? 'Table X' : 'Table XI'} for the deck thickness (maximum 20-year warranty). Confirm with Carlisle before bidding.` });
    } else if (mfIdx(ctx.mph) >= 5) {
      const [s60, s100] = MF_ALL[mfIdx(ctx.mph) - 5];
      if (!memSays) mem.push({ label: 'Seam Fastening', value: `All membrane sheets ${sh.all} wide (half sheets) across the entire roof, seams fastened with ${fz} at ${hi ? s100 : s60}" o.c. (${src}).` });
    } else {
      const mv = clean(memF.value);
      const wantNarrow = /(?:^|[^\d.])8\s*(?:'|’|ft|feet|foot)|81\s*(?:"|”|inch)/i.test(mv) && !/(?:^|[^\d.])1[02]\s*(?:'|’|ft|feet|foot)/i.test(mv);
      const wide12 = fam === 'TPO' && /\b12\s*(?:'|’|ft|feet|foot)/.test(memF.value) && sp === 0 && !hi && years <= 20;
      const narrow = wantNarrow && !thirty; // 25/30-year: 10' sheets maximum (EPDM: 10' only)
      const row = MF[mfIdx(ctx.mph)][hi][narrow ? 'narrow' : 'wide'];
      const add = thirty ? 1 : 0;
      let far = row[0] + add, near = row[1] + add;
      const spacing = row[2];
      // FleeceBACK TPO: 12' field sheets up to 80 MPH, all 6' sheets at 90-100 MPH and for 30-year
      const sw = (/(?:^|[^\d.])(8|10|12)\s*(?:'|’|ft|feet|foot)\s*(?:-?\s*0"?\s*)?wide/i.exec(mv) || [])[1];
      const fw = fb ? (fam === 'TPO' && (mfIdx(ctx.mph) >= 3 || years >= 30) ? "6'" : sw ? sw + "'" : sh.wide) : narrow ? sh.narrow : wide12 ? "12'" : sh.wide;
      const pw = sh.pw[narrow ? 'narrow' : 'wide'];
      if (!memSays) mem.push({ label: 'Seam Fastening', value: `${fw} wide field sheets, seams fastened with ${fz} at ${spacing}" o.c.${row[3] ? ` (12" o.c. allowed with ${xtra}).` : ''} Perimeter half sheets fastened the same way (${src}).` });
      const d = ctx.dist || '';
      // distance chosen: 4 miles or less = Carlisle's coastal column, never fewer than 3
      let cnt, psp = spacing;
      if (d === 'near') { cnt = Math.max(near, 3); psp = row[4] || spacing; }
      else cnt = far;
      if (!(stated && stated >= cnt)) {
        mem.push({ label: 'Perimeter Half Sheets', value: `${cnt} perimeter half sheet${cnt > 1 ? 's' : ''} (${pw} wide), seams fastened ${psp}" o.c. with ${fz}, along every roof edge, parapet, expansion joint and penthouse wall.${stated ? ` The spec shows ${stated}.` : ''}` });
      }
    }
    // distance not chosen and the town has shoreline nearby: note the 3-half-sheet minimum
    if (!ctx.dist && coastalTown(ctx.location)) mem.push({ label: 'Coastal Note', value: COAST_NOTE });
  }

  /* ---- insulation and cover boards ---- */
  if ((ctx.att || mm.att) === 'bal') return { mem, layer, notes };
  const lays = F.map((f, i) => ({ f, i })).filter(x => !x.f.auto && /insulation|cover ?board|thermal barrier|recover|roof board|underlayment|substrate/i.test(x.f.label) && !/vapor/i.test(x.f.label));
  if (!lays.length) return { mem, layer, notes };
  const recover = /\brecover\b|re-cover|over (?:the )?existing (?:roof|membrane|bur|built-up)/i.test(ctx.text || '') && !/tear[- ]?off|remove (?:all )?existing/i.test(ctx.text || '');
  const light = dk === 'osb' || dk === 'light';
  const T = thirty ? T30 : T25, T12 = thirty ? T30_12 : T25_12, BEAD = thirty ? BEAD30 : BEAD25, SUB = thirty ? SUB30 : SUB25;
  const tbl = thirty ? 'Table III' : 'Insulation Field Guide / Table II';
  const hiNote = hi ? ' Building 61\'-100\': add 50% more fasteners and plates in the 12\'-wide perimeter and corner zones.' : '';
  const lookup = (b, t) => {
    const row = T[b.k]; if (!row) return undefined;
    if (row.any) return row.any[sp];
    if (b.k === 'gyp') return (row[gypKey(t)] || [])[sp];
    const band = b.k === 'hdcomp' ? (t && t < 2 ? '1.5' : '2.0') : b.k === 'hdeps' ? '2.0' : polyBand(t);
    return (row[band] || [])[sp];
  };
  const size12 = v => /4\s*(?:'|’|ft)?\s*x\s*12/i.test(v);
  let topDone = false, above = null;
  lays.forEach((x, n) => {
    const v = x.f.value, b = boardOf(v);
    const att = attachOf(v), isTop = n === 0;
    const prev = above; above = { b, att };
    if (!b) return;
    if (hasPattern(v)) { if (isTop) topDone = true; return; }
    let txt = '';
    // a board fastened under an adhered layer, or a substrate board under a self-adhered vapor barrier (Tables IV / V)
    const vbAdh = /substrate|thermal barrier/i.test(x.f.label) && b.k === 'gyp' && F.some(f => /vapor/i.test(f.label) && /self[- ]adher|725TR|VapAir Seal MD|adhered/i.test(f.value));
    const underAdh = !isTop && ((prev && prev.att === 'adh') || vbAdh) && att !== 'adh' && att !== 'loose' && !light && !isMF;
    if (isTop && att === 'adh') topDone = true;
    if (underAdh && b.k !== 'other') {
      const sub = b.k === 'gyp' ? SUB.gyp[gypKey(b.t)] : (b.k === 'ib' || b.k === 'ss') ? SUB.poly[b.tapered ? '1.0' : polyBand(b.t)] : null;
      const nB = sub && sub[sp];
      txt = nB ? `${vbAdh && !(prev && prev.att === 'adh') ? 'Under the adhered vapor barrier' : 'Under the adhered layer'}: ${perBoard(nB)}. Never closer than 6" to a board edge (Carlisle ${thirty ? 'Table V' : 'Table IV'}, ${windTxt}).${hiNote}` : `Fastening for this board under an adhered layer: confirm with Carlisle (${thirty ? 'Table V' : 'Table IV'}).`;
    } else if (b.k === 'other') {
      if (isTop || att === 'mf') txt = `Fastening for this board is not in Carlisle's insulation tables. Confirm the pattern with Carlisle.`;
    } else if (isMF) {
      // under a mechanically fastened membrane only the top layer needs a pattern (fasteners go through all layers)
      if (!isTop) return;
      let nB;
      if (b.k === 'sshd') nB = recover ? 5 : 4;
      else if (b.k === 'gyp' || b.k === 'hdplus' || b.k === 'ecostorm' || b.k === 'hprb' || b.k === 'stormbase') nB = recover && (b.k === 'gyp' && Math.abs(b.t - 0.5) < 0.01) ? 8 : 5;
      else nB = b.t && b.t < 1.5 && !b.tapered ? (recover ? 8 : 6) : 5;
      txt = `Top layer: ${perBoard(nB)}${(b.k === 'ib' || b.k === 'ss') && size12(v) ? " (6 per 4'x12' board)" : ''}, fasteners through all insulation layers into the deck. Never closer than 6" to a board edge (Carlisle Insulation Field Guide; ${recover ? 'recover' : 'new assembly'}, all warranties).`;
      if (b.tapered && (b.k === 'ib' || b.k === 'ss')) txt = `Top layer (tapered): 6 fasteners and plates per 4'x8' board where 1.0"-1.4" thick, 5 per board where 1.5" or thicker. Never closer than 6" to a board edge (Carlisle Insulation Field Guide; ${recover ? 'recover' : 'new assembly'}).`;
    } else if (att === 'adh' && !light) {
      const [f, p, c] = BEAD[sp];
      txt = `Adhered with Flexible FAST Adhesive beads at ${f}" o.c. in the field, ${p}" o.c. in the perimeter and ${c}" o.c. in the corners (Carlisle ${thirty ? 'Table V' : 'Table IV'}, ${windTxt}). Maximum 4'x4' boards${sp <= 2 ? ' (4\'x8\' boards need 6" o.c. beads in all zones)' : ''}.`;
    } else if (light && (isTop || att === 'mf')) {
      txt = `${dk === 'osb' ? 'OSB' : 'Lightweight concrete, gypsum or Tectum'} deck: 16 fasteners and plates per 4'x8' board, limited to a 20-year, 72 MPH warranty without Carlisle review.`;
    } else if (isTop || !topDone && att !== 'loose') {
      // top layer fastened under an adhered membrane
      if (!isTop && att !== 'mf') return;
      if (b.tapered && (b.k === 'ib' || b.k === 'ss')) {
        const r = T[b.k], parts = ['1.0', '1.5', '2.0'].map(k => [k, r[k] && r[k][sp]]).filter(z => z[1]);
        txt = parts.length ? `Top layer (tapered): ${parts.map(([k, n]) => `${n} fasteners and plates per 4'x8' board where ${k === '1.0' ? '1.0"-1.4"' : k === '1.5' ? '1.5"-1.9"' : '2.0" or more'} thick`).join('; ')}. ${parts.length < 3 ? 'Thinner panels are not allowed at this wind speed as the top layer: use a cover board. ' : ''}Never closer than 6" to a board edge (Carlisle ${tbl}, ${windTxt}).${hiNote}`
          : `Tapered ${b.k === 'ib' ? 'InsulBase' : 'SecurShield'} cannot be the fastened top layer at ${windTxt}${thirty ? ' for a 30-year warranty' : ''}. Add an approved cover board.`;
      } else {
        const nB = lookup(b, b.t);
        if (b.k === 'gyp' && !b.t) {
          const opts = ['0.25', '0.375', '0.4375', '0.5', '0.625'].map(k => [k, T.gyp[k][sp]]).filter(z => z[1]);
          txt = opts.length ? `${isTop ? 'Top layer: ' : ''}thickness not stated. ${opts.map(([k, n]) => n === A ? `${frac(+k)} must be adhered (Flexible FAST ribbons 4" o.c. or splatter)` : `${frac(+k)}: ${n} fasteners and plates per 4'x8' board`).join('; ')}. Never closer than 6" to a board edge (Carlisle ${tbl}, ${windTxt}).${hiNote}` : `No gypsum cover board is approved as the fastened top layer at ${windTxt} (Carlisle ${tbl}).`;
        } else if (nB === A) txt = `At ${windTxt} this board must be adhered (Flexible FAST ribbons 4" o.c. or splatter) to approved insulation, not fastened (Carlisle ${tbl}).`;
        else if (!nB) txt = `${b.t ? (b.k === 'gyp' ? frac(gypKey(b.t)) : b.t + '"') + ' ' : ''}${{ ib: 'InsulBase / polyiso', ss: 'SecurShield', hdcomp: 'SecurShield HD Composite', hdeps: 'SecurShield HD EPS Composite', gyp: 'gypsum cover board', hprb: 'HP Recovery Board' }[b.k] || 'This board'} is not approved as the fastened top layer at ${windTxt}${thirty ? ' for a 30-year warranty' : ''} (Carlisle ${tbl}). Use a heavier board or confirm with Carlisle.`;
        else {
          const n12 = (b.k === 'ib') && size12(v) ? ((T12.ib[polyBand(b.t)] || [])[Math.min(sp, 2)]) : 0;
          txt = `${isTop ? 'Top layer: ' : ''}${n12 ? n12 + " fasteners and plates per 4'x12' board" : perBoard(nB)}. Never closer than 6" to a board edge (Carlisle ${tbl}, ${windTxt}).${hiNote}`;
        }
      }
      if (isTop) topDone = true;
    }
    if (txt) layer.set(x.i, { label: 'Plate Pattern', value: txt });
  });
  return { mem, layer, notes };
}

/* add (or rebuild) the fastening rows on every roof area of a spec-made assembly */
function addFastening(L, opts) {
  const o = opts || {};
  const ctx = { years: o.years || (L.warranty && L.warranty.years) || '', mph: o.mph || (L.warranty && L.warranty.mph) || '', dist: o.dist || '', att: o.att || '', location: o.location != null ? o.location : (L.location || ''), text: L.text || L.raw || '', height: o.height || 0 };
  const notes = [];
  for (const op of L.options) {
    // rows added before are rebuilt; rows the user changed are kept in their place
    const edited = op.fields.filter(f => f.auto === 'fasten' && f.edited);
    const base = op.fields.filter(f => f.auto !== 'fasten');
    const r = areaRows({ title: op.title, fields: base }, ctx);
    let memI = base.findIndex(f => /^membrane$/i.test(f.label));
    if (memI < 0) memI = base.findIndex(f => /membrane/i.test(f.label));
    const seen = {}, anchors = base.map(f => { seen[f.label] = (seen[f.label] || 0) + 1; return f.label + '#' + seen[f.label]; });
    const used = new Set();
    const put = (out, row, anchor) => {
      const e = edited.find(x => x.label === row.label && x.anchor === anchor && !used.has(x));
      if (e) { used.add(e); out.push(e); } else out.push({ label: row.label, value: row.value, auto: 'fasten', anchor });
    };
    const out = [];
    base.forEach((f, i) => {
      out.push(f);
      if (i === memI) for (const m of r.mem) put(out, m, 'mem');
      const ly = r.layer.get(i); if (ly) put(out, ly, anchors[i]);
    });
    for (const e of edited) if (!used.has(e)) out.push(e);
    op.fields = out;
    notes.push(...r.notes);
  }
  return [...new Set(notes)];
}

root.ASMF = { addFastening, areaRows, boardOf, inches, statedHalfSheets, statesSeamSpacing, coastalTown, COAST_NOTE };
})(typeof self !== 'undefined' ? self : this);
