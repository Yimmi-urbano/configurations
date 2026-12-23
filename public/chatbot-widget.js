/* Chat web de tienda. Uso:
   <script src="https://API/api/chatbot/widget.js" data-domain="mitienda.pe" defer></script> */
(function () {
  var script = document.currentScript;
  if (!script) return;
  var base = script.src.replace(/\/widget\.js.*$/, '');
  var domain = script.getAttribute('data-domain') || location.hostname;
  var history = [];

  function call(path, options) {
    options = options || {};
    options.headers = { domain: domain, 'Content-Type': 'application/json' };
    return fetch(base + path, options).then(function (response) {
      return response.json().then(function (body) {
        if (!response.ok) throw new Error(body.message || 'No fue posible responder.');
        return body.data;
      });
    });
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  // El texto del modelo se inserta como texto; solo se enlazan direcciones de la propia tienda.
  function fill(node, text) {
    text.split(/(https:\/\/[^\s)\]]+)/g).forEach(function (part) {
      if (part.indexOf('https://' + domain + '/') === 0) {
        var link = el('a', '', part.replace(/[.,]$/, ''));
        link.href = link.textContent;
        link.target = '_blank';
        link.rel = 'noopener';
        node.appendChild(link);
      } else if (part) node.appendChild(document.createTextNode(part));
    });
  }

  call('/public/info').then(function (info) {
    if (!info.enabled) return;
    var host = document.body.appendChild(el('div'));
    var root = host.attachShadow({ mode: 'open' });
    var style = el('style');
    style.textContent = [
      '*{box-sizing:border-box;font-family:system-ui,sans-serif}',
      '.open{position:fixed;right:16px;bottom:88px;z-index:2147483000;border:0;border-radius:999px;padding:14px 20px;color:#fff;font-size:14px;font-weight:600;cursor:pointer}',
      '.panel{position:fixed;right:16px;bottom:88px;z-index:2147483001;width:min(360px,calc(100vw - 32px));height:min(520px,calc(100vh - 120px));display:none;flex-direction:column;background:#fff;color:#1e293b;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden}',
      '.panel.show{display:flex}',
      'header{display:flex;justify-content:space-between;align-items:center;padding:12px 16px;color:#fff;font-weight:600}',
      'header button{background:none;border:0;color:#fff;font-size:22px;cursor:pointer}',
      '.log{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px}',
      '.msg{max-width:85%;padding:9px 12px;border-radius:12px;font-size:14px;line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere}',
      '.bot{background:#f1f5f9;align-self:flex-start}.me{background:#1e293b;color:#fff;align-self:flex-end}',
      'form{display:flex;gap:8px;padding:10px;border-top:1px solid #e2e8f0}',
      'input{flex:1;min-width:0;border:1px solid #cbd5e1;border-radius:10px;padding:10px;font-size:14px;color:#1e293b;background:#fff}',
      'form button{border:0;border-radius:10px;padding:0 14px;color:#fff;font-weight:600;cursor:pointer}',
      'button:disabled{opacity:.6;cursor:default}'
    ].join('');
    var open = el('button', 'open', 'Chatea con nosotros');
    var panel = el('section', 'panel');
    var header = el('header');
    var close = el('button', '', '×');
    var log = el('div', 'log');
    var form = el('form');
    var input = el('input');
    var send = el('button', '', 'Enviar');
    close.type = 'button';
    close.setAttribute('aria-label', 'Cerrar chat');
    input.placeholder = 'Escribe tu consulta';
    input.setAttribute('aria-label', 'Escribe tu consulta');
    input.maxLength = 600;
    log.setAttribute('aria-live', 'polite');
    [open, header, send].forEach(function (node) { node.style.background = info.color; });
    header.appendChild(el('span', '', info.botName));
    header.appendChild(close);
    form.appendChild(input);
    form.appendChild(send);
    panel.appendChild(header);
    panel.appendChild(log);
    panel.appendChild(form);
    root.appendChild(style);
    root.appendChild(open);
    root.appendChild(panel);

    function add(who, text) {
      var node = el('div', 'msg ' + who);
      fill(node, text);
      log.appendChild(node);
      log.scrollTop = log.scrollHeight;
      return node;
    }

    add('bot', info.welcomeMessage);
    open.onclick = function () { panel.classList.add('show'); open.style.display = 'none'; input.focus(); };
    close.onclick = function () { panel.classList.remove('show'); open.style.display = ''; };
    form.onsubmit = function (event) {
      event.preventDefault();
      var message = input.value.trim();
      if (!message || send.disabled) return;
      input.value = '';
      send.disabled = true;
      add('me', message);
      var waiting = add('bot', 'Escribiendo…');
      call('/public/chat', { method: 'POST', body: JSON.stringify({ message: message, history: history }) })
        .then(function (data) {
          waiting.textContent = '';
          fill(waiting, data.reply);
          history.push({ role: 'user', content: message }, { role: 'assistant', content: data.reply });
          history = history.slice(-6);
        })
        .catch(function (error) { waiting.textContent = error.message; })
        .then(function () { send.disabled = false; log.scrollTop = log.scrollHeight; });
    };
  }).catch(function () {});
})();
