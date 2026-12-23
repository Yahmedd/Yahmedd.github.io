// Builds the English and French home pages from src/page.html, with charts drawn from the project CSV files.
// The pages ship no JavaScript. Text is written once as [[English||French]], so the two pages cannot drift apart.
// Usage: node tools/build.mjs   (the project repos must sit next to this one)
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const path = (p) => fileURLToPath(new URL("../" + p, import.meta.url));
const read = (p) => readFileSync(path(p), "utf8").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const sha = (s) => "sha256-" + createHash("sha256").update(s, "utf8").digest("base64");

function csv(file) {
  const text = read("../" + file);
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift();
  return rows.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

const WORDS = {
  en: {
    levels: { Full: "Full", Partial: "Partial", Gap: "Gap" }, covered: (a, b) => `${a} of ${b} fully covered`,
    coverage: (n) => `One square per requirement, ${n} in total. A gap is something ISO 27001 does not ask for, so it needs its own process or document.`,
    numbers: "See the numbers", framework: "Framework", total: "Total", domain: "Domain", now: "Today", target: "Target",
    maturity: (n, s) => `Velmora Payments, a fictional company. Maturity from 0 to 5 in ${n} domains, widest gap first. Overall score: ${s}.`,
    num: (v) => v.toFixed(1), name: (d) => d, domcol: "132px",
  },
  fr: {
    levels: { Full: "Complète", Partial: "Partielle", Gap: "Écart" }, covered: (a, b) => `${a} sur ${b} entièrement couvertes`,
    coverage: (n) => `Un carré par exigence, ${n} au total. Un écart est un point que l'ISO 27001 ne demande pas : il faut un processus ou un document à part.`,
    numbers: "Voir les chiffres", framework: "Référentiel", total: "Total", domain: "Domaine", now: "Aujourd'hui", target: "Cible",
    maturity: (n, s) => `Velmora Payments, entreprise fictive. Maturité de 0 à 5 dans ${n} domaines, du plus grand écart au plus petit. Note globale : ${s}.`,
    num: (v) => v.toFixed(1).replace(".", ","), domcol: "128px",
    name: (d) => {
      const fr = { Risk: "Risques", Suppliers: "Fournisseurs", Incidents: "Incidents", Governance: "Gouvernance", Assets: "Actifs", Continuity: "Continuité", People: "Personnes", "Identity and access": "Identités et accès", Operations: "Exploitation", Cryptography: "Cryptographie", Development: "Développement" }[d];
      if (!fr) throw new Error(`No French name for the domain "${d}"`);
      return fr;
    },
  },
};

function coverage(lang) {
  const w = WORDS[lang], levels = Object.keys(w.levels);
  const frameworks = [["NIS2", "nis2", "nis2_ref", "requirement"], ["DORA", "dora", "dora_ref", "requirement"], ["SOC 2", "soc2", "tsc_ref", "criterion"]].map(([name, file, ref, text]) => {
    const rows = csv(`nis2-dora-iso27001-mapping/mapping/${file}_to_iso27001.csv`);
    const unknown = rows.find((r) => !levels.includes(r.coverage));
    if (unknown) throw new Error(`${name}: unknown coverage "${unknown.coverage}"`);
    const count = Object.fromEntries(levels.map((l) => [l, rows.filter((r) => r.coverage === l).length]));
    const tip = (r, l) => `${r[ref]}, ${w.levels[l].toLowerCase()}` + (lang === "en" ? `: ${r[text]}` : "");
    const cells = levels.flatMap((l) => rows.filter((r) => r.coverage === l).map((r) => `<i class="${l.toLowerCase()}" title="${esc(tip(r, l))}"></i>`));
    return { name, total: rows.length, count, cells };
  });
  const key = levels.map((l) => `<span><i class="${l.toLowerCase()}"></i>${w.levels[l]}</span>`).join("");
  const blocks = frameworks.map((f) => `    <div class="fw">
      <p><b>${f.name}</b><span>${w.covered(f.count.Full, f.total)}</span></p>
      <div class="cells" role="img" aria-label="${f.name}: ${levels.map((l) => `${w.levels[l].toLowerCase()} ${f.count[l]}`).join(", ")}">${f.cells.join("")}</div>
    </div>`).join("\n");
  const table = frameworks.map((f) => `<tr><th scope="row">${f.name}</th>${levels.map((l) => `<td>${f.count[l]}</td>`).join("")}<td>${f.total}</td></tr>`).join("");
  return `    <p class="key">${key}</p>
${blocks}
    <figcaption>${w.coverage(frameworks.reduce((n, f) => n + f.total, 0))}</figcaption>
    <details><summary>${w.numbers}</summary><table><thead><tr>${[w.framework, ...Object.values(w.levels), w.total].map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${table}</tbody></table></details>`;
}

function maturity(lang) {
  const w = WORDS[lang], rows = csv("iso27001-maturity-assessment-sample/assessment.csv");
  const mean = (list, key) => list.reduce((n, r) => n + Number(r[key]), 0) / list.length;
  const domains = [...new Set(rows.map((r) => r.domain))].map((d) => {
    const list = rows.filter((r) => r.domain === d);
    return { name: esc(w.name(d)), now: mean(list, "current_score"), target: mean(list, "target_score") };
  }).sort((a, b) => (b.target - b.now) - (a.target - a.now) || a.now - b.now);
  const x = (v) => `${+(v * 20).toFixed(2)}%`, scale = [0, 1, 2, 3, 4, 5];
  const grid = scale.map((v) => `<line class="grid" x1="${x(v)}" x2="${x(v)}" y1="0" y2="100%"/>`).join("");
  const lines = domains.map((d) => `    <div class="dom"><span>${d.name}</span><svg height="28" aria-hidden="true"><title>${d.name}: ${w.now.toLowerCase()} ${w.num(d.now)}, ${w.target.toLowerCase()} ${w.num(d.target)}</title>${grid}<line class="gapline" x1="${x(d.now)}" x2="${x(d.target)}" y1="14" y2="14"/><circle class="target" cx="${x(d.target)}" cy="14" r="5"/><circle class="now" cx="${x(d.now)}" cy="14" r="6"/></svg></div>`).join("\n");
  const table = domains.map((d) => `<tr><th scope="row">${d.name}</th><td>${w.num(d.now)}</td><td>${w.num(d.target)}</td></tr>`).join("");
  return `    <p class="key"><span><i class="dot"></i>${w.now}</span><span><i class="ring"></i>${w.target}</span></p>
${lines}
    <div class="dom axis" aria-hidden="true"><span></span><svg height="20">${scale.map((v) => `<text x="${x(v)}" y="14">${v}</text>`).join("")}</svg></div>
    <figcaption>${w.maturity(domains.length, w.num(mean(rows, "current_score")))}</figcaption>
    <details><summary>${w.numbers}</summary><table><thead><tr><th scope="col">${w.domain}</th><th scope="col">${w.now}</th><th scope="col">${w.target}</th></tr></thead><tbody>${table}</tbody></table></details>`;
}

// Small risk matrix used as the picture of the ISO 27001 service.
const matrix = [0, 1, 2, 3, 4].flatMap((r) => [0, 1, 2, 3, 4].map((c) => `<rect class="p-${c + (4 - r) >= 6 ? 3 : c + (4 - r) >= 3 ? 2 : 1}" x="${20 + c * 49}" y="${15 + r * 24.5}" width="44" height="20" rx="3"/>`)).join("")
  + [[3, 0], [2, 1], [4, 1], [1, 3], [2, 3]].map(([c, r]) => `<circle class="p-dot" cx="${42 + c * 49}" cy="${25 + r * 24.5}" r="4"/>`).join("");

const source = read("src/page.html");
if (source.split("[[").length !== source.split("]]").length || source.split("[[").length !== source.split("||").length) throw new Error("src/page.html: a [[English||French]] pair is incomplete");

for (const [lang, out, root] of [["en", "index.html", ""], ["fr", "fr/index.html", "../"]]) {
  const fill = (text, values) => text.replace(/\{\{(\w+)\}\}/g, (all, k) => { if (!(k in values)) throw new Error("Unknown " + all); return values[k]; });
  const style = fill(read("src/style.css"), { root, domcol: WORDS[lang].domcol });
  const firewall = read("src/firewall.svg").trim().replace(/aria-label="[^"]*"/, `aria-label="${lang === "en" ? "730 squares: 523 blocked, 207 allowed" : "730 carrés : 523 bloqués, 207 autorisés"}"`);
  let page = source.replace(/\[\[([\s\S]*?)\|\|([\s\S]*?)\]\]/g, (_, en, fr) => (lang === "en" ? en : fr.replace(/ ([:;?!])/g, "\u00a0$1")));
  page = fill(page, { lang, root, style, stylehash: sha(style), firewall, matrix, coverage: coverage(lang), maturity: maturity(lang) });
  writeFileSync(path(out), page);
  console.log(out, Math.round(page.length / 1024) + " KB");
}

// The demo dashboards come from another repo. They need their own script, so allow only that exact script and block every connection.
for (const file of ["demo/grc-dashboard.html", "demo/grc-dashboard-fr.html"]) {
  const html = read(file).replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\n?/, "");
  const hashes = [...html.matchAll(/<script(?![^>]*application\/json)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => `'${sha(m[1])}'`);
  const meta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${hashes.join(" ")}; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">\n`;
  const out = html.replace(/(<meta charset=[^>]*>\n?)/i, (m) => m + meta);
  if (!out.includes(meta)) throw new Error(file + ": security policy not inserted");
  writeFileSync(path(file), out);
}
