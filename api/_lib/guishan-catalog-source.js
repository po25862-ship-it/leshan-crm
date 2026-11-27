const { parse } = require('parse5');

const catalogUrl = 'https://guishan-listing-catalog.po25862.chatgpt.site/';
const maxBytes = 8_000_000;

function embeddedSnapshot(html) {
  const nodes = [parse(html, { scriptingEnabled: false })];
  while (nodes.length) {
    const node = nodes.pop();
    if (node.tagName === 'script' && node.attrs.some(({ name, value }) => name === 'id' && value === 'catalog-data')) {
      const content = node.childNodes.map(({ value }) => value).join('');
      return JSON.parse(content);
    }
    if (node.childNodes) nodes.push(...node.childNodes);
  }
  throw new Error('catalog_snapshot_not_found');
}

async function fetchSnapshot(token, request = fetch) {
  const response = await request(catalogUrl, {
    redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(8_000),
    headers: { Accept: 'text/html', 'OAI-Sites-Authorization': `Bearer ${token}` },
  });
  if (!response.ok || !response.headers.get('content-type')?.includes('text/html') || !response.body) {
    throw new Error(`catalog_source_http_${response.status}`);
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxBytes) {
        await reader.cancel();
        throw new Error('catalog_source_too_large');
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return embeddedSnapshot(Buffer.concat(chunks, size).toString('utf8'));
}

module.exports = { fetchSnapshot, embeddedSnapshot };
