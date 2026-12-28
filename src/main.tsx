import { createRoot } from 'react-dom/client'
import App from './App'
import './style.css'
import { language, loadLanguage, setLanguage } from './i18n'

loadLanguage(language)
  .catch(() => setLanguage('en'))
  .then(() => createRoot(document.getElementById('root')!).render(<App />))
