export type Range = '7d' | '30d' | '90d'
export const ranges: { id: Range; label: string }[] = [
  { id: '7d', label: '7 dias' }, { id: '30d', label: '30 dias' }, { id: '90d', label: '90 dias' },
]
export const hourly = [
  { h: '09:00', v: 4.2, note: 'Início estável' },
  { h: '10:00', v: 3.1, note: 'Pico no site' },
  { h: '11:00', v: 4.6, note: 'Campanha ativa' },
  { h: '12:00', v: 2.8, note: 'Pausa de almoço' },
  { h: '13:00', v: 5.9, note: 'Melhor hora' },
  { h: '14:00', v: 3.7, note: 'Retomada' },
]
export const curves: Record<Range, number[]> = {
  '7d':  [0.45, 0.62, 0.48, 0.7, 0.55, 0.42, 0.68, 0.9, 0.6, 0.72],
  '30d': [0.3, 0.42, 0.55, 0.5, 0.66, 0.6, 0.74, 0.7, 0.82, 0.88],
  '90d': [0.7, 0.5, 0.58, 0.4, 0.52, 0.62, 0.48, 0.66, 0.78, 0.74],
}
type Item = { title: string; sub: string; value: string; kind: 'up' | 'goal' | 'alert' | 'down' }
export const upcoming: Record<Range, Item[]> = {
  '7d': [
    { title: 'Quarta, entrega Lote 14', sub: 'Logística no prazo', value: '96%', kind: 'up' },
    { title: 'Quinta, campanha Instagram', sub: 'Alcance previsto 18 mil', value: '+12%', kind: 'goal' },
    { title: 'Sexta, fechamento semanal', sub: '3 faturas pendentes', value: '3', kind: 'alert' },
    { title: 'Sábado, promoção loja física', sub: 'Estoque reservado', value: '88%', kind: 'up' },
  ],
  '30d': [
    { title: 'Meta de receita mensal', sub: 'MZN 1,2 mi de 1,5 mi', value: '80%', kind: 'goal' },
    { title: 'Novos clientes', sub: '142 de 180', value: '79%', kind: 'up' },
    { title: 'Custos operacionais', sub: 'Acima do previsto', value: '+6%', kind: 'down' },
    { title: 'Contratação de vendedor', sub: '2 entrevistas agendadas', value: '2', kind: 'alert' },
  ],
  '90d': [
    { title: 'Expansão para Beira', sub: 'Estudo de mercado concluído', value: '64%', kind: 'goal' },
    { title: 'Retenção de clientes', sub: 'Trimestre anterior 71%', value: '78%', kind: 'up' },
    { title: 'Novo sistema de estoque', sub: 'Implantação em andamento', value: '45%', kind: 'goal' },
    { title: 'Margem bruta', sub: 'Estável no trimestre', value: '32%', kind: 'up' },
  ],
}
export const alerts = [
  { t: 'Fatura #2041 vence amanhã', d: 'Cliente Matola Construções · MZN 48.000', lvl: 'high' },
  { t: 'Estoque baixo: cimento CP-II', d: 'Restam 18 sacos, reposição sugerida', lvl: 'mid' },
  { t: 'Campanha superou a meta', d: 'Instagram +34% de cliques hoje', lvl: 'ok' },
  { t: 'Nova avaliação 5 estrelas', d: '“Atendimento rápido e atencioso”', lvl: 'ok' },
]
export const goalsList = [
  { t: 'Receita do mês', v: 80 }, { t: 'Novos clientes', v: 79 }, { t: 'Satisfação (NPS)', v: 92 }, { t: 'Redução de custos', v: 41 },
]
export const monthly = [62, 70, 58, 81, 76, 88, 94, 86, 99, 104, 97, 112]
