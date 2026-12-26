// Page entry: navigation, footer year, calculator, and the map explorer once the visitor comes near it.
import { initAdvertisingCalculator } from './advertising.js';

const i18n = window.PORTFOLIO_I18N;

function initMenu() {
  const nav = document.querySelector('.di-nav');
  const button = nav.querySelector('.di-menu-button');
  const menu = nav.querySelector('.di-nav__links');
  const isOpen = () => menu.classList.contains('is-open');
  const setOpen = (open) => {
    menu.classList.toggle('is-open', open);
    button.setAttribute('aria-expanded', String(open));
    button.textContent = i18n.t(open ? 'Close' : 'Menu');
  };
  button.addEventListener('click', () => {
    setOpen(!isOpen());
    if (isOpen()) menu.querySelector('a').focus();
  });
  nav.addEventListener('click', (event) => { if (event.target.closest('a')) setOpen(false); });
  nav.addEventListener('focusout', ({ relatedTarget }) => {
    if (relatedTarget && !nav.contains(relatedTarget)) setOpen(false);
  });
  document.addEventListener('click', (event) => { if (!nav.contains(event.target)) setOpen(false); });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !isOpen()) return;
    setOpen(false);
    button.focus();
  });
}

// Marks the menu link of the section that crosses the upper third of the window.
function trackCurrentSection() {
  const links = new Map([...document.querySelectorAll('.di-nav__links a')].map((link) => [link.hash.slice(1), link]));
  const observer = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) links.get(target.id).setAttribute('aria-current', 'true');
      else links.get(target.id).removeAttribute('aria-current');
    }
  }, { rootMargin: '-33% 0px -66% 0px' });
  for (const id of links.keys()) observer.observe(document.getElementById(id));
}

async function loadExplorer() {
  try {
    const { startExplorer } = await import('./map-explorer.js');
    startExplorer();
  } catch (error) {
    console.error('Mobility explorer:', error);
    document.getElementById('mapStatus').textContent = i18n.message('mapUnavailableStatus');
    document.getElementById('replayState').textContent = i18n.ad('loadFailure');
    const retry = document.getElementById('mapRetry');
    retry.hidden = false;
    retry.addEventListener('click', () => location.reload());
  }
}

function loadExplorerWhenNear() {
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    loadExplorer();
  }, { rootMargin: '800px' });
  observer.observe(document.getElementById('mobility'));
}

initMenu();
trackCurrentSection();
initAdvertisingCalculator();
loadExplorerWhenNear();
document.getElementById('di-year').textContent = String(new Date().getFullYear());
