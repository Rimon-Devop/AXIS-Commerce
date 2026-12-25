/** Invented homeware range. Prices are US cents for the first store. */
export interface CatalogEntry {
  title: string;
  category: string;
  sku: string;
  price: number;
  variants?: string[];
  /** Entries with a description also have a picture for each variant. */
  description?: string;
}

export const HOME_CATALOG: CatalogEntry[] = [
  {
    title: 'Stoneware mug',
    category: 'Tableware',
    sku: 'MUG',
    price: 2400,
    description:
      'Straight sides, a handle with room for three fingers and an unglazed foot. Holds 350 ml.',
    variants: ['Sand', 'Slate'],
  },
  {
    title: 'Glazed serving bowl',
    category: 'Tableware',
    sku: 'BWL',
    price: 4600,
    description:
      'Wide enough for a salad for four, with a speckled glaze inside and out. 30 cm across.',
    variants: ['Blue', 'Oat'],
  },
  {
    title: 'Side plate',
    category: 'Tableware',
    sku: 'PLT',
    price: 1600,
    description: 'A flat, speckled plate with a low rim that keeps crumbs in. 20 cm across.',
    variants: ['Sand', 'Slate'],
  },
  {
    title: 'Water carafe',
    category: 'Tableware',
    sku: 'CRF',
    price: 3900,
    description: 'Clear glass with an oak stopper. Holds one litre and pours without dripping.',
  },
  {
    title: 'Espresso cup pair',
    category: 'Tableware',
    sku: 'ESP',
    price: 2900,
    description: 'Two small cups in the same clay as our mugs. 90 ml each.',
  },
  {
    title: 'Butter dish',
    category: 'Tableware',
    sku: 'BTR',
    price: 3300,
    description: 'A lidded dish with an oak knob, sized for a 250 g block.',
  },
  {
    title: 'Linen throw',
    category: 'Textiles',
    sku: 'THR',
    price: 8900,
    description: 'Washed linen that is soft from the first day. 130 by 180 cm.',
    variants: ['Oat', 'Moss'],
  },
  {
    title: 'Canvas apron',
    category: 'Textiles',
    sku: 'APR',
    price: 3800,
    description: 'Heavy cotton canvas with one wide pocket and a loop for hanging.',
    variants: ['Green', 'Ink'],
  },
  {
    title: 'Linen napkin set',
    category: 'Textiles',
    sku: 'NAP',
    price: 3200,
    description: 'Four napkins with narrow hems. 45 cm square, machine washable.',
    variants: ['Oat', 'Rust'],
  },
  {
    title: 'Waffle hand towel',
    category: 'Textiles',
    sku: 'TWL',
    price: 1900,
    description: 'Deep waffle weave that dries quickly. 50 by 70 cm.',
    variants: ['White', 'Moss'],
  },
  {
    title: 'Wool cushion cover',
    category: 'Textiles',
    sku: 'CSH',
    price: 5200,
    description: 'Woven wool with a piped edge. Fits a 50 cm pad, sold separately.',
    variants: ['Rust', 'Slate'],
  },
  {
    title: 'Cotton table runner',
    category: 'Textiles',
    sku: 'RUN',
    price: 4100,
    description: 'Undyed cotton, 40 by 150 cm. Rolls up small for the drawer.',
  },
  {
    title: 'Oak serving tray',
    category: 'Wood',
    sku: 'TRY',
    price: 5400,
    description: 'Oiled oak with raised ends to hold on to. Small is 35 cm long, large is 48 cm.',
    variants: ['Small', 'Large'],
  },
  {
    title: 'Walnut chopping board',
    category: 'Wood',
    sku: 'BRD',
    price: 6800,
    description: 'One piece of oiled walnut, 40 by 26 cm, with a hole for hanging.',
  },
  {
    title: 'Beech spoon set',
    category: 'Wood',
    sku: 'SPN',
    price: 2200,
    description: 'A spoon, a slotted turner and a flat turner in untreated beech.',
  },
  {
    title: 'Ash wall shelf',
    category: 'Wood',
    sku: 'SHF',
    price: 7600,
    description: 'An 80 cm shelf with five pegs underneath. Fixings included.',
  },
  {
    title: 'Turned salt cellar',
    category: 'Wood',
    sku: 'SLT',
    price: 2700,
    description: 'Turned from one block of cherry with a lid that fits closely.',
  },
  {
    title: 'Brass wall hook',
    category: 'Hardware',
    sku: 'HOK',
    price: 2200,
    description: 'Solid brass that darkens with use. Choose one arm or two.',
    variants: ['Single', 'Double'],
  },
  {
    title: 'Iron trivet',
    category: 'Hardware',
    sku: 'TRV',
    price: 2600,
    description: 'Cast iron on three feet. Takes a pot straight from the oven.',
  },
  {
    title: 'Brass bottle opener',
    category: 'Hardware',
    sku: 'OPN',
    price: 1800,
    description: 'A flat brass opener with enough weight to do the work.',
  },
  {
    title: 'Steel storage tin',
    category: 'Hardware',
    sku: 'TIN',
    price: 2100,
    description:
      'Brushed steel, with a close-fitting lid and an oak knob. Small holds 1 litre, large holds 2.',
    variants: ['Small', 'Large'],
  },
  {
    title: 'Beeswax candle',
    category: 'Home',
    sku: 'CND',
    price: 1800,
    description:
      'Pure beeswax that burns with a faint scent of honey. Short burns 20 hours, tall 45.',
    variants: ['Short', 'Tall'],
  },
  {
    title: 'Rattan basket',
    category: 'Home',
    sku: 'BSK',
    price: 5900,
    description: 'Handwoven, with two handles. Holds a throw or a week of newspapers.',
  },
  {
    title: 'Seagrass doormat',
    category: 'Home',
    sku: 'MAT',
    price: 4400,
    description: 'Thick braided seagrass, 45 by 75 cm. For indoor or covered use.',
  },
  {
    title: 'Ceramic planter',
    category: 'Home',
    sku: 'PLN',
    price: 3600,
    description: 'Unglazed stoneware with its own saucer. Small is 12 cm across, large is 18 cm.',
    variants: ['Small', 'Large'],
  },
  {
    title: 'Desk tidy',
    category: 'Home',
    sku: 'DSK',
    price: 2500,
    description: 'Three compartments cut into solid oak for pens, cards and a rule.',
  },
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
