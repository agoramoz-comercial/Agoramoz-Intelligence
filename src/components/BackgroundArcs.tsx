import { motion } from 'framer-motion'

const arc = (d: string, color: string, delay: number, w = 2.5) => (
  <g>
    <motion.path d={d} fill="none" stroke={color} strokeWidth={w * 5} opacity={0.18} filter="url(#blur)"
      initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 2.2, delay, ease: 'easeInOut' }} />
    <motion.path d={d} fill="none" stroke={color} strokeWidth={w} strokeLinecap="round"
      initial={{ pathLength: 0, opacity: 0 }}
      animate={{ pathLength: 1, opacity: [0, 1, 0.65, 1] }}
      transition={{ pathLength: { duration: 2.2, delay, ease: 'easeInOut' },
        opacity: { duration: 6, delay, repeat: Infinity, repeatType: 'mirror' } }} />
  </g>
)

export default function BackgroundArcs() {
  return (
    <svg className="bg-arcs" viewBox="0 0 2000 1552" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        <filter id="blur"><feGaussianBlur stdDeviation="14" /></filter>
        <radialGradient id="glowG" cx="0" cy="0.15" r="0.6"><stop offset="0" stopColor="#0f7a3a" stopOpacity=".55"/><stop offset="1" stopColor="#000" stopOpacity="0"/></radialGradient>
        <radialGradient id="glowO" cx="1" cy="0.9" r="0.6"><stop offset="0" stopColor="#c2410c" stopOpacity=".45"/><stop offset="1" stopColor="#000" stopOpacity="0"/></radialGradient>
        <linearGradient id="og" x1="0" x2="1"><stop offset="0" stopColor="#ff3d00"/><stop offset="1" stopColor="#ffb300"/></linearGradient>
      </defs>
      <rect width="2000" height="1552" fill="url(#glowG)" />
      <rect width="2000" height="1552" fill="url(#glowO)" />
      {arc('M0 260 C 180 90 300 30 420 0', '#22e06b', 0.2)}
      {arc('M1990 430 C 1980 700 1900 900 1740 1100', 'url(#og)', 0.5, 2)}
      {arc('M700 1552 C 1100 1440 1500 1380 1760 1360', 'url(#og)', 0.8, 2.5)}
    </svg>
  )
}
