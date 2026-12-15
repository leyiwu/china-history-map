import type { ReactNode } from "react";

/** 把 **粗体** 转成 <strong>，其他保持纯文本（详情卡的说明、「关于」页里各年代的段落都用它）。 */
export const rich = (s: string): ReactNode[] =>
  s.split(/(\*\*[^*]+\*\*)/).map((part, i) => (part.startsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : part));
