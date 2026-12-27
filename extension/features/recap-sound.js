// The recap's music and sound effects: our own (made in code, nothing from anyone else). The music goes round until the recap closes;
// the effects follow the slides. Everything runs on the sound card's own clock, so a busy page can't make it stutter.
globalThis.RoblarxRecapSound=(()=>{
const LOOP=[.1,48.1],DROP=5.05,MUSIC=.42,EFFECTS=.75,MAP={"open":[0.05,1.7],"rise":[1.8,3.3],"n3":[5.15,1.5],"n2":[6.7,1.5],"n1":[8.25,1.5],"year":[9.8,4.2],"fire1":[14.05,2.4],"fire2":[16.5,2.4],"fire3":[18.95,2.4],"slide1":[21.4,1.1],"slide2":[22.55,1.1],"count":[23.7,3.3],"row1":[27.05,1.6],"row2":[28.7,1.6],"row3":[30.35,1.6],"row4":[32,1.6],"roll":[33.65,1.25],"reveal":[34.95,4],"bars":[39,2.4],"best":[41.45,2.4],"ring":[43.9,1.9],"done":[45.85,2.6],"pop1":[48.5,0.6],"pop2":[49.15,0.6],"pop3":[49.8,0.6],"final":[50.45,4],"tap":[54.5,0.35],"save":[54.9,2.8],"close":[57.75,1.3]};
// Which effect plays when. games = how many are in the list, cards = is there a second slide of them, tiles = small pictures on the last card
const cues=({games,cards,tiles})=>{const c=[[1.8,"open"],[2.2,"rise"],[2.65,"n3"],[3.43,"n2"],[4.21,"n1"],[5.05,"year"],[8.8,"count"],[14.36,"roll"],[15.05,"reveal"],[18.3,"bars"],[19.85,"best"],[22.05,"ring"],[23.5,"done"],[25.2,"pop1"],[25.6,"pop2"],[32.75,"final"]];
 [[5.35,170],[5.6,1480],[5.95,820],[6.3,1450],[6.6,180],[7,1300],[7.3,330],[7.65,1520],[10,230,.5],[10.25,1420,.5],[10.6,240,.5],[10.9,1410,.5],[20,330,.6],[20.3,1390,.6],[26.2,820,.6],...(cards?[[30.2,820,.6]]:[])].forEach(([t,x,g=.85],i)=>c.push([t-.45,"fire"+(i%3+1),g,(x-820)/820*.8]));
 [8.4,11.6,18,21.6,24.8,28.6].forEach((s,i)=>c.push([s-.12,"slide"+(i%2+1)]));if(cards)c.push([29,"pop2"],[29.35,"pop3"]);
 for(let i=0;i<Math.min(4,games-1);i++)c.push([12.2+i*.5,"row"+(i+1)]);for(let i=0;i<tiles;i++)c.push([33.8+i*.13,"pop"+(i%3+1),.45,-.3+i*.12]);return c.sort((a,b)=>a[0]-b[0])};
let ready=null,left=0;
const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer;
// Read and unpacked when the mouse gets near Open, so the first sound is there in time; let go again when nobody opens it
const prepare=()=>{clearTimeout(left);left=setTimeout(()=>ready=null,30000);return ready||=(async()=>{const f=await chrome.runtime.sendMessage({type:"recapSound"});if(!f?.music||!f.effects)throw Error("no sound files");const o=new OfflineAudioContext(2,1,48000);return Promise.all([f.music,f.effects].map(x=>o.decodeAudioData(bytes(x))))})().catch(e=>{ready=null;throw e})};
function start(parts,muted){
 const ctx=new AudioContext(),out=ctx.createGain(),soft=ctx.createDynamicsCompressor(),mg=ctx.createGain(),eg=ctx.createGain(),list=cues(parts);let bufs=null,music=null,live=[],at=null,last=null,still=false,again=null,lag=0,over=false,dip=false;
 soft.threshold.value=-6;soft.ratio.value=8;soft.attack.value=.003;soft.release.value=.15;mg.gain.value=MUSIC;eg.gain.value=EFFECTS;out.gain.value=0;mg.connect(out);eg.connect(out);out.connect(soft);soft.connect(ctx.destination);
 const play=(name,when=0,g=1,pan=0)=>{const m=MAP[name];if(!m||!bufs||over||ctx.state!=="running")return;const s=ctx.createBufferSource(),v=ctx.createGain(),p=ctx.createStereoPanner(),x={name,s,v};s.buffer=bufs[1];v.gain.value=g;p.pan.value=pan;s.connect(v);v.connect(p);p.connect(eg);s.start(Math.max(ctx.currentTime,when),m[0],m[1]);s.onended=()=>{live=live.filter(y=>y!==x)};live.push(x);api.log.push([name,Math.max(ctx.currentTime,when),last])};
 const begin=(when,from)=>{const s=ctx.createBufferSource(),v=ctx.createGain();s.buffer=bufs[0];s.loop=true;[s.loopStart,s.loopEnd]=LOOP;s.connect(v);v.connect(mg);if(from){v.gain.setValueAtTime(0,when);v.gain.linearRampToValueAtTime(1,when+.16)}s.start(when,LOOP[0]+from%(LOOP[1]-LOOP[0]));music={s,v,when,from}};
 const fade=(x,d,then=0)=>{const n=ctx.currentTime;x.v.gain.cancelScheduledValues(n);x.v.gain.setTargetAtTime(0,n+then,d/3);try{x.s.stop(n+then+d*2)}catch{}};
 // The music steps back for the roll before number one, and is there again on the hit
 const where=()=>music?(music.from+Math.max(0,ctx.currentTime-music.when))%48:null;
 const step=t=>{const low=t>14.3&&t<15;if(low!==dip){dip=low;mg.gain.setTargetAtTime(low?MUSIC*.22:MUSIC,ctx.currentTime,low?.09:.012)}};
 const api={log:[],get state(){return {running:ctx.state==="running",ready:!!bufs,music:!!music,muted,live:live.map(x=>x.name),over,lag,at:where()}},
  // where the recap is now: everything due in the next third of a second is handed over with its exact time, so a slow picture can't hold a sound up
  tick(t){last=t;if(over)return;if(!bufs||ctx.state!=="running"){if(at===null||t>at+.25)at=t-.25;return}
   const n=ctx.currentTime,to=t+.35,late=Math.min(.25,ctx.outputLatency||0);if(Math.abs(late-lag)>.025)lag=late; // headphones that play later get everything that much earlier
   if(at===null)at=t-.25;for(const [c,name,g,pan] of list)if(c>=at&&c<to)play(name,n+Math.max(0,c-t-lag),g,pan);at=Math.max(at,to);step(t);
   if(!music&&t>=DROP-.35)begin(n+Math.max(0,DROP-t-lag),still?0:Math.max(0,t+lag-DROP));
   // back or forward: a moment after the last press the music goes to the place that belongs to this slide, so its big moments stay with the picture
   else if(music&&again!==null&&t>=again){again=null;const to=t-DROP+lag+.02,off=Math.abs(where()-to%48);if(to>=0&&Math.min(off,48-off)>.03){fade(music,.16);begin(n+.02,to)}}},
  // an arrow or a press: what belonged to the old slide stops, the new one starts
  jump(t,i,back){if(over)return;for(const x of live)fade(x,.12);at=t-.01;last=t;again=t+.2;if(i===0&&music){fade(music,.5);music=null}play("tap");play(back?"slide2":"slide1",0,.9);api.tick(t)},
  still(){still=true;at=1e9;last=1e9;api.tick(1e9)},
  mute(on){muted=on;out.gain.cancelScheduledValues(ctx.currentTime);out.gain.setTargetAtTime(on?0:1,ctx.currentTime,.03)},
  save(){play("save")},
  close(){if(over)return;play("close");over=true;mg.gain.cancelScheduledValues(ctx.currentTime);mg.gain.setTargetAtTime(0,ctx.currentTime,.13);setTimeout(api.end,1400)},
  end(){over=true;removeEventListener("pointerdown",wake,true);removeEventListener("keydown",wake,true);if(ctx.state!=="closed")ctx.close().catch(()=>{});bufs=null;ready=null;clearTimeout(left)}};
 // A recap opened from the pop-out: the browser only allows sound after the first press on the page
 const wake=()=>{if(!over&&ctx.state==="suspended")ctx.resume().catch(()=>{})};addEventListener("pointerdown",wake,true);addEventListener("keydown",wake,true);ctx.onstatechange=()=>{if(ctx.state==="running"&&last!==null&&!over)api.tick(last)};
 prepare().then(b=>{clearTimeout(left);if(over)return;bufs=b;if(last!==null)api.tick(last)}).catch(e=>globalThis.Roblarx?.log?.("the recap plays without sound",e));
 return api}
return {prepare,start,cues}})();
