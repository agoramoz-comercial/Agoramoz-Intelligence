export default function Logo({ light = false }: { light?: boolean }) {
  const ink = light ? '#fff' : '#0d0d12'
  return (
    <div className="logo" style={{ color: ink }}>
      <svg width="74" height="42" viewBox="0 0 74 42" aria-hidden>
        <path d="M2 13h12M2 21h16M2 29h12" stroke="#14b34a" strokeWidth="3.4" strokeLinecap="round" />
        <path d="M14 13 l8 8 -8 8" stroke="#ffb000" strokeWidth="3.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M30 6 C 24 14 24 28 30 36" stroke="#e53912" strokeWidth="4" fill="none" strokeLinecap="round" />
        <rect x="34" y="5" width="5" height="32" rx="2" fill={ink} />
        <circle cx="55" cy="21" r="13" stroke={ink} strokeWidth="5.5" fill="none" />
      </svg>
      <span>Agoramoz</span>
    </div>
  )
}
