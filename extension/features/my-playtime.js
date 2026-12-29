(() => {
 const R=globalThis.Roblarx, L=globalThis.RoblarxLogic, P=globalThis.RoblarxPlaytime, el=R.el;
 R.quickControls=(id,name,root=id)=>{
  const join=el("a",{class:"roblarx-play-join",href:"roblox://experiences/start?placeId="+id,"data-game":name,"aria-label":"Quick Join "+name});
  const priv=el("a",{class:"rxplay-private",title:"Private Servers","aria-label":"Private Servers for "+name,href:"https://www.roblox.com/games/"+root+"#!/game-instances"});
  const ns="http://www.w3.org/2000/svg",lock=document.createElementNS(ns,"svg"),path=document.createElementNS(ns,"path");
  lock.setAttribute("viewBox","0 0 24 24");lock.setAttribute("aria-hidden","true");
  path.setAttribute("d","M7.5 10V7a4.5 4.5 0 0 1 9 0v3 M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z M12 14v3");
  lock.append(path);priv.append(lock);
  join.append(el("span",{text:"Join"}));
  return R.theme.apply(el("div",{class:"rxplay-actions",onclick:e=>e.stopPropagation()},join,priv));
 };
 R.feature({id:"activityLook",matches:()=>true,start(){
  function update(){
   document.querySelectorAll(".rxsv,.rxsv-tab,.rxplay,.rxplay-actions").forEach(node=>R.theme.apply(node));
  }
  function look(e){
   try{const name=JSON.parse(e.detail)?.theme;if(typeof name==="string")R.settings.all.general={...R.settings.all.general,theme:name};update()}catch{}
  }
  function changed(changes,area){
   if(area==="local"&&changes.settings)R.settings.load().then(update).catch(()=>{});
  }
  const observer=new MutationObserver(update);
  for(const node of [document.body,document.documentElement])observer.observe(node,{attributes:true,attributeFilter:["class","data-theme"]});
  document.addEventListener("roblarx:look",look);
  chrome.storage.onChanged.addListener(changed);
  return ()=>{observer.disconnect();document.removeEventListener("roblarx:look",look);chrome.storage.onChanged.removeListener(changed)};
 }});
 R.feature({id:"quickCards",matches:()=>/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:home|charts(?:\/.*)?|discover(?:\/.*)?|games)?\/?$/i.test(location.pathname),start(){
  const mounted=new Map(); let added=[];
  const sizers=new Map(),changed=new Set(),settle=()=>{const all=[...new Set([...changed].map(n=>sizers.get(n)).filter(Boolean))],at=all.map(x=>x.measure());changed.clear();all.forEach((x,i)=>x.place(at[i]))};
  const sizes=new ResizeObserver(list=>{for(const e of list)changed.add(e.target);if(!document.documentElement.hasAttribute("data-roblarx-menu-moves"))settle()}); // the left menu is sliding: after that
  document.addEventListener("roblarx:menu-done",settle);
  function mount(link){
   if(link.closest(".rxplay,.rxsv,.roblarx-panel,.rxplay-actions")||!link.querySelector("img,picture,.game-card-thumb-container,.thumbnail-2d-container"))return;
   const url=new URL(link.href);
   if(url.origin!==location.origin)return;
   const id=url.pathname.match(/\/games\/(\d+)(?:\/|$)/)?.[1];
   const box=link.parentElement;
   if(!box||!id||mounted.has(box)||box===document.body||[...box.querySelectorAll(':scope > a[href*="/games/"]')].some(a=>a.pathname.match(/\/games\/(\d+)/)?.[1]!==id))return;
   const art=link.querySelector(".game-card-thumb-container,.thumbnail-2d-container,picture,img");
   const name=link.querySelector(".game-card-name,.game-name")?.textContent.trim()||link.title||art.alt||"game";
   const controls=R.quickControls(id,name);
   const measure=()=>[art.getBoundingClientRect(),box.getBoundingClientRect()];
   const place=([a,b])=>{
    controls.hidden=a.width<84||a.height<38;
    if(!controls.hidden)Object.assign(controls.style,{left:(a.left-b.left+4)+"px",top:(a.bottom-b.top-36)+"px",width:(a.width-8)+"px"});
   };
   const relative=getComputedStyle(box).position==="static";
   added.push({add(){if(relative)box.classList.add("rxquick-relative");box.classList.add("rxquick");box.append(controls)},measure,place,watch(){for(const n of [art,box]){sizers.set(n,{measure,place});sizes.observe(n)}}});
   mounted.set(box,{link,art,href:link.href,remove(){for(const n of [art,box]){sizes.unobserve(n);sizers.delete(n)}controls.remove();box.classList.remove("rxquick","rxquick-relative");mounted.delete(box)}});
  }
  // Roblox sometimes replaces the public stats with a friend row. Leave that row intact.
  const statsCache=new Map(),pendingStats=new Set();
  let disposed=false, retryAt=0;
  const universe=link=>new URL(link.href).searchParams.get("universeId");
  const count=new Intl.NumberFormat("en-US",{notation:"compact",maximumFractionDigits:1});
  const extra=new Map();
  const avatar=f=>{
   const node=el("span",{class:"rx-face",title:f.name,text:f.name.slice(0,1)});
   if(f.head)node.append(el("img",{src:f.head,alt:"",onerror:e=>e.target.remove()}));
   return node;
  };
  function showFriends(){
   const groups=R.gameFriends?.()||new Map();
   for(const [link,x] of extra)if(!link.isConnected||x.id!==universe(link)||!groups.has(x.id)||!link.querySelector(".game-card-friend-info")){
    x.node.remove();extra.delete(link);
   }
   for(const row of document.querySelectorAll("a.game-card-link .game-card-friend-info")){
    const link=row.closest("a.game-card-link"),id=universe(link),friends=groups.get(id)||[],old=extra.get(link);
    const stats=link.querySelector(".game-card-info:not(.game-card-friend-info)");
    if(friends.length<=Math.min(5,row.querySelectorAll("img").length)||!stats){
     if(old){old.node.remove();extra.delete(link)}
     continue;
    }
    const signature=friends.map(f=>f.id+f.name+f.head).join("|")+stats.textContent;
    if(old?.node.isConnected&&old.signature===signature)continue;
    const strip=el("div",{class:"rx-friend-strip"},friends.slice(0,5).map(avatar));
    if(friends.length>5){
     strip.append(R.more(friends.length-5,{key:"game:"+id,people:friends.slice(5),cls:"rx-friend-more",label:friends.length-5+" more friends"}));
    }
    const copy=stats.cloneNode(true);copy.classList.remove("rx-card-stats");copy.classList.add("rx-copy-stats");
    const node=R.theme.apply(el("div",{class:"rx-card-friends"},copy,strip));
    old?.node.remove();link.after(node);extra.set(link,{node,signature,id});
   }
  }
  R.updateGameFriends=showFriends;
  function disposeFriends(){
   if(R.updateGameFriends===showFriends)delete R.updateGameFriends;
   for(const x of extra.values())x.node.remove();
  }
  function fillStats(){
   if(disposed)return;
   const wanted=new Set();
   for(const n of document.querySelectorAll(".rx-card-stats")){
    const link=n.closest("a.game-card-link");
    if(!link||!link.querySelector(".game-card-friend-info")||universe(link)!==n.dataset.rxUniverse||link.querySelector(".game-card-info:not(.game-card-friend-info):not(.rx-card-stats)"))n.remove();
   }
   for(const row of document.querySelectorAll("a.game-card-link .game-card-friend-info")){
    const link=row.closest("a.game-card-link");
    if(!link||link.querySelector(".game-card-info:not(.game-card-friend-info):not(.rx-card-stats)"))continue;
    const id=universe(link);
    if(!/^\d+$/.test(id||""))continue;
    const cached=statsCache.get(id);
    if(!pendingStats.has(id)&&(!cached||Date.now()-cached.at>120000))wanted.add(id);
    let line=link.querySelector(".rx-card-stats");
    if(cached&&!cached.items.length){line?.remove();continue}
    if(!line){ // holds its place while the numbers load, so the friends below don't jump
     line=el("div",{class:"game-card-info rx-card-stats","data-rx-universe":id});
     row.before(line);
    }
    if(!cached)continue;
    if(line.dataset.at===String(cached.at))continue;
    line.dataset.at=String(cached.at);
    line.replaceChildren(...cached.items.flatMap(([icon,label,value,title])=>[
     el("span",{class:"info-label "+icon,"aria-hidden":"true"}),
     el("span",{class:"info-label "+label,text:value,title,"aria-label":title})
    ]));
   }
   showFriends();
   if(!wanted.size||document.hidden||Date.now()<retryAt||pendingStats.size)return;
   const ids=[...wanted].slice(0,50);
   ids.forEach(id=>pendingStats.add(id));
   const api="https://games.roblox.com/v1/games";
   const query="?universeIds="+ids.join(",");
   Promise.allSettled([R.request(api+query),R.request(api+"/votes"+query)]).then(([games,votes])=>{
    if(disposed)return;
    const map=r=>new Map((r.value?.data||[]).map(x=>[String(x.id),x]));
    const details=map(games),ratings=map(votes);
    for(const id of ids){
     const game=details.get(id),v=ratings.get(id),items=[];
     if(Number.isFinite(v?.upVotes)&&Number.isFinite(v?.downVotes)&&v.upVotes+v.downVotes>0){
      const percent=Math.round(100*v.upVotes/(v.upVotes+v.downVotes))+"%";
      items.push(["icon-votes-gray","vote-percentage-label",percent,percent+" positive"]);
     }
     if(Number.isFinite(game?.playing))items.push(["icon-playing-counts-gray","playing-counts-label",count.format(game.playing),game.playing.toLocaleString()+" playing"]);
     if(items.length===2||!statsCache.has(id))statsCache.set(id,{at:Date.now(),items});
     else statsCache.get(id).at=Date.now();
    }
    if(games.status==="rejected"||votes.status==="rejected")retryAt=Date.now()+30000;
   }).finally(()=>{pendingStats.clear();fillStats()});
  }
  const statRefresh=setInterval(()=>{if(!document.hidden)fillStats()},60000);
  document.addEventListener("visibilitychange",fillStats);
  const selector='a[href*="/games/"]';
  let timer;
  const scan=()=>{
   for(const [box,x] of mounted)if(!box.isConnected||!box.contains(x.art)||x.href!==x.link.href||!box.querySelector(":scope > .rxplay-actions"))x.remove();
   added=[];document.querySelectorAll(selector).forEach(mount);
   // All of them go in, then all are measured, then all are placed: one look at the page, not one for every card
   for(const x of added)x.add();const at=added.map(x=>x.measure());added.forEach((x,i)=>{x.place(at[i]);x.watch()});added=[];fillStats();
  };
  const obs=new MutationObserver(records=>{
   if(!timer&&records.some(r=>r.type==="attributes"||[...r.addedNodes,...r.removedNodes].some(n=>n.nodeType===1&&(n.matches("a,img,picture,.rxquick,.game-card-info")||n.querySelector(selector)))))timer=setTimeout(()=>{timer=null;scan()},150);
  });
  obs.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:["href"]});scan();
  return ()=>{disposed=true;disposeFriends();clearInterval(statRefresh);document.removeEventListener("visibilitychange",fillStats);document.querySelectorAll(".rx-card-stats").forEach(n=>n.remove());clearTimeout(timer);obs.disconnect();sizes.disconnect();document.removeEventListener("roblarx:menu-done",settle);for(const x of mounted.values())x.remove()};
 }});
 function start(){
  let stopped=false, state={}, key, viewKey, page=0, view="recent", timer, revision=0;
  const images=new Map(), labels={month:"Last 30 Days",all:"All Time",recent:"Recently Played"};
  const button=(text,onclick)=>el("button",{type:"button",text,onclick});
  const section=R.theme.apply(el("section",{class:"rxplay roblarx-panel"}));
  const tabs=el("select",{"aria-label":"My Playtime period",onchange:()=>{
   view=tabs.value;page=0;R.store.set(viewKey,view);draw();
  }},Object.entries(labels).map(([value,text])=>el("option",{value,text})));
  const list=el("div",{class:"rxplay-list"});
  const prev=button("‹",()=>{page--;draw()}),next=button("›",()=>{page++;draw()});
  prev.setAttribute("aria-label","Previous games");next.setAttribute("aria-label","Next games");
  const nav=el("div",{class:"rxplay-track"},prev,list,next);
  // The last stretch of a day or more without a record, for 30 days. All of them when you hover it
  let blanks=[],whenOn=true;const blank=el("div",{class:"rxplay-blank"},el("span",{text:"Not recorded"}),el("b",{text:""}));blank.hidden=true;
  function showBlank(){
   const now=Date.now(),say=t=>L.dayText(t,now,true)+", "+L.clockText(t),line=([a,z])=>say(a)+" - "+say(z),last=blanks[blanks.length-1],off=!whenOn||!last||now-last[1]>30*86400000;
   if(blank.hidden!==off)blank.hidden=off;if(off)return;
   const text=line(last);if(blank.lastChild.textContent!==text){blank.lastChild.textContent=text;blank.title=blanks.map(line).join("\n")}
  }
  R.roproTransfer.arrive();
  section.append(el("div",{class:"rxplay-bar"},el("strong",{text:"My Playtime"}),tabs),blank,nav);
  let host,off=false;
  function mount(){
   if(stopped||!key||!drawn||off)return;
   const home=document.querySelector("#HomeContainer");if(!home)return;
   const h=home.querySelector("h1")||document.querySelector(".home-header h1");
   const anchor=h||home.querySelector(".roblarx-row,.friend-carousel-container,.game-sort-carousel-wrapper");
   if(!anchor)return;
   const parent=anchor.parentElement;
   if(host&&host!==parent)host.classList.remove("rxplay-head");
   host=parent;
   const alone=h&&parent!==home&&[...parent.children].every(x=>x===h||x===section);
   host.classList.toggle("rxplay-head",!!alone);
   if(h){if(h.nextElementSibling!==section)h.after(section)}
   else if(anchor.previousElementSibling!==section)anchor.before(section);
   section.classList.toggle("rxplay-inline",!!h&&!alone&&parent.clientWidth>=760&&h.getBoundingClientRect().width>0);
   if(h&&!alone)section.style.setProperty("--rx-title-height",Math.min(68,h.offsetHeight+parseFloat(getComputedStyle(h).marginBottom||0))+"px");
  }
  let activeLabel, heartbeat, observing=false, nextCheck=0;
  // Back from the game (the page is in view or in front again after 3+ seconds): was Roblox closed? Asked right away and every 2 seconds
  // for a bit, because Roblox itself needs a few seconds to say so. The timer waits for that; if it was closed, the time ends when you came back
  const SURE=5000, AFTER=12000; let away=0, back=0;
  const left=()=>{if(!away)away=Date.now()};
  const returned=()=>{const gone=away;if(document.hidden||!gone)return;away=0;if(state.place&&Date.now()-gone>=3000){back=Date.now();nextCheck=0}tick()};
  const seen=()=>document.hidden?left():returned();
  const lately=()=>back&&Date.now()-back<AFTER;
  function format(ms){
   const sec=Math.floor(ms/1000);
   if(sec<3600)return L.liveDuration(ms);
   const hours=Math.floor(sec/3600).toLocaleString()+"h";
   return sec%3600?hours+" "+Math.floor(sec%3600/60)+"m "+String(sec%60).padStart(2,"0")+"s":hours;
  }
  async function observe(){
   if(observing||!key||stopped||document.hidden||R.settings.of("friendPins").background===false||Date.now()<nextCheck)return;
   const account=key.slice(9);
   observing=true;
   nextCheck=Date.now()+(lately()?2000:state.place?4000:10000); // while the time is running, closing the game shows within seconds
   try{
    const p=(await R.api.presence([account],true))[account];
    if(stopped||key!=="personal:"+account||String(p?.userId)!==account)return;
    const since=lately()?back:0;
    if(since&&p.userPresenceType===2&&state.at>=since)return; // still says playing: that's not sure yet
    if(state.place||p.userPresenceType===2)await chrome.runtime.sendMessage({type:"playtimeObservation",presence:p,...(since?{at:since}:{})});
   }catch{nextCheck=Date.now()+30000}finally{observing=false}
  }
  const whens=[]; // the day and the times under each tile
  const whenOf=g=>{const now=Date.now();return L.sessionText(P.session(g).from,g.last,now,state.place===g.id&&now-(state.at||0)<180000)};
  function tick(){
   if(document.hidden||!key||stopped)return;
   observe();
   // The day and the times keep up by themselves: "Today" is "Yesterday" after 12 AM, "Now" gets its end time
   let moved=false;
   for(const {g,day,time} of whens){const w=whenOf(g);if(day.textContent!==w.day){day.textContent=w.day;moved=true}if(time.textContent!==w.time){time.textContent=w.time;moved=true}}
   if(moved)fit();
   showBlank();
   if(!activeLabel)return;
   const {id,total,node}=activeLabel;
   const now=Date.now(),text=format(total+P.elapsed(state,id,back&&now-back<SURE?back:now));
   if(node.data!==text){const longer=node.data.length!==text.length;node.data=text;if(longer)fit()}
  }
  function clock(){
   const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg");
   svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");
   for(const [tag,attrs] of [["circle",{cx:12,cy:12,r:9.5}],["path",{d:"M12 6.5V12l4 2.4"}]]){
    const node=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);svg.append(node);
   }
   return svg;
  }
  // A tile is shown once its picture is loaded, never as an empty square that fills in later. The addresses are remembered,
  // so the next visit has them right away. Each picture is one element that stays, so a redraw doesn't blink
  const pics=new Map(), ICON=/^https:\/\/[a-z0-9.-]+\.rbxcdn\.com\//i;
  let drawn=false, totals=false;
  async function load(ids){
   const get=async(id,url)=>{
    if(!ICON.test(url||""))return false;
    const img=el("img",{alt:"",width:150,height:150});img.src=url;
    try{await img.decode();pics.set(id,img);return true}catch{return false}
   };
   const missing=(await Promise.all(ids.map(async id=>await get(id,images.get(id))?null:id))).filter(Boolean);
   if(!missing.length||stopped)return;
   const res=await R.request("https://thumbnails.roblox.com/v1/places/gameicons?placeIds="+missing.join(",")+"&size=150x150&format=Png&isCircular=false").catch(()=>({}));
   await Promise.all((res.data||[]).map(async im=>{const id=String(im.targetId);if(missing.includes(id)&&await get(id,im.imageUrl))images.set(id,im.imageUrl)}));
   if(!stopped)R.store.set("playIcons",Object.fromEntries([...images].slice(-120))).catch(()=>{});
  }
  function draw(){
   if(stopped||!key)return Promise.resolve();
   const rev=++revision, games=P.list(state,view,Date.now()), pages=Math.ceil(games.length/4);
   page=Math.max(0,Math.min(page,pages-1));
   const showing=games.slice(page*4,page*4+4),need=showing.map(g=>g.id).filter(id=>!pics.has(id));
   tabs.value=view;prev.disabled=!page;next.disabled=page+1>=pages;
   const show=()=>{if(stopped||rev!==revision)return;nav.classList.toggle("single",pages<=1);render(games,showing);drawn=true};
   const ahead=()=>{const ids=games.slice(page*4+4,page*4+8).map(g=>g.id).filter(id=>!pics.has(id));if(ids.length&&rev===revision)load(ids).catch(()=>{})};
   if(!need.length){show();ahead();return Promise.resolve()}
   return Promise.race([load(need).catch(()=>{}),new Promise(r=>setTimeout(r,2500))]).then(()=>{show();ahead()}); // until then the games from before stay
  }
  // The times stay on one line, in every view: on narrow tiles all of them get smaller together, just enough to fit. So the tiles are always even
  function fit(){
   list.style.removeProperty("--rx-time");
   const wide=Math.max(0,...[...list.querySelectorAll(".rxplay-time")].map(t=>{const room=t.clientWidth-21;return room>0?(t.scrollWidth-21)/room:0}));
   if(wide>1)list.style.setProperty("--rx-time",Math.max(9,Math.floor(130/wide*.985)/10)+"px");
   list.style.removeProperty("--rx-when");
   const over=Math.max(0,...[...list.querySelectorAll(".rxplay-when")].map(w=>{const s=getComputedStyle(w),room=w.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight);return room>0?Math.max(...[...w.children].map(c=>c.scrollWidth))/room:0}));
   if(over>1)list.style.setProperty("--rx-when",Math.max(9,Math.floor(130/over*.985)/10)+"px");
  }
  const sized=new ResizeObserver(fit);sized.observe(list);
  function render(games,showing){
   const now=Date.now();activeLabel=null;whens.length=0;
   // Recently Played: how long that session was, from 0 when you go in again. Everything together is in All Time, or here too with the switch
   const one=view==="recent"&&!totals,timeOf=g=>one?P.lasted(g):g.total;
   list.replaceChildren(...showing.map(g=>{
    const url="https://www.roblox.com/games/"+g.id;
    const pic=pics.get(g.id)||el("span",{class:"rxplay-noart","aria-hidden":"true",text:(g.name.match(/[\p{L}\p{N}]/u)||["?"])[0].toUpperCase()});
    const label=document.createTextNode(format(timeOf(g)+P.elapsed(state,g.id,now)));
    if(state.place===g.id)activeLabel={id:g.id,total:timeOf(g),node:label};
    const when=g.last?whenOf(g):{day:"No Date Yet",time:"Play to add it"},day=el("span",{text:when.day}),time=el("span",{text:when.time});if(g.last)whens.push({g,day,time});
    const last=el("small",{class:"rxplay-when",title:g.last?"Last played":"These hours came without a date"},view==="recent"?null:el("em",{text:"Last Played"}),day,time);
    return el("article",{},el("a",{href:url,title:g.name},pic,el("b",{text:g.name})),el("small",{class:"rxplay-time",title:one?"This session":view==="month"?"Last 30 days":"All time"},clock(),label),last,R.quickControls(g.id,g.name));
   }));
   if(!games.length)list.append(el("div",{class:"rxplay-empty"},clock(),el("strong",{text:"No sessions yet"}),el("small",{text:"Your games will appear here as you play."})));
   fit();
  }
  async function init(){
   const me=await R.api.me();if(stopped||!/^\d+$/.test(me?.id))return;
   const k="personal:"+me.id;
   await chrome.runtime.sendMessage({type:"playtimeInit",me:String(me.id)}).catch(()=>{});
   if(stopped)return;
   const prefs="playView:"+me.id;
   const saved=await chrome.storage.local.get([k,prefs,"playIcons","playBlanks:"+me.id,"roproHome","playBeside"]);if(stopped)return;beside=saved.playBeside===true;
   state=saved[k]||{};ready=true;if(!beside){hold=saved.roproHome===true;look();if(hold)wait();showWhen(general)}
   for(const [id,url] of Object.entries(saved.playIcons||{}))images.set(id,url);
   viewKey=prefs;key=k;blanks=saved["playBlanks:"+me.id]||[];showBlank();
   view=Object.hasOwn(labels,saved[prefs])?saved[prefs]:"recent";
   await draw();if(stopped)return;mount();tick();heartbeat=setInterval(tick,1000);document.addEventListener("visibilitychange",seen);window.addEventListener("blur",left);window.addEventListener("focus",returned);
  }
  // "My Playtime: Date and Time" in the Home tab: off = only the game and how long
  // RoPro's own playtime on this Home. Ours is there right aside, like always. It only backs off when RoPro's list has hours that aren't in Roblarx yet,
  // and more of them. That's remembered, so on the next visit ours doesn't come and go: then it waits for RoPro's, or for the page to be done without it.
  // playBeside = always both: who had Roblarx before this, and after "Uninstall RoPro?" > Yes
  let general=R.settings.of("general"),beside=false,ready=false,hold=false,aside=false,theirs=null,holding=0,done=0,boxed=null;
  const T=R.roproTransfer, mine=()=>Object.values(state.games||{}).some(g=>g.hours>0||g.ms>0), more=()=>!!theirs&&P.behind(state,theirs.rows,theirs.days,Date.now());
  const know=v=>R.store.set("roproHome",v);
  function wait(){
   clearTimeout(holding);if(!hold||stopped)return;const now=performance.now();if(document.readyState==="complete"&&!done)done=now;
   if(done&&now-done>=(T.signs()?60000:3000)){hold=false;know(false);return showWhen(general)}
   holding=setTimeout(wait,250);
  }
  function look(){
   if(stopped||!ready||beside||document.querySelector(".rxmv"))return; // while it scans, its list changes by itself
   const now=T.state();
   if(now==="games"){if(!theirs){const rows=T.read();if(!rows.length)return;theirs={rows,days:T.days()};hold=false;aside=more();know(aside);return showWhen(general)}} // once a visit: another period picked in RoPro's list changes nothing
   else if(now==="empty"&&!theirs){if(hold){hold=false;know(false);return showWhen(general)}}
   else if(!now&&theirs){theirs=null;aside=false;know(false);return showWhen(general)}
   if(T.nothing()!==!!boxed)showWhen(general);
  }
  const caught=()=>{if(aside&&!more()){aside=false;know(false)}}; // transferred, or played past it
  function cover(on){if(on&&!boxed)boxed=T.box();if(boxed)boxed.classList.toggle("rxmv-under",on);if(!on)boxed=null} // RoPro's empty box is only hidden, it stays as it is
  function showWhen(settings){
   general=settings;
   // "My Playtime" off = the section leaves Home at once. The time still counts, so nothing is missing when it's back
   const gone=general?.playtimeHome===false||!beside&&(hold||aside);
   cover(ready&&!beside&&!gone&&!theirs&&T.nothing()&&mine());if(gone!==off){off=gone;if(off){section.remove();host?.classList.remove("rxplay-head")}else mount()}
   const plain=general?.playtimeWhen===false;whenOn=!plain;showBlank();if(list.classList.contains("rxplay-no-when")!==plain){list.classList.toggle("rxplay-no-when",plain);fit()}
   if(totals!==(general?.playtimeTotal===true)){totals=!totals;if(key&&view==="recent")draw()} // "My Playtime: All-Time Totals"
  }
  showWhen(R.settings.of("general"));
  function changed(c,area){
   if(area==="local"&&c.settings)showWhen(c.settings.newValue?.general);
   if(area==="local"&&c.playBeside){beside=c.playBeside.newValue===true;if(!beside)look();showWhen(general)}
   if(area!=="local"||!key)return;
   if(c.me&&String(c.me.newValue?.id)!==key.slice(9)){section.remove();key=null;return}
   if(c[key]){state=c[key].newValue||{};caught();showWhen(general)}
   const b=c["playBlanks:"+key.slice(9)];if(b){blanks=b.newValue||[];showBlank()}
   if(c[viewKey]&&Object.hasOwn(labels,c[viewKey].newValue))view=c[viewKey].newValue;
   if(c[key]||c[viewKey])draw();
  }
  const obs=new MutationObserver(()=>{look();if(!off&&(!section.isConnected||!host?.querySelector("h1"))&&!timer)timer=setTimeout(()=>{timer=null;mount()},200)});
  window.addEventListener("resize",mount);obs.observe(document.body,{childList:true,subtree:true});
  chrome.storage.onChanged.addListener(changed);init().catch(()=>{});
  return ()=>{stopped=true;clearTimeout(holding);cover(false);sized.disconnect();clearInterval(heartbeat);document.removeEventListener("visibilitychange",seen);window.removeEventListener("blur",left);window.removeEventListener("focus",returned);window.removeEventListener("resize",mount);host?.classList.remove("rxplay-head");obs.disconnect();clearTimeout(timer);chrome.storage.onChanged.removeListener?.(changed);R.roproTransfer.bye();section.remove()};
 }
 R.feature({id:"myPlaytime",matches:()=>/^\/(home)?\/?$/i.test(location.pathname),start});
})();

(() => {
 const R=globalThis.Roblarx;
 R.feature({id:"robuxUsd",matches:()=>true,start(){
  const usd=R.el("span",{class:"rx-usd",title:"Estimated USD at $0.01 per Robux"});
  let enabled=R.settings.of("general").robuxUsd===true,frame;
  function render(){
   frame=0;
   const balance=document.querySelector("#nav-robux-amount");
   const raw=balance?.textContent.trim();
   if(!enabled||!balance||! /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(raw)){usd.remove();return}
   const amount=Number(raw.replaceAll(",",""));
   if(!Number.isSafeInteger(amount)){usd.remove();return}
   const value="("+(amount/100).toLocaleString("en-US",{style:"currency",currency:"USD"})+")";
   if(usd.textContent!==value)usd.textContent=value;
   if(balance.nextElementSibling!==usd)balance.after(usd);
  }
  const observer=new MutationObserver(()=>{if(!frame)frame=requestAnimationFrame(render)});
  function sync(){
   observer.disconnect();render();
   if(enabled)observer.observe(document.body,{childList:true,characterData:true,subtree:true});
  }
  function changed(c,area){
   if(area==="local"&&c.settings){enabled=c.settings.newValue?.general?.robuxUsd===true;sync()}
  }
  sync();chrome.storage.onChanged.addListener(changed);
  return ()=>{chrome.storage.onChanged.removeListener(changed);observer.disconnect();cancelAnimationFrame(frame);usd.remove()};
 }});
})();
