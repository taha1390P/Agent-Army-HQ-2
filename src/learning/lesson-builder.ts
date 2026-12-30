import type{CreateAgentLessonInput,QualityReview}from"../domain/types.js";
export function buildLessonsFromReview(review:QualityReview):CreateAgentLessonInput[]{
const rules:Record<string,{key:string;category:CreateAgentLessonInput["category"];lesson:string;tags:string[]}>={
too_short:{key:"report-detail",category:"quality",lesson:"برای گزارش‌های مشابه، جزئیات کافی، شواهد و مراحل اجرایی را اضافه کن؛ از پاسخ بیش از حد کوتاه پرهیز کن.",tags:["reporting","detail"]},
limited_detail:{key:"report-detail",category:"quality",lesson:"برای گزارش‌های مشابه، جزئیات و شواهد بیشتری ارائه کن و نتیجه را با فرض‌ها و محدودیت‌ها توضیح بده.",tags:["reporting","detail"]},
placeholder_text:{key:"remove-placeholders",category:"quality",lesson:"پیش از تحویل، متن‌های جای‌نگهدار مانند TODO و PLACEHOLDER را حذف یا با محتوای واقعی جایگزین کن.",tags:["review","completeness"]},
template_or_meta_text:{key:"remove-meta-text",category:"quality",lesson:"متن‌های قالبی یا توضیحات متا را از گزارش نهایی حذف کن و مستقیم به خروجی مأموریت بپرداز.",tags:["review","clarity"]},
repetitive_content:{key:"avoid-repetition",category:"quality",lesson:"از تکرار جمله‌ها و ایده‌ها پرهیز کن؛ هر بخش باید اطلاعات تازه‌ای اضافه کند.",tags:["writing","clarity"]},
possible_action_claim_conflict:{key:"verify-action-claims",category:"reliability",lesson:"ادعای انجام جست‌وجو، تولید یا اقدام را با وضعیت واقعی ابزار تطبیق بده؛ اقدام اجرا‌نشده را انجام‌شده معرفی نکن.",tags:["truthfulness","tools"]},
limitations_not_explicit:{key:"state-limitations",category:"quality",lesson:"فرض‌ها، موارد نامشخص و محدودیت‌های شواهد یا ابزارها را صریحاً در گزارش بیان کن.",tags:["reporting","transparency"]},
empty_report:{key:"nonempty-report",category:"reliability",lesson:"گزارش خالی قابل تحویل نیست؛ در صورت نبود داده، وضعیت، علت و گام بعدی را شفاف توضیح بده.",tags:["reliability","reporting"]}};
return [...new Set(review.flags)].flatMap(flag=>{const x=rules[flag];return x?[{agentId:review.agentId,missionId:review.missionId,taskId:review.taskId,lessonKey:x.key,category:x.category,lesson:x.lesson,evidence:`QA review ${review.id}: ${review.score}/100, verdict=${review.verdict}, signal=${flag}. Structural check only.`,tags:x.tags}]:[];});
}