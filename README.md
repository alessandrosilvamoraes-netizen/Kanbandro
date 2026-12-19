# Kanbandro (PWA)

Quadro Kanban pessoal — marinho e dourado — instalável como aplicativo,
funcionando offline e com sincronização opcional pelo Google Drive.

Colunas personalizáveis (Notas fixa por último), cartões com prioridade,
categoria e lembrete (sem alarme sonoro), setinhas para mover entre colunas,
arrastar com toque e segure no celular, busca em todas as colunas e nota em
tela cheia com formatação, imagens, tabelas coladas do Excel/OneNote e
exportação TXT/RTF/PDF.

Os dados ficam no aparelho (localStorage) e, se você conectar, sincronizam
automaticamente com o arquivo `kanbandro-dados.json` no seu Google Drive.
Só o código fica neste repositório — seus cartões e notas, não.

## Como instalar

1. Abra o endereço do site no **Chrome** ou **Edge** (celular ou computador).
2. Toque no menu do navegador e escolha **Instalar aplicativo**
   (no computador, o ícone de instalar aparece na barra de endereço;
   dentro do app, o botão ↻ também mostra "Instalar aplicativo" quando
   disponível).
3. Pronto: o Kanbandro ganha ícone próprio, abre em janela separada e
   funciona offline depois da primeira abertura.

## Como conectar o Google Drive

Pré-requisito único: colar o seu `GOOGLE_CLIENT_ID` no código (abaixo).
Depois disso, dentro do app:

1. Toque no botão **↻** (canto superior direito).
2. Toque em **Conectar Google Drive** e autorize com sua conta Google.
3. Na primeira vez, o arquivo `kanbandro-dados.json` é criado no seu Drive
   com os dados do aparelho. Se já existir um arquivo de outro aparelho,
   o app compara as datas e **pergunta** qual versão usar — nunca
   sobrescreve em silêncio.
4. Daí em diante: ao abrir, baixa a versão mais nova; a cada alteração,
   sobe de volta (o status aparece no topo: sincronizado, sincronizando,
   offline ou erro).

O acesso é só ao arquivo que o próprio Kanbandro cria (escopo
`drive.file`): ele não enxerga o restante do seu Drive.

Sem conectar, o app funciona 100% local. Em ↻ também há
**Exportar/Importar JSON** como reserva manual.

## Onde colar o CLIENT_ID (uma vez só)

1. Acesse o [Google Cloud Console](https://console.cloud.google.com/) e
   crie um projeto (ex.: "Kanbandro").
2. Em **APIs e serviços → Biblioteca**, ative a **Google Drive API**.
3. Em **APIs e serviços → Tela de consentimento OAuth**, configure como
   "Externo", preencha o básico e adicione seu e-mail como usuário de teste
   (ou publique o app).
4. Em **APIs e serviços → Credenciais → Criar credenciais → ID do cliente
   OAuth**, escolha **Aplicativo da Web**.
5. Em **Origens JavaScript autorizadas**, adicione o endereço do site,
   por exemplo: `https://SEU-USUARIO.github.io`
6. Copie o ID gerado e cole em [`drive-sync.js`](drive-sync.js), na linha:

   ```js
   const GOOGLE_CLIENT_ID = "COLE_SEU_CLIENT_ID_AQUI";
   ```

O `client_id` de aplicativo web é público (não é segredo) — pode ficar no
código do repositório sem problema.

## Arquivos

- `index.html` — o app (quadro, cartões, nota em tela cheia)
- `drive-sync.js` — sincronização com o Google Drive + exportar/importar JSON
- `manifest.webmanifest` — manifesto do PWA (instalação)
- `sw.js` — service worker (funcionamento offline)
- `icons/` — ícones do aplicativo

Tudo com caminhos relativos: funciona na raiz de um domínio ou em subpasta,
como no GitHub Pages (`usuario.github.io/kanbandro/`).
