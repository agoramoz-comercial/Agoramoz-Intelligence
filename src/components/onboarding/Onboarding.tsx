import { useEffect, useMemo, useState } from 'react'
import { motion, AnimatePresence, type Variants } from 'framer-motion'
import Logo from '../Logo'
import AuroraCanvas from '../AuroraCanvas'
import ChatMock from './ChatMock'
import { industries, sizes, goals, channels } from './data'

const ease = [0.16, 1, 0.3, 1] as const
const STEPS = 6
type S = { step: number; industry: string; size: string; goal: string; channels: string[]; invites: string[] }
const init: S = { step: 0, industry: '', size: '', goal: '', channels: [], invites: [] }
const load = (): S => { try { return { ...init, ...JSON.parse(localStorage.getItem('agz-onb') || '{}') } } catch { return init } }

const page: Variants = {
  enter: (d: number) => ({ opacity: 0, x: d * 50, filter: 'blur(10px)' }),
  show: { opacity: 1, x: 0, filter: 'blur(0px)', transition: { duration: 0.6, ease, staggerChildren: 0.045, delayChildren: 0.08 } },
  exit: (d: number) => ({ opacity: 0, x: d * -50, filter: 'blur(10px)', transition: { duration: 0.3, ease } }),
}
const it: Variants = { enter: { opacity: 0, y: 16, scale: 0.97 }, show: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.5, ease } } }

const copy = [
  { h: 'Escolha seu setor', p: 'Assim suas recomendações ficam mais precisas.' },
  { h: 'Tamanho da equipe', p: 'Quantas pessoas trabalham com você hoje?' },
  { h: 'Seu principal objetivo', p: 'Vamos priorizar o que mais importa agora.' },
  { h: 'Onde você está presente', p: 'Selecione todos os canais que usa.' },
  { h: 'Convide sua equipe', p: 'Trabalhe junto desde o primeiro dia. Você pode pular esta etapa.' },
  { h: 'Tudo pronto', p: 'Seu espaço na Agoramoz foi configurado.' },
]

function Confetti() {
  const bits = useMemo(() => Array.from({ length: 46 }, (_, i) => ({
    x: (Math.random() - 0.5) * 700, y: -Math.random() * 380 - 80, r: Math.random() * 720 - 360,
    c: ['#16b84e', '#ffb800', '#ff3b1f', '#fff'][i % 4], d: Math.random() * 0.3, w: 6 + Math.random() * 6,
  })), [])
  return (
    <div className="confetti" aria-hidden>
      {bits.map((b, i) => (
        <motion.i key={i} style={{ background: b.c, width: b.w, height: b.w * 0.45 }}
          initial={{ x: 0, y: 0, opacity: 1, rotate: 0 }}
          animate={{ x: b.x, y: [0, b.y, b.y + 520], rotate: b.r, opacity: [1, 1, 0] }}
          transition={{ duration: 2.4, delay: b.d, ease: [0.2, 0.7, 0.4, 1] }} />
      ))}
    </div>
  )
}

export default function Onboarding({ onLogout, onFinish }: { onLogout: () => void; onFinish: () => void }) {
  const [s, setS] = useState<S>(load)
  const [dir, setDir] = useState(1)
  const [mail, setMail] = useState('')
  useEffect(() => { try { localStorage.setItem('agz-onb', JSON.stringify(s)) } catch { /* ignore */ } }, [s])
  const up = (p: Partial<S>) => setS((o) => ({ ...o, ...p }))
  const ok = [!!s.industry, !!s.size, !!s.goal, s.channels.length > 0, true, true][s.step]
  const nav = (d: number) => { setDir(d); up({ step: Math.max(0, Math.min(STEPS - 1, s.step + d)) }) }
  const addMail = () => {
    const v = mail.trim()
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && !s.invites.includes(v)) { up({ invites: [...s.invites, v] }); setMail('') }
  }
  const ind = industries.find((i) => i.id === s.industry)

  return (
    <motion.div className="card onb"
      initial={{ opacity: 0, scale: 1.04, filter: 'blur(14px)' }}
      animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
      exit={{ opacity: 0, scale: 0.96, filter: 'blur(14px)' }}
      transition={{ duration: 0.9, ease }}>
      <section className="onb-left">
        <div className="beam" aria-hidden />
        <header className="onb-top">
          <Logo light />
          <nav><a href="#">Precisa de ajuda?</a><button type="button" onClick={onLogout}>Sair</button></nav>
        </header>
        <div className="progress" role="progressbar" aria-valuemin={1} aria-valuemax={STEPS} aria-valuenow={s.step + 1}>
          {Array.from({ length: STEPS }, (_, i) => (
            <span key={i}><motion.i initial={false} animate={{ scaleX: i <= s.step ? 1 : 0 }} transition={{ duration: 0.6, ease, delay: i === s.step ? 0.1 : 0 }} /></span>
          ))}
        </div>

        <div className="onb-stage">
          <AnimatePresence mode="wait" custom={dir}>
            <motion.div key={s.step} custom={dir} variants={page} initial="enter" animate="show" exit="exit" className="onb-page">
              <motion.h1 variants={it}>{copy[s.step].h}</motion.h1>
              <motion.p variants={it} className="onb-sub">{copy[s.step].p}</motion.p>

              {s.step === 0 && (
                <div className="grid3">
                  {industries.map((x) => {
                    const on = s.industry === x.id
                    return (
                      <motion.button key={x.id} variants={it} type="button" className={`tile-o ${on ? 'on' : ''}`} onClick={() => up({ industry: x.id })}
                        whileHover={{ y: -4 }} whileTap={{ scale: 0.96 }} aria-pressed={on}>
                        {on && <motion.span layoutId="sel" className="sel" transition={{ type: 'spring', stiffness: 380, damping: 32 }} />}
                        <span className="radio">{on && <motion.i layoutId="dot" />}</span>
                        <span className="ti">{x.icon}</span>
                        <span className="tl">{x.label}</span>
                      </motion.button>
                    )
                  })}
                </div>
              )}

              {s.step === 1 && (
                <div className="chips">
                  {sizes.map((x) => (
                    <motion.button key={x} variants={it} type="button" whileTap={{ scale: 0.95 }} className={`chip ${s.size === x ? 'on' : ''}`} onClick={() => up({ size: x })}>
                      {s.size === x && <motion.span layoutId="chip" className="sel" transition={{ type: 'spring', stiffness: 380, damping: 32 }} />}
                      <span>{x} {x.match(/\d/) ? 'pessoas' : ''}</span>
                    </motion.button>
                  ))}
                </div>
              )}

              {s.step === 2 && (
                <div className="grid2">
                  {goals.map((g) => (
                    <motion.button key={g.id} variants={it} type="button" whileHover={{ y: -4 }} whileTap={{ scale: 0.97 }} className={`tile-o goal ${s.goal === g.id ? 'on' : ''}`} onClick={() => up({ goal: g.id })}>
                      {s.goal === g.id && <motion.span layoutId="goal" className="sel" transition={{ type: 'spring', stiffness: 380, damping: 32 }} />}
                      <span className="radio">{s.goal === g.id && <motion.i layoutId="gdot" />}</span>
                      <span className="tl big">{g.label}</span><span className="td">{g.d}</span>
                    </motion.button>
                  ))}
                </div>
              )}

              {s.step === 3 && (
                <div className="chips">
                  {channels.map((c) => {
                    const on = s.channels.includes(c)
                    return (
                      <motion.button key={c} variants={it} type="button" whileTap={{ scale: 0.95 }} className={`chip ${on ? 'on' : ''}`} aria-pressed={on}
                        onClick={() => up({ channels: on ? s.channels.filter((x) => x !== c) : [...s.channels, c] })}>
                        <AnimatePresence>{on && <motion.span className="sel" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }} />}</AnimatePresence>
                        <span>{on ? '✓ ' : '+ '}{c}</span>
                      </motion.button>
                    )
                  })}
                </div>
              )}

              {s.step === 4 && (
                <motion.div variants={it}>
                  <form className="invite" onSubmit={(e) => { e.preventDefault(); addMail() }}>
                    <input type="email" placeholder="nome@empresa.com" value={mail} onChange={(e) => setMail(e.target.value)} aria-label="E-mail do convidado" />
                    <button type="submit">Adicionar</button>
                  </form>
                  <ul className="invites">
                    <AnimatePresence>
                      {s.invites.map((m) => (
                        <motion.li key={m} layout initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }}>
                          <span className="av">{m[0].toUpperCase()}</span>{m}
                          <button type="button" aria-label={`Remover ${m}`} onClick={() => up({ invites: s.invites.filter((x) => x !== m) })}>×</button>
                        </motion.li>
                      ))}
                    </AnimatePresence>
                  </ul>
                </motion.div>
              )}

              {s.step === 5 && (
                <motion.div variants={it} className="done">
                  <Confetti />
                  <motion.div className="badge" initial={{ scale: 0, rotate: -30 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 220, damping: 13, delay: 0.2 }}>
                    <svg viewBox="0 0 24 24"><motion.path d="m5 12 5 5 9-10" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ delay: 0.6, duration: 0.5 }} /></svg>
                  </motion.div>
                  <dl className="summary">
                    <div><dt>Setor</dt><dd>{ind?.label ?? '—'}</dd></div>
                    <div><dt>Equipe</dt><dd>{s.size || '—'}</dd></div>
                    <div><dt>Objetivo</dt><dd>{goals.find((g) => g.id === s.goal)?.label ?? '—'}</dd></div>
                    <div><dt>Canais</dt><dd>{s.channels.join(', ') || '—'}</dd></div>
                  </dl>
                </motion.div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        <footer className="onb-foot">
          <motion.button type="button" className="btn ghost" whileTap={{ scale: 0.96 }} onClick={() => (s.step === 0 ? onLogout() : nav(-1))}>Voltar</motion.button>
          <motion.button type="button" className="btn red" disabled={!ok} whileHover={ok ? { y: -2 } : undefined} whileTap={ok ? { scale: 0.96 } : undefined}
            onClick={() => (s.step === STEPS - 1 ? onFinish() : nav(1))}>
            <span className="sweep" />
            <span className="lbl">{s.step === STEPS - 1 ? 'Ir para o painel' : s.step === 4 && !s.invites.length ? 'Pular' : 'Próximo'}</span>
          </motion.button>
        </footer>
      </section>

      <section className="right onb-right">
        <AuroraCanvas />
        <div className="onb-hero">
          <motion.h2 initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5, duration: 0.8, ease }}>Assistente com IA</motion.h2>
          <motion.p initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.65, duration: 0.8, ease }}>
            Converse com o assistente para criar sua estratégia de marketing, com sugestões instantâneas de temas e ideias de fotos para o seu setor.
          </motion.p>
          <motion.div initial={{ opacity: 0, y: 60 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.8, duration: 1, ease }}>
            <ChatMock industry={s.industry || 'build'} />
          </motion.div>
        </div>
        {[['#ff6a1a', '16%', '18%'], ['#ffb800', '82%', '13%'], ['#16b84e', '92%', '55%'], ['#ff3b1f', '8%', '43%']].map(([c, x, y], i) => (
          <motion.span key={i} className="orb" style={{ background: c, left: x, top: y }} animate={{ y: [0, -14, 0], opacity: [0.7, 1, 0.7] }} transition={{ duration: 4 + i, repeat: Infinity, ease: 'easeInOut' }} />
        ))}
      </section>
    </motion.div>
  )
}
