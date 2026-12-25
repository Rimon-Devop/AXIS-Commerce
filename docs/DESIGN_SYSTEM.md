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
| 700 to 1179 | Drawer        | One column, order table    |
| Below 700   | Drawer        | One column, order cards    |

The approved concept showed a 68 pixel icon rail between 700 and 1180. With one live screen it would hold a single icon, so it waits until there are more.

## Behaviour

- Colour changes take 140 ms and the drawer 220 ms. Nothing moves when reduced motion is on.
- Filters live in the address, so views can be shared, reloaded and undone with Back.
- Each panel loads, fails and retries on its own.
- The chart reads out day by day with the arrow keys, and has a table view.
- Controls are at least 44 pixels high on phones. The small information buttons beside figures are 24.
