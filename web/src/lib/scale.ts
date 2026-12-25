/** Số tròn nhỏ nhất (1, 2, 2,5 hoặc 5 nhân một lũy thừa của 10) mà gấp `parts` lần thì phủ hết `most`. */
export function roundStep(most: number, parts: number) {
  for (let power = 1; ; power *= 10) {
    for (const step of [1, 2, 2.5, 5]) if (step * power * parts >= most) return step * power
  }
}
