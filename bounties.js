(function(root){
'use strict';
var CC=root.CC=root.CC||{}, B=CC.Bounties={}, active=null, claimed={};
var DATA=[
 {id:'bat-hunt',title:'Quiet the Caves',text:'Thin the bat swarms near the old road.',targets:['bat'],count:6,gold:35,xp:20},
 {id:'slime-cleanup',title:'Green Slime',text:'Clear the ooze from the lower tunnels.',targets:['slime'],count:5,gold:45,xp:28},
 {id:'bone-patrol',title:'Bones on the Road',text:'Put the restless bone warriors to rest.',targets:['skeleton'],count:4,gold:65,xp:40,level:2},
 {id:'spider-nest',title:'Webbed Passage',text:'Break the cave spider nest.',targets:['spider'],count:5,gold:70,xp:45,level:2},
 {id:'ghoul-watch',title:'Night Watch',text:'Stop the ghouls gathering beyond town.',targets:['ghoul'],count:3,gold:95,xp:60,level:3},
 {id:'demon-slayer',title:'Cinder Threat',text:'Defeat the demons crossing from the Cinderwake.',targets:['demon'],count:2,gold:150,xp:100,level:6}
];
function find(id){return DATA.find(function(b){return b.id===id;})||null;}
function copy(o){return JSON.parse(JSON.stringify(o));}
// Bounties are repeatable: claiming clears the active job, and any bounty may be accepted again.
function cleanProgress(o){
 if(!o||typeof o!=='object')return null;
 var d=find(o.id);if(!d)return null;
 return {id:d.id,kills:Math.max(0,Math.min(d.count,Math.floor(Number(o.kills)||0))),complete:!!o.complete};
}
B.list=function(){return DATA.map(function(d){var o=copy(d);o.target=o.targets.length===1?o.targets[0]:o.targets.slice();o.progress=active&&active.id===d.id?active.kills:0;o.active=!!(active&&active.id===d.id);o.complete=!!(active&&active.id===d.id&&active.complete);o.claimed=false;return o;});};
B.accept=function(id){
 var d=find(id);if(!d||active)return false;
 var p=CC.state&&CC.state.player;if(d.level&&(!p||(+p.level||1)<d.level))return false;
 active={id:d.id,kills:0,complete:false};return true;
};
B.abandon=function(id){if(!active||active.id!==id)return false;active=null;return true;};
B.claim=function(id){
 var d=find(id);if(!d||!active||active.id!==id||!active.complete)return {ok:false,reason:'not-ready'};
 var s=CC.state,p=s&&s.player;if(!s)return {ok:false,reason:'no-player'};
 s.gold=(+s.gold||0)+d.gold;
 if(p){if(CC.Classes&&typeof CC.Classes.gainXp==='function')CC.Classes.gainXp(d.xp,p);else p.xp=(+p.xp||0)+d.xp;}
 claimed[id]=true;active=null;
 if(CC.SaveGame&&CC.SaveGame.save)CC.SaveGame.save();
 return {ok:true,id:id,gold:d.gold,xp:d.xp};
};
B.onKill=function(enemyType){if(!active)return false;var d=find(active.id);if(!d||d.targets.indexOf(enemyType)<0||active.complete)return false;active.kills=Math.min(d.count,active.kills+1);active.complete=active.kills>=d.count;return active.complete;};
B.state=function(){return {active:active?copy(active):null,claimed:Object.keys(claimed).filter(function(k){return claimed[k];})};};
B.serialize=function(){return B.state();};
B.restore=function(o){o=o&&typeof o==='object'?o:{};var next=cleanProgress(o.active);active=next;claimed={};(Array.isArray(o.claimed)?o.claimed:[]).forEach(function(id){if(find(id))claimed[id]=true;});return B.state();};
B.reset=function(){active=null;claimed={};};
})(typeof window!=='undefined'?window:globalThis);
