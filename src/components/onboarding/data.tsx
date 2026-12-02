import type { ReactNode } from 'react'

const s = (d: ReactNode) => <svg viewBox="0 0 24 24">{d}</svg>
export const industries: { id: string; label: string; icon: ReactNode; project: string; topics: string[]; ask: string }[] = [
  { id: 'arts', label: 'Arte e artesanato', icon: s(<><rect x="3" y="4" width="18" height="16" rx="3"/><path d="m3 16 5-5 4 4 3-3 6 6"/><circle cx="15.5" cy="8.5" r="1.5"/></>), project: 'Loja de cerâmica', topics: ['Bastidores do ateliê', 'Coleção de verão', 'Workshop para iniciantes'], ask: 'E sobre feiras de artesanato?' },
  { id: 'build', label: 'Construção', icon: s(<><path d="M4 17h16v2H4z"/><path d="M6 17v-3a6 6 0 0 1 12 0v3"/><path d="M10 8.5V6h4v2.5M12 6v5"/></>), project: 'Casa ecológica', topics: ['Benefícios de casas ecológicas', 'Eficiência energética nas obras', 'Materiais sustentáveis que usamos'], ask: 'E as licenças ambientais?' },
  { id: 'it', label: 'Eletrônica e TI', icon: s(<><rect x="3" y="4" width="13" height="10" rx="2"/><rect x="14" y="9" width="7" height="11" rx="1.5"/><path d="M6 18h6"/></>), project: 'Suporte para PMEs', topics: ['Backup sem complicação', 'Wi-Fi mais rápido no escritório', 'Segurança de senhas'], ask: 'E planos de manutenção mensal?' },
  { id: 'edu', label: 'Educação e formação', icon: s(<><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6"/><path d="m9 21 3-3 3 3"/></>), project: 'Curso de inglês', topics: ['Inglês para entrevistas', 'Rotina de 15 minutos', 'Histórias de alunos'], ask: 'E turmas online à noite?' },
  { id: 'fin', label: 'Finanças', icon: s(<><path d="M3 9 12 4l9 5"/><path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/></>), project: 'Consultoria financeira', topics: ['Organizar o fluxo de caixa', 'Reserva de emergência', 'Erros comuns de PMEs'], ask: 'E sobre declaração de impostos?' },
  { id: 'health', label: 'Saúde', icon: s(<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10Zm-4-8h2.5l1.5-2.5 2 4 1.5-1.5H16"/>), project: 'Clínica de fisioterapia', topics: ['Postura no home office', 'Alongamentos diários', 'Quando procurar um fisioterapeuta'], ask: 'E pacotes para empresas?' },
  { id: 'media', label: 'Informação e mídia', icon: s(<><circle cx="12" cy="12" r="8.5" strokeDasharray="3 2.5"/><path d="m10 8.5 5 3.5-5 3.5z"/></>), project: 'Podcast de negócios', topics: ['Episódio com fundadores', 'Cortes para redes sociais', 'Bastidores da gravação'], ask: 'E patrocínio de marcas?' },
  { id: 'real', label: 'Imobiliário', icon: s(<><path d="M9 13a4 4 0 1 1 3.5-6"/><path d="M12.5 7 20 14.5 17.5 17l-1-1-1 1-1.5-1.5"/><circle cx="8" cy="12" r="1"/></>), project: 'Apartamentos no centro', topics: ['Tour pelo apartamento decorado', 'Como funciona o financiamento', 'O bairro em 5 lugares'], ask: 'E a documentação do imóvel?' },
  { id: 'other', label: 'Outros', icon: s(<><rect x="4" y="4" width="6.5" height="6.5" rx="2"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="2"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="2"/><path d="M16.75 14v6M13.75 17h6"/></>), project: 'Meu negócio', topics: ['Apresente sua equipe', 'Perguntas frequentes', 'Novidades do mês'], ask: 'E promoções sazonais?' },
]
export const sizes = ['Só eu', '2–10', '11–50', '51–200', '201–1000', 'Mais de 1000']
export const goals = [
  { id: 'sales', label: 'Vender mais', d: 'Campanhas e funil de vendas' },
  { id: 'brand', label: 'Fortalecer a marca', d: 'Conteúdo e presença digital' },
  { id: 'ops', label: 'Organizar a operação', d: 'Processos, equipe e finanças' },
  { id: 'clients', label: 'Fidelizar clientes', d: 'Atendimento e relacionamento' },
]
export const channels = ['Instagram', 'Facebook', 'WhatsApp', 'LinkedIn', 'TikTok', 'YouTube', 'E-mail', 'Site próprio', 'Loja física']
