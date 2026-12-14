import { OFFICIAL } from "../assets/data.mjs";

export function parseRoster(html) {
  const positions = ["Porteros", "Defensas", "Centrocampistas", "Delanteros", "Cuerpo técnico"];
  const flight = [...html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)]
    .map(match => JSON.parse(match[1])).join("");
  const lists = [...flight.matchAll(/"name":"PersonRepresentation","body":(\[\{[^\]]*\}\]),"data":/g)]
    .map(match => JSON.parse(match[1]));
  const first = lists.findIndex(list => list[0]?.role === "Goalkeeper" && list[0]?.type === "player");
  if (first < 0) throw new Error("No se encontró la plantilla oficial");
  const groups = lists.slice(first, first + positions.length).map((people, index) => ({
    title: positions[index],
    people: people.map(person => ({
      id: String(person.id), name: person.short_name, role: person.role, number: person.uniform_number,
      photo: /^https:\/\/mediaverse\.sevillafc\.hiway\.media\/image\//.test(person.medium_shot) ? person.medium_shot + "?webp&q=75&size=-x480" : null,
      profile: /^\/equipos\/jugadores\/[\w-]+$/.test(person.slug) ? new URL(person.slug, OFFICIAL).href : null
    }))
  }));
  if (groups.length !== 5 || groups.some(g => !g.people.length || g.people.some(p => !p.name || !p.id)) ||
      groups.slice(0, 4).flatMap(g => g.people).length < 15 || lists[first + 4]?.[0]?.type !== "coach") {
    throw new Error("Respuesta incompleta. Se conserva la última plantilla válida.");
  }
  return { checked: new Date().toISOString(), groups };
}

export async function loadRoster() {
  const res = await fetch(OFFICIAL, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error("Plantilla oficial no disponible");
  return parseRoster(await res.text());
}
