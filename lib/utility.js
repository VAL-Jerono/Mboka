// Level 1: a utility-based score. The model rates each factor with evidence; this code, not the model, combines them with
// weights you control. That makes the decision explainable and tunable, and it is the simple form of a utility-based agent:
// compare options by how desirable their outcome is for you.
export const FACTORS = [['skills', 'Skills'], ['experience', 'Experience'], ['domain', 'Domain'], ['seniority', 'Seniority'], ['location', 'Location']];
export const DEFAULT_WEIGHTS = { skills: 40, experience: 20, domain: 15, seniority: 10, location: 15 };
const MISSING_PENALTY = 5, MAX_PENALTY = 20;

const clamp = x => Math.max(0, Math.min(100, Math.round(+x || 0)));

export function utility(scores = {}, weights = {}, mustHavesMissing = []) {
  const w = Object.fromEntries(FACTORS.map(([k]) => [k, Math.max(0, +weights[k] >= 0 && weights[k] !== '' ? +weights[k] : DEFAULT_WEIGHTS[k])]));
  const total = Object.values(w).reduce((n, x) => n + x, 0) || 1;
  const breakdown = FACTORS.map(([key, label]) => {
    const score = clamp(scores[key]), weight = Math.round(100 * w[key] / total);
    return { key, label, score, weight, points: Math.round(10 * score * w[key] / total) / 10 };
  });
  const penalty = Math.min(MAX_PENALTY, MISSING_PENALTY * (mustHavesMissing?.length || 0));
  const fit = clamp(breakdown.reduce((n, b) => n + b.points, 0) - penalty);
  return { fit, penalty, breakdown };
}
