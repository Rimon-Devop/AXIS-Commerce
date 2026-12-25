// Plain lists without the validation library, so the web app can load them alone.

/** How the simulated shop answers when AXIS asks for its orders. */
export const SHOP_ANSWERS = ['accept', 'timeoutOnce', 'limitOnce', 'fail'] as const;
export type ShopAnswer = (typeof SHOP_ANSWERS)[number];
/** Minutes between automatic syncs. 0 turns them off. */
export const SYNC_INTERVALS = [0, 15, 60, 360] as const;
/** What can happen in the simulated shop, each sent as a real signed webhook. */
export const SHOP_SCENARIOS = [
  'newOrder',
  'orderChanged',
  'repeated',
  'outOfOrder',
  'lost',
  'forged',
  'wrongCurrency',
] as const;
export type ShopScenario = (typeof SHOP_SCENARIOS)[number];

/** Which jobs a list shows. */
export const JOB_FILTERS = ['attention', 'waiting', 'done'] as const;

export const MIN_PASSWORD = 12;
