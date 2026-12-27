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

export const VENUES = { Z: "Na zábradlí", W: "Švandovo divadlo", H: "Studio Hrdinů", V: "Venuše ve Švehlovce", J: "Jatka78", D: "Dejvické divadlo", K: "Činoherní klub", L: "Divadlo v Dlouhé", P: "Pod Palmovkou", Y: "Ypsilonka", A: "Alfredvedvoře", F: "La Fabrika", C: "Divadlo v Celetné", N: "Ponec", T: "Studio Alta", I: "Divadlo Disk", E: "Divadlo Letí", S: "Vzlet" };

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

const monthsFrom = (todayIso, n) => {
  const y = +todayIso.slice(0, 4), m = +todayIso.slice(5, 7);
  const out = [];
  for (let i = 0; i < n; i++) out.push([((m - 1 + i) % 12) + 1, y + Math.floor((m - 1 + i) / 12)]);
  return out;
};
// Weby, které ukazují jen den v měsíci: měsíc se začíná dnešním a při poklesu dne se posune o jedna
function rollRows(rows, todayIso, venue) {
  let mon = +todayIso.slice(5, 7), yr = +todayIso.slice(0, 4), prev = 0;
  return rows.map((r) => {
    if (r.d < prev) { mon++; if (mon > 12) { mon = 1; yr++; } }
    prev = r.d;
    return { date: yr + "-" + p2(mon) + "-" + p2(r.d), time: r.t, venue, url: r.url || "", title: r.title, sub: r.sub || "", tag: r.tag || "" };
  });
}

// Dejvické divadlo: tabulka, <td> den v týdnu, den, čas, název
export function dejvice(html, todayIso) {
  const $ = cheerio.load(html);
  const rows = [];
  $("tr").each((_, el) => {
    const tds = $(el).find("td");
    if (tds.length < 4) return;
    const d = parseInt(clean($(tds[1]).text()), 10);
    const t = hhmm($(tds[2]).text());
    const a = $(tds[3]).find("a").first();
    const title = clean(a.text() || $(tds[3]).text());
    if (!d || !t || !title) return;
    rows.push({ d, t, title, url: abs(a.attr("href"), "https://www.dejvickedivadlo.cz/"), tag: clean($(tds[3]).find(".sold").text()) });
  });
  return rollRows(rows, todayIso, "D");
}

// Alfredvedvoře: tr.term-row "ČT 10 18:00 NÁZEV"
export function alfred(html, todayIso) {
  const $ = cheerio.load(html);
  const rows = [];
  $("tr.term-row").each((_, el) => {
    const m = clean($(el).text()).match(/^(?:PO|ÚT|ST|ČT|PÁ|SO|NE)\s+(\d{1,2})\s+(\d{1,2}[:.]\d{2})\s+(.+)$/i);
    if (!m) return;
    rows.push({ d: +m[1], t: hhmm(m[2]), title: m[3], url: abs($(el).find("a").first().attr("href"), "https://www.alfredvedvore.cz/") });
  });
  return rollRows(rows, todayIso, "A");
}

// Činoherní klub: .inscenace s .datum "7. 12. po 19:30"
export function cinohernak(html, todayIso) {
  const $ = cheerio.load(html);
  const out = [];
  $(".inscenace").each((_, el) => {
    const c = $(el);
    const m = clean(c.find(".datum").first().text()).match(/(\d{1,2})\.\s*(\d{1,2})\.\s*\S+\s+(\d{1,2}[:.]\d{2})\s*(.*)$/);
    const title = clean(c.find("h4").first().text());
    if (!m || !title) return;
    out.push({ date: roll(+m[1], +m[2], todayIso), time: hhmm(m[3]), venue: "K", url: abs(c.find("h4 a").first().attr("href"), "https://cinoherniklub.cz/"), title, sub: clean(c.find("p strong").first().text()), tag: clean(m[4]) });
  });
  return out;
}

// Divadlo v Dlouhé: article.component__item
export function dlouha(html, todayIso) {
  const $ = cheerio.load(html);
  const out = [];
  $("article.component__item").each((_, el) => {
    const c = $(el);
    const m = clean(c.find(".component__bottom .component__date").first().text()).match(/(\d{1,2})\.\s*(\d{1,2})\.\s+(\d{1,2}[:.]\d{2})/);
    const title = clean(c.find("h2.component__label").first().text());
    if (!m || !title) return;
    const top = c.find(".component__top").first().clone();
    top.find(".component__date").remove();
    out.push({ date: roll(+m[1], +m[2], todayIso), time: hhmm(m[3]), venue: "L", url: abs(c.find("h2 a").first().attr("href"), "https://www.divadlovdlouhe.cz/"), title, sub: clean(c.find(".component__text strong").first().text()), tag: clean(top.text()) });
  });
  return out;
}

// Divadlo Pod Palmovkou: stránka měsíce /program/MM-RRRR, li s day_in_month / month_and_time / main_info
export function palmovka(html, todayIso) {
  const $ = cheerio.load(html);
  const out = [];
  $("li").each((_, el) => {
    const li = $(el);
    const dayEl = li.find('[class*="day_in_month"]').first();
    if (!dayEl.length) return;
    const d = parseInt(clean(dayEl.text()), 10);
    const mt = clean(li.find('[class*="month_and_time"]').first().text());
    const mon = monthNo(mt), t = hhmm(mt);
    const title = clean(li.find("h3").first().text());
    if (!d || !mon || !t || !title) return;
    out.push({ date: roll(d, mon, todayIso), time: t, venue: "P", url: abs(li.find('a[class*="main_info"]').first().attr("href"), "https://divadlopodpalmovkou.cz/"), title, sub: clean(li.find("h4").first().text()), tag: clean(li.find("p").first().text()) });
  });
  return out;
}

// Ypsilonka: .list--item, datum a čas v <b>, plakát v img.list--image
export function ypsilonka(html, todayIso) {
  const $ = cheerio.load(html);
  const out = [];
  $(".list--item").each((_, el) => {
    const c = $(el);
    const bs = c.find(".list--author b");
    const dm = clean($(bs[0]).text()).match(/(\d{1,2})\.\s*(\d{1,2})\./);
    const t = hhmm($(bs[1]).text());
    const title = clean(c.find(".list--title").first().text());
    if (!dm || !t || !title) return;
    out.push({ date: roll(+dm[1], +dm[2], todayIso), time: t, venue: "Y", url: abs(c.find(".list--title a").first().attr("href"), "https://www.ypsilonka.cz/"), title, sub: "", tag: "", img: abs(c.find("img.list--image").first().attr("src"), "https://www.ypsilonka.cz/") });
  });
  return out;
}

// La Fabrika: .programRow, datum a čas jsou v odkazu (…-2026-12-07-19-30-00)
export function fabrika(html) {
  const $ = cheerio.load(html);
  const out = [];
  $(".programRow").each((_, el) => {
    const c = $(el);
    const h = c.find("a.programRow-link").first().attr("href") || "";
    const m = h.match(/(\d{4})-(\d{2})-(\d{2})-(\d{2})-(\d{2})/);
    const title = clean(c.find(".programRow-content-title").first().text());
    if (!m || !title) return;
    out.push({ date: m[1] + "-" + m[2] + "-" + m[3], time: m[4] + ":" + m[5], venue: "F", url: abs(h, "https://www.lafabrika.cz/"), title, sub: clean(c.find(".programRow-content-subtitle").first().text()), tag: clean(c.find(".programRow-status-venue").first().text()), img: abs(c.find("img").first().attr("src"), "https://www.lafabrika.cz/") });
  });
  return out;
}

// Divadlo v Celetné: li.dvc-upcoming__item, jen scény Divadlo v Celetné a Klubovna
export function celetna(html, todayIso) {
  const $ = cheerio.load(html);
  const out = [];
  $("li.dvc-upcoming__item").each((_, el) => {
    const c = $(el);
    const stage = clean(c.find(".dvc-upcoming__stage").text());
    if (!/Divadlo v Celetné|Klubovna/i.test(stage)) return;
    const dm = clean(c.find(".dvc-upcoming__date").first().text()).match(/(\d{1,2})\.\s*(\d{1,2})\./);
    const t = hhmm(c.find(".dvc-upcoming__time").first().text());
    const a = c.find(".dvc-upcoming__name a").first();
    const title = clean(a.text());
    if (!dm || !t || !title) return;
    out.push({ date: roll(+dm[1], +dm[2], todayIso), time: t, venue: "C", url: abs(a.attr("href"), "https://divadlovceletne.cz/"), title, sub: "", tag: stage.replace(/MÍSTO\s*/i, "").replace(/SOUBOR\s*/i, "· ") });
  });
  return out;
}

// Ponec (Tanec Praha): .mkdf-event-list-item, jen večerní představení
export function ponec(html) {
  const $ = cheerio.load(html);
  const out = [];
  $(".mkdf-event-list-item").each((_, el) => {
    const c = $(el);
    const txt = clean(c.find(".mkdf-eli-title-holder").text());
    const m = txt.match(/(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})\s*-\s*(\d{1,2}:\d{2})/);
    const title = clean(c.find(".mkdf-eli-title").first().text());
    if (!m || !title) return;
    const t = hhmm(m[4]);
    if (t < "16:00") return;
    out.push({ date: m[3] + "-" + p2(m[2]) + "-" + p2(m[1]), time: t, venue: "N", url: abs(c.find(".mkdf-eli-title a").first().attr("href"), "https://divadloponec.cz/"), title, sub: clean(c.find("h6 strong").first().text()), tag: clean(txt.slice(txt.indexOf(m[0]) + m[0].length)) });
  });
  return out;
}

// Studio Alta: na úvodní straně article.compact-schedule-item (nejbližší termíny)
export function alta(html, todayIso) {
  const $ = cheerio.load(html);
  const out = [];
  $("article.compact-schedule-item").each((_, el) => {
    const c = $(el);
    const dm = clean(c.find(".compact-schedule-item__date").first().text()).match(/(\d{1,2})\.\s*(\d{1,2})\./);
    const t = hhmm(c.find(".compact-schedule-item__time").first().text());
    const a = c.find("h3 a").first();
    const title = clean(a.text());
    if (!dm || !t || !title) return;
    out.push({ date: roll(+dm[1], +dm[2], todayIso), time: t, venue: "T", url: abs(a.attr("href"), "https://studioalta.cz/"), title, sub: "", tag: c.find(".tag__text").map((_, x) => clean($(x).text())).get().join(" · "), img: abs(c.find("img").first().attr("src"), "https://studioalta.cz/") });
  });
  return out;
}

// Divadlo Disk: tabulka programu, <td> den v týdnu, datum "20.12.", čas, název
export function disk(html, todayIso) {
  const $ = cheerio.load(html);
  const out = [];
  $("tr").each((_, el) => {
    const tds = $(el).find("td");
    if (tds.length < 4) return;
    const dm = clean($(tds[1]).text()).match(/(\d{1,2})\.\s*(\d{1,2})\./);
    const t = hhmm($(tds[2]).text());
    const a = $(tds[3]).find("a").first();
    const title = clean(a.text());
    if (!dm || !t || !title) return;
    out.push({ date: roll(+dm[1], +dm[2], todayIso), time: t, venue: "I", url: abs(a.attr("href"), "https://www.divadlodisk.cz/"), title, sub: "", tag: "" });
  });
  return out;
}

// Vzlet (Vršovice): a.wpa9-event, den + zkratka měsíce, čas, název
export function vzlet(html, todayIso) {
  const $ = cheerio.load(html);
  const out = [];
  $("a.wpa9-event").each((_, el) => {
    const c = $(el);
    const dm = clean(c.find(".event-meta-date-day").first().text()).match(/^(\d{1,2})\s*(\D+)/);
    const t = hhmm(c.find(".event-meta-date-time").first().text());
    const title = clean(c.find(".event-title").first().text());
    if (!dm || !t || !title) return;
    const mon = monthNo(dm[2]);
    if (!mon || /^(Diskuze s tvůrci|Dramaturgický úvod)/i.test(title)) return;
    const cls = (c.attr("class") || "").split(/\s+/);
    const tag = [["divadlo", "divadlo"], ["vosto5", "VOSTO5"], ["rodinny-vzlet", "rodinné"], ["vzlet-talk", "talk"], ["koncert", "koncert"]].filter(([k]) => cls.includes(k)).map(([, v]) => v).join(" · ");
    out.push({ date: roll(+dm[1], mon, todayIso), time: t, venue: "S", url: c.attr("href") || "", title, sub: "", tag });
  });
  return out;
}

// Obecná stránka místa na GoOut: události jsou v JSON-LD (name, startDate, url, image)
export function goout(html, venue) {
  const $ = cheerio.load(html);
  const out = [];
  const fmt = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Prague", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  $('script[type="application/ld+json"]').each((_, el) => {
    let j;
    try { j = JSON.parse($(el).text()); } catch (e) { return; }
    for (const x of [].concat(j)) {
      if (!x || !x.startDate || !x.name || !/Event/.test(JSON.stringify(x["@type"] || ""))) continue;
      const d = new Date(x.startDate);
      if (isNaN(d)) continue;
      const p = fmt.format(d);
      const img = Array.isArray(x.image) ? x.image[0] : x.image;
      out.push({ date: p.slice(0, 10), time: p.slice(11, 16), venue, url: typeof x.url === "string" ? x.url : "", title: clean(x.name), sub: "", tag: "", img: typeof img === "string" ? img : "" });
    }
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
    if (i.date < todayIso) continue;
    const key = norm(i.title);
    if (!db.F[key]) db.F[key] = [i.title, i.sub];
    else if (i.sub && !db.F[key][1]) db.F[key][1] = i.sub;
    (db.U = db.U || {})[key] = i.url || db.U[key] || "";
    if (i.img && db.F[key][7] == null) db.F[key][7] = i.img;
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

// Doplní popis, plakát a tvůrce z detailu hry (obecně, bez ohledu na web). Každá hra se zkouší jen jednou.
const hostDesc = {};
async function genericDesc(url) {
  const o = new URL(url).origin;
  if (!(o in hostDesc)) {
    try {
      const $ = cheerio.load(await get(o + "/"));
      hostDesc[o] = clean($('meta[property="og:description"]').attr("content") || $('meta[name="description"]').attr("content") || "");
    } catch (e) { hostDesc[o] = ""; }
  }
  return hostDesc[o];
}

export async function details(db, limit = 200) {
  db.G = db.G || {};
  const todo = Object.keys(db.F).filter((k) => db.U && db.U[k] && db.G[k] !== 5 && (!db.F[k][2] || !db.F[k][1] || !db.F[k][7])).slice(0, limit);
  let i = 0, got = 0;
  async function worker() {
    while (i < todo.length) {
      const k = todo[i++];
      db.G[k] = 5;
      try {
        const $ = cheerio.load(await get(db.U[k]));
        const f = db.F[k];
        const meta = (s) => clean($(s).attr("content") || "");
        if (!f[7]) {
          let img = meta('meta[property="og:image"]') || meta('meta[name="twitter:image"]');
          if (!img) {
            const cand = $("img").filter((_, x) => !/alignleft|logo|icon/i.test($(x).attr("class") || "")).map((_, x) => [$(x).attr("data-src"), $(x).attr("data-lazy-src"), $(x).attr("data-original"), $(x).attr("src")].filter(Boolean)).get().flat().filter((u) => /upload|images|foto|plakat|\/\d{4}\/\d{2}\//i.test(u) && !/logo|icon|sprite|\.svg|facebook|instagram/i.test(u));
            img = (cand.find((u) => /hlavni|plakat|poster/i.test(u)) || cand[0] || "").replace(/-\d+x\d+(?=\.\w+$)/, "");
          }
          if (img) f[7] = new URL(img, db.U[k]).href;
        }
        $("script,style,nav,header,footer,noscript").remove();
        if (!f[2]) {
          let d = meta('meta[property="og:description"]') || (meta('meta[name="description"]').length >= 40 ? meta('meta[name="description"]') : "");
          if (d && (d === (await genericDesc(db.U[k])) || (db.B || []).includes(d))) d = "";
          if (!d) {
            const ps = $("p").map((_, x) => clean($(x).text())).get().filter((t) => t.length > 25 && t.length < 1200 && !/cookies|©|^Režie|^Hrají|Premiéra|vstupenk/i.test(t));
            const big = ps.filter((t) => t.length > 90).sort((a, b) => b.length - a.length)[0];
            const leaf0 = $("body *").contents().filter((_, n) => n.type === "text").map((_, n) => clean(n.data)).get().filter((t) => t.length > 90 && t.length < 900 && !/cookies|©|^Režie|^Hrají|vstupenk/i.test(t)).sort((a, b) => b.length - a.length)[0] || "";
            d = big || leaf0 || ps.slice(0, 4).join(" ");
            if (d.length < 60) d = "";
            if (!d) {
              const leaf = $("div,td,li,span,section").filter((_, x) => $(x).children().length === 0).map((_, x) => clean($(x).text())).get().filter((t) => t.length > 90 && t.length < 900 && !/cookies|©|^Režie|^Hrají|vstupenk/i.test(t));
              d = leaf.sort((a, b) => b.length - a.length)[0] || "";
            }
          }
          if (d) f[2] = d.slice(0, 600);
        }
        if (!f[1]) {
          $("br").replaceWith("\n");
          $("p,li,div,tr,h1,h2,h3,h4").append("\n");
          const txt = $("body").text();
          const pick = (re) => { const m = txt.match(re); return m ? clean(m[1]).replace(/[,;.]+$/, "") : ""; };
          const rez = pick(/^\s*Režie(?: a [a-zěščřžýáíé]+)?\s*[:\u2013-]?\s*([^\n]{2,100})$/im);
          const aut = pick(/^\s*(?:Autor|Autorka)\s*[:\u2013-]?\s*([^\n]{2,100})$/im) || pick(/^\s*(?:Text|Námět)\s*[:\u2013-]\s*([^\n]{2,100})$/im);
          const hra = pick(/^\s*(?:Hrají(?: a zpívají)?|Hraje|Obsazení)\s*[:\u2013-]?\s*([^\n]{2,120})$/im);
          const parts = [];
          if (rez) parts.push("režie: " + rez);
          if (aut) parts.push("autor: " + aut);
          if (hra) parts.push("hrají: " + hra);
          if (parts.length) f[1] = parts.join(" · ").slice(0, 160);
        }
        got++;
      } catch (e) {}
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  // popisy, které se opakují u více her, jsou obecný text webu
  const cnt = {};
  for (const k of Object.keys(db.F)) if (db.F[k][2]) cnt[db.F[k][2]] = (cnt[db.F[k][2]] || 0) + 1;
  for (const k of Object.keys(db.F)) {
    const dd = db.F[k][2];
    if (dd && cnt[dd] >= 3) {
      db.F[k][2] = "";
      db.G[k] = 0;
      db.B = db.B || [];
      if (!db.B.includes(dd)) db.B.push(dd);
    }
  }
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
    ["Dejvické divadlo", async () => dejvice(await get("https://www.dejvickedivadlo.cz/program"), t)],
    ["Činoherní klub", async () => cinohernak(await get("https://cinoherniklub.cz/divadlo/"), t)],
    ["Divadlo v Dlouhé", async () => dlouha(await get("https://www.divadlovdlouhe.cz/program/"), t)],
    ["Alfredvedvoře", async () => alfred(await get("https://www.alfredvedvore.cz/cs/program/"), t)],
    ["Pod Palmovkou", async () => { const o = []; for (const [mm, yy] of monthsFrom(t, 5)) { try { o.push(...palmovka(await get(`https://divadlopodpalmovkou.cz/program/${p2(mm)}-${yy}`), t)); } catch (e) {} } return o; }],
    ["La Fabrika", async () => fabrika(await get("https://www.lafabrika.cz/cs/program"))],
    ["Divadlo v Celetné", async () => celetna(await get("https://divadlovceletne.cz/program/"), t)],
    ["Ponec", async () => ponec(await get("https://divadloponec.cz/cs/events"))],
    ["Studio Alta", async () => alta(await get("https://studioalta.cz/"), t)],
    ["Divadlo Disk", async () => disk(await get("https://www.divadlodisk.cz/program"), t)],
    ["Divadlo Letí", async () => goout(await get("https://goout.net/cs/divadlo-leti/pzbhkpf/events/"), "E")],
    ["Vzlet", async () => vzlet(await get("https://vzlet.cz/program/"), t)],
    ["Ypsilonka", async () => { const o = []; for (const [mm] of monthsFrom(t, 6)) { try { o.push(...ypsilonka(await get(`https://www.ypsilonka.cz/program-a-nakup/mesic/${mm}`), t)); } catch (e) {} } return o; }],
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
  console.log("Detaily:", await details(db), await details(db));
  db.updated = new Date().toISOString();
  fs.writeFileSync(file, JSON.stringify(db));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
