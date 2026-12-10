const search = document.querySelector('#reference-search');
const category = document.querySelector('#reference-category');
const clear = document.querySelector('#clear-references');
const count = document.querySelector('#reference-count');
const empty = document.querySelector('#reference-empty');
const groups = [...document.querySelectorAll('.reference-group')];
const normalize = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const references = [...document.querySelectorAll('.reference')].map(element => ({
  element,
  text: normalize(`${element.textContent} ${element.dataset.tags || ''}`),
  category: element.dataset.category,
}));

function filterReferences() {
  const terms = normalize(search.value).trim().split(/\s+/).filter(Boolean);
  let visible = 0;
  for (const reference of references) {
    const matches = (category.value === 'all' || reference.category === category.value)
      && terms.every(term => reference.text.includes(term));
    reference.element.hidden = !matches;
    if (matches) visible++;
  }
  for (const group of groups) {
    group.hidden = ![...group.querySelectorAll('.reference')].some(reference => !reference.hidden);
  }
  count.textContent = `${visible} of ${references.length} references`;
  empty.hidden = visible !== 0;
  clear.disabled = !search.value && category.value === 'all';
}

function clearFilters() {
  search.value = '';
  category.value = 'all';
  filterReferences();
}

function revealLinkedReference() {
  let id;
  try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
  const target = document.getElementById(id);
  if (!target || (!target.classList.contains('reference') && !target.classList.contains('reference-group'))) return;
  if (target.hidden || target.closest('[hidden]')) clearFilters();
  target.scrollIntoView({ block: 'start' });
}

search.addEventListener('input', filterReferences);
category.addEventListener('change', filterReferences);
clear.addEventListener('click', () => { clearFilters(); search.focus(); });
window.addEventListener('hashchange', revealLinkedReference);
// Clicking a link to the current hash does not emit hashchange.
document.querySelectorAll('a[href^="#"]').forEach(link => link.addEventListener('click', () => {
  if (link.hash === location.hash) revealLinkedReference();
}));
filterReferences();
document.querySelector('#reference-tools').hidden = false;
if (location.hash) revealLinkedReference();
