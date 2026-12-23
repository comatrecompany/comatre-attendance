/* طابور البصمات المحلي — بيشتغل من غير نت.
   كل بصمة بتاخد معرّف ثابت من الجهاز، وبنكتبها في Firestore بنفس المعرّف،
   فلو الرفع اتعاد مايحصلش تكرار. الترتيب محفوظ (أول ما يتسجل أول ما يترفع). */

const KEY = "ct_outbox_v1";
const FAILED = "ct_outbox_failed_v1";

function readRaw(k) {
  try {
    const raw = localStorage.getItem(k);
    const a = raw ? JSON.parse(raw) : [];
    return Array.isArray(a) ? a : [];
  } catch { return []; }
}
function writeRaw(k, list) {
  try { localStorage.setItem(k, JSON.stringify(list)); } catch {}
}

export function all() { return readRaw(KEY); }
export function count() { return readRaw(KEY).length; }
export function failed() { return readRaw(FAILED); }

export function enqueue(rec) {
  const list = readRaw(KEY);
  if (list.some((x) => x.id === rec.id)) return list.length;   // ممنوع التكرار
  list.push(rec);
  list.sort((a, b) => (a.tsMs || 0) - (b.tsMs || 0));           // الترتيب بالوقت الفعلي
  writeRaw(KEY, list);
  return list.length;
}

export function remove(id) { writeRaw(KEY, readRaw(KEY).filter((x) => x.id !== id)); }
export function markFailed(rec, reason) {
  const f = readRaw(FAILED);
  f.push({ ...rec, failedAt: new Date().toISOString(), reason: String(reason || "").slice(0, 200) });
  writeRaw(FAILED, f.slice(-50));
  remove(rec.id);
}
export function clearFailed() { writeRaw(FAILED, []); }

export function newId(code, tsMs) {
  const rnd = Math.random().toString(36).slice(2, 8);
  return `p_${code}_${tsMs}_${rnd}`;
}

export function isOnline() { return typeof navigator === "undefined" ? true : navigator.onLine !== false; }

/* رفع الطابور بالترتيب.
   send(rec) لازم تنجح أو ترمي خطأ. لو الخطأ دائم (صلاحية) بنشيل البصمة من الطابور
   ونسجلها في قايمة فاشلة بدل ما تعطّل اللي بعدها. لو الخطأ شبكة بنقف ونستنى. */
export async function sync(send) {
  const list = readRaw(KEY).slice();
  let sent = 0, kept = 0;
  for (const rec of list) {
    try {
      await send(rec);
      remove(rec.id);
      sent++;
    } catch (e) {
      if (e && e.permanent) { markFailed(rec, e.message || e); continue; }
      kept++;
      break;                       // مشكلة شبكة: نحافظ على الترتيب ونعيد المحاولة بعدين
    }
  }
  return { sent, kept, left: count() };
}

/* timeout على أي وعد — عشان الداتا الضعيفة ما تسيبش الشاشة معلقة */
export function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      const e = new Error("انتهت مهلة الاتصال");
      e.timeout = true;
      reject(e);
    }, ms);
    promise.then((v) => { clearTimeout(t); resolve(v); },
                 (e) => { clearTimeout(t); reject(e); });
  });
}
