"""Independent reference model for the finance layer (ADR 0011). A test tool only: the app never runs Python.

It reimplements the written rules, not the TypeScript, with exact fractions and the standard library alone. It
generates random cases, works out the expected figures, checks its own figures against the invariants, and writes
cases and answers to a JSON fixture. `src/domain/finance.oracle.test.ts` runs every case through the real code.

    python tests/oracle/finance_oracle.py                       # the committed fixture (seed 11, 120 cases)
    python tests/oracle/finance_oracle.py --cases 20000 --out <file>   # a larger run; point FINANCE_ORACLE_FIXTURE at it
"""

from __future__ import annotations

import argparse
import json
import random
from datetime import date, timedelta
from fractions import Fraction
from pathlib import Path
from typing import Any, Optional

CATEGORIES = ["people", "materials", "external_services", "equipment", "other"]
COST_CATEGORIES = CATEGORIES[1:]
PROFILES = ["monthly", "spread", "ramp_up", "ramp_down", "ramp_up_down", "custom"]


# ---- Calendar ---------------------------------------------------------------------------------------------------------

def d(text: str) -> date:
    return date.fromisoformat(text)


def iso(value: date) -> str:
    return value.isoformat()


def month_of(text: str) -> str:
    return text[:8] + "01"


def add_months(month: str, count: int) -> str:
    year, mon = int(month[:4]), int(month[5:7])
    index = year * 12 + (mon - 1) + count
    return f"{index // 12:04d}-{index % 12 + 1:02d}-01"


def month_end(month: str) -> str:
    return iso(d(add_months(month, 1)) - timedelta(days=1))


def months_from(start: str, end: str) -> list[str]:
    out = []
    month = month_of(start)
    while month <= end:
        out.append(month)
        month = add_months(month, 1)
    return out


def months_between(a: str, b: str) -> int:
    return (int(b[:4]) - int(a[:4])) * 12 + int(b[5:7]) - int(a[5:7])


# ---- Rules --------------------------------------------------------------------------------------------------------------

def weights(profile: str, n: int) -> list[int]:
    ks = range(1, n + 1)
    if profile == "spread":
        return [1 for _ in ks]
    if profile == "ramp_up":
        return list(ks)
    if profile == "ramp_down":
        return [n + 1 - k for k in ks]
    if profile == "ramp_up_down":
        return [min(k, n + 1 - k) for k in ks]
    raise ValueError(profile)


def share_out(total: int, ws: list[int]) -> list[int]:
    """Largest remainder: floor each exact share, then hand out what's left by remainder, earliest first on a tie."""
    if not ws:
        return []
    exact = [Fraction(total * w, sum(ws)) for w in ws]
    shares = [int(x) for x in exact]  # floor: everything is non-negative
    left = total - sum(shares)
    order = sorted(range(len(ws)), key=lambda i: (-(exact[i] - shares[i]), i))
    for i in order[:left]:
        shares[i] += 1
    return shares


def place_line(line: dict, span: dict) -> dict:
    if line["timing"] == "set_months":
        months = months_from(line["fromMonth"], line["toMonth"])
    elif span["start"] is None:
        return {"reason": "no_start"}
    elif span["end"] is None:
        return {"reason": "no_end"}
    elif month_of(span["end"]) < month_of(span["start"]):
        return {"reason": "ends_before_start"}
    else:
        months = months_from(month_of(span["start"]), month_of(span["end"]))
    if line["profile"] == "custom":
        by = {row["month"]: row["amount"] for row in line["monthAmounts"]}
        return {"months": months, "amounts": [by.get(m, 0) for m in months]}
    if line["profile"] == "monthly":
        return {"months": months, "amounts": [line["amount"] for _ in months]}
    return {"months": months, "amounts": share_out(line["amount"], weights(line["profile"], len(months)))}


def rate_in(rates: list[dict], person: str, month: str) -> Optional[int]:
    found = [r for r in rates if r["personId"] == person and r["effectiveFrom"] <= month]
    return max(found, key=lambda r: r["effectiveFrom"])["monthlyCost"] if found else None


def avg_mfte(allocs: list[dict], month: str) -> Fraction:
    day, last = d(month), d(month_end(month))
    total, weekdays = 0, 0
    while day <= last:
        if day.weekday() < 5:
            weekdays += 1
            text = iso(day)
            total += sum(a["mfte"] for a in allocs if a["start"] <= text and (a["end"] is None or text <= a["end"]))
        day += timedelta(days=1)
    return Fraction(total, weekdays)


def standing(corrections: list[dict]) -> list[dict]:
    superseded = {c["supersedesId"] for c in corrections}
    return [c for c in corrections if c["id"] not in superseded]


def person_series(allocs: list[dict], corrs: list[dict], rates: list[dict], person: str, through: str) -> dict:
    starts = [month_of(a["start"]) for a in allocs] + [c["month"] for c in corrs]
    if not starts:
        return {"months": [], "amounts": [], "uncosted": [], "corrected": [], "exact": []}
    months = months_from(min(starts), through)
    running, shown = Fraction(0), 0
    amounts, uncosted, corrected, exact = [], [], [], []
    for month in months:
        corr = [c for c in corrs if c["month"] == month]
        if corr:
            mfte = Fraction(corr[0]["mfte"])
            corrected.append(month)
        else:
            mfte = avg_mfte(allocs, month)
        rate = rate_in(rates, person, month)
        if rate is None and mfte > 0:
            uncosted.append(month)
        running += 0 if rate is None else Fraction(rate) * mfte / 1000
        rounded = int(running + Fraction(1, 2))  # half up; running is never negative
        amounts.append(rounded - shown)
        shown = rounded
        exact.append(running)
    return {"months": months, "amounts": amounts, "uncosted": uncosted, "corrected": corrected, "exact": exact}


def align(months: list[str], src_months: list[str], amounts: list[int]) -> list[int]:
    pos = {m: i for i, m in enumerate(months)}
    out = [0] * len(months)
    for m, a in zip(src_months, amounts):
        if m in pos:
            out[pos[m]] += a
    return out


def work_item_finance(item: dict, facts: dict, today: str, horizon: int) -> dict:
    lines = [l for l in facts["lines"] if l["workItemId"] == item["id"] and not l["isArchived"]]
    allocs = [a for a in facts["allocations"] if a["workItemId"] == item["id"]]
    corrs = standing([c for c in facts["corrections"] if c["workItemId"] == item["id"]])
    placements = [(l, place_line(l, item["span"])) for l in lines]
    placed_months = [m for _, p in placements if "months" in p for m in p["months"]]

    this_month = month_of(today)
    span = item["span"]
    span_end = None if span["end"] is None else month_of(span["end"])
    open_end = span_end if span_end is not None else add_months(this_month, max(horizon, 1) - 1)
    starts = ([month_of(span["start"])] if span["start"] else []) + placed_months + [month_of(a["start"]) for a in allocs] + [c["month"] for c in corrs]
    ends = ([span_end] if span_end else []) + placed_months + [open_end if a["end"] is None else month_of(a["end"]) for a in allocs] + [c["month"] for c in corrs]
    start = min(starts) if starts else None
    end = max(ends) if ends else None
    if end is not None and not item["isCurrent"] and end > this_month:
        end = this_month
    months = months_from(start, end) if start and end else []
    through = months[-1] if months else this_month

    line_rows, unplaced = [], []
    for line, p in placements:
        if "reason" in p:
            unplaced.append({"lineId": line["id"], "name": line["name"], "reason": p["reason"]})
            continue
        amounts = align(months, p["months"], p["amounts"])
        line_rows.append({"lineId": line["id"], "label": line["name"], "category": line["category"], "amounts": amounts, "total": sum(amounts)})
    line_rows.sort(key=lambda r: (r["category"], r["label"]))

    names = {p["id"]: p["name"] for p in facts["people"]}
    person_ids = list(dict.fromkeys([a["personId"] for a in allocs] + [c["personId"] for c in corrs]))
    people_rows, exacts = [], {}
    for pid in person_ids:
        mine = [dict(a, end=a["end"] if a["end"] is not None else month_end(through)) for a in allocs if a["personId"] == pid]
        s = person_series(mine, [c for c in corrs if c["personId"] == pid], facts["rates"], pid, through)
        exacts[pid] = s
        amounts = align(months, s["months"], s["amounts"])
        people_rows.append({
            "personId": pid, "label": names.get(pid, "Unknown person"), "category": "people", "amounts": amounts, "total": sum(amounts),
            "uncostedMonths": [m for m in s["uncosted"] if m <= through], "correctedMonths": [m for m in s["corrected"] if m <= through],
        })
    people_rows.sort(key=lambda r: r["label"])

    by_cat = {c: [0] * len(months) for c in CATEGORIES}
    for row in line_rows + people_rows:
        for i, a in enumerate(row["amounts"]):
            by_cat[row["category"]][i] += a
    monthly = [sum(by_cat[c][i] for c in CATEGORIES) for i in range(len(months))]
    cumulative, total = [], 0
    for m in monthly:
        total += m
        cumulative.append(total)

    short = None
    if item["isCurrent"] and span["end"] is not None and span["end"] > today and allocs and all(a["end"] is not None for a in allocs):
        until = max(a["end"] for a in allocs)
        if until < span["end"]:
            short = {"until": until, "workEnd": span["end"]}

    result = {
        "workItemId": item["id"], "months": months, "lines": line_rows, "people": people_rows, "byCategory": by_cat,
        "monthly": monthly, "cumulative": cumulative, "total": cumulative[-1] if cumulative else 0, "unplaced": unplaced, "peopleBookedShort": short,
    }
    self_check(result, placements, exacts)
    return result


def compare(fin: dict, budget: Optional[list[dict]], tol: int) -> dict:
    all_months = fin["months"] + ([b["month"] for b in budget] if budget else [])
    months = months_from(min(all_months), max(all_months)) if all_months else []
    f_monthly = align(months, fin["months"], fin["monthly"])
    b_monthly = None if budget is None else align(months, [b["month"] for b in budget], [b["amount"] for b in budget])
    b_total = None if b_monthly is None else sum(b_monthly)
    variance = None if b_total is None else fin["total"] - b_total

    def last(values):
        for i in range(len(months) - 1, -1, -1):
            if values[i] != 0:
                return months[i]
        return None

    def running(values):
        out, t = [], 0
        for v in values:
            t += v
            out.append(t)
        return out

    f_last = last(f_monthly)
    b_last = None if b_monthly is None else last(b_monthly)
    return {
        "months": months, "forecastMonthly": f_monthly, "forecastCumulative": running(f_monthly), "forecastTotal": fin["total"],
        "budgetMonthly": b_monthly, "budgetCumulative": None if b_monthly is None else running(b_monthly), "budgetTotal": b_total,
        "variance": variance, "variancePercent": None if variance is None or not b_total else float(Fraction(variance * 100, b_total)),
        "isOverrun": variance is not None and variance * 100 > b_total * tol,
        "categories": [{"category": c, "budget": None if budget is None else sum(b["amount"] for b in budget if b["category"] == c), "forecast": sum(fin["byCategory"][c])} for c in CATEGORIES],
        "budgetLastMonth": b_last, "forecastLastMonth": f_last, "monthsLater": None if b_last is None or f_last is None else months_between(b_last, f_last),
    }


def freeze(fin: dict) -> list[dict]:
    return [{"month": m, "category": c, "amount": fin["byCategory"][c][i]} for i, m in enumerate(fin["months"]) for c in CATEGORIES if fin["byCategory"][c][i] != 0]


# ---- Invariants the oracle holds itself to -------------------------------------------------------------------------------

def self_check(fin: dict, placements: list, exacts: dict) -> None:
    for line, p in placements:
        if "months" not in p:
            continue
        assert all(a >= 0 for a in p["amounts"]), "a share went negative"
        if line["profile"] not in ("monthly", "custom") and p["months"]:
            assert sum(p["amounts"]) == line["amount"], "a spread line doesn't add up to its total"
            ws = weights(line["profile"], len(p["months"]))
            for a, w in zip(p["amounts"], ws):
                assert abs(Fraction(a) - Fraction(line["amount"] * w, sum(ws))) < 1, "a share is a unit or more off"
    for s in exacts.values():
        shown = 0
        for a, x in zip(s["amounts"], s["exact"]):
            shown += a
            assert a >= 0, "a month of people cost went negative"
            assert abs(shown - x) <= Fraction(1, 2), "a running total drifted more than half a unit"
    n = len(fin["months"])
    assert all(len(v) == n for v in fin["byCategory"].values())
    for i in range(n):
        assert fin["monthly"][i] == sum(fin["byCategory"][c][i] for c in CATEGORIES)
    assert fin["total"] == sum(fin["monthly"]) == sum(r["total"] for r in fin["lines"] + fin["people"])


# ---- Random cases -------------------------------------------------------------------------------------------------------

def rand_date(rng: random.Random, lo: str = "2025-06-01", span_days: int = 1100) -> str:
    return iso(d(lo) + timedelta(days=rng.randrange(span_days)))


def rand_amount(rng: random.Random) -> int:
    return rng.choice([0, 1, 2, 7, rng.randrange(1, 100), rng.randrange(100, 50_000), rng.randrange(50_000, 2_000_000), 999_999_999])


def make_case(rng: random.Random, n: int) -> dict:
    item_id, other = f"w{n}", f"w{n}x"
    today = rand_date(rng, "2026-01-01", 700)
    start = rng.choice([None, rand_date(rng)])
    end = rng.choice([None, rand_date(rng, start or "2025-06-01", 900)]) if rng.random() < 0.85 else rand_date(rng)  # sometimes before start
    people = [{"id": f"p{i}", "name": f"Person {chr(65 + i)}"} for i in range(rng.randrange(0, 6))]

    rates = []
    for p in people:
        for _ in range(rng.choice([0, 1, 1, 2, 3])):
            m = month_of(rand_date(rng, "2025-01-01", 1300))
            if not any(r["personId"] == p["id"] and r["effectiveFrom"] == m for r in rates):
                rates.append({"personId": p["id"], "effectiveFrom": m, "monthlyCost": rng.choice([0, 3000, 4999, 6543, rng.randrange(1, 20_000), 7777, 999_999_999])})

    lines = []
    for i in range(rng.randrange(0, 7)):
        profile = rng.choice(PROFILES)
        timing = "set_months" if profile == "custom" else rng.choice(["follows_work", "set_months"])
        line = {
            "id": f"l{n}-{i}", "workItemId": rng.choice([item_id] * 5 + [other]), "name": f"Line {i:02d}", "category": rng.choice(COST_CATEGORIES),
            "profile": profile, "timing": timing, "amount": None if profile == "custom" else rand_amount(rng),
            "fromMonth": None, "toMonth": None, "monthAmounts": [], "isArchived": rng.random() < 0.1,
        }
        if timing == "set_months":
            a = month_of(rand_date(rng))
            line["fromMonth"], line["toMonth"] = a, add_months(a, rng.choice([0, 0, 1, 2, 5, 11, 23, 35]))
        if profile == "custom":
            line["monthAmounts"] = [{"month": m, "amount": rand_amount(rng)} for m in months_from(line["fromMonth"], line["toMonth"]) if rng.random() < 0.7]
        lines.append(line)

    allocations = []
    for p in people:
        cursor = rand_date(rng)
        for _ in range(rng.choice([0, 1, 1, 2, 3])):
            s = cursor
            e = None if rng.random() < 0.3 else rand_date(rng, s, 400)
            allocations.append({"personId": p["id"], "workItemId": rng.choice([item_id] * 4 + [other]), "start": s, "end": e, "mfte": rng.choice([0, 1, 100, 200, 333, 500, 800, 1000])})
            if e is None:
                break
            cursor = iso(d(e) + timedelta(days=rng.randrange(1, 60)))

    corrections, cid = [], 0
    for p in people:
        keys = {(rng.choice([item_id, item_id, other]), month_of(rand_date(rng, "2025-06-01", 500))) for _ in range(rng.choice([0, 0, 1, 2]))}
        for work, month in sorted(keys):
            prev = None
            for _ in range(rng.choice([1, 1, 2, 3])):  # a chain of corrections, each superseding the last
                cid += 1
                corrections.append({"id": f"c{n}-{cid}", "personId": p["id"], "workItemId": work, "month": month, "mfte": rng.choice([0, 150, 450, 1000]), "note": "", "supersedesId": prev})
                prev = f"c{n}-{cid}"

    item = {"id": item_id, "name": "Item", "kind": rng.choice(["project", "objective"]), "isCurrent": rng.random() < 0.8, "span": {"start": start, "end": end}}
    facts = {"people": people, "rates": rates, "lines": lines, "allocations": allocations, "corrections": corrections}
    horizon = rng.choice([1, 3, 6, 12])
    tolerance = rng.choice([0, 1, 5, 10, 20])
    fin = work_item_finance(item, facts, today, horizon)

    choice = rng.random()
    if choice < 0.25:
        budget = None
    elif choice < 0.6:
        budget = freeze(fin)  # a budget set today and unchanged: no variance
    else:
        budget = [{"month": month_of(rand_date(rng)), "category": rng.choice(CATEGORIES), "amount": rand_amount(rng)} for _ in range(rng.randrange(0, 12))]
    comparison = compare(fin, budget, tolerance)
    if choice >= 0.25 and choice < 0.6:
        assert comparison["variance"] == 0 and not comparison["isOverrun"], "a fresh budget must match its forecast"

    return {"input": {"item": item, "facts": facts, "today": today, "horizonMonths": horizon, "budget": budget, "tolerancePercent": tolerance}, "expected": {"finance": fin, "comparison": comparison}}


def make_share_case(rng: random.Random) -> dict:
    profile = rng.choice(["spread", "ramp_up", "ramp_down", "ramp_up_down"])
    n = rng.choice([1, 2, 3, 4, 5, 6, 7, 12, 13, 24, 36, 120])
    total = rand_amount(rng)
    shares = share_out(total, weights(profile, n))
    assert sum(shares) == total
    return {"profile": profile, "count": n, "total": total, "expected": shares}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--cases", type=int, default=120)
    parser.add_argument("--seed", type=int, default=11)
    parser.add_argument("--out", type=Path, default=Path(__file__).with_name("finance-cases.json"))
    args = parser.parse_args()
    rng = random.Random(args.seed)
    fixture: dict[str, Any] = {
        "about": "Generated by tests/oracle/finance_oracle.py. Don't edit: regenerate.",
        "seed": args.seed,
        "shares": [make_share_case(rng) for _ in range(max(args.cases // 2, 1))],
        "workItems": [make_case(rng, n) for n in range(args.cases)],
    }
    args.out.write_text(json.dumps(fixture, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {len(fixture['workItems'])} work-item cases and {len(fixture['shares'])} share cases to {args.out}")


if __name__ == "__main__":
    main()
