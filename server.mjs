import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { randomBytes, createHash, scrypt as derive, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { TEAM, loadMatch, loadSchedule, loadStandings } from "./assets/data.mjs";
import { loadRoster } from "./scripts/roster.mjs";

const scrypt = promisify(derive);
const file = process.env.NTR_DB ?? "storage/ntr.sqlite";
const base = new URL("./", import.meta.url);
await mkdir(dirname(resolve(file)), { recursive: true });
const db = new DatabaseSync(file);
db.exec(`
  PRAGMA journal_mode=WAL;
  PRAGMA foreign_keys=ON;
  CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, alias TEXT NOT NULL, handle TEXT UNIQUE NOT NULL, hash TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS picks(match TEXT NOT NULL, user INTEGER NOT NULL REFERENCES users(id), ours INTEGER NOT NULL, theirs INTEGER NOT NULL, scorer TEXT NOT NULL, PRIMARY KEY(match,user));
  CREATE TABLE IF NOT EXISTS votes(match TEXT NOT NULL, user INTEGER NOT NULL REFERENCES users(id), player TEXT NOT NULL, PRIMARY KEY(match,user));
  CREATE TABLE IF NOT EXISTS sources(key TEXT PRIMARY KEY, updated INTEGER NOT NULL, payload TEXT NOT NULL);
`);
const hour = 3600000;
const bootstrap = JSON.parse(await readFile(new URL("assets/initial.json", base), "utf8"));
const refreshing = new Map();
const failures = new Map();
const loadCache = key => db.prepare("SELECT updated,payload FROM sources WHERE key=?").get(key);

async function cached(key, interval, fetchData, backup) {
  const row = loadCache(key);
  const old = row ? JSON.parse(row.payload) : backup;
  if (row && Date.now() - row.updated < interval) return { data: old, updated: row.updated };
  if ((failures.get(key) ?? 0) > Date.now()) return { data: old, updated: row?.updated, stale: true };
  if (!refreshing.has(key)) {
    const work = (async () => {
      try {
        const data = await fetchData(old);
        const updated = Date.now();
        db.prepare("INSERT INTO sources VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET updated=excluded.updated,payload=excluded.payload").run(key, updated, JSON.stringify(data));
        failures.delete(key);
        return { data, updated };
      } catch {
        failures.set(key, Date.now() + Math.min(interval, 300000));
        return { data: old, updated: row?.updated, stale: true };
      } finally {
        refreshing.delete(key);
      }
    })();
    refreshing.set(key, work);
  }
  return refreshing.get(key);
}
const schedule = () => cached("schedule", 60000, loadSchedule, bootstrap.matches);
const standings = () => cached("standings", 2 * hour, loadStandings, bootstrap.standings);
const squad = () => cached("roster", 24 * hour, loadRoster, bootstrap.roster);
const details = match => cached("match_" + match.id,
  match.status === "live" || Math.abs(Date.parse(match.date) - Date.now()) < 4 * hour ? 15000 : match.status === "final" ? hour : 180000,
  () => loadMatch(match), match);
const authAttempts = new Map();
const digest = value => createHash("sha256").update(value).digest("hex");
function tokenOf(req) { return /(?:^|;\s*)ntr_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie ?? "")?.[1]; }
function userOf(req) {
  const token = tokenOf(req);
  return token && db.prepare("SELECT users.id,alias FROM sessions JOIN users ON sessions.user=users.id WHERE token=? AND expires>?").get(digest(token), Date.now());
}
function sessionCookie(value, maxAge) {
  const secure = process.env.COOKIE_SECURE === "1" ? "; Secure" : "";
  return `ntr_session=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`;
}
const response = (res, status, data, headers = {}) => {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(JSON.stringify(data));
};
const reject = (status, message) => Object.assign(new Error(message), { status });
async function bodyOf(req) {
  let payload = "";
  for await (const chunk of req) {
    payload += chunk;
    if (Buffer.byteLength(payload) > 4096) throw reject(413, "Solicitud demasiado grande.");
  }
  try {
    const obj = JSON.parse(payload);
    if (!obj || Array.isArray(obj) || typeof obj !== "object") throw new Error();
    return obj;
  } catch {
    throw reject(400, "Solicitud incorrecta.");
  }
}
function requireWrite(req) {
  const expected = process.env.PUBLIC_ORIGIN ?? `${process.env.COOKIE_SECURE === "1" ? "https" : "http"}://${req.headers.host}`;
  if (req.headers.origin !== expected || !req.headers["content-type"]?.startsWith("application/json")) {
    throw reject(403, "Abre la web para realizar esta acción.");
  }
}
function throttle(key, limit) {
  const minute = Date.now();
  if (authAttempts.size > 4000) {
    for (const [k,v] of authAttempts) if (v.until <= minute) authAttempts.delete(k);
    if (authAttempts.size > 4000) throw reject(429, "Inténtalo más tarde.");
  }
  const bucket = authAttempts.get(key);
  const track = bucket?.until > minute ? bucket : { count: 0, until: minute + 10 * 60000 };
  if (++track.count > limit) throw reject(429, "Demasiados intentos. Prueba en unos minutos.");
  authAttempts.set(key, track);
}
async function authenticate(req, res, register) {
  throttle("ip:" + req.socket.remoteAddress, 30);
  const body = await bodyOf(req);
  const alias = typeof body.alias === "string" ? body.alias.normalize("NFC").trim() : "";
  const password = body.password;
  if (!/^[\p{L}\p{N}_ -]{3,24}$/u.test(alias) || typeof password !== "string" || password.length < 10 || password.length > 128) {
    throw reject(400, "El alias debe tener de 3 a 24 caracteres y la contraseña de 10 a 128.");
  }
  const handle = alias.toLocaleLowerCase("es");
  if (register) throttle("register:" + req.socket.remoteAddress, 6);
  else throttle("user:" + handle, 12);
  let user = db.prepare("SELECT * FROM users WHERE handle=?").get(handle);
  if (register) {
    if (user) throw reject(409, "Ese alias ya está en uso.");
    const salt = randomBytes(16).toString("hex");
    const key = Buffer.from(await scrypt(password, salt, 64)).toString("hex");
    const result = db.prepare("INSERT INTO users(alias,handle,hash) VALUES (?,?,?) ON CONFLICT(handle) DO NOTHING").run(alias, handle, salt + ":" + key);
    if (!result.changes) throw reject(409, "Ese alias ya está en uso.");
    user = { id: result.lastInsertRowid, alias };
  } else {
    const [salt, key] = (user?.hash ?? "00000000000000000000000000000000:" + "0".repeat(128)).split(":");
    const actual = Buffer.from(await scrypt(password, salt, 64));
    if (!timingSafeEqual(actual, Buffer.from(key, "hex")) || !user) throw reject(401, "Alias o contraseña incorrectos.");
  }
  const token = randomBytes(32).toString("hex");
  db.prepare("DELETE FROM sessions WHERE expires<? OR token=?").run(Date.now(), digest(tokenOf(req) ?? ""));
  db.prepare("INSERT INTO sessions VALUES (?,?,?)").run(digest(token), user.id, Date.now() + 30 * 24 * hour);
  response(res, 200, { alias: user.alias }, { "Set-Cookie": sessionCookie(token, 30 * 24 * 3600) });
}
function matchingName(left, right) {
  const words = value => String(value ?? "").normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const a = words(left), b = words(right);
  return a.length > 0 && b.length > 0 && (a.every(word => b.includes(word)) || b.every(word => a.includes(word)));
}
function scorePick(match, pick) {
  if (!match.final90?.every(Number.isInteger)) return null;
  const [ours, theirs] = match.final90;
  const result = ours === pick.ours && theirs === pick.theirs ? 5 : Math.sign(ours - theirs) === Math.sign(pick.ours - pick.theirs) ? 2 : 0;
  const first = match.events?.find(e => e.goal && e.teamId === TEAM && e.period <= 2);
  const player = match.squads?.find(team => team.id === TEAM)?.players.find(p => p.id === String(first?.playerId));
  const correct = ours === 0 ? pick.scorer === "none" : matchingName(pick.scorer, player?.name ?? first?.player);
  return result + (correct ? 2 : 0);
}
function participation(match, user) {
  const mine = user ? db.prepare("SELECT player FROM votes WHERE match=? AND user=?").get(match.id, user.id)?.player : null;
  const pick = user ? db.prepare("SELECT ours,theirs,scorer FROM picks WHERE match=? AND user=?").get(match.id, user.id) : null;
  const completed = Date.parse(match.finishedAt) || Date.parse(match.date) + 2 * hour;
  const closed = match.status !== "final" || Date.now() >= completed + 48 * hour;
  const votes = mine || (closed && match.status === "final") ?
    db.prepare("SELECT player,COUNT(*) AS total FROM votes WHERE match=? GROUP BY player ORDER BY total DESC,player").all(match.id) : [];
  return { mine, pick, votes, voteOpen: !closed, pickOpen: canPredict(match), points: pick ? scorePick(match, pick) : null };
}
function canPredict(match) {
  return match.status === "scheduled" && match.timed && Date.parse(match.date) > Date.now();
}
async function leaderboard(matchId, matches, user) {
  const result = [];
  const byAlias = new Map();
  const matchById = new Map(matches.map(m => [m.id, m]));
  const mostRecentSeason = matches.reduce((year, m) => Math.max(year, m.season ?? 0), 0);
  const picks = matchId ?
    db.prepare("SELECT picks.*,users.alias FROM picks JOIN users ON picks.user=users.id WHERE match=?").all(matchId) :
    db.prepare("SELECT picks.*,users.alias FROM picks JOIN users ON picks.user=users.id").all();
  const fixtures = new Map();
  for (const pick of picks) {
    const match = matchById.get(pick.match);
    if (!match || match.status !== "final" || (!matchId && match.season !== mostRecentSeason)) continue;
    if (!fixtures.has(match.id)) fixtures.set(match.id, details(match));
  }
  const summaries = new Map(await Promise.all([...fixtures].map(async ([id,promise]) => [id, (await promise).data])));
  for (const pick of picks) {
    const match = summaries.get(pick.match);
    if (!match) continue;
    const points = scorePick(match, pick);
    if (points == null) continue;
    const current = byAlias.get(pick.alias) ?? { alias: pick.alias, points: 0, played: 0 };
    current.points += points;
    current.played++;
    byAlias.set(pick.alias, current);
  }
  let rank = 0;
  const ranked = [...byAlias.values()].sort((a,b) => b.points - a.points || a.alias.localeCompare(b.alias,"es"));
  for (const [index, item] of ranked.entries()) {
    if (index === 0 || ranked[index - 1].points !== item.points) rank = index + 1;
    if (index < 30 || user?.alias === item.alias) result.push({ ...item, rank });
  }
  return result;
}
async function api(req, res, url) {
  const path = url.pathname;
  if (req.method === "POST") requireWrite(req);
  if (req.method === "POST" && ["/api/login", "/api/register"].includes(path)) return authenticate(req, res, path.endsWith("register"));
  const user = userOf(req);
  if (req.method === "POST" && path === "/api/logout") {
    const token = tokenOf(req);
    if (token) db.prepare("DELETE FROM sessions WHERE token=?").run(digest(token));
    return response(res, 200, {}, { "Set-Cookie": sessionCookie("", 0) });
  }
  if (req.method === "GET" && path === "/api/me") return response(res, 200, { alias: user?.alias ?? null });
  if (req.method === "GET" && path === "/api/roster") return response(res, 200, await squad());
  if (req.method === "GET" && path === "/api/schedule") return response(res, 200, await schedule());
  if (req.method === "GET" && path === "/api/standings") return response(res, 200, await standings());
  let matches;
  if (req.method === "GET" && path === "/api/history") {
    if (!user) throw reject(401, "Inicia sesión.");
    matches = (await schedule()).data;
    const byId = new Map(matches.map(m => [m.id,m]));
    const votes = db.prepare("SELECT match,player FROM votes WHERE user=?").all(user.id);
    const picks = db.prepare("SELECT match,ours,theirs,scorer FROM picks WHERE user=?").all(user.id);
    return response(res, 200, {
      votes: votes.map(vote => ({ ...vote, fixture: byId.get(vote.match) })),
      picks: await Promise.all(picks.map(async pick => {
        const fixture = byId.get(pick.match);
        const match = fixture?.status === "final" ? (await details(fixture)).data : fixture;
        return { ...pick, fixture, points: match ? scorePick(match,pick) : null };
      }))
    });
  }
  const matchPath = /^\/api\/(match|vote|pick|ranking)(?:\/(\d{1,15}))?$/.exec(path);
  if (!matchPath) throw reject(404, "Ruta no disponible.");
  const [, action, id] = matchPath;
  matches = (await schedule()).data;
  if (action === "ranking" && req.method === "GET") return response(res, 200, await leaderboard(id, matches, user));
  const fixture = matches.find(m => m.id === id);
  if (!fixture) throw reject(404, "Partido no disponible.");
  const entry = await details(fixture);
  const match = entry.data;
  if (action === "match" && req.method === "GET") return response(res, 200, { ...entry, participation: participation(match,user) });
  if (!user || req.method !== "POST") throw reject(401, "Inicia sesión para participar.");
  const body = await bodyOf(req);
  if (action === "vote") {
    const candidates = match.squads?.find(team => team.id === TEAM)?.players.filter(p => p.played) ?? [];
    if (!participation(match,user).voteOpen || !candidates.some(p => p.id === body.player)) throw reject(409, "Votación cerrada o jugador no disponible.");
    db.prepare("INSERT INTO votes VALUES (?,?,?) ON CONFLICT(match,user) DO UPDATE SET player=excluded.player").run(id,user.id,body.player);
  } else if (action === "pick") {
    const scorers = (await squad()).data.groups.slice(0,4).flatMap(g => g.people.map(p => p.name));
    if (entry.stale || !canPredict(match)) throw reject(409, "Porra cerrada o datos pendientes de confirmar.");
    if (!["ours","theirs"].every(k => Number.isInteger(body[k]) && body[k] >= 0 && body[k] <= 20)) throw reject(400, "Introduce de 0 a 20 goles.");
    const scorer = body.scorer;
    if (scorer !== "none" && !scorers.includes(scorer)) throw reject(400, "Selecciona un goleador.");
    db.prepare("INSERT INTO picks VALUES (?,?,?,?,?) ON CONFLICT(match,user) DO UPDATE SET ours=excluded.ours,theirs=excluded.theirs,scorer=excluded.scorer").run(id,user.id,body.ours,body.theirs,scorer);
  } else throw reject(404, "Ruta no disponible.");
  response(res, 200, participation(match,user));
}
const mimes = { html: "text/html; charset=utf-8", mjs: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", json:"application/json", jpg:"image/jpeg", png:"image/png", webp:"image/webp", otf:"font/otf",woff2:"font/woff2" };
const server = createServer(async (req,res) => {
  try {
    res.setHeader("X-Content-Type-Options","nosniff");
    res.setHeader("Referrer-Policy","strict-origin-when-cross-origin");
    const url = new URL(req.url,"http://localhost");
    if (url.pathname.startsWith("/api/")) return await api(req,res,url);
    if (!["GET","HEAD"].includes(req.method)) throw reject(405,"Método no permitido.");
    const path = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
    if (path !== "index.html" && !/^assets\/[a-z0-9.-]+$/.test(path)) throw reject(404,"Página no disponible.");
    const mime = mimes[path.split(".").pop()];
    if (!mime) throw reject(404,"Archivo no disponible.");
    const data = await readFile(new URL(path,base)).catch(() => { throw reject(404,"Archivo no disponible."); });
    res.writeHead(200,{ "Content-Type":mime,"Content-Length":data.length,"Cache-Control":path.endsWith(".json") ? "no-cache" : "public, max-age=300" });
    res.end(req.method === "HEAD" ? undefined : data);
  } catch (error) {
    if (!error.status) console.error(error);
    if (!res.headersSent) response(res,error.status ?? 500,{ error:error.status ? error.message : "La web no pudo completar la solicitud." });
  }
});
server.listen(Number(process.env.PORT ?? 3000),process.env.HOST ?? "127.0.0.1",() => console.log("Nunca Te Rindas · " + server.address().port));
void squad();
const refresh = setInterval(() => { void squad(); }, hour);
refresh.unref();
