const sheetRevisionKey = "diego-nxhs-revision";
let sheetRefresh = null;

function sheetMatch(collection, name) {
  const key = importName(name);
  const matches = Object.entries(S[collection]).filter(([, record]) => importName(record.name) === key);
  return matches.length === 1 ? matches[0][0] : null;
}
function sheetId(prefix, parts) {
  return prefix + "-" + parts.map(part => encodeURIComponent(importName(part))).join("~");
}
async function applySheetSnapshot(snapshot) {
  const settings = new Map();
  for (const [name, group, email, state, note] of snapshot.students) {
    const cid = sheetMatch("classes", group) || sheetId("nxhs-drive-class", [group]);
    if (!S.classes[cid]) await recordDocument("classes", cid).set({name:group, schedule:[]});
    const sid = sheetMatch("students", name) || sheetId("nxhs-drive-student", [group, name]);
    const old = S.students[sid] || {};
    const active = /^nghỉ|^ngưng|^đã nghỉ/i.test(state) ? false : state ? true : (old.active !== false);
    await recordDocument("students", sid).set({
      ...old, name:old.name || name, active,
      classIds:[...new Set([...normStudent(sid, old).classIds,cid])],
      sheetEmail:email, sheetNote:note
    });
    settings.set(JSON.stringify([importName(group), importName(name)]), [cid,sid]);
  }
  const member = (group,name) => settings.get(JSON.stringify([importName(group),importName(name)])) ||
    [sheetMatch("classes",group),sheetMatch("students",name)];
  const statuses = {"có mặt":"present","đi muộn":"late","vắng":"absent","có phép":"excused","vắng có phép":"excused"};
  const homework = {"hoàn thành":"done","làm thiếu":"partial","chưa làm":"none"};
  const skills = ["Nghe","Nói","Đọc","Viết","Ngữ pháp","Ghi chú"];
  const groups = new Map();
  for (const [date,name,group,number,att,hw,percentage,score,...fields] of snapshot.lessons) {
    const notes = fields.slice(0, 6);
    const month = fields[6];
    const [cid,sid] = member(group,name);
    if (!cid || !sid || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const key = JSON.stringify([cid,date,number]);
    if (!groups.has(key)) groups.set(key,{cid,date,number,records:new Map(),statuses:[],months:new Set()});
    const item = groups.get(key);
    const comment = notes.map((value,i) => value ? skills[i] + ": " + value : "").filter(Boolean).join("\n");
    item.records.set(sid,{att:statuses[importName(att)] || "",hw:homework[importName(hw)] || "",score,percentage,comment});
    item.statuses.push(importName(att));
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(month || "")) item.months.add(month);
  }
  const byDay = new Map();
  for (const [id, row] of Object.entries(S.sessions)) {
    const key = JSON.stringify([row.classId,row.date]);
    if (!byDay.has(key)) byDay.set(key,[]);
    byDay.get(key).push([id,row]);
  }
  for (const [key,{cid,date,number,records,statuses,months}] of groups) {
    const choices = byDay.get(JSON.stringify([cid,date])) || [];
    const match = choices.find(([,row]) => row.sheetKey === key) ||
      (choices.length === 1 && !choices[0][1].sheetKey ? choices[0] : null);
    const id = match?.[0] || sheetId("nxhs-drive-session",[cid,date,number]);
    const stored = S.sessions[id];
    const old = normSession(id,stored || {classId:cid,date});
    const students = {...old.students};
    for (const [sid,incoming] of records) {
      const previous = students[sid] || {};
      const base = {...previous};
      for (const field of ["att","hw","score","comment"]) {
        if (previous.sheetValues?.[field] && previous[field] === previous.sheetValues[field]) {
          if (previous.sheetBase?.[field] != null) base[field] = previous.sheetBase[field];
          else delete base[field];
        }
      }
      const content = Object.fromEntries(Object.entries(incoming).filter(([key,value]) => value && key !== "percentage"));
      if (Object.keys(content).length || previous.sheetValues) students[sid] = {
        ...base,...content,sheetValues:content,
        sheetBase:Object.fromEntries(Object.keys(content).map(field => [field,base[field] ?? null])),
        sheetHomeworkPercentage:incoming.percentage
      };
    }
    const cancelled = statuses.some(status => status === "lớp nghỉ") && statuses.every(status => !status || status === "lớp nghỉ");
    const hasEvidence = [...records.values()].some(row => row.att || row.hw || row.comment || row.score);
    const recorded = old.sheetStatus && old.status === old.sheetStatus ? old.sheetBaseStatus : old.status;
    const status = cancelled ? "cancelled" : recorded === "cancelled" ? "cancelled" :
      recorded === "done" || (hasEvidence && date <= today()) ? "done" : "planned";
    const saved = {...old,start:stored?.start || "",end:stored?.end || "",students,status,sheetKey:key,sheetStatus:status,sheetBaseStatus:recorded};
    delete saved.durationMinutes;
    if (months.size === 1) saved.sheetFeeMonth = [...months][0];
    else if (snapshot.schema === 2) delete saved.sheetFeeMonth;
    if (cancelled) saved.cancelReason = old.cancelReason || "Lớp nghỉ";
    else if (old.sheetStatus === "cancelled" && recorded !== "cancelled" && old.cancelReason === "Lớp nghỉ") delete saved.cancelReason;
    await recordDocument("sessions",id).set(saved);
    if (!choices.some(([known]) => known === id)) choices.push([id,saved]);
    else choices.find(x => x[0] === id)[1] = saved;
    byDay.set(JSON.stringify([cid,date]),choices);
  }
  const monthly = new Map();
  for (const [month,name,group,...notes] of snapshot.monthly) {
    const [,sid] = member(group,name);
    if (!sid) continue;
    if (!monthly.has(sid)) monthly.set(sid,{});
    (monthly.get(sid)[month] ||= []).push({group,notes});
  }
  for (const [sid,old] of Object.entries(S.students)) {
    if (!old.sheetMonthly && !monthly.has(sid)) continue;
    await recordDocument("students",sid).set({...old,sheetMonthly:monthly.get(sid) || {}});
  }
  localStorage.setItem(sheetRevisionKey,snapshot.revision);
  localStorage.setItem(sheetRevisionKey + "-schema", String(snapshot.schema || 1));
}
function updateSheetLabel() {
  const field = document.getElementById("sheet-sync-status");
  if (!field) return;
  const value = localStorage.getItem(sheetRevisionKey);
  field.textContent = value ? "Bản từ Drive: " + new Date(value).toLocaleString("vi-VN",{timeZone:"Asia/Ho_Chi_Minh"}) : "Đang chờ bản đồng bộ từ Drive.";
}
function refreshSheet(manual = false) {
  if (!S.db) return;
  if (sheetRefresh) return sheetRefresh;
  sheetRefresh = (async () => {
    const button = document.getElementById("sheet-sync");
    if (button) button.disabled = true;
    try {
      const response = await fetch("/api/nxhs",{cache:"no-store",credentials:"same-origin"});
      if (!response.ok) throw new Error("Không đọc được bản đồng bộ");
      const snapshot = await response.json();
      if (snapshot.waiting) { if (manual) toast("Chưa có bản đồng bộ từ Drive."); return; }
      const previousRevision = Date.parse(localStorage.getItem(sheetRevisionKey) || "1970-01-01");
      const sourceRevision = Date.parse(snapshot.revision);
      const previousSchema = Number(localStorage.getItem(sheetRevisionKey + "-schema") || 1);
      if (sourceRevision > previousRevision || (sourceRevision === previousRevision && (snapshot.schema || 1) > previousSchema)) {
        await applySheetSnapshot(snapshot);
        if (manual) toast("Đã cập nhật dữ liệu từ Sheet.");
      } else if (manual) toast("Bạn đang dùng bản đồng bộ mới nhất.");
      updateSheetLabel();
    } catch {
      if (manual) toast("Chưa tải được bản đồng bộ. Dữ liệu hiện tại vẫn được giữ.");
    } finally {
      if (button) button.disabled = false;
      sheetRefresh = null;
    }
  })();
  return sheetRefresh;
}
function monthlySheetFeedback(student) {
  const details = Object.entries(student.sheetMonthly || {}).sort(([a],[b]) => b.localeCompare(a));
  const labels = ["Tổng quan","Nghe","Nói","Đọc","Viết","Ngữ pháp","Đề xuất cải thiện"];
  if (!details.length) return "";
  return '<div class="card" style="margin-top:16px"><h2>Nhận xét tháng từ Sheet</h2>' +
    details.map(([month,items]) => items.map(({group,notes}) =>
      `<details><summary>${esc(monthLabel(month))} · ${esc(group)}</summary>${notes.map((value,i) =>
        value ? `<p><strong>${labels[i]}</strong><br>${esc(value).replace(/\n/g,"<br>")}</p>` : "").join("")}</details>`
    ).join("")).join("") + "</div>";
}
