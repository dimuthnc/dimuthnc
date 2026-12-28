// Draws the "Quick stats" cards in the style of dimuthmenikgama.com.
// Usage: GITHUB_TOKEN=... node scripts/build-stats.mjs
import { mkdir, readFile, writeFile } from "node:fs/promises";

const LOGIN = "dimuthnc";
const TOP_LANGUAGES = 5;
// Blog posts rather than code.
const IGNORED_LANGUAGES = new Set(["MDX", "Markdown"]);

const root = new URL("../", import.meta.url);

// ---------------------------------------------------------------- data

async function graphql(query) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      "content-type": "application/json",
      "user-agent": "profile-stats",
    },
    body: JSON.stringify({ query, variables: { login: LOGIN } }),
  });
  if (!res.ok) throw new Error(`GitHub API ${res.status}: ${await res.text()}`);
  const { data, errors } = await res.json();
  if (errors) throw new Error(JSON.stringify(errors));
  return data.user;
}

async function fetchStats() {
  const user = await graphql(`query($login: String!) {
    user(login: $login) {
      contributionsCollection { contributionYears }
      repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
        nodes { languages(first: 20) { edges { size node { name } } } }
      }
    }
  }`);

  const now = new Date().toISOString();
  const years = user.contributionsCollection.contributionYears.toSorted();
  const byYear = await graphql(`query($login: String!) { user(login: $login) {
    ${years.map((y) => {
      const end = `${y}-12-31T23:59:59Z`;
      return `y${y}: contributionsCollection(from: "${y}-01-01T00:00:00Z", to: "${end < now ? end : now}") {
        contributionCalendar { weeks { contributionDays { date contributionCount } } }
      }`;
    }).join("\n")}
  } }`);
  const days = years
    .flatMap((y) => byYear[`y${y}`].contributionCalendar.weeks)
    .flatMap((w) => w.contributionDays)
    .map((d) => ({ date: d.date, count: d.contributionCount }));

  return { ...summariseDays(days), languages: rankLanguages(user.repositories.nodes) };
}

/** `days` must be in date order and end today. */
export function summariseDays(days) {
  const none = { length: 0, start: null, end: null };
  let run = none, longest = none, total = 0, first = null, last = null;
  days.forEach(({ date, count }, i) => {
    total += count;
    if (count > 0) {
      first ??= date;
      last = date;
      run = { length: run.length + 1, start: run.start ?? date, end: date };
      if (run.length >= longest.length) longest = run; // ties go to the latest
    } else if (i < days.length - 1) {
      // A quiet today doesn't end the streak, because the day isn't over yet.
      run = none;
    }
  });
  return { total, first, last, current: run, longest };
}

export function rankLanguages(repos) {
  const sizes = new Map();
  for (const { size, node } of repos.flatMap((r) => r.languages.edges)) {
    if (!IGNORED_LANGUAGES.has(node.name)) sizes.set(node.name, (sizes.get(node.name) ?? 0) + size);
  }
  const sum = [...sizes.values()].reduce((a, b) => a + b, 0);
  return [...sizes]
    .sort((a, b) => b[1] - a[1])
    .slice(0, TOP_LANGUAGES)
    .map(([name, size]) => ({ name, share: size / sum }));
}

// ---------------------------------------------------------------- text

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const parts = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m: MONTHS[m - 1], d };
};
const day = (iso) => { const p = parts(iso); return `${p.d} ${p.m} ${p.y}`; };
const monthOf = (iso) => { const p = parts(iso); return `${p.m} ${p.y}`; };

export function range(start, end) {
  if (start === end) return day(end);
  const a = parts(start), b = parts(end);
  // Kept short enough for the small phone tiles.
  if (Date.parse(end) - Date.parse(start) > 300 * 86_400_000) return `${monthOf(start)} – ${monthOf(end)}`;
  return a.m === b.m && a.y === b.y ? `${a.d}–${day(end)}` : `${a.d} ${a.m} – ${day(end)}`;
}

const plural = (n) => (n === 1 ? "day" : "days");
const percent = (share) => (share < 0.01 ? "<1%" : `${Math.round(share * 100)}%`);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

// ---------------------------------------------------------------- drawing

// Colours come from the site's Studio theme. It keeps these pastels in both
// light and dark mode, so one drawing works on both GitHub themes.
const INK = "#292037", INK_DIM = "#463e69", ACCENT = "#5740d3";
const LILAC = "#e1dcff", YELLOW = "#ffdf85", MINT = "#c4eedb", CORAL = "#ffc5ad", SUN = "#ffda50";

// Glyphs are drawn on a 100 x 100 grid.
const petals = [0, 72, 144, 216, 288].map((a) => `<circle cx="50" cy="24" r="20" transform="rotate(${a} 50 50)"/>`).join("");
const GLYPHS = {
  star: `<path stroke="${INK}" stroke-width="3" stroke-linejoin="round" d="M50 6 57.6 31.7 81.1 18.9 68.3 42.4 94 50 68.3 57.6 81.1 81.1 57.6 68.3 50 94 42.4 68.3 18.9 81.1 31.7 57.6 6 50 31.7 42.4 18.9 18.9 42.4 31.7Z"/>`,
  flower: `${petals}<circle cx="50" cy="50" r="20"/><circle cx="50" cy="50" r="13" fill="${MINT}"/>`,
  spark: `<path d="M50 2C54 32 68 46 98 50 68 54 54 68 50 98 46 68 32 54 2 50 32 46 46 32 50 2Z"/>`,
};
const SMILEY = `<path fill="${SUN}" d="M50 0 58 12 69 4 72 18 85 15 82 28 96 31 88 42 100 50 88 58 96 69 82 72 85 85 72 82 69 96 58 88 50 100 42 88 31 96 28 82 15 85 18 72 4 69 12 58 0 50 12 42 4 31 18 28 15 15 28 18 31 4 42 12Z"/>
<path d="M29 54Q50 81 71 54M42 38v8M58 38v8" fill="none" stroke="${INK}" stroke-linecap="round" stroke-width="4"/>`;

const place = (art, x, y, size, turn = 0) =>
  `<g fill="${INK}" transform="translate(${x} ${y}) rotate(${turn} ${size / 2} ${size / 2}) scale(${size / 100})">${art}</g>`;

function tile({ x, y, w, h, fill, glyph, value, unit, label, note }) {
  const left = x + 26;
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="26" fill="${fill}"/>
${place(GLYPHS[glyph], x + w - 26 - 30, y + 26, 30)}
<text class="figure" x="${left - 2}" y="${y + h - 72}">${esc(value)}${unit ? `<tspan class="unit" dx="7">${esc(unit)}</tspan>` : ""}</text>
<text class="label" x="${left}" y="${y + h - 44}">${esc(label)}</text>
<text class="note" x="${left}" y="${y + h - 22}">${esc(note)}</text>`;
}

function bars({ languages, x, y, step, nameWidth, barWidth }) {
  const longest = languages[0]?.share ?? 1;
  // Long names such as "Jupyter Notebook" take their extra room from the bars.
  const extra = Math.max(0, ...languages.map((l) => l.name.length * 8.6 + 16 - nameWidth));
  nameWidth += extra;
  barWidth -= extra;
  return languages.map(({ name, share }, i) => {
    const mid = y + i * step, x0 = x + nameWidth, w = Math.max(6, (share / longest) * barWidth);
    // Square on the baseline, rounded at the data end.
    return `<text class="row" x="${x}" y="${mid + 5}">${esc(name)}</text>
<path fill="${ACCENT}" d="M${x0} ${mid - 7}h${(w - 4).toFixed(1)}a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4h-${(w - 4).toFixed(1)}z"/>
<text class="row" x="${(x0 + w + 10).toFixed(1)}" y="${mid + 5}">${esc(percent(share))}</text>`;
  }).join("\n");
}

function tilesFor(s) {
  return {
    total: { fill: YELLOW, glyph: "star", value: s.total.toLocaleString("en-US"), label: "Total contributions",
      note: s.first ? `Since ${monthOf(s.first)}` : "Just getting started" },
    current: { fill: MINT, glyph: "flower", value: s.current.length, unit: plural(s.current.length), label: "Current streak",
      note: s.current.length ? range(s.current.start, s.current.end) : s.last ? `Ended ${day(s.last)}` : "Starting soon" },
    longest: { fill: CORAL, glyph: "spark", value: s.longest.length, unit: plural(s.longest.length), label: "Longest streak",
      note: s.longest.length ? range(s.longest.start, s.longest.end) : "Yet to come" },
  };
}

function wide(s) {
  const t = tilesFor(s), size = { y: 0, w: 271, h: 184 }, top = 200, h = 232;
  return { width: 846, height: top + h, body: [
    tile({ x: 0, ...size, ...t.total }),
    tile({ x: 287.5, ...size, ...t.current }),
    tile({ x: 575, ...size, ...t.longest }),
    `<rect y="${top}" width="846" height="${h}" rx="30" fill="${LILAC}"/>`,
    `<text class="title" x="32" y="${top + 58}">Top languages</text>`,
    `<text class="note" x="32" y="${top + 84}">Code in my public repos</text>`,
    place(SMILEY, 34, top + 118, 82, -21),
    bars({ languages: s.languages, x: 318, y: top + 44, step: 36, nameWidth: 100, barWidth: 350 }),
  ] };
}

function narrow(s) {
  const t = tilesFor(s), top = 364, h = 306;
  return { width: 420, height: top + h, body: [
    tile({ x: 0, y: 0, w: 420, h: 162, ...t.total }),
    tile({ x: 0, y: 174, w: 204, h: 178, ...t.current }),
    tile({ x: 216, y: 174, w: 204, h: 178, ...t.longest }),
    `<rect y="${top}" width="420" height="${h}" rx="28" fill="${LILAC}"/>`,
    `<text class="title" x="26" y="${top + 52}">Top languages</text>`,
    `<text class="note" x="26" y="${top + 78}">Code in my public repos</text>`,
    place(SMILEY, 330, top + 24, 62, -21),
    bars({ languages: s.languages, x: 26, y: top + 122, step: 36, nameWidth: 98, barWidth: 220 }),
  ] };
}

async function fontFace(family, weight, file) {
  const data = await readFile(new URL(`scripts/fonts/${file}`, root), "base64");
  return `@font-face{font-family:"${family}";font-weight:${weight};src:url(data:font/woff2;base64,${data}) format("woff2")}`;
}

function svg({ width, height, body }, fonts, summary) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(summary)}">
<style>
${fonts}
text{font-family:"DM Sans",system-ui,sans-serif;font-weight:500;fill:${INK}}
.figure,.unit,.title{font-family:"Manrope",system-ui,sans-serif;font-weight:800}
.figure{font-size:52px;letter-spacing:-.05em}
.unit{font-size:22px;letter-spacing:-.03em}
.title{font-size:30px;letter-spacing:-.05em}
.label{font-size:17px}
.note{font-size:15px;fill:${INK_DIM}}
.row{font-size:16px}
</style>
${body.join("\n")}
</svg>
`;
}

export async function render(stats) {
  const fonts = (await Promise.all([
    fontFace("Manrope", 800, "manrope-800.woff2"),
    fontFace("DM Sans", 500, "dm-sans-500.woff2"),
  ])).join("\n");
  const summary = `${stats.total.toLocaleString("en-US")} total contributions. ` +
    `Current streak ${stats.current.length} ${plural(stats.current.length)}, longest ${stats.longest.length}. ` +
    `Top languages: ${stats.languages.map((l) => `${l.name} ${percent(l.share)}`).join(", ")}.`;
  return { "stats.svg": svg(wide(stats), fonts, summary), "stats-narrow.svg": svg(narrow(stats), fonts, summary) };
}

if (import.meta.main ?? process.argv[1]?.endsWith("build-stats.mjs")) {
  const stats = await fetchStats();
  await mkdir(new URL("assets/", root), { recursive: true });
  for (const [name, content] of Object.entries(await render(stats))) {
    await writeFile(new URL(`assets/${name}`, root), content);
  }
  console.log(JSON.stringify(stats, null, 2));
}
