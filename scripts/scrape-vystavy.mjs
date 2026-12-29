import fs from "node:fs";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const get = async u => { const r = await fetch(u, { signal: AbortSignal.timeout(20000), headers: { "user-agent": UA, "accept-language": "cs,en;q=0.5", accept: "text/html,application/xhtml+xml" } }); if (!r.ok) throw new Error(r.status + " " + u); return r.text(); };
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
const P2=n=>String(n).padStart(2,"0");
const iso=(y,m,d)=>y+"-"+P2(m)+"-"+P2(d);
function dates(seg){
  let m=seg.match(/data-datetime-start\s*=\s*"(\d{4}-\d\d-\d\d)"[\s\S]*?data-datetime-end\s*=\s*"(\d{4}-\d\d-\d\d)"/);
  if(m)return {f:m[1],to:m[2]};
  const t=clean(seg);
  m=t.match(/(\d{1,2})\.\s*(\d{1,2})\.(?:\s*(\d{4}))?\s*(?:–|—|-)\s*(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/);
  if(m){const ty=+m[6];let fy=m[3]?+m[3]:ty;let f=iso(fy,+m[2],+m[1]);const to=iso(ty,+m[5],+m[4]);if(f>to&&!m[3])f=iso(ty-1,+m[2],+m[1]);return {f,to}}
  m=t.match(/(\d{1,2})\s*[\/.]\s*(\d{1,2})\s*[\/.]\s*(\d{4})\s*(?:–|—|-)\s*(\d{1,2})\s*[\/.]\s*(\d{1,2})\s*[\/.]\s*(\d{4})/);
  if(m)return {f:iso(+m[3],+m[2],+m[1]),to:iso(+m[6],+m[5],+m[4])};
  m=t.match(/(?:do|until|to)\s+(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/i);
  if(m)return {f:null,to:iso(+m[3],+m[2],+m[1])};
  return null;
}
function generic(html,base,urlRe,opt){
  opt=opt||{};
  const A=[...html.matchAll(/<a\s[^>]*?href\s*=\s*"([^"#]+)"[^>]*>/g)].map(x=>({u:(()=>{try{return new URL(x[1],base).href}catch{return null}})(),i:x.index,tag:x[0]})).filter(a=>a.u&&urlRe.test(a.u)&&a.u!==base);
  const runs=[];for(const a of A){const l=runs[runs.length-1];if(l&&l.u===a.u){l.last=a.i;l.tags.push(a.tag)}else runs.push({u:a.u,first:a.i,last:a.i,tags:[a.tag]})}
  const seen={},out=[];
  runs.forEach((r,k)=>{if(seen[r.u])return;seen[r.u]=1;
    const nextFirst=runs.slice(k+1).find(x=>x.u!==r.u);const end=nextFirst?nextFirst.first:Math.min(html.length,r.first+2500);
    const seg=html.slice(r.first,Math.min(end,r.first+3500));const pre=html.slice(Math.max(0,r.first-500),r.first);
    let d=dates(seg)||dates(pre);if(!d)return;
    let t=null;for(const g of r.tags){const mm=g.match(/(?:aria-label|title)\s*=\s*"([^"]{3,160})"/);if(mm){t=clean(mm[1]);break}}
    if(!t){const hh=seg.match(/<h[1-5][^>]*>([\s\S]*?)<\/h[1-5]>/)||pre.match(/<h[1-5][^>]*>([\s\S]*?)<\/h[1-5]>/);if(hh)t=clean(hh[1])}
    if(!t||t.length<3)return;
    const im=seg.match(/<img[^>]+(?:data-src|src)\s*=\s*"(https?:[^"]+|\/[^"]+)"/)||seg.match(/url\(['"]?([^'")]+)/)||pre.match(/<img[^>]+src\s*=\s*"([^"]+)"/);
    out.push({t,...d,u:r.u,p:im?im[1]:null});
  });
  return out;
}
function kampa(html) {
  const out = [];
  for (const c of html.split("<article").slice(1)) {
    const u = (c.match(/edgtf-pli-link"\s*href\s*=\s*"([^"]+)"/) || [])[1];
    const t = clean((c.match(/edgtf-pli-title[^>]*>([\s\S]*?)<\/h4>/) || [])[1] || "");
    const f = (c.match(/data-datetime-start\s*=\s*"([\d-]+)"/) || [])[1];
    const to = (c.match(/data-datetime-end\s*=\s*"([\d-]+)"/) || [])[1];
    const p = (c.match(/<img[^>]+src\s*=\s*"([^"]+)"[^>]*wp-post-image/) || [])[1];
    if (u && t && f && to) out.push({ t, v: "Museum Kampa", f, to, u, p: p || null });
  }
  return out;
}
const gv = (venue, re, fix) => (html, u) => generic(html, u, re).map(x => ({ ...x, v: venue })).map(fix || (x => x)).filter(Boolean);
const jmFix = x => /^Vernisáž|^Komentovan|^Přednáška|^Workshop/i.test(x.t) ? null : { ...x, t: x.t.replace(/^Výstava\s+/i, "") };
const RUD = /\/cs\/vystavy\/(prave-probiha|pripravujeme)\/[^\/]+\/?$/;
const JM = /\/program-a-vzdelavani\/vystavy\/\d+\/?$/;
function meetfactory(html) {
  const out = [];
  for (const c of html.split('<div class="ab-box">').slice(1)) {
    const cat = clean((c.match(/class="cat"[^>]*>([\s\S]*?)<\/a>/) || [])[1] || "");
    if (!/galer/i.test(cat)) continue;
    const u = (c.match(/<h3><a[^>]+href="([^"]+)"/) || [])[1];
    const t = clean((c.match(/itemprop="name">([\s\S]*?)<\/span>/) || [])[1] || "");
    const r = parseRange((c.match(/<p class="abb-date"><b>([\s\S]*?)<\/b>/) || [])[1] || "");
    const p = (c.match(/<img[^>]+src="([^"]+)"/) || [])[1];
    if (u && t && r) out.push({ t, v: "MeetFactory", ...r, u, p: p || null });
  }
  return out;
}
const gx = (venue, re) => (html, u) => generic(html, u, re).map(x => ({ ...x, v: venue })).filter(x => !/^(vernis|komentovan|p[řr]edn[áa]ška|workshop|lektorsk|tvo[řr]iv)/i.test(x.t));
const LOOSE = /\/(vystav[^\/?#]*|exhibitions?|expozice|program|events?|akce|kalendar|calendar|exhibition|vystavy)\/[^\/?#]+\/?$/i;
function fotograf(txt) {
  const j = JSON.parse(txt); const out = [];
  for (const e of j.items || []) {
    if (!e.name || !e.end_date) continue;
    const ph = e.main_photo && e.main_photo.urls;
    out.push({ t: clean(e.name), v: /zone/i.test(e.location || "") ? "Fotograf Gallery" : (e.location || "Fotograf Gallery"), f: e.start_date, to: e.end_date, u: "https://www.fotograf.zone/events", p: ph ? (ph.medium || ph.base) : null, d: clean(e.perex || "").slice(0, 900) || null });
  }
  return out;
}
function csu(html) {
  const out = [];
  for (const c of html.split("<h6>Galerie").slice(1)) {
    const ven = "Galerie " + clean(c.split("</h6>")[0]);
    const m = c.match(/<h3>\s*<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/); if (!m) continue;
    const r = parseRange(c.slice(0, 1500)); if (!r) continue;
    out.push({ t: clean(m[2].replace(/<br\s*\/?>/g, " – ")), v: ven, ...r, u: m[1], p: null });
  }
  return out;
}
function camp(html) {
  const out = [];
  const sec = (html.split('id="present"')[1] || "").split("</section>")[0];
  for (const m of sec.matchAll(/<a\s[^>]*href="(\/vystavy\/detail\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
    const txt = clean(m[2]);
    const d = txt.match(/(\d{1,2})\/(\d{1,2})\s+(\d{4})\s*(?:–|-)\s*(\d{1,2})\/(\d{1,2})\s+(\d{4})/); if (!d) continue;
    const t = txt.slice(0, d.index).replace(/^V[ÝY]STAVA\s*/i, "").trim(); if (!t) continue;
    out.push({ t, v: "CAMP", f: iso(+d[3], +d[2], +d[1]), to: iso(+d[6], +d[5], +d[4]), u: m[1], p: null });
  }
  return out;
}
function koop(html) {
  const out = [];
  const parts = html.split('articleList_date">');
  for (let i = 1; i < parts.length; i++) {
    const pre = parts[i - 1], seg = parts[i];
    const r = parseRange(seg.split("</time>")[0]); if (!r) continue;
    const t = clean((seg.match(/articleList_name">([\s\S]*?)<\/h2>/) || [])[1] || ""); if (!t) continue;
    const hs = [...pre.matchAll(/href="(\/galerie\/vystavy\/[^"]+)"/g)]; if (!hs.length) continue;
    const is = [...pre.matchAll(/src="(\/ver\/[^"]+)"/g)];
    const d = clean((seg.match(/articleList_perex">([\s\S]*?)<\/p>/) || [])[1] || "");
    out.push({ t, v: "Galerie Kooperativy", ...r, u: hs[hs.length - 1][1], p: is.length ? is[is.length - 1][1] : null, d: d.length > 30 ? d : null });
  }
  return out;
}
async function manes(html) {
  const links = [...new Set([...html.matchAll(/href="(https:\/\/www\.manes\.cz\/program\/[^"#]+\/)"/g)].map(m => m[1]))];
  const out = [];
  for (const l of links.slice(0, 25)) {
    try {
      const h = await get(l);
      const t = clean((h.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || "").replace(/\s*[-–|]\s*Galerie Mánes.*$/, "");
      const body = clean(h.split("Skip to main content")[1] || "");
      const r = parseRange(body.slice(0, 2500));
      if (!t || !r || /festival|market|conference|konference|veletrh|fair|vánoce/i.test(t)) continue;
      const p = (h.match(/property="og:image"\s+content="([^"]+)"/i) || [])[1];
      out.push({ t, v: "Galerie Mánes", ...r, u: l, p: p || null });
    } catch (e) { console.log("manes", l, e.message); }
  }
  return out;
}
const NGQ = "query ($eventTypes: [String]!, $filterDate: String, $filterTag: String, $filterCategory: String, $filterSearch: String, $filterBuilding: String, $page: Int, $limit: Int) { events( types: $eventTypes filterDate: $filterDate filterTag: $filterTag filterCategory: $filterCategory filterSearch: $filterSearch filterBuilding: $filterBuilding page: $page limit: $limit ) { has_more_pages current_page data { id name type seo_url_slug { cs en } image_list { url width height } buildings { id name } effective_start_date { timestamp } effective_end_date { timestamp } } } }";
async function ng() {
  const r = await fetch("https://admin.www.ngprague.cz/graphql", { method: "POST", signal: AbortSignal.timeout(20000), headers: { accept: "*/*", "content-type": "application/json", "content-language": "cs" }, body: JSON.stringify({ query: NGQ, variables: { limit: 60, eventTypes: ["exhibition"], filterDate: "EXHIBITIONS:NOW", filterTag: null, filterCategory: null, filterBuilding: null, filterSearch: "" } }) });
  if (!r.ok) throw new Error(r.status + " ng");
  const j = await r.json(); const out = [];
  const day = ts => new Date(ts * 1000).toLocaleDateString("sv-SE", { timeZone: "Europe/Prague" });
  for (const e of (j.data && j.data.events && j.data.events.data) || []) {
    if (!e.effective_start_date || !e.effective_end_date) continue;
    const b = ((e.buildings || [])[0] || {}).name;
    out.push({ t: clean(e.name), v: b && b !== "Jiné" ? "Národní galerie – " + b : "Národní galerie", f: day(e.effective_start_date.timestamp), to: day(e.effective_end_date.timestamp), u: "https://www.ngprague.cz/udalost/" + e.id + "/" + ((e.seo_url_slug && e.seo_url_slug.cs) || ""), p: (e.image_list && e.image_list.url) || null });
  }
  return out;
}
const CM = { ledna: 1, února: 2, března: 3, dubna: 4, května: 5, června: 6, července: 7, srpna: 8, září: 9, října: 10, listopadu: 11, prosince: 12 };
function khp(html) {
  const out = [];
  for (const c of html.split("entry grid-col-1 entry-events").slice(1)) {
    const cat = clean((c.match(/entry-category[^>]*>([\s\S]*?)<\/h6>/) || [])[1] || "");
    if (!/výstav/i.test(cat)) continue;
    const u = (c.match(/href\s*=\s*"([^"]+)"/) || [])[1];
    const t = clean((c.match(/entry-title[^>]*>([\s\S]*?)<\/h4>/) || [])[1] || "");
    const m = clean((c.match(/entry-events_terms[^>]*>([\s\S]*?)<\/h5>/) || [])[1] || "");
    const dd = [...m.matchAll(/(\d{1,2})\.\s*([a-záčďéěíňóřšťúůýž]+)\s+(\d{4})/gi)].map(x => CM[x[2].toLowerCase()] ? iso(+x[3], CM[x[2].toLowerCase()], +x[1]) : null);
    if (!u || !t || !dd.length || dd.some(x => !x)) continue;
    let f, to;
    if (/^do\s/i.test(m)) { f = today; to = dd[0]; } else if (dd.length >= 2) { f = dd[0]; to = dd[1]; } else continue;
    const p = (c.match(/data-srcset\s*=\s*"(https?:[^\s"]+)/) || [])[1];
    out.push({ t, v: "Kunsthalle Praha", f, to, u, p: p || null });
  }
  return out;
}
const SOURCES = [
  ["GHMP", "https://www.ghmp.cz/vystavy/", ghmp],
  ["UPM", "https://www.upm.cz/cs/vystavy", upm],
  ["DOX", "https://www.dox.cz/program", dox],
  ["Museum Kampa", "https://www.museumkampa.cz/vystavy/", kampa],
  ["Rudolfinum", "https://www.galerierudolfinum.cz/cs/vystavy/prave-probiha/", gv("Rudolfinum", RUD)],
  ["Rudolfinum připravované", "https://www.galerierudolfinum.cz/cs/vystavy/pripravujeme/", gv("Rudolfinum", RUD)],
  ["Židovské muzeum", "https://www.jewishmuseum.cz/program-a-vzdelavani/vystavy/", gv("Židovské muzeum", JM, jmFix)],
  ["Židovské muzeum krátkodobé", "https://www.jewishmuseum.cz/program-a-vzdelavani/vystavy/kratkodobe/", gv("Židovské muzeum", JM, jmFix)],
  ["Národní muzeum", "https://www.nm.cz/navstivte-nas/program/vystavy", gv("Národní muzeum", /\/program\/vystavy\/[^\/]+\/?$/)],
  ["MeetFactory", "https://www.meetfactory.cz/cs/program/galerie", meetfactory],
  ["Fotograf Gallery", "https://admin.fotograf.zone/api/1/events?tags=&locale=cs&type=upcoming&sid=crawler_permanent_session_cs&page=1", fotograf],
  ["CSU Praha", "https://csupraha.cz/aktualne/", csu],
  ["CAMP", "https://praha.camp/vystavy", camp],
  ["Národní galerie", "https://www.ngprague.cz/", ng],
  ["Kunsthalle Praha", "https://www.kunsthallepraha.org/vystavy", khp],
  ["Galerie Kooperativy", "https://www.koop.cz/galerie/vystavy", koop],
  ["Galerie Mánes", "https://www.manes.cz/program/", manes],
  ["Trafo Gallery", "https://www.trafogallery.cz/", gx("Trafo Gallery", LOOSE)],
];
let old = {};
try { old = JSON.parse(fs.readFileSync("vystavy.json", "utf8")).E || {}; } catch {}
const E = {};
for (const [n, u, fn] of SOURCES) {
  try {
    const html = await get(u);
    console.log(n, "html", html.length, "entry-events", html.split("entry-events").length - 1);
    const l = await fn(html, u);
    console.log(n, l.length);
    for (const x of l) {
      if (!x.f) x.f = x.to < today ? x.to : today;
      if (x.to < today || (new Date(x.to) - new Date(x.f)) / 864e5 > 900) continue;
      const k = slug(x.v + " " + x.t);
      E[k] = { t: x.t, v: x.v, f: x.f, to: x.to, u: abs(x.u, u), p: x.p ? abs(x.p, u) : null, d: x.d || null };
    }
  } catch (e) { console.log(n, "CHYBA", e.message); }
}
if (!Object.keys(E).length) { console.log("Žádná data, ponechávám původní soubor."); process.exit(0); }
let fetched = 0;
for (const k of Object.keys(E)) {
  const e = E[k], o = old[k];
  if (e.d) continue;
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
