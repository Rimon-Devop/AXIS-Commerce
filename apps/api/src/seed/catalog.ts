/** Invented homeware range. Prices are US cents for the first store. */
export interface CatalogEntry {
  title: string;
  category: string;
  sku: string;
  price: number;
  variants?: string[];
}

export const HOME_CATALOG: CatalogEntry[] = [
  {
    title: 'Stoneware mug',
    category: 'Tableware',
    sku: 'MUG',
    price: 2400,
    variants: ['Sand', 'Slate'],
  },
  {
    title: 'Glazed serving bowl',
    category: 'Tableware',
    sku: 'BWL',
    price: 4600,
    variants: ['Blue', 'Oat'],
  },
  {
    title: 'Side plate',
    category: 'Tableware',
    sku: 'PLT',
    price: 1600,
    variants: ['Sand', 'Slate'],
  },
  { title: 'Water carafe', category: 'Tableware', sku: 'CRF', price: 3900 },
  { title: 'Espresso cup pair', category: 'Tableware', sku: 'ESP', price: 2900 },
  { title: 'Butter dish', category: 'Tableware', sku: 'BTR', price: 3300 },
  {
    title: 'Linen throw',
    category: 'Textiles',
    sku: 'THR',
    price: 8900,
    variants: ['Oat', 'Moss'],
  },
  {
    title: 'Canvas apron',
    category: 'Textiles',
    sku: 'APR',
    price: 3800,
    variants: ['Green', 'Ink'],
  },
  {
    title: 'Linen napkin set',
    category: 'Textiles',
    sku: 'NAP',
    price: 3200,
    variants: ['Oat', 'Rust'],
  },
  {
    title: 'Waffle hand towel',
    category: 'Textiles',
    sku: 'TWL',
    price: 1900,
    variants: ['White', 'Moss'],
  },
  {
    title: 'Wool cushion cover',
    category: 'Textiles',
    sku: 'CSH',
    price: 5200,
    variants: ['Rust', 'Slate'],
  },
  { title: 'Cotton table runner', category: 'Textiles', sku: 'RUN', price: 4100 },
  {
    title: 'Oak serving tray',
    category: 'Wood',
    sku: 'TRY',
    price: 5400,
    variants: ['Small', 'Large'],
  },
  { title: 'Walnut chopping board', category: 'Wood', sku: 'BRD', price: 6800 },
  { title: 'Beech spoon set', category: 'Wood', sku: 'SPN', price: 2200 },
  { title: 'Ash wall shelf', category: 'Wood', sku: 'SHF', price: 7600 },
  { title: 'Turned salt cellar', category: 'Wood', sku: 'SLT', price: 2700 },
  {
    title: 'Brass wall hook',
    category: 'Hardware',
    sku: 'HOK',
    price: 2200,
    variants: ['Single', 'Double'],
  },
  { title: 'Iron trivet', category: 'Hardware', sku: 'TRV', price: 2600 },
  { title: 'Brass bottle opener', category: 'Hardware', sku: 'OPN', price: 1800 },
  {
    title: 'Steel storage tin',
    category: 'Hardware',
    sku: 'TIN',
    price: 2100,
    variants: ['Small', 'Large'],
  },
  {
    title: 'Beeswax candle',
    category: 'Home',
    sku: 'CND',
    price: 1800,
    variants: ['Short', 'Tall'],
  },
  { title: 'Rattan basket', category: 'Home', sku: 'BSK', price: 5900 },
  { title: 'Seagrass doormat', category: 'Home', sku: 'MAT', price: 4400 },
  {
    title: 'Ceramic planter',
    category: 'Home',
    sku: 'PLN',
    price: 3600,
    variants: ['Small', 'Large'],
  },
  { title: 'Desk tidy', category: 'Home', sku: 'DSK', price: 2500 },
];

/** Prices are paisa for the imported store. */
export const DHAKA_CATALOG: CatalogEntry[] = [
  { title: 'Jute table mat', category: 'Textiles', sku: 'JMT', price: 45_000 },
  {
    title: 'Nakshi cushion cover',
    category: 'Textiles',
    sku: 'NKC',
    price: 120_000,
    variants: ['Red', 'Indigo'],
  },
  { title: 'Clay water jug', category: 'Tableware', sku: 'JUG', price: 85_000 },
  { title: 'Bamboo lamp shade', category: 'Home', sku: 'LMP', price: 165_000 },
  { title: 'Cane fruit basket', category: 'Home', sku: 'CAN', price: 98_000 },
  { title: 'Brass serving spoon', category: 'Hardware', sku: 'BSP', price: 62_000 },
  { title: 'Handloom gamcha', category: 'Textiles', sku: 'GAM', price: 38_000 },
  { title: 'Terracotta planter', category: 'Home', sku: 'TPL', price: 54_000 },
];

export const NORTHGATE_CATALOG: CatalogEntry[] = [
  { title: 'Enamel camp mug', category: 'Camp', sku: 'ECM', price: 1500 },
  { title: 'Waxed tote', category: 'Bags', sku: 'WTT', price: 7400 },
  { title: 'Wool camp blanket', category: 'Camp', sku: 'WCB', price: 11_800 },
  { title: 'Trail notebook', category: 'Paper', sku: 'TNB', price: 1200 },
];
