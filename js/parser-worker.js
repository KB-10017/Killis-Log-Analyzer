// These finalization hooks run on the main thread, where the analyzer defines them.
self.bfAlias = () => {};
self.pxAlias = () => {};
self.modesOf = () => [];

importScripts("./parser.js");
const finalize = self.fin;
self.fin = (parsed) => finalize(parsed, { worker: true });

self.onmessage = async ({ data }) => {
  const { id, file } = data;
  try {
    self.postMessage({ id, parsed: await parseAny(file) });
  } catch (error) {
    self.postMessage({
      id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
