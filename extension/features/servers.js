// Public server list and places. Keep private/friend sections and native fallback intact.
(() => {
 const R=globalThis.Roblarx, L=globalThis.RoblarxLogic, el=R.el;
 const match=()=>location.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?games\/(\d+)/i);
 const btn=(text,onclick,cls="")=>el("button",{type:"button",class:cls,text,onclick});
 const option=text=>el("option",{text});
 const valid=id=>typeof id==="string"&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id);
 const idLine=id=>el("div",{class:"idline"},"Server ID: ",el("span",{class:"identifier",text:id}));
 const version=s=>el("span",{},s.version||"Unavailable",s.latest?el("b",{class:"latest",text:"Latest"}):s.older?el("b",{class:"rx-older",text:"Older"}):null);
 function identity(s){
  if(!s.city)return null;
  const pin=document.createElementNS("http://www.w3.org/2000/svg","svg");
  pin.setAttribute("viewBox","0 0 24 24");pin.setAttribute("aria-hidden","true");
  const path=document.createElementNS(pin.namespaceURI,"path");
  path.setAttribute("d","M12 22S4 14 4 9a8 8 0 1 1 16 0c0 5-8 13-8 13Z M15 9a3 3 0 1 1-6 0 3 3 0 1 1 6 0");
  pin.append(path);
  return el("div",{class:"rx-region",title:s.pageRegion?"Reported on page":"Reported server region"},pin,s.city);
 }
 function pingValue(raw){
  if(!Number.isFinite(raw)||raw<0)return "Unavailable";
  const ms=Math.round(raw),label=ms<60?"Low":ms<120?"Moderate":ms<200?"High":"Very High";
  return el("span",{class:"rx-ping","data-level":label,title:"Roblox server-list ping. Your own latency may differ."},el("span",{class:"rx-rating",text:label}),el("b",{text:ms+" ms"}));
 }
 // Only store instance timestamps. A partial list can never prove a new instance.
 async function history(place,ids,complete,at){
  const key="rxServerHistory",all=await R.store.get(key)||{},prev=all[place]||{},seen=prev.seen||{};
  const interval=at-prev.complete,ages=new Map();
  for(const id of ids){
   const old=seen[id],known=old&&old.first<=at&&at-old.last<7*86400000;
   const bracket=!known&&complete&&interval>=120000&&interval<=1800000;
   const first=known?old.first:at,estimate=known?old.estimate:bracket?at-interval/2:0;
   seen[id]={first,last:at,estimate};
   if(estimate)ages.set(id,{ms:at-estimate}); // since when we know a server says nothing about when it started: then no uptime
  }
  const recent=Object.entries(seen).filter(([,s])=>at-s.last<7*86400000).sort((a,b)=>b[1].last-a[1].last).slice(0,500);
  all[place]={at,complete:complete?at:0,seen:Object.fromEntries(recent)};
  const kept=Object.entries(all).sort((a,b)=>b[1].at-a[1].at).slice(0,24);
  await R.store.set(key,Object.fromEntries(kept));
  return ages;
 }
 function ageLabel(age){
  const minutes=Math.floor(age.ms/60000),hours=Math.floor(minutes/60),days=Math.floor(hours/24);
  const value=(days?days+"d ":"")+(hours?hours%24+"h ":"")+minutes%60+"m";
  return el("span",{class:"rx-age",text:"~"+value,title:"An estimate: this server was new between two looks at the list"});
 }
 function details(s){
  const items=[["Ping:",s.checking?"Checking...":pingValue(s.ping)]];
  if(s.age)items.push(["Uptime:",ageLabel(s.age)]);
   if(s.version)items.push(["Version:",version(s)]);
  return items;
 }
 R.pingValue=pingValue;
 // In the joining pop-up: part of it, no box of its own
 R.serverInfo=s=>el("div",{class:"roblarx-join-info rxsv"},identity(s),el("div",{class:"rx-facts"},[["Players:",el("b",{text:s.playing+" / "+s.maxPlayers})],...details(s)].map(([k,v])=>el("span",{},k+" ",v))),idLine(s.id));
 R.tickDurations=root=>root.querySelectorAll("[data-rx-start]").forEach(t=>{
  const ms=Date.now()-Number(t.dataset.rxStart);
  if(Number.isFinite(ms))t.textContent=L.liveDuration(ms)+(t.dataset.lowerBound==="yes"?"+":"");
 });
 function start(){
  const place=match()[1], rows=new Map();
  let dead=false,active=false,tab,anchor,host,original,subOpen=false,seq=0,subSeq=0,scanTimer,refreshAt=0,games=[],origin="",next="",busy=false;
  const section=R.theme.apply(el("section",{class:"rxsv roblarx-panel"}));
  const status=el("small",{role:"status",class:"status"}),grid=el("div",{class:"grid"});
  const sort=el("select",{"aria-label":"Server sort",onchange:choose},["Most Players","Least Players","Lowest Reported Ping","Recommended"].map(option));
  const more=el("div",{class:"rx-pages",role:"navigation","aria-label":"Server pages"}),refresh=btn("↻ Refresh",()=>load(false),"refresh");
  const cards=el("div",{class:"cards"},el("div",{class:"toolbar"},el("div",{},el("b",{text:"Public Servers"}),status),el("div",{class:"controls"},sort,refresh)),more,grid);
  const search=el("input",{type:"search",placeholder:"Search Places","aria-label":"Search Places",oninput:renderPlaces});
  const order=el("select",{"aria-label":"Place order",onchange:renderPlaces},["Main Place First","Name A–Z","Name Z–A"].map(option));
  const places=el("div",{class:"grid"}),msg=el("small",{role:"status"}),morePlaces=btn("Load More Places",()=>loadPlaces(true));
  const sub=el("div",{class:"places"},el("div",{class:"flex"},search,order),msg,places,morePlaces);
  section.append(cards,sub);sub.hidden=more.hidden=morePlaces.hidden=true;
  // ---------- Friend Servers and Private Servers: above the public ones, each opens and closes. Private Servers stays how you left it, Friend Servers is open again on every visit ----------
  const PUBLIC="#rbx-public-running-games,#rbx-public-game-server-item-container,.rbx-public-game-server-item-container,[data-testid=public-server-list]";
  const PRIVATE="#rbx-private-servers,#rbx-private-running-games,#rbx-private-game-server-section,#rbx-private-game-server-item-container,[data-testid=private-server-list]";
  const FRIENDS="#rbx-friends-running-games,#rbx-friends-game-server-item-container,.rbx-friends-game-server-item-container,[data-testid=friends-server-list]";
  const opened={friends:true,private:true};
  function fold(id,title){
   const peek=el("span",{class:"rx-peek"}),act=el("span",{class:"rx-act"}),body=el("div",{class:"grid"});
   const head=el("button",{type:"button",class:"rx-fold-head",onclick(){opened[id]=!opened[id];if(id==="private")R.store.set("serverTabs",{private:opened.private}).catch(()=>{});f.sync();if(id==="friends")loadFriends()}},el("b",{text:title}),peek,act);
   const box=R.theme.apply(el("section",{class:"rxsv roblarx-panel rx-fold",hidden:true},el("div",{class:"cards"},head,body)));
   const f={box,body,peek,native:null,set(n){f.n=n;head.disabled=!n;f.sync()},sync(){const on=opened[id]&&f.n>0;head.setAttribute("aria-expanded",String(on));act.textContent=!f.n?"None right now":on?"Hide":"Show";body.hidden=!on||id==="private";peek.hidden=on;f.native?.classList.toggle("rxsv-shut",!on&&f.n>0)}};
   f.set(0);return f;
  }
  const friendTab=fold("friends","Friend Servers"),privateTab=fold("private","Private Servers");
  let friendRows=[],friendKey="",friendAt=0,friendGood=0,listAt=0,listGood=0,lastList=null,listSoon=false,friendBusy=false,friendAgain=false,friendSoon=0,friendTimer,theirFriends=null;
  R.store.get("serverTabs").then(s=>{if(typeof s?.private==="boolean"){opened.private=s.private;privateTab.sync()}}).catch(()=>{});
  // Roblox's own list of the servers your friends are in: players and ping come with it. Roblox allows 3 looks a minute at it, so that's every 30
  // seconds. Where those friends are right now is asked every 6 seconds, at once when you come back to the tab and when Roblox says somebody moved. That
  // decides who's shown: a card never stays when they left
  async function loadFriends(){
   if(dead||document.hidden||!active||subOpen)return;
   if((friendRows.length||awayRows.length)&&Date.now()-friendGood>60000){friendRows=[];awayRows=[];drawFriends()} // no answer for a minute: better nothing than where they were
   const wantList=Date.now()-listAt>=(listSoon?12000:30000);
   if(friendBusy||!wantList&&Date.now()-friendAt<(opened.friends?6000:30000))return;
   friendBusy=true;friendAt=Date.now();
   try{
    const me=await R.api.me().catch(()=>null);if(!me?.id||dead)return;
    const [known,play,order,bells]=(await Promise.all(["friends:","play:","order:","alerts:"].map(k=>R.store.get(k+me.id)))).map(x=>x||{}),heads={...known.heads};
    const picks=[order,bells].map(x=>Array.isArray(x)?x:[]),mineFirst=list=>{const by=new Map(list.map(w=>[w.id,w]));return L.pickedFirst([...by.keys()],...picks).map(id=>by.get(String(id))).filter(Boolean)}; // pinned, then belled
    const names=new Map((known.list||[]).map(f=>[String(f.id),f.displayName||f.name]));
    let newList=false;
    if(wantList){listAt=Date.now();listSoon=false;const got=await R.request("https://games.roblox.com/v1/games/"+place+"/servers/Friend?limit=25").catch(()=>null);if(dead)return;if(got){lastList=got;listGood=Date.now();newList=true}}
    const res=lastList;if(!res)return;
    const people=new Map((res.data||[]).flatMap(r=>r.players||[]).filter(p=>p?.id).map(p=>[String(p.id),names.get(String(p.id))||p.displayName||p.name||"Friend"]));
    for(const [id,x] of Object.entries(play))if(x&&x.v==="game"&&!x.a&&String(x.pl)===String(place)&&names.has(id)&&Date.now()-x.s<6e5)people.set(id,names.get(id));
    for(const [id,x] of Object.entries(play))if(x&&x.v==="game"&&names.has(id)&&(res.data||[]).some(r=>r.id===x.g))people.set(id,names.get(id));
    const asks=L.pickedFirst([...people.keys()],...picks).slice(0,100),now=asks.length?await R.api.presence(asks,true).catch(()=>null):null;if(dead)return;
    if(asks.length&&!now&&!newList)return; // no answer: what's shown stays for a minute at most
    friendGood=Date.now();
    if(now&&asks.some(id=>L.presenceKind(now[id])==="game"&&String(now[id].placeId)===String(place)&&now[id].gameId&&!(res.data||[]).some(r=>r.id===now[id].gameId)))listSoon=true; // in a server that's not in this list yet
    const list=(res?.data||[]).filter(r=>valid(r.id)).map(r=>{
     const who=new Map((r.players||[]).filter(p=>p?.id).map(p=>[String(p.id),{id:String(p.id),name:names.get(String(p.id))||p.displayName||p.name||"Friend"}]));
     for(const [id,x] of Object.entries(play))if(x&&x.v==="game"&&x.g===r.id&&names.has(id))who.set(id,{id,name:names.get(id)});
     return {id:r.id,playing:r.playing,maxPlayers:r.maxPlayers,ping:r.ping,apiRegion:typeof r.serverRegion==="string"?r.serverRegion.trim():"",running:positive(r.placeVersion),published:positive(r.latestPlaceVersion),game:document.querySelector("h1")?.textContent.trim()||"Roblox",who:L.reallyIn(mineFirst([...who.values()]),now,r.id),tokens:(()=>{const own=new Set((r.players||[]).map(p=>p?.playerToken).filter(Boolean));return (r.playerTokens||[]).filter(t=>typeof t==="string"&&t&&!own.has(t)).slice(0,20)})()};
    }).filter(s=>s.who.length);
    const others=await elsewhere(res,play,people,new Set(list.flatMap(s=>s.who).map(w=>w.id)),mineFirst,now);if(dead)return;
    const need=[...new Set([...list,...others].flatMap(s=>s.who).map(w=>w.id).filter(id=>!heads[id]))].slice(0,50);
    if(need.length){const t=await R.request("https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds="+need.join(",")+"&size=150x150&format=Png&isCircular=true").catch(()=>({}));for(const x of t.data||[])if(safeImage(x.imageUrl))heads[x.targetId]=x.imageUrl}
    if(dead)return;for(const s of list){for(const w of s.who)w.head=heads[w.id]||"";metadata(s);s.others=othersOf(s)}
    for(const g of others)for(const w of g.who)w.head=heads[w.id]||"";
    friendRows=list;awayRows=others;drawFriends();await loadOthers(list);
   }catch{ /* signed out, or Roblox is busy: what's shown stays, the next round tries again */ }finally{friendBusy=false;if(friendAgain){friendAgain=false;friendsNow()}}
  }
  function friendsNow(){if(friendBusy){friendAgain=true;return}friendAt=0;loadFriends()}
  // Friends playing this game who aren't in any of those servers: in a subplace (by its name when Roblox shows it), or in the
  // main place in a server Roblox doesn't list. Asked again right here, so nobody who just left or moved is in it
  let awayRows=[];const missing=new Map(),subNames=new Map();
  async function nameOfSub(pp,x){
   if(String(x.pp)===pp&&x.sub&&x.sub!==L.NO_NAME)return x.sub;
   if(!subNames.has(pp)){
    const saved=((await R.store.get("places").catch(()=>null))||{})[pp]?.n;if(saved)return saved;
    try{const d=await R.request("https://economy.roblox.com/v2/assets/"+pp+"/details");subNames.set(pp,d?.AssetTypeId===9?String(d.Name||"").replace(/\s+/g," ").trim().slice(0,60):"")}catch{return ""} // no answer: asked again next time
   }
   return subNames.get(pp);
  }
  async function elsewhere(res,play,people,listed,mineFirst,now){
   const maybe=mineFirst([...people].filter(([id])=>!listed.has(id)).map(([id,name])=>({id,name}))).slice(0,50);
   for(const id of missing.keys())if(!maybe.some(w=>w.id===id))missing.delete(id);
   if(!maybe.length)return [];
   if(!now)return awayRows;
   const groups=new Map();
   for(const w of maybe){
    const p=now[w.id];if(L.presenceKind(p)!=="game"||!p.placeId||String(p.rootPlaceId)!==String(place)){missing.delete(w.id);continue}
    const sub=L.inSubPlace(p),at=missing.get(w.id)||Date.now();
    if(sub)missing.delete(w.id);else{missing.set(w.id,at);if(res?.nextPageCursor||listGood-at<10000)continue} // Roblox's list can be a moment behind: only when they're still not in it on a later look
    const pp=String(p.placeId),key=(sub?"sub:"+pp:"private")+":"+(p.gameId||w.id); // one card for each server, so Try to Join is about everyone on it
    if(!groups.has(key))groups.set(key,{id:key,sub,pp,title:sub?await nameOfSub(pp,play[w.id]||{}):"",who:[],others:[]});groups.get(key).who.push(w);
   }
   return [...groups.values()].sort((a,b)=>b.sub-a.sub);
  }
  // The other players in a friend's server, next to them. Their pictures come by the same tokens Roblox gives for every server
  const tokenFaces=new Map(),same=url=>/AvatarHeadshot-([0-9a-f]+)/i.exec(url||"")?.[1]||url;
  function othersOf(s){
   const mine=new Set(s.who.map(w=>same(w.head))),known=s.tokens.map(t=>tokenFaces.get(t)).filter(Boolean),all=known.length?known:rows.get(s.id)?.faces||[];
   return all.filter(src=>!mine.has(same(src))&&!failedImages.has(src)).slice(0,Math.max(0,(s.playing||0)-s.who.length));
  }
  async function loadOthers(list){
   const want=[...new Set(list.flatMap(s=>s.tokens))].filter(t=>!tokenFaces.has(t));
   for(let i=0;i<want.length;i+=100){
    let pending=want.slice(i,i+100).map((token,k)=>({requestId:String(k+1),targetId:0,token,type:"AvatarHeadShot",size:"150x150",format:"Png",isCircular:true}));
    for(let attempt=0;attempt<2&&pending.length&&!dead;attempt++){
     if(attempt)await new Promise(r=>setTimeout(r,1200));
     const got=await R.request("https://thumbnails.roblox.com/v1/batch",{method:"POST",body:JSON.stringify(pending)}),byId=new Map(pending.map(p=>[p.requestId,p.token]));
     for(const x of got?.data||[]){const t=byId.get(String(x.requestId));if(t&&x.state==="Completed"&&safeImage(x.imageUrl)){tokenFaces.set(t,x.imageUrl);byId.delete(String(x.requestId))}}
     pending=pending.filter(p=>byId.has(p.requestId));
    }
   }
   if(dead||friendRows!==list)return;
   while(tokenFaces.size>600)tokenFaces.delete(tokenFaces.keys().next().value);
   for(const s of list)s.others=othersOf(s);drawFriends();
  }
  // Your friends first, as many as fit, every one with the ring. Other players only get the room that's left.
  // The +n is everyone who doesn't fit. It only opens (their names) when friends are in it; otherwise it's just the number
  const left=(n,s,friends)=>friends.length?R.more(n,{key:"crowd:"+s.id,people:friends,rest:n-friends.length,cls:"rx-more-players",label:n+" more, "+friends.length+" of them friends"}):el("span",{class:"rx-more-players",text:"+"+n,"aria-label":n+" more players"});
  const fitCrowd=new ResizeObserver(entries=>{for(const {target:box,contentRect:{width}} of entries){
   if(dead||!box.isConnected||width<=0)continue;
   // As many and as big as on the public servers' cards (fitFaces); the ring (8px) goes around a friend's picture
   const s=box.rxRow,all=s.who.length,total=Math.max(s.playing||0,all),slots=width<376?Math.max(1,Math.floor((width+8)/64)):Math.max(6,Math.floor((width+8)/84)),there=Math.min(total,all+s.others.length);
   const count=Math.max(1,Math.min(there,slots-Number(total>slots||there<total))),mine=Math.min(all,count),others=count-mine,more=total-count;
   box.style.setProperty("--rx-face",Math.max(1,Math.min(76,Math.floor((width+8-mine*8)/slots-8)))+"px"); // the same size on every card, however many are in it
   box.style.minHeight=Math.min(84,Math.floor(width/slots))+"px"; // and the text under it starts at the same height
   const key=[mine,others,more].join();if(box.rxKey===key)continue;box.rxKey=key;
   box.replaceChildren(...s.who.slice(0,mine).map(w=>el("a",{class:"rx-friend",title:w.name,href:"https://www.roblox.com/users/"+w.id+"/profile"},headOf(w)||el("i",{text:w.name.slice(0,1).toUpperCase()}))),
    ...s.others.slice(0,others).map(src=>el("img",{src,alt:"",onerror:()=>{if(dead)return;failedImages.add(src);s.others=s.others.filter(x=>x!==src);box.rxKey="";fitCrowd.unobserve(box);fitCrowd.observe(box)}})),
    ...(more>0?[left(more,s,s.who.slice(mine))]:[]));
  }});
  const crowd=s=>{const box=el("div",{class:"rx-crowd"});box.rxRow=s;fitCrowd.observe(box);return box};
  // "Kai, Nora, and Ari are in the server": five names at most, the rest behind the +n
  const namesOf=(s,are=" are in the server",is=" is in the server")=>{const n=s.who.slice(0,5).map(w=>el("a",{href:"https://www.roblox.com/users/"+w.id+"/profile",text:w.name})),more=s.who.length-n.length;if(more>0)n.push(R.more(more,{key:"names:"+s.id,people:s.who.slice(5),label:more+" more friends"}));
   return el("div",{class:"rx-names"},n.flatMap((x,i)=>[i?(n.length>2?", ":" ")+(i===n.length-1?"and ":""):null,x]),el("span",{text:s.who.length>1?are:is}))};
  // Checks first if they can be joined there (features/join-pop.js), and says so when they can't
  const tryJoin=g=>el("a",{class:"join rx-queue roblarx-server-join",href:L.joinLink(g.who[0].id),"data-who":g.who[0].name,"data-game":document.querySelector("h1")?.textContent.trim()||null,text:"Try to Join"});
  const headOf=w=>w.head?el("img",{src:w.head,alt:"",onerror:e=>e.target.remove()}):null;
  function drawFriends(){
   const now=JSON.stringify([friendRows,awayRows]),all=[...friendRows,...awayRows];if(now===friendKey)return;friendKey=now;fitCrowd.disconnect(); // nothing new: nothing blinks
   friendTab.body.replaceChildren(...friendRows.map(s=>card(s,el("div",{class:"rx-who"},crowd(s),namesOf(s)))),
    ...(awayRows.length?[el("div",{class:"rx-away"},awayRows.map(g=>{const t=g.sub?" playing in a subplace":" playing in a private or hidden server";return el("article",{class:"rx-who"},crowd(g),el("div",{},namesOf(g," are"+t," is"+t),g.sub?el("small",{},el("a",{href:"https://www.roblox.com/games/"+g.pp,title:"Open the subplace's page",text:g.title||"Name not public"})):null),tryJoin(g))}))]:[]));
   friendTab.peek.replaceChildren(...all.flatMap(s=>s.who).slice(0,6).map(headOf).filter(Boolean));friendTab.set(all.length);
   friendTab.box.hidden=!all.length||!active||subOpen; // nobody in this game: not there at all, until somebody is
  }
  const headingIn=(panel,words)=>[...panel.querySelectorAll("h1,h2,h3")].find(h=>!h.closest(".rxsv")&&words.test(h.textContent.trim()));
  function placeTabs(panel,now){
   const pub=panel?.querySelector(PUBLIC),show=!!panel&&now&&!subOpen;friendTab.box.hidden=!show||!(friendRows.length||awayRows.length);
   if(!panel)return;
   let priv=panel.querySelector(PRIVATE);if(!priv){const h=headingIn(panel,/private servers/i);priv=h&&[h.parentElement,h.parentElement?.parentElement].filter(x=>x&&x!==panel&&!x.contains(pub||section)&&!x.matches(PUBLIC)).pop()||null}
   if(priv!==privateTab.native){privateTab.native?.classList.remove("rxsv-shut","rxsv-owned");privateTab.native=priv;priv?.classList.add("rxsv-owned")}
   if(priv){
    if(priv.previousElementSibling!==privateTab.box)priv.before(privateTab.box);
    const cards=[...priv.querySelectorAll("li,.rbx-private-game-server-item,[data-testid=private-server-card]")].filter(x=>x.querySelector("button,a,img")),n=cards.filter(x=>!cards.some(y=>y!==x&&y.contains(x))).length||(priv.querySelector("button,a")?1:0);
    if(n!==privateTab.n)privateTab.set(n);else privateTab.sync();
   }
   privateTab.box.hidden=!show||!priv;
   // Roblox's own "Servers My Friends Are In" is always away, also when it's empty: Friend Servers has the same people and more
   const ours=x=>x.contains(section)||x.contains(friendTab.box)||x.contains(privateTab.box)||!!priv&&x.contains(priv)||!!pub&&x.contains(pub);
   let own=panel.querySelector(FRIENDS);if(!own){const h=headingIn(panel,/^servers my (friends|connections) are in/i);own=h&&[h,h.parentElement,h.parentElement?.parentElement].filter(x=>x&&x!==panel&&panel.contains(x)&&!ours(x)).pop()||null}
   if(own!==theirFriends){theirFriends?.classList.remove("rxsv-native");theirFriends=own}
   if(own&&!own.classList.contains("rxsv-native"))own.classList.add("rxsv-native");
   const first=priv?privateTab.box:pub&&panel.contains(section)?section:panel.firstElementChild;
   if(first&&first!==friendTab.box&&first.previousElementSibling!==friendTab.box)first.before(friendTab.box);else if(!first)panel.prepend(friendTab.box);
  }
  const safeImage=url=>/^https:\/\/[a-z0-9.-]+\.rbxcdn\.com\//i.test(url||"");
  const playerImages=".avatar img,.player-avatar img,.avatar-card-image img,.rbx-game-server-players img,.rbx-game-server-player img,.player-avatar-container img,img.avatar,img.player-avatar,[data-testid*=avatar] img";
  const failedImages=new Set();
  function reconcile(){
   if(dead||!host||!rows.size||subOpen)return;
   const native=host.querySelector("#rbx-public-running-games,#rbx-public-game-server-item-container,.rbx-public-game-server-item-container,[data-testid=public-server-list]");
   if(!native||native.contains(section)){restore();return}
   if(original!==native){restore();original=native}
   // Never suppress Roblox's own populated list if a server's images cannot be matched.
   const visible=[...native.querySelectorAll(playerImages)];
   const matched=new Set();
   for(const row of rows.values()){
    const card=nativeCard(row);
    if(!card||!row.faces?.length)continue;
    const images=card.querySelectorAll(playerImages);
    if(row.faces.length>=Math.min(images.length,row.playing))for(const img of images)matched.add(img);
   }
   // Roblox may wait for a visible avatar slot before mounting an image.
   const slots=native.querySelectorAll(".rbx-game-server-players .avatar,.rbx-game-server-player,.avatar-card-image,.player-avatar-container,[data-testid*=avatar]");
   const waiting=[...slots].some(slot=>!slot.matches("img")&&!slot.querySelector("img"));
   // The native page can show a different slice and omit instance IDs entirely.
   // Our API thumbnails are already bound to the exact request and instance.
   const supplied=[...rows.values()].every(row=>!row.playing||row.faces?.length);
   const fallback=!fetchingFaces&&!busy&&!supplied&&(waiting||visible.some(img=>!matched.has(img)));
   if(native.classList.contains("rxsv-native")===fallback)native.classList.toggle("rxsv-native",!fallback);
   if(cards.hidden!==fallback)cards.hidden=fallback;
  }
  // How many more are in there. Nobody Roblox names, so it's just the number: nothing opens on it
  const overflow=(s,count)=>[left(s.playing-count,s,[])];
  const fitFaces=new ResizeObserver(entries=>{
   for(const {target:group,contentRect:{width}} of entries){
    if(dead||!group.isConnected||width<=0)continue;
    const s=group.rxRow;
    const slots=Math.max(1,Math.floor((width+8)/64));
    const available=Math.min(s.playing,s.faces.length);
    const count=Math.min(available,slots-Number(s.playing>slots||available<s.playing));
    const more=s.playing-count;
    const size=Math.min(76,Math.floor((width+8)/(count+Number(!!more))-8));
    group.style.setProperty("--rx-face",Math.max(1,size)+"px");
    if(group.rxCount===count)continue;
    group.rxCount=count;
    group.replaceChildren();
    for(const src of s.faces.slice(0,count))group.append(el("img",{src,alt:"",loading:"lazy",onerror:e=>{
     if(dead||!group.isConnected||!e.target.isConnected)return;
     failedImages.add(src);s.faces=s.faces.filter(url=>url!==src);
     fitFaces.unobserve(group);group.replaceWith(faces(s));reconcile();
    }}));
    if(more)group.append(...overflow(s,count));
    group.classList.toggle("overflowing",!!more&&count>=2);
   }
  });
  function faces(s){
   const group=el("div",{class:"avatars"});
   if(s.playing&&s.faces?.length){group.rxRow=s;fitFaces.observe(group)}
   return group;
  }
  function nativeCard(s){
   const node=host?.querySelector(["data-gameinstance-id","data-game-instance-id","data-server-id","data-game-id","data-job-id","data-gameinstanceid"].map(key=>'['+key+'="'+s.id+'"]').join(","));
   if(!node||section.contains(node))return null;
   const card=node.closest(".rbx-game-server-item,li")||node;
   if([node,card].some(x=>x.dataset.placeId&&x.dataset.placeId!==place))return null;
   return card;
  }
  const positive=n=>/^[1-9]\d*$/.test(String(n))&&Number.isSafeInteger(+n)?+n:0;
  function metadata(s){
   const data=nativeCard(s)?.dataset||{};
   const city=s.apiRegion||data.serverRegion?.trim()||"";
   const ver=s.running||positive(data.placeVersion);
   const current=s.published||positive(data.latestPlaceVersion);
   const pair=!!(ver&&current);
   const next={city,pageRegion:!!city&&!s.apiRegion,version:ver?String(ver):"",latest:pair&&ver===current,older:pair&&ver<current};
   const changed=Object.keys(next).some(k=>s[k]!==next[k]);
   Object.assign(s,next);return changed;
  }
  function nativeFaces(s){
   const node=nativeCard(s);if(!node)return [];
   return [...node.querySelectorAll(playerImages)].map(n=>[n.currentSrc,n.src,n.dataset.src].find(safeImage)).filter(src=>src&&!failedImages.has(src));
  }
  async function loadFaces(data,turn){
   const batch=[],owners=new Map();
   for(const r of data){
    const row=rows.get(r.id);if(!row)continue;
    row.faces=nativeFaces(row);
    const direct=Array.isArray(r.players)?r.players.map(p=>p?.thumbnail?.imageUrl||p?.thumbnailUrl||p?.imageUrl).filter(safeImage):[];
    if(direct.length>row.faces.length)row.faces=direct;

    const tokens=Array.isArray(r.playerTokens)?r.playerTokens.filter(t=>typeof t==="string"&&t):[];
    if(row.faces.length>=Math.min(tokens.length,row.playing))continue;
    row.batchFaces=[];
    for(const token of tokens.slice(0,row.playing)){
     const requestId=String(batch.length+1);owners.set(requestId,row);
     batch.push({requestId,targetId:0,token,type:"AvatarHeadShot",size:"150x150",format:"Png",isCircular:true});
    }
   }
   if(!batch.length)return;
   for(let start=0;start<batch.length;start+=100){
   let pending=batch.slice(start,start+100);
   for(let attempt=0;attempt<2&&pending.length;attempt++){
    if(attempt)await new Promise(resolve=>setTimeout(resolve,1200));
    if(dead||turn!==seq||document.hidden)return;
    const result=await R.request("https://thumbnails.roblox.com/v1/batch",{method:"POST",body:JSON.stringify(pending)});
    if(dead||turn!==seq)return;
    const retry=new Set();
    for(const item of result.data||[]){
     const id=String(item.requestId),row=owners.get(id);
     if(!row)continue;
     if(item.state==="Pending"){retry.add(id);continue}
     if(item.state==="Completed"&&safeImage(item.imageUrl)&&!failedImages.has(item.imageUrl)){row.batchFaces.push(item.imageUrl);if(row.batchFaces.length>row.faces.length)row.faces=row.batchFaces;}
    }
    pending=pending.filter(x=>retry.has(x.requestId));
    render();
   }
   }
  }
  // One card for every list, so what's added to it later shows up everywhere
  function card(s,people){
    const join=el("a",{class:"join roblarx-server-join",href:"roblox://experiences/start?placeId="+place+"&gameInstanceId="+s.id,text:"Join"});
    join.rxServer=s;const known=Number.isInteger(s.playing)&&s.maxPlayers>0;
    if(known&&s.playing>=s.maxPlayers){join.textContent="Queue";join.classList.add("rx-queue");join.title="Full right now / You're in when a spot opens"} // Roblox lets you wait in line for a full server
    const players=known?el("div",{},el("b",{text:s.playing+" / "+s.maxPlayers+" Players"}),el("div",{class:"meter"},el("div",{style:"width:"+Math.min(100,s.playing/s.maxPlayers*100)+"%"}))):null;
    const metrics=el("div",{class:"metrics"},details(s).map(([k,v])=>el("span",{class:"rx-metric"},el("small",{text:k}),v)),identity(s));
    return el("article",{},people||faces(s),players,metrics,join,idLine(s.id));
  }
  function render(){
   const a=Array.from(rows.values());
   fitFaces.disconnect();
   const frag=document.createDocumentFragment();
   for(const s of a)frag.append(card(s));
   grid.replaceChildren(frag);
   reconcile();
   if(a.length)status.textContent="";
  }
  function restore(){original?.classList.remove("rxsv-native");original=null;cards.hidden=subOpen}
  // Roblox gives a bookmark with every hundred servers: where the next hundred starts. It's the same one every time and for every order,
  // so they're kept on this PC: a page you've been to in a game opens with one look, however far it is. LOOK = pages in one look
  const LOOK=10,got=new Set(),marks=new Map([[0,""]]);let ended=0,lastCount=0;
  const marksReady=R.store.get("serverMarks").then(all=>{for(const [k,v] of Object.entries(all?.[place]?.m||{}))if(/^[1-9]\d{0,3}$/.test(k)&&typeof v==="string"&&v&&!marks.has(+k))marks.set(+k,v);
   for(const o of ["Asc","Desc"]){const e=all?.[place]?.e?.[o];if(!ends[o]&&e?.at<=Date.now()&&Array.isArray(e.rows))ends[o]=e}}).catch(()=>{});
  let marksTimer=0;const keepMarks=()=>{if(!marksTimer)marksTimer=setTimeout(async()=>{marksTimer=0;const all=(await R.store.get("serverMarks").catch(()=>null))||{};all[place]={at:Date.now(),m:Object.fromEntries([...marks].filter(([k])=>k>0&&k<=300)),e:ends}; // and both ends of the list, for the count: opening the page again within 10 minutes leaves that look for you
   R.store.set("serverMarks",Object.fromEntries(Object.entries(all).sort((a,b)=>b[1].at-a[1].at).slice(0,20))).catch(()=>{})},400)};
  const pages=[],size=10,keys=["players","open","ping","recommended"];
  // Roblox lists 100 servers at a time and allows 3 lookups a minute. So the total comes from both ends of the list (the fullest and the
  // emptiest hundred) and how many are playing: exact when the two ends meet, else worked out (L.serverTotal)
  let players=0,playersAt=0,universe=0,gen=0;const ends={};
  const countPlayers=async()=>{
   if(Date.now()-playersAt<60000)return;
   universe=universe||(await R.request("https://apis.roblox.com/universes/v1/places/"+place+"/universe",{},true))?.universeId;
   const g=universe&&(await R.request("https://games.roblox.com/v1/games?universeIds="+universe,{},true))?.data?.[0];
   if(g&&String(g.rootPlaceId)===String(place)){players=positive(g.playing)||0;playersAt=Date.now()}
  };
  const orderNow=()=>keys[sort.selectedIndex]==="players"?"Desc":"Asc",other=o=>o==="Desc"?"Asc":"Desc",endOf=(o,ms)=>ends[o]&&Date.now()-ends[o].at<ms?ends[o].rows:null;
  const keepEnd=(o,rows)=>{ends[o]={at:Date.now(),rows:rows.filter(r=>r.maxPlayers>0&&Number.isInteger(r.playing)).map(r=>({id:r.id,playing:r.playing}))};keepMarks()};
  const otherEnd=async(o,mine=gen)=>{if(!endOf(o,6e5))keepEnd(o,(await listed(o,"",tries=>tries<8&&!dead&&mine===gen&&!document.hidden)).data)};
  const total=()=>{
   let n=0;while(got.has(n))n++;const whole=n===got.size,near=(whole?pages:pages.slice(0,n*LOOK)).flat(),o=other(orderNow()); // near = everything from the top without a gap
   return L.serverTotal(near,endOf(o,6e5)||[],players,{done:!!ended,count:whole?near.length:lastCount,fresh:!!endOf(o,6e4),least:whole?0:pages.length*size});
  };
  // While it looks for a far page: which one, and about how long when that takes a while
  let trip=null;const saySearch=held=>{if(!trip)return;const {target,away}=trip,left=L.lookWait(away,Date.now(),held),text="Finding page "+(target+1).toLocaleString("en-US")+"…"+(left?" about "+left+" left":"")+(away>3?" / Only the first time":"");if(status.textContent!==text)status.textContent=text};
  // One lookup of the public list. Asked too often: waits and tries again for as long as `more(tries)` says so
  async function listed(order,token,more){
   for(let tries=0;;tries++){
    try{return await R.liveLookup("https://games.roblox.com/v1/games/"+place+"/servers/Public?limit=100&sortOrder="+order+"&excludeFullGames=false"+(token?"&cursor="+encodeURIComponent(token):""))}
    catch(e){
     if(!e?.again||!more(tries))throw e;
     // Roblox allows 3 looks a minute and starts counting again on the full minute: one short try, then right when that minute starts
     const left=60400-Date.now()%60000,pause=Math.max(e.again,tries%2?left:Math.min(left,5000));
     for(const until=Date.now()+pause;Date.now()<until;){if(tries&&until-Date.now()>500)saySearch(true);await new Promise(r=>setTimeout(r,250));if(!more(tries))throw e}
    }
   }
  }
  let page=0,fetchingFaces=false,deadline,sortKey="serverSort:guest",cancelled=false;
  const ready=(async()=>{
   const me=await R.api.me().catch(()=>null);
   if(me?.id)sortKey="serverSort:"+me.id;
   const saved=await R.store.get(sortKey);
   if(keys.includes(saved))sort.selectedIndex=keys.indexOf(saved);
  })().catch(()=>{});
  function choose(){
   R.store.set(sortKey,keys[sort.selectedIndex]).catch(()=>{});
   refreshAt=0;load(false);
  }
  function mask(on){
   document.documentElement.classList.toggle("rxsv-loading",on);
   clearTimeout(deadline);
   if(on)deadline=setTimeout(()=>{mask(false);if((busy||fetchingFaces)&&!rows.size)restore()},12000);
  }
  const countText=all=>({text:"Page "+(page+1)+" of "+all.text,title:all.exact?"All servers counted":all.exact===false?"About this many, going by how many people are playing right now":"Roblox has more servers than this"});
  // The count got better: only its words change, so a page number you're typing and the buttons stay as they are
  const recount=()=>{const s=more.querySelector("small");if(s)Object.assign(s,(({text,title})=>({textContent:text,title}))(countText(total())));if(ended){const last=ended;for(const b of more.querySelectorAll("button"))if(+b.textContent>last)b.disabled=true}};
  function pagination(){
   const have=pages.length,all=total(),first=Math.max(0,Math.min(page-2,(ended||Math.max(have,all.pages))-5));
   const control=(title,target,disabled=false)=>{
    const b=btn(title,()=>go(target));b.disabled=disabled||busy;
    if(target===page)b.setAttribute("aria-current","page");
    return b;
   };
   const nums=[];
   for(let i=first;i<first+5;i++)nums.push(control(String(i+1),i,!!ended&&i>=ended)); // always five: the ones this game doesn't have are dimmed
   const jump=el("input",{type:"text",inputmode:"numeric",placeholder:"Page","aria-label":"Go to server page",maxlength:6});
   const submit=()=>{
    const n=Number(jump.value);
    const now=total(),last=ended||(now.exact===false?Math.ceil(now.pages*1.25):Infinity),over=n>last;
    if(!/^\d+$/.test(jump.value)||!Number.isSafeInteger(n)||n<1||over){
     jump.setCustomValidity(over&&n>=1?"This game has "+(ended?"":"about ")+now.pages.toLocaleString("en-US")+(now.pages===1?" page.":" pages."):"Choose a valid page number.");jump.reportValidity();return;
    }
    go(n-1);
   };
   jump.oninput=()=>jump.setCustomValidity("");
   jump.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();submit()}};
   jump.disabled=busy;
   const apply=btn(busy?"Cancel":"Go",()=>{if(busy)cancelled=true;else submit()});
   const count=el("small",{role:"status",...countText(all)});
   more.replaceChildren(control("‹ Previous",page-1,!page),...nums,jump,apply,control("Next ›",page+1,!!ended&&page+1>=ended),count);
   more.hidden=!have;
  }
  const closest=n=>{while(n>0&&!pages[n])n--;return n};
  function go(target){
   if(busy||target===page||target<0||ended&&target>=ended)return;
   if(!got.has(Math.floor(target/LOOK))){load(true,target);return}
   if(!pages[target]&&target>page){go((Math.floor(target/LOOK)+1)*LOOK);return} // a shorter hundred: on to the next one
   target=closest(target);if(target===page)return;
   display(target,++seq,true);
  }
  function display(index,turn,scroll){
   page=index;rows.clear();
   const data=pages[page]||[],missing=[];
   for(const r of data){
    const row=r.row;
    metadata(row);rows.set(row.id,row);
    if(!row.faces?.length)missing.push(r);
   }
   fetchingFaces=missing.length>0;
   pagination();render();
   if(scroll)cards.scrollIntoView({block:"start"});
   if(fetchingFaces)loadFaces(missing,turn).catch(()=>{}).finally(()=>{
    if(!dead&&turn===seq){fetchingFaces=false;reconcile();mask(false)}
   });else mask(false);
  }
  // Puts one answer of Roblox's list behind what's there
  async function take(result,look,fresh=false){
   const mode=keys[sort.selectedIndex],known=new Set(fresh?[]:pages.flat().map(r=>r.id)),now=gen;
   const data=result.data.filter(r=>{
    if(!valid(r.id)||known.has(r.id)||!(r.maxPlayers>0)||!Number.isInteger(r.playing))return false;
    known.add(r.id);return true;
   });
   const ages=await history(place,data.map(r=>r.id),fresh&&!result.nextPageCursor&&data.length===result.data.length,Date.now()).catch(()=>new Map());
   if(dead||now!==gen)return null;
   if(fresh){pages.length=0;got.clear();ended=lastCount=0;rows.clear();failedImages.clear();page=0}
   if(mode==="players")data.sort((a,b)=>b.playing-a.playing);
   if(mode==="open")data.sort((a,b)=>(b.maxPlayers-b.playing)-(a.maxPlayers-a.playing));
   if(mode==="ping")data.sort((a,b)=>(a.ping??Infinity)-(b.ping??Infinity));
   for(const r of data){
    r.row={id:r.id,playing:r.playing,maxPlayers:r.maxPlayers,ping:r.ping,age:ages.get(r.id),
     apiRegion:typeof r.serverRegion==="string"?r.serverRegion.trim():"",running:positive(r.placeVersion),published:positive(r.latestPlaceVersion),game:document.querySelector("h1")?.textContent.trim()||"Roblox"};
   }
   const mark=result.nextPageCursor&&result.nextPageCursor!==marks.get(look)?result.nextPageCursor:"";
   // Servers move while you go through the list, so a few come up twice and are left out: the rest still fills all ten pages, page 60 is page 60
   if(mark&&data.length>=LOOK&&data.length<LOOK*size)for(let i=0,at=0;i<LOOK;i++){const n=Math.ceil((data.length-at)/(LOOK-i));pages[look*LOOK+i]=data.slice(at,at+n);at+=n}
   else for(let i=0;i<data.length;i+=size)pages[look*LOOK+i/size]=data.slice(i,i+size);
   got.add(look);if(mark){if(marks.get(look+1)!==mark){marks.set(look+1,mark);keepMarks()}}else if(data.length||!look){lastCount=look*LOOK*size+data.length;ended=look*LOOK+Math.ceil(data.length/size)}
   return data;
  }
  async function load(append,target=0){
   if(dead||busy||document.hidden||subOpen||!active||(!append&&Date.now()<refreshAt))return;
   const turn=++seq;
   busy=sort.disabled=refresh.disabled=true;cancelled=fetchingFaces=false;mask(true);pagination();status.textContent="Checking Servers…";
   try{
    await Promise.all([ready,marksReady]);
    const order=orderNow(),on=()=>!dead&&turn===seq&&!cancelled,crowd=countPlayers().catch(()=>{});
    if(!append)gen++;
    let fresh=!append,counting=null,want=Math.floor(target/LOOK);
    while(on()&&(fresh||!got.has(want))){
     let look=0;if(!fresh)for(const k of marks.keys())if(k<=want&&k>look&&!got.has(k))look=k; // the bookmark closest to it
     if(!fresh&&!look&&got.has(0))break;
     if(!fresh){trip={target,away:want-look+1};saySearch(false)}
     let result;try{result=await listed(order,marks.get(look),tries=>on()&&(append||tries<2))}
     catch(e){if(!look||e?.again||!/^400\b/.test(e?.message||""))throw e;for(const k of [...marks.keys()])if(k>=look&&!got.has(k-1))marks.delete(k);keepMarks();if(marks.has(look))throw e;continue} // Roblox doesn't take this bookmark anymore: from the one before it
     if(!on())return;
     if(!Array.isArray(result?.data))throw Error("missing list");
     if(fresh){keepEnd(order,result.data);if(result.nextPageCursor){counting=Promise.all([crowd,otherEnd(other(order)).catch(()=>{})]);await Promise.race([counting,new Promise(r=>setTimeout(r,1500))])}}
     const data=await take(result,look,fresh);
     if(!data||!on())return;
     if(fresh){fresh=false;if(got.has(want))break}
     if(ended&&target>=ended){target=ended-1;want=Math.floor(target/LOOK)}
     else if(!data.length&&!result.nextPageCursor){target=look*LOOK-1;want=look-1} // the game has fewer servers now than when the bookmark was made
     if(got.has(want))break;
     pagination();
    }
    if(cancelled||dead||turn!==seq)return;
    if(!pages.length){restore();status.textContent="No public servers available.";grid.replaceChildren();return}
    display(closest(Math.min(target,pages.length-1)),turn,append);
    if(!append){const mine=gen;counting?.then(()=>{if(mine===gen&&!dead&&!busy)recount()})}
   }catch{
    if(turn!==seq||dead)return;
    if(!rows.size){restore();grid.replaceChildren()}
    status.textContent="Server details unavailable. Try refreshing later.";
   }finally{if(turn===seq){trip=null;busy=sort.disabled=refresh.disabled=false;pagination();if(!fetchingFaces)mask(false);if(cancelled)status.textContent="";refreshAt=Date.now()+2000}}
  }
  const art=new Map(),pending=new Set();
  async function loadArt(){
   const ids=games.filter(g=>!g.locked).map(g=>g.id).filter(id=>!art.has(id)&&!pending.has(id));
   for(let i=0;i<ids.length&&!dead;i+=50){
    const batch=ids.slice(i,i+50);batch.forEach(id=>pending.add(id));
    try{
     const result=await R.request("https://thumbnails.roblox.com/v1/places/gameicons?placeIds="+batch.join(",")+"&size=150x150&format=Png&isCircular=false").catch(e=>{if(/429|rate limited/i.test(e.message))throw e;return {data:[]}});
     if(dead)return;
     for(const item of result.data||[])if(batch.includes(String(item.targetId))&&safeImage(item.imageUrl))art.set(String(item.targetId),item.imageUrl);
     // Numbered GameIcon images are generic Roblox tiles. Prefer the same place’s asset thumbnail.
     const missing=batch.filter(id=>!art.has(id)||/\/GameIcon\d+\//i.test(art.get(id)));
     const paint=()=>{for(const img of places.querySelectorAll("img[data-place]"))setArt(img)};
     for(const id of missing)art.delete(id);
     paint();
     if(missing.length){
      const assets=await R.request("https://thumbnails.roblox.com/v1/assets?assetIds="+missing.join(",")+"&size=420x420&format=Png&isCircular=false");
      if(dead)return;
      for(const item of assets.data||[])if(missing.includes(String(item.targetId))&&item.state==="Completed"&&safeImage(item.imageUrl)&&!/\/GameIcon\d+\//i.test(item.imageUrl))art.set(String(item.targetId),item.imageUrl);
      paint();
     }
    }finally{batch.forEach(id=>pending.delete(id))}
   }
  }
  function setArt(img){
   const src=art.get(img.dataset.place)||art.get(origin);
   if(src&&img.src!==src){img.src=src;img.hidden=false}
  }
  function renderPlaces(){
   const term=search.value.trim().toLowerCase(),mode=order.selectedIndex;
   const visible=games.filter(g=>g.name.toLowerCase().includes(term));
   visible.sort((a,b)=>mode?(mode===1?1:-1)*a.name.localeCompare(b.name):Number(b.id===origin)-Number(a.id===origin));
   places.replaceChildren(...visible.map(g=>{
    if(g.locked){
     const ns="http://www.w3.org/2000/svg",icon=document.createElementNS(ns,"svg"),path=document.createElementNS(ns,"path");
     icon.setAttribute("viewBox","0 0 24 24");icon.setAttribute("aria-hidden","true");
     path.setAttribute("d","M7.5 10V7a4.5 4.5 0 0 1 9 0v3 M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z M12 14v3");icon.append(path);
     return el("div",{class:"place rx-private-place"},el("div",{class:"tile"},icon),el("b",{text:g.name}),el("small",{text:"Details unavailable"}));
    }
    const url="https://www.roblox.com/games/"+g.id;
    const img=el("img",{alt:"","data-place":g.id,loading:"lazy",hidden:true,onerror:()=>{
     const fallback=art.get(origin);if(fallback&&img.src!==fallback)img.src=fallback;else img.hidden=true;
    }});
    setArt(img);
    return el("div",{class:"place"},el("div",{class:"tile"},el("a",{href:url,"aria-label":g.name},img),R.quickControls(g.id,g.name,origin)),
      el("a",{href:url},el("b",{text:g.name})),el("small",{text:g.id===origin?"Main Place":"Subplace"}));
   }));
   msg.textContent=!term&&!next&&games.length===1&&games[0].id===origin?"No other public places listed.":visible.length?"":games.length?"No matching places":"No public places found";
  }
  async function loadPlaces(append){
   const turn=++subSeq;msg.textContent="Loading Places…";morePlaces.hidden=true;
   try{
    const u=await R.request("https://apis.roblox.com/universes/v1/places/"+place+"/universe");
    if(dead||turn!==subSeq||!Number.isSafeInteger(u.universeId))return;
    const base="https://develop.roblox.com/v1/universes/"+u.universeId+"/places?sortOrder=Asc&limit=100";
    const [info,page]=await Promise.all([R.request("https://games.roblox.com/v1/games?universeIds="+u.universeId),R.request(base+(append?"&cursor="+encodeURIComponent(next):""))]);
    if(dead||turn!==subSeq)return;
    const root=info.data[0];origin=String(root.rootPlaceId);
    const map=new Map((append?games:[]).map(g=>[g.id,g]));
    if(/^\d+$/.test(origin))map.set(origin,{id:origin,name:root.name});
    for(const g of page.data){
     if(!g||g.universeId!=null&&String(g.universeId)!==String(u.universeId))continue;
     const id=Number.isSafeInteger(g.id)&&g.id>0?String(g.id):"";
     if(id===origin)continue;
     if(g.isPrivate===true||g.isPublic===false||g.visibility==="Private"){
      const key=id||"locked-"+map.size;
      map.set(key,{id:key,name:"Private Subplace",locked:true});
     }else if(id)map.set(id,{id,name:g.name||"Unnamed place"});
    }
    if(!page.nextPageCursor&&Number.isSafeInteger(page.totalCount)&&page.totalCount>map.size&&page.totalCount<=1000){
     while(map.size<page.totalCount){
      const key="missing-"+map.size;
      map.set(key,{id:key,name:"Unavailable Subplace",locked:true});
     }
    }
    games=[...map.values()];next=page.nextPageCursor||"";morePlaces.hidden=!next;renderPlaces();loadArt().catch(()=>{});
   }catch{if(!dead&&turn===subSeq){msg.textContent="Places unavailable.";morePlaces.hidden=!append}}
  }
  let hiddenPanel;
  function restorePanel(){hiddenPanel?.classList.remove("rxsv-covered");hiddenPanel=null}
  function toggle(open){
   if(!open)restorePanel();
   subOpen=open;tab?.setAttribute("aria-pressed",String(open));cards.hidden=open;sub.hidden=!open;
   if(open){scan();restore();seq++;mask(false);busy=sort.disabled=refresh.disabled=false;section.hidden=false;if(!games.length)loadPlaces(false);search.focus()}
   else{scan();section.hidden=!active;if(active){refreshAt=0;load(false)}}
  }
  function scan(){
   if(dead||document.hidden||!match()||match()[1]!==place)return;
   const link=document.querySelector('#tab-game-instances, a[href="#!/game-instances"], [data-testid="game-instances-tab"]')||[...document.querySelectorAll('[role=tab], .rbx-tab')].find(a=>a.textContent.trim()==="Servers");
   const panel=document.querySelector("#game-instances, #rbx-game-server-section, #public-server-list, [data-testid=game-instances]");
   if(!link&&!panel){if(section.isConnected)seq++;restorePanel();restore();section.remove();active=false;return}
   const target=link?.closest("li")||link;
   if(target&&(!tab?.isConnected||anchor!==target)){
    anchor?.parentElement?.classList.remove("rxsv-tabs");tab?.remove();anchor=target;
    target.parentElement.classList.add("rxsv-tabs");
    tab=R.theme.apply(btn("Subplaces",()=>toggle(!subOpen),"rxsv-tab"));tab.setAttribute("aria-pressed",String(subOpen));target.after(tab);
   }
   if(host&&!subOpen){
    let updated=false;
    for(const row of rows.values()){
     if(metadata(row))updated=true;
     if(!row.playing)continue;
     const urls=nativeFaces(row);
     if(urls.length>(row.faces||[]).length){row.faces=urls;updated=true}
    }
    if(updated)render();else reconcile();
   }
   const now=!!panel&&!!panel.getClientRects().length&&!panel.closest("[hidden]")&&!panel.matches('[aria-hidden=true]');
   const nextHost=panel||target?.parentElement?.parentElement;
   if(!nextHost)return;
   const changed=host!==nextHost||!section.isConnected;
   if(changed){restore();host=nextHost;seq++;busy=false;refreshAt=0}
   if(subOpen&&target?.parentElement){
    if(section.previousElementSibling!==target.parentElement)target.parentElement.after(section);
    const content=target.closest(".rbx-tabs-horizontal,.game-details-tabs")?.querySelector(".tab-content")||panel;
    if(content!==hiddenPanel){restorePanel();if(content&&!content.contains(section)&&!content.contains(target)){hiddenPanel=content;content.classList.add("rxsv-covered")}}
   }
   else{
    const pub=panel?.querySelector(PUBLIC); // the public list goes where Roblox has it: under private and friends
    if(pub){if(pub.previousElementSibling!==section)pub.before(section)}
    else if(panel&&section.parentElement!==panel)panel.prepend(section);
   }
   const reload=now&&(!active||changed);
   active=now;section.hidden=!now&&!subOpen;placeTabs(panel,now);if(now&&!subOpen)loadFriends();
   if(reload&&!subOpen)load(false)
  }
  const schedule=()=>{if(scanTimer)return;scanTimer=setTimeout(()=>{scanTimer=null;scan()},32)};
  const obs=new MutationObserver(records=>{if(records.some(r=>!section.contains(r.target)&&!friendTab.box.contains(r.target)&&!privateTab.box.contains(r.target)&&r.target!==tab))schedule()});
  const navigate=e=>{
   if(anchor?.contains(e.target)&&!e.ctrlKey&&!e.metaKey&&e.button===0){mask(true);requestAnimationFrame(()=>{if(!dead)scan()})}
   if(!subOpen)return;
   if(origin===place&&places.contains(e.target)&&e.target.closest(".rxplay-private")&&e.button===0&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey){
    e.preventDefault();
    toggle(false);
    if(!active)(anchor?.querySelector("a,button")||anchor)?.click();
    const privatePanel=document.querySelector("#rbx-private-game-server-section,#rbx-private-game-server-item-container,[data-testid=private-server-list]");
    (privatePanel||anchor)?.scrollIntoView({block:"center"});
    schedule();
   }else if(anchor?.parentElement?.contains(e.target)&&!tab.contains(e.target)){toggle(false);schedule()}
  };
  const visible=()=>{if(document.hidden){active=false;seq++;busy=false;return}refreshAt=0;if(Date.now()-friendAt>2000)friendAt=0;scan()};
  // Roblox's own live message: a friend went somewhere. A few at once = one look, and a second one for when its answer is a moment behind
  const moved=R.live.on(n=>{if(!L.isPresenceNs(n.ns)||friendSoon||document.hidden||!active)return;friendSoon=setTimeout(()=>{listSoon=true;friendsNow();friendSoon=setTimeout(()=>{friendSoon=0;friendsNow()},2500)},200)});
  obs.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:["class","hidden","aria-selected","data-server-region","data-place-version","data-latest-place-version","src","srcset","data-src","data-gameinstance-id","data-game-instance-id","data-job-id","data-server-id","data-game-id","data-gameinstanceid","data-place-id"]});
  document.addEventListener("visibilitychange",visible);document.addEventListener("click",navigate,true);
  window.addEventListener("hashchange",schedule);
  if(location.hash.includes("game-instances"))mask(true);
  friendTimer=setInterval(loadFriends,1500);
  scan();
  return ()=>{dead=true;moved();clearTimeout(friendSoon);fitCrowd.disconnect();clearInterval(friendTimer);privateTab.native?.classList.remove("rxsv-shut","rxsv-owned");theirFriends?.classList.remove("rxsv-native");document.querySelectorAll(FRIENDS).forEach(n=>n.classList.remove("rxsv-native"));friendTab.box.remove();privateTab.box.remove();fitFaces.disconnect();mask(false);clearTimeout(scanTimer);obs.disconnect();restorePanel();restore();section.remove();tab?.parentElement?.classList.remove("rxsv-tabs");tab?.remove();document.removeEventListener("visibilitychange",visible);document.removeEventListener("click",navigate,true);window.removeEventListener("hashchange",schedule)};
 }
 R.feature({id:"servers",matches:()=>!!match(),start});
})();
