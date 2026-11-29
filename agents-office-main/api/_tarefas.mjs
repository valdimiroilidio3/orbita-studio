/* ===========================================================================
   1.53.2 · AS TAREFAS CORREM A SÉRIO.

   O que havia até aqui (e o dono viu, e disse «nas tarefas nada funciona»):
   `POST /ops/tarefas` gravava uma linha já com `state: 'failed'` e a frase
   «sem motor de IA ligado a esta base». Era verdade sobre o código, mas não é
   uma tarefa: é uma lápide.

   Agora cada tipo de tarefa tem uma rotina escrita à mão, com o contexto real
   do lead ou do projeto tirado da base, e a resposta vem do motor que já
   responde em `/ia/chat` (a mesma cadeia com fallback, o mesmo registo de uso
   em `/ia/uso`). Sem resposta de nenhum modelo, a tarefa falha e a frase diz
   **o que** faltou — a chave que não está no ambiente, ou o erro real do último
   fornecedor. Nunca se inventa um resultado.

   Regras que este ficheiro cumpre:
     · o resultado é o texto que o modelo devolveu, guardado em `resultado`;
     · se a base ainda não tiver a coluna `resultado` (migração por aplicar),
       o texto vai para a Atividade e a tarefa diz isso — não se perde;
     · `aprovacao: true` corre o trabalho e deixa-o em `awaiting_approval`:
       aprovar fecha como `succeeded`, rejeitar como `cancelled`.
   =========================================================================== */
import { criarMotor } from './_ia/motor.mjs';
import { FORNECEDORES } from './_ia/catalogo.mjs';
/* 1.55.0 · cada tarefa leva o seu orçamento e o seu custo */
import { orcamento } from './_ia/router.mjs';
import { garantirEsquemaDaMesa } from './_autoesquema.mjs';
import { corpoObjeto, textoOpcional, booleanoOpcional, escolhaOpcional, IDS_AGENTES, SALAS_DA_BASE } from './_validar.mjs';
import { cambioDe, centimosDeMicro, custoDeUso, tectoDeCusto, eurosDeCentimos } from './_dinheiro.mjs';

/** O que cada tipo de tarefa pede ao modelo. `alvo` diz que contexto é preciso. */
export const ROTINAS = {
  /* 1.79.0 · o trabalho escrito à mão no escritório (a barra de tarefas da cena).
     Até aqui, criar trabalho só existia no `serve.mjs` da máquina: na publicação a
     barra respondia «este escritório está aberto sem servidor» — com o servidor a
     responder. Esta rotina é a peça que faltava: o pedido do dono entra como texto,
     o agente que ele escolheu vai no payload, e a resposta é a de um agente a
     trabalhar — não um plano nem um resumo do pedido. */
  escritorio: {
    alvo: 'pedido',
    titulo: 'Trabalho do escritório',
    pedido: (c) => `Trabalho pedido no escritório:

${c}

Faz o trabalho, não um plano sobre ele. Responde em português de Portugal, com o
resultado pronto a usar: se for texto, o texto final; se for análise, as conclusões
com o que as sustenta; se for código, o código completo. O que não souberes, dizes
que não sabes — não inventes dados, números nem nomes.`,
  },

  investigar: {
    alvo: 'lead',
    titulo: 'Investigar o lead',
    pedido: (c) => `Investiga este lead, com o que está escrito e nada inventado:

${c}

Responde em português de Portugal, em cinco pontos curtos:
1. O que este negócio faz e para quem.
2. Se tem site e o que isso diz sobre a maturidade digital.
3. O que ainda falta saber antes de falar com ele (lacunas concretas).
4. O problema mais provável que o nosso serviço resolve.
5. A melhor abordagem no primeiro contacto, em duas frases.`,
  },

  mensagem: {
    alvo: 'lead',
    titulo: 'Escrever uma mensagem',
    pedido: (c) => `Escreve a primeira mensagem de WhatsApp para este lead:

${c}

Regras: máximo 90 palavras, português de Portugal, sem promessas de resultados,
sem emojis, uma pergunta concreta no fim. Devolve só a mensagem, pronta a enviar.`,
  },

  briefing: {
    alvo: 'projeto',
    titulo: 'Escrever o briefing',
    pedido: (c) => `Escreve o briefing de arranque deste projeto:

${c}

Estrutura: objetivo (2 frases), público, o que a página tem de fazer, secções
por ordem, provas que faltam pedir ao cliente, e o critério de «está pronto».
Português de Portugal, direto, sem encher.`,
  },

  codigo: {
    alvo: 'projeto',
    titulo: 'Gerar o código',
    pedido: (c) => `Escreve a primeira versão da página deste projeto:

${c}

Devolve um único ficheiro HTML completo, com CSS dentro de <style>, sem
dependências externas, texto em português de Portugal e um formulário de
contacto. Nada de lorem ipsum: usa o que sabes do projeto e marca com
«[a confirmar]» o que não sabes.`,
  },

  qa: {
    alvo: 'projeto',
    titulo: 'Auditoria de qualidade',
    pedido: (c) => `Audita este projeto como se fosses o cliente exigente:

${c}

Devolve uma lista de verificações com ✅ ou ❌ e uma frase cada: promessa clara,
prova social, chamada à ação, telemóvel, velocidade, acessibilidade básica,
contacto visível, e o que falta para poder ser entregue. Termina com
«entregável hoje: sim/não» e o motivo.`,
  },
  oportunidade: {
    alvo: 'lead',
    titulo: 'Avaliar uma oportunidade',
    pedido: (c) => `Avalia esta oportunidade, com o que está escrito e nada inventado:

${c}

Responde em português de Portugal, em pontos curtos:
1. O que é, exatamente, e quem a pede.
2. Prazo e o que é preciso para responder.
3. O que a Órbita teria de entregar, e se sabe fazê-lo.
4. Riscos e custos que não estão escritos.
5. Recomendação: avançar, não avançar, ou pedir mais informação — e o que pedir.`,
  },
  triagem: {
    alvo: 'lead',
    titulo: 'Triar uma mensagem recebida',
    pedido: (c) => `Tria o que chegou deste contacto, com o que está escrito e nada inventado:

${c}

Responde em português de Portugal, em pontos curtos:
1. Urgência: alta, média ou baixa, com uma frase de motivo.
2. Dono sugerido (que agente ou pessoa) e porquê.
3. Se há uma resposta simples que se pode enviar já, escreve-a. Se não há, diz o que falta perceber.
4. O que não se deve prometer nesta resposta.`,
  },
  consentimento: {
    alvo: 'projeto',
    titulo: 'Rever o consentimento',
    pedido: (c) => `Revê o que este projeto pode fazer com os dados das pessoas, à luz do RGPD e da prática de contactos em Portugal:

${c}

Responde em português de Portugal, em pontos curtos:
1. O que recolhe e para quê — só o que está escrito, sem inventar formulários.
2. Onde falta consentimento explícito ou informação ao titular.
3. O que pode sair já e o que tem de esperar por uma correção.
4. Pontos a confirmar com um jurista. Não dês parecer jurídico definitivo.`,
  },
  contrato: {
    alvo: 'projeto',
    titulo: 'Rever o contrato',
    pedido: (c) => `Revê a proposta ou o contrato deste projeto, com o que está escrito e nada inventado:

${c}

Responde em português de Portugal, em pontos curtos:
1. Âmbito: o que está incluído e o que não está, com as palavras do próprio texto.
2. Prazos e pagamentos, e onde são ambíguos.
3. Cláusulas que protegem a Órbita e cláusulas que a expõem.
4. O que falta escrever antes de assinar.
5. Pontos a confirmar com um jurista.`,
  },
  renovacao: {
    alvo: 'lead',
    titulo: 'Preparar a renovação',
    pedido: (c) => `Prepara a renovação deste cliente, com o que está escrito e nada inventado:

${c}

Responde em português de Portugal, em pontos curtos:
1. O que o cliente tem hoje e o que já produziu, só com factos do registo.
2. O que se propõe para continuar, em duas ou três linhas.
3. A mensagem de renovação, pronta a enviar, sem promessas de resultados.
4. O que falta saber antes de a enviar.`,
  },
  crescimento: {
    alvo: 'lead',
    titulo: 'Propor o passo seguinte',
    pedido: (c) => `Propõe o passo seguinte para este cliente, com o que está escrito e nada inventado:

${c}

Responde em português de Portugal, em pontos curtos:
1. O que já usa, com os números que estão no registo.
2. Um passo seguinte concreto, com o que custa e o que devolve, sem estimativas inventadas.
3. A primeira frase para o dono levar à conversa.
4. O que falta medir para saber se o passo compensa.`,
  },
  seo_pagina: {
    alvo: 'projeto',
    titulo: 'Títulos e descrições da página',
    pedido: (c) => `Escreve os títulos, as descrições e as palavras-chave das páginas deste projeto, com o que está escrito e nada inventado:

${c}

Responde em português de Portugal, em pontos curtos:
1. Título da página (até 60 caracteres) e descrição (até 155 caracteres) para cada página prevista.
2. Três a cinco palavras-chave por página, com a intenção de pesquisa que servem.
3. Texto alternativo para as imagens principais.
4. O que depende de dados que ainda não existem (localidade, preços, nome exato do serviço).`,
  },
  caso_estudo: {
    alvo: 'projeto',
    titulo: 'Caso de estudo',
    pedido: (c) => `Escreve o caso de estudo deste projeto, com o que está escrito e nada inventado:

${c}

Responde em português de Portugal, em pontos curtos:
1. Situação de partida, com o que o cliente disse.
2. O que foi feito, em factos.
3. Resultado — só o que o cliente confirmou por escrito; se não há, escreve «resultado a confirmar».
4. Citação do cliente, se existir no registo. Nunca inventes uma citação.
5. Três linhas para a newsletter.`,
  },
  plano_projeto: {
    alvo: 'projeto',
    titulo: 'Plano de projeto',
    pedido: (c) => `Faz o plano deste projeto, com o que está escrito e nada inventado:

${c}

Responde em português de Portugal, em pontos curtos:
1. Marcos, por ordem, com o que termina em cada um.
2. Prazo de cada marco, e o que o pode atrasar.
3. Dependências do cliente: o que lhe pedir e até quando.
4. Horas estimadas só se o registo tiver dados; se não, diz que não há base para estimar.`,
  },
  documentacao: {
    alvo: 'projeto',
    titulo: 'Documentação do projeto',
    pedido: (c) => `Escreve a documentação deste projeto, com o que está escrito e nada inventado:

${c}

Responde em português de Portugal, em pontos curtos:
1. Como está feito, em um parágrafo, com as partes principais.
2. Como se publica e como se atualiza o conteúdo.
3. O que o cliente precisa de saber para o manter.
4. O que não está documentado e tem de ser confirmado.`,
  },
  seguranca: {
    alvo: 'projeto',
    titulo: 'Revisão de acessos e segurança',
    pedido: (c) => `Revê os acessos e a segurança deste projeto, com o que está escrito e nada inventado:

${c}

Responde em português de Portugal, em pontos curtos:
1. Quem tem acesso a quê, com os nomes que estão no registo.
2. Chaves e palavras-passe: onde estão guardadas, nunca os valores.
3. Riscos concretos e a correção de cada um, por ordem de gravidade.
4. O que não se consegue verificar a partir do registo.`,
  },
  /* 1.89.0 · dois lugares novos no fim do Comando */
  ata: {
    /* 1.89.1 · uma ata completa (decisões, ações, dúvidas) não cabe em 900 tokens */
    maxTokens: 1600,
    alvo: 'lead',
    titulo: 'Ata de reunião',
    pedido: (c) => `Transforma as notas desta reunião numa ata, com o que está escrito e nada inventado:

${c}

Responde em português de Portugal, em pontos curtos:
1. Decisões tomadas, uma por linha.
2. O que ficou por decidir e quem decide.
3. Ações: quem faz o quê e até quando — só se estiver dito nas notas; se não, escreve «a confirmar».
4. Números e datas citados, tal como foram ditos.
5. O que não ficou claro nas notas e vale a pena confirmar.`,
  },
  faq: {
    /* 1.89.1 · 5 a 8 perguntas com resposta: é a rotina com mais texto */
    maxTokens: 2200,
    alvo: 'projeto',
    titulo: 'Perguntas frequentes',
    pedido: (c) => `Escreve as perguntas frequentes deste projeto, com o que está escrito e nada inventado:

${c}

Responde em português de Portugal:
1. Cinco a oito perguntas que um cliente real faria, por ordem de importância.
2. Uma resposta curta para cada uma, sem promessas que o contrato não diga.
3. As respostas que dependem de dados que faltam, marcadas com «[a confirmar]».`,
  },
};

const corta = (s, n) => String(s ?? '').slice(0, n);
const agoraIso = () => new Date().toISOString();

/** O contexto que vai no pedido: só campos que existem na base, sem adornos. */
export function contextoLead(l = {}) {
  return [
    `Nome: ${l.name || '(sem nome)'}`,
    l.category && `Categoria: ${l.category}`,
    l.city && `Cidade: ${l.city}`,
    l.phone && `Telefone: ${l.phone}`,
    l.email && `Email: ${l.email}`,
    l.website ? `Website: ${l.website}` : 'Website: não tem (ou não é conhecido)',
    l.notes && `Notas: ${l.notes}`,
    l.status && `Estado na mesa: ${l.status}`,
  ].filter(Boolean).join('\n');
}

export function contextoProjeto(p = {}) {
  return [
    `Projeto: ${p.name || '(sem nome)'}`,
    p.client && `Cliente: ${p.client}`,
    p.niche && `Nicho: ${p.niche}`,
    p.city && `Cidade: ${p.city}`,
    p.kind && `Tipo: ${p.kind}`,
    p.status && `Estado: ${p.status}`,
  ].filter(Boolean).join('\n');
}

/**
 * Que chaves faltam no ambiente — nomes de variáveis, nunca valores.
 * Serve para a frase de erro dizer o que se pode fazer, em vez de «falhou».
 */
export function chavesEmFalta(env = {}) {
  const faltam = [];
  for (const [id, f] of Object.entries(FORNECEDORES)) {
    if (f.usavel === false || f.keyless || f.chavePublica) continue;
    const tem = (f.chave || []).some((k) => env[k] && String(env[k]).trim().length >= 8);
    if (!tem) faltam.push({ fornecedor: id, variavel: (f.chave || [])[0] || null });
  }
  return faltam;
}

/** Os fornecedores que este ambiente consegue usar (chave, sem chave, ou pública). */
export function fornecedoresProntos(env = {}) {
  const prontos = [];
  for (const [id, f] of Object.entries(FORNECEDORES)) {
    if (f.usavel === false) continue;
    const temChave = (f.chave || []).some((k) => env[k] && String(env[k]).trim().length >= 8);
    if (temChave) prontos.push({ fornecedor: id, via: 'chave' });
    else if (f.keyless || f.chavePublica) prontos.push({ fornecedor: id, via: 'sem chave' });
  }
  return prontos;
}

/**
 * A frase honesta quando nenhum modelo respondeu — e a diferença que interessa:
 * se NENHUM fornecedor está configurado, diz qual variável pôr no ambiente; se
 * há fornecedores prontos, não se inventa uma chave em falta, mostra-se o erro
 * real do último que tentou.
 */
export function motivoSemMotor(erro = null, env = {}) {
  const prontos = fornecedoresProntos(env);
  const comChave = prontos.filter((p) => p.via === 'chave').map((p) => p.fornecedor);
  const semChave = prontos.filter((p) => p.via !== 'chave').map((p) => p.fornecedor);
  const cauda = erro?.message ? ` Última tentativa: ${corta(erro.message, 240)}.` : '';
  if (!comChave.length) {
    const nomes = chavesEmFalta(env).slice(0, 3).map((f) => f.variavel).join(', ');
    const tentou = semChave.length ? ` e os fornecedores sem chave (${semChave.slice(0, 3).join(', ')}) também não responderam` : '';
    return `nenhuma chave de IA está configurada neste ambiente — põe uma (${nomes})${tentou}.${cauda}`;
  }
  return `nenhum dos fornecedores com chave (${comChave.slice(0, 3).join(', ')}) respondeu apesar de haver chaves configuradas.${cauda}`;
}

/* 1.89.0 · o pedido escrito à mão (`payload.pedido`) vale para QUALQUER tipo de
   trabalho, não só para o escritório. Sem entidade, o pedido é o alvo. Com
   entidade, o pedido junta-se ao contexto do lead ou do projeto. */
function pedidoDaTarefa(tarefa) {
  const p = tarefa?.payload && typeof tarefa.payload === 'object' ? tarefa.payload : {};
  const daEntidade = /^pedido:/i.test(String(tarefa?.entidade || '')) ? String(tarefa.entidade).slice(7) : '';
  return String(p.pedido || (tarefa?.kind !== 'escritorio' ? '' : tarefa?.pedido || daEntidade) || '').trim();
}

/** Lê o alvo da tarefa na base. Devolve `{ ok, texto }` ou `{ ok:false, erro }`. */
async function lerAlvo(repo, tarefa) {
  const pedido = pedidoDaTarefa(tarefa);
  if (String(tarefa?.kind || '') !== 'escritorio' && pedido) {
    const id = String(tarefa?.entity_id || tarefa?.entityId || '').trim();
    if (!id) return { ok: true, texto: pedido };
    const ligado = await lerAlvoDaEntidade(repo, tarefa);
    if (!ligado.ok) return ligado;
    return { ok: true, texto: `${ligado.texto}\n\nPedido de quem pediu:\n${pedido}` };
  }
  return lerAlvoDaEntidade(repo, tarefa);
}

async function lerAlvoDaEntidade(repo, tarefa) {
  /* 1.79.0 · uma tarefa do escritório não aponta para um lead nem para um
     projeto: o alvo é o que foi escrito. O pedido vem em `payload.pedido`
     (coluna nova) e, numa base que ainda não a tenha, vai em `entidade`
     com o prefixo `pedido:` — assim a tarefa funciona hoje, sem SQL à mão. */
  if (String(tarefa?.kind || '') === 'escritorio') {
    const p = tarefa?.payload && typeof tarefa.payload === 'object' ? tarefa.payload : {};
    const daEntidade = /^pedido:/i.test(String(tarefa?.entidade || '')) ? String(tarefa.entidade).slice(7) : '';
    const texto = String(p.pedido || tarefa.pedido || daEntidade || '').trim();
    if (!texto) return { ok: false, erro: 'esta tarefa não tem o pedido escrito — não há nada para fazer' };
    const quem = String(p.agente || '').trim();
    return { ok: true, texto: `${texto}${quem ? `\n\n(Quem fica com ela no escritório: ${quem}.)` : ''}` };
  }
  const id = String(tarefa?.entity_id || tarefa?.entityId || '').trim();
  const entidade = String(tarefa?.entidade || '').trim();
  if (!id) return { ok: true, texto: '(sem alvo ligado — a tarefa trabalha só com o que foi escrito)' };
  if (entidade === 'lead' || id.startsWith('l_') || /^[0-9a-f-]{36}$/i.test(id)) {
    const lead = await repo.leads.byId(id).catch(() => null);
    if (lead) return { ok: true, texto: contextoLead(lead) };
    if (entidade === 'lead' || id.startsWith('l_')) return { ok: false, erro: `não encontrei o lead ${id} nesta base` };
  }
  const projeto = await repo.projetos.byId(id).catch(() => null);
  if (projeto) return { ok: true, texto: contextoProjeto(projeto) };
  return { ok: false, erro: `não encontrei o registo ${id} (nem lead, nem projeto) nesta base` };
}

/**
 * 1.55.0 · Quanto custou esta execução.
 *
 * A fonte é o orçamento do motor quando ele o devolve (é o número que já somou
 * todas as tentativas da cadeia). Se um motor antigo ou de teste só devolver o
 * uso, calcula-se dos tokens. Se não devolver nada, o custo é **desconhecido** —
 * não é zero: zero é uma afirmação, e não temos com que a sustentar.
 */
export function custoDaExecucao({ r = {}, orc = null, env = {} } = {}) {
  const cambio = cambioDe(env);
  const doOrc = r?.orc || (orc && typeof orc.resumo === 'function' ? orc.resumo() : null);
  if (doOrc) {
    const microUsd = doOrc.custoMicroUsd ?? null;
    return {
      microUsd,
      centimos: centimosDeMicro(microUsd, cambio.taxa),
      chamadas: doOrc.chamadas ?? null,
      tokens: doOrc.tokens ?? null,
      semPreco: doOrc.semPreco || 0,
      desconhecido: microUsd == null || (doOrc.semPreco || 0) > 0,
      fonte: 'motor',
      moeda: 'USD',
      cambio,
    };
  }
  if (r?.uso) {
    const c = custoDeUso({ fornec: r.fornec, modelo: r.modelo, entrada: r.uso.entrada, saida: r.uso.saida, env });
    return {
      microUsd: c.microUsd,
      centimos: centimosDeMicro(c.microUsd, cambio.taxa),
      chamadas: 1,
      tokens: c.tokensIn + c.tokensOut,
      semPreco: c.desconhecido ? 1 : 0,
      desconhecido: c.desconhecido,
      fonte: 'uso',
      preco: c.preco,
      moeda: 'USD',
      cambio,
    };
  }
  return {
    microUsd: null, centimos: null, chamadas: null, tokens: null, semPreco: null,
    desconhecido: true, fonte: 'ausente', moeda: 'USD', cambio,
    nota: 'o motor não devolveu uso nem orçamento — o custo desta tarefa é desconhecido',
  };
}

/**
 * Corre uma tarefa e devolve `{ ok, estado, resultado, modelo, ms, erro, custo }`.
 * Não grava na base: quem chama decide o que fazer com o resultado (é o que
 * permite testar isto sem rede e sem Supabase).
 */
export async function executarTarefa({ repo, tarefa, env = {}, fetchImpl = fetch, motor = null, maxTokens = 900 } = {}) {
  const rotina = ROTINAS[tarefa?.kind];
  if (!rotina) return { ok: false, estado: 'failed', erro: `tipo de tarefa desconhecido: ${tarefa?.kind || '(vazio)'}` };
  const alvo = await lerAlvo(repo, tarefa);
  if (!alvo.ok) return { ok: false, estado: 'failed', erro: alvo.erro };

  const mensagens = [
    { role: 'system', content: 'És um agente da Órbita. Trabalhas com dados reais que te são dados; o que não souberes, dizes que não sabes. Escreves em português de Portugal.' },
    { role: 'user', content: rotina.pedido(alvo.texto) },
  ];

  const t0 = Date.now();
  /* o orçamento desta execução: chamadas, tokens e — 1.55.0 — dinheiro */
  const orc = orcamento({ maxCustoMicroUsd: tectoDeCusto(env) });
  /* 1.89.1 · o orçamento de SAÍDA é o da rotina (uma ata não cabe nos 900 de
     uma resposta curta). Se a cadeia inteira devolver vazio, é quase sempre
     modelo de raciocínio sem espaço para responder: dobra-se o orçamento e
     tenta-se UMA vez, dentro do mesmo orçamento de custo. */
  let saidaMax = Number(rotina.maxTokens) || maxTokens;
  const TECTO_SAIDA = 4000;
  let tentativas = 0;
  try {
    const m = motor || criarMotor({ repo, env, fetchImpl });
    let r;
    for (;;) {
      tentativas += 1;
      try {
        r = await m.pedir('texto', mensagens, { agente: 'orchestrator', maxTokens: saidaMax, temperatura: 0.4, orc });
        break;
      } catch (e) {
        const todosVazios = e?.codigo === 'todosfalharam' && Array.isArray(e.erros) && e.erros.length
          && e.erros.every((x) => x.codigo === 'vazio');
        if (!todosVazios || tentativas >= 2 || saidaMax >= TECTO_SAIDA) throw e;
        saidaMax = Math.min(saidaMax * 2, TECTO_SAIDA);
      }
    }
    const custo = custoDaExecucao({ r, orc, env });
    const texto = String(r?.texto || '').trim();
    if (!texto) {
      return {
        ok: false, estado: 'failed', ms: Date.now() - t0, custo,
        erro: `${r?.fornec || 'o modelo'}/${r?.modelo || '?'} respondeu sem texto — a tarefa não conta como feita`,
      };
    }
    return {
      ok: true,
      estado: 'succeeded',
      resultado: corta(texto, 12000),
      modelo: `${r.fornec}/${r.modelo}`,
      ms: Date.now() - t0,
      tentativas: r.tentativas || 1,
      custo,
      orcamento: orc.resumo(),
    };
  } catch (e) {
    /* mesmo a falhar houve gasto (as tentativas da cadeia): o custo fica dito */
    return { ok: false, estado: 'failed', ms: Date.now() - t0, erro: motivoSemMotor(e, env), custo: custoDaExecucao({ orc, env }) };
  }
}

/**
 * Grava o desfecho na linha da tarefa. Se a coluna `resultado` ainda não
 * existir (migração `supabase/orbita_1_53_2.sql` por aplicar), guarda o texto
 * na Atividade e diz na própria tarefa onde ele está — em vez de o perder em
 * silêncio. Devolve a tarefa tal como ficou.
 */
export async function registarDesfecho(repo, tarefa, r, { aprovacao = false } = {}) {
  const campos = {
    state: r.ok ? (aprovacao ? 'awaiting_approval' : 'succeeded') : 'failed',
    error: r.ok ? null : corta(r.erro || 'sem motivo', 500),
    finished_at: agoraIso(),
  };
  const extras = r.ok ? { resultado: r.resultado, modelo: r.modelo || null } : {};
  /* 1.55.0 · o custo fica na tarefa (micro-USD, inteiro). É o que permite ao
     saldo dizer quanto custou este lead e este projeto, não só o total. */
  const dinheiro = r.custo?.microUsd != null ? { custo_micro_usd: Math.round(r.custo.microUsd) } : {};

  try {
    return await repo.tarefas.patch(tarefa.id, { ...campos, ...extras, ...dinheiro });
  } catch (e) {
    /* a coluna do custo ainda não existe nesta base (migração por aplicar):
       grava-se o resto e o custo vai para a Atividade — não se perde */
    try {
      const semDinheiro = await repo.tarefas.patch(tarefa.id, { ...campos, ...extras });
      if (dinheiro.custo_micro_usd != null) {
        await repo.atividade.add('tarefa', corta(
          `custo de «${tarefa.kind}»: ${eurosDeCentimos(r.custo.centimos)} (${r.custo.tokens ?? 0} tokens) — falta aplicar supabase/orbita_1_55_0.sql para ficar na tarefa`,
          500,
        )).catch(() => null);
      }
      return semDinheiro;
    } catch {
      /* nem o `resultado` existe nesta base: guarda-se o texto na Atividade */
      if (!r.ok) throw e;
      const nota = `resultado de «${tarefa.kind}» (${r.modelo || 'modelo não identificado'}):\n${corta(r.resultado, 900)}`;
      await repo.atividade.add('tarefa', corta(nota, 1000)).catch(() => null);
      return await repo.tarefas.patch(tarefa.id, {
        ...campos,
        error: 'resultado guardado na Atividade — falta aplicar supabase/orbita_1_53_2.sql para a coluna `resultado`',
      });
    }
  }
}

/** Cria + corre, que é o que o botão «Criar tarefa» faz na mesa. */
/** Motivo da cura falhada, em português e sem detalhes internos (nomes de variáveis, SQL, URLs). */
function motivoDaCura(cura) {
  const bruto = String(cura?.erro || cura?.motivo || '');
  if (/em falta|não configurad|nao configurad|not set|missing|undefined/i.test(bruto)) return 'a ligação à base não está configurada no servidor';
  return 'a correção automática da base falhou';
}

export async function criarECorrer({ repo, corpo = {}, env = {}, fetchImpl = fetch, TIPOS = {}, motor = null, garantir = garantirEsquemaDaMesa, agentesValidos = IDS_AGENTES } = {}) {
  /* Fase 2 do contrato · entradas validadas à mão (api/_validar.mjs): o que não é do
     tipo certo é recusado, não convertido em silêncio ("false" não é verdadeiro). */
  const obj = corpoObjeto(corpo);
  if (!obj.ok) return { status: 400, corpo: { error: obj.erro } };
  const tipo = typeof corpo.kind === 'string' ? corpo.kind.trim() : '';
  if (!TIPOS[tipo]) return { status: 400, corpo: { error: 'tipo de tarefa desconhecido' } };
  const idV = textoOpcional(corpo.entityId, { campo: 'o identificador do registo', max: 120 });
  if (!idV.ok) return { status: 400, corpo: { error: idV.erro } };
  const entidV = textoOpcional(corpo.entidade, { campo: 'a entidade', max: 60 });
  if (!entidV.ok) return { status: 400, corpo: { error: entidV.erro } };
  const apV = booleanoOpcional(corpo.aprovacao, { campo: 'a aprovação' });
  if (!apV.ok) return { status: 400, corpo: { error: apV.erro } };
  const filaV = booleanoOpcional(corpo.fila, { campo: 'a fila' });
  if (!filaV.ok) return { status: 400, corpo: { error: filaV.erro } };
  const pedV = textoOpcional(corpo.texto || corpo.pedido, { campo: 'o pedido', max: 4000 });
  if (!pedV.ok) return { status: 400, corpo: { error: pedV.erro } };
  let salaV = { ok: true, valor: '' }, agenteV = { ok: true, valor: '' };
  if (tipo === 'escritorio') {
    salaV = escolhaOpcional(corpo.dept, { campo: 'a sala', permitidos: SALAS_DA_BASE });
    if (!salaV.ok) return { status: 400, corpo: { error: salaV.erro } };
    agenteV = escolhaOpcional(corpo.agente, { campo: 'o agente', permitidos: agentesValidos });
    if (!agenteV.ok) return { status: 400, corpo: { error: agenteV.erro } };
  }
  const entityId = idV.valor || null;
  const entidade = entidV.valor || null;
  const aprovacao = apV.valor;
  /* 1.67.0 · `fila: true` põe a tarefa na fila em vez de a correr já. É o que o
     ciclo (`api/_ia/ciclo.mjs`) vai buscar — e o que faz sentido quando quem
     pede não pode esperar 45 s por uma resposta de um modelo. */
  const fila = filaV.valor;

  /* 1.79.0 · o pedido de uma tarefa do escritório. Guarda-se em `payload`
     (supabase/orbita_1_79_0.sql). Se a base ainda não tiver a coluna, a tarefa
     NÃO falha: o pedido vai em `entidade` com o prefixo `pedido:` e o `lerAlvo`
     sabe lê-lo. O que não se faz é perder o que o dono escreveu. */
  const pedido = pedV.valor;
  if (tipo === 'escritorio' && !pedido) {
    return { status: 400, corpo: { error: 'falta o pedido — uma tarefa do escritório sem texto não tem o que fazer' } };
  }
  const base = { kind: tipo, state: fila ? 'queued' : 'running', error: null, finished_at: null };
  let tarefa;
  /* 1.89.0 · um pedido escrito noutro tipo de trabalho também vai para `payload`.
     Sem a coluna na base, recusa-se com a razão: não se perde o que foi escrito. */
  if (tipo !== 'escritorio' && pedido) {
    const registo = {
      ...base, entity_id: entityId, entidade,
      payload: { pedido }, title: pedido.slice(0, 160),
    };
    try {
      tarefa = await repo.tarefas.insert(registo);
    } catch (e) {
      if (!semColunaNova(e)) throw e;
      /* 1.89.1 · a base cura-se sozinha: aplica o esquema versionado (idempotente)
         e escreve OUTRA vez. Só se a cura falhar é que a tarefa é recusada, com o
         motivo — e o texto continua no pedido, sem se perder. */
      const cura = await garantir(repo, env).catch((x) => ({ ok: false, motivo: x.message }));
      if (!cura?.ok) {
        /* o motivo diz-se em termos gerais: o texto original da cura pode trazer nomes de variáveis ou da base */
        return { status: 400, corpo: { error: `a base ainda não tem a coluna para o pedido escrito e a correção automática não resultou (${motivoDaCura(cura)}) — a tarefa não foi criada, para não perder o texto` } };
      }
      try {
        tarefa = await repo.tarefas.insert(registo);
      } catch (outra) {
        if (!semColunaNova(outra)) throw outra;
        return { status: 400, corpo: { error: 'a base foi corrigida mas continua sem a coluna do pedido escrito (supabase/orbita_1_79_0.sql) — a tarefa não foi criada, para não perder o texto' } };
      }
    }
  } else if (tipo === 'escritorio') {
    const registo = {
      ...base, entity_id: null, entidade: 'escritorio',
      payload: { pedido, agente: agenteV.valor, dept: salaV.valor, modelo: String(corpo?.modelo || ''), equipa: !!corpo?.equipa },
      title: String(corpo?.titulo || pedido).slice(0, 160),
    };
    try {
      tarefa = await repo.tarefas.insert(registo);
    } catch (e) {
      if (!semColunaNova(e)) throw e;
      tarefa = await repo.tarefas.insert({ ...base, entity_id: null, entidade: `pedido:${pedido}`.slice(0, 4000) });
    }
  } else {
    tarefa = await repo.tarefas.insert({ ...base, entity_id: entityId, entidade });
  }
  if (fila) {
    await repo.atividade.add('tarefa', `${TIPOS[tipo].label}: posta na fila (o ciclo leva-a quando puder)`).catch(() => null);
    return { status: 201, corpo: { tarefa, naFila: true, execucao: null } };
  }
  const r = await executarTarefa({ repo, tarefa, env, fetchImpl, motor });
  const final = await registarDesfecho(repo, tarefa, r, { aprovacao: aprovacao && r.ok });
  await repo.atividade.add('tarefa', r.ok
    ? `${TIPOS[tipo].label}: concluída com ${r.modelo}${aprovacao ? ' (à espera da tua aprovação)' : ''}`
    : `${TIPOS[tipo].label}: não passou — ${corta(r.erro, 200)}`).catch(() => null);
  return { status: 201, corpo: { tarefa: final, execucao: { ok: r.ok, modelo: r.modelo || null, ms: r.ms || 0, custo: r.custo || null, orcamento: r.orcamento || null } } };
}

/**
 * A base recusou por causa de uma coluna que a migração `orbita_1_79_0.sql`
 * acrescenta (`payload`, `title`)? Só nesse caso é que se repete a escrita com
 * o pedido em `entidade` — um erro de rede ou de chave não se disfarça.
 */
export function semColunaNova(erro) {
  if (!erro) return false;
  const col = String(erro.coluna || '');
  if (erro.semEsquema && /^(payload|title)$/i.test(col)) return true;
  return /PGRST204|Could not find the '(payload|title)' column/i.test(String(erro.message || erro));
}

/** `POST /ops/tarefas/:id/correr` — repetir uma tarefa que já existe. */
export async function correrDeNovo({ repo, tarefa, env = {}, fetchImpl = fetch, motor = null } = {}) {
  const emCurso = await repo.tarefas.patch(tarefa.id, { state: 'running', error: null, finished_at: null }).catch(() => null);
  const r = await executarTarefa({ repo, tarefa: emCurso || tarefa, env, fetchImpl, motor });
  const final = await registarDesfecho(repo, tarefa, r, { aprovacao: false });
  await repo.atividade.add('tarefa', r.ok
    ? `${tarefa.kind}: repetida e concluída com ${r.modelo}`
    : `${tarefa.kind}: repetida e não passou — ${corta(r.erro, 200)}`).catch(() => null);
  return { status: 200, corpo: { ok: r.ok, tarefa: final, execucao: { ok: r.ok, modelo: r.modelo || null, ms: r.ms || 0, custo: r.custo || null, orcamento: r.orcamento || null } } };
}
