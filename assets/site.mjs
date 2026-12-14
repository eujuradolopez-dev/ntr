import { TEAM, OFFICIAL, asDate, loadMatch, loadSchedule, loadStandings, fetchJSON } from "./data.mjs";
import { archive } from "./archive.mjs";
import { celebrate, unlockSound } from "./goal.mjs";
import { renderCareer } from "./career.mjs";

const $ = selector => document.querySelector(selector);
const root = new URL("../",import.meta.url);
const asset = path => new URL(path,import.meta.url).href;
const escape = value => String(value ?? "").replace(/[&<>"']/g,char => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[char]));
const safeUrl = url => /^https:\/\//.test(url ?? "") ? escape(url) : "";
const arrow = '<span class="arrow" aria-hidden="true"></span>';
for (const eventName of ["load","error"]) {
  document.addEventListener(eventName,event=>{
    if(event.target instanceof HTMLImageElement && event.target.matches(".team-mark img,.photo img")) {
      event.target.classList.toggle("loaded",eventName==="load");
    }
  },true);
}

const fmtDay = new Intl.DateTimeFormat("es-ES",{dateStyle:"long",timeZone:"Europe/Madrid"});
const fmtShort = new Intl.DateTimeFormat("es-ES",{dateStyle:"medium",timeZone:"Europe/Madrid"});
const fmtTime = new Intl.DateTimeFormat("es-ES",{hour:"2-digit",minute:"2-digit",timeZone:"Europe/Madrid"});
const getLocal = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem("ntr-" + key)) ?? fallback; } catch { return fallback; }
};
function putLocal(key, value) {
  try { localStorage.setItem("ntr-" + key, JSON.stringify(value)); } catch { /* preferencias de sesión */ }
}
const settings = { sound: false, reduced: false, favorite: "", lineup: false, kickoff: false, result: false, ...getLocal("settings",{}) };
const state = {
  route: ["inicio",""], matches: [], standings: [], roster: null, details: new Map(), user: null, server: false,
  updated: null, stale: false, competition: "", alertTimer: 0, noticeSeen: new Set(), goalSeen: new Set(), goalTotals: new Map()
};
const crest = asset("original-3.png");
const dateText = (match, short = false) => match?.date ? (short ? fmtShort : fmtDay).format(new Date(match.date)) : "Fecha por confirmar";
const timed = match => match.timed ? fmtTime.format(new Date(match.date)) : "Hora por confirmar";
const ordered = match => match.home ? [match.ours,match.theirs] : [match.theirs,match.ours];
const knownScore = match => ordered(match).every(Number.isFinite);
const matchLink = match => "#partido/" + encodeURIComponent(match.id);
const fixtureName = match => match.home ? "Sevilla FC – " + match.rival : match.rival + " – Sevilla FC";
const scoreText = match => knownScore(match) ? ordered(match).join(" – ") : "–";
const shortTitle = match => match.status === "live" ? match.statusName?.includes("HALFTIME") ? "Descanso" : `En directo · ${match.minute || "En juego"}` :
  {final:"Finalizado",postponed:"Aplazado",cancelled:"Cancelado",scheduled:timed(match)}[match.status] ?? "Pendiente";
const rosterPlayers = () => state.roster?.groups.slice(0,4).flatMap(group => group.people) ?? [];
const sevillaLineup = match => match.squads?.find(team => team.id === TEAM)?.players ?? [];
const latestPast = () => state.matches.filter(m => m.status === "final" && asDate(m.date) <= Date.now()).at(-1);
const upcoming = () => state.matches.find(m => m.status === "scheduled" && asDate(m.date) > Date.now());
const liveMatch = () => state.matches.find(m => (m.status === "live" || state.details.get(m.id)?.match.status === "live") && Math.abs(asDate(m.date)-Date.now()) < 4 * 3600000);
const openingMatch = () => liveMatch() ?? upcoming() ?? latestPast();
const combined = match => state.details.get(match.id)?.match ?? match;
const visibleOptions = (values, chosen) => values.map(([value,name]) => `<option value="${escape(value)}"${String(value) === String(chosen) ? " selected" : ""}>${escape(name)}</option>`).join("");

async function api(name, body) {
  const request = body === undefined ? undefined : {
    method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)
  };
  const res = await fetch(new URL("api/" + name,root),request);
  if (!res.headers.get("content-type")?.includes("application/json")) throw new Error("La versión con servidor no está disponible.");
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? "No se pudo completar la solicitud.");
  return data;
}

function notify(message) {
  const notice = $("#notice");
  notice.textContent = message;
  notice.hidden = false;
  clearTimeout(state.alertTimer);
  state.alertTimer = setTimeout(() => { notice.hidden = true; },4400);
}
function soundUI() {
  $("#sound").setAttribute("aria-pressed",String(settings.sound));
  $("#sound").setAttribute("aria-label",settings.sound ? "Silenciar celebraciones" : "Activar sonido de las celebraciones");
  $("#sound-setting").checked = settings.sound;
}
async function setSound(enabled) {
  settings.sound = enabled;
  if (enabled && !await unlockSound()) notify("El sonido se activará cuando el navegador permita reproducirlo.");
  putLocal("settings",settings);
  soundUI();
}
$("#sound").addEventListener("click",() => void setSound(!settings.sound));
$("#sound-setting").addEventListener("change",event => void setSound(event.target.checked));
document.addEventListener("pointerdown",() => { if(settings.sound) void unlockSound(); },{ once:true });
$("#preferences").addEventListener("change",event => {
  const input = event.target;
  if(input.id === "sound-setting") return;
  if(input.id === "motion-setting") settings.reduced=input.checked;
  else if(input.id === "favorite") settings.favorite=input.value;
  else if(["lineup","kickoff","result"].includes(input.name)) settings[input.name]=input.checked;
  putLocal("settings",settings);
  fillPreferences();
  $("#preference-status").textContent="Preferencias guardadas en este navegador.";
});
function fillPreferences() {
  $("#motion-setting").checked=Boolean(settings.reduced);
  for(const key of ["lineup","kickoff","result"]) $(`[name=${key}]`).checked=Boolean(settings[key]);
  const players=rosterPlayers().map(p=>[p.id,p.name]);
  $("#favorite").innerHTML=visibleOptions([["","Elige un jugador"],...players],settings.favorite);
  const favorite=rosterPlayers().find(p=>p.id===settings.favorite);
  const link=$("#favorite-link");
  link.hidden=!favorite?.profile;
  if(favorite?.profile) {
    link.href=favorite.profile;
    link.target="_blank";
    link.rel="noopener";
  }
  soundUI();
}
function showGoal(match,title) {
  celebrate({ title, score: fixtureName(match) + " · " + scoreText(match), audible:settings.sound,
    reduced:settings.reduced || matchMedia("(prefers-reduced-motion: reduce)").matches });
}
function onLive(match) {
  if (match.status !== "live" || !Number.isInteger(match.ours) || !Number.isInteger(match.theirs)) return;
  const previous = state.goalTotals.get(match.id);
  state.goalTotals.set(match.id,match.ours);
  const initial = previous === undefined;
  const key = match.id + ":welcome";
  const wasSeen = state.goalSeen.has(key) || getSession(key);
  if (initial && match.ours > match.theirs && !wasSeen) {
    state.goalSeen.add(key);
    putSession(key);
    showGoal(match,"¡Va ganando el Sevilla!");
  } else if (!initial && match.ours > previous) {
    const goals = (match.events ?? []).filter(e => e.goal && e.teamId === TEAM);
    const last = goals.at(-1);
    const goalKey = match.id + ":goal:" + (last?.id ?? match.ours);
    if (!state.goalSeen.has(goalKey) && !getSession(goalKey)) {
      state.goalSeen.add(goalKey);
      putSession(goalKey);
      showGoal(match,"¡Gol del Sevilla!");
    }
  }
}
function getSession(key) {
  try { return sessionStorage.getItem("ntr-" + key); } catch { return null; }
}
function putSession(key) {
  try { sessionStorage.setItem("ntr-" + key,"1"); } catch { /* sesión sin almacenamiento */ }
}
function matchAlerts(match,old) {
  if(!old) return;
  const lineup = Boolean(sevillaLineup(match).some(p=>p.starter));
  const signals = [
    ["lineup",lineup && !sevillaLineup(old).some(p=>p.starter) && match.status !== "final","Ya está disponible el once del Sevilla."],
    ["kickoff",old.status === "scheduled" && match.status === "live","Empieza el partido del Sevilla."],
    ["result",old.status === "live" && match.status === "final",fixtureName(match) + " · " + scoreText(match) + " · Final"]
  ];
  for (const [key,hit,msg] of signals) {
    const unique=match.id+":"+key;
    if (settings[key] && hit && !state.noticeSeen.has(unique)) {
      state.noticeSeen.add(unique);
      notify(msg);
    }
  }
}
function countdown(match) {
  const seconds=Math.max(0,Math.floor((asDate(match.date)-Date.now())/1000));
  const hours=Math.floor(seconds/3600), mins=Math.floor(seconds/60)%60;
  if(!match.timed || !seconds || hours >= 48) return "";
  return `<p class="meta">Empieza en <strong>${hours ? hours + " h " : ""}${mins} min</strong></p>`;
}
function scoreboard(match,detailed=false) {
  const club={name:"Sevilla FC", logo:crest};
  const rival={name:match.rival, logo:match.rivalLogo};
  const [left,right]=match.home ? [club,rival] : [rival,club];
  const badge=team=>{
    const logo=team.logo===crest ? escape(crest) : safeUrl(team.logo);
    return `<div class="score-team"><span class="team-mark"><span class="mark-fallback" aria-hidden="true">${escape(team.name.split(/\s+/).slice(0,2).map(part=>part[0]).join("").toUpperCase())}</span>${logo ? `<img src="${logo}" alt="" width="58" height="58">` : ""}</span><span>${escape(team.name)}</span></div>`;
  };
  const showScore=["final","live"].includes(match.status) && knownScore(match);
  const title=detailed ? `<h1>${escape(fixtureName(match))}</h1>` : "";
  const tv=match.broadcasts?.length ? ` · ${escape(match.broadcasts.join(", "))}` : "";
  const center=showScore ? `<strong class="score-number">${scoreText(match)}</strong>` :
    `<strong class="kickoff-time${match.timed ? "" : " pending"}">${escape(match.status==="scheduled" ? timed(match) : shortTitle(match))}</strong>`;
  const status=[match.status==="scheduled" ? "" : shortTitle(match),match.venue].filter(Boolean).map(escape).join(" · ");
  return `<div class="scoreboard">${title}
  <p class="match-context">${escape(match.competition)} <span aria-hidden="true">/</span> ${escape(dateText(match,true))}</p>
  <div class="score-line">${badge(left)}${center}${badge(right)}</div>
  ${status || tv ? `<p class="${match.status==="live" ? "live" : "meta"}">${status}${tv}</p>` : ""}
  ${match.status === "scheduled" ? countdown(match) : ""}
  </div>`;
}
function renderHome() {
  const raw=openingMatch();
  if(!raw) { $("#match-home").innerHTML='<h2>Modo Partido</h2><p>No hay partidos disponibles.</p><a href="https://sevillafc.es/equipos/primer-equipo">Consultar al club ↗</a>'; return; }
  const match=combined(raw), last=latestPast();
  const cta = match.status==="final" ? "Resultado y votación" : match.status==="live" ? "Seguir el partido" : "Ver próximo partido";
  const current={live:"En directo",final:"Último partido",scheduled:"Próximo partido",postponed:"Aplazado",cancelled:"Cancelado"}[match.status];
  $("#match-home").innerHTML=`<div class="match-heading"><h2>Modo Partido</h2><span class="match-state${match.status==="live" ? " is-live" : ""}">${escape(current)}</span></div>${scoreboard(match)}
    <div class="actions"><a class="button" href="${matchLink(match)}">${cta}</a>
    ${match.status==="scheduled" && match.timed ? '<a class="button secondary" href="#porra">Hacer mi porra</a>' : ""}</div>
    ${last && last.id!==match.id ? `<p class="last-match meta">Último resultado · <a href="${matchLink(last)}">${escape(fixtureName(last))} · ${scoreText(last)}</a></p>` : ""}
    ${state.stale ? `<p class="meta">Mostrando los últimos datos disponibles${state.updated ? " · " + fmtShort.format(new Date(state.updated)) : ""}.</p>` : ""}`;
}
const matchRow = raw => {
  const match=combined(raw);
  return `<div class="row"><div><a href="${matchLink(match)}">${escape(fixtureName(match))}</a><small>${escape(dateText(match,true))} · ${escape(match.competition)}</small></div><strong>${match.status === "final" ? scoreText(match) : escape(shortTitle(match))}</strong></div>`;
};
function renderCalendar() {
  const filter=$("#competition");
  const leagues=[...new Map(state.matches.map(m=>[m.league,m.competition])).entries()];
  filter.innerHTML=visibleOptions([["","Todas"],...leagues],state.competition);
  const matches=state.matches.filter(m=>!state.competition||m.league===state.competition);
  $("#upcoming").innerHTML=matches.filter(m=>["scheduled","postponed","live"].includes(m.status) && asDate(m.date)>Date.now()-3*86400000).map(matchRow).join("") || "<p class='meta'>No hay encuentros próximos para esta competición.</p>";
  $("#results").innerHTML=matches.filter(m=>["final","cancelled"].includes(m.status)).reverse().map(matchRow).join("") || "<p class='meta'>Todavía no hay resultados para esta competición.</p>";
  $("#standings").innerHTML=state.standings.length ? `<table class="table"><thead><tr><th>Pos.</th><th>Equipo</th><th>PJ</th><th>DG</th><th>Pts.</th></tr></thead><tbody>${state.standings.map(row=>`<tr${row.id===TEAM?' class="our-team"':""}><td>${row.rank}</td><th scope="row">${escape(row.name)}</th><td>${row.played}</td><td>${row.diff}</td><td><strong>${row.points}</strong></td></tr>`).join("")}</tbody></table>` : "<p>Clasificación pendiente de actualizar.</p>";
}
$("#competition").addEventListener("change",e=>{state.competition=e.target.value;renderCalendar();});
function renderRoster() {
  if(!state.roster?.groups) return;
  const date = state.roster.checked ? fmtShort.format(new Date(state.roster.checked)) : "sin fecha";
  $("#roster-status").innerHTML=`Datos consultados el ${escape(date)} en la <a href="${OFFICIAL}" target="_blank" rel="noopener">web oficial del Sevilla FC ${arrow}</a>.`;
  $("#roster").innerHTML=state.roster.groups.map((group,i)=>`<section aria-labelledby="group-${i}">
    <h2 id="group-${i}">${escape(group.title)}</h2><div class="players">${group.people.map(person=>`<article class="photo-card">
    <div class="photo">${person.photo ? `<img loading="lazy" decoding="async" src="${safeUrl(person.photo)}" alt="" width="230" height="160">`:""}
    ${i<4 && Number(person.number)>0 ? `<span class="number">${escape(person.number)}</span>` : ""}</div>
    <div class="info"><strong>${escape(person.name)}</strong>${i===4 ? `<small>${escape(person.role)}</small>` : ""}
    ${person.profile ? `<a href="${safeUrl(person.profile)}" target="_blank" rel="noopener" aria-label="Ver ficha oficial de ${escape(person.name)}">Ver ficha oficial ${arrow}</a>` : ""}</div></article>`).join("")}</div></section>`).join("");
}
function renderArchive() {
  const today=new Intl.DateTimeFormat("en-CA",{month:"2-digit",day:"2-digit",timeZone:"Europe/Madrid"}).formatToParts(new Date());
  const month=today.find(p=>p.type==="month").value, day=today.find(p=>p.type==="day").value;
  const featured=archive.find(item=>item.date?.endsWith(month+"-"+day)) ?? archive[Math.floor(Date.now()/604800000)%archive.length];
  const tile=item=>`<article class="panel"><p class="meta">${escape(item.category)}${item.date ? " · "+dateText(item,true) : ""}</p><h2><a href="#historia/${item.id}">${escape(item.title)}</a></h2><p>${escape(item.text[0])}</p></article>`;
  $("#home-archive").innerHTML=`<article class="feature"><p class="feature-section"><a href="#archivo">Archivo de Nervión ${arrow}</a></p>
  <p class="feature-date">${escape(featured.category)}${featured.date ? " · "+dateText(featured,true) : ""}</p>
  <h2><a href="#historia/${featured.id}">${escape(featured.title)}</a></h2>
  <p class="feature-summary">${escape(featured.text[0])}</p>
  <a class="feature-link" href="#historia/${featured.id}">Leer la historia ${arrow}</a></article>`;
  $("#archive-list").innerHTML=`<div class="archive-list">${archive.map(tile).join("")}</div>`;
}
function renderStory(id) {
  const item=archive.find(story=>story.id===id);
  $("#story").innerHTML=item ? `<p class="meta">${escape(item.category)}${item.date ? " · "+dateText(item) : ""}</p><h1>${escape(item.title)}</h1>${item.text.map(p=>`<p>${escape(p)}</p>`).join("")}<a href="${safeUrl(item.source)}" target="_blank" rel="noopener">Historia y palmarés del club ${arrow}</a>` : "<h1>Historia no disponible</h1>";
}
function votePanel(match,participation) {
  if(match.status!=="final")return "";
  const eligible=sevillaLineup(match).filter(p=>p.played);
  if(!eligible.length)return '<section class="panel"><h2>El mejor del Sevilla</h2><p>Votación pendiente de la lista de jugadores que disputaron el partido.</p></section>';
  const total=participation?.votes?.reduce((sum,v)=>sum+v.total,0) ?? 0;
  let form="";
  if(state.server && participation?.voteOpen && state.user) form=`<form class="form-grid" data-action="vote" data-id="${match.id}"><label>Jugador <select name="player" required>
    ${visibleOptions([["","Selecciona un jugador"],...eligible.map(p=>[p.id,p.name])],participation.mine)}</select></label>
    <button class="button">${participation.mine ? "Cambiar voto" : "Votar"}</button></form>`;
  else if(state.server && participation?.voteOpen) form='<a href="#mi-sevilla" class="button">Iniciar sesión para votar</a>';
  else if(!state.server) form='<p class="meta">La votación compartida está disponible en la versión con servidor.</p>';
  else form='<p class="meta">La votación ha cerrado.</p>';
  let result="";
  if(total){
    const votes=participation.votes.map(item=>({ ...item, name:eligible.find(p=>p.id===item.player)?.name ?? "Jugador", pct:Math.round(item.total/total*100) }));
    const best=votes.filter(item=>item.total===votes[0].total).map(item=>item.name).join(" y ");
    result=`<p><strong>${participation.voteOpen ? "En cabeza" : "Elegido por la afición"} · ${escape(best)}</strong> · ${total} ${total===1?"voto":"votos"}</p>
      ${votes.map(v=>`<div class="vote-row"><span>${escape(v.name)}</span><meter min="0" max="100" value="${v.pct}" aria-label="Porcentaje de ${escape(v.name)}"></meter><strong>${v.pct}%</strong></div>`).join("")}`;
  }
  return `<section class="panel"><h2>El mejor del Sevilla</h2>${form}${result}</section>`;
}
function lineups(match) {
  if(!match.squads?.some(team=>team.players.some(p=>p.starter))) return "";
  return `<section class="panel"><h2>Alineaciones</h2><div class="lineups">${match.squads.map(team=>`
    <div><h3>${escape(team.name)}</h3><ol class="squad">${team.players.filter(p=>p.starter).map(p=>`<li>${escape(p.number)} · ${escape(p.name)}</li>`).join("")}</ol>
    ${team.players.some(p=>p.played&&!p.starter) ? `<h3>Entraron desde el banquillo</h3><ul>${team.players.filter(p=>p.played&&!p.starter).map(p=>`<li>${escape(p.name)}</li>`).join("")}</ul>` : ""}</div>`).join("")}</div></section>`;
}
function renderDetail(id) {
  const match=state.details.get(id)?.match ?? state.matches.find(m=>m.id===id);
  if(!match) {$("#detail").innerHTML="<h1>Partido no disponible</h1>";return;}
  const entry=state.details.get(id);
  const eventLabel=event=>event.goal ? "Gol" : /var/.test(event.type) ? "VAR" : /substitution/.test(event.type) ? "Cambio" :
       /yellow/.test(event.type) ? "Amarilla" : /red/.test(event.type) ? "Roja" : "Incidencia";
  const timeline=match.events?.length ? `<section class="panel"><h2>Cronología</h2><ol class="timeline">${match.events.map(event=>`
    <li><time>${escape(event.minute)}</time><strong>${eventLabel(event)}${event.team ? " · " + escape(event.team) : ""}</strong> · ${escape(event.text)}</li>`).join("")}</ol></section>` : "";
  $("#detail").innerHTML=`<section class="panel match-panel">${scoreboard(match,true)}
   ${entry?.stale ? '<p class="meta">La ficha muestra los últimos datos disponibles.</p>' : ""}
   <div class="actions">${match.status==="scheduled" && match.timed ? `<button class="button" data-calendar="${match.id}">Guardar en mi calendario</button><a class="button secondary" href="#porra/${match.id}">Hacer mi porra</a>` : ""}
   ${match.status==="final" ? `<a class="button secondary" href="https://sevillafc.es/actualidad" target="_blank" rel="noopener">Crónicas y vídeos del club ${arrow}</a>` : ""}</div></section>
   ${votePanel(match,entry?.participation)}${timeline}${lineups(match)}`;
}
function saveCalendar(id) {
  const match=state.matches.find(m=>m.id===id);
  if(!match?.timed || match.status!=="scheduled") return;
  const stamp=date=>new Date(date).toISOString().replace(/[-:]|\.\d{3}/g,"");
  const clean=value=>String(value??"").replaceAll("\\","\\\\").replaceAll(";","\\;").replaceAll(",","\\,").replace(/[\r\n]+/g," ");
  const lines=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Nunca Te Rindas//Calendario//ES","BEGIN:VEVENT",
    "UID:"+match.id+"@ntr","DTSTAMP:"+stamp(Date.now()),"DTSTART:"+stamp(match.date),
    "DTEND:"+stamp(asDate(match.date)+2*3600000),"SUMMARY:"+clean(fixtureName(match)),
    "LOCATION:"+clean(match.venue),"END:VEVENT","END:VCALENDAR",""];
  const url=URL.createObjectURL(new Blob([lines.join("\r\n")],{type:"text/calendar;charset=utf-8"}));
  const link=document.createElement("a");link.href=url;link.download="sevilla-"+match.id+".ics";link.click();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function pickPanel(match) {
  if(!match)return '<section class="panel"><p>Abre la siguiente jornada cuando se confirme el horario.</p></section>';
  const stored=state.details.get(match.id)?.participation;
  const pick=stored?.pick;
  const available=match.status==="scheduled" && match.timed && asDate(match.date)>Date.now();
  const options=visibleOptions([["","Elige goleador"],["none","El Sevilla no marca"],...rosterPlayers().map(p=>[p.name,p.name])],pick?.scorer);
  let form="";
  if(!state.server) form='<p class="meta">La porra y la clasificación compartidas están disponibles en la versión con servidor.</p>';
  else if(!state.user && available) form='<a class="button" href="#mi-sevilla">Iniciar sesión para participar</a>';
  else if(available && (stored?.pickOpen??true)) form=`<form class="form-grid" data-action="pick" data-id="${match.id}">
    <label>Goles Sevilla<input name="ours" type="number" min="0" max="20" required value="${pick?.ours ?? ""}"></label>
    <label>Goles rival<input name="theirs" type="number" min="0" max="20" required value="${pick?.theirs ?? ""}"></label>
    <label>Primer goleador<select name="scorer" required>${options}</select></label><button class="button">Guardar pronóstico</button></form>`;
  else form='<p class="meta">La porra de este partido está cerrada.</p>';
  return `<section class="panel"><h2>${escape(fixtureName(match))}</h2><p class="meta">${escape(dateText(match,true))} · ${escape(shortTitle(match))}</p>
    ${form}${pick ? `<p>Tu pronóstico: ${pick.ours} – ${pick.theirs} · ${escape(pick.scorer==="none"?"El Sevilla no marca":pick.scorer)}${stored.points!=null ? " · "+stored.points+" puntos" : ""}</p>` : ""}</section>`;
}
function renderPorra(id) {
  const raw=state.matches.find(m=>m.id===id) ?? upcoming() ?? latestPast();
  const match=raw && combined(raw);
  const past=latestPast();
  $("#predictions").innerHTML=`${pickPanel(match)}
    <section class="panel"><h2>Puntuación</h2><p>5 puntos por el resultado exacto, o 2 por acertar victoria, empate o derrota. El primer goleador sevillista suma 2 puntos más. En eliminatorias cuentan los 90 minutos y el descuento.</p></section>
    ${state.server ? '<div class="archive-list"><section class="panel"><h2>Clasificación de temporada</h2><div id="ranking-season">Cargando…</div></section><section class="panel"><h2>Clasificación de la jornada</h2><div id="ranking-match">Cargando…</div></section></div>' : ""}
    ${past && past.id!==match?.id ? `<a href="#porra/${past.id}">Ver la última jornada resuelta ${arrow}</a>` : ""}`;
  if(state.server) {
    void showRanking("ranking-season","ranking");
    void showRanking("ranking-match",`ranking/${match?.status==="final" ? match.id : past?.id ?? ""}`);
  }
}
async function showRanking(target,endpoint) {
  const node=document.getElementById(target);
  if(!node) return;
  if(endpoint.endsWith("/")){node.textContent="Aún no hay jornadas resueltas.";return;}
  try {
    const rows=await api(endpoint);
    node.innerHTML=rows.length ? `<table class="table"><thead><tr><th>Pos.</th><th>Aficionado</th><th>Pts.</th></tr></thead><tbody>${rows.map(row=>`<tr${row.alias===state.user?' class="our-team"':""}><td>${row.rank}</td><th scope="row">${escape(row.alias)}</th><td>${row.points}</td></tr>`).join("")}</tbody></table>` : "Aún no hay pronósticos puntuados.";
  } catch(error) {node.textContent=error.message;}
}
function renderProfile() {
  $("#profile").innerHTML=state.user ? `<section class="panel"><h2>${escape(state.user)}</h2>
      <button class="button secondary" id="logout">Cerrar sesión</button></section>` :
    state.server ? `<section class="panel"><h2>Tu cuenta</h2><form class="form-grid" data-action="account"><label>Alias público<input name="alias" required minlength="3" maxlength="24" autocomplete="username"></label>
      <label>Contraseña<input name="password" type="password" required minlength="10" maxlength="128" autocomplete="current-password"></label>
      <button class="button" value="login">Iniciar sesión</button><button class="button secondary" value="register">Crear cuenta</button></form></section>` :
    '<section class="panel"><p class="meta">Las cuentas y la participación compartida necesitan la versión con servidor. Puedes guardar tus preferencias aquí.</p></section>';
  const target=$("#history");
  target.innerHTML="";
  if(!state.user) return;
  target.innerHTML='<section class="panel"><h2>Mi participación</h2><p>Cargando historial…</p></section>';
  void api("history").then(({votes,picks})=>{
    if(!state.user)return;
    target.innerHTML=`<div class="archive-list"><section class="panel"><h2>Mis pronósticos</h2>${picks.map(p=>`<div class="row"><a href="#porra/${p.match}">${escape(p.fixture ? fixtureName(p.fixture) : "Partido")}</a><span>${p.ours} – ${p.theirs}${p.points!=null?" · "+p.points+" pts.":""}</span></div>`).join("")||"<p>Todavía no has hecho tu porra.</p>"}</section>
    <section class="panel"><h2>Mis votos</h2>${votes.map(v=>`<div class="row"><a href="#partido/${v.match}">${escape(v.fixture ? fixtureName(v.fixture) : "Partido")}</a><span>Voto registrado</span></div>`).join("")||"<p>Todavía no has votado.</p>"}</section></div>`;
  }).catch(error=>{target.textContent=error.message;});
}
function syncRoute() {
  const [hash, id=""]=location.hash.replace(/^#/,"").split("/");
  const routes=["inicio","calendario","plantilla","porra","archivo","mi-sevilla","partido","historia","carrera"];
  const page=routes.includes(hash) ? hash : hash==="partidos" ? "calendario" : "inicio";
  state.route=[page,id];
  document.querySelectorAll(".view").forEach(section=>{section.hidden=section.id!==page;});
  document.querySelectorAll("nav a").forEach(link=>{
    if(link.hash==="#"+(page==="partido"?"calendario":page==="historia"?"archivo":page))link.setAttribute("aria-current","page");
    else link.removeAttribute("aria-current");
  });
  document.title=page==="inicio" ? "Nunca Te Rindas · Sevilla FC" : `${document.getElementById(page)?.querySelector("h1")?.textContent ?? (page==="partido"?"Partido":"Archivo")} · Nunca Te Rindas`;
  if(page==="partido"){renderDetail(id);void refreshDetail(id, { force:true });}
  if(page==="porra"){
    renderPorra(id);
    const match=state.matches.find(m=>m.id===id) ?? upcoming() ?? latestPast();
    if(match)void refreshDetail(match.id,{ force:true });
  }
  if(page==="mi-sevilla"){fillPreferences();renderProfile();}
  if(page==="historia")renderStory(id);
  if(page==="carrera")renderCareer(result => celebrate({
    ...result, audible:settings.sound, reduced:settings.reduced || matchMedia("(prefers-reduced-motion: reduce)").matches
  }));
}
window.addEventListener("hashchange",()=>{syncRoute();window.scrollTo(0,0);});
document.addEventListener("click",event=>{
  const button=event.target.closest("[data-calendar],#logout");
  if(!button)return;
  if(button.dataset.calendar)saveCalendar(button.dataset.calendar);
  else void api("logout",{}).then(()=>{state.user=null;state.details.clear();renderProfile();notify("Sesión cerrada.");}).catch(error=>notify(error.message));
});
document.addEventListener("submit",async event=>{
  const form=event.target.closest("form[data-action]");
  if(!form)return;
  event.preventDefault();
  const data=Object.fromEntries(new FormData(form));
  const button=event.submitter;
  if(button)button.disabled=true;
  try {
    if(form.dataset.action==="account"){
      const user=await api(button?.value==="register" ? "register" : "login",data);
      state.user=user.alias;state.details.clear();renderProfile();notify("Sesión iniciada.");
    } else {
      if(form.dataset.action==="pick"){data.ours=Number(data.ours);data.theirs=Number(data.theirs);}
      const result=await api(form.dataset.action+"/"+form.dataset.id,data);
      const entry=state.details.get(form.dataset.id);
      if(entry)entry.participation=result;
      if(state.route[0]==="partido")renderDetail(state.route[1]);
      if(state.route[0]==="porra")renderPorra(state.route[1]);
      notify(form.dataset.action==="pick"?"Pronóstico guardado.":"Voto guardado.");
    }
  } catch(error){notify(error.message);}
  finally{if(button)button.disabled=false;}
});
const pendingDetails=new Map();
async function refreshDetail(id, { force=false }={}) {
  const match=state.matches.find(m=>m.id===id);
  if(!match)return;
  const cached=state.details.get(id);
  const age=Date.now()-(cached?.checked??0);
  const interval=match.status==="live" || Math.abs(Date.now()-asDate(match.date))<4*3600000 ? 15000:180000;
  if(!force && age<interval)return;
  if(pendingDetails.has(id))return pendingDetails.get(id);
  const job=(async()=>{
    try {
      const result=state.server ? await api("match/"+id) : {data:await loadMatch(match)};
      if(!result.data)return;
      const data=result.data;
      state.details.set(id,{match:data,participation:result.participation,stale:result.stale,checked:Date.now()});
      if(!result.stale){
        matchAlerts(data,cached?.match??match);
        if(data.status==="live")onLive(data);
      }
      const [page,selected]=state.route;
      const focused=document.activeElement?.closest?.("form[data-action]");
      if(page==="partido" && selected===id && !focused)renderDetail(id);
      if(page==="porra" && !focused && (selected===id || (!selected && (upcoming()??latestPast())?.id===id)))renderPorra(selected);
      if(page==="inicio")renderHome();
    } catch {
      if(cached)cached.stale=true;
      if(state.route[0]==="partido" && state.route[1]===id && !document.activeElement?.closest?.("form[data-action]"))renderDetail(id);
    }
  })();
  pendingDetails.set(id,job);
  try {return await job;} finally {pendingDetails.delete(id);}
}
async function refreshSchedule() {
  try {
    const source=state.server ? await api("schedule") : {data:await loadSchedule(state.matches),updated:Date.now()};
    if(source.data?.length)state.matches=source.data;
    state.stale=Boolean(source.stale);
    state.updated=source.updated ?? state.updated;
  } catch { state.stale=true; }
  const [page,id]=state.route;
  if(page==="inicio")renderHome();
  if(page==="calendario")renderCalendar();
  if(page==="porra" && !document.activeElement?.closest?.("form[data-action]"))renderPorra(id);
  const active=openingMatch();
  if(active)void refreshDetail(active.id);
  if(page==="partido")void refreshDetail(id);
}
async function refreshStandings() {
  try {
    const source=state.server ? (await api("standings")).data : await loadStandings();
    if(source?.length)state.standings=source;
    if(state.route[0]==="calendario")renderCalendar();
  } catch { /* conserva la última tabla disponible */ }
}
async function refreshRoster() {
  try {
    const source=state.server ? (await api("roster")).data : (await fetchJSON(asset("initial.json"))).roster;
    if(source?.groups?.length===5){
      state.roster=source;
      renderRoster();
      fillPreferences();
    }
  } catch { /* conserva la última plantilla disponible */ }
}
const questions=[
  ["¿Cómo se llama el estadio del Sevilla FC?",["Ramón Sánchez-Pizjuán","Nuevo Los Cármenes","La Rosaleda"],0],
  ["¿En qué barrio juega el Sevilla como local?",["Triana","Nervión","La Macarena"],1],
  ["¿Con qué colores se identifica el Sevilla FC?",["Azul y blanco","Verde y blanco","Rojo y blanco"],2]
];
let quizIndex=0, quizScore=0;
function question() {
  const item=questions[quizIndex];
  $("#next-question").hidden=true;
  $("#answers").replaceChildren();
  $("#quiz-status").textContent="";
  if(!item){$("#question").textContent=quizScore+" de "+questions.length+" aciertos.";return;}
  $("#question").textContent=item[0];
  for(const [index,label] of item[1].entries()){
    const button=document.createElement("button");
    button.className="button secondary";button.textContent=label;
    button.addEventListener("click",()=>{
      const right=index===item[2];
      if(right)quizScore++;
      $("#quiz-status").textContent=right?"¡Correcto!":"Respuesta correcta: "+item[1][item[2]];
      for(const choice of $("#answers").children)choice.disabled=true;
      $("#next-question").hidden=false;
      $("#next-question").focus();
    });
    $("#answers").append(button);
  }
}
$("#open-quiz").addEventListener("click",()=>{quizIndex=0;quizScore=0;question();$("#quiz").showModal();});
$("#next-question").addEventListener("click",()=>{quizIndex++;question();});

async function start() {
  renderArchive();
  fillPreferences();
  const bootstrap=await fetchJSON(asset("initial.json")).catch(()=>null);
  if(bootstrap){
    state.matches=bootstrap.matches??[];
    state.standings=bootstrap.standings??[];
    state.roster=bootstrap.roster;
    state.updated=asDate(bootstrap.checked)||null;
  }
  state.stale=true;
  const session=await api("me").catch(()=>null);
  state.server=Boolean(session);
  state.user=session?.alias??null;
  renderHome();renderCalendar();renderRoster();fillPreferences();syncRoute();
  void refreshSchedule();void refreshStandings();void refreshRoster();
  setInterval(()=>{if(!document.hidden)void refreshSchedule();},60000);
  setInterval(()=>{
    if(document.hidden)return;
    const active=openingMatch();
    if(active && (liveMatch() || Math.abs(asDate(active.date)-Date.now())<4*3600000))void refreshDetail(active.id);
    if(state.route[0]==="partido")void refreshDetail(state.route[1]);
  },15000);
  setInterval(()=>{if(!document.hidden)void refreshRoster();},3600000);
  setInterval(()=>{if(!document.hidden)void refreshStandings();},7200000);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)void refreshSchedule();});
}
void start();
