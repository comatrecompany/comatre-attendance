import {
  db, auth, COL, $, esc, fmtDate, fmtTime, startOfDay, endOfDay, toDate, normNum,
  toast, showMsg, STATUS, REQ_TYPES, state, doc, getDoc, getDocs, setDoc, addDoc,
  updateDoc, deleteDoc, collection, query, where, orderBy, limit, Timestamp, writeBatch,
  signInWithEmailAndPassword, signOut, loadBranches, loadEmployees, loadShifts,
  loadSettings, loadPunchesBetween, loadRequests, getIP
} from "./core.js";

let editingCode = null;
const newActCode = () => Array.from({length:6},()=>"ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random()*32)]).join("");

/* ============ الدخول ============ */
export async function isAdminUser(user) {
  if (!user) return false;
  if (user.email === "m.elabd@comatre.com") return true;
  try {
    const s = await getDoc(doc(db, "users", user.uid));
    return s.exists() && s.data().role === "admin";
  } catch { return false; }
}

export async function managerLogin() {
  const email = $("mgr-email").value.trim();
  const pass = $("mgr-pass").value;
  if (!email || !pass) { showMsg("mgr-login-msg", "اكتب الإيميل وكلمة المرور", "warn"); return; }
  const btn = $("mgr-login-btn");
  btn.disabled = true; btn.textContent = "بيتم التحقق…";
  try {
    const cred = await signInWithEmailAndPassword(auth, email, pass);
    const ok = await isAdminUser(cred.user);
    if (!ok) {
      await signOut(auth);
      showMsg("mgr-login-msg", "الحساب ده مش مدير في نظام كوماتري", "error");
      return;
    }
    state.adminUser = cred.user;
    showMsg("mgr-login-msg", "");
    await showManagerHome();
  } catch (e) {
    const code = (e && e.code) || "";
    const msg = code.includes("invalid-credential") || code.includes("wrong-password") || code.includes("user-not-found")
      ? "الإيميل أو كلمة المرور غلط" : "مشكلة في الدخول: " + (e.message || e);
    showMsg("mgr-login-msg", msg, "error");
  } finally {
    btn.disabled = false; btn.textContent = "دخول";
  }
}

export async function showManagerHome() {
  $("mgr-login").hidden = true;
  $("mgr-home").hidden = false;
  $("mgr-who").textContent = state.adminUser ? state.adminUser.email : "—";
  await refreshAll();
  switchTab("today");
}

export async function refreshAll() {
  const [br, em, sh, st] = await Promise.all([loadBranches(), loadEmployees(), loadShifts(), loadSettings()]);
  state.branches = br; state.employees = em; state.shifts = sh; state.settings = st;
  fillBranchSelects();
  fillShiftSelect();
  renderBranches(); renderEmployees(); renderShifts();
  const stEl = $("st-company"); if (stEl) stEl.value = st.company || "كوماتري";
  const grEl = $("st-grace"); if (grEl) grEl.value = st.grace ?? 15;
  const autoCfg = st.auto || {};
  const fEl = $("st-fence"); if (fEl) fEl.value = autoCfg.exitGraceMin ?? 30;
  const pEl = $("st-prompt"); if (pEl) pEl.value = autoCfg.hoursPromptMin ?? 10;
  const abEl = $("st-absence"); if (abEl) abEl.value = st.absenceFactor ?? 2;
  const dyEl = $("st-days"); if (dyEl) dyEl.value = (st.workDays || [0, 1, 2, 3, 4]).join(",");
}

export function switchTab(tab) {
  document.querySelectorAll("#mgr-tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  ["today", "requests", "employees", "shifts", "branches", "report", "close", "settings"].forEach((t) => {
    const p = $("pane-" + t); if (p) p.hidden = t !== tab;
  });
  if (tab === "today") refreshToday();
  if (tab === "requests") refreshRequests();
  if (tab === "employees") renderEmployees();
  if (tab === "shifts") renderShifts();
  if (tab === "branches") renderBranches();
}

/* ============ النهارده ============ */
let todayFilter = "all";
export async function refreshToday(notify = false) {
  try {
    state.todayPunches = await loadPunchesBetween(startOfDay(), endOfDay());
    renderToday();
    if (notify) toast("اتحدث");
  } catch (e) { toast("مشكلة في التحميل"); }
}

export function setTodayFilter(f) { todayFilter = f; renderToday(); }

function punchItemHTML(p) {
  const d = toDate(p.ts) || new Date();
  const st = STATUS[p.status] || STATUS.unchecked;
  const mapLink = p.lat != null ? `<a class="map" href="https://maps.google.com/?q=${p.lat},${p.lng}" target="_blank" rel="noopener">الخريطة</a>` : "";
  return `<div class="item">
    <div class="item-head"><strong>${esc(p.employeeName)} <span class="muted small">(${esc(p.employeeCode)})</span></strong>
      <span class="chip ${p.type === "in" ? "in" : "out"}">${p.type === "in" ? "حضور" : "انصراف"}</span></div>
    <div class="item-meta">${fmtTime(d)} · ${esc(p.branchName || "بدون فرع")}${autoTag(p)}</div>
    <div class="item-foot"><span class="badge ${st.cls}">${esc(st.label)}</span>
      ${p.distance != null ? `<span>${p.distance} متر</span>` : ""}
      ${p.networkMatch ? `<span>شبكة الشركة</span>` : ""}
      <span>${esc(p.conn || "غير معروف")}</span>${mapLink}</div>
  </div>`;
}

function autoTag(p) {
  if (p.method === "manual") return " · يدوي";
  if (p.method !== "auto") return "";
  if (p.reason === "hours_done") return " · <b>تلقائي (اكتمال ساعات)</b>";
  if (p.reason === "geo_exit") return " · <b>تلقائي (خروج من النطاق)</b>";
  return " · <b>تلقائي</b>";
}

function renderToday() {
  const all = state.todayPunches;
  const count = (s) => all.filter((p) => p.status === s).length;
  $("today-stats").innerHTML = `
    <div class="stat"><b>${all.length}</b><span>بصمات النهارده</span></div>
    <div class="stat"><b>${count("accepted")}</b><span>مقبولة</span></div>
    <div class="stat bad"><b>${count("outside")}</b><span>خارج النطاق</span></div>
    <div class="stat warn"><b>${count("nolocation") + count("unchecked")}</b><span>للمراجعة</span></div>`;
  const list = all.filter((p) => {
    if (todayFilter === "all") return true;
    if (todayFilter === "review") return p.status === "nolocation" || p.status === "unchecked";
    return p.status === todayFilter;
  });
  $("today-list").innerHTML = list.length ? list.map(punchItemHTML).join("") : `<div class="empty">مفيش بصمات بالفلتر ده</div>`;
}

/* ============ الطلبات ============ */
let reqFilter = "pending";
export function setReqFilter(f) { reqFilter = f; refreshRequests(); }

export async function refreshRequests() {
  try {
    state.requests = await loadRequests();
    renderRequests();
  } catch (e) { toast("مشكلة في تحميل الطلبات"); }
}

function reqLine(r) {
  const t = REQ_TYPES[r.type] || { label: r.type };
  let detail = "";
  if (r.type === "permission") detail = `${r.date} · من ${r.fromTime} إلى ${r.toTime} · ${r.hours} ساعة`;
  else if (r.type === "leave") detail = `${r.date} → ${r.dateTo} · ${r.days} يوم · ${{ annual: "سنوية", sick: "مرضية", official: "رسمية", unpaid: "بدون راتب" }[r.leaveType] || r.leaveType}`;
  else detail = `تغطية ${r.date} · ${r.shiftName || ""} · ${r.hours || ""} ساعة`;
  const badge = `<span class="badge ${r.status}">${r.status === "pending" ? "معلّق" : r.status === "approved" ? "مقبول" : "مرفوض"}</span>`;
  const actions = r.status === "pending"
    ? `<div class="item-actions"><button class="btn small primary" data-approve="${r.id}">موافقة</button><button class="btn small danger" data-reject="${r.id}">رفض</button></div>` : "";
  return `<div class="item">
    <div class="item-head"><strong>${esc(r.employeeName)} <span class="muted small">(${esc(r.employeeCode)})</span></strong>${badge}</div>
    <div class="item-meta">${esc(t.label)} — ${esc(detail)}</div>
    ${r.note ? `<div class="item-meta">ملاحظة: ${esc(r.note)}</div>` : ""}
    <div class="item-foot">${actions}</div>
  </div>`;
}

function renderRequests() {
  const list = state.requests.filter((r) => reqFilter === "all" ? true : r.status === reqFilter);
  $("req-list").innerHTML = list.length ? list.map(reqLine).join("") : `<div class="empty">مفيش طلبات في القسم ده</div>`;
  document.querySelectorAll("[data-approve]").forEach((b) => b.addEventListener("click", () => decideRequest(b.dataset.approve, "approved")));
  document.querySelectorAll("[data-reject]").forEach((b) => b.addEventListener("click", () => decideRequest(b.dataset.reject, "rejected")));
}

export async function decideRequest(id, decision) {
  try {
    const r = state.requests.find((x) => x.id === id);
    await updateDoc(doc(db, COL.rq, id), {
      status: decision, decidedAt: Timestamp.fromDate(new Date()),
      decidedBy: state.adminUser ? state.adminUser.email : ""
    });
    // إجازة سنوية مقبولة: تنقص من الرصيد
    if (decision === "approved" && r && r.type === "leave" && r.leaveType === "annual") {
      const empRef = doc(db, COL.emp, r.employeeCode);
      const snap = await getDoc(empRef);
      if (snap.exists()) {
        const bal = Number(snap.data().leaveBalance) || 0;
        await updateDoc(empRef, { leaveBalance: Math.max(0, bal - (Number(r.days) || 0)) });
      }
    }
    toast(decision === "approved" ? "تمت الموافقة" : "تم الرفض");
    await refreshAll();
    await refreshRequests();
  } catch (e) { toast("مشكلة: " + (e.message || e)); }
}

/* ============ الموظفين ============ */
function fillBranchSelects() {
  const opts = state.branches.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join("");
  const sel = $("e-branch"); if (sel) sel.innerHTML = opts || `<option value="">— أضف فرع الأول —</option>`;
  const cb = $("c-branch"); if (cb) cb.innerHTML = `<option value="">كل الفروع</option>` + opts;
}

function fillShiftSelect() {
  const sel = $("e-shift"); if (!sel) return;
  sel.innerHTML = state.shifts.map((s) => `<option value="${esc(s.id)}">${esc(s.name)} ${esc(s.start)} - ${esc(s.end)}</option>`).join("") || `<option value="">— أضف شيفت —</option>`;
}

export function renderEmployees() {
  const list = state.employees;
  $("emp-list").innerHTML = list.length ? list.map((e) => {
    const br = state.branches.find((b) => b.id === e.branchId);
    const sh = state.shifts.find((s) => s.id === e.shiftId);
    return `<div class="item">
      <div class="item-head"><strong>${esc(e.name)}</strong><span class="chip in">كود ${esc(e.code)}</span></div>
      <div class="item-meta">${esc(br ? br.name : "بدون فرع")}${e.job ? " · " + esc(e.job) : ""}${sh ? " · " + esc(sh.name) : ""} · رصيد إجازات ${esc(e.leaveBalance ?? 0)} يوم</div>
      <div class="item-meta">${e.authUid ? "الحساب مُفعّل ✓" : "لسه ما فعّلش حسابه"}${e.deviceUid ? " · مربوط بتطبيق الموبايل ✓" : ""} · كود التفعيل: <b dir="ltr">${esc(e.activationCode || "—")}</b></div>
      <div class="item-meta">انصراف الخروج من النطاق: ${e.outOfFenceAutoCheckout === false ? "مقفول" : "شغال"}</div>
      ${e.lastReset ? `<div class="item-meta">آخر إعادة تعيين: ${esc(e.lastReset.by || "")} — ${esc(e.lastReset.atText || "")}</div>` : ""}
      <div class="item-foot"><div class="item-actions">
        <button class="btn small ghost" data-edit-emp="${esc(e.code)}">تعديل</button>
        <button class="btn small ghost" data-reset-emp="${esc(e.code)}">إعادة تعيين الرقم السري</button>
        ${e.deviceUid ? `<button class="btn small ghost" data-unbind-emp="${esc(e.code)}">فك ربط الموبايل</button>` : ""}
        <button class="btn small danger" data-del-emp="${esc(e.code)}">حذف</button>
      </div></div>
    </div>`;
  }).join("") : `<div class="empty">مفيش موظفين لسه</div>`;

  document.querySelectorAll("[data-del-emp]").forEach((b) => b.addEventListener("click", async () => {
    if (!confirm("تحذف الموظف؟ البصمات القديمة بتفضل في السجل.")) return;
    await deleteDoc(doc(db, COL.emp, b.dataset.delEmp));
    await refreshAll(); toast("اتحذف");
  }));
  document.querySelectorAll("[data-edit-emp]").forEach((b) => b.addEventListener("click", () => startEditEmployee(b.dataset.editEmp)));
  document.querySelectorAll("[data-unbind-emp]").forEach((b) => b.addEventListener("click", async () => {
    if (!confirm("تفك ربط الموبايل بالموظف ده؟ هيقدر يدخل بكوده من موبايل تاني.")) return;
    await updateDoc(doc(db, COL.emp, b.dataset.unbindEmp), { deviceUid: "" });
    await refreshAll(); toast("اتفكّ الربط");
  }));
  document.querySelectorAll("[data-reset-emp]").forEach((b) => b.addEventListener("click", () => resetEmployeePin(b.dataset.resetEmp)));
}

export async function resetEmployeePin(code) {
  const e = state.employees.find((x) => x.id === code);
  if (!e) return;
  if (!confirm(`إعادة تعيين الرقم السري للموظف ${e.name}؟\n\nهيتقفل حسابه القديم، وهيدخل بكود تفعيل جديد ورقم سري من اختياره.`)) return;
  try {
    const act = newActCode();
    const now = new Date();
    const by = state.adminUser ? state.adminUser.email : "";
    await updateDoc(doc(db, COL.emp, code), {
      authUid: "",
      activationCode: act,
      lastReset: { by, at: Timestamp.fromDate(now), atText: fmtDate(now) + " " + fmtTime(now) }
    });
    try {
      await addDoc(collection(db, "att_audit"), {
        type: "pin_reset", employeeCode: code, employeeName: e.name || "",
        by, at: Timestamp.fromDate(now), atText: fmtDate(now) + " " + fmtTime(now)
      });
    } catch (err) { console.error(err); }
    toast("تمت إعادة التعيين");
    showMsg("e-msg", `تمت إعادة تعيين الرقم السري لـ ${e.name}. كود التفعيل الجديد: ${act} — الحساب القديم مبقاش شغال.`, "ok");
    await refreshAll();
  } catch (err) {
    showMsg("e-msg", "مشكلة في إعادة التعيين: " + (err.message || err), "error");
  }
}

function startEditEmployee(code) {
  const e = state.employees.find((x) => x.id === code); if (!e) return;
  editingCode = code;
  $("e-code").value = e.code; $("e-code").disabled = true;
  $("e-name").value = e.name || ""; $("e-job").value = e.job || "";
  $("e-branch").value = e.branchId || ""; $("e-shift").value = e.shiftId || "";
  $("e-leave").value = e.leaveBalance ?? 21; $("e-month").value = e.monthlyHours ?? 176;
  $("e-phone").value = e.phone || "";
  const fence = $("e-fence"); if (fence) fence.checked = e.outOfFenceAutoCheckout !== false;
  $("e-add").textContent = "حفظ التعديل";
  showMsg("e-msg", "بتعدّل الموظف " + e.name, "warn");
}

export async function addOrUpdateEmployee() {
  const code = normNum($("e-code").value);
  const name = $("e-name").value.trim();
  if (!code || !name) { showMsg("e-msg", "اكتب الكود والاسم", "warn"); return; }
  const sh = state.shifts.find((s) => s.id === $("e-shift").value);
  const data = {
    code, name,
    job: $("e-job").value.trim(),
    branchId: $("e-branch").value || null,
    shiftId: $("e-shift").value || null,
    shiftStart: sh ? sh.start : "",
    shiftEnd: sh ? sh.end : "",
    dailyHours: sh ? Number(sh.hours) || 8 : 8,
    monthlyHours: Number($("e-month").value) || 176,
    leaveBalance: Number($("e-leave").value) || 0,
    phone: $("e-phone").value.trim(),
    outOfFenceAutoCheckout: $("e-fence") ? !!$("e-fence").checked : true,
    active: true,
    updatedAt: Timestamp.fromDate(new Date())
  };
  try {
    if (editingCode) {
      await updateDoc(doc(db, COL.emp, editingCode), data);
      showMsg("e-msg", "اتحفظ التعديل", "ok");
    } else {
      const ex = await getDoc(doc(db, COL.emp, code));
      if (ex.exists()) { showMsg("e-msg", "الكود ده مستخدم بالفعل", "warn"); return; }
      const act = newActCode();
      await setDoc(doc(db, COL.emp, code), { ...data, activationCode: act, authUid: "", createdAt: Timestamp.fromDate(new Date()) });
      showMsg("e-msg", `الموظف اتضاف — كود التفعيل بتاعه: ${act}`, "ok");
    }
    resetEmployeeForm();
    await refreshAll();
  } catch (e) { showMsg("e-msg", "مشكلة: " + (e.message || e), "error"); }
}

function resetEmployeeForm() {
  editingCode = null;
  $("e-code").value = ""; $("e-code").disabled = false;
  $("e-name").value = ""; $("e-job").value = ""; $("e-phone").value = "";
  const fenceReset = $("e-fence"); if (fenceReset) fenceReset.checked = true;
  $("e-leave").value = 21; $("e-month").value = 176;
  $("e-add").textContent = "إضافة الموظف";
}

/* ============ الشيفتات ============ */
export function renderShifts() {
  const types = { morning: "صباحي", evening: "مسائي", full: "دوام كلي", part: "دوام جزئي", remote: "عمل عن بعد" };
  $("shift-list").innerHTML = state.shifts.length ? state.shifts.map((s) => `
    <div class="item">
      <div class="item-head"><strong>${esc(s.name)}</strong><span class="chip in">${esc(types[s.type] || s.type)}</span></div>
      <div class="item-meta">${esc(s.start)} - ${esc(s.end)} · ${esc(s.hours)} ساعة</div>
      <div class="item-foot"><div class="item-actions"><button class="btn small danger" data-del-shift="${esc(s.id)}">حذف</button></div></div>
    </div>`).join("") : `<div class="empty">مفيش شيفتات لسه</div>`;
  document.querySelectorAll("[data-del-shift]").forEach((b) => b.addEventListener("click", async () => {
    if (!confirm("تحذف الشيفت؟")) return;
    await deleteDoc(doc(db, COL.sh, b.dataset.delShift));
    await refreshAll(); toast("اتحذف");
  }));
}

function hoursOf(start, end) {
  const [h1, m1] = String(start).split(":").map(Number);
  const [h2, m2] = String(end).split(":").map(Number);
  let mins = (h2 * 60 + m2) - (h1 * 60 + m1);
  if (mins <= 0) mins += 24 * 60;
  return Math.round((mins / 60) * 100) / 100;
}

export async function addShift() {
  const name = $("s-name").value.trim();
  if (!name) { showMsg("s-msg", "اكتب اسم الشيفت", "warn"); return; }
  const start = $("s-start").value, end = $("s-end").value;
  try {
    await addDoc(collection(db, COL.sh), {
      name, type: $("s-type").value, start, end, hours: hoursOf(start, end),
      createdAt: Timestamp.fromDate(new Date())
    });
    $("s-name").value = "";
    showMsg("s-msg", "الشيفت اتضاف", "ok");
    await refreshAll();
  } catch (e) { showMsg("s-msg", "مشكلة: " + (e.message || e), "error"); }
}

/* ============ الفروع ============ */
export function renderBranches() {
  $("branch-list").innerHTML = state.branches.length ? state.branches.map((b) => {
    const hasCoords = typeof b.lat === "number" && typeof b.lng === "number";
    const count = state.employees.filter((e) => e.branchId === b.id).length;
    const mapLink = hasCoords ? `<a class="map" href="https://maps.google.com/?q=${b.lat},${b.lng}" target="_blank" rel="noopener">الخريطة</a>` : `<span>من غير إحداثيات</span>`;
    return `<div class="item">
      <div class="item-head"><strong>${esc(b.name)}</strong><span class="chip in">${Number(b.radius) || 200} متر</span></div>
      <div class="item-meta">${hasCoords ? `${b.lat.toFixed(5)}, ${b.lng.toFixed(5)}` : "—"} · ${count} موظف · شبكة: ${b.networkIp ? esc(b.networkIp) : "مش مسجلة"}</div>
      <div class="item-foot">${mapLink}
        <div class="item-actions">
          <button class="btn small ghost" data-net-branch="${esc(b.id)}">تسجيل شبكة الشركة</button>
          <button class="btn small danger" data-del-branch="${esc(b.id)}">حذف</button>
        </div>
      </div>
    </div>`;
  }).join("") : `<div class="empty">مفيش فروع لسه</div>`;

  document.querySelectorAll("[data-del-branch]").forEach((btn) => btn.addEventListener("click", async () => {
    if (!confirm("تحذف الفرع؟")) return;
    await deleteDoc(doc(db, COL.br, btn.dataset.delBranch));
    await refreshAll(); toast("اتحذف");
  }));
  document.querySelectorAll("[data-net-branch]").forEach((btn) => btn.addEventListener("click", async () => {
    const ip = await getIP();
    if (!ip) { showMsg("b-msg", "مقدرناش نقرأ IP الشبكة", "warn"); return; }
    await updateDoc(doc(db, COL.br, btn.dataset.netBranch), { networkIp: ip });
    showMsg("b-msg", "تم تسجيل شبكة الفرع: " + ip, "ok");
    await refreshAll();
  }));
}

export async function locateBranch() {
  const btn = $("b-locate");
  btn.disabled = true; btn.textContent = "بيتم تحديد موقعك…";
  const pos = await new Promise((res) => {
    if (!navigator.geolocation) return res({ error: "الجهاز مش بيدعم تحديد الموقع" });
    navigator.geolocation.getCurrentPosition(
      (p) => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) }),
      (e) => res({ error: (e && e.message) || "تعذر تحديد الموقع" }), { enableHighAccuracy: true, timeout: 15000 });
  });
  btn.disabled = false; btn.textContent = "استخدم موقعي الحالي كموقع الفرع";
  if (pos.lat == null) { showMsg("b-msg", "مقدرناش نحدد موقعك: " + (pos.error || ""), "warn"); return; }
  $("b-lat").value = pos.lat.toFixed(6); $("b-lng").value = pos.lng.toFixed(6);
  showMsg("b-msg", `تم تحديد الموقع (±${pos.acc || "?"} متر)`, "ok");
}

export async function addBranch() {
  const name = $("b-name").value.trim();
  const lat = parseFloat(normNum($("b-lat").value));
  const lng = parseFloat(normNum($("b-lng").value));
  const radius = Number(normNum($("b-radius").value)) || 200;
  if (!name) { showMsg("b-msg", "اكتب اسم الفرع", "warn"); return; }
  if (Number.isNaN(lat) || Number.isNaN(lng)) { showMsg("b-msg", "اكتب إحداثيات صحيحة أو استخدم موقعك الحالي", "warn"); return; }
  try {
    await addDoc(collection(db, COL.br), { name, lat, lng, radius, networkIp: null, createdAt: Timestamp.fromDate(new Date()) });
    $("b-name").value = ""; $("b-lat").value = ""; $("b-lng").value = "";
    showMsg("b-msg", "الفرع اتضاف", "ok");
    await refreshAll();
  } catch (e) { showMsg("b-msg", "مشكلة: " + (e.message || e), "error"); }
}

/* ============ الإعدادات ============ */
export async function saveSettings() {
  try {
    await setDoc(doc(db, COL.st, "main"), {
      company: $("st-company").value.trim() || "كوماتري",
      grace: Number($("st-grace").value) || 15,
      absenceFactor: Number($("st-absence").value) || 2,
      workDays: $("st-days").value.split(",").map(Number),
      updatedAt: Timestamp.fromDate(new Date())
    }, { merge: true });
    await setDoc(doc(db, COL.st, "auto"), {
      exitGraceMin: Number($("st-fence") ? $("st-fence").value : 30) || 30,
      hoursPromptMin: Number($("st-prompt") ? $("st-prompt").value : 10) || 10,
      updatedAt: Timestamp.fromDate(new Date())
    }, { merge: true });
    showMsg("st-msg", "اتحفظت الإعدادات", "ok");
    state.settings = await loadSettings();
  } catch (e) { showMsg("st-msg", "مشكلة: " + (e.message || e), "error"); }
}

export async function clearAllData() {
  if (!confirm("هتمسح كل بيانات الحضور (فروع، شيفتات، موظفين، بصمات، طلبات) نهائيًا. متأكد؟")) return;
  const btn = $("st-clear"); btn.disabled = true; btn.textContent = "بيتم المسح…";
  try {
    for (const name of [COL.pu, COL.rq, COL.dy, COL.emp, COL.sh, COL.br]) {
      const s = await getDocs(collection(db, name));
      let batch = writeBatch(db); let n = 0;
      for (const d of s.docs) {
        batch.delete(doc(db, name, d.id)); n++;
        if (n % 400 === 0) { await batch.commit(); batch = writeBatch(db); }
      }
      await batch.commit();
    }
    showMsg("st-data-msg", "اتمسح كله", "ok");
    await refreshAll();
  } catch (e) { showMsg("st-data-msg", "مشكلة: " + (e.message || e), "error"); }
  finally { btn.disabled = false; btn.textContent = "مسح كل بيانات الحضور"; }
}

export async function managerLogout() {
  await signOut(auth);
  state.adminUser = null;
  $("mgr-home").hidden = true;
  $("mgr-login").hidden = false;
  $("mgr-pass").value = "";
}
