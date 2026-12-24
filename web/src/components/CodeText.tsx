/** LLM hay viết tên cột trong dấu ` như Markdown. Chỉ hiểu đúng dấu này, còn lại giữ nguyên là chữ. */
export function CodeText({ text }: { text: string | null }) {
  // Tách theo nhóm bắt được nên phần tử ở vị trí lẻ là chữ nằm giữa hai dấu `.
  return (text ?? '').split(/`([^`]+)`/).map((part, index) => (index % 2 ? <code key={index}>{part}</code> : part))
}
