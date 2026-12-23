/*
 * Mesa de ayuda chat widget (stage 7). Paste it in any site:
 *   <script src="https://YOUR-HELPDESK/widget.js" async></script>
 * Options: data-position="left" | "right" (default) and data-label="Chat".
 * No dependencies: a floating button and an iframe with the conversation, loaded on first use.
 */
(function () {
  'use strict';
  var script = document.currentScript;
  if (window.HelpDeskWidget || !script || !script.src) return;

  var origin = new URL(script.src).origin;
  var side = script.getAttribute('data-position') === 'left' ? 'left' : 'right';
  var label = (script.getAttribute('data-label') || '').trim().slice(0, 40);

  // Shadow DOM: the styles of the site and the ones of the widget never touch each other.
  var host = document.createElement('div');
  host.setAttribute('data-helpdesk-widget', '');
  var root = host.attachShadow({ mode: 'open' });

  var style = document.createElement('style');
  style.textContent =
    ':host{all:initial}' +
    '*{box-sizing:border-box}' +
    '.launcher,.panel{position:fixed;' +
    side +
    ':20px;z-index:2147483000}' +
    '.launcher{bottom:20px;display:inline-flex;align-items:center;gap:8px;height:52px;min-width:52px;' +
    'justify-content:center;padding:0 14px;border:0;border-radius:26px;background:#18181b;color:#fafafa;' +
    'font:500 15px/1 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;cursor:pointer;' +
    'box-shadow:0 0 0 1px rgb(255 255 255/.14),0 8px 24px -6px rgb(0 0 0/.35);' +
    'transition:transform 160ms cubic-bezier(.23,1,.32,1)}' +
    '.launcher:active{transform:scale(.97)}' +
    '.launcher:focus-visible{outline:2px solid #71717a;outline-offset:3px}' +
    '.launcher svg{width:22px;height:22px;flex:none}' +
    '.dot{position:absolute;top:2px;' +
    side +
    ':2px;width:13px;height:13px;border-radius:50%;' +
    'background:#e5484d;border:2px solid #fafafa}' +
    '.panel{bottom:84px;width:380px;height:min(600px,calc(100vh - 104px));max-width:calc(100vw - 40px);' +
    'border:0;border-radius:16px;background:transparent;color-scheme:normal;' +
    'box-shadow:0 0 0 1px rgb(128 128 128/.28),0 24px 64px -12px rgb(0 0 0/.35);' +
    'transform-origin:bottom ' +
    side +
    ';animation:in 200ms cubic-bezier(.23,1,.32,1)}' +
    '[hidden]{display:none!important}' +
    '@keyframes in{from{opacity:0;transform:scale(.97)}}' +
    '@media (max-width:480px){.panel{inset:0;width:100%;height:100%;max-width:none;border-radius:0;box-shadow:none}' +
    '.launcher.open{display:none}}' +
    '@media (prefers-reduced-motion:reduce){.panel{animation:none}.launcher{transition:none}}';

  var button = document.createElement('button');
  button.type = 'button';
  button.className = 'launcher';
  button.innerHTML =
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" ' +
    'stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/></svg>';
  if (label) {
    var text = document.createElement('span');
    text.textContent = label;
    button.appendChild(text);
  }
  var dot = document.createElement('span');
  dot.className = 'dot';
  dot.hidden = true;
  button.appendChild(dot);

  var frame = null;
  var isOpen = false;

  function render() {
    button.setAttribute('aria-expanded', String(isOpen));
    button.setAttribute(
      'aria-label',
      isOpen
        ? 'Cerrar el chat de soporte'
        : dot.hidden
          ? 'Abrir el chat de soporte'
          : 'Abrir el chat de soporte: tenés un mensaje nuevo',
    );
    button.classList.toggle('open', isOpen);
    if (frame) frame.hidden = !isOpen;
  }

  function open() {
    if (!frame) {
      frame = document.createElement('iframe');
      frame.className = 'panel';
      frame.title = 'Chat de soporte';
      frame.src = origin + '/widget';
      root.insertBefore(frame, button);
    }
    isOpen = true;
    dot.hidden = true;
    render();
    frame.focus();
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    render();
    button.focus();
  }

  function onMessage(event) {
    // Only our own iframe talks to this script.
    if (event.origin !== origin || !frame || event.source !== frame.contentWindow) return;
    if (event.data === 'helpdesk:close') close();
    if (event.data === 'helpdesk:message' && !isOpen) {
      dot.hidden = false;
      render();
    }
  }

  button.addEventListener('click', function () {
    if (isOpen) close();
    else open();
  });
  window.addEventListener('message', onMessage);

  root.appendChild(style);
  root.appendChild(button);
  render();

  function mount() {
    document.body.appendChild(host);
  }
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount);

  window.HelpDeskWidget = {
    open: open,
    close: close,
    destroy: function () {
      window.removeEventListener('message', onMessage);
      host.remove();
      delete window.HelpDeskWidget;
    },
  };
})();
