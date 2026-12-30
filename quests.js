/* quests.js — quest engine, achievements, daily maintenance, hygiene, contradictions, buffs */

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
    if(q.once && state.completedOnceQuests && state.completedOnceQuests[q.id]) return;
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
      if(q.once && state.completedOnceQuests && state.completedOnceQuests[q.id]) return;
      const st = getDefaultState(q.id); st.progress=0; st.lastCompleted=null;
    });
  }
  if(now.getDate()===1){
    DEFAULT_QUESTS.filter(q=>q.resetInterval==="monthly").forEach(q=>{
      if(q.once && state.completedOnceQuests && state.completedOnceQuests[q.id]) return;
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
  bankDailyLeftovers();
  const lastByAttr = {};
  (state.history.quests||[]).forEach(q=>{ lastByAttr[q.attr] = q.date; });
  ATTR_KEYS.forEach(attr=>{
    const last = lastByAttr[attr];
    if(!last) return;
    const days = daysBetween(last, today());
    if(days >= 5 && num(state.attributes[attr]) > 0){
      loseAttribute(attr, 1, `Neglected ${days} days`);
    }
  });
  if(typeof decayMuscles === "function") decayMuscles();
  const wk = getCurrentWeekKey();
  const existing = (state.history.weekly||[]).find(w=>w.weekKey===wk);
  if(!existing && (state.history.quests||[]).length){
    const weekStart = new Date(wk + "T00:00:00").getTime();
    const weekQuests = state.history.quests.filter(q=> new Date(q.date).getTime() >= weekStart);
    if(weekQuests.length){
      const perAttr = {};
      weekQuests.forEach(q=>{ perAttr[q.attr] = (perAttr[q.attr]||0) + num(q.gain); });
      state.history.weekly.push({ weekKey: wk, quests: weekQuests.length, xp: weekQuests.reduce((s,q)=>s+num(q.xp),0), rp: weekQuests.reduce((s,q)=>s+num(q.rp),0), perAttr });
      if(state.history.weekly.length > 26) state.history.weekly.shift();
    }
  }
}
function isOnceDone(q){
  return !!(q && q.once && state.completedOnceQuests && state.completedOnceQuests[q.id]);
}
function visibleQuests(){
  const out = [];
  DEFAULT_QUESTS.forEach(q=>{
    const st = getDefaultState(q.id);
    if(isOnceDone(q)) return;
    if(q.once && q.onboarding && (state.questsCleared||0) > 0) return;
    if(q.resetInterval !== "continuous" && isQuestOnCooldown(q, st)) return;
    out.push({ quest:q, progress: st.progress||0, isDefault:true });
  });
  state.customQuests.forEach(q=>{
    if(isOnceDone(q)) return;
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
    if(ml >= q.waterThreshold && (st.progress||0) < 1){ st.progress = 1; }
  });
}
function updateQuestProgress(id){
  const q = findQuestById(id);
  if(!q) return;
  const st = getDefaultState(id);
  const cur = q.isDefault ? (st.progress||0) : (q.progress||0);
  if(cur >= q.maxProgress){ showClaimConfirm(q); return; }
  const next = Math.min(q.maxProgress, cur+1);
  if(q.isDefault){ st.progress = next; } else { q.progress = next; }
  playXPSound();
  save();
  if(next >= q.maxProgress){
    playQuestComplete();
    if(q.once){
      claimQuest(id, { silent:true });
      state.completedOnceQuests = state.completedOnceQuests || {};
      state.completedOnceQuests[q.id] = new Date().toISOString();
      save();
      render();
      return;
    }
    showClaimConfirm(q);
  } else {
    toast("PROGRESS", `${q.name} · ${next}/${q.maxProgress}`);
    render();
  }
}
function claimQuest(id, opts){
  const silent = !!(opts && opts.silent);
  const q = findQuestById(id);
  if(!q) return;
  if(isOnceDone(q)) return;
  const st = q.isDefault ? getDefaultState(id) : q;
  const cur = q.isDefault ? (st.progress||0) : (q.progress||0);
  if(cur < q.maxProgress) return;
  const xp = num(q.xp);
  const baseRp = num(q.reward);
  const rpMult = Math.min(2, 1 + (state.level - 1) * 0.10);
  const rp = Math.round(baseRp * rpMult);
  addXP(xp, `Quest: ${q.name}`, "quest");
  addPoints(rp, `Quest: ${q.name}`, "quest");
  state.questsCleared++;
  const attr = questAttribute(q);
  const base = attributeGainForQuest(q);
  const before = num(state.attributes[attr]);
  const actual = gainAttribute(attr, base, `Quest: ${q.name}`);
  const after = num(state.attributes[attr]);
  if(actual > 0){ toast("ATTRIBUTE UP", `${attr.toUpperCase()} ${before.toFixed(1)} → ${after.toFixed(1)} (+${actual.toFixed(2)})`); }
  if(attr !== "discipline" && actual > 0){ gainAttribute("discipline", Math.max(0.5, actual/2), "Consistency"); }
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
    } else { dst.streakDays = 1; }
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
  if(q.once){
    state.completedOnceQuests = state.completedOnceQuests || {};
    state.completedOnceQuests[q.id] = state.completedOnceQuests[q.id] || new Date().toISOString();
  }
  log("Quest completed", q.name, "⚔", `+${rp} RP`, "quest");
  save();
  checkAchievements();
  playQuestComplete();
  if(!silent){
    showPointsAnimation(rp);
    showAchievementNotification(q, xp, rp);
    showSoloNotification(q, rp, q.resetInterval==="continuous" ? "streak" : "quest");
  }
  render();
}

/* ACHIEVEMENT_DEFS */
const ACHIEVEMENT_DEFS = [
  ["first_quest","First Blood","Complete your first quest.","⚔", ()=>state.questsCleared>=1],
  ["five_quests","Momentum","Complete five quests.","🔥", ()=>state.questsCleared>=5],
  ["ten_quests","Relentless","Complete ten quests.","🏆", ()=>state.questsCleared>=10],
  ["twentyfive_quests","Machine","Complete 25 quests.","⚙", ()=>state.questsCleared>=25],
  ["fifty_quests","Obsessive","Complete 50 quests.","💠", ()=>state.questsCleared>=50],
  ["hundred_quests","Centurion","Complete 100 quests.","💯", ()=>state.questsCleared>=100],
  ["twohundred_quests","Unstoppable Force","Complete 200 quests.","🌪", ()=>state.questsCleared>=200],
  ["fivehundred_quests","Living Legend","Complete 500 quests.","👑", ()=>state.questsCleared>=500],
  ["level_five","Awakening","Reach level 5.","✧", ()=>state.level>=5],
  ["level_ten","Ascendant","Reach level 10.","✦", ()=>state.level>=10],
  ["level_twenty","Apex","Reach level 20.","⭐", ()=>state.level>=20],
  ["level_thirty","Transcendent","Reach level 30.","🌟", ()=>state.level>=30],
  ["level_forty","Mythic","Reach level 40.","💫", ()=>state.level>=40],
  ["level_fifty","S-Rank","Reach level 50.","👑", ()=>state.level>=50],
  ["level_seventyfive","Beyond the System","Reach level 75.","🌌", ()=>state.level>=75],
  ["level_hundred","Completionist","Reach level 100.","🏛", ()=>state.level>=100],
  ["streak_three","On a Roll","3-day streak.","🔥", ()=>state.streak>=3],
  ["streak_seven","Unbroken","7-day streak.","🔥", ()=>state.streak>=7],
  ["streak_fourteen","Fortnight Focus","14-day streak.","🔥", ()=>state.streak>=14],
  ["streak_thirty","Eternal Flame","30-day streak.","🔥", ()=>state.streak>=30],
  ["streak_sixty","Inferno","60-day streak.","🔥", ()=>state.streak>=60],
  ["streak_ninety","Phoenix","90-day streak.","🔥", ()=>state.streak>=90],
  ["streak_year","The Long Game","365-day streak.","🕯", ()=>state.streak>=365],
  ["int_twentyfive","Scholar","Reach 25 Intelligence.","🎓", ()=>state.attributes.intelligence>=25],
  ["int_fifty","Sage","Reach 50 Intelligence.","🎓", ()=>state.attributes.intelligence>=50],
  ["int_seventyfive","Oracle","Reach 75 Intelligence.","🎓", ()=>state.attributes.intelligence>=75],
  ["int_hundred","Genius","Reach 100 Intelligence.","🎓", ()=>state.attributes.intelligence>=100],
  ["str_twentyfive","Warrior","Reach 25 Strength.","⚔", ()=>state.attributes.strength>=25],
  ["str_fifty","Berserker","Reach 50 Strength.","⚔", ()=>state.attributes.strength>=50],
  ["str_seventyfive","Titan","Reach 75 Strength.","⚔", ()=>state.attributes.strength>=75],
  ["str_hundred","Colossus","Reach 100 Strength.","⚔", ()=>state.attributes.strength>=100],
  ["disc_twentyfive","Self-Made","Reach 25 Discipline.","▥", ()=>state.attributes.discipline>=25],
  ["disc_fifty","Unstoppable","Reach 50 Discipline.","▥", ()=>state.attributes.discipline>=50],
  ["disc_seventyfive","Absolute Will","Reach 75 Discipline.","▥", ()=>state.attributes.discipline>=75],
  ["disc_hundred","Iron Will","Reach 100 Discipline.","▥", ()=>state.attributes.discipline>=100],
  ["vit_twentyfive","Robust","Reach 25 Vitality.","✚", ()=>state.attributes.vitality>=25],
  ["vit_fifty","Immortal","Reach 50 Vitality.","✚", ()=>state.attributes.vitality>=50],
  ["vit_seventyfive","Untouchable","Reach 75 Vitality.","✚", ()=>state.attributes.vitality>=75],
  ["vit_hundred","Evergreen","Reach 100 Vitality.","✚", ()=>state.attributes.vitality>=100],
  ["agi_twentyfive","Nimble","Reach 25 Agility.","⚡", ()=>state.attributes.agility>=25],
  ["agi_fifty","Phantom","Reach 50 Agility.","⚡", ()=>state.attributes.agility>=50],
  ["agi_seventyfive","Ghost","Reach 75 Agility.","⚡", ()=>state.attributes.agility>=75],
  ["agi_hundred","Wraith","Reach 100 Agility.","⚡", ()=>state.attributes.agility>=100],
  ["total_100","Apprentice","Reach 100 total attribute points.","⬡", ()=>ATTR_KEYS.reduce((s,k)=>s+num(state.attributes[k]),0)>=100],
  ["total_200","Expert","Reach 200 total attribute points.","⬢", ()=>ATTR_KEYS.reduce((s,k)=>s+num(state.attributes[k]),0)>=200],
  ["total_350","Master","Reach 350 total attribute points.","🏅", ()=>ATTR_KEYS.reduce((s,k)=>s+num(state.attributes[k]),0)>=350],
  ["total_500","Perfected","Reach 500 total attribute points.","🏅", ()=>ATTR_KEYS.reduce((s,k)=>s+num(state.attributes[k]),0)>=500],
  ["balanced","Well-Rounded","All attributes at 20+.","⬡", ()=>ATTR_KEYS.every(k=>state.attributes[k]>=20)],
  ["balanced_high","Elite Build","All attributes at 40+.","⬢", ()=>ATTR_KEYS.every(k=>state.attributes[k]>=40)],
  ["balanced_elite","Perfect Specimen","All attributes at 60+.","💎", ()=>ATTR_KEYS.every(k=>state.attributes[k]>=60)],
  ["first_workout","Iron Path","Log your first workout.","◈", ()=>state.workouts.length>=1],
  ["ten_workouts","Dedicated","Log 10 workouts.","◈", ()=>state.workouts.length>=10],
  ["twentyfive_workouts","Devoted","Log 25 workouts.","◈", ()=>state.workouts.length>=25],
  ["fifty_workouts","Iron Will","Log 50 workouts.","◈", ()=>state.workouts.length>=50],
  ["hundred_workouts","Forged in Fire","Log 100 workouts.","🔥", ()=>state.workouts.length>=100],
  ["nutrition_log","Fuelled","Log your first meal.","✚", ()=>state.meals.length>=1],
  ["thirty_meals","Nutritionist","Log 30 meals.","✚", ()=>state.meals.length>=30],
  ["hundred_meals","Dietician","Log 100 meals.","✚", ()=>state.meals.length>=100],
  ["threehundred_meals","Macro Master","Log 300 meals.","✚", ()=>state.meals.length>=300],
  ["first_purchase","Claimed Reward","Make your first shop purchase.","◇", ()=>(state.totalPurchases||state.purchases.length)>=1],
  ["ten_purchases","Regular","Make 10 purchases.","◇", ()=>(state.totalPurchases||state.purchases.length)>=10],
  ["fifty_purchases","Patron","Make 50 purchases.","◇", ()=>(state.totalPurchases||state.purchases.length)>=50],
  ["hundred_purchases","Big Spender","Make 100 purchases.","💠", ()=>(state.totalPurchases||state.purchases.length)>=100],
  ["water_day","Hydrated","Hit 3L water in one day.","💧", ()=>state.water.date===today() && state.water.ml>=3000],
  ["points_500","Coin Collector","Hold 500 RP at once.","◆", ()=>state.points>=500],
  ["points_1000","Treasurer","Hold 1,000 RP at once.","◆", ()=>state.points>=1000],
  ["points_5000","Banker","Hold 5,000 RP at once.","💠", ()=>state.points>=5000],
  ["xp_1000","Getting Started","Earn 1,000 total XP.","✦", ()=>state.totalXp>=1000],
  ["xp_5000","Committed","Earn 5,000 total XP.","✦", ()=>state.totalXp>=5000],
  ["xp_10000","Veteran","Earn 10,000 total XP.","✦", ()=>state.totalXp>=10000],
  ["xp_50000","Elite","Earn 50,000 total XP.","🌟", ()=>state.totalXp>=50000],
  ["cp_500","Combat Ready","Reach 500 combat power.","⚔", ()=>combatPower()>=500],
  ["cp_2000","Battle Hardened","Reach 2,000 combat power.","⚔", ()=>combatPower()>=2000],
  ["cp_5000","Warlord","Reach 5,000 combat power.","⚔", ()=>combatPower()>=5000]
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

/* ---- hygiene ---- */
function ensureHygiene(){
  const body = ensureBody();
  body.hygiene = body.hygiene || {};
  HYGIENE_ITEMS.forEach(h=>{ if(!body.hygiene[h.key]) body.hygiene[h.key] = { lastDone:null }; });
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
    else if(st.overdueDays > 0 && isFinite(st.days)){ if(st.overdueDays <= 1) earned += item.weight * 0.5; }
  });
  return total ? +(earned / total * 100).toFixed(1) : 0;
}
function appearanceIndex(){
  const clean = cleanlinessScore();
  const water = state.water.date===today() ? num(state.water.ml) : 0;
  const hydr = clamp(water / 3000 * 100, 0, 100);
  return +(clean * 0.7 + hydr * 0.3).toFixed(1);
}

/* ---- contradictions ---- */
function detectContradictions(){
  ensureHistory();
  const out = [];
  const hq = state.history.quests || [];
  const washDates = [...new Set(hq
    .filter(q => q.id === "hygiene_shower" ||
                 (q.kind === "quest" && q.id === "default_washing"))
    .map(q => q.date))].sort();
  const workDates = [...new Set(hq
    .filter(q => q.id === "work" && q.kind !== "workout")
    .map(q => q.date))].sort();
  const workoutDates = [...new Set((state.workouts || []).map(w => w.date))].sort();
  const isCovered = (date) => washDates.some(wd => {
    const diff = daysBetween(date, wd);
    return diff >= 0 && diff <= 1;
  });
  const workedNotShowered = workDates.filter(d => !isCovered(d));
  if(workedNotShowered.length >= 1){
    out.push({
      severity: workedNotShowered.length >= 2 ? "high" : "medium",
      text: `You completed Work Quest ${workedNotShowered.length} time${workedNotShowered.length===1?"":"s"} without a logged wash afterward (${workedNotShowered.slice(0,3).join(", ")}). The System does not know if you washed — it knows you didn't record it. If you did wash, log Wash Up.`,
      evidence: `work=${workedNotShowered.length} without wash`
    });
  }
  const trainedNotShowered = workoutDates.filter(d => !isCovered(d));
  if(trainedNotShowered.length >= 1){
    out.push({
      severity: trainedNotShowered.length >= 2 ? "high" : "medium",
      text: `You logged ${trainedNotShowered.length} training session${trainedNotShowered.length===1?"":"s"} without a logged wash afterward (${trainedNotShowered.slice(0,3).join(", ")}). Log Wash Up after training.`,
      evidence: `workouts=${trainedNotShowered.length} without wash`
    });
  }
  const overdue = HYGIENE_ITEMS.map(i=>({ item:i, st:hygieneState(i.key) })).filter(x=>!x.st.ok && isFinite(x.st.days));
  if(overdue.length && (state.questsCleared || 0) > 0){
    const worst = overdue.sort((a,b)=>b.st.overdueDays - a.st.overdueDays)[0];
    if(worst.st.overdueDays >= 1){
      out.push({ severity: worst.st.overdueDays >= 3 ? "high" : "medium", text: `Your ${worst.item.label} is ${worst.st.overdueDays} day${worst.st.overdueDays===1?"":"s"} overdue (last done ${worst.st.lastDone}). It's been ${worst.st.days} days since you logged it.`, evidence: `${worst.item.key} overdue ${worst.st.overdueDays}d` });
    }
  }
  const legsTrained = (state.body?.muscles?.legs?.sessions || 0) > 0;
  if(state.attributes.agility >= 10 && !legsTrained){
    out.push({ severity: "medium", text: `Agility is ${state.attributes.agility.toFixed(1)} but you've never logged a leg or mobility session. Agility without leg/core/mobility work isn't real — the System will flag this until you train those groups.`, evidence: `agility=${state.attributes.agility}, legSessions=0` });
  }
  const strengthFresh = ["chest","back","shoulders","arms","legs"].some(g=>{
    const l = state.body?.muscles?.[g]?.lastTrained;
    return l && daysBetween(l, today()) <= 7;
  });
  if(state.attributes.strength >= 15 && !strengthFresh){
    out.push({ severity: "medium", text: `Strength is ${state.attributes.strength.toFixed(1)} but no muscle group has been trained in the last 7 days. Strength without recent training is a stale number.`, evidence: "strength high, no recent load" });
  }
  return out.sort((a,b)=>(({high:3,medium:2,low:1}[b.severity]) - ({high:3,medium:2,low:1}[a.severity])));
}

/* ---- buffs ---- */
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
  const before = state.buffs.length;
  state.buffs = state.buffs.filter(b=> !b.expiresAt || new Date(b.expiresAt).getTime() > now );
  if(state.buffs.length !== before) save();
}
function activeBuffs(){ pruneBuffs(); return state.buffs || []; }