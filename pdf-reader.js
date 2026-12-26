// In-page PDF reader (PDF.js). Without it, PDF links simply open the file.
(() => {
  const i18n = window.PORTFOLIO_I18N;
  const byId = (id) => document.getElementById(id);
  const dialog = byId('pdfReader');
  const canvas = byId('pdfCanvas');
  const status = byId('pdfStatus');
  const pageInput = byId('pdfPage');
  const zoom = byId('pdfZoom');
  const scroll = byId('pdfScroll');
  const CV_FILE = /^CV_SANY_El_Ghali_(FR|ENG|AR)\.pdf$/;

  const preview = document.createElement('img');
  preview.id = 'pdfFallback';
  preview.hidden = true;
  scroll.prepend(preview);

  let library = null;
  let importAttempt = 0;
  let loadingTask = null;
  let pdf = null;
  let renderTask = null;
  let currentURL = null;
  let opener = null;
  let pageNumber = 1;
  // A new document or page takes a number; work that finishes with an old number is dropped.
  let documentRun = 0;
  let pageRun = 0;

  const isLocalPDF = (link) => {
    const url = new URL(link.href);
    return url.origin === location.origin && url.pathname.toLowerCase().endsWith('.pdf') && !link.hasAttribute('download');
  };
  const fileName = () => decodeURIComponent(currentURL.pathname.split('/').pop());

  function enableControls(ready) {
    pageInput.disabled = !ready;
    zoom.disabled = !ready;
    byId('pdfPrevious').disabled = !ready || pageNumber <= 1;
    byId('pdfNext').disabled = !ready || pageNumber >= pdf.numPages;
  }

  function hidePage() {
    enableControls(false);
    canvas.hidden = true;
    byId('pdfTextDetails').hidden = true;
  }

  // Each CV has a picture of its page, shown when PDF.js cannot run.
  function showPreview() {
    const run = documentRun;
    preview.onload = () => {
      if (run !== documentRun) return;
      preview.hidden = false;
      preview.alt = i18n.pdf('fallback');
      status.textContent = i18n.pdf('fallback');
      byId('pdfTotal').textContent = '1';
      zoom.disabled = false;
      sizePreview();
    };
    preview.src = fileName().replace('.pdf', '.preview.png');
  }

  function sizePreview() {
    // The picture was made at twice the page size.
    preview.style.width = zoom.value === 'fit' ? '' : `${preview.naturalWidth / 2 * Number(zoom.value)}px`;
  }

  function fail(error) {
    console.error('PDF reader:', error);
    status.textContent = i18n.pdf('error');
    byId('pdfRetry').hidden = false;
    hidePage();
    if (CV_FILE.test(fileName())) showPreview();
  }

  async function stopRendering() {
    renderTask?.cancel();
    // A cancelled task rejects by design; its error has already been handled where it was started.
    await renderTask?.promise.catch(() => {});
  }

  async function drawPage(page) {
    const fitWidth = Math.max(0.2, (scroll.clientWidth - 32) / page.getViewport({ scale: 1 }).width);
    const viewport = page.getViewport({ scale: zoom.value === 'fit' ? fitWidth : Number(zoom.value) });
    const density = Math.min(devicePixelRatio, 2);
    canvas.width = Math.floor(viewport.width * density);
    canvas.height = Math.floor(viewport.height * density);
    canvas.style.width = `${viewport.width}px`;
    canvas.style.height = `${viewport.height}px`;
    renderTask = page.render({ canvasContext: canvas.getContext('2d'), viewport, transform: [density, 0, 0, density, 0, 0] });
    await renderTask.promise;
  }

  // page.getTextContent() iterates over a stream with "for await", which Safari 26 does not support.
  async function readText(page) {
    const reader = page.streamTextContent().getReader();
    let text = '';
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      text += part.value.items.map((item) => item.str + (item.hasEOL ? '\n' : ' ')).join('');
    }
    return text;
  }

  // The text is an addition: without it, the page image stays on screen.
  async function showText(page, stale) {
    try {
      const text = await readText(page);
      if (stale()) return;
      byId('pdfText').textContent = text || i18n.pdf('empty');
      byId('pdfTextDetails').hidden = false;
    } catch (error) {
      if (!stale()) console.warn('PDF text unavailable:', error);
    }
  }

  async function showPage() {
    const run = ++pageRun;
    const stale = () => run !== pageRun;
    await stopRendering();
    if (stale()) return;
    hidePage();
    status.textContent = i18n.pdf('rendering');
    let page;
    try {
      page = await pdf.getPage(pageNumber);
      if (stale()) return;
      await drawPage(page);
      if (stale()) return;
      const position = { page: i18n.number(pageNumber, 0), total: i18n.number(pdf.numPages, 0) };
      canvas.hidden = false;
      canvas.setAttribute('aria-label', i18n.pdf('pageImage', position));
      pageInput.value = String(pageNumber);
      pageInput.max = String(pdf.numPages);
      pageInput.removeAttribute('aria-invalid');
      byId('pdfTotal').textContent = position.total;
      status.textContent = i18n.pdf('ready', position);
      enableControls(true);
      currentURL.hash = `page=${pageNumber}`;
      byId('pdfExternal').href = currentURL.href;
      scroll.scrollTo(0, 0);
    } catch (error) {
      if (!stale()) fail(error);
      return;
    }
    showText(page, stale);
  }

  async function loadLibrary() {
    // Browsers remember a failed import, so a retry needs a new address.
    library ??= await import(`./pdf.min.mjs?attempt=${importAttempt++}`);
    library.GlobalWorkerOptions.workerSrc = 'pdf.worker.min.mjs';
  }

  async function load() {
    const run = ++documentRun;
    pageRun++;
    pdf = null;
    preview.hidden = true;
    hidePage();
    byId('pdfRetry').hidden = true;
    byId('pdfTotal').textContent = '—';
    status.textContent = i18n.pdf('loading');
    try {
      await stopRendering();
      await loadingTask?.destroy();
      await loadLibrary();
      if (run !== documentRun) return;
      const assets = new URL('./', location.href).href;
      const url = currentURL.href.split('#')[0];
      loadingTask = library.getDocument({ url, standardFontDataUrl: assets, wasmUrl: assets, isEvalSupported: false });
      const loaded = await loadingTask.promise;
      if (run !== documentRun) return;
      pdf = loaded;
      pageNumber = Math.min(pageNumber, pdf.numPages);
      await showPage();
    } catch (error) {
      if (run === documentRun) fail(error);
    }
  }

  async function open(link) {
    opener = link;
    currentURL = new URL(link.href);
    const requested = Number(new URLSearchParams(currentURL.hash.slice(1)).get('page'));
    pageNumber = Number.isInteger(requested) && requested > 0 ? requested : 1;
    if (document.fullscreenElement) await document.exitFullscreen();
    document.dispatchEvent(new Event('portfolio:reading'));
    byId('pdfName').textContent = fileName();
    byId('pdfExternal').href = currentURL.href;
    byId('pdfDownload').href = currentURL.href.split('#')[0];
    byId('pdfTextDetails').open = false;
    zoom.value = 'fit';
    dialog.showModal();
    document.documentElement.classList.add('di-pdf-open');
    load();
  }

  function close() {
    documentRun++;
    pageRun++;
    renderTask?.cancel();
    loadingTask?.destroy();
    loadingTask = null;
    renderTask = null;
    pdf = null;
    // An empty canvas gives its memory back.
    canvas.width = 0;
    canvas.height = 0;
    preview.removeAttribute('src');
    preview.hidden = true;
    byId('pdfText').textContent = '';
    document.documentElement.classList.remove('di-pdf-open');
    opener.focus({ preventScroll: true });
  }

  function turnPage(change) {
    pageNumber += change;
    showPage();
  }

  function goToPage(event) {
    event.preventDefault();
    if (!pageInput.checkValidity()) {
      pageInput.setAttribute('aria-invalid', 'true');
      status.textContent = i18n.pdf('invalid');
      return;
    }
    pageNumber = pageInput.valueAsNumber;
    showPage();
  }

  for (const link of document.querySelectorAll('a[href]')) if (isLocalPDF(link)) link.setAttribute('aria-haspopup', 'dialog');

  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[href]');
    const newTab = event.ctrlKey || event.metaKey || event.shiftKey || event.altKey;
    if (!link || newTab || dialog.contains(link) || !isLocalPDF(link)) return;
    event.preventDefault();
    open(link);
  });
  byId('pdfClose').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', close);
  byId('pdfPrevious').addEventListener('click', () => turnPage(-1));
  byId('pdfNext').addEventListener('click', () => turnPage(1));
  byId('pdfPageForm').addEventListener('submit', goToPage);
  pageInput.addEventListener('change', goToPage);
  byId('pdfRetry').addEventListener('click', load);
  zoom.addEventListener('change', () => (preview.hidden ? showPage() : sizePreview()));

  let resizeTimer = null;
  addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (pdf && zoom.value === 'fit') showPage(); }, 150);
  });
})();
