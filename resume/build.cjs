// Renders an HTML file to a PDF. Run: node resume/build.cjs [input.html output.pdf]
// With no arguments it builds resume.html into Anshuman-Choudhary-Resume.pdf.
const path = require("path");
const { chromium } = require("playwright");

const input = path.resolve(process.argv[2] || path.join(__dirname, "resume.html"));
const output = path.resolve(process.argv[3] || path.join(__dirname, "Anshuman-Choudhary-Resume.pdf"));

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto("file://" + input);
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({ path: output, preferCSSPageSize: true, printBackground: true });
  await browser.close();
})();
