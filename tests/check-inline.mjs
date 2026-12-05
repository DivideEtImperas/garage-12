import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const BASE = "http://127.0.0.1:8765/";
const REPORT_PATH = fileURLToPath(new URL("check-report-inline.json", import.meta.url));
const sourceDir = new URL('../src/', import.meta.url);
let html = await readFile(new URL('index.html', sourceDir),'utf8');
const css = await readFile(new URL('styles.css',sourceDir),'utf8');
const js = await readFile(new URL('app.js',sourceDir),'utf8');
html = html.replace(/<link[^>]*href="styles.css"[^>]*>/,`<style>${css}</style>`).replace(/<script[^>]*src="app.js"[^>]*><\/script>/,()=>`<script>${js}</script>`);
for (const name of ['hero-car.svg','brake-disc.webp','brake-caliper.webp','favicon.svg']) {
 const asset = await readFile(new URL('assets/'+name,sourceDir));
 html = html.replaceAll('assets/'+name,`data:${name.endsWith('.svg')?'image/svg+xml':'image/webp'};base64,${asset.toString('base64')}`);
}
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
const errors = [];

ws.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(JSON.stringify(message.error)));
    else resolve(message.result);
    return;
  }
  if (message.method === "Runtime.exceptionThrown") {
    errors.push(
      message.params.exceptionDetails?.exception?.description ||
        message.params.exceptionDetails?.text ||
        "Unknown exception"
    );
  }
  if (message.method === "Log.entryAdded" && message.params.entry.level === "error") {
    errors.push(message.params.entry.text);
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
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text);
  }
  return result.result?.value;
};

const setViewport = async (width, height) => {
  await send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
    screenWidth: width,
    screenHeight: height,
  });
  await sleep(150);
};

const navigate = async (width = 1440, height = 1000) => {
  await setViewport(width, height);
  await send("Page.navigate", { url: "about:blank" });
  const tree = await send("Page.getFrameTree");
  await send("Page.setDocumentContent", {frameId:tree.frameTree.frame.id,html});
  await sleep(1000);
};

const check = (name, condition, details = "") => ({
  name,
  pass: Boolean(condition),
  details,
});

const has = (value, part) =>
  String(value).replace(/[\u00a0\u202f]/g, " ").includes(part);

await send("Page.enable");
await send("Runtime.enable");
await send("Log.enable");
await navigate(1440, 1000);

const results = [];
results.push(
  check("Один H1", (await evaluate("document.querySelectorAll('h1').length")) === 1),
  check("Язык ru", (await evaluate("document.documentElement.lang")) === "ru")
);

const pageAudit = await evaluate(`(() => {
  const ids = [...document.querySelectorAll("[id]")].map((el) => el.id);
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
  const anchors = [...document.querySelectorAll('a[href^="#"]')].map((a) => a.getAttribute("href"));
  const brokenAnchors = anchors.filter((href) => href !== "#" && !document.querySelector(href));
  const resources = performance.getEntriesByType("resource").map((entry) => entry.name);
  const externalResources = resources.filter((url) => !url.startsWith(location.origin) && !url.startsWith("data:"));
  const unlabeledInputs = [...document.querySelectorAll("input, select, textarea")].filter(
    (el) => !el.getAttribute("aria-label") && !el.labels?.length
  ).length;
  const unnamedButtons = [...document.querySelectorAll("button")].filter(
    (button) => !(button.textContent.trim() || button.getAttribute("aria-label"))
  ).length;
  return {
    duplicates,
    anchors: anchors.length,
    brokenAnchors,
    resources,
    externalResources,
    unlabeledInputs,
    unnamedButtons,
    sections: [...document.querySelectorAll("main > section")].map((section) => section.id),
    h1: document.querySelector("h1")?.textContent.replace(/\\s+/g, " ").trim(),
    jsonLd: document.querySelectorAll('script[type="application/ld+json"]').length
  };
})()`);

results.push(
  check("Нет дублирующихся id", pageAudit.duplicates.length === 0, pageAudit.duplicates.join(", ")),
  check("Все внутренние ссылки ведут к существующим id", pageAudit.brokenAnchors.length === 0, pageAudit.brokenAnchors.join(", ")),
  check("Нет внешних ресурсов", pageAudit.externalResources.length === 0, pageAudit.externalResources.join(", ")),
  check("Все поля имеют подписи", pageAudit.unlabeledInputs === 0, String(pageAudit.unlabeledInputs)),
  check("Все кнопки имеют имя", pageAudit.unnamedButtons === 0, String(pageAudit.unnamedButtons)),
  check("Секции на месте", ["top", "services", "approach", "calculator", "process", "faq", "contacts"].every((id) => pageAudit.sections.includes(id)), pageAudit.sections.join(", "))
);

const defaultCalc = await evaluate(`(() => ({
  total: document.querySelector('[data-total]').textContent.trim(),
  range: document.querySelector('[data-range]').textContent.trim(),
  count: document.querySelector('[data-work-count]').textContent.trim(),
  hours: document.querySelector('[data-hours]').textContent.trim(),
  disabled: document.querySelector('[data-book]').disabled
}))()`);
results.push(
  check("Смета по умолчанию: 1 500 ₽", has(defaultCalc.total, "1 500"), JSON.stringify(defaultCalc)),
  check("Смета по умолчанию: 1 работа", defaultCalc.count === "1", JSON.stringify(defaultCalc)),
  check("Смета по умолчанию: 1 час", defaultCalc.hours === "1", JSON.stringify(defaultCalc)),
  check("Кнопка записи активна", defaultCalc.disabled === false)
);

const twoWorks = await evaluate(`(async () => {
  document.documentElement.style.scrollBehavior = 'auto';
  const brakes = document.querySelector('input[value="brakes"]');
  brakes.checked = true;
  brakes.dispatchEvent(new Event('change', { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 650));
  return {
    total: document.querySelector('[data-total]').textContent.trim(),
    subtotal: document.querySelector('[data-subtotal]').textContent.trim(),
    discount: document.querySelector('[data-discount]').textContent.trim(),
    percent: document.querySelector('[data-discount-percent]').textContent.trim(),
    hours: document.querySelector('[data-hours]').textContent.trim(),
    count: document.querySelector('[data-work-count]').textContent.trim(),
    word: document.querySelector('[data-work-count-word]').textContent.trim()
  };
})()`, true);
results.push(
  check("2 работы: подитог 4 900 ₽", has(twoWorks.subtotal, "4 900"), JSON.stringify(twoWorks)),
  check("2 работы: скидка 5%", twoWorks.percent === "5%" && has(twoWorks.discount, "245"), JSON.stringify(twoWorks)),
  check("2 работы: итог 4 700 ₽", has(twoWorks.total, "4 700"), JSON.stringify(twoWorks)),
  check("2 работы: 3 часа", twoWorks.hours === "3", JSON.stringify(twoWorks)),
  check("Склонение: 2 работы", twoWorks.word === "работы", twoWorks.word)
);

const fourWorks = await evaluate(`(async () => {
  const suv = document.querySelector('input[value="suv"]');
  suv.checked = true;
  suv.dispatchEvent(new Event('change', { bubbles: true }));
  for (const value of ['suspension', 'alignment']) {
    const input = document.querySelector('input[value="' + value + '"]');
    input.checked = true;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  await new Promise((resolve) => setTimeout(resolve, 650));
  return {
    total: document.querySelector('[data-total]').textContent.trim(),
    subtotal: document.querySelector('[data-subtotal]').textContent.trim(),
    discount: document.querySelector('[data-discount]').textContent.trim(),
    percent: document.querySelector('[data-discount-percent]').textContent.trim(),
    hours: document.querySelector('[data-hours]').textContent.trim(),
    range: document.querySelector('[data-range]').textContent.trim(),
    rows: document.querySelectorAll('.estimate-panel__item').length
  };
})()`, true);
results.push(
  check("4 работы SUV: итог 14 200 ₽", has(fourWorks.total, "14 200"), JSON.stringify(fourWorks)),
  check("4 работы SUV: подитог 15 795 ₽", has(fourWorks.subtotal, "15 795"), JSON.stringify(fourWorks)),
  check("4 работы SUV: скидка 10%", fourWorks.percent === "10%" && has(fourWorks.discount, "1 579,5"), JSON.stringify(fourWorks)),
  check("4 работы SUV: 7 часов", fourWorks.hours === "7", JSON.stringify(fourWorks)),
  check("4 работы SUV: 4 строки сметы", fourWorks.rows === 4, String(fourWorks.rows)),
  check("Диапазон обновлён", has(fourWorks.range, "14 200") && has(fourWorks.range, "16 300"), fourWorks.range)
);

const noWorks = await evaluate(`(async () => {
  document.querySelectorAll('input[name="work"]').forEach((input) => { input.checked = false; });
  document.querySelector('input[name="work"]').dispatchEvent(new Event('change', { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 650));
  return {
    total: document.querySelector('[data-total]').textContent.trim(),
    range: document.querySelector('[data-range]').textContent.trim(),
    disabled: document.querySelector('[data-book]').disabled,
    empty: document.querySelectorAll('.estimate-panel__item--empty').length
  };
})()`, true);
results.push(
  check("Без работ итог —", noWorks.total === "—", noWorks.total),
  check("Без работ кнопка заблокирована", noWorks.disabled === true),
  check("Без работ пустое состояние", noWorks.empty === 1)
);

await evaluate(`(() => {
  const brakes = document.querySelector('input[value="brakes"]');
  brakes.checked = true;
  brakes.dispatchEvent(new Event('change', { bubbles: true }));
  document.querySelector('[data-book]').click();
})()`);
await sleep(1100);
const booking = await evaluate(`(() => ({
  service: document.querySelector('#service').value,
  summaryVisible: !document.querySelector('[data-booking-summary]').hidden,
  summary: document.querySelector('[data-booking-summary-text]').textContent.trim(),
  focused: document.activeElement?.id
}))()`);
results.push(
  check("Смета переносится в форму", booking.summaryVisible && booking.service === "estimate", JSON.stringify(booking)),
  check("Фокус переходит в форму", booking.focused === "name", booking.focused)
);

await navigate(1440, 1000);
const formValidation = await evaluate(`(async () => {
  const form = document.querySelector('[data-form]');
  form.querySelector('button[type="submit"]').click();
  await new Promise((resolve) => setTimeout(resolve, 150));
  return {
    errors: [...form.querySelectorAll('.field__error')].map((el) => el.textContent.trim()).filter(Boolean),
    invalidCount: form.querySelectorAll('[aria-invalid="true"]').length,
    focused: document.activeElement?.id
  };
})()`, true);
results.push(
  check("Форма: 4 ошибки обязательных полей", formValidation.errors.length === 4, JSON.stringify(formValidation.errors)),
  check("Форма: aria-invalid выставлен", formValidation.invalidCount === 4, String(formValidation.invalidCount)),
  check("Форма: фокус на первом невалидном поле", formValidation.focused === "name", formValidation.focused)
);

const formSuccess = await evaluate(`(async () => {
  const form = document.querySelector('[data-form]');
  const fill = (selector, value, eventName = 'input') => {
    const input = form.querySelector(selector);
    input.value = value;
    input.dispatchEvent(new Event(eventName, { bubbles: true }));
  };
  fill('#name', 'Алексей');
  fill('#phone', '+7 999 123-45-67');
  fill('#service', 'diagnostics', 'change');
  form.querySelector('#consent').click();
  form.querySelector('button[type="submit"]').click();
  await new Promise((resolve) => setTimeout(resolve, 150));
  return {
    successVisible: !form.querySelector('[data-form-success]').hidden,
    bodyHidden: form.querySelector('[data-form-body]').hidden,
    name: form.querySelector('[data-success-name]').textContent.trim(),
    focused: document.activeElement?.className,
    live: form.querySelector('[data-form-live]').textContent.trim()
  };
})()`, true);
results.push(
  check("Форма: успешное состояние", formSuccess.successVisible && formSuccess.bodyHidden, JSON.stringify(formSuccess)),
  check("Форма: имя в подтверждении", formSuccess.name === "Алексей", formSuccess.name),
  check("Форма: фокус на подтверждении", String(formSuccess.focused).includes("form-success"), String(formSuccess.focused))
);

const resetWorks = await evaluate(`(async () => {
  document.querySelector('[data-reset-form]').click();
  await new Promise((resolve) => setTimeout(resolve, 100));
  const form = document.querySelector('[data-form]');
  return {
    bodyVisible: !form.querySelector('[data-form-body]').hidden,
    successHidden: form.querySelector('[data-form-success]').hidden,
    name: form.querySelector('#name').value,
    focused: document.activeElement?.id
  };
})()`, true);
results.push(
  check("Форма: сброс возвращает поля", resetWorks.bodyVisible && resetWorks.successHidden && resetWorks.name === "", JSON.stringify(resetWorks)),
  check("Форма: фокус на имени после сброса", resetWorks.focused === "name", resetWorks.focused)
);

await navigate(390, 844);
await evaluate("document.querySelector('[data-menu-toggle]').click()");
await sleep(450);
const menu = await evaluate(`(() => {
  const nav = document.getElementById('site-nav');
  return {
    expanded: document.querySelector('[data-menu-toggle]').getAttribute('aria-expanded'),
    height: Math.round(nav.getBoundingClientRect().height),
    visibleLinks: [...nav.querySelectorAll('.site-nav__link')].filter((link) => {
      const rect = link.getBoundingClientRect();
      return rect.top >= 70 && rect.bottom <= innerHeight;
    }).length,
    bodyLocked: getComputedStyle(document.body).overflow === 'hidden',
    focused: document.activeElement?.textContent.trim().slice(0, 20)
  };
})()`);
results.push(
  check("Меню открывается", menu.expanded === "true" && menu.height > 700, JSON.stringify(menu)),
  check("В меню видны все 5 ссылок", menu.visibleLinks === 5, String(menu.visibleLinks)),
  check("Скролл страницы заблокирован", menu.bodyLocked === true),
  check("Фокус в первом пункте меню", menu.focused === "Услуги", menu.focused)
);

const menuClose = await evaluate(`(() => {
  const toggle = document.querySelector('[data-menu-toggle]');
  const nav = document.getElementById('site-nav');
  const link = nav.querySelector('.site-nav__link');
  link.click();
  return { expanded: toggle.getAttribute('aria-expanded'), bodyLocked: getComputedStyle(document.body).overflow === 'hidden' };
})()`);
await sleep(180);
const menuCloseAfter = await evaluate(`({
  expanded: document.querySelector('[data-menu-toggle]').getAttribute('aria-expanded'),
  bodyLocked: getComputedStyle(document.body).overflow === 'hidden',
  focusedTag: document.activeElement?.tagName
})`);
results.push(
  check("Меню закрывается по ссылке", menuClose.expanded === "false" && menuCloseAfter.bodyLocked === false, JSON.stringify(menuCloseAfter))
);

await navigate(1440, 1000);
const faq = await evaluate(`(() => {
  const item = document.querySelector('.faq__item');
  item.open = true;
  const answer = item.querySelector('.faq__answer');
  const summary = item.querySelector('summary');
  return {
    open: item.open,
    answerHeight: Math.round(answer.getBoundingClientRect().height),
    color: getComputedStyle(summary).color,
    bg: getComputedStyle(document.querySelector('.faq')).backgroundColor
  };
})()`);
results.push(
  check("FAQ раскрывается", faq.open && faq.answerHeight > 20, JSON.stringify(faq)),
  check("FAQ-текст не белый на белом", faq.color !== "rgb(241, 237, 228)", faq.color)
);

await evaluate("document.querySelector('[data-open-privacy]').click()");
await sleep(250);
const dialogOpen = await evaluate(`(() => {
  const dialog = document.querySelector('#privacy-dialog');
  return { open: dialog.open, focused: document.activeElement?.getAttribute('data-close-privacy') !== null || document.activeElement?.getAttribute('aria-label') === 'Закрыть' };
})()`);
await evaluate("document.querySelector('#privacy-dialog [data-close-privacy]').click()");
await sleep(150);
const dialogClosed = await evaluate(`({ open: document.querySelector('#privacy-dialog').open, focusedPrivacy: document.activeElement?.hasAttribute('data-open-privacy') })`);
results.push(
  check("Политика открывается", dialogOpen.open === true, JSON.stringify(dialogOpen)),
  check("Политика закрывается и возвращает фокус", dialogClosed.open === false && dialogClosed.focusedPrivacy === true, JSON.stringify(dialogClosed))
);

const widths = [];
for (const width of [320, 360, 390, 768, 820, 1024, 1440]) {
  await navigate(width, width >= 1000 ? 1000 : 844);
  const dimensions = await evaluate("({ innerWidth, clientWidth:document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth })");
  widths.push({ width, ...dimensions });
}
results.push(
  check(
    "Нет горизонтального скролла на 320–1440",
    widths.every((item) => item.scrollWidth <= item.clientWidth),
    widths.map((item) => `${item.width}:${item.scrollWidth}/${item.clientWidth}`).join(", ")
  )
);

await send("Emulation.setEmulatedMedia", {
  features: [{ name: "prefers-reduced-motion", value: "reduce" }],
});
await navigate(1440, 1000);
const reduced = await evaluate(`(() => {
  const title = document.querySelector('.hero__title');
  const reveal = document.querySelector('[data-reveal]');
  return {
    titleTransform: getComputedStyle(title).transform,
    titleOpacity: getComputedStyle(title).opacity,
    revealOpacity: getComputedStyle(reveal).opacity,
    revealTransform: getComputedStyle(reveal).transform
  };
})()`);
results.push(
  check(
    "Reduced motion: контент виден без анимаций",
    reduced.revealOpacity === "1" && reduced.revealTransform === "none" && reduced.titleOpacity === "1",
    JSON.stringify(reduced)
  )
);
await send("Emulation.setEmulatedMedia", { features: [] });

await navigate(1440,1000);
const lab = await evaluate(`(() => {
 const hero=document.querySelector('[data-hero-lab]');
 const car=hero.querySelector('img');
 const links=[...hero.querySelectorAll('[data-unit]')];
 const point=hero.querySelector('[data-unit="engine"]');
 point.dispatchEvent(new PointerEvent('pointerenter',{pointerType:'mouse'}));
 const info=hero.querySelector('[data-hero-name]').textContent;
 const scan=hero.querySelector('[data-scan]'); scan.click();
 const scanning=hero.classList.contains('is-scanning'); scan.click();
 const stopped=!hero.classList.contains('is-scanning');
 const demos=[...document.querySelectorAll('[data-unit-lab]')];
 const demoResults=demos.map(d=>{d.click();const on=d.classList.contains('is-running');d.click();return on&&!d.classList.contains('is-running');});
 const control=document.querySelector('[data-scope-control]');control.click();const scopeOn=document.querySelector('.scope').classList.contains('is-running');control.click();
 return {car:car.complete&&car.naturalWidth>0, links:links.every(a=>document.querySelector(a.hash)), info, scanning, stopped,demoResults,scopeOn,brakes:!!document.querySelector('#service-brakes [data-brake-demo]')};
})()`);
results.push(check('Hero: автомобиль загружен',lab.car),check('Hero: метки имеют цели',lab.links),check('Hero: метка обновляет описание',lab.info==='Двигатель и ГРМ'),check('Hero: сканирование старт/стоп',lab.scanning&&lab.stopped),check('Узлы: пять демонстраций старт/стоп',lab.demoResults.length===5&&lab.demoResults.every(Boolean)),check('Осциллограф запускается',lab.scopeOn),check('Тормозная карточка сохранена',lab.brakes));
await sleep(600);
const screenshot = await send('Page.captureScreenshot',{format:'png'});
await writeFile(fileURLToPath(new URL('../hero-preview.png',import.meta.url)),Buffer.from(screenshot.data,'base64'));
const failed = results.filter((result) => !result.pass);
const report = {
  summary: {
    total: results.length,
    passed: results.length - failed.length,
    failed: failed.length,
    consoleErrors: errors,
    pageAudit,
    generatedAt: new Date().toISOString(),
  },
  failures: failed,
  results,
};
await writeFile(REPORT_PATH, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
ws.close();
