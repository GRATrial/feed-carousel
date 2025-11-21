/**
 * MongoDB Tracker - FEED CAROUSEL Study Only
 * Tracks time spent on each slide and total slides swiped
 * Specifically designed for feed carousel structure
 */

(function() {
    'use strict';
    
    console.log('📦 [DEBUG] Feed Carousel Tracker script loaded');
    console.log('📦 [DEBUG] Document ready state:', document.readyState);
    console.log('📦 [DEBUG] Body exists:', !!document.body);
    
    // Wait for base tracker to be fully loaded
    function waitForBaseTracker() {
        console.log('⏳ [DEBUG] waitForBaseTracker() called');
        if (typeof window.MongoTracker === 'undefined') {
            console.log('⏳ [DEBUG] Base tracker not found, waiting...');
            setTimeout(waitForBaseTracker, 50);
            return;
        }
        
        console.log('✅ [DEBUG] Base tracker found');
        
        // Ensure base tracker is ready
        if (!window.MongoTracker.hasOwnProperty('isInitialized')) {
            console.log('⏳ [DEBUG] Base tracker not ready, waiting...');
            setTimeout(waitForBaseTracker, 50);
            return;
        }
        
        console.log('✅ [DEBUG] Base tracker is ready');
        console.log('📊 [DEBUG] Base tracker state:', {
            isInitialized: window.MongoTracker.isInitialized,
            isInitializing: window.MongoTracker.isInitializing,
            participantId: window.MongoTracker.participantId
        });
        
        // Initialize only once
        if (!window.MongoTracker.isInitialized) {
            console.log('🚀 [DEBUG] Calling base tracker initialize()...');
            window.MongoTracker.initialize('feed_carousel');
        } else {
            console.log('⏭️ [DEBUG] Base tracker already initialized');
        }
    }
    
    // Wait for DOM to be ready, then initialize
    if (document.readyState === 'loading') {
        console.log('⏳ [DEBUG] DOM still loading, waiting for DOMContentLoaded...');
        document.addEventListener('DOMContentLoaded', () => {
            console.log('✅ [DEBUG] DOMContentLoaded fired');
            waitForBaseTracker();
        });
    } else {
        console.log('✅ [DEBUG] DOM already loaded, calling waitForBaseTracker() immediately');
        // DOM already loaded
        waitForBaseTracker();
    }
    
    // Feed Carousel specific state
    const feedState = {
        carousel: null,
        images: null,
        currentSlideIndex: 0,
        slideStartTime: null,
        slideDwellTimes: {},
        totalSwipes: 0,
        uniqueSlidesViewed: new Set(),
        isTracking: false
    };
    
    /**
     * Find feed carousel elements (specific to feed structure)
     * Only finds the first visible carousel to avoid duplicates
     */
    function findFeedCarousel() {
        // Get all carousels and find the first visible one
        const allCarousels = document.querySelectorAll('.feed-carousel');
        console.log('🔍 [DEBUG] Found carousels:', allCarousels.length);
        
        let visibleCarousel = null;
        for (const carousel of allCarousels) {
            const style = window.getComputedStyle(carousel);
            const parentStyle = window.getComputedStyle(carousel.parentElement);
            
            // Check if carousel is visible
            if (style.display !== 'none' && 
                style.visibility !== 'hidden' && 
                style.opacity !== '0' &&
                parentStyle.display !== 'none') {
                visibleCarousel = carousel;
                console.log('✅ [DEBUG] Found visible carousel');
                break;
            }
        }
        
        // Fallback to first carousel if none are visible
        if (!visibleCarousel && allCarousels.length > 0) {
            visibleCarousel = allCarousels[0];
            console.log('⚠️ [DEBUG] No visible carousel found, using first one');
        }
        
        if (!visibleCarousel) {
            console.log('❌ [DEBUG] No carousel found');
            return null;
        }
        
        const images = visibleCarousel.querySelectorAll('img');
        console.log('📸 [DEBUG] Found images in carousel:', images.length);
        return { carousel: visibleCarousel, images };
    }
    
    /**
     * Get current slide index from active image
     */
    function getCurrentSlideIndex() {
        if (!feedState.images) return 0;
        
        for (let i = 0; i < feedState.images.length; i++) {
            if (feedState.images[i].classList.contains('active')) {
                return i;
            }
        }
        
        return 0;
    }
    
    /**
     * Track slide dwell time
     */
    function trackSlideDwell(slideIndex, dwellMs) {
        if (!feedState.slideDwellTimes[slideIndex]) {
            feedState.slideDwellTimes[slideIndex] = 0;
        }
        feedState.slideDwellTimes[slideIndex] += dwellMs;
        feedState.uniqueSlidesViewed.add(slideIndex);
        
        window.MongoTracker.track('feed_carousel_slide_dwell', {
            slide_index: slideIndex,
            dwell_ms: dwellMs,
            total_dwell_ms: feedState.slideDwellTimes[slideIndex],
            dwell_seconds: Math.round((feedState.slideDwellTimes[slideIndex] / 1000) * 100) / 100,
            condition: 'feed_carousel'
        });
    }
    
    /**
     * Track slide swipe
     */
    function trackSlideSwipe(fromSlide, toSlide) {
        feedState.totalSwipes++;
        feedState.uniqueSlidesViewed.add(toSlide);
        
        window.MongoTracker.track('feed_carousel_swipe', {
            from_slide: fromSlide,
            to_slide: toSlide,
            total_swipes: feedState.totalSwipes,
            unique_slides_viewed: feedState.uniqueSlidesViewed.size,
            condition: 'feed_carousel'
        });
    }
    
    /**
     * Track final summary
     */
    function trackSummary() {
        const totalTime = Object.values(feedState.slideDwellTimes).reduce((sum, time) => sum + time, 0);
        
        window.MongoTracker.track('feed_carousel_summary', {
            total_slides: feedState.images.length,
            slides_viewed: feedState.uniqueSlidesViewed.size,
            total_swipes: feedState.totalSwipes,
            slide_dwell_times: feedState.slideDwellTimes,
            total_time_seconds: Math.round((totalTime / 1000) * 100) / 100,
            condition: 'feed_carousel'
        });
    }
    
    /**
     * Handle slide change
     */
    function handleSlideChange(newSlideIndex) {
        if (!feedState.isTracking) return;
        
        const now = Date.now();
        const dwellMs = feedState.slideStartTime ? (now - feedState.slideStartTime) : 0;
        
        // Track dwell time for previous slide
        if (feedState.currentSlideIndex >= 0 && dwellMs > 0) {
            trackSlideDwell(feedState.currentSlideIndex, dwellMs);
        }
        
        // Track swipe if slide changed
        if (newSlideIndex !== feedState.currentSlideIndex) {
            trackSlideSwipe(feedState.currentSlideIndex, newSlideIndex);
        }
        
        feedState.currentSlideIndex = newSlideIndex;
        feedState.slideStartTime = now;
        feedState.uniqueSlidesViewed.add(newSlideIndex);
        
        console.log('MongoFeedCarouselTracker: Slide changed to', newSlideIndex);
    }
    
    /**
     * Monitor slide changes using multiple methods
     */
    function monitorSlides() {
        // Method 1: MutationObserver for active class changes
        if (feedState.images) {
            feedState.images.forEach((img, index) => {
                const observer = new MutationObserver((mutations) => {
                    mutations.forEach((mutation) => {
                        if (mutation.type === 'attributes' && mutation.attributeName === 'class') {
                            if (img.classList.contains('active')) {
                                setTimeout(() => {
                                    handleSlideChange(index);
                                }, 50);
                            }
                        }
                    });
                });
                
                observer.observe(img, {
                    attributes: true,
                    attributeFilter: ['class']
                });
            });
        }
        
        // Method 2: Event listeners for swipe/touch events
        if (feedState.carousel) {
            const handleSwipeEnd = () => {
                setTimeout(() => {
                    const currentSlide = getCurrentSlideIndex();
                    if (currentSlide !== feedState.currentSlideIndex) {
                        handleSlideChange(currentSlide);
                    }
                }, 100);
            };
            
            feedState.carousel.addEventListener('touchend', handleSwipeEnd);
            feedState.carousel.addEventListener('mouseup', handleSwipeEnd);
        }
        
        // Method 3: Listen for dot clicks (direct navigation)
        const dots = document.querySelectorAll('.carousel-dot');
        dots.forEach((dot, index) => {
            dot.addEventListener('click', () => {
                setTimeout(() => {
                    handleSlideChange(index);
                }, 50);
            });
        });
        
        // Method 4: Polling as fallback (less frequent)
        setInterval(() => {
            if (!feedState.isTracking) return;
            
            const currentSlide = getCurrentSlideIndex();
            if (currentSlide !== feedState.currentSlideIndex) {
                handleSlideChange(currentSlide);
            }
        }, 1000); // Check every second as fallback
    }
    
    /**
     * Start tracking
     */
    function startTracking() {
        const carouselData = findFeedCarousel();
        if (!carouselData || !carouselData.images || carouselData.images.length === 0) {
            setTimeout(startTracking, 1000);
            return;
        }
        
        feedState.carousel = carouselData.carousel;
        feedState.images = carouselData.images;
        feedState.currentSlideIndex = getCurrentSlideIndex();
        feedState.slideStartTime = Date.now();
        feedState.isTracking = true;
        feedState.uniqueSlidesViewed.add(feedState.currentSlideIndex);
        
        console.log('MongoFeedCarouselTracker: Started tracking', feedState.images.length, 'slides');
        monitorSlides();
    }
    
    /**
     * Handle page unload
     */
    function handleUnload() {
        if (!feedState.isTracking) return;
        
        if (feedState.slideStartTime) {
            const dwellMs = Date.now() - feedState.slideStartTime;
            if (dwellMs > 0) {
                trackSlideDwell(feedState.currentSlideIndex, dwellMs);
            }
        }
        
        trackSummary();
    }
    
    // Prevent multiple initializations
    if (window.MongoFeedCarouselTrackerInitialized) {
        console.log('⏭️ [DEBUG] Feed Carousel Tracker already initialized, skipping');
    } else {
        window.MongoFeedCarouselTrackerInitialized = true;
        console.log('🚀 [DEBUG] Setting up Feed Carousel Tracker...');
        
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', () => {
                console.log('⏰ [DEBUG] DOMContentLoaded fired, starting tracking in 1500ms...');
                setTimeout(startTracking, 1500);
            });
        } else {
            console.log('⏰ [DEBUG] DOM already loaded, starting tracking in 1500ms...');
            setTimeout(startTracking, 1500);
        }
        
        window.addEventListener('beforeunload', handleUnload);
        window.addEventListener('pagehide', handleUnload);
        
        console.log('✅ [DEBUG] MongoFeedCarouselTracker: Loaded and initialized');
    }
    
})();

