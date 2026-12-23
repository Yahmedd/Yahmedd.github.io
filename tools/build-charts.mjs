// Draws the two project charts in index.html from the CSV files of the project repos.
// The page itself ships no JavaScript: this runs once, locally, and writes static HTML and SVG.
// Usage: node tools/build-charts.mjs   (the project repos must sit next to this one)
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const path = (p) => fileURLToPath(new URL(p, import.meta.url));
const REPOS = "../../";
const PAGE = path("../index.html");

function csv(file) {
  const text = readFileSync(path(REPOS + file), "utf8").replace(/^\uFEFF/, "");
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
    else if (c === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift();
  return rows.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function coverage() {
  const levels = ["Full", "Partial", "Gap"];
  const frameworks = [
    ["NIS2", "nis2", "nis2_ref", "requirement"],
    ["DORA", "dora", "dora_ref", "requirement"],
    ["SOC 2", "soc2", "tsc_ref", "criterion"],
  ].map(([name, file, ref, text]) => {
    const rows = csv(`nis2-dora-iso27001-mapping/mapping/${file}_to_iso27001.csv`);
    const unknown = rows.find((r) => !levels.includes(r.coverage));
    if (unknown) throw new Error(`${name}: unknown coverage "${unknown.coverage}"`);
    const count = Object.fromEntries(levels.map((l) => [l, rows.filter((r) => r.coverage === l).length]));
    const cells = levels.flatMap((l) => rows.filter((r) => r.coverage === l)
      .map((r) => `<i class="${l.toLowerCase()}" title="${esc(`${r[ref]}, ${l.toLowerCase()}: ${r[text]}`)}"></i>`));
    return { name, total: rows.length, count, cells };
  });
  const total = frameworks.reduce((n, f) => n + f.total, 0);
  const blocks = frameworks.map((f) => `    <div class="fw">
      <p><b>${f.name}</b><span>${f.count.Full} of ${f.total} fully covered</span></p>
      <div class="cells" role="img" aria-label="${f.name}: ${f.count.Full} full, ${f.count.Partial} partial, ${f.count.Gap} gap">${f.cells.join("")}</div>
    </div>`).join("\n");
  const table = frameworks.map((f) => `<tr><th scope="row">${f.name}</th>${levels.map((l) => `<td>${f.count[l]}</td>`).join("")}<td>${f.total}</td></tr>`).join("");
  return `    <p class="key"><span><i class="full"></i>Full</span><span><i class="partial"></i>Partial</span><span><i class="gap"></i>Gap</span></p>
${blocks}
    <figcaption>One square per requirement, ${total} in total. A gap is something ISO 27001 does not ask for, so it needs its own process or document.</figcaption>
    <details><summary>See the numbers</summary><table><thead><tr><th scope="col">Framework</th><th scope="col">Full</th><th scope="col">Partial</th><th scope="col">Gap</th><th scope="col">Total</th></tr></thead><tbody>${table}</tbody></table></details>`;
}

function maturity() {
  const rows = csv("iso27001-maturity-assessment-sample/assessment.csv");
  const mean = (list, key) => list.reduce((n, r) => n + Number(r[key]), 0) / list.length;
  const domains = [...new Set(rows.map((r) => r.domain))].map((name) => {
    const list = rows.filter((r) => r.domain === name);
    const now = mean(list, "current_score"), target = mean(list, "target_score");
    return { name, now, target, gap: target - now };
  }).sort((a, b) => b.gap - a.gap || a.now - b.now);
  const x = (v) => `${+(v * 20).toFixed(2)}%`;
  const grid = [0, 1, 2, 3, 4, 5].map((v) => `<line class="grid" x1="${x(v)}" x2="${x(v)}" y1="0" y2="100%"/>`).join("");
  const lines = domains.map((d) => `    <div class="dom"><span>${esc(d.name)}</span><svg height="28" aria-hidden="true"><title>${esc(d.name)}: ${d.now.toFixed(1)} today, target ${d.target.toFixed(1)}</title>${grid}<line class="gapline" x1="${x(d.now)}" x2="${x(d.target)}" y1="14" y2="14"/><circle class="target" cx="${x(d.target)}" cy="14" r="5"/><circle class="now" cx="${x(d.now)}" cy="14" r="6"/></svg></div>`).join("\n");
  const axis = [0, 1, 2, 3, 4, 5].map((v) => `<text x="${x(v)}" y="14">${v}</text>`).join("");
  const table = domains.map((d) => `<tr><th scope="row">${esc(d.name)}</th><td>${d.now.toFixed(1)}</td><td>${d.target.toFixed(1)}</td></tr>`).join("");
  return `    <p class="key"><span><i class="dot"></i>Today</span><span><i class="ring"></i>Target</span></p>
${lines}
    <div class="dom axis" aria-hidden="true"><span></span><svg height="20">${axis}</svg></div>
    <figcaption>Velmora Payments, a fictional company. Maturity from 0 to 5 in ${domains.length} domains, widest gap first. Overall score: ${mean(rows, "current_score").toFixed(1)}.</figcaption>
    <details><summary>See the numbers</summary><table><thead><tr><th scope="col">Domain</th><th scope="col">Today</th><th scope="col">Target</th></tr></thead><tbody>${table}</tbody></table></details>`;
}

let page = readFileSync(PAGE, "utf8");
for (const [name, html] of [["coverage", coverage()], ["maturity", maturity()]]) {
  const block = new RegExp(`(<!-- chart:${name} -->)[\\s\\S]*?(<!-- /chart:${name} -->)`);
  if (!block.test(page)) throw new Error(`index.html has no "${name}" chart markers`);
  page = page.replace(block, (_, open, close) => `${open}\n${html}\n    ${close}`);
}
writeFileSync(PAGE, page.replace(/\r?\n/g, "\r\n"));
console.log("Charts updated in index.html");
