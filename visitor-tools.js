// Copy buttons, project e-mails and the back-to-top button.
(() => {
  const i18n = window.PORTFOLIO_I18N;
  const email = 'sanyghali@gmail.com';

  async function copy(button, text) {
    const group = button.closest('.di-copy-group');
    const status = group.querySelector('.di-copy-status');
    const manual = group.querySelector('.di-copy-manual');
    const input = manual.querySelector('input');
    manual.hidden = true;
    // Emptied first, so a second identical message is announced again.
    status.textContent = '';
    try {
      await navigator.clipboard.writeText(text);
      status.textContent = i18n.visitor('copied');
    } catch (error) {
      console.warn('Clipboard unavailable:', error);
      status.textContent = i18n.visitor('copyFailed');
      manual.hidden = false;
      input.value = text;
      input.focus();
      input.select();
    }
  }

  function offerCopy(button, text) {
    button.hidden = false;
    button.addEventListener('click', () => copy(button, text));
  }

  offerCopy(document.querySelector('[data-copy-email]'), email);

  for (const group of document.querySelectorAll('[data-project]')) {
    const id = group.dataset.project;
    const title = document.getElementById(id).querySelector('h3').textContent.trim();
    // The shared link leaves out query parameters.
    const url = `${location.origin}${location.pathname}#${id}`;
    const body = [i18n.visitor('greeting'), '', i18n.visitor('projectBody'), title, url, '', ''].join('\n');
    const subject = encodeURIComponent(i18n.visitor('projectSubject') + title);
    group.querySelector('.di-project-email').href = `mailto:${email}?subject=${subject}&body=${encodeURIComponent(body)}`;
    offerCopy(group.querySelector('.di-project-copy'), url);
  }

  const backToTop = document.querySelector('.di-back-top');
  new IntersectionObserver(([hero]) => { backToTop.hidden = hero.isIntersecting; }).observe(document.getElementById('profile'));
})();
