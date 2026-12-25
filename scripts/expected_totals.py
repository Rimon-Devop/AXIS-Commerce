"""Recalculates the expected dashboard figures from raw seed rows.

Deliberately shares no code with the application: different language, different
date library, and line items instead of stored order totals.
"""

import json
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from hashlib import sha256
from pathlib import Path
from zoneinfo import ZoneInfo

raw = json.loads(Path("test-results/raw-seed.json").read_text())


def instant(text):
    return datetime.fromisoformat(text.replace("Z", "+00:00"))


now = instant(raw["referenceAt"])
channel_names = {c["_id"]: c["name"] for c in raw["channels"]}


def half_up(top, bottom):
    return (2 * top + bottom) // (2 * bottom)


def given_back(order):
    """Completed returns: goods by SKU, and goods with tax. From the returns, not from the order."""
    goods = defaultdict(int)
    net = sum(i["unitPriceMinor"] * i["quantity"] - i["discountMinor"] for i in order["items"])
    for entry in raw["returns"]:
        if entry["orderId"] != order["_id"] or entry["status"] != "completed":
            continue
        for back in entry["items"]:
            line = next(i for i in order["items"] if i["variantId"] == back["variantId"])
            paid = line["unitPriceMinor"] * line["quantity"] - line["discountMinor"]
            # The seed never returns the same product of an order twice.
            assert line["sku"] not in goods
            goods[line["sku"]] = half_up(paid * back["quantity"], line["quantity"])
    total = sum(goods.values())
    tax = half_up(half_up(net * 800, 10000) * total, net) if total else 0
    return goods, total + tax


def net_of(order):
    sold = sum(i["unitPriceMinor"] * i["quantity"] - i["discountMinor"] for i in order["items"])
    return sold - sum(given_back(order)[0].values())


def period(orders, zone, first, last):
    net = count = 0
    days, channels = defaultdict(lambda: [0, 0]), defaultdict(lambda: [0, 0])
    for order in orders:
        local = instant(order["orderedAt"]).astimezone(zone).date()
        if order["status"] not in ("confirmed", "completed") or not first <= local <= last:
            continue
        value = net_of(order)
        net, count = net + value, count + 1
        for bucket in (days[local.isoformat()], channels[channel_names[order["channelId"]]]):
            bucket[0] += value
            bucket[1] += 1
    return {
        "from": first.isoformat(),
        "to": last.isoformat(),
        "netSalesMinor": net,
        "orderCount": count,
        "averageOrderMinor": (2 * net + count) // (2 * count) if count else None,
        "days": {k: v for k, v in sorted(days.items())},
        "channels": {k: v for k, v in sorted(channels.items())},
    }


def sales(orders, zone, first, last):
    """Gross to net, products and single orders, all from the lines of each order."""
    placed = [o for o in orders if first <= instant(o["orderedAt"]).astimezone(zone).date() <= last]
    counted = [o for o in placed if o["status"] in ("confirmed", "completed")]
    lines = [i for o in counted for i in o["items"]]
    gross = sum(i["unitPriceMinor"] * i["quantity"] for i in lines)
    discount = sum(i["discountMinor"] for i in lines)
    returned = sum(sum(given_back(o)[0].values()) for o in counted)
    products = defaultdict(lambda: [0, 0, 0, 0, 0])
    for item in lines:
        amount = item["unitPriceMinor"] * item["quantity"]
        for index, value in enumerate((1, item["quantity"], amount, item["discountMinor"])):
            products[item["sku"]][index] += value
    for order in counted:
        for sku, value in given_back(order)[0].items():
            products[sku][4] += value
    rows = []
    for order in sorted(counted, key=lambda o: instant(o["orderedAt"]), reverse=True):
        net = sum(i["unitPriceMinor"] * i["quantity"] - i["discountMinor"] for i in order["items"])
        due = net + (net * 800 + 5000) // 10000 + order["shippingMinor"]
        local = instant(order["orderedAt"]).astimezone(zone).strftime("%Y-%m-%d %H:%M")
        rows.append((order["orderNo"], local, net_of(order), due, order["paymentStatus"]))
    written = "\n".join(f"{number},{at},{net / 100:.2f},{due / 100:.2f}" for number, at, net, due, _ in rows)
    return {
        "from": first.isoformat(),
        "to": last.isoformat(),
        "units": sum(i["quantity"] for i in lines),
        "grossMinor": gross,
        "discountMinor": discount,
        "returnedMinor": returned,
        "netMinor": gross - discount - returned,
        "totalMinor": sum(r[3] for r in rows),
        "unpaidMinor": sum(r[3] for r in rows if r[4] == "unpaid"),
        "cancelled": sum(1 for o in placed if o["status"] == "cancelled"),
        "drafts": sum(1 for o in placed if o["status"] == "draft"),
        "products": {k: v for k, v in sorted(products.items())},
        "ordersSha256": sha256(written.encode()).hexdigest(),
    }


STEPS = ["PageView", "ViewContent", "AddToCart", "InitiateCheckout", "Purchase"]


def tracking(store, zone, first, last):
    """Funnel and last day of each source, from the events and the visitors' answers."""
    orders = {o["_id"]: o for o in raw["orders"]}
    events = {e["_id"]: e for e in raw["trackingEvents"] if e["storeId"] == store["_id"]}
    assert len({(e["name"], e["eventId"]) for e in events.values()}) == len(events)
    out = {}
    for source in raw["sources"]:
        if source["storeId"] != store["_id"]:
            continue
        given = [d for d in raw["deliveries"] if d["sourceId"] == source["_id"]]
        assert sorted(d["trackingEventId"] for d in given) == sorted(events)
        visits, bought = defaultdict(set), []
        latest = {"browser": 0, "server": 0, "repeated": 0, "events": 0, "blocked": 0, "failed": 0}
        blocked = failed = repeats = 0
        for delivery in given:
            event = events[delivery["trackingEventId"]]
            answers = event["consent"]
            allowed = answers[source["consent"]]
            assert (delivery["reason"] == "consent") == (not allowed), delivery["_id"]
            if not any(answers.values()):
                # Only the decision is kept, nothing that leads to a person or an order.
                assert event["visit"] is None and "orderId" not in event and "valueMinor" not in event
            seen = [a["from"] for a in event["arrivals"]]
            extra = len(seen) - len(set(seen))
            assert extra == event["repeats"], event["_id"]
            lost = allowed and not delivery["attempts"][-1]["ok"]
            if instant(event["at"]) >= now - timedelta(hours=24):
                latest["events"] += 1
                latest["repeated"] += extra
                latest["blocked"] += not allowed
                latest["failed"] += lost
                for origin in set(seen):
                    latest[origin] += 1
            if not first <= instant(event["at"]).astimezone(zone).date() <= last:
                continue
            repeats += extra
            blocked += not allowed
            failed += lost
            if allowed and not lost:
                visits[event["visit"]].add(STEPS.index(event["name"]))
                if event["name"] == "Purchase":
                    lines = orders[event["orderId"]]["items"]
                    bought.append(sum(i["unitPriceMinor"] * i["quantity"] - i["discountMinor"] for i in lines))
        out[source["name"]] = {
            "visits": [sum(1 for v in visits.values() if max(v) >= i) for i in range(len(STEPS))],
            "purchases": len(bought),
            "valueMinor": sum(bought),
            "blocked": blocked,
            "failed": failed,
            "repeated": repeats,
            "lastDay": latest,
        }
    return out


def minor(text):
    value = Decimal(text) * 100
    assert value == int(value), text
    return int(value)


def after_sync(store, orders, zone, first, last):
    """What November should look like once everything the other shop holds has been read."""
    remote = [r["payload"] for r in raw["shopRecords"] if r["workspaceId"] == store["workspaceId"]]
    shop = {str(p["id"]): p for p in remote if "line_items" in p}
    if not shop:
        return None
    net = count = 0
    for order in orders:
        local = instant(order["orderedAt"]).astimezone(zone).date()
        kept = order["externalId"] not in shop and order["status"] in ("confirmed", "completed")
        if kept and first <= local <= last:
            count += 1
            net += net_of(order)
    for order in shop.values():
        local = instant(order["date_created_gmt"] + "Z").astimezone(zone).date()
        if order["status"] in ("cancelled", "refunded", "failed") or not first <= local <= last:
            continue
        count += 1
        net += sum(minor(line["total"]) for line in order["line_items"])
    known = {o["externalId"]: o for o in orders}
    return {
        "netSalesMinor": net,
        "orderCount": count,
        "orders": len(set(known) | set(shop)),
        "created": sum(1 for number in shop if number not in known),
        "updated": sum(
            1
            for number, order in shop.items()
            if number in known and order["status"] != known[number]["sourceStatus"]
        ),
        "openFulfillment": sum(
            1 for o in shop.values() if o["status"] in ("pending", "on-hold", "processing")
        ),
    }


result = {"referenceAt": raw["referenceAt"], "orderDocuments": len(raw["orders"]), "stores": {}}
for store in raw["stores"]:
    zone = ZoneInfo(store["timezone"])
    orders = [o for o in raw["orders"] if o["storeId"] == store["_id"]]
    for order in orders:
        goods = sum(i["unitPriceMinor"] * i["quantity"] for i in order["items"])
        discount = sum(i["discountMinor"] for i in order["items"])
        tax = ((goods - discount) * 800 + 5000) // 10000
        assert goods == order["merchandiseMinor"], order["orderNo"]
        assert discount == order["discountMinor"], order["orderNo"]
        assert tax == order["taxMinor"], order["orderNo"]
        assert goods - discount + tax + order["shippingMinor"] == order["totalMinor"], order["orderNo"]
        back, refund = given_back(order)
        assert sum(back.values()) == order["returnedMinor"], order["orderNo"]
        assert {i["sku"]: i["returnedMinor"] for i in order["items"] if i["returnedMinor"]} == back
        assert refund == order["refundedMinor"], order["orderNo"]

    waiting = [
        o
        for o in orders
        if o["status"] == "confirmed"
        and any(i["fulfilledQuantity"] < i["quantity"] for i in o["items"])
    ]
    held = defaultdict(int)
    for order in waiting:
        for item in order["items"]:
            held[item["variantId"]] += item["quantity"] - item["fulfilledQuantity"]
    balances = [b for b in raw["balances"] if b["storeId"] == store["_id"]]
    for balance in balances:
        assert balance["reserved"] == held[balance["variantId"]], balance["_id"]

    # Units that came back in good condition entered stock once, damaged ones never.
    returns = [r for r in raw["returns"] if r["storeId"] == store["_id"]]
    good = sorted(
        (r["orderId"], i["variantId"], i["restocked"]) for r in returns for i in r["items"] if i["restocked"]
    )
    assert good == sorted(
        (m["orderId"], m["variantId"], m["onHandChange"])
        for m in raw["movements"]
        if m["storeId"] == store["_id"] and m["type"] == "returned"
    )

    # Replay the ledger from nothing. It must never break the rule and must end at the balance.
    ledger, open_units = defaultdict(list), defaultdict(int)
    for move in raw["movements"]:
        if move["storeId"] == store["_id"]:
            ledger[move["variantId"], move["locationId"]].append(move)
    for hold in raw["reservations"]:
        if hold["storeId"] == store["_id"]:
            place = hold["variantId"], hold["locationId"]
            open_units[place] += hold["quantity"] - hold["fulfilledQuantity"] - hold["releasedQuantity"]
    for balance in balances:
        place = balance["variantId"], balance["locationId"]
        on_hand = reserved = 0
        for move in ledger.pop(place):
            on_hand += move["onHandChange"]
            reserved += move["reservedChange"]
            assert 0 <= reserved <= on_hand, move["_id"]
            assert (on_hand, reserved) == (move["onHandAfter"], move["reservedAfter"]), move["_id"]
        assert (on_hand, reserved) == (balance["onHand"], balance["reserved"]), balance["_id"]
        assert open_units[place] == reserved, balance["_id"]
    assert not ledger, "movements without a balance"

    # Every sale belongs to exactly one customer of the same store.
    people = {c["_id"]: [c["displayName"], 0, 0] for c in raw["customers"] if c["storeId"] == store["_id"]}
    for order in orders:
        person = people[order["customerId"]]
        if order["status"] in ("confirmed", "completed"):
            person[1] += 1
            person[2] += net_of(order)
    ranked = sorted(people.values(), key=lambda p: (-p[2], p[0]))
    customers = {
        "total": len(people),
        "netSalesMinor": sum(p[2] for p in ranked),
        "segments": {
            "none": sum(1 for p in ranked if p[1] == 0),
            "first": sum(1 for p in ranked if p[1] == 1),
            "returning": sum(1 for p in ranked if p[1] > 1),
        },
        "top": [{"name": n, "orderCount": c, "netSalesMinor": v} for n, c, v in ranked[:3]],
    }

    left = [(b["onHand"] - b["reserved"], b["reorderPoint"]) for b in balances]
    result["stores"][store["slug"]] = {
        "currency": store["currency"],
        "orders": len(orders),
        "current": period(orders, zone, date(2026, 11, 1), date(2026, 11, 30)),
        "previous": period(orders, zone, date(2026, 10, 2), date(2026, 10, 31)),
        "sales": sales(orders, zone, date(2026, 11, 1), date(2026, 11, 30)),
        "salesBefore": sales(orders, zone, date(2026, 10, 2), date(2026, 10, 31)),
        "tracking": tracking(store, zone, date(2026, 11, 17), date(2026, 11, 30)),
        "afterSync": after_sync(store, orders, zone, date(2026, 11, 1), date(2026, 11, 30))
        if store["type"] == "imported"
        else None,
        "openFulfillment": len(waiting),
        "lateFulfillment": sum(
            1 for o in waiting if now - instant(o["orderedAt"]) >= timedelta(hours=48)
        ),
        "unpaid": sum(
            1 for o in orders if o["status"] == "confirmed" and o["paymentStatus"] == "unpaid"
        ),
        "stockOut": sum(1 for a, _ in left if a <= 0),
        "stockLow": sum(1 for a, point in left if 0 < a <= point),
        "customers": customers,
        "returns": {
            s: sum(1 for r in returns if r["status"] == s)
            for s in ("requested", "approved", "received", "completed", "rejected")
        },
        "recordsFrom": min(
            instant(o["orderedAt"]).astimezone(zone).date() for o in orders
        ).isoformat(),
        "lastOrders": [
            o["orderNo"] for o in sorted(orders, key=lambda o: o["orderedAt"], reverse=True)[:3]
        ],
    }

assert now.tzinfo == timezone.utc
target = Path("tests/fixtures/expected-totals.json")
target.write_text(json.dumps(result, indent=2) + "\n")
for slug, store in result["stores"].items():
    c, p = store["current"], store["previous"]
    print(slug, store["currency"], "net", c["netSalesMinor"], "orders", c["orderCount"],
          "aov", c["averageOrderMinor"], "| prev", p["netSalesMinor"], p["orderCount"],
          "| open", store["openFulfillment"], "late", store["lateFulfillment"],
          "unpaid", store["unpaid"], "out", store["stockOut"], "low", store["stockLow"])
print("orders", result["orderDocuments"], "movements replayed", len(raw["movements"]))
