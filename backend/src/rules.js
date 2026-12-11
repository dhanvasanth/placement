export function eligibility(r) {
  const min = Number(process.env.MIN_CTC_LPA || 9);
  if (!r.btech) return { ok: false, reason: 'B.Tech not in eligible branches' };
  if (r.isInternship) return { ok: true, reason: 'B.Tech · Internship' };
  if (r.ctcMax != null && r.ctcMax >= min) return { ok: true, reason: `B.Tech · CTC ≥ ${min} LPA` };
  return { ok: false, reason: `CTC below ${min} LPA or not mentioned` };
}