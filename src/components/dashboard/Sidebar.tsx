import { motion } from 'framer-motion'

export type Section = 'overview' | 'projects' | 'alerts' | 'goals' | 'reports' | 'settings'
const s = (d: React.ReactNode) => <svg viewBox="0 0 24 24">{d}</svg>
export const items: { id: Section; label: string; icon: React.ReactNode }[] = [
  { id: 'overview', label: 'Visão geral', icon: s(<><rect x="4" y="4" width="7" height="7" rx="2.5"/><rect x="13" y="4" width="7" height="7" rx="2.5"/><rect x="4" y="13" width="7" height="7" rx="2.5"/><rect x="13" y="13" width="7" height="7" rx="2.5"/></>) },
  { id: 'projects', label: 'Projetos', icon: s(<><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></>) },
  { id: 'alerts', label: 'Alertas', icon: s(<><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0M4 6l2-2M20 6l-2-2"/></>) },
  { id: 'goals', label: 'Metas', icon: s(<><circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></>) },
  { id: 'reports', label: 'Relatórios', icon: s(<><path d="M5 20V9h4v11M10 20V4h4v16M15 20v-7h4v7M3 20h18"/></>) },
  { id: 'settings', label: 'Ajustes', icon: s(<><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></>) },
]

export default function Sidebar({ value, onChange, badge }: { value: Section; onChange: (s: Section) => void; badge: number }) {
  return (
    <motion.nav className="dock" aria-label="Navegação do painel"
      initial={{ opacity: 0, x: -40, filter: 'blur(8px)' }} animate={{ opacity: 1, x: 0, filter: 'blur(0px)' }}
      transition={{ delay: 0.45, duration: 0.8, ease: [0.16, 1, 0.3, 1] }}>
      {items.map((it) => (
        <button key={it.id} type="button" className={value === it.id ? 'on' : ''} onClick={() => onChange(it.id)} aria-label={it.label} aria-current={value === it.id ? 'page' : undefined}>
          {value === it.id && <motion.span layoutId="dock-ind" className="dock-ind" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
          {it.icon}
          {it.id === 'alerts' && badge > 0 && <span className="dock-badge">{badge}</span>}
          <span className="tip">{it.label}</span>
        </button>
      ))}
    </motion.nav>
  )
}
