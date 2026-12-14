import { useEffect, useState } from 'react'

export default function App() {
  const [status, setStatus] = useState('đang kiểm tra...')

  useEffect(() => {
    fetch('/api/health')
      .then((response) => response.json())
      .then((body) => setStatus(body.status))
      .catch(() => setStatus('không kết nối được'))
  }, [])

  return (
    <main>
      <h1>DataSteward</h1>
      <p>API: {status}</p>
    </main>
  )
}
