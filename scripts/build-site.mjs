import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const catalog = JSON.parse(fs.readFileSync(path.join(root, "content", "catalog.json"), "utf8"));
const profileIds = ["automation", "integration", "leadership", "development", "ai"];

const kinds = {
  commercial: "Комерційний проєкт",
  personal: "Особистий проєкт",
  additional: "Додатковий матеріал",
};

function esc(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function fullOrder(priority, universal) {
  const seen = new Set();
  const order = [];
  for (const id of [...priority, ...universal]) {
    if (seen.has(id)) continue;
    seen.add(id);
    order.push(id);
  }
  if (order.length !== universal.length || order.some((id) => !universal.includes(id))) {
    throw new Error("Case priority does not cover the catalog");
  }
  return order;
}

function byId(list) {
  return new Map(list.map((item) => [item.id, item]));
}

const cases = byId(catalog.cases);
const skills = byId(catalog.skills);
const achievements = byId(catalog.achievements);
const specializations = byId(catalog.specializations);
for (const id of catalog.caseOrder) {
  if (!cases.has(id)) throw new Error("Missing case " + id);
}
if (cases.size !== catalog.caseOrder.length) throw new Error("Case order mismatch");
if (catalog.caseOrder.includes("P10")) throw new Error("P10 is not public");

const skillIds = catalog.skills.map((item) => item.id);
const achievementIds = catalog.achievements.map((item) => item.id);
const presentation = catalog.presentation;
if (!presentation || presentation.maxMain !== 6) throw new Error("Presentation model is incomplete");

function groupsOf(sources) {
  const groups = [];
  for (const id of sources) {
    const item = specializations.get(id);
    if (!item || !item.group || !item.title || !item.text) throw new Error("Specialization " + id);
    if (!groups.includes(item.group)) groups.push(item.group);
  }
  if (!groups.length) throw new Error("Card without a group");
  return groups;
}

function cardFromSources(sources, options) {
  const groups = groupsOf(sources);
  const lead = sources[0];
  const merged = sources.length > 1 ? presentation.mergedCards[lead] : null;
  if (sources.length > 1 && !merged && !options.combo) throw new Error("Missing merged card " + lead);
  const content = options.combo || merged || specializations.get(lead);
  return {
    id: options.id || lead,
    group: groups[0],
    groups,
    sources,
    title: content.title,
    text: content.text,
    universal: Boolean(options.universal),
  };
}

const cards = [];
const seenCardIds = new Set();

function addCard(card) {
  if (seenCardIds.has(card.id)) throw new Error("Duplicate card " + card.id);
  seenCardIds.add(card.id);
  cards.push(card);
  return card.id;
}

for (const sources of presentation.profileCards.universal) {
  addCard(cardFromSources(sources, { universal: true }));
}

const profiles = catalog.profiles.map((profile) => {
  if (!profileIds.includes(profile.id)) throw new Error("Unknown profile " + profile.id);
  for (const id of profile.skillOrder) {
    if (!skillIds.includes(id)) throw new Error(profile.id + " skill " + id);
  }
  if (new Set(profile.skillOrder).size !== skillIds.length) throw new Error(profile.id + " skills");
  for (const id of profile.achievementOrder) {
    if (!achievementIds.includes(id)) throw new Error(profile.id + " achievement " + id);
  }
  if (new Set(profile.achievementOrder).size !== achievementIds.length) throw new Error(profile.id + " achievements");
  const cardIds = presentation.profileCards[profile.id].map((sources) => addCard(cardFromSources(sources, {})));
  const covered = presentation.profileCards[profile.id].flat();
  if (covered.length !== profile.specializationIds.length || !covered.every((id) => profile.specializationIds.includes(id))) {
    throw new Error(profile.id + " cards do not cover its specializations");
  }
  return {
    id: profile.id,
    label: profile.label,
    role: profile.role,
    summary: profile.summary,
    casePriority: profile.casePriority,
    caseOrder: fullOrder(profile.casePriority, catalog.caseOrder),
    skillOrder: profile.skillOrder,
    achievementOrder: profile.achievementOrder,
    specializationOrder: cardIds,
  };
});

if (profiles.map((profile) => profile.id).join() !== profileIds.join()) throw new Error("Profile order");

for (const combo of presentation.comboCards) {
  addCard(cardFromSources(combo.sources, { id: combo.id, combo }));
}

const cardIds = cards.map((card) => card.id);
const knownCards = new Set(cardIds);
for (const combination of presentation.combinations) {
  const used = new Set();
  for (const id of [...combination.main, ...combination.extra]) {
    if (!knownCards.has(id) || used.has(id)) throw new Error("Combination card " + id);
    used.add(id);
  }
  if (combination.main.length > presentation.maxMain) throw new Error("Combination is too long");
}

const coveredSources = new Set(cards.flatMap((card) => card.sources));
for (const item of catalog.specializations) {
  if (!coveredSources.has(item.id)) throw new Error("Unrepresented specialization " + item.id);
}

const experienceDetails = {};
for (const job of catalog.experience) {
  if (!job.themes) continue;
  const ids = job.themes.map((theme) => theme.id);
  if (new Set(ids).size !== ids.length) throw new Error("Theme ids " + job.id);
  for (const id of profileIds) {
    const order = job.themeOrder && job.themeOrder[id];
    if (!order || order.length !== ids.length || !ids.every((themeId) => order.includes(themeId))) {
      throw new Error("Theme order " + job.id + " " + id);
    }
  }
  experienceDetails[job.id] = { ids, order: job.themeOrder };
}

const focus = {
  schemaVersion: 3,
  weighting: {
    primaryProfileCoefficient: 2,
    additionalProfileCoefficient: 1,
    tieBreak: "universal-order",
  },
  entitySets: {
    cases: catalog.caseOrder,
    skills: skillIds,
    achievements: achievementIds,
    specializations: cardIds,
  },
  presentation: {
    maxMain: presentation.maxMain,
    cards: cards.map((card) => ({ id: card.id, group: card.group, groups: card.groups, sources: card.sources })),
    combinations: presentation.combinations,
  },
  experienceDetails,
  profiles,
};

function caseArticle(id) {
  const item = cases.get(id);
  const links = (item.links || [])
    .map((link) => `<a href="${esc(link.href)}">${esc(link.label)}</a>`)
    .join("");
  const scheme = item.scheme
    ? `<p class="flow">Концептуальна схема: ${esc(item.scheme)}</p>`
    : "";
  const approach = item.approach ? `<p>${esc(item.approach)}</p>` : "";
  const limit = item.limit ? `<p>${esc(item.limit)}</p>` : "";
  return `<article class="case" data-case="${esc(item.id)}">
<p class="tag">${esc(kinds[item.kind])} · ${esc(item.technologies)}</p>
<h3>${esc(item.title)}</h3>
<p>${esc(item.lead)}</p>
<p class="result">${esc(item.result)}</p>
${links ? `<p class="links">${links}</p>` : ""}
<details>
<summary>Як це зроблено</summary>
<p>${esc(item.problem)}</p>
<p>${esc(item.contribution)}</p>
${approach}
${scheme}
${limit}
</details>
</article>`;
}

function jobArticle(job) {
  const body = job.themes
    ? `<div data-job-details="${esc(job.id)}">${job.themes
        .map(
          (theme) =>
            `<section class="job-theme" data-detail="${esc(theme.id)}"><h4>${esc(theme.title)}</h4><p>${esc(theme.text)}</p></section>`,
        )
        .join("")}</div>`
    : (job.bullets || []).map((bullet) => `<p>${esc(bullet)}</p>`).join("");
  return `<article class="job">
<div><h3>${esc(job.role)}</h3><p class="muted">${esc(job.period)}</p></div>
<div><p>${esc(job.employer)}</p><p>${esc(job.summary)}</p>
<details><summary>Докладніше</summary>${body}</details>
</div>
</article>`;
}

const usefulItems = cards
  .map((card) => {
    const hidden = card.universal ? "" : " hidden";
    const marker = card.universal ? ' data-default="true"' : "";
    return `<article class="useful-card" data-specialization="${esc(card.id)}" data-group="${esc(card.group)}" data-groups="${esc(card.groups.join(" "))}" data-sources="${esc(card.sources.join(" "))}"${marker}${hidden}><h3>${esc(card.title)}</h3><p>${esc(card.text)}</p></article>`;
  })
  .join("\n");

const achievementItems = catalog.achievements
  .map((item) => `<p data-achievement="${esc(item.id)}">${esc(item.text)}</p>`)
  .join("");

const skillItems = catalog.skills
  .map((item) => `<article class="skill" data-skill="${esc(item.id)}"><h3>${esc(item.title)}</h3><p>${esc(item.text)}</p></article>`)
  .join("");

const description = catalog.universal.summary;

const html = `<!DOCTYPE html>
<html lang="uk">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<meta name="description" content="${esc(description)}"/>
<title>Богдан Шестаков — Engineering Portfolio</title>
<link href="style.css" rel="stylesheet"/>
<link href="favicon.svg" rel="icon" type="image/svg+xml"/>
<link rel="canonical" href="https://unlim12.github.io/engineering/"/>
<meta property="og:type" content="website"/>
<meta property="og:title" content="Богдан Шестаков — Engineering Portfolio"/>
<meta property="og:description" content="${esc(description)}"/>
<meta property="og:url" content="https://unlim12.github.io/engineering/"/>
<meta property="og:locale" content="uk_UA"/>
<meta property="og:site_name" content="Engineering"/>
</head>
<body>
<a class="skip" href="#main">До основного вмісту</a>
<header>
<nav aria-label="Основна навігація">
<a class="brand" href="#main" aria-label="На початок">BS.</a>
<div>
<a href="#cases">Кейси</a>
<a href="#experience">Досвід</a>
<a href="#skills">Навички</a>
<a href="documents/CV_UA_PUBLIC.pdf">CV</a>
</div>
</nav>
</header>
<main id="main">
<section class="hero">
<div class="eyebrow">Engineering / Automation / Integration</div>
<h1>Богдан Шестаков</h1>
<p class="role" data-focus-role>${esc(catalog.universal.role)}</p>
<p data-focus-summary>${esc(catalog.universal.summary)}</p>
<p class="availability">Україна · Віддалена робота</p>
<div class="actions">
<a class="btn primary" href="#cases">Переглянути кейси</a>
<a class="btn" href="documents/CV_UA_PUBLIC.pdf" download>Завантажити CV</a>
</div>
</section>
<section class="content" id="useful">
<h2>Чим можу бути корисним</h2>
<div class="useful-grid">
${usefulItems}
<p class="useful-more" hidden>Інші напрями</p>
</div>
</section>
<section class="content metrics" id="achievements" aria-label="Досягнення">
<h2>Досягнення</h2>
${achievementItems}
</section>
<section class="content" id="cases">
<h2>Кейси</h2>
<p class="intro">Коротко — навіщо рішення і як воно працює. Подробиці реалізації відкриваються в картці.</p>
<div class="cases" data-case-main>
${catalog.caseOrder.map(caseArticle).join("\n")}
</div>
<details class="other-cases" data-other-cases hidden>
<summary>Інші проєкти</summary>
<div class="cases" data-other-list></div>
</details>
</section>
<section class="content" id="experience">
<h2>Досвід</h2>
${catalog.experience.map(jobArticle).join("\n")}
</section>
<section class="content" id="skills">
<h2>Компетенції</h2>
<div class="skills">
${skillItems}
</div>
</section>
</main>
<footer>
<p>Богдан Шестаков · Україна · Віддалена робота · <a href="documents/CV_UA_PUBLIC.pdf">CV</a></p>
</footer>
<script defer src="js/targeting.js"></script>
</body>
</html>
`;

const profile = {
  name: "Богдан Шестаков",
  role: catalog.universal.role,
  cases: catalog.caseOrder.map((id) => {
    const item = cases.get(id);
    return {
      id: item.id,
      title: item.title,
      kind: item.kind,
      technologies: item.technologies,
      summary: item.lead,
      result: item.result,
    };
  }),
  experience: catalog.experience.map((job) => ({
    employer: job.employer,
    role: job.role,
    period: job.period,
    description: job.summary,
  })),
};

function write(relative, contents) {
  fs.writeFileSync(path.join(root, relative), contents.endsWith("\n") ? contents : contents + "\n", "utf8");
}

write("index.html", html);
write("config/focus-profiles.json", JSON.stringify(focus, null, 2) + "\n");
write("profile.json", JSON.stringify(profile, null, 2) + "\n");
console.log("built " + catalog.caseOrder.length + " cases");
