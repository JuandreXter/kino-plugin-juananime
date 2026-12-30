# JuanAnime — plugin de Kino con 4 fuentes

Un solo plugin (id `juananime`) que reúne anime de **AnimeYT**, **AnimeD23**, **Ani.pm** y **LunarX**.

## Cómo se unen las 4 webs

Kino carga **un único archivo** (`plugin.js`) y expone un solo contrato: `home`, `search`, `browse`,
`episodes` y `resolve`. Cada web se implementa como un **proveedor** aislado y un **agregador** los
combina:

| Fuente | Código | ref interna | id de item |
| --- | --- | --- | --- |
| AnimeYT (`animeyt.cc`) | `src/providers/animeyt.js` | `s|/tv/...`, `e|/...`, `x|/...` | `ayt-...` |
| AnimeD23 (`wvw.animed23.com`) | `src/providers/animed23.js` | `s|/anime/...`, `e|/<id>/capitulo/...` | `d23-...` |
| Ani.pm (`anipm.pk`) | `src/providers/anipm.js` | `s|<routeId>`, `e|<routeId>|<ep>` | `api-...` |
| LunarX (`lunarx.cz`) | `src/providers/lunarx.js` | `s|<anilistId>`, `e|<anilistId>|<ep>` | `lx-...` |

El agregador (`src/plugin.js`) hace 3 cosas:

1. **Prefija** cada `ref` con la fuente (`"ayt|"`, `"d23|"`, `"anipm|"`, `"lx|"`) y cada `id` con su
   prefijo, para que no choquen ids entre webs. Es lo que permite que la biblioteca y el progreso de
   Kino guarden títulos de las 4 fuentes sin mezclarse.
2. **Reparte** cada llamada de Kino (`episodes`, `browse`, `resolve`) a la fuente del prefijo.
3. **Fusiona** Home y búsqueda: llama a las 4 fuentes en paralelo, ignora las que fallan y quita
   duplicados por título. Hay ajustes (toggles) para encender/apagar cada fuente.

## Qué se verificó contra cada web (30-12-2026)

- **AnimeYT**: se reutilizó tu plugin `myne23/animeyt` completo (Home, búsqueda, episodios y resolve
  con MyTsumi/OK.ru/Bysekoze/Abyss/MEGA). Es la fuente más madura.
- **AnimeD23**: WordPress tema StreamD23. Se raspa `/anime/`, `/?s=`, `/anime/<slug>/` y
  `/<id>/capitulo/<slug>-ep-N/`; el episodio usa iframe `animed23.online/container.php?id=D23-...`
  (mismo patrón de contenedor que MyTsumi). Resolve: contenedor → media/OK.ru/genérico → navegador.
- **Ani.pm**: API JSON pública (`/api/anime/home-feed`, `/api/anime/catalog`,
  `/api/anime/search?q=`, `/api/anime/series/<routeId>`) verificada desde fuera. La página de
  reproducción es `/watch/<routeId>/<ep>` → `/anime/<routeId>/episode-<ep>`. El video se captura con
  `kino.browser.capture` (no hay URL directa en la API).
- **LunarX**: API `api.lunarx.cz` verificada: catálogo (`/api/animes/vermillion/catalog`), detalle
  (`/api/animes/vermillion/info`), episodios (`/api/animes/v2/vermillion/episodes`) y fuentes
  (`/api/animes/vermillion/sources`). La búsqueda usa AniList (mismos ids). Los hosts `beep`/`nero`/`yuki`
  devuelven la URL del `.m3u8` cifrada; esas fuentes caen a `kino.browser.capture` sobre
  `https://lunarx.cz/anime/<id>/1/<ep>`.

## Aviso importante: Cloudflare

`anipm.pk`, `wvw.animed23.com` y `animeyt.cc` responden con desafío de Cloudflare a peticiones
simples desde servidores (probado con `curl`: HTTP 403). En tu teléfono, el plugin AnimeYT ya
funcionó, así que `kino.fetch` desde la app puede pasar; si Ani.pm o AnimeD23 devuelven 403, el
proveedor lo informa como error `unavailable`. Para ver el HTML/JSON real de esas webs se usó un
lector externo solo durante la investigación.

## Pendiente de probar en el dispositivo

- `resolve` de Ani.pm, LunarX (fuentes cifradas), y AnimeD23 (probablemente el que mejor funcione).
- Si Cloudflare bloquea el fetch en la app para Ani.pm/AnimeD23, hay que agregar una caída a
  `kino.browser.page` (requiere `"browser": "pages"` en el manifiesto) o un proxy propio.
- Confirmar el host del CDN de cada fuente en `hosts` (ya se puso `streamHosts: "any"`, así que el
  video puede venir de cualquier servidor público).

## Desarrollo

```
node scripts/build.mjs      # genera plugin.js desde src/
node sdk/validate.mjs .     # valida manifiesto y archivo único
```

Repo publicado: `JuandreXter/kino-plugin-juananime`. En Kino, agrega el plugin desde esa URL de GitHub.
