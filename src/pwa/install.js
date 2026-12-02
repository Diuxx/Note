export function setupPwa({ canReload, message }) {
  const get = id => document.getElementById(id);
  let installPrompt;
  window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; });
  get('install').onclick = async () => {
    if (!installPrompt) { get('install-help').hidden = false; return; }
    await installPrompt.prompt(); await installPrompt.userChoice; installPrompt = null;
  };
  if (!('serviceWorker' in navigator)) { get('offline-ready').textContent = 'Cache hors ligne non pris en charge.'; return; }
  // Development intentionally avoids a worker that could hide template changes.
  if (['localhost', '127.0.0.1'].includes(location.hostname) && !new URLSearchParams(location.search).has('pwa')) {
    get('offline-ready').textContent = 'Mode développement : ajouter ?pwa=1 à l’adresse pour tester le cache hors ligne.';
    return;
  }
  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(registration => {
    navigator.serviceWorker.ready.then(() => { get('offline-ready').textContent = 'Note est prête pour une ouverture hors ligne.'; });
    const offer = () => { if (registration.waiting) get('update-banner').hidden = false; };
    offer();
    registration.addEventListener('updatefound', () => {
      registration.installing?.addEventListener('statechange', offer);
    });
    get('update').onclick = () => {
      if (!canReload()) { message('Enregistrez votre saisie avant de mettre à jour.'); return; }
      registration.waiting?.postMessage({ type: 'ACTIVATE_UPDATE' });
    };
    let controlled = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (controlled && canReload()) location.reload();
      else if (controlled) message('Mise à jour installée. Rechargez après avoir enregistré votre saisie.');
      controlled = true;
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && navigator.onLine) void registration.update().catch(() => {});
    });
  }).catch(error => message(`Installation hors ligne indisponible : ${error.message}`, true));
}
