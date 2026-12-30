/* core.js — primitives, time, attributes, config, audio, state, save/load, XP, inventory banking, streak */

const STORAGE_KEY = "soloSystemSave_v3";
const LEGACY_KEY  = "soloSystemSave_v2";
const LEGACY_KEY1 = "soloSystemSave_v1";
const $ = (id) => document.getElementById(id);

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
};
const uid = () => Math.random().toString(36).slice(2,10);
const fmt = n => Number(n||0).toLocaleString();
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const escapeHtml = v => String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const daysBetween = (a,b) => Math.floor((new Date(b) - new Date(a)) / 86400000);
const clamp = (v,a,b) => Math.max(a, Math.min(b, v));

function getSATime(){ return new Date(new Date().getTime()); }
function getSAHour(){ return getSATime().getHours(); }
function getTodayDateString(){ return getSATime().toISOString().split('T')[0]; }
function getCurrentWeekKey(){
  const t = getSATime();
  const d = new Date(t);
  const dow = d.getDay();
  const sinceMon = dow === 0 ? 6 : dow - 1;
  const mon = new Date(d); mon.setDate(d.getDate() - sinceMon);
  return `${mon.getFullYear()}-${String(mon.getMonth()+1).padStart(2,'0')}-${String(mon.getDate()).padStart(2,'0')}`;
}
function isWithinAllowedHours(reward){
  if(!reward.timeRestricted || !reward.allowedHours) return true;
  const h = getSAHour();
  const { start, end } = reward.allowedHours;
  if(start > end) return h >= start || h < end;
  return h >= start && h < end;
}
function getTimeUntilAvailableForReward(reward){
  if(!reward.timeRestricted || !reward.allowedHours) return null;
  const t = getSATime();
  const h = t.getHours(), m = t.getMinutes(), s = t.getSeconds();
  const { start, end } = reward.allowedHours;
  if(h >= start && h < end) return null;
  if(h < start) return { hours: start - h - 1, minutes: 59 - m, seconds: 59 - s, availableAt: `${start}:00` };
  return { hours: (24 - h) + start - 1, minutes: 59 - m, seconds: 59 - s, availableAt: `${start}:00 tomorrow` };
}

const ATTR_KEYS = ["strength","intelligence","discipline","vitality","agility"];

function questAttribute(q){
  if(q.attribute && ATTR_KEYS.includes(q.attribute)) return q.attribute;
  const hay = `${q.category||""} ${(q.tags||[]).join(" ")} ${q.name||""} ${q.requirement||""}`.toLowerCase();
  if(/study|exam|learn|read|bible|course|academic|math|physics|it\b/.test(hay)) return "intelligence";
  if(/workout|gym|train|run|push|pull|squat|strength|exercise/.test(hay))        return "strength";
  if(/water|sleep|early|health|wash|teeth|face|hygiene|shave|nail|hair/.test(hay)) return "vitality";
  if(/work|hustle|cash|money|income|financial/.test(hay))                          return "discipline";
  if(/agility|mobility|stretch|speed|coordination/.test(hay))                      return "agility";
  return "discipline";
}
function curveGain(baseGain, current){
  const headroom = (100 - num(current)) / 100;
  return Math.max(0.5, baseGain * (0.15 + headroom * 0.85));
}
function ensureHistory(){
  state.history = state.history || {};
  const h = state.history;
  h.water = Array.isArray(h.water) ? h.water : [];
  h.quests = Array.isArray(h.quests) ? h.quests : [];
  h.attributes = (h.attributes && typeof h.attributes === "object") ? h.attributes : {};
  h.weekly = Array.isArray(h.weekly) ? h.weekly : [];
  h.workouts = Array.isArray(h.workouts) ? h.workouts : [];
  ATTR_KEYS.forEach(k=>{ if(!Array.isArray(h.attributes[k])) h.attributes[k] = []; });
  return h;
}
function gainAttribute(attr, baseAmount, reason=""){
  if(!ATTR_KEYS.includes(attr)) return 0;
  ensureHistory();
  const before = num(state.attributes[attr]);
  const curved = curveGain(num(baseAmount), before);
  const after  = Math.min(100, +(before + curved).toFixed(2));
  const gained = +(after - before).toFixed(2);
  if(gained <= 0) return 0;
  state.attributes[attr] = after;
  log("Attribute increased", `${attr} +${gained} · ${reason}`, "▥", `+${gained}`, "attribute");
  state.history.attributes[attr].push({ date: today(), gain: gained, source: reason });
  if(state.history.attributes[attr].length > 100) state.history.attributes[attr].shift();
  return gained;
}
function loseAttribute(attr, amount, reason=""){
  if(!ATTR_KEYS.includes(attr)) return 0;
  amount = num(amount);
  if(amount <= 0) return 0;
  const before = num(state.attributes[attr]);
  const after  = Math.max(0, +(before - amount).toFixed(2));
  const lost   = +(before - after).toFixed(2);
  if(lost <= 0) return 0;
  state.attributes[attr] = after;
  log("Attribute decreased", `${attr} -${lost} · ${reason}`, "▥", `-${lost}`, "attribute");
  return lost;
}
function attributeGainForQuest(q){
  const xp = num(q.xp) || 10;
  const diffMult = { EASY:1, MEDIUM:1.5, HARD:2, EPIC:2.5 }[q.difficulty] || 1;
  return Math.max(1, (xp / 40) * diffMult);
}

/* ---- reward config ---- */
const VANISHING_REWARDS = {
  energyPotions: {
    id:'energyPotions',
    name:'⚡ Energy Drink (500ml)',
    description:'Temporary +50% Alertness. Warning: May cause [Restless Night] status',
    cost:50, //50_+5 Dont Remove
    type:'limit_cooldown',
    limit:1,
    cooldownHours:28, //24_+2 Dont Remove
    resetType:'after_cooldown',
    timeRestricted:true,
    allowedHours:{ start:8, end:18 },
    buffs:[
      { attr:"vitality", amount:2.0, note:"Alertness", durationHours:4 }
    ],
    debuffs:[
      { attr:"vitality", amount:-1.5, note:"Restless Night", durationHours:8 }
    ]
  },

  aquella: {
    id:'aquella',
    name:'⚡ Aquella (Sparkling Water)',
    description:'Temporary +50% Alertness. Warning: May cause [Restless Night] status',
    cost:20, //20_+2 Dont Remove
    type:'limit_cooldown',
    limit:1,
    cooldownHours:12, //10_+1 Dont Remove
    resetType:'after_cooldown',
    buffs:[
      { attr:"vitality", amount:1.0, note:"Alertness", durationHours:4 }
    ],
    debuffs:[
      { attr:"vitality", amount:-0.5, note:"Restless Night (mild)", durationHours:8 }
    ]
  },

  cigarette: {
    id:'cigarette',
    name:'🚬 Cigarette',
    description:'Cause relaxation, fatigue & slowness',
    cost:5, //5_+3 Dont Remove
    type:'limit_cooldown',
    limit:10, //10_-1 Dont Remove
    resetType:'daily',
    debuffs:[
      { attr:"vitality", amount:-0.3, note:"Fatigue", durationHours:3 }
    ]
  },

  vape: {
    id:'vape',
    name:'💨 Vape (Puffs)',
    description:'Quick nicotine hit. Puffs banked daily if unused. Cause relaxation, fatigue & slowness',
    cost:1, //1_+3 Dont Remove
    type:'limit_cooldown',
    limit:60, //40_-2 Dont Remove
    resetType:'daily',
    debuffs:[
      { attr:"vitality", amount:-0.4, note:"Nicotine craving", durationHours:4 }
    ]
  },

  joint: {
    id:'joint',
    name:'🌿 Weed (Joint)',
    description:'May cause sleepiness, slowness, and hunger',
    cost:55, //50_+5 Dont Remove
    type:'limit_cooldown',
    limit:1,
    cooldownHours:12, //12_+1 Dont Remove
    resetType:'after_cooldown',
    debuffs:[
      { attr:"discipline", amount:-1.5, note:"Slowness", durationHours:12 },
      { attr:"vitality",   amount:-1.5, note:"Slowness", durationHours:12 }
    ]
  },

  twizzas: {
    id:'twizzas',
    name:'⚡ Twizza (200ml)',
    description:'+10% Energy Spike, -15% Hydration, +8g Glucose Debuff',
    cost:18, //14_+2 Dont Remove
    type:'limit_cooldown',
    limit:5, //5_-1 Dont Remove
    resetType:'daily',
    buffs:[
      { attr:"vitality", amount:0.8, note:"Energy Spike", durationHours:3 }
    ],
    debuffs:[
      { attr:"vitality", amount:-0.2, note:"Glucose spike", durationHours:4 }
    ]
  },

  bigchip: {
    id:'bigchip',
    name:'🥔 Chips ~ 90g',
    description:'+15 Dopamine, -30% hydration, +800mg sodium debuff',
    cost:20, //20_+2 Dont Remove
    type:'limit_cooldown',
    limit:1,
    cooldownHours:9, //8_+0.5 Dont Remove
    resetType:'after_cooldown',
    buffs:[
      { attr:"discipline", amount:0.6, note:"Dopamine", durationHours:2 }
    ],
    debuffs:[
      { attr:"vitality", amount:-0.8, note:"Sodium load", durationHours:6 }
    ]
  },

  smallchip: {
    id:'smallchip',
    name:'🥔 Chips ~ 15g',
    description:'+15 Dopamine, -30% hydration, +800mg sodium debuff',
    cost:10, //10_+2 Dont Remove
    type:'limit_cooldown',
    limit:3, //3_-1 Dont Remove
    cooldownHours:9, //8_+0.5 Dont Remove
    resetType:'after_cooldown',
    buffs:[
      { attr:"discipline", amount:0.3, note:"Dopamine", durationHours:2 }
    ],
    debuffs:[
      { attr:"vitality", amount:-0.3, note:"Sodium load (mild)", durationHours:5 }
    ]
  },

  pornvids: {
    id:'pornvids',
    name:'💦 Masturbation',
    description:'+100% Instant Dopamine Spike, -40% Motivation. Warning: May trigger [self loathing] curse',
    cost:50, //50_+3 Dont Remove
    type:'limit_cooldown',
    limit:1,
    cooldownHours:15, //11_+2 Dont Remove
    resetType:'after_cooldown',
    buffs:[
      { attr:"discipline", amount:1.0, note:"Dopamine Spike", durationHours:2 }
    ],
    debuffs:[
      { attr:"discipline", amount:-2.0, note:"Motivation dip", durationHours:12 }
    ]
  }
};
const REWARD_TIERS = [
  { id:'snacks', name:'Snacks', color:'#00aaff', description:'Snack Rewards', rewards:[ VANISHING_REWARDS.smallchip, VANISHING_REWARDS.twizzas, VANISHING_REWARDS.bigchip, VANISHING_REWARDS.aquella, VANISHING_REWARDS.energyPotions ] },
  { id:'weed', name:'Weed', color:'#00aaff', description:'Weed Rewards', rewards:[ VANISHING_REWARDS.joint ] },
  { id:'nicotine', name:'Nicotine', color:'#00aaff', description:'Nicotine Rewards', rewards:[ VANISHING_REWARDS.cigarette, VANISHING_REWARDS.vape ] },
  { id:'other', name:'Other', color:'#00aaff', description:'Miscellaneous Rewards', rewards:[ VANISHING_REWARDS.pornvids ] }
];
const REWARD_DEFAULTS = Object.keys(VANISHING_REWARDS);

const MUSCLE_GROUPS = ["chest","legs","shoulders","back","arms","core"];
const HYGIENE_ITEMS = [
  { key:"shower",   label:"Shower",    cadenceDays:1,  weight:30 },
  { key:"teeth_am", label:"Teeth AM",  cadenceDays:1,  weight:10 },
  { key:"teeth_pm", label:"Teeth PM",  cadenceDays:1,  weight:10 },
  { key:"face_am",  label:"Face AM",   cadenceDays:1,  weight:8 },
  { key:"face_pm",  label:"Face PM",   cadenceDays:1,  weight:8 },
  { key:"shave",    label:"Shave",     cadenceDays:3,  weight:8 },
  { key:"hairwash", label:"Hair Wash", cadenceDays:7,  weight:10 },
  { key:"nails",    label:"Nails",     cadenceDays:5,  weight:6 },
  { key:"haircut",  label:"Haircut",   cadenceDays:14, weight:6 },
  { key:"armpits",  label:"Armpits",   cadenceDays:30, weight:4 }
];

/* ---- audio ---- */
let audioCtx = null;
let audioUnlocked = false;
function unlockAudio(){
  if(audioUnlocked) return;
  try{
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if(audioCtx.state === "suspended") audioCtx.resume();
    audioUnlocked = true;
  }catch(_){}
}
["pointerdown","touchstart","keydown"].forEach(ev=>window.addEventListener(ev, unlockAudio, {once:true, passive:true}));
function tone(freq, dur, type="sine", gain=0.08, slideTo=null){
  if(!audioCtx) return;
  const t = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if(slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g); g.connect(audioCtx.destination);
  osc.start(t); osc.stop(t + dur + 0.02);
}
function chord(freqs, dur, type="triangle", gain=0.05){ freqs.forEach(f=>tone(f, dur, type, gain)); }
function playSound(id){
  try{
    const s = document.getElementById(id);
    if(s && s.readyState >= 2){
      s.currentTime = 0;
      const p = s.play();
      if(p && p.catch) p.catch(()=>synthFor(id));
      return;
    }
  }catch(_){}
  synthFor(id);
}
function synthFor(id){
  if(!audioCtx){ unlockAudio(); if(!audioCtx) return; }
  switch(id){
    case "xpSound": tone(880,0.08,"square",0.06,1320); setTimeout(()=>tone(1320,0.10,"square",0.05,1760),70); break;
    case "levelUpSound": chord([523,659,784],0.12,"triangle",0.06); setTimeout(()=>chord([659,784,1046],0.14,"triangle",0.06),110); setTimeout(()=>chord([784,1046,1318],0.22,"triangle",0.07),240); break;
    case "rewardSound": tone(1200,0.06,"sine",0.05,1800); setTimeout(()=>tone(1600,0.08,"sine",0.05,2200),55); break;
    case "cashSound": tone(700,0.05,"square",0.05); setTimeout(()=>tone(1100,0.12,"square",0.06,1400),50); break;
    case "questCompleteSound": tone(660,0.10,"sawtooth",0.05,880); setTimeout(()=>tone(990,0.18,"sawtooth",0.06,1320),90); break;
    case "systemSound": tone(110,0.30,"sine",0.06); setTimeout(()=>tone(880,0.12,"triangle",0.05),120); break;
    case "notificationSound": tone(880,0.06,"sine",0.05); setTimeout(()=>tone(1100,0.08,"sine",0.04),60); break;
  }
}
const playXPSound       = ()=>playSound("xpSound");
const playLevelUpSound  = ()=>playSound("levelUpSound");
const playRewardSound   = ()=>playSound("rewardSound");
const playCashSound     = ()=>playSound("cashSound");
const playQuestComplete = ()=>playSound("questCompleteSound");
const playSystemSound   = ()=>playSound("systemSound");
const playNotification  = ()=>playSound("notificationSound");

/* ---- quest catalogue ---- */
const DIFF_XP_MULT = { EASY:2, MEDIUM:3, HARD:4, EPIC:5 };
const DEFAULT_QUESTS = [
  { id:"awakening_first_step", name:"First Step⚔️🌅", description:"The System has detected a new Player. Complete this one-time quest to prove you are ready to walk the path. It will never appear again.", reward:100, difficulty:"EASY", category:"special", tags:["special","onboarding","once"], requirement:"Accept the System's first directive⚔️🌅", maxProgress:1, isDefault:true, resetInterval:"continuous", once:true },
  { id:"shave", name:"Shave🪒⚔️", description:"Player must shave their facial hair to successfully complete quest🪒⚔️", reward:20, difficulty:"EASY", category:"routine", tags:["routine"], requirement:"Facial Hair Maintenance 🪒⚔️", maxProgress:1, isDefault:true, resetInterval:"custom_days", resetDays:3, hygieneKey:"shave" },
  { id:"nail", name:"Nails💅🏻⚔️", description:"Player must cut their nails to successfully complete quest💅🏻⚔️", reward:25, difficulty:"EASY", category:"routine", tags:["routine"], requirement:"Nails Maintenance 💅🏻⚔️", maxProgress:1, isDefault:true, resetInterval:"custom_days", resetDays:5, hygieneKey:"nails" },
  { id:"haircut", name:"Hair Cut💇🏻‍♂️⚔️", description:"Player must get a haircut to successfully complete quest💇🏻‍♂️⚔️", reward:30, difficulty:"EASY", category:"routine", tags:["routine"], requirement:"Cut Hair💇🏻‍♂️⚔️", maxProgress:1, isDefault:true, resetInterval:"custom_days", resetDays:14, hygieneKey:"haircut" },
  { id:"haircare", name:"Hair Wash💁🏻‍♂️🧼⚔️", description:"Player must wash their hair to successfully complete quest💁🏻‍♂️🧼⚔️", reward:20, difficulty:"EASY", category:"routine", tags:["routine"], requirement:"Wash Hair💁🏻‍♂️🧼⚔️", maxProgress:1, isDefault:true, resetInterval:"custom_days", resetDays:7, hygieneKey:"hairwash" },
  { id:"hairbrush", name:"Hair Brush💁⚔️", description:"Player must brush their hair to successfully complete quest💁🏻‍♂️🧼⚔️", reward:30, difficulty:"EASY", category:"routine", tags:["routine"], requirement:"Brush Hair💁⚔️", maxProgress:1, isDefault:true, resetInterval:"daily", hygieneKey:"hairbrush" },
  { id:"armpits", name:"Armpits💪🏻⚔️", description:"Player must trim their armpit hair to successfully complete quest💪🏻⚔️", reward:50, difficulty:"EASY", category:"routine", tags:["routine"], requirement:"Trim Armpit Hair💪🏻⚔️", maxProgress:1, isDefault:true, resetInterval:"custom_days", resetDays:30, hygieneKey:"armpits" },
  { id:"armpit", name:"Armpits💪🏻⚔️", description:"Player must wash their armpits to successfully complete quest💪🏻⚔️", reward:30, difficulty:"EASY", category:"routine", tags:["routine"], requirement:"Wash Armpits💪🏻⚔️", maxProgress:1, isDefault:true, resetInterval:"daily", hygieneKey:"armpits" },
  { id:"teeth_m", name:"Morning Teeth🪥🌅⚔️", description:"Player must brush their teeth in the morning to successfully complete quest🪥🌅⚔️", reward:20, difficulty:"EASY", category:"routine", tags:["routine"], requirement:"Morning Teeth🪥🌅⚔️", maxProgress:1, isDefault:true, resetInterval:"daily", hygieneKey:"teeth_am" },
  { id:"facewash_m", name:"Face Wash🧖🏻‍♂️🌅⚔️", description:"Player must wash their face in the morning to successfully complete quest🧖🏻‍♂️🌅⚔️", reward:30, difficulty:"EASY", category:"routine", tags:["routine"], requirement:"Morning Face Wash🧖🏻‍♂️🌅⚔️", maxProgress:1, isDefault:true, resetInterval:"daily", hygieneKey:"face_am" },
  { id:"facewash_n", name:"Face Wash🧖🏻‍♂️🌃⚔️", description:"Player must wash their face at night to successfully complete quest🧖🏻‍♂️🌃⚔️", reward:30, difficulty:"EASY", category:"routine", tags:["routine"], requirement:"Night Face Wash🧖🏻‍♂️🌃⚔️", maxProgress:1, isDefault:true, resetInterval:"daily", hygieneKey:"face_pm" },
  { id:"teeth_n", name:"Night-night Teeth🪥🌃⚔️", description:"Player must brush their teeth at night to successfully complete quest🪥🌃⚔️", reward:20, difficulty:"EASY", category:"routine", tags:["routine"], requirement:"Night Teeth🪥🌃⚔️", maxProgress:1, isDefault:true, resetInterval:"daily", hygieneKey:"teeth_pm" },
  { id:"early_night", name:"Night-night Gramps👴🏻🌌⚔️", description:"Player must go to bed by 10:30 PM to successfully complete quest👴🏻🌌⚔️", reward:50, difficulty:"EASY", category:"routine", tags:["routine"], requirement:"Sleep early👴🏻🌌⚔️", maxProgress:1, isDefault:true, resetInterval:"daily" },
  { id:"study1", name:"Study Quest 🎓⚔️", description:"Player must study 1 chapter to successfully complete quest 🎓⚔️", reward:50, difficulty:"EASY", category:"academic", tags:["academic"], requirement:"Internet & eLearn VanCo 🎓⚔️", maxProgress:1, isDefault:true, resetInterval:"continuous" },
  { id:"exam1", name:"Exam Quest 🎓⚔️", description:"Player must do 1 exam to successfully complete quest 🎓⚔️", reward:100, difficulty:"EASY", category:"academic", tags:["academic"], requirement:"Internet & eLearn VanCo 🎓⚔️", maxProgress:1, isDefault:true, resetInterval:"continuous" },
  { id:"default_washing", name:"Wash Up🛁⚔️", description:"Player must wash their body to successfully complete quest🛁⚔️", reward:30, difficulty:"EASY", category:"health", tags:["health","hygiene"], requirement:"Take a shower or bath🛁⚔️", maxProgress:1, isDefault:true, resetInterval:"daily", hygieneKey:"shower" },
  ...[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15].map(n=>({
    id:`default_water_intake${n}`,
    name:`Daily Water Goal (${n})🚰⚔️`,
    description:`Player must drink 1 glass of water to successfully complete quest🚰⚔️`,
    reward: 10 + (n-1)*2,
    difficulty:"EASY", category:"health", tags:["health","hydration"],
    requirement:"Drink 1 glass (200 ml) of water🚰⚔️",
    maxProgress:1, isDefault:true, resetInterval:"daily",
    waterThreshold: n*200
  })),
  { id:"cash_income", name:"Cash Cow Quest💵🐮⚔️", description:"Player must obtain R1000 to successfully complete quest 💵🐮⚔️", reward:100, difficulty:"HARD", category:"financial", tags:["financial"], requirement:"Hustlers Mentality💵🐮⚔️", maxProgress:1, isDefault:true, resetInterval:"continuous" },
  { id:"work", name:"Work Quest💼💵⚔️", description:"Player must trade their time for money to successfully complete quest 💼💵⚔️", reward:85, difficulty:"HARD", category:"financial", tags:["financial"], requirement:"Hustlers Mentality💼💵⚔️", maxProgress:1, isDefault:true, resetInterval:"daily" },
  { id:"bonus", name:"Daily Bonus Quest⚔️🎁", description:"Player must accept FREE daily BONUS to successfully complete quest⚔️🎁", reward:25, difficulty:"EASY", category:"special", tags:["special","bonus","FREE"], requirement:"Accept FREE BONUS⚔️🎁", maxProgress:1, isDefault:true, resetInterval:"daily" },
  { id:"bible", name:"Bible Reading Quest⚔️✝️", description:"Player must read 1 Bible Chapter to successfully complete quest⚔️✝️", reward:50, difficulty:"EASY", category:"life", tags:["life","Bible","Jesus"], requirement:"Bible ⚔️✝️", maxProgress:1, isDefault:true, resetInterval:"continuous" }
];
DEFAULT_QUESTS.forEach(q=>{
  const attrByCategory = {
    routine:"discipline,vitality", health:"vitality", academic:"intelligence",
    financial:"discipline", life:"intelligence", special:"discipline"
  };
  q.attribute = q.attribute || attrByCategory[q.category] || questAttribute(q);
  q.xp = Math.round(num(q.reward) * DIFF_XP_MULT[q.difficulty]);
});
const QUEST_CATEGORIES = [
  { id:"routine",   name:"Routine Quests" },
  { id:"health",    name:"Health Quests" },
  { id:"academic",  name:"Academic Quests" },
  { id:"financial", name:"Money Quests" },
  { id:"life",      name:"Life Quests" },
  { id:"special",   name:"Special Quests" },
  { id:"custom",    name:"Custom Quests" }
];

/* ---- state ---- */
function defaultState(){
  const dqs = {};
  DEFAULT_QUESTS.forEach(q=>{ dqs[q.id] = { progress:0, lastCompleted:null, totalCompletions:0, streakDays:0 }; });
  return {
    started:false,
    profile:{name:"PLAYER",title:"The Unawakened",heightCm:162.6,baselineWeight:50,currentWeight:50,weightLog:[{date:today(),kg:50}]},
    level:1,xp:0,totalXp:0,points:0,questsCleared:0,streak:0,lastQuestDate:"",
    attributes:{strength:10,intelligence:10,discipline:10,vitality:10,agility:10},
    targets:{calories:2640,protein:100,carbs:248,fat:65,water:3},
    meals:[], water:{date:today(),ml:0}, workouts:[],
    academic:{
      highschool:[{id:1,name:"CAT",percentage:72},{id:2,name:"Afrikaans",percentage:68},{id:3,name:"IT",percentage:56},{id:4,name:"English",percentage:55},{id:5,name:"Maths",percentage:47},{id:6,name:"Physics",percentage:33}],
      furtherEducation:[]
    },
    courses:[
      {id:1,name:"Millwright (N-Diploma)",minAS:250,requirements:[{subject:"Maths",minPercentage:50},{subject:"Physics",minPercentage:50}]},
      {id:2,name:"Marine Engineering (B. Eng Tech)",minAS:370,requirements:[{subject:"Maths",minPercentage:60},{subject:"Physics",minPercentage:50}]},
      {id:3,name:"Electrical Engineering",minAS:370,requirements:[{subject:"Maths",minPercentage:60},{subject:"Physics",minPercentage:50}]},
      {id:4,name:"Mechatronics Engineering",minAS:410,requirements:[{subject:"Maths",minPercentage:60},{subject:"Physics",minPercentage:65}]},
      {id:5,name:"ISFAP Bursary",minAS:430,requirements:[{subject:"Maths",minPercentage:85},{subject:"Physics",minPercentage:85}]},
      {id:6,name:"TETA Bursary",minAS:430,requirements:[{subject:"Maths",minPercentage:85},{subject:"Physics",minPercentage:85}]}
    ],
    customQuests:[],
    defaultQuestsState: dqs,
    defaultQuestsLastReset: today(),
    completedOnceQuests:{},
    archivedQuests:[],
    rewardTracking:{},
    inventory:{},
    inventoryLastBankedDate:null,
    purchases:[],
    totalPurchases:0,
    activity:[], achievements:[],
    filter:"all", questCatFilter:"all",
    body:{ muscles:{}, hygiene:{} },
    buffs:[],
    history:{ water:[], quests:[], attributes:{}, weekly:[], workouts:[] },
    rewardPenalties:{},
    pendingPenaltyRounds:[],
    lastPenaltyLevel:1,
    penaltyMigrated:false
  };
}

function sanitizeState(s){
  const d = defaultState();
  const out = { ...d, ...s,
    profile:{...d.profile, ...(s.profile||{})},
    attributes:{...d.attributes, ...(s.attributes||{})},
    targets:{...d.targets, ...(s.targets||{})},
    academic:{...d.academic, ...(s.academic||{})},
    courses: Array.isArray(s.courses) ? s.courses : d.courses,
    customQuests: Array.isArray(s.customQuests) ? s.customQuests : [],
    defaultQuestsState: (s.defaultQuestsState && typeof s.defaultQuestsState==="object") ? s.defaultQuestsState : d.defaultQuestsState,
    completedOnceQuests: (s.completedOnceQuests && typeof s.completedOnceQuests==="object") ? s.completedOnceQuests : {},
    archivedQuests: Array.isArray(s.archivedQuests) ? s.archivedQuests : [],
    workouts: Array.isArray(s.workouts) ? s.workouts : [],
    meals: Array.isArray(s.meals) ? s.meals : [],
    rewardTracking: (s.rewardTracking && typeof s.rewardTracking === "object") ? s.rewardTracking : {},
    inventory: (s.inventory && typeof s.inventory === "object") ? s.inventory : {},
    purchases: Array.isArray(s.purchases) ? s.purchases : [],
    activity: Array.isArray(s.activity) ? s.activity : [],
    achievements: Array.isArray(s.achievements) ? s.achievements : [],
    buffs: Array.isArray(s.buffs) ? s.buffs : [],
    body: s.body && typeof s.body === "object" ? s.body : d.body,
    history: {
      water: Array.isArray(s.history?.water) ? s.history.water : [],
      quests: Array.isArray(s.history?.quests) ? s.history.quests : [],
      attributes: (s.history?.attributes && typeof s.history.attributes === "object") ? s.history.attributes : {},
      weekly: Array.isArray(s.history?.weekly) ? s.history.weekly : [],
      workouts: Array.isArray(s.history?.workouts) ? s.history.workouts : []
    }
  };
  delete out.rewards;

  out.profile.heightCm       = num(out.profile.heightCm)       || d.profile.heightCm;
  out.profile.baselineWeight = num(out.profile.baselineWeight) || d.profile.baselineWeight;
  out.profile.currentWeight  = num(out.profile.currentWeight)  || d.profile.baselineWeight;
  out.profile.weightLog = (out.profile.weightLog||[]).map(w=>({...w, kg:num(w.kg)}));
  out.targets.calories = num(out.targets.calories) || d.targets.calories;
  out.targets.protein  = num(out.targets.protein)  || d.targets.protein;
  out.targets.carbs    = num(out.targets.carbs)    || d.targets.carbs;
  out.targets.fat      = num(out.targets.fat)      || d.targets.fat;
  out.targets.water    = num(out.targets.water)    || d.targets.water;
  out.water = { date:(out.water&&out.water.date)||today(), ml:num(out.water&&out.water.ml) };
  out.meals = (out.meals||[]).map(m=>({...m, cal:num(m.cal), protein:num(m.protein), carbs:num(m.carbs), fat:num(m.fat)}));
  out.workouts = (out.workouts||[]).map(w=>({...w, minutes:num(w.minutes), xp:num(w.xp)}));
  out.customQuests = out.customQuests.map(q=>({...q, xp:num(q.xp), reward:num(q.reward), maxProgress:Math.max(1,num(q.maxProgress)||1)}));
  out.purchases = (out.purchases||[]).map(p=>({...p, price:num(p.price)}));
  out.totalPurchases = num(out.totalPurchases) || (Array.isArray(out.purchases) ? out.purchases.length : 0);
  out.level = num(out.level) || 1;
  out.xp = num(out.xp); out.totalXp = num(out.totalXp);
  out.points = num(out.points); out.questsCleared = num(out.questsCleared);
  out.streak = num(out.streak);
  ATTR_KEYS.forEach(k=>{ out.attributes[k] = +num(out.attributes[k]).toFixed(2); });
  DEFAULT_QUESTS.forEach(q=>{
    if(!out.defaultQuestsState[q.id]) out.defaultQuestsState[q.id] = { progress:0, lastCompleted:null, totalCompletions:0, streakDays:0 };
    if(out.defaultQuestsState[q.id].streakDays === undefined) out.defaultQuestsState[q.id].streakDays = 0;
  });
  out.academic.highschool = (out.academic.highschool||[]).map(x=>({...x, percentage:num(x.percentage)}));
  out.academic.furtherEducation = (out.academic.furtherEducation||[]).map(x=>({...x, percentage:num(x.percentage)}));
  Object.keys(VANISHING_REWARDS).forEach(id=>{
    if(!out.rewardTracking[id]) out.rewardTracking[id] = { currentCount:0, cooldownStart:null, cooldownEnds:null, lastResetDate:getTodayDateString(), lastUpdated:new Date().toISOString() };
    else {
      const t = out.rewardTracking[id];
      t.currentCount = num(t.currentCount);
      t.cooldownStart = t.cooldownStart||null;
      t.cooldownEnds = t.cooldownEnds||null;
      if(!t.lastResetDate) t.lastResetDate = getTodayDateString();
    }
    if(!out.inventory[id]) out.inventory[id] = { count:0, lastBanked:null };
    else {
      out.inventory[id].count = Math.max(0, Math.floor(num(out.inventory[id].count)));
      out.inventory[id].lastBanked = out.inventory[id].lastBanked || null;
    }
  });
  ATTR_KEYS.forEach(k=>{ if(!Array.isArray(out.history.attributes[k])) out.history.attributes[k] = []; });
  out.body = out.body || { muscles:{}, hygiene:{} };
  out.body.muscles = out.body.muscles || {};
  MUSCLE_GROUPS.forEach(g=>{
    if(!out.body.muscles[g]) out.body.muscles[g] = { load:0, lastTrained:null, sessions:0 };
    out.body.muscles[g].load = num(out.body.muscles[g].load);
    out.body.muscles[g].sessions = num(out.body.muscles[g].sessions);
  });
  out.body.hygiene = out.body.hygiene || {};
  HYGIENE_ITEMS.forEach(h=>{ if(!out.body.hygiene[h.key]) out.body.hygiene[h.key] = { lastDone:null }; });
  out.rewardPenalties = (out.rewardPenalties && typeof out.rewardPenalties === "object") ? out.rewardPenalties : {};
  Object.keys(out.rewardPenalties).forEach(id=>{
    const p = out.rewardPenalties[id];
    if(!p || typeof p !== "object"){ out.rewardPenalties[id] = { cost:0, cooldownHours:0, limit:0 }; return; }
    p.cost = num(p.cost);
    p.cooldownHours = num(p.cooldownHours);
    p.limit = num(p.limit);
  });
  out.pendingPenaltyRounds = Array.isArray(out.pendingPenaltyRounds) ? out.pendingPenaltyRounds : [];
  out.lastPenaltyLevel = num(out.lastPenaltyLevel) || num(out.level) || 1;
  out.penaltyMigrated = !!out.penaltyMigrated;
  return out;
}

function loadState(){
  try{
    let raw = localStorage.getItem(STORAGE_KEY);
    if(!raw){
      const v2 = localStorage.getItem(LEGACY_KEY);
      const v1 = localStorage.getItem(LEGACY_KEY1);
      if(v2) raw = v2;
      else if(v1){
        try{
          const l = JSON.parse(v1);
          const migrated = { ...l, customQuests: (l.quests||[]).filter(q=>!q.isDefault).map(q=>({
            id:q.id||uid(), name:q.title||"Untitled", description:q.description||"", reward:num(q.rp)||10, xp:num(q.xp)||20,
            difficulty:(q.difficulty||"MEDIUM").toUpperCase(), category:"custom", tags:["custom"],
            requirement:q.description||"Complete the action", maxProgress:1, isDefault:false, createdAt:q.created||today()
          })), quests:undefined };
          raw = JSON.stringify(migrated);
        }catch(_){}
      }
    }
    if(!raw) return defaultState();
    return sanitizeState(JSON.parse(raw));
  }catch(e){ console.error("loadState failed:", e); return defaultState(); }
}
let state = loadState();
function save(){ localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }

function log(title,detail="",icon="✧",value="",source=""){
  state.activity.unshift({id:uid(),date:new Date().toISOString(),title,detail,icon,value,source});
  state.activity = state.activity.slice(0,150);
}
function toast(title,message){
  const el = document.createElement("div");
  el.className = "toast";
  el.innerHTML = `<strong>${escapeHtml(title)}</strong><span>${escapeHtml(message)}</span>`;
  $("toastStack").append(el);
  setTimeout(()=>el.remove(), 3500);
}
function xpNeeded(){ return 1000 + (state.level-1)*500; }
function addXP(amount, reason, source=""){
  amount = num(amount);
  state.xp += amount; state.totalXp += amount;
  let levels = 0;
  while(state.xp >= xpNeeded()){ state.xp -= xpNeeded(); state.level++; levels++; }
  log("XP acquired", `${reason} · +${amount} XP`, "✦", `+${amount} XP`, source);
  if(levels){
    playLevelUpSound();
    toast("LEVEL UP", `You reached level ${state.level}.`);
    if(typeof onLevelUpGained === "function") onLevelUpGained(levels, state.level);
  }
}
function addPoints(amount, reason, source=""){
  amount = num(amount);
  state.points += amount;
  log("Reward Points acquired", `${reason} · +${amount} RP`, "◆", `+${amount} RP`, source);
}
function rank(){
  const l = state.level;
  return l>=50?"S-RANK":l>=35?"A-RANK":l>=25?"B-RANK":l>=15?"C-RANK":l>=7?"D-RANK":"E-RANK";
}
function combatPower(){ return Math.round(Object.values(state.attributes).reduce((a,b)=>a+num(b),0) * state.level); }
function mealsToday(){ return state.meals.filter(m=>m.date===today()); }
function totals(){
  return mealsToday().reduce((a,m)=>({
    cal: a.cal + num(m.cal), protein: a.protein + num(m.protein),
    carbs: a.carbs + num(m.carbs), fat: a.fat + num(m.fat),
    sugar: a.sugar + num(m.sugar||0), fiber: a.fiber + num(m.fiber||0),
    sodium: a.sodium + num(m.sodium||0), potassium: a.potassium + num(m.potassium||0),
    calcium: a.calcium + num(m.calcium||0), iron: a.iron + num(m.iron||0)
  }), {cal:0,protein:0,carbs:0,fat:0,sugar:0,fiber:0,sodium:0,potassium:0,calcium:0,iron:0});
}

function isDailyResetReward(id){
  const cfg = VANISHING_REWARDS[id];
  return !!(cfg && cfg.type === 'limit_cooldown' && cfg.resetType === 'daily');
}
function getInventoryEntry(id){
  if(!state.inventory) state.inventory = {};
  if(!state.inventory[id]) state.inventory[id] = { count:0, lastBanked:null };
  return state.inventory[id];
}
function inventoryCount(id){
  const e = getInventoryEntry(id);
  return Math.max(0, Math.floor(num(e.count)));
}
function totalInventoryCount(){
  if(!state.inventory) return 0;
  return Object.keys(state.inventory).reduce((s,id)=> s + inventoryCount(id), 0);
}
function inventoryDaysBanked(id){
  const e = getInventoryEntry(id);
  if(!e.lastBanked) return null;
  return Math.max(0, daysBetween(e.lastBanked, today()));
}
function bankDailyLeftovers(){
  const todayStr = getTodayDateString();
  if(state.inventoryLastBankedDate === todayStr) return 0;
  let bankedTotal = 0;
  Object.keys(VANISHING_REWARDS).forEach(id=>{
    if(!isDailyResetReward(id)) return;
    const cfg = (typeof rewardEffective === "function") ? rewardEffective(id) : VANISHING_REWARDS[id];
    const t = state.rewardTracking[id];
    if(!t) return;
    if(t.lastResetDate !== todayStr){
      const leftover = Math.max(0, num(cfg.limit) - num(t.currentCount));
      if(leftover > 0){
        const inv = getInventoryEntry(id);
        inv.count = Math.floor(num(inv.count) + leftover);
        inv.lastBanked = todayStr;
        bankedTotal += leftover;
      }
      t.currentCount = 0;
      t.cooldownStart = null;
      t.cooldownEnds = null;
      t.lastResetDate = todayStr;
      t.lastUpdated = getSATime().toISOString();
    }
  });
  state.inventoryLastBankedDate = todayStr;
  if(bankedTotal > 0){
    log("Inventory banked", `${bankedTotal} unused daily use${bankedTotal===1?"":"s"} carried over`, "📦", `+${bankedTotal}`, "inventory");
    save();
  }
  return bankedTotal;
}

function currentStreak(){
  const last = state.lastQuestDate;
  if(!last) return { count:0, atRisk:false, hoursLeft:null };
  const lastDate = new Date(last + "T00:00:00");
  const now = new Date();
  const today0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = Math.floor((today0 - lastDate) / 86400000);
  if(diff <= 0) return { count: state.streak, atRisk:false, hoursLeft:null };
  if(diff === 1){
    const endOfDay = new Date(today0.getTime() + 86400000);
    const hrs = Math.max(0, Math.ceil((endOfDay - now) / 3600000));
    return { count: state.streak, atRisk:true, hoursLeft:hrs };
  }
  return { count:0, atRisk:false, hoursLeft:null };
}