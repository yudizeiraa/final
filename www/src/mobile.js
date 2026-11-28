// Ajustes exclusivos para celular: botão voltar, altura real da tela, teclado e service worker.
(function () {
  const back = document.getElementById('backButton');
  if (back) back.addEventListener('click', () => { if (typeof showWelcome === 'function') showWelcome(); });

  // Botão "voltar" do Android: sai da conversa antes de fechar o app.
  const chatScreen = document.getElementById('chatScreen');
  const isMobile = () => window.matchMedia('(max-width: 760px)').matches;
  let pushed = false;
  new MutationObserver(() => {
    const open = !chatScreen.classList.contains('hidden');
    if (open && isMobile() && !pushed) { history.pushState({ chat: true }, ''); pushed = true; }
    if (!open) pushed = false;
  }).observe(chatScreen, { attributes: true, attributeFilter: ['class'] });
  window.addEventListener('popstate', () => {
    if (!chatScreen.classList.contains('hidden') && isMobile()) { pushed = false; if (typeof showWelcome === 'function') showWelcome(); }
  });

  // Altura útil real (barra do navegador e teclado virtual).
  const setVh = () => document.documentElement.style.setProperty('--app-h', (window.visualViewport ? window.visualViewport.height : window.innerHeight) + 'px');
  setVh();
  window.addEventListener('resize', setVh);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', () => { setVh(); const m = document.getElementById('messageArea'); if (m) m.scrollTop = m.scrollHeight; });

  // Service worker (somente em https, para instalar como PWA).
  if ('serviceWorker' in navigator && location.protocol === 'https:' && location.hostname !== 'localhost') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
