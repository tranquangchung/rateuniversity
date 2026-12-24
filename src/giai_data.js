// GIẢI SINH VIÊN (docs/GIAI_DAU.md) — chuẩn hoá dữ liệu giải có sẵn (data/giai.json).
// Tách thành file thuần (không import JSON) để tests/giai.test.js nạp dữ liệu hỏng trực tiếp kiểm.
// Nguyên tắc: bỏ qua mục hỏng, không bao giờ sập cả API; id giải/trận sau chuẩn hoá KHÔNG BAO GIỜ
// là chuỗi số thuần — id trận dùng chung cột gd_vote.tran với id số của gd_tran (giải người dùng),
// id giải dùng chung route /api/giai/<id> với id số của gd_giai; chuỗi số thuần sẽ gộp phiếu
// hoặc che mất giải của người khác.
const offTeam = (t, byId) => ({
  school: t && typeof t.school === 'string' && byId.has(t.school) ? t.school : null,
  name: String((t && t.name) || ''),
  // đội ngoài danh sách 214 trường: tên file logo trong public/logos/ (doi-*.webp)
  ...(t && /^doi-[a-z]+$/.test(t.logo) ? { logo: t.logo } : {}),
});
const intOrNull = x => (Number.isInteger(x) && x >= 0 && x <= 99) ? x : null;
const safeId = (x, p) => { const s = String(x); return /^\d+$/.test(s) ? p + s : s; };

/** json: nội dung data/giai.json (bất kỳ — có thể hỏng); byId: Map id-trường → trường. Trả về mảng giải sạch. */
export function normalizeOfficial(json, byId) {
  const out = [], seenG = new Set();
  for (const g of (Array.isArray(json) ? json : [])) {
    if (!g || typeof g !== 'object' || g.id == null || !Array.isArray(g.matches)) continue;
    const gid = safeId(g.id, 'g');
    if (seenG.has(gid)) continue;
    seenG.add(gid);
    const mode = g.mode === 'vote' ? 'vote' : 'that';
    const matches = [], seen = new Set();
    for (const m of g.matches) {
      if (!m || typeof m !== 'object' || m.id == null) continue;
      const mid = safeId(m.id, 'm');
      if (seen.has(mid)) continue;
      seen.add(mid);
      const sa = intOrNull(m.sa), sb = intOrNull(m.sb);
      const winner = ['a', 'b', 'h'].includes(m.winner) ? m.winner
        : sa != null && sb != null ? (sa > sb ? 'a' : sb > sa ? 'b' : 'h') : null;
      matches.push({ id: mid, a: offTeam(m.a, byId), b: offTeam(m.b, byId), round: String(m.round || ''), closeAt: null,
        sa, sb, winner, note: typeof m.note === 'string' ? m.note : null, src: typeof m.src === 'string' ? m.src : null });
    }
    out.push({ id: gid, name: String(g.name || ''), sport: String(g.sport || ''), year: g.year, mode, matches });
  }
  return out;
}