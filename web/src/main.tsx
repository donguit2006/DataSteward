import '@fontsource-variable/jetbrains-mono'
import '@fontsource-variable/mona-sans/wdth.css'
import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { createQueryClient } from './api/queryClient'
import App from './App'
import './styles/base.css'
import './styles/components.css'

const queryClient = createQueryClient(1)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      {/* Bản demo nằm trong thư mục con, ví dụ /DataSteward/ */}
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
