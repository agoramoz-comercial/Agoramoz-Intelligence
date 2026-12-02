import { useState, type FormEvent, type ReactNode } from 'react'
import { motion, AnimatePresence, useAnimationControls, type Variants } from 'framer-motion'
import Logo from './Logo'

const ease = [0.16, 1, 0.3, 1] as const
const list: Variants = { show: { transition: { staggerChildren: 0.07, delayChildren: 0.35 } } }
const item: Variants = {
  hidden: { opacity: 0, y: 18, filter: 'blur(6px)' },
  show: { opacity: 1, y: 0, filter: 'blur(0px)', transition: { duration: 0.7, ease } },
}

const T = {
  'Português (BR)': { h: 'Bem-vindo(a) de volta', s: 'Acesse sua conta para continuar na Agoramoz.', e: 'E-mail', ep: 'Digite seu e-mail', p: 'Senha', pp: 'Digite sua senha', r: 'Lembrar-me por 30 dias', f: 'Esqueceu sua senha?', b: 'Entrar na conta', o: 'Ou continue com', g: 'Entrar com o Google', n: 'Não tem uma conta?', c: 'Cadastre-se gratuitamente', t: 'Conexão segura e criptografada (TLS)', ee: 'Digite um e-mail válido, como nome@empresa.com.', pe: 'A senha precisa ter pelo menos 6 caracteres.', ok: 'Conta acessada' },
  'English': { h: 'Welcome back', s: 'Sign in to your account to continue on Agoramoz.', e: 'Email', ep: 'Enter your email', p: 'Password', pp: 'Enter your password', r: 'Remember me for 30 days', f: 'Forgot your password?', b: 'Sign in', o: 'Or continue with', g: 'Sign in with Google', n: "Don't have an account?", c: 'Sign up for free', t: 'Secure, encrypted connection (TLS)', ee: 'Enter a valid email, like name@company.com.', pe: 'Password must be at least 6 characters.', ok: 'Signed in' },
  'Français': { h: 'Bon retour', s: 'Connectez-vous pour continuer sur Agoramoz.', e: 'E-mail', ep: 'Saisissez votre e-mail', p: 'Mot de passe', pp: 'Saisissez votre mot de passe', r: 'Se souvenir de moi 30 jours', f: 'Mot de passe oublié ?', b: 'Se connecter', o: 'Ou continuer avec', g: 'Continuer avec Google', n: 'Pas de compte ?', c: 'Inscrivez-vous gratuitement', t: 'Connexion sécurisée et chiffrée (TLS)', ee: 'Saisissez un e-mail valide.', pe: 'Au moins 6 caractères.', ok: 'Connecté' },
}
type Lang = keyof typeof T

const I = {
  mail: <svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m4 7 8 6 8-6"/></svg>,
  lock: <svg viewBox="0 0 24 24"><rect x="4.5" y="10" width="15" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><path d="M12 14.5v2.5"/></svg>,
  globe: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/></svg>,
  shield: <svg viewBox="0 0 24 24"><path d="M12 3 5 6v6c0 4.5 3 7.8 7 9 4-1.2 7-4.5 7-9V6z"/><path d="m9 12 2 2 4-4"/></svg>,
}

function Field({ label, icon, error, children }: { label: string; icon: ReactNode; error?: string; children: ReactNode }) {
  return (
    <motion.label variants={item} className="field">
      <span className="label">{label}</span>
      <div className={`input ${error ? 'has-error' : ''}`}>
        <span className="ico">{icon}</span>
        {children}
      </div>
      <AnimatePresence>
        {error && (
          <motion.span className="err" initial={{ opacity: 0, height: 0, y: -4 }} animate={{ opacity: 1, height: 'auto', y: 0 }} exit={{ opacity: 0, height: 0 }}>
            {error}
          </motion.span>
        )}
      </AnimatePresence>
    </motion.label>
  )
}

export default function LoginForm() {
  const [lang, setLang] = useState<Lang>('Português (BR)')
  const [open, setOpen] = useState(false)
  const [show, setShow] = useState(false)
  const [email, setEmail] = useState('')
  const [pass, setPass] = useState('')
  const [errs, setErrs] = useState<{ e?: string; p?: string }>({})
  const [state, setState] = useState<'idle' | 'loading' | 'done'>('idle')
  const shake = useAnimationControls()
  const t = T[lang]

  const submit = async (ev: FormEvent) => {
    ev.preventDefault()
    const n = {
      e: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? undefined : t.ee,
      p: pass.length >= 6 ? undefined : t.pe,
    }
    setErrs(n)
    if (n.e || n.p) { shake.start({ x: [0, -10, 10, -6, 6, 0], transition: { duration: 0.45 } }); return }
    setState('loading')
    await new Promise((r) => setTimeout(r, 1400))
    setState('done')
    setTimeout(() => setState('idle'), 2200)
  }

  return (
    <motion.section className="left" variants={list} initial="hidden" animate="show">
      <motion.header variants={item} className="top">
        <Logo />
        <div className="lang">
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}>
            <span className="ico">{I.globe}</span>{lang}
            <motion.svg animate={{ rotate: open ? 180 : 0 }} viewBox="0 0 24 24" className="chev"><path d="m6 9 6 6 6-6"/></motion.svg>
          </button>
          <AnimatePresence>
            {open && (
              <motion.ul initial={{ opacity: 0, y: -8, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8, scale: 0.96 }} transition={{ duration: 0.22, ease }}>
                {(Object.keys(T) as Lang[]).map((l) => (
                  <li key={l}><button type="button" className={l === lang ? 'on' : ''} onClick={() => { setLang(l); setOpen(false); setErrs({}) }}>{l}</button></li>
                ))}
              </motion.ul>
            )}
          </AnimatePresence>
        </div>
      </motion.header>
      <motion.hr variants={item} />

      <AnimatePresence mode="wait">
        <motion.div key={lang} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.3 }}>
          <h1>{t.h}</h1>
          <p className="sub">{t.s}</p>
        </motion.div>
      </AnimatePresence>

      <motion.form onSubmit={submit} animate={shake} noValidate>
        <Field label={t.e} icon={I.mail} error={errs.e}>
          <input type="email" autoComplete="email" placeholder={t.ep} value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label={t.p} icon={I.lock} error={errs.p}>
          <input type={show ? 'text' : 'password'} autoComplete="current-password" placeholder={t.pp} value={pass} onChange={(e) => setPass(e.target.value)} />
          <button type="button" className="eye" onClick={() => setShow(!show)} aria-label={show ? 'Ocultar senha' : 'Mostrar senha'}>
            <svg viewBox="0 0 24 24"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/>
              <motion.path d="M4 4l16 16" initial={false} animate={{ pathLength: show ? 0 : 1, opacity: show ? 0 : 1 }} transition={{ duration: 0.3 }} />
            </svg>
          </button>
        </Field>

        <motion.div variants={item} className="row">
          <label className="check"><input type="checkbox" /><span className="box"><svg viewBox="0 0 24 24"><path d="m5 12 5 5 9-10"/></svg></span>{t.r}</label>
          <a href="#" className="u">{t.f}</a>
        </motion.div>

        <motion.button variants={item} whileHover={{ y: -2 }} whileTap={{ scale: 0.97 }} transition={{ type: 'spring', stiffness: 400, damping: 22 }} className="primary" disabled={state !== 'idle'}>
          <span className="sweep" />
          <AnimatePresence mode="wait" initial={false}>
            {state === 'idle' && <motion.span key="i" className="lbl" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>{t.b}<svg className="arrow" viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg></motion.span>}
            {state === 'loading' && <motion.span key="l" className="spin" initial={{ opacity: 0, scale: 0.5 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} />}
            {state === 'done' && <motion.span key="d" className="lbl" initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>
              <svg viewBox="0 0 24 24" className="arrow"><motion.path d="m5 12 5 5 9-10" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} /></svg>{t.ok}</motion.span>}
          </AnimatePresence>
        </motion.button>
      </motion.form>

      <motion.div variants={item} className="or"><span>{t.o}</span></motion.div>
      <motion.button variants={item} whileHover={{ y: -2 }} whileTap={{ scale: 0.98 }} type="button" className="google">
        <svg viewBox="0 0 48 48" width="34" height="34"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
        {t.g}
      </motion.button>
      <motion.p variants={item} className="signup">{t.n} <a href="#" className="u">{t.c}</a></motion.p>
      <motion.p variants={item} className="tls"><span className="ico">{I.shield}</span>{t.t}</motion.p>
    </motion.section>
  )
}
