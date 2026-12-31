/* Esqueleto nos avatares: os pivôs são ossos (THREE.Bone) com nome, e há um THREE.Skeleton
   por agente. A troca de THREE.Group por THREE.Bone não pode mexer na pose nem na geometria:
   a linha de base abaixo foi medida antes da troca (posições no mundo, em repouso e com rotações). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { makePerson, mostrarEsqueleto, HAND_TIP } from './src/avatar.js';
import { AGENTS } from './src/data.js';
import { lookFor } from './src/looks.js';

const BASE = {"repouso":{"legL":[-0.224,0.672,0],"legR":[0.224,0.672,0],"torso":[0,1.12,0],"head":[0,3.2032,0],"upperL":[0.56,2.408,0],"foreL":[0.56,1.8256,0],"upperR":[-0.56,2.408,0],"foreR":[-0.56,1.8256,0],"handTipL":[0.56,1.3076,0.02],"handTipR":[-0.56,1.3076,0.02]},"mutado":{"legL":[-0.224,0.672,0],"legR":[0.224,0.672,0],"torso":[0,1.12,0],"head":[0,3.161675,0.413868],"upperL":[0.56,2.389804,0.405329],"foreL":[0.56,1.833416,0.57744],"upperR":[-0.56,2.382326,0.255886],"foreR":[-0.56,1.85486,0.037709],"handTipL":[0.56,1.344462,0.749626],"handTipR":[-0.56,1.416043,-0.238269]}};
const MAIN = readFileSync(new URL('./src/main.js', import.meta.url), 'utf8');
const a = AGENTS[0];

function instantaneo(g) {
  g.updateMatrixWorld(true);
  const u = g.userData;
  const p = (o) => { const v = new THREE.Vector3(); o.getWorldPosition(v); return [v.x, v.y, v.z].map((n) => +n.toFixed(6)); };
  const ponta = (h) => { const v = new THREE.Vector3(HAND_TIP.x ?? 0, HAND_TIP.y, HAND_TIP.z); h.localToWorld(v); return [v.x, v.y, v.z].map((n) => +n.toFixed(6)); };
  return { legL: p(u.legL), legR: p(u.legR), torso: p(u.torso), head: p(u.head), upperL: p(u.armKeys.upper), foreL: p(u.armKeys.fore), upperR: p(u.armMouse.upper), foreR: p(u.armMouse.fore), handTipL: ponta(u.armKeys.hand), handTipR: ponta(u.armMouse.hand) };
}

test('1a · cada pivô é um osso com nome, e o esqueleto tem todos eles', () => {
  const g = makePerson({ look: lookFor(a) });
  const { ossos, esqueleto } = g.userData;
  const nomes = Object.keys(ossos).sort();
  assert.deepEqual(nomes, ['anca', 'cabeca', 'cotovelo_rato', 'cotovelo_teclado', 'mao_rato', 'mao_teclado', 'ombro_rato', 'ombro_teclado', 'perna_d', 'perna_e', 'tronco']);
  assert.ok(Object.values(ossos).every((b) => b.isBone && b.name));
  assert.ok(esqueleto instanceof THREE.Skeleton);
  assert.equal(esqueleto.bones.length, nomes.length);
});

test('1b · a hierarquia segue o corpo: anca → tronco → cabeça/ombros → cotovelos → mãos', () => {
  const g = makePerson({ look: lookFor(a) });
  const o = g.userData.ossos;
  assert.equal(o.tronco.parent, o.anca);
  assert.equal(o.cabeca.parent, o.tronco);
  assert.equal(o.ombro_teclado.parent, o.tronco);
  assert.equal(o.cotovelo_teclado.parent, o.ombro_teclado);
  assert.equal(o.mao_teclado.parent, o.cotovelo_teclado);
  assert.equal(o.mao_rato.parent, o.cotovelo_rato);
  assert.equal(o.anca.parent, g);
});

test('2a · a pose e a geometria ficam iguais à linha de base medida antes da troca', () => {
  const g1 = makePerson({ look: lookFor(a) });
  assert.deepEqual(instantaneo(g1), BASE.repouso);
  const g2 = makePerson({ look: lookFor(a) });
  g2.userData.chest.rotation.x = 0.2; g2.userData.headG.rotation.y = 0.3;
  g2.userData.armKeys.sh.rotation.x = -0.5; g2.userData.armMouse.elbow.rotation.x = 0.4;
  assert.deepEqual(instantaneo(g2), BASE.mutado);
});

test('3a · mostrarEsqueleto cria a ajuda uma vez e alterna a visibilidade', () => {
  const g = makePerson({ look: lookFor(a) });
  const h1 = mostrarEsqueleto(g, true);
  assert.equal(h1.visible, true);
  const h2 = mostrarEsqueleto(g, false);
  assert.equal(h1, h2);
  assert.equal(h2.visible, false);
  assert.equal(g.children.filter((c) => c.name === 'ajuda-esqueleto').length, 1);
});

test('3b · o esqueleto só aparece com #esqueleto=1 (a vista por defeito não muda)', () => {
  assert.match(MAIN, /get\('esqueleto'\) === '1'\) mostrarEsqueleto\(person, true\)/);
});
