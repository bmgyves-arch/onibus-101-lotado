# Ônibus 101 Lotado

Jogo 3D no navegador: você é o passageiro e precisa sobreviver dentro do busão lotado do Centro até o Jequiezinho.

Feito por Brenno Yves · @brennoyvesz

## Publicação

- Site estático em `index.html`, sem etapa de build.
- Ranking global em `functions/api/ranking.js` (Cloudflare Pages Function).
- Banco: Cloudflare D1 vinculado ao projeto Pages com o nome de binding `DB`.
- Qualquer visitante pode abrir **Ranking** no menu e ver os mesmos nomes e pontuações, sem precisar jogar antes.
- Sem rede ou sem o binding, o jogo mantém o ranking local do aparelho como fallback.

### Configuração no Cloudflare

1. Criar um banco D1 chamado `onibus-101-lotado-ranking`.
2. Criar o projeto Pages a partir deste repositório, branch `main`, sem comando de build e com diretório de saída `/`.
3. Em **Settings → Functions → D1 database bindings**, adicionar o binding `DB` apontando para `onibus-101-lotado-ranking` em produção (e preview, se disponível).
4. Fazer um novo deploy depois de salvar o binding.
5. Testar `GET /api/ranking`, enviar uma pontuação de teste com `POST /api/ranking`, ler de volta como visitante e remover o registro de teste pelo console do D1.
