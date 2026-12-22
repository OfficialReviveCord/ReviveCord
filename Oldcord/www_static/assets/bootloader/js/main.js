import { Config } from './modules/config.js';
import { LOADING_QUOTES } from './modules/quotes.js';
import { ResourceLoader } from './modules/resource_loader.js';
import { shim } from './modules/shim.js';
import { utils } from './modules/utils.js';
import { patchWebRTC } from './modules/webrtc_compat.js';

class Bootloader {
  constructor() {
    this.loader = new ResourceLoader();
    window.__require = window.require;
    window.__OVERLAY__ = window.overlay !== null;
    window.assets_cdn_url = Config.assets_cdn_url;
    window.release_date = utils.getReleaseDate();
    this.release_date = window.release_date;
    this.originalBuild = null;
    this.localStorage = window.localStorage;
    this.oldplunger = null;

    this.originalChildren = [...document.body.children];
    this.setLoadingBackground();
    this.showRandomQuote();

    this.progressBar = document.getElementById('oldcord-loading-progress');
    this.progressInner = document.getElementById('oldcord-loading-progress-inner');
  }

  getYearFromRelease(release) {
    const year = release.split('_')[2];
    return year;
  }

  showRandomQuote() {
    const year = this.getYearFromRelease(this.release_date);
    const randomQuote = LOADING_QUOTES[Math.floor(Math.random() * LOADING_QUOTES.length)];
    const quoteText = randomQuote.text.replace(/\{year\}/g, year);

    document.getElementById('oldcord-loading-quote').textContent = quoteText;

    const submitter = document.getElementById('oldcord-loading-submitter');

    let submitterText = '';

    if (!randomQuote.submittedBy) {
      submitter.style.display = 'none';
      return;
    } else {
      submitter.style.display = 'block';
    }

    if (randomQuote.fromDiscord) {
      submitterText = `ORIGINALLY APPEARED ON <span>DISCORD</span> IN <span>${randomQuote.appearedIn}</span>`;
      submitterText += randomQuote.submittedBy === 'Discord' ? '' : '<br/>ORIGINALLY ';
    }

    if (randomQuote.submittedBy !== 'Discord') {
      submitterText += randomQuote.submittedVia
        ? `SUBMITTED BY <span>${randomQuote.submittedBy}</span> VIA <span>${randomQuote.submittedVia}</span>`
        : `SUBMITTED BY <span>${randomQuote.submittedBy}</span>`;
    }

    submitter.innerHTML = submitterText;
  }

  setLoadingText(text) {
    const loadingElement = document.getElementById('oldcord-loading-text');
    if (loadingElement) loadingElement.textContent = text;
  }

  setProgress(current, total, show = true) {
    if (show) {
      this.progressBar.classList.add('active');
      const percent = (current / total) * 100;
      this.progressInner.style.width = `${percent}%`;
    } else {
      this.progressBar.classList.remove('active');
    }
  }

  async initialize() {
    try {
      // Clean up invalid tokens
      const token = this.localStorage?.getItem('token');
      if (token === 'null' || token === 'undefined') {
        this.localStorage.removeItem('token');
      }

      window.oldcord = {};

      utils.loadLog('Build: ' + this.release_date);
      utils.loadLog('Loading instance config...');
      window.oldcord.config = await Config.load();
      document.title = window.oldcord.config.instance.name;

      // Load the mod immediately before loading Discord locally
      this.oldplunger =
        document.cookie.includes('oldplunger_enabled=true') &&
        (await import(`${location.protocol}//${window.location.host}/assets/oldplunger/index.js`));

      const envCheck = await this.checkEnvironment();
      if (envCheck.status === 'ready') {
        await this.loadApplication();
      }
    } catch (e) {
      utils.loadLog('Fatal error occurred. Please check the console.', 'error');
      throw e;
    }
  }

  async checkEnvironment() {
    if (window.DiscordNative && this.release_date === 'april_1_2018') {
      utils.loadLog('This build does not work on desktop client.', 'error');
      await utils.timer(3000);
      window.location.replace('/selector');
      return { status: 'fatal' };
    }

    this.checkLoginCompatibility();

    window.BetterDiscord = true;
    window.Firebug = { chrome: { isInitialized: false } };
    window.GLOBAL_ENV = window.oldcord.config.globalEnv;
    return { status: 'ready' };
  }

  checkLoginCompatibility() {
    let hasToken = false;
    try {
      hasToken = Boolean(window.localStorage?.getItem('token'));
    } catch {
      this.hadToken = false;
      return;
    }

    this.hadToken = hasToken;
    if (hasToken) return;

    const brokenBuilds = [
      'november_16_2017',
      'december_21_2017',
      'january_27_2018',
      'march_7_2018',
      'april_1_2018',
      'april_23_2018',
    ];

    const hasLoginIssues = brokenBuilds.includes(this.release_date);

    if (hasLoginIssues) {
      utils.loadLog(
        `Warning: Login issues detected in the build you're trying to use. Switching to February 25 2018 temporarily...`,
        'warning',
      );
      this.originalBuild = this.release_date;
      this.release_date = window.release_date = 'february_25_2018';
    }
  }

  startTokenMonitor() {
    utils.loadLog('Starting token monitor...', 'warning');

    // Workaround for Discord's monkey patching of localStorage
    const storageFrame = document.body.appendChild(document.createElement('iframe'));
    storageFrame.style.display = 'none';

    return setInterval(() => {
      try {
        const token = storageFrame.contentWindow.localStorage.getItem('token');
        if (token) {
          utils.loadLog('Token detected! Refreshing...', 'warning');
          location.reload();
        }
      } catch {
        //Just commenting to get rid of eslint
      }
    }, 1000);
  }

  async loadApplication() {
    // Set up chunk loading progress tracking first
    this.loader.onChunkProgress = (current, total, type) => {
      if (type === 'find') {
        this.setLoadingText(`CHECKING VALID CHUNKS (${current}/${total})`);
      } else if (type === 'load') {
        this.setLoadingText(`LOADING AND PATCHING CHUNKS (${current}/${total})`);
      }
      this.setProgress(current, total);
    };

    this.setLoadingText('DOWNLOADING APPLICATION');
    const html = await this.fetchAppHtml();

    const { head, body } = this.parseHtml(html);
    const [styleUrls, scriptUrls] = this.extractResourceUrls(head, body);

    const totalFiles = styleUrls.length + scriptUrls.length;
    let loadedFiles = 0;
    this.setLoadingText(`DOWNLOADING CSS AND JS FILES (0/${totalFiles})`);
    this.setProgress(0, totalFiles);

    const styles = await Promise.all(
      styleUrls.map(async (url) => {
        const result = await this.loader.loadCSS(url);
        loadedFiles++;
        this.setLoadingText(`DOWNLOADING CSS AND JS FILES (${loadedFiles}/${totalFiles})`);
        this.setProgress(loadedFiles, totalFiles);
        return result;
      }),
    );

    const scripts = [];
    for (const url of scriptUrls) {
      const result = await this.loader.loadScript(url);
      if (result) scripts.push(result);
      loadedFiles++;
      this.setLoadingText(`DOWNLOADING CSS AND JS FILES (${loadedFiles}/${totalFiles})`);
      this.setProgress(loadedFiles, totalFiles);
    }

    this.setupDOM(head, body, styles, scripts);
    this.setupEmailFreeInterface();

    this.oldplunger?.startPlugins?.('DOMContentLoaded');

    this.setupResourceInterceptor();

    shim();
    patchWebRTC();

    this.setProgress(0, 1, false);
    this.setLoadingText('READY');
    await utils.timer(1000);

    await this.executeScripts();
    await this.waitForMount();
    if (!this.hadToken) this.startTokenMonitor();
    this.startHeadCleanup();
  }

  setupEmailFreeInterface() {
    const emailDisabled = window.oldcord.config.instance.flags.includes('NO_EMAIL');

    const signupPasswordId = 'revivecord-signup-password';
    let chosenSignupPassword = '';
    const signupPassword = () =>
      document.getElementById(signupPasswordId)?.value || chosenSignupPassword;
    const isRegisterRequest = (url) => /\/auth\/register\/?(?:[?#]|$)/i.test(String(url));
    const addSignupPassword = (url, body) => {
      if (!isRegisterRequest(url)) return body;

      const password = signupPassword();
      if (!password) return body;

      if (body instanceof FormData) {
        if (!body.get('password')) body.set('password', password);
        return body;
      }

      if (body instanceof URLSearchParams) {
        if (!body.get('password')) body.set('password', password);
        return body;
      }

      if (typeof body !== 'string') return body;

      let payload;
      try {
        payload = JSON.parse(body);
      } catch (error) {
        console.error('Could not read the signup request to attach the chosen password.', error);
        return body;
      }

      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return body;
      if (typeof payload.password === 'string' && payload.password.length > 0) return body;

      return JSON.stringify({ ...payload, password });
    };

    const addProfilePictureControl = () => {
      const controlId = 'revivecord-profile-picture-control';
      const settingsRoot = [
        ...document.querySelectorAll(
          '[role="dialog"], [aria-modal="true"], [class*="settings"], [class*="Settings"], [class*="modal"], [class*="Modal"], [class*="sidebar-view"], [class*="content-region"], [class*="contentRegion"]',
        ),
      ]
        .filter(
          (element) =>
            element.getClientRects().length > 0 &&
            /user settings|my account|account settings|profile settings/i.test(
              element.innerText ?? '',
            ),
        )
        .sort((left, right) => (left.innerText?.length ?? 0) - (right.innerText?.length ?? 0))[0];
      const accountHeading = [
        ...(settingsRoot ?? document).querySelectorAll('h1, h2, h3, [role="heading"]'),
      ].find((heading) =>
        /my account|user settings|account settings|profile settings/i.test(
          heading.textContent ?? '',
        ),
      );
      const existingPanel = document.getElementById(controlId);
      if (
        existingPanel &&
        (settingsRoot?.contains(existingPanel) ||
          accountHeading?.parentElement?.contains(existingPanel))
      ) {
        return;
      }
      existingPanel?.remove();
      if (!settingsRoot && !accountHeading) return;

      const panel = document.createElement('section');
      panel.id = controlId;
      panel.style.setProperty('display', 'flex');
      panel.style.setProperty('align-items', 'center');
      panel.style.setProperty('gap', '12px');
      panel.style.setProperty('padding', '12px');
      panel.style.setProperty('margin', '12px 0');
      panel.style.setProperty('border-radius', '4px');
      panel.style.setProperty('background', 'rgba(0, 0, 0, 0.15)');

      const title = document.createElement('strong');
      title.textContent = 'Profile picture';

      const fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.accept = 'image/png,image/jpeg,image/gif,image/webp';
      fileInput.style.setProperty('max-width', '100%');

      const updateButton = document.createElement('button');
      updateButton.type = 'button';
      updateButton.textContent = 'Update picture';
      updateButton.disabled = true;
      updateButton.style.setProperty('padding', '6px 10px');
      updateButton.style.setProperty('cursor', 'pointer');

      const status = document.createElement('span');
      status.setAttribute('role', 'status');
      status.textContent = 'Choose a PNG, JPEG, GIF, or WebP image up to 5 MB.';

      let selectedFile;
      fileInput.addEventListener('change', () => {
        const file = fileInput.files?.[0];
        fileInput.value = '';
        selectedFile = undefined;
        updateButton.disabled = true;
        if (!file) return;

        if (!['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(file.type)) {
          status.textContent = 'Choose a PNG, JPEG, GIF, or WebP image.';
          return;
        }
        if (file.size > 5_000_000) {
          status.textContent = 'Choose an image smaller than 5 MB.';
          return;
        }

        selectedFile = file;
        updateButton.disabled = false;
        status.textContent = 'Image ready. Click Update picture to save it.';
      });

      updateButton.addEventListener('click', () => {
        const file = selectedFile;
        if (!file) {
          status.textContent = 'Choose an image first.';
          return;
        }

        updateButton.disabled = true;
        status.textContent = 'Reading image...';
        const reader = new FileReader();
        reader.onerror = () => {
          updateButton.disabled = false;
          status.textContent = 'The image could not be read.';
        };
        reader.onload = async () => {
          const token = localStorage.getItem('token');
          if (!token) {
            updateButton.disabled = false;
            status.textContent = 'Log in before changing your profile picture.';
            return;
          }

          if (typeof reader.result !== 'string' || !reader.result.startsWith('data:image/')) {
            updateButton.disabled = false;
            status.textContent = 'The selected file is not a supported image.';
            return;
          }

          status.textContent = 'Uploading image...';
          try {
            const response = await fetch(`${location.origin}/api/v6/users/@me`, {
              method: 'PATCH',
              headers: {
                authorization: token,
                'content-type': 'application/json',
              },
              body: JSON.stringify({ avatar: reader.result }),
            });

            if (!response.ok) {
              const error = await response.json().catch(() => null);
              status.textContent =
                error?.avatar ?? error?.message ?? `Upload failed (HTTP ${response.status}).`;
              updateButton.disabled = false;
              return;
            }

            selectedFile = undefined;
            status.textContent = 'Picture updated. Reloading...';
            window.setTimeout(() => location.reload(), 500);
          } catch (error) {
            status.textContent = `Upload failed: ${error instanceof Error ? error.message : String(error)}`;
            updateButton.disabled = false;
          }
        };
        reader.readAsDataURL(file);
      });

      panel.append(title, fileInput, updateButton, status);
      if (accountHeading) {
        accountHeading.after(panel);
      } else if (settingsRoot) {
        settingsRoot.append(panel);
      }
    };

    let settingsMenuOpenUntil = 0;

    const addClientLayoutControl = (isAccountSettings) => {
      const menuItemId = 'revivecord-client-layout-menu-item';
      const dialogId = 'revivecord-client-layout-dialog';
      const currentMenuItem = document.getElementById(menuItemId);
      if (currentMenuItem?.isConnected && document.getElementById(dialogId)?.isConnected) return;
      currentMenuItem?.remove();
      document.getElementById(dialogId)?.remove();

      if (!isAccountSettings && Date.now() > settingsMenuOpenUntil) return;

      const layouts = [
        { year: '2015', build: 'june_12_2015' },
        { year: '2016', build: 'december_22_2016' },
        { year: '2017', build: 'october_5_2017' },
        { year: '2018', build: 'february_25_2018' },
      ];

      const backdrop = document.createElement('div');
      backdrop.id = dialogId;
      backdrop.setAttribute('role', 'presentation');
      backdrop.style.cssText =
        'position:fixed;inset:0;z-index:2147483647;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.65);padding:24px;';

      const dialog = document.createElement('section');
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('aria-labelledby', `${dialogId}-title`);
      dialog.style.cssText =
        'display:flex;flex-direction:column;gap:16px;width:min(420px,100%);padding:24px;border-radius:8px;background:#36393f;color:#fff;font:14px sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.35);';

      const title = document.createElement('h2');
      title.id = `${dialogId}-title`;
      title.textContent = 'Layout';
      title.style.margin = '0';

      const description = document.createElement('p');
      description.textContent = 'Choose a client layout year.';
      description.style.margin = '0';

      const select = document.createElement('select');
      select.setAttribute('aria-label', 'Layout year');
      select.style.cssText =
        'padding:8px;background:#202225;color:#fff;border:1px solid #72767d;border-radius:4px;';
      for (const { year, build } of layouts) {
        const option = document.createElement('option');
        option.value = build;
        option.textContent = year;
        select.append(option);
      }
      const currentBuild = utils.getReleaseDate() ?? window.release_date;
      select.value = layouts.some(({ build }) => build === currentBuild)
        ? currentBuild
        : layouts[0].build;

      const actions = document.createElement('div');
      actions.style.cssText = 'display:flex;justify-content:flex-end;gap:8px;';

      const closeButton = document.createElement('button');
      closeButton.type = 'button';
      closeButton.textContent = 'Cancel';
      closeButton.style.cssText = 'padding:8px 12px;cursor:pointer;';

      const applyButton = document.createElement('button');
      applyButton.type = 'button';
      applyButton.textContent = 'Apply';
      applyButton.style.cssText = 'padding:8px 12px;cursor:pointer;';

      const status = document.createElement('span');
      status.setAttribute('role', 'status');
      status.textContent = '';

      const closeDialog = () => {
        backdrop.style.display = 'none';
      };
      const openDialog = (event) => {
        event.preventDefault();
        event.stopPropagation();
        backdrop.style.display = 'flex';
        select.focus();
      };

      closeButton.addEventListener('click', closeDialog);
      backdrop.addEventListener('click', (event) => {
        if (event.target === backdrop) closeDialog();
      });
      dialog.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') closeDialog();
      });

      applyButton.addEventListener('click', () => {
        const selectedLayout = layouts.find(({ build }) => build === select.value);
        if (!selectedLayout) {
          status.textContent = 'Choose a supported client year.';
          return;
        }

        if (selectedLayout.build === currentBuild) {
          status.textContent = `${selectedLayout.year} is already selected.`;
          return;
        }

        utils.setCookie('release_date', selectedLayout.build);
        status.textContent = `Switching to ${selectedLayout.year}...`;
        window.setTimeout(() => location.reload(), 250);
      });

      actions.append(closeButton, applyButton);
      dialog.append(title, description, select, status, actions);
      backdrop.append(dialog);

      const settingLabels =
        /^(my account|account|profile|user settings|account settings|profile settings|privacy(?: & safety)?|connections|appearance|text & images|voice & video|notifications|keybinds|language|authorized apps|activity privacy|games|overlay|streamer mode|security|devices|sessions|billing|accessibility|activity status)$/i;
      const menuSelector =
        'button, a, [role="button"], [role="tab"], [tabindex], [data-list-item-id], li, div';
      const getMenuLabel = (element) => {
        const candidates = [
          element.getAttribute('aria-label'),
          element.getAttribute('title'),
          element.innerText,
          element.childElementCount === 0 ? element.textContent : '',
        ];

        return candidates
          .map((candidate) => candidate?.trim() ?? '')
          .find((candidate) => settingLabels.test(candidate));
      };
      const menuEntries = [...document.querySelectorAll(menuSelector)].filter(
        (element) =>
          getMenuLabel(element) &&
          element.getClientRects().length > 0 &&
          !element.closest(`#${dialogId}`),
      );

      const menuReference = menuEntries.find((entry) =>
        /^(my account|account|profile|user settings|account settings|profile settings)$/i.test(
          getMenuLabel(entry) ?? '',
        ),
      );
      if (!menuReference) {
        const layoutButton = document.createElement('button');
        layoutButton.id = menuItemId;
        layoutButton.type = 'button';
        layoutButton.textContent = 'Layout';
        layoutButton.setAttribute('aria-haspopup', 'dialog');
        layoutButton.style.cssText = 'padding:8px 12px;margin:8px;cursor:pointer;';
        layoutButton.addEventListener('click', openDialog);

        const settingsPanel = [
          ...document.querySelectorAll(
            '[role="dialog"], [aria-modal="true"], [class*="settings"], [class*="Settings"], [class*="modal"], [class*="Modal"], [class*="sidebar-view"], [class*="content-region"], [class*="contentRegion"]',
          ),
        ]
          .filter(
            (element) =>
              element.getClientRects().length > 0 &&
              /settings|my account|profile/i.test(element.innerText ?? ''),
          )
          .sort((left, right) => (left.innerText?.length ?? 0) - (right.innerText?.length ?? 0))[0];
        const accountHeading = [
          ...(settingsPanel ?? document).querySelectorAll('h1, h2, h3, [role="heading"]'),
        ].find((heading) =>
          /my account|user settings|account settings|profile/i.test(heading.textContent ?? ''),
        );
        const settingsContent =
          settingsPanel ??
          document.querySelector('[role="main"]') ??
          document.querySelector('main') ??
          document.querySelector('#app-mount');
        if (accountHeading) {
          accountHeading.after(layoutButton);
        } else if (settingsContent) {
          settingsContent.prepend(layoutButton);
        } else {
          backdrop.remove();
          return;
        }

        document.body.append(backdrop);
        return;
      }

      const menuItem = menuReference.cloneNode(true);
      menuItem.id = menuItemId;
      menuItem.textContent = 'Layout';
      for (const className of [...menuItem.classList]) {
        if (/active|selected/i.test(className)) menuItem.classList.remove(className);
      }
      menuItem.removeAttribute('href');
      menuItem.removeAttribute('aria-current');
      menuItem.removeAttribute('aria-selected');
      menuItem.removeAttribute('disabled');
      if (menuItem instanceof HTMLButtonElement) menuItem.disabled = false;
      if (!menuItem.getAttribute('role')) menuItem.setAttribute('role', 'button');
      if (!menuItem.hasAttribute('tabindex')) menuItem.setAttribute('tabindex', '0');
      menuItem.setAttribute('aria-label', 'Layout');
      menuItem.setAttribute('aria-haspopup', 'dialog');
      menuItem.style.setProperty('cursor', 'pointer');
      menuItem.addEventListener('click', openDialog);
      menuItem.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') openDialog(event);
      });

      if (menuReference.nextSibling) {
        menuReference.parentNode.insertBefore(menuItem, menuReference.nextSibling);
      } else {
        menuReference.parentNode.append(menuItem);
      }
      document.body.append(backdrop);
    };

    const originalFetch = window.fetch;
    window.fetch = function (input, init) {
      const url = typeof input === 'string' ? input : input?.url;
      if (init?.body !== undefined) {
        const body = addSignupPassword(url, init.body);
        if (body !== init.body) init = { ...init, body };
      } else if (input instanceof Request && isRegisterRequest(url)) {
        return input
          .clone()
          .text()
          .then((body) => {
            const updatedBody = addSignupPassword(url, body);
            const request =
              updatedBody === body ? input : new Request(input, { body: updatedBody });
            return originalFetch.call(this, request, init);
          });
      }

      return originalFetch.call(this, input, init);
    };

    const originalXhrOpen = XMLHttpRequest.prototype.open;
    const originalXhrSend = XMLHttpRequest.prototype.send;
    const xhrUrls = new WeakMap();
    XMLHttpRequest.prototype.open = function (method, url, ...args) {
      xhrUrls.set(this, url);
      return originalXhrOpen.call(this, method, url, ...args);
    };
    XMLHttpRequest.prototype.send = function (body) {
      return originalXhrSend.call(this, addSignupPassword(xhrUrls.get(this), body));
    };

    const hideEmailFields = () => {
      const route = `${location.pathname}${location.search}${location.hash}`.toLowerCase();
      const forms = [...document.querySelectorAll('form')];
      const registerLabel = /register|sign.?up|create(?:\s+\w+){0,2}\s+account/i;
      const registerForm = forms.find((form) => {
        const submitLabels = [
          ...form.querySelectorAll('button, [role="button"], input[type="submit"]'),
        ]
          .map((control) => control.value || control.textContent || '')
          .join(' ');
        const heading = form.querySelector('h1, h2, h3, [role="heading"]')?.textContent ?? '';
        return registerLabel.test(submitLabels) || registerLabel.test(heading);
      });
      const hasRegisterHeading = [
        ...document.querySelectorAll('h1, h2, h3, [role="heading"]'),
      ].some((heading) => registerLabel.test(heading.textContent ?? ''));
      const routeIsRegistration = /register|sign.?up|create-account/.test(route);
      const isRegistration = routeIsRegistration || !!registerForm || hasRegisterHeading;
      const loginLabel = /log[\s-]?in|sign[\s-]?in/i;
      const isLogin =
        /login|sign.?in/.test(route) ||
        forms.some((form) => loginLabel.test(form.textContent ?? '')) ||
        [...document.querySelectorAll('h1, h2, h3, [role="heading"]')].some((heading) =>
          loginLabel.test(heading.textContent ?? ''),
        );
      const friendRequestForm = forms.find((form) =>
        /add friend|send friend request/i.test(form.textContent ?? ''),
      );
      const friendRequestHeading = [
        ...document.querySelectorAll('h1, h2, h3, [role="heading"]'),
      ].find((heading) => /add friend|send friend request/i.test(heading.textContent ?? ''));
      const isFriendRequest = Boolean(friendRequestForm || friendRequestHeading);
      const accountSettingsLabel =
        /my account|user settings|account settings|profile settings|account|profile|connections/i;
      const hasAccountHeading = [...document.querySelectorAll('h1, h2, h3, [role="heading"]')].some(
        (heading) => accountSettingsLabel.test(heading.textContent ?? ''),
      );
      const hasVisibleAccountTab = [
        ...document.querySelectorAll('button, a, [role="tab"], [role="button"]'),
      ].some(
        (element) =>
          /^(my account|user settings|account settings|account|profile)$/i.test(
            element.textContent?.trim() ?? '',
          ) && element.getClientRects().length > 0,
      );
      const hasSelectedAccountTab = [
        ...document.querySelectorAll('button, a, [role="tab"], [role="button"]'),
      ].some(
        (element) =>
          accountSettingsLabel.test(element.textContent ?? '') &&
          (element.getAttribute('aria-selected') === 'true' ||
            element.getAttribute('aria-current') === 'page' ||
            /\b(active|selected)\b/i.test(element.getAttribute('class') ?? '')),
      );
      const visibleText = document.body?.innerText ?? '';
      const hasAccountSettingsText = visibleText
        .split('\n')
        .some((line) =>
          /^(my account|user settings|account settings|profile settings|account|profile)$/i.test(
            line.trim(),
          ),
        );
      const hasSettingsNavigation =
        /\bsettings\b/i.test(visibleText) &&
        /\b(my account|account|profile|privacy|connections|appearance|notifications)\b/i.test(
          visibleText,
        );
      const hasSettingsDialog = [
        ...document.querySelectorAll('[role="dialog"], [aria-modal="true"]'),
      ].some(
        (dialog) =>
          dialog.getClientRects().length > 0 &&
          /\bsettings\b/i.test(dialog.innerText ?? '') &&
          /\b(account|profile|privacy|connections|appearance)\b/i.test(dialog.innerText ?? ''),
      );
      const isAccountSettings =
        /settings|connections|account|profile/.test(route) ||
        hasAccountHeading ||
        hasVisibleAccountTab ||
        hasSelectedAccountTab ||
        hasAccountSettingsText ||
        hasSettingsNavigation ||
        hasSettingsDialog;

      addClientLayoutControl(isAccountSettings || Date.now() < settingsMenuOpenUntil);

      if (!isAccountSettings) {
        document.getElementById('revivecord-profile-picture-control')?.remove();
      }

      if (!emailDisabled) return;

      for (const action of document.querySelectorAll('button, a, [role="button"]')) {
        const label = (action.innerText || action.textContent || '').replace(/\s+/g, ' ').trim();
        if (
          /^(?:claim(?: your)? account|claim (?:this )?account(?:\s*[-:]\s*email lost)?|forgot (?:your )?e-?mail(?: address)?|(?:lost|forgot) access to (?:your )?e-?mail|e-?mail (?:lost|forgot)|recover (?:your )?e-?mail)(?:[?.!]*)$/i.test(
            label,
          )
        ) {
          action.style.setProperty('display', 'none', 'important');
        }
      }

      if (!isRegistration && !isLogin && !isFriendRequest) {
        const emailInputs = document.querySelectorAll(
          'input[type="email"], input[name*="email" i], input[id*="email" i], input[autocomplete*="email" i], input[placeholder*="email" i]',
        );

        for (const input of emailInputs) {
          let field = input;
          for (let depth = 0; depth < 5; depth++) {
            const parent = field.parentElement;
            if (
              !parent ||
              parent === document.body ||
              parent.tagName === 'FORM' ||
              parent.querySelectorAll('input, textarea, select').length > 1
            ) {
              break;
            }
            field = parent;
          }
          field.style.setProperty('display', 'none', 'important');
        }

        for (const label of document.querySelectorAll('label, legend')) {
          if (/^\s*e-?mail(?: address)?\s*$/i.test(label.textContent ?? '')) {
            label.style.setProperty('display', 'none', 'important');
          }
        }

        for (const action of document.querySelectorAll('button, a, [role="button"]')) {
          if (
            /^(e-?mail(?: address)?|(connect|change|verify|add|edit|unlink|remove|delete|resend)\s+(e-?mail|gmail|google)(\s+(account|address))?)$/i.test(
              action.textContent?.trim() ?? '',
            )
          ) {
            action.style.setProperty('display', 'none', 'important');
          }
        }
      }

      if (!isRegistration && !isLogin && !isAccountSettings && !isFriendRequest) return;

      const registrationForm =
        registerForm ??
        (isRegistration ? (forms.find((form) => form.querySelector('input')) ?? forms[0]) : null);
      const inputs = document.querySelectorAll(
        'input[type="email"], input[name*="email" i], input[id*="email" i], input[autocomplete*="email" i], input[placeholder*="email" i]',
      );

      if (isFriendRequest) {
        const friendInputs =
          friendRequestForm?.querySelectorAll('input') ??
          friendRequestHeading?.closest('[role="dialog"]')?.querySelectorAll('input');
        for (const input of friendInputs ?? []) {
          if (
            input.type === 'email' ||
            /email/i.test(`${input.name} ${input.id} ${input.placeholder}`) ||
            [...(input.labels ?? [])].some((label) => /email/i.test(label.textContent ?? ''))
          ) {
            input.type = 'text';
            input.autocomplete = 'off';
            input.placeholder = 'Username#1234';
            input.labels?.forEach((label) => {
              if (/email/i.test(label.textContent ?? '')) label.textContent = 'Username#1234';
            });
          }
        }
      }

      if (isRegistration && !document.getElementById(signupPasswordId)) {
        const formInputs = registrationForm
          ? [...registrationForm.querySelectorAll('input')]
          : [...document.querySelectorAll('input')];
        const emailInput =
          [...inputs].find((input) => !registrationForm || input.form === registrationForm) ??
          formInputs.find((input) => input.type !== 'password' && input.type !== 'hidden');
        const usernameInput = formInputs.find((input) =>
          /user.?name/i.test(
            `${input.name} ${input.id} ${input.autocomplete} ${input.placeholder}`,
          ),
        );
        const insertionInput = usernameInput ?? emailInput;
        const hasPasswordInput = registrationForm
          ? registrationForm.querySelector('input[type="password"]')
          : document.querySelector('input[type="password"]');

        if (insertionInput && !hasPasswordInput) {
          let field = insertionInput;
          for (let depth = 0; depth < 5; depth++) {
            const parent = field.parentElement;
            if (
              !parent ||
              parent.tagName === 'FORM' ||
              parent.querySelectorAll('input, textarea, select').length > 1
            ) {
              break;
            }
            field = parent;
          }

          const wrapper = document.createElement('div');
          wrapper.className = field.className;
          wrapper.style.setProperty('margin-bottom', '16px');

          const label = document.createElement('label');
          label.htmlFor = signupPasswordId;
          label.textContent = 'Set password';
          label.className = insertionInput.labels?.[0]?.className ?? '';

          const passwordInput = document.createElement('input');
          passwordInput.id = signupPasswordId;
          passwordInput.name = 'password';
          passwordInput.type = 'password';
          passwordInput.className = insertionInput.className;
          passwordInput.placeholder = 'Set password';
          passwordInput.autocomplete = 'new-password';
          passwordInput.required = true;
          passwordInput.setAttribute('aria-label', 'Set password');
          passwordInput.value = chosenSignupPassword;
          passwordInput.addEventListener('input', () => {
            chosenSignupPassword = passwordInput.value;
          });

          wrapper.append(label, passwordInput);
          field.before(wrapper);
        }
      }

      for (const input of inputs) {
        if (isFriendRequest) continue;

        if (isLogin && !isRegistration) {
          input.type = 'text';
          input.autocomplete = 'username';
          if (/email/i.test(input.placeholder)) input.placeholder = 'Username or username#tag';
          input.labels?.forEach((label) => {
            if (/^\s*e-?mail(?: address)?\s*$/i.test(label.textContent ?? '')) {
              label.textContent = 'Username or tag';
            }
          });
          continue;
        }

        if (isRegistration && !input.value) {
          const valueSetter = Object.getOwnPropertyDescriptor(
            HTMLInputElement.prototype,
            'value',
          )?.set;
          valueSetter?.call(input, 'revivecord@local.invalid');
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
        }

        input.required = false;
        input.autocomplete = 'off';

        let field = input;
        for (let depth = 0; depth < 5; depth++) {
          const parent = field.parentElement;
          if (
            !parent ||
            parent.tagName === 'FORM' ||
            parent.querySelectorAll('input, textarea, select').length > 1
          ) {
            break;
          }
          field = parent;
        }

        field.style.setProperty('display', 'none', 'important');
        input.labels?.forEach((label) => label.style.setProperty('display', 'none', 'important'));
        input.closest('label')?.style.setProperty('display', 'none', 'important');
      }

      if (isAccountSettings) {
        addProfilePictureControl();

        for (const label of document.querySelectorAll('label, legend')) {
          if (/^\s*e-?mail(?: address)?\s*$/i.test(label.textContent ?? '')) {
            label.style.setProperty('display', 'none', 'important');
          }
        }

        for (const action of document.querySelectorAll('button, a, [role="button"]')) {
          const label = action.textContent?.trim() ?? '';
          if (
            /^(connect|change|verify|add|edit|unlink|remove|delete|resend)\s+(e-?mail|gmail|google)(\s+(account|address))?$/i.test(
              label,
            )
          ) {
            action.style.setProperty('display', 'none', 'important');
          }
        }
      }
    };

    document.addEventListener(
      'click',
      (event) => {
        if (!(event.target instanceof Element)) return;

        let trigger = event.target;
        while (trigger instanceof Element) {
          const label = (
            trigger.getAttribute('aria-label') ??
            trigger.getAttribute('title') ??
            trigger.innerText ??
            trigger.textContent ??
            ''
          )
            .replace(/\s+/g, ' ')
            .trim();

          if (/\bsettings\b/i.test(label) && label.length <= 80) break;
          trigger = trigger.parentElement;
        }
        if (!(trigger instanceof Element)) return;

        settingsMenuOpenUntil = Date.now() + 2000;
        window.setTimeout(hideEmailFields, 100);
        window.setTimeout(hideEmailFields, 400);
        window.setTimeout(hideEmailFields, 900);
      },
      true,
    );

    const observer = new MutationObserver(hideEmailFields);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    hideEmailFields();
  }

  extractResourceUrls(head, body) {
    const getUrls = (regex) =>
      [...(head + body).matchAll(regex)].map((m) => m[1]).filter((url) => url.startsWith('/'));

    const styleUrls = getUrls(/<link[^>]+href="([^"]+)"[^>]*>/g).filter(
      (url) => !url.endsWith('.ico'),
    );
    const scriptUrls = getUrls(/<script[^>]+src="([^"]+)"[^>]*>/g);

    return [styleUrls, scriptUrls];
  }

  setupDOM(head, body, styles, scripts) {
    this.currentHead = head;
    this.currentBody = body;

    const headFragment = document.createDocumentFragment();
    const bodyFragment = document.createDocumentFragment();

    const tempHead = document.createElement('div');
    tempHead.innerHTML = head;

    const tempBody = document.createElement('div');
    tempBody.innerHTML = body;

    const styleMap = new Map(styles.map((s) => [s.url, s.blob]));
    const scriptMap = new Map(scripts.map((s) => [s.url, s.blob]));

    const processNodes = (sourceElement, targetFragment) => {
      for (const node of [...sourceElement.childNodes]) {
        if (node.nodeType !== Node.ELEMENT_NODE) {
          targetFragment.appendChild(node.cloneNode(true));
          continue;
        }

        const elem = node;

        if (elem.hasAttribute('integrity')) {
          elem.removeAttribute('integrity');
        }

        if (elem.tagName === 'SCRIPT' && !elem.hasAttribute('src')) {
          const newScript = document.createElement('script');

          newScript.textContent = elem.textContent;

          for (const attr of elem.attributes) {
            newScript.setAttribute(attr.name, attr.value);
          }

          targetFragment.appendChild(newScript);
          continue;
        }

        if (elem.tagName === 'SCRIPT' && elem.hasAttribute('src')) {
          const src = elem.getAttribute('src');
          const blob = Array.from(scriptMap.keys()).find((url) => url.includes(src));
          if (blob) {
            elem.src = scriptMap.get(blob);
          }
        }

        if (elem.tagName === 'LINK' && elem.rel === 'stylesheet') {
          const href = elem.getAttribute('href');
          const blob = Array.from(styleMap.keys()).find((url) => url.includes(href));
          if (blob) {
            elem.href = styleMap.get(blob);
          }
        }

        targetFragment.appendChild(elem.cloneNode(true));
      }
    };

    processNodes(tempHead, headFragment);
    processNodes(tempBody, bodyFragment);

    document.head.appendChild(headFragment);
    document.body.appendChild(bodyFragment);
  }

  async waitForMount() {
    await new Promise((resolve) => {
      const check = setInterval(() => {
        const mount = document.getElementById('app-mount');
        if (mount?.children.length) {
          clearInterval(check);

          this.originalChildren.forEach((child) => child.remove());

          const loadingCss = document.querySelector('link[href*="loading.css"]');
          loadingCss?.remove();
          resolve();
        }
      }, 100);
    });
  }

  startHeadCleanup() {
    setInterval(() => {
      const seen = new Set();
      document.head.querySelectorAll('link, script').forEach((element) => {
        const attrs = Array.from(element.attributes)
          .map((attr) => `${attr.name}=${attr.value}`)
          .sort()
          .join('|');

        if (seen.has(attrs)) {
          element.remove();
        } else {
          seen.add(attrs);
        }
      });
    }, 1000);
  }

  async fetchAppHtml() {
    utils.loadLog('Downloading client files...');
    let html;
    try {
      if (window.location.href.includes('/developers')) {
        let dev_year = this.release_date.split('_')[2];

        if (isNaN(parseInt(dev_year)) || parseInt(dev_year) <= 2017 || parseInt(dev_year) > 2019) {
          dev_year = '2018';
        }

        html = await (
          await fetch(`${window.assets_cdn_url}/assets/clients/developers_${dev_year}/app.html`)
        ).text();
      } else
        html = await (
          await fetch(`${window.assets_cdn_url}/assets/clients/${this.release_date}/app.html`)
        ).text();
    } catch (e) {
      utils.loadLog('Fatal error occurred. Please check the console.', 'error');
      throw e;
    }
    return html;
  }

  parseHtml(html) {
    // Remove GLOBAL_ENV scripts
    html = html.replace(/<script(\s[^>]*)?>\s*window\.GLOBAL_ENV\s*=[\s\S]*?<\/script>/g, '');

    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    return { head: doc.head.innerHTML, body: doc.body.innerHTML };
  }

  async executeScripts() {
    const scriptElements = [...document.getElementsByTagName('script')].filter((script) =>
      script.src.startsWith('blob:'),
    );

    for (const scriptElem of scriptElements) {
      await new Promise((resolve, reject) => {
        const blobUrl = scriptElem.src;
        const newScript = document.createElement('script');

        // Preserve attribute order by getting the original element's outerHTML
        const originalAttrs =
          scriptElem.outerHTML
            .match(/<script([^>]*)>/i)[1]
            .match(/\s+(?:[a-zA-Z-]+(?:=(?:"[^"]*"|'[^']*'|[^"'\s]+))?)/g) || [];

        originalAttrs.forEach((attr) => {
          const [name, value] = attr.trim().split('=');
          const attrValue = value ? value.replace(/['"]/g, '') : '';

          if (name.toLowerCase() === 'integrity') return;

          newScript.setAttribute(name, name === 'src' ? blobUrl : attrValue);
        });

        const appendTarget = scriptElem.closest('head') ? document.head : document.body;

        newScript.onload = () => {
          URL.revokeObjectURL(blobUrl);
          resolve();
        };
        newScript.onerror = reject;

        const nextSibling = scriptElem.nextSibling;
        scriptElem.remove();
        if (nextSibling) {
          appendTarget.insertBefore(newScript, nextSibling);
        } else {
          appendTarget.appendChild(newScript);
        }
      });
    }
  }

  isAfterBuild(currentBuild, compareBuild) {
    const parseDate = (build) => {
      const [month, day, year] = build.split('_');
      const months = {
        january: 0,
        february: 1,
        march: 2,
        april: 3,
        may: 4,
        june: 5,
        july: 6,
        august: 7,
        september: 8,
        october: 9,
        november: 10,
        december: 11,
      };
      return new Date(year, months[month], parseInt(day));
    };

    return parseDate(currentBuild) > parseDate(compareBuild);
  }

  setLoadingBackground() {
    const container = document.getElementById('oldcord-loading-container');
    if (container && this.isAfterBuild(this.release_date, 'october_5_2017')) {
      setTimeout(() => container.classList.add('new-bg'), 50);
    }
  }

  setupResourceInterceptor() {
    this.loader.setupInterceptors();
  }
}

utils.loadLog('Initializing bootloader...');
new Bootloader().initialize().catch(console.error);
