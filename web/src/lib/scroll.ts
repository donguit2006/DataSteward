/** Cuộn ngang khung `box` để `target` nằm giữa khung. Không đụng tới vị trí cuộn của trang. */
export function centerInside(box: Element, target: Element | null) {
  if (!target) return
  const middle = (item: Element) => {
    const { left, width } = item.getBoundingClientRect()
    return left + width / 2
  }
  box.scrollLeft += middle(target) - middle(box)
}
