---
title: Elementos do roteiro
summary: Os blocos que compõem um roteiro e as teclas que alternam entre eles enquanto você digita.
category: Escrevendo seu roteiro
order: 310
---

Cada linha de um roteiro é um **elemento**: um cabeçalho de cena, uma ação, um nome de personagem e assim por diante. O Scenarly formata cada um automaticamente para você, então basta escolher o tipo da linha e digitar.

## Os elementos

| Elemento | Para que serve | Atalho |
| --- | --- | --- |
| **Cabeçalho de cena** | Onde e quando uma cena acontece: `INT. COZINHA - NOITE` | Alt+S (Option+S no Mac) |
| **Ação** | O que vemos e ouvimos | ⌘2 / Ctrl+2 |
| **Personagem** | O nome de quem fala | ⌘3 / Ctrl+3 |
| **Diálogo** | O que o personagem diz | ⌘4 / Ctrl+4 |
| **Rubrica** | Uma breve indicação dentro do diálogo: `(sussurrando)` | ⌘5 / Ctrl+5 |
| **Transição** | Um corte entre cenas: `CORTA PARA:` | ⌘6 / Ctrl+6 |
| **Seção** | Um cabeçalho para organizar o roteiro em atos ou sequências | ⌘7 / Ctrl+7 |
| **Nota** | Uma anotação para você mesmo. Fica fora das exportações, a menos que você escolha incluir notas. | ⌘8 / Ctrl+8 |

Você pode alterar qualquer atalho. Veja [Personalizar atalhos de teclado](/help/keyboard-shortcuts).

Para mudar o elemento da linha atual, use um atalho ou escolha um no **menu de elementos** na barra superior (no celular ou tablet, na barra de formatação acima do teclado).

## Enter e Tab

**Enter** ao final de uma linha inicia o próximo elemento mais provável:

| Depois de | Enter inicia |
| --- | --- |
| Personagem | Diálogo |
| Rubrica | Diálogo |
| Qualquer outro | Ação |

Pressionar Enter **no meio de um diálogo** divide a fala em duas e repete o nome do personagem acima da segunda, pronto para inserir uma interrupção no meio.

**Tab** alterna a linha atual entre elementos relacionados:

| Em | Tab transforma em |
| --- | --- |
| Ação | Personagem |
| Personagem | Ação |
| Diálogo | Rubrica |
| Rubrica | Diálogo |

## Deixe o Scenarly reconhecer o que você digita

- **Cabeçalhos de cena**: em uma linha de Ação, digite `INT.` ou `EXT.` seguido de um espaço e a linha se transforma em um Cabeçalho de cena.
- **Nomes de personagens**: em uma linha de Ação, digite um nome em maiúsculas seguido de um espaço (`MARIA `) e a linha se transforma em Personagem.
- **Sugestões**: em uma linha de Personagem, o Scenarly sugere os nomes que já existem no roteiro. Em um cabeçalho de cena, depois de `INT.` ou `EXT.`, ele sugere as locações já usadas.

## Atalhos do Fountain

Se você conhece o formato Fountain, os prefixos dele também funcionam. Digite um no início de uma linha:

| Digite | Para obter |
| --- | --- |
| `.` | Cabeçalho de cena |
| `@` | Personagem |
| `!` | Ação |
| `>` | Transição |
| `#` | Seção |
| `[[` | Nota |

O prefixo é removido assim que a linha muda de tipo.

## Diálogo duplo

Para fazer dois personagens falarem ao mesmo tempo, lado a lado, escreva as duas falas uma após a outra. Depois, clique com o botão direito no nome do **primeiro** personagem e escolha **Criar diálogo duplo**.
