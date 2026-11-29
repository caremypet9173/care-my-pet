// Start the app on port 3119 with NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:42741
// and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=local-test-key, then run node tests/mobile-discharge.mjs.
// The fixture serves only loopback requests. Both the document and extracted entries are synthetic.
import { createServer } from "node:http";
import { once } from "node:events";
import assert from "node:assert/strict";
import { chromium, devices, expect } from "@playwright/test";
import { PDFDocument } from "pdf-lib";

const app = "http://127.0.0.1:3119";
const dbPort = 42741;
const user = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", email: "mobile@example.invalid", role: "authenticated" };
const household = { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", nazwa: "Test", owner_id: user.id,
  is_owner: true, can_manage: true, has_recovery_key: true, recovery_key_set_at: "2026-01-01" };
const pet = { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", imie: "Pixel", gatunek: "cat",
  plec: "unknown", gospodarstwo_id: household.id, tagi: [], created_at: "2026-01-01" };
let saved, uploadedPages;
const server = createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", app);
  res.setHeader("Access-Control-Allow-Headers", req.headers["access-control-request-headers"] || "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  if (req.method === "OPTIONS") { res.writeHead(204).end(); return; }
  const url = new URL(req.url, app);
  const path = url.pathname;
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const bytes = Buffer.concat(chunks);
  const json = () => JSON.parse(bytes.toString());
  let out = [];
  if (path.endsWith("/auth/v1/user")) out = user;
  if (path.endsWith("/gospodarstwo")) out = [household];
  if (path.endsWith("/zwierze")) out = [pet];
  if (path.endsWith("/get_household_dashboard_bundle")) out = { household, pets: [pet] };
  if (path.includes("/storage/v1/object/") && req.method === "POST") {
    const begin = bytes.indexOf("%PDF-");
    const end = bytes.lastIndexOf("%%EOF");
    if (begin >= 0) uploadedPages = (await PDFDocument.load(bytes.subarray(begin, end + 5))).getPageCount();
    out = { Key: "test" };
  }
  if (path.endsWith("/medical-reports")) {
    const action = json().action;
    out = action === "extract_discharge" ? { discharge: { patient_name: "Pixel", clinic_name: "Test", summary: "Opis. ".repeat(80),
      boundary_alert: {has_cut_off_at_end: true, cut_off_description: "Test"},
      lab_reports: Array.from({length:12}, (_,i) => ({title: "Badanie " + (i+1), date: "2026-11-01", parameters: []})) }}
      : {extraction: true};
  }
  if (path.endsWith("/import_clinical_discharge_batch")) { saved = json(); out = { reports_count: saved.p_data.lab_reports.length }; }
  res.setHeader("content-type","application/json");
  res.end(JSON.stringify(out));
});
server.listen(dbPort,"127.0.0.1");
await once(server,"listening");
const browser = await chromium.launch();
const enc = value => Buffer.from(JSON.stringify(value)).toString("base64url");
const exp = Math.floor(Date.now()/1000)+3600;
const session = { access_token: [enc({alg:"HS256",typ:"JWT"}),enc({...user,sub:user.id,exp}),"YWJj"].join("."), refresh_token:"test",token_type:"bearer",expires_at:exp,user };
try {
  for (const count of [12,16,20,21]) {
    saved = null;
    uploadedPages = null;
    const context = await browser.newContext({...devices["Pixel 7"], viewport:{width: count===12?320:390,height:760}});
    await context.addCookies([{name:"sb-127-auth-token",value:"base64-"+enc(session),url:app}]);
    await context.route("**/*", route => {
      const url = new URL(route.request().url());
      return url.hostname === "127.0.0.1" || url.protocol === "blob:" ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    try {
      page.on("pageerror", e=>console.log("Browser error:",e.message));
      await page.goto(app+"/pl/app");
      const cookies = page.getByRole("button",{name:"Rozumiem",exact:true});
      await cookies.click();
      await page.getByRole("link",{name:"Dodaj dokument — Pixel"}).click();
      const wrongPath = count === 12;
      await page.getByRole("link",{name: wrongPath ? /^Wynik badania/ : /^Wypis z lecznicy/}).click();
      const pdf = await PDFDocument.create();
      for(let i=1;i<=count;i++) pdf.addPage().drawText("Test "+i);
      await page.locator('input[type="file"]').first().setInputFiles({name:"Pixel.pdf",mimeType:"application/pdf",buffer:Buffer.from(await pdf.save())});
      if(wrongPath) await page.getByRole("button",{name:"Otwórz w importerze wypisów"}).click();
      const read = page.getByRole("button",{name:"Odczytaj "+Math.min(count,20)+" stron",exact:true});
      await expect(read).toBeInViewport({ratio:1});
      if(count===21) await expect(page.getByText("Do kolejnej tury: strona 21.")).toBeInViewport();
      else await expect(page.getByRole("heading",{name:"Wybrano cały wypis · "+count+" z "+count+" stron"})).toBeInViewport();
      await page.getByRole("button",{name:"Zmień wybór stron"}).click();
      await page.getByRole("button",{name:"Następna",exact:true}).click();
      await expect(page.getByRole("img",{name:"Strona 2",exact:true})).toBeVisible();
      const include = page.getByRole("checkbox",{name:"Uwzględnij tę stronę"});
      await include.uncheck();
      await page.getByRole("button",{name:"Podsumowanie",exact:true}).click();
      await expect(page.getByRole("button",{name:"Odczytaj "+(Math.min(count,20)-1)+" stron",exact:true})).toBeInViewport();
      await page.getByRole("button",{name:"Podgląd",exact:true}).click();
      await include.check();
      await read.click();
      await expect(page.getByRole("heading",{name:"Sprawdź odczytane wpisy"})).toBeVisible();
      assert.equal(uploadedPages,Math.min(count,20));
      assert.equal(saved,null);
      const save = page.getByRole("button",{name:"Zapisz wybrane wpisy (12)"});
      await expect(save).toBeInViewport({ratio:1});
      await page.getByText("Pokaż opis",{exact:true}).click();
      const last = page.locator(".discharge-review-step input[type=checkbox]").last();
      await last.scrollIntoViewIfNeeded();
      assert.ok(await page.locator(".discharge-review-step").evaluate(el=>el.scrollTop>0 && el.scrollWidth<=el.clientWidth+1));
      await last.uncheck();
      await page.getByRole("button",{name:"Zapisz wybrane wpisy (11)"}).click();
      await expect(page.getByText("Wypis został pomyślnie zaimportowany!")).toBeVisible();
      assert.equal(saved.p_data.lab_reports.length,11);
      assert.equal(saved.p_data.lab_reports.some(x=>x.title==="Badanie 12"),false);
      if(count===21) {
        await page.getByRole("button",{name:"Zaimportuj pozostałe strony"}).click();
        await expect(page.getByRole("button",{name:"Odczytaj 1 stronę"})).toBeInViewport();
      }
      console.log(count+" pages: PASS");
    } catch(e) {
      console.log(page.url(), (await page.locator("body").innerText()).slice(-2000));
      throw e;
    } finally { await context.close(); }
  }
} finally { await browser.close(); server.close(); }

