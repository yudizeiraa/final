# Altab Mobile

Versão para celular do Altab. O mesmo código do app de Windows, com layout de celular
(lista de conversas → tela da conversa com botão voltar), instalação como app (PWA)
e projeto Capacitor para gerar o **APK do Android**.

## Antes de tudo: Firebase
Sem o Firebase configurado o app roda em **modo demonstração** (dados só no próprio aparelho,
sem enviar mensagens a outras pessoas). Para mensagens reais:
1. Preencha `www/config/firebase-config.js` (mesmos passos do README do Altab Desktop).
2. Publique `firestore.rules` e `storage.rules` no Firebase.

## Opção A — Instalar pelo navegador (mais rápido, sem APK)
1. Hospede a pasta `www` em um endereço **https** (Firebase Hosting, Netlify, Vercel ou GitHub Pages).
2. No Firebase: Authentication → Settings → Domínios autorizados → adicione o domínio.
3. No celular, abra o endereço no Chrome → menu ⋮ → **Instalar app** / **Adicionar à tela inicial**.
   (iPhone: Safari → Compartilhar → Adicionar à Tela de Início.)

## Opção B — APK para Android, sem instalar nada no PC
1. Crie um repositório no GitHub e envie todo o conteúdo desta pasta.
2. Aba **Actions** → **Gerar APK do Altab** → **Run workflow**.
3. Ao terminar, baixe o artefato **Altab-APK**, extraia e envie o `app-debug.apk` ao celular.
4. No Android, abra o arquivo e permita "instalar apps desconhecidos" quando pedir.

## Opção C — APK no seu PC (Node 22 + Android Studio)
```
npm install
npx cap add android
npx cap sync android
npx cap open android      # Build > Build APK(s)
```
Adicione ao `android/app/src/main/AndroidManifest.xml` as permissões `RECORD_AUDIO` e `CAMERA`
(necessárias para gravar áudio).

## Observações
- O APK gerado é de **teste (debug)**, ideal para instalar direto. Para a Play Store é preciso assinar um build release.
- iPhone não aceita APK; use a Opção A (PWA). App nativo de iOS exige Mac e conta Apple Developer.
- Notificações push ainda não existem (nem na versão desktop).
