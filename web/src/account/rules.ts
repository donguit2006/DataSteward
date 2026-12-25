import type { Profile } from '../api/client'
import type { Floor } from './FloorTower'

export const JOBS: Record<Profile['job'], string> = {
  data_engineer: 'Kỹ sư dữ liệu',
  data_analyst: 'Phân tích dữ liệu',
  shop_owner: 'Chủ cửa hàng',
  student: 'Sinh viên',
  other: 'Việc khác',
}

type Rule = { label: string; type?: string; autoComplete?: string; max?: number; rule: string; check: (value: string) => boolean }

/** Các ô của mọi trang tài khoản. Luật giống ở máy chủ, để báo sai ngay lúc gõ. */
export const FIELDS = {
  full_name: {
    label: 'Họ và tên',
    autoComplete: 'name',
    max: 80,
    rule: 'Cần ít nhất 2 ký tự.',
    check: (value) => value.trim().length >= 2,
  },
  workplace: {
    label: 'Nơi làm việc hoặc trường học',
    autoComplete: 'organization',
    max: 120,
    rule: 'Cần ít nhất 2 ký tự.',
    check: (value) => value.trim().length >= 2,
  },
  job: {
    label: 'Công việc',
    rule: 'Hãy chọn một mục.',
    check: (value) => value in JOBS,
  },
  phone: {
    label: 'Số điện thoại',
    type: 'tel',
    autoComplete: 'tel',
    max: 24,
    rule: 'Cần 9 tới 15 chữ số.',
    check: (value) => /^\+?\d{9,15}$/.test(value.replace(/[\s.()-]/g, '')),
  },
  email: {
    label: 'Email',
    type: 'email',
    autoComplete: 'email',
    max: 254,
    rule: 'Cần có dạng ten@mail.com.',
    check: (value) => /^[\w.!#$%&'*+/=?^`{|}~-]+@[a-z\d-]+(\.[a-z\d-]+)+$/i.test(value.trim()),
  },
  password: {
    label: 'Mật khẩu',
    type: 'password',
    autoComplete: 'current-password',
    max: 128,
    rule: 'Cần ít nhất 8 ký tự.',
    check: (value) => value.length >= 8,
  },
  new_password: {
    label: 'Mật khẩu mới',
    type: 'password',
    autoComplete: 'new-password',
    max: 128,
    rule: 'Cần ít nhất 8 ký tự.',
    check: (value) => value.length >= 8,
  },
} satisfies Record<string, Rule>

export type FieldName = keyof typeof FIELDS
export const PERSON = ['full_name', 'workplace', 'job', 'phone'] as const

export const FLOOR = 9 // mỗi tầng 3 x 3 khối

/** Tầng tháp của một phần việc: xong bao nhiêu thì có chừng ấy khối, nhưng xong hết mới đủ tầng. */
export const floorFor = (label: string, done: number, total: number, wrong = false): Floor => ({
  label,
  filled: Math.floor((FLOOR * done) / total),
  state: done === total ? 'right' : wrong ? 'wrong' : 'waiting',
})
