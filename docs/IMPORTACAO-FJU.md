# Preparação para a infraestrutura FJU

## Origem e independência

Este repositório contém uma importação de código-fonte do Luau no commit `542af84ae543934090432709829efe872c5d8eba`. O histórico do repositório de origem não foi importado. Este projeto é independente: não partilha implantação, credenciais, base de dados nem domínio com a versão pública existente. As perguntas de exemplo são os decks versionados já existentes; não foi importado um banco de produção.

## Validação de preparação

No checkout isolado Windows, Node 26.15.1, `npm ci --ignore-scripts --no-audit --no-fund` e `npm test -- --test-concurrency=1 --test-timeout=120000` executaram os dois builds e 52 testes: 51 aprovados, zero falhas, 1 ignorado (SIGTERM no Windows). Repetir no Node 22/Linux, inclusive SIGTERM, e validar a imagem Docker antes de homologar.

## Handoff de infraestrutura

- Não publicar na Vercel nem apontar DNS desta preparação sem decisão separada.
- Confirmar com a equipe de infraestrutura o projeto GitLab, as branches protegidas e o fluxo de revisão. O `.gitlab-ci.yml` existente propõe `feature/*` para `hml` e, em outro MR, para `main`; o layout GitOps e o runner precisam de validação.
- Confirmar registry, runner/buildah ou equivalente, caminhos GitOps/ArgoCD, RKE2 e credenciais protegidas do CI. Não copiar credenciais da versão pública.
- `Dockerfile`: Node 22, porta 8080, `/healthz` e `/readyz`. Com `QUIZ_HOT=1`, usar exatamente uma réplica, estratégia Recreate e volume persistente `/dados`. Consultar `docs/IMPLANTACAO.md` para variáveis e segurança do proxy.
- O servidor atual utiliza libSQL/SQLite. Postgres/Redis continuam evolução separada, dependente de requisitos e validação da infra. Não apontar duas instâncias para o banco da versão pública.
- Em HML, confirmar HTTPS, cabeçalhos encaminhados, CSP, persistência, sessão, fluxo de partida e QR. Somente com janela e autorização de infra, testar carga; 20 mil jogadores simultâneos ainda não foram comprovados. Nunca executar teste de carga em produção.

Este é um repositório de preparação de código, não uma implantação homologada.