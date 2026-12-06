// Doplní do data.json plakáty, herce, synopse (TMDB) a hodnocení RT/Metacritic (OMDb).
// Klíče se berou jen z proměnných prostředí (GitHub Secrets), nikdy ne z kódu.
import fs from "node:fs";

const TMDB = process.env.TMDB_API_KEY;
const OMDB = process.env.OMDB_API_KEY;
if (!TMDB) { console.error("Chybí TMDB_API_KEY"); process.exit(1); }

const file = "data.json";
const db = JSON.parse(fs.readFileSync(file, "utf8"));
const IMG = "https://image.tmdb.org/t/p/w342";
const missing = (t) => !t || /nepodařilo|chybí/i.test(t);

async function get(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(r.status + " " + url.replace(/api_key=[^&]+/, "api_key=***"));
  return r.json();
}

// pole filmu: [název, podtitulek, synopse, shoda, viděno, herci, [rt, mc], plakát]
let done = 0;
for (const [key, f] of Object.entries(db.F)) {
  const needPoster = !f[7];
  const needRatings = !f[6] || (f[6][0] == null && f[6][1] == null);
  if (!needPoster && !needRatings && !missing(f[2]) && f[5]) continue;
  try {
    const year = ((f[1] || "").match(/\b(19|20)\d{2}\b/) || [])[0];
    const q = encodeURIComponent(f[0].split(":")[0]);
    let s = await get(`https://api.themoviedb.org/3/search/movie?api_key=${TMDB}&language=cs-CZ&query=${q}` + (year ? `&year=${year}` : ""));
    if (!s.results?.length && year) s = await get(`https://api.themoviedb.org/3/search/movie?api_key=${TMDB}&language=cs-CZ&query=${q}`);
    const hit = s.results?.[0];
    if (!hit) { console.log("bez shody:", f[0]); continue; }

    const d = await get(`https://api.themoviedb.org/3/movie/${hit.id}?api_key=${TMDB}&language=cs-CZ&append_to_response=credits,external_ids`);
    if (d.poster_path) f[7] = IMG + d.poster_path;
    if (missing(f[2])) {
      let ov = d.overview;
      if (!ov) { const en = await get(`https://api.themoviedb.org/3/movie/${hit.id}?api_key=${TMDB}&language=en-US`); ov = en.overview; }
      if (ov) f[2] = ov;
    }
    if (!f[5] && d.credits?.cast?.length) f[5] = d.credits.cast.slice(0, 4).map((c) => c.name).join(", ");
    if (!f[1] || f[1] === "") {
      const dir = d.credits?.crew?.find((c) => c.job === "Director")?.name;
      if (dir) f[1] = dir + (d.release_date ? " · " + d.release_date.slice(0, 4) : "");
    }

    const imdb = d.external_ids?.imdb_id;
    if (OMDB && imdb && needRatings) {
      const o = await get(`https://www.omdbapi.com/?apikey=${OMDB}&i=${imdb}`);
      const rt = o.Ratings?.find((r) => r.Source === "Rotten Tomatoes")?.Value;
      const mc = o.Metascore && o.Metascore !== "N/A" ? Number(o.Metascore) : null;
      f[6] = [rt ? parseInt(rt, 10) : null, mc];
    }
    done++;
    console.log("ok:", f[0]);
  } catch (e) {
    console.error("chyba:", f[0], e.message);
  }
  await new Promise((r) => setTimeout(r, 250));
}

db.updated = new Date().toISOString();
fs.writeFileSync(file, JSON.stringify(db));
console.log("Hotovo, doplněno filmů:", done);
