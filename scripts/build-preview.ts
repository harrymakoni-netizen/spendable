/**
 * Packs the home page and guided example into one HTML file that opens anywhere,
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
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import Home from "@/app/page";
import { Demo } from "@/components/demo/demo";
import { Page } from "@/components/ui";

function Note() {
  return <Page narrow><div className="grid gap-5 pt-10"><h1 className="text-[clamp(1.8rem,5vw,2.6rem)]">This part needs the full site</h1>
    <p>This file holds the home page and the guided example. Payouts and activity need a server and test-network keys.</p>
    <div><a href="#/demo" className="btn btn-primary">Try a payday</a></div></div></Page>;
}
function App() {
  const [at, setAt] = useState(location.hash.slice(1) || "/");
  useEffect(() => { const go = () => { setAt(location.hash.slice(1) || "/"); scrollTo(0, 0); }; addEventListener("hashchange", go); return () => removeEventListener("hashchange", go); }, []);
  return at === "/" ? <Home /> : at === "/demo" ? <Page><Demo /></Page> : <Note />;
}
createRoot(document.getElementById("root")).render(<App />);`;

const result = await build({
  stdin: { contents: entry, loader: "tsx", resolveDir: ROOT },
  bundle: true, write: false, minify: true, format: "iife", target: "es2022", jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  alias: { "@": path.join(ROOT, "src") },
  plugins: [{
    name: "links",
    setup(b) {
      b.onResolve({ filter: /^next\/link$/ }, () => ({ path: "link", namespace: "shim" }));
      b.onLoad({ filter: /.*/, namespace: "shim" }, () => ({ loader: "jsx", resolveDir: ROOT, contents: 'export default function Link({ href, ...rest }) { return <a href={"#" + href} {...rest} />; }' }));
    },
  }],
});
const script = result.outputFiles[0]!.text.replace(/<\/script/g, "<\\/script");
mkdirSync(path.join(ROOT, "preview"), { recursive: true });
const file = path.join(ROOT, "preview/spendable-example.html");
writeFileSync(file, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Spendable example</title><style>
@font-face{font-family:BesleyX;src:url(${font("besley-latin-wght-normal.woff2")}) format("woff2");font-weight:400 900}
@font-face{font-family:HankenX;src:url(${font("hanken-grotesk-latin-wght-normal.woff2")}) format("woff2");font-weight:100 900}
:root{--font-besley:BesleyX;--font-hanken:HankenX}
${css}</style></head><body><div id="root"></div><script>${script}</script></body></html>`);
console.info(`Wrote ${path.relative(ROOT, file)}`);
