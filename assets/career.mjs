import {
  actions, clubName, competition, cupRounds, level, newCareer, nextFixture, nextSeason, playPhase,
  positions, readCareer, skills, startFixture, table, train
} from "./career-engine.mjs";

const storageKey = "ntr-career-v1";
const shell = document.querySelector("#career-content");
const feedback = document.querySelector("#career-feedback");
const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));
let career;
let unavailable = false;
let goalCallback = () => {};
try { career = readCareer(localStorage.getItem(storageKey)); }
catch { unavailable = true; }

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(career));
  } catch {
    unavailable = true;
  }
}
function status(text) {
  feedback.textContent = text + (unavailable ? " El navegador solo puede guardar esta sesión." : "");
}
const stat = (name, value) => `<div><dt>${name}</dt><dd>${value}</dd></div>`;
const option = (value, label) => `<option value="${value}">${label}</option>`;
const button = (label, action, secondary = false, details = "") =>
  `<button class="button${secondary ? " secondary" : ""}" type="button" data-career="${action}" ${details}>${label}</button>`;
function createScreen() {
  return `<div class="career-cover">
    <div><h2>Vístete de sevillista</h2><p>Crea a tu futbolista y gana un sitio en el once. Disputa una Liga de 14 jornadas y una Copa a partido único.</p></div>
    <img src="assets/original-3.png" alt="" width="90" height="100">
  </div>
  <form id="career-create" class="panel career-create">
    <h2>Crea tu futbolista</h2>
    <div class="form-grid">
      <label>Nombre en la camiseta <input name="name" required minlength="2" maxlength="24" autocomplete="off"></label>
      <label>Dorsal <input type="number" name="number" required min="1" max="99" value="10"></label>
      <label>Posición <select name="position">${Object.entries(positions).map(([id, pos]) => option(id, pos.title)).join("")}</select></label>
      <button class="button" type="submit">Empezar carrera</button>
    </div>
    <p class="meta">Tu partida se guarda en este navegador. Los resultados son simulados.</p>
  </form>`;
}

function matchScore(match) {
  const marker = match.score ? match.score.join(" – ") : "vs.";
  return `<div class="career-score"><span>${clubName(match.teams[0])}</span><strong aria-label="Marcador">${marker}</strong><span>${clubName(match.teams[1])}</span></div>`;
}
function matchEvents(match) {
  return `<ol class="timeline career-feed">${match.events.map(event =>
    `<li class="career-event-${event.type}"><span class="career-minute">${event.minute}′</span><span>${escape(event.text)}</span></li>`).join("")}</ol>`;
}
function teamTable() {
  return `<table class="table"><thead><tr><th>Pos.</th><th>Equipo</th><th>PJ</th><th>DG</th><th>Pts.</th></tr></thead>
  <tbody>${table(career).map((club, index) => `<tr${club.id === "sev" ? ' class="our-team"' : ""}><td>${index + 1}</td><th scope="row">${clubName(club.id)}</th><td>${club.played}</td><td>${club.for - club.against}</td><td>${club.points}</td></tr>`).join("")}</tbody></table>`;
}
function cupView() {
  return `<div class="career-cup">${cupRounds.map((name, round) => `<div><h3>${name}</h3>
    ${career.cup[round]?.map(pair => `<p${pair.includes("sev") ? ' class="career-own"' : ""}>${pair.map(clubName).join(" – ")}</p>`).join("") ?? '<p class="meta">Por decidir</p>'}</div>`).join("")}</div>
    ${career.cup[3] ? `<p><strong>Campeón de Copa:</strong> ${clubName(career.cup[3][0][0])}</p>` : ""}`;
}

function playerCard() {
  const { player, totals } = career;
  return `<aside class="career-player">
    <div class="career-shirt"><div><p>Sevilla FC · Temporada ${career.season}</p><h2>${escape(player.name)}</h2><p>${positions[player.position].title} · Nivel ${level(player)}</p></div>
    <strong aria-label="Dorsal ${player.number}">${player.number}</strong></div>
    <dl class="career-totals">${stat("Partidos", totals.matches)}${stat("Goles", totals.goals)}${stat("Asistencias", totals.assists)}
    ${stat(player.position === "portero" ? "Paradas" : "Recuperaciones", player.position === "portero" ? totals.saves : totals.stops)}</dl>
    <div class="career-skills">${skills.map((name, index) => `<div><label for="career-skill-${index}">${index === 2 && player.position === "portero" ? "Paradas" : name}</label><meter id="career-skill-${index}" min="0" max="100" value="${player.attributes[index]}">${player.attributes[index]}</meter><strong>${player.attributes[index]}</strong></div>`).join("")}
    <p class="meta">${player.xp % 120} / 120 XP para el siguiente nivel</p></div></aside>`;
}
function operations() {
  const match = career.match;
  const fixture = nextFixture(career);
  const title = match ? "Partido en juego" : fixture ? "Próximo partido" : "Temporada terminada";
  if (match) {
    return `<section class="panel career-match"><div class="match-heading"><h2>${title}</h2><span class="match-state">${competition(match)}</span></div>
      ${matchScore(match)}<p class="career-clock">${match.phase * 30}′ · Decide cómo jugar el siguiente tramo</p>
      <div class="actions">${positions[career.player.position].actions.map(action => button(actions[action],"play",false,`data-play="${action}"`)).join("")}
      ${button("Simular lo que queda","simulate",true)}</div>${matchEvents(match)}</section>`;
  }
  if (!fixture) {
    const rank = table(career).findIndex(team => team.id === "sev") + 1;
    const winner = career.cup[3]?.[0]?.[0];
    const won = career.titles.filter(trophy => trophy.season === career.season).map(trophy => trophy.competition);
    return `<section class="panel career-match"><h2>${title}</h2><p>${rank}.º puesto en Liga · Campeón de Copa: ${clubName(winner)}</p>
      ${won.length ? `<p class="career-won">Títulos ganados: ${won.join(" y ")}</p>` : ""}
      ${button("Empezar temporada " + (career.season + 1),"season")}</section>`;
  }
  return `<section class="panel career-match"><div class="match-heading"><h2>${title}</h2><span class="match-state">${competition(fixture)}</span></div>
    ${matchScore(fixture)}<p class="career-clock">${fixture.home ? "En casa" : "Fuera de casa"}</p>
    <div class="actions">${button("Jugar partido","start")}${button("Simular partido","simulate",true)}</div>
    <details class="career-training"><summary>${career.usedTraining ? "Entrenamiento hecho" : "Entrenar antes del partido"}</summary>
    <p class="meta">Una sesión por partido. Mejora un atributo de tu futbolista.</p><div class="actions">
    ${skills.map((skill,index) => button("+1 " + (index === 2 && career.player.position === "portero" ? "Paradas" : skill),"train",true,
      `data-skill="${index}"${career.usedTraining || career.player.attributes[index] >= 95 ? " disabled" : ""}`)).join("")}</div></details></section>`;
}
function resultPanel() {
  const result = career.results.at(-1);
  if (!result) return "";
  return `<section class="panel career-result"><div class="match-heading"><h2>Último resultado</h2><span class="match-state">${competition(result)}</span></div>
    ${matchScore(result)}${result.penalties ? `<p class="career-clock">Penaltis: ${result.penalties.join(" – ")}</p>` : ""}
    <dl class="career-totals">${stat("Valoración", result.stats.rating.toFixed(1))}${stat("Goles", result.stats.goals)}${stat("Asistencias",result.stats.assists)}
    ${stat(career.player.position === "portero" ? "Paradas" : "Recuperaciones", career.player.position === "portero" ? result.stats.saves : result.stats.stops)}</dl>
    <details><summary>Ver crónica del partido</summary>${matchEvents(result)}</details></section>`;
}
function trophyCabinet() {
  const active = career.titles.map(trophy => `<li>Temporada ${trophy.season} · ${trophy.competition}</li>`).join("");
  const record = career.history.map(info =>
    `<li>Temporada ${info.season} · ${info.rank}.º en Liga · ${info.totals.goals} goles · ${info.totals.assists} asistencias</li>`).join("");
  return `<section class="panel career-history"><h2>Palmarés</h2>${active ? `<ul>${active}</ul>` : '<p class="meta">Aún no has levantado ningún título.</p>'}
    ${record ? `<details><summary>Temporadas anteriores</summary><ul>${record}</ul></details>` : ""}</section>`;
}
export function renderCareer(callback) {
  if (callback) goalCallback = callback;
  if (!career) { shell.innerHTML = createScreen(); return; }
  shell.innerHTML = `<div class="career-grid">${playerCard()}<div>${operations()}${resultPanel()}</div></div>
    <div class="career-competitions"><section class="panel"><h2>Clasificación de Liga</h2>${teamTable()}</section>
    <section class="panel"><h2>Cuadro de Copa</h2>${cupView()}</section></div>${trophyCabinet()}`;
}
shell.addEventListener("submit", event => {
  if (event.target.id !== "career-create") return;
  event.preventDefault();
  const data = new FormData(event.target);
  const next = newCareer(data.get("name"), Number(data.get("number")), data.get("position"));
  if (!next) { status("Revisa el nombre, la posición y el dorsal."); return; }
  career = next;
  save();
  renderCareer();
  status("Carrera guardada. Ya puedes jugar tu primer partido.");
  shell.querySelector('[data-career="start"]').focus();
});
shell.addEventListener("click", event => {
  const control = event.target.closest("button[data-career]");
  if (!control || !career) return;
  const action = control.dataset.career;
  let result;
  let message = "";
  switch (action) {
    case "train":
      if (!train(career, Number(control.dataset.skill))) return;
      message = "Atributo mejorado.";
      break;
    case "season":
      if (!nextSeason(career)) return;
      message = "Empieza la temporada " + career.season + ".";
      break;
    case "start":
      if (!startFixture(career)) return;
      message = "Empieza el partido.";
      break;
    case "play":
      result = playPhase(career, control.dataset.play);
      if (!result) return;
      message = result.finished ? "Final del partido. Resultado " + result.match.score.join(" – ") + "." :
        "Minuto " + (result.match.phase * 30) + ". Marcador " + result.match.score.join(" – ") + ".";
      break;
    case "simulate":
      if (!career.match && !startFixture(career)) return;
      while (career.match) result = playPhase(career, positions[career.player.position].actions[0]);
      message = "Partido simulado. Resultado " + result.match.score.join(" – ") + ".";
      break;
    default: return;
  }
  save();
  renderCareer();
  status(message);
  const nextControl = shell.querySelector(career.match ? '[data-career="play"]' : '[data-career="start"],[data-career="season"]');
  nextControl?.focus({ preventScroll: true });
  if (action === "play" && result.playerGoal) {
    goalCallback({ title: "¡Gol de " + career.player.name + "!", score: result.match.teams.map(clubName).join(" – ") + " · " + result.match.score.join(" – ") });
  }
});
window.addEventListener("storage", event => {
  if (event.key !== storageKey) return;
  career = readCareer(event.newValue);
  if (location.hash === "#carrera") renderCareer();
});
