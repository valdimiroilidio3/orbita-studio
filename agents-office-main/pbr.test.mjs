/* Mapas PBR gerados por código (src/pbr.js). O que se fixa aqui:
   · determinístico (mesma semente, mesmos bytes) e tileável (sem costura na repetição);
   · cada normal map é um vetor unitário, e o plano é (0,0,1) — ou seja, sem relevo não há desvio;
   · a rugosidade fica entre `min` e 1 (é fração do material, nunca o aumenta);
   · o escovado tem riscas: a variação faz-se mais em y do que em x;
   · os materiais do escritório (paredes, chão, secretárias) recebem os mapas sem mudar cor nem rugosidade base. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import {
  TIPOS_PBR, ruidoPeriodico, alturaDe, normaisDe, rugosidadeDe, mapasPBR, aplicarPBR,
} from './src/pbr.js';

const BUILDERS = readFileSync(new URL('./src/builders.js', import.meta.url), 'utf8');
const MAIN = readFileSync(new URL('./src/main.js', import.meta.url), 'utf8');

const N = 64;
const decodifica = (b) => b / 255 * 2 - 1;

test('o ruído é determinístico e fica em [0,1]', () => {
  const a = ruidoPeriodico(N, 4, 4, 11);
  const b = ruidoPeriodico(N, 4, 4, 11);
  const c = ruidoPeriodico(N, 4, 4, 12);
  assert.deepEqual(Array.from(a), Array.from(b), 'a mesma semente tem de dar os mesmos valores');
  assert.notDeepEqual(Array.from(a), Array.from(c), 'outra semente tem de dar outro padrão');
  for (const v of a) assert.ok(v >= 0 && v <= 1, `valor fora de [0,1]: ${v}`);
});

test('o ruído é tileável: a borda esquerda e a direita encaixam', () => {
  const r = ruidoPeriodico(N, 4, 4, 3);
  let saltoBorda = 0, saltoMeio = 0;
  for (let y = 0; y < N; y++) {
    saltoBorda = Math.max(saltoBorda, Math.abs(r[y * N + (N - 1)] - r[y * N + 0]));
    saltoMeio = Math.max(saltoMeio, Math.abs(r[y * N + 30] - r[y * N + 31]));
  }
  // a costura (último pixel → primeiro) não pode saltar mais do que um passo normal dentro do mapa
  assert.ok(saltoBorda <= saltoMeio * 2 + 0.05, `costura visível: ${saltoBorda} vs ${saltoMeio}`);
});

test('um mapa de altura plano dá a normal (0,0,1) em todo o lado', () => {
  const plano = new Float32Array(N * N).fill(0.5);
  const n = normaisDe(plano, N, 5);
  for (let i = 0; i < n.length; i += 4) {
    assert.equal(n[i], 128);
    assert.equal(n[i + 1], 128);
    assert.equal(n[i + 2], 255);
    assert.equal(n[i + 3], 255);
  }
});

test('cada normal é um vetor unitário (dentro da precisão de 8 bits)', () => {
  for (const tipo of Object.keys(TIPOS_PBR)) {
    const { k } = TIPOS_PBR[tipo];
    const n = normaisDe(alturaDe(tipo, N, 5), N, k);
    for (let i = 0; i < n.length; i += 4) {
      const len = Math.hypot(decodifica(n[i]), decodifica(n[i + 1]), decodifica(n[i + 2]));
      assert.ok(Math.abs(len - 1) < 0.02, `${tipo}: comprimento ${len}`);
    }
  }
});

test('a rugosidade fica entre `min` e 1 — nunca aumenta a do material', () => {
  for (const tipo of Object.keys(TIPOS_PBR)) {
    const { min } = TIPOS_PBR[tipo];
    const r = rugosidadeDe(alturaDe(tipo, N, 9), N, min);
    for (let i = 0; i < r.length; i += 4) {
      const v = r[i] / 255;
      assert.ok(v >= min - 0.01 && v <= 1.0001, `${tipo}: rugosidade ${v} fora de [${min},1]`);
      assert.equal(r[i], r[i + 1]); assert.equal(r[i], r[i + 2]);
    }
  }
});

test('o escovado tem riscas: varia mais em y do que em x', () => {
  const h = alturaDe('escovado', N, 4);
  let dx = 0, dy = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = h[y * N + x];
    dx += Math.abs(h[y * N + ((x + 1) % N)] - v);
    dy += Math.abs(h[((y + 1) % N) * N + x] - v);
  }
  assert.ok(dy > dx * 1.5, `riscas não se leem: dx=${dx.toFixed(1)} dy=${dy.toFixed(1)}`);
});

test('mapasPBR devolve DataTextures repetidas, cacheadas e com a escala do tipo', () => {
  const r = mapasPBR('reboco');
  assert.ok(r.normalMap.isDataTexture && r.roughnessMap.isDataTexture);
  assert.equal(r.normalMap.wrapS, THREE.RepeatWrapping);
  assert.equal(r.roughnessMap.wrapT, THREE.RepeatWrapping);
  assert.ok(Math.abs(r.normalMap.repeat.x - 1 / TIPOS_PBR.reboco.escala) < 1e-9);
  assert.equal(mapasPBR('reboco'), r, 'o mesmo tipo tem de partilhar a mesma textura');
  assert.notEqual(mapasPBR('resina'), r);
  assert.throws(() => mapasPBR('inexistente'), /tipo PBR desconhecido/);
});

test('aplicarPBR liga os mapas sem mexer em cor, rugosidade ou metalidade', () => {
  const m = new THREE.MeshStandardMaterial({ color: '#F5F4EE', roughness: 0.94, metalness: 0 });
  aplicarPBR(m, 'reboco', { forca: 0.5 });
  assert.ok(m.normalMap && m.roughnessMap);
  assert.equal(m.normalScale.x, 0.5);
  assert.equal(m.roughness, 0.94);
  assert.equal(m.metalness, 0);
  assert.equal(m.color.getHexString(THREE.SRGBColorSpace), 'f5f4ee');
});

test('o escritório aplica PBR às paredes, ao chão de vidro e às secretárias', () => {
  // as paredes: o `wallMat` e o `ribMat` de makeRoomWalls (reboco)
  assert.match(BUILDERS, /wallMat = aplicarPBR\(new THREE\.MeshStandardMaterial\(\{ color: '#F5F4EE'[^\n]*'reboco'/);
  assert.match(BUILDERS, /ribMat = aplicarPBR\(new THREE\.MeshStandardMaterial\(\{ color: '#EDEBE2'[^\n]*'reboco'/);
  // o chão do plinto: base e aresta (resina)
  assert.match(BUILDERS, /aplicarPBR\(new THREE\.MeshStandardMaterial\(\{\n\s*color: L\.base[\s\S]*?'resina'/);
  assert.match(BUILDERS, /aplicarPBR\(new THREE\.MeshStandardMaterial\(\{\n\s*color: L\.edge[\s\S]*?'resina'/);
  // a secretária: corpo (resina) e metal (escovado)
  assert.match(BUILDERS, /body: aplicarPBR\(std\(\{ color: '#26292F'[^\n]*'resina'/);
  assert.match(BUILDERS, /metal: aplicarPBR\(std\([^\n]*'escovado'/);
  assert.match(BUILDERS, /from '\.\/pbr\.js'/);
  assert.doesNotMatch(MAIN, /aplicarPBR/, 'o main não precisa de conhecer o PBR: é dos builders');
});
