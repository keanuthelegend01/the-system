/* workouts.js — exercise library, workout logging, muscle model, avatar, weight log */

const MUSCLE_ATTR_CONTRIB = {
  chest:     { strength:0.40, discipline:0.05 },
  legs:      { strength:0.35, agility:0.30, vitality:0.10 },
  shoulders: { strength:0.25, discipline:0.05 },
  back:      { strength:0.40, discipline:0.05 },
  arms:      { strength:0.20, discipline:0.05 },
  core:      { strength:0.15, agility:0.25, vitality:0.10 }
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

const EXERCISE_LIBRARY = [
  { id:"upperchest",      name:"Upper Chest",           group:"chest",     unit:"reps" },
  { id:"lowerchest",      name:"Lower Chest",           group:"chest",     unit:"reps" },
  { id:"pushups",         name:"Pushups",               group:"chest",     unit:"reps" },
  { id:"barbellsquats",   name:"Barbell Squats",        group:"legs",      unit:"reps" },
  { id:"glutes",          name:"Glutes",                group:"legs",      unit:"reps" },
  { id:"anteriordelts",   name:"Anterior Deltoids",     group:"shoulders", unit:"reps" },
  { id:"posteriordelts",  name:"Posterior Deltoids",    group:"shoulders", unit:"reps" },
  { id:"lataeraldelts",   name:"Lateral Deltoids",      group:"shoulders", unit:"reps" },
  { id:"lats",            name:"Latissimus Dorsi",      group:"back",      unit:"reps" },
  { id:"rhomboids",       name:"Rhomboids",             group:"back",      unit:"reps" },
  { id:"uptrap",          name:"Upper Trapezius",       group:"back",      unit:"reps" },
  { id:"biceps",          name:"Biceps",                group:"arms",      unit:"reps" },
  { id:"triceps",         name:"Triceps",               group:"arms",      unit:"reps" },
  { id:"frforearm",       name:"Front Forearm",         group:"arms",      unit:"reps" },
  { id:"bkforearm",       name:"Back Forearm",          group:"arms",      unit:"reps" },
  { id:"abs",             name:"V-Ups",                 group:"core",      unit:"reps" }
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
          <input id="workoutQuery" name="query" type="text" list="workoutOptions" placeholder="e.g. Upper Chest, Squats, Pushups..." required autocomplete="off" />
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
    if(!ex){ toast("UNKNOWN EXERCISE","Not in the library. Try 'Upper Chest', 'Squats', 'Pushups'..."); return false; }
    const rowEls = document.querySelectorAll("#setRows .set-row");
    const sets = [];
    rowEls.forEach(row=>{
      const reps = Math.max(1, num(row.querySelector(".set-reps")?.value));
      const weight = Math.max(0, num(row.querySelector(".set-weight")?.value));
      sets.push({ reps, weight });
    });
    if(!sets.length){ toast("NO SETS","Add at least one set before saving."); return false; }
    const minutes = Math.max(1, num(fd.get("minutes")));
    const notes = fd.get("notes") || "";
    const totalSets = sets.length;
    const totalReps = sets.reduce((s, x) => s + x.reps, 0);
    const totalVolume = sets.reduce((s, x) => s + x.reps * (x.weight || 1), 0);
    const avgReps = totalReps / totalSets;
    const topWeight = sets.reduce((m, x) => Math.max(m, x.weight), 0);
    const xp = Math.max(10, Math.min(200, Math.round(minutes * 0.8 + totalVolume / 40)));
    const w = { id: uid(), exerciseId: ex.id, exerciseName: ex.name, group: ex.group, unit: ex.unit, sets, totalSets, totalReps, avgReps, topWeight, totalVolume, minutes, notes, xp, date: today(), timestamp: new Date().toISOString() };
    state.workouts.push(w);
    addXP(xp, `Training: ${ex.name}`, "training");
    const baseLoad = Math.max(1, Math.min(6, totalVolume / 100));
    loadMuscle(ex.group, baseLoad, `Training: ${ex.name} (${totalSets}×${totalReps} @${topWeight}kg)`);
    const rp = Math.max(2, Math.round(xp / 5));
    addPoints(rp, `Training: ${ex.name}`, "training");
    ensureHistory();
    state.history.quests.push({ date: today(), id: w.id, name: `${ex.name} (${totalSets}×${totalReps} @${topWeight}kg)`, attr:"strength", gain: baseLoad, xp, rp, kind:"workout" });
    if(state.history.quests.length > 200) state.history.quests.shift();
    state.history.workouts.push({ date: today(), name: ex.name, group: ex.group, totalSets, totalReps, avgReps, topWeight, totalVolume, minutes });
    if(state.history.workouts.length > 200) state.history.workouts.shift();
    log("Workout logged", `${ex.name} · ${totalSets} sets · ${totalReps} reps @${topWeight}kg`, "◈");
    checkAchievements();
    toast("TRAINING RECORDED", `${ex.group.toUpperCase()} +${baseLoad.toFixed(1)} load · +${xp} XP · +${rp} RP`);
  });
  setTimeout(()=>{
    const qInput = document.getElementById("workoutQuery");
    const preview = document.getElementById("workoutPreview");
    const setRows = document.getElementById("setRows");
    const addSetBtn = document.getElementById("addSetBtn");
    if(!setRows) return;
    function bindRow(row){
      row.querySelector(".set-remove")?.addEventListener("click", ()=>{
        if(setRows.querySelectorAll(".set-row").length <= 1) return;
        row.remove(); renumberSets();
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
      setRows.appendChild(newRow); bindRow(newRow);
      newRow.querySelector(".set-reps")?.focus();
    });
    function updatePreview(){
      const ex = findExercise(qInput?.value);
      if(!ex){ if(preview) preview.innerHTML = `<p class="muted">Pick an exercise above to see which muscle group it trains.</p>`; return; }
      const rows = Array.from(setRows.querySelectorAll(".set-row"));
      const totalReps = rows.reduce((s, r) => s + Math.max(1, num(r.querySelector(".set-reps")?.value)), 0);
      const totalVolume = rows.reduce((s, r) => {
        const reps = Math.max(1, num(r.querySelector(".set-reps")?.value));
        const wt = Math.max(0, num(r.querySelector(".set-weight")?.value));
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
    if(!byEx[key]) byEx[key] = { name: w.exerciseName || w.name, group: w.group || "—", sets:0, reps:0, weight:0 };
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


function decayMuscles(){
  MUSCLE_GROUPS.forEach(g=>{
    const m = state.body?.muscles?.[g];
    if(!m || !m.lastTrained) return;
    const since = daysBetween(m.lastTrained, today());
    if(since <= 2) return;
    if(num(m.load) <= 0) return;
    const decay = Math.min(num(m.load), 0.5);
    m.load = +(num(m.load) - decay).toFixed(2);
    if(m.load < 0) m.load = 0;
  });
}