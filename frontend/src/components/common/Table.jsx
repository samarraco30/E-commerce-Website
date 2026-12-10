import '../../styles/design-system.css'

export default function Table({
  columns,
  rows,
  className = '',
  emptyMessage = 'No records found.',
  ...props
}) {
  if (!rows || rows.length === 0) {
    return (
      <div className="table-wrapper">
        <table>
          <thead>
            <tr>{columns.map(col => <th key={col}>{col}</th>)}</tr>
          </thead>
          <tbody>
            <tr>
              <td colSpan={columns.length} style={{ textAlign: 'center', padding: '32px', color: '#64748b' }}>
                {emptyMessage}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    )
  }

  return (
    <div className={`table-wrapper ${className}`}>
      <table {...props}>
        <thead>
          <tr>{columns.map(col => <th key={col}>{col}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {columns.map((col, j) => (
                <td key={j}>{row[j]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}