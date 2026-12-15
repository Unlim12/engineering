import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const catalog = JSON.parse(fs.readFileSync(path.join(root, "content", "catalog.json"), "utf8"));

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
const specializationIds = catalog.specializations.map((item) => item.id);

const profiles = catalog.profiles.map((profile) => {
  for (const id of profile.skillOrder) {
    if (!skillIds.includes(id)) throw new Error(profile.id + " skill " + id);
  }
  if (new Set(profile.skillOrder).size !== skillIds.length) throw new Error(profile.id + " skills");
  for (const id of profile.achievementOrder) {
    if (!achievementIds.includes(id)) throw new Error(profile.id + " achievement " + id);
  }
  if (new Set(profile.achievementOrder).size !== achievementIds.length) throw new Error(profile.id + " achievements");
  for (const id of profile.specializationIds) {
    if (!specializationIds.includes(id)) throw new Error(profile.id + " specialization " + id);
  }
  return {
    id: profile.id,
    label: profile.label,
    role: profile.role,
    summary: profile.summary,
    caseOrder: fullOrder(profile.casePriority, catalog.caseOrder),
    skillOrder: profile.skillOrder,
    achievementOrder: profile.achievementOrder,
    specializationOrder: profile.specializationIds,
  };
});

const focus = {
  schemaVersion: 2,
  weighting: {
    primaryProfileCoefficient: 2,
    additionalProfileCoefficient: 1,
    tieBreak: "universal-order",
  },
  entitySets: {
    cases: catalog.caseOrder,
    skills: skillIds,
    achievements: achievementIds,
    specializations: specializationIds,
  },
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
  const bullets = job.bullets.map((bullet) => `<li>${esc(bullet)}</li>`).join("");
  const notes = Object.entries(job.notes)
    .map(([profile, text]) => `<p data-experience-note="${esc(profile)}" hidden>${esc(text)}</p>`)
    .join("");
  return `<article class="job">
<div><h3>${esc(job.role)}</h3><p class="muted">${esc(job.period)}</p></div>
<div><p>${esc(job.employer)}</p><p>${esc(job.summary)}</p>
<details><summary>Докладніше</summary><ul>${bullets}</ul>${notes}</details>
</div>
</article>`;
}

const usefulItems = catalog.specializations
  .map((item) => {
    const hidden = item.default ? "" : " hidden";
    const marker = item.default ? ' data-default="true"' : "";
    return `<li data-specialization="${esc(item.id)}"${marker}${hidden}>${esc(item.text)}</li>`;
  })
  .join("");

const achievementItems = catalog.achievements
  .map((item) => `<p data-achievement="${esc(item.id)}">${esc(item.text)}</p>`)
  .join("");

const skillItems = catalog.skills
  .map((item) => `<article class="skill" data-skill="${esc(item.id)}"><h3>${esc(item.title)}</h3><p>${esc(item.text)}</p></article>`)
  .join("");

const description = "Богдан Шестаков розробляє внутрішні інструменти, з’єднує системи через API і автоматизує повторювані операції.";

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
<ul class="useful">${usefulItems}</ul>
</section>
<section class="content metrics" id="achievements" aria-label="Досягнення">
<h2>Досягнення</h2>
${achievementItems}
</section>
<section class="content" id="cases">
<h2>Кейси</h2>
<p class="intro">Коротко — навіщо рішення і як воно працює. Подробиці реалізації відкриваються в картці.</p>
<div class="cases">
${catalog.caseOrder.map(caseArticle).join("\n")}
</div>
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
