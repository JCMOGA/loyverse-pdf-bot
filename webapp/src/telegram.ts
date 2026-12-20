/** Telegram Mini App API'ning ishlatiladigan qismi uchun minimal tiplar. */

export interface BottomButton {
  text: string;
  isVisible: boolean;
  isActive: boolean;
  setText(text: string): BottomButton;
  onClick(cb: () => void): BottomButton;
  offClick(cb: () => void): BottomButton;
  show(): BottomButton;
  hide(): BottomButton;
  enable(): BottomButton;
  disable(): BottomButton;
  showProgress(leaveActive?: boolean): BottomButton;
  hideProgress(): BottomButton;
}

export interface PopupButton {
  id?: string;
  type?: 'default' | 'ok' | 'close' | 'cancel' | 'destructive';
  text?: string;
}

export interface WebApp {
  initData: string;
  initDataUnsafe: { user?: { id: number; first_name: string } };
  version: string;
  platform: string;
  colorScheme: 'light' | 'dark';
  MainButton: BottomButton;
  HapticFeedback?: {
    impactOccurred(style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft'): void;
    notificationOccurred(type: 'error' | 'success' | 'warning'): void;
    selectionChanged(): void;
  };
  ready(): void;
  expand(): void;
  close(): void;
  isVersionAtLeast(version: string): boolean;
  showAlert(message: string, callback?: () => void): void;
  showPopup(params: { title?: string; message: string; buttons?: PopupButton[] }, callback?: (id: string) => void): void;
  onEvent(event: string, handler: () => void): void;
  /** 6.1+ */
  setHeaderColor?: (color: string) => void;
  /** 6.1+ */
  setBackgroundColor?: (color: string) => void;
  /** 7.7+ */
  disableVerticalSwipes?: () => void;
}

declare global {
  interface Window {
    Telegram?: { WebApp?: WebApp };
  }
}

export const tg: WebApp | null = window.Telegram?.WebApp ?? null;

export function insideTelegram(): boolean {
  return Boolean(tg && tg.initData);
}

export function haptic(kind: 'success' | 'error' | 'warning' | 'select'): void {
  try {
    if (!tg?.HapticFeedback) return;
    if (kind === 'select') tg.HapticFeedback.selectionChanged();
    else tg.HapticFeedback.notificationOccurred(kind);
  } catch {
    /* eski mijozlar */
  }
}

/** Telegram popup (6.2+) yoki oddiy alert. */
export function popup(title: string, message: string, buttons: PopupButton[], onResult?: (id: string) => void): void {
  if (tg && tg.isVersionAtLeast('6.2')) {
    tg.showPopup({ title, message, buttons }, (id) => onResult?.(id));
  } else if (tg) {
    tg.showAlert(message, () => onResult?.(''));
  } else {
    window.alert(`${title}\n\n${message}`);
    onResult?.('');
  }
}
