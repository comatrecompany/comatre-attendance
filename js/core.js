import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import {
  getFirestore, collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc,
  query, where, orderBy, limit, Timestamp, writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import {
  getAuth, signInAnonymously, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import { firebaseConfig } from "./firebase-config.js";

export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);
// نسخة منفصلة للموظف: جلسة مجهولة مستقلة عشان ما تعملش خروج للمدير
export const appEmp = initializeApp(firebaseConfig, "emp");
export const authEmp = getAuth(appEmp);
export const dbEmp = getFirestore(appEmp);

export { collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, query, where, orderBy, limit, Timestamp, writeBatch, signInAnonymously, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, onAuthStateChanged };

export const COL = {
  emp: "att_employees", br: "att_branches", sh: "att_shifts",
  pu: "att_punches", rq: "att_requests", dy: "att_days", st: "att_settings"
};

export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const pad = (n) => String(n).padStart(2, "0");
export const fmtDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fmtTime = (d) => {
  let h = d.getHours(); const m = d.getMinutes(); const ap = h < 12 ? "ص" : "م";
  h = h % 12 || 12; return `${h}:${pad(m)} ${ap}`;
};
export const startOfDay = (d = new Date()) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
export const endOfDay = (d = new Date()) => { const x = new Date(d); x.setHours(23, 59, 59, 999); return x; };
export const toDate = (v) => (v && v.toDate ? v.toDate() : v ? new Date(v) : null);

// أرقام عربية وإنجليزية
export function normNum(s) {
  const map = { "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9", "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4", "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9" };
  return String(s ?? "").replace(/[٠-٩۰-۹]/g, (c) => map[c] || c).trim();
}

export function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371000, rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(lat2 - lat1), dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}

export function connLabel() {
  const c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (!c) return "غير معروف";
  if (c.type === "wifi") return "واي فاي";
  if (c.type === "cellular") return "داتا موبايل";
  if (c.type === "ethernet") return "شبكة سلكية";
  if (c.effectiveType) return `داتا (${c.effectiveType})`;
  return "غير معروف";
}

export function getPosition() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve({ error: "الجهاز مش بيدعم تحديد الموقع" });
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) }),
      (e) => resolve({ error: (e && e.message) || "تعذر تحديد الموقع" }),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  });
}

export async function getIP() {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 3500);
    const r = await fetch("https://api.ipify.org?format=json", { cache: "no-store", signal: ctl.signal });
    clearTimeout(timer);
    const j = await r.json();
    return j.ip || null;
  } catch { return null; }
}

export function toast(msg) {
  const t = $("toast");
  if (!t) return;
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 2600);
}

export function showMsg(id, text, kind = "error") {
  const el = $(id); if (!el) return;
  if (!text) { el.hidden = true; return; }
  el.className = `msg ${kind}`; el.textContent = text; el.hidden = false;
}

export const STATUS = {
  accepted: { label: "مقبولة", cls: "accepted" },
  outside: { label: "مرفوضة — خارج النطاق", cls: "outside" },
  nolocation: { label: "بدون موقع — للمراجعة", cls: "nolocation" },
  unchecked: { label: "للمراجعة", cls: "unchecked" }
};

export const REQ_TYPES = {
  permission: { label: "إذن", cls: "in" },
  leave: { label: "إجازة", cls: "in" },
  swap: { label: "بدل شيفت", cls: "in" }
};

/* ============ بيانات أساسية ============ */
export async function loadBranches() {
  const s = await getDocs(collection(db, COL.br));
  return s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.name).localeCompare(String(b.name), "ar"));
}
export async function loadEmployees() {
  const s = await getDocs(collection(db, COL.emp));
  return s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => normNum(a.code).localeCompare(normNum(b.code), "ar"));
}
export async function loadShifts() {
  const s = await getDocs(collection(db, COL.sh));
  return s.docs.map((d) => ({ id: d.id, ...d.data() }));
}
export async function loadSettings() {
  const s = await getDoc(doc(db, COL.st, "main"));
  const base = s.exists() ? s.data() : { company: "كوماتري", grace: 15, absenceFactor: 2, workDays: [0, 1, 2, 3, 4] };
  try {
    const a = await getDoc(doc(db, COL.st, "auto"));
    base.auto = a.exists() ? a.data() : { exitGraceMin: 30, hoursPromptMin: 10 };
  } catch { base.auto = { exitGraceMin: 30, hoursPromptMin: 10 }; }
  return base;
}
export async function loadPunchesBetween(fromD, toD, max = 3000) {
  const q = query(collection(db, COL.pu), where("ts", ">=", Timestamp.fromDate(fromD)), where("ts", "<=", Timestamp.fromDate(toD)), orderBy("ts", "desc"), limit(max));
  const s = await getDocs(q);
  return s.docs.map((d) => ({ id: d.id, ...d.data() }));
}
export async function loadRequests() {
  const s = await getDocs(query(collection(db, COL.rq), orderBy("createdAt", "desc"), limit(400)));
  return s.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export const state = {
  emp: null, branches: [], employees: [], shifts: [], settings: null,
  todayPunches: [], report: [], requests: [], closeRows: [], adminUser: null
};
