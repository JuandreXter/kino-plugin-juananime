// Junta src/plugin.js + src/providers/*.js en un solo plugin.js (Kino carga un único archivo).
// Uso: node scripts/build.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = (p) => readFileSync(join(root, "src", p), "utf8");

const PROVIDERS = [
  ["animeyt", "providers/animeyt.js"],
  ["animed23", "providers/animed23.js"],
  ["anipm", "providers/anipm.js"],
  ["lunarx", "providers/lunarx.js"],
];

function bundleProvider(alias, file) {
  let code = src(file).replace(/^\/\/\/\s*<reference[^>]*>\s*$/gm, "");
  const names = [];
  code = code.replace(/^export\s+(async\s+)?function\s+([A-Za-z0-9_$]+)/gm, (_, asyncKw, name) => {
    names.push(name);
    return (asyncKw || "") + "function " + name;
  });
  if (/^export\s/m.test(code)) throw new Error(file + ": export no soportado por el build (solo export function)");
  return `// ---- proveedor ${alias} ----\nconst ${alias} = (() => {\n${code}\nreturn { ${names.join(", ")} };\n})();\n`;
}

let main = src("plugin.js")
  .replace(/^\/\/\/\s*<reference[^>]*>\s*$/gm, "")
  .replace(/^import\s+\*\s+as\s+\w+\s+from\s+["'][^"']+["'];?\s*$/gm, "");
if (/^import\s/m.test(main)) throw new Error("src/plugin.js: import no soportado por el build");

const parts = [
  "// GENERADO por scripts/build.mjs — no editar directamente; editar src/ y ejecutar `node scripts/build.mjs`.\n",
  ...PROVIDERS.map(([alias, file]) => bundleProvider(alias, file)),
  main,
];
const out = parts.join("\n");
if (out.length > 1024 * 1024) throw new Error("plugin.js supera 1 MB");
writeFileSync(join(root, "plugin.js"), out);
console.log("plugin.js generado:", out.length, "bytes");
