/* eslint-disable */
(() => {
  const root = document.documentElement;
  if (root === null) {
    return;
  }

  function apply() {
    if (navigator.onLine) {
      return;
    }
    if (document.getElementById("tallyhand-offline") === null) {
      const note = document.createElement("p");
      note.id = "tallyhand-offline";
      note.className = "notice";
      note.textContent = "offline";
      if (document.body !== null) {
        document.body.prepend(note);
      }
    }
    for (const button of document.querySelectorAll("button")) {
      const label = (button.textContent || "")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
      if (label === "approve" || label === "propose" || label === "send") {
        button.disabled = true;
      }
    }
  }

  window.addEventListener("offline", apply);
  new MutationObserver(apply).observe(root, {
    childList: true,
    subtree: true,
  });
  apply();
})();
