// Deploy to the existing owner-private Site. Sites authenticates access to these routes.
const SNAPSHOT = "nxhs/latest.json";
const limit = 768 * 1024;
const json = (value, status = 200) => Response.json(value, {
  status, headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" }
});
function valid(snapshot) {
  const columns = { students: 5, lessons: snapshot?.schema === 2 ? 15 : 14, monthly: 10 };
  return snapshot && (snapshot.schema == null || snapshot.schema === 2) && /^\d{4}-\d{2}-\d{2}T/.test(snapshot.revision) &&
    Number.isFinite(Date.parse(snapshot.revision)) &&
    Object.entries(columns).every(([key, size]) => Array.isArray(snapshot[key]) && snapshot[key].length <= 6000 &&
      snapshot[key].every(row => Array.isArray(row) && row.length === size &&
        row.every(value => typeof value === "string" && value.length <= 16000)));
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/" && request.method === "GET") {
      return new Response(PAGE, {headers: {"Content-Type":"text/html; charset=utf-8","Cache-Control":"private, no-cache"}});
    }
    if (url.pathname !== "/api/nxhs") return json({error:"Không tìm thấy."}, 404);
    if (request.method === "GET") {
      const stored = await env.BUCKET.get(SNAPSHOT);
      return stored ? new Response(stored.body,{headers:{"Cache-Control":"private, no-store","Content-Type":"application/json","X-Content-Type-Options":"nosniff"}}) :
        json({waiting:true});
    }
    if (request.method !== "POST") return json({error:"Phương thức không hợp lệ."},405);
    if (request.headers.has("Origin")) return json({error:"Đường dẫn dùng cho tác vụ đồng bộ."},403);
    if (!request.headers.get("Content-Type")?.startsWith("application/json")) return json({error:"Cần dữ liệu JSON."},415);
    try {
      const reader = request.body?.getReader();
      if (!reader) return json({error:"Thiếu dữ liệu."},400);
      const decoder = new TextDecoder();
      let bytes = 0, body = "";
      for (;;) {
        const {value, done} = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > limit) { await reader.cancel(); return json({error:"Dữ liệu quá lớn."},413); }
        body += decoder.decode(value,{stream:true});
      }
      const snapshot = JSON.parse(body + decoder.decode());
      if (!valid(snapshot)) return json({error:"Cấu trúc nguồn không hợp lệ."},422);
      const previous = await env.BUCKET.get(SNAPSHOT);
      const previousRevision = Date.parse(previous?.customMetadata.revision);
      const previousSchema = Number(previous?.customMetadata.schema || 1);
      const schema = snapshot.schema || 1;
      const nextRevision = Date.parse(snapshot.revision);
      if (previous && (schema < previousSchema || previousRevision > nextRevision ||
          (previousRevision === nextRevision && previousSchema === schema))) {
        return json({revision:previous.customMetadata.revision,changed:false});
      }
      const next = await env.BUCKET.put(SNAPSHOT, JSON.stringify(snapshot), {
        customMetadata:{revision:snapshot.revision,schema:String(schema)},
        onlyIf: previous ? {etagMatches:previous.etag} : {etagDoesNotMatch:"*"}
      });
      return next ? json({revision:snapshot.revision,changed:true}) : json({error:"Có bản cập nhật khác. Hãy thử lại."},409);
    } catch {
      return json({error:"Không đọc được dữ liệu nguồn."},400);
    }
  }
};
