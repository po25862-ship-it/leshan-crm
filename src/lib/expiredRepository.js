import { doc, onSnapshot, runTransaction, serverTimestamp } from "firebase/firestore";
import { db } from "../firebase";
import { MAIN_OWNER_UID } from "./url";
import { parseSnapshot } from "./expiredCases";

function ref(uid, key) {
  if (uid !== MAIN_OWNER_UID) throw Error("僅限主要負責人");
  return doc(db, "expiredCasesPrivate", uid, "guishan", key);
}

export function watchExpired(uid, onData, onState, onError) {
  const offData = onSnapshot(ref(uid,"current"), snap => {
    if (!snap.exists()) return onError("尚未收到同步清單，請確認 Mac 上的逾期案件服務。");
    try { onData(parseSnapshot(snap.data())); }
    catch { onError("清單格式異常，未套用這次更新。"); }
  }, () => onError("無法讀取私人清單，請確認登入帳號與網路。"));
  const offState = onSnapshot(ref(uid,"status"), snap => onState(snap.data() || {}), () => onState({}));
  return () => { offData(); offState(); };
}

export async function requestSync(uid, mode) {
  if (!["sync","full"].includes(mode)) throw Error("同步方式錯誤");
  const request = ref(uid,"request");
  const id = crypto.randomUUID();
  await runTransaction(db, async tx => {
    const state = (await tx.get(ref(uid,"status"))).data();
    const last = (await tx.get(request)).data();
    if (!state?.heartbeat || Date.now() - state.heartbeat.toMillis() > 360000) throw Error("Mac 目前未連線");
    if (state.running || (last?.stage === "queued" && Date.now() - last.at.toMillis() < 120000)) throw Error("已有同步工作");
    tx.set(request,{ id, mode, stage:"queued", at:serverTimestamp() });
  });
  return id;
}
