import { COL, $, esc, normNum, state, db, doc, setDoc, getDoc, Timestamp, showMsg, loadBranches } from "./core.js";

const CDN = "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js";

export function ensureXLSX() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = CDN;
    s.onload = () => resolve(window.XLSX);
    s.onerror = () => reject(new Error("مقدرناش نحمّل مكتبة Excel"));
    document.head.appendChild(s);
  });
}

export async function exportAOA(filename, sheetName, aoa) {
  try {
    const XLSX = await ensureXLSX();
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!cols"] = (aoa[0] || []).map(() => ({ wch: 16 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    XLSX.writeFile(wb, filename);
  } catch (e) {
    // بديل: CSV لو المكتبة مش متاحة
    const csv = "\uFEFF" + aoa.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename.replace(/\.xlsx$/, ".csv");
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
}

const HEADER_MAP = {
  code: ["كود", "الكود", "كود الموظف", "code", "employee code", "id"],
  name: ["الاسم", "اسم", "اسم الموظف", "name", "employee name"],
  job: ["الوظيفة", "وظيفة", "المسمى", "المسمى الوظيفي", "job", "title"],
  branch: ["الفرع", "فرع", "branch"],
  shift: ["الشيفت", "شيفت", "shift"],
  shiftStart: ["بداية الشيفت", "من", "shift start", "start"],
  shiftEnd: ["نهاية الشيفت", "إلى", "shift end", "end"],
  dailyHours: ["ساعات يومية", "ساعات اليوم", "daily hours"],
  monthlyHours: ["الساعات المطلوبة", "ساعات شهرية", "monthly hours", "required hours"],
  leaveBalance: ["رصيد الإجازات", "الرصيد", "leave balance", "annual leave"],
  phone: ["التليفون", "الهاتف", "الموبايل", "phone", "mobile"]
};

function pick(row, keys) {
  for (const k of keys) {
    for (const [col, val] of Object.entries(row)) {
      const c = String(col).trim().toLowerCase();
      if (c === k.toLowerCase() || c.includes(k.toLowerCase())) {
        if (val !== "" && val != null) return val;
      }
    }
  }
  return "";
}

function toMinutes(t) {
  const s = normNum(t);
  const m = s.match(/(\d{1,2})[:.](\d{2})/);
  if (m) return `${String(m[1]).padStart(2, "0")}:${m[2]}`;
  const h = s.match(/^(\d{1,2})$/);
  if (h) return `${String(h[1]).padStart(2, "0")}:00`;
  return "";
}

export async function importEmployees(file) {
  if (!file) { showMsg("x-msg", "اختار ملف الأول", "warn"); return; }
  try {
    const XLSX = await ensureXLSX();
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: "array" });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(ws, { defval: "" });
    if (!rows.length) { showMsg("x-msg", "الملف فاضي", "warn"); return; }

    const branches = await loadBranches();
    const branchByName = new Map(branches.map((b) => [String(b.name).trim(), b.id]));
    const shifts = state.shifts;

    let added = 0, updated = 0, skipped = 0;
    for (const row of rows) {
      const code = normNum(pick(row, HEADER_MAP.code));
      const name = String(pick(row, HEADER_MAP.name) || "").trim();
      if (!code || !name) { skipped++; continue; }
      const branchName = String(pick(row, HEADER_MAP.branch) || "").trim();
      const shiftName = String(pick(row, HEADER_MAP.shift) || "").trim();
      const sh = shifts.find((s) => String(s.name).trim() === shiftName) || null;
      const data = {
        code, name,
        job: String(pick(row, HEADER_MAP.job) || "").trim(),
        branchId: branchByName.get(branchName) || null,
        shiftId: sh ? sh.id : null,
        shiftStart: toMinutes(pick(row, HEADER_MAP.shiftStart)) || (sh ? sh.start : ""),
        shiftEnd: toMinutes(pick(row, HEADER_MAP.shiftEnd)) || (sh ? sh.end : ""),
        dailyHours: Number(normNum(pick(row, HEADER_MAP.dailyHours))) || (sh ? Number(sh.hours) || 8 : 8),
        monthlyHours: Number(normNum(pick(row, HEADER_MAP.monthlyHours))) || 176,
        leaveBalance: Number(normNum(pick(row, HEADER_MAP.leaveBalance))) || 21,
        phone: normNum(pick(row, HEADER_MAP.phone)),
        active: true,
        updatedAt: Timestamp.fromDate(new Date())
      };
      const ref = doc(db, COL.emp, code);
      const ex = await getDoc(ref);
      if (ex.exists()) { await setDoc(ref, data, { merge: true }); updated++; }
      else {
        const act = Array.from({length:6},()=>"ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random()*32)]).join("");
        await setDoc(ref, { ...data, activationCode: act, authUid: "", createdAt: Timestamp.fromDate(new Date()) });
        added++;
      }
    }
    showMsg("x-msg", `تم: ${added} جديد، ${updated} محدّث، ${skipped} متخطى (من غير كود أو اسم)`, "ok");
  } catch (e) {
    showMsg("x-msg", "مشكلة في القراءة: " + (e.message || e), "error");
  }
}

export async function downloadTemplate() {
  const aoa = [
    ["الكود", "الاسم", "الوظيفة", "الفرع", "الشيفت", "الساعات المطلوبة", "رصيد الإجازات", "التليفون"],
    ["1001", "اسم الموظف", "محاسب", "الفرع الرئيسي", "صباحي", 176, 21, "01000000000"]
  ];
  exportAOA("نموذج_موظفين_كوماتري.xlsx", "الموظفين", aoa);
}
