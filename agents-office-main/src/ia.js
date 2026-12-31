/* ===========================================================================
   1.18.0 · AI CONTROL CENTER (30 out 2026)

   A cara da camada de IA. Três regras que esta vista não quebra:
     1. só diz «funcional» o que teve um teste real com sucesso;
     2. nunca mostra uma chave — mostra o NOME da variável e uma máscara;
     3. distingue «a decorrer» de «feito»: os passos vêm da base, não de uma
        animação. Enquanto o trabalho corre, esta vista pergunta ao servidor.

   A vista recebe tudo o que precisa (`api`) do mesa.js — não fala com a rede
   por sua conta, para o modo local e o modo base continuarem a passar pelo
   mesmo caminho (`call()`).
   =========================================================================== */

let relogio = null;
let relogioCarga = null;

export function pararSeguimento() {
  if (relogio) { clearInterval(relogio); relogio = null; }
}

/* ===========================================================================
   1.78.0 · «A carregar o Control Center…» NUNCA FICA PARA SEMPRE (7 nov 2026)

   O dono voltou a ver o cartão de carregamento. A causa não era a rota: era a
   vista **esperar por seis pedidos em fila antes de desenhar a primeira coisa**.
   Numa função fria da Vercel, seis pedidos são seis arranques — e um deles que
   não respondesse prendia o ecrã sem prazo nenhum, porque o `fetch` do browser
   não tem tecto.

   O que muda, e é tudo verificável:

     · cada leitura tem um PRAZO (12 s para o estado, 10 s para o resto). Passado
       o prazo, a página diz qual pedido não respondeu e oferece voltar a tentar;
     · o essencial vem primeiro: assim que `/ia/estado` chega, a página desenha
       os fornecedores e só depois pede o catálogo, o uso e as execuções — o
       cartão de carregamento deixa de tapar uma página que já podia estar lá;
     · o cartão que resta diz o que está a pedir e há quantos segundos, e conta.
       Um «a carregar» que não conta é indistinguível de um que morreu.
   =========================================================================== */

/** Uma promessa com prazo. Não aborta o pedido (o browser não deixa sempre) —
 *  mas devolve o controlo, que é o que faltava para a página não ficar presa. */
export function comPrazo(promessa, ms, oQue = 'o servidor') {
  let t = null;
  const prazo = new Promise((_, rejeitar) => {
    t = setTimeout(() => {
      rejeitar(Object.assign(new Error(`${oQue} não respondeu em ${Math.round(ms / 1000)} s`), { prazo: true }));
    }, ms);
    if (t.unref) t.unref();
  });
  return Promise.race([promessa, prazo]).finally(() => { if (t) clearTimeout(t); });
}

export const PRAZO_ESTADO_MS = 12000;
export const PRAZO_RESTO_MS = 10000;
/* 1.83.0 · o painel inteiro num pedido: um prazo só, e maior, porque já não há
   seis arranques a somar-se. */
export const PRAZO_PAINEL_MS = 15000;

function pararRelogioDeCarga() {
  if (relogioCarga) { clearInterval(relogioCarga); relogioCarga = null; }
}

/* ===========================================================================
   1.83.0 · UMA LEITURA, UM PEDIDO, E O QUE JÁ SE LEU À FRENTE (9 nov 2026)

   O dono disse, com o ecrã à frente: «A carregar o Control Center…», «a pedir o
   estado ao servidor», «Pedir outra vez» — «isto deve já estar 100% funcional,
   sem dar essa lentidão e erro de não carregar».

   A 1.78 tinha posto prazos em cada pedido, o que evitava o ecrã preso para
   sempre — mas continuava a pedir SEIS rotas (seis invocações da função, seis
   arranques a frio na Vercel) e esperava pela primeira antes de pedir as outras.
   Pôr um prazo num caminho lento não o torna rápido.

   Agora:
     · a página pede **um** caminho, `/ia/painel`, que devolve tudo de uma vez
       com as partes em paralelo do lado do servidor (ver `api/_ia/painel.mjs`);
     · antes de pedir, mostra **a última leitura que deu certo** guardada neste
       browser. Quem já abriu a página vê os fornecedores no primeiro desenho,
       com uma faixa a dizer que está a actualizar e desde quando. Um ecrã com
       dados de há um minuto é melhor do que um cartão de carregamento;
     · se `/ia/painel` não existir (instalação anterior à 1.83, ou servidor sem
       `/api`), cai no caminho antigo, rota a rota — nada se perde;
     · o que não chegou fica escrito em `parcial`: a página mostra o resto em vez
       de esconder tudo por causa de uma parte.
   =========================================================================== */

const CACHE_KEY = 'orbita.ia.painel';

function lerGuarda() {
  try {
    if (typeof localStorage === 'undefined') return null;
    const bruto = localStorage.getItem(CACHE_KEY);
    const j = bruto ? JSON.parse(bruto) : null;
    return j && j.estado && Array.isArray(j.estado.fornecedores) ? j : null;
  } catch { return null; }
}

function gravarGuarda(painel) {
  try {
    if (typeof localStorage === 'undefined') return;
    /* guarda-se o que a primeira pintura usa; se não couber, não se guarda nada
       (um erro de quota não pode estragar uma leitura que correu bem) */
    localStorage.setItem(CACHE_KEY, JSON.stringify({
      estado: painel.estado, modelos: painel.modelos, uso: painel.uso,
      runs: painel.runs, trabalhos: painel.trabalhos, gratuitos: painel.gratuitos,
      lidoEm: painel.lidoEm || new Date().toISOString(),
    }));
  } catch { /* sem storage ou sem espaço */ }
}

/** Põe na página o que veio num painel (ou numa leitura anterior). */
export function aplicarPainel(api, painel = {}) {
  if (painel.estado && Array.isArray(painel.estado.fornecedores)) api.S.ia = painel.estado;
  if (painel.modelos) api.S.iaModelos = painel.modelos;
  if (painel.uso) api.S.iaUso = painel.uso;
  if (Array.isArray(painel.runs)) api.S.iaRuns = painel.runs;
  if (Array.isArray(painel.trabalhos)) api.S.iaFila = painel.trabalhos;
  if (painel.gratuitos) api.S.iaGratuitos = painel.gratuitos;
  /* 1.87.0 · as falhas vêm no mesmo pedido. Se não chegarem, o cartão diz porquê —
     nunca fica em «A carregar as falhas…» à espera de uma leitura que não vai chegar. */
  const pf = (painel.parcial || []).find((p) => p && p.parte === 'falhas');
  if (painel.falhas) api.S.iaFalhas = painel.falhas;
  else if (pf) api.S.iaFalhas = { erroLeitura: pf.erro || 'não consegui ler as falhas' };
}

export async function carregarIA(api) {
  const desde = Date.now();
  let estado = null;
  const pintar = () => { try { api.paint && api.paint(); } catch { /* um desenho que falha não para a leitura */ } };

  api.S.iaErro = null;
  api.S.iaParcial = null;

  /* 1. o que já se leu neste browser aparece JÁ: sem cartão de carregamento */
  const guardado = lerGuarda();
  const jaTinha = !!(api.S.ia && Array.isArray(api.S.ia.fornecedores));
  if (guardado && !jaTinha) {
    aplicarPainel(api, guardado);
    api.S.iaLidoEm = guardado.lidoEm || null;
    api.S.iaLeituraAntiga = true;
  }

  /* o cartão só aparece a quem nunca leu nada; quem já tem dados vê a faixa */
  const temAlgo = !!(api.S.ia && Array.isArray(api.S.ia.fornecedores));
  api.S.iaCarregando = temAlgo ? null : { desde, passo: 'o Control Center' };
  api.S.iaActualizando = true;
  pintar();
  pararRelogioDeCarga();
  if (!temAlgo) {
    relogioCarga = setInterval(() => {
      if (!api.S.iaCarregando) { pararRelogioDeCarga(); return; }
      pintar();
    }, 1000);
    if (relogioCarga.unref) relogioCarga.unref();
  }

  /* 2. UM pedido. O servidor compõe o estado, o catálogo, o uso, as execuções,
        os trabalhos e as gratuitas em paralelo e devolve tudo junto. */
  let painel = null;
  try {
    painel = await comPrazo(api.call('/ia/painel'), PRAZO_PAINEL_MS, 'o Control Center');
  } catch (e) {
    api.S.iaErro = e?.message || 'o servidor não respondeu';
    painel = null;
  }

  if (painel && painel.estado && Array.isArray(painel.estado.fornecedores)) {
    aplicarPainel(api, painel);
    api.S.iaErro = null;
    api.S.iaLidoEm = painel.lidoEm || new Date().toISOString();
    api.S.iaLeituraAntiga = false;
    api.S.iaParcial = (painel.parcial || []).length ? painel.parcial : null;
    api.S.iaMs = painel.ms ?? null;
    if (!api.S.iaFalhas) api.S.iaFalhas = { erroLeitura: 'o servidor não mandou as falhas nesta resposta' };
    gravarGuarda(painel);
  } else {
    /* instalação anterior à 1.83 (ou servidor que não conhece `/ia/painel`):
       o caminho antigo, rota a rota, para a página não ficar sem nada */
    estado = await carregarClassico(api, desde, pintar);
  }

  api.S.ia = estado || api.S.ia || null;
  api.S.iaCarregando = null;
  api.S.iaActualizando = false;
  pararRelogioDeCarga();
  pintar();
  return api.S.ia;
}

/* O caminho da 1.78, mantido para instalações antigas. Devolve o estado lido. */
async function carregarClassico(api, desde, pintar) {
  let estado = null;
  try {
    const lido = await comPrazo(api.call('/ia/estado'), PRAZO_ESTADO_MS, 'o estado da IA');
    if (!lido || !Array.isArray(lido.fornecedores)) throw new Error('o servidor respondeu sem a lista de fornecedores');
    estado = lido;
    api.S.iaErro = null;
  } catch (e) {
    api.S.iaErro = e?.message || 'o servidor não respondeu';
    estado = api.S.ia && Array.isArray(api.S.ia.fornecedores) ? api.S.ia : null;
  }
  api.S.ia = estado || api.S.ia || null;
  if (estado) api.S.iaLidoEm = new Date().toISOString();
  /* a página já pode desenhar; o cartão sai, e o que falta é dito como parcial */
  api.S.iaCarregando = estado ? { desde, passo: 'o catálogo, o uso e as execuções', parcial: true } : null;
  pintar();

  const comPrazoCurto = (p, oQue) => comPrazo(p, PRAZO_RESTO_MS, oQue);
  const [modelos, uso, runs, fila, gratuitos, falhas] = await Promise.all([
    comPrazoCurto(api.call('/ia/modelos'), 'o catálogo de modelos').catch(() => null),
    comPrazoCurto(api.call('/ia/uso'), 'o uso').catch(() => ({ resumo: [], errosRecentes: [] })),
    comPrazoCurto(api.call('/ia/runs'), 'as execuções').catch(() => ({ runs: [] })),
    comPrazoCurto(api.call('/media/trabalhos'), 'os trabalhos de mídia').catch(() => ({ trabalhos: [] })),
    comPrazoCurto(api.call('/ia/gratuitos'), 'as gratuitas').catch(() => null),
    /* 1.87.0 · o painel «Falhas» (A5). Se não responder, o cartão diz porquê. */
    comPrazoCurto(api.call('/ops/falhas'), 'as falhas').catch((e) => ({ erroLeitura: e?.message || 'o servidor não respondeu' })),
  ]);
  api.S.iaFalhas = falhas && !falhas.erroLeitura ? falhas : { erroLeitura: falhas?.erroLeitura || 'não consegui ler as falhas' };
  api.S.iaUso = uso;
  api.S.iaRuns = runs.runs || [];
  api.S.iaFila = fila.trabalhos || [];
  api.S.iaGratuitos = gratuitos;
  api.S.iaModelos = modelos;
  return api.S.ia;
}

export async function abrirRun(api, id) {
  api.S.iaRun = await api.call(`/ia/runs/${id}`);
  seguir(api, id);
  return api.S.iaRun;
}

/** Pergunta ao servidor pelo estado do trabalho até ele fechar. */
export function seguir(api, runId) {
  pararSeguimento();
  relogio = setInterval(async () => {
    try {
      const r = await api.call(`/ia/runs/${runId}`);
      api.S.iaRun = r;
      api.paint();
      const estado = r?.run?.estado;
      if (['concluido', 'parcial', 'falhou', 'cancelado'].includes(estado)) {
        pararSeguimento();
        api.S.iaRuns = (await api.call('/ia/runs').catch(() => ({ runs: [] }))).runs || [];
        api.paint();
      }
    } catch {
      pararSeguimento();
    }
  }, 2500);
}

/* ---------------- peças visuais ---------------- */
const etiqueta = (texto, tipo = '') => `<span class="ia-tag ${tipo}">${texto}</span>`;

const ESTADO_FORNECEDOR = {
  funcional: { texto: 'funcional', tipo: 'ok', porque: 'teste real com sucesso' },
  erro: { texto: 'com erro', tipo: 'bad', porque: 'o último teste falhou' },
  por_testar: { texto: 'por testar', tipo: 'warn', porque: 'tem chave, mas ainda não provou nada' },
  sem_chave: { texto: 'sem chave', tipo: '', porque: 'falta a variável de ambiente' },
  desligado: { texto: 'desligado', tipo: '', porque: 'desligado à mão' },
};

const ESTADO_RUN = {
  novo: ['à espera', 'warn'], a_planear: ['a planear', 'warn'], a_executar: ['a trabalhar', 'warn'],
  aguarda_aprovacao: ['espera aprovação', 'warn'], concluido: ['concluído', 'ok'],
  parcial: ['parcial', 'warn'], falhou: ['falhou', 'bad'], cancelado: ['cancelado', ''],
};

/* ---------------- 1.87.1 · o alerta de fornecedor que caiu ----------------
   `alertas` vem de `/ia/uso` e de `/ops/falhas`: cada um é um fornecedor com 3 ou
   mais falhas seguidas nas últimas 24 h. Sem alertas, não se desenha nada. */
export function alertasDeFornecedores(alertas, { esc, when }) {
  if (!Array.isArray(alertas) || !alertas.length) return '';
  return alertas.map((a) => `<div class="ia-faixa bad" role="alert"><b>${esc(a.fornecedor || 'Fornecedor')} caiu.</b>
    ${esc(String(a.falhasSeguidas || '?'))} pedidos seguidos falharam${a.desde ? ` · última resposta boa: ${esc(when(a.desde))}` : ' · nunca respondeu bem nesta base'}.
    Último erro: ${esc(a.erro || 'sem motivo guardado')}.</div>`).join('');
}

/* ---------------- 1.87.0 · o painel «Falhas» (A5) ----------------
   Quantas falharam, por origem, e a última falha real com a hora e o erro que a
   origem guardou. Uma origem sem leitura diz porquê — nunca «0» por omissão. */
export function cartaoFalhas(f, { esc, when }) {
  const cabeca = '<h3 style="margin-top:0">Falhas</h3>';
  if (!f) return `<div class="card">${cabeca}<div class="ia-faixa warn" role="status">A carregar as falhas…</div></div>`;
  if (f.erroLeitura) {
    return `<div class="card">${cabeca}<div class="ia-faixa bad">Não consegui ler as falhas: ${esc(f.erroLeitura)}</div>
      <p class="ia-sub" style="margin-top:0">O resto da página continua a funcionar. Tenta outra vez daqui a pouco.</p></div>`;
  }
  const dias = Number(f.janelaDias) || 7;
  const semLeitura = Number(f.origensSemLeitura) || 0;
  /* 1.90.1 · A5 · sem leitura dos usos, a ausência de alertas não é um «tudo bem» */
  const semAlertas = f.alertasLidos === false && f.alertasIndisponiveis
    ? `<div class="ia-faixa warn" role="status">${esc(f.alertasIndisponiveis)}</div>` : '';
  const avisos = alertasDeFornecedores(f.alertas, { esc, when }) + semAlertas;
  const faixa = f.total > 0
    ? `<div class="ia-faixa ${f.ultimas24h > 0 ? 'bad' : 'warn'}">${esc(f.frase || `${f.total} falha(s) nos últimos ${dias} dias`)}</div>`
    : `<div class="ia-faixa ${semLeitura ? 'warn' : 'ok'}">${esc(f.frase || `nenhuma falha nos últimos ${dias} dias`)}</div>`;
  const linhas = (f.porOrigem || []).map((o) => {
    if (o.indisponivel) {
      return `<tr><td><b>${esc(o.rotulo)}</b><div class="ia-sub">${esc(o.onde || '')}</div></td>
        <td colspan="3"><span class="ia-sub">sem leitura — ${esc(o.indisponivel)}</span></td></tr>`;
    }
    const ult = o.ultimo
      ? `<div>${esc(when(o.ultimo.quando))} · ${esc(o.ultimo.quem || '')}</div><div class="ia-sub">${esc(o.ultimo.erro || '')}</div>`
      : '<span class="ia-sub">—</span>';
    return `<tr><td><b>${esc(o.rotulo)}</b><div class="ia-sub">${esc(o.onde || '')}</div></td>
      <td>${esc(String(o.total))}</td><td>${esc(String(o.ultimas24h))}</td><td>${ult}</td></tr>`;
  }).join('');
  const recentes = (f.recentes || []).slice(0, 10);
  return `<div class="card">${cabeca}
    <p class="ia-sub" style="margin-top:0">Últimos ${esc(String(dias))} dias, por origem. Cada linha é uma falha que a própria origem registou.</p>
    ${avisos}
    ${faixa}
    <table class="ia-tab"><thead><tr><th>Origem</th><th>Falhas (${esc(String(dias))} d)</th><th>Últimas 24 h</th><th>Última falha</th></tr></thead><tbody>${linhas}</tbody></table>
    ${recentes.length ? `<h4>Mais recentes</h4><ul class="ia-erros">${recentes.map((r) => `<li><b>${esc(r.quem || '')}</b> · ${esc(when(r.quando))} — ${esc(r.titulo || '')}: ${esc(r.erro || '')}</li>`).join('')}</ul>` : ''}
  </div>`;
}

export function vistaIA(S, { esc, hhmm, when }) {
  const ia = S.ia;
  if (!ia) {
    if (S.iaErro) {
      return `<div class="wrap"><div class="card">
        <h3 style="margin-top:0">Não consegui ler o estado da IA</h3>
        <div class="ia-faixa bad">${esc(S.iaErro)}</div>
        <p class="ia-sub" style="margin-top:0">O resto da mesa continua a funcionar — só esta página precisa do servidor.
          Uma versão publicada anterior à 1.33 não tem a rota <code>/ia/estado</code>; nesse caso o que está aqui é o que o browser sabe, e provar modelos exige o servidor.</p>
        <div class="ia-acts"><button class="btn primary small" data-act="ia-recarregar">Tentar outra vez</button></div>
      </div></div>`;
    }
    /* 1.78.0 · o cartão diz o que está a ser pedido e há quantos segundos — e
       oferece o mesmo botão que a vista de erro. Um «a carregar» mudo é
       indistinguível de um que já morreu. */
    const c = S.iaCarregando || null;
    const seg = c?.desde ? Math.max(0, Math.round((Date.now() - c.desde) / 1000)) : null;
    const oQue = c?.passo ? `a pedir ${esc(c.passo)} ao servidor — um pedido só, com tudo lá dentro` : 'a pedir o estado ao servidor';
    const demora = seg != null && seg >= 6
      ? `<div class="ia-faixa warn" role="status">Está a demorar mais do que o costume (${seg} s). O prazo é de ${Math.round(PRAZO_PAINEL_MS / 1000)} s — se passar, esta página diz qual pedido não respondeu, em vez de ficar à espera.</div>`
      : '';
    return `<div class="wrap"><div class="card empty"><h3>A carregar o Control Center…</h3>
      <p class="ia-sub">${oQue}${seg != null ? ` · <b>${seg} s</b>` : ''}</p>
      ${demora}
      <div class="ia-acts"><button class="btn quiet small" data-act="ia-recarregar">Pedir outra vez</button></div>
    </div></div>`;
  }

  const listaFornecedores = Array.isArray(ia.fornecedores) ? ia.fornecedores : [];
  const prontos = listaFornecedores.filter((f) => f.estado === 'funcional');
  const comChave = listaFornecedores.filter((f) => f.configurado);
  /* 1.19.0 · os fornecedores do freellmapi vêm em dois grupos: os que este
     cliente sabe falar e os que não (dialeto próprio, sem base). Não se
     esconde nenhum: os que não servem dizem porquê, numa linha. */
  const nucleo = listaFornecedores.filter((f) => (f.familia || 'nucleo') !== 'freellmapi');
  const extra = listaFornecedores.filter((f) => f.familia === 'freellmapi');
  const extraOk = extra.filter((f) => f.estado !== 'inutilizavel');
  const extraNao = extra.filter((f) => f.estado === 'inutilizavel');
  const semChave = comChave.filter((f) => f.semChave).length;
  const uso = S.iaUso || { resumo: [] };

  /* 1.83.0 · de onde veio o que está no ecrã. Três estados honestos, e todos
     deixam a página utilizável — nenhum tapa os dados com um cartão:
       · a actualizar, com dados de há pouco à frente (faixa azul, sem bloquear);
       · leitura parcial: o servidor respondeu, mas uma parte não chegou;
       · leitura antiga: o servidor não respondeu agora, mostra-se a última. */
  const quandoLido = S.iaLidoEm ? String(S.iaLidoEm) : null;
  const estadoDaLeitura = S.iaActualizando
    ? `<div class="ia-faixa info" role="status"><b>A actualizar.</b> O que está abaixo é a leitura${quandoLido ? ` de ${esc(quandoLido)}` : ' anterior'} — a página já responde, não precisa de esperar.
        ${S.iaErro ? '' : '<span class="ia-sub">Um pedido só: o servidor devolve o estado, o catálogo, o uso, as execuções e as gratuitas na mesma resposta.</span>'}</div>`
    : S.iaParcial && S.iaParcial.length
      ? `<div class="ia-faixa warn"><b>Leitura parcial.</b> Não chegaram: ${S.iaParcial.map((p) => `${esc(p.parte)} (${esc(p.erro || 'sem resposta')})`).join(' · ')}. O resto está completo.
          <button class="btn quiet small" data-act="ia-recarregar" style="margin-left:8px">Pedir outra vez</button></div>`
      : S.iaLeituraAntiga && !S.iaErro
        ? `<div class="ia-faixa warn"><b>Leitura anterior.</b> Ainda não confirmei com o servidor${quandoLido ? ` — isto é de ${esc(quandoLido)}` : ''}.
            <button class="btn quiet small" data-act="ia-recarregar" style="margin-left:8px">Actualizar agora</button></div>`
        : '';

  const falhaAoLer = S.iaErro
    ? `<div class="ia-faixa warn"><b>Não consegui actualizar agora.</b> ${esc(S.iaErro)} — o que está abaixo é a última leitura que deu certo.
        <button class="btn quiet small" data-act="ia-recarregar" style="margin-left:8px">Tentar outra vez</button></div>`
    : '';

  const aviso = ia.modo === 'local'
    ? `<div class="ia-faixa bad"><b>Modo local.</b> ${esc(ia.motivo || 'a IA corre no servidor')}.
        O resto da mesa funciona aqui; o Control Center só ganha vida quando a página estiver a falar com o \`/api\` (que é o caso do site publicado).</div>`
    : ia.pronto
    ? `<div class="ia-faixa ok"><b>Motor operacional.</b> ${comChave.length} fornecedor(es) prontos${semChave ? ` (${semChave} sem chave, por desenho)` : ''}; ${prontos.length} com teste real bem-sucedido.
        ${prontos.length ? '' : ' Ainda nenhum foi testado — usa «Testar» na linha do fornecedor: só isso conta como prova.'}
        ${S.iaGratuitos?.estado?.frase ? `<div class="ia-sub">${esc(S.iaGratuitos.estado.frase)}${S.iaGratuitos.medidoEm ? ` · medido em ${esc(S.iaGratuitos.medidoEm)}` : ''}</div>` : ''}</div>`
    : `<div class="ia-faixa bad"><b>Sem motor.</b> Nenhum fornecedor está ligado nesta instalação.
        Os agentes não correm e as tarefas dizem isso mesmo. As chaves vivem no servidor: quem as põe
        é o dono, em Configurações → Centro de Controlo, onde cada serviço diz o que falta — aqui não
        se mostra configuração, mostra-se trabalho. O separador «Fornecedores» lista os limites de cada um.</div>`;

  /* 1.33.0 · «IA gratuita» — a pergunta é sempre a mesma: «o que é que funciona
     mesmo?». A resposta separa o que tem resposta registada do que só existe e
     está pronto. Os «por provar» aparecem, mas não como funcionais: sem verde,
     sem botão de usar, com a razão à vista. */
  const gr = S.iaGratuitos || null;
  const grProvados = gr?.modelos || [];
  const grPorProvar = gr?.porProvar || [];
  const grCadeia = gr?.cadeia || {};
  const trabalhos = [
    ['plano', 'planear'], ['codigo', 'código'], ['texto', 'texto'],
    ['investigar', 'investigar'], ['revisao', 'revisão'], ['visao', 'visão'],
  ].filter(([id]) => (grCadeia[id] || []).length);
  const cartaoGratuitos = !gr ? '' : `<div class="card">
      <h3 style="margin-top:0">IA gratuita <span class="ia-sub">· ${gr.total} provados · ${gr.totalPorProvar} por provar</span>
        ${gr.modo === 'local' ? '' : '<span style="float:right"><button class="btn quiet small" data-act="ia-descobrir-todos">Descobrir modelos</button> <button class="btn quiet small" data-act="ia-provar-todas">Provar todas as sem chave</button></span>'}</h3>
      <p class="ia-sub" style="margin-top:0">${esc(gr.estado?.frase || 'sem medição')}${gr.medidoEm ? ` · medido em ${esc(gr.medidoEm)}` : ''}</p>
      ${grProvados.length ? `<table class="ia-tab">
        <thead><tr><th>Modelo</th><th>Fornecedor</th><th>Medido</th><th>Serve para</th></tr></thead>
        <tbody>${grProvados.map((m) => `<tr class="ia-ok">
          <td><b>${esc(m.modelo)}</b> ${etiqueta('provado', 'ok')}</td>
          <td>${esc(m.fornecedor || m.fornec)}${m.keyless || m.semChave ? ` <span class="ia-sub">sem chave</span>` : ''}</td>
          <td>${esc(m.medidoMs != null ? `${m.medidoMs} ms` : '—')}${m.nota ? `<div class="ia-sub">${esc(m.nota)}</div>` : ''}</td>
          <td>${(m.etiquetas || []).map((e) => etiqueta(esc(e), '')).join(' ')}</td>
        </tr>`).join('')}</tbody>
      </table>` : '<div class="ia-faixa warn">Nenhum gratuito com resposta registada. O que está ligado aparece abaixo como <b>por provar</b> — não conta como funcional.</div>'}
      ${grPorProvar.length ? `<details style="margin-top:10px"><summary class="ia-sub">${grPorProvar.length} por provar — existem e estão prontos, mas ainda não responderam</summary>
        <table class="ia-tab" style="margin-top:8px">
          <thead><tr><th>Modelo</th><th>Fornecedor</th><th>Estado</th><th></th></tr></thead>
          <tbody>${grPorProvar.map((m) => `<tr>
            <td class="ia-mono">${esc(m.modelo)}</td>
            <td>${esc(m.fornecedor || m.fornec)}${m.semChave ? ` <span class="ia-sub">sem chave</span>` : ''}${m.descoberto ? ` ${etiqueta('descoberto', '')}` : ''}</td>
            <td>${etiqueta('por provar', 'warn')}<div class="ia-sub">${esc(m.nota || (m.semChave ? 'não precisa de chave; falta a primeira resposta' : 'pronto, falta a primeira resposta'))}</div></td>
            <td class="ia-acts">${gr.modo === 'local' ? '<span class="ia-sub">precisa do servidor</span>' : `<button class="btn quiet small" data-act="ia-provar" data-fornec="${esc(m.fornec)}" data-modelo="${esc(m.modelo)}">Provar</button>`}</td>
          </tr>`).join('')}</tbody>
        </table>
        <div class="ia-sub">Provar faz <b>um</b> pedido curto a este modelo e guarda o resultado em <code>/ia/uso</code>. Só depois de responder é que passa a provado.</div>
      </details>` : ''}
      ${trabalhos.length ? `<div class="ia-sub" style="margin-top:10px"><b>Por tipo de trabalho</b> (a ordem em que seriam tentados):</div>
        ${trabalhos.map(([id, nome]) => `<div class="ia-sub" style="margin-top:2px"><b>${nome}</b> · ${(grCadeia[id] || []).map((x) => esc(`${x.fornec}/${x.modelo}`)).join(' → ')}</div>`).join('')}` : ''}
      ${gr.nota ? `<div class="ia-sub" style="margin-top:8px">${esc(gr.nota)}</div>` : ''}
    </div>`;

  /* 1.43.0 · «todos os modelos» — o pedido foi explícito: a mesa mostrava um
     contador e não a lista. Aqui está a lista real do que o motor pode usar
     AGORA (declarado + descoberto nos fornecedores), com o estado honesto de
     cada um: provado, descoberto, ou só declarado. Nada aparece como
     «funcional» sem uma resposta registada. */
  const catalogo = gr?.catalogo || [];
  const porFornecedor = new Map();
  for (const m of catalogo) {
    if (!porFornecedor.has(m.fornec)) porFornecedor.set(m.fornec, []);
    porFornecedor.get(m.fornec).push(m);
  }
  const grupos = [...porFornecedor.entries()]
    .map(([fornec, lista]) => ({ fornec, nome: lista[0]?.fornecedor || fornec, lista }))
    .sort((a, b) => b.lista.length - a.lista.length);
  const provadosSet = new Set([...(grProvados || []).map((m) => `${m.fornec || m.fornecedor}\u0000${m.modelo}`),
    ...(gr?.medido || []).map((m) => `${m.fornec}\u0000${m.modelo}`)]);
  const cartaoModelos = !catalogo.length ? '' : `<div class="card">
      <h3 style="margin-top:0">Modelos no motor <span class="ia-sub">· ${catalogo.length} em ${grupos.length} fornecedor(es) · ${catalogo.filter((m) => provadosSet.has(`${m.fornec}\u0000${m.modelo}`)).length} provados</span>
        ${gr?.modo === 'local' ? '' : `<span style="float:right"><button class="btn quiet small" data-act="ia-provar-lote">Provar os por provar</button> <button class="btn quiet small" data-act="ia-descobrir-todos">Descobrir modelos</button></span>`}</h3>
      <p class="ia-sub" style="margin-top:0">Tudo o que a cadeia pode escolher neste momento. «Provado» = há uma resposta registada; «descoberto» = o fornecedor disse que o tem (ainda sem resposta nossa); «com chave» = só existe no tier com chave.</p>
      ${grupos.map((g) => `<details ${g.lista.length > 6 ? '' : 'open'} style="margin-top:8px">
        <summary><b>${esc(g.nome)}</b> <span class="ia-sub">· ${g.lista.length} modelo(s)${g.lista.some((m) => m.descoberto) ? ' · inclui descobertos' : ''}</span></summary>
        <table class="ia-tab" style="margin-top:6px">
          <thead><tr><th>Modelo</th><th>Serve para</th><th>Estado</th><th></th></tr></thead>
          <tbody>${g.lista.map((m) => {
            const provado = provadosSet.has(`${m.fornec}\u0000${m.modelo}`);
            const estado = provado ? etiqueta('provado', 'ok')
              : m.soComChave ? etiqueta('com chave', 'warn')
              : m.descoberto ? etiqueta('descoberto', '')
              : etiqueta('declarado', '');
            return `<tr class="${provado ? 'ia-ok' : ''}">
              <td class="ia-mono">${esc(m.modelo)}${m.janela ? `<div class="ia-sub">${Math.round(m.janela / 1000)}k de contexto</div>` : ''}</td>
              <td>${(m.etiquetas || []).map((e) => etiqueta(esc(e), '')).join(' ')}</td>
              <td>${estado}${m.semChave ? ' <span class="ia-sub">sem chave</span>' : ''}</td>
              <td class="ia-acts">${provado || gr?.modo === 'local' ? '' : `<button class="btn quiet small" data-act="ia-provar" data-fornec="${esc(m.fornec)}" data-modelo="${esc(m.modelo)}">Provar</button>`}</td>
            </tr>`;
          }).join('')}</tbody>
        </table>
      </details>`).join('')}
    </div>`;

  const linhaFornecedor = (f) => {
    const st = ESTADO_FORNECEDOR[f.estado] || ESTADO_FORNECEDOR.sem_chave;
    const teste = f.ultimoTeste
      ? `${f.ultimoTeste.ok ? 'ok' : 'falhou'} · ${f.ultimoTeste.ms != null ? `${f.ultimoTeste.ms} ms` : '—'} · ${when(f.ultimoTeste.quando)}`
      : 'nunca';
    return `<tr class="${f.estado === 'funcional' ? 'ia-ok' : ''}">
      <td><b>${esc(f.nome)}</b> ${f.semChave ? etiqueta('sem chave', 'ok') : ''}<div class="ia-sub">${esc(f.limites || '')}</div></td>
      <td class="ia-mono">${f.semChave ? '<span class="ia-sub">não precisa</span>' : f.configurado ? `${esc(f.variavel)}<div class="ia-sub">${esc(f.chaveMascarada)}</div>` : `<span class="ia-sub">${esc(f.variavel || '')}</span>`}</td>
      <td>${etiqueta(st.texto, st.tipo)}<div class="ia-sub">${esc(st.porque)}</div></td>
      <td>${esc(teste)}</td>
      <td class="ia-acts">
        <button class="btn quiet small" data-act="ia-testar" data-id="${f.id}" ${!f.configurado ? 'disabled title="sem chave"' : ''}>Testar</button>
        <button class="btn quiet small" data-act="ia-descobrir" data-id="${f.id}" ${!f.configurado ? 'disabled' : ''}>Modelos</button>
        <button class="btn quiet small" data-act="ia-desligar" data-id="${f.id}" data-ligado="${f.desligado ? '0' : '1'}" ${!f.configurado ? 'disabled' : ''}>${f.desligado ? 'Ligar' : 'Desligar'}</button>
      </td>
    </tr>`;
  };

  const agentes = (ia.agentes || []).map((a) => {
    const opcoes = [];
    for (const f of (ia.fornecedores || []).filter((x) => x.configurado && !x.desligado)) {
      for (const m of (f.modelosDescobertos || f.descobertos || [])) opcoes.push(`${f.id}::${m}`);
    }
    /* 1.50.0 · o estado passou a trazer `escolha: { fornecedor, modelo }` (e
       `modelo` como texto). Aceitam-se as duas formas: a versão antiga mandava
       um objecto em `modelo`, e uma mesa antiga a falar com um servidor novo
       não pode rebentar por causa disso. */
    const escolha = a.escolha || (a.modelo && typeof a.modelo === 'object' ? a.modelo : null);
    const escolhido = escolha ? `${escolha.fornecedor || ''}::${escolha.modelo || ''}` : '';
    if (escolhido && !opcoes.includes(escolhido)) opcoes.unshift(escolhido);
    return `<tr>
      <td><b>${esc(a.numero)} ${esc(a.nome)}</b><div class="ia-sub">${esc(a.papel)}</div></td>
      <td class="ia-sub">${esc((a.ferramentas || []).join(', ') || 'nenhuma')}</td>
      <td>
        <select data-act="ia-preferido" data-id="${a.id}" class="ia-select">
          <option value="">automático (router)</option>
          ${opcoes.map((o) => `<option value="${esc(o)}" ${o === escolhido ? 'selected' : ''}>${esc(o.replace('::', ' · '))}</option>`).join('')}
        </select>
        ${opcoes.length ? '' : '<div class="ia-sub">sem modelos descobertos — testa um fornecedor para ver a lista real</div>'}
      </td>
    </tr>`;
  }).join('');

  /* 1.84.0 · O ELENCO — a peça que faltava para o Control Center dizer a mesma
     coisa que o escritório. Antes: esta página mostrava 8 agentes e a cena
     tinha 47 lugares, sem nada que ligasse os dois. Agora diz, em números do
     servidor, quantos lugares existem, quantos têm trabalho próprio e quantos
     são consultivos — e lista-os por sala, com a marca de cada um. */
  const el = ia.elenco || null;
  const cartaoElenco = !el ? '' : (() => {
    const salas = el.porSala || [];
    const semRotina = (el.agentes || []).filter((a) => a.consultivo);
    return `<div class="card">
      <h3 style="margin-top:0">O elenco <span class="ia-sub">· ${esc(el.resumo || '')}</span></h3>
      <p class="ia-sub" style="margin-top:0">${esc(el.motoresNota || '')}</p>
      <div class="ia-grade">
        ${salas.map((s) => `<div class="ia-ferramenta">
          <b>${esc(s.nome)}</b> ${etiqueta(`${s.agentes.length} lugares`, '')}
          ${s.comRotina ? etiqueta(`${s.comRotina} com trabalho`, 'ok') : ''}
          <div class="ia-sub" style="margin-top:4px">${s.agentes.map((id) => {
            const a = (el.agentes || []).find((x) => x.id === id) || {};
            return `<span title="${esc(a.papel || '')} — ${esc(a.faz || '')}">${a.temRotina ? '<b>' : ''}${esc(a.nome || id)}${a.temRotina ? '</b>' : ''}</span>`;
          }).join(' · ')}</div>
        </div>`).join('')}
      </div>
      <details style="margin-top:10px"><summary class="ia-sub">Quem tem trabalho próprio e quem é consultivo</summary>
        <table class="ia-tab" style="margin-top:8px">
          <thead><tr><th>Lugar</th><th>Sala</th><th>Papel</th><th>Trabalho próprio</th></tr></thead>
          <tbody>${(el.agentes || []).filter((a) => a.temRotina).map((a) => `<tr class="ia-ok">
            <td><b>${esc(a.nome)}</b></td><td class="ia-sub">${esc(a.salaNome)}</td>
            <td class="ia-sub">${esc(a.papel)}</td>
            <td>${(a.rotinas || []).map((k) => etiqueta(esc(k), 'ok')).join(' ')}</td></tr>`).join('')}
          </tbody>
        </table>
        ${semRotina.length ? `<div class="ia-sub" style="margin-top:8px"><b>${semRotina.length} consultivos</b> — existem no escritório e têm papel escrito, mas nenhum tipo de tarefa acaba num posto deles. Não se apresenta isto como trabalho: ${semRotina.map((a) => esc(a.nome)).join(' · ')}</div>` : ''}
      </details>
      ${(el.tiposDeTrabalho || []).length ? `<div class="ia-sub" style="margin-top:10px"><b>Tipos de trabalho</b> (o que o motor sabe pedir, e a quem):</div>
        ${el.tiposDeTrabalho.map((t) => `<div class="ia-sub" style="margin-top:2px"><b>${esc(t.titulo || t.kind)}</b> · ${t.posto ? esc(t.posto) : 'vai para o agente escolhido no pedido'}</div>`).join('')}` : ''}
    </div>`;
  })();

  const run = S.iaRun?.run;
  const passos = S.iaRun?.passos || [];
  const [rotuloRun, tipoRun] = ESTADO_RUN[run?.estado] || ['—', ''];
  const aCorrer = ['a_planear', 'a_executar'].includes(run?.estado);
  /* retomar só faz sentido quando há plano gravado e a execução parou a meio */
  const podeRetomar = !aCorrer && !!run?.plano?.passos?.length && ['falhou', 'parcial', 'cancelado', 'aguarda_aprovacao'].includes(run?.estado);

  const painelRun = run ? `
    <div class="card ia-run">
      <div class="ia-run-head">
        <div><h3 style="margin:0">${esc(run.objetivo)}</h3>
          <div class="ia-sub">${etiqueta(rotuloRun, tipoRun)} ${run.modelo ? `· ${esc(run.fornecedor)} / ${esc(run.modelo)}` : ''} ${run.criado ? `· ${when(run.criado)}` : ''}</div>
        </div>
        <div class="ia-acts">
          ${aCorrer ? `<button class="btn quiet small" data-act="ia-cancelar" data-id="${run.id}">Cancelar</button>` : ''}
          ${podeRetomar ? `<button class="btn primary small" data-act="ia-retomar" data-id="${run.id}">Retomar do passo em falta</button>` : ''}
          <button class="btn quiet small" data-act="ia-recarregar">Actualizar</button>
        </div>
      </div>
      ${run.plano?.passos?.length ? `<ol class="ia-plano">${run.plano.passos.map((p) => `<li><b>${esc(p.agente)}</b> — ${esc(p.titulo)}<div class="ia-sub">${esc(p.instrucao)}</div></li>`).join('')}</ol>` : `<div class="ia-sub">${aCorrer ? 'o Orchestrator está a preparar o plano…' : 'sem plano gravado'}</div>`}
      ${passos.length ? `<table class="ia-tab"><thead><tr><th>#</th><th>Agente</th><th>Passo</th><th>Modelo</th><th>Ferramentas</th><th>Duração</th><th>Estado</th></tr></thead><tbody>
        ${passos.map((p) => `<tr>
          <td>${p.ordem}</td><td>${esc(p.agente || '')}</td>
          <td>${esc(p.titulo || '')}<div class="ia-sub">${esc(String(p.saida || p.erro || '').slice(0, 220))}</div></td>
          <td class="ia-mono">${esc(p.fornecedor || '')}${p.modelo ? ` / ${esc(p.modelo)}` : ''}</td>
          <td>${(p.ferramentas || []).length ? p.ferramentas.map((f) => etiqueta(`${esc(f.nome)} ${f.ok ? '✓' : '✗'}`, f.ok ? 'ok' : 'bad')).join(' ') : '<span class="ia-sub">—</span>'}</td>
          <td>${p.duracao_ms ? `${p.duracao_ms} ms` : '—'}</td>
          <td>${etiqueta(p.estado || '', p.estado === 'concluido' ? 'ok' : p.estado === 'falhou' ? 'bad' : 'warn')}</td>
        </tr>`).join('')}
      </tbody></table>` : ''}
      ${run.revisao ? `<div class="ia-revisao"><b>Revisão:</b> ${etiqueta(run.revisao.decisao || '', run.revisao.decisao === 'aprovado' ? 'ok' : run.revisao.decisao === 'rejeitado' ? 'bad' : 'warn')}
        <div class="ia-sub">${esc(run.revisao.justificacao || '')}</div></div>` : ''}
      ${run.resultado ? `<details class="ia-resultado"><summary>Resultado</summary><pre>${esc(run.resultado)}</pre></details>` : ''}
      ${run.erro ? `<div class="ia-erro">${esc(run.erro)}</div>` : ''}
      ${run.artefactos?.limites?.length ? `<div class="ia-sub" style="margin-top:8px"><b>Limites declarados:</b> ${run.artefactos.limites.map(esc).join(' · ')}</div>` : ''}
    </div>` : '';

  const runsRecentes = (S.iaRuns || []).slice(0, 8).map((r) => `<tr class="ia-linha-run" data-act="ia-abrir" data-id="${r.id}">
      <td>${esc(String(r.objetivo).slice(0, 70))}</td>
      <td>${etiqueta(...(ESTADO_RUN[r.estado] || ['—', '']))}</td>
      <td class="ia-sub">${esc(r.fornecedor || '')}${r.modelo ? ` / ${esc(r.modelo)}` : ''}</td>
      <td class="ia-sub">${r.criado ? when(r.criado) : ''}</td>
    </tr>`).join('');

  const usoLinhas = (uso.resumo || []).map((u) => `<tr>
      <td>${esc(u.fornecedor)}</td><td>${u.pedidos}</td><td>${u.ok}</td><td>${u.erros}</td>
      <td>${u.latenciaMediaMs != null ? `${u.latenciaMediaMs} ms` : '—'}</td><td>${u.tokens}</td>
    </tr>`).join('');

  /* ---------------- 1.50.0 · a conversa, com a IA à escolha ---------------- */
  const chat = S.iaChat || { agente: 'research', escolha: '', mensagens: [] };
  const agentesDoChat = Array.isArray(ia.agentes) ? ia.agentes : [];
  const modelosDoChat = Array.isArray(S.iaModelos?.fornecedores) ? S.iaModelos.fornecedores : [];
  const opcoesDeModelo = modelosDoChat
    .filter((f) => (f.catalogo && f.catalogo.length) || (f.descobertos && f.descobertos.length))
    .map((f) => {
      const estado = f.desligado ? 'desligado' : (f.comChave ? 'com chave' : 'sem chave');
      const modelos = [
        ...(f.catalogo || []).map((m) => m.modelo),
        ...(f.descobertos || []).map((d) => (typeof d === 'string' ? d : d.modelo)).filter(Boolean),
      ];
      const unicos = [...new Set(modelos)].slice(0, 30);
      return `<optgroup label="${esc(f.nome || f.id)} · ${esc(estado)}">${unicos.map((m) =>
        `<option value="${esc(f.id)}|${esc(m)}" ${chat.escolha === `${f.id}|${m}` ? 'selected' : ''}>${esc(m)}</option>`).join('')}</optgroup>`;
    }).join('');
  const agenteAtual = agentesDoChat.find((a) => a.id === chat.agente) || agentesDoChat[0] || null;
  const mensagens = (chat.mensagens || []).map((m) => (m.quem === 'tu'
    ? `<div class="ia-msg eu"><b>tu</b><div>${esc(m.texto)}</div></div>`
    : m.quem === 'erro'
      ? `<div class="ia-msg erro"><b>não respondeu</b><div>${esc(m.texto)}</div></div>`
      : `<div class="ia-msg ia"><b>${esc(m.agente || 'agente')}</b><div>${esc(m.texto)}</div>
           <div class="ia-sub">${esc(m.meta || '')}</div></div>`)).join('');
  const cartaoConversa = `<div class="card">
    <h3 style="margin-top:0">Conversa <span class="ia-sub">· com a IA que escolheres</span></h3>
    <p class="ia-sub" style="margin-top:0">Escolhe o agente e o modelo desta conversa. A lista é a real
      (${modelosDoChat.length} fornecedor(es), ${S.iaModelos?.totalModelosCatalogo || 0} modelos no catálogo); «automático» deixa o router
      decidir. A escolha vale para esta conversa e pode ser fixada para o agente.</p>
    <div class="ia-acts" style="gap:6px;flex-wrap:wrap;margin-bottom:8px">
      <select class="ia-select" data-act="ia-chat-mudar" data-qual="agente" ${agentesDoChat.length ? '' : 'disabled'}>
        ${agentesDoChat.map((a) => `<option value="${esc(a.id)}" ${a.id === chat.agente ? 'selected' : ''}>${esc(a.nome)}</option>`).join('')}
      </select>
      <select class="ia-select" data-act="ia-chat-mudar" data-qual="escolha" style="min-width:220px">
        <option value="">automático${agenteAtual?.escolha ? ` (${esc(agenteAtual.escolha.fornecedor || '')}/${esc(agenteAtual.escolha.modelo || '')})` : ''}</option>
        ${opcoesDeModelo}
      </select>
      <button class="btn quiet small" data-act="ia-chat-fixar" title="gravar esta escolha para o agente">Fixar para o agente</button>
      ${mensagens ? '<button class="btn quiet small" data-act="ia-chat-limpar">Limpar</button>' : ''}
    </div>
    ${mensagens ? `<div class="ia-chat" id="iaChatLog">${mensagens}</div>` : '<div class="ia-sub" style="margin-bottom:8px">Ainda sem mensagens nesta conversa.</div>'}
    <textarea id="iaChatTexto" class="ia-input" rows="2" maxlength="8000" placeholder="Escreve o que precisas — a resposta vem do modelo escolhido, não de um exemplo."></textarea>
    <div class="ia-acts" style="margin-top:8px;justify-content:flex-end">
      <button class="btn primary small" data-act="ia-chat-enviar" ${ia.pronto ? '' : 'disabled title="sem motor configurado"'}>Enviar</button>
    </div>
    ${ia.pronto ? '' : '<div class="ia-sub">Sem motor configurado, esta conversa não inventa resposta: o botão fica desligado até haver um.</div>'}
  </div>`;

  return `<div class="wrap">
    ${estadoDaLeitura}
    ${falhaAoLer}
    ${aviso}

    ${cartaoConversa}
    ${cartaoGratuitos}
    ${cartaoModelos}

    <div class="card">
      <h3 style="margin-top:0">Um trabalho, de ponta a ponta</h3>
      <p class="ia-sub" style="margin-top:0">Descreve o que precisas. O Orchestrator divide em passos, cada agente usa as suas ferramentas (a base é real), e o Reviewer decide no fim. O que não existe nesta instalação fica escrito nos limites — não é inventado.</p>
      <textarea id="iaObjetivo" class="ia-input" rows="3" maxlength="2000"
        placeholder="Ex.: organizar os leads de Coimbra, escrever a primeira mensagem para os três mais promissores e registar o projeto do Café Central"
        ${ia.pronto ? '' : 'disabled'}>${esc(S.iaObjetivo || '')}</textarea>
      <div class="ia-acts" style="margin-top:8px;justify-content:flex-end">
        <button class="btn primary small" data-act="ia-correr" ${ia.pronto ? '' : 'disabled title="sem motor configurado"'}>Enviar ao Orchestrator</button>
      </div>
    </div>

    ${painelRun}

    <div class="card">
      <h3 style="margin-top:0">Execuções</h3>
      ${runsRecentes ? `<table class="ia-tab"><thead><tr><th>Objectivo</th><th>Estado</th><th>Modelo</th><th>Quando</th></tr></thead><tbody>${runsRecentes}</tbody></table>` : '<div class="ia-sub">Ainda não houve nenhuma execução.</div>'}
    </div>

    <div class="card">
      <h3 style="margin-top:0">Fornecedores do núcleo <span class="ia-sub">· ${comChave.length} prontos, ${prontos.length} provados</span></h3>
      <table class="ia-tab">
        <thead><tr><th>Fornecedor</th><th>Variável</th><th>Estado</th><th>Último teste</th><th></th></tr></thead>
        <tbody>${nucleo.map(linhaFornecedor).join('')}</tbody>
      </table>
      <div class="ia-sub" style="margin-top:8px">«Por testar» quer dizer exactamente isso: está pronto, mas ninguém provou que responde. O teste faz dois pedidos reais (lista de modelos + uma resposta curta) e fica registado.</div>
    </div>

    <div class="card">
      <h3 style="margin-top:0">Fornecedores do freellmapi <span class="ia-sub">· ${extraOk.length} utilizáveis de ${extra.length}</span></h3>
      <p class="ia-sub" style="margin-top:0">Extraídos do <code>freellmapi</code> (MIT) por <code>scripts/extrair-freellmapi.mjs</code>: ${extra.length} adaptadores e os modelos com os limites que ele declara. Os <b>sem chave</b> (Kilo, OVH) funcionam sem configurares nada — mas só o teste real o confirma.</p>
      <table class="ia-tab">
        <thead><tr><th>Fornecedor</th><th>Credencial</th><th>Estado</th><th>Último teste</th><th></th></tr></thead>
        <tbody>${extraOk.map(linhaFornecedor).join('')}</tbody>
      </table>
      ${extraNao.length ? `<details style="margin-top:10px"><summary class="ia-sub">${extraNao.length} que este cliente não sabe falar</summary>
        <ul class="ia-erros">${extraNao.map((f) => `<li><b>${esc(f.nome)}</b> — ${esc(f.nota || 'fora do nosso cliente')}</li>`).join('')}</ul></details>` : ''}
    </div>

    <div class="card">
      <h3 style="margin-top:0">Agentes e modelos</h3>
      <table class="ia-tab"><thead><tr><th>Agente</th><th>Ferramentas</th><th>Modelo</th></tr></thead><tbody>${agentes}</tbody></table>
    </div>

    <div class="card">
      <h3 style="margin-top:0">Uso e erros</h3>
      ${usoLinhas ? `<table class="ia-tab"><thead><tr><th>Fornecedor</th><th>Pedidos</th><th>Ok</th><th>Erros</th><th>Latência média</th><th>Tokens</th></tr></thead><tbody>${usoLinhas}</tbody></table>` : '<div class="ia-sub">Sem pedidos registados.</div>'}
      ${alertasDeFornecedores(uso.alertas, { esc, when })}
      ${(uso.errosRecentes || []).length ? `<h4>Erros recentes</h4><ul class="ia-erros">${uso.errosRecentes.map((e) => `<li><b>${esc(e.fornecedor || '')}</b> · ${esc(when(e.quando))} — ${esc(e.erro || '')}</li>`).join('')}</ul>` : ''}
    </div>

    ${cartaoFalhas(S.iaFalhas, { esc, when })}

    <div class="card">
      <h3 style="margin-top:0">Memória <span class="ia-sub">· plugins do Graft (Apache-2.0)</span></h3>
      ${ia.memoria?.erro
        ? `<div class="ia-faixa bad">${esc(ia.memoria.erro)}</div>`
        : `${(() => {
            const m = ia.memoria?.mem0 || {};
            const marca = m.ligada ? 'ok' : (m.configurada ? 'bad' : 'warn');
            const titulo = m.ligada
              ? `Memória semântica ligada (Mem0) · chave ${esc(m.chave || '')}${m.ms ? ` · ${m.ms} ms` : ''}`
              : m.configurada
                ? `Mem0 configurado mas a não responder: ${esc(m.porque || 'sem resposta')}`
                : `Memória semântica desligada — ${esc(m.porque || 'falta MEM0_API_KEY')}`;
            return `<div class="ia-faixa ${marca}">${titulo}</div>`;
          })()}
           <p class="ia-sub" style="margin-top:0">${ia.memoria?.total || 0} notas locais · ${ia.memoria?.usos || 0} consultas registadas.
             A camada local procura por palavras; a do Mem0 procura por sentido. O Orchestrator consulta as duas antes de planear e escreve uma nota no fim de cada execução concluída — localmente e, havendo chave, também no Mem0.</p>
           ${(ia.memoria?.etiquetas || []).length ? `<div style="margin-bottom:8px">${ia.memoria.etiquetas.map((e) => etiqueta(`${esc(e.etiqueta)} · ${e.notas}`, '')).join(' ')}</div>` : ''}
           <div class="ia-acts" style="gap:6px;flex-wrap:wrap">
             <input id="iaMemBusca" class="ia-input" style="flex:1;min-width:180px" placeholder="procurar na memória…" />
             <button class="btn quiet small" data-act="ia-memoria-procurar">Procurar</button>
             <button class="btn quiet small" data-act="ia-memoria-auditar">Auditar</button>
             ${ia.memoria?.mem0?.ligada ? `<button class="btn quiet small" data-act="ia-memoria-enviar">Enviar as notas para o Mem0</button>` : ''}
           </div>
           <div id="iaMemResultado" class="ia-sub" style="margin-top:8px"></div>
           <details style="margin-top:10px"><summary class="ia-sub">Guardar uma nota</summary>
             <input id="iaMemTitulo" class="ia-input" placeholder="título (o que ficou decidido)" style="margin-top:6px" maxlength="160" />
             <textarea id="iaMemTexto" class="ia-input" rows="3" placeholder="a nota: contexto, decisão e porquê" maxlength="8000" style="margin-top:6px"></textarea>
             <div class="ia-acts" style="justify-content:flex-end;margin-top:6px"><button class="btn primary small" data-act="ia-memoria-guardar">Guardar nota</button></div>
           </details>`}
    </div>

    ${cartaoElenco}

    <div class="card">
      <h3 style="margin-top:0">Estúdio de media</h3>
      ${(() => {
        /* 1.84.0 · DUAS METADES, AS DUAS À VISTA.
           Este cartão falava só do OpenMontage («precisa de Python e FFmpeg, não
           corre na Vercel») e dizia «nenhum trabalho pedido» com imagens já
           geradas na base. A metade que funciona — imagem pelo Pollinations,
           dentro do projeto — não aparecia. Agora aparecem as duas: primeiro a
           que existe, depois a que precisa de uma máquina ao lado.
           `estudio.imagem` é o formato novo; sem essa chave (mesa antiga a
           falar com servidor novo) lê-se o formato antigo, como dantes. */
        const est = ia.estudio || {};
        const img = est.imagem || null;
        const open = img ? (est.openmontage || {}) : est;
        const w = open.worker || {};
        const s7 = img?.seteDias || null;
        const imagem = !img ? '' : `<div class="ia-faixa ${img.disponivel ? 'ok' : 'bad'}">
            <b>Imagem — ${esc(img.fornecedor)}.</b> ${esc(img.porque || '')}
            ${s7 ? `<div class="ia-sub">Últimos 7 dias: <b>${s7.total}</b> pedido(s) · ${s7.concluidas} concluída(s) · ${s7.falhadas} falhada(s)${s7.aCorrer ? ` · ${s7.aCorrer} a correr` : ''}${img.ultimaEm ? ` · última em ${esc(when(img.ultimaEm))}` : ''}</div>` : ''}
            ${img.ultima?.projeto ? `<div class="ia-sub">A última foi no projeto <code>${esc(String(img.ultima.projeto).slice(0, 12))}</code> — abre o projeto e a aba Mídia para a ver.</div>` : ''}
            <div class="ia-sub">Gerar imagem faz-se dentro do projeto, com a estimativa de custo antes de confirmar. Aqui vê-se o estado; não há botão a fingir que gera.</div>
          </div>`;
        const montagem = open.porque
          ? `<div class="ia-faixa ${open.configurado ? 'warn' : ''}"><b>OpenMontage.</b> ${esc(open.porque)}</div>`
          : `<div class="ia-faixa ok"><b>OpenMontage — worker vivo.</b> ${esc(w.versao || '?')}${w.commit ? ` @ ${esc(String(w.commit).slice(0, 7))}` : ''} · visto há ${w.vistoHaMinutos ?? '?'} min${w.ferramentas ? ` · ffmpeg ${w.ferramentas.ffmpeg ? 'sim' : 'não'}, python ${w.ferramentas.python ? 'sim' : 'não'}` : ''}</div>`;
        return `${imagem}${montagem}
          <textarea id="iaMediaPedido" class="ia-input" rows="2" maxlength="2000" placeholder="Ex.: explicador de 30 s sobre o Café Central, legendas em português, 1080p"></textarea>
          <div class="ia-acts" style="gap:6px;flex-wrap:wrap;margin-top:6px">
            <select id="iaMediaTipo" class="ia-select">
              ${(open.tipos || ['video']).map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}
            </select>
            <select id="iaMediaPipeline" class="ia-select">
              <option value="">pipeline: escolher sozinho</option>
              ${(open.pipelines || []).map((p) => `<option value="${esc(p.id)}">${esc(p.nome)} · ${esc(p.tipo)}</option>`).join('')}
            </select>
            <button class="btn primary small" data-act="ia-media-pedir">Pedir produção</button>
          </div>
          ${(S.iaFila || []).length ? `<table class="ia-tab" style="margin-top:10px"><thead><tr><th>Pedido</th><th>Tipo</th><th>Estado</th><th>Resultado</th><th>Quando</th></tr></thead><tbody>
            ${(S.iaFila || []).slice(0, 8).map((j) => `<tr><td>${esc(String(j.pedido).slice(0, 60))}</td><td>${esc(j.tipo)}</td><td>${etiqueta(j.estado, j.estado === 'concluido' ? 'ok' : j.estado === 'falhou' || j.estado === 'indisponivel' ? 'bad' : 'warn')}${j.erro ? `<div class="ia-sub">${esc(String(j.erro).slice(0, 140))}</div>` : ''}</td><td>${j.url_resultado ? `<a href="${esc(j.url_resultado)}" target="_blank" rel="noopener">abrir</a>` : '<span class="ia-sub">—</span>'}</td><td class="ia-sub">${when(j.criado)}</td></tr>`).join('')}
          </tbody></table>` : '<div class="ia-sub" style="margin-top:8px">Nenhum trabalho de produção (OpenMontage) pedido aqui. As imagens dos projetos não passam por esta fila — geram-se no projeto.</div>'}
          <div class="ia-sub" style="margin-top:8px">O OpenMontage não corre na Vercel: precisa de Python, FFmpeg e Node. A mesa só enfileira e mostra o que o worker devolve — <code>scripts/estudio-worker.mjs</code>, instruções em <code>docs/OPENMONTAGE.md</code>.</div>`;
      })()}
    </div>

    <div class="card">
      <h3 style="margin-top:0">Ferramentas reais</h3>
      <div class="ia-grade">
        ${(ia.ferramentas || []).map((f) => `<div class="ia-ferramenta"><b>${esc(f.id)}</b>${f.destrutiva || f.aprovacao ? etiqueta(f.destrutiva ? 'pede aprovação' : 'pede OK (custo)', 'warn') : ''}<div class="ia-sub">${esc(f.descricao)}</div>${(f.agentes || []).length ? `<div class="ia-sub">quem pode: ${esc(f.agentes.join(', '))}</div>` : ''}</div>`).join('')}
      </div>
      <h4>O que esta instalação não faz</h4>
      <ul class="ia-erros">${(ia.indisponiveis || []).map((i) => `<li><b>${esc(i.id)}</b>${i.existe ? ` ${etiqueta(`existe em ${esc(i.onde || 'outro sítio')}`, 'warn')}` : ''} — ${esc(i.porque)}</li>`).join('')}</ul>
    </div>
  </div>`;
}

/* ---------------- acções ---------------- */
export async function accaoIA(nome, el, api) {
  const { call, S, paint, toast } = api;
  const id = el?.dataset?.id;

  /* ---------------- 1.50.0 · a conversa com a IA escolhida ---------------- */
  const lerChat = () => {
    S.iaChat = S.iaChat && typeof S.iaChat === 'object' ? S.iaChat : { agente: 'research', escolha: '', mensagens: [] };
    if (!Array.isArray(S.iaChat.mensagens)) S.iaChat.mensagens = [];
    return S.iaChat;
  };

  if (nome === 'ia-chat-mudar') {
    /* os dois selects da conversa guardam a escolha no estado da mesa: sem isto,
       mudar de modelo e enviar mandava sempre o «automático» */
    const chat = lerChat();
    const qual = el?.dataset?.qual;
    const valor = String(el?.value || '');
    if (qual === 'agente') {
      chat.agente = valor || chat.agente;
      chat.escolha = '';   // a escolha anterior era do outro agente
    } else if (qual === 'escolha') {
      chat.escolha = valor;
    }
    paint();
    return true;
  }

  if (nome === 'ia-chat-limpar') {
    const chat = lerChat();
    chat.mensagens = [];
    paint();
    return true;
  }

  if (nome === 'ia-chat-fixar') {
    const chat = lerChat();
    if (!chat.escolha) { toast('Escolhe primeiro um modelo (não «automático») para fixar.', true); return true; }
    const [fornecedor, ...resto] = chat.escolha.split('|');
    const modelo = resto.join('|');
    try {
      const r = await call('/ia/config', 'PATCH', { agentes: { [chat.agente]: { fornecedor, modelo } } });
      const guardado = r?.agentes?.[chat.agente]?.modelo;
      toast(guardado ? `Ficou: ${fornecedor}/${modelo} para ${chat.agente}.` : 'O servidor não confirmou a escolha — vê o Control Center.');
      await carregarIA(api);
      paint();
    } catch (e) { toast(`Não fixei: ${e.message}`, true); }
    return true;
  }

  if (nome === 'ia-chat-enviar') {
    const chat = lerChat();
    const caixa = document.getElementById('iaChatTexto');
    const texto = String(caixa?.value || '').trim();
    if (!texto) { toast('escreve a mensagem', true); return true; }
    const [fornecedor, ...resto] = (chat.escolha || '').split('|');
    const modelo = resto.join('|');
    const historico = chat.mensagens.filter((m) => m.quem !== 'erro').slice(-8)
      .map((m) => ({ role: m.quem === 'tu' ? 'user' : 'assistant', content: m.texto }));
    chat.mensagens.push({ quem: 'tu', texto });
    if (caixa) caixa.value = '';
    paint();
    try {
      const r = await call('/ia/chat', 'POST', {
        agente: chat.agente, mensagem: texto, historico,
        ...(fornecedor ? { fornecedor } : {}), ...(modelo ? { modelo } : {}),
      });
      chat.mensagens.push({
        quem: 'ia', agente: chat.agente, texto: r.resposta || '(resposta vazia)',
        meta: `${r.fornecedor || '?'} / ${r.modelo || '?'} · ${r.ms != null ? `${r.ms} ms` : ''}${r.tentativas > 1 ? ` · ${r.tentativas} tentativas` : ''}${r.pedido ? ` · pedido: ${r.pedido.fornecedor}/${r.pedido.modelo || 'auto'}` : ' · automático'}`,
      });
      if (r.ferramentas?.length) {
        chat.mensagens.push({ quem: 'ia', agente: 'ferramentas', texto: r.ferramentas.map((f) => `${f.ok ? '✓' : '✗'} ${f.nome}: ${f.resumo || ''}`).join(' · '), meta: 'ferramentas executadas' });
      }
      await carregarIA(api);
      paint();
    } catch (e) {
      chat.mensagens.push({ quem: 'erro', texto: e.message });
      paint();
      toast('Não respondeu — a razão está na conversa.', true);
    }
    return true;
  }

  if (nome === 'ia-recarregar') {
    try {
      await carregarIA(api);
      paint();
      toast(S.iaErro ? `Ainda não: ${S.iaErro}` : 'Estado da IA lido agora.', !!S.iaErro);
    } catch (e) { toast(e.message, true); }
    return true;
  }

  if (nome === 'ia-provar-todas') {
    /* 1.39.0 · uma acção, não uma lista: percorre os fornecedores que não pedem
       chave nova, faz um pedido real a cada um e só o que responde passa a
       funcional. Os que falham ficam com o motivo à vista. */
    try {
      toast('A provar os motores sem chave… (pode levar meio minuto)');
      const r = await call('/ia/provar-gratuitas', 'POST', { limite: 6 });
      if (r.provados) toast(`${r.provados} de ${r.testados} responderam agora. Os que já estavam provados continuam válidos.`);
      else toast(`Nenhum respondeu agora: ${(r.resultados?.[0]?.erros?.[0] || 'sem detalhe').slice(0, 160)}`, true);
      await carregarIA(api);
      paint();
    } catch (e) { toast(`A prova não correu: ${e.message}`, true); }
    return true;
  }

  if (nome === 'ia-provar') {
    /* 1.33.0 · provar UM modelo «por provar»: um pedido curto, e só se ele
       responder é que sai da lista. O que responder por outro caminho (o
       fornecedor a escolher outro modelo) não conta como prova deste. */
    const fornec = el?.dataset?.fornec;
    const modelo = el?.dataset?.modelo;
    try {
      toast(`A provar ${fornec}/${modelo}…`);
      const r = await call('/ia/testar', 'POST', { fornecedor: fornec, modelo });
      if (r.ok && r.modelo === modelo) toast(`${fornec}/${modelo}: respondeu em ${r.ms} ms. Passa a provado.`);
      else if (r.ok) toast(`${fornec}: respondeu com ${r.modelo}, não com o ${modelo} — este continua por provar.`, true);
      else toast(`${fornec}/${modelo}: ${r.erro || 'não respondeu'}`, true);
      await carregarIA(api);
      paint();
    } catch (e) { toast(e.message, true); }
    return true;
  }

  if (nome === 'ia-testar') {
    try {
      toast('A testar de verdade…');
      const r = await call('/ia/testar', 'POST', { fornecedor: id });
      if (r.ok) toast(`${id}: respondeu em ${r.ms} ms (${r.modelos} modelos). Agora sim, é funcional.`);
      else toast(`${id}: ${r.erro}`, true);
      await carregarIA(api);
      paint();
    } catch (e) { toast(e.message, true); }
    return true;
  }

  if (nome === 'ia-descobrir') {
    try {
      const r = await call('/ia/modelos/descobrir', 'POST', { fornecedor: id });
      toast(`${id}: ${r.quantos} modelos descobertos.`);
      await carregarIA(api);
      paint();
    } catch (e) { toast(e.message, true); }
    return true;
  }

  if (nome === 'ia-descobrir-todos') {
    try {
      toast('A perguntar aos fornecedores que modelos têm…');
      const r = await call('/ia/modelos/descobrir', 'POST', { fornecedor: 'todos' });
      const lista = (r.actualizados || []).map((x) => `${x.fornec} (${x.quantos})`).join(', ');
      toast(`Descobertos ${r.quantos} modelos no total${lista ? ` · agora: ${lista}` : ' · já estavam em cache (6 h)'}.`);
      await carregarIA(api);
      paint();
    } catch (e) { toast(e.message, true); }
    return true;
  }

  if (nome === 'ia-provar-lote') {
    /* 1.44.0 · provar em lote o que está «descoberto»/«declarado»: cada modelo
       leva um pedido curto a sério; só os que respondem passam a «provado» e
       entram na cadeia. O tecto é da função serverless (60 s), por isso pedimos
       12 de cada vez e dizemos quantos ficam para a próxima. */
    try {
      toast('A provar modelos, um a um… (pode levar meio minuto)');
      const r = await call('/ia/provar-modelos', 'POST', { limite: 12, concorrencia: 4 });
      const bons = (r.resultados || []).filter((x) => x.ok).map((x) => `${x.fornec}/${x.modelo}`);
      if (r.provados) {
        /* 1.47.4 · «faltam» passou a contar os que ficaram MESMO por provar (não
           só os que não couberam no lote) — e diz-se quantos saíram de fora. */
        const resto = r.porProvarRestantes ? ` · faltam ${r.porProvarRestantes} por provar` : ' · não fica nenhum por provar';
        const fora = r.deForaQuantos ? ` · ${r.deForaQuantos} de fora` : '';
        toast(`${r.provados} de ${r.testados} responderam agora${bons.length ? `: ${bons.slice(0, 4).join(', ')}${bons.length > 4 ? '…' : ''}` : ''}${resto}${fora}`);
      } else {
        const motivo = (r.resultados || []).find((x) => !x.ok)?.erro || 'sem detalhe';
        const devagar = (r.resultados || []).length && (r.resultados || []).every((x) => !x.ok)
          ? ` · ${r.porProvarRestantes} continuam por provar${r.deForaQuantos ? `, ${r.deForaQuantos} de fora` : ''}`
          : '';
        toast(`Nenhum respondeu agora: ${String(motivo).slice(0, 160)}${devagar}`, true);
      }
      await carregarIA(api);
      paint();
    } catch (e) { toast(`A prova não correu: ${e.message}`, true); }
    return true;
  }

  if (nome === 'ia-desligar') {
    const ligado = el.dataset.ligado === '1';
    const actual = (S.ia?.desligados || []).filter((x) => x !== id);
    const novo = ligado ? [...actual, id] : actual;
    try {
      await call('/ia/config', 'PATCH', { desligados: novo });
      toast(ligado ? `${id} desligado — não entra na cadeia.` : `${id} ligado outra vez.`);
      await carregarIA(api);
      paint();
    } catch (e) { toast(e.message, true); }
    return true;
  }

  if (nome === 'ia-preferido') {
    const valor = el.value;
    try {
      const agente = el.dataset.id;
      const pedido = valor ? { [agente]: { fornecedor: valor.split('::')[0], modelo: valor.split('::').slice(1).join('::') } } : { [agente]: null };
      await call('/ia/config', 'PATCH', { agentes: pedido });
      toast(valor ? `${agente}: ${valor.replace('::', ' / ')}` : `${agente}: volta ao router`);
      await carregarIA(api);
      paint();
    } catch (e) { toast(e.message, true); }
    return true;
  }

  /* dispara uma execução e acompanha-a pelo servidor; não se espera pelo fim */
  const lancar = (runId, extra) => {
    seguir(api, runId);
    paint();
    call(`/ia/runs/${runId}/correr`, 'POST', extra || {}).then(async () => {
      pararSeguimento();
      try { S.iaRun = await call(`/ia/runs/${runId}`); } catch { /* fica o último */ }
      S.iaRuns = (await call('/ia/runs').catch(() => ({ runs: [] }))).runs || [];
      paint();
    }).catch((e) => { pararSeguimento(); toast(e.message, true); paint(); });
  };

  if (nome === 'ia-correr') {
    const obj = String(S.iaObjetivo || (document.getElementById('iaObjetivo')?.value) || '').trim();
    if (obj.length < 6) { toast('descreve o trabalho com mais de 5 caracteres', true); return true; }
    try {
      const criada = await call('/ia/runs', 'POST', { objetivo: obj });
      S.iaObjetivo = '';
      S.iaRun = { run: criada.run, passos: [] };
      lancar(criada.run.id);
      toast('Execução criada — o plano aparece quando o Orchestrator responder.');
    } catch (e) { toast(e.message, true); }
    return true;
  }

  if (nome === 'ia-retomar') {
    try { lancar(id, { retomar: true }); toast('A retomar do passo em falta — os passos já feitos não se repetem.'); }
    catch (e) { toast(e.message, true); }
    return true;
  }

  if (nome === 'ia-memoria-procurar') {
    const consulta = String(document.getElementById('iaMemBusca')?.value || '').trim();
    const alvo = document.getElementById('iaMemResultado');
    if (!consulta) { toast('escreve o que procuras', true); return true; }
    try {
      const r = await call('/ia/memoria/procurar', 'POST', { consulta, limite: 8 });
      if (!alvo) return true;
      const comoProcurou = r.modo === 'mem0+lexical'
        ? 'semântica (Mem0) + lexical'
        : `lexical${r.mem0?.configurada ? (r.mem0?.motivo ? ` — o Mem0 falhou: ${esc(r.mem0.motivo)}` : '') : ''}`;
      alvo.innerHTML = r.achados.length
        ? `<b>${r.achados.length} nota(s)</b> · procura ${esc(comoProcurou)}<ul style="margin:6px 0 0 16px">${r.achados.map((n) => `<li><b>${esc(n.titulo)}</b> ${etiqueta(n.origem === 'mem0' ? 'mem0' : 'local', '')} ${n.pontos ? etiqueta(`pontos ${n.pontos}`, '') : ''}<div class="ia-sub">${esc(String(n.texto).slice(0, 240))}</div></li>`).join('')}</ul>`
        : `Nada parecido com «${esc(consulta)}» — a memória tem um buraco, não uma resposta.`;
    } catch (e) { toast(e.message, true); }
    return true;
  }

  if (nome === 'ia-memoria-guardar') {
    const titulo = String(document.getElementById('iaMemTitulo')?.value || '').trim();
    const texto = String(document.getElementById('iaMemTexto')?.value || '').trim();
    if (titulo.length < 3 || texto.length < 10) { toast('título (3+) e texto (10+) são obrigatórios', true); return true; }
    try {
      const r = await call('/ia/memoria', 'POST', { titulo, texto });
      toast(r.resumo || 'nota guardada');
      const t = document.getElementById('iaMemTitulo'); if (t) t.value = '';
      const x = document.getElementById('iaMemTexto'); if (x) x.value = '';
      await carregarIA(api); paint();
    } catch (e) { toast(e.message, true); }
    return true;
  }

  if (nome === 'ia-memoria-enviar') {
    const alvo = document.getElementById('iaMemResultado');
    try {
      const seguir = await call('/ia/memoria/importar', 'POST', { origem: 'locais', confirmar: true });
      if (alvo) {
        alvo.innerHTML = `<b>${seguir.importados || 0} de ${seguir.total || 0} nota(s) no Mem0</b>`
          + (seguir.falhados ? ` · <span class="ia-sub">${seguir.falhados} falharam: ${esc((seguir.erros || []).map((e) => e.erro).join(' · '))}</span>` : '')
          + `<div class="ia-sub">o local não foi tocado: o Mem0 recebe uma cópia para a procura por sentido.</div>`;
      }
      toast(seguir.nota || 'enviado');
      await carregarIA(api); paint();
    } catch (e) { toast(e.message, true); }
    return true;
  }

  if (nome === 'ia-memoria-auditar') {
    const alvo = document.getElementById('iaMemResultado');
    try {
      const r = await call('/ia/memoria/auditar');
      if (alvo) {
        alvo.innerHTML = `<b>${r.total} notas</b> · ${esc(r.recomendacao)}
          ${r.duplicados.length ? `<div class="ia-sub">duplicados: ${r.duplicados.map((d) => esc(d.titulo)).join(' · ')}</div>` : ''}
          ${r.curtas.length ? `<div class="ia-sub">notas curtas (menos de 40 caracteres): ${r.curtas.length}</div>` : ''}
          <div class="ia-sub">não funde nem apaga nada — lista para decidires.</div>`;
      }
    } catch (e) { toast(e.message, true); }
    return true;
  }

  if (nome === 'ia-media-pedir') {
    const pedido = String(document.getElementById('iaMediaPedido')?.value || '').trim();
    const tipo = String(document.getElementById('iaMediaTipo')?.value || 'video');
    const pipeline = String(document.getElementById('iaMediaPipeline')?.value || '') || null;
    if (pedido.length < 10) { toast('descreve o que queres produzir (10+ caracteres)', true); return true; }
    try {
      const r = await call('/media/trabalhos', 'POST', { pedido, tipo, pipeline });
      toast(r.trabalho?.estado === 'indisponivel' ? 'Ficou na fila como indisponível — vê a razão no cartão.' : 'Pedido entregue à fila do estúdio.');
      const t = document.getElementById('iaMediaPedido'); if (t) t.value = '';
      await carregarIA(api); paint();
    } catch (e) { toast(e.message, true); }
    return true;
  }

  if (nome === 'ia-abrir') {
    try { await abrirRun(api, id); paint(); } catch (e) { toast(e.message, true); }
    return true;
  }

  if (nome === 'ia-recarregar') {
    try {
      if (S.iaRun?.run?.id) { await abrirRun(api, S.iaRun.run.id); paint(); }
    } catch (e) { toast(e.message, true); }
    return true;
  }

  if (nome === 'ia-cancelar') {
    try {
      await call(`/ia/runs/${id}/cancelar`, 'POST', {});
      toast('Pedido de paragem enviado — o passo a decorrer termina primeiro.');
      await abrirRun(api, id);
      paint();
    } catch (e) { toast(e.message, true); }
    return true;
  }

  return false;
}
