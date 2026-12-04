export type TextColorRange = { from: number; to: number; color?: string; highlight?: string };
export function normalizeTextRanges(input: unknown, label: string): TextColorRange[];
export function textRuns(label: string, ranges?: TextColorRange[]): (TextColorRange & { text: string })[];
export function rebaseTextRanges(before: string, after: string, ranges?: TextColorRange[]): TextColorRange[];
