'use client';

import * as React from 'react';
import {
  addPoisha,
  formatPoishaToDecimal,
  isValidDecimalString,
  multiplyPoishaByQuantity,
  parseBdtToPoisha,
} from '@/lib/formatting/money';

export interface CartItem {
  productId: string;
  brandName: string;
  strength?: string | null;
  dosageForm?: string | null;
  requiresPrescription: boolean;
  /** Indicative unit price decimal string from backend pricing/catalog (never authoritative). */
  indicativeUnitPriceBdt?: string | null;
  quantity: number;
}

export interface CartContextValue {
  items: readonly CartItem[];
  totalItemCount: number;
  hasPrescriptionItems: boolean;
  /** Non-authoritative estimated subtotal in exact decimal BDT string (via BigInt poisha). */
  estimatedSubtotalBdt: string | null;
  addItem: (item: Omit<CartItem, 'quantity'>, quantity?: number) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  removeItem: (productId: string) => void;
  clearCart: () => void;
}

const CartContext = React.createContext<CartContextValue | null>(null);

const CART_STORAGE_KEY = 'caregrid-cart-v1';
const EMPTY_CART: readonly CartItem[] = [];

const cartListeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cachedItems: readonly CartItem[] = EMPTY_CART;

function readCartSnapshot(): readonly CartItem[] {
  if (typeof window === 'undefined') return EMPTY_CART;
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (raw === cachedRaw) return cachedItems;
    cachedRaw = raw;
    if (!raw) {
      cachedItems = EMPTY_CART;
      return cachedItems;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      cachedItems = EMPTY_CART;
      return cachedItems;
    }
    cachedItems = parsed.filter(
      (entry): entry is CartItem =>
        Boolean(entry) &&
        typeof entry === 'object' &&
        typeof (entry as CartItem).productId === 'string' &&
        typeof (entry as CartItem).brandName === 'string' &&
        typeof (entry as CartItem).quantity === 'number' &&
        (entry as CartItem).quantity > 0,
    );
    return cachedItems;
  } catch {
    cachedRaw = null;
    cachedItems = EMPTY_CART;
    return EMPTY_CART;
  }
}

function getServerCartSnapshot(): readonly CartItem[] {
  return EMPTY_CART;
}

function writeCartItems(updater: (prev: readonly CartItem[]) => CartItem[]): void {
  const next = updater(readCartSnapshot());
  cachedItems = next;
  if (typeof window !== 'undefined') {
    try {
      if (next.length === 0) {
        window.localStorage.removeItem(CART_STORAGE_KEY);
        cachedRaw = null;
      } else {
        const serialized = JSON.stringify(next);
        window.localStorage.setItem(CART_STORAGE_KEY, serialized);
        cachedRaw = serialized;
      }
    } catch {
      // Ignore storage quota or private-mode errors
    }
  }
  for (const listener of cartListeners) {
    listener();
  }
}

function subscribeCart(listener: () => void): () => void {
  cartListeners.add(listener);
  if (typeof window === 'undefined') {
    return () => {
      cartListeners.delete(listener);
    };
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === CART_STORAGE_KEY) {
      cachedRaw = undefined;
      listener();
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    cartListeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const items = React.useSyncExternalStore(
    subscribeCart,
    readCartSnapshot,
    getServerCartSnapshot,
  );

  const addItem = React.useCallback((item: Omit<CartItem, 'quantity'>, quantity = 1) => {
    const safeQty = Math.max(1, Math.floor(quantity));
    writeCartItems((prev) => {
      const idx = prev.findIndex((x) => x.productId === item.productId);
      if (idx === -1) {
        return [...prev, { ...item, quantity: safeQty }];
      }
      return prev.map((x, i) =>
        i === idx
          ? {
              ...x,
              ...item,
              quantity: Math.min(99, x.quantity + safeQty),
            }
          : x,
      );
    });
  }, []);

  const updateQuantity = React.useCallback((productId: string, quantity: number) => {
    const safeQty = Math.floor(quantity);
    if (safeQty <= 0) {
      writeCartItems((prev) => prev.filter((x) => x.productId !== productId));
      return;
    }
    writeCartItems((prev) =>
      prev.map((x) => (x.productId === productId ? { ...x, quantity: Math.min(99, safeQty) } : x)),
    );
  }, []);

  const removeItem = React.useCallback((productId: string) => {
    writeCartItems((prev) => prev.filter((x) => x.productId !== productId));
  }, []);

  const clearCart = React.useCallback(() => {
    writeCartItems(() => []);
  }, []);

  const computed = React.useMemo(() => {
    let totalItemCount = 0;
    let hasPrescriptionItems = false;
    let allPriced = items.length > 0;
    const lineTotals: bigint[] = [];

    for (const item of items) {
      totalItemCount += item.quantity;
      if (item.requiresPrescription) hasPrescriptionItems = true;
      if (isValidDecimalString(item.indicativeUnitPriceBdt)) {
        const unitPoisha = parseBdtToPoisha(item.indicativeUnitPriceBdt);
        lineTotals.push(multiplyPoishaByQuantity(unitPoisha, item.quantity));
      } else {
        allPriced = false;
      }
    }

    const estimatedSubtotalBdt = allPriced ? formatPoishaToDecimal(addPoisha(...lineTotals)) : null;
    return { totalItemCount, hasPrescriptionItems, estimatedSubtotalBdt };
  }, [items]);

  const value = React.useMemo<CartContextValue>(
    () => ({
      items,
      ...computed,
      addItem,
      updateQuantity,
      removeItem,
      clearCart,
    }),
    [items, computed, addItem, updateQuantity, removeItem, clearCart],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useOptionalCart(): CartContextValue | null {
  return React.useContext(CartContext);
}

export function useCart(): CartContextValue {
  const ctx = React.useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart must be used within CartProvider');
  }
  return ctx;
}
