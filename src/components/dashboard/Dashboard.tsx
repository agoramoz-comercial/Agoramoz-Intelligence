import { useEffect, useRef, useState, type ReactNode } from 'react'
import { motion, AnimatePresence, animate, useMotionValue, useSpring, useTransform, type Variants } from 'framer-motion'
import AuroraCanvas from '../AuroraCanvas'
import Logo from '../Logo'
import Sidebar, { items, type Section } from './Sidebar'
import WaveChart from './WaveChart'
import Projects from './Projects'
import { session, orgs, type Org } from '../../lib/api'
import { ranges, hourly, curves, upcoming, alerts, goalsList, monthly, type Range } from './data'

const ease = [0.16, 1, 0.3, 1] as const
const industryName: Record<string, string> = { arts: 'Arte e artesanato', build: 'Construção', it: 'Eletrônica e TI', edu: 'Educação', fin: 'Finanças', health: 'Saúde', media: 'Mídia', real: 'Imobiliário', other: 'Negócios' }

function useCount(to: number, delay = 0, decimals = 0) {
  const [v, setV] = useState(0)
  useEffect(() => {
    const c = animate(0, to, { duration: 1.8, delay, ease, onUpdate: (x) => setV(x) })
    return () => c.stop()
  }, [to, delay])
  return v.toLocaleString('pt-BR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
}

function Tilt({ children, className, delay = 0, clip = false }: { children: ReactNode; className: string; delay?: number; clip?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const mx = useMotionValue(0.5), my = useMotionValue(0.5)
  const rx = useSpring(useTransform(my, [0, 1], [3, -3]), { stiffness: 150, damping: 18 })
  const ry = useSpring(useTransform(mx, [0, 1], [-4, 4]), { stiffness: 150, damping: 18 })
  const gx = useTransform(mx, (v) => `${v * 100}%`), gy = useTransform(my, (v) => `${v * 100}%`)
  return (
    <motion.div ref={ref} className={`tilt ${className}`} style={{ rotateX: rx, rotateY: ry, ['--gx' as string]: gx, ['--gy' as string]: gy }}
      onPointerMove={(e) => { const r = ref.current!.getBoundingClientRect(); mx.set((e.clientX - r.left) / r.width); my.set((e.clientY - r.top) / r.height) }}
      onPointerLeave={() => { mx.set(0.5); my.set(0.5) }}
      initial={clip ? { clipPath: 'circle(0% at 20% 30%)', opacity: 0 } : { opacity: 0, y: 30, filter: 'blur(10px)' }}
      animate={clip ? { clipPath: 'circle(150% at 20% 30%)', opacity: 1 } : { opacity: 1, y: 0, filter: 'blur(0px)' }}
      transition={{ duration: clip ? 1.4 : 0.9, delay, ease }}>
      {children}
      <span className="sheen" aria-hidden />
    </motion.div>
  )
}

const list: Variants = { show: { transition: { staggerChildren: 0.08, delayChildren: 0.1 } } }
const row: Variants = { hidden: { opacity: 0, x: 24, filter: 'blur(6px)' }, show: { opacity: 1, x: 0, filter: 'blur(0px)', transition: { duration: 0.55, ease } }, exit: { opacity: 0, x: -24, filter: 'blur(6px)', transition: { duration: 0.25 } } }

const kindIcon = {
  up: <svg viewBox="0 0 24 24"><path d="m4 16 6-6 4 4 6-7"/><path d="M15 7h5v5"/></svg>,
  goal: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/></svg>,
  alert: <svg viewBox="0 0 24 24"><path d="M12 4 3 20h18z"/><path d="M12 10v4M12 17v.5"/></svg>,
  down: <svg viewBox="0 0 24 24"><path d="m4 8 6 6 4-4 6 7"/><path d="M15 17h5v-5"/></svg>,
}

function Overview({ range, setRange, industry }: { range: Range; setRange: (r: Range) => void; industry: string }) {
  const rev = useCount(84520, 1.1)
  const [now, setNow] = useState(new Date())
  useEffect(() => { const id = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(id) }, [])
  const date = now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })
  return (
    <div className="dash-grid">
      <Tilt className="hero-card" delay={0.6} clip>
        <AuroraCanvas dpr={1} />
        <div className="hero-shade" />
        <div className="hero-in">
          <div className="loc"><svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg><b>Agoramoz</b> {industryName[industry] ?? 'Negócios'}</div>
          <div className="hero-bottom">
            <div>
              <motion.small initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.2 }}>Resumo do dia · <b style={{ background: 'rgba(255,255,255,.18)', borderRadius: 999, padding: '2px 8px', fontSize: 11, letterSpacing: '.06em' }}>DADOS DE DEMONSTRAÇÃO</b></motion.small>
              <motion.h1 initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.1, duration: 0.9, ease }}>Vendas <span className="soft">em alta</span></motion.h1>
              <motion.p initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.25, duration: 0.9, ease }}>A receita deve passar de MZN 90 mil até o fim do dia, puxada pela campanha das 13h.</motion.p>
            </div>
            <motion.div className="orb3d" initial={{ scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} transition={{ delay: 1.3, type: 'spring', stiffness: 160, damping: 12 }}>
              <motion.div animate={{ y: [0, -10, 0] }} transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}>
                <svg viewBox="0 0 24 24"><path d="m4 16 6-6 4 4 6-7"/><path d="M15 7h5v5"/></svg>
              </motion.div>
            </motion.div>
          </div>
        </div>
      </Tilt>

      <Tilt className="side-card" delay={0.75}>
        <div className="when"><span>{date}</span><span>{now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span></div>
        <div className="big"><small>MZN</small>{rev}</div>
        <div className="delta"><svg viewBox="0 0 24 24"><path d="m6 15 6-6 6 6"/></svg>12,4% em relação a ontem</div>
        <hr />
        <h3>Próximos passos</h3>
        <div className="tabs" role="tablist">
          {ranges.map((r) => (
            <button key={r.id} role="tab" aria-selected={range === r.id} className={range === r.id ? 'on' : ''} onClick={() => setRange(r.id)}>
              {range === r.id && <motion.span layoutId="tab-ind" className="tab-ind" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
              <span>{r.label}</span>
            </button>
          ))}
        </div>
        <div className="upcoming">
          <AnimatePresence mode="popLayout" initial={true}>
            <motion.ul key={range} variants={list} initial="hidden" animate="show" exit="exit">
              {upcoming[range].map((u) => (
                <motion.li key={u.title} variants={row} className={`k-${u.kind}`}>
                  <span className="ki">{kindIcon[u.kind]}</span>
                  <span className="kt"><b>{u.title}</b><small>{u.sub}</small></span>
                  <span className="kv">{u.value}</span>
                </motion.li>
              ))}
            </motion.ul>
          </AnimatePresence>
        </div>
      </Tilt>

      <Tilt className="stats-card" delay={0.9}>
        <div className="stats-head"><span>Vendas de hoje por hora <em style={{ opacity: .6, fontStyle: 'normal', fontSize: 11 }}>· demonstração</em></span><span className="legend">em milhares de MZN</span></div>
        <WaveChart values={curves[range]} />
        <motion.div className="hours" variants={list} initial="hidden" animate="show">
          {hourly.map((h) => (
            <motion.div key={h.h} variants={{ hidden: { opacity: 0, y: 20 }, show: { opacity: 1, y: 0, transition: { duration: 0.6, ease } } }}>
              <strong>{h.v.toLocaleString('pt-BR')}<sup>k</sup></strong>
              <span>{h.h}</span><small>{h.note}</small>
            </motion.div>
          ))}
        </motion.div>
      </Tilt>
    </div>
  )
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <div className="panel"><h2>{title}</h2>{children}</div>
}

function Alerts({ done, toggle }: { done: string[]; toggle: (t: string) => void }) {
  return (
    <Panel title="Alertas">
      <motion.ul className="alerts" variants={list} initial="hidden" animate="show">
        {alerts.map((a) => (
          <motion.li key={a.t} variants={row} layout className={`lv-${a.lvl} ${done.includes(a.t) ? 'is-done' : ''}`}>
            <span className="dot" /><span className="kt"><b>{a.t}</b><small>{a.d}</small></span>
            <motion.button whileTap={{ scale: 0.9 }} type="button" onClick={() => toggle(a.t)}>{done.includes(a.t) ? 'Reabrir' : 'Resolver'}</motion.button>
          </motion.li>
        ))}
      </motion.ul>
    </Panel>
  )
}

function Goals() {
  return (
    <Panel title="Metas do mês">
      <div className="goals">
        {goalsList.map((g, i) => (
          <motion.div key={g.t} className="goal-ring" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: i * 0.08, duration: 0.6, ease }}>
            <svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="50" className="track" />
              <motion.circle cx="60" cy="60" r="50" className="val" initial={{ pathLength: 0 }} animate={{ pathLength: g.v / 100 }} transition={{ delay: 0.2 + i * 0.1, duration: 1.4, ease }} /></svg>
            <strong>{g.v}%</strong><span>{g.t}</span>
          </motion.div>
        ))}
      </div>
    </Panel>
  )
}

function Reports() {
  const max = Math.max(...monthly)
  const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']
  return (
    <Panel title="Receita por mês (mil MZN)">
      <div className="bars">
        {monthly.map((v, i) => (
          <div key={i} className="bar"><motion.i initial={{ scaleY: 0 }} animate={{ scaleY: v / max }} transition={{ delay: i * 0.05, duration: 0.9, ease }} /><small>{months[i]}</small><b>{v}</b></div>
        ))}
      </div>
    </Panel>
  )
}

function Settings({ motionOn, setMotionOn }: { motionOn: boolean; setMotionOn: (v: boolean) => void }) {
  const [n, setN] = useState(true)
  const T = ({ on, set, label, d }: { on: boolean; set: (v: boolean) => void; label: string; d: string }) => (
    <label className="toggle"><span className="kt"><b>{label}</b><small>{d}</small></span>
      <button type="button" role="switch" aria-checked={on} onClick={() => set(!on)} className={on ? 'on' : ''}><motion.i layout transition={{ type: 'spring', stiffness: 500, damping: 30 }} /></button>
    </label>
  )
  return (
    <Panel title="Ajustes">
      <div className="toggles">
        <T on={motionOn} set={setMotionOn} label="Fundo animado" d="Desligue para economizar bateria." />
        <T on={n} set={setN} label="Notificações de alertas" d="Avisos de faturas, estoque e metas." />
      </div>
    </Panel>
  )
}

export default function Dashboard({ onLogout }: { onLogout: () => void }) {
  const [section, setSection] = useState<Section>('overview')
  const [me, setMe] = useState(session.get())
  const [orgList, setOrgList] = useState<Org[]>([])
  useEffect(() => { orgs.list().then(setOrgList).catch(() => setOrgList([])) }, [])
  const switchOrg = (id: string) => orgs.switch(id).then(setMe).catch(() => undefined)
  const [range, setRange] = useState<Range>('7d')
  const [done, setDone] = useState<string[]>([])
  const [bgOn, setBgOn] = useState(true)
  const [dir, setDir] = useState(1)
  const industry = (() => { try { return JSON.parse(localStorage.getItem('agz-onb') || '{}').industry || 'build' } catch { return 'build' } })()
  const go = (s: Section) => { setDir(items.findIndex((i) => i.id === s) > items.findIndex((i) => i.id === section) ? 1 : -1); setSection(s) }

  return (
    <motion.div className="dash" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, scale: 0.97, filter: 'blur(12px)' }} transition={{ duration: 0.7, ease }}>
      <div className="dash-bg" aria-hidden>{bgOn && <AuroraCanvas dpr={0.5} className="blurred" />}<div className="dash-bg-shade" /></div>
      <div className="dash-wrap">
        <Sidebar value={section} onChange={go} badge={alerts.length - done.length} />
        <motion.div className="glass"
          initial={{ opacity: 0, scale: 0.95, rotateX: 8, filter: 'blur(16px)' }}
          animate={{ opacity: 1, scale: 1, rotateX: 0, filter: 'blur(0px)' }}
          transition={{ duration: 1.1, ease }}>
          <header className="dash-top">
            <Logo light />
            <div className="who"><span className="av">{(me?.user.name ?? '?').charAt(0).toUpperCase()}</span><span>{me?.user.name ?? 'NÃO DISPONÍVEL'}</span>
              {orgList.length > 1 ? (
                <select aria-label="Organização" value={me?.tenant.id} onChange={(e) => switchOrg(e.target.value)}>{orgList.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
              ) : <span className="pj-muted">{me?.tenant.name}</span>}<button type="button" onClick={onLogout}>Sair</button></div>
          </header>
          <AnimatePresence mode="wait" custom={dir}>
            <motion.div key={section} custom={dir}
              initial={{ opacity: 0, y: dir * 30, filter: 'blur(10px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              exit={{ opacity: 0, y: dir * -30, filter: 'blur(10px)', transition: { duration: 0.28 } }} transition={{ duration: 0.6, ease }}>
              {section === 'overview' && <Overview range={range} setRange={setRange} industry={industry} />}
              {section === 'projects' && <Projects tenantKey={me?.tenant.id ?? ''} />}
              {section === 'alerts' && <Alerts done={done} toggle={(t) => setDone((d) => d.includes(t) ? d.filter((x) => x !== t) : [...d, t])} />}
              {section === 'goals' && <Goals />}
              {section === 'reports' && <Reports />}
              {section === 'settings' && <Settings motionOn={bgOn} setMotionOn={setBgOn} />}
            </motion.div>
          </AnimatePresence>
        </motion.div>
      </div>
    </motion.div>
  )
}
