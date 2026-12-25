import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { Cart } from '@axis/contracts';
import { get } from '../api';
import { load, parse, useStored, write } from './storage';

export const MAX_LINES = 20;
export const MAX_QUANTITY = 10;

export interface Item {
  sku: string;
  quantity: number;
}

/** What the visitor chose, never what it costs. Anything unexpected is dropped. */
function clean(value: unknown): Item[] {
  if (!Array.isArray(value)) return [];
  const items: Item[] = [];
  for (const entry of value as Partial<Item>[]) {
    const { sku, quantity } = entry ?? {};
    if (typeof sku !== 'string' || !/^[A-Z0-9-]{1,40}$/.test(sku)) continue;
    if (!Number.isInteger(quantity) || items.some((item) => item.sku === sku)) continue;
    const amount = Math.min(MAX_QUANTITY, Math.max(1, quantity as number));
    items.push({ sku, quantity: amount });
  }
  return items.slice(0, MAX_LINES);
}

const keyOf = (store: string) => `shop-cart:${store}`;

export function useCartItems(store: string) {
  const text = useStored(keyOf(store));
  return useMemo(() => clean(parse(text)), [text]);
}
export const cartItems = (store: string) => clean(load(keyOf(store)));

export function setQuantity(store: string, sku: string, quantity: number): void {
  const items = cartItems(store);
  const next = items.some((item) => item.sku === sku)
    ? items.map((item) => (item.sku === sku ? { sku, quantity } : item))
    : [...items, { sku, quantity }];
  write(
    keyOf(store),
    next.filter((item) => item.quantity > 0),
  );
}
export const emptyCart = (store: string) => write(keyOf(store), []);

/** The server prices the cart and checks its stock on every change. */
export function useCart(store: string, items: Item[]) {
  const list = items.map(({ sku, quantity }) => `${sku}:${quantity}`).join(',');
  return useQuery({
    queryKey: ['shop', store, 'cart', list],
    queryFn: () => get<Cart>(`/public/stores/${store}/cart`, { items: list }),
    enabled: items.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
}
