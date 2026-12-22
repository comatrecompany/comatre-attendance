import {
  dbEmp, authEmp, COL, $, esc, pad, fmtDate, fmtTime, startOfDay, toDate, normNum, haversine,
  connLabel, getPosition, getIP, toast, showMsg, STATUS, state,
  doc, getDoc, getDocs, setDoc, updateDoc, addDoc, collection, query, where, limit, Timestamp,
  signInAnonymously, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut
} from "./core.js";

/* ============ دخول الموظف ============ */
const EMP_DOMAIN = "staff.comatre.app";
const empEmail = (code, act) => `emp-${code}-${act}@${EMP_DOMAIN}`;

export async function employeeLogin() {
  const code = normNum($("emp-code").value);
  const pin = ($("emp-pin").value || "").trim();
  const act = ($("emp-act").value || "").trim().toUpperCase();
  if (!code) { showMsg("emp-login-msg", "اكتب كود الموظف الأول"); return; }
  if (pin.length < 6) { showMsg("emp-login-msg", "الرقم السري 6 أرقام على الأقل"); return; }
  if (act.length < 4) { showMsg("emp-login-msg", "اكتب كود التفعيل اللي مسؤول الفرع أداه لك"); return; }
  const btn = $("emp-login-btn");
  btn.disabled = true; btn.textContent = "بيتم التحقق…";
  const email = empEmail(code, act);
  try {
    let user = null;
    let fresh = false;
    try {
      const cred = await signInWithEmailAndPassword(authEmp, email, pin);
      user = cred.user;
    } catch (e) {
      const code2 = e.code || "";
      if (code2 === "auth/user-not-found" || code2 === "auth/invalid-credential" || code2 === "auth/invalid-login-credentials") {
        try {
          const cred = await createUserWithEmailAndPassword(authEmp, email, pin);
          user = cred.user; fresh = true;
          await updateDoc(doc(dbEmp, COL.emp, code), { authUid: user.uid, claimEmail: email });
        } catch (e2) {
          await safeSignOut();
          if (e2.code === "auth/email-already-in-use") {
            showMsg("emp-login-msg", "الرقم السري غلط. لو مسؤول الفرع عمل لك إعادة تعيين، اطلب كود التفعيل الجديد.");
          } else if (String(e2.code || "").includes("permission-denied") || String(e2.message || "").includes("permission")) {
            showMsg("emp-login-msg", "كود التفعيل غلط أو الكود ده مربوط بحساب تاني. راجع مسؤول الفرع.");
          } else {
            showMsg("emp-login-msg", "مقدرناش نفعّل الحساب: " + (e2.message || e2));
          }
          return;
        }
      } else if (code2 === "auth/wrong-password") {
        showMsg("emp-login-msg", "الرقم السري غلط");
        return;
      } else {
        showMsg("emp-login-msg", "مشكلة في الدخول: " + (e.message || e));
        return;
      }
    }
    let snap;
    try {
      snap = await getDoc(doc(dbEmp, COL.emp, code));
    } catch (e) {
      await safeSignOut();
      showMsg("emp-login-msg", "مفيش صلاحية للسجل ده. لو المدير عمل إعادة تعيين، اطلب كود التفعيل الجديد.");
      return;
    }
    if (!snap.exists()) { await safeSignOut(); showMsg("emp-login-msg", "الكود مش موجود. راجع مسؤول الفرع."); return; }
    const emp = { id: snap.id, ...snap.data() };
    if (emp.authUid && emp.authUid !== user.uid) { await safeSignOut(); showMsg("emp-login-msg", "الكود ده مربوط بحساب تاني."); return; }
    if (emp.active === false) { await safeSignOut(); showMsg("emp-login-msg", "الكود ده موقوف. راجع مسؤول الفرع."); return; }
    try { localStorage.setItem("ct_act_" + code, act); } catch {}
    if (!state.branches.length) state.branches = await loadBranchesSafe();
    if (!state.shifts.length) state.shifts = await loadShiftsSafe();
    state.emp = emp;
    sessionStorage.setItem("ct_emp", code);
    showMsg("emp-login-msg", "");
    await showEmployeeHome();
  } catch (e) {
    showMsg("emp-login-msg", "مشكلة في الاتصال: " + (e.message || e));
  } finally {
    btn.disabled = false; btn.textContent = "دخول";
  }
}

async function safeSignOut() { try { await signOut(authEmp); } catch {} }

export async function ensureAnon() {
  if (!authEmp.currentUser) { try { await signInAnonymously(authEmp); } catch (e) { console.error(e); } }
}

async function loadBranchesSafe() {
  try { const s = await getDocs(collection(dbEmp, COL.br)); return s.docs.map((d) => ({ id: d.id, ...d.data() })); }
  catch { return []; }
}
async function loadShiftsSafe() {
  try { const s = await getDocs(collection(dbEmp, COL.sh)); return s.docs.map((d) => ({ id: d.id, ...d.data() })); }
  catch { return []; }
}

export async function showEmployeeHome() {
  $("emp-login").hidden = true;
  $("emp-home").hidden = false;
  const emp = state.emp;
  const br = state.branches.find((b) => b.id === emp.branchId);
  const sh = state.shifts.find((s) => s.id === emp.shiftId);
  $("emp-name").textContent = emp.name || "—";
  $("emp-initial").textContent = (emp.name || "؟").trim().charAt(0);
  const bits = [br ? br.name : "بدون فرع"];
  if (emp.job) bits.push(emp.job);
  if (sh) bits.push(`${sh.name} ${sh.start} - ${sh.end}`);
  else if (emp.shiftStart) bits.push(`شيفت ${emp.shiftStart} - ${emp.shiftEnd || ""}`);
  $("emp-meta").textContent = bits.join(" · ");
  $("req-form").hidden = true;
  await refreshEmployeeToday();
  await autoCheckIn("open");
  startAutoWatch();
}

export async function refreshEmployeeToday() {
  const emp = state.emp;
  if (!emp) return;
  const box = $("emp-today");
  try {
    const dayId = `${emp.id}_${fmtDate(new Date())}`;
    const snap = await getDoc(doc(dbEmp, COL.dy, dayId));
    const list = snap.exists() ? (snap.data().punches || []) : [];
    if (!list.length) {
      box.className = "today-list muted";
      box.textContent = "لسه مفيش بصمات النهارده";
    } else {
      box.className = "today-list";
      box.innerHTML = list.slice().reverse().map((p) => {
        const st = STATUS[p.status] || STATUS.unchecked;
        return `<div class="today-row"><span class="t">${p.type === "in" ? "حضور" : "انصراف"} · ${esc(p.time)}</span><span class="s muted">${esc(st.label)}</span></div>`;
      }).join("");
    }
    const lastIn = list.filter((p) => p.type === "in").slice(-1)[0];
    const lastOut = list.filter((p) => p.type === "out").slice(-1)[0];
    $("in-hint").textContent = lastIn ? `آخر حضور: ${lastIn.time}` : "لسه مسجلتش";
    $("out-hint").textContent = lastOut ? `آخر انصراف: ${lastOut.time}` : "لسه مسجلتش";
  } catch (e) {
    console.error(e);
    box.className = "today-list muted";
    box.textContent = "مقدرناش نحمّل بصمات النهارده";
  }
}

/* ============ البصمة ============ */
export async function doPunch(type) {
  if (!state.emp) return;
  const btn = type === "in" ? $("btn-in") : $("btn-out");
  const titleEl = btn.querySelector(".punch-title");
  const original = titleEl.textContent;
  btn.disabled = true;
  titleEl.textContent = "بيتم تحديد موقعك…";
  $("punch-result").hidden = true;
  try {
    if (!state.branches.length) state.branches = await loadBranchesSafe();
    const pos = await getPosition();
    const ip = await getIP();
    const now = new Date();

    let status = "unchecked", nearest = null, dist = null, netMatch = false;
    const withCoords = state.branches.filter((b) => typeof b.lat === "number" && typeof b.lng === "number");
    if (pos.lat != null && withCoords.length) {
      const measured = withCoords.map((b) => ({ b, d: haversine(pos.lat, pos.lng, b.lat, b.lng) })).sort((x, y) => x.d - y.d);
      nearest = measured[0].b; dist = measured[0].d;
      const radius = Number(nearest.radius) || 200;
      status = dist <= radius ? "accepted" : "outside";
    }
    // شبكة الشركة: لو الـ IP مسجل لفرع، البصمة مقبولة حتى لو الموقع مش متاح
    if (ip) {
      const ipBranch = state.branches.find((b) => b.networkIp && String(b.networkIp) === String(ip));
      if (ipBranch) {
        netMatch = true;
        if (status !== "accepted") { status = "accepted"; nearest = nearest || ipBranch; }
      }
    }
    if (pos.lat == null && !netMatch) status = "nolocation";
    if (pos.lat != null && !withCoords.length && !netMatch) status = "unchecked";

    const rec = {
      employeeCode: state.emp.id,
      employeeName: state.emp.name || "",
      branchId: nearest ? nearest.id : (state.emp.branchId || null),
      branchName: nearest ? nearest.name : "",
      type,
      ts: Timestamp.fromDate(now),
      date: fmtDate(now),
      lat: pos.lat ?? null,
      lng: pos.lng ?? null,
      accuracy: pos.acc ?? null,
      distance: dist,
      radius: nearest ? (Number(nearest.radius) || 200) : null,
      status,
      method: "manual",
      ip: ip || null,
      networkMatch: netMatch,
      conn: connLabel(),
      device: (navigator.userAgent || "").slice(0, 180),
      geoError: pos.error || null
    };

    await addDoc(collection(dbEmp, COL.pu), rec);

    // ملخص يوم الموظف (يقرأه الموظف من غير صلاحيات إدارية)
    const dayId = `${state.emp.id}_${rec.date}`;
    const dayRef = doc(dbEmp, COL.dy, dayId);
    let prev = [];
    try {
      const daySnap = await getDoc(dayRef);
      if (daySnap.exists()) prev = daySnap.data().punches || [];
    } catch (e) { prev = []; }   // أول بصمة في اليوم: مفيش مستند لسه
    const entry = { type, time: fmtTime(now), status, ts: now.toISOString() };
    await setDoc(dayRef, {
      employeeCode: state.emp.id,
      employeeName: state.emp.name || "",
      date: rec.date,
      punches: [...prev, entry],
      updatedAt: Timestamp.fromDate(now)
    }, { merge: true });

    renderPunchResult(type, rec, now);
    await refreshEmployeeToday();
  } catch (e) {
    console.error(e);
    const box = $("punch-result");
    box.className = "card result bad";
    box.innerHTML = `<h3>حصلت مشكلة</h3><p class="muted">${esc(e.message || e)}</p>`;
    box.hidden = false;
  } finally {
    btn.disabled = false; titleEl.textContent = original;
  }
}

function renderPunchResult(type, rec, when) {
  const box = $("punch-result");
  const st = STATUS[rec.status] || STATUS.unchecked;
  const cls = rec.status === "accepted" ? "good" : rec.status === "outside" ? "bad" : "review";
  let detail;
  if (rec.networkMatch) detail = `اتسجلت من شبكة الشركة${rec.branchName ? " — " + esc(rec.branchName) : ""}.`;
  else if (rec.status === "accepted") detail = `أقرب فرع: ${esc(rec.branchName)} — إنت على ${rec.distance} متر منه، والنطاق المسموح ${rec.radius} متر.`;
  else if (rec.status === "outside") detail = `إنت على ${rec.distance} متر من ${esc(rec.branchName)}، والنطاق المسموح ${rec.radius} متر. البصمة محفوظة ومحتاجة مراجعة المدير.`;
  else if (rec.status === "nolocation") detail = "مقدرناش نحدد موقعك، فالبصمة اتسجلت للمراجعة عند المدير.";
  else detail = "الفرع لسه من غير إحداثيات، فالبصمة اتسجلت للمراجعة.";
  box.className = `card result ${cls}`;
  box.innerHTML = `
    <h3>${type === "in" ? "تسجيل حضور" : "تسجيل انصراف"} — ${fmtTime(when)}</h3>
    <p class="big">${esc(st.label)}</p>
    <p class="muted">${detail}</p>
    ${rec.lat != null ? `<p class="muted small">الموقع: ${rec.lat.toFixed(5)}, ${rec.lng.toFixed(5)}${rec.accuracy ? ` (±${rec.accuracy} م)` : ""} · الاتصال: ${esc(rec.conn)}</p>` : ""}`;
  box.hidden = false;
}

/* ============ الحضور التلقائي ============ */
let autoTimer = null;

export async function autoCheckIn(reason = "open") {
  const emp = state.emp;
  if (!emp) return;
  try {
    const dayId = `${emp.id}_${fmtDate(new Date())}`;
    let day = null;
    try { const snap = await getDoc(doc(dbEmp, COL.dy, dayId)); day = snap.exists() ? snap.data() : null; } catch { day = null; }
    const already = (day && (day.punches || []).some((p) => p.type === "in" && p.status === "accepted"));
    if (already) return;

    const pos = await getPosition();
    if (pos.lat == null) return;                       // مفيش موقع: مفيش تسجيل تلقائي
    if (!state.branches.length) state.branches = await loadBranchesSafe();
    const withCoords = state.branches.filter((b) => typeof b.lat === "number" && typeof b.lng === "number");
    if (!withCoords.length) return;
    const measured = withCoords.map((b) => ({ b, d: haversine(pos.lat, pos.lng, b.lat, b.lng) })).sort((x, y) => x.d - y.d);
    const nearest = measured[0].b, dist = measured[0].d;
    const radius = Number(nearest.radius) || 200;
    if (dist > radius) return;                          // بره النطاق: مفيش تلقائي

    const ip = await getIP();
    const netOk = !!(ip && nearest.networkIp && String(nearest.networkIp) === String(ip));
    if (!netOk) return;                                 // لازم شبكة الشركة + الموقع

    const now = new Date();
    const rec = {
      employeeCode: emp.id, employeeName: emp.name || "",
      branchId: nearest.id, branchName: nearest.name || "",
      type: "in", ts: Timestamp.fromDate(now), date: fmtDate(now),
      lat: pos.lat, lng: pos.lng, accuracy: pos.acc ?? null,
      distance: dist, radius, status: "accepted",
      method: "auto", ip: ip || null, networkMatch: true,
      conn: connLabel(), device: (navigator.userAgent || "").slice(0, 180), geoError: null
    };
    await addDoc(collection(dbEmp, COL.pu), rec);
    const dayRef = doc(dbEmp, COL.dy, dayId);
    let prev = [];
    try { const snap2 = await getDoc(dayRef); if (snap2.exists()) prev = snap2.data().punches || []; } catch { prev = []; }
    await setDoc(dayRef, {
      employeeCode: emp.id, employeeName: emp.name || "", date: rec.date,
      punches: [...prev, { type: "in", time: fmtTime(now), status: "accepted", method: "auto", ts: now.toISOString() }],
      updatedAt: Timestamp.fromDate(now)
    }, { merge: true });

    const banner = $("auto-banner");
    if (banner) {
      banner.className = "msg ok";
      banner.textContent = `تم تسجيل حضورك تلقائيًا الساعة ${fmtTime(now)} — إنت على شبكة الشركة وجوه نطاق ${nearest.name}.`;
      banner.hidden = false;
    }
    await refreshEmployeeToday();
  } catch (e) { console.error("auto", e); }
}

export function startAutoWatch() {
  stopAutoWatch();
  autoTimer = setInterval(() => autoCheckIn("interval"), 3 * 60 * 1000);
}
export function stopAutoWatch() { if (autoTimer) { clearInterval(autoTimer); autoTimer = null; } }

/* ============ الطلبات ============ */
export function openRequestForm(kind) {
  const box = $("req-form");
  const emp = state.emp;
  const today = fmtDate(new Date());
  const shiftOpts = state.shifts.map((s) => `<option value="${esc(s.id)}">${esc(s.name)} ${esc(s.start)} - ${esc(s.end)}</option>`).join("");
  if (kind === "permission") {
    box.innerHTML = `
      <div class="grid2">
        <label class="field"><span>التاريخ</span><input id="rq-date" type="date" value="${today}"></label>
        <label class="field"><span>من الساعة</span><input id="rq-from" type="time" value="10:00"></label>
        <label class="field"><span>إلى الساعة</span><input id="rq-to" type="time" value="12:00"></label>
      </div>
      <label class="field"><span>السبب (اختياري)</span><input id="rq-note" autocomplete="off" placeholder="ظرف خاص"></label>
      <button id="rq-send" class="btn primary block" type="button">إرسال طلب الإذن</button>`;
  } else if (kind === "leave") {
    box.innerHTML = `
      <div class="grid2">
        <label class="field"><span>نوع الإجازة</span>
          <select id="rq-leave">
            <option value="annual">سنوية (من الرصيد)</option>
            <option value="sick">مرضية</option>
            <option value="official">رسمية</option>
            <option value="unpaid">بدون راتب</option>
          </select>
        </label>
        <label class="field"><span>عدد الأيام</span><input id="rq-days" type="number" value="1" min="1" max="60"></label>
        <label class="field"><span>من تاريخ</span><input id="rq-date" type="date" value="${today}"></label>
        <label class="field"><span>إلى تاريخ</span><input id="rq-date2" type="date" value="${today}"></label>
      </div>
      <label class="field"><span>ملاحظة (اختياري)</span><input id="rq-note" autocomplete="off"></label>
      <button id="rq-send" class="btn primary block" type="button">إرسال طلب الإجازة</button>`;
  } else {
    box.innerHTML = `
      <div class="grid2">
        <label class="field"><span>تاريخ التغطية</span><input id="rq-date" type="date" value="${today}"></label>
        <label class="field"><span>الشيفت اللي هتغطيه</span><select id="rq-shift">${shiftOpts || "<option value=''>مفيش شيفتات مسجلة</option>"}</select></label>
      </div>
      <label class="field"><span>ملاحظة (اختياري)</span><input id="rq-note" autocomplete="off"></label>
      <button id="rq-send" class="btn primary block" type="button">إرسال طلب بدل الشيفت</button>`;
  }
  box.hidden = false;
  box.dataset.kind = kind;
  $("rq-send").addEventListener("click", () => sendRequest(kind, emp));
}

function hoursBetween(from, to) {
  const [h1, m1] = String(from).split(":").map(Number);
  const [h2, m2] = String(to).split(":").map(Number);
  let mins = (h2 * 60 + m2) - (h1 * 60 + m1);
  if (mins < 0) mins += 24 * 60;
  return Math.round((mins / 60) * 100) / 100;
}

export async function sendRequest(kind, emp) {
  try {
    if (!authEmp.currentUser) throw new Error("سجل دخولك تاني");
    const base = {
      employeeCode: emp.id, employeeName: emp.name || "",
      branchId: emp.branchId || null, type: kind,
      status: "pending", createdAt: Timestamp.fromDate(new Date()),
      note: ($("rq-note") && $("rq-note").value.trim()) || ""
    };
    if (kind === "permission") {
      const date = $("rq-date").value, from = $("rq-from").value, to = $("rq-to").value;
      if (!date || !from || !to) { showMsg("req-msg", "كمّل التاريخ والوقت", "warn"); return; }
      Object.assign(base, { date, fromTime: from, toTime: to, hours: hoursBetween(from, to) });
    } else if (kind === "leave") {
      const d1 = $("rq-date").value, d2 = $("rq-date2").value, days = Number($("rq-days").value) || 1;
      if (!d1 || !d2) { showMsg("req-msg", "اختار تواريخ الإجازة", "warn"); return; }
      Object.assign(base, { date: d1, dateTo: d2, days, leaveType: $("rq-leave").value });
    } else {
      const date = $("rq-date").value, shiftId = $("rq-shift").value;
      if (!date || !shiftId) { showMsg("req-msg", "اختار تاريخ التغطية والشيفت", "warn"); return; }
      const sh = state.shifts.find((s) => s.id === shiftId);
      Object.assign(base, { date, shiftId, shiftName: sh ? sh.name : "", hours: sh ? Number(sh.hours) || hoursBetween(sh.start, sh.end) : null });
    }
    await addDoc(collection(dbEmp, COL.rq), base);
    showMsg("req-msg", "الطلب اتبعت للمدير", "ok");
    $("req-form").hidden = true;
  } catch (e) {
    showMsg("req-msg", "مشكلة: " + (e.message || e), "error");
  }
}
