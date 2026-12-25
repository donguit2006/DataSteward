/** Các ô của trang đăng ký và đăng nhập, và luật của từng ô. */
export const FIELDS = {
  name: {
    label: 'Tên',
    type: 'text',
    rule: 'Cần ít nhất 2 ký tự.',
    check: (value: string) => value.trim().length >= 2,
  },
  email: {
    label: 'Email',
    type: 'email',
    rule: 'Cần có dạng ten@mail.com.',
    check: (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()),
  },
  password: {
    label: 'Mật khẩu',
    type: 'password',
    rule: 'Cần ít nhất 8 ký tự.',
    check: (value: string) => value.length >= 8,
  },
}

export type FieldName = keyof typeof FIELDS

export const FLOOR = 9 // mỗi tầng 3 x 3 khối

/** Gõ mỗi ký tự được một khối, nhưng phải đúng luật thì tầng mới đủ khối. */
export const filledBlocks = (name: FieldName, value: string) =>
  FIELDS[name].check(value) ? FLOOR : Math.min(FLOOR - 1, value.length)
