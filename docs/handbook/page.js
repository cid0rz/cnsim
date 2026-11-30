(() => {
  const $ = (s) => document.querySelector(s);

  // contents: open on a narrow screen, and mark the section being read
  const toc = $('#toc');
  $('#menu').addEventListener('click', () => toc.classList.toggle('open'));
  toc.addEventListener('click', (e) => e.target.tagName === 'A' && toc.classList.remove('open'));
  const links = new Map([...toc.querySelectorAll('a.l2, a.l1')].map((a) => [a.getAttribute('href').slice(1), a]));
  const heads = [...links.keys()].map((id) => document.getElementById(id));
  let current;
  const mark = () => {
    const at = heads.filter((h) => h.getBoundingClientRect().top < 120).pop();
    const link = at && links.get(at.id);
    if (link === current) return;
    current?.classList.remove('on');
    link?.classList.add('on');
    link?.scrollIntoView({ block: 'nearest' });
    current = link;
  };
  addEventListener('scroll', () => requestAnimationFrame(mark), { passive: true });

  // light or dark, remembered where the browser allows it
  const root = document.documentElement;
  try {
    const kept = localStorage.getItem('cnsim-handbook-theme');
    if (kept) root.dataset.theme = kept;
  } catch {}
  $('#theme').addEventListener('click', () => {
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = dark ? 'light' : 'dark';
    try {
      localStorage.setItem('cnsim-handbook-theme', root.dataset.theme);
    } catch {}
  });

  // pictures enlarge on a click; a second click shows them at full size
  const light = $('#light'), big = light.querySelector('img');
  const close = () => ((light.hidden = true), big.classList.remove('full'));
  document.addEventListener('click', (e) => {
    if (e.target.matches('main img.zoom')) {
      big.src = e.target.src;
      big.alt = e.target.alt;
      light.hidden = false;
    } else if (e.target === big) big.classList.toggle('full');
    else if (e.target === light || e.target.closest('#light button')) close();
    const copy = e.target.closest('[data-copy]');
    if (copy) {
      const source = document.getElementById(copy.dataset.copy);
      const select = () => getSelection().selectAllChildren(source);
      if (navigator.clipboard) navigator.clipboard.writeText(source.textContent).then(() => (copy.textContent = 'Copied'), select);
      else select();
    }
  });
  addEventListener('keydown', (e) => e.key === 'Escape' && close());

  // line charts: values at the pointer
  for (const viz of document.querySelectorAll('.viz[data-chart]')) {
    const d = JSON.parse(viz.dataset.chart), svg = viz.querySelector('svg'), cross = svg.querySelector('.cross'), tip = viz.querySelector('.tip');
    const hide = () => ((tip.hidden = true), cross.setAttribute('visibility', 'hidden'));
    svg.addEventListener('pointermove', (e) => {
      const box = svg.getBoundingClientRect(), k = svg.viewBox.baseVal.width / box.width;
      const px = (e.clientX - box.left) * k;
      if (px < d.L || px > d.R) return hide();
      const t = ((px - d.L) / (d.R - d.L)) * d.end;
      let i = d.t.findIndex((v) => v >= t);
      if (i < 0) i = d.t.length - 1;
      const x = d.L + (d.t[i] / d.end) * (d.R - d.L);
      cross.setAttribute('d', `M${x} ${d.T} V${d.B}`);
      cross.setAttribute('visibility', 'visible');
      tip.innerHTML = `<b>tick ${d.t[i]} · ${(d.t[i] / 60).toFixed(0)} s</b><br>` + d.names.map((n, s) => `<i style="background:var(--c${s + 1})"></i>${n}: ${d.v[i][s]}`).join('<br>');
      tip.hidden = false;
      const at = x / k;
      tip.style.left = `${at + 14 + tip.offsetWidth > box.width ? at - tip.offsetWidth - 14 : at + 14}px`;
    });
    svg.addEventListener('pointerleave', hide);
  }
})();
