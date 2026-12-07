---
title: Salvar em um arquivo .scenarly
summary: Mantenha um arquivo real do seu projeto no disco que o Scenarly atualiza sozinho. Apenas no app para desktop.
category: Salvamento, armazenamento e sincronização
order: 240
---

No app para desktop (Windows e Mac), você pode salvar um projeto em um arquivo `.scenarly` em qualquer pasta. A partir daí, **o Scenarly mantém esse arquivo atualizado sozinho** enquanto você escreve. Não há nada para salvar manualmente.

O arquivo contém o projeto inteiro, incluindo imagens e áudios dos quadros. Ele é seu: copie, faça backup ou envie para alguém.

Salvar em um arquivo não está disponível na web, no iPhone, no iPad nem no Android. Nessas plataformas, ⌘S / Ctrl+S baixa uma cópia `.scenarly`, assim como exportar uma.

## Começar a salvar em um arquivo

- Pressione **⌘S** (Mac) ou **Ctrl+S** (Windows) e selecione **Escolher um local…**, ou
- passe o mouse sobre o **status de salvamento** na barra superior e selecione **Salvar como…**.

Escolha uma pasta e um nome. A linha **Arquivo** no status de salvamento passa a exibir **Salvo**, com o local do arquivo logo abaixo. Pressionar ⌘S / Ctrl+S novamente apenas confirma que o arquivo está sendo mantido atualizado.

## Gerenciar o arquivo

Pelo status de salvamento na barra superior:

- **Mostrar na pasta** abre a pasta onde o arquivo está.
- **Salvar como…** passa a salvar em um novo arquivo.
- **Parar de salvar neste arquivo**: o Scenarly para de atualizar o arquivo. O arquivo em si permanece onde está, e o projeto continua salvo no app.
- **Usar um arquivo existente…** vincula o projeto a um arquivo dele que já está neste computador — por exemplo, sincronizado de outro computador ou restaurado de um backup. O conteúdo é mesclado, não sobrescrito.
- **Compactar arquivo** aparece quando o arquivo pode ficar bem menor (20% ou mais), geralmente depois que você remove imagens ou áudios.

## Regras importantes

- **Um arquivo por projeto.** Dois projetos não podem salvar no mesmo arquivo. Se você escolher um local onde já existe o arquivo de outro projeto, o Scenarly pergunta antes de substituí-lo, e o outro projeto deixa de ser salvo no disco.
- **Pastas sincronizadas funcionam bem.** Se o arquivo ficar no Dropbox, iCloud Drive, OneDrive ou similar e mudar em outro computador, o Scenarly mescla essas alterações em vez de sobrescrevê-las.
- **Se o arquivo for movido ou desaparecer**, a linha Arquivo mostra **Requer atenção**. Veja ["Requer atenção" em um arquivo](/help/file-needs-attention).

## Abrir um arquivo .scenarly

Abrir um arquivo `.scenarly` de um projeto que você já tem oferece a opção de **atualizar** sua cópia ou **mesclar** as duas caso ambas tenham mudado. Caso contrário, ele abre como um novo projeto. Antes de mesclar, o Scenarly salva um instantâneo da sua versão atual para que você possa reverter.
