/* ===========================================================================
   A5 (1.90.1) · retry com backoff, só no que é retentável.

   Política (decidida pelo dono, 29 nov 2026):
     · repete-se UMA vez, ao fim de ~1 s, e só para «rede» (a ligação caiu) e
       «avaria» (5xx do fornecedor);
     · NÃO se repete «tempo»: o pedido já gastou o limite e repeti-lo duplicava
       a espera (e o custo);
     · NÃO se repete «limite», «crédito» nem chave recusada: repetir não ajuda.
   =========================================================================== */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { falar, orcamentoDaRepeticao } from './api/_ia/cliente.mjs';
import { FORNECEDORES } from './api/_ia/catalogo.mjs';

const prov = FORNECEDORES.llm7;
const base = { fornec: 'llm7', prov, chave: '', modelo: 'codestral-latest', mensagens: [{ role: 'user', content: 'olá' }], esperaRepeticaoMs: 1 };

const ok = () => ({
  ok: true, status: 200,
  json: async () => ({ choices: [{ message: { content: 'resposta boa' } }] }),
  text: async () => JSON.stringify({ choices: [{ message: { content: 'resposta boa' } }] }),
});
const http = (status) => ({
  ok: false, status,
  json: async () => ({ error: 'x' }), text: async () => JSON.stringify({ error: 'x' }),
});

/* sequência de respostas: cada item é uma função que devolve a resposta ou atira */
function fornecedorDe(sequencia) {
  const chamadas = [];
  const fetchImpl = async (url, opt) => {
    chamadas.push(url);
    const passo = sequencia[Math.min(chamadas.length - 1, sequencia.length - 1)];
    return passo();
  };
  return { fetchImpl, chamadas };
}

test('repetição: uma falha de ligação seguida de sucesso devolve a resposta à segunda', async () => {
  const { fetchImpl, chamadas } = fornecedorDe([
    () => { throw new TypeError('fetch failed'); },
    () => ok(),
  ]);
  const r = await falar({ ...base, fetchImpl });
  assert.equal(r.texto, 'resposta boa');
  assert.equal(chamadas.length, 2, 'tentou duas vezes');
});

test('repetição: uma avaria (503) seguida de sucesso devolve a resposta à segunda', async () => {
  const { fetchImpl, chamadas } = fornecedorDe([() => http(503), () => ok()]);
  const r = await falar({ ...base, fetchImpl });
  assert.equal(r.texto, 'resposta boa');
  assert.equal(chamadas.length, 2);
});

test('repetição: no máximo UMA repetição — duas avarias seguidas dizem o erro, sem terceira tentativa', async () => {
  const { fetchImpl, chamadas } = fornecedorDe([() => http(503), () => http(503), () => ok()]);
  await assert.rejects(() => falar({ ...base, fetchImpl }), (e) => {
    assert.equal(e.codigo, 'avaria');
    return true;
  });
  assert.equal(chamadas.length, 2, 'nunca mais de duas chamadas');
});

test('sem repetição em «tempo»: um pedido que expirou não é repetido (duplicaria a espera)', async () => {
  const { fetchImpl, chamadas } = fornecedorDe([
    () => { throw Object.assign(new Error('aborted'), { name: 'AbortError' }); },
    () => ok(),
  ]);
  await assert.rejects(() => falar({ ...base, fetchImpl }), (e) => {
    assert.equal(e.codigo, 'tempo');
    return true;
  });
  assert.equal(chamadas.length, 1, 'uma só chamada');
});

test('sem repetição em «limite» (429): repetir não liberta o limite', async () => {
  const { fetchImpl, chamadas } = fornecedorDe([() => http(429), () => ok()]);
  await assert.rejects(() => falar({ ...base, fetchImpl }), (e) => e.codigo === 'limite');
  assert.equal(chamadas.length, 1);
});

test('sem repetição em chave recusada (401): é inútil repetir', async () => {
  const { fetchImpl, chamadas } = fornecedorDe([() => http(401), () => ok()]);
  await assert.rejects(() => falar({ ...base, fetchImpl }));
  assert.equal(chamadas.length, 1);
});

test('o pedido com sucesso à primeira não repete nada', async () => {
  const { fetchImpl, chamadas } = fornecedorDe([() => ok()]);
  const r = await falar({ ...base, fetchImpl });
  assert.equal(r.texto, 'resposta boa');
  assert.equal(chamadas.length, 1);
});

test('orçamento: a repetição usa só o tempo que sobra (nunca estoura o limite de quem chamou)', () => {
  // 45 s de orçamento, 1 s gasto, 1 s de espera → 43 s para a segunda tentativa
  assert.equal(orcamentoDaRepeticao(45000, 1000, 1000), 43000);
  // já gastou quase tudo: não há tempo para repetir
  assert.equal(orcamentoDaRepeticao(45000, 44000, 1000), 0);
  // menos de 2 s úteis: não vale a pena repetir
  assert.equal(orcamentoDaRepeticao(3000, 500, 1000), 0);
});
