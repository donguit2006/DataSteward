// Thứ tự quan trọng: Edge và Opera cũng tự nhận là Chrome, còn Chrome tự nhận là Safari.
const BROWSERS = { Edg: 'Edge', OPR: 'Opera', Firefox: 'Firefox', FxiOS: 'Firefox', CriOS: 'Chrome', Chrome: 'Chrome', Safari: 'Safari' }
const SYSTEMS = { iPhone: 'iPhone', iPad: 'iPad', Android: 'Android', Windows: 'Windows', 'Mac OS': 'macOS', Linux: 'Linux' }

const find = (names: Record<string, string>, text: string) =>
  Object.entries(names).find(([mark]) => text.includes(mark))?.[1]

/** Đổi User-Agent dài dòng thành "Chrome trên Windows". */
export function deviceName(userAgent: string) {
  const [browser, system] = [find(BROWSERS, userAgent), find(SYSTEMS, userAgent)]
  if (!browser && !system) return 'Thiết bị không rõ'
  return [browser ?? 'Trình duyệt không rõ', system].filter(Boolean).join(' trên ')
}
