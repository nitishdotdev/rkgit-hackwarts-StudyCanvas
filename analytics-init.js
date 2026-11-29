// Vercel Web Analytics queue stub. Loaded before /_vercel/insights/script.js on public pages only.
window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };

window.va('beforeSend', (event) => {
  const url = new URL(event.url, window.location.origin);
  if (event.type !== 'pageview' || !['/', '/privacy.html'].includes(url.pathname)) return null;
  url.search = '';
  url.hash = '';
  return { ...event, url: url.href };
});
