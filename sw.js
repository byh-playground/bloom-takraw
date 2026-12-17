// bloom-gamekit pwa가 생성한 파일입니다. 직접 고치지 말고 생성 스크립트를 다시 실행하세요.
(function serviceWorker(config) {
  const SCOPE = new URL(self.registration.scope);
  const INDEX = new URL("index.html", SCOPE).pathname;
  const ISOLATION = config.isolation?.pathname === SCOPE.pathname ? config.isolation : null;
  const PREFIX = `bloom-pwa:${SCOPE.pathname}:`;
  const RUNTIME = PREFIX + "runtime";
  const GAMEKIT_CACHE = PREFIX + "gamekit";
  const GAMEKIT = new RegExp(config.gamekit);
  self.addEventListener("install", () => {
    self.skipWaiting();
  });
  self.addEventListener("activate", (event) => {
    event.waitUntil(
      Promise.all([
        self.clients.claim(),
        caches.keys().then(
          (keys) => Promise.all(
            keys.filter((key) => key.startsWith(PREFIX) && key !== RUNTIME && key !== GAMEKIT_CACHE).map((key) => caches.delete(key))
          )
        )
      ])
    );
  });
  function isolationEntry(address) {
    return ISOLATION && address.origin === SCOPE.origin && (address.pathname === SCOPE.pathname || address.pathname === INDEX);
  }
  if (ISOLATION) {
    self.addEventListener("message", (event) => {
      const PORT = event.ports[0];
      const SOURCE = event.source;
      if (event.data === ISOLATION.capability && PORT && SOURCE?.type === "window" && SOURCE.frameType !== "nested" && isolationEntry(new URL(SOURCE.url))) {
        PORT.postMessage({ capability: ISOLATION.capability, scope: SCOPE.href });
      }
    });
  }
  async function offline(request, error) {
    const STORE = await caches.open(RUNTIME);
    const NAVIGATE = request.mode === "navigate";
    let response = await STORE.match(request, { ignoreSearch: NAVIGATE });
    const ADDRESS = new URL(request.url);
    if (!response && NAVIGATE && ADDRESS.pathname.endsWith("/")) {
      response = await STORE.match(new URL("index.html", ADDRESS).href);
    }
    if (!response) {
      throw error;
    }
    return response;
  }
  async function sameOrigin(event) {
    const REQUEST = event.request;
    let response;
    try {
      response = await fetch(REQUEST, { cache: "no-cache" });
    } catch (error) {
      return offline(REQUEST, error);
    }
    if (response.status === 200) {
      const COPY = response.clone();
      event.waitUntil(caches.open(RUNTIME).then((store) => store.put(REQUEST, COPY)));
    }
    return response;
  }
  async function gamekit(request) {
    const STORE = await caches.open(GAMEKIT_CACHE);
    const CACHED = await STORE.match(request);
    if (CACHED) {
      return CACHED;
    }
    const RESPONSE = await fetch(request);
    if (RESPONSE.ok) {
      await STORE.put(request, RESPONSE.clone());
    }
    return RESPONSE;
  }
  function isolateResponse(response, topLevel) {
    if (response.status !== 200 || response.redirected) {
      return response;
    }
    const HEADERS = new Headers(response.headers);
    HEADERS.set("Cross-Origin-Embedder-Policy", "require-corp");
    if (topLevel) {
      HEADERS.set("Cross-Origin-Opener-Policy", "same-origin");
    }
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: HEADERS
    });
  }
  async function isolateEntryWorker(event, response) {
    const CLIENT = event.clientId && await self.clients.get(event.clientId);
    if (CLIENT?.type !== "window" || CLIENT.frameType === "nested" || !isolationEntry(new URL(CLIENT.url))) {
      return response;
    }
    return isolateResponse(response, false);
  }
  self.addEventListener("fetch", (event) => {
    const REQUEST = event.request;
    if (REQUEST.method !== "GET") {
      return;
    }
    const ADDRESS = new URL(REQUEST.url);
    if (ADDRESS.origin === SCOPE.origin) {
      const RESULT = sameOrigin(event);
      const TOP_LEVEL = REQUEST.destination === "document";
      const ISOLATED_NAVIGATION = REQUEST.mode === "navigate" && (TOP_LEVEL || REQUEST.destination === "iframe") && isolationEntry(ADDRESS);
      if (ISOLATED_NAVIGATION) {
        event.respondWith(RESULT.then((response) => isolateResponse(response, TOP_LEVEL)));
      } else if (ISOLATION && REQUEST.destination === "worker" && ADDRESS.pathname.startsWith(SCOPE.pathname)) {
        event.respondWith(RESULT.then((response) => isolateEntryWorker(event, response)));
      } else {
        event.respondWith(RESULT);
      }
    } else if (GAMEKIT.test(REQUEST.url)) {
      event.respondWith(gamekit(REQUEST));
    }
  });
})({
    "gamekit": "^https:\\/\\/cdn\\.jsdelivr\\.net\\/gh\\/byh-playground\\/bloom-gamekit@[0-9a-f]{40}\\/[A-Za-z0-9._/-]+$",
    "isolation": {
        "pathname": "/bloom-takraw/",
        "capability": "bloom-pwa:isolation-capability:1"
    }
});
