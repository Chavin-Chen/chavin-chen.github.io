const cache = new Map();

export async function data(path, options = {}) {
  const url = new URL(path, location.href);
  if (!cache.has(url.href)) {
    const task = read(url, options);
    cache.set(url.href, task);
    task.catch(() => cache.delete(url.href));
    if (cache.size > 48) cache.delete(cache.keys().next().value);
  }
  return cache.get(url.href);
}

async function read(url, { legacyPack, revalidate, optional }) {
  if (legacyPack && typeof DecompressionStream === "function") {
    const packed = await fetch(url.href.replace(/\.json$/, ".pack"));
    if (packed.ok && packed.body) {
      return new Response(
        packed.body.pipeThrough(new DecompressionStream("gzip")),
      ).json();
    }
  }
  const response = await fetch(url, revalidate ? { cache: "no-cache" } : undefined);
  if (optional && response.status === 404) return null;
  if (!response.ok) throw Error("数据载入失败");
  return response.json();
}

export function normalizeSearch(text) {
  return text.normalize("NFKC").toLowerCase().replace(/\s/g, "");
}

export function searchBucket(text) {
  let hash = 0;
  for (const char of text) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
  return hash % 128;
}
