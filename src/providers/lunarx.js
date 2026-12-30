// Proveedor LunarX (lunarx.cz) — API pública api.lunarx.cz:
//   GET /api/animes/vermillion/catalog?page=&perPage=   → catálogo AniList-based
//   GET /api/animes/vermillion/info?id=<anilistId>      → detalle
//   GET /api/animes/v2/vermillion/episodes?id=<id>      → episodios y proveedores
//   GET /api/animes/vermillion/sources?id=&host=&epNum=&type=sub|dub → fuentes
// La búsqueda usa la API pública de AniList (mismos ids que LunarX).
// Las URLs de fuentes de LunarX llegan cifradas para algunos hosts; si no son
// http(s) se captura el reproductor con kino.browser.capture.

const API = "https://api.lunarx.cz";
const SITE = "https://lunarx.cz";
const ANILIST = "https://graphql.anilist.co";
const UA = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36";
const log = (...a) => { try { kino.log("[juananime:lunarx]", ...a); } catch (e) {} };

const HEADERS = {
  "User-Agent": UA,
  Accept: "application/json",
  Origin: SITE,
  Referer: SITE + "/",
};

async function apiGet(path) {
  let r;
  try {
    r = await kino.fetch(API + path, { headers: HEADERS, timeoutMs: 10000 });
  } catch (e) {
    throw kino.error("unavailable", "LunarX no respondió: " + String((e && e.message) || e));
  }
  if (!r.ok) throw kino.error(r.status === 404 ? "not_found" : "unavailable", "LunarX HTTP " + r.status);
  try { return await r.json(); } catch (e) { throw kino.error("unavailable", "LunarX no devolvió JSON"); }
}

function mapCatalogItem(it) {
  const id = String(it.anilistId || it.id || "");
  if (!id) return null;
  const cover = it.coverImage || {};
  const poster = cover.extraLarge || cover.large || cover.medium || it.poster_url || undefined;
  const title = it.titleEnglish || it.titleRomaji || it.title || it.englishTitle || it.romajiTitle || "Sin título";
  const out = {
    id: "lx-" + id,
    ref: "s|" + id,
    title: String(title),
    kind: "series",
    poster: poster || undefined,
  };
  const alt = it.titleRomaji || it.romajiTitle;
  if (alt && alt !== title) out.originalTitle = String(alt);
  const year = it.seasonYear || it.year || (it.startDate && it.startDate.year);
  if (year) out.year = String(year);
  if (it.description || it.synopsis) out.overview = String(it.description || it.synopsis).slice(0, 2000);
  if (Array.isArray(it.genres)) out.genres = it.genres.slice(0, 5).map((g) => String(g).slice(0, 30));
  const score = Number(it.averageScore);
  if (score > 0 && score <= 100) out.rating = Math.round((score / 10) * 10) / 10;
  if (it.backdropUrl || it.bannerUrl) out.backdrop = it.backdropUrl || it.bannerUrl;
  return out;
}

export async function home() {
  const d = await apiGet("/api/animes/vermillion/catalog?page=1&perPage=30");
  const items = (d && d.data && Array.isArray(d.data.items) ? d.data.items : []).map(mapCatalogItem).filter(Boolean);
  const rows = [];
  if (items.length) rows.push({ id: "lx-catalog", title: "LunarX · Catálogo", items: items.slice(0, 30), ref: "b|catalog", genre: "anime" });
  if (!rows.length) throw kino.error("unavailable", "LunarX sin filas disponibles");
  return rows;
}

export async function browse(ref, cursor) {
  const page = Math.max(1, parseInt(cursor || "1", 10) || 1);
  const d = await apiGet("/api/animes/vermillion/catalog?page=" + page + "&perPage=30");
  const data = (d && d.data) || {};
  const items = (Array.isArray(data.items) ? data.items : []).map(mapCatalogItem).filter(Boolean).slice(0, 100);
  const out = { items };
  if (data.hasNextPage || (Number(data.currentPage) || page) < (Number(data.totalPages) || 0)) out.next = String(page + 1);
  return out;
}

export async function search(query) {
  const q = String((query && query.q) || "").trim();
  if (!q) return [];
  const gql = `query ($search: String) { Page(page: 1, perPage: 30) { media(search: $search, type: ANIME, sort: SEARCH_MATCH) { id title { romaji english } coverImage { large } startDate { year } seasonYear description(asHtml: false) genres averageScore episodes } } }`;
  let r;
  try {
    r = await kino.fetch(ANILIST, {
      method: "POST",
      headers: { "User-Agent": UA, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ query: gql, variables: { search: q } }),
      timeoutMs: 10000,
    });
  } catch (e) {
    throw kino.error("unavailable", "AniList no respondió: " + String((e && e.message) || e));
  }
  if (!r.ok) throw kino.error("unavailable", "AniList HTTP " + r.status);
  let data;
  try { data = await r.json(); } catch (e) { return []; }
  const media = (data && data.data && data.data.Page && data.data.Page.media) || [];
  return media.map((m) => mapCatalogItem(m)).filter(Boolean).slice(0, 60);
}

export async function episodes(ref) {
  const id = String(ref || "").replace(/^s\|/, "").replace(/^lx-/, "");
  if (!/^\d+$/.test(id)) throw kino.error("not_found", "LunarX: id inválido");
  const [infoRes, epsRes] = await Promise.allSettled([
    apiGet("/api/animes/vermillion/info?id=" + id),
    apiGet("/api/animes/v2/vermillion/episodes?id=" + id),
  ]);
  const info = infoRes.status === "fulfilled" ? infoRes.value : null;
  const rawEps = epsRes.status === "fulfilled" && epsRes.value && Array.isArray(epsRes.value.data) ? epsRes.value.data : [];
  let episodes = [];
  if (rawEps.length) {
    for (const ep of rawEps) {
      const num = parseInt(ep.number, 10);
      if (!Number.isInteger(num) || num < 1 || num > 99999) continue;
      const e = { season: 1, number: num, ref: "e|" + id + "|" + num };
      if (ep.title) e.title = String(ep.title);
      if (ep.img) e.still = String(ep.img);
      if (ep.description) e.overview = String(ep.description).slice(0, 2000);
      if (ep.airDate) e.airDate = String(ep.airDate).slice(0, 10);
      episodes.push(e);
    }
  }
  // Respaldo: si no hay lista de episodios, usar episodeCount/totalEpisodes del info.
  if (!episodes.length && info) {
    const total = parseInt(info.totalEpisodes || info.episodeCount || 0, 10) || 0;
    for (let n = 1; n <= Math.min(total, 5000); n++) episodes.push({ season: 1, number: n, ref: "e|" + id + "|" + n });
  }
  const seen = new Set();
  episodes = episodes.filter((e) => (seen.has(e.number) ? false : (seen.add(e.number), true)));
  if (!episodes.length) throw kino.error("not_found", "LunarX: sin episodios");
  episodes.sort((a, b) => a.number - b.number);

  const series = {};
  if (info) {
    const cover = info.coverImage || {};
    series.title = info.titleEnglish || info.englishTitle || info.titleRomaji || info.romajiTitle || undefined;
    series.poster = cover.extraLarge || cover.large || cover.medium || undefined;
    series.backdrop = info.backdropUrl || info.bannerUrl || undefined;
    series.overview = info.description || info.synopsis || undefined;
    if (Array.isArray(info.genres)) series.genres = info.genres.slice(0, 5);
    if (info.year) series.year = String(info.year);
    const score = Number(info.averageScore);
    if (score > 0 && score <= 100) series.rating = Math.round((score / 10) * 10) / 10;
  }
  return { series, episodes };
}

const HOSTS = ["beep", "nero", "yuki", "zen", "neko", "kami", "mizu", "zone", "doki", "nuri", "ozzy", "sora"];
const MEDIA_RE = /https?:\\?\/\\?\/[^\s"'<>\\)]+?\.(?:m3u8|mp4|mpd)(?:\?[^\s"'<>\\)]*)?/gi;
const mimeOf = (u) => (/\.m3u8/i.test(u) ? "application/x-mpegURL" : /\.mpd/i.test(u) ? "application/dash+xml" : "video/mp4");

async function sourcesFor(id, epNum, type) {
  for (const host of HOSTS) {
    try {
      const d = await apiGet("/api/animes/vermillion/sources?id=" + encodeURIComponent(id) + "&host=" + encodeURIComponent(host) + "&epNum=" + epNum + "&type=" + type);
      const data = (d && d.data) || d || {};
      const sources = Array.isArray(data.sources) ? data.sources : Array.isArray(d && d.sources) ? d.sources : [];
      const headers = data.headers || (d && d.headers) || null;
      const usable = sources.filter((s) => s && typeof s.url === "string");
      if (!usable.length) continue;
      const direct = usable.find((s) => /^https?:\/\//i.test(s.url));
      if (direct) return { url: direct.url, headers, source: usable, host };
      // Fuente cifrada: guardar referencia del host para la captura de navegador.
      return { encrypted: true, host };
    } catch (e) { /* probar siguiente host */ }
  }
  return null;
}

async function tryBrowser(pageUrl) {
  const cap = await kino.browser.capture(pageUrl, {
    timeoutMs: 18000,
    headers: { "User-Agent": UA, Referer: SITE + "/" },
  });
  const media = (cap && Array.isArray(cap.media) ? cap.media : []).filter((m) => m && m.url);
  media.sort((a, b) => (/\.m3u8/i.test(b.url) ? 1 : 0) - (/\.m3u8/i.test(a.url) ? 1 : 0));
  const m = media[0];
  if (!m) return null;
  return { url: m.url, mime: m.mime || mimeOf(m.url), headers: Object.assign({ Referer: pageUrl, "User-Agent": UA }, m.headers || {}), label: "LunarX (navegador)" };
}

export async function resolve(ref) {
  const parts = String(ref || "").replace(/^e\|/, "").split("|");
  const id = parts[0];
  const epNum = parseInt(parts[1], 10) || 1;
  if (!/^\d+$/.test(id)) throw kino.error("not_found", "LunarX: id inválido");

  const pageUrl = SITE + "/anime/" + id + "/1/" + epNum;
  const types = ["sub", "dub"];
  for (const type of types) {
    const found = await sourcesFor(id, epNum, type);
    if (!found) continue;
    if (found.url && /^https?:\/\//i.test(found.url)) {
      const headers = Object.assign({ "User-Agent": UA, Referer: SITE + "/" }, found.headers || {});
      return { url: found.url, mime: mimeOf(found.url), headers, label: "LunarX · " + found.host };
    }
    if (found.encrypted) log("fuente cifrada del host", found.host, "→ captura de navegador");
  }

  // Captura del reproductor de LunarX (las URLs de sus hosts llegan cifradas).
  try {
    const st = await tryBrowser(pageUrl);
    if (st) return st;
  } catch (e) { log("captura falló", String((e && e.message) || e)); }

  throw kino.error("unavailable", "LunarX: no se pudo obtener el video del episodio", {
    userMessage: "No pude obtener el video de LunarX para este episodio.",
  });
}
