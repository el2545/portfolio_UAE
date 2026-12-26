// Carbon-price scenarios. The table in the page is the only data source: this shows the four
// scenarios reported in the paper and never runs or interpolates the model.
(() => {
  const i18n = window.PORTFOLIO_I18N;
  const explorer = document.getElementById('carbon-explorer');
  const table = document.getElementById('carbon-source');
  const rows = [...table.querySelectorAll('tbody tr')];
  const cells = [...explorer.querySelectorAll('.di-carbon-cells span')];
  const write = (id, text) => { document.getElementById(id).textContent = text; };

  function render() {
    const { value } = explorer.querySelector('input[name="carbon-price"]:checked');
    const selected = rows.find((row) => row.dataset.price === value);
    const changed = Number(selected.dataset.changed);
    write('carbon-count', `${i18n.number(changed, 0)} / ${i18n.number(cells.length, 0)}`);
    write('carbon-price-value', i18n.number(Number(value), 0));
    write('carbon-movement', i18n.number(Number(selected.dataset.movement), 2));
    cells.forEach((cell, index) => cell.classList.toggle('is-changed', index < changed));
    for (const row of rows) row.dataset.selected = String(row === selected);
  }

  explorer.addEventListener('change', render);
  render();
  // The open table is the version for visitors without JavaScript.
  table.closest('details').open = false;
  explorer.hidden = false;
})();
