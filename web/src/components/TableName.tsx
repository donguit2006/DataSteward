/** Tên bảng dài chỉ được xuống dòng sau dấu chấm hoặc dấu gạch dưới. */
export function TableName({ name }: { name: string }) {
  return name.split(/(?<=[._])/).map((part, index) => (
    <span key={index}>
      {part}
      <wbr />
    </span>
  ))
}
