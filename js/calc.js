import {
  COL, $, esc, fmtDate, fmtTime, startOfDay, endOfDay, toDate, state,
  loadPunchesBetween, loadRequests, toast, showMsg, STATUS
} from "./core.js";
import { exportAOA } from "./excel.js";

/* ============ التقرير ============ */
export async function loadReport() {
  const from = $("r-from").value, to = $("r-to").value;
  if (!from || !to) { showMsg("r-msg", "اختار تاريخ البداية والنهاية", "warn"); return; }
  const fromD = startOfDay(new Date(from + "T00:00:00"));
  const toD = endOfDay(new Date(to + "T00:00:00"));
  if (toD < fromD) { showMsg("r-msg", "تاريخ النهاية قبل البداية", "warn"); return; }
  const btn = $("r-load"); btn.disabled = true; btn.textContent = "بيتم التحميل…";
  try {
    state.report = await loadPunchesBetween(fromD, toD, 3000);
    renderReport(from, to);
    $("r-export").disabled = !state.report.length;
    showMsg("r-msg", `${state.report.length} بصمة في الفترة`, "ok");
  } catch (e) { showMsg("r-msg", "مشكلة: " + (e.message || e), "error"); }
  finally { btn.disabled = false; btn.textContent = "اعرض التقرير"; }
}

function renderReport(from, to) {
  const rows = state.report;
  const map = new Map();
  rows.forEach((p) => {
    const k = p.employeeCode;
    if (!map.has(k)) map.set(k, { name: p.employeeName, code: k, total: 0, accepted: 0, outside: 0, review: 0, days: new Set() });
    const r = map.get(k);
    r.total++;
    if (p.status === "accepted") r.accepted++; else if (p.status === "outside") r.outside++; else r.review++;
    const d = toDate(p.ts); if (d) r.days.add(fmtDate(d));
  });
  $("report-summary").innerHTML = `
    <div class="stat"><b>${rows.length}</b><span>بصمات</span></div>
    <div class="stat"><b>${map.size}</b><span>موظفين</span></div>
    <div class="stat"><b>${rows.filter((p) => p.status === "accepted").length}</b><span>مقبولة</span></div>
    <div class="stat bad"><b>${rows.filter((p) => p.status !== "accepted").length}</b><span>تحتاج مراجعة</span></div>`;
  const summary = [...map.values()].map((e) => `
    <div class="item">
      <div class="item-head"><strong>${esc(e.name)}</strong><span class="chip in">${e.days.size} يوم</span></div>
      <div class="item-meta">كود ${esc(e.code)} · ${e.total} بصمة · مقبولة ${e.accepted} · خارج النطاق ${e.outside} · للمراجعة ${e.review}</div>
    </div>`).join("");
  $("report-list").innerHTML =
    (summary ? `<div class="card"><h3>ملخص الموظفين (${esc(from)} → ${esc(to)})</h3><div class="list">${summary}</div></div>` : "") +
    (rows.length ? `<div class="list">${rows.map(punchCard).join("")}</div>` : `<div class="empty">مفيش بصمات في الفترة</div>`);
}

function punchCard(p) {
  const d = toDate(p.ts) || new Date();
  const st = STATUS[p.status] || STATUS.unchecked;
  return `<div class="item">
    <div class="item-head"><strong>${esc(p.employeeName)} <span class="muted small">(${esc(p.employeeCode)})</span></strong>
      <span class="chip ${p.type === "in" ? "in" : "out"}">${p.type === "in" ? "حضور" : "انصراف"}</span></div>
    <div class="item-meta">${fmtDate(d)} · ${fmtTime(d)} · ${esc(p.branchName || "بدون فرع")}</div>
    <div class="item-foot"><span class="badge ${st.cls}">${esc(st.label)}</span>${p.distance != null ? `<span>${p.distance} متر</span>` : ""}</div>
  </div>`;
}

export function exportReport() {
  const rows = state.report;
  if (!rows.length) return;
  const aoa = [["الاسم", "الكود", "الفرع", "النوع", "التاريخ", "الوقت", "الحالة", "المسافة (متر)", "النطاق (متر)", "الاتصال", "خط العرض", "خط الطول", "الموقع"]];
  rows.forEach((p) => {
    const d = toDate(p.ts) || new Date();
    const st = STATUS[p.status] || STATUS.unchecked;
    aoa.push([p.employeeName, p.employeeCode, p.branchName || "", p.type === "in" ? "حضور" : "انصراف",
      fmtDate(d), fmtTime(d), st.label, p.distance ?? "", p.radius ?? "", p.conn || "", p.lat ?? "", p.lng ?? "",
      p.lat != null ? `https://maps.google.com/?q=${p.lat},${p.lng}` : ""]);
  });
  exportAOA(`حضور_${$("r-from").value}_${$("r-to").value}.xlsx`, "البصمات", aoa);
}

/* ============ تقفيل الشهر ============ */
function daysInMonth(y, m) { return new Date(y, m, 0).getDate(); }

function minutesBetween(d1, d2) { return Math.round((d2 - d1) / 60000); }

function parseHM(s) {
  if (!s) return null;
  const [h, m] = String(s).split(":").map(Number);
  if (Number.isNaN(h)) return null;
  return h * 60 + (m || 0);
}

export async function loadClose() {
  const monthVal = $("c-month").value;
  if (!monthVal) { showMsg("c-msg", "اختار الشهر", "warn"); return; }
  const [y, m] = monthVal.split("-").map(Number);
  const branchId = $("c-branch").value;
  const fromD = new Date(y, m - 1, 1, 0, 0, 0, 0);
  const toD = new Date(y, m - 1, daysInMonth(y, m), 23, 59, 59, 999);
  const btn = $("c-load"); btn.disabled = true; btn.textContent = "بيتم الحساب…";
  try {
    const [punches, requests] = await Promise.all([
      loadPunchesBetween(fromD, toD, 5000),
      loadRequests()
    ]);
    const emps = state.employees.filter((e) => !branchId || e.branchId === branchId);
    const grace = Number(state.settings?.grace ?? 15);
    const workDays = state.settings?.workDays || [0, 1, 2, 3, 4];
    const absenceFactor = Number(state.settings?.absenceFactor ?? 2);

    // أيام العمل المتوقعة لحد آخر الشهر أو النهارده
    const today = new Date();
    const lastCounted = toD < today ? toD : today;
    let expectedWorkDays = 0;
    for (let d = 1; d <= lastCounted.getDate(); d++) {
      const dt = new Date(y, m - 1, d);
      if (workDays.includes(dt.getDay())) expectedWorkDays++;
    }

    const rows = emps.map((emp) => {
      const mine = punches.filter((p) => p.employeeCode === emp.id);
      const byDay = new Map();
      mine.forEach((p) => {
        const d = toDate(p.ts); if (!d) return;
        const key = fmtDate(d);
        if (!byDay.has(key)) byDay.set(key, []);
        byDay.get(key).push({ ...p, when: d });
      });

      const empReqs = requests.filter((r) => r.employeeCode === emp.id && r.status === "approved");
      const monthReqs = empReqs.filter((r) => {
        const d = new Date((r.date || "") + "T00:00:00");
        return !Number.isNaN(d.getTime()) && d >= fromD && d <= toD;
      });
      const permHours = monthReqs.filter((r) => r.type === "permission").reduce((a, r) => a + (Number(r.hours) || 0), 0);
      const swapHours = monthReqs.filter((r) => r.type === "swap").reduce((a, r) => a + (Number(r.hours) || 0), 0);
      const leaves = monthReqs.filter((r) => r.type === "leave");
      const leaveDays = leaves.reduce((a, r) => a + (Number(r.days) || 0), 0);

      const shiftStartMin = parseHM(emp.shiftStart) ?? parseHM(state.shifts.find((s) => s.id === emp.shiftId)?.start);

      let attendanceDays = 0, latenessDays = 0, actualHours = 0, lateMinutesTotal = 0;
      let rejected = 0, missingOut = 0;
      byDay.forEach((list) => {
        const accepted = list.filter((p) => p.status === "accepted").sort((a, b) => a.when - b.when);
        rejected += list.filter((p) => p.status === "outside" || p.status === "nolocation").length;
        if (!accepted.length) return;
        attendanceDays++;
        const firstIn = accepted.find((p) => p.type === "in");
        const lastOut = [...accepted].reverse().find((p) => p.type === "out");
        if (firstIn && shiftStartMin != null) {
          const t = firstIn.when.getHours() * 60 + firstIn.when.getMinutes();
          const late = t - shiftStartMin;
          if (late > grace) {
            lateMinutesTotal += late;
            if (late <= 30) latenessDays += 0.25;
            else if (late <= 45) latenessDays += 0.5;
            else latenessDays += 1;
          }
        }
        if (firstIn && lastOut && lastOut.when > firstIn.when) {
          actualHours += minutesBetween(firstIn.when, lastOut.when) / 60;
        } else if (firstIn) missingOut++;
      });

      const totalHours = Math.round((actualHours + permHours + swapHours) * 100) / 100;
      const required = Number(emp.monthlyHours) || 176;
      const difference = Math.round((totalHours - required) * 100) / 100;
      const overtime = difference > 0 ? difference : 0;
      const absenceDays = Math.max(0, expectedWorkDays - attendanceDays - leaveDays);
      return {
        code: emp.code, name: emp.name, branch: (state.branches.find((b) => b.id === emp.branchId) || {}).name || "",
        attendanceDays, latenessDays: Math.round(latenessDays * 100) / 100, lateMinutes: lateMinutesTotal,
        actualHours: Math.round(actualHours * 100) / 100, permHours, swapHours, totalHours,
        required, difference, overtime, leaveDays, leaveBalance: emp.leaveBalance ?? 0,
        rejected, missingOut, absenceDays, absencePenalty: absenceDays * absenceFactor
      };
    });

    state.closeRows = rows;
    renderClose(monthVal, rows);
    $("c-export").disabled = !rows.length;
    showMsg("c-msg", `اتحسب ${rows.length} موظف`, "ok");
  } catch (e) { showMsg("c-msg", "مشكلة: " + (e.message || e), "error"); }
  finally { btn.disabled = false; btn.textContent = "احسب الشهر"; }
}

function renderClose(monthVal, rows) {
  const sum = (k) => Math.round(rows.reduce((a, r) => a + (Number(r[k]) || 0), 0) * 100) / 100;
  $("close-summary").innerHTML = `
    <div class="stat"><b>${rows.length}</b><span>موظفين</span></div>
    <div class="stat"><b>${sum("attendanceDays")}</b><span>أيام حضور</span></div>
    <div class="stat warn"><b>${sum("latenessDays")}</b><span>أيام تأخير</span></div>
    <div class="stat bad"><b>${sum("absenceDays")}</b><span>أيام غياب</span></div>`;
  $("close-list").innerHTML = rows.length ? rows.map((r) => `
    <div class="item">
      <div class="item-head"><strong>${esc(r.name)}</strong><span class="chip in">${esc(r.code)}</span></div>
      <div class="item-meta">${esc(r.branch || "بدون فرع")} · حضور ${r.attendanceDays} يوم · تأخير ${r.latenessDays} يوم (${r.lateMinutes} دقيقة)</div>
      <div class="item-meta">ساعات فعلية ${r.actualHours} + إذونات ${r.permHours} + بدل شيفت ${r.swapHours} = <b>${r.totalHours}</b> من ${r.required}</div>
      <div class="item-meta">الفرق: <b>${r.difference}</b> ساعة · إضافي ${r.overtime} · إجازات ${r.leaveDays} يوم · الرصيد ${r.leaveBalance}</div>
      <div class="item-foot">
        <span class="badge ${r.rejected ? "outside" : "accepted"}">بصمات مرفوضة ${r.rejected}</span>
        ${r.missingOut ? `<span class="badge nolocation">بصمة ناقصة ${r.missingOut}</span>` : ""}
        ${r.absenceDays ? `<span class="badge outside">غياب ${r.absenceDays} يوم (×${state.settings?.absenceFactor ?? 2})</span>` : ""}
      </div>
    </div>`).join("") : `<div class="empty">مفيش بيانات للشهر ده</div>`;
}

export function exportClose() {
  const rows = state.closeRows;
  if (!rows.length) return;
  const aoa = [["الكود", "الاسم", "الفرع", "أيام الحضور", "أيام التأخير", "دقائق التأخير", "ساعات فعلية", "ساعات إذن", "ساعات بدل شيفت", "إجمالي الساعات", "الساعات المطلوبة", "الفرق", "الإضافي", "أيام الإجازات", "رصيد الإجازات", "بصمات مرفوضة", "بصمات ناقصة", "أيام الغياب", "جزاء الغياب (أيام)"]];
  rows.forEach((r) => aoa.push([r.code, r.name, r.branch, r.attendanceDays, r.latenessDays, r.lateMinutes, r.actualHours, r.permHours, r.swapHours, r.totalHours, r.required, r.difference, r.overtime, r.leaveDays, r.leaveBalance, r.rejected, r.missingOut, r.absenceDays, r.absencePenalty]));
  exportAOA(`تقفيل_${$("c-month").value}.xlsx`, "تقفيل الشهر", aoa);
}
