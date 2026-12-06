// Stáhne program vybraných pražských divadel do divadla.json.
// Když scraper některé scény nic nenajde nebo selže, její původní program zůstane.
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import * as cheerio from "cheerio";

const UA = "Mozilla/5.0 (compatible; KamDnesVecer/1.0; osobni-appka)";
const p2 = (n) => String(n).padStart(2, "0");
const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
const today = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Prague", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const hhmm = (s) => {
  const m = (s || "").match(/(\d{1,2})[:.](\d{2})/);
  return m ? `${p2(m[1])}:${m[2]}` : null;
};
async function get(url) {
  const r = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "cs,en;q=0.8" }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.text();
}

export const VENUES = { Z: "Na zábradlí", W: "Švandovo divadlo" };

// Divadlo Na zábradlí: .event-item, datum v kotvě id="eventD-M-RRRR" těsně před ním
export function zabradli(html) {
  const $ = cheerio.load(html);
  const out = [];
  $(".event-item").each((_, el) => {
    const it = $(el);
    const id = it.prev(".anchor").attr("id") || "";
    const m = id.match(/event(\d+)-(\d+)-(\d{4})/);
    const t = hhmm(it.find(".event-item-date").text());
    const title = clean(it.find(".event-item-title").first().text());
    const cta = clean(it.find(".event-item-cta").text()).toLowerCase();
    if (!m || !t || !title || /zrušeno/.test(cta)) return;
    out.push({ date: `${m[3]}-${p2(m[2])}-${p2(m[1])}`, time: t, venue: "Z", url: it.find(".event-item-title").first().attr("href") || "", title, sub: "", tag: clean(it.find(".event-item-tags").text()) });
  });
  return out;
}

// Švandovo divadlo: karta .card, "7. 12. po" + .card__time
export function svandovo(html, todayIso) {
  const $ = cheerio.load(html);
  const out = [];
  $(".card").each((_, el) => {
    const c = $(el);
    const dm = clean(c.find(".card__date").first().text()).match(/(\d{1,2})\.\s*(\d{1,2})\./);
    const t = hhmm(c.find(".card__time").first().text());
    const title = clean(c.find(".card__title").first().text());
    if (!dm || !t || !title) return;
    let y = +todayIso.slice(0, 4);
    let date = `${y}-${p2(dm[2])}-${p2(dm[1])}`;
    if ((new Date(date) - new Date(todayIso)) / 864e5 < -90) date = `${y + 1}-${p2(dm[2])}-${p2(dm[1])}`;
    const author = clean(c.find(".card__author").first().text());
    const strongs = c.find(".text--semi-small strong").map((_, s) => clean($(s).text())).get().filter((x) => x && x !== "•");
    out.push({ date, time: t, venue: "W", url: ((h) => (h ? new URL(h, "https://www.svandovodivadlo.cz/").href : ""))(c.find(".card__title a").first().attr("href")), title, sub: author, tag: strongs.join(" · ") });
  });
  return out;
}

const norm = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");

export function merge(db, items, todayIso) {
  const byVenue = {};
  for (const i of items) (byVenue[i.venue] = byVenue[i.venue] || []).push(i);
  const replaced = new Set(Object.keys(byVenue));
  for (const d of Object.keys(db.D)) {
    db.D[d] = db.D[d].filter((e) => !(replaced.has(e[1]) && d >= todayIso));
    if (!db.D[d].length) delete db.D[d];
  }
  for (const d of Object.keys(db.D)) if (d < todayIso) delete db.D[d];
  for (const i of items) {
    const key = norm(i.title);
    if (!db.F[key]) db.F[key] = [i.title, i.sub];
    else if (i.sub && !db.F[key][1]) db.F[key][1] = i.sub;
    (db.U = db.U || {})[key] = i.url || db.U[key] || "";
    (db.D[i.date] = db.D[i.date] || []).push([i.time, i.venue, key, i.tag || ""]);
  }
  for (const d of Object.keys(db.D)) db.D[d].sort((a, b) => a[0].localeCompare(b[0]));
  const used = new Set(Object.values(db.D).flat().map((e) => e[2]));
  for (const k of Object.keys(db.F)) if (!used.has(k)) delete db.F[k];
  for (const k of Object.keys(db.U || {})) if (!db.F[k]) delete db.U[k];
  return [...replaced];
}

// Plakát a popis z detailu hry (og:image, og:description). Stahuje se jen u her, které je ještě nemají.
export async function posters(db, limit = 60) {
  const todo = Object.keys(db.F).filter((k) => db.F[k][7] == null && db.U && db.U[k]).slice(0, limit);
  let got = 0;
  let i = 0;
  async function worker() {
    while (i < todo.length) {
      const k = todo[i++];
      try {
        const $ = cheerio.load(await get(db.U[k]));
        let img = $('meta[property="og:image"]').attr("content") || "";
        if (img) img = new URL(img, db.U[k]).href;
        const desc = clean($('meta[property="og:description"]').attr("content") || "");
        db.F[k][7] = img;
        if (desc && !db.F[k][2]) db.F[k][2] = desc;
        if (img) got++;
      } catch (e) {
        db.F[k][7] = "";
      }
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  return got + "/" + todo.length;
}

async function main() {
  const file = "divadla.json";
  const db = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { F: {}, D: {} };
  const t = today();
  const all = [];
  const sources = [
    ["Na zábradlí", async () => zabradli(await get("https://www.nazabradli.cz/program/"))],
    ["Švandovo divadlo", async () => svandovo(await get("https://www.svandovodivadlo.cz/program"), t)],
  ];
  for (const [name, fn] of sources) {
    try {
      const r = await fn();
      console.log(`${name}: ${r.length} představení`);
      all.push(...r);
    } catch (e) {
      console.error(`${name}: chyba (${e.message}), nechávám původní program`);
    }
  }
  db.venues = VENUES;
  const rep = merge(db, all, t);
  console.log("Sloučeno:", all.length, "představení, scény:", rep.join(" "));
  console.log("Plakáty:", await posters(db));
  db.updated = new Date().toISOString();
  fs.writeFileSync(file, JSON.stringify(db));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
