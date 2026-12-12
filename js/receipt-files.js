// Импорт электронных чеков. Письма и вложения разбираются на устройстве.
(() => {
  const cdn = 'https://cdn.jsdelivr.net/npm/';
  const pdfPath = cdn + 'pdfjs-dist@4.10.38/legacy/build/';
  const maxBytes = 16 * 1024 * 1024;
  function decode(bytes) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { return new TextDecoder('windows-1251').decode(bytes); }
  }
  function htmlText(source) {
    // Содержимое template инертно. Не загружаем картинки и ссылки из почты.
    const node = document.createElement('template');
    node.innerHTML = source;
    const root = node.content;
    root.querySelectorAll('script,style,svg,noscript,iframe,object,head').forEach(el => el.remove());
    root.querySelectorAll('tr').forEach(row => {
      if (row.querySelector('table')) return;
      const cells = [...row.cells].map(cell => cell.textContent.trim().replace(/\s+/g, ' '));
      if (cells.length > 1) row.textContent = cells.join(' ');
    });
    root.querySelectorAll('br,div,p,tr,li,h1,h2,h3').forEach(el => el.after('\n'));
    return root.textContent;
  }
  function tableLine(line) {
    // Распространённые колонки «Товар | Количество | Цена | Сумма» и «Товар | Цена | Количество | Сумма».
    const m = line.match(/^(.+?[а-яёa-z].*?)\s+(\d{1,6}(?:[.,]\d{1,3})?)\s*(?:шт\.?|кг|л|₽)?\s+(\d{1,6}(?:[.,]\d{1,3})?)\s*(?:шт\.?|кг|л|₽)?\s+(\d{1,6}[.,]\d{2})$/i);
    if (!m) return line;
    const numbers = m.slice(2).map(x => Number(x.replace(',', '.')));
    if (Math.abs(numbers[0] * numbers[1] - numbers[2]) > 0.011) return line;
    const priceFirst = /[.,]\d{2}$/.test(m[2]) && !/[.,]\d{2}$/.test(m[3]);
    const qty = priceFirst ? numbers[1] : numbers[0];
    const price = priceFirst ? numbers[0] : numbers[1];
    return m[1] + ' ' + qty + ' x ' + price.toFixed(2) + ' = ' + m[4];
  }
  function parse(source) {
    if (!source || source.length > 500000) throw Error('Выберите один чек или вставьте только строки с товарами.');
    let text = source.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').replace(/&amp;/gi, '&').trim();
    if (/возврат\s+прихода/i.test(text)) throw Error('Это возврат. Его нельзя записать как покупку.');
    const codes = new Map();
    for (const match of text.matchAll(/t=\d{8}T\d{4,6}(?:&(?:s|fn|i|fp|n)=[\d.,]+){4,5}/gi)) {
      const qr = Receipt.parseQR(match[0].replace(/[.,]+$/, ''));
      if (qr) codes.set(qr.key, qr);
    }
    if (codes.size > 1) throw Error('Найдено несколько чеков. Вставьте один чек.');
    const lines = text.split('\n');
    if (lines.length > 5000) throw Error('Слишком много строк. Вставьте только сам чек.');
    // Отсекаем подпись, почту и длинные ссылки до разбора позиций.
    text = lines.filter(l => l.length < 500 && !/@|https?:\/\/|отписаться|подписка|^от кого/i.test(l))
      .map(l => l.trim().replace(/\s*(?:₽|руб\.?)\s*$/i, '')).map(tableLine).join('\n');
    const p = Receipt.parseText(text);
    const qr = [...codes.values()][0] || Receipt.parseQR(Receipt.qrFromText(p));
    if (qr?.refund) throw Error('Это возврат. Его нельзя записать как покупку.');
    return { ...p, qr, qrraw: qr?.raw || '', ocrTotal: p.total, info: {}, text: '' };
  }
  async function pdf(bytes) {
    let lib;
    try { lib = await import(pdfPath + 'pdf.min.mjs'); }
    catch { throw Error('Для первого открытия PDF нужен интернет. Можно вставить текст чека.'); }
    lib.GlobalWorkerOptions.workerSrc = pdfPath + 'pdf.worker.min.mjs';
    const job = lib.getDocument({ data: bytes, isEvalSupported: false, disableFontFace: true, useSystemFonts: false });
    try {
      const doc = await job.promise;
      if (doc.numPages > 12) throw Error('Выберите PDF одного чека до 12 страниц.');
      const pages = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const { items } = await page.getTextContent();
        let y, line = '';
        const lines = [];
        for (const item of items) {
          if (!item.str) continue;
          if (y != null && Math.abs(y - item.transform[5]) > 2) { lines.push(line); line = ''; }
          line += (line ? ' ' : '') + item.str;
          y = item.transform[5];
        }
        pages.push([...lines, line].join('\n'));
        const single = doc.numPages === 1 && pages[0].trim() ? parse(pages[0]) : null;
        if (single ? !single.items.length && !single.qr : pages.at(-1).trim().length < 40) {
          const canvas = document.createElement('canvas');
          const size = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: Math.min(3, 1900 / Math.max(size.width, size.height)) });
          canvas.width = viewport.width; canvas.height = viewport.height;
          try {
            await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
            const qr = await Receipt.findQR(canvas);
            if (qr) pages.push(qr.raw);
          } finally { canvas.width = canvas.height = 1; }
        }
        page.cleanup();
      }
      return parse(pages.join('\n'));
    } catch (e) {
      if (e.name === 'PasswordException') throw Error('PDF защищён паролем. Вставьте текст чека.');
      throw e;
    } finally { await job.destroy(); }
  }
  async function read(file, nested = false) {
    if (!file.size || file.size > maxBytes) throw Error('Выберите непустой файл до 16 МБ.');
    const name = file.name.toLowerCase(), type = file.type;
    if (type.startsWith('image/') || /\.(png|jpe?g|heic|webp)$/.test(name)) {
      const qr = await Receipt.quickQR([file]);
      if (!qr) throw Error('Не вижу QR. Для фото без кода выберите «Другие способы» → «Прочитать чек по фото».');
      return { qr, items: [] };
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (name.endsWith('.pdf') || type === 'application/pdf') return pdf(bytes);
    if (!nested && (name.endsWith('.eml') || type === 'message/rfc822')) {
      let PostalMime;
      try { PostalMime = (await import(cdn + 'postal-mime@2.4.3/+esm')).default; }
      catch { throw Error('Для первого открытия письма нужен интернет. Можно вставить текст.'); }
      const mail = await new PostalMime().parse(bytes.buffer);
      const docs = mail.attachments.filter(a => /\.(pdf|txt|html?)$/i.test(a.filename || '') || a.mimeType === 'application/pdf');
      if (docs.length > 1) throw Error('В письме несколько документов. Сохраните нужное вложение и выберите его отдельно.');
      const asFile = a => new File([a.content], a.filename || 'check', { type: a.mimeType });
      let reason;
      if (docs.length) {
        try {
          const result = await read(asFile(docs[0]), true);
          if (result.qr || result.items.length) return result;
        } catch (e) { reason = e; }
      }
      for (const body of [mail.text, mail.html && htmlText(mail.html)]) {
        if (!body?.trim()) continue;
        const result = parse(body);
        if (result.qr || result.items.length) return result;
      }
      for (const a of mail.attachments.filter(a => /^image\/(png|jpeg)$/.test(a.mimeType)).slice(0, 3)) {
        const qr = await Receipt.quickQR([asFile(a)]).catch(() => null);
        if (qr) return { qr, items: [] };
      }
      throw reason || Error('В письме нет товаров или QR. Если в нём только ссылка, скачайте сам чек.');
    }
    if (!/\.(txt|html?)$/.test(name) && !['text/plain','text/html'].includes(type)) throw Error('Выберите PDF, EML, TXT, HTML или фото.');
    const source = decode(bytes);
    return parse(/\.html?$/.test(name) || type === 'text/html' ? htmlText(source) : source);
  }
  window.ReceiptFiles = { read, parse };
})();
