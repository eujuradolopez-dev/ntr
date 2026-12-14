export const clubs = [
  ["sev", "Sevilla FC", 76], ["mad", "Real Madrid", 87],
  ["bar", "FC Barcelona", 86], ["atl", "Atlético de Madrid", 83],
  ["ath", "Athletic Club", 79], ["vil", "Villarreal", 78],
  ["val", "Valencia", 72], ["bet", "Real Betis", 77]
];
export const positions = {
  delantero: { title: "Delantero", values: [74, 62, 49], actions: ["shoot", "pass", "press"] },
  medio: { title: "Centrocampista", values: [62, 75, 58], actions: ["pass", "shoot", "press"] },
  defensa: { title: "Defensa", values: [49, 62, 76], actions: ["press", "pass", "shoot"] },
  portero: { title: "Portero", values: [40, 61, 78], actions: ["save", "launch", "wait"] }
};
export const skills = ["Definición", "Pase", "Defensa"];
export const actions = {
  shoot: "Buscar el disparo", pass: "Dar el último pase", press: "Presionar y robar",
  save: "Salir a por el balón", launch: "Buscar el contragolpe", wait: "Aguantar en portería"
};
export const cupRounds = ["Cuartos", "Semifinal", "Final"];
const strength = id => clubs.find(club => club[0] === id)[2];
export const clubName = id => clubs.find(club => club[0] === id)?.[1] ?? "";
export const competition = fixture => fixture.kind === "league" ? "Liga · Jornada " + (fixture.round + 1) : "Copa · " + cupRounds[fixture.round];
const phases = [30, 60, 90];

function leagueRounds() {
  const ring = clubs.map(club => club[0]);
  const first = [];
  for (let round = 0; round < ring.length - 1; round++) {
    first.push(ring.slice(0, ring.length / 2).map((team, index) => {
      const pair = [team, ring[ring.length - index - 1]];
      return (round + index) % 2 ? pair.reverse() : pair;
    }));
    ring.splice(1, 0, ring.pop());
  }
  return [...first, ...first.map(round => round.map(([home, away]) => [away, home]))];
}
const rounds = leagueRounds();
const program = rounds.flatMap((_, round) => {
  const slot = [3, 7, 11].indexOf(round);
  const fixture = { kind: "league", round };
  return slot < 0 ? [fixture] : [fixture, { kind: "cup", round: slot }];
});
const emptyTotals = () => ({ matches: 0, goals: 0, assists: 0, saves: 0, stops: 0, rating: 0 });
const emptySeason = () => ({
  cursor: 0, usedTraining: false, cup: [[["sev", "val"], ["atl", "vil"], ["bar", "bet"], ["mad", "ath"]]],
  league: clubs.map(([id]) => ({ id, played: 0, won: 0, drawn: 0, lost: 0, for: 0, against: 0, points: 0 })),
  results: [], totals: emptyTotals()
});

export function newCareer(name, number, position) {
  const clean = typeof name === "string" ? name.trim() : "";
  if (clean.length < 2 || clean.length > 24 || !Number.isInteger(number) || number < 1 || number > 99 || !Object.hasOwn(positions, position)) return null;
  return { version: 1, player: { name: clean, number, position, attributes: [...positions[position].values], xp: 0 },
    season: 1, ...emptySeason(), history: [], titles: [], match: null };
}
export function readCareer(source) {
  try {
    const data = JSON.parse(source);
    if (data?.version === 1 && data.player && newCareer(data.player.name, data.player.number, data.player.position) &&
        Array.isArray(data.player.attributes) && data.player.attributes.length === 3 && data.player.attributes.every(Number.isFinite) &&
        Number.isFinite(data.player.xp) && Number.isInteger(data.cursor) && data.cursor >= 0 && data.cursor <= program.length &&
        Number.isInteger(data.season) && data.season > 0 && Array.isArray(data.cup) && data.cup.length >= 1 && data.cup.length <= 4 &&
        data.cup.every(round => Array.isArray(round) && round.every(pair => Array.isArray(pair) && pair.every(id => clubs.some(c => c[0] === id)))) &&
        Array.isArray(data.league) && data.league.length === clubs.length && data.league.every(team => clubs.some(c => c[0] === team.id)) &&
        Array.isArray(data.results) && Array.isArray(data.history) && Array.isArray(data.titles) && data.totals &&
        (data.match === null || (data.match && Array.isArray(data.match.score) && Array.isArray(data.match.events) && Number.isInteger(data.match.phase) && data.match.phase >= 0 && data.match.phase < 3))) return data;
  } catch { /* No hay una partida legible. */ }
  return null;
}
export function table(career) {
  return [...career.league].sort((a,b) => b.points - a.points || (b.for - b.against) - (a.for - a.against) ||
    b.for - a.for || clubName(a.id).localeCompare(clubName(b.id), "es"));
}
function fixtureTeams(career, entry) {
  return (entry.kind === "league" ? rounds[entry.round] : career.cup[entry.round])?.find(pair => pair.includes("sev"));
}
export function nextFixture(career) {
  const entry = program[career.cursor];
  const teams = entry && fixtureTeams(career, entry);
  return teams ? { ...entry, teams, home: teams[0] === "sev", rival: teams.find(team => team !== "sev") } : null;
}
const totalsKeys = ["matches", "goals", "assists", "saves", "stops", "rating"];
const addTotals = (totals, values) => totalsKeys.forEach(key => { totals[key] += values[key]; });
export const level = player => 1 + Math.floor(player.xp / 120);
export function train(career, index) {
  if (career.usedTraining || career.match || !nextFixture(career) || !Number.isInteger(index) || index < 0 || index >= skills.length || career.player.attributes[index] >= 95) return false;
  career.player.attributes[index] = Math.min(95, career.player.attributes[index] + 1);
  career.usedTraining = true;
  return true;
}
export function startFixture(career) {
  const fixture = nextFixture(career);
  if (!fixture || career.match) return false;
  career.match = { ...fixture, phase: 0, score: [0, 0], events: [], stats: emptyTotals() };
  return true;
}
function rollGoals(chance, random) {
  let goals = 0;
  for (let tryNumber = 0; tryNumber < 4; tryNumber++) if (random() < chance) goals++;
  return goals;
}
function neutralScore(pair, random) {
  const advantage = (strength(pair[0]) - strength(pair[1])) / 130;
  return [rollGoals(0.39 + advantage, random), rollGoals(0.3 - advantage, random)];
}
function leagueResult(entries, teams, score) {
  for (const [index, id] of teams.entries()) {
    const own = score[index], rival = score[1 - index];
    const row = entries.find(entry => entry.id === id);
    row.played++;
    row.for += own;
    row.against += rival;
    row.won += Number(own > rival);
    row.drawn += Number(own === rival);
    row.lost += Number(own < rival);
    row.points += own > rival ? 3 : own === rival ? 1 : 0;
  }
}
function penaltyScore(random) {
  const home = 3 + Math.floor(random() * 3);
  const away = 3 + Math.floor(random() * 3);
  return home === away ? (random() < .5 ? [home + 1, away] : [home, away + 1]) : [home, away];
}
function advanceCup(career, round, result, random) {
  const survivors = career.cup[round].map(pair => {
    const ours = result && pair.includes("sev");
    const score = ours ? result.score : neutralScore(pair, random);
    const deciding = score[0] === score[1] ? (ours ? result.penalties : penaltyScore(random)) : score;
    return pair[Number(deciding[1] > deciding[0])];
  });
  const upcoming = [];
  for (let index = 0; index < survivors.length; index += 2) upcoming.push(survivors.slice(index,index + 2));
  career.cup[round + 1] = upcoming;
  if (round === 2 && survivors[0] === "sev") career.titles.push({ season: career.season, competition: "Copa" });
}
function skipEliminatedRounds(career, random) {
  while (program[career.cursor]?.kind === "cup" && !nextFixture(career)) {
    advanceCup(career, program[career.cursor].round, null, random);
    career.cursor++;
  }
}
function closeMatch(career, random) {
  const match = career.match;
  const [ours, theirs] = match.home ? match.score : [...match.score].reverse();
  if (match.kind === "cup" && ours === theirs) match.penalties = penaltyScore(random);
  const deciding = match.penalties ?? match.score;
  const won = deciding[Number(!match.home)] > deciding[Number(match.home)];
  match.stats.matches = 1;
  match.stats.rating = Math.min(10, Math.round((5.8 + match.stats.goals * 1.25 + match.stats.assists * .85 +
    match.stats.saves * .58 + match.stats.stops * .33 + (won ? .55 : 0)) * 10) / 10);
  addTotals(career.totals, match.stats);
  const before = level(career.player);
  career.player.xp += 20 + (won ? 12 : 0) + match.stats.goals * 15 + match.stats.assists * 10 + match.stats.saves * 7;
  if (level(career.player) > before) {
    career.player.attributes = career.player.attributes.map(value => Math.min(95, value + 1));
  }
  if (match.kind === "league") {
    for (const pair of rounds[match.round]) {
      leagueResult(career.league, pair, pair.includes("sev") ? match.score : neutralScore(pair, random));
    }
  } else advanceCup(career, match.round, match, random);
  career.results.push(match);
  career.match = null;
  career.cursor++;
  career.usedTraining = false;
  skipEliminatedRounds(career, random);
  if (career.cursor === program.length && table(career)[0].id === "sev") career.titles.push({ season: career.season, competition: "Liga" });
}

export function playPhase(career, action, random = Math.random) {
  const match = career.match;
  if (!match || !positions[career.player.position].actions.includes(action)) return null;
  const ours = Number(!match.home), theirs = Number(match.home);
  const minute = phases[match.phase];
  const [finish, pass, defence] = career.player.attributes;
  const rivalry = (strength(match.rival) - 76) / 145;
  const playerName = career.player.name;
  let playerGoal = false;
  let protectedGoal = false;
  const note = (text, type = "play", at = minute) => match.events.push({ minute: at, text, type });
  const goal = (side, text, at = minute) => {
    match.score[side]++;
    note(text, side === ours ? "goal" : "conceded", at);
  };
  if (random() < .25 - rivalry + (match.home ? .065 : 0)) {
    goal(ours, "Gol del Sevilla tras una jugada de equipo.", minute - 14);
  }
  if (action === "shoot") {
    if (random() < finish / 145 - rivalry) {
      goal(ours, "¡Gol de " + playerName + "! Tu disparo bate al portero.");
      match.stats.goals++;
      playerGoal = true;
    } else note("Tu disparo no termina en gol.");
  } else if (action === "pass" || action === "launch") {
    const counter = action === "launch";
    if (random() < pass / (counter ? 175 : 147) - rivalry) {
      goal(ours, (counter ? "Tu saque pone en marcha el contragolpe. " : "") + "¡Asistencia de " + playerName + " y gol del Sevilla!");
      match.stats.assists++;
    } else note(counter ? "El rival corta el contragolpe." : "La defensa corta tu último pase.");
  } else if (random() < defence / (action === "wait" ? 112 : 130) - rivalry) {
    protectedGoal = true;
    if (action === "press") { match.stats.stops++; note("Recuperas el balón y frenas el ataque rival."); }
    else { match.stats.saves++; note("¡Parada de " + playerName + "! El Sevilla sigue en el partido.", "save"); }
  } else note(action === "press" ? "El rival supera tu presión." : "El rival te obliga a rectificar.");
  if (!protectedGoal && random() < .27 + rivalry + (action === "shoot" ? .075 : 0)) {
    goal(theirs, "Marca " + clubName(match.rival) + ".", minute - 1);
  }
  match.events.sort((a,b) => a.minute - b.minute);
  match.phase++;
  if (match.phase === phases.length) closeMatch(career, random);
  return { match, playerGoal, finished: match.phase === phases.length };
}
export function nextSeason(career) {
  if (career.cursor !== program.length || career.match) return false;
  const ranking = table(career);
  career.history.push({ season: career.season, rank: ranking.findIndex(team => team.id === "sev") + 1,
    cupWinner: career.cup[3]?.[0]?.[0], totals: { ...career.totals } });
  Object.assign(career, emptySeason(), { season: career.season + 1 });
  return true;
}
