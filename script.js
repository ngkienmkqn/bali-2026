/* ============================================
   ThehumanINC — Bali 2026
   Gallery v3 — Video Hero, Lazy Loading
   ============================================ */

(function () {
    'use strict';

    const PER_PAGE = 24;
    const LOAD_MORE = 24;
    const HERO_CLIP_DURATION = 8000;   // Each hero clip plays 8s
    const HERO_FADE_DURATION = 1500;    // Crossfade 1.5s
    const SLIDESHOW_INTERVAL = 3500;

    // ---- Mosaic layout pattern (repeats every 8 items) ----
    const FEAT_PATTERN = [
        'feat-big',  // 2x2
        null, null, null,
        'feat-h',    // 2x1 wide
        null, null, null,
    ];

    const state = {};
    let lbItems = [];
    let lbIdx = 0;
    let slideshowTimer = null;
    let slideshowActive = false;

    const lightbox = document.getElementById('lightbox');
    const lbImg = document.getElementById('lb-img');
    const lbCounter = document.getElementById('lb-counter');

    // ============================================================
    //  INIT
    // ============================================================
    function init() {
        setupHeroVideoReel();
        setupBanners();

        for (const [key, items] of Object.entries(GALLERY_DATA)) {
            state[key] = { loaded: 0, total: items.length };
            const container = document.getElementById(`gal-${key}`);
            if (!container) continue;
            renderItems(key, container, PER_PAGE);
        }

        setupScrollObserver();
        setupVideoLazyLoad();
        setupNav();
        setupLightbox();
        setupSlideshowBtn();
    }

    // ============================================================
    //  HERO VIDEO REEL — highlight clips with SOUND
    // ============================================================
    function setupHeroVideoReel() {
        const el = document.getElementById('hero-slideshow');
        if (!el) return;

        // Collect smaller videos from all sections for hero highlight reel
        const allVids = [];
        for (const [key, items] of Object.entries(GALLERY_DATA)) {
            for (const item of items) {
                if (item.type === 'video' && item.sizeMB && item.sizeMB < 120) {
                    allVids.push(item);
                }
            }
        }

        if (allVids.length === 0) {
            // Fallback: use images if no videos
            setupHeroImageFallback(el);
            return;
        }

        // Pick 5-6 clips from different sections, spread evenly
        const picks = [];
        const step = Math.max(1, Math.floor(allVids.length / 6));
        for (let i = 0; i < allVids.length && picks.length < 6; i += step) {
            picks.push(allVids[i]);
        }

        // Create video slides
        picks.forEach((vid, i) => {
            const div = document.createElement('div');
            div.className = 'hero-slide' + (i === 0 ? ' active' : '');
            const v = document.createElement('video');
            v.src = vid.src;
            v.muted = (i !== 0); // First clip plays with sound
            v.loop = false;
            v.playsInline = true;
            v.preload = (i <= 1) ? 'auto' : 'none'; // Preload first 2 only
            v.setAttribute('playsinline', '');
            div.appendChild(v);
            el.appendChild(div);
        });

        // Start first clip
        const firstVid = el.querySelector('.hero-slide.active video');
        if (firstVid) {
            firstVid.volume = 0.4;
            firstVid.muted = false;
            firstVid.play().catch(() => {
                // Autoplay with sound blocked → fallback to muted
                firstVid.muted = true;
                firstVid.play().catch(() => { });
            });
        }

        // Rotate clips
        let current = 0;
        const slides = el.querySelectorAll('.hero-slide');

        setInterval(() => {
            const curSlide = slides[current];
            const curVid = curSlide.querySelector('video');
            if (curVid) { curVid.pause(); curVid.muted = true; }

            // Fade out current
            curSlide.classList.remove('active');

            // Next
            current = (current + 1) % slides.length;
            const nextSlide = slides[current];
            const nextVid = nextSlide.querySelector('video');

            if (nextVid) {
                nextVid.preload = 'auto';
                nextVid.currentTime = 0;
                nextVid.volume = 0.4;
                nextVid.muted = false;
                nextVid.play().catch(() => {
                    nextVid.muted = true;
                    nextVid.play().catch(() => { });
                });
            }

            nextSlide.classList.add('active');

            // Preload the one after
            const preloadIdx = (current + 1) % slides.length;
            const preVid = slides[preloadIdx].querySelector('video');
            if (preVid) preVid.preload = 'auto';
        }, HERO_CLIP_DURATION);

        // Add mute toggle button
        const muteBtn = document.createElement('button');
        muteBtn.className = 'hero-mute-btn';
        muteBtn.innerHTML = '🔊';
        muteBtn.title = 'Bật/Tắt tiếng';
        let globalMuted = false;
        muteBtn.addEventListener('click', () => {
            globalMuted = !globalMuted;
            muteBtn.innerHTML = globalMuted ? '🔇' : '🔊';
            const activeVid = el.querySelector('.hero-slide.active video');
            if (activeVid) activeVid.muted = globalMuted;
        });
        document.querySelector('.hero').appendChild(muteBtn);
    }

    function setupHeroImageFallback(el) {
        const picks = [];
        for (const [key, items] of Object.entries(GALLERY_DATA)) {
            const imgs = items.filter(i => i.type === 'image');
            const step = Math.max(1, Math.floor(imgs.length / 3));
            for (let i = 0; i < imgs.length && picks.length < 6; i += step) {
                picks.push(imgs[i]);
            }
        }
        picks.forEach((img, i) => {
            const div = document.createElement('div');
            div.className = 'hero-slide' + (i === 0 ? ' active' : '');
            div.innerHTML = `<img src="${img.src}" alt="Bali">`;
            el.appendChild(div);
        });
        let current = 0;
        setInterval(() => {
            const all = el.querySelectorAll('.hero-slide');
            all[current].classList.remove('active');
            current = (current + 1) % all.length;
            all[current].classList.add('active');
        }, 4000);
    }

    // ============================================================
    //  FEATURED BANNERS — full-bleed VIDEO dividers
    // ============================================================
    function setupBanners() {
        if (typeof BANNER_VIDEOS === 'undefined') return;
        for (const [id, src] of Object.entries(BANNER_VIDEOS)) {
            const vid = document.getElementById(`${id}-vid`);
            if (!vid) continue;
            vid.src = src;
            vid.load();
            vid.play().catch(() => { });
        }
    }

    // ============================================================
    //  RENDER GALLERY ITEMS (images + videos)
    // ============================================================
    function renderItems(key, container, count) {
        const items = GALLERY_DATA[key];
        const start = state[key].loaded;
        const end = Math.min(start + count, items.length);

        for (let i = start; i < end; i++) {
            const item = items[i];
            const div = document.createElement('div');

            const patternIdx = i % FEAT_PATTERN.length;
            const feat = FEAT_PATTERN[patternIdx];
            div.className = 'g-item' + (feat ? ` ${feat}` : '');
            div.setAttribute('data-idx', i);
            div.setAttribute('data-key', key);

            if (item.type === 'video') {
                // VIDEO item — lazy loaded, preload=none until visible
                // Use preview (480p/15s) for gallery grid, full (720p) for lightbox
                const previewSrc = item.preview || item.src;
                div.innerHTML = `
                    <video
                        data-src="${previewSrc}"
                        muted loop playsinline
                        preload="none"
                        poster=""
                    ></video>
                    <div class="g-play-badge">▶ ${item.sizeMB ? item.sizeMB + 'MB' : 'Video'}</div>
                    <div class="g-zoom">
                        <svg viewBox="0 0 24 24"><polygon points="5 3 19 12 5 21 5 3" fill="white" stroke="none"/></svg>
                    </div>
                `;
                div.addEventListener('click', () => openLightbox(key, i));
            } else {
                // IMAGE item
                div.innerHTML = `
                    <img
                        src="${item.thumb}"
                        alt="Bali Photo"
                        loading="lazy"
                        width="${item.w}" height="${item.h}"
                    >
                    <div class="g-zoom">
                        <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                    </div>
                `;
                div.addEventListener('click', () => openLightbox(key, i));
            }

            container.appendChild(div);
        }

        state[key].loaded = end;

        const lmBtn = document.getElementById(`lm-${key}`);
        if (lmBtn) {
            lmBtn.style.display = end < items.length ? 'block' : 'none';
        }
    }

    window.loadMore = function (key) {
        const container = document.getElementById(`gal-${key}`);
        if (!container) return;
        renderItems(key, container, LOAD_MORE);
        setupScrollObserver();
        setupVideoLazyLoad();
    };

    // ============================================================
    //  VIDEO LAZY LOADING — only load src when scrolled into view
    //  This prevents all 99 videos from loading at once!
    // ============================================================
    function setupVideoLazyLoad() {
        const videoObserver = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                const vid = entry.target.querySelector('video[data-src]');
                if (!vid) return;

                if (entry.isIntersecting) {
                    // Load and play preview
                    if (!vid.src || vid.src === '' || vid.src === window.location.href) {
                        vid.src = vid.getAttribute('data-src');
                        vid.preload = 'metadata';
                        vid.load();
                    }
                    vid.play().catch(() => { });
                } else {
                    // Pause when out of view to save resources
                    vid.pause();
                }
            });
        }, { threshold: 0.1, rootMargin: '200px' });

        document.querySelectorAll('.g-item').forEach(el => {
            if (el.querySelector('video[data-src]')) {
                videoObserver.observe(el);
            }
        });
    }

    // ============================================================
    //  SCROLL OBSERVER — reveal on scroll
    // ============================================================
    function setupScrollObserver() {
        const obs = new IntersectionObserver((entries) => {
            entries.forEach((e, idx) => {
                if (e.isIntersecting) {
                    setTimeout(() => e.target.classList.add('vis'), idx * 50);
                    obs.unobserve(e.target);
                }
            });
        }, { threshold: 0.05, rootMargin: '50px' });

        document.querySelectorAll('.g-item:not(.vis)').forEach(el => obs.observe(el));
    }

    // ============================================================
    //  STICKY NAV
    // ============================================================
    function setupNav() {
        const sections = document.querySelectorAll('.section');
        const links = document.querySelectorAll('.nav-link');

        const obs = new IntersectionObserver((entries) => {
            entries.forEach(e => {
                if (e.isIntersecting) {
                    const id = e.target.id;
                    links.forEach(l => l.classList.toggle('active', l.getAttribute('data-section') === id));
                }
            });
        }, { threshold: 0.15, rootMargin: '-80px 0px -50% 0px' });

        sections.forEach(s => obs.observe(s));
    }

    // ============================================================
    //  LIGHTBOX — images & videos with sound
    // ============================================================
    function setupLightbox() {
        document.getElementById('lb-close').addEventListener('click', closeLightbox);
        document.getElementById('lb-prev').addEventListener('click', () => navLB(-1));
        document.getElementById('lb-next').addEventListener('click', () => navLB(1));

        lightbox.addEventListener('click', e => { if (e.target === lightbox) closeLightbox(); });

        document.addEventListener('keydown', e => {
            if (!lightbox.classList.contains('open')) {
                if (e.key === 'p' || e.key === 'P') toggleSlideshow();
                return;
            }
            if (e.key === 'Escape') closeLightbox();
            if (e.key === 'ArrowLeft') navLB(-1);
            if (e.key === 'ArrowRight') navLB(1);
            if (e.key === ' ') { e.preventDefault(); toggleSlideshow(); }
        });

        let tx = 0;
        lightbox.addEventListener('touchstart', e => { tx = e.changedTouches[0].screenX; }, { passive: true });
        lightbox.addEventListener('touchend', e => {
            const dx = e.changedTouches[0].screenX - tx;
            if (Math.abs(dx) > 50) navLB(dx > 0 ? -1 : 1);
        }, { passive: true });
    }

    function openLightbox(key, idx) {
        lbItems = GALLERY_DATA[key];
        lbIdx = idx;
        updateLB();
        lightbox.classList.add('open');
        document.body.style.overflow = 'hidden';
    }

    function closeLightbox() {
        stopSlideshow();
        lightbox.classList.remove('open');
        document.body.style.overflow = '';
        const vid = lightbox.querySelector('video.lb-video');
        if (vid) { vid.pause(); vid.remove(); }
    }

    function navLB(dir) {
        // Stop current video
        const oldVid = lightbox.querySelector('video.lb-video');
        if (oldVid) { oldVid.pause(); oldVid.remove(); }
        lbIdx = (lbIdx + dir + lbItems.length) % lbItems.length;
        updateLB();
    }

    function updateLB() {
        const item = lbItems[lbIdx];
        const oldVid = lightbox.querySelector('video.lb-video');
        if (oldVid) { oldVid.pause(); oldVid.remove(); }

        if (item.type === 'video') {
            lbImg.style.display = 'none';
            const vid = document.createElement('video');
            vid.className = 'lb-img lb-video';
            vid.src = item.src;
            vid.controls = true;
            vid.autoplay = true;
            vid.playsInline = true;
            vid.style.cssText = 'max-width:92vw;max-height:88vh;border-radius:6px;background:#000';
            lightbox.insertBefore(vid, document.getElementById('lb-next'));
        } else {
            lbImg.style.display = '';
            lbImg.src = item.src;
        }

        lbCounter.textContent = `${lbIdx + 1} / ${lbItems.length}` + (slideshowActive ? '  ▶ Slideshow' : '');
    }

    // ============================================================
    //  SLIDESHOW MODE
    // ============================================================
    function setupSlideshowBtn() {
        const nav = document.querySelector('.nav-inner');
        if (!nav) return;
        const btn = document.createElement('button');
        btn.className = 'nav-link';
        btn.id = 'slideshow-btn';
        btn.textContent = '▶ Trình chiếu';
        btn.style.marginLeft = 'auto';
        btn.style.color = 'var(--gold)';
        btn.style.border = '1px solid var(--gold)';
        btn.addEventListener('click', startFullSlideshow);
        nav.appendChild(btn);
    }

    function startFullSlideshow() {
        const allImages = [];
        for (const [key, items] of Object.entries(GALLERY_DATA)) {
            items.forEach((item, i) => {
                if (item.type === 'image') {
                    allImages.push({ ...item, _key: key, _idx: i });
                }
            });
        }
        lbItems = allImages;
        lbIdx = 0;
        updateLB();
        lightbox.classList.add('open');
        document.body.style.overflow = 'hidden';
        startSlideshow();
    }

    function toggleSlideshow() {
        if (slideshowActive) stopSlideshow();
        else startSlideshow();
    }

    function startSlideshow() {
        slideshowActive = true;
        const btn = document.getElementById('slideshow-btn');
        if (btn) { btn.textContent = '⏸ Đang chiếu'; btn.style.background = 'rgba(212,168,83,0.15)'; }
        lbCounter.textContent = `${lbIdx + 1} / ${lbItems.length}  ▶ Slideshow`;

        slideshowTimer = setInterval(() => {
            lbIdx = (lbIdx + 1) % lbItems.length;
            updateLB();
        }, SLIDESHOW_INTERVAL);
    }

    function stopSlideshow() {
        slideshowActive = false;
        const btn = document.getElementById('slideshow-btn');
        if (btn) { btn.textContent = '▶ Trình chiếu'; btn.style.background = ''; }
        if (slideshowTimer) { clearInterval(slideshowTimer); slideshowTimer = null; }
    }

    // ---- Start ----
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
