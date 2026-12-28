// Stáhne program pražských kin a sloučí ho do data.json.
// Když scraper některého kina selže nebo nic nenajde, program tohoto kina zůstane beze změny.
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import * as cheerio from "cheerio";

const UA = "Mozilla/5.0 (compatible; KamDnesVecer/1.0; osobni-appka)";
const MIN_TIME = "17:00";
const easter = y => { const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),mo=Math.floor((h+l-7*m+114)/31),da=((h+l-7*m+114)%31)+1; return new Date(Date.UTC(y,mo-1,da)); };
const isoD = d => d.toISOString().slice(0,10);
const FIXED_HOL = ["01-01","05-01","05-08","07-05","07-06","09-28","10-28","11-17","12-24","12-25","12-26"];
const isFree = date => { const [y,m,d]=date.split("-").map(Number); const wd=new Date(Date.UTC(y,m-1,d)).getUTCDay(); if(wd===0||wd===6) return true; if(FIXED_HOL.includes(date.slice(5))) return true; const e=easter(y); const gf=new Date(e); gf.setUTCDate(e.getUTCDate()-2); const em=new Date(e); em.setUTCDate(e.getUTCDate()+1); return date===isoD(gf)||date===isoD(em); };
const minTime = date => isFree(date) ? "00:00" : MIN_TIME;
const MONTHS = { ledna: 1, února: 2, března: 3, dubna: 4, května: 5, června: 6, července: 7, srpna: 8, září: 9, října: 10, listopadu: 11, prosince: 12 };

const p2 = (n) => String(n).padStart(2, "0");
export const pragueToday = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Prague", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export function isoFrom(day, month, today) {
  let y = +today.slice(0, 4);
  const cand = `${y}-${p2(month)}-${p2(day)}`;
  if ((new Date(cand) - new Date(today)) / 864e5 < -90) y++;
  return `${y}-${p2(month)}-${p2(day)}`;
}

const dm = (s) => {
  const m = (s || "").match(/(\d{1,2})\.\s*(\d{1,2})\./);
  return m ? [+m[1], +m[2]] : null;
};
const hhmm = (s) => {
  const m = (s || "").match(/(\d{1,2})[:.](\d{2})/);
  return m ? `${p2(m[1])}:${m[2]}` : null;
};
const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
const decode = (s) => {
  let t = s || "";
  for (let i = 0; i < 2; i++) t = cheerio.load("<p>" + t + "</p>").text();
  return clean(t);
};

async function get(url) {
  const r = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "cs,en;q=0.8" }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.text();
}

// ---------- scrapery ----------

// Světozor, Aero, Bio Oko, Lucerna, Přítomnost: stejný web, každé promítání má JSON-LD
async function cms(url, cin) {
  const $ = cheerio.load(await get(url));
  const out = [];
  $(".program__info-row").each((_, el) => {
    const row = $(el);
    const raw = row.find("script").first().text();
    let start, name, director, desc, dur;
    try {
      const j = JSON.parse(raw);
      start = j.startDate; name = j.name; director = j.director; desc = j.description; dur = j.duration;
    } catch {
      start = (raw.match(/"startDate":\s*"([^"]+)"/) || [])[1];
      name = (raw.match(/"name":\s*"([^"]+)"/) || [])[1];
    }
    if (!start || !name) return;
    const tag = row.find(".program__tag").map((_, t) => clean($(t).text())).get().filter(Boolean).join(", ");
    out.push({ date: start.slice(0, 10), time: start.slice(11, 16), cin, title: decode(name), tag, info: { director: Array.isArray(director) ? director.join(", ") : director, desc: decode(desc), dur } });
  });
  return out;
}

async function pilotu(today) {
  const $ = cheerio.load(await get("https://kinopilotu.cz/"));
  const days = $(".days .day").map((_, e) => clean($(e).text())).get();
  const out = [];
  $("div.swiper-slide.event").each((i, s) => {
    const m = (days[i] || "").match(/(\d{1,2})\.\s*([^\s\d]+)/);
    const mon = m && MONTHS[m[2].toLowerCase()];
    if (!mon) return;
    const date = isoFrom(+m[1], mon, today);
    $(s).find("li").each((_, li) => {
      const time = hhmm($(li).find("em").first().text());
      const title = clean($(li).find("strong").first().text());
      if (time && title) out.push({ date, time, cin: "P", title, tag: "", info: {} });
    });
  });
  return out;
}

async function kavalirka(today) {
  const $ = cheerio.load(await get("https://www.kinokavalirka.cz/"));
  const out = [];
  $(".page__program-item").each((_, el) => {
    const d = dm($(el).find(".page__program-term").first().text());
    const time = hhmm($(el).find(".page__program-hours").first().text());
    const title = clean($(el).find(".page__program-name").first().text());
    const tag = clean($(el).find(".page__program-tags").first().text());
    if (d && time && title) out.push({ date: isoFrom(d[0], d[1], today), time, cin: "K", title, tag, info: {} });
  });
  return out;
}

async function kino35(today) {
  const $ = cheerio.load(await get("https://kino35.ifp.cz/cz/"));
  const out = [];
  let date = null;
  $("table.prog-list tr").each((_, tr) => {
    const row = $(tr);
    if (row.hasClass("header")) {
      const d = dm(row.text());
      date = d ? isoFrom(d[0], d[1], today) : null;
      return;
    }
    const time = hhmm(row.find("td.time").text());
    const title = clean(row.find("td.name").text());
    const tag = clean(row.find("td.icons").text());
    if (date && time && title) out.push({ date, time, cin: "35", title, tag, info: {} });
  });
  return out;
}

async function edison(today) {
  const $ = cheerio.load(await get("https://edisonfilmhub.cz/program"));
  const out = [];
  let date = null;
  $(".program_cont .line").each((_, el) => {
    const line = $(el);
    const day = line.find(".day").first();
    if (day.length) {
      const d = dm(day.text());
      date = d ? isoFrom(d[0], d[1], today) : null;
      return;
    }
    const time = hhmm(line.find(".cas").first().text());
    const title = clean(line.find("a.title").first().text());
    let tag = clean(line.find(".desc").first().text());
    if (tag.length > 40) tag = "";
    if (date && time && title) out.push({ date, time, cin: "E", title, tag, info: {} });
  });
  return out;
}

const addDays = (iso, n) => new Date(new Date(iso + "T12:00:00Z").getTime() + n * 864e5).toISOString().slice(0, 10);

// Atlas: dnešek je na stránce, další dny se dotahují po týdnech přes ajax_get_program.php
async function atlas(today) {
  const out = [];
  const $0 = cheerio.load(await get("https://www.kinoatlaspraha.cz/"));
  $0("div.program_highlight div.line").each((_, el) => {
    const line = $0(el);
    const time = hhmm(line.find(".program_date .time").first().text());
    const title = clean(line.find(".title a").first().text());
    const tag = clean(line.find(".tags .tag").map((_, t) => $0(t).text()).get().join(", "));
    if (time && title) out.push({ date: today, time, cin: "T", title, tag, info: {} });
  });
  let from = today;
  for (let i = 0; i < 4; i++) {
    const url = "https://www.kinoatlaspraha.cz/ajax_get_program.php?date=" + encodeURIComponent(from + " 23:59:00") + "&lang=cz&tag=&location=&searchtext=";
    const $ = cheerio.load(await get(url));
    let date = null, maxDate = from;
    $(".line").each((_, el) => {
      const line = $(el);
      if (line.hasClass("date")) {
        const t = clean(line.text());
        if (/^dnes$/i.test(t)) date = today;
        else if (/^zítra$/i.test(t)) date = addDays(today, 1);
        else { const d = dm(t); date = d ? isoFrom(d[0], d[1], today) : null; }
        if (date && date > maxDate) maxDate = date;
        return;
      }
      if (!line.hasClass("event") || !date) return;
      const time = hhmm(line.find(".time").first().text());
      const title = clean(line.find(".title a").first().text());
      const tag = clean(line.find(".tags .tag.language").map((_, t) => $(t).text()).get().join(", "));
      if (time && title) out.push({ date, time, cin: "T", title, tag, info: {} });
    });
    if (maxDate <= from) break;
    from = maxDate;
  }
  return out;
}

async function ponrepo(today) {
  const $ = cheerio.load(await get("https://nfa.cz/cs/kino-ponrepo/program/program"));
  const out = [];
  $(".event-group").each((_, g) => {
    const m = clean($(g).find("h2").first().text()).match(/(\d{1,2})\/(\d{1,2})/);
    if (!m) return;
    const date = isoFrom(+m[1], +m[2], today);
    $(g).find(".event-item--main-list").each((_, it) => {
      const time = hhmm($(it).find(".event-item__date").first().text());
      const title = clean($(it).find(".event-item__title").first().text());
      if (time && title) out.push({ date, time, cin: "N", title, tag: "", info: {} });
    });
  });
  return out;
}

async function dlabacov() {
  const j = JSON.parse(await get("https://dlabacov.cz/wp-json/bitterend/v1/events/list?language=cs"));
  const out = [];
  for (const [y, months] of Object.entries(j.data || {}))
    for (const [mo, days] of Object.entries(months))
      for (const [key, evs] of Object.entries(days)) {
        const [d, m2] = key.split(".").map(Number);
        const date = `${y}-${p2(m2 || mo)}-${p2(d)}`;
        for (const ev of evs) {
          const time = hhmm(ev.time);
          if (time && ev.name) out.push({ date, time, cin: "D", title: clean(ev.name), tag: (ev.audio || []).join(", "), info: {} });
        }
      }
  return out;
}

// Evald: web je v Next.js, termíny jsou v datech na stránce každé akce
async function evald() {
  const home = cheerio.load(await get("https://www.evald.cz/"));
  const links = new Map();
  home('a[href^="/akce/"]').each((_, a) => {
    const href = home(a).attr("href");
    if (!links.has(href)) links.set(href, clean(home(a).text()));
  });
  const fmt = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Prague", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  const re = /"names":\{"en":(?:null|"[^"]*"),"sk":(?:null|"[^"]*"),"cs":(?:null|"([^"]*)")[^}]*\},"startsAt":"([^"]+)"/g;
  const out = [];
  for (const [href, linkTitle] of links) {
    try {
      const html = (await get("https://www.evald.cz" + href)).replace(/\\"/g, '"');
      let m;
      while ((m = re.exec(html))) {
        const [date, time] = fmt.format(new Date(m[2])).split(" ");
        out.push({ date, time, cin: "V", title: m[1] || linkTitle, tag: "", info: {} });
      }
    } catch { /* jedna akce navíc nevadí */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  return out;
}

export const SOURCES = (today) => [
  ["Světozor", () => cms("https://www.kinosvetozor.cz/cs/program/", "S")],
  ["Aero", () => cms("https://www.kinoaero.cz/cs/program", "A")],
  ["Bio Oko", () => cms("https://www.biooko.net/", "O")],
  ["Lucerna", () => cms("https://www.kinolucerna.cz/", "L")],
  ["Přítomnost", () => cms("https://www.kinopritomnost.cz/", "R")],
  ["Kino Pilotů", () => pilotu(today)],
  ["Kavalírka", () => kavalirka(today)],
  ["Kino 35", () => kino35(today)],
  ["Edison Filmhub", () => edison(today)],
  ["Atlas", () => atlas(today)],
  ["Ponrepo", () => ponrepo(today)],
  ["Dlabačov", () => dlabacov()],
  ["Evald", () => evald()],
];

// ---------- sloučení ----------

export const norm = (s) =>
  (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");

const PREFIX = /^(kino seniorů|céčko|bio senior|bio junior|předpremiéra|filmové dopoledne|kino dětem)\s*:\s*/i;

export function parseTitle(raw) {
  let t = clean(raw);
  let tag = "";
  t = t.replace(PREFIX, "");
  t = t.replace(/\(([^)]*)\)/g, (_, x) => { if (/english|angl|tit/i.test(x)) tag = clean(x); return ""; });
  t = clean(t);
  if (t.length > 3 && t === t.toUpperCase()) t = t.charAt(0) + t.slice(1).toLowerCase();
  return { title: t, tag };
}

function minutes(dur) {
  const m = (dur || "").match(/PT(?:(\d+)H)?(?:(\d+)M)?/);
  return m ? (+m[1] || 0) * 60 + (+m[2] || 0) : 0;
}

export function merge(db, screenings, today) {
  const idx = new Map();
  const addIdx = (k, f) => {
    idx.set(norm(f[0]), k);
    const parts = f[0].split(":");
    if (parts.length > 1) idx.set(norm(parts.slice(1).join(":")), k);
  };
  for (const [k, f] of Object.entries(db.F)) addIdx(k, f);

  const newKey = (title) => {
    let base = norm(title).slice(0, 24) || "film";
    let k = base, n = 2;
    while (db.F[k]) k = base + n++;
    return k;
  };

  const rows = [];
  const replaced = new Set();
  for (const s of screenings) {
    if (s.date < today || s.time < minTime(s.date)) continue;
    const { title, tag: extra } = parseTitle(s.title);
    if (!title) continue;
    const cands = [title, title.split(":").slice(1).join(":")].filter(Boolean).map(norm);
    let key = cands.map((c) => idx.get(c)).find(Boolean);
    if (!key) {
      key = newKey(title);
      const bits = [];
      if (s.info.director) bits.push(s.info.director);
      const m = minutes(s.info.dur);
      if (m) bits.push(m + " min");
      db.F[key] = [title, bits.join(" · "), (s.info.desc || "").slice(0, 600), 0, 0, ""];
      addIdx(key, db.F[key]);
    }
    const tag = [s.tag, extra].filter(Boolean).join(", ");
    rows.push({ date: s.date, time: s.time, cin: s.cin, key, tag });
    replaced.add(s.cin);
  }

  const D = {};
  for (const [d, arr] of Object.entries(db.D)) {
    if (d < today) continue;
    D[d] = arr.filter((e) => !replaced.has(e[1]));
  }
  const seen = new Set();
  for (const r of rows) {
    const id = [r.date, r.time, r.cin, r.key].join("|");
    if (seen.has(id)) continue;
    seen.add(id);
    (D[r.date] = D[r.date] || []).push([r.time, r.cin, r.key, r.tag]);
  }
  for (const d of Object.keys(D)) {
    if (!D[d].length) delete D[d];
    else D[d].sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  }
  db.D = Object.fromEntries(Object.entries(D).sort(([a], [b]) => a.localeCompare(b)));

  const used = new Set(Object.values(db.D).flat().map((e) => e[2]));
  for (const k of Object.keys(db.F)) if (!used.has(k)) delete db.F[k];
  return { replaced: [...replaced], count: rows.length };
}

async function main() {
  const file = "data.json";
  const db = JSON.parse(fs.readFileSync(file, "utf8"));
  const today = pragueToday();
  const all = [];
  for (const [name, fn] of SOURCES(today)) {
    try {
      const r = await fn();
      console.log(`${name}: ${r.length} promítání`);
      all.push(...r);
    } catch (e) {
      console.error(`${name}: chyba (${e.message}), nechávám původní program`);
    }
  }
  const res = merge(db, all, today);
  console.log("Sloučeno:", res.count, "promítání, kina:", res.replaced.join(" "));
  db.updated = new Date().toISOString();
  fs.writeFileSync(file, JSON.stringify(db));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
