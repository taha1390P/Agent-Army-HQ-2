import type { QualityVerdict } from "../domain/types.js";

export interface QualityAssessment {
  score: number;
  verdict: QualityVerdict;
  flags: string[];
  summary: string;
}

/** Deterministic structural checks only; this does not claim semantic fact verification. */
export function assessReport(report: string): QualityAssessment {
  const flags: string[] = [];
  let score = 100;
  const text = report.trim();
  if (!text) return { score: 0, verdict: "fail", flags: ["empty_report"], summary: "گزارش خالی است." };
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length < 35) { score -= 25; flags.push("too_short"); }
  else if (words.length < 80) { score -= 12; flags.push("limited_detail"); }
  if (/\b(TODO|TBD|INSERT HERE|PLACEHOLDER|\[نام|\[اینجا)/i.test(text)) { score -= 18; flags.push("placeholder_text"); }
  if (/\b(lorem ipsum|as an ai language model)\b/i.test(text)) { score -= 15; flags.push("template_or_meta_text"); }
  const sentences = text.split(/[.!?؟\n]+/).map(s => s.trim().toLowerCase()).filter(s => s.length > 35);
  const unique = new Set(sentences);
  if (sentences.length >= 4 && unique.size / sentences.length < 0.75) { score -= 15; flags.push("repetitive_content"); }
  if (/\b(I searched|I verified|I generated|انجام شد|بررسی کردم)\b/i.test(text) && /not configured|no live|not executed|انجام نشده|پیکربندی نشده/i.test(text)) {
    score -= 10; flags.push("possible_action_claim_conflict");
  }
  if (!/(limitation|assumption|unknown|محدودیت|فرض|نامشخص)/i.test(text)) { score -= 5; flags.push("limitations_not_explicit"); }
  score = Math.max(0, Math.min(100, score));
  const verdict: QualityVerdict = score >= 75 ? "pass" : score >= 50 ? "revise" : "fail";
  const summary = verdict === "pass" ? "ساختار گزارش قابل قبول است؛ صحت محتوایی همچنان نیازمند بررسی منابع است."
    : verdict === "revise" ? "گزارش به بازنگری نیاز دارد: " + flags.join(", ")
    : "گزارش از حداقل کیفیت ساختاری عبور نکرده است: " + flags.join(", ");
  return { score, verdict, flags, summary };
}
