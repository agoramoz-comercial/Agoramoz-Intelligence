import { auth, ApiError } from '../lib/api'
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
  'Português (BR)': { ue: 'E-mail ou usuário', up: 'Digite seu e-mail ou usuário', bad: 'Usuário ou senha incorretos.',  sh: 'Crie sua conta', ss: 'Comece grátis em menos de um minuto.', nm: 'Nome completo', nmp: 'Digite seu nome', co: 'Empresa', cop: 'Nome da sua empresa', coe: 'Digite o nome da empresa.', net: 'Sem ligação ao servidor. Tente novamente.', lim: 'Demasiadas tentativas. Aguarde 15 minutos.', dup: 'Não foi possível criar a conta. Tente entrar ou redefinir a senha.', ne: 'Digite seu nome.', cp: 'Confirmar senha', cpp: 'Repita sua senha', ce: 'As senhas não coincidem.', sb: 'Criar conta', sok: 'Conta criada', ha: 'Já tem uma conta?', li: 'Entrar', fh: 'Redefinir senha', fs: 'Enviaremos um link para você criar uma nova senha.', fb: 'Enviar link', fok: 'Verifique seu e-mail', fd: 'Se existir uma conta com esse e-mail, o link de redefinição chegará em alguns minutos.', bk: 'Voltar para o login', st: ['Fraca','Média','Forte'],  h: 'Bem-vindo(a) de volta', s: 'Acesse sua conta para continuar na Agoramoz.', e: 'E-mail', ep: 'Digite seu e-mail', p: 'Senha', pp: 'Digite sua senha', r: 'Lembrar-me por 30 dias', f: 'Esqueceu sua senha?', b: 'Entrar na conta', o: 'Ou continue com', g: 'Entrar com o Google', n: 'Não tem uma conta?', c: 'Cadastre-se gratuitamente', t: 'Conexão segura e criptografada (TLS)', ee: 'Digite um e-mail válido, como nome@empresa.com.', pe: 'A senha precisa de 8+ caracteres, com letras e números.', ok: 'Conta acessada' },
  'English': { ue: 'Email or username', up: 'Enter your email or username', bad: 'Incorrect username or password.',  sh: 'Create your account', ss: 'Get started free in under a minute.', nm: 'Full name', nmp: 'Enter your name', co: 'Company', cop: 'Your company name', coe: 'Enter your company name.', net: 'Cannot reach the server. Try again.', lim: 'Too many attempts. Wait 15 minutes.', dup: 'Could not create the account. Try signing in or resetting your password.', ne: 'Enter your name.', cp: 'Confirm password', cpp: 'Repeat your password', ce: 'Passwords do not match.', sb: 'Create account', sok: 'Account created', ha: 'Already have an account?', li: 'Sign in', fh: 'Reset password', fs: "We'll send you a link to create a new password.", fb: 'Send link', fok: 'Check your email', fd: 'If an account exists for that email, the reset link will arrive in a few minutes.', bk: 'Back to sign in', st: ['Weak','Fair','Strong'],  h: 'Welcome back', s: 'Sign in to your account to continue on Agoramoz.', e: 'Email', ep: 'Enter your email', p: 'Password', pp: 'Enter your password', r: 'Remember me for 30 days', f: 'Forgot your password?', b: 'Sign in', o: 'Or continue with', g: 'Sign in with Google', n: "Don't have an account?", c: 'Sign up for free', t: 'Secure, encrypted connection (TLS)', ee: 'Enter a valid email, like name@company.com.', pe: 'Password needs 8+ characters, with letters and numbers.', ok: 'Signed in' },
  'Français': { ue: 'E-mail ou identifiant', up: 'Saisissez votre e-mail ou identifiant', bad: 'Identifiant ou mot de passe incorrect.',  sh: 'Créez votre compte', ss: 'Commencez gratuitement en moins d’une minute.', nm: 'Nom complet', nmp: 'Saisissez votre nom', co: 'Entreprise', cop: 'Nom de votre entreprise', coe: 'Saisissez le nom de l’entreprise.', net: 'Serveur injoignable. Réessayez.', lim: 'Trop de tentatives. Attendez 15 minutes.', dup: 'Impossible de créer le compte. Connectez-vous ou réinitialisez le mot de passe.', ne: 'Saisissez votre nom.', cp: 'Confirmer le mot de passe', cpp: 'Répétez le mot de passe', ce: 'Les mots de passe ne correspondent pas.', sb: 'Créer un compte', sok: 'Compte créé', ha: 'Déjà un compte ?', li: 'Se connecter', fh: 'Réinitialiser le mot de passe', fs: 'Nous vous enverrons un lien pour créer un nouveau mot de passe.', fb: 'Envoyer le lien', fok: 'Vérifiez votre e-mail', fd: 'Si un compte existe pour cet e-mail, le lien arrivera dans quelques minutes.', bk: 'Retour à la connexion', st: ['Faible','Moyen','Fort'],  h: 'Bon retour', s: 'Connectez-vous pour continuer sur Agoramoz.', e: 'E-mail', ep: 'Saisissez votre e-mail', p: 'Mot de passe', pp: 'Saisissez votre mot de passe', r: 'Se souvenir de moi 30 jours', f: 'Mot de passe oublié ?', b: 'Se connecter', o: 'Ou continuer avec', g: 'Continuer avec Google', n: 'Pas de compte ?', c: 'Inscrivez-vous gratuitement', t: 'Connexion sécurisée et chiffrée (TLS)', ee: 'Saisissez un e-mail valide.', pe: '8 caractères min., lettres et chiffres.', ok: 'Connecté' },
}
type Lang = keyof typeof T
type View = 'login' | 'signup' | 'forgot'
type Tx = (typeof T)[Lang]
const viewV: Variants = {
  hidden: { opacity: 0, x: 40, filter: 'blur(8px)' },
  show: { opacity: 1, x: 0, filter: 'blur(0px)', transition: { duration: 0.55, ease, staggerChildren: 0.06 } },
  exit: { opacity: 0, x: -40, filter: 'blur(8px)', transition: { duration: 0.3, ease } },
}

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

export default function LoginForm({ onSuccess }: { onSuccess?: () => void }) {
  const [lang, setLang] = useState<Lang>('Português (BR)')
  const [open, setOpen] = useState(false)
  const [show, setShow] = useState(false)
  const [email, setEmail] = useState('')
  const [pass, setPass] = useState('')
  const [errs, setErrs] = useState<{ e?: string; p?: string }>({})
  const [state, setState] = useState<'idle' | 'loading' | 'done'>('idle')
  const shake = useAnimationControls()
  const [view, setView] = useState<View>('login')
  const t = T[lang]

  const submit = async (ev: FormEvent) => {
    ev.preventDefault()
    const n = {
      e: email.trim() ? undefined : t.ee,
      p: pass ? undefined : t.pe,
    }
    setErrs(n)
    const bad = () => shake.start({ x: [0, -10, 10, -6, 6, 0], transition: { duration: 0.45 } })
    if (n.e || n.p) { bad(); return }
    setState('loading')
    try {
      const id = email.trim()
      await auth.login(id.includes('@') ? id : `${id.toLowerCase()}@demo.agoramoz.app`, pass)
    } catch (e) {
      const code = e instanceof ApiError ? e.code : ''
      setState('idle'); setErrs({ p: code === 'NETWORK' ? t.net : code === 'TOO_MANY_ATTEMPTS' ? t.lim : t.bad }); bad(); return
    }
    setState('done')
    setTimeout(() => onSuccess?.(), 700)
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

      <AnimatePresence mode="wait" initial={false}>
      {view === 'login' && (
      <motion.div key="login" className="view" variants={viewV} initial="hidden" animate="show" exit="exit">
      <AnimatePresence mode="wait">
        <motion.div key={lang} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.3 }}>
          <h1>{t.h}</h1>
          <p className="sub">{t.s}</p>
        </motion.div>
      </AnimatePresence>

      <motion.form onSubmit={submit} animate={shake} noValidate>
        <Field label={t.ue} icon={I.mail} error={errs.e}>
          <input type="text" autoComplete="username" placeholder={t.up} value={email} onChange={(e) => setEmail(e.target.value)} />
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
          <button type="button" className="u link" onClick={() => setView('forgot')}>{t.f}</button>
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
      <motion.p variants={item} className="signup">{t.n} <button type="button" className="u link" onClick={() => setView('signup')}>{t.c}</button></motion.p>
      </motion.div>)}
      {view === 'signup' && <SignupView key="signup" t={t} go={setView} onSuccess={onSuccess} />}
      {view === 'forgot' && <ForgotView key="forgot" t={t} go={setView} />}
      </AnimatePresence>
      <motion.p variants={item} className="tls"><span className="ico">{I.shield}</span>{t.t}</motion.p>
    </motion.section>
  )
}

const emailOk = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

function Submit({ state, label, ok }: { state: 'idle' | 'loading' | 'done'; label: string; ok: string }) {
  return (
    <motion.button variants={item} whileHover={{ y: -2 }} whileTap={{ scale: 0.97 }} transition={{ type: 'spring', stiffness: 400, damping: 22 }} className="primary" disabled={state !== 'idle'}>
      <span className="sweep" />
      <AnimatePresence mode="wait" initial={false}>
        {state === 'idle' && <motion.span key="i" className="lbl" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>{label}<svg className="arrow" viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg></motion.span>}
        {state === 'loading' && <motion.span key="l" className="spin" initial={{ opacity: 0, scale: 0.5 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} />}
        {state === 'done' && <motion.span key="d" className="lbl" initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>
          <svg viewBox="0 0 24 24" className="arrow"><motion.path d="m5 12 5 5 9-10" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} /></svg>{ok}</motion.span>}
      </AnimatePresence>
    </motion.button>
  )
}

function Back({ t, go }: { t: Tx; go: (v: View) => void }) {
  return (
    <motion.button variants={item} type="button" className="back" onClick={() => go('login')}>
      <svg viewBox="0 0 24 24"><path d="M19 12H5M11 18l-6-6 6-6"/></svg>{t.bk}
    </motion.button>
  )
}

function SignupView({ t, go, onSuccess }: { t: Tx; go: (v: View) => void; onSuccess?: () => void }) {
  const [f, setF] = useState({ n: '', co: '', e: '', p: '', c: '' })
  const [errs, setErrs] = useState<Record<string, string | undefined>>({})
  const [state, setState] = useState<'idle' | 'loading' | 'done'>('idle')
  const shake = useAnimationControls()
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  const score = Math.min(3, (f.p.length >= 6 ? 1 : 0) + (/[A-Z]/.test(f.p) && /[a-z]/.test(f.p) ? 1 : 0) + (/[\d\W]/.test(f.p) && f.p.length >= 8 ? 1 : 0))
  const submit = async (ev: FormEvent) => {
    ev.preventDefault()
    const n: Record<string, string | undefined> = { n: f.n.trim().length >= 2 ? undefined : t.ne, co: f.co.trim().length >= 2 ? undefined : t.coe, e: emailOk(f.e) ? undefined : t.ee, p: f.p.length >= 8 && /[A-Za-z]/.test(f.p) && /[^A-Za-z]/.test(f.p) ? undefined : t.pe, c: f.c === f.p ? undefined : t.ce }
    setErrs(n)
    if (Object.values(n).some(Boolean)) { shake.start({ x: [0, -10, 10, -6, 6, 0], transition: { duration: 0.45 } }); return }
    setState('loading')
    try {
      await auth.signup({ name: f.n.trim(), company: f.co.trim(), email: f.e.trim(), password: f.p })
    } catch (e) {
      const code = e instanceof ApiError ? e.code : ''
      setState('idle')
      setErrs(code === 'NETWORK' ? { e: t.net } : code === 'VALIDATION_FAILED' ? { p: t.pe } : { e: t.dup })
      shake.start({ x: [0, -10, 10, -6, 6, 0], transition: { duration: 0.45 } }); return
    }
    setState('done'); await wait(600); onSuccess?.()
  }
  return (
    <motion.div className="view" variants={viewV} initial="hidden" animate="show" exit="exit">
      <Back t={t} go={go} />
      <motion.h1 variants={item}>{t.sh}</motion.h1>
      <motion.p variants={item} className="sub">{t.ss}</motion.p>
      <motion.form onSubmit={submit} animate={shake} noValidate className="compact">
        <Field label={t.nm} icon={<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>} error={errs.n}>
          <input autoComplete="name" placeholder={t.nmp} value={f.n} onChange={set('n')} />
        </Field>
        <Field label={t.co} icon={<svg viewBox="0 0 24 24"><path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-5h6v5"/></svg>} error={errs.co}>
          <input autoComplete="organization" placeholder={t.cop} value={f.co} onChange={set('co')} />
        </Field>
        <Field label={t.e} icon={I.mail} error={errs.e}>
          <input type="email" autoComplete="email" placeholder={t.ep} value={f.e} onChange={set('e')} />
        </Field>
        <Field label={t.p} icon={I.lock} error={errs.p}>
          <input type="password" autoComplete="new-password" placeholder={t.pp} value={f.p} onChange={set('p')} />
        </Field>
        <motion.div variants={item} className="meter" aria-live="polite">
          {[0, 1, 2].map((i) => <span key={i}><motion.i initial={false} animate={{ scaleX: score > i ? 1 : 0 }} transition={{ type: 'spring', stiffness: 200, damping: 20 }} className={`s${score}`} /></span>)}
          <small>{f.p && t.st[Math.max(0, score - 1)]}</small>
        </motion.div>
        <Field label={t.cp} icon={I.lock} error={errs.c}>
          <input type="password" autoComplete="new-password" placeholder={t.cpp} value={f.c} onChange={set('c')} />
        </Field>
        <Submit state={state} label={t.sb} ok={t.sok} />
      </motion.form>
      <motion.p variants={item} className="signup">{t.ha} <button type="button" className="u link" onClick={() => go('login')}>{t.li}</button></motion.p>
    </motion.div>
  )
}

function ForgotView({ t, go }: { t: Tx; go: (v: View) => void }) {
  const [email, setEmail] = useState('')
  const [err, setErr] = useState<string>()
  const [state, setState] = useState<'idle' | 'loading' | 'done'>('idle')
  const [sent, setSent] = useState(false)
  const shake = useAnimationControls()
  const submit = async (ev: FormEvent) => {
    ev.preventDefault()
    if (!emailOk(email)) { setErr(t.ee); shake.start({ x: [0, -10, 10, -6, 6, 0], transition: { duration: 0.45 } }); return }
    setErr(undefined); setState('loading'); try { await auth.forgot(email.trim()) } catch { setState('idle'); setErr(t.net); return } setState('done'); await wait(700); setSent(true)
  }
  return (
    <motion.div className="view" variants={viewV} initial="hidden" animate="show" exit="exit">
      <Back t={t} go={go} />
      <AnimatePresence mode="wait">
        {!sent ? (
          <motion.div key="form" exit={{ opacity: 0, scale: 0.96, filter: 'blur(6px)' }}>
            <motion.h1 variants={item}>{t.fh}</motion.h1>
            <motion.p variants={item} className="sub">{t.fs}</motion.p>
            <motion.form onSubmit={submit} animate={shake} noValidate>
              <Field label={t.e} icon={I.mail} error={err}>
                <input type="email" autoComplete="email" placeholder={t.ep} value={email} onChange={(e) => setEmail(e.target.value)} />
              </Field>
              <div style={{ height: 18 }} />
              <Submit state={state} label={t.fb} ok={t.fok} />
            </motion.form>
          </motion.div>
        ) : (
          <motion.div key="sent" className="sent" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease }}>
            <motion.div className="mailbadge" initial={{ scale: 0, rotate: -20 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 14, delay: 0.1 }}>
              {I.mail}
            </motion.div>
            <h1>{t.fok}</h1>
            <p className="sub">{t.fd}</p>
            <p className="sent-to">{email}</p>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}
