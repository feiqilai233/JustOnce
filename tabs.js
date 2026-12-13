(() => {
  const tabs = document.querySelectorAll('nav [data-view]');
  const writer = document.getElementById('writer');
  function switchView(view, roster = false) {
    for (const tab of tabs) {
      const active = tab.dataset.view === view;
      const panel = document.getElementById(tab.dataset.view);
      tab.classList.toggle('current', active);
      tab.setAttribute('aria-current', active ? 'page' : 'false');
      panel.hidden = !active;
      if (active && panel.dataset.path && !panel.src) {
        panel.onload = () => {
          const doc = panel.contentDocument;
          doc.querySelector('header').hidden = true;
          if (panel !== writer) {
            doc.getElementById('proof').onclick = event => {
              event.preventDefault();
              switchView('writer',true);
            };
          }
        };
        panel.src = panel.dataset.path + (roster ? '#roster' : '');
      } else if (active && roster && panel === writer) {
        writer.contentWindow.postMessage('useRoster',location.origin);
      }
    }
    document.querySelector('footer').hidden = view === 'writer' || view === 'teamView';
    document.title = '一遍就好 · ' + document.querySelector('nav .current').textContent;
    window.scrollTo(0,0);
  }
  for (const tab of tabs) tab.onclick = event => {
    event.preventDefault();
    switchView(tab.dataset.view);
  };
  const initial = location.hash.slice(1);
  if (initial === 'roster') switchView('writer',true);
  else if ([...tabs].some(tab => tab.dataset.view === initial)) switchView(initial);
})();
