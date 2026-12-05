/* =========================================================
   ГАРАЖ 12 — интерфейс
   Без зависимостей: навигация, reveal, калькулятор, форма.
   ========================================================= */

(() => {
  "use strict";

  const $ = (selector, scope = document) => scope.querySelector(selector);
  const $$ = (selector, scope = document) => Array.from(scope.querySelectorAll(selector));
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const motionBehavior = () => (reduceMotion.matches ? "auto" : "smooth");

  const moneyFormatter = new Intl.NumberFormat("ru-RU", {
    maximumFractionDigits: 2,
  });

  const formatMoney = (value) => `${moneyFormatter.format(value)} ₽`;
  const formatHours = (value) =>
    Number(value).toLocaleString("ru-RU", { maximumFractionDigits: 1 });
  const round100 = (value) => Math.round(value / 100) * 100;
  // Round the final estimate once; retain exact kopecks internally.
  const calculateEstimate = (selected, multiplier) => {
    const subtotal = selected.reduce((sum, work) => sum + work.basePrice, 0) * Math.round(multiplier * 100) / 100;
    const discountPct = selected.length >= 3 ? 10 : selected.length === 2 ? 5 : 0;
    const total = round100(subtotal * (100 - discountPct) / 100);
    return { subtotal, discountPct, discount: subtotal * discountPct / 100, total };
  };

  const plural = (number, forms) => {
    const abs = Math.abs(number) % 100;
    const last = abs % 10;
    if (abs > 10 && abs < 20) return forms[2];
    if (last > 1 && last < 5) return forms[1];
    if (last === 1) return forms[0];
    return forms[2];
  };

  /* ---------- Шапка, прогресс, мобильное меню ---------- */

  const header = $("[data-header]");
  const menuToggle = $("[data-menu-toggle]");
  const siteNav = $("#site-nav");
  const progress = $("[data-progress]");
  const navLinks = $$("[data-nav-link]");
  let scrollTicking = false;

  const isMenuOpen = () => header?.classList.contains("is-nav-open");

  const getHeaderFocusables = () =>
    $$('a[href], button:not([disabled])', header).filter(
      (element) =>
        element.offsetWidth > 0 &&
        element.offsetHeight > 0 &&
        getComputedStyle(element).visibility !== "hidden"
    );

  const openMenu = () => {
    if (!header || !menuToggle) return;
    header.classList.add("is-nav-open");
    document.body.classList.add("nav-open");
    menuToggle.setAttribute("aria-expanded", "true");
    const firstLink = $("a", siteNav);
    window.setTimeout(() => firstLink?.focus(), 80);
  };

  const closeMenu = ({ restoreFocus = true } = {}) => {
    if (!header || !menuToggle || !isMenuOpen()) return;
    header.classList.remove("is-nav-open");
    document.body.classList.remove("nav-open");
    menuToggle.setAttribute("aria-expanded", "false");
    if (restoreFocus) {
      menuToggle.focus();
    }
  };

  menuToggle?.addEventListener("click", () => {
    if (isMenuOpen()) {
      closeMenu();
    } else {
      openMenu();
    }
  });

  siteNav?.addEventListener("click", (event) => {
    const link = event.target.closest("a");
    if (!link) return;
    if (!isMenuOpen()) return;

    const hash = link.getAttribute("href");
    if (!hash || !hash.startsWith("#")) {
      closeMenu();
      return;
    }
    closeMenu({ restoreFocus: false });

    const target = document.querySelector(hash);
    const heading = target?.querySelector("h1, h2") || target;
    if (!heading) return;

    heading.setAttribute("tabindex", "-1");
    window.setTimeout(
      () => heading.focus({ preventScroll: true }),
      reduceMotion.matches ? 30 : 620
    );
    heading.addEventListener(
      "blur",
      () => heading.removeAttribute("tabindex"),
      { once: true }
    );
  });

  $(".logo")?.addEventListener("click", () => {
    if (isMenuOpen()) closeMenu({ restoreFocus: false });
  });

  document.addEventListener("keydown", (event) => {
    if (!isMenuOpen()) return;

    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
      return;
    }

    if (event.key === "Tab") {
      const focusables = getHeaderFocusables();
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });

  document.addEventListener("click", (event) => {
    if (isMenuOpen() && header && !header.contains(event.target)) {
      closeMenu({ restoreFocus: false });
    }
  });

  const desktopQuery = window.matchMedia("(min-width: 981px)");
  desktopQuery.addEventListener?.("change", (event) => {
    if (event.matches) closeMenu({ restoreFocus: false });
  });

  const updateScrollUI = () => {
    const scrollTop = window.scrollY || window.pageYOffset;
    const scrollMax = Math.max(
      1,
      document.documentElement.scrollHeight - window.innerHeight
    );
    if (progress) {
      progress.style.transform = `scaleX(${Math.min(
        1,
        Math.max(0, scrollTop / scrollMax)
      )})`;
    }
    header?.classList.toggle("is-scrolled", scrollTop > 14);
    scrollTicking = false;
  };

  const requestScrollUI = () => {
    if (scrollTicking) return;
    scrollTicking = true;
    window.requestAnimationFrame(updateScrollUI);
  };

  window.addEventListener("scroll", requestScrollUI, { passive: true });
  window.addEventListener("resize", requestScrollUI);
  requestScrollUI();

  /* ---------- Активный раздел в навигации ---------- */

  if ("IntersectionObserver" in window && navLinks.length) {
    const navById = new Map();
    navLinks.forEach((link) => {
      const id = link.getAttribute("href");
      if (id) navById.set(id.slice(1), link);
    });

    const sectionObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const activeLink = navById.get(entry.target.id);
          if (!activeLink) return;
          navLinks.forEach((link) => link.removeAttribute("aria-current"));
          activeLink.setAttribute("aria-current", "location");
        });
      },
      { rootMargin: "-42% 0px -50% 0px", threshold: 0 }
    );

    navById.forEach((link, id) => {
      const section = document.getElementById(id);
      if (section) sectionObserver.observe(section);
    });
  }

  /* ---------- Появление блоков ---------- */

  const revealItems = $$("[data-reveal]");

  revealItems.forEach((element) => {
    const siblings = Array.from(element.parentElement?.children || []).filter(
      (child) => child.hasAttribute("data-reveal")
    );
    if (siblings.length > 1) {
      const index = siblings.indexOf(element);
      element.style.setProperty(
        "--reveal-delay",
        `${Math.min(index * 65, 260)}ms`
      );
    }
  });

  if (!("IntersectionObserver" in window) || reduceMotion.matches) {
    revealItems.forEach((element) => element.classList.add("is-visible"));
  } else {
    const revealObserver = new IntersectionObserver(
      (entries, observer) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }
    );

    revealItems.forEach((element) => revealObserver.observe(element));
  }

  /* ---------- Калькулятор ---------- */

  const calculator = $("[data-calculator]");

  if (calculator) {
    const vehicleInputs = $$('input[name="vehicle"]', calculator);
    const workInputs = $$('input[name="work"]', calculator);
    const summaryVehicle = $("[data-summary-vehicle]", calculator);
    const summaryList = $("[data-summary-list]", calculator);
    const workCount = $("[data-work-count]", calculator);
    const workCountWord = $("[data-work-count-word]", calculator);
    const subtotalEl = $("[data-subtotal]", calculator);
    const discountRow = $("[data-discount-row]", calculator);
    const discountPercent = $("[data-discount-percent]", calculator);
    const discountEl = $("[data-discount]", calculator);
    const totalEl = $("[data-total]", calculator);
    const rangeEl = $("[data-range]", calculator);
    const hoursEl = $("[data-hours]", calculator);
    const liveEl = $("[data-live]", calculator);
    const discountMeter = $("[data-discount-meter]", calculator);
    const discountHint = $("[data-discount-hint]", calculator);
    const bookButton = $("[data-book]", calculator);
    const panel = $(".estimate-panel", calculator);

    const vehicleNames = {
      passenger: "Легковой автомобиль",
      suv: "Кроссовер / SUV",
      commercial: "Коммерческий транспорт",
      electric: "Электро / гибрид",
    };

    let currentTotal = 0;
    let lastMultiplier = 1;
    let liveTimer = 0;
    let pulseTimer = 0;
    let totalFrame = 0;

    const getVehicle = () =>
      vehicleInputs.find((input) => input.checked) || vehicleInputs[0];

    const getSelectedWorks = () =>
      workInputs
        .filter((input) => input.checked)
        .map((input) => {
          const label = input.closest(".work");
          return {
            input,
            id: input.value,
            name: $(".work__title", label)?.textContent.trim() || input.value,
            basePrice: Number(input.dataset.price) || 0,
            hours: Number(input.dataset.hours) || 0,
          };
        });

    const pulseElement = (element) => {
      if (!element || reduceMotion.matches) return;
      element.animate(
        [
          { transform: "scale(1)" },
          { transform: "scale(1.06)", filter: "brightness(1.18)" },
          { transform: "scale(1)" },
        ],
        { duration: 380, easing: "cubic-bezier(.22,1,.36,1)" }
      );
    };

    const animateTotal = (from, to) => {
      if (!totalEl) return;
      if (reduceMotion.matches || from === to) {
        totalEl.textContent = formatMoney(to);
        return;
      }

      window.cancelAnimationFrame(totalFrame);
      const duration = 420;
      const start = performance.now();
      const tick = (now) => {
        const progressValue = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - progressValue, 3);
        const value = Math.round((from + (to - from) * eased) / 100) * 100;
        totalEl.textContent = formatMoney(value);
        if (progressValue < 1) {
          totalFrame = requestAnimationFrame(tick);
        } else {
          totalEl.textContent = formatMoney(to);
        }
      };
      totalFrame = requestAnimationFrame(tick);
    };

    const announce = (message) => {
      if (!liveEl) return;
      window.clearTimeout(liveTimer);
      liveTimer = window.setTimeout(() => {
        liveEl.textContent = message;
      }, 320);
    };

    const renderSummaryList = (selected, multiplier) => {
      if (!summaryList) return;
      summaryList.replaceChildren();

      if (!selected.length) {
        const empty = document.createElement("li");
        empty.className =
          "estimate-panel__item estimate-panel__item--empty";
        empty.textContent = "Пока ничего не выбрано";
        summaryList.append(empty);
        return;
      }

      selected.forEach((work, index) => {
        const item = document.createElement("li");
        item.className = "estimate-panel__item";
        item.style.animationDelay = `${index * 30}ms`;
        const name = document.createElement("span");
        name.textContent = work.name;
        const price = document.createElement("span");
        price.textContent = formatMoney(work.basePrice * multiplier);
        item.append(name, price);
        summaryList.append(item);
      });
    };

    const updateWorkLabels = (multiplier, animate) => {
      workInputs.forEach((input) => {
        const label = input.closest(".work");
        const priceEl = label?.querySelector("[data-work-price]");
        if (!priceEl) return;
        const next = formatMoney(
          (Number(input.dataset.price) || 0) * multiplier
        );
        if (priceEl.textContent !== `от ${next}`) {
          priceEl.textContent = `от ${next}`;
          if (animate) pulseElement(priceEl);
        }
      });
    };

    const update = ({ announce: shouldAnnounce = true, animate = true } = {}) => {
      const vehicle = getVehicle();
      if (!vehicle) return;

      const multiplier = Number(vehicle.dataset.multiplier) || 1;
      const selected = getSelectedWorks();
      const vehicleKey = vehicle.value;
      const vehicleLabel = vehicle.dataset.label || "Автомобиль";
      const workCountNumber = selected.length;
      const discountPct = workCountNumber >= 3 ? 10 : workCountNumber === 2 ? 5 : 0;

      updateWorkLabels(multiplier, animate && multiplier !== lastMultiplier);

      if (summaryVehicle) {
        summaryVehicle.textContent = vehicleNames[vehicleKey] || vehicleLabel;
      }
      if (workCount) workCount.textContent = String(workCountNumber);
      if (workCountWord) {
        workCountWord.textContent = plural(workCountNumber, [
          "работа",
          "работы",
          "работ",
        ]);
      }

      renderSummaryList(selected, multiplier);

      const { subtotal, discount, total } = calculateEstimate(selected, multiplier);
      const max = total > 0 ? Math.max(total + 100, round100(total * 1.15)) : 0;

      if (subtotalEl) {
        subtotalEl.textContent = subtotal ? formatMoney(subtotal) : "—";
      }
      if (discountRow) {
        discountRow.hidden = discountPct === 0 || !subtotal;
      }
      if (discountPercent) {
        discountPercent.textContent = `${discountPct}%`;
      }
      if (discountEl) {
        discountEl.textContent = discount ? `− ${formatMoney(discount)}` : "—";
      }
      if (rangeEl) {
        rangeEl.textContent = total
          ? `Ориентир: ${formatMoney(total)} – ${formatMoney(max)}`
          : "Выберите работы, чтобы увидеть диапазон";
      }
      if (hoursEl) {
        const hours = selected.reduce((sum, work) => sum + work.hours, 0);
        hoursEl.textContent = formatHours(hours);
      }

      if (bookButton) bookButton.disabled = !selected.length;

      window.cancelAnimationFrame(totalFrame);
      totalFrame = 0;
      if (animate && totalEl && total > 0 && total !== currentTotal) {
        animateTotal(currentTotal, total);
      } else if (totalEl) {
        totalEl.textContent = total ? formatMoney(total) : "—";
      }

      if (discountMeter) {
        discountMeter.style.width =
          workCountNumber >= 3
            ? "100%"
            : workCountNumber === 2
              ? "66%"
              : workCountNumber === 1
                ? "33%"
                : "0%";
      }
      if (discountHint) {
        if (workCountNumber === 0) {
          discountHint.textContent = "Выберите работы, чтобы увидеть смету";
        } else if (workCountNumber === 1) {
          discountHint.textContent =
            "Добавьте ещё одну работу — скидка 5%";
        } else if (workCountNumber === 2) {
          discountHint.textContent =
            "Ещё одна работа — скидка вырастет до 10%";
        } else {
          discountHint.textContent =
            "Максимальная пакетная скидка 10% применена";
        }
      }

      if (panel && animate && total !== currentTotal) {
        window.clearTimeout(pulseTimer);
        panel.classList.add("is-updated");
        pulseTimer = window.setTimeout(
          () => panel.classList.remove("is-updated"),
          520
        );
      }

      currentTotal = total;
      lastMultiplier = multiplier;

      if (shouldAnnounce) {
        const priceMessage = total
          ? `Итого ${formatMoney(total)}, ориентир до ${formatMoney(max)}.`
          : "Работы не выбраны.";
        const discountMessage = discountPct
          ? ` Скидка ${discountPct} процентов.`
          : "";
        announce(
          `Смета обновлена: ${vehicleNames[vehicleKey] || vehicleLabel}. ` +
            `${workCountNumber} ${plural(workCountNumber, [
              "работа",
              "работы",
              "работ",
            ])}.${discountMessage} ${priceMessage}`
        );
      }
    };

    vehicleInputs.forEach((input) =>
      input.addEventListener("change", () => update({ announce: true, animate: true }))
    );
    workInputs.forEach((input) =>
      input.addEventListener("change", () => update({ announce: true, animate: true }))
    );

    update({ announce: false, animate: false });

    /* ---------- Сервисные карточки → калькулятор ---------- */

    const toast = $("[data-toast]");
    const toastText = $("[data-toast-text]");
    let toastTimer = 0;

    const showToast = (message) => {
      if (!toast || !toastText) return;
      window.clearTimeout(toastTimer);
      toastText.textContent = message;
      toast.hidden = false;
      toast.classList.remove("is-visible");
      requestAnimationFrame(() => toast.classList.add("is-visible"));
      toastTimer = window.setTimeout(() => {
        toast.classList.remove("is-visible");
        toast.hidden = true;
      }, 3200);
    };

    $$("[data-preset]").forEach((button) => {
      button.addEventListener("click", (event) => {
        const work = workInputs.find(
          (input) => input.value === button.dataset.preset
        );
        if (!work) return;

        const label = work.closest(".work");
        const title = $(".work__title", label)?.textContent.trim() || "Работа";

        if (work.checked) {
          showToast(`${title} уже в смете`);
        } else {
          work.checked = true;
          update({ announce: true, animate: true });
          showToast(`${title} добавлена в смету`);
        }

        $("#calculator")?.scrollIntoView({
          behavior: motionBehavior(),
          block: "start",
        });

        if (event.detail === 0) {
          window.setTimeout(() => work.focus({ preventScroll: true }), 420);
        }
      });
    });

    /* ---------- Перенос сметы в форму ---------- */

    const bookingSummary = $("[data-booking-summary]");
    const bookingSummaryText = $("[data-booking-summary-text]");
    const serviceSelect = $("#service");
    const contactsSection = $("#contacts");

    const scrollToBooking = () => {
      contactsSection?.scrollIntoView({
        behavior: motionBehavior(),
        block: "start",
      });
    };

    bookButton?.addEventListener("click", () => {
      if (bookButton.disabled) return;

      const vehicle = getVehicle();
      const selected = getSelectedWorks();
      const multiplier = Number(vehicle.dataset.multiplier) || 1;
      const { total } = calculateEstimate(selected, multiplier);
      const summary = `${vehicleNames[vehicle.value] || vehicle.dataset.label}: ${selected
        .map((work) => work.name)
        .join(", ")}. Итого ${formatMoney(total)} без запчастей.`;

      if (bookingSummary) bookingSummary.hidden = false;
      if (bookingSummaryText) bookingSummaryText.textContent = summary;
      if (serviceSelect) serviceSelect.value = "estimate";

      scrollToBooking();
      window.setTimeout(
        () => $("#name")?.focus({ preventScroll: true }),
        reduceMotion.matches ? 30 : 480
      );
      announce("Смета перенесена в форму записи");
    });

    $("[data-clear-summary]")?.addEventListener("click", () => {
      if (bookingSummary) bookingSummary.hidden = true;
      if (bookingSummaryText) bookingSummaryText.textContent = "";
      if (serviceSelect) serviceSelect.value = "";
    });
  }

  /* ---------- Форма записи ---------- */

  const form = $("[data-form]");

  if (form) {
    const formBody = $("[data-form-body]", form);
    const success = $("[data-form-success]", form);
    const successName = $("[data-success-name]", form);
    const formLive = $("[data-form-live]", form);
    const resetButton = $("[data-reset-form]", form);
    const nameInput = $("#name", form);
    const phoneInput = $("#phone", form);
    const serviceInput = $("#service", form);
    const consentInput = $("#consent", form);
    const dateInput = $("#date", form);

    if (dateInput) {
      const now = new Date();
      const localToday = new Date(
        now.getTime() - now.getTimezoneOffset() * 60000
      )
        .toISOString()
        .slice(0, 10);
      dateInput.min = localToday;
    }

    const errorFor = (name) =>
      form.querySelector(`[data-error-for="${name}"]`);

    const clearError = (name) => {
      const error = errorFor(name);
      const input = form.elements.namedItem(name);
      if (error) error.textContent = "";
      if (input instanceof HTMLElement) {
        input.removeAttribute("aria-invalid");
        const row =
          input.closest(".field") ||
          input.closest(".form-footer") ||
          input.closest(".consent");
        row?.classList.remove("has-error");
      }
      if (name === "consent") {
        consentInput?.closest(".consent")?.classList.remove("has-error");
      }
    };

    const setError = (name, message) => {
      const error = errorFor(name);
      const input = form.elements.namedItem(name);
      if (error) error.textContent = message;
      if (input instanceof HTMLElement) {
        input.setAttribute("aria-invalid", "true");
        const row =
          input.closest(".field") ||
          input.closest(".form-footer") ||
          input.closest(".consent");
        row?.classList.add("has-error");
      }
      if (name === "consent") {
        consentInput?.closest(".consent")?.classList.add("has-error");
      }
    };

    const validate = () => {
      const errors = [];
      const name = nameInput?.value.trim() || "";
      const phoneDigits = phoneInput?.value.replace(/\D/g, "") || "";

      if (name.length < 2) {
        errors.push(["name", "Укажите имя — хотя бы 2 символа"]);
      }
      if (
        phoneDigits.length < 10 ||
        phoneDigits.length > 11 ||
        (phoneDigits.length === 11 && !/^[78]/.test(phoneDigits))
      ) {
        errors.push(["phone", "Введите телефон: 10–11 цифр"]);
      }
      if (!serviceInput?.value) {
        errors.push(["service", "Выберите услугу"]);
      }
      if (dateInput?.value && dateInput.value < dateInput.min) errors.push(["date", "Выберите сегодняшнюю или будущую дату"]);
      if (!consentInput?.checked) {
        errors.push(["consent", "Подтвердите использование вымышленных данных"]);
      }

      return errors;
    };

    [
      ["name", nameInput],
      ["phone", phoneInput],
      ["service", serviceInput],
      ["consent", consentInput],
      ["date", dateInput],
    ].forEach(([name, input]) => {
      if (!input) return;
      const eventName =
        input.type === "checkbox" || input.tagName === "SELECT"
          ? "change"
          : "input";
      input.addEventListener(eventName, () => clearError(name));
    });

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const errors = validate();

      ["name", "phone", "service", "consent", "date"].forEach(clearError);

      if (errors.length) {
        errors.forEach(([name, message]) => setError(name, message));
        const firstInput = form.elements.namedItem(errors[0][0]);
        if (firstInput instanceof HTMLElement) firstInput.focus();
        if (formLive) {
          formLive.textContent = `Проверьте форму: ${errors
            .map(([, message]) => message)
            .join(". ")}`;
        }
        return;
      }

      const name = nameInput?.value.trim() || "друг";
      if (successName) successName.textContent = name;
      if (formBody) formBody.hidden = true;
      if (success) {
        success.hidden = false;
        success.focus();
      }
      if (formLive) {
        formLive.textContent =
          "Данные заполнены корректно. Демонстрационная форма не отправляет заявку на сервер.";
      }
    });

    const resetForm = () => {
      form.reset();
      ["name", "phone", "service", "consent", "date"].forEach(clearError);
      if (success) success.hidden = true;
      if (formBody) formBody.hidden = false;
      const bookingSummary = $("[data-booking-summary]");
      const bookingSummaryText = $("[data-booking-summary-text]");
      if (bookingSummary) bookingSummary.hidden = true;
      if (bookingSummaryText) bookingSummaryText.textContent = "";
      if (formLive) formLive.textContent = "";
      nameInput?.focus();
    };

    resetButton?.addEventListener("click", resetForm);
    form.querySelector('button[type="submit"]').disabled = false;
  }

  /* ---------- Диалог политики ---------- */

  const privacyDialog = $("#privacy-dialog");
  const privacyOpeners = $$("[data-open-privacy]");
  const privacyClosers = $$("[data-close-privacy]");
  let privacyLastFocus = null;

  const openPrivacy = (event) => {
    if (!privacyDialog || privacyDialog.open) return;
    privacyLastFocus =
      event?.currentTarget instanceof HTMLElement
        ? event.currentTarget
        : document.activeElement;
    if (typeof privacyDialog.showModal === "function") {
      privacyDialog.showModal();
    } else {
      privacyDialog.setAttribute("open", "");
    }
    const closeButton = $("[data-close-privacy]", privacyDialog);
    window.setTimeout(() => closeButton?.focus(), 50);
  };

  const closePrivacy = () => {
    if (!privacyDialog) return;
    if (typeof privacyDialog.close === "function") {
      privacyDialog.close();
    } else {
      privacyDialog.removeAttribute("open");
      privacyLastFocus?.focus();
    }
  };

  privacyOpeners.forEach((button) =>
    button.addEventListener("click", openPrivacy)
  );
  privacyClosers.forEach((button) =>
    button.addEventListener("click", closePrivacy)
  );

  privacyDialog?.addEventListener("close", () => {
    if (privacyLastFocus instanceof HTMLElement) privacyLastFocus.focus();
    privacyLastFocus = null;
  });

  privacyDialog?.addEventListener("click", (event) => {
    if (event.target !== privacyDialog) return;
    const rect = privacyDialog.getBoundingClientRect();
    const outside =
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom;
    if (outside) closePrivacy();
  });

  /* ---------- Интерактивный тормозной узел ---------- */
  const brakeDemo = $("[data-brake-demo]");
  if (brakeDemo) {
    const spin = $(".brake-demo__spin", brakeDemo);
    const rpm = $("[data-brake-rpm]", brakeDemo);
    const heatLabel = $("[data-brake-heat]", brakeDemo);
    const status = $("[data-brake-status]", brakeDemo);
    const live = $("[data-brake-live]", brakeDemo);
    const actions = $$("[data-brake-action]", brakeDemo);
    let mode = "idle", speed = 0, heat = 0, angle = 0, frame = 0, last = 0;
    const labels = { idle: "ОЖИДАНИЕ", drive: "РАЗГОН", brake: "ТОРМОЖЕНИЕ" };
    const paint = () => {
      spin.style.transform = reduceMotion.matches ? "none" : `rotate(${angle}deg)`;
      brakeDemo.style.setProperty("--heat", String(heat));
      rpm.textContent = `${Math.round(speed)} об/мин`;
      heatLabel.textContent = `${Math.round(heat * 100)}%`;
      status.textContent = mode === "brake" && speed === 0 ? "ОСТАНОВЛЕН" : labels[mode];
    };
    const tick = (now) => {
      const dt = last ? Math.min((now - last) / 1000, .05) : 0;
      last = now;
      const previousSpeed = speed;
      if (mode === "drive") speed = Math.min(780, speed + 320 * dt);
      else if (mode === "brake") speed = Math.max(0, speed - 320 * dt);
      else speed = Math.max(0, speed - 30 * dt);
      if (mode === "brake" && previousSpeed > 0) heat = Math.min(1, heat + previousSpeed / 780 * dt * 1.6);
      else heat = Math.max(0, heat - dt * .13);
      angle = (angle + speed * 6 * dt) % 360;
      paint();
      if ((mode === "drive" && speed < 780) || speed > 0 || heat > 0) frame = requestAnimationFrame(tick);
      else { frame = 0; last = 0; }
    };
    const setMode = (next) => {
      mode = next;
      actions.forEach(button => { if (button.hasAttribute("aria-pressed")) button.setAttribute("aria-pressed", String(button.dataset.brakeAction === mode)); });
      live.textContent = labels[mode];
      paint();
      if (!frame) frame = requestAnimationFrame(tick);
    };
    const reset = () => {
      cancelAnimationFrame(frame); frame = 0; last = 0; speed = heat = angle = 0;
      setMode("idle");
    };
    actions.forEach(button => {
      const action = button.dataset.brakeAction;
      button.addEventListener("click", event => action === "stop" ? reset() : setMode(event.pointerType === "mouse" && button.closest(".brake-demo__stage") ? action : mode === action ? "idle" : action));
      if (button.closest(".brake-demo__stage")) {
        button.addEventListener("pointerenter", event => { if (event.pointerType === "mouse") setMode(action); });
        button.addEventListener("pointerleave", event => { if (event.pointerType === "mouse" && mode === action) setMode("idle"); });
      }
    });
    brakeDemo.addEventListener("stand:stop", reset);
    document.addEventListener("visibilitychange", () => { if (document.hidden) reset(); });
    paint();
  }

  /* ---------- Служебное ---------- */

  const year = $("[data-year]");
  if (year) year.textContent = String(new Date().getFullYear());
})();

/* v1.2–1.3: user-activated technical demos */
(() => {
  'use strict';
  const hero = document.querySelector('[data-hero-lab]');
  if (hero) {
    const units = {
      engine: ['01 / ДВС', 'Двигатель и ГРМ', 'Диагностика, обслуживание и ремонт двигателя.'],
      brakes: ['02 / BRAKE LAB', 'Тормозная система', 'Диски, колодки, суппорты и тормозная жидкость.'],
      suspension: ['03 / CHASSIS', 'Подвеска и рулевое', 'Проверка амортизаторов, шарниров и рулевого управления.'],
      electric: ['04 / ECU', 'Электрика', 'Диагностика электронных блоков, цепей и датчиков.']
    };
    const links = [...hero.querySelectorAll('[data-unit]')];
    const select = key => {
      const unit = units[key]; if (!unit) return;
      hero.querySelector('[data-hero-code]').textContent = unit[0];
      hero.querySelector('[data-hero-name]').textContent = unit[1];
      hero.querySelector('[data-hero-desc]').textContent = unit[2];
      links.forEach(link => link.classList.toggle('is-selected',link.dataset.unit===key));
    };
    links.forEach(link => {
      ['pointerenter','focus','click'].forEach(event => link.addEventListener(event,() => select(link.dataset.unit)));
      link.addEventListener('click',() => {const target=document.querySelector(link.hash); if(target){target.setAttribute('tabindex','-1'); target.focus({preventScroll:true});}});
    });
    const scan = hero.querySelector('[data-scan]'); let timer;
    const stop = () => {clearTimeout(timer);hero.classList.remove('is-scanning');scan.setAttribute('aria-pressed','false');scan.textContent='Запустить сканирование';};
    scan.addEventListener('click',() => {
      if(hero.classList.contains('is-scanning')) return stop();
      hero.classList.add('is-scanning');scan.setAttribute('aria-pressed','true');scan.textContent='Остановить сканирование';timer=setTimeout(stop,5600);
    });
    document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
    if('IntersectionObserver' in window) new IntersectionObserver(entries=>{if(!entries[0].isIntersecting)stop();}).observe(hero);
  }
  const demos = [...document.querySelectorAll('[data-unit-lab], [data-scope-control]')];
  const state = new Map();
  const render = (el,on) => {
    el.setAttribute('aria-pressed',String(on));
    const scope = el.querySelector('.scope');
    if(scope){scope.classList.toggle('is-running',on);el.classList.toggle('is-running',on);el.querySelector('[data-scope-value]').textContent=on?'АКТИВНО':'СТОП';el.querySelector('.unit-lab__caption span').textContent=on?'■':'▶';}
    else {el.classList.toggle('is-running',on);el.querySelector('[data-lab-status]').textContent=on?'АКТИВНО':'СТОП';el.querySelector('.unit-lab__caption span').textContent=on?'■':'▶';}
  };
  const controls = demos;
  const stop = el => {const st=state.get(el);st.hover=false;st.latched=false;render(el,false);};
  controls.forEach(el=>{
    const st={hover:false,latched:false};state.set(el,st);
    el.addEventListener('stand:stop',()=>stop(el));
    el.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse'){st.hover=true;render(el,true);}});
    el.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse'){st.hover=false;render(el,st.latched);}});
    el.addEventListener('click',()=>{if(st.hover&&!st.latched){st.hover=false;render(el,false);}else {st.latched=!st.latched;render(el,st.latched||st.hover);}});
    el.addEventListener('keydown',e=>{if(e.key==='Escape')stop(el);});
  });
  if('IntersectionObserver' in window){const observer=new IntersectionObserver(entries=>entries.forEach(entry=>{if(!entry.isIntersecting && !entry.target.matches(':hover'))stop(entry.target);}));controls.forEach(el=>observer.observe(el));}
  document.addEventListener('visibilitychange',()=>{if(document.hidden)controls.forEach(stop);});
})();

// Prefer a local photo if supplied; keep the original photograph online otherwise.
(() => {
  const photo = document.querySelector('[data-photo-url]');
  if (!photo) return;
  const message = document.querySelector('.hero-lab__photo-fallback');
  const credit = document.querySelector('.hero-lab__credit');
  const license = document.querySelector('.hero-lab__license');
  const showPhoto = url => { photo.src = url; photo.alt = 'Porsche 911 Targa 4, фотография автомобиля'; message.hidden = true; credit.hidden = false; license.hidden = false; };
  message.hidden = false; credit.hidden = true; license.hidden = true;
  const local = new Image();
  local.onload = () => showPhoto('assets/hero-car.jpg');
  local.onerror = () => { const remote = new Image(); remote.referrerPolicy = 'no-referrer'; remote.onload = () => showPhoto(photo.dataset.photoUrl); remote.src = photo.dataset.photoUrl; };
  local.src = 'assets/hero-car.jpg';
})();

/* v1.3.6 — shared service stand */
(() => {
  const stand = document.querySelector('#vehicle-stand');
  if (!stand) return;
  const panels = [...stand.querySelectorAll('[data-stand-panel]')];
  const links = [...document.querySelectorAll('[data-open-stand]')];
  const select = key => {
    const next = panels.find(p => p.dataset.standPanel === key);
    if (!next) return;
    panels.forEach(panel => {
      if (panel !== next && !panel.hidden) {
        panel.querySelectorAll('[data-unit-lab], [data-scope-control], [data-brake-demo]').forEach(el => el.dispatchEvent(new Event('stand:stop')));
      }
      panel.hidden = panel !== next;
    });
    stand.querySelector('[data-stand-title-live]').textContent = next.dataset.standTitle;
    stand.querySelector('[data-stand-caption-live]').textContent = next.dataset.standCaption;
    stand.querySelector('[data-stand-code-live]').textContent = next.dataset.standCode;
    links.forEach(link => { if (link.dataset.openStand === key) link.setAttribute('aria-current','true'); else link.removeAttribute('aria-current'); });
  };
  links.forEach(link => link.addEventListener('click', event => {
    event.preventDefault();
    select(link.dataset.openStand);
    stand.closest('[data-reveal]')?.classList.add('is-visible');
    stand.focus({preventScroll:true});
    stand.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  }));
  select('brakes');
})();
