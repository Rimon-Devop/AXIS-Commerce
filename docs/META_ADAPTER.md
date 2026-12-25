# A real Meta adapter

AXIS has no connection to Meta. The "Meta simulator" is code inside AXIS that answers like a service would. This page says what a real test connection would need, and how to prove that it works. Building or enabling it needs the owner's separate approval.

## Decide first

| Question                                                             | Why it cannot be settled in code                                                                                                                                                                                                    |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Which dataset receives the events?                                   | Events with a test code are [not dropped](https://developers.facebook.com/documentation/ads-commerce/conversions-api/using-the-api). They count for ads and measurement, so testing needs a dataset of its own, never a live shop's |
| May AXIS handle the visitor's browser name and page address?         | Meta [requires](https://developers.facebook.com/documentation/ads-commerce/conversions-api/parameters/customer-information-parameters) `client_user_agent` and `event_source_url` for website events. AXIS stores neither today     |
| Which details identify the visitor to Meta?                          | Email and similar details must be normalised and hashed, and hashing does not make them anonymous. The demo shop collects none, so an event may be discarded as unmatched                                                           |
| Who is responsible for the data, and what must the privacy text say? | A legal question for the shop's owner. The current text promises that nothing leaves the demo, so it would have to change and `CONSENT_VERSION` be raised                                                                           |

## What already fits

- `event_name`, `event_id`, `event_time`, `action_source` and the purchase value exist, and the value comes from the order.
- Consent is checked when an event arrives and again before every try.
- Browser and server copies are joined before delivery, so Meta would get one server event. If the Meta script were added in the browser as well, both copies would need the same name and ID, and Meta would [join them within 48 hours](https://developers.facebook.com/documentation/ads-commerce/conversions-api/deduplicate-pixel-and-server-events). It does not remove two server copies with the same ID, so AXIS has to keep doing that.
- A delivery is claimed before it is tried, and tries are limited.

## What has to be built

1. A provider `metaTest` next to `metaSimulator`, chosen by name and off unless the configuration enables it. The simulator stays the default everywhere, and the tests refuse any other.
2. An access token kept in the server's secret store, never in the database, a log, an answer or the browser.
3. One fixed address, `graph.facebook.com` with a pinned version. No address can be typed in.
4. A time limit, no redirects, and a split between answers worth repeating (no answer, 429, 5xx) and final ones (other 4xx).
5. A translation from the AXIS payload: seconds instead of a date, decimals instead of minor units.
6. One case the simulator does not have: a try whose answer was lost may have been received. It has to be repeated with the same ID and shown as uncertain.
7. A label that says "Sent to Meta test dataset", so it is never mistaken for a simulated or a live delivery.

## How to verify it

Run by a person with access to the test dataset, using only their own invented orders. Record the date, the API version and a screenshot of each result.

| Step                                                        | Passes when                                                                                    |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Start without the setting                                   | The provider cannot be chosen, and a network log shows no call to Meta                         |
| Send one test of each event with the current test code      | Test Events in Events Manager shows five events with the IDs shown in AXIS                     |
| Buy one product                                             | One Purchase, with the value and currency of the order                                         |
| Reload the receipt, and send the same checkout again        | Still one Purchase                                                                             |
| Buy after answering "No", and after taking a "Yes" back     | Nothing arrives at Meta, and AXIS shows the event as blocked                                   |
| Use a wrong token, then the right one                       | The delivery fails with a clear reason and no token in it, and arrives after one retry by hand |
| Block the network for one minute                            | The event waits, then arrives once                                                             |
| Search the logs, the database and the browser for the token | It is in none of them                                                                          |
| Turn the setting off again                                  | Nothing more is sent. The test code is gone from the configuration                             |

An accepted request proves that Meta received an event. It does not prove that Meta matched it to a person or counted it for an advert, so AXIS must not say so.

Read on 25 December 2026. Check the linked pages again before building.
