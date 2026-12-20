/**
 * Mini App kirish nuqtasi: tablar, Telegram MainButton ("PDF qilish" / "Statistika PDF"),
 * mavzu va ruxsat holatlari.
 */
import { formatNumber } from '../../src/shared/format.js';
import { api, ApiError } from './api.js';
import { $, toast } from './dom.js';
import { ProductsView } from './products.js';
import { StatsView } from './stats.js';
import { insideTelegram, tg } from './telegram.js';

type Tab = 'products' | 'stats';

let tab: Tab = 'products';
let inProgress = false;
const scrollPos: Record<Tab, number> = { products: 0, stats: 0 };

const products = new ProductsView(() => syncMainButton());
const stats = new StatsView(() => syncMainButton());

/** MainButton matni va ko'rinishi faol tab holatiga qarab. */
function syncMainButton(): void {
  const mb = tg?.MainButton;
  if (!mb || inProgress) return;
  let text: string | null = null;
  if (tab === 'products' && products.selectedCount > 0) {
    text = `PDF qilish (${formatNumber(products.selectedCount)})`;
  } else if (tab === 'stats' && stats.ready) {
    text = `Statistika PDF — ${stats.monthLabel}`;
  }
  if (text === null) {
    mb.hide();
    return;
  }
  mb.setText(text);
  mb.enable();
  mb.show();
}

function setProgress(on: boolean): void {
  inProgress = on;
  const mb = tg?.MainButton;
  if (!mb) return;
  if (on) {
    mb.showProgress(false);
    mb.disable();
  } else {
    mb.hideProgress();
    syncMainButton();
  }
}

function onMainButton(): void {
  if (inProgress) return;
  if (tab === 'products') void products.exportPdf(setProgress);
  else void stats.exportPdf(setProgress);
}

function switchTab(next: Tab): void {
  if (next === tab) return;
  scrollPos[tab] = window.scrollY;
  tab = next;
  for (const btn of document.querySelectorAll<HTMLButtonElement>('.tab')) {
    const on = btn.dataset.tab === next;
    btn.setAttribute('aria-selected', String(on));
    btn.tabIndex = on ? 0 : -1;
  }
  $('#view-products').hidden = next !== 'products';
  $('#view-stats').hidden = next !== 'stats';
  window.scrollTo({ top: scrollPos[next] });
  if (next === 'stats') void stats.ensureLoaded();
  syncMainButton();
}

function applyTheme(): void {
  document.documentElement.dataset.theme = tg?.colorScheme === 'dark' ? 'dark' : 'light';
}

function showBlocked(title: string, text: string): void {
  document.body.classList.add('blocked');
  $('#blocked-title').textContent = title;
  $('#blocked-text').textContent = text;
  $('#view-blocked').hidden = false;
  tg?.MainButton.hide();
}

async function init(): Promise<void> {
  applyTheme();
  if (!tg || !insideTelegram()) {
    // Brauzerda to'g'ridan-to'g'ri ochilgan: initData yo'q, API baribir 401 qaytaradi.
    showBlocked('Faqat Telegram orqali', 'Bu ilova faqat egasining Telegram botidagi «Ochish» tugmasi orqali ishlaydi.');
    return;
  }

  tg.ready();
  tg.expand();
  if (tg.isVersionAtLeast('6.1')) {
    tg.setHeaderColor?.('bg_color');
    tg.setBackgroundColor?.('secondary_bg_color');
  }
  if (tg.isVersionAtLeast('7.7')) tg.disableVerticalSwipes?.();
  tg.onEvent('themeChanged', applyTheme);
  tg.MainButton.onClick(onMainButton);

  for (const btn of document.querySelectorAll<HTMLButtonElement>('.tab')) {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab === 'stats' ? 'stats' : 'products'));
  }

  products.mount();
  const catalogDone = products.load('quick');

  try {
    const meta = await api.meta();
    $('#biz').textContent = meta.business;
    $('#store').textContent = meta.store.name;
    document.title = `${meta.business} · ${meta.store.name}`;
    products.setCurrency(meta.currency.decimals);
    stats.mount(meta);
    if (tab === 'stats') void stats.ensureLoaded();
  } catch (err) {
    if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
      showBlocked(err.status === 403 ? 'Ruxsat yoʻq' : 'Qayta oching', err.message);
      return;
    }
    const message = err instanceof ApiError ? err.message : 'Maʼlumotlarni yuklab boʻlmadi';
    const state = $('#s-state');
    state.textContent = `${message.replace(/[.!]+$/, '')}. Mini App’ni yopib, qayta oching.`;
    state.classList.add('error');
    toast(message, 'error');
  }
  await catalogDone;
}

void init();
