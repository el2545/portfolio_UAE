// Loading helpers shared by the two map views.
export function withTimeout(promise, milliseconds, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out`)), milliseconds);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function insert(element, before) {
  return new Promise((resolve, reject) => {
    element.onload = () => resolve();
    element.onerror = () => {
      element.remove();
      reject(new Error(`Could not load ${element.href || element.src}`));
    };
    document.head.insertBefore(element, before);
  });
}

// Vendor styles go before styles.css, so the site's own rules keep priority.
export async function loadStylesheet(url) {
  if (document.querySelector(`link[href="${url}"]`)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = url;
  await insert(link, document.querySelector('link[href="styles.css"]'));
}

export async function loadScript(url) {
  const script = document.createElement('script');
  script.src = url;
  await insert(script, null);
}
