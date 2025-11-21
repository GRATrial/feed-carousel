/**
 * MongoDB Feed Carousel Tracking
 * Uses the same sophisticated tracking method as GA4 version
 * Adapted for feed carousel structure (.feed-carousel)
 * Sends events to MongoDB instead of GA4
 */

(function() {
    'use strict';
    
    // Configuration
    const MIN_DWELL_MS = 2000; // Minimum dwell time to count as "viewed"
    
    // Tracking state
    let carouselState = {
        isStarted: false,
        totalSlides: 0,
        currentSlide: 0,
        slideStartTime: null,
        slideViewedFlags: [],
        totalDwellTime: 0,
        slideHistory: []
    };
    
    
    /**
     * Initialize carousel tracking
     */
    function initCarouselTracking() {
        console.log('🎠 [DEBUG] initCarouselTracking() called');
        
        // Wait for MongoTracker to be available
        if (!window.MongoTracker || !window.MongoTracker.isInitialized) {
            console.log('⏳ [DEBUG] Waiting for MongoTracker...');
            setTimeout(initCarouselTracking, 100);
            return;
        }
        
        // Find carousel slides
        const carousel = document.querySelector('.feed-carousel');
        const slides = carousel ? carousel.querySelectorAll('img') : [];
        
        console.log('🔍 [DEBUG] Carousel search:', {
            carouselFound: !!carousel,
            slidesFound: slides.length
        });
        
        if (slides.length === 0) {
            console.log('⚠️ [DEBUG] No carousel found, retrying...');
            setTimeout(initCarouselTracking, 1000);
            return;
        }
        
        carouselState.totalSlides = slides.length;
        carouselState.slideViewedFlags = new Array(slides.length).fill(false);
        
        console.log(`✅ [DEBUG] Initialized feed carousel with ${slides.length} slides`);
        
        // Set up navigation listeners
        setupNavigationListeners();
        
        // Start tracking immediately (no tap-to-start overlay)
        startCarouselTracking();
    }
    
    /**
     * Start carousel tracking
     */
    function startCarouselTracking() {
        console.log('🚀 [DEBUG] startCarouselTracking() called');
        if (carouselState.isStarted) {
            console.log('⚠️ [DEBUG] Carousel already started, skipping');
            return;
        }
        
        // Remove any tap-to-start overlay if it exists
        const tapOverlay = document.getElementById('tap-to-start-overlay');
        if (tapOverlay) {
            tapOverlay.remove();
        }
        
        // Ensure page content is visible
        const body = document.body;
        const mainContent = document.querySelector('.main-content');
        const feedContainer = document.querySelector('.feed-container');
        const feedPage = document.querySelector('.feed-page');
        
        if (body) {
            body.style.display = '';
            body.style.visibility = 'visible';
            body.style.opacity = '1';
        }
        if (mainContent) {
            mainContent.style.display = '';
            mainContent.style.visibility = 'visible';
        }
        if (feedContainer) {
            feedContainer.style.display = '';
            feedContainer.style.visibility = 'visible';
        }
        if (feedPage) {
            feedPage.style.display = '';
            feedPage.style.visibility = 'visible';
        }
        
        trackCarouselStart();
        trackSlideView(0, 'start');
        carouselState.slideStartTime = Date.now();
        carouselState.isStarted = true;
        console.log('✅ [DEBUG] Carousel tracking started');
    }
    
    /**
     * Track carousel start event
     */
    function trackCarouselStart() {
        if (!carouselState.isStarted) {
            carouselState.isStarted = true;
            console.log('🎠 Carousel started');
            
            window.MongoTracker.track('feed_carousel_start', {
                carousel_id: 'feed_carousel_1',
                carousel_type: 'feed_carousel',
                total_slides: carouselState.totalSlides,
                study_id: 'instagram_study',
                condition: 'feed_carousel'
            });
        }
    }
    
    /**
     * Track slide view event
     */
    function trackSlideView(slideIndex, direction = 'unknown') {
        console.log(`👁️ Slide ${slideIndex} viewed (${direction})`);
        
        window.MongoTracker.track('feed_carousel_slide_view', {
            carousel_id: 'feed_carousel_1',
            carousel_type: 'feed_carousel',
            slide_index: slideIndex,
            total_slides: carouselState.totalSlides,
            direction: direction,
            study_id: 'instagram_study',
            condition: 'feed_carousel'
        });
        
        carouselState.currentSlide = slideIndex;
    }
    
    /**
     * Track dwell end event when leaving a slide
     */
    function trackDwellEnd(slideIndex, dwellMs) {
        console.log(`⏱️ Slide ${slideIndex} dwell end: ${dwellMs}ms`);
        
        window.MongoTracker.track('feed_carousel_dwell_end', {
            carousel_id: 'feed_carousel_1',
            carousel_type: 'feed_carousel',
            slide_index: slideIndex,
            dwell_ms: dwellMs,
            study_id: 'instagram_study',
            condition: 'feed_carousel'
        });
        
        if (dwellMs >= MIN_DWELL_MS) {
            carouselState.slideViewedFlags[slideIndex] = true;
        }
        
        carouselState.totalDwellTime += dwellMs;
        carouselState.slideHistory.push({
            slideIndex: slideIndex,
            dwellMs: dwellMs,
            timestamp: Date.now()
        });
    }
    
    /**
     * Handle slide change
     */
    function handleSlideChange(newSlideIndex, direction) {
        const now = Date.now();
        
        if (carouselState.slideStartTime !== null) {
            const dwellMs = now - carouselState.slideStartTime;
            trackDwellEnd(carouselState.currentSlide, dwellMs);
        }
        
        trackSlideView(newSlideIndex, direction);
        carouselState.slideStartTime = now;
    }
    
    /**
     * Track carousel completion
     */
    function trackCarouselComplete() {
        if (carouselState.slideStartTime !== null) {
            const dwellMs = Date.now() - carouselState.slideStartTime;
            trackDwellEnd(carouselState.currentSlide, dwellMs);
            carouselState.slideStartTime = null;
        }
        
        const viewedSlides = carouselState.slideViewedFlags.filter(Boolean).length;
        const completionRate = (viewedSlides / carouselState.totalSlides) * 100;
        const allViewed = carouselState.slideViewedFlags.every(viewed => viewed);
        
        console.log(`✅ Carousel completed - ${viewedSlides}/${carouselState.totalSlides} slides viewed`);
        
        window.MongoTracker.track('feed_carousel_complete', {
            carousel_id: 'feed_carousel_1',
            carousel_type: 'feed_carousel',
            slides_viewed: viewedSlides,
            total_slides: carouselState.totalSlides,
            completion_rate: Math.round(completionRate),
            total_dwell_ms: carouselState.totalDwellTime,
            all_viewed: allViewed,
            study_id: 'instagram_study',
            condition: 'feed_carousel'
        });
    }
    
    /**
     * Set up navigation listeners for feed carousel system
     */
    function setupNavigationListeners() {
        const carousel = document.querySelector('.feed-carousel');
        if (!carousel) return;
        
        const images = carousel.querySelectorAll('img');
        const dots = carousel.querySelectorAll('.carousel-dot');
        
        // Monitor for active class changes on images
        const observer = new MutationObserver((mutations) => {
            mutations.forEach((mutation) => {
                if (mutation.type === 'attributes' && mutation.attributeName === 'class') {
                    const target = mutation.target;
                    if (target.tagName === 'IMG' && target.classList.contains('active')) {
                        const slideIndex = Array.from(images).indexOf(target);
                        if (slideIndex !== -1 && slideIndex !== carouselState.currentSlide) {
                            const direction = slideIndex > carouselState.currentSlide ? 'next' : 'prev';
                            handleSlideChange(slideIndex, direction);
                        }
                    }
                }
            });
        });
        
        images.forEach(img => {
            observer.observe(img, { attributes: true, attributeFilter: ['class'] });
        });
        
        // Listen for dot clicks
        dots.forEach((dot, index) => {
            dot.addEventListener('click', () => {
                setTimeout(() => {
                    if (index !== carouselState.currentSlide) {
                        handleSlideChange(index, 'jump');
                    }
                }, 50);
            });
        });
        
        // Listen for touch/swipe events
        let lastSlideIndex = 0;
        carousel.addEventListener('touchend', () => {
            setTimeout(() => {
                const activeImg = carousel.querySelector('img.active');
                if (activeImg) {
                    const currentSlideIndex = Array.from(images).indexOf(activeImg);
                    if (currentSlideIndex !== -1 && currentSlideIndex !== lastSlideIndex) {
                        const direction = currentSlideIndex > lastSlideIndex ? 'next' : 'prev';
                        if (currentSlideIndex !== carouselState.currentSlide) {
                            handleSlideChange(currentSlideIndex, direction);
                        }
                        lastSlideIndex = currentSlideIndex;
                    }
                }
            }, 50);
        });
    }
    
    /**
     * Handle page unload
     */
    function handlePageUnload() {
        if (carouselState.slideStartTime !== null) {
            const dwellMs = Date.now() - carouselState.slideStartTime;
            trackDwellEnd(carouselState.currentSlide, dwellMs);
        }
        
        if (carouselState.isStarted) {
            trackCarouselComplete();
        }
    }
    
    // Initialize when DOM is ready and MongoTracker is ready
    function waitForMongoTracker() {
        if (!window.MongoTracker || !window.MongoTracker.isInitialized) {
            setTimeout(waitForMongoTracker, 100);
            return;
        }
        
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', initCarouselTracking);
        } else {
            initCarouselTracking();
        }
    }
    
    // Start waiting for MongoTracker
    console.log('📦 [DEBUG] MongoDB Carousel Tracker script loaded');
    waitForMongoTracker();
    
    // Track on page unload
    window.addEventListener('beforeunload', handlePageUnload);
    window.addEventListener('pagehide', handlePageUnload);
    
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            handlePageUnload();
        }
    });
    
    // Expose for debugging
    window.CarouselTracker = {
        getState: () => ({ ...carouselState }),
        MIN_DWELL_MS: MIN_DWELL_MS
    };
    
})();
