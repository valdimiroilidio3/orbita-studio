/* ===========================================================================
   Instanciamento de peças repetidas (cadeiras por sala).

   Uma cadeira é um protótipo (grupo com malhas-filhas diretas). Em vez de ter uma malha por
   cadeira, cada malha do protótipo vira UMA `THREE.InstancedMesh` com uma matriz por posto.
   As cadeiras de uma sala partilham o material dessa sala, por isso o esbatimento de foco
   (que mexe no material) continua a funcionar sem alterações.

   Pura (só depende de `three`), para ser testável em Node sem WebGL.
   =========================================================================== */
import * as THREE from 'three';

/**
 * @param {THREE.Group} proto      protótipo: as malhas são filhas diretas, com identidade na raiz
 * @param {THREE.Matrix4[]} matrizes  transformação mundo de cada cópia
 * @param {{dept?: string}} opts   sala de todas as cópias (vai para userData.dept)
 * @returns {THREE.Group} um grupo com uma InstancedMesh por malha do protótipo
 */
export function instanciarPrototipo(proto, matrizes, { dept = null } = {}) {
  const saida = new THREE.Group();
  saida.name = 'instancias';
  const tmp = new THREE.Matrix4();
  for (const m of proto.children) {
    if (!m.isMesh) {
      // uma peça aninhada perdia-se em silêncio: é melhor parar aqui
      if (m.children.length) throw new Error('instanciar: o protótipo tem peças aninhadas (só malhas diretas)');
      continue;
    }
    m.updateMatrix();
    const inst = new THREE.InstancedMesh(m.geometry, m.material, matrizes.length);
    matrizes.forEach((T, i) => {
      tmp.multiplyMatrices(T, m.matrix);          // mundo = cópia × posição da malha no protótipo
      inst.setMatrixAt(i, tmp);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.castShadow = m.castShadow;
    inst.receiveShadow = m.receiveShadow;
    inst.userData = { ...m.userData, dept, instanciado: true };
    saida.add(inst);
  }
  return saida;
}
