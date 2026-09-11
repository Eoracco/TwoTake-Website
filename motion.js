(() => {
  const root = document.documentElement;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (reduceMotion) return;

  root.classList.add("motion-ready");
  requestAnimationFrame(() => root.classList.add("page-loaded"));

  const revealItems = [...document.querySelectorAll("[data-reveal]")];
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("is-visible");
      observer.unobserve(entry.target);
    });
  }, { threshold: 0.14, rootMargin: "0px 0px -6% 0px" });

  revealItems.forEach((item) => observer.observe(item));

  const product = document.querySelector(".product-hero");
  const assembly = document.querySelector(".assembly-section");
  const gold = document.querySelector(".gold-layer");
  const silver = document.querySelector(".silver-layer");
  const lens = document.querySelector(".lens-layer");
  const recordingLight = document.querySelector(".assembly-rec");
  const assemblySteps = [...document.querySelectorAll("[data-assembly-step]")];
  const assemblyMeter = document.querySelector(".assembly-meter span");
  const painSection = document.querySelector(".pain-scroll");
  const painWindow = document.querySelector(".pain-window");
  const painTrack = document.querySelector(".pain-track");
  const painCards = [...document.querySelectorAll("[data-pain-card]")];
  const painMeter = document.querySelector(".pain-progress span");
  const logoStage = document.querySelector("[data-logo-stage]");
  const logoCore = document.querySelector(".logo-stack-core");
  const logoNodes = [...document.querySelectorAll("[data-logo-node]")];
  let framePending = false;

  const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));
  const smooth = (value) => value * value * (3 - 2 * value);
  const mix = (from, to, amount) => from + (to - from) * amount;

  const setStep = (item, opacity, direction = 1) => {
    if (!item) return;
    item.style.opacity = opacity.toFixed(3);
    item.style.transform = "translate3d(0," + (direction * (1 - opacity) * 34).toFixed(1) + "px,0)";
  };

  const updateMotion = () => {
    framePending = false;
    const viewport = window.innerHeight;

    if (product) {
      const productFrame = product.getBoundingClientRect();
      const productProgress = clamp((viewport - productFrame.top) / (viewport + productFrame.height));
      product.style.setProperty("--hero-shift", productProgress.toFixed(3));
    }

    if (assembly && gold && silver && lens) {
      const sectionFrame = assembly.getBoundingClientRect();
      const travel = Math.max(1, assembly.offsetHeight - viewport);
      const progress = clamp(-sectionFrame.top / travel);
      const assemble = smooth(clamp((progress - 0.06) / 0.58));
      const focus = smooth(clamp((progress - 0.37) / 0.38));
      const finish = smooth(clamp((progress - 0.66) / 0.24));

      const goldX = mix(-245, 0, assemble);
      const goldY = mix(118, 0, assemble);
      const goldZ = mix(-150, -35, assemble);
      const goldScale = mix(0.76, 0.92, assemble);
      gold.style.transform = "translate3d(calc(-50% + " + goldX.toFixed(1) + "px),calc(-50% + " + goldY.toFixed(1) + "px)," + goldZ.toFixed(1) + "px) rotateY(" + mix(-30, 0, assemble).toFixed(2) + "deg) rotateZ(" + mix(-10, 0, assemble).toFixed(2) + "deg) scale(" + goldScale.toFixed(3) + ")";

      const silverX = mix(270, 0, assemble);
      const silverY = mix(-126, 0, assemble);
      const silverZ = mix(-90, 5, assemble);
      const silverScale = mix(0.74, 0.94, assemble);
      silver.style.transform = "translate3d(calc(-50% + " + silverX.toFixed(1) + "px),calc(-50% + " + silverY.toFixed(1) + "px)," + silverZ.toFixed(1) + "px) rotateY(" + mix(27, 0, assemble).toFixed(2) + "deg) rotateZ(" + mix(8, 0, assemble).toFixed(2) + "deg) scale(" + silverScale.toFixed(3) + ")";

      lens.style.opacity = focus.toFixed(3);
      lens.style.transform = "translate3d(-50%,calc(-50% + " + mix(108, 0, focus).toFixed(1) + "px)," + mix(205, 105, focus).toFixed(1) + "px) rotateZ(" + mix(-22, 0, focus).toFixed(2) + "deg) scale(" + mix(0.32, 1, focus).toFixed(3) + ")";

      if (recordingLight) {
        recordingLight.style.opacity = finish.toFixed(3);
        recordingLight.style.transform = "translate3d(" + mix(42, 0, finish).toFixed(1) + "px,0,120px) scale(" + mix(0.45, 1, finish).toFixed(3) + ")";
      }

      if (assemblyMeter) assemblyMeter.style.transform = "scaleX(" + progress.toFixed(3) + ")";

      const firstOpacity = 1 - smooth(clamp((progress - 0.13) / 0.17));
      const secondOpacity = smooth(clamp((progress - 0.17) / 0.15)) * (1 - smooth(clamp((progress - 0.52) / 0.16)));
      const thirdOpacity = smooth(clamp((progress - 0.58) / 0.17));
      setStep(assemblySteps[0], firstOpacity, -1);
      setStep(assemblySteps[1], secondOpacity, progress < 0.38 ? 1 : -1);
      setStep(assemblySteps[2], thirdOpacity, 1);
    }

    if (painSection && painWindow && painTrack) {
      const painFrame = painSection.getBoundingClientRect();
      const painTravel = Math.max(1, painSection.offsetHeight - viewport);
      const painProgress = clamp(-painFrame.top / painTravel);
      const maxShift = Math.max(0, painTrack.scrollWidth - painWindow.clientWidth);
      const shift = painProgress * maxShift;
      const viewportCenter = painWindow.clientWidth / 2;

      painTrack.style.transform = "translate3d(" + (-shift).toFixed(1) + "px,0,0)";
      if (painMeter) painMeter.style.transform = "scaleX(" + painProgress.toFixed(3) + ")";

      painCards.forEach((card) => {
        const cardCenter = card.offsetLeft + card.offsetWidth / 2 - shift;
        const distance = (cardCenter - viewportCenter) / Math.max(1, painWindow.clientWidth);
        const focusAmount = 1 - clamp(Math.abs(distance) * 1.9);
        const tilt = clamp(distance, -1, 1) * -7;
        const scale = 0.94 + focusAmount * 0.06;
        const depth = focusAmount * 70;

        card.style.transform = "translateZ(" + depth.toFixed(1) + "px) rotateY(" + tilt.toFixed(2) + "deg) scale(" + scale.toFixed(3) + ")";
        card.style.opacity = (0.62 + focusAmount * 0.38).toFixed(3);
      });
    }

    if (logoStage && logoCore && logoNodes.length) {
      const logoFrame = logoStage.getBoundingClientRect();
      const logoProgress = smooth(clamp((viewport - logoFrame.top) / (viewport + logoFrame.height)));
      logoCore.style.transform = "translate3d(-50%,calc(-50% + " + mix(32, -12, logoProgress).toFixed(1) + "px)," + mix(32, 112, logoProgress).toFixed(1) + "px) rotateX(" + mix(8, -2, logoProgress).toFixed(2) + "deg) rotateY(" + mix(-11, 5, logoProgress).toFixed(2) + "deg) scale(" + mix(.88, 1, logoProgress).toFixed(3) + ")";

      logoNodes.forEach((node, index) => {
        const nodeProgress = smooth(clamp((logoProgress - index * .012) / .84));
        const spread = mix(.15, 1, nodeProgress);
        const layoutScale = clamp(logoStage.clientWidth / 560, .62, 1);
        const x = Number(node.dataset.x || 0) * spread * layoutScale;
        const y = Number(node.dataset.y || 0) * spread * layoutScale;
        const rotateX = Number(node.dataset.rx || 0) * spread;
        const rotateY = Number(node.dataset.ry || 0) * spread;
        const rotateZ = Number(node.dataset.r || 0) * spread;
        const scale = Number(node.dataset.s || 1) * mix(.72, 1, nodeProgress);
        const z = Number(node.dataset.z || 0) + mix(-110, 8, nodeProgress) - index * 1.2;
        node.style.opacity = mix(.08, .94, nodeProgress).toFixed(3);
        node.style.transform = "translate3d(calc(-50% + " + x.toFixed(1) + "px),calc(-50% + " + y.toFixed(1) + "px)," + z.toFixed(1) + "px) rotateX(" + rotateX.toFixed(2) + "deg) rotateY(" + rotateY.toFixed(2) + "deg) rotateZ(" + rotateZ.toFixed(2) + "deg) scale(" + scale.toFixed(3) + ")";
      });
    }
  };

  const requestFrame = () => {
    if (framePending) return;
    framePending = true;
    requestAnimationFrame(updateMotion);
  };

  window.addEventListener("scroll", requestFrame, { passive: true });
  window.addEventListener("resize", requestFrame, { passive: true });
  updateMotion();
})();
