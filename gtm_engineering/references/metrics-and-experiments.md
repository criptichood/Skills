# Metrics and experiments

## 1. Metric tree

North Star = a value moment the customer repeats, not a vanity count.
Example: "published reports per company per week". It rises when customers get value and falls when they churn.

Under it, three leading indicators:
- Acquisition: qualified visits or demos booked per week.
- Activation: new companies reaching the first value moment within 14 days.
- Retention: % of companies publishing in week 2 and week 4.

Then supporting funnel counts:
`visit -> signup -> first project -> first published report -> first client view -> first reply -> paid -> expanded`

## 2. Event naming

`object_action` in snake_case, with the object and the outcome. Examples:
- `account_signed_up`
- `project_created`
- `photo_uploaded` (properties: source, bytes)
- `report_published` (properties: pack_type, nodes)
- `client_view_opened` (properties: channel)
- `client_reply_posted`
- `subscription_started` (properties: plan, mrr)

Rules: same name everywhere, properties instead of name variants, one event per meaning, no PII in properties.

## 3. SaaS formulas

- MRR = sum of monthly recurring revenue, annual/12.
- ARR = MRR x 12.
- Logo churn = customers lost / customers at start of month.
- Revenue churn (NRR) = (start + expansion - contraction - churn) / start.
- CAC = sales + marketing spend / new customers.
- Payback months = CAC / (ARPA x gross margin).
- LTV (rough) = ARPA x gross margin / monthly churn.
- Magic number = net new ARR / sales+marketing spend in the prior period.

Healthy early targets: payback under 12 months, NRR above 100%, logo churn under 3%/month for small B2B.

## 4. Dashboard spec

One page, updated weekly:
- North Star with 4-week trend.
- Funnel counts week over week, with conversion rates.
- Paid customers, MRR, churn.
- Top 3 activation blockers (from support tags).
- Active experiments and their status.

Every number has an owner and a threshold that triggers a decision.

## 5. Experiment template

```md
Experiment: <name>
Hypothesis: Changing <thing> for <segment> will move <metric> by <amount>
because <reason>.
Owner / duration: <who> / <one week>
Design: A/B, cohort, or before/after (why it is valid here)
Success threshold: <metric> >= <value>
Kill threshold: <metric> <= <value>
Result: ...
Decision: keep / change / stop
```

Rules: one variable at a time; decide the thresholds before launching; record the result even when negative; do not "peek and keep" without a rule.

## 6. Prioritizing experiments

Score 1-5 each on Impact, Confidence, Ease; run the top score. Keep a backlog of 10, never more than 2 running.

## 7. Example experiment backlog for a construction walkthrough SaaS

- Add the client-view link to the activation email -> activation rate.
- Replace the demo form with a calendar -> demos booked.
- Offer a done-for-you first report as a pilot -> pilot-to-paid.
- Show the client reply count on the dashboard -> weekly return rate.
- Raise Starter from $99 to $149 -> win rate and MRR per customer.
- Add annual prepay on the pricing page -> cash and churn.

## 8. Review cadence

- Weekly: funnel and experiments.
- Monthly: channel payback, churn reasons, pricing.
- Quarterly: ICP fit, positioning, kill/scale decisions.
