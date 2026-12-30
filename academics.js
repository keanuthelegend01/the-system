/* academics.js — academic records, course eligibility, subject modals */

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