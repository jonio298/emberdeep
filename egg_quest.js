/* Emberdeep first story quest: rescue the orphaned eagle eggs (never "return" them
   to the ancient tree). Sister Alder warms two in Hollowpine; the hero raises a third.
*/
(function(root){
'use strict';
var CC=root.CC=root.CC||{},Q=CC.EggQuest={},TAU=Math.PI*2;
var HATCH_LEVEL=10,stage='unstarted',hatched=false,hatching=false,clock=0;
var messages={
 unstarted:'Sister Alder cares for the birds on the balcony by the Magic Shop. Speak with her.',
 climbing:'Climb the Ancient Tree in the Giant Forest. Clear all five boughs.',
 gathered:'Three orphaned eagle eggs are safe in your sack. Return to Sister Alder.',
 nest:'Two eggs are warming in the nest by Sister Alder\'s balcony. Accept one to keep warm in your sack.',
 complete:'Keep the eagle egg warm in your sack. It hatches when you reach level 10.'
};
function notice(s,col){
 var p=CC.state&&CC.state.player;
 if(p&&CC.fx&&CC.fx.text)CC.fx.text(p.x,p.y-25,s,col||'#dfd79f',12);
}
function save(){if(CC.SaveGame&&CC.SaveGame.save)CC.SaveGame.save();}
Q.reset=function(){stage='unstarted';hatched=false;hatching=false;clock=0;if(CC.Eagle&&CC.Eagle.reset)CC.Eagle.reset();if(CC.RockPass&&CC.RockPass.reset)CC.RockPass.reset();if(CC.HauntedPond)CC.HauntedPond.setDone(false);if(CC.AbandonedVillage)CC.AbandonedVillage.reset();};
Q.restore=function(o){
 o=o||{};var choices=['unstarted','climbing','gathered','nest','complete'];
 stage=choices.indexOf(o.stage)>=0?o.stage:'unstarted';
 hatching=false;hatched=stage==='complete'&&!!o.hatched;
 if(CC.Eagle&&CC.Eagle.setName)CC.Eagle.setName(hatched&&o.name?o.name:'');
 if(CC.HauntedPond)CC.HauntedPond.setDone(!!o.pond);
 if(CC.AbandonedVillage)CC.AbandonedVillage.setHook(!!o.vil);
 if(CC.Emberdeep&&CC.Emberdeep.reset)CC.Emberdeep.reset();if(CC.RockPass){CC.RockPass.reset();CC.RockPass.setOpen(!!o.rock);if(CC.RockPass.restoreZ)CC.RockPass.restoreZ(o.pass);} // the rockslide quest rides along in the quest save
};
Q.serialize=function(){return {stage:stage,hatched:hatched,name:CC.Eagle&&CC.Eagle.name?CC.Eagle.name():'',rock:CC.RockPass&&CC.RockPass.isOpen()?1:0,pass:CC.RockPass&&CC.RockPass.serializeZ?CC.RockPass.serializeZ():null,pond:CC.HauntedPond&&CC.HauntedPond.isDone()?1:0,vil:CC.AbandonedVillage&&CC.AbandonedVillage.hook?1:0};};
Q.status=function(){return {stage:stage,hatchLevel:HATCH_LEVEL,
 eggCount:stage==='gathered'?3:stage==='nest'?1:stage==='complete'&&!hatched?1:0,
 hatched:hatched,hatching:hatching,complete:stage==='complete',name:CC.Eagle&&CC.Eagle.name?CC.Eagle.name():''};};
Q.stage=function(){return stage;};
Q.accept=function(){
 if(stage!=='unstarted')return false;
 stage='climbing';notice('QUEST ACCEPTED: THE UNHATCHED');if(CC.Audio)CC.Audio.event('newquest');save();return true;
};
Q.hasGathered=function(){return stage==='gathered'||stage==='nest'||stage==='complete';};
Q.gather=function(){
 if(stage!=='climbing')return false;
 stage='gathered';
 notice('3 ORPHANED EAGLE EGGS GATHERED','#e3d4a1');
 if(CC.Multiplayer&&CC.Multiplayer.questEvent)CC.Multiplayer.questEvent({e:'gather',tf:(CC.state&&CC.state.treeFloor)||5}); // the party shares the quest
 if(CC.fx&&CC.fx.burst){var p=CC.state.player;CC.fx.burst(p.x,p.y,'#efd9a1',22,100);}
 save();return true;
};
Q.deliver=function(){
 if(stage!=='gathered')return false;
 stage='nest';notice('2 EGGS SAFE IN THE TOWN NEST','#f7c881');save();return true;
};
Q.keepEgg=function(){
 if(stage!=='nest')return false;
 stage='complete';hatched=false;hatching=false;
 notice('A WARM EAGLE EGG JOINS YOUR SACK','#cbefb1');save();return true;
};
// Co-op: everyone does the leader's quest. The leader's stage reaches the party, and when the eggs are gathered
// the partner who is on that same bough completes it too.
Q.coopSync=function(d){
 if(!d)return;
 if(d.s==='climbing'&&stage==='unstarted'){stage='climbing';notice('PARTY QUEST: THE UNHATCHED','#cfe8a8');if(CC.Audio)CC.Audio.event('newquest');}
 if(d.e==='gather'){
  var s=CC.state;
  if(s&&s.area==='tree-ascent'&&(s.treeFloor||1)===d.tf){
   if(stage==='unstarted')stage='climbing';
   Q.gather();
  }
 }
};
Q.tunnelUnlocked=function(){return stage==='complete';};
Q.onMovement=function(){}; // hatching no longer depends on walking
// The egg hatches when the hero reaches level 10: a short scene in which the player names the eagle.
Q.update=function(dt){
 clock+=dt;
 var p=CC.state&&CC.state.player,mode=CC.state&&CC.state.mode;
 if(stage==='complete'&&!hatched&&!hatching&&p&&p.level>=HATCH_LEVEL&&(mode==='town'||mode==='dungeon')){
   if(CC.Eagle&&CC.Eagle.beginHatch){
     hatching=true;
     CC.Eagle.beginHatch(function(name){
       hatching=false;hatched=true;
       notice(String(name||'Your eagle').toUpperCase()+' JOINS YOU!','#b6eac0');
       if(CC.fx&&CC.fx.burst&&p)CC.fx.burst(p.x,p.y,'#f3daa7',40,95);
       save();
     });
   }else{hatched=true;save();}
 }
 if(CC.Eagle&&CC.Eagle.update)CC.Eagle.update(dt);
};
Q.drawTownNest=function(c,cam){
 // a woven eagle's nest in the fork of the tree beside Sister Alder's balcony: a deep twig bowl lined with down, two speckled eggs once they are home
 var np=CC.Town&&CC.Town.nestPos||{x:899,y:603},x=np.x-cam.x,y=np.y-cam.y,j,a,k;
 if(x<-60||y<-60||x>cam.w+60||y>cam.h+60)return;
 var TW=['#6b4529','#8a5c35','#a5774a','#5a3a22','#9a6a3e'],eggs=stage==='nest'||stage==='complete';
 function rnd(n){var v=Math.sin(n*127.1+31.7)*43758.5453;return v-Math.floor(v);}
 function twig(seed){c.strokeStyle=TW[Math.floor(rnd(seed)*TW.length)];c.lineWidth=1.3+rnd(seed+3)*1.1;}
 function rim(a0,a1,seed){ // the thick ring of twigs at the top of the bowl
   for(j=0;j<14;j++){a=a0+(a1-a0)*(j+rnd(seed+j)*.6)/14;twig(seed+j*5);c.beginPath();c.ellipse(0,-1+(rnd(seed+j+9)-.5)*1.4,16+rnd(seed+j+2)*2,5.6+rnd(seed+j+4)*1.4,0,a,a+.42);c.stroke();}
 }
 c.save();c.translate(Math.round(x),Math.round(y));c.lineCap='round';
 c.fillStyle='rgba(8,5,3,.45)';c.beginPath();c.ellipse(1,10,15,3.5,0,0,TAU);c.fill(); // its shadow on the branch
 c.fillStyle='#3f2a1a';c.beginPath();c.moveTo(-17.5,-1);c.bezierCurveTo(-17,8,-8,11.5,0,11.5);c.bezierCurveTo(8,11.5,17,8,17.5,-1);c.closePath();c.fill(); // the bowl's wall
 for(k=0;k<4;k++){ // woven bands around the wall, narrowing toward the bottom
   var by=1.6+k*2.5,bw=16.5-k*2.4;
   for(j=0;j<7;j++){a=Math.PI*(.06+.88*(j+rnd(k*20+j)*.5)/7);twig(k*30+j);c.beginPath();c.ellipse(0,by-3,bw,3.2+k*.2,0,a,a+.5);c.stroke();}
 }
 c.fillStyle='#4b3220';c.beginPath();c.ellipse(0,-1,17,6.2,0,0,TAU);c.fill(); // the top of the bowl
 rim(Math.PI,TAU,1); // back half of the rim, behind the eggs
 var hg=c.createRadialGradient(0,-.5,1,0,-1,13);hg.addColorStop(0,'#24160c');hg.addColorStop(1,'#3a2616');
 c.fillStyle=hg;c.beginPath();c.ellipse(0,-1,12.5,4,0,0,TAU);c.fill(); // the hollow
 c.fillStyle='rgba(224,210,182,.6)'; // soft down lining
 [[-9,-2.6,2.8,1.4],[-3.5,-3.6,3.2,1.3],[3.5,-3.6,3,1.3],[9,-2.4,2.6,1.3]].forEach(function(f){c.beginPath();c.ellipse(f[0],f[1],f[2],f[3],0,0,TAU);c.fill();});
 if(eggs)for(k=0;k<2;k++){
   var ex=k?5:-4.5,ey=-3+Math.sin(clock*1.6+k*1.7)*.3,rot=k?.28:-.22,eg=c.createRadialGradient(ex-1.4,ey-2.2,.5,ex,ey,6.5);
   eg.addColorStop(0,'#fffaf0');eg.addColorStop(.55,'#efe0c2');eg.addColorStop(1,'#bfa47c');
   c.fillStyle=eg;c.beginPath();c.ellipse(ex,ey,4,5.3,rot,0,TAU);c.fill();
   c.fillStyle='rgba(140,104,70,.4)';for(j=0;j<5;j++)c.fillRect(Math.round(ex-2.5+rnd(k*9+j)*5),Math.round(ey-.5+rnd(k*9+j+4)*3.5),1,1); // faint speckles, low on the shell
   c.fillStyle='rgba(255,255,255,.8)';c.fillRect(Math.round(ex-2),Math.round(ey-3.4),1,2);
 }
 rim(0,Math.PI,60); // front half of the rim, over the eggs
 c.strokeStyle='rgba(255,214,150,.35)';c.lineWidth=1;c.beginPath();c.ellipse(0,-1.5,16.5,6,0,Math.PI*1.1,Math.PI*1.6);c.stroke(); // lantern light catching the rim
 c.lineWidth=1.2;c.strokeStyle='#5a3a22'; // a few stray twigs
 c.beginPath();c.moveTo(-16,1);c.lineTo(-21,-1.5);c.moveTo(15.5,2.5);c.lineTo(20,1);c.moveTo(-6,10.5);c.lineTo(-9,13);c.stroke();
 c.save();c.translate(-14,-4.5);c.rotate(-.7); // a downy feather caught on the rim
 c.fillStyle='#e6dcc8';c.beginPath();c.ellipse(0,0,1.5,3.6,0,0,TAU);c.fill();c.strokeStyle='#a89878';c.lineWidth=.6;c.beginPath();c.moveTo(0,-3.6);c.lineTo(0,4.5);c.stroke();
 c.restore();
 c.restore();
};
Q.drawCompanion=function(c,cam){
 if(stage!=='complete')return;
 if(CC.Eagle&&CC.Eagle.draw){CC.Eagle.draw(c,cam);return;}
 var p=CC.state&&CC.state.player;if(!p)return;
 if(!hatched)return; // before hatching: egg is safely inside pack, not on the ground
 var x=p.x-cam.x-23+Math.sin(clock*1.8)*4,
     y=p.y-cam.y-15+Math.cos(clock*3)*2;
 c.save();c.translate(x,y);
 c.shadowColor='#f1daa0';c.shadowBlur=6;
 c.fillStyle='#c7a77b';c.beginPath();c.ellipse(0,0,8,6,0,0,TAU);c.fill();
 c.fillStyle='#e2c79e';c.beginPath();c.arc(6,-4,5,0,TAU);c.fill();
 c.shadowBlur=0;
 var flap=Math.sin(clock*16)*.6;
 c.fillStyle='#9a714e';c.beginPath();c.moveTo(-4,-2);
 c.lineTo(-12,-10+flap*6);c.lineTo(-3,2);c.closePath();c.fill();
 c.fillStyle='#e5c189';c.beginPath();c.moveTo(9,-4);c.lineTo(15,-2);
 c.lineTo(9,0);c.fill();
 c.fillStyle='#282324';c.beginPath();c.arc(7,-6,1.2,0,TAU);c.fill();
 c.restore();
};
Q.drawHud=function(c,w,h){
 if(stage==='unstarted')return;
 // A compact breadcrumb below the minimap. The detailed objective, steps
 // and story live in QUEST; never print a wide double-line panel over Save.
 var x=9,y=155,width=Math.min(150,w*.39);
 c.save();
 c.fillStyle='rgba(16,12,19,.76)';
 c.fillRect(x,y,width,25);
 c.strokeStyle='rgba(151,122,81,.77)';c.lineWidth=1;
 c.strokeRect(x+.5,y+.5,width-1,24);
 c.fillStyle='#e6cc9c';c.font='bold 10px Georgia';
 c.textAlign='left';c.fillText('THE UNHATCHED',x+8,y+11);
 var desc=stage==='climbing'?'CLIMB THE TREE':
   stage==='gathered'?'EGGS GATHERED':
   stage==='nest'?'SEE SISTER ALDER':
   hatched?'EAGLET HATCHED':stepCount+'/'+HATCH_STEPS+' STEPS';
 c.font='9px Georgia';c.fillStyle='#bfc9ad';c.fillText(desc,x+8,y+21);
 c.restore();
};
Q.drawJournal=function(c,x,y,w,h){
 c.save();c.textAlign='left';
 c.fillStyle='#e9c88b';c.font='bold 19px Georgia';
 c.fillText('THE UNHATCHED',x+8,y+32);
 c.strokeStyle='#79603f';c.beginPath();c.moveTo(x+8,y+46);c.lineTo(x+w-8,y+46);c.stroke();
 c.fillStyle='#d8cdb8';c.font='13px Georgia';
 var lines=[
 'A mother eagle died defending her',
 'eggs high in the Ancient Tree.',
 '',
 'Speak to Sister Alder on the balcony by the Magic Shop.',
 'Climb five floors of the living tree.',
 'Gather three abandoned eagle eggs.',
 'Bring them to the warm town nest.',
 'Keep one egg in your sack to hatch.'
 ];
 for(var i=0;i<lines.length;i++)c.fillText(lines[i],x+9,y+76+i*24);
 var stateMsg=messages[stage];
 if(hatched)stateMsg=(CC.Eagle&&CC.Eagle.name&&CC.Eagle.name()?CC.Eagle.name():'Your eagle')+' hatched and fights at your side!';
 var pieces=String(stateMsg).split(' '),lineText='',rows=[];
 c.font='bold 12px Georgia';
 for(i=0;i<pieces.length;i++){
   var next=lineText?lineText+' '+pieces[i]:pieces[i];
   if(c.measureText(next).width>w-26&&lineText){rows.push(lineText);lineText=pieces[i];}
   else lineText=next;
 }
 if(lineText)rows.push(lineText);
 var yy=Math.max(y+306,y+h-85);
 c.fillStyle='#b8d8a8';
 for(i=0;i<rows.length;i++)c.fillText(rows[i],x+9,yy+i*18);
 c.restore();
};
Q.dialog=function(d){
 if(stage==='unstarted'){
   d.text='There are three eagle eggs in an abandoned nest atop the Ancient Tree. Their mother was killed defending them. The creatures above are cursed, but the eggs are untouched. Would you climb five floors and gather them before they grow cold?';
   d.actions.push({label:'Accept — gather the orphaned eggs',run:function(){
     Q.accept();d.text='Thank you. Follow the Giant Forest path to the Ancient Tree, then climb through five guarded boughs. Bring all three eggs to my nest here in the tree.';d.actions=[];
   }});
 }else if(stage==='climbing'){
   d.text='The nest is at the crown of the Ancient Tree. Clear the monsters on each floor, climb the ladders, and gather all three eggs. Please hurry.';
 }else if(stage==='gathered'){
   d.text='You found them! Come, the woven nest is right here in the tree. I can keep two warm and fed if you will carry the third.';
   d.actions.push({label:'Place the three eggs in Alder’s care',run:function(){
     Q.deliver();d.text='Two eggs are safe in their warm nest. The third is still yours to carry, if you accept it.';d.actions=[{label:'Keep one warm in your sack',run:function(){
       Q.keepEgg();d.text='Keep it near your heart. When you have grown strong enough, at level ten, it will hatch.';d.actions=[];
     }}];
   }});
 }else if(stage==='nest'){
   d.text='Two eggs are safe here. Would you keep the third warm in your sack? When it hatches, it may follow you.';
   d.actions.push({label:'Take one warm eagle egg',run:function(){
     Q.keepEgg();d.text='There. Keep it safe. It will hatch when you reach level ten. The hollow-tree tunnel is yours to explore now.';d.actions=[];
   }});
 }else{
   d.text=hatched?
     'It hatched! See how it follows you. The two here are growing stronger every day. Thank you for saving their family.':
     'The two eggs in my nest are safe. Your egg will hatch when you reach level '+HATCH_LEVEL+'. Keep it warm as you travel.';
 }
 return d;
};
})(window);