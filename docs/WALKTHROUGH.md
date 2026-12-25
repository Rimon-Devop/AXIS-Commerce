# Two-minute walkthrough

Start AXIS as described in the [README](../README.md), with the worker running. Use a window of 1440 by 900. The visitor's own copy starts fresh each time.

| Time | Show                                                                            | Say                                                                                      |
| ---- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 0:00 | Start page, **Open the demo**, Overview                                         | One month of sales. The pins under the chart are the days on which problems began        |
| 0:15 | **Orders**, search `AX-1248`, open it                                           | One page: what was bought, what was sent, what was paid, who did it                      |
| 0:35 | Demo shop, say yes to measuring, add a stoneware mug, check out, open the order | The shop sends products, the server sets the price. The order arrives with stock on hold |
| 0:55 | **Send items**, then **Inventory**, **Movements**                               | Reserved, then sent. Entries are only added, and they add up to the stock                |
| 1:15 | **Pixels and events**, the purchase                                             | Browser and server both reported it. It counts once. Delivery is simulated               |
| 1:35 | **Integrations**, send a repeated webhook, **Activity**. Then **Reports**, CSV  | A repeated message changes nothing. The file has the same rows as the screen             |
| 1:50 | [Results](evidence/PHASE_8.md)                                                  | Figures are checked against Python. Nothing real is connected                            |

Say what is simulated when it is on screen, not at the end.
