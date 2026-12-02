import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import BackgroundArcs from './components/BackgroundArcs'
import LoginForm from './components/LoginForm'
import HeroPanel from './components/HeroPanel'
import Onboarding from './components/onboarding/Onboarding'

const ease = [0.16, 1, 0.3, 1] as const

export default function App() {
  const [stage, setStage] = useState<'login' | 'onboarding'>(() => {
    try { return sessionStorage.getItem('agz-auth') ? 'onboarding' : 'login' } catch { return 'login' }
  })
  const go = (s: typeof stage) => {
    try { s === 'onboarding' ? sessionStorage.setItem('agz-auth', '1') : sessionStorage.removeItem('agz-auth') } catch { /* ignore */ }
    setStage(s)
  }
  return (
    <main className="stage">
      <BackgroundArcs />
      <AnimatePresence mode="wait">
        {stage === 'login' ? (
          <motion.div key="login" className="card"
            initial={{ opacity: 0, y: 40, scale: 0.97, filter: 'blur(12px)' }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
            exit={{ opacity: 0, scale: 0.94, filter: 'blur(14px)', transition: { duration: 0.5, ease } }}
            transition={{ duration: 1, ease }}>
            <LoginForm onSuccess={() => go('onboarding')} />
            <HeroPanel />
          </motion.div>
        ) : (
          <Onboarding key="onb" onLogout={() => go('login')} />
        )}
      </AnimatePresence>
    </main>
  )
}
