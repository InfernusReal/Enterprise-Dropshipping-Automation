const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const AdblockerPlugin = require('puppeteer-extra-plugin-adblocker');
const cheerio = require('cheerio');
const UserAgent = require('user-agents');
const { v4: uuidv4 } = require('uuid');
const winston = require('winston');
const axios = require('axios');

// ðŸ”¥ CAPTCHA DESTROYER IMPORTS
const Captcha = require('2captcha');
const captchaSolver = new Captcha.Solver(process.env.TWOCAPTCHA_API_KEY || 'your-2captcha-api-key');

// Add stealth plugin to avoid detection
puppeteer.use(StealthPlugin());
puppeteer.use(AdblockerPlugin({ blockTrackers: true }));

class AliExpressScraper {
  constructor(options = {}) {
    const manualTimeoutSource = options.manualCaptchaTimeout ?? process.env.MANUAL_CAPTCHA_TIMEOUT_MS;
    const parsedManualTimeout = Number(manualTimeoutSource);
    const manualCaptchaTimeout = Number.isFinite(parsedManualTimeout) && parsedManualTimeout > 0
      ? parsedManualTimeout
      : 120000;

    const defaults = {
      headless: options.headless !== undefined ? options.headless : process.env.NODE_ENV === 'production',
      timeout: options.timeout || 30000,
      maxRetries: options.maxRetries || 3,
      delayBetweenRequests: options.delayBetweenRequests || 2000,
      proxyList: Array.isArray(options.proxyList) ? options.proxyList : [],
      maxConcurrentPages: options.maxConcurrentPages || 3,
      autoCaptchaSolve: options.autoCaptchaSolve !== undefined ? options.autoCaptchaSolve : true,
      allowManualCaptcha: options.allowManualCaptcha !== undefined ? options.allowManualCaptcha : true,
      manualCaptchaTimeout
    };

    this.options = { ...defaults, ...options };
    this.options.manualCaptchaTimeout = manualCaptchaTimeout;

    this.browser = null;
    this.pages = new Map();
    this.sessionPool = [];
    this.requestCount = 0;
    this.currentProxyIndex = 0;

    this.logger = winston.createLogger({
      level: 'info',
      format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.json()
      ),
      transports: [
        new winston.transports.File({ filename: '../../../logs/catalog-scraper.log' }),
        new winston.transports.Console()
      ]
    });
  }

  getNextProxy() {
    if (!this.options.proxyList.length) {
      return null;
    }

    const proxy = this.options.proxyList[this.currentProxyIndex];
    this.currentProxyIndex = (this.currentProxyIndex + 1) % this.options.proxyList.length;
    return proxy;
  }

  async initialize() {
    if (this.browser) {
      return this.browser;
    }

    const launchArgs = [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-accelerated-2d-canvas',
      '--no-first-run',
      '--no-zygote',
      '--disable-gpu',
      '--disable-web-security',
      '--disable-features=VizDisplayCompositor',
      '--disable-blink-features=AutomationControlled',
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      '--disable-field-trial-config',
      '--disable-hang-monitor',
      '--disable-ipc-flooding-protection',
      '--disable-popup-blocking',
      '--disable-prompt-on-repost',
      '--disable-sync',
      '--force-color-profile=srgb',
      '--metrics-recording-only',
      '--safebrowsing-disable-auto-update',
      '--enable-automation=false',
      '--password-store=basic',
      '--use-mock-keychain',
      '--window-size=1366,768'
    ];

    const userAgent = new UserAgent().toString();
    launchArgs.push(`--user-agent=${userAgent}`);

    const proxy = this.getNextProxy();
    if (proxy) {
      launchArgs.push(`--proxy-server=${proxy}`);
      this.logger.info(`Using proxy: ${proxy}`);
    }

    this.browser = await puppeteer.launch({
      headless: this.options.headless,
      timeout: this.options.timeout,
      args: launchArgs,
      ignoreDefaultArgs: ['--enable-automation'],
      ignoreHTTPSErrors: true,
      defaultViewport: null
    });

    return this.browser;
  }

  async applySuperStealth(page) {
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => false });

      window.navigator.chrome = {
        runtime: {}
      };

      const originalQuery = window.navigator.permissions.query;
      window.navigator.permissions.query = (parameters) => (
        parameters.name === 'notifications'
          ? Promise.resolve({ state: 'denied' })
          : originalQuery(parameters)
      );

      Object.defineProperty(navigator, 'plugins', {
        get: () => [1, 2, 3]
      });

      const getParameter = WebGLRenderingContext.prototype.getParameter;
      WebGLRenderingContext.prototype.getParameter = function(parameter) {
        if (parameter === 37445) {
          return 'Intel Inc.';
        }
        if (parameter === 37446) {
          return 'Intel Iris OpenGL Engine';
        }
        return getParameter.apply(this, [parameter]);
      };
    });
  }

/**
   * CAPTCHA DETECTION SYSTEM
   */
  async detectCaptcha(page, options = {}) {
    const silent = options.silent === true;
    try {
      // Check for robot verification text
      const robotCheck = await page.$x("//text()[contains(., 'We need to check if you are a robot')]");
      if (robotCheck.length > 0) {
        if (!silent) this.logger.warn('Robot verification prompt detected.');
        return { type: 'robot_check', detected: true };
      }

      // Check for slider captcha variants
      const sliderCaptcha = await page.$('.nc_wrapper, .header-captcha, .slider-container, .ui-slide-verification');
      if (sliderCaptcha) {
        if (!silent) this.logger.warn('Slider captcha detected (.nc_wrapper).');
        return { type: 'slider', detected: true, element: sliderCaptcha };
      }

      const baxiaSlider = await page.$('#baxia-dialog, #baxia-container, .baxia-container, .baxia-slider, .baxia-inner, [class*="baxia"]');
      if (baxiaSlider) {
        if (!silent) this.logger.warn('Slider captcha detected (Baxia container).');
        return { type: 'slider', detected: true, element: baxiaSlider };
      }

      // Check for image captcha
      const imageCaptcha = await page.$('.geetest_radar_tip, .geetest_panel, .geetest_widget');
      if (imageCaptcha) {
        if (!silent) this.logger.warn('Image captcha detected (geetest).');
        return { type: 'image', detected: true, element: imageCaptcha };
      }

      // Check for embedded captcha iframes
      const iframeCaptcha = await page.$('iframe[src*="captcha"], iframe[src*="acaptcha"], iframe[src*="aliyundun"], iframe[src*="verify"], iframe[src*="challenge"]');
      if (iframeCaptcha) {
        if (!silent) this.logger.warn('Captcha iframe detected.');
        return { type: 'iframe', detected: true, element: iframeCaptcha };
      }

      // Check for textual manual prompts
      const manualPrompt = await page.evaluate(() => {
        const bodyText = (document.body && document.body.innerText) ? document.body.innerText.toLowerCase() : '';
        const keywords = [
          'slide to verify',
          'drag the slider',
          'slide right to pass',
          'secure verification',
          'prove you are human',
          'security verification',
          'complete the security check',
          'security check',
          '滑动验证',
          '拖动滑块',
          '安全验证'
        ];
        return keywords.some(keyword => bodyText.includes(keyword));
      });
      if (manualPrompt) {
        if (!silent) this.logger.warn('Manual captcha prompt detected via page text.');
        return { type: 'manual_prompt', detected: true };
      }

      // Check for QR code
      const qrCode = await page.$('[alt*="QR"], .qrcode, .qr-container');
      if (qrCode) {
        if (!silent) this.logger.warn('QR code verification detected.');
        return { type: 'qr_code', detected: true, element: qrCode };
      }

      return { detected: false };

    } catch (error) {
      if (!silent) this.logger.error('Error detecting captcha:', error);
      return { detected: false, error };
    }
  }

/**
   * ðŸ§  CAPTCHA BYPASS SYSTEM
   */
  async bypassCaptcha(page, captchaInfo) {
    this.logger.info(`ðŸŽ¯ ATTEMPTING TO BYPASS ${captchaInfo.type.toUpperCase()} CAPTCHA`);
    
    try {
      switch (captchaInfo.type) {
        case 'slider': {
          if (this.options.autoCaptchaSolve) {
            const solved = await this.solveSliderCaptcha(page, captchaInfo.element);
            if (solved) {
              return true;
            }
          }
          
          this.logger.warn('Slider captcha still active, waiting for manual resolution...');
          return await this.waitForManualCaptchaResolution(page, 'slider');
        }
        
        case 'robot_check':
          return await this.handleRobotCheck(page);
          
        case 'image': {
          if (this.options.autoCaptchaSolve) {
            const solved = await this.solveImageCaptcha(page, captchaInfo.element);
            if (solved) {
              return true;
            }
          }
          
          this.logger.warn('Image captcha still active, waiting for manual resolution...');
          return await this.waitForManualCaptchaResolution(page, 'image');
        }
          
        case 'manual_prompt':
          this.logger.warn('Manual captcha prompt detected, waiting for human input...');
          return await this.waitForManualCaptchaResolution(page, 'manual_prompt');

        case 'iframe':
          this.logger.warn('Captcha iframe detected, waiting for manual resolution...');
          return await this.waitForManualCaptchaResolution(page, 'iframe');

        case 'qr_code':
          return await this.handleQRCode(page);
          
        default:
          this.logger.warn('Unknown captcha type, attempting refresh...');
          await page.reload({ waitUntil: 'networkidle2' });
          await this.randomWait(3000, 7000);
          return false;
      }
    } catch (error) {
      this.logger.error('Captcha bypass failed:', error);
      return false;
    }
  }

  /**
   * ðŸŽ¯ SOLVE SLIDER CAPTCHA
   */
  async solveSliderCaptcha(page, sliderElement) {
    try {
      const slider = await page.$('.nc_iconfont.btn_slide');
      if (!slider) return false;
      
      const sliderBox = await slider.boundingBox();
      const slideTrack = await page.$('.nc_scale');
      const trackBox = await slideTrack.boundingBox();
      
      // Calculate slide distance
      const slideDistance = trackBox.width - sliderBox.width - 10;
      
      // Human-like sliding motion
      await page.mouse.move(sliderBox.x + sliderBox.width / 2, sliderBox.y + sliderBox.height / 2);
      await page.mouse.down();
      
      // Slide with human-like movements
      const steps = 20;
      for (let i = 0; i <= steps; i++) {
        const x = sliderBox.x + (slideDistance * i / steps) + (Math.random() * 3 - 1.5);
        const y = sliderBox.y + sliderBox.height / 2 + (Math.random() * 2 - 1);
        await page.mouse.move(x, y);
        await this.randomWait(50, 100);
      }
      
      await page.mouse.up();
      await this.randomWait(2000, 4000);
      
      // Check if solved
      const success = await page.$('.nc_scale .nc_ok');
      if (success) {
        this.logger.info('âœ… SLIDER CAPTCHA SOLVED!');
        return true;
      }
      
      return false;
    } catch (error) {
      this.logger.error('Slider captcha solving failed:', error);
      return false;
    }
  }

  /**
   * ðŸ¤– HANDLE ROBOT CHECK
   */
  async handleRobotCheck(page) {
    if (this.options.allowManualCaptcha) {
      this.logger.warn('Robot verification detected. Waiting for manual resolution...');
      const resolved = await this.waitForManualCaptchaResolution(page, 'robot_check');
      if (resolved) {
        return true;
      }
    }

    this.logger.info('Handling robot check by rotating session...');

    if (this.browser) {
      try {
        await this.browser.close();
      } catch (error) {
        this.logger.warn('Failed to close browser while handling robot check:', error);
      }
      this.browser = null;
    }

    await this.randomWait(5000, 10000);
    await this.initialize();
    return false; // Indicates page needs to be reloaded
  }

  /**
   * ðŸ§  HUMAN-LIKE RANDOM WAIT
   */
  async randomWait(min, max) {
    const delay = Math.floor(Math.random() * (max - min + 1)) + min;
    await new Promise(resolve => setTimeout(resolve, delay));
  }

  async waitForManualCaptchaResolution(page, type) {
    if (!this.options.allowManualCaptcha) {
      return false;
    }

    const timeout = this.options.manualCaptchaTimeout;
    const timeoutSeconds = Math.floor(timeout / 1000);
    const startedAt = Date.now();
    let lastStatusLog = startedAt;
    let consecutiveAbsenceChecks = 0;

    this.logger.warn(`[MANUAL CAPTCHA] ${type} verification detected. Waiting for manual resolution (timeout ${timeoutSeconds}s).`);

    while (Date.now() - startedAt < timeout) {
      if (typeof page.isClosed === 'function' && page.isClosed()) {
        this.logger.warn('[MANUAL CAPTCHA] Page closed while waiting for manual captcha.');
        return false;
      }

      const stillPresent = await this.isCaptchaStillPresent(page);
      if (!stillPresent) {
        consecutiveAbsenceChecks += 1;
        if (consecutiveAbsenceChecks >= 2) {
          this.logger.info('[MANUAL CAPTCHA] Captcha cleared manually (confirmed).');
          await this.randomWait(1000, 2000);
          return true;
        }
      } else {
        consecutiveAbsenceChecks = 0;
      }

      const now = Date.now();
      if (now - lastStatusLog >= 10000) {
        const remaining = Math.max(0, timeoutSeconds - Math.floor((now - startedAt) / 1000));
        this.logger.info(`[MANUAL CAPTCHA] Still waiting for ${type} resolution... (~${remaining}s left)`);
        lastStatusLog = now;
      }

      await this.randomWait(1500, 2500);
    }

    this.logger.warn('[MANUAL CAPTCHA] Timed out waiting for manual captcha completion.');
    return false;
  }

  async isCaptchaStillPresent(page) {
    try {
      return await page.evaluate(() => {
        const hasSlider = Boolean(document.querySelector('.nc_wrapper, .header-captcha, .slider-container, .ui-slide-verification, #baxia-dialog, #baxia-container, .baxia-container, .baxia-slider, .baxia-inner, [class*=\"baxia\"]'));
        const hasGeetest = Boolean(document.querySelector('.geetest_panel, .geetest_radar_tip, .geetest_widget'));
        const hasIframe = Boolean(document.querySelector('iframe[src*=\"captcha\"], iframe[src*=\"acaptcha\"], iframe[src*=\"aliyundun\"], iframe[src*=\"verify\"], iframe[src*=\"challenge\"]'));
        const robotText = typeof document.body?.innerText === 'string'
          ? document.body.innerText.includes('We need to check if you are a robot')
          : false;
        const manualText = typeof document.body?.innerText === 'string'
          ? ['slide to verify', 'drag the slider', 'slide right to pass', 'secure verification', 'prove you are human', 'security verification', 'complete the security check', 'security check', '滑动验证', '拖动滑块', '安全验证']
              .some(keyword => document.body.innerText.toLowerCase().includes(keyword))
          : false;
        const hasQr = Boolean(document.querySelector('.checkcode-content, .checkcode-box, .qrcode, .qr-container, [alt*=\"QR\"]'));
        return hasSlider || hasGeetest || hasIframe || robotText || manualText || hasQr;
      });
    } catch (error) {
      this.logger.debug('[MANUAL CAPTCHA] Failed to inspect captcha state, assuming challenge still present.', {
        error: error?.message || error
      });
      return true;
    }
  }

  /**
   * ðŸ§  SOLVE IMAGE CAPTCHA WITH 2CAPTCHA
   */
  async solveImageCaptcha(page, captchaElement) {
    try {
      this.logger.info('ðŸ§  SENDING IMAGE CAPTCHA TO 2CAPTCHA AI...');
      
      // Screenshot the captcha
      const captchaImage = await captchaElement.screenshot({ encoding: 'base64' });
      
      // Send to 2captcha for solving
      const result = await captchaSolver.imageCaptcha({
        body: captchaImage,
        numeric: 0,
        minLength: 4,
        maxLength: 6,
        phrase: 0,
        caseSensitive: 0,
        calc: 0,
        lang: 'en'
      });
      
      if (result && result.data) {
        this.logger.info(`âœ… 2CAPTCHA SOLVED: ${result.data}`);
        
        // Find input field and enter solution
        const inputField = await page.$('input[type="text"]') || await page.$('.captcha-input');
        if (inputField) {
          await this.humanType(page, inputField, result.data);
          await this.randomWait(1000, 2000);
          
          // Submit the captcha
          const submitBtn = await page.$('.captcha-submit') || await page.$('button[type="submit"]');
          if (submitBtn) {
            await submitBtn.click();
            await this.randomWait(3000, 5000);
            return true;
          }
        }
      }
      
      return false;
    } catch (error) {
      this.logger.error('2Captcha solving failed:', error);
      return false;
    }
  }

  /**
   * ðŸ“± HANDLE QR CODE VERIFICATION
   */
  async handleQRCode(page) {
    this.logger.warn('QR code verification detected.');

    if (this.options.allowManualCaptcha) {
      const resolved = await this.waitForManualCaptchaResolution(page, 'qr_code');
      if (resolved) {
        return true;
      }
    }

    this.logger.warn('QR code still present - attempting to refresh challenge...');

    // Try refreshing to get a different challenge
    await page.reload({ waitUntil: 'networkidle2' });
    await this.randomWait(5000, 8000);

    // Check if we got a different type of verification
    const newCaptcha = await this.detectCaptcha(page);
    if (newCaptcha.detected && newCaptcha.type !== 'qr_code') {
      return await this.bypassCaptcha(page, newCaptcha);
    }

    // If still QR code, rotate to new session
    this.logger.info('QR code persistent after refresh - rotating session...');
    return await this.handleRobotCheck(page);
  }
  /**
   * âŒ¨ï¸ HUMAN-LIKE TYPING
   */
  async humanType(page, element, text) {
    await element.click();
    await this.randomWait(200, 500);
    
    for (const char of text) {
      await element.type(char);
      await this.randomWait(100, 300); // Human-like typing speed
    }
  }

  /**
   * ðŸŽ¯ MASTER NAVIGATION WITH CAPTCHA HANDLING
   */
  async navigateWithCaptchaBypass(page, url, maxRetries = 3) {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        this.logger.info(`ðŸš€ NAVIGATION ATTEMPT ${attempt}/${maxRetries}: ${url}`);
        
        // Navigate to the page
        await page.goto(url, { 
          waitUntil: 'networkidle2', 
          timeout: 30000 
        });
        
        await this.randomWait(2000, 4000);
        
        // Check for captcha
        const captchaInfo = await this.detectCaptcha(page);
        
        if (captchaInfo.detected) {
          this.logger.warn(`ðŸŽ¯ CAPTCHA DETECTED ON ATTEMPT ${attempt}: ${captchaInfo.type}`);
          
          const solved = await this.bypassCaptcha(page, captchaInfo);
          
          if (solved) {
            this.logger.info('âœ… CAPTCHA BYPASSED SUCCESSFULLY!');
            await this.randomWait(3000, 5000);
            return true;
          } else {
            this.logger.warn(`âŒ CAPTCHA BYPASS FAILED ON ATTEMPT ${attempt}`);
            if (attempt < maxRetries) {
              await this.randomWait(10000, 15000); // Longer wait between attempts
            }
          }
        } else {
          this.logger.info('âœ… NO CAPTCHA DETECTED - NAVIGATION SUCCESSFUL!');
          return true;
        }
        
      } catch (error) {
        this.logger.error(`Navigation attempt ${attempt} failed:`, error);
        if (attempt < maxRetries) {
          await this.randomWait(5000, 10000);
        }
      }
    }
    
    this.logger.error(`âŒ ALL NAVIGATION ATTEMPTS FAILED FOR: ${url}`);
    return false;
  }

  /**
   * ðŸš€ Create ULTRA STEALTH page with advanced anti-detection
   */
  async createStealthPage() {
    if (!this.browser) {
      await this.initialize();
    }

    const page = await this.browser.newPage();
    const pageId = uuidv4();
    
    // Apply super stealth to this page
    await this.applySuperStealth(page);
    
    // Set random user agent
    const userAgent = new UserAgent();
    await page.setUserAgent(userAgent.toString());
    
    // Set realistic viewport
    const viewports = [
      { width: 1366, height: 768 },
      { width: 1920, height: 1080 },
      { width: 1440, height: 900 },
      { width: 1536, height: 864 }
    ];
    const viewport = viewports[Math.floor(Math.random() * viewports.length)];
    await page.setViewport(viewport);
    
    // Set realistic timezone and locale
    await page.emulateTimezone('America/New_York');
    await page.setExtraHTTPHeaders({
      'Accept-Language': 'en-US,en;q=0.9',
      'Accept-Encoding': 'gzip, deflate, br',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
      'Cache-Control': 'no-cache',
      'Pragma': 'no-cache',
      'Sec-Fetch-Dest': 'document',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': 'none',
      'Upgrade-Insecure-Requests': '1'
    });
    
    // ðŸŽ¯ SMART RESOURCE BLOCKING - Don't block everything like a bot would
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      const resourceType = req.resourceType();
      const url = req.url();
      
      // Only block heavy resources that don't affect functionality
      if (resourceType === 'font' || 
          (resourceType === 'image' && !url.includes('captcha') && !url.includes('verify'))) {
        req.abort();
      } else {
        req.continue();
      }
    });
    
    // ðŸ§  HUMAN-LIKE BEHAVIOR SIMULATION
    await page.evaluateOnNewDocument(() => {
      // Randomize mouse movements
      const originalAddEventListener = EventTarget.prototype.addEventListener;
      EventTarget.prototype.addEventListener = function(type, listener, options) {
        if (type === 'mousemove') {
          const wrappedListener = function(e) {
            // Add small random delays to mouse events
            setTimeout(() => listener.call(this, e), Math.random() * 10);
          };
          return originalAddEventListener.call(this, type, wrappedListener, options);
        }
        return originalAddEventListener.call(this, type, listener, options);
      };
      
      // Simulate human-like focus behavior
      let focusCount = 0;
      const originalFocus = HTMLElement.prototype.focus;
      HTMLElement.prototype.focus = function() {
        focusCount++;
        // Add realistic delay between focus events
        setTimeout(() => originalFocus.call(this), Math.random() * 100 + 50);
      };
    });
    
    // Track page
    this.pages.set(pageId, {
      page,
      createdAt: new Date(),
      requestCount: 0,
      captchaAttempts: 0
    });
    
    this.logger.info(`ðŸš€ ULTRA STEALTH PAGE CREATED: ${pageId}`);
    return { page, pageId };
  }

  /**
   * Navigate to URL with retry logic and human-like behavior
   */
  async navigateWithRetry(page, url, retries = 0) {
    try {
      // Random delay before navigation
      await this.randomDelay(1000, 3000);
      
      this.logger.info(`Navigating to: ${url} (attempt ${retries + 1})`);
      
      await page.goto(url, {
        waitUntil: ['networkidle0', 'domcontentloaded'],
        timeout: this.options.timeout
      });
      
      // Wait for page to fully load
      await this.randomDelay(2000, 4000);
      
      // Check if page loaded successfully
      const title = await page.title();
      if (title.includes('Page Not Found') || title.includes('404')) {
        throw new Error('Page not found');
      }
      
      this.requestCount++;
      return true;
      
    } catch (error) {
      this.logger.error(`Navigation failed (attempt ${retries + 1}):`, error.message);
      
      if (retries < this.options.maxRetries) {
        await this.randomDelay(5000, 10000); // Wait longer between retries
        return this.navigateWithRetry(page, url, retries + 1);
      }
      
      throw error;
    }
  }

  /**
   * ðŸ”¥ CAPTCHA-RESISTANT PRODUCT SCRAPER
   */
  async scrapeProduct(productUrl) {
    const { page, pageId } = await this.createStealthPage();
    
    try {
      this.logger.info(`ðŸŽ¯ SCRAPING PRODUCT WITH CAPTCHA BYPASS: ${productUrl}`);
      
      // Use our new captcha-bypass navigation
      const navigationSuccess = await this.navigateWithCaptchaBypass(page, productUrl);
      
      if (!navigationSuccess) {
        throw new Error('Failed to navigate past captcha protection');
      }
      
      this.logger.info('âœ… SUCCESSFULLY BYPASSED PROTECTION - EXTRACTING DATA...');
      
      // Additional wait to ensure page is fully loaded
      await this.randomWait(3000, 5000);
      
      // Extract product data using multiple selectors (AliExpress changes layout frequently)
      const productData = await page.evaluate(() => {
        const getTextBySelectors = (selectors) => {
          for (const selector of selectors) {
            const element = document.querySelector(selector);
            if (element) return element.textContent.trim();
          }
          return null;
        };
        
        const getAttributeBySelectors = (selectors, attribute) => {
          for (const selector of selectors) {
            const element = document.querySelector(selector);
            if (element) return element.getAttribute(attribute);
          }
          return null;
        };
        
        // Product name selectors
        const nameSelectors = [
          'h1[data-pl="product-title"]',
          '.product-title-text',
          'h1.x-item-title-label',
          '.pdp-product-name'
        ];
        
        // Price selectors
        const priceSelectors = [
          '.notranslate[data-pl="product-price"]',
          '.product-price-current',
          '.uniform-banner-box-price',
          '.pdp-price'
        ];
        
        // Stock selectors
        const stockSelectors = [
          '[data-pl="quantity-info"]',
          '.product-quantity-info',
          '.quantity-info'
        ];
        
        // Rating selectors
        const ratingSelectors = [
          '[data-pl="product-star"]',
          '.product-reviewer-reviews',
          '.overview-rating-average'
        ];
        
        // Image selectors
        const imageSelectors = [
          '.images-view-item img',
          '.product-image img',
          '.magnifier-image img'
        ];
        
        // Seller selectors
        const sellerSelectors = [
          '[data-pl="store-name"]',
          '.store-name',
          '.shop-name'
        ];
        
        return {
          name: getTextBySelectors(nameSelectors),
          price: getTextBySelectors(priceSelectors),
          stock: getTextBySelectors(stockSelectors),
          rating: getTextBySelectors(ratingSelectors),
          imageUrl: getAttributeBySelectors(imageSelectors, 'src'),
          sellerName: getTextBySelectors(sellerSelectors),
          url: window.location.href
        };
      });
      
      // Process and clean the data
      const cleanedData = this.processProductData(productData);
      
      this.logger.info(`Successfully scraped product: ${cleanedData.name}`);
      
      return cleanedData;
      
    } catch (error) {
      this.logger.error(`Failed to scrape product ${productUrl}:`, error);
      throw error;
    } finally {
      await this.closePage(pageId);
    }
  }

  /**
   * Process and clean scraped product data
   */
  processProductData(rawData) {
    const processed = {
      id: uuidv4(),
      name: rawData.name || 'Unknown Product',
      price: this.parsePrice(rawData.price),
      stock: this.parseStock(rawData.stock),
      rating: this.parseRating(rawData.rating),
      imageUrl: rawData.imageUrl,
      sellerName: rawData.sellerName || 'Unknown Seller',
      url: rawData.url,
      scrapedAt: new Date().toISOString(),
      source: 'aliexpress'
    };
    
    // Generate SKU from URL
    const urlMatch = rawData.url.match(/\/(\d+)\.html/);
    processed.sku = urlMatch ? `ALI-${urlMatch[1]}` : `ALI-${processed.id.substring(0, 8)}`;
    
    return processed;
  }

  /**
   * Parse price from various formats
   */
  parsePrice(priceText) {
    if (!priceText) return 0;
    
    // Remove currency symbols and extract number
    const cleaned = priceText.replace(/[^\d.,]/g, '');
    const price = parseFloat(cleaned.replace(',', '.'));
    
    return isNaN(price) ? 0 : price;
  }

  /**
   * Parse stock information
   */
  parseStock(stockText) {
    if (!stockText) return 0;
    
    const match = stockText.match(/(\d+)/);
    return match ? parseInt(match[1]) : 0;
  }

  /**
   * Parse rating information
   */
  parseRating(ratingText) {
    if (!ratingText) return 0;
    
    const match = ratingText.match(/(\d+\.?\d*)/);
    return match ? parseFloat(match[1]) : 0;
  }

  /**
   * Search for products by keyword
   */
  async searchProducts(keyword, options = {}) {
    const { page, pageId } = await this.createStealthPage();
    
    try {
      const searchUrl = `https://www.aliexpress.com/w/wholesale-${encodeURIComponent(keyword)}.html`;
      await this.navigateWithRetry(page, searchUrl);
      
      // Extract product URLs from search results
      const productUrls = await page.evaluate(() => {
        const links = document.querySelectorAll('a[href*="/item/"]');
        return Array.from(links)
          .map(link => link.href)
          .filter(url => url.includes('/item/'))
          .slice(0, 20); // Limit to first 20 results
      });
      
      this.logger.info(`Found ${productUrls.length} products for keyword: ${keyword}`);
      
      return productUrls;
      
    } catch (error) {
      this.logger.error(`Failed to search for keyword ${keyword}:`, error);
      throw error;
    } finally {
      await this.closePage(pageId);
    }
  }

  /**
   * Random delay to mimic human behavior
   */
  async randomDelay(min = 1000, max = 3000) {
    const delay = Math.floor(Math.random() * (max - min + 1)) + min;
    await new Promise(resolve => setTimeout(resolve, delay));
  }

  /**
   * Close specific page
   */
  async closePage(pageId) {
    const pageInfo = this.pages.get(pageId);
    if (pageInfo) {
      await pageInfo.page.close();
      this.pages.delete(pageId);
      this.logger.info(`Closed page: ${pageId}`);
    }
  }

  /**
   * Close browser and cleanup
   */
  async close() {
    if (this.browser) {
      await this.browser.close();
      this.logger.info('Browser closed');
    }
    this.pages.clear();
  }

  /**
   * Get scraper statistics
   */
  getStats() {
    return {
      requestCount: this.requestCount,
      activePages: this.pages.size,
      currentProxy: this.options.proxyList[this.currentProxyIndex] || 'none',
      uptime: process.uptime()
    };
  }
}

module.exports = AliExpressScraper;









