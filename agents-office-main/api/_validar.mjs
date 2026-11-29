/* ===========================================================================
   Validadores de entrada — escritos à mão (Fase 2 do contrato, 24 nov).

   Sem dependências novas. Cada validador devolve:
     { ok: true, valor }            — o valor já normalizado
     { ok: false, erro }            — uma frase em português, para mostrar ao dono

   Regras:
   · o que não é do tipo certo é RECUSADO, nunca convertido em silêncio
     (String(objeto) → "[object Object]" e "false" → verdadeiro eram os dois casos);
   · as mensagens dizem o campo e a regra; não dizem nada do interior do sistema
     (nada de SQL, URLs, nomes de variáveis ou pilhas de erro).
   =========================================================================== */
import { AGENTS, DEPT_KEYS } from '../src/data.js';

/* As salas que têm lugares. O Cérebro não tem secretárias (ver office.test.mjs). */
export const SALAS_COM_LUGARES = Object.freeze([...DEPT_KEYS]);
/* As salas como a base as conhece no pedido do escritório: são os valores de
   SALA_PARA_TIPO em src/ponte.js (um teste confirma que estão sincronizados). */
export const SALAS_DA_BASE = Object.freeze(new Set(['command', 'engineering', 'prospect', 'media', 'design', 'sales']));
/* Os agentes que existem no escritório (49, de src/data.js). */
export const IDS_AGENTES = new Set(AGENTS.map((a) => a.id));

const e = (erro) => ({ ok: false, erro });
const vazio = (v) => v === undefined || v === null;

/** Um corpo de pedido tem de ser um objeto simples (não lista, não texto, não nulo). */
export function corpoObjeto(corpo) {
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) {
    return e('o pedido tem de ser um objeto com os campos da tarefa');
  }
  return { ok: true, valor: corpo };
}

/** Texto opcional. Ausente → ''. Não-texto → recusado. Passa do limite → recusado. */
export function textoOpcional(valor, { campo, max = 200 } = {}) {
  if (vazio(valor)) return { ok: true, valor: '' };
  if (typeof valor !== 'string') return e(`${campo} tem de ser texto`);
  const t = valor.trim();
  if (t.length > max) return e(`${campo} passa de ${max} caracteres`);
  return { ok: true, valor: t };
}

/** Verdadeiro/falso opcional. Ausente → `padrao`. Qualquer outra coisa (inclusive "false") → recusado. */
export function booleanoOpcional(valor, { campo, padrao = false } = {}) {
  if (vazio(valor)) return { ok: true, valor: padrao };
  if (typeof valor !== 'boolean') return e(`${campo} tem de ser verdadeiro ou falso`);
  return { ok: true, valor };
}

/** Escolha de uma lista de valores permitidos. Vazio → ''. Fora da lista → recusado. */
export function escolhaOpcional(valor, { campo, permitidos } = {}) {
  if (vazio(valor) || valor === '') return { ok: true, valor: '' };
  const lista = permitidos instanceof Set ? permitidos : new Set(permitidos);
  if (typeof valor !== 'string' || !lista.has(valor)) {
    return e(`${campo} não existe — escolhe uma das opções disponíveis`);
  }
  return { ok: true, valor };
}
