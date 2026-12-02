// one-off: node scripts/render_icons.js  (renders icon.svg to PNGs with Playwright)
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const svg = fs.readFileSync(__dirname + '/../icon.svg', 'utf8');
  const b = await chromium.launch();
  for (const s of [180, 512]) {
    const p = await b.newPage({ viewport: { width: s, height: s } });
    await p.setContent(`<style>html,body{margin:0}</style><div style="width:${s}px;height:${s}px">${svg.replace('<svg ', `<svg width="${s}" height="${s}" `)}</div>`);
    await p.screenshot({ path: __dirname + `/../icon-${s}.png`, omitBackground: true });
  }
  await b.close();
})();
