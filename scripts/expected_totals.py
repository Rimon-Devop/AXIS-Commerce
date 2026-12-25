"""Recalculates the expected dashboard figures from raw seed rows.

Deliberately shares no code with the application: different language, different
date library, and line items instead of stored order totals.
"""

import json
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
from pathlib import Path
from zoneinfo import ZoneInfo

raw = json.loads(Path("test-results/raw-seed.json").read_text())


def instant(text):
    return datetime.fromisoformat(text.replace("Z", "+00:00"))


now = instant(raw["referenceAt"])
channel_names = {c["_id"]: c["name"] for c in raw["channels"]}


def period(orders, zone, first, last):
    net = count = 0
    days, channels = defaultdict(lambda: [0, 0]), defaultdict(lambda: [0, 0])
    for order in orders:
        local = instant(order["orderedAt"]).astimezone(zone).date()
        if order["status"] not in ("confirmed", "completed") or not first <= local <= last:
            continue
        value = sum(i["unitPriceMinor"] * i["quantity"] - i["discountMinor"] for i in order["items"])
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
    products = defaultdict(lambda: [0, 0, 0, 0])
    for item in lines:
        amount = item["unitPriceMinor"] * item["quantity"]
        for index, value in enumerate((1, item["quantity"], amount, item["discountMinor"])):
            products[item["sku"]][index] += value
    rows = []
    for order in sorted(counted, key=lambda o: instant(o["orderedAt"]), reverse=True):
        net = sum(i["unitPriceMinor"] * i["quantity"] - i["discountMinor"] for i in order["items"])
        due = net + (net * 800 + 5000) // 10000 + order["shippingMinor"]
        local = instant(order["orderedAt"]).astimezone(zone).strftime("%Y-%m-%d %H:%M")
        rows.append((order["orderNo"], local, net, due, order["paymentStatus"]))
    written = "\n".join(f"{number},{at},{net / 100:.2f},{due / 100:.2f}" for number, at, net, due, _ in rows)
    return {
        "from": first.isoformat(),
        "to": last.isoformat(),
        "units": sum(i["quantity"] for i in lines),
        "grossMinor": gross,
        "discountMinor": discount,
        "netMinor": gross - discount,
        "totalMinor": sum(r[3] for r in rows),
        "unpaidMinor": sum(r[3] for r in rows if r[4] == "unpaid"),
        "cancelled": sum(1 for o in placed if o["status"] == "cancelled"),
        "drafts": sum(1 for o in placed if o["status"] == "draft"),
        "products": {k: v for k, v in sorted(products.items())},
        "ordersSha256": sha256(written.encode()).hexdigest(),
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
            person[2] += sum(i["unitPriceMinor"] * i["quantity"] - i["discountMinor"] for i in order["items"])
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
