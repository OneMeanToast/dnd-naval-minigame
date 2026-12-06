import {Campaign,Formation,GameState,Preparation,Weapon} from './types';
export const DEFAULT_CAMPAIGN:Campaign={crucibleStatus:'operational',collectiveStatus:'captive',aerenyaStatus:'unavailable',khedrisilPosture:'prepared',narrativeNotes:'Neutral demonstration preset. Replace with actual campaign outcomes.',allowContradictoryStates:false};
export const PREPARATIONS:Record<Preparation,{label:string;effect:string}>={intelligence:{label:'Intelligence preparation',effect:'Reveal all assets and enemy intent for round 1; reveal storms for deployment.'},reinforcement:{label:'Fleet reinforcement',effect:'Every Kryn formation gains +20 maximum and current hull.'},arcane_sabotage:{label:'Arcane sabotage',effect:'The first coastal battery is disabled for rounds 1–3.'},covert_infiltration:{label:'Covert infiltration',effect:'Expand deployment by two columns; operations gain +3 hex trigger range.'},aeorian_exploitation:{label:'Aeorian exploitation',effect:'Saved minds with a liberated Crucible: 2 extra disruption charges on each Kryn ship. Otherwise Ruhl grants 1 charge per ship.'}};
export const PROVENANCE='Playable tactical abstraction of the Shattered Teeth. Island placement, fleet counts, and ship specifications are provisional game-design assumptions pending canonical map/ORBAT integration.';
export function formation(id:string,faction:'kryn'|'concordance',archetype:string,q:number,r:number):Formation{
 const transport=archetype==='transport',battery=archetype==='battery',interceptor=['interceptor','hunter'].includes(archetype),ward=archetype==='ward';
 const hull=transport?300:battery?95:interceptor?65:ward?75:120,shields=transport?100:battery?20:ward?55:interceptor?15:40;
 const weapons:Weapon[]=(battery?['all']:['port','starboard','bow']).map(arc=>({id:arc,label:arc==='all'?'Coastal lance':arc==='bow'?'Bow chasers':`${arc} broadside`,arc:arc as Weapon['arc'],minRange:1,maxRange:battery?6:arc==='bow'?4:5,accuracy:5,dice:2,sides:10,bonus:arc==='bow'?7:15,cooldown:0}));
 const labels:Record<string,string>={line:'Line squadron',interceptor:'Interceptor',ward:'Ward frigate',transport:'Assault transport',hunter:'Hunter',interdictor:'Interdiction vessel',command:'Command vessel',battery:'Coastal battery'};
 return {id,name:`${faction==='kryn'?'Kryn':'Concordance'} ${labels[archetype]} ${id.split('-').at(-1)}`,faction,archetype,position:{q,r},facing:faction==='kryn'?0:3,hull,maxHull:hull,shields,maxShields:shields,morale:80,speed:battery?0:transport?1:interceptor?4:ward?3:3,defense:transport?16:interceptor?14:12,ap:0,activatedThisRound:false,weapons,statusEffects:[],abilityCharges:{repair:2,brace:99,ward_screen:ward?3:0,disruption_pulse:archetype==='interdictor'?3:0,storm_veil:interceptor?2:0,aether_lance:archetype==='command'||archetype==='line'?2:0,emergency_translation:transport?1:0},cooldowns:{},fired:[],isAssaultCapable:transport,static:battery,model:battery?'battery':faction==='kryn'?'sail':'angular'};
}
export function createGame(scenarioId:'tutorial'|'shattered'='tutorial',seed=1327):GameState{
 const small=scenarioId==='tutorial',width=small?10:24,height=small?10:18;
 const terrain:GameState['terrain']=[];
 const islands=small?[[4,2],[5,7]]:[[7,3],[10,12],[15,6],[18,14]];
 for(let q=0;q<width;q++)for(let r=0;r<height;r++){
 let t:GameState['terrain'][number]['terrain']='open_sea';
 if(islands.some(([x,y])=>Math.abs(q-x)+Math.abs(r-y)<(small?1:2)))t='volcanic_island';
 else if(!small&&q===12&&r>13)t='reef';
 else if(q===Math.floor(width/2)&&r===Math.floor(height/2))t='arcane_storm';
 else if(q===Math.floor(width/2)-1&&r<2)t='rough_sea';
 else if(q===Math.floor(width/2)&&r===3)t='narrow_channel';
 if(q===width-1&&r>=Math.floor(height/2)-1&&r<=Math.floor(height/2)+1)t='astrolabe_perimeter';
 terrain.push({hex:{q,r},terrain:t});}
 const formations:Formation[]=small?[formation('k-1','kryn','line',1,3),formation('k-2','kryn','ward',1,5),formation('k-3','kryn','transport',0,4),formation('c-1','concordance','line',6,3),formation('c-2','concordance','hunter',7,6),formation('c-3','concordance','command',8,4),formation('c-4','concordance','battery',6,1)]:[
 ...['line','line','interceptor','ward','ward','transport','interceptor'].map((a,i)=>formation(`k-${i+1}`,'kryn',a,1+(i%2),2+i*2)),
 ...['line','line','hunter','interdictor','command','hunter','line','battery','battery'].map((a,i)=>formation(`c-${i+1}`,'concordance',a,i>6?19:15+i%4,i>6?2+(i-7)*12:2+i*2))];
 if(!small)formations.filter(f=>f.isAssaultCapable).forEach(f=>{f.speed=2;f.hull=240;f.maxHull=240;f.shields=80;f.maxShields=80;});
 formations.filter(f=>f.static).forEach(f=>{const tile=terrain.find(t=>t.hex.q===f.position.q&&t.hex.r===f.position.r);if(tile)tile.terrain='coastal_battery';});
 return {schemaVersion:1,gameId:`${scenarioId}-${seed>>>0}`,scenarioId,seed:seed>>>0,rngState:seed>>>0||1,phase:'campaign_setup',round:1,activeFormationId:null,campaign:{...DEFAULT_CAMPAIGN},preparations:[],formations,terrain,deploymentZones:terrain.filter(t=>t.hex.q<=2&&['open_sea','rough_sea'].includes(t.terrain)).map(t=>t.hex),width,height,objectives:[{id:'corridor',label:'Hold an open insertion corridor for 2 round ends',complete:false,progress:0,required:2},{id:'escort',label:'Deliver the assault transport to a gold approach hex',complete:false,progress:0,required:1},{id:'battery',label:'Neutralize a coastal battery',complete:false,progress:0,required:1},{id:'command',label:'Neutralize the Concordance command vessel',complete:false,progress:0,required:1}],eventLog:[],commands:[],pendingEncounter:null,appliedOperationResolutionIds:[],operations:[],specialOperationsRemaining:2,outcome:null,settings:{difficulty:'standard',operationBudget:2,maxRounds:12,fog:true,showIntent:false},defenseCharges:2,routeOpenRounds:0,reservesRound:4,reservesArrived:false,revealRounds:0,paused:false,storyEvent:'Round 2: volcanic ash will reduce long-range accuracy.',initialKryn:formations.filter(f=>f.faction==='kryn').length,setupApplied:false};
}
