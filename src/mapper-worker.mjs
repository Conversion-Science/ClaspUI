import { analyze } from './mapper-analysis.mjs';

self.addEventListener('message', async ({ data }) => {
  try {
    self.postMessage({ success:true, analysis:await analyze(data) });
  } catch {
    self.postMessage({ success:false, error:'The local parser could not load. The captured source remains available.' });
  }
});

