import { useState } from 'react'
import HomePage from './HomePage.jsx'
import Dashboard from './Dashboard.jsx'

export default function App() {
  const [view, setView] = useState('home')
  return view === 'home'
    ? <HomePage onEnter={() => setView('dashboard')} />
    : <Dashboard onHome={() => setView('home')} />
}
