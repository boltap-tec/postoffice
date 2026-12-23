import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import Tool from './Tool'
import '../styles.css'
import '../theme.css'

createRoot(document.getElementById('root')).render(<StrictMode><Tool /></StrictMode>)
