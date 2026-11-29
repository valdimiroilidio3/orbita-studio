/* ===========================================================================
   Fase 2 do contrato — validação de entradas (validadores escritos à mão).

   O que se exige (pedido de 24 nov, autorizado):
   · campos obrigatórios, tipos, valores permitidos e entradas inválidas;
   · erros previsíveis, em português, com status 400 e sem detalhes internos
     (nada de mensagens de base de dados, de SQL, de variáveis de ambiente).

   Estes testes são de REGRESSÃO primeiro: documentam o comportamento de hoje
   (entradas inválidas aceites ou convertidas em silêncio) e exigem o correto.
   Falham antes da correção, pelo motivo indicado em cada teste.
   =========================================================================== */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemRepo } from './api/_repo.mjs';
import { criarECorrer, semColunaNova } from './api/_tarefas.mjs';
import { comAgente, limparAjustes } from './api/_controlo.mjs';

const TIPOS = {
  investigar: { label: 'Investigar o lead' },
  escritorio: { label: 'Trabalho do escritório' },
};

/* Repositório que falha UMA vez com o erro de «coluna em falta» (o caminho da cura). */
function repoSemColuna() {
  const repo = createMemRepo();
  const original = repo.tarefas.insert.bind(repo.tarefas);
  let falhou = false;
  repo.tarefas.insert = async (registo) => {
    if (!falhou) { falhou = true; throw Object.assign(new Error("Could not find the 'payload' column"), { code: 'PGRST204' }); }
    return original(registo);
  };
  return repo;
}

/* ─── 1. Tarefas: campos booleanos ──────────────────────────────────────── */

test('tarefa: «aprovacao» tem de ser verdadeiro ou falso — «false» em texto não vira verdadeiro', async () => {
  // hoje: !!corpo.aprovacao → "false" é verdadeiro (regressão silenciosa)
  const r = await criarECorrer({ repo: createMemRepo(), corpo: { kind: 'investigar', entityId: 'l_1', entidade: 'lead', aprovacao: 'false', fila: true }, TIPOS });
  assert.equal(r.status, 400, 'aprovacao em texto tem de ser recusada');
  assert.match(r.corpo.error, /aprovação|aprovacao/i);
});

test('tarefa: «fila» tem de ser verdadeiro ou falso — «sim» não é silenciosamente «correr já»', async () => {
  // hoje: fila === true → "sim" é tratado como falso e a tarefa corre sem aviso
  const r = await criarECorrer({ repo: createMemRepo(), corpo: { kind: 'investigar', entityId: 'l_1', entidade: 'lead', fila: 'sim' }, TIPOS });
  assert.equal(r.status, 400);
  assert.match(r.corpo.error, /fila/i);
});

/* ─── 2. Tarefas: campos de texto ──────────────────────────────────────── */

test('tarefa: «texto» tem de ser texto — um objeto não entra como "[object Object]"', async () => {
  // hoje: String(objeto) grava o título «[object Object]»
  const repo = createMemRepo();
  const r = await criarECorrer({ repo, corpo: { kind: 'investigar', texto: { a: 1 }, fila: true }, TIPOS });
  assert.equal(r.status, 400);
  assert.match(r.corpo.error, /texto/i);
});

test('tarefa: «entityId» e «entidade» têm de ser texto', async () => {
  const r1 = await criarECorrer({ repo: createMemRepo(), corpo: { kind: 'investigar', texto: 'x', entityId: ['l_1'], fila: true }, TIPOS });
  assert.equal(r1.status, 400, 'entityId como lista');
  const r2 = await criarECorrer({ repo: createMemRepo(), corpo: { kind: 'investigar', texto: 'x', entidade: { n: 1 }, fila: true }, TIPOS });
  assert.equal(r2.status, 400, 'entidade como objeto');
});

test('tarefa: o pedido tem um limite (4000 caracteres) — mais do que isso é recusado com aviso', async () => {
  const r = await criarECorrer({ repo: createMemRepo(), corpo: { kind: 'investigar', texto: 'a'.repeat(4001), fila: true }, TIPOS });
  assert.equal(r.status, 400);
  assert.match(r.corpo.error, /4000/);
});

test('tarefa: uma entrada válida continua a ser aceite (não regredir o caminho feliz)', async () => {
  const r = await criarECorrer({ repo: createMemRepo(), corpo: { kind: 'investigar', texto: 'Pesquisar a clínica Aurora', entityId: 'l_1', entidade: 'lead', fila: true, aprovacao: false }, TIPOS });
  assert.notEqual(r.status, 400, JSON.stringify(r.corpo));
});

/* ─── 3. Escritório: sala e agente têm de existir ──────────────────────── */

test('escritório: «dept» tem de ser uma sala real — uma sala inventada é recusada', async () => {
  // hoje: dept é guardado tal como vem
  const r = await criarECorrer({ repo: createMemRepo(), corpo: { kind: 'escritorio', texto: 'Ver as contas', dept: 'sala-inventada', fila: true }, TIPOS });
  assert.equal(r.status, 400);
  assert.match(r.corpo.error, /sala/i);
});

test('escritório: «agente» tem de ser um agente do escritório — um id inventado é recusado', async () => {
  const r = await criarECorrer({ repo: createMemRepo(), corpo: { kind: 'escritorio', texto: 'Ver as contas', agente: 'nao-existe', fila: true }, TIPOS });
  assert.equal(r.status, 400);
  assert.match(r.corpo.error, /agente/i);
});

test('escritório: sala e agente vazios continuam válidos (o pedido não exige escolher)', async () => {
  const r = await criarECorrer({ repo: createMemRepo(), corpo: { kind: 'escritorio', texto: 'Ver as contas', fila: true }, TIPOS });
  assert.notEqual(r.status, 400, JSON.stringify(r.corpo));
});

/* ─── 4. Sem detalhes internos na resposta ─────────────────────────────── */

test('sem detalhes internos: quando a correção automática falha, a resposta não traz a mensagem interna', async () => {
  // hoje: o corpo inclui `cura.erro` tal como veio (pode ter SQL, URLs, nomes de variáveis)
  const repo = repoSemColuna();
  const garantir = async () => ({ ok: false, erro: 'SEGREDO-INTERNO-42 postgres://utilizador:pass@host' });
  const r = await criarECorrer({ repo, corpo: { kind: 'investigar', texto: 'Pesquisar', fila: true }, TIPOS, garantir });
  assert.equal(r.status, 400);
  const texto = JSON.stringify(r.corpo);
  assert.doesNotMatch(texto, /SEGREDO|postgres:|pass@/, 'o detalhe interno não pode sair para o cliente');
  assert.match(r.corpo.error, /não foi criada/, 'o motivo continua a ser dito, em termos gerais');
});

test('sem detalhes internos: a semColunaNova só reconhece o caso da coluna em falta', () => {
  assert.equal(semColunaNova(new Error('connection refused to 10.0.0.5')), false);
  assert.equal(semColunaNova(new Error("Could not find the 'title' column")), true);
});

/* ─── 5. Agentes (sala e nome) ─────────────────────────────────────────── */

test('agente: o nome tem de ser texto — um objeto não vira o nome «[object Object]»', () => {
  // hoje: texto() faz String(v) e aceita o objeto
  const r = comAgente(limparAjustes(undefined), { nome: { x: 1 }, dept: 'sales' }, 0);
  assert.ok(r.erro, 'o nome em objeto tem de ser recusado');
  assert.match(r.erro, /nome/);
});

test('agente: a sala tem de existir — «sala-inventada» é recusada', () => {
  // hoje: só se valida a forma (regex), não a existência
  const r = comAgente(limparAjustes(undefined), { nome: 'Gestora de contas', dept: 'sala-inventada' }, 0);
  assert.ok(r.erro, 'sala inventada tem de ser recusada');
  assert.match(r.erro, /sala/);
});

test('agente: o Cérebro não tem lugares — não se acrescenta lá um agente', () => {
  const r = comAgente(limparAjustes(undefined), { nome: 'Gestora de contas', dept: 'brain' }, 0);
  assert.ok(r.erro, 'o Cérebro não aceita agentes');
  assert.match(r.erro, /sala/);
});

test('agente: a função tem de ser texto', () => {
  const r = comAgente(limparAjustes(undefined), { nome: 'Gestora', dept: 'sales', funcao: ['x'] }, 0);
  assert.ok(r.erro, 'função em lista tem de ser recusada');
});

test('agente: um pedido válido continua a ser aceite', () => {
  const r = comAgente(limparAjustes(undefined), { nome: 'Gestora de contas', dept: 'sales', funcao: 'Carteira' }, 0);
  assert.equal(r.erro, undefined);
  assert.equal(r.agente.dept, 'sales');
});

/* ─── 6. As salas que a interface envia são as que o servidor aceita ─────── */

test('escritório: as salas aceites pelo servidor são exatamente as que a interface envia', async () => {
  const { SALA_PARA_TIPO } = await import('./src/ponte.js');
  const { SALAS_DA_BASE } = await import('./api/_validar.mjs');
  assert.deepEqual([...SALAS_DA_BASE].sort(), [...new Set(Object.values(SALA_PARA_TIPO))].sort());
});
