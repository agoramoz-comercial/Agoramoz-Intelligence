import { useEffect, useState } from 'react'
import { auth, session } from './lib/api'
import { motion, AnimatePresence } from 'framer-motion'
import BackgroundArcs from './components/BackgroundArcs'
import LoginForm from './components/LoginForm'
import HeroPanel from './components/HeroPanel'
import Onboarding from './components/onboarding/Onboarding'
import Dashboard from './components/dashboard/Dashboard'

const ease = [0.16, 1, 0.3, 1] as const
type Stage = 'login' | 'onboarding' | 'dashboard'

export default function App() {
  const [stage, setStage] = useState<Stage>(() => {
    // A stage other than login is only honoured when a non-expired server session exists.
    if (!session.get()) return 'login'
    try { return (sessionStorage.getItem('agz-auth') as Stage) || 'onboarding' } catch { return 'login' }
  })
  const go = (s: typeof stage) => {
    if (s === 'login') auth.logout()
    try { s === 'login' ? sessionStorage.removeItem('agz-auth') : sessionStorage.setItem('agz-auth', s) } catch { /* ignore */ }
    setStage(s)
  }
  // Revalidate the session with the server on load (revoked membership / expired token → back to login).
  useEffect(() => {
    if (stage !== 'login') auth.me().catch(() => go('login'))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <main className={`stage ${stage === 'dashboard' ? 'is-dash' : ''}`}>
      {stage !== 'dashboard' && <BackgroundArcs />}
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
        ) : stage === 'onboarding' ? (
          <Onboarding key="onb" onLogout={() => go('login')} onFinish={() => go('dashboard')} />
        ) : (
          <Dashboard key="dash" onLogout={() => go('login')} />
        )}
      </AnimatePresence>
    </main>
  )
}
