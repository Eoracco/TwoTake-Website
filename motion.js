(() => {
  const root = document.documentElement;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (reduceMotion) {
    root.classList.add('motion-disabled');
    return;
  }

  root.classList.add('motion-ready');
  requestAnimationFrame(() => root.classList.add('page-loaded'));

  const revealItems = [...document.querySelectorAll('[data-reveal]')];
  const revealObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-visible');
      revealObserver.unobserve(entry.target);
    });
  }, {
    threshold: 0.14,
    rootMargin: '0px 0px -7% 0px'
  });

  revealItems.forEach((item) => revealObserver.observe(item));

  const parallaxItems = [...document.querySelectorAll('[data-parallax]')];
  const hero = document.querySelector('.life-hero');
  const storyStage = document.querySelector('.moments-section');
  const storySticky = document.querySelector('.moments-sticky');
  const storyIntro = document.querySelector('.moments-intro');
  const storyCue = document.querySelector('.story-scroll-cue');
  const storyCards = [...document.querySelectorAll('.memory-gallery > *')];
  const cameraSection = document.querySelector('.camera-section');
  const cameraPhone = document.querySelector('.camera-section .phone-shell');
  let framePending = false;

  const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));

  const updateMotion = () => {
    framePending = false;
    const viewportHeight = window.innerHeight;
    const scrollRange = Math.max(1, document.documentElement.scrollHeight - viewportHeight);
    root.style.setProperty('--scroll-progress', Math.min(1, window.scrollY / scrollRange));

    if (hero) {
      const heroExit = Math.max(0, Math.min(1, window.scrollY / Math.max(1, hero.offsetHeight * 0.72)));
      root.style.setProperty('--hero-exit', heroExit.toFixed(3));
    }

    if (storyStage && storySticky) {
      const storyFrame = storyStage.getBoundingClientRect();
      const storyTravel = Math.max(1, storyStage.offsetHeight - viewportHeight);
      const storyProgress = clamp(-storyFrame.top / storyTravel);
      storySticky.style.setProperty('--story-progress', storyProgress.toFixed(3));
      storySticky.style.setProperty('--story-bg-x', `${(storyProgress * 8).toFixed(2)}%`);
      storySticky.style.setProperty('--story-bg-y', `${(storyProgress * -5).toFixed(2)}%`);
      storySticky.style.setProperty('--story-bg-rotate', `${(storyProgress * 8).toFixed(2)}deg`);

      const copyExit = clamp((storyProgress - 0.18) / 0.28);
      if (storyIntro) {
        storyIntro.style.setProperty('--story-copy-opacity', (1 - copyExit).toFixed(3));
        storyIntro.style.setProperty('--story-copy-y', `${(-copyExit * 54).toFixed(1)}px`);
      }
      if (storyCue) storyCue.style.setProperty('--story-cue-opacity', (1 - clamp(storyProgress / 0.2)).toFixed(3));

      const cardSpread = Math.min(300, Math.max(190, window.innerWidth * 0.26));
      const finalPositions = [
        { x: -cardSpread, y: 46, rotate: -8 },
        { x: -10, y: 150, rotate: 4 },
        { x: cardSpread, y: 58, rotate: -3 }
      ];

      storyCards.forEach((card, index) => {
        const start = 0.22 + index * 0.1;
        const entry = clamp((storyProgress - start) / 0.24);
        const position = finalPositions[index] || finalPositions[finalPositions.length - 1];
        const entryEase = 1 - Math.pow(1 - entry, 3);
        const mobileScale = viewportHeight < 720 ? 0.88 : 1;
        const y = position.y + (1 - entryEase) * (viewportHeight * 0.95);
        const rotate = position.rotate + (1 - entryEase) * (index % 2 ? 12 : -12);
        const scale = (0.78 + entryEase * 0.22) * mobileScale;
        card.style.opacity = entry.toFixed(3);
        card.style.transform = `translate3d(calc(-50% + ${position.x}px), calc(-50% + ${y.toFixed(1)}px), 0) rotate(${rotate.toFixed(2)}deg) scale(${scale.toFixed(3)})`;
      });
    }

    if (cameraSection && cameraPhone) {
      const cameraFrame = cameraSection.getBoundingClientRect();
      const cameraTravel = Math.max(1, cameraSection.offsetHeight - viewportHeight);
      const cameraProgress = clamp(-cameraFrame.top / cameraTravel);
      const rise = (1 - cameraProgress) * 90;
      const rotate = 4 - cameraProgress * 5;
      const scale = 0.9 + cameraProgress * 0.1;
      cameraPhone.style.transform = `translate3d(0, ${rise.toFixed(1)}px, 0) rotate(${rotate.toFixed(2)}deg) scale(${scale.toFixed(3)})`;
    }

    parallaxItems.forEach((item) => {
      const frame = item.parentElement.getBoundingClientRect();
      if (frame.bottom < -120 || frame.top > viewportHeight + 120) return;
      const distanceFromCenter = frame.top + frame.height / 2 - viewportHeight / 2;
      const strength = Number(item.dataset.parallax || 0);
      const offset = Math.max(-70, Math.min(70, -distanceFromCenter * strength));
      item.style.setProperty('--parallax-y', `${offset.toFixed(1)}px`);
    });
  };

  const requestMotionFrame = () => {
    if (framePending) return;
    framePending = true;
    requestAnimationFrame(updateMotion);
  };

  window.addEventListener('scroll', requestMotionFrame, { passive: true });
  window.addEventListener('resize', requestMotionFrame, { passive: true });
  updateMotion();
})();
