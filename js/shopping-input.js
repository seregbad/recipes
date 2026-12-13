// Быстрый ввод покупок. Микрофон и камера работают только при открытом окне.
(() => {
  const { actions, forms, openModal, closeModal, esc, icon, toast, unitSelect, addToShopping } = App;
  const head = title => `<div class="form-head"><h2>${title}</h2><button type="button" class="icon-btn" data-act="close" aria-label="Закрыть">${icon('x')}</button></div>`;
  let mic, camera, lookup;
  function stopMic() {
    const active = mic;
    mic = null;
    if (active) { try { active.abort(); } catch {} }
  }
  function stopVideo() {
    camera?.abort();
    camera = null;
  }
  function stop() {
    stopMic(); stopVideo(); lookup?.abort(); lookup = null;
  }
  App.hooks.stopInput = stop;
  document.getElementById('modal').addEventListener('close', () => {
    if (!document.getElementById('modal').open) stop();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    if (camera || mic) {
      const info = document.getElementById('input-info');
      if (info) info.textContent = 'Остановлено. Запустите ещё раз.';
    }
    stop();
  });
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  const fallback = 'Нажмите на поле и выберите микрофон клавиатуры или введите текст.';
  actions['voice-list'] = () => {
    openModal(`<form class="form" data-form="voice-parse">${head('Список голосом')}
      <small>Называйте продукты через «и» или «запятая». Например, «молоко два литра, хлеб и десять яиц».</small>
      <textarea rows="4" name="words" required placeholder="Назовите или введите продукты" aria-label="Список продуктов"></textarea>
      ${Speech ? '<button class="btn" type="button" data-act="dictate">Начать диктовку</button>' : ''}
      <small id="input-info" role="status">${Speech ? 'Браузер может отправлять звук в свой сервис распознавания.' : fallback}</small>
      <button class="btn primary">Проверить список</button></form>`);
  };
  actions.dictate = el => {
    if (mic) { mic.stop(); return; }
    const field = el.form.elements.words, info = document.getElementById('input-info');
    try {
      const speech = mic = new Speech();
      speech.lang = 'ru-RU';
      speech.interimResults = false;
      speech.continuous = false;
      el.textContent = 'Закончить';
      info.textContent = 'Слушаю…';
      speech.onresult = e => {
        if (mic !== speech) return;
        const text = Array.from(e.results).map(r => r[0].transcript).join(' ');
        field.value = [field.value.trim(), text].filter(Boolean).join('\n');
        info.textContent = 'Можно поправить текст или продиктовать ещё.';
      };
      speech.onerror = () => { if (mic === speech) info.textContent = fallback; };
      speech.onend = () => {
        if (mic !== speech) return;
        mic = null;
        el.textContent = 'Начать диктовку';
        if (info.textContent === 'Слушаю…') info.textContent = fallback;
      };
      speech.start();
    } catch { stopMic(); el.textContent = 'Начать диктовку'; info.textContent = fallback; }
  };
  const numbers = { один:1, одна:1, одно:1, одну:1, два:2, две:2, три:3, четыре:4, пять:5, шесть:6, семь:7, восемь:8, девять:9, десять:10, полтора:1.5, полторы:1.5 };
  function parseList(words) {
    return words.toLowerCase().replace(/ё/g,'е').replace(/(\d),(\d)/g,'$1.$2')
      .replace(/(^|\s)запятая(?=\s|$)/g, ',').split(/[,;\n]+|\s+и\s+|[.!?](?=\s|$)/)
      .map(s => s.trim().replace(/^(?:купи|купить|добавь|нужно купить)\s+/, ''))
      .map(s => s.split(/\s+/).map(w => Object.hasOwn(numbers,w) ? String(numbers[w]) : w).join(' '))
      .map(s => U.parseIngredientLine(s)).filter(i => i?.name).map(i => {
        if (i.qty && !i.unit) i.unit = 'шт';
        if (i.qty && /^(яиц|яйца)$/.test(i.name)) i.name = 'Яйцо';
        return i;
      });
  }
  forms['voice-parse'] = f => {
    const items = parseList(f.elements.words.value);
    if (!items.length) return toast('Назовите хотя бы один продукт');
    openModal(`<form class="form" data-form="voice-save">${head('Проверьте покупки')}
      ${items.map(i => `<div class="voice-item">
        <input aria-label="Продукт" value="${esc(i.name)}" placeholder="Продукт">
        <div class="grid2"><input aria-label="Количество" inputmode="decimal" placeholder="Количество" value="${esc(i.qty)}">${unitSelect(i.unit)}</div></div>`).join('')}
      <small>Чтобы пропустить продукт, сотрите его название. Количество одинаковых товаров сложится.</small>
      <button class="btn primary">Добавить в покупки</button></form>`);
  };
  forms['voice-save'] = async f => {
    const items = [...f.querySelectorAll('.voice-item')].map(row => {
      const [name,qty,unit] = row.querySelectorAll('input,select');
      return { name:name.value.trim(), qty:qty.value.trim(), unit:unit.value };
    }).filter(i => i.name);
    if (!items.length) return toast('Укажите продукт');
    const n = await addToShopping(items);
    closeModal(); toast('В списке обновлено товаров: ' + n);
  };
  function valid(code) {
    if (!/^(?:\d{8}|\d{12,14})$/.test(code) || /^0+$/.test(code)) return false;
    return [...code].reverse().reduce((s,c,i) => s + (+c) * (i % 2 ? 3 : 1),0) % 10 === 0;
  }
  function showProduct(code) {
    if (!valid(code)) return toast('Проверьте цифры штрихкода');
    const known = Store.get('settings','barcode-' + code);
    openModal(`<form class="form" data-form="barcode-save" data-code="${code}">${head('Добавить товар')}
      <small>${code}</small>
      <label>Продукт<input required name="name" data-suggest maxlength="120" value="${esc(known?.product || '')}" placeholder="Название продукта"></label>
      ${known ? '' : '<button type="button" class="btn" data-act="barcode-find">Найти в Open Food Facts</button><small id="lookup-info" role="status">Для поиска отправим только номер штрихкода. Можно вписать название вручную.</small>'}
      <div class="grid2"><label>Количество<input name="qty" value="1" inputmode="decimal"></label><label>Единица${unitSelect(known?.unit || 'шт')}</label></div>
      <small>Запомним название для следующих покупок.</small>
      <button class="btn primary">Добавить в покупки</button>
      <button class="linklike" type="button" data-act="barcode-open">Другой штрихкод</button></form>`);
  }
  actions['barcode-find'] = async el => {
    const f = el.form, field = f.elements.name, original = field.value;
    const info = document.getElementById('lookup-info');
    const ctrl = lookup = new AbortController(), timer = setTimeout(() => ctrl.abort(),10000);
    el.disabled = true;
    info.textContent = 'Ищу товар…';
    try {
      const res = await fetch('https://world.openfoodfacts.org/api/v2/product/' + f.dataset.code + '.json?fields=product_name_ru,product_name', {
        signal: ctrl.signal, credentials: 'omit', referrerPolicy: 'no-referrer'
      });
      const p = res.ok && (await res.json()).product;
      const name = p?.product_name_ru || p?.product_name;
      if (name && field.value === original) field.value = name.slice(0,120);
      info.textContent = name ? 'Проверьте название из Open Food Facts.' : 'Товар не найден. Введите название.';
    } catch { info.textContent = 'Поиск недоступен. Введите название.'; }
    finally { clearTimeout(timer); el.disabled = false; if (lookup === ctrl) lookup = null; }
  };
  forms['barcode-save'] = async f => {
    const code = f.dataset.code, name = f.elements.name.value.trim(), unit = f.elements.unit.value;
    if (!valid(code) || !name) return toast('Укажите название и верный код');
    const id = 'barcode-' + code, known = Store.get('settings',id);
    if (known?.product !== name || known?.unit !== unit) await Store.save('settings',{id,product:name,unit});
    await addToShopping([{name, qty:f.elements.qty.value.trim(), unit}]);
    closeModal(); toast('В покупках · ' + name);
  };
  forms['barcode-manual'] = f => showProduct(f.elements.code.value.replace(/[\s-]/g,''));
  actions['barcode-open'] = () => {
    openModal(`<form class="form" data-form="barcode-manual">${head('Штрихкод товара')}
      <video playsinline muted autoplay hidden style="width:100%;max-height:34vh;object-fit:contain;background:black"></video>
      <button type="button" class="btn primary" data-act="barcode-camera">Включить камеру</button>
      <small id="input-info" role="status">Держите полоски вертикально. Изображение остаётся на устройстве.</small>
      <label>Или введите цифры<input name="code" inputmode="numeric" autocomplete="off" required placeholder="8, 12, 13 или 14 цифр"></label>
      <button class="btn">Продолжить</button></form>`);
  };
  // Читаем узкую центральную полосу кадра. Камеру освобождаем при выходе из окна.
  function decode(canvas,reader) {
    const { width:w,height:h } = canvas;
    const pixels = canvas.getContext('2d').getImageData(0,0,w,h).data;
    const lum = new Uint8ClampedArray(w*h);
    for (let i=0; i<lum.length; i++) lum[i] = (pixels[4*i] + 2*pixels[4*i+1] + pixels[4*i+2]) >> 2;
    const source = new ZXing.RGBLuminanceSource(lum,w,h);
    const bitmap = new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(source));
    try { return reader.decodeWithState(bitmap).getText(); } catch { return ''; }
  }
  actions['barcode-camera'] = async el => {
    if (camera) { stopVideo(); return; }
    const video = el.form.querySelector('video'), info = document.getElementById('input-info');
    const ctrl = camera = new AbortController();
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d',{willReadFrequently:true});
    let stream, timer;
    function cleanup() {
      clearTimeout(timer);
      stream?.getTracks().forEach(t => t.stop());
      video.srcObject = null; video.hidden = true;
      el.textContent = 'Включить камеру';
    }
    ctrl.signal.addEventListener('abort',cleanup,{once:true});
    el.textContent = 'Остановить камеру';
    info.textContent = 'Открываю камеру…';
    try {
      stream = await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280}},audio:false});
      if (ctrl.signal.aborted) { stream.getTracks().forEach(t => t.stop()); return; }
      video.srcObject = stream; video.hidden = false;
      await video.play();
      if (!window.ZXing) await Receipt.loadScript('https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js');
      if (ctrl.signal.aborted) return;
      const reader = new ZXing.MultiFormatReader();
      reader.setHints(new Map([[ZXing.DecodeHintType.POSSIBLE_FORMATS,
        ['EAN_13','EAN_8','UPC_A','ITF'].map(k => ZXing.BarcodeFormat[k])]]));
      info.textContent = 'Поместите весь штрихкод по центру кадра.';
      function scan() {
        if (ctrl.signal.aborted) return;
        try {
          const w = video.videoWidth, h = video.videoHeight;
          if (w && h) {
            canvas.width = Math.min(1200,w);
            canvas.height = Math.min(156,Math.round(h * canvas.width / w));
            const band = canvas.height * w / canvas.width;
            ctx.drawImage(video,0,(h-band)/2,w,band,0,0,canvas.width,canvas.height);
            const code = decode(canvas,reader);
            if (valid(code)) { showProduct(code); return; }
          }
          timer = setTimeout(scan,240);
        } catch { stopVideo(); info.textContent = 'Введите номер вручную.'; }
      }
      scan();
    } catch {
      if (!ctrl.signal.aborted) {
        stopVideo();
        info.textContent = 'Проверьте доступ к камере и интернет или введите цифры вручную.';
      }
    }
  };
})();
