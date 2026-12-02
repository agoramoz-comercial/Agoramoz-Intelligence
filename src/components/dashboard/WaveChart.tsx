import { motion } from 'framer-motion'

const W = 1000, H = 160
export function smooth(vals: number[]) {
  const pts = vals.map((v, i) => [(i / (vals.length - 1)) * W, H - 14 - v * (H - 28)])
  let d = `M${pts[0][0]},${pts[0][1]}`
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`
  }
  return d
}

export default function WaveChart({ values }: { values: number[] }) {
  const d = smooth(values)
  return (
    <svg className="wave-chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id="wc" x1="0" x2="1"><stop offset="0" stopColor="#16b84e" /><stop offset=".5" stopColor="#ffb800" /><stop offset="1" stopColor="#ff3b1f" /></linearGradient>
        <linearGradient id="wf" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#ffb800" stopOpacity=".28" /><stop offset="1" stopColor="#ffb800" stopOpacity="0" /></linearGradient>
        <filter id="wglow"><feGaussianBlur stdDeviation="6" /></filter>
      </defs>
      <motion.path initial={false} animate={{ d: d + ` L${W},${H} L0,${H} Z` }} transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }} fill="url(#wf)" stroke="none" />
      <motion.path initial={{ pathLength: 0 }} animate={{ d, pathLength: 1 }} transition={{ pathLength: { duration: 1.8, delay: 0.9, ease: 'easeInOut' }, d: { duration: 0.9, ease: [0.16, 1, 0.3, 1] } }}
        stroke="url(#wc)" strokeWidth="10" fill="none" opacity=".45" filter="url(#wglow)" />
      <motion.path initial={{ pathLength: 0 }} animate={{ d, pathLength: 1 }} transition={{ pathLength: { duration: 1.8, delay: 0.9, ease: 'easeInOut' }, d: { duration: 0.9, ease: [0.16, 1, 0.3, 1] } }}
        stroke="url(#wc)" strokeWidth="3.5" fill="none" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
