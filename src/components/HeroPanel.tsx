import { motion, type Variants } from 'framer-motion'
import AuroraCanvas from './AuroraCanvas'

const ease = [0.16, 1, 0.3, 1] as const
const wrap: Variants = { show: { transition: { staggerChildren: 0.12, delayChildren: 0.6 } } }
const up: Variants = { hidden: { opacity: 0, y: 28, filter: 'blur(8px)' }, show: { opacity: 1, y: 0, filter: 'blur(0px)', transition: { duration: 0.9, ease } } }

const feats = [
  { label: 'Mais eficiência', icon: <svg viewBox="0 0 24 24"><path d="M5 20v-4M9 20v-7M13 20v-5M17 20v-9"/><path d="m4 11 5-4 4 3 6-6M15 4h4v4"/></svg> },
  { label: 'Mais controle', icon: <svg viewBox="0 0 24 24"><path d="m12 3 9 5-9 5-9-5z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/></svg> },
  { label: 'Mais segurança', icon: <svg viewBox="0 0 24 24"><path d="M12 3 5 6v6c0 4.5 3 7.8 7 9 4-1.2 7-4.5 7-9V6z"/><path d="m9 12 2 2 4-4"/></svg> },
]

export default function HeroPanel() {
  return (
    <section className="right">
      <AuroraCanvas />
      <motion.div className="hero" variants={wrap} initial="hidden" animate="show">
        <motion.div variants={up} className="brand">
          <motion.span className="bar" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ delay: 0.7, duration: 0.9, ease }} />
          AGORAMOZ
        </motion.div>
        <motion.h2 variants={up}>Sua plataforma<br />para mais resultados</motion.h2>
        <motion.p variants={up}>Gestão, produtividade e crescimento<br />em um só lugar.</motion.p>
        <motion.ul variants={wrap} className="feats">
          {feats.map((f) => (
            <motion.li key={f.label} variants={up}>
              <motion.span className="tile" whileHover={{ y: -4, rotate: -4, scale: 1.06 }} transition={{ type: 'spring', stiffness: 300, damping: 15 }}>{f.icon}</motion.span>
              {f.label}
            </motion.li>
          ))}
        </motion.ul>
      </motion.div>
    </section>
  )
}
