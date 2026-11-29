/* ===========================================================================
   1.84.0 · O ELENCO, EM DADOS PUROS (11 nov 2026)

   Este ficheiro é a parte que o browser também consegue ler: as 49 identidades
   do escritório (`src/data.js` + `src/agentes.js`, ambos puros) e a tabela que
   liga os tipos de trabalho do motor aos postos da cena.

   A outra metade — os 8 motores do Orchestrator e os títulos dos tipos de
   trabalho — vive em `api/_elenco.mjs`, porque depende de código do servidor.
   A tabela `ROTINA` é UMA só, e é aqui que está: o servidor lê-a daqui, para não
   haver duas cópias a divergir (o teste `elenco.test.mjs` compara-a com os tipos
   que o motor de tarefas realmente produz).
   =========================================================================== */
import { AGENTS as LUGARES, NOME_SALA } from './data.js';
import { IDENTITY } from './agentes.js';

/* ⚠️ Duas línguas para o mesmo sítio.
   O motor de tarefas e o escritório ao vivo falam o departamento em INGLÊS
   (`command`, `prospect`, `sales`, `design`, `engineering`, `media`); a mesa
   fala-o em PORTUGUÊS (`comando`, `prospeccao`, `vendas`, `design`,
   `engenharia`, `media`). Confundir as duas já deixou três salas com
   `agentes: []` e postos sem tarefas. A tabela abaixo é a única que sabe as
   duas, e a partir dela saem os dois mapas — não há uma terceira cópia. */
export const ROTINA = {
  escritorio: { posto: null, dept: 'command', deptPt: 'comando', titulo: 'Trabalho do escritório' },
  investigar: { posto: 'vmail', dept: 'prospect', deptPt: 'prospeccao', titulo: 'Investigar o lead' },
  mensagem: { posto: 'folo', dept: 'sales', deptPt: 'vendas', titulo: 'Escrever uma mensagem' },
  briefing: { posto: 'dasst', dept: 'design', deptPt: 'design', titulo: 'Escrever o briefing' },
  codigo: { posto: 'crep', dept: 'engineering', deptPt: 'engenharia', titulo: 'Código do projeto' },
  qa: { posto: 'qa', dept: 'engineering', deptPt: 'engenharia', titulo: 'Auditoria de qualidade' },
  /* 1.89.0 · dois lugares novos no fim do Comando */
  ata: { posto: 'ata', dept: 'command', deptPt: 'comando', titulo: 'Ata de reunião' },
  faq: { posto: 'faq', dept: 'command', deptPt: 'comando', titulo: 'Perguntas frequentes' },
  /* 1.88.0 · onze consultivos passam a ter trabalho próprio (sem lugares novos) */
  oportunidade: { posto: 'radar', dept: 'prospect', deptPt: 'prospeccao', titulo: 'Avaliar uma oportunidade' },
  triagem: { posto: 'atend', dept: 'command', deptPt: 'comando', titulo: 'Triar uma mensagem recebida' },
  consentimento: { posto: 'comply', dept: 'command', deptPt: 'comando', titulo: 'Rever o consentimento' },
  contrato: { posto: 'legal', dept: 'sales', deptPt: 'vendas', titulo: 'Rever o contrato' },
  renovacao: { posto: 'renew', dept: 'sales', deptPt: 'vendas', titulo: 'Preparar a renovação' },
  crescimento: { posto: 'upsell', dept: 'sales', deptPt: 'vendas', titulo: 'Propor o passo seguinte' },
  seo_pagina: { posto: 'seo', dept: 'media', deptPt: 'media', titulo: 'Títulos e descrições da página' },
  caso_estudo: { posto: 'newt', dept: 'media', deptPt: 'media', titulo: 'Caso de estudo' },
  plano_projeto: { posto: 'pco', dept: 'engineering', deptPt: 'engenharia', titulo: 'Plano de projeto' },
  documentacao: { posto: 'kmail', dept: 'engineering', deptPt: 'engenharia', titulo: 'Documentação do projeto' },
  seguranca: { posto: 'sec', dept: 'engineering', deptPt: 'engenharia', titulo: 'Revisão de acessos e segurança' },
};

/** O tipo de trabalho → o posto que o trata (sem `escritorio`: vai para o agente pedido). */
export const POSTO_DA_ROTINA = Object.fromEntries(
  Object.entries(ROTINA).filter(([, r]) => r.posto).map(([kind, r]) => [kind, r.posto]),
);

/* Vocabulário antigo (`src/ops/`): ainda existe em linhas antigas da base
 * (`elenco.test.mjs`: «o antigo (lead.pesquisar) e o que o motor escreve»).
 * Quando há tipo moderno equivalente, o posto vem de ROTINA; os restantes
 * ficam aqui, com os postos que já tinham (todos são agentes do escritório). */
const LEGADO_PARA_ROTINA = {
  'lead.pesquisar': 'investigar',
  'mensagem.redigir': 'mensagem',
  'projeto.briefing': 'briefing',
  'projeto.gerar': 'codigo',
  'projeto.qa': 'qa',
};
const LEGADO_SEM_ROTINA = {
  'lead.qualificar': 'ilm',
  'proposta.preparar': 'piper',
  'projeto.corrigir': 'cass',
  'projeto.entregar': 'apay',
  'conteudo.rascunho': 'newt',
  'command.revisao': 'elead',
};

/** O posto que trata de cada tipo de trabalho — FONTE ÚNICA. `src/tasks.js`, `api/_aovivo.mjs`
 *  e `src/ops/live.mjs` importam daqui; não há cópias. */
export const SEAT = Object.freeze({
  ...Object.fromEntries(Object.entries(LEGADO_SEM_ROTINA)),
  ...Object.fromEntries(Object.entries(LEGADO_PARA_ROTINA).map(([antigo, kind]) => [antigo, POSTO_DA_ROTINA[kind]])),
  ...POSTO_DA_ROTINA,
});

const AGENTES_DO_ESCRITORIO = new Set(LUGARES.map((a) => a.id));

/** Que posto recebe uma tarefa. Regra explícita, sem posto inventado:
 *  1. tipo com posto em ROTINA → esse posto (o agente pedido não o substitui);
 *  2. tipo antigo ainda reconhecido → o posto de SEAT;
 *  3. tipo sem posto (`escritorio`) ou desconhecido → o agente pedido, se existir no escritório;
 *  4. caso contrário → `posto: null` («sem-posto»), e quem chama não mostra a tarefa no escritório. */
export function postoDaTarefa(kind, agente) {
  const k = String(kind || '');
  const pedido = String(agente || '');
  if (ROTINA[k] && ROTINA[k].posto) return { posto: ROTINA[k].posto, origem: 'rotina' };
  if (Object.prototype.hasOwnProperty.call(SEAT, k)) return { posto: SEAT[k], origem: 'legado' };
  if (AGENTES_DO_ESCRITORIO.has(pedido)) return { posto: pedido, origem: 'agente' };
  return { posto: null, origem: 'sem-posto' };
}

/** O departamento da mesa (português) de cada tipo de trabalho. */
export const DEPARTAMENTO_DA_ROTINA = Object.fromEntries(
  Object.entries(ROTINA).map(([kind, r]) => [kind, r.deptPt]),
);

/** O departamento em inglês (o que o escritório ao vivo e os eventos usam). */
export const DEPARTAMENTO_EN_DA_ROTINA = Object.fromEntries(
  Object.entries(ROTINA).map(([kind, r]) => [kind, r.dept]),
);

/** O nome de cada sala, em português. Vem de data.js (NOME_SALA): não há uma segunda lista. */
export const SALAS = NOME_SALA;

/** Departamento da MESA (`api/_rotas.mjs`, em português) → sala da cena.
 *  Os dois mapas usam nomes diferentes para o mesmo sítio: `comando`≠`command`,
 *  `prospeccao`≠`prospect`, `engenharia`≠`engineering`. */
export const SALA_DO_DEPARTAMENTO_PT = {
  comando: 'emails', prospeccao: 'sales', vendas: 'ops',
  media: 'marketing', design: 'fin', engenharia: 'delivery',
};

/** Os departamentos da mesa, na ordem em que aparecem, com o nome da sala (o mesmo da cena). */
export const DEPARTAMENTOS_MESA = Object.entries(SALA_DO_DEPARTAMENTO_PT).map(([id, sala]) => ({ id, nome: SALAS[sala] }));

/** Os tipos de trabalho que caem num posto (vazio = posto sem rotina própria). */
export function rotinasDoPosto(id) {
  return Object.entries(POSTO_DA_ROTINA).filter(([, posto]) => posto === id).map(([kind]) => kind);
}

/** O elenco inteiro, sem os motores (essa parte é do servidor). Puro. */
export function elencoBase() {
  const agentes = LUGARES.map((l) => {
    const id = IDENTITY[l.id] || {};
    const rotinas = rotinasDoPosto(l.id);
    return {
      id: l.id,
      nome: l.name,
      sala: l.dept,
      salaNome: SALAS[l.dept] || l.dept,
      papel: id.role || '',
      faz: id.does || '',
      rotinas,
      temRotina: rotinas.length > 0,
      consultivo: rotinas.length === 0,
      lead: !!l.lead,
    };
  });
  const porSala = {};
  for (const a of agentes) {
    const s = (porSala[a.sala] = porSala[a.sala] || { id: a.sala, nome: a.salaNome, agentes: [], comRotina: 0, consultivos: 0 });
    s.agentes.push(a.id);
    if (a.temRotina) s.comRotina += 1; else s.consultivos += 1;
  }
  const comRotina = agentes.filter((a) => a.temRotina).length;
  return {
    total: agentes.length,
    comRotina,
    consultivos: agentes.length - comRotina,
    resumo: `${agentes.length} lugares no escritório · ${comRotina} com trabalho próprio · ${agentes.length - comRotina} consultivos (não têm tarefa atribuída)`,
    porSala: Object.values(porSala),
    agentes,
  };
}

/** O elenco de uma sala, para o `/ops/agentes` preencher `agentes` (era `[]`). */
export function agentesDaSala(sala, todos = elencoBase()) {
  return todos.agentes.filter((a) => a.sala === sala);
}
