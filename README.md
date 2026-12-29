# NationStates issue results

Userscript que mostra, direto na página de cada issue do NationStates, os efeitos
de cada opção registrados por [mwq.dds.nl/ns/results](http://www.mwq.dds.nl/ns/results/).

Em cada botão **Accept** aparece:

- o *effect line* da opção ("divorce is illegal" etc.);
- **Civil Rights, Economy e Political Freedom** em destaque, com a média e a faixa.
  Verde quer dizer que sobe e nenhum registro mostra queda; vermelho, que cai e
  nenhum registro mostra alta. **Amarelo, "sobe ou cai"**, quer dizer que há
  registros nos dois sentidos: a média mostra só a tendência entre as nações. A
  borda dourada marca a maior média entre as opções que nunca fizeram aquela
  estatística cair, então nem toda issue tem uma;
- políticas que a opção adiciona ou remove;
- "Todos os efeitos", que abre a lista completa;
- quantos registros o site tem para aquela opção.

![exemplo](docs/exemplo.png)

## Preset "Melhorar o país"

Os botões **Foco atual / Melhorar o país** trocam o que o script mostra, e a
escolha vale para as três páginas. No preset, o que importa são os fatores bons
(Health, Safety, Intelligence, Economic Output…) e os ruins (Crime, Corruption,
Obesity…), e não só as três liberdades.

- **Issues**: cada opção ganha uma **nota**, o que melhora, o que piora e a nota
  por tema. A borda dourada marca a maior nota; se nenhuma for positiva, o
  script avisa que dar Dismiss pode ser melhor.
- **Resoluções e criação de nação**: o jogo não dá números ali, então o script só
  conta quantos fatores melhoram e quantos pioram.

A nota é calculada assim:

1. cada mudança média é dividida pelo tamanho típico da mudança daquele fator nas
   issues (`STAT_SCALE`), com no máximo 3, para que um fator de números grandes
   não domine;
2. os fatores ruins contam ao contrário;
3. os fatores são agrupados em temas (`THEMES`, no topo do script), e cada tema
   vale a média dos seus fatores, para que Health e Lifespan, por exemplo, não
   contem em dobro;
4. a nota é a soma dos temas.

Influence e World Assembly Endorsements ficam de fora, porque dependem de outros
jogadores. Social Conservatism também não conta, porque é questão de estilo de
país (Authoritarianism conta como ruim). Economic Output não tem dados nas issues e só conta nas outras duas
páginas.

![exemplo do preset](docs/exemplo-preset.png)

## Resoluções da World Assembly

Nas páginas de resolução e na lista de adoção da General Assembly, o script lê o
que o próprio jogo mostra (**Winners**, **Losers** e **Policies**) e diz, para
**Civil Rights, Economy e Political Freedom**:

- **▲ sobe / ▼ cai**: o jogo lista a estatística diretamente;
- **▲ provável / ▼ provável** (borda tracejada): o jogo não lista, mas algo que ele
  lista costuma puxar a estatística. Por exemplo, Economy cai junto com
  **Economic Freedom** em 96% das vezes, e cancelar a política **No Emigration**
  sobe Civil Rights;
- **▲ talvez / ▼ talvez**: a mesma ideia, mas com uma ligação que só às vezes faz
  efeito (ex.: Rudeness mexe em Political Freedom em ~1 de cada 5 issues);
- **? sinais opostos**: há pistas nos dois sentidos;
- **não listado**: nada do que o jogo lista costuma puxar a estatística.

"Por quê?" abre a lista de pistas, com os números de cada uma.

![exemplo de efeitos indiretos](docs/exemplo-indireto.png)

As ligações vêm de 6.868 opções de issues do mwq.dds.nl: para cada estatística (e
cada política adicionada ou removida), contamos quantas vezes as três se moveram
na mesma direção, na oposta, ou ficaram paradas. Só entram ligações com pelo
menos 80% de concordância. Resoluções mexem nas mesmas estatísticas do jogo, então
a direção deve valer, mas o tamanho não é conhecido. Para recalcular, rode
`node tools/build-indirect.js` e copie `INDIRECT_STATS` e `INDIRECT_POLICIES` para
o script.

## Criação de nação

Na página de criar nação (`page=create_nation`), o script mostra embaixo de cada
resposta do questionário e de cada história o que ela faz com **CR** (Civil
Rights), **EC** (Economy) e **PF** (Political Freedom):

- **▲ / ▼**: o próprio jogo lista esse efeito para a resposta;
- **(▲) / (▼)**: efeito indireto provável, pela mesma tabela das resoluções
  (ex.: uma resposta que sobe Economic Freedom quase sempre sobe Economy);
- **?**: sinais opostos; **–**: nada indica mudança.

Passe o mouse sobre a linha para ver o porquê. Os dados de todas as respostas já
vêm na página (o jogo só mostra os da resposta marcada). Nos botões de estilo
(Anarchic… Tyrannical), o script mostra o ponto de partida de cada liberdade, de
0 a 100, o mesmo que o gráfico Freedom mostra ao escolher.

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
- `THEMES`: os fatores bons e ruins do preset "Melhorar o país", por tema.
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
`node test/run-resolution.js` faz o mesmo com uma página falsa de resolução, e
`node test/run-preset.js` confere o preset "Melhorar o país" nas três páginas.
