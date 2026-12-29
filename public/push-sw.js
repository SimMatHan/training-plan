// Indlæses i service workeren (vite.config.ts → workbox.importScripts). Serveren sender titel, tekst og side
// (PushMessage i shared/reminders.ts). En tom besked er mobilitetspåmindelsen til en enhed, der er slået til,
// før beskederne fik indhold. iOS kræver, at hver push viser en notifikation, også hvis indholdet ikke kan læses.
const FALLBACK = { title: 'Husk mobilitet', body: 'God morgen! Tag yoga + core i dag.', url: '/', tag: 'mobilitet' };

self.addEventListener('push', (event) => {
  let message = FALLBACK;
  try {
    if (event.data) message = { ...FALLBACK, ...event.data.json() };
  } catch {
    message = { title: 'Træningsnav', body: 'Du har en påmindelse i appen.', url: '/', tag: 'paamindelse' };
  }
  event.waitUntil(
    self.registration.showNotification(message.title, {
      body: message.body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: message.tag,
      data: { url: message.url },
    }),
  );
});

// Tryk på notifikationen: åbn appen på beskedens side (eller fokusér den, hvis den allerede er åben).
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((all) => {
      const open = all.find((c) => 'focus' in c);
      // navigate kan afvises for et vindue, service workeren ikke styrer; så fokuseres det bare.
      if (open) return open.focus().then((c) => c.navigate(url).catch(() => c));
      return self.clients.openWindow(url);
    }),
  );
});
