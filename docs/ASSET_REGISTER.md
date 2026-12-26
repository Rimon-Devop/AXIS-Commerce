# Asset register

| Asset                               | Used for                                      | Source and creator                                                | Licence | Changes                |
| ----------------------------------- | --------------------------------------------- | ----------------------------------------------------------------- | ------- | ---------------------- |
| Inter Variable                      | Interface text                                | Fontsource, The Inter Project Authors                             | OFL 1.1 | None                   |
| Manrope Variable                    | Titles, headline figures                      | Fontsource, The Manrope Project Authors                           | OFL 1.1 | None                   |
| Familjen Grotesk                    | Demo shop text                                | Fontsource, The Familjen Grotesk Project Authors                  | OFL 1.1 | None                   |
| Lucide icons                        | Interface icons                               | `lucide-react`, Lucide contributors                               | ISC     | Size and stroke only   |
| AXIS mark, favicon                  | Identity                                      | Drawn for this project                                            | Project | Not applicable         |
| Sign-in illustration                | Sign-in page                                  | Drawn in code. Not real data                                      | Project | Not applicable         |
| `docs/evidence` images              | Documentation                                 | Captured from the running app                                     | Project | None                   |
| `/intro/*.webp`, 14 pictures        | Start page                                    | Captured from the running app by `tests/e2e/capture-intro.ts`     | Project | Cut and saved as WebP  |
| `share.jpg`, `apple-touch-icon.png` | Picture beside a shared link, icon on a phone | Captured from the start page and the AXIS mark by the same script | Project | None                   |
| `/shop/*.webp`, 40 pictures         | Demo shop, product rows                       | Modelled and rendered for this project, December 2026             | Project | Saved in smaller sizes |

Font licences are served at `/licenses/`. Names, orders and customers are invented.

The pictures on the start page show one order placed in a demo copy. Their alternative texts are in `apps/web/src/pages/intro.tsx`. Take them again when a screen changes.

## Shop pictures

The products do not exist, so nothing could be photographed. Each picture is a 3D model written as a script and rendered with [Blender](https://www.blender.org) 5.2, with materials calculated in the same script. No photograph, stock image, downloaded model or texture was used. They are synthetic, and the shop says that its products are invented.

- `hero.webp` is the scene at the top of the shop. Its alternative text is in `apps/web/src/shop/catalog.tsx`.
- `<sku>.webp` shows one variant, such as `mug-sand.webp`. Its alternative text is the product and variant name.
- `-m` and `-s` are smaller versions of the same picture.
