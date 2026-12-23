import { $, auth, authEmp, dbEmp, state, onAuthStateChanged, fmtDate, toast, doc, db, COL, getDoc, signOut } from "./core.js";
import { employeeLogin, showEmployeeHome, refreshEmployeeToday, doPunch, openRequestForm, ensureAnon, autoCheckIn, stopAutoWatch, syncOutbox, updateNetPill } from "./employee.js";
import {
  managerLogin, showManagerHome, managerLogout, switchTab, refreshToday, setTodayFilter,
  refreshRequests, setReqFilter, addOrUpdateEmployee, addShift, addBranch, locateBranch,
  saveSettings, clearAllData, isAdminUser, refreshAll
} from "./manager.js";
import { loadReport, exportReport, loadClose, exportClose } from "./calc.js";
import { importEmployees, downloadTemplate } from "./excel.js";

/* ============ التبديل بين الشاشتين ============ */
function showView(which) {
  $("view-employee").hidden = which !== "employee";
  $("view-manager").hidden = which !== "manager";
  $("tab-employee").classList.toggle("active", which === "employee");
  $("tab-manager").classList.toggle("active", which === "manager");
  window.scrollTo({ top: 0 });
}
$("tab-employee").addEventListener("click", () => showView("employee"));
$("tab-manager").addEventListener("click", () => showView("manager"));

/* ============ الموظف ============ */
$("emp-login-btn").addEventListener("click", employeeLogin);
$("emp-code").addEventListener("change", () => {
  try { const v = localStorage.getItem("ct_act_" + $("emp-code").value.trim()); if (v && $("emp-act")) $("emp-act").value = v; } catch {}
});
$("emp-code").addEventListener("keydown", (e) => { if (e.key === "Enter") employeeLogin(); });
$("btn-in").addEventListener("click", () => doPunch("in"));
$("btn-out").addEventListener("click", () => doPunch("out"));
$("emp-logout").addEventListener("click", async () => {
  try { await signOut(authEmp); } catch {}
  stopAutoWatch();
  state.emp = null;
  sessionStorage.removeItem("ct_emp");
  $("emp-home").hidden = true;
  $("emp-login").hidden = false;
  $("emp-code").value = "";
  $("emp-pin").value = "";
  $("punch-result").hidden = true;
});
document.querySelectorAll(".req-btn").forEach((b) => b.addEventListener("click", () => openRequestForm(b.dataset.req)));

/* ============ المدير ============ */
$("mgr-login-btn").addEventListener("click", managerLogin);
$("mgr-pass").addEventListener("keydown", (e) => { if (e.key === "Enter") managerLogin(); });
$("mgr-logout").addEventListener("click", managerLogout);
document.querySelectorAll("#mgr-tabs button").forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.tab)));
$("today-refresh").addEventListener("click", () => refreshToday(true));
document.querySelectorAll("#today-filter button").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll("#today-filter button").forEach((x) => x.classList.toggle("active", x === b));
  setTodayFilter(b.dataset.f);
}));
document.querySelectorAll("#req-filter button").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll("#req-filter button").forEach((x) => x.classList.toggle("active", x === b));
  setReqFilter(b.dataset.rf);
}));
$("e-add").addEventListener("click", addOrUpdateEmployee);
$("s-add").addEventListener("click", addShift);
$("b-add").addEventListener("click", addBranch);
$("b-locate").addEventListener("click", locateBranch);
$("st-save").addEventListener("click", saveSettings);
$("st-clear").addEventListener("click", clearAllData);
$("x-template").addEventListener("click", downloadTemplate);
$("x-import").addEventListener("click", async () => { await importEmployees($("x-file").files[0]); await refreshAll(); });
$("r-load").addEventListener("click", loadReport);
$("r-export").addEventListener("click", exportReport);
$("c-load").addEventListener("click", loadClose);
$("c-export").addEventListener("click", exportClose);

/* ============ الإقلاع ============ */
const todayStr = fmtDate(new Date());
$("r-from").value = todayStr;
$("r-to").value = todayStr;
$("c-month").value = todayStr.slice(0, 7);

(async function boot() {
  /* الشبكة: أي بصمة محفوظة على الموبايل بتترفع أول ما النت يرجع */
  updateNetPill();
  window.addEventListener("online", () => { toast("الشبكة رجعت — بنرفع البصمات المحفوظة"); syncOutbox(); });
  window.addEventListener("offline", () => updateNetPill());

  // استرجاع جلسة الموظف (بحسابه هو)
  const savedCode = sessionStorage.getItem("ct_emp");
  if (savedCode) {
    try {
      if (authEmp.currentUser) {
        const snap = await getDoc(doc(dbEmp, COL.emp, savedCode));
        if (snap.exists() && snap.data().authUid === authEmp.currentUser.uid) {
          state.emp = { id: snap.id, ...snap.data() };
          await showEmployeeHome();
        } else sessionStorage.removeItem("ct_emp");
      } else sessionStorage.removeItem("ct_emp");
    } catch (e) { console.error(e); }
  }
  syncOutbox();   // أي بصمة محفوظة من مرة فاتت بتترفع لو الشبكة متاحة
  // استرجاع جلسة المدير
  onAuthStateChanged(auth, async (user) => {
    if (!user || !user.email) return;
    const ok = await isAdminUser(user);
    if (!ok) return;
    state.adminUser = user;
    if (!$("mgr-home").hidden) return;
    await showManagerHome();
    showView("manager");
  });
})();
