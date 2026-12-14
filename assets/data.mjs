export const TEAM = "243";
export const OFFICIAL = "https://sevillafc.es/equipos/primer-equipo";
const leagues = { "esp.1": "LaLiga", "esp.copa_del_rey": "Copa del Rey", "esp.super_cup": "Supercopa", "uefa.champions": "Champions League", "uefa.europa": "Europa League", "uefa.europa.conf": "Conference League" };
const espn = "https://site.api.espn.com/apis/site/v2/sports/soccer";
export async function fetchJSON(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(9000) });
  if (!response.ok) throw new Error("Fuente no disponible");
  return response.json();
}
export const asDate = value => value ? new Date(value).getTime() : NaN;
export const scheduleOrder = (a, b) => asDate(a.date) - asDate(b.date);
const points = value => value == null || value === "" ? null : Number(typeof value === "object" ? value.value ?? value.displayValue : value);

export function matchFrom(event, league) {
  const game = event.competitions?.[0];
  const ours = game?.competitors?.find(item => String(item.id) === TEAM);
  const rival = game?.competitors?.find(item => String(item.id) !== TEAM);
  if (!ours || !rival || !event.date || !event.id) return null;
  const type = game.status?.type ?? {};
  const name = type.name ?? "";
  const status = /POSTPON|SUSPEND|ABANDON|DELAY/.test(name) ? "postponed" :
    /CANCEL|FORFEIT/.test(name) ? "cancelled" :
    type.completed ? "final" : type.state === "in" ? "live" : "scheduled";
  return {
    id: String(event.id), season: event.season?.year, date: event.date, timed: (event.timeValid ?? game.timeValid) !== false && !/TBD/.test(name),
    league, competition: leagues[league] ?? league, status, minute: game.status?.displayClock,
    statusName: name, venue: game.venue?.fullName, home: ours.homeAway === "home", rival: rival.team.displayName,
    rivalLogo: rival.team.logo ?? rival.team.logos?.[0]?.href, ours: points(ours.score), theirs: points(rival.score)
  };
}

export async function loadSchedule(previous = []) {
  const groups = await Promise.all(Object.keys(leagues).map(async league => {
    const results = await Promise.allSettled(["", "?fixture=true"].map(query => fetchJSON(`${espn}/${league}/teams/${TEAM}/schedule${query}`)));
    if (results.every(r => r.status === "rejected") && league === "esp.1") throw new Error("Calendario no disponible");
    const matches = new Map(previous.filter(m => m.league === league).map(m => [m.id, m]));
    for (const result of results) {
      if (result.status !== "fulfilled" || !Array.isArray(result.value.events)) continue;
      for (const raw of result.value.events) {
        const match = matchFrom(raw, league);
        if (match) matches.set(match.id, match);
      }
    }
    return [...matches.values()];
  }));
  return groups.flat().sort(scheduleOrder);
}

export async function loadStandings() {
  const raw = await fetchJSON("https://site.api.espn.com/apis/v2/sports/soccer/esp.1/standings");
  const rows = raw.children?.flatMap(group => group.standings?.entries ?? []) ?? [];
  if (rows.length < 10) throw new Error("Clasificación incompleta");
  return rows.map(({ team, stats }) => {
    const stat = Object.fromEntries(stats.map(s => [s.name, s.value]));
    return { id: String(team.id), name: team.displayName, rank: stat.rank, played: stat.gamesPlayed, diff: stat.pointDifferential, points: stat.points };
  }).sort((a, b) => a.rank - b.rank);
}

export async function loadMatch(match) {
  const raw = await fetchJSON(`${espn}/${match.league}/summary?event=${encodeURIComponent(match.id)}`);
  const game = matchFrom({ ...raw.header, date: raw.header?.competitions?.[0]?.date }, match.league);
  if (!game) throw new Error("Ficha no disponible");
  const plays = (raw.keyEvents ?? []).filter(e => e.text && /goal|card|substitution|var/.test(e.type?.type ?? ""));
  const events = plays.map(e => ({
    id: String(e.id), type: e.type.type, minute: e.clock?.displayValue, period: e.period?.number,
    team: e.team?.displayName, teamId: String(e.team?.id), text: e.shortText ?? e.text, shootout: Boolean(e.shootout),
    goal: Boolean(e.scoringPlay && !e.shootout), playerId: e.participants?.[0]?.athlete?.id,
    player: e.participants?.[0]?.athlete?.displayName
  }));
  const squads = (raw.rosters ?? []).map(team => ({
    id: String(team.team.id), name: team.team.displayName,
    players: (team.roster ?? []).filter(p => p.athlete?.id).map(p => ({
      id: String(p.athlete.id), name: p.athlete.displayName, number: p.jersey, starter: p.starter, played: p.starter || p.subbedIn
    }))
  }));
  const final90 = game.status === "final" && (raw.header?.competitions?.[0]?.status?.period ?? 0) <= 2
    ? [game.ours, game.theirs] : game.status === "final" && events.some(e => e.goal)
      ? [TEAM, "rival"].map(team => events.filter(e => e.goal && e.period <= 2 && (team === TEAM ? e.teamId === TEAM : e.teamId !== TEAM)).length)
      : null;
  const finishedAt = [...(raw.keyEvents ?? [])].reverse()
    .find(event => /full-time|match-end|end-match/.test(event.type?.type ?? ""))?.wallclock;
  const broadcasts = (raw.broadcasts ?? []).filter(b => ["es", "esp"].includes(String(b.region).toLowerCase())).map(b => b.media?.name).filter(Boolean);
  return { ...match, ...game, season: game.season ?? match.season, venue: raw.gameInfo?.venue?.fullName ?? match.venue,
    events, squads, broadcasts: [...new Set(broadcasts)], final90, finishedAt };
}
