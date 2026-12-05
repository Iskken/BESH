# Personal AI Spending Agent

**Product specification · v0.1 · 5 December 2026**  
**Working name:** Lurk (not final)  
**Status:** Hackathon MVP definition / living source of truth  
**Audience:** Product, design, engineering and demo team

> Browse anywhere. Tell us why. Let your agent do the rest.

## 1. Executive summary

Most personal finance tools explain where money went after it has been spent. We want to help people make better decisions before they spend it.

Our product transforms a passive wishlist into an intelligent portfolio of potential future expenses. Users continue browsing their favorite stores and marketplaces. When something catches their eye, they save it through a browser extension and optionally write one short sentence about why they want it.

The agent interprets that intention and turns it into a purchasing mission: a persistent task with a purpose, requirements, priorities, constraints, evolving research and a recommendation. It researches relevant offers, compares total costs, monitors prices, discovers meaningful alternatives and determines whether it makes sense to buy now, wait or satisfy the need in a different way.

It also looks across missions, identifying competing priorities and overlapping needs. Over time, it learns from explicit preferences and feedback rather than requiring a lengthy financial onboarding process. It proactively contacts the user when there is a meaningful opportunity or decision to make.

**Our objective is not to maximize purchases or discounts. It is to help people get more value from the money they choose to spend.**

## 2. Problem and opportunity

Online shopping is fragmented. A consumer often discovers a product on one familiar marketplace, even when better options exist elsewhere. Finding them requires searching multiple retailers, comparing specifications, checking delivery costs, understanding discounts and evaluating whether alternatives are actually suitable.

Traditional wishlists store products but rarely preserve the reasons behind them. Price trackers optimize individual prices, while financial trackers usually analyze completed transactions. Neither workflow necessarily answers the question: what is the most sensible way to satisfy my needs across all the things I am considering buying?

A discount can even encourage spending that would not otherwise happen. A product costing less is not automatically a good financial decision.

### Product hypotheses to validate

- People prefer discovering products on familiar websites rather than researching every available retailer.
- A short optional explanation provides enough context to materially improve shopping recommendations.
- Users value actionable, selective updates more than frequent generic price-drop notifications.
- Looking across purchasing intentions can uncover savings that individual product comparisons miss.
- A useful product can begin without access to income, bank accounts or transaction history.

These are hypotheses, not established findings about all consumers.

## 3. Product positioning and principles

**Category:** Proactive spending management / personal AI procurement.

**Positioning:** Companies have procurement specialists who research suppliers, compare alternatives, coordinate purchases and optimize costs. We want to give individuals a lightweight version of that capability.

| Conventional shopping tools | Our intended approach |
| --- | --- |
| Save a product URL | Save a product and the intention behind it |
| Find the cheapest listing | Find the best suitable way to meet a need |
| Optimize items independently | Consider relationships across future expenses |
| Notify on every price drop | Notify when an opportunity is relevant and actionable |
| Encourage transactions | Support buying, waiting, substituting or not buying |
| Require repeated searches | Maintain persistent purchasing missions |

### Design principles

1. **Intent before product.** Understand why something is wanted before deciding what to optimize.
2. **Capture in context.** Users should keep browsing wherever they already shop.
3. **Value before conversion.** Not buying can be a successful outcome.
4. **Progressive personalization.** Learn through natural interactions, not mandatory questionnaires.
5. **Evidence before claims.** Financial recommendations must be grounded in verifiable offers and transparent assumptions.
6. **Selective proactivity.** Interrupt users only when useful; avoid urgency manipulation and notification spam.
7. **User agency and privacy.** The user makes final decisions, can correct inferred preferences and controls what is collected.

## 4. Target users and jobs to be done

Initial target: people who regularly browse online stores, save items for later and care about getting good value without spending significant time researching. Start with branded electronics and small tools/accessories, where product identification and comparison are relatively tractable.

Secondary use cases include gift shoppers with deadlines, people replacing existing possessions, and people considering purchases that could reduce recurring expenses.

| Job | Desired outcome |
| --- | --- |
| I discovered something interesting | Save it without interrupting my browsing |
| I need something for a specific purpose | Find the most suitable solution, not merely the cheapest listing |
| I am not in a hurry | Stop checking prices manually |
| I have several things I want | Understand which are worth pursuing first |
| I have limited money available | Make a reasonable purchase plan within a budget I choose to share |
| I no longer need something | Stop the mission and unnecessary notifications |

## 5. Product surfaces

### 5.1 Browser extension — first release

The primary capture interface. A compact, polished popup opens from the browser toolbar while the user is on a product page. It reads available product information after an explicit user interaction, shows a preview, and offers an optional free-text field.

Suggested copy:

```text
┌──────────────────────────────────┐
│ lurk.                      Close │
│                                  │
│ Xiaomi Electric Screwdriver      │
│ €49.99 · Amazon                  │
│                                  │
│ What made you want this?         │
│ ┌──────────────────────────────┐ │
│ │ Need to assemble my wardrobe │ │
│ │ but this seems expensive.    │ │
│ └──────────────────────────────┘ │
│ Optional                         │
│                                  │
│ [ Add to wishlist              ] │
│ We'll take it from here.         │
└──────────────────────────────────┘
```

Save the URL and comment promptly; do not make users wait for research. Confirm durable acceptance before showing success. If metadata is missing, save the link and resolve details later; ask for confirmation if the identity is ambiguous. If saving fails, preserve the comment and allow retry. The user stays on the marketplace.

### 5.2 Smart wishlist — web workspace

A visual overview of all missions, rather than a chat-only interface. Show the original product and reason, current understanding of the need, priority, research status, best suitable offer, alternatives, recommendation and source links. Allow opening, editing, dismissing, pausing and completing a mission. Surface overlapping needs and conflicting constraints in a dedicated insight area.

### 5.3 Proactive agent — communication channel

The agent initiates relevant updates through a preferred channel. For the hackathon, Telegram is the proposed first external channel if time permits; in-product updates are the baseline. Users can respond to clarify needs, change constraints, accept/reject alternatives or stop monitoring. Telegram users must opt in and initiate the bot connection before notifications can be sent.

### 5.4 Mobile — later, not a blocker for MVP

Native sharing is the preferred mobile capture experience: Share → our app → compact comment sheet → Add → return to the original marketplace. On iOS this would use a Share Extension, and on Android a share target. No main app navigation should be necessary during capture. A mobile app installation is required for native share integration. Links or screenshots sent to a messenger may provide a simpler interim route. Do not spend hackathon time on mobile until the desktop core loop is complete.

## 6. Core user journey

```mermaid
flowchart TD
    A[Browse favorite marketplace] --> B[Open extension]
    B --> C[Review product and optionally explain why]
    C --> D[Save purchasing mission]
    D --> E[Continue browsing]
    D --> F[Agent interprets intent]
    F --> G{Critical ambiguity?}
    G -->|Yes| H[Ask one focused question when useful]
    H --> F
    G -->|No or safe assumption| I[Research suitable offers and alternatives]
    I --> J[Compare evidence and review other missions]
    J --> K[Recommend buy, wait, substitute, consolidate or skip]
    K --> L{Meaningful update?}
    L -->|Yes| M[Notify user]
    L -->|No| N[Continue monitoring if enabled]
    M --> O[User reviews or provides feedback]
    O --> P[Update mission and confirmed preferences]
    P --> N
    N --> I
```

The clarification path is not a mandatory gate for all research. The agent can often proceed with explicitly labeled assumptions and present options rather than interrupt the user. Closed or paused missions do not continue monitoring.

## 7. Purchasing missions

A mission represents a desired outcome, not just a bookmarked product. Multiple products can be candidates for one mission; multiple missions can be related or consolidated with user approval.

### 7.1 Mission information

| Information | Meaning | Source |
| --- | --- | --- |
| Original product and price | What triggered interest | Shared page, observed at capture time |
| Original user comment | Exact reason in the user's own words | Optional user input |
| Purpose / desired outcome | What the user wants to achieve | Inferred or explicitly stated |
| Requirements | Essential characteristics or exact-model preference | Stated, inferred or unknown |
| Preferences | Brand, condition, quality, convenience, etc. | Stated or learned with feedback |
| Urgency / deadline | When the solution is needed | Stated, inferred or unknown |
| Price sensitivity / target | Concern about price or explicit spending cap | Stated or unknown; never invented |
| Candidate solutions | Exact matches, alternatives or non-purchase options | Research |
| Priority | Suggested relative importance with explanation | Agent assessment; user-editable |
| Evidence and research history | Offers, timestamps, assumptions and uncertainty | Research |
| Recommendation and status | What to do next and whether work is ongoing | Agent and user actions |

Keep stated facts, inferred interpretations and unknowns distinct. A high price sensitivity does not establish an exact budget; a brand mention does not establish brand loyalty. If no comment is supplied, begin with exact-product comparison and neutral priority rather than inventing a motivation.

### 7.2 One product, different intentions

Example: the same €49.99 Xiaomi electric screwdriver set (illustrative price).

| User comment | Likely interpretation | Research strategy |
| --- | --- | --- |
| “I don't have a screwdriver. It would be useful.” | General practical need | Compare durable household sets; avoid unnecessary premium features |
| “This Xiaomi kit is so cool, and it's electric.” | Product/feature interest | Track exact model and relevant electric alternatives; do not assume manual tools are acceptable |
| “I just liked it and wanted it.” | Exploratory desire | Quiet monitoring or a later reconsideration; no automatic purchase pressure |
| “My friend's birthday is soon; this would be useful.” | Gift | Consider presentation, suitability and delivery; clarify deadline if needed |
| “I urgently need to assemble a wardrobe, but this is expensive.” | Time-sensitive task and price concern | Find a compatible affordable tool available in time; consider borrowing if practical |
| “Any screwdriver set would be useful at home.” | Flexible need | Search broadly for a good-value general-purpose set |

These are illustrative interpretations, not fixed rules. A precision screwdriver may be unsuitable for furniture assembly; compatibility must be verified before recommending it. The user may correct any interpretation.

### 7.3 Mission lifecycle

```mermaid
stateDiagram-v2
    [*] --> Saved
    Saved --> Researching
    Researching --> NeedsClarification
    NeedsClarification --> Researching
    Researching --> Monitoring
    Researching --> RecommendationReady
    Monitoring --> Researching: scheduled or manual check
    RecommendationReady --> Monitoring: wait / reject offer
    RecommendationReady --> Completed: user confirms outcome
    Researching --> Paused: user pauses
    Monitoring --> Paused: user pauses
    RecommendationReady --> Paused: user pauses
    Paused --> Researching: resume
    Saved --> Closed: no longer needed
    Researching --> Closed: no longer needed
    NeedsClarification --> Closed: no longer needed
    Monitoring --> Closed: no longer needed
    RecommendationReady --> Closed: no longer needed
    Paused --> Closed: no longer needed
    Completed --> [*]
    Closed --> [*]
```

A mission may have a useful recommendation while monitoring continues. For MVP, use a simplified status model rather than implement every transition as a separate subsystem.

## 8. Agent capabilities and decision policy

### 8.1 Intent interpretation

Extract the desired outcome, urgency, essential features, flexibility and price concerns from the product and optional comment. Separate what the user actually said from assumptions. Ask a focused question only if the answer could materially change the recommendation, such as a gift deadline or whether an electric drive is essential.

### 8.2 Market research

Search for identical products using reliable identifiers (model number, brand, variant, identifiers where available), then search suitable alternatives when consistent with intent. Consider previous generations, competing brands, refurbished or used products, local availability, bundles and non-purchase options when relevant.

Every offer must carry a source link, observed timestamp, product identity, condition, displayed price, currency, known shipping costs, stock/delivery information if available, and verification limitations. Distinguish exact matches from alternatives. Unknown costs must remain unknown; do not label an offer the cheapest delivered price if delivery or taxes are unresolved.

Coupons should be sourced, with eligibility and validity distinguished from actual checkout verification. Do not invent codes or promise unverified discounts. Price histories should be based on observed data or a credible historical source; the MVP must not fabricate a trend or forecast.

### 8.3 Cross-mission intelligence — core differentiator

Traditional price trackers treat each item independently. Our agent should reason about the collection as a portfolio of potential future expenses:

- Rank missions using urgency, expressed need, deadlines, substitutability and relevance to user goals when known.
- Identify overlapping needs and potential duplicate purchases. Explain the overlap and propose consolidation, without automatically deleting items.
- Recognize when one compatible solution may satisfy several intentions, or when a lower-cost solution solves the actual problem.
- Identify purchases that may reduce recurring expenses, and calculate an illustrative payback only when the necessary inputs are available.
- If a user supplies an optional spending limit, suggest a combination of purchases within that limit. Without it, recommend relative priorities and trade-offs, not affordability judgments.

Example: a €50 electric screwdriver, €65 household tool set and €85 drill all relate to furniture assembly and household maintenance. A verified compatible €79 bundle might cover all three needs. If the user really planned to purchase all three, the potential difference is €121. If these were merely alternatives already, that is not €121 of savings. Ask or label the assumption.

### 8.4 Recommendation vocabulary

| Recommendation | When it is useful |
| --- | --- |
| Buy / consider now | Suitable offer, relevant timing, constraints satisfied; affordability only if budget known |
| Wait / monitor | No urgency, target not met, or evidence insufficient |
| Substitute | Different solution satisfies confirmed requirements with a meaningful trade-off |
| Consolidate | One solution may cover multiple related needs |
| Skip / reconsider | Need resolved, redundancy confirmed, or user no longer interested |
| Clarify | Missing information materially affects a decision |

The user is always the decision-maker. Never place orders, transfer money or commit to a purchase automatically in MVP.

### 8.5 Progressive personalization

No mandatory income, debt, bank account or savings questionnaire. Learn incrementally from the user's comments, explicit feedback, accepted/rejected alternatives and completed missions. Maintain editable preferences, with scope (e.g., used furniture acceptable but used electronics not acceptable), provenance and confidence. Do not generalize a single rejection into a universal preference. Do not infer wealth from browsing.

Three levels of context:

| Context | Examples | Collection |
| --- | --- | --- |
| Intent | Need to assemble wardrobe; gift next week | Optional comment or focused clarification |
| Shopping | Brand flexibility, refurbished preference, willingness to wait | User feedback over time |
| Financial (optional) | Item cap or monthly discretionary spending limit | Ask only when useful, with explicit opt-in |

Full financial planning, bank connectivity and salary-based advice are outside the initial scope.

### 8.6 Proactive communication

Trigger an update when a materially better suitable offer appears, a user-specified target is reached, a relevant deadline approaches, a useful consolidation is discovered, or a critical question must be answered. Compare against previous updates, deduplicate notifications and respect user preferences. Avoid generic discount spam, fabricated scarcity and manipulative urgency. Stop when a mission is paused, completed or closed.

Example message (illustrative):

> You saved a €50 screwdriver because you need to assemble a wardrobe. I found a compatible €12 manual set that could solve the same task. Would you prefer the cheaper option, or is an electric tool important for future use?

Feedback updates the mission; it does not automatically purchase anything.

## 9. Product-level pipeline

```mermaid
flowchart LR
    subgraph Capture
        A[Browser extension]
        B[Future mobile share]
    end
    A --> C[Mission intake]
    B -. later .-> C
    C --> D[(Mission store)]
    D --> E[AI intent interpreter]
    E --> F[Research strategy]
    F --> G[Offer discovery and matching]
    G --> H[Evidence and cost validation]
    H --> I[Cross-mission review and prioritization]
    I --> J[Recommendation]
    J --> K[Smart wishlist]
    J --> L[Notification policy]
    L --> M[In-product update / Telegram]
    K --> N[User feedback]
    M --> N
    N --> D
    N --> O[(Preference memory)]
    O --> E
    O --> I
    P[Scheduled or manual recheck] --> F
```

AI is responsible for semantic interpretation, research planning, suitability analysis, identifying overlapping needs and explaining trade-offs. Deterministic logic should handle arithmetic, currency and cost comparisons, status changes, scheduling and notification deduplication. Research is grounded in retrieved evidence, not LLM-generated prices.

This is a logical product pipeline, not a mandate to build separate services or multiple independent LLM agents. A shared agent engine with persistent mission state is sufficient for MVP.

## 10. Hackathon MVP scope

### P0 — required working loop

| Capability | Acceptance criteria |
| --- | --- |
| Browser capture | On at least one supported marketplace, capture a real product URL, optional comment and available metadata; confirm successful save |
| Persistent wishlist | Saved missions survive reload; display original reason, priority, status and recommendation |
| Intent interpretation | Same product with different comments generates materially different, explainable research strategies; absent comments handled safely |
| Live research | Retrieve actual offers for supported products from permitted sources, with source links and observation times; handle no-match cases |
| Suitability and price comparison | Distinguish exact matches and alternatives; calculate known total cost; show missing costs and evidence limitations |
| Cross-mission analysis | Demonstrate a real analysis of at least two related missions; propose consolidation or relative priorities with reasoning |
| Recommendation and feedback | User can view a recommendation, correct intent, accept/reject an alternative, or close a mission; state updates persist |

### P1 — valuable if P0 is stable

- Real scheduled monitoring with an on-demand recheck for live demonstration; persist observed price snapshots.
- One opt-in Telegram notification or other working external notification when a meaningful result is found. If external messaging is not ready, show in-product notifications and disclose the limitation.
- Preference memory derived from explicit feedback, visible and editable by the user.
- Optional item-level target price and portfolio spending cap.
- Additional retailer coverage, sourced coupon discovery and price history when data permits.

### P2 — post-hackathon / future vision

Native iOS/Android sharing, screenshot recognition, broad category coverage, automated checkout coupon testing, verified historical forecasting, complex basket/shipping optimization, cross-border optimization, physical companion, group buying and merchant negotiation.

### Non-goals

Bank integrations, full expense tracking, mandatory financial onboarding, payment execution, automated purchasing, universal crawler infrastructure, unverified coupon generation, or claiming guaranteed savings. No mobile implementation until desktop P0 is working.

## 11. Implementation plan and delivery milestones

The team should agree on the P0 acceptance criteria and an integration contract first. The following is a proposed sequence, not a fixed staffing assignment or time estimate.

| Phase | Deliverable | Exit condition |
| --- | --- | --- |
| 1. Scope and validate | Choose supported marketplace, categories, permitted research sources and test cases; verify fresh-code rules | Team agrees on a narrow demo and can retrieve at least one real comparable offer |
| 2. Build capture and workspace | Extension, save flow, mission persistence and wishlist views | A real marketplace product appears in the wishlist after capture |
| 3. Build intent and research loop | Intent extraction, strategy selection, offer retrieval, evidence and cost comparison | Different reasons produce different evidence-backed recommendations |
| 4. Build portfolio reasoning | Relative priorities, overlap detection, consolidation proposal and feedback | Multiple saved items produce a useful cross-mission insight |
| 5. Add monitoring and communication | Rechecks, notification rules and optional Telegram connection | A real qualifying result can trigger a useful update; duplicate alerts are suppressed |
| 6. Harden and rehearse | Failure states, privacy, verified prices, demo rehearsal and mock inventory | Live flow works without slides; limitations and assumptions are documented |

Parallel workstreams: capture/UX, research/evidence, agent/decision policy, integration/testing. Assign owners based on actual team size and skills. Prioritize vertical slices over building disconnected components. Freeze new features once the end-to-end loop is reliable.

### Suggested integration checkpoints

- Capture → durable mission record → visible wishlist.
- Mission → real research → grounded recommendation.
- Two or more missions → cross-mission insight → user correction.
- Optional recheck → qualifying change → notification.

## 12. Demo and validation plan

### Live demo narrative

Use one real participant's actual shopping needs, with consent. Open a supported marketplace, save a product and explain why it is wanted. Save a related item or two. Show how the agent interprets intentions differently, finds real offers or suitable alternatives and identifies an overlap across missions. Open source links to verify the evidence. Let the participant correct a requirement or choose an alternative, then show that the mission changes accordingly. If implemented, demonstrate an actual notification or manual recheck and explain how scheduled monitoring works.

Do not present fictional prices as real or simulate a price drop without labeling it. An accelerated test schedule is acceptable only if clearly disclosed. The demo must work without slides.

### Success measures

| Measure | Definition |
| --- | --- |
| Verified potential savings | Difference between the originally intended purchase cost and a comparable, currently verifiable suitable option, including known delivery costs; disclose missing costs |
| Confirmed realized savings | Difference on an actual completed purchase confirmed by the user, using a justified baseline |
| Avoided expenditure | User confirms they intended to buy and instead decided not to; track separately from savings |
| Deferred spending | Value of postponed intended purchases; not actual savings |
| Recommendation acceptance | Fraction of reviewed recommendations users deem suitable or accept |
| Offer accuracy | Fraction of checked offers with correct identity, condition, price and availability as observed |
| Capture friction | Time and interactions required to save a mission |
| Notification usefulness | User feedback on relevance and actionability, not number of alerts sent |

Do not add mutually exclusive alternatives together or double-count overlapping missions. A wishlist total is not a commitment to spend. Compare against a plausible baseline, not an inflated list price.

### Quick user validation

Test with available hackathon participants using products they genuinely want. Observe whether they voluntarily provide the short comment, whether intent-aware alternatives are more useful than exact-price search, and whether portfolio insights change a decision. Compare with a well-prompted general-purpose assistant on the same tasks: verified cost, suitability, interactions required and continuity. Record actual sample size and results rather than inventing targets or outcomes.

## 13. Hackathon alignment

The supplied AI Builders Hackathon kick-off deck explicitly asks for a personal finance hack that helps a real person earn, save, budget, plan or shop smarter (p. 6). Our project addresses spending decisions before transactions occur, with measurable potential to reduce unnecessary expenses and find better-value solutions.

| Judging criterion (deck p. 9) | Weight | Product response |
| --- | ---: | --- |
| Demonstrated value | 20% | Real offers, suitable alternatives, confirmed or clearly labeled potential savings |
| User experience | 20% | One-click capture, optional sentence, clear actionable outcome |
| AI-native execution | 20% | Intent understanding, semantic matching, cross-mission reasoning and adaptive research |
| Scope: real vs fake | 15% | Narrow working core loop and explicit mock register |
| Judgement & trade-offs | 15% | Privacy, evidence, optional budget, honest uncertainty and no purchase pressure |
| Originality | 10% | Intent-driven portfolio of future expenses rather than another price-only tracker |

Deck p. 8 requires fresh code after the reveal, permits libraries/templates/agent setups, requires a live end-to-end core loop, mandates disclosure of mocks and prohibits slides in the demo. Do not reuse the team's earlier application code unless organizers explicitly confirm it is permitted. Deck p. 13 specifies code freeze Sunday 6 December at 12:00 and stage demos from 13:00, Budapest local time. Plan around those constraints.

## 14. Risks and guardrails

| Risk | Mitigation |
| --- | --- |
| Stale or inaccessible product data | Limit supported sources; use permitted access; show timestamps, missing fields and fallback states |
| Incorrect product/variant matching | Prefer model identifiers; distinguish exact matches from alternatives; request confirmation when ambiguous |
| Hallucinated coupons or prices | Require source evidence; never invent; show verification status |
| Overconfident intent inference | Preserve original comment; label inferences; allow correction; no mandatory classification |
| Unknown affordability | Do not claim user can afford a purchase; use optional user-stated budget only |
| Increased consumption from deal alerts | Intent-relevant notifications; recommend waiting or skipping; measure outcomes, not conversion |
| Privacy and permissions | Capture only explicitly shared page data; avoid payment fields, unrelated browsing history and sensitive financial data; provide deletion controls |
| Affiliate conflicts | For MVP, no affiliate-driven ranking; future monetization must disclose incentives and preserve user-first ranking |
| General assistant substitution | Demonstrate capture convenience, persistent mission state, evidence-backed research, cross-mission coordination and proactive workflow rather than raw LLM answers |
| Overbuilding | Desktop P0 first; mobile, physical devices and complex integrations deferred |

## 15. Competitive framing

Relevant categories include coupon extensions (Honey, Coupert), product price trackers (Keepa, ShopSavvy), universal wishlists (LMK), and mindful/pre-purchase decision tools (Veto, CartPause). The team has discussed these as research leads; this specification does not assert that any competitor lacks a particular feature or that our combination is unique. Verify current capabilities before making competitive claims.

Our differentiation hypothesis is the combination of low-friction intent capture, persistent purchasing missions, evidence-backed autonomous research and cross-mission optimization without mandatory financial onboarding. This must be demonstrated in the product, not just asserted in a pitch.

## 16. Decisions, assumptions and open questions

### Agreed product direction

- Browser extension first; mobile later.
- Optional natural-language reason at capture is central to the experience.
- No mandatory financial onboarding or banking access.
- Wishlist stores intentions and missions, not only product links.
- Agent should assess timing, alternatives and priorities, including across missions.
- Proactive communication is a product goal; no automatic purchases.

### Proposed decisions to confirm

- Working name Lurk; branding and trademark availability not checked.
- Initial category: branded electronics and small tools/accessories; final choice depends on accessible research data.
- Telegram as first external notification channel; in-product updates as fallback.
- P0/P1 split, interface copy, research sources, monitoring cadence and team ownership.

### Open questions

- Which marketplace and comparison sources can we reliably and permissibly access during the hackathon?
- What is the smallest real product dataset that demonstrates both exact matching and meaningful alternatives?
- How do we represent multiple needs fulfilled by one solution without conflating different requirements?
- What notification threshold and frequency feel useful rather than promotional?
- How will user identity link the extension, wishlist and optional messenger?
- What evidence will be sufficient for the demo to claim potential versus realized savings?

## 17. Mock and limitation register

Maintain this register throughout implementation. At specification time nothing in this document constitutes a claim that functionality has been built or tested. Example screens, prices, offers and conversations in this document are illustrative.

| Component | Real / mocked / not built | Limitation or reason | Demo disclosure |
| --- | --- | --- | --- |
| Extension capture | TBD | | |
| Mission persistence | TBD | | |
| Intent interpretation | TBD | | |
| Live offer research | TBD | | |
| Coupon verification | TBD | | |
| Cross-mission analysis | TBD | | |
| Scheduled monitoring | TBD | | |
| Notifications | TBD | | |
| Preference memory | TBD | | |

Update this table with actual implementation status before code freeze. Any mock used in the demo must be listed explicitly.

## 18. Short pitch

Most personal finance tools tell you where your money went. We help you decide where it should go before you spend it.

Keep browsing your favorite marketplaces. When you see something you want, save it with one click and optionally tell us why. Our AI turns that intention into a purchasing mission, researches suitable offers, finds meaningful alternatives, and considers which purchases matter most across your wishlist.

It learns through everyday interactions, without requiring bank access or a complicated financial onboarding process. When a genuinely useful opportunity appears, it can proactively let you know.

We are not trying to help people buy everything they want at a discount. We are helping them satisfy their needs in the smartest possible way.

**We don't track your past expenses. We optimize your future ones.**

---

## Document maintenance

This file is the product source of truth for the MVP. Record material scope or policy changes here before implementing them; keep proposed ideas separate from agreed decisions. Engineering implementation details may live in a separate technical specification. Update acceptance criteria and the mock register as the product evolves.

**Source basis:** Team brainstorming in the current conversation and *AI Builders Hackathon — Kick-off Presentation*, pp. 6–9, 13 (Startup Hungary × Myner, 4–6 December 2026). Competitor names are research leads from earlier discussion, not independently revalidated for this document. Mermaid diagrams describe intended flows; render them in a Mermaid-compatible Markdown viewer.
