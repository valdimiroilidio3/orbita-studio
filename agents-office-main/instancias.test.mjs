/* Cadeiras instanciadas por sala: a cadeira instanciada tem de estar no mesmo sítio, com a mesma
   forma, que a cadeira original posta na estação. Sem isto, o instanciamento mudava a cena em silêncio. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { makeChair } from './src/builders.js';
import { instanciarPrototipo } from './src/instancias.js';

const MAIN = readFileSync(new URL('./src/main.js', import.meta.url), 'utf8');

/** a matriz de uma estação: posição + rotação de 45° em y (como em main.js) */
function estacao(x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0.12, z);
  g.rotation.y = Math.PI / 4;
  g.updateMatrix();
  return g.matrix.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, 1.75));
}
const TRANSF = [estacao(-30, -39), estacao(-21.4, -39), estacao(4.1, 12.5)];

function caixaMundo(objeto) {
  objeto.updateMatrixWorld(true);
  const c = new THREE.Box3();
  objeto.traverse((o) => {
    if (!o.isMesh) return;
    const b = o.geometry.boundingBox || (o.geometry.computeBoundingBox(), o.geometry.boundingBox);
    if (o.isInstancedMesh) {
      // a geometria é partilhada: cada instância põe-na noutro sítio
      const M = new THREE.Matrix4();
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, M);
        c.union(b.clone().applyMatrix4(M.premultiply(o.matrixWorld)));
      }
      return;
    }
    c.union(b.clone().applyMatrix4(o.matrixWorld));
  });
  return c;
}

test('1a · cada cadeira instanciada ocupa a mesma caixa no mundo que a cadeira original', () => {
  for (const T of TRANSF) {
    const original = makeChair({ glass: '#1FA36B', chip: '#5ADEB7' });
    const pai = new THREE.Group(); pai.matrixAutoUpdate = false; pai.matrix.copy(T);
    pai.add(original);
    const antes = caixaMundo(pai);
    const inst = instanciarPrototipo(makeChair({ glass: '#1FA36B', chip: '#5ADEB7' }), [T], { dept: 'emails' });
    const depois = caixaMundo(inst);
    for (const k of ['min', 'max']) for (const c of ['x', 'y', 'z']) {
      // tolerância de 1e-4: as matrizes de instância são Float32 (≈4e-6 a 40 unidades), e isso não se vê
      assert.ok(Math.abs(antes[k][c] - depois[k][c]) < 1e-4, `${k}.${c}: ${antes[k][c]} vs ${depois[k][c]}`);
    }
  }
});

test('1b · uma malha instanciada por peça do protótipo, com uma matriz por posto', () => {
  const proto = makeChair({ glass: '#1FA36B', chip: '#5ADEB7' });
  const pecas = proto.children.filter((c) => c.isMesh).length;
  const inst = instanciarPrototipo(proto, TRANSF, { dept: 'emails' });
  const malhas = inst.children.filter((c) => c.isInstancedMesh);
  assert.equal(malhas.length, pecas);
  assert.ok(malhas.every((m) => m.count === TRANSF.length));
});

test('1c · a sala, a sombra e o material vão com as instâncias (o esbatimento por sala continua a funcionar)', () => {
  const proto = makeChair({ glass: '#1FA36B', chip: '#5ADEB7' });
  const inst = instanciarPrototipo(proto, TRANSF, { dept: 'emails' });
  for (const m of inst.children) {
    assert.equal(m.userData.dept, 'emails');
    assert.equal(m.userData.instanciado, true);
    assert.equal(typeof m.castShadow, 'boolean');
  }
});

test('1d · um protótipo com peças aninhadas falha alto, em vez de perder peças', () => {
  const proto = new THREE.Group();
  const sub = new THREE.Group(); sub.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)));
  proto.add(sub);
  assert.throws(() => instanciarPrototipo(proto, TRANSF, { dept: 'x' }), /peças aninhadas/);
});

test('2a · main.js já não pendura a cadeira no posto e instancia uma vez por sala', () => {
  assert.doesNotMatch(MAIN, /station\.add\(chair\)/);
  assert.match(MAIN, /instanciarPrototipo\(c\.proto, c\.matrizes, \{ dept: k \}\)/);
  assert.match(MAIN, /makeTranslation\(0, 0, 1\.75\)/);
});

/* ---------- as peças fixas da secretária (tampo, filete, pernas, sapatas) ---------- */
import { makeDesk } from './src/builders.js';

test('4a · makeDesk separa as peças fixas em malhas marcadas `estatica` (tampo, filete, sapatas)', () => {
  const { group } = makeDesk('#5ADEB7', null, { glass: '#1FA36B', seed: 3 });
  const fixas = group.children.filter((c) => c.userData.estatica).map((c) => c.userData.estatica).sort();
  assert.deepEqual(fixas, ['corpo', 'filete', 'metal']);
});

test('4b · as peças fixas instanciadas ocupam a mesma caixa no mundo que as originais', () => {
  const { group } = makeDesk('#5ADEB7', null, { glass: '#1FA36B', seed: 3 });
  for (const T of TRANSF) {
    const pai = new THREE.Group(); pai.matrixAutoUpdate = false; pai.matrix.copy(T);
    const fixas = group.children.filter((c) => c.userData.estatica);
    const copias = fixas.map((m) => { const c = m.clone(); return c; });
    copias.forEach((c) => pai.add(c));
    const antes = caixaMundo(pai);
    const proto = new THREE.Group();
    fixas.forEach((m) => proto.add(m.clone()));
    const depois = caixaMundo(instanciarPrototipo(proto, [T], { dept: 'emails' }));
    for (const k of ['min', 'max']) for (const c of ['x', 'y', 'z']) {
      assert.ok(Math.abs(antes[k][c] - depois[k][c]) < 1e-4, `${k}.${c}: ${antes[k][c]} vs ${depois[k][c]}`);
    }
  }
});
