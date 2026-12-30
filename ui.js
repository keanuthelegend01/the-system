/* ui.js — setters, modals, notifications, nutrition UI, main render pipeline, generic UI */

function setText(id, val){ const el = $(id); if(el) el.textContent = val; }
function setHtml(id, val){ const el = $(id); if(el) el.innerHTML = val; }
function setWidth(id, pct){ const el = $(id); if(el) el.style.width = pct + "%"; }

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

function ensureNotifStack(){
  let el = document.getElementById("soloNotificationStack");
  if(!el){ el = document.createElement("div"); el.id="soloNotificationStack"; document.body.appendChild(el); }
  return el;
}
let soloNotifQueue = [];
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
    if(!meals.length){ insightEl.textContent = "No meals logged yet today. Log food and the System will analyze it."; }
    else {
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
      if(food && Array.isArray(food.tags)){ food.tags.forEach(tg=>{ tagCounts[tg] = (tagCounts[tg]||0) + 1; }); }
    });
    const tags = Object.entries(tagCounts).sort((a,b)=>b[1]-a[1]);
    tagsEl.innerHTML = tags.length
      ? tags.map(([tg,cnt])=>`<span class="sys-tag ${escapeHtml(tg)}">${escapeHtml(tg)} · ${cnt}</span>`).join("")
      : "";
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
    if(!food){ toast("UNKNOWN FOOD","No match in the database. Try a simpler name or a different food."); return false; }
    const n = food.nutrition || {};
    const m = {
      id: uid(), foodId: food.id, name: food.name, unitName: food.unitName || "serving", quantity: qty,
      cal: Math.round(num(n.calories) * qty), protein: +(num(n.protein) * qty).toFixed(1),
      carbs: +(num(n.carbs) * qty).toFixed(1), fat: +(num(n.fat) * qty).toFixed(1),
      sugar: +(num(n.sugar) * qty).toFixed(1), fiber: +(num(n.fiber) * qty).toFixed(1),
      sodium: Math.round(num(n.sodium) * qty), potassium: Math.round(num(n.potassium) * qty),
      calcium: Math.round(num(n.calcium) * qty), iron: +(num(n.iron) * qty).toFixed(1),
      date: today(), timestamp: new Date().toISOString()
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
    if(mealsTodayCount <= 5){ addPoints(1, `Meal: ${m.name}`, "nutrition"); }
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
        cal: Math.round(num(n.calories) * qty), protein: +(num(n.protein) * qty).toFixed(1),
        carbs: +(num(n.carbs) * qty).toFixed(1), fat: +(num(n.fat) * qty).toFixed(1),
        sugar: +(num(n.sugar) * qty).toFixed(1), fiber: +(num(n.fiber) * qty).toFixed(1),
        sodium: Math.round(num(n.sodium) * qty), potassium: Math.round(num(n.potassium) * qty),
        calcium: Math.round(num(n.calcium) * qty), iron: +(num(n.iron) * qty).toFixed(1)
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

function renderBars(container){
  container.innerHTML = Object.entries(state.attributes).map(([k,v])=>`
    <div class="attribute-row">
      <span>${k.toUpperCase()}</span>
      <div class="progress-track"><div class="progress-fill" style="width:${Math.min(100,num(v))}%"></div></div>
      <strong>${num(v).toFixed(1)}</strong>
    </div>`).join("");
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
  const waterTrend = last7Water.length >= 3 ? last7Water.reduce((s,v)=>s+num(v),0)/last7Water.length : null;
  const now = Date.now();
  const week = 7*86400000;
  const q7 = (hist.quests||[]).filter(q=> now - new Date(q.date).getTime() < week).length;
  const q14 = (hist.quests||[]).filter(q=>{ const d = now - new Date(q.date).getTime(); return d >= week && d < 2*week; }).length;
  const questMomentum = (q7 > q14 && q7 >= 3) ? "rising" : (q7 < q14 && q7 < 2) ? "falling" : "steady";
  const lastByAttr = {};
  (hist.quests||[]).forEach(q=>{ lastByAttr[q.attr] = q.date; });
  const neglected = ATTR_KEYS.map(k=>({ k, last: lastByAttr[k] || null })).filter(x=>x.last).sort((a,b)=> new Date(a.last) - new Date(b.last))[0];
  const streakInfo = currentStreak();
  const streak = streakInfo.count;
  const fmtS = s => s[0].toUpperCase() + s.slice(1);
  const weekStart = now - week;
  const gainsThisWeek = {};
  ATTR_KEYS.forEach(k=>{
    const arr = (hist.attributes?.[k] || []);
    gainsThisWeek[k] = arr.filter(x=> new Date(x.date).getTime() >= weekStart).reduce((s,x)=>s+num(x.gain),0);
  });
  const fastestAttr = Object.entries(gainsThisWeek).sort((a,b)=>b[1]-a[1])[0];
  const firstActivity = (state.activity||[]).slice(-1)[0];
  const daysActive = firstActivity ? Math.max(1, daysBetween(firstActivity.date, new Date())) : 1;
  const contradictions = detectContradictions();
  if(contradictions.length){
    const top = contradictions[0];
    return { title: `${top.severity.toUpperCase()} — ${top.evidence}`, text: top.text, rationale: `contradiction:${top.severity}` };
  }
  if(cleared === 0 && !hasFood && !hasWater){
    return { title: "No signal yet.", text: `The System has nothing to observe. ${phase === "morning" ? "The day is open." : "The day is moving."} Complete one small quest — even a two-minute one — and a baseline will begin to form.`, rationale: "questsCleared=0, no food, no water" };
  }
  if(w < 500 && hour >= 12){ return { title: "Hydration is the bottleneck.", text: `Only ${w} ml logged today, and it's ${hour}:00. Water is the cheapest input you have — fix it before adding objectives.`, rationale: `water=${w}ml, hour=${hour}` }; }
  if(!hasFood && hour >= 14){ return { title: "Nutrition data missing.", text: `No meals logged and the day is over half gone. The nutrition dashboard is guessing — log what you've eaten.`, rationale: "no meals, hour>=14" }; }
  if(caloriesLow){ return { title: "Fuel intake is low.", text: `${t.cal} kcal logged by ${hour}:00. Either you're under-logging or under-eating — both distort the picture.`, rationale: `cal=${t.cal}, hour=${hour}` }; }
  if(caloriesHigh){ return { title: "Calorie ceiling exceeded.", text: `${t.cal} kcal logged today. Not a verdict — a data point. If it's a pattern, the trend is the signal.`, rationale: `cal=${t.cal}` }; }
  if(streak >= 3 && hydrationRatio >= 0.6 && active > 0 && spread < 15){
    return { title: `Momentum holding — ${streak}-day streak.`, text: `${state.profile.name}, ${daysActive} days in. Attributes balanced (spread ${spread}). ${questMomentum==="rising" ? "Quest pace rising week-over-week." : "No correction needed."}${fastestAttr && fastestAttr[1] > 0 ? ` Fastest growth: ${fastestAttr[0]} (+${fastestAttr[1].toFixed(1)} this week).` : ""}`, rationale: `streak=${streak}, spread=${spread}, momentum=${questMomentum}` };
  }
  if(spread >= 25){
    return { title: `Imbalance: ${weakest[0]} vs ${strongest[0]}.`, text: `${fmtS(strongest[0])} is ${num(strongest[1]).toFixed(1)}/100 while ${weakest[0]} is ${num(weakest[1]).toFixed(1)}/100 — a ${spread.toFixed(1)}-point gap.${neglected && neglected.k===weakest[0] ? ` ${fmtS(weakest[0])} hasn't been trained since ${new Date(neglected.last).toLocaleDateString()}.` : ""} Narrow the gap with a targeted quest.`, rationale: `spread=${spread.toFixed(1)}` };
  }
  if(waterTrend !== null && w > 0 && w < waterTrend * 0.7){
    return { title: "Hydration below your baseline.", text: `You're at ${w} ml against a 7-day average of ${Math.round(waterTrend)} ml — ${Math.round(waterTrend-w)} ml behind your own normal. Drift, not crisis.`, rationale: `water=${w}ml, 7-day avg=${Math.round(waterTrend)}ml` };
  }
  if(neglected){
    const days = daysBetween(neglected.last, today());
    if(days >= 5){
      return { title: `${neglected.k} going cold.`, text: `${fmtS(neglected.k)} hasn't been trained in ${days} days. Attributes drift down after 7. A single quest now resets the clock.`, rationale: `${neglected.k} last trained ${days} days ago` };
    }
  }
  if(questMomentum === "falling"){
    return { title: "Quest pace falling.", text: `${q7} quests this week vs ${q14} last week. Not a failure — a wobble. One small quest today reverses the trend.`, rationale: `this week=${q7}, last week=${q14}` };
  }
  if(active === 0){
    return { title: "Quest board cleared.", text: `All missions complete. Lowest attribute: ${weakest[0]} (${num(weakest[1]).toFixed(1)}/100). Create one challenge that trains it.`, rationale: "active quests=0" };
  }
  if(phase === "morning"){
    return { title: `Morning brief — ${state.profile.name}.`, text: `${rank()} · LV.${state.level} · ${fmt(combatPower())} CP · ${daysActive}d active. Weakest: ${weakest[0]} (${num(weakest[1]).toFixed(1)}/100).${streakInfo.atRisk ? ` Streak at risk — ${streakInfo.hoursLeft}h left today.` : ""} Set the tone with one quest before noon.`, rationale: "phase=morning" };
  }
  if(phase === "evening"){
    const remaining = activeQuestCount();
    return { title: `Evening close — ${state.profile.name}.`, text: `${remaining} active quest${remaining===1?"":"s"} remaining. ${streakInfo.atRisk ? `Streak at risk — ${streakInfo.hoursLeft}h left.` : streak > 0 ? `${streak}-day streak safe.` : "No streak yet."} Weakest: ${weakest[0]}. ${hasWater ? "" : "Water still unlogged."}`, rationale: "phase=evening" };
  }
  return { title: `Watching: ${weakest[0]}.`, text: `${fmtS(weakest[0])} is your lowest attribute at ${num(weakest[1]).toFixed(1)}/100.${questMomentum==="rising" ? " Quest pace is rising." : ""} No red flags. This is a planning prompt, not a diagnosis.`, rationale: "default" };
}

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
  const deleteBtn = (!isDefault && !archived) ? `<button class="delete-quest-btn" data-delete-quest="${quest.id}" title="Delete custom quest">×</button>` : "";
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

/* ---- NEW in v6: view-active helper for the penalty system ---- */
function isViewActive(name){
  const v = document.getElementById(`view-${name}`);
  return !!(v && v.classList.contains("active"));
}

function showView(name){
  document.querySelectorAll(".view").forEach(v=>v.classList.toggle("active", v.id===`view-${name}`));
  document.querySelectorAll(".side-nav [data-view], .mobile-nav [data-view]").forEach(b=>b.classList.toggle("active", b.dataset.view===name));
  window.scrollTo({top:0,behavior:"smooth"});
  /* ===== LEVEL-UP REWARD PENALTY SYSTEM (v6) =====
     Entering the Reward Shop while a penalty round is pending opens the walkthrough. */
  if(name === "shop" && typeof maybeOpenPenaltyWalkthrough === "function"){
    setTimeout(maybeOpenPenaltyWalkthrough, 250);
  }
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
function startGame(){
  state.started = true;
  log("System initialized","Player profile awakened","✧");
  playSystemSound();
  save(); render();
  toast("WELCOME, PLAYER","The System is now recording your progress.");
}
function exportSave(){
  const now = new Date();
  const stamp = now.toISOString().replace(/[:.]/g,"-").slice(0,19);
  const payload = {
    _meta: {
      app: "THE SYSTEM", version: "v6",
      exportedAt: now.toISOString(), exportedAtReadable: now.toLocaleString(),
      playerName: state.profile?.name || "PLAYER",
      level: state.level, totalXp: state.totalXp, questsCleared: state.questsCleared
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
  setTimeout(()=>{ document.body.removeChild(a); URL.revokeObjectURL(url); }, 0);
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
        `Restore this save?\n\nPlayer: ${name}\nLevel: ${lvl}\nTotal XP: ${xp}\nSaved: ${when}\n\nThis will OVERWRITE your current save. Continue?`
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