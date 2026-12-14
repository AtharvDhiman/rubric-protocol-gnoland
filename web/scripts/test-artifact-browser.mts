import assert from "node:assert/strict";
import { chromium } from "playwright";
import { strToU8, zipSync } from "fflate";

const origin = process.env.ARTIFACT_BROWSER_URL || "http://127.0.0.1:3125";

function fixturePdf() {
  const content = "BT /F1 12 Tf 40 120 Td (Rubric Evidence Sample) Tj ET\n";
  const entries = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 240 240] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${content.length} >>\nstream\n${content}endstream`,
  ];
  let source = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (const [i, entry] of entries.entries()) {
    offsets.push(source.length);
    source += `${i + 1} 0 obj\n${entry}\nendobj\n`;
  }
  const xref = source.length;
  return Buffer.from(source + "xref\n0 6\n0000000000 65535 f \n" +
    offsets.map(value => String(value).padStart(10, "0") + " 00000 n \n").join("") +
    `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}

function fixtureWorkbook() {
  const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  return Buffer.from(zipSync({
    "xl/workbook.xml": strToU8(`<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="Scores" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`),
    "xl/worksheets/sheet1.xml": strToU8(`<worksheet xmlns="${ns}"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Score</t></is></c></row><row r="2"><c r="A2"><f>40+2</f><v>42</v></c></row></sheetData></worksheet>`),
  }));
}

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL || "chrome" });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 850 } });
  const uploads: string[] = [];
  page.on("request", request => { if (request.method() !== "GET") uploads.push(request.url()); });
  await page.goto(origin + "/evidence");
  const file = page.getByLabel("Evidence file");
  await file.setInputFiles({ name: "sample.pdf", mimeType: "application/pdf", buffer: fixturePdf() });
  await page.getByLabel("Search PDF text", { exact: false }).fill("Evidence Sample");
  await page.getByRole("button", { name: "Inspect locally" }).click();
  await page.getByText("Found in the checked text layer", { exact: true }).waitFor({ timeout: 18000 });
  await file.setInputFiles({
    name: "scores.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: fixtureWorkbook(),
  });
  await page.getByLabel("Search PDF text", { exact: false }).fill("A2");
  await page.getByRole("button", { name: "Inspect locally" }).click();
  await page.getByText("42", { exact: true }).waitFor();
  await page.getByText("1 stored formulas", { exact: false }).waitFor();
  assert.deepEqual(uploads, []);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download manifest JSON" }).click();
  assert.match((await downloadPromise).suggestedFilename(), /^rubric-evidence-[0-9a-f]{12}\.json$/);
  console.log("PASS local PDF text layer and workbook cell checks, export and mobile layout without upload");
} finally {
  await browser.close();
}
