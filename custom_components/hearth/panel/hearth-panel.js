// Hearth in the menu of Home Assistant: Hearth's own screens in a frame, passed
// on by proxy.py. Home Assistant gives this element `hass`, `narrow`, `route`
// and `panel`, and lets it care for the edges of the phone itself.

const UI = '/api/hearth/ui';
const TRY_AGAIN_MS = 5000;

const PAGE = `
<style>
  :host {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    height: 100vh;
    height: 100dvh;
    padding: var(--safe-area-inset-top, 0px)
      var(--safe-area-content-inset-right, var(--safe-area-inset-right, 0px))
      var(--safe-area-inset-bottom, 0px)
      var(--safe-area-content-inset-left, var(--safe-area-inset-left, 0px));
    background: var(--primary-background-color);
  }
  header {
    display: flex;
    align-items: center;
    flex: none;
    height: 44px;
    font: 500 17px/1 var(--ha-font-family-body, sans-serif);
  }
  header[hidden] { display: none; }
  button {
    width: 48px;
    height: 44px;
    padding: 10px 12px;
    border: 0;
    background: none;
    color: inherit;
    cursor: pointer;
  }
  svg { display: block; width: 24px; height: 24px; fill: currentColor; pointer-events: none; }
  iframe { flex: 1; min-height: 0; border: 0; }
</style>
<header hidden>
  <button type="button" aria-label="Menu">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3,6H21V8H3V6M3,11H21V13H3V11M3,16H21V18H3V16Z"/></svg>
  </button>
  <span></span>
</header>
<iframe title="Hearth"></iframe>`;

class HearthPanel extends HTMLElement {
  #hass;
  #narrow = false;
  #route = { prefix: '/hearth', path: '' };
  #open = false;
  #header;
  #frame;

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = PAGE;
    this.#header = root.querySelector('header');
    this.#frame = root.querySelector('iframe');
    this.#frame.addEventListener('load', () => this.#loaded());
    root.querySelector('button').addEventListener('click', () => {
      this.dispatchEvent(new CustomEvent('hass-toggle-menu', { bubbles: true, composed: true }));
    });
  }

  set hass(hass) {
    this.#hass = hass;
    this.#placeHeader();
  }

  set narrow(narrow) {
    this.#narrow = narrow;
    this.#placeHeader();
  }

  set panel(panel) {
    this.#header.querySelector('span').textContent = panel.title;
  }

  /** The menu, a link or an alert asks for a page: go there, unless it is the one that shows. */
  set route(route) {
    this.#route = route;
    if (this.#open && this.#shown() !== this.#asked()) this.#show();
  }

  /** Runs again when Home Assistant puts the panel back after a while in the background. */
  async connectedCallback() {
    this.#open = false;
    while (this.isConnected && !(await this.#getKey())) {
      await new Promise((again) => { setTimeout(again, TRY_AGAIN_MS); });
    }
    if (!this.isConnected) return;
    this.#open = true;
    this.#show();
  }

  /** The frame's requests carry this key, a cookie, where Home Assistant's token cannot go. */
  async #getKey() {
    const answer = await this.#hass.fetchWithAuth('/api/hearth/key', { method: 'POST' }).catch(() => null);
    return answer?.ok;
  }

  #asked() {
    const path = this.#route.path || '/';
    return path === '/' && this.#hass?.kioskMode ? '/kiosk' : path;
  }

  /** The page in the frame. None, when the browser has its own page there because nothing answered. */
  #shown() {
    return this.#frame.contentDocument?.location.pathname.slice(UI.length);
  }

  #show() {
    this.#frame.contentWindow.location.replace(UI + this.#asked());
  }

  #loaded() {
    const page = this.#frame.contentDocument;
    if (!this.#open || !page) return;
    const { backgroundColor, color } = getComputedStyle(page.body);
    this.style.backgroundColor = backgroundColor;
    this.style.color = color;
    this.#follow();
    page.defaultView.navigation?.addEventListener('currententrychange', () => this.#follow());
  }

  /** Tell Home Assistant which page shows, so that a reload or the next link starts from there. */
  #follow() {
    const address = this.#route.prefix + this.#shown();
    if (address === location.pathname) return;
    history.replaceState(history.state, '', address);
    window.dispatchEvent(new CustomEvent('location-changed', { detail: { replace: true } }));
  }

  #placeHeader() {
    const menuIsHidden = this.#narrow || this.#hass?.dockedSidebar === 'always_hidden';
    this.#header.hidden = !menuIsHidden || Boolean(this.#hass?.kioskMode);
  }
}

customElements.define('hearth-panel', HearthPanel);
