import { expect, it } from 'vitest'
import { deviceName } from './device'

const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'

it.each([
  [WINDOWS, 'Chrome trên Windows'],
  [`${WINDOWS} Edg/143.0.0.0`, 'Edge trên Windows'],
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 Version/19.1 Mobile/15E148 Safari/604.1', 'Safari trên iPhone'],
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 CriOS/143.0 Mobile Safari/604.1', 'Chrome trên iPhone'],
  ['Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36', 'Chrome trên Android'],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0', 'Firefox trên macOS'],
  ['curl/8.9.1', 'Thiết bị không rõ'],
  ['', 'Thiết bị không rõ'],
])('đọc tên thiết bị từ User-Agent %#', (userAgent, name) => expect(deviceName(userAgent)).toBe(name))
