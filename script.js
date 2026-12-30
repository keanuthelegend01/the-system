/* THE SYSTEM — local-first player progression engine v5.2
   Quest Engine + Vanishing/Cooldown Reward Shop + Living Attribute System
   + Body/Muscle Model + Hygiene State + Contradiction Detector + Food DB
   + Buff/Debuff Engine + Workout Picker + Inventory (banked daily leftovers).
   Requires: foods.js loaded first (defines FOODS, findFood, searchFoods).
*/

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

/* ============================================================
   SOUTH AFRICA TIME (UTC+0)
   ============================================================ */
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

/* ============================================================
   AUDIO ENGINE
   ============================================================ */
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

/* ============================================================
   ATTRIBUTE SYSTEM
   ============================================================ */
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

/* ============================================================
   BODY / MUSCLE MODEL
   ============================================================ */
const MUSCLE_GROUPS = ["chest","back","shoulders","arms","legs","core","mobility"];
const MUSCLE_ATTR_CONTRIB = {
  chest:     { strength:0.40, discipline:0.05 },
  back:      { strength:0.40, discipline:0.05 },
  shoulders: { strength:0.25, discipline:0.05 },
  arms:      { strength:0.20, discipline:0.05 },
  legs:      { strength:0.35, agility:0.30, vitality:0.10 },
  core:      { strength:0.15, agility:0.25, vitality:0.10 },
  mobility:  { agility:0.45, vitality:0.15 }
};

function ensureBody(){
  state.body = state.body || {};
  state.body.muscles = state.body.muscles || {};
  MUSCLE_GROUPS.forEach(g=>{
    if(!state.body.muscles[g]) state.body.muscles[g] = { load:0, lastTrained:null, sessions:0 };
  });
  state.body.hygiene = state.body.hygiene || {};
  return state.body;
}

function loadMuscle(group, baseLoad, source){
  const body = ensureBody();
  if(!MUSCLE_GROUPS.includes(group)) return {};
  const m = body.muscles[group];
  m.load = +(num(m.load) + baseLoad).toFixed(2);
  m.lastTrained = today();
  m.sessions = (m.sessions||0) + 1;
  const contrib = MUSCLE_ATTR_CONTRIB[group] || {};
  const gains = {};
  for(const [attr, ratio] of Object.entries(contrib)){
    const g = gainAttribute(attr, baseLoad * ratio * 5, source);
    if(g > 0) gains[attr] = (gains[attr]||0) + g;
  }
  return gains;
}

function derivedAgility(){
  const body = ensureBody();
  const legs = num(body.muscles.legs?.load);
  const core = num(body.muscles.core?.load);
  const mob  = num(body.muscles.mobility?.load);
  const score = (Math.min(20, legs)/20) * 0.40
              + (Math.min(20, core)/20) * 0.25
              + (Math.min(20, mob)/20) * 0.35;
  return +(score * 100).toFixed(1);
}

/* ============================================================
   HYGIENE STATE MACHINE
   ============================================================ */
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

function ensureHygiene(){
  const body = ensureBody();
  body.hygiene = body.hygiene || {};
  HYGIENE_ITEMS.forEach(h=>{
    if(!body.hygiene[h.key]) body.hygiene[h.key] = { lastDone:null };
  });
  return body.hygiene;
}

function hygieneState(key){
  const h = ensureHygiene()[key];
  const item = HYGIENE_ITEMS.find(x=>x.key===key);
  if(!item) return { ok:true, days:0, overdueDays:0, weight:0 };
  if(!h.lastDone) return { ok:false, days:Infinity, overdueDays:Infinity, weight:item.weight, lastDone:null };
  const d = daysBetween(h.lastDone, today());
  return { ok: d < item.cadenceDays, days:d, overdueDays: Math.max(0, d - item.cadenceDays), weight:item.weight, lastDone:h.lastDone };
}

function recordHygiene(key){
  const h = ensureHygiene()[key];
  h.lastDone = today();
  ensureHistory();
  state.history.quests.push({ date: today(), id:"hygiene_"+key, name:"Hygiene: "+key, attr:"vitality", gain:0, xp:0, rp:0, kind:"hygiene" });
}

function cleanlinessScore(){
  let total = 0, earned = 0;
  HYGIENE_ITEMS.forEach(item=>{
    total += item.weight;
    const st = hygieneState(item.key);
    if(st.ok) earned += item.weight;
    else if(st.overdueDays > 0 && isFinite(st.days)){
      if(st.overdueDays <= 1) earned += item.weight * 0.5;
    }
  });
  return total ? +(earned / total * 100).toFixed(1) : 0;
}

function appearanceIndex(){
  const clean = cleanlinessScore();
  const water = state.water.date===today() ? num(state.water.ml) : 0;
  const hydr = clamp(water / 3000 * 100, 0, 100);
  return +(clean * 0.7 + hydr * 0.3).toFixed(1);
}

/* ============================================================
   CONTRADICTION DETECTOR
   ============================================================ */
function detectContradictions(){
  ensureHistory();
  const out = [];
  const hq = state.history.quests || [];

  const workDates = new Set(hq.filter(q=>q.id==="work" && q.kind!=="workout").map(q=>q.date));
  const showerDates = new Set(hq.filter(q=>q.id==="hygiene_shower" || (q.kind==="quest" && q.id==="default_washing")).map(q=>q.date));
  const workedNotShowered = [...workDates].filter(d=>!showerDates.has(d));
  if(workedNotShowered.length >= 1){
    out.push({
      severity: workedNotShowered.length >= 2 ? "high" : "medium",
      text: `You completed Work Quest ${workedNotShowered.length} time${workedNotShowered.length===1?"":"s"} without a logged shower afterward (${workedNotShowered.slice(0,3).join(", ")}). The System does not know if you washed — it knows you didn't record it. If you did wash, log it.`,
      evidence: `work=${workedNotShowered.length} without shower`
    });
  }

  const overdue = HYGIENE_ITEMS
    .map(i=>({ item:i, st:hygieneState(i.key) }))
    .filter(x=>!x.st.ok && isFinite(x.st.days));
  if(overdue.length && (state.questsCleared || 0) > 0){
    const worst = overdue.sort((a,b)=>b.st.overdueDays - a.st.overdueDays)[0];
    if(worst.st.overdueDays >= 1){
      out.push({
        severity: worst.st.overdueDays >= 3 ? "high" : "medium",
        text: `Your ${worst.item.label} is ${worst.st.overdueDays} day${worst.st.overdueDays===1?"":"s"} overdue (last done ${worst.st.lastDone}). It's been ${worst.st.days} days since you logged it.`,
        evidence: `${worst.item.key} overdue ${worst.st.overdueDays}d`
      });
    }
  }

  const legsTrained = (state.body?.muscles?.legs?.sessions || 0) > 0;
  if(state.attributes.agility >= 10 && !legsTrained){
    out.push({
      severity: "medium",
      text: `Agility is ${state.attributes.agility.toFixed(1)} but you've never logged a leg or mobility session. Agility without leg/core/mobility work isn't real — the System will flag this until you train those groups.`,
      evidence: `agility=${state.attributes.agility}, legSessions=0`
    });
  }

  const strengthFresh = ["chest","back","shoulders","arms","legs"].some(g=>{
    const l = state.body?.muscles?.[g]?.lastTrained;
    return l && daysBetween(l, today()) <= 7;
  });
  if(state.attributes.strength >= 15 && !strengthFresh){
    out.push({
      severity: "medium",
      text: `Strength is ${state.attributes.strength.toFixed(1)} but no muscle group has been trained in the last 7 days. Strength without recent training is a stale number.`,
      evidence: "strength high, no recent load"
    });
  }

  return out.sort((a,b)=>(({high:3,medium:2,low:1}[b.severity]) - ({high:3,medium:2,low:1}[a.severity])));
}

/* ============================================================
   BUFF / DEBUFF ENGINE
   ============================================================ */
function addBuff({ id, label, attr, amount, expiresAt, reason }){
  state.buffs = state.buffs || [];
  const existing = state.buffs.find(b=>b.id===id);
  if(existing){ existing.expiresAt = expiresAt; existing.amount = amount; existing.label = label; }
  else state.buffs.push({ id: id||uid(), label, attr, amount, expiresAt, reason: reason||"" });
  save();
}
function pruneBuffs(){
  if(!Array.isArray(state.buffs)) return;
  const now = Date.now();
  state.buffs = state.buffs.filter(b=> !b.expiresAt || new Date(b.expiresAt).getTime() > now );
}
function activeBuffs(){
  pruneBuffs();
  return state.buffs || [];
}

/* ============================================================
   QUEST CATALOGUE
   ============================================================ */
const DIFF_XP_MULT = { EASY:2, MEDIUM:3, HARD:4, EPIC:5 };

const DEFAULT_QUESTS = [
  { id:"shave", 
  name:"Shave🪒⚔️", 
  description:"Player must shave their facial hair to successfully complete quest🪒⚔️", 
  reward:20, 
  difficulty:"EASY", 
  category:"routine", 
  tags:["routine"], 
  requirement:"Facial Hair Maintenance 🪒⚔️", 
  maxProgress:1, 
  isDefault:true, 
  resetInterval:"custom_days", 
  resetDays:3, 
  hygieneKey:"shave" },
  
  { id:"nail", name:"Nails💅🏻⚔️", description:"Player must cut their nails to successfully complete quest💅🏻⚔️", reward:25, difficulty:"EASY", category:"routine", tags:["routine"], requirement:"Nails Maintenance 💅🏻⚔️", maxProgress:1, isDefault:true, resetInterval:"custom_days", resetDays:5, hygieneKey:"nails" },
  { id:"haircut", name:"Hair Cut💇🏻‍♂️⚔️", description:"Player must get a haircut to successfully complete quest💇🏻‍♂️⚔️", reward:30, difficulty:"EASY", category:"routine", tags:["routine"], requirement:"Cut Hair💇🏻‍♂️⚔️", maxProgress:1, isDefault:true, resetInterval:"custom_days", resetDays:14, hygieneKey:"haircut" },
  { id:"haircare", name:"Hair Wash💁🏻‍♂️🧼⚔️", description:"Player must wash their hair to successfully complete quest💁🏻‍♂️🧼⚔️", reward:20, difficulty:"EASY", category:"routine", tags:["routine"], requirement:"Wash Hair💁🏻‍♂️🧼⚔️", maxProgress:1, isDefault:true, resetInterval:"custom_days", resetDays:7, hygieneKey:"hairwash" },
  { id:"armpits", name:"Armpits💪🏻⚔️", description:"Player must trim their armpit hair to successfully complete quest💪🏻⚔️", reward:50, difficulty:"EASY", category:"routine", tags:["routine"], requirement:"Trim Armpit Hair💪🏻⚔️", maxProgress:1, isDefault:true, resetInterval:"custom_days", resetDays:30, hygieneKey:"armpits" },
  
  { id:"teeth_m", 
  name:"Morning Teeth🪥🌅⚔️", 
  description:"Player must brush their teeth in the morning to successfully complete quest🪥🌅⚔️", 
  reward:20, 
  difficulty:"EASY", 
  category:"routine", 
  tags:["routine"], 
  requirement:"Morning Teeth🪥🌅⚔️", 
  maxProgress:1, 
  isDefault:true, 
  resetInterval:"daily", 
  hygieneKey:"teeth_am" },
  
  { id:"facewash_m", 
  name:"Face Wash🧖🏻‍♂️🌅⚔️", 
  description:"Player must wash their face in the morning to successfully complete quest🧖🏻‍♂️🌅⚔️", 
  reward:30, 
  difficulty:"EASY", 
  category:"routine", 
  tags:["routine"], 
  requirement:"Morning Face Wash🧖🏻‍♂️🌅⚔️", 
  maxProgress:1, 
  isDefault:true, 
  resetInterval:"daily", 
  hygieneKey:"face_am" },
  
  { id:"facewash_n", 
  name:"Face Wash🧖🏻‍♂️🌃⚔️", 
  description:"Player must wash their face at night to successfully complete quest🧖🏻‍♂️🌃⚔️", 
  reward:30, 
  difficulty:"EASY", 
  category:"routine", 
  tags:["routine"], 
  requirement:"Night Face Wash🧖🏻‍♂️🌃⚔️", 
  maxProgress:1, 
  isDefault:true, 
  resetInterval:"daily", 
  hygieneKey:"face_pm" },
  
  { id:"teeth_n", 
  name:"Night-night Teeth🪥🌃⚔️", 
  description:"Player must brush their teeth at night to successfully complete quest🪥🌃⚔️", 
  reward:20, 
  difficulty:"EASY", 
  category:"routine", 
  tags:["routine"], 
  requirement:"Night Teeth🪥🌃⚔️", 
  maxProgress:1, 
  isDefault:true, 
  resetInterval:"daily", 
  hygieneKey:"teeth_pm" },
  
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
].map(q => {
  const attrByCategory = {
    routine:"discipline,vitality", health:"vitality", academic:"intelligence",
    financial:"discipline", life:"intelligence", special:"discipline"
  };
  const attribute = q.attribute || attrByCategory[q.category] || questAttribute(q);
  return { ...q, attribute, xp: Math.round(num(q.reward) * DIFF_XP_MULT[q.difficulty]) };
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

/* ============================================================
   VANISHING / COOLDOWN REWARD CONFIG
   ============================================================ */
const VANISHING_REWARDS = {
  energyPotions: { id:'energyPotions', name:'⚡ Energy Drink (500ml)', description:'Temporary +50% Alertness. Warning: May cause [Restless Night] status', cost:80, type:'limit_cooldown', limit:1, cooldownHours:28, resetType:'after_cooldown', timeRestricted:true, allowedHours:{ start:8, end:18 }, buff:{ attr:"vitality", amount:2.0, note:"Alertness" }, debuff:{ attr:"vitality", amount:-1.5, note:"Restless Night" } },
  aquella: { id:'aquella', name:'⚡ Aquella (Sparkling Water)', description:'Temporary +50% Alertness. Warning: May cause [Restless Night] status', cost:20, type:'limit_cooldown', limit:1, cooldownHours:12, resetType:'after_cooldown', buff:{ attr:"vitality", amount:1.0, note:"Alertness" }, debuff:{ attr:"vitality", amount:-0.5, note:"Restless Night (mild)" } },
  cig: { 
        id:'cig', 
        name:'🚬 Cigarette (Puffs)', 
        description:'Cause relaxation, fatigue & slowness', 
        cost:1, //+1
        type:'limit_cooldown', 
        limit:57, //-3
        resetType:'daily', 
        debuff:{ attr:"vitality", 
        amount:-0.3, 
        note:"Fatigue" }
        },
  
  weed: { 
  id:'weed', 
  name:'🌿 Weed (Puffs)', 
  description:'May cause sleepiness, slowness, and hunger', 
  cost:2, //+1
  type:'limit_cooldown', 
  limit:30, //-2
  resetType:'daily',
  debuff:{ attr:"discipline", 
            amount:-0.4, 
            note:"Slowness" }
        },
            
  joint: { 
    id:'joint', 
    name:'🌿 Weed (Joint)', 
    description:'May cause sleepiness, slowness, and hunger', 
    cost: 59, //+4
    type:'limit_cooldown', 
    limit:1, 
    cooldownHours:13, //+1
    resetType:'after_cooldown', 
    debuff:{ attr:"discipline", 
        amount:-1.5, note:"Slowness" } 
  },
  
  twizzas: { 
    id:'twizzas', 
    name:'⚡ Twizza (200ml)', 
    description:'+10% Energy Spike, -15% Hydration, +8g Glucose Debuff', 
    cost:16, //+1
    type:'limit_cooldown', 
    limit:4, //-1
    resetType:'daily', 
    buff:{ attr:"vitality", 
        amount:0.8, 
        note:"Energy Spike" }, 
        debuff:{ attr:"vitality", 
        amount:-0.2, 
        note:"Glucose spike" } 
  },
        
  bigchip: { id:'bigchip', 
    name:'🥔 Chips ~ 90g', 
    description:'+15 Dopamine, -30% hydration, +800mg sodium debuff', 
    cost:22, //+2
    type:'limit_cooldown', 
    limit:1, 
    cooldownHours:8.5, //0.5
    resetType:'after_cooldown', 
    buff:{ attr:"discipline", 
        amount:0.6, 
        note:"Dopamine" }, 
    debuff:{ attr:"vitality", 
        amount:-0.8, 
        note:"Sodium load" } 
  },
  
  smallchip: { id:'smallchip', 
    name:'🥔 Chips ~ 15g', 
    description:'+15 Dopamine, -30% hydration, +800mg sodium debuff', 
    cost:10, //+1
    type:'limit_cooldown', 
    limit:3, 
    cooldownHours:8.5, //0.5
    resetType:'after_cooldown', 
    buff:{ attr:"discipline", 
        amount:0.3, note:"Dopamine" }, 
    debuff:{ attr:"vitality", 
    amount:-0.3, 
    note:"Sodium load (mild)" } 
  },
  
  pornvids: { id:'pornvids', 
    name:'💦 Masturbation', 
    description:'+100% Instant Dopamine Spike, -40% Motivation. Warning: May trigger [self loathing] curse', 
    cost:50, //+5
    type:'limit_cooldown', 
    limit:1, 
    cooldownHours:13, //+1
    resetType:'after_cooldown', 
    buff:{ attr:"discipline", 
    amount:1.0, 
    note:"Dopamine Spike" }, 
    debuff:{ attr:"discipline", 
        amount:-2.0, 
        note:"Motivation dip" } 
      
  }
};
const REWARD_TIERS = [
  { id:'snacks', name:'Snacks', color:'#00aaff', description:'Snack Rewards', rewards:[ VANISHING_REWARDS.smallchip, VANISHING_REWARDS.twizzas, VANISHING_REWARDS.bigchip, VANISHING_REWARDS.aquella, VANISHING_REWARDS.energyPotions ] },
  { id:'weed', name:'Weed', color:'#00aaff', description:'Weed Rewards', rewards:[ VANISHING_REWARDS.weed, VANISHING_REWARDS.joint ] },
  { id:'other', name:'Other', color:'#00aaff', description:'Miscellaneous Rewards', rewards:[ VANISHING_REWARDS.cig, VANISHING_REWARDS.pornvids ] }
];
const REWARD_DEFAULTS = Object.keys(VANISHING_REWARDS);

/* ============================================================
   DEFAULT STATE
   ============================================================ */
const defaultState = () => {
  const dqs = {};
  DEFAULT_QUESTS.forEach(q=>{ dqs[q.id] = { progress:0, lastCompleted:null, totalCompletions:0, streakDays:0 }; });
  return {
    started:false,
    profile:{name:"PLAYER",title:"The Unawakened",heightCm:162.6,baselineWeight:50,currentWeight:50,weightLog:[{date:today(),kg:50}]},
    level:1,xp:0,totalXp:0,points:0,questsCleared:0,streak:0,lastQuestDate:"",
    attributes:{strength:5,intelligence:55,discipline:5,vitality:5,agility:5},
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
    archivedQuests:[],
    rewardTracking:{},
    inventory:{},                 /* v5.2: banked daily leftovers */
    inventoryLastBankedDate:null, /* v5.2: idempotency guard */
    purchases:[], activity:[], achievements:[],
    filter:"all", questCatFilter:"all",
    body:{ muscles:{}, hygiene:{} },
    buffs:[],
    history:{ water:[], quests:[], attributes:{}, weekly:[], workouts:[] }
  };
};

/* ============================================================
   SANITIZE
   ============================================================ */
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
    /* v5.2: sanitize inventory entries */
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
  return out;
}

/* ============================================================
   LOAD / SAVE
   ============================================================ */
let state = loadState();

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
  }catch(e){ return defaultState(); }
}
function save(){ localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }

/* ============================================================
   LOG / TOAST / XP / POINTS
   ============================================================ */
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
  if(levels){ playLevelUpSound(); toast("LEVEL UP", `You reached level ${state.level}.`); }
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

/* ============================================================
   INVENTORY (v5.2) — banked daily leftovers
   ============================================================ */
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
/* Bank unused daily-reset uses exactly once per day rollover. */
function bankDailyLeftovers(){
  const todayStr = getTodayDateString();
  if(state.inventoryLastBankedDate === todayStr) return 0;
  let bankedTotal = 0;
  Object.keys(VANISHING_REWARDS).forEach(id=>{
    if(!isDailyResetReward(id)) return;
    const cfg = VANISHING_REWARDS[id];
    const t = state.rewardTracking[id];
    if(!t) return;
    /* If the tracking date is not today, the day has rolled over.
       Bank whatever unused uses remained from the last active day. */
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

/* ============================================================
   STREAK
   ============================================================ */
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

/* ============================================================
   QUEST ENGINE
   ============================================================ */
function getDefaultState(id){
  if(!state.defaultQuestsState[id]) state.defaultQuestsState[id] = { progress:0, lastCompleted:null, totalCompletions:0, streakDays:0 };
  if(state.defaultQuestsState[id].streakDays === undefined) state.defaultQuestsState[id].streakDays = 0;
  return state.defaultQuestsState[id];
}
function findQuestById(id){
  const d = DEFAULT_QUESTS.find(q=>q.id===id);
  if(d) return d;
  return state.customQuests.find(q=>q.id===id) || null;
}
function isQuestOnCooldown(q, st){
  if(!q.isDefault || !st || !st.lastCompleted) return false;
  if(q.resetInterval === "continuous") return false;
  const last = new Date(st.lastCompleted);
  const now = new Date();
  switch(q.resetInterval){
    case "daily": return last.toDateString() === now.toDateString();
    case "weekly": { const w = new Date(now); w.setDate(w.getDate()-7); return last > w; }
    case "monthly": return last.getMonth()===now.getMonth() && last.getFullYear()===now.getFullYear();
    case "custom_days": return q.resetDays ? Math.floor((now-last)/86400000) < q.resetDays : false;
    case "custom_hours": return q.resetHours ? (now-last)/3600000 < q.resetHours : false;
    default: return false;
  }
}
function resetDefaultQuestsIfNeeded(){
  const now = new Date();
  const lastResetStr = state.defaultQuestsLastReset || "";
  if(lastResetStr === today()) return;
  DEFAULT_QUESTS.forEach(q=>{
    const st = getDefaultState(q.id);
    if(q.resetInterval === "daily"){
      st.progress = 0;
    } else if(q.resetInterval === "continuous"){
      if(st.lastCompleted){
        const last = new Date(st.lastCompleted);
        const lastDay = new Date(last); lastDay.setHours(0,0,0,0);
        const yest = new Date(now); yest.setDate(yest.getDate()-1); yest.setHours(0,0,0,0);
        const diff = Math.floor((yest - lastDay)/86400000);
        if(diff > 1){ st.progress = 0; st.streakDays = 0; }
      }
    } else if(q.resetInterval === "custom_days" && q.resetDays>0){
      if(st.lastCompleted){
        const days = Math.floor((now - new Date(st.lastCompleted))/86400000);
        if(days >= q.resetDays){ st.progress = 0; st.lastCompleted = null; }
      }
    } else if(q.resetInterval === "custom_hours" && q.resetHours>0){
      if(st.lastCompleted){
        const hrs = (now - new Date(st.lastCompleted))/3600000;
        if(hrs >= q.resetHours){ st.progress = 0; st.lastCompleted = null; }
      }
    }
  });
  if(now.getDay()===1){
    DEFAULT_QUESTS.filter(q=>q.resetInterval==="weekly").forEach(q=>{
      const st = getDefaultState(q.id); st.progress=0; st.lastCompleted=null;
    });
  }
  if(now.getDate()===1){
    DEFAULT_QUESTS.filter(q=>q.resetInterval==="monthly").forEach(q=>{
      const st = getDefaultState(q.id); st.progress=0; st.lastCompleted=null;
    });
  }
  state.defaultQuestsLastReset = today();
  dailyMaintenance();
}

function dailyMaintenance(){
  state.history = state.history || { water:[], quests:[], attributes:{}, weekly:[], workouts:[] };
  ATTR_KEYS.forEach(k=>{ if(!Array.isArray(state.history.attributes[k])) state.history.attributes[k] = []; });

  if(state.water.date !== today()){
    state.history.water.push(num(state.water.ml));
    if(state.history.water.length > 30) state.history.water.shift();
    state.water = { date: today(), ml: 0 };
  }

  /* v5.2: bank unused daily-reset reward uses before anything else */
  bankDailyLeftovers();

  const lastByAttr = {};
  (state.history.quests||[]).forEach(q=>{ lastByAttr[q.attr] = q.date; });
  ATTR_KEYS.forEach(attr=>{
    const last = lastByAttr[attr];
    if(!last) return;
    const days = daysBetween(last, today());
    if(days >= 7 && num(state.attributes[attr]) > 0){
      loseAttribute(attr, 1, `Neglected ${days} days`);
    }
  });

  const wk = getCurrentWeekKey();
  const existing = (state.history.weekly||[]).find(w=>w.weekKey===wk);
  if(!existing && (state.history.quests||[]).length){
    const weekStart = new Date(wk + "T00:00:00").getTime();
    const weekQuests = state.history.quests.filter(q=> new Date(q.date).getTime() >= weekStart);
    if(weekQuests.length){
      const perAttr = {};
      weekQuests.forEach(q=>{ perAttr[q.attr] = (perAttr[q.attr]||0) + num(q.gain); });
      state.history.weekly.push({
        weekKey: wk,
        quests: weekQuests.length,
        xp: weekQuests.reduce((s,q)=>s+num(q.xp),0),
        rp: weekQuests.reduce((s,q)=>s+num(q.rp),0),
        perAttr
      });
      if(state.history.weekly.length > 26) state.history.weekly.shift();
    }
  }
}

function visibleQuests(){
  const out = [];
  DEFAULT_QUESTS.forEach(q=>{
    const st = getDefaultState(q.id);
    if(q.resetInterval !== "continuous" && isQuestOnCooldown(q, st)) return;
    out.push({ quest:q, progress: st.progress||0, isDefault:true });
  });
  state.customQuests.forEach(q=>{
    out.push({ quest:q, progress: q.progress||0, isDefault:false });
  });
  return out;
}
function activeQuestCount(){
  return visibleQuests().filter(({quest, progress}) => progress < quest.maxProgress).length;
}
function syncWaterQuests(){
  const ml = state.water.date===today() ? num(state.water.ml) : 0;
  DEFAULT_QUESTS.filter(q=>q.waterThreshold).forEach(q=>{
    const st = getDefaultState(q.id);
    if(isQuestOnCooldown(q, st)) return;
    if(ml >= q.waterThreshold && (st.progress||0) < 1){
      st.progress = 1;
    }
  });
}
function updateQuestProgress(id){
  const q = findQuestById(id);
  if(!q) return;
  const st = getDefaultState(id);
  const cur = q.isDefault ? (st.progress||0) : (q.progress||0);
  if(cur >= q.maxProgress){ showClaimConfirm(q); return; }
  const next = Math.min(q.maxProgress, cur+1);
  if(q.isDefault){ st.progress = next; }
  else { q.progress = next; }
  playXPSound();
  save();
  if(next >= q.maxProgress){
    playQuestComplete();
    showClaimConfirm(q);
  } else {
    toast("PROGRESS", `${q.name} · ${next}/${q.maxProgress}`);
  }
  render();
}

/* ============================================================
   CLAIM QUEST
   ============================================================ */
function claimQuest(id){
  const q = findQuestById(id);
  if(!q) return;
  const st = q.isDefault ? getDefaultState(id) : q;
  const cur = q.isDefault ? (st.progress||0) : (q.progress||0);
  if(cur < q.maxProgress) return;

  const xp = num(q.xp);
  const baseRp = num(q.reward);
  /* RP scales 10% per level above 1, capped at 2× */
  const rpMult = Math.min(2, 1 + (state.level - 1) * 0.10);
  const rp = Math.round(baseRp * rpMult);

  addXP(xp, `Quest: ${q.name}`, "quest");
  addPoints(rp, `Quest: ${q.name}`, "quest");
  state.questsCleared++;

  const attr   = questAttribute(q);
  const base   = attributeGainForQuest(q);
  const before = num(state.attributes[attr]);
  const actual = gainAttribute(attr, base, `Quest: ${q.name}`);
  const after  = num(state.attributes[attr]);
  if(actual > 0){
    toast("ATTRIBUTE UP", `${attr.toUpperCase()} ${before.toFixed(1)} → ${after.toFixed(1)} (+${actual.toFixed(2)})`);
  }
  if(attr !== "discipline" && actual > 0){
    gainAttribute("discipline", Math.max(0.5, actual/2), "Consistency");
  }

  if(q.hygieneKey){ recordHygiene(q.hygieneKey); }

  const t = today();
  if(state.lastQuestDate !== t){
    const y = new Date(); y.setDate(y.getDate()-1);
    const ymd = `${y.getFullYear()}-${String(y.getMonth()+1).padStart(2,"0")}-${String(y.getDate()).padStart(2,"0")}`;
    state.streak = state.lastQuestDate === ymd ? state.streak+1 : 1;
    state.lastQuestDate = t;
  }

  state.history = state.history || { water:[], quests:[], attributes:{}, weekly:[], workouts:[] };
  state.history.quests.push({ date:t, id:q.id, name:q.name, attr, gain:actual, xp, rp, kind:"quest" });
  if(state.history.quests.length > 200) state.history.quests.shift();

  if(q.isDefault && q.resetInterval === "continuous"){
    const dst = getDefaultState(q.id);
    if(dst.lastCompleted){
      const lastDay = new Date(dst.lastCompleted); lastDay.setHours(0,0,0,0);
      const yest = new Date(); yest.setDate(yest.getDate()-1); yest.setHours(0,0,0,0);
      if(lastDay.getTime() === yest.getTime()) dst.streakDays = (dst.streakDays||0)+1;
      else if(lastDay.getTime() !== new Date().setHours(0,0,0,0)) dst.streakDays = 1;
    } else {
      dst.streakDays = 1;
    }
    dst.lastCompleted = new Date().toISOString();
    dst.totalCompletions = (dst.totalCompletions||0) + 1;
    dst.progress = Math.max(dst.progress||0, 1);
  } else if(q.isDefault){
    const dst = getDefaultState(q.id);
    dst.lastCompleted = new Date().toISOString();
    dst.totalCompletions = (dst.totalCompletions||0) + 1;
    dst.progress = 0;
  } else {
    state.customQuests = state.customQuests.filter(x=>x.id!==q.id);
    state.archivedQuests.push({...q, completedAt:new Date().toISOString(), claimedReward:rp});
  }

  log("Quest completed", q.name, "⚔", `+${rp} RP`, "quest");
  save();
  checkAchievements();
  playQuestComplete();
  showPointsAnimation(rp);
  showAchievementNotification(q, xp, rp);
  showSoloNotification(q, rp, q.resetInterval==="continuous" ? "streak" : "quest");
  render();
}

/* ============================================================
   SOLO LEVELING NOTIFICATIONS
   ============================================================ */
let soloNotifQueue = [];
function ensureNotifStack(){
  let el = document.getElementById("soloNotificationStack");
  if(!el){ el = document.createElement("div"); el.id="soloNotificationStack"; document.body.appendChild(el); }
  return el;
}
function showSoloNotification(quest, reward, type="quest"){
  createSparkles();
  const stack = ensureNotifStack();
  const id = "notif-"+Date.now()+"-"+Math.random().toString(36).slice(2,7);
  const el = document.createElement("div");
  el.className = `solo-notification ${type}`;
  el.id = id;
  const icon = type==="streak" ? "🔥" : type==="xp" ? "✨" : type==="purchase" ? "🪙" : "⚔️";
  const title = type==="streak" ? "STREAK BONUS!" : type==="xp" ? "XP EARNED!" : type==="purchase" ? "REWARD PURCHASED" : "QUEST COMPLETED";
  const time = new Date().toLocaleTimeString("en-ZA",{hour12:false,hour:"2-digit",minute:"2-digit"});
  el.innerHTML = `
    <div class="notification-header">
      <div class="notification-title"><span>${icon}</span> ${title}</div>
      <button class="notification-close" data-notif-close="${id}">×</button>
    </div>
    <div class="notification-content"><strong>${escapeHtml(quest.name)}</strong></div>
    <div class="notification-value">${type==="purchase" ? "-" : "+"}${reward} ${type==="purchase" ? "RP" : "RP"}</div>
    <div class="notification-footer"><span>${time}</span><span>${type==="purchase" ? "Balance: "+fmt(state.points)+" RP" : "Quest System"}</span></div>
  `;
  stack.appendChild(el);
  soloNotifQueue.push(id);
  setTimeout(()=>{ removeSoloNotif(id); }, 5000);
}
function removeSoloNotif(id){
  const el = document.getElementById(id);
  if(el){
    el.style.transition = "opacity .25s, transform .25s";
    el.style.opacity = "0"; el.style.transform = "translateX(20px)";
    setTimeout(()=>el.remove(), 260);
  }
  soloNotifQueue = soloNotifQueue.filter(x=>x!==id);
}
function createSparkles(){
  for(let i=0;i<5;i++){
    setTimeout(()=>{
      const s = document.createElement("div");
      s.className = "sparkle";
      s.style.left = (Math.random()*100)+"vw";
      s.style.top  = (Math.random()*100)+"vh";
      document.body.appendChild(s);
      setTimeout(()=>s.remove(), 1000);
    }, i*90);
  }
}
function showPointsAnimation(points){
  const a = document.createElement("div");
  a.className = "points-animation";
  a.textContent = `+${points} RP`;
  a.style.left = (15 + Math.random()*70)+"vw";
  a.style.top  = (15 + Math.random()*70)+"vh";
  document.body.appendChild(a);
  setTimeout(()=>a.remove(), 1400);
}
function showAchievementNotification(quest, xp, rp){
  const n = document.createElement("div");
  n.className = "achievement-notification";
  let streakInfo = "";
  if(quest.isDefault && quest.resetInterval === "continuous"){
    const st = getDefaultState(quest.id);
    streakInfo = `<p style="color:var(--red);font-weight:700">🔥 ${st.streakDays||1}-DAY STREAK</p>`;
  }
  n.innerHTML = `
    <h3>${quest.resetInterval==="continuous" ? "🔥" : "🏆"} QUEST COMPLETED</h3>
    <p><strong>${escapeHtml(quest.name)}</strong></p>
    <p>${escapeHtml(quest.description||"")}</p>
    ${streakInfo}
    <div class="achievement-reward">+${rp} RP · +${xp} XP</div>
  `;
  document.body.appendChild(n);
  setTimeout(()=>{
    n.style.transition = "opacity .4s, transform .4s";
    n.style.opacity = "0";
    n.style.transform = "translate(-50%,-90px)";
    setTimeout(()=>n.remove(), 420);
  }, 2600);
}

/* ============================================================
   CLAIM / DELETE CONFIRM MODALS
   ============================================================ */
function showClaimConfirm(q){
  const st = q.isDefault ? getDefaultState(q.id) : q;
  const prog = q.isDefault ? (st.progress||0) : (q.progress||0);
  const total = q.isDefault ? (st.totalCompletions||0) : 0;
  const attr = questAttribute(q);
  const baseGain = attributeGainForQuest(q);
  const curvedGain = curveGain(baseGain, state.attributes[attr]);
  const intervalInfo = !q.isDefault ? "" :
    q.resetInterval==="continuous" ? `<p class="muted">Streak mode — complete again tomorrow.</p>` :
    q.resetInterval==="custom_days" ? `<p class="muted">Resets every ${q.resetDays} days.</p>` :
    q.resetInterval==="daily" ? `<p class="muted">Resets tomorrow.</p>` : "";
  openModal("CLAIM QUEST REWARD", `
    <div class="confirm-box">
      <p><strong>${escapeHtml(q.name)}</strong></p>
      <p class="muted">${escapeHtml(q.description||"")}</p>
      <p><strong>Requirement:</strong> ${escapeHtml(q.requirement||"—")}</p>
      <p><strong>Progress:</strong> ${prog}/${q.maxProgress}${q.isDefault?` · Completed ${total}×`:""}</p>
      <p><strong>Trains:</strong> ${attr.toUpperCase()} (+${curvedGain.toFixed(2)} projected)</p>
      ${intervalInfo}
      <p style="color:var(--gold);font:700 16px var(--display)">Reward: ${num(q.reward)} RP · ${num(q.xp)} XP</p>
    </div>
    <div class="modal-actions">
      <button type="button" class="btn btn-outline" data-cancel>CANCEL</button>
      <button type="button" class="btn btn-primary" id="claimYesBtn">CLAIM REWARD</button>
    </div>
  `, ()=>false);
  setTimeout(()=>{
    const yes = document.getElementById("claimYesBtn");
    if(yes) yes.onclick = ()=>{ closeModal(); claimQuest(q.id); };
  },0);
}
function showDeleteConfirm(q){
  if(q.isDefault){ toast("PROTECTED", "Default quests cannot be deleted."); return; }
  openModal("DELETE QUEST", `
    <div class="confirm-box">
      <p><strong>${escapeHtml(q.name)}</strong></p>
      <p class="muted">${escapeHtml(q.description||"")}</p>
      <p><strong>Reward:</strong> ${num(q.reward)} RP · ${num(q.xp)} XP</p>
      <p style="color:var(--red)">⚠️ This cannot be undone.</p>
    </div>
    <div class="modal-actions">
      <button type="button" class="btn btn-outline" data-cancel>CANCEL</button>
      <button type="button" class="btn btn-primary" id="delYesBtn" style="background:linear-gradient(100deg,#ff3366,#ff6682)">DELETE</button>
    </div>
  `, ()=>false);
  setTimeout(()=>{
    const yes = document.getElementById("delYesBtn");
    if(yes) yes.onclick = ()=>{
      closeModal();
      state.customQuests = state.customQuests.filter(x=>x.id!==q.id);
      state.archivedQuests.push({...q, deletedAt:new Date().toISOString(), deleted:true});
      log("Quest deleted", q.name, "⚔", "", "quest");
      save(); playNotification(); toast("QUEST DELETED", q.name); render();
    };
  },0);
}

/* ============================================================
   ACHIEVEMENTS
   ============================================================ */
const ACHIEVEMENT_DEFS = [
  ["first_quest","First Blood","Complete your first quest.","⚔", ()=>state.questsCleared>=1],
  ["five_quests","Momentum","Complete five quests.","🔥", ()=>state.questsCleared>=5],
  ["ten_quests","Relentless","Complete ten quests.","🏆", ()=>state.questsCleared>=10],
  ["twentyfive_quests","Machine","Complete 25 quests.","⚙", ()=>state.questsCleared>=25],
  ["fifty_quests","Obsessive","Complete 50 quests.","💠", ()=>state.questsCleared>=50],
  ["level_five","Awakening","Reach level 5.","✧", ()=>state.level>=5],
  ["level_ten","Ascendant","Reach level 10.","✦", ()=>state.level>=10],
  ["level_twenty","Apex","Reach level 20.","⭐", ()=>state.level>=20],
  ["streak_three","On a Roll","3-day streak.","🔥", ()=>state.streak>=3],
  ["streak_seven","Unbroken","7-day streak.","🔥", ()=>state.streak>=7],
  ["streak_thirty","Eternal Flame","30-day streak.","🔥", ()=>state.streak>=30],
  ["int_ten","Student","Reach 10 Intelligence.","🎓", ()=>state.attributes.intelligence>=10],
  ["int_twentyfive","Scholar","Reach 25 Intelligence.","🎓", ()=>state.attributes.intelligence>=25],
  ["int_fifty","Sage","Reach 50 Intelligence.","🎓", ()=>state.attributes.intelligence>=50],
  ["str_ten","Iron Apprentice","Reach 10 Strength.","⚔", ()=>state.attributes.strength>=10],
  ["str_twentyfive","Warrior","Reach 25 Strength.","⚔", ()=>state.attributes.strength>=25],
  ["str_fifty","Berserker","Reach 50 Strength.","⚔", ()=>state.attributes.strength>=50],
  ["disc_ten","Habit Former","Reach 10 Discipline.","▥", ()=>state.attributes.discipline>=10],
  ["disc_twentyfive","Self-Made","Reach 25 Discipline.","▥", ()=>state.attributes.discipline>=25],
  ["disc_fifty","Unstoppable","Reach 50 Discipline.","▥", ()=>state.attributes.discipline>=50],
  ["vit_ten","Healthy","Reach 10 Vitality.","✚", ()=>state.attributes.vitality>=10],
  ["vit_twentyfive","Robust","Reach 25 Vitality.","✚", ()=>state.attributes.vitality>=25],
  ["vit_fifty","Immortal","Reach 50 Vitality.","✚", ()=>state.attributes.vitality>=50],
  ["agi_ten","Quick","Reach 10 Agility.","⚡", ()=>state.attributes.agility>=10],
  ["agi_twentyfive","Nimble","Reach 25 Agility.","⚡", ()=>state.attributes.agility>=25],
  ["agi_fifty","Phantom","Reach 50 Agility.","⚡", ()=>state.attributes.agility>=50],
  ["first_workout","Iron Path","Log your first workout.","◈", ()=>state.workouts.length>=1],
  ["ten_workouts","Dedicated","Log 10 workouts.","◈", ()=>state.workouts.length>=10],
  ["nutrition_log","Fuelled","Log your first meal.","✚", ()=>state.meals.length>=1],
  ["thirty_meals","Nutritionist","Log 30 meals.","✚", ()=>state.meals.length>=30],
  ["first_purchase","Claimed Reward","Make your first shop purchase.","◇", ()=>state.purchases.length>=1],
  ["ten_purchases","Regular","Make 10 purchases.","◇", ()=>state.purchases.length>=10],
  ["water_day","Hydrated","Hit 3L water in one day.","💧", ()=>state.water.date===today() && state.water.ml>=3000],
  ["balanced","Well-Rounded","All attributes at 20+.","⬡", ()=>ATTR_KEYS.every(k=>state.attributes[k]>=20)],
  ["balanced_high","Elite Build","All attributes at 40+.","⬢", ()=>ATTR_KEYS.every(k=>state.attributes[k]>=40)]
];
function checkAchievements(){
  let changed = false;
  ACHIEVEMENT_DEFS.forEach(([id,name,desc,icon,test])=>{
    if(!state.achievements.includes(id) && test()){
      state.achievements.push(id);
      log("Achievement unlocked", name, icon);
      toast("ACHIEVEMENT UNLOCKED", name);
      changed = true;
    }
  });
  if(changed) save();
}

/* ============================================================
   SAFE SETTER HELPERS
   ============================================================ */
function setText(id, val){ const el = $(id); if(el) el.textContent = val; }
function setHtml(id, val){ const el = $(id); if(el) el.innerHTML = val; }
function setWidth(id, pct){ const el = $(id); if(el) el.style.width = pct + "%"; }

/* ============================================================
   RENDER — main pipeline
   ============================================================ */
function render(){
  const t = totals();
  const xpPct = Math.min(100, state.xp / xpNeeded() * 100);
  const calPct = Math.min(100, t.cal / state.targets.calories * 100);

  const aw = $("awakening"); if(aw) aw.classList.toggle("hidden", state.started);
  const sh = $("appShell"); if(sh) sh.classList.toggle("hidden", !state.started);
  if(!state.started) return;

  setText("sidebarName", state.profile.name);
  setText("mainName", state.profile.name);
  setText("playerTitle", state.profile.title);
  setText("sidebarRank", rank());
  setText("rankChip", rank());
  setText("sidebarLevel", state.level);
  setText("levelNumber", `LV. ${state.level}`);
  setText("xpCurrent", fmt(state.xp));
  setText("xpNeeded", fmt(xpNeeded()));
  setText("totalXp", `TOTAL XP: ${fmt(state.totalXp)}`);
  setText("xpPercent", `${Math.floor(xpPct)}% TO NEXT LEVEL`);
  setWidth("xpBar", xpPct);

  setText("combatPower", String(combatPower()).padStart(3,"0"));
  setText("questsCleared", state.questsCleared);

  const streakInfo = currentStreak();
  const streakEl = $("streakValue");
  if(streakEl){
    if(streakInfo.atRisk) streakEl.innerHTML = `${streakInfo.count} <em>DAYS · ${streakInfo.hoursLeft}h LEFT</em>`;
    else if(streakInfo.count === 0) streakEl.innerHTML = `0 <em>DAYS</em>`;
    else streakEl.innerHTML = `${streakInfo.count} <em>DAYS</em>`;
  }

  const pv = $("pointsValue"); if(pv) pv.innerHTML = `${fmt(state.points)} <em>RP</em>`;
  setText("headerPoints", fmt(state.points));
  setText("shopPoints", fmt(state.points));
  setText("inventoryPoints", fmt(state.points));
  setText("achievementValue", state.achievements.length);

  /* v5.2: sidebar inventory badge */
  const invCount = totalInventoryCount();
  const invBadge = $("inventoryNavCount");
  if(invBadge){
    invBadge.textContent = invCount > 0 ? invCount : "";
    invBadge.style.display = invCount > 0 ? "" : "none";
  }

  setText("todayLabel", new Date().toLocaleDateString(undefined,{weekday:"short",day:"2-digit",month:"short",year:"numeric"}).toUpperCase());

  const activeList = visibleQuests().filter(({quest,progress})=>progress<quest.maxProgress).slice(0,4);
  setText("dailyQuestCount", `${activeQuestCount()} ACTIVE`);
  setText("questNavCount", activeQuestCount());
  setHtml("dashboardQuests", activeList.length
    ? activeList.map(({quest}) => `
        <div class="compact-quest">
          <div class="quest-symbol">⚔</div>
          <div class="compact-quest-main">
            <strong>${escapeHtml(quest.name)}</strong>
            <small>${escapeHtml(quest.category.toUpperCase())} · ${quest.difficulty}</small>
          </div>
          <div class="reward-mini">+${quest.xp} XP<br>+${quest.reward} RP</div>
        </div>`).join("")
    : '<div class="empty-state">No active quests. Create a new mission.</div>');

  setText("calorieTotal", fmt(t.cal));
  setText("proteinTotal", `${fmt(t.protein)}g`);
  setText("waterTotal", `${(state.water.date===today()?state.water.ml/1000:0).toFixed(2)}L`);
  setText("calorieTarget", fmt(state.targets.calories));
  const ring = $("calorieRing"); if(ring) ring.style.strokeDashoffset = 308 - (308*calPct/100);

  const dashAttr = $("dashboardAttributes");
  if(dashAttr) renderBars(dashAttr);

  const ins = insight();
  setText("systemInsightTitle", ins.title);
  setText("systemInsight", ins.text);
  const insEl = $("systemInsightTitle")?.closest(".intelligence-panel");
  if(insEl && ins.rationale) insEl.title = "Triggered by: " + ins.rationale;

  setHtml("dashboardActivity", activityHTML(state.activity.slice(0,5)));

  renderQuests();
  renderNutrition();
  renderTraining();
  renderAttributes();
  renderShop();
  renderInventory();
  renderAchievements();
  renderHistory();
  renderAcademic();
  renderAvatar();
  renderContradictions();
  renderMuscleGrid();
  renderHygiene();
  renderBuffBar();
  renderNutritionIntelligence();
}

/* ============================================================
   AVATAR
   ============================================================ */
function renderAvatar(){
  const logEntries = (state.profile.weightLog||[]).slice().sort((a,b)=>a.date.localeCompare(b.date));
  const current = num(state.profile.currentWeight || state.profile.baselineWeight || 50);
  const base = num(state.profile.baselineWeight || 50);
  const height = Math.max(1, num(state.profile.heightCm || 162.6));
  const delta = current - base;
  const build = Math.max(.88, Math.min(1.16, 1 + delta*.012));
  const recentTraining = state.workouts.filter(w=>(Date.now()-new Date(w.timestamp).getTime()) < 30*86400000).length;
  const mealDays = new Set(state.meals.map(m=>m.date)).size;

  document.querySelectorAll(".avatar-large.anime-avatar, .evolution-avatar").forEach(el=>{
    el.style.setProperty("--body-width", build.toFixed(3));
    el.style.setProperty("--training-glow", Math.min(.75, recentTraining*.08));
    el.style.setProperty("--fuel-glow", Math.min(.45, mealDays*.025));
  });

  const bmi = current / ((height/100)**2);
  setText("bodyHeight", `${height.toFixed(1)} cm`);
  setText("bodyWeight", `${current.toFixed(1)} kg`);
  setText("bodyBmi", bmi.toFixed(1));

  let trend = "BASELINE", stage = "BASELINE FORM";
  if(logEntries.length>1){
    const prior = logEntries[logEntries.length-2].kg;
    const diff = current - prior;
    trend = diff>.2 ? `+${diff.toFixed(1)} kg` : diff<-.2 ? `${diff.toFixed(1)} kg` : "STABLE";
    stage = delta>.8 ? "BUILDING FORM" : delta<-.8 ? "LOWER MASS TREND" : "ADAPTATION PHASE";
  }
  setText("bodyTrend", trend);
  setText("avatarStage", `${stage} · ${rank()}`);
  const pct = Math.max(0, Math.min(100, 50 + delta*8));
  setWidth("avatarProgress", pct);
  setText("avatarProgressLabel", `${logEntries.length} weigh-in${logEntries.length===1?"":"s"} recorded · ${delta>=0?"+":""}${delta.toFixed(1)} kg from baseline`);
  setText("avatarScienceNote", `The illustration changes subtly from recorded weight trends. Food logs show intake, and workouts show training exposure; neither can determine body-fat or muscle changes on its own. Use consistent weekly weigh-ins. BMI is a screening measure, not a diagnosis; ${bmi<18.5?"this reading is below the adult 18.5 reference threshold, so arrange a GP or dietitian assessment for an individual evaluation and safe plan.":"interpret this value alongside health history and clinical context."}`);
}

/* ============================================================
   ACADEMIC
   ============================================================ */
const gradeFor = p => p>=90?"A+":p>=80?"A":p>=70?"B":p>=60?"C":p>=50?"D":"F";
function sectionAS(key){ return state.academic[key].reduce((n,s)=>n+num(s.percentage),0); }
function average(key){ const a = state.academic[key]; return a.length ? sectionAS(key)/a.length : 0; }
function subjectMatch(name){
  const n = name.toLowerCase().replace(/s$/,"");
  return state.academic.highschool.find(x=>x.name.toLowerCase().replace(/s$/,"")===n) || null;
}
function renderAcademic(){
  const hs = state.academic.highschool, fe = state.academic.furtherEducation;
  const hsAS = sectionAS("highschool"), feAS = sectionAS("furtherEducation");
  const all = [...hs, ...fe];
  const avg = hs.length && fe.length ? average("highschool")*.6 + average("furtherEducation")*.4
             : hs.length ? average("highschool") : average("furtherEducation");
  const best = all.slice().sort((a,b)=>b.percentage-a.percentage)[0];
  setText("academicAverage", `${avg.toFixed(1)}%`);
  setWidth("academicMeter", Math.min(100,avg));
  setText("academicSubjectCount", all.length);
  setText("academicBestSubject", best ? best.name : "—");
  setText("academicImprovement", `${Math.max(0,100-avg).toFixed(1)}%`);
  setText("academicHsAS", hsAS);
  setText("academicFeAS", feAS);
  setText("academicTotalAS", hsAS + feAS);
  setText("academicHsAverage", `${average("highschool").toFixed(1)}%`);
  setText("academicFeAverage", `${average("furtherEducation").toFixed(1)}%`);
  setText("qualifierAS", `${hsAS} AS`);
  const subjectHtml = list => list.length ? list.map(x=>`
    <div class="academic-subject">
      <div><strong>${escapeHtml(x.name)}</strong><small>${gradeFor(x.percentage)} GRADE</small></div>
      <b>${x.percentage}%</b>
      <div class="progress-track"><div class="progress-fill" style="width:${Math.max(0,Math.min(100,x.percentage))}%"></div></div>
    </div>`).join("")
    : '<div class="empty-state">No further education subjects recorded yet.</div>';
  setHtml("academicHighSchool", subjectHtml(hs));
  setHtml("academicFurther", subjectHtml(fe));
  setHtml("academicCourses", state.courses.map(c=>{
    const req = c.requirements.map(r=>{
      const s = subjectMatch(r.subject);
      const ok = !!s && s.percentage >= r.minPercentage;
      return `<div class="req-line"><span>${escapeHtml(r.subject)} ≥ ${r.minPercentage}%</span><b class="${ok?"met":"not-met"}">${s?`${s.percentage}%`:"Not added"}</b></div>`;
    }).join("");
    const asOk = hsAS >= c.minAS;
    const ok = asOk && c.requirements.every(r=>{ const s = subjectMatch(r.subject); return s && s.percentage >= r.minPercentage; });
    return `<article class="academic-course ${ok?"unlocked":"locked"}">
      <div class="course-top"><h3>${escapeHtml(c.name)}</h3><span>${ok?"UNLOCKED":"LOCKED"}</span></div>
      <div class="req-line"><span>Minimum AS</span><b class="${asOk?"met":"not-met"}">${c.minAS} · Current ${hsAS}</b></div>
      ${req}
      <p>${ok?"All custom checks currently met.":"One or more custom thresholds remain unmet."}</p>
    </article>`;
  }).join(""));
}

/* ============================================================
   BARS / INSIGHT / ACTIVITY
   ============================================================ */
function renderBars(container){
  container.innerHTML = Object.entries(state.attributes).map(([k,v])=>`
    <div class="attribute-row">
      <span>${k.toUpperCase()}</span>
      <div class="progress-track"><div class="progress-fill" style="width:${Math.min(100,num(v))}%"></div></div>
      <strong>${num(v).toFixed(1)}</strong>
    </div>`).join("");
}

function insight(){
  const active = activeQuestCount();
  const t = totals();
  const w = state.water.date === today() ? num(state.water.ml) : 0;
  const hour = new Date().getHours();
  const phase = hour < 12 ? "morning" : hour < 18 ? "midday" : "evening";

  const attrs = Object.entries(state.attributes).sort((a,b)=>num(a[1])-num(b[1]));
  const weakest = attrs[0];
  const strongest = attrs[attrs.length-1];
  const spread = num(strongest[1]) - num(weakest[1]);

  const cleared = state.questsCleared || 0;
  const hasFood = t.cal > 0;
  const hasWater = w > 0;
  const caloriesLow = hasFood && t.cal < 1200 && hour >= 14;
  const caloriesHigh = t.cal > 3500;
  const hydrationRatio = Math.min(1, w / 2500);

  const hist = state.history || { water:[], quests:[], attributes:{}, weekly:[] };
  const last7Water = (hist.water||[]).slice(-7);
  const waterTrend = last7Water.length >= 3
    ? last7Water.reduce((s,v)=>s+num(v),0)/last7Water.length : null;

  const now = Date.now();
  const week = 7*86400000;
  const q7 = (hist.quests||[]).filter(q=> now - new Date(q.date).getTime() < week).length;
  const q14 = (hist.quests||[]).filter(q=>{
    const d = now - new Date(q.date).getTime(); return d >= week && d < 2*week;
  }).length;
  const questMomentum = (q7 > q14 && q7 >= 3) ? "rising" :
                        (q7 < q14 && q7 < 2) ? "falling" : "steady";

  const lastByAttr = {};
  (hist.quests||[]).forEach(q=>{ lastByAttr[q.attr] = q.date; });
  const neglected = ATTR_KEYS
    .map(k=>({ k, last: lastByAttr[k] || null }))
    .filter(x=>x.last)
    .sort((a,b)=> new Date(a.last) - new Date(b.last))[0];

  const streakInfo = currentStreak();
  const streak = streakInfo.count;
  const fmtS = s => s[0].toUpperCase() + s.slice(1);

  const weekStart = now - week;
  const gainsThisWeek = {};
  ATTR_KEYS.forEach(k=>{
    const arr = (hist.attributes?.[k] || []);
    gainsThisWeek[k] = arr.filter(x=> new Date(x.date).getTime() >= weekStart)
                         .reduce((s,x)=>s+num(x.gain),0);
  });
  const fastestAttr = Object.entries(gainsThisWeek).sort((a,b)=>b[1]-a[1])[0];

  const firstActivity = (state.activity||[]).slice(-1)[0];
  const daysActive = firstActivity ? Math.max(1, daysBetween(firstActivity.date, new Date())) : 1;

  const contradictions = detectContradictions();
  if(contradictions.length){
    const top = contradictions[0];
    return {
      title: `${top.severity.toUpperCase()} — ${top.evidence}`,
      text: top.text,
      rationale: `contradiction:${top.severity}`
    };
  }

  if(cleared === 0 && !hasFood && !hasWater){
    return {
      title: "No signal yet.",
      text: `The System has nothing to observe. ${phase === "morning" ? "The day is open." : "The day is moving."} Complete one small quest — even a two-minute one — and a baseline will begin to form.`,
      rationale: "questsCleared=0, no food, no water"
    };
  }

  if(w < 500 && hour >= 12){
    return {
      title: "Hydration is the bottleneck.",
      text: `Only ${w} ml logged today, and it's ${hour}:00. Water is the cheapest input you have — fix it before adding objectives.`,
      rationale: `water=${w}ml, hour=${hour}`
    };
  }

  if(!hasFood && hour >= 14){
    return {
      title: "Nutrition data missing.",
      text: `No meals logged and the day is over half gone. The nutrition dashboard is guessing — log what you've eaten.`,
      rationale: "no meals, hour>=14"
    };
  }

  if(caloriesLow){
    return {
      title: "Fuel intake is low.",
      text: `${t.cal} kcal logged by ${hour}:00. Either you're under-logging or under-eating — both distort the picture.`,
      rationale: `cal=${t.cal}, hour=${hour}`
    };
  }

  if(caloriesHigh){
    return {
      title: "Calorie ceiling exceeded.",
      text: `${t.cal} kcal logged today. Not a verdict — a data point. If it's a pattern, the trend is the signal.`,
      rationale: `cal=${t.cal}`
    };
  }

  if(streak >= 3 && hydrationRatio >= 0.6 && active > 0 && spread < 15){
    return {
      title: `Momentum holding — ${streak}-day streak.`,
      text: `${state.profile.name}, ${daysActive} days in. Attributes balanced (spread ${spread}). ${questMomentum==="rising" ? "Quest pace rising week-over-week." : "No correction needed."}${fastestAttr && fastestAttr[1] > 0 ? ` Fastest growth: ${fastestAttr[0]} (+${fastestAttr[1].toFixed(1)} this week).` : ""}`,
      rationale: `streak=${streak}, spread=${spread}, momentum=${questMomentum}`
    };
  }

  if(spread >= 25){
    return {
      title: `Imbalance: ${weakest[0]} vs ${strongest[0]}.`,
      text: `${fmtS(strongest[0])} is ${num(strongest[1]).toFixed(1)}/100 while ${weakest[0]} is ${num(weakest[1]).toFixed(1)}/100 — a ${spread.toFixed(1)}-point gap.${neglected && neglected.k===weakest[0] ? ` ${fmtS(weakest[0])} hasn't been trained since ${new Date(neglected.last).toLocaleDateString()}.` : ""} Narrow the gap with a targeted quest.`,
      rationale: `spread=${spread.toFixed(1)}`
    };
  }

  if(waterTrend !== null && w > 0 && w < waterTrend * 0.7){
    return {
      title: "Hydration below your baseline.",
      text: `You're at ${w} ml against a 7-day average of ${Math.round(waterTrend)} ml — ${Math.round(waterTrend-w)} ml behind your own normal. Drift, not crisis.`,
      rationale: `water=${w}ml, 7-day avg=${Math.round(waterTrend)}ml`
    };
  }

  if(neglected){
    const days = daysBetween(neglected.last, today());
    if(days >= 5){
      return {
        title: `${neglected.k} going cold.`,
        text: `${fmtS(neglected.k)} hasn't been trained in ${days} days. Attributes drift down after 7. A single quest now resets the clock.`,
        rationale: `${neglected.k} last trained ${days} days ago`
      };
    }
  }

  if(questMomentum === "falling"){
    return {
      title: "Quest pace falling.",
      text: `${q7} quests this week vs ${q14} last week. Not a failure — a wobble. One small quest today reverses the trend.`,
      rationale: `this week=${q7}, last week=${q14}`
    };
  }

  if(active === 0){
    return {
      title: "Quest board cleared.",
      text: `All missions complete. Lowest attribute: ${weakest[0]} (${num(weakest[1]).toFixed(1)}/100). Create one challenge that trains it.`,
      rationale: "active quests=0"
    };
  }

  if(phase === "morning"){
    return {
      title: `Morning brief — ${state.profile.name}.`,
      text: `${rank()} · LV.${state.level} · ${fmt(combatPower())} CP · ${daysActive}d active. Weakest: ${weakest[0]} (${num(weakest[1]).toFixed(1)}/100).${streakInfo.atRisk ? ` Streak at risk — ${streakInfo.hoursLeft}h left today.` : ""} Set the tone with one quest before noon.`,
      rationale: "phase=morning"
    };
  }
  if(phase === "evening"){
    const remaining = activeQuestCount();
    return {
      title: `Evening close — ${state.profile.name}.`,
      text: `${remaining} active quest${remaining===1?"":"s"} remaining. ${streakInfo.atRisk ? `Streak at risk — ${streakInfo.hoursLeft}h left.` : streak > 0 ? `${streak}-day streak safe.` : "No streak yet."} Weakest: ${weakest[0]}. ${hasWater ? "" : "Water still unlogged."}`,
      rationale: "phase=evening"
    };
  }
  return {
    title: `Watching: ${weakest[0]}.`,
    text: `${fmtS(weakest[0])} is your lowest attribute at ${num(weakest[1]).toFixed(1)}/100.${questMomentum==="rising" ? " Quest pace is rising." : ""} No red flags. This is a planning prompt, not a diagnosis.`,
    rationale: "default"
  };
}

function activityHTML(items){
  return items.length ? items.map(a=>`
    <div class="activity-item">
      <div class="activity-icon">${a.icon||"✧"}</div>
      <div class="activity-copy"><strong>${escapeHtml(a.title)}</strong><small>${escapeHtml(a.detail)} · ${new Date(a.date).toLocaleString()}</small></div>
      <div class="activity-value">${escapeHtml(a.value||"")}</div>
    </div>`).join("")
    : '<div class="empty-state">No recorded activity yet. Your actions will appear here.</div>';
}

/* ============================================================
   QUESTS VIEW
   ============================================================ */
function renderQuests(){
  const all = visibleQuests();
  const active = all.filter(x=>x.progress < x.quest.maxProgress);
  setText("availableQuests", active.length);
  setText("completedQuests", state.questsCleared);
  setText("questXpEarned", fmt(
    state.activity.filter(a=>a.source==="quest" && a.title==="XP acquired")
      .reduce((s,a)=>s + Number((a.value||"").replace(/[^\d]/g,"")||0), 0)
  ));
  setText("questRpEarned", fmt(
    state.activity.filter(a=>a.source==="quest" && a.title==="Reward Points acquired")
      .reduce((s,a)=>s + Number((a.value||"").replace(/[^\d]/g,"")||0), 0)
  ));

  let list = all;
  if(state.questCatFilter && state.questCatFilter !== "all"){
    list = list.filter(({quest}) => quest.category === state.questCatFilter);
  }
  if(state.filter === "active"){
    list = list.filter(({quest,progress}) => progress < quest.maxProgress);
  } else if(state.filter === "completed"){
    list = state.archivedQuests.map(q=>({quest:q, progress:q.maxProgress, isDefault:false, archived:true}));
  }

  const groups = {};
  list.forEach(item=>{
    const cat = item.quest.category || "custom";
    if(!groups[cat]) groups[cat] = [];
    groups[cat].push(item);
  });

  const container = $("questList");
  if(!container) return;
  if(!list.length){
    container.innerHTML = '<div class="empty-state">No quests in this category.</div>';
    return;
  }

  container.innerHTML = QUEST_CATEGORIES
    .filter(cat => groups[cat.id] && groups[cat.id].length)
    .map(cat => {
      const items = groups[cat.id].map(({quest, progress, isDefault, archived}) => questCardHtml(quest, progress, isDefault, archived)).join("");
      return `<div class="quest-category-group ${cat.id}" style="grid-column:1/-1">
        <div class="category-header">${escapeHtml(cat.name)} <small>${groups[cat.id].length} ITEM${groups[cat.id].length===1?"":"S"}</small></div>
        <div class="quest-grid">${items}</div>
      </div>`;
    }).join("");
}
function questCardHtml(quest, progress, isDefault, archived){
  const canClaim = progress >= quest.maxProgress;
  const intervalBadge = isDefault ? intervalBadgeHtml(quest) : "";
  const tags = (quest.tags||[]).map(t=>`<span class="quest-tag ${escapeHtml(t)}">${escapeHtml(t)}</span>`).join("");
  const helper = isDefault ? questHelperHtml(quest) : "";
  const deleteBtn = (!isDefault && !archived)
    ? `<button class="delete-quest-btn" data-delete-quest="${quest.id}" title="Delete custom quest">×</button>` : "";
  const percent = Math.min(100, progress / quest.maxProgress * 100);
  const attr = questAttribute(quest);

  return `<article class="quest-card ${canClaim?"ready":""} ${archived?"completed":""}" data-cat="${escapeHtml(quest.category)}" data-quest-id="${quest.id}">
    ${deleteBtn}
    <div class="quest-card-head">
      <span class="difficulty ${escapeHtml(quest.difficulty)}">${escapeHtml(quest.difficulty)} · ${escapeHtml(quest.category.toUpperCase())}</span>
      <span class="muted">${canClaim?"✓ READY":"ACTIVE"}</span>
    </div>
    <h3>${escapeHtml(quest.name)} ${intervalBadge}</h3>
    <p>${escapeHtml(quest.description||"")}</p>
    <div class="quest-tags">${tags}<span class="quest-tag attr">▥ ${attr}</span></div>
    <div class="quest-helper"><strong>Requirement:</strong> ${escapeHtml(quest.requirement||"—")}</div>
    <div class="quest-progress-row ${canClaim?"ready":""}">
      <div class="progress-track"><div class="progress-fill" style="width:${percent}%"></div></div>
      <b>${progress}/${quest.maxProgress}</b>
    </div>
    ${helper}
    <div class="quest-rewards"><span>✦ ${quest.xp} XP</span><span>◆ ${quest.reward} RP</span></div>
    <div class="quest-card-foot">
      <small>${archived ? "COMPLETED" : (isDefault ? "SYSTEM QUEST" : "CUSTOM QUEST")}</small>
      ${canClaim
        ? `<button class="btn btn-primary" data-claim-quest="${quest.id}">${isDefault ? "🔄 CLAIM & RESET" : "🏆 CLAIM REWARD"}</button>`
        : `<button class="btn btn-outline" data-progress-quest="${quest.id}">＋ PROGRESS</button>`}
    </div>
  </article>`;
}
function intervalBadgeHtml(quest){
  const map = {
    daily:{label:"DAILY"}, weekly:{label:"WEEKLY"}, monthly:{label:"MONTHLY"},
    continuous:{label:"STREAK"},
    custom_days:{label:`${quest.resetDays}D`},
    custom_hours:{label:`${quest.resetHours}H`}
  };
  const info = map[quest.resetInterval];
  if(!info) return "";
  return `<span class="interval-badge ${quest.resetInterval}">${info.label}</span>`;
}
function questHelperHtml(quest){
  const st = getDefaultState(quest.id);
  if(quest.resetInterval === "continuous"){
    return `<div class="quest-helper streak">🔥 Streak: ${st.streakDays||0} day${(st.streakDays||0)===1?"":"s"}${st.lastCompleted && new Date(st.lastCompleted).toDateString()===new Date().toDateString() ? " · completed today" : " · complete today!"}</div>`;
  }
  if(st.lastCompleted){
    const last = new Date(st.lastCompleted);
    const now = new Date();
    let nextText = "";
    if(quest.resetInterval === "daily"){
      const t = new Date(last); t.setDate(t.getDate()+1); t.setHours(0,0,0,0);
      const h = Math.ceil((t-now)/3600000);
      nextText = `Resets in ${h}h`;
    } else if(quest.resetInterval === "custom_days" && quest.resetDays){
      const t = new Date(last); t.setDate(t.getDate()+quest.resetDays); t.setHours(0,0,0,0);
      const d = Math.ceil((t-now)/86400000);
      nextText = `Resets in ${d}d`;
    } else if(quest.resetInterval === "weekly"){
      const t = new Date(last); t.setDate(t.getDate()+7); t.setHours(0,0,0,0);
      nextText = `Resets in ${Math.ceil((t-now)/86400000)}d`;
    } else if(quest.resetInterval === "monthly"){
      const t = new Date(last); t.setMonth(t.getMonth()+1); t.setDate(1); t.setHours(0,0,0,0);
      nextText = `Resets in ${Math.ceil((t-now)/86400000)}d`;
    }
    if(nextText) return `<div class="quest-helper ready">✅ Completed · ${nextText}</div>`;
  }
  return "";
}

/* ============================================================
   NUTRITION RENDER
   ============================================================ */
function renderNutrition(){
  const t = totals();
  const w = state.water.date===today() ? num(state.water.ml) : 0;
  setText("nutritionCalories", fmt(t.cal));
  setText("nutritionTargetText", `${fmt(state.targets.calories)} kcal`);
  setWidth("nutritionCalorieBar", Math.min(100, t.cal/state.targets.calories*100));

  const macroHtml = [
    ["Protein", t.protein, state.targets.protein, "g"],
    ["Carbohydrates", t.carbs, state.targets.carbs, "g"],
    ["Fat", t.fat, state.targets.fat, "g"]
  ].map(([n,v,g,u])=>`
    <div class="macro-row">
      <div class="macro-row-head"><span>${n}</span><b>${fmt(v)} / ${fmt(g)}${u}</b></div>
      <div class="progress-track"><div class="progress-fill" style="width:${Math.min(100, v/g*100)}%"></div></div>
    </div>`).join("");
  setHtml("macroRows", macroHtml);

  setText("waterLitres", (w/1000).toFixed(2));
  setText("waterGoal", state.targets.water);
  setHtml("waterCups", Array.from({length:Math.ceil(state.targets.water*5)}, (_,i)=>
    `<div class="water-cup ${w > i*200 ? "filled":""}" title="${(i+1)*200} ml"></div>`).join(""));

  setHtml("mealList", activityHTML(state.meals.slice().reverse().map(m=>({
    title:m.name,
    detail:`${m.cal} kcal · ${m.protein}g protein · ${m.date}`,
    date:m.timestamp, icon:"✚", value:""
  }))));
}

function renderNutritionIntelligence(){
  const t = totals();
  const meals = mealsToday();
  const insightEl = $("nutritionInsight");
  const tagsEl = $("nutritionTags");
  const microsEl = $("nutritionMicros");

  if(insightEl){
    if(!meals.length){
      insightEl.textContent = "No meals logged yet today. Log food and the System will analyze it.";
    } else {
      const caloriePct = state.targets.calories ? Math.round(t.cal / state.targets.calories * 100) : 0;
      const proteinPct = state.targets.protein ? Math.round(t.protein / state.targets.protein * 100) : 0;
      const parts = [];
      parts.push(`${meals.length} meal${meals.length===1?"":"s"} logged.`);
      parts.push(`${fmt(t.cal)} kcal (${caloriePct}% of target).`);
      parts.push(`Protein ${Math.round(t.protein)}g (${proteinPct}% of target).`);
      if(t.fiber > 0) parts.push(`Fiber ${Math.round(t.fiber)}g.`);
      insightEl.textContent = parts.join(" ");
    }
  }
  if(tagsEl){
    const tagCounts = {};
    meals.forEach(m=>{
      const food = (typeof FOODS !== "undefined") ? FOODS.find(f=>f.id===m.foodId || f.name===m.name) : null;
      if(food && Array.isArray(food.tags)){
        food.tags.forEach(tg=>{ tagCounts[tg] = (tagCounts[tg]||0) + 1; });
      }
    });
    const tags = Object.entries(tagCounts).sort((a,b)=>b[1]-a[1]);
    if(!tags.length){
      tagsEl.innerHTML = "";
    } else {
      tagsEl.innerHTML = tags.map(([tg,cnt])=>
        `<span class="sys-tag ${escapeHtml(tg)}">${escapeHtml(tg)} · ${cnt}</span>`
      ).join("");
    }
  }
  if(microsEl){
    microsEl.innerHTML = `
      <div class="sys-micro-cell"><small>FIBER</small><strong>${(t.fiber||0).toFixed(1)} g</strong></div>
      <div class="sys-micro-cell"><small>SODIUM</small><strong>${Math.round(t.sodium||0)} mg</strong></div>
      <div class="sys-micro-cell"><small>POTASSIUM</small><strong>${Math.round(t.potassium||0)} mg</strong></div>
      <div class="sys-micro-cell"><small>CALCIUM</small><strong>${Math.round(t.calcium||0)} mg</strong></div>
      <div class="sys-micro-cell"><small>IRON</small><strong>${(t.iron||0).toFixed(1)} mg</strong></div>
      <div class="sys-micro-cell"><small>SUGAR</small><strong>${(t.sugar||0).toFixed(1)} g</strong></div>
    `;
  }
}

/* ============================================================
   TRAINING RENDER
   ============================================================ */
function renderTraining(){
  setText("workoutCount", state.workouts.length);
  setText("trainingMinutes", fmt(state.workouts.reduce((s,w)=>s+num(w.minutes),0)));
  const week = new Date(); week.setDate(week.getDate()-7);
  setText("weeklyWorkouts", state.workouts.filter(w=>new Date(w.timestamp)>=week).length);
  setText("trainingXp", fmt(state.workouts.reduce((s,w)=>s+num(w.xp),0)));

  const list = $("workoutList");
  if(!list) return;

  if(!state.workouts.length){
    list.innerHTML = '<div class="empty-state">No workouts logged yet. Tap ＋ LOG WORKOUT to start.</div>';
    return;
  }

  const byEx = {};
  state.workouts.forEach(w=>{
    const key = w.exerciseId || w.name;
    if(!byEx[key]) byEx[key] = {
      name: w.exerciseName || w.name,
      group: w.group || "—",
      sets:0, reps:0, weight:0
    };
    const wSets = Array.isArray(w.sets) ? w.sets : null;
    const wSetsNum = wSets ? wSets.length : num(w.sets||1);
    const wReps    = wSets ? wSets.reduce((s, x) => s + num(x.reps), 0) : num(w.reps||1);
    const wWeight  = wSets ? wSets.reduce((m, x) => Math.max(m, num(x.weight||0)), 0) : num(w.weight||0);
    byEx[key].sets   += wSetsNum;
    byEx[key].reps   += wReps;
    byEx[key].weight  = Math.max(byEx[key].weight, wWeight);
  });

  const summaryHtml = Object.values(byEx).map(e=>
    `<span>${escapeHtml(e.name)}<b>${e.sets}×${e.reps}${e.weight?" @"+e.weight+"kg":""}</b></span>`
  ).join("");

  const rowsHtml = state.workouts.slice().reverse().map(w=>{
    const wSets = Array.isArray(w.sets) ? w.sets : null;
    const totalSets = wSets ? wSets.length : num(w.sets||1);
    const totalReps = wSets ? wSets.reduce((s, x) => s + num(x.reps), 0) : num(w.reps||1);
    const topWeight = wSets ? wSets.reduce((m, x) => Math.max(m, num(x.weight||0)), 0) : num(w.weight||0);
    const repBreakdown = wSets ? wSets.map(x => num(x.reps)).join("/") : null;
    return `<div class="lift-row">
      <div class="lift-name">${escapeHtml(w.exerciseName || w.name)}
        ${w.group ? `<small> · ${escapeHtml(w.group)}</small>` : ""}
      </div>
      <div class="lift-sets">${totalSets}×</div>
      <div class="lift-reps">${repBreakdown || totalReps}</div>
      <div class="lift-weight${topWeight?"":" empty"}">${topWeight ? topWeight+"kg" : "—"}</div>
      <div class="lift-date">${w.date}</div>
    </div>`;
  }).join("");

  list.innerHTML = `
    <div class="lift-summary">${summaryHtml}</div>
    <div class="lift-log">${rowsHtml}</div>
  `;
}

/* ============================================================
   MUSCLE GRID
   ============================================================ */
function renderMuscleGrid(){
  const grid = $("muscleGrid");
  if(!grid) return;
  ensureBody();
  const cards = MUSCLE_GROUPS.map(g=>{
    const m = state.body.muscles[g];
    const stale = m.lastTrained && daysBetween(m.lastTrained, today()) >= 7;
    const never = !m.lastTrained;
    const cls = (stale || never) ? "stale" : "";
    const load = num(m.load).toFixed(1);
    const pct = Math.min(100, (m.load / 20) * 100);
    const lastText = m.lastTrained ? `${daysBetween(m.lastTrained, today())}d ago` : "never";
    return `<div class="sys-muscle-card ${cls}">
      <h4>${g}</h4>
      <span class="load">${load}</span>
      <div class="meta">${m.sessions||0} session${(m.sessions||0)===1?"":"s"} · last ${lastText}</div>
      <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
    </div>`;
  }).join("");
  grid.innerHTML = cards;

  const derived = derivedAgility();
  const legSessions = state.body.muscles.legs?.sessions || 0;
  const coreSessions = state.body.muscles.core?.sessions || 0;
  const mobSessions = state.body.muscles.mobility?.sessions || 0;
  const derEl = $("derivedAgility");
  if(derEl){
    derEl.innerHTML = `<strong>Derived agility:</strong> ${derived}/100 — legs ${legSessions} session${legSessions===1?"":"s"}, core ${coreSessions}, mobility ${mobSessions}. Agility in this model is earned from leg, core, and mobility work — not granted on principle.`;
  }
}

/* ============================================================
   HYGIENE / APPEARANCE RENDER
   ============================================================ */
function renderHygiene(){
  const grid = $("hygieneGrid");
  if(!grid) return;
  ensureHygiene();
  const items = HYGIENE_ITEMS.map(item=>{
    const st = hygieneState(item.key);
    let cls = "ok", label = "fresh";
    if(!isFinite(st.days)){ cls = "crit"; label = "never logged"; }
    else if(st.overdueDays >= 3){ cls = "crit"; label = `${st.days}d — overdue`; }
    else if(st.overdueDays >= 1){ cls = "warn"; label = `${st.days}d — late`; }
    else { cls = "ok"; label = `${st.days}d ago`; }
    return `<div class="sys-hygiene-item ${cls}">
      <span class="label">${item.label}</span>
      <span class="days">${label}</span>
    </div>`;
  }).join("");
  grid.innerHTML = items;

  setText("appearanceIndex", appearanceIndex().toFixed(1) + "/100");
  setText("cleanlinessScore", cleanlinessScore().toFixed(1) + "%");

  const warnEl = $("hygieneWarning");
  if(warnEl){
    const overdue = HYGIENE_ITEMS
      .map(i=>({ item:i, st:hygieneState(i.key) }))
      .filter(x=>!x.st.ok && isFinite(x.st.days) && x.st.overdueDays >= 1)
      .sort((a,b)=>b.st.overdueDays - a.st.overdueDays);
    if(overdue.length){
      const worst = overdue[0];
      const isCrit = worst.st.overdueDays >= 3;
      warnEl.classList.add("visible");
      warnEl.classList.toggle("crit", isCrit);
      warnEl.textContent = `${isCrit?"⚠ CRITICAL:":"Notice:"} ${worst.item.label} is ${worst.st.overdueDays} day${worst.st.overdueDays===1?"":"s"} overdue. Last logged ${worst.st.days} days ago.`;
    } else {
      warnEl.classList.remove("visible");
      warnEl.textContent = "";
    }
  }
}

/* ============================================================
   CONTRADICTIONS RENDER
   ============================================================ */
function renderContradictions(){
  const el = $("contradictionBanner");
  if(!el) return;
  const list = detectContradictions();
  if(!list.length){
    el.innerHTML = '<div class="empty-state">No contradictions detected. Your logged actions are consistent.</div>';
    return;
  }
  el.innerHTML = list.map(c=>`
    <div class="sys-contradiction-item ${escapeHtml(c.severity)}">
      <span class="sev">${escapeHtml(c.severity)} priority</span>
      <span class="text">${escapeHtml(c.text)}</span>
      <span class="evidence">evidence: ${escapeHtml(c.evidence)}</span>
    </div>
  `).join("");
}

/* ============================================================
   BUFF BAR
   ============================================================ */
function renderBuffBar(){
  const el = $("buffBar");
  if(!el) return;
  const buffs = activeBuffs();
  if(!buffs.length){
    el.innerHTML = '<div class="empty-state">No active buffs or debuffs.</div>';
    return;
  }
  el.innerHTML = buffs.map(b=>{
    const isBuff = num(b.amount) >= 0;
    const cls = isBuff ? "buff" : "debuff";
    const sign = isBuff ? "+" : "";
    let timerText = "";
    if(b.expiresAt){
      const remain = Math.max(0, new Date(b.expiresAt).getTime() - Date.now());
      const hrs = Math.floor(remain / 3600000);
      const mins = Math.floor((remain % 3600000) / 60000);
      timerText = `${hrs}h ${mins}m`;
    }
    return `<span class="sys-buff-chip ${cls}">
      <span class="chip-label">${escapeHtml(b.label||"effect")}</span>
      <span class="chip-amount">${sign}${num(b.amount).toFixed(2)}</span>
      ${timerText ? `<span class="chip-timer">${timerText}</span>` : ""}
    </span>`;
  }).join("");
}

/* ============================================================
   ATTRIBUTES RENDER
   ============================================================ */
function renderAttributes(){
  const descriptions = {
    strength:"Resistance training, progressive overload and physical tasks.",
    intelligence:"Deliberate learning, problem solving and focused study.",
    discipline:"Following through on planned actions consistently.",
    vitality:"Sleep, nutrition, hydration and recovery habits.",
    agility:"Mobility, coordination, speed and adaptable movement."
  };
  const grid = $("attributeDetailGrid");
  if(!grid) return;
  grid.innerHTML = Object.entries(state.attributes).map(([k,v])=>`
    <article class="attribute-detail">
      <div class="attribute-detail-head"><h3>${k.toUpperCase()}</h3><strong>${num(v).toFixed(1)}<small style="font-size:10px;color:var(--muted)"> /100</small></strong></div>
      <p>${descriptions[k]}</p>
      <div class="progress-track"><div class="progress-fill" style="width:${Math.min(100,num(v))}%"></div></div>
      <button class="text-btn" data-attribute="${k}">UPDATE VALUE ↗</button>
    </article>`).join("");
}

/* ============================================================
   REWARD SHOP
   ============================================================ */
let activeCountdowns = {};

function getRewardTracking(id){
  if(!state.rewardTracking[id]){
    state.rewardTracking[id] = {
      currentCount:0,
      cooldownStart:null,
      cooldownEnds:null,
      lastResetDate: getTodayDateString(),
      lastUpdated:new Date().toISOString()
    };
  }
  const t = state.rewardTracking[id];
  if(!t.lastResetDate) t.lastResetDate = getTodayDateString();
  return t;
}
function rewardInfo(rewardId){
  const cfg = VANISHING_REWARDS[rewardId];
  if(!cfg) return null;
  if(!cfg.type){
    return { type:'unlimited', currentCount:0, limit:0, remaining:Infinity, inCooldown:false, cooldownEnds:null, cooldownRemaining:0, cooldownTotal:0, available:true };
  }
  if(cfg.type === 'limit_cooldown'){
    const t = getRewardTracking(rewardId);
    const now = getSATime();
    const todayStr = getTodayDateString();

    /* --- DAILY RESET BRANCH --- */
    if(cfg.resetType === 'daily'){
      if(t.lastResetDate !== todayStr){
        /* v5.2: bank leftovers before resetting */
        bankDailyLeftovers();
      }
      return {
        type:'limit_cooldown',
        currentCount: t.currentCount,
        limit: cfg.limit,
        remaining: Math.max(0, cfg.limit - t.currentCount),
        cooldownHours: 0,
        inCooldown: false,
        cooldownEnds: null,
        cooldownRemaining: 0,
        cooldownTotal: 0,
        available: t.currentCount < cfg.limit,
        resetAtMidnight: true
      };
    }

    /* --- cooldown branch for everything else --- */
    const endDate = t.cooldownEnds ? new Date(t.cooldownEnds) : null;
    const validEnd = endDate && !isNaN(endDate.getTime());

    if(t.cooldownStart && (!validEnd || now >= endDate)){
      t.currentCount = 0; t.cooldownStart = null; t.cooldownEnds = null;
      t.lastUpdated = now.toISOString();
    }
    if(t.currentCount >= cfg.limit && !t.cooldownStart){
      t.currentCount = 0; t.lastUpdated = now.toISOString();
    }

    if(t.cooldownStart && validEnd && now < endDate){
      const cooldownRemaining = Math.max(0, (endDate.getTime() - now.getTime()) / 3600000);
      return { type:'limit_cooldown', currentCount:t.currentCount, limit:cfg.limit, remaining:0,
        cooldownHours:num(cfg.cooldownHours), inCooldown:true, cooldownEnds:t.cooldownEnds,
        cooldownRemaining, cooldownTotal:num(cfg.cooldownHours)*3600, available:false };
    }
    return { type:'limit_cooldown', currentCount:t.currentCount, limit:cfg.limit,
      remaining:Math.max(0, cfg.limit - t.currentCount), cooldownHours:num(cfg.cooldownHours),
      inCooldown:false, cooldownEnds:null, cooldownRemaining:0,
      cooldownTotal:num(cfg.cooldownHours)*3600, available:t.currentCount < cfg.limit };
  }
  return null;
}
function isRewardAvailable(reward){
  const info = rewardInfo(reward.id);
  if(!info) return true;
  if(reward.timeRestricted && !isWithinAllowedHours(reward)) return false;
  return info.available;
}
function recordRewardUsage(rewardId){
  const cfg = VANISHING_REWARDS[rewardId];
  if(!cfg || !cfg.type) return;
  if(cfg.type === 'limit_cooldown'){
    const t = getRewardTracking(rewardId);
    const now = getSATime();
    t.currentCount++;
    t.lastUpdated = now.toISOString();

    /* Daily-reset rewards don't start a rolling cooldown */
    if(cfg.resetType === 'daily') return;

    if(t.currentCount >= cfg.limit && !t.cooldownStart){
      const hours = num(cfg.cooldownHours);
      if(hours > 0){
        const ends = new Date(now.getTime() + hours * 3600000);
        t.cooldownStart = now.toISOString();
        t.cooldownEnds  = ends.toISOString();
      } else {
        t.currentCount = 0;
        t.cooldownStart = null;
        t.cooldownEnds = null;
      }
    }
  }
}
function applyRewardDebuff(reward){
  if(!reward.debuff) return;
  const { attr, amount, note } = reward.debuff;
  if(!attr || !amount) return;
  const lost = loseAttribute(attr, Math.abs(amount), `Reward: ${reward.name} (${note||"debuff"})`);
  if(lost > 0){
    toast("DEBUFF APPLIED", `${attr.toUpperCase()} -${lost.toFixed(2)} · ${note||""}`);
    addBuff({
      id: "debuff_"+reward.id,
      label: (note||"Debuff") + " (" + reward.name + ")",
      attr: attr,
      amount: -Math.abs(amount),
      expiresAt: new Date(Date.now() + 6*3600*1000).toISOString(),
      reason: "reward_debuff"
    });
  }
}
function applyRewardBuff(reward){
  if(!reward.buff) return;
  const { attr, amount, note } = reward.buff;
  if(!attr || !amount) return;
  const gained = gainAttribute(attr, Math.abs(amount), `Reward: ${reward.name} (${note||"buff"})`);
  if(gained > 0){
    toast("BUFF APPLIED", `${attr.toUpperCase()} +${gained.toFixed(2)} · ${note||""}`);
  }
  addBuff({
    id: "buff_"+reward.id,
    label: (note||"Buff") + " (" + reward.name + ")",
    attr: attr,
    amount: Math.abs(amount),
    expiresAt: new Date(Date.now() + 6*3600*1000).toISOString(),
    reason: "reward_buff"
  });
}
function formatCountdown(totalSeconds){
  if(totalSeconds < 0) totalSeconds = 0;
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = Math.floor(totalSeconds % 60);
  if(h > 0) return `${h}h ${String(m).padStart(2,'0')}m ${String(s).padStart(2,'0')}s`;
  return `${String(m).padStart(2,'0')}m ${String(s).padStart(2,'0')}s`;
}
function startLiveCountdown(rewardId, cooldownEndsISO, cooldownTotalSeconds, overlayElement){
  if(activeCountdowns[rewardId]){ clearInterval(activeCountdowns[rewardId]); delete activeCountdowns[rewardId]; }
  const cooldownEnd = new Date(cooldownEndsISO);
  if(!overlayElement) return;
  let widget = overlayElement.querySelector('.live-timer-widget');
  if(!widget){
    widget = document.createElement('div');
    widget.className = 'live-timer-widget';
    widget.innerHTML = `<div class="live-timer-display">--</div><div class="live-timer-track"><div class="live-timer-bar"></div></div>`;
    overlayElement.appendChild(widget);
  }
  const display = widget.querySelector('.live-timer-display');
  const bar = widget.querySelector('.live-timer-bar');
  const totalSeconds = (cooldownTotalSeconds && cooldownTotalSeconds > 0)
    ? cooldownTotalSeconds
    : Math.max(1, Math.floor((cooldownEnd.getTime() - getSATime().getTime())/1000));
  function tick(){
    const now = getSATime();
    const remainingSec = Math.max(0, Math.floor((cooldownEnd.getTime() - now.getTime())/1000));
    if(remainingSec <= 0){
      display.textContent = 'READY';
      widget.classList.add('timer-ready');
      bar.style.width = '100%';
      clearInterval(activeCountdowns[rewardId]);
      delete activeCountdowns[rewardId];
      setTimeout(()=>renderShop(), 1200);
      return;
    }
    display.textContent = formatCountdown(remainingSec);
    const progress = Math.max(0, Math.min(100, (remainingSec / totalSeconds) * 100));
    bar.style.width = progress + '%';
  }
  tick();
  activeCountdowns[rewardId] = setInterval(tick, 1000);
}
function clearAllCountdowns(){
  for(const id in activeCountdowns){ clearInterval(activeCountdowns[id]); delete activeCountdowns[id]; }
}
function renderShop(){
  clearAllCountdowns();
  const container = $("shopGrid");
  if(!container) return;
  let html = "";
  REWARD_TIERS.forEach(tier=>{
    html += `<div class="reward-tier tier-${tier.id}" style="grid-column:1/-1">`;
    html += `<div class="tier-header"><div>${escapeHtml(tier.name)}</div><div style="font-size:.8em">${escapeHtml(tier.description)}</div></div>`;
    html += `<div class="rewards-grid" id="rewards-${tier.id}">`;
    tier.rewards.forEach(r=>{ html += renderRewardCard(r); });
    html += `</div></div>`;
  });
  container.innerHTML = html;

  REWARD_TIERS.forEach(tier=>{
    tier.rewards.forEach(r=>{
      const cfg = VANISHING_REWARDS[r.id];
      if(!cfg || cfg.type !== 'limit_cooldown') return;
      const info = rewardInfo(r.id);
      if(!info.inCooldown || !info.cooldownEnds) return;
      const overlay = container.querySelector(`.hybrid-overlay[data-cooldown-ends="${info.cooldownEnds}"]`);
      if(overlay) startLiveCountdown(r.id, info.cooldownEnds, info.cooldownTotal, overlay);
    });
  });

  setHtml("purchaseHistory", activityHTML(state.purchases.slice().reverse().map(p=>({
    title:`Purchased ${p.name}`,
    detail:`${p.price} RP · ${p.date}${p.cooldownHours ? ' · Cooldown '+p.cooldownHours+'h' : ''}${p.source==='inventory' ? ' · FROM INVENTORY' : ''}`,
    date:p.timestamp, icon:"◇", value:`-${p.price} RP`
  }))));
}
function renderRewardCard(reward){
  const cfg = VANISHING_REWARDS[reward.id];
  const info = rewardInfo(reward.id);
  const canAfford = state.points >= reward.cost;
  const timeOK = !reward.timeRestricted || isWithinAllowedHours(reward);
  const available = info.available && timeOK;
  const disabled = !canAfford || !available;
  const banked = inventoryCount(reward.id);

  let html = `<div class="reward-item${disabled ? ' disabled' : ''}" data-reward-id="${reward.id}"`;
  if(disabled){
    let title = '';
    if(!canAfford) title = `You need ${reward.cost - state.points} more RP for this reward`;
    else if(!timeOK){
      const timeInfo = getTimeUntilAvailableForReward(reward);
      title = `Available only ${reward.allowedHours.start}:00–${reward.allowedHours.end}:00\nNext: ${timeInfo ? timeInfo.availableAt : reward.allowedHours.start+':00'}`;
    } else if(info.inCooldown){
      const end = new Date(info.cooldownEnds);
      title = `Cooldown: ${info.cooldownRemaining.toFixed(1)}h remaining\nAvailable: ${end.toLocaleString()}`;
    }
    if(title) html += ` title="${escapeHtml(title)}"`;
  }
  html += `>`;
  html += `<div class="reward-name">${escapeHtml(reward.name)}</div>`;
  html += `<div class="reward-description">${escapeHtml(reward.description)}</div>`;
  if(cfg && cfg.type === 'limit_cooldown'){
    html += `<div class="reward-usage">📦 ${info.currentCount}/${info.limit} uses</div>`;
  }
  /* v5.2: inventory banked badge */
  if(banked > 0){
    const days = inventoryDaysBanked(reward.id);
    const ageNote = days === null ? "" : (days === 0 ? " · banked today" : ` · banked ${days}d ago`);
    html += `<div class="reward-inventory-badge" title="Carried over from a previous day. Costs the same RP, does not touch today's limit or cooldown.">🏦 ${banked} in inventory${ageNote}</div>`;
  }
  html += `<div class="reward-cost"><span>${fmt(reward.cost)}</span> RP</div>`;
  if(!available){
    if(info.inCooldown){
      const end = new Date(info.cooldownEnds);
      const timeStr = end.toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'});
      html += `<div class="hybrid-overlay" data-cooldown-ends="${info.cooldownEnds}" data-cooldown-total="${info.cooldownTotal}" data-reward-id="${reward.id}">
        <div class="icon">⏳</div>
        <div class="message">On Cooldown</div>
        <div class="time">${info.currentCount}/${info.limit} used<br>${info.cooldownRemaining.toFixed(1)}h remaining<br>(${timeStr})</div>
      </div>`;
    } else if(!timeOK){
      const timeInfo = getTimeUntilAvailableForReward(reward);
      const h = reward.allowedHours;
      html += `<div class="time-restriction-overlay">
        <div class="icon">⏰</div>
        <div class="message">Available ${h.start}:00–${h.end}:00</div>
        <div class="time">Next: ${timeInfo ? timeInfo.availableAt : h.start+':00'}</div>
      </div>`;
    } else if(info.resetAtMidnight && info.currentCount >= info.limit){
      html += `<div class="time-restriction-overlay">
        <div class="icon">🌙</div>
        <div class="message">Daily limit reached</div>
        <div class="time">Resets at 00:00</div>
      </div>`;
    }
  }
  html += `</div>`;
  return html;
}
function buyReward(id){
  const r = VANISHING_REWARDS[id];
  if(!r) return;
  const banked = inventoryCount(id);
  /* v5.2: if banked uses exist, prompt BEFORE the normal purchase flow */
  if(banked > 0){
    openInventoryUsePrompt(r, 'shop');
    return;
  }
  if(!isRewardAvailable(r)){ toast("UNAVAILABLE", "This reward is on cooldown or outside its allowed time window."); return; }
  if(state.points < r.cost){ toast("TRANSACTION DENIED","Insufficient Reward Points."); return; }
  openRewardConfirmModal(r);
}
function openInventoryUsePrompt(reward, origin){
  const banked = inventoryCount(reward.id);
  const canAfford = state.points >= reward.cost;
  const days = inventoryDaysBanked(reward.id);
  const ageNote = days === null ? "" : (days === 0 ? "banked today" : `banked ${days} day${days===1?"":"s"} ago`);
  openModal("INVENTORY AVAILABLE", `
    <div class="confirm-box">
      <p><strong>${escapeHtml(reward.name)}</strong></p>
      <p class="muted">${escapeHtml(reward.description)}</p>
      <p style="color:var(--gold);font:700 14px var(--display)">🏦 You have ${banked} banked use${banked===1?"":"s"} in inventory${ageNote ? ` (${ageNote})` : ""}.</p>
      <p class="muted">Using a banked use costs the same <strong>${fmt(reward.cost)} RP</strong> as the shop item. It does <strong>not</strong> consume today's limit, does <strong>not</strong> trigger a cooldown, and applies the same effect${reward.buff?'s':''}${reward.debuff?' and debuffs':''}.</p>
      ${!canAfford ? `<p style="color:var(--red)">You need ${fmt(reward.cost - state.points)} more RP to use a banked use.</p>` : ""}
    </div>
    <div class="modal-actions">
      <button type="button" class="btn btn-outline" data-cancel>CANCEL</button>
      ${canAfford ? `<button type="button" class="btn btn-primary" id="useInventoryBtn">USE BANKED USE (${fmt(reward.cost)} RP)</button>` : ""}
    </div>
  `, ()=>false);
  setTimeout(()=>{
    const btn = document.getElementById("useInventoryBtn");
    if(btn) btn.onclick = ()=>{ closeModal(); executeInventoryUse(reward, origin); };
  }, 0);
}
function executeInventoryUse(reward, origin){
  const banked = inventoryCount(reward.id);
  if(banked <= 0){ toast("NO INVENTORY", "You have no banked uses left for this reward."); return; }
  if(state.points < reward.cost){ toast("TRANSACTION DENIED","Insufficient Reward Points."); return; }

  state.points -= reward.cost;
  const inv = getInventoryEntry(reward.id);
  inv.count = Math.max(0, inv.count - 1);

  /* Apply effects identically to a normal purchase */
  if(reward.buff) applyRewardBuff(reward);
  applyRewardDebuff(reward);

  const purchase = {
    id: uid(),
    name: reward.name,
    price: reward.cost,
    date: today(),
    timestamp: new Date().toISOString(),
    cooldownHours: null,
    timeRestricted: false,
    source: "inventory"
  };
  state.purchases.push(purchase);
  log("Inventory use", `${reward.name} · -${reward.cost} RP · banked (${inv.count} left)`, "🏦", `-${reward.cost} RP`, "inventory");
  checkAchievements();
  save();

  playCashSound();
  playRewardSound();
  showSoloNotification(reward, reward.cost, "purchase");
  toast("INVENTORY USE", `${reward.name} · ${reward.cost} RP spent · ${inv.count} banked left.`);
  render();
}
function openRewardConfirmModal(reward){
  const cfg = VANISHING_REWARDS[reward.id];
  const info = rewardInfo(reward.id);
  let warning = '';
  if(cfg && cfg.type === 'limit_cooldown'){
    const nextCount = info.currentCount + 1;
    warning = `\n📦 Pack usage: ${nextCount}/${cfg.limit}`;
    if(nextCount >= cfg.limit) warning += ` (FINAL USE)\n⚡ After this, ${cfg.cooldownHours}h cooldown begins`;
    else warning += `\n⚡ ${cfg.limit - nextCount + 1} uses remain before ${cfg.cooldownHours}h cooldown`;
  }
  if(reward.timeRestricted){
    const h = reward.allowedHours;
    warning += `\n⏰ Time restricted: ${h.start}:00 – ${h.end}:00`;
  }
  if(reward.buff){
    warning += `\n✦ Buff: ${reward.buff.attr.toUpperCase()} +${reward.buff.amount} (${reward.buff.note})`;
  }
  if(reward.debuff){
    warning += `\n⚠ Debuff: ${reward.debuff.attr.toUpperCase()} ${reward.debuff.amount} (${reward.debuff.note})`;
  }
  openModal("CONFIRM REWARD PURCHASE", `
    <div class="confirm-box">
      <p><strong>${escapeHtml(reward.name)}</strong></p>
      <p class="muted">${escapeHtml(reward.description)}</p>
      <p><strong>Cost:</strong> ${fmt(reward.cost)} RP</p>
      <p class="muted">Remaining after purchase: <strong>${fmt(state.points - reward.cost)} RP</strong></p>
      ${warning ? `<pre style="white-space:pre-wrap;font-family:var(--font);color:var(--gold);font-size:13px;border-left:2px solid var(--gold);padding-left:10px;margin-top:10px">${escapeHtml(warning.trim())}</pre>` : ''}
    </div>
    <div class="modal-actions">
      <button type="button" class="btn btn-outline" data-cancel>CANCEL</button>
      <button type="button" class="btn btn-primary" id="confirmPurchaseBtn">CONFIRM PURCHASE</button>
    </div>
  `, ()=>false);
  setTimeout(()=>{
    const btn = document.getElementById("confirmPurchaseBtn");
    if(btn) btn.onclick = ()=>{ closeModal(); executePurchase(reward); };
  }, 0);
}
function executePurchase(reward){
  if(!isRewardAvailable(reward)){ toast("UNAVAILABLE", "This reward is no longer available."); return; }
  if(state.points < reward.cost){ toast("TRANSACTION DENIED","Insufficient Reward Points."); return; }
  const cfg = VANISHING_REWARDS[reward.id];

  state.points -= reward.cost;
  recordRewardUsage(reward.id);

  /* Apply buff and/or debuff */
  if(reward.buff) applyRewardBuff(reward);
  applyRewardDebuff(reward);

  const purchase = {
    id: uid(),
    name: reward.name,
    price: reward.cost,
    date: today(),
    timestamp: new Date().toISOString(),
    cooldownHours: cfg && cfg.cooldownHours ? cfg.cooldownHours : null,
    timeRestricted: !!reward.timeRestricted,
    source: "shop"
  };
  state.purchases.push(purchase);
  log("Reward purchased", `${reward.name} · -${reward.cost} RP`, "◇", `-${reward.cost} RP`, "shop");
  checkAchievements();
  save();

  playCashSound();
  playRewardSound();
  showSoloNotification(reward, reward.cost, "purchase");
  toast("REWARD CLAIMED", `${reward.name} · ${reward.cost} RP spent.`);
  render();
}

/* ============================================================
   INVENTORY RENDER (v5.2)
   ============================================================ */
function renderInventory(){
  const container = $("inventoryGrid");
  if(!container) return;
  const ids = Object.keys(VANISHING_REWARDS).filter(id => inventoryCount(id) > 0);
  if(!ids.length){
    container.innerHTML = '<div class="empty-state">Inventory is empty. Unused uses of daily-reset rewards will be banked here automatically at each daily reset.</div>';
    return;
  }
  container.innerHTML = ids.map(id=>{
    const reward = VANISHING_REWARDS[id];
    const banked = inventoryCount(id);
    const days = inventoryDaysBanked(id);
    const ageNote = days === null ? "" : (days === 0 ? "banked today" : `banked ${days} day${days===1?"":"s"} ago`);
    const canAfford = state.points >= reward.cost;
    const effects = [];
    if(reward.buff) effects.push(`✦ ${reward.buff.attr.toUpperCase()} +${reward.buff.amount} (${reward.buff.note})`);
    if(reward.debuff) effects.push(`⚠ ${reward.debuff.attr.toUpperCase()} ${reward.debuff.amount} (${reward.debuff.note})`);
    return `<div class="inventory-item" data-inventory-id="${id}">
      <div class="inventory-item-head">
        <strong>${escapeHtml(reward.name)}</strong>
        <span class="inventory-count">🏦 ${banked}</span>
      </div>
      <p class="inventory-item-desc">${escapeHtml(reward.description)}</p>
      ${effects.length ? `<div class="inventory-effects">${effects.map(e=>`<span>${escapeHtml(e)}</span>`).join("")}</div>` : ""}
      <div class="inventory-item-meta">
        <span class="inventory-age">${ageNote}</span>
        <span class="inventory-cost">◆ ${fmt(reward.cost)} RP each</span>
      </div>
      <div class="inventory-item-foot">
        <button class="btn btn-primary" data-inventory-use="${id}" ${canAfford?"":"disabled"}>USE BANKED USE (${fmt(reward.cost)} RP)</button>
        <button class="text-btn" data-goto="shop">GO TO SHOP ↗</button>
      </div>
      ${!canAfford ? `<p class="inventory-insufficient">Need ${fmt(reward.cost - state.points)} more RP.</p>` : ""}
    </div>`;
  }).join("");
}

/* ============================================================
   ACHIEVEMENTS RENDER
   ============================================================ */
function renderAchievements(){
  const grid = $("achievementGrid");
  if(!grid) return;
  grid.innerHTML = ACHIEVEMENT_DEFS.map(([id,n,d,i])=>`
    <article class="achievement-card ${state.achievements.includes(id)?"unlocked":""}">
      <div class="achievement-icon">${i}</div>
      <h3>${escapeHtml(n)}</h3><p>${escapeHtml(d)}</p>
      <small>${state.achievements.includes(id)?"UNLOCKED":"LOCKED"}</small>
    </article>`).join("");
}
function renderHistory(){ setHtml("fullActivity", activityHTML(state.activity)); }
function showView(name){
  document.querySelectorAll(".view").forEach(v=>v.classList.toggle("active", v.id===`view-${name}`));
  document.querySelectorAll(".side-nav [data-view], .mobile-nav [data-view]").forEach(b=>b.classList.toggle("active", b.dataset.view===name));
  window.scrollTo({top:0,behavior:"smooth"});
}

/* ============================================================
   MODAL
   ============================================================ */
function openModal(title, html, onSave){
  const titleEl = $("modalTitle"); if(titleEl) titleEl.textContent = title;
  const bodyEl = $("modalBody"); if(bodyEl) bodyEl.innerHTML = html;
  const back = $("modalBackdrop"); if(back) back.classList.remove("hidden");
  const form = bodyEl ? bodyEl.querySelector("form") : null;
  if(form){
    form.addEventListener("submit", e=>{
      e.preventDefault();
      if(onSave(new FormData(form)) !== false){
        save(); closeModal(); render();
      }
    });
  }
}
function closeModal(){ const b = $("modalBackdrop"); if(b) b.classList.add("hidden"); }
function field(label, name, type="text", value="", extra=""){
  return `<div class="form-field"><label>${label}</label><input name="${name}" type="${type}" value="${escapeHtml(value??"")}" ${extra} required></div>`;
}

/* ============================================================
   EXERCISE LIBRARY (from your spreadsheet)
   ============================================================ */
const EXERCISE_LIBRARY = [
  { id:"upperchest",      name:"Upper Chest",           group:"chest",     unit:"reps" },
  { id:"lowerchest",      name:"Lower Chest",           group:"chest",     unit:"reps" },
  { id:"pushups",         name:"Pushups",               group:"chest",     unit:"reps" },
  { id:"anteriordelts",   name:"Anterior Deltoids",     group:"shoulders", unit:"reps" },
  { id:"posteriordelts",  name:"Posterior Deltoids",    group:"shoulders", unit:"reps" },
  { id:"lataeraldelts",   name:"Lateral Deltoids",      group:"shoulders", unit:"reps" },
  { id:"handstand",       name:"Handstand Pushups",     group:"shoulders", unit:"reps" },
  { id:"lats",            name:"Latissimus Dorsi",      group:"back",      unit:"reps" },
  { id:"rhomboids",       name:"Rhomboids",             group:"back",      unit:"reps" },
  { id:"uptrap",          name:"Upper Trapezius",       group:"back",      unit:"reps" },
  { id:"biceps",          name:"Biceps",                group:"arms",      unit:"reps" },
  { id:"triceps",         name:"Triceps",               group:"arms",      unit:"reps" },
  { id:"frforearm",       name:"Front Forearm",         group:"arms",      unit:"reps" },
  { id:"bkforearm",       name:"Back Forearm",          group:"arms",      unit:"reps" },
  { id:"barbellsquats",   name:"Barbell Squats",        group:"legs",      unit:"reps" },
  { id:"glutes",          name:"Glutes",                group:"legs",      unit:"reps" },
  { id:"abs",             name:"V-Ups",                 group:"core",      unit:"reps" },
  { id:"seatedForwardFold", name:"Seated Forward Fold", group:"mobility",  unit:"seconds" }
];

function findExercise(query){
  const q = String(query||"").trim().toLowerCase();
  if(!q) return null;
  let hit = EXERCISE_LIBRARY.find(e=>e.id===q);
  if(hit) return hit;
  hit = EXERCISE_LIBRARY.find(e=>e.name.toLowerCase()===q);
  if(hit) return hit;
  hit = EXERCISE_LIBRARY.find(e=>e.name.toLowerCase().includes(q));
  if(hit) return hit;
  const tokens = q.split(/\s+/).filter(Boolean);
  if(tokens.length){
    hit = EXERCISE_LIBRARY.find(e=>{
      const n = e.name.toLowerCase();
      return tokens.every(t=>n.includes(t));
    });
  }
  return hit || null;
}

/* ============================================================
   MODALS
   ============================================================ */
function addQuestModal(){
  const attrOptions = ATTR_KEYS.map(k=>`<option value="${k}">${k.toUpperCase()}</option>`).join("");
  openModal("CREATE NEW QUEST", `
    <form>
      <div class="form-grid">
        ${field("QUEST TITLE","title")}
        <div class="form-field"><label>CATEGORY</label>
          <select name="category">
            <option value="routine">Routine</option>
            <option value="health">Health</option>
            <option value="academic">Academic</option>
            <option value="financial">Money</option>
            <option value="life">Life</option>
            <option value="special">Special</option>
            <option value="custom" selected>Custom</option>
          </select>
        </div>
        <div class="form-field"><label>TRAINS ATTRIBUTE</label>
          <select name="attribute">${attrOptions}</select>
        </div>
        <div class="form-field"><label>DIFFICULTY</label>
          <select name="difficulty">
            <option value="EASY">EASY</option>
            <option value="MEDIUM" selected>MEDIUM</option>
            <option value="HARD">HARD</option>
            <option value="EPIC">EPIC</option>
          </select>
        </div>
        ${field("REWARD POINTS","reward","number",25,'min="1" max="9999"')}
        ${field("XP REWARD","xp","number",50,'min="1" max="9999"')}
        ${field("REQUIRED PROGRESS","maxProgress","number",1,'min="1" max="365"')}
        <div class="form-field full"><label>REQUIREMENT</label><input name="requirement" type="text" placeholder="What must be done?" required></div>
        <div class="form-field full"><label>MISSION DESCRIPTION</label><textarea name="description" placeholder="Define the real-world action and what counts as completion."></textarea></div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-outline" data-cancel>ABORT</button>
        <button class="btn btn-primary">CREATE MISSION</button>
      </div>
    </form>`, fd=>{
    state.customQuests.unshift({
      id: uid(),
      name: fd.get("title"),
      description: fd.get("description") || "",
      requirement: fd.get("requirement") || "",
      category: fd.get("category"),
      attribute: fd.get("attribute") || "discipline",
      difficulty: (fd.get("difficulty")||"MEDIUM").toUpperCase(),
      reward: num(fd.get("reward")),
      xp: num(fd.get("xp")),
      maxProgress: Math.max(1, num(fd.get("maxProgress"))||1),
      isDefault:false,
      tags:[fd.get("category"), fd.get("attribute")],
      createdAt: today(),
      progress: 0
    });
    log("Quest created", fd.get("title"), "⚔", "", "quest");
    playNotification();
    toast("MISSION ADDED", "Quest is now on your board.");
  });
}

function logWeightModal(){
  openModal("RECORD BODY WEIGHT", `
    <form>
      ${field("WEIGHT (KG)","kg","number",state.profile.currentWeight,'min="25" max="300" step="0.1"')}
      <p class="muted">For a meaningful trend, weigh under similar conditions and record weekly rather than reacting to daily fluctuations.</p>
      <div class="modal-actions">
        <button type="button" class="btn btn-outline" data-cancel>CANCEL</button>
        <button class="btn btn-primary">SAVE MEASUREMENT</button>
      </div>
    </form>`, fd=>{
    const kg = num(fd.get("kg"));
    if(!kg || kg<25 || kg>300){ toast("INVALID INPUT","Weight must be 25–300 kg."); return false; }
    state.profile.currentWeight = kg;
    state.profile.weightLog = state.profile.weightLog || [];
    state.profile.weightLog.push({date:today(), kg});
    log("Body measurement recorded", `${kg.toFixed(1)} kg`, "♙");
    toast("PLAYER MODEL UPDATED","Avatar adjusted from recorded measurement trend.");
  });
}

function editAcademicModal(){
  const fields = state.academic.highschool.map((x,i)=>field(`${x.name.toUpperCase()} (%)`, `mark${i}`, "number", x.percentage, 'min="0" max="100" step="1"')).join("");
  openModal("EDIT ACADEMIC RECORD", `
    <form>
      <div class="form-grid">${fields}</div>
      <p class="muted">Percentages must be 0–100. Your existing course thresholds remain unchanged.</p>
      <div class="modal-actions">
        <button type="button" class="btn btn-outline" data-cancel>CANCEL</button>
        <button class="btn btn-primary">SAVE MARKS</button>
      </div>
    </form>`, fd=>{
    state.academic.highschool.forEach((x,i)=>x.percentage = Math.max(0, Math.min(100, num(fd.get(`mark${i}`)))));
    log("Academic record updated","High school marks recalculated","⌬");
  });
}

function addFurtherSubjectModal(){
  openModal("ADD FURTHER EDUCATION SUBJECT", `
    <form>
      ${field("SUBJECT / MODULE NAME","name")}
      ${field("PERCENTAGE (%)","percentage","number",0,'min="0" max="100" step="1"')}
      <div class="modal-actions">
        <button type="button" class="btn btn-outline" data-cancel>CANCEL</button>
        <button class="btn btn-primary">ADD SUBJECT</button>
      </div>
    </form>`, fd=>{
    state.academic.furtherEducation.push({id:uid(), name:fd.get("name"), percentage:Math.max(0, Math.min(100, num(fd.get("percentage"))))});
    log("Further education subject added", fd.get("name"), "⌬");
  });
}

function addMealModal(){
  if(typeof FOODS === "undefined" || !Array.isArray(FOODS)){
    toast("SYSTEM ERROR","Food database not loaded. Check that foods.js is present.");
    return;
  }
  const datalistOptions = FOODS.map(f=>`<option value="${escapeHtml(f.name)}">`).join("");

  openModal("LOG FOOD INTAKE", `
    <form id="foodForm">
      <div class="form-grid">
        <div class="form-field full">
          <label>SELECT FOOD (TYPE TO SEARCH)</label>
          <input id="foodQuery" name="query" type="text" list="foodOptions" placeholder="e.g. Chicken, Brown Bread, Egg..." required autocomplete="off" />
          <datalist id="foodOptions">${datalistOptions}</datalist>
        </div>
        <div class="form-field">
          <label>QUANTITY</label>
          <input id="foodQty" name="quantity" type="number" value="1" min="0.1" step="0.1" required />
        </div>
        <div class="form-field">
          <label>UNIT</label>
          <input id="foodUnit" type="text" value="—" disabled />
        </div>
      </div>
      <div id="foodPreview" class="confirm-box" style="margin-top:10px">
        <p class="muted">Pick a food above to see its nutrition profile.</p>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-outline" data-cancel>CANCEL</button>
        <button type="submit" class="btn btn-primary">LOG FOOD</button>
      </div>
    </form>
  `, (fd)=>{
    const query = String(fd.get("query")||"").trim();
    const qty = num(fd.get("quantity")) || 1;
    const food = findFood(query);
    if(!food){
      toast("UNKNOWN FOOD","No match in the database. Try a simpler name or a different food.");
      return false;
    }
    const n = food.nutrition || {};
    const m = {
      id: uid(),
      foodId: food.id,
      name: food.name,
      unitName: food.unitName || "serving",
      quantity: qty,
      cal: Math.round(num(n.calories) * qty),
      protein: +(num(n.protein) * qty).toFixed(1),
      carbs: +(num(n.carbs) * qty).toFixed(1),
      fat: +(num(n.fat) * qty).toFixed(1),
      sugar: +(num(n.sugar) * qty).toFixed(1),
      fiber: +(num(n.fiber) * qty).toFixed(1),
      sodium: Math.round(num(n.sodium) * qty),
      potassium: Math.round(num(n.potassium) * qty),
      calcium: Math.round(num(n.calcium) * qty),
      iron: +(num(n.iron) * qty).toFixed(1),
      date: today(),
      timestamp: new Date().toISOString()
    };
    if(m.cal > 8000){ toast("SUSPICIOUS VALUE","That calorie count is impossibly high for a single meal."); return false; }
    state.meals.push(m);

    const proteinDensity = m.cal > 0 ? (m.protein / m.cal) * 100 : 0;
    let vitalityBase = 0.5;
    if(proteinDensity >= 8) vitalityBase += 0.3;
    if(proteinDensity >= 12) vitalityBase += 0.3;
    if(m.cal >= 300 && m.cal <= 900) vitalityBase += 0.2;
    gainAttribute("vitality", vitalityBase, `Meal: ${m.name}`);

    addXP(Math.min(15, Math.round(m.cal / 100)), `Meal: ${m.name}`, "nutrition");

    const mealsTodayCount = state.meals.filter(x => x.date === today()).length;
    if(mealsTodayCount <= 5){
      addPoints(1, `Meal: ${m.name}`, "nutrition");
    }

    log("Meal logged", `${qty}× ${m.name} · ${m.cal} kcal`, "✚");
    checkAchievements();
    toast("NUTRITION UPDATED", `${qty}× ${m.name} added.`);
  });

  setTimeout(()=>{
    const form = document.getElementById("foodForm");
    if(!form) return;
    const qInput = document.getElementById("foodQuery");
    const qtyInput = document.getElementById("foodQty");
    const unitInput = document.getElementById("foodUnit");
    const preview = document.getElementById("foodPreview");

    function updatePreview(){
      const q = String(qInput.value||"").trim();
      const qty = num(qtyInput.value) || 1;
      const food = findFood(q);
      if(!food){
        unitInput.value = "—";
        preview.innerHTML = `<p class="muted">Pick a food above to see its nutrition profile.</p>`;
        return;
      }
      unitInput.value = food.unitName || "serving";
      const n = food.nutrition || {};
      const total = {
        cal: Math.round(num(n.calories) * qty),
        protein: +(num(n.protein) * qty).toFixed(1),
        carbs: +(num(n.carbs) * qty).toFixed(1),
        fat: +(num(n.fat) * qty).toFixed(1),
        sugar: +(num(n.sugar) * qty).toFixed(1),
        fiber: +(num(n.fiber) * qty).toFixed(1),
        sodium: Math.round(num(n.sodium) * qty),
        potassium: Math.round(num(n.potassium) * qty),
        calcium: Math.round(num(n.calcium) * qty),
        iron: +(num(n.iron) * qty).toFixed(1)
      };
      preview.innerHTML = `
        <p><strong>${escapeHtml(food.name)}</strong> × ${qty} ${escapeHtml(food.unitName||"serving")}${qty===1?"":"s"}</p>
        <p class="muted">${total.cal} kcal · ${total.protein}g protein · ${total.carbs}g carbs · ${total.fat}g fat</p>
        <p class="muted" style="font-size:12px">Fiber ${total.fiber}g · Sodium ${total.sodium}mg · Potassium ${total.potassium}mg · Calcium ${total.calcium}mg · Iron ${total.iron}mg · Sugar ${total.sugar}g</p>
      `;
    }
    qInput.addEventListener("input", updatePreview);
    qtyInput.addEventListener("input", updatePreview);
    updatePreview();
  }, 0);
}

function editTargets(){
  openModal("DAILY TARGETS", `
    <form>
      ${field("CALORIES (KCAL)","cal","number",state.targets.calories,'min="1"')}
      ${field("PROTEIN (G)","protein","number",state.targets.protein,'min="1"')}
      ${field("CARBS (G)","carbs","number",state.targets.carbs,'min="1"')}
      ${field("FAT (G)","fat","number",state.targets.fat,'min="1"')}
      ${field("WATER (L)","water","number",state.targets.water,'min="0.5" step="0.1"')}
      <div class="modal-actions">
        <button type="button" class="btn btn-outline" data-cancel>CANCEL</button>
        <button class="btn btn-primary">SAVE TARGETS</button>
      </div>
    </form>`, fd=>{
    state.targets = {
      calories: num(fd.get("cal")) || 2200,
      protein: num(fd.get("protein")) || 100,
      carbs: num(fd.get("carbs")) || 250,
      fat: num(fd.get("fat")) || 70,
      water: num(fd.get("water")) || 3
    };
    log("Nutrition targets updated","Daily targets changed","✚");
  });
}

function addWorkoutModal(){
  const options = EXERCISE_LIBRARY.map(e=>`<option value="${escapeHtml(e.name)}">`).join("");

  function setRowHtml(idx, reps=1, weight=0){
    return `<div class="set-row" data-set-idx="${idx}">
      <span class="set-num">SET ${idx+1}</span>
      <input class="set-reps"   type="number" min="1" max="999" step="1" value="${reps}"  aria-label="reps" />
      <input class="set-weight" type="number" min="0" max="500" step="0.1" value="${weight}" aria-label="weight kg" placeholder="kg" />
      <button type="button" class="set-remove" title="Remove set" aria-label="Remove set">×</button>
    </div>`;
  }

  openModal("LOG TRAINING SESSION", `
    <form id="workoutForm">
      <div class="form-grid">
        <div class="form-field full">
          <label>EXERCISE (TYPE TO SEARCH)</label>
          <input id="workoutQuery" name="query" type="text" list="workoutOptions"
                 placeholder="e.g. Upper Chest, Squats, Pushups..." required autocomplete="off" />
          <datalist id="workoutOptions">${options}</datalist>
        </div>
        <div class="form-field">
          <label>DURATION (MIN)</label>
          <input id="workoutMinutes" name="minutes" type="number" value="30" min="1" max="600" required />
        </div>
      </div>

      <div class="form-field full">
        <label>SETS (reps · weight)</label>
        <div id="setRows" class="set-rows">${setRowHtml(0, 1, 0)}</div>
        <button type="button" id="addSetBtn" class="btn btn-outline" style="margin-top:8px">＋ ADD SET</button>
      </div>

      <div class="form-field full">
        <label>NOTES / PERFORMANCE</label>
        <textarea name="notes" placeholder="Additional detail — how it felt, tempo, drop sets..."></textarea>
      </div>

      <div id="workoutPreview"><p class="muted">Pick an exercise above to see which muscle group it trains.</p></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-outline" data-cancel>CANCEL</button>
        <button class="btn btn-primary" type="submit">SAVE SESSION</button>
      </div>
    </form>
  `, (fd)=>{
    const query = String(fd.get("query")||"").trim();
    const ex = findExercise(query);
    if(!ex){
      toast("UNKNOWN EXERCISE","Not in the library. Try 'Upper Chest', 'Squats', 'Pushups'...");
      return false;
    }

    const rowEls = document.querySelectorAll("#setRows .set-row");
    const sets = [];
    rowEls.forEach(row=>{
      const repsEl = row.querySelector(".set-reps");
      const wtEl   = row.querySelector(".set-weight");
      const reps = Math.max(1, num(repsEl?.value));
      const weight = Math.max(0, num(wtEl?.value));
      sets.push({ reps, weight });
    });
    if(!sets.length){
      toast("NO SETS","Add at least one set before saving.");
      return false;
    }

    const minutes = Math.max(1, num(fd.get("minutes")));
    const notes = fd.get("notes") || "";

    const totalSets = sets.length;
    const totalReps = sets.reduce((s, x) => s + x.reps, 0);
    const totalVolume = sets.reduce((s, x) => s + x.reps * (x.weight || 1), 0);
    const avgReps = totalReps / totalSets;
    const topWeight = sets.reduce((m, x) => Math.max(m, x.weight), 0);

    const xp = Math.max(10, Math.min(200, Math.round(minutes * 0.8 + totalVolume / 40)));

    const w = {
      id: uid(),
      exerciseId: ex.id,
      exerciseName: ex.name,
      group: ex.group,
      unit: ex.unit,
      sets,
      totalSets, totalReps, avgReps,
      topWeight, totalVolume,
      minutes, notes, xp,
      date: today(),
      timestamp: new Date().toISOString()
    };
    state.workouts.push(w);

    addXP(xp, `Training: ${ex.name}`, "training");

    const baseLoad = Math.max(1, Math.min(6, totalVolume / 100));
    loadMuscle(ex.group, baseLoad, `Training: ${ex.name} (${totalSets}×${totalReps} @${topWeight}kg)`);

    const rp = Math.max(2, Math.round(xp / 5));
    addPoints(rp, `Training: ${ex.name}`, "training");

    ensureHistory();
    state.history.quests.push({
      date: today(), id: w.id,
      name: `${ex.name} (${totalSets}×${totalReps} @${topWeight}kg)`,
      attr:"strength", gain: baseLoad, xp, rp, kind:"workout"
    });
    if(state.history.quests.length > 200) state.history.quests.shift();
    state.history.workouts.push({
      date: today(), name: ex.name, group: ex.group,
      totalSets, totalReps, avgReps, topWeight, totalVolume, minutes
    });
    if(state.history.workouts.length > 200) state.history.workouts.shift();

    log("Workout logged", `${ex.name} · ${totalSets} sets · ${totalReps} reps @${topWeight}kg`, "◈");
    checkAchievements();
    toast("TRAINING RECORDED", `${ex.group.toUpperCase()} +${baseLoad.toFixed(1)} load · +${xp} XP · +${rp} RP`);
  });

  setTimeout(()=>{
    const qInput   = document.getElementById("workoutQuery");
    const preview  = document.getElementById("workoutPreview");
    const setRows  = document.getElementById("setRows");
    const addSetBtn = document.getElementById("addSetBtn");
    if(!setRows) return;

    function bindRow(row){
      row.querySelector(".set-remove")?.addEventListener("click", ()=>{
        if(setRows.querySelectorAll(".set-row").length <= 1) return;
        row.remove();
        renumberSets();
      });
    }
    function renumberSets(){
      setRows.querySelectorAll(".set-row").forEach((r, i)=>{
        const s = r.querySelector(".set-num");
        if(s) s.textContent = "SET " + (i+1);
      });
    }
    setRows.querySelectorAll(".set-row").forEach(bindRow);

    addSetBtn?.addEventListener("click", ()=>{
      const rows = setRows.querySelectorAll(".set-row");
      const last = rows[rows.length - 1];
      const lastReps = last ? num(last.querySelector(".set-reps")?.value) : 1;
      const lastWt   = last ? num(last.querySelector(".set-weight")?.value) : 0;
      const tmp = document.createElement("div");
      tmp.innerHTML = setRowHtml(rows.length, lastReps || 1, lastWt || 0);
      const newRow = tmp.firstElementChild;
      setRows.appendChild(newRow);
      bindRow(newRow);
      newRow.querySelector(".set-reps")?.focus();
    });

    function updatePreview(){
      const ex = findExercise(qInput?.value);
      if(!ex){
        if(preview) preview.innerHTML = `<p class="muted">Pick an exercise above to see which muscle group it trains.</p>`;
        return;
      }
      const rows = Array.from(setRows.querySelectorAll(".set-row"));
      const totalReps = rows.reduce((s, r) => s + Math.max(1, num(r.querySelector(".set-reps")?.value)), 0);
      const totalVolume = rows.reduce((s, r) => {
        const reps = Math.max(1, num(r.querySelector(".set-reps")?.value));
        const wt   = Math.max(0, num(r.querySelector(".set-weight")?.value));
        return s + reps * (wt || 1);
      }, 0);
      if(preview){
        preview.innerHTML = `<p><strong>${escapeHtml(ex.name)}</strong> → <strong>${escapeHtml(ex.group.toUpperCase())}</strong> · ${rows.length} sets · ${totalReps} reps total${totalVolume>0?` · vol ${Math.round(totalVolume)}`:""}</p>`;
      }
    }
    qInput?.addEventListener("input", updatePreview);
    setRows.addEventListener("input", updatePreview);
    updatePreview();
  }, 0);
}

function editProfile(){
  openModal("PLAYER PROFILE", `
    <form>
      ${field("PLAYER DESIGNATION","name","text",state.profile.name)}
      ${field("PLAYER TITLE","title","text",state.profile.title)}
      <div class="modal-actions">
        <button type="button" class="btn btn-outline" data-cancel>CANCEL</button>
        <button class="btn btn-primary">SAVE PROFILE</button>
      </div>
    </form>`, fd=>{
    state.profile.name = (fd.get("name")||"PLAYER").toUpperCase();
    state.profile.title = fd.get("title") || "The Unawakened";
    log("Player profile updated","Designation and title changed","♙");
  });
}

function updateAttribute(k){
  openModal(`UPDATE ${k.toUpperCase()}`, `
    <form>
      ${field("NEW VALUE (0–100)","value","number",num(state.attributes[k]).toFixed(1),'min="0" max="100" step="0.1"')}
      <p class="muted">Use a consistent personal scale. This is a self-tracked indicator, not a clinical or standardized measurement.</p>
      <div class="modal-actions">
        <button type="button" class="btn btn-outline" data-cancel>CANCEL</button>
        <button class="btn btn-primary">UPDATE STAT</button>
      </div>
    </form>`, fd=>{
    state.attributes[k] = Math.max(0, Math.min(100, num(fd.get("value"))));
    log("Attribute updated", `${k} set to ${state.attributes[k]}`, "▥");
  });
}

/* ============================================================
   EXPORT / RESTORE
   ============================================================ */
function exportSave(){
  const now = new Date();
  const stamp = now.toISOString().replace(/[:.]/g,"-").slice(0,19);
  const payload = {
    _meta: {
      app: "THE SYSTEM",
      version: "v5.2",
      exportedAt: now.toISOString(),
      exportedAtReadable: now.toLocaleString(),
      playerName: state.profile?.name || "PLAYER",
      level: state.level,
      totalXp: state.totalXp,
      questsCleared: state.questsCleared
    },
    ...state
  };
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], {type:"application/json"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `solo-system-save-${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  setTimeout(()=>{
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 0);
  const kb = (json.length / 1024).toFixed(1);
  toast("SAVE EXPORTED", `${kb} KB · ${state.profile.name} · LV.${state.level}`);
}

function restoreSave(file){
  const reader = new FileReader();
  reader.onload = ()=>{
    try{
      const parsed = JSON.parse(reader.result);
      if(!parsed || typeof parsed !== "object") throw new Error("Not an object");
      if(!parsed.profile || !parsed.attributes) throw new Error("Missing profile/attributes");

      const meta = parsed._meta || {};
      const name = (parsed.profile && parsed.profile.name) || meta.playerName || "PLAYER";
      const lvl  = parsed.level || meta.level || "?";
      const xp   = parsed.totalXp || meta.totalXp || "?";
      const when = meta.exportedAtReadable || meta.exportedAt || "unknown";
      const ok = confirm(
        `Restore this save?\n\n` +
        `Player: ${name}\n` +
        `Level: ${lvl}\n` +
        `Total XP: ${xp}\n` +
        `Saved: ${when}\n\n` +
        `This will OVERWRITE your current save. Continue?`
      );
      if(!ok) return;

      const incoming = { ...parsed };
      delete incoming._meta;

      state = sanitizeState(incoming);
      save();
      toast("SAVE RESTORED", `${name} · LV.${state.level}. Reloading...`);
      setTimeout(()=>location.reload(), 800);
    }catch(e){
      toast("RESTORE FAILED", "This file is not a valid System save.");
      console.error("restoreSave error:", e);
    }
  };
  reader.onerror = ()=>toast("RESTORE FAILED","Could not read the file.");
  reader.readAsText(file);
}

/* ============================================================
   START GAME
   ============================================================ */
function startGame(){
  state.started = true;
  log("System initialized","Player profile awakened","✧");
  playSystemSound();
  save(); render();
  toast("WELCOME, PLAYER","The System is now recording your progress.");
}

/* ============================================================
   EVENT DELEGATION
   ============================================================ */
document.addEventListener("click", e=>{
  const nav = e.target.closest("[data-view]");
  if(nav && (nav.closest(".side-nav") || nav.closest(".mobile-nav"))){ showView(nav.dataset.view); return; }
  const goto = e.target.closest("[data-goto]");
  if(goto){ showView(goto.dataset.goto); return; }
  const catFilter = e.target.closest("[data-cat-filter]");
  if(catFilter){
    state.questCatFilter = catFilter.dataset.catFilter;
    document.querySelectorAll("[data-cat-filter]").forEach(b=>b.classList.toggle("active", b===catFilter));
    renderQuests();
    return;
  }
  const statusFilter = e.target.closest("[data-filter]");
  if(statusFilter){
    state.filter = statusFilter.dataset.filter;
    document.querySelectorAll("[data-filter]").forEach(b=>b.classList.toggle("active", b===statusFilter));
    renderQuests();
    return;
  }
  const claim = e.target.closest("[data-claim-quest]");
  if(claim){ showClaimConfirm(findQuestById(claim.dataset.claimQuest)); return; }
  const prog = e.target.closest("[data-progress-quest]");
  if(prog){ updateQuestProgress(prog.dataset.progressQuest); return; }
  const delQuest = e.target.closest("[data-delete-quest]");
  if(delQuest){ e.stopPropagation(); showDeleteConfirm(findQuestById(delQuest.dataset.deleteQuest)); return; }
  const buy = e.target.closest("[data-buy]");
  if(buy){ buyReward(buy.dataset.buy); return; }
  const rewardCard = e.target.closest(".reward-item");
  if(rewardCard && !rewardCard.classList.contains('disabled') && !e.target.closest('button')){
    buyReward(rewardCard.dataset.rewardId);
    return;
  }
  /* v5.2: inventory use buttons */
  const invUse = e.target.closest("[data-inventory-use]");
  if(invUse){
    const reward = VANISHING_REWARDS[invUse.dataset.inventoryUse];
    if(reward) openInventoryUsePrompt(reward, 'inventory');
    return;
  }
  const attr = e.target.closest("[data-attribute]");
  if(attr){ updateAttribute(attr.dataset.attribute); return; }
  const notifClose = e.target.closest("[data-notif-close]");
  if(notifClose){ removeSoloNotif(notifClose.dataset.notifClose); return; }
  const card = e.target.closest(".quest-card[data-quest-id]");
  if(card && !e.target.closest("button")){
    updateQuestProgress(card.dataset.questId);
    return;
  }
  if(e.target.closest("[data-cancel]")) closeModal();
});

/* ============================================================
   STATIC LISTENERS
   ============================================================ */
function safeAddListener(id, event, handler){
  const el = $(id);
  if(el) el.addEventListener(event, handler);
}

safeAddListener("startGameBtn", "click", startGame);
safeAddListener("modalClose", "click", closeModal);
safeAddListener("modalBackdrop", "click", e=>{ if(e.target===$("modalBackdrop")) closeModal(); });
safeAddListener("addQuestBtn", "click", addQuestModal);
safeAddListener("addMealBtn", "click", addMealModal);
safeAddListener("editTargetsBtn", "click", editTargets);
safeAddListener("addWorkoutBtn", "click", addWorkoutModal);
safeAddListener("editProfileBtn", "click", editProfile);
safeAddListener("logWeightBtn", "click", logWeightModal);
safeAddListener("editAcademicBtn", "click", editAcademicModal);
safeAddListener("addFurtherSubjectBtn", "click", addFurtherSubjectModal);

safeAddListener("addWaterBtn", "click", ()=>{
  if(state.water.date !== today()){
    state.history = state.history || { water:[], quests:[], attributes:{}, weekly:[], workouts:[] };
    state.history.water.push(num(state.water.ml));
    if(state.history.water.length > 30) state.history.water.shift();
    state.water = {date:today(), ml:0};
  }
  state.water.ml = num(state.water.ml) + 200;
  if(state.water.ml > 10000){
    state.water.ml = 10000;
    toast("SANITY CAP", "Water capped at 10L for a single day.");
  }
  if(state.water.ml <= 3000){
    gainAttribute("vitality", 0.1, "Hydration");
  }
  log("Water logged","Added 200 ml","💧");
  syncWaterQuests();
  save(); render();
});
safeAddListener("removeWaterBtn", "click", ()=>{
  if(state.water.date !== today()) return;
  state.water.ml = Math.max(0, num(state.water.ml) - 200);
  log("Water adjusted","Removed 200 ml","💧");
  save(); render();
});
safeAddListener("backupBtn", "click", exportSave);
safeAddListener("restoreBtn", "click", ()=>{ const el = $("restoreInput"); if(el) el.click(); });
safeAddListener("restoreInput", "change", e=>{ if(e.target.files[0]) restoreSave(e.target.files[0]); });
safeAddListener("clearHistoryBtn", "click", ()=>{
  if(confirm("Clear the activity log? This does not reset XP, points or progression.")){
    state.activity = []; save(); render();
  }
});
$("settingsBtn").addEventListener("click", ()=>openModal("SYSTEM SETTINGS", `
  <p class="muted">This file contains every bit of saved data: quests, XP, RP, meals, workouts, hygiene, attributes, inventory, everything.</p>

  <p class="muted" style="font-size:12px">Restoring overwrites your current save. Export first if you're unsure.</p>
  <div class="modal-actions">
    <button type="button" class="btn btn-outline" data-cancel>CLOSE</button>
    <button type="button" class="btn btn-primary" id="resetSystemBtn">RESET SYSTEM</button>
  </div>`, ()=>true));
setTimeout(()=>{
  const expBtn = $("settingsExportBtn");
  const resBtn = $("settingsRestoreBtn");
  if(expBtn) expBtn.onclick = ()=>{ closeModal(); exportSave(); };
  if(resBtn) resBtn.onclick = ()=>{
    closeModal();
    const el = $("restoreInput");
    if(el){ el.value = ""; el.click(); }
  };
}, 0);
safeAddListener("modalBody", "click", e=>{
  if(e.target.id === "resetSystemBtn" && confirm("Permanently reset this browser's System save? Export first if you need a backup.")){
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(LEGACY_KEY);
    localStorage.removeItem(LEGACY_KEY1);
    state = defaultState();
    closeModal();
    render();
    toast("SYSTEM RESET","A new player profile is ready.");
  }
});
document.querySelectorAll("[data-filter]").forEach(b=>b.addEventListener("click", ()=>{
  state.filter = b.dataset.filter;
  document.querySelectorAll("[data-filter]").forEach(x=>x.classList.toggle("active", x===b));
  renderQuests();
}));

/* ============================================================
   BOOT
   ============================================================ */
resetDefaultQuestsIfNeeded();
dailyMaintenance();
if(state.water.date !== today()) state.water = {date:today(), ml:0};
syncWaterQuests();
if(state.started && state.activity.length === 0) log("System restored","Player interface loaded","✧");
render();

setInterval(()=>{
  if(!state.started) return;
  renderShop();
}, 30000);

window.addEventListener("beforeunload", clearAllCountdowns);