// Lets phones treat TillVerify as an app. It deliberately stores nothing: every page,
// login and count comes straight from the server, so nothing is ever out of date.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
