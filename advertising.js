// "What if" calculator for the DOOH scenario. Formulas and their tests live in advertising-model.js.
import { calculateAdvertising, defaults } from './advertising-model.js';

const i18n = window.PORTFOLIO_I18N;
const numericFields = Object.keys(defaults).filter((name) => name !== 'basis');

export function initAdvertisingCalculator() {
  const form = document.querySelector('#adForm');
  const error = document.querySelector('#adError');
  const verdict = document.querySelector('#adVerdict');
  const perSlot = document.querySelector('#adPerSlot');
  const output = (name) => document.querySelector(`#ad-result-${name}`);

  function clearResults() {
    for (const name of ['annual', 'operating', 'fiveYear', 'breakEven']) output(name).textContent = '—';
    perSlot.textContent = '';
    verdict.textContent = '';
  }

  function update() {
    const values = { basis: form.elements.basis.value };
    const invalid = numericFields.filter((name) => {
      const field = form.elements[name];
      values[name] = field.valueAsNumber;
      field.setAttribute('aria-invalid', String(!field.checkValidity()));
      return !field.checkValidity();
    });
    const perSlotBasis = values.basis === 'slot';
    document.querySelector('#adBasisNote').textContent = i18n.ad(perSlotBasis ? 'slotNote' : 'screenNote');
    document.querySelector('#adMultiplier').hidden = !perSlotBasis;
    error.hidden = !invalid.length;
    error.textContent = invalid.length ? i18n.ad('invalid') : '';
    if (invalid.length) {
      clearResults();
      return;
    }

    const result = calculateAdvertising(values);
    for (const name of ['annual', 'operating', 'fiveYear']) output(name).textContent = i18n.money(result[name]);
    output('breakEven').textContent = result.breakEven === null
      ? i18n.ad('impossible')
      : i18n.number(Math.ceil(result.breakEven), 0);
    perSlot.textContent = i18n.pair(i18n.ad('perSlot'), i18n.number(result.perSlot, 0));
    verdict.textContent = i18n.ad(result.operating >= 0 ? 'positive' : 'negative');
    verdict.dataset.viable = String(result.operating >= 0);
  }

  form.addEventListener('submit', (event) => event.preventDefault());
  form.addEventListener('input', update);
  // The browser restores the default values after this event.
  form.addEventListener('reset', () => setTimeout(update));
  update();
}
