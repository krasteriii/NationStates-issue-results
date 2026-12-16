# NationStates issue results

Userscript que mostra, direto na página de cada issue do NationStates, os efeitos
de cada opção registrados por [mwq.dds.nl/ns/results](http://www.mwq.dds.nl/ns/results/).

Em cada botão **Accept** aparece:

- o *effect line* da opção ("divorce is illegal" etc.);
- **Civil Rights, Economy e Political Freedom** em destaque, com a média e a faixa
  (verde = sobe, vermelho = cai). A borda dourada marca a opção com a maior média
  naquela estatística;
- políticas que a opção adiciona ou remove;
- "Todos os efeitos", que abre a lista completa;
- quantos registros o site tem para aquela opção.

![exemplo](docs/exemplo.png)

## Resoluções da World Assembly

Nas páginas de resolução (`page=WA_past_resolution`, `page=ga`, `page=sc`), o script
lê o bloco **World Census Analysis** do próprio jogo e mostra, acima dele, se
**Civil Rights, Economy e Political Freedom** sobem (Winners), caem (Losers) ou não
aparecem ("não listado"). A análise do jogo só lista as maiores mudanças, então uma
estatística não listada ainda pode subir ou cair um pouco. As outras estatísticas listadas vão numa linha abaixo. O jogo não publica
o tamanho desses efeitos, só a direção numa nação típica, e eles só valem para
membros da WA. Se a página não tiver esse bloco, o script não faz nada.

## Instalação

1. Instale o [Tampermonkey](https://www.tampermonkey.net/) ou o
   [Violentmonkey](https://violentmonkey.github.io/) no navegador.
2. Abra o arquivo bruto do script e confirme a instalação:
   <https://raw.githubusercontent.com/krasteriii/NationStates-issue-results/main/nationstates-issue-results.user.js>
3. Na primeira vez que o script buscar dados, o gerenciador pede permissão para
   acessar `mwq.dds.nl`. Escolha **Sempre permitir este domínio**.

## Atualização a cada 24h

O mwq.dds.nl publica dados novos uma vez por dia, por volta da meia-noite GMT.
O script guarda cada issue em cache e só baixa de novo depois da 01:00 UTC
(22:00 em Brasília) do dia seguinte, ou se o cache tiver mais de 24h. O botão
**Atualizar agora**, acima das opções, força um download na hora. Se o site
estiver fora do ar, o script usa o último cache e avisa.

Na lista de issues (`page=dilemmas`), o script coloca um link 📊 ao lado de cada
issue e já baixa os dados delas, para a página da issue abrir sem espera.

## Configuração

No topo do script:

- `KEY_STATS`: as estatísticas em destaque. Use os nomes em inglês, iguais aos do
  mwq.dds.nl (por exemplo `"Wealth Gaps"`, `"Taxation"`).
- `DAILY_REFRESH_HOUR_UTC`: a hora UTC a partir da qual o cache do dia vence.
- `PREFETCH_ON_LIST_PAGE`: `false` para não baixar nada na lista de issues.

## Como as opções são casadas

O mwq.dds.nl numera as opções pelo ID interno do jogo, começando em 1. No
NationStates, o botão de cada opção se chama `choice-0`, `choice-1`…, e uma opção
que sua nação não pode ver some da página sem mudar os IDs das outras. Por isso o
script usa o nome do botão (`choice-N` → opção `N+1`) e não o número exibido na tela.
Linhas como `1/2.` no site valem para as duas opções.

## Teste

`node test/run.js` abre uma página falsa de issue no Chromium (Playwright) com
uma cópia de uma página do mwq.dds.nl e confere os painéis.
`node test/run-resolution.js` faz o mesmo com uma página falsa de resolução.
