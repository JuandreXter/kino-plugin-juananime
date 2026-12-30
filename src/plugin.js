/// <reference path="./kino.d.ts" />
// JuanAnime — un plugin de Kino que reúne 4 fuentes de anime:
//   ayt    → AnimeYT   (animeyt.cc)   proveedor completo portado del plugin AnimeYT
//   d23    → AnimeD23  (animed23.com) HTML del tema StreamD23 + contenedor animed23.online
//   anipm  → Ani.pm    (anipm.pk)     API JSON /api/anime/*
//   lx     → LunarX    (lunarx.cz)    API JSON api.lunarx.cz
//
// Cada proveedor devuelve sus propios items/refs. Este archivo los envuelve:
//   id  → "<src>-<id original>"
//   ref → "<src>|<ref original>"
// y al recibir una llamada de Kino vuelve a separar el prefijo antes de pasarla al proveedor.
// Así un solo plugin expone Home, búsqueda, "Ver más", episodios y resolve de las 4 webs.

import * as animeyt from "./providers/animeyt.js";
import * as animed23 from "./providers/animed23.js";
import * as anipm from "./providers/anipm.js";
import * as lunarx from "./providers/lunarx.js";

const log = (...a) => { try { kino.log("[juananime]", ...a); } catch (e) {} };

function setting(key, fallback) {
  try {
    if (typeof kino !== "undefined" && kino.config && typeof kino.config.get === "function") {
      const v = kino.config.get(key);
      if (v !== undefined && v !== null) return v;
    }
  } catch (e) {}
  return fallback;
}

function on(key) {
  const v = setting(key, true);
  return !(v === false || v === "false" || v === "off");
}

// Orden en que se muestran las fuentes y en que se fusionan los resultados.
const PROVIDERS = [
  { src: "ayt", name: "AnimeYT", key: "srcAnimeyt", mod: animeyt },
  { src: "d23", name: "AnimeD23", key: "srcAnimed23", mod: animed23 },
  { src: "anipm", name: "Ani.pm", key: "srcAnipm", mod: anipm },
  { src: "lx", name: "LunarX", key: "srcLunarx", mod: lunarx },
];

const active = () => PROVIDERS.filter((p) => on(p.key));
const bySrc = (src) => PROVIDERS.find((p) => p.src === src);

const ID_OK = /^[A-Za-z0-9._~-]{1,128}$/;
function safeId(src, id) {
  let s = String(id == null ? "" : id).replace(/[^A-Za-z0-9._~-]/g, "-");
  if (!s) s = "item";
  const full = src + "-" + s;
  if (full.length <= 128) return full;
  let h = 0;
  for (let i = 0; i < full.length; i++) h = (h * 31 + full.charCodeAt(i)) >>> 0;
  return full.slice(0, 110) + "-" + h.toString(36);
}

function wrapItem(src, it) {
  if (!it || typeof it !== "object") return it;
  const out = Object.assign({}, it, { id: safeId(src, it.id), ref: src + "|" + it.ref });
  return out;
}

function wrapRow(src, row) {
  if (!row || typeof row !== "object") return row;
  const items = Array.isArray(row.items) ? row.items.map((it) => wrapItem(src, it)) : [];
  if (!items.length) return null;
  const out = Object.assign({}, row, { id: safeId(src, "row-" + row.id), items });
  if (row.ref) out.ref = src + "|" + row.ref;
  return out;
}

function wrapEpisodes(src, res) {
  if (!res || typeof res !== "object" || !Array.isArray(res.episodes)) return res;
  const out = Object.assign({}, res);
  out.episodes = res.episodes.map((ep) => Object.assign({}, ep, { ref: src + "|" + ep.ref }));
  if (Array.isArray(res.seasons)) {
    out.seasons = res.seasons.map((s) => Object.assign({}, s, { ref: src + "|" + s.ref }));
  }
  return out;
}

function wrapStream(src, st) {
  if (!st || typeof st !== "object") return st;
  const out = Object.assign({}, st);
  if (Array.isArray(st.alternatives)) {
    out.alternatives = st.alternatives.map((alt) => {
      if (alt && typeof alt === "object" && typeof alt.ref === "string" && !alt.ref.startsWith(src + "|")) {
        return Object.assign({}, alt, { ref: src + "|" + alt.ref });
      }
      return alt;
    });
  }
  return out;
}

function splitRef(ref) {
  const s = String(ref || "");
  const i = s.indexOf("|");
  if (i <= 0) return null;
  const src = s.slice(0, i);
  const inner = s.slice(i + 1);
  if (!bySrc(src) || !inner) return null;
  return { src, inner, provider: bySrc(src) };
}

function normTitle(s) {
  return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

// ---------- Home ----------
export async function home() {
  const provs = active();
  if (!provs.length) return [];
  const settled = await Promise.allSettled(provs.map((p) => p.mod.home()));
  const rows = [];
  settled.forEach((r, i) => {
    const p = provs[i];
    if (r.status !== "fulfilled" || !Array.isArray(r.value)) {
      log("home falló en", p.src, String((r.reason && r.reason.message) || r.reason || ""));
      return;
    }
    for (const row of r.value) {
      const w = wrapRow(p.src, row);
      if (w) rows.push(w);
    }
  });
  return rows.slice(0, 20);
}

// ---------- Browse ("Ver más") ----------
export async function browse(ref, cursor) {
  const r = splitRef(ref);
  if (!r) throw kino.error("not_found", "ref desconocido");
  const page = await r.provider.mod.browse(r.inner, cursor);
  if (!page || !Array.isArray(page.items)) return { items: [] };
  const out = { items: page.items.map((it) => wrapItem(r.src, it)) };
  if (page.next) out.next = page.next;
  return out;
}

// ---------- Search ----------
export async function search(query) {
  const q = Object.assign({}, query || {});
  if (!String(q.q || "").trim()) return [];
  const provs = active();
  if (!provs.length) return [];
  // No se pagina la búsqueda combinada: se pide la primera página de cada fuente.
  q.cursor = null;
  const settled = await Promise.allSettled(provs.map((p) => p.mod.search(q)));
  const seen = new Set();
  const out = [];
  settled.forEach((r, i) => {
    const p = provs[i];
    if (r.status !== "fulfilled") {
      log("search falló en", p.src, String((r.reason && r.reason.message) || r.reason || ""));
      return;
    }
    const list = Array.isArray(r.value) ? r.value : (r.value && Array.isArray(r.value.items) ? r.value.items : []);
    for (const it of list) {
      const w = wrapItem(p.src, it);
      if (!w || !w.title) continue;
      const key = normTitle(w.title) + "|" + (w.kind || "");
      if (seen.has(w.id) || seen.has(key)) continue;
      seen.add(w.id);
      seen.add(key);
      out.push(w);
    }
  });
  return out.slice(0, 100);
}

// ---------- Episodes ----------
export async function episodes(ref) {
  const r = splitRef(ref);
  if (!r) throw kino.error("not_found", "ref desconocido");
  const res = await r.provider.mod.episodes(r.inner);
  return wrapEpisodes(r.src, res);
}

// ---------- Resolve ----------
export async function resolve(ref, options) {
  const r = splitRef(ref);
  if (!r) throw kino.error("not_found", "ref desconocido");
  const st = await r.provider.mod.resolve(r.inner, options);
  return wrapStream(r.src, st);
}

// ---------- Categories (tiles) ----------
export async function categories() {
  const tiles = [];
  for (const p of active()) {
    if (typeof p.mod.categories !== "function") continue;
    try {
      const list = await p.mod.categories();
      if (!Array.isArray(list)) continue;
      for (const t of list) {
        if (!t || !t.ref) continue;
        tiles.push({ id: safeId(p.src, "cat-" + (t.id || t.title)), title: p.name + " · " + t.title, ref: p.src + "|" + t.ref });
      }
    } catch (e) { log("categories falló en", p.src, String(e)); }
  }
  return tiles;
}
