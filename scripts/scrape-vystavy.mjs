import fs from "node:fs";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const get = async u => { const r = await fetch(u, { headers: { "user-agent": UA, "accept-language": "cs,en;q=0.5", accept: "text/html,application/xhtml+xml" } }); if (!r.ok) throw new Error(r.status + " " + u); return r.text(); };
const clean = s => (s || "").replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&ndash;|&#8211;|&mdash;/g, "–").replace(/&amp;/g, "&").replace(/&quot;|&#8220;|&#8221;|&#8222;/g, '"').replace(/&#8217;|&#039;|&#8216;/g, "'").replace(/&hellip;/g, "…").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/\s+/g, " ").trim();
const today = new Date().toISOString().slice(0, 10);
const abs = (u, b) => { try { return new URL(u, b).href; } catch { return null; } };
const slug = s => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
const RANGE = /(\d{1,2})\.\s*(\d{1,2})\.(?:\s*(\d{4}))?\s*(?:–|—|-)\s*(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/;
function parseRange(txt) {
  const m = clean(txt).match(RANGE); if (!m) return null;
  const ty = +m[6]; const f0 = new Date(Date.UTC(m[3] ? +m[3] : ty, m[2] - 1, +m[1])); const t0 = new Date(Date.UTC(ty, m[5] - 1, +m[4]));
  if (f0 > t0 && !m[3]) f0.setUTCFullYear(ty - 1);
  return { f: f0.toISOString().slice(0, 10), to: t0.toISOString().slice(0, 10) };
}
function ghmp(html) {
  const out = [];
  for (const c of html.split("article article--exhibition").slice(1)) {
    const href = (c.match(/href="([^"]+)"/) || [])[1];
    const m = c.match(/<h3[^>]*>([\s\S]*?)<span class="section__date">([\s\S]*?)<\/span>/);
    if (!href || !m) continue;
    const r = parseRange(m[2]); if (!r) continue;
    const ven = clean((c.match(/<\/h3>\s*<p>([\s\S]*?)<\/p>/) || [])[1] || "");
    const img = (c.match(/<img[^>]+src="([^"]+)"/) || [])[1];
    out.push({ t: clean(m[1]), v: ven || "GHMP", ...r, u: href, p: img || null });
  }
  return out;
}
function upm(html) {
  const out = [];
  for (const c of html.split('<div class="dva_sloupce">').slice(1)) {
    const h2 = c.match(/<h2[^>]*>\s*<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/); if (!h2) continue;
    const ps = [...c.matchAll(/<p class="pod_nadpisem">([\s\S]*?)<\/p>/g)].map(x => clean(x[1]));
    if (!/výstav/i.test(ps[0] || "")) continue;
    const r = parseRange(ps[2] || ps[1] || ""); if (!r) continue;
    const img = (c.match(/<img[^>]+src="([^"]+)"/) || [])[1];
    out.push({ t: clean(h2[2]), v: (ps[1] || "UPM").replace("Uměleckoprůmyslové museum v Praze", "UPM"), ...r, u: h2[1], p: img || null });
  }
  return out;
}
function dox(html) {
  const out = [];
  for (const c of html.split("entry grid-col-3 entry-events").slice(1)) {
    const cat = clean((c.match(/entry-meta-category[\s\S]*?entry-meta-value">([\s\S]*?)<\/span>/) || [])[1] || "");
    if (!/výstav/i.test(cat)) continue;
    const m = c.match(/<h3 class\s*=\s*"entry-title">\s*<a href\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)<\/a>/); if (!m) continue;
    const r = parseRange(c); if (!r) continue;
    const ven = clean((c.match(/entry-meta-place[^>]*>\s*<span class\s*=\s*"entry-meta-value">([^<]+)/) || [])[1] || "DOX").replace("Centrum současného umění DOX", "DOX");
    const img = (c.match(/data-srcset="(https?:[^\s"]+)/) || c.match(/<img[^>]+src="(https?:[^"]+)"/) || [])[1];
    out.push({ t: clean(m[2]), v: ven, ...r, u: m[1], p: img || null });
  }
  return out;
}
const SOURCES = [
  ["GHMP", "https://www.ghmp.cz/vystavy/", ghmp],
  ["UPM", "https://www.upm.cz/cs/vystavy", upm],
  ["DOX", "https://www.dox.cz/program", dox],
];
let old = {};
try { old = JSON.parse(fs.readFileSync("vystavy.json", "utf8")).E || {}; } catch {}
const E = {};
for (const [n, u, fn] of SOURCES) {
  try {
    const html = await get(u);
    console.log(n, "html", html.length, "entry-events", html.split("entry-events").length - 1);
    const l = fn(html);
    console.log(n, l.length);
    for (const x of l) {
      if (x.to < today || (new Date(x.to) - new Date(x.f)) / 864e5 > 900) continue;
      const k = slug(x.v + " " + x.t);
      E[k] = { t: x.t, v: x.v, f: x.f, to: x.to, u: abs(x.u, u), p: x.p ? abs(x.p, u) : null, d: null };
    }
  } catch (e) { console.log(n, "CHYBA", e.message); }
}
if (!Object.keys(E).length) { console.log("Žádná data, ponechávám původní soubor."); process.exit(0); }
let fetched = 0;
for (const k of Object.keys(E)) {
  const e = E[k], o = old[k];
  if (o && o.d) { e.d = o.d; if (!e.p && o.p) e.p = o.p; continue; }
  if (fetched++ >= 80) continue;
  try {
    const h = await get(e.u);
    const og = (h.match(/<meta[^>]+property="og:description"[^>]+content="([^"]*)"/i) || h.match(/<meta[^>]+content="([^"]*)"[^>]+property="og:description"/i) || [])[1];
    let d = clean(og || "");
    if (d.length < 40) d = "";
    if (!d) d = [...h.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map(x => clean(x[1])).filter(t => t.length >= 90 && t.length <= 1200).sort((a, b) => b.length - a.length)[0] || "";
    e.d = d.slice(0, 900) || null;
    if (!e.p) { const im = (h.match(/property="og:image"[^>]+content="([^"]+)"/i) || [])[1]; if (im) e.p = abs(im, e.u); }
  } catch (err) { console.log("detail", k, err.message); }
}
const cnt = {};
for (const k in E) if (E[k].d) cnt[E[k].d] = (cnt[E[k].d] || 0) + 1;
for (const k in E) if (E[k].d && cnt[E[k].d] >= 2) E[k].d = null;
fs.writeFileSync("vystavy.json", JSON.stringify({ E, updated: new Date().toISOString() }));
console.log("Výstav:", Object.keys(E).length, "s popisem:", Object.values(E).filter(e => e.d).length, "s plakátem:", Object.values(E).filter(e => e.p).length);
