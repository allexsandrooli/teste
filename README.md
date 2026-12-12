# Memória de Aprovação V2 — início do projeto

## Stack
- React + TypeScript + Vite
- Supabase Auth + Postgres + Row Level Security
- Supabase Edge Function para IA (chave guardada no servidor)
- `ts-fsrs` para repetição espaçada

## Rodar localmente
1. Instale Node.js LTS.
2. `npm install`
3. Copie `.env.example` para `.env` e preencha URL e anon key do Supabase.
4. Execute `npm run dev`.

## Banco de dados
No painel do Supabase, abra SQL Editor e execute `supabase/migrations/001_initial_schema.sql`.

## IA
A função `supabase/functions/analyze-question/index.ts` usa a API de Chat Completions no servidor.
Faça deploy com Supabase CLI e configure `OPENAI_API_KEY` como secret:
`supabase secrets set OPENAI_API_KEY=...`
A chamada da IA pode gerar cobrança no provedor. Não configure a chave nem habilite IA paga sem autorização do usuário.

## Migração da V1
Na V1, use **Desempenho/Backup → Exportar backup** e salve o JSON. Na V2, entre na conta e use **Importar backup V1**.
O importador mapeia IDs antigos, matérias, assuntos, cartões, intervalos e histórico; não apaga os dados existentes. Ele ignora duplicatas por ID e pode ser executado novamente com segurança.

## Situação do projeto
Este é o primeiro scaffold executável da aplicação. O banco, autenticação, importação de backup e fluxo de análise estão preparados. A hospedagem pública, credenciais Supabase e chave do provedor de IA ainda precisam ser configuradas pelo proprietário. Nenhum dado é enviado para serviço externo até que o usuário configure o Supabase e acione a função de IA.
