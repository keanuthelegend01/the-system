/* boot.js — event delegation, confirm modals, quest creation modal, listeners, boot */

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
  if(state.water.ml <= 3000){ gainAttribute("vitality", 0.1, "Hydration"); }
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
safeAddListener("settingsBtn", "click", ()=>openModal("SYSTEM SETTINGS", `
  <p class="muted">This file contains every bit of saved data: quests, XP, RP, meals, workouts, hygiene, attributes, inventory, everything.</p>
  <p class="muted" style="font-size:12px">Restoring overwrites your current save. Export first if you're unsure.</p>
  <div class="modal-actions">
    <button type="button" class="btn btn-outline" data-cancel>CLOSE</button>
    <button type="button" class="btn btn-primary" id="resetSystemBtn">RESET SYSTEM</button>
  </div>`, ()=>true));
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

resetDefaultQuestsIfNeeded();
dailyMaintenance();
if(state.water.date !== today()) state.water = {date:today(), ml:0};
syncWaterQuests();
if(state.started && state.activity.length === 0) log("System restored","Player interface loaded","✧");
render();

setInterval(()=>{
  if(!state.started) return;
  if(typeof renderShop === "function") renderShop();
}, 30000);

window.addEventListener("beforeunload", clearAllCountdowns);