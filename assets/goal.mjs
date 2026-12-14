const dialog = document.querySelector("#goal");
const canvas = document.querySelector("#goal-canvas");
const ctx = canvas.getContext("2d");
const stadium = new Image();
stadium.src = new URL("goal-stadium.webp", import.meta.url).href;
let audio;
let soundSource;
let frame;
let closeTimer;

export async function unlockSound() {
  const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (!Audio) return false;
  audio ??= new Audio();
  try {
    await audio.resume();
    return audio.state === "running";
  } catch {
    return false;
  }
}

function playImpact() {
  if (audio?.state !== "running") return;
  const length = Math.floor(audio.sampleRate * 2.03);
  const buffer = audio.createBuffer(1, length, audio.sampleRate);
  const output = buffer.getChannelData(0);
  let current = 0;
  let previous = 0;
  for (let i = 0; i < length; i++) {
    const t = i / audio.sampleRate;
    const random = Math.random() * 2 - 1;
    current = 0.965 * current + 0.035 * random;
    previous = 0.8 * previous + 0.2 * random;
    const impact = (Math.sin(t * 550 * Math.exp(-t * 6)) * 0.42 + random * 0.14) * Math.exp(-t * 39);
    const net = previous * 0.48 * Math.exp(-t * 11);
    const crowd = (current * 0.86 + previous * 0.28) * Math.min(1,t * 11) * Math.pow(1 - t / 2.03,0.64);
    output[i] = impact + net + crowd;
  }
  soundSource = audio.createBufferSource();
  soundSource.buffer = buffer;
  soundSource.connect(audio.destination);
  soundSource.start(audio.currentTime + 0.83);
}

function drawNet(x, y, w, h, impact) {
  function netPoint(u, v) {
    const deformation = Math.sin(Math.PI * u) * Math.sin(Math.PI * v) * impact;
    return [
      x + w * (0.02 + 0.96 * u + (u - .55) * deformation * .10),
      y + h * (.02 + .94 * v + .17 * deformation)
    ];
  }
  ctx.beginPath();
  for (let col = 0; col <= 27; col++) {
    for (let row = 0; row <= 13; row++) {
      const pt = netPoint(col / 27,row / 13);
      if (row === 0) ctx.moveTo(...pt);
      else ctx.lineTo(...pt);
    }
  }
  for (let row = 0; row <= 13; row++) {
    for (let col = 0; col <= 27; col++) {
      const pt = netPoint(col / 27,row / 13);
      if (col === 0) ctx.moveTo(...pt);
      else ctx.lineTo(...pt);
    }
  }
  ctx.strokeStyle = "rgba(255,255,255,.41)";
  ctx.lineWidth = Math.max(.45, w * .0018);
  ctx.stroke();
}

function drawBall(x,y,r,spin) {
  const shade = ctx.createRadialGradient(x-r*.35,y-r*.51,r*.08,x,y,r);
  shade.addColorStop(0,"#fff");
  shade.addColorStop(.58,"#e0e0d9");
  shade.addColorStop(1,"#51544c");
  ctx.save();
  ctx.translate(x,y);
  ctx.rotate(spin);
  ctx.translate(-x,-y);
  ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2); ctx.fillStyle=shade; ctx.fill(); ctx.clip();
  ctx.fillStyle="#262a29";
  for (const [px,py,pr,turn] of [[-.12,-.2,.26,0],[-.72,.35,.23,1],[.68,.46,.24,2],[.62,-.69,.2,0],[.04,1,.21,1],[-.79,-.67,.24,0]]) {
    ctx.beginPath();
    for(let i=0;i<5;i++){
      const angle=turn+i*Math.PI*2/5;
      const xx=x+r*(px+Math.cos(angle)*pr), yy=y+r*(py+Math.sin(angle)*pr);
      if(i===0)ctx.moveTo(xx,yy); else ctx.lineTo(xx,yy);
    }
    ctx.closePath();ctx.fill();
  }
  ctx.restore();
}

export function celebrate({ title, score, audible, reduced }) {
  if (dialog.open) dialog.close();
  if (document.querySelector("dialog[open]:not(#goal)")) return;
  document.querySelector("#goal-title").textContent = title;
  document.querySelector("#goal-score").textContent = score;
  dialog.showModal();
  if (audible) playImpact();
  const started = performance.now();
  const confetti = Array.from({length:110}, (_,i) => ({
    x:Math.random(), delay:Math.random()*.67, speed:.35+Math.random()*.73, phase:Math.random()*Math.PI*2,
    color:i%2 ? "#f31942" : "#fcf2ed", size:3+Math.random()*7
  }));
  function render(now) {
    if (!dialog.open) return;
    const t = (now - started)/1000;
    const w=canvas.clientWidth,h=canvas.clientHeight, dpr=Math.min(devicePixelRatio,2);
    if (canvas.width !== Math.round(w*dpr) || canvas.height !== Math.round(h*dpr)) {
      canvas.width=Math.round(w*dpr); canvas.height=Math.round(h*dpr);
    }
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.fillStyle="#080e0b"; ctx.fillRect(0,0,w,h);
    const iw=stadium.naturalWidth || 960, ih=stadium.naturalHeight || 640;
    const scale=Math.min(Math.max(w/iw,h/ih),w/(iw*.78));
    const sw=iw*scale,sh=ih*scale,x=(w-sw)*.5+(sw-w)*.03,y=(h-sh)*.52;
    if (stadium.complete && stadium.naturalWidth) {
      const backdrop=Math.max(w/iw,h/ih),bw=iw*backdrop,bh=ih*backdrop;
      ctx.globalAlpha=.44;ctx.drawImage(stadium,(w-bw)/2,(h-bh)/2,bw,bh);ctx.globalAlpha=1;
      ctx.drawImage(stadium,x,y,sw,sh);
    } else {
      ctx.strokeStyle="#f1f0de";ctx.lineWidth=4;
      ctx.strokeRect(x+sw*.178,y+sh*.425,sw*.573,sh*.345);
    }
    const nx=x+sw*.176,ny=y+sh*.428,nw=sw*.578,nh=sh*.346;
    const hit = Math.max(0,t-.83);
    drawNet(nx,ny,nw,nh,t < .83 || reduced ? 0 : Math.sin(hit*22)*Math.exp(-hit*4));
    let ballX,ballY,radius;
    if (t < .83 && !reduced) {
      const p=t/.83;
      ballX = w*.5 + (nx+nw*.6-w*.5)*p;
      ballY = h*.94+(ny+nh*.6-h*.94)*Math.sin(p*Math.PI*.5);
      radius = Math.max(6,Math.min(w,h)*(.081-.056*p));
    } else {
      ballX=nx+nw*(.60+.07*Math.min(hit,1));
      ballY=ny+nh*(.61+.28*Math.min(hit*2.15,1));
      radius=Math.max(5,nw*.029);
    }
    drawBall(ballX,ballY,radius,reduced ? 0 : 7*t);
    const shade=ctx.createLinearGradient(0,0,0,h*.36);
    shade.addColorStop(0,"rgba(0,0,0,.7)");shade.addColorStop(1,"rgba(0,0,0,0)");
    ctx.fillStyle=shade;ctx.fillRect(0,0,w,h*.36);
    if (!reduced && t > .88) for (const bit of confetti) {
      const f=t-.88-bit.delay;
      if(f < 0) continue;
      ctx.save();
      ctx.translate(w*bit.x+Math.sin(f*3+bit.phase)*24,(f*bit.speed-.08)*h);
      ctx.rotate(bit.phase+f*7);ctx.fillStyle=bit.color;
      ctx.fillRect(0,0,bit.size,bit.size*.64);ctx.restore();
    }
    if(t<3 && !reduced)frame=requestAnimationFrame(render);
  }
  frame=requestAnimationFrame(render);
  closeTimer=setTimeout(() => { if(dialog.open)dialog.close(); },3000);
}
dialog.addEventListener("close",() => {
  clearTimeout(closeTimer);
  cancelAnimationFrame(frame);
  try { soundSource?.stop(); } catch { /* el sonido ya acabó */ }
  soundSource=null;
});
