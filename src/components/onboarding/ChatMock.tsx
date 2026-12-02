import { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { industries } from './data'

const ease = [0.16, 1, 0.3, 1] as const
const Bot = () => <span className="bot"><svg viewBox="0 0 24 24"><path d="M7 6v12"/><circle cx="14.5" cy="12" r="4.5"/></svg></span>
const Act = () => (
  <span className="acts">
    <svg viewBox="0 0 24 24"><path d="M7 11v9H4v-9zM7 11l4-7a2 2 0 0 1 3 2l-1 4h5a2 2 0 0 1 2 2.3l-1.2 6A2 2 0 0 1 16.8 20H7"/></svg>
    <svg viewBox="0 0 24 24" style={{ transform: 'scaleY(-1)' }}><path d="M7 11v9H4v-9zM7 11l4-7a2 2 0 0 1 3 2l-1 4h5a2 2 0 0 1 2 2.3l-1.2 6A2 2 0 0 1 16.8 20H7"/></svg>
    <svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>
  </span>
)
const msg = { initial: { opacity: 0, y: 24, scale: 0.96, filter: 'blur(6px)' }, animate: { opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }, transition: { duration: 0.6, ease } }
const bars = [['Ideação', 100], ['Marketing', 82], ['Finanças', 28], ['Desenvolvimento', 0]] as const
const wave = Array.from({ length: 34 }, (_, i) => 0.25 + Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6)) * 0.75)

export default function ChatMock({ industry }: { industry: string }) {
  const ind = industries.find((i) => i.id === industry) ?? industries[1]
  const [step, setStep] = useState(0)
  useEffect(() => { setStep(0) }, [industry])
  useEffect(() => {
    const id = setTimeout(() => setStep((s) => (s >= 7 ? 0 : s + 1)), step === 7 ? 3500 : step === 0 ? 600 : 1300)
    return () => clearTimeout(id)
  }, [step])

  return (
    <div className="phone">
      <div className="phone-head">
        <div className="ph-title">
          <svg viewBox="0 0 24 24"><path d="M19 12H5M11 18l-6-6 6-6"/></svg>
          <AnimatePresence mode="wait"><motion.span key={ind.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>{ind.project} – 46%</motion.span></AnimatePresence>
          <svg viewBox="0 0 24 24" className="dots"><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg>
        </div>
        <div className="ph-bars">
          {bars.map(([l, v], i) => (
            <div key={l}><small>{l} – {v}%</small><span><motion.i initial={{ scaleX: 0 }} animate={{ scaleX: v / 100 }} transition={{ delay: 0.4 + i * 0.15, duration: 1.2, ease }} className={v > 50 ? 'ok' : 'warn'} /></span></div>
          ))}
        </div>
      </div>
      <div className="ph-body">
        <AnimatePresence>
          {step >= 1 && (
            <motion.div key={'a' + ind.id} className="m bot-m" {...msg} exit={{ opacity: 0 }}>
              <Bot />
              <div className="bubble">
                <p>Escolha um tema para o plano de conteúdo:</p>
                {ind.topics.map((tp, i) => (
                  <motion.div key={tp} className={`opt ${step >= 2 && i === 1 ? 'pick' : ''}`} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.15 + i * 0.1 }}>
                    {tp}
                    {step >= 2 && i === 1 && <motion.svg initial={{ scale: 0 }} animate={{ scale: 1 }} viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="m8.5 12 2.5 2.5 4.5-5"/></motion.svg>}
                  </motion.div>
                ))}
              </div>
              <Act />
            </motion.div>
          )}
          {step >= 3 && (
            <motion.div key={'b' + ind.id} className="m me" {...msg} exit={{ opacity: 0 }}>
              <div className="audio">
                <svg viewBox="0 0 24 24" className="play"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>
                <span className="wave">{wave.map((h, i) => <motion.i key={i} animate={{ scaleY: [h, h * 0.4 + 0.2, h] }} transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.04 }} />)}</span>
                0:43
              </div>
            </motion.div>
          )}
          {step === 4 && <motion.div key="typing" className="m bot-m" {...msg} exit={{ opacity: 0, height: 0 }}><Bot /><div className="bubble typing"><i /><i /><i /></div></motion.div>}
          {step >= 5 && (
            <motion.div key={'c' + ind.id} className="m bot-m" {...msg} exit={{ opacity: 0 }}>
              <Bot />
              <div className="bubble"><p>Aqui estão algumas ideias de fotos:</p>
                <div className="pics"><span className="pic p1" /><span className="pic p2" /><span className="more">+8</span></div>
              </div>
              <Act />
            </motion.div>
          )}
          {step >= 6 && <motion.div key={'d' + ind.id} className="m me" {...msg} exit={{ opacity: 0 }}><div className="ask">{ind.ask}</div></motion.div>}
          {step >= 7 && <motion.div key={'e' + ind.id} className="m bot-m" {...msg} exit={{ opacity: 0 }}><Bot /><div className="bubble"><p>Montei um checklist com os próximos passos.</p></div><Act /></motion.div>}
        </AnimatePresence>
      </div>
    </div>
  )
}
