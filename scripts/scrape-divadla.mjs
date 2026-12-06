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

export const VENUES = { Z: "Na zábradlí", W: "Švandovo divadlo", H: "Studio Hrdinů", V: "Venuše ve Švehlovce", J: "Jatka78" };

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

const MON = [["led", 1], ["úno", 2], ["bře", 3], ["dub", 4], ["kvě", 5], ["červenec", 7], ["červen", 6], ["srp", 8], ["zář", 9], ["říj", 10], ["lis", 11], ["pro", 12]];
const monthNo = (s) => { const t = (s || "").toLowerCase().trim(); const m = MON.find(([k]) => t.startsWith(k)); return m ? m[1] : null; };
const roll = (d, m, todayIso) => {
  const y = +todayIso.slice(0, 4);
  const date = y + "-" + p2(m) + "-" + p2(d);
  return (new Date(date) - new Date(todayIso)) / 864e5 < -90 ? (y + 1) + "-" + p2(m) + "-" + p2(d) : date;
};
const abs = (h, base) => (h ? new URL(h, base).href : "");

// Studio Hrdinů: <li> s .day-time ("Úterý 8. 12. 20:00") a h2 s názvem
export function hrdinu(html, todayIso) {
  const $ = cheerio.load(html);
  const out = [];
  $("li").each((_, el) => {
    const li = $(el);
    if (li.find(".day-time").length !== 1) return;
    const dt = clean(li.find(".day-time").first().text());
    const m = dt.match(/(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{1,2}[:.]\d{2})/);
    const raw = clean(li.find("h2").first().text());
    if (!m || !raw) return;
    const rm = raw.match(/^(.*?)\s*\((?:režie|rež\.)[:\s]*([^)]*)\)\s*$/i);
    const title = rm ? rm[1] : raw;
    const sub = rm ? "režie: " + rm[2] : "";
    const rest = clean(li.text()).replace(dt, "").replace(raw, "").replace(/Koupit vstupenky/i, "").trim();
    out.push({ date: roll(+m[1], +m[2], todayIso), time: hhmm(m[3]), venue: "H", url: abs(li.find("a").first().attr("href"), "https://studiohrdinu.cz"), title, sub, tag: rest });
  });
  return out;
}

// Venuše ve Švehlovce: .program-single (den, měsíc slovem, čas)
export function venuse(html, todayIso) {
  const $ = cheerio.load(html);
  const out = [];
  $(".program-single").each((_, el) => {
    const c = $(el);
    const day = clean(c.find(".pr-price .number").first().text()).match(/\d+/);
    const mon = monthNo(clean(c.find(".pr-price p").first().text()));
    const t = hhmm(c.find(".pr-price p span").first().text());
    const title = clean(c.find(".pr-tex h3").first().text());
    if (!day || !mon || !t || !title) return;
    out.push({ date: roll(+day[0], mon, todayIso), time: t, venue: "V", url: abs(c.find("a.abs100").first().attr("href"), "https://www.venuse-ve-svehlovce.cz/"), title, sub: clean(c.find(".pr-tex p").first().text()), tag: clean(c.find(".program-single-label").first().text()) });
  });
  return out;
}

// Jatka78: .show (datum "PO 7. 12.", čas, scéna, název, soubor, štítky)
export function jatka(html, todayIso) {
  const $ = cheerio.load(html);
  const out = [];
  $(".show").each((_, el) => {
    const c = $(el);
    const dm = clean(c.find(".show__date").first().text()).match(/(\d{1,2})\.\s*(\d{1,2})\./);
    const t = hhmm(c.find(".show__time").first().text());
    const title = clean(c.find(".show__title").first().text());
    if (!dm || !t || !title) return;
    const tags = c.find(".show__tag").map((_, x) => clean($(x).text())).get();
    const where = clean(c.find(".show__where").first().text());
    out.push({ date: roll(+dm[1], +dm[2], todayIso), time: t, venue: "J", url: abs(c.find("a").first().attr("href"), "https://www.jatka78.cz/"), title, sub: clean(c.find(".show__troupe").first().text()), tag: [where, ...tags].filter(Boolean).join(" · ") });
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
    ["Studio Hrdinů", async () => hrdinu(await get("https://studiohrdinu.cz/cs/program/"), t)],
    ["Venuše ve Švehlovce", async () => venuse(await get("https://www.venuse-ve-svehlovce.cz/"), t)],
    ["Jatka78", async () => jatka(await get("https://www.jatka78.cz/cs/program"), t)],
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
