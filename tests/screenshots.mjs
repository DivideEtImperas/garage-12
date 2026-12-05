import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

/**
 * Скриншоты для приёмки. Требует запущенного Chrome:
 * chrome --headless=new --remote-debugging-port=9222 --user-data-dir=/tmp/garage12
 * Сервер: python -m http.server 8765 --directory src
 */

const BASE = "http://127.0.0.1:8765/";
const OUT = fileURLToPath(new URL("./screenshots/", import.meta.url));
const CDP = "http://127.0.0.1:9222";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const targets = await fetch(`${CDP}/json/list`).then((response) => response.json());
const page = targets.find((target) => target.type === "page");
if (!page) throw new Error("No page target");

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve, { once: true });
  ws.addEventListener("error", reject, { once: true });
});

let messageId = 0;
const pending = new Map();
ws.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    message.error ? reject(new Error(JSON.stringify(message.error))) : resolve(message.result);
  }
});

const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++messageId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

const evaluate = async (expression, awaitPromise = false) => {
  const result = await send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise,
  });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result?.value;
};

const viewport = async (width, height) => {
  await send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
    screenWidth: width,
    screenHeight: height,
  });
  await sleep(200);
};

const navigate = async () => {
  await send("Page.navigate", { url: BASE });
  await sleep(1200);
};

const shot = async (name, params = {}) => {
  const result = await send("Page.captureScreenshot", {
    format: "png",
    fromSurface: true,
    ...params,
  });
  await writeFile(join(OUT, `${name}.png`), Buffer.from(result.data, "base64"));
};

const scrollTo = async (selector, offset = 90) => {
  await evaluate(`(() => {
    document.documentElement.style.scrollBehavior = "auto";
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return;
    const y = el.getBoundingClientRect().top + window.scrollY - ${offset};
    window.scrollTo(0, Math.max(0, y));
  })()`);
  await sleep(900);
};

const selectWorks = async (values) => {
  await evaluate(`(() => {
    for (const value of ${JSON.stringify(values)}) {
      const input = document.querySelector('input[value="' + value + '"]');
      if (input && !input.checked) {
        input.checked = true;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
  })()`);
  await sleep(650);
};

await send("Page.enable");
await send("Runtime.enable");

await viewport(1440, 1000);
await navigate();
await sleep(700);
await shot("desktop-hero");

await scrollTo("#calculator");
await evaluate(`(() => {
  const suv = document.querySelector('input[value="suv"]');
  suv.checked = true;
  suv.dispatchEvent(new Event("change", { bubbles: true }));
})()`);
await selectWorks(["brakes", "suspension", "alignment"]);
await shot("desktop-calculator");

await evaluate("document.querySelector('[data-book]').click()");
await sleep(1200);
await shot("desktop-booking");

await evaluate(`(() => {
  const form = document.querySelector("[data-form]");
  const set = (selector, value, eventName = "input") => {
    const input = form.querySelector(selector);
    input.value = value;
    input.dispatchEvent(new Event(eventName, { bubbles: true }));
  };
  set("#name", "Алексей");
  set("#phone", "+7 999 123-45-67");
  set("#service", "diagnostics", "change");
  form.querySelector("#consent").click();
  form.querySelector("button[type=submit]").click();
})()`);
await sleep(450);
await scrollTo("#contacts", 80);
await shot("desktop-form-success");

await scrollTo("#faq");
await evaluate("document.querySelector('.faq__item').open = true");
await sleep(350);
await shot("desktop-faq");

await navigate();
await evaluate(`document.querySelectorAll("[data-reveal]").forEach((el) => el.classList.add("is-visible"))`);
await sleep(900);
const metrics = await send("Page.getLayoutMetrics");
const content = metrics.cssContentSize;
await shot("desktop-full-page", {
  captureBeyondViewport: true,
  clip: { x: 0, y: 0, width: 1440, height: content.height, scale: 1 },
});

await viewport(820, 1180);
await navigate();
await scrollTo("#calculator", 80);
await shot("tablet-calculator");

await viewport(390, 844);
await navigate();
await evaluate("document.querySelector('[data-menu-toggle]').click()");
await sleep(600);
await shot("mobile-menu");
await evaluate("document.querySelector('[data-menu-toggle]').click()");
await sleep(300);
await selectWorks(["brakes", "suspension", "alignment"]);
await scrollTo(".estimate-panel", 80);
await shot("mobile-calculator-summary");

await viewport(320, 760);
await navigate();
await shot("mobile-320");

console.log(
  JSON.stringify(
    { screenshots: 10, fullPageHeight: content.height, directory: OUT },
    null,
    2
  )
);
ws.close();
