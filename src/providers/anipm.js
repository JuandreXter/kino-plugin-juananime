// Proveedor Ani.pm (anipm.pk) — API JSON pública listada en su robots.txt:
//   /api/anime/home-feed, /api/anime/catalog, /api/anime/search?q=,
//   /api/anime/latest-episodes, /api/anime/series/<routeId>
// Los streams se obtienen de la página de reproducción (embed de terceros);
// si no hay URL directa en el HTML se usa kino.browser.capture como último recurso.

const BASE = "https://anipm.pk";
const UA = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36";
const log = (...a) => { try { kino.log("[juananime:anipm]", ...a); } catch (e) {} };

function abs(path) {
  if (!path) return undefined;
  try { return new URL(path, BASE + "/").toString(); } catch (e) { return undefined; }
}

async function getJson(path) {
  const url = abs(path);
  let r;
  try {
    r = await kino.fetch(url, {
      headers: { "User-Agent": UA, Accept: "application/json", Referer: BASE + "/" },
      timeoutMs: 9000,
    });
  } catch (e) {
    throw kino.error("unavailable", "Ani.pm no respondió: " + String((e && e.message) || e));
  }
  if (r.status === 403) throw kino.error("unavailable", "Ani.pm bloqueó la petición (Cloudflare)");
  if (!r.ok) throw kino.error(r.status === 404 ? "not_found" : "unavailable", "Ani.pm HTTP " + r.status);
  try { return await r.json(); } catch (e) { throw kino.error("unavailable", "Ani.pm no devolvió JSON"); }
}

async function getText(url, headers) {
  return kino.fetch(url, {
    headers: Object.assign({ "User-Agent": UA, "Accept-Language": "es-ES,es;q=0.9", Referer: BASE + "/" }, headers || {}),
    timeoutMs: 10000,
  });
}

function routeOf(it) {
  if (it.routeId) return String(it.routeId);
  if (it.slug) return String(it.slug);
  return it.id != null ? String(it.id) : "";
}

function mapItem(it) {
  const route = routeOf(it);
  const isMovie = /^movie$/i.test(String(it.type || ""));
  const out = {
    id: "api-" + (it.source || "s") + "-" + (it.id != null ? it.id : route),
    ref: "s|" + route,
    title: String(it.title || it.native || route || "Sin título"),
    kind: isMovie ? "movie" : "series",
    poster: typeof it.poster === "string" ? abs(it.poster) : undefined,
  };
  if (it.banner) out.backdrop = abs(it.banner);
  if (it.year) out.year = String(it.year);
  if (it.synopsis) out.overview = String(it.synopsis).slice(0, 2000);
  if (it.score) { const n = Number(it.score); if (n > 0 && n <= 10) out.rating = n; }
  if (Array.isArray(it.genres)) out.genres = it.genres.slice(0, 5).map((g) => String(g).slice(0, 30));
  if (Array.isArray(it.studios) && it.studios.length) out.badges = [String(it.studios[0]).slice(0, 20)];
  if (it.anilistId) { const n = Number(it.anilistId); if (Number.isInteger(n) && n > 0) out.ids = { anilist: n }; }
  if (it.adult === true) out.adult = true;
  return out;
}

function mapItems(list) {
  const seen = new Set();
  const out = [];
  for (const it of Array.isArray(list) ? list : []) {
    if (!it || !routeOf(it)) continue;
    const m = mapItem(it);
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    out.push(m);
  }
  return out;
}

export async function home() {
  const rows = [];
  const [feedRes, latestRes, catalogRes] = await Promise.allSettled([
    getJson("/api/anime/home-feed"),
    getJson("/api/anime/latest-episodes"),
    getJson("/api/anime/catalog?page=1&limit=30"),
  ]);

  if (feedRes.status === "fulfilled" && feedRes.value && feedRes.value.feed && typeof feedRes.value.feed === "object") {
    const titles = {
      spotlight: "Destacados",
      trending: "Tendencias",
      popular: "Populares",
      top: "Mejor valorados",
      "top-rated": "Mejor valorados",
      latest: "Recién añadidos",
      recent: "Recién añadidos",
      upcoming: "Próximos estrenos",
      airing: "En emisión",
    };
    let n = 0;
    for (const [key, val] of Object.entries(feedRes.value.feed)) {
      const slug = String(key).split("/").filter(Boolean).pop() || key;
      const list = val && Array.isArray(val.items) ? val.items : Array.isArray(val) ? val : [];
      const items = mapItems(list).slice(0, 24);
      if (!items.length) continue;
      rows.push({ id: "api-feed-" + slug, title: titles[slug] || "Ani.pm · " + slug, items, genre: "anime" });
      if (++n >= 8) break;
    }
  }

  if (latestRes.status === "fulfilled" && latestRes.value && Array.isArray(latestRes.value.items)) {
    const items = mapItems(latestRes.value.items).slice(0, 30);
    if (items.length) rows.push({ id: "api-latest", title: "Ani.pm · Últimos episodios", items, genre: "anime" });
  }

  if (catalogRes.status === "fulfilled" && catalogRes.value && Array.isArray(catalogRes.value.items)) {
    const items = mapItems(catalogRes.value.items).slice(0, 30);
    if (items.length) rows.push({ id: "api-catalog", title: "Ani.pm · Catálogo", items, ref: "b|/api/anime/catalog", genre: "anime" });
  }

  if (!rows.length) throw kino.error("unavailable", "Ani.pm sin filas disponibles");
  return rows;
}

export async function browse(ref, cursor) {
  const inner = String(ref || "").replace(/^b\|/, "");
  const page = Math.max(1, parseInt(cursor || "1", 10) || 1);
  const isCatalog = /catalog/.test(inner) || inner === "";
  const data = isCatalog
    ? await getJson("/api/anime/catalog?page=" + page + "&limit=30")
    : await getJson("/api/anime/catalog?page=" + page + "&limit=30");
  const items = mapItems(data && data.items).slice(0, 100);
  const out = { items };
  if (data && (data.hasNextPage || (Number(data.page) || page) < (Number(data.lastPage) || 0))) out.next = String(page + 1);
  return out;
}

export async function search(query) {
  const q = String((query && query.q) || "").trim();
  if (!q) return [];
  const data = await getJson("/api/anime/search?q=" + encodeURIComponent(q));
  const list = data && (Array.isArray(data.items) ? data.items : Array.isArray(data.data) ? data.data : []);
  return mapItems(list).slice(0, 60);
}

export async function episodes(ref) {
  const route = String(ref || "").replace(/^s\|/, "");
  if (!route) throw kino.error("not_found", "Ani.pm: serie sin id");
  const d = await getJson("/api/anime/series/" + encodeURIComponent(route));
  if (!d || !Array.isArray(d.episodes)) throw kino.error("not_found", "Ani.pm: serie no encontrada");
  const episodes = [];
  const seen = new Set();
  for (const ep of d.episodes) {
    const num = parseInt(ep.number != null ? ep.number : ep.epNumber, 10);
    if (!Number.isInteger(num) || num < 1 || num > 99999 || seen.has(num)) continue;
    seen.add(num);
    const e = { season: 1, number: num, ref: "e|" + route + "|" + num };
    if (ep.title) e.title = String(ep.title);
    if (ep.thumbnail) e.still = abs(ep.thumbnail);
    if (ep.description) e.overview = String(ep.description).slice(0, 2000);
    if (ep.airDate) e.airDate = String(ep.airDate).slice(0, 10);
    episodes.push(e);
  }
  episodes.sort((a, b) => a.number - b.number);
  const series = { title: d.title || undefined, poster: d.poster ? abs(d.poster) : undefined, backdrop: d.banner ? abs(d.banner) : undefined, overview: d.synopsis || undefined };
  if (d.genres) series.genres = Array.isArray(d.genres) ? d.genres.slice(0, 5) : undefined;
  if (d.year) series.year = String(d.year);
  if (d.score) { const n = Number(d.score); if (n > 0 && n <= 10) series.rating = n; }
  return { series, episodes };
}

// --- Resolve ---
const MEDIA_RE = /https?:\\?\/\\?\/[^\s"'<>\\)]+?\.(?:m3u8|mp4|mpd)(?:\?[^\s"'<>\\)]*)?/gi;
const unesc = (s) => String(s).replace(/\\\//g, "/").replace(/\\u0026/gi, "&").replace(/\\u002F/gi, "/");
const mimeOf = (u) => (/\.m3u8/i.test(u) ? "application/x-mpegURL" : /\.mpd/i.test(u) ? "application/dash+xml" : "video/mp4");

function unpackAll(text) {
  const out = [];
  const re = /eval\(function\(p,a,c,k,e,d\)\{[\s\S]*?\}\('([\s\S]*?)',(\d+),(\d+),'([\s\S]*?)'\.split\('\|'\)/g;
  let m;
  while ((m = re.exec(text))) {
    try {
      const a = parseInt(m[2], 10); let c = parseInt(m[3], 10); const k = m[4].split("|");
      const enc = (n) => (n < a ? "" : enc(Math.floor(n / a))) + ((n = n % a) > 35 ? String.fromCharCode(n + 29) : n.toString(36));
      const d = {}; while (c--) d[enc(c)] = k[c] || enc(c);
      out.push(m[1].replace(/\\'/g, "'").replace(/\b\w+\b/g, (w) => (d[w] !== undefined ? d[w] : w)));
    } catch (e) {}
  }
  return out;
}

function harvest(html) {
  const t = unesc(html || "");
  const all = t + "\n" + unpackAll(t).join("\n");
  const media = [...new Set((all.match(MEDIA_RE) || []).map(unesc))];
  const embeds = [...new Set((all.match(/https?:\/\/[^\s"'<>\\)]+/g) || []).map(unesc))].filter(
    (u) => !/\.(png|jpe?g|gif|webp|svg|css|js|ico|woff2?|m3u8|mp4|mpd)(\?|$)/i.test(u) &&
      /(embed|\/e\/|\/v\/|player|video|iframe|ok\.ru|container\.php)/i.test(u) &&
      !/(google|gstatic|googletagmanager|facebook|twitter|cloudflare|anipm\.pk|w3\.org|schema\.org)/i.test(u)
  );
  return { media, embeds };
}

async function tryBrowser(url, referer) {
  const cap = await kino.browser.capture(url, {
    timeoutMs: 16000,
    headers: { "User-Agent": UA, Referer: referer || BASE + "/" },
  });
  const media = (cap && Array.isArray(cap.media) ? cap.media : []).filter((m) => m && m.url);
  media.sort((a, b) => (/\.m3u8/i.test(b.url) ? 1 : 0) - (/\.m3u8/i.test(a.url) ? 1 : 0));
  const m = media[0];
  if (!m) return null;
  return {
    url: m.url,
    mime: m.mime || mimeOf(m.url),
    headers: Object.assign({ Referer: url, "User-Agent": UA }, m.headers || {}),
    label: "Ani.pm (navegador)",
  };
}

export async function resolve(ref) {
  const inner = String(ref || "");
  const parts = inner.replace(/^e\|/, "").split("|");
  const route = parts[0];
  const epNum = parseInt(parts[1], 10) || 1;
  if (!route) throw kino.error("not_found", "Ani.pm: episodio sin ruta");

  const watchUrl = BASE + "/watch/" + encodeURIComponent(route) + "/" + epNum;
  const pageUrl = BASE + "/anime/" + encodeURIComponent(route) + "/episode-" + epNum;
  log("resolve", route, "ep", epNum);

  let html = "";
  try {
    const r = await getText(watchUrl);
    if (r.ok) html = await r.text();
  } catch (e) { log("watch fetch falló", String((e && e.message) || e)); }

  // 1) URL de medio directa en el HTML (poco común, pero gratis si está).
  if (html) {
    const h = harvest(html);
    const direct = h.media.find((u) => /\.m3u8/i.test(u)) || h.media[0];
    if (direct) {
      return { url: direct, mime: mimeOf(direct), headers: { Referer: pageUrl, "User-Agent": UA }, label: "Ani.pm" };
    }
  }

  // 2) Navegador oculto sobre la página del episodio: captura el m3u8/mp4 del player embebido.
  try {
    const st = await tryBrowser(pageUrl, watchUrl);
    if (st) return st;
  } catch (e) { log("browser episode falló", String((e && e.message) || e)); }

  // 3) Último intento en la URL de watch (redirecciona a la página canónica).
  try {
    const st = await tryBrowser(watchUrl, BASE + "/");
    if (st) return st;
  } catch (e) { log("browser watch falló", String((e && e.message) || e)); }

  throw kino.error("unavailable", "Ani.pm: no se pudo capturar el video del episodio", {
    userMessage: "No pude obtener el video de Ani.pm para este episodio.",
  });
}
