# Ensaio de restauro — A5 (1.90.1)

**Data:** 31 dez 2026 (UTC)
**Onde:** projeto Supabase de teste `orbita-restauro-teste` (ref `xgkgnohvfbgsoemwcddx`, org «chelton777's Org», eu-west-1, plano Free). **Não é a base de produção do Orbita.**

## Procedimento e resultado

| Passo | Hora (UTC) | Resultado |
|---|---|---|
| Criar `orbita_leads` (definição de `supabase/orbita_schema.sql`) e inserir 50 leads de exemplo | 04:34:3x | 50 linhas |
| Cópia de segurança (`orbita_leads_copia`) | 04:34:36 | 50 linhas; soma `1d5cf33ed8fa7b93e0f5ecbf47c8db64` |
| Apagar todos os leads | 04:34:39 | 0 linhas |
| Restaurar a partir da cópia | 04:34:43 | 50 linhas; soma `1d5cf33ed8fa7b93e0f5ecbf47c8db64` |

A soma é `md5` dos `dedupe_key` ordenados. Antes e depois são iguais: a restauração repôs os mesmos 50 registos.

## O que este ensaio prova e o que não prova

- **Prova:** a sequência copiar → apagar → restaurar funciona, com verificação de soma, numa base Postgres (Supabase) real.
- **Não prova:** o `api/_backup.mjs` do repositório contra o Supabase (o `testar()` existente só restaura numa base em memória); nem a base de produção.
- Os 50 leads são de exemplo, marcados com `source = 'ensaio-restauro'`.

## Estado do ambiente de teste

- Projeto ativo. Para o pausar, usar o painel do Supabase ou pedir.
- A palavra-passe da base de dados não está registada em lado nenhum: o projeto não é acedido por ela.
