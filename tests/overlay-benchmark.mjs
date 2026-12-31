import { recognition } from "./preferences.mjs";
// Local diagnostic only. Stub vision to isolate the cost of UI updates using generated points.
import { chromium } from "@playwright/test";
// First port is the candidate, second is the baseline. ABBA order limits drift.
const ports = process.argv.slice(2).map(Number);
if (
  ports.length !== 2 ||
  ports.some((n) => !Number.isInteger(n) || n < 1 || n > 65535)
)
  throw Error("Pass two localhost ports, candidate followed by baseline");
const [candidate, baseline] = ports;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  const snapshot = async () =>
    Object.fromEntries(
      (await cdp.send("Performance.getMetrics")).metrics.map(
        ({ name, value }) => [name, value],
      ),
    );
  await page.route("**/vision/worker.js", (r) =>
    r.fulfill({
      contentType: "text/javascript",
      body: `
 let n=0;
 postMessage({type:'ready',gestures:false});
 onmessage=({data})=>{
   data.frame.close();
   n++;
   const hands=[0,1].map(i=>({
     points:Array.from({length:21},(_,j)=>({x:.12+.44*i+.05*(j%5)+.035*Math.sin(n*.15),y:.15+.13*Math.floor(j/5),z:0})),
     side:i?'Right':'Left',confidence:1,
   }));
   postMessage({type:'result',hands,poses:[],epoch:data.epoch});
 };
 `,
    }),
  );
  await page.addInitScript(() => {
    window.n = 0;
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args);
        this.addEventListener("message", ({ data }) => {
          if (data.type === "result") window.n++;
        });
      }
    };
  });
  for (const port of [candidate, baseline, baseline, candidate]) {
    await page.goto("http://127.0.0.1:" + port + "/");
    if (await page.locator(".settings-open").count())
      await recognition(page, { personal: true });
    else await page.locator(".uz-mode").last().click();
    await page.locator(".intro button").click();
    await page.waitForFunction(() => window.n >= 14, undefined, {
      timeout: 45000,
    });
    // Exclude startup and end the sample before stopping the camera.
    const m0 = await snapshot();
    const [n, seconds] = await page.evaluate(async () => {
      let n = window.n,
        start = performance.now();
      await new Promise((resolve) => setTimeout(resolve, 5500));
      return [window.n - n, (performance.now() - start) / 1000];
    });
    const m1 = await snapshot();
    const metrics = {};
    for (const k of [
      "ScriptDuration",
      "TaskDuration",
      "LayoutDuration",
      "RecalcStyleDuration",
    ])
      metrics[k] = +(((m1[k] - m0[k]) * 1000) / n).toFixed(2);
    console.log(
      JSON.stringify({
        port,
        n,
        seconds,
        layouts: m1.LayoutCount - m0.LayoutCount,
        ...metrics,
      }),
    );
    await page.locator(".live-controls .secondary").click();
  }
} finally {
  await browser.close();
}
