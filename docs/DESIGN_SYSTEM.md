# Design system

The idea is precision in motion: one axis carries the page. A vertical line in the navigation marks where you are, and one date line in the main chart carries both sales and the problems that opened on each day.

Tokens live in `apps/web/src/styles.css`, components in `apps/web/src/ui`.

## Colour

| Use                 | Value                |
| ------------------- | -------------------- |
| Canvas, panel       | `#F4F5F6`, `#FFFFFF` |
| Text, quiet text    | `#161B22`, `#536273` |
| Navigation          | `#14211F`            |
| Action, hover       | `#257D77`, `#1C635E` |
| Chart, prior period | `#00897B`, `#9AA5AF` |
| Good, bad           | `#1F6B43`, `#A8322A` |
| Caution, note       | `#80540A`, `#3B5488` |

Colour never works alone. States have an icon and a word, and issue pins also differ by shape.

## Type and shape

Manrope for titles and headline figures, Inter for everything else, both self-hosted. Numbers in columns are tabular. Controls have 8 pixel corners and panels 12. Panels have a border and no shadow. Only floating panels cast one.

## Layout

| Width       | Navigation    | Content                    |
| ----------- | ------------- | -------------------------- |
| 1180 and up | 240 px column | Two columns, roughly 65:35 |
| 700 to 1179 | 68 px icons   | One column, tables         |
| Below 700   | Drawer        | One column, cards          |

The drawer also opens beside the icons, for switching workspace. Tables drop their least important columns as space shrinks: channel, location, stock line and author.

## Lists, forms and stock

- Queues above the orders show their number first, because the number decides where to start.
- The stock line repeats the axis: available stock, then reserved stock, and a tick at the reorder point. All rows of a page share one scale.
- History runs down a vertical axis with one tick per event.
- Products show their picture. Without one, a tinted symbol stands for the category.
- A list shows its search field and filters above the rows. On phones the filters open in a sheet.
- A dialog says what will happen, keeps typed values after an error and puts the message at the field. On phones it rises from the bottom.
- Red buttons are only for cancelling an order.

## Figures and charts

- Sales opens with a sum, gross minus discounts equals net, written as one. On phones it stacks like a receipt.
- An underlined count opens what was counted.
- One trend chart serves Overview and Sales. An average without orders is a gap, not a zero. The earlier period is drawn only when its records are complete.
- Channel bars share one colour and one scale. A chosen channel keeps its colour and the others turn grey.
- Report tables keep their first column in view and scroll inside their panel. On phones each row becomes a card.

## Event stream

- The axis returns as time: what the browser reported stands above it, what the server knew hangs below. A dark line through the axis is one event that arrived twice.
- Results differ by shape and colour: filled circle, hollow circle, square, triangle. Events of one moment pile up instead of hiding each other.
- The list under the stream holds the same events for the keyboard and for screen readers.
- Tables with a panel beside them follow the width of their own panel, not of the window, and turn into cards when it is narrow.
- A blue band says "Simulated" on every screen of this module.

## Background work

- Every state has a word, a colour and an icon. Red is for what stopped, grey for what was ignored or closed on purpose.
- An attempt timeline shows the waits between tries as distance on the same line, and its dashed end says what comes next.
- What the simulated shop can do is written as plain sentences in a list, apart from the real actions at the top.
- A blue band says "Simulated" wherever another shop appears.
- A count beside a menu entry is shown only when it asks for something.

## Demo shop

The shop is a different brand, so a visitor always knows which side of the counter they are on. It shares form behaviour and dialogs with AXIS and nothing visible. Its files are in `apps/web/src/shop`, its values in the `.shop` rules.

| Use                        | Value             |
| -------------------------- | ----------------- |
| Text, dark areas           | `#1D2A31`         |
| Mist behind every picture  | `#C9D5D6`         |
| The next step, once a page | `#F0B94F` beeswax |
| Links                      | `#27495A`         |

Familjen Grotesk carries everything, large and tight in titles. Pictures have square corners and no frame. Only the yellow button is round.

## Start page

It shows the product instead of describing it. The axis runs across the page and the Overview stands on it. Below, the axis turns down and carries one real order through five screens. The line draws itself once, and stands still when reduced motion is on. Every picture is a capture, with its own version for phones.

## Behaviour

- Colour changes take 140 ms and the drawer 220 ms. Nothing moves when reduced motion is on.
- Filters live in the address, so views can be shared, reloaded and undone with Back.
- Each panel loads, fails and retries on its own.
- The chart reads out day by day with the arrow keys, and has a table view.
- Controls are at least 44 pixels high on phones. The small information buttons beside figures and links inside text are at least 24.
