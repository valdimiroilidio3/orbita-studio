/* ===========================================================================
   Coerência do contrato: tipos de tarefa, postos, departamentos e SEAT.

   A fonte canónica é `ROTINA` (src/elenco.js). Os outros pontos — o servidor
   (`api/_rotas.mjs`), o armazém local (`src/localapi.js`), o painel do browser
   (`src/painel.js`), o mapa do escritório (`SEAT` em src/elenco.js, derivado) e o
   estado ao vivo (`api/_aovivo.mjs`, `src/ops/live.mjs`) — têm de dizer o mesmo.

   Os testes lêem o código-fonte onde o mapa só existe como texto (servidor,
   armazém local, painel), como já faz `painel.test.mjs`. Não fazem rede.
   =========================================================================== */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as E from './src/elenco.js';
import { AGENTS } from './src/data.js';
import { SEAT as SEAT_AOVIVO } from './api/_aovivo.mjs';
import { SEAT as SEAT_LEGADO_OPS } from './src/ops/live.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const ler = (f) => fs.readFileSync(path.join(AQUI, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** O corpo `{ … }` de `const NOME = {` (ou `export const`) num ficheiro. */
function corpo(txt, nome) {
  const i = txt.indexOf(nome);
  assert.ok(i >= 0, `não encontrei ${nome}`);
  const j = txt.indexOf('{', i);
  let d = 0;
  for (let k = j; k < txt.length; k++) {
    if (txt[k] === '{') d++;
    else if (txt[k] === '}') { d--; if (d === 0) return txt.slice(j, k + 1); }
  }
  throw new Error(`corpo de ${nome} não fecha`);
}

/** Tipos de tarefa de um mapa `TIPOS_TAREFA` ({ kind: { label: … } }). */
function tiposDoMapa(f) {
  const bloco = corpo(ler(f), 'const TIPOS_TAREFA');
  return [...bloco.matchAll(/^\s*([a-z_]+)\s*:\s*\{\s*label/gm)].map((m) => m[1]);
}

/** Departamento por tipo, num mapa escrito como `kind: 'dept'` (servidor, local e painel). */
function departamentoDoMapa(f, nome) {
  const bloco = corpo(ler(f), nome);
  const pares = {};
  for (const m of bloco.matchAll(/([a-z_]+)\s*:\s*'([a-z]+)'/g)) pares[m[1]] = m[2];
  return pares;
}

const { ROTINA, POSTO_DA_ROTINA } = E;
/* SEAT e postoDaTarefa ainda não existem em elenco.js: acedidos assim, cada teste falha pelo seu motivo */
const SEAT = E.SEAT || {};
const postoDaTarefa = E.postoDaTarefa || (() => { throw new Error('postoDaTarefa ainda não existe em src/elenco.js'); });

const KINDS_CANONICOS = Object.keys(ROTINA);
const IDS_AGENTES = new Set(AGENTS.map((a) => a.id));
const POSTOS_DO_ESCRITORIO = new Set(AGENTS.map((a) => a.id));

/* ─── 1. A tabela canónica ─────────────────────────────────────────────── */

test('ROTINA: cada tipo tem título, departamento em português e posto (ou null de forma explícita)', () => {
  const DEPTS = new Set(['comando', 'prospeccao', 'vendas', 'design', 'media', 'engenharia']);
  for (const [kind, r] of Object.entries(ROTINA)) {
    assert.ok(r.titulo && r.titulo.trim(), `${kind} sem título`);
    assert.ok(DEPTS.has(r.deptPt), `${kind} tem departamento desconhecido: ${r.deptPt}`);
    assert.ok('posto' in r, `${kind} não declara o posto (usa null de forma explícita, não omissão)`);
  }
});

test('ROTINA: todo o posto indicado é um agente que existe no escritório (49 lugares)', () => {
  for (const [kind, r] of Object.entries(ROTINA)) {
    if (r.posto === null) continue;
    assert.ok(IDS_AGENTES.has(r.posto), `${kind} → ${r.posto} não existe em src/data.js`);
  }
});

/* ─── 2. Servidor e armazém local com os mesmos tipos ─────────────────── */

test('servidor: a lista de tipos (TIPOS_TAREFA) é a de ROTINA', () => {
  const servidor = tiposDoMapa('api/_rotas.mjs');
  assert.deepEqual([...servidor].sort(), [...KINDS_CANONICOS].sort());
});

test('armazém local: a lista de tipos (TIPOS_TAREFA) é a de ROTINA — inclui escritorio', () => {
  const local = tiposDoMapa('src/localapi.js');
  assert.deepEqual([...local].sort(), [...KINDS_CANONICOS].sort(),
    `falta no armazém local: ${KINDS_CANONICOS.filter((k) => !local.includes(k)).join(', ') || '—'}`);
});

/* ─── 3. Departamento por tipo: derivado de ROTINA em todos os sítios ─── */

test('departamento por tipo: servidor, armazém local e painel dizem o que ROTINA diz (deptPt)', () => {
  const esperado = Object.fromEntries(KINDS_CANONICOS.map((k) => [k, ROTINA[k].deptPt]));
  assert.deepEqual(departamentoDoMapa('api/_rotas.mjs', 'const DEPARTAMENTOS_POR_TIPO'), esperado, 'servidor');
  assert.deepEqual(departamentoDoMapa('src/localapi.js', 'const DEPARTAMENTOS_POR_TIPO'), esperado, 'armazém local');
  assert.deepEqual(departamentoDoMapa('src/painel.js', 'export const DEPARTAMENTO_POR_TIPO'), esperado, 'painel do browser');
});


/* ─── 4. SEAT: um só mapa, derivado de ROTINA ─────────────────────────── */

test('SEAT canónico: cada posto de ROTINA é o posto do tipo', () => {
  for (const [kind, posto] of Object.entries(POSTO_DA_ROTINA)) {
    assert.equal(SEAT[kind], posto, `SEAT.${kind} devia ser ${posto}`);
  }
});

test('SEAT canónico: os tipos atuais (investigar, mensagem, briefing…) têm posto', () => {
  assert.equal(SEAT.investigar, 'vmail');
  assert.equal(SEAT.mensagem, 'folo');
  assert.equal(SEAT.briefing, 'dasst');
});

test('SEAT: o servidor e o ao vivo legado reusam o mapa canónico (sem cópias)', () => {
  assert.deepEqual(SEAT_AOVIVO, SEAT, 'api/_aovivo.mjs diverge do mapa canónico');
  assert.deepEqual(SEAT_LEGADO_OPS, SEAT, 'src/ops/live.mjs diverge do mapa canónico');
  const agentes = ler('src/agentes.js');
  assert.doesNotMatch(agentes, /export const SEAT\s*=/, 'src/agentes.js voltou a ter um mapa SEAT próprio');
  assert.doesNotMatch(ler('api/_aovivo.mjs'), /export const SEAT\s*=/, 'api/_aovivo.mjs tem cópia literal de SEAT');
  assert.doesNotMatch(ler('src/ops/live.mjs'), /export const SEAT\s*=/, 'src/ops/live.mjs tem cópia literal de SEAT');
});

test('SEAT: nenhum posto inventado — todo o valor é um agente do escritório', () => {
  assert.ok(Object.keys(SEAT).length > 0, 'SEAT vazio: o teste não pode passar por vazio');
  for (const [kind, posto] of Object.entries(SEAT)) {
    assert.ok(POSTOS_DO_ESCRITORIO.has(posto), `${kind} → ${posto} não é um agente do escritório`);
  }
});

/* ─── 5. Sem posto: comportamento explícito, nunca silencioso ─────────── */

test('postoDaTarefa: tipo com posto na ROTINA → esse posto, origem «rotina»', () => {
  assert.deepEqual(postoDaTarefa('investigar', null), { posto: 'vmail', origem: 'rotina' });
  assert.deepEqual(postoDaTarefa('investigar', 'folo'), { posto: 'vmail', origem: 'rotina' },
    'a ROTINA manda; o agente indicado não a substitui');
});

test('postoDaTarefa: tipo sem posto (escritorio) → o agente indicado, se existir', () => {
  assert.deepEqual(postoDaTarefa('escritorio', 'elead'), { posto: 'elead', origem: 'agente' });
});

test('postoDaTarefa: tipo sem posto e sem agente válido → explícito «sem-posto», nunca um posto por omissão', () => {
  assert.deepEqual(postoDaTarefa('escritorio', null), { posto: null, origem: 'sem-posto' });
  assert.deepEqual(postoDaTarefa('escritorio', 'agente-que-nao-existe'), { posto: null, origem: 'sem-posto' });
  assert.deepEqual(postoDaTarefa('tipo-desconhecido', null), { posto: null, origem: 'sem-posto' });
});

test('postoDaTarefa: nenhum tipo da ROTINA cai em «sem-posto» sem o declarar', () => {
  for (const kind of KINDS_CANONICOS) {
    const r = postoDaTarefa(kind, null);
    if (ROTINA[kind].posto === null) assert.equal(r.origem, 'sem-posto', kind);
    else assert.equal(r.origem, 'rotina', kind);
  }
});

/* ─── 6. A camada de cliente usa a mesma regra ────────────────────────── */

test('tasks.js: a escolha do posto passa por postoDaTarefa (não por SEAT[kind] || st.agent)', () => {
  const txt = ler('src/tasks.js');
  assert.match(txt, /postoDaTarefa\(/, 'tasks.js tem de usar a regra canónica');
  assert.doesNotMatch(txt, /SEAT\[st\.kind\]\s*\|\|\s*st\.agent/, 'a expressão antiga ignorava os tipos atuais');
});
