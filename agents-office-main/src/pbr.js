// Órbita v2 — mapas PBR (normal + rugosidade) gerados por código, sem ficheiros de imagem.
//
// Porquê assim: o projeto não tem ativos de textura, e o sandbox só chega a github/npm/pypi.
// Um conjunto de texturas de terceiros trazia licença e peso; estes mapas saem de uma função
// determinística (mesma semente, mesmo resultado) e cabem em poucos KB de memória de GPU.
//
// O que cada material ganha:
//   · normalMap    — relevo a partir de uma altura procedural (reboco, resina, escovado);
//   · roughnessMap — a rugosidade do material passa a variar pela superfície. No three.js o mapa
//                    MULTIPLICA o `roughness` do material, por isso o `min` é a fração mínima:
//                    a cor e o brilho máximo continuam a ser os que o builder já definiu.
//
// Não há mapa de oclusão (aoMap): o three.js lê-o do canal UV 0 e as geometrias extrudidas
// usam UVs em unidades da cena; um AO fora de sítio escurece o que não devia. Fica por decidir.
//
// Este módulo não toca no DOM: as contas são puras (testáveis em node) e só o `mapasPBR` cria
// `THREE.DataTexture`, que também funciona sem canvas.
import * as THREE from 'three';

/* Parâmetros por tipo. `escala` é em unidades da cena por repetição do padrão; `k` é o quanto o
   relevo se nota (inclinação por unidade de altura); `min` é a fração de rugosidade no ponto mais
   liso. Valores escolhidos à vista, não medidos: a medição real é em aparelho (ver docs). */
export const TIPOS_PBR = Object.freeze({
  reboco:   Object.freeze({ escala: 2.0, k: 5, min: 0.78 }),  // parede pintada, grão fino
  resina:   Object.freeze({ escala: 1.6, k: 3, min: 0.70 }),  // chão de resina, quase liso
  escovado: Object.freeze({ escala: 1.2, k: 2, min: 0.55 }),  // metal escovado: riscas no sentido x
});

/* Ruído determinístico: um inteiro → [0,1). Sem Math.random, para o mesmo nome dar sempre a mesma parede. */
function dispersao(ix, iy, semente) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(semente, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/* Ruído de valor PERIÓDICO (tileável): `cx` × `cy` células por mapa; a última liga-se à primeira,
   por isso a costura de repetição não se vê. Devolve Float32Array n×n em [0,1]. */
export function ruidoPeriodico(n, cx, cy, semente) {
  const out = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    const fy = (y / n) * cy;
    const iy = Math.floor(fy);
    const ty = fy - iy;
    const sy = ty * ty * (3 - 2 * ty);
    const y0 = iy % cy, y1 = (y0 + 1) % cy;
    for (let x = 0; x < n; x++) {
      const fx = (x / n) * cx;
      const ix = Math.floor(fx);
      const tx = fx - ix;
      const sx = tx * tx * (3 - 2 * tx);
      const x0 = ix % cx, x1 = (x0 + 1) % cx;
      const a = dispersao(x0, y0, semente), b = dispersao(x1, y0, semente);
      const c = dispersao(x0, y1, semente), d = dispersao(x1, y1, semente);
      const topo = a + (b - a) * sx;
      const base = c + (d - c) * sx;
      out[y * n + x] = topo + (base - topo) * sy;
    }
  }
  return out;
}

/* Soma de oitavas (fbm), normalizada para [0,1]. */
function fbm(n, semente, oitavas) {
  const out = new Float32Array(n * n);
  let soma = 0;
  for (let k = 0; k < oitavas; k++) {
    const celulas = 4 * 2 ** k;
    const amp = 0.5 ** k;
    soma += amp;
    const r = ruidoPeriodico(n, celulas, celulas, semente + k * 17);
    for (let i = 0; i < out.length; i++) out[i] += r[i] * amp;
  }
  for (let i = 0; i < out.length; i++) out[i] /= soma;
  return out;
}

/* A altura de cada tipo, em [0,1]. */
export function alturaDe(tipo, n, semente) {
  if (tipo === 'reboco') {
    const grosso = fbm(n, semente, 4);
    const grao = ruidoPeriodico(n, n / 2, n / 2, semente + 9);
    return grosso.map((v, i) => 0.75 * v + 0.25 * grao[i]);
  }
  if (tipo === 'resina') {
    const suave = fbm(n, semente, 2);
    const grao = ruidoPeriodico(n, n / 2, n / 2, semente + 5);
    return suave.map((v, i) => 0.6 * v + 0.4 * grao[i]);
  }
  if (tipo === 'escovado') {
    // poucas células em x e muitas em y: as variações ficam em faixas horizontais (riscas)
    const riscas = ruidoPeriodico(n, 2, n / 2, semente);
    const fino = ruidoPeriodico(n, 1, n, semente + 3);
    return riscas.map((v, i) => 0.85 * v + 0.15 * fino[i]);
  }
  throw new Error(`tipo PBR desconhecido: ${tipo}`);
}

/* Normal map (OpenGL: +Y no sentido de +v). Codificado em RGBA8: 0..255 ↦ -1..1. */
export function normaisDe(altura, n, k) {
  const out = new Uint8Array(n * n * 4);
  const h = (x, y) => altura[((y + n) % n) * n + ((x + n) % n)];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = (h(x + 1, y) - h(x - 1, y)) * 0.5 * k;   // inclinação, em x
      const dy = (h(x, y + 1) - h(x, y - 1)) * 0.5 * k;   // inclinação, em y (+v)
      let nx = -dx, ny = -dy, nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len; ny /= len; nz /= len;
      const i = (y * n + x) * 4;
      out[i] = Math.round((nx * 0.5 + 0.5) * 255);
      out[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out[i + 3] = 255;
    }
  }
  return out;
}

/* Rugosidade como FRAÇÃO do material: 1 = a rugosidade do material; `min` = o ponto mais liso.
   O canal verde é o que o three.js lê; põe-se o mesmo nos três canais para ficar legível. */
export function rugosidadeDe(altura, n, min) {
  const out = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const v = Math.round((min + (1 - min) * altura[i]) * 255);
    out[i * 4] = v; out[i * 4 + 1] = v; out[i * 4 + 2] = v; out[i * 4 + 3] = 255;
  }
  return out;
}

const cache = new Map();

/** Os dois mapas de um tipo (criados uma vez, partilhados por todos os materiais desse tipo). */
export function mapasPBR(tipo, { n = 256, semente = 7 } = {}) {
  const chave = `${tipo}|${n}|${semente}`;
  if (cache.has(chave)) return cache.get(chave);
  const p = TIPOS_PBR[tipo];
  if (!p) throw new Error(`tipo PBR desconhecido: ${tipo}`);
  const altura = alturaDe(tipo, n, semente);
  const normalMap = new THREE.DataTexture(normaisDe(altura, n, p.k), n, n, THREE.RGBAFormat);
  const roughnessMap = new THREE.DataTexture(rugosidadeDe(altura, n, p.min), n, n, THREE.RGBAFormat);
  for (const t of [normalMap, roughnessMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    // as UVs das geometrias extrudidas estão em unidades da cena: uma repetição a cada `escala`
    t.repeat.set(1 / p.escala, 1 / p.escala);
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4;
    t.needsUpdate = true;
  }
  const r = { normalMap, roughnessMap };
  cache.set(chave, r);
  return r;
}

/** Liga o PBR a um material já criado. Não muda cor, `roughness` nem `metalness`. */
export function aplicarPBR(material, tipo, { forca = 1 } = {}) {
  const m = mapasPBR(tipo);
  material.normalMap = m.normalMap;
  material.roughnessMap = m.roughnessMap;
  material.normalScale = new THREE.Vector2(forca, forca);
  material.needsUpdate = true;
  return material;
}
