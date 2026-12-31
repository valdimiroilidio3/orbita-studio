/* ===========================================================================
   A5 (1.90.1) · o painel «Falhas» não diz «sem alertas» quando não conseguiu
   ler os usos dos fornecedores. Sem leitura, a ausência de alertas é mentira.
   =========================================================================== */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { painelDeFalhas } from './api/_falhas.mjs';
import { createMemRepo } from './api/_repo.mjs';

test('alertas: se a leitura de usos falhar, o painel diz que não pôde avaliar os alertas', async () => {
  const repo = createMemRepo();
  repo.ia.uso.recentes = async () => { throw new Error('ligação recusada'); };
  const p = await painelDeFalhas(repo, { env: {} });
  assert.equal(p.alertasLidos, false, 'os alertas não foram avaliados');
  assert.match(p.alertasIndisponiveis, /usos|fornecedor/i, 'diz porquê, em termos gerais');
  const modelo = p.porOrigem.find((o) => o.id === 'modelo');
  assert.ok(modelo.indisponivel, 'a origem modelo continua marcada como sem leitura');
});

test('alertas: com a leitura a funcionar, os alertas são avaliados e não há aviso', async () => {
  const repo = createMemRepo();
  const p = await painelDeFalhas(repo, { env: {} });
  assert.equal(p.alertasLidos, true);
  assert.equal(p.alertasIndisponiveis, null);
  assert.ok(Array.isArray(p.alertas));
});
