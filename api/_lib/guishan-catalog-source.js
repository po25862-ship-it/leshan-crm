const catalogUrl = 'https://guishan-listing-catalog.po25862.chatgpt.site/api/catalog';
const maxBytes = 8_000_000;

async function fetchSnapshot({ siteToken, readSecret }, request = fetch) {
  const response = await request(catalogUrl, {
    redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(8_000),
    headers: {
      Accept: 'application/json',
      'OAI-Sites-Authorization': `Bearer ${siteToken}`,
      'X-Guishan-Read': readSecret,
    },
  });
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json') || !response.body) {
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
  return JSON.parse(Buffer.concat(chunks, size).toString('utf8'));
}

module.exports = { fetchSnapshot };
