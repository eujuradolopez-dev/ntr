import { readFile, writeFile, rename } from "node:fs/promises";
import { loadSchedule,loadStandings } from "../assets/data.mjs";
import { loadRoster } from "./roster.mjs";

const target=new URL("../assets/initial.json",import.meta.url);
const existing=await readFile(target,"utf8").then(JSON.parse).catch(()=>({}));
const sources=await Promise.allSettled([loadSchedule(existing.matches),loadStandings(),loadRoster()]);
const updated={...existing};
for(const [i,key] of ["matches","standings","roster"].entries()){
  if(sources[i].status==="fulfilled") updated[key]=sources[i].value;
  else console.error(key,sources[i].reason.message);
  if(!updated[key]) process.exitCode=1;
}
if(!process.exitCode){
  if(sources.slice(0,2).some(x=>x.status==="fulfilled")) updated.checked=new Date().toISOString();
  const temp=new URL("../assets/initial.tmp",import.meta.url);
  await writeFile(temp,JSON.stringify(updated)+"\n");
  await rename(temp,target);
}
