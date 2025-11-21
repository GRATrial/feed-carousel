/**
 * MongoDB Tracker - Base Implementation
 * Sends tracking events to MongoDB via backend API
 * Works alongside or replaces GA4 tracking
 */

(function() {
    'use strict';
    
    // Configuration - Auto-detect API URL (works for localhost and Vercel)
    const getApiBaseUrl = () => {
        // If running on Vercel or production, use relative URLs
        if (window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
            return '/api';
        }
        // Local development
        return 'http://localhost:3000/api';
    };
    
    const API_BASE = getApiBaseUrl();
    const API_URL = `${API_BASE}/track`;
    const BATCH_API_URL = `${API_BASE}/track/batch`;
    const BATCH_SIZE = 10;
    const BATCH_INTERVAL = 5000; // 5 seconds
    const RETRY_DELAY = 1000; // 1 second
    const MAX_RETRIES = 3;
    
    // Global tracking state
    window.MongoTracker = {
        isInitialized: false,
        isInitializing: false,  // Prevent multiple simultaneous initializations
        participantId: null,
        studyType: null,
        sessionId: null,
        eventQueue: [],
        batchTimer: null,
        isCollectingPid: false  // Prevent multiple simultaneous PID prompts
    };
    
    /**
     * Get participant ID (from URL or prompt)
     * MongoDB-only tracking - no GA4 dependency
     */
    function getParticipantId() {
        // If we already have a participant ID, return it
        if (window.MongoTracker.participantId) {
            console.log('MongoTracker: Using existing participant ID:', window.MongoTracker.participantId);
            return window.MongoTracker.participantId;
        }
        
        // Check URL parameter first
        const urlParams = new URLSearchParams(window.location.search);
        const prolificFromUrl = urlParams.get('PROLIFIC_ID');
        
        if (prolificFromUrl) {
            console.log('MongoTracker: Using PROLIFIC_ID from URL:', prolificFromUrl);
            window.MongoTracker.participantId = prolificFromUrl;
            return prolificFromUrl;
        }
        
        // Prevent multiple simultaneous prompts
        if (window.MongoTracker.isCollectingPid) {
            console.log('MongoTracker: PID collection already in progress, waiting...');
            // Wait a bit and check again
            let attempts = 0;
            while (attempts < 20 && !window.MongoTracker.participantId) {
                attempts++;
                // Synchronous wait (not ideal but prevents multiple prompts)
                const start = Date.now();
                while (Date.now() - start < 100) {
                    // Busy wait
                }
            }
            // If still no ID after waiting, allow prompt
        }
        
        // Clear any stored ID to ensure fresh session
        try {
            localStorage.removeItem('mongo_participant_id');
        } catch (e) {
            // Fail silently
        }
        
        // Prompt for participant ID
        console.log('📢 [DEBUG] Prompting for participant ID...');
        console.log('👁️ [DEBUG] Page state before prompt:', {
            bodyExists: !!document.body,
            bodyDisplay: document.body ? window.getComputedStyle(document.body).display : 'N/A',
            bodyVisibility: document.body ? window.getComputedStyle(document.body).visibility : 'N/A',
            mainContentExists: !!document.querySelector('.main-content'),
            feedContainerExists: !!document.querySelector('.feed-container')
        });
        
        window.MongoTracker.isCollectingPid = true;
        
        let prolificId = null;
        while (!prolificId || prolificId.trim() === '') {
            console.log('💬 [DEBUG] Showing prompt dialog...');
            prolificId = prompt('⚠️ REQUIRED: Please enter your Participant ID to continue.\n\n(This cannot be skipped - press OK after entering your ID)');
            console.log('💬 [DEBUG] Prompt returned:', prolificId);
            
            if (prolificId === null) {
                console.log('⚠️ [DEBUG] User cancelled prompt, showing alert...');
                alert('❌ Participant ID is required to participate in this study.\n\nPlease enter your ID when prompted.');
                continue;
            }
            
            if (prolificId.trim() === '') {
                console.log('⚠️ [DEBUG] Empty PID entered, showing alert...');
                alert('❌ Please enter a valid Participant ID.\n\nEmpty entries are not allowed.');
                continue;
            }
            
            prolificId = prolificId.trim();
            console.log('✅ [DEBUG] User entered valid PROLIFIC_ID:', prolificId);
            break;
        }
        
        window.MongoTracker.isCollectingPid = false;
        window.MongoTracker.participantId = prolificId;
        
        console.log('🔍 [DEBUG] Page state after prompt:', {
            bodyExists: !!document.body,
            bodyDisplay: document.body ? window.getComputedStyle(document.body).display : 'N/A',
            bodyVisibility: document.body ? window.getComputedStyle(document.body).visibility : 'N/A',
            mainContentExists: !!document.querySelector('.main-content'),
            feedContainerExists: !!document.querySelector('.feed-container')
        });
        
        // Don't hide tap-to-start overlay here - let it work naturally
        // The overlay will be hidden when user clicks it
        console.log('✅ [DEBUG] PID collected, overlay will remain visible until user taps');
        
        // Ensure page remains visible after prompt
        console.log('🔧 [DEBUG] Ensuring page visibility after prompt...');
        if (document.body) {
            const beforeDisplay = window.getComputedStyle(document.body).display;
            const beforeVisibility = window.getComputedStyle(document.body).visibility;
            document.body.style.display = '';
            document.body.style.visibility = 'visible';
            document.body.style.opacity = '1';
            console.log('🔧 [DEBUG] Body styles updated:', {
                before: { display: beforeDisplay, visibility: beforeVisibility },
                after: { display: window.getComputedStyle(document.body).display, visibility: window.getComputedStyle(document.body).visibility }
            });
        }
        
        // Ensure main content is visible
        const mainContent = document.querySelector('.main-content') || document.querySelector('.feed-container');
        if (mainContent) {
            const beforeDisplay = window.getComputedStyle(mainContent).display;
            const beforeVisibility = window.getComputedStyle(mainContent).visibility;
            mainContent.style.display = '';
            mainContent.style.visibility = 'visible';
            console.log('🔧 [DEBUG] Main content styles updated:', {
                element: mainContent.className,
                before: { display: beforeDisplay, visibility: beforeVisibility },
                after: { display: window.getComputedStyle(mainContent).display, visibility: window.getComputedStyle(mainContent).visibility }
            });
        } else {
            console.log('⚠️ [DEBUG] Main content element not found!');
        }
        
        // Force a reflow to ensure styles are applied
        if (document.body) {
            document.body.offsetHeight; // Force reflow
            console.log('🔄 [DEBUG] Forced reflow');
        }
        
        // Don't store in localStorage - each session should be independent
        return prolificId;
    }
    
    /**
     * Generate session ID
     */
    function generateSessionId() {
        return 'session_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    }
    
    /**
     * Detect study type from URL or page
     */
    function detectStudyType() {
        const path = window.location.pathname;
        const hostname = window.location.hostname;
        
        if (path.includes('carousel') || path.includes('reel-carousel')) {
            return hostname.includes('feed') ? 'feed_carousel' : 'reel_carousel';
        } else if (path.includes('video') || path.includes('reel-video')) {
            return hostname.includes('feed') ? 'feed_video' : 'reel_video';
        }
        
        // Fallback: check page content or data attributes
        const studyTypeElement = document.querySelector('[data-study-type]');
        if (studyTypeElement) {
            return studyTypeElement.getAttribute('data-study-type');
        }
        
        return 'unknown';
    }
    
    /**
     * Send event to API
     */
    async function sendEvent(eventName, properties = {}) {
        const event = {
            event_name: eventName,
            participant_id: window.MongoTracker.participantId,
            study_type: window.MongoTracker.studyType,
            session_id: window.MongoTracker.sessionId,
            properties: properties,
            page_url: window.location.href,
            timestamp: new Date().toISOString()
        };
        
        // Add to queue for batch processing
        window.MongoTracker.eventQueue.push(event);
        
        // Try immediate send (non-blocking)
        try {
            const response = await fetch(API_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(event)
            });
            
            if (response.ok) {
                const result = await response.json();
                console.log('MongoTracker: Event tracked:', eventName, result);
                // Remove from queue if successfully sent
                const index = window.MongoTracker.eventQueue.indexOf(event);
                if (index > -1) {
                    window.MongoTracker.eventQueue.splice(index, 1);
                }
                return result;
            } else {
                console.warn('MongoTracker: Event tracking failed:', response.status);
                // Keep in queue for retry
            }
        } catch (error) {
            console.warn('MongoTracker: Event tracking error (will retry):', error);
            // Keep in queue for retry
        }
    }
    
    /**
     * Send batch of events
     */
    async function sendBatch() {
        if (window.MongoTracker.eventQueue.length === 0) {
            return;
        }
        
        const batch = window.MongoTracker.eventQueue.splice(0, BATCH_SIZE);
        
        try {
            const response = await fetch(BATCH_API_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ events: batch })
            });
            
            if (response.ok) {
                const result = await response.json();
                console.log('MongoTracker: Batch tracked:', result.inserted_count, 'events');
            } else {
                console.warn('MongoTracker: Batch tracking failed:', response.status);
                // Put events back in queue
                window.MongoTracker.eventQueue.unshift(...batch);
            }
        } catch (error) {
            console.warn('MongoTracker: Batch tracking error:', error);
            // Put events back in queue
            window.MongoTracker.eventQueue.unshift(...batch);
        }
    }
    
    /**
     * Initialize MongoDB tracker
     */
    function initialize(studyType = null) {
        console.log('🔍 [DEBUG] MongoTracker.initialize() called', {
            studyType,
            isInitialized: window.MongoTracker.isInitialized,
            isInitializing: window.MongoTracker.isInitializing,
            hasParticipantId: !!window.MongoTracker.participantId,
            bodyExists: !!document.body,
            bodyDisplay: document.body ? window.getComputedStyle(document.body).display : 'N/A'
        });
        
        // Prevent multiple simultaneous initializations
        if (window.MongoTracker.isInitialized) {
            console.log('⚠️ [DEBUG] MongoTracker: Already initialized, skipping');
            return;
        }
        
        // Prevent re-initialization if already in progress
        if (window.MongoTracker.isInitializing) {
            console.log('⚠️ [DEBUG] MongoTracker: Initialization already in progress, waiting...');
            return;
        }
        
        window.MongoTracker.isInitializing = true;
        console.log('🚀 [DEBUG] MongoTracker: Starting initialization...');
        
        // Check page visibility before prompt
        const checkPageVisibility = () => {
            const body = document.body;
            const mainContent = document.querySelector('.main-content') || document.querySelector('.feed-container');
            console.log('👁️ [DEBUG] Page visibility check:', {
                bodyExists: !!body,
                bodyDisplay: body ? window.getComputedStyle(body).display : 'N/A',
                bodyVisibility: body ? window.getComputedStyle(body).visibility : 'N/A',
                mainContentExists: !!mainContent,
                mainContentDisplay: mainContent ? window.getComputedStyle(mainContent).display : 'N/A',
                documentReadyState: document.readyState
            });
        };
        
        // Collect PID immediately (scripts are at end of body, so page should be rendered)
        console.log('⏰ [DEBUG] Collecting PID immediately...');
        checkPageVisibility();
        
        try {
            // Get participant ID (only if not already set)
            if (!window.MongoTracker.participantId) {
                console.log('📝 [DEBUG] No participant ID, calling getParticipantId()...');
                window.MongoTracker.participantId = getParticipantId();
                console.log('✅ [DEBUG] Participant ID collected:', window.MongoTracker.participantId);
            } else {
                console.log('ℹ️ [DEBUG] Using existing participant ID:', window.MongoTracker.participantId);
            }
            
            // Check visibility after PID collection
            checkPageVisibility();
            
            // Continue with initialization
            console.log('🔄 [DEBUG] Calling continueInitialization()...');
            continueInitialization(studyType);
            
            // Final visibility check
            setTimeout(() => {
                console.log('🔍 [DEBUG] Final visibility check after initialization');
                checkPageVisibility();
            }, 100);
        } catch (error) {
            console.error('❌ [DEBUG] MongoTracker: Initialization error:', error);
            console.error('❌ [DEBUG] Error stack:', error.stack);
            window.MongoTracker.isInitializing = false;
            // Ensure page stays visible even on error
            if (document.body) {
                document.body.style.display = '';
                document.body.style.visibility = '';
                console.log('🔧 [DEBUG] Restored body visibility after error');
            }
        }
    }
    
    /**
     * Continue initialization after participant ID is collected
     */
    function continueInitialization(studyType = null) {
        console.log('🔄 [DEBUG] continueInitialization() called', { studyType });
        
        // Ensure page is visible
        console.log('👁️ [DEBUG] Checking page visibility in continueInitialization...');
        if (document.body) {
            const beforeDisplay = window.getComputedStyle(document.body).display;
            const beforeVisibility = window.getComputedStyle(document.body).visibility;
            document.body.style.display = '';
            document.body.style.visibility = '';
            document.body.style.opacity = '1';
            console.log('🔧 [DEBUG] Body visibility ensured:', {
                before: { display: beforeDisplay, visibility: beforeVisibility },
                after: { display: window.getComputedStyle(document.body).display, visibility: window.getComputedStyle(document.body).visibility }
            });
        } else {
            console.error('❌ [DEBUG] document.body is null!');
        }
        
        // Detect or set study type
        window.MongoTracker.studyType = studyType || detectStudyType();
        console.log('📊 [DEBUG] Study type set to:', window.MongoTracker.studyType);
        
        // Generate session ID
        window.MongoTracker.sessionId = generateSessionId();
        console.log('🆔 [DEBUG] Session ID generated:', window.MongoTracker.sessionId);
        
        // Mark as initialized and clear initializing flag
        window.MongoTracker.isInitialized = true;
        window.MongoTracker.isInitializing = false;
        
        // Add class to body to trigger CSS rules
        document.body.classList.add('mongo-tracker-initialized');
        console.log('✅ [DEBUG] Initialization complete, body class added');
        
        // Final visibility check and fix
        console.log('🔍 [DEBUG] Final visibility check...');
        setTimeout(() => {
            // Don't hide overlays - let tap-to-start work naturally
            const overlays = document.querySelectorAll('.tap-to-start-overlay');
            
            const body = document.body;
            const mainContent = document.querySelector('.main-content');
            const feedContainer = document.querySelector('.feed-container');
            
            console.log('🔍 [DEBUG] Final check results:', {
                overlays: overlays.length,
                body: {
                    exists: !!body,
                    display: body ? window.getComputedStyle(body).display : 'N/A',
                    visibility: body ? window.getComputedStyle(body).visibility : 'N/A',
                    opacity: body ? window.getComputedStyle(body).opacity : 'N/A'
                },
                mainContent: {
                    exists: !!mainContent,
                    display: mainContent ? window.getComputedStyle(mainContent).display : 'N/A',
                    visibility: mainContent ? window.getComputedStyle(mainContent).visibility : 'N/A'
                },
                feedContainer: {
                    exists: !!feedContainer,
                    display: feedContainer ? window.getComputedStyle(feedContainer).display : 'N/A',
                    visibility: feedContainer ? window.getComputedStyle(feedContainer).visibility : 'N/A'
                }
            });
            
            // Force visibility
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
            
            console.log('✅ [DEBUG] Final visibility fix applied');
        }, 100);
        
        // Monitor for visibility changes and overlay appearances
        if (document.body) {
            const observer = new MutationObserver((mutations) => {
                mutations.forEach((mutation) => {
                    if (mutation.type === 'attributes' && mutation.attributeName === 'style') {
                        const target = mutation.target;
                        const display = window.getComputedStyle(target).display;
                        const visibility = window.getComputedStyle(target).visibility;
                        const opacity = window.getComputedStyle(target).opacity;
                        
                        // Don't auto-hide tap-to-start overlay - let user interact with it
                        // The overlay will be hidden naturally when clicked
                        
                        // Check if page elements are being hidden
                        if ((display === 'none' || visibility === 'hidden') && 
                            (target === document.body || target.classList.contains('main-content') || target.classList.contains('feed-container'))) {
                            console.warn('⚠️ [DEBUG] Page element hidden!', {
                                element: target.className || target.tagName,
                                display,
                                visibility
                            });
                            
                            // Restore visibility
                            target.style.display = '';
                            target.style.visibility = 'visible';
                            target.style.opacity = '1';
                            console.log('🔧 [DEBUG] Restored visibility for', target.className || target.tagName);
                        }
                    }
                    
                    // Monitor for new overlay elements being added
                    if (mutation.type === 'childList') {
                        mutation.addedNodes.forEach((node) => {
                            if (node.nodeType === 1 && node.classList && node.classList.contains('tap-to-start-overlay')) {
                                console.warn('⚠️ [DEBUG] New overlay element added! Hiding it...');
                                node.classList.add('hidden');
                                node.style.display = 'none';
                                node.style.visibility = 'hidden';
                                node.style.opacity = '0';
                                node.style.pointerEvents = 'none';
                            }
                        });
                    }
                });
            });
            
            observer.observe(document.body, {
                attributes: true,
                attributeFilter: ['style', 'class'],
                subtree: true,
                childList: true
            });
            
            console.log('👁️ [DEBUG] MutationObserver set up to monitor visibility and overlays');
        }
        
        // Start batch processing timer
        window.MongoTracker.batchTimer = setInterval(sendBatch, BATCH_INTERVAL);
        
        // Track page view
        sendEvent('page_view', {
            page_title: document.title,
            referrer: document.referrer || null
        });
        
        // Track session start
        sendEvent('session_start', {
            session_id: window.MongoTracker.sessionId
        });
        
        // Send queued events on page unload
        window.addEventListener('beforeunload', () => {
            // Send remaining events synchronously
            if (window.MongoTracker.eventQueue.length > 0) {
                // Use sendBeacon for reliability
                const events = window.MongoTracker.eventQueue;
                navigator.sendBeacon(BATCH_API_URL, JSON.stringify({ events: events }));
            }
        });
        
        console.log('MongoTracker: Initialized successfully');
        console.log('MongoTracker: Participant ID:', window.MongoTracker.participantId);
        console.log('MongoTracker: Study Type:', window.MongoTracker.studyType);
        console.log('MongoTracker: Session ID:', window.MongoTracker.sessionId);
    }
    
    /**
     * Track custom event
     */
    function track(eventName, properties = {}) {
        if (!window.MongoTracker.isInitialized) {
            console.warn('MongoTracker: Not initialized, initializing now...');
            initialize();
        }
        
        sendEvent(eventName, properties);
    }
    
    // Expose API
    window.MongoTracker.initialize = initialize;
    window.MongoTracker.track = track;
    
    // Auto-initialize when DOM is ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            // Don't auto-initialize - let each study initialize with its type
        });
    }
    
    console.log('MongoTracker: Base tracker loaded');
    
})();

