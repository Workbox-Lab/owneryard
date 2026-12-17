/* eslint-disable */
(() => {
  const tauri = window.__TAURI__;
  if (tauri === undefined || tauri.core === undefined) {
    return;
  }

  let timer = 0;

  function collect() {
    const main = document.querySelector("main");
    const text = main === null ? "" : (main.innerText || "").slice(0, 8000);
    const screens = [{ name: "Screen", text }];
    return fetch("/api/proposals?status=pending", { credentials: "include" })
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => {
        const proposals =
          body !== null && Array.isArray(body.proposals) ? body.proposals : [];
        if (proposals.length > 0) {
          const lines = proposals
            .map((item) =>
              `${item.kind || "proposal"} ${item.status || ""}`.trim(),
            )
            .join("\n");
          screens.push({ name: "Inbox", text: lines.slice(0, 8000) });
        }
        return tauri.core.invoke("cache_snapshot", { screens });
      });
  }

  function schedule() {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      collect().catch(() => {});
    }, 500);
  }

  schedule();
  const root = document.body;
  if (root !== null) {
    new MutationObserver(schedule).observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }
})();
