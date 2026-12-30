/* rewards.js — reward shop, cooldowns, inventory render, purchase flow, countdowns,
   + 7-day usage pruning and "most-used rewards" leaderboard (v5.3)
   + LEVEL-UP REWARD PENALTY SYSTEM (v6)
   + multi-buff/debuff array support */

let activeCountdowns = {};

/* ---- 7-day usage window ---- */
const REWARD_HISTORY_DAYS = 7;

function pruneOldPurchases(){
  if(!Array.isArray(state.purchases)) { state.purchases = []; return; }
  const cutoff = new Date(Date.now() - REWARD_HISTORY_DAYS * 86400000)
    .toISOString().split("T")[0];
  const before = state.purchases.length;
  state.purchases = state.purchases.filter(p => {
    const d = (p && p.date) ? String(p.date) : "";
    return d >= cutoff;
  });
  if(state.purchases.length !== before) save();
}

function rewardUsageStats(){
  pruneOldPurchases();
  const counts = {};
  (state.purchases || []).forEach(p => {
    if(!p || !p.name) return;
    counts[p.name] = (counts[p.name] || 0) + 1;
  });
  const total = Object.values(counts).reduce((s, n) => s + n, 0);
  const rows = Object.entries(counts)
    .map(([name, count]) => ({
      name,
      count,
      pct: total > 0 ? (count / total) * 100 : 0
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return { rows, total };
}

function renderUsageLeaderboard(){
  const el = $("rewardUsageList");
  if(!el) return;
  const { rows, total } = rewardUsageStats();

  const countEl = $("rewardUsageCount");
  if(countEl){
    countEl.textContent = rows.length
      ? `${rows.length} REWARD${rows.length === 1 ? "" : "S"} · ${total} USE${total === 1 ? "" : "S"} IN LAST 7 DAYS`
      : "NO USE IN LAST 7 DAYS";
  }

  if(!rows.length){
    el.innerHTML = '<div class="empty-state">No rewards used in the last 7 days. Buy or use something and it will appear here, ranked by usage.</div>';
    return;
  }

  el.innerHTML = rows.map((row, idx) => {
    const barPct = Math.max(2, Math.round(row.pct));
    const isTop = idx === 0;
    return `<div class="usage-row${isTop ? " top" : ""}">
      <div class="usage-rank">#${idx + 1}</div>
      <div class="usage-main">
        <div class="usage-name">${escapeHtml(row.name)}</div>
        <div class="usage-bar-wrap"><div class="usage-bar" style="width:${barPct}%"></div></div>
      </div>
      <div class="usage-stats">
        <span class="usage-count">${row.count}× used</span>
        <span class="usage-pct">${row.pct.toFixed(1)}% of all</span>
      </div>
    </div>`;
  }).join("");
}

/* ============================================================
   LEVEL-UP REWARD PENALTY SYSTEM (v6) — ENGINE
   ============================================================ */
const PENALTY_STEPS = {
  energyPotions:{ cost:{base:50, delta:5}, cooldownHours:{base:24, delta:2}, limit:null },
  aquella:      { cost:{base:20, delta:2}, cooldownHours:{base:10, delta:1}, limit:null },
  cigarette:    { cost:{base:5,  delta:3}, cooldownHours:null, limit:{base:10, delta:-1} },
  vape:         { cost:{base:1,  delta:3}, cooldownHours:null, limit:{base:40, delta:-2} },
  joint:        { cost:{base:50, delta:5}, cooldownHours:{base:12, delta:1}, limit:null },
  twizzas:      { cost:{base:14, delta:2}, cooldownHours:null, limit:{base:5,  delta:-1} },
  bigchip:      { cost:{base:20, delta:2}, cooldownHours:{base:8,  delta:0.5}, limit:null },
  smallchip:    { cost:{base:10, delta:2}, cooldownHours:{base:8,  delta:0.5}, limit:{base:3, delta:-1} },
  pornvids:     { cost:{base:50, delta:3}, cooldownHours:{base:11, delta:2}, limit:null }
};

(function verifyPenaltyTable(){
  Object.keys(PENALTY_STEPS).forEach(id=>{
    const cfg = VANISHING_REWARDS[id], s = PENALTY_STEPS[id];
    if(!cfg || !s) return;
    if(s.cost && num(cfg.cost) !== s.cost.base)
      console.warn(`[PENALTY] ${id}.cost literal ${cfg.cost} ≠ table base ${s.cost.base}`);
    if(s.cooldownHours && num(cfg.cooldownHours) !== s.cooldownHours.base)
      console.warn(`[PENALTY] ${id}.cooldownHours literal ${cfg.cooldownHours} ≠ table base ${s.cooldownHours.base}`);
    if(s.limit && num(cfg.limit) !== s.limit.base)
      console.warn(`[PENALTY] ${id}.limit literal ${cfg.limit} ≠ table base ${s.limit.base}`);
  });
})();

function buffList(reward){
  if(!reward) return [];
  if(Array.isArray(reward.buffs)) return reward.buffs.filter(b=>b && b.attr && b.amount);
  if(reward.buff && reward.buff.attr && reward.buff.amount) return [reward.buff];
  return [];
}
function debuffList(reward){
  if(!reward) return [];
  if(Array.isArray(reward.debuffs)) return reward.debuffs.filter(d=>d && d.attr && d.amount);
  if(reward.debuff && reward.debuff.attr && reward.debuff.amount) return [reward.debuff];
  return [];
}

function getPenalties(id){
  if(!state.rewardPenalties) state.rewardPenalties = {};
  if(!state.rewardPenalties[id]) state.rewardPenalties[id] = { cost:0, cooldownHours:0, limit:0 };
  return state.rewardPenalties[id];
}

function rewardEffective(id){
  const cfg = VANISHING_REWARDS[id];
  const s = PENALTY_STEPS[id];
  if(!cfg || !s) return cfg;
  const p = getPenalties(id);
  const cost = Math.max(1, Math.round(s.cost.base + s.cost.delta * num(p.cost)));
  const cooldownHours = s.cooldownHours
    ? Math.max(0, +(s.cooldownHours.base + s.cooldownHours.delta * num(p.cooldownHours)).toFixed(2))
    : (cfg.cooldownHours || 0);
  const limit = s.limit
    ? Math.max(1, Math.round(s.limit.base + s.limit.delta * num(p.limit)))
    : num(cfg.limit);
  return { ...cfg, cost, cooldownHours, limit };
}

function penaltyOptionsFor(id){
  const s = PENALTY_STEPS[id];
  if(!s) return [];
  const eff = rewardEffective(id);
  const out = [];
  out.push({ field:"cost", label:"Increase Cost", amount:s.cost.delta, unit:"RP",
             desc:`Cost +${s.cost.delta} RP (${eff.cost} → ${eff.cost + s.cost.delta})` });
  if(s.cooldownHours) out.push({ field:"cooldownHours", label:"Increase Cooldown", amount:s.cooldownHours.delta, unit:"h",
             desc:`Cooldown +${s.cooldownHours.delta}h (${eff.cooldownHours}h → ${+(eff.cooldownHours + s.cooldownHours.delta).toFixed(1)}h)` });
  if(s.limit) out.push({ field:"limit", label:"Decrease Limit", amount:s.limit.delta, unit:"uses",
             desc:`Daily limit ${s.limit.delta} (${eff.limit} → ${Math.max(1, eff.limit + s.limit.delta)})` });
  return out;
}

function migratePenaltyLiteralsOnce(){
  if(state.penaltyMigrated) return;
  if(!state.rewardPenalties) state.rewardPenalties = {};
  Object.keys(PENALTY_STEPS).forEach(id=>{
    const cfg = VANISHING_REWARDS[id];
    const s = PENALTY_STEPS[id];
    if(!cfg || !s) return;
    const p = getPenalties(id);
    if(s.cost && !p.cost){
      p.cost = Math.max(0, Math.round((num(cfg.cost) - s.cost.base) / s.cost.delta));
    }
    if(s.cooldownHours && !p.cooldownHours){
      p.cooldownHours = Math.max(0, Math.round((num(cfg.cooldownHours) - s.cooldownHours.base) / s.cooldownHours.delta));
    }
    if(s.limit && !p.limit){
      p.limit = Math.max(0, Math.round((num(cfg.limit) - s.limit.base) / s.limit.delta));
    }
  });
  state.penaltyMigrated = true;
  save();
}
migratePenaltyLiteralsOnce();

function onLevelUpGained(levelsGained, newLevel){
  if(!Array.isArray(state.pendingPenaltyRounds)) state.pendingPenaltyRounds = [];
  for(let i=0;i<levelsGained;i++){
    state.pendingPenaltyRounds.push({ level: newLevel - levelsGained + i + 1, createdAt: new Date().toISOString() });
  }
  state.lastPenaltyLevel = Math.max(num(state.lastPenaltyLevel)||1, newLevel);
  save();
  showLevelUpOverlay(newLevel, levelsGained);
  if(typeof isViewActive === "function" && isViewActive("shop")){
    setTimeout(maybeOpenPenaltyWalkthrough, 3600);
  }
}

function showLevelUpOverlay(level, levelsGained){
  if(typeof createSparkles === "function") createSparkles();
  playLevelUpSound();
  const oldOverlay = document.getElementById("levelUpOverlay");
  if(oldOverlay) oldOverlay.remove();
  const el = document.createElement("div");
  el.id = "levelUpOverlay";
  el.className = "levelup-overlay";
  el.innerHTML = `
    <div class="levelup-grid"></div>
    <div class="levelup-content">
      <div class="levelup-mark">S Y S T E M <span>//</span> LEVEL UP</div>
      <div class="levelup-ring"><div class="levelup-ring-inner">LV</div></div>
      <p class="levelup-eyebrow">${levelsGained > 1 ? `${levelsGained} LEVELS GAINED` : "LEVEL INCREASED"}</p>
      <h1 class="levelup-title">LEVEL <span>${level}</span></h1>
      <p class="levelup-rank">${rank()} · COMBAT POWER ${fmt(combatPower())}</p>
      <p class="levelup-note">The System has recorded your evolution.<br>Reward economy recalibration pending at the Reward Shop.</p>
      <p class="levelup-dismiss">CLICK ANYWHERE TO DISMISS</p>
    </div>`;
  document.body.appendChild(el);
  const dismiss = ()=>{ el.classList.add("out"); setTimeout(()=>el.remove(), 320); };
  el.addEventListener("click", dismiss);
  setTimeout(dismiss, 4000);
}

let penaltyWalkthrough = null;

function penaltyOrder(){
  const order = [];
  REWARD_TIERS.forEach(tier=>tier.rewards.forEach(r=>{
    if(r && PENALTY_STEPS[r.id] && VANISHING_REWARDS[r.id]) order.push(r.id);
  }));
  Object.keys(VANISHING_REWARDS).forEach(id=>{
    if(PENALTY_STEPS[id] && !order.includes(id)) order.push(id);
  });
  return order;
}

function maybeOpenPenaltyWalkthrough(){
  if(!Array.isArray(state.pendingPenaltyRounds) || !state.pendingPenaltyRounds.length) return;
  if(penaltyWalkthrough) return;
  if(document.getElementById("penaltyWalkthrough")) return;
  penaltyWalkthrough = { round: state.pendingPenaltyRounds[0], order: penaltyOrder(), index: 0, staged: {} };
  renderPenaltyStep();
}

function renderPenaltyStep(){
  const w = penaltyWalkthrough;
  if(!w) return;
  if(w.index >= w.order.length){ finalizePenaltyRound(); return; }
  const id = w.order[w.index];
  const cfg = VANISHING_REWARDS[id];
  const eff = rewardEffective(id);
  const opts = penaltyOptionsFor(id);
  const old = document.getElementById("penaltyWalkthrough");
  if(old) old.remove();
  const el = document.createElement("div");
  el.id = "penaltyWalkthrough";
  el.className = "modal-backdrop";
  el.innerHTML = `
    <div class="modal panel penalty-modal">
      <div class="modal-header">
        <div><p class="eyebrow">REWARD ECONOMY // LEVEL ${w.round.level} RECALIBRATION</p>
        <h2>CHOOSE A PENALTY · ${w.index + 1}/${w.order.length}</h2></div>
      </div>
      <div class="penalty-progress"><div class="penalty-progress-bar" style="width:${Math.round(w.index / w.order.length * 100)}%"></div></div>
      <p class="penalty-reward-name">${escapeHtml(cfg.name)}</p>
      <p class="penalty-reward-desc">${escapeHtml(cfg.description)}</p>
      <p class="penalty-current">Current: <b>${fmt(eff.cost)} RP</b>${eff.cooldownHours ? ` · <b>${eff.cooldownHours}h</b> cooldown` : ""} · <b>${eff.limit}</b> limit</p>
      <div class="penalty-options">
        ${opts.map((o,i)=>`<button class="penalty-option" data-penalty-opt="${i}">
          <strong>${escapeHtml(o.label)}</strong><span>${escapeHtml(o.desc)}</span></button>`).join("")}
      </div>
      <p class="penalty-warn">All options are permanent penalties. One choice per reward. This cannot be undone.</p>
    </div>`;
  document.body.appendChild(el);
  el.querySelectorAll("[data-penalty-opt]").forEach(btn=>{
    btn.addEventListener("click", ()=>{
      const o = opts[num(btn.dataset.penaltyOpt)];
      w.staged[id] = o.field;
      w.index++;
      renderPenaltyStep();
    });
  });
}

function finalizePenaltyRound(){
  const w = penaltyWalkthrough;
  if(!w) return;
  Object.entries(w.staged).forEach(([id, field])=>{
    const p = getPenalties(id);
    p[field] = num(p[field]) + 1;
  });
  state.pendingPenaltyRounds.shift();
  penaltyWalkthrough = null;
  const el = document.getElementById("penaltyWalkthrough");
  if(el) el.remove();
  log("Reward economy recalibrated", `Level ${w.round.level} penalties applied to all rewards`, "⚠", "", "penalty");
  save();
  playSystemSound();
  toast("ECONOMY RECALIBRATED", "Reward costs, limits and cooldowns have worsened. This is permanent.");
  if(typeof render === "function") render();
  if(state.pendingPenaltyRounds.length) setTimeout(maybeOpenPenaltyWalkthrough, 400);
}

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
  const cfg = rewardEffective(rewardId);
  if(!cfg) return null;
  if(!cfg.type){
    return { type:'unlimited', currentCount:0, limit:0, remaining:Infinity, inCooldown:false, cooldownEnds:null, cooldownRemaining:0, cooldownTotal:0, available:true };
  }
  if(cfg.type === 'limit_cooldown'){
    const t = getRewardTracking(rewardId);
    const now = getSATime();
    const todayStr = getTodayDateString();
    if(cfg.resetType === 'daily'){
      if(t.lastResetDate !== todayStr){ bankDailyLeftovers(); }
      return { type:'limit_cooldown', currentCount: t.currentCount, limit: cfg.limit, remaining: Math.max(0, cfg.limit - t.currentCount), cooldownHours: 0, inCooldown: false, cooldownEnds: null, cooldownRemaining: 0, cooldownTotal: 0, available: t.currentCount < cfg.limit, resetAtMidnight: true };
    }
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
  const eff = rewardEffective(reward.id) || reward;
  const info = rewardInfo(eff.id);
  if(!info) return true;
  if(eff.timeRestricted && !isWithinAllowedHours(eff)) return false;
  return info.available;
}

function recordRewardUsage(rewardId){
  const cfg = rewardEffective(rewardId);
  if(!cfg || !cfg.type) return;
  if(cfg.type === 'limit_cooldown'){
    const t = getRewardTracking(rewardId);
    const now = getSATime();
    t.currentCount++;
    t.lastUpdated = now.toISOString();
    if(cfg.resetType === 'daily') return;
    if(t.currentCount >= cfg.limit && !t.cooldownStart){
      const hours = num(cfg.cooldownHours);
      if(hours > 0){
        const ends = new Date(now.getTime() + hours * 3600000);
        t.cooldownStart = now.toISOString();
        t.cooldownEnds  = ends.toISOString();
      } else {
        t.currentCount = 0; t.cooldownStart = null; t.cooldownEnds = null;
      }
    }
  }
}

function applyRewardDebuff(reward){
  const list = debuffList(reward);
  if(!list.length) return;
  list.forEach(({ attr, amount, note, durationHours })=>{
    const lost = loseAttribute(attr, Math.abs(amount), `Reward: ${reward.name} (${note||"debuff"})`);
    if(lost > 0){
      toast("DEBUFF APPLIED", `${attr.toUpperCase()} -${lost.toFixed(2)} · ${note||""}`);
      const hours = num(durationHours) > 0 ? num(durationHours) : 6;
      addBuff({
        id: "debuff_"+reward.id+"_"+attr,
        label: (note||"Debuff") + " (" + reward.name + ")",
        attr, amount: -Math.abs(amount),
        expiresAt: new Date(Date.now() + hours*3600*1000).toISOString(),
        reason: "reward_debuff"
      });
    }
  });
}
function applyRewardBuff(reward){
  const list = buffList(reward);
  if(!list.length) return;
  list.forEach(({ attr, amount, note, durationHours })=>{
    const gained = gainAttribute(attr, Math.abs(amount), `Reward: ${reward.name} (${note||"buff"})`);
    if(gained > 0) toast("BUFF APPLIED", `${attr.toUpperCase()} +${gained.toFixed(2)} · ${note||""}`);
    const hours = num(durationHours) > 0 ? num(durationHours) : 6;
    addBuff({
      id: "buff_"+reward.id+"_"+attr,
      label: (note||"Buff") + " (" + reward.name + ")",
      attr, amount: Math.abs(amount),
      expiresAt: new Date(Date.now() + hours*3600*1000).toISOString(),
      reason: "reward_buff"
    });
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
  const totalSeconds = (cooldownTotalSeconds && cooldownTotalSeconds > 0) ? cooldownTotalSeconds : Math.max(1, Math.floor((cooldownEnd.getTime() - getSATime().getTime())/1000));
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
  pruneOldPurchases();
  const container = $("shopGrid");
  if(!container) return;
  let html = "";
  REWARD_TIERS.forEach(tier=>{
    html += `<div class="reward-tier tier-${tier.id}" style="grid-column:1/-1">`;
    html += `<div class="tier-header"><div>${escapeHtml(tier.name)}</div><div style="font-size:.8em">${escapeHtml(tier.description)}</div></div>`;
    html += `<div class="rewards-grid" id="rewards-${tier.id}">`;
    tier.rewards.forEach(r=>{
      if(!r) return;
      const cfg = rewardEffective(r.id);
      if(!cfg) return;
      html += renderRewardCard(cfg);
    });
    html += `</div></div>`;
  });
  container.innerHTML = html;
  REWARD_TIERS.forEach(tier=>{
    tier.rewards.forEach(r=>{
      if(!r) return;
      const cfg = rewardEffective(r.id);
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
  renderUsageLeaderboard();
}

function renderRewardCard(reward){
  const eff = rewardEffective(reward.id) || reward;
  const cfg = eff;
  const info = rewardInfo(eff.id);
  const canAfford = state.points >= eff.cost;
  const timeOK = !eff.timeRestricted || isWithinAllowedHours(eff);
  const available = info.available && timeOK;
  const disabled = !canAfford || !available;
  const banked = inventoryCount(eff.id);
  let html = `<div class="reward-item${disabled ? ' disabled' : ''}" data-reward-id="${eff.id}"`;
  if(disabled){
    let title = '';
    if(!canAfford) title = `You need ${eff.cost - state.points} more RP for this reward`;
    else if(!timeOK){
      const timeInfo = getTimeUntilAvailableForReward(eff);
      title = `Available only ${eff.allowedHours.start}:00–${eff.allowedHours.end}:00\nNext: ${timeInfo ? timeInfo.availableAt : eff.allowedHours.start+':00'}`;
    } else if(info.inCooldown){
      const end = new Date(info.cooldownEnds);
      title = `Cooldown: ${info.cooldownRemaining.toFixed(1)}h remaining\nAvailable: ${end.toLocaleString()}`;
    }
    if(title) html += ` title="${escapeHtml(title)}"`;
  }
  html += `>`;
  html += `<div class="reward-name">${escapeHtml(eff.name)}</div>`;
  html += `<div class="reward-description">${escapeHtml(eff.description)}</div>`;
  if(cfg && cfg.type === 'limit_cooldown'){ html += `<div class="reward-usage">📦 ${info.currentCount}/${info.limit} uses</div>`; }
  if(banked > 0){
    const days = inventoryDaysBanked(eff.id);
    const ageNote = days === null ? "" : (days === 0 ? " · banked today" : ` · banked ${days}d ago`);
    html += `<div class="reward-inventory-badge" title="Carried over from a previous day. Costs the same RP, does not touch today's limit or cooldown.">🏦 ${banked} in inventory${ageNote}</div>`;
  }
  html += `<div class="reward-cost"><span>${fmt(eff.cost)}</span> RP</div>`;
  if(!available){
    if(info.inCooldown){
      const end = new Date(info.cooldownEnds);
      const timeStr = end.toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'});
      html += `<div class="hybrid-overlay" data-cooldown-ends="${info.cooldownEnds}" data-cooldown-total="${info.cooldownTotal}" data-reward-id="${eff.id}">
        <div class="icon">⏳</div>
        <div class="message">On Cooldown</div>
        <div class="time">${info.currentCount}/${info.limit} used<br>${info.cooldownRemaining.toFixed(1)}h remaining<br>(${timeStr})</div>
      </div>`;
    } else if(!timeOK){
      const timeInfo = getTimeUntilAvailableForReward(eff);
      const h = eff.allowedHours;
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
  const r = rewardEffective(id);
  if(!r) return;
  const banked = inventoryCount(id);
  if(banked > 0){ openInventoryUsePrompt(r, 'shop'); return; }
  if(!isRewardAvailable(r)){ toast("UNAVAILABLE", "This reward is on cooldown or outside its allowed time window."); return; }
  if(state.points < r.cost){ toast("TRANSACTION DENIED","Insufficient Reward Points."); return; }
  openRewardConfirmModal(r);
}

function openInventoryUsePrompt(reward, origin){
  const eff = rewardEffective(reward.id) || reward;
  const banked = inventoryCount(eff.id);
  const canAfford = state.points >= eff.cost;
  const days = inventoryDaysBanked(eff.id);
  const ageNote = days === null ? "" : (days === 0 ? "banked today" : `banked ${days} day${days===1?"":"s"} ago`);
  openModal("INVENTORY AVAILABLE", `
    <div class="confirm-box">
      <p><strong>${escapeHtml(eff.name)}</strong></p>
      <p class="muted">${escapeHtml(eff.description)}</p>
      <p style="color:var(--gold);font:700 14px var(--display)">🏦 You have ${banked} banked use${banked===1?"":"s"} in inventory${ageNote ? ` (${ageNote})` : ""}.</p>
      <p class="muted">Using a banked use costs the same <strong>${fmt(eff.cost)} RP</strong> as the shop item. It does <strong>not</strong> consume today's limit, does <strong>not</strong> trigger a cooldown, and applies the same effect${buffList(eff).length||debuffList(eff).length?'s':''}.</p>
      ${!canAfford ? `<p style="color:var(--red)">You need ${fmt(eff.cost - state.points)} more RP to use a banked use.</p>` : ""}
    </div>
    <div class="modal-actions">
      <button type="button" class="btn btn-outline" data-cancel>CANCEL</button>
      ${canAfford ? `<button type="button" class="btn btn-primary" id="useInventoryBtn">USE BANKED USE (${fmt(eff.cost)} RP)</button>` : ""}
    </div>
  `, ()=>false);
  setTimeout(()=>{
    const btn = document.getElementById("useInventoryBtn");
    if(btn) btn.onclick = ()=>{ closeModal(); executeInventoryUse(eff, origin); };
  }, 0);
}

function executeInventoryUse(reward, origin){
  const eff = rewardEffective(reward.id) || reward;
  const banked = inventoryCount(eff.id);
  if(banked <= 0){ toast("NO INVENTORY", "You have no banked uses left for this reward."); return; }
  if(state.points < eff.cost){ toast("TRANSACTION DENIED","Insufficient Reward Points."); return; }
  state.points -= eff.cost;
  const inv = getInventoryEntry(eff.id);
  inv.count = Math.max(0, inv.count - 1);
  if(buffList(eff).length) applyRewardBuff(eff);
  applyRewardDebuff(eff);
  const purchase = { id: uid(), name: eff.name, price: eff.cost, date: today(), timestamp: new Date().toISOString(), cooldownHours: null, timeRestricted: false, source: "inventory" };
  state.purchases.push(purchase);
  state.totalPurchases = (num(state.totalPurchases)||0) + 1;
  log("Inventory use", `${eff.name} · -${eff.cost} RP · banked (${inv.count} left)`, "🏦", `-${eff.cost} RP`, "inventory");
  if(typeof checkAchievements === "function") checkAchievements();
  save();
  playCashSound();
  playRewardSound();
  if(typeof showSoloNotification === "function") showSoloNotification(eff, eff.cost, "purchase");
  toast("INVENTORY USE", `${eff.name} · ${eff.cost} RP spent · ${inv.count} banked left.`);
  render();
}

function openRewardConfirmModal(reward){
  const eff = rewardEffective(reward.id) || reward;
  const cfg = eff;
  const info = rewardInfo(eff.id);
  let warning = '';
  if(cfg && cfg.type === 'limit_cooldown'){
    const nextCount = info.currentCount + 1;
    warning = `\n📦 Pack usage: ${nextCount}/${cfg.limit}`;
    if(nextCount >= cfg.limit) warning += ` (FINAL USE)\n⚡ After this, ${cfg.cooldownHours}h cooldown begins`;
    else warning += `\n⚡ ${cfg.limit - nextCount + 1} uses remain before ${cfg.cooldownHours}h cooldown`;
  }
  if(eff.timeRestricted){
    const h = eff.allowedHours;
    warning += `\n⏰ Time restricted: ${h.start}:00 – ${h.end}:00`;
  }
  buffList(eff).forEach(b=>{ warning += `\n✦ Buff: ${b.attr.toUpperCase()} +${b.amount} (${b.note})`; });
  debuffList(eff).forEach(d=>{ warning += `\n⚠ Debuff: ${d.attr.toUpperCase()} ${d.amount} (${d.note})`; });
  openModal("CONFIRM REWARD PURCHASE", `
    <div class="confirm-box">
      <p><strong>${escapeHtml(eff.name)}</strong></p>
      <p class="muted">${escapeHtml(eff.description)}</p>
      <p><strong>Cost:</strong> ${fmt(eff.cost)} RP</p>
      <p class="muted">Remaining after purchase: <strong>${fmt(state.points - eff.cost)} RP</strong></p>
      ${warning ? `<pre style="white-space:pre-wrap;font-family:var(--font);color:var(--gold);font-size:13px;border-left:2px solid var(--gold);padding-left:10px;margin-top:10px">${escapeHtml(warning.trim())}</pre>` : ''}
    </div>
    <div class="modal-actions">
      <button type="button" class="btn btn-outline" data-cancel>CANCEL</button>
      <button type="button" class="btn btn-primary" id="confirmPurchaseBtn">CONFIRM PURCHASE</button>
    </div>
  `, ()=>false);
  setTimeout(()=>{
    const btn = document.getElementById("confirmPurchaseBtn");
    if(btn) btn.onclick = ()=>{ closeModal(); executePurchase(eff); };
  }, 0);
}

function executePurchase(reward){
  const eff = rewardEffective(reward.id) || reward;
  if(!isRewardAvailable(eff)){ toast("UNAVAILABLE", "This reward is no longer available."); return; }
  if(state.points < eff.cost){ toast("TRANSACTION DENIED","Insufficient Reward Points."); return; }
  const cfg = eff;
  state.points -= eff.cost;
  recordRewardUsage(eff.id);
  if(buffList(eff).length) applyRewardBuff(eff);
  applyRewardDebuff(eff);
  const purchase = { id: uid(), name: eff.name, price: eff.cost, date: today(), timestamp: new Date().toISOString(), cooldownHours: cfg && cfg.cooldownHours ? cfg.cooldownHours : null, timeRestricted: !!eff.timeRestricted, source: "shop" };
  state.purchases.push(purchase);
  state.totalPurchases = (num(state.totalPurchases)||0) + 1;
  log("Reward purchased", `${eff.name} · -${eff.cost} RP`, "◇", `-${eff.cost} RP`, "shop");
  if(typeof checkAchievements === "function") checkAchievements();
  save();
  playCashSound();
  playRewardSound();
  if(typeof showSoloNotification === "function") showSoloNotification(eff, eff.cost, "purchase");
  toast("REWARD CLAIMED", `${eff.name} · ${eff.cost} RP spent.`);
  render();
}

function renderInventory(){
  const container = $("inventoryGrid");
  if(!container) return;
  const ids = Object.keys(VANISHING_REWARDS).filter(id => inventoryCount(id) > 0);
  if(!ids.length){
    container.innerHTML = '<div class="empty-state">Inventory is empty. Unused uses of daily-reset rewards will be banked here automatically at each daily reset.</div>';
    return;
  }
  container.innerHTML = ids.map(id=>{
    const reward = rewardEffective(id);
    const banked = inventoryCount(id);
    const days = inventoryDaysBanked(id);
    const ageNote = days === null ? "" : (days === 0 ? "banked today" : `banked ${days} day${days===1?"":"s"} ago`);
    const canAfford = state.points >= reward.cost;
    const effects = [];
    buffList(reward).forEach(b=>effects.push(`✦ ${b.attr.toUpperCase()} +${b.amount} (${b.note})`));
    debuffList(reward).forEach(d=>effects.push(`⚠ ${d.attr.toUpperCase()} ${d.amount} (${d.note})`));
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