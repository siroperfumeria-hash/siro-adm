// Externalized dev WebSocket error guard (keeps index.html free of inline scripts for strict CSP)
(function () {
  window.addEventListener('unhandledrejection', function (event) {
    var reason = event && event.reason;
    var msg = (reason && (reason.message || String(reason))) || '';
    var stack = (reason && reason.stack) || '';
    if (
      msg.indexOf('WebSocket') !== -1 ||
      msg.indexOf('closed without opened') !== -1 ||
      stack.indexOf('@vite/client') !== -1 ||
      stack.indexOf('createWebSocketModuleRunnerTransport') !== -1
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  });

  window.addEventListener('error', function (event) {
    var msg = (event && event.message) || '';
    var filename = (event && event.filename) || '';
    if (
      msg.indexOf('WebSocket') !== -1 ||
      msg.indexOf('closed without opened') !== -1 ||
      filename.indexOf('@vite/client') !== -1
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  });
})();
