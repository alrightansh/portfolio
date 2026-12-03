// Renders resume.html to the PDF beside it. Run: node resume/build.cjs
const path = require("path");
const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto("file://" + path.join(__dirname, "resume.html"));
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({ path: path.join(__dirname, "Anshuman-Choudhary-Resume.pdf"), preferCSSPageSize: true, printBackground: true });
  await browser.close();
})();
