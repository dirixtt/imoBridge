import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
const start = (page) => page.locator(".dictate");
const draft = (page) => page.locator(".transcript textarea");
test("real WASM and AudioWorklet with a locally synthesized English test fixture", async ({
  page,
}) => {
  test.setTimeout(150000);
  test.skip(
    process.env.SPEECH_FIXTURE !== "1",
    "Requires ffmpeg with libflite",
  );
  const pcm = execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "flite=text='one two three four five':voice=slt",
    "-ar",
    "16000",
    "-ac",
    "1",
    "-f",
    "f32le",
    "pipe:1",
  ]);
  const posts = [];
  page.on("request", (r) => {
    if (r.method() === "POST") posts.push(r.url());
  });
  await page.goto("/");
  await page.evaluate(
    (samples) => {
      navigator.mediaDevices.getUserMedia = async (opts) => {
        window.options = opts;
        const ctx = (window.synthetic = new AudioContext({
          sampleRate: 16000,
        }));
        await ctx.resume();
        const output = ctx.createMediaStreamDestination();
        const a = ctx.createBufferSource();
        a.buffer = ctx.createBuffer(1, samples.length, 16000);
        a.buffer.copyToChannel(new Float32Array(samples), 0);
        a.connect(output);
        window.playFixture = () => a.start(ctx.currentTime + 0.25);
        window.track = output.stream.getAudioTracks()[0];
        return output.stream;
      };
    },
    Array.from(new Float32Array(Uint8Array.from(pcm).buffer)),
  );
  const editor = page.locator(".entry > textarea");
  await editor.fill("Test");
  await page.locator(".mic-language select").selectOption("en");
  await start(page).click();
  await expect(page.locator(".mic-stop")).toBeVisible({ timeout: 95000 });
  expect(await page.evaluate(() => window.options.video)).toBe(false);
  await expect(page.locator(".device-row button")).toBeDisabled();
  await page.evaluate(() => window.playFixture());
  await expect(page.locator(".transcript")).toContainText("five", {
    timeout: 20000,
  });
  await page.locator(".mic-stop").click();
  await expect(draft(page)).toHaveValue("one two three four five", {
    timeout: 18000,
  });
  expect(await page.evaluate(() => window.track.readyState)).toBe("ended");
  await expect(editor).toHaveValue("Test");
  await draft(page).fill("one two");
  await page.locator(".transcript button").click();
  await expect(editor).toHaveValue("Test one two");
  await page.getByRole("button", { name: "Bekor qilish", exact: true }).click();
  await expect(editor).toHaveValue("Test");
  expect(posts.filter((url) => url.includes("/api/speech"))).toHaveLength(0);
  await page.evaluate(() => window.synthetic.close());
});

test("synthetic permission failure, mute and late microphone permission", async ({
  page,
}) => {
  // Replace only the worker's readiness for deterministic permission races.
  await page.route("**/dictation/worker.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: 'onmessage=({data})=>{if(data.action==="load")postMessage({event:"load",result:true})}',
    }),
  );
  await page.goto("/");
  await page.evaluate(() => {
    window.requests = 0;
    navigator.mediaDevices.getUserMedia = async () => {
      window.requests++;
      if (window.requests === 1)
        throw new DOMException("Denied", "NotAllowedError");
      return new Promise((resolve) => {
        window.grant = () => {
          const destination = new AudioContext().createMediaStreamDestination();
          window.track = destination.stream.getAudioTracks()[0];
          resolve(destination.stream);
        };
      });
    };
  });
  await start(page).click();
  await expect(page.locator(".mic-status")).toContainText("ruxsatini");
  await page.locator(".entry > textarea").fill("Salom");
  await page.locator(".mic-status .icon").click();
  await start(page).click();
  await page.waitForFunction(() => window.grant !== undefined);
  await page.locator(".mute").click();
  await page.evaluate(() => window.grant());
  await expect
    .poll(() => page.evaluate(() => window.track.readyState))
    .toBe("ended");
  await expect(start(page)).toBeDisabled();
  await expect(page.locator(".entry > textarea")).toHaveValue("Salom");
});
