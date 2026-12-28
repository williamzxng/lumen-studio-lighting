// Accept a decimal separator from the keyboard or the site's locale. No
// grouping separators are needed for the small values in the inspector.
export function numericEntry(input: string | null) {
  if (!input?.trim()) return NaN
  const clean = input
    .trim()
    .normalize('NFKC')
    .replace(/[−]/g, '-')
    .replace(/[,٫]/g, '.')
    .replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 15))
  return /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(clean) ? Number(clean) : NaN
}
