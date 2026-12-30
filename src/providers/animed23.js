// Proveedor AnimeD23 (wvw.animed23.com) — WordPress, tema "StreamD23".
// Catálogo: /anime/ (y /anime/page/N/), búsqueda: /?s=, serie: /anime/<slug>/,
// episodio: /<postId>/capitulo/<slug>-ep-N/ → iframe animed23.online/container.php?id=D23-...
// El contenedor se resuelve con el mismo patrón que AnimeYT (videoTabs / embeds / OK.ru /
// media directo) y kino.browser.capture como último recurso.

const BASE = "https://wvw.animed23.com";
const UA = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36";
const log = (...a) => { try { kino.log("[juananime:d23]", ...a); } catch (e) {} };

const ENT = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ", hellip: "…", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”" };
function dec(s) {
  return String(s == null ? "" : s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(parseInt(n, 10)))
    .replace(/&([a-z]+);/gi, (m, n) => (ENT[n.toLowerCase()] !== undefined ? ENT[n.toLowerCase()] : m));
}
const clean = (s) => dec(String(s || "").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
const unesc = (s) => dec(String(s).replace(/\\\//g, "/").replace(/\\u0026/gi, "&").replace(/\\u002F/gi, "/"));
const absUrl = (u, base) => { try { return new URL(dec(u), base || BASE + "/").toString(); } catch (e) { return ""; } };
const pathOf = (u) => { try { const x = new URL(u, BASE + "/"); return x.pathname + x.search; } catch (e) { return ""; } };
const attr = (tag, name) => {
  const m = new RegExp("\\b" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i").exec(tag);
  return m ? dec(m[1] != null ? m[1] : m[2] != null ? m[2] : m[3]) : "";
};
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } };
const mimeOf = (u) => (/\.m3u8/i.test(u) ? "application/x-mpegURL" : /\.mpd/i.test(u) ? "application/dash+xml" : "video/mp4");

function itemId(slug) {
  let id = String(slug).replace(/[^A-Za-z0-9._~-]/g, "-");
  if (id.length > 120) {
    let h = 0;
    for (let i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) >>> 0;
    id = id.slice(0, 100) + "-" + h.toString(36);
  }
  return id;
}

async function get(pathOrUrl, headers) {
  const url = absUrl(pathOrUrl);
  let r;
  try {
    r = await kino.fetch(url, {
      headers: Object.assign({ "User-Agent": UA, "Accept-Language": "es-ES,es;q=0.9", Referer: BASE + "/" }, headers || {}),
      timeoutMs: 10000,
    });
  } catch (e) {
    throw kino.error("unavailable", "AnimeD23 no respondió: " + String((e && e.message) || e));
  }
  if (r.status === 403) throw kino.error("unavailable", "AnimeD23 bloqueó la petición (Cloudflare)");
  if (!r.ok) throw kino.error(r.status === 404 ? "not_found" : "unavailable", "AnimeD23 HTTP " + r.status);
  return r.text();
}

// ---------- tarjetas ----------
const ANCHOR = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
function firstImg(inner) {
  const re = /<img\b[^>]*>/gi; let m;
  while ((m = re.exec(inner))) {
    for (const n of ["data-src", "data-lazy-src", "data-original", "src"]) {
      const v = attr(m[0], n);
      if (v && !/^data:/i.test(v)) return absUrl(v);
    }
  }
  return "";
}
function imgAlt(inner) { const m = /<img\b[^>]*>/i.exec(inner); return m ? clean(attr(m[0], "alt")) : ""; }
const humanize = (s) => String(s).replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

function parseCards(html) {
  const titles = new Map();
  let hm; const hre = /<h[1-5][^>]*>\s*<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  while ((hm = hre.exec(html))) {
    const p = pathOf(attr(hm[1], "href")).split("#")[0].split("?")[0];
    const t = clean(hm[2]);
    if (t && !titles.has(p)) titles.set(p, t);
  }
  const bySlug = new Map();
  let m; ANCHOR.lastIndex = 0;
  while ((m = ANCHOR.exec(html))) {
    const p = pathOf(attr(m[1], "href")).split("#")[0].split("?")[0];
    const mm = /^\/anime\/([^/]+)\/?$/.exec(p);
    if (!mm) continue;
    const slug = mm[1];
    if (/^(page|genre|tag|category|season)$/i.test(slug)) continue;
    const inner = m[2];
    const it = bySlug.get(slug) || { slug, path: "/anime/" + slug + "/" };
    const img = firstImg(inner);
    if (img && !it.poster) it.poster = img;
    const alt = imgAlt(inner);
    if (alt && !it.alt) it.alt = alt;
    const txt = clean(inner);
    if (txt) it.text = (it.text ? it.text + " " : "") + txt;
    bySlug.set(slug, it);
  }
  const out = [];
  for (const it of bySlug.values()) {
    const title = titles.get(it.path) || titles.get(it.path.replace(/\/$/, "")) || it.alt || humanize(it.slug);
    const txt = it.text || "";
    const rm = /(?:★|\/)\s*(\d+(?:[.,]\d+)?)\s*(?:\/\s*10)?/.exec(txt);
    const item = { slug: it.slug, path: it.path, title, poster: it.poster || undefined };
    if (rm) { const n = parseFloat(rm[1].replace(",", ".")); if (n > 0 && n <= 10) item.rating = n; }
    const badges = [];
    if (/\bLat\b/i.test(txt)) badges.push("Latino");
    if (/\bSub\b/i.test(txt)) badges.push("Sub");
    if (/\b(Completado|Finalizado)\b/i.test(txt)) badges.push("Completo");
    if (badges.length) item.badges = badges.slice(0, 3);
    out.push(item);
  }
  return out;
}

function toItem(c) {
  const it = { id: itemId(c.slug), ref: "s|" + c.path, title: c.title, kind: "series", poster: c.poster };
  if (c.rating) it.rating = c.rating;
  if (c.badges) it.badges = c.badges;
  return it;
}

function sectionByHeading(html, label) {
  const re = /<h([1-6])\b[^>]*>[\s\S]*?<\/h\1>/gi;
  const headings = []; let m;
  while ((m = re.exec(html))) headings.push({ level: Number(m[1]), start: m.index, end: re.lastIndex, text: clean(m[0]) });
  const norm = (v) => String(v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const want = norm(label);
  const h = headings.find((x) => norm(x.text).includes(want));
  if (!h) return "";
  const next = headings.find((x) => x.start > h.start && x.level <= h.level);
  return html.slice(h.end, next ? next.start : html.length);
}

// ---------- home ----------
export async function home() {
  const [h, cat] = await Promise.all([
    get("/").catch(() => ""),
    get("/anime/").catch(() => ""),
  ]);
  const rows = [];
  const push = (id, title, cards, ref, genre) => {
    const items = (cards || []).map(toItem);
    if (items.length) rows.push({ id, title, items: items.slice(0, 30), ref, genre: genre || "anime" });
  };
  const latest = parseCards(sectionByHeading(h, "Últimos episodios") || sectionByHeading(h, "Episodios"));
  push("d23-latest", "AnimeD23 · Últimos episodios", latest);
  const estrenos = parseCards(sectionByHeading(h, "En emisión") || sectionByHeading(h, "Estrenos"));
  push("d23-airing", "AnimeD23 · En emisión", estrenos);
  push("d23-catalog", "AnimeD23 · Catálogo", parseCards(cat), "b|catalog");
  if (!rows.length) push("d23-home", "AnimeD23 · Inicio", parseCards(h), "b|catalog");
  if (!rows.length) throw kino.error("unavailable", "AnimeD23 sin filas disponibles");
  return rows;
}

// ---------- browse ----------
export async function browse(ref, cursor) {
  const page = Math.max(1, parseInt(cursor || "1", 10) || 1);
  const url = page > 1 ? "/anime/page/" + page + "/" : "/anime/";
  const html = await get(url);
  const items = parseCards(html).map(toItem).slice(0, 100);
  const out = { items };
  if (new RegExp("/page/" + (page + 1) + "/").test(html) || (items.length && page === 1)) out.next = String(page + 1);
  return out;
}

// ---------- search ----------
export async function search(query) {
  const q = String((query && query.q) || "").trim();
  if (!q) return [];
  const html = await get("/?s=" + encodeURIComponent(q));
  const cards = parseCards(html).map(toItem);
  const seen = new Set();
  return cards.filter((it) => (seen.has(it.id) ? false : (seen.add(it.id), true))).slice(0, 60);
}

// ---------- episodes ----------
export async function episodes(ref) {
  const path = String(ref || "").replace(/^s\|/, "") || "/";
  const html = await get(path);
  const eps = [];
  const seen = new Set();
  let m; ANCHOR.lastIndex = 0;
  while ((m = ANCHOR.exec(html))) {
    const p = pathOf(attr(m[1], "href")).split("#")[0].split("?")[0];
    const mm = /^\/(\d+)\/capitulo\/([^/]+)\/?$/.exec(p);
    if (!mm || seen.has(p)) continue;
    const slug = mm[2];
    const nm = /(?:-ep-|-capitulo-|-cap-)(\d+)(?:-(\d+))?/i.exec(slug);
    const num = nm ? parseInt(nm[1], 10) : eps.length + 1;
    if (!Number.isInteger(num) || num < 1 || num > 99999) continue;
    seen.add(p);
    const ep = { season: 1, number: num, ref: "e|" + p };
    const txt = clean(m[2]);
    if (txt) ep.title = txt;
    const img = firstImg(m[2]);
    if (img) ep.still = img;
    eps.push(ep);
  }
  if (!eps.length) throw kino.error("not_found", "AnimeD23: sin episodios publicados");
  eps.sort((a, b) => a.number - b.number);
  const og = (n) => {
    const r = new RegExp("<meta[^>]+property=[\"']og:" + n + "[\"'][^>]*content=[\"']([^\"']*)", "i").exec(html) ||
      new RegExp("<meta[^>]+content=[\"']([^\"']*)[\"'][^>]+property=[\"']og:" + n + "[\"']", "i").exec(html);
    return r ? dec(r[1]) : "";
  };
  const genres = []; const gre = /\/genres\/[^"']+["'][^>]*>([^<]+)</gi; let gm;
  while ((gm = gre.exec(html)) && genres.length < 5) { const g = clean(gm[1]); if (g && !genres.includes(g)) genres.push(g); }
  return {
    series: { title: og("title") || undefined, poster: og("image") || undefined, overview: og("description") || undefined, genres },
    episodes: eps,
  };
}

// ---------- resolve ----------
const MEDIA_RE = /https?:\\?\/\\?\/[^\s"'<>\\)]+?\.(?:m3u8|mp4|mpd)(?:\?[^\s"'<>\\)]*)?/gi;
function unpackAll(text) {
  const out = [];
  const re = /eval\(function\(p,a,c,k,e,d\)\{[\s\S]*?\}\('([\s\S]*?)',(\d+),(\d+),'([\s\S]*?)'\.split\('\|'\)/g; let m;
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
function harvest(text) {
  const t = unesc(text || "");
  const all = t + "\n" + unpackAll(t).join("\n");
  const media = [...new Set((all.match(MEDIA_RE) || []).map((u) => unesc(u)))];
  const urls = [...new Set((all.match(/https?:\/\/[^\s"'<>\\)]+/g) || []).map(unesc))];
  const embeds = urls.filter((u) => !/\.(png|jpe?g|gif|webp|svg|css|js|ico|woff2?|m3u8|mp4|mpd)(\?|$)/i.test(u) &&
    !/(google|gstatic|googletagmanager|facebook|twitter|cloudflare|jquery|fonts\.|wp\.com|animed23\.(com|online)|w3\.org|schema\.org)/i.test(hostOf(u)) &&
    /(embed|\/e\/|\/v\/|player|video|iframe|ok\.ru)/i.test(u));
  return { media, embeds };
}

async function resolveOk(url, referer) {
  const id = (/(?:videoembed|video)\/(\d+)/.exec(url) || [])[1];
  if (!id) throw kino.error("not_found", "ok.ru sin id");
  const r = await kino.fetch("https://ok.ru/videoembed/" + id, { headers: { "User-Agent": UA, Referer: referer || BASE + "/" }, timeoutMs: 9000 });
  const html = await r.text();
  const m = /data-options="([^"]+)"/.exec(html);
  if (!m) throw kino.error("unavailable", "ok.ru sin data-options");
  const opts = JSON.parse(dec(m[1]));
  let meta = opts.flashvars && opts.flashvars.metadata;
  if (typeof meta === "string") meta = JSON.parse(meta);
  if (!meta) throw kino.error("unavailable", "ok.ru sin metadata");
  const headers = { Referer: "https://ok.ru/", "User-Agent": UA };
  const vids = (meta.videos || []).filter((v) => v.url);
  const hls = meta.hlsManifestUrl || meta.hlsMasterPlaylistUrl || meta.ondemandHls;
  const mp4s = vids.map((v) => ({ url: v.url, mime: "video/mp4", headers, label: "OK.ru " + v.name }));
  if (hls) return { url: hls, mime: "application/x-mpegURL", headers, label: "OK.ru HLS", alternatives: mp4s.slice(0, 4) };
  if (mp4s.length) return { url: mp4s[0].url, mime: "video/mp4", headers, label: mp4s[0].label, alternatives: mp4s.slice(1, 4) };
  throw kino.error("unavailable", "ok.ru sin fuentes");
}

/** Extrae servidores del contenedor (videoTabs o data-player-url o media directo). */
function containerServers(html, base) {
  const out = { media: [], embeds: [] };
  const source = unesc(html || "");
  const tabsMatch = /(?:const|let|var)\s+videoTabs\s*=\s*(\[[\s\S]*?\])\s*;/i.exec(source);
  if (tabsMatch) {
    try {
      const tabs = JSON.parse(tabsMatch[1]);
      for (const tab of tabs) {
        if (!tab || !tab.url) continue;
        const url = absUrl(tab.url, base);
        if (!/^https?:\/\//i.test(url)) continue;
        if (tab.is_mp4 === true || /\.(?:mp4|m3u8|mpd|webm)(?:$|[?#])/i.test(url)) {
          if (!out.media.includes(url)) out.media.push(url);
        } else if (!out.embeds.includes(url)) out.embeds.push(url);
      }
    } catch (e) { log("videoTabs parse falló", String((e && e.message) || e)); }
  }
  const tags = source.match(/<(?:button|a|iframe|source)\b[^>]*>/gi) || [];
  for (const tag of tags) {
    for (const n of ["data-player-url", "src", "data-src", "data-url"]) {
      const raw = attr(tag, n);
      if (!raw) continue;
      const url = absUrl(raw, base);
      if (!/^https?:\/\//i.test(url)) continue;
      if (/\.(?:mp4|m3u8|mpd|webm)(?:$|[?#])/i.test(url)) { if (!out.media.includes(url)) out.media.push(url); }
      else if (/(embed|\/e\/|\/v\/|player|video|iframe|ok\.ru|abyssplayer)/i.test(url) && !/animed23\.(com|online)\/(wp-|container\.php)/i.test(url)) {
        if (!out.embeds.includes(url)) out.embeds.push(url);
      }
    }
  }
  return out;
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
  return { url: m.url, mime: m.mime || mimeOf(m.url), headers: Object.assign({ Referer: url, "User-Agent": UA }, m.headers || {}), label: "AnimeD23 (navegador)" };
}

export async function resolve(ref) {
  const path = String(ref || "").replace(/^e\|/, "");
  const pageUrl = absUrl(path);
  const html = await get(path);
  // iframes/reproductores en la página del episodio
  const containers = [];
  const embeds = [];
  const tagRe = /<(?:iframe|a|button|source)\b[^>]*>/gi; let m;
  const source = unesc(html);
  while ((m = tagRe.exec(source))) {
    for (const n of ["src", "data-src", "data-url", "data-href", "href"]) {
      const raw = attr(m[0], n);
      if (!raw) continue;
      const u = absUrl(raw, pageUrl);
      if (!/^https?:\/\//i.test(u)) continue;
      if (/animed23\.online\/container\.php/i.test(u) || /\/container\.php\?id=/i.test(u)) { if (!containers.includes(u)) containers.push(u); }
      else if (/(embed|\/e\/|\/v\/|player|video|iframe|ok\.ru|abyssplayer)/i.test(u) && !/(google|gstatic|facebook|twitter|youtube|youtu\.be|wp\.com|animed23\.com)/i.test(hostOf(u)) && !/\.(png|jpe?g|gif|webp|svg|css|js|ico|woff2?)(\?|$)/i.test(u)) {
        if (!embeds.includes(u)) embeds.push(u);
      }
    }
  }
  log("episodio", pageUrl, "containers", containers.length, "embeds", embeds.length);

  const candidates = [];
  for (const c of containers.slice(0, 2)) {
    const open = c + (c.includes("?") ? "&" : "?") + "open=1";
    try {
      const chtml = await get(open, { Referer: pageUrl });
      const found = containerServers(chtml, open);
      // Enriquecer con URLs sueltas del HTML/JS del contenedor.
      const h = harvest(chtml);
      found.media.push(...h.media);
      found.embeds.push(...h.embeds.filter((u) => /ok\.ru|abyssplayer|bysekoze|bysesukior|n1mwq/i.test(hostOf(u)) || /\.(m3u8|mp4)/i.test(u)));
      found.media.forEach((u) => candidates.push({ url: u, media: true }));
      found.embeds.forEach((u) => candidates.push({ url: u }));
      log("contenedor", c.replace(/id=.*/, "id=…"), "media", found.media.length, "embeds", found.embeds.length);
    } catch (e) { log("contenedor falló", String((e && e.message) || e)); }
  }
  embeds.forEach((u) => candidates.push({ url: u }));

  const prio = (c) => {
    const h = hostOf(c.url);
    if (c.media) return 5;
    if (/(^|\.)ok\.ru$/.test(h)) return 15;
    if (/abyssplayer\.com$/.test(h)) return 40;
    if (/mega\.(nz|io)$/.test(h)) return 50;
    return 30;
  };
  candidates.sort((a, b) => prio(a) - prio(b));

  const lazy = [];
  for (const c of candidates) {
    const h = hostOf(c.url);
    if (/abyssplayer\.com$/i.test(h)) {
      // AbyssPlayer se ofrece solo como alternativa manual (resolutor externo).
      lazy.push({ label: "AbyssPlayer", ref: "v|" + c.url });
      continue;
    }
    if (/mega\.(nz|io)$/i.test(h)) {
      lazy.push({ label: "MEGA", ref: "v|" + c.url });
      continue;
    }
    try {
      if (c.media) return { url: c.url, mime: mimeOf(c.url), headers: { Referer: pageUrl, "User-Agent": UA }, label: hostOf(c.url) || "AnimeD23", alternatives: lazy.length ? lazy : undefined };
      if (/(^|\.)ok\.ru$/.test(h)) {
        const st = await resolveOk(c.url, pageUrl);
        if (lazy.length) st.alternatives = (st.alternatives || []).concat(lazy).slice(0, 8);
        return st;
      }
      const r = await kino.fetch(c.url, { headers: { "User-Agent": UA, Referer: pageUrl }, timeoutMs: 9000 });
      const body = await r.text();
      const hfound = harvest(body);
      const direct = hfound.media.find((u) => /\.m3u8/i.test(u)) || hfound.media[0];
      if (direct) {
        const st = { url: direct, mime: mimeOf(direct), headers: { Referer: c.url, "User-Agent": UA }, label: hostOf(c.url) || "Servidor" };
        if (lazy.length) st.alternatives = lazy.slice(0, 8);
        return st;
      }
    } catch (e) { log("fuente falló", hostOf(c.url), String((e && e.message) || e)); }
  }

  // Navegador oculto sobre el contenedor y luego sobre la página del episodio.
  for (const u of containers.concat([pageUrl])) {
    try {
      const st = await tryBrowser(u, pageUrl);
      if (st) return st;
    } catch (e) { log("captura falló", String((e && e.message) || e)); }
  }
  throw kino.error("unavailable", "AnimeD23: no se pudo extraer el video", {
    userMessage: "No pude obtener el video de AnimeD23 para este episodio.",
  });
}
