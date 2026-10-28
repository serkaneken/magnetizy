/*
 * AI Asistan chat widget loader.
 * <script src="https://<app>/widget.js" data-key="<webchat key>" data-lang="tr" async></script>
 * Adds a chat bubble; the chat itself runs in an iframe served by the app, so the host page's
 * styles and scripts can't interfere with it and it can't read the host page.
 */
(function () {
  var script = document.currentScript;
  if (!script || window.__aiAsistanWidget) return;
  var key = script.getAttribute("data-key");
  if (!key || !/^[A-Za-z0-9_-]{24}$/.test(key)) return;
  window.__aiAsistanWidget = true;

  var lang = script.getAttribute("data-lang") === "en" ? "en" : "tr";
  var color = script.getAttribute("data-color") || "#0f9d6b";
  var origin = new URL(script.src).origin;

  var frame = document.createElement("iframe");
  frame.src = origin + "/" + lang + "/c/" + key + "?embed=1";
  frame.title = lang === "en" ? "Chat" : "Sohbet";
  frame.setAttribute("allow", "clipboard-write");
  frame.style.cssText =
    "position:fixed;z-index:2147483646;bottom:88px;right:16px;width:min(380px,calc(100vw - 32px));" +
    "height:min(580px,calc(100vh - 120px));border:0;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.18);" +
    "background:#fff;display:none;";

  var button = document.createElement("button");
  button.type = "button";
  button.setAttribute("aria-label", lang === "en" ? "Open chat" : "Sohbeti aç");
  button.innerHTML =
    '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
  button.style.cssText =
    "position:fixed;z-index:2147483647;bottom:20px;right:16px;width:56px;height:56px;border-radius:50%;" +
    "border:0;cursor:pointer;color:#fff;background:" +
    color +
    ";box-shadow:0 6px 20px rgba(0,0,0,.2);" +
    "display:flex;align-items:center;justify-content:center;";

  var open = false;
  button.addEventListener("click", function () {
    open = !open;
    frame.style.display = open ? "block" : "none";
    button.setAttribute("aria-expanded", String(open));
  });

  function mount() {
    document.body.appendChild(frame);
    document.body.appendChild(button);
  }
  if (document.body) mount();
  else document.addEventListener("DOMContentLoaded", mount);
})();
