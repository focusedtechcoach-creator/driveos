// DriveOS service worker — shows Team message notifications (Web Push) and opens the app when one is tapped.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (err) { d = { title: 'Team message', body: e.data ? e.data.text() : '' }; }
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    wins.forEach(w => w.postMessage({ type: 'team' }));   // open app windows update their badge
    await self.registration.showNotification(d.title || 'Team message', { body: d.body || '', tag: d.tag || 'team', renotify: true,
      icon: '/icon-192.png', badge: '/icon-192.png', data: { url: d.url || '/app#/team' } });
  })());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/app#/team', self.location.origin).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) { if (new URL(w.url).pathname === new URL(url).pathname) { await w.focus(); return w.navigate ? w.navigate(url) : null; } }
    return self.clients.openWindow(url);
  })());
});
