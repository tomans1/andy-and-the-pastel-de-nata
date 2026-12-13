"use strict";
const $ = id => document.getElementById(id);
const canvas = $("world"), ctx = canvas.getContext("2d");
const panel = $("panel");
const art = {};
const keys = new Set();
const scenes = Object.keys(places);
const distance = (x,y,a,b) => Math.hypot(x-a,y-b);
const clamp = (v,lo,hi) => Math.max(lo,Math.min(v,hi));
const player = {x:462,y:414,hearts:3,row:0,frame:0,face:2,run:0,};
const saveKey = "regaleira.natas.1";
let room = "palace", found = new Set(), petals = new Set(), completed = false;
let jump = null, eat = 0, invulnerable = 0, fade = 0, travelLock = 0, time = 0, messageUntil = 0;
let moveX = 0, moveY = 0, route = [], respawn = [462,414], motes = [];
let zoom = 1, cx = 0, cy = 0, viewW, viewH, dpr;
let sound = false, audio, lastNote = 0, melodyStep = 0;
const soundIcon = '<svg viewBox="0 0 24 24"><path d="M3 9h4l5-4v14l-5-4H3Z"/>';
function soundButton(){
  $("sound").innerHTML=soundIcon+(sound?'<path d="M16 8q4 4 0 8m3-11q7 7 0 14"/>':'<path d="M16 9l6 6m0-6-6 6"/>')+'</svg>';
  $("sound").setAttribute("aria-label",sound?"Mute":"Turn sound on");
}
function tone(hz, duration=.16, delay=0, volume=.055){
  if(!audio || !sound)return;
  const at=audio.currentTime+delay, osc=audio.createOscillator(), gain=audio.createGain();
  osc.type="sine"; osc.frequency.value=hz;
  gain.gain.setValueAtTime(0,at);gain.gain.linearRampToValueAtTime(volume,at+.013);
  gain.gain.exponentialRampToValueAtTime(.0001,at+duration);
  osc.connect(gain);gain.connect(audio.destination);osc.start(at);osc.stop(at+duration);
}
function chime(notes){notes.forEach((v,i)=>tone(v,.45,i*.085));}
function toggleSound(){
  audio ||= new AudioContext();
  sound=!sound; sound?audio.resume():audio.suspend();
  soundButton();chime([523,659,784]);
}
function save(){
  try{localStorage.setItem(saveKey,JSON.stringify({found:[...found],petals:[...petals],room,completed}));}catch{}
}
function restore(){
  try{
    const data=JSON.parse(localStorage.getItem(saveKey));
    if(!data)return;
    found=new Set(data.found.filter(r=>places[r]?.pastry));
    petals=new Set(data.petals.filter(n=>[0,1,2].includes(n)));
    completed=Boolean(data.completed && found.size===5);
    const points={palace:[462,414],lake:[466,437],well:[451,414],grove:[470,316],cave:[478,515],hall:[482,500]};
    if(scenes.includes(data.room) && (data.room!=="hall"||completed))place(data.room,...points[data.room]);
  }catch{}
}
function loadImage(name,ext){
  const img=new Image();
  art[name]=img;
  img.src="art/"+name+"."+ext;
  return img.decode();
}
function markHearts(){
  $("score").textContent=found.size+" / 5";
  const bar=$("hearts");
  bar.setAttribute("aria-label",player.hearts+" of 3 hearts");
  bar.replaceChildren();
  const shape=["01100110","12211221","12322221","12222221","01222210","00122100","00011000"];
  for(let i=0;i<3;i++){
    const icon=document.createElement("canvas");
    icon.width=32;icon.height=28;
    const c=icon.getContext("2d");
    shape.forEach((row,y)=>[...row].forEach((v,x)=>{
      if(v==="0")return;
      c.fillStyle=v==="1"?"#411f24":i>=player.hearts?"#635654":v==="3"?"#fff0c8":y>3?"#d8303c":"#ff5452";
      c.fillRect(x*4,y*4,4,4);
    }));
    bar.append(icon);
  }
}
function message(text,seconds=2.4){
  $("note").textContent=text;$("note").hidden=false;messageUntil=time+seconds;
}
function resetInput(){
  keys.clear();route=[];moveX=moveY=0;$("stick").firstElementChild.style.transform="";
}
function place(name,x,y){
  room=name;player.x=x;player.y=y;respawn=[x,y];player.run=0;player.row=0;
  route=[];jump=null;eat=0;fade=.29;travelLock=.75;invulnerable=.9;motes=[];
  $("area").textContent=places[room].name;$("note").hidden=true;$("tip").hidden=true;
}
function change(exit){
  const [,,name,x,y]=exit;
  if(name==="hall" && found.size<5)return;
  place(name,x,y);
  chime(name==="cave"?[330,247,165]:[494,659]);
  if(name==="hall"&&!completed){
    completed=true;chime([523,659,784,1047,1319]);
    burst(x,y-85,65);
    showPanel("win");
  }else if(name==="grove" && !found.has(room) && petals.size<3)message(places.grove.clue,4);
  else if(name==="cave"&&!found.has(room))message("Look for the glowing jump marks by the stream.",3.5);
  save();
}
function buildTerrain(){
  const surface=document.createElement("canvas");surface.width=960;surface.height=600;
  const c=surface.getContext("2d",{willReadFrequently:true});
  for(const place of Object.values(places)){
    c.clearRect(0,0,960,600);
    for(const points of place.paths){
      c.beginPath();
      for(let i=0;i<points.length;i+=2)c.lineTo(points[i],points[i+1]);
      c.closePath();c.fill();
    }
    const pixels=c.getImageData(0,0,960,600).data;
    place.land=new Uint8Array(960*600);
    for(let i=0;i<place.land.length;i++)place.land[i]=pixels[i*4+3]>100;
  }
}
function walkable(x,y){
  return x>=0&&y>=0&&x<960&&y<600&&places[room].land[Math.floor(y)*960+Math.floor(x)];
}
// Flood the small path grid so a tap can lead around walls and flower beds.
function findRoute(tx,ty){
  const cols=160,rows=100, getX=n=>n%cols*6+3,getY=n=>Math.floor(n/cols)*6+3;
  const start=Math.floor(player.y/6)*cols+Math.floor(player.x/6);
  const from=new Int32Array(cols*rows).fill(-1),queue=[start];
  from[start]=start;
  let best=start,min=Infinity;
  for(let i=0;i<queue.length;i++){
    const n=queue[i],x=getX(n),y=getY(n),dist=(tx-x)**2+(ty-y)**2;
    if(dist<min){best=n;min=dist;}
    if(dist<18)break;
    for(const step of [1,-1,cols,-cols,cols+1,cols-1,1-cols,-1-cols]){
      const next=n+step;
      if(from[next]!==-1||Math.abs(getX(next)-x)>6||!walkable(getX(next),getY(next)))continue;
      from[next]=n;queue.push(next);
    }
  }
  const points=[];
  for(let n=best;n!==start;n=from[n])points.push([getX(n),getY(n)]);
  return points.reverse();
}
function move(dt){
  let x=moveX+Number(keys.has("KeyD")||keys.has("ArrowRight"))-Number(keys.has("KeyA")||keys.has("ArrowLeft"));
  let y=moveY+Number(keys.has("KeyS")||keys.has("ArrowDown"))-Number(keys.has("KeyW")||keys.has("ArrowUp"));
  const speed=179*dt;
  if(x||y)route=[];
  if(route.length){
    const target=route[0];x=target[0]-player.x;y=target[1]-player.y;
    if(Math.hypot(x,y)<=speed){
      if(x||y)player.face=Math.abs(x)>=Math.abs(y)?(x>0?1:2):(y<0?7:8);
      player.x=target[0];player.y=target[1];route.shift();player.run+=dt;return;}
  }
  const length=Math.hypot(x,y);
  if(!length){player.run=0;return;}
  player.face=Math.abs(x)>=Math.abs(y)?(x>0?1:2):(y<0?7:8);
  const dx=x/length*speed,dy=y/length*speed;
  const oldX=player.x,oldY=player.y;
  if(walkable(player.x+dx,player.y))player.x+=dx;
  if(walkable(player.x,player.y+dy))player.y+=dy;
  if(oldX===player.x&&oldY===player.y){player.run=0;route=[];}
  else player.run+=dt;
}
function padNear(){
  return places[room].jumpPads?.find(([x,y])=>distance(player.x,player.y,x,y)<32);
}
function hop(){
  if(panel.open||jump||eat>0||fade>0)return;
  const pad=padNear();
  jump={elapsed:0,x:player.x,y:player.y,target:pad?.slice(2),duration:pad ? .65 : .54};
  route=[];tone(380,.14);tone(610,.18,.05);
}
function burst(x,y,count=15,crumbs=false){
  for(let i=0;i<count;i++){
    motes.push({x,y,vx:(Math.random()-.5)*(crumbs?80:150),vy:-Math.random()*(crumbs?65:135),
      life:.4+Math.random()*.55,color:crumbs?["#c4792e","#ffe496","#fff5d5"][i%3]:["#ffeaa4","#fffde1","#ffae53","#ff9aac"][i%4],crumbs});
  }
}
function takeTart(){
  found.add(room);player.hearts=Math.min(3,player.hearts+1);markHearts();save();
  eat=1.02;route=[];chime([659,831,988,1319]);burst(player.x,player.y-52);
  message(found.size===5?"Five pastÃ©is! Return to the palace door.":"Delicious!  "+found.size+" of 5 pastÃ©is eaten",2.4);
}
function foePosition([x,y,dx,dy,speed]){
  return [x+Math.cos(time*speed)*dx,y+Math.sin(time*speed)*dy];
}
function hurt(){
  player.hearts--;invulnerable=1.9;tone(170,.25);tone(105,.35,.12);
  if(!player.hearts){
    player.hearts=3;route=[];[player.x,player.y]=respawn;fade=.4;
    message("Back on the path! You kept your pastries.");
  }else message("Jump over the prickly sprites!",1.6);
  markHearts();
}
function available(){
  return !found.has(room)&&places[room].pastry&&(room!=="grove"||petals.size===3);
}
function nearby(x,y,r){return distance(player.x,player.y,x,y)<r;}
function tick(dt){
  time+=dt;invulnerable-=dt;travelLock-=dt;fade=Math.max(0,fade-dt);
  if(time>messageUntil)$("note").hidden=true;
  if(sound&&time>lastNote){
    const scale=room==="cave"?[220,330,415,494,330,247,294,370]:[392,494,587,740,659,587,494,440,523,659,784,659,587,494,440,330];
    const pitch=scale[melodyStep++%scale.length];
    tone(pitch,1.35,0,.022);if(melodyStep%4===1)tone(pitch/2,2.1,0,.028);
    lastNote=time+(melodyStep%4===0?1.18:.45);
  }
  for(const m of motes){m.x+=m.vx*dt;m.y+=m.vy*dt;m.vy+=220*dt;m.life-=dt;}
  motes=motes.filter(m=>m.life>0);
  if(eat>0){
    const before=eat;eat-=dt;
    for(const t of [.60,.43,.29])if(before>t&&eat<=t){burst(player.x,player.y-51,9,true);tone(820,.06);}
    return;
  }
  if(jump){
    jump.elapsed+=dt;
    let u=Math.min(1,jump.elapsed/jump.duration);
    if(jump.target){
      player.x=jump.x+(jump.target[0]-jump.x)*u;player.y=jump.y+(jump.target[1]-jump.y)*u;
    }else move(dt);
    if(u>=1){
      if(jump.caught)takeTart();
      jump=null;tone(205,.09);burst(player.x,player.y,4,true);
    }
  }else move(dt);
  const zone=places[room];
  let hint="";
  if(zone.flowers){
    zone.flowers.forEach(([x,y],i)=>{
      if(!petals.has(i)&&nearby(x,y,24)){
        petals.add(i);save();burst(x,y-8);chime([440+petals.size*110,660+petals.size*110]);
        message(petals.size<3?"Flowers in bloom  Â·  "+petals.size+" / 3":"A fresh pastel appeared on the lawn!");
      }
    });
    if(petals.size<3)hint="Wake the three flowers  Â·  "+petals.size+" / 3";
  }
  if(available()&&!jump?.caught&&nearby(...zone.pastry,54)){
    hint="Jump to eat the pastel de nata";
    if(jump&&jump.elapsed/jump.duration>.16&&jump.elapsed/jump.duration<.88&&nearby(...zone.pastry,35)){
      jump.caught=true;hint="";
    }
  }
  if(zone.rest&&nearby(...zone.rest,27)&&player.hearts<3){player.hearts=3;markHearts();chime([392,523,659]);message("A moment of rest restored your hearts.");}
  if(zone.entrance&&nearby(...zone.entrance,30))hint=room==="palace"?"Main gate  Â·  The gardens lie uphill":"Labyrinth Grotto";
  if(padNear()&&!jump)hint="Jump across the stream";
  for(const foe of zone.foes||[]){
    if(invulnerable<=0&&!jump&&eat<=0&&nearby(...foePosition(foe),25)){hurt();break;}
  }
  for(const exit of zone.exits){
    const [x,y,target]=exit;
    if(!nearby(x,y,55))continue;
    const locked=target==="hall"&&found.size<5;
    if(!hint)hint=locked?"Palace locked  Â·  Eat all five pastÃ©is":places[target].name;
    if(!locked&&!jump&&eat<=0&&travelLock<=0&&nearby(x,y,target==="cave"?14:21)){
      change(exit);return;
    }
  }
  $("tip").hidden=!hint;
  if(hint&&$("tip").textContent!==hint)$("tip").textContent=hint;
}

function resize(){
  dpr=Math.min(devicePixelRatio||1,2);
  canvas.width=Math.round(innerWidth*dpr);canvas.height=Math.round(innerHeight*dpr);
  zoom=Math.max(innerWidth/960,innerHeight/600);
  // A wide window pans vertically. A phone follows Andy along the landscape.
  viewW=innerWidth/zoom;viewH=innerHeight/zoom;
}
function ellipse(x,y,rx,ry,color){
  ctx.fillStyle=color;ctx.beginPath();ctx.ellipse(x,y,rx,ry,0,0,Math.PI*2);ctx.fill();
}
function shine(x,y,r,color="#fff4b7"){
  ctx.beginPath();
  for(let i=0;i<8;i++){
    const t=i*Math.PI/4, s=i%2?r*.29:r;
    ctx.lineTo(x+Math.sin(t)*s*.78,y+Math.cos(t)*s);
  }
  ctx.closePath();ctx.fillStyle=color;ctx.fill();
}
function glow(x,y,r,center){
  const g=ctx.createRadialGradient(x,y,1,x,y,r);g.addColorStop(0,center);g.addColorStop(1,"#ffca4100");
  ctx.fillStyle=g;ctx.fillRect(x-r,y-r,2*r,2*r);
}
function atmosphere(zone){
  ctx.save();
  for(const [x,y,w,h] of zone.water){
    for(let i=0;i<11;i++){
      const phase=time*2.7+i*7.23;
      const a=x+Math.sin(i*15+1)*w*.86,b=y+Math.cos(i*51)*h*.72;
      ctx.globalAlpha=Math.max(0,Math.sin(phase))*.9;
      shine(a,b,3+Math.sin(phase)*2,"#eaffff");
    }
  }
  if(room==="lake"){
    for(let i=0;i<32;i++){
      const u=(i*.373+time*1.17)%1;
      ctx.globalAlpha=(1-u)*.55;
      ellipse(175+Math.sin(20*i)*(21+u*30),176+Math.cos(i)*8-u*11,1+u*1.7,1+u,"#fff");
    }
  }
  for(let i=0;i<38;i++){
    const x=(i*349+Math.sin(i*2+time*.4)*23+960)%960;
    const y=600-(i*87.823+time*(4+i%4))%600;
    ctx.globalAlpha=(.55+.45*Math.sin(time*1.8+i*5))*.86;
    const color=room==="cave"?"#87f7ff":"#fff7a9";
    ellipse(x,y,1.3,1.3,color);if(i%3===0)shine(x,y,3.8,color);
  }
  if(!["cave","hall"].includes(room)){
    for(let i=0;i<5;i++){
      ctx.save();
      const t=time*.67+i*5;
      ctx.translate(114+i*179+Math.sin(t)*44,301+Math.cos(t*1.7)*75+Math.sin(i*15)*72);
      ctx.rotate(Math.sin(t*2)*.5);
      const w=1.3+Math.abs(Math.sin(time*8+i))*3.8;
      ctx.globalAlpha=.95;
      for(const sign of [-1,1]){
        ellipse(sign*w,-1,w,3.6,"#3d292d");
        ellipse(sign*w,-1,w*.8,2.7,i%2?"#ffae43":"#8beeff");
        ellipse(sign*w*.7,2.8,w*.58,1.9,i%2?"#ff7935":"#46adec");
      }
      ctx.restore();
    }
  }
  ctx.restore();
}
function marker(x,y,direction,locked){
  ctx.save();ctx.translate(x,y+Math.sin(time*3)*2);
  ctx.shadowColor="#112423";ctx.shadowBlur=4;
  if(locked){
    ctx.fillStyle="#573b25";ctx.strokeStyle="#ffe19c";ctx.lineWidth=2;
    ctx.beginPath();ctx.arc(0,-6,5,Math.PI,0);ctx.lineTo(5,0);ctx.lineTo(-5,0);ctx.closePath();ctx.fill();ctx.stroke();
    ctx.fillStyle="#eabe67";ctx.fillRect(-8,-5,16,12);ctx.fillStyle="#302921";ctx.fillRect(-1,-1,3,5);
  }else{
    ctx.rotate(({left:-1,right:1,up:0,down:2,cave:0,door:0}[direction]||0)*Math.PI/2);
    ctx.beginPath();ctx.moveTo(-10,5);ctx.lineTo(0,-6);ctx.lineTo(10,5);ctx.lineTo(0,1);ctx.closePath();
    ctx.strokeStyle="#614326";ctx.lineWidth=2;ctx.stroke();ctx.fillStyle="#fff0af";ctx.fill();
  }
  ctx.restore();
}
function flower(x,y,lit){
  const bob=Math.sin(time*3+x)*1.5;
  ellipse(x,y,14,4,"#16342060");
  ctx.fillStyle="#345823";ctx.fillRect(x-2,y-14,4,14);
  for(let i=0;i<6;i++){
    const a=i*Math.PI/3+time*.25;
    ellipse(x+Math.cos(a)*7,y-14+bob+Math.sin(a)*7,5,5,lit?"#ff719a":"#fff3c6");
  }
  ellipse(x,y-14+bob,5.5,5.5,"#af5714");ellipse(x,y-15+bob,4.4,4.4,"#ffcf3d");
  if(!lit)shine(x,y-31+bob,5);
}
function tart(x,y){
  const lift=48+Math.sin(time*3.1)*4;
  ellipse(x,y,16,4,"#49281165");
  glow(x,y-lift,39,"#fff68ad9");
  ctx.save();ctx.shadowColor="#5c341b";ctx.shadowOffsetY=2;ctx.shadowBlur=3;
  ctx.drawImage(art.nata,x-20,y-lift-18,40,36);ctx.restore();
  for(let i=0;i<5;i++){
    const a=time*.9+i*1.26;
    shine(x+26*Math.cos(a),y-lift+21*Math.sin(a),3+Math.sin(a*4)*2);
  }
}
function sprite(x,y){
  ellipse(x,y,15,4,"#16192960");
  y-=14+Math.abs(Math.sin(time*3+x*.01))*6;
  ctx.save();ctx.translate(x,y);
  ctx.beginPath();
  for(let j=0;j<20;j++){
    const a=j*Math.PI/10+time*.26;
    const r=j%2?11:17;
    ctx.lineTo(Math.cos(a)*r,Math.sin(a)*r);
  }
  ctx.closePath();ctx.fillStyle="#4a2e57";ctx.fill();ctx.strokeStyle="#251e35";ctx.lineWidth=2;ctx.stroke();
  ellipse(0,0,11,10,"#6e4782");ellipse(-3,-4,6,3,"#9066ab");
  ellipse(-4,1,2,3,"#fff1c1");ellipse(4,1,2,3,"#fff1c1");ctx.restore();
}
function drawAndy(){
  const {x,y,run,face}=player;
  const u=jump?jump.elapsed/jump.duration:0;
  let row=0,frame=Math.floor(time*5)%6;
  let rise=0;
  if(eat>0){row=0;frame=eat>.84?0:eat>.64?1:eat>.42?2:eat>.23?3:4;}
  else if(jump){row=4;frame=Math.min(4,Math.floor(u*5));rise=Math.sin(u*Math.PI)*29;}
  else if(run>0){row=face;frame=Math.floor(run*10)%(row>=7?6:8);}
  else if(room==="hall"&&time%5<1){row=3;frame=Math.floor((time%1)*4);}
  else if(invulnerable>1.3){row=5;frame=3;}
  const h=93,w=h*192/208;
  ctx.save();
  ellipse(x,y,18-rise*.22,5-rise*.05,"#17262264");
  if(invulnerable>1.1&&Math.sin(time*29)<0)ctx.globalAlpha=.58;
  ctx.shadowColor="#21140e70";ctx.shadowOffsetY=1.6*zoom;ctx.shadowBlur=1.4*zoom;
  ctx.drawImage(eat>0?art.eating:art.motion,frame*192,row*208,192,208,x-w/2,y-h+2-rise,w,h);
  ctx.restore();
  if(eat>0 && eat<.3)shine(x+17,y-77,7,"#ffec92");
}
function draw(){
  cx=clamp(player.x-viewW/2,0,Math.max(0,960-viewW));
  cy=clamp(player.y-viewH*.64,0,Math.max(0,600-viewH));
  const scale=zoom*dpr;
  ctx.setTransform(scale,0,0,scale,-cx*scale,-cy*scale);
  const zone=places[room];
  ctx.drawImage(art[room],0,0,960,600);
  atmosphere(zone);
  for(const [x,y,dest,,,dir] of zone.exits)marker(x,y,dir,dest==="hall"&&found.size<5);
  if(zone.flowers)zone.flowers.forEach(([x,y],i)=>flower(x,y,petals.has(i)));
  if(zone.jumpPads)for(const [x,y,tx,ty] of zone.jumpPads){
    glow(x,y,21,"#fff5a2c9");marker(x,y,tx>x?"right":"left");
  }
  if(route.length){
    const [x,y]=route[route.length-1];
    ctx.strokeStyle="#fff4bc";ctx.lineWidth=2;ctx.beginPath();ctx.ellipse(x,y,10,5,0,0,Math.PI*2);ctx.stroke();
  }
  for(const foe of zone.foes||[])sprite(...foePosition(foe));
  if(available()&&!jump?.caught)tart(...zone.pastry);
  drawAndy();
  for(const m of motes){
    ctx.globalAlpha=Math.min(1,m.life*4);
    if(m.crumbs){ctx.fillStyle=m.color;ctx.fillRect(m.x,m.y,3,2);}
    else shine(m.x,m.y,5*m.life+1,m.color);
  }
  ctx.globalAlpha=1;
  if(fade>0){ctx.fillStyle="rgba(6,23,26,"+fade*3+")";ctx.fillRect(0,0,960,600);}
}

const mapPoints={well:[320,52],cave:[95,78],lake:[245,161],grove:[95,255],palace:[365,262],hall:[482,184]};
function drawMap(){
  const m=$("estate"),c=m.getContext("2d");c.scale(2,2);
  c.lineWidth=2;c.strokeStyle="#c9af73";c.setLineDash([3,5]);
  for(const [a,b] of [["palace","grove"],["palace","lake"],["grove","lake"],["well","lake"],["cave","well"],["cave","lake"],["hall","palace"]]){
    c.beginPath();c.moveTo(...mapPoints[a]);c.lineTo(...mapPoints[b]);c.stroke();
  }
  c.setLineDash([]);
  for(const name of scenes){
    const [x,y]=mapPoints[name],current=name===room;
    const locked=name==="hall"&&found.size<5;
    c.save();c.beginPath();c.arc(x,y,32,0,Math.PI*2);c.clip();
    if(locked){c.fillStyle="#233d38";c.fillRect(x-34,y-34,68,68);c.fillStyle="#ffe7a9";c.textAlign="center";c.font="28px Georgia";c.fillText("?",x,y+9);}
    else c.drawImage(art[name],x-55,y-33,110,68);
    c.restore();c.lineWidth=current?4:1.5;c.strokeStyle=current?"#fff0ae":"#cdaf66";c.stroke();
    if(!found.has(name)&&!locked&&name!=="hall")c.drawImage(art.nata,x+13,y-36,27,24);
    if(current)c.drawImage(art.andy,x-39,y-34,31,31);
    c.textAlign="center";c.font="bold 15px Georgia";
    c.strokeStyle="#122e29";c.lineWidth=5;
    const label=name==="grove"?"Promenade":name==="cave"?"Tunnels":locked?"Palace":places[name].name;
    c.strokeText(label,x,y+50);c.fillStyle=current?"#ffdc89":"#fff7dd";c.fillText(label,x,y+50);
  }
}
function hidePanel(){panel.close();resetInput();}
function showPanel(kind){
  resetInput();panel.className=kind==="map"?"guide":"";
  const labels={pause:"A little breather",map:"Estate map",win:"The secret feast",reset:"Begin again?"};
  $("heading").textContent=labels[kind];
  const body=$("details");
  body.replaceChildren();
  function line(text){const p=document.createElement("p");p.textContent=text;body.append(p);}
  function button(label,action,style="primary"){
    const b=document.createElement("button");b.className=style;b.textContent=label;b.onclick=action;body.append(b);
  }
  if(kind==="map"){
    const m=document.createElement("canvas");m.id="estate";m.width=1100;m.height=660;
    m.style.width="100%";m.setAttribute("aria-label","The palace connects to the promenade and lake. From the lake go uphill to the well or enter the cave through the stepping stones.");
    body.append(m);drawMap();
    line("PastÃ©is eaten  Â·  "+found.size+" / 5");
    if(found.size===5)line(completed?"The palace is open. Enjoy the gardens!":"Head to the door on the right of Palace Gardens.");
    else if(found.has(room))line("Follow the paths to "+places[scenes.find(s=>places[s].pastry&&!found.has(s))].name+". Follow the gold markers on the paths.");
    else line(room==="grove"&&petals.size===3?"Jump for the tart on the lawn.":places[room].clue);
    button("Back to the gardens",hidePanel);
  }else if(kind==="pause"){
    line("Five pastÃ©is de nata are hidden around the estate. Jump beside each one to eat it and unlock the palace.");
    line("Use WASD, the arrow keys or tap a path to move. Jump with Space or double-tap. Dodge the prickly sprites. A pastry restores one heart.");
    button("Continue",hidePanel);button("Estate map",()=>showPanel("map"),"link");
    button("Start over",()=>showPanel("reset"),"link");
  }else if(kind==="win"){
    const pastry=art.nata.cloneNode();pastry.alt="Pastel de nata";body.append(pastry);
    line("Five pastÃ©is, one very happy Andy. The palace doors swing open and the gardens are yours to roam.");
    button("Explore the hall",hidePanel);button("Play again",restart,"link");
  }else{
    line("This resets your pastry hunt and returns Andy to the Palace Gardens.");
    button("Start a new adventure",restart);button("Keep exploring",hidePanel,"link");
  }
  if(!panel.open)panel.showModal();
  panel.scrollTop=0;
}
function restart(){
  hidePanel();found.clear();petals.clear();completed=false;player.hearts=3;
  place("palace",462,414);markHearts();save();
}
function toggleMap(){if(panel.open&&panel.classList.contains("guide"))hidePanel();else showPanel("map");}
$("pause").onclick=()=>showPanel("pause");$("map").onclick=toggleMap;
$("sound").onclick=toggleSound;$("close").onclick=hidePanel;
panel.addEventListener("cancel",e=>{e.preventDefault();hidePanel();});
panel.addEventListener("click",e=>{if(e.target===panel)hidePanel();});
window.addEventListener("keydown",e=>{
  if(e.ctrlKey||e.altKey||e.metaKey)return;
  const code=e.code;
  if(code==="KeyM"&&!e.repeat){toggleMap();return;}
  if(panel.open)return;
  if(["ArrowDown","ArrowUp","ArrowLeft","ArrowRight","Space"].includes(code))e.preventDefault();
  if(e.repeat)return;
  if(code==="Escape"||code==="KeyP"){e.preventDefault();showPanel("pause");}
  else if(code==="Space")hop();
  else if(code==="KeyF")toggleSound();
  else keys.add(code);
});
window.addEventListener("keyup",e=>keys.delete(e.code));
window.addEventListener("blur",resetInput);
window.addEventListener("resize",resize);
canvas.addEventListener("contextmenu",e=>{e.preventDefault();hop();});
let tapTime=-1,lastTap=[0,0];
canvas.addEventListener("pointerdown",e=>{
  if(e.button!==0||panel.open||jump||eat>0)return;
  const x=e.clientX/zoom+cx,y=e.clientY/zoom+cy;
  if((time-tapTime<.32&&distance(x,y,...lastTap)<30)||nearby(x,y+30,39)){
    hop();tapTime=-1;return;
  }
  tapTime=time;lastTap=[x,y];
  if(available()&&distance(x,y+48,...places[room].pastry)<34)route=findRoute(...places[room].pastry);
  else route=findRoute(x,y);
});
const stick=$("stick");
function steer(e){
  const box=stick.getBoundingClientRect();
  const x=e.clientX-box.left-box.width/2,y=e.clientY-box.top-box.height/2;
  const d=Math.hypot(x,y),range=box.width*.3;
  moveX=d>5?x/d:0;moveY=d>5?y/d:0;
  stick.firstElementChild.style.transform="translate("+moveX*Math.min(range,d)+"px,"+moveY*Math.min(range,d)+"px)";
}
stick.onpointerdown=e=>{stick.setPointerCapture(e.pointerId);steer(e);};
stick.onpointermove=e=>{if(stick.hasPointerCapture(e.pointerId))steer(e);};
stick.onlostpointercapture=resetInput;
$("jump").onpointerdown=e=>{e.preventDefault();hop();};
let lastFrame=0;
function animate(now){
  const dt=Math.min(.04,(now-lastFrame)/1000);lastFrame=now;
  if(!panel.open){tick(dt);draw();}
  requestAnimationFrame(animate);
}
async function start(){
  await Promise.all([...scenes.map(name=>loadImage(name,"webp")),loadImage("motion","webp"),loadImage("eating","webp"),loadImage("nata","png"),loadImage("andy","png")]);
  buildTerrain();resize();restore();markHearts();soundButton();draw();
  $("loading").hidden=true;
  requestAnimationFrame(animate);
}
start().catch(e=>{$("loading").textContent="The garden artwork could not load. Reopen the game to retry.";console.error(e);});



