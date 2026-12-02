import { motion } from 'framer-motion'
import BackgroundArcs from './components/BackgroundArcs'
import LoginForm from './components/LoginForm'
import HeroPanel from './components/HeroPanel'

export default function App() {
  return (
    <main className="stage">
      <BackgroundArcs />
      <motion.div
        className="card"
        initial={{ opacity: 0, y: 40, scale: 0.97, filter: 'blur(12px)' }}
        animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
        transition={{ duration: 1, ease: [0.16, 1, 0.3, 1] }}
      >
        <LoginForm />
        <HeroPanel />
      </motion.div>
    </main>
  )
}
