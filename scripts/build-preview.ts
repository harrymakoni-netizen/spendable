/**
 * Packs the guided example into one HTML file that opens anywhere,
 * offline. Uses the same components and arithmetic as the site. Run after `pnpm build`.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { build } from "esbuild";
import { ROOT } from "./lib";


const chunks = path.join(ROOT, ".next/static/chunks");
const font = (name: string) => `data:font/woff2;base64,${readFileSync(path.join(ROOT, "src/fonts", name)).toString("base64")}`;
const css = readdirSync(chunks)
  .filter((f) => f.endsWith(".css"))
  .map((f) => readFileSync(path.join(chunks, f), "utf8"))
  .join("\n")
  .replace(/@font-face\s*\{[^}]*\}/g, "");

const entry = `
import { createRoot } from "react-dom/client";
import { Demo } from "@/components/demo/demo";
import { PageFrame } from "@/components/page-frame";
createRoot(document.getElementById("root")).render(<PageFrame app bleed><Demo phoneCode={null} /></PageFrame>);`;

const result = await build({
  stdin: { contents: entry, loader: "tsx", resolveDir: ROOT },
  bundle: true, write: false, minify: true, format: "iife", target: "es2022", jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  alias: { "@": path.join(ROOT, "src") },
  plugins: [{
    name: "links",
    setup(b) {
      b.onResolve({ filter: /^next\/link$/ }, () => ({ path: "link", namespace: "shim" }));
      b.onLoad({ filter: /.*/, namespace: "shim" }, () => ({ loader: "jsx", resolveDir: ROOT, contents: 'export default function Link({ href, ...rest }) { return <a href={"https://spendable-ten.vercel.app" + href} {...rest} />; }' }));
    },
  }],
});
const script = result.outputFiles[0]!.text.replace(/<\/script/g, "<\\/script");
mkdirSync(path.join(ROOT, "preview"), { recursive: true });
const file = path.join(ROOT, "preview/spendable-example.html");
writeFileSync(file, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Spendable example</title><style>
@font-face{font-family:GeologicaX;src:url(${font("geologica-latin-wght-normal.woff2")}) format("woff2");font-weight:100 900}
:root{--font-geologica:GeologicaX}
${css}</style></head><body><div id="root"></div><script>${script}</script></body></html>`);
console.info(`Wrote ${path.relative(ROOT, file)}`);
